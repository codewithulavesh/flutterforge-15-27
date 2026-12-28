from __future__ import annotations

import base64
import json
import tempfile
import unittest
from pathlib import Path

import httpx
from fastapi.testclient import TestClient
from test_engine import HEADERS, LOCAL_TOKEN, SOURCE

from flutterforge.api import create_app
from flutterforge.config import Provider, Settings
from flutterforge.contracts import ImageReference
from flutterforge.models import ModelGateway
from flutterforge.store import LeaseLost, Store

PNG = base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000d4944415408d763f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082"
)).decode()
IMAGE = {"name": "reference.png", "media_type": "image/png", "data": PNG}


class ConversationsTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.store = Store(self.root)
        self.provider = Provider(base_url="https://model.example/v1", api_key="test-key", model="model")
        self.settings = Settings(data_dir=self.root, local_token=LOCAL_TOKEN, providers={"default": self.provider})
        self.api = self.enterContext(TestClient(create_app(self.settings, store=self.store), headers=HEADERS))
        self.project = self.api.post("/api/projects", json={"name": "Planner", "files": SOURCE}).json()
        self.url = f"/api/projects/{self.project['id']}"
        self.payload = {"prompt": "Plan this app", "expected_revision": self.project["revision"]}

    def thread(self, name):
        result = self.api.post("/api/conversations", json={"project_id": self.project["id"], "title": name})
        self.assertEqual(result.status_code, 201, result.text)
        return f"/api/conversations/{result.json()['id']}"

    def test_conversation_stream_replay_pause_resume_and_existing_history(self):
        old = self.api.post(f"{self.url}/chat", json=self.payload).json()
        old_claim = self.store.claim(1)
        self.store.save_working_source(old_claim, {"private.dart": "other thread draft"})
        self.store.settle(old_claim, "completed", result={"summary": "Old answer"})
        thread = self.thread("Design")
        other = self.thread("Billing")
        created = self.api.post(f"{thread}/messages", json=self.payload)
        self.assertEqual(created.status_code, 202, created.text)
        job = created.json()
        workflow = f"/api/workflows/{job['id']}"
        claim = self.store.claim(1)
        self.assertEqual(self.store.memory(claim), [])
        self.assertIsNone(self.store.latest_working_source(claim))
        self.store.checkpoint(claim, "design", {"completed": True})

        paused = self.api.post(f"{workflow}/pause")
        self.assertEqual(paused.json()["status"], "paused")
        with self.assertRaises(LeaseLost):
            self.store.checkpoint(claim, "stale", {})
        self.assertIsNone(self.store.claim(1))
        self.assertEqual(self.api.post(f"{other}/messages", json=self.payload).status_code, 409)
        self.assertEqual(self.api.post(f"{workflow}/resume").json()["status"], "queued")
        restarted = Store(self.root)
        resumed = restarted.claim(1)
        self.assertEqual(resumed["id"], job["id"])
        self.assertEqual(restarted.step(resumed, "design"), {"completed": True})
        restarted.settle(resumed, "completed", result={"summary": "New answer"})

        messages = self.api.get(thread).json()["messages"]
        self.assertEqual([message["id"] for message in messages], [job["id"]])
        self.assertEqual(self.api.get(other).json()["messages"], [])
        self.assertEqual(self.api.get(f"{other}?before={job['id']}").status_code, 404)
        default = self.api.get(f"{self.url}/jobs?default_thread=true").json()
        self.assertEqual([message["id"] for message in default], [old["id"]])
        stream = self.api.get(f"{thread}/events?after=2")
        events = [json.loads(line[6:]) for line in stream.text.splitlines() if line.startswith("data: ")]
        self.assertEqual([event["seq"] for event in events], list(range(3, 8)))
        self.assertEqual(events[-1]["status"], "completed")
        self.assertTrue(all(event["job_id"] == job["id"] for event in events))
        self.assertEqual(self.api.get(f"{other}/events").text, "")
        self.assertEqual(self.api.get(thread, headers={"Authorization": "Bearer wrong"}).status_code, 401)

    def test_source_revision_fences_resuming_a_paused_workflow(self):
        job = self.api.post(f"{self.url}/chat", json=self.payload).json()
        workflow = f"/api/workflows/{job['id']}"
        self.assertEqual(self.api.post(f"{workflow}/pause").status_code, 200)
        self.assertEqual(self.api.put(f"{self.url}/files", json={
            "expected_revision": self.project["revision"], "files": {"README.md": "Changed"},
        }).status_code, 200)
        self.assertEqual(self.api.post(f"{workflow}/resume").status_code, 409)
        self.assertEqual(self.api.post(f"{workflow}/cancel").json()["status"], "cancelled")

    def test_image_requires_vision_and_bytes_are_not_in_job_response(self):
        request = self.payload | {"images": [IMAGE]}
        self.assertEqual(self.api.post(f"{self.url}/plan", json=request).status_code, 422)
        provider = self.provider.model_copy(update={"vision": True})
        settings = Settings(data_dir=self.root, local_token=LOCAL_TOKEN, providers={"default": provider})
        with TestClient(create_app(settings, store=self.store), headers=HEADERS) as api:
            invalid = request | {"images": [IMAGE | {"data": "eHh4eHh4eHh4eHh4"}]}
            self.assertEqual(api.post(f"{self.url}/plan", json=invalid).status_code, 422)
            response = api.post(f"{self.url}/plan", json=request)
            self.assertEqual(response.status_code, 202, response.text)
            self.assertNotIn(PNG, response.text)
            self.assertEqual(response.json()["attachments"][0]["name"], IMAGE["name"])


class VisionGatewayTest(unittest.IsolatedAsyncioTestCase):
    async def test_plain_ask_keeps_previous_question_and_reply_under_source_pressure(self):
        provider = Provider(base_url="https://model.example/v1", api_key="test", model="chat",
                            context_chars=8000, agent_tools=False)
        context = {"request": "What about the second one?", "source_excerpts": {"large.dart": "x" * 7900},
                   "history": [{"kind": "chat", "status": "completed", "request": "Suggest two themes",
                                "reply": "Saffron or indigo"}]}

        def respond(request):
            messages = json.loads(request.content)["messages"]
            self.assertEqual(messages[1:3], [{"role": "user", "content": "Suggest two themes"},
                                             {"role": "assistant", "content": "Saffron or indigo"}])
            self.assertEqual(json.loads(messages[-1]["content"])["request"], context["request"])
            return httpx.Response(200, json={"choices": [{"message": {"content": "Indigo."}}]})

        async def publish(_):
            pass

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
            gateway = ModelGateway(Settings(providers={"default": provider}), http, use_sdk=False)
            await gateway.respond(context, publish)
        self.assertEqual(len(context["source_excerpts"]["large.dart"]), 7900)

    async def test_image_content_is_sent_to_provider_as_openai_multimodal_input(self):
        image = ImageReference.model_validate(IMAGE).model_dump()
        provider = Provider(base_url="https://model.example/v1", api_key="test", model="vision", vision=True)

        def respond(request):
            body = json.loads(request.content)
            parts = body["messages"][1]["content"]
            self.assertEqual(json.loads(parts[0]["text"]), {"request": "Describe the image"})
            self.assertEqual(parts[1]["image_url"]["url"], f"data:image/png;base64,{PNG}")
            return httpx.Response(200, json={"choices": [{"message": {"content": "A reference image."}}]})

        async def publish(_):
            pass

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
            gateway = ModelGateway(Settings(providers={"default": provider}), http, use_sdk=False)
            result, _ = await gateway.respond({"request": "Describe the image", "_image_references": [image]}, publish)
            self.assertEqual(result, "A reference image.")


class CloudApplyTest(unittest.TestCase):
    def test_server_applies_only_verified_snapshot_with_owner_credentials(self):
        from uuid import uuid4

        from flutterforge.contracts import JobInput, ProjectInput, revision
        owner = uuid4()
        stranger = uuid4()
        writes = []

        def supabase(request):
            bearer = request.headers["authorization"]
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": str(owner if bearer == "Bearer owner" else stranger)})
            self.assertEqual(request.url.path, "/rest/v1/rpc/ff_apply_verified_source")
            self.assertEqual(bearer, "Bearer owner")
            writes.append(json.loads(request.content))
            return httpx.Response(204)

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = Store(root)
            account = f"supabase:{owner}"
            project = store.create(account, ProjectInput(name="Cloud", files=SOURCE))
            job = store.enqueue(account, project["id"], "validate", JobInput(expected_revision=project["revision"]))
            updated = SOURCE | {"README.md": "Verified update"}
            settings = Settings(data_dir=root, supabase_url="https://data.example", supabase_key="publishable")
            with TestClient(create_app(settings, store=store, transport=httpx.MockTransport(supabase))) as api:
                url = f"/api/jobs/{job['id']}/apply"
                self.assertEqual(api.post(url, headers={"Authorization": "Bearer stranger"}).status_code, 404)
                self.assertEqual(api.post(url, headers={"Authorization": "Bearer owner"}).status_code, 404)
                self.assertEqual(writes, [])
                store.settle(store.claim(1), "completed", files=updated, result={
                    "validation": {"passed": True}, "revision": revision(updated),
                })
                response = api.post(url, headers={"Authorization": "Bearer owner"}, json={"files": {"fake": "data"}})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(writes, [{"target_project": project["id"], "expected_source": SOURCE,
                                           "verified_source": updated}])


class AdmissionTest(unittest.TestCase):
    def test_duplicates_can_retry_but_new_submissions_are_rate_limited(self):
        from uuid import uuid4
        with tempfile.TemporaryDirectory() as directory:
            settings = Settings(data_dir=Path(directory), local_token=LOCAL_TOKEN, job_requests_per_minute=1)
            store = Store(settings.data_dir)
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                project = api.post("/api/projects", json={"name": "Rate test"}).json()
                path = f"/api/projects/{project['id']}/validate"
                source = {"expected_revision": project["revision"], "request_id": str(uuid4())}
                first = api.post(path, json=source)
                self.assertEqual(first.status_code, 202)
                store.settle(store.claim(1), "completed", result={})
                self.assertEqual(api.post(path, json=source).json()["id"], first.json()["id"])
                denied = api.post(path, json=source | {"request_id": str(uuid4())})
                self.assertEqual(denied.status_code, 429)
                self.assertGreater(int(denied.headers["Retry-After"]), 0)

    def test_cloud_project_ids_are_checked_against_the_existing_studio_owner(self):
        from uuid import uuid4
        owner, stranger, project_id = uuid4(), uuid4(), uuid4()

        def supabase(request):
            is_owner = request.headers["authorization"] == "Bearer owner"
            if request.url.path == "/auth/v1/user":
                return httpx.Response(200, json={"id": str(owner if is_owner else stranger)})
            self.assertEqual(request.url.path, "/rest/v1/projects")
            self.assertEqual(request.url.params["id"], f"eq.{project_id}")
            self.assertEqual(request.url.params["user_id"], f"eq.{owner if is_owner else stranger}")
            return httpx.Response(200, json=[{"id": str(project_id)}] if is_owner else [])

        with tempfile.TemporaryDirectory() as directory:
            settings = Settings(data_dir=Path(directory), supabase_url="https://data.example", supabase_key="publishable")
            with TestClient(create_app(settings, transport=httpx.MockTransport(supabase))) as api:
                body = {"id": str(project_id), "name": "Existing Studio project"}
                denied = api.post("/api/projects", json=body, headers={"Authorization": "Bearer stranger"})
                self.assertEqual(denied.status_code, 404)
                created = api.post("/api/projects", json=body, headers={"Authorization": "Bearer owner"})
                self.assertEqual(created.status_code, 201, created.text)

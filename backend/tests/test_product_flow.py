from __future__ import annotations

import asyncio
import io
import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4
from zipfile import ZipFile

import httpx
from fastapi.testclient import TestClient
from test_engine import HEADERS, LOCAL_TOKEN, SOURCE, FakeModel

from flutterforge.api import create_app
from flutterforge.config import Provider, Settings
from flutterforge.contracts import Architecture, Design, Patch, Product, ReleaseNotes, SourceReview, revision
from flutterforge.models import ModelGateway
from flutterforge.store import Store
from flutterforge.tools import ToolRegistry
from flutterforge.workflow import execute_job

PROVIDER = Provider(base_url="https://model.example/v1", api_key="test-key", model="fixture", streaming=True)
SCHEMAS = {schema.__name__: schema for schema in (Product, Architecture, Design, ReleaseNotes, Patch, SourceReview)}


def event_stream(content):
    parts = [
        {"choices": [{"index": 0, "delta": {"content": token}, "finish_reason": None}]}
        for token in content
    ]
    parts.append({"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
    return "".join(f"data: {json.dumps(part)}\n\n" for part in parts) + "data: [DONE]\n\n"


class ProductFlow(unittest.IsolatedAsyncioTestCase):
    async def test_failed_generate_then_yes_do_it_survives_restart_and_tool_rounds(self):
        brief = "Build India with onboarding, login, registration and password reset."
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(root)
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                project = api.post("/api/projects", json={"name": "India", "files": SOURCE}).json()
                thread = api.post("/api/conversations", json={"project_id": project["id"]}).json()
                url = f"/api/conversations/{thread['id']}/messages"
                payload = {"expected_revision": project["revision"]}
                self.assertEqual(api.post(url, json={**payload, "kind": "generate", "prompt": brief}).status_code, 202)
                store.settle(store.claim(1), "failed", error="Unknown dependency: auth_provider.dart")
                followup = api.post(url, json={**payload, "prompt": "yes do it"}).json()
            restarted = Store(root)
            requests = []

            def provider(request):
                messages = json.loads(request.content)["messages"]
                requests.append(messages)
                answer = ('{"calls":[{"name":"list_files","arguments":{}}]}' if len(requests) == 1
                          else "Continuing the India app.")
                return httpx.Response(200, headers={"Content-Type": "text/event-stream"}, text=event_stream([answer]))

            async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as service:
                await execute_job(restarted, ModelGateway(settings, service, use_sdk=False), None,
                                  restarted.claim(1), "python")
            self.assertEqual(restarted.job("local-studio", followup["id"])["status"], "completed")
            self.assertEqual(len(requests), 2)
            for messages in requests:
                self.assertEqual([m["role"] for m in messages], ["system", "user", "assistant", "user"])
                self.assertEqual(messages[1]["content"], brief)
                self.assertIn("[generate failed]", messages[2]["content"])
                self.assertIn("auth_provider.dart", messages[2]["content"])
                self.assertEqual(json.loads(messages[-1]["content"])["request"], "yes do it")

    async def test_api_streamed_chat_review_build_followup_and_export_through_http_gateway(self):
        model = FakeModel()
        seen = []
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(root)

            async def substitute_provider(request):
                body = json.loads(request.content)
                self.assertEqual(request.url.path, "/v1/chat/completions")
                self.assertEqual(request.headers["Authorization"], "Bearer test-key")
                self.assertTrue(body["stream"])
                system = body["messages"][0]["content"]
                user = body["messages"][-1]["content"]
                if "project assistant" not in system:
                    self.assertEqual(body["messages"][1:3], [
                        {"role": "user", "content": "What source is here?"},
                        {"role": "assistant", "content": "The project has a small Flutter starter."},
                    ])
                context = json.loads(user)
                if "project assistant" in system:
                    text = ["The project has ", "a small Flutter starter."]
                else:
                    wire_schema = json.loads(system.rsplit("\n", 1)[1])
                    wrapped = wire_schema["title"] == "AgentDecision"
                    name = (wire_schema["properties"]["result"]["anyOf"][0]["$ref"].split("/")[-1]
                            if wrapped else wire_schema["title"])
                    schema = SCHEMAS[name]
                    role = {Product: "product", Architecture: "architecture", Design: "design",
                            ReleaseNotes: "devops", Patch: "flutter", SourceReview: context.get("review_kind")}[schema]
                    if schema is Patch and "allowed_paths" in context:
                        role = "repair"
                    response = await model.generate(role, system, context, schema)
                    text = [json.dumps({"result": response.output.model_dump(), "calls": []})
                            if wrapped else response.output.model_dump_json()]
                return httpx.Response(200, headers={"Content-Type": "text/event-stream"}, text=event_stream(text))

            async def fixture_validation(files):
                seen.append(files)
                key = uuid4().hex
                preview = root / "previews" / key
                preview.mkdir(parents=True)
                (preview / "index.html").write_text("<html>Fixture artifact</html>")
                return {"passed": True,
                        "steps": [{"name": "build web", "exit_code": 0}],
                        "logs": "fixture validator", "duration_ms": 1,
                        "preview": {"key": key, "revision": revision(files)}}

            async with httpx.AsyncClient(transport=httpx.MockTransport(substitute_provider)) as service:
                gateway = ModelGateway(settings, service, use_sdk=False)
                tools = ToolRegistry(fixture_validation)

                async def work():
                    claimed = store.claim(1)
                    self.assertIsNotNone(claimed)
                    await execute_job(store, gateway, tools, claimed, "python")

                app = create_app(settings, store=store)
                async with app.router.lifespan_context(app), httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://engine.test", headers=HEADERS,
                ) as api:
                    project = (await api.post("/api/projects", json={"name": "Product flow", "files": SOURCE})).json()
                    url = f"/api/projects/{project['id']}"

                    async def queue(kind, prompt, digest, **extra):
                        response = await api.post(f"{url}/{kind}", json={
                            "prompt": prompt, "expected_revision": digest, **extra,
                        })
                        self.assertEqual(response.status_code, 202, response.text)
                        return response.json()

                    chat = await queue("chat", "What source is here?", project["revision"])
                    await work()
                    messages = await api.get(f"/api/jobs/{chat['id']}/events")
                    self.assertIn('"type": "reply_delta"', messages.text)
                    reply = (await api.get(f"/api/jobs/{chat['id']}")).json()["result"]["reply"]
                    self.assertEqual(reply, "The project has a small Flutter starter.")

                    request_id = str(uuid4())
                    job = await queue("generate", "Build the shop", project["revision"], request_id=request_id)
                    duplicate = await queue("generate", "Build the shop", project["revision"], request_id=request_id)
                    self.assertEqual(job["id"], duplicate["id"])
                    await work()
                    job_url = f"/api/jobs/{job['id']}"
                    self.assertEqual((await api.get(job_url)).json()["status"], "approval")
                    diffs = (await api.get(f"{job_url}/review")).json()
                    self.assertTrue(any("'Shop'" in d["diff"] for d in diffs))
                    self.assertEqual((await api.post(f"{job_url}/approve")).status_code, 200)
                    await work()
                    self.assertEqual((await api.get(job_url)).json()["status"], "completed")
                    current = (await api.get(f"{url}/files")).json()
                    self.assertEqual(current["verified_job_id"], job["id"])
                    self.assertEqual((await api.get(f"{url}/preview")).json()["status"], "ready")

                    change = await queue("modify", "Use teal", current["revision"], require_approval=False)
                    await work()
                    change_url = f"/api/jobs/{change['id']}"
                    snapshot = (await api.get(f"{change_url}/output")).json()["files"]
                    self.assertIn("Teal Shop", snapshot["lib/main.dart"])
                    self.assertEqual(snapshot["lib/untouched.dart"], SOURCE["lib/untouched.dart"])
                    self.assertEqual(len(seen), 2)
                    with ZipFile(io.BytesIO((await api.post(f"{change_url}/export")).content)) as archive:
                        self.assertIn("web/index.html", archive.namelist())
                        self.assertEqual(archive.read("lib/main.dart").decode(), snapshot["lib/main.dart"])


    async def test_reply_event_is_committed_before_provider_finishes_and_survives_restart(self):
        emitted = asyncio.Event()
        finish = asyncio.Event()

        class PausedStream(httpx.AsyncByteStream):
            async def __aiter__(self):
                text = "Observed during streaming " * 8
                frame = {"choices": [{"delta": {"content": text}, "finish_reason": None}]}
                yield f"data: {json.dumps(frame)}\n\n".encode()
                emitted.set()
                await finish.wait()
                yield b'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'

        with tempfile.TemporaryDirectory() as directory:
            settings = Settings(data_dir=Path(directory), local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(settings.data_dir)
            with TestClient(create_app(settings, store=store)) as api:
                project = api.post("/api/projects", json={"name": "Stream", "files": SOURCE}, headers=HEADERS).json()
                job = api.post(f"/api/projects/{project['id']}/chat", headers=HEADERS, json={
                    "prompt": "Describe the project", "expected_revision": project["revision"],
                }).json()
            transport = httpx.MockTransport(lambda _: httpx.Response(
                200, headers={"Content-Type": "text/event-stream"}, stream=PausedStream(),
            ))
            async with httpx.AsyncClient(transport=transport) as service:
                task = asyncio.create_task(execute_job(store, ModelGateway(settings, service, use_sdk=False),
                                                       ToolRegistry(None), store.claim(1), "python"))
                try:
                    await asyncio.wait_for(emitted.wait(), 2)
                    state, events = store.events("local-studio", job["id"])
                    self.assertEqual(state["status"], "running")
                    self.assertIn("Observed during streaming", next(e["text"] for e in events if e["type"] == "reply_delta"))
                finally:
                    finish.set()
                    await task
            restarted = Store(settings.data_dir)
            result = restarted.job("local-studio", job["id"])
            self.assertEqual(result["status"], "completed")
            self.assertIn("Observed during streaming", result["result"]["reply"])

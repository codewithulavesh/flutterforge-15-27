from __future__ import annotations

import asyncio
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4
from zipfile import ZipFile

import httpx
from fastapi.testclient import TestClient

from flutterforge.api import create_app
from flutterforge.config import Provider, Settings
from flutterforge.contracts import (
    Architecture,
    Design,
    JobInput,
    Patch,
    Product,
    ProjectInput,
    ReleaseNotes,
    SourceReview,
    checked_source,
)
from flutterforge.models import ModelFailure, ModelGateway, ModelOutputError, ModelResponse, parse_structured
from flutterforge.preview import create_preview
from flutterforge.skills import execute_skill
from flutterforge.store import Conflict, LeaseLost, Store
from flutterforge.tools import DockerFlutter, ToolRegistry
from flutterforge.workflow import Workflow, execute_job

LOCAL_TOKEN = "test-local-token-only-32-characters-long"
HEADERS = {"Authorization": f"Bearer {LOCAL_TOKEN}"}
PROVIDER = Provider(base_url="https://model.example/v1", api_key="test-key", model="configured-model")
SOURCE = {"pubspec.yaml": "name: ff_test\n", "lib/main.dart": "const title = 'Old';\n",
          "lib/untouched.dart": "const untouched = true;\n"}


class FakeModel:
    def __init__(self, *, question=False):
        self.calls = []
        self.question = question

    def route(self, _role):
        return "test", PROVIDER

    async def generate(self, role, _instruction, context, output, *, on_reasoning=None, effort="balanced"):
        self.calls.append((role, context))
        if output is Product:
            response = {"title": "Shop", "objective": "Browse and order", "screens": ["Catalog", "Checkout"],
                        "features": ["Cart"], "roles": ["Shopper"], "journeys": ["Browse to checkout"],
                        "acceptance": ["Checkout displays the total"], "questions": ["Use guest checkout?"] if self.question else []}
        elif output is Architecture:
            response = {"pattern": "Feature-first", "decisions": ["Keep app entry"], "models": [], "endpoints": [],
                        "navigation": ["Home"], "dependencies": [],
                        "files": [{"role": "flutter", "path": "lib/main.dart", "purpose": "Title"}]}
        elif output is Design:
            response = {"direction": "Editorial ecommerce", "palette": {"primary": "#127474"}, "typography": "System sans",
                        "spacing": [8, 16], "radii": [4, 8], "breakpoints": [600], "navigation": ["Catalog"],
                        "components": ["Product Card"], "states": ["Loading"], "accessibility": ["Keyboard support"]}
        elif output is SourceReview:
            response = {"summary": "Fixture review", "findings": [], "limitations": ["Static only"]}
        elif output is ReleaseNotes:
            response = {"setup": ["Install Flutter"], "limitations": ["External services require verification"]}
        elif role == "repair":
            response = {"summary": "Resolve check failure", "changes": [{"path": "lib/main.dart", "operation": "replace",
                        "before": "'Shop'", "after": "'Shop verified'"}]}
        else:
            previous = context["exact_sources"]["lib/main.dart"].split("'")[1]
            new = "Teal Shop" if context["operation"] == "modify" else "Shop"
            response = {"summary": "Refine title", "changes": [{"path": "lib/main.dart", "operation": "replace",
                        "before": f"'{previous}'", "after": f"'{new}'"}]}
        return ModelResponse(output.model_validate(response), {"model": "fake", "input_tokens": 10, "output_tokens": 5, "cost": None})


class EngineTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.store = Store(self.root)
        self.owner = "local-studio"
        self.project = self.store.create(self.owner, ProjectInput(name="Shop", files=SOURCE))
        self.project_id = self.project["id"]

    def enqueue(self, kind="generate", approval=True, prompt="Build a shop"):
        current = self.store.project(self.owner, self.project_id)
        return self.store.enqueue(self.owner, self.project_id, kind, JobInput(
            expected_revision=current["revision"], prompt=prompt, require_approval=approval,
        ))

    async def validate(self, files):
        from flutterforge.contracts import revision

        self.validation_calls.append(files)
        first = len(self.validation_calls) == 1
        return {"passed": not first, "steps": [{"name": "analyze", "exit_code": int(first)}],
                "logs": "lib/main.dart:1: analyzer fixture" if first else "fixture passed",
                "duration_ms": 20,
                "preview": None if first else {"key": uuid4().hex, "revision": revision(files)}}

    async def test_current_diagnostics_without_inference(self):
        self.validation_calls = []
        self.enqueue("validate", approval=False)
        await execute_job(self.store, None, ToolRegistry(self.validate), self.store.claim(1), "python")
        chat = self.enqueue("chat", approval=False, prompt="tell me the errors in this project now and how to correct them")
        await execute_job(self.store, None, None, self.store.claim(1), "python")
        answer = self.store.job(self.owner, chat["id"])
        self.assertEqual(answer["status"], "completed", answer["error"])
        self.assertIn("analyze failed", answer["result"]["reply"])
        self.assertFalse(answer["result"].get("usage"))

    async def test_repair_shows_real_diff_before_approval_and_replays_once(self):
        self.validation_calls = []
        self.store.replace(self.owner, self.project_id, self.project["revision"],
                           {**SOURCE, "lib/main.dart": "const title = 'Shop';\n"})
        job = self.enqueue("repair", approval=True)
        model = FakeModel()
        await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), "python")
        review = self.store.job(self.owner, job["id"])
        self.assertEqual(review["status"], "approval", review["error"])
        self.assertEqual(len(self.validation_calls), 1)
        base, candidate = self.store.compare_job_source(self.owner, job["id"], review=True)
        self.assertNotEqual(base, candidate)
        self.assertEqual(self.store.working_source(self.owner, job["id"]), candidate)
        self.assertEqual(self.store.project(self.owner, self.project_id)["files"], base)
        self.store.action(self.owner, job["id"], "approve")
        await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), "python")
        self.assertEqual(self.store.job(self.owner, job["id"])["status"], "completed")
        self.assertEqual(len(self.validation_calls), 2)
        self.assertEqual([role for role, _ in model.calls], ["repair"])

    async def test_verified_source_link_includes_lock_and_remains_pinned_after_edits(self):
        from flutterforge.contracts import revision
        verified = SOURCE | {"pubspec.lock": "locked"}
        async def check(files):
            return {"passed": True, "steps": [{"name": "build web", "exit_code": 0}],
                    "logs": "ok", "duration_ms": 10, "lockfile": "locked",
                    "preview": {"key": uuid4().hex, "revision": revision(verified)}}
        job = self.enqueue("validate", approval=False)
        await execute_job(self.store, None, ToolRegistry(check), self.store.claim(1), "python")
        self.store.replace(self.owner, self.project_id, revision(verified), SOURCE)
        self.assertEqual(self.store.working_source(self.owner, job["id"]), verified)

    async def test_saved_plan_roundtrip_and_project_scope(self):
        plan = self.enqueue("plan")
        await execute_job(self.store, FakeModel(), None, self.store.claim(1), "python")
        settings = Settings(data_dir=self.root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
        with TestClient(create_app(settings, store=self.store)) as api:
            response = api.get(f"/api/jobs/{plan['id']}/documents", headers=HEADERS)
            self.assertEqual(response.status_code, 200)
            docs = response.json()
            self.assertIn("- [ ] Checkout displays the total", docs["CLAUDE.md"])
            self.assertIn("lib/main.dart", docs["CLAUDE.md"])
            import hashlib
            self.assertIn(hashlib.sha256(docs["CLAUDE.md"].encode()).hexdigest(), docs["WATERMARK.md"])
        item = JobInput(prompt="Build", expected_revision=self.project["revision"], plan_id=plan["id"])
        other = self.store.create(self.owner, ProjectInput(name="Other", files=SOURCE))
        with self.assertRaises(Conflict):
            self.store.enqueue(self.owner, other["id"], "generate", item)
        self.store.enqueue(self.owner, self.project_id, "generate", item)
        flow = Workflow(self.store, FakeModel(), None, self.store.claim(1))
        self.assertEqual(await flow.plan(), {"route": "implement"})
        self.assertFalse(flow.gateway.calls)
        self.assertEqual(flow.plan_files, docs)
        flow.files["CLAUDE.md"] = "Handwritten"
        await flow.add_documents()
        self.assertEqual(flow.files["CLAUDE.md"], "Handwritten")

    async def test_verified_entry_recovery_requires_unchanged_siblings(self):
        self.validation_calls = [{}]
        self.enqueue("validate", approval=False)
        await execute_job(self.store, None, ToolRegistry(self.validate), self.store.claim(1), "python")
        current = self.store.project(self.owner, self.project_id)
        files = dict(current["files"])
        del files["lib/main.dart"]
        self.store.replace(self.owner, self.project_id, current["revision"], files)
        self.enqueue("generate", approval=False, prompt="can you create main.dart and run the project")
        job = self.store.claim(1)
        self.assertFalse(self.store.recover_entry(job, {**files, "pubspec.yaml": "changed"}, {"lib/main.dart"}))
        flow = Workflow(self.store, None, None, job)
        self.assertEqual(await flow.plan(), {"route": "verify"})
        await flow.repair(0, {"logs": "The project needs lib/main.dart.", "steps": []})
        self.assertEqual(self.store.working_source(self.owner, job["id"]), SOURCE)

    async def test_release_notes_cannot_run_commands(self):
        self.enqueue()
        def respond(request):
            payload = json.loads(request.content)
            self.assertNotIn("tools", payload)
            self.assertNotIn("run_command", request.content.decode())
            return httpx.Response(200, json={"choices": [{"message": {
                "content": '{"setup":["Use Flutter"],"limitations":["Local only"]}'}}]})

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
            gateway = ModelGateway(Settings(data_dir=self.root, providers={"default": PROVIDER}), http)
            workflow = Workflow(self.store, gateway, None, self.store.claim(1))
            notes = await workflow.model("release-notes", "devops", {"source_paths": list(SOURCE)},
                                         schema=ReleaseNotes)
            self.assertEqual(notes["setup"], ["Use Flutter"])

    async def test_missing_dart_provider_is_scheduled_once_before_consumers(self):
        self.enqueue()
        workflow = Workflow(self.store, FakeModel(), None, self.store.claim(1))
        provider = "lib/features/auth/presentation/providers/auth_provider.dart"
        plan = Architecture(pattern="Feature", decisions=["Auth"], navigation=[], models=[], endpoints=[],
                            dependencies=[], files=[{"role": "flutter", "path": path, "purpose": "Auth",
                                                     "depends_on": [provider]}
                                                    for path in ("lib/main.dart", "lib/login.dart")])
        workflow.complete_flutter_assignments(plan)
        workflow.architecture = plan.model_dump()
        waves = workflow._implementation_waves()
        self.assertEqual([item["path"] for item in waves[0]], [provider])
        self.assertEqual(len(waves[1]), 2)

    async def test_followup_includes_failed_build_and_full_earlier_replies(self):
        self.enqueue(prompt="Build India" + "x" * 1500)
        self.store.settle(self.store.claim(1), "failed", error="Planning failed")
        for i in range(6):
            self.enqueue(kind="chat", prompt=str(i))
            self.store.settle(self.store.claim(1), "completed", result={"reply": "a" * 2000})
        self.enqueue(kind="chat", prompt="Continue")
        turns = self.store.memory(self.store.claim(1))
        self.assertEqual(len(turns), 7)
        self.assertEqual(turns[0]["request"], "Build India" + "x" * 1500)
        self.assertEqual(turns[0]["error"], "Planning failed")
        self.assertEqual(turns[-1]["reply"], "a" * 2000)
        context = {"history": turns}
        messages = ModelGateway.messages(context, PROVIDER, "s" * (PROVIDER.context_chars - 3000))
        self.assertTrue(messages[1]["content"].startswith("Build India"))
        self.assertEqual(messages[-3]["content"], "5")
        self.assertLessEqual(sum(len(m["content"]) for m in messages), PROVIDER.context_chars)
        self.assertEqual(len(context["history"]), 7)

    async def test_modify_skips_product_and_design_agents(self):
        async def passed(files):
            from flutterforge.contracts import revision

            return {"passed": True, "steps": [], "logs": "fixture passed", "duration_ms": 1,
                    "preview": {"key": uuid4().hex, "revision": revision(files)}}

        model = FakeModel()
        job = self.enqueue(kind="modify", approval=False, prompt="Refine the title")
        await execute_job(self.store, model, ToolRegistry(passed), self.store.claim(1), "python")

        roles = [role for role, _context in model.calls]
        self.assertNotIn("product", roles)
        self.assertNotIn("design", roles)
        self.assertIn("architecture", roles)
        flutter = next(context for role, context in model.calls if role == "flutter")
        self.assertEqual(flutter["source_paths"], ["lib/main.dart"])
        self.assertEqual(list(flutter["source_excerpts"]), ["lib/main.dart"])
        self.assertEqual(roles.count("devops"), 1)
        settled = self.store.job(self.owner, job["id"])
        self.assertEqual(settled["status"], "completed", settled["error"])

    def test_nested_plan_calls_are_never_executed_or_allowed_to_replace_required_fields(self):
        from pydantic import ValidationError

        plan = {"pattern": "Feature", "decisions": ["Auth"], "navigation": [], "models": [], "endpoints": [],
                "dependencies": [], "files": [{"role": "flutter", "path": "lib/main.dart", "purpose": "Entry"}],
                "calls": [{"name": "write_file", "arguments": {}}]}
        parsed = parse_structured(Architecture, json.dumps({"result": plan, "calls": []}))
        self.assertEqual(parsed.files[0].path, "lib/main.dart")
        self.assertNotIn("calls", parsed.model_dump())
        del plan["files"]
        with self.assertRaises(ValidationError):
            parse_structured(Architecture, json.dumps({"result": plan}))

    async def test_blank_project_reaches_dart_through_malformed_planning_envelope(self):
        project = self.store.create(self.owner, ProjectInput(name="India", files={}))
        job = self.store.enqueue(self.owner, project["id"], "generate",
                                 JobInput(expected_revision=project["revision"], prompt="Build an India welcome screen", require_approval=False))
        claimed = self.store.claim(1)
        settings = Settings(providers={"default": PROVIDER.model_copy(update={"nemotron_thinking": True})})
        seen = []

        def provider(request):
            body = json.loads(request.content)
            schema = json.loads(body["messages"][0]["content"].rsplit("\n", 1)[1])["title"]
            seen.append(schema)
            if schema in {"Product", "Design"}:
                self.assertFalse(body["chat_template_kwargs"]["enable_thinking"])
            plans = {
                "Product": {"title": "India", "objective": "Welcome", "screens": ["Welcome"],
                            "features": ["Greeting"], "roles": [], "journeys": [], "acceptance": ["Show India"]},
                "Design": {"direction": "invalid without required fields"},
                "Architecture": {"result": {"pattern": "Material", "decisions": ["Single route"],
                                            "navigation": [], "models": [], "endpoints": [], "dependencies": [],
                                            "files": [{"path": "lib/main.dart", "role": "flutter", "purpose": "Entry"}],
                                            "calls": [{"name": "write_file", "arguments": {"path": "bad.dart"}}]}},
                "Patch": {"summary": "Add entry", "changes": [{"operation": "create", "path": "lib/main.dart",
                          "after": "import 'package:flutter/material.dart';\nvoid main() => runApp(const MaterialApp(home: Text('India')));"}]},
            }
            if schema == "Patch" and json.loads(body["messages"][1]["content"])["assigned_paths"] == ["pubspec.yaml"]:
                plans[schema]["changes"] = [{"operation": "create", "path": "pubspec.yaml", "after": "name: india"}]
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(plans[schema]),
                                                                      "reasoning_content": "private"}}]})

        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as http:
            flow = Workflow(self.store, ModelGateway(settings, http, use_sdk=False), None, claimed)
            await flow.plan()
            # Stop before external validation and reviews to inspect the durable implementation.
            await flow.implement()
        self.assertCountEqual(seen, ["Product", "Design", "Architecture", "Patch"])
        files = self.store.step(claimed, "working-source")
        self.assertCountEqual(files, [
            "lib/main.dart", "pubspec.yaml", "CLAUDE.md", "WATERMARK.md",
            "ai_design/README.md", "ai_design/architecture.md", "ai_design/interface.md",
            "ai_design/plan.md", "ai_design/product.md",
        ])
        self.assertIn("India", files["lib/main.dart"])
        _, events = self.store.events(self.owner, job["id"])
        self.assertFalse(any(e["type"] == "reasoning_delta" for e in events))
        self.assertTrue(any(e["type"] == "candidate_file_updated" for e in events))

    async def test_brief_then_parallel_design_and_architecture_before_code(self):
        barrier = asyncio.Barrier(2)
        efforts = {}
        seen = set()

        class ConcurrentModel(FakeModel):
            async def generate(inner, role, instruction, context, output, **kwargs):
                efforts[role] = kwargs["effort"]
                if role in {"design", "architecture"}:
                    self.assertEqual(context["product"]["title"], "Shop")
                    await asyncio.wait_for(barrier.wait(), timeout=2)
                if role == "flutter":
                    self.assertTrue({"design", "architecture"} <= seen)
                    self.assertEqual(context["design"]["direction"], "Editorial ecommerce")
                seen.add(role)
                return await super().generate(role, instruction, context, output, **kwargs)

        job = self.enqueue()
        await execute_job(self.store, ConcurrentModel(), ToolRegistry(self.validate), self.store.claim(1), "python")
        result = self.store.job(self.owner, job["id"])
        self.assertEqual(result["status"], "approval", result["error"])
        self.assertEqual([efforts[r] for r in ("product", "design", "architecture", "flutter")],
                         ["fast", "fast", "balanced", "balanced"])
        self.assertTrue(all("duration_ms" in item for item in result["result"]["usage"]))

    async def test_unusable_design_recovers_once_and_survives_restart(self):
        for failure in (TimeoutError(), ModelOutputError("Invalid JSON")):
            attempts = []

            class FailingDesign(FakeModel):
                async def generate(inner, role, *args, attempts=attempts, failure=failure, **kwargs):
                    if role == "design":
                        attempts.append(role)
                        raise failure
                    return await super().generate(role, *args, **kwargs)

            job = self.enqueue()
            model = FailingDesign()
            await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), "python")
            saved = self.store.job(self.owner, job["id"])
            self.assertEqual(saved["status"], "approval", saved["error"])
            result = saved["result"]
            self.assertEqual(result["design"]["navigation"], result["product"]["screens"])
            for checks in result["design_checks"].values():
                self.assertEqual(len(checks), 4)
                self.assertTrue(all(pair["passes_normal_text"] for pair in checks))
            _, events = self.store.events(self.owner, job["id"])
            self.assertEqual(sum(e["type"] == "design_fallback" for e in events), 1)
            self.store.action(self.owner, job["id"], "approve")
            restarted = Store(self.root)
            self.validation_calls = []
            await execute_job(restarted, model, ToolRegistry(self.validate), restarted.claim(1), "python")
            self.assertEqual(attempts, ["design"])
            self.assertEqual(restarted.job(self.owner, job["id"])["status"], "completed")

    async def test_design_auth_failure_does_not_use_fallback(self):
        class RejectedModel(FakeModel):
            async def generate(inner, role, *args, **kwargs):
                if role == "design":
                    raise ModelFailure("HTTP 401")
                return await super().generate(role, *args, **kwargs)

        job = self.enqueue()
        await execute_job(self.store, RejectedModel(), ToolRegistry(self.validate), self.store.claim(1), "python")
        saved = self.store.job(self.owner, job["id"])
        self.assertEqual(saved["status"], "failed")
        self.assertEqual(saved["error"], "HTTP 401")
        self.assertIsNone(saved["result"]["design"])

    async def test_spec_agents_receive_no_repository_context(self):
        model = FakeModel()
        job = self.enqueue(approval=True)
        await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), "python")
        for role in ("product", "design"):
            context = next(context for name, context in model.calls if name == role)
            for key in ("source_paths", "source_excerpts", "source_index", "offline_packages"):
                self.assertNotIn(key, context)
        self.assertEqual(self.store.job(self.owner, job["id"])["status"], "approval")

    async def test_reports_run_once_after_validation_passes(self):
        seen = []
        validation_calls = []

        class TrackingModel(FakeModel):
            async def generate(self, role, instruction, context, output, *, on_reasoning=None, effort="balanced"):
                if role in {"security", "performance", "devops"}:
                    seen.append((role, len(validation_calls)))
                return await super().generate(role, instruction, context, output,
                                              on_reasoning=on_reasoning, effort=effort)

        self.validation_calls = validation_calls
        model = TrackingModel()
        job = self.enqueue(approval=False)
        await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), "python")
        settled = self.store.job(self.owner, job["id"])
        self.assertEqual(settled["status"], "completed", settled["error"])
        # First validation fails and triggers repair; reports wait for the passing second check.
        self.assertEqual(len(validation_calls), 2)
        self.assertEqual(sorted(seen), [("devops", 2), ("performance", 2), ("security", 2)])

    async def generation_roundtrip(self, driver):
        self.validation_calls = []
        model = FakeModel()
        job = self.enqueue()
        await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), driver)
        proposed = self.store.job(self.owner, job["id"])
        self.assertEqual(proposed["status"], "approval", proposed["error"])
        self.assertEqual(self.validation_calls, [])
        base, candidate = self.store.compare_job_source(self.owner, job["id"], review=True)
        self.assertEqual(base, SOURCE)
        self.assertEqual(candidate["lib/main.dart"], "const title = 'Shop';\n")
        self.store.action(self.owner, job["id"], "approve")

        restarted = Store(self.root)
        await execute_job(restarted, model, ToolRegistry(self.validate), restarted.claim(1), driver)
        result = restarted.job(self.owner, job["id"])
        self.assertEqual(result["status"], "completed", result["error"])
        self.assertEqual([role for role, _ in model.calls].count("flutter"), 1)
        self.assertEqual(len(self.validation_calls), 2)
        self.assertCountEqual(result["result"]["changes"], [
            {"path": "lib/main.dart", "action": "modified"},
            {"path": "CLAUDE.md", "action": "created"}, {"path": "WATERMARK.md", "action": "created"},
            {"path": "ai_design/README.md", "action": "created"}, {"path": "ai_design/architecture.md", "action": "created"},
            {"path": "ai_design/interface.md", "action": "created"}, {"path": "ai_design/plan.md", "action": "created"},
            {"path": "ai_design/product.md", "action": "created"}])
        _, verified = restarted.compare_job_source(self.owner, job["id"])
        self.assertIn("Shop verified", verified["lib/main.dart"])
        self.assertEqual(verified["lib/untouched.dart"], SOURCE["lib/untouched.dart"])
        self.assertEqual(len(restarted.versions(self.owner, self.project_id)), 2)

        change = self.enqueue("modify", approval=False, prompt="Change the title to teal")
        await execute_job(restarted, model, ToolRegistry(self.validate), restarted.claim(1), driver)
        change_result = restarted.job(self.owner, change["id"])
        self.assertEqual(change_result["status"], "completed", change_result["error"])
        files = restarted.project(self.owner, self.project_id)["files"]
        self.assertIn("Teal Shop", files["lib/main.dart"])
        self.assertEqual(files["lib/untouched.dart"], SOURCE["lib/untouched.dart"])
        self.assertTrue(any(item["request"] == "Build a shop" for item in model.calls[-2][1]["history"]))

    async def test_generation_review_restart_repair_modify_and_versions(self):
        await self.generation_roundtrip("python")

    @unittest.skipUnless(importlib.util.find_spec("langgraph"), "LangGraph wheel is unavailable")
    async def test_langgraph_generation_roundtrip(self):
        await self.generation_roundtrip("langgraph")

    async def test_open_product_questions_do_not_stop_implementation(self):
        job = self.enqueue()
        model = FakeModel(question=True)
        await execute_job(self.store, model, ToolRegistry(self.validate), self.store.claim(1), "python")
        result = self.store.job(self.owner, job["id"])
        self.assertEqual(result["status"], "approval")
        self.assertEqual(result["result"]["product"]["questions"], ["Use guest checkout?"])
        self.assertIn("flutter", [role for role, _ in model.calls])

    async def test_failed_gate_and_stale_edit_keep_verified_source(self):
        self.validation_calls = []
        job = self.enqueue("validate", approval=False)
        await execute_job(self.store, FakeModel(), ToolRegistry(self.validate), self.store.claim(1), "python")
        self.assertEqual(self.store.job(self.owner, job["id"])["status"], "failed")
        self.assertEqual(self.store.project(self.owner, self.project_id)["files"], SOURCE)
        new_job = self.enqueue("validate")
        claimed = self.store.claim(1)
        manual = SOURCE | {"lib/main.dart": "newer edit"}
        self.store.replace(self.owner, self.project_id, self.project["revision"], manual)
        await execute_job(self.store, FakeModel(), ToolRegistry(self.validate), claimed, "python")
        self.assertIn("Source changed", self.store.job(self.owner, new_job["id"])["error"])
        self.assertEqual(self.store.project(self.owner, self.project_id)["files"], manual)

    async def test_store_concurrency_cancellation_and_lease_fencing(self):
        job = self.enqueue()
        first = self.store.claim(1)
        self.assertIsNone(self.store.claim(1))
        with self.assertRaises(Conflict):
            self.enqueue()
        with self.store.connect(write=True) as db:
            db("UPDATE ff_jobs SET expires=0 WHERE id=?", (job["id"],))
        second = self.store.claim(1)
        self.assertNotEqual(first["lease"], second["lease"])
        with self.assertRaises(LeaseLost):
            self.store.checkpoint(first, "stale", {})
        self.store.action(self.owner, job["id"], "cancel")
        with self.assertRaises(LeaseLost):
            self.store.renew(second)

    async def test_index_and_project_instructions_are_pinned_to_queued_source(self):
        files = SOURCE | {
            "lib/title.dart": "import 'package:flutter/widgets.dart';\nclass TitleWidget {}\n",
            "backend/routes.py": "@router.get('/orders')\nasync def list_orders(): pass\n",
        }
        self.store.replace(self.owner, self.project_id, self.project["revision"], files)
        self.store.project_context(self.owner, self.project_id, "Keep route names stable.")
        self.enqueue("plan")
        job = self.store.claim(1)
        indexed = self.store.source_index(job)
        self.assertEqual(indexed["lib/title.dart"]["symbols"], ["TitleWidget"])
        self.assertEqual(indexed["lib/title.dart"]["imports"], ["package:flutter/widgets.dart"])
        self.assertEqual(indexed["backend/routes.py"]["routes"], ["/orders"])

        self.store.project_context(self.owner, self.project_id, "Use a new route.")
        self.store.replace(self.owner, self.project_id, job["revision"], SOURCE)
        self.assertEqual(self.store.source_index(job), indexed)
        model = FakeModel(question=True)
        await execute_job(self.store, model, ToolRegistry(self.validate), job, "python")
        self.assertEqual(model.calls[0][1]["project_instructions"], "Keep route names stable.")
        self.assertTrue(not {"lib/title.dart", "backend/routes.py"} & self._indexed_paths())

    def _indexed_paths(self):
        with self.store.connect() as db:
            return {row["path"] for row in db("SELECT path FROM ff_source_index WHERE project_id=?",
                                               (self.project_id,)).fetchall()}

    async def test_artifact_publication_filters_flutter_build_metadata(self):
        output, previews = self.root / "build", self.root / "previews"
        output.mkdir()
        previews.mkdir()
        (output / "index.html").write_text("<html>Preview</html>")
        (output / "main.dart.js").write_text("Flutter artifact")
        (output / ".last_build_id").write_text("fixture-build-id")
        DockerFlutter._publish(output, previews, "verified")
        self.assertTrue((previews / "verified/main.dart.js").is_file())
        self.assertFalse((previews / "verified/.last_build_id").exists())
        (output / ".env").write_text("private")
        with self.assertRaises(ValueError):
            DockerFlutter._publish(output, previews, "invalid")
        self.assertFalse((previews / "invalid").exists())

    async def test_network_isolation_build_adapter_reports_docker_failure(self):
        # Missing required project inputs are reported before a subprocess can run.
        tools = ToolRegistry(DockerFlutter(self.root, "unused"))
        report = await tools.validate_flutter("qa", SOURCE)
        self.assertFalse(report["passed"])
        self.assertIn("Flutter test", report["logs"])
        with self.assertRaises(PermissionError):
            await tools.validate_flutter("flutter", SOURCE)


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_auth_projects_jobs_events_zip_and_restore(self):
        config = Settings(data_dir=self.root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
        store = Store(self.root)
        with TestClient(create_app(config, store=store)) as api:
            self.assertEqual(api.get("/api/health").status_code, 200)
            self.assertEqual(api.get("/api/projects").status_code, 401)
            created = api.post("/api/projects", json={"name": "Shop", "files": SOURCE}, headers=HEADERS)
            self.assertEqual(created.status_code, 201, created.text)
            project = created.json()
            route = f"/api/projects/{project['id']}"
            self.assertEqual(api.get(route + "/files", headers=HEADERS).json()["files"], SOURCE)
            action = {"prompt": "Build", "expected_revision": project["revision"]}
            response = api.post(route + "/generate", headers=HEADERS, json=action)
            self.assertEqual(response.status_code, 202, response.text)
            job_id = response.json()["id"]
            self.assertEqual(api.post(route + "/generate", headers=HEADERS, json=action).status_code, 409)
            self.assertEqual(api.post(f"/api/jobs/{job_id}/cancel", headers=HEADERS).json()["status"], "cancelled")
            events = api.get(f"/api/jobs/{job_id}/events?after=1", headers=HEADERS)
            self.assertIn('"type": "cancelled"', events.text)
            self.assertNotIn('"type": "queued"', events.text)
            initial = api.get(route + "/versions", headers=HEADERS).json()[0]
            update = api.put(route + "/files", headers=HEADERS,
                             json={"expected_revision": project["revision"], "files": {"README.md": ""}})
            self.assertEqual(update.status_code, 200)
            self.assertEqual(api.put(route + "/files", headers=HEADERS,
                                     json={"expected_revision": project["revision"], "files": {}}).status_code, 409)
            restored = api.post(route + f"/versions/{initial['id']}/restore", headers=HEADERS,
                                json={"expected_revision": update.json()["revision"]})
            self.assertEqual(restored.json()["revision"], project["revision"])
            with ZipFile(io.BytesIO(api.post(route + "/export", headers=HEADERS).content)) as archive:
                self.assertEqual(archive.read("lib/main.dart").decode(), SOURCE["lib/main.dart"])
            self.assertEqual(api.get("/api/agents", headers=HEADERS).status_code, 200)

    def test_remote_identity_resolves_owner_and_rejects_cross_account_reads(self):
        alice, bob = str(uuid4()), str(uuid4())
        def identity(request):
            self.assertEqual(request.url.path, "/auth/v1/user")
            if request.headers["Authorization"] == "Bearer alice":
                return httpx.Response(200, json={"id": alice})
            if request.headers["Authorization"] == "Bearer bob":
                return httpx.Response(200, json={"id": bob})
            return httpx.Response(401, json={})

        config = Settings(data_dir=self.root, supabase_url="https://identity.example", supabase_key="test-publishable")
        with TestClient(create_app(config, transport=httpx.MockTransport(identity))) as api:
            alice_auth = {"Authorization": "Bearer alice"}
            bob_auth = {"Authorization": "Bearer bob"}
            created = api.post("/api/projects", json={"name": "Alice"}, headers=alice_auth)
            route = f"/api/projects/{created.json()['id']}"
            self.assertEqual(api.get(route, headers=bob_auth).status_code, 404)
            self.assertEqual(api.get(route + "/files", headers=bob_auth).status_code, 404)
            self.assertEqual(api.get(route, headers=alice_auth).status_code, 200)
            self.assertEqual(api.get("/api/projects", headers=bob_auth).json(), [])

    def test_preview_requires_capability_and_rejects_escaping_artifacts(self):
        config = Settings(data_dir=self.root)
        key = uuid4().hex
        directory = self.root / "previews" / key
        directory.mkdir(parents=True)
        (directory / "index.html").write_text("<html>Preview</html>")
        (directory / "escape").symlink_to(self.root)
        (self.root / "secret.txt").write_text("private")
        with TestClient(create_preview(config)) as api:
            accepted = api.get(f"/preview/{key}/")
            self.assertEqual(accepted.status_code, 200)
            self.assertIn("frame-ancestors", accepted.headers["Content-Security-Policy"])
            self.assertEqual(api.get(f"/preview/{key}/escape/secret.txt").status_code, 404)
            self.assertEqual(api.get(f"/preview/{uuid4().hex}/").status_code, 404)


class ContractsAndGatewayTests(unittest.IsolatedAsyncioTestCase):
    async def test_gateway_stream_and_usage(self):
        profile = PROVIDER.model_copy(update={
            "streaming": True, "stream_usage": True, "input_per_million": 1, "output_per_million": 4,
        })
        output = {"summary": "Changed", "changes": []}

        def completion(request):
            body = json.loads(request.content)
            self.assertEqual(body["model"], "configured-model")
            self.assertTrue(body["stream_options"]["include_usage"])
            self.assertEqual(request.headers["Authorization"], "Bearer test-key")
            frames = [
                {"choices": [{"delta": {"content": json.dumps(output)}, "finish_reason": "stop"}]},
                {"choices": [], "usage": {"prompt_tokens": 100, "completion_tokens": 20}},
            ]
            return httpx.Response(200, headers={"content-type": "text/event-stream"},
                                  text="".join(f"data: {json.dumps(frame)}\n\n" for frame in frames) + "data: [DONE]\n\n")
        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as http:
            gw = ModelGateway(Settings(providers={"test": profile}), http, use_sdk=False)
            response = await gw.generate("flutter", "Write a patch", {"request": "test"}, Patch)
            self.assertEqual(response.output.summary, "Changed")
            self.assertAlmostEqual(response.usage["cost"], .00018)

    async def test_gateway_structured_tool_results_never_execute_model_tool_calls(self):
        profile = PROVIDER.model_copy(update={"tools": True})
        output = json.dumps({"summary": "Changed", "changes": []})

        def completion(request):
            body = json.loads(request.content)
            self.assertEqual(body["tool_choice"]["function"]["name"], "submit_result")
            return httpx.Response(200, json={"choices": [{"message": {"tool_calls": [
                {"function": {"name": "submit_result", "arguments": output}},
            ]}}]})

        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as http:
            gateway = ModelGateway(Settings(providers={"test": profile}), http, use_sdk=False)
            result = await gateway.generate("qa", "Return a patch", {}, Patch)
            self.assertEqual(result.output.summary, "Changed")

    @unittest.skipUnless(importlib.util.find_spec("openai"), "OpenAI SDK wheel is unavailable")
    async def test_openai_sdk_transport(self):
        def completion(_request):
            return httpx.Response(200, json={"choices": [{"message": {"content": '{"summary":"OK","changes":[]}'}}]})
        async with httpx.AsyncClient(transport=httpx.MockTransport(completion)) as http:
            gateway = ModelGateway(Settings(providers={"default": PROVIDER}), http)
            result = await gateway.generate("qa", "Return a patch", {}, Patch)
            self.assertEqual(result.output.summary, "OK")

    async def test_provider_error_omits_response_body(self):
        async with httpx.AsyncClient(transport=httpx.MockTransport(
            lambda _request: httpx.Response(403, json={"secret": "should never appear"})
        )) as http:
            gateway = ModelGateway(Settings(providers={"default": PROVIDER}), http, use_sdk=False)
            with self.assertRaisesRegex(ModelFailure, "HTTP 403") as error:
                await gateway.generate("product", "Write plan", {}, Product)
            self.assertNotIn("should never appear", str(error.exception))

    def test_patches_preserve_sources_and_fail_closed(self):
        for name in ("../x", "/x", "lib//x", "lib/../x", ".", ".env", "lib/CON.dart", "x.pem"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                checked_source({name: ""})
        with self.assertRaises(ValueError):
            checked_source({"lib/File.dart": "", "lib/file.dart": ""})
        patch = Patch.model_validate({"summary": "Edit", "changes": [
            {"path": "lib/main.dart", "operation": "replace", "before": "'Old'", "after": "'New'"},
        ]})
        patched = execute_skill("flutter", "apply-patch", SOURCE, patch, {"lib/main.dart"})
        self.assertIn("'New'", patched["lib/main.dart"])
        self.assertIn("'Old'", SOURCE["lib/main.dart"])
        with self.assertRaises(ValueError):
            execute_skill("flutter", "apply-patch", SOURCE, patch, {"lib/untouched.dart"})
        with self.assertRaises(PermissionError):
            execute_skill("product", "apply-patch", SOURCE, patch, set())
        empty = Patch.model_validate({"summary": "Fill stub", "changes": [
            {"path": "lib/main.dart", "operation": "replace", "before": "", "after": "content"},
        ]})
        self.assertEqual(execute_skill("flutter", "apply-patch", {"lib/main.dart": ""}, empty,
                                      {"lib/main.dart"}), {"lib/main.dart": "content"})
        with self.assertRaises(ValueError):
            execute_skill("flutter", "apply-patch", SOURCE, empty, {"lib/main.dart"})

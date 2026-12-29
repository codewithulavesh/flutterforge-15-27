from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import Field, ValidationError, create_model
from test_engine import HEADERS, LOCAL_TOKEN, PROVIDER, SOURCE, FakeModel

from flutterforge.api import create_app
from flutterforge.config import Settings
from flutterforge.contracts import Patch, Strict
from flutterforge.diagnostics import evidence
from flutterforge.models import ModelResponse, parse_structured
from flutterforge.skills import execute_skill
from flutterforge.store import Store
from flutterforge.tools import ToolRegistry
from flutterforge.workflow import execute_job


class PatchAndDiagnosticsHardeningTests(unittest.TestCase):
    def test_apply_patch_applies_repeated_path_edits_in_order(self):
        files = {"lib/main.dart": "const first = 1;\nconst second = 2;\nconst third = 3;\n"}
        patch = Patch.model_validate({"summary": "Update multiple constants", "changes": [
            {"path": "lib/main.dart", "operation": "replace", "before": "first = 1", "after": "first = 10"},
            {"path": "lib/main.dart", "operation": "replace", "before": "second = 2", "after": "second = 20"},
            {"path": "lib/main.dart", "operation": "replace", "before": "third = 3", "after": "third = 30"},
        ]})
        result = execute_skill("flutter", "apply-patch", files, patch, {"lib/main.dart"})
        self.assertEqual(result["lib/main.dart"],
                         "const first = 10;\nconst second = 20;\nconst third = 30;\n")
        self.assertIn("first = 1", files["lib/main.dart"])

    def test_apply_patch_rejects_later_overlapping_or_stale_edit_atomically(self):
        files = {"lib/main.dart": "const value = 1;\n"}
        patch = Patch.model_validate({"summary": "Update twice", "changes": [
            {"path": "lib/main.dart", "operation": "replace", "before": "value = 1", "after": "value = 2"},
            {"path": "lib/main.dart", "operation": "replace", "before": "value = 1", "after": "value = 3"},
        ]})
        with self.assertRaises(ValueError):
            execute_skill("flutter", "apply-patch", files, patch, {"lib/main.dart"})
        self.assertEqual(files, {"lib/main.dart": "const value = 1;\n"})

    def test_parse_patch_accepts_direct_result_inside_agent_envelope(self):
        envelope = create_model(
            "AgentDecision", __base__=Strict,
            result=(Patch | None, None),
            calls=(list[dict], Field(default_factory=list)),
        )
        direct = {"summary": "Fix", "changes": [
            {"path": "lib/main.dart", "operation": "replace", "before": "Old", "after": "New"},
            {"path": "lib/main.dart", "operation": "replace", "before": "Keep", "after": "Kept"},
        ]}
        for content in (
            json.dumps(direct),
            json.dumps({"result": direct, "calls": []}),
            json.dumps({"result": direct, "calls": [], "changes": direct["changes"]}),
        ):
            with self.subTest(content=content[:120]):
                parsed = parse_structured(envelope, content)
                self.assertEqual(parsed.result.summary, "Fix")
                self.assertEqual(len(parsed.result.changes), 2)
                self.assertEqual(parsed.calls, [])

    def test_parse_patch_normalizes_malformed_changes_payloads(self):
        payload = {"result": {"changes": [
            {"path": "lib/main.dart", "operation": "update", "before": "Old", "after": "New", "note": "extra"},
            {"path": "lib/main.dart", "operation": "replace", "before": "Same", "after": "Same"},
            {"path": "lib/main.dart", "operation": "replace", "before": "Keep", "after": "Kept"},
        ]}, "calls": []}
        parsed = parse_structured(Patch, json.dumps(payload))
        self.assertEqual(parsed.summary, "Apply requested changes")
        self.assertEqual([(c.path, c.operation) for c in parsed.changes],
                         [("lib/main.dart", "replace"), ("lib/main.dart", "replace")])

        single = parse_structured(Patch, json.dumps({"summary": "Create", "changes": {
            "path": "lib/new.dart", "operation": "add", "content": "void main() {}",
        }}))
        self.assertEqual(single.changes[0].operation, "create")
        self.assertIsNone(single.changes[0].before)
        self.assertEqual(single.changes[0].after, "void main() {}")

    def test_parse_patch_still_rejects_truncated_or_unusable_payload(self):
        with self.assertRaises(ValidationError):
            parse_structured(Patch, '{"summary":"Ready","changes":')
        with self.assertRaises(ValidationError):
            parse_structured(Patch, json.dumps({"summary": "Bad", "changes": [
                {"path": "../escape.dart", "operation": "create", "after": "x"},
            ]}))

    def test_evidence_retains_every_failing_file_with_bounded_excerpts(self):
        files = {f"lib/file_{index:02d}.dart": f"// header\nline 2 of file {index}\nline 3\n"
                 for index in range(32)}
        log = "\n".join(f"lib/file_{index:02d}.dart:2:7: Expected an identifier." for index in range(32))
        report = evidence(files, log, [{"name": "format", "exit_code": 1}])
        paths = {item["path"] for item in report["locations"]}
        self.assertEqual(paths, set(files))
        self.assertEqual(len(report["locations"]), 32)
        self.assertLessEqual(sum(len(item["excerpt"]) for item in report["locations"]), 12_000)
        self.assertTrue(all(item["excerpt"] for item in report["locations"]))


class HarnessOwnershipAndDriverTests(unittest.IsolatedAsyncioTestCase):
    async def test_batch_rejects_disallowed_pubspec_and_retries_cleanly(self):
        await self.check_retry([
            {"path": "pubspec.yaml", "operation": "replace", "before": "ff_test", "after": "ff_bad"},
            {"path": "lib/main.dart", "operation": "replace", "before": "'Old'", "after": "'Shop'"},
        ], "pubspec.yaml")

    async def test_empty_implementation_retries(self):
        await self.check_retry([], "entire implementation is empty")

    async def test_stale_excerpt_retries(self):
        await self.check_retry([
            {"path": "lib/main.dart", "operation": "replace", "before": "'Stale'", "after": "'Shop'"},
        ], "No match in lib/main.dart")

    async def check_retry(self, changes, expected_error):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(root)
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                proj = api.post("/api/projects", json={"name": "OwnedApp", "files": SOURCE}).json()
                job = api.post(f"/api/projects/{proj['id']}/generate", json={
                    "prompt": "Build a simple shop.",
                    "expected_revision": proj["revision"],
                    "require_approval": False,
                }).json()

            claimed = store.claim(1)
            base = FakeModel()
            seen_errors = []
            patch_calls = 0

            class OwnershipTestGateway:
                def route(self, role):
                    return base.route(role)

                async def generate(self, role, instruction, context, output, *, on_reasoning=None, effort="balanced"):
                    nonlocal patch_calls
                    if output is Patch:
                        patch_calls += 1
                        self.assertIn("assigned_paths", context)
                        self.assertEqual(context["assigned_paths"], ["lib/main.dart"])
                        self.assertIn("Do not include pubspec.yaml", instruction)
                        if patch_calls == 1:
                            bad = Patch(summary="Rejected attempt", changes=changes)
                            return ModelResponse(bad, {"model": "fake", "cost": None})
                        seen_errors.append(context["previous_rejection"])
                        self.assertEqual(context["exact_sources"]["lib/main.dart"], SOURCE["lib/main.dart"])
                    return await base.generate(role, instruction, context, output, on_reasoning=on_reasoning, effort=effort)

            OwnershipTestGateway.assertIn = self.assertIn
            OwnershipTestGateway.assertEqual = self.assertEqual

            async def fake_validate(files):
                from flutterforge.contracts import revision
                return {"passed": True, "steps": [{"name": "scaffold", "exit_code": 0}], "logs": "ok",
                        "duration_ms": 5, "preview": {"key": "testkey", "revision": revision(files)}}

            await execute_job(store, OwnershipTestGateway(), ToolRegistry(fake_validate), claimed, "python")
            final_job = store.job("local-studio", job["id"])
            self.assertEqual(final_job["status"], "completed", final_job.get("error"))
            self.assertEqual(patch_calls, 2)
            self.assertEqual(len(seen_errors), 1)
            self.assertIn(expected_error, seen_errors[0])

    async def test_python_and_langgraph_drivers_produce_equivalent_outcomes(self):
        results = {}
        for driver in ("python", "langgraph"):
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
                store = Store(root)
                with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                    proj = api.post("/api/projects", json={"name": "ParityApp", "files": SOURCE}).json()
                    job = api.post(f"/api/projects/{proj['id']}/generate", json={
                        "prompt": "Build a shop.",
                        "expected_revision": proj["revision"],
                        "require_approval": False,
                    }).json()
                claimed = store.claim(1)

                async def fake_validate(files):
                    from flutterforge.contracts import revision
                    return {"passed": True, "steps": [{"name": "scaffold", "exit_code": 0}], "logs": "ok",
                            "duration_ms": 5, "preview": {"key": "testkey", "revision": revision(files)}}

                await execute_job(store, FakeModel(), ToolRegistry(fake_validate), claimed, driver)
                final_job = store.job("local-studio", job["id"])
                results[driver] = (
                    final_job["status"],
                    (final_job.get("result") or {}).get("revision"),
                    (final_job.get("result") or {}).get("files"),
                )
        self.assertEqual(results["python"][0], "completed")
        self.assertEqual(results["python"], results["langgraph"])

    def test_agent_decision_strips_extra_tool_call_and_status_fields(self):
        from pydantic import Field, create_model
        from flutterforge.agent_tools import ToolCall
        from flutterforge.contracts import Patch, Strict
        from flutterforge.models import parse_structured

        envelope = create_model(
            "AgentDecision",
            __base__=Strict,
            result=(Patch | None, None),
            calls=(list[ToolCall], Field(default_factory=list, max_length=3)),
        )
        raw = json.dumps({
            "status": "in_progress",
            "calls": [{"name": "read_file", "title": "Inspect pubspec", "arguments": {"path": "pubspec.yaml"}}],
        })
        parsed = parse_structured(envelope, raw)
        self.assertIsNone(parsed.result)
        self.assertEqual(len(parsed.calls), 1)
        self.assertEqual(parsed.calls[0].name, "read_file")
        self.assertEqual(parsed.calls[0].arguments, {"path": "pubspec.yaml"})

    def test_apply_patch_handles_unique_whitespace_mismatch(self):
        from flutterforge.contracts import FileChange, Patch
        from flutterforge.skills import apply_patch

        files = {"pubspec.yaml": "name: app\nenvironment:\n  sdk: ^4.0.0\n"}
        patch = Patch(
            summary="Fix SDK constraint",
            changes=[FileChange(
                path="pubspec.yaml",
                operation="replace",
                before="environment:\n    sdk: ^4.0.0  ",
                after="environment:\n  sdk: '^3.5.0'",
            )],
        )
        updated = apply_patch(files, patch, {"pubspec.yaml"})
        self.assertIn("sdk: '^3.5.0'", updated["pubspec.yaml"])

    def test_evidence_includes_pubspec_for_sdk_version_solving_failure(self):
        from flutterforge.diagnostics import evidence

        files = {"pubspec.yaml": "name: flutter_core\nenvironment:\n  sdk: '>4.0.0'\n"}
        log = (
            "Resolving dependencies...\n"
            "The current Dart SDK version is 3.13.4.\n"
            "Because flutter_core requires SDK version >4.0.0, version solving failed.\n"
        )
        report = evidence(files, log, [{"name": "pub get", "exit_code": 1}])
        self.assertEqual(report["gate"], "pub get")
        self.assertTrue(any(loc["path"] == "pubspec.yaml" for loc in report["locations"]))

    async def test_repair_deterministically_fixes_future_dart_sdk_constraint(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(root)
            bad_source = {
                **SOURCE,
                "pubspec.yaml": "name: flutter_core\nenvironment:\n  sdk: '>4.0.0'\n",
            }
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                proj = api.post("/api/projects", json={"name": "FlutterCore", "files": bad_source}).json()
                job = api.post(f"/api/projects/{proj['id']}/repair", json={
                    "prompt": "Fix pub get",
                    "expected_revision": proj["revision"],
                    "require_approval": False,
                }).json()
            claimed = store.claim(1)
            attempts = 0

            async def fake_validate(files):
                nonlocal attempts
                from flutterforge.contracts import revision
                attempts += 1
                if ">4.0.0" in files["pubspec.yaml"]:
                    return {
                        "passed": False,
                        "steps": [{"name": "scaffold", "exit_code": 0}, {"name": "pub get", "exit_code": 1}],
                        "logs": (
                            "The current Dart SDK version is 3.13.4.\n"
                            "Because flutter_core requires SDK version >4.0.0, version solving failed.\n"
                        ),
                        "duration_ms": 5,
                        "preview": None,
                    }
                return {
                    "passed": True,
                    "steps": [{"name": "scaffold", "exit_code": 0}, {"name": "pub get", "exit_code": 0}],
                    "logs": "ok",
                    "duration_ms": 5,
                    "preview": {"key": "testkey", "revision": revision(files)},
                }

            await execute_job(store, FakeModel(), ToolRegistry(fake_validate), claimed, "python")
            final_job = store.job("local-studio", job["id"])
            self.assertEqual(final_job["status"], "completed", final_job.get("error"))
            self.assertEqual(attempts, 2)
            updated_project = store.project("local-studio", proj["id"])
            self.assertIn("sdk: '^3.5.0'", updated_project["files"]["pubspec.yaml"])

    def test_full_file_replace_allowed_for_small_files_and_rejected_for_large(self):
        from flutterforge.contracts import FileChange, Patch
        from flutterforge.skills import apply_patch

        small_files = {"lib/main.dart": "void main() {}\n"}
        patch = Patch(
            summary="Replace small file",
            changes=[FileChange(path="lib/main.dart", operation="replace", before=None, after="void main() => runApp();\n")],
        )
        updated = apply_patch(small_files, patch, {"lib/main.dart"})
        self.assertEqual(updated["lib/main.dart"], "void main() => runApp();\n")

        large_files = {"lib/big.dart": "a" * 35000}
        large_patch = Patch(
            summary="Replace large file",
            changes=[FileChange(path="lib/big.dart", operation="replace", before=None, after="b")],
        )
        with self.assertRaises(ValueError):
            apply_patch(large_files, large_patch, {"lib/big.dart"})

    async def test_deterministic_repair_fixes_const_and_missing_material_import(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(root)
            bad_source = {
                **SOURCE,
                "lib/main.dart": "Widget buildApp() => const Text('hi');\n",
            }
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                proj = api.post("/api/projects", json={"name": "ConstApp", "files": bad_source}).json()
                job = api.post(f"/api/projects/{proj['id']}/repair", json={
                    "prompt": "Fix analyze",
                    "expected_revision": proj["revision"],
                    "require_approval": False,
                }).json()
            claimed = store.claim(1)
            attempts = 0

            async def fake_validate(files):
                nonlocal attempts
                from flutterforge.contracts import revision
                attempts += 1
                if "package:flutter/material.dart" not in files["lib/main.dart"]:
                    return {
                        "passed": False,
                        "steps": [{"name": "scaffold", "exit_code": 0}, {"name": "pub get", "exit_code": 0},
                                  {"name": "format", "exit_code": 0}, {"name": "analyze", "exit_code": 1}],
                        "logs": (
                            "lib/main.dart:1:1: Undefined class 'Widget'.\n"
                            "lib/main.dart:1:26: Invalid constant value.\n"
                        ),
                        "duration_ms": 5,
                        "preview": None,
                    }
                return {
                    "passed": True,
                    "steps": [{"name": "scaffold", "exit_code": 0}, {"name": "pub get", "exit_code": 0},
                              {"name": "format", "exit_code": 0}, {"name": "analyze", "exit_code": 0}],
                    "logs": "ok",
                    "duration_ms": 5,
                    "preview": {"key": "testkey", "revision": revision(files)},
                }

            await execute_job(store, FakeModel(), ToolRegistry(fake_validate), claimed, "python")
            final_job = store.job("local-studio", job["id"])
            self.assertEqual(final_job["status"], "completed", final_job.get("error"))
            self.assertEqual(attempts, 2)
            updated_main = store.project("local-studio", proj["id"])["files"]["lib/main.dart"]
            self.assertIn("package:flutter/material.dart", updated_main)
            self.assertNotIn("const Text", updated_main)

    def test_apply_patch_idempotent_create_and_missing_replace(self):
        from flutterforge.contracts import FileChange, Patch
        from flutterforge.skills import apply_patch

        files = {"lib/a.dart": "void a() {}\n"}
        patch = Patch(
            summary="Handle duplicate create and missing replace",
            changes=[
                FileChange(path="lib/a.dart", operation="create", before=None, after="void a() {}\n"),
                FileChange(path="lib/b.dart", operation="replace", before=None, after="void b() {}\n"),
            ],
        )
        updated = apply_patch(files, patch, {"lib/a.dart", "lib/b.dart"})
        self.assertEqual(updated["lib/a.dart"], "void a() {}\n")
        self.assertEqual(updated["lib/b.dart"], "void b() {}\n")

    def test_deterministic_repair_fixes_hallucinated_package_import(self):
        from flutterforge.workflow import Workflow

        wf = Workflow.__new__(Workflow)
        wf.files = {
            "pubspec.yaml": "name: spendwise\nenvironment:\n  sdk: '^3.5.0'\n",
            "lib/models/expense.dart": "class Expense {}\n",
            "lib/main.dart": "import 'package:wrong_app/models/expense.dart';\n",
        }
        applied = wf._deterministic_repair(
            "lib/main.dart:1:8: Target of URI doesn't exist: 'package:wrong_app/models/expense.dart'.",
            {"gate": "analyze", "locations": [{"path": "lib/main.dart", "line": 1}]},
        )
        self.assertTrue(applied)
        self.assertIn("package:spendwise/models/expense.dart", wf.files["lib/main.dart"])

    def test_deterministic_repair_fixes_flutter_version_confused_as_dart_sdk(self):
        from flutterforge.workflow import Workflow

        wf = Workflow.__new__(Workflow)
        wf.files = {
            "pubspec.yaml": "name: flutter_core\nenvironment:\n  sdk: '>=3.24.0 <4.0.0'\n",
        }
        applied = wf._deterministic_repair(
            "The current Dart SDK version is 3.13.4.\nBecause flutter_core requires SDK version >=3.24.0 <4.0.0, version solving failed.",
            {"gate": "pub get", "locations": [{"path": "pubspec.yaml", "line": 3}]},
        )
        self.assertTrue(applied)
        self.assertIn("sdk: '^3.5.0'", wf.files["pubspec.yaml"])

    async def test_swarm_handoffs_and_rag_crawl_coordinate_across_waves(self):
        from flutterforge.contracts import Architecture, Design, FileAssignment, FileChange, Patch, Product
        from flutterforge.models import ModelResponse

        seen_contexts = []

        class SwarmGateway(FakeModel):
            async def generate(self, role, instruction, context, output, on_reasoning=None, effort="balanced"):
                seen_contexts.append((role, context.get("assigned_paths"), context))
                if role == "architecture":
                    return ModelResponse(Architecture(
                        pattern="Feature-first ChangeNotifier",
                        decisions=["Use Expense model"],
                        navigation=["Bottom bar"],
                        models=["Expense"],
                        endpoints=[],
                        dependencies=[],
                        files=[
                            FileAssignment(path="pubspec.yaml", purpose="Manifest", role="flutter", depends_on=[]),
                            FileAssignment(path="lib/models/expense.dart", purpose="Expense model", role="flutter", depends_on=["pubspec.yaml"]),
                            FileAssignment(path="lib/main.dart", purpose="App entry", role="flutter", depends_on=["lib/models/expense.dart"]),
                            FileAssignment(path="test/widget_test.dart", purpose="Test", role="qa", depends_on=["lib/main.dart"]),
                        ],
                    ), {"model": "fake", "cost": None})
                if role == "flutter":
                    target = context["assigned_paths"][0]
                    if target == "pubspec.yaml":
                        return ModelResponse(Patch(summary="Manifest", changes=[
                            FileChange(path="pubspec.yaml", operation="create", after="name: spendwise\nenvironment:\n  sdk: '^3.5.0'\n"),
                        ]), {"model": "fake", "cost": None})
                    if target == "lib/models/expense.dart":
                        return ModelResponse(Patch(summary="Created Expense model", changes=[
                            FileChange(path="lib/models/expense.dart", operation="create", after="class Expense { final double amount; const Expense(this.amount); }\n"),
                        ]), {"model": "fake", "cost": None})
                    if target == "lib/main.dart":
                        return ModelResponse(Patch(summary="Created main entry", changes=[
                            FileChange(path="lib/main.dart", operation="create", after="void main() {}\n"),
                        ]), {"model": "fake", "cost": None})
                if role == "qa":
                    return ModelResponse(Patch(summary="Created test", changes=[
                        FileChange(path="test/widget_test.dart", operation="create", after="void main() {}\n"),
                    ]), {"model": "fake", "cost": None})
                return await super().generate(role, instruction, context, output, on_reasoning=on_reasoning, effort=effort)

        class FakeCrawler:
            timeout = 10.0

            async def search(self, query):
                return {"query": query, "engine": "duckduckgo", "results": [
                    {"title": "Flutter 3.29 docs", "url": "https://docs.flutter.dev/release/whats-new", "snippet": "Latest updates"},
                ]}

            async def read(self, url):
                return {"url": url, "title": "Flutter 3.29 docs", "markdown": "Impeller and Material 3 updates."}

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
            store = Store(root)
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                proj = api.post("/api/projects", json={"name": "SpendWise", "files": {}}).json()
                job = api.post(f"/api/projects/{proj['id']}/generate", json={
                    "prompt": "Build SpendWise using the latest Flutter 2026 docs.",
                    "expected_revision": proj["revision"],
                    "require_approval": False,
                    "search": True,
                }).json()
            claimed = store.claim(1)

            async def fake_validate(files):
                from flutterforge.contracts import revision
                return {"passed": True, "steps": [{"name": "scaffold", "exit_code": 0}], "logs": "ok",
                        "duration_ms": 5, "preview": {"key": "testkey", "revision": revision(files)}}

            await execute_job(store, SwarmGateway(), ToolRegistry(fake_validate), claimed, "python", crawler=FakeCrawler())
            final_job = store.job("local-studio", job["id"])
            self.assertEqual(final_job["status"], "completed", final_job.get("error"))

            main_ctx = next(ctx for role, paths, ctx in seen_contexts if role == "flutter" and paths == ["lib/main.dart"])
            self.assertIn("lib/models/expense.dart", main_ctx["dependency_contracts"])
            self.assertTrue(any(h["paths"] == ["lib/models/expense.dart"] for h in main_ctx["dependency_handoffs"]))
            self.assertEqual(main_ctx["swarm_board"]["lib/models/expense.dart"]["status"], "landed")
            self.assertTrue(main_ctx.get("web_pages"))
            self.assertIn("Impeller", main_ctx["web_pages"][0]["excerpt"])
            self.assertTrue(any("lib/models/expense.dart" in item["content"] for item in main_ctx.get("inbox", [])))

    async def test_native_multi_tool_calls_specialist_edit_and_symbol_refs(self):
        import httpx
        from flutterforge.agent_tools import tool_catalog
        from flutterforge.config import Provider
        from flutterforge.contracts import Patch
        from flutterforge.models import ModelGateway
        from flutterforge.skills import project_inventory

        flutter_tools = {t["name"] for t in tool_catalog("flutter")}
        self.assertIn("patch_file", flutter_tools)
        self.assertIn("write_file", flutter_tools)
        self.assertNotIn("delete_file", flutter_tools)

        inv = project_inventory({
            "lib/models/item.dart": "class Item {}\n",
            "lib/main.dart": "import 'models/item.dart';\nvoid build() { Item(); }\n",
        }, "Item")
        self.assertIn("Item", inv["lib/models/item.dart"]["referenced_by"])
        self.assertIn("lib/main.dart", inv["lib/models/item.dart"]["referenced_by"]["Item"])

        turn = 0

        async def handler(request):
            nonlocal turn
            turn += 1
            body = json.loads(request.content)
            if turn == 1:
                tool_names = {t["function"]["name"] for t in body["tools"]}
                self.assertIn("read_file", tool_names)
                self.assertIn("patch_file", tool_names)
                self.assertEqual(body["tool_choice"], "auto")
                return httpx.Response(200, json={
                    "choices": [{
                        "finish_reason": "tool_calls",
                        "message": {
                            "tool_calls": [
                                {"index": 0, "function": {"name": "read_file", "arguments": json.dumps({"path": "lib/main.dart"})}},
                                {"index": 1, "function": {"name": "list_files", "arguments": json.dumps({"path": ""})}},
                            ],
                        },
                    }],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 10},
                })
            return httpx.Response(200, json={
                "choices": [{
                    "finish_reason": "tool_calls",
                    "message": {
                        "tool_calls": [
                            {"index": 0, "function": {"name": "submit_result", "arguments": json.dumps({"result": {"summary": "Done", "changes": []}, "calls": []})}},
                        ],
                    },
                }],
                "usage": {"prompt_tokens": 10, "completion_tokens": 10},
            })

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            native_provider = Provider(base_url="https://model.example/v1", api_key="test-key", model="test-model", tools=True)
            settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": native_provider})
            store = Store(root)
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                proj = api.post("/api/projects", json={"name": "NativeApp", "files": SOURCE}).json()
                api.post(f"/api/projects/{proj['id']}/repair", json={
                    "prompt": "Inspect", "expected_revision": proj["revision"], "require_approval": False,
                })
            claimed = store.claim(1)
            from flutterforge.agent_tools import AgentTools
            runtime = AgentTools(store, claimed, "flutter", dict(SOURCE), "native-test")
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
                res = await ModelGateway(settings, http, use_sdk=False).run_agent(
                    "flutter", "Inspect and finish", {}, Patch, runtime, effort="balanced",
                )
            self.assertEqual(res.output.summary, "Done")
            self.assertEqual(turn, 2)

    def test_fallback_routing_dart_constructors_and_steer_endpoint(self):
        from flutterforge.config import Provider
        from flutterforge.models import ModelGateway
        from flutterforge.skills import index_file

        indexed = index_file(
            "lib/models/budget.dart",
            "export 'expense.dart';\nclass Budget {\n  const Budget({required this.limit});\n  final double limit;\n}\n",
        )
        self.assertEqual(indexed["exports"], ["expense.dart"])
        self.assertTrue(any(c.startswith("Budget(") for c in indexed["constructors"]))

        primary = Provider(base_url="https://primary.example/v1", api_key="k1", model="fast-model")
        strong = Provider(base_url="https://strong.example/v1", api_key="k2", model="deep-reasoning-model")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            settings = Settings(
                data_dir=root, local_token=LOCAL_TOKEN,
                providers={"default": primary, "fallback": strong},
            )
            gateway = ModelGateway(settings, None, use_sdk=False)
            self.assertEqual(gateway.route("repair", fallback=False)[0], "default")
            self.assertEqual(gateway.route("repair", fallback=True)[0], "fallback")

            store = Store(root)
            with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                proj = api.post("/api/projects", json={"name": "SteerApp", "files": SOURCE}).json()
                job = api.post(f"/api/projects/{proj['id']}/repair", json={
                    "prompt": "Fix build", "expected_revision": proj["revision"], "require_approval": False,
                }).json()
                steered = api.post(f"/api/jobs/{job['id']}/steer", json={"instructions": "Use dark theme"}).json()
                self.assertTrue(steered["ok"])
                _, events = store.events("local-studio", job["id"])
                self.assertTrue(any(e["type"] == "steering_received" and "dark theme" in e["message"] for e in events))

    def test_frontier_debugging_rules_and_test_log_extraction(self):
        from flutterforge.diagnostics import evidence
        from flutterforge.workflow import Workflow

        wf = Workflow.__new__(Workflow)
        wf.files = {
            "pubspec.yaml": "name: app\nenvironment:\n  sdk: '^3.5.0'\ndependencies:\n  flutter:\n    sdk: flutter\n  fl_chart: ^0.68.0\n  provider: ^6.1.2\n",
            "lib/main.dart": "final c = Colors.red.withOpacity(0.5);\nfinal p = MaterialStateProperty.all(c);\n",
        }
        pub_applied = wf._deterministic_repair(
            "Because app depends on fl_chart which doesn't exist in cache, version solving failed.",
            {"gate": "pub get", "locations": [{"path": "pubspec.yaml", "line": 7}]},
        )
        self.assertTrue(pub_applied)
        self.assertNotIn("fl_chart", wf.files["pubspec.yaml"])
        self.assertIn("provider", wf.files["pubspec.yaml"])

        api_applied = wf._deterministic_repair(
            "lib/main.dart:1:20: 'withOpacity' is deprecated.\nlib/main.dart:2:11: 'MaterialStateProperty' is deprecated.",
            {"gate": "analyze", "locations": [{"path": "lib/main.dart", "line": 1}]},
        )
        self.assertTrue(api_applied)
        self.assertIn("withValues(alpha: 0.5)", wf.files["lib/main.dart"])
        self.assertIn("WidgetStateProperty", wf.files["lib/main.dart"])

        big_log = ("info line\n" * 600) + "══╡ EXCEPTION CAUGHT BY FLUTTER TEST ╞══\nExpected: <5>\nActual: <3>\n" + ("stack frame\n" * 900)
        report = evidence(wf.files, big_log, [{"name": "test", "exit_code": 1}])
        self.assertIn("Expected: <5>", report["log"])
        self.assertIn("Actual: <3>", report["log"])

    def test_agent_decision_handles_echoed_context_keys_without_schema_crash(self):
        from pydantic import Field, create_model
        from flutterforge.agent_tools import ToolCall
        from flutterforge.contracts import Patch, Strict
        from flutterforge.models import parse_structured

        envelope = create_model(
            "AgentDecision",
            __base__=Strict,
            result=(Patch | None, None),
            calls=(list[ToolCall], Field(default_factory=list, max_length=3)),
        )
        # Case 1: Echoed context keys alongside valid Patch fields.
        raw_with_patch = json.dumps({
            "request": "Repair",
            "operation": "repair",
            "visual_context": None,
            "summary": "Fix syntax",
            "changes": [{"path": "lib/main.dart", "operation": "replace", "before": None, "after": "void main() {}\n"}],
        })
        parsed = parse_structured(envelope, raw_with_patch)
        self.assertIsNotNone(parsed.result)
        self.assertEqual(parsed.result.summary, "Fix syntax")

        # Case 2: Echoed context keys without result/calls -> normalizes to empty decision for clean nudge.
        raw_empty = json.dumps({"request": "Repair", "operation": "repair", "visual_context": None})
        parsed_empty = parse_structured(envelope, raw_empty)
        self.assertIsNone(parsed_empty.result)
        self.assertEqual(parsed_empty.calls, [])

    def test_normalize_pubspec_pins_offline_packages_and_dart_sdk(self):
        from flutterforge.workflow import Workflow

        raw = (
            "name: tally_mint\n"
            "environment:\n"
            "  sdk: '>=3.24.0 <4.0.0'\n"
            "dependencies:\n"
            "  flutter:\n"
            "    sdk: flutter\n"
            "  provider: ^6.0.0\n"
            "  fl_chart: ^0.68.0\n"
            "dev_dependencies:\n"
            "  flutter_test:\n"
            "    sdk: flutter\n"
            "  flutter_lints: ^4.0.0\n"
        )
        normalized = Workflow._normalize_pubspec(raw)
        self.assertIn("sdk: '^3.5.0'", normalized)
        self.assertIn("sdk: flutter", normalized)
        self.assertIn("provider: ^6.1.2", normalized)
        self.assertIn("flutter_lints: ^6.0.0", normalized)
        self.assertNotIn("fl_chart", normalized)

    def test_preflight_missing_widget_test_synthesizes_smoke_test(self):
        from flutterforge.workflow import Workflow

        test_src = Workflow._synthesize_smoke_test({
            "pubspec.yaml": "name: spend_wise\n",
            "lib/main.dart": "import 'package:flutter/material.dart';\nvoid main() => runApp(const SpendWiseApp());\nclass SpendWiseApp extends StatelessWidget { const SpendWiseApp({super.key}); @override Widget build(BuildContext c) => const MaterialApp(); }\n",
        })
        self.assertIn("package:spend_wise/main.dart", test_src)
        self.assertIn("SpendWiseApp()", test_src)

        async def run():
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                settings = Settings(data_dir=root, local_token=LOCAL_TOKEN, providers={"default": PROVIDER})
                store = Store(root)
                draft = {
                    "pubspec.yaml": "name: spend_wise\n",
                    "lib/main.dart": "import 'package:flutter/material.dart';\nvoid main() => runApp(const SpendWiseApp());\n",
                }
                with TestClient(create_app(settings, store=store), headers=HEADERS) as api:
                    proj = api.post("/api/projects", json={"name": "SpendWise", "files": draft}).json()
                    resp = api.post(f"/api/projects/{proj['id']}/repair", json={
                        "prompt": "Repair", "expected_revision": proj["revision"], "require_approval": False,
                    })
                    self.assertEqual(resp.status_code, 202, resp.text)
                job = store.claim(1)
                self.assertIsNotNone(job)
                wf = Workflow(store, None, None, job)
                await wf.repair(0, {"passed": False, "steps": [], "logs": "Add a Flutter test under test/ before verification."})
                self.assertIn("test/widget_test.dart", wf.files)
                self.assertIn("testWidgets", wf.files["test/widget_test.dart"])

        asyncio.run(run())

    def test_replace_missing_file_during_generate_and_batch_defaults(self):
        from flutterforge.contracts import FileChange, Patch
        from flutterforge.skills import apply_patch
        from flutterforge.workflow import BATCH_SIZE, SCREEN_BATCH_SIZE

        patch = Patch(summary="Create budgets screen", changes=[
            FileChange(path="lib/budgets_screen.dart", operation="replace", before="old", after="class BudgetsScreen {}\n"),
        ])
        with self.assertRaises(ValueError):
            apply_patch({}, patch, {"lib/budgets_screen.dart"})
        created = apply_patch({}, patch, {"lib/budgets_screen.dart"}, allow_create_on_replace=True)
        self.assertEqual(created["lib/budgets_screen.dart"], "class BudgetsScreen {}\n")
        self.assertGreaterEqual(BATCH_SIZE, 5)
        self.assertEqual(SCREEN_BATCH_SIZE, 2)

    def test_balanced_effort_enforces_streaming_idle_timeout(self):
        import httpx
        from flutterforge.config import Provider
        from flutterforge.contracts import Patch
        from flutterforge.models import ModelFailure, ModelGateway
        import flutterforge.models as models_mod

        class SlowStream(httpx.AsyncByteStream):
            async def __aiter__(self):
                await asyncio.sleep(5)
                yield b""

        async def handler(request):
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=SlowStream())

        async def run():
            original_idle = models_mod.FAST_IDLE_SECONDS
            models_mod.FAST_IDLE_SECONDS = 0.05
            try:
                provider = Provider(
                    base_url="https://model.example/v1", api_key="k", model="slow-model",
                    streaming=True, timeout=5,
                )
                settings = Settings(data_dir=Path(tempfile.mkdtemp()), local_token=LOCAL_TOKEN, providers={"default": provider})
                async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
                    with self.assertRaises(ModelFailure):
                        await ModelGateway(settings, http, use_sdk=False).generate(
                            "flutter", "Return json", {}, Patch, effort="balanced",
                        )
            finally:
                models_mod.FAST_IDLE_SECONDS = original_idle

        asyncio.run(run())

    def test_dart_sanitizer_and_sanity_guard(self):
        from flutterforge.workflow import Workflow

        raw = "# Injection container\nimport 'package:flutter/material.dart';\nclass A {}\nexport 'supabase_service.dart';\n"
        cleaned = Workflow._sanitize_dart_content("lib/services/supabase_service.dart", raw)
        self.assertTrue(cleaned.startswith("// Injection container\n"))
        self.assertNotIn("export 'supabase_service.dart';", cleaned)
        self.assertIsNone(Workflow._dart_sanity_error("lib/services/supabase_service.dart", cleaned))
        self.assertIsNotNone(Workflow._dart_sanity_error("lib/main.dart", "void main() {\n  test('x', () {});\n}\n"))
        self.assertIsNotNone(Workflow._dart_sanity_error("lib/bad.dart", "class Broken {\n"))
        # Top-level test() inside lib/ is caught; inside test/ is allowed.
        self.assertIsNotNone(Workflow._dart_sanity_error("lib/main.dart", "test('x', () {});\n"))
        self.assertIsNone(Workflow._dart_sanity_error("test/main_test.dart", "test('x', () {});\n"))
        # Misplaced imports are hoisted and deduplicated; '\\$' before quote becomes '\$'.
        misplaced = (
            "// Header\n"
            "class DashboardScreen {\n"
            "  import '../models/transaction.dart';\n"
            "  final s = NumberFormat.currency(symbol: '\\\\$');\n"
            "}\n"
        )
        fixed = Workflow._sanitize_dart_content("lib/screens/dashboard_screen.dart", misplaced)
        self.assertLess(fixed.index("import '../models/transaction.dart';"), fixed.index("class DashboardScreen"))
        self.assertEqual(fixed.count("import '../models/transaction.dart';"), 1)
        self.assertIn("symbol: '\\$'", fixed)
        self.assertNotIn("symbol: '\\\\$'", fixed)
        # Multi-file repairs can submit >10 small edits in one Patch (up to 40).
        from flutterforge.contracts import FileChange, Patch
        big_patch = Patch(
            summary="Fix analyze issues",
            changes=[FileChange(path=f"lib/f{i}.dart", operation="create", after="class C {}\n") for i in range(18)],
        )
        self.assertEqual(len(big_patch.changes), 18)
        # Missing () on createState and Flutter 3.47 CardTheme -> CardThemeData are auto-fixed.
        t_src = (
            "class App extends StatefulWidget {\n"
            "  State<App> createState() => _AppState;\n"
            "}\n"
            "final theme = ThemeData(cardTheme: CardTheme(elevation: 0));\n"
        )
        t_fixed = Workflow._sanitize_dart_content("lib/theme.dart", t_src)
        self.assertIn("createState() => _AppState();", t_fixed)
        self.assertIn("cardTheme: CardThemeData(elevation: 0)", t_fixed)
        # Trailing comma in generic type argument list is auto-fixed.
        g_src = "return showModalBottomSheet<\n  void,\n>(\n  context: context,\n);"
        g_fixed = Workflow._sanitize_dart_content("lib/screens/transactions_screen.dart", g_src)
        self.assertNotIn("void,", g_fixed)
        self.assertIn(">(", g_fixed)

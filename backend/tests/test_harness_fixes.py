from __future__ import annotations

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

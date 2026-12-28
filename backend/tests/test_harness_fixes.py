from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from test_engine import HEADERS, LOCAL_TOKEN, PROVIDER, SOURCE, FakeModel

from flutterforge.api import create_app
from flutterforge.config import Settings
from flutterforge.contracts import Patch
from flutterforge.models import ModelResponse
from flutterforge.store import Store
from flutterforge.tools import ToolRegistry
from flutterforge.workflow import execute_job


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

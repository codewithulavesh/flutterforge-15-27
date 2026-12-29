"""Phase 2–6 regression cases, with no model credentials required."""

import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from flutterforge.agent_tools import AgentTools, ToolCall
from flutterforge.contracts import JobInput, ProjectInput, revision
from flutterforge.harness import compact_tools, failure_signature, focus_context, route_task
from flutterforge.models import ModelResponse
from flutterforge.skills import project_graph
from flutterforge.store import Store
from flutterforge.tools import DockerFlutter, ToolRegistry
from flutterforge.workflow import execute_job


class HarnessIntegration(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.store = Store(self.root)

    def start(self, files, prompt="Review this code", kind="chat"):
        project = self.store.create("owner", ProjectInput(name="Test", files=files))
        self.store.enqueue(
            "owner",
            project["id"],
            kind,
            JobInput(prompt=prompt, expected_revision=project["revision"], require_approval=False, effort="fast"),
        )
        return self.store.claim(1)

    async def test_sdk_generation_recovers_mixed_test_code_without_planner(self):
        prompt = (
            "Project: TallyMint\nDescription: Build a single-screen counter, no packages."
            "\nPlatform: web\nBackend: None\nState Management: provider"
        )
        job = self.start({}, prompt, "generate")
        calls = []

        class Gateway:
            def route(self, role):
                return role, SimpleNamespace(context_chars=30000, context_tokens=None)

            async def generate(self, role, instruction, context, output, **options):
                calls.append(role)
                assert "provider" not in context["request"]
                if len(calls) == 1:
                    source = "void main() {}\ntest('stray', () {});"
                elif role == "flutter":
                    assert "previous_rejection" in context
                    source = "void main() { print('Hello'); }"
                else:
                    source = "void main() { testWidgets('demo', (tester) async {}); }"
                return ModelResponse(output(source=source), {"model": "fixture"})

        async def validate(files):
            self.assertEqual(set(files), {"lib/main.dart", "pubspec.yaml", "test/widget_test.dart"})
            self.assertNotIn("stray", files["lib/main.dart"])
            return {"passed": True, "steps": [], "logs": "", "preview": {"revision": revision(files), "key": "a" * 32}}

        await execute_job(self.store, Gateway(), ToolRegistry(validate), job, "python")
        state = self.store.job("owner", job["id"])
        self.assertEqual(state["status"], "completed", state["error"])
        self.assertEqual(calls, ["flutter", "flutter", "qa"])

    async def test_edit_transaction_restore_stale_write_and_replay(self):
        files = {"lib/main.dart": "class Note {}\nvoid main() {}"}
        job = self.start(files)
        runtime = AgentTools(self.store, job, "assistant", files, "chat")
        stale = AgentTools(self.store, job, "assistant", dict(files), "another")
        start = await runtime.execute(
            ToolCall(name="read_range", arguments={"path": "lib/main.dart", "first": 1, "last": 1}), 0
        )
        self.assertEqual(start["content"], "class Note {}\n")
        changes = [
            {"operation": "replace", "path": "lib/main.dart", "before": "Note", "after": "Memo"},
            {"operation": "create", "path": "lib/b.dart", "after": "class Other {}"},
        ]
        edit = ToolCall(
            name="apply_patch",
            arguments={"expected_revision": start["revision"], "patch": {"summary": "Edit", "changes": changes}},
        )
        result = await runtime.execute(edit, 1)
        self.assertEqual(await runtime.execute(edit, 1), result)
        self.assertEqual(result["revision"], revision(files))
        with self.assertRaisesRegex(ValueError, "Stale"):
            await runtime.execute(edit, 2)
        with self.assertRaisesRegex(ValueError, "Working source changed"):
            await stale.execute(edit, 0)
        restore = ToolCall(
            name="restore_checkpoint", arguments={"expected_revision": result["revision"], "path": "lib/main.dart"}
        )
        await runtime.execute(restore, 3)
        self.assertIn("Note", files["lib/main.dart"])
        self.assertIn("lib/b.dart", files)
        self.assertEqual(files, self.store.working_source("owner", job["id"]))

    async def test_atomic_patch_conflict_cannot_save_partial_or_out_of_scope_work(self):
        files = {"a.dart": "class A {}"}
        job = self.start(files)
        runtime = AgentTools(self.store, job, "assistant", files, "chat")
        edit = ToolCall(
            name="apply_patch",
            arguments={
                "expected_revision": revision(files),
                "patch": {
                    "summary": "Bad",
                    "changes": [
                        {"path": "b.dart", "operation": "create", "after": "class B {}"},
                        {"path": "a.dart", "operation": "replace", "before": "missing", "after": "new"},
                    ],
                },
            },
        )
        with self.assertRaises(ValueError):
            await runtime.execute(edit, 0)
        self.assertEqual(files, job["source"])
        self.assertIsNone(self.store.step(job, "working-source"))
        specialist = AgentTools(self.store, job, "flutter", files, "flutter.1", read_only=True)
        with self.assertRaises(PermissionError):
            await specialist.execute(ToolCall(name="write_file", arguments={"path": "a.dart", "content": "x"}), 0)

    async def test_inspection_tools(self):
        files = {"lib/main.dart": "import 'note.dart';\nNote? current;", "lib/note.dart": "class Note {}"}
        runtime = AgentTools(self.store, self.start(files), "assistant", files, "chat")
        refs = await runtime.execute(ToolCall(name="find_references", arguments={"query": "Note"}), 0)
        self.assertEqual(len(refs["references"]), 2)
        graph = await runtime.execute(ToolCall(name="dependency_graph"), 1)
        self.assertEqual(graph["imports"]["lib/main.dart"], ["lib/note.dart"])
        self.assertIn("error", await runtime.execute(ToolCall(name="inspect_preview"), 2))
        with self.assertRaises(ValueError):
            await runtime.execute(
                ToolCall(name="flutter_check", arguments={"check": "test", "path": "../oops.dart"}), 3
            )

    def test_routing_preserves_service_and_existing_project_requirements(self):
        for kind, brief, files, level in [
            ("chat", "Help", {}, 0),
            ("modify", "Change label", {"a": "b"}, 1),
            ("generate", "Timer with no packages", {}, 2),
            ("generate", "Counter, no packages", {"a": "b"}, 3),
            ("generate", "Single screen login with no packages", {}, 4),
            ("modify", "Refactor", {str(i): "" for i in range(81)}, 5),
        ]:
            self.assertEqual(route_task(kind, brief, files, {}).level, level)
        self.assertNotEqual(route_task("generate", "Timer with no packages", {}, {"images": [{}]}).level, 2)

    def test_observations_and_failure_identity(self):
        entry = {
            "call": {"name": "run_command", "arguments": {"command": "flutter test"}},
            "output": {"code": 1, "output": "Expected zero"},
        }
        turns = [{"results": [entry]}, {"results": []}]
        memory = {}
        compact_tools(turns, memory, limit=500, turns=1)
        self.assertEqual(memory["failures"][0]["message"], "Expected zero")
        self.assertEqual(len(turns), 1)
        report = {"gate": "format", "locations": [{"path": "lib/a.dart"}], "log": "Expected ; line 2"}
        self.assertEqual(failure_signature(report), failure_signature({**report, "log": "Expected ; line 9"}))
        files = {"lib/a.dart": "class A {}", "lib/b.dart": "import 'a.dart';", "lib/main.dart": "z" * 10000}
        focused = focus_context(files, "Change a widget", "lib/b.dart", project_graph(files), {}, 500)
        self.assertEqual(list(focused)[:2], ["lib/b.dart", "lib/a.dart"])
        self.assertLessEqual(sum(map(len, focused.values())), 500)

    @unittest.skipUnless(os.environ.get("FF_TEST_DOCKER_IMAGE"), "Requires offline Flutter worker")
    async def test_parser_rejects_invalid_statement(self):
        worker = DockerFlutter(self.root, os.environ["FF_TEST_DOCKER_IMAGE"])
        with self.assertRaisesRegex(ValueError, "Dart syntax error"):
            await worker.check_syntax({"test/widget_test.dart": "void main() {}\nfoo.bar();"})
        await worker.check_syntax({"lib/main.dart": "void main() {}"})

    async def test_parser_outage_leaves_workspace_intact(self):
        from unittest.mock import patch

        files = {"lib/main.dart": "void main() {}"}
        job = self.start(files)
        runtime = AgentTools(self.store, job, "assistant", files, "chat", data_dir=self.root, flutter_image="fixture")
        self.addAsyncCleanup(runtime.close)
        with patch.object(DockerFlutter, "check_syntax", side_effect=OSError):
            with self.assertRaisesRegex(ValueError, "parser unavailable"):
                await runtime.execute(
                    ToolCall(
                        name="write_file", arguments={"path": "lib/main.dart", "content": "void main() => print(1);"}
                    ),
                    0,
                )
        self.assertEqual(files, job["source"])
        self.assertIsNone(self.store.step(job, "working-source"))
        self.assertIsNone(self.store.step(job, "tool:chat:0"))

    @unittest.skipUnless(os.environ.get("FF_TEST_TALLY_PREVIEW"), "Requires a built TallyMint preview")
    async def test_live_counter_interactions(self):
        from flutterforge.preview_probe import Probe, inspect_preview

        preview = Path(os.environ["FF_TEST_TALLY_PREVIEW"]).resolve()
        steps = [
            dict(action=action, label=label)
            for action, label in [
                ("expect", "0"),
                ("click", "Add one"),
                ("expect", "1"),
                ("click", "Reset"),
                ("expect", "0"),
            ]
        ]
        for width, height in [(320, 568), (1280, 800)]:
            result = await inspect_preview(
                preview.parent.parent, preview.name, Probe(width=width, height=height, steps=steps)
            )
            self.assertNotIn("error", result)
            self.assertEqual(result["steps"], steps)
            self.assertTrue((preview.parent.parent / result["capture"]).is_file())

    async def test_qa_waits_for_saved_source_without_explicit_dependencies(self):
        from flutterforge.workflow import Workflow

        work = Workflow(self.store, None, None, self.start({}, "Build planner", "generate"))
        work.architecture = {
            "files": [
                {"path": "test/app_test.dart", "role": "qa"},
                {"path": "lib/main.dart", "role": "flutter"},
                {"path": "pubspec.yaml", "role": "flutter"},
            ]
        }
        order = []

        async def batch(role, items, number, handoffs):
            path = items[0]["path"]
            order.append(path)
            if role == "qa":
                self.assertIn("lib/main.dart", self.store.step(work.job, "working-source"))
                self.assertEqual(work.swarm_board["lib/main.dart"]["status"], "landed")
                self.assertTrue(any("lib/main.dart" in msg["content"] for msg in self.store.inbox(work.job, "qa")))
            return {"summary": "Created", "changes": [{"operation": "create", "path": path, "after": "class A {}"}]}

        work.implement_batch = batch
        await work.implement()
        self.assertEqual(order, ["pubspec.yaml", "lib/main.dart", "test/app_test.dart"])
        _, events = self.store.events("owner", work.job["id"])
        boards = [e["board"] for e in events if e["type"] == "swarm_updated"]
        self.assertTrue(any(board["test/app_test.dart"]["status"] == "working" for board in boards))
        self.assertTrue(all(entry["status"] == "landed" for entry in boards[-1].values()))

    async def test_failed_producer_blocks_consumer_without_calling_it(self):
        from flutterforge.workflow import Workflow

        work = Workflow(self.store, None, None, self.start({}, "Build planner", "generate"))
        work.architecture = {
            "files": [
                {"path": "lib/screen.dart", "role": "flutter"},
                {"path": "test/app_test.dart", "role": "qa"},
            ]
        }

        async def fail(role, *args):
            self.assertEqual(role, "flutter")
            raise ValueError("Bad implementation")

        work.implement_batch = fail
        with self.assertRaisesRegex(ValueError, "Bad implementation"):
            await work.implement()
        self.assertEqual(work.swarm_board["lib/screen.dart"]["status"], "failed")
        self.assertEqual(work.swarm_board["test/app_test.dart"]["status"], "blocked")

    def test_diagnostics_do_not_add_imports_to_unrelated_files(self):
        from flutterforge.workflow import Workflow
        from flutterforge.diagnostics import evidence

        source = {"lib/a.dart": "void copy() => Clipboard.getData('text');", "lib/b.dart": "void main() {}"}
        work = Workflow(self.store, None, None, self.start(source, "Fix", "repair"))
        logs = "error • Undefined name 'Clipboard' • lib/a.dart:1:16\nwarning • unused variable • lib/b.dart:1:2"
        work._deterministic_repair(logs, evidence(source, logs, [{"name": "analyze", "exit_code": 1}]))
        self.assertIn("flutter/services.dart", work.files["lib/a.dart"])
        self.assertEqual(work.files["lib/b.dart"], source["lib/b.dart"])

    async def test_file_repairs_have_exclusive_paths_and_a_common_snapshot(self):
        from flutterforge.workflow import Workflow
        from flutterforge.contracts import Patch

        files = {"lib/a.dart": "class A { int x = 1; }", "lib/b.dart": "class B { int x = 1; }"}
        work = Workflow(self.store, None, None, self.start(files, "Fix", "repair"))

        async def model(task, role, context, *, instruction, validate):
            path = context["allowed_paths"][0]
            self.assertEqual(work.files, files)

            def proposal(target):
                return Patch.model_validate(
                    {
                        "summary": "Fix value",
                        "changes": [{"path": target, "operation": "replace", "before": "x = 1", "after": "x = 2"}],
                    }
                )

            with self.assertRaises(ValueError):
                validate(proposal("lib/unassigned.dart"))
            validate(proposal(path))
            return proposal(path).model_dump()

        work.model = model
        await work.repair_files("repair.1", {key: ["bad value"] for key in files})
        self.assertEqual(
            self.store.step(work.job, "working-source"), {p: v.replace("1", "2") for p, v in files.items()}
        )

    def test_provider_smoke_invokes_real_entry_and_local_navigation_is_planned(self):
        from flutterforge.workflow import Workflow

        test = Workflow._synthesize_smoke_test(
            {"pubspec.yaml": "name: campus", "lib/main.dart": "void main()=>runApp(Provider(child: Home()));"}
        )
        self.assertIn("app.main", test)
        self.assertNotIn("Text('Smoke test')", test)
        self.assertEqual(
            route_task("generate", "Two-screen counter with navigation, no packages", {}, {}).strategy, "planned"
        )

    def test_inbox_keeps_latest_steering_after_many_messages(self):
        job = self.start({})
        for i in range(43):
            self.store.send_message(job, str(i), "user", "coordinator", str(i))
        inbox = self.store.inbox(job, "coordinator")
        self.assertEqual([msg["content"] for msg in inbox], list(map(str, range(3, 43))))

    def test_widget_repair_supplies_real_controls_and_failing_test(self):
        from flutterforge.workflow import Workflow

        files = {"lib/main.dart": "Checkbox(value: done, onChanged: toggle)",
                 "test/ui_test.dart": "find.byIcon(Icons.check_box);",
                 "test/other_test.dart": "unrelated"}
        work = Workflow(self.store, None, None, self.start(files, "Fix", "repair"))
        ctx = work._widget_test_context({"test/ui_test.dart"})
        self.assertEqual(ctx["exact_sources"], {"test/ui_test.dart": files["test/ui_test.dart"]})
        self.assertEqual(ctx["widget_test_context"]["lib/main.dart"], [files["lib/main.dart"]])
        self.assertEqual(work._widget_test_context({"lib/main.dart"}), {})

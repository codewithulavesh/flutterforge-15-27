import asyncio
import tempfile
import unittest
from unittest.mock import AsyncMock, patch
from pathlib import Path

from flutterforge.contracts import Architecture, JobInput, ProjectInput
from flutterforge.store import Conflict, Missing, Store
from flutterforge.tools import DockerFlutter, ToolRegistry
from flutterforge.workflow import Workflow, execute_job


class GenerationDraftTests(unittest.IsolatedAsyncioTestCase):
    def test_offline_lints_repair_only_changes_new_manifest(self):
        flow = Workflow(self.store, None, None, self.begin())
        log = "Because tallymint depends on flutter_lints ^30.0.1 which doesn't match any versions, version solving failed."
        manifest = "dev_dependencies:\n  flutter_lints: ^30.0.1 # lint rules\n"
        flow.files = {"pubspec.yaml": manifest}
        self.assertTrue(flow._deterministic_repair(log, {"gate": "pub get"}))
        self.assertEqual(flow.files["pubspec.yaml"], manifest.replace("30.0.1", "6.0.0"))
        flow.original = {"pubspec.yaml": manifest}
        flow.files = dict(flow.original)
        self.assertEqual(flow._deterministic_repair(log, {"gate": "pub get"}), [])

    def test_dart_plan_resolves_bare_dependencies_before_scheduling(self):
        flow = Workflow(self.store, None, None, self.begin())
        plan = Architecture(pattern="local", decisions=["local"], navigation=[], models=[], endpoints=[],
                            dependencies=[], files=[
            dict(path="lib/counter_screen.dart", role="flutter", purpose="screen",
                 depends_on=["counter_provider.dart", "theme.dart"]),
            dict(path="lib/styles/theme.dart", role="flutter", purpose="theme"),
        ])
        flow.complete_flutter_assignments(plan)
        flow.architecture = plan.model_dump()
        self.assertEqual(flow._implementation_dependencies()["lib/counter_screen.dart"],
                         {"lib/counter_provider.dart", "lib/styles/theme.dart"})
        plan.files[0].depends_on = ["theme.dart"]
        plan.files.append(plan.files[1].model_copy(update={"path": "lib/other/theme.dart"}))
        flow.complete_flutter_assignments(plan)
        flow.architecture = plan.model_dump()
        with self.assertRaisesRegex(ValueError, "Unknown dependency"):
            flow._implementation_dependencies()

    async def test_worker_warmup_and_precheck_timeout_cleanup(self):
        tools = ToolRegistry(DockerFlutter(Path("."), "unused"))
        warm, analysis, cleanup = AsyncMock(), AsyncMock(), AsyncMock()
        analysis.returncode = None
        analysis.communicate.side_effect = TimeoutError
        with patch("asyncio.create_subprocess_exec", side_effect=[warm, analysis, cleanup]) as spawn:
            await tools.warm_worker()
            warm.wait.assert_awaited_once()
            result = await tools.precheck_dart({"pubspec.yaml": "name: demo", "lib/main.dart": "void main() {}"},
                                               {"lib/main.dart"})
            self.assertIsNone(result)
            self.assertEqual(spawn.await_args.args[:3], ("docker", "rm", "-f"))
            cleanup.wait.assert_awaited_once()
            analysis.wait.assert_awaited_once()

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store = Store(Path(temp.name))
        self.key = self.store.create("owner", ProjectInput(name="Journal", files={}))["id"]

    def begin(self, kind="generate", prompt="Journal"):
        revision = self.store.project("owner", self.key)["revision"]
        self.store.enqueue("owner", self.key, kind, JobInput(prompt=prompt, expected_revision=revision))
        return self.store.claim(1)

    async def test_validation_names_only_missing_inputs_and_reports_a_failed_gate(self):
        project = self.store.project("owner", self.key)
        self.store.replace("owner", self.key, project["revision"], {
            "pubspec.yaml": "name: journal", "test/home_test.dart": "void main() {}",
        })
        job = self.begin("validate")
        tools = ToolRegistry(DockerFlutter(Path("."), "unused"))
        await execute_job(self.store, None, tools, job, "python")
        result, events = self.store.events("owner", job["id"])
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "The project needs lib/main.dart.")
        self.assertEqual([e["message"] for e in events if e["type"] == "validation_gate"], ["Preflight: failed"])

    async def test_blocked_entry_survives_failed_screen_and_stray_file(self):
        job = self.begin()
        flow = Workflow(self.store, None, None, job)
        screen, entry = "lib/ui/screen.dart", "lib/main.dart"
        flow.architecture = {"files": [
            {"role": "flutter", "path": screen},
            {"role": "flutter", "path": entry, "depends_on": [screen]},
        ]}
        async def batch(role, items, number, handoffs):
            if items[0]["path"] == screen:
                raise ValueError("screen failed")
            return {"summary": "entry", "changes": [
                {"operation": "create", "path": entry, "after": "void main() => runApp(Screen());"},
                {"operation": "create", "path": screen, "after": "stray output"}]}
        flow.implement_batch = batch
        with self.assertRaisesRegex(ValueError, "screen failed"):
            await flow.implement()
        self.assertEqual(self.store.working_source("owner", job["id"]),
                         {entry: "void main() => runApp(Screen());"})

    async def test_ready_consumer_starts_before_unrelated_batch_finishes(self):
        job = self.begin()
        work = Workflow(self.store, None, None, job)
        fast, slow, consumer = ("lib/ui/a.dart", "lib/ui/b.dart", "lib/ui/c.dart")
        work.architecture = {"files": [
            {"role": "flutter", "path": fast}, {"role": "flutter", "path": slow},
            {"role": "flutter", "path": consumer, "depends_on": [fast]},
        ]}
        started = asyncio.Event()
        order = []

        async def batch(role, items, number, handoffs):
            path = items[0]["path"]
            if path == slow:
                await asyncio.wait_for(started.wait(), timeout=2)
            if path == consumer:
                self.assertIn(fast, self.store.working_source("owner", job["id"]))
                self.assertNotIn(slow, work.files)
                started.set()
            order.append(path)
            return {"summary": "screen", "changes": [
                {"operation": "create", "path": path, "after": "class Screen {}"}]}

        work.implement_batch = batch
        work.job["input"]["require_approval"] = False
        await work.implement()
        self.assertLess(order.index(consumer), order.index(slow))
        self.assertEqual(set(work.files), {fast, slow, consumer})

    async def test_partial_wave_survives_failure_and_chat_counts_saved_files_without_model(self):
        job = self.begin()
        work = Workflow(self.store, None, None, job)
        paths = ["lib/ui/broken.dart", "lib/ui/saved.dart"]
        work.architecture = {"files": [{"role": "flutter", "path": path} for path in paths]}

        async def batch(role, items, number, handoffs):
            if items[0]["path"] == paths[0]:
                raise ValueError("missing assigned screen")
            await asyncio.sleep(0)
            return {"summary": "saved screen", "changes": [
                {"operation": "create", "path": paths[1], "after": "class Screen {}"}]}

        work.implement_batch = batch
        with self.assertRaisesRegex(ValueError, "missing assigned screen"):
            await work.implement()
        source = {paths[1]: "class Screen {}"}
        self.assertEqual(self.store.working_source("owner", job["id"]), source)
        self.store.settle(job, "failed", error="missing screen")
        project = self.store.project("owner", self.key)
        self.assertEqual(project["files"], source)
        self.assertIsNone(project["preview"])
        self.assertTrue(self.store.is_draft("owner", self.key, project["revision"]))
        with self.assertRaises(Missing):
            self.store.compare_job_source("owner", job["id"])
        chat = self.begin("chat", "how many files are there in this project ?")
        await execute_job(self.store, None, None, chat, "python")
        self.assertEqual(self.store.job("owner", chat["id"])["result"]["reply"], "This project contains 1 file.")
        self.store.action("owner", job["id"], "retry")
        retry = self.store.claim(1)
        self.assertEqual(retry["source"], {})
        self.assertEqual(retry["revision"], project["revision"])

    def test_cancellation_preserves_draft_and_stale_job_cannot_replace_user_edits(self):
        job = self.begin()
        self.store.save_working_source(job, {"lib/a.dart": "draft"})
        self.store.action("owner", job["id"], "cancel")
        self.assertEqual(self.store.project("owner", self.key)["files"], {"lib/a.dart": "draft"})
        second = self.begin()
        self.store.save_working_source(second, {"lib/a.dart": "new"})
        self.store.replace("owner", self.key, second["revision"], {"lib/a.dart": "manual"})
        self.store.settle(second, "failed")
        self.assertEqual(self.store.project("owner", self.key)["files"], {"lib/a.dart": "manual"})
        with self.assertRaises(Conflict):
            self.store.action("owner", second["id"], "retry")


class EntryContractTests(unittest.TestCase):
    def test_sdk_test_calls_entry_and_preserves_assertions(self):
        from flutterforge.scaffold import sdk_test_entry
        code = "import 'main.dart' as app;\n  await tester.pumpWidget(app.main());\n  expect(total, 1);"
        fixed = sdk_test_entry(code)
        self.assertEqual(fixed, "import 'package:forge_app/main.dart' as app;\n  app.main();\n  expect(total, 1);")
        self.assertEqual(sdk_test_entry(fixed), fixed)

    def test_dart_formatter_points_to_exact_line(self):
        from flutterforge.diagnostics import evidence
        result = evidence({"lib/app.dart": "one\ntwo\nthree"}, "line 2, column 4 of lib/app.dart: Expected ;")
        self.assertEqual(result["locations"][0]["line"], 2)
        self.assertEqual(result["locations"][0]["column"], 4)

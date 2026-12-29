import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from test_engine import HEADERS, LOCAL_TOKEN, PROVIDER, FakeModel

from flutterforge.agent_tools import AgentTools, ToolCall
from flutterforge.api import create_app
from flutterforge.config import Settings
from flutterforge.contracts import JobInput, Patch, ProjectInput, revision
from flutterforge.diagnostics import evidence
from flutterforge.models import ModelResponse
from flutterforge.store import Store
from flutterforge.terminal import TerminalSession, capture
from flutterforge.tools import ToolRegistry
from flutterforge.workflow import execute_job

FILES = {"lib/main.dart": "import 'theme.dart';\nvoid main() {}\n", "lib/theme.dart": "const theme = 1;\n"}


class RuntimeTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.store = Store(self.root)
        self.project = self.store.create("local-studio", ProjectInput(name="App", files=FILES))
        self.key = self.project["id"]

    def claim(self, kind="chat", **kwargs):
        self.store.enqueue("local-studio", self.key, kind, JobInput(prompt="Check the app", require_approval=False,
                           expected_revision=self.project["revision"], **kwargs))
        return self.store.claim(1)

    def test_inspection_requires_current_owned_preview(self):
        config = Settings(local_token=LOCAL_TOKEN, data_dir=self.root, providers={"default": PROVIDER})
        key = "b" * 32
        url = f"/api/projects/{self.key}/preview/{key}/inspect"
        with TestClient(create_app(config, store=self.store)) as api, patch("flutterforge.api.inspect_preview") as inspect:
            self.assertEqual(api.post(url, json={}).status_code, 401)
            self.assertEqual(api.post(url, headers=HEADERS, json={}).status_code, 409)
            other = self.store.create("other", ProjectInput(name="Private", files=FILES))
            self.assertEqual(api.post(url.replace(self.key, other["id"]), headers=HEADERS, json={}).status_code, 404)
            self.assertEqual(api.post(url, headers=HEADERS, json={"width": 9000}).status_code, 422)
            inspect.assert_not_awaited()
            with self.store.connect(write=True) as db:
                db("UPDATE ff_projects SET preview=? WHERE id=?", (json.dumps({"key":key,"revision":self.project["revision"]}),self.key))
            inspect.return_value = {"tree":"button Save","image":"abc"}
            response = api.post(url, headers=HEADERS, json={"width":390})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["image"], "abc")
            self.assertEqual(response.headers["cache-control"], "no-store")
            inspect.side_effect = OSError("unavailable")
            self.assertEqual(api.post(url, headers=HEADERS, json={}).status_code, 503)

    async def test_terminal_http_stream_directory_history_and_owner(self):
        config = Settings(local_token=LOCAL_TOKEN, data_dir=self.root, providers={"default": PROVIDER})
        with TestClient(create_app(config, store=self.store), headers=HEADERS) as api:
            self.assertEqual(api.get("/api/health").status_code, 200)
            def run(command):
                return api.post("/api/terminal/run", json={"project_id": self.key, "command": command})

            self.assertEqual(run("cd lib").json()["cwd"], "/lib")
            response = api.post("/api/terminal/stream", json={"project_id": self.key, "command": "cat main.dart"})
            events = [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]
            self.assertEqual(events[-1]["code"], 0)
            self.assertIn("theme.dart", events[0]["text"])
            self.assertIn("cat main.dart", run("history").json()["output"])
            self.assertEqual(run("cat ../../outside").status_code, 422)
            self.assertEqual(run("cat /etc/passwd").status_code, 422)
            self.assertEqual(run("bash").status_code, 422)
            self.assertEqual(run("flutter pub publish").status_code, 422)
            other = self.store.create("other", ProjectInput(name="Private", files=FILES))
            self.assertEqual(api.post("/api/terminal/run", json={"project_id": other["id"], "command": "ls"}).status_code, 404)

    async def test_real_pipes_exits_timeout_and_redaction(self):
        events = []
        async def emit(stream, text):
            events.append((stream, text))
        program = 'import sys; print("token=DoNotLog"); print("lib/main.dart:2:4", file=sys.stderr); sys.exit(3)'
        result = await capture([sys.executable, "-I", "-c", program], output=emit)
        self.assertEqual(result["code"], 3)
        self.assertEqual({s for s, _ in events}, {"stdout", "stderr"})
        self.assertNotIn("DoNotLog", str(events))
        diagnostic = evidence(FILES, result["output"])
        self.assertEqual(diagnostic["locations"][0]["line"], 2)
        self.assertEqual(diagnostic["related"], ["lib/theme.dart"])
        result = await capture([sys.executable, "-I", "-c", "import time; time.sleep(8)"], timeout=0.05)
        self.assertTrue(result["timedOut"])
        self.assertEqual(result["code"], 124)

    @patch("flutterforge.tools.DockerFlutter.check_syntax")
    async def test_multi_agent_inspection_patch_move_diff_and_log(self, parse):
        job = self.claim()
        files = dict(FILES)
        agents = [AgentTools(self.store, job, role, files, role, data_dir=self.root, flutter_image="fixture")
                  for role in ("flutter", "qa", "assistant")]
        for agent in agents:
            self.addAsyncCleanup(agent.close)
        cmd = ToolCall(name="run_command", arguments={"command": "wc -l lib/main.dart"})
        results = await asyncio.gather(*(agent.execute(cmd, 0) for agent in agents))
        self.assertTrue(all(r["code"] == 0 and "main.dart" in r["output"] for r in results))
        assistant = agents[-1]
        await assistant.execute(ToolCall(name="patch_file", arguments={"path": "lib/theme.dart",
                                "before": "1;", "after": "2;"}), 1)
        parse.assert_awaited_once_with({"lib/theme.dart": "const theme = 2;\n"})
        diff = await assistant.execute(ToolCall(name="file_diff", arguments={"path": "lib/theme.dart"}), 2)
        self.assertIn("+const theme = 2;", diff["diff"])
        await assistant.execute(ToolCall(name="move_file", arguments={"path": "lib/theme.dart",
                                "destination": "lib/core/colors.dart"}), 3)
        self.assertNotIn("lib/theme.dart", files)
        self.assertIn("lib/core/colors.dart", self.store.step(job, "working-source"))
        with self.assertRaises(PermissionError):
            await agents[0].execute(ToolCall(name="delete_file", arguments={"path": "lib/main.dart"}), 4)
        _, events = self.store.events("local-studio", job["id"])
        self.assertEqual(sum(e["type"] == "terminal_output" for e in events), 3)

    async def test_real_failure_localization_repair_and_reexecution(self):
        # Execute only this test's own constant fixtures. Production source never runs on the host.
        bad = "def total(a, b): return a - b\n"
        good = "def total(a, b): return a + b\n"
        files = {"backend/math_ops.py": bad}
        self.project = self.store.create("local-studio", ProjectInput(name="Math", files=files))
        self.key = self.project["id"]
        job = self.claim("repair")
        runs = []
        async def validate(source):
            code = source["backend/math_ops.py"]
            self.assertIn(code, (bad, good))
            path = self.root / "backend"
            path.mkdir(exist_ok=True)
            (path / "math_ops.py").write_text(code + "assert total(3, 2) == 5\n")
            result = await capture([sys.executable, "-I", "backend/math_ops.py"], cwd=self.root)
            runs.append(result["code"])
            return {"passed": not result["code"], "logs": result["output"], "duration_ms": result["duration_ms"],
                    "steps": [{"name": "service checks", "exit_code": result["code"]}],
                    "preview": {"key": "a"*32, "revision": revision(source)} if not result["code"] else None}

        class Repair(FakeModel):
            async def generate(inner, role, instruction, context, output, **kwargs):
                self.assertEqual(role, "repair")
                self.assertIn("AssertionError", context["validation"])
                self.assertEqual(context["diagnostics"]["locations"][0]["path"], "backend/math_ops.py")
                self.assertEqual(context["diagnostics"]["locations"][0]["line"], 2)
                return ModelResponse(Patch.model_validate({"summary": "Correct subtraction in total", "changes": [
                    {"path": "backend/math_ops.py", "operation": "replace", "before": "a - b", "after": "a + b"}]}),
                    {"model": "fixture"})

        await execute_job(self.store, Repair(), ToolRegistry(validate), job, "python")
        state, events = self.store.events("local-studio", job["id"])
        self.assertEqual(state["status"], "completed", state["error"])
        self.assertEqual(runs, [1, 0])
        self.assertEqual(self.store.project("local-studio", self.key)["files"]["backend/math_ops.py"], good)
        self.assertIn("debug_retry", [e["type"] for e in events])

    async def test_supervised_service_health_and_restart(self):
        session = TerminalSession(self.root, "fixture")
        calls = []
        async def docker(argv, **kwargs):
            calls.append(argv)
            if "uvicorn" in argv:
                await asyncio.sleep(10)
            return {"code": 0, "output": "200\n" if "python3" in argv else "", "timedOut": False}
        with patch("flutterforge.terminal.capture", docker):
            self.assertEqual((await session.run(FILES, "service api"))["code"], 0)
            await asyncio.sleep(0)
            self.assertEqual((await session.run(FILES, "service restart"))["code"], 0)
            await asyncio.sleep(0)
            self.assertEqual((await session.run(FILES, "service status"))["code"], 0)
            await session.close()
        self.assertEqual(sum("uvicorn" in args for args in calls), 2)
        self.assertEqual(sum("rm" in args for args in calls), 2)

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from flutterforge.agent_tools import AgentTools, ToolCall, tool_catalog
from flutterforge.config import Provider, Settings
from flutterforge.contracts import JobInput, ProjectInput, revision
from flutterforge.models import ModelGateway, _extract_embedded_tool_calls
from flutterforge.prompt_compiler import (
    STRICT_CODE_CONTRACT,
    compile_build_prompt,
    match_archetype,
    needs_enhancement,
)
from flutterforge.store import Store
from flutterforge.workflow import Workflow


class PromptCompilerTests(unittest.TestCase):
    def test_short_ecommerce_typo_prompt_expands_with_full_blueprint(self):
        result = compile_build_prompt("create a eccomerce")
        self.assertTrue(result.enhanced)
        self.assertEqual(result.archetype, "ecommerce")
        self.assertIn("Project: E-Commerce Storefront", result.compiled)
        self.assertIn("Description: create a eccomerce", result.compiled)
        self.assertIn("Cart & Checkout", result.compiled)
        self.assertIn("320px", result.compiled)
        self.assertIn("Acceptance Criteria:", result.compiled)

    def test_detailed_wizard_prompt_is_not_rewritten(self):
        wizard = (
            "Project: Custom App\n"
            "Description: Build a specialized inventory console.\n"
            "Platform: Flutter\n"
            "Backend: None\n"
        )
        self.assertFalse(needs_enhancement(wizard))
        result = compile_build_prompt(wizard)
        self.assertFalse(result.enhanced)
        self.assertEqual(result.compiled, wizard.strip())

    def test_archetype_matching_and_strict_contract(self):
        self.assertEqual(match_archetype("make a todo app").name, "todo")
        self.assertEqual(match_archetype("analytics dashboard").name, "dashboard")
        self.assertEqual(match_archetype("track my expenses").name, "finance")
        self.assertIn("STRICT ENGINEERING CONTRACT", STRICT_CODE_CONTRACT)
        self.assertIn("zero TODOs", STRICT_CODE_CONTRACT)
        self.assertIn("find.descendant(of: find.byType(TabBar)", STRICT_CODE_CONTRACT)
        self.assertIn("NEVER use ChangeNotifierProvider", STRICT_CODE_CONTRACT)

    def test_normalize_patch_truncates_long_summary_and_drops_noop_replace(self):
        from flutterforge.models import _normalize_patch
        from flutterforge.contracts import Patch

        raw = {
            "summary": "Fix explanation " * 60,  # > 900 chars
            "changes": [
                {"path": "lib/a.dart", "operation": "replace", "before": "x = 1;\n", "after": "  x = 1;\n"},
                {"path": "lib/b.dart", "operation": "replace", "before": "a = 1;", "content": "a = 2;"},
                {"path": "lib/c.dart", "operation": "replace", "before": "a = 1;", "after": None},
            ],
        }
        normalized = _normalize_patch(raw)
        parsed = Patch.model_validate(normalized)
        self.assertLessEqual(len(parsed.summary), 500)
        self.assertEqual(len(parsed.changes), 1)
        self.assertEqual(parsed.changes[0].path, "lib/b.dart")
        self.assertEqual(parsed.changes[0].after, "a = 2;")

    def test_sanitize_dart_content_strips_embedded_tests_from_lib(self):
        corrupted = (
            "import 'package:flutter/material.dart';\n"
            "import 'package:flutter_test/flutter_test.dart';\n"
            "void main() => runApp(const MaterialApp());\n"
            "testWidgets('smoke', (tester) async {\n"
            "  expect(1, 1);\n"
            "});\n"
        )
        cleaned = Workflow._sanitize_dart_content("lib/main.dart", corrupted)
        self.assertNotIn("flutter_test", cleaned)
        self.assertNotIn("testWidgets", cleaned)
        self.assertIn("runApp(const MaterialApp());", cleaned)
        self.assertIsNone(Workflow._dart_sanity_error("lib/main.dart", cleaned))

    def test_ui_modify_strips_unnecessary_pubspec_assignment(self):
        from flutterforge.contracts import Architecture, FileAssignment

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {"pubspec.yaml": "name: freshlist\n", "lib/main.dart": "void main() {}\n"}
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "modify", JobInput(
                prompt="can you add header as flutterforge boss",
                expected_revision=project["revision"],
                require_approval=False,
            ))
            job = store.claim(1)
            wf = Workflow(store, None, None, job)
            arch = Architecture(
                pattern="Layered",
                decisions=["Update header"],
                navigation=["Home"],
                models=[],
                endpoints=[],
                dependencies=[],
                files=[
                    FileAssignment(path="pubspec.yaml", role="flutter", purpose="Manifest"),
                    FileAssignment(path="lib/main.dart", role="flutter", purpose="Header", depends_on=["pubspec.yaml"]),
                ],
            )
            wf.complete_flutter_assignments(arch)
            self.assertEqual([f.path for f in arch.files], ["lib/main.dart"])
            self.assertEqual(arch.files[0].depends_on, [])


class ToolCallExtractionTests(unittest.TestCase):
    def test_extracts_prose_prefixed_json_tool_call(self):
        raw = (
            "I'll inspect the exact app_state excerpt first, then patch main.dart. "
            'JSON tool call: {"calls":[{"name":"read_range","arguments":{"path":"lib/app_state.dart","first":1,"last":200}}]}'
        )
        calls = _extract_embedded_tool_calls(raw)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["name"], "read_range")
        self.assertEqual(calls[0]["arguments"]["path"], "lib/app_state.dart")

    def test_ignores_plain_prose_and_trailing_text(self):
        self.assertIsNone(_extract_embedded_tool_calls("Use Map literals like {'a': 1} in Dart."))
        self.assertIsNone(_extract_embedded_tool_calls('{"calls":[{"name":"list_files"}]} and more text'))


class FullAccessPolicyTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Store(Path(self.temp.name))
        self.files = {
            "lib/main.dart": "void main() {}\n",
            "test/widget_test.dart": "void main() {}\n",
            "README.md": "hello\n",
        }
        self.project = self.store.create("owner", ProjectInput(name="Daybridge", files=self.files))
        self.store.enqueue(
            "owner",
            self.project["id"],
            "chat",
            JobInput(
                prompt="delete README.md",
                expected_revision=self.project["revision"],
                require_approval=True,
                access_mode="full_auto_sandbox",
            ),
        )
        self.job = self.store.claim(1)

    def test_tool_catalog_respects_full_access_flag(self):
        default_flutter = {t["name"] for t in tool_catalog("flutter")}
        self.assertNotIn("delete_file", default_flutter)

        full_flutter = {t["name"] for t in tool_catalog("flutter", full_access=True)}
        self.assertIn("delete_file", full_flutter)
        self.assertIn("apply_patch", full_flutter)
        self.assertIn("move_file", full_flutter)

        full_repair = {t["name"] for t in tool_catalog("repair", full_access=True)}
        self.assertIn("delete_file", full_repair)
        self.assertIn("apply_patch", full_repair)

        for ro_role in ("security", "performance"):
            names = {t["name"] for t in tool_catalog(ro_role, full_access=True)}
            self.assertNotIn("write_file", names)
            self.assertNotIn("delete_file", names)

    async def test_non_dart_delete_skips_dart_syntax_check(self):
        tools = AgentTools(
            self.store,
            self.job,
            "assistant",
            dict(self.files),
            "assistant",
            data_dir=Path(self.temp.name),
            flutter_image="fake-image",
            full_access=True,
        )
        with patch("flutterforge.tools.DockerFlutter.check_syntax") as mock_syntax:
            result = await tools.execute(
                ToolCall(name="delete_file", arguments={"path": "README.md", "expected_revision": revision(self.files)}),
                0,
            )
            self.assertEqual(result["operation"], "delete")
            mock_syntax.assert_not_called()

    async def test_respond_agent_executes_prose_prefixed_tool_call_without_leaking_json(self):
        tools = AgentTools(self.store, self.job, "assistant", dict(self.files), "assistant", full_access=True)
        turn = 0

        async def handler(request):
            nonlocal turn
            turn += 1
            if turn == 1:
                content = (
                    "I will inspect main.dart first. JSON tool call: "
                    '{"calls":[{"name":"read_range","arguments":{"path":"lib/main.dart","first":1,"last":20}}]}'
                )
            else:
                content = "Checked lib/main.dart: void main() is defined cleanly."
            return httpx.Response(200, json={
                "choices": [{"finish_reason": "stop", "message": {"content": content}}],
                "usage": {"prompt_tokens": 10, "completion_tokens": 10},
            })

        settings = Settings(
            data_dir=Path(self.temp.name),
            providers={"default": Provider(base_url="https://example.test/v1", api_key="test-key", model="test-model")},
        )
        streamed = []

        async def on_delta(chunk):
            streamed.append(chunk)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            gateway = ModelGateway(settings, http, use_sdk=False)
            reply, _ = await gateway.respond_agent({"request": "inspect main"}, tools, on_delta, effort="fast")
        self.assertEqual(turn, 2)
        self.assertIn("void main() is defined cleanly", reply)
        self.assertNotIn("JSON tool call", "".join(streamed))

    async def test_respond_agent_supports_native_tool_calls(self):
        tools = AgentTools(self.store, self.job, "assistant", dict(self.files), "assistant", full_access=True)
        turn = 0

        async def handler(request):
            nonlocal turn
            turn += 1
            body = json.loads(request.content)
            if turn == 1:
                self.assertIn("tools", body)
                return httpx.Response(200, json={
                    "choices": [{
                        "finish_reason": "tool_calls",
                        "message": {
                            "tool_calls": [{
                                "id": "call_1",
                                "type": "function",
                                "function": {"name": "list_files", "arguments": "{}"},
                            }]
                        },
                    }],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 8},
                })
            return httpx.Response(200, json={
                "choices": [{"finish_reason": "stop", "message": {"content": "Found 3 project files."}}],
                "usage": {"prompt_tokens": 14, "completion_tokens": 8},
            })

        settings = Settings(
            data_dir=Path(self.temp.name),
            providers={"default": Provider(base_url="https://example.test/v1", api_key="test-key", model="test-model", tools=True)},
        )
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            gateway = ModelGateway(settings, http, use_sdk=False)
            reply, _ = await gateway.respond_agent({"request": "list files"}, tools, lambda _: _noop(), effort="fast")
        self.assertEqual(turn, 2)
        self.assertIn("Found 3 project files", reply)

    def test_full_auto_sandbox_skips_forced_review(self):
        wf = Workflow(self.store, None, None, self.job)
        wf.files = {k: v for k, v in self.files.items() if k != "test/widget_test.dart"}
        wf.original = dict(self.files)
        self.assertFalse(wf.needs_review())
        self.assertFalse(wf.requires_approval())

    def test_prompt_enhance_api_endpoint(self):
        from fastapi.testclient import TestClient
        from flutterforge.api import create_app

        token = "t" * 40
        app = create_app(Settings(data_dir=Path(self.temp.name), local_token=token))
        client = TestClient(app)
        res = client.post(
            "/api/prompts/enhance",
            headers={"Authorization": f"Bearer {token}"},
            json={"prompt": "create a eccomerce", "auto_enhance": True},
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["enhanced"])
        self.assertEqual(data["archetype"], "ecommerce")
        self.assertIn("E-Commerce Storefront", data["compiled"])
        self.assertIn("STRICT ENGINEERING CONTRACT", data["strict_contract"])


async def _noop():
    return None

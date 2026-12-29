import json
import tempfile
import unittest
from pathlib import Path

import httpx

from flutterforge.config import Provider, Settings
from flutterforge.contracts import JobInput, ProjectInput, ReleaseNotes
from flutterforge.evals import format_markdown_report
from flutterforge.eval_suite import evaluate_prompt_compiler
from flutterforge.models import ModelGateway
from flutterforge.store import Store
from flutterforge.workflow import Workflow


class FrontierHardeningTests(unittest.IsolatedAsyncioTestCase):
    async def test_reasoning_tokens_reset_idle_timeout_activity(self):
        events = []
        raw_sse = (
            'data: {"choices":[{"delta":{"reasoning_content":"thinking step 1"}}]}\n\n'
            'data: {"choices":[{"delta":{"reasoning_content":"thinking step 2"}}]}\n\n'
            'data: {"choices":[{"delta":{"content":"{\\"setup\\":[\\"run\\"],\\"limitations\\":[]}"},"finish_reason":"stop"}]}\n\n'
            'data: [DONE]\n\n'
        )
        response = httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            text=raw_sse,
        )
        content, _ = await ModelGateway._read(
            response,
            scripted_output=True,
            on_delta=None,
            on_reasoning=None,
            limit=10_000,
            on_activity=lambda: events.append("ping"),
        )
        self.assertIn("run", content)
        # 2 reasoning pings + 1 content ping
        self.assertGreaterEqual(len(events), 3)

    def test_static_runtime_issues_catches_default_tab_controller_and_init_state(self):
        bad_dtc = (
            "class Home extends StatelessWidget {\n"
            "  Widget build(BuildContext context) {\n"
            "    return DefaultTabController(\n"
            "      length: 2,\n"
            "      child: Scaffold(\n"
            "        bottomNavigationBar: BottomNavigationBar(\n"
            "          currentIndex: DefaultTabController.of(context).index,\n"
            "        ),\n"
            "      ),\n"
            "    );\n"
            "  }\n"
            "}\n"
        )
        issues = Workflow._dart_runtime_issues("lib/main.dart", bad_dtc)
        self.assertEqual(len(issues), 1)
        self.assertIn("DefaultTabController.of(context)", issues[0])

        good_dtc = bad_dtc.replace("child: Scaffold(", "child: Builder(builder: (context) => Scaffold(")
        self.assertEqual(Workflow._dart_runtime_issues("lib/main.dart", good_dtc), [])

        bad_init = (
            "class _XState extends State<X> {\n"
            "  void initState() {\n"
            "    super.initState();\n"
            "    final w = MediaQuery.of(context).size.width;\n"
            "  }\n"
            "}\n"
        )
        init_issues = Workflow._dart_runtime_issues("lib/x.dart", bad_init)
        self.assertEqual(len(init_issues), 1)
        self.assertIn("MediaQuery.of(", init_issues[0])

    def test_modify_context_strips_ai_design_and_docs(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {
                "lib/main.dart": "void main() {}\n",
                "ai_design/product.md": "# Product\n" + ("x" * 2000),
                "ai_design/architecture.md": "# Arch\n" + ("y" * 2000),
                "CLAUDE.md": "# Rules\n",
                "WATERMARK.md": "# WM\n",
            }
            project = store.create("owner", ProjectInput(name="Shop", files=files))
            store.enqueue("owner", project["id"], "modify", JobInput(
                prompt="change header color to blue",
                expected_revision=project["revision"],
                require_approval=False,
            ))
            job = store.claim(1)
            settings = Settings(
                data_dir=Path(tmp),
                providers={"default": Provider(base_url="https://example.test/v1", api_key="k", model="m")},
            )
            gateway = ModelGateway(settings, None, use_sdk=False)
            wf = Workflow(store, gateway, None, job)
            ctx = wf.context("flutter")
            self.assertIn("lib/main.dart", ctx["source_excerpts"])
            self.assertNotIn("ai_design/product.md", ctx["source_excerpts"])
            self.assertNotIn("CLAUDE.md", ctx["source_excerpts"])
            self.assertNotIn("WATERMARK.md", ctx["source_excerpts"])
            # Full inventory remains visible in source_paths.
            self.assertIn("ai_design/product.md", ctx["source_paths"])

    async def test_coordinator_steering_message_reaches_flutter_role(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {"lib/main.dart": "void main() {}\n"}
            project = store.create("owner", ProjectInput(name="Shop", files=files))
            store.enqueue("owner", project["id"], "modify", JobInput(
                prompt="update title",
                expected_revision=project["revision"],
                require_approval=False,
            ))
            job = store.claim(1)
            store.send_message(job, "steer:1", "user", "coordinator", "Use indigo accent color instead.")

            seen_inbox = []

            class SpyGateway:
                def route(self, role, fallback=False):
                    return role, Provider(base_url="https://example.test/v1", api_key="k", model="m")

                async def generate(self, role, instruction, context, schema, **kwargs):
                    seen_inbox.extend(context.get("inbox") or [])
                    from flutterforge.models import ModelResponse
                    return ModelResponse(ReleaseNotes(setup=["ok"], limitations=[]), {"model": "m"})

            wf = Workflow(store, SpyGateway(), None, job)
            wf.memory = []
            await wf.model("t1", "flutter", {"assigned_files": []}, schema=ReleaseNotes)
            self.assertTrue(any("Use indigo accent color instead." in m["content"] for m in seen_inbox))

    def test_eval_cli_markdown_report(self):
        report = evaluate_prompt_compiler()
        md = format_markdown_report(report)
        self.assertIn("FlutterForge Eval Report", md)
        self.assertIn("ecommerce-typo", md)
        self.assertIn("100.0%", md)

    def test_dart_sanitizer_module_and_workflow_delegation(self):
        from flutterforge.dart_sanitizer import (
            dart_runtime_issues,
            dart_sanity_error,
            sanitize_dart_content,
        )

        src = (
            "# Generated header\n"
            "import 'package:flutter/material.dart';\n"
            "class MyApp extends StatefulWidget {\n"
            "  State<MyApp> createState() => _MyAppState;\n"
            "}\n"
        )
        cleaned = sanitize_dart_content("lib/main.dart", src)
        self.assertTrue(cleaned.startswith("// Generated header\n"))
        self.assertIn("createState() => _MyAppState();", cleaned)
        self.assertEqual(cleaned, Workflow._sanitize_dart_content("lib/main.dart", src))
        self.assertEqual(dart_sanity_error("lib/main.dart", "void main() {"), Workflow._dart_sanity_error("lib/main.dart", "void main() {"))
        self.assertEqual(dart_runtime_issues("lib/main.dart", src), [])

        with_group_and_emerald = (
            "import 'package:flutter/material.dart';\n"
            "void main() => runApp(MaterialApp(theme: ThemeData(primaryColor: Colors.emerald)));\n"
            "group('FreshList Widget Tests', () {\n"
            "  testWidgets('smoke', (t) async {});\n"
            "});\n"
        )
        cleaned2 = sanitize_dart_content("lib/main.dart", with_group_and_emerald)
        self.assertNotIn("Colors.emerald", cleaned2)
        self.assertIn("Color(0xFF059669)", cleaned2)
        self.assertNotIn("group('FreshList", cleaned2)

        with_shades = "BorderSide(color: Colors.emerald.shade300), Color(0xFF059669).shade700"
        cleaned_shades = sanitize_dart_content("lib/main.dart", with_shades)
        self.assertNotIn(".shade", cleaned_shades)
        self.assertIn("Color(0xFF6EE7B7)", cleaned_shades)
        self.assertIn("Color(0xFF059669)", cleaned_shades)

    async def test_docker_validate_mounts_build_cache_and_source_maps(self):
        import os
        from unittest.mock import AsyncMock, patch
        from flutterforge.tools import DockerFlutter, Validation

        captured_args = {}

        async def fake_exec(*args, **kwargs):
            captured_args["argv"] = args

            class FakeProc:
                returncode = 0
                class FakeStdout:
                    async def read(self, _n):
                        return b""
                stdout = FakeStdout()
                async def wait(self):
                    return 0
            return FakeProc()

        with tempfile.TemporaryDirectory() as tmp:
            checker = DockerFlutter(Path(tmp), "flutterforge/flutter-worker:local")
            src_dir = Path(tmp) / "src"
            out_dir = Path(tmp) / "out"
            cache_dir = Path(tmp) / "cache"
            src_dir.mkdir()
            out_dir.mkdir()
            cache_dir.mkdir()
            with patch.dict(os.environ, {"FF_SOURCE_MAPS": "1"}), patch("asyncio.create_subprocess_exec", side_effect=fake_exec):
                result = await checker._validate_in_container(src_dir, out_dir, "ff-flutter-test", cache_dir=cache_dir)
            self.assertIsInstance(result, Validation)
            argv = captured_args["argv"]
            self.assertIn("FF_SOURCE_MAPS=1", argv)
            self.assertTrue(any("/ff-build-cache" in str(a) for a in argv))

    async def test_test_gate_repair_allows_lib_files_for_production_bug_fixes(self):
        from flutterforge.contracts import Patch

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {
                "pubspec.yaml": "name: freshlist\n",
                "lib/main.dart": "void main() {}\n",
                "lib/pantry_tab.dart": "class PantryTab {}\n",
                "test/widget_test.dart": "void main() {}\n",
            }
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "repair", JobInput(
                prompt="fix test",
                expected_revision=project["revision"],
                require_approval=False,
            ))
            job = store.claim(1)
            captured = {}

            class SpyGateway:
                def route(self, role, fallback=False):
                    return role, Provider(base_url="https://example.test/v1", api_key="k", model="m")

                async def generate(self, role, instruction, context, schema, **kwargs):
                    captured["allowed"] = context.get("allowed_paths", [])
                    from flutterforge.models import ModelResponse
                    return ModelResponse(Patch(summary="fix pantry", changes=[{
                        "path": "lib/pantry_tab.dart",
                        "operation": "replace",
                        "before": "class PantryTab {}",
                        "after": "class PantryTab { /* fixed */ }",
                    }]), {"model": "m"})

            wf = Workflow(store, SpyGateway(), None, job)
            wf.memory = []
            await wf.repair(0, {
                "logs": "test/widget_test.dart:72:7: Expected: no matching candidates",
                "steps": [{"name": "test", "exit_code": 1}],
            })
            self.assertIn("lib/pantry_tab.dart", captured["allowed"])
            self.assertIn("/* fixed */", wf.files["lib/pantry_tab.dart"])

    def test_extract_dart_contracts_captures_constructor_params(self):
        from flutterforge.dart_sanitizer import extract_dart_contracts

        files = {
            "lib/shopping_tab.dart": (
                "class ShoppingTab extends StatelessWidget {\n"
                "  const ShoppingTab({super.key, required this.items, required this.onCheckItem});\n"
                "  final List items;\n"
                "}\n"
            ),
            "lib/pantry_tab.dart": (
                "class PantryTab extends StatelessWidget {\n"
                "  const PantryTab({super.key, required this.items, required this.onDeleteItem});\n"
                "}\n"
            ),
        }
        contracts = extract_dart_contracts(files)
        self.assertIn("lib/shopping_tab.dart", contracts)
        self.assertIn("required this.onCheckItem", contracts["lib/shopping_tab.dart"][0])
        self.assertIn("required this.onDeleteItem", contracts["lib/pantry_tab.dart"][0])

    async def test_agent_tools_persists_two_way_container_synced_files(self):
        from unittest.mock import AsyncMock, patch
        from flutterforge.agent_tools import AgentTools, ToolCall

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {"lib/main.dart": "void main() {}\n"}
            project = store.create("owner", ProjectInput(name="SyncApp", files=files))
            store.enqueue("owner", project["id"], "chat", JobInput(
                prompt="run dart fix",
                expected_revision=project["revision"],
                require_approval=False,
                access_mode="full_auto_sandbox",
            ))
            job = store.claim(1)
            tools = AgentTools(
                store, job, "assistant", dict(files), "assistant",
                data_dir=Path(tmp), flutter_image="fake-img", full_access=True,
            )
            fake_result = {
                "code": 0,
                "output": "Applied 1 fix",
                "timedOut": False,
                "synced_files": {"lib/main.dart": "void main() { /* fixed */ }\n"},
            }
            with patch.object(tools, "_invoke", AsyncMock(return_value=fake_result)):
                out = await tools.execute(ToolCall(name="run_command", arguments={"command": "dart fix --apply"}), 0)
            self.assertEqual(out["synced_paths"], ["lib/main.dart"])
            self.assertEqual(tools.files["lib/main.dart"], "void main() { /* fixed */ }\n")
            saved = store.step(job, "working-source")
            self.assertEqual(saved["lib/main.dart"], "void main() { /* fixed */ }\n")

    def test_provider_circuit_breaker_routes_to_fallback_after_threshold(self):
        settings = Settings(
            providers={
                "nvidia": Provider(base_url="https://example.test/v1", api_key="k1", model="primary-model", tools=True),
                "fallback": Provider(base_url="https://example.test/v1", api_key="k2", model="backup-model", tools=True),
            },
        )
        gateway = ModelGateway(settings, None, use_sdk=False)
        self.assertEqual(gateway.route("flutter")[1].model, "primary-model")
        gateway.breaker.record_failure("primary-model")
        gateway.breaker.record_failure("primary-model")
        self.assertEqual(gateway.route("flutter")[1].model, "primary-model")
        gateway.breaker.record_failure("primary-model")
        self.assertEqual(gateway.route("flutter")[1].model, "backup-model")
        gateway.breaker.record_success("primary-model")
        self.assertEqual(gateway.route("flutter")[1].model, "primary-model")

    async def test_repair_resumes_from_latest_saved_working_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            incomplete = {"pubspec.yaml": "name: freshlist\n", "lib/shopping_tab.dart": "class S {}\n"}
            project = store.create("owner", ProjectInput(name="FreshList", files=incomplete))
            # Prior failed repair saved lib/main.dart + test/widget_test.dart into working-source.
            store.enqueue("owner", project["id"], "repair", JobInput(
                prompt="first repair", expected_revision=project["revision"], require_approval=False,
            ))
            first = store.claim(1)
            full_draft = {
                **incomplete,
                "lib/main.dart": "void main() {}\n",
                "test/widget_test.dart": "void main() {}\n",
            }
            store.save_working_source(first, full_draft)
            store.settle(first, "failed", error="test failed")

            # Second repair enqueued against the same incomplete project baseline.
            store.enqueue("owner", project["id"], "repair", JobInput(
                prompt="second repair", expected_revision=project["revision"], require_approval=False,
            ))
            second = store.claim(1)
            wf = Workflow(store, None, None, second)
            await wf.plan()
            self.assertIn("lib/main.dart", wf.files)
            self.assertIn("test/widget_test.dart", wf.files)

    async def test_respond_agent_strips_leaked_tool_json_on_recovery_turn(self):
        from flutterforge.agent_tools import AgentTools

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {"lib/main.dart": "void main() {}\n"}
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "chat", JobInput(
                prompt="make it more professional",
                expected_revision=project["revision"],
                require_approval=False,
                access_mode="full_auto_sandbox",
            ))
            job = store.claim(1)
            tools = AgentTools(store, job, "assistant", dict(files), "assistant", full_access=True)
            turn = 0

            async def handler(request):
                nonlocal turn
                turn += 1
                if turn == 1:
                    return httpx.Response(200, json={
                        "choices": [{
                            "finish_reason": "tool_calls",
                            "message": {"tool_calls": [{
                                "id": "c1", "type": "function",
                                "function": {"name": "read_file", "arguments": '{"path":"lib/main.dart"}'},
                            }]},
                        }],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                    })
                if turn == 2:
                    return httpx.Response(200, json={
                        "choices": [{"finish_reason": "length", "message": {"content": ""}}],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 100},
                    })
                return httpx.Response(200, json={
                    "choices": [{
                        "finish_reason": "stop",
                        "message": {
                            "content": 'Checking files now.\n{"calls":[{"name":"read_file","arguments":{"path":"lib/pantry_tab.dart"}}]}'
                        },
                    }],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 20},
                })

            settings = Settings(
                data_dir=Path(tmp),
                providers={"default": Provider(base_url="https://example.test/v1", api_key="k", model="m", tools=True)},
            )
            deltas = []

            async def on_delta(d):
                deltas.append(d)

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
                reply, _ = await ModelGateway(settings, http, use_sdk=False).respond_agent(
                    {"request": "make it professional"}, tools, on_delta, effort="fast",
                )
            self.assertNotIn('{"calls"', reply)
            self.assertNotIn('{"calls"', "".join(deltas))
            self.assertIn("Checking files now.", reply)

    async def test_respond_agent_deduplicates_unchanged_reads_and_allows_large_native_write_file(self):
        from flutterforge.agent_tools import AgentTools

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {"lib/main.dart": "void main() {}\n"}
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "chat", JobInput(
                prompt="create more screens",
                expected_revision=project["revision"],
                require_approval=False,
                access_mode="workspace_auto",
            ))
            job = store.claim(1)
            tools = AgentTools(store, job, "assistant", dict(files), "assistant")
            seen_requests = []
            turn = 0
            big_dart = "import 'package:flutter/material.dart';\n" + ("// comment line\n" * 900)

            async def handler(request):
                nonlocal turn
                turn += 1
                seen_requests.append(json.loads(request.content.decode()))
                if turn in (1, 2):
                    return httpx.Response(200, json={
                        "choices": [{
                            "finish_reason": "tool_calls",
                            "message": {"tool_calls": [{
                                "id": f"r{turn}", "type": "function",
                                "function": {"name": "read_file", "arguments": '{"path":"lib/main.dart"}'},
                            }]},
                        }],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 5},
                    })
                if turn == 3:
                    return httpx.Response(200, json={
                        "choices": [{
                            "finish_reason": "tool_calls",
                            "message": {"tool_calls": [{
                                "id": "w1", "type": "function",
                                "function": {
                                    "name": "write_file",
                                    "arguments": json.dumps({"path": "lib/settings_screen.dart", "content": big_dart}),
                                },
                            }]},
                        }],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 200},
                    })
                return httpx.Response(200, json={
                    "choices": [{"finish_reason": "stop", "message": {"content": "Added settings screen."}}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 10},
                })

            settings = Settings(
                data_dir=Path(tmp),
                providers={"default": Provider(base_url="https://example.test/v1", api_key="k", model="m", tools=True)},
            )
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
                reply, _ = await ModelGateway(settings, http, use_sdk=False).respond_agent(
                    {"request": "create settings screen"}, tools, lambda _d: asyncio.sleep(0), effort="fast",
                )
            self.assertEqual(reply, "Added settings screen.")
            self.assertIn("lib/settings_screen.dart", tools.files)
            # Second identical read_file should have been deduplicated instead of re-reading source.
            turn2_user = seen_requests[2]["messages"][-1]["content"]
            self.assertIn('"duplicate_read": true', turn2_user)
            self.assertIn("Stop calling read_file", turn2_user)

    def test_parse_structured_skips_leading_bracketed_prose_tag(self):
        from flutterforge.contracts import Architecture
        from flutterforge.models import parse_structured

        payload = json.dumps({
            "pattern": "Feature-first",
            "decisions": ["Keep in-memory state"],
            "navigation": ["TabBar"],
            "models": ["GroceryItem"],
            "endpoints": [],
            "dependencies": [],
            "files": [{
                "path": "lib/settings_screen.dart",
                "role": "flutter",
                "purpose": "Add settings screen",
                "depends_on": [],
            }],
        })
        parsed = parse_structured(Architecture, f"[Architecture] {payload}")
        self.assertEqual(parsed.pattern, "Feature-first")
        self.assertEqual(parsed.files[0].path, "lib/settings_screen.dart")

    async def test_architecture_with_source_excerpts_stays_direct_on_retry(self):
        from flutterforge.contracts import Architecture

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {"pubspec.yaml": "name: freshlist\n", "lib/main.dart": "void main() {}\n"}
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "modify", JobInput(
                prompt="add more features", expected_revision=project["revision"], require_approval=False,
            ))
            job = store.claim(1)
            calls = []

            class SpyGateway:
                def route(self, role, fallback=False):
                    return role, Provider(base_url="https://example.test/v1", api_key="k", model="m", tools=True)

                async def run_agent(self, *args, **kwargs):
                    calls.append("run_agent")
                    raise AssertionError("architecture with source_excerpts must not loop into run_agent on retry")

                async def generate(self, role, instruction, context, schema, **kwargs):
                    calls.append(("generate", kwargs.get("fallback", False)))
                    if len(calls) == 1:
                        from flutterforge.models import ModelOutputError
                        raise ModelOutputError("Invalid JSON: expected value at line 1 column 2")
                    from flutterforge.models import ModelResponse
                    return ModelResponse(Architecture(
                        pattern="Feature-first",
                        decisions=["Keep in-memory state"],
                        navigation=["TabBar"],
                        models=["GroceryItem"],
                        endpoints=[],
                        dependencies=[],
                        files=[{
                            "path": "lib/main.dart", "role": "flutter",
                            "purpose": "Update main", "depends_on": [],
                        }],
                    ), {"model": "m"})

            wf = Workflow(store, SpyGateway(), None, job)
            wf.memory = []
            result = await wf.model(
                "architecture", "architecture", {"source_excerpts": {"lib/main.dart": "void main() {}"}},
                schema=Architecture, instruction="Plan update",
            )
            self.assertEqual(result["pattern"], "Feature-first")
            self.assertEqual(calls, [("generate", False), ("generate", False)])

    def test_parse_structured_normalizes_architecture_cycles_extras_and_long_pattern(self):
        from flutterforge.contracts import Architecture
        from flutterforge.models import parse_structured

        payload = json.dumps({
            "pattern": "Feature-first architecture. " * 80,
            "decisions": ["Use teal theme"],
            "navigation": ["Dashboard"],
            "models": ["Project"],
            "endpoints": [],
            "dependencies": [],
            "files": [
                {
                    "path": "lib/a.dart", "role": "flutter", "purpose": "A",
                    "depends_on": ["lib/b.dart", "lib/a.dart"],
                    "files": ["unexpected"],
                },
                {
                    "path": "lib/b.dart", "role": "flutter", "purpose": "B",
                    "depends_on": ["lib/a.dart"],
                    "files": ["unexpected"],
                },
            ],
        })
        parsed = parse_structured(Architecture, payload)
        self.assertLessEqual(len(parsed.pattern), 1200)
        # Extra nested "files" stripped and cycle A <-> B broken cleanly into a DAG.
        by_path = {f.path: f.depends_on for f in parsed.files}
        self.assertNotIn("lib/a.dart", by_path["lib/a.dart"])
        self.assertFalse("lib/b.dart" in by_path["lib/a.dart"] and "lib/a.dart" in by_path["lib/b.dart"])

    def test_nvidia_ultra_primary_has_large_limits_and_no_smaller_fallback(self):
        import os
        from unittest.mock import patch

        env = {
            "NVIDIA_API_KEY": "nvapi-test-key",
            "FF_NVIDIA_CODE_MODEL": "nvidia/nemotron-3-ultra-550b-a55b",
            "FF_NVIDIA_MODEL": "nvidia/nemotron-3-ultra-550b-a55b",
            "FF_NVIDIA_FALLBACK_MODEL": "",
        }
        with patch.dict(os.environ, env, clear=True):
            cfg = Settings.from_env()
        self.assertEqual(list(cfg.providers), ["nvidia"])
        p = cfg.providers["nvidia"]
        self.assertEqual(p.model, "nvidia/nemotron-3-ultra-550b-a55b")
        self.assertEqual(p.max_tokens, 32_768)
        self.assertEqual(p.context_chars, 600_000)
        self.assertEqual(p.timeout, 180)

    def test_parse_structured_decodes_stringified_patch_changes_with_dart_dollar_escape(self):
        from flutterforge.contracts import Patch
        from flutterforge.models import parse_structured

        # Simulates NVIDIA submit_result returning changes as a JSON string containing invalid \$ escape.
        changes_str = '[{"path": "lib/price.dart", "operation": "create", "before": null, "after": "final p = \'\\$129.00\';"}]'
        payload = json.dumps({"summary": "Add price widget", "changes": changes_str})
        parsed = parse_structured(Patch, payload)
        self.assertEqual(len(parsed.changes), 1)
        self.assertEqual(parsed.changes[0].path, "lib/price.dart")
        self.assertIn("$129.00", parsed.changes[0].after)

    async def test_nemotron_direct_patch_uses_json_object_instead_of_submit_result(self):
        from flutterforge.contracts import Patch

        seen = []

        async def handler(request):
            seen.append(json.loads(request.content.decode()))
            return httpx.Response(200, json={
                "choices": [{
                    "finish_reason": "stop",
                    "message": {
                        "content": json.dumps({
                            "summary": "Create screen",
                            "changes": [{"path": "lib/a.dart", "operation": "create", "before": None, "after": "class A {}"}],
                        }),
                    },
                }],
                "usage": {"prompt_tokens": 10, "completion_tokens": 20},
            })

        settings = Settings(providers={
            "nvidia": Provider(
                base_url="https://example.test/v1", api_key="k",
                model="nvidia/nemotron-3-ultra-550b-a55b",
                nemotron_thinking=True, json_mode=True, tools=True,
            ),
        })
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            res = await ModelGateway(settings, http, use_sdk=False).generate("flutter", "Create screen", {}, Patch)
        self.assertEqual(len(res.output.changes), 1)
        self.assertEqual(seen[0].get("response_format"), {"type": "json_object"})
        self.assertNotIn("tools", seen[0])

    async def test_implement_runs_batch_wise_by_tier_with_max_parallel_1(self):
        import asyncio
        import os
        from unittest.mock import patch
        from flutterforge.contracts import Architecture

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            project = store.create("owner", ProjectInput(name="ShopApp", files={}))
            store.enqueue("owner", project["id"], "generate", JobInput(
                prompt="Build a fashion shop", expected_revision=project["revision"], require_approval=False,
            ))
            job = store.claim(1)
            wf = Workflow(store, None, None, job)
            wf.memory = []
            wf.product = {"title": "ShopApp"}
            wf.design = {}
            wf.design_checks = []
            wf.architecture = Architecture(
                pattern="Feature-first",
                decisions=["In-memory mock data"],
                navigation=["Home", "Shop", "Cart"],
                models=["Product"],
                endpoints=[],
                dependencies=[],
                files=[
                    {"path": "test/widget_test.dart", "role": "qa", "purpose": "Tests", "depends_on": []},
                    {"path": "lib/main.dart", "role": "flutter", "purpose": "Entry", "depends_on": []},
                    {"path": "lib/screens/home_screen.dart", "role": "flutter", "purpose": "Home", "depends_on": []},
                    {"path": "lib/screens/shop_screen.dart", "role": "flutter", "purpose": "Shop", "depends_on": []},
                    {"path": "lib/screens/cart_screen.dart", "role": "flutter", "purpose": "Cart", "depends_on": []},
                    {"path": "lib/widgets/product_card.dart", "role": "flutter", "purpose": "Card", "depends_on": []},
                    {"path": "lib/providers/app_state.dart", "role": "flutter", "purpose": "State", "depends_on": []},
                    {"path": "lib/data/mock_data.dart", "role": "flutter", "purpose": "Data", "depends_on": []},
                    {"path": "pubspec.yaml", "role": "flutter", "purpose": "Manifest", "depends_on": []},
                ],
            ).model_dump(mode="json")

            order = []
            active = 0
            peak = 0

            async def fake_batch(role, batch, number, handoffs):
                nonlocal active, peak
                active += 1
                peak = max(peak, active)
                paths = [item["path"] for item in batch]
                order.append(paths)
                await asyncio.sleep(0.01)
                active -= 1
                return {
                    "summary": "ok",
                    "changes": [
                        {"path": p, "operation": "create", "before": None, "after": f"// {p}\n"}
                        for p in paths
                    ],
                }

            with patch.dict(os.environ, {"FF_MAX_PARALLEL_BATCHES": "1"}), patch.object(wf, "implement_batch", side_effect=fake_batch):
                await wf.implement()

            self.assertEqual(peak, 1)
            flat = [p for batch in order for p in batch]
            self.assertLess(flat.index("pubspec.yaml"), flat.index("lib/data/mock_data.dart"))
            self.assertLess(flat.index("lib/data/mock_data.dart"), flat.index("lib/providers/app_state.dart"))
            self.assertLess(flat.index("lib/providers/app_state.dart"), flat.index("lib/widgets/product_card.dart"))
            self.assertLess(flat.index("lib/widgets/product_card.dart"), flat.index("lib/screens/home_screen.dart"))
            self.assertLess(flat.index("lib/screens/cart_screen.dart"), flat.index("lib/main.dart"))
            self.assertLess(flat.index("lib/main.dart"), flat.index("test/widget_test.dart"))

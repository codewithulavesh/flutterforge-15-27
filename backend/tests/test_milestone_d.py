import tempfile
import unittest
from pathlib import Path

from flutterforge.eval_suite import (
    BENCHMARK_TASKS,
    evaluate_prompt_compiler,
    score_trajectory,
    summarize_eval_results,
)
from flutterforge.lessons import LessonStore, extract_project_rules, relevant_lessons


class LessonsAndRulesTests(unittest.TestCase):
    def test_extract_project_rules_prefers_agents_md_and_redacts_secrets(self):
        rules = extract_project_rules({
            "CLAUDE.md": "Old rules",
            "AGENTS.md": "Use Material 3.\napi_key=sk-1234567890abcdef1234",
        })
        self.assertIn("Use Material 3.", rules)
        self.assertNotIn("sk-1234567890abcdef1234", rules)
        self.assertIn("[redacted]", rules)

    def test_builtin_lessons_match_daybridge_and_overflow_errors(self):
        null_check = relevant_lessons("Null check operator used on a null value at _appStateOf")
        self.assertTrue(any(item["signature"] == "flutter-inherited-null-check" for item in null_check))

        dup_tab = relevant_lessons("Expected: exactly one matching candidate\nActual: Found 2 widgets with text \"Schedule\"")
        self.assertTrue(any(item["signature"] == "flutter-duplicate-tab-finder" for item in dup_tab))

        overflow = relevant_lessons("A RenderFlex overflowed by 18 pixels on the right.")
        self.assertTrue(any(item["signature"] == "flutter-renderflex-overflow" for item in overflow))

    def test_lesson_store_persists_and_prioritizes_verified_lessons(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = LessonStore(Path(tmp))
            store.record("custom-fix", r"MyCustomError", "Wrap widget in SafeArea.")
            store.record("custom-fix", r"MyCustomError", "Wrap widget in SafeArea.")
            matches = relevant_lessons("Encountered MyCustomError in build()", data_dir=Path(tmp))
            self.assertEqual(matches[0]["signature"], "custom-fix")
            self.assertEqual(matches[0]["source"], "verified")
            self.assertEqual(store.list_lessons()[0].hits, 2)


class EvalSuiteTests(unittest.TestCase):
    def test_benchmark_prompt_compiler_hits_100_percent(self):
        report = evaluate_prompt_compiler(BENCHMARK_TASKS)
        self.assertEqual(report["accuracy"], 1.0, report["tasks"])

    def test_score_trajectory_detects_leaked_tool_json_and_summarizes(self):
        clean = score_trajectory(
            [
                {"type": "prompt_enhanced"},
                {"type": "tool_completed", "outcome": "done"},
                {"type": "tool_completed", "outcome": "error"},
                {"type": "task_retry", "message": "Escalating repair strategy after repeated failure abc."},
            ],
            validation_passed=True,
            reply="All checks passed and preview is live.",
        )
        self.assertTrue(clean["passed"])
        self.assertFalse(clean["leaked_tool_json"])
        self.assertEqual(clean["tool_calls"], 2)
        self.assertEqual(clean["tool_errors"], 1)
        self.assertEqual(clean["escalations"], 1)
        self.assertTrue(clean["prompt_enhanced"])

        leaked = score_trajectory(
            [{"type": "tool_completed", "outcome": "done"}],
            validation_passed=False,
            reply='Checking now. JSON tool call: {"calls":[{"name":"read_file"}]}',
        )
        self.assertTrue(leaked["leaked_tool_json"])

        summary = summarize_eval_results([clean, leaked])
        self.assertEqual(summary["count"], 2)
        self.assertEqual(summary["pass_at_1"], 0.5)
        self.assertEqual(summary["leaked_json_rate"], 0.5)
        self.assertAlmostEqual(summary["tool_error_rate"], 1 / 3, places=3)
        self.assertEqual(summary["enhancement_rate"], 0.5)

    def test_lessons_evals_and_qa_api_endpoints(self):
        from unittest.mock import AsyncMock, patch
        from fastapi.testclient import TestClient
        from flutterforge.api import create_app
        from flutterforge.config import Settings
        from flutterforge.contracts import JobInput, ProjectInput
        from flutterforge.store import Store
        from flutterforge.visual_qa import VisualQAReport

        with tempfile.TemporaryDirectory() as tmp:
            token = "t" * 40
            data_dir = Path(tmp)
            store = Store(data_dir)
            project = store.create("local", ProjectInput(name="Shop", files={"lib/main.dart": "void main() {}\n"}))
            key = "b" * 32
            store.enqueue("local", project["id"], "validate", JobInput(
                prompt="", expected_revision=project["revision"], require_approval=False,
            ))
            job = store.claim(1)
            store.settle(job, "completed", preview={"key": key, "revision": project["revision"]})

            app = create_app(Settings(data_dir=data_dir, local_token=token))
            headers = {"Authorization": f"Bearer {token}"}
            with TestClient(app) as client:
                created = client.post("/api/projects", headers=headers, json={
                    "name": "Shop", "files": {"lib/main.dart": "void main() {}\n"},
                })
                self.assertEqual(created.status_code, 201)
                pid = created.json()["id"]
                rev = created.json()["revision"]
                owner_key = app.state.store.projects_owner(pid) if hasattr(app.state.store, "projects_owner") else None
                key = "b" * 32
                client.post(f"/api/projects/{pid}/validate", headers=headers, json={
                    "prompt": "", "expected_revision": rev, "require_approval": False,
                })
                job = app.state.store.claim(1)
                app.state.store.settle(job, "completed", preview={"key": key, "revision": rev})
                _ = owner_key

                lessons_res = client.get(f"/api/projects/{pid}/lessons", headers=headers)
                self.assertEqual(lessons_res.status_code, 200)
                self.assertTrue(any(item["signature"] == "flutter-inherited-null-check" for item in lessons_res.json()))

                eval_res = client.get("/api/evals/prompt-compiler", headers=headers)
                self.assertEqual(eval_res.status_code, 200)
                self.assertEqual(eval_res.json()["accuracy"], 1.0)

                fake_report = VisualQAReport(passed=True, defects=[], captures={"narrow_phone": {"width": 320, "height": 640, "image": "abc"}})
                with patch("flutterforge.api.run_responsive_qa", AsyncMock(return_value=fake_report)):
                    qa_res = client.post(f"/api/projects/{pid}/preview/{key}/qa", headers=headers)
                self.assertEqual(qa_res.status_code, 200)
                self.assertTrue(qa_res.json()["passed"])

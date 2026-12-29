import tempfile
import unittest
from pathlib import Path

from flutterforge.config import Settings
from flutterforge.contracts import JobInput, ProjectInput
from flutterforge.lessons import relevant_lessons
from flutterforge.store import Store
from flutterforge.workflow import Workflow


class TopLevelPlanTests(unittest.IsolatedAsyncioTestCase):
    def test_fast_ui_edit_classifier_and_architecture_bypass(self):
        self.assertTrue(Workflow._is_fast_ui_edit("can you make it pink ?"))
        self.assertTrue(Workflow._is_fast_ui_edit("can you add header as flutterforge boss"))
        self.assertTrue(Workflow._is_fast_ui_edit("switch to dark theme"))
        self.assertFalse(Workflow._is_fast_ui_edit("Refine the title"))
        self.assertFalse(Workflow._is_fast_ui_edit("add supabase login screen"))
        self.assertFalse(Workflow._is_fast_ui_edit("add delete item button and widget tests"))

        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {
                "pubspec.yaml": "name: freshlist\n",
                "lib/main.dart": "void main() {}\n",
                "test/widget_test.dart": "void main() {}\n",
            }
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "modify", JobInput(
                prompt="can you make it pink ?",
                expected_revision=project["revision"],
                require_approval=False,
            ))
            job = store.claim(1)
            wf = Workflow(store, None, None, job)
            # Must resolve cleanly without calling any LLM gateway.
            import asyncio
            asyncio.run(wf.plan_architecture())
            self.assertEqual([f["path"] for f in wf.architecture["files"]], ["lib/main.dart"])

    def test_deterministic_repair_fixes_checkbox_bool_and_unused_import(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = Store(Path(tmp))
            files = {
                "lib/main.dart": (
                    "import 'dart:math';\n"
                    "import 'package:flutter/material.dart';\n"
                    "Widget buildBox() => Checkbox(value: false, onChanged: (bool checked) {});\n"
                ),
            }
            project = store.create("owner", ProjectInput(name="FreshList", files=files))
            store.enqueue("owner", project["id"], "repair", JobInput(
                prompt="fix analyze",
                expected_revision=project["revision"],
                require_approval=False,
            ))
            job = store.claim(1)
            wf = Workflow(store, None, None, job)
            log = (
                "error - lib/main.dart:3:55 - The argument type 'void Function(bool)' can't be assigned "
                "to the parameter type 'ValueChanged<bool?>?'.\n"
                "warning - Unused import: 'dart:math' - lib/main.dart:1:8 - unused_import\n"
            )
            applied = wf._deterministic_repair(log, {"gate": "analyze", "locations": []})
            self.assertTrue(len(applied) >= 1)
            self.assertIn("onChanged: (bool? checked)", wf.files["lib/main.dart"])
            self.assertNotIn("import 'dart:math';", wf.files["lib/main.dart"])

    def test_default_tab_controller_runtime_lesson_matches(self):
        matches = relevant_lessons(
            "Null check operator used on a null value\nat E8.K (http://127.0.0.1:8788/preview/abc/main.dart.js:83393:10)"
        )
        self.assertTrue(any(m["signature"] == "flutter-default-tab-controller-context" for m in matches))

    def test_nvidia_vl_primary_configures_ultra_fallback(self):
        import os
        from unittest.mock import patch

        env = {
            "NVIDIA_API_KEY": "nvapi-test-key",
            "FF_NVIDIA_MODEL": "nvidia/nemotron-3.5-super-vl-120b-a12b",
        }
        with patch.dict(os.environ, env, clear=True):
            cfg = Settings.from_env()
        self.assertIn("nvidia", cfg.providers)
        self.assertIn("fallback", cfg.providers)
        self.assertEqual(cfg.providers["fallback"].model, "nvidia/nemotron-3-ultra-550b-a55b")

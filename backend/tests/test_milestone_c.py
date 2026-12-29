import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from flutterforge.agent_tools import ToolCall
from flutterforge.harness import detect_oscillation, should_escalate_failure
from flutterforge.models import _execute_tool_batch
from flutterforge.visual_qa import (
    VisualQAReport,
    analyze_probe_result,
    format_qa_repair_context,
    run_responsive_qa,
)


class EscalationAndAntiLoopTests(unittest.TestCase):
    def test_escalates_on_repeated_failure_signature(self):
        history = [{"signature": "abc123", "gate": "test"}]
        self.assertFalse(should_escalate_failure(history, "other", threshold=1))
        self.assertTrue(should_escalate_failure(history, "abc123", threshold=1))
        self.assertFalse(should_escalate_failure(history, "abc123", threshold=2))

    def test_detects_edit_oscillation(self):
        self.assertFalse(detect_oscillation(["rev1", "rev2"]))
        self.assertFalse(detect_oscillation(["rev1", "rev2", "rev3"]))
        self.assertTrue(detect_oscillation(["rev1", "rev2", "rev1"]))


class ParallelToolExecutionTests(unittest.IsolatedAsyncioTestCase):
    async def test_runs_read_only_calls_concurrently(self):
        in_flight = 0
        peak = 0

        class FakeRuntime:
            async def execute(self, call, ordinal):
                nonlocal in_flight, peak
                in_flight += 1
                peak = max(peak, in_flight)
                await asyncio.sleep(0.03)
                in_flight -= 1
                return {"ok": call.name, "ordinal": ordinal}

        calls = [
            (0, ToolCall(name="read_file", arguments={"path": "lib/main.dart"})),
            (1, ToolCall(name="list_files", arguments={})),
            (2, ToolCall(name="search_source", arguments={"query": "AppState"})),
        ]
        results = await _execute_tool_batch(FakeRuntime(), calls)
        self.assertEqual(len(results), 3)
        self.assertEqual(peak, 3)

    async def test_serializes_batches_containing_mutating_tools(self):
        in_flight = 0
        peak = 0

        class FakeRuntime:
            async def execute(self, call, ordinal):
                nonlocal in_flight, peak
                in_flight += 1
                peak = max(peak, in_flight)
                await asyncio.sleep(0.02)
                in_flight -= 1
                return {"ok": call.name, "ordinal": ordinal}

        calls = [
            (0, ToolCall(name="read_file", arguments={"path": "lib/main.dart"})),
            (1, ToolCall(name="patch_file", arguments={"path": "lib/main.dart", "before": "a", "after": "b"})),
        ]
        results = await _execute_tool_batch(FakeRuntime(), calls)
        self.assertEqual(len(results), 2)
        self.assertEqual(peak, 1)


class VisualQATests(unittest.IsolatedAsyncioTestCase):
    def test_detects_renderflex_overflow_runtime_and_network_errors(self):
        defects = analyze_probe_result(
            {
                "errors": [
                    "A RenderFlex overflowed by 24 pixels on the right.",
                    "Null check operator used on a null value",
                ],
                "network_errors": ["404 /assets/missing.png"],
                "tree": "button 'Schedule'",
            },
            width=320,
            height=640,
            label="narrow_phone",
        )
        kinds = {d.kind for d in defects}
        self.assertEqual(kinds, {"overflow", "runtime_error", "network_error"})
        context = format_qa_repair_context(VisualQAReport(passed=False, defects=defects, captures={"narrow_phone": {}}))
        self.assertIn("narrow_phone 320x640", context)
        self.assertIn("Wrap, Expanded, Flexible", context)

    def test_empty_tree_flags_defect_and_clean_result_passes(self):
        empty = analyze_probe_result({"errors": [], "network_errors": [], "tree": ""}, width=390, height=844, label="phone")
        self.assertEqual([d.kind for d in empty], ["empty_render"])
        clean = analyze_probe_result({"errors": [], "network_errors": [], "tree": "button 'Schedule'"}, width=1280, height=800, label="desktop")
        self.assertEqual(clean, [])

    async def test_run_responsive_qa_checks_all_three_viewports(self):
        fake = AsyncMock(return_value={"errors": [], "network_errors": [], "tree": "button 'Schedule'", "image": "abc", "steps": []})
        with tempfile.TemporaryDirectory() as tmp, patch("flutterforge.visual_qa.inspect_preview", fake):
            report = await run_responsive_qa(Path(tmp), "a" * 32)
        self.assertTrue(report.passed)
        self.assertEqual(set(report.captures.keys()), {"narrow_phone", "phone", "desktop"})
        self.assertEqual(fake.await_count, 3)

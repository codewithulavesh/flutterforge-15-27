"""Pinned FlutterForge benchmark suite, trajectory scorer, and prompt-compiler evals."""
from __future__ import annotations

import re
from dataclasses import dataclass

from .prompt_compiler import compile_build_prompt

_LEAKED_TOOL_PATTERN = re.compile(r'(?i)(?:\bjson\s+tool\s+calls?\s*:\s*\{|\{\s*"calls"\s*:\s*\[)')


@dataclass(frozen=True)
class BenchmarkTask:
    id: str
    prompt: str
    expected_archetype: str
    expect_enhanced: bool = True
    kind: str = "generate"


BENCHMARK_TASKS: tuple[BenchmarkTask, ...] = (
    BenchmarkTask("ecommerce-typo", "create a eccomerce", "ecommerce", expect_enhanced=True),
    BenchmarkTask("todo-basic", "make a todo app", "todo", expect_enhanced=True),
    BenchmarkTask("dashboard-saas", "build an analytics dashboard", "dashboard", expect_enhanced=True),
    BenchmarkTask("finance-expenses", "track my expenses", "finance", expect_enhanced=True),
    BenchmarkTask("booking-clinic", "build a clinic booking calendar", "booking", expect_enhanced=True),
    BenchmarkTask("chat-dm", "make a chat messaging app", "chat", expect_enhanced=True),
    BenchmarkTask(
        "daybridge-detailed",
        (
            "Build Daybridge, a two-screen Flutter campus planner with a weekly timetable and assignment deadlines. "
            "Use two Material navigation tabs named Schedule and Assignments. Show Monday and Tuesday classes with times. "
            "Allow adding an assignment with title and due date, marking it done and deleting it. Include a sample "
            "assignment and empty state. Use in-memory state only, no packages, a light theme with indigo accents "
            "and responsive layouts at 320px. Include widget tests for switching tabs and completing an assignment."
        ),
        "booking",
        expect_enhanced=False,
    ),
)


def evaluate_prompt_compiler(tasks: tuple[BenchmarkTask, ...] = BENCHMARK_TASKS) -> dict:
    """Measure archetype accuracy and enhancement selectivity across benchmark prompts."""
    results = []
    passed = 0
    for task in tasks:
        compiled = compile_build_prompt(task.prompt, auto_enhance=True)
        ok = compiled.archetype == task.expected_archetype and compiled.enhanced == task.expect_enhanced
        if ok:
            passed += 1
        results.append({
            "id": task.id,
            "ok": ok,
            "expected_archetype": task.expected_archetype,
            "actual_archetype": compiled.archetype,
            "enhanced": compiled.enhanced,
            "compiled_chars": len(compiled.compiled),
        })
    total = max(1, len(tasks))
    return {"total": len(tasks), "passed": passed, "accuracy": round(passed / total, 4), "tasks": results}


def score_trajectory(events: list[dict], *, validation_passed: bool, reply: str = "") -> dict:
    """Compute deterministic quality metrics from a single job's event log."""
    tool_calls = sum(1 for e in events if e.get("type") == "tool_completed")
    tool_errors = sum(1 for e in events if e.get("type") == "tool_completed" and e.get("outcome") == "error")
    escalations = sum(1 for e in events if e.get("type") == "task_retry" and "Escalating" in str(e.get("message", "")))
    prompt_enhanced = any(e.get("type") == "prompt_enhanced" for e in events)
    leaked_tool_json = bool(_LEAKED_TOOL_PATTERN.search(reply or ""))
    return {
        "passed": bool(validation_passed),
        "tool_calls": tool_calls,
        "tool_errors": tool_errors,
        "escalations": escalations,
        "prompt_enhanced": prompt_enhanced,
        "leaked_tool_json": leaked_tool_json,
    }


def summarize_eval_results(scores: list[dict]) -> dict:
    """Aggregate pass@1, leaked-JSON rate, tool-error rate, and enhancement rate."""
    if not scores:
        return {"count": 0, "pass_at_1": 0.0, "leaked_json_rate": 0.0, "tool_error_rate": 0.0, "enhancement_rate": 0.0}
    count = len(scores)
    total_tools = sum(s.get("tool_calls", 0) for s in scores)
    total_tool_errors = sum(s.get("tool_errors", 0) for s in scores)
    return {
        "count": count,
        "pass_at_1": round(sum(1 for s in scores if s.get("passed")) / count, 4),
        "leaked_json_rate": round(sum(1 for s in scores if s.get("leaked_tool_json")) / count, 4),
        "tool_error_rate": round(total_tool_errors / total_tools, 4) if total_tools else 0.0,
        "enhancement_rate": round(sum(1 for s in scores if s.get("prompt_enhanced")) / count, 4),
    }

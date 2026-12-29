"""CLI runner for FlutterForge prompt-compiler & eval suite.

Usage:
    python -m flutterforge.evals
"""
from __future__ import annotations

import json
import sys

from .eval_suite import BENCHMARK_TASKS, evaluate_prompt_compiler


def format_markdown_report(report: dict) -> str:
    lines = [
        f"# FlutterForge Eval Report — Prompt Compiler ({report['passed']}/{report['total']} = {report['accuracy'] * 100:.1f}%)",
        "",
        "| Task | Expected | Actual | Enhanced | Chars | Status |",
        "| :--- | :--- | :--- | :---: | :---: | :---: |",
    ]
    for task in report["tasks"]:
        status = "PASS" if task["ok"] else "FAIL"
        lines.append(
            f"| `{task['id']}` | `{task['expected_archetype']}` | `{task['actual_archetype']}` | "
            f"{'yes' if task['enhanced'] else 'no'} | {task['compiled_chars']} | **{status}** |"
        )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    report = evaluate_prompt_compiler(BENCHMARK_TASKS)
    if "--json" in args:
        print(json.dumps(report, indent=2))
    else:
        print(format_markdown_report(report))
    return 0 if report["accuracy"] == 1.0 else 1


if __name__ == "__main__":
    raise SystemExit(main())

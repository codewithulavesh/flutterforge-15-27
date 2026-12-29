"""Multi-viewport visual & runtime QA checks on top of preview_probe.py.

Exercises compiled Flutter web previews at narrow phone (320px), standard phone (390px),
and desktop (1280px) viewports, flags RenderFlex overflows, runtime/console errors, failed
network requests, and empty trees, and formats concrete defects for the repair loop.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from .preview_probe import Interaction, Probe, inspect_preview

QA_VIEWPORTS: tuple[tuple[int, int, str], ...] = (
    (320, 640, "narrow_phone"),
    (390, 844, "phone"),
    (1280, 800, "desktop"),
)

_OVERFLOW_PATTERN = re.compile(r"RenderFlex overflowed|overflowed by \d+(?:\.\d+)? pixels", re.I)


@dataclass(frozen=True)
class ViewportDefect:
    viewport: str
    width: int
    height: int
    kind: str
    message: str


@dataclass(frozen=True)
class VisualQAReport:
    passed: bool
    defects: list[ViewportDefect] = field(default_factory=list)
    captures: dict[str, dict] = field(default_factory=dict)

    def summary(self) -> str:
        if self.passed:
            return f"Visual QA passed across {len(self.captures)} viewport(s)."
        return f"Visual QA found {len(self.defects)} defect(s) across {len(self.captures)} viewport(s)."


def analyze_probe_result(result: dict, *, width: int, height: int, label: str) -> list[ViewportDefect]:
    """Deterministically detect runtime, layout-overflow, and empty-render defects."""
    defects: list[ViewportDefect] = []
    if result.get("error"):
        defects.append(ViewportDefect(label, width, height, "probe_error", str(result["error"])[:300]))
    for err in result.get("errors") or []:
        text = str(err)[:300]
        kind = "overflow" if _OVERFLOW_PATTERN.search(text) else "runtime_error"
        defects.append(ViewportDefect(label, width, height, kind, text))
    for net in result.get("network_errors") or []:
        defects.append(ViewportDefect(label, width, height, "network_error", str(net)[:240]))
    tree = str(result.get("tree") or "").strip()
    if _OVERFLOW_PATTERN.search(tree) and not any(d.kind == "overflow" for d in defects):
        defects.append(ViewportDefect(label, width, height, "overflow", "RenderFlex overflow detected in rendered tree."))
    if not tree and not defects:
        defects.append(ViewportDefect(label, width, height, "empty_render", "Rendered accessibility tree is empty."))
    return defects


async def run_responsive_qa(
    root: Path,
    key: str,
    *,
    viewports: tuple[tuple[int, int, str], ...] = QA_VIEWPORTS,
    steps: tuple[Interaction, ...] = (),
) -> VisualQAReport:
    """Inspect a built preview across multiple responsive viewports."""
    defects: list[ViewportDefect] = []
    captures: dict[str, dict] = {}
    for width, height, label in viewports:
        probe = Probe(width=width, height=height, steps=list(steps))
        result = await inspect_preview(root, key, probe, inline=True)
        defects.extend(analyze_probe_result(result, width=width, height=height, label=label))
        captures[label] = {
            "width": width,
            "height": height,
            "tree": result.get("tree", ""),
            "image": result.get("image"),
            "steps": result.get("steps", []),
        }
    return VisualQAReport(passed=not defects, defects=defects, captures=captures)


def format_qa_repair_context(report: VisualQAReport) -> str:
    """Format visual/runtime defects into focused instructions for the repair agent."""
    if report.passed:
        return ""
    lines = [report.summary(), "Fix every viewport defect below without breaking existing behavior or tests:"]
    for defect in report.defects[:12]:
        lines.append(f"- [{defect.viewport} {defect.width}x{defect.height}] ({defect.kind}): {defect.message}")
    if any(d.kind == "overflow" for d in report.defects):
        lines.append("Replace rigid Row children with Wrap, Expanded, Flexible, or scrollable containers at 320px.")
    return "\n".join(lines)

"""Policy and compact observations shared by generation, tools and repair."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass

from .diagnostics import redact


def content_id(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


@dataclass(frozen=True)
class Route:
    level: int
    strategy: str
    brief: str


def route_task(kind, prompt, existing, options):
    # Only remove the wizard envelope when both boundaries are present.
    wrapped = re.search(r"(?ms)^Description: (.*?)\nPlatform: [^\n]+\nBackend: ", prompt)
    brief = wrapped[1].strip() if wrapped else prompt
    if kind in {"chat", "validate", "repair"}:
        return Route(0, kind, brief)
    if (
        kind == "modify"
        and len(brief) <= 300
        and not re.search(r"\b(migrate|refactor|database|authentication|architecture|backend)\b", brief, re.I)
    ):
        return Route(1, "focused", brief)
    service = re.search(
        r"\b(supabase|firebase|oauth|authentication|database|payments?|server|api|cloud|"
        r"storage|persist\w*|login|sign[- ]?in)\b",
        brief,
        re.I,
    ) or re.search(r"(?m)^Backend: (?!None)[^\n]+", prompt)
    if len(existing) > 80 or len(brief) > 4000:
        return Route(5, "repository", brief)
    if service:
        return Route(4, "services", brief)
    if re.search(r"\b(multi[- ]?screen|(?:two|three|[2-9])[- ]screens?|navigation|tabs|riverpod|bloc|provider)\b", brief, re.I):
        return Route(3, "planned", brief)
    simple = re.search(r"\b(single[- ](?:screen|page)|one[- ]screen|counter|stopwatch|calculator|timer)\b", brief, re.I)
    local = re.search(
        r"\b(no (?:external |third[- ]party )?(?:packages|dependencies)|flutter sdk only|sdk[- ]only)\b", brief, re.I
    )
    if (
        kind == "generate"
        and not existing
        and simple
        and local
        and len(brief) <= 800
        and not any(options.get(k) for k in ("images", "saved_plan", "visual", "search", "instructions"))
        and not re.search(r"\.dart\b|\.yaml\b|\b(?:assets?|fonts?|plugins?|camera|maps?)\b", brief, re.I)
    ):
        return Route(2, "sdk", brief)
    return Route(3, "planned", brief)


def failure_signature(report):
    """Group equivalent compiler errors even after line numbers move."""
    paths = sorted({loc["path"] for loc in report["locations"]})
    lines = [
        s.strip()
        for s in report["log"].splitlines()
        if re.search(r"error|expected|failed|undefined|exception|doesn't match|not found", s, re.I)
    ]
    key = re.sub(r"\d+", "#", " ".join(lines[:3]) or report["log"][-250:])
    return content_id(json.dumps([report["gate"], paths, key]))[:16]


def should_escalate_failure(history: list[dict], signature: str, *, threshold: int = 1) -> bool:
    """Return True once the same failure_signature has already occurred at least `threshold` times."""
    return sum(1 for item in history if item.get("signature") == signature) >= threshold


def detect_oscillation(revisions: list[str]) -> bool:
    """Detect A -> B -> A edit oscillation so repair can pivot strategy instead of looping."""
    return len(revisions) >= 3 and revisions[-1] == revisions[-3] and revisions[-1] != revisions[-2]


def compact_tools(transcript, memory, *, limit, turns):
    """Keep the latest result verbatim. Never rewrite the stored transcript."""
    while len(transcript) > 1 and (len(transcript) > turns or len(json.dumps(transcript)) > limit):
        for entry in transcript.pop(0)["results"]:
            call = entry.get("call") or {}
            if not isinstance(call, dict):
                continue
            name = call.get("name")
            args = call.get("arguments") or {}
            if not isinstance(args, dict):
                args = {}
            out = entry.get("output")
            if not isinstance(out, dict):
                continue
            if out.get("error") or out.get("code"):
                memory.setdefault("failures", []).append(
                    {
                        "tool": name,
                        "path": args.get("path"),
                        "code": out.get("code"),
                        "message": redact(str(out.get("error") or out.get("output") or ""))[-300:],
                    }
                )
            elif name in {"read_file", "read_range"} and args.get("path"):
                memory.setdefault("files_read", []).append(args["path"])
            elif name in {"write_file", "patch_file", "move_file", "delete_file", "apply_patch", "restore_checkpoint"}:
                memory.setdefault("edits_made", []).append(
                    {"tool": name, "path": args.get("path"), "revision": out.get("revision")}
                )
            if name == "run_command":
                memory.setdefault("commands_run", []).append(
                    {"command": redact(args.get("command", ""))[:160], "code": out.get("code")}
                )
        for key in memory:
            memory[key] = memory[key][-8:]


def focus_context(source, prompt, extra, graph, index, budget):
    """Rank current diagnostics, named paths and their imports ahead of general retrieval."""
    from .skills import ranked_source

    excerpts = ranked_source(source, f"{prompt} {extra}", budget, index)
    named = sorted((p for p in source if p in extra or p in prompt), key=lambda p: (p not in extra, p))
    order = list(dict.fromkeys([*named, *(dep for p in named for dep in sorted(graph.get(p, ()))), *excerpts]))
    result = {}
    for path in order:
        if budget <= 0:
            break
        text = excerpts.get(path, source[path])
        result[path] = text[:budget]
        budget -= len(result[path])
    return result

"""Project-only diagnostic evidence shared by terminal, validation and repair."""
from __future__ import annotations

import posixpath
import re

from .skills import index_file

_SECRET = re.compile(
    r"""(?ix)(?:\b(?:bearer|basic)\s+[\w.+/=-]+|(?:sk-|nvapi-|gh[pousr]_|github_pat_|AKIA)[\w-]{10,}"""
    r"""|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b[\w-]*(?:api[_-]?key|password|passwd|secret|token|authorization)"""
    r"""[\w-]*["']?\s*[:=]\s*(?:"[^"\n]*"|'[^'\n]*'|[^\n,;]+)|\b[\w+.-]{1,24}://[^/\s]+:[^/\s]+@)"""
)
_LOCATION = re.compile(r"""([\w./-]+\.(?:dart|py|yaml|sql|js|ts|tsx|json))(?:(?::|["'], line |\()([0-9]+)(?:[:,]([0-9]+))?)?""")
_COMMANDS = {"runtime health": "check-runtime.py", "pub get": "flutter pub get --offline", "format": "dart format --output=none --set-exit-if-changed lib test",
             "analyze": "flutter analyze --no-pub", "test": "flutter test --no-pub",
             "service checks": "/opt/flutterforge/check-services", "build web": "flutter build web --no-pub"}


def redact(text: str) -> str:
    text = re.sub(r"-----BEGIN [^-\n]*PRIVATE KEY-----.*?(?:-----END [^-\n]*PRIVATE KEY-----|$)",
                  "[redacted]", text, flags=re.S)
    return _SECRET.sub("[redacted]", text)


EXCERPT_LIMIT = 1400
EXCERPT_BUDGET = 12_000


def _excerpt(files: dict[str, str], path: str, number: int) -> str:
    lines = files[path].splitlines()
    start = max(0, number - 9)
    snippet = "\n".join(f"{i + 1}: {lines[i]}" for i in range(start, min(number + 8, len(lines))))
    return redact(snippet)[:EXCERPT_LIMIT]


def evidence(files: dict[str, str], log: str, steps=()) -> dict:
    log = redact(log)
    failed = next((s for s in reversed(steps) if s.get("exit_code")), {})
    gate = failed.get("name", "")
    locations = []
    sources = {}
    related = set()
    seen = set()
    # dart format uses "line 9, column 2 of lib/app.dart" unlike analyze.
    normalized = re.sub(r"line (\d+), column (\d+) of ([\w./-]+\.dart)", r"\3:\1:\2", log)
    for match in _LOCATION.finditer(normalized):
        path, line, col = match.groups()
        if path not in files:
            parts = path.split("/")
            path = next(("/".join(parts[i:]) for i in range(1, min(len(parts), 12))
                         if "/".join(parts[i:]) in files), "")
        if not path or (path, line) in seen:
            continue
        seen.add((path, line))
        number = int(line[:8]) if line else 1
        locations.append({"path": path, "line": number if line else None,
                          "column": int(col[:8]) if col else None, "excerpt": ""})
        if path not in sources:
            imports = index_file(path, files[path])["imports"]
            sources[path] = imports[:12]
            for dep in imports:
                target = ("lib/" + dep.partition("/")[2] if dep.startswith("package:") else
                          posixpath.normpath(posixpath.join(posixpath.dirname(path), dep)))
                if target in files:
                    related.add(target)
    if (gate == "pub get" or "version solving failed" in log or "Dart SDK version" in log) and "pubspec.yaml" in files:
        if not any(item["path"] == "pubspec.yaml" for item in locations):
            sdk_line = next((idx + 1 for idx, ln in enumerate(files["pubspec.yaml"].splitlines())
                             if re.match(r"^\s*sdk\s*:", ln)), 1)
            locations.append({"path": "pubspec.yaml", "line": sdk_line, "column": None, "excerpt": ""})
            sources.setdefault("pubspec.yaml", [])
    # Keep every failing location for allowed-path and repair targeting while bounding excerpts.
    distinct = list(dict.fromkeys(item["path"] for item in locations))
    shared = min(EXCERPT_LIMIT, max(160, EXCERPT_BUDGET // max(1, len(distinct))))
    first = {}
    for index, item in enumerate(locations):
        first.setdefault(item["path"], index)
    first_indices = set(first.values())
    ordered = [*first.values(), *(index for index in range(len(locations)) if index not in first_indices)]
    remaining = EXCERPT_BUDGET
    for index in ordered:
        if remaining <= 0:
            break
        item = locations[index]
        number = item["line"] or 1
        excerpt = _excerpt(files, item["path"], number)
        allowance = shared if index in first_indices else EXCERPT_LIMIT
        excerpt = excerpt[:min(allowance, remaining)]
        item["excerpt"] = excerpt
        remaining -= len(excerpt)
    if len(log) <= 12000:
        compact_log = log
    else:
        # Preserve Flutter test assertion blocks (Expected / Actual / EXCEPTION CAUGHT) from the middle.
        key_lines = []
        capture = 0
        for line in log.splitlines():
            if any(marker in line for marker in ("EXCEPTION CAUGHT", "Expected:", "Actual:", "The following ", "Error:", "FAILED")):
                capture = 6
            if capture > 0:
                key_lines.append(line)
                capture -= 1
        middle = "\n".join(key_lines)[:3500]
        compact_log = log[:3500] + ("\n… [key failures] …\n" + middle if middle else "") + "\n…\n" + log[-5000:]
    return {"gate": gate, "command": _COMMANDS.get(gate, gate), "exit_code": failed.get("exit_code"),
            "locations": locations, "imports": sources, "related": sorted(related - sources.keys())[:12],
            "log": compact_log}

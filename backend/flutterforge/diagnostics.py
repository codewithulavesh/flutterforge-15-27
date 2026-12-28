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


def evidence(files: dict[str, str], log: str, steps=()) -> dict:
    log = redact(log)
    failed = next((s for s in reversed(steps) if s.get("exit_code")), {})
    gate = failed.get("name", "")
    locations = []
    sources = {}
    related = set()
    seen = set()
    for match in _LOCATION.finditer(log):
        path, line, col = match.groups()
        if path not in files:
            parts = path.split("/")
            path = next(("/".join(parts[i:]) for i in range(1, min(len(parts), 12))
                         if "/".join(parts[i:]) in files), "")
        if not path or (path, line) in seen:
            continue
        seen.add((path, line))
        number = int(line[:8]) if line else 1
        lines = files[path].splitlines()
        start = max(0, number - 9)
        snippet = "\n".join(f"{i + 1}: {lines[i]}" for i in range(start, min(number + 8, len(lines))))
        locations.append({"path": path, "line": number if line else None, "column": int(col[:8]) if col else None,
                          "excerpt": redact(snippet)[:1400]})
        imports = index_file(path, files[path])["imports"]
        sources[path] = imports[:12]
        for dep in imports:
            target = ("lib/" + dep.partition("/")[2] if dep.startswith("package:") else
                      posixpath.normpath(posixpath.join(posixpath.dirname(path), dep)))
            if target in files:
                related.add(target)
        if len(locations) >= 8:
            break
    return {"gate": gate, "command": _COMMANDS.get(gate, gate), "exit_code": failed.get("exit_code"),
            "locations": locations, "imports": sources, "related": sorted(related - sources.keys())[:12],
            "log": log if len(log) <= 12000 else log[:4000] + "\n…\n" + log[-8000:]}

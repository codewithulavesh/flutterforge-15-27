from __future__ import annotations

import json
import posixpath
import re
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import PurePosixPath

from . import local_skills
from .contracts import Patch, checked_source

WORD = re.compile(r"[a-z][a-z0-9]+", re.IGNORECASE)
SYMBOL = re.compile(r"(?m)^\s*(?:class|enum|mixin|extension|def|async def|interface|type)\s+(\w+)")
IMPORT = re.compile(r"""(?m)^\s*(?:import|export|from)\s+(?:"([^"]+)"|'([^']+)'|([^;\n]+))""")
EXPORT = re.compile(r"""(?m)^\s*export\s+["']([^"']+)["']""")
CONSTRUCTOR = re.compile(r"(?m)^\s*(?:const\s+)?([A-Z]\w*(?:\.\w+)?)\s*\(([^)]{0,160})\)")
WIDGET = re.compile(r"\bclass\s+(\w+)\s+extends\s+(?:StatelessWidget|StatefulWidget|ConsumerWidget|ConsumerStatefulWidget|HookWidget)\b")
TABLE = re.compile(r'\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)', re.I)
TOKEN = re.compile(r"\b(?:static\s+)?const\s+(?:Color\s+)?(\w+)\s*=\s*Color\(0x([a-fA-F0-9]{8})\)")
ROUTE = re.compile(r"""(?:@(\w+\.(?:get|post|put|delete|patch))\(\s*|path\s*:\s*)['"]([^'"]+)['"]""")
LANGUAGES = {".dart": "dart", ".py": "python", ".sql": "sql", ".ts": "typescript",
             ".tsx": "typescript", ".yaml": "yaml", ".yml": "yaml", ".json": "json",
             ".md": "markdown", ".html": "html", ".css": "css"}
TERM_STOP = frozenset(["the", "a", "an", "and", "or", "to", "on", "in", "is", "be", "for", "using", "with", "change", "add", "make", "improve", "update", "that", "this", "it"])


def index_file(path: str, content: str) -> dict:
    is_dart = path.endswith(".dart")
    return {
        "language": LANGUAGES.get(PurePosixPath(path).suffix.lower(), "text"),
        "symbols": list(dict.fromkeys(SYMBOL.findall(content)))[:40],
        "imports": list(dict.fromkeys("".join(match)[:240] for match in IMPORT.findall(content)))[:40],
        "exports": list(dict.fromkeys(EXPORT.findall(content)))[:20] if is_dart else [],
        "constructors": [f"{cls}({ ' '.join(params.split()) })" for cls, params in CONSTRUCTOR.findall(content)[:20]] if is_dart else [],
        "routes": list(dict.fromkeys(target[:240] for _, target in ROUTE.findall(content)))[:40],
        "widgets": list(dict.fromkeys(WIDGET.findall(content)))[:40] if is_dart else [],
        "tables": list(dict.fromkeys(TABLE.findall(content)))[:40] if path.endswith(".sql") else [],
        "color_tokens": dict(TOKEN.findall(content)[:40]) if is_dart else {},
    }


def project_graph(files, index=None):
    """Resolve only in-project Dart imports. External packages can share local filenames."""
    package = re.search(r"(?m)^name:\s*([a-zA-Z0-9_]+)", files.get("pubspec.yaml", ""))
    prefix = f"package:{package[1]}/" if package else None
    graph = {path: set() for path in files}
    for path, content in files.items():
        if not path.endswith(".dart"):
            continue
        metadata = (index or {}).get(path) or index_file(path, content)
        for dep in metadata["imports"]:
            if prefix and dep.startswith(prefix):
                target = "lib/" + dep[len(prefix):]
            elif ":" not in dep:
                target = posixpath.normpath(posixpath.join(posixpath.dirname(path), dep))
            else:
                continue
            if target in files and target != path:
                graph[path].add(target)
    return graph


def concepts(text):
    split = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", text)
    return (set(WORD.findall(text.lower())) | set(WORD.findall(split.lower()))) - TERM_STOP


def ranked_source(files: dict[str, str], request: str, budget: int, index: dict | None = None) -> dict[str, str]:
    terms = concepts(request)
    metadata = {p: (index or {}).get(p) or index_file(p, body) for p, body in files.items()}
    graph = project_graph(files, metadata)
    scores = {}
    for path, content in files.items():
        item = metadata[path]
        symbols = concepts(" ".join(v for key in ("symbols", "routes", "widgets", "tables")
                                    for v in item.get(key, [])))
        occurrences = Counter(WORD.findall(content[:60_000].lower()))
        scores[path] = (10 * len(terms & concepts(path)) + 7 * len(terms & symbols)
                        + sum(min(occurrences[term], 3) for term in terms)
                        + (3 if path in {"lib/main.dart", "pubspec.yaml"} else 0))
    # Propagate one hop only, so cycles cannot amplify relevance.
    direct = scores.copy()
    for path, deps in graph.items():
        for dep in deps:
            scores[dep] = max(scores[dep], direct[path] * .65)
            scores[path] = max(scores[path], direct[dep] * .4)
    result = {}
    ordered = sorted(scores, key=lambda name: (-scores[name], name))[:20]
    for i, path in enumerate(ordered):
        remaining = budget - len(path) - 10
        if remaining <= 0:
            continue
        count = min(3, len(ordered) - i)
        size = min(12_000, remaining, max(128, remaining // count))
        body = files[path]
        start = 0
        if len(body) > size and terms:
            # Keep an exact contiguous excerpt around the strongest matching line.
            best = offset = 0
            for line in body.splitlines(keepends=True):
                match = len(terms & concepts(line))
                if match > best:
                    best = match
                    start = min(len(body) - size, max(0, offset - size // 4))
                offset += len(line)
        result[path] = body[start:start + size]
        budget -= len(result[path]) + len(path) + 10
    return result


def symbol_references(files: dict[str, str]) -> dict[str, list[str]]:
    """Map each defined top-level symbol to files that reference it."""
    defined: dict[str, str] = {}
    for path, content in files.items():
        if path.endswith((".dart", ".py")):
            for sym in index_file(path, content)["symbols"]:
                defined.setdefault(sym, path)
    refs: dict[str, list[str]] = {}
    if not defined:
        return refs
    pattern = re.compile(r"\b(" + "|".join(re.escape(s) for s in sorted(defined, key=len, reverse=True)[:120]) + r")\b")
    for path, content in files.items():
        if not path.endswith((".dart", ".py")):
            continue
        for match in pattern.finditer(content):
            sym = match.group(1)
            if defined.get(sym) != path:
                bucket = refs.setdefault(sym, [])
                if path not in bucket:
                    bucket.append(path)
    return refs


def project_inventory(files: dict[str, str], query: str) -> dict:
    selected = (ranked_source(files, query, 24_000) if query else
                {path: files[path] for path in sorted(files)[:20]})
    refs = symbol_references(files)
    inventory = {}
    for path in selected:
        info = index_file(path, files[path])
        sym_refs = {sym: refs[sym][:8] for sym in info["symbols"] if sym in refs}
        if sym_refs:
            info = {**info, "referenced_by": sym_refs}
        inventory[path] = info
    return inventory


def palette_contrast(palette: dict[str, str]) -> list[dict]:
    """Measure explicit foreground/background pairs by relative luminance."""
    def luminance(color):
        if not re.fullmatch(r"#[a-fA-F0-9]{6}", color):
            return None
        srgb = [int(color[pos:pos + 2], 16) / 255 for pos in (1, 3, 5)]
        linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in srgb]
        return sum(weight * value for weight, value in zip((0.2126, 0.7152, 0.0722), linear, strict=True))

    checks = []
    for foreground, background in (("text", "background"), ("on_surface", "surface"), ("on_primary", "primary"),
                                   ("on_error", "error")):
        colors = [luminance(palette.get(token, "")) for token in (foreground, background)]
        if all(value is not None for value in colors):
            low, high = sorted(colors)
            ratio = (high + 0.05) / (low + 0.05)
            checks.append({"foreground": foreground, "background": background, "ratio": round(ratio, 2),
                           "passes_normal_text": ratio >= 4.5})
    return checks


def _unique_line_block_span(original: str, before: str) -> tuple[int, int] | None:
    """Find a single unique line-block match when exact substring matching misses minor whitespace."""
    orig_lines = original.splitlines(keepends=True)
    before_lines = before.splitlines()
    if not before_lines or len(before_lines) > len(orig_lines):
        return None
    offsets = [0]
    for line in orig_lines:
        offsets.append(offsets[-1] + len(line))

    def find_matches(normalizer) -> list[tuple[int, int]]:
        target = [normalizer(line) for line in before_lines]
        if not any(target):
            return []
        source = [normalizer(line.rstrip("\r\n")) for line in orig_lines]
        width = len(target)
        hits = []
        for start in range(len(source) - width + 1):
            if source[start:start + width] == target:
                end_offset = offsets[start + width]
                if not before.endswith(("\n", "\r")) and orig_lines[start + width - 1].endswith(("\n", "\r")):
                    end_offset -= len(orig_lines[start + width - 1]) - len(orig_lines[start + width - 1].rstrip("\r\n"))
                hits.append((offsets[start], end_offset))
                if len(hits) > 1:
                    return hits
        return hits

    for normalizer in (str.rstrip, str.strip):
        hits = find_matches(normalizer)
        if len(hits) == 1:
            return hits[0]
        if len(hits) > 1:
            return (-1, -1)
    return None


def apply_patch(files: dict[str, str], patch: Patch, allowed: set[str],
                allow_create_on_replace: bool = False) -> dict[str, str]:
    result = dict(files)
    for change in patch.changes:
        path = change.path
        if path not in allowed:
            raise ValueError(f"File {path} is outside this task's assigned paths. Remove it from the patch.")
        original = result.get(path)
        if change.operation == "create":
            if original is not None:
                if original == change.after:
                    continue
                if len(original.encode("utf-8")) <= 4096 or change.before is None:
                    result[path] = change.after
                    continue
                raise ValueError(f"File {path} already exists")
            result[path] = change.after
        elif change.operation == "delete":
            if original is None or original != change.before:
                raise ValueError(f"File {path} changed before deletion")
            del result[path]
        else:
            if original is None:
                if (not change.before or allow_create_on_replace) and change.after is not None:
                    result[path] = change.after
                    continue
                raise ValueError(f"Expected an unchanged source file at {path}")
            if change.before is None:
                if len(original.encode("utf-8")) > 32768:
                    raise ValueError(f"Full-file replace without before is only allowed for files <= 32 KB; supply an exact before excerpt for {path}.")
                if change.after is None or change.after == original:
                    raise ValueError("Replacement needs replacement content different from current source")
                result[path] = change.after
                continue
            if not change.before and original:
                raise ValueError(f"Expected an unchanged source file at {path}")
            before = change.before
            after = change.after
            if "\r\n" not in original and "\r\n" in before:
                before = before.replace("\r\n", "\n")
                after = after.replace("\r\n", "\n")
            index = original.find(before)
            if index >= 0:
                if original.find(before, index + 1) >= 0:
                    raise ValueError(f"Multiple matches in {path}. Include unique surrounding lines in before and after.")
                result[path] = original[:index] + after + original[index + len(before):]
                continue
            span = _unique_line_block_span(original, before)
            if span == (-1, -1):
                raise ValueError(f"Multiple matches in {path}. Include unique surrounding lines in before and after.")
            if span is None:
                raise ValueError(f"No match in {path}. Copy before exactly from current source, including whitespace.")
            start, end = span
            result[path] = original[:start] + after + original[end:]
    return checked_source(result)


def source_diff(before: dict[str, str], after: dict[str, str]) -> list[dict[str, str]]:
    return [{"path": path, "action": "created" if path not in before else "deleted" if path not in after else "modified"}
            for path in sorted(before.keys() | after.keys()) if before.get(path) != after.get(path)]


def flutter_web_source(files: dict[str, str]) -> dict[str, str]:
    """Add platform files needed by a clean Flutter Web checkout."""
    if "pubspec.yaml" not in files or "lib/main.dart" not in files:
        return files
    name = re.search(r"(?m)^name:\s*([a-z][a-z0-9_]*)\s*$", files["pubspec.yaml"])
    title = name[1].replace("_", " ").title() if name else "Flutter application"
    platform = {
        "web/index.html": (
            '<!doctype html>\n<html lang="en">\n<head>\n'
            '  <base href="$FLUTTER_BASE_HREF">\n'
            '  <meta charset="utf-8">\n'
            '  <meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f'  <title>{title}</title>\n'
            '  <link rel="manifest" href="manifest.json">\n'
            '</head>\n<body>\n  <script src="flutter_bootstrap.js" async></script>\n</body>\n</html>\n'
        ),
        "web/manifest.json": json.dumps({
            "name": title, "short_name": title[:24], "start_url": ".", "display": "standalone",
            "background_color": "#ffffff", "theme_color": "#ffffff",
        }, indent=2) + "\n",
    }
    return platform | files


@dataclass(frozen=True)
class Skill:
    id: str
    category: str
    description: str
    roles: tuple[str, ...]
    function: Callable
    inputs: tuple[str, ...]
    output: str
    version: str = "1.0.0"


ROLES = ("product", "architecture", "design", "database", "backend",
         "flutter", "integration", "qa", "repair", "devops", "security", "performance")
SKILLS = {
    skill.id: skill for skill in (
        Skill("source-retrieval", "context", "Rank project paths and excerpts by request and symbols.",
              (*ROLES, "assistant"), ranked_source, ("files", "request", "budget"), "Relevant source excerpts"),
        Skill("project-inventory", "context", "Inspect widgets, routes, imports, SQL tables and design tokens.",
              (*ROLES, "assistant"), project_inventory, ("files", "query"), "Source metadata by path"),
        Skill("palette-contrast", "design", "Measure contrast for explicit foreground and background tokens.",
              ("design", "flutter", "qa"), palette_contrast, ("palette",), "Contrast ratios and normal-text checks"),
        Skill("apply-patch", "engineering", "Apply exact edits atomically within assigned paths.",
              ROLES[3:10], apply_patch, ("files", "patch", "allowed"), "Validated project source"),
        Skill("flutter-web-source", "delivery", "Include platform entry files in a Flutter Web build or export.",
              ("qa", "devops"), flutter_web_source, ("files",), "Standalone Flutter Web source"),
        Skill("source-diff", "engineering", "List added, changed and deleted paths.",
              ROLES, source_diff, ("before", "after"), "Change list"),
    )
}


for pack in local_skills.PACKS:
    SKILLS[pack] = Skill(pack, "local-default", local_skills.DESCRIPTIONS[pack], local_skills.ROLES[pack],
                         local_skills.lookup, ("query",), "Role-specific guidance", local_skills.REPOS[pack][1][:12])


def execute_skill(role: str, skill_id: str, *args):
    skill = SKILLS[skill_id]
    if role not in skill.roles:
        raise PermissionError(f"Role {role} lacks access to {skill_id}")
    if skill.category == "local-default":
        return skill.function(skill_id, role, *args)
    return skill.function(*args)

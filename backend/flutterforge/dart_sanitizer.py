"""Standalone Dart sanitization, sanity checks, and static runtime-bug detection.

Extracted from workflow.py so generation, repair, and tests share one cohesive module.
"""
from __future__ import annotations

import re


def strip_embedded_tests(content: str) -> str:
    """Remove balanced top-level test()/testWidgets()/group() blocks accidentally appended to lib/ files."""
    pattern = re.compile(r"(?m)^[ \t]*(?:test|testWidgets|group)\s*\(")
    while True:
        match = pattern.search(content)
        if not match:
            break
        start = match.start()
        open_idx = content.find("(", start)
        if open_idx == -1:
            break
        depth = 0
        in_str: str | None = None
        escaped = False
        end = -1
        for idx in range(open_idx, len(content)):
            ch = content[idx]
            if escaped:
                escaped = False
                continue
            if in_str:
                if ch == "\\":
                    escaped = True
                elif ch == in_str:
                    in_str = None
                continue
            if ch in ("'", '"'):
                in_str = ch
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    end = idx + 1
                    while end < len(content) and content[end] in " \t":
                        end += 1
                    if end < len(content) and content[end] == ";":
                        end += 1
                    if end < len(content) and content[end] == "\n":
                        end += 1
                    break
        if end == -1:
            break
        content = content[:start] + content[end:]
    # Clean up any now-empty void main() { } wrapper left behind only for tests.
    content = re.sub(r"(?m)^[ \t]*void\s+main\s*\(\s*\)\s*\{\s*\}\s*\n?", "", content)
    return content


def sanitize_dart_content(path: str, content: str) -> str:
    """Fix unambiguous non-Dart artifacts emitted by LLMs (Python '#' headers, self-exports, misplaced imports)."""
    if not path.endswith(".dart") or not content:
        return content
    basename = path.rsplit("/", 1)[-1]
    lines = content.splitlines(keepends=True)
    out = []
    hoisted_imports: list[str] = []
    seen_imports: set[str] = set()
    in_code = False
    self_export = re.compile(rf"^\s*export\s+['\"](?:\./)?{re.escape(basename)}['\"]\s*;\s*$")
    import_line = re.compile(
        r"^\s*(import\s+['\"][^'\"]+['\"](?:\s+(?:as\s+[A-Za-z_]\w*|(?:show|hide)\s+[A-Za-z_,\s]+))?\s*;)\s*$"
    )
    for line in lines:
        if self_export.match(line):
            continue
        stripped = line.lstrip()
        if not in_code and stripped.startswith("#"):
            # Replace leading Python/Markdown '#' header comments with Dart '//' comments.
            indent = line[:len(line) - len(stripped)]
            body = stripped.lstrip("#").lstrip()
            ending = "\n" if line.endswith("\n") else ""
            out.append(f"{indent}// {body.rstrip()}{ending}")
            continue
        m_imp = import_line.match(line)
        if m_imp:
            normalized_imp = re.sub(r"\s+", " ", m_imp.group(1).strip())
            if in_code:
                # Hoist imports accidentally placed inside a class or below declarations.
                if normalized_imp not in seen_imports:
                    seen_imports.add(normalized_imp)
                    hoisted_imports.append(normalized_imp + "\n")
                continue
            seen_imports.add(normalized_imp)
            out.append(line)
            continue
        if stripped and not stripped.startswith("//"):
            in_code = True
        out.append(line)
    if hoisted_imports:
        insert_at = 0
        while insert_at < len(out):
            s = out[insert_at].lstrip()
            if not s or s.startswith("//") or s.startswith("library "):
                insert_at += 1
                continue
            break
        out[insert_at:insert_at] = hoisted_imports
    result = "".join(out)
    # Fix double-escaped literal dollar signs like symbol: '\\$' -> symbol: '\$' (avoids invalid '$' before quote).
    result = re.sub(r"\\\\\$(?=['\"\s),;:\]])", r"\\$", result)
    # Fix missing parentheses on createState() => _FooState; -> createState() => _FooState();
    result = re.sub(r"(createState\s*\(\s*\)\s*=>\s*_[A-Za-z0-9_]+)\s*;", r"\1();", result)
    # Fix Flutter 3.29+/3.47 ThemeData breaking changes (CardTheme -> CardThemeData, etc.).
    result = re.sub(r"\b(cardTheme\s*:\s*(?:const\s+)?)CardTheme\s*\(", r"\1CardThemeData(", result)
    result = re.sub(r"\b(dialogTheme\s*:\s*(?:const\s+)?)DialogTheme\s*\(", r"\1DialogThemeData(", result)
    result = re.sub(r"\b(tabBarTheme\s*:\s*(?:const\s+)?)TabBarTheme\s*\(", r"\1TabBarThemeData(", result)
    # Fix trailing comma inside generic type argument lists like showModalBottomSheet<\n  void,\n>(
    result = re.sub(
        r"(\b(?:showModalBottomSheet|showDialog|Provider\.of|Navigator\.push|Future|List|Set|Map|ValueChanged|Consumer|Selector)\s*<\s*[A-Za-z_][A-Za-z0-9_.,\s?]*?)\s*,\s*(>)",
        r"\1\2",
        result,
    )
    # Fix hallucinated Material color name Colors.emerald (including .shadeXXX) before stripping tests.
    _emerald_shades = {
        "50": "0xFFECFDF5", "100": "0xFFD1FAE5", "200": "0xFFA7F3D0", "300": "0xFF6EE7B7",
        "400": "0xFF34D399", "500": "0xFF10B981", "600": "0xFF059669", "700": "0xFF047857",
        "800": "0xFF065F46", "900": "0xFF064E3B",
    }
    result = re.sub(
        r"\bColors\.emerald\.shade(50|100|200|300|400|500|600|700|800|900)\b",
        lambda m: f"Color({_emerald_shades[m.group(1)]})",
        result,
    )
    result = re.sub(r"\bColors\.emerald\b", "Color(0xFF059669)", result)
    # Strip invalid .shadeXXX getters left on plain Color(...) instances.
    result = re.sub(r"(Color\(0x[0-9A-Fa-f]{8}\))\.shade\d+", r"\1", result)
    # Strip accidentally embedded flutter_test imports and top-level test()/testWidgets()/group() blocks
    # from lib/ files only when real app code (runApp) is present; otherwise let retry regenerate the app.
    if path.startswith("lib/") and "runApp(" in result and (
        "flutter_test" in result
        or re.search(r"(?m)^[ \t]*(?:test|testWidgets|group)\s*\(", result)
    ):
        result = re.sub(r"(?m)^[ \t]*import\s+['\"]package:flutter_test/[^'\"]+['\"][^;]*;\s*\n?", "", result)
        result = strip_embedded_tests(result)
    return result


def dart_runtime_issues(path: str, content: str) -> list[str]:
    """Catch high-frequency runtime bugs missed by `flutter analyze` before building web."""
    if not path.endswith(".dart") or not content:
        return []
    issues: list[str] = []
    # Detect DefaultTabController.of(context) inside a build() that creates DefaultTabController without Builder.
    if "DefaultTabController(" in content and "DefaultTabController.of(" in content:
        dtc_pos = content.find("DefaultTabController(")
        of_pos = content.find("DefaultTabController.of(")
        between = content[dtc_pos:of_pos] if dtc_pos < of_pos else ""
        if of_pos > dtc_pos and "Builder(" not in between:
            issues.append(
                f"{path}: DefaultTabController.of(context) is called using the outer BuildContext "
                "above DefaultTabController (throws 'Null check operator used on a null value' at runtime). "
                "Wrap the Scaffold in Builder(builder: (context) => ...) or use an explicit TabController/index."
            )
    # Detect MediaQuery.of(context) / Theme.of(context) / Localizations.of(context) inside initState().
    for m in re.finditer(r"void\s+initState\s*\(\s*\)\s*\{([^}]{0,1200})\}", content):
        body = m.group(1)
        for api in ("MediaQuery.of(", "Theme.of(", "Localizations.of("):
            if api in body:
                issues.append(
                    f"{path}: {api}context) called inside initState(); move inherited-widget lookups to didChangeDependencies() or build()."
                )
    return issues


def dart_sanity_error(path: str, content: str) -> str | None:
    """Catch obvious Dart syntax corruption before saving a generated file."""
    if not path.endswith(".dart"):
        return None
    if path.startswith("lib/") and re.search(r"(?m)^[ \t]*(?:test|testWidgets)\s*\(", content):
        return f"{path} contains top-level test()/testWidgets() calls; move tests into test/."
    # Strip comments and string literals before counting braces.
    scrubbed = re.sub(r"//[^\n]*|/\*[\s\S]*?\*/|'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"", "", content)
    if scrubbed.count("{") != scrubbed.count("}"):
        return f"{path} has unbalanced curly braces ({{={scrubbed.count('{')}, }}={scrubbed.count('}')})."
    return None


def extract_dart_contracts(files: dict[str, str], *, max_files: int = 12) -> dict[str, list[str]]:
    """Extract verbatim public Dart class & constructor signatures to prevent cross-file param mismatches."""
    contracts: dict[str, list[str]] = {}
    class_re = re.compile(r"(?m)^(?:abstract\s+)?class\s+([A-Z]\w*)\b")
    for path in sorted(p for p in (files or {}) if p.startswith("lib/") and p.endswith(".dart")):
        if len(contracts) >= max_files:
            break
        text = files[path]
        sigs: list[str] = []
        for match in class_re.finditer(text):
            cls = match.group(1)
            # Look for the matching constructor signature (including named `{...}` params) inside the class body.
            ctor_re = re.compile(rf"(?m)^[ \t]*(?:const\s+)?{re.escape(cls)}\s*\(([^;]{{0,800}})\)\s*[:;]")
            ctor = ctor_re.search(text, match.start(), min(len(text), match.start() + 1400))
            if ctor:
                params = " ".join(ctor.group(1).split())
                sigs.append(f"{cls}({params})")
            else:
                sigs.append(f"class {cls}")
            if len(sigs) >= 6:
                break
        if sigs:
            contracts[path] = sigs
    return contracts

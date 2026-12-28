"""Portable planning artifacts. Never embed raw prompts, tokens or conversation logs."""
from hashlib import sha256
from html import escape

from .diagnostics import redact


def plain(value):
    text = " ".join(redact(str(value)).split())
    return escape(text, quote=False).replace("[", r"\[").replace("`", r"\`")


def documents(plan):
    product, architecture, design = (plan[k] for k in ("product", "architecture", "design"))
    lines = [f"# {plain(product['title'])}", "", plain(product["objective"]), "",
             "## Working agreement", "",
             "Use this plan as the project brief. Check the current source and pubspec before editing. "
             "Preserve existing behavior, limit edits to the affected functions and add regression tests. "
             "Treat the checklist as requirements until verified. Record intentional departures here.", "",
             "## Run and verify", "", "```sh", "flutter pub get", "flutter analyze", "flutter test",
             "flutter build web", "flutter run -d chrome", "```"]

    def section(title, data, keys):
        lines.extend(["", f"## {title}"])
        for key in keys.split():
            value = data.get(key)
            if not value:
                continue
            label = key.replace("_", " ").capitalize()
            lines.extend(["", f"### {label}", ""])
            if isinstance(value, dict):
                lines.extend(f"- {plain(k)} — {plain(v)}" for k, v in value.items())
            elif isinstance(value, list):
                lines.extend(f"- {plain(v)}" for v in value)
            else:
                lines.append(plain(value))

    section("Product", product, "roles journeys screens features services")
    section("Architecture", architecture, "pattern decisions models dependencies endpoints navigation")
    section("Interface", design, "direction typography palette dark_palette spacing radii breakpoints grids "
            "navigation components states screen_compositions motion elevation accessibility")
    lines.extend(["", "## Planned files", ""])
    for file in architecture["files"]:
        lines.append(f"- `{file['path']}` ({file['role']}) — {plain(file['purpose'])}")
        if file.get("depends_on"):
            lines.append("  - Requires " + ", ".join(f"`{p}`" for p in file["depends_on"]))
    section("Decisions to confirm", product, "assumptions questions")
    lines.extend(["", "## Acceptance checklist", ""])
    lines.extend(f"- [ ] {plain(check)}" for check in product["acceptance"])
    body = "\n".join(lines) + "\n"
    digest = sha256(body.encode()).hexdigest()
    return {"CLAUDE.md": body, "WATERMARK.md": (
        f"# Created with FlutterForge\n\n**{plain(product['title'])}**\n\n"
        f"Original plan SHA-256 (UTF-8, LF)\n\n`{digest}`\n\n"
        "This fingerprint identifies the original plan. It does not certify the build or grant a license.\n"
    )}

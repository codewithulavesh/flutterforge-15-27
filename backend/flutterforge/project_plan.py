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


def ai_design_documents(plan: dict) -> dict[str, str]:
    """Generate structured ai_design/*.md context files from the planned product, interface, and architecture."""
    product, architecture, design = (plan[k] for k in ("product", "architecture", "design"))

    def render_section(title: str, data: dict, keys: list[str]) -> str:
        lines = [f"# {plain(product['title'])} — {title}", ""]
        for key in keys:
            value = data.get(key)
            if not value:
                continue
            lines.extend([f"## {key.replace('_', ' ').capitalize()}", ""])
            if isinstance(value, dict):
                lines.extend(f"- **{plain(k)}**: {plain(v)}" for k, v in value.items())
            elif isinstance(value, list):
                lines.extend(f"- {plain(v)}" for v in value)
            else:
                lines.append(plain(value))
            lines.append("")
        return "\n".join(lines).rstrip() + "\n"

    product_md = render_section("Product Specification", product, [
        "objective", "roles", "journeys", "screens", "features", "services", "assumptions", "questions", "acceptance",
    ])
    interface_md = render_section("Interface & Design Tokens", design, [
        "direction", "typography", "palette", "dark_palette", "spacing", "radii", "breakpoints",
        "grids", "navigation", "components", "states", "screen_compositions", "motion", "elevation", "accessibility",
    ])
    arch_lines = [render_section("System Architecture", architecture, [
        "pattern", "decisions", "models", "dependencies", "endpoints", "navigation",
    ]).rstrip(), "", "## Planned Files", ""]
    for f in architecture["files"]:
        deps = f" (depends on: {', '.join(f'`{d}`' for d in f.get('depends_on', []))})" if f.get("depends_on") else ""
        arch_lines.append(f"- `{f['path']}` [`{f['role']}`] — {plain(f['purpose'])}{deps}")
    architecture_md = "\n".join(arch_lines) + "\n"

    plan_lines = [
        f"# {plain(product['title'])} — Execution Plan", "",
        "## Acceptance Checklist", "",
        *[f"- [ ] {plain(c)}" for c in product.get("acceptance", [])],
        "", "## File Ownership & Build Order", "",
        *[f"- [ ] `{f['path']}` ({f['role']}) — {plain(f['purpose'])}" for f in architecture["files"]],
    ]
    plan_md = "\n".join(plan_lines) + "\n"

    readme_md = "\n".join([
        f"# {plain(product['title'])} — AI Design Context", "",
        plain(product["objective"]), "",
        "## Design & Context Files", "",
        "- [product.md](./product.md) — Product specification, screens, journeys, and acceptance criteria",
        "- [interface.md](./interface.md) — Material 3 theme tokens, palettes, typography, and accessibility",
        "- [architecture.md](./architecture.md) — Architecture decisions, data models, and file dependency graph",
        "- [plan.md](./plan.md) — Execution checklist and file ownership", "",
        "## Run & Verify", "",
        "```sh", "flutter pub get --offline", "flutter analyze", "flutter test", "flutter build web", "```",
    ]) + "\n"

    return {
        "ai_design/README.md": readme_md,
        "ai_design/product.md": product_md,
        "ai_design/interface.md": interface_md,
        "ai_design/architecture.md": architecture_md,
        "ai_design/plan.md": plan_md,
    }

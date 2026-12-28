"""Read-only skill adapters. Only the installer accesses Git or external repositories."""
from __future__ import annotations

import csv
import io
import json
import logging
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / ".flutterforge" / "skills"
UI = "ui-ux-pro-max"
FLUTTER = "flutter-autonomous-template"
SUPER = "superpowers"
REPOS = {
    UI: ("nextlevelbuilder/ui-ux-pro-max-skill", "6232af2d96dd32274d7fbbac67c3ae3f3fffc71d"),
    FLUTTER: ("K9i-0/flutter_autonomous_template", "091e72158531333cd38d8869e51d79929000c561"),
    SUPER: ("obra/superpowers", "522986dabe61efd8bee711a6ffe30df679cf6195"),
}
DESCRIPTIONS = {
    UI: "Match the brief to a product palette, design direction and Flutter accessibility guidance.",
    FLUTTER: "Plan feature folders, shared themes, UI checks and code review using the Flutter template.",
    SUPER: "Apply planning, test design, root cause analysis and evidence checks to each stage.",
}
GUIDES = {
    "assistant": ("brainstorming", "Look Before You Ask"),
    "product": ("brainstorming", "Look Before You Ask"),
    "architecture": ("writing-plans", "File Structure"),
    "flutter": ("writing-plans", "File Structure"),
    "integration": ("writing-plans", "File Structure"),
    "backend": ("writing-plans", "File Structure"),
    "database": ("writing-plans", "File Structure"),
    "qa": ("test-driven-development", "Good Tests"),
    "repair": ("systematic-debugging", "The Four Phases"),
    "devops": ("verification-before-completion", "The Gate Function"),
    "performance": ("verification-before-completion", "Common Failures"),
    "security": ("verification-before-completion", "Common Failures"),
}
ROLES = {
    UI: ("assistant", "design", "flutter", "integration", "qa"),
    FLUTTER: ("assistant", "product", "architecture", "design", "flutter", "integration", "qa", "repair", "performance"),
    SUPER: tuple(GUIDES),
}


def extract(skill, read):
    """Build a compact, non-executable index from named files in a pinned Git revision."""
    if skill == UI:
        def table(name):
            return list(csv.DictReader(io.StringIO(read(f"src/ui-ux-pro-max/data/{name}.csv"))))
        colors = {r["No"]: r for r in table("colors")}
        products = [{"type": r["Product Type"], "keywords": r["Keywords"],
                     "style": r["Primary Style Recommendation"],
                     "palette": {k: colors[r["No"]][k] for k in
                                 ("Primary", "On Primary", "Accent", "Background", "Foreground")}}
                    for r in table("products") if r["No"] in colors]
        tips = [{"topic": r["Guideline"], "do": r["Do"]} for r in table("stacks/flutter")
                if r["Status"].lower() != "deprecated"]
        return {"products": products, "tips": tips}
    if skill == FLUTTER:
        def guide(name):
            return read(f".claude/skills/{name}/SKILL.md")
        checklist = guide("flutter-ui-design").split("## Checklist\n")[1]
        return {
            "requirements": re.findall(r"^## (.+)$", guide("requirements-gathering"), re.M)[3:8],
            "ui": re.findall(r"^- \[ \] (.+)$", checklist, re.M)[1:6],
            "review": re.findall(r"^### \d+\. (.+)$", guide("self-review"), re.M)[:6],
            "theme": re.findall(r"^## Phase \d+: (.+)$", guide("ui-theming"), re.M)[:4],
            "structure": [path for path in (
                "lib/core/theme/app_theme.dart", "lib/core/theme/app_spacing.dart",
                "lib/features/settings/ui/screens/settings_screen.dart",
                "lib/features/settings/providers/settings_provider.dart",
                "lib/features/settings/data/repositories/settings_repository.dart") if read(path)],
        }
    guides = {}
    for name, heading in set(GUIDES.values()):
        doc = read(f"skills/{name}/SKILL.md")
        section = doc.split(f"## {heading}\n", 1)[1].split("\n## ", 1)[0]
        if name == "systematic-debugging":
            section = " → ".join(re.findall(r"^### Phase \d+: (.*)$", section, re.M))
        elif name == "verification-before-completion" and heading == "The Gate Function":
            section = " ".join(re.findall(r"^\d+\. (.*)$", section, re.M))
        else:
            if heading in {"Common Failures", "Good Tests"}:
                section = " ".join(line for line in section.splitlines() if line.startswith("|") and "---" not in line)
                section = " | ".join(section.split("|")[:13])
            else:
                section = ". ".join(" ".join(section.split()).split(". ")[:3]).rstrip(".") + "."
        guides[heading] = section
    return guides


def load(root=ROOT):
    packs = {}
    for key, (_, commit) in REPOS.items():
        path = root / f"{key}.json"
        if not path.is_file():
            continue
        try:
            entry = json.loads(path.read_text(encoding="utf8"))
            if entry["commit"] != commit or not entry["data"] or not all(entry["data"].values()):
                raise ValueError("Incomplete or outdated skill index")
            packs[key] = entry["data"]
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            logging.getLogger(__name__).warning("Rebuild local skill %s with backend/install_skills.py", key)
    return packs


PACKS = load() if os.getenv("FF_LOCAL_SKILLS", "true").lower() != "false" else {}


def terms(text):
    return set(re.findall("[a-z0-9]+", text.lower())) - {"app", "and", "with", "the", "for", "a", "flutter", "build"}


def lookup(key, role, query):
    data = PACKS[key]
    if role not in ROLES[key]:
        raise PermissionError("Skill unavailable for role")
    if key == UI:
        words = terms(query[:3000])
        def score(row):
            return 3 * len(words & terms(row["type"])) + len(words & terms(row["keywords"]))
        product = max(data["products"], key=score)
        tips = sorted(data["tips"], key=lambda r: -len(words & terms(r["topic"] + " " + r["do"])))
        return {"suggestion": {k: v for k, v in product.items() if k != "keywords"} if score(product) else {},
                "flutter": [r["do"] for r in tips[:2] if words & terms(r["topic"] + " " + r["do"])],
                "accessibility": [r["do"] for r in tips if "Semantics" in r["do"]][:1]}
    if key == FLUTTER:
        if role == "product":
            return {"consider": data["requirements"]}
        if role in {"architecture", "integration"}:
            return {"optional_layout": [p.replace("settings", "<feature>") for p in data["structure"]],
                    "rule": "Adapt to existing paths and requested scope. Do not add example files or dependencies."}
        if role in {"design", "flutter", "assistant"}:
            return {"check": data["ui"], "theme": data["theme"]}
        return {"review": data["review"]}
    name, heading = GUIDES[role]
    return {"guide": name, "reference": data[heading]}


def defaults(role, request):
    return {k: lookup(k, role, request) for k in PACKS if role in ROLES[k]}

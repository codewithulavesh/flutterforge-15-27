"""Cross-session repo rules (AGENTS.md) and verified failure-signature -> fix lesson store."""
from __future__ import annotations

import re
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path

from .diagnostics import redact

MAX_RULES_CHARS = 3_000


@dataclass(frozen=True)
class Lesson:
    signature: str
    pattern: str
    fix: str
    source: str = "builtin"
    hits: int = 0


BUILTIN_LESSONS: tuple[Lesson, ...] = (
    Lesson(
        signature="flutter-default-tab-controller-context",
        pattern=r"DefaultTabController|Null check operator used on a null value[\s\S]*main\.dart\.js",
        fix=(
            "Never call DefaultTabController.of(context) with the BuildContext of the widget that creates "
            "DefaultTabController. Wrap the child Scaffold in Builder(builder: (innerContext) => ...) or use "
            "an explicit TabController / int _selectedIndex with setState."
        ),
    ),
    Lesson(
        signature="flutter-inherited-null-check",
        pattern=r"Null check operator used on a null value|No ancestor of type|dependOnInheritedWidgetOfExactType",
        fix=(
            "Ensure the InheritedWidget / ChangeNotifier / Provider wrapper is mounted ABOVE MaterialApp "
            "or all consuming routes and TabBarView children in lib/main.dart."
        ),
    ),
    Lesson(
        signature="flutter-duplicate-tab-finder",
        pattern=r"Too many elements|Expected: exactly one matching candidate[\s\S]*Found \d+ widgets with text",
        fix=(
            "When the same label appears in both AppBar/header and TabBar, scope the widget test finder "
            "(e.g. find.descendant(of: find.byType(TabBar), matching: find.text('Schedule')))."
        ),
    ),
    Lesson(
        signature="flutter-3x-theme-api",
        pattern=r"CardTheme.*can't be assigned to.*CardThemeData|DialogTheme.*DialogThemeData|TabBarTheme.*TabBarThemeData|initialValue",
        fix=(
            "Use CardThemeData, DialogThemeData, and TabBarThemeData inside ThemeData, "
            "and use initialValue instead of value on DropdownButtonFormField."
        ),
    ),
    Lesson(
        signature="flutter-renderflex-overflow",
        pattern=r"RenderFlex overflowed|overflowed by \d+(?:\.\d+)? pixels",
        fix=(
            "Replace rigid Row children with Wrap, Expanded, Flexible, or SingleChildScrollView "
            "so layouts render cleanly at 320px width."
        ),
    ),
    Lesson(
        signature="flutter-pub-offline",
        pattern=r"version solving failed|Could not find a package named|Target of URI doesn't exist: 'package:",
        fix=(
            "Remove unseeded external packages and use only Flutter SDK or packages in default_worker_packages "
            "because the worker resolves dependencies offline."
        ),
    ),
)


def extract_project_rules(files: dict[str, str], *, limit: int = MAX_RULES_CHARS) -> str:
    """Extract concise repository rules from AGENTS.md (or CLAUDE.md fallback)."""
    for path in ("AGENTS.md", "CLAUDE.md"):
        content = (files or {}).get(path, "").strip()
        if content:
            return redact(content)[:limit]
    return ""


class LessonStore:
    """Lightweight SQLite store for verified failure -> fix lessons scoped by data_dir."""

    def __init__(self, data_dir: Path):
        self.db_path = Path(data_dir) / "lessons.db"
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as db:
            db.execute(
                """CREATE TABLE IF NOT EXISTS ff_lessons (
                    signature TEXT PRIMARY KEY,
                    pattern TEXT NOT NULL,
                    fix TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'verified',
                    hits INTEGER NOT NULL DEFAULT 1,
                    updated REAL NOT NULL
                )"""
            )

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def record(self, signature: str, pattern: str, fix: str, *, source: str = "verified") -> None:
        now = time.time()
        with self._connect() as db:
            db.execute(
                """INSERT INTO ff_lessons (signature, pattern, fix, source, hits, updated)
                   VALUES (?, ?, ?, ?, 1, ?)
                   ON CONFLICT(signature) DO UPDATE SET
                       fix=excluded.fix,
                       hits=hits+1,
                       updated=excluded.updated""",
                (signature[:80], pattern[:400], redact(fix)[:1000], source[:40], now),
            )

    def list_lessons(self) -> list[Lesson]:
        with self._connect() as db:
            rows = db.execute(
                "SELECT signature, pattern, fix, source, hits FROM ff_lessons ORDER BY hits DESC, updated DESC LIMIT 100"
            ).fetchall()
        return [
            Lesson(r["signature"], r["pattern"], r["fix"], r["source"], int(r["hits"]))
            for r in rows
        ]


def relevant_lessons(diagnostic_log: str, *, data_dir: Path | None = None, limit: int = 4) -> list[dict[str, str]]:
    """Return concise matching lessons (verified store first, then built-in patterns)."""
    if not diagnostic_log:
        return []
    candidates: list[Lesson] = []
    if data_dir is not None and (Path(data_dir) / "lessons.db").is_file():
        candidates.extend(LessonStore(data_dir).list_lessons())
    candidates.extend(BUILTIN_LESSONS)
    matched: list[dict[str, str]] = []
    seen: set[str] = set()
    for lesson in candidates:
        if lesson.signature in seen:
            continue
        try:
            if re.search(lesson.pattern, diagnostic_log, re.I):
                seen.add(lesson.signature)
                matched.append({"signature": lesson.signature, "fix": lesson.fix, "source": lesson.source})
        except re.error:
            continue
        if len(matched) >= limit:
            break
    return matched

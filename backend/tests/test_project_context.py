from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from test_engine import HEADERS, LOCAL_TOKEN, PROVIDER, SOURCE

from flutterforge.agent_tools import AgentTools, ToolCall
from flutterforge.api import create_app
from flutterforge.config import Settings
from flutterforge.contracts import JobInput, ProjectInput
from flutterforge.store import Store


class ProjectContextTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.store = Store(self.root)
        self.settings = Settings(data_dir=self.root, local_token=LOCAL_TOKEN,
                                 providers={"default": PROVIDER})
        self.api = self.enterContext(TestClient(create_app(self.settings, store=self.store), headers=HEADERS))
        self.project = self.api.post("/api/projects", json={"name": "Planner", "files": SOURCE}).json()
        self.url = f"/api/projects/{self.project['id']}"

    def test_instructions_are_saved_bounded_and_pinned_to_queued_jobs(self):
        self.assertEqual(self.api.get(f"{self.url}/context").json(), {"instructions": ""})
        self.assertEqual(self.api.put(f"{self.url}/context", json={"instructions": "x" * 8001}).status_code, 422)

        saved = self.api.put(f"{self.url}/context", json={"instructions": "Always use Material 3."})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json(), {"instructions": "Always use Material 3."})
        self.assertEqual(self.api.get(f"{self.url}/context").json(), {"instructions": "Always use Material 3."})

        created = self.api.post(f"{self.url}/plan", json={
            "prompt": "Plan the app", "expected_revision": self.project["revision"],
        })
        self.assertEqual(created.status_code, 202, created.text)
        job_id = created.json()["id"]
        claimed = self.store.claim(1)
        self.assertEqual(claimed["id"], job_id)
        self.assertEqual(claimed["input"]["instructions"], "Always use Material 3.")

        updated = self.api.put(f"{self.url}/context", json={"instructions": "Use a warm editorial palette."})
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(self.store.claim(1), None)
        self.assertEqual(claimed["input"]["instructions"], "Always use Material 3.")

        self.store.action("local-studio", job_id, "cancel")
        second = self.api.post(f"{self.url}/plan", json={
            "prompt": "Plan again", "expected_revision": self.project["revision"],
        })
        self.assertEqual(second.status_code, 202, second.text)
        self.assertEqual(self.store.claim(1)["input"]["instructions"], "Use a warm editorial palette.")

        other = self.store.create("other-account", ProjectInput(name="Private", files=SOURCE))
        self.assertEqual(self.api.get(f"/api/projects/{other['id']}/context").status_code, 404)
        self.assertEqual(self.api.get(f"{self.url}/context", headers={"Authorization": "Bearer wrong"}).status_code, 401)

    def test_memory_manual_crud_provenance_validation_and_owner_scope(self):
        saved = self.api.post(f"{self.url}/memory", json={
            "key": "design-preference", "value": "  Editorial teal  ",
        })
        self.assertEqual(saved.status_code, 200, saved.text)
        entry = saved.json()
        self.assertEqual(entry["key"], "design-preference")
        self.assertEqual(entry["value"], "Editorial teal")
        self.assertEqual(entry["agent"], "studio")
        self.assertIsNone(entry["job_id"])
        self.assertIsInstance(entry["updated"], float)

        updated = self.api.post(f"{self.url}/memory", json={
            "key": "design-preference", "value": "Calm indigo",
        })
        self.assertEqual(updated.status_code, 200, updated.text)
        memory = self.api.get(f"{self.url}/memory").json()
        self.assertEqual(len(memory), 1)
        self.assertEqual(memory[0]["value"], "Calm indigo")
        self.assertEqual(memory[0]["agent"], "studio")
        self.assertIsNone(memory[0]["job_id"])

        for body in (
            {"key": "bad key", "value": "value"},
            {"key": "k" * 81, "value": "value"},
            {"key": "ok", "value": "   "},
            {"key": "ok", "value": "v" * 2001},
            {"key": "ok", "value": "value", "extra": True},
        ):
            self.assertEqual(self.api.post(f"{self.url}/memory", json=body).status_code, 422, body)

        deleted = self.api.delete(f"{self.url}/memory/design-preference")
        self.assertEqual(deleted.status_code, 200, deleted.text)
        self.assertEqual(deleted.json(), {"deleted": True, "key": "design-preference"})
        self.assertEqual(self.api.get(f"{self.url}/memory").json(), [])
        self.assertEqual(self.api.delete(f"{self.url}/memory/design-preference").status_code, 404)

        other = self.store.create("other-account", ProjectInput(name="Private", files=SOURCE))
        self.assertEqual(self.api.get(f"/api/projects/{other['id']}/memory").status_code, 404)
        self.assertEqual(self.api.post(f"/api/projects/{other['id']}/memory",
                                       json={"key": "x", "value": "y"}).status_code, 404)
        self.assertEqual(self.api.delete(f"/api/projects/{other['id']}/memory/x").status_code, 404)
        self.assertEqual(self.api.post(f"{self.url}/memory", json={"key": "x", "value": "y"},
                                       headers={"Authorization": "Bearer wrong"}).status_code, 401)

        job = self.api.post(f"{self.url}/chat", json={
            "prompt": "Inspect", "expected_revision": self.project["revision"],
        }).json()
        claimed = self.store.claim(1)
        with self.store.connect(write=True) as db:
            self.store._write_memory(db, self.project["id"], "agent-note", "Use repository", "flutter", claimed["id"])
        self.store.action("local-studio", job["id"], "cancel")
        decisions = {item["key"]: item for item in self.api.get(f"{self.url}/memory").json()}
        self.assertEqual(decisions["agent-note"]["agent"], "flutter")
        self.assertEqual(decisions["agent-note"]["job_id"], claimed["id"])

    def test_memory_limit_allows_existing_key_updates_and_lists_all_entries(self):
        with self.store.connect(write=True) as db:
            for index in range(100):
                self.store._write_memory(db, self.project["id"], f"k{index}", "initial", "studio", None)

        rejected = self.api.post(f"{self.url}/memory", json={"key": "overflow", "value": "new"})
        self.assertEqual(rejected.status_code, 422)
        self.assertIn("100 entries", rejected.json()["detail"])
        updated = self.api.post(f"{self.url}/memory", json={"key": "k0", "value": "updated"})
        self.assertEqual(updated.status_code, 200, updated.text)
        memory = self.api.get(f"{self.url}/memory").json()
        self.assertEqual(len(memory), 100)
        self.assertEqual(next(item for item in memory if item["key"] == "k0")["value"], "updated")

    def test_memory_schema_migrates_preserving_existing_provenance_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            old = Store(root)
            project = old.create("local-studio", ProjectInput(name="Old", files=SOURCE))
            job = old.enqueue("local-studio", project["id"], "chat", JobInput(
                prompt="Inspect", expected_revision=project["revision"]))
            claimed = old.claim(1)
            old.remember(claimed, "flutter", "style", "Editorial")
            old.action("local-studio", job["id"], "cancel")

            db = sqlite3.connect(old.path)
            try:
                db.execute("ALTER TABLE ff_memory RENAME TO ff_memory_current")
                db.execute("""CREATE TABLE ff_memory (
                    project_id TEXT NOT NULL REFERENCES ff_projects(id), key TEXT NOT NULL,
                    value TEXT NOT NULL, agent TEXT NOT NULL, job_id TEXT NOT NULL REFERENCES ff_jobs(id),
                    updated DOUBLE PRECISION NOT NULL, PRIMARY KEY (project_id,key)
                )""")
                db.execute("""INSERT INTO ff_memory (project_id,key,value,agent,job_id,updated)
                              SELECT project_id,key,value,agent,job_id,updated FROM ff_memory_current""")
                db.execute("DROP TABLE ff_memory_current")
                db.commit()
                before = {row[1]: row for row in db.execute("PRAGMA table_info(ff_memory)").fetchall()}
                self.assertEqual(before["job_id"][3], 1)
            finally:
                db.close()

            migrated = Store(root)
            with migrated.connect() as db:
                columns = {row["name"]: row for row in db("PRAGMA table_info(ff_memory)").fetchall()}
                self.assertEqual(columns["job_id"]["notnull"], 0)
            memory = {item["key"]: item for item in migrated.memories("local-studio", project["id"])}
            self.assertEqual(memory["style"]["value"], "Editorial")
            self.assertEqual(memory["style"]["job_id"], job["id"])
            saved = migrated.set_memory("local-studio", project["id"], "manual", "Studio note")
            self.assertIsNone(saved["job_id"])
            self.assertEqual(saved["agent"], "studio")
            memory = {item["key"]: item for item in migrated.memories("local-studio", project["id"])}
            self.assertEqual(memory["manual"]["value"], "Studio note")
            self.assertIsNone(memory["manual"]["job_id"])

    def test_recipe_catalog_exposes_valid_manifest_and_reports_invalid_manifests(self):
        manifest = [
            {"id": "entry-files", "description": "Require entry files", "operation": "required_paths",
             "roles": ["flutter", "qa"], "paths": ["lib/main.dart", "pubspec.yaml"]},
            {"id": "feature-search", "description": "Rank feature source", "operation": "search",
             "roles": ["flutter"], "query": "theme color"},
            {"id": "source-index", "description": "Index feature metadata", "operation": "index",
             "roles": ["flutter"], "paths": ["lib/theme.dart"]},
        ]
        files = SOURCE | {"lib/theme.dart": "class ThemeScreen {}\n",
                          "flutterforge.skills.json": json.dumps(manifest)}
        project = self.store.create("local-studio", ProjectInput(name="Recipes", files=files))
        catalog = self.api.get(f"/api/projects/{project['id']}/skills")
        self.assertEqual(catalog.status_code, 200, catalog.text)
        self.assertEqual([item["id"] for item in catalog.json()], ["entry-files", "feature-search", "source-index"])
        self.assertEqual(catalog.json()[0]["paths"], ["lib/main.dart", "pubspec.yaml"])
        self.assertEqual(catalog.json()[1]["query"], "theme color")
        self.assertEqual(catalog.json()[2]["operation"], "index")

        invalid = self.store.create("local-studio", ProjectInput(name="Invalid", files={
            "flutterforge.skills.json": json.dumps([{"id": "project-inventory", "description": "Reserved",
                                                      "operation": "index", "roles": ["flutter"]}]),
        }))
        rejected = self.api.get(f"/api/projects/{invalid['id']}/skills")
        self.assertEqual(rejected.status_code, 422)
        self.assertIn("Invalid flutterforge.skills.json manifest", rejected.json()["detail"])


class ProjectRecipeTests(unittest.IsolatedAsyncioTestCase):
    async def test_project_recipes_execute_required_paths_ranked_search_and_index(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        store = Store(root)
        manifest = [
            {"id": "entry-files", "description": "Require entry files", "operation": "required_paths",
             "roles": ["flutter", "qa"], "paths": ["lib/main.dart", "pubspec.yaml"]},
            {"id": "feature-search", "description": "Rank feature source", "operation": "search",
             "roles": ["flutter", "qa"], "query": "theme color"},
            {"id": "source-index", "description": "Index feature metadata", "operation": "index",
             "roles": ["flutter", "qa"], "paths": ["lib/theme.dart"]},
        ]
        files = {
            "lib/main.dart": "void main() {}\n",
            "pubspec.yaml": "name: fixture\n",
            "lib/theme.dart": "class ThemeScreen { const color = Color(0xFF112233); }\n",
            "flutterforge.skills.json": json.dumps(manifest),
        }
        project = store.create("local-studio", ProjectInput(name="Recipes", files=files))
        store.enqueue("local-studio", project["id"], "chat", JobInput(
            prompt="Inspect", expected_revision=project["revision"]))
        claimed = store.claim(1)
        runtime = AgentTools(store, claimed, "flutter", files, "inspect")

        required = await runtime.execute(ToolCall(name="run_skill", arguments={"id": "entry-files"}), 0)
        self.assertEqual(required, {"passed": True, "missing": []})
        ranked = await runtime.execute(ToolCall(name="run_skill", arguments={"id": "feature-search"}), 1)
        self.assertEqual(list(ranked)[0], "lib/theme.dart")
        indexed = await runtime.execute(ToolCall(name="run_skill", arguments={"id": "source-index"}), 2)
        self.assertEqual(set(indexed), {"lib/theme.dart"})
        self.assertEqual(indexed["lib/theme.dart"]["color_tokens"], {"color": "FF112233"})
        with self.assertRaises(PermissionError):
            await AgentTools(store, claimed, "design", files, "design").execute(
                ToolCall(name="run_skill", arguments={"id": "source-index"}), 3)

from __future__ import annotations

import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock
from uuid import uuid4

from flutterforge.config import Settings
from flutterforge.contracts import ProjectInput
from flutterforge.store import Store, dump

DAY = 86400


class RetentionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.store = Store(self.root)
        self.owner = "local-studio"
        self.project = self.store.create(self.owner, ProjectInput(name="Shop", files={"README.md": "initial"}))
        self.project_id = self.project["id"]

    def add_job(self, status="completed", age_days=15, *, preview_key=None):
        job_id = str(uuid4())
        created = time.time() - age_days * DAY
        with self.store.connect(write=True) as db:
            revision = db("SELECT revision FROM ff_projects WHERE id=?", (self.project_id,)).fetchone()["revision"]
            db("""INSERT INTO ff_jobs (id,project_id,kind,status,created,input,source,revision)
                  VALUES (?,?,?,?,?,?,?,?)""",
               (job_id, self.project_id, "chat", status, created, dump({"prompt": "hello"}),
                dump({"README.md": "initial"}), revision))
            db("INSERT INTO ff_events VALUES (?,?,?)", (job_id, 1, dump({"seq": 1, "type": "queued"})))
            db("INSERT INTO ff_steps VALUES (?,?,?)", (job_id, "flutter-check.1", dump({
                "passed": True, "steps": [], "logs": "", "duration_ms": 1,
                "preview": {"key": preview_key or uuid4().hex, "revision": revision},
            })))
            db("INSERT INTO ff_messages VALUES (?,?,?,?,?,?)",
               (job_id, f"operation-{job_id}", "assistant", "user", "done", created))
            db("INSERT INTO ff_requests VALUES (?,?,?,?)",
               (self.project_id, f"request-{job_id}", job_id, "digest"))
        return job_id

    def add_runtime_log(self, key, age_days=15):
        with self.store.connect(write=True) as db:
            db("INSERT INTO ff_runtime_logs VALUES (?,?,?,?,?,?)",
               (self.project_id, key, str(uuid4()), time.time() - age_days * DAY, "error", "boom"))

    def count(self, table):
        with self.store.connect() as db:
            return db(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]

    def test_old_terminal_jobs_are_removed_with_events_steps_messages_and_requests(self):
        tied = "a" * 32
        self.add_job("completed", preview_key=tied)
        self.add_job("failed")
        self.add_job("cancelled")
        self.add_runtime_log(tied)
        self.add_runtime_log("b" * 32)  # Not produced by any pruned job.

        counts = self.store.prune(retention_days=14)

        self.assertEqual(counts["jobs"], 3)
        self.assertEqual(counts["events"], 3)
        self.assertEqual(counts["steps"], 3)
        self.assertEqual(counts["messages"], 3)
        self.assertEqual(counts["requests"], 3)
        self.assertEqual(counts["runtime_logs"], 1)
        for table in ("ff_jobs", "ff_events", "ff_steps", "ff_messages", "ff_requests"):
            self.assertEqual(self.count(table), 0, table)
        with self.store.connect() as db:
            keys = {row["preview_key"] for row in db("SELECT preview_key FROM ff_runtime_logs").fetchall()}
        self.assertEqual(keys, {"b" * 32})
        # Projects and their versions are never part of retention cleanup.
        self.assertEqual(self.store.project(self.owner, self.project_id)["files"], {"README.md": "initial"})
        self.assertEqual(len(self.store.versions(self.owner, self.project_id)), 1)
        self.assertEqual(self.store.prune(), {"jobs": 0})

    def test_recent_jobs_survive(self):
        self.store.replace(self.owner, self.project_id, self.project["revision"], {"README.md": "edited"})
        recent = self.add_job("completed", age_days=1)
        self.add_job("completed", age_days=15)

        counts = self.store.prune(retention_days=14)

        self.assertEqual(counts["jobs"], 1)
        with self.store.connect() as db:
            remaining = {row["id"] for row in db("SELECT id FROM ff_jobs").fetchall()}
        self.assertEqual(remaining, {recent})
        self.assertEqual(self.count("ff_events"), 1)
        self.assertEqual(self.count("ff_steps"), 1)
        self.assertEqual(len(self.store.versions(self.owner, self.project_id)), 2)
        self.assertEqual(self.store.project(self.owner, self.project_id)["files"], {"README.md": "edited"})

    def test_running_queued_and_waiting_jobs_are_never_removed(self):
        active = {self.add_job(status, age_days=30)
                  for status in ("queued", "running", "approval", "paused")}

        counts = self.store.prune(retention_days=14)

        self.assertEqual(counts["jobs"], 0)
        with self.store.connect() as db:
            remaining = {row["id"] for row in db("SELECT id FROM ff_jobs").fetchall()}
        self.assertEqual(remaining, active)
        self.assertEqual(self.count("ff_events"), len(active))

    def test_runtime_logs_for_the_current_preview_key_are_removed(self):
        job_id = self.add_job("completed")
        key = "c" * 32
        with self.store.connect(write=True) as db:
            db("UPDATE ff_projects SET preview=? WHERE id=?",
               (dump({"key": key, "revision": self.project["revision"], "job_id": job_id}), self.project_id))
        self.add_runtime_log(key)

        counts = self.store.prune()

        self.assertEqual(counts["runtime_logs"], 1)
        self.assertEqual(self.count("ff_runtime_logs"), 0)

    def test_conversation_links_of_pruned_jobs_are_removed(self):
        job_id = self.add_job("completed")
        conversation = self.store.create_conversation(self.owner, self.project_id, "Old thread")
        with self.store.connect(write=True) as db:
            db("INSERT INTO ff_conversation_jobs VALUES (?,?)", (job_id, conversation["id"]))
            db("INSERT INTO ff_conversation_events VALUES (?,?,?,?)", (conversation["id"], 1, job_id, 1))

        counts = self.store.prune()

        self.assertEqual(counts["jobs"], 1)
        self.assertEqual(counts["conversation_jobs"], 1)
        self.assertEqual(counts["conversation_events"], 1)
        self.assertEqual(self.count("ff_conversations"), 1)

    def test_project_memory_keeps_its_provenance_job(self):
        job_id = self.add_job("completed")
        with self.store.connect(write=True) as db:
            db("INSERT INTO ff_memory VALUES (?,?,?,?,?,?)",
               (self.project_id, "style", "Editorial", "designer", job_id, time.time()))

        counts = self.store.prune()

        self.assertEqual(counts, {"jobs": 0})
        self.assertEqual(self.count("ff_memory"), 1)
        with self.store.connect() as db:
            self.assertTrue(db("SELECT id FROM ff_jobs WHERE id=?", (job_id,)).fetchone())

    def test_manual_memory_without_provenance_does_not_block_pruning(self):
        job_id = self.add_job("completed")
        self.store.set_memory(self.owner, self.project_id, "convention", "Use Material 3")

        counts = self.store.prune()

        self.assertEqual(counts["jobs"], 1)
        with self.store.connect() as db:
            self.assertIsNone(db("SELECT id FROM ff_jobs WHERE id=?", (job_id,)).fetchone())
        memory = self.store.memories(self.owner, self.project_id)
        self.assertEqual(len(memory), 1)
        self.assertEqual(memory[0]["value"], "Use Material 3")
        self.assertIsNone(memory[0]["job_id"])

    def test_invalid_retention_is_rejected(self):
        with self.assertRaises(ValueError):
            self.store.prune(-1)
        with self.assertRaises(ValueError):
            Settings(retention_days=-1)

    def test_retention_setting_defaults_and_reads_the_environment(self):
        self.assertEqual(Settings().retention_days, 14)
        with mock.patch.dict(os.environ, {"FF_RETENTION_DAYS": "3"}):
            self.assertEqual(Settings.from_env().retention_days, 3)

    def test_malformed_step_output_does_not_block_pruning(self):
        job_id = self.add_job("completed")
        with self.store.connect(write=True) as db:
            db("UPDATE ff_steps SET output=? WHERE job_id=?", ("not json", job_id))

        self.assertEqual(self.store.prune()["jobs"], 1)


if __name__ == "__main__":
    unittest.main()

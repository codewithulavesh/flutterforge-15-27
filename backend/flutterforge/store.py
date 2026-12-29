from __future__ import annotations

import json
import re
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from .contracts import JobInput, ProjectInput, checked_source, revision
from .diagnostics import redact
from .skills import index_file


class Missing(Exception):
    pass


class Conflict(Exception):
    pass


class RateLimited(Exception):
    def __init__(self, retry_after: int):
        self.retry_after = retry_after


class LeaseLost(Exception):
    pass


TERMINAL = {"completed", "failed", "cancelled"}
LEASE_SECONDS = 45
SCHEMA = """
CREATE TABLE IF NOT EXISTS ff_projects (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL,
    revision TEXT NOT NULL, files TEXT NOT NULL, preview TEXT
);
CREATE TABLE IF NOT EXISTS ff_source_index (
    project_id TEXT NOT NULL REFERENCES ff_projects(id), path TEXT NOT NULL, metadata TEXT NOT NULL,
    PRIMARY KEY (project_id, path)
);
CREATE TABLE IF NOT EXISTS ff_project_context (
    project_id TEXT PRIMARY KEY REFERENCES ff_projects(id), instructions TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ff_versions (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES ff_projects(id),
    created DOUBLE PRECISION NOT NULL, label TEXT NOT NULL, revision TEXT NOT NULL, files TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ff_jobs (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES ff_projects(id),
    kind TEXT NOT NULL, status TEXT NOT NULL, created DOUBLE PRECISION NOT NULL,
    input TEXT NOT NULL, source TEXT NOT NULL, revision TEXT NOT NULL,
    approved INTEGER NOT NULL DEFAULT 0, lease TEXT, expires DOUBLE PRECISION, error TEXT, result TEXT
);
CREATE TABLE IF NOT EXISTS ff_conversations (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES ff_projects(id),
    title TEXT NOT NULL, created DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS ff_conversations_project ON ff_conversations(project_id, created);
CREATE TABLE IF NOT EXISTS ff_conversation_jobs (
    job_id TEXT PRIMARY KEY REFERENCES ff_jobs(id),
    conversation_id TEXT NOT NULL REFERENCES ff_conversations(id)
);
CREATE INDEX IF NOT EXISTS ff_conversation_jobs_thread ON ff_conversation_jobs(conversation_id);
CREATE TABLE IF NOT EXISTS ff_requests (
    project_id TEXT NOT NULL REFERENCES ff_projects(id), request_id TEXT NOT NULL,
    job_id TEXT NOT NULL REFERENCES ff_jobs(id), request_digest TEXT NOT NULL,
    PRIMARY KEY (project_id, request_id)
);
CREATE TABLE IF NOT EXISTS ff_steps (
    job_id TEXT NOT NULL REFERENCES ff_jobs(id), name TEXT NOT NULL, output TEXT NOT NULL,
    PRIMARY KEY (job_id, name)
);
CREATE TABLE IF NOT EXISTS ff_events (
    job_id TEXT NOT NULL REFERENCES ff_jobs(id), seq INTEGER NOT NULL,
    event TEXT NOT NULL, PRIMARY KEY (job_id, seq)
);
CREATE TABLE IF NOT EXISTS ff_conversation_events (
    conversation_id TEXT NOT NULL REFERENCES ff_conversations(id),
    seq BIGINT NOT NULL, job_id TEXT NOT NULL, job_seq INTEGER NOT NULL,
    PRIMARY KEY (conversation_id,seq), FOREIGN KEY (job_id,job_seq) REFERENCES ff_events(job_id,seq)
);
CREATE TABLE IF NOT EXISTS ff_memory (
    project_id TEXT NOT NULL REFERENCES ff_projects(id), key TEXT NOT NULL,
    value TEXT NOT NULL, agent TEXT NOT NULL, job_id TEXT REFERENCES ff_jobs(id),
    updated DOUBLE PRECISION NOT NULL, PRIMARY KEY (project_id,key)
);
CREATE TABLE IF NOT EXISTS ff_messages (
    job_id TEXT NOT NULL REFERENCES ff_jobs(id), operation_id TEXT NOT NULL,
    sender TEXT NOT NULL, recipient TEXT NOT NULL, content TEXT NOT NULL,
    created DOUBLE PRECISION NOT NULL, PRIMARY KEY (job_id,operation_id)
);
CREATE TABLE IF NOT EXISTS ff_workers (
    id TEXT PRIMARY KEY, updated DOUBLE PRECISION NOT NULL, capabilities TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ff_runtime_logs (
    project_id TEXT NOT NULL REFERENCES ff_projects(id), preview_key TEXT NOT NULL,
    id TEXT PRIMARY KEY, created DOUBLE PRECISION NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ff_projects_owner ON ff_projects(owner,id);
CREATE INDEX IF NOT EXISTS ff_jobs_queue ON ff_jobs(status, created);
CREATE INDEX IF NOT EXISTS ff_jobs_project ON ff_jobs(project_id, created);
CREATE INDEX IF NOT EXISTS ff_versions_project ON ff_versions(project_id, created);
"""


def dump(value) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=True)


def decode(row, *keys):
    data = dict(row)
    for key in keys:
        if data[key] is not None:
            data[key] = json.loads(data[key])
    return data


class Store:
    def __init__(self, data_dir: Path, database_url: str = ""):
        data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path = data_dir / "engine.db"
        self.database_url = database_url
        if not database_url:
            db = sqlite3.connect(self.path, timeout=10)
            try:
                db.execute("PRAGMA journal_mode=WAL")
            finally:
                db.close()
            self.path.chmod(0o600)
        with self.connect(write=True) as db:
            if self.database_url:
                db("CREATE SCHEMA IF NOT EXISTS flutterforge_private")
            for statement in SCHEMA.strip().split(";"):
                if statement.strip():
                    db(statement)
            if self.database_url:
                # Manual Studio notes have no provenance job; older databases may still
                # enforce NOT NULL here, so relax it during startup migration.
                db("ALTER TABLE ff_memory ALTER COLUMN job_id DROP NOT NULL")
        if not self.database_url:
            self._migrate_memory_table()

    def _migrate_memory_table(self):
        """Rebuild the SQLite memory table when its historical job_id column is NOT NULL."""
        db = sqlite3.connect(self.path, timeout=10)
        try:
            columns = {row[1]: row for row in db.execute("PRAGMA table_info(ff_memory)").fetchall()}
            if not columns or columns["job_id"][3] == 0:
                return
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE ff_memory_migrated (
                project_id TEXT NOT NULL REFERENCES ff_projects(id), key TEXT NOT NULL,
                value TEXT NOT NULL, agent TEXT NOT NULL, job_id TEXT REFERENCES ff_jobs(id),
                updated DOUBLE PRECISION NOT NULL, PRIMARY KEY (project_id,key)
            )""")
            db.execute("""INSERT INTO ff_memory_migrated (project_id,key,value,agent,job_id,updated)
                          SELECT project_id,key,value,agent,job_id,updated FROM ff_memory""")
            db.execute("DROP TABLE ff_memory")
            db.execute("ALTER TABLE ff_memory_migrated RENAME TO ff_memory")
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    @contextmanager
    def connect(self, *, write=False):
        if self.database_url:
            import psycopg
            from psycopg.rows import dict_row
            conn = psycopg.connect(self.database_url, row_factory=dict_row, connect_timeout=5)
            if write:
                conn.execute("SELECT pg_advisory_xact_lock(1990318152)")
            conn.execute("SET LOCAL search_path TO flutterforge_private, pg_catalog")

            def query(sql, args=()):
                return conn.execute(sql.replace("?", "%s"), args)
        else:
            conn = sqlite3.connect(self.path, timeout=10)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys=ON")
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            query = conn.execute
        try:
            yield query
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def _project(db, owner, project_id):
        row = db("SELECT * FROM ff_projects WHERE id=? AND owner=?", (project_id, owner)).fetchone()
        if not row:
            raise Missing("Project does not exist")
        return decode(row, "files", "preview")

    def create(self, owner: str, item: ProjectInput):
        project_id = str(item.id or uuid4())
        digest = revision(item.files)
        with self.connect(write=True) as db:
            result = db(
                "INSERT INTO ff_projects (id,owner,name,revision,files) VALUES (?,?,?,?,?) ON CONFLICT (id) DO NOTHING",
                (project_id, owner, item.name, digest, dump(item.files)),
            )
            project = self._project(db, owner, project_id)
            if result.rowcount:
                self._version(db, project_id, "Initial source", digest, item.files)
                self._update_index(db, project_id, {}, item.files)
            return project

    def project(self, owner, project_id):
        with self.connect() as db:
            return self._project(db, owner, project_id)

    def projects(self, owner):
        with self.connect() as db:
            return [dict(row) for row in db(
                "SELECT id,name,revision FROM ff_projects WHERE owner=? ORDER BY name,id", (owner,)
            ).fetchall()]

    @staticmethod
    def _version(db, project_id, label, digest, files):
        db("INSERT INTO ff_versions VALUES (?,?,?,?,?,?)",
           (str(uuid4()), project_id, time.time(), label, digest, dump(files)))

    @staticmethod
    def _update_index(db, project_id, before, after):
        indexed = {row["path"] for row in db(
            "SELECT path FROM ff_source_index WHERE project_id=?", (project_id,)
        ).fetchall()}
        for path in indexed - after.keys():
            db("DELETE FROM ff_source_index WHERE project_id=? AND path=?", (project_id, path))
        for path, value in after.items():
            if path not in indexed or before.get(path) != value:
                db("""INSERT INTO ff_source_index (project_id,path,metadata) VALUES (?,?,?)
                      ON CONFLICT (project_id,path) DO UPDATE SET metadata=excluded.metadata""",
                   (project_id, path, dump(index_file(path, value))))

    def source_index(self, job):
        with self.connect() as db:
            self._lease(db, job)
            current = db("SELECT revision FROM ff_projects WHERE id=?", (job["project_id"],)).fetchone()
            if current["revision"] == job["revision"]:
                rows = db("SELECT path,metadata FROM ff_source_index WHERE project_id=?",
                          (job["project_id"],)).fetchall()
                if len(rows) == len(job["source"]):
                    return {row["path"]: json.loads(row["metadata"]) for row in rows}
        return {path: index_file(path, value) for path, value in job["source"].items()}

    def project_context(self, owner, project_id, instructions=None):
        with self.connect(write=instructions is not None) as db:
            self._project(db, owner, project_id)
            if instructions is not None:
                db("""INSERT INTO ff_project_context (project_id,instructions) VALUES (?,?)
                      ON CONFLICT (project_id) DO UPDATE SET instructions=excluded.instructions""",
                   (project_id, instructions))
            row = db("SELECT instructions FROM ff_project_context WHERE project_id=?", (project_id,)).fetchone()
            return {"instructions": row["instructions"] if row else ""}

    @staticmethod
    def _replace(db, project_id, files, label):
        digest = revision(files)
        row = db("SELECT files FROM ff_projects WHERE id=?", (project_id,)).fetchone()
        Store._update_index(db, project_id, json.loads(row["files"]), files)
        db("UPDATE ff_projects SET files=?,revision=? WHERE id=?", (dump(files), digest, project_id))
        Store._version(db, project_id, label, digest, files)
        return digest

    def replace(self, owner, project_id, expected, files):
        with self.connect(write=True) as db:
            project = self._project(db, owner, project_id)
            if expected != project["revision"]:
                raise Conflict("Project changed. Load the current source before retrying.")
            if files != project["files"]:
                self._replace(db, project_id, files, "Source edit")
            return self._project(db, owner, project_id)

    def versions(self, owner, project_id):
        with self.connect() as db:
            self._project(db, owner, project_id)
            return [dict(row) for row in db(
                "SELECT id,revision,label,created FROM ff_versions WHERE project_id=? ORDER BY created DESC,id",
                (project_id,),
            ).fetchall()]

    def restore(self, owner, project_id, version_id, expected):
        with self.connect(write=True) as db:
            project = self._project(db, owner, project_id)
            if project["revision"] != expected:
                raise Conflict("Project changed. Reload before restoring.")
            row = db("SELECT files FROM ff_versions WHERE id=? AND project_id=?",
                     (version_id, project_id)).fetchone()
            if not row:
                raise Missing("Version does not exist")
            files = json.loads(row["files"])
            if files != project["files"]:
                self._replace(db, project_id, files, "Restored source")
            return self._project(db, owner, project_id)

    @staticmethod
    def _conversation(db, owner, conversation_id):
        row = db("""SELECT c.* FROM ff_conversations c JOIN ff_projects p ON p.id=c.project_id
                    WHERE c.id=? AND p.owner=?""", (conversation_id, owner)).fetchone()
        if not row:
            raise Missing("Conversation does not exist")
        return dict(row)

    def create_conversation(self, owner, project_id, title):
        with self.connect(write=True) as db:
            self._project(db, owner, project_id)
            key = str(uuid4())
            db("INSERT INTO ff_conversations VALUES (?,?,?,?)", (key, project_id, title, time.time()))
            return self._conversation(db, owner, key)

    def conversations(self, owner, project_id, before=None):
        with self.connect() as db:
            self._project(db, owner, project_id)
            sql = "SELECT * FROM ff_conversations WHERE project_id=?"
            args = (project_id,)
            if before:
                cursor = self._conversation(db, owner, before)
                if cursor["project_id"] != project_id:
                    raise Missing("Conversation does not exist")
                sql += " AND (created<? OR (created=? AND id<?))"
                args += (cursor["created"], cursor["created"], before)
            return [dict(row) for row in db(sql + " ORDER BY created DESC,id DESC LIMIT 30", args).fetchall()]

    def conversation(self, owner, conversation_id, before=None):
        with self.connect() as db:
            thread = self._conversation(db, owner, conversation_id)
            return {**thread, "messages": self._jobs(db, owner, thread["project_id"], before,
                                                     conversation_id=conversation_id)}

    def conversation_events(self, owner, conversation_id, after):
        with self.connect() as db:
            self._conversation(db, owner, conversation_id)
            active = db("""SELECT j.id FROM ff_jobs j JOIN ff_conversation_jobs c ON c.job_id=j.id
                            WHERE c.conversation_id=? AND j.status IN ('queued','running')""",
                        (conversation_id,)).fetchone()
            rows = db("""SELECT ce.seq,ce.job_id,e.event FROM ff_conversation_events ce
                         JOIN ff_events e ON e.job_id=ce.job_id AND e.seq=ce.job_seq
                         WHERE ce.conversation_id=? AND ce.seq>? ORDER BY ce.seq LIMIT 250""",
                      (conversation_id, after)).fetchall()
            events = []
            for row in rows:
                payload = json.loads(row["event"])
                events.append({**payload, "job_seq": payload["seq"], "seq": row["seq"], "job_id": row["job_id"]})
            return not active, events

    @staticmethod
    def _event(db, job_id, kind, **fields):
        def scrub(value):
            if isinstance(value, str):
                return redact(value)
            if isinstance(value, dict):
                return {k: scrub(v) for k, v in value.items()}
            if isinstance(value, list):
                return [scrub(item) for item in value]
            return value
        fields = scrub(fields)
        seq = db("SELECT COALESCE(MAX(seq),0) AS last FROM ff_events WHERE job_id=?",
                 (job_id,)).fetchone()["last"] + 1
        db("INSERT INTO ff_events VALUES (?,?,?)",
           (job_id, seq, dump({"seq": seq, "type": kind, "at": time.time(), **fields})))

        thread = db("SELECT conversation_id FROM ff_conversation_jobs WHERE job_id=?", (job_id,)).fetchone()
        if thread:
            conversation_id = thread["conversation_id"]
            cursor = db("SELECT COALESCE(MAX(seq),0) AS last FROM ff_conversation_events WHERE conversation_id=?",
                        (conversation_id,)).fetchone()
            db("INSERT INTO ff_conversation_events VALUES (?,?,?,?)",
               (conversation_id, cursor["last"] + 1, job_id, seq))

    def enqueue(self, owner, project_id, kind, item: JobInput, *, rate_limit=None):
        with self.connect(write=True) as db:
            project = self._project(db, owner, project_id)
            conversation_id = str(item.conversation_id) if item.conversation_id else None
            if conversation_id and self._conversation(db, owner, conversation_id)["project_id"] != project_id:
                raise Missing("Conversation does not belong to this project")
            # Exclude the new optional field when absent to preserve old idempotency digests.
            new_fields = {"conversation_id"} if not conversation_id else set()
            if not item.plan_id:
                new_fields.add("plan_id")
            if not item.runtime_key:
                new_fields.add("runtime_key")
            if not item.images:
                new_fields.add("images")
            body = item.model_dump_json(exclude=new_fields)
            request_digest = revision({"kind": kind, "body": body}) if item.request_id else ""
            if item.request_id:
                existing = db("""SELECT job_id,request_digest FROM ff_requests
                                 WHERE project_id=? AND request_id=?""",
                              (project_id, str(item.request_id))).fetchone()
                if existing:
                    if existing["request_digest"] != request_digest:
                        raise Conflict("This request ID already belongs to another submission.")
                    return self._job(db, owner, existing["job_id"])
            if rate_limit is not None:
                now = time.time()
                window = db("""SELECT COUNT(*) AS count, MIN(j.created) AS oldest FROM ff_jobs j
                               JOIN ff_projects p ON p.id=j.project_id WHERE p.owner=? AND j.created>?""",
                            (owner, now - 60)).fetchone()
                if window["count"] >= rate_limit:
                    raise RateLimited(max(1, int(window["oldest"] + 61 - now)))
            if item.expected_revision != project["revision"]:
                raise Conflict("Project changed. Review the current source before starting.")
            if db("SELECT id FROM ff_jobs WHERE project_id=? AND status IN ('queued','running','approval','paused')",
                  (project_id,)).fetchone():
                raise Conflict("This project already has an active job")
            job_id = str(uuid4())
            context = db("SELECT instructions FROM ff_project_context WHERE project_id=?", (project_id,)).fetchone()
            inputs = item.model_dump(mode="json", exclude={"source", "request_id"})
            inputs["instructions"] = context["instructions"] if context else ""
            files = project["files"] if item.source is None else item.source
            if item.plan_id:
                saved = self._job(db, owner, str(item.plan_id))
                if saved["project_id"] != project_id or saved["kind"] not in {"plan", "generate"} or kind != "generate":
                    raise Conflict("Choose a plan from this project for generation.")
                result = saved["result"] or {}
                if not all(result.get(k) for k in ("product", "architecture", "design")):
                    raise Conflict("Planning did not finish. Create a new plan.")
                inputs["saved_plan"] = {k: result[k] for k in ("product", "architecture", "design")}
                inputs["prompt"] = saved["prompt"]
            if item.runtime_key:
                preview = project.get("preview") or {}
                if (kind != "repair" or preview.get("key") != item.runtime_key
                        or preview.get("revision") != project["revision"] or files != project["files"]):
                    raise Conflict("Only the current verified preview can trigger runtime repair.")
                logs = db("""SELECT message FROM ff_runtime_logs WHERE project_id=? AND preview_key=?
                             AND level='error' ORDER BY created DESC LIMIT 6""", (project_id, item.runtime_key)).fetchall()
                if not logs:
                    raise Conflict("No runtime errors recorded for this preview.")
                inputs["runtime_errors"] = [r["message"] for r in logs]
            digest = project["revision"] if files == project["files"] else self._replace(db, project_id, files, "Studio edits")
            db("""INSERT INTO ff_jobs (id,project_id,kind,status,created,input,source,revision)
                  VALUES (?,?,?,?,?,?,?,?)""", (job_id, project_id, kind, "queued", time.time(),
                                                dump(inputs), dump(files), digest))
            if conversation_id:
                db("INSERT INTO ff_conversation_jobs VALUES (?,?)", (job_id, conversation_id))
            if item.request_id:
                db("INSERT INTO ff_requests VALUES (?,?,?,?)", (project_id, str(item.request_id), job_id, request_digest))
            self._event(db, job_id, "queued", status="queued")
            return self._job(db, owner, job_id)

    @staticmethod
    def _job(db, owner, job_id):
        row = db("""SELECT j.id,j.project_id,j.kind,j.status,j.created,j.revision,j.error,j.result,j.input
                    FROM ff_jobs j JOIN ff_projects p ON p.id=j.project_id WHERE j.id=? AND p.owner=?""",
                 (job_id, owner)).fetchone()
        if not row:
            raise Missing("Job does not exist")
        value = decode(row, "result", "input")
        inputs = value.pop("input")
        value["prompt"] = inputs["prompt"]
        if inputs.get("images"):
            value["attachments"] = [{key: image[key] for key in ("name", "media_type")} for image in inputs["images"]]
        return value

    def job(self, owner, job_id):
        with self.connect() as db:
            return self._job(db, owner, job_id)

    def jobs(self, owner, project_id, before=None, *, default_thread=False):
        with self.connect() as db:
            self._project(db, owner, project_id)
            return self._jobs(db, owner, project_id, before, default_thread=default_thread)

    def _jobs(self, db, owner, project_id, before, *, conversation_id=None, default_thread=False):
        sql = """SELECT j.id,j.created FROM ff_jobs j
                 LEFT JOIN ff_conversation_jobs c ON j.id=c.job_id WHERE j.project_id=?"""
        args = (project_id,)
        if conversation_id:
            sql += " AND c.conversation_id=?"
            args += (conversation_id,)
        elif default_thread:
            sql += " AND c.conversation_id IS NULL"
        if before:
            cursor = db(sql + " AND j.id=?", (*args, before)).fetchone()
            if not cursor:
                raise Missing("Conversation cursor does not exist")
            sql += " AND (j.created<? OR (j.created=? AND j.id<?))"
            args += (cursor["created"], cursor["created"], cursor["id"])
        rows = db(sql + " ORDER BY j.created DESC,j.id DESC LIMIT 30", args).fetchall()
        return [self._job(db, owner, row["id"]) for row in rows]

    def events(self, owner, job_id, after=0):
        with self.connect() as db:
            job = self._job(db, owner, job_id)
            events = db("SELECT event FROM ff_events WHERE job_id=? AND seq>? ORDER BY seq LIMIT 250",
                        (job_id, after)).fetchall()
            return job, [json.loads(row["event"]) for row in events]

    def compare_job_source(self, owner, job_id, *, review=False):
        with self.connect() as db:
            job = self._job(db, owner, job_id)
            row = db("SELECT source FROM ff_jobs WHERE id=?", (job_id,)).fetchone()
            draft = db("SELECT output FROM ff_steps WHERE job_id=? AND name='draft-base'", (job_id,)).fetchone()
            source = json.loads(draft["output"] if draft else row["source"])
            if review:
                candidate = db("SELECT output FROM ff_steps WHERE job_id=? AND name='review-candidate'",
                               (job_id,)).fetchone()
                if not candidate:
                    raise Missing("No candidate is available for this job")
                return source, json.loads(candidate["output"])
            result = job["result"] or {}
            if job["status"] != "completed" or not (result.get("validation") or {}).get("passed"):
                raise Missing("Verified output is unavailable")
            output = db("""SELECT files FROM ff_versions WHERE project_id=? AND revision=?
                           ORDER BY created DESC LIMIT 1""", (job["project_id"], result["revision"])).fetchone()
            if not output:
                raise Missing("Verified output is unavailable")
            return source, json.loads(output["files"])

    def action(self, owner, job_id, action):
        with self.connect(write=True) as db:
            job = self._job(db, owner, job_id)
            status = job["status"]
            if action == "pause":
                if status not in {"queued", "running"}:
                    raise Conflict("Only a queued or running workflow can be paused")
                db("UPDATE ff_jobs SET status='paused',lease=NULL,expires=NULL WHERE id=?", (job_id,))
                self._event(db, job_id, "paused", status="paused")
            elif action == "resume":
                if status != "paused":
                    raise Conflict("Only a paused workflow can be resumed")
                project = self._project(db, owner, job["project_id"])
                if project["revision"] != job["revision"]:
                    raise Conflict("Project source changed. Start a new job from the current revision.")
                db("UPDATE ff_jobs SET status='queued' WHERE id=?", (job_id,))
                self._event(db, job_id, "resume_requested", status="queued")
            elif action == "approve":
                if status != "approval":
                    raise Conflict("The job is not waiting for approval")
                project = self._project(db, owner, job["project_id"])
                if project["revision"] != job["revision"]:
                    raise Conflict("Project source changed. Cancel this candidate and start a new job.")
                db("UPDATE ff_jobs SET status='queued',approved=1 WHERE id=?", (job_id,))
                self._event(db, job_id, "approved", status="queued")
            elif action == "retry":
                if status not in {"failed", "cancelled"}:
                    raise Conflict("Only an interrupted or failed job can be retried.")
                project = self._project(db, owner, job["project_id"])
                if project["revision"] != job["revision"]:
                    raise Conflict("Project source changed. Start a new job.")
                if db("SELECT id FROM ff_jobs WHERE project_id=? AND status IN ('queued','running','approval','paused')",
                      (job["project_id"],)).fetchone():
                    raise Conflict("This project already has an active job")
                # Re-run verification from the reviewed candidate while retaining expensive completed agent work.
                db("""DELETE FROM ff_steps WHERE job_id=? AND
                      (name='review-candidate' OR name LIKE 'flutter-check.%' OR name LIKE 'repair.%'
                       OR name LIKE 'decision:repair.%' OR name LIKE 'tool:repair.%')""", (job_id,))
                db("UPDATE ff_jobs SET status='queued',error=NULL,result=NULL WHERE id=?", (job_id,))
                self._event(db, job_id, "retried", status="queued")
            elif status not in TERMINAL:
                if status != "approval":
                    self._preserve_generation(db, job_id)
                db("UPDATE ff_jobs SET status='cancelled',lease=NULL,expires=NULL WHERE id=?", (job_id,))
                self._event(db, job_id, "cancelled", status="cancelled")
            return self._job(db, owner, job_id)

    def claim(self, concurrency):
        now = time.time()
        with self.connect(write=True) as db:
            live = db("SELECT COUNT(*) AS count FROM ff_jobs WHERE status='running' AND expires>?",
                      (now,)).fetchone()["count"]
            if live >= concurrency:
                return None
            row = db("""SELECT * FROM ff_jobs WHERE status='queued' OR
                        (status='running' AND expires<=?) ORDER BY created,id LIMIT 1""", (now,)).fetchone()
            if not row:
                return None
            token = uuid4().hex
            db("UPDATE ff_jobs SET status='running',lease=?,expires=? WHERE id=?",
               (token, now + LEASE_SECONDS, row["id"]))
            self._event(db, row["id"], "resumed" if row["status"] == "running" else "running", status="running")
            return decode(row, "input", "source") | {"lease": token, "status": "running"}

    @staticmethod
    def _lease(db, job):
        row = db("SELECT * FROM ff_jobs WHERE id=? AND (status,lease)=('running',?) AND expires>?",
                 (job["id"], job["lease"], time.time())).fetchone()
        if not row:
            raise LeaseLost()
        return row

    def renew(self, job):
        with self.connect(write=True) as db:
            self._lease(db, job)
            db("UPDATE ff_jobs SET expires=? WHERE id=?", (time.time() + LEASE_SECONDS, job["id"]))

    def record(self, job, kind, **fields):
        with self.connect(write=True) as db:
            self._lease(db, job)
            self._event(db, job["id"], kind, **fields)

    def step(self, job, name):
        with self.connect() as db:
            self._lease(db, job)
            row = db("SELECT output FROM ff_steps WHERE job_id=? AND name=?", (job["id"], name)).fetchone()
            return json.loads(row["output"]) if row else None

    def checkpoint(self, job, name, output):
        with self.connect(write=True) as db:
            self._lease(db, job)
            db("INSERT INTO ff_steps VALUES (?,?,?)", (job["id"], name, dump(output)))
            self._event(db, job["id"], "task_completed", task=name)

    def commit_tool_edit(self, job, previous, candidate, name, checkpoint):
        """Persist workspace and replay token together, under the live job lease."""
        checked_source(candidate)
        with self.connect(write=True) as db:
            row = self._lease(db, job)
            saved = db("SELECT output FROM ff_steps WHERE job_id=? AND name='working-source'",
                       (job["id"],)).fetchone()
            if json.loads(saved["output"] if saved else row["source"]) != previous:
                raise ValueError("Working source changed. Reload the current revision before editing.")
            db("""INSERT INTO ff_steps VALUES (?, 'working-source', ?) ON CONFLICT(job_id,name)
                  DO UPDATE SET output=excluded.output""", (job["id"], dump(candidate)))
            db("INSERT INTO ff_steps VALUES (?,?,?)", (job["id"], name, dump(checkpoint)))

    def preview_evidence(self, job):
        with self.connect() as db:
            self._lease(db, job)
            project = db("SELECT preview FROM ff_projects WHERE id=?", (job["project_id"],)).fetchone()
            preview = json.loads(project["preview"] or "null")
            if not preview:
                return {"status": "unavailable", "logs": []}
            logs = db("""SELECT level,message FROM ff_runtime_logs WHERE project_id=? AND preview_key=?
                         ORDER BY created DESC LIMIT 20""", (job["project_id"], preview["key"])).fetchall()
            return {"key": preview["key"], "revision": preview["revision"], "logs": [dict(row) for row in reversed(logs)]}

    def save_working_source(self, job, files):
        with self.connect(write=True) as db:
            self._lease(db, job)
            db("""INSERT INTO ff_steps VALUES (?, 'working-source', ?) ON CONFLICT(job_id,name)
                  DO UPDATE SET output=excluded.output""", (job["id"], dump(files)))

    def recover_entry(self, job, files, missing):
        """Restore only when every remaining file matches the last verified snapshot."""
        with self.connect() as db:
            self._lease(db, job)
            row = db("SELECT preview FROM ff_projects WHERE id=?", (job["project_id"],)).fetchone()
            preview = json.loads(row["preview"] or "null") or {}
            if not preview.get("revision"):
                return {}
            version = db("SELECT files FROM ff_versions WHERE project_id=? AND revision=? LIMIT 1",
                         (job["project_id"], preview["revision"])).fetchone()
            if not version:
                return {}
            saved = json.loads(version["files"])
            if saved.keys() - files.keys() != missing or any(saved.get(k) != v for k, v in files.items()):
                return {}
            return {p: saved[p] for p in missing}

    def latest_working_source(self, job, *, exclude_self: bool = False):
        """Only expose unapplied files from the current thread."""
        with self.connect() as db:
            self._lease(db, job)
            thread = job["input"].get("conversation_id")
            scope = " AND c.conversation_id=?" if thread else " AND c.conversation_id IS NULL"
            skip_self = " AND j.id!=?" if exclude_self else ""
            args = (job["project_id"],) + ((thread,) if thread else ()) + ((job["id"],) if exclude_self else ())
            row = db("""SELECT s.output FROM ff_steps s JOIN ff_jobs j ON j.id=s.job_id
                        LEFT JOIN ff_conversation_jobs c ON c.job_id=j.id
                        WHERE j.project_id=? AND s.name='working-source'""" + scope + skip_self +
                     " ORDER BY j.created DESC LIMIT 1", args).fetchone()
            return json.loads(row["output"]) if row else None

    def working_source(self, owner, job_id):
        with self.connect() as db:
            job = self._job(db, owner, job_id)
            result = job["result"] or {}
            # Pin links to this job, even after a subsequent build or editor change.
            if job["status"] == "completed" and (result.get("validation") or {}).get("passed"):
                row = db("""SELECT files AS output FROM ff_versions WHERE project_id=? AND revision=?
                            ORDER BY created DESC LIMIT 1""", (job["project_id"], result["revision"])).fetchone()
            else:
                name = "review-candidate" if job["status"] == "approval" else "working-source"
                row = db("SELECT output FROM ff_steps WHERE job_id=? AND name=?", (job_id, name)).fetchone()
            return json.loads(row["output"]) if row else None

    def last_validation(self, job):
        """Only return diagnostics tied to the current source and thread."""
        thread = job["input"].get("conversation_id")
        scope = "c.conversation_id=?" if thread else "c.conversation_id IS NULL"
        args = (job["project_id"], job["created"]) + ((thread,) if thread else ())
        with self.connect() as db:
            self._lease(db, job)
            rows = db("""SELECT j.result FROM ff_jobs j LEFT JOIN ff_conversation_jobs c ON c.job_id=j.id
                         WHERE j.project_id=? AND j.created<=? AND j.status IN ('completed','failed')
                         AND j.result IS NOT NULL AND """ + scope + " ORDER BY j.created DESC LIMIT 12", args).fetchall()
        for row in rows:
            result = json.loads(row["result"]) or {}
            report = result.get("validation")
            if report and result.get("revision") == job["revision"]:
                return report
        return None

    def memory(self, job):
        with self.connect() as db:
            self._lease(db, job)
            thread = job["input"].get("conversation_id")
            query = """SELECT j.kind,j.status,j.input,j.result,j.error FROM ff_jobs j
                       LEFT JOIN ff_conversation_jobs c ON c.job_id=j.id
                       WHERE j.project_id=? AND j.status IN ('completed','failed','cancelled')
                       AND j.created <= (SELECT created FROM ff_jobs WHERE id=?) AND j.id<>?"""
            scope = " AND c.conversation_id=?" if thread else " AND c.conversation_id IS NULL"
            args = (job["project_id"], job["id"], job["id"]) + ((thread,) if thread else ())
            rows = db(query + scope + " ORDER BY j.created,j.id", args).fetchall()
        history = []
        for row in rows:
            result = json.loads(row["result"] or "null") or {}
            reply = result.get("reply") or (result.get("summary") if not row["error"] else None)
            # Earlier versions sometimes persisted invalid tool requests as completed answers.
            if reply and re.match(r'\s*\{\s*"calls"\s*:', reply):
                reply = "The previous assistant returned a tool request without a final answer."
            turn = {"kind": row["kind"], "status": row["status"],
                    "request": json.loads(row["input"])["prompt"], "reply": reply, "error": row["error"]}
            if result.get("product"):
                turn["product"] = result["product"]
            history.append(turn)
        return history

    def heartbeat(self, worker_id, capabilities):
        with self.connect(write=True) as db:
            db("""INSERT INTO ff_workers VALUES (?,?,?) ON CONFLICT(id)
                  DO UPDATE SET updated=excluded.updated,capabilities=excluded.capabilities""",
               (worker_id, time.time(), dump(capabilities)))
            db("DELETE FROM ff_workers WHERE updated<?", (time.time() - 86400,))

    def readiness(self):
        with self.connect() as db:
            workers = [decode(row, "capabilities") for row in db(
                "SELECT * FROM ff_workers WHERE updated>?", (time.time() - 45,)).fetchall()]
            queue = {row["status"]: row["n"] for row in db(
                "SELECT status,COUNT(*) AS n FROM ff_jobs GROUP BY status").fetchall()}
            return {"workers": workers, "jobs": queue}

    @staticmethod
    def _preview_keys(value):
        """Preview keys recorded inside a job result or validation step output."""
        try:
            data = json.loads(value) if value else None
        except (TypeError, ValueError):
            return set()
        if not isinstance(data, dict):
            return set()
        validation = data.get("validation")
        keys = set()
        for candidate in (data.get("preview"), validation.get("preview") if isinstance(validation, dict) else None):
            if isinstance(candidate, dict) and candidate.get("key"):
                keys.add(candidate["key"])
        return keys

    def prune(self, retention_days: int = 14):
        """Remove terminal job history older than the retention window.

        Projects, versions, conversations and project memory are kept. A terminal
        job that still backs a ff_memory entry is retained because that memory row
        references it as provenance. Runtime logs are removed with the preview key
        produced by the pruned jobs. All deletes share one write transaction.
        """
        if retention_days < 0:
            raise ValueError("retention_days must not be negative")
        cutoff = time.time() - retention_days * 86400
        scope = ("SELECT id FROM ff_jobs WHERE status IN (?,?,?) AND created<? "
                 "AND id NOT IN (SELECT job_id FROM ff_memory WHERE job_id IS NOT NULL)")
        args = (*sorted(TERMINAL), cutoff)
        counts = {}
        with self.connect(write=True) as db:
            jobs = {row["id"] for row in db(f"SELECT id FROM ff_jobs WHERE id IN ({scope})", args).fetchall()}
            if not jobs:
                return {"jobs": 0}
            previews = set()
            for row in db(f"SELECT output FROM ff_steps WHERE job_id IN ({scope})", args).fetchall():
                previews |= self._preview_keys(row["output"])
            for row in db(f"SELECT result FROM ff_jobs WHERE id IN ({scope})", args).fetchall():
                previews |= self._preview_keys(row["result"])
            for row in db("SELECT preview FROM ff_projects WHERE preview IS NOT NULL").fetchall():
                try:
                    current = json.loads(row["preview"])
                except (TypeError, ValueError):
                    continue
                if isinstance(current, dict) and current.get("job_id") in jobs and current.get("key"):
                    previews.add(current["key"])
            for key, table in (("conversation_events", "ff_conversation_events"),
                               ("conversation_jobs", "ff_conversation_jobs"),
                               ("events", "ff_events"), ("steps", "ff_steps"),
                               ("messages", "ff_messages"), ("requests", "ff_requests")):
                deleted = db(f"DELETE FROM {table} WHERE job_id IN ({scope})", args).rowcount
                if deleted:
                    counts[key] = deleted
            if previews:
                keys = sorted(previews)
                removed = 0
                for start in range(0, len(keys), 400):
                    batch = keys[start:start + 400]
                    marks = ",".join("?" for _ in batch)
                    removed += db(f"DELETE FROM ff_runtime_logs WHERE preview_key IN ({marks})",
                                  tuple(batch)).rowcount
                if removed:
                    counts["runtime_logs"] = removed
            counts["jobs"] = db(f"DELETE FROM ff_jobs WHERE id IN ({scope})", args).rowcount
        return counts

    def runtime_logs(self, owner, project_id, key, entries=None):
        with self.connect(write=entries is not None) as db:
            project = self._project(db, owner, project_id)
            if not project["preview"] or project["preview"]["key"] != key:
                raise Missing("Preview is not the project's current build")
            if entries is not None:
                count = db("SELECT COUNT(*) AS n FROM ff_runtime_logs WHERE project_id=? AND preview_key=?",
                           (project_id, key)).fetchone()["n"]
                for entry in entries[:max(0, 200 - count)]:
                    db("INSERT INTO ff_runtime_logs VALUES (?,?,?,?,?,?)",
                       (project_id, key, str(uuid4()), time.time(), entry.level, redact(entry.text)))
            return [dict(row) for row in db(
                "SELECT created,level,message FROM ff_runtime_logs WHERE project_id=? AND preview_key=? ORDER BY created LIMIT 200",
                (project_id, key)).fetchall()]

    def agent_memory(self, job):
        with self.connect() as db:
            self._lease(db, job)
            return self._memories(db, job["project_id"])

    @staticmethod
    def _memories(db, project_id, limit=40):
        return [dict(row) for row in db(
            "SELECT key,value,agent,job_id,updated FROM ff_memory WHERE project_id=? ORDER BY updated DESC LIMIT ?",
            (project_id, max(0, min(int(limit), 100)))).fetchall()]

    def memories(self, owner, project_id, limit=40):
        with self.connect() as db:
            self._project(db, owner, project_id)
            return self._memories(db, project_id, limit)

    @staticmethod
    def _write_memory(db, project_id, key, value, agent, job_id):
        exists = db("SELECT key FROM ff_memory WHERE project_id=? AND key=?", (project_id, key)).fetchone()
        count = db("SELECT COUNT(*) AS n FROM ff_memory WHERE project_id=?", (project_id,)).fetchone()["n"]
        if not exists and count >= 100:
            raise ValueError("Project memory is limited to 100 entries; update an existing key")
        updated = time.time()
        db("""INSERT INTO ff_memory (project_id,key,value,agent,job_id,updated) VALUES (?,?,?,?,?,?)
              ON CONFLICT(project_id,key) DO UPDATE SET value=excluded.value,agent=excluded.agent,
              job_id=excluded.job_id,updated=excluded.updated""",
           (project_id, key, value, agent, job_id, updated))
        return {"key": key, "value": value, "agent": agent, "job_id": job_id, "updated": updated}

    def set_memory(self, owner, project_id, key, value):
        """Create or replace a manual Studio note with no job provenance."""
        with self.connect(write=True) as db:
            self._project(db, owner, project_id)
            return self._write_memory(db, project_id, key, value, "studio", None)

    def delete_memory(self, owner, project_id, key):
        with self.connect(write=True) as db:
            self._project(db, owner, project_id)
            deleted = db("DELETE FROM ff_memory WHERE project_id=? AND key=?", (project_id, key)).rowcount
            if not deleted:
                raise Missing("Memory entry does not exist")
            return {"deleted": True, "key": key}

    def remember(self, job, agent, key, value):
        with self.connect(write=True) as db:
            self._lease(db, job)
            self._write_memory(db, job["project_id"], key, value, agent, job["id"])
            return {"key": key, "saved": True, "provenance": "agent assertion"}

    def send_message(self, job, operation_id, sender, recipient, content):
        with self.connect(write=True) as db:
            self._lease(db, job)
            db("INSERT INTO ff_messages VALUES (?,?,?,?,?,?) ON CONFLICT(job_id,operation_id) DO NOTHING",
               (job["id"], operation_id, sender, recipient, content, time.time()))
            return {"delivered": True, "recipient": recipient}

    def inbox(self, job, recipient):
        with self.connect() as db:
            self._lease(db, job)
            rows = db("SELECT sender,content,created FROM ff_messages WHERE job_id=? AND recipient=? "
                      "ORDER BY created DESC, operation_id DESC LIMIT 40", (job["id"], recipient)).fetchall()
            return [dict(row) for row in reversed(rows)]

    def reserve_model_call(self, job, maximum=200):
        with self.connect(write=True) as db:
            self._lease(db, job)
            row = db("SELECT output FROM ff_steps WHERE job_id=? AND name='model-budget'", (job["id"],)).fetchone()
            count = json.loads(row["output"])["calls"] if row else 0
            if count >= maximum:
                raise ValueError(f"Workflow model-call budget exhausted ({maximum}); start a smaller task")
            db("""INSERT INTO ff_steps VALUES (?, 'model-budget', ?) ON CONFLICT(job_id,name)
                  DO UPDATE SET output=excluded.output""", (job["id"], dump({"calls": count + 1})))

    @staticmethod
    def _preserve_generation(db, job_id):
        """Keep first-build work editable without publishing a preview or replacing user files."""
        row = db("""SELECT j.project_id,j.input,j.source,s.output FROM ff_jobs j
                    JOIN ff_projects p ON p.id=j.project_id AND p.revision=j.revision
                    JOIN ff_steps s ON s.job_id=j.id AND s.name='working-source'
                    WHERE j.id=? AND j.kind='generate' AND p.preview IS NULL AND p.files=?""",
                 (job_id, dump({}))).fetchone()
        if not row or json.loads(row["source"]) or json.loads(row["input"]).get("conversation_id"):
            return
        files = checked_source(json.loads(row["output"]))
        if not files:
            return
        digest = Store._replace(db, row["project_id"], files, "Generation draft")
        # Keep the original source for deterministic task replay. A successful retry
        # must compare against the draft now present in Code when importing.
        db("INSERT INTO ff_steps VALUES (?, 'draft-base', ?)", (job_id, row["output"]))
        db("UPDATE ff_jobs SET revision=? WHERE id=?", (digest, job_id))
        Store._event(db, job_id, "draft_saved", message=f"Saved {len(files)} draft files to Code.")

    def is_draft(self, owner, project_id, digest):
        with self.connect() as db:
            self._project(db, owner, project_id)
            row = db("""SELECT label FROM ff_versions WHERE project_id=? AND revision=?
                        ORDER BY created DESC LIMIT 1""", (project_id, digest)).fetchone()
            return bool(row and row["label"] == "Generation draft")

    def settle(self, job, status, *, result=None, error=None, files=None, preview=None):
        with self.connect(write=True) as db:
            self._lease(db, job)
            if files is not None or preview is not None:
                p = db("SELECT revision FROM ff_projects WHERE id=?", (job["project_id"],)).fetchone()
                if p["revision"] != job["revision"]:
                    status, error, result = "failed", "Source changed during this job. Start again from the latest revision.", None
                else:
                    if files is not None and revision(files) != p["revision"]:
                        self._replace(db, job["project_id"], files, job["kind"].capitalize())
                    if preview is not None:
                        db("UPDATE ff_projects SET preview=? WHERE id=?", (dump(preview | {"job_id": job["id"]}), job["project_id"]))
            if status == "failed":
                self._preserve_generation(db, job["id"])
            db("UPDATE ff_jobs SET status=?,result=?,error=?,lease=NULL,expires=NULL WHERE id=?",
               (status, dump(result) if result is not None else None, error, job["id"]))
            self._event(db, job["id"], status, status=status, message=error)

from __future__ import annotations

import asyncio
import difflib
import hmac
import io
import json
import re
import time
import zipfile
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID, uuid4

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse

from .agent_tools import project_skills, tool_catalog
from .config import Settings
from .eval_suite import evaluate_prompt_compiler
from .lessons import BUILTIN_LESSONS, LessonStore
from .preview_probe import Probe, inspect_preview
from .prompt_compiler import STRICT_CODE_CONTRACT, compile_build_prompt
from .visual_qa import format_qa_repair_context, run_responsive_qa
from .contracts import (
    ConversationInput,
    ConversationMessageInput,
    JobInput,
    JobKind,
    MemoryInput,
    ProjectContextInput,
    ProjectInput,
    RestoreInput,
    RuntimeLogs,
    SourceInput,
    TerminalInput,
)
from .project_plan import documents
from .skills import SKILLS, execute_skill
from .store import TERMINAL, Conflict, Missing, RateLimited, Store
from .terminal import TerminalSession, parse_command
from .workflow import AGENTS

BODY_LIMIT = 8 * 1024 * 1024


class LimitBody:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH"}:
            return await self.app(scope, receive, send)
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body.extend(message.get("body", b""))
            if len(body) > BODY_LIMIT:
                reply = JSONResponse({"detail": "Request exceeds the source upload limit."}, status_code=413)
                return await reply(scope, receive, send)
            if not message.get("more_body"):
                break

        async def replay():
            nonlocal body
            if body is None:
                return await receive()
            message = {"type": "http.request", "body": bytes(body), "more_body": False}
            body = None
            return message

        return await self.app(scope, replay, send)


def create_app(config: Settings | None = None, *, store: Store | None = None, transport=None):
    config = config or Settings.from_env()

    sessions = {}

    async def reap():
        while True:
            await asyncio.sleep(30)
            for key, session in list(sessions.items()):
                if not session.lock.locked() and time.monotonic() - session.last_used > 900:
                    sessions.pop(key, None)
                    await session.close()

    @asynccontextmanager
    async def lifespan(app):
        app.state.store = store or Store(config.data_dir, config.database_url)
        async with httpx.AsyncClient(transport=transport, timeout=8, follow_redirects=False) as client:
            app.state.auth_http = client
            cleaner = asyncio.create_task(reap())
            try:
                yield
            finally:
                cleaner.cancel()
                await asyncio.gather(cleaner, *(s.close() for s in sessions.values()), return_exceptions=True)
                sessions.clear()

    app = FastAPI(title="FlutterForge Engine", version="0.1.0", lifespan=lifespan)
    app.add_middleware(LimitBody)
    app.add_middleware(CORSMiddleware, allow_origins=list(config.studio_origins),
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])

    def storage(request: Request):
        return request.app.state.store

    async def owner(request: Request, authorization: Annotated[str | None, Header()] = None):
        if not authorization or not authorization.startswith("Bearer ") or len(authorization) > 12_000:
            raise HTTPException(401, "Sign in or enter the local engine access token.")
        token = authorization[7:]
        if config.local_token and hmac.compare_digest(token.encode(), config.local_token.encode()):
            return "local-studio"
        if not config.supabase_url:
            raise HTTPException(401, "The local engine token is invalid.")
        try:
            response = await request.app.state.auth_http.get(f"{config.supabase_url}/auth/v1/user", headers={
                "Authorization": f"Bearer {token}", "apikey": config.supabase_key,
            })
        except httpx.RequestError:
            raise HTTPException(503, "The identity service is unavailable.") from None
        if response.status_code >= 500 or response.status_code == 429:
            raise HTTPException(503, "The identity service is unavailable.")
        if not response.is_success:
            raise HTTPException(401, "The session is invalid or expired.")
        try:
            data = response.json()
            if data.get("is_anonymous"):
                raise ValueError()
            user_id = UUID(data["id"])
            request.state.supabase_bearer = token
            return f"supabase:{user_id}"
        except (ValueError, TypeError, KeyError, AttributeError):
            raise HTTPException(401, "The session has no verified account.") from None

    # Plain defaults keep these dependencies visible to FastAPI without evaluating local
    # annotation aliases when postponed annotations are enabled.
    database = Depends(storage)
    account = Depends(owner)

    @app.exception_handler(Missing)
    async def missing(_request, exc):
        return JSONResponse({"detail": str(exc)}, 404)

    @app.exception_handler(Conflict)
    async def conflict(_request, exc):
        return JSONResponse({"detail": str(exc)}, 409)

    @app.exception_handler(RateLimited)
    async def rate_limited(_request, exc):
        return JSONResponse({"detail": "Too many workflow submissions. Try again shortly."}, 429,
                            headers={"Retry-After": str(exc.retry_after)})

    @app.exception_handler(RequestValidationError)
    async def bad_request(_request, exc):
        fields = [{"location": error["loc"], "message": error["msg"]} for error in exc.errors()[:12]]
        return JSONResponse({"detail": "Invalid project or request data.", "fields": fields}, 422)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "model_configured": bool(config.providers),
                "web_search": "crawl4ai" if config.crawler_url else "none",
                "authentication": {"local": bool(config.local_token), "supabase": bool(config.supabase_url)}}

    @app.get("/api/readiness")
    def readiness(db: Store = database, user: str = account):
        state = db.readiness()
        workers = state["workers"]
        return {"workers": workers, "model_configured": bool(config.providers),
                "ready": bool(config.providers) and any(
                    worker["capabilities"].get("langgraph") and worker["capabilities"].get("flutter_image_ready")
                    for worker in workers),
                "scope": "Worker heartbeat and local Flutter image check. Use live acceptance to verify provider, build and preview."}

    def project_view(project):
        return {key: project[key] for key in ("id", "name", "revision")}

    @app.get("/api/projects")
    def list_projects(db: Store = database, user: str = account):
        return db.projects(user)

    @app.post("/api/projects", status_code=201)
    async def create_project(body: ProjectInput, request: Request, db: Store = database, user: str = account):
        if body.id and user.startswith("supabase:"):
            try:
                return project_view(await asyncio.to_thread(db.project, user, str(body.id)))
            except Missing:
                pass
            try:
                response = await request.app.state.auth_http.get(
                    f"{config.supabase_url}/rest/v1/projects",
                    headers={"Authorization": f"Bearer {request.state.supabase_bearer}", "apikey": config.supabase_key},
                    params={"id": f"eq.{body.id}", "user_id": f"eq.{user.removeprefix('supabase:')}",
                            "select": "id", "limit": "1"},
                )
                if not response.is_success:
                    raise HTTPException(503, "Studio could not verify the cloud project.")
                if response.json() != [{"id": str(body.id)}]:
                    raise Missing("Project does not exist")
            except (httpx.RequestError, ValueError):
                raise HTTPException(503, "Studio could not verify the cloud project.") from None
        return project_view(await asyncio.to_thread(db.create, user, body))

    @app.get("/api/projects/{project_id}")
    def read_project(project_id: UUID, db: Store = database, user: str = account):
        return project_view(db.project(user, str(project_id)))

    @app.get("/api/projects/{project_id}/files")
    def files(project_id: UUID, db: Store = database, user: str = account):
        project = db.project(user, str(project_id))
        preview = project["preview"] or {}
        return {"revision": project["revision"], "files": project["files"],
                "draft": db.is_draft(user, str(project_id), project["revision"]),
                "verified_job_id": preview.get("job_id") if preview.get("revision") == project["revision"] else None}

    @app.put("/api/projects/{project_id}/files")
    def replace(project_id: UUID, body: SourceInput, db: Store = database, user: str = account):
        return project_view(db.replace(user, str(project_id), body.expected_revision, body.files))

    @app.get("/api/projects/{project_id}/context")
    def get_context(project_id: UUID, db: Store = database, user: str = account):
        return db.project_context(user, str(project_id))

    @app.put("/api/projects/{project_id}/context")
    def put_context(project_id: UUID, body: ProjectContextInput, db: Store = database, user: str = account):
        return db.project_context(user, str(project_id), body.instructions)

    @app.get("/api/projects/{project_id}/memory")
    def project_memory(project_id: UUID, db: Store = database, user: str = account):
        return db.memories(user, str(project_id), limit=100)

    @app.post("/api/projects/{project_id}/memory")
    def save_memory(project_id: UUID, body: MemoryInput, db: Store = database, user: str = account):
        try:
            return db.set_memory(user, str(project_id), body.key, body.value)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    @app.delete("/api/projects/{project_id}/memory/{key}")
    def delete_memory(project_id: UUID, key: str, db: Store = database, user: str = account):
        return db.delete_memory(user, str(project_id), key)

    @app.get("/api/projects/{project_id}/skills")
    def project_skill_catalog(project_id: UUID, db: Store = database, user: str = account):
        project = db.project(user, str(project_id))
        try:
            return [item.model_dump() for item in project_skills(project["files"])]
        except ValueError:
            raise HTTPException(422, "Invalid flutterforge.skills.json manifest") from None

    @app.get("/api/tools")
    def tools(user: str = account):
        web = bool(config.crawler_url)
        return {role: tool_catalog(role, web=web) for role in (*AGENTS, "assistant")}

    @app.get("/api/projects/{project_id}/lessons")
    def project_lessons(project_id: UUID, db: Store = database, user: str = account):
        db.project(user, str(project_id))
        learned = (
            LessonStore(config.data_dir).list_lessons()
            if (config.data_dir / "lessons.db").is_file()
            else []
        )
        return [
            {"signature": l.signature, "fix": l.fix, "source": l.source, "hits": l.hits}
            for l in [*learned, *BUILTIN_LESSONS]
        ]

    @app.get("/api/evals/prompt-compiler")
    def prompt_compiler_eval(user: str = account):
        return evaluate_prompt_compiler()

    @app.post("/api/prompts/enhance")
    def enhance_prompt(body: dict, user: str = account):
        raw = str((body or {}).get("prompt") or "").strip()
        if not raw:
            raise HTTPException(422, "Enter a prompt to enhance.")
        if len(raw) > 12_000:
            raise HTTPException(422, "Prompt exceeds maximum length (12,000 characters).")
        auto = bool((body or {}).get("auto_enhance", True))
        result = compile_build_prompt(raw, auto_enhance=auto)
        return {
            "original": result.original,
            "compiled": result.compiled,
            "enhanced": result.enhanced,
            "archetype": result.archetype,
            "strict_contract": STRICT_CODE_CONTRACT,
        }

    async def open_terminal(body, db, user):
        key = (user, str(body.project_id))
        project = await asyncio.to_thread(db.project, *key)
        key = (*key, body.session_id)
        try:
            parse_command(body.command)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        if key not in sessions:
            if len(sessions) >= 16:
                raise HTTPException(429, "Terminal capacity reached. Close an idle session.")
            sessions[key] = TerminalSession(config.data_dir, config.flutter_image)
        session = sessions[key]
        session.last_used = time.monotonic()
        if session.lock.locked():
            raise Conflict("Another command is running in this project terminal.")
        return session, project["files"] if body.source is None else body.source

    @app.post("/api/terminal/{project_id}/{session_id}/close")
    async def close_terminal(project_id: UUID, session_id: UUID, user: str = account):
        key = (user, str(project_id), session_id)
        session = sessions.get(key)
        if session and session.lock.locked():
            raise Conflict("Stop the running command before closing this session.")
        if session:
            sessions.pop(key)
            await session.close()
        return {"closed": True}

    @app.post("/api/terminal/run")
    async def terminal(body: TerminalInput, db: Store = database, user: str = account):
        session, files = await open_terminal(body, db, user)
        try:
            return await session.run(files, body.command)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None

    @app.post("/api/terminal/stream")
    async def stream_terminal(body: TerminalInput, db: Store = database, user: str = account):
        session, files = await open_terminal(body, db, user)

        async def stream():
            queue = asyncio.Queue(maxsize=64)
            sent = False
            active = True

            async def emit(channel, text):
                nonlocal sent
                if active:
                    sent = True
                    await queue.put({"stream": channel, "text": text})

            async def execute():
                try:
                    result = await session.run(files, body.command, emit)
                    if not sent or body.command.startswith("service "):
                        await emit("stderr" if result["code"] else "stdout", result["output"])
                    await queue.put({k: result[k] for k in ("code", "timedOut", "duration_ms", "cwd") if k in result})
                except (ValueError, OSError) as exc:
                    await emit("stderr", str(exc) if isinstance(exc, ValueError) else "Terminal I/O failed")
                    await queue.put({"code": 1, "timedOut": False})

            task = asyncio.create_task(execute())
            try:
                while True:
                    try:
                        item = await asyncio.wait_for(queue.get(), 5)
                    except TimeoutError:
                        if task.done():
                            await task
                            break
                        yield ": keepalive\n\n"
                        continue
                    yield f"data: {json.dumps(item)}\n\n"
                    if "code" in item:
                        break
            finally:
                active = False
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    @app.get("/api/projects/{project_id}/versions")
    def versions(project_id: UUID, db: Store = database, user: str = account):
        return db.versions(user, str(project_id))

    @app.post("/api/projects/{project_id}/versions/{version_id}/restore")
    def restore(project_id: UUID, version_id: UUID, body: RestoreInput, db: Store = database, user: str = account):
        return project_view(db.restore(user, str(project_id), str(version_id), body.expected_revision))

    @app.get("/api/projects/{project_id}/preview")
    def preview(project_id: UUID, db: Store = database, user: str = account):
        project = db.project(user, str(project_id))
        built = project["preview"]
        if not built or not (config.data_dir / "previews" / built["key"] / "index.html").is_file():
            return {"status": "unavailable", "url": None}
        return {"status": "ready" if built["revision"] == project["revision"] else "previous",
                "url": f"{config.preview_origin}/preview/{built['key']}/", "revision": built["revision"]}

    inspection_slot = asyncio.Lock()

    @app.post("/api/projects/{project_id}/preview/{key}/inspect")
    async def inspect_build(project_id: UUID, key: str, body: Probe, db: Store = database, user: str = account):
        project = await asyncio.to_thread(db.project, user, str(project_id))
        built = project["preview"]
        if not built or built["key"] != key or built["revision"] != project["revision"]:
            raise HTTPException(409, "Refresh the current verified preview before inspecting it.")
        if inspection_slot.locked():
            raise HTTPException(429, "A browser inspection is running. Try again shortly.")
        async with inspection_slot:
            try:
                result = await inspect_preview(config.data_dir, key, body, inline=True)
            except (ValueError, TimeoutError, OSError) as exc:
                raise HTTPException(503, "Browser inspection unavailable. Check Docker and the local browser image.") from exc
        return JSONResponse(result, headers={"Cache-Control": "no-store"})

    @app.post("/api/projects/{project_id}/preview/{key}/qa")
    async def responsive_qa(project_id: UUID, key: str, db: Store = database, user: str = account):
        project = await asyncio.to_thread(db.project, user, str(project_id))
        built = project["preview"]
        if not built or built["key"] != key or built["revision"] != project["revision"]:
            raise HTTPException(409, "Refresh the current verified preview before running responsive QA.")
        if inspection_slot.locked():
            raise HTTPException(429, "A browser inspection is running. Try again shortly.")
        async with inspection_slot:
            try:
                report = await run_responsive_qa(config.data_dir, key)
            except (ValueError, TimeoutError, OSError) as exc:
                raise HTTPException(503, "Responsive QA unavailable. Check Docker and the local browser image.") from exc
        return JSONResponse(
            {
                "passed": report.passed,
                "summary": report.summary(),
                "defects": [
                    {"viewport": d.viewport, "width": d.width, "height": d.height, "kind": d.kind, "message": d.message}
                    for d in report.defects
                ],
                "viewports": {
                    label: {"width": cap["width"], "height": cap["height"], "image": cap.get("image")}
                    for label, cap in report.captures.items()
                },
                "repair_context": format_qa_repair_context(report),
            },
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/projects/{project_id}/preview/{key}/logs")
    def runtime_logs(project_id: UUID, key: str, db: Store = database, user: str = account):
        return db.runtime_logs(user, str(project_id), key)

    @app.post("/api/projects/{project_id}/preview/{key}/logs")
    def append_runtime_logs(project_id: UUID, key: str, body: RuntimeLogs, db: Store = database, user: str = account):
        return db.runtime_logs(user, str(project_id), key, body.entries)

    def source_zip(name, files):
        archive = io.BytesIO()
        instructions = (
            "FlutterForge source export\n==========================\n\n"
            "Use Flutter 3.47.5 or a compatible SDK. The Web platform entry files are included "
            "for Flutter source projects.\n\n"
            "Run flutter pub get, flutter analyze, flutter test and flutter build web from this directory. "
            "Configure API and database settings described by the application before connecting external services.\n"
        )
        with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as output:
            for path, content in sorted(execute_skill("devops", "flutter-web-source", files).items()):
                output.writestr(path, content)
            if "FLUTTERFORGE_EXPORT.txt" not in files:
                output.writestr("FLUTTERFORGE_EXPORT.txt", instructions)
        filename = re.sub(r"[^a-zA-Z0-9_-]+", "-", name).strip("-") or "flutter-project"
        return Response(archive.getvalue(), media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="{filename}.zip"',
                                 "Cache-Control": "no-store"})

    @app.post("/api/projects/{project_id}/export")
    def export(project_id: UUID, db: Store = database, user: str = account):
        project = db.project(user, str(project_id))
        return source_zip(project["name"], project["files"])

    @app.post("/api/jobs/{job_id}/export")
    def export_verified_job(job_id: UUID, db: Store = database, user: str = account):
        job = db.job(user, str(job_id))
        _, files = db.compare_job_source(user, str(job_id))
        project = db.project(user, job["project_id"])
        return source_zip(project["name"], files)

    @app.get("/api/projects/{project_id}/jobs")
    def jobs(project_id: UUID, before: UUID | None = None, default_thread: bool = False,
             db: Store = database, user: str = account):
        return db.jobs(user, str(project_id), str(before) if before else None, default_thread=default_thread)

    @app.get("/api/projects/{project_id}/conversations")
    def conversations(project_id: UUID, before: UUID | None = None, db: Store = database, user: str = account):
        return db.conversations(user, str(project_id), str(before) if before else None)

    @app.post("/api/conversations", status_code=201)
    def create_conversation(body: ConversationInput, db: Store = database, user: str = account):
        return db.create_conversation(user, str(body.project_id), body.title)

    @app.get("/api/conversations/{conversation_id}")
    def conversation(conversation_id: UUID, before: UUID | None = None, db: Store = database, user: str = account):
        return db.conversation(user, str(conversation_id), str(before) if before else None)

    @app.post("/api/conversations/{conversation_id}/messages", status_code=202)
    def send_message(conversation_id: UUID, body: ConversationMessageInput, db: Store = database, user: str = account):
        thread = db.conversation(user, str(conversation_id))
        if body.conversation_id and body.conversation_id != conversation_id:
            raise HTTPException(422, "The message must belong to the requested conversation.")
        job_input = JobInput.model_validate(body.model_dump(exclude={"kind"}) | {"conversation_id": conversation_id})
        return enqueue(UUID(thread["project_id"]), body.kind, job_input, db, user)

    @app.post("/api/projects/{project_id}/{kind}", status_code=202)
    def enqueue(project_id: UUID, kind: JobKind, body: JobInput, db: Store = database, user: str = account):
        if kind in {"chat", "plan", "generate", "modify"} and not body.prompt:
            raise HTTPException(422, "Describe what you want the agent to do.")
        if kind != "validate" and not config.providers:
            raise HTTPException(503, "Configure a model provider before running this task.")
        if body.images:
            if kind in {"validate", "repair"}:
                raise HTTPException(422, "Send image references with an Ask, Plan or Build request.")
            provider = config.providers.get(config.provider_key("assistant" if kind == "chat" else "design"))
            if not provider or not provider.vision:
                raise HTTPException(422, "The configured model for this request does not support image references.")
        return db.enqueue(user, str(project_id), kind, body, rate_limit=config.job_requests_per_minute)

    @app.get("/api/jobs/{job_id}")
    @app.get("/api/workflows/{job_id}")
    def job(job_id: UUID, db: Store = database, user: str = account):
        return db.job(user, str(job_id))

    @app.get("/api/jobs/{job_id}/output")
    def output(job_id: UUID, db: Store = database, user: str = account):
        source, files = db.compare_job_source(user, str(job_id))
        return {"base": source, "files": files}

    @app.get("/api/jobs/{job_id}/documents")
    def plan_documents(job_id: UUID, db: Store = database, user: str = account):
        job = db.job(user, str(job_id))
        result = job["result"] or {}
        with db.connect() as conn:
            row = conn("SELECT output FROM ff_steps WHERE job_id=? AND name='plan-documents'",
                       (str(job_id),)).fetchone()
        if row:
            return json.loads(row["output"])
        if all(result.get(k) for k in ("product", "architecture", "design")):
            return documents(result)
        raise Missing("No complete plan is available yet.")

    @app.get("/api/jobs/{job_id}/source")
    def job_source(job_id: UUID, db: Store = database, user: str = account):
        files = db.working_source(user, str(job_id))
        if files is None:
            job = db.job(user, str(job_id))
            if job["status"] in {"queued", "running"}:
                return {"files": db.project(user, job["project_id"])["files"]}
            raise Missing("No generated source is available for this job yet")
        return {"files": files}

    @app.post("/api/jobs/{job_id}/apply")
    async def apply_verified(job_id: UUID, request: Request, db: Store = database, user: str = account):
        if not user.startswith("supabase:"):
            raise HTTPException(403, "Use the local Studio editor to apply source in a browser project.")
        job_key = str(job_id)
        job = await asyncio.to_thread(db.job, user, job_key)
        base, files = await asyncio.to_thread(db.compare_job_source, user, job_key)
        try:
            response = await request.app.state.auth_http.post(
                f"{config.supabase_url}/rest/v1/rpc/ff_apply_verified_source",
                headers={"Authorization": f"Bearer {request.state.supabase_bearer}", "apikey": config.supabase_key},
                json={"target_project": job["project_id"], "expected_source": base, "verified_source": files},
            )
        except httpx.RequestError:
            raise HTTPException(503, "Studio cloud storage is unavailable.") from None
        if not response.is_success:
            try:
                code = response.json().get("code")
            except (ValueError, AttributeError):
                code = None
            if code == "PGRST202":
                raise HTTPException(503, "Cloud source import needs the Studio Supabase migration.")
            if code == "40001":
                raise HTTPException(409, "Studio source has changed. Review the verified ZIP before merging.")
            if response.status_code in {401, 403}:
                raise HTTPException(response.status_code, "The session cannot apply source to this project.")
            raise HTTPException(502, "Studio cloud storage rejected the verified source.")
        return {"project_id": job["project_id"], "revision": job["result"]["revision"]}

    @app.get("/api/jobs/{job_id}/review")
    def review(job_id: UUID, db: Store = database, user: str = account):
        source, candidate = db.compare_job_source(user, str(job_id), review=True)
        changes = []
        for path in sorted(source.keys() | candidate.keys()):
            if source.get(path) != candidate.get(path):
                changes.append({"path": path, "diff": "".join(difflib.unified_diff(
                    source.get(path, "").splitlines(keepends=True),
                    candidate.get(path, "").splitlines(keepends=True),
                    f"a/{path}" if path in source else "/dev/null",
                    f"b/{path}" if path in candidate else "/dev/null",
                ))})
        return changes

    @app.post("/api/workflows/{job_id}/pause")
    def pause(job_id: UUID, db: Store = database, user: str = account):
        return db.action(user, str(job_id), "pause")

    @app.post("/api/workflows/{job_id}/resume")
    def resume(job_id: UUID, db: Store = database, user: str = account):
        return db.action(user, str(job_id), "resume")

    @app.post("/api/workflows/{job_id}/cancel")
    @app.post("/api/jobs/{job_id}/cancel")
    def cancel(job_id: UUID, db: Store = database, user: str = account):
        return db.action(user, str(job_id), "cancel")

    @app.post("/api/jobs/{job_id}/steer")
    def steer(job_id: UUID, body: ProjectContextInput, db: Store = database, user: str = account):
        job = db.job(user, str(job_id))
        directive = body.instructions.strip()
        if not directive:
            raise HTTPException(422, "Steering instruction cannot be empty.")
        with db.connect() as conn:
            conn("INSERT INTO ff_messages (job_id, operation_id, sender, recipient, content, created) VALUES (?,?,?,?,?,?)",
                 (job["id"], f"steer:{uuid4().hex}", "user", "coordinator", directive, time.time()))
            db._event(conn, job["id"], "steering_received", agent="user", message=directive[:300])
        return {"ok": True, "job_id": job["id"], "message": directive}

    @app.post("/api/jobs/{job_id}/approve")
    def approve(job_id: UUID, db: Store = database, user: str = account):
        return db.action(user, str(job_id), "approve")

    @app.post("/api/jobs/{job_id}/retry")
    def retry(job_id: UUID, db: Store = database, user: str = account):
        return db.action(user, str(job_id), "retry")

    def event_response(request, after, read):
        async def stream():
            cursor = after
            for tick in range(90):
                if await request.is_disconnected():
                    return
                idle, batch = await asyncio.to_thread(read, cursor)
                for event in batch:
                    cursor = event["seq"]
                    yield f"id: {cursor}\ndata: {json.dumps(event)}\n\n"
                if len(batch) >= 250:
                    continue
                if idle:
                    return
                if tick % 35 == 0:
                    yield ": keepalive\n\n"
                await asyncio.sleep(0.35)

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    @app.get("/api/jobs/{job_id}/events")
    async def events(job_id: UUID, request: Request, after: Annotated[int, Query(ge=0)] = 0,
                     db: Store = database, user: str = account):
        key = str(job_id)
        await asyncio.to_thread(db.job, user, key)

        def read(cursor):
            state, batch = db.events(user, key, cursor)
            return state["status"] in TERMINAL | {"approval", "paused"}, batch

        return event_response(request, after, read)

    @app.get("/api/conversations/{conversation_id}/events")
    async def thread_events(conversation_id: UUID, request: Request, after: Annotated[int, Query(ge=0)] = 0,
                            db: Store = database, user: str = account):
        key = str(conversation_id)
        await asyncio.to_thread(db.conversation, user, key)
        return event_response(request, after, lambda cursor: db.conversation_events(user, key, cursor))

    def agent_data(role):
        agent = AGENTS[role]
        return {"id": role, "instructions": agent.instruction, "output": agent.output.model_json_schema(),
                "dependencies": agent.dependencies, "timeout_seconds": agent.timeout,
                "skills": [key for key, skill in SKILLS.items() if role in skill.roles]}

    @app.get("/api/agents")
    def agents(user: str = account):
        return [agent_data(role) for role in AGENTS]

    @app.get("/api/agents/{role}")
    def agent(role: str, user: str = account):
        if role not in AGENTS:
            raise Missing("Agent does not exist")
        return agent_data(role)

    @app.get("/api/skills")
    def skills(user: str = account):
        return [{"id": skill.id, "version": skill.version, "category": skill.category,
                 "description": skill.description, "roles": skill.roles, "inputs": skill.inputs,
                 "output": skill.output} for skill in SKILLS.values()]

    return app


app = create_app()

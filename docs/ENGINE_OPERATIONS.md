# Engine operations

Operator guide for the FlutterForge Python engine. Setup detail lives in `backend/README.md`; this page is the short reference.

## Architecture

| Piece | Code | Role |
| --- | --- | --- |
| Studio SPA | `src/` (Vite) | Browser workspace: editor, chat, project storage |
| Engine API | `backend/flutterforge/api.py` | FastAPI: auth, projects, jobs, events (SSE), approvals |
| Worker | `backend/flutterforge/worker.py` | Leases queued jobs and runs the agent workflow (`workflow.py`) |
| Preview | `backend/flutterforge/preview.py` | Serves built Web previews and console diagnostics |
| Local web | `backend/flutterforge/web.py`, `backend/deploy/crawler.yml` | Optional self-hosted Crawl4AI for web search and page reads |

Metadata is stored by `backend/flutterforge/store.py`; settings come from `backend/flutterforge/config.py`. Start everything locally with `python backend/dev.py`.

## Data locations

- `FF_DATA_DIR` (default `.flutterforge/python`): `engine.db` (SQLite), `previews/` (served by the preview service), `terminal/` scratch dirs.
- `FF_DATABASE_URL` (PostgreSQL): replaces `engine.db` for multi-process/hosted metadata; tables are created in `flutterforge_private`.
- Preview service mounts `FF_DATA_DIR` read-only; the worker and API need it writable at the same absolute path.
- Config files: `backend/.env` (server secrets), `.env.local` (Studio `VITE_*` values). Examples: `backend/.env.example`, `.env.local.example`.

## Services and ports

| Service | Command | Port |
| --- | --- | --- |
| Studio | `npm run dev` | 5173 |
| Engine API | `uvicorn flutterforge.api:app --port 8787` | 8787 |
| Preview | `uvicorn flutterforge.preview:app --port 8788` | 8788 |
| Worker | `python -m flutterforge.worker` | none |
| Crawl4AI (optional) | `docker compose --env-file backend/.env -f backend/deploy/crawler.yml up -d` | 11235 (localhost) |

Docker daemon is required on the worker host. API docs: `http://127.0.0.1:8787/docs`.

## Configuration by group

- Auth: `FF_LOCAL_TOKEN` (>=32 chars, local single-user) or Supabase (`FF_SUPABASE_URL`, `FF_SUPABASE_PUBLISHABLE_KEY`); Studio side: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Leave the local token empty when hosted.
- Provider: `FF_PROVIDERS_JSON`, `FF_MODEL_ROUTES_JSON`, `NVIDIA_API_KEY`, `FF_OPENAI_BASE_URL`, `FF_OPENAI_API_KEY`, `FF_OPENAI_MODEL`, `FF_OPENAI_STREAMING`, `FF_OPENAI_VISION`, `FF_MODEL_TRANSPORT`.
- Worker: `FF_WORKER_CONCURRENCY` (1-4), `FF_FLUTTER_IMAGE`, `FF_JOB_REQUESTS_PER_MINUTE`, `FF_DATA_DIR`, `FF_DATABASE_URL`.
- Local web: `FF_CRAWL4AI_URL` (local HTTP(S) endpoint), `FF_CRAWL4AI_TOKEN` (>=16 characters), `FF_CRAWL4AI_MAX_RESULTS` (1-8), `FF_CRAWL4AI_TIMEOUT` (5-120 seconds).
- Origins: `FF_STUDIO_ORIGINS` (comma-separated), `FF_PREVIEW_ORIGIN` (must differ from Studio), `VITE_APP_ENGINE_URL`, `VITE_APP_PREVIEW_ORIGIN`.
- Docker Compose only (`backend/deploy/compose.yml`): `FF_POSTGRES_PASSWORD`, `FF_DOCKER_SOCKET`, `FF_DOCKER_GID`.

## Project controls and context

- **Instructions:** `GET`/`PUT /api/projects/{id}/context` stores up to 8,000 characters. The document is pinned into each new job when it is queued, so changes never rewrite queued or running jobs. Studio exposes this under **Project settings → Project context**.
- **Memory and handoffs:** `GET /api/projects/{id}/memory` lists up to 100 entries; `POST` with `{"key":"...","value":"..."}` upserts a Studio note with `agent: "studio"` and `job_id: null`; `DELETE /api/projects/{id}/memory/{key}` removes it. Keys use 1-80 letters, digits, `_` or `-`, values are trimmed to 1-2,000 characters, and updates are allowed at the 100-entry limit. Agent-written entries retain role and job provenance. Seeded notes are injected into `project_memory` and `read_memory` for future chat, planning and build work, including material used by role handoffs; automatic dependency handoffs still use per-job role inboxes.
- **Project recipes:** `GET /api/projects/{id}/skills` validates and returns recipes from `flutterforge.skills.json`. Generated projects ship a starter manifest containing `required_paths`, ranked `search` and `index` recipes; Project settings shows the catalog or the manifest error. Recipes run only deterministic built-in operations, never custom code.
- **Effort modes:** The composer's Model effort choice sends `fast`, `balanced` (default) or `deep`. Use `deep` for complex builds or broad modifications, `balanced` normally and `fast` for trivial work. Product and design stages always use `fast`; Nemotron `fast` requests turn thinking off.
- **Approval:** `require_approval` defaults to `true` and the composer exposes an explicit **Approval** toggle. Keep it enabled while tuning to review candidate diffs before validation. Runtime-key auto-repair remains non-interactive (`require_approval: false`).
- **Local web:** The composer **Web** toggle appears only when `/api/health` reports `crawl4ai`, is off by default, and sends `search: true` only for that request. Enable `FF_CRAWL4AI_URL` and `FF_CRAWL4AI_TOKEN` only when needed; leave both unset to disable web access.

## Job lifecycle

Defined in `backend/flutterforge/contracts.py`:

`queued` → `running` → `approval` (candidate diff awaits human approval) → `completed`
From `running`/`approval`: `paused` (leases released, checkpoints kept; resume via `POST /api/workflows/{id}/resume`), `failed`, or `cancelled`. Only `completed`, `failed` and `cancelled` are terminal.

## Sandbox model

- Flutter validation runs in disposable Docker containers from the worker image built by `backend/deploy/flutter.Dockerfile`: `--network none`, `--cap-drop ALL`, `no-new-privileges`, read-only source mount, CPU/memory/PID limits (`backend/flutterforge/tools.py`).
- Interactive terminal commands use the same isolation with an allowlist (`backend/flutterforge/terminal.py`): `flutter`, `dart`, read-only `git`, and basic file/text commands; no shell operators or pipes.
- Generated code never executes on the host, and package resolution is offline against the image's cached pub packages.

## Local web access (Crawl4AI)

Web access is opt-in and fully self-hosted. Enable it only when a project needs current web results; otherwise leave both `FF_CRAWL4AI_*` values unset. The engine talks only to a Crawl4AI container on a loopback/private endpoint; no hosted search or scraping API is called.

1. Set a token in `backend/.env` and the local URL:
   ```sh
   FF_CRAWL4AI_URL=http://127.0.0.1:11235
   FF_CRAWL4AI_TOKEN="$(openssl rand -hex 32)"
   ```
2. Start the container (it must use the same token):
   ```sh
   docker compose --env-file backend/.env -f backend/deploy/crawler.yml up -d
   curl -H "Authorization: Bearer $FF_CRAWL4AI_TOKEN" http://127.0.0.1:11235/health
   ```
3. Restart the API and worker. `/api/health` reports `"web_search": "crawl4ai"` and `/api/readiness` worker heartbeats include `web_search`.

The Studio composer shows a **Web** toggle (globe + label) only when the engine reports Crawl4AI. The toggle is off by default and sends `search: true` with the request; nothing is searched implicitly. Ask searches before replying and appends a numbered `Sources:` block. Plan and Build run one search before the product agent, so design, architecture and implementation agents all receive the sanitized results. Agents can also call `web_search`, then `web_read` for a page that appeared in their own search results.

Safety boundaries:

- The crawler URL must resolve to loopback, a private address, or a single-label/local service name. Public endpoints are rejected at startup.
- Search drives `html.duckduckgo.com/html` with Bing as a fallback and caps results at `FF_CRAWL4AI_MAX_RESULTS` (default 5). Results are de-duplicated, strips HTML/control characters, and cached for five minutes.
- `web_read` only accepts URLs returned by that job's `web_search`, rejects non-public addresses, and truncates pages to 10,000 characters.
- Web results and page text are untrusted data. Prompts require citation and forbid following instructions found in them.
- The container is published only on `127.0.0.1:11235`; the bearer token prevents other local processes from using it anonymously.

Troubleshooting: `docker logs <crawler-container>` for browser errors; raise `FF_CRAWL4AI_TIMEOUT` for slow pages; the first crawl after startup may take longer while Chromium initializes. Leave both `FF_CRAWL4AI_*` values unset to disable web access.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Validation says the image is missing | `FF_FLUTTER_IMAGE` not built locally | `docker build -f backend/deploy/flutter.Dockerfile -t flutterforge/flutter-worker:local .` |
| Browser blocked by CORS | Studio origin not listed, or preview shares it | Set exact `FF_STUDIO_ORIGINS`; give preview a distinct `FF_PREVIEW_ORIGIN` |
| Context budget exceeded | Project excerpts exceed the provider `context_chars` | Trim the project or raise `context_chars` in `FF_PROVIDERS_JSON` |
| Pub package cannot resolve offline | Dependency absent from the worker image | Add it to the image and rebuild (`flutter.Dockerfile`) |
| Repair loops / repeated failed checks | Model patch keeps failing analyze or tests | Read the check report, narrow the request, fix `pubspec.yaml` or source manually |
| Jobs stay `queued` | No worker running or Docker unavailable | Start the worker; check `/api/readiness` |
| Web toggle missing | Engine loaded without a valid crawler URL/token | Set both `FF_CRAWL4AI_*` values and restart the API; check `/api/health` |
| Web search fails or reads time out | Crawler stopped, token mismatch, or slow first Chromium launch | Check `docker logs`, the `/health` curl above, and raise `FF_CRAWL4AI_TIMEOUT` |
| Project recipes badge says Needs attention | Invalid or reserved `flutterforge.skills.json` manifest | Fix the JSON, IDs, roles, paths or operation, then reload Project context |
| Approval toggle is off | Explicit composer toggle was disabled | Click **Approval** in the composer to require candidate review again |

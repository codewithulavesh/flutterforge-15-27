# FlutterForge Python engine

## Local setup

Use Python 3.11 or newer, Node.js 24 or newer, and a Docker daemon accessible to the worker. Run the commands from the repository root.

```sh
python3.12 -m venv backend/.venv
. backend/.venv/bin/activate
python -m pip install './backend[test]'
cp -n backend/.env.example backend/.env
cp -n .env.local.example .env.local
```

Set `FF_LOCAL_TOKEN` to a random value of at least 32 characters. For NVIDIA, set `NVIDIA_API_KEY` in `backend/.env` and restart the API and worker. This selects `nvidia/nemotron-3-ultra-550b-a55b` for streaming text chat and agent generation unless `FF_PROVIDERS_JSON` overrides it. The NVIDIA preset does not accept image attachments. For other providers, configure `FF_OPENAI_API_KEY` and `FF_OPENAI_MODEL` for an OpenAI-compatible provider. Set `FF_OPENAI_BASE_URL` when using a different provider. Model runs send relevant project excerpts to that provider. Keep credentials outside the source workspace.

In `.env.local`, set `VITE_APP_ENGINE_URL=http://127.0.0.1:8787` and `VITE_APP_PREVIEW_ORIGIN=http://127.0.0.1:8788`.

```sh
docker build -f backend/deploy/flutter.Dockerfile -t flutterforge/flutter-worker:local .
```

Load the same server configuration in each terminal.

```sh
. backend/.venv/bin/activate
set -a
. backend/.env
set +a
```

Start one process per terminal from the repository root.

| Process | Command |
| --- | --- |
| Engine API | `uvicorn flutterforge.api:app --host 127.0.0.1 --port 8787` |
| Worker | `python -m flutterforge.worker` |
| Preview | `uvicorn flutterforge.preview:app --host 127.0.0.1 --port 8788` |
| Studio | `npm run dev` |

Create a project, open **AI Chat**, enter your local access token, and review the draft brief. Select **Generate**, review the candidate diff, and approve validation. After the checks pass, open **Preview** and use **Apply verified changes** to update Studio's editor and version history.

Use **Project settings → Project context** to save project instructions, seed or manage memory notes, and inspect project recipes. The AI Chat composer selects **Model effort** and **Approval**; the **Web** toggle appears only when local Crawl4AI access is configured.

The worker isolates Flutter Web checks in short-lived Docker containers. The worker image includes Riverpod, go_router, Bloc, Provider, Supabase Flutter, Google Fonts and HTTP at the pinned versions in the Dockerfile. The worker image caches approved packages during its own build. Additional packages need to be cached in a new worker image before offline resolution can succeed. A generated Python application backend or database migration requires its own review and validation environment.

## Generation scheduling

A new build starts with the product brief. Architecture and design then run concurrently, and implementation waits for both. Modify skips the brief and design calls. Complete source context lets the architecture planner and new-build file batches request structured results directly. Partial context retains tool access when enabled.

| Stage | Model effort | Per-attempt timeout | Model output ceiling |
| --- | --- | --- | --- |
| Product | Fast | 75 seconds | 2,500 tokens |
| Design | Fast | 60 seconds | 3,200 tokens |
| Architecture | Selected in Studio | 180 seconds | Provider limit |
| Implementation | Selected in Studio | 600 seconds | Provider limit |

Provider limits can be lower. Each design task gets one attempt. A design deadline, invalid schema or output token limit produces a visible Material 3 fallback using the planned screens. Authentication failures and rejected requests still stop generation. A fallback may miss details in an image reference. Review the candidate before applying it. Schema corrections for other stages have one additional attempt. The job's saved usage entries include elapsed milliseconds, attempt count and effort. The workflow records stage events and file paths instead of model reasoning.

Restart all worker processes after deploying changes. A resumed job reuses successful checkpoints, so use a fresh Generate request when testing changes to an already completed stage.

## Hosted configuration

Build `backend/deploy/api.Dockerfile` for the Engine API and preview service. To run preview from that image use `uvicorn flutterforge.preview:app --host 0.0.0.0 --port 8788`. Run the Docker-capable worker separately, with access to the server's shared data path. Mount preview data read-only in the preview service. Use distinct HTTPS origins for Studio and preview and mirror their public origins in the server and Vite configuration.

Set `FF_SUPABASE_URL` and `FF_SUPABASE_PUBLISHABLE_KEY` for Studio authentication and set the matching public Vite Supabase values. Use a PostgreSQL connection URL in `FF_DATABASE_URL` for multi-process hosted metadata. The engine creates its tables in `flutterforge_private`. To import verified output into an existing cloud Studio project, qualify the additive migration under `backend/deploy/supabase/` against a disposable database before installing it. Keep the local access token empty in hosted deployments.

The API verifies Supabase bearer tokens with Supabase Auth. Project and job routes are owner-scoped. The preview URL is a capability URL and should be treated as private. Store API secrets and database credentials on the server. Configure worker disk quotas, artifact retention, API rate limits and billing controls before a public launch.

## Providers and API

`FF_PROVIDERS_JSON` is a JSON object keyed by profile name. A profile includes `base_url`, `api_key`, `model`, and optional transport, context, and pricing fields from `Provider`. Set `FF_MODEL_ROUTES_JSON` to a JSON object mapping agent roles to profile names. A model profile can use `max_tokens` or `max_completion_tokens` via `token_field`. Enable JSON response mode, the structured result tool, token streaming, and streamed usage according to provider support.

FastAPI exposes the endpoint schemas at `/docs` and `/openapi.json`. Job events use SSE with an `after` sequence cursor. The server checks source revisions when accepting work and when committing a verified result. Project-wide guidance can be saved through the project context endpoint and is pinned when a job is queued.

```sh
python -m pytest backend/tests -q
python backend/benchmarks/run_case.py --list
```

The e-commerce benchmark is `ecommerce`. Its runner requires the configured API, an engine token in `FF_BENCHMARK_TOKEN`, and an output path. Approve its candidates interactively. The evidence file records the job outcome, checks, elapsed time and provider usage. Functional and visual acceptance require review of the resulting app.

```sh
python backend/benchmarks/run_case.py --case ecommerce --follow-up --output ecommerce-evidence.json
```

Manually dispatch FlutterForge CI to build the Flutter worker image and run its isolated Flutter fixture.

## Complete-mandate implementation update

Read [current verification and limitations](../docs/COMPLETE_IMPLEMENTATION_STATUS.md) before treating this as a qualified deployment. Provider credentials belong exclusively in `backend/.env`; never use `VITE_*` variables for private API keys. Existing server OpenRouter and Supabase settings have been copied into the local ignored configuration. No credentials are committed.

After installing the backend and building the Flutter image, run all local services with:

```sh
. backend/.venv/bin/activate
python backend/dev.py
```

This launcher loads `backend/.env`, starts API, worker, preview and Vite, and shuts down the remaining processes if one exits. Local-token mode uses the token from `backend/.env`. With configured Supabase, Studio uses the signed-in account instead. The API checks `/auth/v1/user` before owner-scoped operations.

### Agent tools and project recipes

Agents can request exact file reads, ranked search, project memory, messages to other roles, inbox reads, project recipes, and—when local Crawl4AI is configured—web search and page reads. These are bounded JSON tool decisions against the real model provider. Up to six decisions per task and three tools per decision are permitted, with a durable 100-decision workflow budget (transport retries can produce additional HTTP requests). Completed decisions and tool results are checkpointed. Memory records are labelled agent assertions and contain the creating job and role. Tool permission checks cannot be overridden by model output. Source mutations still require a validated patch against assigned paths.

Project instructions are read and written with `GET`/`PUT /api/projects/{id}/context` (up to 8,000 characters). Instructions are snapshotted into the queued job input, so later edits do not change queued or running jobs. `GET /api/projects/{id}/memory` lists up to 100 entries. `POST /api/projects/{id}/memory` with `{"key":"...","value":"..."}` creates or replaces a manual Studio note (`agent: "studio"`, `job_id: null`); `DELETE /api/projects/{id}/memory/{key}` removes an entry. Keys allow 1-80 letters, digits, `_` or `-`; values are trimmed and capped at 2,000 characters, and the 100-entry quota still permits updating an existing key. Agent-written memory retains its role and job provenance. Both seeded notes and agent assertions appear in `project_memory` and `read_memory`; automatic dependency handoffs remain per-job role inboxes, and handoff notes can be seeded as project memory.

`GET /api/tools` returns tool schemas; `/api/projects/{id}/memory` exposes decisions; `/api/projects/{id}/skills` exposes validated project recipes. Generated projects include a starter `flutterforge.skills.json` with `required_paths`, ranked `search` and `index` recipes. Add or edit that source file to register or replace recipes; Project settings lists the catalog or the validation error. Recipes bind only the built-in `search`, `index` and `required_paths` operations; they cannot execute arbitrary host code. Example:

```json
[{"id":"check-entry","description":"Require app entry and tests","operation":"required_paths","roles":["qa","flutter"],"paths":["lib/main.dart","test/app_test.dart"]}]
```

### Effort, approval and local web controls

Studio sends `effort: "fast" | "balanced" | "deep"` (default `balanced`). Use `deep` for complex builds or broad modifications, `balanced` normally, and `fast` for trivial questions or small edits. Product and design stages always use `fast`, and Nemotron `fast` requests disable thinking (`chat_template_kwargs.enable_thinking: false`).

`require_approval` defaults to `true`; the composer's **Approval** toggle sends an explicit boolean. Keep it enabled while tuning and review candidate diffs before validation. Runtime-triggered auto-repair requests pass `runtime_key` and remain non-interactive (`require_approval: false`).

### Local web access

Local web access is optional and uses only a self-hosted [Crawl4AI](https://github.com/unclecode/crawl4ai) container. Configure it only when needed; set `FF_CRAWL4AI_URL=http://127.0.0.1:11235` and `FF_CRAWL4AI_TOKEN` (at least 16 characters) in `backend/.env`, then run `docker compose --env-file backend/.env -f backend/deploy/crawler.yml up -d` and restart the API and worker. The Studio composer hides its **Web** toggle unless `/api/health` reports `"web_search": "crawl4ai"`.

Requests search only when `search: true` is sent (the Studio **Web** toggle), never implicitly. Ask appends a numbered `Sources:` block; Plan and Build run one search before planning so every downstream agent sees the results. Agents can read a page only after seeing its URL in their own search results. Search results and pages are untrusted, sanitized, capped and never executed. The crawler endpoint must be loopback, private, or a local service name; public crawler URLs are rejected. See `docs/ENGINE_OPERATIONS.md` for operations and troubleshooting.

Authenticated `/api/readiness` reports recent workers, the configured model and whether a worker can inspect its local Docker Flutter image. Run acceptance to verify actual execution and provider connectivity. Preview console diagnostics are stored through owner-scoped preview log endpoints. The preview UI can submit an error-focused modification while preserving unrelated source.

### Live acceptance

This command creates dedicated test projects, invokes the configured provider, requires every Flutter gate, fetches preview assets, sends a follow-up, checks changed paths, downloads the ZIP, re-imports it and rebuilds it. It never uses fake providers or validators. It does not replace browser interaction or visual acceptance testing.

```sh
set -a
. backend/.env
set +a
python backend/benchmarks/acceptance.py --case ecommerce --output .flutterforge/acceptance/ecommerce.json
```

For hosted authentication set `FF_BENCHMARK_TOKEN` to a short-lived Supabase access token. Point `--api` and `--preview-origin` to the configured origins. Exit code 1 means acceptance did not pass; the JSON records the failed step and completed jobs.

### Docker Compose and production

The Compose worker controls a dedicated Docker daemon. Its socket is never mounted into the API or preview container. Do not share this daemon with unrelated production workloads.

1. Set `FF_DATA_DIR` in `backend/.env` to an absolute host path. Prepare that directory for UID 10001. The worker and host daemon must see the same path, because build containers bind-mount job directories.
2. Set `FF_POSTGRES_PASSWORD` to a random hexadecimal value and `FF_DOCKER_GID` to the group owning the daemon socket. Set `FF_DOCKER_SOCKET` if it differs from `/var/run/docker.sock`. Set `FF_CRAWL4AI_TOKEN` to enable the bundled local crawler, or leave it unset along with `FF_CRAWL4AI_URL` to disable web access; the Compose worker reaches the crawler at `http://crawler:11235`. For a remote Docker host, use shared storage at identical paths; the provided Compose file assumes one host.
3. Build the Flutter worker image, then start the services:

```sh
docker build -f backend/deploy/flutter.Dockerfile -t flutterforge/flutter-worker:local .
docker compose --env-file backend/.env -f backend/deploy/compose.yml up --build -d
```

4. For production, configure Supabase Auth and leave `FF_LOCAL_TOKEN` empty. Use HTTPS `FF_STUDIO_ORIGINS` and `FF_PREVIEW_ORIGIN` on distinct domains. Set `VITE_APP_ENGINE_URL=https://api.example.com` and `VITE_APP_PREVIEW_ORIGIN=https://preview.example.com` before `npm run build`. Serve `dist/` on the Studio domain. Adapt `backend/deploy/Caddyfile`; API and preview ports are loopback-bound.
5. Qualify the additive source-import migration in `backend/deploy/supabase/` against a disposable copy of the existing Studio schema, then apply it to the intended database. The Compose PostgreSQL stores engine metadata; it does not replace the existing Studio Supabase tables.
6. Run the real acceptance command and browser interaction checks before release. Run `FF_TEST_POSTGRES_URL=... python -m pytest backend/tests/test_postgres.py` only against a disposable database whose name ends in `_test`. Manually dispatch CI for isolated Flutter tests.
7. Back up both PostgreSQL (`pg_dump`) and `FF_DATA_DIR/previews`; preserve prior frontend and container image versions for rollback. Keep database schema changes additive. Configure TLS, operator monitoring, storage retention and admission/rate controls for the deployment's expected load. This repository has not been load-qualified or production-deployed in this environment.

The Flutter image resolves its approved dependency graph at build time. Generated applications requiring other dependencies need a rebuilt image containing them. Production validation does not install arbitrary online packages or run generated code on the host.

### Conversations, screenshots and workflow controls

Project chat retains the previous project's messages. Create a named thread with `POST /api/conversations` and submit its messages through `POST /api/conversations/{id}/messages`. Reconnect to `GET /api/conversations/{id}/events?after=N` with the last sequence received. Each event includes the job ID and its per-job sequence. The existing job event endpoint also supports replay.

Pause and resume through `POST /api/workflows/{id}/pause` and `/resume`. A pause releases the worker lease and retains completed checkpoints. The current model call or build can restart when resumed. A workflow holds the project generation slot while paused, and it must still match the current source revision to resume.

Set `FF_OPENAI_VISION=true` for a compatible default provider or set `vision: true` in the applicable provider profile. Assistant chat and design planning can receive two PNG, JPEG, or WebP references of up to 1 MB each. Image bytes remain in the private job record and are transmitted to the configured model for the requested feature. The API returns attachment names and media types. This migration phase uses HTTPS OpenAI-compatible providers. Local provider configuration from the earlier phase has been removed.

Full generation includes separate source-based security and performance reviews. Smaller edits run a reviewer when the affected paths or request call for it. Reviews report the revision inspected, findings, and limitations. Design plans calculate contrast ratios for explicit token pairs. Use Flutter analysis, tests and browser interaction to validate the resulting application.

Cloud projects are verified against the authenticated Supabase account before adoption into the Python engine. The verified apply endpoint, `POST /api/jobs/{id}/apply`, submits snapshots from the verified job to the additive Studio RPC using the signed-in account. The database rejects conflicting source. Local browser projects keep their existing local import flow.

`FF_JOB_REQUESTS_PER_MINUTE` controls admission per account. Duplicate submissions with an existing request ID return their original result. Existing projects and chats require no cleanup. The engine adds conversation and event tables during initialization.

## Repeatable browser benchmark

Run the local Studio stack, install the repository's Node dependencies, and make Google Chrome available. Set `FF_BENCHMARK_TOKEN` in the shell to the engine's local access token. This benchmark creates a new project, calls the configured provider and runs Docker. The optional `--auto-validate` flag opts this new project into unattended checks. Omit it for interactive review.

```sh
backend/.venv/bin/python backend/benchmarks/run_case.py --case sprout --effort fast --auto-validate --browser --output .tmp/benchmarks/sprout.json
```

The runner checks the preview revision against the completed job, exports the source ZIP and starts a fresh Chrome context for each viewport. The desktop and mobile checks use Flutter semantics and coordinate clicks to verify the counter, log and undo. They retain screenshots, accessible text and browser errors in the adjacent `.screens` folder. Nonblank frames alone cannot pass. This case exercises local in-memory state. It does not measure authentication, storage or multi-user workflows. Keep evidence private because it may contain local preview capabilities.

A request for an empty project can specify "No external packages. Only pubspec.yaml, lib/main.dart and test/widget_test.dart." The engine resolves that explicit file list locally, seeds an SDK-only manifest and schedules app code before tests. Additional Dart libraries and widget test paths are supported. Other requests use the model planner. Changed Dart files are formatted with the pinned worker SDK before review. Failed formatting falls through to the ordinary validation gates, which still require a clean format check.

Set `FF_NVIDIA_MODEL` to select a model available to your NVIDIA account. Set `FF_NVIDIA_STREAM_USAGE=true` for endpoints that support streamed token accounting. Match `FF_NVIDIA_CONTEXT_TOKENS` to the model's context window. The retrieval budget estimates token density from recent calls and reserves space for output. This estimate does not replace provider enforcement. Character limits still apply. Per-task usage includes successful corrections and reported rejected attempts. Missing prices remain unknown. Stage times overlap and should not be summed as wall time.

## Local default skills

From the repository root, run `backend/.venv/bin/python backend/install_skills.py` once per checkout and restart the API and workers. Open **Dashboard → Agents** to check the versions and role assignments. The installer uses Git to obtain the pinned revisions declared in `flutterforge/local_skills.py`. It reads selected files with `git show` and writes compact indexes into the ignored `.flutterforge/skills/` directory. Re-running the installer preserves existing checkouts. A deployment needs the three generated JSON indexes at that same relative location. To disable local defaults, set `FF_LOCAL_SKILLS=false` on both the API and workers and restart.

| Local source | What FlutterForge uses |
| --- | --- |
| [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Product keywords, paired palette entries, Flutter guidelines and accessibility checks |
| [Flutter Autonomous Template](https://github.com/K9i-0/flutter_autonomous_template) | Requirements, feature directory examples, UI and theme checklists, review categories |
| [Superpowers](https://github.com/obra/superpowers) | Selected guidance from brainstorming, writing plans, test-driven development, systematic debugging and verification before completion |

For each fresh task, the worker includes relevant guidance in the provider context when space permits. The model can also call the read-only `run_skill` tool by registered ID if tools are available. Project recipes cannot shadow the IDs. The catalog is available through authenticated `GET /api/skills`. Job task events show selected IDs and model usage entries record IDs retained during context fitting. Existing completed checkpoints are reused.

Lookup is local. The configured AI provider still receives selected guidance with ordinary generation requests. No upstream hooks, scripts, agents, MCP servers, template dependencies or device automation are installed. FlutterForge continues to own approval, file permissions, tool execution and validation. The template layout is optional guidance and the engine keeps its existing test ordering. A successful test-first development cycle is not implied by a skill name.

### Studio integration check

From the repository root, install the frontend and backend dependencies, configure `backend/.env` and start Docker with the Flutter worker image available. The following check starts an isolated API, worker and preview server on loopback. It runs Studio’s React components in jsdom and uses the configured model provider, which may incur charges.

```sh
backend/.venv/bin/python backend/benchmarks/studio_live.py
```

The test submits a counter app prompt, remounts Studio during the job and checks for a single job, a passing validation report, matching Code and API files, reusable Markdown, a reachable preview bootstrap and a downloadable export. It does not execute the Flutter preview in a browser. Temporary project data is removed when the test exits.

To exercise the same services without model inference, supply an exported SDK-only counter project with `pubspec.yaml`, `lib/main.dart`, `test/widget_test.dart`, `CLAUDE.md` and `WATERMARK.md`. The test imports those five files, submits “run this” and checks that the generated lockfile reaches Studio.

```sh
backend/.venv/bin/python backend/benchmarks/studio_live.py --fixture outputs/plan-recovery/Count.zip
```

## Generation and repair harness

Studio records the selected route on each job. A new single-screen app with an explicit SDK-only constraint can use a fixed manifest and separate implementation and widget-test tasks. Service requests, existing files, images and saved plans keep the general workflow. User approval still applies before validation.

Specialists inspect source and propose patches. The coordinator checks the assigned paths and runs the Dart parser in the Flutter worker before accepting changed Dart source. Direct assistant edits commit the workspace and tool checkpoint in one transaction. Use the revision returned by a read with `apply_patch`. A stale patch requires a fresh read. `restore_checkpoint` restores a file from the start of the current job.

Repeated validation failures trigger dependency inspection and then a component repair. The retry budget is bounded. Tool observations are condensed for model input while Studio retains the conversation. The repair strategy history is local to the run.

The optional `inspect_preview` tool runs Chromium against a verified web build in an offline container. It supports labeled buttons, text fields, visible text assertions, accessibility snapshots, screenshots and runtime error collection. The worker expects a local `unclecode/crawl4ai:latest` image or a compatible `FF_BROWSER_IMAGE` with Python Playwright and Chromium. It never pulls an image during inspection. Captures are stored under the worker data directory.

Run the harness tests from the repository root. Set the optional preview path to a built counter with Add one and Reset buttons for phone and desktop checks. Omit either variable to skip the corresponding integration test.

```sh
FF_TEST_DOCKER_IMAGE=flutterforge/flutter-worker:local \
FF_TEST_TALLY_PREVIEW="/absolute/path/to/data/previews/<preview-id>" \
backend/.venv/bin/python -m pytest -q backend/tests/test_harness_integration.py
```

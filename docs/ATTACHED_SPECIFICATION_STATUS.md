# FlutterForge attached specification status

The attached mandate calls for a Python engineering backend and a successful end-to-end e-commerce generation run. The configured provider failed at the first model request, so the end-to-end release gate remains open.

| Specification area | Implemented in the active product | Still open |
| --- | --- | --- |
| §2, §18–20 Python and APIs | FastAPI provides jobs, conversations, event replay, workflow actions, generation, preview, export and verified cloud import. The React generation helper now routes to Python. | Historical TypeScript-era client surfaces still reference compatibility routes without Python replacements. PostgreSQL and Supabase require live qualification. |
| §3–5 Product and design | Product requirements and design precede architecture. Design supports explicit compositions, responsive grids, motion, dark palettes, contrast checks and provider-backed image references. | Screenshot capture and comparison, interactive visual quality evaluation, and measured design benchmarks. |
| §6–7 Agents and skills | Twelve specialists, typed handoffs, scoped source writes, agent tools, persistent decisions, independent source reviews, pause and resume, source inventory and contrast skills. | Production LangGraph run and broad reusable skill catalog qualification. |
| §8–9 Generated apps | Flutter, Python and SQL roles, dependency-scoped file generation, and isolated Flutter and service check paths. The Docker recipe now includes the benchmarks' Riverpod and routing dependencies. | Real generated app validation, integration credentials, service provisioning and live database policies. |
| §10–11 Project intelligence and editing | Project memory, indexed widgets/routes/imports/tables/design tokens, exact edits and versioned source. | Semantic retrieval and complete dependency graph coverage across languages. |
| §12–13, §21 Studio and realtime | Named history, Markdown, screenshot attachment, pause/resume, cancel/retry, persistent event cursors, source reviews, and cloud apply. The existing React editor remains in place. | Legacy add-on panels still need migration or removal after parity testing. |
| §14–17 Preview, QA and reliability | Trusted Flutter build assets served by Python, scoped isolated worker, revision-fenced patching and preview, per-account admission rate and verified origin/owner checks. | Live generated preview and interaction tests, exact widget selection, production observability and load qualification. |
| §22–26 Acceptance | Twenty scenario briefs and an e-commerce CLI path that verifies asset serving, follow-up edits, persistent history, ZIP integrity and rebuild. | The live e-commerce generation and edit, browser behavior, screenshots, and measured quality across the suite. |

The Python changes are in `backend/flutterforge/{api,store,contracts,config,models,workflow,worker,agent_tools,skills}.py`. Studio changes are in `src/features/workspace/PythonEngineWorkspace.tsx` and its styles, `src/agent/pythonEngineClient.ts`, and the generation adapter in `src/agent/engineClient.ts`. Deployment and qualification changes are in `backend/deploy/`, `backend/.env.example`, and `backend/benchmarks/`.

The existing SQLite and PostgreSQL store creates additive conversation tables. Historical messages remain available in Project chat. Named conversations have independent histories and event cursors. Each project serializes source-changing workflows, including a paused workflow awaiting resume. Cloud imports send the selected job's verified snapshots to Supabase using the authenticated account, and the database applies a source conflict check.

| Verification | Observed result |
| --- | --- |
| Python unit and HTTP integration | 34 passed, four skipped across 38 discovered tests. The skipped paths require LangGraph, OpenAI SDK, Docker, and PostgreSQL. |
| Frontend | TypeScript passed. Vitest passed all 266 tests across 46 files. Vite built the production bundle. |
| Python preview serving a compiled Flutter artifact | Passed for the trusted fixture. Python served its HTML and byte-exact compiled Dart JavaScript. |
| Real e-commerce provider attempt | Failed during the product request. The configured OpenRouter hostname also failed DNS resolution. No generated source or quality scores were recorded. |
| Public API e-commerce acceptance | Local API connection denied by the execution environment. |
| Docker Flutter worker | The Colima daemon socket denied access. |
| Full launcher | Stopped because LangGraph and the OpenAI SDK are missing in this environment. |

Evidence is in `docs/evidence/2026-12-13-attached-specification/`. See the [endpoint inventory](evidence/2026-12-13-attached-specification/api-endpoints.md), [Python tests](evidence/2026-12-13-attached-specification/python-tests.log), [frontend checks](evidence/2026-12-13-attached-specification/frontend-check.log), [provider probe](evidence/2026-12-13-attached-specification/live-provider-probe.json), and [fixture preview](evidence/2026-12-13-attached-specification/trusted-preview.json). See [backend setup](../backend/README.md) for provider configuration, local startup, Docker Compose, and the e-commerce acceptance command.

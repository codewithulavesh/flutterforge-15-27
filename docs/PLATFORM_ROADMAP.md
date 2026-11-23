# FlutterForge platform inventory and delivery roadmap

The 20 November 2026 platform brief is the acceptance contract. FlutterForge has a working implementation base, but full production parity is not established. This inventory distinguishes source implementation from verified delivery. Historical validation in AUTONOMOUS_ENGINE_AUDIT.md is not evidence that current external services are configured or available.

## Architecture and first increment

The active workspace uses React, TypeScript, Zustand, Monaco and existing Radix primitives. WorkspacePage composes existing project views. AIBuilderPanel invokes the project store and engineer API. The server routes authenticated requests through platform/api.ts to a tenant/project-scoped EngineerRuntime. LangGraph owns durable reasoning, tools, approvals and verification; LangChain supplies the provider adapter. SQLite persists execution and settings; checkpoint adapters also support PostgreSQL. Separate workflow and deterministic check infrastructure remains available.

The first increment enforces the requested single autonomous engineer. Optional planner/reviewer model calls have been removed from graph routing and advisory reports no longer enter the reasoning context. Explicit user-requested Plan mode remains a bounded, tool-free operation using the configured provider, not a delegated autonomous agent. Build mode retains the existing approval and verification loop.

Compatibility behavior:

- Existing stored skill selections and revision numbers are preserved. Old specialist selections read as empty and are persisted empty on the next successful settings update.
- Attempts to save or explicitly start with nonempty specialist selections return a validation error directing the caller to Plan mode or the single engineer.
- Legacy planner/reviewer checkpoint node names remain as no-op transitions to the primary loop. New execution always routes directly to reasoning.
- Legacy report fields remain readable for historical evidence. They cannot trigger new model calls or feed instructions into the current reasoning loop.
- Generator settings expose Product, Skills and Connectors. The Agents selector is removed. Project skills retain optimistic concurrency, loading, retry, error and saved states.
- The deprecated runtime specialistModel injection remains an alias only for explicit plan requests; new callers use planModel.

## Feature inventory

“Implemented” below means a source path exists; external acceptance is separately qualified. “Partial” means the brief requires additional integration or controls. “Missing” means no integrated implementation was found in the inspected active workspace/runtime paths, not a proof that no historical code exists anywhere in the repository.

| Capability | Assessment | Evidence and remaining requirement |
| --- | --- | --- |
| Single autonomous reasoning engine | Implemented in this increment | engine/graph.ts and runtime.ts; legacy preferences cannot activate another reasoning model. Deterministic checks are not autonomous agents. |
| Prompt generation, follow-up edits, streaming | Implemented, live acceptance pending | AIBuilderPanel, project.store, engine runtime/events/tools. Verify against configured provider and actual Flutter output. |
| Durable approval, pause, cancellation, recovery | Implemented with automated coverage | autonomousEngineer and projectPlan tests exercise approvals, restart and milestone state. Hosted PostgreSQL recovery still needs infrastructure testing. |
| Plan and Build modes | Implemented with automated coverage | engine/plan.ts, productSpec.ts, ProductPlan. Persisted specification revisions and milestones share project identity. |
| Enforced read-only Chat mode | Missing in active composer | Active composer exposes Plan/Build. A conversational prompt to the write-capable graph is not an enforced read-only mode. |
| Search, project context, memory | Partial | Filesystem and memory tools, engine/memory.ts, studio/knowledge. Cross-project references and permission-filtered retrieval need integrated acceptance. |
| Prompt queue and provider switching | Partial | Instruction queue and provider configuration exist; durable queued prompt UX and per-run provider switching are not established. |
| Workspace, editor, files, terminal, shortcuts | Implemented | WorkspacePage, WorkspaceToolbar, CodeEditor, FileExplorer, TerminalPanel, CommandPalette. Browser visual validation remains outstanding. |
| Live Flutter preview | Implemented, infrastructure-dependent | EngineerPreviewPanel, engine/preview.ts, verification and sandbox. Device sizing, orientation and fullscreen exist; hot reload and runtime overlays require further integration. |
| Visual widget editing | Missing | Visual QA checks are not an interactive editor. Need runtime widget selection, source mapping, validated Dart transformations and revision-based undo/redo. |
| Supabase app authentication and persistence | Implemented foundations | services/supabase, auth views, stores and migrations. Fresh account lifecycle and hosted authorization require live acceptance. |
| Generated project backend management | Partial | Generated data layers and schemas exist. engine/tools/database inspects platform metadata read-only; it is not the generated application's database administration. |
| GitHub and package connectors | Partial | ProjectConnectors stores public GitHub/pub.dev metadata. It does not grant authenticated repository import or bidirectional sync. Separate release/github.ts implements Git operations. |
| Git checkpoints, diffs, rollback, ZIP | Implemented foundations | patch/revisions, RevisionHistory, versionDiff, exportProject and git tools. Validate rollback together with current project preview and file leases. |
| Sharing and collaboration | Partial / missing | Gateway RBAC exists. ShareModal's public gist attempt is not authorized team collaboration. Membership invitations, comments and collaborative project UX remain to be integrated. |
| Analyze, tests, verification and repair | Implemented foundations | engine/verification, qa, sandbox, checks and test suites. Real Flutter execution and browser evidence remain distinct from injected test ports. |
| Browser and screenshot checks | Partial | engine/browser and visualQa. No verified selection-to-source bridge or continuous screenshot comparison workflow. |
| Web, APK, AAB, IPA artifacts | Implemented, host-dependent | release/release.ts and buildWorkflow. SDKs, Android signing and macOS/Xcode signing remain prerequisites; no artifact build was executed in this increment. |
| Desktop native builds | Missing from release target matrix | Current targets are web, android-apk, android-aab, ios-archive and zip. Add host-specific macOS, Windows and Linux workers. |
| Web publishing and domains | Partial | server/publish.ts supports local publish lifecycle/artifacts. Hosted deployment ownership, custom domains, TLS and publish/unpublish acceptance are outstanding. |
| Secrets, rate limits, auditing, usage | Implemented foundations | security/vault, gateway, audit, metering, observability. Validate tenant denial cases and deployment key management before hosted release. |
| Subscription and billing | Partial | Billing/usage UI and metering exist. Payment-provider webhooks, entitlements and quota enforcement need end-to-end verification. |
| Assets, image generation, MCP, email | Partial / missing integrated flows | Input image support exists; a full project asset manager and verified generation, email and MCP integration lifecycle are outstanding. |

## Highest priority delivery order

1. **Read-only Chat**: persist mode with the run, allow only read tools, deny writes at execution time (not just in prompts), include resume/retry enforcement, metering, UI mode selection and authorization tests.
2. **Live generation acceptance**: provision a compatible isolated Flutter worker and provider, then verify account → project → plan → build → preview → follow-up edit → rollback on one persistent project. Record actual command output and screenshots.
3. **Visual editing**: prototype a Flutter runtime instrumentation bridge with origin/session validation, stable widget/source identifiers, guarded Dart patches and stale-source conflicts. Deliver text/color editing and undo first; expand only with parser and runtime evidence.
4. **Generated project backend**: separate platform metadata from application databases. Add scoped Supabase credential storage, migration preview/approval, restrictive RLS templates, Auth/Storage/Realtime/Functions and real integration fixtures. Add Firebase/API adapters behind the same contracts.
5. **Repository workflow**: authenticated GitHub connection, import, branch/diff/commit/push/pull controls and explicit conflict handling. Keep public metadata references distinct from repository authorization.
6. **Collaboration**: durable memberships, invitation expiry, server-verified project grants, comments and audit events. Test denied reads/writes across both tenants and projects before exposing shared links.
7. **Delivery**: build dashboard over real artifact manifests; signed platform workers; hosted deployment adapters, environments, domains and unpublish. Validate every platform on a compatible host.
8. **Commercial readiness**: verified billing webhooks, idempotent credits, enforceable quotas, admin controls, monitoring, asset lifecycle, transactional email and MCP authorization.

Each increment requires frontend integration, persistence, authorization, failure recovery, automated tests, documentation and recorded acceptance evidence. Do not label a category complete based solely on UI or mocked provider responses.

## Validation and operation

Run frontend checks with `npm run typecheck`, `npm run test:frontend`, and `npm run build`. Run backend compilation with `npm run build:server` and backend tests with `npm run test:server`. Focused single-engine regressions run with:

```sh
node --import tsx/esm --test server/test/platform/autonomousEngineer.test.ts server/test/platform/generatorSettings.test.ts server/test/platform/projectPlan.test.ts
```

Start the existing server with `npm run dev:server` and the frontend with `npm run dev`. Provider credentials remain server-side. Hosted operation requires configured authentication, tenant grants, persistent storage, an isolated Flutter worker and deployment-aware preview routing. Signing and provider credentials must be supplied through existing secure configuration, never fabricated or committed.

No live provider calls, deployment, signed artifacts or visual browser verification are claimed by this increment. Tests using injected model responses verify control flow and persistence, not application generation quality. The complete 14-step acceptance scenario remains open.

## Recorded validation for this increment

- Frontend TypeScript: passed (`npm run typecheck`).
- Backend TypeScript: passed (`npm run build:server`).
- Frontend suite: 195 passed across 32 files. Includes configuration persistence requests and absence of the specialist selector.
- Server suite: 636 passed, 0 failed, 1 skipped out of 637 tests. Includes single-reasoner routing with legacy specialist preferences, settings migration and concurrency, project planning, milestones, approval and restart regressions.
- Production Vite build: passed; large-chunk warnings remain.
- Targeted ESLint for changed engine and UI implementation files: passed.
- Whitespace validation: `git diff --check` passed.

These are local automated checks. Provider and command test fixtures must not be represented as live provider, signed release, or deployed application evidence. Browser verification remains outstanding because access to the local preview was declined earlier in this session; it was not retried through another surface.

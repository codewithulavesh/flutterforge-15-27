# FlutterForge implementation audit

## Repository and integration boundaries

| Layer | Existing code inspected | Verification boundary |
| --- | --- | --- |
| Studio | React, Vite, workspace panels and stores under `src`. Vite proxies API and preview calls to the Node bridge. | Frontend suite, TypeScript and Vite build pass. |
| Server | `server/index.ts` and `server/platform/api.ts` expose the Node HTTP bridge and platform APIs. | TypeScript server build. This environment denies loopback listeners. |
| Harness | `server/platform/engine` contains the LangGraph runtime, tool registry, context retrieval, model gateway, run budgets, event stream and checkpoints. | Existing tests exercise focused retrieval, call convergence, event durability and provider failover. |
| Paid teams | `server/platform/teams` contains a server-side admission policy, scheduler, worker and integration path. The Studio already uses the team-run API. | Keep the existing paid admission and usage contracts. Qualify live concurrency separately. |
| ACP | `controlPlane.ts` exposes a project-scoped durable inbox. `agentRunner.ts` implements a polling client. | The generic ACP command route and the paid-team scheduler have separate state stores and lifecycles. |
| Storage | Supabase migrations cover accounts, project data, vector storage and billing. The platform has separate SQL migrations and storage adapters. The ACP uses its own SQLite database. | No hosted database migrations applied during this increment. |
| Flutter delivery | Sandbox, preview, release and validation modules serve the existing generation/build path. | Docker socket access and Flutter SDK cache writes were denied. Live application builds and deployment remain unverified. |

## Plan and implementation status

1. **Stabilize existing entry points.** Preserve the Vite proxy and server contract. Its normal target is `127.0.0.1:8787`. A loopback bind in this execution environment fails with `EPERM`, which reproduces the local prerequisite failure without a provider request. For provider authentication, quarantine configured keys on either HTTP 401 or 403 and surface a setup action in Studio. A rejected key remains disabled for the lifetime of the pool. The actual provider account and rejection reason require verification from an environment with network access.
2. **Measure the single-agent harness before replacing it.** Existing source shows budgets count reason/tool iterations and retries. Repeated unchanged reads, failed tool inputs and quota fallback have regression coverage. The current code retrieves focused excerpts and compacts model history. Collect per-run call count, token use, and successful-build evidence before changing thresholds. The historical exhausted run was unavailable for trace-level attribution.
3. **Harden the durable inbox.** Keep current SQLite data and command responses compatible. Add transactional idempotency records and bounded lease redelivery. This is implemented in the existing ACP route.
4. **Unify execution.** Connect task DAG, worker lease, checkpoint, patch integration and run event persistence under one production scheduler. Use a shared transactional store before allowing multiple API replicas to mutate the same runs. Gate integration commits on the current lease and base revision. The existing paid-team path is the integration point for this phase.
5. **Qualify delivery and rollout.** Verify sign-in, generation, incremental editing, repair, preview retention and artifact export on a reachable server with a configured model and isolated Flutter worker. Measure 1, 5, 10 and 20 agents across competing tenants. Add distributed scheduling and observability based on recorded failures and latency.

## ACP contract for this increment

`POST /api/platform/projects/:projectId/acp` accepts validated commands. The existing project identity check selects read authorization for `history` and start authorization for other commands. SQLite transactions scope agent lookup to tenant and project.

- `create` registers an agent and optionally specifies a parent or forks completed inbox history.
- `send` adds a scheduled message. The optional UUID `requestId` is unique per recipient and returns the original receipt on retries. A changed sender, content or explicitly supplied delivery time conflicts.
- `claim` picks due work by delivery time and sequence, with at most one active lease per agent. Each lease expires after 120 seconds. The third expired attempt moves the message into dead-letter history on a subsequent claim.
- `complete` commits the result and optional parent notification in one transaction. An expired or revoked lease is rejected.
- `suspend` revokes the active lease without charging an attempt. `resume` re-enables delivery. `history` includes attempt counts and dead-letter timestamps.

Startup schema creation adds `inbox_requests` and `inbox_attempts` to the existing database. These tables reference existing inbox rows and preserve current message history. Back up the SQLite data directory before rollout. Dead-letter entries are retained for inspection and require a fresh send for replay.

Existing engine events use `seq`, `threadId`, `runId`, `type` and `at` in `server/platform/engine/types.ts`. ACP inbox state uses its own history. A shared event schema, transactional outbox, cross-instance replay, agent-level cancellation and heartbeat renewal remain pending.

## Local and deployment verification

Use the repository's Node version with SQLite support. Copy `.env.local.example` to `.env.local` for a new setup and configure Supabase and the model provider. Put provider credentials in server-only variables such as `OPENROUTER_API_KEY`. Run `npm run dev:server` and `npm run dev:web` in separate terminals. The Vite proxy uses the server's default port 8787. Clear `VITE_PREVIEW_API_URL` for same-origin development. When hosting previews, configure a separate origin and verify browser credential isolation.

The development and service Compose files now publish the local bridge on IPv4 loopback. Remote installations need an authenticated TLS reverse proxy. The service overlay already describes PostgreSQL and MinIO. Validate tenant boundaries, secret injection and hardened worker isolation before hosting untrusted projects. Rotate any provider credential previously served through a public frontend build.

## Readiness

This increment provides compatible local ACP delivery safeguards, provider authentication handling and a loopback publication default. Production rollout remains gated on a shared execution store, end-to-end verification, isolation qualification and measured concurrent capacity. No capacity benchmark was collected.

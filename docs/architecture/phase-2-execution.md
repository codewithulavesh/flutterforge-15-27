# Phase 2 execution and recovery

## State ownership

The local API delegates project ACP commands and paid-team operations to the same TeamScheduler instance through PaidTeamService. The SQLite scheduler database owns task dependencies, agent inboxes, attempts, leases, checkpoints and execution events. Paid teams still use the existing metering ledger and integration coordinator. Generic inbox messages and team assignments have distinct claim operations and a shared concurrency ceiling. Single-agent LangGraph runs still use their existing runtime and checkpoint store.

## API and lifecycle

Use the existing project authentication for all operations. POST project ACP commands to `/api/platform/projects/:projectId/acp`. Read commands include list, history, checkpoints and result. Create a child by providing its parent on create. Send supports a requestId for idempotency. Claim returns a lease, expiration, attempt and monotonic fence. Heartbeat extends an active lease. Checkpoint accepts structured operational state. Complete commits a result and parent notification together. Repeating the same completion is safe. Fail schedules a bounded retry. Replay accepts an agent and dead-letter receipt. Suspend revokes the active lease. Resume queues future work. Cancel and terminate revoke descendants. CancelRun takes a generic run UUID.

Generic claims use a 120-second lease and three delivery attempts. The runner renews at approximately one third of the remaining lease. Paid-team claims retain their existing 30-second lease and two-second heartbeat. The transition table is in agentLifecycle.ts. An explicit new message can queue a previously completed reusable agent. Cancelled and terminated agents reject new work.

The paid-team routes accept POST at `/api/platform/projects/:projectId/team-runs/:runId/pause`, `/resume` and `/cancel` under the same run path. Pausing requeues active assignments and retains completed ones. The commit stage rejects pause and cancellation. Pending charges for interrupted provider requests use the existing reconciliation path.

## Scheduling, integration and events

Team claims select ready DAG nodes, rotate among tenants using a durable dispatch sequence, and serialize declared overlapping write scopes. Each attempt carries its base revision and attempt number. The existing integration path validates scoped patches against a private candidate, verifies the build, checks revision and lease before commit, and retains the previous preview on validation failure. An interrupted commit still requires reconciliation.

GET `/api/platform/projects/:projectId/execution-events?after=N` returns ordered project events and a cursor. With an SSE Accept header it returns a bounded batch and reconnect interval. Last-Event-ID takes precedence on reconnect. Studio polls the JSON cursor while activity is expanded. Event records include schema version, ID, scope, run, type, time and correlation ID. The same transaction persists the event and its associated mutation for instrumented transitions. External outbox delivery is at least once. Consumers deduplicate event IDs. Engine token streaming retains its original event bus.

## Local upgrade and rollback

Stop all old API and worker processes before upgrade. Take a consistent backup of the data directory, including SQLite WAL files. On first coordinator startup the importer reads agent-control.sqlite and adds its records to paid-teams/scheduler.sqlite in a transaction. Existing stored identifiers are checked for collisions. Migrated message sequence numbers may change. History includes legacyReceipt. In-flight leases are revoked. The original file remains available. To roll back before accepting new work, stop processes and restore the pre-upgrade data and application together. After accepting work, retain both snapshots and reconcile new records before rollback.

Start the API with `npm run dev:server` and Studio with `npm run dev:web`. Use .env.local.example for Supabase, server model keys, paid admission and resource limits. After replacing provider credentials, restart the backend. Explicit invalid-token errors quarantine a credential. Model and policy denials block the affected operation until reload.

## Qualification

Run `node --import tsx/esm scripts/benchmark-execution.ts` to measure the local SQLite scheduler. The recorded run used mixed 10 and 25 ms asynchronous operations. It reached peaks of 1, 5, 10 and 20 overlapping operations. The two-tenant lease-loss scenario completed all 40 tasks and reclaimed one lease. The benchmark does not invoke models or compile Flutter.

The production gates are a PostgreSQL execution adapter, shared ownership of single-agent runs and budgets, cross-host source and artifact coordination, and live qualification of authenticated generation, preview isolation and Flutter builds. Local benchmark concurrency does not qualify paid-plan capacity. Run `npm run engine:e2e` with a configured provider and isolated worker, and `npm run test:server` on a host permitting loopback listeners before rollout.

## Recovery evidence

When an ACP worker checkpoints a message, the coordinator records the checkpoint and updates that message's checkpoint pointer in one transaction. A replacement worker receives the saved structured state in its claim. A subsequent message for the same agent starts with its own context.

Before a paid-team publication modifies source, the scheduler persists the integration attempt, expected base revision, verified candidate revision and rollback checkpoint ID in the same transaction as the commit decision. A mismatched base or obsolete lease prevents this decision. Run inspection exposes the intent after restart. If the worker loses its lease during publication, recovery records a failed attempt for reconciliation. Operators can compare the recorded revisions against the actual source and preview before choosing recovery. Automatic cross-host reconciliation is pending.

## PostgreSQL LangGraph admission

With FLUTTERFORGE_PLATFORM_DB_DRIVER=postgres the LangGraph runtime acquires, renews and releases operation leases through PostgreSQL. Configure FLUTTERFORGE_PLATFORM_DB_PG_URL server-side and use identical concurrency limits on all replicas. New service Compose volumes install 002_engine_admission.postgres.sql at initialization. Apply that migration explicitly to an existing database before switching drivers. Drain active runs before switching or reverting. The migration only adds the admission table and index. Lease decisions use database time, a transaction-scoped advisory lock for capacity allocation, and ownership checks on renewal and release.

To exercise concurrent claims, apply the migration to a dedicated test database, set FLUTTERFORGE_TEST_PG_URL and run node --import tsx/esm --test server/test/platform/postgresAdmission.test.ts. The paid-team scheduler, shared usage accounting, source storage, preview publication, and LangGraph checkpoints still require additional work for distributed operation.

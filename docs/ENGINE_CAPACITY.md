# Engine capacity and deadlines

The engine admission controller bounds expensive work across runtime instances sharing the same SQLite control database. Build/Chat execution, build-only verification, checkpoint rebuilds, visual-editor operations, and Plan provider calls claim a capacity lease before starting work.

- `FLUTTERFORGE_ENGINE_CONCURRENCY` defaults to 4 (valid range 1–64).
- `FLUTTERFORGE_ENGINE_TENANT_CONCURRENCY` defaults to 2 and is capped by the global limit.
- Invalid operator values fail initialization rather than disabling the limit.
- There is no unbounded waiting queue. Capacity exhaustion returns HTTP 429 with code `ENGINE_CAPACITY_EXCEEDED`, `retryable: true`, and `details.retryAfterMs: 1000`.
- Per-tenant bounds prevent one tenant from using every configured slot when the tenant limit is lower than the global limit; this is admission isolation, not a fair queued scheduler.
- An already active operation on the same resource returns a conflict.

Claims use one conditional SQLite update, so count and claim occur under the same writer lock. The 120-second capacity lease is renewed by active run and visual-operation heartbeats. Release is fenced by the lease ID: a stale owner cannot release or renew a replacement owner's claim. Abandoned leases stop counting after expiry. Existing project mutation leases remain the source-ownership boundary.

Execution uses the requested wall-clock budget instead of the former unconditional default. Restored/resumed executions retain the original start time and budget; pausing does not reset the allowance. Deadline expiry aborts the running graph/tools, records a failed execution with a budget explanation, and releases capacity. User cancellation remains a cancelled execution.

This controller is verified against the concrete SQLite runtime database. PostgreSQL graph checkpoint support does not make this a distributed multi-host worker scheduler. Operators must not run separate control databases and expect a shared global limit. Host/process failure, storage recovery, worker placement, deployment autoscaling and long-running lease fencing still need infrastructure-level evaluation before a multi-host production claim.

Focused automated tests cover independent database handles, global and tenant bounds, rejection/retry metadata, wrong-owner release, expired-owner replacement, simultaneous claims, requested deadline expiry, cancellation, and capacity recovery. These tests measure admission correctness; they do not establish a production throughput capacity or user-facing latency SLO.

Production Build execution also performs an actual isolated `flutter --version` readiness command before invoking the generation provider. Failure records an explicit worker error and releases admission capacity. Chat never invokes this command. Only an internally injected model used by tests skips it; this is not an HTTP option. First-time worker initialization can take longer because the writable SDK copy and package cache are project-private.

The reproducible admission benchmark is `node --import tsx/esm scripts/benchmark-admission.ts --out docs/evidence/2026-11-21-admission`. Its report records claim latency samples and expected rejection counts. It runs no paid provider or Flutter commands.

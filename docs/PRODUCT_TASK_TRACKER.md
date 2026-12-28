# FlutterForge delivery tracker

[Product delivery plan](PRODUCT_DELIVERY_PLAN.md) · [Detailed mobile delivery plan](FLUTTER_SUPABASE_DELIVERY_PLAN.md)

[Current Python engine task tracker](PYTHON_ENGINE_TASKS.md)

An open checkbox means current release evidence is pending. Existing implementations can satisfy a task after verification. Start with C01. When claiming a task, add the owner and start date. When blocked, record the dependency and next action. To close it, tick the box and link the tested revision and evidence alongside the item.

## Core product

- [ ] **C01 · Reproduce the baseline.** Run the inventory brief with a configured model and worker. Record exact environment, source revision, budget, elapsed time and the first failing stage.
- [ ] **C02 · Account and project lifecycle.** Verify signup, verification, sign-in, recovery, project creation, logout and reopening the same project.
- [ ] **C03 · Generate and preview.** Obtain a usable inventory preview from a prompt. Verify create, search and stock adjustment. Capture the preview revision and build output.
- [ ] **C04 · Persist and isolate data.** Verify migrations from empty and populated databases, persistence across restart, and isolation between two accounts.
- [ ] **C05 · Edit and restore.** Apply a follow-up request and visual edit. Verify the diff, stale-edit handling, undo, restore and retained records.
- [ ] **C06 · Export independently.** Build and test the extracted ZIP in a clean directory without Studio. Record dependencies and setup steps for the customer.
- [ ] **C07 · Qualify the interface.** Exercise navigation, forms, preview and recovery at phone, tablet and desktop sizes with keyboard and pointer. Attach screenshots and interaction results.
- [ ] **C08 · Qualify installation and recovery.** Install and upgrade the desktop release. Exercise local/BYOK setup, offline launch, provider failure, budget exhaustion, worker restart and cancellation.
- [ ] **C09 · Release sign-off.** Run typecheck, lint, frontend and server tests, production build and the real customer journey on the same revision. Record device evidence for every claimed mobile target and publish known limitations.

## Paid agent teams

- [ ] **A01 · Establish the comparator.** After C09, freeze representative briefs, source revisions, budgets and acceptance tests. Record single-engineer outcomes.
- [ ] **A02 · Enforce access.** Verify active paid, free, expired and downgraded subscriptions at the server. Exercise direct API requests and document handling of in-flight builds.
- [ ] **A03 · Dispatch two isolated workers.** Persist assignments, dependencies, revision and attempt IDs. Prove tenant and global limits hold during simultaneous builds.
- [ ] **A04 · Integrate and verify.** Exercise independent patches and conflicting patches. Demonstrate that failed integration preserves the last verified preview.
- [ ] **A05 · Meter and recover.** Test reservation, reconciliation, unknown prices, retries, cancellation and restart. Verify no duplicate charge or abandoned reservation.
- [ ] **A06 · Expose team progress.** Show execution mode, worker status, checks, budget, diff and rollback. Verify that simple edits still complete using the single engineer.
- [ ] **A07 · Qualify the Pro roster.** Compare repeated pilot runs with A01. Record cost per successful build, latency and correctness. Add roles up to ten as their task-specific tests pass.
- [ ] **A08 · Qualify Team capacity.** Test concurrent tenants, queue wait and cancellation at four workers per build. Qualify additional roles toward twenty and record supported limits.
- [ ] **A09 · Release and rollback drill.** Enable for a beta cohort, exercise disabling new team runs while active runs settle, and sign off on usage reconciliation and restored access to single-engineer builds.

## Evidence log

| Task | Owner | Tested revision and environment | Result or blocker | Evidence |
| --- | --- | --- | --- | --- |
| C01 | Codex · 2026-11-27 | c91ee15 + local changes, Node 26.3.0 | Blocked at Docker socket preflight. Retry on a runner with access to Colima. | [Inventory run](evidence/2026-11-27-core/inventory.md) |
| C09 | Codex · 2026-11-27 | Same working tree | Qualification started. See check results and outstanding gates. | [Release checks](evidence/2026-11-27-core/README.md) |
| C04 | Codex · 2026-11-27 | Local working tree | Passed populated SQLite control-plane migration, restart and tenant-scoped revision history. Generated Supabase data still requires a disposable backend. | [Migration regression](../server/test/platform/projectMigration.test.ts) |
| C06 | Codex · 2026-11-27 | Local working tree | Fixed loss of empty files and overwriting custom platform helpers. ZIP regression passed. Run the independent checker on the real inventory ZIP when generation succeeds. | [Export regression](../src/utils/exportProject.test.ts) · [Independent checker](../scripts/acceptance/export-zip.mjs) |
| C08 | Codex · 2026-11-27 | Unsigned macOS arm64 package | Previous embedded Node 20 lacked SQLite. Rebuilt using Electron 42.11.16, confirmed Node 24.19.0 and DatabaseSync in packaged executable. Server boot reached EPERM in this session. Installed GUI, upgrade and recovery remain pending. | [Packaging configuration](../package.json) |
| A01, A07 | Codex · 2026-11-27 | Local working tree on c91ee15 | Freeze and comparison validators pass fixture tests. C09 and repeated real pilots remain open. | [Qualification runbook](benchmarks/PAID_TEAMS.md) |
| A02, A09 | Codex · 2026-11-27 | In-process HTTP with signed JWTs and billing fixtures | Tested free, paid, expired and downgraded requests, tenant boundaries, and a live admission pause with existing run access. The database migration and beta cohort drill remain open. | [Direct API regression](../server/test/platform/paidTeamApi.test.ts) |
| A03, A08 | Codex · 2026-11-27 | Concurrent SQLite connections and worker threads | Verified two concurrent assignments through the composed service and four-worker scheduling with tenant and global caps, queue wait, cancellation and restart. Hosted load qualification remains open. | [Scheduler regression](../server/test/platform/teamScheduler.test.ts) |
| A04 | Codex · 2026-11-27 | Local verification and preview fixtures | Tested independent and conflicting patches, source fencing, prior preview retention after failed verification, and commit after passing checks. Real Docker and preview serving remain open. | [Integration regression](../server/test/platform/teamIntegration.test.ts) · [Composed service regression](../server/test/platform/paidTeamService.test.ts) |
| A05 | Codex · 2026-11-27 | SQLite billing fixtures | Tested unknown prices, retry identity, duplicate receipts, cancellation and restart. Unresolved provider calls retain a tracked liability and can reconcile against a verified receipt. Live provider reconciliation remains open. | [Metering regression](../server/test/platform/teamMetering.test.ts) |
| A06 | Codex · 2026-11-27 | Frontend tests | Verified team selection, progress, retry identity, rollback access and the existing single-engineer edit path. Hosted journey remains open. | [Workspace regression](../src/pages/WorkspacePage.test.tsx) · [Composer regression](../src/features/workspace/AIBuilderPanel.test.tsx) |

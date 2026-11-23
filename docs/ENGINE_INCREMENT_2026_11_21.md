# Engine reliability and product evaluation increment

The engine has stronger execution controls and an actual measured product baseline. This increment does not establish Lovable parity or consistent professional output. Read the [measured evaluation](benchmarks/results/2026-11-21/README.md) before interpreting implementation coverage as product acceptance.

## Implemented

- Root-cause repair for a failed live browser flow: equivalent preview URLs without a trailing slash are normalized while retaining exact origin and project path boundaries. Browser operations navigate away from blank/unrelated pages to the authorized preview; blank rendered content cannot produce a screenshot acceptance artifact through the tools.
- A published preview is reused when source is unchanged. A source change requires rebuilding; publication rejects source changed during staging.
- Real bounded desktop/phone viewport resizing is available to the single engine. This is viewport sizing, not mobile OS emulation.
- Model context trims complete assistant/tool groups by count and character budget. An oversized newest group remains intact to preserve provider tool-call validity; this is not a hard global memory cap. Full durable history remains in storage.
- Identical successful read loops, repeated failures and invalid tool invocations are budgeted and observable. Budget notices prioritize requested acceptance without forcing false completion.
- `write_files` commits up to 32 cohesive files through the existing transactional patch engine, with path confinement, byte limits, duplicate-path rejection and optional expected hashes. Chat denies the tool by default; it cannot delete files.
- Standalone analysis and final verification use the same informational-notice policy. Visual source checks now report failures through tool telemetry and recognize custom theme paths.
- Delivery rejects the recognizable SDK starter, empty conventional UI callbacks and explicit UnimplementedError paths. These are narrow source checks; they are not a semantic completeness or design certificate.
- Production Build requests preflight the isolated worker before generation spending. Chat invokes no worker command.
- Atomic SQLite admission bounds global/per-tenant work and releases fenced leases on success, cancellation and timeout. Requested wall budgets survive resumes.
- Live benchmark CLI records source/model/SDK/configuration, state/events, failure classes, follow-up/restore outcomes and advisory source reports. Observations for recorded source must bind to the evaluated revision.

The single autonomous reasoning engine and server-enforced read-only Chat architecture are preserved.

## Measured findings

The configured free OpenRouter model did not complete any of five substantial product cases within the recorded cohort. Booking timed out; inventory exhausted provider availability; the remaining cases failed immediately through the depleted provider pool. Those cases do not provide visual or behavior acceptance. All failures remain recorded.

The local admission workload passed its cap, release and expiry-fencing checks. It is a single-host metadata workload using independent database connections. Multi-host scheduling, distributed quotas and production generation throughput remain unverified.

The previous counter smoke produced one working intermediate compiled artifact, with a real 0→1 browser interaction. Its final source was different and the overall run timed out. This small counter is not evidence of professional product output.

## Remaining release requirements

1. Configure available provider capacity and a recorded coding model; do not silently change models or compare unlike cohorts.
2. Repeat a substantial product task with an explicit cold/warm worker budget, fix failures, and retain every attempt.
3. Pass the same-project generation → preview → follow-up → restore journey.
4. Observe actual product workflows, persistence and authorization, then review desktop/phone rendering against the visual rubric.
5. Accumulate at least 50 comparable attempts before asserting the proposed reliability targets. Validate infrastructure recovery, multi-host operation and backend/deployment flows separately.

Benchmarks and targets are documented in [the methodology](benchmarks/METHODOLOGY.md). Validation command logs live under `docs/evidence/2026-11-21-engine/`; those logs distinguish tests from actual provider acceptance.

## Final local validation

- Frontend TypeScript and production build passed; large bundle warnings remain.
- All 205 frontend tests passed across 35 files.
- Full backend regression passed 693 tests with one skip and no failures (694 total).
- Final cohort-integrity suite passed all 6 tests, including the additional dirty/unknown source release guard.
- Backend compilation, targeted ESLint and whitespace checks passed.
- Real provider product acceptance remains 0/5; follow-up, restoration and product visual checks did not run.

The code and test inventory covers this increment; no successful production rollout, multi-host throughput, or professional-app visual acceptance is claimed.

# Product benchmark methodology

The `flutterforge-product-v1` suite evaluates five fixed product requests through the actual single-engine runtime. It uses configured provider calls, an isolated Flutter SDK, real generated files and real command execution. Unit tests of the harness are separate from these live runs.

## Cases

| Case | Required observed workflows |
| --- | --- |
| Booking | Customer authentication, availability, booking, competing-slot denial, own-booking cancellation, admin service management, reload persistence and role boundaries |
| Inventory | Product creation, stock adjustment with an audit record, invalid quantity rejection, search and reload persistence |
| Dashboard | Authentication/sign-out, date filters that change metrics, customer search/pagination, CSV export and empty results |
| Ecommerce | Cart addition, quantity/total updates, checkout validation, exactly-once order submission and persisted order history; unavailable payment integration disclosed |
| Tasks | Project/task creation and assignment, transitions, comments, filtering, project membership authorization and reload persistence |

A realistic seeded catalog may support exploration if labeled. It cannot replace working mutations, persistence, authentication or access enforcement. A source-level implementation or generated test does not prove these observations happened.

## Running the suite

```sh
# Catalog and proposed goals only; no network/provider execution
npm run benchmark:products -- --catalog

# One live case, then follow-up and source restoration if previous stages pass
npm run benchmark:products -- --case inventory --max-wall-ms 600000 --max-model-calls 40

# All five fixed requests; actual provider usage and isolated worker costs
npm run benchmark:products -- --all --max-wall-ms 600000 --max-model-calls 40
```

`--output PATH` selects an empty output directory. Existing results are never overwritten. No arguments produces a catalog report, preserving the prior non-spending behavior. Unknown flags and invalid bounds fail before creating a report. Exit codes: 0 for a catalog or fully accepted selected cases; 1 for an executed-stage failure; 2 for preflight/setup failure; 3 for incomplete product/visual acceptance; 130 for interruption. A successful build with unobserved product checks does not yield a release-green exit code. The default stage budget is 10 minutes and 30 model calls, bounded by the engine's maximums. Approval-dependent work is recorded as blocked and cancelled; the harness never auto-approves privileged tools.

Preflight verifies configured model credentials, Docker availability, the worker image identity and actual `flutter --version --machine` execution before any provider invocation. Credential presence is not a provider availability test; authentication/rate-limit failures remain failed live attempts. The provider endpoint origin is recorded without credential data. The SDK image ID, git commit, dirty paths, selected cases and budgets are recorded for reproducibility.

Each case uses one persistent tenant/project for:

1. Initial generation and exact-current-source dependency resolution, analysis, tests, web compilation and preview HTTP serving.
2. A fixed follow-up improving useful empty states while preserving workflows.
3. Restoration of the initial verified checkpoint, another real verification and equality of the restored source fingerprint with the initial fingerprint.

A failed initial stage prevents follow-up and restoration; those stages remain `not_run`. Failures and missing stages are reported separately. The suite does not inject a model, bypass worker isolation, replace command results or manufacture successful observations.

## Artifacts

The output contains `report.json`, `report.md`, a control database, generated workspaces, and per-stage state/events. Verification evidence paths refer to actual retained command reports. Each stage captures run ID, source revision, verification status, preview serving, duration, model calls and provider-reported tokens. Restoration includes a source-equality observation. No exact billed cost is inferred from token counts.

Each stage also runs the existing deterministic check roster and records a `*-source-quality.json` artifact. Its 0–100 score is **advisory static analysis**, not a professional-design rating, security audit or feature acceptance result. Token presence, source patterns and code structure never mark observed product features as passed.

`applyProductObservations` merges explicitly recorded observations against the exact known criteria. Use only observations made on the reported source revision, and retain the real recording, screenshot or test command artifact identified by each evidence field. For live results, each observation must include `sourceRevision` matching the evaluated revision: restoration first, then follow-up, then initial generation. Missing or stale revision bindings are rejected. If a newer executed stage has no recorded fingerprint, older evidence cannot certify its unknown current source. Legacy fixtures without recorded revisions remain readable. It also rejects unknown checks, duplicate checks, absent evidence and invalid timestamps. An evidence path/string and timestamp identify a review artifact; this helper does not independently inspect or authenticate the artifact contents. The harness does not automatically import or trust model assertions.

## Professional visual review

Capture actual rendered desktop and phone screenshots and exercise the application before completing the `visualQuality` observation. Use the same viewport sizes for repeated runs, for example 1440×900 and 390×844. Reviewers should record each dimension as pass, fail or unobserved, with evidence:

- Domain-appropriate layout and content hierarchy; screens correspond to requested tasks.
- Consistent typography, spacing, surface/color roles and reusable component states.
- Responsive navigation, readable content, no overflow or clipped controls.
- Keyboard focus, labels, contrast and usable touch targets.
- Honest loading/empty/error/success states and preserved input after errors.
- Functional visible primary actions; no decorative menus or fabricated metrics presented as live data.
- Restrained motion with reduced-motion support and no blocked primary interaction.

A screenshot alone cannot establish workflow behavior, persistence or authorization. Every required visual dimension must be inspected and pass for visual acceptance; uninspected dimensions keep the observation unverified.

## Proposed release gates and statistics

The proposed goals are ≥90% initial build success, ≥95% follow-up success, 100% tested restore success, and complete observed feature/visual acceptance. Production reliability requires at least 50 initial attempts, repeated across the fixed cases, with matched follow-up and restoration samples. A single five-case run cannot meet that evidence threshold. Retain separate repeated-run reports; do not silently discard unsuccessful runs or combine runs with different models/budgets as one cohort.

Rates use attempted-stage denominators and also expose not-run counts. p50/p95 are nearest-rank descriptive statistics across attempted initial, follow-up and restore durations, including failures. They mix stage types and must not be presented as first-preview latency or a capacity/load benchmark. Small-sample percentiles are not stable service guarantees. Provider token metadata may be absent; the measured token sum is not an audited bill.

Failure classes separate infrastructure, provider, budget, approval-required, verification, preview, source mismatch, cancellation and other execution failures. Error-string classification is a diagnostic aid, not proof of root cause. Preserve raw redacted evidence for investigation.

These targets are product goals. No Lovable comparison was executed by this harness. Claims of relative superiority require a separate matched evaluation with the same tasks, budgets, infrastructure assumptions and outcome criteria.

## Repeated matched cohorts

A single report contains at most five case attempts. Aggregate explicit report paths from repeated runs to evaluate the 50-sample goal:

```sh
node --import tsx/esm scripts/summarize-benchmarks.ts --output .flutterforge/benchmarks/cohort-result \
  .flutterforge/benchmarks/repetition-01/report.json \
  .flutterforge/benchmarks/repetition-02/report.json
```

List every intended repetition explicitly; the aggregator does not search for or select successful runs. Reports must match suite version, provider/model/fallback configuration, endpoint origin, stage budgets, worker image ID/SDK, git commit/dirty-path listing and selected cases. Use clean committed source for release cohorts: matching dirty paths cannot prove the same uncommitted contents. Manifests without the model or SDK identity cannot establish a matched cohort and are rejected rather than silently discarded.

Duplicate canonical report paths, identical report contents, repeated attempt identities and reused stage run IDs are rejected. The tool recalculates build, follow-up, restoration and acceptance outcomes from stage fields and revision-bound observations, ignoring saved aggregate scores. Selected cases with no attempted stage remain `not_run` in denominators; omission of a selected case is an error. Unselected catalog rows are not scheduled case attempts. Failed and cancelled attempts remain included.

Ten matched all-case reports provide 50 scheduled initial samples, not automatic release qualification. The existing reliability, matched follow-up/restore and complete observation gates must also pass. The output is `cohort.json` and `cohort.md`; an existing nonempty output directory is never overwritten. The aggregator performs no provider calls or SDK execution and does not modify input reports. Exit code 3 means release evidence remains insufficient.

Cohort release eligibility also requires successful preflights and a clean recorded commit identity. Matching dirty path lists cannot prove matching source contents, so dirty/unknown source cohorts retain their measured outcomes but cannot certify release.

# Engine evaluation — 21 November 2026

This is a measured failure baseline, not a production certification or a matched comparison with Lovable.

## Live product generation

Five real provider/Flutter-worker attempts used OpenRouter `nvidia/nemotron-3.5-lightning:free`, no model fallback, up to 40 model calls and 300,000 ms per stage. The worker used Flutter 3.50.0 / Dart 3.14.0, pinned image ID and git state recorded in [product-report.json](product-report.json). SDK copies were cold after repository cleanup. The smoke and initial unit/build validation overlapped part of this local run; elapsed time is not a controlled production latency measurement.

| Request | Result | Measured duration | Model invocations | Blocking outcome |
| --- | --- | ---: | ---: | --- |
| Booking | Failed | 300,146 ms | 22 | Stage deadline; unfinished source |
| Inventory | Failed | 153,104 ms | 19 | Provider quota/cooldown |
| Dashboard | Failed | 13 ms | 1 | Provider pool unavailable |
| Ecommerce | Failed | 10 ms | 1 | Provider pool unavailable |
| Team tasks | Failed | 10 ms | 1 | Provider pool unavailable |

Initial generation passed 0/5 attempts. Follow-up and restore did not run because initial generation did not pass. No generated product exposed a running preview, so all product behavior and visual checks remain unobserved. The three immediate provider-pool failures are not independent app-quality measurements. Never present their short rejection latency as fast generation.

The source-heuristic scores in the raw report do not rate rendered design or establish completion. In particular, empty projects can receive nonzero scores under that existing heuristic; those values have no professional-quality interpretation.

The run records 535,711 provider-reported tokens. A billed price was not reconciled. Product cases and observed-stage evidence remain in `.flutterforge/benchmarks/product-suite-2026-11-21/`. No failed result was removed from the denominator.

Final batching and unfinished-callback checks were implemented after this baseline process loaded its modules. They have automated coverage; this baseline is not a live acceptance result for those final changes. A new cohort is required using an available configured model and an appropriate cold/warm stage budget.

## Control-plane admission

[Admission report](admission-report.md): four independent SQLite connections, twenty simultaneous claims per burst, single host and Node process. The global cap admitted 4/rejected 16; the tenant cap admitted 2/rejected 18. Recovery admitted 4/rejected 16 again. Expired-owner fencing passed and no active claims leaked. This validates bounded admission in that workload, not multi-host scheduling or model-generation throughput.

## Separate counter smoke

The counter smoke timed out. A compiled intermediate artifact was inspected in real Chrome at desktop and phone sizes; clicking Increment changed rendered semantics from 0 to 1. Source changed afterward, so these captures do not certify the final source. This intentionally small counter task is infrastructure evidence, not professional product output. See `docs/evidence/2026-11-21-engine/browser-evaluation.md` and its retained captures.

## Release decision

**Not ready for a Lovable-level reliability or consistently professional-output claim.** The proposed release gates are at least 50 initial attempts, ≥90% initial success, ≥95% follow-up success, 100% tested restore success, and complete observed feature/visual acceptance. These are targets, not competitor statistics. Provider capacity and a successful substantial product journey are the immediate requirements for further live evaluation.

## Retained-source diagnosis

A separate static-only evaluation of the unchanged retained booking and inventory sources recorded unresolved imports and unguarded state updates after await; booking also lacks a ThemeData definition. Reports are in `docs/evidence/2026-11-21-engine/booking-static/` and `inventory-static/`. Their advisory scores are 75 and 79 with failed verdicts; these are diagnostic source scores, not visual ratings or production-readiness percentages. Compiler, behavior and visual checks remain unrun in this static evaluator.

## Final local validation

Frontend TypeScript, frontend production build, backend compilation and targeted lint passed. The frontend suite passed 205 tests; the full backend run passed 693 with one skipped (694 total). The final cohort-integrity suite passed 6 tests. Actual command logs are retained under `docs/evidence/2026-11-21-engine/`. The checked cohort summary is [cohort-checked/cohort.md](cohort-checked/cohort.md); it remains ineligible for release.

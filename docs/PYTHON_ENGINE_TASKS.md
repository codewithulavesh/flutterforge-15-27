# FlutterForge Python engine task tracker

Updated 13 December 2026. This checklist records the earlier foundation scope. The authoritative current capability matrix, additional implementations, executed tests and blockers are in [COMPLETE_IMPLEMENTATION_STATUS.md](COMPLETE_IMPLEMENTATION_STATUS.md). Checked foundation tasks do not establish complete-product acceptance.

## Completed and verified

- [x] **P01 · Repository audit.** Inventoried the browser workspace and historical TypeScript services. [Migration map](PYTHON_ENGINE_MIGRATION.md)
- [x] **P02 · Python foundation.** Tested FastAPI endpoints, local authorization, SQLite persistence, source revisions, restores and ZIP export.
- [x] **P03 · Model gateway.** Tested streamed completions, structured result calls, provider errors and configured usage pricing with mocked responses.
- [x] **P04 · Agent workflow.** Tested scoped edits, approval, cancellation, lease fencing, checkpoint reuse and restart recovery with deterministic agents.
- [x] **P05 · Core skills and tools.** Tested source ranking, patch permissions, exact file changes and the validation tool boundary.
- [x] **P06 · Project context.** Verified incremental indexing and version-pinned project instructions, recent requests and source excerpts.
- [x] **P07 · Planning and design.** Verified typed product, architecture and design handoffs and blocking product questions.
- [x] **P08 · Incremental implementation.** Verified generation batches preserve unrelated files in a mocked model run.
- [x] **P09 · Conversation and visual context.** Tested a focused follow-up and the screen, component and optional source path composer.
- [x] **P10 · Validation and repair.** Verified bounded repair and stale-source rejection with fixture reports. Ran Flutter dependency resolution, formatting, analysis and a standalone Web build on a trusted starter.
- [x] **P11 · Preview controls.** Tested capability URL checks, artifact path containment, iframe configuration and viewport controls.
- [x] **P12 · Account isolation.** Verified account-to-owner authorization with a mocked Supabase Auth service.
- [x] **P13 · Studio integration.** Tested job submission, candidate diff, approval, applying verified source, version checkpoints and stale local edits. Typecheck, frontend tests and production bundle passed.
- [x] **P14 · Qualification setup.** Added service documentation, CI, container definitions and a 20-case benchmark catalog.

## Open implementation and release gates

- [ ] Run the default LangGraph worker and OpenAI SDK path with their packages installed. Validate configured providers against live endpoints.
- [x] Add bounded executable project recipes, durable structured memory, model-selected tools and agent inboxes (deterministic verification).
- [ ] Add embedding-based semantic retrieval and a broader qualified skill catalog.
- [ ] Qualify generated design systems, Flutter apps, Python app services and database schemas on representative projects.
- [x] Capture and persist preview runtime diagnostics; submit error-focused modifications (deterministic verification).
- [ ] Implement precise preview widget-to-source selection.
- [ ] Run the full gated Flutter sequence in Docker, including widget tests and preview artifact publication.
- [ ] Apply and test the PostgreSQL and Supabase source import paths with multiple accounts on disposable infrastructure.
- [ ] Exercise live Studio with its API, preview service and worker. Cover phone, tablet, desktop and keyboard workflows.
- [ ] Qualify hosted deployment, operational tracing, billing quotas, legacy service migration and rollback.

## Final customer journey

- [ ] Generate the full e-commerce benchmark with a configured provider and isolated Flutter worker.
- [ ] Verify login, catalogue, wishlist, cart, checkout, order tracking and account isolation against a disposable Supabase instance.
- [ ] Apply the dark teal and coral follow-up and review the diff for unrelated changes.
- [ ] Build and test the extracted generated export independently.
- [ ] Run all 20 representative briefs and record compilation, behavior, visual quality, time and cost.

[Verification results and blockers](evidence/2026-12-13-python-engine/README.md) · [Setup](../backend/README.md)

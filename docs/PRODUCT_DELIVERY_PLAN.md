# FlutterForge product delivery plan

Ship the single-engineer customer journey first. Introduce paid agent teams as the final product increment. This order is a planning assumption. The [task tracker](PRODUCT_TASK_TRACKER.md) records delivery status and evidence.

## Release sequence

| Milestone | What the customer can do | Release decision |
| --- | --- | --- |
| Core build | Sign in, create an inventory app from a prompt, open its preview, and record a stock adjustment. | Run the workflow with a real model and a disposable backend. Confirm that the adjustment survives reload and another account cannot access it. |
| Edit and own | Request a change, inspect the diff, close Studio, reopen the project, and restore an earlier revision. | Demonstrate a working preview at both revisions. Extract the exported ZIP into an empty directory and independently resolve dependencies, analyze, test, and build it. |
| Release candidate | Install the desktop product and complete the same journey using the supported local or BYOK configuration. | Record supported OS, toolchain, model, known limitations, and install and upgrade results. Exercise account recovery, provider failure, cancellation, accessibility and small-screen layouts. Use the [mobile delivery plan](FLUTTER_SUPABASE_DELIVERY_PLAN.md) to qualify generated mobile releases. |
| Paid team beta | Request a multi-screen change and review one integrated result, its checks and its usage. | Enforce paid access, bound costs, prove recovery, and compare team runs with the single engineer before enabling the feature broadly. |

## Paid team design

Use the existing engineer graph as lead. Let it select a single-engineer run for simple edits. For independent changes, persist a task dependency graph and establish shared data contracts before dispatch. A child task carries its tenant, project, build, base revision, assigned files, acceptance criteria, budget, attempt ID, and checkpoint. Workers return patches and test evidence from isolated workspaces. The lead holds the project write lease, detects conflicting revisions, integrates the patches, and verifies the combined build before publishing its preview.

| Proposed tier | Specialist coverage | Initial execution limit |
| --- | --- | --- |
| Free | Single engineer | One engineer per build |
| Pro beta | Pilot Flutter UI and data/testing workers, then qualify up to 10 roles | One lead and up to two parallel workers |
| Team | Expand toward 20 roles where benchmarks show value | Trial up to four parallel workers after load testing |

The first ten roles cover integration, UI, navigation and state, Dart domain logic, API integration, persistence, tests, accessibility, build repair, and release verification. Candidates for the next ten are authentication, offline sync, localization, performance, Android integration, iOS integration, notifications, media and storage, migrations, and design systems. Several roles can use the same model with different tools and acceptance criteria.

Enforce subscription entitlements at dispatch. Bound tenant and global worker concurrency independently of the parent lease. Reserve estimated cost before dispatch, reconcile actual usage, deduplicate repeated charges, and release unused reservations after cancellation or failure. Carry BYOK and hosted usage separately. Show task status, remaining budget, pending approvals, changed files and verification outcomes in Studio.

## How to qualify a release

Compare both modes on identical briefs, starting revisions, model versions and budget ceilings. Include small edits, independent features and conflicting changes. Record workflow completion, regressions, elapsed time, merge conflicts and cost per successful delivery across repeated runs. Set the acceptable cost and latency limits before running the comparison. Expand the roster only for task classes that improve quality or time within budget.

Use the [platform roadmap](PLATFORM_ROADMAP.md) for subsystem inventory and the [mobile delivery plan](FLUTTER_SUPABASE_DELIVERY_PLAN.md) for Supabase, retrieval, visual editing and device gates. Start each release evidence record with the tested revision, environment, commands, results and remaining blockers. A passing Studio test suite and a verified generated app are separate pieces of evidence.

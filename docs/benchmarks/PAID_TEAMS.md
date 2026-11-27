# Paid team qualification

C09 is open. The core evidence records a blocked isolated worker and unfinished customer and device qualification. No live comparator, expanded role roster, four-worker service limit, or beta rollback has been signed off. [Core release checks](../evidence/2026-11-27-core/README.md)

## Run the pilot service

The workspace defaults to the single engineer. The paid selector requires an existing Flutter project with `pubspec.yaml` and `lib/main.dart`, a signed tenant identity, an active paid subscription and an admitted beta tenant. Use the single engineer to bootstrap a new project. The server selects a development focus from the brief using deterministic phrase matching. Pro covers general implementation, verification and eight specialty roles. Team adds ten more specialties, including offline sync, authentication and localization. Unmatched briefs use the general implementation path. Each build dispatches only the selected workers. Team workers return scoped Flutter patches and behavior tests. The pilot uses two workers, with four available only for Team capacity qualification. A separate isolated Flutter worker resolves dependencies, runs the analyzer and tests, and compiles the combined patch. The analyzer, tests and build run with container networking disabled. Successful verification commits the certified source and activates its preview. The pre-commit source checkpoint is available in workspace history.

Use the existing JWT deployment settings (`FLUTTERFORGE_AUTH_MODE=jwt` and the verified issuer, audience and signing secret). Tenant and access roles must come from trusted signed claims. Configure `SUPABASE_SERVICE_ROLE_KEY` server-side and deploy `20261127000000_verified_checkout_subscriptions.sql` before deploying the checkout changes. Reconcile historically credited orders from verified billing records before admitting legacy paid accounts.

Configure the paid model and versioned prices using `FLUTTERFORGE_PAID_TEAMS_MODEL` and `FLUTTERFORGE_PAID_TEAMS_PRICES`. The price JSON uses exact `provider:model` keys and `version`, `promptMicrosPer1k`, `completionMicrosPer1k`, and optional `cachedMicrosPer1k` fields. Rates are in micro-USD per 1,000 tokens. Match the provider's returned model ID and price terms to the configured model before opening the cohort. Team budget accounting records provider cost internally. Checkout remains the subscription billing entry point.

Keep all coordinated instances on the same scheduler, metering, project and transaction storage on a single host. Worker limits are enforced across processes sharing that SQLite store. The current preview server keeps its active release pointer in process memory. After a full server restart, rebuild a preview from committed source if the previous frame is unavailable. Recovered committed transactions and ambiguous provider receipts are visible for operator reconciliation.

List pending receipts and settle one using a provider-verified JSON record. Keep the receipt artifact in the operator's restricted evidence directory. It must carry `tenantId`, `runId`, `attemptId`, `provider`, `model`, `providerReceiptId`, `promptTokens`, `completionTokens`, and optional `cachedTokens`. Settlement is idempotent for a repeated identical receipt. An ambiguous attempt remains an explicit liability until usage is established.

```sh
node --import tsx/esm scripts/reconcile-paid-team-usage.ts list /path/to/platform-data
node --import tsx/esm scripts/reconcile-paid-team-usage.ts settle /path/to/platform-data verified-receipt.json
```

## Freeze the A01 comparator

1. Finish C09 on a clean core commit. Retain the actual outputs for typecheck, lint, frontend tests, server tests, production build, customer journey, device coverage, and published limitations. Record that commit, the responsible reviewer, and the UTC sign-off time.
2. Pick representative jobs from the existing booking, inventory, dashboard, ecommerce, and tasks catalog. Include a fresh build and an edit starting from a verified source snapshot. Save exact prompts, starting project archives, engine source fingerprints, and versioned acceptance scenarios. Choose role-specific checks with an observable product behavior or test tied to each role's contribution. [Product methodology](METHODOLOGY.md)
3. Record the candidate platform commit, provider, exact model and fallback policy, worker image ID, SDK identity, pricing revision, common run budgets, and repetition count. Use the same settings for both execution modes. Use fresh disposable project copies for each run and measure every scheduled repetition, including failures, cancellations, and timeouts.
4. Freeze the files using the command below. Use the resulting manifest hash on every sample. Keep artifacts under one working directory and preserve that directory when verifying evidence later. Pass existing files as artifacts using their original paths and SHA-256 digests.

```sh
node --import tsx/esm scripts/qualify-paid-teams.ts freeze c09.json plan.json manifest.json
node --import tsx/esm scripts/qualify-paid-teams.ts baseline manifest.json single-runs.json baseline.json
node --import tsx/esm scripts/qualify-paid-teams.ts compare manifest.json matched-runs.json pro pro-report.json
node --import tsx/esm scripts/qualify-paid-teams.ts compare manifest.json matched-runs.json both comparison.json
node --import tsx/esm scripts/qualify-paid-teams.ts release manifest.json matched-runs.json drill.json release-report.json
```

Create the evidence input JSON from the observed test, runtime, and billing outputs. The CLI reads files and verifies hashes. Attach original deployment, generation, billing, and sign-off artifacts so the reviewer can verify the recorded observations. Keep credentials, customer data, and private configuration out of the evidence bundle.

| Input | Fields |
| --- | --- |
| C09 sign-off | `revision`, `signedBy`, `signedAt` and `checks` with artifacts for `typecheck`, `lint`, `frontendTests`, `serverTests`, `productionBuild`, `customerJourney`, `deviceEvidence`, `knownLimitations` |
| Plan | `candidateRevision`, `environment` with `provider`, `model`, `fallbackPolicy`, `sandboxImageId`, `flutterVersion`, `pricingRevision`, `budget` with `maxWallMs`, `maxModelCalls`, `maxCostUsdMicros`, `repetitions`, `cases`, `roles` |
| Frozen case | `id`, literal `brief`, engine `baseRevision`, archive `source` artifact, and `checks` entries with `id` and `test` artifact |
| Frozen role | `id`, `tier` of `pro` or `team`, and a designated acceptance `caseId` and `checkId` |
| Sample array | Each run supplies `manifestSha256`, `platformRevision`, `caseId`, `repetition` starting at 1, `mode`, unique `runId`, terminal `status`, UTC `startedAt` and `finishedAt`, `baseRevision`, observed `environment` and `budget`, `modelCalls`, `costUsdMicros`, `usageReconciled`, `roles`, `checks`, and its own run `evidence` artifact |
| Successful sample | Supply `outputRevision` and `verifiedRevision` from runtime verification. Each acceptance observation supplies `id`, `sourceRevision`, `passed`, and an `evidence` artifact from the resulting preview or test. |
| Role observation | In `roleChecks`, supply `role`, winning `attemptId`, the designated `checkId`, `sourceRevision`, `passed`, and an `evidence` artifact that binds that attempt's contribution to the observed check. |
| Artifact reference | `path` relative to the working directory or an absolute path, and `sha256` lowercase hex |
| Capacity and rollback | The `Drill` interface defines the input format and recorded timeline fields. [Drill format](../../scripts/paid-team-evidence.ts) |

## Compare the A07 pilot

Run the A01 single engineer on the signed core revision and the paid pilot on the candidate revision. Preserve source fingerprints from the same frozen starting archives. Use the existing product benchmark for fixed single-engine runs where its inputs match the manifest, or run the single engine and team through the same disposable test environment. Independent acceptance should inspect the delivered preview and exercise the frozen workflows.

Combine the single and team sample arrays for `compare`. The report exposes scheduled and attempted runs, full-acceptance rate, p50/p95 elapsed time including failures, and total reconciled cost divided by successful builds. Use null costs for provider outcomes that have not reconciled. Do not derive paid usage from token estimates or drop failed runs. An incomplete cohort exits with code 3 and retains its report. Invalid evidence exits with code 2. Output files are created once and must use new filenames for subsequent comparisons.

Qualify a role only when its designated case has passed its role check in every frozen repetition. Grow the Pro roster up to ten roles and the combined Team roster toward twenty using those outcomes. Role count and worker concurrency are independent. Use the passing cohort and its sample counts as evidence for the release reviewer.

## Measure A08 capacity

1. Stage the candidate with a controlled paid Team cohort. Use the same persistent scheduler and metering setup intended for the pilot. Set `FLUTTERFORGE_PAID_TEAMS_MAX_WORKERS=4` in the qualification environment. Keep the default of two workers outside that environment pending A08. Record global and tenant limits, environment identity, run and attempt timelines, and usage reconciliation.
2. Start overlapping builds in different tenants. Hold one build at four active workers while a second tenant has an active worker. Submit enough work to exercise the global and tenant limits and record submission and first-dispatch times.
3. Cancel a run with an active worker. Confirm no new worker starts for that run after cancellation, every attempt settles, and metering explains the resulting charges or releases. Preserve per-attempt status and timeline evidence. Also exercise cancellation while queued and repeat with a scheduler restart to confirm durable recovery.
4. Record the supported worker limit and queue-wait percentiles. A SQLite single-host run supports claims about that observed host. Multi-host production throughput requires a corresponding deployment test.

## Perform A09 rollback

1. Deploy the verified checkout subscription migration and check that the authoritative Supabase subscriptions match verified provider captures. Set `FLUTTERFORGE_PAID_TEAMS_BETA_TENANTS` to the exact comma-separated tenant IDs and `FLUTTERFORGE_PAID_TEAMS_ENABLED=true` in the candidate environment after the required pilot checks pass. Configure `FLUTTERFORGE_PAID_TEAMS_PAUSE_FILE` with an absolute path controlled by the operator. Check that an eligible paid beta caller can start a team run and callers outside the cohort are refused at the server.
2. Start a paid run and keep its run identity and original admission decision. Create the configured pause file on every service host or through the shared volume while the run is active. Check with a fresh direct API request that new team runs are rejected during the drain.
3. Watch the active run settle and confirm existing progress and cancellation access remain available to its owner. Test the single-engineer path through verification and preview during or after the drain.
4. Compare provider usage and the billing ledger across the switch. Confirm settled attempt totals, zero abandoned reservations and zero duplicate charges. Keep the direct API results and reconciled ledger in the drill artifact.
5. Have the release owner review the comparison, role evidence and drill artifacts. Keep the pause file in place until the reviewer records the approved cohort, supported worker counts and approved roles. Remove it to resume the approved pilot. To end the pilot, set `FLUTTERFORGE_PAID_TEAMS_ENABLED=false` in the deployment configuration.

The checklist remains open for live runs, exact observed metrics, and reviewer sign-off. Local scheduler and metering tests provide regression coverage for the release candidate's behavior.

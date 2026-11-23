# FlutterForge product benchmark

Preflight: **passed**

| Case | Initial build | Follow-up | Restore | Features passed | Visual | Overall |
| --- | --- | --- | --- | --- | --- | --- |
| booking | fail | not_run | not_run | 0/6 | not_run | fail |
| inventory | fail | not_run | not_run | 0/5 | not_run | fail |
| dashboard | fail | not_run | not_run | 0/5 | not_run | fail |
| ecommerce | fail | not_run | not_run | 0/5 | not_run | fail |
| tasks | fail | not_run | not_run | 0/6 | not_run | fail |

## Measurements

- Initial builds: 0/5 attempted; 0 not run.
- Follow-ups: 0/0 attempted; 5 not run.
- Restores: 0/0 attempted; 5 not run.
- All-stage latency: p50 13 ms; p95 300146 ms; n=5.
- Measured tokens: 535711. Provider-billed cost remains unknown unless reconciled separately.
- Release evidence sufficient: **no**.

## Advisory source quality

- booking: 75/100 (fail); artifact booking/initial-source-quality.json.
- inventory: 79/100 (fail); artifact inventory/initial-source-quality.json.
- dashboard: 78/100 (fail); artifact dashboard/initial-source-quality.json.
- ecommerce: 78/100 (fail); artifact ecommerce/initial-source-quality.json.
- tasks: 78/100 (fail); artifact tasks/initial-source-quality.json.

These scores are deterministic source heuristics and do not establish feature completeness or rendered visual quality.

## Proposed release gates

At least 50 initial attempts; initial success ≥90%; follow-up success ≥95%; restore success 100%; every required feature and visual check observed and passed. Failed and cancelled attempts remain in the denominator. These targets are goals, not measured Lovable statistics.

Rates use attempted stages and show unexecuted counts separately. A five-case smoke run is not evidence of production reliability. p50/p95 use nearest-rank across all attempted stages, including failures; small samples are descriptive only. No Lovable comparative run was performed.

Generated widget tests and HTTP serving do not prove product behaviors or visual quality. Exact source revisions, state, events and command evidence are retained in the run directory.

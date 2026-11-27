# FlutterForge product benchmark

Preflight: **failed** — Command failed: docker info --format {{.ServerVersion}} permission denied while trying to connect to the docker API at unix:///Users/ulavayyak/.colima/default/docker.sock 

| Case | Initial build | Follow-up | Restore | Features passed | Visual | Overall |
| --- | --- | --- | --- | --- | --- | --- |
| booking | not_run | not_run | not_run | 0/6 | not_run | not_run |
| inventory | not_run | not_run | not_run | 0/5 | not_run | not_run |
| dashboard | not_run | not_run | not_run | 0/5 | not_run | not_run |
| ecommerce | not_run | not_run | not_run | 0/5 | not_run | not_run |
| tasks | not_run | not_run | not_run | 0/6 | not_run | not_run |

## Measurements

- Initial builds: 0/0 attempted; 5 not run.
- Follow-ups: 0/0 attempted; 5 not run.
- Restores: 0/0 attempted; 5 not run.
- All-stage latency: p50 unknown ms; p95 unknown ms; n=0.
- Measured tokens: 0. Provider-billed cost remains unknown unless reconciled separately.
- Release evidence sufficient: **no**.

## Advisory source quality

No static scorecards produced.

These scores are deterministic source heuristics and do not establish feature completeness or rendered visual quality.

## Proposed release gates

At least 50 initial attempts; initial success ≥90%; follow-up success ≥95%; restore success 100%; every required feature and visual check observed and passed. Failed and cancelled attempts remain in the denominator. These targets are goals, not measured Lovable statistics.

Rates use attempted stages and show unexecuted counts separately. A five-case smoke run is not evidence of production reliability. p50/p95 use nearest-rank across all attempted stages, including failures; small samples are descriptive only. No Lovable comparative run was performed.

Generated widget tests and HTTP serving do not prove product behaviors or visual quality. Exact source revisions, state, events and command evidence are retained in the run directory.

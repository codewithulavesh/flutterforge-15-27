# Engine admission benchmark

Recorded 2026-11-20T21:38:57.713Z. Result: **PASS**.

Single host, one Node process, four independent SQLite connections, 20 simultaneous async claims per burst. No model calls, Flutter builds, browser work or multi-host scheduling.

Global capacity 4; per-tenant capacity 2. Claims stay held throughout each burst, then release.

| Burst | Requests | Admitted | Rejected | p50 ms | p95 ms | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| global-capacity | 20 | 4 | 16 | 1.648 | 1.959 | PASS |
| tenant-isolation | 20 | 2 | 18 | 0.637 | 0.905 | PASS |
| after-release | 20 | 4 | 16 | 1.349 | 1.941 | PASS |

Simulated expired-owner fencing: PASS. Final active claims: 0.

Small deterministic overload/correctness workload. Latency percentiles are descriptive for this local sample, not a production capacity or generation-throughput SLO.

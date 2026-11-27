# Core qualification, 27 November 2026

Tested the local macOS working tree based on c91ee15 with Node 26.3.0. The inventory benchmark selected OpenRouter model nvidia/nemotron-3.5-lightning:free with a 600,000 ms stage ceiling and 30 model-call limit. Preflight took 115 ms. Docker denied access to the Colima socket before worker creation or provider calls. Generation, preview, editing, restore and export remain unverified. The [benchmark report](inventory.md) includes catalog rows for four unselected cases.

| Check | Observation |
| --- | --- |
| Frontend typecheck and production build | Passed. Vite reported large chunks. |
| Frontend tests | 216 passed across 35 files. |
| Server verification fixture | Removed the npx/tsx launcher from the executable Flutter and Dart test doubles. All four verification cases passed using Node directly. |
| Integration test startup | Two HTTP fixtures now reject startup on listen errors. A direct local bind check returned EPERM. |
| Repository lint | 52 errors and 25 warnings on the baseline working tree. |

Repeat the live inventory run with an accessible isolated worker and the server integration suite with loopback networking. Run the complete customer journey on the same release candidate before marking C01 or C09 complete.
ℹ tests 701
ℹ pass 670
ℹ fail 30
ℹ skipped 1

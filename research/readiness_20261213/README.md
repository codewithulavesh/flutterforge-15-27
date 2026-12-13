# Fresh readiness run, 13 December 2026

Commands: npm run typecheck; npm run test:frontend; npm run test:server; npm run build; node --import tsx/esm research/study/contrast.ts; node --import tsx/esm research/study/audit.ts; ./node_modules/.bin/vitest run --config research/study/vitest.external.config.ts.

Recompute fresh source consistency with python3 research/readiness_20261213/summarize.py. Raw outputs and logs accompany this file. This is an author-assisted replication, not independent replication.

Results: 1500 timed emissions; 300 audited outputs; zero mismatched historical digests; full/name coverage 136/100; zero structural issues. Frontend 255 passed; server 778 passed, 31 failed, 2 skipped. Typecheck and production web build passed. Independent ZIP readback passed.

Infrastructure: ollama serve returned `listen tcp 127.0.0.1:11434: bind: operation not permitted`; existing endpoint was unreachable. Flutter launcher failed to write SDK cache files. No fresh model or Flutter application results exist for this run. Do not infer model performance from infrastructure failures.

Bibliographic corrections: Design2Code now cites its NAACL 2025 publication (six authors and DOI 10.18653/v1/2025.naacl-long.199), verified against https://aclanthology.org/2025.naacl-long.199/ . The Oracle Problem survey was missing Shin Yoo, verified against https://discovery.ucl.ac.uk/id/eprint/1471263/ . CodeBLEU and ChatDev metadata were checked against their arXiv records. Full reference-by-reference validation remains incomplete.

Outstanding: unrestricted execution of the agentic pilot and task-specific acceptance tests; public ORCID verification; current template download comparison; every author's approval; official handwritten agreement. Do not label this package fully publication-ready.

## Repeated live-execution attempt

The follow-up attempt remains infrastructure-blocked. Exact commands, exit codes and errors are in blocked_preflight_retry.json. Zero model trials and zero Flutter builds completed. The manuscript already reports these restrictions; no empirical claim was changed.

Run `python3 research/readiness_20261213/run_local_pilot.py` in an unrestricted local Terminal after starting Ollama with qwen3.5:4b installed and Docker running. It records the model digest, source hashes, a six-task exploratory protocol and runtime outputs in a new timestamped folder. The runner has been syntax-checked, not executed end to end. Completed results must be audited before manuscript integration.

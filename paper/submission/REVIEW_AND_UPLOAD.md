# Submission review, 13 December 2026

## Corrected
- Added the required closest-research URL (EvalPlus) to the cover letter.
- Reworded the cover letter to distinguish predicate inspection from observed false positives.
- Shortened inflated/repetitive prose and narrowed the abstract's unsupported generalization about existing benchmarks.
- Fixed the appendix counter contract to include the second decrement described in the body. It remains unexecuted and requires a UI adapter.
- Documented independent ZIP extraction in Methods.
- Replaced blanket suppression of LaTeX counter creation with a guard for existing counters.
- Corrected checklist keyword and appendix inconsistencies.
- Assembled source and replication archives with SHA-256 manifests.

## Scientific limitations that editing cannot remove
The main experiment evaluates a deterministic compiler, not model or multi-agent effectiveness. The four selected projects cannot establish a population success rate. Lexical coverage is not functional correctness. Both evaluator suites rejected the retained projects; hypothetical oracle false positives are based on inspection, not a completed adversarial experiment. There is no matched competitor comparison, developer study or mobile-target evaluation. Historical builds were not rerun during this editorial review. Stronger agent-performance claims require new experiments.

## Evidence checked
Recomputed retained statistics: 150 tasks, 30 families, 1,500 timings, 300 audits, 136/150 versus 100/150, difference 0.24, family-bootstrap interval [0.1555555556, 0.3237410072]. Recorded export totals: 24 archives and 666 comparisons. Recalculation confirms record consistency, not independent data collection.

## Required author actions
1. Obtain approval of this revision from every coauthor and verify names, institutional emails, affiliations, contributions, funding, conflicts and originality. Existing declarations are author statements.
2. Check that all ORCID records publicly show name and affiliation; this was not verified here.
3. Download https://www.e-informatyka.pl/attach/e-Informatica/AuthorsAgreement.pdf, enter the exact manuscript title and all five authors, print, sign by hand and scan. No signature is supplied. The official form could not be downloaded by the local command environment.
4. Upload the manuscript and signed agreement, enter the cover letter and all authors, and attach the replication ZIP. Source ZIP is also supplied.

The journal allows supplementary ZIPs without a public DOI. No code license was invented. Publication requires editorial review; this package is for initial submission, not an accepted final article.

Guide checked: https://www.e-informatyka.pl/einformatica/authors-guide/paper-requirements-and-recommendations/
The current template download could not be fetched. The supplied journal class is preserved; an exact comparison with the current downloadable class was not possible. References have not all been independently verified in this pass.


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

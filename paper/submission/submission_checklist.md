# Submission checklist

Manuscript: FlutterForge: Architecture and Exploratory Evaluation of a
Prompt-to-Flutter App Builder

Journal: e-Informatica Software Engineering Journal (EISEJ), 2026 template.

## Template and front matter

- [x] Official `einformatica.cls` (2026) used without layout modification.
- [x] Title, short title and running author head supplied.
- [x] Five authors supplied with names, institutional e-mails, affiliations and ORCIDs; corresponding author marked.
- [x] Seven-field structured abstract in the required order (Context, Gap, Objective, Method, Contributions, Limitations, Implications), below the 360-word limit.
- [x] Keywords supplied (7 terms).
- [x] Article history fields present (submitted 13 Dec. 2026; revised, accepted and published pending).
- [x] Data and code availability stated with `\Data` (no DOI repository established; no `\DataCode` entry invented).

## Body structure

- [x] 1 Introduction: problem statement, research objective, study context, contribution statement, paper structure.
- [x] 2 Related Work: FlutterFlow, Dreamflow, Nowa, Draftbit, Adalo and scientific literature.
- [x] 3 Methods: architecture, algorithms, research goal and questions, dataset, paired experiment, measures and statistics, executable probes, archive fidelity, oracle audit, replication, environment.
- [x] 4 Analysis: comparative experiments, quantitative results, performance measurements and statistical analysis.
- [x] 5 Discussion: answers to RQs, scientific significance, design implications, threats to validity.
- [x] 6 Conclusions and Further Works.
- [x] Figures and tables all referenced from the text.
- [x] Appendix includes task prompt, an unexecuted counter contract and audited predicates.

## Required declarations

- [x] Acknowledgment.
- [x] Funding ("no external funding").
- [x] Competing interests.
- [x] Data and code availability.
- [x] CRediT authorship contribution statement.
- [x] Declaration of generative AI and AI-assisted technologies.
- [x] Author information (printed in "Authors and affiliations").

## Bibliography

- [x] `IEEEtran_for_EI.bst` used unchanged.
- [x] 36 references cited in the text and present in `main.bbl`.
- [x] DOIs or stable URLs given where available.
- [x] No uncited entries in the compiled bibliography.

## Evidence and reproducibility

- [x] Fresh deterministic replication: 300/300 source digests match; 136 versus 100 lexical passes.
- [ ] Fresh end-to-end agent/Flutter run: blocked by local socket and SDK-cache permissions.
- [x] Quantitative claims trace to retained records (`research/study`, `research/bench`, `research/publication_20261213`).
- [x] Independent archive readback: 24 regenerated ZIPs validated with Python `zipfile` and Info-ZIP `unzip -t`; 0 CRC failures, 0 content mismatches in 666 comparisons, 0 extractor errors.
- [x] Acceptance suites executed on the four retained projects: v1 and v2 both rejected all four; the projects' own generated tests passed (19/19, 10/10, 20/20, 1/1).
- [x] Check roster executed on the four retained projects: overall scores 89-92, verdict fail in all four.
- [x] Evidence-scope table states which capabilities were evaluated, partly evaluated or only inspected.
- [x] Evaluated snapshot identified as commit `b127fefb42e8` plus working-tree contents.
- [x] Failed attempts and blocked tests retained and described.
- [x] Replication package described; benchmark licensed CC-BY-4.0.
- [x] No claim of a population success rate, agent superiority, security guarantee or productivity effect.

## Build

- [x] LuaLaTeX build completes with no errors: `lualatex`, `bibtex`, `lualatex` x2.
- [x] Output rebuilt from the current manuscript source.
- [x] Final build checked for overflow and unresolved references.

## Author actions required before upload

- [ ] Obtain every author's approval of this exact revision, contact details and CRediT roles. Approval statements in the letter are author attestations, not independently verified facts.
- [ ] Ensure every ORCID publicly displays the author's name and institutional affiliation.
- [ ] Print, complete, sign by hand and scan the official agreement: https://www.e-informatyka.pl/attach/e-Informatica/AuthorsAgreement.pdf . A declarations PDF does not replace this form.
- [ ] Confirm originality, exclusive submission, funding and competing-interest declarations.
- [ ] Upload manuscript PDF, signed agreement and supplementary replication ZIP; enter all five authors and the cover letter in Manuscript Central.

The journal permits a supplementary ZIP; a public DOI is recommended, not required for this route. Submission today does not mean publication today.

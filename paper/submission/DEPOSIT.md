# Preparing the public replication package

The manuscript currently states that no public DOI archive has been established.
That statement is true today. This file lists the exact steps to make it false
without inventing a DOI or a license.

## What to deposit

- `research/bench/tasks.json` (FlutterForgeBench v1.0.0, already CC-BY-4.0)
- `research/bench/make_tasks.py` and `research/bench/acceptance/`
- `research/study/` records: `contrast.jsonl`, `audit.jsonl`, `pairs.csv`,
  `stats.txt`, `export.json`, `external_zips/summary.json`
- `research/study/analyze.py`, `figures.py`, `export.test.ts`,
  `export_external.test.ts` and `vitest.external.config.ts`
- `paper/figures/` sources
- The evaluated source snapshot manifest (commit `b127fefb42e8` plus
  working-tree contents), or the full snapshot if its size and licenses permit
- This paper's `main.tex`, `references.bib` and `main.pdf`

Do not deposit `.env.local`, credentials, model keys, `.flutterforge/` runtime
caches or any generated workspace that contains secrets.

## Choose licenses before depositing

The author guide recommends a permissive open-source license for code and a
data license such as CC BY 4.0 or CC0 for data. The benchmark is already
CC-BY-4.0. The repository currently has no root `LICENSE` file, so this choice
must be made by the authors:

- code: MIT (recommended by the guide) or another approved license;
- data and measurement records: CC BY 4.0 or CC0;
- manuscript text and figures: the journal's publication license applies after
  acceptance.

## Deposit steps

1. Add the chosen `LICENSE` file(s) to the repository.
2. Make the repository public (Zenodo can only read public repositories).
3. In Zenodo, connect the repository under Profile -> GitHub and enable it.
4. Create a GitHub release for the exact evaluated version, for example
   `v1.0.0-evaluation`.
5. Publish the Zenodo record. Zenodo registers a version DOI and a
   concept DOI.
6. Replace the Data section of the manuscript with the version DOI, and add
   `\DataCode{Replication package (v1.0.0)}{https://doi.org/...}` to the
   article info box.
7. Recompile with `lualatex`, `bibtex`, `lualatex`, `lualatex`.

## Suggested metadata

- Title: FlutterForge replication package: prompt-to-Flutter app builder
  exploratory evaluation
- Creators: Ulavayya K. Karaguppi; Srushti Churamari; Shradha Takkekar;
  Vijeta Kotnikallamath; Sahana S. Bisalapur
- Keywords: Flutter, code generation, empirical software engineering,
  software testing, multi-agent systems
- Related identifier: the published article DOI, once assigned

## After the DOI exists

Update these files so that the package and the paper agree:

- `paper/main.tex` (`\Data` and optionally `\DataCode`)
- `paper/submission/declarations.md`
- `paper/submission/submission_checklist.md`
- `paper/README.md`

Until then, keep the honest statement that the package is available from the
corresponding author.

# FlutterForge paper package

This directory contains the e-Informatica Software Engineering Journal
manuscript for:

> FlutterForge: Architecture and Exploratory Evaluation of a
> Prompt-to-Flutter App Builder

## Contents

| Path | Purpose |
| --- | --- |
| `main.tex` | Complete manuscript source, using the journal's 2026 template |
| `references.bib` | Bibliography with DOI links where available |
| `main.pdf` | Compiled manuscript (26 pages) |
| `einformatica.cls`, `IEEEtran_for_EI.bst` | Unmodified journal template files |
| `EISEJ_logo.png`, `ISEJ_logo.png`, `ORCID.pdf` | Template assets |
| `figures/architecture.pdf` | Platform architecture: interactive engineer, multi-agent teams, checks, tools and worker |
| `figures/study_design.pdf` | Study design and evidence layers |
| `figures/contrast.pdf` | Paired term matches and emission-time distributions |
| `figures/make_architecture.py` | Source of the architecture figure |
| `figures/make_study_design.py` | Source of the study-design figure |
| `submission/` | Cover letter, declarations and submission checklist |

## Building

The template is designed for LuaLaTeX. With a TeX Live installation:

```sh
lualatex main.tex
bibtex main
lualatex main.tex
lualatex main.tex
```

The build was tested with LuaHBTeX 1.24.0 (TeX Live 2026) on macOS arm64.
The structured-abstract checker in the class reports 219 words, below the
360-word limit.

## Evidence provenance

The quantitative results in the manuscript come from the retained research
artifacts under `../research/`:

- Paired source experiment: `research/study/contrast.jsonl`,
  `research/study/audit.jsonl`, summarized in `research/study/pairs.csv`
  and `research/study/stats.txt`.
- Replication summary: `research/publication_20261213/results/summary.json`.
- Export measurements: `research/study/export.json`.
- Independent ZIP readback: `research/study/export_external.test.ts`,
  `research/study/external_zips/summary.json` (24 archives checked with
  Python `zipfile` and Info-ZIP `unzip -t`).
- Acceptance re-runs: `research/study/acceptance_eval/` (v2) and
  `research/study/acceptance_v1_eval/` (v1).
- Check-roster re-run: `research/study/check_roster_eval/`.
- Benchmark definition: `research/bench/tasks.json`
  (FlutterForgeBench v1.0.0, 150 tasks, 30 families), authored by the
  FlutterForge team with `research/bench/make_tasks.py`.

The evaluated snapshot is commit `b127fefb42e8` plus captured working-tree
contents; the commit alone is not sufficient to reproduce the study.

## Scope

The study is exploratory. It does not claim a population behavioral success
rate, agent superiority, a security guarantee or a developer-productivity
effect. The manuscript's Limitations and Threats to Validity sections state
where the evidence does not apply.

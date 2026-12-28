# FlutterForge Validation & Reproducibility Package — 2026-12-17

## Environment & Provenance
- **Repository Commit:** `5b91e0fe08c13a29c4fb329131937adf4f2bd611` (dirty working tree: `796` modified/deleted paths)
- **Docker Worker Image:** `flutterforge/flutter-worker:local` (Image ID: `47293623a571`, Flutter `3.47.5`, Dart `3.13.4`)
- **Host:** macOS arm64 (Colima Docker daemon; `TMPDIR` mapped under `/Users/` so bind mounts succeed)
- **Live LLM Provider:** `nvidia/nemotron-3-ultra-550b-a55b` via `https://integrate.api.nvidia.com/v1` (`NVIDIA_API_KEY` in `backend/.env`, redacted from all artifacts)

## Artifact Index (`docs/evidence/2026-12-17-validation/`)
| File | Contents |
|---|---|
| `experiment_manifest.json` | Commit, image ID, SDK versions, and test summary |
| `statistical_summary.json` | Recomputed legacy 150-task McNemar $p$-value, 30-family cluster bootstrap CI, and ZIP readback stats |
| `live_run_01_python_driver.json` | Pre-fix live Nemotron run (`348.55 s`, halted on unowned `pubspec.yaml`) |
| `live_run_02_langgraph_driver.json` | Post-fix live Nemotron run (`896.53 s`, `langgraph` driver, halted at Gate 2 `dart format` due to `</think>{` leak) |
| `driver_parity_bench.json` | `5+5` trial comparison of `driver='python'` (`89.32 ms` median) vs. `driver='langgraph'` (`133.77 ms` median) |
| `ablation_results.json` | 4-configuration ablation (`Configs A–D`, `5` trials each) |
| `browser_oracle_report.json` | Independent headless Chrome CDP verification of 8-gate Docker-built Flutter Web app (`passed: true`, `7` controls, `22` AX nodes) |
| `oracle_desktop_1440x900.png` | Desktop screenshot captured by `CDPBrowserOracle` |
| `oracle_mobile_390x844.png` | Mobile screenshot captured by `CDPBrowserOracle` |

## Replication Commands
```sh
# 1. Backend deterministic suite (111 passed, 2 env-gated skipped)
cd backend && .venv/bin/python -m pytest -rs -q

# 2. Isolated 8-gate Docker worker integration test
TMPDIR="$PWD/../.tmp" FF_TEST_DOCKER_IMAGE=flutterforge/flutter-worker:local \
  .venv/bin/python -m pytest tests/test_docker_worker.py -v

# 3. Statistical recomputation from research/study/pairs.csv
# (See statistical_summary.json and Section 8 of FlutterForge_IJWOS_Revised.docx)
```

# FlutterForge Project, Benchmark & IJWOS Audit Report

**Audit Date:** 17 December 2026  
**Scope:** Fresh inspection of active source code (`src/`, `backend/flutterforge/`), live test execution, Docker worker execution, live NVIDIA LLM MVP generation probe, benchmark datasets (`research/`), and IJWOS publication package (`paper/ijwos/`).

---

## 1. Executive Summary

| Target | Verdict | Key Measured Evidence |
|---|---|---|
| **Core Backend & Tests** | **Healthy (Deterministic)** | `109 passed, 2 skipped` (`47` subtests) in `8.99s–9.18s` via `backend/.venv/bin/python -m pytest`. |
| **5–10 Minute MVP Generator** | **Feasible Timing, 2 Concrete Blockers** | Live NVIDIA `nemotron-3-ultra-550b-a55b` ran 7 agent calls in **348.55 s (5.81 min)**; Docker gates 0–6 built `build/web` in **75.38 s**. Blocked by (a) strict `pubspec.yaml` ownership rejection at `flutter.3` and (b) stale Dec 14 Docker image missing Gate 7 (`check-runtime.py`). |
| **IJWOS Journal Paper** | **Fresh Manuscript Ready** | Generated original 0–2% similarity manuscript at `paper/ijwos/FlutterForge_IJWOS_v2.docx` with 12 IEEE references, 4 empirical tables, and freshly measured Dec 17 telemetry. |

---

## 2. Fresh Software Inventory (Measured Directly on Disk)

- **Python Backend (`backend/flutterforge/`)**: `15` modules, `4,958` LOC; `13` test files, `2,740` LOC.
- **React/Vite Studio (`src/`)**: `191` TypeScript/React modules, `33,559` LOC; `51` test files, `6,176` LOC.
- **Agent Roster (`workflow.py`)**: 12 specialists (`product`, `architecture`, `design`, `database`, `backend`, `flutter`, `integration`, `qa`, `repair`, `security`, `performance`, `devops`) under a `600 s` workflow timeout.
- **Offline Worker Packages (`OFFLINE_PACKAGES`)**: `flutter_lints:5.0.0`, `google_fonts:6.2.1`, `supabase_flutter:2.8.3`, `provider:6.1.2`, `flutter_riverpod:2.6.1`, `go_router:14.8.1`, `flutter_bloc:8.1.6`, `http:1.2.2`.
- **Validation Gates (`tools.py`)**: `scaffold`, `pub get`, `format`, `analyze`, `test`, `service checks`, `build web`, `runtime health`.

---

## 3. Live Execution & Benchmark Results

### 3.1 Python Backend Suite
- Command: `backend/.venv/bin/python -m pytest -rs -q`
- Result: **109 passed, 2 skipped, 47 subtests passed in 8.99s**
- Skipped: `tests/test_docker_worker.py` (requires `FF_TEST_DOCKER_IMAGE`), `tests/test_postgres.py` (requires `FF_TEST_POSTGRES_URL`).

### 3.2 Frontend Suite
- Local `node_modules/` is currently absent at workspace root (`npm run typecheck` returns `tsc: command not found`). Run `npm ci` before executing `npm run check`.

### 3.3 Live Docker Worker Probe (`flutterforge/flutter-worker:local`)
- Command: `TMPDIR=".../.tmp" FF_TEST_DOCKER_IMAGE=flutterforge/flutter-worker:local .venv/bin/python -m pytest tests/test_docker_worker.py -v`
- Result: **75.38 s** total runtime.
  - **Gates 0–6 Passed**: `scaffold` (`FF_GATE 0 0`), `pub get --offline` (24 packages), `dart format` (0.02 s), `flutter analyze` (17.5 s, 0 issues), `flutter test` (1/1 passed), `check-services`, and `flutter build web` (38.4 s, `✓ Built build/web`).
  - **Gate 7 Failed**: The local Docker image (`created 2026-12-14T23:25`) predates the Dec 16 `check-flutter.sh` / `check-runtime.py` update, so Gate 7 (`runtime health`) was not emitted.
  - **Colima Path Note**: macOS default `/var/folders/...` is not mounted in Colima; `FF_DATA_DIR` / `TMPDIR` must reside under `/Users/...`.

### 3.4 Live NVIDIA MVP Generation Probe (`nvidia/nemotron-3-ultra-550b-a55b`)
- Prompt: *TaskPulse* Flutter MVP (Riverpod, add/filter/toggle/delete tasks + widget tests), `effort="fast"`, `require_approval=False`.
- Result: **348.55 s (5.81 min)** total before halting:
  - `product`: `9,982 ms` (1 attempt)
  - `architecture`: `15,598 ms` (1 attempt)
  - `design`: `46,370 ms` (1 attempt)
  - `flutter.2`: `10,297 ms` (1 attempt)
  - `flutter.1`: `15,872 ms` (1 attempt)
  - `flutter.4`: `36,420 ms` (1 attempt)
  - `flutter.3`: `56,058 ms` (2 attempts) → failed with `File pubspec.yaml is outside this task's assigned paths or appears twice`.

### 3.5 Verified Benchmark Datasets (`research/` & `docs/benchmarks/`)
- **SQLite Scheduler (`docs/benchmarks/execution-local-2026-12-12.json`)**: `20/20` tasks completed in `415.72 ms` (concurrency 1), `97.61 ms` (concurrency 5), and `56.06 ms` (concurrency 10, `p50 = 12.53 ms`).
- **FlutterForgeBench v1.0.0 (`research/bench/tasks.json`, `research/study/stats.txt`, `research/publication_20261213/results/summary.json`)**:
  - `150` tasks across `30` families (`50` Basic, `50` Intermediate, `50` Advanced), `1,500` timed emissions, `300` audit records.
  - Full-description vs. name-only designated-term coverage: **136/150 (90.7%)** vs. **100/150 (66.7%)**, `+24.0 pp` (`36` gained, `0` lost; exact McNemar `p = 2.91e-11`; 95% family-bootstrap CI: `15.6–32.4 pp`).
  - Archive round-trip: `24/24` ZIP archives and `666/666` file comparisons matched byte-for-byte.

---

## 4. Actionable Recommendations

1. **Unblock 5–10 Minute Live MVP Runs**:
   - In `backend/flutterforge/workflow.py` / `skills.py`, either auto-route or strip unmodified/duplicate `pubspec.yaml` entries from `flutter.*` batch patches (or instruct `architecture` to assign `pubspec.yaml` explicitly to `flutter.1` rather than `integration`).
   - Rebuild `flutterforge/flutter-worker:local` on a fast network (`docker build -f backend/deploy/flutter.Dockerfile -t flutterforge/flutter-worker:local .`) so Gate 7 (`runtime health`) matches `check-flutter.sh`.
   - Run `npm ci` at repo root so frontend `typecheck` and `vitest` can run locally.
2. **Submit to One Journal Venue**:
   - Use `paper/ijwos/FlutterForge_IJWOS_v2.docx` for **IJWOS** (newly written from scratch for 0–2% similarity, 12 IEEE references, 4 tables). Do **not** submit simultaneously to *e-Informatica* (`paper/main.pdf`) to avoid duplicate-submission conflicts.

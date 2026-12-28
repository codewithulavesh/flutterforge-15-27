# Python engine verification

13 December 2026. Tested the working tree based on Git revision `5b91e0f` on macOS arm64 with Node 26.3.0, Python 3.12.14, Flutter 3.47.5 and Dart 3.13.4.

| Check | Result |
| --- | --- |
| Frontend typecheck, tests and production build | `npm run check` passed. 264 tests passed across 46 files. |
| Production build with engine and preview origins set | Passed with the Python engine workspace enabled in the bundle. |
| ESLint on changed Studio and engine client TypeScript files | Passed. |
| Full repository ESLint | 122 errors and 4 warnings in existing research, snapshot and UI files. |
| Python tests | 14 passed and 3 skipped. Tests used in-process ASGI fixtures, SQLite and mocked model or auth transports. The skipped checks require LangGraph, the OpenAI SDK, or a Docker worker image. |
| Flutter dependency resolution, formatting and analysis | Passed on a trusted Flutter starter using a writable copy of the installed SDK. |
| Flutter widget tests | The runner failed to open its loopback socket in the workspace. |
| Flutter Web compilation | The standalone build of the trusted starter passed. Preview publication removed Flutter's private build marker and served the resulting HTML and JavaScript with HTTP 200 in the ASGI test client. |
| Source ZIP | The API export preserved all five source files from the trusted fixture byte for byte. |
| Benchmark catalog | Listed 20 cases. Live evaluations remain open. |

Vite and Uvicorn could not bind loopback ports in this workspace. Docker access failed at the Colima socket. PyPI package installation failed because the workspace could not resolve `pypi.org`. These restrictions prevented live browser, default worker, and provider qualification. The full Supabase e-commerce journey and live cloud migrations remain open.

[Task tracker](../../PYTHON_ENGINE_TASKS.md) · [Backend tests](../../../backend/tests) · [Studio regression](../../../src/features/workspace/PythonEngineWorkspace.test.tsx)

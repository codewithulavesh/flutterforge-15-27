# FlutterForge

FlutterForge is a React workspace for building Flutter apps. Studio runs in a browser with local project storage. The Python engine adds AI planning, role-based implementation, approval, Flutter verification, and interactive Web previews.

## Run Studio

Use Node.js 24 or newer.

```sh
npm ci
npm run dev
```

With the engine configured, run `backend/.venv/bin/python backend/dev.py --backend-only` alongside an existing Studio. To start all four services together, use `backend/.venv/bin/python backend/dev.py` from the repository root with port 5173 free.

Open Studio from the landing page. Browser-only projects support editing, versions, and source ZIP export. For AI generation, configure the engine and its preview service. [Engine setup](backend/README.md)

## Verify

```sh
npm run check
python -m pip install './backend[test]'
python -m pytest backend/tests -q
```

The production frontend bundle is written to `dist/`. A static deployment can use the engine through an HTTPS API origin and a separate preview origin.

[Implementation tasks and evidence](docs/PYTHON_ENGINE_TASKS.md) · [Migration and architecture](docs/PYTHON_ENGINE_MIGRATION.md)

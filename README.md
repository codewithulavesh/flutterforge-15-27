# FlutterForge

AI-assisted Flutter development workspace with a React frontend, a Node.js platform server, an isolated Flutter worker, and an Electron desktop shell.

The current implementation and remaining delivery gaps are recorded in [the platform inventory](docs/PLATFORM_ROADMAP.md). Read [Chat mode enforcement and acceptance evidence](docs/CHAT_MODE.md) before treating a capability as production verified.

## Quick start

Use Node.js 24 or newer.

```sh
npm ci
cp .env.local.example .env.local
npm run dev:server
```

In a second terminal:

```sh
npm run dev
```

Configure the server-side provider credentials in `.env.local`. Real generation and verification require a running Docker daemon and the Flutter worker image:

```sh
npm run sandbox:build
```

The frontend starts on Vite's available development port; the server defaults to `127.0.0.1:8787`. Supabase configuration is required for the corresponding account and persistence flows. Environment options are documented in `.env.local.example`.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/` | React application, workspace UI, client state and API clients |
| `server/` | HTTP server, platform engine, authorization, persistence and tools |
| `server/test/` | Backend tests |
| `scripts/` | Build, development, verification and maintenance commands |
| `scripts/acceptance/` | Live Flutter/preview acceptance utilities |
| `sandbox/` | Isolated Flutter worker image and entrypoint |
| `electron/` | Desktop application shell |
| `public/` | Application static assets |
| `build/` | Electron packaging assets; this is source material, not disposable output |
| `supabase/` | Database migrations and hosted functions |
| `deploy/` | Self-hosting configuration and operator instructions |
| `preview-infra/` | Separate preview-service infrastructure |
| `docs/` | Architecture, guides, reports, and retained validation evidence |
| `design/` | Original artwork and generation prompts; runtime assets live in `public/` |
| `.flutterforge/` | Ignored local project data, databases, checkpoints and worker caches |

Keep tool configuration and Docker Compose entry points at the root. Keep generated output out of source control. Tests that exercise frontend components remain beside their implementations.

## Validation

```sh
npm run typecheck
npm run test:frontend
npm run build
npm run build:server
npm run test:server
```

Live acceptance uses actual services and may incur provider usage:

```sh
npm run engine:e2e
npm run acceptance:visual
```

Benchmark commands and release targets are documented in [the benchmark methodology](docs/benchmarks/METHODOLOGY.md). The [recorded baseline](docs/benchmarks/results/2026-11-21/README.md) includes unsuccessful live attempts; it does not establish production parity.

```sh
npm run benchmark:products -- --catalog
npm run benchmark:admission -- --out /tmp/flutterforge-admission-report
```

The preview probes in `scripts/acceptance/` require a running backend. Automated unit tests and live acceptance provide different evidence; a passing mocked test does not establish successful app generation.

## Cleanup

Inspect the proposed cleanup first:

```sh
npm run clean
npm run clean -- --runtime-caches
```

Apply a reviewed cleanup:

```sh
npm run clean -- --apply
npm run clean -- --runtime-caches --apply
```

Stop local servers and workers before removing runtime caches. The runtime option removes copied worker SDKs, dependency caches and Flutter build intermediates. The next build recreates them and takes longer. Source, databases, checkpoints, retained logs, deployed previews, `.env.local`, dependencies and the packaging icon are preserved.

`dist/` and `dist-server/` are recreated by the build commands. Run those commands before using a packaged or production server after cleanup. `node_modules/` remains installed for development; `npm ci` recreates it when needed.

## Deployment and further documentation

See [the documentation index](docs/README.md), [self-hosting Compose configuration](docker-compose.selfhost.yml), and [the sandbox guide](sandbox/README.md). Self-hosting configuration must be reviewed for the operator's authentication, secrets, storage, network and preview routing requirements before public exposure.

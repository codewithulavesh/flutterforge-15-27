# Repository maintenance

The repository keeps application code in `src/`, platform code in `server/`, deployment assets in `deploy/`, and documentation in `docs/`. Root configuration files remain at their conventional paths so Vite, TypeScript, Docker and Electron continue to find them.

## Generated files

`npm run clean` prints a list of reproducible output and caches. Add `--apply` to remove them. It retains installed dependencies and all local environment configuration.

`npm run clean -- --runtime-caches` additionally inspects `.flutterforge/` for copied worker SDKs, Dart tooling caches and Flutter project build output. Stop servers and workers first, inspect the list, then add `--apply`. It preserves generated project source, lockfiles, SQLite databases and sidecars, checkpoints, artifacts, logs and hosted preview directories. A subsequent worker invocation recreates its SDK copy and package cache.

Never use a broad `git clean -fdx` here: ignored files include credentials and persistent project data. Do not delete `build/`; it contains the Electron application icon. Do not delete lockfiles to resolve dependency changes.

## Supporting material

- `scripts/acceptance/minimal-preview.ts` and `preview.ts` are existing backend probes moved into the acceptance directory.
- `scripts/acceptance/visual-editor.ts` preserves the live visual-editor utility previously stored under ignored runtime data. Run it with `npm run acceptance:visual`.
- `docs/architecture/project-tree.html` preserves the standalone root project map.
- `docs/reference/legacy-setup.md` preserves the previous README. The new root README provides current navigation without deleting those historical instructions.
- Validation logs remain under `docs/evidence/`; they are intentional review artifacts, not temporary build logs.

Before adding a top-level directory, identify its owner and lifecycle. Keep generated files ignored and document commands that recreate them. Avoid moving application modules for appearance alone: import paths, test discovery and packaging must remain valid.

## Supporting-file locations

- `docs/design/PUBLIC_IDENTITY.md` contains the current identity and design workflow; `docs/DESIGN.md` retains the earlier public-site reference.
- `docs/MCP.md` documents agent capabilities and MCP setup.
- `docs/reports/` holds the final project report; `docs/reports/backups/` preserves its editing checkpoints.
- `docs/evidence/2026-11-29-design/premium-audit.json` retains the design audit. Paths inside audit records are relative to the repository root.
- `design/originals/` contains source artwork, including `generated/` with generation prompts. Optimized application assets stay in `public/`. Original artwork is excluded from Docker build contexts.
- `release/` contains packaged desktop applications and is preserved by routine cleanup.

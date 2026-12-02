# Local desktop production release

Current decision: run the engine and workspace on the user's computer. AWS and hosted-engine deployment are cancelled. Older-version compatibility is outside this release scope.

## Implemented

- The packaged application starts its bundled Node engine on 127.0.0.1:17878.
- Desktop builds include compiled server code and production dependencies; no hosted URL is required.
- The local engine stores its workspace/database under the application's user-data directory.
- Renderer navigation and IPC use exact origin checks. Packaged builds do not trust the development origin.
- Credential writes require OS encryption rather than falling back to plaintext.
- Startup timeout terminates the owned child process; startup logs are bounded.
- Release commands require code signing. macOS releases additionally require notarization credentials.

## Meaning of local

Engine orchestration, project source and Flutter workers run on the computer. Docker and the Flutter worker image are required. External model APIs and Supabase login/project metadata still require network access. A completely offline account/project catalog and a local model adapter are separate unfinished work.

The engine is included in the desktop package and is inspectable. Signing establishes publisher identity and detects modification; it does not prevent reverse engineering.

## Release validation

Run typecheck, server build, desktop trust tests and frontend store tests, then build and launch the packaged application. Verify startup, source editing, generation, preview, export, restart persistence and shutdown with no orphan process.

The existing Electron 42.11.16 packaged runtime was directly checked: Node 24.19.0 and node:sqlite are available. The development Electron dependency is older; use the packaged runtime for release acceptance.

## Remaining public-release gates

- Verify real provider generation and Docker preview through the packaged app.
- Configure Apple/Windows signing identities and validate signed installers on clean machines. This host currently has no valid code-signing identities.
- Native macOS/Windows package-verification CI is defined in `.github/workflows/desktop.yml`; it has not been run remotely. Add signed release CI and update distribution with protected signing credentials.
- Review local API authorization, backup/restore, crash recovery and account/project behavior.
- Confirmed scope: online model providers and Supabase login remain; fully offline AI/login are not required.

The unused cloud gateway source remains available for a future hosted mode but is excluded from the local package.

## Local packaged acceptance — 2026-12-01

`npm run build:desktop` produced the macOS arm64 app successfully. The packaged smoke launch reported `isDev: false`, two React root children, available desktop/QA/vault bridges and a healthy engine at `http://127.0.0.1:17878`. The process exited with code 0. Screenshot: `/tmp/flutterforge-local-desktop-smoke.png`. The engine listener was checked after shutdown. This is startup acceptance, not real generation/export or signing acceptance.

Checks passed: frontend typecheck, server compilation, 6 desktop tests, 6 focused frontend tests, and 38 gateway/hosted-auth configuration tests. The hosted checks remain defense-in-depth for optional server use; no cloud deployment was made.

## Update notification

The desktop checks the public GitHub repository `codewithulavesh/flutterforge-15-27` for its latest stable release at startup, hourly and after reconnecting. A newer numeric `vMAJOR.MINOR.PATCH` tag with a compatible installer enables a bottom-right update button. Clicking opens the GitHub release page; the app does not silently install or restart. Network errors and a missing release do not interrupt the workspace.

Publish signed installers as GitHub release assets. macOS DMG filenames must include `arm64`, `x64`, or `universal` so compatibility is unambiguous. Windows x64 uses the release EXE. Draft/prerelease versions do not trigger notifications. No release was published as part of this change.

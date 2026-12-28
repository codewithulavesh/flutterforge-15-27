# Read-only Chat execution

> **Current engine (December 2026):** the Python engine's project assistant can now inspect and edit the workspace through bounded, role-scoped tools (`read_file`, `search_source`, `list_files`, `write_file`, `delete_file`, `run_command`). Every call is recorded in the job trace with its arguments and bounded output, and workspace writes are settled back into the project source. `run_command` executes one allowlisted command inside the disposable, network-disabled Flutter container and rejects shell operators. The read-only enforcement described below documents the earlier LangGraph chat-mode implementation and is kept as its historical record.

The workspace composer supports Chat, Plan and Build. Chat and Build use the same autonomous engineer; Plan remains the existing explicit tool-free product-specification request. Chat mode permits reading project source and project memory, but never invokes project mutation tools.

## Enforcement boundary

`executionMode` is validated at the run API and persisted in LangGraph state. The graph checks the persisted value immediately before every tool invocation. Chat has an explicit allowlist: `project_overview`, `list_files`, `read_file`, `search_files`, and `memory_recall`. All other tools are denied by default, including future tools. Shell commands, Git commands, database tools, browser tools, deployment, preview/build operations, memory writes and checkpoint restoration are denied. Existing filesystem readers continue to enforce project-relative paths, secret exclusions and symlink confinement.

Tool arguments, prompts, project text, approved call IDs and additional instructions cannot change execution mode. Forbidden calls produce failed tool records and denied events rather than execution. Approval is not an escape hatch. The direct verification node also checks mode because dependency resolution, tests and compilation can write files. Chat never bootstraps a project from the browser's file snapshot and does not create a source checkpoint before the run.

Read-only applies to project execution, not control-plane bookkeeping: conversation messages, run checkpoints, events, image attachments and metering still persist. A user can deliberately start a separate Build request or use existing authorized manual editing controls; Chat is not a permanent project lock. Existing server authentication and project authorization remain required. Old checkpoints without a mode retain their historical Build semantics.

## Retry and recovery

Mode is persisted in each Chat/Build execution's graph state and exposed in the state response. An `execution_mode` event records mode in the durable run event history. Resume reads persisted state and accepts no mode override. The execution-level guard still applies when a checkpoint contains pending approved calls. User-message metadata records Chat/Build mode so regenerate and retry retain the original mode rather than inheriting the current composer selection.

Plan mode saves a versioned product specification through the existing plan endpoint; it is not a LangGraph execution run. A unified durable history for Plan requests remains separate work.

## Regression coverage

`server/test/platform/chatMode.test.ts` covers malicious mutation requests, unknown tools, preapproved calls, read-tool execution, suppression of approval prompts for denied tools, initial file snapshot rejection, SQLite restart, instruction-based escalation attempts, tenant isolation and restored pending tool calls. Client tests verify request propagation and omission of writable initial files. Composer tests verify that switching to Build does not escalate a failed Chat retry.

## Live acceptance and known limitations

The live script uses the configured provider and real isolated Flutter worker. It does not inject model or build successes. It now checks Docker availability before provider calls, limits runs to five minutes and 30 model invocations, stores its project in the repository's Colima-shared `.flutterforge/acceptance` directory, and retains failed workspaces.

The Docker runner uses a trusted non-root workspace owner for writable bind mounts. It retains read-only container root, dropped capabilities, no-new-privileges, project-only mounts and resource limits. Root-owned workspaces fall back to UID/GID 1000 and must be provisioned with appropriate access; the runner does not chmod projects or run as root.

An interactive Flutter widget editor is not implemented by this increment. Runtime source mapping, text/color property editing, parser-validated patches and undo/redo remain required. Existing file editing and revision restoration must not be represented as visual widget editing. Browser screenshots and the full user acceptance scenario remain unverified.

## Recorded outcome on 20 November 2026

The live provider run in `.flutterforge/acceptance/run-dmDg01` generated source and obtained a passing verification result for dependency resolution, analysis (three informational notices), widget tests, and a web build. The agent then continued making changes and exhausted its 30-call budget. The final run failed; the earlier passing artifact does not certify the final source. Follow-up editing, preview acceptance, checkpoint restoration and visual selection were not completed. Command reports and run summaries are retained under `docs/evidence/2026-11-20-chat-mode`.

Local quality gates passed: 197 frontend tests; 639 backend tests with one skip; frontend/backend TypeScript; production build (large-chunk warnings); targeted lint. After the final composer effect cleanup, the 17 focused UI/transport tests and production build passed again. No screenshot or full browser acceptance is claimed.

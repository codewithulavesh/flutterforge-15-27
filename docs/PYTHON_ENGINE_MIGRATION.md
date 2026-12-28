# FlutterForge Python engine migration

The working tree entered this migration with React Studio and its browser project store intact. The TypeScript server, Electron shell, and the old deployment and database files were already deleted in that tree. Git revision `5b91e0f` contains the historical implementation used for comparison. Studio connects to the Python API when configured through Vite.

| Prior service or entry point | Python or Studio entry point | Current coverage |
| --- | --- | --- |
| Platform engine run, plan, state and events | FastAPI project generation routes, job status and SSE | Typed plans and code jobs with persistent progress |
| ACP workflows, worker scheduling and specialist execution | `workflow.py`, `worker.py`, `store.py` | Ten roles, conditional use, job leases, approval and task checkpoints |
| Provider routing and hosted key pool | `config.py` and `models.py` | OpenAI-compatible profiles, timeout, retries and usage. Live quota reservation and reconciliation are open. |
| Skills and project retrieval | `skills.py` | Executable retrieval, patch and diff skills. Incremental indexing covers common symbols, imports and routes. The larger skill library and semantic retrieval remain open. |
| Generation, specs and patch handlers | `contracts.py` and `workflow.py` | Pydantic product, architecture and design outputs. File ownership and exact edits. |
| QA, verify and repair | `tools.py` and `deploy/check-flutter.sh` | Real Flutter Web command sequence. Generated Python services and database acceptance require their own gates. |
| Harness, sandbox and build preview | Docker-capable worker and preview ASGI service | Disposable Flutter build, revision-specific Web assets and separate preview origin. Interactive preview QA remains open. |
| Revisions and export | Versioned source endpoints, Browser Studio and ZIP | Restore and export tested in-process. Extracted generated app qualification is open. |
| Visual selection, element signatures and screenshots | Preview-context edit composer | Screen, component and optional file supplied by the user. Precise widget-to-source mapping and screenshots remain open. |
| Auth, Supabase bridges and storage | Supabase Auth verification, SQLite or PostgreSQL and cloud source import migration | Local and mocked Supabase Auth paths verified. Live database and import qualification are open. |
| Terminal, MCP, connectors and autonomous shell | Existing browser source editing and a fixed Flutter validation tool | The migration retains a narrow worker command surface. Legacy capabilities remain open. |
| Billing, release publishing, booking and desktop | Browser Studio and source export | Legacy service compatibility, paid access and desktop upgrade remain open. |
| Audit, supply chain, tracing and telemetry | Durable job and step events, model usage and build output | Full operational tracing, dependency policies and release audit remain open. |

## Execution

```mermaid
flowchart TB
  Studio --> API
  API --> Database
  Worker --> Database
  Worker --> Agents
  Worker --> Flutter
  Flutter --> Artifacts
  Artifacts --> Preview
```

- The API authenticates the user, stores the prompt and source revision, and queues the job. Workers claim jobs with expiring database leases. A worker with an expired lease cannot save checkpoints or commit results.
- A product role identifies requirements and blocking questions. Design and architecture run concurrently against the product result. The implementation roles receive bounded groups of assigned files. The integration and QA roles operate on the candidate.
- The review page reads the candidate's exact diff. Approval resumes from existing checkpoints. The worker validates the resulting Flutter source. Failed checks can trigger up to two scoped repair attempts. The final commit holds a revision fence. Failed and stale runs preserve the existing source and last verified preview.
- The preview service reads immutable build artifacts from a separate origin. The browser checks the configured origin before embedding the artifact. Studio import also compares its saved source against the job's original source.
- SQLite is the local metadata default. PostgreSQL is supported through a private schema adapter. Large asset storage, horizontal preview storage and evaluation metrics need live deployment evidence.

[Setup and API documentation](../backend/README.md) · [Task status](PYTHON_ENGINE_TASKS.md)

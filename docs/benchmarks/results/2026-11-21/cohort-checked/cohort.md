# FlutterForge matched benchmark cohort

1 reports; 5 scheduled case attempts.

Matched configuration:

```json
{
  "suite": "flutterforge-product-v1",
  "provider": "openrouter",
  "model": "nvidia/nemotron-3.5-lightning:free",
  "fallbacks": [],
  "endpointOrigin": "https://openrouter.ai",
  "budget": {
    "maxWallMs": 300000,
    "maxModelCalls": 40
  },
  "imageId": "sha256:9b5ea8c03e17ce863aeb30d322750bfe34ad6895cc86b4c1477680c308cd71d5",
  "sdk": "{\n  \"frameworkVersion\": \"3.50.0\",\n  \"channel\": \"[user-branch]\",\n  \"repositoryUrl\": \"https://github.com/flutter/flutter.git\",\n  \"frameworkRevision\": \"ab2912035e160d9cad6306df307576da6128ebdb\",\n  \"frameworkCommitDate\": \"2026-11-09 08:50:21 -0800\",\n  \"engineRevision\": \"371f77202a73e8dff57a8b3bff75bca55c090aee\",\n  \"engineCommitDate\": \"2026-11-09 15:57:36.000Z\",\n  \"engineContentHash\": \"bf601093ad255aaf5c6d0fc5c4f9acfa60943b2a\",\n  \"engineBuildDate\": \"2026-11-09 16:33:19.494\",\n  \"dartSdkVersion\": \"3.14.0\",\n  \"devToolsVersion\": \"2.61.0\",\n  \"flutterVersion\": \"3.50.0\",\n  \"flutterRoot\": \"/workspace/.flutterforge/worker/flutter\"\n}",
  "gitCommit": "97e74d72b5135f437fd3e62038b1e382726d2bbd",
  "gitWorkingTree": "M .dockerignore\n M .gitignore\n M Dockerfile\n M README.md\n M package.json\n M sandbox/README.md\n D scripts/e2e-minimal-probe.ts\n D scripts/e2e-preview-probe.ts\n M scripts/engine-e2e-smoke.ts\n M server/index.ts\n M server/platform/api.ts\n M server/platform/engine/browser.ts\n M server/platform/engine/generatorSettings.ts\n M server/platform/engine/graph.ts\n M server/platform/engine/preview.ts\n M server/platform/engine/prompts.ts\n M server/platform/engine/runtime.ts\n M server/platform/engine/runtimePorts.ts\n M server/platform/engine/specialists.ts\n M server/platform/engine/state.ts\n M server/platform/engine/tools/browser.ts\n M server/platform/engine/tools/execution.ts\n M server/platform/engine/tools/verify.ts\n M server/platform/engine/types.ts\n M server/platform/engine/verification.ts\n M server/platform/qa/visualQa.ts\n M server/platform/sandbox/dockerRunner.ts\n M server/platform/storage/schema.ts\n M server/test/platform/api.test.ts\n M server/test/platform/autonomousEngineer.test.ts\n M server/test/platform/generatorSettings.test.ts\n M server/test/platform/sandbox.test.ts\n M server/test/platform/visualQa.test.ts\n M src/agent/engineClient.test.ts\n M src/agent/engineClient.ts\n M src/agent/types.ts\n M src/components/ai-elements/message.tsx\n M src/components/ui/Dropdown.tsx\n M src/features/workspace/AIBuilderPanel.test.tsx\n M src/features/workspace/AIBuilderPanel.tsx\n M src/features/workspace/AgentActivityPopover.tsx\n M src/features/workspace/CodeEditor.tsx\n M src/features/workspace/EngineerControls.tsx\n M src/features/workspace/EngineerPreviewPanel.test.tsx\n M src/features/workspace/EngineerPreviewPanel.tsx\n M src/features/workspace/FileExplorer.tsx\n M src/features/workspace/GeneratorPanel.tsx\n M src/features/workspace/SkillsModal.tsx\n M src/features/workspace/TerminalPanel.tsx\n M src/features/workspace/WorkspaceToolbar.tsx\n M src/features/workspace/chat/ChatMessage.tsx\n M src/features/workspace/chat/ChatTranscript.tsx\n M src/features/workspace/chat/chat.css\n M src/features/workspace/generator-panel.css\n M src/features/workspace/project-connectors.css\n M src/features/workspace/workspace-engine.css\n M src/pages/WorkspacePage.test.tsx\n M src/pages/WorkspacePage.tsx\n M src/stores/project.store.ts\n M src/stores/workspace.store.ts\n?? deploy/\n?? docker-compose.selfhost.yml\n?? docs/CHAT_MODE.md\n?? docs/ENGINE_CAPACITY.md\n?? docs/PLATFORM_ROADMAP.md\n?? docs/PRODUCT_QUALITY.md\n?? docs/README.md\n?? docs/REPOSITORY_MAINTENANCE.md\n?? docs/architecture/\n?? docs/benchmarks/\n?? docs/evidence/\n?? docs/reference/\n?? scripts/acceptance/\n?? scripts/benchmark-admission.ts\n?? scripts/clean.mjs\n?? scripts/copy-platform-assets.mjs\n?? scripts/product-benchmarks.ts\n?? scripts/setup-booking.ts\n?? server/platform/booking/\n?? server/platform/engine/admission.ts\n?? server/platform/engine/checkpoints.ts\n?? server/platform/engine/executionMode.ts\n?? server/platform/engine/inputImages.ts\n?? server/platform/engine/plan.ts\n?? server/platform/engine/previewGateway.ts\n?? server/platform/engine/productQuality.ts\n?? server/platform/engine/productSpec.ts\n?? server/platform/engine/sourceRevision.ts\n?? server/platform/generation/quality/productBenchmarks.ts\n?? server/platform/visualEditor/\n?? server/test/platform/booking.test.ts\n?? server/test/platform/chatMode.test.ts\n?? server/test/platform/engineAdmission.test.ts\n?? server/test/platform/engineBrowserTools.test.ts\n?? server/test/platform/engineCheckpoints.test.ts\n?? server/test/platform/engineConvergence.test.ts\n?? server/test/platform/engineInputImages.test.ts\n?? server/test/platform/engineReliability.test.ts\n?? server/test/platform/previewGateway.test.ts\n?? server/test/platform/productBenchmarks.test.ts\n?? server/test/platform/productQuality.test.ts\n?? server/test/platform/projectPlan.test.ts\n?? server/test/platform/visualEditor.test.ts\n?? src/agent/visualEditorClient.test.ts\n?? src/agent/visualEditorClient.ts\n?? src/components/ui/Dropdown.test.tsx\n?? src/features/workspace/EngineCheckpointHistory.test.tsx\n?? src/features/workspace/EngineCheckpointHistory.tsx\n?? src/features/workspace/GeneratorPanel.test.tsx\n?? src/features/workspace/ProductPlan.tsx\n?? src/features/workspace/ResizeHandle.test.tsx\n?? src/features/workspace/ResizeHandle.tsx\n?? src/features/workspace/VisualEditorInspector.test.tsx\n?? src/features/workspace/VisualEditorInspector.tsx\n?? src/features/workspace/WorkspaceSidebar.tsx\n?? src/features/workspace/useVisualEditor.ts\n?? src/features/workspace/visual-editor.css\n?? src/features/workspace/workspace-shell.css\n?? src/stores/workspace.store.test.ts",
  "selectedCases": [
    "booking",
    "dashboard",
    "ecommerce",
    "inventory",
    "tasks"
  ]
}
```

Source reports:

- /Users/ulavayyak/Downloads/flutterforge 15-27/docs/benchmarks/results/2026-11-21/product-report.json — 2026-11-20T21:39:05.258Z; preflight passed

Matched reports only. Unrun selected cases remain visible and block release evidence. Identical dirty paths do not prove identical uncommitted contents; use clean committed source for release cohorts. Referenced evidence contents are not independently authenticated by this aggregator.

# FlutterForge product benchmark

Preflight: **see individual matched reports**

| Case | Initial build | Follow-up | Restore | Features passed | Visual | Overall |
| --- | --- | --- | --- | --- | --- | --- |
| booking | fail | not_run | not_run | 0/6 | not_run | fail |
| inventory | fail | not_run | not_run | 0/5 | not_run | fail |
| dashboard | fail | not_run | not_run | 0/5 | not_run | fail |
| ecommerce | fail | not_run | not_run | 0/5 | not_run | fail |
| tasks | fail | not_run | not_run | 0/6 | not_run | fail |

## Measurements

- Initial builds: 0/5 attempted; 0 not run.
- Follow-ups: 0/0 attempted; 5 not run.
- Restores: 0/0 attempted; 5 not run.
- All-stage latency: p50 13 ms; p95 300146 ms; n=5.
- Measured tokens: 535711. Provider-billed cost remains unknown unless reconciled separately.
- Release evidence sufficient: **no**.

## Advisory source quality

- booking: 75/100 (fail); artifact booking/initial-source-quality.json.
- inventory: 79/100 (fail); artifact inventory/initial-source-quality.json.
- dashboard: 78/100 (fail); artifact dashboard/initial-source-quality.json.
- ecommerce: 78/100 (fail); artifact ecommerce/initial-source-quality.json.
- tasks: 78/100 (fail); artifact tasks/initial-source-quality.json.

These scores are deterministic source heuristics and do not establish feature completeness or rendered visual quality.

## Proposed release gates

At least 50 initial attempts; initial success ≥90%; follow-up success ≥95%; restore success 100%; every required feature and visual check observed and passed. Failed and cancelled attempts remain in the denominator. These targets are goals, not measured Lovable statistics.

Rates use attempted stages and show unexecuted counts separately. A five-case smoke run is not evidence of production reliability. p50/p95 use nearest-rank across all attempted stages, including failures; small samples are descriptive only. No Lovable comparative run was performed.

Generated widget tests and HTTP serving do not prove product behaviors or visual quality. Exact source revisions, state, events and command evidence are retained in the run directory.

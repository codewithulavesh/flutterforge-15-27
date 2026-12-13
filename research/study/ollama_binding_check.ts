/**
 * Binding check: call FlutterForge's local Ollama adapter with the installed
 * qwen3.5:4b model and report the structured decision it returns.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localBuildDecision } from '../../server/platform/engine/localModel.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-ollama-'));
const state: any = {
  runId: 'ollama-binding-check',
  usage: { modelCalls: 0, toolCalls: 0, iterations: 0, promptTokens: 0, completionTokens: 0 },
  messages: [],
  toolCalls: [],
  changedFiles: [],
};
try {
  for (let i = 0; i < 2; i++) {
    const startedAt = performance.now();
    const reply = await localBuildDecision(
      'qwen3.5:4b',
      state,
      'Create a simple counter app with an increment button and a decrement button.',
      '',
      root,
    );
    console.log(JSON.stringify({
      call: i,
      ok: true,
      ms: Math.round(performance.now() - startedAt),
      toolCalls: reply.tool_calls?.map(call => call.name),
      usage: reply.usage_metadata,
    }));
    state.usage.modelCalls += 1;
  }
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2));
  process.exitCode = 1;
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

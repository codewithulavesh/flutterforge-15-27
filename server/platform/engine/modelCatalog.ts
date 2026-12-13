import { resolveModelConfig } from './model.js';

export interface ModelOption {
  id: string;
  label: string;
  kind: 'default' | 'ollama';
}

/**
 * Models the chat may select for a run. The default is whatever the server
 * resolved from its environment; Ollama models are listed only when the local
 * daemon answers. No credentials are returned.
 */
export async function listModelOptions(env: NodeJS.ProcessEnv = process.env): Promise<{ defaultModel: string; models: ModelOption[] }> {
  const config = resolveModelConfig(env);
  const defaultModel = config ? `${config.provider}/${config.model}` : 'not configured';
  const models: ModelOption[] = [{ id: '', label: `Server default (${defaultModel})`, kind: 'default' }];
  try {
    const response = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(2000) });
    if (response.ok) {
      const body = await response.json() as { models?: Array<{ name?: string }> };
      for (const model of body.models ?? []) {
        const name = typeof model.name === 'string' ? model.name.trim() : '';
        if (name) models.push({ id: name, label: name, kind: 'ollama' });
      }
    }
  } catch {
    // Ollama is optional; the default entry remains available.
  }
  return { defaultModel, models };
}

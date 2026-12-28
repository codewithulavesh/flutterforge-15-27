import { readServerSentEvents } from './serverSentEvents';
import { pythonRequest, sameEngineSource, streamPythonEvents, type EngineImage, type EngineSource, type PythonJob } from './pythonEngineClient';
import { supabase } from '../services/supabase';
import type { AgentContext, AgentGenerationOptions, AgentGenerationResult } from './types';

export interface EngineerEvent {
  seq: number; runId: string; type: string; at: number; content?: string; message?: string;
  status?: string; tool?: string; callId?: string; summary?: string; ok?: boolean;
  path?: string; action?: 'created' | 'modified' | 'deleted'; durationMs?: number;
}
export interface EngineerStatus {
  executionMode?: 'chat' | 'plan' | 'build';
  threadId: string; runId: string; status: string; summary?: string; error?: string;
  approval?: { id: string; reason: string; calls: Array<{ name: string; args: unknown }> };
  changedFiles: Array<{ path: string; action: 'created' | 'modified' | 'deleted' }>;
  verification?: { productReview?: import('./workspaceContracts').ProductReview; passed: boolean; summary: string; sourceRevision?: string; previewUrl?: string; checkpointId?: string; steps?: Array<{ command: string; status: 'passed' | 'failed' | 'skipped' }> };
  lastVerifiedCheckpoint?: { id: string; sourceRevision: string; createdAt: number } | null;
  preview?: { status: string; url: string | null; logs: string[] } | null;
  specialistReports?: Array<{ role: 'planner' | 'reviewer'; status: string; summary: string }>;
  usage?: { modelCalls: number; toolCalls: number };
}
export class EngineerRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
async function headers() {
  const { data } = await supabase.auth.getSession();
  return { 'Content-Type': 'application/json', ...(data.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {}) };
}
const endpoint = (id: string, operation: string): `/api/platform/${string}` => `/api/platform/engine/projects/${encodeURIComponent(id)}/${operation}`;
export async function platformRequest<T>(path: `/api/platform/${string}`, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST', headers: await headers(), signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => {
    throw new EngineerRequestError('The engine returned an invalid response. Check that the backend is running.', response.ok ? 502 : response.status);
  });
  if (result === null || typeof result !== 'object') throw new EngineerRequestError('The engine returned an invalid response.', response.ok ? 502 : response.status);
  if (!response.ok) {
    const message = result.error?.message ?? result.error ?? `Engineer request failed (${response.status})`;
    if (typeof message === 'string' && /unrecognized_keys|unrecognized key/i.test(message) && /reasoningEffort|localModel/.test(message)) {
      throw new EngineerRequestError('The running engine is older than this studio. Restart the backend with npm run dev:server, then retry. Your draft is preserved.', response.status);
    }
    throw new EngineerRequestError(typeof message === 'string' ? message : 'The engine could not process this request.', response.status);
  }
  return result as T;
}
export function engineerRequest<T>(projectId: string, operation: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return platformRequest(endpoint(projectId, operation), body, signal);
}

export interface EngineModelOption { id: string; label: string; kind: 'default' | 'ollama' }

/** Models the chat may select for the next run. */
export function listEngineModels(projectId: string, signal?: AbortSignal): Promise<{ defaultModel: string; models: EngineModelOption[] }> {
  return engineerRequest(projectId, 'models', undefined, signal);
}

export function requestProjectPlan(
  projectId: string, prompt: string, signal?: AbortSignal, files: Array<{ path: string; content?: string | null }> = [],
): Promise<{ plan: string }> {
  const sources = files.filter(file => file.path.length <= 500 && /^(?:pubspec\.yaml|(?:lib|test)\/(?:[\w-]+\/)*[\w.-]+\.dart)$/.test(file.path));
  const priority = (name: string) => name === 'lib/main.dart' ? 0 : name === 'pubspec.yaml' ? 1 : 2;
  const excerpts = sources.sort((a, b) => priority(a.path) - priority(b.path)).slice(0, 4)
    .map(file => ({ path: file.path, content: (file.content ?? '').slice(0, 2400) }));
  return engineerRequest(projectId, 'plan', { prompt, files: excerpts }, signal);
}

export function readEngineerEvents<T = EngineerEvent>(body: ReadableStream<Uint8Array>, onEvent: (event: T) => void, signal?: AbortSignal) {
  return readServerSentEvents(body, onEvent, signal);
}

export async function streamEngineerEvents(projectId: string, after: number, onEvent: (event: EngineerEvent) => void, signal: AbortSignal) {
  const response = await fetch(endpoint(projectId, `events?after=${after}`), { headers: await headers(), signal });
  if (!response.ok || !response.body) throw new EngineerRequestError('Execution stream is unavailable.', response.status);
  await readEngineerEvents(response.body, onEvent, signal);
}
export async function executeEngineer(prompt: string, context: AgentContext, options: AgentGenerationOptions & { onToken?: (token: string) => void; onEngineEvent?: (event: EngineerEvent) => void }): Promise<AgentGenerationResult> {
  const projectId = context.projectId;
  if (!projectId) throw new Error('A persistent project ID is required.');
  const signal = options.signal;
  signal?.throwIfAborted();
  if (options.localModel) throw new Error('Configure the model on the Python engine. Local models are outside this release.');
  const token = sessionStorage.getItem('flutterforge:local-engine-token') ?? '';
  const projectPath = `projects/${projectId}`;
  const chat = options.executionMode === 'chat';
  const source: EngineSource = Object.fromEntries((context.files ?? []).map(file => [file.path, file.content ?? '']));
  const images: EngineImage[] | undefined = options.images?.map((image, index) => {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image);
    if (!match) throw new Error('Attach a PNG, JPEG or WebP design reference.');
    return { name: `Reference ${index + 1}`, media_type: match[1], data: match[2] };
  });
  await pythonRequest('projects', token, { method: 'POST', signal, body: JSON.stringify({
    id: projectId, name: context.projectName || 'Flutter application', files: chat ? {} : source,
  }) });
  const base = await pythonRequest<{ revision: string; files: EngineSource; verified_job_id?: string }>(
    `${projectPath}/files`, token, { signal },
  );
  const hasSource = context.files !== undefined;
  if (!chat && hasSource && base.verified_job_id && !sameEngineSource(source, base.files)) {
    throw new Error('Open Studio to reconcile your edits with the latest verified source.');
  }
  const kind = chat ? 'chat' : options.isEdit || base.verified_job_id ? 'modify' : 'generate';
  let job = await pythonRequest<PythonJob>(`${projectPath}/${kind}`, token, {
    method: 'POST', body: JSON.stringify({
      prompt, expected_revision: base.revision, request_id: crypto.randomUUID(), require_approval: !chat,
      effort: options.reasoningEffort === 'high' ? 'deep' : options.reasoningEffort === 'medium' ? 'balanced' : 'fast',
      source: !chat && hasSource && !sameEngineSource(source, base.files) ? source : undefined,
      images: images?.length ? images : undefined,
    }),
  });
  const jobPath = `jobs/${job.id}`;
  const stream = new AbortController();
  let cursor = 0;
  const listen = async () => {
    while (!stream.signal.aborted) {
      try {
        await streamPythonEvents(job.id, cursor, token, event => {
          if (event.seq <= cursor) return;
          cursor = event.seq;
          options.onEngineEvent?.({
            seq: event.seq, type: event.type, runId: job.id, at: event.at ? event.at * 1000 : Date.now(),
            content: event.text, message: event.message, status: event.status, path: event.path,
          });
          if (event.type === 'reply_delta' && event.text) options.onToken?.(event.text);
          if (event.type === 'validation_gate' && event.message) {
            options.onProgress?.(event.message);
            options.onEvent?.({ phase: 'validation', message: event.message });
          }
        }, stream.signal);
      } catch { /* The status endpoint remains authoritative during stream reconnects. */ }
      if (!stream.signal.aborted) await new Promise(resolve => setTimeout(resolve, 600));
    }
  };
  const listening = listen();
  const cancel = () => { void pythonRequest(`${jobPath}/cancel`, token, { method: 'POST' }).catch(() => undefined); };
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    const deadline = Date.now() + 30 * 60 * 1000;
    while (job.status === 'queued' || job.status === 'running') {
      signal?.throwIfAborted();
      if (Date.now() > deadline) throw new Error('The workflow is still active. Open Studio to follow progress.');
      await new Promise(resolve => setTimeout(resolve, 600));
      job = await pythonRequest<PythonJob>(jobPath, token, { signal });
    }
    const result = job.result;
    const verification = result?.validation;
    const summary = job.error ?? (job.status === 'approval' ? 'The changes are ready. Open Studio to review and approve validation.'
      : job.status === 'paused' ? 'The workflow is paused. Open Studio to resume.'
        : result?.summary ?? `Execution ${job.status}.`);
    const files: AgentGenerationResult['files'] = [];
    if (job.status === 'completed' && result && verification?.passed) {
      const snapshot = await pythonRequest<{ files: EngineSource }>(`${jobPath}/output`, token, { signal });
      for (const file of result.changes) {
        const action = file.action;
        if (action !== 'created' && action !== 'modified' && action !== 'deleted') continue;
        const artifact = { path: file.path, action, content: snapshot.files[file.path] ?? '',
          language: file.path.endsWith('.dart') ? 'dart' : 'text' } as const;
        files.push(artifact);
        options.onFile?.({ ...artifact, node: 'engineer' });
      }
    }
    return { success: job.status === 'completed' || job.status === 'approval', files, summary,
      verification: verification ? { verified: verification.passed, gates: verification.steps.map(step => ({
        id: step.name, status: step.exit_code === 0 ? 'pass' : 'fail', detail: String(step.exit_code),
      })) } : undefined };
  } finally {
    signal?.removeEventListener('abort', cancel);
    stream.abort();
    await listening;
  }
}

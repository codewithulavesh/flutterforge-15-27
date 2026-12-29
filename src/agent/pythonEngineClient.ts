import { supabase, isSupabaseConfigured } from '@/services/supabase';
import { readServerSentEvents } from './serverSentEvents';

export const pythonEngineUrl = (import.meta.env.VITE_APP_ENGINE_URL || '').replace(/\/+$/, '');
export const previewOrigin = (import.meta.env.VITE_APP_PREVIEW_ORIGIN || '').replace(/\/+$/, '');
export const localEngineTokenKey = 'flutterforge:local-engine-token';

export function readLocalEngineToken() {
  try { return sessionStorage.getItem(localEngineTokenKey) || ''; } catch { return ''; }
}

export type EngineSource = Record<string, string>;
export type AccessMode = 'read_only' | 'workspace_auto' | 'full_auto_sandbox';
export type PythonJobKind = 'chat' | 'plan' | 'generate' | 'modify' | 'validate' | 'repair';
export type PythonJobStatus = 'queued' | 'running' | 'approval' | 'paused' | 'completed' | 'failed' | 'cancelled';
export type VisualContext = { screen: string; component: string; path?: string };

export interface PromptEnhanceResult {
  original: string;
  compiled: string;
  enhanced: boolean;
  archetype: string;
  strict_contract: string;
}

export interface ResponsiveQADefect {
  viewport: string;
  width: number;
  height: number;
  kind: string;
  message: string;
}

export interface ResponsiveQAReport {
  passed: boolean;
  summary: string;
  defects: ResponsiveQADefect[];
  viewports: Record<string, { width: number; height: number; image?: string | null }>;
  repair_context: string;
}

export interface EngineLesson {
  signature: string;
  fix: string;
  source: string;
  hits: number;
}

export interface PythonResult {
  file_count?: number;
  summary: string;
  reply?: string | null;
  revision: string;
  product: { title: string; screens: string[]; acceptance: string[]; questions: string[] } | null;
  design: { direction: string; palette: Record<string, string> } | null;
  changes: Array<{ path: string; action: string }>;
  validation: { passed: boolean; steps: Array<{ name: string; exit_code: number; duration_ms?: number }>; logs: string; duration_ms: number } | null;
  reviews?: Record<string, {
    summary: string; limitations: string[];
    findings: Array<{ severity: string; path: string; issue: string; recommendation: string }>;
  }>;
  usage: Array<{ task: string; model: string; input_tokens: number | null; output_tokens: number | null; cost: number | null; duration_ms?: number; attempts?: number; fallback?: string; context_chars?: number }>;
}

export type EngineImage = { name: string; media_type: string; data: string };
export type EngineConversation = { id: string; title: string };

export interface PythonJob {
  created?: number;
  id: string;
  kind: PythonJobKind;
  status: PythonJobStatus;
  prompt: string;
  attachments?: Array<Pick<EngineImage, 'name' | 'media_type'>>;
  error: string | null;
  revision: string;
  result: PythonResult | null;
}

export interface EngineWebResult {
  title: string;
  url: string;
}

export interface ProjectMemoryEntry {
  key: string;
  value: string;
  agent: string;
  job_id: string | null;
  updated: number;
}

export interface ProjectRecipe {
  id: string;
  description: string;
  operation: 'search' | 'index' | 'required_paths';
  roles: string[];
  paths: string[];
  query: string;
}

export interface PythonEvent {
  seq: number;
  stream?: string;
  at?: number;
  path?: string;
  type: string;
  task?: string;
  agent?: string;
  tool?: string;
  operation?: string;
  message?: string;
  text?: string;
  status?: PythonJobStatus;
  /* Structured tool payloads recorded alongside the human-readable message:
     web search results, read pages and local source search hits. */
  query?: string;
  engine?: string;
  results?: EngineWebResult[];
  url?: string;
  title?: string;
  arguments?: Record<string, unknown>;
  output?: string;
  code?: number | null;
  /** Result of a completed tool call (job-status events use `status`). */
  outcome?: 'done' | 'error';
  error?: string;
  paths?: string[];
  diff?: string;
  board?: Record<string, { owner: string; status: string; depends_on?: string[]; summary?: string }>;
}

export interface PythonPreview {
  status: 'ready' | 'previous' | 'unavailable';
  url: string | null;
}

export class PythonRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export function sameEngineSource(left: EngineSource, right: EngineSource) {
  return Object.keys(left).length === Object.keys(right).length
    && Object.entries(left).every(([path, content]) => Object.hasOwn(right, path) && right[path] === content);
}

async function request(path: string, token: string, init: RequestInit = {}) {
  if (!pythonEngineUrl) throw new Error('Set the Studio engine URL to connect the Python API.');
  const target = new URL(pythonEngineUrl, window.location.origin);
  if (target.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) {
    throw new Error('The engine URL must use HTTPS.');
  }
  const credentials = token || (isSupabaseConfigured ? (await supabase.auth.getSession()).data.session?.access_token : '');
  const headers = new Headers(init.headers);
  if (credentials) headers.set('Authorization', `Bearer ${credentials}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${target.href.replace(/\/$/, '')}/api/${path}`, { ...init, headers, redirect: 'error' });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const detail = typeof error.detail === 'string' ? error.detail : `Engine request failed (HTTP ${response.status}).`;
    const first = error.fields?.[0]?.message;
    throw new PythonRequestError(typeof first === 'string' ? `${detail} ${first}` : detail, response.status);
  }
  return response;
}

export async function pythonRequest<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await request(path, token, init);
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Studio reached a webpage instead of the Python API. Check the engine URL.');
  }
  return response.json();
}

export async function streamPythonEvents(id: string, after: number, token: string,
  callback: (event: PythonEvent) => void, signal: AbortSignal) {
  const response = await request(`jobs/${id}/events?after=${after}`, token, { signal });
  if (!response.body) throw new Error('Agent events are unavailable.');
  await readServerSentEvents(response.body, callback, signal);
}

export function exportPythonSource(jobId: string, token: string) {
  return request(`jobs/${jobId}/export`, token, { method: 'POST' }).then(response => response.blob());
}

export function enhancePythonPrompt(prompt: string, token: string, autoEnhance = true) {
  return pythonRequest<PromptEnhanceResult>('prompts/enhance', token, {
    method: 'POST',
    body: JSON.stringify({ prompt, auto_enhance: autoEnhance }),
  });
}

export function runResponsivePreviewQA(projectId: string, key: string, token: string, signal?: AbortSignal) {
  return pythonRequest<ResponsiveQAReport>(`projects/${projectId}/preview/${key}/qa`, token, {
    method: 'POST',
    signal,
  });
}

export function getEngineLessons(projectId: string, token: string) {
  return pythonRequest<EngineLesson[]>(`projects/${projectId}/lessons`, token);
}

export function verifiedPreviewUrl(preview: PythonPreview | undefined) {
  if (!preview?.url || !previewOrigin) return null;
  try {
    const url = new URL(preview.url);
    return url.origin === previewOrigin && url.origin !== window.location.origin
      && !url.username && !url.password && !url.search && !url.hash
      && /^\/preview\/[a-f0-9]{32}\/$/.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}

export type TerminalEvent = { stream: 'stdout' | 'stderr'; text: string } | { code: number; timedOut: boolean; duration_ms?: number; cwd?: string };

export async function streamTerminal(project: {id:string;name:string}, source:EngineSource, command:string, token:string, onEvent:(event:TerminalEvent)=>void, signal:AbortSignal,session_id?:string) {
  await pythonRequest('projects',token,{method:'POST',body:JSON.stringify({id:project.id,name:project.name,files:source}),signal});
  const response = await request('terminal/stream',token,{method:'POST',body:JSON.stringify({session_id,project_id:project.id,command,source}),signal});
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Terminal streaming unavailable.');
  await readServerSentEvents(response.body,onEvent,signal);
}

import { engineerRequest } from './engineClient';

export interface VisualProperty {
  name: 'text' | 'color';
  kind: 'text' | 'color';
  value: string;
}
export type VisualDraft = Partial<Record<VisualProperty['name'], string>>;

export interface VisualWidget {
  id: string;
  path: string;
  line: number;
  column?: number;
  widget: string;
  properties: VisualProperty[];
}
export interface VisualSession {
  sessionId: string;
  revision: string;
  previewUrl: string;
  widgets: VisualWidget[];
  canUndo: boolean;
  canRedo: boolean;
  change?: { path: string; before: string; after: string };
}

export const visualEditorClient = {
  start: (projectId: string, signal?: AbortSignal) => engineerRequest<VisualSession>(projectId, 'visual-editor/session', { parentOrigin: window.location.origin }, signal),
  apply: (projectId: string, session: VisualSession, widgetId: string, property: VisualProperty['name'], value: string, signal?: AbortSignal) =>
    engineerRequest<VisualSession>(projectId, 'visual-editor/apply', { sessionId: session.sessionId, expectedRevision: session.revision, widgetId, property, value }, signal),
  history: (projectId: string, session: VisualSession, direction: 'undo' | 'redo', signal?: AbortSignal) =>
    engineerRequest<VisualSession>(projectId, `visual-editor/${direction}`, { sessionId: session.sessionId, expectedRevision: session.revision }, signal),
};

/** A preview is untrusted code. Only use a selection ID from this exact frame,
 * origin and session, then resolve all source/property data from the server. */
export function selectedVisualWidget(event: MessageEvent, frame: Window | null | undefined, session: VisualSession): VisualWidget | undefined {
  if (!frame || event.source !== frame) return;
  let origin: string;
  try {
    const url = new URL(session.previewUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return;
    origin = url.origin;
  } catch { return; }
  if (event.origin !== origin) return;
  let message: unknown = event.data;
  if (typeof message === 'string') {
    if (message.length > 4096) return;
    try { message = JSON.parse(message); } catch { return; }
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) return;
  const payload = message as Record<string, unknown>;
  if (payload.type !== 'flutterforge:widget-selected' || payload.sessionId !== session.sessionId || payload.revision !== session.revision || typeof payload.widgetId !== 'string') return;
  return session.widgets.find(widget => widget.id === payload.widgetId);
}

/** Drafts stay inside the instrumented preview. An empty draft restores the source values. */
export function postVisualDraft(frame: Window | null | undefined, session: VisualSession, widget: VisualWidget, draft: VisualDraft) {
  if (!frame) return;
  const url = new URL(session.previewUrl);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  const values: VisualDraft = {};
  for (const { name } of widget.properties) {
    const value = draft[name];
    if (typeof value !== 'string' || value.length > 10000) continue;
    if (name === 'color' && !/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) continue;
    values[name] = value;
  }
  frame.postMessage(JSON.stringify({ type: 'flutterforge:visual-draft', sessionId: session.sessionId,
    revision: session.revision, widgetId: widget.id, ...values }), url.origin);
}

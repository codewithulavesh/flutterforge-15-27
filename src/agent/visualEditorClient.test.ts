import { beforeEach, describe, expect, it, vi } from 'vitest';
import { selectedVisualWidget, visualEditorClient, type VisualSession } from './visualEditorClient';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./engineClient', () => ({ engineerRequest: request }));
const session: VisualSession = { sessionId: 'session', revision: 'revision', previewUrl: 'http://localhost:6000/preview/', canUndo: true, canRedo: false,
  widgets: [{ id: 'text-1', path: 'lib/main.dart', line: 8, widget: 'Text', properties: [{ name: 'text', kind: 'text', value: 'Welcome' }] }] };
const frame = {} as Window;
const payload = { type: 'flutterforge:widget-selected', sessionId: 'session', revision: 'revision', widgetId: 'text-1' };
const event = (data: unknown = payload, origin = 'http://localhost:6000', source = frame) => ({ data, origin, source }) as MessageEvent;
beforeEach(() => request.mockReset());

describe('runtime widget selection boundary', () => {
  it('resolves authenticated IDs using server data for object and Dart JSON messages', () => {
    expect(selectedVisualWidget(event({ ...payload, path: '../../secrets', properties: [] }), frame, session)).toBe(session.widgets[0]);
    expect(selectedVisualWidget(event(JSON.stringify(payload)), frame, session)).toBe(session.widgets[0]);
  });
  it('rejects other frames, origins, sessions, revisions, unknown IDs and invalid payloads', () => {
    expect(selectedVisualWidget(event(payload, 'https://evil.example'), frame, session)).toBeUndefined();
    expect(selectedVisualWidget(event(payload, undefined, {} as Window), frame, session)).toBeUndefined();
    for (const data of [null, [], 'invalid', 'x'.repeat(5000), { ...payload, sessionId: 'other' }, { ...payload, revision: 'old' }, { ...payload, widgetId: 'unknown' }, { ...payload, type: 'other' }]) {
      expect(selectedVisualWidget(event(data), frame, session)).toBeUndefined();
    }
    expect(selectedVisualWidget(event(), null, session)).toBeUndefined();
  });
});
it('binds source edits and history operations to the selected project, session and revision', async () => {
  await visualEditorClient.start('p');
  expect(request).toHaveBeenLastCalledWith('p', 'visual-editor/session', { parentOrigin: window.location.origin }, undefined);
  await visualEditorClient.apply('p', session, 'text-1', 'text', 'Updated');
  expect(request).toHaveBeenLastCalledWith('p', 'visual-editor/apply', { sessionId: 'session', expectedRevision: 'revision', widgetId: 'text-1', property: 'text', value: 'Updated' }, undefined);
  await visualEditorClient.history('p', session, 'undo');
  expect(request).toHaveBeenLastCalledWith('p', 'visual-editor/undo', { sessionId: 'session', expectedRevision: 'revision' }, undefined);
});

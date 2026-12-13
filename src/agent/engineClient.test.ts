import { describe, it, expect, vi } from 'vitest';
import { readEngineerEvents, engineerRequest, EngineerRequestError, executeEngineer } from './engineClient';
vi.mock('../services/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
describe('engine transport', () => {
  it('rejects a successful HTML response and null JSON as transport failures', async () => {
    for (const body of ['<html>Application shell</html>', 'null']) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })));
      try { await expect(engineerRequest('p', 'state')).rejects.toMatchObject({ status: 502 }); }
      finally { vi.unstubAllGlobals(); }
    }
  });
  it('decodes split UTF-8 and fragmented SSE without fabricating events', async () => {
    const bytes = new TextEncoder().encode(': heartbeat\n\nid: 1\ndata: {"seq":1,"type":"token","content":"hello 🌍"}\n\nid: 2\ndata: {"seq":2,"type":"tool_end","ok":false}\n\n');
    const stream = new ReadableStream<Uint8Array>({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close(); } });
    const events: unknown[] = []; await readEngineerEvents(stream, event => events.push(event));
    expect(events).toEqual([{ seq: 1, type: 'token', content: 'hello 🌍' }, { seq: 2, type: 'tool_end', ok: false }]);
  });
  it('forwards image attachments in the normal engineer run request', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'Test request captured' }), { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    const images = ['data:image/png;base64,aGVsbG8='];
    try {
      await expect(executeEngineer('Use this layout', { projectId: 'p', projectName: 'Demo' }, { images })).rejects.toThrow('Test request captured');
      expect(fetchMock).toHaveBeenCalledWith('/api/platform/engine/projects/p/run', expect.objectContaining({
        body: JSON.stringify({ prompt: 'Use this layout', executionMode: 'build', files: [], images }),
      }));
    } finally { vi.unstubAllGlobals(); }
  });
  it('keeps backend errors and HTTP status actionable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Execution is paused.' } }), { status: 409 })));
    try { await expect(engineerRequest('p', 'run', { prompt: 'hi' })).rejects.toEqual(new EngineerRequestError('Execution is paused.', 409)); }
    finally { vi.unstubAllGlobals(); }
  });
  it('sends Chat mode without a writable initial file snapshot', async () => {
    const request = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ error: 'captured' }), { status: 400 }));
    vi.stubGlobal('fetch', request);
    try {
      await expect(executeEngineer('Explain', { projectId: 'p', projectName: 'Demo', files: [{ path: 'main.dart', content: 'stale' }] }, { executionMode: 'chat' })).rejects.toThrow('captured');
      expect(JSON.parse(request.mock.calls[0][1].body as string)).toEqual({ prompt: 'Explain', executionMode: 'chat', files: [] });
    } finally { vi.unstubAllGlobals(); }
  });

});


it('explains stale backend request schemas without silently dropping model preferences', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message: '[{"code":"unrecognized_keys","keys":["reasoningEffort"]}]' } }), { status: 400 }));
  vi.stubGlobal('fetch', fetchMock);
  try {
    await expect(engineerRequest('p', 'run', { prompt: 'Build', reasoningEffort: 'high' })).rejects.toThrow('Restart the backend');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

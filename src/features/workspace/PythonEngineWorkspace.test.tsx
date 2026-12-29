// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { automaticAction, PythonEngineConversation, PythonEnginePreview, PythonEngineProvider } from './PythonEngineWorkspace';
import { selectionBox } from './PreviewSurface';
import type { PythonJob } from '@/agent/pythonEngineClient';
import type { Project, ProjectFile } from '@/types';
import { readBrowserProject, writeBrowserProjects } from '@/services/browserProjects';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  stream: vi.fn().mockResolvedValue(undefined),
  loadFiles: vi.fn().mockResolvedValue(undefined),
  loadVersions: vi.fn().mockResolvedValue(undefined),
  setActiveView: vi.fn(),
  exportFiles: vi.fn(),
}));

vi.mock('@/agent/pythonEngineClient', async importOriginal => ({
  ...(await importOriginal<typeof import('@/agent/pythonEngineClient')>()),
  pythonRequest: mocks.request,
  streamPythonEvents: mocks.stream,
  exportPythonSource: mocks.exportFiles,
  verifiedPreviewUrl: (preview?: { url: string }) => preview?.url,
}));

vi.mock('@/services/supabase', () => ({ isSupabaseConfigured: false }));
vi.mock('@/stores/project.store', () => ({
  useProjectStore: {
    getState: () => ({ currentProject: project, files: [file], loadFiles: mocks.loadFiles, loadVersions: mocks.loadVersions }),
  },
}));
vi.mock('@/stores/workspace.store', () => ({
  useWorkspaceStore: Object.assign(
    (selector: (state: { setActiveView: typeof mocks.setActiveView }) => unknown) => selector({ setActiveView: mocks.setActiveView }),
    { getState: () => ({ editorDrafts: {} }) },
  ),
}));

const project = { id: 'shop-project', name: 'Shop' } as Project;
const file = {
  id: 'file1', project_id: project.id, path: 'lib/main.dart', content: 'old\n', file_type: 'dart',
  is_directory: false, created_at: '', updated_at: '',
} satisfies ProjectFile;
const base = { 'lib/main.dart': 'old\n' };
const updated = { 'lib/main.dart': 'new\n' };
const job: PythonJob = {
  id: 'job-1', kind: 'generate', status: 'approval', prompt: 'Build a catalog', error: null, revision: 'base',
  result: { summary: 'Ready for review', revision: 'updated', product: null, design: null, usage: [],
    validation: null, changes: [{ path: 'lib/main.dart', action: 'modified' }] },
};
const completed: PythonJob = { ...job, status: 'completed', result: {
  ...job.result!, validation: { passed: true, steps: [{ name: 'build web', exit_code: 0 }], logs: 'compiled', duration_ms: 100 },
} };

describe('Python engine Studio wiring', () => {
  beforeEach(() => {
    mocks.request.mockReset();
    mocks.loadFiles.mockClear();
    mocks.loadVersions.mockClear();
    mocks.setActiveView.mockClear();
    sessionStorage.setItem('flutterforge:local-engine-token', 'session token');
    writeBrowserProjects([{ project, files: [file], versions: [] }]);
  });

  afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });

  it('routes short project commands without turning error questions into repairs', () => {
    expect(automaticAction('run this', true, 'chat')).toBe('validate');
    expect(automaticAction('validate it and run the project', true, 'chat')).toBe('validate');
    expect(automaticAction('can you create main.dart and run the project?', true, 'chat')).toBe('repair');
    expect(automaticAction('tell me the errors in this project', true, 'modify')).toBe('chat');
    expect(automaticAction('fix all errors', true, 'chat')).toBe('repair');
    expect(automaticAction('correct all bugs and run the project', true, 'chat')).toBe('repair');
    expect(automaticAction('fix pub get', true, 'chat')).toBe('repair');
    expect(automaticAction('plan a budgeting flow', false, 'generate')).toBe('plan');
    expect(automaticAction('add a calendar', true, 'chat')).toBe('modify');
    expect(automaticAction('can you create some more other impp screens', true, 'chat')).toBe('modify');
    expect(automaticAction('build a settings page', true, 'chat')).toBe('modify');
    expect(automaticAction('Create a habit journal', false, 'generate')).toBe('generate');
  });

  it('starts one automatic build for a new wizard handoff', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path.endsWith('/files')) return { revision: 'base', files: base };
      if (path.endsWith('/generate')) return job;
      return [];
    });
    localStorage.setItem('ff-handoff:' + project.id, job.prompt);
    render(<PythonEngineProvider project={project} initialPrompt={job.prompt}><PythonEngineConversation /></PythonEngineProvider>);
    await waitFor(() => expect(localStorage.getItem('ff-handoff:' + project.id)).toBeNull());
    const jobs = mocks.request.mock.calls.filter(([path]) => path.endsWith('/generate'));
    expect(jobs).toHaveLength(1);
    expect(JSON.parse(jobs[0][2].body)).toMatchObject({ prompt: job.prompt, require_approval: false });
  });

  it('reuses the exact submission after a lost acknowledgement', async () => {
    const bodies: string[] = [];
    mocks.request.mockImplementation(async (path: string, _token: string, init: RequestInit) => {
      if (path.endsWith('/files')) return { revision: 'base', files: base };
      if (path.endsWith('/generate')) {
        bodies.push(String(init.body));
        if (bodies.length === 1) throw new TypeError('Network connection lost');
        return job;
      }
      return [];
    });
    render(<PythonEngineProvider project={project} initialPrompt={job.prompt}><PythonEngineConversation /></PythonEngineProvider>);
    await screen.findByLabelText('Current job');
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toBe(bodies[1]);
    expect(JSON.parse(bodies[1]).request_id).toBeTruthy();
  });

  it('keeps early file links after 120 events and removes deleted files', async () => {
    const activeJob = { ...job, status: 'running', result: null };
    mocks.request.mockImplementation(async (path: string) =>
      path.includes('/jobs?') ? [activeJob] : path === 'jobs/job-1' ? activeJob : []);
    mocks.stream.mockImplementationOnce(async (_id, _cursor, _token, emit) => {
      emit({ seq: 1, type: 'candidate_file_updated', path: 'lib/earliest.dart', operation: 'create' });
      emit({ seq: 2, type: 'candidate_file_updated', path: 'lib/removed.dart', operation: 'create' });
      for (let seq = 3; seq < 150; seq++) emit({ seq, type: 'task_started', task: 'flutter.' + seq });
      emit({ seq: 150, type: 'candidate_file_updated', path: 'lib/removed.dart', operation: 'delete' });
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    await screen.findByText('earliest.dart');
    expect(screen.queryByText('removed.dart')).toBeNull();
  });

  it('opens the saved plan and reuses its job ID for generation', async () => {
    const plan = { ...job, kind: 'plan', status: 'completed', result: { ...job.result,
      changes: [], product: { title: 'Shop plan', screens: ['Catalog'], acceptance: ['Show total'], questions: [] } } };
    mocks.request.mockImplementation(async (path: string) => {
      if (path.includes('/jobs?default_thread=true')) return [plan];
      if (path.endsWith('/documents')) return { 'CLAUDE.md': 'Plan body', 'WATERMARK.md': 'FlutterForge' };
      if (path.endsWith('/files')) return { revision: 'base', files: base };
      if (path.endsWith('/generate')) return job;
      return [];
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    fireEvent.click(await screen.findByText('View project plan'));
    await screen.findByText('Plan body');
    fireEvent.click(screen.getByRole('button', { name: 'Build from plan' }));
    await waitFor(() => expect(mocks.request.mock.calls.some(([path]) => path.endsWith('/generate'))).toBe(true));
    const request = mocks.request.mock.calls.find(([path]) => path.endsWith('/generate'));
    expect(JSON.parse(request?.[2].body)).toMatchObject({ plan_id: job.id, prompt: job.prompt });
  });

  it('loads the first prompt in full across history pages without a click', async () => {
    const prompt = 'A'.repeat(900) + ' original request';
    const reply = 'Complete response. '.repeat(80) + 'Last paragraph.';
    mocks.request.mockImplementation(async (path: string) => {
      if (path.endsWith('&before=id29')) return [{ ...job, id: 'first', prompt, result: { ...job.result!, reply, changes: [] }, status: 'completed' }];
      if (path.endsWith('?default_thread=true')) return Array.from({ length: 30 }, (_, index) => ({
        ...job, id: 'id' + index, prompt: 'Request ' + index, result: null, status: 'cancelled',
      }));
      return [];
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    const first = await screen.findByText(prompt);
    expect(first.closest('details')).toBeNull();
    expect(screen.getByText(reply).closest('details')).toBeNull();
    expect(screen.queryByText(job.result!.summary)).toBeNull();
    expect(first.compareDocumentPosition(screen.getByText('Request 29')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByLabelText('user message')).toHaveLength(31);
  });

  it('reopens search failures for previous answers without fetching every trace on load', async () => {
    const earlier = { ...completed, id: 'previous', kind: 'chat', result: { ...completed.result, reply: 'Saved answer', changes: [] } };
    mocks.request.mockImplementation(async (path: string) => path.includes('?default_thread=true') ? [completed, earlier] : []);
    mocks.stream.mockImplementation(async (id, _cursor, _token, emit) => {
      if (id === earlier.id) emit({ seq: 1, type: 'web_search', error: 'Offline', message: 'Web search failed: Offline' });
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    await screen.findByText('Saved answer');
    const reads = () => mocks.stream.mock.calls.filter(([id]) => id === earlier.id);
    expect(reads()).toHaveLength(0);
    fireEvent.click(screen.getByText('Saved activity'));
    expect(await screen.findByText('Web search failed: Offline')).toBeTruthy();
    expect(reads()).toHaveLength(1);
    mocks.stream.mockResolvedValue(undefined);
  });

  it('queues a project with the current source, shows a diff, approves, and applies verified output', async () => {
    mocks.request.mockImplementation((path: string) => {
      if (path.includes('/jobs?default_thread=true')) return Promise.resolve([]);
      if (path.endsWith('/conversations')) return Promise.resolve([]);
      if (path === 'agents') return Promise.resolve([{ id: 'product' }, { id: 'flutter' }]);
      if (path === 'health') return Promise.resolve({ web_search: 'crawl4ai' });
      if (path.endsWith('/preview')) return Promise.resolve({ status: 'unavailable', url: null });
      if (path === 'projects') return Promise.resolve({ revision: 'base' });
      if (path.endsWith('/files')) return Promise.resolve({ revision: 'base', files: base });
      if (path.endsWith('/generate')) return Promise.resolve(job);
      if (path.endsWith('/review')) return Promise.resolve([{ path: 'lib/main.dart', diff: '-old\n+new' }]);
      if (path.endsWith('/approve')) return Promise.resolve(completed);
      if (path.endsWith('/output')) return Promise.resolve({ base, files: updated });
      throw new Error(`Unexpected test request ${path}`);
    });

    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: job.prompt } });
    const generate = screen.getByRole('button', { name: 'Generate' }) as HTMLButtonElement;
    await waitFor(() => expect(generate.disabled).toBe(false));
    fireEvent.click(await screen.findByRole('button', { name: 'Require approval' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Web search' }));
    fireEvent.click(generate);
    await screen.findByText('Review required');
    const generation = mocks.request.mock.calls.find(([path]) => path.endsWith('/generate'));
    expect(JSON.parse(generation?.[2].body)).toEqual({ prompt: job.prompt, expected_revision: 'base', require_approval: true, effort: 'fast', access_mode: 'workspace_auto', search: true, request_id: expect.any(String) });
    fireEvent.click(screen.getByRole('button', { name: 'View candidate diff' }));
    expect(await screen.findByText('-old +new')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve validation' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply verified changes' }));
    await screen.findByRole('button', { name: 'Applied to Studio' });
    expect(readBrowserProject(project.id)?.files[0]?.content).toBe('new\n');
    expect(readBrowserProject(project.id)?.versions.map(version => version.label)).toEqual([
      'Verified engine output', 'Before engine changes',
    ]);
    expect(mocks.loadFiles).toHaveBeenCalledWith(project.id);
  });

  it('keeps approval required by default and sends the explicit toggle value', async () => {
    mocks.request.mockImplementation((path: string) => {
      if (path.includes('/jobs?default_thread=true') || path.endsWith('/conversations')) return Promise.resolve([]);
      if (path === 'agents') return Promise.resolve([]);
      if (path === 'health') return Promise.resolve({ web_search: 'none' });
      if (path.endsWith('/preview')) return Promise.resolve({ status: 'unavailable', url: null });
      if (path === 'projects') return Promise.resolve({ revision: 'base' });
      if (path.endsWith('/files')) return Promise.resolve({ revision: 'base', files: base });
      if (path.endsWith('/generate')) return Promise.resolve(job);
      throw new Error(`Unexpected test request ${path}`);
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    const approval = await screen.findByRole('button', { name: 'Require approval' }) as HTMLButtonElement;
    expect(approval.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(approval);
    expect(approval.getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'Build a catalog' } });
    const generate = screen.getByRole('button', { name: 'Generate' }) as HTMLButtonElement;
    await waitFor(() => expect(generate.disabled).toBe(false));
    fireEvent.click(generate);
    await waitFor(() => expect(mocks.request.mock.calls.some(([path]) => path.endsWith('/generate'))).toBe(true));
    const generation = mocks.request.mock.calls.find(([path]) => path.endsWith('/generate'));
    expect(JSON.parse(generation?.[2].body)).toMatchObject({
      prompt: 'Build a catalog', expected_revision: 'base', require_approval: true, effort: 'fast',
    });
  });

  it('hides the web toggle when the local crawler is not configured', async () => {
    mocks.request.mockImplementation((path: string) => {
      if (path === 'health') return Promise.resolve({ web_search: 'none' });
      if (path === 'agents' || path.includes('/jobs?default_thread=true') || path.endsWith('/conversations')) {
        return Promise.resolve([]);
      }
      if (path.endsWith('/preview')) return Promise.resolve({ status: 'unavailable', url: null });
      return Promise.resolve({ revision: 'base', files: base });
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('health', 'session token', expect.anything()));
    expect(screen.queryByRole('button', { name: 'Web search' })).toBeNull();
  });

  it('keeps newer browser edits when verified output is based on an older source', async () => {
    writeBrowserProjects([{ project, files: [{ ...file, content: 'manual edit' }], versions: [] }]);
    mocks.request.mockImplementation((path: string) => Promise.resolve(path.includes('/jobs?default_thread=true') ? [completed]
      : path.endsWith('/output') ? { base, files: updated } : { status: 'unavailable', url: null }));
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Apply verified changes' }));
    await screen.findByRole('alert');
    expect(readBrowserProject(project.id)?.files[0]?.content).toBe('manual edit');
    expect(readBrowserProject(project.id)?.versions).toEqual([]);
  });

  it('replaces the waiting card when the verified preview arrives', async () => {
    let ready!: (preview: { status: string; url: string }) => void;
    const pending = new Promise(resolve => { ready = resolve; });
    mocks.request.mockImplementation((path: string) => path.endsWith('/preview') ? pending : Promise.resolve([]));
    render(<PythonEngineProvider project={project}><PythonEnginePreview /></PythonEngineProvider>);
    expect(screen.getByRole('region', { name: 'Preview status' })).toBeTruthy();
    expect(screen.queryByTitle('Verified Flutter preview')).toBeNull();
    ready({ status: 'ready', url: 'https://preview.example/preview/a/' });
    await screen.findByTitle('Verified Flutter preview');
    expect(screen.queryByRole('region', { name: 'Preview status' })).toBeNull();
  });

  it('changes the preview viewport and opens the visual context composer', async () => {
    mocks.request.mockImplementation((path: string) => Promise.resolve(path.includes('/jobs?default_thread=true') ? []
      : { status: 'ready', url: 'https://preview.example/preview/a/' }));
    render(<PythonEngineProvider project={project}><PythonEnginePreview /><PythonEngineConversation /></PythonEngineProvider>);
    const frame = await screen.findByTitle('Verified Flutter preview');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
    const viewport = screen.getByRole('group', { name: 'Viewport' });
    for (const [name, device] of [['Tablet', 'tablet'], ['Mobile', 'phone'], ['Desktop', 'desktop']]) {
      const button = screen.getByRole('button', { name });
      fireEvent.click(button);
      expect(viewport.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
      expect(button.getAttribute('aria-pressed')).toBe('true');
      expect(frame.getAttribute('data-device')).toBe(device);
      expect(screen.getByTitle('Verified Flutter preview')).toBe(frame);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Describe a visual edit' }));
    const layer = screen.getByRole('application', { name: 'Select a preview element' });
    fireEvent.keyDown(layer, { key: 'Escape' });
    expect(screen.queryByRole('application')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Describe a visual edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit whole screen' }));
    expect(mocks.setActiveView).toHaveBeenCalledWith('ai-builder');
    expect(screen.getByRole('group', { name: 'Visual edit context' })).toBeTruthy();
  });
  it('picks the smallest matching control and supports reverse drags and blank canvas', () => {
    const size = {width:390,height:844};
    const point = {x:45,y:80};
    const child = {...point,width:50,height:20,label:'Save'};
    const parent = {x:0,y:0,width:390,height:110,label:'Toolbar'};
    expect(selectionBox(point,undefined,[parent,child],size)).toEqual(child);
    expect(selectionBox(point,{x:90,y:150},[child],size)).toEqual({...point,width:45,height:70,label:'Selected region'});
    expect(selectionBox({x:389,y:843},undefined,[],size)).toMatchObject({x:342,y:796});
  });
  it('inspects the selected viewport, shows its capture and drops stale results', async () => {
    mocks.request.mockImplementation((path: string) => {
      if (path.endsWith('/inspect')) return Promise.resolve({ image: 'abc', tree: 'button Add one', errors: [], network_errors: [] });
      if (path.endsWith('/preview')) return Promise.resolve({ status: 'ready', url: 'https://preview.example/preview/a/' });
      return Promise.resolve([]);
    });
    render(<PythonEngineProvider project={project}><PythonEnginePreview /></PythonEngineProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Mobile' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect preview' }));
    await screen.findByText(/390 × 844 · Page loaded without errors/);
    expect(mocks.request).toHaveBeenCalledWith('projects/shop-project/preview/a/inspect', 'session token',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ width: 390, height: 844 }) }));
    fireEvent.click(screen.getByText('Screenshot and accessible controls'));
    expect(screen.getByAltText('Offline preview capture').getAttribute('src')).toBe('data:image/jpeg;base64,abc');
    expect(screen.getByText('button Add one')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Desktop' }));
    expect(screen.queryByText('button Add one')).toBeNull();
    mocks.request.mockRejectedValueOnce(new Error('Browser offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect preview' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Browser offline');
    fireEvent.click(screen.getByRole('button', { name: 'Close inspection' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('accepts logs only from its preview frame and persists them for repair', async () => {
    mocks.request.mockImplementation((path: string) => Promise.resolve(path.includes('/jobs?default_thread=true') ? []
      : { status: 'ready', url: 'https://preview.example/preview/a/' }));
    render(<PythonEngineProvider project={project}><PythonEnginePreview /></PythonEngineProvider>);
    const frame = await screen.findByTitle('Verified Flutter preview') as HTMLIFrameElement;
    const data = { type: 'flutterforge:runtime', level: 'error', text: 'Widget overflow' };
    fireEvent(window, new MessageEvent('message', { origin: 'https://evil.example', source: frame.contentWindow, data }));
    expect(screen.queryByText(/Preview logs/)).toBeNull();
    fireEvent(window, new MessageEvent('message', { origin: 'https://preview.example', source: frame.contentWindow, data }));
    expect(await screen.findByRole('button', { name: 'Fix runtime errors' })).toBeTruthy();
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith(
      'projects/shop-project/preview/a/logs', 'session token',
      { method: 'POST', body: JSON.stringify({ entries: [{ level: 'error', text: 'Widget overflow' }] }) },
    ));
  });

  it('creates a separate conversation and sends a design reference through the Python message API', async () => {
    const thread = { id: 'thread-1', title: 'Conversation 1' };
    mocks.request.mockImplementation((path: string) => {
      if (path.includes('/jobs?default_thread=true') || path.endsWith('/conversations')) return Promise.resolve([]);
      if (path === 'agents') return Promise.resolve([{ id: 'product' }, { id: 'flutter' }]);
      if (path.endsWith('/preview')) return Promise.resolve({ status: 'unavailable', url: null });
      if (path === 'projects' || path.endsWith('/files')) return Promise.resolve({ revision: 'base', files: base });
      if (path === 'health') return Promise.resolve({ web_search: 'none' });
      if (path === 'conversations') return Promise.resolve(thread);
      if (path === 'conversations/thread-1') return Promise.resolve({ ...thread, messages: [] });
      if (path === 'conversations/thread-1/messages') return Promise.resolve({ ...job, kind: 'chat', status: 'completed',
        result: { ...job.result!, reply: '**A design reference** received.' } });
      throw new Error(`Unexpected test request ${path}`);
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    const create = screen.getByRole('button', { name: 'New conversation' }) as HTMLButtonElement;
    await waitFor(() => expect(create.disabled).toBe(false));
    fireEvent.click(create);
    await screen.findByRole('option', { name: 'Conversation 1' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Action' }), { target: { value: 'chat' } });
    fireEvent.change(screen.getByLabelText('Design references'), {
      target: { files: [new File(['reference'], 'layout.png', { type: 'image/png' })] },
    });
    await screen.findByRole('button', { name: 'Remove layout.png' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Instructions' }), { target: { value: 'Describe the layout' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('A design reference')).toBeTruthy();
    expect(screen.queryByText(/\*\*A design reference/)).toBeNull();
    const call = mocks.request.mock.calls.find(([path]) => path === 'conversations/thread-1/messages');
    expect(JSON.parse(call?.[2].body)).toMatchObject({
      kind: 'chat', prompt: 'Describe the layout',
      images: [{ name: 'layout.png', media_type: 'image/png', data: 'cmVmZXJlbmNl' }],
    });
  });

  it('shows combined token usage when the engine reports tokens', async () => {
    const usageJob: PythonJob = { ...job, result: { ...job.result!, usage: [
      { task: 'plan', model: 'model', input_tokens: 1200, output_tokens: 500, cost: null },
      { task: 'build', model: 'model', input_tokens: 34, output_tokens: 67, cost: 0.01, duration_ms: 2300, attempts: 2 },
    ] } };
    mocks.request.mockImplementation((path: string) => Promise.resolve(path.includes('/jobs?default_thread=true')
      ? [usageJob] : { status: 'unavailable', url: null }));
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    expect(await screen.findByText(`${(1234).toLocaleString()} in · ${(567).toLocaleString()} out`)).toBeTruthy();
    expect(screen.getByText(/Agent performance · Cost unavailable/)).toBeTruthy();
    expect(screen.getByText(/2.3s · 2 attempts/)).toBeTruthy();
    expect(screen.queryByText(/running \d+s$/)).toBeNull();
  });

  it('hides the token usage line when every token count is null', async () => {
    const nullUsageJob: PythonJob = { ...job, result: { ...job.result!, usage: [
      { task: 'plan', model: 'model', input_tokens: null, output_tokens: null, cost: null },
    ] } };
    mocks.request.mockImplementation((path: string) => Promise.resolve(path.includes('/jobs?default_thread=true')
      ? [nullUsageJob] : { status: 'unavailable', url: null }));
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    await screen.findByText('Review required');
    expect(screen.queryByText(/ in · .* out$/)).toBeNull();
  });

  it('presents the prompt as a user message and the reply as an assistant message', async () => {
    const answered: PythonJob = { ...job, status: 'completed',
      result: { ...job.result!, reply: 'Here is **your** plan.' } };
    mocks.request.mockImplementation((path: string) => Promise.resolve(
      path.includes('/jobs?default_thread=true') ? [answered] : { status: 'unavailable', url: null }));
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    const userMessage = await screen.findByRole('article', { name: /user message/ });
    expect(userMessage.textContent).toContain('Build a catalog');
    expect(screen.getByText(/Here is/)).toBeTruthy();
  });

  it('edits a prompt, rates a reply locally and regenerates completed chat through a new turn', async () => {
    const answered = { ...job, kind: 'chat', status: 'completed',
      result: { ...job.result!, reply: 'See the docs [1].\n\nSources:\n1. Flutter — https://flutter.dev', changes: [] } };
    mocks.request.mockImplementation(async (path: string) => {
      if (path.includes('/jobs?default_thread=true')) return [answered];
      if (path.endsWith('/files')) return { revision: 'base', files: base };
      if (path.endsWith('/chat')) return { ...answered, id: 'job-2' };
      return [];
    });
    render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit message' }));
    expect((screen.getByLabelText('Instructions') as HTMLTextAreaElement).value).toBe(job.prompt);
    expect(screen.getByText(/See the docs/).querySelector('button')?.getAttribute('aria-label')).toContain('flutter.dev');
    const good = screen.getByRole('button', { name: 'Good response' });
    fireEvent.click(good);
    expect(good.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Bad response' }));
    expect(good.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Retry reply' }));
    await waitFor(() => expect(mocks.request.mock.calls.some(([path]) => path.endsWith('/chat'))).toBe(true));
    expect(mocks.request.mock.calls.some(([path]) => path.endsWith('/retry'))).toBe(false);
  });

  it('ticks an elapsed label while the job is running', async () => {
    vi.useFakeTimers();
    try {
      const running: PythonJob = { ...job, status: 'running' };
      mocks.request.mockImplementation((path: string) => {
        if (path.includes('/jobs?default_thread=true')) return Promise.resolve([running]);
        if (path === 'jobs/job-1') return Promise.resolve(running);
        return Promise.resolve({ status: 'unavailable', url: null });
      });
      render(<PythonEngineProvider project={project}><PythonEngineConversation /></PythonEngineProvider>);
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(screen.getByText(/running 0s$/)).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.getByText(/running 1s$/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

});

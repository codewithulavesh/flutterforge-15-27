// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import * as engineClient from '@/agent/engineClient';
import { AIBuilderPanel } from './AIBuilderPanel';
import { useTerminalStore } from '@/stores/terminal.store';
import { useActivityStore } from '@/stores/activity.store';

beforeEach(() => { sessionStorage.clear(); });

const { projectState, sendMessageMock, teamClientMock, refreshEngineerMock, engineSession } = vi.hoisted(() => {
  const sendMessageMock = vi.fn();
  return {
    sendMessageMock,
    engineSession: { state: null as engineClient.EngineerStatus | null, events: [] as engineClient.EngineerEvent[], error: '', refresh: vi.fn() },
    teamClientMock: { eligibility: vi.fn(), start: vi.fn(), state: vi.fn(), cancel: vi.fn() },
    refreshEngineerMock: vi.fn(),
    projectState: {
      messages: [],
      sendMessage: sendMessageMock,
      currentProject: { id: 'project-1', name: 'Demo', description: 'A sample project.' },
      conversation: null,
      files: [],
      loadFiles: vi.fn(),
      repairBuild: vi.fn(),
      stopRepair: vi.fn(),
      newConversation: vi.fn(),
      generatingIn: null,
    },
  };
});

vi.mock('./EngineerControls', () => ({ EngineerControls: () => <section aria-label="Engineer execution controls" /> }));
vi.mock('./useEngineerSession', () => ({
  refreshEngineerSession: refreshEngineerMock,
  useEngineerSession: () => engineSession,
}));
vi.mock('@/agent/teamClient', async importOriginal => ({
  ...(await importOriginal<typeof import('@/agent/teamClient')>()), teamClient: teamClientMock,
}));

vi.mock('@/stores/project.store', () => {
  // Zustand-compatible stand-in: callable as a hook (with or without a
  // selector) plus the statics the panel uses (setState/getState).
  const useProjectStore = ((selector?: (state: typeof projectState) => unknown) => (
    typeof selector === 'function' ? selector(projectState) : projectState
  )) as unknown as {
    (selector?: (state: typeof projectState) => unknown): unknown;
    setState: (partial: unknown | ((state: typeof projectState) => Record<string, unknown>)) => void;
    getState: () => typeof projectState;
    subscribe: (listener: (state: typeof projectState) => void) => () => void;
  };
  useProjectStore.setState = (partial) => {
    const next = (typeof partial === 'function' ? partial(projectState) : partial) as Record<string, unknown>;
    Object.assign(projectState, next);
  };
  useProjectStore.getState = () => projectState;
  useProjectStore.subscribe = () => () => {};
  return { useProjectStore };
});
vi.mock('@/stores/workspace.store', () => ({
  useWorkspaceStore: () => ({ openFile: vi.fn(), activeFile: null }),
}));
vi.mock('@/stores/preview.store', () => ({
  usePreviewStore: () => ({ getSession: vi.fn(() => null) }),
}));
vi.mock('@/agent/chatContext', () => ({
  ChatContextHandler: { build: () => ({
    summary: 'A sample project.',
    fileCount: 0,
    screenCount: 0,
    backend: 'local',
    history: [],
    tokenEstimate: 10,
    activeFile: null,
  }) },
}));
vi.mock('@/components/ui/toast-events', () => ({ toast: vi.fn() }));
vi.mock('@/components/BrandLogo', () => ({ BrandLogo: () => <span>Logo</span> }));
vi.mock('@/features/workspace/AgentActivityPopover', () => ({ AgentActivityPopover: () => null }));
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-state">{JSON.stringify(location.state ?? {})}</output>;
}

beforeEach(() => {
  engineSession.state = null; engineSession.events = []; engineSession.error = ''; engineSession.refresh.mockReset();
  teamClientMock.eligibility.mockReset().mockResolvedValue({ eligible: false });
  teamClientMock.start.mockReset();
  teamClientMock.state.mockReset();
  teamClientMock.cancel.mockReset();
  projectState.loadFiles.mockReset().mockResolvedValue(undefined);
  refreshEngineerMock.mockReset().mockResolvedValue(undefined);
});

// jsdom's ResizeObserver reports entries without borderBoxSize, which crashes
// Radix's useSize (entry.borderBoxSize[0].inlineSize). Stub it with a no-op.
class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  writable: true,
  value: NoopResizeObserver,
});

describe('AIBuilderPanel realtime chat', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    sendMessageMock.mockReset();
    projectState.messages = [];
    projectState.conversation = null;
    useTerminalStore.setState({
      isGenerating: false,
      isAnswering: false,
      currentPhase: null,
      generationError: null,
      lines: [],
      liveFiles: [],
    });
    useActivityStore.getState().clear();
  });

  afterEach(() => {
    cleanup();
    useActivityStore.getState().clear();
    useTerminalStore.setState({ isAnswering: false, isGenerating: false, currentPhase: null, generationError: null });
  });

  it('opens skills and MCP configuration directly from the chat header', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Configure skills and MCP tools' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Agent configuration')).toBeTruthy();
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('restores a review plan without building until explicit approval', async () => {
    sessionStorage.setItem('ff-review-plan:project-1', 'Preserve the cart and test checkout.');
    sendMessageMock.mockResolvedValue({ mode: 'chat' });
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    expect((screen.getByLabelText('Review your requirements') as HTMLTextAreaElement).value).toContain('Preserve the cart');
    expect(sendMessageMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Approve requirements & build' }));
    await waitFor(() => expect(sendMessageMock).toHaveBeenCalledWith('project-1', expect.stringContaining('Preserve the cart'), expect.any(Function), expect.objectContaining({ executionMode: 'build' })));
    await waitFor(() => expect(sessionStorage.getItem('ff-review-plan:project-1')).toBeNull());
  });

  it('retries a failed plan through the planner even after switching modes', async () => {
    const planner = vi.spyOn(engineClient, 'requestProjectPlan')
      .mockRejectedValueOnce(new Error('Model call failed: 401'))
      .mockResolvedValueOnce({ plan: 'Add the cart screen.' });
    try {
      const user = userEvent.setup();
      render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
      await user.selectOptions(screen.getByLabelText('Generation mode'), 'plan');
      await user.type(screen.getByLabelText('Message your AI engineer'), 'Plan a cart');
      await user.click(screen.getByRole('button', { name: 'Send message' }));
      await user.selectOptions(screen.getByLabelText('Generation mode'), 'build');
      await user.click(await screen.findByRole('button', { name: 'Retry request' }));
      const plan = await screen.findByLabelText<HTMLTextAreaElement>('Review your requirements');
      expect(plan.value).toBe('Add the cart screen.');
      expect(planner).toHaveBeenLastCalledWith('project-1', 'Plan a cart', expect.any(AbortSignal), projectState.files);
      expect(sendMessageMock).not.toHaveBeenCalled();
    } finally {
      planner.mockRestore();
    }
  });

  it('renders chat tokens before the send request finishes', async () => {
    let finishRequest: ((result: { mode: 'chat' }) => void) | undefined;
    sendMessageMock.mockImplementation((_projectId, _content, _progress, options) => {
      options.onToken('The answer is arriving ');
      return new Promise((resolve) => { finishRequest = resolve; });
    });
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <AIBuilderPanel variant="page" />
      </MemoryRouter>,
    );

    await user.type(screen.getByRole('textbox', { name: 'Message your AI engineer' }), 'How does this project work?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText('The answer is arriving')).toBeTruthy();
    expect(sendMessageMock).toHaveBeenCalledOnce();
    finishRequest?.({ mode: 'chat' });
    await waitFor(() => expect(useTerminalStore.getState().isAnswering).toBe(false));
  });

  it('shows server setup guidance and preserves the prompt after a model 401', async () => {
    sendMessageMock.mockRejectedValue(new Error('Model call failed: 401 The provider rejected the configured credentials.'));
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    const composer = screen.getByRole('textbox', { name: 'Message your AI engineer' }) as HTMLTextAreaElement;
    await user.type(composer, 'Build a calendar');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Model provider sign-in failed')).toBeTruthy();
    await user.click(screen.getByText('Server setup'));
    expect(screen.getByText('OPENROUTER_API_KEY')).toBeTruthy();
    expect(composer.value).toBe('Build a calendar');
  });

  it('sends Chat mode and keeps retries read-only after switching the composer to Build', async () => {
    sendMessageMock.mockRejectedValue(new Error('Provider unavailable'));
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Generation mode' }), 'chat');
    await user.type(screen.getByRole('textbox', { name: 'Message your AI engineer' }), 'Explain the architecture');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Provider unavailable')).toBeTruthy();
    expect(sendMessageMock.mock.calls[0][3].executionMode).toBe('chat');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Generation mode' }), 'build');
    await user.click(screen.getByRole('button', { name: 'Retry request' }));
    await waitFor(() => expect(sendMessageMock).toHaveBeenCalledTimes(2));
    expect(sendMessageMock.mock.calls[1][3].executionMode).toBe('chat');
  });

  it('starter suggestions populate an editable request without silently executing it', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Review this project' }));
    expect((screen.getByRole('textbox', { name: 'Message your AI engineer' }) as HTMLTextAreaElement).value).toContain('Inspect the existing code');
    expect(sendMessageMock).not.toHaveBeenCalled();
  });
});

describe('AIBuilderPanel team builds', () => {
  beforeEach(() => {
    sendMessageMock.mockReset().mockResolvedValue({ mode: 'generation' });
    projectState.messages = [];
    projectState.files = [];
  });
  afterEach(cleanup);

  it('shows paid build evidence, refreshes the verified preview, then sends a simple edit through the single engineer', async () => {
    teamClientMock.eligibility.mockResolvedValue({ eligible: true, workerLimit: 2 });
    teamClientMock.start.mockResolvedValue({ runId: 'team-1' });
    teamClientMock.state.mockResolvedValue({
      runId: 'team-1', status: 'completed',
      assignments: [{ id: 'ui', role: 'ui_engineer', task: 'Build the dashboard layout.', status: 'completed', attempt: 1 }],
      checks: [{ id: 'flutter build web', status: 'passed' }],
      budget: { spentMicros: 125000, reservedMicros: 0 },
      diff: [{ path: 'lib/widget.dart', action: 'created', patch: '+Widget render;' }],
      rollback: { checkpointId: 'prior-checkpoint' },
    });
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    const mode = await screen.findByRole('combobox', { name: 'Execution mode' });
    expect((mode as HTMLSelectElement).value).toBe('auto');
    const input = screen.getByRole('textbox', { name: 'Message your AI engineer' });
    await user.type(input, 'Use two agents to build a stats and profile dashboard');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText('ui engineer')).toBeTruthy();
    expect(screen.getByText('Build the dashboard layout.')).toBeTruthy();
    expect(screen.getByText('flutter build web')).toBeTruthy();
    expect(screen.getByText('$0.125')).toBeTruthy();
    expect(screen.getByText('lib/widget.dart')).toBeTruthy();
    expect(screen.getByText('prior-checkpoint')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View rollback checkpoints' })).toBeTruthy();
    expect(projectState.loadFiles).toHaveBeenCalledWith('project-1');
    expect(refreshEngineerMock).toHaveBeenCalledWith('project-1');
    expect(teamClientMock.start).toHaveBeenCalledWith('project-1', { prompt: 'Use two agents to build a stats and profile dashboard', requestId: expect.any(String) }, expect.any(AbortSignal));
    expect(sendMessageMock).not.toHaveBeenCalled();

    expect((mode as HTMLSelectElement).value).toBe('auto');
    await user.type(input, 'Rename the heading');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(sendMessageMock).toHaveBeenCalledWith('project-1', 'Rename the heading', expect.any(Function), expect.objectContaining({ executionMode: 'build' }));
  });

  it('reuses the request ID when retrying a submission with an unknown result', async () => {
    teamClientMock.eligibility.mockResolvedValue({ eligible: true });
    teamClientMock.start.mockRejectedValue(new Error('Connection lost'));
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Execution mode' }), 'team');
    const input = screen.getByRole('textbox', { name: 'Message your AI engineer' });
    await user.type(input, 'Build a dashboard');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Connection lost')).toBeTruthy();
    expect((input as HTMLTextAreaElement).value).toBe('Build a dashboard');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(teamClientMock.start).toHaveBeenCalledTimes(2);
    expect(teamClientMock.start.mock.calls[1][1].requestId).toBe(teamClientMock.start.mock.calls[0][1].requestId);
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('rechecks team eligibility when a single engineer bootstraps the project', async () => {
    teamClientMock.eligibility.mockResolvedValueOnce({ eligible: false }).mockResolvedValue({ eligible: true, workerLimit: 2 });
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    await waitFor(() => expect(teamClientMock.eligibility).toHaveBeenCalledOnce());
    expect(screen.queryByRole('combobox', { name: 'Execution mode' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Message your AI engineer' }), 'Build the first screen');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('combobox', { name: 'Execution mode' })).toBeTruthy();
    expect(sendMessageMock).toHaveBeenCalledOnce();
  });

  it('reconnects to an admitted build after a downgrade and forwards cancellation to the team API', async () => {
    teamClientMock.eligibility.mockResolvedValue({ eligible: false, activeRunId: 'team-1' });
    teamClientMock.state.mockResolvedValue({ runId: 'team-1', status: 'running', assignments: [] });
    teamClientMock.cancel.mockResolvedValue({ accepted: true });
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Cancel team build' }));
    expect(teamClientMock.cancel).toHaveBeenCalledWith('project-1', 'team-1', expect.any(AbortSignal));
    expect(screen.queryByRole('combobox', { name: 'Execution mode' })).toBeNull();
  });
});

describe('AIBuilderPanel retry and wizard handoff', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    sendMessageMock.mockReset();
    sendMessageMock.mockResolvedValue({ mode: 'generation', fileCount: 2, verified: true } as never);
    projectState.messages = [];
    projectState.files = [];
    projectState.conversation = { id: 'conv-1', project_id: 'project-1' } as never;
    localStorage.setItem('openrouter_api_key', 'test-key');
    useTerminalStore.setState({ lines: [], isGenerating: false, isAnswering: false, generationError: null });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('retries a generated project as a targeted repair, never a full rebuild', async () => {
    projectState.messages = [
      { id: 'm1', role: 'user', content: 'Build a habit tracker' },
      { id: 'm2', role: 'assistant', content: 'Generated the app' },
    ] as never;
    projectState.files = [{ path: 'lib/main.dart', content: 'void main() {}' }] as never;

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    window.dispatchEvent(new Event('ff:retry-last'));

    await waitFor(() => expect(sendMessageMock).toHaveBeenCalledOnce());
    const options = sendMessageMock.mock.calls[0][3];
    expect(options.isRepair).toBe(true);
    expect(options.isInitialGeneration).toBe(false);
    expect(options.repairRound).toBe(1);
    expect(options.autoRepairBuild).toBe(true);
  });

  it('consumes the wizard handoff once for a brand-new project and clears route state', async () => {
    localStorage.setItem('ff-handoff:project-1', 'Build a habit tracker');

    render(
      <MemoryRouter initialEntries={[{ pathname: '/project/project-1', state: { richPrompt: 'Build a habit tracker' } }]}>
        <AIBuilderPanel variant="page" />
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => expect(sendMessageMock).toHaveBeenCalledOnce(), { timeout: 2000 });
    expect(sendMessageMock.mock.calls[0][3].isInitialGeneration).toBe(true);
    expect(localStorage.getItem('ff-handoff:project-1')).toBeNull();
    await waitFor(() => {
      expect(screen.getByTestId('location-state').textContent).not.toContain('richPrompt');
    });
  });

  it('keeps the handoff pending until the existing conversation has loaded', async () => {
    localStorage.setItem('ff-handoff:project-1', 'Build a habit tracker');
    const { rerender } = render(<MemoryRouter><AIBuilderPanel handoffReady={false} /></MemoryRouter>);
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('ff-handoff:project-1')).toBe('Build a habit tracker');
    projectState.messages = [{ id: 'saved', role: 'user', content: 'An existing request' }] as never;
    rerender(<MemoryRouter><AIBuilderPanel handoffReady /></MemoryRouter>);
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('ff-handoff:project-1')).toBeNull();
  });

  it('never auto-starts a handoff over an existing conversation with files', async () => {
    localStorage.setItem('ff-handoff:project-1', 'Build a habit tracker');
    projectState.messages = [{ id: 'm1', role: 'user', content: 'Build a habit tracker' }] as never;
    projectState.files = [{ path: 'lib/main.dart', content: 'void main() {}' }] as never;

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('ff-handoff:project-1')).toBeNull();
  });
});
describe('AIBuilderPanel stop, keyboard and accessibility', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    sendMessageMock.mockReset();
    projectState.messages = [];
    projectState.files = [];
    projectState.conversation = { id: 'conv-1', project_id: 'project-1' } as never;
    localStorage.setItem('openrouter_api_key', 'test-key');
    useTerminalStore.setState({
      isGenerating: false,
      isAnswering: false,
      currentPhase: null,
      generationError: null,
      lines: [],
      liveFiles: [],
    });
    useActivityStore.getState().clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    useTerminalStore.setState({ isAnswering: false, isGenerating: false, currentPhase: null, generationError: null });
  });

  it('shows Stop only while streaming, cancels the request and retains the partial reply', async () => {
    sendMessageMock.mockImplementation((_projectId, _content, _progress, options) => {
      options.onToken('The answer is arriving ');
      return new Promise(() => {});
    });
    const user = userEvent.setup();

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);

    // Idle: no stop control at all, only the submit control.
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    const textarea = screen.getByRole('textbox', { name: 'Message your AI engineer' });
    await user.type(textarea, 'How does this project work?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    // While the stream is in flight the stop control is visible and focusable.
    const stop = await screen.findByRole('button', { name: 'Stop' });
    expect(stop).toBeTruthy();
    stop.focus();
    expect(document.activeElement).toBe(stop);
    expect(await screen.findByText('The answer is arriving')).toBeTruthy();

    await user.click(stop);

    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(useTerminalStore.getState().isAnswering).toBe(false);
    expect(useTerminalStore.getState().isGenerating).toBe(false);

    // Cancellation retains streamed text visibly rather than inventing a completed reply.
    expect(screen.getByText('The answer is arriving')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Stopped');
    expect(sendMessageMock.mock.calls[0][3].signal.aborted).toBe(true);
  });

  it('sends on Enter and treats Shift+Enter as a newline, not a send', async () => {
    sendMessageMock.mockResolvedValue({ mode: 'chat' } as never);
    const user = userEvent.setup();

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    const textarea = screen.getByRole('textbox', { name: 'Message your AI engineer' }) as HTMLTextAreaElement;

    await user.type(textarea, 'first line{Shift>}{Enter}{/Shift}second line');
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(textarea.value).toContain('\n');

    await user.type(textarea, '{Enter}');
    await waitFor(() => expect(sendMessageMock).toHaveBeenCalledOnce());
    const content = sendMessageMock.mock.calls[0][1] as string;
    expect(content).toContain('first line');
    expect(content).toContain('second line');
  });

  it('closes an open popover or dialog with Escape', async () => {
    const user = userEvent.setup();

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);

    // Panel-owned dialog (Escape handled by the panel's keydown listener).
    await user.click(screen.getByRole('button', { name: 'Tools' }));
    await user.click(screen.getByRole('menuitem', { name: 'Manage skills' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Radix menu (Escape handled natively by the primitive).
    await user.click(screen.getByRole('button', { name: 'Tools' }));
    await user.click(screen.getByRole('menuitem', { name: 'Attach a project file' }));
    expect(await screen.findByText('No project files yet.')).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('No project files yet.')).toBeNull());
  });

  it('keeps a touch keyboard newline in the draft until Send is tapped', async () => {
    const user = userEvent.setup();
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: query === '(pointer: coarse)', media: query,
      addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(), onchange: null,
    }));
    try {
      sendMessageMock.mockReset().mockResolvedValue({ mode: 'chat' });
      render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
      const input = screen.getByRole('textbox', { name: 'Message your AI engineer' }) as HTMLTextAreaElement;
      await user.type(input, 'First line{Enter}Second line');
      expect(input.value).toBe('First line\nSecond line');
      expect(sendMessageMock).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Send message' }));
      expect(sendMessageMock).toHaveBeenCalledTimes(1);
    } finally {
      media.mockRestore();
    }
  });

  it('gives every icon-only button an accessible name', () => {
    projectState.messages = [
      { id: 'm1', role: 'user', content: 'Build a habit tracker' },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Generated the app',
        tool_calls: null,
        changed_files: null,
        metadata: {},
        created_at: new Date().toISOString(),
      },
    ] as never;
    projectState.files = [{ path: 'pubspec.yaml', content: 'name: demo', is_directory: false }] as never;

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);

    const buttons = screen.getAllByRole('button');
    const iconOnly = buttons.filter((button) => (button.textContent ?? '').trim().length === 0);
    expect(screen.getByRole('button', { name: 'Tools' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send message' }).textContent).toContain('Send');
    expect(screen.queryByRole('menuitem')).toBeNull();
    for (const button of iconOnly) {
      const label = button.getAttribute('aria-label') ?? '';
      expect(
        label.length,
        `icon-only button is missing an accessible name: ${button.outerHTML.slice(0, 160)}`,
      ).toBeGreaterThan(0);
    }
  });

  it('retries with the last USER message, never the assistant reply', async () => {
    sendMessageMock.mockResolvedValue({ mode: 'generation', fileCount: 1, verified: true } as never);
    projectState.messages = [
      { id: 'm1', role: 'user', content: 'USER_SENTINEL build a habit tracker' },
      { id: 'm2', role: 'assistant', content: 'ASSISTANT_SENTINEL generated everything' },
      { id: 'm3', role: 'user', content: 'USER_SENTINEL add dark mode' },
      { id: 'm4', role: 'assistant', content: 'ASSISTANT_SENTINEL dark mode shipped' },
    ] as never;
    projectState.files = [{ path: 'lib/main.dart', content: 'void main() {}' }] as never;

    render(<MemoryRouter><AIBuilderPanel variant="page" /></MemoryRouter>);
    window.dispatchEvent(new Event('ff:retry-last'));

    await waitFor(() => expect(sendMessageMock).toHaveBeenCalledOnce());
    const content = sendMessageMock.mock.calls[0][1] as string;
    expect(content).toBe('USER_SENTINEL add dark mode');
    expect(content).not.toContain('ASSISTANT_SENTINEL');
  });
});


describe('Studio integration regressions', () => {
  beforeEach(() => {
    projectState.messages = []; projectState.files = []; projectState.generatingIn = null;
    sendMessageMock.mockReset().mockResolvedValue({ mode: 'chat' });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('uploads a text attachment without calling hooks inside the event handler', async () => {
    const { container } = render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    const file = new File(['Keep the checkout accessible'], 'requirements.txt', { type: 'text/plain' });
    Object.defineProperty(file, 'text', { value: async () => 'Keep the checkout accessible' });
    const upload = container.querySelector('input[type="file"][accept^=".txt"]')!;
    fireEvent.change(upload, { target: { files: [file] } });
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Message your AI engineer' }) as HTMLTextAreaElement).value).toContain('requirements.txt\nKeep the checkout accessible'));
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('reconnects to a running engineer and sends direction and cancellation to the backend', async () => {
    engineSession.state = { threadId: 't', runId: 'r', status: 'executing', changedFiles: [] };
    const request = vi.spyOn(engineClient, 'engineerRequest').mockResolvedValue({});
    const user = userEvent.setup();
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    expect((screen.getByRole('textbox', { name: 'Message your AI engineer' }) as HTMLTextAreaElement).disabled).toBe(true);
    await user.type(screen.getByLabelText('Direction for this run'), 'Keep the current colors');
    await user.click(screen.getByRole('button', { name: 'Send direction' }));
    expect(request).toHaveBeenCalledWith('project-1', 'instruction', { instruction: 'Keep the current colors' });
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(request).toHaveBeenCalledWith('project-1', 'cancel', {});
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('restores resume controls for a paused run without offering a second pause', async () => {
    engineSession.state = { threadId: 't', runId: 'r', status: 'paused', changedFiles: [] };
    const request = vi.spyOn(engineClient, 'engineerRequest').mockResolvedValue({});
    render(<MemoryRouter><AIBuilderPanel /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Pause execution' })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Resume execution' }));
    expect(request).toHaveBeenCalledWith('project-1', 'resume', {});
  });
});

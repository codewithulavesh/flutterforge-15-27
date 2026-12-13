import { MetalPromptBar } from '@/components/ui/metal-prompt-bar';
import { ThinkingState } from '@/components/ui/ai-thinking-and-tool-calls';
import { executionTrace } from './chat/executionTrace';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown';
import { EngineerError } from './EngineerError';
import { requestedTeamSize } from '../../../server/platform/teams/teamIntent';
import { requestProjectPlan } from '@/agent/engineClient';
import { engineerRequest, listEngineModels, type EngineModelOption } from '@/agent/engineClient';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, ImagePlus, MessagesSquare, SlidersHorizontal, Code2, FileCode2, FolderOpen, Plus, RotateCcw, X, Pause, Play } from 'lucide-react';
import { useProjectStore, type SendMessageOptions } from '@/stores/project.store';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useTerminalStore } from '@/stores/terminal.store';
import { ChatTranscript } from './chat/ChatTranscript';
import type { TranscriptMessage } from './chat/ChatTranscript';
import { isAbortError } from '@/agent/chatTypes';
import { SkillsModal } from './SkillsModal';
import { TeamRunProgress } from './TeamRunProgress';
import { useTeamRun } from './useTeamRun';
import { refreshEngineerSession, useEngineerSession } from './useEngineerSession';
import './workspace-engine.css';
import './team-run.css';

const suggestions = [
  { label: 'Plan a feature', mode: 'plan', prompt: 'Help me plan this feature: ' },
  { label: 'Review this project', mode: 'chat', prompt: 'Inspect the existing code and explain the architecture, what works, and what needs attention.' },
  { label: 'Find and fix a bug', mode: 'build', prompt: 'Inspect the project for bugs. Explain your findings and fix issues you can verify.' },
] as const;

const RUN_STATUS_LABELS: Record<string, string> = {
  idle: 'Ready',
  reasoning: 'Working',
  executing: 'Running tools',
  awaiting_approval: 'Waiting for approval',
  paused: 'Paused',
  verifying: 'Verifying',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
};
const runStatusLabel = (status: string) => RUN_STATUS_LABELS[status] ?? status.replaceAll('_', ' ');
export function AIBuilderPanel({ variant = 'panel', handoffReady = true }: { variant?: 'panel' | 'page'; handoffReady?: boolean }) {
  const { currentProject, messages, files, sendMessage, generatingIn, loadFiles } = useProjectStore();
  const workspace = useWorkspaceStore();
  const sourceReady = files.some(file => file.path === 'pubspec.yaml') && files.some(file => file.path === 'lib/main.dart');
  const team = useTeamRun(currentProject?.id, sourceReady);
  const [execution, setExecution] = useState<'auto' | 'single' | 'team'>('auto');
  const [teamInputError, setTeamInputError] = useState('');
  const location = useLocation(); const navigate = useNavigate();
  const [input, setInput] = useState(''); const [reply, setReply] = useState('');
  const requestedWorkers = requestedTeamSize(input);
  const teamSelected = execution === 'team' || (execution === 'auto' && requestedWorkers !== undefined && requestedWorkers !== 1);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [progress, setProgress] = useState(''); const [attachments, setAttachments] = useState<string[]>([]);
  const [mode, setMode] = useState<'chat' | 'build' | 'plan'>('build');
  const [plan, updatePlan] = useState('');
  const setPlan = (value: string) => {
    updatePlan(value);
    if (!currentProject?.id) return;
    try {
      if (value) sessionStorage.setItem(`ff-review-plan:${currentProject.id}`, value);
      else sessionStorage.removeItem(`ff-review-plan:${currentProject.id}`);
    } catch { /* Plan review remains available when browser storage is disabled. */ }
  };
  const [images, setImages] = useState<Array<{name: string; dataUrl: string}>>([]);
  const imageUpload = useRef<HTMLInputElement>(null);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const session = useEngineerSession(currentProject?.id);
  const [models, setModels] = useState<EngineModelOption[]>([{ id: '', label: 'Server default', kind: 'default' }]);
  const [localModel, setLocalModel] = useState('');
  const [effort, setEffort] = useState<'auto' | 'low' | 'medium' | 'high'>('auto');
  useEffect(() => {
    try { const saved = localStorage.getItem(`ff-effort:${currentProject?.id}`); setEffort(saved === 'low' || saved === 'medium' || saved === 'high' ? saved : 'auto'); } catch { setEffort('auto'); }
  }, [currentProject?.id]);
  const [approvalNote, setApprovalNote] = useState('');
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState('');
  const [controlBusy, setControlBusy] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [controlNotice, setControlNotice] = useState('');
  const abort = useRef<AbortController | null>(null); const sending = useRef(false);
  const upload = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null); const projectRef = useRef(currentProject?.id);
  const lastMode = useRef<typeof mode>('build');
  const lastPrompt = useRef(''); const pendingWizard = useRef<string | null>(null);
  projectRef.current = currentProject?.id;
  const engineActive = Boolean(session.state && !['idle', 'completed', 'failed', 'cancelled'].includes(session.state.status));
  const runningSingle = busy || engineActive || (!!currentProject && generatingIn === currentProject.id);
  const running = runningSingle || team.running || team.starting;
  const dirty = Object.entries(workspace.editorDrafts ?? {}).some(([path, content]) => files.find(file => file.path === path)?.content !== content);

  const engineStatus = session.state?.status ?? '';
  const engineTerminal = !engineStatus || ['idle', 'completed', 'failed', 'cancelled'].includes(engineStatus);
  async function decideApproval(approved: boolean) {
    const approval = session.state?.approval;
    const id = currentProject?.id;
    if (!approval || !id) return;
    setApprovalBusy(true); setApprovalError('');
    try {
      await engineerRequest(id, 'resume', { approvalId: approval.id, approved, ...(approvalNote.trim() ? { instruction: approvalNote.trim() } : {}) });
      setApprovalNote('');
      await session.refresh();
    } catch (err) {
      setApprovalError(err instanceof Error ? err.message : String(err));
    } finally { setApprovalBusy(false); }
  }
  async function controlRun(action: 'pause' | 'resume' | 'cancel' | 'instruction') {
    const id = projectRef.current;
    if (!id || controlBusy) return;
    setControlBusy(true); setApprovalError(''); setControlNotice('');
    try {
      await engineerRequest(id, action, action === 'instruction' || (action === 'resume' && instruction.trim()) ? { instruction: instruction.trim() } : {});
      if (projectRef.current !== id) return;
      if (action === 'instruction' || action === 'resume') setInstruction('');
      setControlNotice(action === 'instruction' ? 'Direction saved for the next step.' : action === 'pause' ? 'Pause requested. The current operation will finish first.' : action === 'cancel' ? 'Cancellation requested.' : 'Resuming execution.');
      await session.refresh();
    } catch (err) { if (projectRef.current === id) setApprovalError(err instanceof Error ? err.message : String(err)); }
    finally { if (projectRef.current === id) setControlBusy(false); }
  }
  const activity = useMemo<TranscriptMessage[]>(() => {
    const runId = session.state?.runId;
    const lines: TranscriptMessage[] = [];
    for (const event of session.events) {
      if (runId && event.runId !== runId) continue;
      if (['token', 'status', 'tool_start', 'tool_end'].includes(event.type)) continue;
      let content = '';
      if (event.type === 'progress') content = event.message ?? '';
      else if (event.type === 'verification') content = `Verification ${event.ok === false ? 'failed' : 'passed'}${event.summary ? `: ${event.summary}` : ''}`;
      else if (event.type === 'instruction') content = `Direction received${event.content ? `: ${event.content}` : ''}`;
      else if (['completed', 'failed', 'cancelled'].includes(event.type)) content = event.message ?? event.summary ?? `Execution ${event.type}.`;
      else continue;
      if (!content || lines.at(-1)?.content === content) continue;
      lines.push({ id: `event-${event.seq}`, role: 'system', content, timestamp: event.at });
    }
    const updates = lines.splice(0);
    if (updates.length) lines.push({
      id: `updates-${runId ?? 'current'}`, role: 'system', content: '', timestamp: updates.at(-1)?.timestamp,
      children: <details className="studio-activity-log"><summary>Execution log · {updates.length} updates</summary><ol>{updates.map(update => <li key={update.id}>{update.content}</li>)}</ol></details>,
    });
    const trace = executionTrace(session.events, runId, !engineTerminal);
    if (trace.length) lines.push({ id: `trace-${runId ?? 'current'}`, role: 'system', content: '',
      timestamp: session.events.find(event => event.runId === runId)?.at,
      children: <ThinkingState nodes={trace} autoPlay={false} live={!engineTerminal} className="studio-tool-trace" /> });
    const approval = session.state?.approval;
    if (approval) lines.push({
      id: `approval-${approval.id}`,
      role: 'assistant',
      name: 'Approval needed',
      content: approval.reason,
      timestamp: Date.now(),
      children: <div className="chat-approval-actions">
        <details><summary>Review requested actions</summary><pre>{JSON.stringify(approval.calls, null, 2)}</pre></details>
        <input aria-label="Direction for the engineer" placeholder="Optional direction before approving…" value={approvalNote} maxLength={8000} disabled={approvalBusy} onChange={event => setApprovalNote(event.target.value)} />
        {approvalError && <p role="alert">{approvalError}</p>}
        <div className="chat-approval-buttons">
          <button type="button" className="engine-button-primary" disabled={approvalBusy} onClick={() => void decideApproval(true)}>Approve &amp; continue</button>
          <button type="button" className="engine-button-secondary" disabled={approvalBusy} onClick={() => void decideApproval(false)}>Reject</button>
        </div>
      </div>,
    });
    if (engineActive) lines.push({
      id: `guide-${runId ?? 'current'}`,
      role: 'assistant',
      name: 'Guide this run',
      content: 'Add direction without restarting the current run.',
      timestamp: Date.now(),
      children: <div className="chat-direction-actions">
        <input aria-label="Direction for this run" value={instruction} maxLength={8000} disabled={controlBusy} onChange={event => setInstruction(event.target.value)} placeholder="Add direction without restarting…" />
        <button type="button" disabled={controlBusy || !instruction.trim()} onClick={() => void controlRun('instruction')}>Send direction</button>
        {['paused', 'interrupted'].includes(engineStatus) && <p>Review the saved changes, then resume from the status bar.</p>}
      </div>,
    });
    return lines.slice(-40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.events, session.state, approvalNote, approvalBusy, approvalError, currentProject?.id, engineActive, engineStatus, instruction, controlBusy]);

  async function refreshProject(projectId: string) {
    await Promise.all([loadFiles(projectId), refreshEngineerSession(projectId)]);
  }

  const requestModeFor = (prompt: string): 'chat' | 'build' | 'plan' => {
    const saved = messages.findLast(message => message.role === 'user' && message.content === prompt)?.metadata?.executionMode;
    return saved === 'chat' || saved === 'plan' ? saved : 'build';
  };
  const projectId = currentProject?.id;
  const completedTeamRunId = team.run?.status === 'completed' ? team.run.runId : undefined;
  useEffect(() => {
    if (projectId && completedTeamRunId) void Promise.all([loadFiles(projectId), refreshEngineerSession(projectId)]).catch(() => {
      if (projectRef.current === projectId) setTeamInputError('The team build finished. Refresh the workspace to load the verified source.');
    });
  }, [projectId, completedTeamRunId, loadFiles]);

  useEffect(() => {
    try { setInput(sessionStorage.getItem(`ff-composer:${currentProject?.id}`) ?? ''); } catch { setInput(''); } setReply(''); setError(''); setAttachments([]); setImages([]); try { updatePlan(sessionStorage.getItem(`ff-review-plan:${currentProject?.id}`) ?? ''); } catch { updatePlan(''); } setProgress(''); setBusy(false); sending.current = false;
    setExecution('auto'); setTeamInputError('');
    // A project run outlives this view. Only an explicit Stop cancels it.
  }, [currentProject?.id]);
  useEffect(() => {
    setApprovalNote(''); setApprovalError(''); setControlBusy(false); setInstruction(''); setControlNotice('');
    try { setLocalModel(localStorage.getItem(`ff-model:${currentProject?.id}`) ?? ''); } catch { setLocalModel(''); }
    if (!currentProject?.id) return;
    const controller = new AbortController();
    listEngineModels(currentProject.id, controller.signal)
      .then(result => setModels(result.models))
      .catch(() => { /* The server default stays selectable when Ollama is unavailable. */ });
    return () => controller.abort();
  }, [currentProject?.id]);
  async function refreshModels() {
    if (!currentProject?.id) return;
    try { const result = await listEngineModels(currentProject.id); setModels(result.models); } catch { /* Keep the current list when Ollama or the server is unavailable. */ }
  }
  useEffect(() => {
    if (!currentProject?.id) return;
    const timer = setTimeout(() => {
      try { if (input) sessionStorage.setItem(`ff-composer:${currentProject.id}`, input); else sessionStorage.removeItem(`ff-composer:${currentProject.id}`); } catch { /* Session storage may be disabled. */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [input, currentProject?.id]);
  const submit = async (prompt = input, extra: SendMessageOptions = {}, requestMode: typeof mode = extra.executionMode ?? mode) => {
    if (!currentProject || sending.current || engineActive || team.running || team.starting || !prompt.trim()) return;
    if (requestMode === 'build' && dirty) { setError('Save your editor changes before starting a build.'); return; }
    const id = currentProject.id; const text = prompt.trim();
    sending.current = true; setBusy(true); setInput(''); setError(''); setReply(''); setProgress('Connecting to your project…');
    lastPrompt.current = text; lastMode.current = requestMode; const controller = new AbortController(); abort.current = controller;
    useTerminalStore.setState({ isAnswering: true, generationError: null });
    try {
      if (requestMode === 'plan') {
        if (images.length) throw new Error('Switch to Build to send image references.');
        const result = await requestProjectPlan(id, text, controller.signal, files);
        if (projectRef.current === id && !controller.signal.aborted) { setPlan(result.plan); setInput(text); }
        return;
      }
      const result = await sendMessage(id, text, message => { if (projectRef.current === id) setProgress(message); }, {
        ...extra, executionMode: requestMode, localModel: localModel || undefined, reasoningEffort: effort === 'auto' ? undefined : effort, images: images.map(image => image.dataUrl), signal: controller.signal, attachedFiles: attachments,
        onToken: token => { if (!controller.signal.aborted && projectRef.current === id) setReply(previous => previous + token); },
        onEvent: event => { if (projectRef.current === id) setProgress(event.message); },
        onFile: file => { if (projectRef.current === id) setProgress(`${file.action}: ${file.path}`); },
      });
      if (projectRef.current !== id || abort.current !== controller) return;
      if (result.mode === 'duplicate') { setInput(text); throw new Error('An execution is already active for this project. Use the instruction field to update it.'); }
      setReply(''); setAttachments([]); setImages([]); setPlan('');
      if (lastMode.current === 'build') team.refreshEligibility();
    } catch (err) {
      if (projectRef.current !== id || abort.current !== controller) return;
      setInput(previous => previous || text);
      setError(isAbortError(err) ? 'Execution stopped. Saved project changes are preserved.' : err instanceof Error ? err.message : 'The request failed.');
    } finally {
      if (projectRef.current === id && abort.current === controller) {
        sending.current = false; setBusy(false); abort.current = null; setProgress('');
        useTerminalStore.setState({ isAnswering: false, isGenerating: false });
        composer.current?.focus();
      }
    }
  };
  async function submitComposer() {
    if (!teamSelected || mode !== 'build') { await submit(); return; }
    if (running || !input.trim()) return;
    setTeamInputError('');
    if (!team.eligibility?.eligible) { setTeamInputError(team.eligibility?.reason ?? 'Team builds are unavailable for this project.'); return; }
    if (dirty) { setTeamInputError('Save your editor changes before starting a team build.'); return; }
    if (images.length || attachments.length) { setTeamInputError('Remove the image and project-file attachments to start a team build.'); return; }
    if (await team.start(input.trim())) {
      setInput('');
      setExecution('auto');
    }
  }
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    if (!currentProject || !handoffReady) return;
    const state = location.state as { initialPrompt?: string; richPrompt?: string; autoGenerate?: boolean } | null;
    const key = `ff-handoff:${currentProject.id}`;
    let storedPrompt: string | null = null;
    try { storedPrompt = localStorage.getItem(key); } catch { /* Route state is available without storage. */ }
    const prompt = state?.richPrompt ?? state?.initialPrompt ?? storedPrompt;
    if (!prompt || pendingWizard.current === key) return;
    pendingWizard.current = key;
    try { localStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
    if (state?.richPrompt || state?.initialPrompt) navigate(location.pathname, { replace: true, state: {} });
    if (messages.length > 0) return;
    const workers = requestedTeamSize(prompt);
    if (workers !== undefined && workers !== 1) {
      setInput(prompt);
      setTeamInputError('Review the requested team in the composer. Team builds require an existing Flutter project and an eligible subscription.');
      return;
    }
    void submitRef.current(prompt, { isInitialGeneration: true, executionMode: 'build' });
  }, [currentProject, handoffReady, location.pathname, location.state, location.key, messages.length, navigate]);
  useEffect(() => {
    const retry = () => {
      const last = [...messages].reverse().find(message => message.role === 'user');
      if (last && !sending.current) void submitRef.current(last.content, { isRepair: files.length > 0, isInitialGeneration: false, repairRound: 1, autoRepairBuild: true }, last.metadata?.executionMode === 'chat' ? 'chat' : last.metadata?.executionMode === 'plan' ? 'plan' : 'build');
    };
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') { setShowFiles(false); setSkillsOpen(false); } };
    window.addEventListener('ff:retry-last', retry); window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('ff:retry-last', retry); window.removeEventListener('keydown', keydown); };
  }, [messages, files, currentProject?.id]);
  const stop = () => {
    if (!abort.current && engineActive) { void controlRun('cancel'); return; }
    abort.current?.abort(); abort.current = null; setBusy(false); sending.current = false; setInput(previous => previous || lastPrompt.current); setError('Stopped. Saved project changes are preserved.');
    useTerminalStore.setState({ isAnswering: false, isGenerating: false });
  };
  const transcript: TranscriptMessage[] = messages.filter(message => message.role === 'user' || message.role === 'assistant').map(message => ({
    id: message.id, role: message.role as 'user' | 'assistant', content: message.content, timestamp: message.created_at,
  }));
  if (reply) transcript.push({ id: 'live-response', role: 'assistant', content: reply, timestamp: '' });
  const timeOf = (value?: string | number) => {
    if (value === undefined || value === '') return Number.MAX_SAFE_INTEGER;
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
  };
  const chatTimeline = [...transcript, ...activity].sort((left, right) => timeOf(left.timestamp) - timeOf(right.timestamp));
  const reportedTeamRun = team.starting ? undefined : team.run;
  return <div className={`engine-builder ${variant === 'page' ? 'engine-builder-page' : ''}`}>

    <header className="forge-chat-heading"><MessagesSquare size={18} aria-hidden="true" /><div className="forge-chat-identity"><strong>Project chat</strong><span>{currentProject?.name ?? 'Your workspace'}</span></div><button type="button" className="forge-chat-settings" onClick={() => setSkillsOpen(true)} aria-label="Configure skills and MCP tools" title="Skills and MCP tools"><SlidersHorizontal size={16} aria-hidden="true" /></button></header>
    {currentProject && engineStatus && <div className="chat-run-status" role="status" aria-label="Engineer run status">
      <span className={`chat-run-dot ${engineTerminal ? 'is-idle' : 'is-live'}`} aria-hidden="true" />
      <span className="chat-run-label">{runStatusLabel(engineStatus)}</span>
      {!engineTerminal && !['awaiting_approval', 'paused', 'interrupted'].includes(engineStatus) && <button type="button" disabled={controlBusy} onClick={() => void controlRun('pause')} title="Pause after the current operation" aria-label="Pause execution"><Pause size={13} /></button>}
      {['paused', 'interrupted'].includes(engineStatus) && !session.state?.approval && <button type="button" disabled={controlBusy} onClick={() => void controlRun('resume')} title="Resume execution" aria-label="Resume execution"><Play size={13} /></button>}
      {approvalError && <span className="chat-run-error" role="alert">{approvalError}</span>}
    </div>}
    <div className="engine-chat-surface">
      {chatTimeline.length ? <ChatTranscript onRegenerate={running ? undefined : prompt => void submit(prompt, {}, requestModeFor(prompt))} messages={chatTimeline.map(message => ({ ...message, isStreaming: message.id === 'live-response' && running }))} /> : <div className="engine-welcome">
        <h3>What would you like to work on?</h3>
        <p>Describe a change in your own words, or choose a starting point.</p>
        <div className="engine-suggestions">{suggestions.map(suggestion => <button key={suggestion.label} disabled={running} onClick={() => { setMode(suggestion.mode); setInput(suggestion.prompt); composer.current?.focus(); }}>
          <span>{suggestion.label}</span><ArrowUp size={13} className="rotate-45" />
        </button>)}</div>
      </div>}
    </div>
    {currentProject && <TeamRunProgress key={reportedTeamRun?.runId ?? 'pending'} projectId={currentProject.id} run={reportedTeamRun} waiting={team.running || team.starting} disabled={running || dirty} onRestored={() => refreshProject(currentProject.id)} />}
    {(team.error || teamInputError) && <div className="engine-error-card" role="alert"><EngineerError message={teamInputError || team.error || ''} /></div>}
    {plan && <section className="studio-plan" aria-label="Proposed requirements">
      <label htmlFor="project-plan">Review your requirements</label>
      <p>Approve the requirements to start the build, or edit them first.</p>
      <textarea id="project-plan" value={plan} maxLength={24000} onChange={event => setPlan(event.target.value)} disabled={running} />
      <div className="studio-plan-actions">
        <button disabled={running || !plan.trim()} onClick={() => void submit('Implement this approved plan:\n' + plan, {}, 'build')}>Approve requirements &amp; build</button>
        <button type="button" onClick={() => workspace.setActiveView('generator')}>Open specification and milestones</button>
        <button type="button" disabled={running} onClick={() => setPlan('')}>Discard</button>
      </div>
    </section>}
    {runningSingle && <div className="engine-progress" role="status"><span className="engine-live-dot" /><span className="truncate">{progress || 'Working on your request…'}</span><button type="button" className="ml-auto shrink-0 underline min-[900px]:hidden" onClick={() => workspace.setActiveView('preview')}>View build</button></div>}
    {error && <div className="engine-error-card" role="alert"><EngineerError message={error} />{!running && lastPrompt.current && <button onClick={() => void submit(lastPrompt.current, {}, lastMode.current)}><RotateCcw size={13} /> {/model-call budget exhausted/i.test(error) && lastMode.current === 'build' ? 'Continue build with a new budget' : 'Retry request'}</button>}</div>}
    {controlNotice && <p className="studio-control-notice" role="status">{controlNotice}</p>}
    {session.error && <div className="engine-error-card" role="alert"><EngineerError message={session.error} /><button type="button" onClick={() => void session.refresh()}>Retry connection</button></div>}
    <div className="engine-composer-area">
      <input ref={imageUpload} type="file" hidden accept="image/png,image/jpeg,image/webp" multiple onChange={async event => {
        const selected = Array.from(event.target.files ?? []); event.target.value = '';
        const id = projectRef.current;
        if (images.length + selected.length > 3 || selected.some(file => file.size > 2 * 1024 * 1024 || !['image/png','image/jpeg','image/webp'].includes(file.type))) { setError('Attach up to three PNG, JPEG or WebP images, each under 2 MB.'); return; }
        try {
          const added = await Promise.all(selected.map(file => new Promise<{name:string;dataUrl:string}>((resolve, reject) => {
            const reader = new FileReader(); reader.onload = () => resolve({name:file.name,dataUrl:String(reader.result)}); reader.onerror = reject; reader.readAsDataURL(file);
          })));
          if (projectRef.current === id) setImages(previous => [...previous, ...added].slice(0,3));
        } catch { setError('Could not read the image.'); }
      }} />
      {images.length > 0 && <div className="studio-image-inputs">{images.map((image,index) => <figure key={index}><img src={image.dataUrl} alt={image.name} /><button aria-label={'Remove ' + image.name} disabled={running} onClick={() => setImages(images.filter((_,i) => i !== index))}><X size={12}/></button></figure>)}</div>}
      {attachments.length > 0 && <div className="engine-attachments">{attachments.map(file => <button key={file} onClick={() => setAttachments(attachments.filter(f => f !== file))} title={`Remove ${file}`}><FileCode2 size={12} />{file.split('/').pop()}<X size={12} /></button>)}</div>}
      {showFiles && <div className="engine-file-picker" aria-label="Attach project files">{files.filter(f => !f.is_directory).map(file => <button key={file.path} onClick={() => { setAttachments(previous => previous.includes(file.path) ? previous : [...previous, file.path]); setShowFiles(false); }}><FileCode2 size={12} />{file.path}</button>)}{files.length === 0 && <p>No project files yet.</p>}</div>}
      <input type="file" ref={upload} hidden accept=".txt,.md,.dart,.json,.yaml,.yml,.css,.js,.ts,.tsx" onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        if (file.size > 30000) { setError('Choose a text file under 30 KB.'); return; }
        const projectId = projectRef.current;
        try {
          const text = await file.text();
          if (projectRef.current !== projectId) return;
          const snippet = '\n\n' + file.name + '\n' + text;
          if ((composer.current?.value.length ?? 0) + snippet.length > 32000) { setError('The attachment exceeds the remaining message length.'); return; }
          setInput(previous => previous + snippet);
          composer.current?.focus();
        } catch { setError('Could not read this file.'); }
      }} />
      {mode === 'chat' && <p className="studio-context-meta" role="status">Ask about your project. Your files stay unchanged.</p>}
      <MetalPromptBar className="studio-metal-composer" textareaRef={composer} ariaLabel="Message your AI engineer"
        placeholder={mode === 'plan' ? 'Describe the feature you want to plan…' : mode === 'chat' ? 'Ask a question about your app…' : 'Describe what you want to build or change…'}
        value={input} onValueChange={value => { setInput(value); team.resetDraft(); setTeamInputError(''); }}
        disabled={!currentProject} busy={running} maxLength={32000} chips={[]}
        onSubmit={() => submitComposer()} onStop={team.running ? () => void team.cancel() : stop}
        stopLabel={team.running ? 'Cancel team build' : 'Stop'}
        stopDisabled={controlBusy || team.starting || team.cancelling || (team.running && !team.canCancel)}
        controls={<>

          <select aria-label="Generation mode" value={mode} disabled={running} onChange={event => { setMode(event.target.value as 'chat' | 'build' | 'plan'); setTeamInputError(''); }}><option value="chat">Ask a question</option><option value="build">Build</option><option value="plan">Plan first</option></select>
          <input className="metal-model" aria-label="Model" list="ff-model-options" value={localModel} disabled={running} placeholder="Model · server default"
            title={localModel && !models.some(option => option.id === localModel) ? 'Not in the installed list; the server will still try this model.' : 'Pick an installed model or type a model name.'}
            onFocus={() => void refreshModels()}
            onBlur={() => {
              const value = localModel.trim();
              if (value === localModel) return;
              setLocalModel(value);
              try { if (value) localStorage.setItem(`ff-model:${currentProject?.id}`, value); else localStorage.removeItem(`ff-model:${currentProject?.id}`); } catch { /* Storage may be disabled. */ }
            }}
            onChange={event => {
              const value = event.target.value; setLocalModel(value);
              try { if (value) localStorage.setItem(`ff-model:${currentProject?.id}`, value); else localStorage.removeItem(`ff-model:${currentProject?.id}`); } catch { /* Storage may be disabled. */ }
            }} />
          <button type="button" className="metal-chip metal-model-refresh" aria-label="Refresh installed models" title="Refresh installed models" disabled={running} onClick={() => void refreshModels()}><RotateCcw size={13} /></button>
          <datalist id="ff-model-options">{models.filter(option => option.id).map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</datalist>
          <select className="metal-effort" aria-label="Reasoning effort" value={effort} disabled={running || mode === 'plan' || (mode === 'build' && teamSelected)} title="Reasoning effort for supported models. Local models use low = thinking off; medium/high = thinking on." onChange={event => {
            const next = event.target.value as typeof effort; setEffort(next);
            try { localStorage.setItem(`ff-effort:${currentProject?.id}`, next); } catch { /* Selection remains available without storage. */ }
          }}><option value="auto">Effort · Auto</option><option value="low">Effort · Low</option><option value="medium">Effort · Medium</option><option value="high">Effort · High</option></select>
          <Dropdown align="left" trigger={
            <button type="button" className="chat-tools-trigger"><Plus size={16} /> Tools</button>
          }>
            <DropdownItem icon={<ImagePlus size={16} />} disabled={running || mode === 'plan' || (mode === 'build' && teamSelected)} onClick={() => imageUpload.current?.click()}>Attach an image</DropdownItem>
            <DropdownItem icon={<FileCode2 size={16} />} disabled={running} onClick={() => upload.current?.click()}>Upload a text file</DropdownItem>
            <DropdownItem icon={<FolderOpen size={16} />} disabled={running || (mode === 'build' && teamSelected)} onClick={() => setShowFiles(true)}>Attach a project file</DropdownItem>
            <DropdownItem icon={<Code2 size={16} />} onClick={() => setSkillsOpen(true)}>Manage skills</DropdownItem>
          </Dropdown>
        </>}>
        {mode === 'build' && (team.eligibility?.eligible || teamSelected) && <div className="engine-team-mode">
          <label>Execution mode <select value={execution} disabled={running} onChange={event => { setExecution(event.target.value as typeof execution); setTeamInputError(''); }}>
            <option value="auto">Auto · follow prompt</option><option value="single">Single engineer</option><option value="team" disabled={!team.eligibility?.eligible}>Agent team{team.eligibility?.workerLimit ? ` · ${team.eligibility.workerLimit} workers` : ''}</option>
          </select></label>
          {teamSelected && <span>This prompt will use a team build.</span>}
        </div>}
      </MetalPromptBar>
      {(mode === 'plan' || (mode === 'build' && teamSelected)) && <p className="studio-context-meta">Planning and team builds use server-managed effort.</p>}

      <div className="forge-composer-meta"><span>{files.filter(file => !file.is_directory).length} project files{attachments.length ? ` · ${attachments.length} attached` : ''}</span><span className="forge-keyboard-hint">Enter to send · Shift + Enter for a new line</span></div>
      {input.length >= 30000 && <p className="studio-context-meta" role="status">{(32000 - input.length).toLocaleString()} characters remaining</p>}
    </div>
    <SkillsModal isOpen={skillsOpen} onClose={() => setSkillsOpen(false)} projectId={currentProject?.id} />
  </div>;
}

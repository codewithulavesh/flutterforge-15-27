import { engineerRequest } from '@/agent/engineClient';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, Check, ImagePlus, MessagesSquare, Code2, FileCode2, FolderOpen, Plus, RotateCcw, Square, X } from 'lucide-react';
import { useProjectStore, type SendMessageOptions } from '@/stores/project.store';
import { useWorkspaceStore } from '@/stores/workspace.store';
import { useTerminalStore } from '@/stores/terminal.store';
import { ChatTranscript } from './chat/ChatTranscript';
import { EngineerControls } from './EngineerControls';
import { isAbortError } from '@/agent/chatTypes';
import { SkillsModal } from './SkillsModal';
import { TeamRunProgress } from './TeamRunProgress';
import { useTeamRun } from './useTeamRun';
import { refreshEngineerSession } from './useEngineerSession';
import './workspace-engine.css';
import './team-run.css';

const suggestions = [
  { label: 'Build a feature', prompt: 'Inspect this project and help me implement a new feature. Ask me what I want to build.' },
  { label: 'Review this project', prompt: 'Inspect the existing code and explain the architecture, what works, and what needs attention.' },
  { label: 'Find and fix a bug', prompt: 'Inspect the project for bugs. Explain your findings and fix issues you can verify.' },
];
export function AIBuilderPanel({ variant = 'panel', handoffReady = true }: { variant?: 'panel' | 'page'; handoffReady?: boolean }) {
  const { currentProject, messages, files, sendMessage, generatingIn, loadFiles } = useProjectStore();
  const workspace = useWorkspaceStore();
  const sourceReady = files.some(file => file.path === 'pubspec.yaml') && files.some(file => file.path === 'lib/main.dart');
  const team = useTeamRun(currentProject?.id, sourceReady);
  const [teamSelected, setTeamSelected] = useState(false);
  const [teamInputError, setTeamInputError] = useState('');
  const location = useLocation(); const navigate = useNavigate();
  const [input, setInput] = useState(''); const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [progress, setProgress] = useState(''); const [attachments, setAttachments] = useState<string[]>([]);
  const [mode, setMode] = useState<'chat' | 'build' | 'plan'>('build');
  const [plan, setPlan] = useState('');
  const [images, setImages] = useState<Array<{name: string; dataUrl: string}>>([]);
  const imageUpload = useRef<HTMLInputElement>(null);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [showFiles, setShowFiles] = useState(false); const [saved, setSaved] = useState(false);
  const abort = useRef<AbortController | null>(null); const sending = useRef(false);
  const upload = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null); const projectRef = useRef(currentProject?.id);
  const lastMode = useRef<'chat' | 'build'>('build');
  const lastPrompt = useRef(''); const pendingWizard = useRef<string | null>(null);
  projectRef.current = currentProject?.id;
  const runningSingle = busy || (!!currentProject && generatingIn === currentProject.id);
  const running = runningSingle || team.running || team.starting;
  const dirty = Object.entries(workspace.editorDrafts ?? {}).some(([path, content]) => files.find(file => file.path === path)?.content !== content);

  async function refreshProject(projectId: string) {
    await Promise.all([loadFiles(projectId), refreshEngineerSession(projectId)]);
  }

  const projectId = currentProject?.id;
  const completedTeamRunId = team.run?.status === 'completed' ? team.run.runId : undefined;
  useEffect(() => {
    if (projectId && completedTeamRunId) void Promise.all([loadFiles(projectId), refreshEngineerSession(projectId)]).catch(() => {
      if (projectRef.current === projectId) setTeamInputError('The team build finished. Refresh the workspace to load the verified source.');
    });
  }, [projectId, completedTeamRunId, loadFiles]);

  useEffect(() => {
    try { setInput(sessionStorage.getItem(`ff-composer:${currentProject?.id}`) ?? ''); } catch { setInput(''); } setReply(''); setError(''); setAttachments([]); setImages([]); setPlan(''); setProgress(''); setBusy(false); sending.current = false;
    setTeamSelected(false); setTeamInputError('');
    // A project run outlives this view. Only an explicit Stop cancels it.
  }, [currentProject?.id]);
  useEffect(() => {
    if (!currentProject?.id) return;
    const timer = setTimeout(() => {
      try { if (input) sessionStorage.setItem(`ff-composer:${currentProject.id}`, input); else sessionStorage.removeItem(`ff-composer:${currentProject.id}`); } catch { /* Session storage may be disabled. */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [input, currentProject?.id]);
  const submit = async (prompt = input, extra: SendMessageOptions = {}, buildPlan = false) => {
    if (!currentProject || sending.current || team.running || team.starting || !prompt.trim()) return;
    const id = currentProject.id; const text = prompt.trim();
    sending.current = true; setBusy(true); setInput(''); setError(''); setReply(''); setProgress('Connecting to your project…');
    lastPrompt.current = text; lastMode.current = buildPlan ? 'build' : extra.executionMode ?? (mode === 'chat' ? 'chat' : 'build'); const controller = new AbortController(); abort.current = controller;
    useTerminalStore.setState({ isAnswering: true, generationError: null });
    try {
      if (mode === 'plan' && !buildPlan && !extra.executionMode) {
        if (images.length) throw new Error('Switch to Build to send image references.');
        const result = await engineerRequest<{plan: string}>(id, 'plan', { prompt: text }, controller.signal);
        if (projectRef.current === id && !controller.signal.aborted) { setPlan(result.plan); setInput(text); }
        return;
      }
      const result = await sendMessage(id, text, message => { if (projectRef.current === id) setProgress(message); }, {
        ...extra, executionMode: buildPlan ? 'build' : extra.executionMode ?? (mode === 'chat' ? 'chat' : 'build'), images: images.map(image => image.dataUrl), signal: controller.signal, attachedFiles: attachments,
        onToken: token => { if (!controller.signal.aborted && projectRef.current === id) setReply(previous => previous + token); },
        onEvent: event => { if (projectRef.current === id) setProgress(event.message); },
        onFile: file => { if (projectRef.current === id) setProgress(`${file.action}: ${file.path}`); },
      });
      if (projectRef.current !== id || abort.current !== controller) return;
      if (result.mode === 'duplicate') { setInput(text); throw new Error('An execution is already active for this project. Use the instruction field to update it.'); }
      setReply(''); setAttachments([]); setImages([]); setPlan(''); setSaved(true);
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
      setTeamSelected(false);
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
    void submitRef.current(prompt, { isInitialGeneration: true, executionMode: 'build' });
  }, [currentProject, handoffReady, location.pathname, location.state, location.key, messages.length, navigate]);
  useEffect(() => {
    const retry = () => {
      const last = [...messages].reverse().find(message => message.role === 'user');
      if (last && !sending.current) void submitRef.current(last.content, { executionMode: last.metadata?.executionMode === 'chat' ? 'chat' : 'build', isRepair: files.length > 0, isInitialGeneration: false, repairRound: 1, autoRepairBuild: true });
    };
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') { setShowFiles(false); setSkillsOpen(false); } };
    window.addEventListener('ff:retry-last', retry); window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('ff:retry-last', retry); window.removeEventListener('keydown', keydown); };
  }, [messages, files, currentProject?.id]);
  const stop = () => {
    abort.current?.abort(); abort.current = null; setBusy(false); sending.current = false; setError('Stopped. Saved project changes are preserved.');
    useTerminalStore.setState({ isAnswering: false, isGenerating: false });
  };
  const transcript = messages.filter(message => message.role === 'user' || message.role === 'assistant').map(message => ({
    id: message.id, role: message.role as 'user' | 'assistant', content: message.content, timestamp: message.created_at,
  }));
  if (reply) transcript.push({ id: 'live-response', role: 'assistant', content: reply, timestamp: '' });
  const reportedTeamRun = team.starting ? undefined : team.run;
  return <div className={`engine-builder ${variant === 'page' ? 'engine-builder-page' : ''}`}>

    <header className="forge-chat-heading"><MessagesSquare size={18} /><div><strong>AI engineer</strong><small>Build, plan, or ask about your code</small></div></header>
    <EngineerControls projectId={currentProject?.id} />
    <div className="engine-chat-surface">
      {transcript.length ? <ChatTranscript onRegenerate={running ? undefined : prompt => void submit(prompt, { executionMode: messages.findLast(message => message.role === 'user' && message.content === prompt)?.metadata?.executionMode === 'chat' ? 'chat' : 'build' })} messages={transcript.map(message => ({ ...message, isStreaming: message.id === 'live-response' && running }))} /> : <div className="engine-welcome">
        <div className="engine-welcome-mark"><Code2 size={27} strokeWidth={1.4} /></div>

        <h3>What shall we <em>build?</em></h3>
        <p>Describe a feature, ask about your code, or work through a bug. Changes appear in Preview after a successful build.</p>
        <div className="engine-suggestions">{suggestions.map(suggestion => <button key={suggestion.label} onClick={() => { setMode(suggestion.label === 'Review this project' ? 'chat' : 'build'); setInput(suggestion.prompt); composer.current?.focus(); }}>
          <span>{suggestion.label}</span><ArrowUp size={13} className="rotate-45" />
        </button>)}</div>
        <div className="engine-context-count"><FileCode2 size={13} />{files.filter(f => !f.is_directory).length} project files available</div>
      </div>}
    </div>
    {currentProject && <TeamRunProgress key={reportedTeamRun?.runId ?? 'pending'} projectId={currentProject.id} run={reportedTeamRun} waiting={team.running || team.starting} disabled={running || dirty} onRestored={() => refreshProject(currentProject.id)} />}
    {(team.error || teamInputError) && <p className="engine-error-card" role="alert">{teamInputError || team.error}</p>}
    {plan && <section className="studio-plan" aria-label="Proposed implementation plan"><label htmlFor="project-plan">Review your implementation plan</label><button type="button" onClick={() => workspace.setActiveView('generator')}>Open specification and milestones</button><textarea id="project-plan" value={plan} maxLength={24000} onChange={event => setPlan(event.target.value)} disabled={running} /><button disabled={running || !plan.trim()} onClick={() => void submit('Implement this approved plan:\n' + plan, {}, true)}>Build this plan</button></section>}
    {runningSingle && <div className="engine-progress" role="status"><span className="engine-live-dot" /><span className="truncate">{progress || 'Working on your request…'}</span><button type="button" className="ml-auto shrink-0 underline min-[900px]:hidden" onClick={() => workspace.setActiveView('preview')}>View build</button></div>}
    {error && <div className="engine-error-card" role="alert"><p>{error}</p>{!running && lastPrompt.current && <button onClick={() => void submit(lastPrompt.current, { executionMode: lastMode.current })}><RotateCcw size={13} /> {/model-call budget exhausted/i.test(error) && lastMode.current === 'build' ? 'Continue build with a new budget' : 'Retry request'}</button>}</div>}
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
        const projectId = currentProject?.id;
        try {
          const text = await file.text();
          if (projectRef.current !== projectId) return;
          const snippet = '\n\n' + file.name + '\n' + text;
          if ((composer.current?.value.length ?? 0) + snippet.length > 32000) { setError('The attachment exceeds the remaining message length.'); return; }
          setInput(previous => previous + snippet);
          composer.current?.focus();
        } catch { setError('Could not read this file.'); }
      }} />
      {mode === 'chat' && <p className="studio-context-meta" role="status">Read-only: inspect and discuss project files. Commands and changes are blocked.</p>}
      <form className="engine-composer studio-prompt-composer" onSubmit={event => { event.preventDefault(); void submitComposer(); }}>
        <textarea ref={composer} aria-label="Message your AI engineer" placeholder={mode === 'plan' ? 'Describe the feature you want to plan…' : mode === 'chat' ? 'Ask a question about your app…' : 'Describe what you want to build or change…'} value={input} maxLength={32000}
          disabled={running} rows={2} onChange={event => { setInput(event.target.value); setSaved(false); team.resetDraft(); setTeamInputError(''); }}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submitComposer(); } }} />
        {mode === 'build' && (team.eligibility?.eligible || teamSelected) && <div className="engine-team-mode">
          <label>Execution mode <select value={teamSelected ? 'team' : 'single'} disabled={running} onChange={event => { setTeamSelected(event.target.value === 'team'); setTeamInputError(''); }}>
            <option value="single">Single engineer</option><option value="team" disabled={!team.eligibility?.eligible}>Agent team{team.eligibility?.workerLimit ? ` · ${team.eligibility.workerLimit} workers` : ''}</option>
          </select></label>
          {teamSelected && <span>Team builds accept text prompts.</span>}
        </div>}
        <div className="engine-composer-footer">
          <div className="studio-composer-controls">
          <select aria-label="Generation mode" value={mode} disabled={running} onChange={event => { setMode(event.target.value as 'chat' | 'build' | 'plan'); setTeamInputError(''); }}><option value="chat">Chat · read only</option><option value="build">Build</option><option value="plan">Plan</option></select>
          <div className="studio-composer-attachments" role="group" aria-label="Attachments">
          <button type="button" className="engine-icon-button" aria-label="Attach reference image" title="Attach reference image" disabled={running || mode === 'plan' || (mode === 'build' && teamSelected)} onClick={() => imageUpload.current?.click()}><ImagePlus size={16} /></button>
          <button type="button" className="engine-icon-button" aria-label="Add a local text file" title="Add a local text file" disabled={running} onClick={() => upload.current?.click()}><Plus size={16} /></button>
          <button type="button" className="engine-icon-button" aria-label="Attach a project file" title="Attach a project file" disabled={running || (mode === 'build' && teamSelected)} onClick={() => setShowFiles(!showFiles)}><FolderOpen size={16} /></button>
          </div>
          <button type="button" className="engine-icon-button studio-composer-skills" aria-label="Manage agent capability skills" title="Agent configuration" onClick={() => setSkillsOpen(true)}><Code2 size={15} /><span className="agent-config-label">Skills & tools</span></button>
          </div>
          {running ? <button type="button" className="engine-send" aria-label={team.running || team.starting ? 'Cancel team build' : 'Stop'} disabled={team.starting || team.cancelling || (team.running && !team.canCancel)} onClick={team.running ? () => void team.cancel() : stop}><Square size={14} fill="currentColor" /></button> : <button className="engine-send" type="submit" aria-label="Submit" disabled={!input.trim() || !currentProject}><ArrowUp size={18} /></button>}
        </div>
      </form>
      <div className="studio-composer-guidance"><span className="engine-composer-hint">{saved ? <><Check size={12} /> Conversation updated</> : <>Enter to send <span aria-hidden="true">·</span> Shift + Enter for a new line</>}</span></div>
      <div className="studio-context-meta"><span>Project context · {files.filter(file => !file.is_directory).length} files</span><span title="Message length in characters">{input.length.toLocaleString()} / 32k</span></div>
    </div>
    <SkillsModal isOpen={skillsOpen} onClose={() => setSkillsOpen(false)} projectId={currentProject?.id} />
  </div>;
}

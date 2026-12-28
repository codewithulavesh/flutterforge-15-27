import { useCallback, useEffect, useRef, useState } from 'react';
import { useTerminalStore } from '@/stores/terminal.store';
import { useProjectStore } from '@/stores/project.store';
import { streamTerminal } from '@/agent/pythonEngineClient';
import { usePythonEngineContext } from './PythonEngineWorkspace';
import { cn } from '@/utils/cn';

const LOCAL_HELP = `Project terminal · isolated by project. Source edits belong in Studio.
  cd [path] | pwd | history | stop
  flutter build web | pytest backend/tests
  service web | service api | service status | service logs | service restart
  flutter analyze | test | pub get | pub upgrade | pub outdated | pub deps
  dart analyze | format | fix | test | pub get
  git status | log | diff | show | branch | ls-files | rev-parse | blame
  ls [-a] [-l] [path]        pwd
  cat <file>                 head|tail [-n N] <file>
  grep|rg [-r] [-i] [-n] [-l] [-c] <pattern> [path]
  find [path] [-name "*.dart"] [-type f|d] [-maxdepth N]
  wc [-l|-w|-c] <file>
  mkdir [-p] <dir>           touch <file>           rm <file>
  help                       clear

Commands run offline. Use flutter pub get before starting a web service. Session changes reset on source updates.`;

export function TerminalPanel() {
  const { lines, addLine, clearLines } = useTerminalStore();
  const { currentProject } = useProjectStore();
  const engine = usePythonEngineContext();
  const controller = useRef<AbortController>();
  const [cwd, setCwd] = useState('/');
  useEffect(() => {
    setCwd('/');
    setHistory([]);
    return () => controller.current?.abort();
  }, [currentProject?.id]);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  const append = useCallback((text: string) => {
    for (const line of text.replace(/\n$/, '').split('\n').slice(0, 400)) {
      addLine({ type: 'output', content: line });
    }
  }, [addLine]);

  const fallbackLocal = useCallback((cmd: string): boolean => {
    const [nameRaw, ...rest] = cmd.trim().split(/\s+/);
    const name = nameRaw.toLowerCase();
    const target = rest.join(' ').trim();
    const files = useProjectStore.getState().files;

    if (name === 'pwd') {
      addLine({ type: 'output', content: `/projects/${currentProject?.id ?? 'workspace'} — local view (engine not connected)` });
      return true;
    }
    if (name === 'ls') {
      const topLevel = [...new Set(files.map((file) => file.path.split('/')[0]))].sort();
      addLine({ type: 'output', content: 'Local file view — the engine is not connected; nothing was executed.' });
      for (const item of topLevel) addLine({ type: 'output', content: item });
      return true;
    }
    if (name === 'cat' && target) {
      const file = files.find((candidate) => candidate.path === target || candidate.path.endsWith(`/${target}`));
      if (!file?.content) {
        addLine({ type: 'error', content: `cat: ${target}: no such file in the loaded project` });
        return true;
      }
      addLine({ type: 'output', content: 'Local file view — the engine is not connected; nothing was executed.' });
      append(file.content.split('\n').slice(0, 200).join('\n'));
      return true;
    }
    return false;
  }, [addLine, append, currentProject?.id]);

  async function runCommand(cmd: string) {
    setRunning(true);
    try {
      if (!engine) {
        if (!fallbackLocal(cmd)) addLine({ type: 'error', content: 'Connect the Python engine to run commands.' });
        return;
      }
      if (!currentProject?.id) {
        addLine({ type: 'error', content: 'Open a project before running commands.' });
        return;
      }
      const abort = new AbortController();
      controller.current = abort;
      const files = useProjectStore.getState().files;
      const source = Object.fromEntries(files.filter(file => !file.is_directory).map(file => [file.path, file.content ?? '']));
      let exited = false;
      await streamTerminal(currentProject, source, cmd, engine.token, event => {
        if (abort.signal.aborted) return;
        if ('stream' in event) {
          if (event.text) addLine({ type: event.stream === 'stderr' ? 'error' : 'output', content: event.text.trimEnd() });
        } else {
          exited = true;
          if (event.cwd) setCwd(event.cwd);
          addLine({ type: event.code ? 'error' : 'success',
            content: (event.timedOut ? 'Timeout · ' : '') + 'Exit ' + event.code + (event.duration_ms ? ' · ' + event.duration_ms + ' ms' : '') });
        }
      }, abort.signal);
      if (!exited) addLine({ type: 'error', content: abort.signal.aborted ? 'Command cancelled.' : 'Terminal disconnected before exit.' });
    } catch (error) {
      addLine({ type: 'error', content: controller.current?.signal.aborted ? 'Command cancelled.' :
        error instanceof Error ? error.message : 'The terminal request failed.' });
    } finally {
      setRunning(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  async function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (history.length === 0) return;
      const next = historyIndex < 0 ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(next);
      input.value = history[next] ?? '';
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (historyIndex < 0) return;
      const next = historyIndex + 1;
      if (next >= history.length) {
        setHistoryIndex(-1);
        input.value = '';
      } else {
        setHistoryIndex(next);
        input.value = history[next] ?? '';
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      clearLines();
      return;
    }
    if (event.key !== 'Enter') return;

    const cmd = input.value.trim();
    if (!cmd || running) return;
    if (/bearer\s|(?:token|api[_-]?key|password|secret)\s*[:=]|nvapi-|sk-[a-z0-9_-]{10}/i.test(cmd)) {
      addLine({ type: 'error', content: 'Remove credentials from the command before running it.' });
      return;
    }
    addLine({ type: 'command', content: `$ ${cmd}` });
    input.value = '';
    setHistory((previous) => (previous[previous.length - 1] === cmd ? previous : [...previous, cmd]).slice(-100));
    setHistoryIndex(-1);

    const lower = cmd.toLowerCase();
    if (lower === 'clear' || lower === 'cls') {
      clearLines();
      return;
    }
    if (lower === 'help') {
      for (const line of LOCAL_HELP.split('\n')) addLine({ type: 'output', content: line });
      return;
    }
    await runCommand(cmd);
  }

  return (
    <div
      className="flex flex-col h-full bg-[var(--studio-surface)] font-mono text-xs"
      onClick={() => inputRef.current?.focus()}
    >
      <div ref={scrollRef} className="flex-1 overflow-y-auto ff-scrollbar px-3 py-2 space-y-0.5">
        {lines.length === 0 && (
          <div className="text-[var(--studio-muted)]">
            FlutterForge Terminal — real commands in the project workspace. Type &quot;help&quot; for the allowlist.
          </div>
        )}
        {lines.map((line) => (
          <div
            key={line.id}
            className={cn(
              'whitespace-pre-wrap break-words',
              line.type === 'command' && 'text-[var(--studio-accent)]',
              line.type === 'output' && 'text-[var(--studio-text)]',
              line.type === 'error' && 'text-red-400',
              line.type === 'success' && 'text-emerald-400'
            )}
          >
            {line.content}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1 px-3 py-1.5 border-t border-[var(--studio-line)] bg-[var(--studio-surface)]">
        <span className={cn('text-[var(--studio-accent)]', running && 'animate-pulse')}>
          {running ? '…' : cwd + ' $'}
        </span>
        {running && <button type="button" onClick={() => controller.current?.abort()}>Stop command</button>}
        <input
          aria-label="Terminal command"
          ref={inputRef}
          onKeyDown={handleKeyDown}
          placeholder={running ? 'Running in project terminal…' : 'Type a command… (help)'}
          disabled={running}
          spellCheck={false}
          autoComplete="off"
          className="flex-1 bg-transparent outline-none text-[var(--studio-text)] placeholder:text-[var(--studio-muted)] font-mono text-xs disabled:opacity-60"
        />
        <span className="text-[10px] text-[var(--studio-muted)] select-none">
          {currentProject ? 'project shell' : 'no project'}
        </span>
      </div>
    </div>
  );
}

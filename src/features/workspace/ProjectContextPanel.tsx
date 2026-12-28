import { useEffect, useRef, useState } from 'react';
import { BookOpen, Brain, ListChecks, RefreshCw, Save, Trash2 } from 'lucide-react';
import {
  pythonEngineUrl,
  pythonRequest,
  readLocalEngineToken,
  type ProjectMemoryEntry,
  type ProjectRecipe,
} from '@/agent/pythonEngineClient';
import { isSupabaseConfigured } from '@/services/supabase';
import { toast } from '@/components/ui/toast-events';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { Project, ProjectFile } from '@/types';

const MEMORY_KEY_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_INSTRUCTIONS = 8000;
const MAX_MEMORY_VALUE = 2000;
const OPERATION_LABELS: Record<ProjectRecipe['operation'], string> = {
  required_paths: 'Required paths',
  search: 'Ranked search',
  index: 'Index',
};

const message = (error: unknown) => error instanceof Error ? error.message : 'The engine request failed.';
const isAbort = (error: unknown) =>
  error instanceof DOMException ? error.name === 'AbortError' : error instanceof Error && error.name === 'AbortError';
const engineSource = (files: ProjectFile[]) =>
  Object.fromEntries(files.filter(file => !file.is_directory).map(file => [file.path, file.content ?? '']));

function updatedLabel(updated: number) {
  if (!Number.isFinite(updated)) return '';
  const date = new Date(updated * 1000);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

export function ProjectContextPanel({ project, files }: {
  project: Pick<Project, 'id' | 'name'>;
  files: ProjectFile[];
}) {
  const engineAvailable = Boolean(pythonEngineUrl);
  const canLoad = engineAvailable && (isSupabaseConfigured || Boolean(readLocalEngineToken()));
  const latestSource = useRef({ name: project.name, files });
  latestSource.current = { name: project.name, files };

  const [reload, setReload] = useState(0);
  const [instructions, setInstructions] = useState('');
  const [savedInstructions, setSavedInstructions] = useState('');
  const [contextLoading, setContextLoading] = useState(canLoad);
  const [contextLoaded, setContextLoaded] = useState(false);
  const [contextError, setContextError] = useState('');
  const [savingContext, setSavingContext] = useState(false);

  const [memory, setMemory] = useState<ProjectMemoryEntry[]>([]);
  const [memoryLoading, setMemoryLoading] = useState(canLoad);
  const [memoryError, setMemoryError] = useState('');
  const [memoryActionError, setMemoryActionError] = useState('');
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryValue, setMemoryValue] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);
  const [deletingKey, setDeletingKey] = useState('');

  const [recipes, setRecipes] = useState<ProjectRecipe[]>([]);
  const [recipesLoading, setRecipesLoading] = useState(canLoad);
  const [recipesError, setRecipesError] = useState('');

  useEffect(() => {
    if (!canLoad) {
      setContextLoading(false);
      setMemoryLoading(false);
      setRecipesLoading(false);
      return;
    }
    const abort = new AbortController();
    const requestToken = readLocalEngineToken();
    setContextLoading(true);
    setContextError('');
    setMemoryLoading(true);
    setMemoryError('');
    setMemoryActionError('');
    setRecipesLoading(true);
    setRecipesError('');
    void (async () => {
      const source = latestSource.current;
      try {
        await pythonRequest('projects', requestToken, {
          method: 'POST',
          signal: abort.signal,
          body: JSON.stringify({ id: project.id, name: source.name, files: engineSource(source.files) }),
        });
      } catch (error) {
        if (abort.signal.aborted || isAbort(error)) return;
        const detail = message(error);
        setContextError(detail);
        setContextLoading(false);
        setContextLoaded(false);
        setMemoryError(detail);
        setMemoryLoading(false);
        setRecipesError(detail);
        setRecipesLoading(false);
        return;
      }
      if (abort.signal.aborted) return;
      void Promise.all([
        pythonRequest<{ instructions?: string }>(`projects/${project.id}/context`, requestToken, { signal: abort.signal })
          .then(value => {
            if (abort.signal.aborted) return;
            const text = typeof value?.instructions === 'string' ? value.instructions : '';
            setInstructions(text);
            setSavedInstructions(text);
            setContextLoaded(true);
          })
          .catch(error => {
            if (!abort.signal.aborted && !isAbort(error)) {
              setContextError(message(error));
              setContextLoaded(false);
            }
          })
          .finally(() => {
            if (!abort.signal.aborted) setContextLoading(false);
          }),
        pythonRequest<ProjectMemoryEntry[]>(`projects/${project.id}/memory`, requestToken, { signal: abort.signal })
          .then(value => {
            if (!abort.signal.aborted) setMemory(Array.isArray(value) ? value : []);
          })
          .catch(error => {
            if (!abort.signal.aborted && !isAbort(error)) setMemoryError(message(error));
          })
          .finally(() => {
            if (!abort.signal.aborted) setMemoryLoading(false);
          }),
        pythonRequest<ProjectRecipe[]>(`projects/${project.id}/skills`, requestToken, { signal: abort.signal })
          .then(value => {
            if (!abort.signal.aborted) setRecipes(Array.isArray(value) ? value : []);
          })
          .catch(error => {
            if (!abort.signal.aborted && !isAbort(error)) setRecipesError(message(error));
          })
          .finally(() => {
            if (!abort.signal.aborted) setRecipesLoading(false);
          }),
      ]);
    })();
    return () => abort.abort();
  }, [canLoad, project.id, reload]);

  if (!engineAvailable) {
    return <section className="ff-card p-4 space-y-2" aria-label="Project context">
      <div className="flex items-center gap-2">
        <BookOpen size={15} className="text-[var(--ff-primary)]" />
        <h3 className="text-sm font-semibold text-[var(--ff-text)]">Project context</h3>
      </div>
      <p className="text-xs text-[var(--ff-text-muted)]">
        Connect the Python engine to manage project instructions, memory and recipes.
      </p>
    </section>;
  }

  if (!canLoad) {
    return <section className="ff-card p-4 space-y-2" aria-label="Project context">
      <div className="flex items-center gap-2">
        <BookOpen size={15} className="text-[var(--ff-primary)]" />
        <h3 className="text-sm font-semibold text-[var(--ff-text)]">Project context</h3>
      </div>
      <p className="text-xs text-[var(--ff-text-muted)]">
        Enter your local engine token in AI Chat to manage project instructions, memory and recipes.
      </p>
    </section>;
  }

  const instructionsDirty = instructions !== savedInstructions;
  const loading = contextLoading || memoryLoading || recipesLoading;

  async function saveInstructions() {
    if (savingContext) return;
    if (instructions.length > MAX_INSTRUCTIONS) {
      setContextError(`Instructions must be ${MAX_INSTRUCTIONS.toLocaleString()} characters or fewer.`);
      return;
    }
    setSavingContext(true);
    setContextError('');
    try {
      const saved = await pythonRequest<{ instructions?: string }>(`projects/${project.id}/context`, readLocalEngineToken(), {
        method: 'PUT',
        body: JSON.stringify({ instructions }),
      });
      const value = typeof saved?.instructions === 'string' ? saved.instructions : instructions;
      setInstructions(value);
      setSavedInstructions(value);
      toast('success', 'Project instructions saved');
    } catch (error) {
      setContextError(message(error));
    } finally {
      setSavingContext(false);
    }
  }

  async function saveMemory() {
    if (savingMemory) return;
    const key = memoryKey.trim();
    const value = memoryValue.trim();
    if (!MEMORY_KEY_PATTERN.test(key)) {
      setMemoryActionError('Use 1–80 letters, numbers, underscores or hyphens for the memory key.');
      return;
    }
    if (!value || value.length > MAX_MEMORY_VALUE) {
      setMemoryActionError(`Enter a memory value up to ${MAX_MEMORY_VALUE.toLocaleString()} characters.`);
      return;
    }
    setSavingMemory(true);
    setMemoryActionError('');
    try {
      const saved = await pythonRequest<Partial<ProjectMemoryEntry>>(`projects/${project.id}/memory`, readLocalEngineToken(), {
        method: 'POST',
        body: JSON.stringify({ key, value }),
      });
      const entry: ProjectMemoryEntry = {
        key: typeof saved?.key === 'string' ? saved.key : key,
        value: typeof saved?.value === 'string' ? saved.value : value,
        agent: typeof saved?.agent === 'string' ? saved.agent : 'studio',
        job_id: typeof saved?.job_id === 'string' ? saved.job_id : null,
        updated: typeof saved?.updated === 'number' ? saved.updated : Date.now() / 1000,
      };
      setMemory(previous => [entry, ...previous.filter(item => item.key !== entry.key)]);
      setMemoryKey('');
      setMemoryValue('');
      toast('success', 'Project memory saved');
    } catch (error) {
      setMemoryActionError(message(error));
    } finally {
      setSavingMemory(false);
    }
  }

  async function deleteMemory(key: string) {
    if (deletingKey) return;
    setDeletingKey(key);
    setMemoryActionError('');
    try {
      await pythonRequest(`projects/${project.id}/memory/${encodeURIComponent(key)}`, readLocalEngineToken(), {
        method: 'DELETE',
      });
      setMemory(previous => previous.filter(entry => entry.key !== key));
      if (memoryKey === key) {
        setMemoryKey('');
        setMemoryValue('');
      }
      toast('success', `Removed memory “${key}”`);
    } catch (error) {
      setMemoryActionError(message(error));
    } finally {
      setDeletingKey('');
    }
  }

  return <section className="space-y-4" aria-label="Project context">
    <div className="flex items-end justify-between gap-2">
      <div>
        <h3 className="text-sm font-semibold text-[var(--ff-text)]">Project context</h3>
        <p className="text-xs text-[var(--ff-text-muted)]">
          Instructions, durable memory and validated recipes for the Python engine.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setReload(value => value + 1)}
        disabled={loading}
        aria-label="Reload project context"
        title="Reload project context"
        className="rounded-md p-1 text-[var(--ff-text-dim)] hover:bg-[var(--ff-surface-2)] hover:text-[var(--ff-text)] disabled:opacity-50"
      >
        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
      </button>
    </div>

    <section className="ff-card p-4 space-y-2">
      <div className="flex items-center gap-2">
        <BookOpen size={15} className="text-[var(--ff-primary)]" />
        <h4 className="text-sm font-semibold text-[var(--ff-text)]">Project instructions</h4>
      </div>
      <p className="text-xs text-[var(--ff-text-muted)]">
        Pinned to each new job. Saving does not alter jobs already queued or running.
      </p>
      {contextLoading ? <p role="status" className="text-xs text-[var(--ff-text-dim)]">Loading instructions…</p>
        : !contextLoaded ? <div className="space-y-2">
          {contextError && <p role="alert" className="text-[11px] text-[var(--ff-danger)]">{contextError}</p>}
          <Button size="sm" variant="secondary" onClick={() => setReload(value => value + 1)}>Retry</Button>
        </div>
        : <>
          <label htmlFor="project-instructions" className="sr-only">Project instructions</label>
          <textarea
            id="project-instructions"
            aria-label="Project instructions"
            className="ff-input w-full px-3 py-2 text-xs resize-y"
            rows={6}
            maxLength={MAX_INSTRUCTIONS}
            value={instructions}
            onChange={event => { setInstructions(event.target.value); setContextError(''); }}
            placeholder="Share conventions, constraints and architecture decisions for every job…"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--ff-text-dim)]">
              {instructions.length.toLocaleString()} / {MAX_INSTRUCTIONS.toLocaleString()}
            </span>
            <Button
              size="sm"
              icon={<Save size={13} />}
              disabled={savingContext || !instructionsDirty || instructions.length > MAX_INSTRUCTIONS}
              onClick={() => void saveInstructions()}
            >
              {savingContext ? 'Saving…' : 'Save instructions'}
            </Button>
          </div>
          {contextError && <p role="alert" className="text-[11px] text-[var(--ff-danger)]">{contextError}</p>}
        </>}
    </section>

    <section className="ff-card p-4 space-y-3" aria-label="Project memory">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain size={15} className="text-[var(--ff-primary)]" />
          <h4 className="text-sm font-semibold text-[var(--ff-text)]">Project memory</h4>
        </div>
        <Badge variant="info">{memory.length} {memory.length === 1 ? 'entry' : 'entries'}</Badge>
      </div>
      <p className="text-xs text-[var(--ff-text-muted)]">
        Seed decisions here so later chat, planning and build stages (including role handoffs) start with your notes.
        Agent entries keep their job and role provenance.
      </p>

      <div className="space-y-2 rounded-lg border border-[var(--ff-border)]/60 p-3">
        <label className="block space-y-1" htmlFor="project-memory-key">
          <span className="text-[11px] font-medium text-[var(--ff-text-muted)]">Memory key</span>
          <input
            id="project-memory-key"
            aria-label="Memory key"
            className="ff-input w-full px-3 py-2 text-xs font-mono"
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. design-direction"
            value={memoryKey}
            onChange={event => { setMemoryKey(event.target.value); setMemoryActionError(''); }}
          />
        </label>
        <label className="block space-y-1" htmlFor="project-memory-value">
          <span className="text-[11px] font-medium text-[var(--ff-text-muted)]">Memory value</span>
          <textarea
            id="project-memory-value"
            aria-label="Memory value"
            className="ff-input w-full px-3 py-2 text-xs resize-y"
            rows={2}
            maxLength={MAX_MEMORY_VALUE}
            placeholder="Decision, convention or handoff note for future jobs"
            value={memoryValue}
            onChange={event => { setMemoryValue(event.target.value); setMemoryActionError(''); }}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--ff-text-dim)]">
            Keys use letters, numbers, _ or - · up to 2,000 characters
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={savingMemory || !memoryKey.trim() || !memoryValue.trim()}
            onClick={() => void saveMemory()}
          >
            {savingMemory ? 'Saving…' : 'Save memory entry'}
          </Button>
        </div>
      </div>

      {memoryActionError && <p role="alert" className="text-[11px] text-[var(--ff-danger)]">{memoryActionError}</p>}
      {memoryError && <p role="alert" className="text-[11px] text-[var(--ff-danger)]">{memoryError}</p>}
      {memoryLoading ? <p role="status" className="text-xs text-[var(--ff-text-dim)]">Loading project memory…</p>
        : memory.length === 0 ? !memoryError && <p className="text-xs text-[var(--ff-text-dim)]">
          No project memory yet. Save a decision above to seed future jobs.
        </p>
        : <ul className="space-y-2" aria-label="Saved project memory">
          {memory.map(entry => {
            const when = updatedLabel(entry.updated);
            const provenance = entry.agent === 'studio' && !entry.job_id
              ? 'Studio note'
              : `${entry.agent} assertion${entry.job_id ? ` · job ${entry.job_id.slice(0, 8)}` : ''}`;
            return <li key={entry.key} className="space-y-1 rounded-lg border border-[var(--ff-border)]/60 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <code className="break-all font-mono text-[11px] font-semibold text-[var(--ff-text)]">{entry.key}</code>
                  <p className="text-[11px] text-[var(--ff-text-dim)]">
                    {provenance}{when ? ` · ${when}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Edit ${entry.key}`}
                    className="rounded-md border border-[var(--ff-border)] px-2 py-1 text-[11px] text-[var(--ff-text-muted)] hover:border-[var(--ff-border-hover)] hover:text-[var(--ff-text)]"
                    onClick={() => {
                      setMemoryKey(entry.key);
                      setMemoryValue(entry.value);
                      setMemoryActionError('');
                    }}
                  >Edit</button>
                  <button
                    type="button"
                    aria-label={`Delete ${entry.key}`}
                    disabled={deletingKey === entry.key}
                    className="flex items-center gap-1 rounded-md border border-[var(--ff-border)] px-2 py-1 text-[11px] text-[var(--ff-text-muted)] hover:border-[var(--ff-border-hover)] hover:text-[var(--ff-text)] disabled:opacity-50"
                    onClick={() => void deleteMemory(entry.key)}
                  >
                    <Trash2 size={11} />{deletingKey === entry.key ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </div>
              <p className="whitespace-pre-wrap break-words text-xs text-[var(--ff-text-muted)]">{entry.value}</p>
            </li>;
          })}
        </ul>}
    </section>

    <section className="ff-card p-4 space-y-3" aria-label="Project recipes">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListChecks size={15} className="text-[var(--ff-primary)]" />
          <h4 className="text-sm font-semibold text-[var(--ff-text)]">Project recipes</h4>
        </div>
        <Badge variant={recipesError ? 'warning' : 'info'}>
          {recipesError ? 'Needs attention' : `${recipes.length} ${recipes.length === 1 ? 'recipe' : 'recipes'}`}
        </Badge>
      </div>
      <p className="text-xs text-[var(--ff-text-muted)]">
        Validated from <code className="rounded bg-[var(--ff-surface-2)] px-1 py-0.5 font-mono text-[10px]">flutterforge.skills.json</code>.
        Recipes run deterministic <code>required_paths</code>, ranked <code>search</code> and <code>index</code> operations; no custom code runs.
      </p>
      {recipesLoading ? <p role="status" className="text-xs text-[var(--ff-text-dim)]">Loading project recipes…</p>
        : recipesError ? <div className="space-y-1">
          <p role="alert" className="text-[11px] text-[var(--ff-danger)]">{recipesError}</p>
          <p className="text-[11px] text-[var(--ff-text-dim)]">
            Fix or remove <code>flutterforge.skills.json</code> in the code editor, then reload.
          </p>
        </div>
        : recipes.length === 0 ? <p className="text-xs text-[var(--ff-text-dim)]">
          No project recipes yet. Add <code>flutterforge.skills.json</code> to register deterministic recipes.
        </p>
        : <ul className="space-y-2" aria-label="Project recipe catalog">
          {recipes.map(recipe => <li key={recipe.id} className="space-y-1 rounded-lg border border-[var(--ff-border)]/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <code className="break-all font-mono text-[11px] font-semibold text-[var(--ff-text)]">{recipe.id}</code>
              <Badge variant="info">{OPERATION_LABELS[recipe.operation] ?? recipe.operation}</Badge>
            </div>
            <p className="text-xs text-[var(--ff-text-muted)]">{recipe.description}</p>
            <p className="text-[11px] text-[var(--ff-text-dim)]">
              Roles: {(recipe.roles ?? []).join(', ') || 'any'}
            </p>
            {!!(recipe.paths ?? []).length && <p className="text-[11px] text-[var(--ff-text-dim)]">
              Paths: {(recipe.paths ?? []).join(', ')}
            </p>}
            {recipe.query && <p className="text-[11px] text-[var(--ff-text-dim)]">
              Query: “{recipe.query}”
            </p>}
          </li>)}
        </ul>}
    </section>
  </section>;
}

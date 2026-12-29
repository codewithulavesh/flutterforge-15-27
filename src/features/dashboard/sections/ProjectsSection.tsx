import { IndiaFlourish } from '@/components/IndiaFlourish';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/stores/project.store';
import { toast } from '@/components/ui/toast-events';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpRight, LayoutGrid, List, Layers, FolderOpen, Search, SearchX, Sparkles, X } from 'lucide-react';
import { EngineProjects } from '../EngineProjects';
import { ProjectCard } from '../ProjectCard';
import { CreateProjectCard } from '../CreateProjectCard';
import { Skeleton } from '@/components/ui/Skeleton';
import type { Project } from '@/types';

type SortBy = 'updated' | 'created' | 'name';

const starters = [
  ['Campus planner', 'Build a campus planner with a weekly timetable, assignment deadlines and reminders.'],
  ['Storefront', 'Build a mobile storefront with product search, a favorites list and a shopping cart.'],
  ['Habit tracker', 'Build a habit tracker with daily check-ins, streaks and a weekly progress view.'],
];

function parseSort(value: string | null): SortBy {
  return value === 'created' || value === 'name' ? value : 'updated';
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function ProjectSkeletons({ layout }: { layout: string }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading projects"
      className="project-grid" data-layout={layout}
    >
      {Array.from({ length: 8 }).map((_, index) => {
        const delay = `${index * 80}ms`;
        return (
          <div
            aria-hidden
            className="flex flex-col overflow-hidden rounded-[20px] border border-[var(--fb-line)] bg-[var(--fb-card)] shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_12px_32px_-16px_rgba(0,0,0,0.6)]"
            key={index}
          >
            <div className="relative h-24 shrink-0 overflow-hidden border-b border-[var(--fb-line)] bg-[var(--fb-soft)]/60">
              <Skeleton rounded="md" className="absolute left-4 top-4 h-10 w-10" style={{ animationDelay: delay }} />
              <Skeleton rounded="sm" className="absolute bottom-3 left-4 h-2.5 w-24" style={{ animationDelay: delay }} />
              <Skeleton rounded="md" className="absolute right-3 top-3 h-8 w-8" style={{ animationDelay: delay }} />
            </div>
            <div className="flex flex-1 flex-col gap-2.5 p-5">
              <Skeleton rounded="full" className="h-3.5 w-2/3" style={{ animationDelay: delay }} />
              <Skeleton rounded="full" className="h-2 w-28" style={{ animationDelay: delay }} />
              <div className="mt-0.5 flex flex-col gap-2">
                <Skeleton rounded="full" className="h-2 w-full" style={{ animationDelay: delay }} />
                <Skeleton rounded="full" className="h-2 w-4/5" style={{ animationDelay: delay }} />
              </div>
              <div className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--fb-line)] pt-4">
                <Skeleton rounded="full" className="h-2 w-28" style={{ animationDelay: delay }} />
                <Skeleton rounded="md" className="h-8 w-8" style={{ animationDelay: delay }} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ProjectsSection({
  projects,
  loading,
  firstName,
  onNewProject,
  loadError,
  onRetry,
}: {
  projects: Project[];
  loading: boolean;
  firstName?: string;
  onNewProject: (brief?: string) => void;
  loadError?: string | null;
  onRetry?: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const sortBy = parseSort(params.get('sort'));
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [brief, setBrief] = useState('');
  const briefInput = useRef<HTMLTextAreaElement>(null);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLDivElement>(null);

  // "/" focuses search, like most dev tools (ignored while typing in a field).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.querySelector('input')?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [adding, setAdding] = useState(false);
  async function addSprout() {
    setAdding(true);
    try {
      const project = await useProjectStore.getState().createProject({
        name: 'Sprout', description: 'Track daily water intake with a progress ring, timed entries and undo.',
        starter: 'sprout', template: 'blank', flutter_version: '3.47.5', state_management: 'setState',
      });
      if (!project) throw new Error(useProjectStore.getState().error || 'Could not import Sprout.');
      setSearch('');
      changeSort('updated');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not import Sprout.');
    } finally {
      setAdding(false);
    }
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...projects]
      .filter(
        (project) =>
          !query ||
          project.name.toLowerCase().includes(query) ||
          project.description?.toLowerCase().includes(query),
      )
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'created') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        const pin = Number(b.config?.defaultStarter === 'sprout') - Number(a.config?.defaultStarter === 'sprout');
        return pin || new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });
  }, [projects, search, sortBy]);

  const hasProjects = projects.length > 0;
  const searching = search.trim().length > 0;

  const changeSort = (next: SortBy) => {
    const nextParams = new URLSearchParams(params);
    if (next === 'updated') nextParams.delete('sort');
    else nextParams.set('sort', next);
    setParams(nextParams, { replace: true });
  };

  return (
    <div className="project-home">
      <section className="project-launch" aria-labelledby="launch-title">
        <div className="launch-intro">
          <IndiaFlourish />
          <p>{greeting()}{firstName ? `, ${firstName}` : ''}</p>
          <h1 id="launch-title">What will you <em>build?</em></h1>
        </div>
        <div className="launch-editor">
        <form className="launch-brief" onSubmit={event => { event.preventDefault(); if (brief.trim()) onNewProject(brief.trim()); }}>
          <textarea aria-label="App idea" ref={briefInput} value={brief} maxLength={2000} rows={3}
            placeholder="Describe the Flutter app you have in mind…"
            onChange={event => setBrief(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
          <div><span><Layers size={14} /> Flutter project</span><button disabled={!brief.trim()}>Continue <ArrowUpRight size={16} /></button></div>
        </form>
        <div className="launch-starters" aria-label="App ideas">
          {!loading && !loadError && !projects.some(p => p.config?.defaultStarter === 'sprout') &&
            <button type="button" disabled={adding} onClick={addSprout}>{adding ? 'Adding Sprout…' : 'Add Sprout'}</button>}
          {starters.map(([label, prompt]) => <button type="button" key={label} onClick={() => { setBrief(prompt); briefInput.current?.focus(); }}>{label}</button>)}</div>
        </div>
      </section>
      {!loading && <EngineProjects projects={projects} />}
      <div className="project-tools">
        <h2>Your projects <span aria-live="polite">{loading ? '…' : searching ? `${filtered.length} of ${projects.length}` : projects.length}</span></h2>
        {hasProjects && <>
          <div className="project-search" ref={searchRef}>
            <Search size={16} aria-hidden />
            <input aria-label="Search projects" placeholder="Search projects…" value={search}
              onChange={event => setSearch(event.target.value)}
              onKeyDown={event => { if (event.key === 'Escape') setSearch(''); }} />
            {searching ? <button type="button" aria-label="Clear search" onClick={() => setSearch('')}><X size={16} /></button> : <kbd>/</kbd>}
          </div>
          <select aria-label="Sort projects" value={sortBy} onChange={event => changeSort(event.target.value as SortBy)}>
            <option value="updated">Last updated</option>
            <option value="created">Newest first</option>
            <option value="name">Name (A-Z)</option>
          </select>
          <div className="project-layout" role="group" aria-label="Project layout">
            <button type="button" aria-label="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><LayoutGrid size={17} /></button>
            <button type="button" aria-label="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={18} /></button>
          </div>
        </>}
      </div>

      {/* ── Projects ───────────────────────────────────────────────── */}
      {loading ? (
        <ProjectSkeletons layout={layout} />
      ) : loadError ? (
        <section role="alert" className="ff-dash-panel p-6">
          <h2 className="text-lg font-semibold">Couldn’t load your projects</h2>
          <p className="my-3 text-sm text-[var(--fb-muted)]">{loadError}</p>
          <button type="button" onClick={onRetry} className="rounded-full border border-[var(--fb-line)] px-4 py-2 text-sm">Try again</button>
        </section>
      ) : !hasProjects ? (
        <div className="mx-auto flex max-w-xl flex-col items-center justify-center rounded-[28px] border border-dashed border-[var(--fb-line)] bg-[var(--fb-card)] px-6 py-16 text-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-[18px] bg-[var(--fb-soft)] text-[var(--dash-accent-text)]">
            <FolderOpen size={26} />
          </div>
          <h2 className="project-empty-title">Your first forge</h2>
          <p className="mt-3 max-w-sm text-[13px] leading-relaxed text-[var(--fb-muted)]">
            Describe an app and FlutterForge will write, compile and preview it for you.
          </p>
          <button
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--fb-ink)] px-5 text-[12px] font-semibold text-[var(--fb-bg)] transition-transform hover:-translate-y-px"
            onClick={() => onNewProject()}
            type="button"
          >
            <Sparkles size={15} />
            Create your first app
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-[18px] border border-[var(--fb-line)] bg-[var(--fb-soft)] text-[var(--fb-muted)]">
            <SearchX size={24} />
          </div>
          <h2 className="project-empty-title">No matches</h2>
          <p className="mt-3 max-w-sm text-[13px] leading-relaxed text-[var(--fb-muted)]">
            Nothing matches “{search.trim()}”. Try another keyword.
          </p>
          <button
            className="mt-6 inline-flex h-11 items-center rounded-full border border-[var(--fb-line)] px-4 text-[11.5px] font-medium text-[var(--fb-muted)] transition-colors hover:border-[var(--fb-ink)] hover:text-[var(--fb-ink)]"
            onClick={() => setSearch('')}
            type="button"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="project-grid" data-layout={layout}>
          {!searching && <CreateProjectCard onClick={() => onNewProject()} />}
          {filtered.map((project, index) => (
            <ProjectCard index={index} key={project.id} project={project} />
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { CheckCircle2, Layers, Palette, Workflow } from 'lucide-react';
import { pythonRequest, readLocalEngineToken } from '@/agent/pythonEngineClient';
import { isSupabaseConfigured } from '@/services/supabase';

interface Skill {
  id: string;
  version: string;
  category: string;
  description: string;
  roles: string[];
}

const packs = [
  { id: 'ui-ux-pro-max', label: 'UI UX Pro Max', icon: Palette },
  { id: 'flutter-autonomous-template', label: 'Flutter Autonomous Template', icon: Layers },
  { id: 'superpowers', label: 'Superpowers', icon: Workflow },
];

export function EngineSkills() {
  const [catalog, setCatalog] = useState<Skill[]>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    pythonRequest<Skill[]>('skills', isSupabaseConfigured ? '' : readLocalEngineToken(), {
      signal: controller.signal,
    }).then(data => {
      if (!controller.signal.aborted) setCatalog(data);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Cannot load skills.');
    });
    return () => controller.abort();
  }, [attempt]);

  return <section className="space-y-6 text-[var(--fb-ink)]" aria-labelledby="engine-skills">
    <header>
      <h1 id="engine-skills" className="text-2xl font-semibold tracking-tight">Agent skills</h1>
      <p className="mt-2 text-sm text-[var(--fb-muted)]">FlutterForge automatically selects guidance for each stage of a build.</p>
    </header>
    {error ? <p role="alert">{error} <button className="underline" onClick={() => retry(n => n+1)}>Retry</button></p>
      : !catalog ? <p role="status">Loading engine skills…</p> : <>
        <div className="grid gap-4 lg:grid-cols-3">
          {packs.map(({id, label, icon: Icon}) => {
            const skill = catalog.find(item => item.id === id && item.category === 'local-default');
            return <article key={id} className="rounded-2xl border border-[var(--fb-line)] bg-[var(--fb-card)] p-5">
              <div className="flex items-center justify-between text-[var(--dash-accent-text)]">
                <Icon size={22} aria-hidden/>
                {skill && <span className="flex items-center gap-1 text-xs"><CheckCircle2 size={14}/>Default</span>}
              </div>
              <h2 className="mt-5 font-semibold">{label}</h2>
              {skill ? <>
                <p className="mt-2 text-sm leading-relaxed text-[var(--fb-muted)]">{skill.description}</p>
                <ul className="my-4 flex flex-wrap gap-1.5">{skill.roles.map(role =>
                  <li className="rounded-full bg-[var(--fb-soft)] px-2 py-1 text-xs" key={role}>{role}</li>)}</ul>
                <small className="font-mono text-[var(--fb-muted)]">Local · {skill.version}</small>
              </> : <p className="mt-2 text-sm">Unavailable on this engine</p>}
            </article>;
          })}
        </div>
        <h2 className="font-semibold">Built-in tools</h2>
        <dl className="divide-y divide-[var(--fb-line)]">{catalog.filter(s => s.category !== 'local-default').map(s =>
          <div key={s.id} className="grid gap-2 py-3 text-sm sm:grid-cols-[13rem_1fr]">
            <dt className="font-mono">{s.id}</dt><dd className="text-[var(--fb-muted)]">{s.description}</dd>
          </div>)}</dl>
      </>}
  </section>;
}

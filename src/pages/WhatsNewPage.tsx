import { useState } from 'react';
import { Sparkles, Wrench, Zap } from 'lucide-react';
import { PublicHelpLayout } from './PublicHelpLayout';

const UPDATES = [
  { date: '2026-05', tag: 'New', icon: Sparkles, title: 'Functional project connectors', body: 'Connect public GitHub repositories and pub.dev packages directly in Generator settings. FlutterForge syncs metadata into your next AI run.' },
  { date: '2026-05', tag: 'Improved', icon: Wrench, title: 'Workspace chat experience', body: 'Cleaner chat layout, structured assistant responses, and a more compact composer for faster iteration in the AI builder.' },
  { date: '2026-04', tag: 'New', icon: Zap, title: 'Prompt-first project creation', body: 'Start from a landing-page prompt and carry it into signup and project creation for a faster idea-to-app flow.' },
  { date: '2026-04', tag: 'Improved', icon: Sparkles, title: 'Landing and dashboard redesign', body: 'A refreshed FlutterForge visual system across landing, auth, and dashboard surfaces for a more consistent product experience.' },
];

const filters = ['All updates', 'New', 'Improved'] as const;

export function WhatsNewPage() {
  const [filter, setFilter] = useState<(typeof filters)[number]>('All updates');
  const updates = UPDATES.filter(update => filter === 'All updates' || update.tag === filter);

  return <PublicHelpLayout title="What’s new" label="Changelog" intro="Follow new features and improvements to FlutterForge Studio.">
    <section className="help-release" aria-labelledby="release-title">
      <div className="help-section-bar">
        <h2 id="release-title">Release notes</h2>
        <div className="help-filters" role="group" aria-label="Filter release notes">
          {filters.map(option => <button key={option} type="button" aria-pressed={option === filter} onClick={() => setFilter(option)}>{option}</button>)}
        </div>
      </div>
      <p className="sr-only" role="status">{updates.length} updates</p>
      {updates.map(update => <article key={update.title} className="help-release-row">
        <time dateTime={update.date}>{new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(update.date))}</time>
        <div className="help-release-card">
          <span className="help-kicker"><update.icon size={15} aria-hidden="true" />{update.tag}</span>
          <h3>{update.title}</h3>
          <p>{update.body}</p>
        </div>
      </article>)}
    </section>
  </PublicHelpLayout>;
}

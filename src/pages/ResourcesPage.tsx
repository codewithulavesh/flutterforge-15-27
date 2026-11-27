import { Link } from 'react-router-dom';
import { ArrowUpRight, BookOpen, LifeBuoy, Newspaper, Workflow } from 'lucide-react';
import { PublicHelpLayout } from './PublicHelpLayout';

const resources = [
  { title: 'Documentation', text: 'Find setup instructions, workspace controls and project settings.', to: '/docs', Icon: BookOpen },
  { title: 'AI agents', text: 'Explore how agents plan features and work with Flutter source.', to: '/agents', Icon: Workflow },
  { title: 'Release notes', text: 'Catch up on changes to the studio and generation workflow.', to: '/whats-new', Icon: Newspaper },
  { title: 'Support', text: 'Troubleshoot a build, find billing help or contact support.', to: '/support', Icon: LifeBuoy },
];

export function ResourcesPage() {
  return <PublicHelpLayout title="Resources" label="FlutterForge help" intro="Guides and references for taking a Flutter project from its first brief to source export.">
    <div className="help-columns">
      <section className="help-feature"><span className="help-kicker"><BookOpen size={16} aria-hidden="true"/> Quickstart</span><h2>Your first Flutter app</h2>
        <ol><li><strong>Write the brief.</strong> Open the dashboard and describe who will use your app and what they should be able to do.</li>
          <li><strong>Review the build.</strong> Open Preview in the studio. If compilation fails, select View output to see the failed check.</li>
          <li><strong>Take the source with you.</strong> Open Export and choose Download ZIP.</li></ol>
        <Link className="help-action" to="/docs#getting-started">Read the quickstart <ArrowUpRight size={16}/></Link>
      </section>
      <section className="help-directory" aria-label="Resource directory"><h2>Explore resources</h2>{resources.map(({title,text,to,Icon}) =>
        <Link key={to} to={to}><Icon aria-hidden="true"/><div><h3>{title}</h3><p>{text}</p></div><ArrowUpRight size={17} aria-hidden="true"/></Link>
      )}</section>
    </div>
  </PublicHelpLayout>;
}

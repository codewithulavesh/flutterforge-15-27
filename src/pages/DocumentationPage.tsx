import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { PublicHelpLayout } from './PublicHelpLayout';

const guides = [
  { id: 'getting-started', title: 'Getting started', steps: ['Open the dashboard and create a project. Describe who the app is for, its main screens, and what users should be able to do.', 'Generate the project, then open Preview in the studio to check the result.'], to: '/dashboard', action: 'Open dashboard' },
  { id: 'workspace', title: 'Workspace and source code', steps: ['Review the generated Flutter source and use the builder chat to request focused changes. Check the preview after each change.', 'If compilation fails, select View output. To save a copy of your source, open Export and choose Download ZIP.'], to: '/support', action: 'Get build help' },
  { id: 'agents', title: 'AI agents', steps: ['Describe the feature, the files or screens it affects, and how you will verify the result. Use a separate request for each unrelated change.'], to: '/agents', action: 'Explore agents' },
  { id: 'connectors', title: 'Project settings and connectors', steps: ['Open Generator settings and connect a public GitHub repository or a pub.dev package. FlutterForge syncs metadata into your next AI run.'], to: '/dashboard/settings', action: 'Open settings' },
  { id: 'billing', title: 'Plans and billing', steps: ['Open Billing from your dashboard to review your plan and usage. Contact support for help with a billing issue.'], to: '/dashboard/billing', action: 'Open billing' },
];

export function DocumentationPage() {
  return <PublicHelpLayout title="Documentation" label="Build with FlutterForge" intro="Create your first project, work with generated Flutter code, and export your source.">
    <div className="help-docs">
      <nav className="help-toc" aria-label="On this page">
        <h2>On this page</h2>
        {guides.map(guide => <Link key={guide.id} to={{ hash: '#' + guide.id }}>{guide.title}</Link>)}
      </nav>
      <div className="help-guides">
        {guides.map(guide => <section key={guide.id} id={guide.id} aria-labelledby={guide.id + '-title'}>
          <h2 id={guide.id + '-title'}>{guide.title}</h2>
          {guide.steps.map(step => <p key={step}>{step}</p>)}
          <Link className="help-inline" to={guide.to}>{guide.action}<ArrowUpRight size={16} aria-hidden="true" /></Link>
        </section>)}
      </div>
    </div>
  </PublicHelpLayout>;
}

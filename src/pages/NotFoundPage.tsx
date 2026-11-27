import { Link } from 'react-router-dom';
import { PublicHelpLayout } from './PublicHelpLayout';

export function NotFoundPage() {
  return <PublicHelpLayout title="Page not found" label="404" intro="This page may have moved. You can return home or open your projects.">
    <div className="help-recovery"><Link className="help-action" to="/dashboard">Open dashboard</Link><Link to="/">Back to home</Link></div>
  </PublicHelpLayout>;
}

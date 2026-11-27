import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Mail } from 'lucide-react';
import { PublicHelpLayout } from './PublicHelpLayout';

const address = 'support@flutterforge.app';
const questions = [
  ['How do I start a project?', 'Open the dashboard, describe your app and select Continue. Review the project settings before generating your app.'],
  ['Where can I inspect a failed build?', 'In the studio, select View output beside the failed build status. Include the failed check and its error message when contacting support.'],
  ['How do I export my source?', 'Open Export in your project workspace and select Download ZIP. Save your editor changes first to include them in the archive.'],
  ['Where do I manage billing?', 'Open Plans & billing from the dashboard sidebar. Usage & credits shows your usage.'],
];

export function SupportPage() {
  const [status, setStatus] = useState('');
  function compose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    if (!value('name') || !value('message')) {
      setStatus('Enter your name and a description of the issue.');
      return;
    }
    const body = 'Name: ' + value('name') + '\nReply email: ' + value('email') + '\n\n' + value('message');
    window.location.href = 'mailto:' + address + '?subject=' + encodeURIComponent('FlutterForge support — ' + value('name')) + '&body=' + encodeURIComponent(body);
    setStatus('Finish sending in your email app. If it didn’t open, use the address above. Your message is still here.');
  }
  return <PublicHelpLayout title="Support" intro="Find an answer about your workspace, troubleshoot a build or get in touch.">
    <div className="help-columns"><section className="help-questions"><h2>Common questions</h2>
      {questions.map(([q,a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      <Link className="help-inline" to="/docs">Read the documentation <ArrowUpRight size={16}/></Link>
    </section>
    <section className="help-contact"><Mail aria-hidden="true"/><h2>Contact support</h2>
      <p>Prepare a draft in your email app or write directly to <a href={'mailto:' + address}>{address}</a>.</p>
      <form onSubmit={compose} onChange={() => setStatus('')}>
        <label>Name<input name="name" autoComplete="name" required maxLength={100}/></label>
        <label>Reply email<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
        <label>What happened?<textarea name="message" required rows={5} maxLength={2000} placeholder="Include the steps you took and any error message."/></label>
        <button className="help-action">Open email draft <ArrowUpRight size={16}/></button>
        {status && <p role="status">{status}</p>}
      </form>
    </section></div>
  </PublicHelpLayout>;
}

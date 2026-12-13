import { useEffect, useState } from 'react';
import './desktop-update.css';

export function DesktopUpdateButton() {
  const [version, setVersion] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const bridge = window.flutterforgeDesktop;
    if (!bridge?.checkUpdates) return;
    let active = true;
    const check = () => { void bridge.checkUpdates().then(update => { if (active) setVersion(update?.version ?? null); }).catch(() => {}); };
    check();
    const timer = window.setInterval(check, 60 * 60 * 1000);
    window.addEventListener('online', check);
    return () => { active = false; clearInterval(timer); window.removeEventListener('online', check); };
  }, []);
  if (!version) return null;
  return <div className="desktop-update" aria-live="polite">
    <button type="button" disabled={opening} title={`Download FlutterForge ${version}`} onClick={async () => {
      setOpening(true); setError('');
      try { if (!await window.flutterforgeDesktop?.openUpdate()) setError('Download page unavailable. Please try again.'); }
      catch { setError('Could not open the download page. Please try again.'); }
      finally { setOpening(false); }
    }}>{opening ? 'Opening download…' : `Update available · v${version}`}</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}

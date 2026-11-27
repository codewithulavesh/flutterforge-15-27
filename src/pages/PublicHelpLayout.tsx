import { usePageReveal } from '@/hooks/usePageReveal';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { useAuthStore } from '@/stores/auth.store';
import './public-help.css';

export function PublicHelpLayout({ title, intro, label, children }: { title: string; intro: string; label?: string; children: ReactNode }) {
  const revealRef = usePageReveal(title);
  const session = useAuthStore(state => state.session);
  const [menuOpen, setMenuOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash, title]);
  useEffect(() => {
    const previous = document.title;
    document.title = title + ' — FlutterForge';
    return () => { document.title = previous; };
  }, [title]);
  return <div ref={revealRef} className="public-help">
    <a className="help-skip" href="#help-main">Skip to content</a>
    <header className="help-bar" onKeyDown={event => {
      if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); toggle.current?.focus(); }
    }}>
      <Link className="help-brand" to="/">FlutterForge</Link>
      <button type="button" ref={toggle} className="help-menu" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="help-nav" onClick={() => setMenuOpen(open => !open)}>
        {menuOpen ? <X size={20}/> : <Menu size={20}/>}
      </button>
      <nav id="help-nav" data-open={menuOpen} aria-label="Product navigation" onClick={() => setMenuOpen(false)}>{[['/products','Products'],['/agents','Agents'],['/docs','Docs'],['/resources','Resources'],['/whats-new',"What's new"],['/support','Support']].map(([url,label]) => <NavLink key={url} to={url}>{label}</NavLink>)}</nav>
      <Link className="help-action" to={session ? '/dashboard' : '/login'}>{session ? 'Open studio' : 'Sign in'} <ArrowUpRight size={16} aria-hidden="true"/></Link>
    </header>
    <main id="help-main" tabIndex={-1}>
      <div className="help-hero">{label && <span className="help-kicker">{label}</span>}<h1>{title}</h1><p>{intro}</p></div>
      {children}
    </main>
    <footer><Link className="help-brand" to="/">FlutterForge</Link><nav aria-label="Legal"><Link to="/legal/privacy">Privacy</Link><Link to="/legal/terms">Terms</Link></nav></footer>
  </div>;
}

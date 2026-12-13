import { IndiaFlourish } from '@/components/IndiaFlourish';
import Navbar2 from '@/components/ui/navbar2';
import { BrandLogo } from '@/components/BrandLogo';
import { usePageReveal } from '@/hooks/usePageReveal';
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import './public-help.css';

export function PublicHelpLayout({ title, intro, label, children }: { title: string; intro: string; label?: string; children: ReactNode }) {
  const revealRef = usePageReveal(title);
  const { hash, pathname } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash, title]);
  useEffect(() => {
    const previous = document.title;
    document.title = title + ' — FlutterForge';
    return () => { document.title = previous; };
  }, [title]);
  return <div ref={revealRef} className="public-help" data-route={pathname}>
    <a className="help-skip" href="#help-main">Skip to content</a>
    <Navbar2 />
    <main id="help-main" tabIndex={-1}>
      <div className="help-hero"><IndiaFlourish />{label && <span className="help-kicker">{label}</span>}<h1>{title}</h1><p>{intro}</p></div>
      {children}
    </main>
    <footer><Link className="help-brand" to="/"><BrandLogo size={60} variant="wordmark" /></Link><nav aria-label="Legal"><Link to="/legal/privacy">Privacy</Link><Link to="/legal/terms">Terms</Link></nav></footer>
  </div>;
}

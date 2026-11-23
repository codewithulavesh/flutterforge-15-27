import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, Menu, Sparkles, Wrench, X, Zap } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useAuthStore } from '@/stores/auth.store';
import './lime-landing.css';

const UPDATES = [
  { date: '2026-05', tag: 'New', icon: Sparkles, title: 'Functional project connectors', body: 'Connect public GitHub repositories and pub.dev packages directly in Generator settings. FlutterForge syncs metadata into your next AI run.' },
  { date: '2026-05', tag: 'Improved', icon: Wrench, title: 'Workspace chat experience', body: 'Cleaner chat layout, structured assistant responses, and a more compact composer for faster iteration in the AI builder.' },
  { date: '2026-04', tag: 'New', icon: Zap, title: 'Prompt-first project creation', body: 'Start from a landing-page prompt and carry it into signup and project creation for a faster idea-to-app flow.' },
  { date: '2026-04', tag: 'Improved', icon: Sparkles, title: 'Landing and dashboard redesign', body: 'A refreshed FlutterForge visual system across landing, auth, and dashboard surfaces for a more consistent product experience.' },
];

export function WhatsNewPage() {
  const session = useAuthStore(s => s.session);
  const reduced = useReducedMotion() ?? false;
  const [menuOpen, setMenuOpen] = useState(false);
  const workspace = session ? '/dashboard' : '/signup';
  const action = session ? 'Open studio' : 'Try for free';

  useEffect(() => {
    const prev = document.title;
    document.title = "What's New — FlutterForge";
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = prev; };
  }, []);
  useEffect(() => {
    if (reduced) return;
    const lenis = new Lenis({ autoRaf: true, duration: 1.15, smoothWheel: true });
    return () => lenis.destroy();
  }, [reduced]);

  return (
    <div className="lv-page" data-reduced-motion={reduced || undefined}>
      <a className="lv-skip" href="#lv-main">Skip to main content</a>
      <div className="lv-frame lv-frame--top" aria-hidden="true" />
      <div className="lv-frame lv-frame--bottom" aria-hidden="true" />
      <div className="lv-frame lv-frame--left" aria-hidden="true" />
      <div className="lv-frame lv-frame--right" aria-hidden="true" />
      {['tl', 'tr', 'bl', 'br'].map(p => (
        <svg key={p} className={`lv-corner lv-corner--${p}`} width="50" height="50" viewBox="0 0 50 50" fill="none" aria-hidden="true">
          <path d="M5.50871e-06 0C-0.00788227 37.3001 8.99616 50.0116 50 50H5.50871e-06V0Z" fill="currentColor" />
        </svg>
      ))}
      <header className="lv-header">
        <div className="lv-header-inner">
          <Link className="lv-brand" to="/" aria-label="FlutterForge home"><span className="lv-brand-dot" aria-hidden="true" /><span>FlutterForge</span></Link>
          <nav className="lv-nav" aria-label="Landing navigation" data-open={menuOpen || undefined}>
            <Link to="/products">Products</Link>
            <Link to="/resources">Resources</Link>
            <Link className="lv-nav-extra" to="/agents">Agents</Link>
            <Link to="/#pricing-title">Pricing</Link>
            <Link className="lv-nav-extra" to="/#lv-questions">Questions</Link>
          </nav>
          <nav className="lv-quick-nav" aria-label="Quick navigation">
            <Link className="lv-quick-extra" to="/agents">Agents</Link>
            <Link className="lv-signin" to="/login">Sign in</Link>
            <Link className="lv-ref-cta lv-header-cta" to={workspace}><span>{action}</span><span className="lv-ref-cta-icon"><ArrowDownRight size={17} aria-hidden="true" /></span></Link>
          </nav>
          <button type="button" className="lv-menu-toggle" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>
            {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <main id="lv-main">
        <section className="lv-hero" aria-labelledby="whats-new-title" style={{ minHeight: 'auto', paddingBottom: 80 }}>
          <div className="lv-hero-bg" aria-hidden="true" />
          <div className="lv-hero-copy">
            <p style={{ fontSize: 14, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(20,20,20,.55)', marginBottom: 16 }}>What's new</p>
            <h1 id="whats-new-title"><span>Product updates</span><span>and <em>improvements</em></span></h1>
            <p style={{ maxWidth: 640, margin: '24px auto 0', fontSize: 18, lineHeight: 1.6, color: 'rgba(20,20,20,.72)' }}>
              The latest FlutterForge features, fixes, and improvements.
            </p>
          </div>
        </section>

        <section className="lv-features" aria-labelledby="updates-title">
          <div style={{ maxWidth: 900, margin: '0 auto', display: 'grid', gap: 20 }}>
            <h2 id="updates-title" className="sr-only">Updates</h2>
            {UPDATES.map(u => (
              <article key={u.title} className="lv-card lv-card-green" style={{ minHeight: 0 }}>
                <div className="lv-card-copy">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--lv-accent)' }}>{u.tag}</span>
                    <span style={{ fontSize: 12, opacity: 0.65 }}>{u.date}</span>
                  </div>
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: 10 }}><u.icon size={20} aria-hidden="true" style={{ color: 'var(--lv-accent)' }} /> {u.title}</h3>
                  <p>{u.body}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="lv-footer">
        <div className="lv-footer-cta">
          <div className="lv-footer-cta-bg" aria-hidden="true" />
          <div className="lv-footer-cta-inner">
            <h2>Ready to build your next Flutter app?</h2>
            <div style={{ marginTop: 24 }}><Link className="lv-solid-btn" to={workspace} style={{ display: 'inline-flex' }}>{session ? 'Open studio' : 'Get started'} <ArrowRight size={16} aria-hidden="true" /></Link></div>
          </div>
        </div>
        <div className="lv-footer-base">
          <div className="lv-footer-top">
            <Link className="lv-brand lv-footer-brand" to="/" aria-label="FlutterForge home"><span className="lv-brand-dot" aria-hidden="true" /><span>FlutterForge</span></Link>
            <nav className="lv-footer-nav" aria-label="Footer navigation">
              <div><h3>Menu</h3><Link to="/products">Products</Link><Link to="/resources">Resources</Link><Link to="/agents">Agents</Link></div>
              <div><h3>Company</h3><Link to="/support">Support</Link><Link to="/legal/terms">Terms</Link><Link to="/legal/privacy">Security</Link></div>
              <div><h3>Social</h3><a href="https://x.com" target="_blank" rel="noreferrer">X (Twitter)</a><a href="https://www.linkedin.com" target="_blank" rel="noreferrer">LinkedIn</a></div>
            </nav>
          </div>
          <p className="lv-copyright">© {new Date().getFullYear()} FlutterForge. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, BookOpen, FileCode2, HelpCircle, Menu, MessageSquare, Newspaper, Video, X } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useAuthStore } from '@/stores/auth.store';
import './lime-landing.css';

const RESOURCES = [
  { icon: BookOpen, title: 'Documentation', body: 'Learn how to use FlutterForge, from your first prompt to exporting production-ready Flutter code.', href: '/docs', cta: 'View docs' },
  { icon: Video, title: 'Guides & Tutorials', body: 'Step-by-step guides for building common app patterns, integrating APIs, and shipping faster.', href: '/resources', cta: 'Browse guides' },
  { icon: FileCode2, title: 'Templates & Examples', body: 'Start from proven app templates and examples to move from idea to working prototype quickly.', href: '/products', cta: 'See examples' },
  { icon: MessageSquare, title: 'Community', body: 'Connect with other builders, share what you’re making, and get feedback from the FlutterForge community.', href: '/support', cta: 'Get support' },
  { icon: Newspaper, title: 'Blog & Updates', body: 'Product updates, tips, and deep dives on building Flutter apps with AI.', href: '/whats-new', cta: 'Read updates' },
  { icon: HelpCircle, title: 'Help Center', body: 'Find answers to common questions, troubleshooting steps, and support options.', href: '/support', cta: 'Get help' },
];

export function ResourcesPage() {
  const session = useAuthStore(s => s.session);
  const reduced = useReducedMotion() ?? false;
  const [menuOpen, setMenuOpen] = useState(false);
  const workspace = session ? '/dashboard' : '/signup';
  const action = session ? 'Open studio' : 'Try for free';

  useEffect(() => {
    const prev = document.title;
    document.title = 'Resources — FlutterForge';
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
        <section className="lv-hero" aria-labelledby="resources-title" style={{ minHeight: 'auto', paddingBottom: 80 }}>
          <div className="lv-hero-bg" aria-hidden="true" />
          <div className="lv-hero-copy">
            <p style={{ fontSize: 14, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(20,20,20,.55)', marginBottom: 16 }}>Resources</p>
            <h1 id="resources-title"><span>Learn, build,</span><span>and <em>ship faster</em></span></h1>
            <p style={{ maxWidth: 640, margin: '24px auto 0', fontSize: 18, lineHeight: 1.6, color: 'rgba(20,20,20,.72)' }}>
              Guides, docs, and community resources to help you get the most out of FlutterForge.
            </p>
          </div>
        </section>

        <section className="lv-features" aria-labelledby="resources-grid-title">
          <div style={{ maxWidth: 1120, margin: '0 auto' }}>
            <h2 id="resources-grid-title" style={{ textAlign: 'center', fontSize: 'clamp(28px,4vw,44px)', fontWeight: 600, letterSpacing: '-0.03em', marginBottom: 48, color: '#fafafa' }}>Resources for every stage</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
              {RESOURCES.map(r => (
                <article key={r.title} className="lv-card" style={{ minHeight: 0, background: '#1a1a1a', border: '1px solid #262626', color: '#fafafa' }}>
                  <div className="lv-card-copy" style={{ padding: 28 }}>
                    <r.icon size={28} aria-hidden="true" style={{ marginBottom: 16, color: 'var(--lv-accent)' }} />
                    <h3>{r.title}</h3>
                    <p>{r.body}</p>
                    <Link to={r.href} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 16, color: 'var(--lv-accent)', fontWeight: 600, fontSize: 14 }}>{r.cta} <ArrowRight size={14} aria-hidden="true" /></Link>
                  </div>
                </article>
              ))}
            </div>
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

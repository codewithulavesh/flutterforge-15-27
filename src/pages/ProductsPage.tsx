import { usePageReveal } from '@/hooks/usePageReveal';
import { useLandingMenu } from './useLandingMenu';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, Check, Code2, Eye, Layers, Menu, Sparkles, Wand2, X, Zap } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useAuthStore } from '@/stores/auth.store';
import './lime-landing.css';

const PRODUCTS = [
  { icon: Wand2, title: 'AI App Builder', body: 'Describe your idea in plain language and get a real Flutter app scaffold with screens, navigation, and editable code.' },
  { icon: Eye, title: 'Live Preview', body: 'See your app update in real time as you iterate. Test flows, tweak UI, and validate ideas without leaving the workspace.' },
  { icon: Code2, title: 'Clean Flutter Code', body: 'Export production-ready Flutter code you own. No black boxes — just clear, editable project structure.' },
  { icon: Layers, title: 'Multi-Platform', body: 'Build once for mobile, web, and desktop from a single Flutter codebase with responsive layouts.' },
  { icon: Sparkles, title: 'AI Agents', body: 'Specialized agents help with UI, logic, refactoring, and debugging so you can move from prompt to polish faster.' },
  { icon: Zap, title: 'Fast Iteration', body: 'Go from concept to working prototype in minutes, then keep refining with AI-assisted edits and instant feedback.' },
];

const CAPABILITIES = [
  'Prompt-to-app generation', 'Real-time Flutter preview', 'Editable source code export',
  'AI-powered refactoring', 'Project history & versions', 'Team collaboration',
];

export function ProductsPage() {
  const revealRef = usePageReveal();
  const session = useAuthStore(s => s.session);
  const reduced = useReducedMotion() ?? false;
  const { menuOpen, setMenuOpen, navigation, trigger } = useLandingMenu();
  const workspace = session ? '/dashboard' : '/signup';
  const action = session ? 'Open studio' : 'Try for free';

  useEffect(() => {
    const prev = document.title;
    document.title = 'Products — FlutterForge';
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = prev; };
  }, []);

  useEffect(() => {
    if (reduced) return;
    const lenis = new Lenis({ autoRaf: true, duration: 1.15, smoothWheel: true });
    return () => lenis.destroy();
  }, [reduced]);

  return (
    <div ref={revealRef} className="lv-page" data-reduced-motion={reduced || undefined}>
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
          <nav ref={navigation} id="landing-navigation" onClick={() => setMenuOpen(false)} className="lv-nav" aria-label="Landing navigation" data-open={menuOpen || undefined}>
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
          <button type="button" ref={trigger} aria-controls="landing-navigation" className="lv-menu-toggle" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>
            {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <main id="lv-main">
        <section className="lv-hero" aria-labelledby="products-title" style={{ minHeight: 'auto', paddingBottom: 80 }}>
          <div className="lv-hero-bg" aria-hidden="true" />
          <div className="lv-hero-copy">
            <p style={{ fontSize: 14, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(20,20,20,.55)', marginBottom: 16 }}>Products</p>
            <h1 id="products-title"><span>Everything you need</span><span>to build <em>Flutter apps</em></span></h1>
            <p style={{ maxWidth: 640, margin: '24px auto 0', fontSize: 18, lineHeight: 1.6, color: 'rgba(20,20,20,.72)' }}>
              FlutterForge combines AI generation, live preview, and clean code export in one workspace built for speed.
            </p>
            <div style={{ marginTop: 32, display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link className="lv-solid-btn" to={workspace}>{session ? 'Open studio' : 'Get started'} <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="lv-outline-btn" to="/agents">Explore agents</Link>
            </div>
          </div>
        </section>

        <section className="lv-features" aria-labelledby="products-grid-title">
          <div style={{ maxWidth: 1120, margin: '0 auto' }}>
            <h2 id="products-grid-title" style={{ textAlign: 'center', fontSize: 'clamp(28px,4vw,44px)', fontWeight: 600, letterSpacing: '-0.03em', marginBottom: 48, color: '#fafafa' }}>Built for the way you ship</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
              {PRODUCTS.map(p => (
                <article key={p.title} className="lv-card lv-card-green" style={{ minHeight: 0 }}>
                  <div className="lv-card-copy">
                    <p.icon size={28} aria-hidden="true" style={{ marginBottom: 16, color: 'var(--lv-accent)' }} />
                    <h3>{p.title}</h3>
                    <p>{p.body}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="lv-faq" aria-labelledby="capabilities-title">
          <div className="lv-faq-inner">
            <div className="lv-faq-head">
              <span>Capabilities</span>
              <h2 id="capabilities-title">Everything included</h2>
              <p>The tools you need to go from idea to a real Flutter app.</p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              {CAPABILITIES.map(c => (
                <div key={c} className="lv-faq-item" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px' }}>
                  <Check size={18} aria-hidden="true" style={{ color: 'var(--lv-accent)', flexShrink: 0 }} />
                  <span style={{ fontSize: 15, fontWeight: 500 }}>{c}</span>
                </div>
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
              <div><h3>Company</h3><Link to="/agents">Help</Link><Link to="/legal/terms">Terms</Link><Link to="/legal/privacy">Security</Link></div>
              <div><h3>Social</h3><a href="https://x.com" target="_blank" rel="noreferrer">X (Twitter)</a><a href="https://www.linkedin.com" target="_blank" rel="noreferrer">LinkedIn</a></div>
            </nav>
          </div>
          <p className="lv-copyright">© {new Date().getFullYear()} FlutterForge. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

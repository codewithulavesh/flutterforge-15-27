import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, BookOpen, CheckCircle2, Mail, Menu, MessageSquare, X } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useAuthStore } from '@/stores/auth.store';
import './lime-landing.css';

const FAQ = [
  { q: 'How do I create my first app?', a: 'Sign in, click "New app" on the dashboard, describe your idea, and FlutterForge will generate a Flutter project you can preview and edit.' },
  { q: 'Can I export the code?', a: 'Yes. Projects are real Flutter code. You can edit files in the workspace and use your generated project as a normal Flutter codebase.' },
  { q: 'Why did my connector fail?', a: 'Connectors accept public GitHub repos (owner/repo or URL) and pub.dev package names. Private repos or invalid names will be rejected.' },
  { q: 'Where can I manage billing?', a: 'Go to Dashboard → Usage & credits or Plan & billing to view your plan, credits, and billing options.' },
];

export function SupportPage() {
  const session = useAuthStore(s => s.session);
  const reduced = useReducedMotion() ?? false;
  const [menuOpen, setMenuOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const workspace = session ? '/dashboard' : '/signup';
  const action = session ? 'Open studio' : 'Try for free';

  useEffect(() => {
    const prev = document.title;
    document.title = 'Support — FlutterForge';
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = prev; };
  }, []);
  useEffect(() => {
    if (reduced) return;
    const lenis = new Lenis({ autoRaf: true, duration: 1.15, smoothWheel: true });
    return () => lenis.destroy();
  }, [reduced]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim() || !email.trim() || !message.trim()) { setError('Please fill in all fields.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Please enter a valid email address.'); return; }
    const subject = encodeURIComponent(`FlutterForge support: ${name.trim()}`);
    const body = encodeURIComponent(`Name: ${name.trim()}\nEmail: ${email.trim()}\n\n${message.trim()}`);
    window.location.href = `mailto:support@flutterforge.app?subject=${subject}&body=${body}`;
    setSent(true);
  };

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
        <section className="lv-hero" aria-labelledby="support-title" style={{ minHeight: 'auto', paddingBottom: 80 }}>
          <div className="lv-hero-bg" aria-hidden="true" />
          <div className="lv-hero-copy">
            <p style={{ fontSize: 14, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'rgba(20,20,20,.55)', marginBottom: 16 }}>Support</p>
            <h1 id="support-title"><span>We’re here to</span><span>help you <em>build</em></span></h1>
            <p style={{ maxWidth: 640, margin: '24px auto 0', fontSize: 18, lineHeight: 1.6, color: 'rgba(20,20,20,.72)' }}>
              Find answers, check docs, or send us a message. We’ll help you get unstuck.
            </p>
          </div>
        </section>

        <section className="lv-features" aria-labelledby="support-options-title">
          <div style={{ maxWidth: 1120, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 20 }}>
            <article className="lv-card lv-card-green" style={{ minHeight: 0 }}><div className="lv-card-copy"><BookOpen size={28} style={{ marginBottom: 16, color: 'var(--lv-accent)' }} aria-hidden="true" /><h3>Documentation</h3><p>Guides and product references for building with FlutterForge.</p><Link to="/docs" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 16, fontWeight: 600, color: 'var(--lv-accent)' }}>Read docs <ArrowRight size={14} aria-hidden="true" /></Link></div></article>
            <article className="lv-card lv-card-green" style={{ minHeight: 0 }}><div className="lv-card-copy"><MessageSquare size={28} style={{ marginBottom: 16, color: 'var(--lv-accent)' }} aria-hidden="true" /><h3>Resources</h3><p>Templates, workflows, and tips for getting the most out of the studio.</p><Link to="/resources" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 16, fontWeight: 600, color: 'var(--lv-accent)' }}>Browse resources <ArrowRight size={14} aria-hidden="true" /></Link></div></article>
            <article className="lv-card lv-card-green" style={{ minHeight: 0 }}><div className="lv-card-copy"><Mail size={28} style={{ marginBottom: 16, color: 'var(--lv-accent)' }} aria-hidden="true" /><h3>Email support</h3><p>Send us a message and we’ll get back to you as soon as possible.</p><a href="mailto:support@flutterforge.app" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 16, fontWeight: 600, color: 'var(--lv-accent)' }}>support@flutterforge.app</a></div></article>
          </div>
        </section>

        <section className="lv-faq" aria-labelledby="faq-title">
          <div className="lv-faq-inner">
            <div className="lv-faq-head"><span>FAQ</span><h2 id="faq-title">Common questions</h2><p>Quick answers before you reach out.</p></div>
            <div style={{ display: 'grid', gap: 12 }}>
              {FAQ.map(item => (
                <article key={item.q} className="lv-faq-item" style={{ padding: '20px 24px' }}>
                  <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>{item.q}</h3>
                  <p style={{ margin: 0, lineHeight: 1.6, opacity: 0.85 }}>{item.a}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="lv-features" aria-labelledby="contact-title" style={{ paddingTop: 0 }}>
          <div style={{ maxWidth: 720, margin: '0 auto' }}>
            <h2 id="contact-title" style={{ textAlign: 'center', fontSize: 'clamp(28px,4vw,44px)', fontWeight: 600, letterSpacing: '-0.03em', marginBottom: 16, color: '#fafafa' }}>Contact us</h2>
            <p style={{ textAlign: 'center', color: 'rgba(250,250,250,.72)', marginBottom: 32 }}>Send a message and your email client will open with the details prefilled.</p>
            <form onSubmit={submit} className="lv-card lv-card-green" style={{ minHeight: 0, display: 'grid', gap: 14, padding: 24 }}>
              <label style={{ display: 'grid', gap: 6 }}><span>Name</span><input value={name} onChange={e => setName(e.target.value)} required style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid rgba(250,250,250,.15)', background: 'rgba(255,255,255,.04)', color: '#fafafa' }} /></label>
              <label style={{ display: 'grid', gap: 6 }}><span>Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} required style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid rgba(250,250,250,.15)', background: 'rgba(255,255,255,.04)', color: '#fafafa' }} /></label>
              <label style={{ display: 'grid', gap: 6 }}><span>Message</span><textarea value={message} onChange={e => setMessage(e.target.value)} required rows={5} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid rgba(250,250,250,.15)', background: 'rgba(255,255,255,.04)', color: '#fafafa', resize: 'vertical' }} /></label>
              {error && <p role="alert" style={{ color: '#ff8a8a', margin: 0 }}>{error}</p>}
              {sent && <p role="status" style={{ color: 'var(--lv-accent)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><CheckCircle2 size={16} aria-hidden="true" /> Your email client should open with the message prefilled.</p>}
              <button type="submit" className="lv-solid-btn" style={{ justifyContent: 'center' }}>Send message <ArrowRight size={16} aria-hidden="true" /></button>
            </form>
          </div>
        </section>
      </main>

      <footer className="lv-footer">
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

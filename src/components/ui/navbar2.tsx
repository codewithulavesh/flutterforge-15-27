import { isSupabaseConfigured } from '@/services/supabase';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, ChevronDown, Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuthStore } from '@/stores/auth.store';
import './navbar2.css';

function MenuLink({ to, children, onClick }: { to: string; children: ReactNode; onClick: () => void }) {
  return to.includes('#') ? <a href={to} onClick={onClick}>{children}</a> : <Link to={to} onClick={onClick}>{children}</Link>;
}

type MenuKey = 'Products' | 'Resources';
const menus = {
  Products: { image: '/assets/landing/products-india.webp', caption: 'From an idea to your Flutter app.', columns: [
    { title: 'Build with FlutterForge', links: [{ label: 'Product overview', href: '/products', detail: 'Explore the app-building workspace.' }, { label: 'AI agents', href: '/agents', detail: 'Plan, build, and refine your app.' }] },
    { title: 'Start building', links: [{ label: 'Open the studio', href: '/dashboard', detail: 'Continue your projects.' }, { label: 'Plans & pricing', href: '/#pricing-title', detail: 'Find a plan that fits your workflow.' }] },
  ] },
  Resources: { image: '/assets/landing/resources-india.webp', caption: 'Learn, explore, and keep building.', columns: [
    { title: 'Learn', links: [{ label: 'Resource library', href: '/resources', detail: 'Guides and references for builders.' }, { label: 'Documentation', href: '/docs', detail: 'Get started with FlutterForge.' }] },
    { title: 'Stay connected', links: [{ label: 'Support', href: '/support', detail: 'Get help with your workspace.' }, { label: "What’s new", href: '/whats-new', detail: 'Explore the latest updates.' }] },
  ] },
} as const;
export default function Navbar2() {
  const session = useAuthStore(state => state.session);
  const location = useLocation();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState<MenuKey | null>(null);
  const [mobile, setMobile] = useState(false);
  const root = useRef<HTMLElement>(null);
  const lastTrigger = useRef<HTMLButtonElement | null>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(null); setMobile(false); };
  const anchor = (id: string) => location.pathname === '/' ? '#' + id : '/#' + id;
  useEffect(() => { setOpen(null); setMobile(false); }, [location.pathname, location.hash]);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(null); setMobile(false); } };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const toggle = (name: MenuKey, button: HTMLButtonElement) => { lastTrigger.current = button; setOpen(previous => previous === name ? null : name); };
  const panel = (name: MenuKey) => <div className="ff-mega-grid">
    {menus[name].columns.map(column => <section key={column.title}><h2>{column.title}</h2><ul>{column.links.map(link => <li key={link.label}><MenuLink to={link.href === '/dashboard' && !session && isSupabaseConfigured ? '/signup' : link.href} onClick={close}><span>{link.label}<ArrowUpRight size={16} aria-hidden="true" /></span><small>{link.detail}</small></MenuLink></li>)}</ul></section>)}
    <figure><img src={menus[name].image} alt="" /><figcaption>{menus[name].caption}</figcaption></figure>
  </div>;
  return <header ref={root} className="ff-navbar2" id="lv-top" onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); if (open) { setOpen(null); lastTrigger.current?.focus(); } else if (mobile) { setMobile(false); mobileTrigger.current?.focus(); } }
  }} onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <motion.div layout={!reduced} transition={{ duration: reduced ? 0 : .25 }} className="ff-navbar-card">
      <div className="ff-navbar-row">
        <Link to="/" className="ff-navbar-brand" aria-label="FlutterForge home" onClick={close}><BrandLogo size={60} variant="wordmark" alt="" /></Link>
        <nav className="ff-navbar-desktop" aria-label="Landing navigation">
          {(['Products','Resources'] as const).map(name => <button type="button" key={name} aria-expanded={open === name} aria-controls={`ff-mega-${name}`} onClick={event => toggle(name,event.currentTarget)}>{name}<ChevronDown size={14} aria-hidden="true" /></button>)}
          <Link to="/agents" onClick={close}>Agents</Link><a href={anchor('pricing-title')} onClick={close}>Pricing</a><a href={anchor('lv-questions')} onClick={close}>Questions</a>
        </nav>
        <nav className="ff-navbar-actions" aria-label="Quick navigation"><Link className="ff-navbar-signin" to="/login" onClick={close}>Sign in</Link><Link className="ff-navbar-cta" to={session || !isSupabaseConfigured ? '/dashboard' : '/signup'} onClick={close}>{session || !isSupabaseConfigured ? 'Open studio' : 'Try for free'}<ArrowUpRight size={15} aria-hidden="true" /></Link></nav>
        <button ref={mobileTrigger} className="ff-navbar-toggle" type="button" aria-label={mobile ? 'Close menu' : 'Open menu'} aria-expanded={mobile} aria-controls="ff-navbar-mobile" onClick={() => { setMobile(value => !value); setOpen(null); }}>{mobile ? <X size={22} /> : <Menu size={22} />}</button>
      </div>
      <AnimatePresence initial={false}>{open && <motion.div className="ff-navbar-desktop-panel" id={`ff-mega-${open}`} key={open} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: reduced ? 0 : .2 }}>{panel(open)}<div className="ff-navbar-panel-footer"><span>Built for ideas. Made with Flutter.</span><Link to="/legal/privacy" onClick={close}>Privacy</Link><Link to="/legal/terms" onClick={close}>Terms</Link></div></motion.div>}</AnimatePresence>
      {mobile && <nav id="ff-navbar-mobile" className="ff-navbar-mobile" aria-label="Mobile navigation">
        {(['Products','Resources'] as const).map(name => <div key={name}><button type="button" aria-expanded={open === name} aria-controls={`ff-mobile-${name}`} onClick={event => toggle(name,event.currentTarget)}>{name}<ChevronDown size={16} /></button>{open === name && <div id={`ff-mobile-${name}`}>{panel(name)}</div>}</div>)}
        <Link to="/agents" onClick={close}>Agents</Link><a href={anchor('pricing-title')} onClick={close}>Pricing</a><a href={anchor('lv-questions')} onClick={close}>Questions</a>
        <div className="ff-navbar-mobile-actions"><Link to="/login" onClick={close}>Sign in</Link><Link className="ff-navbar-cta" to={session || !isSupabaseConfigured ? '/dashboard' : '/signup'} onClick={close}>{session || !isSupabaseConfigured ? 'Open studio' : 'Try for free'}</Link></div>
      </nav>}
    </motion.div>
  </header>;
}

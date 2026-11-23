import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  Mail,
  Menu,
  Rocket,
  Star,
  Users,
  X,
} from 'lucide-react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useAuthStore } from '@/stores/auth.store';
import { HERO_PROMPT_KEY } from '@/utils/landing';
import { PromptLauncher3 } from '@/components/landing/PromptLauncher3';
import './lime-landing.css';

const ASSETS = '/landing-v2/';
const BG = `${ASSETS}ff-bg.jpg`;
const DASHBOARD = `${ASSETS}rbp-dashboard.png`;
const EASE = [0.22, 1, 0.36, 1] as const;

const LOGOS = [
  { name: 'Acme Corp', file: 'acmecorp' },
  { name: 'Altshift', file: 'altshift' },
  { name: 'Biosynthesis', file: 'biosynthesis' },
  { name: 'Boltshift', file: 'boltshift' },
  { name: 'Capsule', file: 'capsule' },
  { name: 'Catalog', file: 'catalog' },
  { name: 'Cloudwatch', file: 'cloudwatch' },
  { name: 'Commandr', file: 'commandr' },
] as const;

const STATEMENT = [
  'FlutterForge', 'helps', 'teams', 'turn', 'ideas', 'into', 'real',
  'Flutter', 'apps,', 'blending', 'AI', 'agents,', 'live', 'preview,',
  'and', 'clean', 'code', 'in', 'one', 'workspace', 'that', 'moves',
  'from', 'prompt', 'to', 'production', 'faster.',
] as const;

const SMALL_AVATARS = [
  'photo-1507003211169-0a1dd7228f2d',
  'photo-1494790108377-be9c29b29330',
  'photo-1472099645785-5658abf4ff4e',
  'photo-1438761681033-6461ffad8d80',
] as const;

const REVIEWS = [
  {
    name: 'Jennifer Walsh',
    title: 'Product Lead @ Commandr',
    avatar: 'photo-1600481453173-55f6a844a4ea',
    quote: 'FlutterForge took us from a rough app idea to a working Flutter prototype in hours. The live preview and generated code made iteration incredibly fast.',
  },
  {
    name: 'Michael Torres',
    title: 'Founder @ Interlock',
    avatar: 'photo-1530466015235-1d47696ea847',
    quote: 'We used FlutterForge to scaffold our MVP and ship confidently. Having AI agents, code, and preview in one place removed so much friction.',
  },
  {
    name: 'Amanda Chen',
    title: 'Engineering Manager @ Focalpoint',
    avatar: 'photo-1705408115324-6bd2cbfa4d93',
    quote: 'The workflow feels natural: describe the app, refine it, and get clean Flutter code you can actually build on. Our team ships features much faster now.',
  },
  {
    name: 'David Patterson',
    title: 'CTO @ Acme Corp',
    avatar: 'photo-1564172556663-2bef9580fc44',
    quote: 'FlutterForge gives us a serious head start on every project. It’s the fastest way we’ve found to go from concept to a real, editable Flutter app.',
  },
] as const;

const STEPS = [
  {
    icon: CalendarCheck,
    title: 'Describe your idea',
    body: 'Start with a prompt, a screenshot, or a rough concept. FlutterForge turns it into a clear starting point for your app.',
  },
  {
    icon: Users,
    title: 'Build with AI agents',
    body: 'Work alongside specialized agents that generate screens, wire logic, and refine your Flutter project in real time.',
  },
  {
    icon: Rocket,
    title: 'Preview and ship',
    body: 'See changes instantly, export clean code, and keep iterating until your app is ready to launch.',
  },
] as const;

const PLANS = [
  {
    name: 'Starter',
    price: 24,
    monthly: 40,
    features: ['2 Team Members', 'Core AI app generation', 'Live preview', 'Email Support'],
    popular: false,
  },
  {
    name: 'Premium',
    price: 99,
    monthly: 120,
    features: ['10 Team Members', 'Advanced AI agents', 'Project export & history', 'Priority Support'],
    popular: true,
  },
  {
    name: 'Enterprise',
    price: 125,
    monthly: 150,
    features: ['Unlimited Members', 'Custom integrations', 'Team collaboration controls', 'Dedicated Support'],
    popular: false,
  },
] as const;

const FAQ = [
  {
    question: 'What can I build with FlutterForge?',
    answer: 'You can build Flutter apps from simple MVPs to full product experiences. Describe your idea, and FlutterForge helps generate screens, navigation, and editable Flutter code you can keep evolving.',
  },
  {
    question: 'Do I get real Flutter code?',
    answer: 'Yes. FlutterForge is designed to produce real, editable Flutter code — not just mockups. You can preview changes live, refine them with AI agents, and take the code into your own workflow.',
  },
  {
    question: 'Can I switch plans at any time?',
    answer: 'Absolutely. You can upgrade or downgrade your plan at any time. Upgrades take effect immediately, and downgrades apply at your next billing cycle.',
  },
  {
    question: 'How secure is my project data?',
    answer: 'Security is a priority. Your projects and account data are handled with care, and you stay in control of what you build and export from your workspace.',
  },
  {
    question: 'Do you offer team or enterprise support?',
    answer: 'Yes. All plans include support, and higher tiers are built for teams that need more collaboration, scale, and dedicated help as they grow.',
  },
] as const;

function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? false : { opacity: 0, filter: 'blur(8px)', y: 24 }}
      whileInView={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: reduced ? 0 : 0.65, delay: reduced ? 0 : delay / 1000, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function Statement() {
  const reduced = useReducedMotion();
  return (
    <p className="lv-statement">
      {STATEMENT.map((word, index) => (
        <Fragment key={`${word}-${index}`}>
          <motion.span
            initial={reduced ? false : { opacity: 0.15, filter: 'blur(8px)' }}
            whileInView={{ opacity: 1, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.8 }}
            transition={{ duration: reduced ? 0 : 0.2, delay: reduced ? 0 : index * 0.035 }}
          >
            {word}
          </motion.span>{' '}
        </Fragment>
      ))}
    </p>
  );
}

function LogoMarquee() {
  return (
    <div className="lv-logo-marquee" aria-label="Trusted companies">
      <div className="lv-logo-track">
        {[0, 1].map(copy => (
          <ul key={copy} aria-hidden={copy === 1 || undefined}>
            {LOGOS.map(logo => (
              <li key={`${copy}-${logo.name}`}>
                <img
                  src={`${ASSETS}rbp-logos/${logo.file}.svg`}
                  alt={copy === 0 ? logo.name : ''}
                  width="120"
                  height="32"
                  loading="lazy"
                  decoding="async"
                />
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

function FeaturePhone({ variant }: { variant: 'onboarding' | 'realtime' }) {
  if (variant === 'onboarding') {
    return (
      <div className="lv-phone lv-phone-onboarding" aria-hidden="true">
        <span className="lv-phone-notch" />
        <div className="lv-phone-content">
          <h4>Your Flutter app</h4>
          <h4>is ready!</h4>
          <p>Preview, refine, and ship your app from one workspace.</p>
          <div className="lv-phone-project">
            <svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0,60 Q30,40 60,50 T100,30" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="0.5" />
              <path d="M0,55 Q40,35 70,45 T100,25" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="0.5" />
            </svg>
            <div className="lv-phone-project-top">
              <div><strong>FlutterForge</strong><strong>Project</strong></div>
              <Check size={24} aria-hidden="true" />
            </div>
            <span className="lv-phone-project-foot">APP • 2026 • LIVE</span>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="lv-realtime-visual" aria-hidden="true">
      <div className="lv-rings"><i /><i /><i /></div>
      <div className="lv-phone lv-phone-realtime">
        <span className="lv-phone-notch" />
        <div className="lv-phone-content">
          <div className="lv-phone-search">Search apps...</div>
          <small>Active builds</small>
          <strong>24 running</strong>
          <div className="lv-phone-tags"><span>Preview</span><span>Build</span><span>Ship</span></div>
        </div>
      </div>
      <div className="lv-build-status">
        <span>Build status <i>ⓘ</i></span>
        <div><strong>All passing</strong><em>✓ 100%</em></div>
      </div>
    </div>
  );
}

export function LimeLandingPage() {
  const session = useAuthStore(state => state.session);
  const reduced = useReducedMotion() ?? false;
  const navigate = useNavigate();
  const [idea, setIdea] = useState('');
  const [error, setError] = useState(false);
  const [heroIdea, setHeroIdea] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeReview, setActiveReview] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const ideaRef = useRef<HTMLInputElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: stepsRef, offset: ['start 70%', 'end 40%'] });
  const progressHeight = useTransform(scrollYProgress, [0, 1], ['0%', '100%']);
  const workspace = session ? '/dashboard' : '/signup';
  const action = session ? 'Open studio' : 'Get Started';
  const headerAction = session ? 'Open studio' : 'Try for free';

  useEffect(() => {
    const title = document.title;
    document.title = 'FlutterForge — Make something real';
    const anchor = window.location.hash.slice(1);
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = title; };
  }, []);

  useEffect(() => {
    if (reduced) return;
    const lenis = new Lenis({ autoRaf: true, duration: 1.15, smoothWheel: true, anchors: { offset: -100 } });
    return () => lenis.destroy();
  }, [reduced]);

  function startWithPrompt(prompt: string) {
    try { sessionStorage.setItem(HERO_PROMPT_KEY, prompt); } catch { /* navigation state carries the prompt */ }
    navigate(workspace, { state: { heroPrompt: prompt } });
  }

  function submitIdea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = idea.trim();
    if (!prompt) {
      setError(true);
      ideaRef.current?.focus();
      return;
    }
    startWithPrompt(prompt);
  }

  return (
    <div className="lv-page" data-reduced-motion={reduced || undefined}>
      <a className="lv-skip" href="#lv-main">Skip to main content</a>

      <div className="lv-frame lv-frame--top" aria-hidden="true" />
      <div className="lv-frame lv-frame--bottom" aria-hidden="true" />
      <div className="lv-frame lv-frame--left" aria-hidden="true" />
      <div className="lv-frame lv-frame--right" aria-hidden="true" />
      {['tl', 'tr', 'bl', 'br'].map(position => (
        <svg key={position} className={`lv-corner lv-corner--${position}`} width="50" height="50" viewBox="0 0 50 50" fill="none" aria-hidden="true">
          <path d="M5.50871e-06 0C-0.00788227 37.3001 8.99616 50.0116 50 50H5.50871e-06V0Z" fill="currentColor" />
        </svg>
      ))}

      <header className="lv-header" id="lv-top">
        <div className="lv-header-inner">
          <Link className="lv-brand" to="/" aria-label="FlutterForge home">
            <span className="lv-brand-dot" aria-hidden="true" />
            <span>FlutterForge</span>
          </Link>
          <nav className="lv-nav" aria-label="Landing navigation" data-open={menuOpen || undefined}>
            <Link to="/products">Products</Link>
            <Link to="/resources">Resources</Link>
            <Link className="lv-nav-extra" to="/agents">Agents</Link>
            <a href="#pricing-title">Pricing</a>
            <a className="lv-nav-extra" href="#lv-questions">Questions</a>
          </nav>
          <nav className="lv-quick-nav" aria-label="Quick navigation">
            <Link className="lv-quick-extra" to="/agents">Agents</Link>
            <Link className="lv-signin" to="/login">Sign in</Link>
            <Link className="lv-ref-cta lv-header-cta" to={workspace}>
              <span>{headerAction}</span>
              <span className="lv-ref-cta-icon"><ArrowDownRight size={17} aria-hidden="true" /></span>
            </Link>
          </nav>
          <button
            type="button"
            className="lv-menu-toggle"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(value => !value)}
          >
            {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <main id="lv-main">
        <section id="header-section" className="lv-hero" aria-labelledby="lv-title">
          <div className="lv-hero-bg" aria-hidden="true" />
          <div className="lv-hero-copy">
            <Reveal>
              <h1 id="lv-title">
                <span>Build Flutter Apps</span>
                <span>Ship with <em>Confidence</em></span>
              </h1>
              <PromptLauncher3
                value={heroIdea}
                onChange={setHeroIdea}
                onSubmit={startWithPrompt}
                submitLabel={action}
                showHeading={false}
              />
            </Reveal>
          </div>
          <Reveal className="lv-hero-dashboard" delay={80}>
            <img
              src={DASHBOARD}
              alt="Dashboard preview"
              width="1920"
              height="1080"
              loading="eager"
              decoding="async"
            />
          </Reveal>
          <LogoMarquee />
        </section>

        <section className="lv-statement-section" aria-label="Why teams choose us">
          <Statement />
        </section>

        <section id="features-1" className="lv-features" aria-labelledby="lv-features-title">
          <div className="lv-bento">
            <Reveal className="lv-bento-primary">
              <article className="lv-card lv-card-lime">
                <div className="lv-card-copy">
                  <h2 id="lv-features-title">From Idea to Flutter App</h2>
                  <p>Describe what you want and FlutterForge builds a real, editable starting point in minutes.</p>
                </div>
                <FeaturePhone variant="onboarding" />
              </article>
            </Reveal>
            <Reveal className="lv-bento-secondary" delay={70}>
              <article className="lv-card lv-card-green">
                <div className="lv-card-copy">
                  <h3>Live Preview &amp; Iteration</h3>
                  <p>See changes as you build, test flows instantly, and refine your app with confidence.</p>
                </div>
                <FeaturePhone variant="realtime" />
              </article>
            </Reveal>
            <div className="lv-bento-pair">
              <Reveal delay={120}>
                <article className="lv-card lv-card-green lv-card-trust">
                  <div>
                    <h3>Built for</h3>
                    <h3>Builders &amp; Teams</h3>
                  </div>
                  <div className="lv-avatar-stack" aria-hidden="true">
                    {SMALL_AVATARS.map(file => (
                      <img key={file} src={`${ASSETS}rbp-avatars/${file}.jpg`} alt="" width="48" height="48" loading="lazy" />
                    ))}
                    <span>5+</span>
                  </div>
                  <p className="lv-rating"><Star size={15} fill="currentColor" aria-hidden="true" /> Loved by early builders</p>
                </article>
              </Reveal>
              <Reveal delay={180}>
                <article className="lv-card lv-card-lime lv-card-scale">
                  <div className="lv-card-copy">
                    <h3>Production Ready</h3>
                    <p>Clean Flutter code, scalable structure, and a workflow that grows with your product.</p>
                  </div>
                  <div className="lv-scale-stats">
                    <div><span>🚀</span><strong>Fast Iteration</strong><em>AI</em></div>
                    <div><span>⚡</span><strong>Live Preview</strong><em>Real-time</em></div>
                  </div>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        <section className="lv-testimonials" aria-labelledby="lv-testimonials-title">
          <div className="lv-testimonials-inner">
            <Reveal><h2 id="lv-testimonials-title">Trusted by teams worldwide</h2></Reveal>
            <div className="lv-testimonial-grid">
              <div className="lv-testimonial-avatars" role="tablist" aria-label="Testimonials">
                {REVIEWS.map((review, index) => (
                  <button
                    key={review.name}
                    type="button"
                    role="tab"
                    aria-selected={activeReview === index}
                    className="lv-testimonial-avatar"
                    data-active={activeReview === index || undefined}
                    onClick={() => setActiveReview(index)}
                  >
                    <img
                      src={`${ASSETS}rbp-avatars/${review.avatar}.jpg`}
                      alt={review.name}
                      width="64"
                      height="64"
                      loading="lazy"
                    />
                    <span className="lv-sr-only">{review.name}</span>
                  </button>
                ))}
              </div>
              <Reveal className="lv-quote" delay={60}>
                <blockquote role="tabpanel" aria-live="polite">
                  “{REVIEWS[activeReview].quote}”
                  <cite>{REVIEWS[activeReview].name}, <span>{REVIEWS[activeReview].title}</span></cite>
                </blockquote>
              </Reveal>
            </div>
            <div className="lv-testimonial-logos" aria-label="Featured customers">
              {[
                { name: 'Commandr logo', file: 'commandr' },
                { name: 'Interlock logo', file: 'interlock' },
                { name: 'Focalpoint logo', file: 'focalpoint' },
                { name: 'Acme Corp logo', file: 'acmecorp' },
              ].map((logo, index) => (
                <img
                  key={logo.file}
                  src={`${ASSETS}rbp-logos/${logo.file}.svg`}
                  alt={logo.name}
                  width="120"
                  height="40"
                  loading="lazy"
                  data-active={index === 0 || undefined}
                />
              ))}
            </div>
          </div>
        </section>

        <section id="features-2" className="lv-how" aria-labelledby="lv-how-title">
          <div className="lv-how-grid">
            <div className="lv-how-intro">
              <h2 id="lv-how-title">How it works</h2>
              <p>Go from prompt to a working Flutter app with a workflow built for speed, clarity, and <strong>real code</strong>.</p>
              <Link className="lv-solid-btn lv-accent-btn" to="/agents">Explore agents</Link>
            </div>
            <div className="lv-steps-wrap">
              <div className="lv-step-line" aria-hidden="true"><motion.i style={{ height: reduced ? '100%' : progressHeight }} /></div>
              <ol className="lv-steps" ref={stepsRef}>
                {STEPS.map((step, index) => (
                  <li key={step.title} className={index === STEPS.length - 1 ? 'is-last' : undefined}>
                    <span className="lv-step-icon"><step.icon size={20} aria-hidden="true" /></span>
                    <div>
                      <h3>{step.title}</h3>
                      <p>{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section id="pricing-title" className="lv-pricing" aria-labelledby="lv-pricing-title">
          <div id="pricing" className="lv-anchor" aria-hidden="true" />
          <Reveal className="lv-pricing-head">
            <span>Pricing</span>
            <h2 id="lv-pricing-title">Simple, transparent pricing</h2>
            <p>Choose the plan that works best for your team. All plans include a 14-day free trial.</p>
          </Reveal>
          <div className="lv-pricing-grid">
            {PLANS.map((plan, index) => (
              <Reveal key={plan.name} delay={index * 80}>
                <article className={`lv-price-card${plan.popular ? ' is-popular' : ''}`} aria-label={`${plan.name} plan`}>
                  {plan.popular && <span className="lv-popular">Most Popular</span>}
                  <h3>{plan.name}</h3>
                  <div className="lv-price-value"><strong>${plan.price}</strong><span>/month</span></div>
                  <p>Billed annually, or ${plan.monthly}/mo billed monthly</p>
                  <Link className={`lv-price-cta${plan.popular ? ' is-light' : ''}`} to={workspace}>Get Started</Link>
                  <div className="lv-includes">
                    <p>Includes:</p>
                    <ul>
                      {plan.features.map(feature => (
                        <li key={feature}><Check size={16} aria-hidden="true" /><span>{feature}</span></li>
                      ))}
                    </ul>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="lv-questions" className="lv-faq" aria-labelledby="lv-questions-title">
          <div className="lv-faq-inner">
            <Reveal className="lv-faq-head">
              <span>Frequently Asked Questions</span>
              <h2 id="lv-questions-title">Everything you need to know</h2>
              <p>Can’t find the answer you’re looking for? Reach out!</p>
              <div className="lv-faq-actions">
                <Link className="lv-solid-btn" to={workspace}>Get Started</Link>
                <Link className="lv-outline-btn" to="/agents">Contact Support</Link>
              </div>
            </Reveal>
            <div className="lv-faq-list">
              {FAQ.map((item, index) => {
                const open = openFaq === index;
                return (
                  <div key={item.question} className={`lv-faq-item${open ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`lv-faq-panel-${index}`}
                      onClick={() => setOpenFaq(open ? null : index)}
                    >
                      <span>{item.question}</span>
                      <ChevronDown size={20} aria-hidden="true" />
                    </button>
                    {open && (
                      <div id={`lv-faq-panel-${index}`} className="lv-faq-panel"><p>{item.answer}</p></div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="lv-footer">
        <div className="lv-footer-cta">
          <div className="lv-footer-cta-bg" aria-hidden="true" />
          <div className="lv-footer-cta-inner">
            <h2>Start building something truly amazing today</h2>
            <form onSubmit={submitIdea} aria-label="Start with an idea" noValidate>
              <label className="lv-sr-only" htmlFor="lv-idea">Your app idea</label>
              <span className="lv-input-icon" aria-hidden="true"><Mail size={20} /></span>
              <input
                ref={ideaRef}
                id="lv-idea"
                value={idea}
                maxLength={2000}
                placeholder="Describe your app idea"
                aria-invalid={error}
                aria-describedby={error ? 'lv-idea-error' : 'lv-idea-hint'}
                onChange={event => { setIdea(event.target.value); setError(false); }}
              />
              <button type="submit" aria-label="Make it real">Make it real <ArrowRight size={16} aria-hidden="true" /></button>
            </form>
            {error
              ? <p id="lv-idea-error" className="lv-form-message error" role="alert">Describe the app you want to build.</p>
              : <p id="lv-idea-hint" className="lv-form-message lv-sr-only">We’ll bring your idea into the studio after you sign in.</p>}
          </div>
        </div>
        <div className="lv-footer-base">
          <div className="lv-footer-top">
            <Link className="lv-brand lv-footer-brand" to="/" aria-label="FlutterForge home">
              <span className="lv-brand-dot" aria-hidden="true" />
              <span>FlutterForge</span>
            </Link>
            <nav className="lv-footer-nav" aria-label="Footer navigation">
              <div>
                <h3>Menu</h3>
                <Link to="/products">Products</Link>
                <Link to="/resources">Resources</Link>
                <Link to="/agents">Agents</Link>
              </div>
              <div>
                <h3>Company</h3>
                <Link to="/agents">Help</Link>
                <Link to="/legal/terms">Terms</Link>
                <Link to="/legal/privacy">Security</Link>
              </div>
              <div>
                <h3>Social</h3>
                <a href="https://x.com" target="_blank" rel="noreferrer">X (Twitter)</a>
                <a href="https://www.linkedin.com" target="_blank" rel="noreferrer">LinkedIn</a>
              </div>
            </nav>
          </div>
          <p className="lv-copyright">© {new Date().getFullYear()} FlutterForge. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

import { isSupabaseConfigured } from '@/services/supabase';
import { HowItWorks } from '@/components/landing/HowItWorks';
import { IndiaFlourish } from '@/components/IndiaFlourish';
import Navbar2 from '@/components/ui/navbar2';
import { BrandLogo } from '@/components/BrandLogo';
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Mail,
  Code2,
  Download,
  Users,
} from 'lucide-react';
import { motion, useReducedMotion, useScroll, useTransform, useSpring, useMotionValueEvent, type MotionValue } from 'motion/react';
import { useAuthStore } from '@/stores/auth.store';
import { HERO_PROMPT_KEY } from '@/utils/landing';
import { PromptLauncher3 } from '@/components/landing/PromptLauncher3';
import './lime-landing.css';

const ASSETS = '/landing-v2/';
const STUDIO_IMAGE = '/assets/landing/studio-current.webp';
const EASE = [0.22, 1, 0.36, 1] as const;

const LOGOS = [
  'Acme Corp',
  'Build Fast',
  'Ship Real',
  'AI Native',
  'Live Preview',
  'Clean Code',
  'Flutter First',
  'Production Ready',
] as const;

const STATEMENT = [
  'FlutterForge', 'helps', 'teams', 'turn', 'ideas', 'into', 'real',
  'Flutter', 'apps,', 'blending', 'AI', 'agents,', 'live', 'preview,',
  'and', 'clean', 'code', 'in', 'one', 'workspace', 'that', 'moves',
  'from', 'prompt', 'to', 'production', 'faster.',
] as const;

const REVIEWS = [
  {
    name: 'Jennifer Walsh',
    title: 'Product Lead @ Acme Corp',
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

function Reveal({ children, className = '', delay = 0, slow = false }: { children: ReactNode; className?: string; delay?: number; slow?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? false : { opacity: 0, y: slow ? 22 : 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: reduced ? 0 : slow ? 0.95 : 0.38, delay: reduced ? 0 : delay / 1000, ease: EASE }}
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
            initial={reduced ? false : { opacity: 0.15 }}
            whileInView={{ opacity: 1 }}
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
    <div className="lv-logo-marquee" aria-label="Trusted by builders">
      <div className="lv-logo-track">
        {[0, 1].map(copy => (
          <ul key={copy} aria-hidden={copy === 1 || undefined}>
            {LOGOS.map(label => (
              <li key={`${copy}-${label}`} className="lv-logo-word">
                <span>{label}</span>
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
          <h4>Your next app.</h4>
          <h4>A clear starting point.</h4>
          <p>Review your project, try the preview, and refine the details.</p>
          <div className="lv-phone-project">
            <svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0,60 Q30,40 60,50 T100,30" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="0.5" />
              <path d="M0,55 Q40,35 70,45 T100,25" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="0.5" />
            </svg>
            <div className="lv-phone-project-top">
              <div><strong>Campus planner</strong><strong>Flutter project</strong></div>
              <Check size={24} aria-hidden="true" />
            </div>
            <span className="lv-phone-project-foot">ILLUSTRATIVE PROJECT</span>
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
          <div className="lv-phone-search">Campus planner</div>
          <small>Workspace preview</small>
          <strong>Your next revision</strong>
          <div className="lv-phone-tags"><span>Preview</span><span>Build</span><span>Export</span></div>
        </div>
      </div>
      <div className="lv-build-status">
        <span>Illustrated workflow</span>
        <div><strong>Review each change</strong><em>Iterate</em></div>
      </div>
    </div>
  );
}

function WaveLetter({ letter, index, progress }: {
  letter: string;
  index: number;
  progress: MotionValue<number>;
}) {
  const baseline = useTransform(progress, value =>
    108 + 28 * Math.sin(Math.PI * value) * Math.sin(2.5 * Math.PI * value - index * .48)
  );
  const glyph = useRef<SVGTSpanElement>(null);
  useMotionValueEvent(baseline, 'change', position => {
    glyph.current?.setAttribute('y', String(position));
  });
  return <tspan ref={glyph} y={baseline.get()}>{letter}</tspan>;
}

function FooterWordmark() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end end'] });
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 25, mass: 0.8 });
  const name = 'FlutterForge';
  return (
    <div ref={ref} className="home-endmark" aria-hidden="true">
      <svg viewBox="0 0 500 165" preserveAspectRatio="none" focusable="false">
        <text x="0" y="108" textLength="500" lengthAdjust="spacingAndGlyphs">
          {reduced ? name : Array.from(name, (letter, index) =>
            <WaveLetter key={index} letter={letter} index={index} progress={progress} />
          )}
        </text>
      </svg>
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
  const ideaRef = useRef<HTMLInputElement>(null);
  const workspace = session || !isSupabaseConfigured ? '/dashboard' : '/signup';
  const action = session ? 'Open studio' : 'Get Started';

  useEffect(() => {
    const title = document.title;
    document.title = 'FlutterForge — Make something real';
    const anchor = window.location.hash.slice(1);
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { document.title = title; };
  }, []);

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
    <div className="lv-page forge-home" data-reduced-motion={reduced || undefined}>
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

      <Navbar2 />

      <main id="lv-main">
        <section id="header-section" className="lv-hero" aria-labelledby="lv-title">
          <div className="lv-hero-bg" aria-hidden="true" />
          <div className="lv-hero-copy">
            <Reveal slow>
              <div className="india-hero-intro">
                <IndiaFlourish />
                <p>A new chapter for India’s builders</p>
              </div>
              <h1 id="lv-title">
                <span>Describe your app.</span>
                <span>Build it in <em>Flutter.</em></span>
              </h1>
              <PromptLauncher3
                label="App prompt"
                value={heroIdea}
                onChange={setHeroIdea}
                onSubmit={startWithPrompt}
                submitLabel={action}
                showHeading={false}
              />
            </Reveal>
          </div>
          <Reveal slow className="lv-hero-dashboard" delay={80}>
            <img
              src={STUDIO_IMAGE}
              srcSet={`/assets/landing/studio-current-800.webp 800w, ${STUDIO_IMAGE} 1280w`}
              sizes="(max-width: 1040px) 100vw, 1000px"
              alt="FlutterForge Studio with project chat and the app preview workspace"
              width="1280"
              height="720"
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
                  <h2 id="lv-features-title">Turn your idea into a Flutter app</h2>
                  <p>Describe your screens and workflows. Generate a Flutter project you can inspect, refine, and make your own.</p>
                </div>
                <FeaturePhone variant="onboarding" />
              </article>
            </Reveal>
            <Reveal className="lv-bento-secondary" delay={70}>
              <article className="lv-card lv-card-green">
                <div className="lv-card-copy">
                  <h3>Preview. Review. Refine.</h3>
                  <p>Run a local preview, review changes, and test the flows that matter before exporting your app.</p>
                </div>
                <FeaturePhone variant="realtime" />
              </article>
            </Reveal>
            <div className="lv-bento-pair">
              <Reveal delay={120}>
                <article className="lv-card lv-card-green lv-card-trust">
                  <Users className="lv-team-icon" size={28} aria-hidden="true" />
                  <h3>Built around your workflow</h3>
                  <p>Move from a first prototype to a project you can review, improve, and hand over.</p>
                  <ul className="lv-workflow-labels" aria-label="Ways to work"><li>Prototype</li><li>Review</li><li>Handover</li></ul>
                </article>
              </Reveal>
              <Reveal delay={180}>
                <article className="lv-card lv-card-lime lv-card-scale">
                  <div className="lv-card-copy">
                    <h3>Your code. Your next step.</h3>
                    <p>Export ordinary Flutter source. Continue in your own editor, run your checks, and prepare your app for release.</p>
                  </div>
                  <div className="lv-scale-stats">
                    <div><Code2 size={18} aria-hidden="true" /><strong>Editable source</strong><em>Dart</em></div>
                    <div><Download size={18} aria-hidden="true" /><strong>Project export</strong><em>Flutter</em></div>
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
                      alt=""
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
              {['Acme Corp', 'Build Fast', 'Ship Real', 'Flutter First'].map((label, index) => (
                <span key={label} className="lv-testimonial-word" data-active={index === 0 || undefined}>
                  {label}
                </span>
              ))}
            </div>
          </div>
        </section>

        <HowItWorks />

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
                <Link className="lv-outline-btn" to="/support">Contact Support</Link>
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
              <BrandLogo size={60} variant="wordmark" alt="" />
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
                <Link to="/support">Help</Link>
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
        <FooterWordmark />
      </footer>
    </div>
  );
}

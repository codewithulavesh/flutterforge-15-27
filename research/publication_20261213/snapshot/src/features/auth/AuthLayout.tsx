import { IndiaFlourish } from '@/components/IndiaFlourish';
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Code2, Eye, Sparkles, Zap } from 'lucide-react';
import './auth-landing.css';
import { PixelLandscape } from './PixelLandscape';
import { BrandLogo } from '@/components/BrandLogo';
import './auth-scene.css';

export interface AuthLayoutProps {
  children: ReactNode;
  badge?: string;
  posterTitle?: ReactNode;
  posterSubtitle?: string;
  activeTab?: 'login' | 'signup' | 'forgot-password';
}

export function AuthLayout({
  children,
  badge = 'AI Flutter Studio',
  posterTitle,
  posterSubtitle,
  activeTab = 'login',
}: AuthLayoutProps) {
  const isSignup = activeTab === 'signup';

  const defaultTitle = isSignup ? (
    <>Build your next<br />Flutter app faster.</>
  ) : (
    <>Welcome back to<br />your workspace.</>
  );

  const defaultSubtitle = isSignup
    ? 'Describe your app idea, let AI agents build it, and ship real Flutter code with live preview.'
    : 'Sign in to continue building with AI agents, live preview, and editable Flutter code.';

  const features = [
    { icon: Sparkles, title: 'AI App Builder', desc: 'Turn prompts into real Flutter screens and flows.' },
    { icon: Eye, title: 'Live Preview', desc: 'See changes instantly as your app takes shape.' },
    { icon: Code2, title: 'Real Flutter Code', desc: 'Export clean, editable code you own.' },
    { icon: Zap, title: 'Fast Iteration', desc: 'Refine with AI agents and ship with confidence.' },
  ];

  return (
    <div className="ff-auth-page ff-auth-scene">
      <div className="ff-auth-shell">
        <aside className="ff-auth-left">
          <PixelLandscape />
          <Link to="/" className="ff-auth-brand" aria-label="FlutterForge home">
            <span className="ff-auth-brand-dot" aria-hidden="true" />
            <span className="ff-auth-brand-name">FlutterForge</span>
          </Link>

          <div className="ff-auth-left-main">
            <IndiaFlourish /><p className="ff-auth-eyebrow">{badge}</p>
            <h2 className="ff-auth-headline">{posterTitle || defaultTitle}</h2>
            <p className="ff-auth-sub">{posterSubtitle || defaultSubtitle}</p>

            <ul className="ff-auth-features" aria-label="Platform highlights">
              {features.map(f => (
                <li key={f.title}>
                  <span className="ff-auth-feature-icon"><f.icon size={18} aria-hidden="true" /></span>
                  <div><strong>{f.title}</strong><span>{f.desc}</span></div>
                </li>
              ))}
            </ul>
          </div>

          <p className="ff-auth-left-footer">© {new Date().getFullYear()} FlutterForge</p>
        </aside>

        <main className="ff-auth-right">
          <div key={activeTab} className="ff-auth-form-wrap">
            <Link to="/" className="auth-form-brand" aria-label="Back to home"><BrandLogo size={72} variant="wordmark" alt="" /></Link>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

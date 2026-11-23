import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Lock, Mail, Sparkles, User } from 'lucide-react';
import { useAuthStore } from '@/stores/auth.store';
import { HERO_PROMPT_KEY } from '@/utils/landing';
import { AuthLayout } from './AuthLayout';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC5" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
  );
}
function GithubIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"/></svg>
  );
}

export function SignupForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const { signUp, signInWithOAuth, loading, error, clearError, session } = useAuthStore();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const navPrompt = (location.state as { heroPrompt?: string } | null)?.heroPrompt;
  const [heroPrompt, setHeroPrompt] = useState<string | null>(() => {
    if (navPrompt?.trim()) return navPrompt.trim();
    try { return sessionStorage.getItem(HERO_PROMPT_KEY)?.trim() || null; }
    catch { return null; }
  });

  useEffect(() => {
    if (navPrompt?.trim()) setHeroPrompt(navPrompt.trim());
  }, [navPrompt]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSuccessMessage(null);
    clearError();
    if (!fullName || !email || !password) {
      setFormError('Please fill in all fields.');
      return;
    }
    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }
    const { error } = await signUp(email, password, fullName);
    if (!error) {
      if (session) navigate('/dashboard');
      else setSuccessMessage('Account created. Check your email to confirm your account, then sign in.');
    }
  }

  return (
    <AuthLayout
      activeTab="signup"
      badge="Get started"
      posterTitle={<>The next app<br />is one brief away.</>}
      posterSubtitle="Brief an app in plain language. FlutterForge writes real Dart files, runs a live web preview, repairs compile errors, and leaves the code on your machine."
    >
      <div className="ff-auth-card">
        <h1 className="ff-auth-form-title">Create Account</h1>
        <p className="ff-auth-form-sub">Start building production Flutter apps with AI agents.</p>

        {heroPrompt && (
          <div className="ff-auth-alert ff-auth-alert-success" style={{ marginBottom: 20 }}>
            <Sparkles size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
            <div>
              <strong style={{ display: 'block', fontSize: 12, marginBottom: 2 }}>Your App Brief</strong>
              <span>&ldquo;{heroPrompt}&rdquo;</span>
            </div>
          </div>
        )}

        {(error || formError) && (
          <div role="alert" className="ff-auth-alert ff-auth-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
            <span>{formError || error}</span>
          </div>
        )}
        {successMessage && (
          <div role="status" className="ff-auth-alert ff-auth-alert-success">
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
            <span>{successMessage}</span>
          </div>
        )}

        <div className="ff-auth-social">
          <button type="button" className="ff-auth-social-btn" onClick={() => void signInWithOAuth('google')}>
            <GoogleIcon /> Continue with Google
          </button>
          <button type="button" className="ff-auth-social-btn" onClick={() => void signInWithOAuth('github')}>
            <GithubIcon /> Continue with GitHub
          </button>
        </div>

        <div className="ff-auth-divider">OR</div>

        <form onSubmit={handleSubmit}>
          <div className="ff-auth-input-group">
            <label htmlFor="signup-name">Full name</label>
            <div className="ff-auth-input-wrap">
              <span className="ff-auth-input-icon"><User size={17} aria-hidden /></span>
              <input id="signup-name" type="text" name="fullName" placeholder="Jane Doe" value={fullName} onChange={e => setFullName(e.target.value)} autoComplete="name" className="ff-auth-input" />
            </div>
          </div>

          <div className="ff-auth-input-group">
            <label htmlFor="signup-email">Email address</label>
            <div className="ff-auth-input-wrap">
              <span className="ff-auth-input-icon"><Mail size={17} aria-hidden /></span>
              <input id="signup-email" type="email" name="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" className="ff-auth-input" />
            </div>
          </div>

          <div className="ff-auth-input-group">
            <label htmlFor="signup-password">Password</label>
            <div className="ff-auth-input-wrap">
              <span className="ff-auth-input-icon"><Lock size={17} aria-hidden /></span>
              <input id="signup-password" type="password" name="password" placeholder="At least 6 characters" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" className="ff-auth-input" />
            </div>
          </div>

          <button type="submit" disabled={loading} className="ff-auth-btn-primary">
            {loading ? 'Creating account…' : <>Create Account <ArrowRight size={16} aria-hidden /></>}
          </button>
        </form>

        <p className="ff-auth-switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </AuthLayout>
  );
}

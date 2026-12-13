import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@/stores/auth.store';
import { AuthLayout } from './AuthLayout';

export function VerifyEmailForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const { verifyEmailOtp, resendEmailOtp, loading, error, clearError, session } = useAuthStore();
  const initialEmail = ((location.state as { email?: string } | null)?.email || new URLSearchParams(location.search).get('email') || '').trim();
  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [formError, setFormError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => { if (session) navigate('/dashboard', { replace: true }); }, [session, navigate]);

  const code = digits.join('');
  const setDigit = (idx: number, value: string) => {
    const v = value.replace(/\D/g, '').slice(-1);
    const next = [...digits];
    next[idx] = v;
    setDigits(next);
    setResent(false);
    if (v && idx < 5) inputs.current[idx + 1]?.focus();
  };
  const onKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) inputs.current[idx - 1]?.focus();
    if (e.key === 'ArrowLeft' && idx > 0) inputs.current[idx - 1]?.focus();
    if (e.key === 'ArrowRight' && idx < 5) inputs.current[idx + 1]?.focus();
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!text) return;
    e.preventDefault();
    const next = Array(6).fill('');
    for (let i = 0; i < text.length; i++) next[i] = text[i];
    setDigits(next);
    inputs.current[Math.min(text.length, 5)]?.focus();
  };

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null); clearError(); setResent(false);
    if (!email.trim()) { setFormError('Enter your email address.'); return; }
    if (code.length !== 6) { setFormError('Enter the 6-digit code from your email.'); return; }
    const { error } = await verifyEmailOtp(email, code);
    if (!error) navigate('/dashboard', { replace: true });
  }

  async function handleResend() {
    setFormError(null); clearError(); setResent(false);
    if (!email.trim()) { setFormError('Enter your email address first.'); return; }
    const { error } = await resendEmailOtp(email);
    if (!error) setResent(true);
  }

  return (
    <AuthLayout
      activeTab="signup"
      badge="Email verification"
      posterTitle={<>Confirm your<br />email address.</>}
      posterSubtitle="Enter the 6-digit code we sent to your email to activate your FlutterForge account."
    >
      <div className="ff-auth-card">
        <div className="ff-auth-verify-icon"><ShieldCheck size={28} aria-hidden /></div>
        <h1 className="ff-auth-form-title">Verify your email</h1>
        <p className="ff-auth-form-sub">
          We sent a 6-digit verification code to{email ? <> <strong>{email}</strong></> : ' your email'}. Enter it below to continue.
        </p>

        {(error || formError) && (
          <div role="alert" className="ff-auth-alert ff-auth-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
            <span>{formError || error}</span>
          </div>
        )}
        {resent && (
          <div role="status" className="ff-auth-alert ff-auth-alert-success">
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
            <span>A new verification code was sent.</span>
          </div>
        )}

        <form onSubmit={handleVerify}>
          {!initialEmail && (
            <div className="ff-auth-input-group">
              <label htmlFor="verify-email">Email address</label>
              <div className="ff-auth-input-wrap">
                <span className="ff-auth-input-icon"><Mail size={17} aria-hidden /></span>
                <input id="verify-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" className="ff-auth-input" />
              </div>
            </div>
          )}

          <div className="ff-auth-input-group">
            <label>Verification code</label>
            <div className="ff-auth-otp" onPaste={onPaste}>
              {digits.map((d, i) => (
                <input
                  key={i}
                  ref={el => { inputs.current[i] = el; }}
                  inputMode="numeric"
                  autoComplete={i === 0 ? 'one-time-code' : 'off'}
                  aria-label={`Digit ${i + 1}`}
                  className="ff-auth-otp-input"
                  maxLength={1}
                  value={d}
                  onChange={e => setDigit(i, e.target.value)}
                  onKeyDown={e => onKeyDown(i, e)}
                />
              ))}
            </div>
          </div>

          <button type="submit" disabled={loading} className="ff-auth-btn-primary">
            {loading ? 'Verifying…' : <>Verify email <ArrowRight size={16} aria-hidden /></>}
          </button>
        </form>

        <p className="ff-auth-switch" style={{ marginTop: 16 }}>
          Didn&apos;t get a code?{' '}
          <button type="button" className="ff-auth-link-btn" onClick={() => void handleResend()} disabled={loading}>Resend code</button>
        </p>
        <p className="ff-auth-switch">
          Wrong email? <Link to="/signup">Create account</Link> or <Link to="/login">Sign in</Link>
        </p>
      </div>
    </AuthLayout>
  );
}

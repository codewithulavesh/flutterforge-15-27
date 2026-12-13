import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Mail } from 'lucide-react';
import { useAuthStore } from '@/stores/auth.store';
import { AuthLayout } from './AuthLayout';

export function ForgotPasswordForm() {
  const navigate = useNavigate();
  const { resetPassword, loading, error, clearError } = useAuthStore();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    clearError();
    if (!email) {
      setFormError('Please enter your email address.');
      return;
    }
    const { error } = await resetPassword(email);
    if (!error) setSent(true);
  }

  return (
    <AuthLayout
      activeTab="forgot-password"
      badge="Account recovery"
      posterTitle={<>Recover your<br />studio access.</>}
      posterSubtitle="Enter your registered email address to receive secure password recovery instructions."
    >
      <div className="ff-auth-card">
        <h1 className="ff-auth-form-title">Reset Password</h1>
        <p className="ff-auth-form-sub">Enter your email and we&apos;ll send you a password recovery link.</p>

        {(error || formError) && (
          <div role="alert" className="ff-auth-alert ff-auth-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
            <span>{formError || error}</span>
          </div>
        )}

        {sent ? (
          <div>
            <div role="status" className="ff-auth-alert ff-auth-alert-success">
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden />
              <span>Check your email for a reset link.</span>
            </div>
            <button type="button" className="ff-auth-btn-primary" onClick={() => navigate('/login')}>
              <span>Return to Sign In</span> <ArrowRight size={16} aria-hidden />
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="ff-auth-input-group">
              <label htmlFor="reset-email">Email address</label>
              <div className="ff-auth-input-wrap">
                <span className="ff-auth-input-icon"><Mail size={17} aria-hidden /></span>
                <input id="reset-email" type="email" name="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" className="ff-auth-input" />
              </div>
            </div>
            <button type="submit" disabled={loading} className="ff-auth-btn-primary">
              {loading ? 'Sending link…' : <>Send Reset Link <ArrowRight size={16} aria-hidden /></>}
            </button>
          </form>
        )}

        <p className="ff-auth-switch">
          Remembered it? <Link to="/login">Back to sign in</Link>
        </p>
      </div>
    </AuthLayout>
  );
}

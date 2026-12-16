import { AlertCircle, Lock, Mail, User, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  formatAuthError,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase';

interface AuthModalProps {
  onClose: () => void;
}

export function AuthModal({ onClose }: AuthModalProps) {
  const [mode, setMode] = useState<'signup' | 'signin'>('signup');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Please enter your email address and password.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Please choose a password with at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail(displayName, email, password);
      } else {
        await signInWithEmail(email, password);
      }
      onClose();
    } catch (err: unknown) {
      const msg = formatAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
      onClose();
    } catch (err: unknown) {
      const msg = formatAuthError(err);
      if (msg) setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#182230]/55 flex items-center justify-center px-4 pt-[calc(1rem+var(--safe-top))] pb-[calc(1rem+var(--safe-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-white border border-[#182230]/15 rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 md:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#1D4ED8]">Atomize Account</p>
            <h2 id="auth-modal-title" className="text-xl font-bold text-[#182230]">
              {mode === 'signup' ? 'Create your study account' : 'Sign in to continue'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#182230]/65 hover:bg-[#182230]/5 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 bg-[#182230]/6 rounded-xl w-full"
          role="tablist"
          aria-label="Account mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg cursor-pointer ${
              mode === 'signup'
                ? 'bg-[#182230] text-white'
                : 'text-[#182230]/70 hover:text-[#182230]'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className={`flex-1 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg cursor-pointer ${
              mode === 'signin'
                ? 'bg-[#182230] text-white'
                : 'text-[#182230]/70 hover:text-[#182230]'
            }`}
          >
            Sign In
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#182230]/5 border border-[#182230]/20 text-xs text-[#182230] leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-xs font-semibold text-[#182230]">
                Full Name
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 text-[#182230]/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Anthony"
                  className="w-full min-h-[44px] pl-10 pr-4 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl text-sm text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs font-semibold text-[#182230]">
              Email Address
            </label>
            <div className="relative">
              <Mail
                className="w-4 h-4 text-[#182230]/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[44px] pl-10 pr-4 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl text-sm text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-xs font-semibold text-[#182230]">
              Password
            </label>
            <div className="relative">
              <Lock
                className="w-4 h-4 text-[#182230]/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full min-h-[44px] pl-10 pr-4 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl text-sm text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] px-5 py-3 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'signup'
                ? 'Create Account'
                : 'Sign In'}
          </button>
        </form>

        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-3 text-xs text-[#182230]/45">
            <span className="flex-1 h-px bg-[#182230]/10" />
            <span>or</span>
            <span className="flex-1 h-px bg-[#182230]/10" />
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleGoogleSignIn()}
            className="w-full min-h-[44px] px-4 py-2.5 bg-[#F7F8FA] border border-[#182230]/15 text-[#182230] text-sm font-semibold rounded-xl hover:border-[#1D4ED8] transition-colors cursor-pointer"
          >
            Continue with Google
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { LogIn, Mail, Lock, UserPlus, User, ArrowRight, WifiOff } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthGateProps {
  onContinueGuest: () => void;
  onAuthenticated: () => void;
  onClose?: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  onContinueGuest,
  onAuthenticated,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    if (!supabase) {
      setError('Supabase is not configured in this build. Use Guest Demo Mode or add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
      return;
    }
    if (!email.trim() || password.length < 6) {
      setError('Enter a valid email and a password of at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        onAuthenticated();
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() || 'FPO Dispatcher' },
          },
        });
        if (err) throw err;
        if (data.session) {
          onAuthenticated();
        } else {
          setMessage('Account created! Please check your email inbox to confirm, then sign in.');
          setMode('login');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[3000] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border-2 border-primary/30 bg-surface-lowest p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg width="40" height="28" viewBox="0 0 34 24" fill="none" aria-hidden="true">
              <rect x="2" y="4" width="20" height="14" rx="3" fill="#12499C" />
              <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
              <path d="M22 8H28L32 13V18H22V8Z" fill="#14663A" />
              <rect x="24" y="10" width="5" height="4" rx="1" fill="#E5EFF7" />
              <circle cx="8" cy="19" r="3" fill="#10202B" />
              <circle cx="26" cy="19" r="3" fill="#10202B" />
            </svg>
            <div>
              <h2 className="font-headline text-xl font-bold leading-none text-ink">FreshRoute Account</h2>
              <p className="mt-0.5 text-xs text-ink-muted">Supabase Auth · Indore FPO Control Tower</p>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="rounded-lg px-2 py-1 text-xs font-bold text-ink-muted hover:bg-surface-low hover:text-ink"
            >
              Close
            </button>
          )}
        </div>

        {!isSupabaseConfigured && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-warning bg-warning-container px-3 py-2 text-xs text-on-warning-container">
            <WifiOff className="h-4 w-4 shrink-0" />
            Supabase env vars not set in this build — add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, or continue as guest.
          </div>
        )}

        {/* Mode Toggle */}
        <div className="mt-5 grid grid-cols-2 rounded-xl border border-outline-soft bg-surface-low p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setMessage(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-extrabold transition ${
              mode === 'login' ? 'bg-primary text-on-primary' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setMessage(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-extrabold transition ${
              mode === 'signup' ? 'bg-primary text-on-primary' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label className="mb-1 block text-xs font-bold text-ink">Full Name</label>
              <div className="relative">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-outline" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ramesh Patidar"
                  className="w-full rounded-lg border border-outline-soft bg-surface-low py-2 pl-9 pr-3 text-sm text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-outline" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="dispatcher@fpo-indore.in"
                className="w-full rounded-lg border border-outline-soft bg-surface-low py-2 pl-9 pr-3 text-sm text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-ink">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-outline" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-lg border border-outline-soft bg-surface-low py-2 pl-9 pr-3 text-sm text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-danger bg-danger-container px-3 py-2 text-xs text-on-danger-container">
              {error}
            </div>
          )}
          {message && (
            <div className="rounded-lg border border-safe/40 bg-safe-container px-3 py-2 text-xs text-on-safe-container">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !isSupabaseConfigured}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-safe py-2.5 text-sm font-extrabold text-on-safe transition hover:opacity-95 disabled:opacity-50"
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign In to Control Tower' : 'Create Account'}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-outline">
          <div className="h-px flex-1 bg-outline-soft" />
          <span>or</span>
          <div className="h-px flex-1 bg-outline-soft" />
        </div>

        <button
          type="button"
          onClick={onContinueGuest}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-outline-soft bg-surface-low py-2.5 text-sm font-bold text-ink transition hover:bg-surface-mid"
        >
          Continue to Demo as Guest
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

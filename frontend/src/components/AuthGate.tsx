import React, { useState } from 'react';
import { ArrowRight, Lock, LogIn, Mail, Play, ShieldCheck, User, UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface AuthGateProps {
  onContinueDemo: () => void;
  onAuthenticated: (email: string) => void;
}

const LOCAL_USERS_KEY = 'freshroute_local_users';

function getLocalUsers(): Record<string, { password: string; fullName: string }> {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export const AuthGate: React.FC<AuthGateProps> = ({
  onContinueDemo,
  onAuthenticated,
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

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || password.length < 6) {
      setError('Enter a valid email and a password of at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      if (supabase) {
        if (mode === 'login') {
          const { data, error: err } = await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
          });
          if (err) throw err;
          onAuthenticated(data.user?.email || normalizedEmail);
        } else {
          const { data, error: err } = await supabase.auth.signUp({
            email: normalizedEmail,
            password,
            options: {
              emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
              data: { full_name: fullName.trim() || 'FPO Dispatcher' },
            },
          });
          if (err) throw err;
          if (data.session) {
            onAuthenticated(data.user?.email || normalizedEmail);
          } else {
            setMessage('Account created! Please check your email inbox to confirm, then sign in.');
            setMode('login');
          }
        }
      } else {
        const users = getLocalUsers();
        if (mode === 'login') {
          const existing = users[normalizedEmail];
          if (!existing || existing.password !== password) {
            throw new Error('Invalid email or password.');
          }
          onAuthenticated(normalizedEmail);
        } else {
          if (users[normalizedEmail]) {
            throw new Error('An account with this email already exists. Please sign in.');
          }
          users[normalizedEmail] = {
            password,
            fullName: fullName.trim() || 'FPO Dispatcher',
          };
          localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
          onAuthenticated(normalizedEmail);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen items-center justify-center p-4 font-body text-ink"
      style={{
        backgroundImage:
          "linear-gradient(rgba(244, 248, 252, 0.52), rgba(244, 248, 252, 0.65)), url('/bg-freshroute.jpg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }}
    >
      <div className="w-full max-w-md rounded-3xl border border-white/70 bg-surface-lowest p-7 shadow-2xl">
        {/* Brand Header */}
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 ring-1 ring-primary/20">
            <svg width="36" height="24" viewBox="0 0 34 24" fill="none" aria-hidden="true">
              <rect x="2" y="4" width="20" height="14" rx="3" fill="#12499C" />
              <rect x="4" y="6" width="16" height="4" rx="1" fill="#F2A900" />
              <path d="M22 8H28L32 13V18H22V8Z" fill="#14663A" />
              <rect x="24" y="10" width="5" height="4" rx="1" fill="#E5EFF7" />
              <circle cx="8" cy="19" r="3" fill="#10202B" />
              <circle cx="26" cy="19" r="3" fill="#10202B" />
            </svg>
          </div>
          <div>
            <h1 className="font-headline text-2xl font-bold leading-none text-ink">
              FreshRoute Indore
            </h1>
            <p className="mt-1 text-xs font-medium text-ink-muted">
              Cold-Chain &amp; Perishable Dispatch Control Tower
            </p>
          </div>
        </div>

        {/* Mode Toggle */}
        <div className="mt-6 grid grid-cols-2 rounded-xl border border-outline-soft bg-surface-low p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setMessage(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-extrabold transition ${
              mode === 'login' ? 'bg-primary text-on-primary shadow-sm' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setMessage(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-extrabold transition ${
              mode === 'signup' ? 'bg-primary text-on-primary shadow-sm' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Sign Up
          </button>
        </div>

        {/* Auth Form */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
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
                  className="w-full rounded-xl border border-outline-soft bg-surface-low py-2 pl-9 pr-3 text-sm text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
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
                className="w-full rounded-xl border border-outline-soft bg-surface-low py-2 pl-9 pr-3 text-sm text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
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
                className="w-full rounded-xl border border-outline-soft bg-surface-low py-2 pl-9 pr-3 text-sm text-ink placeholder-outline focus:border-primary focus:bg-surface-lowest focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-danger bg-danger-container px-3 py-2 text-xs font-medium text-on-danger-container">
              {error}
            </div>
          )}
          {message && (
            <div className="rounded-xl border border-safe/40 bg-safe-container px-3 py-2 text-xs font-medium text-on-safe-container">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-extrabold text-on-primary shadow-sm transition hover:opacity-95 disabled:opacity-50"
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Login to Control Tower' : 'Create Account'}
          </button>
        </form>

        {/* Divider */}
        <div className="my-4 flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-outline">
          <div className="h-px flex-1 bg-outline-soft" />
          <span>or</span>
          <div className="h-px flex-1 bg-outline-soft" />
        </div>

        {/* Demo Mode Button */}
        <button
          type="button"
          onClick={onContinueDemo}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-safe py-2.5 text-sm font-extrabold text-on-safe shadow-sm transition hover:opacity-95"
        >
          <Play className="h-4 w-4 fill-current" />
          Demo — Enter Live Control Tower
          <ArrowRight className="h-4 w-4" />
        </button>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] font-medium text-ink-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-safe" />
          <span>{supabase ? 'Secured with Supabase Auth' : 'Instant local & demo access'}</span>
        </div>
      </div>
    </div>
  );
};

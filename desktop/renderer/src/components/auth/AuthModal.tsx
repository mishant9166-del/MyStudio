import React, { useEffect, useRef, useState } from 'react';
import { X, RefreshCw, Eye, EyeOff, Check } from 'lucide-react';
import { startBrowserOAuth, type OAuthProvider } from '../../services/oauthService';
import { useLanguage } from '../../context/LanguageContext';
import { API_BASE_URL } from '../../config/api';

interface Props {
  onClose: () => void;
  initialMode?: 'login' | 'signup';
  notice?: string;
  onSuccess?: (user: { name: string; email?: string; phone?: string; user_id?: string; token?: string }) => void;
}

const AperturePlayLogo = () => (
  <svg className="w-[68px] h-[68px] text-white drop-shadow-[0_6px_18px_rgba(15,23,42,0.35)]" viewBox="0 0 64 64" fill="none">
    {/* Outer Rounded Play Prism */}
    <path
      d="M17.5 9.2C13.6 6.9 8.8 9.7 8.8 14.3V49.7C8.8 54.3 13.6 57.1 17.5 54.8L51.4 37.1C55.7 34.9 55.7 29.1 51.4 26.9L17.5 9.2Z"
      fill="rgba(255, 255, 255, 0.08)"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    {/* Crisp Camera Aperture Ring */}
    <circle cx="27.5" cy="32" r="11.5" stroke="currentColor" strokeWidth="2.3" />
    {/* Clean 6-Blade Iris */}
    <path d="M27.5 20.5L32.8 29.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M37.5 26.3L29.6 34.3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M37.5 37.7L26.2 37.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M27.5 43.5L22.2 34.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M17.5 37.7L25.4 29.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <path d="M17.5 26.3L28.8 26.3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <circle cx="27.5" cy="32" r="3.6" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

const BRAND_HIGHLIGHTS = [
  'Multi-Device Sync',
  'HD Recording & Streaming',
  'Pro Studio License',
];

export const AuthModal: React.FC<Props> = ({ onClose, initialMode = 'signup', notice, onSuccess }) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [oauthWaiting, setOauthWaiting] = useState(false);
  const [generalError, setGeneralError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const oauthCancelRef = useRef<(() => void) | null>(null);

  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [pendingPwReset, setPendingPwReset] = useState<{
    user: { name: string; email?: string; phone?: string; user_id?: string; token?: string };
    currentPassword: string;
  } | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  useEffect(() => {
    return () => {
      oauthCancelRef.current?.();
      oauthCancelRef.current = null;
    };
  }, []);

  const switchMode = (nextMode: 'login' | 'signup') => {
    if (nextMode === mode) return;
    handleCancelOAuth();
    setMode(nextMode);
    setEmailError('');
    setGeneralError('');
  };

  const handleOAuth = (provider: OAuthProvider) => {
    oauthCancelRef.current?.();
    setGeneralError('');
    setOauthWaiting(true);

    oauthCancelRef.current = startBrowserOAuth(provider, {
      onSuccess: (user) => {
        oauthCancelRef.current = null;
        setOauthWaiting(false);
        onSuccess?.(user);
      },
      onError: (message) => {
        oauthCancelRef.current = null;
        setOauthWaiting(false);
        setGeneralError(message || 'Authentication failed');
      }
    });
  };

  const handleCancelOAuth = () => {
    oauthCancelRef.current?.();
    oauthCancelRef.current = null;
    setOauthWaiting(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || oauthWaiting) return;

    if (mode === 'signup' && !firstName.trim()) {
      setGeneralError('Please enter your first name, email, and password');
      return;
    }

    if (!email.trim() || !password) {
      setGeneralError('Please enter your email and password');
      return;
    }

    try {
      setLoading(true);
      setGeneralError('');

      if (mode === 'signup') {
        const name = firstName || lastName ? `${firstName} ${lastName}`.trim() : 'New User';
        const res = await fetch(`${API_BASE_URL}/v1/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, name })
        });
        const data = await res.json();
        if (!res.ok || data.error) {
          setGeneralError(data.error || 'Registration failed');
        } else {
          onSuccess?.({ name, email: data.email || email.trim().toLowerCase(), phone: data.phone, user_id: data.user_id, token: data.token });
        }
      } else {
        const res = await fetch(`${API_BASE_URL}/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email_or_phone: email, password })
        });
        const data = await res.json();
        if (!res.ok || data.error) {
          setGeneralError(data.error || 'Login failed');
        } else if (data.must_change_password) {
          setPendingPwReset({
            user: {
              name: data.name,
              email: data.email || undefined,
              phone: data.phone,
              user_id: data.user_id,
              token: data.token,
            },
            currentPassword: password,
          });
        } else {
          onSuccess?.({ name: data.name, email: data.email || email, phone: data.phone, user_id: data.user_id, token: data.token });
        }
      }
    } catch {
      setGeneralError('Network error. Is the admin server running on port 3001?');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-[3px] z-[9999] flex items-center justify-center p-4 animate-backdrop-in">
      <div className="bg-white w-[660px] max-w-[95vw] min-h-[450px] rounded-2xl shadow-[0_24px_60px_rgba(2,6,23,0.45)] flex overflow-hidden relative animate-modal-in">
        {/* Left Brand Panel (Distinct Dynamic Animations for Log In vs Sign Up) */}
        <div
          className="w-[280px] shrink-0 px-8 py-9 flex flex-col justify-between text-white relative overflow-hidden select-none bg-[#0F172A] transition-colors duration-700"
        >
          {/* Mode-reactive deep gradient base */}
          <div
            className="absolute inset-0 pointer-events-none transition-opacity duration-700"
            style={{
              background: 'linear-gradient(155deg, #1E3A8A 0%, #172554 48%, #1E1B4B 100%)',
              opacity: mode === 'login' ? 1 : 0
            }}
          />
          <div
            className="absolute inset-0 pointer-events-none transition-opacity duration-700"
            style={{
              background: 'linear-gradient(155deg, #4C1D95 0%, #312E81 50%, #0F172A 100%)',
              opacity: mode === 'signup' ? 1 : 0
            }}
          />

          {/* Floating Aurora Orbs (tailored per mode) */}
          {mode === 'login' ? (
            <>
              <div
                className="absolute -top-12 -right-10 w-56 h-56 rounded-full blur-3xl pointer-events-none animate-auth-orb-b"
                style={{ background: 'radial-gradient(circle, rgba(56, 189, 248, 0.5) 0%, rgba(37, 99, 235, 0) 72%)' }}
              />
              <div
                className="absolute -bottom-14 -left-10 w-60 h-60 rounded-full blur-3xl pointer-events-none animate-auth-orb-a"
                style={{ background: 'radial-gradient(circle, rgba(99, 102, 241, 0.48) 0%, rgba(59, 130, 246, 0) 72%)' }}
              />
            </>
          ) : (
            <>
              <div
                className="absolute -top-12 -right-10 w-56 h-56 rounded-full blur-3xl pointer-events-none animate-auth-orb-b"
                style={{ background: 'radial-gradient(circle, rgba(236, 72, 153, 0.48) 0%, rgba(139, 92, 246, 0) 72%)' }}
              />
              <div
                className="absolute -bottom-14 -left-10 w-60 h-60 rounded-full blur-3xl pointer-events-none animate-auth-orb-a"
                style={{ background: 'radial-gradient(circle, rgba(34, 211, 238, 0.42) 0%, rgba(59, 130, 246, 0) 72%)' }}
              />
            </>
          )}

          {/* Subtle masked architectural studio grid */}
          <div
            className="absolute inset-0 pointer-events-none opacity-30"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
              WebkitMaskImage: 'radial-gradient(ellipse at 50% 42%, black 20%, transparent 80%)',
              maskImage: 'radial-gradient(ellipse at 50% 42%, black 20%, transparent 80%)'
            }}
          />

          <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center pb-2">
            {/* Centered expanding pulse rings directly behind the MyStudio icon */}
            <div className="relative inline-flex items-center justify-center">
              <span
                className={`absolute left-1/2 top-1/2 w-24 h-24 rounded-full border pointer-events-none animate-auth-ripple-1 ${
                  mode === 'login' ? 'border-sky-300/35' : 'border-fuchsia-300/35'
                }`}
              />
              <span
                className={`absolute left-1/2 top-1/2 w-24 h-24 rounded-full border pointer-events-none animate-auth-ripple-2 ${
                  mode === 'login' ? 'border-blue-200/30' : 'border-sky-300/30'
                }`}
              />
              <div className="relative z-10">
                <AperturePlayLogo />
              </div>
            </div>
            <div
              className="mt-3.5 text-[28px] font-bold tracking-[-0.03em] leading-tight"
              style={{ fontFamily: "'Space Grotesk', 'Avenir Next', 'Segoe UI', sans-serif" }}
            >
              <span className="text-white">My</span>
              <span className={mode === 'login' ? 'text-sky-200 transition-colors duration-500' : 'text-fuchsia-200 transition-colors duration-500'}>
                Studio
              </span>
            </div>
            <div
              className="mt-1.5 text-[11.5px] text-blue-100/80 font-medium tracking-[0.03em]"
              style={{ fontFamily: "'Plus Jakarta Sans', 'Avenir Next', 'Segoe UI', sans-serif" }}
            >
              {mode === 'login' ? t('Live Studio & Streaming Suite') : t('Create Your Broadcast Workspace')}
            </div>
          </div>

          <div
            className="relative z-10 space-y-2 pt-4 -ml-2 -mb-3"
            style={{ fontFamily: "'Plus Jakarta Sans', 'Avenir Next', 'Segoe UI', sans-serif" }}
          >
            {BRAND_HIGHLIGHTS.map((label) => (
              <div key={label} className="flex items-center space-x-2">
                <span className="w-3.5 h-3.5 rounded-full bg-white text-[#1E40AF] flex items-center justify-center shrink-0">
                  <Check className="w-2 h-2" strokeWidth={3.2} />
                </span>
                <span className="text-[11px] font-medium text-white/90">{t(label)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="flex-1 bg-white px-8 py-7 flex flex-col justify-center relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            title={t('Close')}
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>

          {/* Underline Mode Tabs */}
          {notice && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">
              {notice}
            </div>
          )}
          <div className="flex border-b border-slate-200 mb-5 pr-4">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`flex-1 pb-2.5 text-[13px] font-semibold transition-colors relative cursor-pointer ${
                mode === 'login' ? 'text-[#1D4ED8]' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {t('Log In')}
              {mode === 'login' && (
                <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#2563EB] rounded-full" />
              )}
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`flex-1 pb-2.5 text-[13px] font-semibold transition-colors relative cursor-pointer ${
                mode === 'signup' ? 'text-[#1D4ED8]' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {t('Sign Up')}
              {mode === 'signup' && (
                <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#2563EB] rounded-full" />
              )}
            </button>
          </div>

          <div key={mode} className="animate-panel-in">
          {pendingPwReset ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (newPassword.length < 8) {
                  setGeneralError('New password must be at least 8 characters');
                  return;
                }
                if (newPassword !== confirmNewPassword) {
                  setGeneralError('Passwords do not match');
                  return;
                }
                setLoading(true);
                setGeneralError('');
                try {
                  const res = await fetch(`${API_BASE_URL}/v1/auth/password`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${pendingPwReset.user.token}`,
                    },
                    body: JSON.stringify({
                      current_password: pendingPwReset.currentPassword,
                      new_password: newPassword,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok || data.error) {
                    setGeneralError(data.error || 'Failed to update password');
                    return;
                  }
                  onSuccess?.({
                    ...pendingPwReset.user,
                    token: data.token || pendingPwReset.user.token,
                  });
                } catch {
                  setGeneralError('Network error while updating password');
                } finally {
                  setLoading(false);
                }
              }}
              className="space-y-3"
            >
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11.5px] text-blue-800">
                Please set a new password before continuing.
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-slate-600 mb-1">New Password</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-slate-600 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB]"
                />
              </div>
              {generalError && <div className="text-red-500 text-[11px]">{generalError}</div>}
              <button
                type="submit"
                disabled={loading}
                className="w-full h-9 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12.5px] font-semibold cursor-pointer"
              >
                {loading ? 'Updating...' : 'Save New Password'}
              </button>
            </form>
          ) : (
          <>
          {mode === 'login' && (
            <div className="mb-4">
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={loading || oauthWaiting}
                  onClick={() => handleOAuth('google')}
                  title="Continue with Google"
                  className="h-9 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 disabled:opacity-60 rounded-lg flex items-center justify-center transition-colors shadow-2xs cursor-pointer"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path d="M23.49 12.275c0-.79-.07-1.54-.19-2.275H12v4.51h6.476a5.556 5.556 0 01-2.413 3.64v3.013h3.9c2.285-2.106 3.601-5.207 3.601-8.628z" fill="#4285F4" />
                    <path d="M12 24c3.24 0 5.95-1.076 7.925-2.915l-3.9-3.012c-1.08.723-2.454 1.15-4.025 1.15-3.09 0-5.712-2.087-6.643-4.896H1.31v3.111C3.284 21.365 7.29 24 12 24z" fill="#34A853" />
                    <path d="M5.357 14.327a7.2 7.2 0 01-.378-2.327c0-.81.14-1.59.378-2.327V6.562H1.31A11.968 11.968 0 000 12c0 1.93.456 3.754 1.25 5.378l4.107-3.051z" fill="#FBBC05" />
                    <path d="M12 4.776c1.76 0 3.34.606 4.584 1.79l3.44-3.44C17.946 1.19 15.236 0 12 0 7.29 0 3.284 2.635 1.31 6.562l4.047 3.11C6.288 6.863 8.91 4.776 12 4.776z" fill="#EA4335" />
                  </svg>
                </button>

                <button
                  type="button"
                  disabled={loading || oauthWaiting}
                  onClick={() => handleOAuth('facebook')}
                  title="Continue with Facebook"
                  className="h-9 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 disabled:opacity-60 rounded-lg flex items-center justify-center transition-colors shadow-2xs cursor-pointer"
                >
                  <svg className="w-4 h-4 text-[#1877F2] fill-current" viewBox="0 0 24 24">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                  </svg>
                </button>

                <button
                  type="button"
                  disabled={loading || oauthWaiting}
                  onClick={() => handleOAuth('twitter')}
                  title="Continue with Twitter / X"
                  className="h-9 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 disabled:opacity-60 rounded-lg flex items-center justify-center transition-colors shadow-2xs cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5 text-slate-900 fill-current" viewBox="0 0 24 24">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                </button>
              </div>

              {oauthWaiting && (
                <div className="mt-3 flex items-center justify-between text-[11.5px] text-blue-700 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                  <span>{t('Complete sign-in in your browser...')}</span>
                  <button type="button" onClick={handleCancelOAuth} className="font-semibold hover:underline ml-2 cursor-pointer">
                    {t('Cancel')}
                  </button>
                </div>
              )}

              <div className="relative flex items-center mt-4 mb-1">
                <div className="flex-1 border-t border-slate-200" />
                <span className="px-3 text-[11px] text-slate-400">{t('or sign in with email')}</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11.5px] font-medium text-slate-600 mb-1">
                    {t('First name')} <span className="text-rose-500" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="text"
                    aria-required="true"
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      if (generalError) setGeneralError('');
                    }}
                    placeholder={t('First name')}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10 placeholder-slate-400 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-slate-600 mb-1">{t('Last name')}</label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder={t('Last name')}
                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10 placeholder-slate-400 transition-all"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11.5px] font-medium text-slate-600 mb-1">
                {mode === 'login' ? t('User ID or Email') : t('E-mail')} <span className="text-rose-500" aria-hidden="true">*</span>
              </label>
              <input
                type={mode === 'login' ? 'text' : 'email'}
                aria-required="true"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError('');
                  if (generalError) setGeneralError('');
                }}
                placeholder={mode === 'login' ? 'CUST-... or name@example.com' : 'name@example.com'}
                className={`w-full bg-white border rounded-lg px-3 py-2 text-[12.5px] text-slate-800 outline-none placeholder-slate-400 transition-all ${
                  emailError
                    ? 'border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-500/10'
                    : 'border-slate-200 focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10'
                }`}
              />
              {emailError && <div className="text-red-500 text-[10.5px] mt-1">{emailError}</div>}
            </div>

            <div>
              <label className="block text-[11.5px] font-medium text-slate-600 mb-1">
                {t('Password')} <span className="text-rose-500" aria-hidden="true">*</span>
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  aria-required="true"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (generalError) setGeneralError('');
                  }}
                  placeholder={t('Enter your password')}
                  className="w-full bg-white border border-slate-200 rounded-lg pl-3 pr-9 py-2 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10 placeholder-slate-400 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title={showPassword ? t('Hide password') : t('Show password')}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {mode === 'login' && (
                <div className="flex justify-end mt-1.5">
                  <button type="button" className="text-[#2563EB] hover:text-[#1D4ED8] text-[11px] font-medium cursor-pointer">
                    {t('Forgot password?')}
                  </button>
                </div>
              )}
            </div>

            {generalError && (
              <div className="text-center text-red-600 text-[11.5px] font-medium bg-red-50 p-2.5 rounded-lg border border-red-100">
                {t(generalError)}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || oauthWaiting}
              className={`w-full text-white rounded-lg py-2.5 text-[13px] font-semibold transition-colors shadow-xs flex items-center justify-center space-x-2 cursor-pointer ${
                loading ? 'bg-slate-400 cursor-not-allowed' : 'bg-[#2563EB] hover:bg-[#1D4ED8]'
              }`}
            >
              {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{loading ? t('Please wait...') : mode === 'login' ? t('Sign In') : t('Create Account')}</span>
            </button>
          </form>

          {mode === 'signup' && (
            <p className="text-[10.5px] text-slate-400 text-center mt-3 leading-relaxed">
              {t('By signing up, you agree to the')}{' '}
              <button type="button" className="text-[#2563EB] hover:underline">
                {t('Terms of Service')}
              </button>{' '}
              {t('and')}{' '}
              <button type="button" className="text-[#2563EB] hover:underline">
                {t('Privacy Policy')}
              </button>
              .
            </p>
          )}
          </>
          )}
          </div>
        </div>
      </div>
    </div>
  );
};

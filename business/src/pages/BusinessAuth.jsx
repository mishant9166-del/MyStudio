import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import './BusinessAuth.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

const SCENES = [
  { id: 'camera', label: 'Camera' },
  { id: 'slides', label: 'Slides' },
  { id: 'interview', label: 'Interview' },
];

function SceneArtwork({ id }) {
  if (id === 'camera') {
    return (
      <svg
        viewBox="0 0 640 400"
        preserveAspectRatio="xMidYMid slice"
        className="bsi-stage-svg"
        aria-hidden="true"
      >
        <rect width="640" height="400" fill="#233B6B" />
        <rect x="44" y="96" width="128" height="16" rx="8" fill="#4B669B" opacity="0.7" />
        <rect x="44" y="132" width="88" height="14" rx="7" fill="#4B669B" opacity="0.55" />
        <rect x="456" y="72" width="132" height="118" rx="8" fill="#324D82" opacity="0.85" />
        <path d="M180 400 C180 280 460 280 460 400 Z" fill="#3B82F6" />
        <circle cx="320" cy="186" r="68" fill="#E8C39E" />
        <path d="M252 178 A68 68 0 0 1 388 178 Q320 154 252 178 Z" fill="#1E1B18" />
        <path
          d="M245 185 C245 104 395 104 395 185"
          fill="none"
          stroke="#111827"
          strokeWidth="18"
          strokeLinecap="round"
        />
        <rect x="231" y="168" width="22" height="52" rx="11" fill="#EF4444" />
        <rect x="387" y="168" width="22" height="52" rx="11" fill="#EF4444" />
      </svg>
    );
  }

  if (id === 'slides') {
    return (
      <svg
        viewBox="0 0 640 400"
        preserveAspectRatio="xMidYMid slice"
        className="bsi-stage-svg"
        aria-hidden="true"
      >
        <rect width="640" height="400" fill="#182542" />
        <rect x="52" y="54" width="446" height="292" rx="12" fill="#FFFFFF" />
        <rect x="92" y="232" width="44" height="74" rx="4" fill="#3B82F6" />
        <rect x="158" y="192" width="44" height="114" rx="4" fill="#6366F1" />
        <rect x="224" y="156" width="44" height="150" rx="4" fill="#3B82F6" />
        <rect x="290" y="128" width="44" height="178" rx="4" fill="#10B981" />
        <polyline
          points="98,176 176,128 242,148 338,88"
          fill="none"
          stroke="#EF4444"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="444" y="218" width="152" height="142" rx="10" fill="#2A5B52" />
        <path d="M466 360 C466 312 574 312 574 360 Z" fill="#52A388" />
        <circle cx="520" cy="272" r="28" fill="#E8C39E" />
        <path d="M492 268 A28 28 0 0 1 548 268 Q520 258 492 268 Z" fill="#1E1B18" />
        <rect x="486" y="264" width="9" height="22" rx="4" fill="#EF4444" />
        <rect x="545" y="264" width="9" height="22" rx="4" fill="#EF4444" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 640 400"
      preserveAspectRatio="xMidYMid slice"
      className="bsi-stage-svg"
      aria-hidden="true"
    >
      <rect x="0" y="0" width="319" height="400" fill="#37295E" />
      <rect x="321" y="0" width="319" height="400" fill="#28544C" />
      <rect x="318" y="0" width="4" height="400" fill="#0B132B" />

      {/* Left presenter */}
      <path d="M36 400 C36 278 284 278 284 400 Z" fill="#8B74E8" />
      <circle cx="160" cy="186" r="64" fill="#E8C39E" />
      <path d="M96 178 A64 64 0 0 1 224 178 Q160 156 96 178 Z" fill="#1E1B18" />
      <path
        d="M90 184 C90 114 230 114 230 184"
        fill="none"
        stroke="#111827"
        strokeWidth="15"
        strokeLinecap="round"
      />
      <rect x="76" y="168" width="21" height="48" rx="10" fill="#FB7185" />
      <rect x="223" y="168" width="21" height="48" rx="10" fill="#FB7185" />

      {/* Right guest */}
      <path d="M356 400 C356 278 604 278 604 400 Z" fill="#58A68C" />
      <circle cx="480" cy="186" r="64" fill="#B5805B" />
      <path d="M416 178 A64 64 0 0 1 544 178 Q480 156 416 178 Z" fill="#231915" />
    </svg>
  );
}

export default function BusinessAuth({ onSuccess }) {
  const [sceneIndex, setSceneIndex] = useState(2); // Starts on Interview matching reference screenshot, cycles every 12s
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(false);
  const [forgotInfo, setForgotInfo] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;

    const timer = window.setInterval(() => {
      setSceneIndex((prev) => (prev + 1) % SCENES.length);
    }, 12000);

    return () => window.clearInterval(timer);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setForgotInfo('');
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/business/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password, keepSignedIn }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.account) {
        const msg = data.error || 'Invalid email or password.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }

      localStorage.removeItem('mystudio_business_token');
      sessionStorage.removeItem('mystudio_business_token');

      toast.success(
        data.account?.role === 'owner'
          ? `Welcome, ${data.account.company_name}`
          : `Signed in as Employee (${data.account?.name})`
      );
      onSuccess(data.account);
    } catch {
      const msg = 'Cannot reach MyStudio backend server.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const activeScene = SCENES[sceneIndex];

  return (
    <div className="bsi-root">
      {/* Left Navy Studio Panel */}
      <section className="bsi-left" aria-label="MyStudio Business preview">
        <div className="bsi-glow bsi-glow--blue" aria-hidden="true" />
        <div className="bsi-glow bsi-glow--violet" aria-hidden="true" />

        <div className="bsi-left-inner">
          <div className="bsi-brand">
            <span className="bsi-brand-dot" aria-hidden="true" />
            <span className="bsi-brand-name">MyStudio</span>
            <span className="bsi-brand-sub">Business</span>
          </div>

          <h1 className="bsi-headline">Your studio, your team, one place.</h1>

          <div className="bsi-stage">
            <div className="bsi-onair-pill">
              <span className="bsi-onair-dot" aria-hidden="true" />
              <span>On air</span>
            </div>

            <SceneArtwork id={activeScene.id} />

            <div className="bsi-live-tag">MyStudio live</div>
          </div>

          <div className="bsi-thumbs" role="tablist" aria-label="Preview scenes">
            {SCENES.map((scene, idx) => (
              <button
                key={scene.id}
                type="button"
                role="tab"
                aria-selected={sceneIndex === idx}
                className={`bsi-thumb-btn ${sceneIndex === idx ? 'active' : ''}`}
                onClick={() => setSceneIndex(idx)}
              >
                <div className="bsi-thumb-frame">
                  <SceneArtwork id={scene.id} />
                </div>
                <span className="bsi-thumb-label">{scene.label}</span>
              </button>
            ))}
          </div>

          <div className="bsi-left-features">
            <span>Assign licenses</span>
            <span>See active devices</span>
            <span>Set team permissions</span>
          </div>
        </div>
      </section>

      {/* Right White Sign-In Form */}
      <section className="bsi-right">
        <form onSubmit={handleSubmit} className="bsi-form-box" autoComplete="on">
          <h2 className="bsi-form-title">Welcome back</h2>
          <p className="bsi-form-sub">Sign in with your work account.</p>

          {errorMsg && (
            <div role="alert" className="bsi-alert bsi-alert--error">
              {errorMsg}
            </div>
          )}

          {forgotInfo && (
            <div role="status" className="bsi-alert bsi-alert--info">
              {forgotInfo}
            </div>
          )}

          <div className="bsi-field">
            <label htmlFor="bsi-email" className="bsi-label">
              Work email
            </label>
            <input
              id="bsi-email"
              name="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="bsi-input"
            />
          </div>

          <div className="bsi-field">
            <label htmlFor="bsi-password" className="bsi-label">
              Password
            </label>
            <div className="bsi-pass-row">
              <input
                id="bsi-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder=""
                className="bsi-input"
              />
              <button
                type="button"
                className="bsi-show-btn"
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div className="bsi-options-row">
            <label className="bsi-remember">
              <input
                type="checkbox"
                className="bsi-checkbox"
                checked={keepSignedIn}
                onChange={(e) => setKeepSignedIn(e.target.checked)}
              />
              <span>Keep me signed in</span>
            </label>

            <button
              type="button"
              className="bsi-forgot-btn"
              onClick={() =>
                setForgotInfo(
                  'Password resets are handled by your MyStudio admin or company owner.'
                )
              }
            >
              Forgot password?
            </button>
          </div>

          <button type="submit" disabled={loading} className="bsi-submit-btn">
            {loading ? 'Signing in...' : 'Sign in'}
          </button>

          <p className="bsi-form-note">
            Need an account or a new password? Ask your MyStudio admin or company owner.
          </p>
        </form>
      </section>
    </div>
  );
}

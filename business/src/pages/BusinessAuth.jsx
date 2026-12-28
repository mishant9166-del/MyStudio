import React, { useState } from 'react';
import { Building2, Mail, Lock, ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import LoginBackground from '../components/LoginBackground';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function BusinessAuth({ onSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [isOnAir, setIsOnAir] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/business/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        const msg = data.error || 'Invalid email or password.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }
      setIsOnAir(true);
      localStorage.setItem('mystudio_business_token', data.token);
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

  return (
    <div className="login-page">
      <LoginBackground isPasswordFocused={isPasswordFocused} isOnAir={isOnAir} />

      <div className="login-frame">
        <header className="login-topbar">
          <h1 className="brand">
            <span className="mark" aria-hidden="true">
              <i />
            </span>
            <span className="name">
              My<b>Studio</b>
            </span>
          </h1>
        </header>

        <div className="login-shell">
          <section className="login-hero">
            <h2 className="login-headline">Your studio, your team, one place.</h2>
            <p className="login-subtitle">
              Manage your organization&apos;s studio licenses, active devices, and team permissions
              in one calm workspace.
            </p>
          </section>

          <form onSubmit={handleSubmit} className="login-card" autoComplete="off">
            <div className="login-card-header">
              <div className="login-card-icon">
                <Building2 size={20} />
              </div>
              <div>
                <h2>Sign In</h2>
                <p>Business Owner &amp; Employee Access</p>
              </div>
            </div>

            {errorMsg && (
              <div role="alert" className="login-error">
                {errorMsg}
              </div>
            )}

            <div className="login-field">
              <label htmlFor="biz-email">Work Email</label>
              <div className="login-input-wrap">
                <Mail size={16} className="login-input-icon" />
                <input
                  id="biz-email"
                  name="work_email"
                  type="email"
                  required
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="login-input"
                />
              </div>
            </div>

            <div className="login-field" style={{ marginBottom: '22px' }}>
              <label htmlFor="biz-password">Password</label>
              <div className="login-input-wrap">
                <Lock size={16} className="login-input-icon" />
                <input
                  id="biz-password"
                  name="work_password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onFocus={() => setIsPasswordFocused(true)}
                  onBlur={() => setIsPasswordFocused(false)}
                  placeholder="Enter your password"
                  className="login-input"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="login-eye-btn"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className="login-submit-btn">
              {loading ? 'Signing in...' : 'Sign In'}
              {!loading && <ArrowRight size={16} />}
            </button>

            <div className="login-card-footer">
              <ShieldCheck size={15} className="login-footer-icon" />
              <span>
                Business accounts are provisioned by your MyStudio Admin or Company Owner.
              </span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

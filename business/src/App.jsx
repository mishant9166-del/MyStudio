import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';
import BusinessAuth from './pages/BusinessAuth';
import BusinessPortal from './pages/BusinessPortal';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

function ForcePasswordChange({ account, onChanged, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/business/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.account) {
        toast.error(data.error || 'Could not update password.');
        return;
      }
      toast.success('Password updated.');
      onChanged(data.account);
    } catch {
      toast.error('Cannot reach MyStudio backend server.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 24, fontFamily: "'IBM Plex Sans', sans-serif" }}>
      <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 420, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 28, boxShadow: '0 12px 32px rgba(15,23,42,0.08)' }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, color: '#0f172a' }}>Set a new password</h2>
        <p style={{ margin: '6px 0 20px', fontSize: 13.5, color: '#475569' }}>
          Hi {account.name}, you must change your temporary password before continuing.
        </p>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#334155', marginBottom: 6 }}>Current password</label>
        <input type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} style={{ width: '100%', height: 42, padding: '0 12px', borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 14 }} />
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#334155', marginBottom: 6 }}>New password (min 8 chars)</label>
        <input type="password" required autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} style={{ width: '100%', height: 42, padding: '0 12px', borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 14 }} />
        <label style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#334155', marginBottom: 6 }}>Confirm new password</label>
        <input type="password" required autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} style={{ width: '100%', height: 42, padding: '0 12px', borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 18 }} />
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="submit" disabled={saving} style={{ flex: 1, height: 42, borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
            {saving ? 'Saving...' : 'Update password'}
          </button>
          <button type="button" onClick={onLogout} style={{ height: 42, padding: '0 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', cursor: 'pointer' }}>
            Sign out
          </button>
        </div>
      </form>
    </div>
  );
}

export default function App() {
  const [account, setAccount] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const onUnauthorized = () => setAccount(null);
    window.addEventListener('mystudio-business-unauthorized', onUnauthorized);
    return () => window.removeEventListener('mystudio-business-unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/api/business/me`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setAccount(d.account))
      .catch(() => {
        localStorage.removeItem('mystudio_business_token');
        sessionStorage.removeItem('mystudio_business_token');
        setAccount(null);
      })
      .finally(() => setChecking(false));
  }, []);

  const handleLogout = async () => {
    await fetch(`${API_BASE}/api/business/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
    localStorage.removeItem('mystudio_business_token');
    sessionStorage.removeItem('mystudio_business_token');
    setAccount(null);
  };

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>
        Loading Business Portal...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Toaster position="top-right" containerStyle={{ top: 68 }} />
      <Routes>
        <Route
          path="/"
          element={
            !account ? (
              <BusinessAuth onSuccess={setAccount} />
            ) : account.must_change_password ? (
              <ForcePasswordChange account={account} onChanged={setAccount} onLogout={handleLogout} />
            ) : (
              <BusinessPortal account={account} onLogout={handleLogout} />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import BusinessAuth from './pages/BusinessAuth';
import BusinessPortal from './pages/BusinessPortal';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function App() {
  const [account, setAccount] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('mystudio_business_token');
    if (!token) {
      setChecking(false);
      return;
    }
    fetch(`${API_BASE}/api/business/me`, {
      headers: { 'x-business-token': token },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setAccount(d.account))
      .catch(() => {
        localStorage.removeItem('mystudio_business_token');
        setAccount(null);
      })
      .finally(() => setChecking(false));
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('mystudio_business_token');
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
      <Toaster position="top-right" />
      <Routes>
        <Route
          path="/"
          element={
            account ? (
              <BusinessPortal account={account} onLogout={handleLogout} />
            ) : (
              <BusinessAuth onSuccess={setAccount} />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

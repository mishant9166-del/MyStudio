import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './layouts/Layout';
import Dashboard from './pages/Dashboard';
import Licenses from './pages/Licenses';
import AddLicense from './pages/AddLicense';
import Users from './pages/Users';
import BusinessClients from './pages/BusinessClients';
import Devices from './pages/Devices';
import Payments from './pages/Payments';
import Analytics from './pages/Analytics';
import Plans from './pages/Plans';
import Placeholder from './pages/Placeholder';
import Notifications from './pages/Notifications';
import SupportTickets from './pages/SupportTickets';
import Settings from './pages/Settings';
import Contact from './pages/Contact';
import AdminLogin from './pages/AdminLogin';
import { Toaster } from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function App() {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const onUnauthorized = () => setAdmin(null);
    window.addEventListener('mystudio-admin-unauthorized', onUnauthorized);
    return () => window.removeEventListener('mystudio-admin-unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    fetch(`${API_BASE}/api/admin/me`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setAdmin(d.admin || { email: 'admin@mystudio.com' }))
      .catch(() => {
        localStorage.removeItem('mystudio_admin_token');
        setAdmin(null);
      })
      .finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>
        Verifying admin session...
      </div>
    );
  }

  if (!admin) {
    return (
      <>
        <Toaster position="top-right" />
        <AdminLogin onSuccess={setAdmin} />
      </>
    );
  }

  return (
    <BrowserRouter>
      <Toaster position="top-right" />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="licenses" element={<Licenses />} />
          <Route path="licenses/add" element={<AddLicense />} />
          <Route path="users" element={<Users />} />
          <Route path="business-clients" element={<BusinessClients />} />
          <Route path="devices" element={<Devices />} />
          <Route path="payments" element={<Payments />} />
          <Route path="analytics" element={<Analytics />} />
          
          {/* Placeholder Routes for the rest of the 20 pages */}
          <Route path="revenue" element={<Placeholder title="Revenue" description="Detailed MRR, ARR and growth metrics will appear here." />} />
          <Route path="plans" element={<Plans />} />
          <Route path="obs-clients" element={<Placeholder title="OBS Clients" description="Monitor real-time OBS client health, versions, and usage." />} />
          <Route path="live-streams" element={<Placeholder title="Live Streams" description="View active live streams from your users." />} />
          <Route path="reports" element={<Placeholder title="Reports" description="Generate and export custom reports." />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="support-tickets" element={<SupportTickets />} />
          <Route path="audit-logs" element={<Placeholder title="Audit Logs" description="Track all admin and user actions." />} />
          <Route path="security" element={<Placeholder title="Security Center" description="Manage 2FA, IP whitelisting, and threat detection." />} />
          <Route path="integrations" element={<Placeholder title="Integrations" description="Manage webhooks, Razorpay, and Discord integrations." />} />
          <Route path="api-management" element={<Placeholder title="API Management" description="Generate and manage API keys and rate limits." />} />
          <Route path="settings" element={<Settings />} />
          <Route path="contact" element={<Contact />} />
          
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

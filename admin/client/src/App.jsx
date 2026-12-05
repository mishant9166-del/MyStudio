import React from 'react';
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
import Settings from './pages/Settings';
import Contact from './pages/Contact';
import PublicContact from './pages/PublicContact';
import Upgrade from './pages/Upgrade';
import PublicHome from './pages/PublicHome';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import { Toaster } from 'react-hot-toast';

export default function App() {
  return (
    <BrowserRouter>
      <Toaster position="top-right" />
      <Routes>
        <Route path="/upgrade" element={<Upgrade />} />
        <Route path="/support/einjvnei#dfdh$$5452dfdf2/contactus" element={<PublicContact />} />
        
        <Route path="/" element={<PublicHome />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        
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
          <Route path="support-tickets" element={<Placeholder title="Support Tickets" description="Manage user support requests (Kanban style)." />} />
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

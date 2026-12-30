import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { 
  LayoutDashboard, Key, Users, Monitor, CreditCard, 
  BarChart, TrendingUp, Package, Video, Radio, 
  FileText, Bell, Ticket, ClipboardList, Shield, 
  Puzzle, Settings, Webhook, Menu, Mail, Briefcase
} from 'lucide-react';
import './Sidebar.css';

const navItems = [
  { path: '/dashboard', name: 'Dashboard', icon: LayoutDashboard },
  { path: '/dashboard/users', name: 'Users', icon: Users },
  { path: '/dashboard/business-clients', name: 'Business Clients', icon: Briefcase },
  { path: '/dashboard/licenses', name: 'Licenses', icon: Key },
  
  // { path: '/dashboard/devices', name: 'Devices', icon: Monitor },
  { path: '/dashboard/payments', name: 'Billing & Invoices', icon: CreditCard },
  // { path: '/dashboard/analytics', name: 'Analytics', icon: BarChart },
  // { path: '/dashboard/revenue', name: 'Revenue', icon: TrendingUp },
  { path: '/dashboard/plans', name: 'Subscription Plans', icon: Package },
  // { path: '/dashboard/obs-clients', name: 'OBS Clients', icon: Video },
  // { path: '/dashboard/live-streams', name: 'Live Streams', icon: Radio },
  // { path: '/dashboard/reports', name: 'Reports', icon: FileText },
  { path: '/dashboard/notifications', name: 'Notifications', icon: Bell },
  { path: '/dashboard/contact', name: 'Contact Us', icon: Mail },
  { path: '/dashboard/support-tickets', name: 'Support Tickets', icon: Ticket },
  // { path: '/audit-logs', name: 'Audit Logs', icon: ClipboardList },
  // { path: '/security', name: 'Security Center', icon: Shield },
  // { path: '/integrations', name: 'Integrations', icon: Puzzle },
  // { path: '/api-management', name: 'API Management', icon: Webhook },
  // { path: '/settings', name: 'Settings', icon: Settings },
];

export default function Sidebar({ isOpen, toggleSidebar }) {
  // const location = useLocation();

  return (
    <motion.aside 
      initial={{ x: -260 }}
      animate={{ x: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className={`sidebar-container ${!isOpen ? 'collapsed' : ''}`}
    >
      <div className="sidebar-brand ">
        <button className="action-btn" onClick={toggleSidebar} title="Toggle Sidebar">
          <Menu size={20} />
        </button>
        {/* <img 
          src="/logo new site (2).png" 
          alt="MyStudio Logo" 
          style={{ 
            width: isOpen ? '100%' : '36px', 
            height: 'auto', 
            maxHeight: '48px',
            objectFit: 'contain', 
            flexShrink: 0 
          }} 
        /> */}
      </div>

      <nav className="sidebar-nav">
        {navItems.map((item) => (
          <NavLink 
            key={item.path} 
            to={item.path} 
            end={item.path === '/dashboard'}
            title={!isOpen ? item.name : undefined}
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <item.icon size={18} />
            <span>{item.name}</span>
          </NavLink>
        ))}
      </nav>
      
      <div className="sidebar-footer">
        <div className="sync-status">
          <div className="status-dot"></div>
          <span>Real-time Sync Active</span>
        </div>
      </div>
    </motion.aside>
  );
}

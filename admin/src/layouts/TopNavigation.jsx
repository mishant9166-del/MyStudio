import React, { useState } from 'react';
import { Search, Bell, Moon, Sun, Plus, Menu, ChevronDown } from 'lucide-react';
import { motion } from 'framer-motion';
import './TopNavigation.css';

import { Link } from 'react-router-dom';

export default function TopNavigation({ toggleSidebar, isSidebarOpen }) {
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [showNotifications, setShowNotifications] = useState(false);

  return (
    <motion.header 
      initial={{ y: -72 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="topbar-container"
    >
      <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        <button
          type="button"
          className="action-btn mobile-menu-btn"
          onClick={toggleSidebar}
          aria-label="Toggle navigation menu"
          title="Menu"
        >
          <Menu size={20} />
        </button>
        <img 
          src="/logo new site (2).png" 
          alt="MyStudio Logo" 
          className="topbar-logo"
        />
      </div>

      <div className="topbar-right">
        <Link to="/dashboard/licenses/add" className="btn btn-primary add-license-btn" style={{ textDecoration: 'none' }}>
          <Plus size={18} />
          <span>ADD USER</span>
        </Link>
        
        {/* <div className="topbar-actions">
          <button className="action-btn" onClick={() => setShowNotifications(!showNotifications)} title="Notifications">
            <Bell size={20} />
            {!showNotifications && <span className="notification-badge">3</span>}
          </button>
          <button className="action-btn" onClick={() => setIsDarkMode(!isDarkMode)} title="Toggle Theme">
            {isDarkMode ? <Moon size={20} /> : <Sun size={20} />}
          </button>
        </div> */}

        <div className="admin-profile">
          <div className="avatar">
            <img src="https://ui-avatars.com/api/?name=Admin&background=7C3AED&color=fff" alt="Admin" />
          </div>
          <div className="admin-info">
            <span className="admin-name">Admin</span>
            {/* <span className="admin-role">Super Admin</span> */}
          </div>
          {/* <ChevronDown size={16} className="chevron" /> */}
        </div>
      </div>
    </motion.header>
  );
}
 

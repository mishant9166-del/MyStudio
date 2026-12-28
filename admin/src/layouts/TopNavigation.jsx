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
      <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        
        {/* <button className="action-btn" onClick={toggleSidebar} title="Toggle Sidebar">
          <Menu size={20} />
        </button> */}
        <img 
          src="/logo new site (2).png" 
          alt="MyStudio Logo" 
          style={{ 
            height: '60px', 
            width: 'auto',
            objectFit: 'contain', 
            flexShrink: 0 
          }} 
        />
        {/* <div className="search-box">
          <Search size={18} className="search-icon" />
          <input type="text" placeholder="Search by User ID, Device ID, or Email..." />
        </div> */}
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
 

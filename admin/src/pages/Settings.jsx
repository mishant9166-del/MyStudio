import React from 'react';
import { motion } from 'framer-motion';
import { User, Lock, Settings as SettingsIcon, Save } from 'lucide-react';

export default function Settings() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Manage application preferences and security.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
        
        {/* Profile Settings */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px' }}>
            <User style={{ color: 'var(--primary)' }} />
            <h3>Admin Profile</h3>
          </div>
          
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Admin Name</label>
              <input type="text" className="input-field" defaultValue="Super Admin" />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Admin Email</label>
              <input type="email" className="input-field" defaultValue="admin@mystudio.com" />
            </div>
            <button className="btn btn-primary" onClick={() => alert("Profile updated!")} style={{ justifySelf: 'start' }}>
              <Save size={16} /> Save Changes
            </button>
          </div>
        </div>

        {/* Security Settings */}
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px' }}>
            <Lock style={{ color: 'var(--danger)' }} />
            <h3>Security</h3>
          </div>
          
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Current Password</label>
              <input type="password" className="input-field" placeholder="••••••••" />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>New Password</label>
              <input type="password" className="input-field" placeholder="••••••••" />
            </div>
            <button className="btn btn-danger" onClick={() => alert("Password changed!")} style={{ justifySelf: 'start' }}>
              Update Password
            </button>
          </div>
        </div>

        {/* Global Settings */}
        <div className="glass-card" style={{ padding: '24px', gridColumn: '1 / -1' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px' }}>
            <SettingsIcon style={{ color: 'var(--success)' }} />
            <h3>Application Preferences</h3>
          </div>
          
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Default License Duration</label>
              <select className="input-field">
                <option value="1">1 Day</option>
                <option value="7">7 Days</option>
                <option value="30" selected>30 Days</option>
                <option value="365">1 Year</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Default Max Devices</label>
              <input type="number" className="input-field" defaultValue="1" />
            </div>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Timezone</label>
              <select className="input-field">
                <option>UTC (Coordinated Universal Time)</option>
                <option selected>IST (Indian Standard Time)</option>
                <option>EST (Eastern Standard Time)</option>
              </select>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => alert("Preferences saved!")}>
                <Save size={16} /> Save Preferences
              </button>
            </div>
          </div>
        </div>

      </div>
    </motion.div>
  );
}

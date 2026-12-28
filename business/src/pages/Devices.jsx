import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, MonitorOff, RotateCcw, MonitorX } from 'lucide-react';

export default function Devices() {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/devices')
      .then(res => res.json())
      .then(data => {
        setDevices(data);
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  }, []);

  const total = devices.length;
  const online = devices.filter(d => d.status === 'Online').length;
  const offline = devices.filter(d => d.status === 'Offline').length;
  const blocked = devices.filter(d => d.status === 'Blocked').length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Devices</h1>
          <p className="page-subtitle">Monitor and manage all connected devices.</p>
        </div>
      </div>

      <div className="stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '24px', marginBottom: '32px' }}>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--primary)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Total Devices</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{total}</div>
        </div>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--success)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Online Devices</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{online}</div>
        </div>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--danger)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Offline Devices</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{offline}</div>
        </div>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--warning)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Blocked Devices</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{blocked}</div>
        </div>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input type="text" placeholder="Search devices..." className="input-field" style={{ paddingLeft: '40px' }} />
          </div>
        </div>
        
        <table>
          <thead>
            <tr>
              <th>Device ID</th>
              <th>User</th>
              <th>OS</th>
              <th>OBS Version</th>
              <th>IP Address</th>
              <th>Status</th>
              <th>Last Seen</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
               <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : devices.length === 0 ? (
               <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>No devices found.</td></tr>
            ) : devices.map(dev => (
              <tr key={dev._id}>
                <td><span className="code-mono">{dev.device_id.substring(0, 8)}...</span></td>
                <td style={{ fontWeight: 500 }}>{dev.user_name}</td>
                <td style={{ color: 'var(--text-muted)' }}>{dev.os}</td>
                <td>{dev.obs_version}</td>
                <td style={{ color: 'var(--text-muted)' }}>{dev.ip_address || 'Unknown'}</td>
                <td>
                  <span className={`badge badge-${dev.status === 'Online' ? 'active' : dev.status === 'Blocked' ? 'blocked' : 'expired'}`}>
                    {dev.status}
                  </span>
                </td>
                <td style={{ color: 'var(--text-muted)' }}>{new Date(dev.last_seen).toLocaleString()}</td>
                <td>
                  <div className="flex-center gap-2">
                    <button className="btn btn-secondary" style={{ padding: '4px 8px' }} title="Disconnect"><MonitorOff size={14} /></button>
                    <button className="btn btn-secondary" style={{ padding: '4px 8px' }} title="Reset"><RotateCcw size={14} /></button>
                    <button className="btn btn-danger" style={{ padding: '4px 8px' }} title="Block"><MonitorX size={14} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}

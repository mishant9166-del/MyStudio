import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Bell, Search } from 'lucide-react';

export default function Notifications() {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/activities')
      .then(res => res.json())
      .then(data => {
        setActivities(data);
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  }, []);

  const filteredActivities = activities.filter(act => 
    act.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
    act.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Recent Activities</h1>
          <p className="page-subtitle">A complete log of all actions and notifications across your system.</p>
        </div>
      </div>

      <div className="glass-card" style={{ padding: '24px' }}>
        <div className="flex-between" style={{ marginBottom: '24px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input 
              type="text" 
              placeholder="Search activities..." 
              className="input-field" 
              style={{ paddingLeft: '40px' }} 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button className="btn btn-secondary" onClick={() => fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/activities').then(res=>res.json()).then(setActivities)}>
            <Bell size={16} /> Refresh
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {loading ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Loading activities...</p>
          ) : filteredActivities.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)' }}>No activities found.</p>
          ) : (
            filteredActivities.map(act => (
              <div key={act._id} style={{ display: 'flex', alignItems: 'flex-start', gap: '16px', padding: '16px', background: 'var(--bg-page)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
                <div style={{ 
                  width: '40px', height: '40px', borderRadius: '50%', 
                  background: `color-mix(in srgb, var(--${act.type}) 15%, transparent)`, 
                  color: `var(--${act.type})`, 
                  display: 'flex', alignItems: 'center', justifyContent: 'center' 
                }}>
                  <Bell size={20} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ color: 'var(--text-main)', fontSize: '1.05rem', fontWeight: 600, marginBottom: '4px' }}>{act.title}</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', lineHeight: '1.5' }}>{act.description}</div>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {new Date(act.createdAt).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </motion.div>
  );
}

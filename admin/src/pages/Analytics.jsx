import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

const revenueData = [
  { name: 'May 1', value: 100000 },
  { name: 'May 8', value: 120000 },
  { name: 'May 15', value: 150000 },
  { name: 'May 22', value: 180000 },
  { name: 'May 31', value: 245780 },
];

const subscriberData = [
  { name: 'Apr', value: 800 },
  { name: 'May', value: 1245 },
];

export default function Analytics() {
  const [stats, setStats] = useState({
    totalSubscribers: 0,
    activeLicenses: 0,
    expiringSoon: 0,
    blockedUsers: 0
  });

  useEffect(() => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/analytics/summary')
      .then(res => res.json())
      .then(data => setStats(data))
      .catch(err => console.error(err));
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-subtitle">Detailed insights and performance overview.</p>
        </div>
        <select className="input-field" style={{ width: '200px' }}>
          <option>May 1, 2025 - May 31, 2025</option>
        </select>
      </div>

      <div className="stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '24px', marginBottom: '32px' }}>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--primary)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Total Subscribers</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{stats.totalSubscribers}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>Live Calculation</div>
        </div>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--success)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Active Licenses</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{stats.activeLicenses}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>Live Calculation</div>
        </div>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--warning)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Expiring Soon</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{stats.expiringSoon}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--warning)' }}>Live Calculation</div>
        </div>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div style={{ color: 'var(--danger)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Blocked Users</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{stats.blockedUsers}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--danger)' }}>Live Calculation</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div className="mb-6">
            <h3>Revenue Overview</h3>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--primary)', marginTop: '8px' }}>₹2,45,780</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>+18.7% vs Apr</div>
          </div>
          <div style={{ width: '100%', height: '250px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--text-muted)" tick={{fill: 'var(--text-muted)', fontSize: 12}} axisLine={false} tickLine={false} />
                <YAxis stroke="var(--text-muted)" tick={{fill: 'var(--text-muted)', fontSize: 12}} axisLine={false} tickLine={false} width={60} />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-light)', borderRadius: '8px' }}
                  itemStyle={{ color: 'white' }}
                />
                <Line type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={3} dot={{ fill: 'var(--primary)', r: 4 }} activeDot={{ r: 6, fill: 'white', stroke: 'var(--primary)', strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card" style={{ padding: '24px' }}>
          <div className="mb-6">
            <h3>Subscribers Growth</h3>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--secondary)', marginTop: '8px' }}>1,245</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>+15.3% vs Apr</div>
          </div>
          <div style={{ width: '100%', height: '250px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={subscriberData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--text-muted)" tick={{fill: 'var(--text-muted)', fontSize: 12}} axisLine={false} tickLine={false} />
                <YAxis stroke="var(--text-muted)" tick={{fill: 'var(--text-muted)', fontSize: 12}} axisLine={false} tickLine={false} />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-light)', borderRadius: '8px' }}
                  itemStyle={{ color: 'white' }}
                />
                <Line type="monotone" dataKey="value" stroke="var(--secondary)" strokeWidth={3} dot={{ fill: 'var(--secondary)', r: 4 }} activeDot={{ r: 6, fill: 'white', stroke: 'var(--secondary)', strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

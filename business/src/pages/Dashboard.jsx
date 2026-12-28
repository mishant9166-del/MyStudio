import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Users, Key, Clock, Ban } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Link } from 'react-router-dom';

export default function Dashboard() {
  const [stats, setStats] = useState({
    totalSubscribers: 0,
    activeLicenses: 0,
    expiringSoon: 0,
    blockedUsers: 0,
    chartData: []
  });
  
  const [activities, setActivities] = useState([]);
  console.log('Dashboard loaded');

  const [period, setPeriod] = useState('');
  const [pendingMessages, setPendingMessages] = useState(0);

  useEffect(() => {
    const fetchSummary = () => {
      fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/api/analytics/summary?period=${period}`)
        .then(res => res.json())
        .then(data => {
          setStats(data);
          setPendingMessages(data.pendingMessages || 0);
        })
        .catch(err => console.error(err));
    };

    fetchSummary();
  }, [period]);

  useEffect(() => {
    const fetchActivities = () => {
      fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/api/activities`)
        .then(res => res.json())
        .then(data => setActivities(data.slice(0, 6)))
        .catch(err => console.error(err));
    };
    fetchActivities();

    const fetchPendingCount = () => {
      fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/api/messages/pending/count?t=${new Date().getTime()}`)
        .then(res => res.json())
        .then(data => setPendingMessages(data.count || 0))
        .catch(err => console.error(err));
    };
    
    // Lightweight poll for just the pending messages
    const intervalId = setInterval(() => {
      fetchPendingCount();
    }, 5000);

    return () => clearInterval(intervalId);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="dashboard-page"
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Monitor and manage your software licenses in real-time.</p>
        </div>
      </div>

      <div className="stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '24px', marginBottom: '32px' }}>
        <StatCard title="Total Subscribers" value={stats.totalSubscribers} trend="Live" icon={Users} color="var(--primary)" />
        <StatCard title="Active Licenses" value={stats.activeLicenses} trend="Live" icon={Key} color="var(--success)" />
        <StatCard title="Pending Messages" value={pendingMessages} trend="Live" icon={Clock} color="var(--danger)" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '24px' }}>
        <div className="glass-card" style={{ padding: '24px' }}>
          <div className="flex-between mb-6">
            <h3>License Overview</h3>
            <select 
              className="input-field" 
              style={{ width: '150px', background: 'rgba(255,255,255,0.05)' }}
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="month">This Month</option>
              <option value="year">This Year</option>
            </select>
          </div>
          <div style={{ width: '100%', height: '300px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.chartData}>
                <defs>
                  <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="var(--primary)" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--text-muted)" tick={{fill: 'var(--text-muted)', fontSize: 12}} axisLine={false} tickLine={false} />
                <YAxis stroke="var(--text-muted)" tick={{fill: 'var(--text-muted)', fontSize: 12}} axisLine={false} tickLine={false} />
                <Tooltip 
                  contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-light)', borderRadius: '8px' }}
                  itemStyle={{ color: 'white' }}
                />
                <Area type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={3} fillOpacity={1} fill="url(#colorValue)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card" style={{ padding: '24px' }}>
          <div className="flex-between mb-6">
            <h3>Recent Activity</h3>
            <Link to="/notifications" style={{ color: 'var(--primary)', fontSize: '0.85rem', textDecoration: 'none' }}>View All</Link>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {activities.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No recent activities.</p>
            ) : (
              activities.map(act => (
                <ActivityItem 
                  key={act._id} 
                  title={act.title} 
                  desc={act.description} 
                  time={new Date(act.createdAt).toLocaleString()} 
                  color={`var(--${act.type})`} 
                />
              ))
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function StatCard({ title, value, trend, icon: Icon, color }) {
  return (
    <div className="glass-card" style={{ padding: '24px' }}>
      <div className="flex-between" style={{ marginBottom: '16px' }}>
        <h3 style={{ fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 500 }}>{title}</h3>
        <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: `color-mix(in srgb, ${color} 15%, transparent)`, color: color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={20} />
        </div>
      </div>
      <div style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '8px' }}>{value}</div>
      <div style={{ fontSize: '0.8rem', color: color }}>{trend}</div>
    </div>
  );
}

function ActivityItem({ title, desc, time, color }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
      <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: color, marginTop: '6px', boxShadow: `0 0 10px ${color}` }} />
      <div style={{ flex: 1 }}>
        <div style={{ color: 'var(--text-main)', fontSize: '0.9rem', fontWeight: 500 }}>{title}</div>
        <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{desc}</div>
      </div>
      <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{time}</div>
    </div>
  );
}

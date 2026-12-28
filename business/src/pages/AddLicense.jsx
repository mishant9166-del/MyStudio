import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';

export default function AddLicense() {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    user_name: '',
    user_email: '',
    phone: '',
    password: '',
    plan: ''
  });
  
  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);

  useEffect(() => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/plans')
      .then(res => res.json())
      .then(data => {
        setPlans(data);
        if (data.length > 0) {
          setFormData(prev => ({ ...prev, plan: data[0].name }));
        }
        setPlansLoading(false);
      })
      .catch(err => {
        console.error(err);
        setPlansLoading(false);
      });
  }, []);

  // Auto-generate User ID on mount
  const [userId] = useState(`TR-U${Math.random().toString(36).substring(2, 8).toUpperCase()}`);
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    // Auto-generate a license key
    const license_key = `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;
    
    // Set expiry date
    let expiry_date = null;
    const selectedPlanData = plans.find(p => p.name === formData.plan);
    if (selectedPlanData && selectedPlanData.duration_days) {
      const d = new Date();
      const daysToAdd = selectedPlanData.duration_days - 1;
      d.setDate(d.getDate() + daysToAdd);
      expiry_date = d;
    }

    try {
      const payload = {
        ...formData,
        user_id: userId,
        devices_allowed: 1,
        license_key,
        expiry_date,
        status: 'Active'
      };

      const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/licenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      if (response.ok) {
        toast.success('License and Account created successfully!');
        navigate('/users');
      } else {
        const data = await response.json();
        toast.error(data.error || 'Failed to create license');
      }
    } catch (err) {
      console.error(err);
      toast.error('A network error occurred.');
    }
    setLoading(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Add New User & License</h1>
          <p className="page-subtitle">Create a new software license for a user.</p>
        </div>
      </div>

      <div className="glass-card" style={{ maxWidth: '800px', margin: '0 auto', padding: '32px' }}>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border-light)', marginBottom: '24px' }}>
          <button style={{ background: 'none', border: 'none', color: 'var(--primary)', padding: '12px 24px', borderBottom: '2px solid var(--primary)', fontWeight: 600, fontSize: '0.95rem' }}>User Details</button>
          {/* <button style={{ background: 'none', border: 'none', color: 'var(--text-muted)', padding: '12px 24px', fontWeight: 500, fontSize: '0.95rem' }}>Permissions</button> */}
          {/* <button style={{ background: 'none', border: 'none', color: 'var(--text-muted)', padding: '12px 24px', fontWeight: 500, fontSize: '0.95rem' }}>Advanced Options</button> */}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Full Name</label>
            <input required name="user_name" value={formData.user_name} onChange={handleChange} type="text" className="input-field" placeholder="John Smith" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Email Address</label>
            <input required name="user_email" value={formData.user_email} onChange={handleChange} type="email" className="input-field" placeholder="john@example.com" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Phone Number</label>
            <input required name="phone" value={formData.phone} onChange={handleChange} type="tel" className="input-field" placeholder="+91" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>User ID</label>
            <input name="user_id" value={userId} readOnly type="text" className="input-field code-mono" style={{ background: 'var(--bg-page)', color: 'var(--text-muted)' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Password for Login</label>
            <input required name="password" value={formData.password} onChange={handleChange} type="password" className="input-field" placeholder="Create a secure password" />
          </div>
          <div style={{ gridColumn: '1 / span 2' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Subscription Plan</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              {plansLoading ? (
                <div style={{ color: 'var(--text-muted)' }}>Loading plans...</div>
              ) : plans.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }}>No plans found. Create one in Plans section.</div>
              ) : (
                plans.map(p => (
                  <div 
                    key={p._id}
                    onClick={() => setFormData({...formData, plan: p.name})}
                    style={{ padding: '16px', border: `1px solid ${formData.plan === p.name ? 'var(--primary)' : 'var(--border-light)'}`, borderRadius: 'var(--radius-md)', background: formData.plan === p.name ? 'rgba(124, 58, 237, 0.1)' : 'transparent', cursor: 'pointer' }}
                  >
                    <div style={{ fontWeight: 600, color: 'black', marginBottom: '4px' }}>{p.name}</div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>₹{p.price} / {p.duration_days ? `${p.duration_days} days` : 'Lifetime'}</div>
                  </div>
                ))
              )}
            </div>
          </div>
          <div style={{ gridColumn: '1 / span 2', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginTop: '16px', borderTop: '1px solid var(--border-light)', paddingTop: '24px' }}>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button type="button" onClick={() => navigate(-1)} className="btn btn-secondary">Cancel</button>
              <button type="submit" disabled={loading} className="btn btn-primary">{loading ? 'Creating...' : 'Create Account & License '}</button>
            </div>
          </div>
        </form>
      </div>
    </motion.div>
  );
}

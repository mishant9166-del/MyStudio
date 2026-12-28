import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'react-hot-toast';

export default function AddLicense() {
  const navigate = useNavigate();
  const location = useLocation();
  const initialTab = location.state?.tab || 'user';
  const [activeTab, setActiveTab] = useState(initialTab);
  
  const [formData, setFormData] = useState({
    user_name: '',
    user_email: '',
    phone: '',
    password: '',
    plan: '',
    company_name: '',
    contact_name: ''
  });
  
  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);

  useEffect(() => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/plans')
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

  const [userId] = useState(`TR-U${Math.random().toString(36).substring(2, 8).toUpperCase()}`);
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    if (activeTab === 'user') {
      const license_key = `TR-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;
      let expiry_date = null;
      const selectedPlanData = plans.find(p => p.name === formData.plan);
      if (selectedPlanData && selectedPlanData.duration_days) {
        const d = new Date();
        d.setDate(d.getDate() + selectedPlanData.duration_days - 1);
        expiry_date = d;
      }

      try {
        const payload = {
          ...formData,
          user_id: userId,
          devices_allowed: selectedPlanData ? (selectedPlanData.no_of_devices || 1) : 1,
          license_key,
          expiry_date,
          status: 'Active'
        };

        const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/licenses', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        
        if (response.ok) {
          toast.success('License and Account created successfully!');
          navigate('/dashboard/users');
        } else {
          const data = await response.json();
          toast.error(data.error || 'Failed to create license');
        }
      } catch (err) {
        toast.error('A network error occurred.');
      }
    } else {
      // Business Client submission
      try {
        const payload = {
          company_name: formData.company_name,
          contact_name: formData.contact_name,
          email: formData.user_email,
          phone: formData.phone,
          password: formData.password,
          plan: formData.plan,
          client_id: userId
        };

        const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/business-clients', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (response.ok) {
          toast.success('Business Client created successfully!');
          navigate('/dashboard/business-clients');
        } else {
          const data = await response.json();
          toast.error(data.error || 'Failed to create business client');
        }
      } catch (err) {
        toast.error('A network error occurred.');
      }
    }
    
    setLoading(false);
  };

  const filteredPlans = activeTab === 'business' 
    ? plans.filter(p => p.plan_type === 'Business Plan') 
    : plans.filter(p => p.plan_type === 'User Plan' || p.plan_type === 'Admin Panel' || !p.plan_type);

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
      <div className="header-section">
        <div>
          <h1 className="page-title">Add New User & License</h1>
          <p className="page-subtitle">Create a new account and assign a software license.</p>
        </div>
      </div>

      <div className="glass-card" style={{ maxWidth: '650px', margin: '0 auto', padding: '32px' }}>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border-light)', marginBottom: '24px' }}>
          <button 
            type="button"
            onClick={() => setActiveTab('user')}
            style={{ background: 'none', border: 'none', color: activeTab === 'user' ? 'var(--primary)' : 'var(--text-muted)', padding: '12px 24px', borderBottom: activeTab === 'user' ? '2px solid var(--primary)' : '2px solid transparent', fontWeight: 600, fontSize: '0.95rem', cursor: 'pointer' }}
          >
            User Details
          </button>
          <button 
            type="button"
            onClick={() => setActiveTab('business')}
            style={{ background: 'none', border: 'none', color: activeTab === 'business' ? 'var(--primary)' : 'var(--text-muted)', padding: '12px 24px', borderBottom: activeTab === 'business' ? '2px solid var(--primary)' : '2px solid transparent', fontWeight: 600, fontSize: '0.95rem', cursor: 'pointer' }}
          >
            Business Details
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
          {activeTab === 'business' && (
            <>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Company Name *</label>
                <input required name="company_name" value={formData.company_name} onChange={handleChange} type="text" className="input-field" placeholder="TechRise Inc" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Contact Name</label>
                <input name="contact_name" value={formData.contact_name} onChange={handleChange} type="text" className="input-field" placeholder="John Smith" />
              </div>
            </>
          )}

          {activeTab === 'user' && (
            <div style={{ gridColumn: '1 / span 2' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Full Name *</label>
              <input required name="user_name" value={formData.user_name} onChange={handleChange} type="text" className="input-field" placeholder="John Smith" />
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Email Address *</label>
            <input required name="user_email" value={formData.user_email} onChange={handleChange} type="email" className="input-field" placeholder="john@example.com" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Phone Number *</label>
            <input required name="phone" value={formData.phone} onChange={handleChange} type="tel" className="input-field" placeholder="+91" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>{activeTab === 'business' ? 'Client ID' : 'User ID'}</label>
            <input name="user_id" value={userId} readOnly type="text" className="input-field code-mono" style={{ background: 'var(--bg-page)', color: 'var(--text-muted)' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>Password for Login *</label>
            <input required name="password" value={formData.password} onChange={handleChange} type="password" className="input-field" placeholder="Create a secure password" />
          </div>

          <div style={{ gridColumn: '1 / span 2' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>{activeTab === 'business' ? 'Business Plan' : 'Subscription Plan'}</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              {plansLoading ? (
                <div style={{ color: 'var(--text-muted)' }}>Loading plans...</div>
              ) : filteredPlans.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }}>No plans found for this category. Create one in Plans section.</div>
              ) : (
                filteredPlans.map(p => (
                  <div 
                    key={p._id}
                    onClick={() => setFormData({...formData, plan: p.name})}
                    style={{ padding: '16px', border: `1px solid ${formData.plan === p.name ? 'var(--primary)' : 'var(--border-light)'}`, borderRadius: 'var(--radius-md)', background: formData.plan === p.name ? 'rgba(124, 58, 237, 0.1)' : 'transparent', cursor: 'pointer' }}
                  >
                    <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>{p.name}</div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '4px' }}>₹{p.price} / {p.duration_days ? `${p.duration_days} days` : 'Lifetime'}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Devices: {p.no_of_devices || 1}</div>
                    {p.description && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '6px', fontStyle: 'italic' }}>{p.description}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
          <div style={{ gridColumn: '1 / span 2', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', marginTop: '16px', borderTop: '1px solid var(--border-light)', paddingTop: '24px' }}>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button type="button" onClick={() => navigate(-1)} className="btn btn-secondary">Cancel</button>
              <button type="submit" disabled={loading} className="btn btn-primary">{loading ? 'Creating...' : 'Create Account & License'}</button>
            </div>
          </div>
        </form>
      </div>
    </motion.div>
  );
}

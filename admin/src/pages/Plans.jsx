import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Filter, Download, MoreVertical, Edit2, Trash2, Plus } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import './Plans.css';

const Plans = () => {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('All');

  const filteredPlans = plans.filter(plan => {
    const matchesSearch = (plan.name || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = filterType === 'All' || (plan.plan_type || 'User Plan') === filterType;
    return matchesSearch && matchesType;
  });
  
  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentPlan, setCurrentPlan] = useState(null);
  const [actionMenu, setActionMenu] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    plan_type: 'User Plan',
    no_of_devices: 1,
    seats: 1,
    employee_limit: 10,
    devices_per_seat: 1,
    features: '',
    price: 0,
    duration_days: 30,
    description: '',
    colorTheme: 'primary',
    ai_tier: 'low',
    allow_own_ai_key: true,
    ai_limits: {
      daily_requests: 10,
      weekly_requests: 40,
      monthly_requests: 120,
      daily_tokens: 20000,
      weekly_tokens: 80000,
      monthly_tokens: 250000,
      business_monthly_requests: 500,
      business_monthly_tokens: 1000000,
    }
  });

  const [aiSettings, setAiSettings] = useState({
    monthly_budget_usd: 50,
    kill_switch: false,
    current_month_spend_usd: 0,
    default_model: 'gemini-3.5-flash-lite',
    input_cost_per_1m_usd: 0.30,
    output_cost_per_1m_usd: 2.50,
    self_signup_ai_enabled: false,
    self_signup_ai_limits: {
      daily_requests: 3,
      weekly_requests: 10,
      monthly_requests: 20,
      daily_tokens: 5000,
      weekly_tokens: 15000,
      monthly_tokens: 30000,
    },
  });
  const [aiSaving, setAiSaving] = useState(false);

  const fetchAiSettings = async () => {
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const res = await fetch(`${baseUrl}/api/admin/ai-settings`, { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        setAiSettings(d);
      }
    } catch {}
  };

  const fetchPlans = async () => {
    try {
      setLoading(true);
      const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/plans');
      if (!response.ok) throw new Error('Failed to fetch plans');
      const data = await response.json();
      setPlans(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
    fetchAiSettings();
  }, []);

  const handleOpenModal = (plan = null) => {
    setActionMenu(null);
    if (plan) {
      setCurrentPlan(plan);
      setFormData({
        name: plan.name,
        plan_type: plan.plan_type || 'User Plan',
        no_of_devices: plan.no_of_devices || 1,
        seats: plan.seats || 1,
        employee_limit: plan.employee_limit || 10,
        devices_per_seat: plan.devices_per_seat || 1,
        features: Array.isArray(plan.features) ? plan.features.join(', ') : (plan.features || ''),
        price: plan.price,
        duration_days: plan.duration_days || 30,
        description: plan.description || '',
        colorTheme: plan.colorTheme || 'primary',
        ai_tier: plan.ai_tier || 'low',
        allow_own_ai_key: plan.allow_own_ai_key !== false,
        ai_limits: {
          daily_requests: plan.ai_limits?.daily_requests ?? 10,
          weekly_requests: plan.ai_limits?.weekly_requests ?? 40,
          monthly_requests: plan.ai_limits?.monthly_requests ?? 120,
          daily_tokens: plan.ai_limits?.daily_tokens ?? 20000,
          weekly_tokens: plan.ai_limits?.weekly_tokens ?? 80000,
          monthly_tokens: plan.ai_limits?.monthly_tokens ?? 250000,
          business_monthly_requests: plan.ai_limits?.business_monthly_requests ?? 500,
          business_monthly_tokens: plan.ai_limits?.business_monthly_tokens ?? 1000000,
        }
      });
    } else {
      setCurrentPlan(null);
      setFormData({
        name: '',
        plan_type: 'User Plan',
        no_of_devices: 1,
        seats: 5,
        employee_limit: 10,
        devices_per_seat: 2,
        features: 'Recording, Streaming, Virtual Camera',
        price: 0,
        duration_days: 30,
        description: '',
        colorTheme: 'primary',
        ai_tier: 'low',
        allow_own_ai_key: true,
        ai_limits: {
          daily_requests: 10,
          weekly_requests: 40,
          monthly_requests: 120,
          daily_tokens: 20000,
          weekly_tokens: 80000,
          monthly_tokens: 250000,
          business_monthly_requests: 500,
          business_monthly_tokens: 1000000,
        }
      });
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setCurrentPlan(null);
  };

  const handleSavePlan = async (e) => {
    e.preventDefault();
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const url = currentPlan 
        ? `${baseUrl}/api/plans/${currentPlan._id}` 
        : `${baseUrl}/api/plans`;
      
      const method = currentPlan ? 'PUT' : 'POST';

      const payload = {
        ...formData,
        features: typeof formData.features === 'string'
          ? formData.features.split(',').map((s) => s.trim()).filter(Boolean)
          : formData.features,
      };
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error('Failed to save plan');
      
      handleCloseModal();
      fetchPlans();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeletePlan = async (id) => {
    setActionMenu(null);
    if (!window.confirm('Are you sure you want to delete this plan?')) return;
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${baseUrl}/api/plans/${id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Failed to delete plan');
      fetchPlans();
    } catch (err) {
      alert(err.message);
    }
  };

  const exportToPDF = () => {
    if (filteredPlans.length === 0) {
      alert("No plans to export.");
      return;
    }
    
    const doc = new jsPDF();
    doc.text("MyStudio Subscription Plans", 14, 15);
    
    const tableColumn = ["Plan Name", "Type", "Devices", "Price (INR)", "Duration (Days)"];
    const tableRows = [];
    
    filteredPlans.forEach(plan => {
      const pData = [
        plan.name || '',
        plan.plan_type || 'User Plan',
        plan.no_of_devices || 1,
        plan.price || 0,
        plan.duration_days || 0
      ];
      tableRows.push(pData);
    });
    
    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 20,
    });
    
    doc.save("plans_export.pdf");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Subscription Plans</h1>
          <p className="page-subtitle">Design, manage, and configure the pricing tiers for your users.</p>
        </div>
        <button className="btn btn-primary" onClick={() => handleOpenModal()} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Plus size={18} /> Create New Plan
        </button>
      </div>

      <div className="glass-card" style={{ padding: '18px 20px', marginBottom: '20px', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <strong style={{ color: 'var(--text-main)' }}>Global AI Budget & Kill Switch</strong>
          <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>
            Current month spend: <strong>${Number(aiSettings.current_month_spend_usd || 0).toFixed(4)}</strong> · Model: {aiSettings.default_model || 'gemini-3.5-flash-lite'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Model{' '}
            <input
              type="text"
              value={aiSettings.default_model || 'gemini-3.5-flash-lite'}
              onChange={(e) => setAiSettings({ ...aiSettings, default_model: e.target.value })}
              style={{ width: '165px', marginLeft: '6px', padding: '6px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}
            />
          </label>
          <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            In $/1M{' '}
            <input
              type="number"
              min="0"
              step="0.01"
              value={aiSettings.input_cost_per_1m_usd ?? 0.30}
              onChange={(e) => setAiSettings({ ...aiSettings, input_cost_per_1m_usd: Number(e.target.value) })}
              style={{ width: '70px', marginLeft: '4px', padding: '6px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}
            />
          </label>
          <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Out $/1M{' '}
            <input
              type="number"
              min="0"
              step="0.01"
              value={aiSettings.output_cost_per_1m_usd ?? 2.50}
              onChange={(e) => setAiSettings({ ...aiSettings, output_cost_per_1m_usd: Number(e.target.value) })}
              style={{ width: '70px', marginLeft: '4px', padding: '6px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}
            />
          </label>
          <label style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Monthly Budget (USD){' '}
            <input
              type="number"
              min="0"
              step="1"
              value={aiSettings.monthly_budget_usd ?? 50}
              onChange={(e) => setAiSettings({ ...aiSettings, monthly_budget_usd: Number(e.target.value) })}
              style={{ width: '90px', marginLeft: '6px', padding: '6px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', color: aiSettings.self_signup_ai_enabled ? '#22c55e' : 'var(--text-muted)', fontWeight: 600, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(aiSettings.self_signup_ai_enabled)}
              onChange={(e) => setAiSettings({ ...aiSettings, self_signup_ai_enabled: e.target.checked })}
            />
            Allow Self-Signup AI (No Business)
          </label>
          {aiSettings.self_signup_ai_enabled && (
            <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Self-Signup Daily Reqs{' '}
              <input
                type="number"
                min="0"
                value={aiSettings.self_signup_ai_limits?.daily_requests ?? 3}
                onChange={(e) => setAiSettings({ ...aiSettings, self_signup_ai_limits: { ...(aiSettings.self_signup_ai_limits || {}), daily_requests: Number(e.target.value) } })}
                style={{ width: '58px', marginLeft: '4px', padding: '5px 6px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}
              />
            </label>
          )}
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', color: aiSettings.kill_switch ? '#ef4444' : 'var(--text-main)', fontWeight: 600, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(aiSettings.kill_switch)}
              onChange={(e) => setAiSettings({ ...aiSettings, kill_switch: e.target.checked })}
            />
            AI Kill Switch (Disable Server AI)
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={aiSaving}
            onClick={async () => {
              setAiSaving(true);
              try {
                const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
                const res = await fetch(`${baseUrl}/api/admin/ai-settings`, {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  credentials: 'include',
                  body: JSON.stringify({
                    monthly_budget_usd: aiSettings.monthly_budget_usd,
                    kill_switch: aiSettings.kill_switch,
                    default_model: aiSettings.default_model,
                    input_cost_per_1m_usd: aiSettings.input_cost_per_1m_usd,
                    output_cost_per_1m_usd: aiSettings.output_cost_per_1m_usd,
                    self_signup_ai_enabled: Boolean(aiSettings.self_signup_ai_enabled),
                    self_signup_ai_limits: aiSettings.self_signup_ai_limits,
                  }),
                });
                if (res.ok) {
                  setAiSettings(await res.json());
                }
              } finally {
                setAiSaving(false);
              }
            }}
          >
            {aiSaving ? 'Saving...' : 'Save AI Budget'}
          </button>
        </div>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input type="text" placeholder="Search plans..." className="input-field" style={{ paddingLeft: '40px' }} 
              value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <div className="flex-between gap-3">
            <select 
              className="input-field" 
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
            >
              <option value="All">All Types</option>
              <option value="User Plan">User Plan</option>
              <option value="Business Plan">Business Plan</option>
              <option value="Admin Panel">Admin Panel</option>
            </select>
            <button className="btn btn-secondary" onClick={exportToPDF}><Download size={16}/> Export</button>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Plan Name</th>
              <th>Type</th>
              <th>Devices</th>
              <th>Price</th>
              <th>Duration (Days)</th>
              <th>Description</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : filteredPlans.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px' }}>No plans created yet. Click "Create New Plan" to get started!</td></tr>
            ) : filteredPlans.map((plan) => (
              <tr key={plan._id}>
                <td style={{ fontWeight: 600, color: 'var(--text-main)' }}>{plan.name}</td>
                <td>
                  <span className={`badge badge-${(plan.plan_type || 'User Plan').toLowerCase().replace(' ', '-')}`}>
                    {plan.plan_type || 'User Plan'}
                  </span>
                </td>
                <td style={{ color: 'var(--text-muted)' }}>{plan.no_of_devices || 1}</td>
                <td><span style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-main)' }}>₹{plan.price}</span></td>
                <td style={{ color: 'var(--text-muted)' }}>{plan.duration_days} Days</td>
                <td style={{ color: 'var(--text-muted)' }}>{plan.description || '-'}</td>
                <td style={{ position: 'relative' }}>
                  <button 
                    onClick={() => setActionMenu(actionMenu === plan._id ? null : plan._id)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                  >
                    <MoreVertical size={18} />
                  </button>
                  
                  {actionMenu === plan._id && (
                    <div style={{
                      position: 'absolute', right: '40px', top: '10px', background: 'var(--bg-card)', 
                      border: '1px solid var(--border-light)', borderRadius: 'var(--radius-sm)', 
                      padding: '8px', zIndex: 10, boxShadow: 'var(--shadow-glow)', display: 'flex', flexDirection: 'column', gap: '4px'
                    }}>
                      <button onClick={() => handleOpenModal(plan)} className="btn btn-secondary" style={{ padding: '6px 12px', justifyContent: 'flex-start' }}>
                        <Edit2 size={14} style={{ color: 'var(--primary)' }} /> Edit Plan
                      </button>
                      <button onClick={() => handleDeletePlan(plan._id)} className="btn btn-secondary" style={{ padding: '6px 12px', justifyContent: 'flex-start' }}>
                        <Trash2 size={14} style={{ color: 'var(--danger)' }} /> Delete Plan
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal Implementation */}
      {isModalOpen && (
        <div style={{
          position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', 
          backgroundColor: 'rgba(0,0,0,0.7)', display: 'flex', justifyContent: 'center', 
          alignItems: 'center', zIndex: 1000
        }}>
          <div style={{
            backgroundColor: 'var(--bg-card)', padding: '30px', borderRadius: 'var(--radius-lg)', 
            width: '90%', maxWidth: '500px', maxHeight: '90vh', overflowY: 'auto',
            border: '1px solid var(--border-strong)'
          }}>
            <h2 style={{ marginBottom: '20px', color: 'var(--text-main)' }}>
              {currentPlan ? 'Edit Plan' : 'Create New Plan'}
            </h2>
            
            <form onSubmit={handleSavePlan}>
              <div style={{ display: 'flex', gap: '15px', marginBottom: '15px' }}>
                <div style={{ flex: 2 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Plan Name</label>
                  <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder="e.g. Pro Plan"
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Type</label>
                  <select required value={formData.plan_type} onChange={e => setFormData({...formData, plan_type: e.target.value})}
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}>
                    <option value="User Plan">User Plan</option>
                    <option value="Business Plan">Business Plan</option>
                    <option value="Admin Panel">Admin Panel</option>
                  </select>
                </div>
              </div>
              
              <div style={{ display: 'flex', gap: '15px', marginBottom: '15px' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Price (₹)</label>
                  <input required type="number" value={formData.price} onChange={e => setFormData({...formData, price: Number(e.target.value)})} placeholder="e.g. 1200"
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Duration (Days)</label>
                  <input required type="number" value={formData.duration_days} onChange={e => setFormData({...formData, duration_days: Number(e.target.value)})} placeholder="e.g. 30"
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Devices</label>
                  <input required type="number" min="1" value={formData.no_of_devices} onChange={e => setFormData({...formData, no_of_devices: Number(e.target.value)})} placeholder="e.g. 1"
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '15px', marginBottom: '15px', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '110px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Customer Seats</label>
                  <input type="number" min="1" value={formData.seats} onChange={e => setFormData({...formData, seats: Number(e.target.value)})}
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
                <div style={{ flex: 1, minWidth: '110px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Employee Limit</label>
                  <input type="number" min="1" value={formData.employee_limit} onChange={e => setFormData({...formData, employee_limit: Number(e.target.value)})}
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
                <div style={{ flex: 1, minWidth: '110px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Devices / Seat</label>
                  <input type="number" min="1" value={formData.devices_per_seat} onChange={e => setFormData({...formData, devices_per_seat: Number(e.target.value)})}
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                </div>
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Features (comma-separated)</label>
                <input type="text" value={formData.features} onChange={e => setFormData({...formData, features: e.target.value})} placeholder="Recording, Streaming, Virtual Camera"
                  style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Description (Optional)</label>
                <textarea value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} rows="3" placeholder="Brief description of this plan"
                  style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)', resize: 'vertical' }} />
              </div>

              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '14px', marginTop: '10px', marginBottom: '15px' }}>
                <strong style={{ display: 'block', marginBottom: '10px', color: 'var(--text-main)' }}>AI Help & Limits</strong>
                <div style={{ display: 'flex', gap: '12px', marginBottom: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div style={{ flex: 1, minWidth: '130px' }}>
                    <label style={{ display: 'block', marginBottom: '4px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>AI Tier</label>
                    <select
                      value={formData.ai_tier}
                      onChange={e => setFormData({ ...formData, ai_tier: e.target.value })}
                      style={{ width: '100%', padding: '8px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }}
                    >
                      <option value="none">None</option>
                      <option value="low">Low (Own key after limit)</option>
                      <option value="high">High (Higher limits + all fixes)</option>
                    </select>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text-main)', fontSize: '0.85rem', marginTop: '18px' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.allow_own_ai_key)}
                      onChange={e => setFormData({ ...formData, allow_own_ai_key: e.target.checked })}
                    />
                    Allow own AI key (local safeStorage)
                  </label>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Daily Reqs</label>
                    <input type="number" min="0" value={formData.ai_limits?.daily_requests ?? 10}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, daily_requests: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Weekly Reqs</label>
                    <input type="number" min="0" value={formData.ai_limits?.weekly_requests ?? 40}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, weekly_requests: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Monthly Reqs</label>
                    <input type="number" min="0" value={formData.ai_limits?.monthly_requests ?? 120}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, monthly_requests: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Daily Tokens</label>
                    <input type="number" min="0" value={formData.ai_limits?.daily_tokens ?? 20000}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, daily_tokens: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Weekly Tokens</label>
                    <input type="number" min="0" value={formData.ai_limits?.weekly_tokens ?? 80000}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, weekly_tokens: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Monthly Tokens</label>
                    <input type="number" min="0" value={formData.ai_limits?.monthly_tokens ?? 250000}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, monthly_tokens: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Business Monthly Reqs</label>
                    <input type="number" min="0" value={formData.ai_limits?.business_monthly_requests ?? 500}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, business_monthly_requests: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>Business Monthly Tokens</label>
                    <input type="number" min="0" value={formData.ai_limits?.business_monthly_tokens ?? 1000000}
                      onChange={e => setFormData({ ...formData, ai_limits: { ...formData.ai_limits, business_monthly_tokens: Number(e.target.value) } })}
                      style={{ width: '100%', padding: '7px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'var(--text-main)' }} />
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '30px' }}>
                <button type="button" className="btn btn-outline" onClick={handleCloseModal}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Plan</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export default Plans;

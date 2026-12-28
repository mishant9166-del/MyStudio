import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Filter, Download, MoreVertical, Edit2, Trash2, Plus } from 'lucide-react';
import './Plans.css';

const Plans = () => {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentPlan, setCurrentPlan] = useState(null);
  const [actionMenu, setActionMenu] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    price: 0,
    duration_days: 30,
    description: '',
    colorTheme: 'primary'
  });

  const fetchPlans = async () => {
    try {
      setLoading(true);
      const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/plans');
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
  }, []);

  const handleOpenModal = (plan = null) => {
    setActionMenu(null);
    if (plan) {
      setCurrentPlan(plan);
      setFormData({
        name: plan.name,
        price: plan.price,
        duration_days: plan.duration_days || 30,
        description: plan.description || '',
        colorTheme: plan.colorTheme || 'primary'
      });
    } else {
      setCurrentPlan(null);
      setFormData({
        name: '',
        price: 0,
        duration_days: 30,
        description: '',
        colorTheme: 'primary'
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
      const url = currentPlan 
        ? `/api/plans/${currentPlan._id}` 
        : (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/plans';
      
      const method = currentPlan ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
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
      const res = await fetch(`/api/plans/${id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Failed to delete plan');
      fetchPlans();
    } catch (err) {
      alert(err.message);
    }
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

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input type="text" placeholder="Search plans..." className="input-field" style={{ paddingLeft: '40px' }} />
          </div>
          <div className="flex-between gap-3">
            <button className="btn btn-secondary" onClick={() => alert("Filter feature coming soon!")}><Filter size={16}/> Filter</button>
            <button className="btn btn-secondary" onClick={() => alert("Export feature coming soon!")}><Download size={16}/> Export</button>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Plan Name</th>
              <th>Price</th>
              <th>Duration (Days)</th>
              <th>Description</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="5" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : plans.length === 0 ? (
              <tr><td colSpan="5" style={{ textAlign: 'center', padding: '20px' }}>No plans created yet. Click "Create New Plan" to get started!</td></tr>
            ) : plans.map((plan) => (
              <tr key={plan._id}>
                <td style={{ fontWeight: 600, color: 'var(--text-main)' }}>{plan.name}</td>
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
              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Plan Name</label>
                <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder="e.g. Pro Plan"
                  style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'white' }} />
              </div>
              
              <div style={{ display: 'flex', gap: '15px', marginBottom: '15px' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Price (₹)</label>
                  <input required type="number" value={formData.price} onChange={e => setFormData({...formData, price: Number(e.target.value)})} placeholder="e.g. 1200"
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'white' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Duration (Days)</label>
                  <input required type="number" value={formData.duration_days} onChange={e => setFormData({...formData, duration_days: Number(e.target.value)})} placeholder="e.g. 30"
                    style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'white' }} />
                </div>
              </div>

              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', marginBottom: '5px', color: 'var(--text-muted)' }}>Description (Optional)</label>
                <textarea value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} rows="3" placeholder="Brief description of this plan"
                  style={{ width: '100%', padding: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-page)', border: '1px solid var(--border-light)', color: 'white', resize: 'vertical' }} />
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

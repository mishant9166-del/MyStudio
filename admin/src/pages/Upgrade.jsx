import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import './Upgrade.css';

const Upgrade = () => {
  const [searchParams] = useSearchParams();
  const userId = searchParams.get('uid');
  const userName = searchParams.get('name');
  const userEmail = searchParams.get('email');

  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [purchasedPlan, setPurchasedPlan] = useState(null);
  const [purchasing, setPurchasing] = useState(false);

  useEffect(() => {
    const fetchPlans = async () => {
      try {
        const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/plans');
        const data = await response.json();
        setPlans(data);
      } catch (err) {
        console.error("Failed to fetch plans", err);
      } finally {
        setLoading(false);
      }
    };
    fetchPlans();
  }, []);

  const handlePurchase = async (plan) => {
    // Fallback to a default user ID if they opened it directly in the browser
    const finalUserId = userId || 'TR-UW8MS2H'; 
    
    setPurchasing(true);
    try {
      const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: finalUserId,
          name: userName,
          email: userEmail,
          plan_name: plan.name,
          duration_days: plan.duration_days
        })
      });
      
      if (!response.ok) throw new Error("Purchase failed");
      
      setPurchasedPlan(plan.name);
    } catch (err) {
      console.error(err);
      alert("Failed to complete purchase. Please try again.");
    } finally {
      setPurchasing(false);
    }
  };

  if (purchasedPlan) {
    return (
      <div className="upgrade-container">
        <motion.div 
          className="success-box"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <CheckCircle size={64} className="success-icon" />
          <h2>Thank You, {userName || 'User'}!</h2>
          <p>You have successfully purchased the <strong>{purchasedPlan}</strong>.</p>
          <p className="sub-text">Please restart your MyStudio software to apply the new license.</p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="upgrade-container">
      <header className="upgrade-header">
        <h1 className="brand">MYSTUDIO</h1>
        <h2>Upgrade Your Experience</h2>
        
        {userName && (
          <div style={{ backgroundColor: 'var(--bg-card)', padding: '10px 20px', borderRadius: '8px', display: 'inline-block', marginBottom: '10px', border: '1px solid var(--border-light)' }}>
            <span style={{ color: 'var(--text-muted)' }}>Purchasing for: </span>
            <strong style={{ color: 'var(--primary)' }}>{userName}</strong> ({userEmail})
          </div>
        )}
        
        <p>Choose a subscription plan that fits your needs.</p>
      </header>

      {loading ? (
        <div className="loading-state">Loading available plans...</div>
      ) : (
        <div className="upgrade-grid">
          {plans.map((plan) => (
            <motion.div 
              key={plan._id} 
              className="upgrade-card"
              whileHover={{ y: -8, boxShadow: '0 20px 40px rgba(0,0,0,0.4)' }}
            >
              <h3 className="plan-title">{plan.name}</h3>
              <div className="plan-pricing">
                <span className="currency">₹</span>
                <span className="price">{plan.price}</span>
              </div>
              <p className="plan-billing">for {plan.duration_days} days</p>
              
              <p className="plan-description">{plan.description}</p>
              
              <button 
                className="btn-purchase" 
                onClick={() => handlePurchase(plan)}
                disabled={purchasing}
              >
                {purchasing ? 'Processing...' : 'Select Plan'}
              </button>
            </motion.div>
          ))}
          {plans.length === 0 && (
            <div style={{ color: 'var(--text-muted)' }}>No plans are currently available.</div>
          )}
        </div>
      )}
    </div>
  );
};

export default Upgrade;

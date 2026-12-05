import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Download, DollarSign, CheckCircle2, XCircle, Clock } from 'lucide-react';

export default function Payments() {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/transactions')
      .then(res => res.json())
      .then(data => {
        setPayments(data);
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  }, []);

  const totalRevenue = payments.filter(p => p.status === 'Success').reduce((acc, curr) => {
    const val = parseFloat(curr.amount.replace(/[^0-9.-]+/g,""));
    return acc + (isNaN(val) ? 0 : val);
  }, 0);

  const successful = payments.filter(p => p.status === 'Success').length;
  const refunds = payments.filter(p => p.status === 'Refunded').length;
  const pending = payments.filter(p => p.status === 'Pending').length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Payments</h1>
          <p className="page-subtitle">View all payments and transactions.</p>
        </div>
      </div>

      <div className="stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '24px', marginBottom: '32px' }}>
        <div className="glass-card" style={{ padding: '24px', borderTop: '4px solid var(--primary)' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Total Revenue</div>
          <div style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--primary)' }}>₹{totalRevenue.toLocaleString()}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>Live Calculation</div>
        </div>
        <div className="glass-card" style={{ padding: '24px', borderTop: '4px solid var(--success)' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Successful Payments</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{successful}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--success)' }}>Live Calculation</div>
        </div>
        <div className="glass-card" style={{ padding: '24px', borderTop: '4px solid var(--danger)' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Refunds</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{refunds}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--danger)' }}>Live Calculation</div>
        </div>
        <div className="glass-card" style={{ padding: '24px', borderTop: '4px solid var(--warning)' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', fontWeight: 600, marginBottom: '8px' }}>Pending Payments</div>
          <div style={{ fontSize: '2rem', fontWeight: 700 }}>{pending}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Live Calculation</div>
        </div>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input type="text" placeholder="Search transactions..." className="input-field" style={{ paddingLeft: '40px' }} />
          </div>
          <div className="flex-between gap-3">
            <select className="input-field" style={{ width: '130px' }}>
              <option>All Status</option>
              <option>Success</option>
              <option>Refunded</option>
              <option>Pending</option>
            </select>
            <select className="input-field" style={{ width: '130px' }}>
              <option>All Methods</option>
              <option>Razorpay</option>
              <option>UPI</option>
              <option>Wallet</option>
            </select>
            <button className="btn btn-secondary"><Download size={16}/> Export</button>
          </div>
        </div>
        
        <table>
          <thead>
            <tr>
              <th>Transaction ID</th>
              <th>User</th>
              <th>Amount</th>
              <th>Gateway</th>
              <th>Status</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
               <tr><td colSpan="6" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : payments.length === 0 ? (
               <tr><td colSpan="6" style={{ textAlign: 'center', padding: '20px' }}>No transactions found.</td></tr>
            ) : payments.map(trx => (
              <tr key={trx._id}>
                <td><span className="code-mono">{trx.transaction_id}</span></td>
                <td style={{ fontWeight: 500 }}>{trx.user_name}</td>
                <td>{trx.amount}</td>
                <td style={{ color: 'var(--text-muted)' }}>{trx.gateway}</td>
                <td>
                  <span className={`badge badge-${trx.status === 'Success' ? 'active' : trx.status === 'Refunded' ? 'blocked' : 'expired'}`}>
                    {trx.status === 'Success' && <CheckCircle2 size={12} style={{ marginRight: '4px' }} />}
                    {trx.status === 'Refunded' && <XCircle size={12} style={{ marginRight: '4px' }} />}
                    {trx.status === 'Pending' && <Clock size={12} style={{ marginRight: '4px' }} />}
                    {trx.status}
                  </span>
                </td>
                <td style={{ color: 'var(--text-muted)' }}>{new Date(trx.date).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}

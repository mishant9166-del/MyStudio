import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Download, MoreVertical, Ban, CheckCircle, Clock, AlertTriangle } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Link } from 'react-router-dom';

export default function Users() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState('one day');
  const [subscribing, setSubscribing] = useState(false);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');

  const filteredUsers = Array.isArray(users) ? users.filter(user => {
    const matchesSearch = (user.user_id || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
                          (user.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (user.email || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = filterStatus === 'All' || (user.status || 'Inactive') === filterStatus;
    return matchesSearch && matchesStatus;
  }) : [];

  const fetchUsers = () => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/users')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setUsers(data);
        } else {
          console.error('API Error:', data);
          setUsers([]);
        }
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleStatusChange = async (id, status) => {
    try {
      await fetch(`/api/users/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      fetchUsers();
      if (selectedUser && selectedUser._id === id) {
        setSelectedUser(prev => ({ ...prev, status }));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSubscribe = async () => {
    if (!selectedUser) return;
    setSubscribing(true);
    
    // Generate a random license key
    const licenseKey = 'TR-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    
    // Calculate expiry date
    const start = new Date();
    const expiry = new Date();
    if (selectedPlan === 'one day') {
      expiry.setDate(start.getDate() + 0);
    } else if (selectedPlan === 'montly pro') {
      expiry.setDate(start.getDate() + 29);
    }
    
    const payload = {
      license_key: licenseKey,
      user_name: selectedUser.name || selectedUser.email,
      user_email: selectedUser.email,
      user_id: selectedUser.user_id,
      plan: selectedPlan,
      status: 'Active',
      devices_allowed: 1,
      start_date: start.toISOString(),
      expiry_date: expiry.toISOString()
    };
    
    try {
      const res = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/licenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const newLicense = await res.json();
      
      setSelectedUser(prev => ({ ...prev, subscription: newLicense, plan: newLicense.plan }));
      fetchUsers();
    } catch (err) {
      console.error(err);
      alert('Error subscribing user');
    }
    setSubscribing(false);
  };

  const exportToPDF = () => {
    if (users.length === 0) {
      alert("No users to export.");
      return;
    }
    
    const doc = new jsPDF();
    doc.text("MyStudio Users List", 14, 15);
    
    const tableColumn = ["User ID", "Name", "Email", "Current Plan", "Status", "Joined Date"];
    const tableRows = [];
    
    filteredUsers.forEach(user => {
      const userData = [
        user.user_id || '',
        user.name || '',
        user.email || '',
        user.plan || '-',
        user.status || 'Inactive',
        new Date(user.createdAt).toLocaleDateString()
      ];
      tableRows.push(userData);
    });
    
    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 20,
    });
    
    doc.save("users_export.pdf");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Users</h1>
          <p className="page-subtitle">View and manage registered user profiles and their subscription plans.</p>
        </div>
        <Link to="/dashboard/licenses/add" className="btn btn-primary" style={{ textDecoration: 'none' }}>
          Add New User
        </Link>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input 
              type="text" 
              placeholder="Search users..." 
              className="input-field" 
              style={{ paddingLeft: '40px' }} 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex-between gap-3">
             <select 
                className="input-field" 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            <button className="btn btn-secondary" onClick={exportToPDF}><Download size={16}/> Export</button>
          </div>
        </div>
        
        <table>
          <thead>
            <tr>
              <th>User ID</th>
              <th>Name</th>
              <th>Email</th>
              <th>Current Plan</th>
              <th>Status</th>
              <th>Joined Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : filteredUsers.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px' }}>No users found.</td></tr>
            ) : filteredUsers.map(user => (
              <tr key={user._id} onClick={() => setSelectedUser(user)} style={{ cursor: 'pointer' }}>
                <td><span className="code-mono">{user.user_id}</span></td>
                <td style={{ fontWeight: 500 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>
                      {user.name ? user.name.charAt(0) : (user.email ? user.email.charAt(0).toUpperCase() : 'U')}
                    </div>
                    {user.name || user.email}
                  </div>
                </td>
                <td style={{ color: 'var(--text-muted)' }}>{user.email}</td>
                <td>{user.plan || '-'}</td>
                <td>
                  <span className={`badge badge-${(user.status || 'Inactive').toLowerCase().replace(' ', '-')}`}>
                    {user.status || 'Inactive'}
                  </span>
                </td>
                <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  {user.status === 'Active' ? (
                    <button onClick={() => handleStatusChange(user._id, 'Inactive')} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                      <Ban size={14} style={{ color: 'var(--danger)', marginRight: '6px' }} /> Block
                    </button>
                  ) : (
                    <button onClick={() => handleStatusChange(user._id, 'Active')} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                      <CheckCircle size={14} style={{ color: 'var(--success)', marginRight: '6px' }} /> Unblock
                    </button>
                  )}
                </td>
        
        
              </tr>
               ))}
          </tbody>
        </table>
        </div>

      {selectedUser && (
        <div className="modal-overlay" onClick={() => setSelectedUser(null)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-card"
            style={{ width: '500px', padding: '30px', background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}
          >
            <h2 style={{ marginBottom: '20px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px' }}>User Details</h2>
            <div style={{ marginBottom: '20px', lineHeight: '1.6' }}>
              <p><strong>Name:</strong> {selectedUser.name || 'N/A'}</p>
              <p><strong>Email:</strong> {selectedUser.email || 'N/A'}</p>
              <p><strong>Phone:</strong> {selectedUser.phone || 'N/A'}</p>
              <p><strong>User ID:</strong> <span className="code-mono" style={{ padding: '2px 6px', background: 'var(--bg-page)', borderRadius: '4px' }}>{selectedUser.user_id}</span></p>
              <p><strong>Account Status:</strong> <span style={{ color: selectedUser.status === 'Active' ? 'var(--success)' : 'var(--danger)' }}>{selectedUser.status}</span></p>
              <p><strong>Joined:</strong> {new Date(selectedUser.createdAt).toLocaleString()}</p>
            </div>

            <h3 style={{ marginBottom: '15px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px' }}>Subscription Details</h3>
            {selectedUser.subscription ? (
              <div style={{ lineHeight: '1.6' }}>
                <p><strong>Plan:</strong> <span style={{ color: 'var(--primary)', fontWeight: '600' }}>{selectedUser.subscription.plan}</span></p>
                <p><strong>License Key:</strong> <span className="code-mono" style={{ padding: '2px 6px', background: 'var(--bg-page)', borderRadius: '4px' }}>{selectedUser.subscription.license_key || 'N/A'}</span></p>
                <p><strong>Subscription Status:</strong> {selectedUser.subscription.status}</p>
                {/* <p><strong>Devices Connected:</strong> {selectedUser.subscription.devices_connected} / {selectedUser.subscription.devices_allowed}</p> */}
                <p><strong>Start Date:</strong> {new Date(selectedUser.subscription.start_date).toLocaleDateString()}</p>
                {selectedUser.subscription.expiry_date && <p><strong>Expiry Date:</strong> {new Date(selectedUser.subscription.expiry_date).toLocaleDateString()}</p>}
                
                {selectedUser.subscription.status === 'Expired' && (
                  <div style={{ marginTop: '20px' }}>
                    <p style={{ color: 'var(--warning)', marginBottom: '10px', fontWeight: '500' }}>This subscription has expired. You can assign a new plan below:</p>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', background: 'var(--bg-page)', padding: '15px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
                      <select 
                        value={selectedPlan} 
                        onChange={e => setSelectedPlan(e.target.value)}
                        className="input-field"
                        style={{ flex: 1 }}
                      >
                        <option value="one day">One Day</option>
                        <option value="montly pro">Monthly Pro</option>
                      </select>
                      <button 
                        className="btn btn-primary" 
                        onClick={handleSubscribe} 
                        disabled={subscribing}
                      >
                        {subscribing ? 'Assigning...' : 'Assign New Plan'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <p style={{ color: 'var(--text-muted)', marginBottom: '15px' }}>No active subscription found for this user.</p>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', background: 'var(--bg-page)', padding: '15px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
                  <select 
                    value={selectedPlan} 
                    onChange={e => setSelectedPlan(e.target.value)}
                    className="input-field"
                    style={{ flex: 1 }}
                  >
                    <option value="one day">One Day</option>
                    <option value="montly pro">Monthly Pro</option>
                  </select>
                  <button 
                    className="btn btn-primary" 
                    onClick={handleSubscribe} 
                    disabled={subscribing}
                  >
                    {subscribing ? 'Subscribing...' : 'Add Subscription'}
                  </button>
                </div>
              </div>
            )}

            <div style={{ marginTop: '30px', textAlign: 'right' }}>
              <button className="btn btn-secondary" onClick={() => setSelectedUser(null)}>Close</button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

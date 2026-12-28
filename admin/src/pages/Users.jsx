import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Download, MoreVertical, Ban, CheckCircle, Clock, AlertTriangle, Trash2 } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';

export default function Users() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [plans, setPlans] = useState([]);
  const [userToDelete, setUserToDelete] = useState(null);
  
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
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/users')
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
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/plans')
      .then(res => res.json())
      .then(data => {
        // Users can have User Plan or Admin Panel (maybe Business Plans shouldn't show here)
        const userPlans = data.filter(p => p.plan_type !== 'Business Plan');
        setPlans(userPlans);
        if (userPlans.length > 0) setSelectedPlan(userPlans[0].name);
      })
      .catch(console.error);
  }, []);

  const handleStatusChange = async (id, status) => {
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      await fetch(`${baseUrl}/api/users/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      fetchUsers();
      if (selectedUser && selectedUser._id === id) {
        setSelectedUser(prev => ({ ...prev, status }));
      }
      await fetchUsers();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteUser = async () => {
    if (!userToDelete) return;
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${baseUrl}/api/users/${userToDelete._id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete user');
      toast.success('User and linked licenses deleted.');
      setUserToDelete(null);
      fetchUsers();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteLicense = async (licenseId) => {
    if (!window.confirm('Are you sure you want to delete this active license?')) return;
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${baseUrl}/api/licenses/${licenseId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete license');
      toast.success('License deleted successfully.');
      fetchUsers();
      // Optionally close the modal or let it refresh
      setSelectedUser(null); 
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleSubscribe = async () => {
    if (!selectedUser || !selectedPlan) return;
    setSubscribing(true);
    
    const planObj = plans.find(p => p.name === selectedPlan);
    const devicesAllowed = planObj ? (planObj.no_of_devices || 1) : 1;
    const durationDays = planObj ? (planObj.duration_days || 30) : 30;
    
    // Generate a random license key
    const licenseKey = 'TR-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    
    // Calculate expiry date
    const start = new Date();
    const expiry = new Date();
    expiry.setDate(start.getDate() + durationDays);
    
    const payload = {
      license_key: licenseKey,
      user_name: selectedUser.name || selectedUser.email,
      user_email: selectedUser.email,
      user_id: selectedUser.user_id,
      plan: selectedPlan,
      status: 'Active',
      devices_allowed: devicesAllowed,
      start_date: start.toISOString(),
      expiry_date: expiry.toISOString()
    };
    
    try {
      const res = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/licenses', {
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
              <th>Devices</th>
              <th>Joined Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : filteredUsers.length === 0 ? (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>No users found.</td></tr>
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
                <td>
                  <span style={{ fontWeight: '500' }}>{user.devices_connected || 0}</span>
                  <span style={{ color: 'var(--text-muted)' }}> / {user.total_devices_allowed || 0}</span>
                </td>
                <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {user.status === 'Active' ? (
                      <button onClick={() => handleStatusChange(user._id, 'Inactive')} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                        <Ban size={14} style={{ color: 'var(--danger)', marginRight: '6px' }} /> Block
                      </button>
                    ) : (
                      <button onClick={() => handleStatusChange(user._id, 'Active')} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                        <CheckCircle size={14} style={{ color: 'var(--success)', marginRight: '6px' }} /> Unblock
                      </button>
                    )}
                    <button onClick={() => setUserToDelete(user)} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                      <Trash2 size={14} style={{ color: 'var(--danger)' }} />
                    </button>
                  </div>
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

            <h3 style={{ fontSize: '1.1rem', marginBottom: '15px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              Subscription Details
              {selectedUser.allSubscriptions && selectedUser.allSubscriptions.length > 0 && (
                <span className="badge badge-primary" style={{ fontSize: '0.85rem' }}>
                  Total Devices Allowed: {selectedUser.allSubscriptions.filter(sub => (sub.computedStatus || sub.status || 'Active') === 'Active').reduce((sum, sub) => sum + (sub.devices_allowed || 1), 0)}
                </span>
              )}
            </h3>

            {selectedUser.allSubscriptions && selectedUser.allSubscriptions.length > 0 ? (
              <div style={{ marginBottom: '20px', background: 'var(--bg-page)', padding: '15px', borderRadius: 'var(--radius-md)' }}>
                {selectedUser.allSubscriptions.map((sub, idx) => (
                  <div key={sub._id} style={{ position: 'relative', marginBottom: idx === selectedUser.allSubscriptions.length - 1 ? 0 : '15px', paddingBottom: idx === selectedUser.allSubscriptions.length - 1 ? 0 : '15px', borderBottom: idx === selectedUser.allSubscriptions.length - 1 ? 'none' : '1px solid var(--border-light)' }}>
                    <div style={{ position: 'absolute', top: 0, right: 0 }}>
                      <button onClick={() => handleDeleteLicense(sub._id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: '5px' }} title="Delete License">
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <p style={{ margin: '0 0 5px 0', fontWeight: 'bold' }}>{sub.plan} <span className={`badge badge-${(sub.computedStatus || sub.status || 'Active').toLowerCase().replace(' ', '-')}`}>{sub.computedStatus || sub.status || 'Active'}</span></p>
                    <p style={{ margin: '0 0 5px 0', fontSize: '0.9rem', color: 'var(--text-muted)' }}>Key: <span className="code-mono">{sub.license_key}</span></p>
                    <p style={{ margin: '0 0 5px 0', fontSize: '0.9rem', color: 'var(--text-muted)' }}>Devices Allowed: {sub.devices_allowed || 1}</p>
                    <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted)' }}>Expires: {sub.expiry_date ? new Date(sub.expiry_date).toLocaleDateString() : 'Lifetime'}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ marginBottom: '20px', color: 'var(--text-muted)' }}>
                No active subscriptions found for this user.
              </div>
            )}
            
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', background: 'var(--bg-page)', padding: '15px', borderRadius: 'var(--radius-md)' }}>
              <select 
                value={selectedPlan} 
                onChange={e => setSelectedPlan(e.target.value)}
                className="input-field"
                style={{ flex: 1 }}
              >
                {plans.length === 0 ? (
                  <option value="">No user plans available</option>
                ) : (
                  plans.map(p => (
                    <option key={p._id} value={p.name}>{p.name}</option>
                  ))
                )}
              </select>
              <button 
                className="btn btn-primary" 
                onClick={handleSubscribe} 
                disabled={subscribing || plans.length === 0}
              >
                {subscribing ? 'Adding...' : 'Add Subscription'}
              </button>
            </div>

            <div style={{ marginTop: '30px', textAlign: 'right' }}>
              <button className="btn btn-secondary" onClick={() => setSelectedUser(null)}>Close</button>
            </div>
          </motion.div>
        </div>
      )}

      {userToDelete && (
        <div className="modal-overlay" onClick={() => setUserToDelete(null)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-card"
            style={{ width: '500px', padding: '30px', background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', color: 'var(--danger)' }}>
              <AlertTriangle size={24} />
              <h2 style={{ margin: 0 }}>Delete User</h2>
            </div>
            
            <p style={{ marginBottom: '20px', color: 'var(--text-main)', fontSize: '1.05rem' }}>
              Are you sure you want to delete <strong>{userToDelete.name || userToDelete.email}</strong>?
            </p>
            
            <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid rgba(239, 68, 68, 0.2)', marginBottom: '24px' }}>
              <p style={{ margin: '0 0 10px 0', fontWeight: 'bold', color: 'var(--danger)' }}>Warning: This action is irreversible.</p>
              <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--text-muted)' }}>
                <li>Their account will be permanently deleted.</li>
                <li>All linked licenses will be destroyed:
                  {userToDelete.allSubscriptions && userToDelete.allSubscriptions.length > 0 ? (
                    <ul style={{ marginTop: '8px', marginBottom: 0, paddingLeft: '20px', listStyleType: 'circle' }}>
                      {userToDelete.allSubscriptions.map(sub => (
                        <li key={sub._id}>
                          <strong>{sub.plan}</strong> ({sub.license_key}) - <span style={{ fontWeight: 500, color: sub.computedStatus === 'Active' ? 'var(--success)' : 'var(--danger)' }}>{sub.computedStatus}</span> - Expires: {sub.expiry_date ? new Date(sub.expiry_date).toLocaleDateString() : 'Lifetime'}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span style={{ fontStyle: 'italic', marginLeft: '8px' }}>No active licenses found.</span>
                  )}
                </li>
                <li>Registered devices will be disconnected.</li>
              </ul>
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button className="btn btn-secondary" onClick={() => setUserToDelete(null)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: 'var(--danger)' }} onClick={handleDeleteUser}>
                Confirm Delete
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

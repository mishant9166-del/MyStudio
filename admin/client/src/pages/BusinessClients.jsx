import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Download, Trash2, Ban, CheckCircle, Briefcase, Plus, AlertTriangle } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toast } from 'react-hot-toast';
import { Link } from 'react-router-dom';

export default function BusinessClients() {
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [clientToDelete, setClientToDelete] = useState(null);
  const [selectedClient, setSelectedClient] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [plans, setPlans] = useState([]);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');

  const filteredClients = Array.isArray(clients) ? clients.filter(c => {
    const matchesSearch = (c.client_id || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
                          (c.company_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (c.email || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = filterStatus === 'All' || (c.status || 'Active') === filterStatus;
    return matchesSearch && matchesStatus;
  }) : [];

  const fetchClients = () => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/business-clients')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setClients(data);
        } else {
          setClients([]);
        }
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchClients();
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/plans')
      .then(res => res.json())
      .then(data => {
        const busPlans = data.filter(p => p.plan_type === 'Business Plan');
        setPlans(busPlans);
        if (busPlans.length > 0) setSelectedPlan(busPlans[0].name);
      })
      .catch(console.error);
  }, []);

  const handleStatusChange = async (id, status) => {
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      await fetch(`${baseUrl}/api/business-clients/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      fetchClients();
      toast.success(`Client ${status === 'Active' ? 'Activated' : 'Blocked'}`);
    } catch (err) {
      console.error(err);
      toast.error('Failed to update status');
    }
  };

  const handleDeleteClient = async () => {
    if (!clientToDelete) return;
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${baseUrl}/api/business-clients/${clientToDelete._id}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Failed to delete client');
      fetchClients();
      toast.success('Client deleted');
      setClientToDelete(null);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Failed to delete client');
    }
  };

  const handleDeleteLicense = async (licenseId) => {
    if (!window.confirm('Are you sure you want to delete this active license?')) return;
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${baseUrl}/api/licenses/${licenseId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete license');
      toast.success('License deleted successfully.');
      fetchClients();
      // Optionally close the modal or let it refresh
      setSelectedClient(null); 
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleSubscribe = async () => {
    if (!selectedClient || !selectedPlan) return;
    setSubscribing(true);
    
    const planObj = plans.find(p => p.name === selectedPlan);
    const devicesAllowed = planObj ? planObj.no_of_devices : 1;
    const durationDays = planObj ? (planObj.duration_days || 365) : 365;

    const licenseKey = 'TR-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    
    const start = new Date();
    const expiry = new Date();
    expiry.setDate(start.getDate() + durationDays);
    
    const payload = {
      license_key: licenseKey,
      user_name: selectedClient.company_name || selectedClient.contact_name,
      user_email: selectedClient.email,
      user_id: selectedClient.client_id,
      plan: selectedPlan,
      status: 'Active',
      devices_allowed: devicesAllowed,
      start_date: start.toISOString(),
      expiry_date: expiry.toISOString()
    };
    
    try {
      const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${baseUrl}/api/licenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Failed to create subscription');
      const newLicense = await res.json();
      
      setSelectedClient(prev => ({ 
        ...prev, 
        allSubscriptions: [...(prev.allSubscriptions || []), newLicense]
      }));
      fetchClients();
      toast.success('Subscription added successfully');
    } catch (err) {
      console.error(err);
      toast.error('Error adding subscription');
    }
    setSubscribing(false);
  };

  const exportToPDF = () => {
    if (clients.length === 0) {
      alert("No clients to export.");
      return;
    }
    
    const doc = new jsPDF();
    doc.text("MyStudio Business Clients List", 14, 15);
    
    const tableColumn = ["Client ID", "Company Name", "Contact", "Email", "Status", "Added Date"];
    const tableRows = [];
    
    filteredClients.forEach(c => {
      const cData = [
        c.client_id || '',
        c.company_name || '',
        c.contact_name || '',
        c.email || '',
        c.status || 'Active',
        new Date(c.createdAt).toLocaleDateString()
      ];
      tableRows.push(cData);
    });
    
    autoTable(doc, {
      head: [tableColumn],
      body: tableRows,
      startY: 20,
    });
    
    doc.save("business_clients_export.pdf");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Business Clients</h1>
          <p className="page-subtitle">View and manage your business/enterprise clients.</p>
        </div>
        <Link to="/dashboard/licenses/add" state={{ tab: 'business' }} className="btn btn-primary" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center' }}>
          <Plus size={16} style={{marginRight: '6px'}}/> Add Business Client
        </Link>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input 
              type="text" 
              placeholder="Search clients..." 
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
              <th>Client ID</th>
              <th>Company Name</th>
              <th>Contact Name</th>
              <th>Email</th>
              <th>Status</th>
              <th>Devices</th>
              <th>Added Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : filteredClients.length === 0 ? (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: '20px' }}>No clients found.</td></tr>
            ) : filteredClients.map(c => (
              <tr key={c._id} onClick={() => setSelectedClient(c)} style={{ cursor: 'pointer' }}>
                <td><span className="code-mono">{c.client_id}</span></td>
                <td style={{ fontWeight: 500 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>
                      {c.company_name ? c.company_name.charAt(0).toUpperCase() : 'B'}
                    </div>
                    {c.company_name}
                  </div>
                </td>
                <td style={{ color: 'var(--text-muted)' }}>{c.contact_name || '-'}</td>
                <td style={{ color: 'var(--text-muted)' }}>{c.email || '-'}</td>
                <td>
                  <span className={`badge badge-${(c.status || 'Active').toLowerCase().replace(' ', '-')}`}>
                    {c.status || 'Active'}
                  </span>
                </td>
                <td>
                  <span style={{ fontWeight: '500' }}>{c.devices_connected || 0}</span>
                  <span style={{ color: 'var(--text-muted)' }}> / {c.total_devices_allowed || 0}</span>
                </td>
                <td>{new Date(c.createdAt).toLocaleDateString()}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {c.status === 'Active' ? (
                      <button onClick={() => handleStatusChange(c._id, 'Inactive')} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                        <Ban size={14} style={{ color: 'var(--danger)', marginRight: '6px' }} /> Block
                      </button>
                    ) : (
                      <button onClick={() => handleStatusChange(c._id, 'Active')} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                        <CheckCircle size={14} style={{ color: 'var(--success)', marginRight: '6px' }} /> Unblock
                      </button>
                    )}
                    <button onClick={() => setClientToDelete(c)} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem' }}>
                      <Trash2 size={14} style={{ color: 'var(--danger)' }} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedClient && (
        <div className="modal-overlay" onClick={() => setSelectedClient(null)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-card"
            style={{ width: '500px', padding: '30px', background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}
          >
            <h2 style={{ marginBottom: '20px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px' }}>Business Client Details</h2>
            <div style={{ marginBottom: '20px', lineHeight: '1.6' }}>
              <p style={{ margin: '5px 0' }}><strong>Company Name:</strong> {selectedClient.company_name}</p>
              <p style={{ margin: '5px 0' }}><strong>Contact Name:</strong> {selectedClient.contact_name || 'N/A'}</p>
              <p style={{ margin: '5px 0' }}><strong>Email:</strong> {selectedClient.email || 'N/A'}</p>
              <p style={{ margin: '5px 0' }}><strong>Phone:</strong> {selectedClient.phone || 'N/A'}</p>
              <p style={{ margin: '5px 0' }}><strong>Client ID:</strong> <span className="code-mono">{selectedClient.client_id}</span></p>
              <p style={{ margin: '5px 0' }}>
                <strong>Account Status:</strong> 
                <span style={{ color: selectedClient.status === 'Inactive' ? 'var(--danger)' : 'var(--success)', marginLeft: '8px' }}>
                  {selectedClient.status || 'Active'}
                </span>
              </p>
              <p style={{ margin: '5px 0' }}><strong>Joined:</strong> {new Date(selectedClient.createdAt).toLocaleString()}</p>
            </div>
            
            <h3 style={{ fontSize: '1.1rem', marginBottom: '15px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              Subscription Details
              {selectedClient.allSubscriptions && selectedClient.allSubscriptions.length > 0 && (
                <span className="badge badge-primary" style={{ fontSize: '0.85rem' }}>
                  Total Devices Allowed: {selectedClient.allSubscriptions.filter(sub => (sub.computedStatus || sub.status || 'Active') === 'Active').reduce((sum, sub) => sum + (sub.devices_allowed || 1), 0)}
                </span>
              )}
            </h3>
            
            {selectedClient.allSubscriptions && selectedClient.allSubscriptions.length > 0 ? (
              <div style={{ marginBottom: '20px', background: 'var(--bg-page)', padding: '15px', borderRadius: 'var(--radius-md)' }}>
                {selectedClient.allSubscriptions.map((sub, idx) => (
                  <div key={sub._id} style={{ position: 'relative', marginBottom: idx === selectedClient.allSubscriptions.length - 1 ? 0 : '15px', paddingBottom: idx === selectedClient.allSubscriptions.length - 1 ? 0 : '15px', borderBottom: idx === selectedClient.allSubscriptions.length - 1 ? 'none' : '1px solid var(--border-light)' }}>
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
                No active subscriptions found for this client.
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
                  <option value="">No business plans available</option>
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
              <button className="btn btn-secondary" onClick={() => setSelectedClient(null)}>Close</button>
            </div>
          </motion.div>
        </div>
      )}

      {clientToDelete && (
        <div className="modal-overlay" onClick={() => setClientToDelete(null)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-card"
            style={{ width: '500px', padding: '30px', background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px', color: 'var(--danger)' }}>
              <AlertTriangle size={24} />
              <h2 style={{ margin: 0 }}>Delete Business Client</h2>
            </div>
            
            <p style={{ marginBottom: '20px', color: 'var(--text-main)', fontSize: '1.05rem' }}>
              Are you sure you want to delete <strong>{clientToDelete.company_name}</strong>?
            </p>
            
            <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '16px', borderRadius: 'var(--radius-md)', border: '1px solid rgba(239, 68, 68, 0.2)', marginBottom: '24px' }}>
              <p style={{ margin: '0 0 10px 0', fontWeight: 'bold', color: 'var(--danger)' }}>Warning: This action is irreversible.</p>
              <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--text-muted)' }}>
                <li>The Business Client profile will be permanently deleted.</li>
                <li>The associated User account ({clientToDelete.contact_name}) will be destroyed.</li>
                <li>All linked Business Licenses will be removed.</li>
              </ul>
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button className="btn btn-secondary" onClick={() => setClientToDelete(null)}>Cancel</button>
              <button className="btn btn-primary" style={{ background: 'var(--danger)' }} onClick={handleDeleteClient}>
                Confirm Delete
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

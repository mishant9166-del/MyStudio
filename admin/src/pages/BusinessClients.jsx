import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Download, Trash2, Ban, CheckCircle, Plus, Edit2, Copy, KeyRound, MoreVertical } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toast } from 'react-hot-toast';
import './BusinessClients.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

const emptyBizForm = {
  company_name: '',
  contact_name: '',
  email: '',
  phone: '',
  address: '',
  gst_number: '',
  plan: 'Trial',
  seats: 5,
  employee_limit: 10,
  devices_per_seat: 2,
  features: 'Recording, Streaming',
  price: 0,
  start_date: new Date().toISOString().split('T')[0],
  expiry_date: '',
};

export default function BusinessClients() {
  const [clients, setClients] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [openMenuId, setOpenMenuId] = useState(null);

  const [bizModalOpen, setBizModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [bizForm, setBizForm] = useState(emptyBizForm);
  const [saving, setSaving] = useState(false);

  const [tempPasswordModal, setTempPasswordModal] = useState(null);
  const [clientToReset, setClientToReset] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [clientToDelete, setClientToDelete] = useState(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  const fetchClients = () => {
    fetch(`${API_BASE}/api/business-clients`)
      .then((res) => res.json())
      .then((data) => {
        setClients(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    fetchClients();
    fetch(`${API_BASE}/api/plans`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setPlans(data.filter((p) => p.plan_type === 'Business Plan'));
        }
      })
      .catch(console.error);
  }, []);

  const filteredClients = clients.filter((c) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (c.client_id || '').toLowerCase().includes(q) ||
      (c.company_name || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q);
    const effectiveStatus = c.expired ? 'Expired' : (c.status || 'Active');
    const matchesStatus = filterStatus === 'All' || effectiveStatus === filterStatus;
    return matchesSearch && matchesStatus;
  });

  const openCreateModal = () => {
    setEditingClient(null);
    setBizForm(emptyBizForm);
    setBizModalOpen(true);
  };

  const openEditModal = (c) => {
    setOpenMenuId(null);
    setEditingClient(c);
    setBizForm({
      company_name: c.company_name || '',
      contact_name: c.contact_name || '',
      email: c.email || '',
      phone: c.phone || '',
      address: c.address || '',
      gst_number: c.gst_number || '',
      plan: c.plan || 'Trial',
      seats: c.seats || 5,
      employee_limit: c.employee_limit || 10,
      devices_per_seat: c.devices_per_seat || 2,
      features: Array.isArray(c.features) ? c.features.join(', ') : '',
      price: c.price || 0,
      start_date: c.start_date ? new Date(c.start_date).toISOString().split('T')[0] : '',
      expiry_date: c.expiry_date ? new Date(c.expiry_date).toISOString().split('T')[0] : '',
    });
    setBizModalOpen(true);
  };

  const handlePlanSelect = (planName) => {
    const found = plans.find((p) => p.name === planName);
    if (!found) {
      setBizForm((prev) => ({ ...prev, plan: planName }));
      return;
    }
    const start = bizForm.start_date || new Date().toISOString().split('T')[0];
    const exp = new Date(start);
    exp.setDate(exp.getDate() + (found.duration_days || 30));
    setBizForm((prev) => ({
      ...prev,
      plan: found.name,
      seats: found.seats || 5,
      employee_limit: found.employee_limit || 10,
      devices_per_seat: found.devices_per_seat || 2,
      features: Array.isArray(found.features) ? found.features.join(', ') : '',
      price: found.price || 0,
      expiry_date: exp.toISOString().split('T')[0],
    }));
  };

  const handleSaveBusiness = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...bizForm,
        seats: Number(bizForm.seats) || 5,
        employee_limit: Number(bizForm.employee_limit) || 10,
        devices_per_seat: Number(bizForm.devices_per_seat) || 2,
        price: Number(bizForm.price) || 0,
        features: String(bizForm.features || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };

      const url = editingClient
        ? `${API_BASE}/api/business-clients/${editingClient._id}`
        : `${API_BASE}/api/business-clients`;
      const method = editingClient ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save business');

      setBizModalOpen(false);
      fetchClients();
      if (!editingClient && json.temp_password) {
        setTempPasswordModal({
          company_name: json.company_name,
          email: json.email,
          temp_password: json.temp_password,
        });
      } else {
        toast.success('Business updated');
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    setOpenMenuId(null);
    try {
      const res = await fetch(`${API_BASE}/api/business-clients/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update status');
      fetchClients();
      toast.success(`Business ${status}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openDeleteModal = (c) => {
    setOpenMenuId(null);
    setDeleteConfirmText('');
    setClientToDelete(c);
  };

  const openResetModal = (c) => {
    setOpenMenuId(null);
    setClientToReset(c);
  };

  const handleResetOwnerPassword = async () => {
    if (!clientToReset) return;
    setResetting(true);
    try {
      const res = await fetch(`${API_BASE}/api/business-clients/${clientToReset._id}/reset-password`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.temp_password) throw new Error(json.error || 'Failed to reset password');
      setClientToReset(null);
      setTempPasswordModal({
        title: 'Owner Password Reset (Shown Once)',
        company_name: json.company_name || clientToReset.company_name,
        email: json.email || clientToReset.email,
        temp_password: json.temp_password,
      });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setResetting(false);
    }
  };

  const handleDeleteClient = async () => {
    if (!clientToDelete) return;
    if (deleteConfirmText.trim() !== clientToDelete.company_name) {
      toast.error('Please type the exact company name to confirm deletion.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/business-clients/${clientToDelete._id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete business');
      fetchClients();
      toast.success('Business deleted');
      setClientToDelete(null);
      setDeleteConfirmText('');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const exportToPDF = () => {
    if (!filteredClients.length) return toast.error('No clients to export.');
    const doc = new jsPDF();
    doc.text('MyStudio Business Clients', 14, 15);
    autoTable(doc, {
      head: [['ID', 'Company', 'Owner', 'Email', 'Plan', 'Customer Seats', 'Employees', 'Status']],
      body: filteredClients.map((c) => [
        c.client_id || '',
        c.company_name || '',
        c.contact_name || '',
        c.email || '',
        c.plan || 'Trial',
        `${c.seats_used || 0}/${c.seats || 5}`,
        `${c.employees_count || 0}/${c.employee_limit || 10}`,
        c.expired ? 'Expired' : (c.status || 'Active'),
      ]),
      startY: 20,
    });
    doc.save('business_clients_export.pdf');
  };

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="header-section" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 className="page-title">Businesses & Plans</h1>
          <p className="page-subtitle">Create businesses, assign plans/seats, and control access.</p>
        </div>
        <button type="button" onClick={openCreateModal} className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Plus size={16} /> Add Business
        </button>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '16px', flexWrap: 'wrap', gap: 12 }}>
          <div className="search-box" style={{ flex: '1 1 200px', maxWidth: 320 }}>
            <Search size={18} className="search-icon" />
            <input
              type="text"
              placeholder="Search businesses..."
              className="input-field"
              style={{ paddingLeft: '40px' }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex-between gap-3" style={{ flexWrap: 'wrap' }}>
            <select className="input-field" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Suspended">Suspended</option>
              <option value="Expired">Expired</option>
            </select>
            <button type="button" className="btn btn-secondary" onClick={exportToPDF}>
              <Download size={16} /> Export
            </button>
          </div>
        </div>

        {/* 320-1023px: Cards View */}
        <div className="biz-cards-view">
          {loading ? (
            <div style={{ padding: 20, textAlign: 'center' }}>Loading...</div>
          ) : filteredClients.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center' }}>No businesses found.</div>
          ) : (
            <div className="biz-card-grid">
              {filteredClients.map((c) => {
                const statusLabel = c.expired ? 'Expired' : (c.status || 'Active');
                return (
                  <div key={c._id} className="biz-item-card">
                    <div className="biz-item-head">
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>{c.company_name}</div>
                        <div className="code-mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.client_id}</div>
                      </div>
                      <span className={`badge badge-${statusLabel.toLowerCase()}`}>{statusLabel}</span>
                    </div>
                    <div className="biz-item-meta">
                      <div><strong>Owner</strong>{c.contact_name || '-'}</div>
                      <div><strong>Email</strong><span style={{ wordBreak: 'break-all' }}>{c.email || '-'}</span></div>
                      <div><strong>Plan</strong>{c.plan || 'Trial'}</div>
                      <div><strong>Price</strong>₹{c.price || 0}</div>
                      <div><strong>Customer Seats</strong>{c.seats_used || 0} / {c.seats || 5} ({c.devices_per_seat || 2} dev/seat)</div>
                      <div><strong>Employees</strong>{c.employees_count || 0} / {c.employee_limit || 10}</div>
                      <div><strong>Expiry</strong>{c.expiry_date ? new Date(c.expiry_date).toLocaleDateString() : 'No expiry'}</div>
                    </div>
                    <div className="biz-item-actions">
                      <button type="button" onClick={() => openEditModal(c)} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                        <Edit2 size={13} /> Edit / Plan
                      </button>
                      <button type="button" onClick={() => openResetModal(c)} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                        <KeyRound size={13} /> Reset owner password
                      </button>
                      {c.status === 'Active' ? (
                        <button type="button" onClick={() => handleStatusChange(c._id, 'Suspended')} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                          <Ban size={13} style={{ color: 'var(--danger)' }} /> Suspend
                        </button>
                      ) : (
                        <button type="button" onClick={() => handleStatusChange(c._id, 'Active')} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                          <CheckCircle size={13} style={{ color: 'var(--success)' }} /> Reactivate
                        </button>
                      )}
                      <button type="button" onClick={() => openDeleteModal(c)} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                        <Trash2 size={13} style={{ color: 'var(--danger)' }} /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 1024+: Table View (compact Actions menu at 1024-1439, inline buttons at 1440+) */}
        <div className="biz-table-view">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Company</th>
                <th>Owner</th>
                <th>Plan</th>
                <th>Seats / Emps</th>
                <th>Price</th>
                <th>Expiry</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="9" style={{ textAlign: 'center', padding: 20 }}>Loading...</td></tr>
              ) : filteredClients.length === 0 ? (
                <tr><td colSpan="9" style={{ textAlign: 'center', padding: 20 }}>No businesses found.</td></tr>
              ) : filteredClients.map((c) => {
                const statusLabel = c.expired ? 'Expired' : (c.status || 'Active');
                return (
                  <tr key={c._id}>
                    <td><span className="code-mono">{c.client_id}</span></td>
                    <td style={{ fontWeight: 600 }}>{c.company_name}</td>
                    <td>
                      <div>{c.contact_name || '-'}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.email}</div>
                    </td>
                    <td>{c.plan || 'Trial'}</td>
                    <td>
                      <div>{c.seats_used || 0}/{c.seats || 5} seats ({c.devices_per_seat || 2} dev/seat)</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{c.employees_count || 0}/{c.employee_limit || 10} employees</div>
                    </td>
                    <td>₹{c.price || 0}</td>
                    <td>{c.expiry_date ? new Date(c.expiry_date).toLocaleDateString() : 'No expiry'}</td>
                    <td>
                      <span className={`badge badge-${statusLabel.toLowerCase()}`}>{statusLabel}</span>
                    </td>
                    <td>
                      <div className="biz-inline-actions">
                        <button type="button" onClick={() => openEditModal(c)} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                          <Edit2 size={13} /> Edit / Plan
                        </button>
                        <button type="button" onClick={() => openResetModal(c)} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                          <KeyRound size={13} /> Reset owner password
                        </button>
                        {c.status === 'Active' ? (
                          <button type="button" onClick={() => handleStatusChange(c._id, 'Suspended')} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                            <Ban size={13} style={{ color: 'var(--danger)' }} /> Suspend
                          </button>
                        ) : (
                          <button type="button" onClick={() => handleStatusChange(c._id, 'Active')} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }}>
                            <CheckCircle size={13} style={{ color: 'var(--success)' }} /> Reactivate
                          </button>
                        )}
                        <button type="button" onClick={() => openDeleteModal(c)} className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }} aria-label={`Delete ${c.company_name}`}>
                          <Trash2 size={13} style={{ color: 'var(--danger)' }} />
                        </button>
                      </div>

                      <div className="biz-compact-actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '6px 8px' }}
                          aria-label={`Actions for ${c.company_name}`}
                          onClick={() => setOpenMenuId(openMenuId === c._id ? null : c._id)}
                        >
                          <MoreVertical size={15} />
                        </button>
                        {openMenuId === c._id && (
                          <div className="biz-dropdown-menu">
                            <button type="button" onClick={() => openEditModal(c)} className="biz-dropdown-item">
                              <Edit2 size={13} /> Edit / Plan
                            </button>
                            <button type="button" onClick={() => openResetModal(c)} className="biz-dropdown-item">
                              <KeyRound size={13} /> Reset owner password
                            </button>
                            {c.status === 'Active' ? (
                              <button type="button" onClick={() => handleStatusChange(c._id, 'Suspended')} className="biz-dropdown-item">
                                <Ban size={13} style={{ color: 'var(--danger)' }} /> Suspend
                              </button>
                            ) : (
                              <button type="button" onClick={() => handleStatusChange(c._id, 'Active')} className="biz-dropdown-item">
                                <CheckCircle size={13} style={{ color: 'var(--success)' }} /> Reactivate
                              </button>
                            )}
                            <button type="button" onClick={() => openDeleteModal(c)} className="biz-dropdown-item" style={{ color: 'var(--danger)' }}>
                              <Trash2 size={13} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Business Modal */}
      {bizModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSaveBusiness} style={{ width: '100%', maxWidth: 580, maxHeight: '90vh', overflowY: 'auto', background: '#fff', borderRadius: 16, padding: 24, display: 'grid', gap: 12 }}>
            <h2 style={{ margin: 0 }}>{editingClient ? 'Edit Business & Plan' : 'Create Business'}</h2>
            {editingClient && (
              <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
                A temporary password is shown once after creating the business.
              </p>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Company Name *</label>
                <input className="input-field" required value={bizForm.company_name} onChange={(e) => setBizForm({ ...bizForm, company_name: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Owner Name *</label>
                <input className="input-field" required value={bizForm.contact_name} onChange={(e) => setBizForm({ ...bizForm, contact_name: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Owner Email *</label>
                <input className="input-field" type="email" required disabled={Boolean(editingClient)} value={bizForm.email} onChange={(e) => setBizForm({ ...bizForm, email: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Phone</label>
                <input className="input-field" value={bizForm.phone} onChange={(e) => setBizForm({ ...bizForm, phone: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Address</label>
                <input className="input-field" value={bizForm.address} onChange={(e) => setBizForm({ ...bizForm, address: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>GST Number (Optional)</label>
                <input className="input-field" value={bizForm.gst_number} onChange={(e) => setBizForm({ ...bizForm, gst_number: e.target.value })} />
              </div>
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid #e2e8f0', margin: '4px 0' }} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Plan</label>
                <select className="input-field" value={bizForm.plan} onChange={(e) => handlePlanSelect(e.target.value)}>
                  <option value="Trial">Trial</option>
                  {plans.map((p) => <option key={p._id} value={p.name}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Customer Seats</label>
                <input className="input-field" type="number" min="1" value={bizForm.seats} onChange={(e) => setBizForm({ ...bizForm, seats: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Employee Limit</label>
                <input className="input-field" type="number" min="1" value={bizForm.employee_limit} onChange={(e) => setBizForm({ ...bizForm, employee_limit: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Devices / Seat</label>
                <input className="input-field" type="number" min="1" value={bizForm.devices_per_seat} onChange={(e) => setBizForm({ ...bizForm, devices_per_seat: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Price (₹)</label>
                <input className="input-field" type="number" min="0" value={bizForm.price} onChange={(e) => setBizForm({ ...bizForm, price: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Start Date</label>
                <input className="input-field" type="date" value={bizForm.start_date} onChange={(e) => setBizForm({ ...bizForm, start_date: e.target.value })} />
              </div>
              <div>
                <label style={{ fontSize: 12, color: '#64748b' }}>Expiry Date</label>
                <input className="input-field" type="date" value={bizForm.expiry_date} onChange={(e) => setBizForm({ ...bizForm, expiry_date: e.target.value })} />
              </div>
            </div>
            <div>
              <label style={{ fontSize: 12, color: '#64748b' }}>Features (comma-separated)</label>
              <input className="input-field" value={bizForm.features} onChange={(e) => setBizForm({ ...bizForm, features: e.target.value })} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
              <button type="button" onClick={() => setBizModalOpen(false)} className="btn btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn btn-primary">{saving ? 'Saving...' : 'Save Business'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Owner Password Confirmation */}
      {clientToReset && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ width: '100%', maxWidth: 440, background: '#fff', borderRadius: 16, padding: 24, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>Reset owner password for {clientToReset.company_name}?</h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#475569', lineHeight: 1.5 }}>
              This generates a new one-time temporary password, signs out the owner&apos;s existing sessions, and requires a password change at next login.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setClientToReset(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={resetting} onClick={handleResetOwnerPassword}>
                {resetting ? 'Resetting...' : 'Reset Password'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Time Temporary Password Modal */}
      {tempPasswordModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ width: '100%', maxWidth: 440, background: '#fff', borderRadius: 16, padding: 24, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><KeyRound size={18} /> {tempPasswordModal.title || 'Temporary Password (Shown Once)'}</h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#475569' }}>
              Share these credentials with <strong>{tempPasswordModal.company_name}</strong>. They will be required to change this password on first sign-in.
            </p>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, fontSize: 13 }}>
              <div><strong>Email:</strong> {tempPasswordModal.email}</div>
              <div style={{ marginTop: 6 }}><strong>Temp Password:</strong> <code>{tempPasswordModal.temp_password}</code></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(tempPasswordModal.temp_password);
                  toast.success('Copied temporary password');
                }}
              >
                <Copy size={14} /> Copy Password
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setTempPasswordModal(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Typed Delete Confirm */}
      {clientToDelete && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ width: '100%', maxWidth: 440, background: '#fff', borderRadius: 16, padding: 24, display: 'grid', gap: 12 }}>
            <h3 style={{ margin: 0 }}>Delete {clientToDelete.company_name}?</h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#475569', lineHeight: 1.5 }}>
              This permanently deletes the business, its owner login, all employee logins, all assigned licenses, and all connected device records.
            </p>
            <div>
              <label style={{ fontSize: 12, color: '#64748b', display: 'block', marginBottom: 4 }}>
                Type <strong>{clientToDelete.company_name}</strong> to confirm:
              </label>
              <input
                className="input-field"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={clientToDelete.company_name}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setClientToDelete(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={deleteConfirmText.trim() !== clientToDelete.company_name}
                style={{
                  background: 'var(--danger)',
                  opacity: deleteConfirmText.trim() === clientToDelete.company_name ? 1 : 0.5,
                  cursor: deleteConfirmText.trim() === clientToDelete.company_name ? 'pointer' : 'not-allowed',
                }}
                onClick={handleDeleteClient}
              >
                Delete Business
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle, XCircle, Plus, Save, FileText } from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function Payments() {
  const [settings, setSettings] = useState({
    company_name: '',
    address: '',
    email: '',
    phone: '',
    gst_number: '',
    tax_rate_percent: 0,
  });
  const [requests, setRequests] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [manualForm, setManualForm] = useState({
    business_id: '',
    description: '',
    amount: 0,
    payment_method: 'Bank Transfer',
    payment_reference: '',
  });
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    try {
      const [sRes, rRes, iRes, bRes] = await Promise.all([
        fetch(`${API_BASE}/api/admin/billing-settings`),
        fetch(`${API_BASE}/api/admin/billing-requests`),
        fetch(`${API_BASE}/api/admin/invoices`),
        fetch(`${API_BASE}/api/business-clients`),
      ]);
      if (sRes.ok) setSettings(await sRes.json());
      if (rRes.ok) setRequests(await rRes.json());
      if (iRes.ok) setInvoices(await iRes.json());
      if (bRes.ok) {
        const bList = await bRes.json();
        setBusinesses(Array.isArray(bList) ? bList : []);
        if (Array.isArray(bList) && bList.length > 0 && !manualForm.business_id) {
          setManualForm((prev) => ({ ...prev, business_id: bList[0].client_id }));
        }
      }
    } catch {
      toast.error('Failed to load billing data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const saveSettings = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/api/admin/billing-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    if (res.ok) {
      toast.success('Billing & tax settings saved');
      loadAll();
    } else {
      toast.error('Failed to save settings');
    }
  };

  const approveRequest = async (reqDoc) => {
    const amountStr = window.prompt('Hand-recorded payment amount (0 for no charge):', '0');
    if (amountStr === null) return;
    const res = await fetch(`${API_BASE}/api/admin/billing-requests/${reqDoc._id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: Number(amountStr) || 0, payment_method: 'Manual' }),
    });
    if (res.ok) {
      toast.success('Request approved & invoice created');
      loadAll();
    } else {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error || 'Failed to approve');
    }
  };

  const rejectRequest = async (reqDoc) => {
    const res = await fetch(`${API_BASE}/api/admin/billing-requests/${reqDoc._id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (res.ok) {
      toast.success('Request rejected');
      loadAll();
    } else {
      toast.error('Failed to reject');
    }
  };

  const recordManualInvoice = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/api/admin/invoices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(manualForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || 'Failed to record invoice');
    toast.success(`Invoice ${json.invoice_number} created`);
    setManualForm((prev) => ({ ...prev, description: '', amount: 0, payment_reference: '' }));
    loadAll();
  };

  if (loading) return <div style={{ padding: 24 }}>Loading billing...</div>;

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} style={{ display: 'grid', gap: 20 }}>
      <div className="header-section">
        <div>
          <h1 className="page-title">Billing, Requests & Invoices</h1>
          <p className="page-subtitle">Approve business upgrades, record manual payments, and configure invoice tax settings.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
        <form onSubmit={saveSettings} className="glass-panel" style={{ padding: 20, display: 'grid', gap: 10 }}>
          <h3 style={{ margin: 0 }}>Invoice & Tax Settings (Optional GST)</h3>
          <input className="input-field" placeholder="Seller Company Name" value={settings.company_name || ''} onChange={(e) => setSettings({ ...settings, company_name: e.target.value })} />
          <input className="input-field" placeholder="Seller Address" value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input className="input-field" placeholder="Seller Email" value={settings.email || ''} onChange={(e) => setSettings({ ...settings, email: e.target.value })} />
            <input className="input-field" placeholder="Seller Phone" value={settings.phone || ''} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input className="input-field" placeholder="GST Number (blank = no GST)" value={settings.gst_number || ''} onChange={(e) => setSettings({ ...settings, gst_number: e.target.value })} />
            <input className="input-field" type="number" min="0" step="0.01" placeholder="Tax % (0 = none)" value={settings.tax_rate_percent || 0} onChange={(e) => setSettings({ ...settings, tax_rate_percent: Number(e.target.value) })} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Save size={15} /> Save Billing Settings
          </button>
        </form>

        <form onSubmit={recordManualInvoice} className="glass-panel" style={{ padding: 20, display: 'grid', gap: 10 }}>
          <h3 style={{ margin: 0 }}>Record Hand Payment & Issue Invoice</h3>
          <select className="input-field" required value={manualForm.business_id} onChange={(e) => setManualForm({ ...manualForm, business_id: e.target.value })}>
            <option value="">Select Business...</option>
            {businesses.map((b) => (
              <option key={b.client_id} value={b.client_id}>{b.company_name} ({b.client_id})</option>
            ))}
          </select>
          <input className="input-field" required placeholder="Description (e.g. Pro Plan Renewal)" value={manualForm.description} onChange={(e) => setManualForm({ ...manualForm, description: e.target.value })} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <input className="input-field" type="number" min="0" required placeholder="Amount (₹)" value={manualForm.amount} onChange={(e) => setManualForm({ ...manualForm, amount: Number(e.target.value) })} />
            <input className="input-field" placeholder="Method (Bank / Cash / UPI)" value={manualForm.payment_method} onChange={(e) => setManualForm({ ...manualForm, payment_method: e.target.value })} />
          </div>
          <input className="input-field" placeholder="Payment Reference / Note" value={manualForm.payment_reference} onChange={(e) => setManualForm({ ...manualForm, payment_reference: e.target.value })} />
          <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Plus size={15} /> Issue Sequential Invoice
          </button>
        </form>
      </div>

      <div className="glass-panel" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0 }}>Upgrade & Extra-Seat Requests ({requests.length})</h3>
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Type</th>
              <th>Requested</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {requests.length === 0 ? (
              <tr><td colSpan="5" style={{ textAlign: 'center', padding: 16 }}>No billing requests yet.</td></tr>
            ) : requests.map((r) => (
              <tr key={r._id}>
                <td>{r.company_name} <span className="code-mono">({r.business_id})</span></td>
                <td>{r.type}</td>
                <td>{r.type === 'upgrade' ? r.requested_plan : `+${r.requested_seats} seats`}</td>
                <td><span className={`badge badge-${r.status.toLowerCase()}`}>{r.status}</span></td>
                <td>
                  {r.status === 'Pending' && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" onClick={() => approveRequest(r)} className="btn btn-secondary" style={{ padding: '5px 10px', fontSize: 12 }}>
                        <CheckCircle size={13} style={{ color: 'var(--success)' }} /> Approve
                      </button>
                      <button type="button" onClick={() => rejectRequest(r)} className="btn btn-secondary" style={{ padding: '5px 10px', fontSize: 12 }}>
                        <XCircle size={13} style={{ color: 'var(--danger)' }} /> Reject
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="glass-panel" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}><FileText size={17} /> Invoices ({invoices.length})</h3>
        <table>
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Business</th>
              <th>Description</th>
              <th>Subtotal</th>
              <th>Tax</th>
              <th>Total</th>
              <th>Method</th>
            </tr>
          </thead>
          <tbody>
            {invoices.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: 16 }}>No invoices issued yet.</td></tr>
            ) : invoices.map((inv) => (
              <tr key={inv._id}>
                <td className="code-mono">{inv.invoice_number}</td>
                <td>{inv.company_name}</td>
                <td>{inv.description}</td>
                <td>₹{inv.subtotal}</td>
                <td>{inv.tax_rate_percent > 0 ? `₹${inv.tax_amount} (${inv.tax_rate_percent}%)` : '-'}</td>
                <td style={{ fontWeight: 700 }}>₹{inv.total}</td>
                <td>{inv.payment_method}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}

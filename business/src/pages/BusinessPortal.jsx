import React, { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  KeyRound,
  Monitor,
  Users,
  ShieldAlert,
  LogOut,
  Plus,
  Trash2,
  CreditCard,
  LayoutDashboard,
  Download,
  HelpCircle,
  Settings,
  Sun,
  Moon,
  MoreHorizontal,
  UserCheck,
  X,
  Search,
  Edit2,
  Ban,
  CheckCircle,
  Copy,
  MoreVertical,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import '../styles/portal-shell.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function BusinessPortal({ account, onLogout }) {
  const isOwner = account?.role === 'owner';
  const canManageCustomers = isOwner || Boolean(account?.restrictions?.canManageCustomers);

  const [tab, setTab] = useState('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('mystudio_portal_theme') || 'light');
  const [data, setData] = useState({ company: null, licenses: [], devices: [], employees: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Add employee form (Owner only)
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [empDept, setEmpDept] = useState('Studio');
  const [empCanCustomers, setEmpCanCustomers] = useState(false);

  // Customers state
  const [customers, setCustomers] = useState([]);
  const [custLoading, setCustLoading] = useState(false);
  const [custSearch, setCustSearch] = useState('');
  const [custStatus, setCustStatus] = useState('All');
  const [custPage, setCustPage] = useState(1);
  const [custMeta, setCustMeta] = useState({ total: 0, totalPages: 1, seatsUsed: 0, seatLimit: 5 });
  const [custMenuId, setCustMenuId] = useState(null);

  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCust, setEditingCust] = useState(null);
  const [custForm, setCustForm] = useState({ name: '', email: '', phone: '' });
  const [custSaving, setCustSaving] = useState(false);

  const [custCredModal, setCustCredModal] = useState(null);
  const [custToReset, setCustToReset] = useState(null);
  const [custToDelete, setCustToDelete] = useState(null);
  const [custDevicesModal, setCustDevicesModal] = useState(null);

  // Phase 5: Owner Plans & Customer Subscriptions
  const [bizPlans, setBizPlans] = useState([]);
  const [planForm, setPlanForm] = useState({ name: '', duration_days: 30, price: 0, device_limit: 1, features: '' });
  const [subsData, setSubsData] = useState({ subscriptions: [], reminders: [] });
  const [assignForm, setAssignForm] = useState({ customer_id: '', plan_id: '' });

  // Phase 5: Billing & Downloads
  const [billingData, setBillingData] = useState({ business: null, requests: [], invoices: [], billingSettings: {} });
  const [reqForm, setReqForm] = useState({ type: 'upgrade', requested_plan: '', requested_seats: 5, notes: '' });
  const [downloadsData, setDownloadsData] = useState({ version: '', releaseNotes: [], installers: [] });

  // Phase 6: Help Center & Tickets
  const [helpArticles, setHelpArticles] = useState([]);
  const [helpSearch, setHelpSearch] = useState('');
  const [tickets, setTickets] = useState([]);
  const [ticketForm, setTicketForm] = useState({ subject: '', category: 'General', body: '', talk_to_person: false, attachment: null });
  const [ticketSaving, setTicketSaving] = useState(false);
  const [replyTexts, setReplyTexts] = useState({});

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('mystudio_portal_theme', theme);
  }, [theme]);

  const fetchDashboard = async () => {
    try {
      setLoadError('');
      const res = await fetch(`${API_BASE}/api/business/dashboard`, { credentials: 'include' });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not load portal data.');
      }
      const json = await res.json();
      setData(json);
    } catch (err) {
      setLoadError(err.message || 'Could not load business portal data.');
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomers = useCallback(async () => {
    if (!canManageCustomers) return;
    setCustLoading(true);
    try {
      const params = new URLSearchParams({
        search: custSearch,
        status: custStatus,
        page: String(custPage),
        limit: '10',
      });
      const res = await fetch(`${API_BASE}/api/business/customers?${params.toString()}`, { credentials: 'include' });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load customers');
      setCustomers(json.customers || []);
      setCustMeta({
        total: json.total || 0,
        totalPages: json.totalPages || 1,
        seatsUsed: json.seatsUsed || 0,
        seatLimit: json.seatLimit || 5,
      });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCustLoading(false);
    }
  }, [canManageCustomers, custSearch, custStatus, custPage, onLogout]);

  const fetchSubscriptionsAndPlans = useCallback(async () => {
    if (!canManageCustomers) return;
    const [pRes, sRes, cRes] = await Promise.all([
      fetch(`${API_BASE}/api/business/plans`, { credentials: 'include' }),
      fetch(`${API_BASE}/api/business/subscriptions`, { credentials: 'include' }),
      fetch(`${API_BASE}/api/business/customers?limit=50`, { credentials: 'include' }),
    ]);
    if (pRes.ok) {
      const pJson = await pRes.json();
      setBizPlans(Array.isArray(pJson) ? pJson : []);
      if (Array.isArray(pJson) && pJson.length > 0 && !assignForm.plan_id) {
        setAssignForm((prev) => ({ ...prev, plan_id: pJson[0]._id }));
      }
    }
    if (sRes.ok) setSubsData(await sRes.json());
    if (cRes.ok) {
      const cJson = await cRes.json();
      setCustomers(cJson.customers || []);
      if (cJson.customers?.length > 0 && !assignForm.customer_id) {
        setAssignForm((prev) => ({ ...prev, customer_id: cJson.customers[0]._id }));
      }
    }
  }, [canManageCustomers, assignForm.plan_id, assignForm.customer_id]);

  const fetchBilling = useCallback(async () => {
    if (!isOwner) return;
    const res = await fetch(`${API_BASE}/api/business/billing`, { credentials: 'include' });
    if (res.ok) setBillingData(await res.json());
  }, [isOwner]);

  const fetchDownloads = useCallback(async () => {
    const res = await fetch(`${API_BASE}/api/business/downloads`, { credentials: 'include' });
    if (res.ok) setDownloadsData(await res.json());
  }, []);

  const fetchHelpAndTickets = useCallback(async () => {
    try {
      const q = helpSearch.trim() ? `?search=${encodeURIComponent(helpSearch.trim())}` : '';
      const [artRes, tktRes] = await Promise.all([
        fetch(`${API_BASE}/api/help-articles${q}`, { credentials: 'include' }),
        fetch(`${API_BASE}/api/business/tickets`, { credentials: 'include' }),
      ]);
      if (artRes.ok) {
        const d = await artRes.json();
        setHelpArticles(Array.isArray(d) ? d : (d.articles || []));
      }
      if (tktRes.ok) {
        const d = await tktRes.json();
        setTickets(Array.isArray(d) ? d : (d.tickets || []));
      }
    } catch {
      toast.error('Failed to load Help Center data');
    }
  }, [helpSearch]);

  useEffect(() => {
    fetchDashboard();
    if (canManageCustomers) {
      fetch(`${API_BASE}/api/business/subscriptions`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) setSubsData(d); })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (tab === 'customers') fetchCustomers();
    if (tab === 'subscriptions') fetchSubscriptionsAndPlans();
    if (tab === 'billing') fetchBilling();
    if (tab === 'downloads') fetchDownloads();
    if (tab === 'help') fetchHelpAndTickets();
  }, [tab, fetchCustomers, fetchSubscriptionsAndPlans, fetchBilling, fetchDownloads, fetchHelpAndTickets]);

  const handleAddEmployee = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE}/api/business/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: empName.trim(),
          email: empEmail.trim(),
          password: empPassword,
          department: empDept.trim() || 'Studio',
          restrictions: { canManageCustomers: empCanCustomers },
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast.error(json.error || 'Failed to add employee');
      toast.success('Employee login created');
      setEmpName('');
      setEmpEmail('');
      setEmpPassword('');
      setEmpCanCustomers(false);
      fetchDashboard();
    } catch {
      toast.error('Server unreachable');
    }
  };

  const toggleEmployeeStatus = async (emp) => {
    const nextStatus = emp.status === 'Active' ? 'Suspended' : 'Active';
    const res = await fetch(`${API_BASE}/api/business/employees/${emp.employee_id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      toast.success(`Employee ${nextStatus}`);
      fetchDashboard();
    } else {
      toast.error('Failed to update employee status');
    }
  };

  const toggleEmployeeCustomerPerm = async (emp) => {
    const nextPerm = !emp.restrictions?.canManageCustomers;
    const res = await fetch(`${API_BASE}/api/business/employees/${emp.employee_id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restrictions: {
          ...emp.restrictions,
          canManageCustomers: nextPerm,
        },
      }),
    });
    if (res.ok) {
      toast.success(nextPerm ? 'Customer access granted' : 'Customer access removed');
      fetchDashboard();
    } else {
      toast.error('Failed to update permissions');
    }
  };

  const deleteEmployee = async (emp) => {
    const res = await fetch(`${API_BASE}/api/business/employees/${emp.employee_id}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success('Employee removed');
      fetchDashboard();
    } else {
      toast.error('Failed to remove employee');
    }
  };

  // Customer actions
  const openAddCustomer = () => {
    setEditingCust(null);
    setCustForm({ name: '', email: '', phone: '' });
    setCustModalOpen(true);
  };

  const openEditCustomer = (c) => {
    setCustMenuId(null);
    setEditingCust(c);
    setCustForm({ name: c.name || '', email: c.email || '', phone: c.phone || '' });
    setCustModalOpen(true);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    setCustSaving(true);
    try {
      const url = editingCust
        ? `${API_BASE}/api/business/customers/${editingCust._id}`
        : `${API_BASE}/api/business/customers`;
      const method = editingCust ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(custForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save customer');

      setCustModalOpen(false);
      fetchCustomers();
      fetchDashboard();
      if (!editingCust && json.temp_password) {
        setCustCredModal({
          title: 'Customer Created (Shown Once)',
          name: json.customer?.name,
          user_id: json.customer?.user_id,
          email: json.customer?.email,
          temp_password: json.temp_password,
        });
      } else {
        toast.success('Customer updated');
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCustSaving(false);
    }
  };

  const handleCustomerStatus = async (c, nextStatus) => {
    setCustMenuId(null);
    const res = await fetch(`${API_BASE}/api/business/customers/${c._id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      toast.success(nextStatus === 'Inactive' ? 'Customer blocked' : 'Customer unblocked');
      fetchCustomers();
    } else {
      toast.error('Failed to update customer status');
    }
  };

  const handleConfirmResetCustomer = async () => {
    if (!custToReset) return;
    const res = await fetch(`${API_BASE}/api/business/customers/${custToReset._id}/reset-password`, {
      method: 'POST',
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.temp_password) {
      setCustToReset(null);
      setCustCredModal({
        title: 'Customer Password Reset (Shown Once)',
        name: json.name,
        user_id: json.user_id,
        email: json.email,
        temp_password: json.temp_password,
      });
    } else {
      toast.error(json.error || 'Failed to reset password');
    }
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!custToDelete) return;
    const res = await fetch(`${API_BASE}/api/business/customers/${custToDelete._id}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success('Customer deleted');
      setCustToDelete(null);
      fetchCustomers();
      fetchDashboard();
    } else {
      toast.error('Failed to delete customer');
    }
  };

  const openCustomerDevices = async (c) => {
    setCustMenuId(null);
    const res = await fetch(`${API_BASE}/api/business/customers/${c._id}/devices`, { credentials: 'include' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || 'Failed to load devices');
    setCustDevicesModal({ customer: c, devices: json.devices || [] });
  };

  const handleUnlinkDevice = async (deviceId) => {
    const res = await fetch(`${API_BASE}/api/business/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      toast.success('Device unlinked');
      fetchDashboard();
      if (custDevicesModal) {
        setCustDevicesModal((prev) =>
          prev ? { ...prev, devices: prev.devices.filter((d) => d.device_id !== deviceId) } : null
        );
      }
    } else {
      toast.error('Failed to unlink device');
    }
  };

  const handleCreateBizPlan = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/api/business/plans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...planForm,
        duration_days: Number(planForm.duration_days),
        price: Number(planForm.price),
        device_limit: Number(planForm.device_limit),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || 'Failed to create plan');
    toast.success('Customer plan created');
    setPlanForm({ name: '', duration_days: 30, price: 0, device_limit: 1, features: '' });
    fetchSubscriptionsAndPlans();
  };

  const handleAssignSubscription = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/api/business/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(assignForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || 'Failed to assign subscription');
    toast.success('Subscription assigned');
    fetchSubscriptionsAndPlans();
  };

  const handleSubAction = async (subId, action, statusVal) => {
    const url = action === 'renew'
      ? `${API_BASE}/api/business/subscriptions/${subId}/renew`
      : `${API_BASE}/api/business/subscriptions/${subId}/status`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action === 'renew' ? {} : { status: statusVal }),
    });
    if (res.ok) {
      toast.success(action === 'renew' ? 'Subscription renewed' : `Subscription ${statusVal}`);
      fetchSubscriptionsAndPlans();
    } else {
      toast.error('Action failed');
    }
  };

  const handleSubmitBillingRequest = async (e) => {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/api/business/billing-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || 'Failed to submit request');
    toast.success('Request sent to Admin');
    setReqForm({ type: 'upgrade', requested_plan: '', requested_seats: 5, notes: '' });
    fetchBilling();
  };

  const downloadInvoicePdf = (inv) => {
    const doc = new jsPDF();
    const sellerName = inv.seller_name ?? billingData.billingSettings?.company_name ?? '';
    const sellerAddr = inv.seller_address ?? billingData.billingSettings?.address ?? '';
    const sellerGst = inv.seller_gst ?? billingData.billingSettings?.gst_number ?? '';
    let y = 18;
    doc.setFontSize(18);
    doc.text('INVOICE', 14, y);
    doc.setFontSize(11);
    doc.text(`Invoice #: ${inv.invoice_number}`, 140, y);
    y += 8;
    doc.text(`Date: ${new Date(inv.createdAt || Date.now()).toLocaleDateString()}`, 140, y);

    if (sellerName) {
      doc.setFontSize(11);
      doc.text(`From: ${sellerName}`, 14, y);
      y += 6;
      if (sellerAddr) { doc.text(sellerAddr, 14, y); y += 6; }
      if (sellerGst) { doc.text(`Seller GST: ${sellerGst}`, 14, y); y += 6; }
    }

    y += 4;
    doc.text(`Bill To: ${inv.company_name} (${inv.business_id})`, 14, y);
    y += 6;
    if (inv.buyer_address) { doc.text(inv.buyer_address, 14, y); y += 6; }
    if (inv.buyer_gst) { doc.text(`Buyer GST: ${inv.buyer_gst}`, 14, y); y += 6; }

    const rows = [[inv.description, `INR ${inv.subtotal}`]];
    if (inv.tax_rate_percent > 0 && sellerGst) {
      rows.push([`GST (${inv.tax_rate_percent}%)`, `INR ${inv.tax_amount}`]);
    }
    rows.push(['Total', `INR ${inv.total}`]);

    autoTable(doc, {
      head: [['Description', 'Amount']],
      body: rows,
      startY: y + 4,
    });
    doc.save(`${inv.invoice_number}.pdf`);
  };

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, planned: false },
    ...(canManageCustomers ? [{ id: 'customers', label: 'Customers', icon: UserCheck, planned: false }] : []),
    ...(canManageCustomers ? [{ id: 'subscriptions', label: 'Subscriptions', icon: KeyRound, planned: false }] : []),
    { id: 'licenses', label: 'Licenses & Devices', icon: Monitor, planned: false },
    ...(isOwner ? [{ id: 'employees', label: 'Employees', icon: Users, planned: false }] : []),
    ...(isOwner ? [{ id: 'billing', label: 'Billing & Invoices', icon: CreditCard, planned: false }] : []),
    { id: 'downloads', label: 'Downloads', icon: Download, planned: false },
    { id: 'help', label: 'Help Center', icon: HelpCircle, planned: false },
    { id: 'settings', label: 'Settings', icon: Settings, planned: false },
  ];

  const activeNav = navItems.find((n) => n.id === tab) || navItems[0];
  const mobilePrimary = navItems.slice(0, 4);

  const selectTab = (id) => {
    setTab(id);
    setMoreOpen(false);
  };

  return (
    <div className="bp-shell">
      {/* Desktop / Tablet Sidebar */}
      <aside className="bp-sidebar" aria-label="Portal navigation">
        <div className="bp-brand">
          <div className="bp-brand-icon">
            <Building2 size={18} />
          </div>
          <div className="bp-brand-text">
            <div className="bp-brand-title">{account?.company_name || 'MyStudio Business'}</div>
            <div className="bp-brand-sub">{account?.name}</div>
          </div>
        </div>

        <nav className="bp-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => selectTab(item.id)}
                className={`bp-nav-item ${tab === item.id ? 'active' : ''}`}
              >
                <span className="bp-nav-item-left">
                  <Icon size={17} />
                  <span className="bp-nav-label">{item.label}</span>
                </span>
                {item.planned && <span className="bp-planned-pill">Planned</span>}
              </button>
            );
          })}
        </nav>

        <div className="bp-sidebar-footer">
          <button
            type="button"
            onClick={onLogout}
            title="Sign Out"
            className="bp-nav-item"
            style={{ color: 'var(--bp-danger)' }}
          >
            <span className="bp-nav-item-left">
              <LogOut size={17} />
              <span className="bp-nav-label bp-footer-label">Sign Out</span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="bp-main">
        <header className="bp-topbar">
          <div className="bp-topbar-left">
            <h1 className="bp-page-title">{activeNav.label}</h1>
            <span className="bp-role-badge">{isOwner ? 'Business Owner' : 'Employee'}</span>
          </div>
          <div className="bp-topbar-actions">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              className="bp-icon-btn"
              aria-label="Toggle color theme"
            >
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
              <span className="bp-btn-label-desktop">{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
            <button type="button" onClick={onLogout} className="bp-icon-btn danger bp-topbar-signout">
              <LogOut size={15} />
              <span className="bp-btn-label-desktop">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="bp-content">
          {loadError && (
            <div className="bp-card" style={{ marginBottom: 16, borderColor: 'var(--bp-danger)', color: 'var(--bp-danger)' }}>
              {loadError}
            </div>
          )}

          {loading ? (
            <div className="bp-card" style={{ color: 'var(--bp-text-muted)' }}>Loading portal data...</div>
          ) : (
            <>
              {tab === 'dashboard' && (
                <>
                  <div className="bp-stats-grid">
                    <div className="bp-card">
                      <div className="bp-stat-label">Active Plan</div>
                      <div className="bp-stat-val">{data.company?.plan || 'Trial'}</div>
                    </div>
                    <div className="bp-card">
                      <div className="bp-stat-label">Customer Seats</div>
                      <div className="bp-stat-val">{data.company?.seats_used || 0} / {data.company?.seats || 5}</div>
                    </div>
                    <div className="bp-card">
                      <div className="bp-stat-label">Licenses</div>
                      <div className="bp-stat-val">{data.licenses?.length || 0}</div>
                    </div>
                    <div className="bp-card">
                      <div className="bp-stat-label">Connected Devices</div>
                      <div className="bp-stat-val">{data.devices?.length || 0}</div>
                    </div>
                  </div>
                  <div className="bp-card">
                    <h2 className="bp-card-title">Welcome, {account?.name}</h2>
                    <p style={{ margin: 0, fontSize: 13.5, color: 'var(--bp-text-muted)' }}>
                      Business ID: <strong>{account?.business_id || account?.owner_client_id}</strong>. Use the navigation menu to manage your customers, subscriptions, licenses, and connected devices{isOwner ? ', and team employees' : ''}.
                    </p>
                  </div>
                  {subsData.reminders?.length > 0 && (
                    <div className="bp-card" style={{ marginTop: 16, borderColor: '#f59e0b' }}>
                      <h3 className="bp-card-title" style={{ color: '#b45309' }}>Expiry Reminders ({subsData.reminders.length})</h3>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {subsData.reminders.map((r) => (
                          <div key={r._id} className="bp-list-row">
                            <span><strong>{r.customer_user_id}</strong> — {r.plan_name}</span>
                            <span style={{ fontSize: 12.5, color: r.expired ? 'var(--bp-danger)' : '#b45309', fontWeight: 600 }}>
                              {r.expired ? 'Expired' : `Expires ${new Date(r.expiry_date).toLocaleDateString()}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {tab === 'customers' && canManageCustomers && (
                <div className="bp-card" style={{ display: 'grid', gap: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                    <div>
                      <h2 className="bp-card-title" style={{ marginBottom: 4 }}>
                        <UserCheck size={17} /> Customers
                      </h2>
                      <div style={{ fontSize: 13, color: 'var(--bp-text-muted)' }}>
                        Seats used: <strong>{custMeta.seatsUsed} / {custMeta.seatLimit}</strong> (every non-deleted customer uses 1 seat)
                      </div>
                    </div>
                    <button type="button" onClick={openAddCustomer} className="bp-btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Plus size={15} /> Add Customer
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
                      <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--bp-text-muted)' }} />
                      <input
                        className="bp-input"
                        style={{ paddingLeft: 34 }}
                        placeholder="Search name, email, phone, User ID..."
                        value={custSearch}
                        onChange={(e) => { setCustSearch(e.target.value); setCustPage(1); }}
                      />
                    </div>
                    <select
                      className="bp-input"
                      style={{ width: 'auto', minWidth: 140 }}
                      value={custStatus}
                      onChange={(e) => { setCustStatus(e.target.value); setCustPage(1); }}
                    >
                      <option value="All">All Statuses</option>
                      <option value="Active">Active</option>
                      <option value="Blocked">Blocked</option>
                    </select>
                  </div>

                  {custLoading ? (
                    <div style={{ color: 'var(--bp-text-muted)', padding: '12px 0' }}>Loading customers...</div>
                  ) : customers.length === 0 ? (
                    <div style={{ color: 'var(--bp-text-muted)', padding: '12px 0' }}>No customers found.</div>
                  ) : (
                    <>
                      {/* 320-1023px: Cards */}
                      <div className="bp-cust-cards">
                        {customers.map((c) => {
                          const isBlocked = c.status === 'Inactive';
                          return (
                            <div key={c._id} className="bp-card" style={{ padding: 14, display: 'grid', gap: 8 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                <div>
                                  <div style={{ fontWeight: 600 }}>{c.name}</div>
                                  <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>{c.user_id}</div>
                                </div>
                                <span style={{
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  background: isBlocked ? 'var(--bp-danger-soft)' : 'var(--bp-success-soft)',
                                  color: isBlocked ? 'var(--bp-danger)' : 'var(--bp-success)',
                                }}>
                                  {isBlocked ? 'Blocked' : 'Active'}
                                </span>
                              </div>
                              <div style={{ fontSize: 12.5, color: 'var(--bp-text-muted)', wordBreak: 'break-all' }}>
                                <div>{c.email}</div>
                                {c.phone && <div>{c.phone}</div>}
                              </div>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--bp-border)' }}>
                                <button type="button" onClick={() => openEditCustomer(c)} className="bp-icon-btn" style={{ height: 32, fontSize: 12 }}>
                                  <Edit2 size={13} /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCustomerStatus(c, isBlocked ? 'Active' : 'Inactive')}
                                  className="bp-icon-btn"
                                  style={{ height: 32, fontSize: 12 }}
                                >
                                  {isBlocked ? <CheckCircle size={13} /> : <Ban size={13} />}
                                  {isBlocked ? 'Unblock' : 'Block'}
                                </button>
                                <button type="button" onClick={() => openCustomerDevices(c)} className="bp-icon-btn" style={{ height: 32, fontSize: 12 }}>
                                  <Monitor size={13} /> Devices
                                </button>
                                <button type="button" onClick={() => setCustToReset(c)} className="bp-icon-btn" style={{ height: 32, fontSize: 12 }}>
                                  <KeyRound size={13} /> Reset Password
                                </button>
                                <button type="button" onClick={() => setCustToDelete(c)} className="bp-icon-btn danger" style={{ height: 32, fontSize: 12 }}>
                                  <Trash2 size={13} /> Delete
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* 1024+: Table */}
                      <div className="bp-cust-table-wrap">
                        <table className="bp-cust-table">
                          <thead>
                            <tr>
                              <th>User ID</th>
                              <th>Name</th>
                              <th>Email</th>
                              <th>Phone</th>
                              <th>Status</th>
                              <th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {customers.map((c) => {
                              const isBlocked = c.status === 'Inactive';
                              return (
                                <tr key={c._id}>
                                  <td style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{c.user_id}</td>
                                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                                  <td>{c.email}</td>
                                  <td>{c.phone || '-'}</td>
                                  <td>
                                    <span style={{
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      padding: '3px 8px',
                                      borderRadius: 999,
                                      background: isBlocked ? 'var(--bp-danger-soft)' : 'var(--bp-success-soft)',
                                      color: isBlocked ? 'var(--bp-danger)' : 'var(--bp-success)',
                                    }}>
                                      {isBlocked ? 'Blocked' : 'Active'}
                                    </span>
                                  </td>
                                  <td>
                                    <div className="bp-cust-inline-actions">
                                      <button type="button" onClick={() => openEditCustomer(c)} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>
                                        <Edit2 size={13} /> Edit
                                      </button>
                                      <button type="button" onClick={() => handleCustomerStatus(c, isBlocked ? 'Active' : 'Inactive')} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>
                                        {isBlocked ? 'Unblock' : 'Block'}
                                      </button>
                                      <button type="button" onClick={() => openCustomerDevices(c)} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>
                                        Devices
                                      </button>
                                      <button type="button" onClick={() => setCustToReset(c)} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>
                                        Reset Password
                                      </button>
                                      <button type="button" onClick={() => setCustToDelete(c)} className="bp-icon-btn danger" style={{ height: 30, padding: '0 8px' }} aria-label={`Delete ${c.name}`}>
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                    <div className="bp-cust-compact-actions">
                                      <button
                                        type="button"
                                        className="bp-icon-btn"
                                        style={{ height: 30, padding: '0 8px' }}
                                        onClick={() => setCustMenuId(custMenuId === c._id ? null : c._id)}
                                        aria-label={`Actions for ${c.name}`}
                                      >
                                        <MoreVertical size={15} />
                                      </button>
                                      {custMenuId === c._id && (
                                        <div className="bp-cust-dropdown">
                                          <button type="button" onClick={() => openEditCustomer(c)}><Edit2 size={13} /> Edit</button>
                                          <button type="button" onClick={() => handleCustomerStatus(c, isBlocked ? 'Active' : 'Inactive')}>
                                            {isBlocked ? <CheckCircle size={13} /> : <Ban size={13} />} {isBlocked ? 'Unblock' : 'Block'}
                                          </button>
                                          <button type="button" onClick={() => openCustomerDevices(c)}><Monitor size={13} /> Devices</button>
                                          <button type="button" onClick={() => { setCustMenuId(null); setCustToReset(c); }}><KeyRound size={13} /> Reset Password</button>
                                          <button type="button" style={{ color: 'var(--bp-danger)' }} onClick={() => { setCustMenuId(null); setCustToDelete(c); }}><Trash2 size={13} /> Delete</button>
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

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                        <span style={{ fontSize: 12.5, color: 'var(--bp-text-muted)' }}>
                          Page {custPage} of {custMeta.totalPages} ({custMeta.total} total)
                        </span>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="button" className="bp-icon-btn" disabled={custPage <= 1} onClick={() => setCustPage((p) => Math.max(1, p - 1))}>
                            Prev
                          </button>
                          <button type="button" className="bp-icon-btn" disabled={custPage >= custMeta.totalPages} onClick={() => setCustPage((p) => p + 1)}>
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {tab === 'subscriptions' && canManageCustomers && (
                <div style={{ display: 'grid', gap: 18 }}>
                  {subsData.reminders?.length > 0 && (
                    <div className="bp-card" style={{ borderColor: '#f59e0b' }}>
                      <h3 className="bp-card-title" style={{ color: '#b45309' }}>Expiring Soon / Expired ({subsData.reminders.length})</h3>
                      <div style={{ display: 'grid', gap: 8 }}>
                        {subsData.reminders.map((r) => (
                          <div key={r._id} className="bp-list-row">
                            <span><strong>{r.customer_user_id}</strong> ({r.plan_name})</span>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: r.expired ? 'var(--bp-danger)' : '#b45309' }}>
                              {r.expired ? 'Expired' : `Expires ${new Date(r.expiry_date).toLocaleDateString()}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bp-two-col">
                    {isOwner && (
                      <form onSubmit={handleCreateBizPlan} className="bp-card" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
                        <h2 className="bp-card-title"><Plus size={17} /> Create Customer Plan</h2>
                        <input className="bp-input" required placeholder="Plan Name" value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <input className="bp-input" type="number" min="1" required placeholder="Days" value={planForm.duration_days} onChange={(e) => setPlanForm({ ...planForm, duration_days: e.target.value })} />
                          <input className="bp-input" type="number" min="0" required placeholder="Price" value={planForm.price} onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })} />
                        </div>
                        <input className="bp-input" type="number" min="1" required placeholder={`Device Limit (max ${data.company?.devices_per_seat || 2})`} value={planForm.device_limit} onChange={(e) => setPlanForm({ ...planForm, device_limit: e.target.value })} />
                        <input className="bp-input" placeholder="Features (comma-separated)" value={planForm.features} onChange={(e) => setPlanForm({ ...planForm, features: e.target.value })} />
                        <button type="submit" className="bp-btn-primary">Create Plan</button>
                      </form>
                    )}

                    <form onSubmit={handleAssignSubscription} className="bp-card" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
                      <h2 className="bp-card-title"><KeyRound size={17} /> Assign Plan to Customer</h2>
                      <select className="bp-input" required value={assignForm.customer_id} onChange={(e) => setAssignForm({ ...assignForm, customer_id: e.target.value })}>
                        <option value="">Select Customer...</option>
                        {customers.map((c) => <option key={c._id} value={c._id}>{c.name} ({c.user_id})</option>)}
                      </select>
                      <select className="bp-input" required value={assignForm.plan_id} onChange={(e) => setAssignForm({ ...assignForm, plan_id: e.target.value })}>
                        <option value="">Select Plan...</option>
                        {bizPlans.map((p) => <option key={p._id} value={p._id}>{p.name} · {p.duration_days}d · ₹{p.price}</option>)}
                      </select>
                      <button type="submit" className="bp-btn-primary">Assign Subscription</button>
                    </form>
                  </div>

                  <div className="bp-card">
                    <h2 className="bp-card-title">Customer Subscriptions ({subsData.subscriptions?.length || 0})</h2>
                    {!subsData.subscriptions?.length ? (
                      <p style={{ margin: 0, color: 'var(--bp-text-muted)', fontSize: 13.5 }}>No subscriptions assigned yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {subsData.subscriptions.map((s) => (
                          <div key={s._id} className="bp-list-row">
                            <div>
                              <div style={{ fontWeight: 600 }}>{s.customer_user_id} — {s.plan_name}</div>
                              <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>
                                Status: {s.status} · Devices: {s.device_limit} · Expires: {new Date(s.expiry_date).toLocaleDateString()}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button type="button" onClick={() => handleSubAction(s._id, 'renew')} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>Renew</button>
                              {s.status === 'Active' ? (
                                <button type="button" onClick={() => handleSubAction(s._id, 'status', 'Paused')} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>Pause</button>
                              ) : s.status === 'Paused' ? (
                                <button type="button" onClick={() => handleSubAction(s._id, 'status', 'Active')} className="bp-icon-btn" style={{ height: 30, fontSize: 12 }}>Resume</button>
                              ) : null}
                              {s.status !== 'Cancelled' && (
                                <button type="button" onClick={() => handleSubAction(s._id, 'status', 'Cancelled')} className="bp-icon-btn danger" style={{ height: 30, fontSize: 12 }}>Cancel</button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'billing' && isOwner && (
                <div style={{ display: 'grid', gap: 18 }}>
                  <div className="bp-two-col">
                    <div className="bp-card">
                      <h2 className="bp-card-title"><CreditCard size={17} /> Current Business Plan</h2>
                      <div style={{ display: 'grid', gap: 6, fontSize: 13.5 }}>
                        <div><strong>Plan:</strong> {billingData.business?.plan || data.company?.plan || 'Trial'}</div>
                        <div><strong>Customer Seats:</strong> {billingData.business?.seats || data.company?.seats || 5}</div>
                        <div><strong>Devices / Seat:</strong> {billingData.business?.devices_per_seat || data.company?.devices_per_seat || 2}</div>
                        <div><strong>Price:</strong> ₹{billingData.business?.price || 0}</div>
                        <div><strong>Expiry:</strong> {billingData.business?.expiry_date ? new Date(billingData.business.expiry_date).toLocaleDateString() : 'No expiry'}</div>
                      </div>
                    </div>

                    <form onSubmit={handleSubmitBillingRequest} className="bp-card" style={{ display: 'grid', gap: 10 }}>
                      <h2 className="bp-card-title">Request Upgrade / Extra Seats</h2>
                      <select className="bp-input" value={reqForm.type} onChange={(e) => setReqForm({ ...reqForm, type: e.target.value })}>
                        <option value="upgrade">Upgrade Plan</option>
                        <option value="extra_seats">Extra Customer Seats</option>
                      </select>
                      {reqForm.type === 'upgrade' ? (
                        <input className="bp-input" required placeholder="Requested Plan Name" value={reqForm.requested_plan} onChange={(e) => setReqForm({ ...reqForm, requested_plan: e.target.value })} />
                      ) : (
                        <input className="bp-input" type="number" min="1" required placeholder="Extra Seats Needed" value={reqForm.requested_seats} onChange={(e) => setReqForm({ ...reqForm, requested_seats: Number(e.target.value) })} />
                      )}
                      <input className="bp-input" placeholder="Notes (optional)" value={reqForm.notes} onChange={(e) => setReqForm({ ...reqForm, notes: e.target.value })} />
                      <button type="submit" className="bp-btn-primary">Submit Request to Admin</button>
                    </form>
                  </div>

                  <div className="bp-card">
                    <h2 className="bp-card-title">Invoices ({billingData.invoices?.length || 0})</h2>
                    {!billingData.invoices?.length ? (
                      <p style={{ margin: 0, color: 'var(--bp-text-muted)', fontSize: 13.5 }}>No invoices issued yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {billingData.invoices.map((inv) => (
                          <div key={inv._id} className="bp-list-row">
                            <div>
                              <div style={{ fontWeight: 600 }}>{inv.invoice_number} — {inv.description}</div>
                              <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>
                                Total: ₹{inv.total} {inv.tax_rate_percent > 0 && billingData.billingSettings?.gst_number ? `(incl. ${inv.tax_rate_percent}% GST)` : ''} · {inv.payment_method}
                              </div>
                            </div>
                            <button type="button" onClick={() => downloadInvoicePdf(inv)} className="bp-icon-btn" style={{ height: 32, fontSize: 12 }}>
                              <Download size={13} /> Download PDF
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'downloads' && (
                <div className="bp-card" style={{ display: 'grid', gap: 14 }}>
                  <h2 className="bp-card-title"><Download size={17} /> Desktop App Downloads (v{downloadsData.version || '0.0.0'})</h2>
                  {downloadsData.releaseNotes?.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--bp-text-muted)' }}>
                      {downloadsData.releaseNotes.map((n, i) => <li key={i}>{n}</li>)}
                    </ul>
                  )}
                  {!downloadsData.installers?.length ? (
                    <p style={{ margin: 0, fontSize: 13.5, color: 'var(--bp-text-muted)' }}>
                      No installer packages currently exist on disk.
                    </p>
                  ) : (
                    <div style={{ display: 'grid', gap: 10 }}>
                      {downloadsData.installers.map((inst) => (
                        <div key={inst.filename} className="bp-list-row">
                          <div>
                            <div style={{ fontWeight: 600 }}>{inst.filename}</div>
                            <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>
                              {inst.platform} · Signed: <strong>{inst.signed ? 'Yes' : 'No'}</strong> ({inst.signingNote})
                            </div>
                          </div>
                          {inst.downloadable ? (
                            <a href={`${API_BASE}/api/business/downloads/file/${encodeURIComponent(inst.filename)}`} className="bp-btn-primary" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
                              Download
                            </a>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>Local .app bundle</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'licenses' && (
                <div className="bp-two-col">
                  <div className="bp-card">
                    <h2 className="bp-card-title"><KeyRound size={17} /> Active Licenses ({data.licenses?.length || 0})</h2>
                    {!data.licenses?.length ? (
                      <p style={{ margin: 0, color: 'var(--bp-text-muted)', fontSize: 13.5 }}>No licenses assigned yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {data.licenses.map((lic) => (
                          <div key={lic._id || lic.license_key} className="bp-list-row">
                            <div>
                              <div style={{ fontWeight: 600, fontSize: 14 }}>{lic.plan}</div>
                              <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>{lic.license_key}</div>
                            </div>
                            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--bp-success)' }}>{lic.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bp-card">
                    <h2 className="bp-card-title"><Monitor size={17} /> Connected Devices ({data.devices?.length || 0})</h2>
                    {!data.devices?.length ? (
                      <p style={{ margin: 0, color: 'var(--bp-text-muted)', fontSize: 13.5 }}>No devices connected yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {data.devices.map((dev) => (
                          <div key={dev._id || dev.device_id} className="bp-list-row">
                            <div>
                              <div style={{ fontWeight: 600, fontSize: 14 }}>{dev.user_name || dev.device_id}</div>
                              <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>{dev.os || 'Desktop'} · {dev.device_id}</div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>{dev.status}</span>
                              {canManageCustomers && (
                                <button type="button" onClick={() => handleUnlinkDevice(dev.device_id)} className="bp-icon-btn danger" style={{ height: 30, fontSize: 12 }}>
                                  Unlink
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'employees' && isOwner && (
                <div className="bp-two-col">
                  <form onSubmit={handleAddEmployee} className="bp-card" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
                    <h2 className="bp-card-title"><Plus size={17} /> Add Employee Account</h2>
                    <input className="bp-input" placeholder="Employee Name" required value={empName} onChange={(e) => setEmpName(e.target.value)} />
                    <input className="bp-input" type="email" placeholder="Work Email" required value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} />
                    <input className="bp-input" type="password" placeholder="Temporary Password" required value={empPassword} onChange={(e) => setEmpPassword(e.target.value)} />
                    <input className="bp-input" placeholder="Department (e.g. Studio)" value={empDept} onChange={(e) => setEmpDept(e.target.value)} />
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                      <input type="checkbox" checked={empCanCustomers} onChange={(e) => setEmpCanCustomers(e.target.checked)} />
                      Allow managing customers
                    </label>
                    <button type="submit" className="bp-btn-primary">Create Employee Login</button>
                  </form>

                  <div className="bp-card">
                    <h2 className="bp-card-title"><Users size={17} /> Employees ({data.employees?.length || 0})</h2>
                    {!data.employees?.length ? (
                      <p style={{ margin: 0, color: 'var(--bp-text-muted)', fontSize: 13.5 }}>No employees added yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {data.employees.map((emp) => (
                          <div key={emp.employee_id} className="bp-list-row">
                            <div>
                              <div style={{ fontWeight: 600, fontSize: 14 }}>{emp.name} <span style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>({emp.department})</span></div>
                              <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>{emp.email} · {emp.employee_id}</div>
                            </div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                              <button type="button" onClick={() => toggleEmployeeCustomerPerm(emp)} className="bp-icon-btn" style={{ height: 32, fontSize: 12 }}>
                                {emp.restrictions?.canManageCustomers ? 'Revoke Customers' : 'Allow Customers'}
                              </button>
                              <button type="button" onClick={() => toggleEmployeeStatus(emp)} className="bp-icon-btn" style={{ height: 32, fontSize: 12 }}>
                                {emp.status === 'Active' ? 'Suspend' : 'Activate'}
                              </button>
                              <button type="button" onClick={() => deleteEmployee(emp)} className="bp-icon-btn danger" style={{ height: 32, padding: '0 8px' }} aria-label={`Delete ${emp.name}`}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'help' && (
                <div style={{ display: 'grid', gap: 16 }}>
                  <div className="bp-card" style={{ display: 'grid', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <h2 className="bp-card-title" style={{ margin: 0 }}><HelpCircle size={17} /> Help Center Articles</h2>
                      <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
                        <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--bp-text-muted)' }} />
                        <input
                          className="bp-input"
                          style={{ paddingLeft: 34 }}
                          placeholder="Search help articles..."
                          value={helpSearch}
                          onChange={(e) => setHelpSearch(e.target.value)}
                        />
                      </div>
                    </div>
                    {helpArticles.length === 0 ? (
                      <div style={{ fontSize: 13.5, color: 'var(--bp-text-muted)' }}>No help articles found.</div>
                    ) : (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {helpArticles.map((art) => (
                          <div key={art._id} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--bp-border)', background: 'var(--bp-bg)' }}>
                            <div style={{ fontWeight: 600, fontSize: 14.5 }}>{art.title}</div>
                            <div style={{ fontSize: 12, color: 'var(--bp-text-muted)', marginBottom: 6 }}>{art.category}</div>
                            <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{art.content}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bp-grid-2">
                    <form
                      className="bp-card"
                      style={{ display: 'grid', gap: 12, alignContent: 'start' }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!ticketForm.subject.trim() || !ticketForm.body.trim()) {
                          return toast.error('Subject and description are required');
                        }
                        setTicketSaving(true);
                        try {
                          const res = await fetch(`${API_BASE}/api/business/tickets`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify(ticketForm),
                          });
                          const json = await res.json().catch(() => ({}));
                          if (!res.ok) throw new Error(json.error || 'Failed to create ticket');
                          toast.success('Support ticket submitted');
                          setTicketForm({ subject: '', category: 'General', body: '', talk_to_person: false, attachment: null });
                          fetchHelpAndTickets();
                        } catch (err) {
                          toast.error(err.message);
                        } finally {
                          setTicketSaving(false);
                        }
                      }}
                    >
                      <h2 className="bp-card-title" style={{ margin: 0 }}>Create Support Ticket</h2>
                      <input
                        className="bp-input"
                        required
                        placeholder="Subject *"
                        value={ticketForm.subject}
                        onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                      />
                      <select
                        className="bp-input"
                        value={ticketForm.category}
                        onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                      >
                        <option value="General">General</option>
                        <option value="Licensing">Licensing & Devices</option>
                        <option value="Billing">Billing & Plans</option>
                        <option value="Technical">Technical Issue</option>
                      </select>
                      <textarea
                        className="bp-input"
                        required
                        rows={4}
                        placeholder="Describe your issue... *"
                        value={ticketForm.body}
                        onChange={(e) => setTicketForm({ ...ticketForm, body: e.target.value })}
                      />
                      <div>
                        <label style={{ display: 'block', fontSize: 12.5, color: 'var(--bp-text-muted)', marginBottom: 4 }}>
                          Screenshot (PNG, JPEG, or WebP, max 2 MB)
                        </label>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const allowed = ['image/png', 'image/jpeg', 'image/webp'];
                            if (!allowed.includes(file.type)) {
                              toast.error('Only PNG, JPEG, and WebP screenshots are allowed');
                              e.target.value = '';
                              return;
                            }
                            if (file.size > 2 * 1024 * 1024) {
                              toast.error('Screenshot must be 2 MB or smaller');
                              e.target.value = '';
                              return;
                            }
                            const reader = new FileReader();
                            reader.onload = () => {
                              setTicketForm((prev) => ({
                                ...prev,
                                attachment: {
                                  filename: file.name,
                                  mime_type: file.type,
                                  size_bytes: file.size,
                                  data_url: reader.result,
                                },
                              }));
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                        {ticketForm.attachment && (
                          <div style={{ marginTop: 6, fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span>Attached: {ticketForm.attachment.filename}</span>
                            <button
                              type="button"
                              className="bp-icon-btn"
                              onClick={() => setTicketForm((prev) => ({ ...prev, attachment: null }))}
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={ticketForm.talk_to_person}
                          onChange={(e) => setTicketForm({ ...ticketForm, talk_to_person: e.target.checked })}
                        />
                        Talk to a person (escalate to human support)
                      </label>
                      <button type="submit" disabled={ticketSaving} className="bp-btn-primary">
                        {ticketSaving ? 'Submitting...' : 'Submit Ticket'}
                      </button>
                    </form>

                    <div className="bp-card" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                      <h2 className="bp-card-title" style={{ margin: 0 }}>Your Support Tickets ({tickets.length})</h2>
                      {tickets.length === 0 ? (
                        <div style={{ fontSize: 13.5, color: 'var(--bp-text-muted)' }}>No support tickets yet.</div>
                      ) : (
                        <div style={{ display: 'grid', gap: 12 }}>
                          {tickets.map((t) => (
                            <div key={t._id} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--bp-border)', display: 'grid', gap: 8 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <strong>{t.subject}</strong>
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                  {t.talk_to_person && <span className="bp-planned-pill">Talk to a person</span>}
                                  <span className="bp-badge-active">{t.status}</span>
                                </div>
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>
                                {t.category} · {new Date(t.createdAt).toLocaleString()}
                              </div>
                              <div style={{ display: 'grid', gap: 6 }}>
                                {(t.messages || []).map((m, idx) => (
                                  <div key={idx} style={{ padding: 8, borderRadius: 8, background: 'var(--bp-bg)', border: '1px solid var(--bp-border)', fontSize: 13 }}>
                                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--bp-text-muted)' }}>
                                      {m.sender_name || m.sender_role} ({m.sender_role})
                                    </div>
                                    <div style={{ whiteSpace: 'pre-wrap', marginTop: 2 }}>{m.body}</div>
                                    {m.attachment?.data_url && (
                                      <img
                                        src={m.attachment.data_url}
                                        alt={m.attachment.filename || 'Screenshot'}
                                        style={{ marginTop: 6, maxWidth: 240, maxHeight: 160, borderRadius: 6, border: '1px solid var(--bp-border)' }}
                                      />
                                    )}
                                  </div>
                                ))}
                              </div>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <input
                                  className="bp-input"
                                  placeholder="Write a reply..."
                                  value={replyTexts[t._id] || ''}
                                  onChange={(e) => setReplyTexts((prev) => ({ ...prev, [t._id]: e.target.value }))}
                                />
                                <button
                                  type="button"
                                  className="bp-btn-primary"
                                  onClick={async () => {
                                    const body = (replyTexts[t._id] || '').trim();
                                    if (!body) return toast.error('Reply cannot be empty');
                                    const res = await fetch(`${API_BASE}/api/business/tickets/${t._id}/reply`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      credentials: 'include',
                                      body: JSON.stringify({ body }),
                                    });
                                    if (!res.ok) {
                                      const json = await res.json().catch(() => ({}));
                                      return toast.error(json.error || 'Failed to send reply');
                                    }
                                    toast.success('Reply sent');
                                    setReplyTexts((prev) => ({ ...prev, [t._id]: '' }));
                                    fetchHelpAndTickets();
                                  }}
                                >
                                  Send
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'settings' && (
                <div className="bp-card" style={{ maxWidth: 640 }}>
                  <h2 className="bp-card-title"><Settings size={17} /> Account & Appearance</h2>
                  <p style={{ margin: '0 0 8px', fontSize: 13.5 }}>Signed in as <strong>{account?.name}</strong> ({account?.email})</p>
                  <p style={{ margin: '0 0 16px', fontSize: 13.5, color: 'var(--bp-text-muted)' }}>
                    Company: {account?.company_name} · Business ID: {account?.business_id || account?.owner_client_id}
                  </p>
                  <button type="button" onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))} className="bp-icon-btn">
                    {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
                    <span>Switch to {theme === 'light' ? 'Dark' : 'Light'} Mode</span>
                  </button>
                </div>
              )}

              {activeNav.planned && (
                <div className="bp-card" style={{ maxWidth: 640 }}>
                  <h2 className="bp-card-title">
                    <ShieldAlert size={17} /> {activeNav.label} — Coming in {activeNav.phase}
                  </h2>
                  <p style={{ margin: 0, fontSize: 13.5, color: 'var(--bp-text-muted)', lineHeight: 1.5 }}>
                    This section is part of the responsive navigation shell and will be enabled in {activeNav.phase}.
                    {tab === 'billing' && ` Current plan: ${data.company?.plan || 'Trial'} (${data.company?.status || 'Active'}).`}
                  </p>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Add / Edit Customer Modal */}
      {custModalOpen && (
        <div className="bp-modal-backdrop" onClick={() => setCustModalOpen(false)}>
          <form className="bp-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveCustomer}>
            <h3 style={{ margin: 0 }}>{editingCust ? 'Edit Customer' : 'Add Customer'}</h3>
            <div>
              <label style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>Full Name *</label>
              <input className="bp-input" required value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>Email *</label>
              <input className="bp-input" type="email" required value={custForm.email} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} />
            </div>
            <div>
              <label style={{ fontSize: 12, color: 'var(--bp-text-muted)' }}>Phone (10 digits, optional)</label>
              <input className="bp-input" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="bp-icon-btn" onClick={() => setCustModalOpen(false)}>Cancel</button>
              <button type="submit" disabled={custSaving} className="bp-btn-primary">{custSaving ? 'Saving...' : 'Save Customer'}</button>
            </div>
          </form>
        </div>
      )}

      {/* One-Time Customer Credentials Modal */}
      {custCredModal && (
        <div className="bp-modal-backdrop">
          <div className="bp-modal">
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={18} /> {custCredModal.title}
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--bp-text-muted)' }}>
              Share these credentials with <strong>{custCredModal.name}</strong>. They will be required to change this temporary password at first login.
            </p>
            <div style={{ background: 'var(--bp-bg)', border: '1px solid var(--bp-border)', borderRadius: 10, padding: 12, fontSize: 13, display: 'grid', gap: 6 }}>
              <div><strong>User ID:</strong> <code>{custCredModal.user_id}</code></div>
              <div><strong>Email:</strong> {custCredModal.email}</div>
              <div><strong>Temp Password:</strong> <code>{custCredModal.temp_password}</code></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="bp-icon-btn"
                onClick={() => {
                  navigator.clipboard?.writeText(`User ID: ${custCredModal.user_id}\nPassword: ${custCredModal.temp_password}`);
                  toast.success('Copied credentials');
                }}
              >
                <Copy size={14} /> Copy
              </button>
              <button type="button" className="bp-btn-primary" onClick={() => setCustCredModal(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Customer Password Confirmation */}
      {custToReset && (
        <div className="bp-modal-backdrop" onClick={() => setCustToReset(null)}>
          <div className="bp-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>Reset password for {custToReset.name}?</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--bp-text-muted)' }}>
              This generates a new temporary password, ends active sessions for this customer, and requires a password change at next login.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="bp-icon-btn" onClick={() => setCustToReset(null)}>Cancel</button>
              <button type="button" className="bp-btn-primary" onClick={handleConfirmResetCustomer}>Reset Password</button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Devices Modal */}
      {custDevicesModal && (
        <div className="bp-modal-backdrop" onClick={() => setCustDevicesModal(null)}>
          <div className="bp-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>Devices for {custDevicesModal.customer?.name}</h3>
            {!custDevicesModal.devices?.length ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--bp-text-muted)' }}>No devices linked to this customer.</p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {custDevicesModal.devices.map((dev) => (
                  <div key={dev.device_id} className="bp-list-row">
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{dev.device_id}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--bp-text-muted)' }}>{dev.os || 'Desktop'} · {dev.status}</div>
                    </div>
                    <button type="button" onClick={() => handleUnlinkDevice(dev.device_id)} className="bp-icon-btn danger" style={{ height: 30, fontSize: 12 }}>
                      Unlink
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="bp-btn-primary" onClick={() => setCustDevicesModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Customer Confirmation */}
      {custToDelete && (
        <div className="bp-modal-backdrop" onClick={() => setCustToDelete(null)}>
          <div className="bp-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0 }}>Delete {custToDelete.name}?</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--bp-text-muted)' }}>
              This permanently deletes the customer account ({custToDelete.user_id}), disconnects their devices, and frees 1 seat.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="bp-icon-btn" onClick={() => setCustToDelete(null)}>Cancel</button>
              <button type="button" className="bp-icon-btn danger" onClick={handleConfirmDeleteCustomer}>Delete Customer</button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (< 600px) */}
      <nav className="bp-bottom-nav" aria-label="Mobile navigation">
        {mobilePrimary.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.id} type="button" onClick={() => selectTab(item.id)} className={`bp-bottom-btn ${tab === item.id ? 'active' : ''}`}>
              <Icon size={18} />
              <span>{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => setMoreOpen(true)} className={`bp-bottom-btn ${moreOpen ? 'active' : ''}`}>
          <MoreHorizontal size={18} />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div className="bp-more-drawer" onClick={() => setMoreOpen(false)}>
          <div className="bp-more-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <strong style={{ fontSize: 15 }}>All Sections</strong>
              <button type="button" onClick={() => setMoreOpen(false)} className="bp-icon-btn" style={{ height: 32, padding: '0 8px' }}>
                <X size={15} />
              </button>
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" onClick={() => selectTab(item.id)} className={`bp-nav-item ${tab === item.id ? 'active' : ''}`}>
                  <span className="bp-nav-item-left">
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </span>
                  {item.planned && <span className="bp-planned-pill">Planned</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

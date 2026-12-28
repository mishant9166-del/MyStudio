import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function BusinessPortal({ account, onLogout }) {
  const isOwner = account?.role === 'owner';
  const [tab, setTab] = useState('overview'); // 'overview' | 'employees' | 'billing'
  const [data, setData] = useState({ company: null, licenses: [], devices: [], employees: [] });
  const [loading, setLoading] = useState(true);

  // Add employee form (Owner only)
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPassword, setEmpPassword] = useState('');
  const [empDept, setEmpDept] = useState('Studio');

  const fetchDashboard = async () => {
    const token = localStorage.getItem('mystudio_business_token');
    try {
      const res = await fetch(`${API_BASE}/api/business/dashboard`, {
        headers: { 'x-business-token': token || '' },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const json = await res.json();
      setData(json);
    } catch {
      toast.error('Failed to load business dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const handleAddEmployee = async (e) => {
    e.preventDefault();
    if (!isOwner) return;
    const token = localStorage.getItem('mystudio_business_token');
    try {
      const res = await fetch(`${API_BASE}/api/business/employees`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-business-token': token || '',
        },
        body: JSON.stringify({
          name: empName,
          email: empEmail,
          password: empPassword,
          department: empDept,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error || 'Could not add employee');
        return;
      }
      toast.success(`Added employee ${json.name}`);
      setEmpName('');
      setEmpEmail('');
      setEmpPassword('');
      fetchDashboard();
    } catch {
      toast.error('Network error adding employee');
    }
  };

  const handleToggleEmployee = async (emp) => {
    if (!isOwner) return;
    const token = localStorage.getItem('mystudio_business_token');
    const nextStatus = emp.status === 'Active' ? 'Suspended' : 'Active';
    await fetch(`${API_BASE}/api/business/employees/${emp.employee_id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-business-token': token || '',
      },
      body: JSON.stringify({ status: nextStatus }),
    });
    fetchDashboard();
  };

  const handleDeleteEmployee = async (emp) => {
    if (!isOwner) return;
    const token = localStorage.getItem('mystudio_business_token');
    await fetch(`${API_BASE}/api/business/employees/${emp.employee_id}`, {
      method: 'DELETE',
      headers: { 'x-business-token': token || '' },
    });
    toast.success('Employee removed');
    fetchDashboard();
  };

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#0f172a' }}>
      {/* Top Bar */}
      <header style={{
        background: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        padding: '14px 28px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '9px', background: '#0284c7', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Building2 size={18} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: '15px' }}>
              {account?.company_name || 'MyStudio Business'}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              {account?.name} ·{' '}
              <span style={{
                padding: '1px 7px',
                borderRadius: '999px',
                fontSize: '11px',
                fontWeight: 600,
                background: isOwner ? '#e0f2fe' : '#fef3c7',
                color: isOwner ? '#0369a1' : '#92400e',
              }}>
                {isOwner ? 'Business Owner' : 'Employee (Restricted)'}
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => setTab('overview')}
            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', background: tab === 'overview' ? '#0284c7' : '#fff', color: tab === 'overview' ? '#fff' : '#334155', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
          >
            Licenses &amp; Devices
          </button>
          <button
            onClick={() => setTab('employees')}
            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', background: tab === 'employees' ? '#0284c7' : '#fff', color: tab === 'employees' ? '#fff' : '#334155', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
          >
            Employees
          </button>
          <button
            onClick={() => setTab('billing')}
            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', background: tab === 'billing' ? '#0284c7' : '#fff', color: tab === 'billing' ? '#fff' : '#334155', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
          >
            Billing
          </button>
          <button
            onClick={onLogout}
            style={{ padding: '7px 12px', borderRadius: '8px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontWeight: 600, fontSize: '12.5px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </header>

      <main style={{ maxWidth: '1040px', margin: '0 auto', padding: '28px 20px' }}>
        {loading ? (
          <p style={{ color: '#64748b' }}>Loading company workspace...</p>
        ) : tab === 'overview' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
            <div style={{ background: '#fff', borderRadius: '14px', padding: '20px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', fontWeight: 700 }}>
                <KeyRound size={17} color="#0284c7" />
                Company Licenses ({data.licenses?.length || 0})
              </div>
              {data.licenses?.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>No licenses assigned yet.</p>
              ) : (
                data.licenses.map((lic) => (
                  <div key={lic._id || lic.license_key} style={{ padding: '10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: '8px', fontSize: '13px' }}>
                    <div style={{ fontWeight: 600, fontFamily: 'monospace' }}>{lic.license_key}</div>
                    <div style={{ color: '#64748b', fontSize: '12px', marginTop: '3px' }}>
                      Plan: {lic.plan} · Status: {lic.status} · Devices: {lic.devices_allowed}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div style={{ background: '#fff', borderRadius: '14px', padding: '20px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', fontWeight: 700 }}>
                <Monitor size={17} color="#0284c7" />
                Active Devices ({data.devices?.length || 0})
              </div>
              {data.devices?.length === 0 ? (
                <p style={{ fontSize: '13px', color: '#64748b' }}>No devices linked yet.</p>
              ) : (
                data.devices.map((dev) => (
                  <div key={dev._id || dev.device_id} style={{ padding: '10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: '8px', fontSize: '13px' }}>
                    <div style={{ fontWeight: 600 }}>{dev.device_name || dev.device_id}</div>
                    <div style={{ color: '#64748b', fontSize: '12px' }}>Key: {dev.license_key}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : tab === 'employees' ? (
          !isOwner ? (
            <div style={{ background: '#fff', borderRadius: '14px', padding: '32px', border: '1px solid #fed7aa', display: 'flex', alignItems: 'center', gap: '14px' }}>
              <ShieldAlert size={28} color="#d97706" />
              <div>
                <h3 style={{ margin: 0, fontSize: '16px' }}>Restricted Access</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b' }}>
                  Only the Business Owner can view, add, suspend, or remove employee accounts.
                </p>
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '20px', alignItems: 'start' }}>
              <form onSubmit={handleAddEmployee} style={{ background: '#fff', borderRadius: '14px', padding: '20px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, marginBottom: '14px' }}>
                  <Plus size={17} color="#0284c7" />
                  Add Employee Account
                </div>
                <input
                  type="text"
                  required
                  placeholder="Employee Name"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '10px', fontSize: '13px' }}
                />
                <input
                  type="email"
                  required
                  placeholder="Employee Email"
                  value={empEmail}
                  onChange={(e) => setEmpEmail(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '10px', fontSize: '13px' }}
                />
                <input
                  type="password"
                  required
                  placeholder="Temporary Password"
                  value={empPassword}
                  onChange={(e) => setEmpPassword(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '10px', fontSize: '13px' }}
                />
                <input
                  type="text"
                  placeholder="Department (e.g. Studio, Editing)"
                  value={empDept}
                  onChange={(e) => setEmpDept(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '14px', fontSize: '13px' }}
                />
                <button
                  type="submit"
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: 'none', background: '#0284c7', color: '#fff', fontWeight: 600, fontSize: '13.5px', cursor: 'pointer' }}
                >
                  Create Employee Login
                </button>
              </form>

              <div style={{ background: '#fff', borderRadius: '14px', padding: '20px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, marginBottom: '14px' }}>
                  <Users size={17} color="#0284c7" />
                  Employees ({data.employees?.length || 0})
                </div>
                {data.employees?.length === 0 ? (
                  <p style={{ fontSize: '13px', color: '#64748b' }}>No employees added yet.</p>
                ) : (
                  data.employees.map((emp) => (
                    <div key={emp.employee_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '8px' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '13.5px' }}>{emp.name}</div>
                        <div style={{ fontSize: '12px', color: '#64748b' }}>{emp.email} · {emp.department}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                          onClick={() => handleToggleEmployee(emp)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            background: emp.status === 'Active' ? '#dcfce7' : '#fee2e2',
                            color: emp.status === 'Active' ? '#166534' : '#991b1b',
                          }}
                        >
                          {emp.status}
                        </button>
                        <button
                          onClick={() => handleDeleteEmployee(emp)}
                          style={{ padding: '5px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fff', color: '#dc2626', cursor: 'pointer' }}
                          title="Remove employee"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )
        ) : !isOwner ? (
          <div style={{ background: '#fff', borderRadius: '14px', padding: '32px', border: '1px solid #fed7aa', display: 'flex', alignItems: 'center', gap: '14px' }}>
            <ShieldAlert size={28} color="#d97706" />
            <div>
              <h3 style={{ margin: 0, fontSize: '16px' }}>Billing Restricted</h3>
              <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#64748b' }}>
                Employees cannot view or modify company billing, plans, or upgrades. Contact your Business Owner.
              </p>
            </div>
          </div>
        ) : (
          <div style={{ background: '#fff', borderRadius: '14px', padding: '24px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '16px', marginBottom: '8px' }}>
              <CreditCard size={18} color="#0284c7" />
              Company Plan &amp; Billing
            </div>
            <p style={{ fontSize: '13.5px', color: '#475569' }}>
              Current Plan: <strong>{data.company?.plan || 'Trial'}</strong> · Account Status: <strong>{data.company?.status || 'Active'}</strong>
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

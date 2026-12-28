import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Search, Filter, Download, MoreVertical, Ban, CheckCircle, Clock, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import jsPDF from 'jspdf';
import 'jspdf-autotable';

export default function Licenses() {
  const [licenses, setLicenses] = useState([]);
  const [loading, setLoading] = useState(true);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');

  const filteredLicenses = Array.isArray(licenses) ? licenses.filter(lic => {
    const matchesSearch = (lic.license_key || '').toLowerCase().includes(searchQuery.toLowerCase()) || 
                          (lic.user_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (lic.user_id || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = filterStatus === 'All' || lic.status === filterStatus;
    return matchesSearch && matchesStatus;
  }) : [];

  const handleExport = () => {
    if (filteredLicenses.length === 0) return;
    
    const doc = new jsPDF();
    doc.text("MyStudio - Licenses Export", 14, 15);
    
    const headers = [["License Key", "User ID", "User Name", "Plan", "Status", "Expiry Date"]];
    const data = filteredLicenses.map(lic => [
      lic.license_key || 'N/A',
      lic.user_id || 'N/A',
      lic.user_name || 'N/A',
      lic.plan,
      lic.status,
      `${lic.devices_connected}/${lic.devices_allowed}`,
      lic.expiry_date ? new Date(lic.expiry_date).toLocaleDateString() : 'Never'
    ]);
    
    doc.autoTable({
      head: headers,
      body: data,
      startY: 20,
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [124, 58, 237] } // Primary purple color
    });
    
    doc.save("licenses_export.pdf");
  };

  const fetchLicenses = () => {
    fetch((import.meta.env.VITE_API_URL || 'http://localhost:3000') + '/api/licenses')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setLicenses(data);
        } else {
          console.error('API Error:', data);
          setLicenses([]);
        }
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchLicenses();
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section">
        <div>
          <h1 className="page-title">Licenses</h1>
          <p className="page-subtitle">Manage all software licenses and their status.</p>
        </div>
        <Link to="/dashboard/licenses/add" className="btn btn-primary" style={{ textDecoration: 'none' }}>
          Add New License
        </Link>
      </div>

      <div className="glass-card table-container">
        <div className="flex-between" style={{ padding: '20px' }}>
          <div className="search-box" style={{ width: '300px' }}>
            <Search size={18} className="search-icon" />
            <input 
              type="text" 
              placeholder="Search licenses..." 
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
                <option value="Expired">Expired</option>
                <option value="Blocked">Blocked</option>
              </select>
            <button className="btn btn-secondary" onClick={handleExport}><Download size={16}/> Export</button>
          </div>
        </div>

         <table>
          <thead>
            <tr>
              <th>License Key</th>
              <th>User ID</th>
              <th>User Name</th>
              <th>Plan</th>
              <th>Status</th>
              <th>Devices</th>
              <th>Expiry Date</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px' }}>Loading...</td></tr>
            ) : filteredLicenses.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '20px' }}>No licenses found.</td></tr>
            ) : filteredLicenses.map(lic => (
              <tr key={lic._id}>
                <td><span className="code-mono">{lic.license_key}</span></td>
                <td><span className="code-mono" style={{ background: 'var(--bg-page)', padding: '2px 6px', borderRadius: '4px' }}>{lic.user_id}</span></td>
                <td style={{ fontWeight: 500 }}>{lic.user_name}</td>
                <td>{lic.plan}</td>
                <td>
                  <span className={`badge badge-${lic.status.toLowerCase().replace(' ', '-')}`}>
                    {lic.status}
                  </span>
                </td>
                <td>
                  <span style={{ fontWeight: '500' }}>{lic.devices_allowed || 1}</span>
                </td>
                <td>{lic.expiry_date ? new Date(lic.expiry_date).toLocaleDateString() : 'Never'}</td>
        
       
              </tr>
                 ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}

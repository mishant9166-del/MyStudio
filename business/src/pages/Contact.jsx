import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Mail, Phone, MapPin, Edit2, Save, X, Plus, Trash2, MessageSquare, CheckCircle, Clock } from 'lucide-react';
import toast from 'react-hot-toast';

export default function Contact() {
  const [isEditing, setIsEditing] = useState(false);
  const [emails, setEmails] = useState(['admin@mystudio.com']);
  const [phones, setPhones] = useState(['+1 (555) 123-4567']);
  const [locations, setLocations] = useState(['MyStudio Headquarters\n123 Software Ave, Tech City']);
  
  const [editEmails, setEditEmails] = useState([]);
  const [editPhones, setEditPhones] = useState([]);
  const [editLocations, setEditLocations] = useState([]);
  
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchSettings();
    fetchMessages();
    
    // Poll for new messages every 3 seconds
    const intervalId = setInterval(() => {
      fetchMessages(true); // pass true to indicate silent fetch (no loading state reset)
    }, 3000);
    
    return () => clearInterval(intervalId);
  }, []);

  const fetchSettings = async () => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const res = await fetch(`${apiUrl}/api/contact-settings`);
      if (res.ok) {
        const data = await res.json();
        if (data.emails) setEmails(data.emails);
        if (data.phones) setPhones(data.phones);
        if (data.locations) setLocations(data.locations);
      }
    } catch (err) {
      console.error('Failed to fetch contact settings', err);
    }
  };

  const fetchMessages = async () => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const res = await fetch(`${apiUrl}/api/messages?t=${new Date().getTime()}`, {
        cache: 'no-store'
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data);
      }
    } catch (err) {
      console.error('Failed to fetch messages', err);
    } finally {
      setLoading(false);
    }
  };

  const markAsResolved = async (id) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const res = await fetch(`${apiUrl}/api/messages/${id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Resolved' })
      });
      if (res.ok) {
        toast.success("Message marked as resolved");
        fetchMessages();
      }
    } catch (err) {
      toast.error("Failed to update message status");
    }
  };

  const startEditing = () => {
    setEditEmails([...emails]);
    setEditPhones([...phones]);
    setEditLocations([...locations]);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
  };

  const saveSettings = async () => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const res = await fetch(`${apiUrl}/api/contact-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emails: editEmails.filter(e => e.trim()),
          phones: editPhones.filter(p => p.trim()),
          locations: editLocations.filter(l => l.trim())
        })
      });
      if (res.ok) {
        const data = await res.json();
        setEmails(data.emails);
        setPhones(data.phones);
        setLocations(data.locations);
        setIsEditing(false);
        toast.success("Contact settings updated!");
      } else {
        toast.error("Failed to update settings");
      }
    } catch (err) {
      toast.error("Error saving settings");
    }
  };

  const handleArrayChange = (setter, index, value) => {
    setter(prev => {
      const newArr = [...prev];
      newArr[index] = value;
      return newArr;
    });
  };

  const addToArray = (setter) => {
    setter(prev => [...prev, '']);
  };

  const removeFromArray = (setter, index) => {
    setter(prev => prev.filter((_, i) => i !== index));
  };

  if (loading) return <div>Loading...</div>;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="header-section" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 className="page-title">Messages & Contact Info</h1>
          <p className="page-subtitle">Manage your public contact information and view user inquiries.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '24px' }}>
        
        {/* Contact Information Settings */}
        <div className="glass-card" style={{ padding: '32px', height: 'fit-content' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
            <h3 style={{ fontSize: '20px' }}>Contact Details</h3>
            {!isEditing ? (
              <button className="btn btn-secondary" onClick={startEditing} style={{ padding: '6px 12px', fontSize: '13px' }}>
                <Edit2 size={14} /> Edit
              </button>
            ) : (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn" onClick={cancelEditing} style={{ padding: '6px 12px', fontSize: '13px', background: 'transparent' }}>
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={saveSettings} style={{ padding: '6px 12px', fontSize: '13px' }}>
                  Save
                </button>
              </div>
            )}
          </div>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            
            {/* Emails */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
              <div style={{ padding: '12px', background: 'rgba(124, 58, 237, 0.1)', borderRadius: '12px', color: 'var(--primary)' }}>
                <Mail size={24} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Emails</span>
                  {isEditing && <button onClick={() => addToArray(setEditEmails)} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}><Plus size={14}/> Add</button>}
                </div>
                {!isEditing ? (
                  emails.map((email, idx) => (
                    <div key={idx} style={{ fontWeight: '500', marginBottom: '4px' }}>{email}</div>
                  ))
                ) : (
                  editEmails.map((email, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                      <input type="email" className="input-field" value={email} onChange={(e) => handleArrayChange(setEditEmails, idx, e.target.value)} style={{ padding: '6px 10px', fontSize: '14px' }} />
                      <button onClick={() => removeFromArray(setEditEmails, idx)} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer' }}><Trash2 size={16}/></button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Phones */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
              <div style={{ padding: '12px', background: 'rgba(16, 185, 129, 0.1)', borderRadius: '12px', color: 'var(--success)' }}>
                <Phone size={24} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Phones</span>
                  {isEditing && <button onClick={() => addToArray(setEditPhones)} style={{ background: 'none', border: 'none', color: 'var(--success)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}><Plus size={14}/> Add</button>}
                </div>
                {!isEditing ? (
                  phones.map((phone, idx) => (
                    <div key={idx} style={{ fontWeight: '500', marginBottom: '4px' }}>{phone}</div>
                  ))
                ) : (
                  editPhones.map((phone, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                      <input type="text" className="input-field" value={phone} onChange={(e) => handleArrayChange(setEditPhones, idx, e.target.value)} style={{ padding: '6px 10px', fontSize: '14px' }} />
                      <button onClick={() => removeFromArray(setEditPhones, idx)} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer' }}><Trash2 size={16}/></button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Locations */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
              <div style={{ padding: '12px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: '12px', color: 'var(--warning)' }}>
                <MapPin size={24} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Locations</span>
                  {isEditing && <button onClick={() => addToArray(setEditLocations)} style={{ background: 'none', border: 'none', color: 'var(--warning)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}><Plus size={14}/> Add</button>}
                </div>
                {!isEditing ? (
                  locations.map((loc, idx) => (
                    <div key={idx} style={{ fontWeight: '500', marginBottom: '12px', whiteSpace: 'pre-wrap' }}>{loc}</div>
                  ))
                ) : (
                  editLocations.map((loc, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                      <textarea className="input-field" value={loc} onChange={(e) => handleArrayChange(setEditLocations, idx, e.target.value)} style={{ padding: '6px 10px', fontSize: '14px', minHeight: '60px' }} />
                      <button onClick={() => removeFromArray(setEditLocations, idx)} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer' }}><Trash2 size={16}/></button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Message Inbox */}
        <div className="glass-card" style={{ padding: '32px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <MessageSquare size={24} style={{ color: 'var(--primary)' }} />
            <h3 style={{ fontSize: '20px', margin: 0 }}>Message Inbox</h3>
          </div>
          
          {messages.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
              No messages found.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {messages.map(msg => (
                <div key={msg._id} style={{ 
                  padding: '20px', 
                  borderRadius: '12px', 
                  background: msg.status === 'Resolved' ? 'var(--bg-page)' : 'rgba(124, 58, 237, 0.05)',
                  border: `1px solid ${msg.status === 'Resolved' ? 'var(--border-light)' : 'rgba(124, 58, 237, 0.2)'}`
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <div style={{ fontWeight: '600', fontSize: '16px' }}>{msg.subject}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                      <Clock size={12} /> {new Date(msg.createdAt).toLocaleString()}
                    </div>
                  </div>
                  
                  <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    From: <strong>{msg.firstName} {msg.lastName}</strong> ({msg.email})
                  </div>
                  
                  <div style={{ fontSize: '14px', lineHeight: '1.6', marginBottom: '16px', color: 'var(--text-main)', whiteSpace: 'pre-wrap' }}>
                    {msg.message}
                  </div>
                  
                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-light)', paddingTop: '12px' }}>
                    {msg.status !== 'Resolved' ? (
                      <button onClick={() => markAsResolved(msg._id)} className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '13px' }}>
                        <CheckCircle size={14} style={{ color: 'var(--success)' }} /> Mark as Resolved
                      </button>
                    ) : (
                      <span style={{ fontSize: '13px', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <CheckCircle size={14} /> Resolved
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </motion.div>
  );
}

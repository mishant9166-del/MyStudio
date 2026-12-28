import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Mail, Phone, MapPin, Send } from 'lucide-react';
import toast from 'react-hot-toast';

export default function PublicContact() {
  const [emails, setEmails] = useState([]);
  const [phones, setPhones] = useState([]);
  const [locations, setLocations] = useState([]);
  
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    subject: '',
    message: ''
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';
      const res = await fetch(`${apiUrl}/api/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      
      if (res.ok) {
        toast.success("Message sent successfully! We'll get back to you soon.");
        setFormData({ firstName: '', lastName: '', email: '', subject: '', message: '' });
      } else {
        toast.error("Failed to send message. Please try again later.");
      }
    } catch (err) {
      toast.error("Error sending message.");
    }
    setSubmitting(false);
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-body)', padding: '40px 20px', display: 'flex', justifyContent: 'center' }}>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        style={{ width: '100%', maxWidth: '1000px' }}
      >
        <div style={{ textAlign: 'center', marginBottom: '40px' }}>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 'bold', color: 'var(--text-main)', marginBottom: '10px' }}>Contact MyStudio</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>Have questions? We'd love to hear from you.</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '30px' }}>
          
          {/* Contact Information */}
          <div className="glass-card" style={{ padding: '32px' }}>
            <h3 style={{ marginBottom: '24px', fontSize: '20px' }}>Contact Information</h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              
              {/* Emails */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                <div style={{ padding: '12px', background: 'rgba(124, 58, 237, 0.1)', borderRadius: '12px', color: 'var(--primary)' }}>
                  <Mail size={24} />
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '4px' }}>Email Us</div>
                  {emails.length === 0 && <div style={{ fontWeight: '500' }}>support@mystudio.com</div>}
                  {emails.map((email, idx) => (
                    <div key={idx} style={{ fontWeight: '500', marginBottom: '4px' }}>{email}</div>
                  ))}
                </div>
              </div>

              {/* Phones */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                <div style={{ padding: '12px', background: 'rgba(16, 185, 129, 0.1)', borderRadius: '12px', color: 'var(--success)' }}>
                  <Phone size={24} />
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '4px' }}>Call Us</div>
                  {phones.length === 0 && <div style={{ fontWeight: '500' }}>+1 (555) 123-4567</div>}
                  {phones.map((phone, idx) => (
                    <div key={idx} style={{ fontWeight: '500', marginBottom: '4px' }}>{phone}</div>
                  ))}
                </div>
              </div>

              {/* Locations */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                <div style={{ padding: '12px', background: 'rgba(245, 158, 11, 0.1)', borderRadius: '12px', color: 'var(--warning)' }}>
                  <MapPin size={24} />
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '14px', marginBottom: '4px' }}>Location</div>
                  {locations.length === 0 && <div style={{ fontWeight: '500', whiteSpace: 'pre-wrap' }}>MyStudio Headquarters</div>}
                  {locations.map((loc, idx) => (
                    <div key={idx} style={{ fontWeight: '500', marginBottom: '12px', whiteSpace: 'pre-wrap' }}>{loc}</div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Contact Form */}
          <div className="glass-card" style={{ padding: '40px' }}>
            <h3 style={{ marginBottom: '24px', fontSize: '20px' }}>Send us a Message</h3>
            
            <form style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} onSubmit={handleSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>First Name</label>
                  <input type="text" name="firstName" className="input-field" placeholder="John" value={formData.firstName} onChange={handleChange} required />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Last Name</label>
                  <input type="text" name="lastName" className="input-field" placeholder="Doe" value={formData.lastName} onChange={handleChange} required />
                </div>
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Email Address</label>
                <input type="email" name="email" className="input-field" placeholder="john@example.com" value={formData.email} onChange={handleChange} required />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Subject</label>
                <input type="text" name="subject" className="input-field" placeholder="How can we help you?" value={formData.subject} onChange={handleChange} required />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)' }}>Message</label>
                <textarea name="message" className="input-field" rows="5" placeholder="Your message here..." value={formData.message} onChange={handleChange} required style={{ resize: 'vertical' }}></textarea>
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', marginTop: '8px', padding: '12px' }} disabled={submitting}>
                <Send size={18} /> {submitting ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </div>

        </div>
      </motion.div>
    </div>
  );
}

import React, { useEffect, useState, useCallback } from 'react';
import { LifeBuoy, Plus, Trash2, Edit2, Send, MessageSquare, BookOpen, Eye, EyeOff, PhoneCall } from 'lucide-react';
import toast from 'react-hot-toast';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';
const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];

export default function SupportTickets() {
  const [section, setSection] = useState('tickets');

  // Tickets state
  const [tickets, setTickets] = useState([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [talkOnly, setTalkOnly] = useState(false);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [replyTexts, setReplyTexts] = useState({});
  const [sendingReply, setSendingReply] = useState('');

  // Help articles state
  const [articles, setArticles] = useState([]);
  const [loadingArticles, setLoadingArticles] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [articleForm, setArticleForm] = useState({
    title: '',
    category: 'General',
    content: '',
    published: true,
  });
  const [savingArticle, setSavingArticle] = useState(false);

  const fetchTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'All') params.set('status', statusFilter);
      if (talkOnly) params.set('talk_to_person', 'true');
      const res = await fetch(`${API_BASE}/api/admin/tickets?${params.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load tickets');
      const data = await res.json();
      setTickets(Array.isArray(data) ? data : (data.tickets || []));
    } catch (err) {
      toast.error(err.message || 'Could not load tickets');
    } finally {
      setLoadingTickets(false);
    }
  }, [statusFilter, talkOnly]);

  const fetchArticles = useCallback(async () => {
    setLoadingArticles(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/help-articles`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to load help articles');
      const data = await res.json();
      setArticles(Array.isArray(data) ? data : (data.articles || []));
    } catch (err) {
      toast.error(err.message || 'Could not load help articles');
    } finally {
      setLoadingArticles(false);
    }
  }, []);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  useEffect(() => {
    fetchArticles();
  }, [fetchArticles]);

  const handleStatusChange = async (ticketId, status) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to update status');
      toast.success(`Status updated to ${status}`);
      fetchTickets();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAdminReply = async (ticketId) => {
    const body = (replyTexts[ticketId] || '').trim();
    if (!body) return toast.error('Reply message cannot be empty');
    setSendingReply(ticketId);
    try {
      const res = await fetch(`${API_BASE}/api/admin/tickets/${ticketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to send reply');
      toast.success('Reply sent');
      setReplyTexts((prev) => ({ ...prev, [ticketId]: '' }));
      fetchTickets();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSendingReply('');
    }
  };

  const handleSaveArticle = async (e) => {
    e.preventDefault();
    if (!articleForm.title.trim() || !articleForm.content.trim()) {
      return toast.error('Title and content are required');
    }
    setSavingArticle(true);
    try {
      const url = editingId
        ? `${API_BASE}/api/admin/help-articles/${editingId}`
        : `${API_BASE}/api/admin/help-articles`;
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(articleForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to save article');
      toast.success(editingId ? 'Article updated' : 'Article created');
      setEditingId(null);
      setArticleForm({ title: '', category: 'General', content: '', published: true });
      fetchArticles();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingArticle(false);
    }
  };

  const handleEditArticle = (art) => {
    setEditingId(art._id);
    setArticleForm({
      title: art.title || '',
      category: art.category || 'General',
      content: art.content || '',
      published: art.published !== false,
    });
  };

  const handleTogglePublish = async (art) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/help-articles/${art._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ published: !art.published }),
      });
      if (!res.ok) throw new Error('Failed to update publish state');
      toast.success(art.published ? 'Article unpublished' : 'Article published');
      fetchArticles();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteArticle = async (id) => {
    if (!window.confirm('Delete this help article?')) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/help-articles/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to delete article');
      toast.success('Article deleted');
      if (editingId === id) {
        setEditingId(null);
        setArticleForm({ title: '', category: 'General', content: '', published: true });
      }
      fetchArticles();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const statusBadgeStyle = (status) => {
    const map = {
      Open: { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
      'In Progress': { bg: '#fefce8', color: '#a16207', border: '#fde68a' },
      Resolved: { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' },
      Closed: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
    };
    const s = map[status] || map.Open;
    return {
      padding: '3px 10px',
      borderRadius: 999,
      fontSize: 12,
      fontWeight: 600,
      background: s.bg,
      color: s.color,
      border: `1px solid ${s.border}`,
      display: 'inline-block',
    };
  };

  return (
    <div style={{ padding: '24px', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, display: 'flex', alignItems: 'center', gap: 8 }}>
            <LifeBuoy size={22} /> Help Center & Support Tickets
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#64748b' }}>
            Reply to business support tickets and manage Help Center articles.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => setSection('tickets')}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              background: section === 'tickets' ? '#2563eb' : '#fff',
              color: section === 'tickets' ? '#fff' : '#0f172a',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <MessageSquare size={15} /> Support Tickets ({tickets.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('articles')}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              background: section === 'articles' ? '#2563eb' : '#fff',
              color: section === 'articles' ? '#fff' : '#0f172a',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <BookOpen size={15} /> Help Center Articles ({articles.length})
          </button>
        </div>
      </div>

      {section === 'tickets' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', background: '#fff', padding: 14, borderRadius: 12, border: '1px solid #e2e8f0' }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>
              Status:{' '}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{ marginLeft: 6, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1' }}
              >
                <option value="All">All</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={talkOnly}
                onChange={(e) => setTalkOnly(e.target.checked)}
              />
              <PhoneCall size={14} /> Talk to a person only
            </label>
          </div>

          {loadingTickets ? (
            <div style={{ padding: 24, color: '#64748b' }}>Loading support tickets...</div>
          ) : tickets.length === 0 ? (
            <div style={{ padding: 24, background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', color: '#64748b' }}>
              No support tickets match the selected filters.
            </div>
          ) : (
            tickets.map((t) => (
              <div key={t._id} style={{ background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', padding: 16, display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 16 }}>{t.subject}</strong>
                      <span style={statusBadgeStyle(t.status)}>{t.status}</span>
                      {t.talk_to_person && (
                        <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <PhoneCall size={12} /> Talk to a person
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 4 }}>
                      {t.company_name || t.business_id} · {t.business_id} · By {t.created_by_name} ({t.created_by_role}) · Category: {t.category} · {new Date(t.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <select
                    aria-label={`Status for ${t.subject}`}
                    value={t.status}
                    onChange={(e) => handleStatusChange(t._id, e.target.value)}
                    style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'grid', gap: 8, background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                  {(t.messages || []).map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        background: m.sender_role === 'admin' ? '#eff6ff' : '#fff',
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                        {m.sender_name || m.sender_role} ({m.sender_role}) · {m.createdAt ? new Date(m.createdAt).toLocaleString() : ''}
                      </div>
                      <div style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{m.body}</div>
                      {m.attachment?.data_url && (
                        <div style={{ marginTop: 8 }}>
                          <a href={m.attachment.data_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#2563eb', display: 'inline-block', marginBottom: 4 }}>
                            {m.attachment.filename || 'Screenshot'} ({Math.round((m.attachment.size_bytes || 0) / 1024)} KB)
                          </a>
                          <div>
                            <img
                              src={m.attachment.data_url}
                              alt={m.attachment.filename || 'Ticket screenshot'}
                              style={{ maxWidth: 320, maxHeight: 200, borderRadius: 8, border: '1px solid #cbd5e1', display: 'block' }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    placeholder="Write an admin reply..."
                    value={replyTexts[t._id] || ''}
                    onChange={(e) => setReplyTexts((prev) => ({ ...prev, [t._id]: e.target.value }))}
                    style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13.5 }}
                  />
                  <button
                    type="button"
                    disabled={sendingReply === t._id}
                    onClick={() => handleAdminReply(t._id)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: '#2563eb',
                      color: '#fff',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Send size={14} /> {sendingReply === t._id ? 'Sending...' : 'Reply'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'articles' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
          <form onSubmit={handleSaveArticle} style={{ background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', padding: 16, display: 'grid', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>
              {editingId ? 'Edit Help Article' : 'New Help Article'}
            </h2>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>Title *</label>
              <input
                required
                value={articleForm.title}
                onChange={(e) => setArticleForm({ ...articleForm, title: e.target.value })}
                placeholder="e.g. How to link your desktop device"
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
              />
            </div>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>Category</label>
              <input
                value={articleForm.category}
                onChange={(e) => setArticleForm({ ...articleForm, category: e.target.value })}
                placeholder="General, Licensing, Studio, Billing"
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
              />
            </div>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>Content *</label>
              <textarea
                required
                rows={6}
                value={articleForm.content}
                onChange={(e) => setArticleForm({ ...articleForm, content: e.target.value })}
                placeholder="Write step-by-step instructions..."
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', boxSizing: 'border-box', fontFamily: 'inherit' }}
              />
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={articleForm.published}
                onChange={(e) => setArticleForm({ ...articleForm, published: e.target.checked })}
              />
              Published (visible in Business Help Center)
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="submit"
                disabled={savingArticle}
                style={{
                  padding: '9px 14px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#2563eb',
                  color: '#fff',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Plus size={15} /> {savingArticle ? 'Saving...' : editingId ? 'Update Article' : 'Create Article'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setArticleForm({ title: '', category: 'General', content: '', published: true });
                  }}
                  style={{ padding: '9px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div style={{ display: 'grid', gap: 12 }}>
            {loadingArticles ? (
              <div style={{ padding: 20, color: '#64748b' }}>Loading articles...</div>
            ) : articles.length === 0 ? (
              <div style={{ padding: 20, background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', color: '#64748b' }}>
                No help articles yet. Create your first article on the left.
              </div>
            ) : (
              articles.map((art) => (
                <div key={art._id} style={{ background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', padding: 14, display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: 15 }}>{art.title}</strong>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                        Category: {art.category} · {art.published ? 'Published' : 'Draft'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        title={art.published ? 'Unpublish' : 'Publish'}
                        onClick={() => handleTogglePublish(art)}
                        style={{ padding: 6, borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
                      >
                        {art.published ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        type="button"
                        title="Edit article"
                        onClick={() => handleEditArticle(art)}
                        style={{ padding: 6, borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        title="Delete article"
                        onClick={() => handleDeleteArticle(art._id)}
                        style={{ padding: 6, borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 13, color: '#334155', whiteSpace: 'pre-wrap' }}>{art.content}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

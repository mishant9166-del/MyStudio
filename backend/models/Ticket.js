const mongoose = require('mongoose');

const ticketMessageSchema = new mongoose.Schema({
  sender_role: { type: String, enum: ['owner', 'employee', 'admin'], required: true },
  sender_name: { type: String, default: '' },
  body: { type: String, required: true },
  attachment: {
    filename: { type: String, default: '' },
    mime_type: { type: String, default: '' },
    size_bytes: { type: Number, default: 0 },
    data_url: { type: String, default: '' },
  },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const ticketSchema = new mongoose.Schema({
  business_id: { type: String, required: true, index: true },
  company_name: { type: String, default: '' },
  created_by_id: { type: String, default: '' },
  created_by_name: { type: String, default: '' },
  created_by_role: { type: String, default: 'owner' },
  subject: { type: String, required: true, trim: true },
  category: { type: String, default: 'General', trim: true },
  status: { type: String, enum: ['Open', 'In Progress', 'Resolved', 'Closed'], default: 'Open' },
  talk_to_person: { type: Boolean, default: false },
  messages: { type: [ticketMessageSchema], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('Ticket', ticketSchema);

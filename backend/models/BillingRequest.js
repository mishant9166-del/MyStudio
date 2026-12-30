const mongoose = require('mongoose');

const billingRequestSchema = new mongoose.Schema({
  business_id: { type: String, required: true, index: true },
  company_name: { type: String, default: '' },
  requested_by: { type: String, default: '' },
  type: { type: String, enum: ['upgrade', 'extra_seats'], required: true },
  requested_plan: { type: String, default: '' },
  requested_seats: { type: Number, default: 0 },
  notes: { type: String, default: '' },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
  admin_notes: { type: String, default: '' },
  reviewed_at: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('BillingRequest', billingRequestSchema);

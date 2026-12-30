const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema({
  invoice_number: { type: String, required: true, unique: true },
  business_id: { type: String, required: true, index: true },
  seller_name: { type: String, default: '' },
  seller_address: { type: String, default: '' },
  seller_email: { type: String, default: '' },
  seller_phone: { type: String, default: '' },
  seller_gst: { type: String, default: '' },
  company_name: { type: String, default: '' },
  buyer_email: { type: String, default: '' },
  buyer_address: { type: String, default: '' },
  buyer_gst: { type: String, default: '' },
  description: { type: String, required: true },
  subtotal: { type: Number, required: true, min: 0 },
  tax_rate_percent: { type: Number, default: 0 },
  tax_amount: { type: Number, default: 0 },
  total: { type: Number, required: true, min: 0 },
  payment_method: { type: String, default: 'Manual' },
  payment_reference: { type: String, default: '' },
  paid_at: { type: Date, default: Date.now },
  status: { type: String, enum: ['Paid', 'Pending'], default: 'Paid' },
}, { timestamps: true });

module.exports = mongoose.model('Invoice', invoiceSchema);

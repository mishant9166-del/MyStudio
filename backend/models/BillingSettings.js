const mongoose = require('mongoose');

const billingSettingsSchema = new mongoose.Schema({
  company_name: { type: String, default: '' },
  address: { type: String, default: '' },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  gst_number: { type: String, default: '' },
  tax_rate_percent: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('BillingSettings', billingSettingsSchema);

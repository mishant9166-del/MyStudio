const mongoose = require('mongoose');

const licenseSchema = new mongoose.Schema({
  license_key: { type: String, required: true, unique: true },
  user_name: { type: String, required: true },
  user_email: { type: String, required: true },
  user_id: { type: String, required: true },
  business_id: { type: String, default: null, index: true },
  plan: { type: String, required: true },
  status: { type: String, enum: ['Active', 'Blocked', 'Expired'], default: 'Active' },
  devices_allowed: { type: Number, default: 1 },
  devices_connected: { type: Number, default: 0 },
  start_date: { type: Date, default: Date.now },
  expiry_date: { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('License', licenseSchema);

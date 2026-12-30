const mongoose = require('mongoose');

const deviceSchema = new mongoose.Schema({
  device_id: { type: String, required: true, unique: true },
  user_name: { type: String, required: true },
  user_id: { type: String, required: true },
  business_id: { type: String, default: null, index: true },
  os: { type: String, default: 'Unknown' },
  obs_version: { type: String, default: 'Unknown' },
  ip_address: { type: String },
  status: { type: String, enum: ['Online', 'Offline', 'Blocked'], default: 'Offline' },
  last_seen: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = mongoose.model('Device', deviceSchema);

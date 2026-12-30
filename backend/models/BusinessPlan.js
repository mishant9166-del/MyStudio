const mongoose = require('mongoose');

const businessPlanSchema = new mongoose.Schema({
  business_id: { type: String, required: true, index: true },
  name: { type: String, required: true, trim: true },
  duration_days: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 0 },
  device_limit: { type: Number, required: true, min: 1 },
  features: { type: [String], default: [] },
  created_by: { type: String, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('BusinessPlan', businessPlanSchema);

const mongoose = require('mongoose');

const customerSubscriptionSchema = new mongoose.Schema({
  business_id: { type: String, required: true, index: true },
  customer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  customer_user_id: { type: String, required: true, index: true },
  plan_id: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessPlan' },
  plan_name: { type: String, required: true },
  price: { type: Number, default: 0 },
  device_limit: { type: Number, default: 1 },
  features: { type: [String], default: [] },
  status: { type: String, enum: ['Active', 'Paused', 'Cancelled', 'Expired'], default: 'Active' },
  start_date: { type: Date, default: Date.now },
  expiry_date: { type: Date, required: true },
}, { timestamps: true });

module.exports = mongoose.model('CustomerSubscription', customerSubscriptionSchema);

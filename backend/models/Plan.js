const mongoose = require('mongoose');



const PlanSchema = new mongoose.Schema({
    name: { type: String, required: true },
    plan_type: { type: String, enum: ['User Plan', 'Admin Panel', 'Business Plan'], default: 'User Plan' },
    no_of_devices: { type: Number, default: 1 },
    seats: { type: Number, default: 1 },
    employee_limit: { type: Number, default: 10 },
    devices_per_seat: { type: Number, default: 1 },
    features: { type: [String], default: [] },
    price: { type: Number, required: true },
    duration_days: { type: Number, required: true, default: 30 },
    description: { type: String, default: '' },
    colorTheme: { type: String, default: 'primary' },
    ai_tier: { type: String, enum: ['none', 'low', 'high'], default: 'low' },
    allow_own_ai_key: { type: Boolean, default: true },
    ai_limits: {
        daily_requests: { type: Number, default: 10 },
        weekly_requests: { type: Number, default: 40 },
        monthly_requests: { type: Number, default: 120 },
        daily_tokens: { type: Number, default: 20000 },
        weekly_tokens: { type: Number, default: 80000 },
        monthly_tokens: { type: Number, default: 250000 },
        business_monthly_requests: { type: Number, default: 500 },
        business_monthly_tokens: { type: Number, default: 1000000 },
    },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Plan', PlanSchema);

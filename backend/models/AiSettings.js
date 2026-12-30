const mongoose = require('mongoose');

const aiSettingsSchema = new mongoose.Schema({
    key: { type: String, default: 'default', unique: true },
    monthly_budget_usd: { type: Number, default: 50 },
    kill_switch: { type: Boolean, default: false },
    current_month_key: { type: String, default: '' },
    current_month_spend_usd: { type: Number, default: 0 },
    default_model: { type: String, default: 'gemini-3.5-flash-lite' },
    input_cost_per_1m_usd: { type: Number, default: 0.30 },
    output_cost_per_1m_usd: { type: Number, default: 2.50 },
    self_signup_ai_enabled: { type: Boolean, default: false },
    self_signup_ai_limits: {
        daily_requests: { type: Number, default: 3 },
        weekly_requests: { type: Number, default: 10 },
        monthly_requests: { type: Number, default: 20 },
        daily_tokens: { type: Number, default: 5000 },
        weekly_tokens: { type: Number, default: 15000 },
        monthly_tokens: { type: Number, default: 30000 },
    },
    updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('AiSettings', aiSettingsSchema);

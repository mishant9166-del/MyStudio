const mongoose = require('mongoose');

const aiUsageSchema = new mongoose.Schema({
    scope: { type: String, enum: ['user', 'business'], required: true },
    business_id: { type: String, default: '' },
    user_id: { type: String, default: '' },
    period_type: { type: String, enum: ['daily', 'weekly', 'monthly'], required: true },
    period_key: { type: String, required: true },
    requests_used: { type: Number, default: 0 },
    tokens_used: { type: Number, default: 0 },
    cost_usd: { type: Number, default: 0 },
    reset_at: { type: Date, required: true },
    updatedAt: { type: Date, default: Date.now },
});

aiUsageSchema.index({ scope: 1, business_id: 1, user_id: 1, period_type: 1, period_key: 1 }, { unique: true });

module.exports = mongoose.model('AiUsage', aiUsageSchema);

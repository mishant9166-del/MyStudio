const mongoose = require('mongoose');

const aiAuditLogSchema = new mongoose.Schema({
    session_id: { type: String, default: '' },
    business_id: { type: String, default: '' },
    user_id: { type: String, required: true },
    ai_tier: { type: String, default: 'low' },
    event_type: {
        type: String,
        enum: [
            'consent_accepted',
            'chat',
            'diagnostics',
            'blocked_quota',
            'blocked_budget',
            'blocked_kill_switch',
            'session_timeout',
            'fix_proposed',
            'fix_confirmed',
            'fix_applied',
            'fix_undone',
            'fix_rejected',
            'error',
        ],
        required: true,
    },
    action_id: { type: String, default: '' },
    action_type: { type: String, default: '' },
    risk_level: { type: String, default: '' },
    consent_given: { type: Boolean, default: false },
    model: { type: String, default: '' },
    prompt_tokens: { type: Number, default: 0 },
    completion_tokens: { type: Number, default: 0 },
    total_tokens: { type: Number, default: 0 },
    estimated_cost_usd: { type: Number, default: 0 },
    redacted_summary: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
});

aiAuditLogSchema.index({ business_id: 1, createdAt: -1 });
aiAuditLogSchema.index({ user_id: 1, createdAt: -1 });

module.exports = mongoose.model('AiAuditLog', aiAuditLogSchema);

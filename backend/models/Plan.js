const mongoose = require('mongoose');



const PlanSchema = new mongoose.Schema({
    name: { type: String, required: true },
    plan_type: { type: String, enum: ['User Plan', 'Admin Panel', 'Business Plan'], default: 'User Plan' },
    no_of_devices: { type: Number, default: 1 },
    price: { type: Number, required: true },
    duration_days: { type: Number, required: true, default: 30 },
    description: { type: String, default: '' },
    colorTheme: { type: String, default: 'primary' },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Plan', PlanSchema);

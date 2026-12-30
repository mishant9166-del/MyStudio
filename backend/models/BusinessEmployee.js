const mongoose = require('mongoose');

const businessEmployeeSchema = new mongoose.Schema({
    employee_id: { type: String, required: true, unique: true },
    owner_client_id: { type: String, required: true, index: true },
    business_id: { type: String, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    must_change_password: { type: Boolean, default: false },
    token_version: { type: Number, default: 1 },
    department: { type: String, default: 'Studio' },
    status: { type: String, enum: ['Active', 'Suspended'], default: 'Active' },
    restrictions: {
        canManageBilling: { type: Boolean, default: false },
        canManageEmployees: { type: Boolean, default: false },
        canManageLicenses: { type: Boolean, default: false },
        canManageCustomers: { type: Boolean, default: false },
        canViewAnalytics: { type: Boolean, default: true },
    },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('BusinessEmployee', businessEmployeeSchema);

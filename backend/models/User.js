const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    user_id: { type: String, required: true, unique: true },
    email: { type: String, unique: true, sparse: true },
    phone: { type: String, unique: true, sparse: true },
    password: { type: String, required: true },
    name: { type: String, default: '' },
    role: { type: String, enum: ['user', 'customer', 'owner', 'employee', 'admin'], default: 'user' },
    business_id: { type: String, default: null, index: true },
    must_change_password: { type: Boolean, default: false },
    token_version: { type: Number, default: 1 },
    created_by: { type: String, default: null },
    status: { type: String, default: 'Active' },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('User', userSchema);

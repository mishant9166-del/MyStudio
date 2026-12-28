const mongoose = require('mongoose');

const businessClientSchema = new mongoose.Schema({
    client_id: { type: String, required: true, unique: true },
    company_name: { type: String, required: true },
    contact_name: { type: String, default: '' },
    email: { type: String, unique: true, sparse: true },
    phone: { type: String, unique: true, sparse: true },
    password: { type: String, default: '' },
    plan: { type: String, default: '' },
    status: { type: String, default: 'Active' },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('BusinessClient', businessClientSchema);

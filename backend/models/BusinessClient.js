const mongoose = require('mongoose');

const businessClientSchema = new mongoose.Schema({
    client_id: { type: String, required: true, unique: true },
    company_name: { type: String, required: true },
    contact_name: { type: String, default: '' },
    email: { type: String, unique: true, sparse: true },
    phone: { type: String, unique: true, sparse: true },
    address: { type: String, default: '' },
    gst_number: { type: String, default: '' },
    password: { type: String, default: '' },
    must_change_password: { type: Boolean, default: false },
    token_version: { type: Number, default: 1 },
    plan: { type: String, default: '' },
    seats: { type: Number, default: 5 },
    employee_limit: { type: Number, default: 10 },
    devices_per_seat: { type: Number, default: 2 },
    features: { type: [String], default: [] },
    price: { type: Number, default: 0 },
    start_date: { type: Date, default: null },
    expiry_date: { type: Date, default: null },
    status: { type: String, default: 'Active' },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('BusinessClient', businessClientSchema);

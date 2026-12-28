const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  transaction_id: { type: String, required: true, unique: true },
  user_name: { type: String, required: true },
  user_id: { type: String, required: true },
  amount: { type: String, required: true },
  gateway: { type: String, required: true },
  status: { type: String, enum: ['Success', 'Pending', 'Refunded'], default: 'Success' },
  date: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = mongoose.model('Transaction', transactionSchema);

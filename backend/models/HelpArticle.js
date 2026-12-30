const mongoose = require('mongoose');

const helpArticleSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  category: { type: String, default: 'General', trim: true },
  content: { type: String, required: true },
  published: { type: Boolean, default: true },
}, { timestamps: true });

module.exports = mongoose.model('HelpArticle', helpArticleSchema);

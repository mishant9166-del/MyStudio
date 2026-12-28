const mongoose = require('mongoose');

const ContactSettingsSchema = new mongoose.Schema({
    emails: { type: [String], default: ['admin@mystudio.com'] },
    phones: { type: [String], default: ['+1 (555) 123-4567'] },
    locations: { type: [String], default: ['MyStudio Headquarters\n123 Software Ave, Tech City'] },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ContactSettings', ContactSettingsSchema);

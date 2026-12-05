require('dotenv').config();
const mongoose = require('mongoose');
const License = require('./models/License');

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/mystudio').then(async () => {
  await License.deleteMany({});
  console.log('Deleted all fake licenses');
  process.exit(0);
});

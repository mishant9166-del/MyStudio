const path = require('node:path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const BusinessClient = require('../models/BusinessClient');
const BusinessEmployee = require('../models/BusinessEmployee');
const License = require('../models/License');
const Device = require('../models/Device');
const User = require('../models/User');

async function main() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGO_URI is not set in backend/.env');

  await mongoose.connect(uri);

  // 1. Employees always inherit business_id from owner_client_id
  const employees = await BusinessEmployee.find({
    $or: [{ business_id: { $exists: false } }, { business_id: null }, { business_id: '' }],
  });
  let empUpdated = 0;
  for (const emp of employees) {
    if (emp.owner_client_id) {
      emp.business_id = emp.owner_client_id;
      await emp.save();
      empUpdated++;
    }
  }

  // 2. Licenses & Devices explicitly owned by a BusinessClient.client_id
  const clients = await BusinessClient.find({}, 'client_id').lean();
  const clientIds = clients.map((c) => c.client_id).filter(Boolean);

  const licRes = clientIds.length
    ? await License.updateMany(
        { user_id: { $in: clientIds }, $or: [{ business_id: { $exists: false } }, { business_id: null }] },
        [{ $set: { business_id: '$user_id' } }],
        { updatePipeline: true }
      )
    : { modifiedCount: 0 };

  const devRes = clientIds.length
    ? await Device.updateMany(
        { user_id: { $in: clientIds }, $or: [{ business_id: { $exists: false } }, { business_id: null }] },
        [{ $set: { business_id: '$user_id' } }],
        { updatePipeline: true }
      )
    : { modifiedCount: 0 };

  // 3. Existing self-signup Users stay with business_id: null (never guessed)
  const selfSignupCount = await User.countDocuments({
    $or: [{ business_id: { $exists: false } }, { business_id: null }],
  });

  console.log(
    JSON.stringify({
      employeesUpdated: empUpdated,
      licensesUpdated: licRes.modifiedCount || 0,
      devicesUpdated: devRes.modifiedCount || 0,
      usersWithoutBusiness: selfSignupCount,
    })
  );
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Migration 1B failed:', err);
  process.exit(1);
});

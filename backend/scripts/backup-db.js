const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { EJSON } = require('bson');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function main() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGO_URI is not set in backend/.env');
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  const collections = await db.listCollections().toArray();
  const backup = {
    createdAt: new Date().toISOString(),
    databaseName: db.databaseName,
    collections: {},
  };

  for (const col of collections) {
    if (col.name.startsWith('system.') || col.name === '_backup_verify_tmp') continue;
    const docs = await db.collection(col.name).find({}).toArray();
    backup.collections[col.name] = docs;
  }

  const backupDir = process.env.BACKUP_DIR || path.join(os.homedir(), '.mystudio-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `mystudio-backup-${stamp}.ejson.json`);

  fs.writeFileSync(backupFile, EJSON.stringify(backup, null, 2), 'utf8');
  const raw = fs.readFileSync(backupFile, 'utf8');
  const parsed = EJSON.parse(raw);

  // Verify restore round-trip on a temporary collection, then clean up
  const tmpCol = db.collection('_backup_verify_tmp');
  await tmpCol.drop().catch(() => {});

  const summary = [];
  for (const [name, docs] of Object.entries(parsed.collections)) {
    const origCount = backup.collections[name].length;
    if (docs.length !== origCount) {
      throw new Error(`Count mismatch in ${name}: ${docs.length} vs ${origCount}`);
    }
    if (docs.length > 0) {
      const sample = docs.slice(0, 5).map((d) => ({ ...d, _origId: d._id, _id: new mongoose.Types.ObjectId() }));
      await tmpCol.insertMany(sample);
      const inserted = await tmpCol.countDocuments();
      if (inserted !== sample.length) {
        throw new Error(`Restore verification failed for ${name}`);
      }
      await tmpCol.deleteMany({});
    }
    summary.push(`${name}:${origCount}`);
  }
  await tmpCol.drop().catch(() => {});

  console.log(`Backup written: ${backupFile}`);
  console.log(`Collections verified (parse + insert round-trip): ${summary.join(', ')}`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Backup failed:', err);
  process.exit(1);
});

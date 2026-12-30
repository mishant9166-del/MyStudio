const { spawn } = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

function getDbName(uri) {
  const url = new URL(uri);
  return url.pathname.replace(/^\/+/, '').split('/')[0] || 'test';
}

function buildTestMongoUri(dbSuffix = '') {
  const prodUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!prodUri) throw new Error('MONGODB_URI is not set.');
  const prodDb = getDbName(prodUri);

  let testUri = process.env.TEST_MONGODB_URI;
  if (!testUri) {
    const url = new URL(prodUri);
    url.pathname = `/mystudio_test${dbSuffix ? `_${dbSuffix}` : ''}`;
    testUri = url.toString();
  }
  const testDb = getDbName(testUri);
  if (testDb === prodDb || !testDb.toLowerCase().includes('test')) {
    throw new Error(`Refusing to run tests against non-test database "${testDb}" (prod: "${prodDb}").`);
  }
  return testUri;
}

async function startIsolatedTestServer(port = 3190) {
  const testUri = buildTestMongoUri(String(port));
  await mongoose.connect(testUri);
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();

  const srv = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      MONGODB_URI: testUri,
      MONGO_URI: testUri,
      API_RATE_LIMIT_MAX: '2000',
      AUTH_RATE_LIMIT_MAX: '200',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server start timeout')), 15000);
    srv.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Connected to MongoDB')) {
        clearTimeout(timer);
        resolve();
      }
    });
    srv.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      if (text.includes('EADDRINUSE') || text.includes('Error')) {
        // Ignore warnings; exit handler catches fatal errors
      }
    });
    srv.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Test server exited early with code ${code}`));
    });
  });

  return {
    baseUrl: `http://localhost:${port}`,
    testUri,
    stop: async () => {
      srv.kill('SIGKILL');
      await new Promise((r) => setTimeout(r, 200));
    },
  };
}

module.exports = { buildTestMongoUri, startIsolatedTestServer };

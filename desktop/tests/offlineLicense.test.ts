import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  verifyOfflineLicenseToken,
  recordOnlineVerification,
  getPersistedLicenseLock,
  setPersistedLicenseLock,
} from '../electron/offlineLicense';

function signWithServerKey(payload: Record<string, any>): string {
  const privPem = fs.readFileSync(path.join(os.homedir(), '.mystudio-keys/ed25519-private.pem'), 'utf8');
  const priv = crypto.createPrivateKey(privPem);
  const dataB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sigB64 = crypto.sign(null, Buffer.from(dataB64), priv).toString('base64url');
  return `${dataB64}.${sigB64}`;
}

test('offlineLicense: embedded public key, user/device binding, lock persistence, and clock-tamper recovery', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-offline-test-'));
  try {
    const now = Date.now();
    const token = signWithServerKey({
      user_id: 'CUST-AAA1',
      device_id: 'DEV-1111',
      status: 'Active',
      issued_at: now,
      grace_until: now + 72 * 60 * 60 * 1000,
    });

    // 1. Valid for matching user + device using EMBEDDED_LICENSE_PUBLIC_KEY (no server key passed)
    const ok = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      nowMs: now + 1000,
    });
    assert.equal(ok.valid, true);

    // 2. Copied token refused for different user or different device
    const wrongUser = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-BBB2',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      nowMs: now + 2000,
    });
    assert.equal(wrongUser.valid, false);
    assert.equal(wrongUser.reason, 'TOKEN_MISMATCH');

    const wrongDevice = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-2222',
      stateDir,
      nowMs: now + 2000,
    });
    assert.equal(wrongDevice.valid, false);
    assert.equal(wrongDevice.reason, 'TOKEN_MISMATCH');

    // 3. Persisted Blocked/Expired lock survives restart
    setPersistedLicenseLock(stateDir, { user_id: 'CUST-AAA1', reason: 'Account blocked' });
    const loadedLock = getPersistedLicenseLock(stateDir);
    assert.deepEqual(loadedLock, { user_id: 'CUST-AAA1', reason: 'Account blocked' });
    setPersistedLicenseLock(stateDir, null);
    assert.equal(getPersistedLicenseLock(stateDir), null);

    // 4. Clock rolled forward (+10 days) then corrected back to now -> CLOCK_TAMPERED
    verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      nowMs: now + 10 * 24 * 60 * 60 * 1000,
    });
    const tampered = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      nowMs: now + 5000,
    });
    assert.equal(tampered.valid, false);
    assert.equal(tampered.reason, 'CLOCK_TAMPERED');

    // 5. Successful online verification resets clock to serverTimeMs and unlocks
    recordOnlineVerification(stateDir, now + 5000);
    const recovered = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      nowMs: now + 6000,
    });
    assert.equal(recovered.valid, true);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

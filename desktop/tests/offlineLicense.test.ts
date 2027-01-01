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

function signWithTestKey(payload: Record<string, any>, privateKey: crypto.KeyObject): string {
  const dataB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sigB64 = crypto.sign(null, Buffer.from(dataB64), privateKey).toString('base64url');
  return `${dataB64}.${sigB64}`;
}

test('offlineLicense: temporary test key, user/device binding, lock persistence, and clock-tamper recovery', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-offline-test-'));
  try {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const now = Date.now();
    const token = signWithTestKey({
      user_id: 'CUST-AAA1',
      device_id: 'DEV-1111',
      status: 'Active',
      issued_at: now,
      grace_until: now + 72 * 60 * 60 * 1000,
    }, privateKey);

    // 0. Embedded key rejects tokens signed by an untrusted key
    const untrusted = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      nowMs: now + 500,
    });
    assert.equal(untrusted.valid, false);
    assert.equal(untrusted.reason, 'INVALID_SIGNATURE');

    // 1. Valid for matching user + device using the temporary test public key
    const ok = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      publicKeyPem,
      nowMs: now + 1000,
    });
    assert.equal(ok.valid, true);

    // 2. Copied token refused for different user or different device
    const wrongUser = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-BBB2',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      publicKeyPem,
      nowMs: now + 2000,
    });
    assert.equal(wrongUser.valid, false);
    assert.equal(wrongUser.reason, 'TOKEN_MISMATCH');

    const wrongDevice = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-2222',
      stateDir,
      publicKeyPem,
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
      publicKeyPem,
      nowMs: now + 10 * 24 * 60 * 60 * 1000,
    });
    const tampered = verifyOfflineLicenseToken(token, {
      expectedUserId: 'CUST-AAA1',
      expectedDeviceId: 'DEV-1111',
      stateDir,
      publicKeyPem,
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
      publicKeyPem,
      nowMs: now + 6000,
    });
    assert.equal(recovered.valid, true);
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

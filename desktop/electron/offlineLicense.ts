import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { EMBEDDED_LICENSE_PUBLIC_KEY } from './licensePublicKey';

export interface OfflineVerifyResult {
  valid: boolean;
  reason?: string;
  payload?: any;
}

export interface PersistedLockState {
  user_id: string;
  reason: string;
}

export function verifyOfflineLicenseToken(
  token: string,
  opts: {
    expectedUserId: string;
    expectedDeviceId: string;
    stateDir: string;
    publicKeyPem?: string;
    nowMs?: number;
  }
): OfflineVerifyResult {
  try {
    const publicKeyPem = opts.publicKeyPem || EMBEDDED_LICENSE_PUBLIC_KEY;
    if (!token || !publicKeyPem || !token.includes('.')) {
      return { valid: false, reason: 'NO_TOKEN' };
    }
    const [dataB64, sigB64] = token.split('.');
    const ok = crypto.verify(
      null,
      Buffer.from(dataB64),
      publicKeyPem,
      Buffer.from(sigB64, 'base64url')
    );
    if (!ok) {
      return { valid: false, reason: 'INVALID_SIGNATURE' };
    }

    const payload = JSON.parse(Buffer.from(dataB64, 'base64url').toString('utf8'));
    if (
      !opts.expectedUserId ||
      !opts.expectedDeviceId ||
      payload.user_id !== opts.expectedUserId ||
      payload.device_id !== opts.expectedDeviceId
    ) {
      return { valid: false, reason: 'TOKEN_MISMATCH' };
    }

    if (payload.status !== 'Active') {
      return { valid: false, reason: 'NOT_ACTIVE', payload };
    }

    const now = opts.nowMs ?? Date.now();
    const clockFile = path.join(opts.stateDir, 'license-clock.json');
    let maxSeenWallMs = 0;
    try {
      if (fs.existsSync(clockFile)) {
        const parsed = JSON.parse(fs.readFileSync(clockFile, 'utf8'));
        maxSeenWallMs = Number(parsed?.maxSeenWallMs) || 0;
      }
    } catch {}

    if (maxSeenWallMs > 0 && now < maxSeenWallMs - 60_000) {
      return { valid: false, reason: 'CLOCK_TAMPERED' };
    }

    const nextMax = Math.max(maxSeenWallMs, now, Number(payload.issued_at) || 0);
    try {
      fs.mkdirSync(opts.stateDir, { recursive: true });
      fs.writeFileSync(clockFile, JSON.stringify({ maxSeenWallMs: nextMax }), 'utf8');
    } catch {}

    if (!payload.grace_until || now > Number(payload.grace_until)) {
      return { valid: false, reason: 'GRACE_EXPIRED', payload };
    }

    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'VERIFY_ERROR' };
  }
}

export function recordOnlineVerification(stateDir: string, serverTimeMs?: number): void {
  const clockFile = path.join(stateDir, 'license-clock.json');
  const cleanMs = Number(serverTimeMs) > 0 ? Number(serverTimeMs) : Date.now();
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(clockFile, JSON.stringify({ maxSeenWallMs: cleanMs }), 'utf8');
  } catch {}
}

export function getPersistedLicenseLock(stateDir: string): PersistedLockState | null {
  const lockFile = path.join(stateDir, 'license-lock.json');
  try {
    if (!fs.existsSync(lockFile)) return null;
    const parsed = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    if (parsed?.user_id && parsed?.reason) return parsed;
  } catch {}
  return null;
}

export function setPersistedLicenseLock(stateDir: string, lock: PersistedLockState | null): void {
  const lockFile = path.join(stateDir, 'license-lock.json');
  try {
    if (!lock) {
      if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
      return;
    }
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(lockFile, JSON.stringify(lock), 'utf8');
  } catch {}
}

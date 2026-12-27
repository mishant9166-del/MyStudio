import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  backupLocalStorageDir,
  formatMigrationLogSummary,
  hasLegacyLevelDbStorage,
  loadMigrationState,
  mergeStorageEntries,
  saveJsonSnapshot,
  saveMigrationState,
  shouldRunOriginMigration,
} from '../electron/originMigrationHelpers';

describe('Origin migration (file:// -> app://mystudio) with backup', () => {
  it('backs up legacy leveldb storage, merges non-destructively, and is idempotent', () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-mig-'));
    try {
      // No legacy storage yet -> skip
      assert.equal(hasLegacyLevelDbStorage(userData), false);
      assert.equal(shouldRunOriginMigration(userData, true), false);

      // Seed fake legacy Chromium Local Storage leveldb
      const levelDbDir = path.join(userData, 'Local Storage', 'leveldb');
      fs.mkdirSync(levelDbDir, { recursive: true });
      fs.writeFileSync(path.join(levelDbDir, '000003.log'), 'legacy-scene-data');

      assert.equal(hasLegacyLevelDbStorage(userData), true);
      assert.equal(shouldRunOriginMigration(userData, false), false); // dev mode skipped
      assert.equal(shouldRunOriginMigration(userData, true), true); // packaged runs before window load

      // Backup preserves original files intact
      const backupDir = backupLocalStorageDir(userData, '2026-12-26T15:45:00.000Z');
      assert.ok(fs.existsSync(path.join(backupDir, '000003.log')));
      assert.equal(fs.readFileSync(path.join(backupDir, '000003.log'), 'utf8'), 'legacy-scene-data');
      assert.ok(fs.existsSync(path.join(levelDbDir, '000003.log'))); // original untouched

      // Non-destructive merge: copies missing keys, preserves newer target keys
      const legacy = {
        VideoStudioState: '{"scenes":["My Scene"]}',
        mystudio_user: '{"email":"secret@example.com","token":"SECRET_TOKEN"}',
        mystudio_theme: 'dark',
      };
      const existing = {
        mystudio_theme: 'light',
      };
      const { toWrite, copiedCount } = mergeStorageEntries(legacy, existing);
      assert.equal(copiedCount, 2);
      assert.equal(toWrite.VideoStudioState, '{"scenes":["My Scene"]}');
      assert.equal(toWrite.mystudio_theme, undefined);

      // JSON snapshot stays strictly inside userData/backups/
      const snapshotPath = saveJsonSnapshot(userData, legacy);
      assert.ok(snapshotPath.startsWith(path.join(userData, 'backups')));
      assert.equal(JSON.parse(fs.readFileSync(snapshotPath, 'utf8')).VideoStudioState, '{"scenes":["My Scene"]}');

      // Log summary must NEVER contain account details, tokens, or stream keys
      const summary = formatMigrationLogSummary({ keysMigrated: copiedCount, backupDir });
      assert.ok(summary.includes('2 localStorage entries'));
      assert.ok(summary.includes(backupDir));
      assert.ok(!summary.includes('secret@example.com'));
      assert.ok(!summary.includes('SECRET_TOKEN'));

      // Mark migrated -> second launch skips migration (idempotent)
      saveMigrationState(userData, {
        migratedFromFileOrigin: true,
        backupDir,
        jsonBackupPath: snapshotPath,
        keysMigrated: copiedCount,
      });
      assert.equal(shouldRunOriginMigration(userData, true), false);
    } finally {
      fs.rmSync(userData, { recursive: true, force: true });
    }
  });

  it('on forced failure leaves migratedFromFileOrigin=false so retry runs next launch', () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-mig-fail-'));
    try {
      const levelDbDir = path.join(userData, 'Local Storage', 'leveldb');
      fs.mkdirSync(levelDbDir, { recursive: true });
      fs.writeFileSync(path.join(levelDbDir, '000003.log'), 'legacy-data');

      const backupDir = backupLocalStorageDir(userData, '2026-12-26T15:46:00.000Z');
      saveMigrationState(userData, {
        migratedFromFileOrigin: false,
        backupDir,
        lastError: 'Simulated failure',
      });

      const state = loadMigrationState(userData);
      assert.equal(state.migratedFromFileOrigin, false);
      assert.equal(state.backupDir, backupDir);
      assert.equal(shouldRunOriginMigration(userData, true), true); // will retry on next launch
    } finally {
      fs.rmSync(userData, { recursive: true, force: true });
    }
  });
});

import fs from 'fs';
import path from 'path';

export interface MigrationState {
  migratedFromFileOrigin: boolean;
  migratedAt?: string;
  backupDir?: string;
  jsonBackupPath?: string;
  keysMigrated?: number;
  lastError?: string;
}

export function getMigrationStatePath(userDataDir: string): string {
  return path.join(userDataDir, 'migration-state.json');
}

export function loadMigrationState(userDataDir: string): MigrationState {
  const statePath = getMigrationStatePath(userDataDir);
  if (!fs.existsSync(statePath)) {
    return { migratedFromFileOrigin: false };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<MigrationState>;
    return {
      migratedFromFileOrigin: raw.migratedFromFileOrigin === true,
      migratedAt: typeof raw.migratedAt === 'string' ? raw.migratedAt : undefined,
      backupDir: typeof raw.backupDir === 'string' ? raw.backupDir : undefined,
      jsonBackupPath: typeof raw.jsonBackupPath === 'string' ? raw.jsonBackupPath : undefined,
      keysMigrated: typeof raw.keysMigrated === 'number' ? raw.keysMigrated : undefined,
      lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
    };
  } catch {
    return { migratedFromFileOrigin: false };
  }
}

export function saveMigrationState(userDataDir: string, state: MigrationState): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const statePath = getMigrationStatePath(userDataDir);
  const tmpPath = `${statePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, statePath);
}

export function hasLegacyLevelDbStorage(userDataDir: string): boolean {
  const levelDbDir = path.join(userDataDir, 'Local Storage', 'leveldb');
  if (!fs.existsSync(levelDbDir)) return false;
  try {
    const entries = fs.readdirSync(levelDbDir);
    return entries.length > 0;
  } catch {
    return false;
  }
}

export function shouldRunOriginMigration(userDataDir: string, isPackaged: boolean): boolean {
  if (!isPackaged) return false;
  const state = loadMigrationState(userDataDir);
  if (state.migratedFromFileOrigin) return false;
  return hasLegacyLevelDbStorage(userDataDir);
}

/**
 * Copies the raw Chromium Local Storage/leveldb directory into userData/backups/
 * before any migration runs. Returns the backup directory path.
 */
export function backupLocalStorageDir(userDataDir: string, nowIso = new Date().toISOString()): string {
  const srcDir = path.join(userDataDir, 'Local Storage', 'leveldb');
  const safeStamp = nowIso.replace(/[:.]/g, '-');
  const backupDir = path.join(userDataDir, 'backups', `local-storage-pre-app-origin-${safeStamp}`);
  fs.mkdirSync(path.dirname(backupDir), { recursive: true });
  fs.cpSync(srcDir, backupDir, { recursive: true, force: false, errorOnExist: true });
  return backupDir;
}

/**
 * Saves a readable JSON snapshot strictly inside userData/backups/ without logging any values.
 */
export function saveJsonSnapshot(userDataDir: string, entries: Record<string, string>): string {
  const backupsDir = path.join(userDataDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const snapshotPath = path.join(backupsDir, 'file-origin-localstorage.json');
  const tmpPath = `${snapshotPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(entries, null, 2), 'utf8');
  fs.renameSync(tmpPath, snapshotPath);
  return snapshotPath;
}

/**
 * Non-destructive merge: copies legacy entries only where the key does not already exist in target.
 */
export function mergeStorageEntries(
  legacyEntries: Record<string, string>,
  existingEntries: Record<string, string>
): { toWrite: Record<string, string>; copiedCount: number } {
  const toWrite: Record<string, string> = {};
  let copiedCount = 0;
  for (const [key, value] of Object.entries(legacyEntries)) {
    if (!Object.prototype.hasOwnProperty.call(existingEntries, key)) {
      toWrite[key] = value;
      copiedCount++;
    }
  }
  return { toWrite, copiedCount };
}

/**
 * Builds a privacy-safe log summary (never includes any storage key or secret value).
 */
export function formatMigrationLogSummary(result: {
  keysMigrated: number;
  backupDir: string;
}): string {
  return `Migrated ${result.keysMigrated} localStorage entries from file:// to app://mystudio (backup: ${result.backupDir})`;
}

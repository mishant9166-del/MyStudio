import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, dialog } from 'electron';
import {
  backupLocalStorageDir,
  formatMigrationLogSummary,
  loadMigrationState,
  mergeStorageEntries,
  saveJsonSnapshot,
  saveMigrationState,
  shouldRunOriginMigration,
} from './originMigrationHelpers';
import type { FileLogger } from './logger';

export interface OriginMigrationRunResult {
  ok: boolean;
  ran: boolean;
  backupDir?: string;
  keysMigrated?: number;
  error?: string;
}

/**
 * Runs strictly BEFORE createWindow() in packaged builds so the app cannot write default
 * values into app://mystudio before migrating legacy file:// scenes, sources, and settings.
 * Never logs any storage values (which may contain account info or stream keys).
 */
export async function runPreLaunchOriginMigration(
  _rendererIndexHtmlPath: string,
  logger: FileLogger,
  hadLegacyStorageBeforeSession?: boolean
): Promise<OriginMigrationRunResult> {
  const userDataDir = app.getPath('userData');
  const isPackaged = app.isPackaged || process.env.MYSTUDIO_FORCE_ORIGIN_MIGRATION === '1';

  const needsMigration =
    hadLegacyStorageBeforeSession === false
      ? false
      : shouldRunOriginMigration(userDataDir, isPackaged);

  if (!needsMigration) {
    if (isPackaged && !loadMigrationState(userDataDir).migratedFromFileOrigin) {
      try {
        saveMigrationState(userDataDir, {
          migratedFromFileOrigin: true,
          migratedAt: new Date().toISOString(),
          keysMigrated: 0,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('origin-migration', `Could not save fresh-profile migration marker: ${msg}`);
      }
    }
    return { ok: true, ran: false };
  }

  let backupDir: string | undefined;
  try {
    // Allow tests to simulate a forced failure cleanly via env flag.
    if (process.env.MYSTUDIO_FAIL_ORIGIN_MIGRATION === '1') {
      backupDir = backupLocalStorageDir(userDataDir);
      throw new Error('Forced migration failure (test mode).');
    }

    backupDir = backupLocalStorageDir(userDataDir);

    // Keep one hidden anchor window alive so destroying the first window never triggers
    // Electron's window-all-closed -> app.quit() mid-migration (which aborts app:// with ERR_FAILED -2).
    const win = new BrowserWindow({
      show: false,
      width: 320,
      height: 240,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    let legacyEntries: Record<string, string>;
    let copiedCount = 0;
    let jsonBackupPath: string;
    const tmpReaderHtml = path.join(userDataDir, '__mystudio_migration_reader__.html');

    try {
      // 1) Read legacy file:// localStorage from an empty HTML file so React defaults never execute.
      fs.writeFileSync(tmpReaderHtml, '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>', 'utf8');
      await win.loadFile(tmpReaderHtml);
      const rawLegacy = await win.webContents.executeJavaScript(
        `(() => {
          const out = {};
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (k !== null) out[k] = window.localStorage.getItem(k) ?? '';
          }
          return out;
        })();`,
        true
      );
      legacyEntries = rawLegacy && typeof rawLegacy === 'object' ? (rawLegacy as Record<string, string>) : {};
      jsonBackupPath = saveJsonSnapshot(userDataDir, legacyEntries);

      // 2) Navigate the SAME hidden window to app://mystudio/__migration_blank__ (zero React defaults).
      await win.loadURL('app://mystudio/__migration_blank__');
      const existing = (await win.webContents.executeJavaScript(
        `(() => {
          const out = {};
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (k !== null) out[k] = window.localStorage.getItem(k) ?? '';
          }
          return out;
        })();`,
        true
      )) as Record<string, string>;

      const merged = mergeStorageEntries(legacyEntries, existing || {});
      copiedCount = merged.copiedCount;
      if (copiedCount > 0) {
        await win.webContents.executeJavaScript(
          `((data) => {
            for (const [k, v] of Object.entries(data)) {
              if (window.localStorage.getItem(k) === null) {
                window.localStorage.setItem(k, String(v));
              }
            }
          })(${JSON.stringify(merged.toWrite)});`,
          true
        );
      }
    } finally {
      try {
        if (fs.existsSync(tmpReaderHtml)) fs.unlinkSync(tmpReaderHtml);
      } catch {}
      if (!win.isDestroyed()) win.destroy();
    }

    saveMigrationState(userDataDir, {
      migratedFromFileOrigin: true,
      migratedAt: new Date().toISOString(),
      backupDir,
      jsonBackupPath,
      keysMigrated: copiedCount,
    });

    logger.info('origin-migration', formatMigrationLogSummary({ keysMigrated: copiedCount, backupDir }));
    return { ok: true, ran: true, backupDir, keysMigrated: copiedCount };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const prev = loadMigrationState(userDataDir);
    saveMigrationState(userDataDir, {
      ...prev,
      migratedFromFileOrigin: false,
      backupDir: backupDir ?? prev.backupDir,
      lastError: errorMsg,
    });
    logger.error('origin-migration', `Origin migration failed (backup: ${backupDir || 'none'}): ${errorMsg}`);

    dialog.showErrorBox(
      'MyStudio — Data Migration Failed',
      `MyStudio could not migrate your existing scenes, sources, and settings safely, so it will close instead of opening with empty data.\n\n` +
        `Backup folder: ${backupDir || path.join(userDataDir, 'backups')}\n` +
        `Reason: ${errorMsg}\n\n` +
        `Your original data was NOT deleted. Restart MyStudio to retry.`
    );
    return { ok: false, ran: true, backupDir, error: errorMsg };
  }
}

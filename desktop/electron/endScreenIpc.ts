import { app, dialog, ipcMain } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FileLogger } from './logger';
import { globalMediaAllowlist } from './mediaProtocolHelpers';

function getDefaultConfigPath(): string {
  return path.join(app.getPath('userData'), 'end-screen-default.json');
}

function getAssetsDir(): string {
  return path.join(app.getPath('documents'), 'MyStudio Recordings', 'EndScreenAssets');
}

export function registerEndScreenIpcHandlers(logger: FileLogger): void {
  ipcMain.handle('editor:end-screen-get-default', async () => {
    try {
      const p = getDefaultConfigPath();
      if (!fs.existsSync(p)) return { ok: true, config: null };
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (parsed?.bgImagePath && fs.existsSync(parsed.bgImagePath)) {
        globalMediaAllowlist.register(parsed.bgImagePath);
      }
      if (parsed?.logoPath && fs.existsSync(parsed.logoPath)) {
        globalMediaAllowlist.register(parsed.logoPath);
      }
      return { ok: true, config: parsed };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('editor:end-screen-get-default', msg);
      return { ok: false, config: null, error: msg };
    }
  });

  ipcMain.handle('editor:end-screen-save-default', async (_event, config: unknown) => {
    try {
      const p = getDefaultConfigPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(config, null, 2), 'utf8');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:end-screen-save-default', msg, err);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('editor:end-screen-pick-image', async (_event, role: 'background' | 'logo') => {
    try {
      const res = await dialog.showOpenDialog({
        title: role === 'logo' ? 'Choose End Screen Logo' : 'Choose End Screen Background Image',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return { ok: false, canceled: true };
      }
      const srcPath = res.filePaths[0];
      const assetsDir = getAssetsDir();
      fs.mkdirSync(assetsDir, { recursive: true });

      const data = fs.readFileSync(srcPath);
      const hash8 = crypto.createHash('sha256').update(data).digest('hex').slice(0, 8);
      const safeName = path.basename(srcPath).replace(/[^a-zA-Z0-9._-]/g, '_');
      const destPath = path.join(assetsDir, `${hash8}_${safeName}`);
      if (!fs.existsSync(destPath)) {
        fs.writeFileSync(destPath, data);
      }

      const reg = globalMediaAllowlist.register(destPath);
      if (!reg.ok) {
        return { ok: false, error: reg.reason || 'Image file could not be verified.' };
      }
      return { ok: true, filePath: destPath, name: path.basename(destPath) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:end-screen-pick-image', msg, err);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('editor:end-screen-check-files', async (_event, paths: string[]) => {
    const missing: string[] = [];
    for (const p of paths || []) {
      if (p && !fs.existsSync(p)) missing.push(p);
    }
    return { missing };
  });
}

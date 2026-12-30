import fs from 'fs';
import path from 'path';
import type { ExportPreset } from '../../shared/editor/dist';

export interface LoadUserPresetsResult {
  ok: boolean;
  presets: ExportPreset[];
  warning?: string;
  backupPath?: string;
}

function getValidator(): (raw: unknown) => { ok: true; presets: ExportPreset[] } | { ok: false; error: string } {
  const primary = path.join(__dirname, '../shared-editor');
  const resolved = fs.existsSync(primary) ? primary : path.join(__dirname, '../../../shared-editor');
  const mod = require(resolved);
  return mod.validateUserPresetList;
}

/**
 * Loads user-saved export presets from disk.
 * On corrupt JSON or invalid schema, NEVER overwrites the file silently:
 * writes a timestamped .bak copy, logs a warning message, and returns an empty user list.
 */
export function loadUserPresets(filePath: string): LoadUserPresetsResult {
  if (!fs.existsSync(filePath)) {
    return { ok: true, presets: [] };
  }

  let rawText = '';
  try {
    rawText = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      presets: [],
      warning: `Could not read export presets file: ${msg}. Using built-in presets.`,
    };
  }

  const backupCorruptFile = (reason: string): LoadUserPresetsResult => {
    const backupPath = `${filePath}.corrupt.${Date.now()}.bak`;
    try {
      fs.copyFileSync(filePath, backupPath);
      return {
        ok: false,
        presets: [],
        backupPath,
        warning: `Export presets file was corrupted (${reason}). A backup was saved to "${backupPath}". Falling back to built-in presets.`,
      };
    } catch (copyErr) {
      const copyMsg = copyErr instanceof Error ? copyErr.message : String(copyErr);
      return {
        ok: false,
        presets: [],
        warning: `Export presets file was corrupted (${reason}), and backup failed (${copyMsg}). Original file was left untouched.`,
      };
    }
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return backupCorruptFile(`invalid JSON: ${msg}`);
  }

  const check = getValidator()(parsed);
  if (!check.ok) {
    return backupCorruptFile(check.error);
  }

  return { ok: true, presets: check.presets };
}

/**
 * Atomically writes user export presets via temp file + fsync + rename.
 */
export function saveUserPresetsAtomic(filePath: string, presets: ReadonlyArray<ExportPreset>): void {
  const check = getValidator()(presets);
  if (!check.ok) {
    throw new Error(`Refusing to save invalid presets: ${check.error}`);
  }

  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const payload = JSON.stringify(check.presets, null, 2);

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w');
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

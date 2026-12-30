import fs from 'fs';
import path from 'path';

export interface SceneStoragePaths {
  primary: string;
  backup: string;
  migrationBackup: string;
  liveCleanupBackup: string;
}

export function getSceneStoragePaths(userDataDir: string): SceneStoragePaths {
  return {
    primary: path.join(userDataDir, 'scenes.json'),
    backup: path.join(userDataDir, 'scenes.backup.json'),
    migrationBackup: path.join(userDataDir, 'scenes.migration-backup.json'),
    liveCleanupBackup: path.join(userDataDir, 'scenes.live-cleanup-backup.json'),
  };
}

export function isUneditedDefaultLiveLayer(source: any): boolean {
  if (!source || typeof source !== 'object') return false;
  return (
    source.type === 'text' &&
    source.name === 'LIVE' &&
    source.text === 'LIVE' &&
    source.color === '#ff0000' &&
    source.fontSize === 72 &&
    source.transform?.x === 50 &&
    source.transform?.y === 950 &&
    source.transform?.width === 200 &&
    source.transform?.height === 100
  );
}

export function stripUneditedDefaultLiveLayers(state: any): { cleaned: any; removedCount: number } {
  if (!state || !Array.isArray(state.scenes)) return { cleaned: state, removedCount: 0 };
  let removedCount = 0;
  const scenes = state.scenes.map((scene: any) => {
    if (!scene || !Array.isArray(scene.sources)) return scene;
    const filtered = scene.sources.filter((src: any) => {
      if (isUneditedDefaultLiveLayer(src)) {
        removedCount += 1;
        return false;
      }
      return true;
    });
    return filtered.length === scene.sources.length ? scene : { ...scene, sources: filtered };
  });
  if (removedCount === 0) return { cleaned: state, removedCount: 0 };
  return { cleaned: { ...state, scenes }, removedCount };
}

function isValidSceneState(data: unknown): data is { scenes: unknown[] } {
  return Boolean(
    data &&
      typeof data === 'object' &&
      Array.isArray((data as { scenes?: unknown }).scenes) &&
      (data as { scenes: unknown[] }).scenes.length > 0
  );
}

export function loadSceneStateFromDisk(userDataDir: string): { state: any | null; fromBackup: boolean } {
  const { primary, backup } = getSceneStoragePaths(userDataDir);

  for (const [idx, filePath] of [primary, backup].entries()) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) continue;
      const parsed = JSON.parse(raw);
      if (isValidSceneState(parsed)) {
        const { cleaned, removedCount } = stripUneditedDefaultLiveLayers(parsed);
        if (removedCount > 0) {
          const { liveCleanupBackup } = getSceneStoragePaths(userDataDir);
          try {
            fs.mkdirSync(userDataDir, { recursive: true });
            if (!fs.existsSync(liveCleanupBackup)) {
              fs.writeFileSync(liveCleanupBackup, raw, 'utf-8');
            }
            saveSceneStateToDisk(userDataDir, cleaned);
          } catch {
            // ignore backup/save failure on read
          }
        }
        return { state: cleaned, fromBackup: idx === 1 };
      }
    } catch {
      // try next candidate
    }
  }

  return { state: null, fromBackup: false };
}

export function saveSceneStateToDisk(userDataDir: string, state: unknown): { ok: boolean; error?: string } {
  if (!isValidSceneState(state)) {
    return { ok: false, error: 'Invalid or empty scene state' };
  }
  const { primary, backup } = getSceneStoragePaths(userDataDir);
  const tmpPath = `${primary}.tmp`;
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    if (fs.existsSync(primary)) {
      try {
        const existing = fs.readFileSync(primary, 'utf-8');
        if (existing.trim() && isValidSceneState(JSON.parse(existing))) {
          fs.writeFileSync(backup, existing, 'utf-8');
        }
      } catch {
        // do not overwrite a good backup with a corrupt primary
      }
    }
    const serialized = JSON.stringify(state, null, 2);
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    fs.renameSync(tmpPath, primary);
    return { ok: true };
  } catch (err: any) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    return { ok: false, error: err?.message || String(err) };
  }
}

export function saveMigrationBackupToDisk(
  userDataDir: string,
  rawLegacyJson: string
): { ok: boolean; path?: string; error?: string } {
  const { migrationBackup } = getSceneStoragePaths(userDataDir);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    if (!fs.existsSync(migrationBackup)) {
      fs.writeFileSync(migrationBackup, rawLegacyJson, 'utf-8');
    }
    return { ok: true, path: migrationBackup };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

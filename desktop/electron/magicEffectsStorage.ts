import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface CustomMagicEffectDisk {
  id: string;
  name: string;
  folder: string;
  kind: 'image' | 'badge';
  filePath?: string;
  ext?: string;
  dataUrl?: string;
  badgeText?: string;
  badgeColor?: string;
  createdAt: number;
}

export interface MagicEffectsLibraryDiskState {
  favorites: string[];
  customFolders: string[];
  customEffects: CustomMagicEffectDisk[];
}

const DEFAULT_STATE: MagicEffectsLibraryDiskState = {
  favorites: [],
  customFolders: [],
  customEffects: [],
};

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function getMagicEffectsPaths(userDataDir: string) {
  return {
    primary: path.join(userDataDir, 'magic-effects.json'),
    backup: path.join(userDataDir, 'magic-effects.backup.json'),
    assetsDir: path.join(userDataDir, 'magic-effects-assets'),
  };
}

function hydrateDataUrl(effect: CustomMagicEffectDisk): CustomMagicEffectDisk {
  if (effect.kind !== 'image' || effect.dataUrl || !effect.filePath) {
    return effect;
  }
  try {
    if (!fs.existsSync(effect.filePath)) return effect;
    const ext = path.extname(effect.filePath).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'image/png';
    const buf = fs.readFileSync(effect.filePath);
    return {
      ...effect,
      ext: ext.replace('.', ''),
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
    };
  } catch {
    return effect;
  }
}

export function loadMagicEffectsFromDisk(userDataDir: string): MagicEffectsLibraryDiskState {
  const { primary, backup } = getMagicEffectsPaths(userDataDir);
  for (const candidate of [primary, backup]) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const favorites = Array.isArray(parsed.favorites) ? parsed.favorites.filter((x: unknown) => typeof x === 'string') : [];
        const customFolders = Array.isArray(parsed.customFolders) ? parsed.customFolders.filter((x: unknown) => typeof x === 'string') : [];
        const customEffectsRaw = Array.isArray(parsed.customEffects) ? parsed.customEffects : [];
        const customEffects = customEffectsRaw.map(hydrateDataUrl);
        return { favorites, customFolders, customEffects };
      }
    } catch {
      // try backup
    }
  }
  return { ...DEFAULT_STATE };
}

export function saveMagicEffectsToDisk(
  userDataDir: string,
  state: MagicEffectsLibraryDiskState
): { ok: boolean; error?: string } {
  const { primary, backup } = getMagicEffectsPaths(userDataDir);
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    // Strip large dataUrls if filePath exists on disk so magic-effects.json stays compact
    const compactEffects = (state.customEffects || []).map((eff) => {
      if (eff.kind === 'image' && eff.filePath && fs.existsSync(eff.filePath)) {
        const { dataUrl: _omit, ...rest } = eff;
        return rest;
      }
      return eff;
    });
    const payload = JSON.stringify(
      {
        favorites: Array.isArray(state.favorites) ? state.favorites : [],
        customFolders: Array.isArray(state.customFolders) ? state.customFolders : [],
        customEffects: compactEffects,
      },
      null,
      2
    );
    const tmpPath = `${primary}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, payload, 'utf-8');
    if (fs.existsSync(primary)) {
      fs.copyFileSync(primary, backup);
    }
    fs.renameSync(tmpPath, primary);
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export function importMagicEffectFilesToDisk(
  userDataDir: string,
  sourcePaths: string[],
  targetFolder = 'Unordered'
): CustomMagicEffectDisk[] {
  const { assetsDir } = getMagicEffectsPaths(userDataDir);
  fs.mkdirSync(assetsDir, { recursive: true });
  const imported: CustomMagicEffectDisk[] = [];

  for (const srcPath of sourcePaths) {
    if (!srcPath || !fs.existsSync(srcPath)) continue;
    const ext = path.extname(srcPath).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) continue;

    const id = `custom-img-${crypto.randomUUID()}`;
    const destPath = path.join(assetsDir, `${id}${ext}`);
    fs.copyFileSync(srcPath, destPath);
    const buf = fs.readFileSync(destPath);
    const baseName = path.basename(srcPath, path.extname(srcPath)).trim() || 'Imported Effect';

    imported.push({
      id,
      name: baseName,
      folder: targetFolder || 'Unordered',
      kind: 'image',
      filePath: destPath,
      ext: ext.replace('.', ''),
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      createdAt: Date.now(),
    });
  }

  return imported;
}

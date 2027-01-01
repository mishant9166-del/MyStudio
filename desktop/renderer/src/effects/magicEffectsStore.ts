import { useEffect, useState } from 'react';
import type { CustomMagicEffect, MagicEffectsLibraryState } from '../../../../shared/types';

const LS_KEY = 'MyStudioMagicEffectsLibrary_v1';
const ALIAS_LS_KEY = 'MyStudioMagicEffectsFolderAliases_v1';

let folderAliases: Record<string, string> = (() => {
  try {
    const raw = localStorage.getItem(ALIAS_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    }
  } catch {}
  return {};
})();

export function getMagicFolderDisplayName(folderName: string): string {
  return folderAliases[folderName] || folderName;
}

let libraryState: MagicEffectsLibraryState = {
  favorites: [],
  customFolders: [],
  customEffects: [],
};

let hydrated = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => {
    try { fn(); } catch {}
  });
}

function persistState(next: MagicEffectsLibraryState) {
  libraryState = next;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  (window as any).electronAPI?.saveMagicEffects?.(next)?.catch?.((e: unknown) => {
    console.error('Failed to save magic effects library:', e);
  });
  notify();
}

export async function initMagicEffectsLibrary(): Promise<MagicEffectsLibraryState> {
  if (hydrated) return libraryState;
  hydrated = true;

  try {
    const disk = await (window as any).electronAPI?.loadMagicEffects?.();
    if (disk && typeof disk === 'object') {
      libraryState = {
        favorites: Array.isArray(disk.favorites) ? disk.favorites : [],
        customFolders: Array.isArray(disk.customFolders) ? disk.customFolders : [],
        customEffects: Array.isArray(disk.customEffects) ? disk.customEffects : [],
      };
      notify();
      return libraryState;
    }
  } catch (e) {
    console.error('Failed to load magic effects from disk:', e);
  }

  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        libraryState = {
          favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
          customFolders: Array.isArray(parsed.customFolders) ? parsed.customFolders : [],
          customEffects: Array.isArray(parsed.customEffects) ? parsed.customEffects : [],
        };
        notify();
      }
    }
  } catch {
    // ignore
  }
  return libraryState;
}

export function getMagicEffectsLibrarySnapshot(): MagicEffectsLibraryState {
  return libraryState;
}

export function subscribeMagicEffectsLibrary(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function toggleFavoriteMagicEffect(effectId: string): boolean {
  const exists = libraryState.favorites.includes(effectId);
  const favorites = exists
    ? libraryState.favorites.filter((id) => id !== effectId)
    : [...libraryState.favorites, effectId];
  persistState({ ...libraryState, favorites });
  return !exists;
}

export function setFavoriteMagicEffect(effectId: string, favorite: boolean): void {
  const exists = libraryState.favorites.includes(effectId);
  if (exists === favorite) return;
  const favorites = favorite
    ? [...libraryState.favorites, effectId]
    : libraryState.favorites.filter((id) => id !== effectId);
  persistState({ ...libraryState, favorites });
}

export function addCustomMagicFolder(folderName: string): { ok: boolean; error?: string; name?: string } {
  const trimmed = folderName.trim();
  if (!trimmed) return { ok: false, error: 'Folder name cannot be empty.' };
  if (libraryState.customFolders.some((f) => f.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, error: 'Folder already exists.' };
  }
  persistState({
    ...libraryState,
    customFolders: [...libraryState.customFolders, trimmed],
  });
  return { ok: true, name: trimmed };
}

export function deleteCustomMagicFolder(folderName: string): { ok: boolean } {
  const trimmed = folderName.trim();
  const exists = libraryState.customFolders.some((f) => f === trimmed);
  if (!exists) return { ok: false };
  const removedEffectIds = new Set(
    libraryState.customEffects.filter((e) => e.folder === trimmed).map((e) => e.id)
  );
  persistState({
    ...libraryState,
    customFolders: libraryState.customFolders.filter((f) => f !== trimmed),
    customEffects: libraryState.customEffects.filter((e) => e.folder !== trimmed),
    favorites: libraryState.favorites.filter((id) => !removedEffectIds.has(id)),
  });
  return { ok: true };
}

export function renameMagicFolder(
  oldName: string,
  newName: string,
  isCustomFolder: boolean
): { ok: boolean; error?: string; name?: string } {
  const trimmed = newName.trim();
  if (!trimmed) return { ok: false, error: 'Folder name cannot be empty.' };
  if (isCustomFolder) {
    if (
      trimmed.toLowerCase() !== oldName.toLowerCase() &&
      libraryState.customFolders.some((f) => f.toLowerCase() === trimmed.toLowerCase())
    ) {
      return { ok: false, error: 'Folder already exists.' };
    }
    persistState({
      ...libraryState,
      customFolders: libraryState.customFolders.map((f) => (f === oldName ? trimmed : f)),
      customEffects: libraryState.customEffects.map((e) =>
        e.folder === oldName ? { ...e, folder: trimmed } : e
      ),
    });
    return { ok: true, name: trimmed };
  }
  const nextAliases = { ...folderAliases };
  if (trimmed === oldName) {
    delete nextAliases[oldName];
  } else {
    nextAliases[oldName] = trimmed;
  }
  folderAliases = nextAliases;
  try {
    localStorage.setItem(ALIAS_LS_KEY, JSON.stringify(nextAliases));
  } catch {}
  notify();
  return { ok: true, name: trimmed };
}

export function addCustomBadgeMagicEffect(input: {
  name: string;
  folder: string;
  badgeText: string;
  badgeColor: string;
}): CustomMagicEffect {
  const eff: CustomMagicEffect = {
    id: `custom-badge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: input.name.trim() || 'Custom Badge',
    folder: input.folder.trim() || 'Unordered',
    kind: 'badge',
    badgeText: input.badgeText.trim() || input.name.trim() || 'LIVE',
    badgeColor: input.badgeColor || '#00B4FF',
    createdAt: Date.now(),
  };
  const customFolders = libraryState.customFolders.includes(eff.folder)
    ? libraryState.customFolders
    : [...libraryState.customFolders, eff.folder];
  persistState({
    ...libraryState,
    customFolders,
    customEffects: [...libraryState.customEffects, eff],
  });
  return eff;
}

export async function importMagicEffectsWithDialog(targetFolder = 'Unordered'): Promise<{ canceled: boolean; effects: CustomMagicEffect[] }> {
  const res = await (window as any).electronAPI?.importMagicEffectFiles?.(targetFolder);
  if (!res || res.canceled || !Array.isArray(res.effects) || res.effects.length === 0) {
    return { canceled: true, effects: [] };
  }
  addImportedMagicEffects(res.effects);
  return { canceled: false, effects: res.effects };
}

export function addImportedMagicEffects(imported: CustomMagicEffect[]): void {
  if (!imported.length) return;
  const newFolders = new Set(libraryState.customFolders);
  for (const eff of imported) {
    if (eff.folder) newFolders.add(eff.folder);
  }
  persistState({
    ...libraryState,
    customFolders: Array.from(newFolders),
    customEffects: [...libraryState.customEffects, ...imported],
  });
}

export function useMagicEffectsLibrary(): MagicEffectsLibraryState {
  const [state, setState] = useState<MagicEffectsLibraryState>(libraryState);

  useEffect(() => {
    void initMagicEffectsLibrary();
    setState(libraryState);
    return subscribeMagicEffectsLibrary(() => {
      setState(libraryState);
    });
  }, []);

  return state;
}

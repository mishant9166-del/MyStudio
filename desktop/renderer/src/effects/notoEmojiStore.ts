import type { MagicEffectDefinition } from './magicEffectsCatalog';

export type NotoEmojiCategory =
  | 'Smileys & People'
  | 'Animals & Nature'
  | 'Food & Drink'
  | 'Activity'
  | 'Travel & Places'
  | 'Objects'
  | 'Symbols'
  | 'Flags';

export const NOTO_EMOJI_CATEGORIES: NotoEmojiCategory[] = [
  'Smileys & People',
  'Animals & Nature',
  'Food & Drink',
  'Activity',
  'Travel & Places',
  'Objects',
  'Symbols',
  'Flags',
];

export interface NotoEmojiToneVariant {
  tone: '1f3fb' | '1f3fc' | '1f3fd' | '1f3fe' | '1f3ff';
  id: string;
  name: string;
  char: string;
  svg: string;
}

export interface NotoEmojiEntry {
  id: string;
  name: string;
  category: NotoEmojiCategory;
  char: string;
  svg: string;
  tones?: NotoEmojiToneVariant[];
}

const RECENT_STORAGE_KEY = 'mystudio_recent_noto_emojis';
const MAX_RECENT = 24;

let cachedEntries: NotoEmojiEntry[] = [];
let cachedById = new Map<string, { name: string; svg: string; char: string; category: NotoEmojiCategory }>();
let cachedDefs: MagicEffectDefinition[] = [];
let loadPromise: Promise<NotoEmojiEntry[]> | null = null;
const listeners = new Set<() => void>();

function indexEntries(entries: NotoEmojiEntry[]) {
  cachedEntries = entries;
  const map = new Map<string, { name: string; svg: string; char: string; category: NotoEmojiCategory }>();
  const defs: MagicEffectDefinition[] = [];

  for (const entry of entries) {
    map.set(entry.id, { name: entry.name, svg: entry.svg, char: entry.char, category: entry.category });
    defs.push({
      id: entry.id,
      name: entry.name,
      folder: 'Emojis',
      category: 'emoji',
      defaultSize: 0.72,
      defaultStrength: 100,
      assetPath: `./effects/noto-emojis/svg/${entry.svg}`,
    });
    if (entry.tones) {
      for (const variant of entry.tones) {
        map.set(variant.id, {
          name: variant.name,
          svg: variant.svg,
          char: variant.char,
          category: entry.category,
        });
        defs.push({
          id: variant.id,
          name: variant.name,
          folder: 'Emojis',
          category: 'emoji',
          defaultSize: 0.72,
          defaultStrength: 100,
          assetPath: `./effects/noto-emojis/svg/${variant.svg}`,
        });
      }
    }
  }

  cachedById = map;
  cachedDefs = defs;
  for (const fn of listeners) fn();
}

export function subscribeNotoEmojiIndex(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function loadNotoEmojiIndex(): Promise<NotoEmojiEntry[]> {
  if (cachedEntries.length > 0) return cachedEntries;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      if (typeof fetch === 'function') {
        const res = await fetch('./effects/noto-emojis/index.json');
        if (res.ok) {
          const data = (await res.json()) as NotoEmojiEntry[];
          indexEntries(data);
          return cachedEntries;
        }
      }
    } catch {
      // Ignore fetch errors in non-browser contexts
    }
    return cachedEntries;
  })();

  return loadPromise;
}

export function getNotoEmojiEntries(): NotoEmojiEntry[] {
  return cachedEntries;
}

export function getNotoEmojiDefinitions(): MagicEffectDefinition[] {
  return cachedDefs;
}

export function getNotoEmojiCount(): number {
  return cachedById.size;
}

export function resolveNotoSvgPath(effectId: string): string | null {
  if (!effectId.startsWith('noto-')) return null;
  const hit = cachedById.get(effectId);
  if (hit) return `./effects/noto-emojis/svg/${hit.svg}`;

  // Deterministic fallback before index.json finishes loading (e.g. startup with saved preset)
  const raw = effectId.slice(5);
  const cps = raw.split('_');
  if (cps.length === 2) {
    const a = parseInt(cps[0], 16);
    const b = parseInt(cps[1], 16);
    if (a >= 0x1f1e6 && a <= 0x1f1ff && b >= 0x1f1e6 && b <= 0x1f1ff) {
      const code = String.fromCharCode(65 + (a - 0x1f1e6)) + String.fromCharCode(65 + (b - 0x1f1e6));
      return `./effects/noto-emojis/svg/flag_${code}.svg`;
    }
  }
  if (cps[0] === '1f3f4' && cps[cps.length - 1] === 'e007f') {
    const tagChars = cps
      .slice(1, -1)
      .map((c) => parseInt(c, 16) - 0xe0000)
      .filter((n) => n >= 0x20 && n <= 0x7e)
      .map((n) => String.fromCharCode(n))
      .join('')
      .toUpperCase();
    if (tagChars.length >= 4) {
      return `./effects/noto-emojis/svg/flag_${tagChars.slice(0, 2)}-${tagChars.slice(2)}.svg`;
    }
  }
  return `./effects/noto-emojis/svg/emoji_u${raw}.svg`;
}

export function loadRecentNotoIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecentNotoId(id: string): string[] {
  const prev = loadRecentNotoIds().filter((x) => x !== id);
  const next = [id, ...prev].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

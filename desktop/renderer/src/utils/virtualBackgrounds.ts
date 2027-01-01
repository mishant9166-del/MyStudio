export const SAVED_BG_STORAGE_KEY = 'mystudio_saved_virtual_bgs_v1';

export interface VirtualBackgroundAsset {
  id: string;
  label: string;
  src: string;
  custom?: boolean;
}

export const BUILTIN_BACKGROUNDS: VirtualBackgroundAsset[] = [
  { id: 'classroom', label: 'Classroom', src: './backgrounds/classroom.jpg' },
  { id: 'home-office', label: 'Home Office', src: './backgrounds/home-office.jpg' },
  { id: 'living-room', label: 'Living Room', src: './backgrounds/living-room.jpg' },
  { id: 'podcast-studio', label: 'Podcast Studio', src: './backgrounds/podcast-studio.jpg' },
  { id: 'library', label: 'Library', src: './backgrounds/library.jpg' },
  { id: 'brick-loft', label: 'Brick Loft', src: './backgrounds/brick-loft.jpg' },
  { id: 'coffee-shop', label: 'Coffee Shop', src: './backgrounds/coffee-shop.jpg' },
  { id: 'conference-room', label: 'Conference', src: './backgrounds/conference-room.jpg' },
  { id: 'tech-studio', label: 'Tech Studio', src: './backgrounds/tech-studio.jpg' },
  { id: 'minimalist-room', label: 'Minimalist', src: './backgrounds/minimalist-room.jpg' },
  { id: 'nature-window', label: 'Nature', src: './backgrounds/nature-window.jpg' },
  { id: 'lecture-hall', label: 'Lecture Hall', src: './backgrounds/lecture-hall.jpg' },
  { id: 'executive-office', label: 'Executive', src: './backgrounds/executive-office.jpg' },
];

export function loadSavedBackgrounds(): VirtualBackgroundAsset[] {
  try {
    const raw = localStorage.getItem(SAVED_BG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSavedBackgrounds(items: VirtualBackgroundAsset[]): void {
  try {
    localStorage.setItem(SAVED_BG_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function paginateBackgrounds<T>(
  items: T[],
  page: number,
  pageSize = 6
): { items: T[]; page: number; totalPages: number } {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const clampedPage = Math.max(1, Math.min(totalPages, Math.floor(page || 1)));
  const start = (clampedPage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: clampedPage,
    totalPages,
  };
}

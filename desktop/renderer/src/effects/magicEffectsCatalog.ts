import type { CustomMagicEffect, SelectedMagicEffect } from '../../../../shared/types';
// Next version: uncomment to load all 3,583 Noto emojis + skin tones into the catalog
// import { getNotoEmojiCount, getNotoEmojiDefinitions } from './notoEmojiStore';

export type MagicEffectCategory =
  | 'animal'
  | 'school'
  | 'food'
  | 'object'
  | 'sport'
  | 'border'
  | 'overlay'
  | 'filter'
  | 'distortion'
  | 'emoji'
  | 'gif'
  | 'face-accessory'
  | 'face-mask'
  | 'custom';

export interface MagicEffectDefinition {
  id: string;
  name: string;
  folder: string;
  category: MagicEffectCategory;
  defaultSize: number;
  defaultStrength: number;
  assetPath?: string;
  hidden?: boolean;
}

// Hide other built-in folders for now without deleting them
export const ACTIVE_BUILTIN_FOLDERS_ONLY = new Set<string>([
  'Animals',
  'Emojis',
  'Borders',
  'School',
  'Foods & Beverages',
  'Face Accessories',
  'Face Masks',
  'Objects',
  'Sports',
]);

export const BUILTIN_FOLDERS = [
  'Unordered',
  'GIFS',
  'Animals',
  'Borders',
  'Distortions',
  'School',
  'Emojis',
  'Face Accessories',
  'Face Masks',
  'Filters',
  'Foods & Beverages',
  'Groups',
  'Lower Thirds',
  'Objects',
  'Overlays',
  'Sports',
] as const;

export const BUILTIN_MAGIC_EFFECTS: MagicEffectDefinition[] = [
  // Animals (10 realistic PNGs + 7 Noto Animated Emoji animals = 17)
  { id: 'animal-lion', name: 'Lion', folder: 'Animals', category: 'animal', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/animals/lion.png' },
  { id: 'animal-tiger', name: 'Tiger', folder: 'Animals', category: 'animal', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/animals/tiger.png' },
  { id: 'animal-elephant', name: 'Elephant', folder: 'Animals', category: 'animal', defaultSize: 0.82, defaultStrength: 100, assetPath: './effects/animals/elephant.png' },
  { id: 'animal-horse', name: 'Horse', folder: 'Animals', category: 'animal', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/animals/horse.png' },
  { id: 'animal-dog', name: 'Dog', folder: 'Animals', category: 'animal', defaultSize: 0.75, defaultStrength: 100, assetPath: './effects/animals/dog.png' },
  { id: 'animal-cat', name: 'Cat', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/animals/cat.png' },
  { id: 'animal-fish', name: 'Fish', folder: 'Animals', category: 'animal', defaultSize: 0.68, defaultStrength: 100, assetPath: './effects/animals/fish.png' },
  { id: 'animal-dinosaur', name: 'Dinosaur', folder: 'Animals', category: 'animal', defaultSize: 0.82, defaultStrength: 100, assetPath: './effects/animals/dinosaur.png' },
  { id: 'animal-panda', name: 'Panda', folder: 'Animals', category: 'animal', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/animals/panda.png' },
  { id: 'animal-parrot', name: 'Parrot', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/animals/parrot.png' },
  { id: 'emoji-noto-frog', name: 'Frog', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f438.webp' },
  { id: 'emoji-noto-owl', name: 'Owl', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f989.webp' },
  { id: 'emoji-noto-butterfly', name: 'Butterfly', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f98b.webp' },
  { id: 'emoji-noto-bee', name: 'Bee', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f41d.webp' },
  { id: 'emoji-noto-penguin', name: 'Penguin', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f427.webp' },
  { id: 'emoji-noto-turtle', name: 'Turtle', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f422.webp' },
  { id: 'emoji-noto-octopus', name: 'Octopus', folder: 'Animals', category: 'animal', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/emojis/1f419.webp' },

  // Borders (5 custom 1920x1080 PNGs + Neon Frame + Film Strip; 3 older ones hidden without breaking saved presets)
  { id: 'border-school-abc', name: 'School ABC', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/borders/school-abc.png' },
  { id: 'border-beach', name: 'Beach', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/borders/beach.png' },
  { id: 'border-halloween', name: 'Halloween', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/borders/halloween.png' },
  { id: 'border-birthday', name: 'Birthday', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/borders/birthday.png' },
  { id: 'border-flowers', name: 'Flowers', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/borders/flowers.png' },
  { id: 'border-neon-frame', name: 'Neon Frame', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 85 },
  { id: 'border-film-strip', name: 'Film Strip', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 90 },
  { id: 'border-broadcast-brackets', name: 'Broadcast Brackets', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 90, hidden: true },
  { id: 'border-vignette-frame', name: 'Soft Vignette', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 75, hidden: true },
  { id: 'border-gradient-ribbon', name: 'Gradient Ribbon', folder: 'Borders', category: 'border', defaultSize: 1.0, defaultStrength: 85, hidden: true },

  // School (37 transparent PNGs: apples, blackboard, letters A-Z, notebook, pencil)
  { id: 'school-apples-smiling', name: 'Apples Smiling', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-smiling.png' },
  { id: 'school-apples-smiling-vertical', name: 'Apples Smiling Vertical', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-smiling-vertical.png' },
  { id: 'school-apples-red', name: 'Apples Red', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-red.png' },
  { id: 'school-apples-red-vertical', name: 'Apples Red Vertical', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-red-vertical.png' },
  { id: 'school-apples-green', name: 'Apples Green', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-green.png' },
  { id: 'school-apples-green-vertical', name: 'Apples Green Vertical', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-green-vertical.png' },
  { id: 'school-apples-dark', name: 'Apples Dark', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-dark.png' },
  { id: 'school-apples-dark-vertical', name: 'Apples Dark Vertical', folder: 'School', category: 'school', defaultSize: 0.9, defaultStrength: 100, assetPath: './effects/school/apples-dark-vertical.png' },
  { id: 'school-blackboard', name: 'Blackboard', folder: 'School', category: 'school', defaultSize: 1.6, defaultStrength: 100, assetPath: './effects/school/blackboard.png' },
  { id: 'school-letter-a', name: 'Letter A', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-A.png' },
  { id: 'school-letter-b', name: 'Letter B', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-B.png' },
  { id: 'school-letter-c', name: 'Letter C', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-C.png' },
  { id: 'school-letter-d', name: 'Letter D', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-D.png' },
  { id: 'school-letter-e', name: 'Letter E', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-E.png' },
  { id: 'school-letter-f', name: 'Letter F', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-F.png' },
  { id: 'school-letter-g', name: 'Letter G', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-G.png' },
  { id: 'school-letter-h', name: 'Letter H', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-H.png' },
  { id: 'school-letter-i', name: 'Letter I', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-I.png' },
  { id: 'school-letter-j', name: 'Letter J', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-J.png' },
  { id: 'school-letter-k', name: 'Letter K', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-K.png' },
  { id: 'school-letter-l', name: 'Letter L', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-L.png' },
  { id: 'school-letter-m', name: 'Letter M', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-M.png' },
  { id: 'school-letter-n', name: 'Letter N', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-N.png' },
  { id: 'school-letter-o', name: 'Letter O', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-O.png' },
  { id: 'school-letter-p', name: 'Letter P', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-P.png' },
  { id: 'school-letter-q', name: 'Letter Q', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-Q.png' },
  { id: 'school-letter-r', name: 'Letter R', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-R.png' },
  { id: 'school-letter-s', name: 'Letter S', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-S.png' },
  { id: 'school-letter-t', name: 'Letter T', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-T.png' },
  { id: 'school-letter-u', name: 'Letter U', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-U.png' },
  { id: 'school-letter-v', name: 'Letter V', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-V.png' },
  { id: 'school-letter-w', name: 'Letter W', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-W.png' },
  { id: 'school-letter-x', name: 'Letter X', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-X.png' },
  { id: 'school-letter-y', name: 'Letter Y', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-Y.png' },
  { id: 'school-letter-z', name: 'Letter Z', folder: 'School', category: 'school', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/school/letter-Z.png' },
  { id: 'school-notebook', name: 'Notebook', folder: 'School', category: 'school', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/school/notebook.png' },
  { id: 'school-pencil', name: 'Pencil', folder: 'School', category: 'school', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/school/pencil.png' },

  // Overlays (5)
  { id: 'overlay-studio-bokeh', name: 'Studio Bokeh', folder: 'Overlays', category: 'overlay', defaultSize: 1.0, defaultStrength: 70 },
  { id: 'overlay-sparkle-dust', name: 'Sparkle Dust', folder: 'Overlays', category: 'overlay', defaultSize: 1.0, defaultStrength: 80 },
  { id: 'overlay-rec-viewfinder', name: 'REC Viewfinder', folder: 'Overlays', category: 'overlay', defaultSize: 1.0, defaultStrength: 85 },
  { id: 'overlay-raindrops', name: 'Rain Streaks', folder: 'Overlays', category: 'overlay', defaultSize: 1.0, defaultStrength: 65 },
  { id: 'overlay-confetti', name: 'Confetti Shower', folder: 'Overlays', category: 'overlay', defaultSize: 1.0, defaultStrength: 85 },

  // Filters (5)
  { id: 'filter-warm-sunset', name: 'Warm Sunset', folder: 'Filters', category: 'filter', defaultSize: 1.0, defaultStrength: 60 },
  { id: 'filter-cool-cinema', name: 'Cool Cinema', folder: 'Filters', category: 'filter', defaultSize: 1.0, defaultStrength: 60 },
  { id: 'filter-noir-bw', name: 'Noir B&W', folder: 'Filters', category: 'filter', defaultSize: 1.0, defaultStrength: 90 },
  { id: 'filter-vintage-sepia', name: 'Vintage Sepia', folder: 'Filters', category: 'filter', defaultSize: 1.0, defaultStrength: 75 },
  { id: 'filter-vibrant-pop', name: 'Vibrant Pop', folder: 'Filters', category: 'filter', defaultSize: 1.0, defaultStrength: 70 },

  // Distortions (5)
  { id: 'distort-pixelate', name: 'Pixelate', folder: 'Distortions', category: 'distortion', defaultSize: 1.0, defaultStrength: 55 },
  { id: 'distort-mirror-h', name: 'Mirror Split', folder: 'Distortions', category: 'distortion', defaultSize: 1.0, defaultStrength: 100 },
  { id: 'distort-kaleidoscope', name: 'Kaleidoscope Quad', folder: 'Distortions', category: 'distortion', defaultSize: 1.0, defaultStrength: 100 },
  { id: 'distort-wave-ripple', name: 'Wave Ripple', folder: 'Distortions', category: 'distortion', defaultSize: 1.0, defaultStrength: 60 },
  { id: 'distort-rgb-split', name: 'RGB Split', folder: 'Distortions', category: 'distortion', defaultSize: 1.0, defaultStrength: 65 },

  // Old procedural Emojis (hidden from Emojis folder; preserved so saved presets do not break)
  { id: 'emoji-thumbs-up', name: 'Thumbs Up', folder: 'Emojis', category: 'emoji', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'emoji-fire', name: 'Fire Flame', folder: 'Emojis', category: 'emoji', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'emoji-heart', name: 'Heart Glow', folder: 'Emojis', category: 'emoji', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'emoji-star', name: 'Gold Star', folder: 'Emojis', category: 'emoji', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'emoji-100', name: '100 Badge', folder: 'Emojis', category: 'emoji', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'emoji-spark', name: 'Lightning Zap', folder: 'Emojis', category: 'emoji', defaultSize: 1.0, defaultStrength: 95, hidden: true },

  // Emojis (28 main Noto SVG emojis; full 3,583-emoji catalog commented out for next version)
  { id: 'noto-1f600', name: 'Grinning face', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f600.svg' },
  { id: 'noto-1f602', name: 'Face with tears of joy', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f602.svg' },
  { id: 'noto-1f60d', name: 'Smiling face with heart-eyes', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f60d.svg' },
  { id: 'noto-1f60e', name: 'Smiling face with sunglasses', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f60e.svg' },
  { id: 'noto-1f914', name: 'Thinking face', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f914.svg' },
  { id: 'noto-1f973', name: 'Partying face', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f973.svg' },
  { id: 'noto-1f44d', name: 'Thumbs up', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f44d.svg' },
  { id: 'noto-1f44f', name: 'Clapping hands', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f44f.svg' },
  { id: 'noto-1f64f', name: 'Folded hands', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f64f.svg' },
  { id: 'noto-1f44b', name: 'Waving hand', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f44b.svg' },
  { id: 'noto-2764', name: 'Red heart', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u2764.svg' },
  { id: 'noto-1f496', name: 'Sparkling heart', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f496.svg' },
  { id: 'noto-1f525', name: 'Fire', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f525.svg' },
  { id: 'noto-1f4af', name: 'Hundred points', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f4af.svg' },
  { id: 'noto-2b50', name: 'Star', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u2b50.svg' },
  { id: 'noto-2728', name: 'Sparkles', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u2728.svg' },
  { id: 'noto-1f389', name: 'Party popper', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f389.svg' },
  { id: 'noto-2705', name: 'Check mark button', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u2705.svg' },
  { id: 'noto-1f680', name: 'Rocket', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f680.svg' },
  { id: 'noto-1f3c6', name: 'Trophy', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f3c6.svg' },
  { id: 'noto-1f393', name: 'Graduation cap', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f393.svg' },
  { id: 'noto-1f4bb', name: 'Laptop', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f4bb.svg' },
  { id: 'noto-1f4f7', name: 'Camera', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f4f7.svg' },
  { id: 'noto-1f3a4', name: 'Microphone', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f3a4.svg' },
  { id: 'noto-1f4da', name: 'Books', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f4da.svg' },
  { id: 'noto-1f4a1', name: 'Light bulb', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u1f4a1.svg' },
  { id: 'noto-2600', name: 'Sun', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/emoji_u2600.svg' },
  { id: 'noto-1f1ee_1f1f3', name: 'India Flag', folder: 'Emojis', category: 'emoji', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/noto-emojis/svg/flag_IN.svg' },

  // Animated GIFS (5, procedural multi-frame animations drawn in code)
  { id: 'gif-live-pulse', name: 'Live Radar Pulse', folder: 'GIFS', category: 'gif', defaultSize: 1.0, defaultStrength: 90 },
  { id: 'gif-equalizer', name: 'Audio Equalizer', folder: 'GIFS', category: 'gif', defaultSize: 1.0, defaultStrength: 90 },
  { id: 'gif-starburst', name: 'Spinning Starburst', folder: 'GIFS', category: 'gif', defaultSize: 1.0, defaultStrength: 90 },
  { id: 'gif-floating-hearts', name: 'Floating Hearts', folder: 'GIFS', category: 'gif', defaultSize: 1.0, defaultStrength: 90 },
  { id: 'gif-countdown-ring', name: 'Countdown Ring', folder: 'GIFS', category: 'gif', defaultSize: 1.0, defaultStrength: 90 },

  // Foods & Beverages (11 PNGs)
  { id: 'food-burger', name: 'Burger', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/foods/burger.png' },
  { id: 'food-cheese', name: 'Cheese', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.74, defaultStrength: 100, assetPath: './effects/foods/cheese.png' },
  { id: 'food-cocktail', name: 'Cocktail', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/foods/cocktail.png' },
  { id: 'food-cookie', name: 'Cookie', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.74, defaultStrength: 100, assetPath: './effects/foods/cookie.png' },
  { id: 'food-happy-avocado', name: 'Happy Avocado', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.76, defaultStrength: 100, assetPath: './effects/foods/happy-avocado.png' },
  { id: 'food-happy-lemon', name: 'Happy Lemon', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.74, defaultStrength: 100, assetPath: './effects/foods/happy-lemon.png' },
  { id: 'food-happy-watermelon', name: 'Happy Watermelon', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/foods/happy-watermelon.png' },
  { id: 'food-ice-cream-cone', name: 'Ice Cream Cone', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/foods/ice-cream-cone.png' },
  { id: 'food-popcorn', name: 'Popcorn', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/foods/popcorn.png' },
  { id: 'food-red-apple', name: 'Red Apple', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.74, defaultStrength: 100, assetPath: './effects/foods/red-apple.png' },
  { id: 'food-sundae', name: 'Sundae', folder: 'Foods & Beverages', category: 'food', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/foods/sundae.png' },

  // Face Accessories (5 bundled PNGs, tracked to face)
  { id: 'faceacc-flying-star', name: 'Flying Star', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-accessories/flying-star.png' },
  { id: 'faceacc-mouse-mask', name: 'Mouse Mask', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-accessories/mouse-mask.png' },
  { id: 'faceacc-puppy-mask', name: 'Puppy Mask', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-accessories/puppy-mask.png' },
  { id: 'faceacc-snorkel-mask', name: 'Snorkel Mask', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-accessories/snorkel-mask.png' },
  { id: 'faceacc-summer-glasses', name: 'Summer Glasses', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-accessories/summer-glasses.png' },
  // Legacy code-drawn Face Accessories (hidden so saved presets keep working)
  { id: 'faceacc-aviator-glasses', name: 'Aviator Sunglasses', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'faceacc-royal-crown', name: 'Royal Crown', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'faceacc-cat-ears', name: 'Cat Ears', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'faceacc-studio-headphones', name: 'Studio Headphones', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'faceacc-party-hat', name: 'Party Hat', folder: 'Face Accessories', category: 'face-accessory', defaultSize: 1.0, defaultStrength: 95, hidden: true },

  // Face Masks (3 bundled PNGs, tracked to face)
  { id: 'facemask-demon-mask', name: 'Demon Mask', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-masks/demon-mask.png' },
  { id: 'facemask-kitty', name: 'Kitty', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-masks/kitty.png' },
  { id: 'facemask-tiger-mask', name: 'Tiger Mask', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 100, assetPath: './effects/face-masks/tiger-mask.png' },
  // Legacy code-drawn Face Masks (hidden so saved presets keep working)
  { id: 'facemask-cyber-visor', name: 'Cyber Visor', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'facemask-fox-mask', name: 'Fox Mask', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'facemask-masquerade', name: 'Masquerade Mask', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 95, hidden: true },
  { id: 'facemask-neon-skull', name: 'Neon Skull', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 90, hidden: true },
  { id: 'facemask-sparkle-blush', name: 'Sparkle Blush', folder: 'Face Masks', category: 'face-mask', defaultSize: 1.0, defaultStrength: 85, hidden: true },

  // Objects (8 SVGs)
  { id: 'object-doubledecker-bus', name: 'Doubledecker Bus', folder: 'Objects', category: 'object', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/objects/doubledecker-bus.svg' },
  { id: 'object-helicopter', name: 'Helicopter', folder: 'Objects', category: 'object', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/objects/helicopter.svg' },
  { id: 'object-hot-air-balloon', name: 'Hot Air Balloon', folder: 'Objects', category: 'object', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/objects/hot-air-balloon.svg' },
  { id: 'object-orange-car', name: 'Orange Car', folder: 'Objects', category: 'object', defaultSize: 0.76, defaultStrength: 100, assetPath: './effects/objects/orange-car.svg' },
  { id: 'object-soccer-ball', name: 'Soccer Ball', folder: 'Objects', category: 'object', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/objects/soccer-ball.svg' },
  { id: 'object-soccer-goal-post', name: 'Soccer Goal Post', folder: 'Objects', category: 'object', defaultSize: 0.82, defaultStrength: 100, assetPath: './effects/objects/soccer-goal-post.svg' },
  { id: 'object-truck', name: 'Truck', folder: 'Objects', category: 'object', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/objects/truck.svg' },
  { id: 'object-yacht', name: 'Yacht', folder: 'Objects', category: 'object', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/objects/yacht.svg' },

  // Sports (12 SVGs)
  { id: 'sport-award', name: 'Award', folder: 'Sports', category: 'sport', defaultSize: 0.74, defaultStrength: 100, assetPath: './effects/sports/award.svg' },
  { id: 'sport-basketball-ball', name: 'Basketball Ball', folder: 'Sports', category: 'sport', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/sports/basketball-ball.svg' },
  { id: 'sport-basketball-hoop', name: 'Basketball Hoop', folder: 'Sports', category: 'sport', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/sports/basketball-hoop.svg' },
  { id: 'sport-darts-target', name: 'Darts Target', folder: 'Sports', category: 'sport', defaultSize: 0.76, defaultStrength: 100, assetPath: './effects/sports/darts-target.svg' },
  { id: 'sport-f1-blue', name: 'F1 Blue', folder: 'Sports', category: 'sport', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/sports/f1-blue.svg' },
  { id: 'sport-f1-circuit', name: 'F1 Circuit', folder: 'Sports', category: 'sport', defaultSize: 0.82, defaultStrength: 100, assetPath: './effects/sports/f1-circuit.svg' },
  { id: 'sport-f1-red', name: 'F1 Red', folder: 'Sports', category: 'sport', defaultSize: 0.78, defaultStrength: 100, assetPath: './effects/sports/f1-red.svg' },
  { id: 'sport-foam-finger', name: 'Foam Finger', folder: 'Sports', category: 'sport', defaultSize: 0.76, defaultStrength: 100, assetPath: './effects/sports/foam-finger.svg' },
  { id: 'sport-playing-basketball', name: 'Playing Basketball', folder: 'Sports', category: 'sport', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/sports/playing-basketball.svg' },
  { id: 'sport-red-dart', name: 'Red Dart', folder: 'Sports', category: 'sport', defaultSize: 0.74, defaultStrength: 100, assetPath: './effects/sports/red-dart.svg' },
  { id: 'sport-soccer', name: 'Soccer', folder: 'Sports', category: 'sport', defaultSize: 0.8, defaultStrength: 100, assetPath: './effects/sports/soccer.svg' },
  { id: 'sport-soccer-ball', name: 'Soccer Ball', folder: 'Sports', category: 'sport', defaultSize: 0.72, defaultStrength: 100, assetPath: './effects/sports/soccer-ball.svg' },
];

export function getAllCatalogEffects(customEffects: CustomMagicEffect[]): MagicEffectDefinition[] {
  const customDefs: MagicEffectDefinition[] = customEffects.map((c) => ({
    id: c.id,
    name: c.name,
    folder: c.folder || 'Unordered',
    category: 'custom',
    defaultSize: 1.0,
    defaultStrength: 95,
  }));
  // Next version: uncomment `...getNotoEmojiDefinitions()` to include all 3,583 Noto emojis
  return [...BUILTIN_MAGIC_EFFECTS, /* ...getNotoEmojiDefinitions(), */ ...customDefs];
}

export function getVisibleFolders(
  customFolders: string[],
  customEffects: CustomMagicEffect[]
): Array<{ name: string; count: number; isCustomFolder: boolean }> {
  const all = getAllCatalogEffects(customEffects).filter((e) => !e.hidden);
  const counts = new Map<string, number>();
  for (const eff of all) {
    counts.set(eff.folder, (counts.get(eff.folder) || 0) + 1);
  }

  const orderedNames: string[] = [];
  for (const f of BUILTIN_FOLDERS) {
    if (!ACTIVE_BUILTIN_FOLDERS_ONLY.has(f) && !customFolders.includes(f)) continue;
    if (f === 'Emojis' || (counts.get(f) || 0) > 0 || customFolders.includes(f)) {
      orderedNames.push(f);
    }
  }
  for (const f of customFolders) {
    if (!orderedNames.includes(f)) {
      orderedNames.push(f);
    }
  }
  for (const eff of customEffects) {
    if (eff.folder && !orderedNames.includes(eff.folder)) {
      orderedNames.push(eff.folder);
    }
  }

  return orderedNames.map((name) => ({
    name,
    // Next version: replace with `Math.max(counts.get(name) || 0, getNotoEmojiCount())` for full Noto catalog
    count: counts.get(name) || 0,
    isCustomFolder: customFolders.includes(name),
  }));
}

export function getApplicableControls(effectId: string): {
  strength: boolean;
  size: boolean;
  position: boolean;
} {
  if (effectId.startsWith('filter-') || effectId.startsWith('distort-')) {
    return { strength: true, size: false, position: false };
  }
  if (
    effectId.startsWith('border-') ||
    effectId.startsWith('overlay-') ||
    effectId.startsWith('facemask-') ||
    effectId.startsWith('faceacc-')
  ) {
    return { strength: true, size: true, position: false };
  }
  return { strength: true, size: true, position: true };
}

export function getNextStaggeredOffset(existingCount: number): { x: number; y: number } {
  const cols = [-0.26, -0.13, 0, 0.13, 0.26];
  const rows = [-0.18, 0, 0.18];
  const col = existingCount % cols.length;
  const row = Math.floor(existingCount / cols.length) % rows.length;
  const cycle = Math.floor(existingCount / (cols.length * rows.length));
  const jitterX = cycle > 0 ? ((cycle % 3) - 1) * 0.045 : 0;
  const jitterY = cycle > 0 ? ((cycle % 2) === 0 ? 0.04 : -0.04) : 0;
  return {
    x: Math.max(-0.42, Math.min(0.42, cols[col] + jitterX)),
    y: Math.max(-0.4, Math.min(0.4, rows[row] + jitterY)),
  };
}

export function findEffectByIdOrName(
  query: string,
  customEffects: CustomMagicEffect[]
): MagicEffectDefinition | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const all = getAllCatalogEffects(customEffects).filter((e) => !e.hidden);
  return (
    all.find((e) => e.id.toLowerCase() === q) ||
    all.find((e) => e.name.toLowerCase() === q) ||
    all.find((e) => e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q))
  );
}

export function isFaceEffectId(effectId: string): boolean {
  return effectId.startsWith('faceacc-') || effectId.startsWith('facemask-');
}

export function applySingleFaceEffectSelection(
  selectedEffects: SelectedMagicEffect[],
  def: MagicEffectDefinition,
  instanceId: string
): SelectedMagicEffect[] {
  const existingSame = selectedEffects.some((ef) => ef.effectId === def.id);
  const withoutFace = selectedEffects.filter((ef) => !isFaceEffectId(ef.effectId));
  if (existingSame) {
    return withoutFace;
  }
  const faceItem: SelectedMagicEffect = {
    instanceId,
    effectId: def.id,
    name: def.name,
    folder: def.folder,
    enabled: true,
    size: def.defaultSize,
    x: 0,
    y: 0,
    strength: def.defaultStrength,
  };
  return [...withoutFace, faceItem];
}

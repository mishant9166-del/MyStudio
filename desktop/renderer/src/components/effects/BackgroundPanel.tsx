import React, { useEffect, useRef, useState } from 'react';
import { Upload, X, RotateCcw, Image as ImageIcon, Pipette, BookmarkPlus } from 'lucide-react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { useLanguage } from '../../context/LanguageContext';
import {
  AI_VISUAL_EVENT,
  DEFAULT_AI_VISUAL_SETTINGS,
  getAiVisualSettings,
  updateAiVisualSettings,
  type AiVisualSettings,
  type VirtualBgMode,
} from '../../ai/aiVisualState';
import { warmupVirtualBgSegmenter } from '../../ai/virtualBgBlurEngine';

const CHROMA_SWATCHES = [
  { label: 'Green', color: '#00B140' },
  { label: 'Blue', color: '#0047BB' },
  { label: 'Teal', color: '#009E91' },
];

const BUILTIN_BACKGROUNDS: Array<{ id: string; label: string; src: string }> = [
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

const SmoothRangeSlider: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
}> = ({ label, value, min = 0, max = 100, onChange }) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));
  return (
    <div
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const track = e.currentTarget;
        track.setPointerCapture(e.pointerId);
        const updateFromX = (clientX: number) => {
          const rect = track.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
          onChange(Math.round(min + ratio * (max - min)));
        };
        updateFromX(e.clientX);
        const onMove = (ev: PointerEvent) => {
          ev.preventDefault();
          updateFromX(ev.clientX);
        };
        const onUp = () => {
          track.removeEventListener('pointermove', onMove);
          track.removeEventListener('pointerup', onUp);
          track.removeEventListener('pointercancel', onUp);
        };
        track.addEventListener('pointermove', onMove);
        track.addEventListener('pointerup', onUp);
        track.addEventListener('pointercancel', onUp);
      }}
      className="relative w-full h-5 flex items-center cursor-pointer select-none touch-none"
    >
      <div className="w-full h-1 rounded-full bg-slate-200 dark:bg-[#2F333D] overflow-hidden pointer-events-none">
        <div className="h-full bg-[#67D3FF] rounded-full" style={{ width: `${pct}%` }} />
      </div>
      <div
        className="absolute w-3.5 h-3.5 rounded-full bg-[#00B4FF] border-2 border-white shadow-sm pointer-events-none -translate-x-1/2"
        style={{ left: `${pct}%` }}
      />
    </div>
  );
};

const SAVED_BG_STORAGE_KEY = 'mystudio_saved_virtual_bgs_v1';

interface SavedBackdrop {
  id: string;
  label: string;
  src: string;
}

function loadSavedBackdrops(): SavedBackdrop[] {
  try {
    const raw = localStorage.getItem(SAVED_BG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const BackgroundPanel = () => {
  const { t } = useLanguage();
  const [settings, setSettings] = useState<AiVisualSettings>(() => getAiVisualSettings());
  const [savedBackdrops, setSavedBackdrops] = useState<SavedBackdrop[]>(() => loadSavedBackdrops());
  const [uploadedLabel, setUploadedLabel] = useState<string>('Custom');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const persistSavedBackdrops = (next: SavedBackdrop[]) => {
    setSavedBackdrops(next);
    try {
      localStorage.setItem(SAVED_BG_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  useEffect(() => {
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<AiVisualSettings>).detail;
      if (detail) setSettings(detail);
      else setSettings(getAiVisualSettings());
    };
    window.addEventListener(AI_VISUAL_EVENT, onSync);
    return () => window.removeEventListener(AI_VISUAL_EVENT, onSync);
  }, []);

  const patch = (next: Partial<AiVisualSettings>) => {
    const updated = updateAiVisualSettings(next);
    setSettings(updated);
    if ((updated.virtualBgEnabled && updated.virtualBgMode === 'blur') || updated.autoFraming) {
      warmupVirtualBgSegmenter();
    }
  };

  const handleUploadBg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const baseName = file.name.replace(/\.[^/.]+$/, '').trim().slice(0, 18) || 'Custom';
    setUploadedLabel(baseName);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patch({
          virtualBgEnabled: true,
          virtualBgMode: 'replace',
          virtualBgReplacePreset: 'custom',
          virtualBgCustomImage: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveCurrentCustom = () => {
    const src = settings.virtualBgCustomImage;
    if (!src) return;
    if (
      BUILTIN_BACKGROUNDS.some((b) => b.src === src) ||
      savedBackdrops.some((b) => b.src === src)
    ) {
      return;
    }
    const nextItem: SavedBackdrop = {
      id: `saved_${Date.now()}`,
      label: uploadedLabel || `Saved ${savedBackdrops.length + 1}`,
      src,
    };
    persistSavedBackdrops([nextItem, ...savedBackdrops]);
  };

  const handleRemoveSavedBackdrop = (id: string, src: string) => {
    const next = savedBackdrops.filter((b) => b.id !== id);
    persistSavedBackdrops(next);
    if (settings.virtualBgCustomImage === src) {
      patch({ virtualBgCustomImage: '', virtualBgReplacePreset: 'custom' });
    }
  };

  const modeOptions: Array<{ id: VirtualBgMode; label: string }> = [
    { id: 'blur', label: 'Blur' },
    { id: 'replace', label: 'Replace' },
    { id: 'chroma', label: 'Chroma Key' },
  ];

  return (
    <PanelContainer>
      <PanelSection
        title={t('Virtual Background')}
        toggle={settings.virtualBgEnabled}
        onToggle={(val) => patch({ virtualBgEnabled: val })}
      >
        <div className="flex flex-col space-y-3 mt-4">
          {/* Clean Radio Options */}
          <div className="flex flex-col space-y-2.5">
            {modeOptions.map((opt) => {
              const active = settings.virtualBgMode === opt.id;
              const disabled = !settings.virtualBgEnabled;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => patch({ virtualBgMode: opt.id })}
                  className={`flex items-center space-x-3 text-left group py-0.5 ${
                    disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? disabled
                          ? 'border-slate-300 dark:border-slate-600'
                          : 'border-[#00B4FF]'
                        : 'border-slate-300 dark:border-slate-600 group-hover:border-slate-400'
                    }`}
                  >
                    {active && (
                      <div
                        className={`w-2 h-2 rounded-full ${
                          disabled ? 'bg-slate-300 dark:bg-slate-600' : 'bg-[#00B4FF]'
                        }`}
                      />
                    )}
                  </div>
                  <span
                    className={`text-[13px] transition-colors ${
                      disabled
                        ? 'text-slate-400 dark:text-slate-500'
                        : active
                          ? 'text-[#00B4FF] font-medium'
                          : 'text-slate-400 dark:text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200'
                    }`}
                  >
                    {t(opt.label)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Blur Controls */}
          {settings.virtualBgEnabled && settings.virtualBgMode === 'blur' && (
            <div className="pt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-semibold text-slate-400 dark:text-slate-400">
                  {t('Blur amount')}
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {settings.virtualBgBlurAmount}%
                </span>
              </div>
              <SmoothRangeSlider
                label={t('Blur amount')}
                value={settings.virtualBgBlurAmount}
                min={0}
                max={100}
                onChange={(val) => patch({ virtualBgBlurAmount: val, virtualBgEnabled: true })}
              />
            </div>
          )}

          {/* Replace Controls */}
          {settings.virtualBgEnabled && settings.virtualBgMode === 'replace' && (
            <div className="pt-2 border-t border-slate-100 dark:border-[#2A2D35] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300">
                  Backdrop
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0284c7] dark:text-[#38BDF8] hover:underline cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadBg}
                  className="hidden"
                />
              </div>

              {settings.virtualBgCustomImage &&
                !BUILTIN_BACKGROUNDS.some((b) => b.src === settings.virtualBgCustomImage) &&
                !savedBackdrops.some((b) => b.src === settings.virtualBgCustomImage) && (
                <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-[#323642] bg-slate-50 dark:bg-[#22252C]">
                  <div className="relative h-14">
                    <button
                      type="button"
                      onClick={() =>
                        patch({ virtualBgReplacePreset: 'custom', virtualBgEnabled: true })
                      }
                      className={`w-full h-full block cursor-pointer ${
                        settings.virtualBgReplacePreset === 'custom'
                          ? 'ring-2 ring-inset ring-[#00B4FF]'
                          : ''
                      }`}
                    >
                      <img
                        src={settings.virtualBgCustomImage}
                        alt="Custom background"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          virtualBgCustomImage: '',
                          virtualBgReplacePreset: 'custom',
                        })
                      }
                      className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/70 text-white hover:bg-red-500 flex items-center justify-center transition-colors cursor-pointer"
                      title="Remove custom image"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <div className="px-2 py-1 flex items-center justify-between gap-2 border-t border-slate-200/80 dark:border-[#2E323C]">
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-600 dark:text-slate-300 truncate min-w-0">
                      <ImageIcon className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{uploadedLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleSaveCurrentCustom}
                      className="shrink-0 px-2 py-0.5 rounded bg-[#00B4FF] hover:bg-[#009CE0] text-white text-[10px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      title="Save backdrop"
                    >
                      <BookmarkPlus className="w-2.5 h-2.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 max-h-[210px] overflow-y-auto pr-0.5">
                {savedBackdrops.map((bg) => {
                  const selected =
                    settings.virtualBgReplacePreset === 'custom' &&
                    settings.virtualBgCustomImage === bg.src;
                  return (
                    <div
                      key={bg.id}
                      className={`group relative h-14 rounded-lg overflow-hidden border transition-all ${
                        selected
                          ? 'border-[#00B4FF] ring-2 ring-[#00B4FF]/35'
                          : 'border-slate-200 dark:border-[#323642] hover:border-slate-300 dark:hover:border-slate-500'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          patch({
                            virtualBgReplacePreset: 'custom',
                            virtualBgCustomImage: selected ? '' : bg.src,
                            virtualBgEnabled: true,
                          })
                        }
                        className="w-full h-full block cursor-pointer"
                      >
                        <img
                          src={bg.src}
                          alt={bg.label}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        <span className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 text-[10px] font-medium text-white bg-gradient-to-t from-black/75 via-black/45 to-transparent text-left truncate">
                          {bg.label}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveSavedBackdrop(bg.id, bg.src);
                        }}
                        className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/70 text-white hover:bg-red-500 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                        title={`Remove ${bg.label}`}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  );
                })}
                {BUILTIN_BACKGROUNDS.map((bg) => {
                  const selected =
                    settings.virtualBgReplacePreset === 'custom' &&
                    settings.virtualBgCustomImage === bg.src;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() =>
                        patch({
                          virtualBgReplacePreset: 'custom',
                          virtualBgCustomImage: selected ? '' : bg.src,
                          virtualBgEnabled: true,
                        })
                      }
                      className={`group relative h-14 rounded-lg overflow-hidden border transition-all cursor-pointer ${
                        selected
                          ? 'border-[#00B4FF] ring-2 ring-[#00B4FF]/35'
                          : 'border-slate-200 dark:border-[#323642] hover:border-slate-300 dark:hover:border-slate-500'
                      }`}
                    >
                      <img
                        src={bg.src}
                        alt={bg.label}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                      <span className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 text-[10px] font-medium text-white bg-gradient-to-t from-black/75 via-black/45 to-transparent text-left truncate">
                        {bg.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chroma Key Controls */}
          {settings.virtualBgEnabled && settings.virtualBgMode === 'chroma' && (
            <div className="pt-3 border-t border-slate-100 dark:border-[#2A2D35] space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300">
                    Key Color
                  </span>
                  <span className="text-[10.5px] font-mono uppercase text-slate-400">
                    {settings.chromaColor}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {CHROMA_SWATCHES.map((sw) => {
                    const active =
                      settings.chromaColor.toLowerCase() === sw.color.toLowerCase();
                    return (
                      <button
                        key={sw.color}
                        type="button"
                        onClick={() => patch({ chromaColor: sw.color, virtualBgEnabled: true })}
                        className={`flex-1 h-6 rounded-md text-[10.5px] font-medium text-white transition-all cursor-pointer ${
                          active
                            ? 'ring-2 ring-[#00B4FF] ring-offset-1 ring-offset-white dark:ring-offset-[#1B1D21]'
                            : 'opacity-85 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: sw.color }}
                      >
                        {sw.label}
                      </button>
                    );
                  })}
                  <label
                    className="w-7 h-6 rounded-md border border-slate-200 dark:border-[#343844] bg-slate-50 dark:bg-[#23262E] flex items-center justify-center cursor-pointer hover:border-[#00B4FF] transition-colors"
                    title="Pick custom key color"
                  >
                    <Pipette className="w-3 h-3 text-slate-500 dark:text-slate-300" />
                    <input
                      type="color"
                      value={settings.chromaColor}
                      onChange={(e) =>
                        patch({ chromaColor: e.target.value, virtualBgEnabled: true })
                      }
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    Similarity
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-400">
                    {settings.chromaSimilarity}%
                  </span>
                </div>
                <SmoothRangeSlider
                  label="Similarity"
                  value={settings.chromaSimilarity}
                  min={5}
                  max={95}
                  onChange={(val) => patch({ chromaSimilarity: val, virtualBgEnabled: true })}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    Smoothness
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-400">
                    {settings.chromaSmoothness}%
                  </span>
                </div>
                <SmoothRangeSlider
                  label="Smoothness"
                  value={settings.chromaSmoothness}
                  min={0}
                  max={100}
                  onChange={(val) => patch({ chromaSmoothness: val, virtualBgEnabled: true })}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    Spill Reduction
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-400">
                    {settings.chromaSpillReduction}%
                  </span>
                </div>
                <SmoothRangeSlider
                  label="Spill Reduction"
                  value={settings.chromaSpillReduction}
                  min={0}
                  max={100}
                  onChange={(val) => patch({ chromaSpillReduction: val, virtualBgEnabled: true })}
                />
              </div>

              <div className="flex justify-end pt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      chromaColor: DEFAULT_AI_VISUAL_SETTINGS.chromaColor,
                      chromaSimilarity: DEFAULT_AI_VISUAL_SETTINGS.chromaSimilarity,
                      chromaSmoothness: DEFAULT_AI_VISUAL_SETTINGS.chromaSmoothness,
                      chromaSpillReduction: DEFAULT_AI_VISUAL_SETTINGS.chromaSpillReduction,
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-[#00B4FF] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </PanelSection>

      <PanelSection
        title={t('Auto-Framing')}
        toggle={settings.autoFraming}
        onToggle={(val) => patch({ autoFraming: val })}
      />
    </PanelContainer>
  );
};

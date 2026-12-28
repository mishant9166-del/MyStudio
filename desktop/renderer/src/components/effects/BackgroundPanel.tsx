import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  X,
  RotateCcw,
  Image as ImageIcon,
  BookmarkPlus,
  ChevronDown,
  Pipette,
  Paintbrush,
  Undo2,
  Redo2,
  Trash2,
  Eye,
  ZoomIn,
} from 'lucide-react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { useLanguage } from '../../context/LanguageContext';
import { useScenes } from '../../context/SceneContext';
import {
  AI_VISUAL_EVENT,
  DEFAULT_AI_VISUAL_SETTINGS,
  getAiVisualSettings,
  updateAiVisualSettings,
  type AiVisualSettings,
  type VirtualBgMode,
} from '../../ai/aiVisualState';
import { getVirtualBgStatus, retryVirtualBgSegmenter, warmupVirtualBgSegmenter } from '../../ai/virtualBgBlurEngine';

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
  trackBackground?: string;
}> = ({ label, value, min = 0, max = 100, onChange, trackBackground }) => {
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
      {trackBackground ? (
        <div
          className="w-full h-4 rounded-sm pointer-events-none border border-black/10"
          style={{ background: trackBackground }}
        />
      ) : (
        <div className="w-full h-1 rounded-full bg-slate-200 dark:bg-[#2F333D] overflow-hidden pointer-events-none">
          <div className="h-full bg-[#67D3FF] rounded-full" style={{ width: `${pct}%` }} />
        </div>
      )}
      <div
        className={`absolute rounded-full pointer-events-none -translate-x-1/2 ${
          trackBackground
            ? 'w-2 h-5 bg-white border border-slate-400 shadow-sm rounded-xs'
            : 'w-3.5 h-3.5 bg-[#00B4FF] border-2 border-white shadow-sm'
        }`}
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
  const { activeScene, dispatch } = useScenes();
  const [settings, setSettings] = useState<AiVisualSettings>(() => getAiVisualSettings());
  const [savedBackdrops, setSavedBackdrops] = useState<SavedBackdrop[]>(() => loadSavedBackdrops());
  const [uploadedLabel, setUploadedLabel] = useState<string>('Custom');
  const [chromaBgOpen, setChromaBgOpen] = useState(false);
  const [chromaAdvanced, setChromaAdvanced] = useState(false);
  const [brushOpen, setBrushOpen] = useState(false);
  const [brushHistory, setBrushHistory] = useState<{ undoCount: number; redoCount: number }>({
    undoCount: 0,
    redoCount: 0,
  });
  const [vbgError, setVbgError] = useState<string | null>(() => getVirtualBgStatus().error);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onErr = (ev: Event) => {
      const msg = (ev as CustomEvent<string | null>).detail;
      setVbgError(msg || null);
    };
    window.addEventListener('mystudio-vbg-error', onErr);
    return () => window.removeEventListener('mystudio-vbg-error', onErr);
  }, []);

  const activeCamera = activeScene?.sources.find((s) => s.type === 'camera' && s.visible) ||
    activeScene?.sources.find((s) => s.type === 'camera');

  useEffect(() => {
    const onHistory = (ev: Event) => {
      const detail = (ev as CustomEvent<{ undoCount: number; redoCount: number }>).detail;
      if (detail) setBrushHistory(detail);
    };
    window.addEventListener('mystudio-chroma-brush-history', onHistory);
    return () => window.removeEventListener('mystudio-chroma-brush-history', onHistory);
  }, []);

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
    if (
      (updated.virtualBgEnabled && (updated.virtualBgMode === 'blur' || updated.virtualBgMode === 'chroma')) ||
      updated.autoFraming
    ) {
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
        {settings.virtualBgEnabled && vbgError && (
          <div className="mt-2 p-2 rounded-lg border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 text-[11px] text-red-600 dark:text-red-300 flex items-center justify-between gap-2">
            <span className="leading-snug">{vbgError}</span>
            <button
              type="button"
              onClick={() => retryVirtualBgSegmenter()}
              className="shrink-0 px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-medium hover:bg-red-700 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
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

          {/* Chroma Key Controls (ManyCam-style) */}
          {settings.virtualBgEnabled && settings.virtualBgMode === 'chroma' && (
            <div className="pt-2 space-y-3.5">
              {/* Background Dropdown (Transparent or Backdrop) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setChromaBgOpen((v) => !v)}
                  className="w-full h-8 rounded-md border border-slate-200 dark:border-[#343844] bg-white dark:bg-[#22252C] overflow-hidden flex items-center justify-between pr-2 cursor-pointer hover:border-slate-300 dark:hover:border-slate-500 transition-colors"
                >
                  {settings.chromaBackdrop ? (
                    <img
                      src={settings.chromaBackdrop}
                      alt="Selected chroma backdrop"
                      className="h-full flex-1 object-cover"
                    />
                  ) : (
                    <div
                      className="h-full flex-1"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                        backgroundSize: '12px 12px',
                        backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0',
                      }}
                    />
                  )}
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
                </button>

                {chromaBgOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#22252C] shadow-xl z-40 py-1">
                    <button
                      type="button"
                      onClick={() => {
                        patch({ chromaBackdrop: '' });
                        setChromaBgOpen(false);
                      }}
                      className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left text-[11.5px] hover:bg-slate-50 dark:hover:bg-[#2B2F3A] cursor-pointer ${
                        !settings.chromaBackdrop
                          ? 'text-[#00B4FF] font-medium'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className="w-5 h-3.5 rounded-xs border border-slate-200 shrink-0"
                        style={{
                          backgroundImage:
                            'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                          backgroundSize: '8px 8px',
                          backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
                        }}
                      />
                      <span className="truncate">Transparent background</span>
                    </button>
                    {[...savedBackdrops, ...BUILTIN_BACKGROUNDS].map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => {
                          patch({ chromaBackdrop: bg.src });
                          setChromaBgOpen(false);
                        }}
                        className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left text-[11.5px] hover:bg-slate-50 dark:hover:bg-[#2B2F3A] cursor-pointer ${
                          settings.chromaBackdrop === bg.src
                            ? 'text-[#00B4FF] font-medium'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <img
                          src={bg.src}
                          alt={bg.label}
                          className="w-5 h-3.5 rounded-xs object-cover shrink-0"
                        />
                        <span className="truncate">{bg.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Color Picker (Multi-Sample) vs Auto */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => patch({ chromaPickMode: 'picker' })}
                    className="flex items-center space-x-2.5 cursor-pointer text-left"
                  >
                    <div
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        settings.chromaPickMode === 'picker'
                          ? 'border-[#00B4FF]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {settings.chromaPickMode === 'picker' && (
                        <div className="w-2 h-2 rounded-full bg-[#00B4FF]" />
                      )}
                    </div>
                    <span
                      className={`text-[12.5px] ${
                        settings.chromaPickMode === 'picker'
                          ? 'text-[#00B4FF] font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Color Picker
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          chromaPickMode: 'picker',
                          chromaEyedropperActive: !settings.chromaEyedropperActive,
                          chromaBrushActive: false,
                        })
                      }
                      className={`h-6 px-2 rounded border text-[10.5px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        settings.chromaEyedropperActive
                          ? 'border-[#00B4FF] bg-[#00B4FF] text-white'
                          : 'border-slate-200 dark:border-[#343844] text-slate-500 dark:text-slate-300 hover:border-[#00B4FF]'
                      }`}
                      title="Click on video to sample light/medium/dark green shades"
                    >
                      <Pipette className="w-3 h-3" />
                      <span>{settings.chromaEyedropperActive ? 'Sampling' : 'Sample'}</span>
                    </button>
                    <label
                      className="w-5 h-5 rounded border border-slate-200 dark:border-[#343844] cursor-pointer shadow-xs"
                      style={{ backgroundColor: settings.chromaColor }}
                      title="Add manual key color"
                    >
                      <input
                        type="color"
                        value={settings.chromaColor}
                        onChange={(e) => {
                          const hex = e.target.value.toUpperCase();
                          const existing = settings.chromaSamples || [];
                          const nextSamples = existing.includes(hex)
                            ? existing
                            : [...existing, hex].slice(-6);
                          patch({
                            chromaColor: hex,
                            chromaSamples: nextSamples,
                            chromaPickMode: 'picker',
                          });
                        }}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          chromaColor: DEFAULT_AI_VISUAL_SETTINGS.chromaColor,
                          chromaSamples: DEFAULT_AI_VISUAL_SETTINGS.chromaSamples,
                          chromaPickMode: 'picker',
                          chromaEyedropperActive: false,
                        })
                      }
                      className="text-slate-400 hover:text-[#00B4FF] cursor-pointer"
                      title="Reset sampled colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {settings.chromaPickMode === 'picker' && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-6">
                    {(settings.chromaSamples?.length ? settings.chromaSamples : [settings.chromaColor]).map(
                      (hex, idx) => (
                        <span
                          key={`${hex}-${idx}`}
                          className="group relative w-5 h-5 rounded border border-black/15 shadow-2xs"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        >
                          {(settings.chromaSamples?.length || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = settings.chromaSamples.filter((_, i) => i !== idx);
                                patch({
                                  chromaSamples: next,
                                  chromaColor: next[next.length - 1] || '#00B140',
                                });
                              }}
                              className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-slate-800 text-white hidden group-hover:flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-2 h-2" />
                            </button>
                          )}
                        </span>
                      )
                    )}
                    {settings.chromaEyedropperActive && (
                      <span className="text-[10px] text-[#00B4FF]">
                        Click light, mid &amp; dark cloth shades
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => patch({ chromaPickMode: 'auto', chromaEyedropperActive: false })}
                    className="flex items-center space-x-2.5 cursor-pointer text-left"
                  >
                    <div
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        settings.chromaPickMode === 'auto'
                          ? 'border-[#00B4FF]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {settings.chromaPickMode === 'auto' && (
                        <div className="w-2 h-2 rounded-full bg-[#00B4FF]" />
                      )}
                    </div>
                    <span
                      className={`text-[12.5px] ${
                        settings.chromaPickMode === 'auto'
                          ? 'text-[#00B4FF] font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Auto
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ chromaPickMode: 'auto', chromaEyedropperActive: false })}
                    className="text-slate-400 hover:text-[#00B4FF] cursor-pointer"
                    title="Re-detect background shades"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Blur contour */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[12px] font-semibold text-slate-400 dark:text-slate-400">
                    Blur contour
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-400">
                    {settings.chromaBlurContour}%
                  </span>
                </div>
                <SmoothRangeSlider
                  label="Blur contour"
                  value={settings.chromaBlurContour}
                  min={0}
                  max={100}
                  onChange={(val) => patch({ chromaBlurContour: val })}
                />
              </div>

              {/* Correction Brush */}
              <div className="pt-1 border-t border-slate-100 dark:border-[#2A2D35]">
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen = !brushOpen;
                      setBrushOpen(nextOpen);
                      patch({
                        chromaBrushActive: nextOpen,
                        chromaEyedropperActive: false,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 dark:text-slate-300 hover:text-[#00B4FF] cursor-pointer"
                  >
                    <Paintbrush className="w-3.5 h-3.5 text-[#00B4FF]" />
                    <span>Correction Brush</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.chromaBrushActive;
                      if (next) setBrushOpen(true);
                      patch({ chromaBrushActive: next, chromaEyedropperActive: false });
                    }}
                    className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${
                      settings.chromaBrushActive ? 'bg-[#00B4FF]' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${
                        settings.chromaBrushActive ? 'translate-x-2.5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {(brushOpen || settings.chromaBrushActive) && (
                  <div className="mt-2.5 space-y-2.5">
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'erase', label: 'Erase' },
                          { id: 'keep', label: 'Keep' },
                          { id: 'reset', label: 'Reset Auto' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            patch({
                              chromaBrushMode: m.id,
                              chromaBrushActive: true,
                              chromaEyedropperActive: false,
                            })
                          }
                          className={`py-1 rounded text-[10.5px] font-medium border transition-colors cursor-pointer ${
                            settings.chromaBrushMode === m.id
                              ? 'border-[#00B4FF] bg-[#00B4FF]/10 text-[#0284c7] dark:text-[#38BDF8]'
                              : 'border-slate-200 dark:border-[#323642] text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Brush size
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-400">
                          {settings.chromaBrushSize}px
                        </span>
                      </div>
                      <SmoothRangeSlider
                        label="Brush size"
                        value={settings.chromaBrushSize}
                        min={6}
                        max={100}
                        onChange={(val) => patch({ chromaBrushSize: val })}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Softness
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-400">
                          {settings.chromaBrushSoftness}%
                        </span>
                      </div>
                      <SmoothRangeSlider
                        label="Brush softness"
                        value={settings.chromaBrushSoftness}
                        min={0}
                        max={100}
                        onChange={(val) => patch({ chromaBrushSoftness: val })}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Strength
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-400">
                          {settings.chromaBrushStrength}%
                        </span>
                      </div>
                      <SmoothRangeSlider
                        label="Brush strength"
                        value={settings.chromaBrushStrength}
                        min={10}
                        max={100}
                        onChange={(val) => patch({ chromaBrushStrength: val })}
                      />
                    </div>

                    {activeCamera && activeScene && (
                      <div>
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            <ZoomIn className="w-3 h-3" />
                            Zoom
                          </span>
                          <span className="text-[10.5px] font-mono text-slate-400">
                            {Math.round((activeCamera.zoom || 1) * 100)}%
                          </span>
                        </div>
                        <SmoothRangeSlider
                          label="Camera Zoom"
                          value={Math.round((activeCamera.zoom || 1) * 100)}
                          min={100}
                          max={250}
                          onChange={(val) =>
                            dispatch({
                              type: 'UPDATE_SOURCE',
                              payload: {
                                sceneId: activeScene.id,
                                sourceId: activeCamera.id,
                                updates: { zoom: val / 100 },
                              },
                            })
                          }
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <Eye className="w-3 h-3" />
                        Mask view (white = kept)
                      </span>
                      <button
                        type="button"
                        onClick={() => patch({ chromaDebugMask: !settings.chromaDebugMask })}
                        className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${
                          settings.chromaDebugMask ? 'bg-[#00B4FF]' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${
                            settings.chromaDebugMask ? 'translate-x-2.5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={brushHistory.undoCount === 0}
                          onClick={() => window.dispatchEvent(new CustomEvent('mystudio-chroma-brush-undo'))}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-[#323642] text-[10.5px] text-slate-500 dark:text-slate-300 hover:border-[#00B4FF] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                          title="Undo stroke"
                        >
                          <Undo2 className="w-3 h-3" />
                          <span>Undo</span>
                        </button>
                        <button
                          type="button"
                          disabled={brushHistory.redoCount === 0}
                          onClick={() => window.dispatchEvent(new CustomEvent('mystudio-chroma-brush-redo'))}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-[#323642] text-[10.5px] text-slate-500 dark:text-slate-300 hover:border-[#00B4FF] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                          title="Redo stroke"
                        >
                          <Redo2 className="w-3 h-3" />
                          <span>Redo</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent('mystudio-chroma-brush-clear'))}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-[#323642] text-[10.5px] text-slate-400 hover:text-red-500 hover:border-red-300 inline-flex items-center gap-1 cursor-pointer"
                        title="Clear all strokes"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Advanced Settings */}
              <div className="pt-1 border-t border-slate-100 dark:border-[#2A2D35]">
                <div className="flex items-center justify-between pt-2">
                  <span className="text-[12px] font-semibold text-slate-400 dark:text-slate-400">
                    {t('Advanced Settings')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setChromaAdvanced((v) => !v)}
                    className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${
                      chromaAdvanced ? 'bg-[#00B4FF]' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${
                        chromaAdvanced ? 'translate-x-2.5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {chromaAdvanced && (
                  <div className="mt-3 space-y-2.5">
                    <div>
                      <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1 block">
                        Algorithm
                      </span>
                      <select
                        value={settings.chromaAlgorithm}
                        onChange={(e) =>
                          patch({ chromaAlgorithm: e.target.value as 'yuv' | 'hsl' })
                        }
                        className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-[#343844] bg-white dark:bg-[#22252C] text-[12px] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#00B4FF] cursor-pointer"
                      >
                        <option value="yuv">YUV</option>
                        <option value="hsl">HSL</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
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
                        onChange={(val) => patch({ chromaSimilarity: val })}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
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
                        onChange={(val) => patch({ chromaSmoothness: val })}
                      />
                    </div>

                    {settings.chromaAlgorithm === 'yuv' ? (
                      <div>
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                            Spill suppression
                          </span>
                          <span className="text-[10.5px] font-mono text-slate-400">
                            {settings.chromaSpillReduction}%
                          </span>
                        </div>
                        <SmoothRangeSlider
                          label="Spill suppression"
                          value={settings.chromaSpillReduction}
                          min={0}
                          max={100}
                          onChange={(val) => patch({ chromaSpillReduction: val })}
                        />
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                          Spill suppression
                        </span>
                        <button
                          type="button"
                          onClick={() => patch({ chromaSpillToggle: !settings.chromaSpillToggle })}
                          className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${
                            settings.chromaSpillToggle ? 'bg-[#00B4FF]' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${
                              settings.chromaSpillToggle ? 'translate-x-2.5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                          Edge shrink
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-400">
                          {settings.chromaAlgorithm === 'hsl'
                            ? settings.chromaShrinkContour
                            : settings.chromaEdgeShrink}
                          %
                        </span>
                      </div>
                      <SmoothRangeSlider
                        label="Edge shrink"
                        value={
                          settings.chromaAlgorithm === 'hsl'
                            ? settings.chromaShrinkContour
                            : settings.chromaEdgeShrink
                        }
                        min={0}
                        max={100}
                        onChange={(val) =>
                          patch(
                            settings.chromaAlgorithm === 'hsl'
                              ? { chromaShrinkContour: val }
                              : { chromaEdgeShrink: val }
                          )
                        }
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                          Edge softness
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-400">
                          {settings.chromaEdgeSoftness}%
                        </span>
                      </div>
                      <SmoothRangeSlider
                        label="Edge softness"
                        value={settings.chromaEdgeSoftness}
                        min={0}
                        max={100}
                        onChange={(val) => patch({ chromaEdgeSoftness: val })}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                          Temporal smoothing
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-400">
                          {settings.chromaTemporalSmoothing}%
                        </span>
                      </div>
                      <SmoothRangeSlider
                        label="Temporal smoothing"
                        value={settings.chromaTemporalSmoothing}
                        min={0}
                        max={100}
                        onChange={(val) => patch({ chromaTemporalSmoothing: val })}
                      />
                    </div>

                    {settings.chromaAlgorithm === 'hsl' && (
                      <div className="space-y-1.5 pt-1">
                        <SmoothRangeSlider
                          label="Hue Range"
                          value={settings.chromaHueRange}
                          min={5}
                          max={100}
                          onChange={(val) => patch({ chromaHueRange: val })}
                          trackBackground="linear-gradient(to right, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)"
                        />
                        <SmoothRangeSlider
                          label="Saturation Range"
                          value={settings.chromaSatRange}
                          min={5}
                          max={100}
                          onChange={(val) => patch({ chromaSatRange: val })}
                          trackBackground={`linear-gradient(to right, #94a3b8, ${settings.chromaColor})`}
                        />
                        <SmoothRangeSlider
                          label="Lightness Range"
                          value={settings.chromaLightRange}
                          min={5}
                          max={100}
                          onChange={(val) => patch({ chromaLightRange: val })}
                          trackBackground="linear-gradient(to right, #1e293b, #64748b, #e2e8f0)"
                        />
                      </div>
                    )}

                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          patch({
                            chromaColor: DEFAULT_AI_VISUAL_SETTINGS.chromaColor,
                            chromaSamples: DEFAULT_AI_VISUAL_SETTINGS.chromaSamples,
                            chromaSimilarity: DEFAULT_AI_VISUAL_SETTINGS.chromaSimilarity,
                            chromaSmoothness: DEFAULT_AI_VISUAL_SETTINGS.chromaSmoothness,
                            chromaSpillReduction: DEFAULT_AI_VISUAL_SETTINGS.chromaSpillReduction,
                            chromaEdgeShrink: DEFAULT_AI_VISUAL_SETTINGS.chromaEdgeShrink,
                            chromaShrinkContour: DEFAULT_AI_VISUAL_SETTINGS.chromaShrinkContour,
                            chromaEdgeSoftness: DEFAULT_AI_VISUAL_SETTINGS.chromaEdgeSoftness,
                            chromaTemporalSmoothing:
                              DEFAULT_AI_VISUAL_SETTINGS.chromaTemporalSmoothing,
                            chromaBlurContour: DEFAULT_AI_VISUAL_SETTINGS.chromaBlurContour,
                            chromaSpillToggle: DEFAULT_AI_VISUAL_SETTINGS.chromaSpillToggle,
                            chromaHueRange: DEFAULT_AI_VISUAL_SETTINGS.chromaHueRange,
                            chromaSatRange: DEFAULT_AI_VISUAL_SETTINGS.chromaSatRange,
                            chromaLightRange: DEFAULT_AI_VISUAL_SETTINGS.chromaLightRange,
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

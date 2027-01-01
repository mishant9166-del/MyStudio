import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Trash2,
  X,
  Link2,
  Unlink2,
  Image as ImageIcon,
  Video,
  SlidersHorizontal,
  Mic,
  Move,
  Palette,
  Layers,
  FileText,
  MonitorPlay,
  Play,
  ChevronLeft,
  RotateCw,
} from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAudio } from '../../context/AudioContext';
import { useRecording } from '../../context/RecordingContext';
import { useStreaming } from '../../context/StreamingContext';
import {
  AI_VISUAL_EVENT,
  getAiVisualSettings,
  updateAiVisualSettings,
  type AiVisualSettings,
} from '../../ai/aiVisualState';
import { getVirtualBgStatus, retryVirtualBgSegmenter, warmupVirtualBgSegmenter } from '../../ai/virtualBgBlurEngine';
import {
  BUILTIN_BACKGROUNDS,
  loadSavedBackgrounds,
  paginateBackgrounds,
  saveSavedBackgrounds,
  type VirtualBackgroundAsset,
} from '../../utils/virtualBackgrounds';
import type {
  CameraPictureSettings,
  CameraSource,
  ImageSource,
  MediaPictureSettings,
  PdfSource,
  PowerPointSource,
  SceneSource,
  Transform,
} from '../../../../../shared/types';
import {
  DEFAULT_APPEARANCE_RESET,
  DEFAULT_CAMERA_PICTURE,
  DEFAULT_MEDIA_PICTURE,
  PROPS_LOGICAL_HEIGHT,
  PROPS_LOGICAL_WIDTH,
  clampPdfPage,
  computeFitTransform,
  isVideoImageSource,
  seedCameraBackdropFromScene,
  shouldDisableCameraFormatControls,
  shouldUsePropertiesTabs,
} from '../../utils/studioProperties';

type SectionId =
  | 'backdrop'
  | 'camera'
  | 'picture'
  | 'audio'
  | 'pdf-pages'
  | 'pdf-display'
  | 'ppt-slides'
  | 'ppt-playback'
  | 'vid-playback'
  | 'media-picture'
  | 'vid-audio'
  | 'position'
  | 'appearance'
  | 'layer';

interface StudioPropertiesBarProps {
  selectedSourceId: string | null;
  onClose: () => void;
}

const PropToggle: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}> = ({ checked, onChange, ariaLabel, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
      checked ? 'bg-[#0088FF] dark:bg-[#00C4CC]' : 'bg-slate-300 dark:bg-[#3A3F4B]'
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-[16px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

export const StudioPropertiesBar: React.FC<StudioPropertiesBarProps> = ({
  selectedSourceId,
  onClose,
}) => {
  const { activeScene, dispatch } = useScenes();
  const { t } = useLanguage();
  const { state: audioState, dispatch: audioDispatch } = useAudio();
  const { isRecording } = useRecording();
  const { isStreaming } = useStreaming();
  const [aiSettings, setAiSettings] = useState<AiVisualSettings>(() => getAiVisualSettings());
  const [openSection, setOpenSection] = useState<SectionId>('position');
  const [bgPage, setBgPage] = useState(1);
  const [savedBgs, setSavedBgs] = useState<VirtualBackgroundAsset[]>(() => loadSavedBackgrounds());
  const [chromaSubViewOpen, setChromaSubViewOpen] = useState(false);
  const [chromaTab, setChromaTab] = useState<'colour' | 'adjust' | 'brush'>('colour');
  const [manualChromaHex, setManualChromaHex] = useState('#00B140');
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const [lockRatio, setLockRatio] = useState(true);
  const [useTabs, setUseTabs] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [lastUndoSnapshot, setLastUndoSnapshot] = useState<{
    sceneId: string;
    sourceId: string;
    label: string;
    prev: Partial<SceneSource>;
  } | null>(null);
  const dragStartRef = useRef<{
    sceneId: string;
    sourceId: string;
    label: string;
    prev: Partial<SceneSource>;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onAiChange = (e: Event) => {
      const detail = (e as CustomEvent<AiVisualSettings>).detail;
      if (detail) setAiSettings(detail);
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const cur = getAiVisualSettings();
        if (cur.chromaEyedropperActive || cur.chromaBrushActive) {
          updateAiVisualSettings({ chromaEyedropperActive: false, chromaBrushActive: false });
        }
      }
    };
    window.addEventListener(AI_VISUAL_EVENT, onAiChange);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener(AI_VISUAL_EVENT, onAiChange);
      window.removeEventListener('keydown', onEscape);
    };
  }, []);

  const source = activeScene?.sources.find((s) => s.id === selectedSourceId) ?? null;
  const isCamera = source?.type === 'camera';
  const isPdf = source?.type === 'pdf';
  const isPpt = source?.type === 'powerpoint';
  const isMedia = source?.type === 'image';
  const isVideo = isVideoImageSource(source ?? undefined);
  const isStillImage = isMedia && !isVideo;
  const sectionCount = isCamera ? 7 : isVideo ? 6 : (isPdf || isPpt) ? 5 : isStillImage ? 4 : 3;

  useEffect(() => {
    const measureLayout = () => {
      const bodyEl = bodyRef.current;
      if (!bodyEl) return;
      const availableHeight = bodyEl.clientHeight;
      const contentHeight = contentRef.current?.scrollHeight ?? 260;
      const neededContent = Math.max(contentHeight, 240);
      setUseTabs(shouldUsePropertiesTabs(availableHeight, neededContent, sectionCount));
    };

    measureLayout();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureLayout) : null;
    if (ro && bodyRef.current) ro.observe(bodyRef.current);
    window.addEventListener('resize', measureLayout);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureLayout);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, [openSection, lastUndoSnapshot, sectionCount]);

  // Automatically close if the selected source is removed
  useEffect(() => {
    if (!source) {
      onClose();
    }
  }, [source, onClose]);

  if (!activeScene || !source) return null;

  const isLocked = Boolean(source.locked);

  const captureSnapshot = (label: string) => ({
    sceneId: activeScene.id,
    sourceId: source.id,
    label,
    prev: {
      transform: { ...source.transform },
      layoutSlot: source.layoutSlot ? { ...source.layoutSlot } : undefined,
      cornerRadius: source.cornerRadius,
      opacity: source.opacity,
      borderWidth: source.borderWidth,
      borderColor: source.borderColor,
      shadowEnabled: source.shadowEnabled,
      zoom: source.zoom,
      flipX: source.flipX,
      ...(source.type === 'camera'
        ? {
            cameraPicture: source.cameraPicture ? { ...source.cameraPicture } : undefined,
            backdropMode: source.backdropMode,
            backdropColor: source.backdropColor,
          }
        : {}),
    } as Partial<SceneSource>,
  });

  const showUndoToast = (snap: NonNullable<typeof dragStartRef.current>) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setLastUndoSnapshot(snap);
    undoTimerRef.current = window.setTimeout(() => setLastUndoSnapshot(null), 10000);
  };

  const handleSliderStart = (label: string) => {
    dragStartRef.current = captureSnapshot(label);
  };

  const handleSliderCommit = () => {
    if (dragStartRef.current) {
      showUndoToast(dragStartRef.current);
      dragStartRef.current = null;
    }
  };

  const handleUndo = () => {
    if (!lastUndoSnapshot) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: lastUndoSnapshot.sceneId,
        sourceId: lastUndoSnapshot.sourceId,
        updates: lastUndoSnapshot.prev,
      },
    });
    setLastUndoSnapshot(null);
  };

  const updateTransformField = (key: keyof Transform, rawValue: string) => {
    if (isLocked) return;
    const val = Number(rawValue);
    if (!Number.isFinite(val)) return;

    const nextTransform: Transform = { ...source.transform, [key]: val };
    if (lockRatio && (key === 'width' || key === 'height')) {
      const oldW = source.transform.width > 0 ? source.transform.width : PROPS_LOGICAL_WIDTH;
      const oldH = source.transform.height > 0 ? source.transform.height : PROPS_LOGICAL_HEIGHT;
      const ar = oldW / oldH;
      if (key === 'width') {
        nextTransform.width = Math.max(10, val);
        nextTransform.height = Math.max(10, Math.round(nextTransform.width / ar));
      } else {
        nextTransform.height = Math.max(10, val);
        nextTransform.width = Math.max(10, Math.round(nextTransform.height * ar));
      }
    }

    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: activeScene.id,
        sourceId: source.id,
        updates: { transform: nextTransform },
      },
    });
  };

  const applyFitMode = (mode: 'fit' | 'fill' | 'centre') => {
    if (isLocked) return;
    const snap = captureSnapshot(mode);
    const nextTransform = computeFitTransform(source, mode);
    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: activeScene.id,
        sourceId: source.id,
        updates: { transform: nextTransform },
      },
    });
    showUndoToast(snap);
  };

  const handleReset = () => {
    if (isLocked) return;
    const snap = captureSnapshot(t('Reset'));
    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: activeScene.id,
        sourceId: source.id,
        updates: {
          transform: { x: 0, y: 0, width: PROPS_LOGICAL_WIDTH, height: PROPS_LOGICAL_HEIGHT, rotation: 0 },
          zoom: 1,
          flipX: false,
          ...DEFAULT_APPEARANCE_RESET,
          ...(source.type === 'camera'
            ? {
                cameraPicture: { ...DEFAULT_CAMERA_PICTURE },
                backdropMode: 'none' as const,
              }
            : {}),
        } as Partial<SceneSource>,
      },
    });
    showUndoToast(snap);
  };

  const handleRemove = () => {
    window.dispatchEvent(new CustomEvent('mystudio-remove-source', { detail: source.id }));
  };

  const rotationDeg = Math.round(source.transform.rotation || 0);
  const cornerRadius = Math.round(source.cornerRadius || 0);
  const opacityPct = Math.round((source.opacity ?? 1) * 100);
  const borderWidth = Math.round(source.borderWidth || 0);
  const borderColor = source.borderColor || '#FFFFFF';
  const shadowEnabled = Boolean(source.shadowEnabled);

  const inputCls =
    'w-full h-7 px-2 rounded bg-slate-100 dark:bg-[#141518] border border-slate-200 dark:border-[#2F333B] text-[12px] text-slate-800 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#0088FF] dark:focus:border-[#00C4CC] disabled:opacity-45 disabled:cursor-not-allowed';

  const btnCls =
    'h-7 px-2 rounded border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] hover:bg-slate-50 dark:hover:bg-[#2A2D34] text-[11.5px] font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed';

  const renderPositionContent = () => (
    <div className={useTabs ? 'space-y-1.5' : 'space-y-2.5'}>
      {isLocked && (
        <div className="px-2 py-1 rounded bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[10px] text-amber-800 dark:text-amber-200">
          {t('Layer is locked. Unlock it to move, resize, or reset.')}
        </div>
      )}
      <div className={useTabs ? 'grid grid-cols-4 gap-1.5' : 'grid grid-cols-2 gap-2'}>
        <label className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">X</span>
          <input
            type="number"
            disabled={isLocked}
            value={Math.round(source.transform.x)}
            onChange={(e) => updateTransformField('x', e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">Y</span>
          <input
            type="number"
            disabled={isLocked}
            value={Math.round(source.transform.y)}
            onChange={(e) => updateTransformField('y', e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="space-y-0.5" title={t('Width')}>
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{useTabs ? 'W' : t('Width')}</span>
          <input
            type="number"
            min={10}
            disabled={isLocked}
            value={Math.round(source.transform.width)}
            onChange={(e) => updateTransformField('width', e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="space-y-0.5" title={t('Height')}>
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{useTabs ? 'H' : t('Height')}</span>
          <input
            type="number"
            min={10}
            disabled={isLocked}
            value={Math.round(source.transform.height)}
            onChange={(e) => updateTransformField('height', e.target.value)}
            className={inputCls}
          />
        </label>
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setLockRatio((prev) => !prev)}
          className={`inline-flex items-center gap-1 h-7 px-2 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
            lockRatio
              ? 'border-[#0088FF]/50 bg-[#0088FF]/10 text-[#0088FF] dark:border-[#00C4CC]/50 dark:bg-[#00C4CC]/10 dark:text-[#00C4CC]'
              : 'border-slate-200 dark:border-[#2F333B] text-slate-500 dark:text-slate-400'
          }`}
        >
          {lockRatio ? <Link2 className="w-3.5 h-3.5" /> : <Unlink2 className="w-3.5 h-3.5" />}
          {t('Lock ratio')}
        </button>

        <div className="flex items-center gap-1">
          <button type="button" disabled={isLocked} onClick={() => applyFitMode('fit')} className={btnCls}>
            {t('Fit')}
          </button>
          <button type="button" disabled={isLocked} onClick={() => applyFitMode('fill')} className={btnCls}>
            {t('Fill')}
          </button>
          <button type="button" disabled={isLocked} onClick={() => applyFitMode('centre')} className={btnCls}>
            {t('Centre')}
          </button>
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">{t('Rotate')}</span>
          <span className="tabular-nums font-medium text-slate-700 dark:text-slate-200">{rotationDeg}°</span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="range"
            min={-180}
            max={180}
            disabled={isLocked}
            value={rotationDeg}
            onPointerDown={() => handleSliderStart(t('Rotate'))}
            onPointerUp={handleSliderCommit}
            onPointerCancel={handleSliderCommit}
            onChange={(e) => updateTransformField('rotation', e.target.value)}
            className="studio-prop-slider flex-1 min-w-0"
          />
          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              const snap = captureSnapshot(t('Rotate'));
              updateTransformField('rotation', String((rotationDeg - 90) % 360));
              showUndoToast(snap);
            }}
            className={btnCls}
            title="-90°"
          >
            -90°
          </button>
          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              const snap = captureSnapshot(t('Rotate'));
              updateTransformField('rotation', String((rotationDeg + 90) % 360));
              showUndoToast(snap);
            }}
            className={btnCls}
            title="+90°"
          >
            +90°
          </button>
        </div>
      </div>
    </div>
  );

  const renderAppearanceContent = () => (
    <div className={useTabs ? 'space-y-1.5' : 'space-y-2.5'}>
      <label className="block space-y-0.5 min-w-0">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">{t('Corner radius')}</span>
          <span className="tabular-nums text-slate-700 dark:text-slate-200">{cornerRadius} px</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={cornerRadius}
          onPointerDown={() => handleSliderStart(t('Corner radius'))}
          onPointerUp={handleSliderCommit}
          onPointerCancel={handleSliderCommit}
          onChange={(e) =>
            dispatch({
              type: 'UPDATE_SOURCE',
              payload: {
                sceneId: activeScene.id,
                sourceId: source.id,
                updates: { cornerRadius: Number(e.target.value) },
              },
            })
          }
          className="studio-prop-slider"
        />
      </label>

      <label className="block space-y-0.5 min-w-0">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">{t('Opacity')}</span>
          <span className="tabular-nums text-slate-700 dark:text-slate-200">{opacityPct}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={opacityPct}
          onPointerDown={() => handleSliderStart(t('Opacity'))}
          onPointerUp={handleSliderCommit}
          onPointerCancel={handleSliderCommit}
          onChange={(e) =>
            dispatch({
              type: 'UPDATE_SOURCE',
              payload: {
                sceneId: activeScene.id,
                sourceId: source.id,
                updates: { opacity: Number(e.target.value) / 100 },
              },
            })
          }
          className="studio-prop-slider"
        />
      </label>

      {/* Border width & colour on its own full-width row (prevents overlap with Drop shadow) */}
      <div className="space-y-0.5 min-w-0">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-500 dark:text-slate-400">{t('Border width')}</span>
          <span className="tabular-nums text-slate-700 dark:text-slate-200">{borderWidth} px</span>
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <input
            type="range"
            min={0}
            max={40}
            value={borderWidth}
            onPointerDown={() => handleSliderStart(t('Border width'))}
            onPointerUp={handleSliderCommit}
            onPointerCancel={handleSliderCommit}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  sourceId: source.id,
                  updates: { borderWidth: Number(e.target.value) },
                },
              })
            }
            className="studio-prop-slider flex-1 min-w-0"
          />
          <input
            type="color"
            aria-label={t('Border color')}
            value={borderColor}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  sourceId: source.id,
                  updates: { borderColor: e.target.value },
                },
              })
            }
            className="w-7 h-6 rounded border border-slate-300 dark:border-[#3A3F4B] cursor-pointer bg-transparent shrink-0"
          />
        </div>
      </div>

      {/* Drop shadow on its own full-width row with pill toggle */}
      <div className="flex items-center justify-between py-0.5 min-w-0">
        <span className="text-[11.5px] font-medium text-slate-700 dark:text-slate-200">
          {t('Drop shadow')}
        </span>
        <PropToggle
          checked={shadowEnabled}
          ariaLabel={t('Drop shadow')}
          onChange={(checked) =>
            dispatch({
              type: 'UPDATE_SOURCE',
              payload: {
                sceneId: activeScene.id,
                sourceId: source.id,
                updates: { shadowEnabled: checked },
              },
            })
          }
        />
      </div>
    </div>
  );

  const renderLayerContent = () => (
    <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: 'REORDER_SOURCE',
            payload: { sceneId: activeScene.id, sourceId: source.id, direction: 'up' },
          })
        }
        className={`${btnCls} flex items-center justify-center gap-1`}
      >
        <ArrowUp className="w-3.5 h-3.5" />
        {t('Bring forward')}
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: 'REORDER_SOURCE',
            payload: { sceneId: activeScene.id, sourceId: source.id, direction: 'down' },
          })
        }
        className={`${btnCls} flex items-center justify-center gap-1`}
      >
        <ArrowDown className="w-3.5 h-3.5" />
        {t('Send back')}
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: 'UPDATE_SOURCE',
            payload: {
              sceneId: activeScene.id,
              sourceId: source.id,
              updates: { locked: !source.locked },
            },
          })
        }
        className={`${btnCls} flex items-center justify-center gap-1 ${
          isLocked ? 'border-[#0088FF]/50 text-[#0088FF] dark:border-[#00C4CC]/50 dark:text-[#00C4CC]' : ''
        }`}
      >
        {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        {isLocked ? t('Locked') : t('Lock layer')}
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: 'UPDATE_SOURCE',
            payload: {
              sceneId: activeScene.id,
              sourceId: source.id,
              updates: { visible: !source.visible },
            },
          })
        }
        className={`${btnCls} flex items-center justify-center gap-1`}
      >
        {source.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        {source.visible ? t('Shown') : t('Hidden')}
      </button>
    </div>
  );

  const camSource = source.type === 'camera' ? (source as CameraSource) : null;
  const formatDisabled = shouldDisableCameraFormatControls(isRecording, isStreaming);
  const camPic: CameraPictureSettings = {
    ...DEFAULT_CAMERA_PICTURE,
    ...(camSource?.cameraPicture || {}),
  };
  const camZoom = Number((source.zoom ?? 1).toFixed(2));
  const micAudioSource =
    audioState.sources.find((s) => s.type === 'mic' || s.name.toLowerCase().includes('mic')) ||
    audioState.sources[0] ||
    null;

  const updateCamPicture = (patch: Partial<CameraPictureSettings>) => {
    if (!camSource) return;
    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: activeScene.id,
        sourceId: camSource.id,
        updates: {
          cameraPicture: { ...camPic, ...patch },
        } as Partial<SceneSource>,
      },
    });
  };

  const renderBackdropContent = () => {
    if (!camSource) return null;
    const mode = camSource.backdropMode || (
      aiSettings.virtualBgEnabled
        ? aiSettings.virtualBgMode === 'blur'
          ? 'blur'
          : aiSettings.virtualBgMode === 'chroma'
          ? 'chroma'
          : 'image'
        : 'none'
    );
    const vbgError = getVirtualBgStatus().error;

    const patchCameraBackdrop = (override: Partial<CameraSource>) => {
      const fullPatch = seedCameraBackdropFromScene(aiSettings, camSource, override);
      dispatch({
        type: 'UPDATE_SOURCE',
        payload: {
          sceneId: activeScene.id,
          sourceId: camSource.id,
          updates: fullPatch as Partial<SceneSource>,
        },
      });
    };

    const stopChromaTools = () => {
      if (aiSettings.chromaEyedropperActive || aiSettings.chromaBrushActive) {
        updateAiVisualSettings({ chromaEyedropperActive: false, chromaBrushActive: false });
      }
    };

    const setMode = (nextMode: 'none' | 'blur' | 'color' | 'image' | 'chroma') => {
      stopChromaTools();
      if (nextMode === 'blur' || nextMode === 'color' || nextMode === 'image') {
        warmupVirtualBgSegmenter();
      }
      patchCameraBackdrop({ backdropMode: nextMode });
      if (nextMode === 'chroma') {
        setChromaSubViewOpen(true);
      } else {
        setChromaSubViewOpen(false);
      }
    };

    // Dedicated Chroma Key sub-view with Back button and Colour / Adjust / Brush tabs (no scrolling)
    if (chromaSubViewOpen && mode === 'chroma') {
      const swatches = aiSettings.chromaSamples?.length ? aiSettings.chromaSamples : [aiSettings.chromaColor];
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                stopChromaTools();
                setChromaSubViewOpen(false);
              }}
              className={`${btnCls} flex items-center gap-1`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              {t('Back')}
            </button>
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{t('Chroma Key')}</span>
          </div>

          <div className="grid grid-cols-3 gap-1 border-b border-slate-200 dark:border-[#2A2D34] pb-1">
            {([
              { id: 'colour', label: t('Colour') },
              { id: 'adjust', label: t('Adjust') },
              { id: 'brush', label: t('Brush') },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id !== 'colour') updateAiVisualSettings({ chromaEyedropperActive: false });
                  if (tab.id !== 'brush') updateAiVisualSettings({ chromaBrushActive: false });
                  setChromaTab(tab.id);
                }}
                className={`h-6 rounded text-[10.5px] font-semibold cursor-pointer ${
                  chromaTab === tab.id
                    ? 'bg-[#0088FF]/15 text-[#0088FF] dark:bg-[#00C4CC]/15 dark:text-[#00C4CC]'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#23262B]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {chromaTab === 'colour' && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateAiVisualSettings({
                      chromaEyedropperActive: !aiSettings.chromaEyedropperActive,
                      chromaBrushActive: false,
                    })
                  }
                  className={`${btnCls} ${aiSettings.chromaEyedropperActive ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
                >
                  {aiSettings.chromaEyedropperActive ? t('Picking… (Esc)') : t('Eyedropper')}
                </button>
                <div className="flex items-center gap-1">
                  <input
                    type="color"
                    value={manualChromaHex}
                    onChange={(e) => setManualChromaHex(e.target.value)}
                    className="w-7 h-7 rounded border border-slate-200 dark:border-[#2F333B] cursor-pointer bg-transparent shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateAiVisualSettings({
                        chromaColor: manualChromaHex,
                        chromaSamples: Array.from(new Set([...swatches, manualChromaHex])).slice(-6),
                      })
                    }
                    className={`${btnCls} flex-1`}
                  >
                    {t('Add')}
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {swatches.map((hex) => (
                  <span
                    key={hex}
                    title={hex}
                    className="w-5 h-5 rounded border border-slate-300 dark:border-[#3A3F4B]"
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => updateAiVisualSettings({ chromaColor: '#00B140', chromaSamples: ['#00B140'] })}
                  className="text-[10px] text-slate-500 hover:underline ml-auto cursor-pointer"
                >
                  {t('Reset')}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(['yuv', 'hsl'] as const).map((alg) => (
                  <button
                    key={alg}
                    type="button"
                    onClick={() => updateAiVisualSettings({ chromaAlgorithm: alg })}
                    className={`${btnCls} uppercase ${aiSettings.chromaAlgorithm === alg ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
                  >
                    {alg}
                  </button>
                ))}
              </div>
            </div>
          )}

          {chromaTab === 'adjust' && (
            <div className="grid grid-cols-2 gap-x-2 gap-y-1">
              {([
                { label: t('Similarity'), key: 'chromaSimilarity' as const, min: 1, max: 100 },
                { label: t('Smoothness'), key: 'chromaSmoothness' as const, min: 0, max: 100 },
                { label: t('Spill'), key: 'chromaSpillReduction' as const, min: 0, max: 100 },
                { label: t('Edge soft'), key: 'chromaEdgeSoftness' as const, min: 0, max: 100 },
                { label: t('Edge shrink'), key: 'chromaEdgeShrink' as const, min: 0, max: 100 },
                { label: t('Temporal'), key: 'chromaTemporalSmoothing' as const, min: 0, max: 100 },
              ]).map((sl) => (
                <label key={sl.key} className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-500 dark:text-slate-400 truncate">{sl.label}</span>
                    <span className="tabular-nums">{aiSettings[sl.key]}</span>
                  </div>
                  <input
                    type="range"
                    min={sl.min}
                    max={sl.max}
                    value={aiSettings[sl.key]}
                    onChange={(e) => updateAiVisualSettings({ [sl.key]: Number(e.target.value) })}
                    className="studio-prop-slider"
                  />
                </label>
              ))}
              <div className="col-span-2 flex items-center justify-between text-[10.5px]">
                <span>{t('Debug mask')}</span>
                <PropToggle
                  checked={aiSettings.chromaDebugMask}
                  ariaLabel={t('Debug mask')}
                  onChange={(checked) => updateAiVisualSettings({ chromaDebugMask: checked })}
                />
              </div>
            </div>
          )}

          {chromaTab === 'brush' && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-3 gap-1">
                {(['erase', 'keep', 'reset'] as const).map((bm) => (
                  <button
                    key={bm}
                    type="button"
                    onClick={() =>
                      updateAiVisualSettings({
                        chromaBrushMode: bm,
                        chromaBrushActive: true,
                        chromaEyedropperActive: false,
                      })
                    }
                    className={`${btnCls} capitalize ${
                      aiSettings.chromaBrushActive && aiSettings.chromaBrushMode === bm
                        ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]'
                        : ''
                    }`}
                  >
                    {t(bm)}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-500">{t('Size')}</span>
                    <span className="tabular-nums">{aiSettings.chromaBrushSize}</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={100}
                    value={aiSettings.chromaBrushSize}
                    onChange={(e) => updateAiVisualSettings({ chromaBrushSize: Number(e.target.value) })}
                    className="studio-prop-slider"
                  />
                </label>
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-slate-500">{t('Softness')}</span>
                    <span className="tabular-nums">{aiSettings.chromaBrushSoftness}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={aiSettings.chromaBrushSoftness}
                    onChange={(e) => updateAiVisualSettings({ chromaBrushSoftness: Number(e.target.value) })}
                    className="studio-prop-slider"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => updateAiVisualSettings({ chromaBrushActive: !aiSettings.chromaBrushActive })}
                  className={`${btnCls} flex-1`}
                >
                  {aiSettings.chromaBrushActive ? t('Done (Esc)') : t('Start brush')}
                </button>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('mystudio-chroma-brush-undo'))}
                  className={btnCls}
                  title={t('Undo stroke')}
                >
                  {t('Undo')}
                </button>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('mystudio-chroma-brush-redo'))}
                  className={btnCls}
                  title={t('Redo stroke')}
                >
                  {t('Redo')}
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    const allBgs = [...savedBgs, ...BUILTIN_BACKGROUNDS];
    const pagedBgs = paginateBackgrounds(allBgs, bgPage, 6);
    const activeBgSrc = camSource.backdropImage ?? aiSettings.virtualBgCustomImage;

    const handleUploadBg = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          patchCameraBackdrop({ backdropMode: 'image', backdropImage: reader.result });
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    };

    const handleSaveCurrentBg = () => {
      if (!activeBgSrc || savedBgs.some((b) => b.src === activeBgSrc)) return;
      const next = [{ id: `saved_${Date.now()}`, label: 'Saved', src: activeBgSrc, custom: true }, ...savedBgs];
      setSavedBgs(next);
      saveSavedBackgrounds(next);
      setBgPage(1);
    };

    return (
      <div className="space-y-2">
        {mode !== 'none' && vbgError && (
          <div className="px-2 py-1.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-[10px] leading-snug text-red-700 dark:text-red-300 flex items-start justify-between gap-2">
            <span className="min-w-0 break-words">{vbgError}</span>
            <button type="button" onClick={() => retryVirtualBgSegmenter()} className="underline font-semibold shrink-0 cursor-pointer">
              {t('Retry')}
            </button>
          </div>
        )}

        <div className="grid grid-cols-5 gap-1">
          {([
            { id: 'none', label: t('None') },
            { id: 'blur', label: t('Blur') },
            { id: 'color', label: t('Colour') },
            { id: 'image', label: t('Image') },
            { id: 'chroma', label: t('Chroma') },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={`h-7 rounded border text-[10.5px] font-medium cursor-pointer transition-colors ${
                mode === opt.id
                  ? 'border-[#0088FF] bg-[#0088FF]/15 text-[#0088FF] dark:border-[#00C4CC] dark:bg-[#00C4CC]/15 dark:text-[#00C4CC]'
                  : 'border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] text-slate-600 dark:text-slate-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {mode === 'blur' && (
          <div className="grid grid-cols-2 gap-x-2 gap-y-1">
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-500">{t('Strength')}</span>
                <span className="tabular-nums">{camSource.backdropBlurAmount ?? aiSettings.virtualBgBlurAmount}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={camSource.backdropBlurAmount ?? aiSettings.virtualBgBlurAmount}
                onChange={(e) => patchCameraBackdrop({ backdropBlurAmount: Number(e.target.value) })}
                className="studio-prop-slider"
              />
            </label>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-slate-500">{t('Edge feather')}</span>
                <span className="tabular-nums">{camSource.backdropEdgeFeather ?? aiSettings.virtualBgEdgeFeather}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={camSource.backdropEdgeFeather ?? aiSettings.virtualBgEdgeFeather}
                onChange={(e) => patchCameraBackdrop({ backdropEdgeFeather: Number(e.target.value) })}
                className="studio-prop-slider"
              />
            </label>
            <div className="flex items-center justify-between text-[10.5px]">
              <span>{t('Refine edge')}</span>
              <PropToggle
                checked={camSource.backdropEdgeRefinement ?? aiSettings.virtualBgEdgeRefinement}
                ariaLabel={t('Refine edge')}
                onChange={(checked) => patchCameraBackdrop({ backdropEdgeRefinement: checked })}
              />
            </div>
            <div className="flex items-center justify-between text-[10.5px]">
              <span>{t('Debug mask')}</span>
              <PropToggle
                checked={camSource.backdropDebugMask ?? aiSettings.virtualBgBlurDebugMask}
                ariaLabel={t('Debug mask')}
                onChange={(checked) => patchCameraBackdrop({ backdropDebugMask: checked })}
              />
            </div>
          </div>
        )}

        {mode === 'color' && (
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">{t('Backdrop colour')}</span>
            <input
              type="color"
              value={camSource.backdropColor || '#1D5FE0'}
              onChange={(e) => patchCameraBackdrop({ backdropMode: 'color', backdropColor: e.target.value })}
              className="w-7 h-6 rounded border border-slate-200 dark:border-[#2F333B] cursor-pointer bg-transparent"
            />
          </div>
        )}

        {mode === 'image' && (
          <div className="space-y-1.5">
            <input ref={bgFileInputRef} type="file" accept="image/*" className="hidden" onChange={handleUploadBg} />
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => bgFileInputRef.current?.click()} className={`${btnCls} flex-1`}>
                {t('Upload')}
              </button>
              <button type="button" onClick={handleSaveCurrentBg} className={btnCls} disabled={!activeBgSrc}>
                {t('Save')}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {pagedBgs.items.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  title={bg.label}
                  onClick={() => patchCameraBackdrop({ backdropMode: 'image', backdropImage: bg.src })}
                  className={`relative h-9 rounded overflow-hidden border cursor-pointer ${
                    activeBgSrc === bg.src
                      ? 'border-[#0088FF] dark:border-[#00C4CC]'
                      : 'border-slate-200 dark:border-[#2F333B]'
                  }`}
                >
                  <img src={bg.src} alt={bg.label} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <button
                type="button"
                disabled={pagedBgs.page <= 1}
                onClick={() => setBgPage((p) => Math.max(1, p - 1))}
                className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#2F333B] disabled:opacity-40 cursor-pointer"
              >
                {t('Prev')}
              </button>
              <span>{pagedBgs.page} / {pagedBgs.totalPages}</span>
              <button
                type="button"
                disabled={pagedBgs.page >= pagedBgs.totalPages}
                onClick={() => setBgPage((p) => Math.min(pagedBgs.totalPages, p + 1))}
                className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#2F333B] disabled:opacity-40 cursor-pointer"
              >
                {t('Next')}
              </button>
            </div>
          </div>
        )}

        {mode === 'chroma' && (
          <button type="button" onClick={() => setChromaSubViewOpen(true)} className={`${btnCls} w-full`}>
            {t('Open Chroma Key')}
          </button>
        )}
      </div>
    );
  };

  const renderCameraContent = () => {
    if (!camSource) return null;
    const res = camSource.cameraResolution || '1080p';
    const fps = camSource.cameraFps || 30;
    return (
      <div className={useTabs ? 'grid grid-cols-2 gap-x-2.5 gap-y-2' : 'space-y-2'}>
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Resolution')}</span>
          <div className="grid grid-cols-2 gap-1">
            {(['1080p', '720p'] as const).map((r) => (
              <button
                key={r}
                type="button"
                disabled={formatDisabled}
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId: activeScene.id,
                      sourceId: camSource.id,
                      updates: { cameraResolution: r } as Partial<SceneSource>,
                    },
                  })
                }
                className={`${btnCls} ${res === r ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Frame rate')}</span>
          <div className="grid grid-cols-2 gap-1">
            {([30, 60] as const).map((f) => (
              <button
                key={f}
                type="button"
                disabled={formatDisabled}
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId: activeScene.id,
                      sourceId: camSource.id,
                      updates: { cameraFps: f } as Partial<SceneSource>,
                    },
                  })
                }
                className={`${btnCls} ${fps === f ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {f} fps
              </button>
            ))}
          </div>
        </div>
        {formatDisabled && (
          <div className="col-span-2 text-[10px] text-amber-600 dark:text-amber-300">
            {t('Disabled while recording or streaming.')}
          </div>
        )}
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-700 dark:text-slate-200">{t('Auto-framing')}</span>
          <PropToggle
            checked={aiSettings.autoFraming}
            ariaLabel={t('Auto-framing')}
            onChange={(checked) => updateAiVisualSettings({ autoFraming: checked })}
          />
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-700 dark:text-slate-200">{t('Mirror')}</span>
          <PropToggle
            checked={Boolean(camSource.flipX)}
            ariaLabel={t('Mirror')}
            onChange={(checked) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  sourceId: camSource.id,
                  updates: { flipX: checked },
                },
              })
            }
          />
        </div>
        <div className="col-span-2 flex items-center justify-between text-[11px]">
          <span className="text-slate-700 dark:text-slate-200">{t('Background blur')}</span>
          <PropToggle
            checked={camSource.backdropMode === 'blur'}
            ariaLabel={t('Background blur')}
            onChange={(checked) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  sourceId: camSource.id,
                  updates: { backdropMode: checked ? 'blur' : 'none' } as Partial<SceneSource>,
                },
              })
            }
          />
        </div>
        {camSource.backdropMode === 'blur' && (
          <label className="col-span-2 block space-y-0.5">
            <div className="flex justify-between text-[10.5px]">
              <span className="text-slate-500 dark:text-slate-400">{t('Blur strength')}</span>
              <span className="tabular-nums">{camSource.backdropBlurAmount ?? aiSettings.virtualBgBlurAmount}%</span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              value={camSource.backdropBlurAmount ?? aiSettings.virtualBgBlurAmount}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene.id,
                    sourceId: camSource.id,
                    updates: { backdropBlurAmount: Number(e.target.value) } as Partial<SceneSource>,
                  },
                })
              }
              className="studio-prop-slider"
            />
          </label>
        )}
      </div>
    );
  };

  const renderPictureContent = () => {
    if (!camSource) return null;
    const sliders: Array<{
      label: string;
      value: number;
      display: string;
      min: number;
      max: number;
      step: number;
      onChange: (val: number) => void;
    }> = [
      {
        label: t('Zoom'),
        value: camZoom,
        display: `${camZoom.toFixed(1)}x`,
        min: 1,
        max: 3,
        step: 0.1,
        onChange: (v) =>
          dispatch({
            type: 'UPDATE_SOURCE',
            payload: { sceneId: activeScene.id, sourceId: camSource.id, updates: { zoom: v } },
          }),
      },
      {
        label: t('Exposure'),
        value: camPic.exposure,
        display: `${camPic.exposure >= 0 ? '+' : ''}${camPic.exposure.toFixed(1)}`,
        min: -1,
        max: 1,
        step: 0.1,
        onChange: (v) => updateCamPicture({ exposure: v }),
      },
      {
        label: t('Brightness'),
        value: camPic.brightness,
        display: `${camPic.brightness}`,
        min: -50,
        max: 50,
        step: 1,
        onChange: (v) => updateCamPicture({ brightness: v }),
      },
      {
        label: t('Contrast'),
        value: camPic.contrast,
        display: `${camPic.contrast}`,
        min: -50,
        max: 50,
        step: 1,
        onChange: (v) => updateCamPicture({ contrast: v }),
      },
      {
        label: t('Saturation'),
        value: camPic.saturation,
        display: `${camPic.saturation}`,
        min: -100,
        max: 100,
        step: 1,
        onChange: (v) => updateCamPicture({ saturation: v }),
      },
      {
        label: t('Warmth'),
        value: camPic.warmth,
        display: `${camPic.warmth}`,
        min: -100,
        max: 100,
        step: 1,
        onChange: (v) => updateCamPicture({ warmth: v }),
      },
    ];
    return (
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
        {sliders.map((sl) => (
          <label key={sl.label} className="block space-y-0.5">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="text-slate-500 dark:text-slate-400 truncate">{sl.label}</span>
              <span className="tabular-nums text-slate-700 dark:text-slate-200">{sl.display}</span>
            </div>
            <input
              type="range"
              min={sl.min}
              max={sl.max}
              step={sl.step}
              value={sl.value}
              onPointerDown={() => handleSliderStart(sl.label)}
              onPointerUp={handleSliderCommit}
              onPointerCancel={handleSliderCommit}
              onChange={(e) => sl.onChange(Number(e.target.value))}
              className="studio-prop-slider"
            />
          </label>
        ))}
      </div>
    );
  };

  const renderAudioContent = () => {
    if (!micAudioSource) {
      return (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {t('No microphone input is active in Audio Mixer.')}
        </div>
      );
    }
    const volPct = Math.round(Math.max(0, Math.min(100, ((micAudioSource.volume + 60) / 60) * 100)));
    return (
      <div className="space-y-2">
        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
          {t('Device')}: {micAudioSource.name}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span>{t('Noise cancel')}</span>
            <PropToggle
              checked={Boolean(micAudioSource.noiseSuppression ?? audioState.noiseSuppression)}
              ariaLabel={t('Noise cancel')}
              onChange={(checked) =>
                audioDispatch({
                  type: 'SET_SOURCE_NOISE_SUPPRESSION',
                  payload: { sourceId: micAudioSource.id, enabled: checked },
                })
              }
            />
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span>{t('Mute')}</span>
            <PropToggle
              checked={Boolean(micAudioSource.muted)}
              ariaLabel={t('Mute')}
              onChange={(checked) =>
                audioDispatch({
                  type: 'SET_MUTE',
                  payload: { sourceId: micAudioSource.id, muted: checked },
                })
              }
            />
          </div>
        </div>
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10.5px]">
            <span className="text-slate-500 dark:text-slate-400">{t('Microphone volume')}</span>
            <span className="tabular-nums">{volPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={volPct}
            onChange={(e) => {
              const pct = Number(e.target.value);
              const db = pct === 0 ? -60 : Math.round((pct / 100) * 60 - 60);
              audioDispatch({
                type: 'SET_VOLUME',
                payload: { sourceId: micAudioSource.id, volumeDb: db },
              });
            }}
            className="studio-prop-slider"
          />
        </label>
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10.5px]">
            <span className="text-slate-500 dark:text-slate-400">{t('Audio delay')}</span>
            <span className="tabular-nums">{micAudioSource.syncOffset || 0} ms</span>
          </div>
          <input
            type="range"
            min={0}
            max={500}
            step={10}
            value={micAudioSource.syncOffset || 0}
            onChange={(e) =>
              audioDispatch({
                type: 'SET_SOURCE_SYNC_OFFSET',
                payload: { sourceId: micAudioSource.id, syncOffset: Number(e.target.value) },
              })
            }
            className="studio-prop-slider"
          />
        </label>
      </div>
    );
  };

  const pdfSource = source.type === 'pdf' ? (source as PdfSource) : null;
  const pptSource = source.type === 'powerpoint' ? (source as PowerPointSource) : null;

  const renderPdfPagesContent = () => {
    if (!pdfSource) return null;
    const total = Math.max(1, pdfSource.totalPages || 1);
    const current = clampPdfPage(pdfSource.currentPage || 1, total);
    const fit = pdfSource.pdfFit || 'page';
    const rot = (((pdfSource.pdfRotation || 0) % 360) + 360) % 360;
    const zoomPct = Math.round((pdfSource.zoom || 1) * 100);
    const setPage = (p: number) => {
      dispatch({
        type: 'UPDATE_SOURCE',
        payload: {
          sceneId: activeScene.id,
          sourceId: pdfSource.id,
          updates: { currentPage: clampPdfPage(p, total), scrollOffset: 0 } as Partial<SceneSource>,
        },
      });
    };
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium">
          <span>{t('Page')} {current} {t('of')} {total}</span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">{rot}°</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)} className={`${btnCls} flex items-center justify-center gap-1`}>
            <ChevronLeft className="w-3.5 h-3.5" />
            {t('Previous')}
          </button>
          <button type="button" disabled={current >= total} onClick={() => setPage(current + 1)} className={`${btnCls} flex items-center justify-center gap-1`}>
            {t('Next')}
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Go to page')}</span>
            <input
              type="number"
              min={1}
              max={total}
              value={current}
              onChange={(e) => setPage(Number(e.target.value))}
              className={inputCls}
            />
          </label>
          <div className="space-y-0.5">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Page count')}</span>
            <div className={`${inputCls} flex items-center opacity-75`}>{total}</div>
          </div>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Page fit')}</span>
          <div className="grid grid-cols-3 gap-1">
            {(['page', 'width', 'fill'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: { sceneId: activeScene.id, sourceId: pdfSource.id, updates: { pdfFit: m } as Partial<SceneSource> },
                  })
                }
                className={`${btnCls} capitalize ${fit === m ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {t(m)}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: pdfSource.id, updates: { pdfRotation: (rot + 270) % 360 } as Partial<SceneSource> },
              })
            }
            className={`${btnCls} flex items-center justify-center gap-1`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('Left')}
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: pdfSource.id, updates: { pdfRotation: (rot + 90) % 360 } as Partial<SceneSource> },
              })
            }
            className={`${btnCls} flex items-center justify-center gap-1`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            {t('Right')}
          </button>
        </div>
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10.5px]">
            <span className="text-slate-500 dark:text-slate-400">{t('Page zoom')}</span>
            <span className="tabular-nums">{zoomPct}%</span>
          </div>
          <input
            type="range"
            min={50}
            max={250}
            step={5}
            value={zoomPct}
            onPointerDown={() => handleSliderStart(t('Page zoom'))}
            onPointerUp={handleSliderCommit}
            onPointerCancel={handleSliderCommit}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: pdfSource.id, updates: { zoom: Number(e.target.value) / 100 } },
              })
            }
            className="studio-prop-slider"
          />
        </label>
      </div>
    );
  };

  const renderPdfDisplayContent = () => {
    if (!pdfSource) return null;
    const bg = pdfSource.pdfBackground || 'dark';
    return (
      <div className="space-y-2.5">
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Page background')}</span>
          <div className="grid grid-cols-3 gap-1">
            {([
              { id: 'white', label: t('White') },
              { id: 'dark', label: t('Dark') },
              { id: 'none', label: t('None') },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: { sceneId: activeScene.id, sourceId: pdfSource.id, updates: { pdfBackground: opt.id } as Partial<SceneSource> },
                  })
                }
                className={`${btnCls} ${bg === opt.id ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="text-slate-700 dark:text-slate-200">{t('Show page number')}</span>
          <PropToggle
            checked={Boolean(pdfSource.pdfShowPageNumber)}
            ariaLabel={t('Show page number')}
            onChange={(checked) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: pdfSource.id, updates: { pdfShowPageNumber: checked } as Partial<SceneSource> },
              })
            }
          />
        </div>
      </div>
    );
  };

  const renderPptSlidesContent = () => {
    if (!pptSource) return null;
    const fit = pptSource.pptFit || 'fill';
    return (
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => window.electronAPI?.prevPowerPointSlide?.(pptSource.id)}
            className={`${btnCls} flex items-center justify-center gap-1`}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            {t('Previous')}
          </button>
          <button
            type="button"
            onClick={() => window.electronAPI?.nextPowerPointSlide?.(pptSource.id)}
            className={`${btnCls} flex items-center justify-center gap-1`}
          >
            {t('Next')}
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Slide fit')}</span>
          <div className="grid grid-cols-2 gap-1.5">
            {([
              { id: 'fit', label: t('Fit') },
              { id: 'fill', label: t('Fill') },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: { sceneId: activeScene.id, sourceId: pptSource.id, updates: { pptFit: opt.id } as Partial<SceneSource> },
                  })
                }
                className={`${btnCls} ${fit === opt.id ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderPptPlaybackContent = () => {
    if (!pptSource) return null;
    const autoAdv = Boolean(pptSource.pptAutoAdvance);
    const intervalSec = Math.max(1, Math.min(120, Math.round(pptSource.pptIntervalSec ?? 10)));
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="text-slate-700 dark:text-slate-200">{t('Auto advance')}</span>
          <PropToggle
            checked={autoAdv}
            ariaLabel={t('Auto advance')}
            onChange={(checked) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  sourceId: pptSource.id,
                  updates: { pptAutoAdvance: checked, pptIntervalSec: intervalSec } as Partial<SceneSource>,
                },
              })
            }
          />
        </div>
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10.5px]">
            <span className="text-slate-500 dark:text-slate-400">{t('Time per slide')}</span>
            <span className="tabular-nums">{intervalSec} s</span>
          </div>
          <input
            type="range"
            min={2}
            max={60}
            step={1}
            disabled={!autoAdv}
            value={intervalSec}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  sourceId: pptSource.id,
                  updates: { pptIntervalSec: Number(e.target.value) } as Partial<SceneSource>,
                },
              })
            }
            className="studio-prop-slider"
          />
        </label>
        <p className="text-[10px] text-slate-500 dark:text-slate-400">
          {t('Stops automatically when this layer is hidden or removed.')}
        </p>
      </div>
    );
  };

  const mediaSource = source.type === 'image' ? (source as ImageSource) : null;

  const updateMediaPicture = (patch: Partial<MediaPictureSettings>) => {
    if (!mediaSource) return;
    const currentPic: MediaPictureSettings = {
      ...DEFAULT_MEDIA_PICTURE,
      ...(mediaSource.mediaPicture || {}),
    };
    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: activeScene.id,
        sourceId: mediaSource.id,
        updates: { mediaPicture: { ...currentPic, ...patch } } as Partial<SceneSource>,
      },
    });
  };

  const renderVideoPlaybackContent = () => {
    if (!mediaSource) return null;
    const speed = mediaSource.videoSpeed ?? 1;
    const loop = mediaSource.videoLoop !== false;
    const autoplay = mediaSource.videoAutoplay !== false;
    const startSec = mediaSource.videoStartSec ?? 0;
    const endSec = mediaSource.videoEndSec ?? 0;
    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('mystudio-video-control', {
                  detail: { sourceId: mediaSource.id, action: 'toggle-play' },
                })
              )
            }
            className={`${btnCls} flex items-center justify-center gap-1`}
          >
            <Play className="w-3.5 h-3.5" />
            {t('Play / Pause')}
          </button>
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent('mystudio-video-control', {
                  detail: { sourceId: mediaSource.id, action: 'restart' },
                })
              )
            }
            className={`${btnCls} flex items-center justify-center gap-1`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('Restart')}
          </button>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Speed')}</span>
          <div className="grid grid-cols-4 gap-1">
            {([0.5, 1, 1.5, 2] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId: activeScene.id,
                      sourceId: mediaSource.id,
                      updates: { videoSpeed: sp } as Partial<SceneSource>,
                    },
                  })
                }
                className={`${btnCls} ${speed === sp ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span>{t('Loop')}</span>
            <PropToggle
              checked={loop}
              ariaLabel={t('Loop')}
              onChange={(checked) =>
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: { sceneId: activeScene.id, sourceId: mediaSource.id, updates: { videoLoop: checked } as Partial<SceneSource> },
                })
              }
            />
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span>{t('Autoplay')}</span>
            <PropToggle
              checked={autoplay}
              ariaLabel={t('Autoplay')}
              onChange={(checked) =>
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: { sceneId: activeScene.id, sourceId: mediaSource.id, updates: { videoAutoplay: checked } as Partial<SceneSource> },
                })
              }
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Start (s)')}</span>
            <input
              type="number"
              min={0}
              step={1}
              value={startSec}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene.id,
                    sourceId: mediaSource.id,
                    updates: { videoStartSec: Math.max(0, Number(e.target.value) || 0) } as Partial<SceneSource>,
                  },
                })
              }
              className={inputCls}
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('End (s)')}</span>
            <input
              type="number"
              min={0}
              step={1}
              value={endSec}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene.id,
                    sourceId: mediaSource.id,
                    updates: { videoEndSec: Math.max(0, Number(e.target.value) || 0) } as Partial<SceneSource>,
                  },
                })
              }
              className={inputCls}
            />
          </label>
        </div>
      </div>
    );
  };

  const renderMediaPictureContent = () => {
    if (!mediaSource) return null;
    const fit = mediaSource.mediaFit || 'fit';
    const pic: MediaPictureSettings = {
      ...DEFAULT_MEDIA_PICTURE,
      ...(mediaSource.mediaPicture || {}),
    };
    return (
      <div className="space-y-2">
        <div className="space-y-0.5">
          <span className="text-[10.5px] text-slate-500 dark:text-slate-400">{t('Fit')}</span>
          <div className="grid grid-cols-3 gap-1">
            {(['fit', 'fill', 'crop'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: { sceneId: activeScene.id, sourceId: mediaSource.id, updates: { mediaFit: m } as Partial<SceneSource> },
                  })
                }
                className={`${btnCls} capitalize ${fit === m ? '!border-[#0088FF] dark:!border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC]' : ''}`}
              >
                {t(m)}
              </button>
            ))}
          </div>
        </div>
        {([
          { label: t('Brightness'), key: 'brightness' as const, min: -50, max: 50 },
          { label: t('Contrast'), key: 'contrast' as const, min: -50, max: 50 },
          { label: t('Saturation'), key: 'saturation' as const, min: -100, max: 100 },
        ]).map((sl) => (
          <label key={sl.key} className="block space-y-0.5">
            <div className="flex justify-between text-[10.5px]">
              <span className="text-slate-500 dark:text-slate-400">{sl.label}</span>
              <span className="tabular-nums">{pic[sl.key]}</span>
            </div>
            <input
              type="range"
              min={sl.min}
              max={sl.max}
              value={pic[sl.key]}
              onPointerDown={() => handleSliderStart(sl.label)}
              onPointerUp={handleSliderCommit}
              onPointerCancel={handleSliderCommit}
              onChange={(e) => updateMediaPicture({ [sl.key]: Number(e.target.value) })}
              className="studio-prop-slider"
            />
          </label>
        ))}
      </div>
    );
  };

  const renderVideoAudioContent = () => {
    if (!mediaSource) return null;
    const muted = Boolean(mediaSource.videoMuted);
    const volPct = Math.round((mediaSource.videoVolume ?? 1) * 100);
    const monitor = Boolean(mediaSource.videoMonitor);
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-[11.5px]">
          <span>{t('Mute')}</span>
          <PropToggle
            checked={muted}
            ariaLabel={t('Mute')}
            onChange={(checked) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: mediaSource.id, updates: { videoMuted: checked } as Partial<SceneSource> },
              })
            }
          />
        </div>
        <label className="block space-y-0.5">
          <div className="flex justify-between text-[10.5px]">
            <span className="text-slate-500 dark:text-slate-400">{t('Volume')}</span>
            <span className="tabular-nums">{volPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={volPct}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: mediaSource.id, updates: { videoVolume: Number(e.target.value) / 100 } as Partial<SceneSource> },
              })
            }
            className="studio-prop-slider"
          />
        </label>
        <div className="flex items-center justify-between text-[11.5px]">
          <span>{t('Monitor in headphones')}</span>
          <PropToggle
            checked={monitor}
            ariaLabel={t('Monitor in headphones')}
            onChange={(checked) =>
              dispatch({
                type: 'UPDATE_SOURCE',
                payload: { sceneId: activeScene.id, sourceId: mediaSource.id, updates: { videoMonitor: checked } as Partial<SceneSource> },
              })
            }
          />
        </div>
        <p className="text-[10px] text-slate-500 dark:text-slate-400">
          {t('Off by default. Recording and stream always receive video audio.')}
        </p>
      </div>
    );
  };

  const sections: Array<{
    id: SectionId;
    label: string;
    icon: React.ReactNode;
    render: () => React.ReactNode;
  }> = [
    ...(isCamera
      ? [
          { id: 'backdrop' as const, label: t('Backdrop'), icon: <ImageIcon className="w-3.5 h-3.5" />, render: renderBackdropContent },
          { id: 'camera' as const, label: t('Camera'), icon: <Video className="w-3.5 h-3.5" />, render: renderCameraContent },
          { id: 'picture' as const, label: t('Picture'), icon: <SlidersHorizontal className="w-3.5 h-3.5" />, render: renderPictureContent },
          { id: 'audio' as const, label: t('Audio'), icon: <Mic className="w-3.5 h-3.5" />, render: renderAudioContent },
        ]
      : []),
    ...(isPdf
      ? [
          { id: 'pdf-pages' as const, label: t('Pages'), icon: <FileText className="w-3.5 h-3.5" />, render: renderPdfPagesContent },
          { id: 'pdf-display' as const, label: t('Display'), icon: <ImageIcon className="w-3.5 h-3.5" />, render: renderPdfDisplayContent },
        ]
      : []),
    ...(isPpt
      ? [
          { id: 'ppt-slides' as const, label: t('Slides'), icon: <MonitorPlay className="w-3.5 h-3.5" />, render: renderPptSlidesContent },
          { id: 'ppt-playback' as const, label: t('Playback'), icon: <Play className="w-3.5 h-3.5" />, render: renderPptPlaybackContent },
        ]
      : []),
    ...(isVideo
      ? [
          { id: 'vid-playback' as const, label: t('Playback'), icon: <Play className="w-3.5 h-3.5" />, render: renderVideoPlaybackContent },
          { id: 'media-picture' as const, label: t('Picture'), icon: <SlidersHorizontal className="w-3.5 h-3.5" />, render: renderMediaPictureContent },
          { id: 'vid-audio' as const, label: t('Audio'), icon: <Mic className="w-3.5 h-3.5" />, render: renderVideoAudioContent },
        ]
      : []),
    ...(isStillImage
      ? [
          { id: 'media-picture' as const, label: t('Picture'), icon: <SlidersHorizontal className="w-3.5 h-3.5" />, render: renderMediaPictureContent },
        ]
      : []),
    { id: 'position', label: t('Position and size'), icon: <Move className="w-3.5 h-3.5" />, render: renderPositionContent },
    { id: 'appearance', label: t('Appearance'), icon: <Palette className="w-3.5 h-3.5" />, render: renderAppearanceContent },
    { id: 'layer', label: t('Layer'), icon: <Layers className="w-3.5 h-3.5" />, render: renderLayerContent },
  ];

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#1B1D21] border-l border-slate-200 dark:border-[#2A2D34] text-slate-800 dark:text-slate-100 overflow-hidden select-none">
      {/* Header */}
      <div className="px-3 pt-2.5 pb-2 border-b border-slate-200 dark:border-[#2A2D34] flex items-center justify-between gap-2 shrink-0 min-w-0">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold leading-tight truncate">{source.name}</div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 uppercase tracking-wide leading-tight mt-0.5 truncate">
            {source.type} · {Math.round(source.transform.width)} × {Math.round(source.transform.height)}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title={t('Close properties')}
          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#252830] text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body: single-row tabs when actual available height cannot fit stacked accordion, otherwise accordion */}
      <div ref={bodyRef} className="flex-1 flex flex-col min-h-0 overflow-hidden">
        {useTabs ? (
          <>
            <div className={`grid ${isCamera ? 'grid-cols-7' : isVideo ? 'grid-cols-6' : (isPdf || isPpt) ? 'grid-cols-5' : isStillImage ? 'grid-cols-4' : 'grid-cols-3'} border-b border-slate-200 dark:border-[#2A2D34] shrink-0`}>
              {sections.map((sec) => {
                const active = openSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    title={sec.label}
                    aria-label={sec.label}
                    onClick={() => setOpenSection(sec.id)}
                    className={`h-8 flex items-center justify-center border-b-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#0088FF] text-[#0088FF] dark:border-[#00C4CC] dark:text-[#00C4CC]'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    {sec.icon}
                  </button>
                );
              })}
            </div>
            <div ref={contentRef} className="flex-1 px-3 py-2 overflow-hidden min-w-0">
              {sections.find((s) => s.id === openSection)?.render()}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden divide-y divide-slate-200 dark:divide-[#2A2D34]">
            {sections.map((sec) => {
              const active = openSection === sec.id;
              return (
                <div key={sec.id} className={active ? 'flex flex-col min-h-0' : 'shrink-0'}>
                  <button
                    type="button"
                    onClick={() => setOpenSection(sec.id)}
                    className="w-full h-9 px-3 flex items-center justify-between text-[12px] font-semibold hover:bg-slate-50 dark:hover:bg-[#23262B] transition-colors cursor-pointer"
                  >
                    <span>{sec.label}</span>
                    {active ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                  {active && (
                    <div ref={contentRef} className="px-3 pb-3 pt-1">
                      {sec.render()}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Undo banner for slider/reset commits */}
      {lastUndoSnapshot && (
        <div className="mx-2.5 mb-2 px-2.5 py-1.5 rounded bg-slate-900 dark:bg-[#252830] text-white text-[11px] flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">{t('Changed')} {lastUndoSnapshot.label}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="text-[#67D3FF] font-semibold hover:underline cursor-pointer shrink-0"
          >
            {t('Undo')}
          </button>
        </div>
      )}

      {/* Footer: Reset & Remove pinned at bottom */}
      <div className="px-3 py-2.5 border-t border-slate-200 dark:border-[#2A2D34] grid grid-cols-2 gap-2 shrink-0 min-w-0">
        <button
          type="button"
          disabled={isLocked}
          onClick={handleReset}
          className={`${btnCls} h-8 flex items-center justify-center gap-1.5`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t('Reset')}
        </button>
        <button
          type="button"
          onClick={handleRemove}
          className="h-8 px-2 rounded border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/50 text-[11.5px] font-medium text-red-600 dark:text-red-300 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {t('Remove')}
        </button>
      </div>
    </div>
  );
};

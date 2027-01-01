import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useRecording } from '../../context/RecordingContext';
import { useStreaming } from '../../context/StreamingContext';
import { useAudio } from '../../context/AudioContext';
import { useScenes } from '../../context/SceneContext';
import { Video, Radio, Camera, Mic, MicOff, Monitor, PlusSquare, Plus, MoreHorizontal, Volume2, VolumeX, Maximize, Settings } from 'lucide-react';
import { StreamConfigModal } from '../streaming/StreamConfigModal';
import { useLanguage } from '../../context/LanguageContext';
import type { SidebarTab } from '../layout/MainLayout';

import { v4 as uuidv4 } from 'uuid';
import type { DisplayDevice } from '../../../../../shared/types';

const SHUTTER_AUDIO = new Audio('/mixkit-camera-shutter-hard-click-1430.wav');

export const Controls = ({
  onOpenSettings,
  onOpenSidebarTab,
}: {
  onOpenSettings: () => void;
  onOpenSidebarTab?: (tab: SidebarTab) => void;
}) => {
  const { t } = useLanguage();
  const { isRecording, isPaused, isSaving, recordingTime, startRecording, stopRecording, pauseRecording, resumeRecording } = useRecording();
  const { isStreaming } = useStreaming();
  const { state: audioState, dispatch: audioDispatch } = useAudio();
  const { state: sceneState, activeScene, dispatch: sceneDispatch } = useScenes();

  const [showStreamingModal, setShowStreamingModal] = useState(false);
  const [showScreenPicker, setShowScreenPicker] = useState(false);
  const [showPresetOverflow, setShowPresetOverflow] = useState(false);
  const [presetContainerWidth, setPresetContainerWidth] = useState(320);
  const [screenDisplays, setScreenDisplays] = useState<DisplayDevice[]>([]);
  const [screenWindows, setScreenWindows] = useState<Array<{ id: string; name: string }>>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const presetContainerRef = useRef<HTMLDivElement>(null);
  const presetOverflowRef = useRef<HTMLDivElement>(null);

  const hasVisibleCamera = Boolean(activeScene?.sources?.some((s) => s.type === 'camera' && s.visible));
  const micSources = audioState.sources.filter((s) => s.type === 'mic');
  const allMicsMuted = micSources.length > 0 && micSources.every((s) => s.muted);

  const handleToggleCamera = () => {
    const cam = activeScene?.sources?.find((s) => s.type === 'camera');
    if (cam && activeScene) {
      sceneDispatch({
        type: 'UPDATE_SOURCE',
        payload: { sceneId: activeScene.id, sourceId: cam.id, updates: { visible: !cam.visible } },
      });
    } else {
      onOpenSidebarTab?.('sources');
    }
  };

  const handleToggleMic = () => {
    if (micSources.length > 0) {
      const nextMuted = !allMicsMuted;
      micSources.forEach((m) => {
        audioDispatch({ type: 'SET_MUTE', payload: { sourceId: m.id, muted: nextMuted } });
      });
    } else {
      onOpenSidebarTab?.('audio');
    }
  };

  const handleScreenShare = () => {
    setShowScreenPicker((prev) => {
      const next = !prev;
      if (next) {
        window.electronAPI?.getDisplays?.().then(setScreenDisplays).catch(() => {});
        window.electronAPI?.listWindows?.().then(setScreenWindows).catch(() => {});
      }
      return next;
    });
  };

  const handlePickDisplay = (device: DisplayDevice) => {
    if (!activeScene) return;
    sceneDispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: uuidv4(),
          type: 'screen',
          name: device.name,
          displayId: device.id,
          captureMode: 'display',
          visible: true,
          locked: false,
          zIndex: activeScene.sources.length,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 },
        },
      },
    });
    setShowScreenPicker(false);
  };

  const handlePickWindow = (win: { id: string; name: string }) => {
    if (!activeScene) return;
    sceneDispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: uuidv4(),
          type: 'screen',
          name: win.name,
          displayId: win.id,
          captureMode: 'window',
          windowSourceId: win.id,
          visible: true,
          locked: false,
          zIndex: activeScene.sources.length,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 },
        },
      },
    });
    setShowScreenPicker(false);
  };

  const handlePickScreenArea = async () => {
    setShowScreenPicker(false);
    const res = await window.electronAPI?.selectScreenArea?.();
    if (!res || !activeScene) return;
    sceneDispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: uuidv4(),
          type: 'screen',
          name: `Custom Area (${res.widthPx}×${res.heightPx})`,
          displayId: res.displayId,
          captureMode: 'area',
          areaNorm: res.areaNorm,
          visible: true,
          locked: false,
          zIndex: activeScene.sources.length,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 },
        },
      },
    });
  };

  const handleAddSource = () => {
    onOpenSidebarTab?.('sources');
  };

  const handleMuteAll = () => {
    audioDispatch({ type: 'SET_GLOBAL_SOUND', payload: !audioState.globalSound });
  };

  const handleTakeSnapshot = () => {
    const delayStr = localStorage.getItem('mystudio_shutter_delay') || '0';
    const delay = parseInt(delayStr, 10);

    if (delay > 0) {
      setCountdown(delay);
      let current = delay;
      const interval = setInterval(() => {
        current -= 1;
        if (current > 0) {
          setCountdown(current);
        } else {
          clearInterval(interval);
          setCountdown(null);
          executeSnapshot();
        }
      }, 1000);
    } else {
      executeSnapshot();
    }
  };

  const executeSnapshot = async () => {
    const playSound = localStorage.getItem('mystudio_shutter_sound') !== 'false';
    if (playSound) {
      SHUTTER_AUDIO.currentTime = 0;
      SHUTTER_AUDIO.play().catch((e) => console.error('Audio play failed:', e));
    }

    window.dispatchEvent(new CustomEvent('play-shutter-animation'));

    const prefix = localStorage.getItem('mystudio_snapshot_prefix') || 'My Snapshot';
    const canvas = document.getElementById('main-preview-canvas') as HTMLCanvasElement;
    if (canvas) {
      const dataUrl = canvas.toDataURL('image/png');
      let folderPath = localStorage.getItem('mystudio_snapshot_path');
      const isMac = (window as any).electronAPI?.platform === 'darwin' || navigator.userAgent.includes('Mac');
      if (isMac && folderPath && /^[a-zA-Z]:\\/.test(folderPath)) {
        folderPath = null;
      }
      if (!folderPath && (window as any).electronAPI?.getPicturesPath) {
        folderPath = await (window as any).electronAPI.getPicturesPath();
      }
      const defaultFolder = (window as any).electronAPI?.platform === 'win32' ? 'C:\\Pictures\\MyStudio' : 'MyStudio';
      folderPath = folderPath || defaultFolder;

      const copyPathsStr = localStorage.getItem('mystudio_copy_paths');
      const copyPaths = copyPathsStr ? JSON.parse(copyPathsStr) : [];
      const isSaveCopyEnabled = localStorage.getItem('mystudio_save_copy') === 'true';
      const activeCopyPaths = isSaveCopyEnabled ? copyPaths : [];

      if ((window as any).electronAPI?.saveSnapshot) {
        try {
          const savedFileName = await (window as any).electronAPI.saveSnapshot(dataUrl, folderPath, prefix, activeCopyPaths);
          if (savedFileName) {
            setToastMessage(`${t('Saved')}: ${savedFileName}`);
            setTimeout(() => setToastMessage(null), 3000);
            window.dispatchEvent(new CustomEvent('snapshot-taken'));
          }
        } catch (e: any) {
          console.error('Failed to save snapshot via IPC:', e);
        }
      }
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowScreenPicker(false);
      }
      if (presetOverflowRef.current && !presetOverflowRef.current.contains(event.target as Node)) {
        setShowPresetOverflow(false);
      }
    };
    const handleRemoteSnapshot = () => {
      handleTakeSnapshot();
    };
    window.addEventListener('mystudio-take-snapshot', handleRemoteSnapshot);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('mystudio-take-snapshot', handleRemoteSnapshot);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    const el = presetContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const style = window.getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      setPresetContainerWidth(Math.max(0, Math.floor(el.clientWidth - padX)));
    };
    updateWidth();
    const raf = requestAnimationFrame(updateWidth);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateWidth) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateWidth);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [isRecording, isStreaming, isPaused, isSaving, sceneState.scenes.length]);

  const handleSelectPreset = (id: string) => {
    sceneDispatch({ type: 'SELECT_SCENE', payload: { id } });
    setShowPresetOverflow(false);
  };

  const handleAddPreset = () => {
    sceneDispatch({ type: 'ADD_SCENE', payload: { name: `Preset ${sceneState.scenes.length + 1}` } });
    setShowPresetOverflow(false);
  };

  // Compute how many 28px preset buttons fit alongside "+" (and "⋯" when overflowing)
  const SLOT_W = 32; // 28px button + 4px gap
  const allScenes = sceneState.scenes;
  const activeIdx = allScenes.findIndex((s) => s.id === activeScene?.id);
  const SAFETY_PX = 24;
  const ADD_BTN_PX = 28;
  const allFit = allScenes.length * SLOT_W + ADD_BTN_PX + SAFETY_PX <= presetContainerWidth;
  const maxVisibleSlots = allFit
    ? allScenes.length
    : Math.max(1, Math.floor((presetContainerWidth - ADD_BTN_PX - SLOT_W - SAFETY_PX) / SLOT_W));

  const visibleEntries = (() => {
    const indexed = allScenes.map((scene, index) => ({ scene, index }));
    if (allFit || indexed.length <= maxVisibleSlots) return indexed;
    if (activeIdx < maxVisibleSlots) return indexed.slice(0, maxVisibleSlots);
    // Keep the active preset visible even if it sits in the overflow range
    return [...indexed.slice(0, Math.max(0, maxVisibleSlots - 1)), indexed[activeIdx]];
  })();

  const visibleIdSet = new Set(visibleEntries.map((entry) => entry.scene.id));
  const overflowEntries = allScenes
    .map((scene, index) => ({ scene, index }))
    .filter((entry) => !visibleIdSet.has(entry.scene.id));

  const iconBtnClass = (active = false, danger = false) =>
    `h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
      danger
        ? 'bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20'
        : active
          ? 'bg-indigo-50 text-indigo-600 dark:bg-cyan-500/15 dark:text-[#00C4CC]'
          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#252830]'
    }`;

  return (
    <>
      {countdown !== null && document.getElementById('main-preview-area') && createPortal(
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[9999]">
          <div className="w-[120px] h-[120px] rounded-full border-[5px] border-[#e2e8f0] flex items-center justify-center animate-pulse">
            <span className="text-[72px] font-bold text-[#e2e8f0] tracking-tighter leading-none select-none">
              {countdown}
            </span>
          </div>
        </div>,
        document.getElementById('main-preview-area')!
      )}

      <div className="w-full h-12 flex justify-between items-center px-3 md:px-4 relative bg-white dark:bg-[#1B1D21] border-t border-slate-200 dark:border-[#2A2D34] transition-colors">
        {toastMessage && (
          <div className="absolute -top-12 left-1/2 transform -translate-x-1/2 bg-slate-800 text-white px-4 py-2 rounded-full text-xs shadow-lg z-[9999]">
            {toastMessage}
          </div>
        )}

        {/* Left: Camera, Mic, Screen Share, Add Source */}
        <div className="flex items-center gap-1 shrink-0 relative" ref={menuRef}>
          <button
            type="button"
            data-control="camera"
            onClick={handleToggleCamera}
            className={iconBtnClass(hasVisibleCamera)}
            title={hasVisibleCamera ? t('Hide Camera Layer') : t('Camera')}
          >
            <Video className="w-4 h-4" strokeWidth={2} />
            <span className="hidden 2xl:inline">{t('Camera')}</span>
          </button>

          <button
            type="button"
            data-control="mic"
            onClick={handleToggleMic}
            className={iconBtnClass(micSources.length > 0 && !allMicsMuted, allMicsMuted)}
            title={allMicsMuted ? t('Unmute Mic') : t('Mic')}
          >
            {allMicsMuted ? <MicOff className="w-4 h-4" strokeWidth={2} /> : <Mic className="w-4 h-4" strokeWidth={2} />}
            <span className="hidden 2xl:inline">{t('Mic')}</span>
          </button>

          <button
            type="button"
            data-control="screen"
            onClick={handleScreenShare}
            className={iconBtnClass(showScreenPicker)}
            title={t('Screen Share')}
          >
            <Monitor className="w-4 h-4" strokeWidth={2} />
            <span className="hidden 2xl:inline">{t('Screen')}</span>
          </button>

          <button
            type="button"
            data-control="add-source"
            onClick={handleAddSource}
            className={iconBtnClass()}
            title={t('Add Source')}
          >
            <PlusSquare className="w-4 h-4" strokeWidth={2} />
            <span className="hidden 2xl:inline">{t('Add Source')}</span>
          </button>

          {showScreenPicker && (
            <div
              data-testid="screen-picker-popover"
              className="absolute bottom-11 left-0 w-72 max-h-80 overflow-y-auto rounded-xl bg-white dark:bg-[#1E2028] border border-slate-200 dark:border-[#2E323D] shadow-xl p-2 z-[9999]"
            >
              <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {t('Select Screen or Window')}
              </div>
              {screenDisplays.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => handlePickDisplay(d)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2D37] flex items-center gap-2 cursor-pointer"
                >
                  <Monitor className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                  <span className="truncate">{d.name}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={handlePickScreenArea}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2D37] flex items-center gap-2 cursor-pointer"
              >
                <PlusSquare className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>{t('Custom Screen Area...')}</span>
              </button>
              {screenWindows.length > 0 && (
                <>
                  <div className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-t border-slate-100 dark:border-[#2E323D] mt-1">
                    {t('Windows')}
                  </div>
                  {screenWindows.slice(0, 8).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => handlePickWindow(w)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2D37] truncate block cursor-pointer"
                    >
                      {w.name}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        {/* Preset Switcher: Numbered Buttons + Overflow + Add */}
        <div
          ref={presetContainerRef}
          data-testid="bottom-bar-presets"
          className="flex items-center justify-center gap-1 min-w-0 flex-1 px-2"
        >
          <div className="flex items-center gap-1 min-w-0 relative" ref={presetOverflowRef}>
            {visibleEntries.map(({ scene, index }) => {
              const isActive = activeScene?.id === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  data-preset-btn={index + 1}
                  onClick={() => handleSelectPreset(scene.id)}
                  title={`${index + 1}. ${scene.name}`}
                  aria-label={`${scene.name}`}
                  aria-pressed={isActive}
                  className={`w-7 h-7 rounded-md text-xs font-semibold flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0088FF] dark:bg-[#00C4CC] text-white dark:text-[#111315] shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-[#252830] dark:hover:bg-[#2F333B] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {index + 1}
                </button>
              );
            })}

            {overflowEntries.length > 0 && (
              <>
                <button
                  type="button"
                  data-testid="preset-overflow-btn"
                  onClick={() => setShowPresetOverflow((prev) => !prev)}
                  title={t('More presets')}
                  aria-label={t('More presets')}
                  className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 bg-slate-100 hover:bg-slate-200 dark:bg-[#252830] dark:hover:bg-[#2F333B] text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" strokeWidth={2} />
                </button>

                {showPresetOverflow && (
                  <div
                    data-testid="preset-overflow-popover"
                    className="absolute bottom-10 right-0 w-48 max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-[#1E2028] border border-slate-200 dark:border-[#2E323D] shadow-xl p-1.5 z-[9999]"
                  >
                    {overflowEntries.map(({ scene, index }) => {
                      const isActive = activeScene?.id === scene.id;
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          onClick={() => handleSelectPreset(scene.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 cursor-pointer ${
                            isActive
                              ? 'bg-[#0088FF]/15 text-[#0088FF] dark:bg-[#00C4CC]/15 dark:text-[#00C4CC] font-semibold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2A2D37]'
                          }`}
                        >
                          <span className="w-5 text-center font-mono text-[11px] opacity-70">{index + 1}</span>
                          <span className="truncate flex-1">{scene.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            <button
              type="button"
              data-control="add-preset"
              onClick={handleAddPreset}
              title={t('Add Preset')}
              aria-label={t('Add Preset')}
              className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border border-dashed border-slate-300 dark:border-[#3A3F4B] hover:border-[#0088FF] dark:hover:border-[#00C4CC] text-slate-500 dark:text-slate-300 hover:text-[#0088FF] dark:hover:text-[#00C4CC] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* Center: Record with Timer, Go Live, Snapshot */}
        <div className="flex items-center justify-center gap-2 shrink-0 px-1.5">
          <div className="relative flex items-center gap-2">
            {isRecording && (
              <div className="flex items-center gap-2 mr-1">
                <span className="text-xs font-semibold text-red-500 font-mono tabular-nums">
                  {String(Math.floor(recordingTime / 60)).padStart(2, '0')}:{String(recordingTime % 60).padStart(2, '0')}
                </span>
                <button
                  type="button"
                  onClick={isPaused ? resumeRecording : pauseRecording}
                  className="w-7 h-7 rounded-full border border-slate-300 dark:border-slate-600 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#252830] cursor-pointer"
                  title={isPaused ? t('Resume Recording') : t('Pause Recording')}
                >
                  {isPaused ? (
                    <div className="w-0 h-0 border-t-[4px] border-t-transparent border-l-[6px] border-l-[#00a9eb] border-b-[4px] border-b-transparent ml-0.5" />
                  ) : (
                    <div className="flex gap-0.5">
                      <div className="w-0.5 h-2.5 bg-slate-500 dark:bg-slate-300 rounded-full" />
                      <div className="w-0.5 h-2.5 bg-slate-500 dark:bg-slate-300 rounded-full" />
                    </div>
                  )}
                </button>
              </div>
            )}

            {isRecording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="h-8 px-3 rounded-lg bg-red-500 hover:bg-red-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title={t('Stop recording')}
              >
                <span className="w-2.5 h-2.5 rounded-sm bg-white" />
                <span>{t('Stop')}</span>
              </button>
            ) : isSaving ? (
              <button
                type="button"
                disabled
                className="h-8 px-3 rounded-lg bg-red-500/20 text-red-500 text-xs font-semibold cursor-not-allowed"
              >
                {t('Saving...')}
              </button>
            ) : (
              <button
                type="button"
                data-control="record"
                onClick={startRecording}
                className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#252830] dark:hover:bg-[#2F333B] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                title={t('Start Recording')}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                <span>{t('Record')}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            data-control="go-live"
            onClick={() => setShowStreamingModal(true)}
            className={`h-9 px-3.5 rounded-full flex items-center gap-1.5 text-white text-xs font-semibold transition-transform cursor-pointer ${
              isStreaming ? 'bg-red-500 hover:bg-red-600 animate-pulse' : 'bg-[#1bc1ff] hover:bg-[#00a9eb] hover:scale-[1.02]'
            }`}
            title={t('Go Live')}
          >
            <Radio className="w-4 h-4" strokeWidth={2.25} />
            <span>{isStreaming ? t('Live') : t('Go Live')}</span>
          </button>

          <button
            type="button"
            data-control="snapshot"
            onClick={handleTakeSnapshot}
            className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#252830] dark:hover:bg-[#2F333B] text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            title={t('Snapshot')}
          >
            <Camera className="w-4 h-4" strokeWidth={2} />
            <span className="hidden xl:inline">{t('Snapshot')}</span>
          </button>
        </div>

        {/* Right: Mute All, Settings, Fullscreen */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-control="mute-all"
            onClick={handleMuteAll}
            className={iconBtnClass(false, !audioState.globalSound)}
            title={audioState.globalSound ? t('Mute All Audio') : t('Unmute All Audio')}
          >
            {audioState.globalSound ? <Volume2 className="w-4 h-4" strokeWidth={2} /> : <VolumeX className="w-4 h-4" strokeWidth={2} />}
            <span className="hidden 2xl:inline">{audioState.globalSound ? t('Mute all') : t('Muted')}</span>
          </button>

          <button
            type="button"
            data-control="settings"
            onClick={onOpenSettings}
            className={iconBtnClass()}
            title={t('Settings')}
          >
            <Settings className="w-4 h-4" strokeWidth={2} />
          </button>

          <button
            type="button"
            data-control="fullscreen"
            onClick={() => window.electronAPI?.toggleFullscreen?.()}
            className={iconBtnClass()}
            title={t('Toggle Fullscreen')}
          >
            <Maximize className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>
      </div>

      {showStreamingModal && (
        <StreamConfigModal onClose={() => setShowStreamingModal(false)} />
      )}
    </>
  );
};

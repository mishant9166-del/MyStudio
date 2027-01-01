import React, { useState, useRef, useEffect } from 'react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { VolumeX, Volume2, X, SkipBack, Play, Pause, SkipForward, Repeat, Shuffle, ListPlus, Trash2, Mic, Plus, Music, ChevronDown, ChevronUp, CircleMinus, CirclePlus, AudioLines, Lock, Check, Save, Headphones, Layers } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';
import { useLanguage } from '../../context/LanguageContext';
import { audioEngine } from '../../services/audioEngine';
import { v4 as uuidv4 } from 'uuid';
import type { PlaylistItem } from '../../../../../shared/types';

const formatAudioDeviceName = (name: string): string => {
  if (!name) return 'Microphone';
  return name
    .replace(/^Default\s*-\s*/i, '')
    .replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '')
    .trim() || 'Microphone';
};

const VOICE_EFFECTS = [
  { name: 'None', pro: false },
  { name: 'Helium Soft', pro: false },
  { name: 'Helium Medium', pro: false },
  { name: 'Helium Hard', pro: false },
  { name: 'Witness Soft', pro: false },
  { name: 'Witness Hard', pro: true },
  { name: 'Metallic', pro: true },
  { name: 'Bird', pro: true },
  { name: 'Scuba', pro: true },
  { name: 'Swirling', pro: true },
  { name: 'Warped', pro: true },
  { name: 'Alien', pro: true },
  { name: 'Monster', pro: true },
  { name: 'Blender', pro: true },
  { name: 'Electro', pro: true },
  { name: 'Fanfare', pro: true },
  { name: 'Guitar', pro: true },
  { name: 'Harmonica', pro: true },
  { name: 'Mosquito', pro: true },
  { name: 'Perforator', pro: true },
  { name: 'Phone', pro: true },
  { name: 'Piano', pro: true },
  { name: 'Pigs', pro: true },
  { name: 'Suspense', pro: true },
  { name: 'Synthesizer', pro: true },
  { name: 'Violine', pro: true },
  { name: 'Megaphone', pro: true },
  { name: 'Old Telephone', pro: true },
  { name: 'Dark Mader', pro: true },
  { name: 'Auditorium', pro: true },
];

const MicAudioMeter = ({ sourceId }: { sourceId: string }) => {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let animId: number;
    let lastRounded = -1;
    const update = () => {
      const cur = audioEngine.getInputLevel(sourceId);
      const rounded = Math.max(0, Math.min(100, Math.round(cur)));
      if (rounded !== lastRounded && barRef.current) {
        lastRounded = rounded;
        barRef.current.style.width = `${rounded}%`;
      }
      animId = requestAnimationFrame(update);
    };
    animId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animId);
  }, [sourceId]);

  return (
    <div className="w-full px-2.5 py-0.5">
      <div className="h-0.5 w-full bg-slate-100 rounded-full overflow-hidden">
        <div
          ref={barRef}
          className="h-full bg-[#10b981] transition-all duration-75 rounded-full"
          style={{ width: '0%' }}
        />
      </div>
    </div>
  );
};

const cleanTrackName = (name: string): string => {
  if (!name) return 'No audio playing';
  return name
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
};

interface MarqueeTextProps {
  text: string;
  className?: string;
  mode?: 'always' | 'hover';
  isHovered?: boolean;
}

const MarqueeText: React.FC<MarqueeTextProps> = ({
  text,
  className = '',
  mode = 'always',
  isHovered = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const checkOverflow = () => {
      if (containerRef.current && measureRef.current) {
        const containerW = containerRef.current.clientWidth;
        const textW = measureRef.current.scrollWidth;
        setIsOverflowing(textW > containerW + 2);
      }
    };

    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [text]);

  const shouldAnimate = isOverflowing && (mode === 'always' || (mode === 'hover' && isHovered));
  const duration = Math.max(6, Math.min(25, (text || '').length * 0.35));

  return (
    <div ref={containerRef} className={`relative overflow-hidden whitespace-nowrap ${className}`}>
      {/* Hidden measure span to detect unconstrained text width */}
      <span ref={measureRef} className="invisible absolute pointer-events-none whitespace-nowrap">
        {text}
      </span>

      {shouldAnimate ? (
        <div 
          className="inline-flex items-center whitespace-nowrap will-change-transform"
          style={{
            animation: `marquee-scroll ${duration}s linear infinite`
          }}
        >
          <span className="pr-6">{text}</span>
          <span className="pr-6 text-slate-300">•</span>
          <span className="pr-6">{text}</span>
          <span className="pr-6 text-slate-300">•</span>
        </div>
      ) : (
        <span className="truncate block" title={text}>
          {text}
        </span>
      )}
    </div>
  );
};

const PlaylistItemRow: React.FC<{
  track: PlaylistItem;
  index: number;
  isSelected: boolean;
  onPlay: () => void;
  onRemove: (e: React.MouseEvent) => void;
  removeLabel: string;
}> = ({ track, index, isSelected, onPlay, onRemove, removeLabel }) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div 
      onClick={onPlay}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`group flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer text-[11px] transition-colors ${
        isSelected ? 'bg-sky-50 dark:bg-cyan-500/15 text-[#0088FF] dark:text-[#00C4CC] font-medium' : 'hover:bg-slate-50 dark:hover:bg-[#252830] text-slate-700 dark:text-slate-200'
      }`}
    >
      <div className="flex items-center space-x-2 flex-1 min-w-0 mr-2 overflow-hidden">
        <span className="w-4 text-[10px] text-slate-400 shrink-0">{index + 1}</span>
        <MarqueeText 
          text={cleanTrackName(track.name)}
          className="flex-1 min-w-0"
          mode="hover"
          isHovered={isHovered}
        />
      </div>
      <div className="flex items-center space-x-1 shrink-0">
        <button 
          onClick={onRemove}
          className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 p-0.5 transition-opacity"
          title={removeLabel}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const AudioMixer = () => {
  const { state, dispatch } = useAudio();
  const { t } = useLanguage();
  const currentTrack = state.playlist[state.currentTrackIndex];
  const hasTrack = state.playlist.length > 0 && !!currentTrack;

  const [showAddMicMenu, setShowAddMicMenu] = useState(false);
  const [showPlaybackMenu, setShowPlaybackMenu] = useState(false);
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [openVoiceMenuSourceId, setOpenVoiceMenuSourceId] = useState<string | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showSaveMenu, setShowSaveMenu] = useState(false);
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  const [trackCurrentTime, setTrackCurrentTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(0);
  const isDraggingTimingRef = useRef(false);
  const timingBarRef = useRef<HTMLDivElement>(null);
  const addMicMenuRef = useRef<HTMLDivElement>(null);
  const playbackMenuRef = useRef<HTMLDivElement>(null);
  const voiceMenuRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  const deleteMenuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const playlistFileInputRef = useRef<HTMLInputElement>(null);

  // Clear timing display when no audio track is active
  useEffect(() => {
    if (!hasTrack) {
      setTrackCurrentTime(0);
      setTrackDuration(0);
    }
  }, [hasTrack, state.playlist.length, state.currentTrackIndex]);

  // Subscribe to real-time playlist playback timing
  useEffect(() => {
    const unsub = audioEngine.onPlaylistTimeUpdate((cur, dur) => {
      if (!isDraggingTimingRef.current) {
        setTrackCurrentTime(cur);
      }
      setTrackDuration(dur);
    });
    return unsub;
  }, []);

  const formatTrackTime = (seconds: number): string => {
    if (!seconds || isNaN(seconds) || !isFinite(seconds)) return '00:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const calculateTimeFromPointer = (clientX: number): number => {
    if (!timingBarRef.current || !trackDuration || trackDuration <= 0) return 0;
    const rect = timingBarRef.current.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * trackDuration;
  };

  const handlePointerDownTiming = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackDuration || trackDuration <= 0) return;
    isDraggingTimingRef.current = true;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    const targetSec = calculateTimeFromPointer(e.clientX);
    setTrackCurrentTime(targetSec);
    audioEngine.seekPlaylist(targetSec);
  };

  const handlePointerMoveTiming = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingTimingRef.current || !trackDuration || trackDuration <= 0) return;
    const targetSec = calculateTimeFromPointer(e.clientX);
    setTrackCurrentTime(targetSec);
    audioEngine.seekPlaylist(targetSec);
  };

  const handlePointerUpTiming = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingTimingRef.current) return;
    isDraggingTimingRef.current = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    const targetSec = calculateTimeFromPointer(e.clientX);
    setTrackCurrentTime(targetSec);
    audioEngine.seekPlaylist(targetSec);
  };

  const progressPercent = hasTrack && trackDuration > 0
    ? Math.min(100, Math.max(0, (trackCurrentTime / trackDuration) * 100))
    : 0;

  const displayTime = hasTrack
    ? formatTrackTime(trackCurrentTime)
    : '00:00';

  // Clean and deduplicate playback/monitor output devices
  const seenOutputNames = new Set<string>();
  const nonDefaultOutputs = state.outputDevices.filter(d => d.id !== 'default');
  const candidateOutputs = nonDefaultOutputs.length > 0 ? nonDefaultOutputs : state.outputDevices;
  const uniqueOutputs = candidateOutputs.filter(d => {
    const clean = formatAudioDeviceName(d.name).toLowerCase();
    if (!clean || seenOutputNames.has(clean)) return false;
    seenOutputNames.add(clean);
    return true;
  });

  // Always include "Default playback device" as the very first option
  const allPlaybackOptions = [
    { id: 'default', name: 'Default playback device' },
    ...uniqueOutputs
  ];

  const currentDeviceId = state.monitorDeviceId || 'default';
  const isDefaultSelected = currentDeviceId === 'default';

  const activeOutputDevice = isDefaultSelected
    ? allPlaybackOptions[0]
    : allPlaybackOptions.find(d => d.id === currentDeviceId) || allPlaybackOptions[0];

  const currentPlaybackDeviceName = activeOutputDevice.id === 'default'
    ? t('Default playback device')
    : formatAudioDeviceName(activeOutputDevice.name);

  const handleSelectPlaybackDevice = (deviceId: string) => {
    dispatch({ type: 'SET_MONITOR_DEVICE', payload: { deviceId } });
    setShowPlaybackMenu(false);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (addMicMenuRef.current && !addMicMenuRef.current.contains(event.target as Node)) {
        setShowAddMicMenu(false);
      }
      if (playbackMenuRef.current && !playbackMenuRef.current.contains(event.target as Node)) {
        setShowPlaybackMenu(false);
      }
      if (voiceMenuRef.current && !voiceMenuRef.current.contains(event.target as Node)) {
        setOpenVoiceMenuSourceId(null);
      }
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setShowAddMenu(false);
      }
      if (saveMenuRef.current && !saveMenuRef.current.contains(event.target as Node)) {
        setShowSaveMenu(false);
      }
      if (deleteMenuRef.current && !deleteMenuRef.current.contains(event.target as Node)) {
        setShowDeleteMenu(false);
      }
    };

    if (showAddMicMenu || openVoiceMenuSourceId || showPlaybackMenu || showAddMenu || showSaveMenu || showDeleteMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showAddMicMenu, openVoiceMenuSourceId, showPlaybackMenu, showAddMenu, showSaveMenu, showDeleteMenu]);

  const handleToggleAddMicMenu = async () => {
    if (!showAddMicMenu && window.electronAPI?.getAudioInputDevices) {
      try {
        const freshInputs = await window.electronAPI.getAudioInputDevices();
        if (freshInputs && freshInputs.length > 0) {
          dispatch({ type: 'SET_DEVICES', payload: { inputs: freshInputs, outputs: state.outputDevices } });
        }
      } catch {}
    }
    setShowAddMicMenu(prev => !prev);
  };

  const handleAddMic = (deviceId: string, name?: string) => {
    const dev = state.inputDevices.find(d => d.id === deviceId);
    const cleanName = formatAudioDeviceName(name || dev?.name || 'Microphone');
    dispatch({
      type: 'ADD_SOURCE',
      payload: {
        sourceId: uuidv4(),
        deviceId: deviceId,
        type: 'mic',
        name: cleanName
      }
    });
    setShowAddMicMenu(false);
  };

  const handleAddAudioFiles = async () => {
    if (window.electronAPI?.selectAudioFiles) {
      try {
        const filePaths = await window.electronAPI.selectAudioFiles();
        if (filePaths && filePaths.length > 0) {
          const newItems: PlaylistItem[] = [];
          for (const fp of filePaths) {
            const name = fp.split(/[/\\]/).pop() || 'Audio Track';
            const dataUrl = await window.electronAPI.readAudioFile?.(fp);
            if (dataUrl) {
              newItems.push({
                id: uuidv4(),
                name,
                filePath: fp,
                url: dataUrl
              });
            }
          }
          if (newItems.length > 0) {
            dispatch({ type: 'ADD_PLAYLIST_ITEMS', payload: newItems });
          }
        }
      } catch (err) {
        console.error('Error selecting audio files:', err);
      }
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleAddAudioFolder = async () => {
    setShowAddMenu(false);
    if (window.electronAPI?.selectAudioFolder) {
      try {
        const result: any = await window.electronAPI.selectAudioFolder();
        if (result && !result.canceled && result.tracks && result.tracks.length > 0) {
          const newItems: PlaylistItem[] = result.tracks.map((t: any) => ({
            id: uuidv4(),
            name: t.name,
            filePath: t.filePath,
            url: t.url
          }));
          dispatch({ type: 'ADD_PLAYLIST_ITEMS', payload: newItems });
          return;
        }
        const paths = Array.isArray(result) ? result : result?.filePaths;
        if (paths && paths.length > 0) {
          const newItems: PlaylistItem[] = [];
          for (const fp of paths) {
            const name = fp.split(/[/\\]/).pop() || 'Audio Track';
            const dataUrl = await window.electronAPI.readAudioFile?.(fp);
            if (dataUrl) {
              newItems.push({
                id: uuidv4(),
                name,
                filePath: fp,
                url: dataUrl
              });
            }
          }
          if (newItems.length > 0) {
            dispatch({ type: 'ADD_PLAYLIST_ITEMS', payload: newItems });
          }
          return;
        }
      } catch (err) {
        console.error('Error selecting audio folder via Electron API:', err);
        folderInputRef.current?.click();
      }
    } else {
      folderInputRef.current?.click();
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newItems: PlaylistItem[] = [];
      Array.from(e.target.files).forEach(f => {
        newItems.push({
          id: uuidv4(),
          name: f.name,
          filePath: (f as any).path || undefined,
          url: URL.createObjectURL(f)
        });
      });
      dispatch({ type: 'ADD_PLAYLIST_ITEMS', payload: newItems });
    }
    e.target.value = '';
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newItems: PlaylistItem[] = [];
      const audioExts = new Set([
        'mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus', 'weba', 'webm', 'aiff', 'aif', 'wma', 'mp4'
      ]);
      Array.from(e.target.files).forEach(f => {
        const ext = f.name.split('.').pop()?.toLowerCase() || '';
        if (audioExts.has(ext)) {
          newItems.push({
            id: uuidv4(),
            name: f.name,
            filePath: (f as any).path || undefined,
            url: URL.createObjectURL(f)
          });
        }
      });
      if (newItems.length > 0) {
        dispatch({ type: 'ADD_PLAYLIST_ITEMS', payload: newItems });
      }
    }
    e.target.value = '';
  };

  const handleSavePlaylist = async () => {
    setShowSaveMenu(false);
    if (state.playlist.length === 0) return;

    if (window.electronAPI?.savePlaylist) {
      try {
        const res = await window.electronAPI.savePlaylist(
          state.playlist.map(item => ({
            name: item.name,
            filePath: item.filePath,
            url: item.url,
            duration: item.duration
          }))
        );
        if (res?.success) {
          console.log('Playlist saved successfully to', res.filePath);
        }
      } catch (err) {
        console.error('Failed to save playlist:', err);
      }
    } else {
      // Browser fallback: download as .m3u
      let m3u = '#EXTM3U\n';
      for (const track of state.playlist) {
        m3u += `#EXTINF:-1,${track.name}\n${track.filePath || track.url}\n`;
      }
      const blob = new Blob([m3u], { type: 'audio/x-mpegurl' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'songs.m3u';
      a.click();
      URL.revokeObjectURL(a.href);
    }
  };

  const handleLoadPlaylist = async () => {
    setShowSaveMenu(false);
    if (window.electronAPI?.loadPlaylist) {
      try {
        const res = await window.electronAPI.loadPlaylist();
        if (res?.success && res.tracks && res.tracks.length > 0) {
          const newItems: PlaylistItem[] = res.tracks.map(t => ({
            id: uuidv4(),
            name: t.name,
            filePath: t.filePath,
            url: t.url,
            duration: t.duration
          }));
          dispatch({ type: 'SET_PLAYLIST', payload: newItems });
        }
      } catch (err) {
        console.error('Failed to load playlist:', err);
      }
    } else {
      playlistFileInputRef.current?.click();
    }
  };

  const handlePlaylistFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        if (!text) return;
        const lines = text.split(/\r?\n/);
        const newItems: PlaylistItem[] = [];
        let curTitle: string | null = null;
        for (let rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith('#EXTM3U')) continue;
          if (line.startsWith('#EXTINF:')) {
            const comma = line.indexOf(',');
            curTitle = comma !== -1 ? line.substring(comma + 1).trim() : null;
            continue;
          }
          if (line.startsWith('#')) continue;
          newItems.push({
            id: uuidv4(),
            name: curTitle || line.split(/[/\\]/).pop() || 'Audio Track',
            filePath: (file as any).path || undefined,
            url: line
          });
          curTitle = null;
        }
        if (newItems.length > 0) {
          dispatch({ type: 'SET_PLAYLIST', payload: newItems });
        }
      };
      reader.readAsText(file);
    }
  };

  const micSources = state.sources.filter(s => s.type === 'mic');
  
  // Get all unique candidate input devices (filtering out redundant 'default' device id)
  const nonDefaultDevices = state.inputDevices.filter(d => d.id !== 'default');
  const candidateDevices = nonDefaultDevices.length > 0 ? nonDefaultDevices : state.inputDevices;

  const seenMenuNames = new Set<string>();
  const allInputDevices = candidateDevices.filter(d => {
    const clean = formatAudioDeviceName(d.name).toLowerCase();
    if (!clean || seenMenuNames.has(clean)) return false;
    seenMenuNames.add(clean);
    return true;
  });

  return (
    <PanelContainer>
      {/* Hidden File & Folder Inputs for browser/fallback audio loading */}
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileInputChange} 
        multiple 
        accept="audio/*" 
        className="hidden" 
      />
      <input 
        type="file" 
        ref={folderInputRef} 
        onChange={handleFolderInputChange} 
        multiple 
        webkitdirectory="true" 
        className="hidden" 
      />
      <input 
        type="file" 
        ref={playlistFileInputRef} 
        onChange={handlePlaylistFileInputChange} 
        accept=".m3u,.m3u8" 
        className="hidden" 
      />

      <div className="p-2.5 space-y-2.5">
        {/* Top Audio Header */}
        <div className="px-0.5 pt-0.5 pb-0.5">
          <div className="flex items-center gap-1.5">
            <AudioLines className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#00C4CC] shrink-0" strokeWidth={2} />
            <h2 className="text-[12.5px] font-semibold tracking-tight text-slate-900 dark:text-white">{t('Audio')}</h2>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
            {t('Manage devices, monitoring & playlists.')}
          </p>
        </div>

        {/* 1 & 2. Global Sound + Preset Audio Card */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1B1D21] divide-y divide-slate-100 dark:divide-[#2A2D34]">
          <div className="flex items-center justify-between px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Volume2 className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100 truncate">{t('Global Sound')}</span>
            </div>
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_GLOBAL_SOUND', payload: !state.globalSound })}
              className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 cursor-pointer shrink-0 ${
                state.globalSound ? 'bg-[#0088FF] dark:bg-[#00C4CC]' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${state.globalSound ? 'translate-x-2.5' : 'translate-x-0'}`} />
            </button>
          </div>

          <div className="flex items-center justify-between px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Headphones className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
              <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100 truncate">{t('Preset Audio')}</span>
            </div>
            <button
              type="button"
              onClick={() => dispatch({ type: 'SET_PRESET_AUDIO', payload: !state.presetAudio })}
              className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 cursor-pointer shrink-0 ${
                state.presetAudio ? 'bg-[#0088FF] dark:bg-[#00C4CC]' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${state.presetAudio ? 'translate-x-2.5' : 'translate-x-0'}`} />
            </button>
          </div>
        </div>

        {/* 3. Audio Inputs Card */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1B1D21] p-2.5 space-y-2">
          <div>
            <div className="flex items-center gap-2">
              <Mic className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
              <h3 className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">{t('Audio Inputs')}</h3>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
              {t('Add and manage microphone devices.')}
            </p>
          </div>

          {micSources.length > 0 && (
            <div className="space-y-2">
              {micSources.map(source => {
                const isExpanded = !!expandedSources[source.id];

                return (
                  <div 
                    key={source.id} 
                    className="border border-[#bde3f8] dark:border-[#2F333B] rounded-lg bg-white dark:bg-[#23262B] overflow-hidden shadow-xs"
                  >
                    <div className="flex items-center justify-between px-2.5 py-1.5">
                      <span className="truncate text-slate-800 dark:text-slate-100 font-medium text-[11px]">
                        {formatAudioDeviceName(source.name)}
                      </span>
                      <button 
                        type="button"
                        onClick={() => dispatch({ type: 'REMOVE_SOURCE', payload: { sourceId: source.id } })}
                        className="w-4 h-4 bg-[#ff4d4f] hover:bg-[#ff7875] rounded-full flex items-center justify-center text-white shrink-0 cursor-pointer transition-colors shadow-xs"
                        title={t('Remove microphone')}
                      >
                        <X className="w-2.5 h-2.5 stroke-[3]" />
                      </button>
                    </div>

                    <MicAudioMeter sourceId={source.id} />

                    <div className="flex items-center px-2.5 py-1 space-x-2 bg-white dark:bg-[#23262B]">
                      <button 
                        type="button"
                        onClick={() => dispatch({ type: 'SET_MUTE', payload: { sourceId: source.id, muted: !source.muted } })}
                        className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                        title={source.muted ? t('Unmute') : t('Mute')}
                      >
                        {source.muted ? (
                          <VolumeX className="w-3.5 h-3.5 text-red-500" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                      <input 
                        type="range" 
                        className="flex-1 h-1 bg-slate-200 dark:bg-slate-600 rounded-full appearance-none accent-[#0088FF] dark:accent-[#00C4CC] cursor-pointer" 
                        min="-60" 
                        max="12" 
                        value={source.volume} 
                        onChange={(e) => dispatch({ type: 'SET_VOLUME', payload: { sourceId: source.id, volumeDb: Number(e.target.value) } })} 
                      />
                      <button
                        type="button"
                        onClick={() => setExpandedSources(prev => ({ ...prev, [source.id]: !prev[source.id] }))}
                        className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer p-0.5"
                        title={isExpanded ? t('Collapse settings') : t('Expand settings')}
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-100 dark:border-[#2A2D34] bg-white dark:bg-[#23262B]">
                        <div className="px-2.5 py-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="font-normal">{t('Sync Offset')}</span>
                            <div className="flex items-center space-x-0.5">
                              <input 
                                type="number" 
                                min="0" 
                                max="10000" 
                                step="10" 
                                value={Math.max(0, source.syncOffset || 0)} 
                                onChange={(e) => {
                                  const val = Math.max(0, Math.min(10000, Number(e.target.value) || 0));
                                  dispatch({ type: 'SET_SOURCE_SYNC_OFFSET', payload: { sourceId: source.id, syncOffset: val } });
                                }}
                                className="w-14 text-right font-medium text-slate-700 dark:text-slate-200 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-[#0088FF] focus:outline-none text-[11px] py-0 px-0.5" 
                              />
                              <span className="font-medium text-slate-700 dark:text-slate-200 text-[11px]">ms</span>
                            </div>
                          </div>
                          <div className="flex items-center space-x-2">
                            <button
                              type="button"
                              onClick={() => dispatch({ type: 'SET_SOURCE_SYNC_OFFSET', payload: { sourceId: source.id, syncOffset: Math.max(0, (source.syncOffset || 0) - 50) } })}
                              className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                              title="-50ms"
                            >
                              <CircleMinus className="w-4 h-4" />
                            </button>
                            <input 
                              type="range" 
                              min="0" 
                              max="10000" 
                              step="10" 
                              value={Math.max(0, source.syncOffset || 0)} 
                              onChange={(e) => dispatch({ type: 'SET_SOURCE_SYNC_OFFSET', payload: { sourceId: source.id, syncOffset: Math.max(0, Number(e.target.value)) } })}
                              className="flex-1 h-1 bg-slate-200 dark:bg-slate-600 rounded-full appearance-none accent-[#0088FF] dark:accent-[#00C4CC] cursor-pointer" 
                            />
                            <button
                              type="button"
                              onClick={() => dispatch({ type: 'SET_SOURCE_SYNC_OFFSET', payload: { sourceId: source.id, syncOffset: Math.min(10000, (source.syncOffset || 0) + 50) } })}
                              className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                              title="+50ms"
                            >
                              <CirclePlus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="relative" ref={addMicMenuRef}>
            <button 
              type="button"
              onClick={handleToggleAddMicMenu}
              className="w-full py-0.5 h-6 bg-[#E3F2FD] hover:bg-[#D0E8FC] text-[#0077E6] dark:bg-[#00C4CC]/15 dark:hover:bg-[#00C4CC]/25 dark:text-[#00C4CC] rounded-md font-medium transition-colors text-[10.5px] flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" strokeWidth={2.5} />
              <span>{t('Add Mic Device')}</span>
            </button>

            {showAddMicMenu && (
              <div className="absolute left-0 right-0 top-full mt-1.5 w-full bg-[#363638] border border-[#4a4a4c] rounded-xl shadow-2xl p-1 z-50 max-h-[260px] overflow-y-auto scrollbar-thin animate-dropdown-in">
                {allInputDevices.length === 0 ? (
                  <div className="px-3 py-2 text-[12px] text-zinc-400 text-center whitespace-nowrap select-none">
                    {t('No microphones found')}
                  </div>
                ) : (
                  allInputDevices.map(d => {
                    const cleanName = formatAudioDeviceName(d.name);
                    const isAdded = micSources.some(
                      s => s.deviceId === d.id || formatAudioDeviceName(s.name).toLowerCase() === cleanName.toLowerCase()
                    );

                    if (isAdded) {
                      return (
                        <div
                          key={d.id}
                          title={t('Already added')}
                          className="w-full flex items-center px-2.5 py-1.5 rounded-lg text-left text-[13px] text-zinc-500 cursor-not-allowed select-none bg-transparent opacity-60"
                        >
                          <Check className="w-3.5 h-3.5 text-zinc-500 stroke-[2] shrink-0 mr-1.5" />
                          <span className="whitespace-nowrap truncate">{cleanName}</span>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          handleAddMic(d.id, d.name);
                          setShowAddMicMenu(false);
                        }}
                        className="w-full flex items-center px-2.5 py-1.5 rounded-lg text-left text-[13px] text-white hover:bg-[#3875f6] hover:text-white transition-colors cursor-pointer select-none"
                      >
                        <span className="whitespace-nowrap truncate">{cleanName}</span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>

        {/* 4. Audio Playback Device Card */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1B1D21] p-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <Volume2 className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
            <h3 className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">{t('Playback Device')}</h3>
          </div>

          <div className="relative" ref={playbackMenuRef}>
            <button
              type="button"
              onClick={() => setShowPlaybackMenu(prev => !prev)}
              className={`w-full h-[22px] flex items-center justify-between px-2 bg-white dark:bg-[#23262B] border rounded-md text-[10.5px] transition-colors cursor-pointer select-none ${
                showPlaybackMenu 
                  ? 'border-[#0088FF] dark:border-[#00C4CC] ring-1 ring-[#0088FF]/20 text-slate-800 dark:text-slate-100' 
                  : 'border-slate-200 dark:border-[#2F333B] hover:border-slate-300 text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className="truncate font-normal">{currentPlaybackDeviceName}</span>
              <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 ml-1.5 transition-transform duration-150 ${showPlaybackMenu ? 'rotate-180 text-[#0088FF]' : ''}`} />
            </button>

            {showPlaybackMenu && (
              <div className="absolute left-0 right-0 top-full mt-1.5 w-full bg-[#363638] border border-[#4a4a4c] rounded-xl shadow-2xl p-1 z-50 max-h-[220px] overflow-y-auto scrollbar-thin animate-dropdown-in">
                {allPlaybackOptions.map(d => {
                  const cleanName = d.id === 'default' ? t('Default playback device') : formatAudioDeviceName(d.name);
                  const isSelected = activeOutputDevice.id === d.id;

                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => handleSelectPlaybackDevice(d.id)}
                      className={`w-full flex items-center px-2.5 py-1.5 rounded-lg text-left text-[13px] transition-colors cursor-pointer select-none ${
                        isSelected 
                          ? 'bg-[#3875f6] text-white font-medium' 
                          : 'text-white hover:bg-[#3875f6] hover:text-white font-normal'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5] text-white shrink-0 mr-1.5" />}
                      <span className="whitespace-nowrap truncate">{cleanName}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 5. Audio Monitoring Card */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1B1D21] p-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Headphones className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
              <span className="font-semibold text-slate-800 dark:text-slate-100 select-none text-[11px] truncate">
                {t('Audio Monitoring')}
              </span>
            </div>
            <button 
              type="button"
              onClick={() => dispatch({ type: 'SET_AUDIO_MONITORING', payload: !state.audioMonitoring })}
              className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${
                state.audioMonitoring ? 'bg-[#0088FF] dark:bg-[#00C4CC]' : 'bg-slate-300 dark:bg-slate-600'
              }`}
            >
              <span 
                className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${state.audioMonitoring ? 'translate-x-2.5' : 'translate-x-0'}`} 
              />
            </button>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1.5 leading-snug">
            {t('Listen to microphones in real-time.')}
          </p>
        </div>

        {/* 6. Audio Playlist Card */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1B1D21] p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ListPlus className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
              <h3 className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">{t('Audio Playlist')}</h3>
            </div>
            <AudioLines className="w-3 h-3 text-[#4F46E5] dark:text-[#00C4CC]" strokeWidth={2} />
          </div>

          {/* Current Track Pill */}
          <div className="flex items-center justify-between gap-1.5 bg-slate-50 dark:bg-[#23262B] border border-slate-100 dark:border-[#2A2D34] rounded-md px-1.5 py-1">
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <div className="w-4 h-4 rounded bg-[#0088FF] dark:bg-[#00C4CC] flex items-center justify-center text-white dark:text-[#111315] shrink-0">
                <Play className="w-2.5 h-2.5 fill-current" />
              </div>
              <MarqueeText 
                text={cleanTrackName(currentTrack ? currentTrack.name : t('No audio playing'))}
                className="text-[11px] font-medium text-slate-700 dark:text-slate-200 flex-1 min-w-0"
                mode="always"
              />
            </div>
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
              {displayTime}
            </span>
          </div>

          {/* Timing Line / Progress Bar */}
          <div>
            <div 
              ref={timingBarRef}
              onPointerDown={handlePointerDownTiming}
              onPointerMove={handlePointerMoveTiming}
              onPointerUp={handlePointerUpTiming}
              onPointerCancel={handlePointerUpTiming}
              className={`w-full py-1.5 touch-none select-none group ${hasTrack ? 'cursor-pointer' : 'cursor-default pointer-events-none'}`}
              title={hasTrack && trackDuration > 0 ? "Slide or tap to change time" : undefined}
            >
              <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full relative pointer-events-none">
                <div 
                  className="h-full bg-[#0088FF] dark:bg-[#00C4CC] rounded-full relative"
                  style={{ width: `${progressPercent}%` }}
                >
                  <span className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#0088FF] dark:bg-[#00C4CC] shadow-xs" />
                </div>
              </div>
            </div>
            <div className="flex justify-between text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{formatTrackTime(trackCurrentTime)}</span>
              <span>{displayTime}</span>
            </div>
          </div>

          {/* Playlist Volume Slider */}
          <div className="flex items-center space-x-2 pt-0.5">
            <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input 
              type="range" 
              className="flex-1 h-1 bg-slate-200 dark:bg-slate-600 rounded-full appearance-none accent-[#0088FF] dark:accent-[#00C4CC] cursor-pointer" 
              min="0"
              max="100"
              value={state.playlistVolume} 
              onChange={(e) => dispatch({ type: 'SET_PLAYLIST_VOLUME', payload: Number(e.target.value) })} 
            />
          </div>

          {/* Playback Controls */}
          <div className="flex items-center justify-center pt-1 gap-2">
            <button 
              onClick={() => dispatch({ type: 'PREV_TRACK' })}
              disabled={state.playlist.length === 0}
              className="w-5 h-5 border border-slate-200 dark:border-[#2F333B] rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830] disabled:opacity-40 transition-colors cursor-pointer"
              title={t('Previous Track')}
            >
              <SkipBack className="w-2.5 h-2.5" />
            </button>
            
            <button 
              onClick={() => {
                if (state.playlist.length === 0) return;
                if (state.isPlaying) dispatch({ type: 'PAUSE_TRACK' });
                else dispatch({ type: 'PLAY_TRACK' });
              }}
              disabled={state.playlist.length === 0}
              className="w-6 h-6 rounded-full bg-[#0088FF] hover:bg-[#0077E6] dark:bg-[#00C4CC] dark:hover:bg-[#00AEB5] text-white dark:text-[#111315] flex items-center justify-center shadow-sm disabled:opacity-40 transition-all active:scale-95 cursor-pointer shrink-0"
              title={state.isPlaying ? t('Pause') : t('Play')}
            >
              {state.isPlaying ? <Pause className="w-2.5 h-2.5 fill-current" /> : <Play className="w-2.5 h-2.5 fill-current ml-0.5" />}
            </button>

            <button 
              onClick={() => dispatch({ type: 'NEXT_TRACK' })}
              disabled={state.playlist.length === 0}
              className="w-5 h-5 border border-slate-200 dark:border-[#2F333B] rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830] disabled:opacity-40 transition-colors cursor-pointer"
              title={t('Next Track')}
            >
              <SkipForward className="w-2.5 h-2.5" />
            </button>

            <button 
              onClick={() => dispatch({ type: 'TOGGLE_REPEAT' })}
              className={`w-5 h-5 border rounded flex items-center justify-center transition-colors cursor-pointer ${
                state.isRepeat
                  ? 'border-[#0088FF] text-[#0088FF] bg-sky-50 dark:border-[#00C4CC] dark:text-[#00C4CC] dark:bg-cyan-500/10'
                  : 'border-slate-200 dark:border-[#2F333B] text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830]'
              }`}
              title={state.isRepeat ? t('Repeat: On') : t('Repeat: Off')}
            >
              <Repeat className="w-2.5 h-2.5" />
            </button>

            <button 
              onClick={() => dispatch({ type: 'TOGGLE_SHUFFLE' })}
              className={`w-5 h-5 border rounded flex items-center justify-center transition-colors cursor-pointer ${
                state.isShuffle
                  ? 'border-[#0088FF] text-[#0088FF] bg-sky-50 dark:border-[#00C4CC] dark:text-[#00C4CC] dark:bg-cyan-500/10'
                  : 'border-slate-200 dark:border-[#2F333B] text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830]'
              }`}
              title={state.isShuffle ? t('Shuffle: On') : t('Shuffle: Off')}
            >
              <Shuffle className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        {/* 7. Playlist Files Card */}
        <div className="rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1B1D21] p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-3 h-3 text-slate-500 dark:text-slate-300 shrink-0" strokeWidth={1.8} />
              <h3 className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">{t('Playlist Files')}</h3>
            </div>

            <div className="flex items-center space-x-1 text-slate-500 dark:text-slate-400">
              {/* Add */}
              <div className="relative" ref={addMenuRef}>
                <button 
                  type="button"
                  onClick={() => {
                    setShowAddMenu(prev => !prev);
                    setShowSaveMenu(false);
                    setShowDeleteMenu(false);
                  }}
                  className={`p-1 rounded-md transition-colors cursor-pointer select-none ${
                    showAddMenu ? 'text-[#0088FF] bg-sky-50 dark:text-[#00C4CC] dark:bg-cyan-500/10' : 'hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-[#252830]'
                  }`}
                  title={t('Add Audio Files')}
                >
                  <ListPlus className="w-4 h-4" />
                </button>

                {showAddMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-white dark:bg-[#23262B] border border-slate-200/90 dark:border-[#2F333B] rounded-lg shadow-xl p-1 z-50 min-w-[130px] py-1 text-left animate-dropdown-in">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddMenu(false);
                        handleAddAudioFiles();
                      }}
                      className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#2A2D34] hover:text-[#0088FF] rounded-md transition-colors cursor-pointer select-none"
                    >
                      {t('File')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddMenu(false);
                        handleAddAudioFolder();
                      }}
                      className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#2A2D34] hover:text-[#0088FF] rounded-md transition-colors cursor-pointer select-none"
                    >
                      {t('Folder')}
                    </button>
                  </div>
                )}
              </div>

              {/* Save / Load */}
              <div className="relative" ref={saveMenuRef}>
                <button 
                  type="button"
                  onClick={() => {
                    setShowSaveMenu(prev => !prev);
                    setShowAddMenu(false);
                    setShowDeleteMenu(false);
                  }}
                  className={`p-1 rounded-md transition-colors cursor-pointer select-none ${
                    showSaveMenu ? 'text-[#0088FF] bg-sky-50 dark:text-[#00C4CC] dark:bg-cyan-500/10' : 'hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-[#252830]'
                  }`}
                  title={t('Save Playlist...')}
                >
                  <Save className="w-4 h-4" />
                </button>

                {showSaveMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-white dark:bg-[#23262B] border border-slate-200/90 dark:border-[#2F333B] rounded-lg shadow-xl p-1 z-50 min-w-[155px] py-1 text-left animate-dropdown-in">
                    <button
                      type="button"
                      onClick={handleLoadPlaylist}
                      className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#2A2D34] hover:text-[#0088FF] rounded-md transition-colors cursor-pointer select-none"
                    >
                      {t('Load Playlist...')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSavePlaylist}
                      disabled={state.playlist.length === 0}
                      className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#2A2D34] hover:text-[#0088FF] rounded-md transition-colors cursor-pointer select-none disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {t('Save Playlist...')}
                    </button>
                  </div>
                )}
              </div>

              {/* Delete */}
              <div className="relative" ref={deleteMenuRef}>
                <button 
                  type="button"
                  onClick={() => {
                    setShowDeleteMenu(prev => !prev);
                    setShowAddMenu(false);
                    setShowSaveMenu(false);
                  }}
                  className={`p-1 rounded-md transition-colors cursor-pointer select-none ${
                    showDeleteMenu ? 'text-slate-700 bg-slate-100 dark:bg-[#252830]' : 'hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-[#252830]'
                  }`}
                  title={t('Delete')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                {showDeleteMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-white dark:bg-[#23262B] border border-slate-200/90 dark:border-[#2F333B] rounded-lg shadow-xl p-1 z-50 min-w-[155px] py-1 text-left animate-dropdown-in">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteMenu(false);
                        dispatch({ type: 'CLEAR_PLAYLIST' });
                      }}
                      className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#2A2D34] hover:text-[#0088FF] rounded-md transition-colors cursor-pointer select-none"
                    >
                      {t('Remove all')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteMenu(false);
                        if (state.playlist.length > 0) {
                          const cur = state.playlist[state.currentTrackIndex];
                          if (cur) dispatch({ type: 'REMOVE_PLAYLIST_ITEM', payload: { id: cur.id } });
                        }
                      }}
                      disabled={state.playlist.length === 0}
                      className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#2A2D34] hover:text-[#0088FF] rounded-md transition-colors cursor-pointer select-none disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {t('Remove selected')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Playlist Items or Empty State */}
          {state.playlist.length === 0 ? (
            <div className="bg-[#F0F7FF] dark:bg-[#23262B] rounded-lg py-4 px-2.5 flex flex-col items-center justify-center text-center select-none">
              <div className="w-7 h-7 bg-[#DCEEFF] dark:bg-[#00C4CC]/15 rounded-full flex items-center justify-center mb-1.5">
                <Music className="w-3.5 h-3.5 text-[#0088FF] dark:text-[#00C4CC]" />
              </div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{t('This playlist is empty.')}</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 mb-2.5">{t('Add audio files to start.')}</p>
              <button
                type="button"
                onClick={handleAddAudioFiles}
                className="px-2 py-0.5 rounded border border-[#0088FF] dark:border-[#00C4CC] text-[#0088FF] dark:text-[#00C4CC] hover:bg-[#0088FF]/10 text-[10px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" strokeWidth={2.5} />
                <span>{t('Add Audio Files')}</span>
              </button>
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
              {state.playlist.map((track, idx) => (
                <PlaylistItemRow
                  key={track.id}
                  track={track}
                  index={idx}
                  isSelected={idx === state.currentTrackIndex}
                  removeLabel={t('Remove')}
                  onPlay={() => dispatch({ type: 'PLAY_TRACK', payload: { index: idx } })}
                  onRemove={(e) => {
                    e.stopPropagation();
                    dispatch({ type: 'REMOVE_PLAYLIST_ITEM', payload: { id: track.id } });
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <SceneAudioSourcesSection />

      <div className="h-6"></div>
    </PanelContainer>
  );
};

const SceneAudioSourcesSection: React.FC = () => {
  const [items, setItems] = useState(() => audioEngine.listExternalInputs());

  useEffect(() => {
    return audioEngine.onExternalInputsChange(() => {
      setItems(audioEngine.listExternalInputs());
    });
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="px-3 pt-3 border-t border-slate-200 dark:border-[#2A2D34] space-y-2">
      <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Scene Audio Sources
      </div>
      {items.map((item) => (
        <div
          key={item.sourceId}
          className="p-2 rounded-lg bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
              {item.label}
            </span>
            <button
              type="button"
              onClick={() => audioEngine.setExternalInputMute(item.sourceId, !item.muted)}
              className={`p-1 rounded cursor-pointer ${
                item.muted
                  ? 'bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400'
                  : 'text-slate-500 hover:bg-slate-200 dark:hover:bg-[#252830]'
              }`}
              title={item.muted ? 'Unmute source' : 'Mute source'}
            >
              {item.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={-60}
              max={6}
              step={1}
              value={item.volumeDb}
              onChange={(e) => audioEngine.setExternalInputVolume(item.sourceId, Number(e.target.value))}
              className="flex-1 h-1 accent-blue-600 dark:accent-[#00C4CC] cursor-pointer"
            />
            <span className="text-[10px] font-mono text-slate-500 w-9 text-right">
              {item.volumeDb <= -60 ? '-∞' : `${item.volumeDb}dB`}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
};

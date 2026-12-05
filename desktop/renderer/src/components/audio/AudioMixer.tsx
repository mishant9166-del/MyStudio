import React, { useState, useRef, useEffect } from 'react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { VolumeX, Volume2, X, SkipBack, Play, Pause, SkipForward, Repeat, Shuffle, ListPlus, Trash2, Mic, Plus, Music, ChevronDown, ChevronUp, CircleMinus, CirclePlus, AudioLines, Lock, Check, Save } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';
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
  const [level, setLevel] = useState(0);

  useEffect(() => {
    let animId: number;
    const update = () => {
      const cur = audioEngine.getInputLevel(sourceId);
      setLevel(cur);
      animId = requestAnimationFrame(update);
    };
    animId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animId);
  }, [sourceId]);

  return (
    <div className="w-full px-2.5 py-0.5">
      <div className="h-0.5 w-full bg-slate-100 rounded-full overflow-hidden">
        <div 
          className="h-full bg-[#10b981] transition-all duration-75 rounded-full"
          style={{ width: `${level}%` }}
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
}> = ({ track, index, isSelected, onPlay, onRemove }) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div 
      onClick={onPlay}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`group flex items-center justify-between p-2 rounded cursor-pointer text-xs transition-colors ${
        isSelected ? 'bg-sky-50 text-[#00B4FF] font-medium' : 'hover:bg-slate-50 text-slate-600'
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
          title="Remove"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const AudioMixer = () => {
  const { state, dispatch } = useAudio();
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
    ? 'Default playback device'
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
        // @ts-expect-error webkitdirectory is standard in HTML5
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

      {/* 1. Global Sound */}
      <PanelSection 
        title="Global Sound" 
        toggle={state.globalSound} 
        onToggle={(val) => dispatch({ type: 'SET_GLOBAL_SOUND', payload: val })} 
        
      />

      {/* 2. Preset Audio */}
      <PanelSection 
        title="Preset Audio" 
        toggle={state.presetAudio} 
        onToggle={(val) => dispatch({ type: 'SET_PRESET_AUDIO', payload: val })} 
        
      />

      {/* 3. Audio Inputs (placed immediately after Preset Audio) */}
      <PanelSection 
        title="Audio Inputs"
        
      >
        {micSources.length > 0 && (
          <div className="space-y-2 mb-2.5">
            {micSources.map(source => {
              const isExpanded = !!expandedSources[source.id];
              const isVoiceMenuOpen = openVoiceMenuSourceId === source.id;

              return (
                <div 
                  key={source.id} 
                  className="border border-[#bde3f8] rounded-md bg-white overflow-hidden shadow-xs"
                >
                  {/* Row 1: Microphone Name & Red Remove (X) Button */}
                  <div className="flex items-center justify-between px-2.5 py-1.5">
                    <span 
                      className="truncate text-slate-700 font-normal text-[12px]" 
                      
                    >
                      {formatAudioDeviceName(source.name)}
                    </span>
                    <button 
                      type="button"
                      onClick={() => dispatch({ type: 'REMOVE_SOURCE', payload: { sourceId: source.id } })}
                      className="w-4 h-4 bg-[#ff4d4f] hover:bg-[#ff7875] rounded-full flex items-center justify-center text-white shrink-0 cursor-pointer transition-colors shadow-xs"
                      title="Remove microphone"
                    >
                      <X className="w-2.5 h-2.5 stroke-[3]" />
                    </button>
                  </div>

                  {/* Row 2: Live VU Meter Line (Upcoming Audio Activity) */}
                  <MicAudioMeter sourceId={source.id} />

                  {/* Row 3: Speaker / Volume Slider / Chevron Toggle */}
                  <div className="flex items-center px-2.5 py-1 space-x-2 bg-white">
                    <button 
                      type="button"
                      onClick={() => dispatch({ type: 'SET_MUTE', payload: { sourceId: source.id, muted: !source.muted } })}
                      className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                      title={source.muted ? "Unmute" : "Mute"}
                    >
                      {source.muted ? (
                        <VolumeX className="w-3.5 h-3.5 text-red-500" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                    <input 
                      type="range" 
                      className="flex-1 h-1 bg-slate-200 rounded-full appearance-none accent-[#00B4FF] cursor-pointer" 
                      min="-60" 
                      max="12" 
                      value={source.volume} 
                      onChange={(e) => dispatch({ type: 'SET_VOLUME', payload: { sourceId: source.id, volumeDb: Number(e.target.value) } })} 
                    />
                    <button
                      type="button"
                      onClick={() => setExpandedSources(prev => ({ ...prev, [source.id]: !prev[source.id] }))}
                      className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer p-0.5"
                      title={isExpanded ? "Collapse settings" : "Expand settings"}
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Expandable Section: Sync Offset & Voice Effects (Images 1, 4, 5) */}
                  {isExpanded && (
                    <div className="border-t border-slate-100 bg-white">
                      {/* Row 4: Sync Offset (0 to 10000ms matching ManyCam) */}
                      <div className="px-2.5 py-2 space-y-1.5 border-b border-slate-100">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span className="font-normal">Sync Offset</span>
                          <div className="flex items-center space-x-0.5">
                            <input 
                              type="number" 
                              min="0" 
                              max="10000" 
                              step="10" 
                              value={Math.max(0, source.syncOffset || 0)} 
                              onChange={(e) => {
                                const val = Math.max(0, Math.min(10000, Number(e.target.value) || 0));
                                dispatch({
                                  type: 'SET_SOURCE_SYNC_OFFSET',
                                  payload: {
                                    sourceId: source.id,
                                    syncOffset: val
                                  }
                                });
                              }}
                              className="w-14 text-right font-medium text-slate-700 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-[#00B4FF] focus:outline-none text-[11px] py-0 px-0.5" 
                            />
                            <span className="font-medium text-slate-700 text-[11px]">ms</span>
                          </div>
                        </div>
                        <div className="flex items-center space-x-2">
                          <button
                            type="button"
                            onClick={() => dispatch({
                              type: 'SET_SOURCE_SYNC_OFFSET',
                              payload: {
                                sourceId: source.id,
                                syncOffset: Math.max(0, (source.syncOffset || 0) - 50)
                              }
                            })}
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
                            onChange={(e) => dispatch({
                              type: 'SET_SOURCE_SYNC_OFFSET',
                              payload: {
                                sourceId: source.id,
                                syncOffset: Math.max(0, Number(e.target.value))
                              }
                            })}
                            className="flex-1 h-1 bg-slate-200 rounded-full appearance-none accent-[#00B4FF] cursor-pointer" 
                          />
                          <button
                            type="button"
                            onClick={() => dispatch({
                              type: 'SET_SOURCE_SYNC_OFFSET',
                              payload: {
                                sourceId: source.id,
                                syncOffset: Math.min(10000, (source.syncOffset || 0) + 50)
                              }
                            })}
                            className="text-slate-400 hover:text-slate-600 shrink-0 cursor-pointer"
                            title="+50ms"
                          >
                            <CirclePlus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Row 5: Voice Effects Dropdown */}
                      {/* <div className="px-2.5 py-2 relative">
                        <div 
                          onClick={() => setOpenVoiceMenuSourceId(isVoiceMenuOpen ? null : source.id)}
                          className="flex items-center space-x-2 cursor-pointer text-slate-600 hover:text-slate-800"
                        >
                          <AudioLines className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="text-[12px] flex-1 select-none font-normal">
                            {source.voiceEffect || 'None'}
                          </span>
                        </div>

                        {isVoiceMenuOpen && (
                          <div 
                            ref={voiceMenuRef}
                            className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-md shadow-xl py-1 z-50 max-h-56 overflow-y-auto scrollbar-thin"
                          >
                            {VOICE_EFFECTS.map(effect => (
                              <button
                                key={effect.name}
                                type="button"
                                onClick={() => {
                                  dispatch({
                                    type: 'SET_SOURCE_VOICE_EFFECT',
                                    payload: { sourceId: source.id, voiceEffect: effect.name }
                                  });
                                  setOpenVoiceMenuSourceId(null);
                                }}
                                className={`w-full flex items-center justify-between px-3 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                                  (source.voiceEffect || 'None') === effect.name 
                                    ? 'bg-sky-50 text-[#00B4FF] font-medium' 
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="truncate">{effect.name}</span>
                                {effect.pro && (
                                  <Lock className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0 ml-1.5" />
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div> */}

                      {/* Row 6: Noise Suppression */}
                      {/* <div className="px-2.5 py-2 border-t border-slate-100 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span className="font-normal">Noise Suppression</span>
                          <button 
                            type="button"
                            onClick={() => dispatch({
                              type: 'SET_SOURCE_NOISE_SUPPRESSION',
                              payload: {
                                sourceId: source.id,
                                enabled: !source.noiseSuppression
                              }
                            })}
                            className={`w-7 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${source.noiseSuppression ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
                          >
                            <span 
                              className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-xs transition-transform duration-200 ease-in-out ${source.noiseSuppression ? 'translate-x-3.5' : 'translate-x-0'}`} 
                            />
                          </button>
                        </div>
                        {source.noiseSuppression && (
                          <div className="flex items-center space-x-2 pt-0.5">
                            <span className="text-[10px] text-slate-400 font-medium select-none">0 dB</span>
                            <input 
                              type="range" 
                              min="1" 
                              max="100" 
                              value={source.noiseSuppressionLevel ?? 50} 
                              onChange={(e) => dispatch({
                                type: 'SET_SOURCE_NOISE_SUPPRESSION_LEVEL',
                                payload: {
                                  sourceId: source.id,
                                  level: Number(e.target.value)
                                }
                              })}
                              className="flex-1 h-1 bg-slate-200 rounded-full appearance-none accent-[#00B4FF] cursor-pointer" 
                            />
                            <span className="text-[10px] text-slate-400 font-medium select-none">-50 dB</span>
                          </div>
                        )}
                      </div> */}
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
            className="w-full py-1.5 bg-[#00B4FF] hover:bg-[#009ce0] text-white rounded font-medium transition-colors text-xs flex items-center justify-center shadow-xs cursor-pointer"
          >
            <span>Add Audio Device (mic)</span>
          </button>

          {showAddMicMenu && (
            <div className="absolute left-0 right-0 top-full mt-1.5 w-full bg-[#363638] border border-[#4a4a4c] rounded-xl shadow-2xl p-1 z-50 max-h-[260px] overflow-y-auto scrollbar-thin">
              {allInputDevices.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-zinc-400 text-center whitespace-nowrap select-none">
                  No microphones found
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
                        title="Already added"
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
      </PanelSection>
      
      {/* 4. Audio Playback Device & Audio Monitoring (Combined in same section matching Image 1) */}
      <PanelSection 
        title="Audio Playback Device"
      >
        <div className="space-y-3.5">
          {/* Custom Playback Device Dropdown Selector */}
          <div className="relative" ref={playbackMenuRef}>
            <button
              type="button"
              onClick={() => setShowPlaybackMenu(prev => !prev)}
              className={`w-full flex items-center justify-between px-3 py-1.5 bg-white border rounded text-xs transition-colors cursor-pointer select-none ${
                showPlaybackMenu 
                  ? 'border-[#00B4FF] ring-1 ring-[#00B4FF]/30 text-slate-800' 
                  : 'border-slate-200 hover:border-slate-300 text-slate-700'
              }`}
            >
              <span className="truncate font-normal">{currentPlaybackDeviceName}</span>
              <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 ml-1.5 transition-transform duration-150 ${showPlaybackMenu ? 'rotate-180 text-[#00B4FF]' : ''}`} />
            </button>

            {/* Dark Popover Menu (matching Add Mic design) */}
            {showPlaybackMenu && (
              <div className="absolute left-0 right-0 top-full mt-1.5 w-full bg-[#363638] border border-[#4a4a4c] rounded-xl shadow-2xl p-1 z-50 max-h-[220px] overflow-y-auto scrollbar-thin">
                {allPlaybackOptions.map(d => {
                  const cleanName = d.id === 'default' ? 'Default playback device' : formatAudioDeviceName(d.name);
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
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 stroke-[2.5] text-white shrink-0 mr-1.5" />
                      )}
                      <span className="whitespace-nowrap truncate">{cleanName}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Audio Monitoring Toggle Row */}
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700 select-none text-[13px]">
                Audio Monitoring
              </span>
              <button 
                type="button"
                onClick={() => dispatch({ type: 'SET_AUDIO_MONITORING', payload: !state.audioMonitoring })}
                className={`w-8 h-4 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${state.audioMonitoring ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
              >
                <span 
                  className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${state.audioMonitoring ? 'translate-x-4' : 'translate-x-0'}`} 
                />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1 leading-normal">
              Listen to the sounds from your microphones
            </p>
          </div>
        </div>
      </PanelSection>

      {/* 5. Audio Playlist */}
      <PanelSection 
        title="Audio Playlist" 
        headerRight={
          <div className="flex items-center space-x-1 text-slate-400">
            <AudioLines className="w-3.5 h-3.5 text-slate-400" />
          </div>
        }
      >
        {/* Timing Line / Progress Bar (Slide and Seek) */}
        <div className="mb-2">
          <div 
            ref={timingBarRef}
            onPointerDown={handlePointerDownTiming}
            onPointerMove={handlePointerMoveTiming}
            onPointerUp={handlePointerUpTiming}
            onPointerCancel={handlePointerUpTiming}
            className={`w-full py-1.5 touch-none select-none group ${hasTrack ? 'cursor-pointer' : 'cursor-default pointer-events-none'}`}
            title={hasTrack && trackDuration > 0 ? "Slide or tap to change time" : undefined}
          >
            <div className="w-full h-1 bg-[#d8e7f3] rounded-full overflow-hidden relative pointer-events-none">
              <div 
                className="h-full bg-[#00B4FF] rounded-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
          <div className="flex justify-end -mt-1.5">
            <span className="text-[11px] font-normal text-slate-600 select-none">
              {displayTime}
            </span>
          </div>
        </div>

        {/* Compact Volume Slider Box (Image 2 Sizing, No Percentage) */}
        <div className="border border-slate-200 rounded-md px-2.5 py-1.5 flex items-center space-x-2 bg-white">
          <Volume2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input 
            type="range" 
            className="flex-1 h-1 bg-slate-200 rounded-full appearance-none accent-[#00B4FF] cursor-pointer" 
            min="0"
            max="100"
            value={state.playlistVolume} 
            onChange={(e) => dispatch({ type: 'SET_PLAYLIST_VOLUME', payload: Number(e.target.value) })} 
          />
        </div>

        {/* Playback Controls */}
        <div className="flex items-center justify-between mt-3 space-x-1">
          <button 
            onClick={() => dispatch({ type: 'PREV_TRACK' })}
            disabled={state.playlist.length === 0}
            className="flex-1 py-1.5 border border-slate-200 rounded flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-40 transition-colors"
            title="Previous Track"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          
          <button 
            onClick={() => {
              if (state.playlist.length === 0) return;
              if (state.isPlaying) {
                dispatch({ type: 'PAUSE_TRACK' });
              } else {
                dispatch({ type: 'PLAY_TRACK' });
              }
            }}
            disabled={state.playlist.length === 0}
            className="flex-1 py-1.5 border border-slate-200 rounded flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors"
            title={state.isPlaying ? "Pause" : "Play"}
          >
            {state.isPlaying ? <Pause className="w-4 h-4 fill-current text-[#00B4FF]" /> : <Play className="w-4 h-4 fill-current" />}
          </button>

          <button 
            onClick={() => dispatch({ type: 'NEXT_TRACK' })}
            disabled={state.playlist.length === 0}
            className="flex-1 py-1.5 border border-slate-200 rounded flex items-center justify-center text-slate-500 hover:bg-slate-50 disabled:opacity-40 transition-colors"
            title="Next Track"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button 
            onClick={() => dispatch({ type: 'TOGGLE_REPEAT' })}
            className={`flex-1 py-1.5 border rounded flex items-center justify-center transition-colors ${state.isRepeat ? 'border-[#00B4FF] text-[#00B4FF] bg-sky-50' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}
            title={state.isRepeat ? "Repeat: On" : "Repeat: Off"}
          >
            <Repeat className="w-4 h-4" />
          </button>

          <button 
            onClick={() => dispatch({ type: 'TOGGLE_SHUFFLE' })}
            className={`flex-1 py-1.5 border rounded flex items-center justify-center transition-colors ${state.isShuffle ? 'border-[#00B4FF] text-[#00B4FF] bg-sky-50' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}
            title={state.isShuffle ? "Shuffle: On" : "Shuffle: Off"}
          >
            <Shuffle className="w-4 h-4" />
          </button>
        </div>

        {/* Track Title / Status Header (Rotating Text) */}
        <div className="flex items-center justify-between mt-4 mb-2">
          <div className="flex items-center space-x-1.5 flex-1 min-w-0 mr-2 overflow-hidden">
            {state.isPlaying && (
              <span className="w-2 h-2 rounded-full bg-[#00B4FF] animate-pulse shrink-0"></span>
            )}
            <MarqueeText 
              text={cleanTrackName(currentTrack ? currentTrack.name : 'No audio playing')}
              className="text-[12px] font-semibold text-slate-600 flex-1 min-w-0"
              mode="always"
            />
          </div>
          {/* Action Buttons: Add, Save/Load, Delete */}
          <div className="flex items-center space-x-1.5 text-slate-400">
            {/* 1. Add Button (File / Folder) */}
            <div className="relative" ref={addMenuRef}>
              <button 
                type="button"
                onClick={() => {
                  setShowAddMenu(prev => !prev);
                  setShowSaveMenu(false);
                  setShowDeleteMenu(false);
                }}
                className={`p-1 rounded transition-colors cursor-pointer select-none ${
                  showAddMenu ? 'text-[#00B4FF] bg-sky-50' : 'hover:text-slate-600 hover:bg-slate-50'
                }`}
                title="Add Audio"
              >
                <ListPlus className="w-4 h-4" />
              </button>

              {/* Add Popover Menu */}
              {showAddMenu && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-slate-200/90 rounded-lg shadow-xl p-1 z-50 min-w-[130px] py-1 text-left">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMenu(false);
                      handleAddAudioFiles();
                    }}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 hover:text-[#00B4FF] rounded-md transition-colors cursor-pointer select-none font-normal"
                  >
                    File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddMenu(false);
                      handleAddAudioFolder();
                    }}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 hover:text-[#00B4FF] rounded-md transition-colors cursor-pointer select-none font-normal"
                  >
                    Folder
                  </button>
                </div>
              )}
            </div>

            {/* 2. Playlist Options: Load & Save (Matching Image 1) */}
            <div className="relative" ref={saveMenuRef}>
              <button 
                type="button"
                onClick={() => {
                  setShowSaveMenu(prev => !prev);
                  setShowAddMenu(false);
                  setShowDeleteMenu(false);
                }}
                className={`p-1 rounded transition-colors cursor-pointer select-none ${
                  showSaveMenu ? 'text-[#00B4FF] bg-sky-50' : 'hover:text-slate-600 hover:bg-slate-50'
                }`}
                title="Playlist Options"
              >
                <Save className="w-4 h-4" />
              </button>

              {/* Save / Load Popover Menu (Matching Image 1) */}
              {showSaveMenu && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-slate-200/90 rounded-lg shadow-xl p-1 z-50 min-w-[155px] py-1 text-left">
                  <button
                    type="button"
                    onClick={handleLoadPlaylist}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 hover:text-[#00B4FF] rounded-md transition-colors cursor-pointer select-none font-normal"
                  >
                    Load Playlist...
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePlaylist}
                    disabled={state.playlist.length === 0}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 hover:text-[#00B4FF] rounded-md transition-colors cursor-pointer select-none font-normal disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Save Playlist...
                  </button>
                </div>
              )}
            </div>

            {/* 3. Delete Button (Remove all / Remove selected matching Image 2) */}
            <div className="relative" ref={deleteMenuRef}>
              <button 
                type="button"
                onClick={() => {
                  setShowDeleteMenu(prev => !prev);
                  setShowAddMenu(false);
                  setShowSaveMenu(false);
                }}
                className={`p-1 rounded transition-colors cursor-pointer select-none ${
                  showDeleteMenu ? 'text-slate-700 bg-slate-100' : 'hover:text-slate-600 hover:bg-slate-50'
                }`}
                title="Delete Options"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              {/* Delete Popover Menu (Matching Image 2) */}
              {showDeleteMenu && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-slate-200/90 rounded-lg shadow-xl p-1 z-50 min-w-[155px] py-1 text-left">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteMenu(false);
                      dispatch({ type: 'CLEAR_PLAYLIST' });
                    }}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 hover:text-[#00B4FF] rounded-md transition-colors cursor-pointer select-none font-normal"
                  >
                    Remove all
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteMenu(false);
                      if (state.playlist.length > 0) {
                        const cur = state.playlist[state.currentTrackIndex];
                        if (cur) {
                          dispatch({ type: 'REMOVE_PLAYLIST_ITEM', payload: { id: cur.id } });
                        }
                      }
                    }}
                    disabled={state.playlist.length === 0}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50 hover:text-[#00B4FF] rounded-md transition-colors cursor-pointer select-none font-normal disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Remove selected
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Playlist Items or Empty State (Matching Image 1: Non-clickable) */}
        {state.playlist.length === 0 ? (
          <div className="bg-[#eef7fb] rounded-lg py-7 flex flex-col items-center justify-center select-none">
            <div className="w-12 h-12 bg-[#dbeef8] rounded-full flex items-center justify-center mb-2">
              <ListPlus className="w-6 h-6 text-[#7baec7]" />
            </div>
            <p className="text-[13px] font-medium text-slate-600">This playlist is empty.</p>
          </div>
        ) : (
          <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
            {state.playlist.map((track, idx) => (
              <PlaylistItemRow
                key={track.id}
                track={track}
                index={idx}
                isSelected={idx === state.currentTrackIndex}
                onPlay={() => dispatch({ type: 'PLAY_TRACK', payload: { index: idx } })}
                onRemove={(e) => {
                  e.stopPropagation();
                  dispatch({ type: 'REMOVE_PLAYLIST_ITEM', payload: { id: track.id } });
                }}
              />
            ))}
          </div>
        )}
      </PanelSection>
      
      <div className="h-8"></div>
    </PanelContainer>
  );
};

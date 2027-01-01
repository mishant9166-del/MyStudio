import React, { createContext, useContext, useEffect, useReducer, useRef, useState } from 'react';
import type { AudioDevice, AudioSource, AudioSourceType, PlaylistItem } from '../../../../shared/types';
import { audioEngine } from '../services/audioEngine';
import { getStartupAudioMonitoring } from '../utils/audioDefaults';

interface AudioState {
  sources: AudioSource[];
  inputDevices: AudioDevice[];
  outputDevices: AudioDevice[];
  monitorDeviceId: string | null;
  globalSound: boolean;
  presetAudio: boolean;
  noiseSuppression: boolean;
  audioMonitoring: boolean;
  noiseLevel: number;
  playlist: PlaylistItem[];
  currentTrackIndex: number;
  isPlaying: boolean;
  playlistVolume: number; // 0 to 100
  isRepeat: boolean;
  isShuffle: boolean;
}

type AudioAction = 
  | { type: 'SET_DEVICES'; payload: { inputs: AudioDevice[], outputs: AudioDevice[] } }
  | { type: 'ADD_SOURCE'; payload: { sourceId: string; deviceId: string; type: AudioSourceType; name: string } }
  | { type: 'REMOVE_SOURCE'; payload: { sourceId: string } }
  | { type: 'SET_VOLUME'; payload: { sourceId: string; volumeDb: number } }
  | { type: 'SET_MUTE'; payload: { sourceId: string; muted: boolean } }
  | { type: 'SET_SOLO'; payload: { sourceId: string; solo: boolean } }
  | { type: 'SET_SOURCE_SYNC_OFFSET'; payload: { sourceId: string; syncOffset: number } }
  | { type: 'SET_SOURCE_VOICE_EFFECT'; payload: { sourceId: string; voiceEffect: string } }
  | { type: 'SET_SOURCE_NOISE_SUPPRESSION'; payload: { sourceId: string; enabled: boolean } }
  | { type: 'SET_SOURCE_NOISE_SUPPRESSION_LEVEL'; payload: { sourceId: string; level: number } }
  | { type: 'SET_MONITOR_DEVICE'; payload: { deviceId: string } }
  | { type: 'SET_GLOBAL_SOUND'; payload: boolean }
  | { type: 'SET_PRESET_AUDIO'; payload: boolean }
  | { type: 'SET_NOISE_SUPPRESSION'; payload: boolean }
  | { type: 'SET_NOISE_LEVEL'; payload: number }
  | { type: 'SET_AUDIO_MONITORING'; payload: boolean }
  | { type: 'ADD_PLAYLIST_ITEMS'; payload: PlaylistItem[] }
  | { type: 'SET_PLAYLIST'; payload: PlaylistItem[] }
  | { type: 'REMOVE_PLAYLIST_ITEM'; payload: { id: string } }
  | { type: 'CLEAR_PLAYLIST' }
  | { type: 'SET_PLAYLIST_VOLUME'; payload: number }
  | { type: 'PLAY_TRACK'; payload?: { index: number } }
  | { type: 'PAUSE_TRACK' }
  | { type: 'RESUME_TRACK' }
  | { type: 'NEXT_TRACK' }
  | { type: 'PREV_TRACK' }
  | { type: 'TOGGLE_REPEAT' }
  | { type: 'TOGGLE_SHUFFLE' };

const initialState: AudioState = {
  sources: [],
  inputDevices: [],
  outputDevices: [],
  monitorDeviceId: 'default',
  globalSound: true,
  presetAudio: true,
  noiseSuppression: false,
  audioMonitoring: false,
  noiseLevel: -25,
  playlist: [],
  currentTrackIndex: 0,
  isPlaying: false,
  playlistVolume: 40,
  isRepeat: false,
  isShuffle: false
};

export const loadAudioInitialState = (): AudioState => {
  try {
    const saved = localStorage.getItem('audio_state');
    const parsed = saved ? JSON.parse(saved) : {};
    const globalSound = localStorage.getItem('audio_global_sound') !== 'false';
    const presetAudio = localStorage.getItem('audio_preset_audio') !== 'false';
    // Always start with mic monitoring OFF until the user explicitly turns it on
    const audioMonitoring = getStartupAudioMonitoring(localStorage.getItem('audio_monitoring'));
    const noiseSuppression = localStorage.getItem('audio_noise_suppression') === 'true';
    const noiseLevel = parseInt(localStorage.getItem('audio_noise_level') || '-25', 10);
    const playlist = JSON.parse(localStorage.getItem('audio_playlist') || '[]');
    const playlistVolume = parseInt(localStorage.getItem('audio_playlist_volume') || '40', 10);

    const rawSources = parsed.sources || [];
    const seenDeviceIds = new Set<string>();
    const seenNames = new Set<string>();
    const sources: AudioSource[] = [];

    for (const s of rawSources) {
      if (s.type !== 'mic') continue;
      const cleanName = (s.name || '').replace(/^Default\s*-\s*/i, '').replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '').trim() || 'Microphone';
      const nameKey = cleanName.toLowerCase();
      if (s.deviceId && s.deviceId !== 'default' && seenDeviceIds.has(s.deviceId)) {
        continue;
      }
      if (seenNames.has(nameKey)) {
        continue;
      }
      if (s.deviceId && s.deviceId !== 'default') seenDeviceIds.add(s.deviceId);
      seenNames.add(nameKey);
      sources.push({
        ...s,
        name: cleanName
      });
    }

    return {
      ...initialState,
      sources,
      monitorDeviceId: parsed.monitorDeviceId || 'default',
      globalSound,
      presetAudio,
      audioMonitoring,
      noiseSuppression,
      noiseLevel,
      playlist,
      playlistVolume
    };
  } catch (e) {
    console.error('Failed to parse saved audio state', e);
  }
  return initialState;
};

const audioReducer = (state: AudioState, action: AudioAction): AudioState => {
  switch (action.type) {
    case 'SET_DEVICES': {
      const cleanInputs = action.payload.inputs.map(d => ({
        ...d,
        name: (d.name || '').replace(/^Default\s*-\s*/i, '').replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '').trim() || 'Microphone'
      }));
      const cleanOutputs = action.payload.outputs.map(d => ({
        ...d,
        name: (d.name || '').replace(/^Default\s*-\s*/i, '').replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '').trim() || 'Speaker'
      }));

      // Automatically remove any mic source whose physical hardware device is no longer present
      let sourcesChanged = false;
      const activeSources = state.sources.filter(source => {
        if (source.type !== 'mic') return true;
        // Check if device is still connected by deviceId or matched clean name
        const isPresent = cleanInputs.some(d => {
          if (d.id === source.deviceId) return true;
          const dClean = (d.name || '').toLowerCase();
          const sClean = (source.name || '').toLowerCase();
          return dClean && sClean && (dClean === sClean || dClean.includes(sClean) || sClean.includes(dClean));
        });

        if (!isPresent) {
          sourcesChanged = true;
          console.log(`[AudioContext] Physical device removed: removing source ${source.name} (${source.id})`);
          audioEngine.removeInput(source.id);
          window.electronAPI.removeAudioSource?.(source.id).catch(() => {});
        }
        return isPresent;
      });

      if (sourcesChanged) {
        try {
          localStorage.setItem('audio_state', JSON.stringify({
            sources: activeSources,
            monitorDeviceId: state.monitorDeviceId
          }));
        } catch {}
      }

      return { ...state, inputDevices: cleanInputs, outputDevices: cleanOutputs, sources: activeSources };
    }
    
    case 'ADD_SOURCE': {
      const cleanName = (action.payload.name || '')
        .replace(/^Default\s*-\s*/i, '')
        .replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '')
        .trim() || 'Microphone';
      const cleanKey = cleanName.toLowerCase();

      // Prevent duplicate sources with same deviceId or same physical clean name
      if (state.sources.some(s => s.deviceId === action.payload.deviceId || s.name.toLowerCase() === cleanKey)) {
        return state;
      }
      const newSource: AudioSource = {
        id: action.payload.sourceId,
        type: action.payload.type,
        name: cleanName,
        deviceId: action.payload.deviceId,
        volume: 0,
        muted: false,
        solo: false,
        syncOffset: 0,
        noiseSuppression: false,
        noiseSuppressionLevel: 50
      };
      
      try {
        audioEngine.addInput(newSource.id, newSource.deviceId, 0, false, 0, false, 50);
      } catch (err) {
        console.error('Failed to add input to audioEngine:', err);
      }
      window.electronAPI.addAudioSource?.(newSource.id, newSource.deviceId, newSource.type === 'desktop').catch(() => {});
      
      const updatedSources = [...state.sources, newSource];
      try {
        localStorage.setItem('audio_state', JSON.stringify({
          sources: updatedSources,
          monitorDeviceId: state.monitorDeviceId
        }));
      } catch {}

      return { ...state, sources: updatedSources };
    }

    case 'REMOVE_SOURCE': {
      audioEngine.removeInput(action.payload.sourceId);
      window.electronAPI.removeAudioSource?.(action.payload.sourceId).catch(() => {});
      return { ...state, sources: state.sources.filter(s => s.id !== action.payload.sourceId) };
    }

    case 'SET_VOLUME': {
      audioEngine.setInputVolume(action.payload.sourceId, action.payload.volumeDb);
      window.electronAPI.setAudioVolume?.(action.payload.sourceId, action.payload.volumeDb).catch(() => {});
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, volume: action.payload.volumeDb } : s)
      };
    }

    case 'SET_MUTE': {
      audioEngine.setInputMute(action.payload.sourceId, action.payload.muted);
      window.electronAPI.setAudioMute?.(action.payload.sourceId, action.payload.muted).catch(() => {});
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, muted: action.payload.muted } : s)
      };
    }

    case 'SET_SOLO': {
      window.electronAPI.setAudioSolo?.(action.payload.sourceId, action.payload.solo).catch(() => {});
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, solo: action.payload.solo } : s)
      };
    }

    case 'SET_SOURCE_SYNC_OFFSET': {
      audioEngine.setSyncOffset(action.payload.sourceId, action.payload.syncOffset);
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, syncOffset: action.payload.syncOffset } : s)
      };
    }

    case 'SET_SOURCE_VOICE_EFFECT': {
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, voiceEffect: action.payload.voiceEffect } : s)
      };
    }

    case 'SET_SOURCE_NOISE_SUPPRESSION': {
      audioEngine.setSourceNoiseSuppression(action.payload.sourceId, action.payload.enabled);
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, noiseSuppression: action.payload.enabled } : s)
      };
    }

    case 'SET_SOURCE_NOISE_SUPPRESSION_LEVEL': {
      audioEngine.setSourceNoiseSuppressionLevel(action.payload.sourceId, action.payload.level);
      return {
        ...state,
        sources: state.sources.map(s => s.id === action.payload.sourceId ? { ...s, noiseSuppressionLevel: action.payload.level } : s)
      };
    }

    case 'SET_MONITOR_DEVICE': {
      audioEngine.setPlaybackDevice(action.payload.deviceId);
      window.electronAPI.setAudioMonitoring?.(action.payload.deviceId).catch(() => {});
      return { ...state, monitorDeviceId: action.payload.deviceId };
    }

    case 'SET_GLOBAL_SOUND': {
      audioEngine.setGlobalSound(action.payload);
      localStorage.setItem('audio_global_sound', String(action.payload));
      return { ...state, globalSound: action.payload };
    }

    case 'SET_PRESET_AUDIO': {
      localStorage.setItem('audio_preset_audio', String(action.payload));
      return { ...state, presetAudio: action.payload };
    }

    case 'SET_NOISE_SUPPRESSION': {
      localStorage.setItem('audio_noise_suppression', String(action.payload));
      return { ...state, noiseSuppression: action.payload };
    }

    case 'SET_NOISE_LEVEL': {
      localStorage.setItem('audio_noise_level', String(action.payload));
      return { ...state, noiseLevel: action.payload };
    }

    case 'SET_AUDIO_MONITORING': {
      audioEngine.setAudioMonitoring(action.payload);
      localStorage.setItem('audio_monitoring', String(action.payload));
      return { ...state, audioMonitoring: action.payload };
    }

    case 'ADD_PLAYLIST_ITEMS': {
      const updated = [...state.playlist, ...action.payload];
      localStorage.setItem('audio_playlist', JSON.stringify(updated));
      return { ...state, playlist: updated };
    }

    case 'SET_PLAYLIST': {
      audioEngine.pauseTrack();
      localStorage.setItem('audio_playlist', JSON.stringify(action.payload));
      return { ...state, playlist: action.payload, currentTrackIndex: 0, isPlaying: false };
    }

    case 'REMOVE_PLAYLIST_ITEM': {
      const updated = state.playlist.filter(item => item.id !== action.payload.id);
      localStorage.setItem('audio_playlist', JSON.stringify(updated));
      if (updated.length === 0) {
        audioEngine.stopPlaylist();
        return { ...state, playlist: [], currentTrackIndex: 0, isPlaying: false };
      }
      let newIdx = state.currentTrackIndex;
      if (newIdx >= updated.length) newIdx = Math.max(0, updated.length - 1);
      return { ...state, playlist: updated, currentTrackIndex: newIdx };
    }

    case 'CLEAR_PLAYLIST': {
      audioEngine.stopPlaylist();
      localStorage.setItem('audio_playlist', '[]');
      return { ...state, playlist: [], currentTrackIndex: 0, isPlaying: false };
    }

    case 'SET_PLAYLIST_VOLUME': {
      audioEngine.setPlaylistVolume(action.payload);
      localStorage.setItem('audio_playlist_volume', String(action.payload));
      return { ...state, playlistVolume: action.payload };
    }

    case 'PLAY_TRACK': {
      if (state.playlist.length === 0) return state;
      const index = action.payload?.index !== undefined ? action.payload.index : state.currentTrackIndex;
      const track = state.playlist[index];
      if (track) {
        audioEngine.playTrack(track.url);
        return { ...state, currentTrackIndex: index, isPlaying: true };
      }
      return state;
    }

    case 'PAUSE_TRACK': {
      audioEngine.pauseTrack();
      return { ...state, isPlaying: false };
    }

    case 'RESUME_TRACK': {
      if (state.playlist.length === 0) return state;
      const track = state.playlist[state.currentTrackIndex];
      if (track) {
        audioEngine.resumeTrack();
        return { ...state, isPlaying: true };
      }
      return state;
    }

    case 'NEXT_TRACK': {
      if (state.playlist.length === 0) return state;
      let nextIndex: number;
      if (state.isShuffle && state.playlist.length > 1) {
        do {
          nextIndex = Math.floor(Math.random() * state.playlist.length);
        } while (nextIndex === state.currentTrackIndex);
      } else {
        nextIndex = (state.currentTrackIndex + 1) % state.playlist.length;
      }
      const track = state.playlist[nextIndex];
      if (track) {
        audioEngine.playTrack(track.url);
        return { ...state, currentTrackIndex: nextIndex, isPlaying: true };
      }
      return state;
    }

    case 'PREV_TRACK': {
      if (state.playlist.length === 0) return state;
      const prevIndex = (state.currentTrackIndex - 1 + state.playlist.length) % state.playlist.length;
      const track = state.playlist[prevIndex];
      if (track) {
        audioEngine.playTrack(track.url);
        return { ...state, currentTrackIndex: prevIndex, isPlaying: true };
      }
      return state;
    }

    case 'TOGGLE_REPEAT':
      return { ...state, isRepeat: !state.isRepeat };

    case 'TOGGLE_SHUFFLE':
      return { ...state, isShuffle: !state.isShuffle };

    default:
      return state;
  }
};

const AudioContext = createContext<{
  state: AudioState;
  dispatch: React.Dispatch<AudioAction>;
} | undefined>(undefined);

export const AudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(audioReducer, initialState, loadAudioInitialState);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Persist sources & monitorDeviceId
  useEffect(() => {
    localStorage.setItem('audio_state', JSON.stringify({
      sources: state.sources,
      monitorDeviceId: state.monitorDeviceId
    }));
  }, [state.sources, state.monitorDeviceId]);

  // Hook track ended event to dispatch NEXT_TRACK or loop
  useEffect(() => {
    audioEngine.onTrackEnded(() => {
      setTimeout(() => {
        const currentState = stateRef.current;
        if (currentState.isRepeat) {
          const track = currentState.playlist[currentState.currentTrackIndex];
          if (track) audioEngine.playTrack(track.url);
        } else {
          dispatch({ type: 'NEXT_TRACK' });
        }
      }, 30);
    });
  }, []);

  // Initial setup: Fetch hardware devices and initialize audio engine
  useEffect(() => {
    // 1. Initialize global sound & monitoring settings in engine
    audioEngine.setGlobalSound(state.globalSound);
    audioEngine.setPlaylistVolume(state.playlistVolume);
    audioEngine.setAudioMonitoring(state.audioMonitoring);

    // 2. Listen for audio engine track disconnects (unplugged or Bluetooth disconnected)
    audioEngine.onDeviceDisconnected((sourceId: string) => {
      const removed = stateRef.current.sources.find(s => s.id === sourceId);
      const label = removed?.name || 'Audio device';
      const message = `${label} was disconnected. Check the cable or reconnect it in Audio settings.`;
      console.warn(`[AudioContext] ${message}`);
      setDeviceNotice(message);
      window.dispatchEvent(new CustomEvent('mystudio-device-error', { detail: { sourceId, message } }));
      dispatch({ type: 'REMOVE_SOURCE', payload: { sourceId } });
    });

    const refreshDevices = () => {
      Promise.all([
        window.electronAPI.getAudioInputDevices(),
        window.electronAPI.getAudioOutputDevices()
      ]).then(([inputs, outputs]) => {
        dispatch({ type: 'SET_DEVICES', payload: { inputs, outputs } });
        
        // Auto-select first output device if none is selected
        const defaultOutput = stateRef.current.monitorDeviceId || outputs[0]?.id;
        if (defaultOutput) {
          audioEngine.setPlaybackDevice(defaultOutput);
        }
      }).catch(console.error);
    };

    refreshDevices();

    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    }
    window.addEventListener('focus', refreshDevices);

    // Resurrect saved sources in audio engine
    state.sources.forEach(source => {
      audioEngine.addInput(
        source.id,
        source.deviceId,
        source.volume,
        source.muted,
        source.syncOffset || 0,
        source.noiseSuppression || false,
        source.noiseSuppressionLevel ?? 50
      );
      window.electronAPI.addAudioSource?.(source.id, source.deviceId, source.type === 'desktop');
      window.electronAPI.setAudioVolume?.(source.id, source.volume);
      window.electronAPI.setAudioMute?.(source.id, source.muted);
    });

    return () => {
      window.removeEventListener('focus', refreshDevices);
      if (navigator.mediaDevices && navigator.mediaDevices.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
      }
    };
  }, []);

  return (
    <AudioContext.Provider value={{ state, dispatch }}>
      {children}
      {deviceNotice && (
        <div
          role="alert"
          data-testid="audio-device-disconnect-alert"
          className="fixed bottom-14 right-4 z-[9999] max-w-sm rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/90 text-amber-900 dark:text-amber-100 shadow-lg px-3 py-2 text-xs flex items-start gap-2"
        >
          <span className="flex-1 leading-snug break-words">{deviceNotice}</span>
          <button
            type="button"
            onClick={() => setDeviceNotice(null)}
            className="shrink-0 font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </AudioContext.Provider>
  );
};

export const useAudio = () => {
  const context = useContext(AudioContext);
  if (!context) throw new Error('useAudio must be used within an AudioProvider');
  return context;
};

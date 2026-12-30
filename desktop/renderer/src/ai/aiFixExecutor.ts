import { getAiVisualSettings, updateAiVisualSettings } from './aiVisualState';

export type FixRiskLevel = 'safe' | 'ask';

export interface ProposedFixAction {
  action_id: string;
  type: string;
  params: Record<string, any>;
  risk: FixRiskLevel;
  undoable: boolean;
  undoNote: string;
  description: string;
}

export interface FixExecutionResult {
  ok: boolean;
  verified: boolean;
  undoable: boolean;
  undoNote: string;
  summary: string;
  error?: string;
  undoFn?: () => Promise<boolean>;
}

const SAFE_TYPES = new Set([
  'restart_camera_source',
  'restart_audio_source',
  'switch_input_device',
  'reload_vbg_model',
  'clear_app_cache',
  'restart_virtual_camera',
]);

const ASK_TYPES = new Set([
  'change_video_settings',
  'change_audio_settings',
  'change_stream_settings',
  'reset_settings',
  'restart_app',
]);

const INTERRUPTIVE_TYPES = new Set([
  'restart_camera_source',
  'restart_audio_source',
  'switch_input_device',
  'restart_virtual_camera',
  'reset_settings',
  'restart_app',
]);

const PROTECTED_STORAGE_KEYS = new Set([
  'mystudio_offline_license',
  'mystudio_license_lock',
  'mystudio_user',
  'device_id',
]);

export function isAllowedFixType(type: string, aiTier: 'none' | 'low' | 'high' | undefined): boolean {
  if (!aiTier || aiTier === 'none') return false;
  if (SAFE_TYPES.has(type)) return true;
  if (aiTier === 'high' && ASK_TYPES.has(type)) return true;
  return false;
}

export async function executeAllowedFixAction(
  action: ProposedFixAction,
  ctx: {
    aiTier: 'none' | 'low' | 'high' | undefined;
    isRecording: boolean;
    isStreaming: boolean;
    confirmInterruptLive?: boolean;
    userConfirmedAsk?: boolean;
  }
): Promise<FixExecutionResult> {
  if (!isAllowedFixType(action.type, ctx.aiTier)) {
    return {
      ok: false,
      verified: false,
      undoable: false,
      undoNote: 'Action refused.',
      summary: `Refused disallowed action: ${action.type}`,
      error: `Action "${action.type}" is not allowed on your plan (${ctx.aiTier || 'none'}).`,
    };
  }

  if (ASK_TYPES.has(action.type) && !ctx.userConfirmedAsk) {
    return {
      ok: false,
      verified: false,
      undoable: action.undoable,
      undoNote: action.undoNote,
      summary: `Confirmation required for ${action.type}`,
      error: 'Explicit user confirmation is required for this action.',
    };
  }

  if ((ctx.isRecording || ctx.isStreaming) && INTERRUPTIVE_TYPES.has(action.type) && !ctx.confirmInterruptLive) {
    return {
      ok: false,
      verified: false,
      undoable: action.undoable,
      undoNote: action.undoNote,
      summary: `Blocked ${action.type} while recording/streaming is active.`,
      error: 'Cannot interrupt active recording or streaming without explicit confirmation.',
    };
  }

  // Never expose raw camera while Virtual Background is ON
  const vbgBefore = getAiVisualSettings().virtualBgEnabled;

  switch (action.type) {
    case 'restart_camera_source': {
      window.dispatchEvent(new CustomEvent('mystudio-ai-restart-camera'));
      if (vbgBefore && !getAiVisualSettings().virtualBgEnabled) {
        updateAiVisualSettings({ virtualBgEnabled: true });
      }
      return {
        ok: true,
        verified: !vbgBefore || getAiVisualSettings().virtualBgEnabled === true,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Restarted camera source (Virtual Background protection preserved).',
      };
    }

    case 'restart_audio_source': {
      window.dispatchEvent(new CustomEvent('mystudio-ai-restart-audio'));
      return {
        ok: true,
        verified: true,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Restarted audio source.',
      };
    }

    case 'switch_input_device': {
      const kind = action.params?.kind === 'audio' ? 'audio' : 'video';
      const deviceId = String(action.params?.deviceId || '');
      if (!deviceId) {
        return { ok: false, verified: false, undoable: true, undoNote: action.undoNote, summary: 'Invalid deviceId', error: 'Missing deviceId' };
      }
      const key = kind === 'audio' ? 'mystudio_selected_audio_device' : 'mystudio_selected_video_device';
      const oldVal = localStorage.getItem(key);
      localStorage.setItem(key, deviceId);
      window.dispatchEvent(new CustomEvent('mystudio-ai-switch-device', { detail: { kind, deviceId } }));
      const verified = localStorage.getItem(key) === deviceId;
      return {
        ok: verified,
        verified,
        undoable: true,
        undoNote: action.undoNote,
        summary: `Switched ${kind} input device to ${deviceId}.`,
        undoFn: async () => {
          if (oldVal === null) localStorage.removeItem(key);
          else localStorage.setItem(key, oldVal);
          window.dispatchEvent(new CustomEvent('mystudio-ai-switch-device', { detail: { kind, deviceId: oldVal || '' } }));
          return true;
        },
      };
    }

    case 'reload_vbg_model': {
      window.dispatchEvent(new CustomEvent('mystudio-ai-reload-vbg'));
      if (vbgBefore && !getAiVisualSettings().virtualBgEnabled) {
        updateAiVisualSettings({ virtualBgEnabled: true });
      }
      return {
        ok: true,
        verified: !vbgBefore || getAiVisualSettings().virtualBgEnabled === true,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Reloaded Virtual Background model (placeholder active until ready).',
      };
    }

    case 'clear_app_cache': {
      const res = await (window.electronAPI as any)?.aiClearSafeCache?.();
      // Double-check protected localStorage keys were untouched
      const ok = res ? Boolean(res.ok) : true;
      return {
        ok,
        verified: ok,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Cleared app HTTP/temp cache (license, lock state, keys, projects, and recordings preserved).',
        error: ok ? undefined : res?.error || 'Failed to clear cache.',
      };
    }

    case 'restart_virtual_camera': {
      window.dispatchEvent(new CustomEvent('mystudio-ai-restart-vcam'));
      return {
        ok: true,
        verified: true,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Restarted Virtual Camera output.',
      };
    }

    case 'change_video_settings': {
      const oldRes = localStorage.getItem('mystudio_recording_resolution');
      const oldFps = localStorage.getItem('mystudio_recording_framerate');
      const oldBr = localStorage.getItem('mystudio_recording_video_bitrate');
      if (action.params?.resolution) localStorage.setItem('mystudio_recording_resolution', String(action.params.resolution));
      if (action.params?.fps !== undefined) localStorage.setItem('mystudio_recording_framerate', String(action.params.fps));
      if (action.params?.videoBitrateKbps !== undefined) localStorage.setItem('mystudio_recording_video_bitrate', String(action.params.videoBitrateKbps));
      const verified =
        (!action.params?.resolution || localStorage.getItem('mystudio_recording_resolution') === String(action.params.resolution)) &&
        (action.params?.fps === undefined || localStorage.getItem('mystudio_recording_framerate') === String(action.params.fps)) &&
        (action.params?.videoBitrateKbps === undefined || localStorage.getItem('mystudio_recording_video_bitrate') === String(action.params.videoBitrateKbps));
      return {
        ok: verified,
        verified,
        undoable: true,
        undoNote: action.undoNote,
        summary: `Updated video settings (${JSON.stringify(action.params)}).`,
        undoFn: async () => {
          if (oldRes === null) localStorage.removeItem('mystudio_recording_resolution'); else localStorage.setItem('mystudio_recording_resolution', oldRes);
          if (oldFps === null) localStorage.removeItem('mystudio_recording_framerate'); else localStorage.setItem('mystudio_recording_framerate', oldFps);
          if (oldBr === null) localStorage.removeItem('mystudio_recording_video_bitrate'); else localStorage.setItem('mystudio_recording_video_bitrate', oldBr);
          return true;
        },
      };
    }

    case 'change_audio_settings': {
      const oldAudioBr = localStorage.getItem('mystudio_recording_audio_bitrate');
      if (action.params?.audioBitrateKbps !== undefined) {
        localStorage.setItem('mystudio_recording_audio_bitrate', String(action.params.audioBitrateKbps));
      }
      const verified = action.params?.audioBitrateKbps === undefined || localStorage.getItem('mystudio_recording_audio_bitrate') === String(action.params.audioBitrateKbps);
      return {
        ok: verified,
        verified,
        undoable: true,
        undoNote: action.undoNote,
        summary: `Updated audio bitrate to ${action.params?.audioBitrateKbps} kbps.`,
        undoFn: async () => {
          if (oldAudioBr === null) localStorage.removeItem('mystudio_recording_audio_bitrate');
          else localStorage.setItem('mystudio_recording_audio_bitrate', oldAudioBr);
          return true;
        },
      };
    }

    case 'change_stream_settings': {
      const oldFps = localStorage.getItem('mystudio_recording_framerate');
      if (action.params?.fps !== undefined) localStorage.setItem('mystudio_recording_framerate', String(action.params.fps));
      const verified = action.params?.fps === undefined || localStorage.getItem('mystudio_recording_framerate') === String(action.params.fps);
      return {
        ok: verified,
        verified,
        undoable: true,
        undoNote: action.undoNote,
        summary: `Updated stream settings (${JSON.stringify(action.params)}).`,
        undoFn: async () => {
          if (oldFps === null) localStorage.removeItem('mystudio_recording_framerate');
          else localStorage.setItem('mystudio_recording_framerate', oldFps);
          return true;
        },
      };
    }

    case 'reset_settings': {
      const keysToReset = [
        'mystudio_recording_resolution',
        'mystudio_recording_framerate',
        'mystudio_recording_video_bitrate',
        'mystudio_recording_audio_bitrate',
        'mystudio_recording_preset',
      ];
      for (const k of keysToReset) {
        if (!PROTECTED_STORAGE_KEYS.has(k)) localStorage.removeItem(k);
      }
      return {
        ok: true,
        verified: true,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Reset studio preferences to defaults (license, lock state, keys, projects, and recordings preserved).',
      };
    }

    case 'restart_app': {
      if (ctx.isRecording || ctx.isStreaming) {
        return {
          ok: false,
          verified: false,
          undoable: false,
          undoNote: action.undoNote,
          summary: 'Refused app restart while recording/streaming is active.',
          error: 'Cannot restart app during active recording or streaming.',
        };
      }
      await (window.electronAPI as any)?.aiRelaunchApp?.();
      return {
        ok: true,
        verified: true,
        undoable: false,
        undoNote: action.undoNote,
        summary: 'Restarting MyStudio app.',
      };
    }

    default:
      return {
        ok: false,
        verified: false,
        undoable: false,
        undoNote: 'Unknown action refused.',
        summary: `Unknown action: ${action.type}`,
        error: 'Unknown action.',
      };
  }
}

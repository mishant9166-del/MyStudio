import { useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useRecording } from '../context/RecordingContext';
import { useScenes } from '../context/SceneContext';
import {
  SESSION_MANIFEST_VERSION,
  type LiveSessionManifest,
  type SessionMarker,
  type SessionSceneSwitch,
} from '../../../../shared/editor/browser';

const DEFAULT_MARKER_HOTKEY = 'CommandOrControl+Shift+M';

function nowUs(): number {
  return Math.round(performance.now() * 1000);
}

function formatMarkerTime(timeUs: number): string {
  const totalSec = Math.floor(Math.max(0, timeUs) / 1_000_000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function emitWarning(level: 'warn' | 'error', message: string): void {
  window.dispatchEvent(new CustomEvent('recording-warning', { detail: { level, message } }));
}

/**
 * Isolated Batch 7 session bridge (mirrors SceneAudioBridge pattern).
 * Tracks monotonic scene switches, global Ctrl+Shift+M markers, and disk-space/ISO warnings
 * during live recording without touching the main recording stream.
 */
export const SessionBridge: React.FC = () => {
  const { isRecording } = useRecording();
  const { activeScene } = useScenes();

  const activeSessionRef = useRef<{
    sessionId: string;
    startedAtIso: string;
    startAnchorUs: number;
    sceneSwitches: SessionSceneSwitch[];
    markers: SessionMarker[];
  } | null>(null);
  const lastSceneIdRef = useRef<string | null>(null);

  // Listen to ISO disk-space / write warnings from Electron main.
  useEffect(() => {
    const unsub = window.electronAPI?.onSessionIsoWarning?.((payload) => {
      if (payload?.message) emitWarning('warn', payload.message);
    });
    return () => {
      unsub?.();
    };
  }, []);

  // Manage session lifecycle & global marker hotkey during live recording.
  useEffect(() => {
    if (!isRecording) return;

    const sessionId = uuidv4();
    const startAnchorUs = nowUs();
    const startedAtIso = new Date().toISOString();
    // Ignore any saved isoEnabled flags until per-source ISO capture actually records files.
    const initialIsoIds: string[] = [];

    activeSessionRef.current = {
      sessionId,
      startedAtIso,
      startAnchorUs,
      sceneSwitches: activeScene
        ? [
            {
              id: uuidv4(),
              timeUs: 0,
              sceneId: activeScene.id,
              sceneName: activeScene.name,
              isoSourceIds: initialIsoIds,
            },
          ]
        : [],
      markers: [],
    };
    lastSceneIdRef.current = activeScene?.id ?? null;

    const hotkey = localStorage.getItem('mystudio_marker_hotkey') || DEFAULT_MARKER_HOTKEY;
    window.electronAPI
      ?.sessionRegisterMarkerHotkey?.(hotkey)
      .then((res) => {
        if (res && !res.ok && res.error) {
          emitWarning('warn', res.error);
        }
      })
      .catch((err) => {
        emitWarning('warn', `Could not register marker hotkey: ${err instanceof Error ? err.message : String(err)}`);
      });

    const unsubHotkey = window.electronAPI?.onSessionMarkerHotkeyPressed?.(() => {
      const sess = activeSessionRef.current;
      if (!sess) return;
      const timeUs = Math.max(0, nowUs() - sess.startAnchorUs);
      const label = `Marker ${sess.markers.length + 1}`;
      sess.markers.push({ id: uuidv4(), timeUs, label });
      emitWarning('warn', `${label} saved at ${formatMarkerTime(timeUs)}`);
    });

    const onRecordingSaved = (e: Event) => {
      const sess = activeSessionRef.current;
      if (!sess) return;
      const detail = (e as CustomEvent)?.detail;
      const mainPath: string = detail?.filePath || detail?.path || '';
      const durationUs = Math.max(1_000, nowUs() - sess.startAnchorUs);

      const resStr = localStorage.getItem('mystudio_recording_resolution') || '1920x1080';
      const [wStr, hStr] = resStr.split('x');
      const width = Number.parseInt(wStr, 10) || 1920;
      const height = Number.parseInt(hStr, 10) || 1080;
      const fpsNum = Number.parseInt(localStorage.getItem('mystudio_recording_framerate') || '30', 10) || 30;

      const manifest: LiveSessionManifest = {
        version: SESSION_MANIFEST_VERSION,
        sessionId: sess.sessionId,
        name: `Live Session ${new Date().toLocaleTimeString()}`,
        startedAt: sess.startedAtIso,
        durationUs,
        mainRecording: {
          filePath: mainPath,
          name: mainPath ? mainPath.split(/[\\/]/).pop() || 'Main Recording' : 'Main Recording',
          durationUs,
          width,
          height,
          fps: { num: fpsNum, den: 1 },
          hasAudio: true,
        },
        isoSources: [],
        sceneSwitches: sess.sceneSwitches,
        markers: sess.markers,
      };

      if (mainPath) {
        const manifestPath = `${mainPath}.session.json`;
        window.electronAPI?.sessionSaveManifest?.(manifestPath, manifest).catch(() => {});
        window.dispatchEvent(
          new CustomEvent('session-ready-for-editor', {
            detail: { manifest, manifestPath },
          })
        );
      }

      activeSessionRef.current = null;
      lastSceneIdRef.current = null;
    };

    window.addEventListener('recording-stopped-successfully', onRecordingSaved);

    return () => {
      window.removeEventListener('recording-stopped-successfully', onRecordingSaved);
      unsubHotkey?.();
      window.electronAPI?.sessionUnregisterMarkerHotkey?.().catch(() => {});
    };
  }, [isRecording]);

  // Record scene switches as exact integer microseconds while recording.
  useEffect(() => {
    if (!isRecording || !activeScene) return;
    const sess = activeSessionRef.current;
    if (!sess) return;
    if (lastSceneIdRef.current === activeScene.id) return;

    lastSceneIdRef.current = activeScene.id;
    const timeUs = Math.max(0, nowUs() - sess.startAnchorUs);
    sess.sceneSwitches.push({
      id: uuidv4(),
      timeUs,
      sceneId: activeScene.id,
      sceneName: activeScene.name,
      // Ignore any saved isoEnabled flags until per-source ISO capture actually records files.
      isoSourceIds: [],
    });
  }, [isRecording, activeScene]);

  return null;
};

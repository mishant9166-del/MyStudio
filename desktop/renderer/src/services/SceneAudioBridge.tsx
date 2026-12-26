import { useEffect, useRef } from 'react';
import { useScenes } from '../context/SceneContext';
import { audioEngine } from './audioEngine';

/**
 * Automatically attaches and detaches hidden YouTube & Web source audio
 * into audioEngine as the active scene changes. Uses enableLocalEcho: false
 * in Electron main + local monitoring inside audioEngine so the user hears
 * the source live while recording it exactly once.
 */
export const SceneAudioBridge: React.FC = () => {
  const { activeScene } = useScenes();
  const capturedIdsRef = useRef<Set<string>>(new Set());
  const inFlightIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const currentSources = activeScene?.sources ?? [];
    const desired = currentSources.filter((s) => s.type === 'youtube' || s.type === 'web');
    const desiredIds = new Set(desired.map((s) => s.id));

    // Detach sources that left the active scene
    for (const existingId of Array.from(capturedIdsRef.current)) {
      if (!desiredIds.has(existingId)) {
        audioEngine.removeExternalInput(existingId);
        capturedIdsRef.current.delete(existingId);
      }
    }

    // Attach newly visible YouTube / Web sources
    for (const src of desired) {
      if (capturedIdsRef.current.has(src.id) || inFlightIdsRef.current.has(src.id)) continue;
      if (!window.electronAPI?.prepareSourceAudioCapture || !navigator.mediaDevices?.getDisplayMedia) {
        continue;
      }

      inFlightIdsRef.current.add(src.id);
      (async () => {
        try {
          await window.electronAPI.prepareSourceAudioCapture?.({ kind: 'frame', sourceId: src.id });
          const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
          // Stop the video track immediately — PreviewArea already renders offscreen frames
          stream.getVideoTracks().forEach((t) => t.stop());

          const attached = audioEngine.addExternalStreamInput(src.id, stream, 0, false, {
            monitor: true,
            label: src.name || src.type.toUpperCase(),
          });
          if (attached) {
            capturedIdsRef.current.add(src.id);
          } else {
            stream.getTracks().forEach((t) => t.stop());
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          window.electronAPI?.writeLog?.('WARN', 'scene-audio', `Could not capture audio for "${src.name}": ${msg}`);
        } finally {
          inFlightIdsRef.current.delete(src.id);
        }
      })();
    }
  }, [activeScene]);

  useEffect(() => {
    return () => {
      for (const id of Array.from(capturedIdsRef.current)) {
        audioEngine.removeExternalInput(id);
      }
      capturedIdsRef.current.clear();
    };
  }, []);

  return null;
};

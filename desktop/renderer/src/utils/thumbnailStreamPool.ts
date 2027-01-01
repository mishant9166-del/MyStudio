/**
 * Unified shared camera stream pool used by BOTH PreviewArea and ScenePanel thumbnails.
 * Keeps one MediaStream open per camera deviceId as long as ANY preset uses it,
 * prevents stopping/restarting cameras on preset switch, and keeps thumbnail video elements muted.
 */

interface PoolEntry {
  video: HTMLVideoElement | null;
  stream: MediaStream | null;
  refCount: number;
  promise: Promise<HTMLVideoElement | null> | null;
}

const cameraPool = new Map<string, PoolEntry>();

export function getThumbnailIntervalMs(isRecording: boolean, lastRenderMs: number): number {
  if (isRecording || lastRenderMs > 12) {
    return 250; // ~4 fps when recording or CPU is busy
  }
  return 100; // ~10 fps normal target
}

export function getSharedCameraVideo(deviceId: string | undefined): HTMLVideoElement | null {
  const key = deviceId || '__default__';
  const exact = cameraPool.get(key)?.video;
  if (exact && exact.readyState >= 2) return exact;
  // Fallback to any active camera stream if exact key isn't ready
  for (const entry of cameraPool.values()) {
    if (entry.video && entry.video.readyState >= 2) return entry.video;
  }
  return null;
}

export function acquireCameraThumbnailVideo(
  deviceId: string | undefined,
  onReady: (video: HTMLVideoElement | null) => void
): () => void {
  const key = deviceId || '__default__';
  let entry = cameraPool.get(key);

  if (!entry) {
    entry = { video: null, stream: null, refCount: 0, promise: null };
    cameraPool.set(key, entry);
  }
  entry.refCount += 1;

  if (entry.video && entry.video.srcObject) {
    if (entry.video.paused) {
      entry.video.play().catch(() => {});
    }
    onReady(entry.video);
  } else if (!entry.promise && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    const startWith = (constraints: MediaStreamConstraints) =>
      navigator.mediaDevices.getUserMedia(constraints);

    entry.promise = (deviceId
      ? startWith({ audio: false, video: { deviceId: { exact: deviceId } } }).catch(() =>
          startWith({ audio: false, video: true })
        )
      : startWith({ audio: false, video: true })
    )
      .then(async (stream) => {
        const current = cameraPool.get(key);
        if (!current || current.refCount <= 0) {
          stream.getTracks().forEach((t) => t.stop());
          if (current) current.promise = null;
          return null;
        }
        // Ensure webcam auto-exposure is restored if a driver or previous tool left it stuck in manual mode
        const vt = stream.getVideoTracks()[0];
        if (vt && typeof vt.getSettings === 'function' && typeof vt.applyConstraints === 'function') {
          try {
            const s = vt.getSettings() as any;
            if (s?.exposureMode === 'manual') {
              await vt.applyConstraints({ advanced: [{ exposureMode: 'continuous' } as any] });
            }
          } catch {
            // Best-effort only; some cameras do not expose manual/continuous switching
          }
        }
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        await video.play().catch(() => {});
        current.stream = stream;
        current.video = video;
        return video;
      })
      .catch(() => {
        const current = cameraPool.get(key);
        if (current) current.promise = null;
        return null;
      });
  }

  let cancelled = false;
  entry.promise?.then((v) => {
    if (!cancelled) onReady(v);
  });

  return () => {
    cancelled = true;
    const current = cameraPool.get(key);
    if (!current) return;
    current.refCount -= 1;
    if (current.refCount <= 0) {
      if (current.stream) {
        current.stream.getTracks().forEach((t) => t.stop());
      }
      if (current.video) {
        current.video.srcObject = null;
      }
      cameraPool.delete(key);
    }
  };
}

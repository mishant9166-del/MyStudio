import type { CameraDevice } from '../../../../shared/types';

export interface SourceStatusInfo {
  status: 'loading' | 'permission_denied' | 'unavailable' | 'missing';
  message: string;
  fileName?: string;
  actionType?: 'open_screen_privacy' | 'open_camera_privacy' | 'locate' | 'retry';
}

/**
 * Resolve a camera deviceId, falling back to matching by deviceName or layer name
 * when a camera's OS deviceId changes across restarts or USB re-plugging.
 */
export function resolveCameraDevice(
  savedDeviceId: string | undefined,
  savedName: string | undefined,
  availableCameras: CameraDevice[]
): { deviceId: string | undefined; deviceName: string | undefined; matchedByName: boolean } {
  if (!availableCameras || availableCameras.length === 0) {
    return { deviceId: savedDeviceId, deviceName: savedName, matchedByName: false };
  }

  if (savedDeviceId) {
    const exact = availableCameras.find((c) => c.id === savedDeviceId);
    if (exact) {
      return { deviceId: exact.id, deviceName: exact.name, matchedByName: false };
    }
  }

  const targetName = (savedName || '').trim().toLowerCase();
  if (targetName) {
    const byName = availableCameras.find((c) => c.name.trim().toLowerCase() === targetName);
    if (byName) {
      return { deviceId: byName.id, deviceName: byName.name, matchedByName: true };
    }
    const partial = availableCameras.find(
      (c) =>
        c.name.trim().toLowerCase().includes(targetName) ||
        targetName.includes(c.name.trim().toLowerCase())
    );
    if (partial) {
      return { deviceId: partial.id, deviceName: partial.name, matchedByName: true };
    }
  }

  return { deviceId: savedDeviceId, deviceName: savedName, matchedByName: false };
}

export function isPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') return true;
  return /permission|denied|not allowed|screen recording/i.test(e.message || '');
}

export function getFileBaseName(filePath: string | undefined, fallback: string): string {
  if (!filePath) return fallback;
  return filePath.split(/[/\\]/).pop() || fallback;
}

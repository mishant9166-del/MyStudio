import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GENERAL_SETTINGS_EVENT,
  loadGeneralSettings,
  saveGeneralSettings,
  type VirtualCameraDevice,
} from '../utils/generalSettings';

export interface VirtualCameraStatusInfo {
  platform: string;
  nativeDriverInstalled: boolean;
  betaModeEnabled: boolean;
  ready: boolean;
  activeCameraIds: string[];
  streamBaseUrl: string | null;
  detail: string;
}

interface VirtualCameraContextType {
  cameras: VirtualCameraDevice[];
  activeCameraIds: string[];
  isVCamActive: boolean;
  isToggling: boolean;
  vcamStatus: VirtualCameraStatusInfo | null;
  lastError: string | null;
  startVirtualCamera: (cameraId?: string) => Promise<boolean>;
  stopVirtualCamera: (cameraId?: string) => Promise<void>;
  toggleVirtualCamera: (cameraId: string) => Promise<void>;
  createVirtualCamera: () => VirtualCameraDevice;
  renameVirtualCamera: (cameraId: string, name: string) => void;
  deleteVirtualCamera: (cameraId: string) => Promise<void>;
  refreshVirtualCameraStatus: () => Promise<void>;
  clearError: () => void;
}

const VirtualCameraContext = createContext<VirtualCameraContextType | null>(null);

export const VirtualCameraProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [cameras, setCameras] = useState<VirtualCameraDevice[]>(() => loadGeneralSettings().virtualCameras);
  const [activeCameraIds, setActiveCameraIds] = useState<string[]>([]);
  const [vcamStatus, setVcamStatus] = useState<VirtualCameraStatusInfo | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const encodingInFlightRef = useRef(false);
  const togglingRef = useRef(false);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isVCamActive = activeCameraIds.length > 0;

  const refreshVirtualCameraStatus = useCallback(async () => {
    try {
      const status = await window.electronAPI?.getVirtualCameraStatus?.();
      if (status) {
        setVcamStatus(status);
        setActiveCameraIds(status.activeCameraIds || []);
      }
    } catch {}
  }, []);

  useEffect(() => {
    refreshVirtualCameraStatus();
    const onSettingsChanged = () => {
      setCameras(loadGeneralSettings().virtualCameras);
      refreshVirtualCameraStatus();
    };
    window.addEventListener(GENERAL_SETTINGS_EVENT, onSettingsChanged);
    return () => window.removeEventListener(GENERAL_SETTINGS_EVENT, onSettingsChanged);
  }, [refreshVirtualCameraStatus]);

  // Pump live canvas frames to Electron & native C++ bridge whenever virtual camera is active
  useEffect(() => {
    if (activeCameraIds.length === 0) return;

    const timer = window.setInterval(() => {
      if (encodingInFlightRef.current) return;
      const canvas = document.getElementById('main-preview-canvas') as HTMLCanvasElement | null;
      if (!canvas || canvas.width === 0 || canvas.height === 0) return;

      // Push raw RGBA frame to native C++ shared-memory bridge (1280x720 / 1920x1080)
      if (window.electronAPI?.pushVirtualCameraRawFrame) {
        try {
          const targetW = Math.min(canvas.width, 1920);
          const targetH = Math.min(canvas.height, 1080);
          if (!offscreenCanvasRef.current) {
            offscreenCanvasRef.current = document.createElement('canvas');
          }
          const off = offscreenCanvasRef.current;
          if (off.width !== targetW) off.width = targetW;
          if (off.height !== targetH) off.height = targetH;
          const octx = off.getContext('2d', { willReadFrequently: true });
          if (octx) {
            octx.drawImage(canvas, 0, 0, targetW, targetH);
            const imgData = octx.getImageData(0, 0, targetW, targetH);
            window.electronAPI.pushVirtualCameraRawFrame(
              new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength),
              targetW,
              targetH
            );
          }
        } catch {}
      }

      if (!window.electronAPI?.pushVirtualCameraFrame) return;
      encodingInFlightRef.current = true;
      canvas.toBlob(
        async (blob) => {
          try {
            if (blob) {
              const buffer = await blob.arrayBuffer();
              window.electronAPI.pushVirtualCameraFrame?.(new Uint8Array(buffer));
            }
          } catch {}
          finally {
            encodingInFlightRef.current = false;
          }
        },
        'image/jpeg',
        0.82
      );
    }, 40);

    return () => {
      window.clearInterval(timer);
      encodingInFlightRef.current = false;
    };
  }, [activeCameraIds.length]);

  const startVirtualCamera = useCallback(async (cameraId?: string): Promise<boolean> => {
    const targetId = cameraId || cameras[0]?.id || 'vcam-1';
    setLastError(null);
    try {
      const res = await window.electronAPI.startVirtualCamera(targetId);
      const success = typeof res === 'boolean' ? res : Boolean(res?.success);
      if (success) {
        setActiveCameraIds(prev => (prev.includes(targetId) ? prev : [...prev, targetId]));
        const current = loadGeneralSettings();
        if (!current.vcamEnabled) {
          saveGeneralSettings({ ...current, vcamEnabled: true });
        }
        await refreshVirtualCameraStatus();
        return true;
      }
      const reason = (typeof res === 'object' && res?.reason)
        ? res.reason
        : 'Failed to start Virtual Camera.';
      setLastError(reason);
      return false;
    } catch {
      setLastError('Failed to start Virtual Camera.');
      return false;
    }
  }, [cameras, refreshVirtualCameraStatus]);

  const stopVirtualCamera = useCallback(async (cameraId?: string) => {
    try {
      await window.electronAPI.stopVirtualCamera(cameraId);
    } catch {}
    setLastError(null);
    if (cameraId) {
      setActiveCameraIds(prev => prev.filter(id => id !== cameraId));
    } else {
      setActiveCameraIds([]);
    }
    const current = loadGeneralSettings();
    if (current.vcamEnabled) {
      saveGeneralSettings({ ...current, vcamEnabled: false });
    }
    await refreshVirtualCameraStatus();
  }, [refreshVirtualCameraStatus]);

  const toggleVirtualCamera = useCallback(async (cameraId: string) => {
    if (togglingRef.current) return;
    togglingRef.current = true;
    setIsToggling(true);
    try {
      if (activeCameraIds.includes(cameraId)) {
        await stopVirtualCamera(cameraId);
      } else {
        await startVirtualCamera(cameraId);
      }
    } finally {
      togglingRef.current = false;
      setIsToggling(false);
    }
  }, [activeCameraIds, startVirtualCamera, stopVirtualCamera]);

  // Restore saved ON state once on initial mount
  useEffect(() => {
    const saved = loadGeneralSettings();
    if (saved.vcamEnabled && saved.virtualCameras[0]?.id) {
      startVirtualCamera(saved.virtualCameras[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createVirtualCamera = useCallback((): VirtualCameraDevice => {
    const current = loadGeneralSettings();
    let idx = current.virtualCameras.length + 1;
    while (current.virtualCameras.some(c => c.name === `MyStudio Virtual Webcam ${idx}`)) {
      idx += 1;
    }
    const newCam: VirtualCameraDevice = {
      id: `vcam-${Date.now()}`,
      name: `MyStudio Virtual Webcam ${idx}`,
      builtIn: false,
    };
    const nextCameras = [...current.virtualCameras, newCam];
    saveGeneralSettings({ ...current, virtualCameras: nextCameras });
    setCameras(nextCameras);
    setLastError(null);
    return newCam;
  }, []);

  const renameVirtualCamera = useCallback((cameraId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const current = loadGeneralSettings();
    const nextCameras = current.virtualCameras.map(cam =>
      cam.id === cameraId ? { ...cam, name: trimmed } : cam
    );
    saveGeneralSettings({ ...current, virtualCameras: nextCameras });
    setCameras(nextCameras);
    window.electronAPI?.setVirtualCameraName?.(trimmed).catch(() => {});
  }, []);

  const deleteVirtualCamera = useCallback(async (cameraId: string) => {
    const current = loadGeneralSettings();
    const target = current.virtualCameras.find(c => c.id === cameraId);
    if (!target || target.builtIn) return;
    if (activeCameraIds.includes(cameraId)) {
      await stopVirtualCamera(cameraId);
    }
    const nextCameras = current.virtualCameras.filter(c => c.id !== cameraId);
    saveGeneralSettings({ ...current, virtualCameras: nextCameras });
    setCameras(nextCameras);
  }, [activeCameraIds, stopVirtualCamera]);

  const clearError = useCallback(() => setLastError(null), []);

  return (
    <VirtualCameraContext.Provider
      value={{
        cameras,
        activeCameraIds,
        isVCamActive,
        isToggling,
        vcamStatus,
        lastError,
        startVirtualCamera,
        stopVirtualCamera,
        toggleVirtualCamera,
        createVirtualCamera,
        renameVirtualCamera,
        deleteVirtualCamera,
        refreshVirtualCameraStatus,
        clearError,
      }}
    >
      {children}
    </VirtualCameraContext.Provider>
  );
};

export const useVirtualCamera = () => {
  const ctx = useContext(VirtualCameraContext);
  if (!ctx) throw new Error('useVirtualCamera must be used within VirtualCameraProvider');
  return ctx;
};

export interface VirtualCameraDevice {
  id: string;
  name: string;
  builtIn?: boolean;
}

export interface GeneralSettingsState {
  asyncFrame: boolean;
  keepSources: boolean;
  overlayMode: boolean;
  showLogo: boolean;
  betaDevice: boolean;
  vcamEnabled: boolean;
  hwAccelMode: string;
  hwBufferMode: string;
  videoDevice: string;
  virtualCameras: VirtualCameraDevice[];
}

const STORAGE_KEY = 'mystudio_general_settings';
export const GENERAL_SETTINGS_EVENT = 'mystudio-general-settings-changed';

export const DEFAULT_VIRTUAL_CAMERAS: VirtualCameraDevice[] = [
  { id: 'vcam-1', name: 'MyStudio Virtual Webcam', builtIn: true },
];

export const DEFAULT_GENERAL_SETTINGS: GeneralSettingsState = {
  asyncFrame: false,
  keepSources: false,
  overlayMode: true,
  showLogo: true,
  betaDevice: false,
  vcamEnabled: false,
  hwAccelMode: 'Auto (Use when available)',
  hwBufferMode: 'Double Buffer (recommended)',
  videoDevice: '<System Default>',
  virtualCameras: DEFAULT_VIRTUAL_CAMERAS,
};

export function loadGeneralSettings(): GeneralSettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const merged = { ...DEFAULT_GENERAL_SETTINGS, ...JSON.parse(raw) };
      if (merged.hwBufferMode === 'Double Buffer') {
        merged.hwBufferMode = 'Double Buffer (recommended)';
      }
      if (!Array.isArray(merged.virtualCameras) || merged.virtualCameras.length === 0) {
        merged.virtualCameras = DEFAULT_VIRTUAL_CAMERAS;
      }
      return merged;
    }
  } catch {}
  return { ...DEFAULT_GENERAL_SETTINGS, virtualCameras: [...DEFAULT_VIRTUAL_CAMERAS] };
}

export function saveGeneralSettings(next: GeneralSettingsState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
  window.dispatchEvent(new CustomEvent(GENERAL_SETTINGS_EVENT, { detail: next }));
  try {
    (window as any).electronAPI?.setGeneralSettings?.({
      asyncFrame: next.asyncFrame,
      keepSources: next.keepSources,
      overlayMode: next.overlayMode,
      showLogo: next.showLogo,
      betaDevice: next.betaDevice,
      hwAccelMode: next.hwAccelMode,
      hwBufferMode: next.hwBufferMode,
      videoDevice: next.videoDevice,
      virtualCameras: next.virtualCameras,
    });
  } catch {}
}

export async function hydrateGeneralSettings(): Promise<GeneralSettingsState> {
  let hasLocal = false;
  try {
    hasLocal = Boolean(localStorage.getItem(STORAGE_KEY));
  } catch {}

  if (!hasLocal) {
    try {
      const disk = await (window as any).electronAPI?.getGeneralSettings?.();
      if (disk && typeof disk === 'object') {
        const merged: GeneralSettingsState = {
          ...DEFAULT_GENERAL_SETTINGS,
          ...disk,
          virtualCameras: Array.isArray(disk.virtualCameras) && disk.virtualCameras.length > 0
            ? disk.virtualCameras
            : DEFAULT_VIRTUAL_CAMERAS,
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
        } catch {}
        window.dispatchEvent(new CustomEvent(GENERAL_SETTINGS_EVENT, { detail: merged }));
        return merged;
      }
    } catch {}
  }

  const local = loadGeneralSettings();
  try {
    (window as any).electronAPI?.setGeneralSettings?.({
      asyncFrame: local.asyncFrame,
      keepSources: local.keepSources,
      overlayMode: local.overlayMode,
      showLogo: local.showLogo,
      betaDevice: local.betaDevice,
      hwAccelMode: local.hwAccelMode,
      hwBufferMode: local.hwBufferMode,
      videoDevice: local.videoDevice,
      virtualCameras: local.virtualCameras,
    });
  } catch {}
  return local;
}

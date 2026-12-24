export interface GeneralSettingsState {
  asyncFrame: boolean;
  keepSources: boolean;
  overlayMode: boolean;
  showLogo: boolean;
  betaDevice: boolean;
  hwAccelMode: string;
  hwBufferMode: string;
  videoDevice: string;
}

const STORAGE_KEY = 'mystudio_general_settings';
export const GENERAL_SETTINGS_EVENT = 'mystudio-general-settings-changed';

export const DEFAULT_GENERAL_SETTINGS: GeneralSettingsState = {
  asyncFrame: false,
  keepSources: false,
  overlayMode: true,
  showLogo: true,
  betaDevice: false,
  hwAccelMode: 'Auto (Use when available)',
  hwBufferMode: 'Double Buffer (recommended)',
  videoDevice: '<System Default>',
};

export function loadGeneralSettings(): GeneralSettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const merged = { ...DEFAULT_GENERAL_SETTINGS, ...JSON.parse(raw) };
      if (merged.hwBufferMode === 'Double Buffer') {
        merged.hwBufferMode = 'Double Buffer (recommended)';
      }
      return merged;
    }
  } catch {}
  return { ...DEFAULT_GENERAL_SETTINGS };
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
    });
  } catch {}
}

/**
 * Startup audio defaults: mic monitoring always starts OFF on launch
 * until the user explicitly turns it on during the session.
 */
export function getStartupAudioMonitoring(_storedFlag: string | null): boolean {
  return false;
}

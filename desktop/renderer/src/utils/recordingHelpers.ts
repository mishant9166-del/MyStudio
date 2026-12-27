export function computeNextRecordingNumber(existingFileNames: string[], prefix: string): number {
  const prefixLower = prefix.toLowerCase();
  let maxCount = 0;

  for (const name of existingFileNames) {
    const fileLower = name.toLowerCase();
    if (!fileLower.startsWith(prefixLower)) continue;
    const lastDot = fileLower.lastIndexOf('.');
    const end = lastDot > prefixLower.length ? lastDot : fileLower.length;
    const remainder = fileLower.substring(prefixLower.length, end);
    if (remainder.startsWith(' ') && /^\d+$/.test(remainder.substring(1))) {
      const num = parseInt(remainder.substring(1), 10);
      if (num > maxCount) maxCount = num;
    }
  }

  return maxCount + 1;
}

export function buildRecordingFilePath(
  folderPath: string,
  prefix: string,
  nextNumber: number,
  format: string
): string {
  const cleanFormat = format.replace(/^\./, '').toLowerCase() || 'mp4';
  const filename = `${prefix} ${nextNumber}.${cleanFormat}`;
  const sep = folderPath.includes('\\') && !folderPath.includes('/') ? '\\' : '/';
  const normalizedFolder =
    folderPath.endsWith('\\') || folderPath.endsWith('/') ? folderPath.slice(0, -1) : folderPath;
  return `${normalizedFolder}${sep}${filename}`;
}

export function parseResolutionString(resStr: string): { width: number; height: number } {
  const [rawW, rawH] = resStr.split('x').map(Number);
  const width = Number.isFinite(rawW) && rawW > 0 ? Math.trunc(rawW) : 1920;
  const height = Number.isFinite(rawH) && rawH > 0 ? Math.trunc(rawH) : 1080;
  return { width, height };
}

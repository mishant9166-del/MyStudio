import type { MediaStatus } from '../../../../shared/editor/browser';

export interface MediaUiMeta {
  status: MediaStatus;
  error?: string;
  thumbnailDataUrl?: string | null;
  waveformPeaks?: number[];
  fileSizeBytes?: number;
  quickHash?: string;
}

export interface ProbedImportItem {
  filePath: string;
  name: string;
  status: MediaStatus;
  error?: string;
  kind?: 'video' | 'audio' | 'image';
  durationUs: number;
  width?: number;
  height?: number;
  rotationDeg?: number;
  fps?: { num: number; den: number };
  hasAudio?: boolean;
  thumbnailDataUrl?: string | null;
  waveformPeaks?: number[];
  fileSizeBytes?: number;
  quickHash?: string;
}

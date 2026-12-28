import fs from 'fs';
import path from 'path';

// Loads compiled shared/editor from desktop/dist/shared-editor so it resolves
// identically in dev (desktop/dist/electron/), tests (desktop/dist/tests/desktop/electron/),
// and packaged app.asar (dist/**/*).
// Types come from ../../shared/editor/dist at compile time only.
const primarySharedPath = path.join(__dirname, '../shared-editor');
const resolvedSharedPath = fs.existsSync(primarySharedPath)
  ? primarySharedPath
  : path.join(__dirname, '../../../shared-editor');
const sharedEditor = require(resolvedSharedPath) as typeof import('../../shared/editor/dist');

export const {
  AUDIO_EXTENSIONS,
  GIF_MAX_DURATION_US,
  GIF_WARN_DURATION_US,
  IMAGE_EXTENSIONS,
  VIDEO_EXTENSIONS,
  VOICEOVER_EMPTY_ERROR_MESSAGE,
  VOICEOVER_SILENT_ERROR_MESSAGE,
  analyzeWavPcm16,
  buildAssFromCues,
  buildExportPlan,
  buildGraphicsAssFromProject,
  buildSilencedetectFilter,
  buildSrtFromProject,
  buildVttFromProject,
  classifyMediaFile,
  clearAutosave,
  computeWaveformPeaks,
  getFileBaseName,
  getProjectCaptionCues,
  isSourceFilePath,
  isTrackSyncLocked,
  parseSilencedetectOutput,
  listRecoverableProjects,
  loadProject,
  parseFfmpegMediaInfo,
  parseFfmpegProgressLine,
  readAutosave,
  saveProject,
  writeAutosave,
} = sharedEditor;

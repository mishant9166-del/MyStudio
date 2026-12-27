import path from 'path';

// Loads compiled shared/editor from desktop/dist/shared-editor so it resolves
// identically in dev (desktop/dist/electron/) and packaged app.asar (dist/**/*).
// Types come from ../../shared/editor/dist at compile time only.
const sharedEditor = require(path.join(__dirname, '../shared-editor')) as typeof import('../../shared/editor/dist');

export const {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  VIDEO_EXTENSIONS,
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

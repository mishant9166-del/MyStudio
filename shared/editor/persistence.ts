import fs from 'fs';
import path from 'path';
import { validateProject, type EditorProject } from './schema';
import { sanitizeProjectTransitions } from './transitions';

export const AUTOSAVE_SUFFIX = '.autosave.mystudio.json';

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  try {
    fs.writeFileSync(tempPath, payload, 'utf8');
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {}
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to save file "${filePath}": ${msg}`);
  }
}

export function saveProject(filePath: string, project: EditorProject): void {
  const { project: sanitized } = sanitizeProjectTransitions(project);
  const validation = validateProject(sanitized);
  if (!validation.valid) {
    throw new Error(`Cannot save invalid project: ${validation.errors.join(' ')}`);
  }
  writeJsonAtomic(filePath, sanitized);
}

export function loadProject(filePath: string): EditorProject {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Project file not found: "${filePath}"`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Project file is corrupted (invalid JSON) at "${filePath}": ${msg}`);
  }
  const candidate =
    parsed && typeof parsed === 'object'
      ? sanitizeProjectTransitions(parsed as EditorProject).project
      : parsed;
  const validation = validateProject(candidate);
  if (!validation.valid) {
    throw new Error(`Invalid project file "${filePath}": ${validation.errors.join(' ')}`);
  }
  return candidate as EditorProject;
}

export function getAutosavePath(recoveryDir: string, projectId: string): string {
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(recoveryDir, `${safeId}${AUTOSAVE_SUFFIX}`);
}

export function writeAutosave(recoveryDir: string, project: EditorProject): string {
  const target = getAutosavePath(recoveryDir, project.id);
  saveProject(target, project);
  return target;
}

export function readAutosave(recoveryDir: string, projectId: string): EditorProject | null {
  const target = getAutosavePath(recoveryDir, projectId);
  if (!fs.existsSync(target)) return null;
  return loadProject(target);
}

export function clearAutosave(recoveryDir: string, projectId: string): void {
  const target = getAutosavePath(recoveryDir, projectId);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

export function listRecoverableProjects(recoveryDir: string): string[] {
  if (!fs.existsSync(recoveryDir)) return [];
  return fs
    .readdirSync(recoveryDir)
    .filter((name) => name.endsWith(AUTOSAVE_SUFFIX))
    .map((name) => path.join(recoveryDir, name));
}

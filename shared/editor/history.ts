import type { EditorProject } from './schema';

export interface ProjectHistory {
  current: () => EditorProject;
  apply: (next: EditorProject) => EditorProject;
  beginGesture: () => void;
  updateGesture: (next: EditorProject) => EditorProject;
  commitGesture: () => EditorProject;
  undo: () => EditorProject;
  redo: () => EditorProject;
  canUndo: () => boolean;
  canRedo: () => boolean;
  depth: () => { past: number; future: number };
  /** Replaces the current snapshot without adding an undo step or clearing redo history. */
  replacePresentSilently: (next: EditorProject) => EditorProject;
}

function cloneSnapshot(project: EditorProject): EditorProject {
  return JSON.parse(JSON.stringify(project)) as EditorProject;
}

export function createProjectHistory(initialProject: EditorProject, maxDepth = 100): ProjectHistory {
  if (!Number.isInteger(maxDepth) || maxDepth < 1) {
    throw new Error(`maxDepth must be a positive integer (got ${String(maxDepth)})`);
  }

  let present = cloneSnapshot(initialProject);
  let past: EditorProject[] = [];
  let future: EditorProject[] = [];
  let gestureBase: EditorProject | null = null;
  let gestureDirty = false;

  return {
    current: () => cloneSnapshot(present),
    apply: (next: EditorProject) => {
      gestureBase = null;
      gestureDirty = false;
      past = [...past, present];
      if (past.length > maxDepth) {
        past = past.slice(past.length - maxDepth);
      }
      present = cloneSnapshot(next);
      future = [];
      return cloneSnapshot(present);
    },
    beginGesture: () => {
      gestureBase = cloneSnapshot(present);
      gestureDirty = false;
    },
    updateGesture: (next: EditorProject) => {
      if (!gestureBase) {
        gestureBase = cloneSnapshot(present);
      }
      present = cloneSnapshot(next);
      gestureDirty = true;
      return cloneSnapshot(present);
    },
    commitGesture: () => {
      if (gestureBase && gestureDirty) {
        past = [...past, gestureBase];
        if (past.length > maxDepth) {
          past = past.slice(past.length - maxDepth);
        }
        future = [];
      }
      gestureBase = null;
      gestureDirty = false;
      return cloneSnapshot(present);
    },
    undo: () => {
      gestureBase = null;
      gestureDirty = false;
      if (past.length === 0) return cloneSnapshot(present);
      const previous = past[past.length - 1];
      past = past.slice(0, -1);
      future = [present, ...future];
      present = previous;
      return cloneSnapshot(present);
    },
    redo: () => {
      gestureBase = null;
      gestureDirty = false;
      if (future.length === 0) return cloneSnapshot(present);
      const next = future[0];
      future = future.slice(1);
      past = [...past, present];
      present = next;
      return cloneSnapshot(present);
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    depth: () => ({ past: past.length, future: future.length }),
    replacePresentSilently: (next: EditorProject) => {
      present = cloneSnapshot(next);
      return cloneSnapshot(present);
    },
  };
}

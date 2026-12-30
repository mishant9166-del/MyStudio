import type { Scene } from '../../../../shared/types';

export function resolveTargetPreset(
  scenes: Scene[],
  activeScene: Scene | undefined,
  presetNameOrId?: string
): { preset: Scene | null; error: string | null } {
  const raw = String(presetNameOrId || '').trim();
  if (!raw) {
    const fallback = activeScene || scenes[0] || null;
    return fallback
      ? { preset: fallback, error: null }
      : { preset: null, error: 'No presets exist yet.' };
  }

  const lower = raw.toLowerCase();
  const exact = scenes.find(
    (s) => s.id === raw || s.name.trim().toLowerCase() === lower
  );
  if (exact) {
    return { preset: exact, error: null };
  }

  const numMatch = lower.match(/^(?:preset|scene)?\s*(\d+)$/);
  if (numMatch) {
    const idx = parseInt(numMatch[1], 10) - 1;
    if (idx >= 0 && idx < scenes.length) {
      return { preset: scenes[idx], error: null };
    }
  }

  const available = scenes.map((s) => s.name).join(', ') || 'none';
  return {
    preset: null,
    error: `Preset "${raw}" was not found. Available presets: ${available}. Please ask the user which preset to use.`,
  };
}

export function requiresUserConfirmation(
  toolName: string,
  args: Record<string, any>
): { required: boolean; reason?: string } {
  if (args?.confirmed === true) return { required: false };

  if (toolName === 'manage_preset' && args?.action === 'delete') {
    return { required: true, reason: 'Ask the user to confirm before deleting a preset.' };
  }
  if (toolName === 'manage_preset' && args?.action === 'clear_layers') {
    return { required: true, reason: 'Ask the user to confirm before clearing all layers.' };
  }
  if (toolName === 'remove_layer') {
    return { required: true, reason: 'Ask the user to confirm before deleting a layer.' };
  }
  if (toolName === 'control_capture') {
    const act = args?.action;
    if (act === 'start_stream') {
      return { required: true, reason: 'Ask the user to confirm before going live.' };
    }
    if (act === 'stop_stream') {
      return { required: true, reason: 'Ask the user to confirm before stopping the live stream.' };
    }
    if (act === 'stop_recording') {
      return { required: true, reason: 'Ask the user to confirm before stopping recording.' };
    }
  }
  return { required: false };
}

export function isDisallowedAiTool(toolName: string): boolean {
  return (
    toolName === 'list_user_files' ||
    toolName === 'run_shell' ||
    toolName === 'execute_shell' ||
    toolName === 'capture_screen_for_ai' ||
    toolName === 'view_camera' ||
    toolName === 'billing_change'
  );
}

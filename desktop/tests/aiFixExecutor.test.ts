import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeAllowedFixAction, isAllowedFixType } from '../renderer/src/ai/aiFixExecutor';
import { getAiVisualSettings, updateAiVisualSettings } from '../renderer/src/ai/aiVisualState';

function ensureMockBrowserGlobals() {
  const store = new Map<string, string>();
  if (typeof (globalThis as any).localStorage === 'undefined') {
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
    };
  }
  if (typeof (globalThis as any).window === 'undefined') {
    (globalThis as any).window = {
      dispatchEvent: () => true,
    };
  }
  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class CustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }
}

describe('Phase 7B: Desktop AI Fix Executor, Undo, Protected Keys & Recording Guard', () => {
  it('enforces plan allowlist and refuses unknown actions', async () => {
    ensureMockBrowserGlobals();
    assert.equal(isAllowedFixType('reload_vbg_model', 'low'), true);
    assert.equal(isAllowedFixType('change_video_settings', 'low'), false);
    assert.equal(isAllowedFixType('change_video_settings', 'high'), true);
    assert.equal(isAllowedFixType('run_shell_command', 'high'), false);

    const badRes = await executeAllowedFixAction(
      {
        action_id: 'a0',
        type: 'run_shell_command',
        params: {},
        risk: 'ask',
        undoable: false,
        undoNote: 'No',
        description: 'Bad',
      },
      { aiTier: 'high', isRecording: false, isStreaming: false, userConfirmedAsk: true }
    );
    assert.equal(badRes.ok, false);
  });

  it('saves old video settings, verifies change, and restores exact old value on Undo', async () => {
    ensureMockBrowserGlobals();
    localStorage.setItem('mystudio_recording_framerate', '60');

    const res = await executeAllowedFixAction(
      {
        action_id: 'a1',
        type: 'change_video_settings',
        params: { fps: 30 },
        risk: 'ask',
        undoable: true,
        undoNote: 'Undoable',
        description: 'Change FPS to 30',
      },
      { aiTier: 'high', isRecording: false, isStreaming: false, userConfirmedAsk: true }
    );
    assert.equal(res.ok, true);
    assert.equal(res.verified, true);
    assert.equal(res.undoable, true);
    assert.equal(localStorage.getItem('mystudio_recording_framerate'), '30');

    assert.ok(res.undoFn);
    await res.undoFn!();
    assert.equal(localStorage.getItem('mystudio_recording_framerate'), '60');
  });

  it('blocks interruptive fixes during active recording/streaming without explicit confirmation', async () => {
    ensureMockBrowserGlobals();
    const blocked = await executeAllowedFixAction(
      {
        action_id: 'a2',
        type: 'restart_camera_source',
        params: {},
        risk: 'safe',
        undoable: false,
        undoNote: 'Cannot be undone',
        description: 'Restart camera',
      },
      { aiTier: 'low', isRecording: true, isStreaming: false, confirmInterruptLive: false }
    );
    assert.equal(blocked.ok, false);
    assert.match(blocked.error || '', /recording or streaming/i);
  });

  it('preserves Virtual Background ON state during camera/VBG fixes and preserves license/lock/user on reset_settings', async () => {
    ensureMockBrowserGlobals();
    const prevVbg = { ...getAiVisualSettings() };
    try {
      updateAiVisualSettings({ virtualBgEnabled: true, virtualBgMode: 'blur' });
      localStorage.setItem('mystudio_offline_license', 'signed-token');
      localStorage.setItem('mystudio_license_lock', 'locked-state');
      localStorage.setItem('mystudio_user', '{"user_id":"u1"}');
      localStorage.setItem('mystudio_recording_preset', 'Quality');

      const vbgRes = await executeAllowedFixAction(
        {
          action_id: 'a3',
          type: 'reload_vbg_model',
          params: {},
          risk: 'safe',
          undoable: false,
          undoNote: 'Cannot be undone',
          description: 'Reload VBG',
        },
        { aiTier: 'low', isRecording: false, isStreaming: false }
      );
      assert.equal(vbgRes.ok, true);
      assert.equal(getAiVisualSettings().virtualBgEnabled, true);

      const resetRes = await executeAllowedFixAction(
        {
          action_id: 'a4',
          type: 'reset_settings',
          params: {},
          risk: 'ask',
          undoable: false,
          undoNote: 'Cannot be undone',
          description: 'Reset settings',
        },
        { aiTier: 'high', isRecording: false, isStreaming: false, userConfirmedAsk: true }
      );
      assert.equal(resetRes.ok, true);
      assert.equal(resetRes.undoable, false);
      assert.equal(localStorage.getItem('mystudio_offline_license'), 'signed-token');
      assert.equal(localStorage.getItem('mystudio_license_lock'), 'locked-state');
      assert.equal(localStorage.getItem('mystudio_user'), '{"user_id":"u1"}');
      assert.equal(localStorage.getItem('mystudio_recording_preset'), null);
    } finally {
      updateAiVisualSettings(prevVbg);
    }
  });
});

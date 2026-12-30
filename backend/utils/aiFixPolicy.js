const SAFE_FIX_ACTIONS = Object.freeze({
    restart_camera_source: {
        risk: 'safe',
        undoable: false,
        undoNote: 'Cannot be undone (restarts the active camera stream; Virtual Background placeholder stays active).',
        description: 'Restart the active camera source',
    },
    restart_audio_source: {
        risk: 'safe',
        undoable: false,
        undoNote: 'Cannot be undone (restarts the active audio input).',
        description: 'Restart the active audio source',
    },
    switch_input_device: {
        risk: 'safe',
        undoable: true,
        undoNote: 'Undoable (restores previous input device).',
        description: 'Switch camera or microphone input device',
    },
    reload_vbg_model: {
        risk: 'safe',
        undoable: false,
        undoNote: 'Cannot be undone (reloads Virtual Background model while keeping placeholder active).',
        description: 'Reload Virtual Background segmentation model',
    },
    clear_app_cache: {
        risk: 'safe',
        undoable: false,
        undoNote: 'Cannot be undone (clears HTTP/temp cache only; keeps license, lock state, keys, projects, and recordings).',
        description: 'Clear temporary app cache',
    },
    restart_virtual_camera: {
        risk: 'safe',
        undoable: false,
        undoNote: 'Cannot be undone (restarts Virtual Camera output).',
        description: 'Restart Virtual Camera output',
    },
});

const ASK_FIX_ACTIONS = Object.freeze({
    change_video_settings: {
        risk: 'ask',
        undoable: true,
        undoNote: 'Undoable (restores previous video settings).',
        description: 'Change video resolution, FPS, or bitrate settings',
    },
    change_audio_settings: {
        risk: 'ask',
        undoable: true,
        undoNote: 'Undoable (restores previous audio settings).',
        description: 'Change audio sample rate or bitrate settings',
    },
    change_stream_settings: {
        risk: 'ask',
        undoable: true,
        undoNote: 'Undoable (restores previous stream settings).',
        description: 'Change stream server URL, FPS, or bitrate settings',
    },
    reset_settings: {
        risk: 'ask',
        undoable: false,
        undoNote: 'Cannot be undone (resets studio preferences; keeps license, lock state, keys, projects, and recordings).',
        description: 'Reset studio preferences to defaults',
    },
    restart_app: {
        risk: 'ask',
        undoable: false,
        undoNote: 'Cannot be undone (restarts MyStudio; blocked if recording/streaming or unsaved work).',
        description: 'Restart the MyStudio application',
    },
});

const ALL_FIX_ACTIONS = Object.freeze({
    ...SAFE_FIX_ACTIONS,
    ...ASK_FIX_ACTIONS,
});

function validateFixAction(action, aiTier) {
    if (!action || typeof action !== 'object') {
        return { ok: false, code: 'INVALID_ACTION', error: 'Action payload must be an object.' };
    }
    const type = String(action.type || '').trim();
    const meta = ALL_FIX_ACTIONS[type];
    if (!meta) {
        return { ok: false, code: 'UNKNOWN_ACTION', error: `Action "${type || 'unknown'}" is not in the allowed fix list.` };
    }
    if (aiTier === 'none' || !aiTier) {
        return { ok: false, code: 'ACTION_NOT_IN_PLAN', error: 'Your plan does not include AI fixes.' };
    }
    if (meta.risk === 'ask' && aiTier !== 'high') {
        return { ok: false, code: 'ACTION_NOT_IN_PLAN', error: `Action "${type}" requires a High AI plan.` };
    }

    const params = action.params && typeof action.params === 'object' ? { ...action.params } : {};

    if (type === 'switch_input_device') {
        const kind = params.kind === 'audio' ? 'audio' : params.kind === 'video' ? 'video' : null;
        const deviceId = typeof params.deviceId === 'string' ? params.deviceId.trim() : '';
        if (!kind || !deviceId || deviceId.length > 200) {
            return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'switch_input_device requires valid kind (video|audio) and deviceId.' };
        }
        return { ok: true, action: { type, params: { kind, deviceId }, ...meta } };
    }

    if (type === 'change_video_settings') {
        const clean = {};
        if (params.resolution && /^\d{3,4}x\d{3,4}$/.test(String(params.resolution))) clean.resolution = String(params.resolution);
        if (params.fps !== undefined) {
            const fps = Number(params.fps);
            if (!Number.isFinite(fps) || fps < 15 || fps > 120) {
                return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'fps must be between 15 and 120.' };
            }
            clean.fps = Math.round(fps);
        }
        if (params.videoBitrateKbps !== undefined) {
            const br = Number(params.videoBitrateKbps);
            if (!Number.isFinite(br) || br < 300 || br > 50000) {
                return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'videoBitrateKbps must be between 300 and 50000.' };
            }
            clean.videoBitrateKbps = Math.round(br);
        }
        if (Object.keys(clean).length === 0) {
            return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'At least one valid video setting is required.' };
        }
        return { ok: true, action: { type, params: clean, ...meta } };
    }

    if (type === 'change_audio_settings') {
        const clean = {};
        if (params.audioBitrateKbps !== undefined) {
            const br = Number(params.audioBitrateKbps);
            if (!Number.isFinite(br) || br < 32 || br > 512) {
                return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'audioBitrateKbps must be between 32 and 512.' };
            }
            clean.audioBitrateKbps = Math.round(br);
        }
        if (Object.keys(clean).length === 0) {
            return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'At least one valid audio setting is required.' };
        }
        return { ok: true, action: { type, params: clean, ...meta } };
    }

    if (type === 'change_stream_settings') {
        const clean = {};
        if (params.fps !== undefined) {
            const fps = Number(params.fps);
            if (!Number.isFinite(fps) || fps < 15 || fps > 60) {
                return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'Stream fps must be between 15 and 60.' };
            }
            clean.fps = Math.round(fps);
        }
        if (params.videoBitrateKbps !== undefined) {
            const br = Number(params.videoBitrateKbps);
            if (!Number.isFinite(br) || br < 500 || br > 20000) {
                return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'Stream videoBitrateKbps must be between 500 and 20000.' };
            }
            clean.videoBitrateKbps = Math.round(br);
        }
        if (Object.keys(clean).length === 0) {
            return { ok: false, code: 'INVALID_ACTION_PARAMS', error: 'At least one valid stream setting is required.' };
        }
        return { ok: true, action: { type, params: clean, ...meta } };
    }

    return { ok: true, action: { type, params: {}, ...meta } };
}

module.exports = {
    SAFE_FIX_ACTIONS,
    ASK_FIX_ACTIONS,
    ALL_FIX_ACTIONS,
    validateFixAction,
};

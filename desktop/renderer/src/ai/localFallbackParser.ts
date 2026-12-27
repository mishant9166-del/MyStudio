export interface LocalParsedCommand {
  tool: string;
  args: Record<string, any>;
  reply: string;
}

const LANGUAGE_MAP: Array<{ aliases: string[]; code: string; label: string }> = [
  { aliases: ['english', 'inglish'], code: 'en', label: 'English' },
  { aliases: ['dutch', 'nederlands'], code: 'nl', label: 'Dutch' },
  { aliases: ['french', 'français', 'francais'], code: 'fr', label: 'French' },
  { aliases: ['german', 'deutsch'], code: 'de', label: 'German' },
  { aliases: ['italian', 'italiano'], code: 'it', label: 'Italian' },
  { aliases: ['japanese', 'nihongo', '日本語'], code: 'ja', label: 'Japanese' },
  { aliases: ['portuguese', 'português', 'portugues'], code: 'pt', label: 'Portuguese' },
  { aliases: ['russian', 'русский'], code: 'ru', label: 'Russian' },
  { aliases: ['spanish', 'español', 'espanol'], code: 'es', label: 'Spanish' },
  { aliases: ['simplified chinese', 'chinese', '中文', '简体'], code: 'zh-CN', label: 'Simplified Chinese' },
  { aliases: ['traditional chinese', '繁體'], code: 'zh-TW', label: 'Traditional Chinese' },
  { aliases: ['korean', '한국어'], code: 'ko', label: 'Korean' },
];

/**
 * Handles basic direct commands locally when no Gemini API key is configured yet.
 */
export function parseLocalCommand(rawText: string): LocalParsedCommand | null {
  const trimmed = rawText.trim();
  const q = trimmed.toLowerCase();
  if (!q) return null;

  // Never intercept general-knowledge or how/what/why questions — let Gemini answer them!
  const looksLikeGeneralQuestion =
    /^(what|why|how|who|when|where|which|explain|tell me|write|define|compare|difference|suggest|give me ideas|translate|can you explain|kya|kyun|kaise|kaun)\b/i.test(
      trimmed
    ) || (trimmed.endsWith('?') && trimmed.split(/\s+/).length >= 3);

  if (looksLikeGeneralQuestion) {
    return null;
  }

  if (q.includes('dark mode') || q.includes('dark theme') || q.includes('डार्क')) {
    return { tool: 'change_app_settings', args: { theme: 'dark' }, reply: 'Switched to Dark Mode.' };
  }
  if (q.includes('light mode') || q.includes('light theme') || q.includes('लाइट')) {
    return { tool: 'change_app_settings', args: { theme: 'light' }, reply: 'Switched to Light Mode.' };
  }

  for (const lang of LANGUAGE_MAP) {
    if ((q.includes('language') || q.includes('भाषा') || q.includes('switch to')) && lang.aliases.some(a => q.includes(a))) {
      return { tool: 'change_app_settings', args: { language: lang.code }, reply: `Changed app language to ${lang.label}.` };
    }
  }

  if (q.includes('start recording') || q.includes('record video') || q.includes('रिकॉर्डिंग शुरू')) {
    return { tool: 'control_capture', args: { action: 'start_recording' }, reply: 'Started recording.' };
  }
  if (q.includes('stop recording') || q.includes('रिकॉर्डिंग बंद')) {
    return { tool: 'control_capture', args: { action: 'stop_recording' }, reply: 'Stopped recording.' };
  }
  if (q.includes('pause recording')) {
    return { tool: 'control_capture', args: { action: 'pause_recording' }, reply: 'Paused recording.' };
  }
  if (q.includes('resume recording')) {
    return { tool: 'control_capture', args: { action: 'resume_recording' }, reply: 'Resumed recording.' };
  }
  if (q.includes('snapshot') || q.includes('screenshot') || q.includes('photo')) {
    return { tool: 'control_capture', args: { action: 'take_snapshot' }, reply: 'Took a snapshot.' };
  }
  if (q.includes('start virtual camera') || q.includes('turn on virtual camera') || q.includes('vcam on')) {
    return { tool: 'control_capture', args: { action: 'start_vcam' }, reply: 'Turned on Virtual Camera.' };
  }
  if (q.includes('stop virtual camera') || q.includes('turn off virtual camera') || q.includes('vcam off')) {
    return { tool: 'control_capture', args: { action: 'stop_vcam' }, reply: 'Turned off Virtual Camera.' };
  }

  if (q.includes('unmute')) {
    return { tool: 'control_audio', args: { action: 'unmute_all' }, reply: 'Unmuted audio.' };
  }
  if (q.includes('mute')) {
    return { tool: 'control_audio', args: { action: 'mute_all' }, reply: 'Muted audio.' };
  }

  if (q.includes('close teleprompter') || q.includes('hide teleprompter')) {
    return { tool: 'control_teleprompter', args: { open: false }, reply: 'Closed Teleprompter.' };
  }
  if (q.includes('teleprompter')) {
    return {
      tool: 'control_teleprompter',
      args: { open: true, mirror: q.includes('mirror'), voiceSync: true },
      reply: 'Opened the Voice-Synced Teleprompter.',
    };
  }

  if (q.includes('1080p') || q.includes('full hd')) {
    return {
      tool: 'change_app_settings',
      args: { resolution: '1080p', ...(q.includes('60') ? { fps: 60 } : {}) },
      reply: q.includes('60') ? 'Set resolution to 1080p 60fps.' : 'Set resolution to 1080p.',
    };
  }
  if (q.includes('720p')) {
    return { tool: 'change_app_settings', args: { resolution: '720p' }, reply: 'Set resolution to 720p.' };
  }
  if (q.includes('4k')) {
    return { tool: 'change_app_settings', args: { resolution: '4K' }, reply: 'Set resolution to 4K.' };
  }

  if (q.includes('show logo')) {
    return { tool: 'change_app_settings', args: { showLogo: true }, reply: 'Enabled MyStudio logo.' };
  }
  if (q.includes('hide logo')) {
    return { tool: 'change_app_settings', args: { showLogo: false }, reply: 'Hid MyStudio logo.' };
  }

  if (q.includes('open settings')) {
    return { tool: 'change_app_settings', args: { openSettingsTab: 'general' }, reply: 'Opened Settings.' };
  }

  if (q.includes('podcast mode')) {
    return { tool: 'control_ai_camera', args: { smartPreset: 'podcast' }, reply: 'Activated Podcast AI Camera Mode.' };
  }
  if (q.includes('low light') || q.includes('relight') || q.includes('key light') || q.includes('brighten')) {
    const turnOff = q.includes('off') || q.includes('disable');
    return { tool: 'control_ai_camera', args: { relighting: !turnOff }, reply: turnOff ? 'Turned off Virtual Studio Light.' : 'Turned on Virtual Studio Key-Light.' };
  }
  if (q.includes('auto fram') || q.includes('center stage')) {
    const turnOff = q.includes('off') || q.includes('disable');
    return { tool: 'control_ai_camera', args: { autoFraming: !turnOff }, reply: turnOff ? 'Turned off AI Auto-Framing.' : 'Enabled AI Auto-Framing (Center Stage).' };
  }
  if (q.includes('eye contact')) {
    const turnOff = q.includes('off') || q.includes('disable');
    return { tool: 'control_ai_camera', args: { eyeContactGlow: !turnOff }, reply: turnOff ? 'Disabled Eye-Contact Catchlight.' : 'Enabled Eye-Contact Catchlight.' };
  }
  if (q.includes('portrait blur') || q.includes('portrait focus')) {
    const turnOff = q.includes('off') || q.includes('disable');
    return { tool: 'control_ai_camera', args: { portraitFocusBlur: !turnOff }, reply: turnOff ? 'Disabled Portrait Background Focus.' : 'Enabled Portrait Background Focus.' };
  }
  if (q.includes('caption') || q.includes('subtitle')) {
    const turnOff = q.includes('off') || q.includes('hide') || q.includes('stop') || q.includes('disable');
    return { tool: 'control_live_captions', args: { enabled: !turnOff }, reply: turnOff ? 'Turned off Live Captions.' : 'Enabled Live Captions.' };
  }
  if (q.includes('short') || q.includes('highlight')) {
    return { tool: 'open_creator_suite', args: { tab: 'shorts' }, reply: 'Opened AI 9:16 Shorts Extractor.' };
  }
  if (q.includes('chapter') || q.includes('summary') || q.includes('notes')) {
    return { tool: 'open_creator_suite', args: { tab: q.includes('chapter') ? 'chapters' : 'notes' }, reply: 'Opened AI Creator Suite.' };
  }

  const ltMatch = rawText.match(/(?:add|create)\s+(?:a\s+)?lower\s*third(?:\s+(?:saying|with|title))?\s+["']?([^"']+)["']?/i);
  if (ltMatch && ltMatch[1]) {
    return {
      tool: 'add_lower_third',
      args: { title: ltMatch[1].trim() },
      reply: `Added Lower Third "${ltMatch[1].trim()}".`,
    };
  }

  return null;
}

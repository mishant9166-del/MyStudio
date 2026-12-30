export interface ServerAiQuota {
  allowed: boolean;
  code?: string | null;
  reason?: string | null;
  plan?: string;
  ai_tier?: 'none' | 'low' | 'high';
  allow_own_key?: boolean;
  approved_fix_types?: string[];
  write_actions_enabled?: boolean;
  diagnostics_disclosure?: string;
  limits?: Record<string, number>;
  used?: Record<string, number>;
  remaining?: Record<string, number | null>;
  reset_times?: {
    daily: string;
    weekly: string;
    monthly: string;
  };
  model?: string;
}

export function getDesktopServerBaseUrl(): string {
  return (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
}

export function getDesktopAuthToken(): string | null {
  try {
    const raw = localStorage.getItem('mystudio_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token ? String(parsed.token) : null;
  } catch {
    return null;
  }
}

export async function fetchServerAiUsage(): Promise<{ ok: boolean; quota?: ServerAiQuota; error?: string }> {
  const token = getDesktopAuthToken();
  if (!token) return { ok: false, error: 'Sign in required to view server AI usage.' };
  try {
    const res = await fetch(`${getDesktopServerBaseUrl()}/api/v1/ai/usage`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error || `HTTP ${res.status}` };
    return { ok: true, quota: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Server unreachable' };
  }
}

export async function callServerAiAssist(payload: {
  text: string;
  systemInstruction?: string;
  tools?: any[];
}): Promise<{
  success: boolean;
  outputText?: string;
  functionCalls?: Array<{ id: string; name: string; arguments: Record<string, any> }>;
  errorCode?: string;
  error?: string;
  quota?: ServerAiQuota;
}> {
  const token = getDesktopAuthToken();
  if (!token) {
    return { success: false, errorCode: 'NO_AUTH_TOKEN', error: 'Please sign in to use MyStudio server AI.' };
  }
  try {
    const res = await fetch(`${getDesktopServerBaseUrl()}/api/v1/ai/assist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        errorCode: json.errorCode || `HTTP_${res.status}`,
        error: json.error || `Server AI request failed (${res.status})`,
        quota: json.quota,
      };
    }
    return {
      success: true,
      outputText: json.outputText || '',
      functionCalls: Array.isArray(json.functionCalls) ? json.functionCalls : [],
      quota: json.quota,
    };
  } catch (err: any) {
    return { success: false, errorCode: 'NETWORK_ERROR', error: err?.message || 'Could not reach server AI.' };
  }
}

export function openAiHelpWebSocket(handlers: {
  onMessage: (msg: any) => void;
  onError?: (err: string) => void;
  onClose?: () => void;
}): WebSocket | null {
  const token = getDesktopAuthToken();
  if (!token) {
    handlers.onError?.('Please sign in first.');
    return null;
  }
  const wsBase = getDesktopServerBaseUrl().replace(/^http/i, 'ws');
  const ws = new WebSocket(`${wsBase}/ws/ai-help?token=${encodeURIComponent(token)}`);
  ws.addEventListener('message', (ev) => {
    try {
      handlers.onMessage(JSON.parse(String(ev.data)));
    } catch {}
  });
  ws.addEventListener('error', () => {
    handlers.onError?.('WebSocket connection error.');
  });
  ws.addEventListener('close', () => {
    handlers.onClose?.();
  });
  return ws;
}

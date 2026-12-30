import { AUTH_BASE_URL } from '../config/api';

export interface OAuthUser {
  name: string;
  email?: string;
  phone?: string;
  user_id?: string;
  token?: string;
}

export type OAuthProvider = 'google' | 'facebook' | 'twitter';

const POLL_INTERVAL_MS = 1200;
const OAUTH_TIMEOUT_MS = 5 * 60 * 1000;

const createSessionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `oauth-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Starts OAuth login in the user's system browser via Electron openExternal
 * and polls the local auth server until sign-in finishes, fails, or is cancelled.
 */
export function startBrowserOAuth(
  provider: OAuthProvider,
  callbacks: {
    onSuccess: (user: OAuthUser) => void;
    onError: (message: string) => void;
  }
): () => void {
  const sessionId = createSessionId();
  const authUrl = `${AUTH_BASE_URL}/${provider}?sessionId=${encodeURIComponent(sessionId)}`;
  let settled = false;
  let pollTimer: number | null = null;
  let timeoutTimer: number | null = null;

  const cleanup = () => {
    if (settled) return;
    settled = true;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (timeoutTimer !== null) {
      window.clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
    window.removeEventListener('message', messageListener);
  };

  const finishSuccess = (user: OAuthUser) => {
    if (settled) return;
    cleanup();
    callbacks.onSuccess(user);
  };

  const finishError = (message: string) => {
    if (settled) return;
    cleanup();
    callbacks.onError(message);
  };

  const messageListener = (event: MessageEvent) => {
    if (event.data?.type === 'AUTH_SUCCESS' && event.data?.user) {
      finishSuccess(event.data.user);
    } else if (event.data?.type === 'AUTH_ERROR') {
      finishError(event.data?.error || 'Authentication failed');
    }
  };
  window.addEventListener('message', messageListener);

  const launch = async () => {
    try {
      const checkRes = await fetch(`${AUTH_BASE_URL}/status?sessionId=preflight`, { cache: 'no-store' });
      if (checkRes.status === 404) {
        finishError('Port 3001 is running a different server without /v1/auth/status. Stop it and start the admin server (`cd admin && npm start`).');
        return;
      }
    } catch {
      finishError('Admin auth server is not running on port 3001. Start it with `cd admin && npm start` and try again.');
      return;
    }

    if (settled) return;

    if (window.electronAPI?.openExternal) {
      window.electronAPI.openExternal(authUrl).catch(() => {
        finishError('Could not open system browser for sign-in');
      });
    } else {
      window.open(authUrl, '_blank', 'noopener,noreferrer');
    }

    pollTimer = window.setInterval(async () => {
      if (settled) return;
      try {
        const res = await fetch(`${AUTH_BASE_URL}/status?sessionId=${encodeURIComponent(sessionId)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.status === 'success' && data?.user) {
          finishSuccess(data.user);
        } else if (data?.status === 'error') {
          finishError(data?.error || 'Authentication failed');
        }
      } catch {
        // Keep polling briefly while user completes sign-in in browser
      }
    }, POLL_INTERVAL_MS);

    timeoutTimer = window.setTimeout(() => {
      finishError('Browser sign-in timed out. Please try again.');
    }, OAUTH_TIMEOUT_MS);
  };

  launch();

  return cleanup;
}

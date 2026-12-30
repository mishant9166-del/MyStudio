// Production builds must set VITE_API_URL (e.g. https://api.mystudio.com).
const rawUrl = (import.meta.env.VITE_API_URL || 'http://localhost:3001').trim().replace(/\/+$/, '');

if (import.meta.env.PROD && /^https?:\/\/localhost(?::\d+)?$/i.test(rawUrl)) {
  console.warn('[MyStudio] Production build is using localhost API URL; set VITE_API_URL before packaging.');
}

export const API_BASE_URL = rawUrl;
export const AUTH_BASE_URL = `${API_BASE_URL}/v1/auth`;

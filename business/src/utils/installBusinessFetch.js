const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/+$/, '');

let installed = false;

function getCookie(name) {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.split('; ').find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : '';
}

export function installBusinessFetch() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isApiCall =
      url.startsWith(`${API_BASE}/api/`) ||
      url.startsWith('http://localhost:3000/api/') ||
      url.startsWith('http://localhost:3001/api/') ||
      url.startsWith('/api/');

    if (!isApiCall) {
      return originalFetch(input, init);
    }

    const headers = new Headers(init.headers || (typeof input !== 'string' && input?.headers) || undefined);
    const method = String(init.method || (typeof input !== 'string' && input?.method) || 'GET').toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const csrf = getCookie('mystudio_csrf');
      if (csrf && !headers.has('x-csrf-token')) {
        headers.set('x-csrf-token', csrf);
      }
    }

    const response = await originalFetch(input, { ...init, headers, credentials: 'include' });
    if (response.status === 401 && !url.includes('/api/business/login')) {
      localStorage.removeItem('mystudio_business_token');
      sessionStorage.removeItem('mystudio_business_token');
      window.dispatchEvent(new CustomEvent('mystudio-business-unauthorized'));
    }
    return response;
  };
}

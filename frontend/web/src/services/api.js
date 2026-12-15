import axios from 'axios';

function resolveApiBaseUrl() {
  const configured = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(configured)) {
    try {
      const cfgUrl = new URL(configured);
      const stripWww = (host) => host.replace(/^www\./i, '').toLowerCase();
      // Keep API & /sanctum/csrf-cookie strictly same-origin across evacroute.app and www.evacroute.app
      // so host-only XSRF-TOKEN cookies are always readable by document.cookie.
      if (
        stripWww(window.location.hostname) === stripWww(cfgUrl.hostname) &&
        window.location.origin !== cfgUrl.origin
      ) {
        return `${window.location.origin}${cfgUrl.pathname.replace(/\/+$/, '')}`;
      }
    } catch {
      // Fall back to configured URL
    }
  }
  return configured;
}

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  withCredentials: true, // Crucial for Sanctum cookies
  withXSRFToken: true, // Send X-XSRF-TOKEN header on cross-origin local requests
});

let csrfRefreshPromise = null;

function getCsrfRootUrl() {
  const base = String(api.defaults.baseURL || '');
  const stripped = base.replace(/\/api\/?$/, '');
  if (stripped && /^https?:\/\//i.test(stripped)) {
    return stripped;
  }
  return typeof window !== 'undefined' ? window.location.origin : stripped;
}

export function readXsrfCookie() {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function refreshCsrfCookie() {
  if (!csrfRefreshPromise) {
    csrfRefreshPromise = axios
      .get(`${getCsrfRootUrl()}/sanctum/csrf-cookie`, {
        withCredentials: true,
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      })
      .finally(() => {
        csrfRefreshPromise = null;
      });
  }
  return csrfRefreshPromise;
}

// Keep the browser token scoped to the current tab. Mobile uses SecureStore.
api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Always attach the latest XSRF-TOKEN cookie explicitly on mutating requests
  const method = String(config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method)) {
    const xsrfToken = readXsrfCookie();
    if (xsrfToken) {
      config.headers['X-XSRF-TOKEN'] = xsrfToken;
    }
  }

  return config;
});

// Interceptor to auto-recover from 419 CSRF token mismatch and handle 401 globally
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Auto-refresh Sanctum CSRF cookie and transparently retry once on 419 CSRF token mismatch
    if (error.response?.status === 419 && originalRequest && !originalRequest._csrfRetried) {
      originalRequest._csrfRetried = true;
      try {
        await refreshCsrfCookie();
        if (originalRequest.headers) {
          delete originalRequest.headers['X-XSRF-TOKEN'];
          delete originalRequest.headers['x-xsrf-token'];
          const freshXsrf = readXsrfCookie();
          if (freshXsrf) {
            originalRequest.headers['X-XSRF-TOKEN'] = freshXsrf;
          }
        }
        return api(originalRequest);
      } catch (_csrfErr) {
        // Fall through and surface original error if CSRF refresh itself fails
      }
    }

    if (error.response && error.response.status === 401) {
      // Do NOT redirect if the failing request is login, logout, or the initial /user probe —
      // that allows components to handle unauthenticated state cleanly without an infinite redirect loop
      const isAuthRequest =
        error.config?.url?.includes('/logout') ||
        error.config?.url?.includes('/login') ||
        error.config?.url?.includes('/user');
      if (!isAuthRequest) {
        sessionStorage.removeItem('auth_token');
        window.location.replace('/');
      }
    }
    return Promise.reject(error);
  }
);

export default api;

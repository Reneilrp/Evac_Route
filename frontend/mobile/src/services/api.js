import { create } from 'axios';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

// Prioritize configured API Base URL (from process.env / Constants.expoConfig); fallback to live production URL
const configuredBaseUrl =
  process.env.EXPO_PUBLIC_API_URL ||
  process.env.API_BASE_URL ||
  Constants.expoConfig?.extra?.apiBaseUrl;
const BASE_URL = configuredBaseUrl || 'https://evacroute.app/api';

console.log('[API] Target API Base URL:', BASE_URL);

const PUBLIC_AUTH_PATHS = [
  '/login',
  '/logout',
  '/register/family',
  '/auth/forgot-password',
  '/auth/verify-reset-otp',
  '/auth/reset-password',
];

let authFailureHandler = null;
let isHandlingAuthFailure = false;

export const setAuthFailureHandler = (handler) => {
  authFailureHandler = typeof handler === 'function' ? handler : null;
};

const api = create({
  baseURL: BASE_URL,
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// Attach Sanctum token to every request from SecureStore
api.interceptors.request.use(async (config) => {
  const token = await SecureStore.getItemAsync('auth_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle 401 (expired/invalid token) and account deactivation 403 cleanly
// Do NOT clear valid tokens on ordinary role-permission 403 responses
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const errorCode = error.response?.data?.code;
    const requestUrl = String(error.config?.url || '');
    const hadAuthHeader = Boolean(
      error.config?.headers?.Authorization || error.config?.headers?.authorization
    );
    const isPublicAuthRequest = PUBLIC_AUTH_PATHS.some((path) => requestUrl.includes(path));

    const isSessionInvalid =
      hadAuthHeader &&
      (status === 401 || (status === 403 && errorCode === 'account_deactivated'));

    if (isSessionInvalid && !isPublicAuthRequest && !isHandlingAuthFailure) {
      isHandlingAuthFailure = true;
      try {
        await SecureStore.deleteItemAsync('auth_token');
        if (authFailureHandler) {
          const reason =
            errorCode === 'account_deactivated'
              ? 'Your account was deactivated. Please contact your administrator.'
              : 'Your session expired. Please sign in again.';
          await authFailureHandler(reason);
        }
      } finally {
        isHandlingAuthFailure = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;

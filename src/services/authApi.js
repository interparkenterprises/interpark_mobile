import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL } from '../config/api';

export const API_URL = String(API_BASE_URL || '').replace(/\/$/, '');

const ACCESS_KEY = 'ip_access_token';
const REFRESH_KEY = 'ip_refresh_token';
const REQUEST_TIMEOUT_MS = 15000;

export const tokenStore = {
  getAccess: () => SecureStore.getItemAsync(ACCESS_KEY),
  getRefresh: () => SecureStore.getItemAsync(REFRESH_KEY),
  async set(accessToken, refreshToken) {
    await SecureStore.setItemAsync(ACCESS_KEY, accessToken);
    if (refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
  },
  async clear() {
    await SecureStore.deleteItemAsync(ACCESS_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
};

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data; // parsed server body, e.g. { code: 'PHONE_TAKEN', error: '...' }
  }
}

const parse = async (res) => {
  let data = null;
  try {
    data = await res.json();
  } catch {
    // empty or non-JSON body
  }
  if (!res.ok) {
    throw new ApiError(
      data?.error || data?.message || 'Something went wrong. Please try again.',
      res.status,
      data
    );
  }
  return data;
};

const rawRequest = async (path, { method = 'GET', body, token } = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    return await parse(res);
  } catch (e) {
    if (e instanceof ApiError) {
      console.warn(`API ${method} ${path} -> ${e.status}`, JSON.stringify(e.data));
      throw e;
    }

    const timedOut = e?.name === 'AbortError';
    console.warn(`API ${method} ${path} -> ${timedOut ? 'TIMEOUT' : 'NO RESPONSE'} (${API_URL})`);
    throw new ApiError(
      timedOut
        ? 'The server took too long to respond. Please try again.'
        : 'Network error. Please check your internet connection and try again.',
      0
    );
  } finally {
    clearTimeout(timer);
  }
};

/* ---------------- Session handling ---------------- */

let onSessionExpired = null;
export const setSessionExpiredHandler = (fn) => { onSessionExpired = fn; };
export const notifySessionExpired = async () => {
  await tokenStore.clear();
  if (onSessionExpired) onSessionExpired();
};

let refreshing = null;
export const refreshSession = () => {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = await tokenStore.getRefresh();
      if (!refreshToken) throw new ApiError('Session expired.', 401);
      const data = await rawRequest('/api/auth/refresh', { method: 'POST', body: { refreshToken } });
      await tokenStore.set(data.accessToken, data.refreshToken);
      return data.accessToken;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
};

export const authedRequest = async (path, opts = {}) => {
  let token = await tokenStore.getAccess();
  try {
    return await rawRequest(path, { ...opts, token });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e;
    try {
      token = await refreshSession();
    } catch (refreshError) {
      if (refreshError?.status === 401) await notifySessionExpired();
      throw e;
    }
    return rawRequest(path, { ...opts, token });
  }
};

/* ---------------- Registration + email code ---------------- */

// Step 1: server stores an UNVERIFIED signup and emails a code.
// Returns { pendingVerification, email, emailSent }. NO tokens are stored here.
export const registerAccount = (payload) =>
  rawRequest('/api/auth/register', { method: 'POST', body: payload });

// Live "is this phone number already registered?" check. Resolves { available: boolean }.
export const checkPhoneAvailable = ({ phoneNumber }) =>
  rawRequest('/api/auth/check-phone', { method: 'POST', body: { phoneNumber } });

// Step 2: correct code -> server returns the session; only now are tokens stored.
export const verifyEmailCode = async ({ email, code }) => {
  const data = await rawRequest('/api/auth/verify-email', {
    method: 'POST',
    body: { email, code },
  });
  await tokenStore.set(data.accessToken, data.refreshToken);
  return data; // { accessToken, refreshToken, user }
};

// Resolves { emailSent, throttled, retryAfter } or { restart: true }.
export const resendVerificationCode = ({ email }) =>
  rawRequest('/api/auth/resend-code', { method: 'POST', body: { email } });

/* ---------------- Login / other auth ---------------- */

// For an unverified user the server answers 403 with
// { needsVerification: true, email } and rawRequest throws it as an ApiError
// (read it from error.data).
export const loginAccount = async (username, password) => {
  const data = await rawRequest('/api/auth/login', { method: 'POST', body: { username, password } });
  await tokenStore.set(data.accessToken, data.refreshToken);
  return data;
};

export const googleLoginAccount = async (idToken, role) => {
  const data = await rawRequest('/api/auth/google-login', { method: 'POST', body: { idToken, role } });
  await tokenStore.set(data.accessToken || data.token, data.refreshToken);
  return data;
};

export const fetchMe = () => authedRequest('/api/auth/validate');

export const requestPasswordReset = (email) =>
  rawRequest('/api/auth/forgot-password', { method: 'POST', body: { email } });

export const logoutAccount = async () => {
  const refreshToken = await tokenStore.getRefresh();
  try { await rawRequest('/api/auth/logout', { method: 'POST', body: { refreshToken } }); } catch { /* offline is fine */ }
  await tokenStore.clear();
};
import { API_BASE_URL } from '../config/api';
import { emitPaywall } from './paywallEvents';
import { tokenStore, refreshSession, notifySessionExpired } from './authApi';

const REQUEST_TIMEOUT_MS = 15000;

export class ApiError extends Error {
  constructor(message, status = 0, payload = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload; // the parsed server body, e.g. { code: 'PHONE_TAKEN', error: '...' }
  }
}

export class PaymentRequiredError extends ApiError {
  constructor(message, payload) {
    super(message, 402, payload);
    this.name = 'PaymentRequiredError';
    this.code = 'PAYMENT_REQUIRED';
  }
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError('The request timed out. Check your connection and try again.');
    }
    throw new ApiError('Network error. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // empty or non-JSON body
  }
  return { res, data };
}

const errorMessage = (data, status) =>
  data?.error || data?.message || `Request failed (${status})`;

export async function getAccessToken() {
  const token = await tokenStore.getAccess();
  if (token) return token;
  try {
    return await refreshSession();
  } catch {
    return null;
  }
}

export async function authFetch(path, { skipPaywall = false, ...options } = {}) {
  const send = (token) =>
    request(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

  const token = await getAccessToken();
  if (!token) throw new ApiError('You must be signed in.', 401);

  let { res, data } = await send(token);

  if (res.status === 401) {
    let fresh;
    try {
      fresh = await refreshSession();
    } catch (refreshError) {
      if (refreshError?.status === 401) await notifySessionExpired();
      throw new ApiError('Your session has expired. Please sign in again.', 401, data);
    }
    ({ res, data } = await send(fresh));
  }

  if (res.status === 402) {
    if (!skipPaywall) emitPaywall(data);
    throw new PaymentRequiredError(data?.error || 'Subscription required', data);
  }
  if (res.status === 401) {
    throw new ApiError('Your session has expired. Please sign in again.', 401, data);
  }
  if (!res.ok) {
    throw new ApiError(errorMessage(data, res.status), res.status, data);
  }
  return data;
}

export const authPost = (path, body, options = {}) =>
  authFetch(path, { ...options, method: 'POST', body: JSON.stringify(body ?? {}) });

// Public endpoint (no token needed).
export async function publicFetch(path) {
  const { res, data } = await request(path);
  if (!res.ok) throw new ApiError(errorMessage(data, res.status), res.status, data);
  return data;
}

// Public POST (register, verify-email, resend-code, check-phone). Sends no token.
export async function publicPost(path, body) {
  const { res, data } = await request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) throw new ApiError(errorMessage(data, res.status), res.status, data);
  return data;
}
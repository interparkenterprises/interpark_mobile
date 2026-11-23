import axios from 'axios';
import { API_BASE_URL } from '../config/api';
import { tokenStore, refreshSession, notifySessionExpired } from './authApi';
import { emitPaywall } from './paywallEvents';

let installed = false;

const isOurApi = (config) => {
  const url = config?.url || '';
  return url.startsWith(API_BASE_URL) || (!/^https?:\/\//i.test(url) && !!API_BASE_URL);
};


const isAuthEndpoint = (config) =>
  /\/api\/auth\/(login|register|refresh|google-login|forgot-password|reset-password)/.test(config?.url || '');

const isSubscriptionEndpoint = (config) => /\/api\/subscriptions/.test(config?.url || '');

if (!installed) {
  installed = true;

  axios.interceptors.request.use(async (config) => {
    if (isOurApi(config) && !isAuthEndpoint(config) && !config.headers?.Authorization) {
      const token = await tokenStore.getAccess();
      if (token) {
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  });

  axios.interceptors.response.use(
    (response) => response,
    async (error) => {
      const original = error?.config;
      const status = error?.response?.status;

      // Subscription required: open the paywall (chat create / send return 402).
      if (status === 402 && original && isOurApi(original) && !isSubscriptionEndpoint(original)) {
        emitPaywall(error.response.data);
        return Promise.reject(error);
      }

      if (status === 401 && original && !original._retried && isOurApi(original) && !isAuthEndpoint(original)) {
        original._retried = true;
        try {
          const newToken = await refreshSession();
          original.headers = original.headers || {};
          original.headers.Authorization = `Bearer ${newToken}`;
          return axios(original);
        } catch (refreshError) {
          // Only a rejected refresh token ends the session; a network error does not.
          if (refreshError?.status === 401) await notifySessionExpired();
        }
      }
      return Promise.reject(error);
    }
  );
}
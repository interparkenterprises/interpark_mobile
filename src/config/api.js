// src/config/api.js
import { Platform } from 'react-native';
import Constants from 'expo-constants';

/*
 * Single source of truth for the backend address.
 *
 *  1. Prefer EXPO_PUBLIC_API_URL and accept the legacy EXPO_PUBLIC_API_BASE_URL.
 *     Use an HTTPS backend origin for release builds.
 *  2. Development: the address of the computer running Expo, so a physical
 *     phone on the same Wi-Fi works with no setup.
 *  3. Emulator fallback: Android emulator -> 10.0.2.2, iOS simulator -> localhost.
 *
 * Restart Expo with `npx expo start -c` after changing .env.
 */

const API_PORT = 8000;

const getExpoHostUri = () =>
  Constants.expoConfig?.hostUri ||
  Constants.expoGoConfig?.debuggerHost ||
  '';

const getDevHost = () => {
  const host = String(getExpoHostUri()).split(':')[0].trim();
  const isTunnel = /ngrok|exp\.direct|expo\.dev|expo\.io/i.test(host);

  if (host && !isTunnel) return host;

  return Platform.OS === 'android' ? '10.0.2.2' : 'localhost';
};

const cleanOrigin = (value) => String(value || '').trim().replace(/\/+$/, '');

const envOrigin =
  cleanOrigin(process.env.EXPO_PUBLIC_API_URL) ||
  cleanOrigin(process.env.EXPO_PUBLIC_API_BASE_URL).replace(/\/api$/i, '');

const API_ORIGIN =
  envOrigin || (__DEV__ ? `http://${getDevHost()}:${API_PORT}` : '');

if (!API_ORIGIN) {
  console.error(
    'EXPO_PUBLIC_API_URL is not set. Network requests will fail in this build.'
  );
}

if (__DEV__) {
  console.log('API origin:', API_ORIGIN);
}

// Names used across the app.
const API_BASE_URL = API_ORIGIN;
const API_URL = `${API_BASE_URL}/api`;
const PROPERTIES_API = `${API_URL}/properties`;

export { API_ORIGIN, API_BASE_URL, API_URL, PROPERTIES_API };

export default API_URL;
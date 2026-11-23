// src/services/pushNotifications.js
// Push setup for the DigitalOcean backend (token saved on User.pushToken).

import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import axios from 'axios';

import { API_BASE_URL } from '../config/api';
import { tokenStore } from './authApi';
import { getNotifications, IS_EXPO_GO } from './notificationsModule';

const authHeaders = async () => {
  try {
    const token = await tokenStore.getAccess();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
};

// Foreground behaviour. Runs once when this module loads (no-op in Expo Go).
(() => {
  const N = getNotifications();
  if (!N) return;
  N.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
})();

let registeredFor = null;
let currentToken = null;
let loggedExpoGo = false;

export async function registerForPushNotifications(userId) {
  if (!userId || registeredFor === String(userId)) return;

  if (IS_EXPO_GO) {
    // Screens call this often: say it once, not on every call.
    if (!loggedExpoGo) {
      loggedExpoGo = true;
      console.log('Push skipped: Expo Go on Android does not support it. Use a development build.');
    }
    return;
  }

  try {
    const N = getNotifications();
    if (!N) return;

    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('chat-messages', {
        name: 'Chat messages',
        importance: N.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#1B7089',
      });
    }

    if (!Device.isDevice) return;

    const { status: existing } = await N.getPermissionsAsync();
    let status = existing;
    if (existing !== 'granted') status = (await N.requestPermissionsAsync()).status;
    if (status !== 'granted') return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await N.getExpoPushTokenAsync(projectId ? { projectId } : undefined);

    await axios.post(
      `${API_BASE_URL}/api/notifications/register`,
      { token },
      { timeout: 15000, headers: await authHeaders() }
    );

    currentToken = token;
    registeredFor = String(userId);
  } catch (err) {
    console.warn('Push registration failed:', err?.message || err);
  }
}

// Call on logout (BEFORE the tokens are cleared).
export async function unregisterPushNotifications() {
  const token = currentToken;
  registeredFor = null;
  currentToken = null;
  if (!token) return;
  try {
    await axios.delete(`${API_BASE_URL}/api/notifications/remove`, {
      params: { token },
      timeout: 15000,
      headers: await authHeaders(),
    });
  } catch (err) {
    console.warn('Push unregister failed:', err?.message || err);
  }
}

export const resetPushRegistration = () => {
  registeredFor = null;
};

// Optional: open the right chat when a notification is tapped.
// In App.js: useEffect(() => attachNotificationNavigation(navigationRef), []);
export function attachNotificationNavigation(navigationRef) {
  const N = getNotifications();
  if (!N) return () => {};
  const sub = N.addNotificationResponseReceivedListener((response) => {
    const data = response?.notification?.request?.content?.data || {};
    if (data.chatRoomId && navigationRef?.isReady?.()) {
      navigationRef.navigate('ChatRooms', { chatRoomId: data.chatRoomId });
    }
  });
  return () => sub.remove();
}
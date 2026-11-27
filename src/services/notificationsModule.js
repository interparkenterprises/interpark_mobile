import { isRunningInExpoGo } from 'expo';

// The package entry point registers a remote push-token listener when loaded.
// Import local APIs individually so they remain available in Expo Go.
export { setNotificationHandler } from 'expo-notifications/build/NotificationsHandler';
export {
  addNotificationReceivedListener,
  addNotificationResponseReceivedListener,
  getLastNotificationResponse,
} from 'expo-notifications/build/NotificationsEmitter';
export { getPermissionsAsync, requestPermissionsAsync } from 'expo-notifications/build/NotificationPermissions';
export { AndroidImportance } from 'expo-notifications/build/NotificationChannelManager.types';
export { setNotificationChannelAsync } from 'expo-notifications/build/setNotificationChannelAsync';
export { scheduleNotificationAsync } from 'expo-notifications/build/scheduleNotificationAsync';
export { cancelScheduledNotificationAsync } from 'expo-notifications/build/cancelScheduledNotificationAsync';
export { cancelAllScheduledNotificationsAsync } from 'expo-notifications/build/cancelAllScheduledNotificationsAsync';
export { SchedulableTriggerInputTypes } from 'expo-notifications/build/Notifications.types';

export const IS_EXPO_GO = isRunningInExpoGo();

export async function getExpoPushTokenAsync(options) {
  if (IS_EXPO_GO) {
    throw new Error('Remote push notifications require a development or production build.');
  }
  return require('expo-notifications').getExpoPushTokenAsync(options);
}

// src/services/notificationsModule.js
//
// The ONLY place expo-notifications is loaded. In Expo Go (SDK 53+) merely
// importing it logs a red ERROR, so it is required lazily and never in Expo Go.
// Every other file must use getNotifications() instead of
//   import * as Notifications from 'expo-notifications'

import Constants, { ExecutionEnvironment } from 'expo-constants';

export const IS_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let Notifications = null;

// Returns the expo-notifications module, or null in Expo Go.
export const getNotifications = () => {
  if (IS_EXPO_GO) return null;
  if (!Notifications) Notifications = require('expo-notifications');
  return Notifications;
};
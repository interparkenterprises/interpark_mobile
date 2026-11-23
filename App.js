// App.js
import { enableScreens } from 'react-native-screens';
enableScreens();

import 'react-native-gesture-handler';
// Must come before anything that makes network calls: sets a default axios timeout
// so no request can hang forever and freeze the startup spinner.
import './src/services/axiosDefaults';

import React, { useEffect, useRef } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { Linking } from 'react-native';

import AppNavigator from './src/navigation/AppNavigator';
import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { SubscriptionProvider } from './src/contexts/SubscriptionContext';
import { API_BASE_URL } from './src/config/api';
// expo-notifications is NEVER imported directly: in Expo Go it logs a red ERROR.
// getNotifications() returns null there and the real module in development builds.
import { getNotifications } from './src/services/notificationsModule';
// Importing this also installs the foreground notification handler (once).
import { registerForPushNotifications } from './src/services/pushNotifications';

/*
 * Registers for push as soon as someone is signed in (and again if a different
 * account signs in). Renders nothing; it must sit inside <AuthProvider>.
 * All the work lives in services/pushNotifications (one place, no duplicates).
 */
function PushRegistrar() {
  const { user } = useAuth();

  useEffect(() => {
    if (user?.id) registerForPushNotifications(String(user.id));
  }, [user?.id]);

  return null;
}

// ------------------------------------------------------------
// OPEN THE RIGHT CHAT FROM A NOTIFICATION
// ------------------------------------------------------------

function openChatFromNotification(navigation, response) {
  const data = response?.notification?.request?.content?.data || {};
  if (data.type !== 'chat_message' || !data.chatRoomId || !navigation) return;

  // The server only sends chatRoomId, which is `${propertyId}_${agentLandlordId}_${clientId}`,
  // so the other ids are read from it when they are not in the payload.
  const [propertyId, agentFromRoom, clientFromRoom] = String(data.chatRoomId).split('_');

  navigation.navigate('ChatRooms', {
    chatRoomId: data.chatRoomId,
    propertyId: data.propertyId ?? propertyId,
    clientId: data.clientId ?? clientFromRoom,
    agentLandlordId: data.agentLandlordId ?? agentFromRoom,
  });
}

// ------------------------------------------------------------
// DEEP LINKING
// ------------------------------------------------------------

const linking = {
  prefixes: ['interpark://', API_BASE_URL].filter(Boolean),

  config: {
    screens: {
      ResetPassword: 'reset-password/:token',
    },
  },

  async getInitialURL() {
    const url = await Linking.getInitialURL();
    return url;
  },

  subscribe(listener) {
    const onReceiveURL = ({ url }) => listener(url);

    const subscription = Linking.addEventListener('url', onReceiveURL);

    return () => subscription?.remove?.();
  },
};

// ------------------------------------------------------------
// MAIN APP
// ------------------------------------------------------------

export default function App() {
  const navigationRef = useRef();
  const routeNameRef = useRef();

  useEffect(() => {
    const Notifications = getNotifications();
    if (!Notifications) return undefined; // Expo Go: nothing to listen to

    // Notification tap while the app is open or in the background
    const responseListener = Notifications.addNotificationResponseReceivedListener((response) =>
      openChatFromNotification(navigationRef.current, response)
    );

    return () => responseListener.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <PushRegistrar />
        {/*
          Sends signed-out users to login when they tap a contact action.
          IMPORTANT: replace 'Login' with the real route name in AppNavigator.
        */}
        <SubscriptionProvider onRequireLogin={() => navigationRef.current?.navigate('Login')}>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <NavigationContainer
              linking={linking}
              fallback={null}
              ref={navigationRef}
              onReady={async () => {
                routeNameRef.current = navigationRef.current?.getCurrentRoute()?.name;

                // The app was opened by tapping a notification while it was closed.
                const Notifications = getNotifications();
                if (Notifications) {
                  try {
                    const last = await Notifications.getLastNotificationResponseAsync();
                    openChatFromNotification(navigationRef.current, last);
                  } catch {
                    // Non-fatal
                  }
                }
              }}
              onStateChange={() => {
                routeNameRef.current = navigationRef.current?.getCurrentRoute()?.name;
              }}
            >
              <AppNavigator />
            </NavigationContainer>
          </GestureHandlerRootView>
        </SubscriptionProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
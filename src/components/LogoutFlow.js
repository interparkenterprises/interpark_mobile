// src/components/LogoutFlow.js
//
// Reusable "log out" flow for every screen that has a Log out button:
//
//   1. Asks "Are you sure?"  (Cancel / Log out)
//   2. On confirm, shows a full-screen "Logging you out…" overlay with a
//      spinner for a few seconds (nothing behind it can be tapped).
//   3. Calls AuthContext's logout(). AppNavigator then swaps the signed-in
//      stack for the AuthStack, which opens on GuestMode (see the note in
//      AppNavigator below).
//
// Usage in any screen:
//
//   import { useLogoutFlow } from '../components/LogoutFlow';
//
//   const { requestLogout, logoutOverlay } = useLogoutFlow();
//   ...
//   <TouchableOpacity onPress={requestLogout}>...Log out...</TouchableOpacity>
//   ...
//   {logoutOverlay}   // anywhere inside the screen's root <View>

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../contexts/AuthContext';

const C = {
  primary: '#1B7089',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  overlay: 'rgba(10,45,54,0.6)',
};

export function useLogoutFlow({ delayMs = 2500 } = {}) {
  const { logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const runLogout = useCallback(async () => {
    try {
      // AuthContext.logout() signs out of Firebase and clears the session data.
      if (typeof logout === 'function') await logout();
      // Success: AppNavigator swaps to the logged-out stack (which opens on
      // GuestMode) and this screen unmounts, so we deliberately do not touch
      // state here.
    } catch (err) {
      console.error('Logout failed:', err);
      setSigningOut(false);
      Alert.alert('Could not log out', 'Please check your connection and try again.');
    }
  }, [logout]);

  const requestLogout = useCallback(() => {
    if (signingOut) return;

    Alert.alert(
      'Log out?',
      'Are you sure you want to log out of Interpark?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log out',
          style: 'destructive',
          onPress: () => {
            setSigningOut(true);
            timerRef.current = setTimeout(runLogout, delayMs);
          },
        },
      ],
      { cancelable: true }
    );
  }, [signingOut, runLogout, delayMs]);

  const logoutOverlay = (
    <Modal
      visible={signingOut}
      transparent
      animationType="fade"
      statusBarTranslucent
      // Back button does nothing while signing out.
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ActivityIndicator size="large" color={C.primary} />
          <Text style={styles.title}>Logging you out…</Text>
          <Text style={styles.text}>Please wait a moment.</Text>
        </View>
      </View>
    </Modal>
  );

  return { requestLogout, logoutOverlay, signingOut };
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: C.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  card: {
    alignSelf: 'stretch',
    maxWidth: 320,
    paddingVertical: 28,
    paddingHorizontal: 24,
    borderRadius: 22,
    backgroundColor: C.surface,
    alignItems: 'center',
  },
  title: { marginTop: 18, fontSize: 18, fontWeight: '800', color: C.ink },
  text: { marginTop: 6, fontSize: 14, lineHeight: 20, color: C.body, textAlign: 'center' },
});

export default useLogoutFlow;
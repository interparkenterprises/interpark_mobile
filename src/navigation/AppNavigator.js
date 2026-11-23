// src/navigation/AppNavigator.js
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuth } from '../contexts/AuthContext';
import { getAccountKind } from '../utils/roles';

// Screens
import Onboarding from '../screens/Onboarding';
import Login from '../screens/Login';
import Register from '../screens/Register';
import ForgotPassword from '../screens/ForgotPassword';
import ResetPassword from '../screens/ResetPassword';
import AgentDashboard from '../screens/AgentDashboard';
import ClientDashboard from '../screens/ClientDashboard';
import PropertiesList from '../screens/PropertiesList';
import Preferences from '../screens/Preferences';
import ChatList from '../screens/ChatList';
import ChatRooms from '../screens/ChatRooms';
import Profile from '../screens/Profile';
import AgentProfile from '../screens/AgentProfile';
import UserProfile from '../screens/UserProfile';
import AgentDashboardScreen from '../screens/AgentDashboardScreen';
import MapPlace from '../screens/MapPlace';
import GuestMode from '../screens/GuestMode';
import AddProperty from '../screens/AddProperty';
import AIProcessingScreen from '../screens/AIProcessingScreen';
import PropertyDetails from '../screens/PropertyDetails';
import PropertyDetailsGuest from '../screens/PropertyDetailsGuest';
import NewsUpdatesScreen from '../screens/NewsUpdatesScreen';
import GuestNewsUpdates from '../screens/GuestNewsUpdates';
import CompleteAgentProfile from '../screens/CompleteAgentProfile';
import UpgradeAccount from '../screens/UpgradeAccount';
import ClientDashboardScreen from '../screens/ClientDashboardScreen';
import AgentNewsUpdates from '../screens/AgentNewsUpdates';

const Stack = createStackNavigator();

const BRAND = '#1B7089';
const BG = '#F6FAFB';
const INK = '#102A32';

// How long to wait for the user's role before offering a retry.
const ROLE_WAIT_MS = 8000;

// AsyncStorage key: set to '1' once the intro has been completed or skipped.
const ONBOARDING_KEY = 'hasSeenOnboarding';

// TESTING SWITCH. Set to true to show the intro on EVERY launch while you are
// logged out (it clears the saved flag at startup). Must be false in a release.
const REPLAY_ONBOARDING = false;

const chatRoomId = ({ params }) => (params?.chatRoomId ? String(params.chatRoomId) : undefined);

// One screen instance per viewed user, so opening a different profile never
// reuses (and keeps showing) the previous one.
const userProfileId = ({ params }) => (params?.userId ? String(params.userId) : undefined);

const LoadingScreen = () => (
  <View style={styles.center}>
    <ActivityIndicator size="large" color={BRAND} />
  </View>
);

/* Signed in, but the role could not be loaded (server unreachable / offline). */
const RoleProblemScreen = () => {
  const { checkAuthState, logout } = useAuth();
  return (
    <View style={styles.center}>
      <Text style={styles.problemTitle}>We could not load your account</Text>
      <Text style={styles.problemText}>Check your internet connection and try again.</Text>
      <TouchableOpacity
        style={styles.primaryBtn}
        onPress={checkAuthState}
        accessibilityRole="button"
        accessibilityLabel="Try again"
      >
        <Text style={styles.primaryBtnText}>Try again</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.linkBtn}
        onPress={logout}
        accessibilityRole="button"
        accessibilityLabel="Log out"
      >
        <Text style={styles.linkBtnText}>Log out</Text>
      </TouchableOpacity>
    </View>
  );
};

/*
 * Shown when the user is NOT logged in.
 *
 * IMPORTANT: do not register dashboard screens here, or React Navigation keeps
 * the user on them after logout. UserProfile is intentionally NOT registered
 * here: viewing other users' profiles requires a signed-in account.
 */
const AuthStack = () => (
  <Stack.Navigator initialRouteName="GuestMode" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="GuestMode" component={GuestMode} />
    <Stack.Screen name="Login" component={Login} />
    <Stack.Screen name="Register" component={Register} />
    <Stack.Screen name="ForgotPassword" component={ForgotPassword} />
    <Stack.Screen name="ResetPassword" component={ResetPassword} />
    <Stack.Screen name="MapPlace" component={MapPlace} />
    <Stack.Screen name="PropertyDetailsGuest" component={PropertyDetailsGuest} />
    <Stack.Screen name="PropertyDetails" component={PropertyDetails} />
    {/* Guest-only News screen (same route name, so GuestMode needs no change). */}
    <Stack.Screen
      name="NewsUpdates"
      component={GuestNewsUpdates}
      options={{ title: 'News Updates', headerShown: false }}
    />
  </Stack.Navigator>
);

/* Shown when the user IS logged in. Only the signed-in role's screens exist. */
const AppStack = () => {
  const { user, needsAgentProfile } = useAuth();
  const isClient = getAccountKind(user) === 'CLIENT';

  // Agents and landlords whose backend record is missing required details must
  // complete it first. Swapping the screen set makes React Navigation switch
  // automatically when the flag changes (no manual navigate needed).
  const mustCompleteProfile = !isClient && needsAgentProfile;

  if (mustCompleteProfile) {
    return (
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="CompleteAgentProfile" component={CompleteAgentProfile} />
      </Stack.Navigator>
    );
  }

  return (
    <Stack.Navigator
      initialRouteName={isClient ? 'ClientDashboard' : 'AgentDashboard'}
      screenOptions={{ headerShown: false }}
    >
      {/* Role dashboard (tabs live inside it) */}
      {isClient ? (
        <Stack.Screen name="ClientDashboard" component={ClientDashboard} />
      ) : (
        <Stack.Screen name="AgentDashboard" component={AgentDashboard} />
      )}

      {/* Client-only */}
      {isClient ? (
        <>
          <Stack.Screen name="Preferences" component={Preferences} />
          <Stack.Screen name="ClientDashboardScreen" component={ClientDashboardScreen} />
        </>
      ) : null}

      {/* Agent / landlord-only */}
      {!isClient ? (
        <>
          <Stack.Screen name="AddProperty" component={AddProperty} />
          <Stack.Screen name="AIProcessing" component={AIProcessingScreen} />
          <Stack.Screen name="AgentDashboardScreen" component={AgentDashboardScreen} />
          <Stack.Screen name="AgentProfile" component={AgentProfile} />
          {/* Agent / landlord News screen (PropertiesList opens it from the News tab). */}
          <Stack.Screen
            name="AgentNewsUpdates"
            component={AgentNewsUpdates}
            options={{ title: 'News Updates', headerShown: false }}
          />
        </>
      ) : null}

      {/* Shared */}
      <Stack.Screen name="PropertiesList" component={PropertiesList} />
      <Stack.Screen name="ChatList" component={ChatList} />
      <Stack.Screen name="ChatRooms" component={ChatRooms} getId={chatRoomId} />
      {/* Agents / landlords get AgentProfile under the "Profile" name too, so any
          screen that navigates to "Profile" lands on the right one. */}
      <Stack.Screen name="Profile" component={isClient ? Profile : AgentProfile} />
      {/* Another user's public profile (photo + details), opened from a listing. */}
      <Stack.Screen name="UserProfile" component={UserProfile} getId={userProfileId} />
      <Stack.Screen name="MapPlace" component={MapPlace} />
      <Stack.Screen name="PropertyDetails" component={PropertyDetails} />
      <Stack.Screen name="UpgradeAccount" component={UpgradeAccount} />
      {/* Signed-in client News screen (guests use GuestNewsUpdates in AuthStack). */}
      <Stack.Screen
        name="NewsUpdates"
        component={NewsUpdatesScreen}
        options={{ title: 'News Updates', headerShown: false }}
      />
    </Stack.Navigator>
  );
};

export default function AppNavigator() {
  const { isAuthenticated, isLoading, user, syncError, verifyAndRetrySync } = useAuth();
  const [roleWaitedTooLong, setRoleWaitedTooLong] = useState(false);
  const verifyPromptShownRef = useRef(false);

  // Onboarding flag. null = still reading storage, true / false = known.
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const readFlag = async () => {
      if (REPLAY_ONBOARDING) await AsyncStorage.removeItem(ONBOARDING_KEY);
      return AsyncStorage.getItem(ONBOARDING_KEY);
    };

    readFlag()
      .then((value) => {
        if (!cancelled) setHasSeenOnboarding(value === '1');
      })
      .catch(() => {
        // If storage fails, do not block the app behind the intro.
        if (!cancelled) setHasSeenOnboarding(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const finishOnboarding = useCallback(async () => {
    setHasSeenOnboarding(true);
    try {
      await AsyncStorage.setItem(ONBOARDING_KEY, '1');
    } catch {
      // Not critical: worst case the intro shows once more next launch.
    }
  }, []);

  // Don't wait forever if the role never resolves.
  const waitingForRole = isAuthenticated && !user?.role;
  useEffect(() => {
    if (!waitingForRole) {
      setRoleWaitedTooLong(false);
      return undefined;
    }
    const t = setTimeout(() => setRoleWaitedTooLong(true), ROLE_WAIT_MS);
    return () => clearTimeout(t);
  }, [waitingForRole]);

  // Ask once to verify the email when the backend says it must be verified.
  useEffect(() => {
    if (syncError !== 'email_not_verified') {
      verifyPromptShownRef.current = false;
      return;
    }
    if (verifyPromptShownRef.current) return;
    verifyPromptShownRef.current = true;

    Alert.alert(
      'Verify your email',
      'Please verify your email address to finish setting up your account, then tap "I have verified".',
      [
        { text: 'Later', style: 'cancel' },
        { text: 'I have verified', onPress: () => verifyAndRetrySync() },
      ]
    );
  }, [syncError, verifyAndRetrySync]);

  if (isLoading) return <LoadingScreen />;

  if (waitingForRole) {
    return roleWaitedTooLong ? <RoleProblemScreen /> : <LoadingScreen />;
  }

  // Signed-in users never see the intro.
  if (isAuthenticated) return <AppStack />;

  // Logged out: wait for the storage check, then show the intro once.
  if (hasSeenOnboarding === null) return <LoadingScreen />;
  if (!hasSeenOnboarding) {
    return (
      <Onboarding
        onFinish={finishOnboarding}
        onSkip={finishOnboarding}
        // To use your own photos, uncomment and fix the paths:
        // images={{
        //   welcome: require('../../assets/onboarding-house.jpg'),
        //   explore: require('../../assets/onboarding-living.jpg'),
        //   finish: require('../../assets/onboarding-map.jpg'),
        // }}
      />
    );
  }

  return <AuthStack />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: BG,
    paddingHorizontal: 32,
  },
  problemTitle: { fontSize: 18, fontWeight: '800', color: INK, textAlign: 'center' },
  problemText: { marginTop: 8, fontSize: 14.5, color: '#4A6670', textAlign: 'center' },
  primaryBtn: {
    marginTop: 20,
    paddingHorizontal: 28,
    height: 46,
    borderRadius: 12,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  linkBtn: { marginTop: 14, padding: 8 },
  linkBtnText: { color: INK, fontSize: 14.5, fontWeight: '600' },
});
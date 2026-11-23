// src/components/ProfileKit.js
//
// Shared building blocks for Profile (clients) and AgentProfile (agents and
// landlords): design tokens, helpers, hooks, UI pieces and the screen shell.
// Keeping them here means both screens always look and behave the same.
//
// AVATAR UPLOAD:
//  1. Every picked image is resized to 512x512 JPEG (quality 0.8) with
//     expo-image-manipulator before upload. Install once:
//       npx expo install expo-image-manipulator
//  2. Photo-library permission is requested first; if permanently denied the
//     user is offered "Open Settings".
//  3. One automatic retry for genuine network failures / timeouts only.
//  4. Friendly messages for 401 / 413 / 415 / 429 / 5xx / timeout.
//  5. FIX (photo not showing): the URL returned by the server is normalised
//     (relative path, localhost / LAN host, http -> https) and verified to
//     load before it replaces the local preview. If it does not load, the
//     photo you just picked stays on screen instead of a blank circle, and
//     the exact URL is logged so you can test it in a browser.
//  6. FIX: the cache-buster is applied to the displayed image as well, so a
//     replaced photo that keeps the same file name is never served stale.
//  The hook keeps the same { avatar, uploading, pick } contract, so neither
//  Profile screen changes.

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import axios from 'axios';

import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import * as authApi from '../services/authApi';

/* ------------------------------------------------------------------ */
/* DESIGN TOKENS (identical to PropertiesList.js / ProfileShell.js)     */
/* ------------------------------------------------------------------ */

export const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  accentSoft: '#E3FBFD',
  gold: '#C8972E',
  goldDark: '#9A6B0F',
  goldSoft: '#FBF3DF',
  info: '#2563EB',
  infoSoft: '#E8F0FE',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#12805C',
  successSoft: '#E4F6EF',
  whatsapp: '#128C7E',
  whatsappSoft: '#E4F6F3',
  overlay: 'rgba(10,45,54,0.55)',
};

export const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

export const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  android: { elevation: 4, shadowColor: '#0B2530' },
});

export const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

// Where the header / hardware back button returns to.
const HOME_ROUTE = 'PropertiesList';

const AVATAR_SIZE = 112;
const MAX_AVATAR_BYTES = 8 * 1024 * 1024;

// Never touch ImagePicker.MediaTypeOptions: merely reading it logs the deprecation warning.
const IMAGE_TYPES = ['images'];

const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MIME_BY_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
// Some Android pickers report these; they are JPEG.
const MIME_ALIASES = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg' };

// What we compress the avatar down to before uploading.
const AVATAR_MAX_EDGE = 512;
const AVATAR_COMPRESS = 0.8;

/* ------------------------------------------------------------------ */
/* HELPERS                                                             */
/* ------------------------------------------------------------------ */

export const safeText = (v) => (v === null || v === undefined ? '' : String(v));

/* First value that is not empty. */
export const firstFilled = (...values) => {
  const hit = values.find((v) => v !== undefined && v !== null && String(v).trim() !== '');
  return hit === undefined ? '' : String(hit).trim();
};

export const normalizePhone = (v) => safeText(v).replace(/[\s\-()]/g, '');
export const validatePhone = (v) => /^\+?[0-9]{7,15}$/.test(normalizePhone(v));

/* Same rule as the sign-up screen. */
export const validateUsername = (v) => /^[A-Za-z0-9._]{3,20}$/.test(v);

/* ISO string, timestamp or Date -> Date (or null). */
export const toDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const monthYear = (d) => {
  if (!d) return '';
  try {
    return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  } catch {
    return d.toDateString();
  }
};

/* ID numbers are only ever shown masked: ••••5678 */
export const maskId = (v) => {
  const s = safeText(v).trim();
  if (!s) return '';
  if (s.length <= 4) return s;
  return `${'•'.repeat(Math.min(s.length - 4, 6))}${s.slice(-4)}`;
};

const isRemoteUrl = (u) => /^https?:\/\//i.test(safeText(u));

/* Adds ?v=<n> to a remote URL so a replaced photo is never served from cache.
 * Local file:// and data: URIs are returned untouched. */
const withVersion = (url, v) =>
  !url || !v || !isRemoteUrl(url) ? url : `${url}${url.includes('?') ? '&' : '?'}v=${v}`;

/*
 * Makes whatever URL the server returns loadable from this device:
 *  - relative path ("/uploads/a.jpg")        -> API_BASE_URL + path
 *  - localhost / 127.0.0.1 / 10.0.2.2 host   -> API_BASE_URL host
 *  - http:// on the same host as an https API -> https:// (Android blocks cleartext)
 */
const resolveUrl = (url) => {
  let u = safeText(url).trim();
  if (!u || /^(data|file|content):/i.test(u)) return u;

  const base = safeText(API_BASE_URL).replace(/\/+$/, '');

  // Relative path -> absolute
  if (!/^https?:\/\//i.test(u)) {
    return `${base}${u.startsWith('/') ? '' : '/'}${u}`;
  }

  // Server built the URL from its own internal host
  u = u.replace(/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?/i, base);

  // http -> https when the API itself is https
  if (/^https:/i.test(base)) {
    const baseHost = base.replace(/^https?:\/\//i, '').toLowerCase();
    if (u.toLowerCase().startsWith(`http://${baseHost}`)) {
      u = `https://${u.slice(7)}`;
    }
  }
  return u;
};

/* The upload response may name the URL a few different ways. */
const extractAvatarUrl = (data) =>
  firstFilled(
    data?.avatar,
    data?.avatarUrl,
    data?.url,
    data?.user?.avatar,
    data?.profile?.avatar,
    data?.data?.avatar
  );

/* A URL the backend built from a missing value, e.g. ".../undefined". */
const isBadUrl = (u) => /\/(undefined|null)(\?.*)?$/i.test(safeText(u));

/*
 * Works out the real file type of a picked asset. Only used for the
 * pre-upload whitelist check; after compression we always send a JPEG we
 * produced ourselves.
 */
const describeAsset = (asset) => {
  const source = safeText(asset?.fileName || asset?.uri).split('?')[0];
  const ext = source.includes('.') ? source.split('.').pop().toLowerCase() : '';
  const declared = safeText(asset?.mimeType).toLowerCase();
  const type = MIME_ALIASES[declared] || declared || MIME_BY_EXT[ext] || 'image/jpeg';
  return { type };
};

/*
 * Resize to a 512 px JPEG. The picker's allowsEditing already crops to 1:1,
 * so this keeps proportions and caps the long edge. Also converts iOS HEIC
 * photos to JPEG, which most servers reject otherwise.
 * Returns a new asset-shaped object; falls back to the original if
 * manipulation fails (it is then still guarded by the 8 MB check).
 */
const prepareForUpload = async (asset) => {
  try {
    const result = await ImageManipulator.manipulateAsync(
      asset.uri,
      [{ resize: { width: AVATAR_MAX_EDGE, height: AVATAR_MAX_EDGE } }],
      { compress: AVATAR_COMPRESS, format: ImageManipulator.SaveFormat.JPEG }
    );
    return { ...asset, uri: result.uri, mimeType: 'image/jpeg', fileSize: undefined };
  } catch (error) {
    console.warn('Avatar: resize failed, sending original:', error?.message || error);
    return asset;
  }
};

/* ------------------------------------------------------------------ */
/* AUTHENTICATED REQUESTS                                              */
/* ------------------------------------------------------------------ */

/*
 * services/axiosSetup (installed by AuthContext) puts the Bearer token on every
 * call to our API and refreshes it on a 401, so no token handling is needed
 * here. Kept as a named export so existing screens do not change.
 */
export const authedRequest = (config) => axios(config);

/* ------------------------------------------------------------------ */
/* HOOKS                                                               */
/* ------------------------------------------------------------------ */

/* Hides the bottom tab bar (and every parent's) while the screen is focused. */
export function useHideTabBar() {
  const navigation = useNavigation();

  useLayoutEffect(() => {
    const targets = [navigation];
    let current = navigation.getParent();
    while (current) {
      targets.push(current);
      current = current.getParent();
    }

    const hide = () => targets.forEach((n) => n.setOptions({ tabBarStyle: { display: 'none' } }));
    const show = () => targets.forEach((n) => n.setOptions({ tabBarStyle: undefined }));

    hide();
    const unsubFocus = navigation.addListener('focus', hide);
    const unsubBlur = navigation.addListener('blur', show);

    return () => {
      unsubFocus();
      unsubBlur();
      show();
    };
  }, [navigation]);
}

/*
 * Navigate to a route by name, wherever it lives. Walks from this screen's
 * navigator up through every parent navigator until one has the route
 * registered. Returns true on success.
 */
export function useGoTo() {
  const navigation = useNavigation();

  return useCallback(
    (name, params) => {
      let nav = navigation;
      while (nav) {
        const names = nav.getState?.()?.routeNames || [];
        if (names.includes(name)) {
          nav.navigate(name, params);
          return true;
        }
        nav = nav.getParent();
      }
      console.warn(`ProfileKit: no route named "${name}" is registered above this screen.`);
      return false;
    },
    [navigation]
  );
}

/* Header / hardware back: always returns to Explore (PropertiesList). */
export function useGoHome() {
  const navigation = useNavigation();
  const goTo = useGoTo();

  return useCallback(() => {
    if (goTo(HOME_ROUTE)) return true;
    if (navigation.canGoBack()) {
      navigation.goBack();
      return true;
    }
    return false;
  }, [goTo, navigation]);
}

/*
 * Exit confirmation. On Android the hardware back button returns to Explore
 * and only asks to exit when there is nowhere to go. iOS cannot close an app
 * programmatically, so the returned handler is null there.
 */
export function useExitPrompt() {
  const goHome = useGoHome();

  const promptExit = useCallback(() => {
    Alert.alert(
      'Exit app',
      'Are you sure you want to exit?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Exit', style: 'destructive', onPress: () => BackHandler.exitApp() },
      ],
      { cancelable: true }
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!goHome()) promptExit();
        return true;
      });
      return () => sub.remove();
    }, [goHome, promptExit])
  );

  return Platform.OS === 'android' ? promptExit : null;
}

/* Email verification: resend with a cooldown, and a check against the server. */
export function useEmailVerification({ onVerified } = {}) {
  const { user, refreshUser, checkAuthState } = useAuth();
  const sync = refreshUser || checkAuthState;
  const [cooldown, setCooldown] = useState(0);
  const [checking, setChecking] = useState(false);

  const verified = !!user?.isConfirmed;

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  /* Quietly re-reads the user from the server. */
  const refresh = useCallback(async () => {
    try {
      await sync?.();
    } catch (error) {
      console.warn('Refresh failed:', error?.message || error);
    }
  }, [sync]);

  const resend = useCallback(async () => {
    if (!user?.email || cooldown > 0) return;
    if (typeof authApi.resendConfirmation !== 'function') {
      console.warn('ProfileKit: authApi.resendConfirmation is not exported.');
      Alert.alert('Could not send email', 'Please try again later.');
      return;
    }
    try {
      await authApi.resendConfirmation(user.email);
      setCooldown(60);
      Alert.alert('Email sent', `We sent a verification link to ${user.email}.`);
    } catch (error) {
      const status = error?.status ?? error?.response?.status;
      Alert.alert(
        'Could not send email',
        status === 429
          ? 'Too many attempts. Please wait a few minutes and try again.'
          : 'Please try again in a moment.'
      );
    }
  }, [user?.email, cooldown]);

  const check = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    try {
      const data = await authApi.fetchMe();
      if (data?.user?.isConfirmed) {
        try {
          await onVerified?.();
        } catch (error) {
          console.warn('Post-verification sync failed:', error?.message || error);
        }
      } else {
        Alert.alert(
          'Not verified yet',
          'Open the link in the email we sent you, then tap "I have verified" again.'
        );
      }
    } catch (error) {
      Alert.alert('Could not check', 'Check your connection and try again.');
    } finally {
      setChecking(false);
    }
  }, [checking, onVerified]);

  return { verified, cooldown, checking, resend, check, refresh };
}

/*
 * Profile photo: pick, compress, show instantly, upload, verify the saved
 * URL loads, sync the user, roll back on failure. Returns
 * { avatar, uploading, pick } (same shape the profile screens already use).
 *
 * The Bearer token is added (and refreshed on a 401) by services/axiosSetup.
 */
export function useAvatar(user) {
  const { checkAuthState, refreshUser } = useAuth();
  const sync = refreshUser || checkAuthState;

  const [override, setOverride] = useState(null); // local preview (file://) or a verified saved URL
  const [version, setVersion] = useState(0); // cache-buster after an upload
  const [brokenUrl, setBrokenUrl] = useState(null); // remote URL that failed to load
  const [uploading, setUploading] = useState(false);
  const busyRef = useRef(false); // ref (not state) so rapid taps cannot start two uploads

  const resolvedRemote = resolveUrl(firstFilled(user?.avatar));
  // A broken ".../undefined" URL saved earlier is treated as "no photo" (shows the initial).
  const remoteUrl = isBadUrl(resolvedRemote) ? '' : resolvedRemote;

  // A different account must never see the previous account's photo.
  useEffect(() => {
    setOverride(null);
    setVersion(0);
    setBrokenUrl(null);
  }, [user?.id]);

  // If the saved avatar later changes to something else (another device, a
  // refresh), stop showing our local copy. Deliberately not dependent on
  // `override`, or it would clear the preview the moment it is set.
  useEffect(() => {
    if (busyRef.current || !override || !remoteUrl) return;
    if (remoteUrl !== override) setOverride(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteUrl]);

  // Check the saved photo really loads; otherwise fall back to the initial.
  useEffect(() => {
    if (!remoteUrl) return undefined;
    let cancelled = false;
    Image.prefetch(withVersion(remoteUrl, version))
      .then(() => {
        if (!cancelled) setBrokenUrl(null);
      })
      .catch(() => {
        if (!cancelled) {
          console.warn('Avatar: saved photo does not load:', remoteUrl);
          setBrokenUrl(remoteUrl);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [remoteUrl, version]);

  const avatar = override
    ? withVersion(override, version)
    : remoteUrl && remoteUrl !== brokenUrl
      ? withVersion(remoteUrl, version)
      : null;

  /* ---------- friendly error messages ---------- */

  const messageForError = (error) => {
    const status = error?.response?.status;
    const code = error?.code;

    if (error?.response?.data?.error) return error.response.data.error;
    if (code === 'ECONNABORTED' || /timeout/i.test(error?.message || '')) {
      return 'The upload took too long. Check your connection and try again.';
    }
    if (!error?.response) {
      return 'Could not reach the server. Check your connection and try again.';
    }
    if (status === 401) return 'Your session expired. Please sign in again.';
    if (status === 413) return 'That photo is too large for the server. Try a different one.';
    if (status === 415) return 'That photo format is not supported. Try a JPEG or PNG.';
    if (status === 429) return 'Too many attempts. Please wait a minute and try again.';
    if (status >= 500) return 'Our server had a problem. Please try again in a moment.';
    return 'Could not upload your photo. Please try again.';
  };

  /* ---------- upload (with one network retry) ---------- */

  const uploadOnce = useCallback(
    async (asset) => {
      // After compression the file is always a JPEG we produced ourselves.
      const formData = new FormData();
      formData.append('avatar', {
        uri: asset.uri,
        type: 'image/jpeg',
        name: `avatar-${Date.now()}.jpg`,
      });

      const { data } = await authedRequest({
        method: 'post',
        url: `${API_BASE_URL}/api/auth/upload-avatar/${user.id}`,
        data: formData,
        headers: { 'Content-Type': 'multipart/form-data', Accept: 'application/json' },
        transformRequest: (body) => body, // send FormData untouched
        timeout: 60000,
      });

      const url = extractAvatarUrl(data);
      if (!url) {
        console.warn('Avatar: unexpected upload response:', data);
        throw new Error('The server did not return the new photo URL.');
      }
      return url;
    },
    [user?.id]
  );

  const upload = useCallback(
    async (asset) => {
      try {
        return await uploadOnce(asset);
      } catch (error) {
        // Retry once, only for genuine network failures / timeouts —
        // never for server rejections (401, 413, 415, …).
        const transient = !error?.response || error?.code === 'ECONNABORTED';
        if (!transient) throw error;
        console.warn('Avatar: transient upload failure, retrying once…');
        await new Promise((r) => setTimeout(r, 1500));
        return uploadOnce(asset);
      }
    },
    [uploadOnce]
  );

  /* ---------- pick ---------- */

  const pick = useCallback(async () => {
    if (busyRef.current) return;
    if (!user?.id) {
      Alert.alert('Not signed in', 'Sign in again to change your photo.');
      return;
    }

    /* 1. Permission (needed on Android < 13 and when never granted). */
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm?.granted) {
        if (perm?.canAskAgain === false) {
          Alert.alert(
            'Photo access needed',
            'Allow Interpark to access your photos in Settings to change your profile photo.',
            [
              { text: 'Not now', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() },
            ]
          );
        } else {
          Alert.alert(
            'Photo access needed',
            'We need access to your photos to change your profile photo.'
          );
        }
        return;
      }
    } catch (error) {
      console.warn('Avatar: permission check failed:', error?.message || error);
      // Keep going — the picker itself may still work (e.g. Android 13+).
    }

    /* 2. Pick + crop to a square. */
    let result;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: IMAGE_TYPES,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9, // high quality here; we compress ourselves below
      });
    } catch (error) {
      console.error('Image selection failed:', error);
      Alert.alert('Something went wrong', 'Could not open your photo library.');
      return;
    }
    if (result.canceled) return;

    const picked = result.assets?.[0];
    if (!picked?.uri) {
      Alert.alert('Invalid image', 'The selected image could not be read.');
      return;
    }
    if (!ALLOWED_AVATAR_TYPES.includes(describeAsset(picked).type)) {
      Alert.alert('Unsupported image', 'Choose a JPEG, PNG or WebP photo.');
      return;
    }
    if (picked.fileSize && picked.fileSize > MAX_AVATAR_BYTES * 2) {
      // Absurdly large originals are rejected up front; normal ones are shrunk below.
      Alert.alert('Image too large', 'Choose a smaller photo.');
      return;
    }

    /* 3. Compress + resize (also converts HEIC → JPEG). */
    let asset;
    try {
      asset = await prepareForUpload(picked);
    } catch {
      Alert.alert('Something went wrong', 'Could not prepare that photo. Try a different one.');
      return;
    }
    if (asset.fileSize && asset.fileSize > MAX_AVATAR_BYTES) {
      Alert.alert('Image too large', 'Choose a photo smaller than 8 MB.');
      return;
    }

    /* 4. Optimistic preview, upload, verify, roll back on failure. */
    const previousOverride = override;
    busyRef.current = true;
    setUploading(true);
    setOverride(asset.uri); // show the picked photo immediately

    try {
      const savedUrl = resolveUrl(await upload(asset));
      console.log('Avatar saved at:', savedUrl); // helpful if the photo ever fails to show
      if (isBadUrl(savedUrl)) {
        throw new Error('The server saved an invalid photo URL. Please contact support.');
      }

      const v = Date.now();
      setBrokenUrl(null);
      setVersion(v);

      // Only swap the local preview for the server copy once it is proven to
      // load. If it does not, the picked photo stays visible (no blank circle).
      let loads = true;
      try {
        await Image.prefetch(withVersion(savedUrl, v));
      } catch {
        loads = false;
        console.warn(
          'Avatar: uploaded, but the saved URL does not load. Open it in a browser to check the backend:',
          savedUrl
        );
      }
      if (loads) setOverride(savedUrl);

      // refreshUser never throws (it returns false), but guard anyway.
      try {
        await sync?.();
      } catch (error) {
        console.warn('Avatar: user sync failed:', error?.message || error);
      }
      Alert.alert('Photo updated', 'Your profile photo has been changed.');
    } catch (error) {
      console.error(
        'Avatar upload failed:',
        error?.response?.status,
        error?.response?.data || error?.message || error
      );
      setOverride(previousOverride); // roll back to the previous photo
      Alert.alert('Upload failed', messageForError(error));
    } finally {
      busyRef.current = false;
      setUploading(false);
    }
  }, [user?.id, upload, override, sync]);

  return { avatar, uploading, pick };
}

/* ------------------------------------------------------------------ */
/* UI PIECES                                                           */
/* ------------------------------------------------------------------ */

export const Section = ({ icon, title, hint, right, children }) => (
  <View style={[ui.section, SHADOW]}>
    <View style={ui.sectionHeader}>
      <View style={ui.sectionIcon}>
        <Ionicons name={icon} size={18} color={C.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={ui.sectionTitle}>{title}</Text>
        {hint ? <Text style={ui.sectionHint}>{hint}</Text> : null}
      </View>
      {right}
    </View>
    {children}
  </View>
);

export const Badge = ({ icon, label, tone = 'primary' }) => {
  const tones = {
    primary: { bg: C.primarySoft, fg: C.primary },
    success: { bg: C.successSoft, fg: C.success },
    warning: { bg: C.goldSoft, fg: C.goldDark },
    danger: { bg: C.dangerSoft, fg: C.danger },
  };
  const t = tones[tone] || tones.primary;
  return (
    <View style={[ui.badge, { backgroundColor: t.bg }]}>
      <Ionicons name={icon} size={12} color={t.fg} />
      <Text style={[ui.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
};

/* Read-only row: icon, label, value, optional trailing badge / lock. */
export const DetailRow = ({ icon, label, value, locked, badge, last }) => (
  <View style={[ui.detailRow, !last && ui.detailRowBorder]}>
    <View style={ui.detailIcon}>
      <Ionicons name={icon} size={17} color={C.primary} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={ui.detailLabel}>{label}</Text>
      <Text style={[ui.detailValue, !value && ui.detailEmpty]} numberOfLines={1}>
        {value || 'Not provided'}
      </Text>
    </View>
    {badge || null}
    {locked ? <Ionicons name="lock-closed" size={15} color={C.muted} /> : null}
  </View>
);

export const FormField = ({ label, icon, locked, note, error, ...inputProps }) => (
  <View style={ui.field}>
    <View style={ui.labelRow}>
      <Text style={ui.label}>{label}</Text>
      {locked ? (
        <View style={ui.lockedBadge}>
          <Ionicons name="lock-closed" size={11} color={C.muted} />
          <Text style={ui.lockedBadgeText}>Locked</Text>
        </View>
      ) : null}
    </View>
    <View style={[ui.inputBox, locked && ui.inputBoxLocked, !!error && ui.inputBoxError]}>
      <Ionicons name={icon} size={18} color={error ? C.danger : C.muted} />
      <TextInput
        style={ui.inputText}
        placeholderTextColor={C.muted}
        editable={!locked}
        autoCorrect={false}
        accessibilityLabel={label}
        {...inputProps}
      />
    </View>
    {error ? (
      <Text style={ui.fieldError}>{error}</Text>
    ) : note ? (
      <Text style={ui.fieldNote}>{note}</Text>
    ) : null}
  </View>
);

export const ActionRow = ({ icon, label, onPress, disabled, danger, loading, badgeCount, last }) => (
  <TouchableOpacity
    style={[ui.actionRow, !last && ui.actionRowBorder, disabled && ui.disabled]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <View style={[ui.actionIcon, danger && ui.actionIconDanger]}>
      <Ionicons name={icon} size={18} color={danger ? C.danger : C.primary} />
    </View>
    <Text style={[ui.actionLabel, danger && { color: C.danger }]}>{label}</Text>
    {badgeCount > 0 ? (
      <View style={ui.actionBadge}>
        <Text style={ui.actionBadgeText}>{badgeCount > 99 ? '99+' : badgeCount}</Text>
      </View>
    ) : null}
    {loading ? (
      <ActivityIndicator size="small" color={danger ? C.danger : C.primary} />
    ) : (
      <Ionicons name="chevron-forward" size={18} color={C.muted} />
    )}
  </TouchableOpacity>
);

/* "Go to" shortcuts. Each link: { icon, label, onPress, badgeCount? }. */
export const QuickLinks = ({ title = 'Quick links', links }) => (
  <Section icon="compass-outline" title={title}>
    {links.map((l, i) => (
      <ActionRow
        key={l.label}
        icon={l.icon}
        label={l.label}
        onPress={l.onPress}
        badgeCount={l.badgeCount}
        last={i === links.length - 1}
      />
    ))}
  </Section>
);

export const PrimaryButton = ({ icon, label, busyLabel, busy, onPress, disabled }) => (
  <TouchableOpacity
    style={[ui.primaryButton, (busy || disabled) && ui.disabled]}
    onPress={onPress}
    disabled={busy || disabled}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ busy: !!busy, disabled: !!(busy || disabled) }}
  >
    {busy ? (
      <View style={ui.rowCenter}>
        <ActivityIndicator size="small" color="#fff" />
        <Text style={ui.primaryButtonText}>{busyLabel || 'Please wait…'}</Text>
      </View>
    ) : (
      <>
        {icon ? <Ionicons name={icon} size={18} color="#fff" /> : null}
        <Text style={ui.primaryButtonText}>{label}</Text>
      </>
    )}
  </TouchableOpacity>
);

export const SecondaryButton = ({ label, onPress, disabled }) => (
  <TouchableOpacity
    style={[ui.cancelButton, disabled && ui.disabled]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Text style={ui.cancelButtonText}>{label}</Text>
  </TouchableOpacity>
);

export const EditChip = ({ onPress }) => (
  <TouchableOpacity
    style={ui.editChip}
    onPress={onPress}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityLabel="Edit details"
  >
    <Ionicons name="create-outline" size={15} color={C.primary} />
    <Text style={ui.editChipText}>Edit</Text>
  </TouchableOpacity>
);

/* Circular photo with a camera button. Falls back to the initial if the image fails. */
export const AvatarPicker = ({ uri, initial, uploading, onPress }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [uri]);

  return (
    <View style={ui.avatarWrap}>
      {uri && !failed ? (
        <Image source={{ uri }} style={ui.avatar} onError={() => setFailed(true)} />
      ) : (
        <View style={[ui.avatar, ui.avatarFallback]}>
          <Text style={ui.avatarInitial}>{initial}</Text>
        </View>
      )}
      {uploading ? (
        <View style={ui.avatarOverlay}>
          <ActivityIndicator size="small" color="#fff" />
        </View>
      ) : null}
      <TouchableOpacity
        style={ui.cameraBadge}
        onPress={onPress}
        disabled={uploading}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Change profile photo"
      >
        <Ionicons name="camera" size={16} color="#fff" />
      </TouchableOpacity>
    </View>
  );
};

export const VerifyCard = ({ email, message, cooldown, checking, onResend, onCheck }) => (
  <View style={ui.verifyCard}>
    <View style={ui.verifyTop}>
      <Ionicons name="mail-unread-outline" size={20} color={C.goldDark} />
      <View style={{ flex: 1 }}>
        <Text style={ui.verifyTitle}>Verify your email</Text>
        <Text style={ui.verifyText}>{message || `Confirm ${email} to secure your account.`}</Text>
      </View>
    </View>
    <View style={ui.verifyActions}>
      <TouchableOpacity
        style={[ui.verifyPrimary, cooldown > 0 && ui.disabled]}
        onPress={onResend}
        disabled={cooldown > 0}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Resend verification email"
      >
        <Text style={ui.verifyPrimaryText}>
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend email'}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[ui.verifySecondary, checking && ui.disabled]}
        onPress={onCheck}
        disabled={checking}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="I have verified my email"
      >
        {checking ? (
          <ActivityIndicator size="small" color={C.primary} />
        ) : (
          <Text style={ui.verifySecondaryText}>I have verified</Text>
        )}
      </TouchableOpacity>
    </View>
  </View>
);

/* ------------------------------------------------------------------ */
/* SCREEN SHELL                                                        */
/* ------------------------------------------------------------------ */

/*
 * Header, status bar, keyboard handling and scrolling in one place.
 * - The header uses the real safe-area inset, so it never sits under the
 *   clock or notch.
 * - The bottom tab bar is hidden while the screen is focused.
 * - The scroll content clears the gesture bar / system navigation.
 */
export function ProfileScreen({
  title,
  subtitle,
  headerRight,
  refreshing = false,
  onRefresh,
  overlay,
  children,
}) {
  const insets = useSafeAreaInsets();
  const goHome = useGoHome();
  useHideTabBar();

  return (
    <View style={ui.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <View style={[ui.header, { paddingTop: insets.top + SPACE.md }]}>
        <TouchableOpacity
          style={ui.headerButton}
          onPress={goHome}
          activeOpacity={0.8}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Back to Explore"
        >
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={ui.headerText}>
          <Text style={ui.headerTitle}>{title}</Text>
          {subtitle ? <Text style={ui.headerSubtitle}>{subtitle}</Text> : null}
        </View>
        {headerRight || null}
      </View>

      <KeyboardAvoidingView
        style={ui.content}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            ui.scroll,
            {
              paddingBottom: SPACE.xxl + insets.bottom,
              paddingLeft: SPACE.lg + insets.left,
              paddingRight: SPACE.lg + insets.right,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={C.primary}
                colors={[C.primary]}
              />
            ) : undefined
          }
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>

      {overlay}
    </View>
  );
}

export const ProfileLoading = () => (
  <View style={ui.loadingBox}>
    <ActivityIndicator size="large" color={C.primary} />
    <Text style={ui.loadingText}>Loading your profile…</Text>
  </View>
);

/* ------------------------------------------------------------------ */
/* SHARED STYLES                                                       */
/* ------------------------------------------------------------------ */

export const ui = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.primary },
  content: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingTop: SPACE.lg },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  disabled: { opacity: 0.5 },

  /* Header */
  header: {
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.lg + 2,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, marginLeft: SPACE.md },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#fff' },
  headerSubtitle: { marginTop: 2, fontSize: 13, color: 'rgba(255,255,255,0.75)' },

  /* Loading */
  loadingBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 80, gap: SPACE.md },
  loadingText: { fontSize: 14, fontWeight: '600', color: C.body },

  /* Identity */
  identityCard: {
    alignItems: 'center',
    padding: SPACE.xl,
    marginBottom: SPACE.md + 2,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  avatarWrap: { width: AVATAR_SIZE, height: AVATAR_SIZE, marginBottom: SPACE.md },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: 3,
    borderColor: C.primarySoft,
    backgroundColor: C.primarySoft,
  },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: 42, fontWeight: '700', color: C.primary },
  avatarOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: 'rgba(10,25,24,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primary,
    borderWidth: 3,
    borderColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 20, fontWeight: '700', color: C.ink, maxWidth: '100%' },
  subLine: { marginTop: 2, fontSize: 13.5, fontWeight: '600', color: C.body, maxWidth: '100%' },
  email: { marginTop: 3, fontSize: 13.5, color: C.muted, maxWidth: '100%' },
  badgeRow: {
    marginTop: SPACE.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
  },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  since: { marginTop: SPACE.md, fontSize: 12, color: C.muted },

  /* Verify */
  verifyCard: {
    padding: SPACE.lg,
    marginBottom: SPACE.md + 2,
    borderRadius: R.lg,
    backgroundColor: C.goldSoft,
    borderWidth: 1,
    borderColor: '#F0DDB0',
  },
  verifyTop: { flexDirection: 'row', gap: SPACE.md },
  verifyTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  verifyText: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: C.body },
  verifyActions: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.md },
  verifyPrimary: {
    flex: 1,
    height: 42,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifyPrimaryText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  verifySecondary: {
    flex: 1,
    height: 42,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifySecondaryText: { color: C.primary, fontSize: 13.5, fontWeight: '700' },

  /* Sections */
  section: {
    padding: SPACE.lg,
    marginBottom: SPACE.md + 2,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  sectionHint: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: C.muted },
  editChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  editChipText: { fontSize: 13, fontWeight: '700', color: C.primary },

  /* Detail rows */
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingVertical: SPACE.md },
  detailRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  detailIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLabel: { fontSize: 12, fontWeight: '600', color: C.muted },
  detailValue: { marginTop: 2, fontSize: 15, fontWeight: '600', color: C.ink },
  detailEmpty: { color: C.muted, fontWeight: '500', fontStyle: 'italic' },

  /* Form */
  field: { marginTop: SPACE.lg },
  labelRow: {
    marginBottom: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: { fontSize: 13.5, fontWeight: '600', color: C.ink },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: R.pill,
    backgroundColor: C.bg,
  },
  lockedBadgeText: { fontSize: 10.5, fontWeight: '700', color: C.muted },
  inputBox: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: SPACE.md + 2,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.surface,
  },
  inputBoxLocked: { backgroundColor: C.bg },
  inputBoxError: { borderColor: C.danger, backgroundColor: '#FFF8F7' },
  inputText: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 0 },
  fieldNote: { marginTop: 6, fontSize: 12, lineHeight: 17, color: C.muted },
  fieldError: { marginTop: 6, fontSize: 12.5, fontWeight: '600', color: C.danger },

  editActions: { marginTop: SPACE.xl, gap: SPACE.sm },
  primaryButton: {
    marginTop: SPACE.md + 2,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    borderRadius: R.md,
    backgroundColor: C.primary,
  },
  primaryButtonText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
  cancelButton: {
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: { fontSize: 14.5, fontWeight: '700', color: C.body },

  /* Action rows */
  actionRow: {
    marginTop: SPACE.sm,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  actionRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: R.sm,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconDanger: { backgroundColor: C.dangerSoft },
  actionLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink },
  actionBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
});
/**
 * src/screens/Profile.js  (clients / tenants)
 *
 * Facebook-style "My Account" screen:
 *   - edge-to-edge cover photo with a floating back button
 *   - rounded white sheet with a large overlapping avatar and name
 *   - full-width "Upgrade account" button
 *   - filter chips (All / Mode / Settings)
 *   - "Personal details" with inline editing
 *
 * File layout
 *   1. Imports
 *   2. Configuration and design tokens
 *   3. Cover file helpers
 *   4. Hooks (cover photo, profile editor, navigation)
 *   5. Presentational components
 *   6. Screen
 *   7. Styles
 */

/* ===========================================================================
 * 1. IMPORTS
 * ========================================================================= */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
// SDK 54+: the classic API lives in 'expo-file-system/legacy'.
// On SDK 53 or older, change this to: import * as FileSystem from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { useLogoutFlow } from '../components/LogoutFlow';
import {
  ActionRow,
  Block,
  Button,
  C,
  Field,
  SPACE,
  SUPPORT_EMAIL,
  SkeletonProfile,
  Tag,
  prettyPhone,
  styles as shellStyles,
} from '../components/ProfileShell';
import {
  authedRequest,
  firstFilled,
  monthYear,
  normalizePhone,
  safeText,
  toDate,
  useAvatar,
  useEmailVerification,
  useExitPrompt,
  validatePhone,
  validateUsername,
} from '../components/ProfileKit';

/* ===========================================================================
 * 2. CONFIGURATION AND DESIGN TOKENS
 * ========================================================================= */

/**
 * Cover photo API.
 *   POST   multipart/form-data, field "cover" -> uploads / replaces the cover
 *   DELETE                                    -> removes it
 * The upload response may return { url } | { coverPhoto } | { user: { coverPhoto } }.
 * Change `endpoint` if the backend uses another route. Until the backend
 * supports it, the chosen photo is still kept on this device.
 */
const COVER = Object.freeze({
  ASPECT: [16, 10],
  HEIGHT: 190, // visible height below the status bar
  QUALITY: 0.8,
  UPLOAD_TIMEOUT_MS: 60000,
  DELETE_TIMEOUT_MS: 20000,
  STORAGE_KEY: 'interpark_cover_photo',
  endpoint: (userId) => `${API_BASE_URL}/api/auth/client-profile/${userId}/cover`,
});

const PROFILE_ENDPOINT = (userId) => `${API_BASE_URL}/api/auth/client-profile/${userId}`;
const REQUEST_TIMEOUT_MS = 15000;

const HOME_ROUTE = 'PropertiesList';
const AVATAR_SIZE = 120;
const SHEET_OVERLAP = 28;

/** Primary route names, with fallbacks tried in order when a name is not registered. */
const ROUTES = Object.freeze({
  register: 'UpgradeAccount',
});
const ROUTE_FALLBACKS = Object.freeze({
  register: ['Upgrade', 'BecomeAgent', 'Register', 'RegisterScreen'],
});

const TABS = Object.freeze([
  { key: 'all', label: 'All' },
  { key: 'mode', label: 'Mode' },
  { key: 'settings', label: 'Settings' },
]);

/* Same values as PropertiesList / ClientDashboardScreen; fallbacks cover any
   token missing from the shared theme. */
const COLORS = Object.freeze({
  primary: C.primary,
  primarySoft: C.primarySoft,
  success: C.success,
  ink: C.ink || '#102A32',
  body: C.body || '#456069',
  line: C.line || '#E4EDEF',
  surface: C.surface || '#FFFFFF',
  background: C.bg || '#F4F8F9',
  muted: C.muted || '#6B8590',
  info: C.info || '#2563EB',
  infoSoft: C.infoSoft || '#E8F0FE',
  gold: C.goldDark || '#9A6B0F',
  goldSoft: C.goldSoft || '#FBF3DF',
  danger: C.danger || '#B42318',
  dangerSoft: C.dangerSoft || '#FDECEA',
  white: '#FFFFFF',
  overlay: 'rgba(0,0,0,0.38)',
});

const RADIUS = Object.freeze({ sm: 8, md: 12, lg: 16, xl: 22, sheet: 28, pill: 999 });

const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

/* ===========================================================================
 * 3. COVER FILE HELPERS
 * Image-picker URIs live in the cache, which the OS may clear at any time, so
 * the chosen photo is copied into the app's document directory.
 * ========================================================================= */

const COVER_FILE_PREFIX = 'cover-';

const isManagedCoverFile = (uri) =>
  typeof uri === 'string' &&
  Boolean(FileSystem.documentDirectory) &&
  uri.startsWith(`${FileSystem.documentDirectory}${COVER_FILE_PREFIX}`);

/** Copies a picked image into permanent storage. Falls back to the original URI. */
async function persistCover(uri, userId) {
  try {
    const destination = `${FileSystem.documentDirectory}${COVER_FILE_PREFIX}${userId}-${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: uri, to: destination });
    return destination;
  } catch (error) {
    console.warn('[Profile] Could not persist cover photo:', error?.message || error);
    return uri;
  }
}

/** Deletes a cover file created here. Remote and foreign URIs are ignored. */
async function deleteCoverFile(uri) {
  if (!isManagedCoverFile(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    /* best effort */
  }
}

/** Resolves true when a stored cover can still be displayed. */
async function coverIsAvailable(uri) {
  if (!uri) return false;
  if (/^https?:\/\//i.test(uri)) return true;
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return Boolean(info?.exists);
  } catch {
    return false;
  }
}

const coverStorageKey = (userId) => `${COVER.STORAGE_KEY}:${userId}`;

const extractHostedUrl = (data) => data?.url || data?.coverPhoto || data?.user?.coverPhoto || null;

/* ===========================================================================
 * 4. HOOKS
 * ========================================================================= */

/**
 * Manages the profile cover photo: restore, pick, upload and remove.
 * The photo shows immediately from device storage and is replaced by the hosted
 * URL once the server accepts it, so the UI also works when the upload fails.
 */
function useCoverPhoto(user, refreshUser) {
  const userId = user?.id;

  const [localUri, setLocalUri] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const localRef = useRef(null);

  const remoteUri = firstFilled(user?.coverPhoto, user?.coverImage, user?.coverUrl, user?.cover);
  const coverUri = loadFailed ? null : localUri || remoteUri || null;

  const applyLocal = useCallback((value) => {
    localRef.current = value;
    setLocalUri(value);
  }, []);

  // A new source always gets a fresh chance to load.
  useEffect(() => {
    setLoadFailed(false);
  }, [localUri, remoteUri]);

  // Restore the cover stored on this device.
  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;

    (async () => {
      try {
        const stored = await AsyncStorage.getItem(coverStorageKey(userId));
        if (cancelled) return;

        if (stored && (await coverIsAvailable(stored))) {
          applyLocal(stored);
        } else {
          if (stored) AsyncStorage.removeItem(coverStorageKey(userId)).catch(() => {});
          applyLocal(null);
        }
      } catch {
        if (!cancelled) applyLocal(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, applyLocal]);

  const upload = useCallback(async () => {
    if (!userId || uploading) return;

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Allow photo access to choose a cover photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions?.Images ?? ['images'],
        allowsEditing: true,
        aspect: COVER.ASPECT,
        quality: COVER.QUALITY,
      });
      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];
      const previous = localRef.current;
      const saved = await persistCover(asset.uri, userId);

      applyLocal(saved);
      AsyncStorage.setItem(coverStorageKey(userId), saved).catch(() => {});
      if (previous && previous !== saved) deleteCoverFile(previous);

      setUploading(true);
      try {
        const extension = (asset.uri.split('?')[0].split('.').pop() || 'jpg').toLowerCase();
        const body = new FormData();
        body.append('cover', {
          uri: saved,
          name: `cover-${userId}.${extension}`,
          type: asset.mimeType || `image/${extension === 'jpg' ? 'jpeg' : extension}`,
        });

        const response = await authedRequest({
          method: 'post',
          url: COVER.endpoint(userId),
          data: body,
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: COVER.UPLOAD_TIMEOUT_MS,
        });

        const hosted = extractHostedUrl(response?.data);
        if (hosted) {
          applyLocal(hosted);
          AsyncStorage.setItem(coverStorageKey(userId), hosted).catch(() => {});
          deleteCoverFile(saved);
        }
        await refreshUser();
      } catch (error) {
        console.warn('[Profile] Cover upload failed:', error?.response?.data || error?.message || error);
        Alert.alert(
          'Saved on this device only',
          'We could not upload your cover photo to your account, so it is only visible on this device for now.'
        );
      } finally {
        setUploading(false);
      }
    } catch (error) {
      console.warn('[Profile] Cover picker failed:', error?.message || error);
      Alert.alert('Could not open photos', 'Please try again.');
    }
  }, [userId, uploading, applyLocal, refreshUser]);

  const remove = useCallback(async () => {
    if (!userId) return;

    const previous = localRef.current;
    applyLocal(null);
    AsyncStorage.removeItem(coverStorageKey(userId)).catch(() => {});
    deleteCoverFile(previous);

    try {
      await authedRequest({ method: 'delete', url: COVER.endpoint(userId), timeout: COVER.DELETE_TIMEOUT_MS });
      await refreshUser();
    } catch (error) {
      console.warn('[Profile] Cover removal failed:', error?.response?.data || error?.message || error);
    }
  }, [userId, applyLocal, refreshUser]);

  /** Opens the add flow, or the change / remove menu when a cover already exists. */
  const openMenu = useCallback(() => {
    if (!coverUri) {
      upload();
      return;
    }
    Alert.alert('Cover photo', undefined, [
      { text: 'Choose new photo', onPress: upload },
      { text: 'Remove cover photo', style: 'destructive', onPress: remove },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [coverUri, upload, remove]);

  const handleImageError = useCallback(() => setLoadFailed(true), []);

  return { coverUri, uploading, openMenu, handleImageError };
}

const EMPTY_FORM = Object.freeze({ username: '', phoneNumber: '' });

/** Edit / validate / save flow for the account details. */
function useProfileEditor({ user, profile, refreshUser, resyncAccount }) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});

  const isDirty =
    form.username.trim() !== profile.username ||
    normalizePhone(form.phoneNumber) !== normalizePhone(profile.phone);

  const closeEditor = useCallback(() => {
    setIsEditing(false);
    Keyboard.dismiss();
  }, []);

  const setField = useCallback(
    (key) => (value) => {
      setForm((previous) => ({ ...previous, [key]: value }));
      setErrors((previous) => (previous[key] ? { ...previous, [key]: undefined } : previous));
    },
    []
  );

  const startEdit = useCallback(() => {
    setForm({ username: profile.username, phoneNumber: profile.phone });
    setErrors({});
    setIsEditing(true);
  }, [profile.username, profile.phone]);

  const cancelEdit = useCallback(() => {
    if (!isDirty) {
      closeEditor();
      return;
    }
    Alert.alert('Discard changes?', 'Your edits have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: closeEditor },
    ]);
  }, [isDirty, closeEditor]);

  // Android back cancels editing first, then leaves the screen.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!isEditing) return false;
        cancelEdit();
        return true;
      });
      return () => subscription.remove();
    }, [isEditing, cancelEdit])
  );

  const validate = useCallback(() => {
    const found = {};
    const name = form.username.trim();

    if (!name) {
      found.username = 'Enter a username.';
    } else if (name !== profile.username && !validateUsername(name)) {
      // The sign-up rule only applies when the name changes, so older accounts can still update their phone.
      found.username = 'Use 3 to 20 letters, numbers, dots or underscores.';
    }

    if (!validatePhone(form.phoneNumber)) {
      found.phoneNumber = 'Enter a valid phone number, e.g. +254 712 345 678.';
    }
    return found;
  }, [form, profile.username]);

  const save = useCallback(async () => {
    if (isSaving) return;

    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;

    if (!user?.id) {
      Alert.alert('Session expired', 'Please sign in again to save your changes.');
      return;
    }

    setIsSaving(true);
    try {
      const username = form.username.trim();
      const phoneNumber = normalizePhone(form.phoneNumber);

      const send = () =>
        authedRequest({
          method: 'put',
          url: PROFILE_ENDPOINT(user.id),
          data: { username, phoneNumber },
          timeout: REQUEST_TIMEOUT_MS,
        });

      try {
        await send();
      } catch (firstError) {
        // A JSON 404 means the server has no row for this account yet: sync it
        // once and retry. An HTML 404 ("Cannot PUT ...") means the route itself
        // does not exist on the server, so retrying cannot help.
        const body = firstError?.response?.data;
        const isJson404 = firstError?.response?.status === 404 && body && typeof body === 'object';
        if (!isJson404 || !resyncAccount) throw firstError;
        await resyncAccount();
        await send();
      }
      await AsyncStorage.multiSet([
        ['username', username],
        ['userPhoneNumber', phoneNumber],
      ]).catch(() => {});

      await refreshUser();
      closeEditor();
      Alert.alert('Profile updated', 'Your account details have been saved.');
    } catch (error) {
      const status = error?.response?.status;
      console.warn(
        '[Profile] Update failed:',
        status,
        PROFILE_ENDPOINT(user.id),
        error?.response?.data || error?.message
      );
      Alert.alert(
        'Changes not saved',
        error?.response?.data?.error ||
          (status === 404
            ? 'Saving your profile is not available on the server yet. Please try again later.'
            : 'We could not save your details. Check your connection and try again.')
      );
    } finally {
      setIsSaving(false);
    }
  }, [isSaving, validate, user?.id, form, refreshUser, resyncAccount, closeEditor]);

  return { isEditing, isSaving, isDirty, form, errors, setField, startEdit, cancelEdit, save };
}

/**
 * Navigation actions for the screen. Route names are resolved against the
 * current navigator and all of its parents, so the screen works wherever it is mounted.
 */
function useProfileNavigation() {
  const navigation = useNavigation();

  const navigateTo = useCallback(
    (key, params) => {
      const navigators = [];
      let current = navigation;
      while (current) {
        navigators.push(current);
        current = current.getParent();
      }

      const names = [ROUTES[key], ...(ROUTE_FALLBACKS[key] || [])];
      for (const name of names) {
        for (const navigator of navigators) {
          const registered = navigator.getState?.()?.routeNames || [];
          if (registered.includes(name)) {
            navigator.navigate(name, params);
            return true;
          }
        }
      }

      console.warn(`[Profile] No route found for "${key}" (tried ${names.join(', ')})`);
      return false;
    },
    [navigation]
  );

  /** Goes back, or to the home screen when there is nothing to go back to. */
  const goBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    try {
      navigation.navigate(HOME_ROUTE);
    } catch (error) {
      console.warn('[Profile] Could not leave the screen:', error?.message || error);
    }
  }, [navigation]);

  /** Sends the hunter to the in-app upgrade screen: no logout, no re-registration. */
  const openUpgrade = useCallback(() => {
    if (!navigateTo('register')) {
      Alert.alert(
        'Become an agent or landlord',
        'The upgrade screen could not be opened right now. Please try again.'
      );
    }
  }, [navigateTo]);

  const openSupport = useCallback(async () => {
    try {
      await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Interpark%20Support`);
    } catch {
      Alert.alert('Unable to open mail', `Please email us at ${SUPPORT_EMAIL}.`);
    }
  }, []);

  return { goBack, openUpgrade, openSupport };
}

/* ===========================================================================
 * 5. PRESENTATIONAL COMPONENTS
 * ========================================================================= */

/** Round translucent button that floats over the cover photo. */
function CoverIconButton({ icon, label, onPress, light, style }) {
  return (
    <TouchableOpacity
      style={[ui.coverIconButton, light && ui.coverIconButtonLight, style]}
      onPress={onPress}
      activeOpacity={0.8}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={22} color={light ? COLORS.ink : COLORS.white} />
    </TouchableOpacity>
  );
}

/** Edge-to-edge cover with a back button and the change-cover camera. */
function CoverHeader({
  topInset,
  coverUri,
  uploading,
  onBack,
  onEditCover,
  onImageError,
}) {
  return (
    <View style={[ui.cover, { height: COVER.HEIGHT + topInset + SHEET_OVERLAP }]}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={0.95}
        onPress={onEditCover}
        disabled={uploading}
        accessibilityRole="button"
        accessibilityLabel={coverUri ? 'Change cover photo' : 'Add cover photo'}
      >
        {coverUri ? (
          <Image
            source={{ uri: coverUri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onError={onImageError}
          />
        ) : (
          <>
            <View style={ui.coverCircleA} />
            <View style={ui.coverCircleB} />
            <View style={[ui.coverEmpty, { paddingTop: topInset }]}>
              <Ionicons name="image-outline" size={24} color="rgba(255,255,255,0.9)" />
              <Text style={ui.coverEmptyText}>Add a cover photo</Text>
            </View>
          </>
        )}
      </TouchableOpacity>

      {uploading ? (
        <View style={ui.coverBusy} pointerEvents="none">
          <ActivityIndicator color={COLORS.white} />
        </View>
      ) : null}

      <View style={[ui.coverTopBar, { top: topInset + 8 }]} pointerEvents="box-none">
        <CoverIconButton icon="arrow-back" label="Go back" onPress={onBack} />
      </View>

      <CoverIconButton
        light
        icon="camera"
        label={coverUri ? 'Edit cover photo' : 'Add cover photo'}
        onPress={onEditCover}
        style={ui.coverCameraButton}
      />
    </View>
  );
}

/** Large overlapping avatar next to the name, verified badge and role badge. */
function IdentityRow({ name, avatarUri, avatarUploading, onPickAvatar, verified, roleLabel, roleIcon }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();

  return (
    <View style={ui.identityRow}>
      <TouchableOpacity
        style={ui.avatarWrap}
        onPress={onPickAvatar}
        disabled={avatarUploading}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Change profile photo"
      >
        {avatarUri ? (
          <Image source={{ uri: avatarUri }} style={ui.avatar} />
        ) : (
          <View style={[ui.avatar, ui.avatarFallback]}>
            <Text style={ui.avatarInitial}>{initial}</Text>
          </View>
        )}
        {avatarUploading ? (
          <View style={ui.avatarBusy}>
            <ActivityIndicator color={COLORS.white} />
          </View>
        ) : null}
        <View style={ui.cameraBadge}>
          <Ionicons name="camera" size={16} color={COLORS.ink} />
        </View>
      </TouchableOpacity>

      <View style={ui.identityInfo}>
        <View style={ui.nameRow}>
          <Text style={ui.profileName} numberOfLines={2} accessibilityRole="header">
            {name || 'Your name'}
          </Text>
          {verified ? (
            <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} style={ui.verifiedIcon} />
          ) : null}
        </View>
        {roleLabel ? (
          <View style={ui.rolePill}>
            <Ionicons name={roleIcon} size={12} color={COLORS.primary} />
            <Text style={ui.rolePillText} numberOfLines={1}>
              {roleLabel}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Email line under the identity row. */
function RoleLines({ email }) {
  if (!email) return null;

  return (
    <View style={ui.roleBlock}>
      <View style={ui.roleLine}>
        <Ionicons name="mail-outline" size={17} color={COLORS.body} />
        <Text style={ui.roleSubText} numberOfLines={1}>
          {email}
        </Text>
      </View>
    </View>
  );
}

/** Segmented tab control (equal-width tabs). */
function TabChips({ tabs, active, onChange }) {
  return (
    <View style={ui.segmentedTabs} accessibilityRole="tablist">
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <TouchableOpacity
            key={tab.key}
            style={[ui.tab, selected && ui.tabActive]}
            onPress={() => onChange(tab.key)}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.label}
          >
            <Text style={[ui.tabText, selected && ui.tabTextActive]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Prompt shown until the account's email address is verified. */
function EmailVerificationCard({ email, verification }) {
  const waiting = verification.cooldown > 0;

  return (
    <View style={{ marginTop: SPACE.lg }}>
      <Block
        icon="mail-unread-outline"
        title="Verify your email"
        hint={`We sent a confirmation link to ${email}. Verify it to secure your account and unlock all features.`}
      >
        <View style={shellStyles.verifyActions}>
          <View style={ui.flex}>
            <Button
              icon="send-outline"
              label={waiting ? `Resend in ${verification.cooldown}s` : 'Resend email'}
              onPress={verification.resend}
              disabled={waiting}
              variant="secondary"
            />
          </View>
          <View style={ui.flex}>
            <Button
              icon="checkmark-done-outline"
              label="I've verified"
              busyLabel="Checking…"
              busy={verification.checking}
              onPress={verification.check}
            />
          </View>
        </View>
      </Block>
    </View>
  );
}

/** One label + value row inside the details card. */
function DetailRow({ icon, label, text, muted, badge, locked, lines = 1 }) {
  return (
    <View style={ui.detailRow}>
      <View style={ui.detailIconTile}>
        <Ionicons name={icon} size={18} color={COLORS.primary} />
      </View>
      <View style={ui.detailBody}>
        <Text style={ui.detailLabel}>{label}</Text>
        <Text style={[ui.detailValue, muted && ui.detailValueMuted]} numberOfLines={lines}>
          {text}
        </Text>
      </View>
      {locked ? <Ionicons name="lock-closed" size={15} color={COLORS.muted} /> : null}
      {badge || null}
    </View>
  );
}

/** Rounded card that groups DetailRow children with hairline dividers. */
function DetailCard({ children }) {
  return (
    <View style={ui.detailCard}>
      <View style={ui.detailList}>{children}</View>
    </View>
  );
}

/** "Personal details" section with a pencil button and inline editing. */
function PersonalDetails({ editor, profile, verified, memberSince, accountId }) {
  const { isEditing, isSaving, isDirty, form, errors, setField, startEdit, cancelEdit, save } = editor;

  return (
    <View style={ui.section}>
      <View style={ui.sectionHeader}>
        <Text style={ui.sectionTitle}>Personal details</Text>
        {!isEditing ? (
          <TouchableOpacity
            onPress={startEdit}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Edit personal details"
          >
            <Ionicons name="pencil-outline" size={24} color={COLORS.body} />
          </TouchableOpacity>
        ) : null}
      </View>

      {isEditing ? (
        <View style={{ marginTop: SPACE.md }}>
          <Field
            label="Username"
            icon="person-outline"
            value={form.username}
            onChangeText={setField('username')}
            placeholder="e.g. jane.mwangi"
            autoCapitalize="none"
            maxLength={20}
            autoFocus
            error={errors.username}
            note="Shown on your profile and in chats."
          />
          <Field
            label="Phone number"
            icon="call-outline"
            value={form.phoneNumber}
            onChangeText={setField('phoneNumber')}
            placeholder="+254 712 345 678"
            keyboardType="phone-pad"
            error={errors.phoneNumber}
            note="Agents and landlords may use this number to reach you."
          />

          <View style={shellStyles.editActions}>
            <TouchableOpacity
              style={[shellStyles.cancelBtn, isSaving && { opacity: 0.6 }]}
              onPress={cancelEdit}
              disabled={isSaving}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={shellStyles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <View style={ui.flex}>
              <Button
                icon="checkmark-circle-outline"
                label="Save changes"
                busyLabel="Saving…"
                busy={isSaving}
                disabled={!isDirty}
                onPress={save}
              />
            </View>
          </View>
        </View>
      ) : (
        <DetailCard>
          <DetailRow icon="person-outline" label="Username" text={profile.username || 'Add a username'} muted={!profile.username} />
          <DetailRow
            icon="mail-outline"
            label="Email"
            text={profile.email || 'No email'}
            muted={!profile.email}
            badge={
              <Tag
                icon={verified ? 'checkmark-circle' : 'alert-circle'}
                label={verified ? 'Verified' : 'Unverified'}
                tone={verified ? 'success' : 'warning'}
              />
            }
          />
          <DetailRow icon="call-outline" label="Phone" text={prettyPhone(profile.phone) || 'Add a phone number'} muted={!profile.phone} />
          <DetailRow icon="calendar-outline" label="Member since" text={memberSince || 'Member'} />
          <DetailRow icon="finger-print-outline" label="Account ID" text={accountId} />
        </DetailCard>
      )}
    </View>
  );
}

/** "Your mode" switch: House hunter (active) or Landlord / Agent (opens upgrade). */
function ModeCard({ onUpgrade }) {
  return (
    <View style={[ui.modeCard, SHADOW_SOFT]}>
      <Text style={ui.cardTitle}>Your mode</Text>
      <Text style={ui.cardSub}>Switch how you use Interpark</Text>

      <View style={ui.segment}>
        <View
          style={[ui.segmentButton, ui.segmentActive]}
          accessible
          accessibilityRole="button"
          accessibilityState={{ selected: true }}
          accessibilityLabel="House hunter mode, selected"
        >
          <Ionicons name="home" size={18} color={COLORS.white} />
          <Text style={[ui.segmentText, ui.segmentTextActive]}>House hunter</Text>
        </View>
        <TouchableOpacity
          style={ui.segmentButton}
          onPress={onUpgrade}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Become a landlord or agent"
        >
          <Ionicons name="business-outline" size={18} color={COLORS.body} />
          <Text style={ui.segmentText}>Landlord / Agent</Text>
        </TouchableOpacity>
      </View>

      <View style={ui.modeHint}>
        <View style={ui.modeHintIcon}>
          <Ionicons name="home-outline" size={18} color={COLORS.primary} />
        </View>
        <Text style={ui.modeHintText}>Find your next home and save your favourites.</Text>
      </View>
    </View>
  );
}

/** Call-to-action for turning the account into a Landlord / Agent account. */
function UpgradeCard({ onUpgrade }) {
  return (
    <View style={[ui.upgradeCard, SHADOW_SOFT]}>
      <View style={ui.upgradeTop}>
        <View style={ui.upgradeIcon}>
          <Ionicons name="business-outline" size={20} color={COLORS.white} />
        </View>
        <View style={ui.flex}>
          <Text style={ui.upgradeTitle}>List your own properties</Text>
          <Text style={ui.upgradeText}>
            Turn this account into a Landlord or Agent account and start listing. Your saved homes,
            chats and messages are kept.
          </Text>
        </View>
      </View>
      <TouchableOpacity
        style={ui.upgradeButton}
        onPress={onUpgrade}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Upgrade to landlord or agent"
      >
        <Text style={ui.upgradeButtonText}>Upgrade account</Text>
        <Ionicons name="arrow-forward" size={16} color={COLORS.white} />
      </TouchableOpacity>
    </View>
  );
}

function AccountActionsBlock({ onSupport, onLogout, signingOut, onExit }) {
  return (
    <Block icon="settings-outline" title="Account actions">
      <ActionRow icon="help-circle-outline" label="Help & support" onPress={onSupport} />
      <ActionRow
        icon="log-out-outline"
        label="Log out"
        onPress={onLogout}
        disabled={signingOut}
        loading={signingOut}
        danger
        last={!onExit}
      />
      {onExit ? <ActionRow icon="exit-outline" label="Exit app" onPress={onExit} last /> : null}
    </Block>
  );
}

/* ===========================================================================
 * 6. SCREEN
 * ========================================================================= */

export default function Profile() {
  const insets = useSafeAreaInsets();
  const { user, checkAuthState, verifyAndRetrySync } = useAuth();
  const { requestLogout, logoutOverlay, signingOut } = useLogoutFlow();
  const promptExit = useExitPrompt();
  const nav = useProfileNavigation();

  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState('all');

  const { avatar, uploading: avatarUploading, pick: pickAvatar } = useAvatar(user);

  /* ---------- Derived data ---------- */

  const profile = useMemo(
    () => ({
      username: firstFilled(user?.username, user?.name),
      email: firstFilled(user?.email),
      phone: firstFilled(user?.phoneNumber),
    }),
    [user]
  );

  const memberSince = monthYear(toDate(user?.createdAt));
  const accountId = safeText(user?.id).slice(-8).toUpperCase();

  /* ---------- Feature hooks ---------- */

  const refreshUser = useCallback(() => checkAuthState(), [checkAuthState]);

  const handleVerified = useCallback(async () => {
    await verifyAndRetrySync?.();
    await checkAuthState();
  }, [verifyAndRetrySync, checkAuthState]);

  const cover = useCoverPhoto(user, refreshUser);
  const editor = useProfileEditor({ user, profile, refreshUser, resyncAccount: handleVerified });

  const verification = useEmailVerification({ onVerified: handleVerified });

  /* ---------- Handlers ---------- */

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await verification.refresh?.();
      await checkAuthState();
    } catch (error) {
      console.warn('[Profile] Refresh failed:', error?.message || error);
    } finally {
      setRefreshing(false);
    }
  }, [verification, checkAuthState]);

  /* ---------- Render ---------- */

  return (
    <KeyboardAvoidingView style={ui.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <ScrollView
        contentContainerStyle={[ui.scrollContent, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
            progressViewOffset={insets.top}
          />
        }
      >
        <CoverHeader
          topInset={insets.top}
          coverUri={cover.coverUri}
          uploading={cover.uploading}
          onBack={nav.goBack}
          onEditCover={cover.openMenu}
          onImageError={cover.handleImageError}
        />

        <View style={ui.sheet}>
          {!user ? (
            <View style={{ paddingTop: SPACE.xl }}>
              <SkeletonProfile />
            </View>
          ) : (
            <>
              <IdentityRow
                name={profile.username}
                avatarUri={avatar}
                avatarUploading={avatarUploading}
                onPickAvatar={pickAvatar}
                verified={verification.verified}
                roleLabel="House hunter"
                roleIcon="home"
              />

              <RoleLines email={profile.email} />

              {!verification.verified ? (
                <EmailVerificationCard email={profile.email} verification={verification} />
              ) : null}

              <TabChips tabs={TABS} active={tab} onChange={setTab} />

              {tab === 'all' ? (
                <PersonalDetails
                  editor={editor}
                  profile={profile}
                  verified={verification.verified}
                  memberSince={memberSince}
                  accountId={accountId}
                />
              ) : null}

              {tab === 'mode' ? (
                <>
                  <ModeCard onUpgrade={nav.openUpgrade} />
                  <UpgradeCard onUpgrade={nav.openUpgrade} />
                </>
              ) : null}

              {tab === 'settings' ? (
                <AccountActionsBlock
                  onSupport={nav.openSupport}
                  onLogout={requestLogout}
                  signingOut={signingOut}
                  onExit={promptExit || undefined}
                />
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      {logoutOverlay}
    </KeyboardAvoidingView>
  );
}

/* ===========================================================================
 * 7. STYLES (this screen only; shared styles stay in ProfileShell)
 * ========================================================================= */

const ui = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: COLORS.surface },
  scrollContent: { flexGrow: 1 },

  /* Cover */
  cover: { width: '100%', backgroundColor: COLORS.primary, overflow: 'hidden' },
  coverCircleA: {
    position: 'absolute',
    right: -40,
    top: -50,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  coverCircleB: {
    position: 'absolute',
    left: -30,
    bottom: -70,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  coverEmpty: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  coverEmptyText: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.9)' },
  coverBusy: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverTopBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  coverIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverIconButtonLight: { backgroundColor: 'rgba(255,255,255,0.95)' },
  coverCameraButton: {
    position: 'absolute',
    right: 16,
    bottom: SHEET_OVERLAP + 12,
  },

  /* Sheet (rounded white body overlapping the cover) */
  sheet: {
    flexGrow: 1,
    marginTop: -SHEET_OVERLAP,
    paddingHorizontal: 20,
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    backgroundColor: COLORS.surface,
  },

  /* Identity row */
  identityRow: { flexDirection: 'row', alignItems: 'flex-start' },
  avatarWrap: { width: AVATAR_SIZE, height: AVATAR_SIZE, marginTop: -AVATAR_SIZE / 2 },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 4,
    borderColor: COLORS.surface,
  },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: 44, fontWeight: '800', color: COLORS.primary },
  avatarBusy: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    right: 2,
    bottom: 4,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.line,
    borderWidth: 3,
    borderColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityInfo: { flex: 1, marginLeft: 16, paddingTop: 14 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  profileName: {
    flexShrink: 1,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  verifiedIcon: { marginLeft: 6 },
  rolePill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginTop: 8,
    minHeight: 26,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rolePillText: { flexShrink: 1, fontSize: 12.5, fontWeight: '800', color: COLORS.primary },

  /* Role lines */
  roleBlock: { marginTop: SPACE.lg, gap: 8 },
  roleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleSubText: { flex: 1, fontSize: 14, color: COLORS.body },

  /* Segmented tabs */
  segmentedTabs: {
    marginTop: SPACE.xl,
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  tab: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: { backgroundColor: COLORS.surface, ...SHADOW_SOFT },
  tabText: { fontSize: 14, fontWeight: '600', color: COLORS.body },
  tabTextActive: { color: COLORS.primary, fontWeight: '800' },

  /* Sections */
  section: { marginTop: SPACE.xl },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: COLORS.ink },

  /* Details card */
  detailCard: {
    marginTop: SPACE.md,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: 'hidden',
  },
  // Each row draws a bottom hairline; the -1 margin hides the last one under the card edge.
  detailList: { marginBottom: -1 },
  detailRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  detailIconTile: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailBody: { flex: 1, minWidth: 0 },
  detailLabel: { fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: COLORS.muted },
  detailValue: { marginTop: 1, fontSize: 15, lineHeight: 20, fontWeight: '700', color: COLORS.ink },
  detailValueMuted: { fontWeight: '500', color: COLORS.muted },

  /* Mode + upgrade cards */
  cardTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: COLORS.ink },
  cardSub: { marginTop: 1, fontSize: 12.5, lineHeight: 17, fontWeight: '500', color: COLORS.muted },
  modeCard: {
    marginTop: SPACE.lg,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  segment: {
    marginTop: SPACE.md,
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  segmentButton: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segmentActive: { backgroundColor: COLORS.primary },
  segmentText: { fontSize: 13.5, fontWeight: '700', color: COLORS.body },
  segmentTextActive: { color: COLORS.white, fontWeight: '800' },
  modeHint: { marginTop: SPACE.md, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  modeHintIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeHintText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: COLORS.body },

  upgradeCard: {
    marginTop: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  upgradeTop: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.md },
  upgradeIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upgradeTitle: { fontSize: 15.5, lineHeight: 21, fontWeight: '700', color: COLORS.ink },
  upgradeText: { marginTop: 3, fontSize: 13, lineHeight: 19, color: COLORS.body },
  upgradeButton: {
    marginTop: SPACE.md,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  upgradeButtonText: { color: COLORS.white, fontSize: 13.5, fontWeight: '700' },
});
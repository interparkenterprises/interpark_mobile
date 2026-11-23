/**
 * src/screens/AgentProfile.js  (agents and landlords)
 *
 * Standalone "My Account" screen with the same design and structure as
 * Profile.js (clients):
 *   - edge-to-edge cover photo with a floating back button and messages bell
 *   - rounded white sheet with a large overlapping avatar, name and quick stats
 *   - floating "+" action ("Add property")
 *   - filter chips (All / Mode / Settings)
 *   - "About" (bio) and "Personal details", both editable inline
 *
 * Tabs
 *   All       About, personal details, profile strength
 *   Mode      "Your mode" card
 *   Settings  Messages, News, Browse, Refresh, Help & support, log out, exit
 *
 * The About text is saved with the rest of the profile (field `bio`) and is
 * what clients see under "About" on this agent's public profile (UserProfile).
 *
 * File layout
 *   1. Imports
 *   2. Configuration and design tokens
 *   3. Cover file helpers
 *   4. Hooks (cover photo)
 *   5. Presentational components
 *   6. Screen hooks (account, editor, navigation)
 *   7. Screen
 *   8. Styles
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { useLogoutFlow } from '../components/LogoutFlow';
import { getAccountKind } from '../utils/roles';
import {
  ActionRow,
  Block,
  Button,
  C,
  CountBadge,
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
  maskId,
  normalizePhone,
  safeText,
  useAvatar,
  useEmailVerification,
  useExitPrompt,
  useGoTo,
  validatePhone,
} from '../components/ProfileKit';

/* ===========================================================================
 * 2. CONFIGURATION AND DESIGN TOKENS
 * ========================================================================= */

const HOME_ROUTE = 'PropertiesList';

const ROUTES = Object.freeze({
  news: 'NewsUpdates',
  chatList: 'ChatList',
});
const ROUTE_FALLBACKS = Object.freeze({
  news: ['News', 'NewsUpdatesScreen'],
  chatList: ['ChatLists', 'Messages'],
});

/** Roles that count as "agent side" when only user.role is available. */
const AGENT_SIDE_ROLES = ['AGENT', 'AGENT_LANDLORD', 'LANDLORD'];

/**
 * Cover photo API (same contract as the client screen).
 *   POST   multipart/form-data, field "cover" -> uploads / replaces the cover
 *   DELETE                                    -> removes it
 * Until the backend supports it, the chosen photo is kept on this device.
 */
const COVER = Object.freeze({
  ASPECT: [16, 10],
  HEIGHT: 190,
  QUALITY: 0.8,
  UPLOAD_TIMEOUT_MS: 60000,
  DELETE_TIMEOUT_MS: 20000,
  STORAGE_KEY: 'interpark_cover_photo', // shared with Profile.js and PropertiesList
  endpoint: (userId) => `${API_BASE_URL}/api/auth/agent-profile/${userId}/cover`,
});

const PROFILE_ENDPOINT = (userId) => `${API_BASE_URL}/api/auth/agent-profile/${userId}`;
const REQUEST_TIMEOUT_MS = 15000;

const AVATAR_SIZE = 120;
const SHEET_OVERLAP = 28;

/** Longest "About" text a user can save. */
const BIO_MAX = 500;

const EMPTY_FORM = Object.freeze({
  username: '',
  phoneNumber: '',
  agencyName: '',
  city: '',
  nationalIdOrPassport: '',
  agentNumber: '',
  bio: '',
});

const TABS = Object.freeze([
  { key: 'all', label: 'All' },
  { key: 'mode', label: 'Mode' },
  { key: 'settings', label: 'Settings' },
]);

/* Same values as Profile.js / PropertiesList; fallbacks cover any token
   missing from the shared theme. */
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
  danger: C.danger || '#B42318',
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
 * (Identical to Profile.js: a good candidate to move into ProfileKit.)
 * ========================================================================= */

const COVER_FILE_PREFIX = 'cover-';

const isManagedCoverFile = (uri) =>
  typeof uri === 'string' &&
  Boolean(FileSystem.documentDirectory) &&
  uri.startsWith(`${FileSystem.documentDirectory}${COVER_FILE_PREFIX}`);

async function persistCover(uri, userId) {
  try {
    const destination = `${FileSystem.documentDirectory}${COVER_FILE_PREFIX}${userId}-${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: uri, to: destination });
    return destination;
  } catch (error) {
    console.warn('[AgentProfile] Could not persist cover photo:', error?.message || error);
    return uri;
  }
}

async function deleteCoverFile(uri) {
  if (!isManagedCoverFile(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    /* best effort */
  }
}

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

/** Profile cover photo: restore, pick, upload and remove. */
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

  useEffect(() => {
    setLoadFailed(false);
  }, [localUri, remoteUri]);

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
        console.warn('[AgentProfile] Cover upload failed:', error?.response?.data || error?.message || error);
        Alert.alert(
          'Saved on this device only',
          'We could not upload your cover photo to your account, so it is only visible on this device for now.'
        );
      } finally {
        setUploading(false);
      }
    } catch (error) {
      console.warn('[AgentProfile] Cover picker failed:', error?.message || error);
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
      console.warn('[AgentProfile] Cover removal failed:', error?.response?.data || error?.message || error);
    }
  }, [userId, applyLocal, refreshUser]);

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

/* ===========================================================================
 * 5. PRESENTATIONAL COMPONENTS
 * ========================================================================= */

/** Edge-to-edge cover with a floating back button, messages bell and the change-cover camera. */
function CoverHeader({ topInset, coverUri, uploading, unread, onBack, onOpenMessages, onEditCover, onImageError }) {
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
          <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={onImageError} />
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
        <TouchableOpacity
          style={ui.coverIconButton}
          onPress={onBack}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={COLORS.white} />
        </TouchableOpacity>
        <TouchableOpacity
          style={ui.coverIconButton}
          onPress={onOpenMessages}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={unread > 0 ? `Messages, ${unread} unread` : 'Messages'}
        >
          <Ionicons name="chatbubbles-outline" size={22} color={COLORS.white} />
          <CountBadge count={unread} />
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[ui.coverIconButton, ui.coverIconButtonLight, ui.coverCameraButton]}
        onPress={onEditCover}
        activeOpacity={0.8}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={coverUri ? 'Edit cover photo' : 'Add cover photo'}
      >
        <Ionicons name="camera" size={22} color={COLORS.ink} />
      </TouchableOpacity>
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
            <Text style={ui.rolePillText}>{roleLabel}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Agency / city / email lines under the identity row. */
function RoleLines({ agency, email, city }) {
  const lines = [
    agency && { icon: 'storefront-outline', text: agency },
    city && { icon: 'location-outline', text: city },
    email && { icon: 'mail-outline', text: email },
  ].filter(Boolean);

  if (!lines.length) return null;

  return (
    <View style={ui.roleBlock}>
      {lines.map((line) => (
        <View key={line.icon} style={ui.roleLine}>
          <Ionicons name={line.icon} size={15} color={COLORS.body} />
          <Text style={ui.roleSubText} numberOfLines={1}>
            {line.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Round "+" button floating at the bottom-right of the screen. */
function AddPropertyFab({ onPress, bottomInset }) {
  return (
    <TouchableOpacity
      style={[ui.fab, { bottom: bottomInset + SPACE.lg }]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel="Add property"
    >
      <Ionicons name="add" size={24} color={COLORS.white} />
    </TouchableOpacity>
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
function EmailVerificationCard({ email, accountLabel, verification }) {
  const waiting = verification.cooldown > 0;

  return (
    <View style={{ marginTop: SPACE.lg }}>
      <Block
        icon="mail-unread-outline"
        title="Verify your email"
        hint={`Clients trust verified ${accountLabel.toLowerCase()}s more, and some features need a verified email. We sent a link to ${email}.`}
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
        <Ionicons name={icon} size={16} color={COLORS.primary} />
      </View>
      <View style={ui.detailBody}>
        <Text style={ui.detailLabel}>{label}</Text>
        <Text style={[ui.detailValue, muted && ui.detailValueMuted]} numberOfLines={lines}>
          {text}
        </Text>
      </View>
      {locked ? <Ionicons name="lock-closed" size={13} color={COLORS.muted} /> : null}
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

/**
 * "About" section: the agent's bio, as clients see it on the public profile.
 * Hidden while the details form is open (the form has its own About field).
 */
function AboutSection({ bio, onEdit }) {
  return (
    <View style={ui.section}>
      <View style={ui.sectionHeader}>
        <Text style={ui.sectionTitle}>About</Text>
        <TouchableOpacity
          onPress={onEdit}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Edit about"
        >
          <Ionicons name="pencil-outline" size={20} color={COLORS.body} />
        </TouchableOpacity>
      </View>

      {bio ? (
        <Text style={ui.bioText}>{bio}</Text>
      ) : (
        <TouchableOpacity onPress={onEdit} activeOpacity={0.8} accessibilityRole="button">
          <Text style={[ui.bioText, ui.bioEmpty]}>
            Tell clients about yourself, your experience and the areas you cover. Tap to add.
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/** "Personal details" section with a pencil button and inline editing. */
function PersonalDetails({ editor, profile, verified, isLandlord, showLicence, idLocked, agentNoLocked }) {
  const { isEditing, isSaving, isDirty, form, errors, setField, startEdit, cancelEdit, save } = editor;

  return (
    <View style={ui.section}>
      <View style={ui.sectionHeader}>
        <Text style={ui.sectionTitle}>Personal details</Text>
        {!isEditing ? (
          <TouchableOpacity onPress={startEdit} hitSlop={10} accessibilityRole="button" accessibilityLabel="Edit personal details">
            <Ionicons name="pencil-outline" size={20} color={COLORS.body} />
          </TouchableOpacity>
        ) : null}
      </View>

      {isEditing ? (
        <View style={{ marginTop: SPACE.md }}>
          <Field
            label="Full name"
            icon="person-outline"
            value={form.username}
            onChangeText={setField('username')}
            placeholder="As shown on your ID"
            autoCapitalize="words"
            error={errors.username}
          />
          <Field
            label="About you (optional)"
            icon="document-text-outline"
            value={form.bio}
            onChangeText={setField('bio')}
            placeholder="Tell clients about yourself, your experience and the areas you cover"
            multiline
            numberOfLines={5}
            maxLength={BIO_MAX}
            textAlignVertical="top"
            autoCapitalize="sentences"
            error={errors.bio}
            note={`${form.bio.length}/${BIO_MAX} · Shown on your public profile.`}
          />
          <Field
            label="Phone number"
            icon="call-outline"
            value={form.phoneNumber}
            onChangeText={setField('phoneNumber')}
            placeholder="+254 712 345 678"
            keyboardType="phone-pad"
            error={errors.phoneNumber}
            note="Clients use this number to contact you."
          />
          <Field
            label={isLandlord ? 'Business name (optional)' : 'Agency / business name'}
            icon="storefront-outline"
            value={form.agencyName}
            onChangeText={setField('agencyName')}
            placeholder="e.g. Interpark Realty"
            autoCapitalize="words"
            error={errors.agencyName}
          />
          <Field
            label="Town / city"
            icon="location-outline"
            value={form.city}
            onChangeText={setField('city')}
            placeholder="e.g. Nairobi"
            autoCapitalize="words"
            error={errors.city}
          />
          <Field
            label="National ID / Passport"
            icon="card-outline"
            locked={idLocked}
            value={idLocked ? maskId(profile.idNumber) : form.nationalIdOrPassport}
            onChangeText={setField('nationalIdOrPassport')}
            placeholder="ID or passport number"
            autoCapitalize="characters"
            error={errors.nationalIdOrPassport}
            note={
              idLocked
                ? `Locked after saving. Contact ${SUPPORT_EMAIL} if it needs correcting.`
                : 'Used to verify your identity. Never shown publicly.'
            }
          />
          {showLicence ? (
            <Field
              label="Agent / licence number (optional)"
              icon="ribbon-outline"
              locked={agentNoLocked}
              value={agentNoLocked ? profile.agentNumber : form.agentNumber}
              onChangeText={setField('agentNumber')}
              placeholder="e.g. EARB/1234"
              autoCapitalize="characters"
              note={agentNoLocked ? 'Locked after saving.' : 'Adding this helps clients trust your listings.'}
            />
          ) : null}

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
          <DetailRow icon="person-outline" label="Full name" text={profile.username || 'Add your name'} muted={!profile.username} />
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
          <DetailRow
            icon="storefront-outline"
            label={isLandlord ? 'Business' : 'Agency'}
            text={profile.agency || (isLandlord ? 'Add a business name' : 'Add an agency name')}
            muted={!profile.agency}
          />
          <DetailRow icon="location-outline" label="Town / city" text={profile.city || 'Add your town / city'} muted={!profile.city} />
          <DetailRow
            icon="card-outline"
            label="ID / Passport"
            text={profile.idNumber ? maskId(profile.idNumber) : 'Add your ID / passport'}
            muted={!profile.idNumber}
            locked={!!profile.idNumber}
          />
          {showLicence ? (
            <DetailRow
              icon="ribbon-outline"
              label="Licence number"
              text={profile.agentNumber || 'Add your licence number'}
              muted={!profile.agentNumber}
              locked={!!profile.agentNumber}
            />
          ) : null}
        </DetailCard>
      )}
    </View>
  );
}

/** Profile completeness, rendered as a card. */
function ProfileStrength({ percent, missing, isLandlord }) {
  return (
    <View style={{ marginTop: SPACE.xl }}>
      <Block
        icon="speedometer-outline"
        title="Profile strength"
        hint={
          percent === 100
            ? 'Your profile is complete.'
            : `A complete profile helps clients trust your ${isLandlord ? 'properties' : 'listings'}.`
        }
        right={<Text style={shellStyles.percent}>{percent}%</Text>}
      >
        <View
          style={shellStyles.progressTrack}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Profile ${percent} percent complete`}
        >
          <View
            style={[
              shellStyles.progressFill,
              { width: `${percent}%`, backgroundColor: percent === 100 ? COLORS.success : COLORS.primary },
            ]}
          />
        </View>
        {missing.length > 0 ? (
          <View style={shellStyles.missingRow}>
            {missing.map((m) => (
              <View key={m.label} style={shellStyles.missingChip}>
                <Ionicons name="add-circle-outline" size={13} color={COLORS.primary} />
                <Text style={shellStyles.missingText}>{m.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </Block>
    </View>
  );
}

/** "Your mode" switch: House hunter (inactive) or the real agent / landlord role. */
function ModeCard({ effectiveKind, accountLabel }) {
  return (
    <View style={[ui.modeCard, SHADOW_SOFT]}>
      <Text style={ui.cardTitle}>Your mode</Text>
      <Text style={ui.cardSub}>How you use Interpark</Text>

      {effectiveKind ? (
        <View style={ui.segment}>
          <View
            style={ui.segmentButton}
            accessible
            accessibilityRole="button"
            accessibilityLabel="House hunter mode"
          >
            <Ionicons name="home-outline" size={18} color={COLORS.body} />
            <Text style={ui.segmentText}>House hunter</Text>
          </View>
          <View
            style={[ui.segmentButton, ui.segmentActive]}
            accessible
            accessibilityRole="button"
            accessibilityState={{ selected: true }}
            accessibilityLabel={`${accountLabel} mode, selected`}
          >
            <Ionicons name="briefcase" size={18} color={COLORS.white} />
            <Text style={[ui.segmentText, ui.segmentTextActive]}>{accountLabel}</Text>
          </View>
        </View>
      ) : (
        /* Role still loading: keep the height stable instead of flashing the wrong mode. */
        <View style={[ui.segment, { height: 54 }]} />
      )}

      <View style={ui.modeHint}>
        <View style={ui.modeHintIcon}>
          <Ionicons name="briefcase-outline" size={18} color={COLORS.primary} />
        </View>
        <Text style={ui.modeHintText}>Manage your property listings and leads.</Text>
      </View>
    </View>
  );
}

/** Shortcut list used on the Settings tab. */
function ShortcutList({ rows }) {
  return (
    <View style={[ui.menu, SHADOW_SOFT]}>
      {rows.map((r, i) => (
        <TouchableOpacity
          key={r.key}
          style={[ui.menuRow, i > 0 && ui.menuDivider]}
          onPress={r.onPress}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={r.badge > 0 ? `${r.label}, ${r.badge} unread` : r.label}
        >
          <View style={ui.menuIconWrap}>
            <Ionicons name={r.icon} size={22} color={COLORS.primary} />
            <CountBadge count={r.badge || 0} />
          </View>
          <Text style={ui.menuLabel}>{r.label}</Text>
          <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function AccountActionsBlock({ onSupport, onLogout, signingOut, onExit }) {
  return (
    <View style={{ marginTop: SPACE.lg }}>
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
    </View>
  );
}

/* ===========================================================================
 * 6. SCREEN HOOKS
 * Same structure as Profile.js: data, editor and navigation each live in their
 * own hook, so the screen below only composes them.
 * ========================================================================= */

/** Signed-in account: merged profile, resolved role, unread total, backend sync. */
function useAgentAccount() {
  const { user, isBackendReady, checkAuthState, verifyAndRetrySync, unreadCounts } = useAuth();
  const [serverProfile, setServerProfile] = useState(null);

  /*
   * Everything shown on this screen. The signed-in user (loaded into
   * AuthContext from the backend) is the main source, so details appear
   * instantly. The agent-profile call only fills in gaps (including
   * accountType, used to tell landlords from agents).
   */
  const profile = useMemo(() => {
    const s = serverProfile || {};
    return {
      username: firstFilled(user?.username, user?.fullName, s.username),
      email: firstFilled(user?.email, s.email),
      phone: firstFilled(user?.phoneNumber, s.phoneNumber),
      idNumber: firstFilled(user?.nationalIdOrPassport, s.nationalIdOrPassport),
      agentNumber: firstFilled(user?.agentNumber, s.agentNumber),
      agency: firstFilled(user?.agencyName, s.agencyName),
      city: firstFilled(user?.city, s.city),
      // The About text. Just-saved edits live in serverProfile, so they win.
      bio: firstFilled(s.bio, s.about, s.description, user?.bio, user?.about, user?.description),
      // 'AGENT' | 'LANDLORD' | 'CLIENT' | undefined
      kind: getAccountKind(user, s.accountType),
    };
  }, [user, serverProfile]);

  /*
   * MODE: derived from the real account kind on every render, never from
   * local state or a "client" default. While the role is unknown the segment
   * stays blank. If the backend call fails, the role still resolves from
   * `user.role` on the token, so it never stays blank forever.
   */
  const effectiveKind = useMemo(() => {
    if (profile.kind === 'AGENT' || profile.kind === 'LANDLORD') return profile.kind;
    const role = safeText(user?.role).toUpperCase();
    if (!AGENT_SIDE_ROLES.includes(role)) return undefined;
    return role.startsWith('LAND') ? 'LANDLORD' : 'AGENT';
  }, [profile.kind, user?.role]);

  const isLandlord = effectiveKind === 'LANDLORD';
  const accountLabel = isLandlord ? 'Landlord' : 'Agent';

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  // Backend profile (only once the backend row exists).
  useEffect(() => {
    if (!user?.id || !isBackendReady) return undefined;
    let cancelled = false;

    (async () => {
      try {
        const { data } = await authedRequest({
          method: 'get',
          url: PROFILE_ENDPOINT(user.id),
          timeout: REQUEST_TIMEOUT_MS,
        });
        if (!cancelled) setServerProfile(data?.profile ?? data ?? null);
      } catch (error) {
        console.warn('[AgentProfile] Backend profile unavailable:', error?.response?.status || error?.message);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, isBackendReady]);

  // Re-sync the role every time the screen comes back into view.
  useFocusEffect(
    useCallback(() => {
      checkAuthState?.();
    }, [checkAuthState])
  );

  const refreshUser = useCallback(() => checkAuthState(), [checkAuthState]);

  const handleVerified = useCallback(async () => {
    await verifyAndRetrySync?.();
    await checkAuthState();
  }, [verifyAndRetrySync, checkAuthState]);

  // Merge instead of replacing, so the account type from the backend is kept.
  const mergeServerProfile = useCallback(
    (updates) => setServerProfile((previous) => ({ ...(previous || {}), ...updates })),
    []
  );

  return {
    user,
    profile,
    effectiveKind,
    isLandlord,
    accountLabel,
    totalUnread,
    refreshUser,
    handleVerified,
    mergeServerProfile,
  };
}

/** Edit / validate / save flow for the account details (including About). */
function useAgentEditor({ user, profile, isLandlord, refreshUser, mergeServerProfile, onStart }) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});

  // Once saved, the ID and licence number can no longer be edited here.
  const idLocked = !!profile.idNumber;
  const agentNoLocked = !!profile.agentNumber;
  // Landlords do not have a licence number.
  const showLicence = !isLandlord;

  const isDirty =
    form.username.trim() !== safeText(profile.username) ||
    form.bio.trim() !== safeText(profile.bio) ||
    normalizePhone(form.phoneNumber) !== normalizePhone(profile.phone) ||
    form.agencyName.trim() !== safeText(profile.agency) ||
    form.city.trim() !== safeText(profile.city) ||
    (!idLocked && form.nationalIdOrPassport.trim() !== safeText(profile.idNumber)) ||
    (showLicence && !agentNoLocked && form.agentNumber.trim() !== safeText(profile.agentNumber));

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
    setForm({
      username: safeText(profile.username),
      phoneNumber: safeText(profile.phone),
      agencyName: safeText(profile.agency),
      city: safeText(profile.city),
      nationalIdOrPassport: safeText(profile.idNumber),
      agentNumber: safeText(profile.agentNumber),
      bio: safeText(profile.bio),
    });
    setErrors({});
    setIsEditing(true);
    onStart?.();
  }, [profile, onStart]);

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
    if (form.username.trim().length < 2) found.username = 'Enter your full name.';
    if (form.bio.trim().length > BIO_MAX) found.bio = `Keep your About text under ${BIO_MAX} characters.`;
    if (!validatePhone(form.phoneNumber)) found.phoneNumber = 'Enter a valid phone number, e.g. +254 712 345 678.';
    if (!idLocked && form.nationalIdOrPassport.trim().length < 5) {
      found.nationalIdOrPassport = 'Enter your National ID or Passport number.';
    }
    if (!form.city.trim()) found.city = 'Enter your town or city.';
    if (!isLandlord && !form.agencyName.trim()) found.agencyName = 'Enter your agency or business name.';
    return found;
  }, [form, idLocked, isLandlord]);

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
      const name = form.username.trim();
      const phoneNumber = normalizePhone(form.phoneNumber);

      const updates = {
        username: name,
        fullName: name,
        phoneNumber,
        agencyName: form.agencyName.trim(),
        city: form.city.trim(),
        // Always sent, so clearing the About text really clears it.
        bio: form.bio.trim(),
      };
      // Locked fields are never overwritten once saved.
      if (!idLocked) updates.nationalIdOrPassport = form.nationalIdOrPassport.trim();
      if (showLicence && !agentNoLocked && form.agentNumber.trim()) {
        updates.agentNumber = form.agentNumber.trim();
      }

      // One call saves everything; on failure nothing is shown as saved.
      await authedRequest({
        method: 'put',
        url: PROFILE_ENDPOINT(user.id),
        data: {
          ...updates,
          nationalIdOrPassport: updates.nationalIdOrPassport ?? profile.idNumber,
          agentNumber: updates.agentNumber ?? profile.agentNumber,
        },
        timeout: REQUEST_TIMEOUT_MS,
      });

      mergeServerProfile(updates);
      await refreshUser();
      closeEditor();
      Alert.alert('Profile updated', 'Your details have been saved.');
    } catch (error) {
      console.error('[AgentProfile] Update failed:', error);
      Alert.alert(
        'Changes not saved',
        error?.response?.data?.error || 'We could not save your details. Check your connection and try again.'
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    isSaving, validate, user?.id, form, idLocked, agentNoLocked, showLicence,
    profile.idNumber, profile.agentNumber, mergeServerProfile, refreshUser, closeEditor,
  ]);

  return {
    isEditing, isSaving, isDirty, form, errors,
    setField, startEdit, cancelEdit, save,
    idLocked, agentNoLocked, showLicence,
  };
}

/**
 * Navigation actions. Route names are resolved against the current navigator
 * and all of its parents, so the screen works wherever it is mounted.
 */
function useAgentNavigation() {
  const navigation = useNavigation();
  const goTo = useGoTo();

  const openScreen = useCallback(
    (route, label) => {
      if (!goTo(route)) Alert.alert('Unavailable', `${label} could not be opened right now. Please try again.`);
    },
    [goTo]
  );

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

      console.warn(`[AgentProfile] No route found for "${key}" (tried ${names.join(', ')})`);
      return false;
    },
    [navigation]
  );

  /** Returns to Home (PropertiesList) on the requested in-screen tab. */
  const goHomeTab = useCallback(
    (tabKey, extra = {}) => {
      const params = { initialTab: tabKey, navKey: Date.now(), ...extra };
      try {
        if (typeof navigation.popTo === 'function') {
          navigation.popTo(HOME_ROUTE, params);
        } else {
          navigation.navigate({ name: HOME_ROUTE, params, merge: true });
        }
      } catch (error) {
        console.warn('[AgentProfile] Tab navigation fallback:', error?.message);
        navigation.navigate(HOME_ROUTE, params);
      }
    },
    [navigation]
  );

  const openNews = useCallback(() => {
    if (!navigateTo('news')) Alert.alert('Unavailable', 'News could not be opened right now. Please try again.');
  }, [navigateTo]);

  const openMessages = useCallback(() => {
    if (!navigateTo('chatList')) openScreen('ChatList', 'Messages');
  }, [navigateTo, openScreen]);

  const openAddProperty = useCallback(() => openScreen('AddProperty', 'Add property'), [openScreen]);

  /** Goes back, or to the home screen when there is nothing to go back to. */
  const goBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    try {
      navigation.navigate(HOME_ROUTE);
    } catch (error) {
      console.warn('[AgentProfile] Could not leave the screen:', error?.message || error);
    }
  }, [navigation]);

  const openSupport = useCallback(async () => {
    try {
      await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Interpark%20Support`);
    } catch {
      Alert.alert('Unable to open mail', `Please email us at ${SUPPORT_EMAIL}.`);
    }
  }, []);

  return { goHomeTab, openNews, openMessages, openAddProperty, openSupport, goBack };
}

/* ===========================================================================
 * 7. SCREEN
 * ========================================================================= */

export default function AgentProfile() {
  const insets = useSafeAreaInsets();
  const { requestLogout, logoutOverlay, signingOut } = useLogoutFlow();
  const promptExit = useExitPrompt();
  const nav = useAgentNavigation();

  const [tab, setTab] = useState('all');
  const [refreshing, setRefreshing] = useState(false);

  const account = useAgentAccount();
  const { user, profile, effectiveKind, isLandlord, accountLabel, totalUnread, refreshUser } = account;

  const { avatar, uploading: avatarUploading, pick: pickAvatar } = useAvatar(user);
  const cover = useCoverPhoto(user, refreshUser);
  const verification = useEmailVerification({ onVerified: account.handleVerified });

  const editor = useAgentEditor({
    user,
    profile,
    isLandlord,
    refreshUser,
    mergeServerProfile: account.mergeServerProfile,
    onStart: useCallback(() => setTab('all'), []), // the details live on the "All" tab
  });

  /* ---------- Profile strength ---------- */

  const checklist = useMemo(
    () => [
      { label: 'Profile photo', done: !!avatar },
      { label: 'About you', done: !!profile.bio },
      { label: 'Phone number', done: !!profile.phone },
      { label: 'ID / Passport', done: !!profile.idNumber },
      { label: isLandlord ? 'Business name' : 'Agency name', done: !!profile.agency },
      { label: 'Town / city', done: !!profile.city },
      ...(isLandlord ? [] : [{ label: 'Licence number', done: !!profile.agentNumber }]),
      { label: 'Verified email', done: verification.verified },
    ],
    [avatar, profile, isLandlord, verification.verified]
  );
  const percent = Math.round((checklist.filter((item) => item.done).length / checklist.length) * 100);
  const missing = checklist.filter((item) => !item.done);

  /* ---------- Handlers ---------- */

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await verification.refresh?.();
      await refreshUser();
    } catch (error) {
      console.warn('[AgentProfile] Refresh failed:', error?.message || error);
    } finally {
      setRefreshing(false);
    }
  }, [verification, refreshUser]);

  const settingsRows = [
    { key: 'messages', icon: 'chatbubbles-outline', label: 'Messages', badge: totalUnread, onPress: nav.openMessages },
    { key: 'news', icon: 'newspaper-outline', label: 'News & updates', onPress: nav.openNews },
    { key: 'browse', icon: 'home-outline', label: 'Browse properties', onPress: () => nav.goHomeTab('properties') },
    { key: 'refresh', icon: 'refresh-outline', label: 'Refresh profile', onPress: onRefresh },
  ];

  /* ---------- Render ---------- */

  return (
    <KeyboardAvoidingView style={ui.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <ScrollView
        contentContainerStyle={[ui.scrollContent, { paddingBottom: insets.bottom + SPACE.xl }]}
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
          unread={totalUnread}
          onBack={nav.goBack}
          onOpenMessages={nav.openMessages}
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
                roleLabel={effectiveKind ? accountLabel : ''}
                roleIcon="briefcase"
              />

              <RoleLines agency={profile.agency} email={profile.email} city={profile.city} />

              {!verification.verified ? (
                <EmailVerificationCard email={profile.email} accountLabel={accountLabel} verification={verification} />
              ) : null}

              <TabChips tabs={TABS} active={tab} onChange={setTab} />

              {tab === 'all' ? (
                <>
                  {!editor.isEditing ? <AboutSection bio={profile.bio} onEdit={editor.startEdit} /> : null}
                  <PersonalDetails
                    editor={editor}
                    profile={profile}
                    verified={verification.verified}
                    isLandlord={isLandlord}
                    showLicence={editor.showLicence}
                    idLocked={editor.idLocked}
                    agentNoLocked={editor.agentNoLocked}
                  />
                  <ProfileStrength percent={percent} missing={missing} isLandlord={isLandlord} />
                </>
              ) : null}

              {tab === 'mode' ? <ModeCard effectiveKind={effectiveKind} accountLabel={accountLabel} /> : null}

              {tab === 'settings' ? (
                <>
                  <ShortcutList rows={settingsRows} />
                  <AccountActionsBlock
                    onSupport={nav.openSupport}
                    onLogout={requestLogout}
                    signingOut={signingOut}
                    onExit={promptExit || undefined}
                  />
                </>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      {user && !editor.isEditing ? (
        <AddPropertyFab onPress={nav.openAddProperty} bottomInset={insets.bottom} />
      ) : null}

      {logoutOverlay}
    </KeyboardAvoidingView>
  );
}

/* ===========================================================================
 * 8. STYLES (this screen only; shared styles stay in ProfileShell)
 * Mirrors Profile.js: same radii, type scale, chip, card and segment recipes.
 * ========================================================================= */

const ui = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: COLORS.surface },
  scrollContent: { flexGrow: 1 },

  /* Cover (bleeds through the shell's content padding) */
  cover: {
    width: '100%',
    backgroundColor: COLORS.primary,
    overflow: 'hidden',
  },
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
    paddingBottom: SPACE.xl,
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
    marginTop: 8,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rolePillText: { fontSize: 12.5, fontWeight: '800', color: COLORS.primary },

  /* Role lines */
  roleBlock: { marginTop: SPACE.md, gap: 6 },
  roleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleSubText: { flex: 1, fontSize: 13, color: COLORS.body },

  /* Add property (floating "+" button) */
  fab: {
    position: 'absolute',
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#0B2530',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.22,
        shadowRadius: 8,
      },
      android: { elevation: 4, shadowColor: '#0B2530' },
    }),
  },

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
  section: { marginTop: SPACE.lg },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: COLORS.ink },

  /* About (bio) */
  bioText: { marginTop: SPACE.sm, fontSize: 13.5, lineHeight: 20, color: COLORS.body },
  bioEmpty: { color: COLORS.muted },

  /* Details card */
  detailCard: {
    marginTop: SPACE.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: 'hidden',
  },
  // Each row draws a bottom hairline; the -1 margin hides the last one under the card edge.
  detailList: { marginBottom: -1 },
  detailRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm + 2,
    paddingHorizontal: SPACE.md - 2,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  detailIconTile: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm + 2,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailBody: { flex: 1, minWidth: 0 },
  detailLabel: { fontSize: 10.5, lineHeight: 14, fontWeight: '600', color: COLORS.muted },
  detailValue: { marginTop: 0, fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: COLORS.ink },
  detailValueMuted: { fontWeight: '500', color: COLORS.muted },

  /* Mode card */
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

  /* Shortcut list (Settings tab) */
  menu: {
    marginTop: SPACE.md,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  menuRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
  },
  menuDivider: { borderTopWidth: 1, borderTopColor: COLORS.line },
  menuIconWrap: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLabel: { flex: 1, fontSize: 15, fontWeight: '700', color: COLORS.ink },
});
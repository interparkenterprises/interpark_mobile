import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Easing,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { API_BASE_URL } from '../config/api';
import { fetchPropertiesPage } from '../services/propertiesApi';
import { tokenStore } from '../services/authApi';
import { getLocationLabel } from '../utils/location';

/*
|--------------------------------------------------------------------------
| CLIENT DASHBOARD
|--------------------------------------------------------------------------
|
| Opened from the "Dashboard" tab in PropertiesList (clients only).
| Register it in the same navigator as PropertyDetails under the name
| 'ClientDashboardScreen'. Do not reuse 'ClientDashboard'.
|
| Layout mirrors the Profile screen:
|   - edge-to-edge cover photo with an Account button (top right)
|   - rounded white sheet overlapping the cover
|   - large overlapping avatar, name, quick stats, role and email
|   - a banner when someone new follows you (polled every 15s)
|   - filter chips (Liked / Following / New)
|   - same auto-hiding bottom tab bar as PropertiesList
|
| The follower count is no longer shown in the profile header. The poll
| still runs so the "new follower" banner and the Following list stay live.
|
| Following data:
|   GET /api/follows/following  -> { following: [{ agentId, agent: { name,
|                                    photoUrl, listingCount } }] }
|   If that route is unavailable the screen falls back to GET /api/follows
|   (ids only) and fills names from the loaded listings.
|
| NOTE: tokens and helpers are copies of the ones in PropertiesList. Move
| them into src/theme.js and src/utils when you can.
|
*/

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS (same as PropertiesList / Profile)
|--------------------------------------------------------------------------
*/

const C = {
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
  overlay: 'rgba(0,0,0,0.38)',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, sheet: 28, pill: 999 };
const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
  display: { fontSize: 26, fontWeight: '800', lineHeight: 32, letterSpacing: 0.2 },
  h1: { fontSize: 22, fontWeight: '800', lineHeight: 28, letterSpacing: 0.1 },
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  label: { fontSize: 11.5, fontWeight: '700', lineHeight: 15, letterSpacing: 0.3 },
};

const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  android: { elevation: 4, shadowColor: '#0B2530' },
});

const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

/*
|--------------------------------------------------------------------------
| CONFIG
|--------------------------------------------------------------------------
*/

const LIST_PADDING = 20;
const CARD_GAP = 12;
const ROW_THUMB = 84;

// Cover + identity metrics (same as Profile and AgentDashboardScreen).
const COVER_HEIGHT = 190;
const COVER_STORAGE_KEY = 'interpark_cover_photo';
const AVATAR_SIZE = 100;
const SHEET_OVERLAP = 28;

// Max listings shown in the "New" tab.
const NEW_FROM_FOLLOWING = 20;

const PAGE_SIZE = 50;

// Follow endpoints (relative to API_BASE_URL). The user comes from the token.
const FOLLOW_API = {
  ids: '/api/follows',
  following: '/api/follows/following',
  followers: '/api/follows/followers', // -> { followers: [{ user }], followerCount }
  remove: (agentId) => `/api/follows/${encodeURIComponent(agentId)}`,
};

// Live follows: how often the data is refreshed while the screen is focused.
const FOLLOW_POLL_MS = 15000;
const TOAST_HIDDEN_Y = -140;
const TOAST_VISIBLE_MS = 4500;

// Bottom tab bar (same metrics as PropertiesList).
const TAB_ITEM_HEIGHT = 56;
const TAB_TOP_PAD = 8;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const CURRENCY_SYMBOLS = { USD: '$', KES: 'KSh', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$' };

// Route names (primary first, then fallbacks).
const ROUTE_NAMES = {
  details: ['PropertyDetails', 'PropertyDetail', 'PropertyDetailsScreen'],
  chatList: ['ChatList', 'ChatLists', 'Messages'],
  userProfile: ['UserProfile'],
  profile: ['Profile', 'ClientProfile'],
  list: ['PropertiesList'],
  news: ['NewsUpdates', 'NewsUpdatesScreen', 'News', 'NewsScreen'],
};

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const safeText = (v) => (v === null || v === undefined ? '' : String(v));

const normCurrency = (value) => {
  const code = safeText(value).trim().toUpperCase();
  if (!code || code === 'KSH') return 'KES';
  return code;
};

const getPropertyId = (property) => {
  if (!property) return null;
  if (property.id !== undefined && property.id !== null) return String(property.id);
  if (property._id?.$oid) return String(property._id.$oid);
  if (property._id) return String(property._id);
  return null;
};

const getAgentId = (property) => {
  const value = property?.agentLandlordId;
  if (!value) return null;
  if (typeof value === 'object' && value.$oid) return String(value.$oid);
  if (typeof value === 'object' && value.id) return String(value.id);
  return String(value);
};

const parsePrice = (price) => {
  if (price === null || price === undefined) return 0;
  if (typeof price === 'object') {
    return Number(price.$numberDouble ?? price.$numberInt ?? price.value ?? 0) || 0;
  }
  if (typeof price === 'string') return Number(price.replace(/[^0-9.-]/g, '')) || 0;
  return Number(price) || 0;
};

const pickNumber = (...values) => {
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    const n = Number(String(v).replace(/[^0-9.]/g, ''));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
};

const formatAmount = (amount) => {
  try {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(amount);
  } catch {
    return String(Math.round(amount));
  }
};

const hasPrice = (item) => parsePrice(item?.price) > 0;

const getPriceLabel = (item) => {
  const amount = parsePrice(item?.price);
  if (amount <= 0) return 'Price on request';
  const code = normCurrency(item?.currency);
  return `${CURRENCY_SYMBOLS[code] || code} ${formatAmount(amount)}`;
};

const isRent = (item) => /rent|lease/i.test(safeText(item?.purpose));

const getImageUrl = (image) => {
  if (!image) return null;
  let value = '';
  if (typeof image === 'string') value = image;
  else if (typeof image === 'object') {
    value =
      image.url || image.downloadUrl || image.downloadURL || image.path || image.filename || '';
  }
  if (!value) return null;
  if (/^(https?|file):\/\//i.test(value)) return value;
  return `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
};

const getImageUrls = (property) =>
  Array.isArray(property?.images) ? property.images.map(getImageUrl).filter(Boolean) : [];

const toDate = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const timeAgo = (date) => {
  if (!date) return '';
  const mins = Math.floor((Date.now() - date.getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
};

const isNewListing = (date) =>
  !!date && Date.now() - date.getTime() < 7 * 24 * 60 * 60 * 1000;

const getFacts = (item) => ({
  beds: pickNumber(item?.bedrooms, item?.beds, item?.bedroom),
  baths: pickNumber(item?.bathrooms, item?.baths, item?.bathroom),
  area: pickNumber(item?.area, item?.size, item?.squareFeet, item?.sqft, item?.squareMeters),
  areaUnit: safeText(item?.areaUnit) || (item?.squareMeters ? 'm²' : 'sq ft'),
  parking: pickNumber(item?.parking, item?.parkingSpaces, item?.garage),
});

const getAgentName = (item) =>
  safeText(item?.agentName || item?.ownerName || item?.agent?.name || item?.listedBy);

/* The agent's photo as embedded in one of their listings (fallback for follows). */
const getAgentPhoto = (item) => {
  const a = item?.agentLandlord || item?.agent || item?.landlord || item?.owner || {};
  return getImageUrl(
    a.profileImage ||
      a.profileImageUrl ||
      a.profilePicture ||
      a.photoUrl ||
      a.photoURL ||
      a.avatar ||
      item?.agentPhoto ||
      item?.agentAvatar ||
      null
  );
};

const getInitials = (name) => {
  const parts = safeText(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${last}`.toUpperCase();
};

const getUserName = (user) => {
  const candidates = [
    user?.name,
    user?.fullName,
    user?.full_name,
    user?.displayName,
    [user?.firstName, user?.lastName].filter(Boolean).join(' '),
    [user?.first_name, user?.last_name].filter(Boolean).join(' '),
    user?.username,
    user?.userName,
  ];
  for (const value of candidates) {
    const text = safeText(value).trim();
    if (text && !text.includes('@')) return text;
  }
  const email = safeText(user?.email);
  return email ? email.split('@')[0] : 'there';
};

const getUserAvatar = (user) =>
  getImageUrl(
    user?.profileImage ||
      user?.profileImageUrl ||
      user?.profilePicture ||
      user?.profilePhoto ||
      user?.photoURL ||
      user?.photoUrl ||
      user?.avatar ||
      user?.avatarUrl ||
      user?.image ||
      user?.imageUrl ||
      null
  );

/* 1200 -> 1.2k, 15000 -> 15k, 2400000 -> 2.4M */
const compactCount = (n) => {
  const v = Number(n) || 0;
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (v >= 10000) return `${Math.round(v / 1000)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(v);
};

/* First usable count among several fields (a number, or an array's length). */
const countOf = (...values) => {
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) return v.length;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return 0;
};

const sameFollows = (a, b) =>
  a.length === b.length &&
  a.every(
    (x, i) =>
      x.id === b[i].id &&
      x.name === b[i].name &&
      x.avatar === b[i].avatar &&
      x.listingCount === b[i].listingCount
  );

const toCount = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/*
 * Normalises either follow endpoint to [{ id, name, avatar, listingCount }].
 *   /api/follows/following -> { following: [{ agentId, agent: { name, photoUrl, listingCount } }] }
 *   /api/follows           -> { follows:   [{ agentId, createdAt }] }  (ids only)
 * A bare array of ids or objects is accepted too.
 */
const extractFollows = (data) => {
  const raw = Array.isArray(data)
    ? data
    : Array.isArray(data?.following)
      ? data.following
      : Array.isArray(data?.follows)
        ? data.follows
        : Array.isArray(data?.data)
          ? data.data
          : [];

  const seen = new Set();
  const out = [];

  raw.forEach((entry) => {
    if (entry === null || entry === undefined) return;

    let id;
    let name = '';
    let avatar = null;
    let listingCount = null;

    if (typeof entry === 'string' || typeof entry === 'number') {
      id = String(entry);
    } else {
      const agent = entry.agent || entry.user || {};
      const rawId =
        entry.agentId ??
        entry.agentLandlordId ??
        entry.followingId ??
        agent.id ??
        entry.id ??
        entry._id?.$oid ??
        entry._id;
      id = rawId ? String(rawId) : null;
      name = safeText(
        agent.name ||
          agent.fullName ||
          agent.displayName ||
          entry.agentName ||
          entry.name ||
          entry.fullName ||
          ''
      ).trim();
      avatar = getImageUrl(
        agent.photoUrl ||
          agent.profileImage ||
          agent.profilePicture ||
          agent.photoURL ||
          agent.avatar ||
          entry.photoUrl ||
          entry.profileImage ||
          entry.avatar ||
          null
      );
      listingCount = toCount(agent.listingCount ?? entry.listingCount);
    }

    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push({ id, name, avatar, listingCount });
  });

  return out;
};

const authedRequest = async (config) => {
  let headers = {};
  try {
    const token = await tokenStore.getAccess();
    if (token) headers = { Authorization: `Bearer ${token}` };
  } catch (err) {
    console.warn('authHeaders failed:', err?.message || err);
  }
  return axios({ ...config, timeout: 20000, headers: { ...(config.headers || {}), ...headers } });
};

/*
 * Loads the people the user follows. Prefers the rich endpoint (names, photos,
 * listing counts); if it is missing or fails, falls back to the plain id list
 * so the screen still works.
 */
const fetchFollowing = async () => {
  try {
    const rich = await authedRequest({ method: 'get', url: `${API_BASE_URL}${FOLLOW_API.following}` });
    return extractFollows(rich.data);
  } catch (err) {
    console.warn(
      'Dashboard following endpoint failed, using ids only:',
      err?.response?.status || err?.message || err
    );
    const plain = await authedRequest({ method: 'get', url: `${API_BASE_URL}${FOLLOW_API.ids}` });
    return extractFollows(plain.data);
  }
};

/*
|--------------------------------------------------------------------------
| LIVE FOLLOWERS / FOLLOWING
|--------------------------------------------------------------------------
|
| Polls the follow routes every FOLLOW_POLL_MS while the screen is focused,
| and again when the app returns to the foreground. Returns:
|   follows   : [{ id, name, avatar, listingCount }] | null
|   notice    : set when the follower count goes up (drives the banner)
| The follower count itself is tracked internally only to detect new
| followers; it is not displayed. A failed request keeps the last good data.
| `pausedRef.current === true` (an unfollow in progress) stops the list from
| being overwritten mid-update.
|
*/

function useLiveFollows(userId, pausedRef) {
  const [follows, setFollows] = useState(null);
  const [notice, setNotice] = useState(null);
  const prevFollowersRef = useRef(null);
  const inFlightRef = useRef(false);

  /* A different account starts from a clean baseline (no false "new follower"). */
  useEffect(() => {
    prevFollowersRef.current = null;
    inFlightRef.current = false;
    setFollows(null);
    setNotice(null);
  }, [userId]);

  const refetch = useCallback(async () => {
    if (!userId || inFlightRef.current) return;
    inFlightRef.current = true;

    try {
      const [followersRes, followingRes] = await Promise.allSettled([
        authedRequest({ method: 'get', url: `${API_BASE_URL}${FOLLOW_API.followers}` }),
        fetchFollowing(),
      ]);

      let followers = null;
      let latestName = null;

      if (followersRes.status === 'fulfilled') {
        const body = followersRes.value.data;
        followers = countOf(body?.followerCount, body?.followers);
        const latest = Array.isArray(body?.followers) ? body.followers[0]?.user : null;
        latestName = safeText(latest?.name).trim() || null;
      } else {
        console.warn(
          'Followers request failed:',
          followersRes.reason?.response?.status || followersRes.reason?.message
        );
      }

      const list = followingRes.status === 'fulfilled' ? followingRes.value : null;
      const applyList = list && !pausedRef.current;

      if (applyList) {
        setFollows((old) => (old && sameFollows(old, list) ? old : list));
      }

      if (followers !== null) {
        const prev = prevFollowersRef.current;
        prevFollowersRef.current = followers;
        if (prev !== null && followers > prev) {
          setNotice({ id: Date.now(), delta: followers - prev, total: followers, name: latestName });
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [userId, pausedRef]);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return undefined;
      refetch();
      const timer = setInterval(refetch, FOLLOW_POLL_MS);
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') refetch();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [userId, refetch])
  );

  const dismissNotice = useCallback(() => setNotice(null), []);

  return {
    follows,
    notice,
    dismissNotice,
    refetch,
  };
}

/*
|--------------------------------------------------------------------------
| PHOTOS OF FOLLOWED AGENTS
|--------------------------------------------------------------------------
| The follows route does not always include a photo, so for every followed
| agent that has none we read their public profile once
| (GET /api/users/:id/public) and remember the photo and name.
*/

const absoluteUrl = (value) => {
  const v = safeText(value).trim();
  if (!v) return null;
  if (/^(https?|file|data):/i.test(v)) return v;
  const base = safeText(API_BASE_URL).replace(/\/+$/, '');
  return `${base}${v.startsWith('/') ? '' : '/'}${v}`;
};

function useAgentPhotos(follows) {
  const [photos, setPhotos] = useState({}); // id -> { avatar, name }
  const requestedRef = useRef(new Set());

  const missingKey = follows
    .filter((f) => !f.avatar)
    .map((f) => f.id)
    .join(',');

  useEffect(() => {
    const ids = missingKey ? missingKey.split(',') : [];
    ids.forEach((id) => {
      if (requestedRef.current.has(id)) return;
      requestedRef.current.add(id);

      authedRequest({
        method: 'get',
        url: `${API_BASE_URL}/api/users/${encodeURIComponent(id)}/public`,
      })
        .then(({ data }) => {
          const u = data?.user || data?.profile || data || {};
          const avatar = absoluteUrl(
            u.profileImage || u.profileImageUrl || u.profilePicture || u.photoUrl || u.avatar || u.image
          );
          const name =
            [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
            safeText(u.name || u.fullName).trim();
          if (avatar || name) setPhotos((cur) => ({ ...cur, [id]: { avatar, name } }));
        })
        .catch(() => {
          requestedRef.current.delete(id); // try again on a later change
        });
    });
  }, [missingKey]);

  return photos;
}

/*
|--------------------------------------------------------------------------
| COVER PHOTO (read-only here; it is changed in Profile)
|--------------------------------------------------------------------------
|
| Uses the same device-stored key as Profile, then the hosted URL on the
| user record. Re-reads on focus so a new cover shows right after returning.
|
*/

function useCoverUri(user) {
  const userId = user?.id ? String(user.id) : null;
  const [localUri, setLocalUri] = useState(null);
  const [failedUri, setFailedUri] = useState(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return undefined;
      let cancelled = false;
      AsyncStorage.getItem(`${COVER_STORAGE_KEY}:${userId}`)
        .then((value) => {
          if (!cancelled) setLocalUri(value || null);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [userId])
  );

  const remoteUri =
    [user?.coverPhoto, user?.coverImage, user?.coverUrl, user?.cover].find(
      (v) => typeof v === 'string' && v.trim()
    ) || null;

  const coverUri = [localUri, remoteUri].find((u) => u && u !== failedUri) || null;
  const onImageError = useCallback(() => setFailedUri(coverUri), [coverUri]);

  return { coverUri, onImageError };
}

/*
|--------------------------------------------------------------------------
| PROFILE-STYLE HEADER PIECES
|--------------------------------------------------------------------------
*/

const CoverIconButton = ({ icon, label, onPress, light, style }) => (
  <TouchableOpacity
    style={[styles.coverIconButton, light && styles.coverIconButtonLight, style]}
    onPress={onPress}
    activeOpacity={0.8}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Ionicons name={icon} size={22} color={light ? C.ink : '#fff'} />
  </TouchableOpacity>
);

/* Edge-to-edge cover with a floating account button (top right). */
const CoverHeader = ({ topInset, coverUri, onAccount, onImageError }) => (
  <View style={[styles.cover, { height: COVER_HEIGHT + topInset + SHEET_OVERLAP }]}>
    {coverUri ? (
      <Image
        source={{ uri: coverUri }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        onError={onImageError}
      />
    ) : (
      <>
        <View style={styles.coverCircleA} />
        <View style={styles.coverCircleB} />
      </>
    )}

    <View style={[styles.coverTopBar, { top: topInset + 8 }]} pointerEvents="box-none">
      <CoverIconButton icon="person-outline" label="Open account" onPress={onAccount} />
    </View>
  </View>
);

/* Large overlapping avatar next to the name, verified badge and quick stats. */
const IdentityRow = ({
  name,
  avatarUri,
  verified,
  following,
  liked,
  unread,
  onOpenMessages,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUri]);

  return (
    <View style={styles.identityRow}>
      <View style={styles.avatarWrap}>
        {avatarUri && !failed ? (
          <Image
            source={{ uri: avatarUri }}
            style={styles.bigAvatar}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View style={[styles.bigAvatar, styles.bigAvatarFallback]}>
            <Text style={styles.bigAvatarInitial}>
              {safeText(name).trim().charAt(0).toUpperCase() || '?'}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.identityInfo}>
        <View style={styles.nameRow}>
          <Text style={styles.profileName} numberOfLines={1} accessibilityRole="header">
            {name || 'Your name'}
          </Text>
          {verified ? (
            <Ionicons
              name="checkmark-circle"
              size={20}
              color={C.primary}
              style={styles.verifiedIcon}
            />
          ) : null}
        </View>
        <Text style={styles.profileMeta}>
          <Text style={styles.profileMetaStrong}>{compactCount(following)}</Text>
          {' following  ·  '}
          <Text style={styles.profileMetaStrong}>{compactCount(liked)}</Text>
          {' liked  ·  '}
          <Text
            style={[styles.profileMetaStrong, unread > 0 && { color: C.danger }]}
            onPress={onOpenMessages}
            accessibilityRole="button"
            accessibilityLabel={`${unread} unread messages`}
          >
            {unread}
          </Text>
          {' unread'}
        </Text>
      </View>
    </View>
  );
};

/* Role line and email. */
const RoleLines = ({ email }) => (
  <View style={styles.roleBlock}>
    <View style={styles.roleLine}>
      <Ionicons name="home" size={18} color={C.ink} />
      <Text style={styles.roleText}>House hunter</Text>
    </View>
    {email ? (
      <View style={styles.roleLine}>
        <Ionicons name="mail-outline" size={18} color={C.body} />
        <Text style={styles.roleSubText} numberOfLines={1}>
          {email}
        </Text>
      </View>
    ) : null}
  </View>
);

/* Horizontal filter chips (same as Profile). */
const TabChips = ({ tabs, active, onChange }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.chipRow}
    style={styles.chipScroll}
  >
    {tabs.map((tab) => {
      const selected = tab.key === active;
      return (
        <TouchableOpacity
          key={tab.key}
          style={[styles.chip, selected && styles.chipActive]}
          onPress={() => onChange(tab.key)}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityState={{ selected }}
          accessibilityLabel={`${tab.label}, ${tab.count}`}
        >
          <Text style={[styles.chipText, selected && styles.chipTextActive]}>{tab.label}</Text>
          <View style={[styles.chipCount, selected && styles.chipCountActive]}>
            <Text style={[styles.chipCountText, selected && styles.chipCountTextActive]}>
              {tab.count}
            </Text>
          </View>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES (same look as PropertiesList)
|--------------------------------------------------------------------------
*/

const Pill = ({ icon, label, tone = 'light' }) => (
  <View style={[styles.pill, tone === 'gold' && styles.pillGold]}>
    {icon ? (
      <Ionicons name={icon} size={10} color={tone === 'light' ? C.goldDark : '#fff'} />
    ) : null}
    <Text style={[styles.pillText, tone !== 'light' && styles.pillTextOnColor]}>{label}</Text>
  </View>
);

const Avatar = ({ uri, name, size = 46 }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const dims = { width: size, height: size, borderRadius: size / 2 };

  return (
    <View style={[styles.avatarRing, dims]}>
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={[styles.avatarImage, dims]}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={[styles.avatarFallback, dims]}>
          <Text style={[styles.avatarInitials, { fontSize: size * 0.36 }]}>
            {getInitials(name)}
          </Text>
        </View>
      )}
    </View>
  );
};

/* Section title with optional count line and action. */
const SectionRow = ({ title, sub, actionLabel, onAction }) => (
  <View style={styles.sectionRow}>
    <View style={{ flex: 1 }}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      {sub ? <Text style={styles.sectionSub}>{sub}</Text> : null}
    </View>
    {actionLabel ? (
      <TouchableOpacity
        style={styles.viewAllBtn}
        onPress={onAction}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
      >
        <Text style={styles.viewAllText}>{actionLabel}</Text>
        <Ionicons name="arrow-forward" size={15} color={C.primary} />
      </TouchableOpacity>
    ) : null}
  </View>
);

const EmptyState = ({
  icon,
  title,
  text,
  color = C.primary,
  soft = C.primarySoft,
  buttonLabel,
  onPress,
}) => (
  <View style={styles.emptyWrap}>
    <View style={[styles.emptyIcon, { backgroundColor: soft }]}>
      <Ionicons name={icon} size={32} color={color} />
    </View>
    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.emptyText}>{text}</Text>
    {buttonLabel ? (
      <TouchableOpacity
        style={styles.emptyButton}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={buttonLabel}
      >
        <Text style={styles.emptyButtonText}>{buttonLabel}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

/* ---------- New follower banner ---------- */

const FollowerToast = ({ notice, topInset, onDismiss }) => {
  const y = useRef(new Animated.Value(TOAST_HIDDEN_Y)).current;

  useEffect(() => {
    if (!notice) return undefined;

    y.setValue(TOAST_HIDDEN_Y);
    Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();

    const timer = setTimeout(() => {
      Animated.timing(y, {
        toValue: TOAST_HIDDEN_Y,
        duration: 220,
        useNativeDriver: true,
      }).start(() => onDismiss());
    }, TOAST_VISIBLE_MS);

    return () => clearTimeout(timer);
  }, [notice, y, onDismiss]);

  if (!notice) return null;

  const title =
    notice.delta > 1
      ? `${notice.delta} new followers`
      : notice.name
        ? `${notice.name} started following you`
        : 'You have a new follower';

  return (
    <Animated.View
      style={[styles.toast, SHADOW, { top: topInset + 8, transform: [{ translateY: y }] }]}
      accessibilityLiveRegion="polite"
    >
      <TouchableOpacity
        style={styles.toastInner}
        onPress={onDismiss}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={`${title}. Dismiss`}
      >
        <View style={styles.toastIcon}>
          <Ionicons name="person-add" size={18} color={C.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.toastTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.toastSub}>
            {notice.total} {notice.total === 1 ? 'follower' : 'followers'} now
          </Text>
        </View>
        <Ionicons name="close" size={18} color={C.muted} />
      </TouchableOpacity>
    </Animated.View>
  );
};

/* ---------- Skeleton ---------- */

const Shimmer = ({ style }) => {
  const pulse = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.85, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return <Animated.View style={[styles.shimmerBlock, style, { opacity: pulse }]} />;
};

const SkeletonCard = () => (
  <View style={[styles.rowShadow, SHADOW_SOFT]}>
    <View style={styles.row}>
      <View style={styles.rowMain}>
        <Shimmer style={styles.skeletonThumb} />
        <View style={styles.rowBody}>
          <Shimmer style={styles.skeletonTitle} />
          <Shimmer style={styles.skeletonLine} />
          <Shimmer style={styles.skeletonPrice} />
        </View>
      </View>
    </View>
  </View>
);

/*
|--------------------------------------------------------------------------
| COMPACT PROPERTY CARD (same layout as PropertiesList)
|--------------------------------------------------------------------------
*/

const DashboardCard = memo(function DashboardCard({ item, onOpen, onUnlike, busy }) {
  const image = getImageUrls(item)[0];
  const facts = getFacts(item);
  const created = toDate(item?.createdAt);
  const rent = isRent(item);
  const priced = hasPrice(item);
  const title = safeText(item?.title) || 'Untitled property';
  const location = getLocationLabel(item);

  const meta = [
    facts.beds ? `${facts.beds} ${facts.beds === 1 ? 'Bed' : 'Beds'}` : null,
    facts.baths ? `${facts.baths} ${facts.baths === 1 ? 'Bath' : 'Baths'}` : null,
    facts.area ? `${formatAmount(facts.area)} ${facts.areaUnit}` : null,
  ]
    .filter(Boolean)
    .slice(0, 2);
  if (!onUnlike && created) meta.push(timeAgo(created));

  return (
    <View style={[styles.rowShadow, SHADOW_SOFT]}>
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.rowMain}
          activeOpacity={0.9}
          onPress={() => onOpen(item)}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${getPriceLabel(item)}. View details`}
        >
          <View style={styles.rowThumb}>
            {image ? (
              <Image source={{ uri: image }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
              <Ionicons name="image-outline" size={22} color={C.muted} />
            )}
            {item?.featured || isNewListing(created) ? (
              <View style={styles.rowThumbTag} pointerEvents="none">
                <Pill
                  icon={item?.featured ? 'star' : 'sparkles'}
                  label={item?.featured ? 'Featured' : 'New'}
                  tone={item?.featured ? 'gold' : 'light'}
                />
              </View>
            ) : null}
          </View>

          <View style={styles.rowBody}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {title}
            </Text>
            {location ? (
              <View style={styles.rowLocation}>
                <Ionicons name="location" size={12} color={C.muted} />
                <Text style={styles.rowLocationText} numberOfLines={1}>
                  {location}
                </Text>
              </View>
            ) : null}
            <View style={styles.rowPriceLine}>
              <Text style={[styles.rowPrice, !priced && styles.priceOnRequest]} numberOfLines={1}>
                {getPriceLabel(item)}
                {rent && priced ? <Text style={styles.rowPriceUnit}>/mo</Text> : null}
              </Text>
              {item?.purpose ? (
                <View style={[styles.rowTag, rent ? styles.purposeTagRent : styles.purposeTagSale]}>
                  <Text
                    style={[
                      styles.rowTagText,
                      rent ? styles.purposeTagTextRent : styles.purposeTagTextSale,
                    ]}
                  >
                    {rent ? 'Rent' : 'Sale'}
                  </Text>
                </View>
              ) : null}
            </View>
            {meta.length > 0 ? (
              <Text style={styles.rowMeta} numberOfLines={1}>
                {meta.join('  ·  ')}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>

        {onUnlike ? (
          <TouchableOpacity
            style={styles.rowHeart}
            onPress={() => onUnlike(item)}
            disabled={busy}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${title} from liked properties`}
            accessibilityState={{ busy: !!busy, disabled: !!busy }}
          >
            {busy ? (
              <ActivityIndicator size="small" color={C.danger} />
            ) : (
              <Ionicons name="heart" size={18} color={C.danger} />
            )}
          </TouchableOpacity>
        ) : (
          <Ionicons name="chevron-forward" size={16} color={C.muted} style={styles.rowChevron} />
        )}
      </View>
    </View>
  );
});

/* Followed agent, using the same card chrome and the Following pill. */
const AgentCard = memo(function AgentCard({ agent, onOpen, onUnfollow, busy }) {
  const count = agent.listingCount;

  return (
    <View style={[styles.postShadow, SHADOW_SOFT]}>
      <View style={[styles.post, styles.agentCard]}>
        <TouchableOpacity
          style={styles.agentCardMain}
          onPress={() => onOpen(agent)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`View ${agent.name}'s profile`}
        >
          <Avatar uri={agent.avatar} name={agent.name} size={52} />
          <View style={styles.agentCardBody}>
            <Text style={styles.postTitle} numberOfLines={1}>
              {agent.name}
            </Text>
            <Text style={styles.agentCardMeta} numberOfLines={1}>
              {count > 0 ? `${count} ${count === 1 ? 'listing' : 'listings'}` : 'Agent / landlord'}
              {agent.latestTitle ? `  ·  ${agent.latestTitle}` : ''}
            </Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.followBtn, styles.followBtnActive]}
          onPress={() => onUnfollow(agent)}
          disabled={busy}
          activeOpacity={0.75}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={`Unfollow ${agent.name}`}
        >
          {busy ? (
            <ActivityIndicator size="small" color={C.primary} />
          ) : (
            <>
              <Ionicons name="checkmark" size={13} color={C.primary} />
              <Text style={[styles.followBtnText, styles.followBtnTextActive]}>Following</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| SCREEN
|--------------------------------------------------------------------------
*/

export default function ClientDashboardScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user, isLoading: authLoading, unreadCounts } = useAuth();

  const currentUserId = user?.id ? String(user.id) : null;
  const displayName = getUserName(user);
  const avatarUri = getUserAvatar(user);
  const email = safeText(user?.email);
  const verified = user?.emailVerified === true || user?.isEmailVerified === true;

  const cover = useCoverUri(user);

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  const [favorites, setFavorites] = useState([]);
  const [follows, setFollows] = useState([]);
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('liked'); // liked | following | new

  const [unlikeBusyId, setUnlikeBusyId] = useState(null);
  const [unfollowBusyId, setUnfollowBusyId] = useState(null);

  const hasLoadedRef = useRef(false);

  /* Set while an unfollow is in flight so a poll cannot put the agent back. */
  const followMutatingRef = useRef(false);
  const live = useLiveFollows(currentUserId, followMutatingRef);

  /* The poll is the source of truth for the following list. */
  useEffect(() => {
    if (live.follows && !followMutatingRef.current) setFollows(live.follows);
  }, [live.follows]);

  /* Bottom tab bar metrics (same as PropertiesList). */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  const tabBottomPad = SPACE.xxxl + tabBarHeight;

  /* ---------- Auto-hiding tab bar ---------- */

  const tabHidden = useRef(new Animated.Value(0)).current;
  const tabsHiddenRef = useRef(false);
  const lastScrollY = useRef(0);

  const tabBarTranslateY = tabHidden.interpolate({
    inputRange: [0, 1],
    outputRange: [0, tabBarHeight],
  });

  const setTabsHidden = useCallback(
    (hidden) => {
      if (tabsHiddenRef.current === hidden) return;
      tabsHiddenRef.current = hidden;
      Animated.timing(tabHidden, {
        toValue: hidden ? 1 : 0,
        duration: TAB_ANIM_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    },
    [tabHidden]
  );

  const handleScroll = useCallback(
    (e) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const y = contentOffset.y;
      const maxY = contentSize.height - layoutMeasurement.height;
      const delta = y - lastScrollY.current;
      lastScrollY.current = y;

      if (maxY <= 0 || y <= SCROLL_TOP_ZONE) {
        setTabsHidden(false);
        return;
      }
      if (y > maxY) return;
      if (Math.abs(delta) < SCROLL_DELTA) return;

      setTabsHidden(delta > 0);
    },
    [setTabsHidden]
  );

  /* ---------- Navigation ---------- */

  const goTo = useCallback(
    (names, params) => {
      let nav = navigation;
      while (nav) {
        const registered = nav.getState?.()?.routeNames || [];
        const name = names.find((n) => registered.includes(n));
        if (name) {
          nav.navigate(name, params);
          return true;
        }
        nav = nav.getParent();
      }
      console.warn(`ClientDashboard: no route found (tried ${names.join(', ')})`);
      return false;
    },
    [navigation]
  );

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else goTo(ROUTE_NAMES.list);
  }, [navigation, goTo]);

  /* Back to the home screen (optionally on one of its in-screen tabs). */
  const goHome = useCallback(
    (initialTab = 'properties') => {
      const ok = goTo(ROUTE_NAMES.list, { initialTab, navKey: Date.now() });
      if (!ok) goBack();
    },
    [goTo, goBack]
  );

  const openDetails = useCallback(
    (property) => {
      const propertyId = getPropertyId(property);
      if (!propertyId) {
        Alert.alert('Property unavailable', 'This listing does not have a valid ID.');
        return;
      }
      goTo(ROUTE_NAMES.details, { propertyId, property });
    },
    [goTo]
  );

  /* Public profile of a followed agent (photo + details). */
  const openAgentProfile = useCallback(
    (agent) => {
      const ok = goTo(ROUTE_NAMES.userProfile, {
        userId: agent.id,
        user: { id: agent.id, name: agent.name, profileImage: agent.avatar || undefined },
      });
      if (!ok) Alert.alert('Profile unavailable', 'The profile screen could not be opened.');
    },
    [goTo]
  );

  const openMessages = useCallback(() => goTo(ROUTE_NAMES.chatList), [goTo]);
  const openNews = useCallback(() => goTo(ROUTE_NAMES.news), [goTo]);

  const openAccount = useCallback(() => {
    const ok = goTo(ROUTE_NAMES.profile);
    if (!ok) {
      Alert.alert('Account unavailable', 'The account screen could not be opened.');
    }
  }, [goTo]);

  /* ---------- Data ---------- */

  const load = useCallback(
    async (isRefresh = false) => {
      if (!currentUserId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (isRefresh) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);
      setError('');

      // Each request is independent, so one failing never blanks the others.
      const [favRes, followRes, propRes] = await Promise.allSettled([
        authedRequest({ method: 'get', url: `${API_BASE_URL}/api/favorites/${currentUserId}` }),
        fetchFollowing(),
        fetchPropertiesPage({ limit: PAGE_SIZE }),
      ]);

      if (favRes.status === 'fulfilled') {
        setFavorites(
          Array.isArray(favRes.value.data?.favorites) ? favRes.value.data.favorites : []
        );
      } else {
        console.error('Dashboard favorites failed:', favRes.reason?.message || favRes.reason);
      }

      if (followRes.status === 'fulfilled') {
        setFollows(followRes.value);
      } else {
        console.error('Dashboard follows failed:', followRes.reason?.message || followRes.reason);
      }

      if (propRes.status === 'fulfilled') {
        setProperties(Array.isArray(propRes.value?.properties) ? propRes.value.properties : []);
      }

      if (favRes.status === 'rejected' && followRes.status === 'rejected') {
        setError('Could not load your dashboard. Check your connection and pull down to retry.');
      }

      hasLoadedRef.current = true;
      setLoading(false);
      setRefreshing(false);
    },
    [currentUserId]
  );

  useFocusEffect(
    useCallback(() => {
      if (!authLoading) load(false);
    }, [authLoading, load])
  );

  /* ---------- Derived data ---------- */

  const likedProperties = useMemo(() => {
    const liveProps = new Map(properties.map((p) => [getPropertyId(p), p]));
    return favorites
      .map((f) => liveProps.get(getPropertyId(f?.property)) || f?.property)
      .filter(Boolean);
  }, [favorites, properties]);

  const agentPhotos = useAgentPhotos(follows);

  const followingAgents = useMemo(() => {
    const byAgent = new Map();
    properties.forEach((p) => {
      const id = getAgentId(p);
      if (!id) return;
      if (!byAgent.has(id)) byAgent.set(id, []);
      byAgent.get(id).push(p);
    });

    return follows.map((f) => {
      const theirs = byAgent.get(f.id) || [];
      const nameFromListings = theirs.map(getAgentName).find(Boolean) || '';
      return {
        id: f.id,
        name: f.name || agentPhotos[f.id]?.name || nameFromListings || 'Agent / Landlord',
        avatar:
          f.avatar || agentPhotos[f.id]?.avatar || theirs.map(getAgentPhoto).find(Boolean) || null,
        // Prefer the server's total; fall back to what is loaded on this device.
        listingCount: f.listingCount ?? theirs.length,
        latestTitle: safeText(theirs[0]?.title),
      };
    });
  }, [follows, properties, agentPhotos]);

  const newFromFollowing = useMemo(() => {
    if (!follows.length) return [];
    const ids = new Set(follows.map((f) => f.id));
    return properties.filter((p) => ids.has(getAgentId(p))).slice(0, NEW_FROM_FOLLOWING);
  }, [follows, properties]);

  /* ---------- Actions ---------- */

  const unlike = useCallback(
    async (property) => {
      const propertyId = getPropertyId(property);
      if (!propertyId || !currentUserId || unlikeBusyId) return;

      const snapshot = favorites;
      setUnlikeBusyId(propertyId);
      setFavorites((cur) => cur.filter((f) => getPropertyId(f?.property) !== propertyId));

      try {
        await authedRequest({
          method: 'delete',
          url: `${API_BASE_URL}/api/favorites/remove`,
          data: { userId: currentUserId, propertyId },
        });
      } catch (err) {
        console.error('Dashboard unlike failed:', err?.response?.data || err?.message || err);
        setFavorites(snapshot);
        Alert.alert('Could not update', 'Failed to remove this property. Please try again.');
      } finally {
        setUnlikeBusyId(null);
      }
    },
    [currentUserId, favorites, unlikeBusyId]
  );

  const unfollow = useCallback(
    (agent) => {
      if (unfollowBusyId) return;

      Alert.alert('Unfollow?', `Stop following ${agent.name}?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unfollow',
          style: 'destructive',
          onPress: async () => {
            const snapshot = follows;
            followMutatingRef.current = true;
            setUnfollowBusyId(agent.id);
            setFollows((cur) => cur.filter((f) => f.id !== agent.id));

            try {
              await authedRequest({
                method: 'delete',
                url: `${API_BASE_URL}${FOLLOW_API.remove(agent.id)}`,
              });
            } catch (err) {
              console.error(
                'Dashboard unfollow failed:',
                err?.response?.data || err?.message || err
              );
              setFollows(snapshot);
              Alert.alert('Could not update', 'Failed to unfollow. Please try again.');
            } finally {
              followMutatingRef.current = false;
              setUnfollowBusyId(null);
              live.refetch();
            }
          },
        },
      ]);
    },
    [follows, unfollowBusyId, live]
  );

  /* ---------- Bottom tabs ---------- */

  const TABS = [
    {
      key: 'properties',
      label: 'Explore',
      icon: 'home',
      iconOff: 'home-outline',
      onPress: () => goHome('properties'),
    },
    {
      key: 'search',
      label: 'Search',
      icon: 'search',
      iconOff: 'search-outline',
      onPress: () => goHome('search'),
    },
    { key: 'news', label: 'News', icon: 'newspaper', iconOff: 'newspaper-outline', onPress: openNews },
    { key: 'dashboard', label: 'Dashboard', icon: 'grid', iconOff: 'grid-outline', active: true },
  ];

  const DASH_TABS = [
    { key: 'liked', label: 'Liked', count: likedProperties.length },
    { key: 'following', label: 'Following', count: followingAgents.length },
    { key: 'new', label: 'New', count: newFromFollowing.length },
  ];

  const initialLoading = authLoading || (loading && !hasLoadedRef.current);

  const tabBar = (
    <Animated.View
      style={[
        styles.bottomTabBar,
        {
          height: tabBarHeight,
          paddingBottom: Math.max(insets.bottom, SPACE.sm),
          transform: [{ translateY: tabBarTranslateY }],
        },
      ]}
      accessibilityRole="tablist"
    >
      {TABS.map((tab) => {
        const active = !!tab.active;
        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.bottomTabItem}
            onPress={tab.onPress}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.label}
          >
            <Ionicons
              name={active ? tab.icon : tab.iconOff}
              size={24}
              color={active ? C.primary : C.body}
            />
            <Text
              style={[styles.bottomTabLabel, active && styles.bottomTabLabelActive]}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </Animated.View>
  );

  /* ---------- Tab content ---------- */

  const renderContent = () => {
    if (initialLoading) {
      return (
        <View style={{ paddingTop: SPACE.xl }}>
          {[0, 1, 2].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </View>
      );
    }

    if (activeTab === 'liked') {
      return (
        <>
          <View style={styles.sectionWrap}>
            <SectionRow
              title="Liked properties"
              sub={`${likedProperties.length} saved ${
                likedProperties.length === 1 ? 'property' : 'properties'
              }`}
            />
          </View>
          {likedProperties.length === 0 ? (
            <EmptyState
              icon="heart-outline"
              color={C.danger}
              soft={C.dangerSoft}
              title="No liked properties yet"
              text="Tap the heart on any listing to save it here."
              buttonLabel="Browse properties"
              onPress={() => goHome('properties')}
            />
          ) : (
            likedProperties.map((p) => (
              <DashboardCard
                key={getPropertyId(p)}
                item={p}
                onOpen={openDetails}
                onUnlike={unlike}
                busy={unlikeBusyId === getPropertyId(p)}
              />
            ))
          )}
        </>
      );
    }

    if (activeTab === 'following') {
      return (
        <>
          <View style={styles.sectionWrap}>
            <SectionRow
              title="Following"
              sub={`${followingAgents.length} ${followingAgents.length === 1 ? 'agent' : 'agents'}`}
            />
          </View>
          {followingAgents.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title="Not following anyone yet"
              text="Follow agents and landlords from their listings to keep track of them here."
              buttonLabel="Find agents"
              onPress={() => goHome('properties')}
            />
          ) : (
            followingAgents.map((a) => (
              <AgentCard
                key={a.id}
                agent={a}
                onOpen={openAgentProfile}
                onUnfollow={unfollow}
                busy={unfollowBusyId === a.id}
              />
            ))
          )}
        </>
      );
    }

    return (
      <>
        <View style={styles.sectionWrap}>
          <SectionRow
            title="New from agents you follow"
            sub={`${newFromFollowing.length} latest ${
              newFromFollowing.length === 1 ? 'listing' : 'listings'
            }`}
          />
        </View>
        {newFromFollowing.length === 0 ? (
          <EmptyState
            icon="sparkles-outline"
            title={followingAgents.length === 0 ? 'Nothing to show yet' : 'No new listings'}
            text={
              followingAgents.length === 0
                ? 'Follow agents and landlords to see their latest listings here.'
                : 'New listings from agents you follow will appear here.'
            }
            buttonLabel={followingAgents.length === 0 ? 'Find agents' : undefined}
            onPress={() => goHome('properties')}
          />
        ) : (
          newFromFollowing.map((p) => (
            <DashboardCard key={getPropertyId(p)} item={p} onOpen={openDetails} />
          ))
        )}
      </>
    );
  };

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: tabBottomPad }]}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={C.primary}
            colors={[C.primary]}
            progressViewOffset={insets.top}
          />
        }
      >
        <CoverHeader
          topInset={insets.top}
          coverUri={cover.coverUri}
          onAccount={openAccount}
          onImageError={cover.onImageError}
        />

        <View style={styles.sheet}>
          <View style={styles.sheetPad}>
            <IdentityRow
              name={displayName}
              avatarUri={avatarUri}
              verified={verified}
              following={followingAgents.length}
              liked={likedProperties.length}
              unread={totalUnread}
              onOpenMessages={openMessages}
            />
            <RoleLines email={email} />
          </View>

          {error ? (
            <View style={styles.errorBanner}>
              <Ionicons name="cloud-offline-outline" size={18} color={C.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {/* ---------- Chips: Liked | Following | New ---------- */}
          <TabChips tabs={DASH_TABS} active={activeTab} onChange={setActiveTab} />

          {renderContent()}

          <Text style={styles.versionText}>Interpark · client</Text>
        </View>
      </ScrollView>

      <FollowerToast
        notice={live.notice}
        topInset={insets.top}
        onDismiss={live.dismissNotice}
      />

      {tabBar}
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.surface },
  scrollContent: { flexGrow: 1 },

  /* Cover */
  cover: { width: '100%', backgroundColor: C.primary, overflow: 'hidden' },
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
  coverTopBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  coverIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverIconButtonLight: { backgroundColor: 'rgba(255,255,255,0.95)' },

  /* Sheet (rounded white body overlapping the cover) */
  sheet: {
    flexGrow: 1,
    marginTop: -SHEET_OVERLAP,
    borderTopLeftRadius: R.sheet,
    borderTopRightRadius: R.sheet,
    backgroundColor: C.surface,
  },
  sheetPad: { paddingHorizontal: LIST_PADDING },

  /* Identity row */
  identityRow: { flexDirection: 'row', alignItems: 'flex-start' },
  avatarWrap: { width: AVATAR_SIZE, height: AVATAR_SIZE, marginTop: -AVATAR_SIZE / 2 },
  bigAvatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: C.primarySoft,
    borderWidth: 4,
    borderColor: C.surface,
  },
  bigAvatarFallback: { alignItems: 'center', justifyContent: 'center' },
  bigAvatarInitial: { fontSize: 36, fontWeight: '800', color: C.primary },
  identityInfo: { flex: 1, marginLeft: 16, paddingTop: 14 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  profileName: {
    flexShrink: 1,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: C.ink,
  },
  verifiedIcon: { marginLeft: 6 },
  profileMeta: { marginTop: 6, fontSize: 14, lineHeight: 20, color: C.body },
  profileMetaStrong: { fontWeight: '700', color: C.ink },

  /* New follower banner */
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 20,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    ...Platform.select({ android: { elevation: 10 } }),
  },
  toastInner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  toastIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastTitle: { fontSize: 14, fontWeight: '800', color: C.ink },
  toastSub: { marginTop: 1, fontSize: 12.5, color: C.body },

  /* Role lines */
  roleBlock: { marginTop: SPACE.lg, gap: 8 },
  roleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleText: { fontSize: 15, fontWeight: '700', color: C.ink },
  roleSubText: { flex: 1, fontSize: 14, color: C.body },

  errorBanner: {
    marginHorizontal: LIST_PADDING,
    marginTop: SPACE.lg,
    padding: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    borderRadius: R.md,
    backgroundColor: C.dangerSoft,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, color: C.danger, fontWeight: '600' },

  /* Small avatar (agent cards) */
  avatarRing: { padding: 2, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  avatarImage: { backgroundColor: C.primarySoft },
  avatarFallback: { backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontWeight: '800', color: C.primary },

  /* Chips (same as Profile, with a count) */
  chipScroll: { marginTop: SPACE.xl, flexGrow: 0 },
  chipRow: { paddingHorizontal: LIST_PADDING, gap: 8 },
  chip: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: R.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  chipActive: { backgroundColor: C.primarySoft },
  chipText: { fontSize: 16, fontWeight: '600', color: C.muted },
  chipTextActive: { color: C.primary, fontWeight: '800' },
  chipCount: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipCountActive: { backgroundColor: C.primary },
  chipCountText: { fontSize: 11.5, fontWeight: '800', color: C.muted },
  chipCountTextActive: { color: '#fff' },

  /* Sections */
  sectionWrap: { marginTop: SPACE.xl, paddingHorizontal: LIST_PADDING },
  sectionRow: {
    marginBottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: C.ink },
  sectionSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
  viewAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  viewAllText: { fontSize: 14, fontWeight: '700', color: C.primary },

  /* Compact property row */
  rowShadow: {
    marginHorizontal: LIST_PADDING,
    marginBottom: SPACE.sm + 2,
    borderRadius: R.md,
    backgroundColor: C.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACE.sm + 2,
    gap: SPACE.sm,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minWidth: 0 },
  rowThumb: {
    width: ROW_THUMB,
    height: ROW_THUMB,
    borderRadius: R.sm + 2,
    overflow: 'hidden',
    backgroundColor: '#DCE4E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowThumbTag: { position: 'absolute', top: 4, left: 4 },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14.5, lineHeight: 19, fontWeight: '800', color: C.ink },
  rowLocation: { marginTop: 1, flexDirection: 'row', alignItems: 'center', gap: 3 },
  rowLocationText: { flex: 1, fontSize: 12, color: C.muted },
  rowPriceLine: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowPrice: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '800', color: C.primary },
  rowPriceUnit: { fontSize: 11.5, fontWeight: '700', color: C.primary },
  rowTag: {
    paddingHorizontal: 7,
    height: 18,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTagText: { fontSize: 10.5, fontWeight: '700' },
  rowMeta: { marginTop: 3, fontSize: 11.5, fontWeight: '500', color: C.muted },
  rowHeart: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowChevron: { marginRight: 2 },

  /* Card chrome (agent cards) */
  postShadow: {
    marginHorizontal: LIST_PADDING,
    marginBottom: CARD_GAP,
    borderRadius: R.lg,
    backgroundColor: C.surface,
  },
  post: {
    borderRadius: R.lg,
    backgroundColor: C.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.line,
  },
  postTitle: { fontSize: 15.5, lineHeight: 21, fontWeight: '800', color: C.ink },
  priceOnRequest: { fontSize: 14, fontWeight: '700', color: C.body },
  purposeTagRent: { backgroundColor: C.successSoft },
  purposeTagSale: { backgroundColor: C.primarySoft },
  purposeTagTextRent: { color: C.success },
  purposeTagTextSale: { color: C.primary },

  /* Followed agent card */
  agentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.md,
  },
  agentCardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minWidth: 0 },
  agentCardBody: { flex: 1, minWidth: 0 },
  agentCardMeta: { marginTop: 1, fontSize: 12.5, color: C.muted },

  /* Follow pill */
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minWidth: 88,
    height: 28,
    paddingHorizontal: SPACE.sm + 2,
    borderRadius: R.pill,
    backgroundColor: C.primary,
    borderWidth: 1,
    borderColor: C.primary,
  },
  followBtnActive: { backgroundColor: C.primarySoft, borderColor: C.primarySoft },
  followBtnText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2, color: '#fff' },
  followBtnTextActive: { color: C.primary },

  /* Pills on the thumbnail */
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    height: 20,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  pillGold: { backgroundColor: C.goldDark },
  pillText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2, color: C.ink },
  pillTextOnColor: { color: '#fff' },

  /* Empty state */
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl + LIST_PADDING,
    paddingVertical: SPACE.xxxl,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink, textAlign: 'center' },
  emptyText: { marginTop: SPACE.sm, textAlign: 'center', ...TYPE.body, color: C.body },
  emptyButton: {
    marginTop: SPACE.xl,
    paddingHorizontal: SPACE.xl + 2,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  /* Skeleton */
  shimmerBlock: { backgroundColor: '#E1EBEC', borderRadius: R.sm },
  skeletonThumb: { width: ROW_THUMB, height: ROW_THUMB, borderRadius: R.sm + 2 },
  skeletonTitle: { width: '75%', height: 15, marginBottom: 6 },
  skeletonLine: { width: '55%', height: 11, marginBottom: 8 },
  skeletonPrice: { width: '40%', height: 16 },

  versionText: { marginTop: SPACE.xl + 2, textAlign: 'center', fontSize: 11.5, color: C.muted },

  /* Bottom tab bar */
  bottomTabBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: C.surface,
    paddingHorizontal: SPACE.sm,
    paddingTop: TAB_TOP_PAD,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    borderTopWidth: 1,
    borderColor: C.line,
    zIndex: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#0B2530',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
      },
      android: { elevation: 12 },
    }),
  },
  bottomTabItem: {
    flex: 1,
    height: TAB_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  bottomTabLabel: { fontSize: 11.5, fontWeight: '600', color: C.body },
  bottomTabLabelActive: { color: C.primary, fontWeight: '800' },
});
/**
 * src/screens/UserProfile.js  (public profile of an agent / landlord / member)
 *
 * Same look as Profile.js and AgentProfile.js:
 *   - edge-to-edge cover photo with a floating back button
 *   - rounded white sheet with a large overlapping avatar, name and quick stats
 *   - role / business / town lines
 *   - stat strip: followers, properties listed, member since
 *   - "About" and "Details" sections (business, town, licence and more)
 *
 * Read-only: no editing, camera buttons or private data. The phone number is
 * released by the server only to viewers whose subscription allows it.
 *
 * Followers are live: any signed-in viewer (client, agent or landlord) reads
 * GET /api/follows/agent/:agentId, which returns { followerCount }. On your
 * own profile the screen reads GET /api/follows/followers instead. The number
 * is refreshed every 15 seconds while the screen is focused, when the app
 * returns to the foreground, and on pull-to-refresh. The public profile's
 * followersCount is only a fallback.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/authApi';
import { API_BASE_URL } from '../config/api';
import { C, SPACE, prettyPhone } from '../components/ProfileShell';

/* ===========================================================================
 * CONFIGURATION AND DESIGN TOKENS (same values as Profile.js / AgentProfile.js)
 * ========================================================================= */

const COVER_HEIGHT = 190;
const AVATAR_SIZE = 120;
const SHEET_OVERLAP = 28;
const REQUEST_TIMEOUT_MS = 15000;

/*
 * Live follower numbers.
 *   Your own profile  -> GET /api/follows/followers  (and /api/follows/following)
 *   Someone else's    -> GET /api/follows/agent/:agentId   (works for every role)
 */
const FOLLOW_POLL_MS = 15000;
const OWN_FOLLOWERS_PATH = '/api/follows/followers';
const OWN_FOLLOWING_PATH = '/api/follows/following';
const OTHER_FOLLOWERS_PATHS = (id) => [`/api/follows/agent/${encodeURIComponent(id)}`];

/** Roles that count as "agent side" (they always show business and town). */
const AGENT_SIDE_ROLES = ['AGENT', 'AGENT_LANDLORD', 'LANDLORD'];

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

const RADIUS = Object.freeze({ sm: 8, md: 12, lg: 16, sheet: 28, pill: 999 });

/* ===========================================================================
 * HELPERS
 * ========================================================================= */

const str = (value) => {
  if (value === null || value === undefined) return '';
  return String(value).trim();
};

const isEmpty = (v) => v === '' || v === null || v === undefined;

const parseDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatMonthYear = (value) => {
  const date = parseDate(value);
  if (!date) return '';
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};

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
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return null;
};

// Relative image paths (e.g. "/uploads/a.jpg") cannot be loaded by <Image>.
const toAbsoluteUrl = (value) => {
  const v = str(value);
  if (!v) return '';
  if (/^(https?:|data:|file:)/i.test(v)) return v;
  const base = str(API_BASE_URL).replace(/\/+$/, '');
  return `${base}${v.startsWith('/') ? '' : '/'}${v}`;
};

const getRoleLabel = (role) => {
  switch (role) {
    case 'AGENT_LANDLORD':
      return 'Agent / Landlord';
    case 'AGENT':
      return 'Real Estate Agent';
    case 'LANDLORD':
      return 'Property Landlord';
    case 'CLIENT':
      return 'House hunter';
    case 'ADMIN':
      return 'Admin';
    case '':
    case undefined:
    case null:
      return 'Interpark Member';
    default:
      return role
        .toLowerCase()
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
  }
};

/*
 * Number of properties the user has listed. Accepts the common field names a
 * backend uses, numeric strings, or a properties / listings array. Returns
 * null when the server sent nothing usable (shown as "—", never as a wrong 0).
 */
const pickCount = (u) => {
  const candidates = [
    u.listingsCount,
    u.listings_count,
    u.propertiesCount,
    u.properties_count,
    u.propertyCount,
    u.property_count,
    u.totalListings,
    u.totalProperties,
    u._count?.properties,
    u._count?.listings,
  ];

  for (const value of candidates) {
    if (value === null || value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }

  if (Array.isArray(u.properties)) return u.properties.length;
  if (Array.isArray(u.listings)) return u.listings.length;

  return null;
};

/*
 * Number of followers. Same rules as pickCount: numeric fields, numeric
 * strings, or a followers array. Returns null when the server sent nothing
 * usable (shown as "—").
 */
const pickFollowers = (u) => {
  const candidates = [
    u.followersCount,
    u.followers_count,
    u.followerCount,
    u.follower_count,
    u.totalFollowers,
    u._count?.followers,
    u.stats?.followers,
    u.stats?.followersCount,
    u.counts?.followers,
    u.counts?.followersCount,
  ];

  for (const value of candidates) {
    if (value === null || value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }

  if (Array.isArray(u.followers)) return u.followers.length;

  return null;
};

const normalise = (u) => {
  if (!u || typeof u !== 'object') return null;

  const first = str(u.firstName || u.firstname);
  const last = str(u.lastName || u.lastname);

  const name =
    [first, last].filter(Boolean).join(' ') ||
    str(u.name || u.fullName || u.full_name || u.username);

  const phone = str(u.phone || u.phoneNumber || u.phone_number);

  return {
    id: str(u.id || u._id || u.userId),
    name,
    photo: toAbsoluteUrl(u.profileImage || u.profile_image || u.avatar || u.image || u.photo),
    cover: toAbsoluteUrl(u.coverPhoto || u.coverImage || u.coverUrl || u.cover),
    role: str(u.role).toUpperCase(),
    bio: str(u.bio || u.about || u.description),
    // Business / agency name (AgentProfile saves it as agencyName).
    company: str(
      u.company ||
        u.businessName ||
        u.business_name ||
        u.agencyName ||
        u.agency_name ||
        u.agency
    ),
    // Town / city (AgentProfile saves it as city).
    city: str(u.city || u.town),
    // Wider area (county / address), shown separately when it differs from the town.
    location: str(u.location || u.county || u.address),
    agentNumber: str(u.agentNumber || u.agent_number || u.licenceNumber || u.licenseNumber),
    phone,
    // The server says whether a number exists even when it hides it.
    hasPhone: typeof u.hasPhone === 'boolean' ? u.hasPhone : Boolean(phone),
    createdAt: u.createdAt || u.created_at || null,
    listingsCount: pickCount(u),
    followersCount: pickFollowers(u),
  };
};

// Fetched values replace old ones, but empty fetched values never wipe out
// something we already know (e.g. the preview passed from the listing).
const mergeProfiles = (previous, next) => {
  const merged = { ...(previous || {}) };
  Object.keys(next).forEach((key) => {
    if (!isEmpty(next[key])) merged[key] = next[key];
  });
  return merged;
};

const getAuthHeaders = async () => {
  const token = await tokenStore.getAccess();

  if (!token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };
};

/*
 * Clients can always read their own "following" list. If the entry for the
 * person being viewed carries a follower total, use it. Returns a number or null.
 * (Only used when the follower route above gives no number.)
 */
const followersFromFollowingList = (data, profileId) => {
  const list = Array.isArray(data)
    ? data
    : data?.following || data?.follows || data?.data || [];
  if (!Array.isArray(list)) return null;

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const who = entry.agent || entry.user || entry.following || {};
    const id = str(entry.agentId ?? entry.agentLandlordId ?? entry.followingId ?? who.id ?? entry.id);
    if (id !== profileId) continue;

    return countOf(
      who.followersCount,
      who.followerCount,
      who.followers_count,
      who._count?.followers,
      who.stats?.followers,
      entry.followersCount,
      entry.followerCount,
      who.followers
    );
  }
  return null;
};

/*
 * Live follower (and, on your own profile, following) numbers.
 * Returns { followers, following } where each is a number or null until the
 * first answer. null means "unknown": the caller falls back to the profile.
 * A failed request keeps the last number that was shown.
 */
function useLiveFollowCounts(profileId, isSelf) {
  const [counts, setCounts] = useState({ followers: null, following: null });
  const deadPathsRef = useRef(new Set()); // routes the server answered 404 for
  const inFlightRef = useRef(false);
  const warnedRef = useRef(false);

  useEffect(() => {
    warnedRef.current = false;
    deadPathsRef.current = new Set();
    inFlightRef.current = false;
    setCounts({ followers: null, following: null });
  }, [profileId, isSelf]);

  const refetch = useCallback(async () => {
    if (!profileId || inFlightRef.current) return;
    inFlightRef.current = true;

    try {
      const baseURL = str(API_BASE_URL).replace(/\/+$/, '');
      if (!baseURL) return;

      let headers;
      try {
        headers = await getAuthHeaders();
      } catch {
        return; // signed out: keep what we have
      }

      const get = (path) => axios.get(`${baseURL}${path}`, { headers, timeout: REQUEST_TIMEOUT_MS });

      const followerPaths = isSelf ? [OWN_FOLLOWERS_PATH] : OTHER_FOLLOWERS_PATHS(profileId);
      let followers = null;

      for (const path of followerPaths) {
        if (deadPathsRef.current.has(path)) continue;
        try {
          const { data } = await get(path);
          followers = countOf(
            data?.followerCount,
            data?.followersCount,
            data?.followers_count,
            data?.count,
            data?.stats?.followers,
            data?.counts?.followers,
            data?.followers
          );
          if (followers !== null) break;
        } catch (err) {
          const status = err?.response?.status;
          // Only a missing route is remembered. A 401/403/500 can be a one-off
          // (token refresh, restart), so the next poll tries again.
          if (status === 404) deadPathsRef.current.add(path);
          console.warn('Followers request failed:', path, status || err?.message);
        }
      }

      // Last resort: look the person up in the viewer's own "following" list.
      if (followers === null && !isSelf && !deadPathsRef.current.has(OWN_FOLLOWING_PATH)) {
        try {
          const { data } = await get(OWN_FOLLOWING_PATH);
          followers = followersFromFollowingList(data, profileId);
        } catch (err) {
          if (err?.response?.status === 404) deadPathsRef.current.add(OWN_FOLLOWING_PATH);
        }
      }

      if (followers === null && !warnedRef.current) {
        warnedRef.current = true;
        console.warn(
          `UserProfile: no follower count for ${profileId}. Routes tried: ${followerPaths.join(', ')}.`
        );
      }

      let following = null;
      if (isSelf && !deadPathsRef.current.has(OWN_FOLLOWING_PATH)) {
        try {
          const { data } = await get(OWN_FOLLOWING_PATH);
          following = countOf(
            data?.followingCount,
            data?.following,
            data?.follows,
            Array.isArray(data) ? data : null
          );
        } catch (err) {
          if (err?.response?.status === 404) deadPathsRef.current.add(OWN_FOLLOWING_PATH);
        }
      }

      setCounts((old) => {
        const next = {
          followers: followers ?? old.followers,
          following: following ?? old.following,
        };
        return next.followers === old.followers && next.following === old.following ? old : next;
      });
    } finally {
      inFlightRef.current = false;
    }
  }, [profileId, isSelf]);

  useFocusEffect(
    useCallback(() => {
      if (!profileId) return undefined;
      refetch();
      const timer = setInterval(refetch, FOLLOW_POLL_MS);
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') refetch();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [profileId, refetch])
  );

  return { ...counts, refetch };
}

/*
 * Public fields that may be filled in from the agent profile endpoint
 * (/api/auth/agent-profile/:id, the one AgentProfile.js reads and edits)
 * when the public profile leaves them empty.
 *
 * Only these fields are ever copied over. The phone number, ID / passport and
 * every other private value are deliberately ignored, so this can never
 * bypass the server's contact rules.
 */
const AGENT_EXTRA_KEYS = [
  'company',
  'city',
  'agentNumber',
  'listingsCount',
  'followersCount',
  'bio',
];

const isMissingExtra = (profile) =>
  AGENT_EXTRA_KEYS.some((key) => isEmpty(profile?.[key]));

/* Best effort: returns only the allowed fields, or {} if the call is not allowed or fails. */
const fetchAgentExtras = async (baseURL, headers, userId) => {
  try {
    const response = await axios.get(
      `${baseURL}/api/auth/agent-profile/${encodeURIComponent(userId)}`,
      { headers, timeout: REQUEST_TIMEOUT_MS }
    );

    const returned = response.data?.profile || response.data?.user || response.data;
    const found = normalise(returned);
    if (!found) return {};

    const extras = {};
    AGENT_EXTRA_KEYS.forEach((key) => {
      if (!isEmpty(found[key])) extras[key] = found[key];
    });
    return extras;
  } catch (err) {
    // 401 / 403 / 404 are expected for profiles the viewer may not read this way.
    console.warn(
      'Agent profile details unavailable:',
      err?.response?.status || err?.message || err
    );
    return {};
  }
};

/* ===========================================================================
 * PRESENTATIONAL COMPONENTS
 * ========================================================================= */

/** Edge-to-edge cover with a floating back button. */
function CoverHeader({ topInset, coverUri, onBack, onImageError }) {
  return (
    <View style={[ui.cover, { height: COVER_HEIGHT + topInset + SHEET_OVERLAP }]}>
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
        </>
      )}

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
      </View>
    </View>
  );
}

/** Large overlapping avatar next to the name and role badge. */
function IdentityRow({ name, photo, onPhotoError, roleLabel, followers, following }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();

  return (
    <View style={ui.identityRow}>
      <View style={ui.avatarWrap}>
        {photo ? (
          <Image source={{ uri: photo }} style={ui.avatar} onError={onPhotoError} />
        ) : (
          <View style={[ui.avatar, ui.avatarFallback]}>
            <Text style={ui.avatarInitial}>{initial}</Text>
          </View>
        )}
      </View>

      <View style={ui.identityInfo}>
        <Text style={ui.profileName} numberOfLines={2} accessibilityRole="header">
          {name}
        </Text>
        <Text style={ui.profileMeta}>
          <Text style={ui.profileMetaStrong}>
            {followers === null || followers === undefined ? '—' : compactCount(followers)}
          </Text>
          {followers === 1 ? ' follower' : ' followers'}
          {following !== null && following !== undefined ? (
            <>
              {'  ·  '}
              <Text style={ui.profileMetaStrong}>{compactCount(following)}</Text>
              {' following'}
            </>
          ) : null}
        </Text>
        {roleLabel ? (
          <View style={ui.rolePill}>
            <Ionicons name="briefcase" size={12} color={COLORS.primary} />
            <Text style={ui.rolePillText}>{roleLabel}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Business / town lines under the identity row. */
function RoleLines({ company, location }) {
  const lines = [
    company && { icon: 'storefront-outline', text: company },
    location && { icon: 'location-outline', text: location },
  ].filter(Boolean);

  if (!lines.length) return null;

  return (
    <View style={ui.roleBlock}>
      {lines.map((line) => (
        <View key={line.icon} style={ui.roleLine}>
          <Ionicons name={line.icon} size={16} color={COLORS.body} />
          <Text style={ui.roleSubText} numberOfLines={1}>
            {line.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** One label + value row inside the details card. */
function DetailRow({ icon, label, text, muted, badge, locked, lines = 1 }) {
  return (
    <View style={ui.detailRow}>
      <View style={ui.detailIconTile}>
        <Ionicons name={icon} size={15} color={COLORS.primary} />
      </View>
      <View style={ui.detailBody}>
        <Text style={ui.detailLabel}>{label}</Text>
        <Text style={[ui.detailValue, muted && ui.detailValueMuted]} numberOfLines={lines}>
          {text}
        </Text>
      </View>
      {locked ? <Ionicons name="lock-closed" size={14} color={COLORS.muted} /> : null}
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

/* ===========================================================================
 * SCREEN
 * ========================================================================= */

export default function UserProfile() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute();

  const { user: authUser } = useAuth();

  const params = route.params || {};
  const userId = str(params.userId || params.user?.id || params.user?._id);
  const passedUser = params.user || null;

  // The preview comes from the listing. Never trust a phone number that
  // arrives that way: the server decides who may see it.
  const [profile, setProfile] = useState(() => {
    const preview = normalise(passedUser);
    if (!preview) return null;
    return { ...preview, phone: '' };
  });

  const [loading, setLoading] = useState(!passedUser);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [photoFailed, setPhotoFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  /* ---------- Live followers ---------- */

  const isSelf = !!userId && !!authUser?.id && String(authUser.id) === userId;
  const liveFollows = useLiveFollowCounts(userId, isSelf);

  /* ---------- Load public profile (returns the fresh profile or null) ---------- */

  const loadProfile = useCallback(
    async (isRefresh = false) => {
      if (!userId) {
        setError('The user profile ID is missing.');
        setLoading(false);
        setRefreshing(false);
        return null;
      }

      try {
        setError('');
        if (isRefresh) setRefreshing(true);
        else setLoading(true);

        const baseURL = String(API_BASE_URL || '').replace(/\/+$/, '');
        if (!baseURL) throw new Error('The API server address is not configured.');

        const headers = await getAuthHeaders();

        const response = await axios.get(
          `${baseURL}/api/users/${encodeURIComponent(userId)}/public`,
          { headers, timeout: REQUEST_TIMEOUT_MS }
        );

        const returned = response.data?.user || response.data?.profile || response.data;
        const formatted = normalise(returned);

        if (!formatted) throw new Error('The server returned an empty user profile.');

        // Fill business, town, licence, listing count, followers and the
        // About text (bio) from the agent profile when the public profile
        // did not include them.
        const enriched = { ...formatted };
        if (formatted.role !== 'CLIENT' && isMissingExtra(formatted)) {
          const extras = await fetchAgentExtras(baseURL, headers, userId);
          AGENT_EXTRA_KEYS.forEach((key) => {
            if (isEmpty(enriched[key]) && !isEmpty(extras[key])) enriched[key] = extras[key];
          });
        }

        setProfile((previous) => {
          const merged = mergeProfiles(previous, enriched);
          // The phone is authoritative from the public endpoint only.
          merged.phone = formatted.phone;
          merged.hasPhone = formatted.hasPhone || Boolean(previous?.hasPhone);
          return merged;
        });

        setPhotoFailed(false);
        setCoverFailed(false);

        return enriched;
      } catch (err) {
        console.error(
          'User profile loading error:',
          err?.response?.status,
          err?.response?.data || err?.message || err
        );

        const status = err?.response?.status;
        let message =
          err?.response?.data?.message ||
          err?.response?.data?.error ||
          err?.message ||
          'Unable to load this profile.';

        // An HTML body means the request never reached the profile route.
        if (typeof message === 'string' && message.trim().startsWith('<')) {
          message = 'Unable to load this profile.';
        }

        if (status === 401) message = 'Your session has expired. Please sign in again.';
        else if (status === 403) message = 'You do not have permission to view this profile.';
        else if (status === 404) message = 'This user profile could not be found.';
        else if (status >= 500) message = 'The server encountered an error. Please try again.';

        setError(message);
        return null;
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  /* ---------- Navigation ---------- */

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

  /* ---------- Derived values ---------- */

  const displayName = profile?.name || 'Interpark Member';
  const roleLabel = getRoleLabel(profile?.role);
  const joined = formatMonthYear(profile?.createdAt);

  // Agents and landlords always show Business and Town, even when empty,
  // so viewers can see what the person has (not) filled in.
  const isAgentSide = AGENT_SIDE_ROLES.includes(profile?.role);
  const businessLabel = profile?.role === 'LANDLORD' ? 'Business' : 'Agency';
  const town = profile?.city || profile?.location || '';
  // Show the wider area as its own row only when it adds information.
  const showArea = !!profile?.city && !!profile?.location && profile.city !== profile.location;

  const phoneText = useMemo(() => {
    if (profile?.phone) return prettyPhone(profile.phone) || profile.phone;
    if (profile?.hasPhone) return 'Subscribe to view contact details';
    return 'No phone number added';
  }, [profile?.phone, profile?.hasPhone]);

  /* ---------- Loading ---------- */

  if (loading && !profile) {
    return (
      <View style={[ui.center, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={ui.centerText}>Loading profile...</Text>
      </View>
    );
  }

  /* ---------- Error ---------- */

  if (!profile) {
    return (
      <View style={[ui.center, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

        <View style={ui.errorIcon}>
          <Ionicons name="alert" size={30} color={COLORS.danger} />
        </View>
        <Text style={ui.errorTitle}>Profile unavailable</Text>
        <Text style={ui.errorMessage}>{error || 'Unable to load this profile.'}</Text>

        <TouchableOpacity
          style={ui.retryButton}
          activeOpacity={0.85}
          onPress={() => loadProfile()}
          accessibilityRole="button"
        >
          <Text style={ui.retryButtonText}>Try again</Text>
        </TouchableOpacity>

        <TouchableOpacity style={ui.backLink} onPress={goBack} accessibilityRole="button">
          <Text style={ui.backLinkText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  /* ---------- Profile ---------- */

  const showPhoto = profile.photo && !photoFailed;
  const showCover = profile.cover && !coverFailed ? profile.cover : null;

  const listings = profile.listingsCount;
  const hasListings = listings !== null && listings !== undefined;
  const listingsWord = listings === 1 ? 'property' : 'properties';

  // The live number wins; the public profile's value is the fallback.
  const followers = liveFollows.followers ?? profile.followersCount;
  const hasFollowers = followers !== null && followers !== undefined;

  return (
    <View style={ui.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <ScrollView
        contentContainerStyle={[ui.scrollContent, { paddingBottom: insets.bottom + SPACE.xl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              loadProfile(true);
              liveFollows.refetch();
            }}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
            progressViewOffset={insets.top}
          />
        }
      >
        <CoverHeader
          topInset={insets.top}
          coverUri={showCover}
          onBack={goBack}
          onImageError={() => setCoverFailed(true)}
        />

        <View style={ui.sheet}>
          <IdentityRow
            name={displayName}
            photo={showPhoto ? profile.photo : ''}
            onPhotoError={() => setPhotoFailed(true)}
            roleLabel={roleLabel}
            followers={followers}
            following={isSelf ? liveFollows.following : null}
          />

          <RoleLines company={profile.company} location={town} />

          {/* ABOUT */}
          <View style={ui.section}>
            <Text style={ui.sectionTitle}>About</Text>
            <Text style={[ui.bioText, !profile.bio && { color: COLORS.muted }]}>
              {profile.bio || 'This user has not added a profile description yet.'}
            </Text>
          </View>

          {/* DETAILS */}
          <View style={ui.section}>
            <Text style={ui.sectionTitle}>Details</Text>

            <DetailCard>
              <DetailRow icon="person-outline" label="Name" text={displayName} />
              <DetailRow icon="briefcase-outline" label="Role" text={roleLabel} />

              {profile.company || isAgentSide ? (
                <DetailRow
                  icon="storefront-outline"
                  label={businessLabel}
                  text={profile.company || 'Not added'}
                  muted={!profile.company}
                />
              ) : null}

              {town || isAgentSide ? (
                <DetailRow
                  icon="location-outline"
                  label="Town / city"
                  text={town || 'Not added'}
                  muted={!town}
                />
              ) : null}

              {showArea ? (
                <DetailRow icon="map-outline" label="Area / county" text={profile.location} />
              ) : null}

              {profile.agentNumber ? (
                <DetailRow
                  icon="ribbon-outline"
                  label="Licence number"
                  text={profile.agentNumber}
                />
              ) : null}

              <DetailRow
                icon="people-outline"
                label="Followers"
                text={
                  hasFollowers
                    ? `${followers} ${followers === 1 ? 'follower' : 'followers'}`
                    : 'Not available'
                }
                muted={!hasFollowers}
              />

              <DetailRow
                icon="business-outline"
                label="Listed on Interpark"
                text={hasListings ? `${listings} ${listingsWord}` : 'Not available'}
                muted={!hasListings}
              />

              <DetailRow
                icon="call-outline"
                label="Phone"
                text={phoneText}
                muted={!profile.phone}
                locked={!profile.phone && profile.hasPhone}
              />

              {joined ? (
                <DetailRow icon="calendar-outline" label="Member since" text={joined} />
              ) : null}
            </DetailCard>
          </View>

          {error ? (
            <TouchableOpacity
              style={ui.warningBox}
              onPress={() => loadProfile(true)}
              accessibilityRole="button"
            >
              <Text style={ui.warningText}>
                Could not refresh the latest profile information. Tap to retry.
              </Text>
            </TouchableOpacity>
          ) : null}

          <Text style={ui.footerText}>Powered by Interpark</Text>
        </View>
      </ScrollView>
    </View>
  );
}

/* ===========================================================================
 * STYLES
 * ========================================================================= */

const ui = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.surface },
  scrollContent: { flexGrow: 1 },

  center: {
    flex: 1,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  centerText: { marginTop: 14, fontSize: 14, color: COLORS.body },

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

  /* Sheet */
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
  identityInfo: { flex: 1, marginLeft: 16, paddingTop: 14 },
  profileName: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  profileMeta: { marginTop: 3, fontSize: 12.5, lineHeight: 18, color: COLORS.body },
  profileMetaStrong: { fontWeight: '700', color: COLORS.ink },
  rolePill: {
    alignSelf: 'flex-start',
    marginTop: 8,
    height: 24,
    paddingHorizontal: 10,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rolePillText: { fontSize: 12, fontWeight: '800', color: COLORS.primary },

  /* Role lines */
  roleBlock: { marginTop: SPACE.md, gap: 6 },
  roleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleSubText: { flex: 1, fontSize: 13.5, color: COLORS.body },

  /* Sections */
  section: { marginTop: SPACE.lg },
  sectionTitle: { fontSize: 17, lineHeight: 22, fontWeight: '800', color: COLORS.ink },
  bioText: { marginTop: 6, fontSize: 13.5, lineHeight: 20, color: COLORS.body },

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
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm + 2,
    paddingHorizontal: SPACE.md,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  detailIconTile: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailBody: { flex: 1, minWidth: 0 },
  detailLabel: { fontSize: 10.5, lineHeight: 14, fontWeight: '600', color: COLORS.muted },
  detailValue: { marginTop: 0, fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: COLORS.ink },
  detailValueMuted: { fontWeight: '500', color: COLORS.muted },

  /* Warning + footer */
  warningBox: {
    marginTop: SPACE.lg,
    padding: 12,
    borderRadius: RADIUS.md,
    backgroundColor: '#FFF7E6',
  },
  warningText: { fontSize: 12, color: '#92400E', lineHeight: 18 },
  footerText: {
    marginTop: SPACE.lg,
    textAlign: 'center',
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },

  /* Error state */
  errorIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FEECEC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  errorTitle: { fontSize: 21, fontWeight: '800', color: COLORS.ink },
  errorMessage: {
    marginTop: 10,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 22,
    color: COLORS.body,
  },
  retryButton: {
    marginTop: 23,
    paddingHorizontal: 35,
    paddingVertical: 14,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
  },
  retryButtonText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  backLink: { marginTop: 16, padding: 10 },
  backLinkText: { color: COLORS.body, fontSize: 14, fontWeight: '600' },
});
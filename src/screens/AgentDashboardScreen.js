import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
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
import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/authApi';
import { getLocationLabel } from '../utils/location';
import { getAccountKind } from '../utils/roles';

/*
|--------------------------------------------------------------------------
| MY PROPERTIES (agents and landlords)
|--------------------------------------------------------------------------
|
| Same layout as the client dashboard (ClientDashboardScreen):
|   - edge-to-edge cover photo with a floating account button (top right)
|   - rounded white sheet overlapping the cover
|   - large overlapping avatar, name, verified badge and quick stats
|   - role, agency, city, phone, email and licence lines
|   - performance strip (listings, views, likes, enquiries)
|   - a banner when someone new follows you (tap it to see who)
|   - a Followers tab: photo and name of everyone who follows you, tap for their profile
|   - filter chips (Active / Drafts / Review / Followers / Following / Liked) with counts
|   - Following tab: people you follow; Liked tab: properties you liked (tap to open)
|   - search + filter, then compact listing cards with views / Edit / more
|   - the same auto-hiding bottom tab bar as AgentNewsUpdates:
|       Explore | News | + | ERP | Dashboard
|
| Follower numbers come from the backend and update live:
|   GET /api/follows/followers  -> { followers: [{ user }], followerCount }
|   GET /api/follows/following  -> { following: [{ agentId, agent: { name, photoUrl, listingCount } }] }
|   DELETE /api/follows/:agentId -> unfollow
|   GET /api/favorites/:userId  -> { favorites: [...] }  (liked properties)
| All three need the signed-in user's token.
|
| The cover photo and avatar are changed from the account screen. This
| screen only reads them.
|
*/

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS (same as ClientDashboardScreen / PropertiesList)
|--------------------------------------------------------------------------
*/

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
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
  scrim: 'rgba(10,45,54,0.55)',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, sheet: 28, pill: 999 };
const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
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
| Reading the agent's listings (GET /agent/:id) is public. Every WRITE
| (update / delete / upload) needs a signed-in session (axiosSetup adds the
| Bearer token).
*/

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const PROPERTY_TYPES = [
  'Apartment', 'Villa', 'Mansion', 'Cottage', 'Townhouse', 'Penthouse',
  'Studio', 'Duplex', 'Bungalow', 'Farmhouse', 'Loft', 'Condo',
  'Mobile Home', 'Hotel', 'Warehouse', 'Retail Space', 'Office Space',
  'Industrial', 'Commercial Property', 'Land',
];

const CURRENCIES = ['KSH', 'USD'];
const PURPOSES = ['BUY', 'RENT'];

const HOME_ROUTE = 'PropertiesList';
const NEWS_ROUTE = 'AgentNewsUpdates'; // agent version of the News screen
const ROUTES = {
  chatList: 'ChatList',
  addProperty: 'AddProperty', // <-- change to your actual add-property route name
  account: 'AgentProfile', // <-- change to your agent account screen name
  details: 'PropertyDetails',
  userProfile: 'UserProfile', // public profile of a follower
};
const ROUTE_FALLBACKS = {
  chatList: ['ChatLists', 'Messages'],
  addProperty: ['AddProperties', 'AddListing'],
  account: ['AgentDashboard', 'Account', 'Profile'],
  details: ['PropertyDetail', 'PropertyDetailsScreen'],
};

const AGENT_SIDE_ROLES = ['AGENT', 'AGENT_LANDLORD', 'LANDLORD'];

/* ---------- Live followers ----------
 * The screen asks the follow routes for the follower and following counts
 * every FOLLOW_POLL_MS while it is focused, and again when the app returns to
 * the foreground. Both routes need the signed-in user's token.
 */
const FOLLOW_POLL_MS = 15000;
const FOLLOW_API = {
  followers: '/api/follows/followers', // -> { followers: [{ user }], followerCount }
  following: '/api/follows/following', // -> { following: [{ agentId, agent: { name, photoUrl, listingCount } }] }
  ids: '/api/follows', // fallback: ids only
  remove: (agentId) => `/api/follows/${encodeURIComponent(agentId)}`,
};
const TOAST_HIDDEN_Y = -140;
const TOAST_VISIBLE_MS = 4500;

const LIST_PADDING = 20;
const ROW_THUMB = 96;

// Cover + identity metrics (same as the client dashboard and profile screens).
const COVER_HEIGHT = 190;
const COVER_STORAGE_KEY = 'interpark_cover_photo';
const SHEET_OVERLAP = 28;

// Bottom tab bar (same metrics as AgentNewsUpdates / PropertiesList).
const TAB_ITEM_HEIGHT = 56;
const TAB_PLUS_SIZE = 46;
const TAB_TOP_PAD = 8;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;

const CURRENCY_SYMBOLS = { USD: '$', KES: 'KSh', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$' };

const PURPOSE_CHIPS = [
  { key: 'BUY', label: 'For sale' },
  { key: 'RENT', label: 'For rent' },
];

const SORT_OPTIONS = [
  { key: 'newest', label: 'Newest first', icon: 'time-outline' },
  { key: 'oldest', label: 'Oldest first', icon: 'hourglass-outline' },
  { key: 'views', label: 'Most viewed', icon: 'eye-outline' },
];

/* A listing's status is read from `item.status`; anything without one is Active. */
const STATUS_TABS = [
  { key: 'active', label: 'Active' },
  { key: 'draft', label: 'Drafts' },
  { key: 'review', label: 'Review' },
];

const STATUS_PILL = {
  active: { label: 'Active', tone: 'primary', icon: 'checkmark-circle' },
  draft: { label: 'Draft', tone: 'warn', icon: 'create-outline' },
  review: { label: 'In review', tone: 'info', icon: 'time-outline' },
};

const SECTION_TITLES = {
  active: 'Active listings',
  draft: 'Draft listings',
  review: 'Listings in review',
};

const EMPTY_COPY = {
  active: 'Properties you publish will show up here for you to manage.',
  draft: 'Listings you have saved but not published will show up here.',
  review: 'Listings waiting for approval will show up here.',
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

const getImageUrl = (image) => {
  if (!image) return null;
  let value = '';
  if (typeof image === 'string') value = image;
  else if (typeof image === 'object') {
    value = image.url || image.downloadUrl || image.downloadURL || image.path || image.filename || '';
  }
  if (!value) return null;
  if (/^(https?|file):\/\//i.test(value)) return value;
  return `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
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

const formatCount = (n) => {
  try {
    return new Intl.NumberFormat('en-US').format(n);
  } catch {
    return String(n);
  }
};

/* 1200 -> 1.2k, 15000 -> 15k, 2400000 -> 2.4M */
const compactCount = (n) => {
  const v = Number(n) || 0;
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (v >= 10000) return `${Math.round(v / 1000)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(v);
};

const hasPrice = (item) => parsePrice(item?.price) > 0;

const getPriceLabel = (item) => {
  const amount = parsePrice(item?.price);
  if (amount <= 0) return 'Price on request';
  const code = normCurrency(item?.currency);
  return `${CURRENCY_SYMBOLS[code] || code} ${formatAmount(amount)}`;
};

const isRent = (item) => /rent|lease/i.test(safeText(item?.purpose));

const getPropertyId = (property) => {
  if (!property) return null;
  if (property.id !== undefined && property.id !== null) return String(property.id);
  if (property._id?.$oid) return String(property._id.$oid);
  if (property._id) return String(property._id);
  return null;
};

const toDate = (value) => {
  if (!value) return null;
  if (value.$date?.$numberLong) return new Date(Number(value.$date.$numberLong));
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

const getFacts = (item) => ({
  beds: pickNumber(item?.bedrooms, item?.beds, item?.bedroom),
  baths: pickNumber(item?.bathrooms, item?.baths, item?.bathroom),
  area: pickNumber(item?.area, item?.size, item?.squareFeet, item?.sqft, item?.squareMeters),
  areaUnit: safeText(item?.areaUnit) || (item?.squareMeters ? 'm²' : 'sq ft'),
});

/* 'draft' | 'review' | 'active' (default) */
const getStatus = (item) => {
  const s = safeText(item?.status).toLowerCase();
  if (/draft/.test(s)) return 'draft';
  if (/review|pending|approval/.test(s)) return 'review';
  return 'active';
};

/* Views counter, whichever field the backend uses. */
const getViews = (item) => {
  const n = Number(item?.views ?? item?.viewCount ?? item?.viewsCount ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/* Likes on a listing, whichever field the backend uses (number or array of user ids). */
const getLikes = (item) => {
  const raw =
    item?.likes ??
    item?.likesCount ??
    item?.likeCount ??
    item?.favoritesCount ??
    item?.favouritesCount ??
    item?.favorites ??
    0;
  const n = Array.isArray(raw) ? raw.length : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/* First usable count among several possible fields (a number, or an array's length). */
const countOf = (...values) => {
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) return v.length;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return 0;
};

const getUserName = (user) => {
  const candidates = [
    user?.name,
    user?.fullName,
    user?.full_name,
    user?.displayName,
    [user?.firstName, user?.lastName].filter(Boolean).join(' '),
    user?.username,
    user?.userName,
  ];
  for (const value of candidates) {
    const text = safeText(value).trim();
    if (text && !text.includes('@')) return text;
  }
  const email = safeText(user?.email);
  return email ? email.split('@')[0] : 'Your name';
};

const absoluteUrl = (value) => {
  const v = safeText(value).trim();
  if (!v) return null;
  if (/^(https?|file|data):/i.test(v)) return v;
  const base = safeText(API_BASE_URL).replace(/\/+$/, '');
  return `${base}${v.startsWith('/') ? '' : '/'}${v}`;
};

const toCount = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/* One entry of the follow routes -> { id, name, avatar, role, since, listingCount } */
const normFollower = (entry, fallbackName = 'Interpark member') => {
  if (entry === null || entry === undefined) return null;

  if (typeof entry === 'string' || typeof entry === 'number') {
    return { id: String(entry), name: '', avatar: null, role: '', since: null, listingCount: null };
  }
  if (typeof entry !== 'object') return null;

  const u =
    [entry.user, entry.agent, entry.follower, entry.following, entry.followee, entry.target].find(
      (x) => x && typeof x === 'object'
    ) || entry;
  const id = safeText(
    u.id ||
      entry.agentId ||
      entry.agentLandlordId ||
      entry.followerId ||
      entry.followingId ||
      entry.followeeId ||
      entry.userId ||
      u._id
  ).trim();
  if (!id) return null;

  const name =
    safeText(u.name || u.fullName || u.displayName || entry.agentName).trim() ||
    [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
    safeText(u.username).trim() ||
    fallbackName;
  const avatar = absoluteUrl(
    u.profileImage || u.profileImageUrl || u.profilePicture || u.photoUrl || u.photoURL || u.avatar || u.image
  );
  return {
    id,
    name,
    avatar,
    role: safeText(u.role).toUpperCase(),
    since: entry.createdAt || null,
    listingCount: toCount(u.listingCount ?? entry.listingCount),
  };
};

/* The array inside a follow response, whatever it is called. */
const listFrom = (data) => {
  if (Array.isArray(data)) return data;
  for (const key of ['following', 'follows', 'followers', 'data']) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return null;
};

const uniqueById = (arr) => {
  const seen = new Set();
  return arr.filter((x) => x && !seen.has(x.id) && seen.add(x.id));
};

const getInitials = (name) => {
  const parts = safeText(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${last}`.toUpperCase();
};

/* One entry of GET /api/favorites/:userId -> the property itself */
const normLiked = (entry) => {
  if (!entry || typeof entry !== 'object') return null;
  const prop = [entry.property, entry.listing].find((x) => x && typeof x === 'object') || entry;
  return getPropertyId(prop) ? prop : null;
};

const sameFollowers = (a, b) =>
  a.length === b.length &&
  a.every(
    (x, i) =>
      x.id === b[i].id &&
      x.name === b[i].name &&
      x.avatar === b[i].avatar &&
      x.listingCount === b[i].listingCount
  );

const roleText = (role) =>
  role === 'CLIENT' ? 'House hunter' : role === 'AGENT' ? 'Agent' : role === 'LANDLORD' ? 'Landlord' : 'Member';

/* 'AGENT' | 'LANDLORD' (agent side only; this screen is never shown to clients). */
const resolveKind = (user) => {
  try {
    const kind = getAccountKind(user);
    if (kind === 'AGENT' || kind === 'LANDLORD') return kind;
  } catch {
    /* fall through to the role on the token */
  }
  const role = safeText(user?.role).toUpperCase();
  if (AGENT_SIDE_ROLES.includes(role)) return role.startsWith('LAND') ? 'LANDLORD' : 'AGENT';
  return 'AGENT';
};

/* Requests with the signed-in user's token (the follow routes need it). */
const authHeaders = async () => {
  try {
    const token = await tokenStore.getAccess();
    if (token) return { Authorization: `Bearer ${token}` };
  } catch (err) {
    console.warn('authHeaders failed:', err?.message || err);
  }
  return {};
};

const authedGet = async (path) =>
  axios.get(`${API_BASE_URL}${path}`, { headers: await authHeaders(), timeout: 20000 });

const authedDelete = async (path) =>
  axios.delete(`${API_BASE_URL}${path}`, { headers: await authHeaders(), timeout: 20000 });

/* People you follow. Prefers the rich route (names, photos, listing counts);
   falls back to the plain id list so the screen still works. */
const fetchFollowingResponse = async () => {
  try {
    return await authedGet(FOLLOW_API.following);
  } catch (err) {
    console.warn('Following route failed, using ids only:', err?.response?.status || err?.message);
    return authedGet(FOLLOW_API.ids);
  }
};

/*
|--------------------------------------------------------------------------
| COVER PHOTO (read-only here; it is changed on the account screen)
|--------------------------------------------------------------------------
| Same device-stored key as the client screens, then the hosted URL on the
| user record. Re-reads on focus so a new cover shows right after returning.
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
| LIVE FOLLOWERS
|--------------------------------------------------------------------------
| Polls the follow routes while the screen is focused (and when the app
| comes back to the foreground). When the follower count goes up it raises a
| `notice` for the banner and returns the fresh numbers so the header and the
| Followers tab update on screen. A failed request keeps the last good numbers.
*/

function useLiveFollowers(userId) {
  const [counts, setCounts] = useState({ followers: null, following: null });
  const [people, setPeople] = useState(null); // [{ id, name, avatar, role, since }] | null
  const [followingPeople, setFollowingPeople] = useState(null); // same shape: who you follow
  const [notice, setNotice] = useState(null);
  const prevRef = useRef(null); // last follower count
  const prevIdsRef = useRef(null); // last set of follower ids
  const inFlightRef = useRef(false);
  const mutatingRef = useRef(false); // true while an unfollow is in flight
  const followingRef = useRef(null);

  useEffect(() => {
    followingRef.current = followingPeople;
  }, [followingPeople]);

  /* A different account starts from a clean baseline (no false "new follower"). */
  useEffect(() => {
    prevRef.current = null;
    prevIdsRef.current = null;
    inFlightRef.current = false;
    setCounts({ followers: null, following: null });
    setPeople(null);
    setFollowingPeople(null);
    setNotice(null);
  }, [userId]);

  const fetchCounts = useCallback(async () => {
    if (!userId || inFlightRef.current) return;
    inFlightRef.current = true;

    try {
      const [followersRes, followingRes] = await Promise.allSettled([
        authedGet(FOLLOW_API.followers),
        fetchFollowingResponse(),
      ]);

      if (followersRes.status !== 'fulfilled') {
        console.warn(
          'Followers request failed:',
          followersRes.reason?.response?.status,
          followersRes.reason?.response?.data || followersRes.reason?.message
        );
        return; // keep the last known numbers
      }

      const fData = followersRes.value.data;
      const followers = countOf(fData?.followerCount, fData?.followers);
      const followingRaw =
        followingRes.status === 'fulfilled' ? listFrom(followingRes.value.data) : null;
      const followingList =
        followingRaw && !mutatingRef.current
          ? uniqueById(followingRaw.map((e) => normFollower(e, '')))
          : null;
      const followingNow = followingList ? followingList.length : null;

      const list = Array.isArray(fData?.followers)
        ? uniqueById(fData.followers.map((e) => normFollower(e)))
        : null;

      const prev = prevRef.current;
      prevRef.current = followers;

      setCounts((old) => {
        const following = followingNow ?? old.following;
        return old.followers === followers && old.following === following
          ? old
          : { followers, following };
      });

      if (list) setPeople((old) => (old && sameFollowers(old, list) ? old : list));

      if (followingList) {
        setFollowingPeople((old) =>
          old && sameFollowers(old, followingList) ? old : followingList
        );
      }

      /* Who is new? Compare ids when we have the list, otherwise the count. */
      if (list) {
        const ids = new Set(list.map((x) => x.id));
        const prevIds = prevIdsRef.current;
        prevIdsRef.current = ids;
        if (prevIds !== null) {
          const fresh = list.filter((x) => !prevIds.has(x.id));
          if (fresh.length > 0) {
            setNotice({
              id: Date.now(),
              delta: fresh.length,
              total: followers,
              name: fresh[0].name,
              avatar: fresh[0].avatar,
            });
          }
        }
      } else if (prev !== null && followers > prev) {
        setNotice({ id: Date.now(), delta: followers - prev, total: followers, name: null, avatar: null });
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return undefined;
      fetchCounts();
      const timer = setInterval(fetchCounts, FOLLOW_POLL_MS);
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') fetchCounts();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [userId, fetchCounts])
  );

  const dismissNotice = useCallback(() => setNotice(null), []);

  /* Stop following someone: the list updates at once and is put back if the request fails. */
  const unfollow = useCallback(
    async (agentId) => {
      if (!userId || mutatingRef.current) return false;
      mutatingRef.current = true;

      const snapshot = followingRef.current;
      setFollowingPeople((old) => (old ? old.filter((x) => x.id !== agentId) : old));
      setCounts((old) =>
        old.following > 0 ? { ...old, following: old.following - 1 } : old
      );

      try {
        await authedDelete(FOLLOW_API.remove(agentId));
        return true;
      } catch (err) {
        console.error('Unfollow failed:', err?.response?.data || err?.message || err);
        setFollowingPeople(snapshot);
        setCounts((old) =>
          old.following === null ? old : { ...old, following: old.following + 1 }
        );
        return false;
      } finally {
        mutatingRef.current = false;
        fetchCounts();
      }
    },
    [userId, fetchCounts]
  );

  return { counts, people, followingPeople, notice, dismissNotice, refetch: fetchCounts, unfollow };
}

/* Photos for followers the follow route sent without one (public profile, once each). */
function useFollowerPhotos(people) {
  const [photos, setPhotos] = useState({});
  const requestedRef = useRef(new Set());

  const missingKey = (people || [])
    .filter((p) => !p.avatar || !p.name)
    .map((p) => p.id)
    .join(',');

  useEffect(() => {
    const ids = missingKey ? missingKey.split(',') : [];
    ids.forEach((id) => {
      if (requestedRef.current.has(id)) return;
      requestedRef.current.add(id);

      authedGet(`/api/users/${encodeURIComponent(id)}/public`)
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
        .catch(() => requestedRef.current.delete(id));
    });
  }, [missingKey]);

  return photos;
}

/* Properties this user has liked (their Favorites). null until the first response. */
function useLikedProperties(userId) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    setItems(null);
  }, [userId]);

  const refetch = useCallback(async () => {
    if (!userId) return;
    try {
      const { data } = await authedGet(`/api/favorites/${userId}`);
      if (Array.isArray(data?.favorites)) {
        setItems(data.favorites.map(normLiked).filter(Boolean));
      }
    } catch {
      /* keep the last known list */
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch])
  );

  return { items, refetch };
}

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

const PILL_TONES = {
  light: { bg: 'rgba(255,255,255,0.96)', fg: C.ink },
  primary: { bg: C.primary, fg: '#fff' },
  warn: { bg: C.goldSoft, fg: C.goldDark },
  info: { bg: C.infoSoft, fg: C.info },
};

const Pill = ({ icon, label, tone = 'light' }) => {
  const t = PILL_TONES[tone] || PILL_TONES.light;
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      {icon ? <Ionicons name={icon} size={10} color={t.fg} /> : null}
      <Text style={[styles.pillText, { color: t.fg }]}>{label}</Text>
    </View>
  );
};

/* Option chips used inside the filter sheet and the edit form. */
const ChipRow = ({ options, selected, onSelect }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.optChipRow}>
    {options.map((opt) => {
      const active = selected === opt;
      return (
        <TouchableOpacity
          key={opt}
          style={[styles.optChip, active && styles.optChipActive]}
          onPress={() => onSelect(opt)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
        >
          <Text style={[styles.optChipText, active && styles.optChipTextActive]}>{opt}</Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

const SectionLabel = ({ children }) => <Text style={styles.sectionLabel}>{children}</Text>;

const FormField = ({ label, children }) => (
  <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    {children}
  </View>
);

/* Section title with a count line. */
const SectionRow = ({ title, sub }) => (
  <View style={styles.sectionRow}>
    <Text style={styles.sectionTitle} accessibilityRole="header">
      {title}
    </Text>
    {sub ? <Text style={styles.sectionSub}>{sub}</Text> : null}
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

const FollowerToast = ({ notice, topInset, onDismiss, onOpen }) => {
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
        onPress={() => {
          onDismiss();
          if (onOpen) onOpen();
        }}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={`${title}. View followers`}
      >
        {notice.avatar ? (
          <Image source={{ uri: notice.avatar }} style={styles.toastPhoto} />
        ) : (
          <View style={styles.toastIcon}>
            <Ionicons name="person-add" size={18} color={C.primary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.toastTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.toastSub}>
            {formatCount(notice.total)} {notice.total === 1 ? 'follower' : 'followers'} now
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
    <View style={styles.card}>
      <View style={styles.rowMain}>
        <Shimmer style={styles.skeletonThumb} />
        <View style={styles.rowBody}>
          <Shimmer style={styles.skeletonTitle} />
          <Shimmer style={styles.skeletonLine} />
          <Shimmer style={styles.skeletonPrice} />
        </View>
      </View>
      <Shimmer style={styles.skeletonStrip} />
    </View>
  </View>
);

/*
|--------------------------------------------------------------------------
| PROFILE-STYLE HEADER PIECES
|--------------------------------------------------------------------------
*/

const CoverIconButton = ({ icon, label, onPress }) => (
  <TouchableOpacity
    style={styles.coverIconButton}
    onPress={onPress}
    activeOpacity={0.8}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Ionicons name={icon} size={22} color="#fff" />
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

/* Name, verified badge and quick stats (no profile photo in the header). */
const IdentityRow = ({ name, verified, followers, following, likes }) => {
  return (
    <View style={styles.identityRow}>
      <View style={styles.identityInfo}>
        <View style={styles.nameRow}>
          <Text style={styles.profileName} numberOfLines={1} accessibilityRole="header">
            {name}
          </Text>
          {verified ? (
            <Ionicons name="checkmark-circle" size={18} color={C.primary} style={styles.verifiedIcon} />
          ) : null}
        </View>
        <Text style={styles.profileMeta}>
          <Text style={styles.profileMetaStrong}>{compactCount(followers)}</Text>
          {followers === 1 ? ' follower  ·  ' : ' followers  ·  '}
          <Text style={styles.profileMetaStrong}>{compactCount(following)}</Text>
          {' following  ·  '}
          <Text style={styles.profileMetaStrong}>{compactCount(likes)}</Text>
          {likes === 1 ? ' like' : ' likes'}
        </Text>
      </View>
    </View>
  );
};

/* Role, city, phone, email and licence lines. */
const RoleLines = ({ accountLabel, agency, city, phone, email, licence, verified }) => (
  <View style={styles.roleBlock}>
    <View style={styles.roleLine}>
      <Ionicons name="briefcase" size={16} color={C.ink} />
      <Text style={styles.roleText} numberOfLines={1}>
        {accountLabel}
        {agency ? ` at ${agency}` : ''}
      </Text>
    </View>
    {city ? (
      <View style={styles.roleLine}>
        <Ionicons name="location-outline" size={16} color={C.body} />
        <Text style={styles.roleSubText} numberOfLines={1}>
          {city}
        </Text>
      </View>
    ) : null}
    {phone ? (
      <View style={styles.roleLine}>
        <Ionicons name="call-outline" size={16} color={C.body} />
        <Text style={styles.roleSubText} numberOfLines={1}>
          {phone}
        </Text>
      </View>
    ) : null}
    {email ? (
      <View style={styles.roleLine}>
        <Ionicons name="mail-outline" size={16} color={C.body} />
        <Text style={styles.roleSubText} numberOfLines={1}>
          {email}
        </Text>
        <View style={[styles.verifyTag, verified ? styles.verifyTagOk : styles.verifyTagWarn]}>
          <Ionicons
            name={verified ? 'checkmark-circle' : 'alert-circle'}
            size={11}
            color={verified ? C.success : C.goldDark}
          />
          <Text style={[styles.verifyTagText, { color: verified ? C.success : C.goldDark }]}>
            {verified ? 'Verified' : 'Unverified'}
          </Text>
        </View>
      </View>
    ) : null}
    {licence ? (
      <View style={styles.roleLine}>
        <Ionicons name="ribbon-outline" size={16} color={C.body} />
        <Text style={styles.roleSubText} numberOfLines={1}>
          Licence {licence}
        </Text>
      </View>
    ) : null}
  </View>
);

/* Performance strip: a few numbers an agent cares about. */
const StatsStrip = ({ stats }) => (
  <View style={[styles.statsCard, SHADOW_SOFT]}>
    {stats.map((s, i) => (
      <TouchableOpacity
        key={s.key}
        style={[styles.statCell, i > 0 && styles.statDivider]}
        onPress={s.onPress}
        disabled={!s.onPress}
        activeOpacity={0.7}
        accessibilityRole={s.onPress ? 'button' : 'text'}
        accessibilityLabel={`${s.label}, ${s.value}`}
      >
        <Ionicons name={s.icon} size={18} color={s.alert ? C.danger : C.primary} />
        <Text style={[styles.statValue, s.alert && { color: C.danger }]}>{s.value}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {s.label}
        </Text>
      </TouchableOpacity>
    ))}
  </View>
);

/* Horizontal filter chips with counts (same as the client dashboard). */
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

/* Search field with the filter button beside it. */
const SearchRow = ({ value, onChange, onOpenFilters, filterCount }) => (
  <View style={styles.searchRow}>
    <View style={styles.searchField}>
      <Ionicons name="search" size={16} color={C.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="Search by title, location or type"
        placeholderTextColor={C.muted}
        style={styles.searchInput}
        returnKeyType="search"
        onSubmitEditing={() => Keyboard.dismiss()}
        autoCorrect={false}
        accessibilityLabel="Search listings"
      />
      {value.length > 0 ? (
        <TouchableOpacity onPress={() => onChange('')} hitSlop={10} accessibilityLabel="Clear search">
          <Ionicons name="close-circle" size={16} color={C.muted} />
        </TouchableOpacity>
      ) : null}
    </View>
    <TouchableOpacity
      style={styles.filterBtn}
      onPress={onOpenFilters}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Filters${filterCount > 0 ? `, ${filterCount} active` : ''}`}
    >
      <Ionicons name="options-outline" size={18} color={C.primary} />
      {filterCount > 0 ? (
        <View style={styles.filterBadge}>
          <Text style={styles.filterBadgeText}>{filterCount}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  </View>
);

/*
|--------------------------------------------------------------------------
| LISTING CARD
|--------------------------------------------------------------------------
|
| Same compact layout as the client cards, plus an agent footer:
|   1. Main   : thumbnail (with a status pill), title, location, price,
|               sale / rent tag and quick facts
|   2. Footer : views and posted time, then Edit and a "more" menu (Delete)
|
*/

const ListingCard = memo(function ListingCard({ item, isDeleting, onOpen, onEdit, onMore }) {
  const image = useMemo(
    () => (Array.isArray(item.images) ? item.images.map(getImageUrl).filter(Boolean)[0] : null),
    [item]
  );
  const facts = getFacts(item);
  const created = toDate(item?.createdAt);
  const rent = isRent(item);
  const priced = hasPrice(item);
  const title = safeText(item?.title) || 'Untitled property';
  const location = getLocationLabel(item) || safeText(item?.location);
  const status = STATUS_PILL[getStatus(item)];
  const views = getViews(item);
  const likes = getLikes(item);

  const meta = [
    safeText(item?.type) || null,
    facts.beds ? `${facts.beds} ${facts.beds === 1 ? 'Bed' : 'Beds'}` : null,
    facts.baths ? `${facts.baths} ${facts.baths === 1 ? 'Bath' : 'Baths'}` : null,
    facts.area ? `${formatAmount(facts.area)} ${facts.areaUnit}` : null,
  ]
    .filter(Boolean)
    .slice(0, 3);

  return (
    <View style={[styles.rowShadow, SHADOW_SOFT]}>
      <View style={styles.card}>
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
              <View style={styles.thumbEmpty}>
                <Ionicons name="image-outline" size={24} color={C.muted} />
                <Text style={styles.thumbEmptyText}>No photos</Text>
              </View>
            )}
            <View style={styles.rowThumbTag} pointerEvents="none">
              <Pill icon={status.icon} label={status.label} tone={status.tone} />
            </View>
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

        {/* ---------- Footer: views | Edit | more ---------- */}
        <View style={styles.cardFooter}>
          <View
            style={styles.viewsRow}
            accessible
            accessibilityLabel={`${views} views, ${likes} likes`}
          >
            <Ionicons name="eye-outline" size={16} color={C.muted} />
            <Text style={styles.viewsText} numberOfLines={1}>
              {formatCount(views)}
            </Text>
            <Ionicons name="heart-outline" size={16} color={C.muted} />
            <Text style={styles.viewsText} numberOfLines={1}>
              {formatCount(likes)}
              {created ? `  ·  ${timeAgo(created)}` : ''}
            </Text>
          </View>

          <View style={styles.footerActions}>
            <TouchableOpacity
              style={styles.editBtn}
              onPress={() => onEdit(item)}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${title}`}
            >
              <Ionicons name="create-outline" size={16} color={C.ink} />
              <Text style={styles.editBtnText}>Edit</Text>
            </TouchableOpacity>

            <View style={styles.footerDivider} />

            <TouchableOpacity
              style={styles.moreBtn}
              onPress={() => onMore(item)}
              disabled={isDeleting}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={`More actions for ${title}`}
              accessibilityState={{ busy: !!isDeleting, disabled: !!isDeleting }}
            >
              {isDeleting ? (
                <ActivityIndicator size="small" color={C.danger} />
              ) : (
                <Ionicons name="ellipsis-horizontal" size={18} color={C.ink} />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| FOLLOWER CARD (photo, name, role; tap opens their profile)
|--------------------------------------------------------------------------
*/

const FollowerCard = memo(function FollowerCard({ person, avatar, onOpen }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatar]);

  const since = toDate(person.since);

  return (
    <View style={[styles.rowShadow, SHADOW_SOFT]}>
      <TouchableOpacity
        style={styles.followerCard}
        onPress={() => onOpen(person, avatar)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`View ${person.name}'s profile`}
      >
        {avatar && !failed ? (
          <Image source={{ uri: avatar }} style={styles.followerPhoto} onError={() => setFailed(true)} />
        ) : (
          <View style={[styles.followerPhoto, styles.followerPhotoFallback]}>
            <Text style={styles.followerInitial}>
              {safeText(person.name).trim().charAt(0).toUpperCase() || '?'}
            </Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.followerName} numberOfLines={1}>
            {person.name}
          </Text>
          <Text style={styles.followerMeta} numberOfLines={1}>
            {roleText(person.role)}
            {since ? `  ·  Followed ${timeAgo(since)}` : ''}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={C.muted} />
      </TouchableOpacity>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| LIKED PROPERTY CARD (read-only; tap opens the property)
|--------------------------------------------------------------------------
*/

const LikedCard = memo(function LikedCard({ item, onOpen }) {
  const image = useMemo(
    () => (Array.isArray(item.images) ? item.images.map(getImageUrl).filter(Boolean)[0] : null),
    [item]
  );
  const facts = getFacts(item);
  const rent = isRent(item);
  const priced = hasPrice(item);
  const title = safeText(item?.title) || 'Untitled property';
  const location = getLocationLabel(item) || safeText(item?.location);

  const meta = [
    safeText(item?.type) || null,
    facts.beds ? `${facts.beds} ${facts.beds === 1 ? 'Bed' : 'Beds'}` : null,
    facts.baths ? `${facts.baths} ${facts.baths === 1 ? 'Bath' : 'Baths'}` : null,
    facts.area ? `${formatAmount(facts.area)} ${facts.areaUnit}` : null,
  ]
    .filter(Boolean)
    .slice(0, 3);

  return (
    <View style={[styles.rowShadow, SHADOW_SOFT]}>
      <View style={styles.card}>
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
              <View style={styles.thumbEmpty}>
                <Ionicons name="image-outline" size={24} color={C.muted} />
                <Text style={styles.thumbEmptyText}>No photos</Text>
              </View>
            )}
            <View style={styles.rowThumbTag} pointerEvents="none">
              <Pill icon="heart" label="Liked" tone="light" />
            </View>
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
      </View>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| FOLLOWING CARD (same as the client dashboard: photo, name, listings, Following pill)
|--------------------------------------------------------------------------
*/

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
          <Text style={[styles.avatarInitials, { fontSize: size * 0.36 }]}>{getInitials(name)}</Text>
        </View>
      )}
    </View>
  );
};

const FollowingCard = memo(function FollowingCard({ agent, onOpen, onUnfollow, busy }) {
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
| FILTER & SORT SHEET
|--------------------------------------------------------------------------
*/

const FilterSheet = ({
  visible,
  onClose,
  onReset,
  selectedPurpose,
  setSelectedPurpose,
  selectedType,
  setSelectedType,
  sortBy,
  setSortBy,
  resultCount,
}) => {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.sheetOverlay}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />

        <View
          style={[styles.filterSheet, SHADOW, { paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.sm }]}
        >
          <View style={styles.sheetGrabber} />

          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Filters & sorting</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} style={styles.sheetCloseButton}>
              <Ionicons name="close" size={20} color={C.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: SPACE.md }}>
            <SectionLabel>Sort by</SectionLabel>
            <View style={styles.sortList}>
              {SORT_OPTIONS.map((opt, i) => {
                const active = sortBy === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.sortItem, i > 0 && styles.sortItemDivider, active && styles.sortItemActive]}
                    onPress={() => setSortBy(opt.key)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name={opt.icon} size={18} color={active ? C.primary : C.muted} />
                    <Text style={[styles.sortText, active && styles.sortTextActive]}>{opt.label}</Text>
                    {active ? <Ionicons name="checkmark" size={18} color={C.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>

            <SectionLabel>Purpose</SectionLabel>
            <ChipRow
              options={['All', ...PURPOSE_CHIPS.map((p) => p.label)]}
              selected={
                selectedPurpose === 'All'
                  ? 'All'
                  : PURPOSE_CHIPS.find((p) => p.key === selectedPurpose)?.label
              }
              onSelect={(label) => {
                const match = PURPOSE_CHIPS.find((p) => p.label === label);
                setSelectedPurpose(match ? match.key : 'All');
              }}
            />

            <SectionLabel>Property type</SectionLabel>
            <ChipRow
              options={['All', ...PROPERTY_TYPES]}
              selected={selectedType}
              onSelect={setSelectedType}
            />
          </ScrollView>

          <View style={styles.sheetFooter}>
            <TouchableOpacity style={styles.sheetReset} onPress={onReset} activeOpacity={0.8}>
              <Text style={styles.sheetResetText}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetApply} onPress={onClose} activeOpacity={0.85}>
              <Text style={styles.sheetApplyText}>
                Show {resultCount} {resultCount === 1 ? 'listing' : 'listings'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function AgentDashboardScreen() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { unreadCounts, user: authUser, isLoading: authLoading } = useAuth();

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  /* The tab bar floats over the bottom of the screen so it can slide away. */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  const tabBottomPad = SPACE.xxxl + tabBarHeight;

  /* Hide the navigator's own bottom tab bar on this screen (and parents). */
  useLayoutEffect(() => {
    const targets = [navigation];
    let current = navigation.getParent();
    while (current) {
      targets.push(current);
      current = current.getParent();
    }

    const hideBars = () =>
      targets.forEach((nav) =>
        nav.setOptions({ tabBarStyle: { display: 'none' }, tabBarVisible: false })
      );
    const showBars = () =>
      targets.forEach((nav) =>
        nav.setOptions({ tabBarStyle: undefined, tabBarVisible: undefined })
      );

    hideBars();
    const unsubFocus = navigation.addListener('focus', hideBars);
    const unsubBlur = navigation.addListener('blur', showBars);

    return () => {
      unsubFocus();
      unsubBlur();
      showBars();
    };
  }, [navigation]);

  const scrollRef = useRef(null);
  const hasLoadedRef = useRef(false);

  // The signed-in user comes from AuthContext (own backend).
  const currentUser = authUser;
  const authReady = !authLoading;
  const agentLandlordId = currentUser?.id ? String(currentUser.id) : null;

  /* ---------- Account details shown in the header ---------- */

  const cover = useCoverUri(currentUser);

  const kind = resolveKind(currentUser);
  const isLandlord = kind === 'LANDLORD';
  const accountLabel = isLandlord ? 'Landlord' : 'Agent';

  const displayName = getUserName(currentUser);
  const email = safeText(currentUser?.email);
  const phone = safeText(currentUser?.phoneNumber);
  const agency = safeText(currentUser?.agencyName);
  const city = safeText(currentUser?.city);
  const licence = isLandlord ? '' : safeText(currentUser?.agentNumber);
  const verified = currentUser?.emailVerified === true || currentUser?.isEmailVerified === true;

  /* Follower numbers: the signed-in user's profile gives the first value,
     then the live poll takes over and keeps them current. */
  const profileFollowers = countOf(
    currentUser?.followersCount,
    currentUser?.followerCount,
    currentUser?.followers
  );
  const profileFollowing = countOf(
    currentUser?.followingCount,
    currentUser?.followingsCount,
    currentUser?.following
  );

  const live = useLiveFollowers(agentLandlordId);
  const allPeople = useMemo(
    () => [...(live.people || []), ...(live.followingPeople || [])],
    [live.people, live.followingPeople]
  );
  const followerPhotos = useFollowerPhotos(allPeople);
  const liked = useLikedProperties(agentLandlordId);
  const likedCount = liked.items ? liked.items.length : 0;
  const followers = live.counts.followers ?? profileFollowers;
  const following = live.counts.following ?? profileFollowing;

  /* ---------- State ---------- */

  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [statusTab, setStatusTab] = useState('active');
  const [selectedPurpose, setSelectedPurpose] = useState('All');
  const [selectedType, setSelectedType] = useState('All');
  const [sortBy, setSortBy] = useState('newest');

  const [isFilterVisible, setIsFilterVisible] = useState(false);

  const [editingProperty, setEditingProperty] = useState(null);
  const [form, setForm] = useState(null);
  const [descWordCount, setDescWordCount] = useState(0);
  const [existingImages, setExistingImages] = useState([]);
  const [newImageUris, setNewImageUris] = useState([]);
  const [existingVideoUrl, setExistingVideoUrl] = useState(null);
  const [newVideoUri, setNewVideoUri] = useState(null);
  const [videoRemoved, setVideoRemoved] = useState(false);

  const [unfollowBusyId, setUnfollowBusyId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  /* Hide the tab bar while the Android keyboard is open. */
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  /* ---------- Auto-hide tab bar on scroll ---------- */
  /* 0 = bar visible, 1 = bar hidden. Driven on the native thread. */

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

  /* Scroll down -> hide, scroll up -> show. Always shown near the top. */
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
      if (y > maxY) return; // bottom overscroll bounce
      if (Math.abs(delta) < SCROLL_DELTA) return;

      setTabsHidden(delta > 0);
    },
    [setTabsHidden]
  );

  useEffect(() => {
    setTabsHidden(false);
  }, [statusTab, setTabsHidden]);

  /* ---------- Search ---------- */

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  /* ---------- Fetch ---------- */

  const fetchProperties = useCallback(
    async (isRefresh = false) => {
      if (!agentLandlordId) return;

      if (isRefresh) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);
      setError('');

      try {
        const response = await axios.get(`${API_BASE_URL}/api/properties/agent/${agentLandlordId}`);
        setProperties(response.data?.properties || []);
      } catch (err) {
        if (err.response?.status === 404) {
          setProperties([]);
        } else {
          console.error('Error fetching properties:', err?.response?.data || err.message);
          setError(err?.response?.data?.error || 'Unable to load your properties.');
        }
      } finally {
        hasLoadedRef.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [agentLandlordId]
  );

  /* Loads on open and quietly refreshes when you come back (e.g. after adding a property). */
  useFocusEffect(
    useCallback(() => {
      if (!authReady) return;
      if (!agentLandlordId) {
        setLoading(false);
        return;
      }
      fetchProperties(false);
    }, [authReady, agentLandlordId, fetchProperties])
  );

  /* Pull to refresh reloads the listings and the follower numbers together. */
  const refetchFollowers = live.refetch;
  const refetchLiked = liked.refetch;
  const handleRefresh = useCallback(() => {
    fetchProperties(true);
    refetchFollowers();
    refetchLiked();
  }, [fetchProperties, refetchFollowers, refetchLiked]);

  /* ---------- Derived data ---------- */

  /* Numbers shown on the Active / Drafts / Review chips. */
  const statusCounts = useMemo(() => {
    const counts = { active: 0, draft: 0, review: 0 };
    properties.forEach((p) => {
      counts[getStatus(p)] += 1;
    });
    return counts;
  }, [properties]);

  const totalViews = useMemo(
    () => properties.reduce((sum, p) => sum + getViews(p), 0),
    [properties]
  );

  const totalLikes = useMemo(
    () => properties.reduce((sum, p) => sum + getLikes(p), 0),
    [properties]
  );

  const filteredProperties = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();

    const list = properties.filter((p) => {
      if (getStatus(p) !== statusTab) return false;
      if (q) {
        const haystack = [p?.title, p?.location, p?.type]
          .map((v) => safeText(v).toLowerCase())
          .join(' ');
        if (!haystack.includes(q)) return false;
      }
      if (selectedPurpose !== 'All' && safeText(p?.purpose) !== selectedPurpose) return false;
      if (selectedType !== 'All' && safeText(p?.type) !== selectedType) return false;
      return true;
    });

    const time = (p) => toDate(p?.createdAt)?.getTime() || 0;
    const sorted = [...list];
    if (sortBy === 'newest') sorted.sort((a, b) => time(b) - time(a));
    if (sortBy === 'oldest') sorted.sort((a, b) => time(a) - time(b));
    if (sortBy === 'views') sorted.sort((a, b) => getViews(b) - getViews(a));
    return sorted;
  }, [properties, debouncedQuery, statusTab, selectedPurpose, selectedType, sortBy]);

  const activeFilterCount =
    (selectedPurpose !== 'All' ? 1 : 0) +
    (selectedType !== 'All' ? 1 : 0) +
    (sortBy !== 'newest' ? 1 : 0);

  const hasAnyFilter = activeFilterCount > 0 || searchQuery.length > 0;

  const resetFilters = () => {
    setSelectedPurpose('All');
    setSelectedType('All');
    setSortBy('newest');
  };

  const clearAll = () => {
    setSearchQuery('');
    resetFilters();
  };

  /* ---------- Navigation ---------- */

  const navigateTo = useCallback(
    (key, params) => {
      const navs = [];
      let cur = navigation;
      while (cur) {
        navs.push(cur);
        cur = cur.getParent();
      }
      const names = [ROUTES[key], ...(ROUTE_FALLBACKS[key] || [])];
      for (const name of names) {
        for (const nav of navs) {
          const registered = nav.getState?.()?.routeNames || [];
          if (registered.includes(name)) {
            nav.navigate(name, params);
            return true;
          }
        }
      }
      console.warn(`AgentDashboard: no route found for "${key}" (tried ${names.join(', ')})`);
      return false;
    },
    [navigation]
  );

  /* Jump to a tab inside PropertiesList. navKey changes each press. */
  const goHomeTab = useCallback(
    (tabKey) => {
      const params = { initialTab: tabKey, navKey: Date.now() };
      if (typeof navigation.popTo === 'function') {
        navigation.popTo(HOME_ROUTE, params);
      } else {
        navigation.navigate({ name: HOME_ROUTE, params, merge: true });
      }
    },
    [navigation]
  );

  /* Agents go to the agent version of the News screen. */
  const goNews = useCallback(() => {
    if (typeof navigation.popTo === 'function') {
      try {
        navigation.popTo(NEWS_ROUTE);
        return;
      } catch {
        /* fall through */
      }
    }
    try {
      navigation.navigate(NEWS_ROUTE);
    } catch (err) {
      console.warn(`AgentDashboard: navigation to "${NEWS_ROUTE}" failed`, err?.message);
    }
  }, [navigation]);

  const openAddProperty = useCallback(() => {
    navigateTo('addProperty');
  }, [navigateTo]);

  const openMessages = useCallback(() => {
    navigateTo('chatList');
  }, [navigateTo]);

  const openFollowerProfile = useCallback(
    (person, avatar) => {
      const ok = navigateTo('userProfile', {
        userId: person.id,
        user: { id: person.id, name: person.name, role: person.role, profileImage: avatar || undefined },
      });
      if (!ok) Alert.alert('Profile unavailable', 'The profile screen could not be opened.');
    },
    [navigateTo]
  );

  const openLikedProperty = useCallback(
    (item) => {
      const propertyId = getPropertyId(item);
      if (!propertyId || !navigateTo('details', { propertyId, property: item })) {
        Alert.alert('Property unavailable', 'The property screen could not be opened.');
      }
    },
    [navigateTo]
  );

  const unfollowAgent = live.unfollow;
  const confirmUnfollow = useCallback(
    (agent) => {
      if (unfollowBusyId) return;
      Alert.alert('Unfollow?', `Stop following ${agent.name}?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unfollow',
          style: 'destructive',
          onPress: async () => {
            setUnfollowBusyId(agent.id);
            const ok = await unfollowAgent(agent.id);
            setUnfollowBusyId(null);
            if (!ok) Alert.alert('Could not update', 'Failed to unfollow. Please try again.');
          },
        },
      ]);
    },
    [unfollowAgent, unfollowBusyId]
  );

  const showFollowers = useCallback(() => {
    setStatusTab('followers');
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
  }, []);

  const openAccount = useCallback(() => {
    if (!navigateTo('account')) {
      Alert.alert('Account unavailable', 'The account screen could not be opened.');
    }
  }, [navigateTo]);

  const scrollToTop = useCallback(() => {
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    setTabsHidden(false);
  }, [setTabsHidden]);

  /* ---------- Edit ---------- */

  const openEdit = useCallback((item) => {
    setEditingProperty(item);
    setForm({
      title: safeText(item.title),
      location: safeText(item.location),
      type: safeText(item.type) || PROPERTY_TYPES[0],
      currency: safeText(item.currency) || 'KSH',
      price: String(parsePrice(item.price)),
      purpose: safeText(item.purpose) || 'BUY',
      description: safeText(item.description),
      nearbyPlaces: Array.isArray(item.nearbyPlaces)
        ? item.nearbyPlaces.join(', ')
        : safeText(item.nearbyPlaces),
    });
    const desc = safeText(item.description).trim();
    setDescWordCount(desc ? desc.split(/\s+/).length : 0);
    setExistingImages(Array.isArray(item.images) ? item.images : []);
    setNewImageUris([]);
    setExistingVideoUrl(item.videoUrl || null);
    setNewVideoUri(null);
    setVideoRemoved(false);
  }, []);

  /* Tapping a card opens its details; falls back to the editor if there is no such route. */
  const openDetails = useCallback(
    (item) => {
      const propertyId = getPropertyId(item);
      if (propertyId && navigateTo('details', { propertyId, property: item })) return;
      openEdit(item);
    },
    [navigateTo, openEdit]
  );

  const closeEdit = () => {
    setEditingProperty(null);
    setForm(null);
  };

  const pickNewImages = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow photo library access to add images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions?.Images ?? ['images'],
      allowsMultipleSelection: true,
      quality: 1,
    });
    if (!result.canceled) {
      const uris = result.assets ? result.assets.map((a) => a.uri) : [result.uri];
      setNewImageUris((prev) => [...prev, ...uris]);
    }
  };

  const pickNewVideo = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow media library access to add a video.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions?.Videos ?? ['videos'],
      allowsMultipleSelection: false,
      quality: 1,
    });
    if (!result.canceled) {
      const uri = result.assets ? result.assets[0].uri : result.uri;
      setNewVideoUri(uri);
      setVideoRemoved(false);
    }
  };

  const handleSave = async () => {
    if (!editingProperty || !form) return;

    const propertyId = getPropertyId(editingProperty);
    if (!propertyId || !agentLandlordId) {
      Alert.alert('Error', 'Missing property or agent ID.');
      return;
    }

    if (!form.title || !form.location || !form.type || !form.currency || !form.price || !form.purpose) {
      Alert.alert('Missing fields', 'Please fill in all required fields.');
      return;
    }

    const parsedPrice = parseFloat(form.price);
    if (Number.isNaN(parsedPrice)) {
      Alert.alert('Invalid price', 'Please enter a valid price.');
      return;
    }

    if (descWordCount > 400) {
      Alert.alert('Description too long', 'Please keep the description under 400 words.');
      return;
    }

    setSaving(true);

    try {
      let uploadedImageUrls = [];
      let uploadedVideoUrl = null;

      if (newImageUris.length > 0 || newVideoUri) {
        const formData = new FormData();
        newImageUris.forEach((uri, i) => {
          formData.append('images', { uri, name: `img${i}.jpg`, type: 'image/jpeg' });
        });
        if (newVideoUri) {
          formData.append('video', { uri: newVideoUri, name: 'property-video.mp4', type: 'video/mp4' });
        }

        const uploadResp = await axios.post(
          `${API_BASE_URL}/api/properties/upload-media`,
          formData,
          { headers: { 'Content-Type': 'multipart/form-data' } }
        );

        uploadedImageUrls = uploadResp.data?.images || [];
        uploadedVideoUrl = uploadResp.data?.video?.url || null;
      }

      const finalImages = [...existingImages, ...uploadedImageUrls];
      const finalVideoUrl = uploadedVideoUrl || (videoRemoved ? null : existingVideoUrl);

      const updateResp = await axios.put(
        `${API_BASE_URL}/api/properties/update/${agentLandlordId}/${propertyId}`,
        {
          title: form.title,
          location: form.location,
          type: form.type,
          currency: form.currency,
          price: parsedPrice,
          description: form.description,
          nearbyPlaces: form.nearbyPlaces,
          images: finalImages,
          purpose: form.purpose,
          videoUrl: finalVideoUrl,
        }
      );

      const updated = updateResp.data?.property;

      setProperties((prev) =>
        prev.map((p) => (getPropertyId(p) === propertyId ? { ...p, ...updated } : p))
      );

      Alert.alert('Saved', 'Property updated successfully.');
      closeEdit();
    } catch (err) {
      console.error('Error updating property:', err?.response?.data || err.message);
      Alert.alert('Error', err?.response?.data?.error || err.message || 'Failed to update property.');
    } finally {
      setSaving(false);
    }
  };

  /* ---------- Delete ---------- */

  const deleteProperty = useCallback(
    async (item) => {
      const propertyId = getPropertyId(item);
      if (!propertyId || !agentLandlordId) return;

      setDeletingId(propertyId);
      try {
        await axios.delete(
          `${API_BASE_URL}/api/properties/delete/${agentLandlordId}/${propertyId}`
        );
        setProperties((prev) => prev.filter((p) => getPropertyId(p) !== propertyId));
      } catch (err) {
        console.error('Error deleting property:', err?.response?.data || err.message);
        Alert.alert('Error', err?.response?.data?.error || 'Failed to delete property.');
      } finally {
        setDeletingId(null);
      }
    },
    [agentLandlordId]
  );

  const confirmDeleteProperty = useCallback(
    (item) => {
      Alert.alert(
        'Delete this property?',
        `"${safeText(item.title) || 'This listing'}" will be permanently removed, along with its chat rooms and media. This can't be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => deleteProperty(item) },
        ]
      );
    },
    [deleteProperty]
  );

  /* The "..." button on each card. */
  const openMoreMenu = useCallback(
    (item) => {
      Alert.alert(safeText(item.title) || 'Listing', undefined, [
        { text: 'Edit listing', onPress: () => openEdit(item) },
        { text: 'Delete listing', style: 'destructive', onPress: () => confirmDeleteProperty(item) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [confirmDeleteProperty, openEdit]
  );

  /* ---------- Edit modal ----------
   * Rendered via a plain function call (NOT as <EditModal />). Declaring it
   * as an inner component made React remount the whole modal on every
   * keystroke, which dropped TextInput focus after each character.
   */

  const renderEditModal = () => {
    if (!editingProperty || !form) return null;

    return (
      <Modal
        visible
        transparent
        animationType="slide"
        onRequestClose={closeEdit}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalWrap}
          >
            <View style={[styles.modalCard, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit property</Text>
                <TouchableOpacity onPress={closeEdit} hitSlop={10} style={styles.sheetCloseButton}>
                  <Ionicons name="close" size={20} color={C.ink} />
                </TouchableOpacity>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 20 }}
              >
                <FormField label="Title">
                  <TextInput
                    style={styles.input}
                    value={form.title}
                    onChangeText={(t) => setForm((f) => ({ ...f, title: t }))}
                    placeholder="Property title"
                    placeholderTextColor={C.muted}
                  />
                </FormField>

                <FormField label="Location">
                  <TextInput
                    style={styles.input}
                    value={form.location}
                    onChangeText={(t) => setForm((f) => ({ ...f, location: t }))}
                    placeholder="Location"
                    placeholderTextColor={C.muted}
                  />
                </FormField>

                <FormField label="Property type">
                  <ChipRow
                    options={PROPERTY_TYPES}
                    selected={form.type}
                    onSelect={(v) => setForm((f) => ({ ...f, type: v }))}
                  />
                </FormField>

                <FormField label="Purpose">
                  <ChipRow
                    options={PURPOSES}
                    selected={form.purpose}
                    onSelect={(v) => setForm((f) => ({ ...f, purpose: v }))}
                  />
                </FormField>

                <FormField label="Currency">
                  <ChipRow
                    options={CURRENCIES}
                    selected={form.currency}
                    onSelect={(v) => setForm((f) => ({ ...f, currency: v }))}
                  />
                </FormField>

                <FormField label="Price">
                  <TextInput
                    style={styles.input}
                    value={form.price}
                    onChangeText={(t) => setForm((f) => ({ ...f, price: t }))}
                    placeholder="Price"
                    placeholderTextColor={C.muted}
                    keyboardType="numeric"
                  />
                </FormField>

                <FormField label={`Description  (${descWordCount}/400 words)`}>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    value={form.description}
                    onChangeText={(t) => {
                      setForm((f) => ({ ...f, description: t }));
                      const trimmed = t.trim();
                      setDescWordCount(trimmed ? trimmed.split(/\s+/).length : 0);
                    }}
                    placeholder="Description"
                    placeholderTextColor={C.muted}
                    multiline
                  />
                  {descWordCount > 400 ? (
                    <Text style={styles.fieldError}>Description exceeds 400 words.</Text>
                  ) : null}
                </FormField>

                <FormField label="Nearby places (comma-separated)">
                  <TextInput
                    style={styles.input}
                    value={form.nearbyPlaces}
                    onChangeText={(t) => setForm((f) => ({ ...f, nearbyPlaces: t }))}
                    placeholder="School, Mall, Hospital"
                    placeholderTextColor={C.muted}
                  />
                </FormField>

                <FormField label={`Photos (${existingImages.length + newImageUris.length})`}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                    {existingImages.map((img, i) => {
                      const uri = getImageUrl(img);
                      return (
                        <View key={`existing-${i}`} style={styles.editThumbWrap}>
                          <Image source={{ uri }} style={styles.editThumb} />
                          <TouchableOpacity
                            style={styles.thumbRemove}
                            onPress={() => setExistingImages((prev) => prev.filter((_, idx) => idx !== i))}
                          >
                            <Text style={styles.thumbRemoveText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                    {newImageUris.map((uri, i) => (
                      <View key={`new-${i}`} style={styles.editThumbWrap}>
                        <Image source={{ uri }} style={styles.editThumb} />
                        <View style={styles.thumbNewBadge}>
                          <Text style={styles.thumbNewBadgeText}>NEW</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.thumbRemove}
                          onPress={() => setNewImageUris((prev) => prev.filter((_, idx) => idx !== i))}
                        >
                          <Text style={styles.thumbRemoveText}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                  <TouchableOpacity style={styles.secondaryButton} onPress={pickNewImages}>
                    <Ionicons name="images-outline" size={17} color={C.primary} />
                    <Text style={styles.secondaryButtonText}>Add photos</Text>
                  </TouchableOpacity>
                </FormField>

                <FormField label="Video">
                  {newVideoUri ? (
                    <View style={styles.videoRow}>
                      <Text style={styles.videoRowText}>🎬 New video selected</Text>
                      <TouchableOpacity onPress={() => setNewVideoUri(null)}>
                        <Text style={styles.videoRowRemove}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  ) : existingVideoUrl && !videoRemoved ? (
                    <View style={styles.videoRow}>
                      <Text style={styles.videoRowText}>🎬 Current video attached</Text>
                      <TouchableOpacity onPress={() => setVideoRemoved(true)}>
                        <Text style={styles.videoRowRemove}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <Text style={styles.noVideoText}>No video attached.</Text>
                  )}
                  <TouchableOpacity style={[styles.secondaryButton, { marginTop: 8 }]} onPress={pickNewVideo}>
                    <Ionicons name="videocam-outline" size={17} color={C.primary} />
                    <Text style={styles.secondaryButtonText}>
                      {existingVideoUrl || newVideoUri ? 'Replace video' : 'Add video (optional)'}
                    </Text>
                  </TouchableOpacity>
                </FormField>
              </ScrollView>

              <View style={styles.modalFooter}>
                <TouchableOpacity style={styles.footerCancel} onPress={closeEdit} disabled={saving}>
                  <Text style={styles.footerCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.footerSave} onPress={handleSave} disabled={saving} activeOpacity={0.85}>
                  {saving ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.footerSaveText}>Save changes</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    );
  };

  /* ---------- Not logged in ---------- */

  if (authReady && !agentLandlordId) {
    return (
      <View style={styles.authWrap}>
        <Ionicons name="log-in-outline" size={40} color={C.primary} />
        <Text style={styles.emptyTitle}>You're not logged in</Text>
        <Text style={styles.emptyText}>Please log in to view and manage your properties.</Text>
      </View>
    );
  }

  /* ---------- Bottom tabs (same as AgentNewsUpdates) ----------
   * Explore | News | + | ERP | Dashboard
   * "Dashboard" is the active tab here; tapping it scrolls back to the top.
   */

  const TABS = [
    { key: 'properties', label: 'Explore', icon: 'home', iconOff: 'home-outline', onPress: () => goHomeTab('properties') },
    { key: 'news', label: 'News', icon: 'newspaper', iconOff: 'newspaper-outline', onPress: goNews },
    { key: 'addProperty', label: 'Add property', icon: 'add', iconOff: 'add', center: true, onPress: openAddProperty },
    // ERP opens the "Link your ERP" tab inside PropertiesList (initialTab: 'erp').
    { key: 'erp', label: 'ERP', icon: 'briefcase', iconOff: 'briefcase-outline', onPress: () => goHomeTab('erp') },
    { key: 'myListings', label: 'Dashboard', icon: 'grid', iconOff: 'grid-outline', onPress: scrollToTop },
  ];

  /* How your listings perform. */
  const STAT_ITEMS = [
    { key: 'listings', icon: 'business-outline', value: compactCount(properties.length), label: 'Listings' },
    { key: 'views', icon: 'eye-outline', value: compactCount(totalViews), label: 'Views' },
    { key: 'likes', icon: 'heart-outline', value: compactCount(totalLikes), label: 'Likes' },
    {
      key: 'unread',
      icon: 'chatbubble-ellipses-outline',
      value: compactCount(totalUnread),
      label: 'Enquiries',
      alert: totalUnread > 0,
      onPress: openMessages,
    },
  ];

  const CHIP_TABS = [
    ...STATUS_TABS.map((t) => ({ ...t, count: statusCounts[t.key] || 0 })),
    { key: 'followers', label: 'Followers', count: followers },
    { key: 'following', label: 'Following', count: following },
    { key: 'liked', label: 'Liked', count: likedCount },
  ];
  const isListingTab = statusTab === 'active' || statusTab === 'draft' || statusTab === 'review';

  const initialLoading = authLoading || (loading && !hasLoadedRef.current);
  const noneInTab = statusCounts[statusTab] === 0;

  /* ---------- Followers ---------- */

  /* One list of people: your followers, or the people you follow. */
  const renderPeople = ({ list, total, title, sub, emptyTitle, emptyText }) => {
    if (list === null) {
      return (
        <View style={{ paddingTop: SPACE.xl }}>
          {total === 0 ? (
            <EmptyState icon="people-outline" title={emptyTitle} text={emptyText} />
          ) : (
            <ActivityIndicator color={C.primary} />
          )}
        </View>
      );
    }

    return (
      <>
        <View style={styles.sectionWrap}>
          <SectionRow title={title} sub={sub} />
        </View>
        {list.length === 0 ? (
          <EmptyState icon="people-outline" title={emptyTitle} text={emptyText} />
        ) : (
          list.map((person) => (
            <FollowerCard
              key={person.id}
              person={person}
              avatar={person.avatar || followerPhotos[person.id]?.avatar || null}
              onOpen={openFollowerProfile}
            />
          ))
        )}
      </>
    );
  };

  const renderFollowers = () =>
    renderPeople({
      list: live.people,
      total: followers,
      title: 'Your followers',
      sub: `${followers} ${followers === 1 ? 'person follows' : 'people follow'} you`,
      emptyTitle: 'No followers yet',
      emptyText: 'When clients follow your profile they will show up here.',
    });

  const renderFollowing = () => {
    const list = live.followingPeople;

    if (list === null) {
      return (
        <View style={{ paddingTop: SPACE.xl }}>
          {following === 0 ? (
            <EmptyState
              icon="people-outline"
              title="Not following anyone yet"
              text="Follow agents and landlords from their listings to keep track of them here."
              buttonLabel="Find agents"
              onPress={() => goHomeTab('properties')}
            />
          ) : (
            <ActivityIndicator color={C.primary} />
          )}
        </View>
      );
    }

    return (
      <>
        <View style={styles.sectionWrap}>
          <SectionRow
            title="Following"
            sub={`${list.length} ${list.length === 1 ? 'agent' : 'agents'}`}
          />
        </View>
        {list.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="Not following anyone yet"
            text="Follow agents and landlords from their listings to keep track of them here."
            buttonLabel="Find agents"
            onPress={() => goHomeTab('properties')}
          />
        ) : (
          list.map((person) => (
            <FollowingCard
              key={person.id}
              agent={{
                ...person,
                name: person.name || followerPhotos[person.id]?.name || 'Agent / Landlord',
                avatar: person.avatar || followerPhotos[person.id]?.avatar || null,
              }}
              onOpen={openFollowerProfile}
              onUnfollow={confirmUnfollow}
              busy={unfollowBusyId === person.id}
            />
          ))
        )}
      </>
    );
  };

  const renderLiked = () => {
    const list = liked.items;

    if (list === null) {
      return (
        <View style={{ paddingTop: SPACE.xl }}>
          <ActivityIndicator color={C.primary} />
        </View>
      );
    }

    return (
      <>
        <View style={styles.sectionWrap}>
          <SectionRow
            title="Liked properties"
            sub={`${list.length} ${list.length === 1 ? 'property' : 'properties'} you liked`}
          />
        </View>
        {list.length === 0 ? (
          <EmptyState
            icon="heart-outline"
            title="No liked properties yet"
            text="Tap the heart on a property to save it here."
          />
        ) : (
          list.map((item, index) => (
            <LikedCard
              key={getPropertyId(item) || `liked-${index}`}
              item={item}
              onOpen={openLikedProperty}
            />
          ))
        )}
      </>
    );
  };

  /* ---------- Listings ---------- */

  const renderListings = () => {
    if (initialLoading) {
      return (
        <View style={{ paddingTop: SPACE.xl }}>
          {[0, 1, 2].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </View>
      );
    }

    if (error && properties.length === 0) {
      return (
        <EmptyState
          icon="cloud-offline-outline"
          color={C.danger}
          soft={C.dangerSoft}
          title="Couldn't load your properties"
          text={error}
          buttonLabel="Try again"
          onPress={() => fetchProperties(false)}
        />
      );
    }

    return (
      <>
        <View style={styles.sectionWrap}>
          <SectionRow
            title={SECTION_TITLES[statusTab]}
            sub={`${filteredProperties.length} ${filteredProperties.length === 1 ? 'listing' : 'listings'}${
              hasAnyFilter && !noneInTab ? ' match your filters' : ''
            }`}
          />
        </View>

        {filteredProperties.length === 0 ? (
          noneInTab ? (
            <EmptyState
              icon="home-outline"
              title="No listings yet"
              text={EMPTY_COPY[statusTab]}
              buttonLabel={statusTab === 'active' ? 'Add property' : undefined}
              onPress={openAddProperty}
            />
          ) : (
            <EmptyState
              icon="search-outline"
              title="No matches found"
              text="Try a different search or remove a filter."
              buttonLabel={hasAnyFilter ? 'Clear search and filters' : undefined}
              onPress={clearAll}
            />
          )
        ) : (
          filteredProperties.map((item, index) => (
            <ListingCard
              key={getPropertyId(item) || `property-${index}`}
              item={item}
              isDeleting={deletingId === getPropertyId(item)}
              onOpen={openDetails}
              onEdit={openEdit}
              onMore={openMoreMenu}
            />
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
        ref={scrollRef}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: tabBottomPad }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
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
              verified={verified}
              followers={followers}
              following={following}
              likes={totalLikes}
            />
            <RoleLines
              accountLabel={accountLabel}
              agency={agency}
              city={city}
              phone={phone}
              email={email}
              licence={licence}
              verified={verified}
            />
          </View>

          {error && properties.length > 0 ? (
            <View style={styles.errorBanner}>
              <Ionicons name="cloud-offline-outline" size={18} color={C.danger} />
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          {/* ---------- Performance ---------- */}
          <View style={styles.blockWrap}>
            <StatsStrip stats={STAT_ITEMS} />
          </View>

          {/* ---------- Chips: Active | Drafts | Review | Followers ---------- */}
          <TabChips tabs={CHIP_TABS} active={statusTab} onChange={setStatusTab} />

          {!isListingTab ? null : (
            <SearchRow
              value={searchQuery}
              onChange={setSearchQuery}
              onOpenFilters={() => setIsFilterVisible(true)}
              filterCount={activeFilterCount}
            />
          )}

          {statusTab === 'followers'
            ? renderFollowers()
            : statusTab === 'following'
            ? renderFollowing()
            : statusTab === 'liked'
            ? renderLiked()
            : renderListings()}

          <Text style={styles.versionText}>Interpark · {accountLabel.toLowerCase()}</Text>
        </View>
      </ScrollView>

      {/* New follower banner: slides in from the top, auto-hides, tap to see followers. */}
      <FollowerToast
        notice={live.notice}
        topInset={insets.top}
        onDismiss={live.dismissNotice}
        onOpen={showFollowers}
      />

      {/* Bottom tabs: Explore | News | + | ERP | Dashboard.
          White bar, active tab turns brand teal. Slides away on scroll down
          and returns on scroll up. Hidden on Android while the keyboard is open. */}
      {!keyboardVisible ? (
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
            if (tab.center) {
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={styles.bottomTabItem}
                  onPress={tab.onPress}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={tab.label}
                >
                  <View style={[styles.bottomTabPlus, SHADOW_SOFT]}>
                    <Ionicons name="add" size={28} color="#fff" />
                  </View>
                </TouchableOpacity>
              );
            }

            const active = tab.key === 'myListings';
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
      ) : null}

      <FilterSheet
        visible={isFilterVisible}
        onClose={() => setIsFilterVisible(false)}
        onReset={resetFilters}
        selectedPurpose={selectedPurpose}
        setSelectedPurpose={setSelectedPurpose}
        selectedType={selectedType}
        setSelectedType={setSelectedType}
        sortBy={sortBy}
        setSortBy={setSortBy}
        resultCount={filteredProperties.length}
      />

      {renderEditModal()}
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
  authWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 30, gap: 10 },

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

  /* Sheet (rounded white body overlapping the cover) */
  sheet: {
    flexGrow: 1,
    marginTop: -SHEET_OVERLAP,
    borderTopLeftRadius: R.sheet,
    borderTopRightRadius: R.sheet,
    backgroundColor: C.surface,
  },
  sheetPad: { paddingHorizontal: LIST_PADDING },
  blockWrap: { marginTop: SPACE.xl, paddingHorizontal: LIST_PADDING },

  /* Identity row */
  identityRow: { flexDirection: 'row', alignItems: 'flex-start' },
  identityInfo: { flex: 1, paddingTop: SPACE.lg },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  profileName: {
    flexShrink: 1,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: C.ink,
  },
  verifiedIcon: { marginLeft: 5 },
  profileMeta: { marginTop: 4, fontSize: 12.5, lineHeight: 18, color: C.body },
  profileMetaStrong: { fontWeight: '700', color: C.ink },

  /* Role lines */
  roleBlock: { marginTop: SPACE.md, gap: 6 },
  roleLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  roleText: { flex: 1, fontSize: 13.5, fontWeight: '700', color: C.ink },
  roleSubText: { flexShrink: 1, fontSize: 12.5, color: C.body },
  verifyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 18,
    paddingHorizontal: 6,
    borderRadius: R.pill,
  },
  verifyTagOk: { backgroundColor: C.successSoft },
  verifyTagWarn: { backgroundColor: C.goldSoft },
  verifyTagText: { fontSize: 10, fontWeight: '700' },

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
  errorBannerText: { flex: 1, fontSize: 13, lineHeight: 18, color: C.danger, fontWeight: '600' },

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
  toastPhoto: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.primarySoft },
  toastTitle: { fontSize: 14, fontWeight: '800', color: C.ink },
  toastSub: { marginTop: 1, fontSize: 12.5, color: C.body },

  /* Small avatar (following cards) */
  avatarRing: { padding: 2, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },
  avatarImage: { backgroundColor: C.primarySoft },
  avatarFallback: { backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontWeight: '800', color: C.primary },

  /* Following card (same as the client dashboard) */
  postShadow: {
    marginHorizontal: LIST_PADDING,
    marginBottom: SPACE.md,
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
  agentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.md,
  },
  agentCardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minWidth: 0 },
  agentCardBody: { flex: 1, minWidth: 0 },
  agentCardMeta: { marginTop: 1, fontSize: 12.5, color: C.muted },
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

  /* Follower card */
  followerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  followerPhoto: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.primarySoft },
  followerPhotoFallback: { alignItems: 'center', justifyContent: 'center' },
  followerInitial: { fontSize: 20, fontWeight: '800', color: C.primary },
  followerName: { fontSize: 15.5, lineHeight: 21, fontWeight: '800', color: C.ink },
  followerMeta: { marginTop: 1, fontSize: 12.5, color: C.muted },

  /* Stats strip */
  statsCard: {
    flexDirection: 'row',
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    paddingVertical: SPACE.md + 2,
  },
  statCell: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 4 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: C.line },
  statValue: { fontSize: 19, lineHeight: 24, fontWeight: '800', color: C.ink },
  statLabel: { fontSize: 11.5, fontWeight: '600', color: C.muted },

  /* Status chips (same as the client dashboard, with a count) */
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

  /* Search + filter */
  searchRow: {
    marginTop: SPACE.md,
    paddingHorizontal: LIST_PADDING,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  searchField: {
    flex: 1,
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderRadius: R.pill,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  searchInput: { flex: 1, ...TYPE.body, fontSize: 13.5, color: C.ink, paddingVertical: 0 },
  filterBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: C.primary,
    borderWidth: 2,
    borderColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },

  /* Sections */
  sectionWrap: { marginTop: SPACE.xl, paddingHorizontal: LIST_PADDING },
  sectionRow: { marginBottom: SPACE.md },
  sectionTitle: { fontSize: 20, lineHeight: 26, fontWeight: '800', color: C.ink },
  sectionSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },

  /* Listing card */
  rowShadow: {
    marginHorizontal: LIST_PADDING,
    marginBottom: SPACE.md,
    borderRadius: R.lg,
    backgroundColor: C.surface,
  },
  card: {
    borderRadius: R.lg,
    backgroundColor: C.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.line,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.sm + 2,
  },
  rowThumb: {
    width: ROW_THUMB,
    height: ROW_THUMB,
    borderRadius: R.sm + 2,
    overflow: 'hidden',
    backgroundColor: '#DCE4E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowThumbTag: { position: 'absolute', top: 5, left: 5 },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  thumbEmptyText: { ...TYPE.caption, fontSize: 11, fontWeight: '500', color: C.muted },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '800', color: C.ink },
  rowLocation: { marginTop: 1, flexDirection: 'row', alignItems: 'center', gap: 3 },
  rowLocationText: { flex: 1, fontSize: 12, color: C.muted },
  rowPriceLine: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowPrice: { flexShrink: 1, fontSize: 16, lineHeight: 21, fontWeight: '800', color: C.primary },
  rowPriceUnit: { fontSize: 12, fontWeight: '700', color: C.primary },
  priceOnRequest: { fontSize: 14, fontWeight: '700', color: C.body },
  rowTag: {
    paddingHorizontal: 7,
    height: 18,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTagText: { fontSize: 10.5, fontWeight: '700' },
  purposeTagRent: { backgroundColor: C.successSoft },
  purposeTagSale: { backgroundColor: C.primarySoft },
  purposeTagTextRent: { color: C.success },
  purposeTagTextSale: { color: C.primary },
  rowMeta: { marginTop: 4, fontSize: 11.5, fontWeight: '500', color: C.muted },

  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 42,
    paddingLeft: SPACE.md,
    paddingRight: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  viewsRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  viewsText: { flexShrink: 1, fontSize: 12.5, fontWeight: '500', color: C.muted },
  footerActions: { flexDirection: 'row', alignItems: 'center' },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 42,
    paddingHorizontal: SPACE.md,
  },
  editBtnText: { fontSize: 13, fontWeight: '700', color: C.ink },
  footerDivider: { width: 1, height: 16, backgroundColor: C.line },
  moreBtn: { width: 40, height: 42, alignItems: 'center', justifyContent: 'center' },

  /* Pills on the thumbnail */
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    height: 20,
    borderRadius: R.pill,
  },
  pillText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2 },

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
  skeletonTitle: { width: '75%', height: 16, marginBottom: 8 },
  skeletonLine: { width: '55%', height: 12, marginBottom: 10 },
  skeletonPrice: { width: '40%', height: 18 },
  skeletonStrip: { height: 42, borderRadius: 0 },

  versionText: { marginTop: SPACE.xl + 2, textAlign: 'center', fontSize: 11.5, color: C.muted },

  /* Bottom tabs: white bar with rounded top (identical to AgentNewsUpdates). */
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
  bottomTabPlus: {
    width: TAB_PLUS_SIZE,
    height: TAB_PLUS_SIZE,
    borderRadius: TAB_PLUS_SIZE / 2,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Filter sheet */
  sheetOverlay: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  filterSheet: {
    maxHeight: '90%',
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.md,
  },
  sheetGrabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: SPACE.md },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACE.xs },
  sheetTitle: { ...TYPE.h1, fontSize: 19, color: C.ink },
  sheetCloseButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: { marginTop: SPACE.xl, marginBottom: SPACE.sm + 2, ...TYPE.h3, fontSize: 13.5, color: C.ink },
  optChipRow: { gap: SPACE.sm, paddingRight: SPACE.sm },
  optChip: { height: 36, paddingHorizontal: SPACE.md + 3, borderRadius: R.pill, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  optChipActive: { backgroundColor: C.primary, borderColor: C.primary },
  optChipText: { fontSize: 13, fontWeight: '600', color: C.body },
  optChipTextActive: { color: '#fff' },
  sortList: { borderRadius: R.md, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  sortItem: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: SPACE.md + 2, height: 48, backgroundColor: C.surface },
  sortItemDivider: { borderTopWidth: 1, borderTopColor: C.line },
  sortItemActive: { backgroundColor: C.primarySoft },
  sortText: { flex: 1, fontSize: 14, color: C.body, fontWeight: '600' },
  sortTextActive: { color: C.primary, fontWeight: '800' },
  sheetFooter: { flexDirection: 'row', gap: SPACE.sm + 2, paddingTop: SPACE.md + 2, borderTopWidth: 1, borderTopColor: C.line },
  sheetReset: { paddingHorizontal: SPACE.xl, height: 48, borderRadius: R.md, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  sheetResetText: { fontSize: 14, fontWeight: '700', color: C.body },
  sheetApply: { flex: 1, height: 48, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  sheetApplyText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  /* Edit modal */
  modalOverlay: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  modalWrap: { maxHeight: '92%' },
  modalCard: {
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.lg,
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACE.sm },
  modalTitle: { ...TYPE.h1, fontSize: 19, color: C.ink },

  field: { marginTop: SPACE.lg - 2 },
  fieldLabel: { marginBottom: 7, fontSize: 13, fontWeight: '700', color: C.body },
  input: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: R.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14.5,
    color: C.ink,
    backgroundColor: C.bg,
  },
  textArea: { minHeight: 90, textAlignVertical: 'top' },
  fieldError: { marginTop: 5, fontSize: 12, color: C.danger },
  noVideoText: { fontSize: 12.5, color: C.muted },

  editThumbWrap: { position: 'relative', marginRight: 10 },
  editThumb: { width: 78, height: 78, borderRadius: R.sm, backgroundColor: C.bg },
  thumbRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemoveText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  thumbNewBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: C.gold,
  },
  thumbNewBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },

  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
  },
  secondaryButtonText: { color: C.primary, fontSize: 13.5, fontWeight: '700' },

  videoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  videoRowText: { fontSize: 13.5, color: C.ink, fontWeight: '600' },
  videoRowRemove: { fontSize: 13, color: C.danger, fontWeight: '700' },

  modalFooter: {
    flexDirection: 'row',
    gap: SPACE.sm + 2,
    marginTop: SPACE.lg,
    paddingTop: SPACE.md + 2,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  footerCancel: { paddingHorizontal: SPACE.xl, height: 48, borderRadius: R.md, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  footerCancelText: { fontSize: 14.5, fontWeight: '700', color: C.body },
  footerSave: { flex: 1, height: 48, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  footerSaveText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
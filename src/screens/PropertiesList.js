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
  BackHandler,
  Easing,
  FlatList,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';

import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import { API_BASE_URL } from '../config/api';

import { fetchPropertiesPage } from '../services/propertiesApi';
import { tokenStore } from '../services/authApi';
import { getListingCoords, getLocationLabel } from '../utils/location';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS
|--------------------------------------------------------------------------
|
| NOTE: move C / R / SPACE / SERIF / TYPE / SHADOW / SHADOW_SOFT into a single
| `src/theme.js` and import it from every screen so the brand stays in sync.
|
| Colour roles (so every colour means one thing):
|   primary  -> brand teal, main actions, prices, active tab
|   info     -> map / location / "about" content
|   success  -> rent, verified, account, call
|   gold     -> featured / professional
|   whatsapp -> WhatsApp only
|   danger   -> likes (heart), unread badges, destructive / error
|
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
  overlay: 'rgba(10,45,54,0.55)',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
  display: { fontSize: 26, fontWeight: '800', lineHeight: 32, letterSpacing: 0.2 },
  h1: { fontSize: 22, fontWeight: '800', lineHeight: 28, letterSpacing: 0.1 },
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  bodyStrong: { fontSize: 14.5, fontWeight: '700', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  label: { fontSize: 11.5, fontWeight: '700', lineHeight: 15, letterSpacing: 0.3 },
};

/*
 * Primary elevation: modals, top-layer UI.
 * NOTE: on iOS a shadow is clipped when `overflow: 'hidden'` is on the SAME
 * view, so shadowed views never clip; an inner view does the clipping.
 */
const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  android: { elevation: 4, shadowColor: '#0B2530' },
});

/* Secondary elevation: cards, search field, round buttons, tiles. */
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
|
| Properties are read through the Express backend (paged, newest first).
| Favorites, follows, notifications and chat also use the Express backend.
|
| Favorites / likes:
|   - Every signed-in user (client, agent, landlord) can favorite listings.
|   - Nobody can favorite their own listing.
|   - `likesCount` on each property is maintained by the backend.
|
| Follows:
|   - Every signed-in user can follow the agent / landlord behind a listing.
|   - Nobody can follow themselves.
|   - Each property card shows the agent's name with a Follow button.
|
| Notifications (bell at the top):
|   - GET /api/notifications -> { notifications: [{ id, type, title, body,
|     createdAt, url?, read? }] }
|   - `type` containing "update" / "release" / "version" shows under the
|     "App updates" tab; everything else shows under "Notifications".
|   - Chat / message items are filtered out on purpose.
|   - Read state is kept on the device (AsyncStorage), per user.
|
*/

// Primary route names in your navigator.
const ROUTES = {
  chatRoom: 'ChatRooms',
  chatList: 'ChatList',
  details: 'PropertyDetails',
  map: 'MapPlace',
  addProperty: 'AddProperty', // <-- change to your actual add-property route name
  myListings: 'AgentDashboardScreen', // agents' / landlords' dashboard (AgentDashboardScreen.js)
  clientDashboard: 'ClientDashboardScreen', // clients' dashboard (ClientDashboardScreen.js)
  news: 'NewsUpdates', // News screen for clients (same one the guest app uses)
  agentNews: 'AgentNewsUpdates', // News screen for agents / landlords (AgentNewsUpdates.js)
  // "Profile" tab: AgentDashboard -> AgentProfile (agents / landlords),
  // ClientDashboard -> Profile.js (clients).
  profile: 'Profile', // clients' profile (Profile.js)
  agentProfile: 'AgentProfile', // agents' / landlords' profile (AgentProfile.js)
};

// Alternate names tried (in order) if the primary name isn't registered.
const ROUTE_FALLBACKS = {
  details: ['PropertyDetail', 'PropertyDetailsScreen'],
  addProperty: ['AddProperties', 'AddListing'],
  myListings: [],
  news: ['NewsUpdatesScreen', 'News', 'NewsScreen'],
  agentNews: ['AgentNewsUpdatesScreen', 'AgentNews'],
  chatList: ['ChatLists', 'Messages'],
  chatRoom: ['ChatRoom'],
  map: ['Map'],
  profile: ['ClientProfile'],
  agentProfile: ['AgentProfileScreen'],
};

// Follow endpoints (relative to API_BASE_URL). The user comes from the token.
const FOLLOW_API = {
  list: '/api/follows',
  add: '/api/follows',
  remove: (agentId) => `/api/follows/${encodeURIComponent(agentId)}`,
};

// App notifications + app updates (relative to API_BASE_URL).
const NOTIFICATION_API = {
  list: '/api/notifications',
};

const NOTIF_READ_KEY = 'interpark_read_notifications';

const PROPERTIES_PAGE_SIZE = 50;

// Side padding for the whole home screen (header, banner, cards).
const LIST_PADDING = 20;

// Space between stacked property cards.
const CARD_GAP = 12;

// Gap between the two property cards in a row (and between rows).
const GRID_GAP = 12;

// Only these roles may upload properties (compared case-insensitively).
const UPLOAD_ROLES = ['AGENT_LANDLORD', 'AGENT', 'LANDLORD'];

// Diameter of the round "+" button in the bottom tab bar.
const TAB_PLUS_SIZE = 46;

/*
 * Auto-hiding bottom tab bar (same metrics as GuestMode).
 */
const TAB_ITEM_HEIGHT = 56;
const TAB_TOP_PAD = 8;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;

// "Homes across Nairobi" banner slideshow
const BANNER_SLIDE_MS = 4500; // time each photo stays on screen
const BANNER_FADE_MS = 900; // crossfade duration
const BANNER_MAX_SLIDES = 6; // max photos in the slideshow
const BANNER_ZOOM = 1.08; // slow "Ken Burns" zoom on the visible photo

// Height of the menu / logo / bell / profile row (the avatar is the tallest item).
// The top bar auto-hides on scroll together with the bottom tab bar.
const TOP_ROW_HEIGHT = 42;

/*
 * Cover photo behind the greeting (the one chosen in Profile).
 * It fades into the page background at the bottom, and softly at the top so it
 * blends with the floating top bar. Same storage key as Profile.js.
 */
const COVER_STORAGE_KEY = 'interpark_cover_photo';
const GREETING_COVER_HEIGHT = 190;
const GREETING_FADE_STEPS = 28;
const GREETING_TOP_FADE_HEIGHT = 24;
const GREETING_TOP_FADE_STEPS = 8;

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const SUPPORT_EMAIL = 'support@interparkenterprises.co.ke';

// Used to turn local numbers (0712 345 678) into international ones.
const DEFAULT_COUNTRY_CODE = '254';

/* Text shown beside the pin at the top of the home screen. */
const HOME_LOCATION = 'Nairobi, Kenya';

const CURRENCIES = ['All', 'KES', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'];

const CURRENCY_SYMBOLS = {
  USD: '$',
  KES: 'KSh',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
};

/*
| Chips hidden from the "Browse by category" row. "All" is the implied
| default; "Villa" is hidden per request. Villa listings still show.
*/
const HIDDEN_CATEGORY_CHIPS = ['All', 'Villa'];

const BEDROOM_OPTIONS = [
  { label: 'Any', value: 0 },
  { label: '1+', value: 1 },
  { label: '2+', value: 2 },
  { label: '3+', value: 3 },
  { label: '4+', value: 4 },
  { label: '5+', value: 5 },
];

const SORT_OPTIONS = [
  { key: 'newest', label: 'Newest first', icon: 'time-outline' },
  { key: 'priceAsc', label: 'Price: low to high', icon: 'trending-up-outline' },
  { key: 'priceDesc', label: 'Price: high to low', icon: 'trending-down-outline' },
];

/* In-screen tab keys that may be requested through route params.
   ('account' is handled separately: it opens the real Profile screen.) */
const CONTENT_TAB_KEYS = ['properties', 'favorites', 'about', 'search', 'erp'];

/* Titles for the sub-header shown on the non-home tabs. */
const TAB_TITLES = {
  favorites: 'My favorites',
  about: 'About Interpark',
  erp: 'ERP',
};

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

function safeText(value) {
  return value === null || value === undefined ? '' : String(value);
}

function isRent(item) {
  return /rent|lease/i.test(safeText(item?.purpose));
}

/*
 * The quick tiles under the search field. Each one narrows the list;
 * tapping the active tile again clears it.
 */
const QUICK_CATEGORIES = [
  { key: 'rent', label: 'Rent', icon: 'home-outline', match: (item) => isRent(item) },
  {
    key: 'buy',
    label: 'Buy',
    icon: 'home-outline',
    match: (item) => !isRent(item) && /sale|sell|buy/i.test(safeText(item?.purpose)),
  },
  {
    key: 'land',
    label: 'Land',
    icon: 'map-outline',
    match: (item) => /land|plot|acre/i.test(safeText(item?.type)),
  },
  {
    key: 'commercial',
    label: 'Commercial',
    icon: 'business-outline',
    match: (item) =>
      /commercial|office|shop|retail|warehouse|industrial/i.test(safeText(item?.type)),
  },
];

/* 'Ksh', 'KSH', 'kes', '' -> 'KES' */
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

/* Number of users who favorited a listing (maintained by the backend). */
const getLikesCount = (item) => Math.max(0, Number(item?.likesCount) || 0);

const parsePrice = (price) => {
  if (price === null || price === undefined) return 0;

  if (typeof price === 'object') {
    return Number(price.$numberDouble ?? price.$numberInt ?? price.value ?? 0) || 0;
  }

  if (typeof price === 'string') {
    return Number(price.replace(/[^0-9.-]/g, '')) || 0;
  }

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

const getImageUrl = (image) => {
  if (!image) return null;

  let value = '';

  if (typeof image === 'string') {
    value = image;
  } else if (typeof image === 'object') {
    value =
      image.url ||
      image.downloadUrl ||
      image.downloadURL ||
      image.path ||
      image.filename ||
      '';
  }

  if (!value) return null;
  if (/^(https?|file):\/\//i.test(value)) return value;

  return `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
};

const getImageUrls = (property) =>
  Array.isArray(property?.images) ? property.images.map(getImageUrl).filter(Boolean) : [];

const getVideoUrl = (property) => property?.videoUrl || property?.video?.url || null;

/* Firestore Timestamp | ISO string | millis  ->  Date | null */
const toDate = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const timeAgo = (date) => {
  if (!date) return '';
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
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

const isNewListing = (date) => !!date && Date.now() - date.getTime() < 7 * 24 * 60 * 60 * 1000;

const formatAmount = (amount) => {
  try {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(amount);
  } catch {
    return String(Math.round(amount));
  }
};

const formatMoney = (amount, currency) => {
  const code = normCurrency(currency);
  const symbol = CURRENCY_SYMBOLS[code] || code;
  return `${symbol} ${formatAmount(amount)}`;
};

/* A missing / zero price reads "Price on request" instead of "KSh 0". */
const hasPrice = (item) => parsePrice(item?.price) > 0;

const getPriceLabel = (item) =>
  hasPrice(item) ? formatMoney(parsePrice(item?.price), item?.currency) : 'Price on request';

const getUniqueValues = (properties, field) => [
  'All',
  ...Array.from(
    new Set(properties.map((item) => safeText(item?.[field]).trim()).filter(Boolean))
  ),
];

/* Min / max of the real (> 0) prices, optionally for one currency. */
const getPriceRange = (properties, currency = 'All') => {
  const filtered =
    currency === 'All'
      ? properties
      : properties.filter((item) => normCurrency(item?.currency) === currency);

  const prices = filtered.map((i) => parsePrice(i?.price)).filter((p) => p > 0);

  if (!prices.length) return { min: 0, max: 1 };

  const min = Math.floor(Math.min(...prices));
  const max = Math.ceil(Math.max(...prices));
  return { min, max: max > min ? max : min + 1 };
};

/* Normalised, display-ready facts for a listing. */
const getFacts = (item) => ({
  beds: pickNumber(item?.bedrooms, item?.beds, item?.bedroom),
  baths: pickNumber(item?.bathrooms, item?.baths, item?.bathroom),
  area: pickNumber(item?.area, item?.size, item?.squareFeet, item?.sqft, item?.squareMeters),
  areaUnit: safeText(item?.areaUnit) || (item?.squareMeters ? 'm²' : 'sq ft'),
  parking: pickNumber(item?.parking, item?.parkingSpaces, item?.garage),
});

const getAgentName = (item) =>
  safeText(item?.agentName || item?.ownerName || item?.agent?.name || item?.listedBy);

const getAgentPhone = (item) =>
  safeText(item?.agentPhone || item?.phone || item?.contactPhone || item?.agent?.phone);

const isVerifiedListing = (item) => !!(item?.verified || item?.agentVerified);

/*
 * Turns whatever the agent typed into digits that tel: / wa.me accept.
 *   '0712 345 678'   -> '+254712345678'
 *   '+254 712345678' -> '+254712345678'
 *   '254712345678'   -> '+254712345678'
 *   '712345678'      -> '+254712345678'
 * Returns '' when nothing usable is left.
 */
const normalizePhone = (raw) => {
  let p = safeText(raw).replace(/[^0-9+]/g, '');
  if (!p) return '';

  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  if (p.startsWith('+')) return p.length >= 8 ? p : '';

  if (p.startsWith('0')) p = `${DEFAULT_COUNTRY_CODE}${p.slice(1)}`;
  else if (p.length === 9) p = `${DEFAULT_COUNTRY_CODE}${p}`;

  return p.length >= 8 ? `+${p}` : '';
};

/*
 * The follows endpoint may return plain id strings or objects such as
 * { agentId }, { agent: { id } } or { id }. Normalise to a list of id strings.
 */
const extractFollowIds = (data) => {
  const raw = Array.isArray(data)
    ? data
    : Array.isArray(data?.follows)
      ? data.follows
      : Array.isArray(data?.following)
        ? data.following
        : Array.isArray(data?.data)
          ? data.data
          : [];

  return raw
    .map((entry) => {
      if (entry === null || entry === undefined) return null;
      if (typeof entry === 'string' || typeof entry === 'number') return String(entry);
      const id =
        entry.agentId ??
        entry.agentLandlordId ??
        entry.followingId ??
        entry.agent?.id ??
        entry.id ??
        entry._id?.$oid ??
        entry._id;
      return id ? String(id) : null;
    })
    .filter(Boolean);
};

/* ---------- Profile display helpers ---------- */

/*
 * Display name for the signed-in user. Tries every common name field and
 * skips any value that looks like an email address, so the email is only a
 * last resort when the account has no name at all.
 */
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
    user?.user_name,
    user?.agentName,
    user?.businessName,
    user?.companyName,
  ];

  for (const value of candidates) {
    const text = safeText(value).trim();
    if (text && !text.includes('@')) return text;
  }

  const email = safeText(user?.email);
  return email ? email.split('@')[0] : 'there';
};

/* Tries every field name a profile photo is commonly saved under. */
const getUserAvatar = (user) => {
  const raw =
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
    null;
  return getImageUrl(raw);
};

const getInitials = (name) => {
  const parts = safeText(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return `${first}${last}`.toUpperCase();
};

const getGreeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

/* ---------- Notification helpers ---------- */

/*
 * Accepts { notifications: [...] }, { data: [...] } or a bare array and returns
 * display-ready items. Chat / message items are dropped: the bell is only for
 * app notifications and app updates.
 */
const normalizeNotifications = (data) => {
  const raw = Array.isArray(data)
    ? data
    : Array.isArray(data?.notifications)
      ? data.notifications
      : Array.isArray(data?.data)
        ? data.data
        : [];

  return raw
    .map((n, i) => {
      const rawType = safeText(n?.type || n?.category).toLowerCase();
      return {
        id: safeText(n?.id ?? n?._id?.$oid ?? n?._id ?? `n-${i}`),
        rawType,
        kind: /update|release|version/.test(rawType) ? 'update' : 'notification',
        title: safeText(n?.title) || 'Notification',
        body: safeText(n?.body ?? n?.message ?? n?.description),
        createdAt: toDate(n?.createdAt ?? n?.date ?? n?.timestamp),
        url: n?.url || n?.link || null,
        serverRead: !!(n?.read || n?.isRead),
      };
    })
    .filter((n) => !/message|chat/.test(n.rawType))
    .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
};

/*
|--------------------------------------------------------------------------
| AUTHENTICATED REQUESTS
|--------------------------------------------------------------------------
|
| The backend identifies the caller from our own access token in
| `Authorization: Bearer <token>` (requireAuth sets req.uid). The token lives in
| SecureStore; services/axiosSetup refreshes it and retries once on a 401.
|
*/

/* Bearer header for the backend. */
const authHeaders = async () => {
  try {
    const token = await tokenStore.getAccess();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch (err) {
    console.warn('authHeaders failed:', err?.message || err);
    return {};
  }
};

/* Authenticated axios call (an expired token is refreshed and retried by axiosSetup). */
const authedRequest = async (config) =>
  axios({
    ...config,
    timeout: 20000,
    headers: { ...(config.headers || {}), ...(await authHeaders()) },
  });

/*
|--------------------------------------------------------------------------
| COVER PHOTO (read-only here; it is changed in Profile)
|--------------------------------------------------------------------------
|
| Uses the device copy saved by Profile.js first, then the hosted URL on the
| user record. Re-reads on focus, so a new cover shows right after returning
| from Profile. If an image fails to load, the next source is tried and the
| greeting falls back to the plain look when none works.
|
*/

function useCoverUri(user) {
  const userId = user?.id ? String(user.id) : null;
  const [localUri, setLocalUri] = useState(null);
  const [failedUri, setFailedUri] = useState(null);

  useFocusEffect(
    useCallback(() => {
      if (!userId) {
        setLocalUri(null);
        return undefined;
      }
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
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

/*
 * Cover photo behind the greeting. A dark scrim keeps the white text readable,
 * the bottom fades into the page background, and a short fade at the top blends
 * the photo into the floating top bar. Built from stacked strips, so no
 * gradient package is needed.
 */
const GreetingCover = ({ uri, onError }) => (
  <View style={styles.greetCover} pointerEvents="none">
    <Image
      source={{ uri }}
      style={StyleSheet.absoluteFill}
      resizeMode="cover"
      onError={onError}
      accessibilityIgnoresInvertColors
    />
    <View style={styles.greetScrim} />

    <View style={styles.greetTopFade}>
      {Array.from({ length: GREETING_TOP_FADE_STEPS }, (_, i) => (
        <View
          key={`t${i}`}
          style={[
            styles.greetFadeStrip,
            { opacity: 1 - i / GREETING_TOP_FADE_STEPS },
          ]}
        />
      ))}
    </View>

    <View style={styles.greetBottomFade}>
      {Array.from({ length: GREETING_FADE_STEPS }, (_, i) => (
        <View
          key={`b${i}`}
          style={[
            styles.greetFadeStrip,
            { opacity: Math.pow((i + 1) / GREETING_FADE_STEPS, 1.35) },
          ]}
        />
      ))}
    </View>
  </View>
);

/* Status pill on photos. tone: light | dark (sale) | success (rent) | gold (featured) */
const PILL_TONE_STYLE = {
  light: null,
  dark: 'pillDark',
  success: 'pillSuccess',
  gold: 'pillGold',
};

const Pill = ({ icon, label, tone = 'light' }) => (
  <View style={[styles.pill, PILL_TONE_STYLE[tone] && styles[PILL_TONE_STYLE[tone]]]}>
    {icon ? <Ionicons name={icon} size={10} color={tone === 'light' ? C.goldDark : '#fff'} /> : null}
    <Text style={[styles.pillText, tone !== 'light' && styles.pillTextOnColor]}>{label}</Text>
  </View>
);

const SectionLabel = ({ children }) => <Text style={styles.sectionLabel}>{children}</Text>;

/* Small count badge (unread). Renders nothing for 0. */
const CountBadge = ({ count, style }) =>
  count > 0 ? (
    <View style={[styles.countBadge, style]} pointerEvents="none">
      <Text style={styles.countBadgeText}>{count > 99 ? '99+' : count}</Text>
    </View>
  ) : null;

/*
 * Interpark wordmark: bold black "INTER" next to "PARK" in a blue frame
 * (matches the brand logo). Built from text and borders, so it needs no image
 * file and stays sharp.
 */
const InterparkLogo = () => (
  <View
    style={styles.logo}
    accessible
    accessibilityRole="image"
    accessibilityLabel="Interpark Enterprises Limited"
  >
    <View style={styles.logoRow}>
      <Text style={styles.logoInter}>INTER</Text>
      <View style={styles.logoBox}>
        <Text style={styles.logoPark}>PARK</Text>
      </View>
    </View>
  </View>
);

/* Hamburger button (three bars) that opens the navigation panel. */
const MenuButton = ({ onPress }) => (
  <TouchableOpacity
    style={styles.menuBtn}
    onPress={onPress}
    activeOpacity={0.6}
    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    accessibilityRole="button"
    accessibilityLabel="Open menu"
  >
    <View style={styles.menuBar} />
    <View style={styles.menuBar} />
    <View style={styles.menuBar} />
  </TouchableOpacity>
);

/* Round profile photo, falling back to the user's initials. */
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

const ChipRow = ({ options, selected, onSelect }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
    {options.map((opt) => {
      const label = typeof opt === 'string' ? opt : opt.label;
      const value = typeof opt === 'string' ? opt : opt.value;
      const active = selected === value;
      return (
        <TouchableOpacity
          key={String(value)}
          style={[styles.chip, active && styles.chipActive]}
          onPress={() => onSelect(value)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          accessibilityLabel={label}
        >
          <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

/* Text-only category chips. Tapping the active chip clears it, since the
   "All" chip is hidden. */
const CategoryRow = ({ options, selected, onSelect }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.categoryRow}
    style={styles.categoryScroll}
  >
    {options.map((opt) => {
      const active = selected === opt;
      return (
        <TouchableOpacity
          key={opt}
          style={[styles.categoryChip, active && styles.categoryChipActive]}
          onPress={() => onSelect(active ? 'All' : opt)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          accessibilityLabel={`${opt} category`}
        >
          <Text style={[styles.categoryText, active && styles.categoryTextActive]} numberOfLines={1}>
            {opt}
          </Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

/* Square quick-filter tile (Rent / Buy / Land / Commercial). */
const CategoryTile = ({ icon, label, active, onPress }) => (
  <TouchableOpacity
    style={[styles.tile, active ? styles.tileActive : SHADOW_SOFT]}
    onPress={onPress}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
    accessibilityLabel={`${label} listings`}
  >
    <Ionicons name={icon} size={24} color={active ? C.primary : C.ink} />
    <Text style={[styles.tileText, active && styles.tileTextActive]} numberOfLines={1} adjustsFontSizeToFit>
      {label}
    </Text>
  </TouchableOpacity>
);

/*
 * Photo banner under the tiles. The background auto-cycles through property
 * photos with a smooth crossfade and a slow zoom. A dark brand panel on the
 * left keeps the white text readable over any photo.
 *
 *  - Runs on the native driver (opacity + scale only), so it stays smooth
 *    while the list scrolls.
 *  - Pauses when the screen loses focus or the app goes to the background.
 *  - Prefetches every photo so a slide never pops in half-loaded.
 *  - With a single photo it shows a static image; with none, the brand panel.
 */
const HeroBanner = ({ images, onPress }) => {
  const slides = useMemo(() => (images || []).slice(0, BANNER_MAX_SLIDES), [images]);
  const slidesKey = slides.join('|');
  const count = slides.length;

  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const running = isFocused && appActive;

  const [index, setIndex] = useState(0);
  const prevRef = useRef(0);

  // One opacity + one zoom value per slide; rebuilt only when the photo set changes.
  const { fades, scales } = useMemo(
    () => ({
      fades: slides.map((_, i) => new Animated.Value(i === 0 ? 1 : 0)),
      scales: slides.map(() => new Animated.Value(1)),
    }),
    [slidesKey] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Pause while the app is in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  // Warm the image cache so each crossfade is seamless.
  useEffect(() => {
    slides.forEach((uri) => {
      Image.prefetch(uri).catch(() => {});
    });
  }, [slidesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // New photo set (first load / refresh): restart from the first slide.
  useEffect(() => {
    setIndex(0);
    prevRef.current = 0;
    if (scales[0]) {
      Animated.timing(scales[0], {
        toValue: BANNER_ZOOM,
        duration: BANNER_SLIDE_MS + BANNER_FADE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start();
    }
  }, [scales]);

  // Advance to the next slide on a timer, only while visible.
  useEffect(() => {
    if (count < 2 || !running) return undefined;
    const t = setTimeout(() => setIndex((i) => (i + 1) % count), BANNER_SLIDE_MS);
    return () => clearTimeout(t);
  }, [index, count, running]);

  // Crossfade from the previous slide to the current one.
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = index;
    if (prev === index || !fades[index] || !fades[prev]) return;

    scales[index].setValue(1);

    Animated.parallel([
      Animated.timing(fades[index], {
        toValue: 1,
        duration: BANNER_FADE_MS,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(fades[prev], {
        toValue: 0,
        duration: BANNER_FADE_MS,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(scales[index], {
        toValue: BANNER_ZOOM,
        duration: BANNER_SLIDE_MS + BANNER_FADE_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      // Reset the outgoing photo's zoom once it is fully hidden.
      if (finished && scales[prev]) scales[prev].setValue(1);
    });
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <TouchableOpacity
      style={[styles.banner, SHADOW_SOFT]}
      onPress={onPress}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel="Homes across Nairobi. View all listings"
    >
      <View style={styles.bannerClip}>
        {slides.map((uri, i) => (
          <Animated.Image
            key={uri}
            source={{ uri }}
            resizeMode="cover"
            style={[StyleSheet.absoluteFill, { opacity: fades[i], transform: [{ scale: scales[i] }] }]}
          />
        ))}

        <View style={styles.bannerShade} />
        <View style={styles.bannerShadeSoft} />

        <View style={styles.bannerText}>
          <Text style={styles.bannerTitle}>Homes across Nairobi</Text>
          <Text style={styles.bannerSub}>Apartments, houses and more for rent or sale</Text>
        </View>

        {count > 1 ? (
          <View style={styles.bannerDots} pointerEvents="none">
            {slides.map((uri, i) => (
              <View key={uri} style={[styles.bannerDot, i === index && styles.bannerDotActive]} />
            ))}
          </View>
        ) : null}

        <View style={styles.bannerArrow}>
          <Ionicons name="arrow-forward" size={18} color={C.primary} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

/* Header for the Favorites / About / ERP tabs. */
const SubHeader = ({ title, topInset, onBack, onMenu }) => (
  <View style={[styles.subHeader, { paddingTop: topInset + SPACE.md }]}>
    <TouchableOpacity
      style={[styles.roundBtn, SHADOW_SOFT]}
      onPress={onBack}
      activeOpacity={0.8}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Back to home"
    >
      <Ionicons name="arrow-back" size={20} color={C.ink} />
    </TouchableOpacity>
    <Text style={styles.subHeaderTitle} numberOfLines={1}>
      {title}
    </Text>
    <MenuButton onPress={onMenu} />
  </View>
);

/*
 * Compact follow toggle for the agent row on each property card.
 *   not following -> solid brand pill with "+ Follow"
 *   following     -> soft pill with a check and "Following"
 */
const FollowButton = ({ following, onPress, name }) => (
  <TouchableOpacity
    style={[styles.followBtn, following && styles.followBtnActive]}
    onPress={onPress}
    activeOpacity={0.75}
    hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
    accessibilityRole="button"
    accessibilityState={{ selected: following }}
    accessibilityLabel={following ? `Unfollow ${name}` : `Follow ${name}`}
  >
    <Ionicons name={following ? 'checkmark' : 'add'} size={13} color={following ? C.primary : '#fff'} />
    <Text style={[styles.followBtnText, following && styles.followBtnTextActive]}>
      {following ? 'Following' : 'Follow'}
    </Text>
  </TouchableOpacity>
);

/*
|--------------------------------------------------------------------------
| SKELETON LOADER
|--------------------------------------------------------------------------
*/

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

/* Mirrors the grid property card. `width` is the card width in the 2-column grid. */
const SkeletonCard = ({ width }) => (
  <View style={[cs.shadow, { width }, SHADOW_SOFT]}>
    <View style={cs.card}>
      <Shimmer style={cs.skelPhoto} />
      <View style={cs.body}>
        <Shimmer style={cs.skelPrice} />
        <Shimmer style={cs.skelTitle} />
        <Shimmer style={cs.skelLine} />
      </View>
      <View style={cs.actions}>
        <Shimmer style={cs.skelAction} />
        <Shimmer style={cs.skelAction} />
      </View>
    </View>
  </View>
);

/*
|--------------------------------------------------------------------------
| FEATURED CAROUSEL CARD
|--------------------------------------------------------------------------
*/

const FeaturedCard = ({ item, onPress }) => {
  const image = getImageUrls(item)[0];
  const rent = isRent(item) && hasPrice(item);
  const likes = getLikesCount(item);

  return (
    <TouchableOpacity
      style={[styles.featuredShadow, SHADOW_SOFT]}
      activeOpacity={0.9}
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`${safeText(item?.title) || 'Featured property'}, ${getPriceLabel(item)}, ${likes} ${likes === 1 ? 'like' : 'likes'}`}
    >
      <View style={styles.featuredCard}>
        <View style={styles.featuredMedia}>
          {image ? (
            <Image source={{ uri: image }} style={styles.featuredImage} resizeMode="cover" />
          ) : (
            <View style={[styles.featuredImage, styles.featuredImageEmpty]}>
              <Ionicons name="home-outline" size={26} color={C.muted} />
            </View>
          )}
          <View style={styles.featuredBadge}>
            <Ionicons name="star" size={10} color="#fff" />
            <Text style={styles.featuredBadgeText}>Featured</Text>
          </View>
          <View style={styles.featuredLikes} pointerEvents="none">
            <Ionicons name="heart" size={11} color={C.danger} />
            <Text style={styles.featuredLikesText}>{likes}</Text>
          </View>
        </View>
        <View style={styles.featuredBody}>
          <Text style={styles.featuredPrice} numberOfLines={1}>
            {getPriceLabel(item)}
            {rent ? <Text style={styles.featuredPriceUnit}> /mo</Text> : null}
          </Text>
          <Text style={styles.featuredTitle} numberOfLines={1}>
            {safeText(item?.title) || 'Untitled property'}
          </Text>
          <View style={styles.featuredLocationRow}>
            <Ionicons name="location" size={12} color={C.primary} />
            <Text style={styles.featuredLocation} numberOfLines={1}>
              {getLocationLabel(item) || 'Location unavailable'}
            </Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
};

/*
|--------------------------------------------------------------------------
| PROPERTY CARD (compact grid card, two per row)
|--------------------------------------------------------------------------
|
| Tapping the card opens the property details. The heart on the photo likes
| a listing. Under the details sits the agent row: the agent's name and a
| Follow button. The owner of a listing sees a read-only like count instead
| of the heart, no Follow button and no Chat / Call. The outer view carries
| the shadow; the inner view clips the photo.
|
*/

const GridSpec = ({ icon, label }) => (
  <View style={cs.spec}>
    <Ionicons name={icon} size={13} color={C.primary} />
    <Text style={cs.specText} numberOfLines={1}>
      {label}
    </Text>
  </View>
);

/* Small rounded action button under the card. */
const ActionPill = ({ icon, label, onPress, color, bg, busy = false, disabled = false, a11y, a11yState }) => (
  <TouchableOpacity
    style={[cs.pill, { backgroundColor: bg }]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={a11y || label}
    accessibilityState={a11yState}
  >
    {busy ? (
      <ActivityIndicator size="small" color={color} />
    ) : (
      <Ionicons name={icon} size={15} color={color} />
    )}
    <Text style={[cs.pillText, { color }]} numberOfLines={1}>
      {label}
    </Text>
  </TouchableOpacity>
);

const PropertyCard = memo(function PropertyCard({
  item,
  width,
  isFavorite,
  isFollowing,
  showFavorite,
  currentUserId,
  chatBusy,
  onOpenDetails,
  onToggleFavorite,
  onToggleFollow,
  onContact,
  onChat,
}) {
  const images = useMemo(() => getImageUrls(item), [item]);
  const facts = getFacts(item);
  const created = toDate(item?.createdAt);
  const rent = isRent(item);
  const verified = isVerifiedListing(item);
  const title = safeText(item?.title) || 'Untitled property';
  const priced = hasPrice(item);
  const location = getLocationLabel(item);

  // Everyone can like a listing, follow its agent and start a chat except the listing's owner.
  const agentId = getAgentId(item);
  const isOwner = !!currentUserId && agentId === currentUserId;
  const canLike = showFavorite && !isOwner;
  const agentName = getAgentName(item) || 'Agent';
  const canFollow = !!agentId && !isOwner;

  const likes = getLikesCount(item);
  const likesLabel = `${likes} ${likes === 1 ? 'like' : 'likes'}`;

  // At most three short facts: icon + number (area keeps its unit).
  const specs = [
    facts.beds && { icon: 'bed-outline', label: String(facts.beds) },
    facts.baths && { icon: 'water-outline', label: String(facts.baths) },
    facts.area && { icon: 'resize-outline', label: `${formatAmount(facts.area)} ${facts.areaUnit}` },
  ]
    .filter(Boolean)
    .slice(0, 3);

  return (
    <View style={[cs.shadow, { width }, SHADOW_SOFT]}>
      <View style={cs.card}>
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => onOpenDetails(item)}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${getPriceLabel(item)}. View details`}
        >
          {/* Photo */}
          <View style={cs.photo}>
            {images.length > 0 ? (
              <Image source={{ uri: images[0] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
              <Ionicons name="image-outline" size={28} color={C.muted} />
            )}

            {/* Top-left tag */}
            <View style={cs.photoTag} pointerEvents="none">
              {item?.featured ? (
                <Pill icon="flame" label="Hot deal" tone="gold" />
              ) : isNewListing(created) ? (
                <Pill icon="sparkles" label="New" />
              ) : null}
            </View>

            {/* Bottom-left: for rent / for sale */}
            {item?.purpose ? (
              <View style={[cs.purposeTag, rent ? cs.purposeRent : cs.purposeSale]} pointerEvents="none">
                <Text style={cs.purposeText}>{rent ? 'For rent' : 'For sale'}</Text>
              </View>
            ) : null}
          </View>

          {/* Details */}
          <View style={cs.body}>
            <Text style={[cs.price, !priced && cs.priceOnRequest]} numberOfLines={1}>
              {getPriceLabel(item)}
              {rent && priced ? <Text style={cs.priceUnit}> /mo</Text> : null}
            </Text>

            <View style={cs.titleRow}>
              <Text style={cs.title} numberOfLines={1}>
                {title}
              </Text>
              {verified ? (
                <Ionicons
                  name="checkmark-circle"
                  size={14}
                  color={C.info}
                  style={cs.verified}
                  accessibilityLabel="Verified listing"
                />
              ) : null}
            </View>

            {location ? (
              <View style={cs.locationRow}>
                <Ionicons name="location" size={12} color={C.muted} />
                <Text style={cs.location} numberOfLines={1}>
                  {location}
                </Text>
              </View>
            ) : null}

            {specs.length > 0 ? (
              <View style={cs.specRow}>
                {specs.map((s) => (
                  <GridSpec key={s.icon} icon={s.icon} label={s.label} />
                ))}
              </View>
            ) : null}
          </View>
        </TouchableOpacity>

        {/* Heart on the photo: toggle for others, read-only count for the owner */}
        {canLike ? (
          <TouchableOpacity
            style={[cs.heartBtn, SHADOW_SOFT]}
            onPress={() => onToggleFavorite(item)}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={isFavorite ? `Remove ${title} from favorites` : `Add ${title} to favorites`}
          >
            <Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={17} color={C.danger} />
          </TouchableOpacity>
        ) : null}

        {/* Agent + follow */}
        {canFollow ? (
          <View style={cs.agentRow}>
            <Text style={cs.agentName} numberOfLines={1}>
              {agentName}
            </Text>
            <FollowButton
              following={!!isFollowing}
              name={agentName}
              onPress={() => onToggleFollow(item)}
            />
          </View>
        ) : null}

        {/* Actions */}
        <View style={cs.actions}>
          {isOwner ? (
            <View style={[cs.pill, { backgroundColor: C.bg }]} accessible accessibilityLabel={likesLabel}>
              <Ionicons name="heart" size={14} color={C.danger} />
              <Text style={[cs.pillText, { color: C.body }]}>{likesLabel}</Text>
            </View>
          ) : (
            <>
              <ActionPill
                icon="chatbubble-outline"
                label="Chat"
                a11y="Chat with agent"
                onPress={() => onChat(item)}
                busy={!!chatBusy}
                disabled={!!chatBusy}
                color={C.primary}
                bg={C.primarySoft}
                a11yState={{ busy: !!chatBusy, disabled: !!chatBusy }}
              />
              <ActionPill
                icon="call-outline"
                label="Call"
                a11y="Call agent"
                onPress={() => onContact(item, 'call')}
                color={C.success}
                bg={C.successSoft}
              />
            </>
          )}
        </View>
      </View>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| NOTIFICATIONS SHEET (the bell)
|--------------------------------------------------------------------------
|
| Two tabs: "Notifications" (app notifications) and "App updates". Messages
| are intentionally not shown here. Tapping an item marks it read and, if the
| item carries a link (for example the store page for an update), opens it.
|
*/

const NotificationsSheet = ({
  visible,
  onClose,
  items,
  loading,
  error,
  readIds,
  onRefresh,
  onMarkRead,
  onMarkAllRead,
  onOpenItem,
}) => {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState('notification');

  const isUnread = useCallback((n) => !n.serverRead && !readIds.has(n.id), [readIds]);

  const notifications = useMemo(() => items.filter((n) => n.kind === 'notification'), [items]);
  const updates = useMemo(() => items.filter((n) => n.kind === 'update'), [items]);
  const list = tab === 'update' ? updates : notifications;

  const unreadNotifications = notifications.filter(isUnread).length;
  const unreadUpdates = updates.filter(isUnread).length;
  const anyUnread = unreadNotifications + unreadUpdates > 0;

  const tabs = [
    { key: 'notification', label: 'Notifications', unread: unreadNotifications },
    { key: 'update', label: 'App updates', unread: unreadUpdates },
  ];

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
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close notifications"
        />

        <View
          style={[
            styles.sheet,
            styles.notifSheet,
            SHADOW,
            { paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.sm },
          ]}
        >
          <View style={styles.sheetGrabber} />

          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Notifications</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              style={styles.sheetCloseButton}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={20} color={C.ink} />
            </TouchableOpacity>
          </View>

          {/* Segmented tabs */}
          <View style={styles.notifTabs}>
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[styles.notifTab, active && styles.notifTabActive]}
                  onPress={() => setTab(t.key)}
                  activeOpacity={0.85}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t.unread > 0 ? `${t.label}, ${t.unread} unread` : t.label}
                >
                  <Text style={[styles.notifTabText, active && styles.notifTabTextActive]}>{t.label}</Text>
                  {t.unread > 0 ? (
                    <View style={styles.notifTabBadge}>
                      <Text style={styles.countBadgeText}>{t.unread > 99 ? '99+' : t.unread}</Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          {anyUnread ? (
            <TouchableOpacity
              style={styles.notifMarkAll}
              onPress={onMarkAllRead}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Mark all as read"
            >
              <Ionicons name="checkmark-done-outline" size={16} color={C.primary} />
              <Text style={styles.notifMarkAllText}>Mark all as read</Text>
            </TouchableOpacity>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: SPACE.md, flexGrow: 1 }}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={C.primary} />}
          >
            {list.length === 0 ? (
              <View style={styles.notifEmpty}>
                <View style={[styles.emptyIcon, error && { backgroundColor: C.dangerSoft }]}>
                  <Ionicons
                    name={
                      error
                        ? 'cloud-offline-outline'
                        : tab === 'update'
                          ? 'sparkles-outline'
                          : 'notifications-off-outline'
                    }
                    size={30}
                    color={error ? C.danger : C.primary}
                  />
                </View>
                <Text style={styles.emptyTitle}>
                  {error ? 'Couldn’t load' : tab === 'update' ? 'You’re up to date' : 'No notifications yet'}
                </Text>
                <Text style={styles.emptyText}>
                  {error
                    ? 'Check your connection and pull down to try again.'
                    : tab === 'update'
                      ? 'New app features and improvements will show up here.'
                      : 'Important updates about your account and listings will show up here.'}
                </Text>
              </View>
            ) : (
              list.map((n, i) => {
                const unread = isUnread(n);
                const isUpdate = n.kind === 'update';
                return (
                  <TouchableOpacity
                    key={n.id}
                    style={[styles.notifItem, i > 0 && styles.notifItemDivider]}
                    activeOpacity={0.75}
                    onPress={() => {
                      onMarkRead(n.id);
                      onOpenItem(n);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${unread ? 'Unread. ' : ''}${n.title}. ${n.body}`}
                  >
                    <View
                      style={[styles.notifIcon, { backgroundColor: isUpdate ? C.successSoft : C.primarySoft }]}
                    >
                      <Ionicons
                        name={isUpdate ? 'arrow-up-circle-outline' : 'notifications-outline'}
                        size={20}
                        color={isUpdate ? C.success : C.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.notifTitleRow}>
                        <Text style={[styles.notifTitle, unread && styles.notifTitleUnread]} numberOfLines={2}>
                          {n.title}
                        </Text>
                        {unread ? <View style={styles.notifDot} /> : null}
                      </View>
                      {n.body ? (
                        <Text style={styles.notifBody} numberOfLines={3}>
                          {n.body}
                        </Text>
                      ) : null}
                      {n.createdAt ? <Text style={styles.notifTime}>{timeAgo(n.createdAt)}</Text> : null}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| FILTER & SORT SHEET
|--------------------------------------------------------------------------
|
| The price slider only works within ONE currency (KES prices and USD prices
| cannot share a scale), so it is shown once a currency is picked.
|
*/

const FilterSheet = ({
  visible,
  onClose,
  onReset,
  propertyTypes,
  purposes,
  selectedType,
  setSelectedType,
  selectedPurpose,
  setSelectedPurpose,
  counties,
  selectedCounty,
  setSelectedCounty,
  selectedCurrency,
  onCurrencyChange,
  minBeds,
  setMinBeds,
  sortBy,
  setSortBy,
  availablePriceRange,
  priceRange,
  onPriceChange,
  resultCount,
}) => {
  const insets = useSafeAreaInsets();
  const step = Math.max(1, Math.round((availablePriceRange.max - availablePriceRange.min) / 200));
  const currencyChosen = selectedCurrency !== 'All';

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
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close filters"
        />

        <View style={[styles.sheet, SHADOW, { paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.sm }]}>
          <View style={styles.sheetGrabber} />

          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Filters & sorting</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              style={styles.sheetCloseButton}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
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
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={opt.label}
                  >
                    <Ionicons name={opt.icon} size={18} color={active ? C.primary : C.muted} />
                    <Text style={[styles.sortText, active && styles.sortTextActive]}>{opt.label}</Text>
                    {active ? <Ionicons name="checkmark" size={18} color={C.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>

            {purposes.length > 2 ? (
              <>
                <SectionLabel>Listing type</SectionLabel>
                <ChipRow options={purposes} selected={selectedPurpose} onSelect={setSelectedPurpose} />
              </>
            ) : null}

            <SectionLabel>Property type</SectionLabel>
            <ChipRow options={propertyTypes} selected={selectedType} onSelect={setSelectedType} />

            {counties.length > 2 ? (
              <>
                <SectionLabel>County</SectionLabel>
                <ChipRow options={counties} selected={selectedCounty} onSelect={setSelectedCounty} />
              </>
            ) : null}

            <SectionLabel>Bedrooms</SectionLabel>
            <ChipRow options={BEDROOM_OPTIONS} selected={minBeds} onSelect={setMinBeds} />

            <SectionLabel>Currency</SectionLabel>
            <ChipRow options={CURRENCIES} selected={selectedCurrency} onSelect={onCurrencyChange} />

            <SectionLabel>Price range</SectionLabel>
            {currencyChosen ? (
              <>
                <View style={styles.priceBox}>
                  <View style={styles.priceBoxCell}>
                    <Text style={styles.priceBoxLabel}>Min</Text>
                    <Text style={styles.priceBoxValue} numberOfLines={1}>
                      {formatMoney(priceRange[0], selectedCurrency)}
                    </Text>
                  </View>
                  <View style={styles.priceBoxDivider} />
                  <View style={styles.priceBoxCell}>
                    <Text style={styles.priceBoxLabel}>Max</Text>
                    <Text style={styles.priceBoxValue} numberOfLines={1}>
                      {formatMoney(priceRange[1], selectedCurrency)}
                    </Text>
                  </View>
                </View>

                <Slider
                  minimumValue={availablePriceRange.min}
                  maximumValue={availablePriceRange.max}
                  value={priceRange[0]}
                  step={step}
                  minimumTrackTintColor={C.primary}
                  maximumTrackTintColor={C.line}
                  thumbTintColor={C.primary}
                  accessibilityLabel="Minimum price"
                  onValueChange={(v) => onPriceChange('min', v)}
                />
                <Slider
                  minimumValue={availablePriceRange.min}
                  maximumValue={availablePriceRange.max}
                  value={priceRange[1]}
                  step={step}
                  minimumTrackTintColor={C.primary}
                  maximumTrackTintColor={C.line}
                  thumbTintColor={C.primary}
                  accessibilityLabel="Maximum price"
                  onValueChange={(v) => onPriceChange('max', v)}
                />
              </>
            ) : (
              <Text style={styles.priceHint}>
                Choose a currency above to filter by price. Prices in different currencies can't share one scale.
              </Text>
            )}
          </ScrollView>

          <View style={styles.sheetFooter}>
            <TouchableOpacity
              style={styles.sheetReset}
              onPress={onReset}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
            >
              <Text style={styles.sheetResetText}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sheetApply}
              onPress={onClose}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Show ${resultCount} ${resultCount === 1 ? 'property' : 'properties'}`}
            >
              <Text style={styles.sheetApplyText}>
                Show {resultCount} {resultCount === 1 ? 'property' : 'properties'}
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
| FULLSCREEN GALLERY
|--------------------------------------------------------------------------
*/

const GalleryModal = ({ visible, property, startIndex, onClose }) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(startIndex);
  const images = useMemo(() => getImageUrls(property), [property]);

  useEffect(() => {
    if (visible) setIndex(startIndex);
  }, [visible, startIndex]);

  if (!property) return null;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={[styles.gallery, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.galleryHeader}>
          <TouchableOpacity
            style={styles.galleryClose}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close gallery"
            hitSlop={8}
          >
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: SPACE.md }}>
            <Text style={styles.galleryTitle} numberOfLines={1}>
              {safeText(property?.title) || 'Property photos'}
            </Text>
            <Text style={styles.gallerySub} numberOfLines={1}>
              {getLocationLabel(property)}
            </Text>
          </View>
          <Text style={styles.galleryCounter}>
            {index + 1}/{images.length}
          </Text>
        </View>

        <FlatList
          data={images}
          keyExtractor={(uri, i) => `${uri}-${i}`}
          horizontal
          pagingEnabled
          initialScrollIndex={Math.min(startIndex, Math.max(images.length - 1, 0))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item: uri }) => (
            <View style={{ width, flex: 1, justifyContent: 'center' }}>
              <Image source={{ uri }} style={{ width, height: '80%' }} resizeMode="contain" />
            </View>
          )}
        />
      </View>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| COMING SOON POPUP (used by the ERP tab)
|--------------------------------------------------------------------------
*/

const ComingSoonModal = ({ visible, onClose, title, message }) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onClose}
    statusBarTranslucent
    navigationBarTranslucent
  >
    <View style={styles.popupOverlay}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close popup"
      />
      <View style={[styles.popupCard, SHADOW]}>
        <View style={styles.popupIcon}>
          <Ionicons name="time-outline" size={32} color={C.primary} />
        </View>
        <Text style={styles.popupTitle}>{title}</Text>
        <Text style={styles.popupText}>{message}</Text>
        <TouchableOpacity
          style={styles.popupButton}
          onPress={onClose}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Got it"
        >
          <Text style={styles.popupButtonText}>Got it</Text>
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
);

/*
|--------------------------------------------------------------------------
| NAVIGATION MENU (side drawer)
|--------------------------------------------------------------------------
|
| Slides in from the left when the hamburger button is tapped. Top: the
| signed-in user (tap to open the profile). Below: grouped links. Each row
| has a tinted icon tile whose colour matches its purpose.
|
*/

const DrawerItem = ({ icon, label, a11y, color, soft, onPress, badge, disabled }) => (
  <TouchableOpacity
    style={[styles.drawerItem, disabled && styles.drawerItemDisabled]}
    onPress={onPress}
    activeOpacity={0.7}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityState={{ disabled: !!disabled }}
    accessibilityLabel={a11y || label}
  >
    <View style={[styles.drawerIcon, { backgroundColor: disabled ? C.bg : soft }]}>
      <Ionicons name={icon} size={16} color={disabled ? C.muted : color} />
    </View>
    <Text style={[styles.drawerItemText, disabled && styles.drawerItemTextDisabled]} numberOfLines={1}>
      {label}
    </Text>
    {badge > 0 ? (
      <View style={styles.countBadgeInline}>
        <Text style={styles.countBadgeText}>{badge > 99 ? '99+' : badge}</Text>
      </View>
    ) : (
      <Ionicons name="chevron-forward" size={14} color={C.muted} />
    )}
  </TouchableOpacity>
);

const MenuDrawer = ({
  visible,
  onClose,
  displayName,
  roleLabel,
  avatarUri,
  onGoProfile,
  onRefresh,
  onClearFilters,
  onGoMessages,
  onGoAbout,
  onGoUpdates,
  onGoMyListings,
  onSupport,
  hasAnyFilter,
  unreadCount,
  footerLabel,
  canUpload,
}) => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.round(width * 0.68), 276);

  // Keep the Modal mounted while the closing animation plays.
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: 250,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(progress, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, progress]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-drawerWidth, 0],
  });

  const sections = [
    {
      title: 'Account',
      items: [
        {
          key: 'profile',
          icon: 'person-outline',
          label: 'My profile',
          color: C.success,
          soft: C.successSoft,
          onPress: onGoProfile,
        },
        {
          key: 'messages',
          icon: 'chatbubbles-outline',
          label: 'Messages',
          a11y: unreadCount > 0 ? `Messages, ${unreadCount} unread` : 'Messages',
          color: C.info,
          soft: C.infoSoft,
          onPress: onGoMessages,
          badge: unreadCount,
        },
        canUpload
          ? {
              key: 'listings',
              icon: 'list-outline',
              label: 'My listings',
              color: C.goldDark,
              soft: C.goldSoft,
              onPress: onGoMyListings,
            }
          : null,
      ].filter(Boolean),
    },
    {
      title: 'Browse',
      items: [
        {
          key: 'updates',
          icon: 'newspaper-outline',
          label: 'Updates',
          a11y: 'Updates, property and market news',
          color: C.primary,
          soft: C.primarySoft,
          onPress: onGoUpdates,
        },
        {
          key: 'refresh',
          icon: 'refresh-outline',
          label: 'Refresh listings',
          color: C.primary,
          soft: C.primarySoft,
          onPress: onRefresh,
        },
        {
          key: 'clear',
          icon: 'close-circle-outline',
          label: 'Clear search & filters',
          a11y: 'Clear search and filters',
          color: C.danger,
          soft: C.dangerSoft,
          onPress: onClearFilters,
          disabled: !hasAnyFilter,
        },
      ],
    },
    {
      title: 'More',
      items: [
        {
          key: 'about',
          icon: 'information-circle-outline',
          label: 'About Interpark',
          color: C.info,
          soft: C.infoSoft,
          onPress: onGoAbout,
        },
        {
          key: 'support',
          icon: 'help-circle-outline',
          label: 'Help & support',
          a11y: 'Help and support',
          color: C.whatsapp,
          soft: C.whatsappSoft,
          onPress: onSupport,
        },
      ],
    },
  ];

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.drawerRoot}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.drawerBackdrop, { opacity: progress }]}>
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.drawer,
            SHADOW,
            {
              width: drawerWidth,
              paddingTop: insets.top + SPACE.md,
              paddingBottom: Math.max(insets.bottom, SPACE.md),
              transform: [{ translateX }],
            },
          ]}
        >
          {/* User header */}
          <View style={styles.drawerHeader}>
            <View
              style={styles.drawerUser}
              accessible
              accessibilityLabel={`${displayName}${roleLabel ? `, ${roleLabel}` : ''}`}
            >
              <Avatar uri={avatarUri} name={displayName} size={42} />
              <View style={styles.drawerUserText}>
                <Text style={styles.drawerName} numberOfLines={1}>
                  {displayName}
                </Text>
                {roleLabel ? (
                  <Text style={styles.drawerRole} numberOfLines={1}>
                    {roleLabel}
                  </Text>
                ) : null}
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={10}
              style={styles.sheetCloseButton}
              accessibilityRole="button"
              accessibilityLabel="Close menu"
            >
              <Ionicons name="close" size={20} color={C.ink} />
            </TouchableOpacity>
          </View>

          {/* Grouped links */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.drawerScroll}
            showsVerticalScrollIndicator={false}
          >
            {sections.map((section) => (
              <View key={section.title}>
                <Text style={styles.drawerSectionLabel}>{section.title.toUpperCase()}</Text>
                {section.items.map(({ key, ...itemProps }) => (
                  <DrawerItem key={key} {...itemProps} />
                ))}
              </View>
            ))}
          </ScrollView>

          {/* Footer */}
          <View style={styles.drawerFooter}>
            <Text style={styles.drawerFooterText}>{footerLabel}</Text>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function PropertiesList() {
  const navigation = useNavigation();
  const route = useRoute();
  const { propertyId: routePropertyId, refresh: routeRefresh } = route.params || {};

  // Space taken by the status bar (top) and gesture / navigation bar (bottom).
  const insets = useSafeAreaInsets();

  // Two property cards per row.
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.floor((screenWidth - LIST_PADDING * 2 - GRID_GAP) / 2);

  /*
   * The tab bar floats over the bottom of the screen (position: absolute) so
   * it can slide away without leaving an empty gap. Content therefore reserves
   * the bar's height at the bottom.
   */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  // Extra room so the last card is never hidden behind the bar.
  const listBottomPad = 32 + tabBarHeight;
  const tabBottomPad = SPACE.xxxl + tabBarHeight;

  /*
   * The top bar (menu, logo, bell, profile photo) floats over the top of the
   * home screen and slides up out of view with the same animation as the
   * bottom tab bar. The list reserves its height as top padding.
   */
  const topBarHeight = insets.top + SPACE.md + TOP_ROW_HEIGHT + SPACE.sm;

  const { user, isLoading: authLoading, unreadCounts } = useAuth();
  const { ensureAccess } = useSubscription();

  const role = safeText(user?.role).toUpperCase();
  const isClient = role === 'CLIENT';
  // Only agents and landlords may upload properties.
  const canUpload = UPLOAD_ROLES.includes(role);
  // The server compares this id with the user id inside our access token.
  const currentUserId = user?.id ? String(user.id) : null;
  const userRole = role.toLowerCase().replace(/_/g, ' ');
  // Clients search from a dedicated bottom-bar tab instead of the home search field.
  const useSearchTab = isClient;

  // Profile display at the top of the home screen.
  const displayName = getUserName(user);
  const firstName = displayName.split(' ')[0];
  const avatarUri = getUserAvatar(user);
  const roleLabel = canUpload ? 'Landlord / Agent' : isClient ? 'House hunter' : '';

  // Cover photo behind the greeting (chosen in Profile).
  const cover = useCoverUri(user);
  const hasCover = !!cover.coverUri;

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  const listRef = useRef(null);
  const searchInputRef = useRef(null);

  // Property ids with a favorite request in flight (prevents double taps).
  const favBusy = useRef(new Set());

  // Agent ids with a follow request in flight (prevents double taps).
  const followBusy = useRef(new Set());

  /*
   * Remove the navigator's own bottom tab bar while this screen is focused;
   * all navigation lives in this screen's tab bar instead. The bars are
   * restored on blur / unmount so the rest of the app is unaffected.
   */
  useLayoutEffect(() => {
    const targets = [navigation];
    let current = navigation.getParent();
    while (current) {
      targets.push(current);
      current = current.getParent();
    }

    const hideBars = () =>
      targets.forEach((nav) => nav.setOptions({ tabBarStyle: { display: 'none' }, tabBarVisible: false }));
    const showBars = () =>
      targets.forEach((nav) => nav.setOptions({ tabBarStyle: undefined, tabBarVisible: undefined }));

    hideBars();
    const unsubFocus = navigation.addListener('focus', hideBars);
    const unsubBlur = navigation.addListener('blur', showBars);

    return () => {
      unsubFocus();
      unsubBlur();
      showBars();
    };
  }, [navigation]);

  /*
   * Other screens (e.g. News) can jump back here with
   *   { initialTab: 'favorites', navKey: <timestamp> }
   * `initialTab: 'account'` is special: it opens the real Profile screen.
   */
  const requestedTab = route.params?.initialTab;
  const [activeTab, setActiveTab] = useState(
    CONTENT_TAB_KEYS.includes(requestedTab) ? requestedTab : 'properties'
  );

  const [properties, setProperties] = useState([]);
  const [favorites, setFavorites] = useState([]);
  // Ids of the agents / landlords the signed-in user follows.
  const [followingIds, setFollowingIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [favRefreshing, setFavRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [chatBusyId, setChatBusyId] = useState(null);

  // Paging
  const lastDocRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const hasLoadedRef = useRef(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [quickCategory, setQuickCategory] = useState(null);
  const [selectedType, setSelectedType] = useState('All');
  const [selectedPurpose, setSelectedPurpose] = useState('All');
  const [selectedCounty, setSelectedCounty] = useState('All');
  const [selectedCurrency, setSelectedCurrency] = useState('All');
  const [minBeds, setMinBeds] = useState(0);
  const [sortBy, setSortBy] = useState('newest');

  /*
   * The user's price selection. `null` means "not filtering by price", so the
   * slider simply follows the full range of whatever is loaded and listings
   * without a price are never hidden.
   */
  const [priceOverride, setPriceOverride] = useState(null);

  const [isFilterVisible, setIsFilterVisible] = useState(false);

  const [galleryProperty, setGalleryProperty] = useState(null);
  const [galleryIndex, setGalleryIndex] = useState(0);

  const [menuOpen, setMenuOpen] = useState(false);

  // ERP "Coming soon" popup (opened by the Link ERP button).
  const [erpPopupOpen, setErpPopupOpen] = useState(false);

  /* ---------- Notifications + app updates (the bell) ---------- */

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifItems, setNotifItems] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState(false);
  const [readNotifIds, setReadNotifIds] = useState([]);
  const readLoadedRef = useRef(false);

  const readNotifSet = useMemo(() => new Set(readNotifIds), [readNotifIds]);

  const notifUnread = useMemo(
    () => notifItems.filter((n) => !n.serverRead && !readNotifSet.has(n.id)).length,
    [notifItems, readNotifSet]
  );

  // Load which notifications this user has already read.
  useEffect(() => {
    readLoadedRef.current = false;
    if (!currentUserId) {
      setReadNotifIds([]);
      return;
    }
    AsyncStorage.getItem(`${NOTIF_READ_KEY}:${currentUserId}`)
      .then((raw) => {
        const parsed = raw ? JSON.parse(raw) : [];
        setReadNotifIds(Array.isArray(parsed) ? parsed.map(String) : []);
      })
      .catch(() => setReadNotifIds([]))
      .finally(() => {
        readLoadedRef.current = true;
      });
  }, [currentUserId]);

  // Persist read state (capped so it can never grow forever).
  useEffect(() => {
    if (!currentUserId || !readLoadedRef.current) return;
    AsyncStorage.setItem(
      `${NOTIF_READ_KEY}:${currentUserId}`,
      JSON.stringify(readNotifIds.slice(-300))
    ).catch(() => {});
  }, [readNotifIds, currentUserId]);

  const fetchNotifications = useCallback(
    async (silent = false) => {
      if (!currentUserId) return;
      if (!silent) setNotifLoading(true);
      try {
        const response = await authedRequest({
          method: 'get',
          url: `${API_BASE_URL}${NOTIFICATION_API.list}`,
        });
        setNotifItems(normalizeNotifications(response.data));
        setNotifError(false);
      } catch (err) {
        // A notifications failure must never affect the rest of the screen.
        if (err?.response?.status === 404) {
          // The backend has no notifications route yet: show an empty list, not an error.
          setNotifItems([]);
          setNotifError(false);
        } else {
          console.warn('Error fetching notifications:', err?.response?.status || err?.message || err);
          setNotifError(true);
        }
      } finally {
        setNotifLoading(false);
      }
    },
    [currentUserId]
  );

  // Keep the bell badge fresh whenever the screen comes into focus.
  useFocusEffect(
    useCallback(() => {
      if (!authLoading) fetchNotifications(true);
    }, [authLoading, fetchNotifications])
  );

  const markNotifRead = useCallback((id) => {
    setReadNotifIds((cur) => (cur.includes(id) ? cur : [...cur, id]));
  }, []);

  const markAllNotifsRead = useCallback(() => {
    setReadNotifIds((cur) => Array.from(new Set([...cur, ...notifItems.map((n) => n.id)])));
  }, [notifItems]);

  const openNotificationItem = useCallback(async (n) => {
    if (!n?.url) return;
    try {
      await Linking.openURL(n.url);
    } catch {
      Alert.alert('Unable to open', 'Could not open this link on your device.');
    }
  }, []);

  const openNotifications = useCallback(() => {
    setNotifOpen(true);
    fetchNotifications(false);
  }, [fetchNotifications]);

  /*
   * On Android the keyboard can push a bottom bar up above it while the user
   * types in the search field. Hide the tab bar while the keyboard is open.
   */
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

  /* ---------- Auto-hide top bar + tab bar on scroll ---------- */
  /*
   * 0 = bars visible, 1 = bars hidden. Driven on the native thread, so the
   * slide stays smooth even while the list is busy. One value drives the top
   * bar and the bottom tab bar together.
   */
  const tabHidden = useRef(new Animated.Value(0)).current;
  const tabsHiddenRef = useRef(false);
  const lastScrollY = useRef(0);

  const tabBarTranslateY = tabHidden.interpolate({
    inputRange: [0, 1],
    outputRange: [0, tabBarHeight],
  });
  // Top bar slides UP (negative) out of the screen.
  const topBarTranslateY = tabHidden.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -topBarHeight],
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

  /*
   * Scroll down -> hide, scroll up -> show. The bars always show near the top
   * of a list, when the content is too short to scroll, and during iOS
   * rubber-band overscroll.
   */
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

  // Switching tabs always brings the bars back.
  useEffect(() => {
    lastScrollY.current = 0;
    setTabsHidden(false);
  }, [activeTab, setTabsHidden]);

  // Home has no search field, so leaving the Search tab clears the query
  // (otherwise Home would be silently filtered by an invisible query).
  useEffect(() => {
    if (activeTab !== 'search') setSearchQuery('');
  }, [activeTab]);

  /* ---------- Search ---------- */

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  /* ---------- Android back button ---------- */
  /*
   * Back returns from About / Favorites / Search / ERP to Home, and only then
   * leaves the screen. Modals handle their own back.
   */

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (activeTab !== 'properties') {
          setActiveTab('properties');
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [activeTab])
  );

  /* ---------- Data ---------- */

  const fetchProperties = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      const page = await fetchPropertiesPage({ limit: PROPERTIES_PAGE_SIZE });

      // lastDocRef holds the cursor id returned by our API.
      lastDocRef.current = page.nextCursor;
      hasLoadedRef.current = true;

      setProperties(page.properties);
      setHasMore(page.hasMore);
    } catch (err) {
      console.error('PROPERTIES LIST: fetch failed', err);
      setError(
        err?.response?.data?.error ||
          err?.message ||
          'Unable to load properties. Check your connection and try again.'
      );

      // A failed pull-to-refresh must not wipe the list: tell the user instead.
      if (isRefresh && hasLoadedRef.current) {
        Alert.alert('Could not refresh', 'Check your connection and try again.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  /* Loads the next page when the user reaches the end of the list. */
  const fetchMoreProperties = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || !lastDocRef.current) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);

    try {
      const page = await fetchPropertiesPage({
        limit: PROPERTIES_PAGE_SIZE,
        cursor: lastDocRef.current,
      });

      lastDocRef.current = page.nextCursor;
      setHasMore(page.hasMore);

      setProperties((cur) => {
        const seen = new Set(cur.map(getPropertyId));
        return [...cur, ...page.properties.filter((p) => !seen.has(getPropertyId(p)))];
      });
    } catch (err) {
      console.error('PROPERTIES LIST: load more failed', err);
      setHasMore(false); // stop retrying in a loop; pull-to-refresh resets this
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore]);

  const fetchFavorites = useCallback(async (userId) => {
    if (!userId) return;
    try {
      const response = await authedRequest({
        method: 'get',
        url: `${API_BASE_URL}/api/favorites/${userId}`,
      });
      setFavorites(Array.isArray(response.data?.favorites) ? response.data.favorites : []);
    } catch (err) {
      // A favorites failure must not stop properties from showing.
      console.error('Error fetching favorites:', err?.response?.data || err?.message || err);
    }
  }, []);

  /* Agents the signed-in user follows. A failure must never block listings. */
  const fetchFollowing = useCallback(async (userId) => {
    if (!userId) return;
    try {
      const response = await authedRequest({
        method: 'get',
        url: `${API_BASE_URL}${FOLLOW_API.list}`,
      });
      setFollowingIds(extractFollowIds(response.data));
    } catch (err) {
      console.error('Error fetching following:', err?.response?.data || err?.message || err);
    }
  }, []);

  const refreshFavorites = useCallback(async () => {
    if (!currentUserId) return;
    setFavRefreshing(true);
    await Promise.all([fetchFavorites(currentUserId), fetchFollowing(currentUserId)]);
    setFavRefreshing(false);
  }, [currentUserId, fetchFavorites, fetchFollowing]);

  useEffect(() => {
    if (authLoading) return;
    fetchProperties();
  }, [authLoading, fetchProperties]);

  // Every signed-in role (client, agent, landlord) has favorites and follows.
  useEffect(() => {
    if (authLoading) return;
    if (user?.id) {
      const id = currentUserId || String(user.id);
      fetchFavorites(id);
      fetchFollowing(id);
    } else {
      setFavorites([]);
      setFollowingIds([]);
    }
  }, [authLoading, user, currentUserId, fetchFavorites, fetchFollowing]);

  /*
   * Likes / follows can change on other screens (e.g. the client dashboard),
   * so reload them whenever this screen regains focus. The first focus is
   * skipped because the effect above already loads them.
   */
  const firstFocusRef = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocusRef.current) {
        firstFocusRef.current = false;
        return;
      }
      if (authLoading || !currentUserId) return;
      fetchFavorites(currentUserId);
      fetchFollowing(currentUserId);
    }, [authLoading, currentUserId, fetchFavorites, fetchFollowing])
  );

  /*
   * After publishing, the publishing screen returns here with
   * `{ refresh: true }`. Reload the list so the new listing shows up
   * straight away, then clear the param so it only runs once.
   */
  useEffect(() => {
    if (authLoading || !routeRefresh) return;

    navigation.setParams({ refresh: undefined });
    setActiveTab('properties');

    fetchProperties(true).then(() => {
      listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    });
  }, [routeRefresh, authLoading, fetchProperties, navigation]);

  /* ---------- Derived data ---------- */

  const propertyTypes = useMemo(() => getUniqueValues(properties, 'type'), [properties]);
  const purposes = useMemo(() => getUniqueValues(properties, 'purpose'), [properties]);
  const counties = useMemo(
    () =>
      getUniqueValues(properties, 'county').sort((a, b) =>
        a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)
      ),
    [properties]
  );

  /*
   * Chips shown in the "Browse by category" row. HIDDEN_CATEGORY_CHIPS keeps
   * "All" and "Villa" out of the tappable row while leaving propertyTypes
   * (used by the filter sheet and selectedType state) untouched.
   */
  const visibleCategoryChips = useMemo(
    () => propertyTypes.filter((type) => !HIDDEN_CATEGORY_CHIPS.includes(type)),
    [propertyTypes]
  );

  const favoriteIds = useMemo(
    () => new Set(favorites.map((f) => getPropertyId(f?.property)).filter(Boolean)),
    [favorites]
  );

  // Always-fresh copy for callbacks that must not change identity on every like.
  const favoriteIdsRef = useRef(favoriteIds);
  favoriteIdsRef.current = favoriteIds;

  // Set of followed agent ids + an always-fresh ref for the toggle callback.
  const followingSet = useMemo(() => new Set(followingIds), [followingIds]);
  const followingRef = useRef(followingSet);
  followingRef.current = followingSet;

  /*
   * Properties shown in the Favorites tab. Prefers the live copy from the
   * main list so like counts and edits stay in sync; falls back to the copy
   * returned by the favorites endpoint.
   */
  const favoriteProperties = useMemo(() => {
    const live = new Map(properties.map((p) => [getPropertyId(p), p]));
    return favorites.map((f) => live.get(getPropertyId(f?.property)) || f?.property).filter(Boolean);
  }, [favorites, properties]);

  /* Price scale for the chosen currency, and the range currently applied. */
  const availablePriceRange = useMemo(
    () => getPriceRange(properties, selectedCurrency),
    [properties, selectedCurrency]
  );

  const priceRange = useMemo(() => {
    const { min, max } = availablePriceRange;
    if (!priceOverride) return [min, max];
    return [
      Math.min(Math.max(priceOverride[0], min), max),
      Math.max(Math.min(priceOverride[1], max), min),
    ];
  }, [availablePriceRange, priceOverride]);

  const priceFilterActive =
    selectedCurrency !== 'All' &&
    !!priceOverride &&
    (priceRange[0] > availablePriceRange.min || priceRange[1] < availablePriceRange.max);

  const filteredProperties = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const quick = QUICK_CATEGORIES.find((c) => c.key === quickCategory);

    const list = properties.filter((item) => {
      if (q) {
        const haystack = [
          item?.title,
          item?.location,
          item?.county,
          item?.neighbourhood,
          item?.type,
          item?.purpose,
          item?.description,
        ]
          .map((v) => safeText(v).toLowerCase())
          .join(' ');

        if (!haystack.includes(q)) return false;
      }

      if (quick && !quick.match(item)) return false;

      if (selectedType !== 'All' && safeText(item?.type).toLowerCase() !== selectedType.toLowerCase())
        return false;

      if (selectedPurpose !== 'All' && safeText(item?.purpose).toLowerCase() !== selectedPurpose.toLowerCase())
        return false;

      if (selectedCounty !== 'All' && safeText(item?.county).toLowerCase() !== selectedCounty.toLowerCase())
        return false;

      if (selectedCurrency !== 'All' && normCurrency(item?.currency) !== selectedCurrency) return false;

      if (minBeds > 0 && (getFacts(item).beds || 0) < minBeds) return false;

      if (priceFilterActive) {
        const price = parsePrice(item?.price);
        if (price < priceRange[0] || price > priceRange[1]) return false;
      }

      return true;
    });

    const sorted = [...list];
    if (sortBy === 'priceAsc') sorted.sort((a, b) => parsePrice(a.price) - parsePrice(b.price));
    if (sortBy === 'priceDesc') sorted.sort((a, b) => parsePrice(b.price) - parsePrice(a.price));
    return sorted; // 'newest' keeps server order (createdAt desc)
  }, [
    properties,
    debouncedQuery,
    quickCategory,
    selectedType,
    selectedPurpose,
    selectedCounty,
    selectedCurrency,
    minBeds,
    priceFilterActive,
    priceRange,
    sortBy,
  ]);

  const featuredProperties = useMemo(
    () => properties.filter((item) => item?.featured).slice(0, 10),
    [properties]
  );

  /* Photos for the banner slideshow: featured listings first, one photo per listing. */
  const bannerImages = useMemo(() => {
    const pool = [...properties.filter((p) => p?.featured), ...properties];
    const urls = [];
    for (const p of pool) {
      const uri = getImageUrls(p)[0];
      if (uri && !urls.includes(uri)) urls.push(uri);
      if (urls.length >= BANNER_MAX_SLIDES) break;
    }
    return urls;
  }, [properties]);

  /* Filters inside the sheet (the quick tiles are visible, so not counted). */
  const activeFilterCount =
    (selectedType !== 'All' ? 1 : 0) +
    (selectedPurpose !== 'All' ? 1 : 0) +
    (selectedCounty !== 'All' ? 1 : 0) +
    (selectedCurrency !== 'All' ? 1 : 0) +
    (minBeds > 0 ? 1 : 0) +
    (priceFilterActive ? 1 : 0) +
    (sortBy !== 'newest' ? 1 : 0);

  const hasAnyFilter = activeFilterCount > 0 || searchQuery.length > 0 || !!quickCategory;

  /* ---------- Scroll to a property passed via route ---------- */

  useEffect(() => {
    if (!routePropertyId || filteredProperties.length === 0) return undefined;

    const index = filteredProperties.findIndex((p) => getPropertyId(p) === String(routePropertyId));

    if (index === -1) return undefined;

    setActiveTab('properties');

    const t = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: true });
    }, 500);
    return () => clearTimeout(t);
  }, [routePropertyId, properties]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Filter handlers ---------- */

  /* Prices in different currencies can't share a scale, so a currency change
     always clears the price selection. */
  const handleCurrencyChange = useCallback((currency) => {
    setSelectedCurrency(currency);
    setPriceOverride(null);
  }, []);

  const handlePriceChange = useCallback(
    (which, value) => {
      const v = Math.round(value);
      setPriceOverride((cur) => {
        const base = cur || [availablePriceRange.min, availablePriceRange.max];
        return which === 'min' ? [Math.min(v, base[1]), base[1]] : [base[0], Math.max(v, base[0])];
      });
    },
    [availablePriceRange]
  );

  const resetFilters = useCallback(() => {
    setSelectedType('All');
    setSelectedPurpose('All');
    setSelectedCounty('All');
    setSelectedCurrency('All');
    setMinBeds(0);
    setSortBy('newest');
    setPriceOverride(null);
  }, []);

  const clearAll = useCallback(() => {
    setSearchQuery('');
    setQuickCategory(null);
    resetFilters();
  }, [resetFilters]);

  /* "View all" and the banner: drop every search and filter. */
  const showAll = useCallback(() => {
    clearAll();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [clearAll]);

  /* ---------- Navigation ---------- */
  /*
   * Finds the navigator that actually has the target screen registered
   * (this screen's own navigator, then each parent) and navigates there.
   * Tries the configured name first, then the fallbacks. If nothing matches
   * it logs every registered route name so a wrong name is easy to spot.
   */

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

      console.warn(
        `PropertiesList: no route found for "${key}" (tried ${names.join(', ')}). Registered routes:`,
        navs.map((n) => n.getState?.()?.routeNames)
      );
      navigation.navigate(ROUTES[key], params);
      return false;
    },
    [navigation]
  );

  /* ---------- Actions ---------- */
  /*
   * None of these prompt for login: this screen is only ever reached by a
   * registered, logged-in user, and `authLoading` blocks the render until
   * AuthContext has resolved, so `user` is populated here.
   */

  const openPropertyDetails = useCallback(
    (property) => {
      const propertyId = getPropertyId(property);
      if (!propertyId) {
        Alert.alert('Property unavailable', 'This listing does not have a valid ID.');
        return;
      }
      navigateTo('details', { propertyId, property });
    },
    [navigateTo]
  );

  const openGallery = useCallback((property, index = 0) => {
    if (!getImageUrls(property).length) return;
    setGalleryProperty(property);
    setGalleryIndex(index);
  }, []);

  /* Passes the exact pinned coordinates when the listing has them, so
     MapPlace skips geocoding. Older listings fall back to the text address. */
  const openMap = useCallback(
    (property) => {
      const location = getLocationLabel(property);
      const coords = getListingCoords(property);
      const latitude = coords ? coords.latitude : null;
      const longitude = coords ? coords.longitude : null;

      if (!location && !coords) {
        Alert.alert('Location unavailable', 'This property does not have a location.');
        return;
      }

      navigateTo('map', {
        location,
        county: safeText(property?.county),
        neighbourhood: safeText(property?.neighbourhood),
        latitude,
        longitude,
        title: safeText(property?.title),
      });
    },
    [navigateTo]
  );

  const watchVideo = useCallback(async (url) => {
    if (!url) return;
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert('Unable to open video', 'This video link cannot be opened on this device.');
        return;
      }
      await Linking.openURL(url);
    } catch (err) {
      console.error('Video open error:', err);
      Alert.alert('Unable to open video', 'Something went wrong while opening the video.');
    }
  }, []);

  const shareProperty = useCallback(async (property) => {
    try {
      await Share.share({
        message: `${safeText(property?.title) || 'Property'} — ${getPriceLabel(
          property
        )}\n${getLocationLabel(property)}\n\nFound on Interpark`,
      });
    } catch (err) {
      console.warn('Share failed:', err);
    }
  }, []);

  /*
   * Clients go through the same subscription check as the chat screen before
   * they can call or WhatsApp an agent, so the paywall can't be skipped from
   * the list. Agents and landlords are never gated.
   *
   * The phone number is checked FIRST so a client is never shown the paywall
   * for a listing that has nothing to unlock.
   */
  const contactAgent = useCallback(
    async (property, channel) => {
      const phone = normalizePhone(getAgentPhone(property));
      if (!phone) {
        Alert.alert(
          'No phone number',
          'The agent has not added a phone number for this listing. You can still send them a message using Chat.'
        );
        return;
      }

      if (isClient && !(await ensureAccess())) return;

      const url =
        channel === 'whatsapp'
          ? `https://wa.me/${phone.replace('+', '')}?text=${encodeURIComponent(
              `Hi, I'm interested in "${safeText(property?.title)}" on Interpark.`
            )}`
          : `tel:${phone}`;

      try {
        await Linking.openURL(url);
      } catch {
        Alert.alert('Unable to open', 'Could not start this action on your device.');
      }
    },
    [isClient, ensureAccess]
  );

  /*
   * Like / unlike a listing.
   *  - Works for every signed-in role; no login prompt.
   *  - Nobody can like their own listing (also enforced by the server).
   *  - The UI updates instantly and rolls back if the server rejects the request.
   *  - The server keeps `likesCount` on the property in sync transactionally.
   */
  const toggleFavorite = useCallback(
    async (property) => {
      const propertyId = getPropertyId(property);

      if (!propertyId) {
        Alert.alert('Error', 'This property does not have a valid ID.');
        return;
      }
      if (!currentUserId) return;

      if (getAgentId(property) === currentUserId) {
        Alert.alert('This is your listing', 'You can like other agents’ properties, but not your own.');
        return;
      }

      if (favBusy.current.has(propertyId)) return; // ignore double taps
      favBusy.current.add(propertyId);

      const wasFavorite = favoriteIdsRef.current.has(propertyId);
      const delta = wasFavorite ? -1 : 1;
      const entry = { favoriteId: propertyId, property };

      const bumpLikes = (d) =>
        setProperties((cur) =>
          cur.map((p) =>
            getPropertyId(p) === propertyId ? { ...p, likesCount: Math.max(0, getLikesCount(p) + d) } : p
          )
        );

      // Optimistic update
      setFavorites((cur) =>
        wasFavorite ? cur.filter((f) => getPropertyId(f?.property) !== propertyId) : [entry, ...cur]
      );
      bumpLikes(delta);

      try {
        await authedRequest({
          method: wasFavorite ? 'delete' : 'post',
          url: `${API_BASE_URL}/api${wasFavorite ? '/favorites/remove' : '/favorites/add'}`,
          data: { userId: currentUserId, propertyId },
        });
      } catch (err) {
        // Roll back
        setFavorites((cur) =>
          wasFavorite ? [entry, ...cur] : cur.filter((f) => getPropertyId(f?.property) !== propertyId)
        );
        bumpLikes(-delta);

        console.error('Error toggling favorite:', err?.response?.data || err?.message || err);

        const status = err?.response?.status;
        Alert.alert(
          'Error',
          status === 401 || status === 403
            ? 'Could not update your favorite. Please try again.'
            : err?.response?.data?.message || 'Failed to update favorite.'
        );
      } finally {
        favBusy.current.delete(propertyId);
      }
    },
    [currentUserId]
  );

  /*
   * Follow / unfollow the agent behind a listing.
   *  - Works for every signed-in role; no login prompt.
   *  - Nobody can follow themselves (also enforced by the server).
   *  - The button flips instantly and rolls back if the server rejects it.
   *  - Following is per agent, so every listing by the same agent updates at once.
   */
  const toggleFollow = useCallback(
    async (property) => {
      const agentId = getAgentId(property);

      if (!agentId) {
        Alert.alert('Follow unavailable', 'This listing has no agent or landlord attached yet.');
        return;
      }
      if (!currentUserId) return;
      if (agentId === currentUserId) return;

      if (followBusy.current.has(agentId)) return; // ignore double taps
      followBusy.current.add(agentId);

      const wasFollowing = followingRef.current.has(agentId);

      // Optimistic update
      setFollowingIds((cur) => (wasFollowing ? cur.filter((id) => id !== agentId) : [...cur, agentId]));

      try {
        await authedRequest(
          wasFollowing
            ? {
                method: 'delete',
                url: `${API_BASE_URL}${FOLLOW_API.remove(agentId)}`,
              }
            : {
                method: 'post',
                url: `${API_BASE_URL}${FOLLOW_API.add}`,
                data: { agentId },
              }
        );
      } catch (err) {
        // Roll back
        setFollowingIds((cur) =>
          wasFollowing ? (cur.includes(agentId) ? cur : [...cur, agentId]) : cur.filter((id) => id !== agentId)
        );

        console.error('Error toggling follow:', err?.response?.data || err?.message || err);

        Alert.alert(
          'Could not update',
          err?.response?.data?.error ||
            err?.response?.data?.message ||
            'Failed to update. Please try again.'
        );
      } finally {
        followBusy.current.delete(agentId);
      }
    },
    [currentUserId]
  );

  /*
   * Start (or reopen) a conversation with the listing's agent.
   * The server returns the existing room if one already exists for this
   * client + property, so tapping Chat again resumes the same thread.
   * Clients must pass the subscription check first, which runs AFTER the
   * listing has been validated so the paywall never shows for a broken one.
   */
  const openChat = useCallback(
    async (property) => {
      if (chatBusyId) return; // ignore double taps

      const propertyId = getPropertyId(property);
      const agentLandlordId = getAgentId(property);

      if (!propertyId) {
        Alert.alert('Chat unavailable', 'This listing does not have a valid ID.');
        return;
      }
      if (!agentLandlordId) {
        Alert.alert('Chat unavailable', 'This listing has no agent or landlord attached yet.');
        return;
      }

      try {
        const clientId = user?.id || (await AsyncStorage.getItem('userId'));

        if (!clientId) {
          Alert.alert('Chat unavailable', 'Please sign in again to start a chat.');
          return;
        }
        if (String(clientId) === agentLandlordId) {
          Alert.alert('This is your listing', 'Open Messages to reply to people who enquire about it.');
          return;
        }

        if (isClient && !(await ensureAccess())) return;

        setChatBusyId(propertyId);

        const response = await authedRequest({
          method: 'post',
          url: `${API_BASE_URL}/api/chat/create`,
          data: {
            propertyId,
            agentLandlordId,
            clientId: String(clientId),
          },
        });

        const chatRoomId = response.data?.id;
        if (!chatRoomId) throw new Error('Chat room ID was not returned by the server.');

        navigateTo('chatRoom', {
          chatRoomId,
          clientId: String(clientId),
          agentLandlordId,
          propertyId,
          property,
        });
      } catch (err) {
        console.error('Error creating or retrieving chat room:', err?.response?.data || err?.message || err);
        Alert.alert(
          'Could not open chat',
          err?.response?.data?.message || 'Check your connection and try again.'
        );
      } finally {
        setChatBusyId(null);
      }
    },
    [user, navigateTo, chatBusyId, isClient, ensureAccess]
  );

  const openMessages = useCallback(() => {
    navigateTo('chatList');
  }, [navigateTo]);

  const openAddProperty = useCallback(() => {
    if (!canUpload) return; // clients can never open the upload screen
    navigateTo('addProperty');
  }, [navigateTo, canUpload]);

  /*
   * News (the "Updates" item in the side menu). Agents / landlords go to
   * AgentNewsUpdates; clients go to the regular NewsUpdates screen (the same
   * one the guest app uses).
   *
   * popTo (React Navigation 7) returns to an existing News screen instead of
   * stacking duplicates; older versions fall back to navigate. We call it on
   * the navigator that actually has the route registered (this screen's
   * navigator, then each parent), because a tab navigator has no popTo of
   * its own.
   */
  const openNews = useCallback(() => {
    const key = canUpload ? 'agentNews' : 'news';
    const names = [ROUTES[key], ...(ROUTE_FALLBACKS[key] || [])];

    let nav = navigation;
    while (nav) {
      const registered = nav.getState?.()?.routeNames || [];
      const name = names.find((n) => registered.includes(n));
      if (name) {
        if (typeof nav.popTo === 'function') {
          nav.popTo(name);
        } else {
          nav.navigate(name);
        }
        return;
      }
      nav = nav.getParent();
    }

    // Not registered anywhere: navigateTo logs the registered names.
    navigateTo(key);
  }, [navigation, navigateTo, canUpload]);

  const openMyListings = useCallback(() => {
    if (!canUpload) return; // only agents and landlords have listings
    navigateTo('myListings');
  }, [navigateTo, canUpload]);

  /*
   * Opens the real profile screen for the signed-in role.
   *  - Agents / landlords: the AgentProfile screen (AgentProfile.js)
   *  - Clients: the Profile screen (Profile.js).
   * Reached from the profile photo at the top right and the menu.
   */
  const openProfile = useCallback(() => {
    navigateTo(canUpload ? 'agentProfile' : 'profile');
  }, [navigateTo, canUpload]);

  /*
   * The "Dashboard" tab in the bottom bar. For agents / landlords the
   * dashboard is their AgentDashboardScreen. To point it at a different
   * screen, change this one function.
   */
  const openDashboard = useCallback(() => {
    if (!canUpload) return; // Dashboard tab is only shown to agents / landlords
    navigateTo('myListings');
  }, [navigateTo, canUpload]);

  /*
   * The "Dashboard" tab for clients: opens ClientDashboardScreen (liked
   * properties, followed agents and account details).
   */
  const openClientDashboard = useCallback(() => {
    if (!isClient) return; // agents / landlords use openDashboard instead
    navigateTo('clientDashboard');
  }, [navigateTo, isClient]);

  /*
   * Other screens can request an in-screen tab (or the profile) through route
   * params. Declared after openProfile so the reference is valid.
   */
  useEffect(() => {
    const tab = route.params?.initialTab;
    if (!tab) return;

    if (tab === 'account') {
      setMenuOpen(false);
      openProfile();
      return;
    }

    if (CONTENT_TAB_KEYS.includes(tab)) {
      setActiveTab(tab);
      setMenuOpen(false);
    }
  }, [route.params?.navKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Menu actions ---------- */

  const openSupport = useCallback(async () => {
    setMenuOpen(false);
    try {
      await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Interpark%20Support`);
    } catch {
      Alert.alert('Unable to open', `Could not open your mail app. Reach us at ${SUPPORT_EMAIL}.`);
    }
  }, []);

  /* ---------- List rendering ---------- */

  /*
   * One builder for the grid card, used by Home, Search and Favorites. It
   * passes the like AND follow state for the listing's agent, so the heart
   * and the Follow button stay in sync on every tab.
   */
  const buildCard = useCallback(
    (item) => {
      const id = getPropertyId(item);
      const agentId = getAgentId(item);
      return (
        <PropertyCard
          item={item}
          width={cardWidth}
          showFavorite
          currentUserId={currentUserId}
          isFavorite={favoriteIds.has(id)}
          isFollowing={!!agentId && followingSet.has(agentId)}
          chatBusy={chatBusyId !== null && chatBusyId === id}
          onOpenDetails={openPropertyDetails}
          onToggleFavorite={toggleFavorite}
          onToggleFollow={toggleFollow}
          onContact={contactAgent}
          onChat={openChat}
        />
      );
    },
    [
      cardWidth,
      currentUserId,
      favoriteIds,
      followingSet,
      chatBusyId,
      openPropertyDetails,
      toggleFavorite,
      toggleFollow,
      contactAgent,
      openChat,
    ]
  );

  const renderProperty = useCallback(({ item }) => buildCard(item), [buildCard]);

  const keyExtractor = useCallback(
    (item, index) => getPropertyId(item) || `${safeText(item?.title)}-${index}`,
    []
  );

  /* Shared empty / loading / error state. */
  const renderEmptyState = () => {
    if (loading) {
      return (
        <View>
          {[0, 1, 2].map((row) => (
            <View key={row} style={styles.gridRow}>
              <SkeletonCard width={cardWidth} />
              <SkeletonCard width={cardWidth} />
            </View>
          ))}
        </View>
      );
    }

    if (error && properties.length === 0) {
      return (
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIcon, { backgroundColor: C.dangerSoft }]}>
            <Ionicons name="cloud-offline-outline" size={32} color={C.danger} />
          </View>
          <Text style={styles.emptyTitle}>Couldn't load properties</Text>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => fetchProperties()}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.emptyButtonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={styles.emptyWrap}>
        <View style={styles.emptyIcon}>
          <Ionicons name="search-outline" size={32} color={C.primary} />
        </View>
        <Text style={styles.emptyTitle}>
          {properties.length === 0 ? 'No listings yet' : 'No matches found'}
        </Text>
        <Text style={styles.emptyText}>
          {properties.length === 0
            ? 'New properties appear here as agents publish them. Check back soon.'
            : 'Try a different search, widen your price range, or remove a filter.'}
        </Text>
        {hasAnyFilter ? (
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={clearAll}
            accessibilityRole="button"
            accessibilityLabel="Clear search and filters"
          >
            <Text style={styles.emptyButtonText}>Clear search and filters</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  // FlatList calls these as components (with a props object), so they must
  // not take arguments themselves.
  const renderEmpty = () => renderEmptyState();

  /* Spinner shown under the last card while the next page loads. */
  const renderListFooter = () =>
    loadingMore ? (
      <View style={styles.listFooter}>
        <ActivityIndicator size="small" color={C.primary} />
      </View>
    ) : null;

  /* ---------- Tabs (plain render functions so TextInput keeps focus) ---------- */

  /*
   * Top row: menu + logo (left), bell + profile photo (right). It is rendered
   * inside the floating, auto-hiding top bar (see the main return below), NOT
   * inside the list, so it can slide away on scroll like the bottom tab bar.
   */
  const topRow = (
    <View style={styles.topRow}>
      <View style={styles.topLeft}>
        <MenuButton onPress={() => setMenuOpen(true)} />
        <InterparkLogo />
      </View>
      <View style={styles.topActions}>
        <TouchableOpacity
          style={[styles.roundBtn, SHADOW_SOFT]}
          onPress={openNotifications}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            notifUnread > 0
              ? `Notifications and app updates, ${notifUnread} unread`
              : 'Notifications and app updates'
          }
        >
          <Ionicons name="notifications-outline" size={21} color={C.ink} />
          <CountBadge count={notifUnread} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={openProfile}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${displayName}${roleLabel ? `, ${roleLabel}` : ''}. Open profile`}
        >
          <Avatar uri={avatarUri} name={displayName} size={42} />
        </TouchableOpacity>
      </View>
    </View>
  );

  /*
   * Everything above the cards scrolls with the list: greeting (over the faded
   * cover photo), quick tiles, banner, featured carousel, section title and
   * the category chips. Passed as an element (not a component function) so the
   * carousel is not remounted on every render.
   */
  const homeHeader = (
    <View style={styles.homeHeader}>
      {/* Cover photo behind the greeting, fading down into the page */}
      {hasCover ? <GreetingCover uri={cover.coverUri} onError={cover.onImageError} /> : null}

      {/* Greeting */}
      <View style={styles.greetRow}>
        <Text
          style={[styles.homeHeading, hasCover && styles.onCoverText]}
          accessibilityRole="header"
          numberOfLines={1}
        >
          {getGreeting()}, {firstName}
        </Text>
        <TouchableOpacity
          style={[styles.roundBtn, SHADOW_SOFT]}
          onPress={() => setActiveTab('search')}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Search properties"
        >
          <Ionicons name="search" size={20} color={C.primary} />
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={styles.locationChip}
        onPress={() => setIsFilterVisible(true)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Location ${HOME_LOCATION}. Open filters`}
      >
        <Ionicons name="location" size={15} color={hasCover ? '#fff' : C.primary} />
        <Text style={[styles.locationText, hasCover && styles.onCoverText]} numberOfLines={1}>
          {HOME_LOCATION}
        </Text>
        <Ionicons name="chevron-down" size={14} color={hasCover ? 'rgba(255,255,255,0.85)' : C.muted} />
      </TouchableOpacity>

      {/* Quick tiles */}
      <View style={styles.tileRow}>
        {QUICK_CATEGORIES.map((cat) => (
          <CategoryTile
            key={cat.key}
            icon={cat.icon}
            label={cat.label}
            active={quickCategory === cat.key}
            onPress={() => setQuickCategory((cur) => (cur === cat.key ? null : cat.key))}
          />
        ))}
      </View>

      {/* Banner */}
      <HeroBanner images={bannerImages} onPress={showAll} />

      {/* Featured carousel */}
      {featuredProperties.length > 0 ? (
        <View style={styles.featuredSection}>
          <View style={styles.featuredHeader}>
            <Text style={styles.featuredHeading}>Featured listings</Text>
            <Ionicons name="star" size={13} color={C.gold} />
          </View>
          <FlatList
            data={featuredProperties}
            keyExtractor={(item, i) => `featured-${getPropertyId(item) || i}`}
            renderItem={({ item }) => <FeaturedCard item={item} onPress={openPropertyDetails} />}
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            style={styles.featuredScroll}
            contentContainerStyle={styles.featuredList}
          />
        </View>
      ) : null}

      {/* Section title */}
      <View style={styles.sectionRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{hasAnyFilter ? 'Matching homes' : 'Homes near you'}</Text>
          {!loading ? (
            <Text style={styles.sectionSub}>
              {filteredProperties.length} {filteredProperties.length === 1 ? 'property' : 'properties'}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          style={styles.viewAllBtn}
          onPress={showAll}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="View all listings"
        >
          <Text style={styles.viewAllText}>View All</Text>
          <Ionicons name="arrow-forward" size={15} color={C.primary} />
        </TouchableOpacity>
      </View>

      {/* Browse by category (property type chips) */}
      {visibleCategoryChips.length > 0 ? (
        <CategoryRow options={visibleCategoryChips} selected={selectedType} onSelect={setSelectedType} />
      ) : null}
    </View>
  );

  const renderPropertiesTab = () => (
    <View style={{ flex: 1 }}>
      <FlatList
        ref={listRef}
        data={loading ? [] : filteredProperties}
        keyExtractor={keyExtractor}
        renderItem={renderProperty}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        ListHeaderComponent={homeHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderListFooter}
        // paddingTop reserves room for the floating top bar.
        contentContainerStyle={{ paddingTop: topBarHeight, paddingBottom: listBottomPad }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshing={refreshing}
        onRefresh={() => fetchProperties(true)}
        // Android: keeps the pull-to-refresh spinner below the top bar.
        progressViewOffset={topBarHeight}
        onEndReached={fetchMoreProperties}
        onEndReachedThreshold={0.6}
        initialNumToRender={4}
        windowSize={7}
        onScrollToIndexFailed={(info) => {
          setTimeout(() => {
            listRef.current?.scrollToOffset({
              offset: info.averageItemLength * info.index,
              animated: true,
            });
          }, 300);
        }}
      />
    </View>
  );

  /*
   * Search tab (clients): search field + filter button pinned at the top, live
   * results underneath. The field sits OUTSIDE the list so it keeps keyboard
   * focus while the results re-render. Opens with the keyboard up.
   */
  const renderSearchTab = () => (
    <View style={{ flex: 1 }}>
      <View style={[styles.searchTabHeader, { paddingTop: insets.top + SPACE.md }]}>
        <View style={[styles.searchRow, { marginTop: 0 }]}>
          <View style={[styles.searchField, SHADOW_SOFT]}>
            <Ionicons name="search" size={20} color={C.ink} />
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Area, estate or property"
              placeholderTextColor={C.muted}
              style={styles.searchInput}
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
              autoFocus
              autoCorrect={false}
              accessibilityLabel="Search properties"
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={19} color={C.muted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            style={[styles.filterBtn, SHADOW_SOFT]}
            onPress={() => setIsFilterVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Filters${activeFilterCount > 0 ? `, ${activeFilterCount} active` : ''}`}
          >
            <Ionicons name="options-outline" size={22} color={C.primary} />
            {activeFilterCount > 0 ? (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={loading ? [] : filteredProperties}
        keyExtractor={keyExtractor}
        renderItem={renderProperty}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        ListHeaderComponent={
          !loading ? (
            <View style={styles.favHeader}>
              <Text style={styles.favHeaderSub}>
                {filteredProperties.length} {filteredProperties.length === 1 ? 'property' : 'properties'}
                {searchQuery.trim() ? ` for “${searchQuery.trim()}”` : ''}
              </Text>
            </View>
          ) : null
        }
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderListFooter}
        contentContainerStyle={{ paddingBottom: tabBottomPad }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        onEndReached={fetchMoreProperties}
        onEndReachedThreshold={0.6}
        initialNumToRender={6}
        windowSize={7}
      />
    </View>
  );

  /* Favorites tab: every property the signed-in user has liked.
     (No longer in the bottom bar; still reachable with initialTab: 'favorites'.) */
  const renderFavoritesTab = () => (
    <FlatList
      data={favoriteProperties}
      keyExtractor={keyExtractor}
      renderItem={renderProperty}
      numColumns={2}
      columnWrapperStyle={styles.gridRow}
      ListHeaderComponent={
        <View style={styles.favHeader}>
          <Text style={styles.favHeaderSub}>
            {favoriteProperties.length} saved {favoriteProperties.length === 1 ? 'property' : 'properties'}
          </Text>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIcon, { backgroundColor: C.dangerSoft }]}>
            <Ionicons name="heart-outline" size={32} color={C.danger} />
          </View>
          <Text style={styles.emptyTitle}>No favorites yet</Text>
          <Text style={styles.emptyText}>Tap the heart on any listing to save it here.</Text>
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => setActiveTab('properties')}
            accessibilityRole="button"
            accessibilityLabel="Browse properties"
          >
            <Text style={styles.emptyButtonText}>Browse properties</Text>
          </TouchableOpacity>
        </View>
      }
      contentContainerStyle={{ paddingBottom: tabBottomPad }}
      showsVerticalScrollIndicator={false}
      onScroll={handleScroll}
      scrollEventThrottle={16}
      refreshing={favRefreshing}
      onRefresh={refreshFavorites}
    />
  );

  /* ERP tab (agents / landlords): asks the user to link the app with their ERP.
     The Link ERP button opens a "Coming soon" popup until the integration is ready. */
  const renderErpTab = () => {
    const benefits = [
      {
        icon: 'people-outline',
        color: C.primary,
        soft: C.primarySoft,
        title: 'Tenants & rent',
        text: 'Track tenants, leases and rent payments in one place.',
      },
      {
        icon: 'receipt-outline',
        color: C.success,
        soft: C.successSoft,
        title: 'Invoices & expenses',
        text: 'Keep your accounts in step with every listing you manage.',
      },
      {
        icon: 'sync-outline',
        color: C.info,
        soft: C.infoSoft,
        title: 'Automatic sync',
        text: 'Listings and updates flow between Interpark and your ERP.',
      },
    ];

    return (
      <ScrollView
        contentContainerStyle={[styles.erpScroll, { paddingBottom: tabBottomPad }]}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <View style={styles.erpHero}>
          <View style={styles.emptyIcon}>
            <Ionicons name="briefcase-outline" size={32} color={C.primary} />
          </View>
          <Text style={styles.emptyTitle}>Link your ERP</Text>
          <Text style={styles.emptyText}>
            Connect Interpark with your ERP to manage your properties, tenants and finances from one place.
          </Text>
        </View>

        <View style={[styles.featureCard, SHADOW_SOFT]}>
          {benefits.map((b, i) => (
            <View key={b.title} style={[styles.feature, i > 0 && styles.featureDivider]}>
              <View style={[styles.featureIcon, { backgroundColor: b.soft }]}>
                <Ionicons name={b.icon} size={19} color={b.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>{b.title}</Text>
                <Text style={styles.featureText}>{b.text}</Text>
              </View>
            </View>
          ))}
        </View>

        <TouchableOpacity
          style={[styles.erpLinkBtn, SHADOW_SOFT]}
          onPress={() => setErpPopupOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Link ERP"
        >
          <Ionicons name="link-outline" size={20} color="#fff" />
          <Text style={styles.erpLinkBtnText}>Link ERP</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  };

  const renderAboutTab = () => {
    const features = [
      {
        icon: 'search',
        color: C.primary,
        soft: C.primarySoft,
        title: 'Find the right place',
        text: 'Search by area, property type, bedrooms, price and whether it is for sale or rent.',
      },
      {
        icon: 'images',
        color: C.info,
        soft: C.infoSoft,
        title: 'See it before you visit',
        text: 'Browse photo galleries and property videos uploaded by agents and landlords.',
      },
      {
        icon: 'map',
        color: C.goldDark,
        soft: C.goldSoft,
        title: 'Know the neighbourhood',
        text: 'Open any listing on the map and check nearby schools, shops and transport.',
      },
      {
        icon: 'shield-checkmark',
        color: C.success,
        soft: C.successSoft,
        title: 'Deal with real agents',
        text: 'Listings show who posted them and when, so you know what is fresh. Follow the agents you like to keep track of them.',
      },
    ];

    return (
      <ScrollView
        contentContainerStyle={[styles.aboutWrap, { paddingBottom: tabBottomPad }]}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <View style={[styles.aboutHero, SHADOW]}>
          <Text style={styles.aboutHeroTitle}>Property search built for East Africa</Text>
          <Text style={styles.aboutHeroText}>
            Interpark connects buyers and renters with agents and landlords.
          </Text>
        </View>

        <View style={styles.statRow}>
          <View style={[styles.stat, SHADOW_SOFT]}>
            <Text style={styles.statValue}>
              {properties.length}
              {hasMore ? '+' : ''}
            </Text>
            <Text style={styles.statLabel}>Live listings</Text>
          </View>
          <View style={[styles.stat, SHADOW_SOFT]}>
            <Text style={styles.statValue}>{Math.max(propertyTypes.length - 1, 0)}</Text>
            <Text style={styles.statLabel}>Property types</Text>
          </View>
          <View style={[styles.stat, SHADOW_SOFT]}>
            <Text style={styles.statValue}>{favoriteIds.size}</Text>
            <Text style={styles.statLabel}>Saved</Text>
          </View>
        </View>

        <View style={[styles.featureCard, SHADOW_SOFT]}>
          {features.map((f, i) => (
            <View key={f.title} style={[styles.feature, i > 0 && styles.featureDivider]}>
              <View style={[styles.featureIcon, { backgroundColor: f.soft }]}>
                <Ionicons name={f.icon} size={19} color={f.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>{f.title}</Text>
                <Text style={styles.featureText}>{f.text}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text style={styles.versionText}>Interpark{userRole ? ` · ${userRole}` : ''}</Text>
      </ScrollView>
    );
  };

  /* ---------- Bottom tab bar ---------- */
  /*
   * White bar with rounded top, active tab turns brand teal. Tabs with an
   * `onPress` navigate to another screen instead of switching the content
   * above (and never show as active). A tab with `center: true` renders as
   * the round brand-coloured "+" button. A tab with `badge` shows an unread
   * count on its icon.
   *
   *   Clients          : Explore | Messages | Search | Dashboard
   *   Agents/landlords : Explore | Messages | + | ERP | Dashboard
   *
   * "Updates" (news) lives in the side menu. It goes to NewsUpdates for
   * clients and AgentNewsUpdates for agents / landlords (see openNews).
   */

  const TABS = [
    { key: 'properties', label: 'Explore', icon: 'home', iconOff: 'home-outline' },
    {
      key: 'messages',
      label: 'Messages',
      icon: 'chatbubbles',
      iconOff: 'chatbubbles-outline',
      onPress: openMessages,
      badge: totalUnread,
    },
    useSearchTab ? { key: 'search', label: 'Search', icon: 'search', iconOff: 'search-outline' } : null,
    canUpload
      ? {
          key: 'addProperty',
          label: 'Add property',
          icon: 'add',
          iconOff: 'add',
          center: true,
          onPress: openAddProperty,
        }
      : null,
    // Agents / landlords get the ERP tab; clients get a Dashboard tab instead
    // (their liked properties live inside the client dashboard).
    !isClient ? { key: 'erp', label: 'ERP', icon: 'briefcase', iconOff: 'briefcase-outline' } : null,
    isClient
      ? {
          key: 'dashboard',
          label: 'Dashboard',
          icon: 'grid',
          iconOff: 'grid-outline',
          onPress: openClientDashboard,
        }
      : null,
    canUpload
      ? {
          key: 'dashboard',
          label: 'Dashboard',
          icon: 'grid',
          iconOff: 'grid-outline',
          onPress: openDashboard,
        }
      : null,
  ].filter(Boolean);

  /* ---------- Auth loading ---------- */

  if (authLoading) {
    return (
      <View style={styles.authLoading}>
        <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
        <ActivityIndicator size="large" color={C.primary} />
        <Text style={styles.loadingText}>Loading…</Text>
      </View>
    );
  }

  /* ---------- Render ---------- */

  const isHome = activeTab === 'properties';

  return (
    <View style={styles.container}>
      {/* Light screen, so dark status-bar icons. Translucent, so the page
          background extends behind the clock and battery icons. */}
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      {/* Home gets the floating top bar (below); the other tabs get a
          simple back + title + menu header. */}
      {!isHome && activeTab !== 'search' ? (
        <SubHeader
          title={TAB_TITLES[activeTab] || ''}
          topInset={insets.top}
          onBack={() => setActiveTab('properties')}
          onMenu={() => setMenuOpen(true)}
        />
      ) : null}

      {/* Main content */}
      <View style={styles.content}>
        {activeTab === 'properties' && renderPropertiesTab()}
        {activeTab === 'search' && renderSearchTab()}
        {activeTab === 'favorites' && renderFavoritesTab()}
        {activeTab === 'erp' && renderErpTab()}
        {activeTab === 'about' && renderAboutTab()}
      </View>

      {/* Floating top bar (menu, logo, bell, profile photo). Slides up out of
          view when scrolling down and returns when scrolling up, driven by
          the same animated value as the bottom tab bar. Solid background so
          list content never shows through behind it. */}
      {isHome ? (
        <Animated.View
          style={[
            styles.topBar,
            {
              height: topBarHeight,
              paddingTop: insets.top + SPACE.md,
              transform: [{ translateY: topBarTranslateY }],
            },
          ]}
        >
          {topRow}
        </Animated.View>
      ) : null}

      {/* Bottom tabs. Hidden on Android while the keyboard is open so it does
          not ride up above the keyboard. */}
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
            // The round "+" button (add property).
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

            const isActionTab = !!tab.onPress;
            const active = !isActionTab && activeTab === tab.key;
            const badge = tab.badge || 0;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.bottomTabItem}
                onPress={() => {
                  if (tab.onPress) {
                    tab.onPress();
                  } else {
                    setActiveTab(tab.key);
                  }
                }}
                activeOpacity={0.75}
                accessibilityRole={isActionTab ? 'button' : 'tab'}
                accessibilityState={{ selected: active }}
                accessibilityLabel={badge > 0 ? `${tab.label}, ${badge} unread` : tab.label}
              >
                <View>
                  <Ionicons name={active ? tab.icon : tab.iconOff} size={24} color={active ? C.primary : C.body} />
                  <CountBadge count={badge} />
                </View>
                <Text style={[styles.bottomTabLabel, active && styles.bottomTabLabelActive]} numberOfLines={1}>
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
        propertyTypes={propertyTypes}
        purposes={purposes}
        selectedType={selectedType}
        setSelectedType={setSelectedType}
        selectedPurpose={selectedPurpose}
        setSelectedPurpose={setSelectedPurpose}
        counties={counties}
        selectedCounty={selectedCounty}
        setSelectedCounty={setSelectedCounty}
        selectedCurrency={selectedCurrency}
        onCurrencyChange={handleCurrencyChange}
        minBeds={minBeds}
        setMinBeds={setMinBeds}
        sortBy={sortBy}
        setSortBy={setSortBy}
        availablePriceRange={availablePriceRange}
        priceRange={priceRange}
        onPriceChange={handlePriceChange}
        resultCount={filteredProperties.length}
      />

      <NotificationsSheet
        visible={notifOpen}
        onClose={() => setNotifOpen(false)}
        items={notifItems}
        loading={notifLoading}
        error={notifError}
        readIds={readNotifSet}
        onRefresh={() => fetchNotifications(false)}
        onMarkRead={markNotifRead}
        onMarkAllRead={markAllNotifsRead}
        onOpenItem={openNotificationItem}
      />

      <GalleryModal
        visible={!!galleryProperty}
        property={galleryProperty}
        startIndex={galleryIndex}
        onClose={() => setGalleryProperty(null)}
      />

      <ComingSoonModal
        visible={erpPopupOpen}
        onClose={() => setErpPopupOpen(false)}
        title="Coming soon"
        message="ERP linking isn't available yet. We're working on it and will let you know as soon as it's ready."
      />

      <MenuDrawer
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        displayName={displayName}
        roleLabel={roleLabel}
        avatarUri={avatarUri}
        hasAnyFilter={hasAnyFilter}
        unreadCount={totalUnread}
        footerLabel={`Interpark${userRole ? ` · ${userRole}` : ''}`}
        canUpload={canUpload}
        onGoProfile={() => {
          setMenuOpen(false);
          openProfile();
        }}
        onGoMyListings={() => {
          setMenuOpen(false);
          openMyListings();
        }}
        onRefresh={() => {
          setMenuOpen(false);
          fetchProperties(true);
        }}
        onClearFilters={() => {
          setMenuOpen(false);
          clearAll();
        }}
        onGoMessages={() => {
          setMenuOpen(false);
          openMessages();
        }}
        onGoAbout={() => {
          setMenuOpen(false);
          setActiveTab('about');
        }}
        onGoUpdates={() => {
          setMenuOpen(false);
          openNews();
        }}
        onSupport={openSupport}
      />
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| PROPERTY CARD STYLES
|--------------------------------------------------------------------------
*/

const cs = StyleSheet.create({
  /* Outer view carries the shadow (width is set at render time), inner view clips. */
  shadow: {
    marginBottom: GRID_GAP,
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

  /* Photo */
  photo: {
    width: '100%',
    aspectRatio: 1.3,
    backgroundColor: '#DCE4E3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoTag: { position: 'absolute', top: 8, left: 8 },
  purposeTag: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    height: 20,
    paddingHorizontal: 8,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  purposeRent: { backgroundColor: C.success },
  purposeSale: { backgroundColor: C.primaryDark },
  purposeText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2, color: '#fff' },

  /* Heart on the photo */
  heartBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Details */
  body: { paddingHorizontal: SPACE.md - 2, paddingTop: SPACE.md - 2, paddingBottom: SPACE.sm },
  price: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: C.primary },
  priceOnRequest: { fontSize: 13.5, fontWeight: '700', color: C.body },
  priceUnit: { fontSize: 11.5, fontWeight: '600', color: C.muted },
  titleRow: { marginTop: 2, flexDirection: 'row', alignItems: 'center' },
  title: { flexShrink: 1, fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: C.ink },
  verified: { marginLeft: 4 },
  locationRow: { marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 3 },
  location: { flex: 1, fontSize: 11.5, lineHeight: 15, color: C.muted },
  specRow: { marginTop: SPACE.sm, flexDirection: 'row', flexWrap: 'wrap', columnGap: SPACE.md - 2, rowGap: 4 },
  spec: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  specText: { fontSize: 11.5, fontWeight: '600', color: C.body },

  /* Agent name + Follow button */
  agentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginHorizontal: SPACE.md - 2,
    marginBottom: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  agentName: { flex: 1, fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: C.muted },

  /* Actions */
  actions: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: SPACE.sm,
    paddingBottom: SPACE.sm,
  },
  pill: {
    flex: 1,
    height: 34,
    borderRadius: R.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
  },
  pillText: { fontSize: 12, fontWeight: '700' },

  /* Skeleton */
  skelPhoto: { width: '100%', aspectRatio: 1.3, borderRadius: 0 },
  skelPrice: { width: '55%', height: 16, margin: SPACE.md - 2, marginBottom: SPACE.sm },
  skelTitle: { width: '80%', height: 13, marginHorizontal: SPACE.md - 2, marginBottom: 6 },
  skelLine: { width: '60%', height: 11, marginHorizontal: SPACE.md - 2, marginBottom: SPACE.md },
  skelAction: { flex: 1, height: 34, borderRadius: R.pill },
});

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { flex: 1, backgroundColor: C.bg },
  authLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  loadingText: { marginTop: 12, fontSize: 14, color: C.muted },

  /* Round icon buttons (bell, back) */
  roundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Unread count badges */
  countBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  countBadgeInline: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    marginRight: SPACE.xs,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },

  /* Avatar */
  avatarRing: {
    padding: 2,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  avatarImage: { backgroundColor: C.primarySoft },
  avatarFallback: {
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { fontWeight: '800', color: C.primary },

  /* Sub-header for Favorites / About / ERP */
  subHeader: {
    paddingHorizontal: LIST_PADDING,
    paddingBottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
    backgroundColor: C.bg,
  },
  subHeaderTitle: { flex: 1, textAlign: 'center', ...TYPE.h2, color: C.ink },

  /* Home header (scrolls with the list). overflow stays visible so the
     absolutely positioned cover can reach the screen edges. */
  homeHeader: { paddingHorizontal: LIST_PADDING },

  /* Cover photo behind the greeting. Absolute children ignore the parent's
     padding, so it spans the full screen width. */
  greetCover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: GREETING_COVER_HEIGHT,
    overflow: 'hidden',
    backgroundColor: C.primary,
  },
  greetScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(8,35,44,0.30)' },
  greetTopFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: GREETING_TOP_FADE_HEIGHT,
  },
  greetBottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '72%',
  },
  greetFadeStrip: { flex: 1, backgroundColor: C.bg },
  onCoverText: {
    color: '#fff',
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },

  /* Floating, auto-hiding top bar. Absolute so it can slide away without
     leaving a gap; solid background so cards never show through behind the
     icons or the status bar. Height and top padding are set at render time. */
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: LIST_PADDING,
    backgroundColor: C.bg,
    zIndex: 2,
  },

  /* Menu + logo on the left; bell and profile photo on the right. */
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },

  /* Interpark wordmark */
  logo: { flexShrink: 1, alignItems: 'flex-start' },
  logoRow: { flexDirection: 'row', alignItems: 'center' },
  logoInter: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '900',
    letterSpacing: 0.5,
    color: '#0B0B0B',
  },
  logoBox: {
    marginLeft: 3,
    paddingHorizontal: 5,
    borderWidth: 2.5,
    borderColor: C.primary,
    backgroundColor: C.surface,
    justifyContent: 'center',
  },
  logoPark: {
    fontSize: 22,
    lineHeight: 24,
    fontWeight: '900',
    letterSpacing: 0.5,
    color: C.primary,
  },
  topLeft: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2 },

  /* Hamburger menu button (three bars, no circle) */
  menuBtn: {
    width: 30,
    height: 30,
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 5,
  },
  menuBar: { width: 26, height: 3.5, borderRadius: 2, backgroundColor: '#0B0B0B' },

  greetRow: {
    marginTop: SPACE.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  homeHeading: {
    flex: 1,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: C.ink,
  },
  locationChip: {
    marginTop: SPACE.sm,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 28,
  },
  locationText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: C.body },

  /* Search + filter */
  searchRow: { marginTop: SPACE.lg, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  searchField: {
    flex: 1,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  searchInput: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 0 },
  filterBtn: {
    width: 50,
    height: 50,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: C.primary,
    borderWidth: 2,
    borderColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },

  /* Search tab header (field + filter button, pinned above the results) */
  searchTabHeader: { paddingHorizontal: LIST_PADDING, paddingBottom: SPACE.md, backgroundColor: C.bg },

  /* Quick tiles */
  tileRow: { marginTop: SPACE.lg, flexDirection: 'row', gap: SPACE.sm + 2 },
  tile: {
    flex: 1,
    height: 74,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 4,
  },
  tileActive: { backgroundColor: C.primarySoft, borderColor: C.primarySoft },
  tileText: { fontSize: 13, fontWeight: '600', color: C.ink },
  tileTextActive: { color: C.primary, fontWeight: '800' },

  /* Banner */
  banner: { marginTop: SPACE.lg, borderRadius: R.lg, backgroundColor: C.primaryDark },
  bannerClip: {
    height: 132,
    borderRadius: R.lg,
    overflow: 'hidden',
    backgroundColor: C.primaryDark,
    justifyContent: 'center',
  },
  bannerShade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '58%',
    backgroundColor: 'rgba(15,85,103,0.9)',
  },
  bannerShadeSoft: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '58%',
    width: '14%',
    backgroundColor: 'rgba(15,85,103,0.45)',
  },
  bannerText: { width: '64%', paddingLeft: SPACE.lg },
  bannerDots: {
    position: 'absolute',
    left: SPACE.lg,
    bottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  bannerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  bannerDotActive: { width: 18, backgroundColor: '#fff' },
  bannerTitle: { fontSize: 20, lineHeight: 25, fontWeight: '800', color: '#fff' },
  bannerSub: { marginTop: 5, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.9)' },
  bannerArrow: {
    position: 'absolute',
    right: SPACE.md,
    bottom: SPACE.md,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Section title */
  sectionRow: {
    marginTop: SPACE.xl,
    marginBottom: SPACE.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: C.ink },
  sectionSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
  viewAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  viewAllText: { fontSize: 14, fontWeight: '700', color: C.primary },

  /* Category row (text-only chips). flexGrow:0 stops the horizontal
     ScrollView from stretching to fill the screen height. The negative
     margin lets the chips scroll edge to edge past the header padding. */
  categoryScroll: { flexGrow: 0, marginHorizontal: -LIST_PADDING },
  categoryRow: {
    gap: SPACE.sm,
    paddingHorizontal: LIST_PADDING,
    paddingVertical: SPACE.md,
    alignItems: 'center',
  },
  categoryChip: {
    height: 34,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.pill,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryChipActive: { backgroundColor: C.primary, borderColor: C.primary },
  categoryText: { fontSize: 13, fontWeight: '600', color: C.primary },
  categoryTextActive: { color: '#fff', fontWeight: '700' },

  listFooter: { paddingVertical: SPACE.xl, alignItems: 'center' },

  /* One row of the two-column property grid */
  gridRow: { paddingHorizontal: LIST_PADDING, justifyContent: 'space-between' },

  /* Favorites / Search tab header */
  favHeader: { paddingHorizontal: LIST_PADDING, paddingBottom: SPACE.sm },
  favHeaderSub: { ...TYPE.caption, fontWeight: '500', color: C.muted },

  /* ERP tab: "Link your ERP" screen */
  erpScroll: { padding: LIST_PADDING, flexGrow: 1 },
  erpHero: {
    alignItems: 'center',
    paddingVertical: SPACE.xl,
    paddingHorizontal: SPACE.md,
  },
  erpLinkBtn: {
    marginTop: SPACE.xl,
    height: 52,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
  },
  erpLinkBtnText: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: 0.2 },

  /* "Coming soon" popup */
  popupOverlay: {
    flex: 1,
    backgroundColor: C.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl,
  },
  popupCard: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    padding: SPACE.xxl,
    borderRadius: R.xl,
    backgroundColor: C.surface,
  },
  popupIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupTitle: { marginTop: SPACE.lg, ...TYPE.h1, color: C.ink, textAlign: 'center' },
  popupText: { marginTop: SPACE.sm, ...TYPE.body, color: C.body, textAlign: 'center' },
  popupButton: {
    marginTop: SPACE.xl,
    alignSelf: 'stretch',
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupButtonText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  /* Featured carousel.
     featuredScroll gives the horizontal list a little bleed room so the
     card shadows are not clipped at its edges. */
  featuredSection: { marginTop: SPACE.xl },
  featuredHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: SPACE.sm,
  },
  featuredHeading: { ...TYPE.h3, color: C.ink },
  featuredScroll: { marginHorizontal: -6 },
  featuredList: {
    gap: SPACE.md,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: SPACE.sm,
  },
  featuredShadow: {
    width: 200,
    borderRadius: R.md,
    backgroundColor: C.surface,
  },
  featuredCard: {
    borderRadius: R.md,
    backgroundColor: C.surface,
    overflow: 'hidden',
  },
  featuredMedia: { height: 104, backgroundColor: '#DCE4E3' },
  featuredImage: { width: '100%', height: '100%' },
  featuredImageEmpty: { alignItems: 'center', justifyContent: 'center' },
  featuredBadge: {
    position: 'absolute',
    top: SPACE.sm,
    left: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: R.pill,
    backgroundColor: C.goldDark,
  },
  featuredBadgeText: { fontSize: 10, fontWeight: '800', color: '#fff', letterSpacing: 0.2 },
  featuredLikes: {
    position: 'absolute',
    top: SPACE.sm,
    right: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  featuredLikesText: { fontSize: 10.5, fontWeight: '800', color: C.ink },
  featuredBody: { padding: SPACE.md },
  featuredPrice: { fontSize: 15, fontWeight: '800', color: C.primary },
  featuredPriceUnit: { fontSize: 11, fontWeight: '600', color: C.muted },
  featuredTitle: { marginTop: 3, fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: C.ink },
  featuredLocationRow: { marginTop: 4, flexDirection: 'row', alignItems: 'center' },
  featuredLocation: { flex: 1, marginLeft: 3, fontSize: 11.5, color: C.body },

  /* Bottom tabs: white bar with rounded top. paddingBottom is set at render
     time from the safe-area inset so the tabs clear the gesture bar. */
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

  /* Round "+" button in the middle of the tab bar (add property) */
  bottomTabPlus: {
    width: TAB_PLUS_SIZE,
    height: TAB_PLUS_SIZE,
    borderRadius: TAB_PLUS_SIZE / 2,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Navigation menu (side drawer) */
  drawerRoot: { flex: 1, flexDirection: 'row' },
  drawerBackdrop: { backgroundColor: C.overlay },
  drawer: {
    height: '100%',
    backgroundColor: C.surface,
    borderTopRightRadius: R.xl,
    borderBottomRightRadius: R.xl,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  drawerUser: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2 },
  drawerUserText: { flexShrink: 1 },
  drawerName: { fontSize: 14.5, lineHeight: 19, fontWeight: '800', color: C.ink },
  drawerRole: { marginTop: 1, fontSize: 11.5, lineHeight: 15, fontWeight: '600', color: C.primary },
  drawerScroll: { paddingHorizontal: SPACE.sm, paddingBottom: SPACE.md },
  drawerSectionLabel: {
    ...TYPE.label,
    letterSpacing: 0.8,
    color: C.muted,
    paddingHorizontal: SPACE.sm + 2,
    marginTop: SPACE.md + 2,
    marginBottom: 2,
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm + 2,
    minHeight: 42,
    paddingHorizontal: SPACE.sm + 2,
    borderRadius: R.sm + 2,
  },
  drawerItemDisabled: { opacity: 0.5 },
  drawerIcon: {
    width: 30,
    height: 30,
    borderRadius: R.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerItemText: { flex: 1, fontSize: 13.5, fontWeight: '600', color: C.ink },
  drawerItemTextDisabled: { color: C.muted },
  drawerFooter: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm + 2,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  drawerFooterText: { ...TYPE.label, fontWeight: '500', color: C.muted },

  /* Follow button (agent row on the property card). flexShrink 0 keeps it
     from being squeezed when a long agent name truncates. */
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
    height: 26,
    paddingHorizontal: SPACE.sm + 2,
    borderRadius: R.pill,
    backgroundColor: C.primary,
    borderWidth: 1,
    borderColor: C.primary,
  },
  followBtnActive: { backgroundColor: C.primarySoft, borderColor: C.primarySoft },
  followBtnText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2, color: '#fff' },
  followBtnTextActive: { color: C.primary },

  /* Pills on the photo (Hot deal, New) */
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    height: 20,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  pillDark: { backgroundColor: C.primaryDark },
  pillSuccess: { backgroundColor: C.success },
  pillGold: { backgroundColor: C.goldDark },
  pillText: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.2, color: C.ink },
  pillTextOnColor: { color: '#fff' },

  /* States */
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

  /* Skeleton block */
  shimmerBlock: { backgroundColor: '#E1EBEC', borderRadius: R.sm },

  /* About */
  aboutWrap: { padding: SPACE.lg },
  aboutHero: { padding: SPACE.xl + 2, borderRadius: R.xl, backgroundColor: C.primary },
  aboutHeroTitle: { ...TYPE.h1, color: '#fff' },
  aboutHeroText: { marginTop: SPACE.sm + 2, ...TYPE.body, color: 'rgba(255,255,255,0.86)' },
  statRow: { marginTop: SPACE.md, flexDirection: 'row', gap: SPACE.md },
  stat: { flex: 1, padding: SPACE.lg, borderRadius: R.md, backgroundColor: C.surface },
  statValue: { fontSize: 25, fontWeight: '800', color: C.primary },
  statLabel: { marginTop: 2, ...TYPE.caption, fontWeight: '500', color: C.muted },
  featureCard: {
    marginTop: SPACE.md,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    paddingHorizontal: SPACE.lg,
  },
  feature: {
    paddingVertical: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE.md + 2,
  },
  featureDivider: { borderTopWidth: 1, borderTopColor: C.line },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: R.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { ...TYPE.h3, color: C.ink },
  featureText: { marginTop: 3, ...TYPE.body, fontSize: 13, color: C.body },
  versionText: { marginTop: SPACE.xl + 2, textAlign: 'center', fontSize: 11.5, color: C.muted },

  /* Sheets (filter + notifications). Bottom padding is set at render time
     from the safe-area inset. */
  sheetOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.md,
  },
  sheetGrabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.line,
    marginBottom: SPACE.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACE.xs,
  },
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
  chipRow: { gap: SPACE.sm, paddingRight: SPACE.sm },
  chip: {
    height: 36,
    paddingHorizontal: SPACE.md + 3,
    borderRadius: R.pill,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: C.body },
  chipTextActive: { color: '#fff' },
  sortList: { borderRadius: R.md, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  sortItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md + 2,
    height: 48,
    backgroundColor: C.surface,
  },
  sortItemDivider: { borderTopWidth: 1, borderTopColor: C.line },
  sortItemActive: { backgroundColor: C.primarySoft },
  sortText: { flex: 1, fontSize: 14, color: C.body, fontWeight: '600' },
  sortTextActive: { color: C.primary, fontWeight: '800' },
  priceBox: {
    flexDirection: 'row',
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    marginBottom: SPACE.xs + 2,
  },
  priceBoxCell: { flex: 1, padding: SPACE.md },
  priceBoxDivider: { width: 1, backgroundColor: C.line },
  priceBoxLabel: { fontSize: 11.5, color: C.muted, fontWeight: '600' },
  priceBoxValue: { marginTop: 3, fontSize: 15.5, fontWeight: '800', color: C.primary },
  priceHint: { ...TYPE.body, fontSize: 13, color: C.muted },
  sheetFooter: {
    flexDirection: 'row',
    gap: SPACE.sm + 2,
    paddingTop: SPACE.md + 2,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  sheetReset: {
    paddingHorizontal: SPACE.xl,
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetResetText: { fontSize: 14, fontWeight: '700', color: C.body },
  sheetApply: {
    flex: 1,
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  /* Notifications sheet */
  notifSheet: { height: '74%' },
  notifTabs: {
    marginTop: SPACE.sm,
    flexDirection: 'row',
    padding: 4,
    borderRadius: R.md,
    backgroundColor: C.bg,
    gap: 4,
  },
  notifTab: {
    flex: 1,
    height: 38,
    borderRadius: R.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  notifTabActive: { backgroundColor: C.surface, ...SHADOW_SOFT },
  notifTabText: { fontSize: 13.5, fontWeight: '600', color: C.body },
  notifTabTextActive: { color: C.primary, fontWeight: '800' },
  notifTabBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifMarkAll: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: SPACE.md,
    marginBottom: SPACE.xs,
  },
  notifMarkAllText: { fontSize: 13, fontWeight: '700', color: C.primary },
  notifEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xl,
    paddingVertical: SPACE.xxxl,
  },
  notifItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE.md,
    paddingVertical: SPACE.md + 2,
  },
  notifItemDivider: { borderTopWidth: 1, borderTopColor: C.line },
  notifIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm },
  notifTitle: { flex: 1, fontSize: 14.5, lineHeight: 20, fontWeight: '600', color: C.ink },
  notifTitleUnread: { fontWeight: '800' },
  notifDot: { width: 9, height: 9, borderRadius: 5, marginTop: 6, backgroundColor: C.primary },
  notifBody: { marginTop: 2, fontSize: 13.5, lineHeight: 19, color: C.body },
  notifTime: { marginTop: 4, fontSize: 12, fontWeight: '500', color: C.muted },

  /* Gallery */
  gallery: { flex: 1, backgroundColor: '#050B14' },
  galleryHeader: {
    minHeight: 62,
    paddingHorizontal: SPACE.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  galleryClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryTitle: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  gallerySub: { marginTop: 2, color: 'rgba(255,255,255,0.65)', fontSize: 11.5 },
  galleryCounter: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
});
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
  Alert,
  Animated,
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
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Install once:  npx expo install react-native-webview
import { WebView } from 'react-native-webview';
import { useAuth } from '../contexts/AuthContext';
import { API_BASE_URL } from '../config/api';
import { tokenStore } from '../services/authApi';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS  (identical to PropertiesList)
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
  overlay: 'rgba(10,45,54,0.55)',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

/* Editorial serif, kept for article headlines. */
const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: undefined });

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

const API_URL = `${API_BASE_URL}/api/news`;

const HOME_ROUTE = 'PropertiesList';
const GUEST_ROUTE = 'GuestMode';
const LOGIN_ROUTE = 'Login';
const REGISTER_ROUTE = 'Register';

const ROUTES = {
  myListings: 'MyListings',
  chatList: 'ChatList',
  addProperty: 'AddProperty',
  clientDashboard: 'ClientDashboardScreen',
  profile: 'Profile',
};

const ROUTE_FALLBACKS = {
  myListings: ['MyList'],
  chatList: ['ChatLists', 'Messages'],
  addProperty: ['AddProperties', 'AddListing'],
  profile: ['AgentProfile', 'ClientProfile'],
};

// Notifications (bell), same endpoint and storage as PropertiesList.
const NOTIFICATION_API = { list: '/api/notifications' };
const NOTIF_READ_KEY = 'interpark_read_notifications';

// Cover photo behind the greeting (chosen in Profile).
const COVER_STORAGE_KEY = 'interpark_cover_photo';
const GREETING_COVER_HEIGHT = 190;
const GREETING_FADE_STEPS = 28;
const GREETING_TOP_FADE_HEIGHT = 24;
const GREETING_TOP_FADE_STEPS = 8;

const LIST_PADDING = 20;
const CARD_GAP = 12;
const TAB_PLUS_SIZE = 46;

/* Auto-hiding bars (same metrics as PropertiesList). */
const TAB_ITEM_HEIGHT = 56;
const TAB_TOP_PAD = 8;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;
const TOP_ROW_HEIGHT = 42;

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const SUPPORT_EMAIL = 'support@interparkenterprises.co.ke';

const CATEGORIES = ['All', 'Kenya', 'Africa', 'Investment'];

const SORT_OPTIONS = [
  { key: 'newest', label: 'Newest first', icon: 'time-outline' },
  { key: 'oldest', label: 'Oldest first', icon: 'hourglass-outline' },
];

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const safeText = (value) =>
  value === null || value === undefined ? '' : String(value);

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

const isFresh = (date) =>
  !!date && Date.now() - date.getTime() < 2 * 24 * 60 * 60 * 1000;

const getArticleKey = (item, index) =>
  `${safeText(item?.url || item?.title || 'news')}-${index}`;

const hostOf = (url) =>
  safeText(url).match(/^https?:\/\/([^/?#]+)/i)?.[1]?.replace(/^www\./i, '') || '';

const getGreeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

/*
 * Google News feeds return one generic logo for every article, so anything
 * that looks like it is treated as "no image".
 */
const GENERIC_IMAGE_MARKERS = ['J6_coFbogxhRI9iM864NL'];

const getImage = (item) => {
  const raw = typeof item?.image === 'string' ? item.image.trim() : '';
  if (!raw) return '';
  if (GENERIC_IMAGE_MARKERS.some((m) => raw.includes(m))) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  return raw.replace(/^http:\/\//i, 'https://');
};

/* ---------- Profile display helpers (same as PropertiesList) ---------- */

const getImageUrl = (image) => {
  if (!image) return null;
  let value = '';
  if (typeof image === 'string') {
    value = image;
  } else if (typeof image === 'object') {
    value =
      image.url || image.downloadUrl || image.downloadURL || image.path || image.filename || '';
  }
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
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

/* ---------- Role detection ---------- */

const normalizeRole = (v) =>
  safeText(v)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const AGENT_WORDS = ['AGENT', 'LANDLORD', 'BROKER', 'PROPERTY_OWNER', 'PROFESSIONAL'];

/* Returns 'guest' | 'agent' | 'client' (client = house hunter). */
const getUserKind = (user) => {
  if (!user) return 'guest';
  if (user.isAgent === true || user.isLandlord === true) return 'agent';

  const tokens = [
    user.role,
    user.userRole,
    user.userType,
    user.accountType,
    user.type,
    user.profile?.role,
    user.user?.role,
    ...(Array.isArray(user.roles) ? user.roles : []),
  ]
    .map(normalizeRole)
    .filter(Boolean);

  if (tokens.some((t) => AGENT_WORDS.some((w) => t.includes(w)))) return 'agent';
  return 'client';
};

/* ---------- Notification helpers (same as PropertiesList) ---------- */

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

const authHeaders = async () => {
  try {
    const token = await tokenStore.getAccess();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch (err) {
    console.warn('authHeaders failed:', err?.message || err);
    return {};
  }
};

const authedRequest = async (config) =>
  axios({
    ...config,
    timeout: 20000,
    headers: { ...(config.headers || {}), ...(await authHeaders()) },
  });

/*
 * Cover photo (read-only here; changed in Profile). Device copy first, then
 * the hosted URL on the user record. Re-reads on focus.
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

const SectionLabel = ({ children }) => (
  <Text style={styles.sectionLabel}>{children}</Text>
);

const CountBadge = ({ count, style }) =>
  count > 0 ? (
    <View style={[styles.countBadge, style]} pointerEvents="none">
      <Text style={styles.countBadgeText}>{count > 99 ? '99+' : count}</Text>
    </View>
  ) : null;

/* Cover photo behind the greeting: scrim, top fade and bottom fade. */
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
          style={[styles.greetFadeStrip, { opacity: 1 - i / GREETING_TOP_FADE_STEPS }]}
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

/* Interpark wordmark: black "INTER" next to "PARK" in a teal frame. */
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
          <Text style={[styles.avatarInitials, { fontSize: size * 0.36 }]}>
            {getInitials(name)}
          </Text>
        </View>
      )}
    </View>
  );
};

const ChipRow = ({ options, selected, onSelect }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    contentContainerStyle={styles.chipRow}
  >
    {options.map((opt) => {
      const active = selected === opt;
      return (
        <TouchableOpacity
          key={opt}
          style={[styles.chip, active && styles.chipActive]}
          onPress={() => onSelect(opt)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          accessibilityLabel={opt}
        >
          <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt}</Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

/* Category chips. Tapping the active chip returns to "All". */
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
          onPress={() => onSelect(active && opt !== 'All' ? 'All' : opt)}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityState={{ selected: active }}
          accessibilityLabel={`${opt} category`}
        >
          <Text
            style={[styles.categoryText, active && styles.categoryTextActive]}
            numberOfLines={1}
          >
            {opt}
          </Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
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

const SkeletonCard = () => (
  <View style={[styles.postShadow, SHADOW_SOFT]}>
    <View style={styles.post}>
      <View style={styles.postHeader}>
        <Shimmer style={styles.skeletonAvatar} />
        <View style={{ flex: 1, marginLeft: SPACE.sm + 2 }}>
          <Shimmer style={styles.skeletonName} />
          <Shimmer style={styles.skeletonMeta} />
        </View>
      </View>
      <View style={styles.postText}>
        <Shimmer style={styles.skeletonTitle} />
        <Shimmer style={styles.skeletonLine} />
        <Shimmer style={styles.skeletonLineShort} />
      </View>
      <Shimmer style={styles.skeletonMedia} />
      <Shimmer style={styles.skeletonStrip} />
    </View>
  </View>
);

/*
|--------------------------------------------------------------------------
| ARTICLE CARD
|--------------------------------------------------------------------------
*/

const FadeImage = ({ uri, onError }) => {
  const opacity = useRef(new Animated.Value(0)).current;

  return (
    <Animated.Image
      source={{ uri }}
      style={[styles.mediaImage, { opacity }]}
      resizeMode="cover"
      resizeMethod="resize"
      fadeDuration={0}
      onLoad={() =>
        Animated.timing(opacity, { toValue: 1, duration: 260, useNativeDriver: true }).start()
      }
      onError={onError}
    />
  );
};

const ArticleCard = memo(function ArticleCard({
  item,
  lead,
  imageFailed,
  onImageError,
  onOpen,
  onShare,
  onSave,
}) {
  const imageUrl = getImage(item);
  const showImage = !!imageUrl && !imageFailed;
  const published = toDate(item?.publishedAt);
  const category = safeText(item?.category) || 'Real Estate';
  const source = safeText(item?.source) || 'News';
  const description = safeText(item?.description);
  const title = safeText(item?.title) || 'Untitled article';
  const host = hostOf(item?.url) || source;
  const hasUrl = !!item?.url;
  const fresh = isFresh(published);

  const metaParts = [published ? timeAgo(published) : null, category].filter(Boolean);

  return (
    <View style={[styles.postShadow, SHADOW_SOFT]}>
      <View style={styles.post}>
        <View style={styles.postHeader}>
          <View style={styles.fbAvatar}>
            <Text style={styles.fbAvatarText}>{source.charAt(0).toUpperCase()}</Text>
          </View>

          <View style={styles.postHeaderText}>
            <Text style={styles.postAuthor} numberOfLines={1}>
              {source}
            </Text>
            <View style={styles.postMetaRow}>
              <Text style={styles.postMeta} numberOfLines={1}>
                {metaParts.join('  ·  ')}
              </Text>
              {lead ? (
                <View style={[styles.tag, styles.tagTop]}>
                  <Ionicons name="star" size={9} color={C.goldDark} />
                  <Text style={[styles.tagText, { color: C.goldDark }]}>TOP STORY</Text>
                </View>
              ) : null}
              {fresh ? (
                <View style={[styles.tag, styles.tagNew]}>
                  <Text style={[styles.tagText, { color: C.success }]}>NEW</Text>
                </View>
              ) : null}
            </View>
          </View>

          <TouchableOpacity
            style={styles.headerAction}
            onPress={() => onShare(item)}
            hitSlop={8}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Share ${title}`}
          >
            <Ionicons name="share-social-outline" size={18} color={C.body} />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => onOpen(item)}
          style={styles.postText}
          accessibilityRole="button"
          accessibilityLabel={`Read ${title}`}
        >
          <Text style={[styles.title, lead && styles.titleLead]} numberOfLines={3}>
            {title}
          </Text>
          {description ? (
            <Text style={styles.description} numberOfLines={lead ? 4 : 3}>
              {description}
            </Text>
          ) : null}
        </TouchableOpacity>

        {showImage ? (
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={() => onOpen(item)}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Open article: ${title}`}
          >
            <View style={[styles.media, lead && styles.mediaLead]}>
              <FadeImage uri={imageUrl} onError={() => onImageError(imageUrl)} />
            </View>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.linkStrip}
          onPress={() => onOpen(item)}
          disabled={!hasUrl}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Read full article from ${host}`}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.linkHost} numberOfLines={1}>
              {host.toUpperCase()}
            </Text>
            <Text style={styles.linkCta} numberOfLines={1}>
              Read the full story
            </Text>
          </View>
          <View style={[styles.linkArrow, !hasUrl && styles.linkArrowDisabled]}>
            <Ionicons name="arrow-forward" size={16} color="#fff" />
          </View>
        </TouchableOpacity>

        <View style={styles.actionBar}>
          <TouchableOpacity
            style={[styles.actionBtn, !hasUrl && styles.actionBtnDisabled]}
            onPress={() => onOpen(item)}
            disabled={!hasUrl}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Read full article: ${title}`}
          >
            <Ionicons name="book-outline" size={17} color={C.primary} />
            <Text style={[styles.actionBtnText, { color: C.primary }]}>Read</Text>
          </TouchableOpacity>

          {onSave ? (
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={onSave}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Save article"
            >
              <Ionicons name="bookmark-outline" size={17} color={C.body} />
              <Text style={styles.actionBtnText}>Save</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => onShare(item)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Share article"
          >
            <Ionicons name="share-social-outline" size={17} color={C.body} />
            <Text style={styles.actionBtnText}>Share</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| ARTICLE VIEWER (in-app web screen)
|--------------------------------------------------------------------------
*/

const ArticleViewer = ({ item, onClose, onShare }) => {
  const insets = useSafeAreaInsets();
  const webRef = useRef(null);

  const url = safeText(item?.url);
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [nav, setNav] = useState({ back: false, forward: false, url });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setProgress(0);
    setLoading(true);
    setFailed(false);
    setNav({ back: false, forward: false, url });
  }, [url]);

  const handleBack = useCallback(() => {
    if (nav.back && webRef.current) {
      webRef.current.goBack();
      return;
    }
    onClose();
  }, [nav.back, onClose]);

  const openExternal = useCallback(async () => {
    try {
      await Linking.openURL(nav.url || url);
    } catch {
      Alert.alert('Unable to open', 'Could not open this link in your browser.');
    }
  }, [nav.url, url]);

  const retry = () => {
    setFailed(false);
    setLoading(true);
    setProgress(0);
    setReloadKey((k) => k + 1);
  };

  const shownHost = hostOf(nav.url || url);
  const barOffset = Math.max(insets.bottom, SPACE.sm);

  return (
    <Modal visible={!!item} animationType="slide" onRequestClose={handleBack} statusBarTranslucent>
      {item ? (
        <View style={styles.viewer}>
          <View style={[styles.viewerHeader, { paddingTop: insets.top + SPACE.sm }]}>
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close article"
            >
              <Ionicons name="close" size={21} color="#fff" />
            </TouchableOpacity>

            <View style={styles.viewerTitleBlock}>
              <Text style={styles.viewerSource} numberOfLines={1}>
                {safeText(item.source) || 'News'}
              </Text>
              <View style={styles.viewerHostRow}>
                <Ionicons name="lock-closed" size={10} color="rgba(255,255,255,0.8)" />
                <Text style={styles.viewerHost} numberOfLines={1}>
                  {shownHost || 'Loading…'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={() => onShare(item)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Share article"
            >
              <Ionicons name="share-social-outline" size={19} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={openExternal}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Open in browser"
            >
              <Ionicons name="open-outline" size={19} color="#fff" />
            </TouchableOpacity>
          </View>

          <View style={styles.viewerProgressTrack}>
            {loading && !failed ? (
              <View
                style={[styles.viewerProgressBar, { width: `${Math.max(progress, 0.06) * 100}%` }]}
              />
            ) : null}
          </View>

          <View style={styles.viewerBody}>
            {failed ? (
              <View style={[styles.emptyWrap, styles.viewerFailed]}>
                <View style={[styles.emptyIcon, { backgroundColor: C.dangerSoft }]}>
                  <Ionicons name="cloud-offline-outline" size={32} color={C.danger} />
                </View>
                <Text style={styles.emptyTitle}>Couldn't open this article</Text>
                <Text style={styles.emptyText}>
                  Check your connection, or open it in your browser instead.
                </Text>
                <TouchableOpacity style={styles.emptyButton} onPress={retry} accessibilityRole="button">
                  <Text style={styles.emptyButtonText}>Try again</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={openExternal} style={{ marginTop: SPACE.md }} hitSlop={8}>
                  <Text style={styles.promptDismiss}>Open in browser</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <WebView
                key={reloadKey}
                ref={webRef}
                source={{ uri: url }}
                style={{ flex: 1, backgroundColor: C.surface }}
                originWhitelist={['http://*', 'https://*']}
                onShouldStartLoadWithRequest={(req) => {
                  if (/^https?:\/\//i.test(req.url)) return true;
                  Linking.openURL(req.url).catch(() => {});
                  return false;
                }}
                onLoadStart={() => {
                  setLoading(true);
                  setFailed(false);
                }}
                onLoadProgress={({ nativeEvent }) => setProgress(nativeEvent.progress || 0)}
                onLoadEnd={() => setLoading(false)}
                onNavigationStateChange={(s) =>
                  setNav({ back: !!s.canGoBack, forward: !!s.canGoForward, url: s.url || url })
                }
                onError={() => setFailed(true)}
                onHttpError={(e) => {
                  if (e?.nativeEvent?.statusCode >= 500) setFailed(true);
                }}
                setSupportMultipleWindows={false}
                allowsBackForwardNavigationGestures
                sharedCookiesEnabled
                javaScriptEnabled
                domStorageEnabled
              />
            )}
          </View>

          <View style={[styles.viewerBar, { paddingBottom: barOffset }]}>
            <TouchableOpacity
              style={[styles.viewerBarButton, !nav.back && styles.viewerBarButtonOff]}
              onPress={() => webRef.current?.goBack()}
              disabled={!nav.back}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="chevron-back" size={22} color={C.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.viewerBarButton, !nav.forward && styles.viewerBarButtonOff]}
              onPress={() => webRef.current?.goForward()}
              disabled={!nav.forward}
              accessibilityRole="button"
              accessibilityLabel="Go forward"
            >
              <Ionicons name="chevron-forward" size={22} color={C.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.viewerBarButton}
              onPress={retry}
              accessibilityRole="button"
              accessibilityLabel="Reload page"
            >
              <Ionicons name="refresh" size={20} color={C.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.viewerBarButton}
              onPress={openExternal}
              accessibilityRole="button"
              accessibilityLabel="Open in browser"
            >
              <Ionicons name="globe-outline" size={20} color={C.primary} />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| NOTIFICATIONS SHEET (the bell, same as PropertiesList)
|--------------------------------------------------------------------------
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
                  <Text style={[styles.notifTabText, active && styles.notifTabTextActive]}>
                    {t.label}
                  </Text>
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
            refreshControl={
              <RefreshControl refreshing={loading} onRefresh={onRefresh} tintColor={C.primary} />
            }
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
                      style={[
                        styles.notifIcon,
                        { backgroundColor: isUpdate ? C.successSoft : C.primarySoft },
                      ]}
                    >
                      <Ionicons
                        name={isUpdate ? 'arrow-up-circle-outline' : 'notifications-outline'}
                        size={20}
                        color={isUpdate ? C.success : C.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.notifTitleRow}>
                        <Text
                          style={[styles.notifTitle, unread && styles.notifTitleUnread]}
                          numberOfLines={2}
                        >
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
*/

const FilterSheet = ({
  visible,
  onClose,
  onReset,
  categories,
  selectedCategory,
  setSelectedCategory,
  sources,
  selectedSource,
  setSelectedSource,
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
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close filters"
        />

        <View
          style={[
            styles.sheet,
            SHADOW,
            { paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.sm },
          ]}
        >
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

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: SPACE.md }}
          >
            <SectionLabel>Sort by</SectionLabel>
            <View style={styles.sortList}>
              {SORT_OPTIONS.map((opt, i) => {
                const active = sortBy === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[
                      styles.sortItem,
                      i > 0 && styles.sortItemDivider,
                      active && styles.sortItemActive,
                    ]}
                    onPress={() => setSortBy(opt.key)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={opt.label}
                  >
                    <Ionicons name={opt.icon} size={18} color={active ? C.primary : C.muted} />
                    <Text style={[styles.sortText, active && styles.sortTextActive]}>
                      {opt.label}
                    </Text>
                    {active ? <Ionicons name="checkmark" size={18} color={C.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>

            <SectionLabel>Category</SectionLabel>
            <ChipRow options={categories} selected={selectedCategory} onSelect={setSelectedCategory} />

            {sources.length > 2 ? (
              <>
                <SectionLabel>Source</SectionLabel>
                <ChipRow options={sources} selected={selectedSource} onSelect={setSelectedSource} />
              </>
            ) : null}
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
              accessibilityLabel={`Show ${resultCount} ${resultCount === 1 ? 'article' : 'articles'}`}
            >
              <Text style={styles.sheetApplyText}>
                Show {resultCount} {resultCount === 1 ? 'article' : 'articles'}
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
| SIGN-IN PROMPT (guest gating)
|--------------------------------------------------------------------------
*/

const SignInPrompt = ({ visible, reason, onClose, onLogin, onRegister }) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onClose}
    statusBarTranslucent
  >
    <View style={styles.promptOverlay}>
      <View style={[styles.prompt, SHADOW]}>
        <View style={styles.promptIcon}>
          <Ionicons name="lock-closed-outline" size={24} color={C.primary} />
        </View>
        <Text style={styles.promptTitle}>Sign in to continue</Text>
        <Text style={styles.promptText}>{reason}</Text>

        <TouchableOpacity
          style={styles.promptPrimary}
          onPress={onLogin}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.promptPrimaryText}>Log in</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.promptSecondary}
          onPress={onRegister}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.promptSecondaryText}>Create an account</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onClose} style={{ marginTop: SPACE.md }} hitSlop={8}>
          <Text style={styles.promptDismiss}>Not now</Text>
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
);

/*
|--------------------------------------------------------------------------
| NAVIGATION MENU (side drawer, same as PropertiesList)
|--------------------------------------------------------------------------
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
    <Text
      style={[styles.drawerItemText, disabled && styles.drawerItemTextDisabled]}
      numberOfLines={1}
    >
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
  isLoggedIn,
  displayName,
  roleLabel,
  avatarUri,
  onGoProfile,
  onRefresh,
  onClearFilters,
  onGoExplore,
  onGoMessages,
  onGoMyListings,
  onGoAbout,
  onGoLogin,
  onGoRegister,
  onGoProfessional,
  onSupport,
  hasAnyFilter,
  unreadCount,
  footerLabel,
  canUpload,
}) => {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.round(width * 0.68), 276);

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

  const accountItems = isLoggedIn
    ? [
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
      ].filter(Boolean)
    : [
        {
          key: 'login',
          icon: 'log-in-outline',
          label: 'Log in',
          color: C.primary,
          soft: C.primarySoft,
          onPress: onGoLogin,
        },
        {
          key: 'register',
          icon: 'person-add-outline',
          label: 'Create an account',
          color: C.success,
          soft: C.successSoft,
          onPress: onGoRegister,
        },
        {
          key: 'pro',
          icon: 'briefcase-outline',
          label: 'Professional mode',
          color: C.goldDark,
          soft: C.goldSoft,
          onPress: onGoProfessional,
        },
      ];

  const sections = [
    { title: 'Account', items: accountItems },
    {
      title: 'Browse',
      items: [
        {
          key: 'explore',
          icon: 'home-outline',
          label: 'Browse properties',
          color: C.primary,
          soft: C.primarySoft,
          onPress: onGoExplore,
        },
        {
          key: 'refresh',
          icon: 'refresh-outline',
          label: 'Refresh news',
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
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.drawerBackdrop, { opacity: progress }]}
        >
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
          <View style={styles.drawerHeader}>
            {isLoggedIn ? (
              <TouchableOpacity
                style={styles.drawerUser}
                onPress={onGoProfile}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`${displayName}${roleLabel ? `, ${roleLabel}` : ''}. Open profile`}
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
              </TouchableOpacity>
            ) : (
              <View style={styles.drawerUser}>
                <View style={styles.guestMark}>
                  <Ionicons name="home" size={20} color={C.primary} />
                </View>
                <View style={styles.drawerUserText}>
                  <Text style={styles.drawerName} numberOfLines={1}>
                    Interpark
                  </Text>
                  <Text style={styles.drawerRole} numberOfLines={1}>
                    Guest mode
                  </Text>
                </View>
              </View>
            )}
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

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.drawerScroll}
            showsVerticalScrollIndicator={false}
          >
            {sections.map((section) => (
              <View key={section.title}>
                <Text style={styles.drawerSectionLabel}>{section.title.toUpperCase()}</Text>
                {section.items.map((it) => (
                  <DrawerItem key={it.key} {...it} />
                ))}
              </View>
            ))}
          </ScrollView>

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

export default function NewsUpdatesScreen() {
  const navigation = useNavigation();

  const { user, isLoading: authLoading, unreadCounts } = useAuth();
  const isLoggedIn = !!user;
  const currentUserId = user?.id ? String(user.id) : null;

  // 'guest' | 'agent' | 'client' (house hunter)
  const userKind = getUserKind(user);
  const isAgent = userKind === 'agent';
  const isClient = userKind === 'client';
  const canUpload = isAgent;
  const roleText = isAgent ? 'landlord / agent' : isClient ? 'house hunter' : '';

  // Profile display (same as PropertiesList).
  const displayName = getUserName(user);
  const firstName = displayName.split(' ')[0];
  const avatarUri = getUserAvatar(user);
  const roleLabel = isAgent ? 'Landlord / Agent' : isClient ? 'House hunter' : '';

  // Cover photo behind the greeting (chosen in Profile).
  const cover = useCoverUri(user);
  const hasCover = isLoggedIn && !!cover.coverUri;

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  const insets = useSafeAreaInsets();

  /* Floating bars: the list reserves their height. */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  const listBottomPad = 24 + tabBarHeight;
  const topBarHeight = insets.top + SPACE.md + TOP_ROW_HEIGHT + SPACE.sm;

  const [news, setNews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [failedImages, setFailedImages] = useState({});

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedSource, setSelectedSource] = useState('All');
  const [sortBy, setSortBy] = useState('newest');

  const [isFilterVisible, setIsFilterVisible] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [promptReason, setPromptReason] = useState('');
  const [viewerItem, setViewerItem] = useState(null);

  const listRef = useRef(null);
  const searchInputRef = useRef(null);
  const [searchFocused, setSearchFocused] = useState(false);

  /*
   * Remove the navigator's own bottom tab bar while this screen is focused;
   * all navigation lives in this screen's tab bar (same as PropertiesList).
   */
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
        console.warn('Error fetching notifications:', err?.response?.data || err?.message || err);
        setNotifError(true);
      } finally {
        setNotifLoading(false);
      }
    },
    [currentUserId]
  );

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

  /* ---------- Auto-hide top bar + tab bar on scroll ---------- */

  const tabHidden = useRef(new Animated.Value(0)).current;
  const tabsHiddenRef = useRef(false);
  const lastScrollY = useRef(0);

  const tabBarTranslateY = tabHidden.interpolate({
    inputRange: [0, 1],
    outputRange: [0, tabBarHeight],
  });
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

  /* ---------- Search ---------- */

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  /* ---------- Data ---------- */

  const fetchNews = useCallback(async (isRefresh = false) => {
    try {
      isRefresh ? setRefreshing(true) : setLoading(true);
      setError('');

      const response = await fetch(API_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const data = await response.json();

      if (!data || data.success !== true) {
        throw new Error(data?.error || 'Failed to load news.');
      }

      setNews(Array.isArray(data.news) ? data.news : []);
      setFailedImages({});
    } catch (err) {
      console.error('NEWS: fetch failed', err);
      setError(
        'Unable to load news. Check your connection and make sure the news server is running, then try again.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchNews();
  }, [fetchNews]);

  /* ---------- Derived data ---------- */

  const sources = useMemo(
    () => [
      'All',
      ...Array.from(new Set(news.map((n) => safeText(n?.source).trim()).filter(Boolean))),
    ],
    [news]
  );

  const filteredNews = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();

    const list = news.filter((item) => {
      if (q) {
        const haystack = [item?.title, item?.description, item?.source, item?.category]
          .map((v) => safeText(v).toLowerCase())
          .join(' ');
        if (!haystack.includes(q)) return false;
      }

      if (
        selectedCategory !== 'All' &&
        safeText(item?.category).toLowerCase() !== selectedCategory.toLowerCase()
      )
        return false;

      if (
        selectedSource !== 'All' &&
        safeText(item?.source).toLowerCase() !== selectedSource.toLowerCase()
      )
        return false;

      return true;
    });

    const time = (item) => toDate(item?.publishedAt)?.getTime() || 0;
    const sorted = [...list];
    if (sortBy === 'newest') sorted.sort((a, b) => time(b) - time(a));
    if (sortBy === 'oldest') sorted.sort((a, b) => time(a) - time(b));
    return sorted;
  }, [news, debouncedQuery, selectedCategory, selectedSource, sortBy]);

  const hasLead = filteredNews.length > 0 && !debouncedQuery.trim();

  const activeFilterCount =
    (selectedSource !== 'All' ? 1 : 0) + (sortBy !== 'newest' ? 1 : 0);

  const hasAnyFilter =
    activeFilterCount > 0 || selectedCategory !== 'All' || searchQuery.length > 0;

  /* ---------- Filter handlers ---------- */

  const resetFilters = useCallback(() => {
    setSelectedCategory('All');
    setSelectedSource('All');
    setSortBy('newest');
  }, []);

  const clearAll = useCallback(() => {
    setSearchQuery('');
    resetFilters();
  }, [resetFilters]);

  const showAll = useCallback(() => {
    clearAll();
    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, [clearAll]);

  /* ---------- Navigation ---------- */

  const goToRoute = useCallback(
    (names, params) => {
      const list = (Array.isArray(names) ? names : [names]).filter(Boolean);

      const chain = [];
      let cur = navigation;
      while (cur) {
        chain.push(cur);
        cur = cur.getParent?.();
      }

      for (const name of list) {
        for (const nav of chain) {
          const state = nav.getState?.();
          if (!(state?.routeNames || []).includes(name)) continue;

          try {
            const inHistory = (state.routes || []).some((r) => r.name === name);
            if (inHistory && typeof nav.popTo === 'function') {
              nav.popTo(name, params, { merge: true });
            } else if (inHistory) {
              nav.navigate({ name, params, merge: true });
            } else {
              nav.navigate(name, params);
            }
            return true;
          } catch (err) {
            console.warn(`NEWS: navigation to "${name}" failed`, err?.message);
          }
        }
      }

      console.warn(`NEWS: no route found (tried ${list.join(', ')})`);
      return false;
    },
    [navigation]
  );

  const goRoot = useCallback(
    (name, params) => {
      if (!goToRoute(name, params)) {
        (navigation.getParent?.() || navigation).navigate(name, params);
      }
    },
    [goToRoute, navigation]
  );

  const navigateTo = useCallback(
    (key, params) => goToRoute([ROUTES[key], ...(ROUTE_FALLBACKS[key] || [])], params),
    [goToRoute]
  );

  /* Return to an existing screen on a given tab (navKey forces a re-trigger). */
  const goTab = useCallback(
    (routeName, tabKey) => goToRoute(routeName, { initialTab: tabKey, navKey: Date.now() }),
    [goToRoute]
  );

  const goGuestTab = useCallback((tabKey) => goTab(GUEST_ROUTE, tabKey), [goTab]);
  const goHomeTab = useCallback((tabKey) => goTab(HOME_ROUTE, tabKey), [goTab]);

  const goHome = useCallback(() => {
    if (isLoggedIn) goHomeTab('properties');
    else goGuestTab('properties');
  }, [isLoggedIn, goHomeTab, goGuestTab]);

  const openMessages = useCallback(() => navigateTo('chatList'), [navigateTo]);

  const openAddProperty = useCallback(() => {
    if (!canUpload) return;
    navigateTo('addProperty');
  }, [navigateTo, canUpload]);

  const openMyListings = useCallback(() => {
    if (!canUpload) return;
    navigateTo('myListings');
  }, [navigateTo, canUpload]);

  const openClientDashboard = useCallback(() => {
    if (!isClient) return;
    navigateTo('clientDashboard');
  }, [navigateTo, isClient]);

  /* 'account' makes PropertiesList open the real Profile screen. */
  const openProfile = useCallback(() => goHomeTab('account'), [goHomeTab]);

  /* ---------- Actions ---------- */

  const openArticle = useCallback((item) => {
    const url = item?.url;
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      Alert.alert('Article unavailable', 'This article does not have a valid link.');
      return;
    }
    setViewerItem(item);
  }, []);

  const closeViewer = useCallback(() => setViewerItem(null), []);

  const shareArticle = useCallback(async (item) => {
    try {
      await Share.share({
        message: `${safeText(item?.title) || 'Real estate news'}\n${safeText(item?.url)}\n\nFound on Interpark`,
      });
    } catch (err) {
      console.warn('Share failed:', err);
    }
  }, []);

  const saveArticle = useCallback(() => {
    setPromptReason('Log in or create a free account to save articles and read them later.');
  }, []);

  const handleImageError = useCallback((imageUrl) => {
    if (!imageUrl) return;
    setFailedImages((prev) => ({ ...prev, [imageUrl]: true }));
  }, []);

  const openSupport = useCallback(async () => {
    setMenuOpen(false);
    try {
      await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Interpark%20Support`);
    } catch {
      Alert.alert('Unable to open', `Could not open your mail app. Reach us at ${SUPPORT_EMAIL}.`);
    }
  }, []);

  /* Android back closes the drawer first. */
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (menuOpen) {
          setMenuOpen(false);
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [menuOpen])
  );

  /* ---------- List rendering ---------- */

  const renderArticle = useCallback(
    ({ item, index }) => {
      const img = getImage(item);
      return (
        <ArticleCard
          item={item}
          lead={hasLead && index === 0}
          imageFailed={!!(img && failedImages[img])}
          onImageError={handleImageError}
          onOpen={openArticle}
          onShare={shareArticle}
          onSave={isLoggedIn ? undefined : saveArticle}
        />
      );
    },
    [hasLead, failedImages, handleImageError, openArticle, shareArticle, saveArticle, isLoggedIn]
  );

  const keyExtractor = useCallback((item, index) => getArticleKey(item, index), []);

  const renderEmpty = () => {
    if (loading) {
      return (
        <View>
          {[0, 1].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </View>
      );
    }

    if (error && news.length === 0) {
      return (
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIcon, { backgroundColor: C.dangerSoft }]}>
            <Ionicons name="cloud-offline-outline" size={32} color={C.danger} />
          </View>
          <Text style={styles.emptyTitle}>Couldn't load news</Text>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => fetchNews()}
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
          <Ionicons name="newspaper-outline" size={32} color={C.primary} />
        </View>
        <Text style={styles.emptyTitle}>
          {news.length === 0 ? 'No news yet' : 'No matches found'}
        </Text>
        <Text style={styles.emptyText}>
          {news.length === 0
            ? 'Property and market news appears here as it is published. Check back soon.'
            : 'Try a different search or remove a filter.'}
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

  /*
   * Top row (floating, auto-hiding): menu + logo on the left; bell + profile
   * photo on the right for signed-in users, a Log in pill for guests.
   */
  const topRow = (
    <View style={styles.topRow}>
      <View style={styles.topLeft}>
        <MenuButton onPress={() => setMenuOpen(true)} />
        <InterparkLogo />
      </View>
      {isLoggedIn ? (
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
      ) : (
        <TouchableOpacity
          style={styles.loginPill}
          onPress={() => goRoot(LOGIN_ROUTE)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Log in"
        >
          <Ionicons name="log-in-outline" size={17} color="#fff" />
          <Text style={styles.loginPillText}>Log in</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  /*
   * Everything above the cards scrolls with the list. Passed as an element
   * (not a component) so the search field is not remounted on every render.
   */
  const header = (
    <View style={styles.homeHeader}>
      {hasCover ? <GreetingCover uri={cover.coverUri} onError={cover.onImageError} /> : null}

      <Text
        style={[styles.homeHeading, hasCover && styles.onCoverText]}
        accessibilityRole="header"
        numberOfLines={1}
      >
        {isLoggedIn ? `${getGreeting()}, ${firstName}` : getGreeting()}
      </Text>
      <TouchableOpacity
        style={styles.locationChip}
        onPress={() => setIsFilterVisible(true)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Property and market updates. Open filters"
      >
        <Ionicons name="newspaper" size={15} color={hasCover ? '#fff' : C.primary} />
        <Text style={[styles.locationText, hasCover && styles.onCoverText]} numberOfLines={1}>
          Property & market updates
        </Text>
        <Ionicons
          name="chevron-down"
          size={14}
          color={hasCover ? 'rgba(255,255,255,0.85)' : C.muted}
        />
      </TouchableOpacity>

      {/* Search + filter */}
      <View style={styles.searchRow}>
        <View style={[styles.searchField, SHADOW_SOFT]}>
          <Ionicons name="search" size={20} color={C.ink} />
          <TextInput
            ref={searchInputRef}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search news by title or source"
            placeholderTextColor={C.muted}
            style={styles.searchInput}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
            autoCorrect={false}
            accessibilityLabel="Search news"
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

      {/* Section title */}
      <View style={styles.sectionRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>
            {hasAnyFilter ? 'Matching stories' : 'Latest stories'}
          </Text>
          {!loading ? (
            <Text style={styles.sectionSub}>
              {filteredNews.length} {filteredNews.length === 1 ? 'article' : 'articles'}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          style={styles.viewAllBtn}
          onPress={showAll}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="View all stories"
        >
          <Text style={styles.viewAllText}>View All</Text>
          <Ionicons name="arrow-forward" size={15} color={C.primary} />
        </TouchableOpacity>
      </View>

      {/* Category chips */}
      <CategoryRow options={CATEGORIES} selected={selectedCategory} onSelect={setSelectedCategory} />
    </View>
  );

  /* ---------- Bottom tab bar ---------- */
  /*
   *   House hunters    : Explore | Search | News | Dashboard
   *   Agents/landlords : Explore | News | + | Favorites | Dashboard
   *   Guests           : Explore | News | About | Professional
   */

  const scrollToTop = useCallback(() => {
    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    setTabsHidden(false);
  }, [setTabsHidden]);

  /* Search tab: stay on News, jump to the top and focus the news search field. */
  const focusSearch = useCallback(() => {
    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    setTabsHidden(false);
    setTimeout(() => searchInputRef.current?.focus(), 150);
  }, [setTabsHidden]);

  const TABS = isLoggedIn
    ? [
        { key: 'properties', label: 'Explore', icon: 'home', iconOff: 'home-outline', onPress: () => goHomeTab('properties') },
        isClient
          ? { key: 'search', label: 'Search', icon: 'search', iconOff: 'search-outline', onPress: focusSearch }
          : null,
        { key: 'news', label: 'News', icon: 'newspaper', iconOff: 'newspaper-outline', onPress: scrollToTop },
        canUpload
          ? { key: 'addProperty', label: 'Add property', icon: 'add', iconOff: 'add', center: true, onPress: openAddProperty }
          : null,
        !isClient
          ? { key: 'favorites', label: 'Favorites', icon: 'heart', iconOff: 'heart-outline', onPress: () => goHomeTab('favorites') }
          : null,
        { key: 'dashboard', label: 'Dashboard', icon: 'grid', iconOff: 'grid-outline', onPress: isClient ? openClientDashboard : openMyListings },
      ].filter(Boolean)
    : [
        { key: 'properties', label: 'Explore', icon: 'home', iconOff: 'home-outline', onPress: () => goGuestTab('properties') },
        { key: 'news', label: 'News', icon: 'newspaper', iconOff: 'newspaper-outline', onPress: scrollToTop },
        { key: 'about', label: 'About', icon: 'information-circle', iconOff: 'information-circle-outline', onPress: () => goGuestTab('about') },
        { key: 'beAgent', label: 'Professional', icon: 'briefcase', iconOff: 'briefcase-outline', onPress: () => goGuestTab('beAgent') },
      ];

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      <View style={styles.content}>
        <FlatList
          ref={listRef}
          data={loading ? [] : filteredNews}
          keyExtractor={keyExtractor}
          renderItem={renderArticle}
          ListHeaderComponent={header}
          ListEmptyComponent={renderEmpty}
          // paddingTop reserves room for the floating top bar.
          contentContainerStyle={{ paddingTop: topBarHeight, paddingBottom: listBottomPad }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onScroll={handleScroll}
          scrollEventThrottle={16}
          refreshing={refreshing}
          onRefresh={() => fetchNews(true)}
          // Android: keeps the pull-to-refresh spinner below the top bar.
          progressViewOffset={topBarHeight}
          initialNumToRender={3}
          windowSize={7}
        />
      </View>

      {/* Floating top bar: slides up on scroll down, returns on scroll up. */}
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

      {/* Bottom tabs. News is the active tab. */}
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

            const active = tab.key === 'search' ? searchFocused : tab.key === 'news' && !searchFocused;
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

      <ArticleViewer item={viewerItem} onClose={closeViewer} onShare={shareArticle} />

      <FilterSheet
        visible={isFilterVisible}
        onClose={() => setIsFilterVisible(false)}
        onReset={resetFilters}
        categories={CATEGORIES}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        sources={sources}
        selectedSource={selectedSource}
        setSelectedSource={setSelectedSource}
        sortBy={sortBy}
        setSortBy={setSortBy}
        resultCount={filteredNews.length}
      />

      {isLoggedIn ? (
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
      ) : null}

      <SignInPrompt
        visible={!!promptReason}
        reason={promptReason}
        onClose={() => setPromptReason('')}
        onLogin={() => {
          setPromptReason('');
          goRoot(LOGIN_ROUTE);
        }}
        onRegister={() => {
          setPromptReason('');
          goRoot(REGISTER_ROUTE);
        }}
      />

      <MenuDrawer
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        isLoggedIn={isLoggedIn}
        displayName={displayName}
        roleLabel={roleLabel}
        avatarUri={avatarUri}
        hasAnyFilter={hasAnyFilter}
        unreadCount={totalUnread}
        canUpload={canUpload}
        footerLabel={
          isLoggedIn ? `Interpark${roleText ? ` · ${roleText}` : ''}` : 'Interpark · Guest mode'
        }
        onGoProfile={() => {
          setMenuOpen(false);
          openProfile();
        }}
        onGoMyListings={() => {
          setMenuOpen(false);
          openMyListings();
        }}
        onGoMessages={() => {
          setMenuOpen(false);
          openMessages();
        }}
        onGoExplore={() => {
          setMenuOpen(false);
          goHome();
        }}
        onRefresh={() => {
          setMenuOpen(false);
          fetchNews(true);
        }}
        onClearFilters={() => {
          setMenuOpen(false);
          clearAll();
        }}
        onGoAbout={() => {
          setMenuOpen(false);
          if (isLoggedIn) goHomeTab('about');
          else goGuestTab('about');
        }}
        onGoLogin={() => {
          setMenuOpen(false);
          goRoot(LOGIN_ROUTE);
        }}
        onGoRegister={() => {
          setMenuOpen(false);
          goRoot(REGISTER_ROUTE);
        }}
        onGoProfessional={() => {
          setMenuOpen(false);
          goGuestTab('beAgent');
        }}
        onSupport={openSupport}
      />
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { flex: 1, backgroundColor: C.bg },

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

  headerIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Badges */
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
  guestMark: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.primarySoft,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Header (scrolls with the list) */
  homeHeader: { paddingHorizontal: LIST_PADDING },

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

  /* Floating, auto-hiding top bar */
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: LIST_PADDING,
    backgroundColor: C.bg,
    zIndex: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  topLeft: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2 },

  loginPill: {
    height: 38,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.pill,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  loginPillText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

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

  /* Hamburger */
  menuBtn: {
    width: 30,
    height: 30,
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 5,
  },
  menuBar: { width: 26, height: 3.5, borderRadius: 2, backgroundColor: '#0B0B0B' },

  homeHeading: {
    marginTop: SPACE.xl,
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

  /* Category chips */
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

  /* Bottom tabs */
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

  /* Article card (same shell as the PropertiesList card) */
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

  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.sm,
  },
  fbAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fbAvatarText: { fontSize: 16, fontWeight: '800', color: C.primary, fontFamily: SERIF },
  postHeaderText: { flex: 1, marginLeft: SPACE.sm + 2 },
  postAuthor: { fontSize: 14.5, fontWeight: '700', color: C.ink },
  postMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2, gap: 6 },
  postMeta: { flexShrink: 1, fontSize: 12.5, color: C.muted, fontWeight: '500' },
  headerAction: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: R.pill,
  },
  tagTop: { backgroundColor: C.goldSoft },
  tagNew: { backgroundColor: C.successSoft },
  tagText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 },

  postText: { paddingHorizontal: SPACE.md, paddingBottom: SPACE.md },
  title: {
    fontFamily: SERIF,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: 0.1,
    color: C.ink,
  },
  titleLead: { fontSize: 20, lineHeight: 28 },
  description: { marginTop: SPACE.sm, ...TYPE.body, fontSize: 14, lineHeight: 21, color: C.body },

  media: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#DCE4E3', overflow: 'hidden' },
  mediaLead: { aspectRatio: 16 / 10 },
  mediaImage: { width: '100%', height: '100%' },

  linkStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm + 2,
    backgroundColor: C.bg,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  linkHost: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.5, color: C.muted },
  linkCta: { marginTop: 2, fontSize: 14, fontWeight: '700', color: C.ink },
  linkArrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkArrowDisabled: { opacity: 0.45 },

  actionBar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line },
  actionBtn: {
    flex: 1,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  actionBtnDisabled: { opacity: 0.45 },
  actionBtnText: { fontSize: 12.5, fontWeight: '700', color: C.body },

  /* States */
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl + LIST_PADDING,
    paddingVertical: SPACE.xxxl,
  },
  viewerFailed: { flex: 1 },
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
  skeletonAvatar: { width: 38, height: 38, borderRadius: 19 },
  skeletonName: { width: 130, height: 14, marginBottom: 6 },
  skeletonMeta: { width: 90, height: 11 },
  skeletonTitle: { width: '90%', height: 18, marginBottom: SPACE.sm },
  skeletonLine: { width: '100%', height: 13, marginBottom: SPACE.sm },
  skeletonLineShort: { width: '60%', height: 13 },
  skeletonMedia: { width: '100%', aspectRatio: 16 / 9, borderRadius: 0 },
  skeletonStrip: { height: 62, borderRadius: 0 },

  /* In-app article viewer */
  viewer: { flex: 1, backgroundColor: C.surface },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
    backgroundColor: C.primary,
  },
  viewerTitleBlock: { flex: 1, marginHorizontal: SPACE.xs },
  viewerSource: { fontSize: 15, fontWeight: '800', color: '#fff', fontFamily: SERIF },
  viewerHostRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  viewerHost: { flexShrink: 1, fontSize: 11.5, fontWeight: '500', color: 'rgba(255,255,255,0.82)' },
  viewerProgressTrack: { height: 3, backgroundColor: C.primaryDark },
  viewerProgressBar: { height: 3, backgroundColor: C.accent },
  viewerBody: { flex: 1, backgroundColor: C.surface },
  viewerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    backgroundColor: C.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.line,
  },
  viewerBarButton: {
    width: 48,
    height: 44,
    borderRadius: R.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerBarButtonOff: { opacity: 0.3 },

  /* Sheets (filter + notifications) */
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

  /* Sign-in prompt */
  promptOverlay: {
    flex: 1,
    backgroundColor: C.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE.xxl + 4,
  },
  prompt: {
    alignSelf: 'stretch',
    padding: SPACE.xxl,
    borderRadius: R.xl,
    backgroundColor: C.surface,
    alignItems: 'center',
  },
  promptIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptTitle: { marginTop: SPACE.lg, ...TYPE.h1, fontSize: 19, color: C.ink },
  promptText: { marginTop: SPACE.sm, textAlign: 'center', fontSize: 14, lineHeight: 21, color: C.body },
  promptPrimary: {
    marginTop: SPACE.xl + 2,
    alignSelf: 'stretch',
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  promptSecondary: {
    marginTop: SPACE.sm + 2,
    alignSelf: 'stretch',
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptSecondaryText: { color: C.primary, fontSize: 14.5, fontWeight: '700' },
  promptDismiss: { fontSize: 13.5, fontWeight: '600', color: C.muted },
});
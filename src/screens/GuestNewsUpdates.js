import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Alert,
  Animated,
  Easing,
  FlatList,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Install once:  npx expo install react-native-webview
import { WebView } from 'react-native-webview';
import { API_BASE_URL } from '../config/api';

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

const GUEST_ROUTE = 'GuestMode';

/* Text shown beside the pin at the top (same as GuestMode). */
const HOME_LOCATION = 'Nairobi, Kenya';
const LOGIN_ROUTE = 'Login';
const REGISTER_ROUTE = 'Register';

const LIST_PADDING = 20;

const CARD_GAP = 12;

/*
 * Auto-hiding bottom tab bar (same metrics as PropertiesList).
 */
const TAB_ITEM_HEIGHT = 56;
const TAB_TOP_PAD = 8;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;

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

/*
 * Image URL for an article, or '' when there is no usable photo.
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

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

const SectionLabel = ({ children }) => (
  <Text style={styles.sectionLabel}>{children}</Text>
);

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

/* Category tabs: "All" is shown, and the selected one is highlighted. */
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
          onPress={() => onSelect(opt)}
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

/* Mirrors the article card: header, headline, photo, link strip. */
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
|
| Same card shell as the PropertiesList cards: rounded, hairline border,
| soft shadow, inset by LIST_PADDING. The outer view carries the shadow; the
| inner view clips the photo.
|
|   1. Header  : source avatar, source name, "time . CATEGORY", tags
|   2. Text    : serif headline + short summary
|   3. Photo   : 16:9, fades in when loaded (omitted when there is none)
|   4. Link bar: website name + "Read the full story"
|   5. Actions : Read | Save (guests) | Share
|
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
        {/* ---------- Header ---------- */}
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

        {/* ---------- Headline + summary ---------- */}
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

        {/* ---------- Photo ---------- */}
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

        {/* ---------- Link strip ---------- */}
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

        {/* ---------- Action bar ---------- */}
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
    <Modal
      visible={!!item}
      animationType="slide"
      onRequestClose={handleBack}
      statusBarTranslucent
    >
      {item ? (
        <View style={styles.viewer}>
          {/* Header */}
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

          {/* Loading bar */}
          <View style={styles.viewerProgressTrack}>
            {loading && !failed ? (
              <View
                style={[styles.viewerProgressBar, { width: `${Math.max(progress, 0.06) * 100}%` }]}
              />
            ) : null}
          </View>

          {/* Page */}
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

          {/* Bottom controls */}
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
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function GuestNewsUpdates() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  /*
   * The tab bar floats over the bottom of the screen so it can slide away
   * without leaving a gap. The list reserves its height at the bottom.
   */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  const listBottomPad = SPACE.xxl + tabBarHeight;

  const [news, setNews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [failedImages, setFailedImages] = useState({});

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedSource, setSelectedSource] = useState('All');
  const [sortBy, setSortBy] = useState('newest');

  const [isFilterVisible, setIsFilterVisible] = useState(false);
  const [promptReason, setPromptReason] = useState('');
  const [viewerItem, setViewerItem] = useState(null);

  const listRef = useRef(null);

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
      console.error('GUEST NEWS: fetch failed', err);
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
      ...Array.from(
        new Set(news.map((n) => safeText(n?.source).trim()).filter(Boolean))
      ),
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

  /* The first article becomes the "Top story" when nothing is being searched. */
  const hasLead = filteredNews.length > 0 && !debouncedQuery.trim();

  /* Filters inside the sheet (the category tabs are visible, so not counted). */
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

  /* "View all": drop every search and filter and return to the top. */
  const showAll = useCallback(() => {
    clearAll();
    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, [clearAll]);

  /* ---------- Navigation ---------- */

  /*
   * Finds the first navigator (this one, then its parents) that knows the
   * route name. If the route is already in that navigator's stack it pops
   * back to it, otherwise it navigates to it.
   */
  const goToRoute = useCallback(
    (name, params) => {
      const chain = [];
      let cur = navigation;
      while (cur) {
        chain.push(cur);
        cur = cur.getParent?.();
      }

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
          console.warn(`GUEST NEWS: navigation to "${name}" failed`, err?.message);
        }
      }

      console.warn(`GUEST NEWS: no route found for "${name}"`);
      return false;
    },
    [navigation]
  );

  /* Login / Register and other root-level screens. */
  const goRoot = useCallback(
    (name, params) => {
      if (!goToRoute(name, params)) {
        (navigation.getParent?.() || navigation).navigate(name, params);
      }
    },
    [goToRoute, navigation]
  );

  /*
   * Return to GuestMode on a given tab. `navKey` changes on every press so
   * GuestMode reacts even when the same tab is requested twice.
   */
  const goGuestTab = useCallback(
    (tabKey) => goToRoute(GUEST_ROUTE, { initialTab: tabKey, navKey: Date.now() }),
    [goToRoute]
  );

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
          onSave={saveArticle}
        />
      );
    },
    [hasLead, failedImages, handleImageError, openArticle, shareArticle, saveArticle]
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

  /* Opens / closes the news search. Closing also clears the text. */
  const toggleSearch = useCallback(() => {
    if (searchOpen) {
      setSearchQuery('');
      Keyboard.dismiss();
    }
    setSearchOpen(!searchOpen);
  }, [searchOpen]);

  /* ---------- Header (scrolls with the list) ---------- */
  /*
   * Passed to the list as an element (not a component function) so the search
   * field is not remounted on every render, which would drop keyboard focus.
   */
  const header = (
    <View style={styles.homeHeader}>
      {/* Location + actions (same top row as GuestMode) */}
      <View style={[styles.topRow, { paddingTop: insets.top + SPACE.md }]}>
        <TouchableOpacity
          style={styles.locationBtn}
          onPress={() => setIsFilterVisible(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`Location ${HOME_LOCATION}. Open filters`}
        >
          <Ionicons name="location" size={22} color={C.ink} />
          <Text style={styles.locationBtnText} numberOfLines={1}>
            {HOME_LOCATION}
          </Text>
          <Ionicons name="chevron-down" size={16} color={C.ink} />
        </TouchableOpacity>

        <View style={styles.topActions}>
          <TouchableOpacity
            style={[styles.roundBtn, SHADOW_SOFT]}
            onPress={() => goRoot(LOGIN_ROUTE)}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Log in"
          >
            <Ionicons name="person-outline" size={21} color={C.ink} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Heading */}
      <View style={styles.headingRow}>
        <Text style={styles.homeHeading} accessibilityRole="header">
          Updates
        </Text>
        <TouchableOpacity
          style={[styles.roundBtn, SHADOW_SOFT]}
          onPress={toggleSearch}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? 'Close news search' : 'Search news'}
          accessibilityState={{ expanded: searchOpen }}
        >
          <Ionicons name={searchOpen ? 'close' : 'search'} size={21} color={C.ink} />
        </TouchableOpacity>
      </View>
      <Text style={styles.homeSubheading}>Property and market updates across Kenya</Text>

      {/* News search: opens from the round button beside the heading */}
      {searchOpen ? (
        <View style={styles.searchRow}>
          <View style={[styles.searchField, SHADOW_SOFT]}>
            <Ionicons name="search" size={20} color={C.ink} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search news by title or source"
              placeholderTextColor={C.muted}
              style={styles.searchInput}
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
              autoCorrect={false}
              autoFocus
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
        </View>
      ) : null}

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

      {/* Category tabs */}
      <CategoryRow
        options={CATEGORIES}
        selected={selectedCategory}
        onSelect={setSelectedCategory}
      />
    </View>
  );

  /* ---------- Bottom tab bar ---------- */
  /*
   * Same bar as GuestMode: Home | Updates | Professional.
   * Updates is the active tab; tapping it scrolls the list to the top.
   * Search is the round button beside the heading (searches the news).
   */

  const scrollToTop = useCallback(() => {
    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
    setTabsHidden(false);
  }, [setTabsHidden]);

  const TABS = [
    { key: 'properties', label: 'Home', icon: 'home', iconOff: 'home-outline', onPress: () => goGuestTab('properties') },
    { key: 'news', label: 'Updates', icon: 'newspaper', iconOff: 'newspaper-outline', onPress: scrollToTop },
    { key: 'beAgent', label: 'Professional', icon: 'briefcase', iconOff: 'briefcase-outline', onPress: () => goGuestTab('beAgent') },
  ];

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      {/* Light screen, so dark status-bar icons. Translucent, so the page
          background extends behind the clock and battery icons. */}
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      <View style={styles.content}>
        <FlatList
          ref={listRef}
          data={loading ? [] : filteredNews}
          keyExtractor={keyExtractor}
          renderItem={renderArticle}
          ListHeaderComponent={header}
          ListEmptyComponent={renderEmpty}
          contentContainerStyle={{ paddingBottom: listBottomPad }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onScroll={handleScroll}
          scrollEventThrottle={16}
          refreshing={refreshing}
          onRefresh={() => fetchNews(true)}
          initialNumToRender={3}
          windowSize={7}
        />
      </View>

      {/* Bottom tabs: white bar, active tab turns brand teal. Slides away on
          scroll down and returns on scroll up. */}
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
            const active = tab.key === 'news';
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
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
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

  /* Round icon buttons (settings) */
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

  /* Header icon buttons (used by the article viewer) */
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
  fabBadge: { top: -2, right: -2 },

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

  /* Header (scrolls with the list) */
  homeHeader: { paddingHorizontal: LIST_PADDING },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  locationBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42 },
  locationBtnText: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: C.ink },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2 },

  headingRow: {
    marginTop: SPACE.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.md,
  },
  homeHeading: {
    flex: 1,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: C.ink,
  },
  homeSubheading: { marginTop: SPACE.xs + 2, fontSize: 15.5, lineHeight: 22, color: C.body },

  /* Search + filter */
  searchRow: { marginTop: SPACE.xl, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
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

  /* Category tabs. flexGrow:0 stops the horizontal ScrollView from
     stretching to fill the screen height. The negative margin lets the chips
     scroll edge to edge past the header padding. */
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

  /* Settings dropdown */
  settingsOverlay: { flex: 1, backgroundColor: 'rgba(10,45,54,0.35)' },
  settingsAnchor: { alignItems: 'flex-end', paddingHorizontal: SPACE.lg },
  settingsPanel: {
    marginTop: SPACE.sm,
    width: 268,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    paddingVertical: SPACE.sm + 2,
    paddingHorizontal: SPACE.sm,
  },
  settingsPanelTitle: {
    ...TYPE.label,
    letterSpacing: 0.8,
    color: C.muted,
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.xs,
    paddingBottom: SPACE.sm,
  },
  settingsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 46,
    paddingHorizontal: SPACE.sm,
    borderRadius: R.sm,
  },
  settingsIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsItemDisabled: { opacity: 0.5 },
  settingsItemText: { flex: 1, fontSize: 14, fontWeight: '600', color: C.ink },
  settingsItemTextDisabled: { color: C.muted },
  settingsDivider: { height: 1, backgroundColor: C.line, marginVertical: SPACE.sm, marginHorizontal: SPACE.md },
  settingsFooterText: { ...TYPE.label, fontWeight: '500', color: C.muted, paddingHorizontal: SPACE.md, paddingBottom: SPACE.xs },

  /* Bottom tabs: white bar with rounded top, active tab turns brand teal. */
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

  /* ------------------------------------------------------------------
     ARTICLE CARD (same shell as the PropertiesList card)
     postShadow carries the shadow, post clips the content.
     ------------------------------------------------------------------ */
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

  /* Header */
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
  headerAction: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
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

  /* Headline + summary */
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

  /* Photo */
  media: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#DCE4E3', overflow: 'hidden' },
  mediaLead: { aspectRatio: 16 / 10 },
  mediaImage: { width: '100%', height: '100%' },

  /* Link strip (same look as the agent footer row on PropertiesList) */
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

  /* Action bar */
  actionBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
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
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink, textAlign: 'center' },
  emptyText: { marginTop: SPACE.sm, textAlign: 'center', ...TYPE.body, color: C.body },
  emptyButton: { marginTop: SPACE.xl, paddingHorizontal: SPACE.xl + 2, height: 46, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  /* Skeleton (mirrors the card layout) */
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

  /* Filter sheet */
  sheetOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end' },
  sheet: {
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
  chipRow: { gap: SPACE.sm, paddingRight: SPACE.sm },
  chip: { height: 36, paddingHorizontal: SPACE.md + 3, borderRadius: R.pill, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: C.body },
  chipTextActive: { color: '#fff' },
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
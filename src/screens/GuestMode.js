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
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';

import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fetchPropertiesPage } from '../services/propertiesApi';
import { getLocationLabel } from '../utils/location';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS
|--------------------------------------------------------------------------
|
| NOTE: move C / R / SPACE / SERIF / TYPE / SHADOW / SHADOW_SOFT into a single
| `src/theme.js` and import it from every screen so the brand stays in sync.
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

const PROPERTIES_PAGE_SIZE = 50;

// Side padding for the whole home screen (header, banner and the card grid).
const LIST_PADDING = 20;

// Gap between the two columns of property cards.
const GRID_GAP = 14;

// Height of the photo on each grid card.
const CARD_IMAGE_HEIGHT = 128;

// Account / professional tab padding.
const CENTER_TAB_PADDING = SPACE.xxl + 6;

const TAB_ITEM_HEIGHT = 56;
const TAB_TOP_PAD = 8;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;

// Height of the logo / login row. The top bar auto-hides on scroll together
// with the bottom tab bar.
const TOP_ROW_HEIGHT = 42;

// Banner slideshow
const BANNER_SLIDE_MS = 4500; // time each photo stays on screen
const BANNER_FADE_MS = 900; // crossfade duration
const BANNER_MAX_SLIDES = 6; // max photos in the slideshow
const BANNER_ZOOM = 1.08; // slow "Ken Burns" zoom on the visible photo

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const SUPPORT_EMAIL = 'support@interparkenterprises.co.ke';

/* Name of the News screen as registered in your navigator. */
const NEWS_ROUTE = 'NewsUpdates';

/* Text shown beside the pin under the heading on the home screen. */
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

/*
 * Bottom tab bar. "Home" and "Professional" switch the in-screen content.
 * "News" opens the News & updates screen.
 * Search is the round button beside the heading on the home screen.
 * Account is reached from the button at the top of the home screen.
 * About and News are reached from the settings menu.
 */
const TABS = [
  { key: 'properties', label: 'Home', icon: 'home', iconOff: 'home-outline' },
  { key: 'news', label: 'Updates', icon: 'newspaper', iconOff: 'newspaper-outline' },
  { key: 'beAgent', label: 'Professional', icon: 'briefcase', iconOff: 'briefcase-outline' },
];

/* In-screen tab keys that may be requested through route params. */
const CONTENT_TAB_KEYS = ['properties', 'search', 'about', 'beAgent', 'login'];

/* Titles for the sub-header shown on the non-home tabs. */
const TAB_TITLES = {
  about: 'About Interpark',
  beAgent: 'Professional mode',
  login: 'Account',
};

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const safeText = (value) =>
  value === null || value === undefined ? '' : String(value);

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

/* Number of users who favorited a listing (maintained by the backend). */
const getLikesCount = (item) => Math.max(0, Number(item?.likesCount) || 0);

const parsePrice = (price) => {
  if (price === null || price === undefined) return 0;

  if (typeof price === 'object') {
    return (
      Number(price.$numberDouble ?? price.$numberInt ?? price.value ?? 0) || 0
    );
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
  if (/^https?:\/\//i.test(value)) return value;

  return `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
};

const getImageUrls = (property) =>
  Array.isArray(property?.images)
    ? property.images.map(getImageUrl).filter(Boolean)
    : [];

/* Firestore Timestamp | ISO string | millis  ->  Date | null */
const toDate = (value) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const isNewListing = (date) =>
  !!date && Date.now() - date.getTime() < 7 * 24 * 60 * 60 * 1000;

const isRent = (item) => /rent|lease/i.test(safeText(item?.purpose));

const formatAmount = (amount) => {
  try {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(
      amount
    );
  } catch {
    return String(Math.round(amount));
  }
};

/* 18500000 -> '18.5M', 1200000000 -> '1.2B', 75000 -> '75,000' */
const formatCompactAmount = (amount) => {
  if (amount >= 1e9) return `${+(amount / 1e9).toFixed(2)}B`;
  if (amount >= 1e6) return `${+(amount / 1e6).toFixed(2)}M`;
  return formatAmount(amount);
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

/* Short price for the compact grid cards ("KSh 18.5M"). */
const getCardPriceLabel = (item) => {
  if (!hasPrice(item)) return 'Price on request';
  const code = normCurrency(item?.currency);
  const symbol = CURRENCY_SYMBOLS[code] || code;
  return `${symbol} ${formatCompactAmount(parsePrice(item?.price))}`;
};

const getUniqueValues = (properties, field) => [
  'All',
  ...Array.from(
    new Set(
      properties
        .map((item) => safeText(item?.[field]).trim())
        .filter(Boolean)
    )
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
});

/*
 * The four quick tiles under the heading. Each one narrows the list;
 * tapping the active tile again clears it. Matching is loose on purpose so
 * it works with however listings were typed ("For Sale", "Plot", "Office"...).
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

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

/*
 * Interpark wordmark: bold black "INTER" next to "PARK" in a teal frame
 * (same as PropertiesList). Built from text and borders, so it needs no image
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
          <Text style={[styles.chipText, active && styles.chipTextActive]}>
            {label}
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
    <Ionicons name={icon} size={27} color={active ? C.primary : C.ink} />
    <Text
      style={[styles.tileText, active && styles.tileTextActive]}
      numberOfLines={1}
      adjustsFontSizeToFit
    >
      {label}
    </Text>
  </TouchableOpacity>
);

/*
 * Photo banner under the tiles. The background auto-cycles through property
 * photos with a smooth crossfade and a slow zoom. A dark brand-blue panel on
 * the left keeps the white text readable over any photo.
 *
 *  - Runs on the native driver (opacity + scale only), so it stays smooth
 *    while the list scrolls.
 *  - Pauses when the screen loses focus or the app goes to the background.
 *  - Prefetches every photo so a slide never pops in half-loaded.
 *  - With a single photo it shows a static image; with none, the brand panel.
 */
const HeroBanner = ({ images, onPress }) => {
  const slides = useMemo(
    () => (images || []).slice(0, BANNER_MAX_SLIDES),
    [images]
  );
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
    const sub = AppState.addEventListener('change', (state) =>
      setAppActive(state === 'active')
    );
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
            style={[
              StyleSheet.absoluteFill,
              { opacity: fades[i], transform: [{ scale: scales[i] }] },
            ]}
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
              <View
                key={uri}
                style={[styles.bannerDot, i === index && styles.bannerDotActive]}
              />
            ))}
          </View>
        ) : null}

        <View style={styles.bannerArrow}>
          <Ionicons name="arrow-forward" size={20} color={C.primary} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

/* Header for the About tab. */
const SubHeader = ({ title, topInset, onBack, onSettings }) => (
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
    <TouchableOpacity
      style={[styles.roundBtn, SHADOW_SOFT]}
      onPress={onSettings}
      activeOpacity={0.8}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Settings"
    >
      <Ionicons name="settings-outline" size={20} color={C.ink} />
    </TouchableOpacity>
  </View>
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

/* Mirrors the grid card: photo, title, location, price. */
const SkeletonGrid = ({ cardWidth }) => (
  <View style={styles.skeletonGrid}>
    {[0, 1, 2, 3].map((i) => (
      <View key={i} style={[styles.homeCardShadow, { width: cardWidth }]}>
        <View style={styles.homeCard}>
          <Shimmer style={styles.skeletonMedia} />
          <View style={styles.homeBody}>
            <Shimmer style={styles.skeletonTitle} />
            <Shimmer style={styles.skeletonLoc} />
            <Shimmer style={styles.skeletonPrice} />
          </View>
        </View>
      </View>
    ))}
  </View>
);

/*
|--------------------------------------------------------------------------
| HOME GRID CARD
|--------------------------------------------------------------------------
*/

const HomeCard = memo(function HomeCard({ item, width, onOpen, onLike }) {
  const image = getImageUrls(item)[0];
  const facts = getFacts(item);
  const rent = isRent(item);
  const priced = hasPrice(item);
  const title = safeText(item?.title) || 'Untitled property';
  const location = getLocationLabel(item);
  const likes = getLikesCount(item);
  const isNew = isNewListing(toDate(item?.createdAt));

  const specs = [
    facts.beds && { icon: 'bed-outline', label: String(facts.beds) },
    facts.baths && { icon: 'water-outline', label: String(facts.baths) },
    facts.area && { icon: 'resize-outline', label: `${formatAmount(facts.area)} ${facts.areaUnit}` },
  ].filter(Boolean);

  return (
    <View style={[styles.homeCardShadow, SHADOW_SOFT, { width }]}>
      <TouchableOpacity
        style={styles.homeCard}
        activeOpacity={0.92}
        onPress={() => onOpen(item)}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${getPriceLabel(item)}${location ? `, ${location}` : ''}`}
      >
        <View style={styles.homeMedia}>
          {image ? (
            <Image source={{ uri: image }} style={styles.homeImage} resizeMode="cover" />
          ) : (
            <View style={[styles.homeImage, styles.homeImageEmpty]}>
              <Ionicons name="image-outline" size={28} color={C.muted} />
            </View>
          )}

          {item?.featured ? (
            <View style={[styles.homeBadge, styles.homeBadgeGold]} pointerEvents="none">
              <Ionicons name="star" size={9} color="#fff" />
              <Text style={styles.homeBadgeText}>Featured</Text>
            </View>
          ) : isNew ? (
            <View style={styles.homeBadge} pointerEvents="none">
              <Text style={styles.homeBadgeText}>New</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.heartBtn, likes > 0 && styles.heartBtnWithCount]}
            onPress={onLike}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`${likes} ${likes === 1 ? 'like' : 'likes'}. Sign in to save ${title}`}
          >
            <Ionicons name="heart-outline" size={18} color={C.ink} />
            {likes > 0 ? <Text style={styles.heartCount}>{likes}</Text> : null}
          </TouchableOpacity>
        </View>

        <View style={styles.homeBody}>
          <Text style={styles.homeTitle} numberOfLines={1}>
            {title}
          </Text>

          <View style={styles.homeLocationRow}>
            <Ionicons name="location" size={13} color={C.muted} />
            <Text style={styles.homeLocation} numberOfLines={1}>
              {location || 'Location unavailable'}
            </Text>
          </View>

          <Text style={[styles.homePrice, !priced && styles.homePriceOnRequest]} numberOfLines={1}>
            {getCardPriceLabel(item)}
            {rent && priced ? <Text style={styles.homePriceUnit}>/mo</Text> : null}
          </Text>

          {specs.length > 0 ? (
            <View style={styles.homeSpecs}>
              {specs.map((s) => (
                <View key={s.icon} style={styles.homeSpec}>
                  <Ionicons name={s.icon} size={15} color={C.body} />
                  <Text style={styles.homeSpecText} numberOfLines={1}>
                    {s.label}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    </View>
  );
});

/*
|--------------------------------------------------------------------------
| FILTER & SORT SHEET
|--------------------------------------------------------------------------
|
| The price slider only works within ONE currency (KES prices and USD prices
| cannot share a scale), so it is shown once a currency is picked.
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
  const step = Math.max(
    1,
    Math.round((availablePriceRange.max - availablePriceRange.min) / 200)
  );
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
                Choose a currency above to filter by price. Prices in different currencies can't
                share one scale.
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
| SIGN-IN PROMPT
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
          accessibilityLabel="Log in"
        >
          <Text style={styles.promptPrimaryText}>Log in</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.promptSecondary}
          onPress={onRegister}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Create an account"
        >
          <Text style={styles.promptSecondaryText}>Create an account</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onClose}
          style={{ marginTop: SPACE.md }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Not now"
        >
          <Text style={styles.promptDismiss}>Not now</Text>
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
);

/*
|--------------------------------------------------------------------------
| SETTINGS DROPDOWN
|--------------------------------------------------------------------------
*/

const SettingsDropdown = ({
  visible,
  onClose,
  onRefresh,
  onClearFilters,
  onGoAbout,
  onGoProfessional,
  onGoAccount,
  onGoNews,
  onSupport,
  hasAnyFilter,
}) => {
  const insets = useSafeAreaInsets();

  const items = [
    {
      key: 'refresh',
      icon: 'refresh-outline',
      label: 'Refresh listings',
      a11y: 'Refresh listings',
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
    {
      key: 'account',
      icon: 'person-circle-outline',
      label: 'Log in / Sign up',
      a11y: 'Log in or sign up',
      color: C.success,
      soft: C.successSoft,
      onPress: onGoAccount,
    },
    {
      key: 'news',
      icon: 'newspaper-outline',
      label: 'News & updates',
      a11y: 'News and updates',
      color: C.primary,
      soft: C.primarySoft,
      onPress: onGoNews,
    },
    {
      key: 'pro',
      icon: 'briefcase-outline',
      label: 'Professional mode',
      a11y: 'Switch to professional mode',
      color: C.goldDark,
      soft: C.goldSoft,
      onPress: onGoProfessional,
    },
    {
      key: 'about',
      icon: 'information-circle-outline',
      label: 'About Interpark',
      a11y: 'About Interpark',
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
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <TouchableOpacity
        style={styles.settingsOverlay}
        activeOpacity={1}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close settings"
      >
        <View
          style={[styles.settingsAnchor, { paddingTop: insets.top + SPACE.xxxl + SPACE.md }]}
          pointerEvents="box-none"
        >
          <TouchableOpacity activeOpacity={1} style={[styles.settingsPanel, SHADOW]}>
            <Text style={styles.settingsPanelTitle}>SETTINGS</Text>

            {items.map((it) => (
              <TouchableOpacity
                key={it.key}
                style={[styles.settingsItem, it.disabled && styles.settingsItemDisabled]}
                onPress={it.onPress}
                activeOpacity={0.75}
                disabled={it.disabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!it.disabled }}
                accessibilityLabel={it.a11y}
              >
                <View
                  style={[
                    styles.settingsIconWrap,
                    { backgroundColor: it.disabled ? C.bg : it.soft },
                  ]}
                >
                  <Ionicons name={it.icon} size={17} color={it.disabled ? C.muted : it.color} />
                </View>
                <Text
                  style={[styles.settingsItemText, it.disabled && styles.settingsItemTextDisabled]}
                >
                  {it.label}
                </Text>
              </TouchableOpacity>
            ))}

            <View style={styles.settingsDivider} />
            <Text style={styles.settingsFooterText}>Interpark · Guest mode</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function GuestMode() {
  const navigation = useNavigation();
  const route = useRoute();
  const { width } = useWindowDimensions();

  // Space taken by the status bar (top) and gesture / navigation bar (bottom).
  const insets = useSafeAreaInsets();

  /*
   * The tab bar floats over the bottom of the screen (position: absolute) so
   * it can slide away without leaving an empty gap. Content therefore reserves
   * the bar's height at the bottom.
   */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  const listBottomPad = SPACE.xxl + tabBarHeight;
  const tabBottomPad = SPACE.xxxl + tabBarHeight;

  /*
   * The top bar (logo + login) floats over the top of the home screen and
   * slides up out of view with the same animation as the bottom tab bar. The
   * list reserves its height as top padding.
   */
  const topBarHeight = insets.top + SPACE.md + TOP_ROW_HEIGHT + SPACE.sm;

  // Two equal columns with LIST_PADDING on the sides and GRID_GAP between.
  const cardWidth = Math.floor((width - LIST_PADDING * 2 - GRID_GAP) / 2);

  const listRef = useRef(null);
  const searchInputRef = useRef(null);

  /*
   * Remove the navigator's own bottom tab bar while this screen is focused;
   * all navigation lives in this screen's tab bar instead. Restored on blur /
   * unmount so the rest of the app is unaffected.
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

  /*
   * Other screens (e.g. News) jump back here with
   *   { initialTab: 'about', navKey: <timestamp> }
   * so the right content opens. `navKey` changes on every press, so the
   * effect below also fires when the same tab is requested twice.
   */
  const requestedTab = route.params?.initialTab;
  const [activeTab, setActiveTab] = useState(
    CONTENT_TAB_KEYS.includes(requestedTab) ? requestedTab : 'properties'
  );

  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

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

  const [promptReason, setPromptReason] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);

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

  /* ---------- Auto-hide tab bar on scroll ---------- */
  /*
   * 0 = bar visible, 1 = bar hidden. Driven on the native thread, so the
   * slide stays smooth even while the list is busy.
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
   * Scroll down -> hide, scroll up -> show. The bar always shows near the top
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

  // Switching tabs always brings the bar back.
  useEffect(() => {
    lastScrollY.current = 0;
    setTabsHidden(false);
  }, [activeTab, setTabsHidden]);

  useEffect(() => {
    const tab = route.params?.initialTab;
    if (tab && CONTENT_TAB_KEYS.includes(tab)) {
      setActiveTab(tab);
      setSettingsOpen(false);
    }
  }, [route.params?.navKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Search ---------- */

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  /* ---------- Android back button ---------- */
  /*
   * Back returns from Search / About / Professional / Account to Home, and
   * only then leaves the screen. Modals handle their own back.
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
      console.error('GUEST MODE: fetch failed', err);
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
      console.error('GUEST MODE: load more failed', err);
      setHasMore(false); // stop retrying in a loop; pull-to-refresh resets this
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore]);

  useEffect(() => {
    fetchProperties();
  }, [fetchProperties]);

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

      if (selectedCurrency !== 'All' && normCurrency(item?.currency) !== selectedCurrency)
        return false;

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
        return which === 'min'
          ? [Math.min(v, base[1]), base[1]]
          : [base[0], Math.max(v, base[0])];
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

  /* ---------- Navigation ---------- */

  const goRoot = (name, params) => {
    const target = navigation.getParent() || navigation;
    target.navigate(name, params);
  };

  const requireSignIn = useCallback((reason) => setPromptReason(reason), []);

  /* popTo (React Navigation 7) returns to an existing News screen instead of
     stacking duplicates; older versions fall back to navigate. */
  const goNews = useCallback(() => {
    if (typeof navigation.popTo === 'function') {
      navigation.popTo(NEWS_ROUTE);
    } else {
      navigation.navigate(NEWS_ROUTE);
    }
  }, [navigation]);

  /*
   * Tab bar press. Each tab switches the in-screen content. Pressing Home
   * while already on Home scrolls back to the top.
   */
  const handleTabPress = useCallback(
    (tab) => {
      if (tab.key === 'properties' && activeTab === 'properties') {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
        return;
      }
      if (tab.key === 'news') {
        goNews();
        return;
      }
      setActiveTab(tab.key);
    },
    [activeTab, goNews]
  );

  const openPropertyDetails = useCallback(
    (property) => {
      const propertyId = getPropertyId(property);
      if (!propertyId) {
        Alert.alert('Property unavailable', 'This listing does not have a valid ID.');
        return;
      }
      navigation.navigate('PropertyDetailsGuest', { propertyId, property });
    },
    [navigation]
  );

  const likeProperty = useCallback(() => {
    requireSignIn('Log in or create a free account to save properties and come back to them later.');
  }, [requireSignIn]);

  /* "View all" and the banner: drop every search and filter. */
  const showAll = useCallback(() => {
    clearAll();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [clearAll]);

  /* ---------- Settings dropdown actions ---------- */

  const openSupport = useCallback(async () => {
    setSettingsOpen(false);
    try {
      await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Interpark%20Support`);
    } catch {
      Alert.alert('Unable to open', `Could not open your mail app. Reach us at ${SUPPORT_EMAIL}.`);
    }
  }, []);

  /* ---------- List rendering ---------- */

  const renderProperty = useCallback(
    ({ item }) => (
      <HomeCard
        item={item}
        width={cardWidth}
        onOpen={openPropertyDetails}
        onLike={likeProperty}
      />
    ),
    [cardWidth, openPropertyDetails, likeProperty]
  );

  const keyExtractor = useCallback(
    (item, index) => getPropertyId(item) || `${safeText(item?.title)}-${index}`,
    []
  );

  const renderEmpty = () => {
    if (loading) return <SkeletonGrid cardWidth={cardWidth} />;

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

  /* Spinner shown under the last card while the next page loads. */
  const renderListFooter = () =>
    loadingMore ? (
      <View style={styles.listFooter}>
        <ActivityIndicator size="small" color={C.primary} />
      </View>
    ) : null;

  /* ---------- Tabs (plain render functions so TextInput keeps focus) ---------- */

  /*
   * Everything above the cards scrolls with the list: logo + login button,
   * heading, location, quick tiles, banner and the section title. Passed as an
   * element (not a component function) so it is not remounted on every render.
   */
  const homeHeader = (
    <View style={styles.homeHeader}>
      {/* Heading */}
      <View style={styles.headingRow}>
        <Text style={styles.homeHeading} accessibilityRole="header">
          Find your next home
        </Text>
        <TouchableOpacity
          style={[styles.roundBtn, SHADOW_SOFT]}
          onPress={() => setActiveTab('search')}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Search properties"
        >
          <Ionicons name="search" size={21} color={C.ink} />
        </TouchableOpacity>
      </View>

      {/* Location (opens filters) */}
      <TouchableOpacity
        style={styles.locationChip}
        onPress={() => setIsFilterVisible(true)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Location ${HOME_LOCATION}. Open filters`}
      >
        <Ionicons name="location" size={15} color={C.primary} />
        <Text style={styles.locationText} numberOfLines={1}>
          {HOME_LOCATION}
        </Text>
        <Ionicons name="chevron-down" size={14} color={C.muted} />
      </TouchableOpacity>

      <Text style={styles.homeSubheading}>Rent, buy or explore property across Nairobi</Text>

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

      {/* Banner: auto-switching property photos */}
      <HeroBanner images={bannerImages} onPress={showAll} />

      {/* Section title */}
      <View style={styles.sectionRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>
            {hasAnyFilter ? 'Matching homes' : 'Homes near you'}
          </Text>
          {!loading && hasAnyFilter ? (
            <Text style={styles.sectionSub}>
              {filteredProperties.length}{' '}
              {filteredProperties.length === 1 ? 'property' : 'properties'}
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
    </View>
  );

  const renderPropertiesTab = () => (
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
      initialNumToRender={6}
      windowSize={7}
    />
  );

  /*
   * Dedicated Search screen: fixed header (search field, filters and
   * category chips) above a results grid. Before anything is typed it shows
   * suggestions built from the real listings.
   */
  const renderSearchTab = () => {
    const suggestions = Array.from(
      new Set([...counties.slice(1, 5), ...propertyTypes.slice(1, 5)])
    );

    const categoryOptions = [
      { label: 'All', value: null },
      ...QUICK_CATEGORIES.map((c) => ({ label: c.label, value: c.key })),
    ];

    const renderSearchEmpty = () => {
      if (loading || error) return renderEmpty();

      if (!hasAnyFilter) {
        return (
          <View style={styles.searchHintWrap}>
            <Text style={styles.searchHintTitle}>Search properties</Text>
            <Text style={styles.searchHintText}>
              Type an area, estate or property name, or pick a suggestion.
            </Text>
            {suggestions.length > 0 ? (
              <View style={styles.searchHintChips}>
                {suggestions.map((s) => (
                  <TouchableOpacity
                    key={s}
                    style={styles.chip}
                    onPress={() => setSearchQuery(s)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Search ${s}`}
                  >
                    <Text style={styles.chipText}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>
        );
      }

      return renderEmpty();
    };

    return (
      <View style={{ flex: 1 }}>
        <View style={[styles.searchHeader, { paddingTop: insets.top + SPACE.md }]}>
          <View style={styles.searchHeaderRow}>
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
                autoCorrect={false}
                autoFocus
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
              <Ionicons name="options-outline" size={23} color={C.primary} />
              {activeFilterCount > 0 ? (
                <View style={styles.filterBadge}>
                  <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          </View>

          <View style={styles.searchChips}>
            <ChipRow options={categoryOptions} selected={quickCategory} onSelect={setQuickCategory} />
          </View>

          {!loading && hasAnyFilter ? (
            <Text style={styles.searchResultCount}>
              {filteredProperties.length}{' '}
              {filteredProperties.length === 1 ? 'property' : 'properties'} found
            </Text>
          ) : null}
        </View>

        <FlatList
          data={loading || !hasAnyFilter ? [] : filteredProperties}
          keyExtractor={keyExtractor}
          renderItem={renderProperty}
          numColumns={2}
          columnWrapperStyle={styles.gridRow}
          ListEmptyComponent={renderSearchEmpty}
          ListFooterComponent={renderListFooter}
          contentContainerStyle={{ paddingTop: SPACE.sm, paddingBottom: listBottomPad }}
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
  };

  const renderAboutTab = () => {
    const features = [
      { icon: 'search', color: C.primary, soft: C.primarySoft, title: 'Find the right place', text: 'Search by area, property type, bedrooms, price and whether it is for sale or rent.' },
      { icon: 'images', color: C.info, soft: C.infoSoft, title: 'See it before you visit', text: 'Browse photo galleries and property videos uploaded by agents and landlords.' },
      { icon: 'map', color: C.goldDark, soft: C.goldSoft, title: 'Know the neighbourhood', text: 'Open any listing on the map and check nearby schools, shops and transport.' },
      { icon: 'shield-checkmark', color: C.success, soft: C.successSoft, title: 'Deal with real agents', text: 'Listings show who posted them and when, so you know what is fresh.' },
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
            Interpark connects buyers and renters with agents and landlords. You are browsing as a guest.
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
            <Text style={styles.statValue}>{Math.max(counties.length - 1, 0)}</Text>
            <Text style={styles.statLabel}>Counties</Text>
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

        <View style={styles.guestNote}>
          <Ionicons name="information-circle" size={19} color={C.primary} />
          <Text style={styles.guestNoteText}>
            Guests can browse. Log in to save properties, contact agents and list your own.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.cta}
          onPress={() => goRoot('Register')}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Create a free account"
        >
          <Text style={styles.ctaText}>Create a free account</Text>
        </TouchableOpacity>

        <Text style={styles.versionText}>Interpark · Guest mode</Text>
      </ScrollView>
    );
  };

  const renderAgentTab = () => {
    const perks = [
      { icon: 'cloud-upload-outline', color: C.primary, soft: C.primarySoft, text: 'Publish listings with photos and video' },
      { icon: 'people-outline', color: C.info, soft: C.infoSoft, text: 'Reach buyers and renters searching now' },
      { icon: 'chatbubbles-outline', color: C.whatsapp, soft: C.whatsappSoft, text: 'Receive enquiries directly in the app' },
    ];

    return (
      <ScrollView
        contentContainerStyle={[
          styles.centerTab,
          {
            paddingTop: insets.top + CENTER_TAB_PADDING,
            paddingBottom: CENTER_TAB_PADDING + tabBarHeight,
          },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <View style={[styles.bigIcon, { backgroundColor: C.goldSoft }]}>
          <Ionicons name="ribbon-outline" size={38} color={C.goldDark} />
        </View>
        <Text style={styles.centerTitle}>Professional mode</Text>
        <Text style={styles.centerText}>
          Publish listings, reach buyers and renters, and manage enquiries, all in one place.
        </Text>

        <View style={styles.perkList}>
          {perks.map((p) => (
            <View key={p.text} style={[styles.perk, SHADOW_SOFT]}>
              <View style={[styles.perkIcon, { backgroundColor: p.soft }]}>
                <Ionicons name={p.icon} size={18} color={p.color} />
              </View>
              <Text style={styles.perkText}>{p.text}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity
          style={styles.cta}
          onPress={() => goRoot('Register')}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Create professional account"
        >
          <Text style={styles.ctaText}>Create professional account</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => goRoot('Login')}
          style={{ marginTop: SPACE.md }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Already registered? Log in"
        >
          <Text style={styles.linkText}>Already registered? Log in</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  };

  const renderLoginTab = () => {
    const menu = [
      { key: 'pro', icon: 'briefcase-outline', color: C.goldDark, soft: C.goldSoft, label: 'Professional mode', onPress: () => setActiveTab('beAgent') },
      { key: 'news', icon: 'newspaper-outline', color: C.primary, soft: C.primarySoft, label: 'News & updates', onPress: goNews },
      { key: 'about', icon: 'information-circle-outline', color: C.info, soft: C.infoSoft, label: 'About Interpark', onPress: () => setActiveTab('about') },
      { key: 'support', icon: 'help-circle-outline', color: C.whatsapp, soft: C.whatsappSoft, label: 'Help & support', onPress: openSupport },
    ];

    return (
      <ScrollView
        contentContainerStyle={[
          styles.accountWrap,
          { paddingTop: insets.top + SPACE.md, paddingBottom: tabBottomPad },
        ]}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
      >
        <Text style={styles.accountTitle} accessibilityRole="header">
          Account
        </Text>

        <View style={[styles.profileCard, SHADOW_SOFT]}>
          <View style={styles.avatar}>
            <Ionicons name="person" size={30} color={C.primary} />
          </View>
          <Text style={styles.profileName}>Welcome to Interpark</Text>
          <Text style={styles.profileSub}>
            Log in to save homes and contact agents.
          </Text>

          <TouchableOpacity
            style={styles.profileBtnPrimary}
            onPress={() => goRoot('Login')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Log in"
          >
            <Text style={styles.profileBtnPrimaryText}>Log in</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => goRoot('Register')}
            style={styles.profileLink}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="New here? Create an account"
          >
            <Text style={styles.linkText}>New here? Create an account</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.menuCard, SHADOW_SOFT, { marginTop: SPACE.xl }]}>
          {menu.map((m, i) => (
            <TouchableOpacity
              key={m.key}
              style={[styles.menuItem, i > 0 && styles.menuItemDivider]}
              onPress={m.onPress}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={m.label}
            >
              <View style={[styles.menuIcon, { backgroundColor: m.soft }]}>
                <Ionicons name={m.icon} size={19} color={m.color} />
              </View>
              <Text style={[styles.menuLabel, { flex: 1 }]}>{m.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={C.muted} />
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.versionText}>Interpark · Guest mode</Text>
      </ScrollView>
    );
  };

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      {/* Light screen, so dark status-bar icons. Translucent, so the page
          background extends behind the clock and battery icons. */}
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      {/* Home carries its own top row inside the list; About gets a simple
          back + title + settings header. */}
      {activeTab === 'about' ? (
        <SubHeader
          title={TAB_TITLES[activeTab] || ''}
          topInset={insets.top}
          onBack={() => setActiveTab('properties')}
          onSettings={() => setSettingsOpen(true)}
        />
      ) : null}

      {/* Main content */}
      <View style={styles.content}>
        {activeTab === 'properties' && renderPropertiesTab()}
        {activeTab === 'search' && renderSearchTab()}
        {activeTab === 'about' && renderAboutTab()}
        {activeTab === 'beAgent' && renderAgentTab()}
        {activeTab === 'login' && renderLoginTab()}
      </View>

      {/* Floating top bar (logo + login). Slides up out of view when scrolling
          down and returns when scrolling up, driven by the same animated value
          as the bottom tab bar. Solid background so list content never shows
          through behind it. */}
      {activeTab === 'properties' ? (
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
          <View style={styles.topRow}>
            <InterparkLogo />
            <View style={styles.topActions}>
              <TouchableOpacity
                style={[styles.roundBtn, SHADOW_SOFT]}
                onPress={() => goRoot('Login')}
                activeOpacity={0.8}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Log in"
              >
                <Ionicons name="person-outline" size={21} color={C.ink} />
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>
      ) : null}

      {/* Bottom tabs: Home, Search, News, Professional. White bar with rounded
          top; the active tab turns brand teal. Hidden on Android while the
          keyboard is open so it does not ride up above the keyboard. */}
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
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.bottomTabItem}
                onPress={() => handleTabPress(tab)}
                activeOpacity={0.75}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tab.label}
              >
                <Ionicons
                  name={active ? tab.icon : tab.iconOff}
                  size={25}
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

      <SignInPrompt
        visible={!!promptReason}
        reason={promptReason}
        onClose={() => setPromptReason('')}
        onLogin={() => {
          setPromptReason('');
          goRoot('Login');
        }}
        onRegister={() => {
          setPromptReason('');
          goRoot('Register');
        }}
      />

      <SettingsDropdown
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        hasAnyFilter={hasAnyFilter}
        onRefresh={() => {
          setSettingsOpen(false);
          fetchProperties(true);
        }}
        onClearFilters={() => {
          setSettingsOpen(false);
          clearAll();
        }}
        onGoAbout={() => {
          setSettingsOpen(false);
          setActiveTab('about');
        }}
        onGoProfessional={() => {
          setSettingsOpen(false);
          setActiveTab('beAgent');
        }}
        onGoAccount={() => {
          setSettingsOpen(false);
          setActiveTab('login');
        }}
        onGoNews={() => {
          setSettingsOpen(false);
          goNews();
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

  /* Round icon buttons (login, settings, back) */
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

  /* Sub-header for About */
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

  /* Home header (scrolls with the list) */
  homeHeader: { paddingHorizontal: LIST_PADDING },
  /* Floating, auto-hiding top bar. Absolute so it can slide away without
     leaving a gap; solid background so cards never show through behind it.
     Height and top padding are set at render time. */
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
  topActions: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2 },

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

  headingRow: {
    marginTop: SPACE.md,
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
  locationChip: {
    marginTop: SPACE.sm,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 28,
  },
  locationText: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: C.body },
  homeSubheading: { marginTop: SPACE.xs + 2, fontSize: 15.5, lineHeight: 22, color: C.body },

  /* Search screen */
  searchHeader: {
    paddingHorizontal: LIST_PADDING,
    paddingBottom: SPACE.sm,
    backgroundColor: C.bg,
  },
  searchHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  searchChips: { marginTop: SPACE.md },
  searchResultCount: { marginTop: SPACE.md, ...TYPE.caption, color: C.muted },
  searchHintWrap: { paddingHorizontal: LIST_PADDING, paddingTop: SPACE.xl },
  searchHintTitle: { ...TYPE.h2, color: C.ink },
  searchHintText: { marginTop: SPACE.xs + 2, ...TYPE.body, color: C.body },
  searchHintChips: { marginTop: SPACE.lg, flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },

  /* Search + filter */
  searchField: {
    flex: 1,
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  searchInput: { flex: 1, fontSize: 15.5, color: C.ink, paddingVertical: 0 },
  filterBtn: {
    width: 54,
    height: 54,
    borderRadius: R.lg,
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

  /* Quick tiles */
  tileRow: { marginTop: SPACE.xl, flexDirection: 'row', gap: SPACE.md },
  tile: {
    flex: 1,
    height: 86,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  tileActive: { backgroundColor: C.primarySoft, borderColor: C.primarySoft },
  tileText: { fontSize: 13.5, fontWeight: '600', color: C.ink },
  tileTextActive: { color: C.primary, fontWeight: '800' },

  /* Banner */
  banner: { marginTop: SPACE.xl, borderRadius: R.xl, backgroundColor: C.primaryDark },
  bannerClip: {
    height: 156,
    borderRadius: R.xl,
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
  bannerText: { width: '64%', paddingLeft: SPACE.xl },
  bannerTitle: { fontSize: 23, lineHeight: 28, fontWeight: '800', color: '#fff' },
  bannerSub: { marginTop: 6, fontSize: 13.5, lineHeight: 19, color: 'rgba(255,255,255,0.9)' },
  bannerArrow: {
    position: 'absolute',
    right: SPACE.lg,
    bottom: SPACE.lg,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerDots: {
    position: 'absolute',
    left: SPACE.xl,
    bottom: SPACE.lg,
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

  /* Section title */
  sectionRow: {
    marginTop: SPACE.xxl,
    marginBottom: SPACE.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 21, lineHeight: 27, fontWeight: '800', color: C.ink },
  sectionSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
  viewAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  viewAllText: { fontSize: 14.5, fontWeight: '700', color: C.primary },

  /* Grid */
  gridRow: {
    gap: GRID_GAP,
    paddingHorizontal: LIST_PADDING,
    marginBottom: GRID_GAP,
  },
  listFooter: { paddingVertical: SPACE.xl, alignItems: 'center' },

  /* Grid card: outer view carries the shadow, inner view clips the photo. */
  homeCardShadow: { borderRadius: R.lg, backgroundColor: C.surface },
  homeCard: { borderRadius: R.lg, backgroundColor: C.surface, overflow: 'hidden' },
  homeMedia: { height: CARD_IMAGE_HEIGHT, backgroundColor: '#DCE4E3' },
  homeImage: { width: '100%', height: '100%' },
  homeImageEmpty: { alignItems: 'center', justifyContent: 'center' },
  homeBadge: {
    position: 'absolute',
    top: SPACE.sm,
    left: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    height: 22,
    borderRadius: R.pill,
    backgroundColor: C.primaryDark,
  },
  homeBadgeGold: { backgroundColor: C.goldDark },
  homeBadgeText: { fontSize: 10.5, fontWeight: '800', color: '#fff', letterSpacing: 0.2 },
  heartBtn: {
    position: 'absolute',
    top: SPACE.sm,
    right: SPACE.sm,
    minWidth: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.96)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  heartBtnWithCount: { paddingHorizontal: 10 },
  heartCount: { fontSize: 12, fontWeight: '800', color: C.ink },

  homeBody: { paddingHorizontal: SPACE.md, paddingTop: SPACE.md, paddingBottom: SPACE.md + 2 },
  homeTitle: { fontSize: 14.5, lineHeight: 20, fontWeight: '800', color: C.ink },
  homeLocationRow: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4 },
  homeLocation: { flex: 1, fontSize: 12.5, color: C.muted, fontWeight: '500' },
  homePrice: { marginTop: SPACE.sm, fontSize: 17, lineHeight: 23, fontWeight: '800', color: C.primary },
  homePriceOnRequest: { fontSize: 14, fontWeight: '700', color: C.body },
  homePriceUnit: { fontSize: 13, fontWeight: '700', color: C.primary },
  homeSpecs: { marginTop: SPACE.sm + 2, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  homeSpec: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  homeSpecText: { fontSize: 12.5, fontWeight: '600', color: C.body },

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
    paddingHorizontal: 2,
  },
  bottomTabLabel: { fontSize: 12, fontWeight: '600', color: C.body },
  bottomTabLabelActive: { color: C.primary, fontWeight: '800' },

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

  /* States */
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl + LIST_PADDING,
    paddingVertical: SPACE.xxxl,
  },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink, textAlign: 'center' },
  emptyText: { marginTop: SPACE.sm, textAlign: 'center', ...TYPE.body, color: C.body },
  emptyButton: { marginTop: SPACE.xl, paddingHorizontal: SPACE.xl + 2, height: 46, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  /* Skeleton (mirrors the grid card layout) */
  shimmerBlock: { backgroundColor: '#E1EBEC', borderRadius: R.sm },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GAP,
    paddingHorizontal: LIST_PADDING,
  },
  skeletonMedia: { height: CARD_IMAGE_HEIGHT, borderRadius: 0 },
  skeletonTitle: { width: '80%', height: 15, marginBottom: SPACE.sm },
  skeletonLoc: { width: '60%', height: 12, marginBottom: SPACE.md },
  skeletonPrice: { width: '50%', height: 16 },

  /* About */
  aboutWrap: { padding: SPACE.lg },
  aboutHero: { padding: SPACE.xl + 2, borderRadius: R.xl, backgroundColor: C.primary },
  aboutHeroTitle: { ...TYPE.h1, color: '#fff', fontFamily: SERIF },
  aboutHeroText: { marginTop: SPACE.sm + 2, ...TYPE.body, color: 'rgba(255,255,255,0.86)' },
  statRow: { marginTop: SPACE.md, flexDirection: 'row', gap: SPACE.md },
  stat: { flex: 1, padding: SPACE.lg, borderRadius: R.md, backgroundColor: C.surface },
  statValue: { fontSize: 25, fontWeight: '800', color: C.primary },
  statLabel: { marginTop: 2, ...TYPE.caption, fontWeight: '500', color: C.muted },
  featureCard: { marginTop: SPACE.md, borderRadius: R.lg, backgroundColor: C.surface, paddingHorizontal: SPACE.lg },
  feature: { paddingVertical: SPACE.lg, flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.md + 2 },
  featureDivider: { borderTopWidth: 1, borderTopColor: C.line },
  featureIcon: { width: 40, height: 40, borderRadius: R.md, alignItems: 'center', justifyContent: 'center' },
  featureTitle: { ...TYPE.h3, color: C.ink },
  featureText: { marginTop: 3, ...TYPE.body, fontSize: 13, color: C.body },
  guestNote: { marginTop: SPACE.md, flexDirection: 'row', gap: SPACE.sm + 2, padding: SPACE.md + 2, borderRadius: R.md, backgroundColor: C.accentSoft },
  guestNoteText: { flex: 1, fontSize: 13, lineHeight: 20, color: C.primaryDark },
  versionText: { marginTop: SPACE.xl + 2, textAlign: 'center', fontSize: 11.5, color: C.muted },

  /* Account screen */
  accountWrap: { paddingHorizontal: LIST_PADDING },
  accountTitle: { ...TYPE.display, fontSize: 30, lineHeight: 36, color: C.ink },
  profileCard: {
    marginTop: SPACE.lg,
    padding: SPACE.xxl,
    borderRadius: R.xl,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileName: { marginTop: SPACE.md + 2, ...TYPE.h1, fontSize: 20, color: C.ink, textAlign: 'center' },
  profileSub: { marginTop: SPACE.xs + 2, ...TYPE.body, fontSize: 14, color: C.body, textAlign: 'center' },
  profileLink: { marginTop: SPACE.lg },
  profileBtnPrimary: {
    marginTop: SPACE.xl,
    alignSelf: 'stretch',
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBtnPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  menuCard: {
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md + 2,
    minHeight: 64,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
  },
  menuItemDivider: { borderTopWidth: 1, borderTopColor: C.line },
  menuIcon: { width: 40, height: 40, borderRadius: R.md, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { fontSize: 15, fontWeight: '700', color: C.ink },

  /* Professional tab */
  centerTab: { flexGrow: 1, alignItems: 'center', paddingHorizontal: SPACE.lg, paddingTop: CENTER_TAB_PADDING },
  bigIcon: { width: 88, height: 88, borderRadius: 44, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: SPACE.lg },
  centerTitle: { ...TYPE.h1, color: C.ink, textAlign: 'center', maxWidth: '90%', fontFamily: SERIF },
  centerText: { marginTop: SPACE.sm + 2, textAlign: 'center', ...TYPE.body, color: C.body },
  perkList: { marginTop: SPACE.xxl, alignSelf: 'stretch', gap: SPACE.sm + 2 },
  perk: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 56, paddingHorizontal: SPACE.md + 2, paddingVertical: SPACE.sm + 2, borderRadius: R.md, backgroundColor: C.surface },
  perkIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  perkText: { flex: 1, fontSize: 14, color: C.ink, fontWeight: '600' },
  cta: { marginTop: SPACE.xxl, alignSelf: 'stretch', height: 50, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#fff', fontSize: 15.5, fontWeight: '700', letterSpacing: 0.1 },
  linkText: { fontSize: 13.5, fontWeight: '700', color: C.primary },

  /* Filter sheet (bottom padding is set at render time from the safe-area inset) */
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
  priceBox: { flexDirection: 'row', borderRadius: R.md, borderWidth: 1, borderColor: C.line, marginBottom: SPACE.xs + 2 },
  priceBoxCell: { flex: 1, padding: SPACE.md },
  priceBoxDivider: { width: 1, backgroundColor: C.line },
  priceBoxLabel: { fontSize: 11.5, color: C.muted, fontWeight: '600' },
  priceBoxValue: { marginTop: 3, fontSize: 15.5, fontWeight: '800', color: C.primary },
  priceHint: { ...TYPE.body, fontSize: 13, color: C.muted },
  sheetFooter: { flexDirection: 'row', gap: SPACE.sm + 2, paddingTop: SPACE.md + 2, borderTopWidth: 1, borderTopColor: C.line },
  sheetReset: { paddingHorizontal: SPACE.xl, height: 48, borderRadius: R.md, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  sheetResetText: { fontSize: 14, fontWeight: '700', color: C.body },
  sheetApply: { flex: 1, height: 48, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  sheetApplyText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  /* Sign-in prompt */
  promptOverlay: { flex: 1, backgroundColor: C.overlay, alignItems: 'center', justifyContent: 'center', padding: SPACE.xxl + 4 },
  prompt: { alignSelf: 'stretch', padding: SPACE.xxl, borderRadius: R.xl, backgroundColor: C.surface, alignItems: 'center' },
  promptIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  promptTitle: { marginTop: SPACE.lg, ...TYPE.h1, fontSize: 19, color: C.ink, fontFamily: SERIF },
  promptText: { marginTop: SPACE.sm, textAlign: 'center', fontSize: 14, lineHeight: 21, color: C.body },
  promptPrimary: { marginTop: SPACE.xl + 2, alignSelf: 'stretch', height: 48, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  promptPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  promptSecondary: { marginTop: SPACE.sm + 2, alignSelf: 'stretch', height: 48, borderRadius: R.md, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  promptSecondaryText: { color: C.primary, fontSize: 14.5, fontWeight: '700' },
  promptDismiss: { fontSize: 13.5, fontWeight: '600', color: C.muted },
});
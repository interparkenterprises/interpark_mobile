import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Modal,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';

import axios from 'axios';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_BASE_URL } from '../config/api';

/*
|--------------------------------------------------------------------------
| PropertyDetailKit
|--------------------------------------------------------------------------
| Shared tokens, helpers and UI sections used by PropertyDetails (signed in)
| and PropertyDetailsGuest. Keeping them here means a listing looks and reads
| the same for everyone, and a fix only has to be made once.
| Suggested location: src/components/PropertyDetailKit.js
*/

/* ===================================================================== */
/* DESIGN TOKENS                                                         */
/* ===================================================================== */

export const C = {
  primary: '#1B7089',
  primaryDark: '#0A3634',
  primarySoft: '#E3F0EE',
  accent: '#C8912B',
  accentSoft: '#FBF1DC',
  bg: '#F4F6F6',
  surface: '#FFFFFF',
  ink: '#10201F',
  body: '#3F5150',
  muted: '#7A8B8A',
  line: '#E1E7E6',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
};

export const R = { sm: 8, md: 12, lg: 16, pill: 999 };

export const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0A1918',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
  },
  android: { elevation: 3 },
});

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const CURRENCY_SYMBOLS = {
  USD: '$',
  KES: 'KSh',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
};

const HERO_HEIGHT = 300;
const DESCRIPTION_LIMIT = 220;
const AMENITY_PREVIEW = 8;

const CATEGORY_ICONS = {
  Residential: 'home-outline',
  Commercial: 'storefront-outline',
  Land: 'map-outline',
};

const COMMERCIAL_RE =
  /shop|mall|retail|showroom|office|co-?working|commercial|restaurant|caf[eé]|hotel|warehouse|industrial|petrol/i;

/* ===================================================================== */
/* HELPERS                                                               */
/* ===================================================================== */

export const safeText = (value) =>
  value === null || value === undefined ? '' : String(value);

export const normCurrency = (value) => {
  const code = safeText(value).trim().toUpperCase();
  if (!code || code === 'KSH') return 'KES';
  return code;
};

export const getPropertyId = (property) => {
  if (!property) return null;
  if (property.id !== undefined && property.id !== null) return String(property.id);
  if (property._id?.$oid) return String(property._id.$oid);
  if (property._id) return String(property._id);
  return null;
};

export const getAgentId = (property) => {
  const value = property?.agentLandlordId;
  if (!value) return null;
  if (typeof value === 'object' && value.$oid) return String(value.$oid);
  if (typeof value === 'object' && value.id) return String(value.id);
  return String(value);
};

export const getLikesCount = (item) => Math.max(0, Number(item?.likesCount) || 0);

export const parsePrice = (price) => {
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
      image.url || image.downloadUrl || image.downloadURL || image.path || image.filename || '';
  }
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
};

export const getImageUrls = (property) =>
  Array.isArray(property?.images) ? property.images.map(getImageUrl).filter(Boolean) : [];

export const getVideoUrl = (property) => property?.videoUrl || property?.video?.url || null;

const toDate = (value) => {
  if (!value) return null;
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

const formatDate = (date) => {
  if (!date) return '';
  try {
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return date.toDateString();
  }
};

const isNewListing = (date) => !!date && Date.now() - date.getTime() < 7 * 24 * 60 * 60 * 1000;

export const isRent = (item) => /rent|lease/i.test(safeText(item?.purpose));

const formatAmount = (amount, maxDecimals = 0) => {
  try {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDecimals }).format(amount);
  } catch {
    return String(Math.round(amount));
  }
};

// Plot sizes such as 0.5 acres must not be rounded to 0.
const formatArea = (area) => formatAmount(area, Number.isInteger(area) ? 0 : 2);

export const formatMoney = (amount, currency) => {
  const code = normCurrency(currency);
  const symbol = CURRENCY_SYMBOLS[code] || code;
  return `${symbol} ${formatAmount(amount)}`;
};

export const getCategory = (item) => {
  const explicit = safeText(item?.category).trim().toLowerCase();
  const match = Object.keys(CATEGORY_ICONS).find((k) => k.toLowerCase() === explicit);
  if (match) return match;

  // Older listings have no category: infer it from the type.
  const type = safeText(item?.type);
  if (/land|plot/i.test(type)) return 'Land';
  if (COMMERCIAL_RE.test(type)) return 'Commercial';
  return 'Residential';
};

const RENT_SUFFIX = { MONTH: '/ month', YEAR: '/ year', SQFT_MONTH: '/ sq ft / month' };

const getRentSuffix = (item) =>
  RENT_SUFFIX[safeText(item?.rentPeriod).trim().toUpperCase()] || RENT_SUFFIX.MONTH;

const getFacts = (item) => {
  const category = getCategory(item);
  return {
    beds: pickNumber(item?.bedrooms, item?.beds, item?.bedroom),
    baths: pickNumber(item?.bathrooms, item?.baths, item?.bathroom),
    bathsLabel: category === 'Commercial' ? 'Washrooms' : 'Bathrooms',
    area: pickNumber(item?.area, item?.size, item?.squareFeet, item?.sqft, item?.squareMeters),
    areaUnit: safeText(item?.areaUnit) || (item?.squareMeters ? 'm²' : 'sq ft'),
    parking: pickNumber(item?.parking, item?.parkingSpaces, item?.garage),
    units: pickNumber(item?.units),
    floors: pickNumber(item?.floors),
  };
};

const singularUnit = (unit) => {
  if (unit === 'acres') return 'acre';
  if (unit === 'hectares') return 'hectare';
  return unit;
};

// "KSh 2,400,000 / acre" for plots and commercial space that are for sale.
const getPricePerUnit = (item, facts) => {
  if (isRent(item) || !facts.area) return '';
  const category = getCategory(item);
  if (category === 'Residential') return '';
  const price = parsePrice(item?.price);
  if (!price) return '';
  return `${formatMoney(price / facts.area, item?.currency)} / ${singularUnit(facts.areaUnit)}`;
};

const toList = (raw) => {
  if (Array.isArray(raw)) return raw.map(safeText).filter(Boolean);
  if (typeof raw === 'string') return raw.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

// Exact pin chosen by the agent on the map, or null for older listings.
export const getPinnedCoords = (item) => {
  const lat = item?.latitude;
  const lng = item?.longitude;
  if (lat === null || lat === undefined || lat === '') return null;
  if (lng === null || lng === undefined || lng === '') return null;

  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
};

export const getAmenities = (item) => toList(item?.amenities ?? item?.features);
export const getNearbyPlaces = (item) => toList(item?.nearbyPlaces);

export const getAgentName = (item) =>
  safeText(item?.agentName || item?.ownerName || item?.agent?.name || item?.listedBy);

export const getAgentPhone = (item) =>
  safeText(item?.agentPhone || item?.phone || item?.contactPhone || item?.agent?.phone);

const getListerRole = (item) => safeText(item?.listerRole).trim() || 'Agent / landlord';

const getAmenityIcon = (label) => {
  const l = label.toLowerCase();
  if (/wifi|wi-fi|internet|fibre/.test(l)) return 'wifi-outline';
  if (/loading/.test(l)) return 'cube-outline';
  if (/park|garage/.test(l)) return 'car-outline';
  if (/pool|swim/.test(l)) return 'water-outline';
  if (/gym|fitness/.test(l)) return 'barbell-outline';
  if (/fire/.test(l)) return 'flame-outline';
  if (/secur|cctv|guard|gate|fenced/.test(l)) return 'shield-checkmark-outline';
  if (/garden|balcon|terrace/.test(l)) return 'leaf-outline';
  if (/water|borehole|sewer/.test(l)) return 'water-outline';
  if (/power|generator|solar|backup|electric/.test(l)) return 'flash-outline';
  if (/lift|elevator/.test(l)) return 'swap-vertical-outline';
  if (/air condition|a\/c/.test(l)) return 'snow-outline';
  if (/furnish/.test(l)) return 'bed-outline';
  if (/pet/.test(l)) return 'paw-outline';
  if (/footfall/.test(l)) return 'people-outline';
  if (/signage/.test(l)) return 'megaphone-outline';
  if (/disab|access/.test(l)) return 'accessibility-outline';
  if (/reception/.test(l)) return 'business-outline';
  if (/title|survey|beacon/.test(l)) return 'document-text-outline';
  if (/road|tarmac/.test(l)) return 'trail-sign-outline';
  if (/terrain/.test(l)) return 'compass-outline';
  return 'checkmark-circle-outline';
};

export const buildShareMessage = (item) => {
  const rent = isRent(item);
  const money = formatMoney(parsePrice(item?.price), item?.currency);
  const lines = [
    `${safeText(item?.title) || 'Property'} — ${rent ? 'For rent' : 'For sale'}`,
    `${money}${rent ? ` ${getRentSuffix(item)}` : ''}`,
    safeText(item?.location),
    '',
    'Found on Interpark',
  ];
  return lines.filter((l, i) => l || i === 3).join('\n');
};

/* ===================================================================== */
/* DATA                                                                  */
/* ===================================================================== */

export const usePropertyLoader = (propertyId, passedProperty) => {
  const [property, setProperty] = useState(passedProperty || null);
  const [loading, setLoading] = useState(!passedProperty && !!propertyId);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (passedProperty || !propertyId) {
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const { data } = await axios.get(
          `${API_BASE_URL}/api/properties/${encodeURIComponent(String(propertyId))}`,
          { timeout: 15000 }
        );
        if (cancelled) return;
        const found = data?.property ?? data;
        if (found && typeof found === 'object') setProperty({ id: String(propertyId), ...found });
      } catch (err) {
        // 404: the listing no longer exists, so show the "not found" state instead of an error.
        if (err?.response?.status === 404) return;
        console.error('Error loading property:', err?.response?.data || err?.message);
        if (!cancelled) {
          setError(err?.response?.data?.error || err?.message || 'Could not load this property.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [propertyId, passedProperty, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { property, loading, error, retry };
};

export const openVideoLink = async (url) => {
  try {
    if (!(await Linking.canOpenURL(url))) {
      Alert.alert('Unable to open video', 'This link cannot be opened.');
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Unable to open video', 'Something went wrong.');
  }
};

/* ===================================================================== */
/* STATE SCREENS                                                         */
/* ===================================================================== */

export const LoadingState = () => (
  <View style={kit.center}>
    <ActivityIndicator size="large" color={C.primary} />
    <Text style={kit.loadingText}>Loading property…</Text>
  </View>
);

export const EmptyState = ({ icon = 'home-outline', title, text, actionLabel, onAction, secondary }) => (
  <View style={kit.center}>
    <View style={kit.emptyIcon}>
      <Ionicons name={icon} size={34} color={C.primary} />
    </View>
    <Text style={kit.emptyTitle}>{title}</Text>
    <Text style={kit.emptyText}>{text}</Text>
    {actionLabel ? (
      <TouchableOpacity style={kit.emptyButton} onPress={onAction} activeOpacity={0.85}>
        <Text style={kit.emptyButtonText}>{actionLabel}</Text>
      </TouchableOpacity>
    ) : null}
    {secondary ? (
      <TouchableOpacity onPress={secondary.onPress} hitSlop={8} style={{ marginTop: 14 }}>
        <Text style={kit.emptyLink}>{secondary.label}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

/* ===================================================================== */
/* BUTTONS                                                               */
/* ===================================================================== */

export const RoundAction = ({ icon, color = C.ink, onPress, label, busy }) => (
  <TouchableOpacity
    style={kit.roundAction}
    onPress={onPress}
    hitSlop={8}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    {busy ? (
      <ActivityIndicator size="small" color={C.primary} />
    ) : (
      <Ionicons name={icon} size={19} color={color} />
    )}
  </TouchableOpacity>
);

export const LikePill = ({ liked, count, onPress, disabled, label }) => {
  const content = (
    <>
      <Ionicons
        name={liked ? 'heart' : 'heart-outline'}
        size={19}
        color={liked ? C.danger : C.ink}
      />
      <Text style={kit.likeText}>{count}</Text>
    </>
  );

  if (disabled || !onPress) {
    return (
      <View style={kit.likePill} accessibilityLabel={`${count} ${count === 1 ? 'like' : 'likes'}`}>
        {content}
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={kit.likePill}
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {content}
    </TouchableOpacity>
  );
};

export const ActionBar = ({ children }) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        kit.bar,
        {
          paddingBottom: Math.max(insets.bottom, 12),
          paddingLeft: 16 + insets.left,
          paddingRight: 16 + insets.right,
        },
      ]}
    >
      {children}
    </View>
  );
};

export const PrimaryAction = ({ icon, label, onPress, busy, disabled }) => (
  <TouchableOpacity
    style={[kit.barPrimary, (busy || disabled) && kit.barPrimaryBusy]}
    onPress={onPress}
    disabled={busy || disabled}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    {busy ? (
      <ActivityIndicator size="small" color="#fff" />
    ) : (
      <Ionicons name={icon} size={19} color="#fff" />
    )}
    <Text style={kit.barPrimaryText}>{label}</Text>
  </TouchableOpacity>
);

export const IconAction = ({ icon, label, onPress }) => (
  <TouchableOpacity
    style={kit.barIcon}
    onPress={onPress}
    activeOpacity={0.85}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Ionicons name={icon} size={21} color={C.primary} />
  </TouchableOpacity>
);

/* ===================================================================== */
/* FULLSCREEN GALLERY                                                    */
/* ===================================================================== */

export const GalleryModal = ({ visible, property, startIndex, onClose }) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(startIndex);
  const images = useMemo(() => getImageUrls(property), [property]);

  useEffect(() => {
    if (visible) setIndex(startIndex);
  }, [visible, startIndex]);

  if (!property || !images.length) return null;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[kit.gallery, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={kit.galleryHeader}>
          <TouchableOpacity
            style={kit.galleryClose}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close gallery"
          >
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginHorizontal: 12 }}>
            <Text style={kit.galleryTitle} numberOfLines={1}>
              {safeText(property?.title) || 'Property photos'}
            </Text>
            <Text style={kit.gallerySub} numberOfLines={1}>
              {safeText(property?.location)}
            </Text>
          </View>
          <Text style={kit.galleryCounter}>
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

/* ===================================================================== */
/* HERO                                                                  */
/* ===================================================================== */

/**
 * Full-bleed photo carousel that extends under the status bar.
 * `actions` are the round buttons shown top-right.
 */
export const Hero = ({ images, onBack, actions, onOpenGallery }) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const height = HERO_HEIGHT + insets.top;

  return (
    <View style={[kit.hero, { width, height }]}>
      {images.length > 0 ? (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {images.map((uri, i) => (
            <TouchableOpacity
              key={`${uri}-${i}`}
              activeOpacity={0.95}
              onPress={() => onOpenGallery(i)}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Open photo ${i + 1} of ${images.length}`}
            >
              <Image source={{ uri }} style={{ width, height }} resizeMode="cover" />
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : (
        <View style={kit.heroPlaceholder}>
          <Ionicons name="image-outline" size={44} color={C.muted} />
          <Text style={kit.heroPlaceholderText}>No photos yet</Text>
        </View>
      )}

      <View
        style={[kit.heroTopRow, { top: insets.top + 10, left: 14 + insets.left, right: 14 + insets.right }]}
        pointerEvents="box-none"
      >
        <RoundAction icon="arrow-back" onPress={onBack} label="Go back" />
        <View style={kit.rowGap}>{actions}</View>
      </View>

      {images.length > 1 ? (
        <>
          <View style={kit.dots} pointerEvents="none">
            {images.slice(0, 8).map((_, i) => (
              <View key={i} style={[kit.dot, i === index && kit.dotActive]} />
            ))}
          </View>
          <TouchableOpacity
            style={kit.photoCount}
            activeOpacity={0.85}
            onPress={() => onOpenGallery(index)}
            accessibilityRole="button"
            accessibilityLabel="View all photos"
          >
            <Ionicons name="images-outline" size={13} color="#fff" />
            <Text style={kit.photoCountText}>
              {index + 1}/{images.length}
            </Text>
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  );
};

/* ===================================================================== */
/* SECTIONS                                                              */
/* ===================================================================== */

const Pill = ({ icon, label, tone = 'light' }) => (
  <View style={[kit.pill, tone === 'dark' && kit.pillDark, tone === 'accent' && kit.pillAccent]}>
    {icon ? <Ionicons name={icon} size={12} color={tone === 'light' ? C.ink : '#fff'} /> : null}
    <Text style={[kit.pillText, tone !== 'light' && kit.pillTextOnColor]}>{label}</Text>
  </View>
);

const Fact = ({ icon, value, label }) => (
  <View style={kit.fact}>
    <View style={kit.factIcon}>
      <Ionicons name={icon} size={20} color={C.primary} />
    </View>
    <Text style={kit.factValue}>{value}</Text>
    <Text style={kit.factLabel} numberOfLines={1}>
      {label}
    </Text>
  </View>
);

export const Section = ({ title, children, right }) => (
  <View style={[kit.section, SHADOW]}>
    <View style={kit.sectionHeader}>
      <Text style={kit.sectionTitle}>{title}</Text>
      {right || null}
    </View>
    {children}
  </View>
);

const DetailRow = ({ icon, label, value, last }) => (
  <View style={[kit.detailRow, last && { borderBottomWidth: 0 }]}>
    <View style={kit.detailLeft}>
      <Ionicons name={icon} size={17} color={C.muted} />
      <Text style={kit.detailLabel}>{label}</Text>
    </View>
    <Text style={kit.detailValue} numberOfLines={1}>
      {value}
    </Text>
  </View>
);

const STATUS_STYLES = {
  sold: 'closed',
  rented: 'closed',
  'under offer': 'pending',
};

export const SummaryCard = ({ property, likes, isOwner }) => {
  const created = toDate(property.createdAt);
  const rent = isRent(property);
  const category = getCategory(property);
  const facts = getFacts(property);
  const perUnit = getPricePerUnit(property, facts);
  const status = safeText(property.status).trim();
  const statusKind = STATUS_STYLES[status.toLowerCase()];

  const factItems = [
    facts.beds && { icon: 'bed-outline', value: facts.beds, label: 'Bedrooms' },
    facts.baths && { icon: 'water-outline', value: facts.baths, label: facts.bathsLabel },
    facts.area && { icon: 'expand-outline', value: formatArea(facts.area), label: facts.areaUnit },
    facts.units && { icon: 'storefront-outline', value: facts.units, label: 'Shops / units' },
    facts.floors && { icon: 'layers-outline', value: facts.floors, label: 'Floors' },
    facts.parking && { icon: 'car-outline', value: facts.parking, label: 'Parking' },
  ].filter(Boolean);

  return (
    <View style={[kit.summary, SHADOW]}>
      <View style={kit.badgeRow}>
        {property.purpose ? <Pill tone="dark" label={rent ? 'For rent' : 'For sale'} /> : null}
        {statusKind ? (
          <View style={statusKind === 'closed' ? kit.statusClosed : kit.statusPending}>
            <Text style={statusKind === 'closed' ? kit.statusClosedText : kit.statusPendingText}>
              {status}
            </Text>
          </View>
        ) : null}
        {property.featured ? <Pill tone="accent" icon="star" label="Featured" /> : null}
        {isNewListing(created) ? (
          <View style={kit.newBadge}>
            <Text style={kit.newBadgeText}>New</Text>
          </View>
        ) : null}
        <View style={kit.typeTag}>
          <Ionicons name={CATEGORY_ICONS[category]} size={12} color={C.primary} />
          <Text style={kit.typeTagText}>{safeText(property.type) || category}</Text>
        </View>
        {isOwner ? (
          <View style={kit.ownerTag}>
            <Ionicons name="person-circle-outline" size={13} color={C.primary} />
            <Text style={kit.ownerTagText}>Your listing</Text>
          </View>
        ) : null}
      </View>

      <Text style={kit.price}>
        {formatMoney(parsePrice(property.price), property.currency)}
        {rent ? <Text style={kit.priceUnit}> {getRentSuffix(property)}</Text> : null}
      </Text>
      {perUnit || property.priceNegotiable ? (
        <Text style={kit.priceNote}>
          {[perUnit, property.priceNegotiable ? 'Price negotiable' : ''].filter(Boolean).join('  ·  ')}
        </Text>
      ) : null}

      <Text style={kit.title}>{safeText(property.title) || 'Untitled property'}</Text>

      <View style={kit.rowStart}>
        <Ionicons name="location" size={16} color={C.accent} style={{ marginTop: 2 }} />
        <Text style={kit.location}>{safeText(property.location) || 'Location unavailable'}</Text>
      </View>

      <View style={[kit.rowCenter, { marginTop: 8, flexWrap: 'wrap', columnGap: 14, rowGap: 4 }]}>
        {created ? (
          <View style={kit.rowCenter}>
            <Ionicons name="time-outline" size={15} color={C.muted} />
            <Text style={kit.listedText}>Listed {timeAgo(created)}</Text>
          </View>
        ) : null}
        <View style={kit.rowCenter}>
          <Ionicons name="heart" size={15} color={C.danger} />
          <Text style={kit.listedText}>
            {likes} {likes === 1 ? 'like' : 'likes'}
          </Text>
        </View>
      </View>

      {factItems.length > 0 ? (
        <View style={kit.factsBar}>
          {factItems.map((f) => (
            <Fact key={f.label} icon={f.icon} value={f.value} label={f.label} />
          ))}
        </View>
      ) : null}
    </View>
  );
};

export const DescriptionSection = ({ text }) => {
  const [expanded, setExpanded] = useState(false);
  const description = safeText(text).trim();
  const isLong = description.length > DESCRIPTION_LIMIT;
  const shown =
    isLong && !expanded ? `${description.slice(0, DESCRIPTION_LIMIT).trim()}…` : description;

  return (
    <Section title="About this property">
      {description ? (
        <>
          <Text style={kit.description}>{shown}</Text>
          {isLong ? (
            <TouchableOpacity onPress={() => setExpanded((v) => !v)} hitSlop={8}>
              <Text style={kit.readMore}>{expanded ? 'Show less' : 'Read more'}</Text>
            </TouchableOpacity>
          ) : null}
        </>
      ) : (
        <Text style={kit.mutedText}>No description available.</Text>
      )}
    </Section>
  );
};

export const DetailsSection = ({ property }) => {
  const created = toDate(property.createdAt);
  const rent = isRent(property);
  const category = getCategory(property);
  const facts = getFacts(property);
  const perUnit = getPricePerUnit(property, facts);
  const id = (getPropertyId(property) || '—').slice(-8).toUpperCase();
  const money = formatMoney(parsePrice(property.price), property.currency);
  const fitLabel = category === 'Commercial' ? 'Fit-out' : 'Furnishing';

  const rows = [
    { icon: CATEGORY_ICONS[category], label: 'Category', value: category },
    property.type && { icon: 'home-outline', label: 'Property type', value: safeText(property.type) },
    property.purpose && {
      icon: 'pricetag-outline',
      label: 'Listing type',
      value: rent ? 'For rent' : 'For sale',
    },
    {
      icon: 'cash-outline',
      label: rent ? 'Rent' : 'Price',
      value: `${money}${rent ? ` ${getRentSuffix(property)}` : ''}`,
    },
    property.priceNegotiable && { icon: 'swap-horizontal-outline', label: 'Negotiable', value: 'Yes' },
    perUnit && { icon: 'calculator-outline', label: 'Price per unit', value: perUnit },
    facts.beds && { icon: 'bed-outline', label: 'Bedrooms', value: String(facts.beds) },
    facts.baths && { icon: 'water-outline', label: facts.bathsLabel, value: String(facts.baths) },
    facts.area && {
      icon: 'expand-outline',
      label: category === 'Land' ? 'Plot size' : 'Size',
      value: `${formatArea(facts.area)} ${facts.areaUnit}`,
    },
    facts.units && { icon: 'storefront-outline', label: 'Shops / units', value: String(facts.units) },
    facts.floors && { icon: 'layers-outline', label: 'Floors', value: String(facts.floors) },
    facts.parking && { icon: 'car-outline', label: 'Parking spaces', value: String(facts.parking) },
    property.furnishing && {
      icon: 'cube-outline',
      label: fitLabel,
      value: safeText(property.furnishing),
    },
    property.tenure && {
      icon: 'document-lock-outline',
      label: 'Ownership',
      value: safeText(property.tenure),
    },
    property.county && { icon: 'location-outline', label: 'County', value: safeText(property.county) },
    property.status && { icon: 'flag-outline', label: 'Status', value: safeText(property.status) },
    created && { icon: 'calendar-outline', label: 'Listed on', value: formatDate(created) },
    { icon: 'finger-print-outline', label: 'Listing ID', value: id },
  ].filter(Boolean);

  return (
    <Section title="Property details">
      <View style={kit.detailsBox}>
        {rows.map((row, i) => (
          <DetailRow key={row.label} {...row} last={i === rows.length - 1} />
        ))}
      </View>
    </Section>
  );
};

export const AmenitiesSection = ({ property }) => {
  const [showAll, setShowAll] = useState(false);
  const amenities = useMemo(() => getAmenities(property), [property]);
  if (!amenities.length) return null;

  const visible = showAll ? amenities : amenities.slice(0, AMENITY_PREVIEW);
  const title = getCategory(property) === 'Land' ? 'Land features' : 'Amenities & features';

  return (
    <Section title={title} right={<Text style={kit.countText}>{amenities.length}</Text>}>
      <View style={kit.amenityGrid}>
        {visible.map((a) => (
          <View key={a} style={kit.amenity}>
            <Ionicons name={getAmenityIcon(a)} size={16} color={C.primary} />
            <Text style={kit.amenityText} numberOfLines={1}>
              {a}
            </Text>
          </View>
        ))}
      </View>
      {amenities.length > AMENITY_PREVIEW ? (
        <TouchableOpacity onPress={() => setShowAll((v) => !v)} hitSlop={8}>
          <Text style={kit.readMore}>
            {showAll ? 'Show fewer' : `Show all ${amenities.length}`}
          </Text>
        </TouchableOpacity>
      ) : null}
    </Section>
  );
};

export const LocationSection = ({ property, onOpenMap }) => {
  const nearby = useMemo(() => getNearbyPlaces(property), [property]);
  const location = safeText(property.location);
  const pin = useMemo(() => getPinnedCoords(property), [property]);

  return (
    <Section title="Location">
      <View style={kit.rowStart}>
        <View style={kit.locationIcon}>
          <Ionicons name="location" size={18} color={C.primary} />
        </View>
        <Text style={kit.locationFull}>{location || 'Location unavailable'}</Text>
      </View>

      {nearby.length > 0 ? (
        <View style={kit.nearbyBlock}>
          <Text style={kit.subLabel}>Nearby places</Text>
          {nearby.map((place, i) => (
            <View key={`${place}-${i}`} style={kit.nearbyRow}>
              <Ionicons name="navigate-outline" size={15} color={C.muted} />
              <Text style={kit.nearbyText}>{place}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {location || pin ? (
        <TouchableOpacity
          style={kit.outlineButton}
          onPress={() => onOpenMap(location, pin)}
          activeOpacity={0.85}
        >
          <Ionicons name={pin ? 'location' : 'map-outline'} size={18} color={C.primary} />
          <Text style={kit.outlineButtonText}>{pin ? 'View pinned location' : 'View on map'}</Text>
        </TouchableOpacity>
      ) : null}
    </Section>
  );
};

export const VideoButton = ({ url }) =>
  url ? (
    <View style={kit.videoWrap}>
      <TouchableOpacity
        style={kit.videoButton}
        onPress={() => openVideoLink(url)}
        activeOpacity={0.85}
      >
        <Ionicons name="play-circle" size={22} color="#fff" />
        <Text style={kit.videoButtonText}>Watch property video</Text>
      </TouchableOpacity>
    </View>
  ) : null;

/** `children` render under the role line (phone number, sign-in hint…). */
export const AgentSection = ({ property, children }) => {
  const name = getAgentName(property);
  const verified = property.verified || property.agentVerified;
  const role = getListerRole(property);

  return (
    <Section title="Listed by">
      <View style={kit.agentRow}>
        <View style={kit.agentAvatar}>
          <Text style={kit.agentAvatarText}>{(name || 'A').charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <View style={kit.rowCenter}>
            <Text style={kit.agentName} numberOfLines={1}>
              {name || 'Property agent'}
            </Text>
            {verified ? (
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={C.primary}
                style={{ marginLeft: 5 }}
              />
            ) : null}
          </View>
          <Text style={kit.agentSub}>{verified ? `Verified · ${role}` : role}</Text>
          {children}
        </View>
      </View>
    </Section>
  );
};

/* ===================================================================== */
/* STYLES                                                                */
/* ===================================================================== */

export const kit = StyleSheet.create({
  /* Layout helpers */
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  rowStart: { flexDirection: 'row', alignItems: 'flex-start' },
  rowGap: { flexDirection: 'row', gap: 8 },

  /* State screens */
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.bg,
    padding: 24,
  },
  loadingText: { marginTop: 12, fontSize: 14, color: C.muted },
  emptyIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { marginTop: 18, fontSize: 19, fontWeight: '800', color: C.ink },
  emptyText: { marginTop: 8, textAlign: 'center', fontSize: 14, lineHeight: 21, color: C.muted },
  emptyButton: {
    marginTop: 20,
    paddingHorizontal: 22,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emptyLink: { color: C.primary, fontSize: 14, fontWeight: '700' },

  /* Hero */
  hero: { backgroundColor: '#DCE4E3' },
  heroPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heroPlaceholderText: { marginTop: 6, fontSize: 13, color: C.muted },
  heroTopRow: {
    position: 'absolute',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roundAction: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  likePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.95)',
  },
  likeText: { fontSize: 13.5, fontWeight: '800', color: C.ink },
  dots: {
    position: 'absolute',
    bottom: 44,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)' },
  dotActive: { width: 18, backgroundColor: '#fff' },
  photoCount: {
    position: 'absolute',
    bottom: 44,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: 'rgba(10,25,24,0.7)',
  },
  photoCountText: { color: '#fff', fontSize: 12, fontWeight: '700' },

  /* Pills & tags */
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: C.bg,
  },
  pillDark: { backgroundColor: C.primaryDark },
  pillAccent: { backgroundColor: C.accent },
  pillText: { fontSize: 12, fontWeight: '700', color: C.ink },
  pillTextOnColor: { color: '#fff' },
  newBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: C.accentSoft,
  },
  newBadgeText: { fontSize: 12, fontWeight: '700', color: C.accent },
  statusClosed: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: C.dangerSoft,
  },
  statusClosedText: { fontSize: 12, fontWeight: '700', color: C.danger },
  statusPending: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: C.accentSoft,
  },
  statusPendingText: { fontSize: 12, fontWeight: '700', color: C.accent },
  typeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.sm,
    backgroundColor: C.primarySoft,
  },
  typeTagText: { fontSize: 12, fontWeight: '700', color: C.primary },
  ownerTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  ownerTagText: { fontSize: 12, fontWeight: '700', color: C.primary },

  /* Summary card (overlaps hero) */
  summary: {
    marginHorizontal: 16,
    marginTop: -28,
    padding: 18,
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  price: { fontSize: 27, fontWeight: '800', color: C.primary },
  priceUnit: { fontSize: 14, fontWeight: '600', color: C.muted },
  priceNote: { marginTop: 3, fontSize: 12.5, fontWeight: '600', color: C.muted },
  title: { marginTop: 8, fontSize: 19, lineHeight: 26, fontWeight: '700', color: C.ink },
  location: { flex: 1, marginLeft: 6, marginTop: 8, fontSize: 14, lineHeight: 20, color: C.body },
  listedText: { marginLeft: 5, fontSize: 12.5, color: C.muted },

  factsBar: {
    marginTop: 16,
    paddingTop: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 16,
    borderTopWidth: 1,
    borderColor: C.line,
  },
  fact: { width: '25%', alignItems: 'center' },
  factIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  factValue: { marginTop: 8, fontSize: 16, fontWeight: '800', color: C.ink },
  factLabel: { marginTop: 1, fontSize: 11.5, color: C.muted },

  /* Sections */
  section: {
    marginHorizontal: 16,
    marginTop: 14,
    padding: 18,
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: C.ink },
  countText: {
    minWidth: 26,
    textAlign: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: R.pill,
    overflow: 'hidden',
    backgroundColor: C.primarySoft,
    color: C.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  description: { fontSize: 14.5, lineHeight: 23, color: C.body },
  mutedText: { fontSize: 14, color: C.muted },
  readMore: { marginTop: 10, fontSize: 13.5, fontWeight: '700', color: C.primary },

  /* Details table */
  detailsBox: { borderRadius: R.md, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  detailRow: {
    minHeight: 48,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    backgroundColor: C.surface,
  },
  detailLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailLabel: { fontSize: 14, color: C.muted, fontWeight: '600' },
  detailValue: { flexShrink: 1, marginLeft: 12, fontSize: 14, color: C.ink, fontWeight: '700' },

  /* Amenities */
  amenityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amenity: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: R.pill,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  amenityText: { flexShrink: 1, fontSize: 13, color: C.body, fontWeight: '600' },

  /* Location */
  locationIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  locationFull: { flex: 1, fontSize: 14.5, lineHeight: 21, color: C.body, paddingTop: 8 },
  nearbyBlock: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line },
  subLabel: { fontSize: 13, fontWeight: '700', color: C.ink, marginBottom: 6 },
  nearbyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  nearbyText: { flex: 1, fontSize: 13.5, color: C.body },
  outlineButton: {
    marginTop: 16,
    height: 46,
    borderRadius: R.md,
    borderWidth: 1.5,
    borderColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  outlineButtonText: { color: C.primary, fontSize: 14.5, fontWeight: '700' },

  /* Video */
  videoWrap: { marginHorizontal: 16, marginTop: 14 },
  videoButton: {
    height: 50,
    borderRadius: R.md,
    backgroundColor: C.ink,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  videoButtonText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  /* Agent */
  agentRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  agentAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  agentAvatarText: { fontSize: 20, fontWeight: '800', color: C.primary },
  agentName: { flexShrink: 1, fontSize: 16, fontWeight: '800', color: C.ink },
  agentSub: { marginTop: 3, fontSize: 12.5, color: C.muted },
  agentExtra: { marginTop: 3, fontSize: 12.5, fontWeight: '700', color: C.primary },

  /* Action bar */
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  barPrimary: {
    flex: 1,
    height: 50,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  barPrimaryBusy: { opacity: 0.75 },
  barPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  barIcon: {
    width: 50,
    height: 50,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Gallery */
  gallery: { flex: 1, backgroundColor: '#050D0D' },
  galleryHeader: {
    minHeight: 64,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  galleryClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  gallerySub: { marginTop: 2, color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  galleryCounter: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
import React, {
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
  Easing,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';

import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../contexts/AuthContext';
import { PROPERTIES_API } from '../config/api';
import LocationPickerModal from '../components/LocationPickerModal';
import { KENYA_COUNTIES, buildLocation, fitAddress, isInKenya } from '../utils/location';

/*
|--------------------------------------------------------------------------
| DESIGN SYSTEM
|--------------------------------------------------------------------------
|
| Tokens (colour, spacing, radius, type, elevation) and a small set of
| reusable components: Section, Field, TextField, Select, Segmented, Chip,
| Button, Stepper. Every screen element below is built from these, so the
| look stays consistent.
|
| NOTE: move this whole block (tokens + components) into src/ui/ and import it
| from every screen (PropertiesList, Profile, AddProperty ...) to share it.
|
*/

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
  lineStrong: '#CFDDE1',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#12805C',
  successSoft: '#E4F6EF',
  warn: '#B54708',
  warnSoft: '#FFF4E5',
  overlay: 'rgba(10,45,54,0.55)',
  focusRing: 'rgba(27,112,137,0.16)',
};

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 };

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const TYPE = {
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.2 },
  sheetTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800' },
  section: { fontSize: 15.5, lineHeight: 21, fontWeight: '700' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  input: { fontSize: 15, fontWeight: '400' },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: '500' },
  button: { fontSize: 14.5, fontWeight: '700' },
};

/*
 * Card elevation. On iOS a shadow is clipped when `overflow: 'hidden'` is on
 * the SAME view, so shadowed views never clip their own children.
 */
const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

const SHEET_SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
  },
  android: { elevation: 16 },
});

/* ---------- Layout pieces ---------- */

const Section = ({ id, icon, title, hint, onMeasure, children }) => (
  <View
    style={[styles.section, SHADOW]}
    onLayout={(e) => onMeasure?.(id, e.nativeEvent.layout.y)}
  >
    <View style={styles.sectionHeader}>
      <View style={styles.sectionIcon}>
        <Ionicons name={icon} size={18} color={C.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </Text>
        {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
      </View>
    </View>
    {children}
  </View>
);

const FieldError = ({ message }) =>
  message ? (
    <View style={styles.errorRow} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle" size={14} color={C.danger} />
      <Text style={styles.errorText}>{message}</Text>
    </View>
  ) : null;

/* Label + control + error / helper text, with consistent spacing. */
const Field = ({ label, required, right, error, help, style, children }) => (
  <View style={[styles.field, style]}>
    {label ? (
      <View style={styles.labelRow}>
        <Text style={styles.label}>
          {label}
          {required ? <Text style={styles.required}> *</Text> : null}
        </Text>
        {right}
      </View>
    ) : null}
    {children}
    {error ? <FieldError message={error} /> : help ? <Text style={styles.fieldHelp}>{help}</Text> : null}
  </View>
);

/* ---------- Inputs ---------- */

/* Text input with icon, focus ring, error and disabled states. */
const TextField = ({
  icon,
  right,
  error,
  disabled,
  multiline,
  style,
  inputStyle,
  onFocus,
  onBlur,
  ...props
}) => {
  const [focused, setFocused] = useState(false);

  return (
    <View
      style={[
        styles.inputBox,
        multiline && styles.inputMultiline,
        focused && styles.inputFocused,
        error && styles.inputError,
        disabled && styles.inputDisabled,
        style,
      ]}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={18}
          color={focused ? C.primary : C.muted}
          style={multiline ? styles.inputIconTop : null}
        />
      ) : null}
      <TextInput
        placeholderTextColor={C.muted}
        style={[styles.inputText, multiline && styles.textArea, inputStyle]}
        multiline={multiline}
        editable={!disabled}
        textAlignVertical={multiline ? 'top' : 'center'}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...props}
      />
      {right}
    </View>
  );
};

const BUTTON_VARIANTS = {
  primary: { bg: C.primary, fg: '#fff' },
  soft: { bg: C.primarySoft, fg: C.primary },
  danger: { bg: C.dangerSoft, fg: C.danger },
};

const Button = ({
  label,
  icon,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  right,
  style,
  textStyle,
  a11y,
}) => {
  const v = BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary;
  return (
    <TouchableOpacity
      style={[styles.button, { backgroundColor: v.bg }, (disabled || loading) && styles.disabled, style]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={a11y || label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
    >
      {loading ? (
        <ActivityIndicator size="small" color={v.fg} />
      ) : icon ? (
        <Ionicons name={icon} size={19} color={v.fg} />
      ) : null}
      <Text style={[styles.buttonText, { color: v.fg }, textStyle]}>{label}</Text>
      {right}
    </TouchableOpacity>
  );
};

/* Segmented control. options: [{ key, label, icon? }] */
const Segmented = ({ options, value, onChange }) => (
  <View style={styles.segment} accessibilityRole="radiogroup">
    {options.map((o) => {
      const active = value === o.key;
      return (
        <TouchableOpacity
          key={o.key}
          style={[styles.segmentItem, active && styles.segmentItemActive]}
          onPress={() => onChange(o.key)}
          activeOpacity={0.85}
          accessibilityRole="radio"
          accessibilityState={{ selected: active, checked: active }}
          accessibilityLabel={o.label}
        >
          {o.icon ? <Ionicons name={o.icon} size={17} color={active ? '#fff' : C.muted} /> : null}
          <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{o.label}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

/* Selectable pill (amenities). */
const Chip = ({ label, active, onPress }) => (
  <TouchableOpacity
    style={[styles.chip, active && styles.chipActive]}
    onPress={onPress}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityState={{ selected: active }}
    accessibilityLabel={label}
  >
    <Ionicons
      name={active ? 'checkmark-circle' : 'add-circle-outline'}
      size={16}
      color={active ? '#fff' : C.muted}
    />
    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
  </TouchableOpacity>
);

const Stepper = ({ icon, label, value, onChange, max = 20 }) => (
  <View style={styles.stepper}>
    <View style={styles.stepperLeft}>
      <View style={styles.stepperIcon}>
        <Ionicons name={icon} size={18} color={C.primary} />
      </View>
      <Text style={styles.stepperLabel}>{label}</Text>
    </View>
    <View style={styles.stepperControls}>
      <TouchableOpacity
        style={[styles.stepBtn, value <= 0 && styles.disabled]}
        onPress={() => onChange(Math.max(0, value - 1))}
        disabled={value <= 0}
        hitSlop={6}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label}`}
      >
        <Ionicons name="remove" size={18} color={C.primary} />
      </TouchableOpacity>
      <Text style={styles.stepValue} accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Text>
      <TouchableOpacity
        style={[styles.stepBtn, value >= max && styles.disabled]}
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        hitSlop={6}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label}`}
      >
        <Ionicons name="add" size={18} color={C.primary} />
      </TouchableOpacity>
    </View>
  </View>
);

/*
|--------------------------------------------------------------------------
| SELECT (dropdown)
|--------------------------------------------------------------------------
|
| A field that opens a bottom sheet:
|   - slides up with a fading backdrop, and slides down on close
|   - swipe the handle / title down, tap the backdrop, tap X or press the
|     Android back button to dismiss
|   - opens scrolled to the selected option, which is highlighted
|   - optional search (counties); the sheet moves above the keyboard so the
|     list is never hidden behind it
|   - optional "Clear selection" row for optional fields
|   - fixed row height, so long lists scroll smoothly
|
| options: array of strings or { value, label }.
|
*/

const ROW_HEIGHT = 52;

/* Keyboard height. Only mounted while a sheet is open. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => setHeight(e.endCoordinates?.height || 0));
    const hideSub = Keyboard.addListener(hideEvent, () => setHeight(0));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return height;
}

const SelectSheet = ({
  title,
  items,
  value,
  searchable,
  searchPlaceholder,
  allowClear,
  onSelect,
  onDismiss,
}) => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();

  const translateY = useRef(new Animated.Value(height)).current;
  const closingRef = useRef(false);
  const closeRef = useRef(() => {});

  const [query, setQuery] = useState('');

  // Slide in.
  useEffect(() => {
    Animated.timing(translateY, {
      toValue: 0,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [translateY]);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    Keyboard.dismiss();
    Animated.timing(translateY, {
      toValue: height,
      duration: 200,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onDismiss());
  }, [translateY, height, onDismiss]);

  closeRef.current = close;

  // Swipe down on the handle / title to dismiss.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
        onPanResponderMove: (_, g) => {
          if (g.dy > 0) translateY.setValue(g.dy);
        },
        onPanResponderRelease: (_, g) => {
          if (g.dy > 90 || g.vy > 0.9) {
            closeRef.current();
          } else {
            Animated.spring(translateY, {
              toValue: 0,
              bounciness: 0,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateY, { toValue: 0, bounciness: 0, useNativeDriver: true }).start();
        },
      }),
    [translateY]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => i.label.toLowerCase().includes(q)) : items;
  }, [items, query]);

  // Opens scrolled so the selected option is visible near the top.
  const initialIndex = useMemo(() => {
    const idx = items.findIndex((i) => i.value === value);
    return idx > 2 ? idx - 1 : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const backdropOpacity = translateY.interpolate({
    inputRange: [0, height],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const keyboardOpen = keyboardHeight > 0;
  const maxSheetHeight = keyboardOpen ? height - insets.top - 16 : height * 0.8;
  const sheetSize = searchable ? { height: maxSheetHeight } : { maxHeight: maxSheetHeight };
  const bottomPad = keyboardOpen ? keyboardHeight + SPACE.sm : Math.max(insets.bottom, SPACE.md);

  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={close}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.modalRoot}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]}>
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            SHEET_SHADOW,
            sheetSize,
            { paddingBottom: bottomPad, transform: [{ translateY }] },
          ]}
        >
          <View {...pan.panHandlers}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle} numberOfLines={1}>
                {title}
              </Text>
              <TouchableOpacity
                style={styles.sheetClose}
                onPress={close}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={20} color={C.ink} />
              </TouchableOpacity>
            </View>
          </View>

          {searchable ? (
            <TextField
              icon="search-outline"
              value={query}
              onChangeText={setQuery}
              placeholder={searchPlaceholder}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              style={styles.sheetSearch}
              accessibilityLabel={searchPlaceholder}
              right={
                query ? (
                  <TouchableOpacity
                    onPress={() => setQuery('')}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                  >
                    <Ionicons name="close-circle" size={18} color={C.muted} />
                  </TouchableOpacity>
                ) : null
              }
            />
          ) : null}

          <FlatList
            style={styles.sheetList}
            data={filtered}
            keyExtractor={(item) => String(item.value)}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            initialScrollIndex={!query && initialIndex !== undefined ? initialIndex : undefined}
            getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
            ListEmptyComponent={
              <View style={styles.sheetEmptyWrap}>
                <Ionicons name="search-outline" size={26} color={C.muted} />
                <Text style={styles.sheetEmpty}>No matches found</Text>
              </View>
            }
            ListFooterComponent={
              allowClear && value ? (
                <TouchableOpacity
                  style={styles.sheetClear}
                  onPress={() => {
                    onSelect('');
                    close();
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Clear selection"
                >
                  <Ionicons name="close-circle-outline" size={18} color={C.danger} />
                  <Text style={styles.sheetClearText}>Clear selection</Text>
                </TouchableOpacity>
              ) : null
            }
            renderItem={({ item }) => {
              const active = item.value === value;
              return (
                <TouchableOpacity
                  style={[styles.sheetRow, active && styles.sheetRowActive]}
                  onPress={() => {
                    onSelect(item.value);
                    close();
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={item.label}
                >
                  <Text
                    style={[styles.sheetRowText, active && styles.sheetRowTextActive]}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                  {active ? <Ionicons name="checkmark" size={20} color={C.primary} /> : null}
                </TouchableOpacity>
              );
            }}
          />
        </Animated.View>
      </View>
    </Modal>
  );
};

const Select = ({
  value,
  options,
  onChange,
  placeholder = 'Select',
  title,
  icon,
  error,
  searchable = false,
  searchPlaceholder = 'Search',
  allowClear = false,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);

  const items = useMemo(
    () => options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)),
    [options]
  );
  const selected = items.find((i) => i.value === value);
  const sheetTitle = title || placeholder;

  const handleDismiss = useCallback(() => setOpen(false), []);

  return (
    <>
      <TouchableOpacity
        style={[
          styles.inputBox,
          open && styles.inputFocused,
          error && styles.inputError,
          disabled && styles.inputDisabled,
        ]}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        disabled={disabled}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={selected ? `${sheetTitle}, ${selected.label}` : sheetTitle}
        accessibilityHint="Opens a list of options"
        accessibilityState={{ expanded: open, disabled }}
      >
        {icon ? <Ionicons name={icon} size={18} color={open ? C.primary : C.muted} /> : null}
        <Text style={[styles.selectText, !selected && styles.selectPlaceholder]} numberOfLines={1}>
          {selected ? selected.label : placeholder}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.muted} />
      </TouchableOpacity>

      {open ? (
        <SelectSheet
          title={sheetTitle}
          items={items}
          value={value}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
          allowClear={allowClear}
          onSelect={onChange}
          onDismiss={handleDismiss}
        />
      ) : null}
    </>
  );
};

/*
|--------------------------------------------------------------------------
| CONFIG  (keep in sync with validators/property.validator.js on the server)
|--------------------------------------------------------------------------
*/

const MAX_TOTAL_IMAGES = 7;
const MIN_TOTAL_IMAGES = 1;
const MAX_NAME_LENGTH = 90;
const MAX_AREA_LENGTH = 80;
const MAX_DESCRIPTION_WORDS = 400;
const MIN_DESCRIPTION_WORDS = 10;
const MAX_STEPPER = 20;

// Keep this at or below the file-size limit set in the backend's lib/spacesMulter.js.
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

const CATEGORIES = [
  { key: 'Residential', label: 'Residential', icon: 'home-outline' },
  { key: 'Commercial', label: 'Commercial', icon: 'storefront-outline' },
  { key: 'Land', label: 'Land', icon: 'map-outline' },
];

const PROPERTY_TYPES = {
  Residential: [
    'Apartment', 'Bedsitter', 'Studio', 'Maisonette', 'Townhouse', 'Bungalow',
    'Villa', 'Mansion', 'Penthouse', 'Duplex', 'Cottage', 'Farmhouse',
    'Loft', 'Condo', 'Mobile Home',
  ],
  Commercial: [
    'Shop', 'Shopping Mall', 'Retail Space', 'Showroom', 'Office Space',
    'Co-working Space', 'Commercial Building', 'Restaurant / Café', 'Hotel',
    'Warehouse', 'Industrial', 'Petrol Station', 'Commercial Property',
  ],
  Land: [
    'Residential Plot', 'Commercial Plot', 'Agricultural Land',
    'Industrial Land', 'Land',
  ],
};

const CURRENCIES = ['KES', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'];

const PURPOSES = [
  { key: 'BUY', label: 'For sale', icon: 'pricetag-outline' },
  { key: 'RENT', label: 'For rent', icon: 'key-outline' },
];

const RENT_PERIODS = [
  { value: 'MONTH', label: 'Per month' },
  { value: 'YEAR', label: 'Per year' },
  { value: 'SQFT_MONTH', label: 'Per sq ft / month', commercialOnly: true },
];

const AREA_UNITS = {
  Residential: ['sq ft', 'm²'],
  Commercial: ['sq ft', 'm²'],
  Land: ['acres', 'hectares', 'sq ft', 'm²'],
};

const STATUS_OPTIONS = {
  BUY: ['Available', 'Under offer', 'Sold'],
  RENT: ['Available', 'Under offer', 'Rented'],
};

const FURNISHING = {
  Residential: { label: 'Furnishing', options: ['Unfurnished', 'Semi-furnished', 'Furnished'] },
  Commercial: { label: 'Fit-out', options: ['Bare shell', 'Partly fitted', 'Fully fitted'] },
  Land: null,
};

const TENURE_OPTIONS = ['Freehold', 'Leasehold', 'Sectional title', 'Community / group title'];

const LISTER_ROLES = ['Owner', 'Agent', 'Developer', 'Property manager'];

const AMENITIES = {
  Residential: [
    'Wi-Fi', 'Parking', 'Swimming pool', 'Gym', 'Security', 'CCTV',
    'Gated community', 'Garden', 'Balcony', 'Borehole water',
    'Backup generator', 'Solar power', 'Lift', 'Pet friendly',
    'Air conditioning', 'Servant quarter',
  ],
  Commercial: [
    '24/7 security', 'CCTV', 'Ample parking', 'Loading bay', 'Lift',
    'Backup generator', 'Three-phase power', 'Borehole water',
    'Fire safety system', 'Air conditioning', 'High-speed internet',
    'Reception area', 'Disability access', 'Solar power', 'Signage space',
    'High footfall',
  ],
  Land: [
    'Title deed ready', 'Fenced', 'Gated', 'Road access', 'Water on site',
    'Electricity nearby', 'Sewer connection', 'Surveyed / beacons',
    'Flat terrain', 'Near tarmac',
  ],
};

const ALL_PREDEFINED_AMENITIES = new Set(Object.values(AMENITIES).flat());

// expo-image-picker (SDK 52+) takes media types as an array. The old
// MediaTypeOptions enum is deprecated and logs a warning on every read.
const IMAGE_TYPES = ['images'];
const VIDEO_TYPES = ['videos'];

// Which card each field lives in (used to scroll to the first problem).
// The property name is stored under the `title` key to match the server.
const FIELD_SECTION = {
  title: 'basics',
  county: 'location',
  neighbourhood: 'location',
  type: 'basics',
  price: 'price',
  area: 'specs',
  units: 'specs',
  floors: 'specs',
  description: 'details',
  nearbyPlaces: 'details',
  images: 'photos',
  video: 'video',
  agentName: 'contact',
  agentPhone: 'contact',
};

const COPY = {
  Residential: {
    nameLabel: 'Property name',
    namePlaceholder: 'e.g. Palm Court Residences',
    descPlaceholder: 'Describe the property, its condition and its main selling points.',
  },
  Commercial: {
    nameLabel: 'Property / building name',
    namePlaceholder: 'e.g. Westgate Business Centre',
    descPlaceholder:
      'Describe the premises, layout, visibility or footfall, and suitable business uses.',
  },
  Land: {
    nameLabel: 'Listing title',
    namePlaceholder: 'e.g. Prime half-acre plot, Kiambu Road',
    descPlaceholder: 'Describe the plot, terrain, access, utilities and surrounding development.',
  },
};

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const isValidHttpUrl = (value) => {
  try {
    const { protocol } = new URL(String(value).trim());
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const countWords = (text) => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
};

const cleanNumberText = (text) => text.replace(/,/g, '').trim();

const isPositiveNumber = (text) => {
  const clean = cleanNumberText(text);
  return /^\d+(\.\d+)?$/.test(clean) && parseFloat(clean) > 0;
};

const isWholeNumber = (text) => /^\d+$/.test(text.trim());

// Returns E.164 (+254712345678) or null. Same rules as the server.
const normalizePhone = (text) => {
  const cleaned = text.trim().replace(/[\s\-().]/g, '');
  if (/^\+[1-9]\d{6,14}$/.test(cleaned)) return cleaned;
  if (/^0\d{9}$/.test(cleaned)) return `+254${cleaned.slice(1)}`; // Kenyan local format
  if (/^254\d{9}$/.test(cleaned)) return `+${cleaned}`;
  return null;
};

// 24 hex chars. The server uses it as the listing id, which makes retries safe.
const makeRequestId = () => {
  const hex = (n) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return Math.floor(Date.now() / 1000).toString(16).padStart(8, '0') + hex(16);
};

/*
|--------------------------------------------------------------------------
| MEDIA PIECES
|--------------------------------------------------------------------------
*/

const PhotoTile = ({ uri, isCover, source, onRemove }) => {
  const [failed, setFailed] = useState(false);

  return (
    <View style={styles.tile}>
      {failed ? (
        <View style={styles.tileBroken}>
          <Ionicons name="image-outline" size={22} color={C.muted} />
          <Text style={styles.tileBrokenText}>Unavailable</Text>
        </View>
      ) : (
        <Image
          source={{ uri }}
          style={styles.tileImage}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      )}
      {isCover ? (
        <View style={styles.coverPill}>
          <Text style={styles.coverPillText}>Cover</Text>
        </View>
      ) : null}
      <View style={styles.sourceBadge}>
        <Ionicons
          name={source === 'url' ? 'link' : 'phone-portrait-outline'}
          size={11}
          color="#fff"
        />
      </View>
      <TouchableOpacity
        style={styles.tileRemove}
        onPress={onRemove}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Remove photo"
      >
        <Ionicons name="close" size={14} color="#fff" />
      </TouchableOpacity>
    </View>
  );
};

const UrlRow = ({ value, onChangeText, onAdd, placeholder, disabled }) => (
  <View style={styles.row}>
    <TextField
      icon="link-outline"
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType="url"
      disabled={disabled}
      returnKeyType="done"
      onSubmitEditing={onAdd}
      style={{ flex: 1 }}
    />
    <Button
      label="Add"
      onPress={onAdd}
      disabled={disabled}
      a11y="Add link"
      style={styles.addButton}
    />
  </View>
);

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function AddProperty() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const scrollRef = useRef(null);
  const sectionY = useRef({});
  const prefilledRef = useRef(false);
  const submittedRef = useRef(false);

  /* ---------- Form state ---------- */

  const [purpose, setPurpose] = useState('BUY');
  const [category, setCategory] = useState('Residential');
  const [type, setType] = useState('');
  const [title, setTitle] = useState(''); // property name
  const [county, setCounty] = useState('');
  const [neighbourhood, setNeighbourhood] = useState('');
  const [coords, setCoords] = useState(null); // { latitude, longitude } from the map picker
  const [pinInfo, setPinInfo] = useState(null); // { county, neighbourhood, formatted } the map found
  const [pickerOpen, setPickerOpen] = useState(false);
  const [status, setStatus] = useState('Available');

  const [currency, setCurrency] = useState('KES');
  const [price, setPrice] = useState('');
  const [rentPeriod, setRentPeriod] = useState('MONTH');
  const [negotiable, setNegotiable] = useState(false);

  const [bedrooms, setBedrooms] = useState(0);
  const [bathrooms, setBathrooms] = useState(0); // washrooms for commercial
  const [parking, setParking] = useState(0);
  const [area, setArea] = useState('');
  const [areaUnit, setAreaUnit] = useState('sq ft');
  const [units, setUnits] = useState(''); // number of shops / units
  const [floors, setFloors] = useState('');
  const [furnishing, setFurnishing] = useState('');
  const [tenure, setTenure] = useState('');

  const [amenities, setAmenities] = useState([]);
  const [customAmenity, setCustomAmenity] = useState('');

  const [description, setDescription] = useState('');
  const [nearbyPlaces, setNearbyPlaces] = useState('');

  const [listerRole, setListerRole] = useState('Agent');
  const [agentName, setAgentName] = useState('');
  const [agentPhone, setAgentPhone] = useState('');

  // Device-picked images + images added by link (combined cap).
  const [images, setImages] = useState([]);
  const [imageUrls, setImageUrls] = useState([]);
  const [imageUrlInput, setImageUrlInput] = useState('');

  // Video: one device video OR one link, never both. Required.
  const [video, setVideo] = useState(null);
  const [videoMime, setVideoMime] = useState(null);
  const [externalVideoUrl, setExternalVideoUrl] = useState(null);
  const [videoUrlInput, setVideoUrlInput] = useState('');

  const [errors, setErrors] = useState({});
  const [userId, setUserId] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const isResidential = category === 'Residential';
  const isCommercial = category === 'Commercial';
  const isLand = category === 'Land';
  const copy = COPY[category];
  const furnishingConfig = FURNISHING[category];

  const descriptionWordCount = useMemo(() => countWords(description), [description]);
  const nearbyList = useMemo(
    () => nearbyPlaces.split(',').map((p) => p.trim()).filter(Boolean),
    [nearbyPlaces]
  );
  const totalImages = images.length + imageUrls.length;

  const rentPeriodOptions = useMemo(
    () => RENT_PERIODS.filter((p) => !p.commercialOnly || isCommercial),
    [isCommercial]
  );

  const isDirty = useMemo(
    () =>
      !!(
        title || county || neighbourhood || type || price || description || nearbyPlaces ||
        area || units || floors || coords || images.length || imageUrls.length || video ||
        externalVideoUrl || amenities.length
      ),
    [title, county, neighbourhood, type, price, description, nearbyPlaces, area, units, floors, coords, images, imageUrls, video, externalVideoUrl, amenities]
  );

  const clearError = useCallback(
    (key) => setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev)),
    []
  );

  const bind = (setter, key) => (value) => {
    setter(value);
    clearError(key);
  };

  const measureSection = useCallback((id, y) => {
    sectionY.current[id] = y;
  }, []);

  /* ---------- Hide the bottom tab bar on this screen ---------- */

  useLayoutEffect(() => {
    const hidden = { display: 'none' };
    const parent = navigation.getParent();

    navigation.setOptions({ headerShown: false, tabBarStyle: hidden });
    parent?.setOptions({ tabBarStyle: hidden });

    return () => {
      // Restore the default tab bar when leaving this screen.
      parent?.setOptions({ tabBarStyle: undefined });
    };
  }, [navigation]);

  /* ---------- Auth ---------- */

  const { user: authUser } = useAuth();

  useEffect(() => {
    setUserId(authUser?.id ? String(authUser.id) : null);
    setAuthReady(true);

    // Prefill contact details once so the agent only edits if needed.
    if (authUser && !prefilledRef.current) {
      prefilledRef.current = true;
      setAgentName((cur) => cur || authUser.fullName || authUser.username || '');
      setAgentPhone((cur) => cur || authUser.phoneNumber || '');
    }
  }, [authUser]);

  /* ---------- Keep dependent fields valid ---------- */

  useEffect(() => {
    if (!STATUS_OPTIONS[purpose].includes(status)) setStatus('Available');
  }, [purpose, status]);

  const changeCategory = (next) => {
    if (next === category) return;

    setCategory(next);
    setType('');
    clearError('type');
    clearError('area');
    setAreaUnit(AREA_UNITS[next][0]);
    setRentPeriod('MONTH');
    setFurnishing('');
    setBedrooms(0);
    setBathrooms(0);
    setUnits('');
    setFloors('');
    if (next === 'Land') setParking(0);

    // Drop predefined amenities that belong to another category; keep custom ones.
    setAmenities((prev) =>
      prev.filter((a) => !ALL_PREDEFINED_AMENITIES.has(a) || AMENITIES[next].includes(a))
    );
  };

  /* ---------- Map picker ---------- */

  // The pin is the source of truth: when the map can name the county and area,
  // the form fields are filled in (and can still be edited afterwards).
  const handleMapConfirm = ({
    latitude,
    longitude,
    county: pickedCounty,
    neighbourhood: pickedArea,
    address: pickedAddress,
    formatted,
  }) => {
    setCoords({ latitude, longitude });
    setPinInfo({
      county: pickedCounty || '',
      neighbourhood: pickedArea || '',
      address: pickedAddress || '',
      formatted: formatted || '',
    });

    if (pickedCounty) {
      setCounty(pickedCounty);
      clearError('county');
    }
    // The pin supplies the full street-level address, not just the estate name.
    const fullAddress = pickedAddress || pickedArea;
    if (fullAddress) {
      setNeighbourhood(fitAddress(fullAddress, MAX_AREA_LENGTH));
      clearError('neighbourhood');
    }

    setPickerOpen(false);
  };

  const removePin = () => {
    setCoords(null);
    setPinInfo(null);
  };

  // The pin and the county dropdown disagree: offer a one-tap fix.
  const pinCountyMismatch =
    !!coords && !!pinInfo?.county && !!county && pinInfo.county !== county;

  /* ---------- Protect unsaved work ---------- */

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (!isDirty || submittedRef.current) return;

      event.preventDefault();
      Alert.alert('Discard this listing?', 'Your changes have not been published and will be lost.', [
        { text: 'Keep editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => navigation.dispatch(event.data.action),
        },
      ]);
    });
    return unsubscribe;
  }, [navigation, isDirty]);

  // Coming back from the publishing screen after an error re-enables the form.
  useEffect(
    () =>
      navigation.addListener('focus', () => {
        submittedRef.current = false;
      }),
    [navigation]
  );

  /* ---------- Amenities ---------- */

  const toggleAmenity = (name) =>
    setAmenities((prev) =>
      prev.includes(name) ? prev.filter((a) => a !== name) : [...prev, name]
    );

  const addCustomAmenity = () => {
    const trimmed = customAmenity.trim();
    if (!trimmed) return;
    if (trimmed.length > 30) {
      Alert.alert('Amenity too long', 'Keep each amenity under 30 characters.');
      return;
    }
    if (amenities.some((a) => a.toLowerCase() === trimmed.toLowerCase())) {
      Alert.alert('Already added', 'This amenity is already selected.');
      return;
    }
    setAmenities((prev) => [...prev, trimmed]);
    setCustomAmenity('');
  };

  const allAmenityChips = useMemo(
    () => [
      ...AMENITIES[category],
      ...amenities.filter((a) => !AMENITIES[category].includes(a)),
    ],
    [amenities, category]
  );

  /* ---------- Media ---------- */

  const tooManyImages = () =>
    Alert.alert(
      'Photo limit reached',
      `A listing can have up to ${MAX_TOTAL_IMAGES} photos in total, including photos added by link.`
    );

  const ensureLibraryPermission = async () => {
    const { granted, canAskAgain } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (granted) return true;

    Alert.alert(
      'Photo access required',
      'Allow access to your photo library to add photos and videos to your listing.',
      canAskAgain
        ? [{ text: 'OK' }]
        : [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open settings', onPress: () => Linking.openSettings() },
          ]
    );
    return false;
  };

  const pickImage = async () => {
    const remaining = MAX_TOTAL_IMAGES - totalImages;
    if (remaining <= 0) return tooManyImages();
    if (!(await ensureLibraryPermission())) return;

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: IMAGE_TYPES,
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      quality: 0.8, // keeps uploads small and converts HEIC to JPEG
    });

    if (result.canceled) return;

    const picked = (result.assets || []).map((a) => a.uri);
    const fresh = picked.filter((uri) => !images.includes(uri));
    const accepted = fresh.slice(0, remaining);

    if (accepted.length < fresh.length) tooManyImages();
    if (accepted.length) {
      setImages((prev) => [...prev, ...accepted]);
      clearError('images');
    }
  };

  const addImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;

    if (!isValidHttpUrl(trimmed)) {
      Alert.alert('Invalid link', 'Enter an image link that starts with http:// or https://.');
      return;
    }
    if (imageUrls.includes(trimmed)) {
      Alert.alert('Already added', 'This image link is already in the list.');
      return;
    }
    if (totalImages >= MAX_TOTAL_IMAGES) return tooManyImages();

    setImageUrls((prev) => [...prev, trimmed]);
    setImageUrlInput('');
    clearError('images');
  };

  const pickVideo = async () => {
    if (!(await ensureLibraryPermission())) return;

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: VIDEO_TYPES,
      allowsMultipleSelection: false,
      quality: 1,
    });

    if (result.canceled) return;

    const asset = result.assets?.[0];
    if (!asset) return;

    if (asset.fileSize && asset.fileSize > MAX_VIDEO_BYTES) {
      Alert.alert(
        'Video too large',
        `Choose a video under ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB, or add it by link instead.`
      );
      return;
    }

    setVideo(asset.uri);
    setVideoMime(asset.mimeType || null);
    setExternalVideoUrl(null);
    clearError('video');
  };

  const addVideoUrl = () => {
    const trimmed = videoUrlInput.trim();
    if (!trimmed) return;

    if (!isValidHttpUrl(trimmed)) {
      Alert.alert('Invalid link', 'Enter a video link that starts with http:// or https://.');
      return;
    }

    setVideo(null);
    setVideoMime(null);
    setExternalVideoUrl(trimmed);
    setVideoUrlInput('');
    clearError('video');
  };

  const removeVideo = () => {
    setVideo(null);
    setVideoMime(null);
    setExternalVideoUrl(null);
  };

  /* ---------- Validation ---------- */

  const validate = () => {
    const e = {};

    if (!title.trim()) e.title = `Enter the ${copy.nameLabel.toLowerCase()}.`;
    if (!county || !KENYA_COUNTIES.includes(county)) e.county = 'Select a county.';

    const areaText = neighbourhood.trim();
    if (!areaText) {
      e.neighbourhood = 'Enter the area, estate or street.';
    } else if (areaText.length < 2) {
      e.neighbourhood = 'The area name is too short.';
    } else if (areaText.length > MAX_AREA_LENGTH) {
      e.neighbourhood = `Keep this under ${MAX_AREA_LENGTH} characters.`;
    }
    if (coords && !isInKenya(coords)) {
      e.county = 'The pinned location is outside Kenya. Move the pin or remove it.';
    }
    if (!type) e.type = 'Select a property type.';
    if (!isPositiveNumber(price)) e.price = 'Enter a price greater than zero, using numbers only.';

    if (area.trim() && !isPositiveNumber(area)) {
      e.area = 'Enter the size using numbers only.';
    } else if (!isResidential && !area.trim()) {
      e.area = isLand ? 'Enter the plot size.' : 'Enter the floor area.';
    }

    if (isCommercial) {
      if (units.trim() && !isWholeNumber(units)) e.units = 'Whole numbers only.';
      if (floors.trim() && !isWholeNumber(floors)) e.floors = 'Whole numbers only.';
    }

    if (!description.trim()) {
      e.description = 'Enter a description of the property.';
    } else if (descriptionWordCount < MIN_DESCRIPTION_WORDS) {
      e.description = `Use at least ${MIN_DESCRIPTION_WORDS} words (${descriptionWordCount} so far).`;
    } else if (descriptionWordCount > MAX_DESCRIPTION_WORDS) {
      e.description = `Keep the description within ${MAX_DESCRIPTION_WORDS} words.`;
    }

    if (!nearbyList.length) e.nearbyPlaces = 'Enter at least one nearby place, separated by commas.';

    if (totalImages < MIN_TOTAL_IMAGES) e.images = 'Add at least one photo of the property.';
    if (!video && !externalVideoUrl) e.video = 'Add a video of the property.';

    if (!agentName.trim()) e.agentName = 'Enter a contact name.';
    if (!normalizePhone(agentPhone)) {
      e.agentPhone = 'Enter a valid number with country code, e.g. +254712345678.';
    }

    return e;
  };

  const scrollToFirstError = (found) => {
    const ys = Object.keys(found)
      .filter((key) => found[key])
      .map((key) => sectionY.current[FIELD_SECTION[key]])
      .filter((y) => typeof y === 'number');

    if (ys.length) {
      scrollRef.current?.scrollTo({ y: Math.max(0, Math.min(...ys) - 12), animated: true });
    }
  };

  /* ---------- Submit ---------- */

  const handleSubmit = () => {
    if (submittedRef.current) return;

    if (!userId) {
      Alert.alert('Sign in required', 'Your session has expired. Sign in again to add a property.');
      return;
    }

    const found = validate();
    setErrors(found);

    const count = Object.keys(found).length;
    if (count) {
      scrollToFirstError(found);
      Alert.alert(
        'Review your listing',
        `${count} ${count === 1 ? 'field needs' : 'fields need'} attention. ${
          count === 1 ? 'It is' : 'They are'
        } highlighted in red.`
      );
      return;
    }

    const payload = {
      // New id per publish attempt; retries of this attempt reuse it.
      clientRequestId: makeRequestId(),

      title: title.trim(), // property name
      location: buildLocation(neighbourhood, county),
      county,
      neighbourhood: neighbourhood.trim(),
      latitude: coords ? coords.latitude : null,
      longitude: coords ? coords.longitude : null,
      category,
      type,
      currency,
      price: parseFloat(cleanNumberText(price)),
      priceNegotiable: negotiable,
      rentPeriod: purpose === 'RENT' ? rentPeriod : null,
      description: description.trim(),
      nearbyPlaces: nearbyList,
      agentLandlordId: userId,
      purpose,
      status,
      tenure: purpose === 'BUY' && tenure ? tenure : null,

      bedrooms: isResidential ? bedrooms : 0,
      bathrooms: isLand ? 0 : bathrooms,
      parking: isLand ? 0 : parking,
      area: area.trim() ? parseFloat(cleanNumberText(area)) : null,
      areaUnit,
      units: isCommercial && units.trim() ? parseInt(units, 10) : null,
      floors: isCommercial && floors.trim() ? parseInt(floors, 10) : null,
      furnishing: furnishing || null,
      amenities,

      listerRole,
      agentName: agentName.trim(),
      agentPhone: normalizePhone(agentPhone),

      // Device media is uploaded by the publishing screen first.
      localImageUris: images,
      localVideoUri: video,
      localVideoMime: videoMime,

      // Already-hosted media is merged straight into the listing.
      externalImageUrls: imageUrls,
      externalVideoUrl,
    };

    submittedRef.current = true;

    // The publishing screen sends our access token with every request.
    navigation.navigate('AIProcessing', {
      uploadEndpoint: `${PROPERTIES_API}/upload-media`,
      addEndpoint: `${PROPERTIES_API}/add`,
      payload,
      onSuccessRedirect: 'PropertiesList',
      successMessageKey: 'message',
    });
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  /* ---------- Completion (drives the progress bar and footer) ---------- */

  const requiredChecks = [
    !!title.trim(),
    !!county,
    neighbourhood.trim().length >= 2,
    !!type,
    isPositiveNumber(price),
    descriptionWordCount >= MIN_DESCRIPTION_WORDS && descriptionWordCount <= MAX_DESCRIPTION_WORDS,
    nearbyList.length > 0,
    totalImages >= MIN_TOTAL_IMAGES,
    !!(video || externalVideoUrl),
    !!agentName.trim(),
    !!normalizePhone(agentPhone),
    ...(isResidential ? [] : [isPositiveNumber(area)]),
  ];
  const requiredTotal = requiredChecks.length;
  const doneCount = requiredChecks.filter(Boolean).length;
  const remaining = requiredTotal - doneCount;
  const progressPct = Math.round((doneCount / requiredTotal) * 100);
  const allDone = remaining === 0;

  /* ---------- Render ---------- */

  const footerBottom = Math.max(insets.bottom, 12);
  const sizeLabel = isLand ? 'Plot size' : isCommercial ? 'Floor area' : 'Size';
  const specsHint = isLand
    ? 'Plot size and ownership details.'
    : isCommercial
    ? 'Floor area, layout and facilities of the premises.'
    : 'Shown as key facts on your listing.';

  const descriptionNoteError =
    descriptionWordCount > MAX_DESCRIPTION_WORDS ||
    (descriptionWordCount > 0 && descriptionWordCount < MIN_DESCRIPTION_WORDS);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      {/* Header sits below the status bar / notch using the real inset. */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          style={[styles.headerButton, SHADOW]}
          onPress={goBack}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={C.ink} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            New listing
          </Text>
          <Text style={styles.headerSubtitle}>Homes, shops, malls, offices and land</Text>
        </View>
      </View>

      <View
        style={styles.progress}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${doneCount} of ${requiredTotal} required fields complete`}
      >
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, { width: `${progressPct}%` }, allDone && styles.progressDone]}
          />
        </View>
        <Text style={styles.progressText}>
          {doneCount}/{requiredTotal}
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.scroll,
            { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {!authReady ? (
            <View style={styles.notice}>
              <ActivityIndicator size="small" color={C.primary} />
              <Text style={styles.noticeText}>Verifying your account…</Text>
            </View>
          ) : !userId ? (
            <View style={[styles.notice, styles.noticeDanger]}>
              <Ionicons name="alert-circle" size={20} color={C.danger} />
              <Text style={[styles.noticeText, { color: C.danger }]}>
                You are signed out. Sign in to add a property.
              </Text>
            </View>
          ) : null}

          {/* Basics */}
          <Section id="basics" icon="home-outline" title="Property overview" onMeasure={measureSection}>
            <Field label="Listing purpose" required>
              <Segmented options={PURPOSES} value={purpose} onChange={setPurpose} />
            </Field>

            <Field label="Property category" required>
              <Segmented options={CATEGORIES} value={category} onChange={changeCategory} />
            </Field>

            <Field label="Property type" required error={errors.type}>
              <Select
                value={type}
                options={PROPERTY_TYPES[category]}
                onChange={bind(setType, 'type')}
                placeholder="Select property type"
                title={`${category} property type`}
                icon="layers-outline"
                error={errors.type}
              />
            </Field>

            <Field label={copy.nameLabel} required error={errors.title}>
              <TextField
                icon="business-outline"
                value={title}
                onChangeText={bind(setTitle, 'title')}
                placeholder={copy.namePlaceholder}
                maxLength={MAX_NAME_LENGTH}
                autoCapitalize="words"
                error={errors.title}
                accessibilityLabel={copy.nameLabel}
              />
            </Field>

            <Field label="Availability">
              <Select
                value={status}
                options={STATUS_OPTIONS[purpose]}
                onChange={setStatus}
                title="Availability"
                icon="checkmark-circle-outline"
              />
            </Field>
          </Section>

          {/* Location */}
          <Section
            id="location"
            icon="location-outline"
            title="Location"
            hint="Choose the county, then type the area or pin it on the map."
            onMeasure={measureSection}
          >
            <Field label="County" required error={errors.county}>
              <Select
                value={county}
                options={KENYA_COUNTIES}
                onChange={bind(setCounty, 'county')}
                placeholder="Select county"
                title="County"
                icon="location-outline"
                searchable
                searchPlaceholder="Search county"
                error={errors.county}
              />
            </Field>

            <Field label="Area / estate / street" required error={errors.neighbourhood}>
              <TextField
                icon="pin-outline"
                value={neighbourhood}
                onChangeText={bind(setNeighbourhood, 'neighbourhood')}
                placeholder="e.g. Kamakis, Ruiru"
                maxLength={MAX_AREA_LENGTH}
                autoCapitalize="words"
                error={errors.neighbourhood}
                accessibilityLabel="Area, estate or street"
                right={
                  <TouchableOpacity
                    style={[styles.mapButton, coords && styles.mapButtonActive]}
                    onPress={() => setPickerOpen(true)}
                    activeOpacity={0.85}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={
                      coords ? 'Change the pinned location on the map' : 'Choose the location on a map'
                    }
                  >
                    <Ionicons
                      name={coords ? 'location' : 'map-outline'}
                      size={15}
                      color={coords ? '#fff' : C.primary}
                    />
                    <Text style={[styles.mapButtonText, coords && styles.mapButtonTextActive]}>
                      {coords ? 'Pinned' : 'Map'}
                    </Text>
                  </TouchableOpacity>
                }
              />
            </Field>

            {coords ? (
              <View style={styles.pinStatus}>
                <Ionicons name="checkmark-circle" size={17} color={C.primary} />
                <Text style={styles.pinStatusText} numberOfLines={2}>
                  {pinInfo?.address ||
                    pinInfo?.formatted ||
                    `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`}
                </Text>
                <TouchableOpacity
                  onPress={removePin}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Remove pin"
                >
                  <Text style={styles.pinStatusRemove}>Remove</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={styles.fieldHelp}>
                Tap Map to search, use your current location, or drop a pin. We fill in the county and
                the full address for you, and buyers see the exact spot.
              </Text>
            )}

            {pinCountyMismatch ? (
              <View style={styles.warnBox}>
                <Ionicons name="warning-outline" size={18} color={C.warn} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.warnText}>
                    Your pin is in {pinInfo.county} County, but the county above is set to {county}.
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      setCounty(pinInfo.county);
                      clearError('county');
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                  >
                    <Text style={styles.warnAction}>Use {pinInfo.county}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {county && neighbourhood.trim() ? (
              <Text style={styles.locationPreview}>
                Shown to buyers as{' '}
                <Text style={styles.locationPreviewValue}>
                  {buildLocation(neighbourhood, county)}
                </Text>
              </Text>
            ) : null}
          </Section>

          {/* Price */}
          <Section id="price" icon="cash-outline" title="Pricing" onMeasure={measureSection}>
            <Field label={purpose === 'RENT' ? 'Rent' : 'Asking price'} required error={errors.price}>
              <View style={styles.row}>
                <View style={styles.currencyBox}>
                  <Select
                    value={currency}
                    options={CURRENCIES}
                    onChange={setCurrency}
                    title="Currency"
                  />
                </View>
                <TextField
                  value={price}
                  onChangeText={bind(setPrice, 'price')}
                  placeholder="0"
                  keyboardType="numeric"
                  error={errors.price}
                  style={{ flex: 1 }}
                  accessibilityLabel="Price"
                />
              </View>
            </Field>

            {purpose === 'RENT' ? (
              <Field label="Rent is charged" required>
                <Select
                  value={rentPeriod}
                  options={rentPeriodOptions}
                  onChange={setRentPeriod}
                  title="Rent period"
                  icon="calendar-outline"
                />
              </Field>
            ) : null}

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>Price is negotiable</Text>
                <Text style={styles.switchHint}>Shows a “Negotiable” tag on your listing.</Text>
              </View>
              <Switch
                value={negotiable}
                onValueChange={setNegotiable}
                trackColor={{ false: C.lineStrong, true: C.primary }}
                thumbColor="#fff"
                accessibilityLabel="Price is negotiable"
              />
            </View>
          </Section>

          {/* Specs */}
          <Section
            id="specs"
            icon="grid-outline"
            title="Specifications"
            hint={specsHint}
            onMeasure={measureSection}
          >
            {isResidential ? (
              <>
                <Stepper icon="bed-outline" label="Bedrooms" value={bedrooms} onChange={setBedrooms} max={MAX_STEPPER} />
                <Stepper icon="water-outline" label="Bathrooms" value={bathrooms} onChange={setBathrooms} max={MAX_STEPPER} />
              </>
            ) : null}

            {isCommercial ? (
              <Stepper icon="water-outline" label="Washrooms" value={bathrooms} onChange={setBathrooms} max={MAX_STEPPER} />
            ) : null}

            {!isLand ? (
              <Stepper icon="car-outline" label="Parking spaces" value={parking} onChange={setParking} max={MAX_STEPPER} />
            ) : null}

            <Field label={sizeLabel} required={!isResidential} error={errors.area}>
              <View style={styles.row}>
                <TextField
                  icon="expand-outline"
                  value={area}
                  onChangeText={bind(setArea, 'area')}
                  placeholder={isLand ? 'e.g. 0.5' : 'e.g. 1200'}
                  keyboardType="numeric"
                  error={errors.area}
                  style={{ flex: 1 }}
                  accessibilityLabel={sizeLabel}
                />
                <View style={styles.unitBox}>
                  <Select
                    value={areaUnit}
                    options={AREA_UNITS[category]}
                    onChange={setAreaUnit}
                    title="Size unit"
                  />
                </View>
              </View>
            </Field>

            {isCommercial ? (
              <View style={styles.row}>
                <Field label="Shops / units" error={errors.units} style={{ flex: 1 }}>
                  <TextField
                    icon="storefront-outline"
                    value={units}
                    onChangeText={bind(setUnits, 'units')}
                    placeholder="e.g. 40"
                    keyboardType="number-pad"
                    error={errors.units}
                  />
                </Field>
                <Field label="Floors" error={errors.floors} style={{ flex: 1 }}>
                  <TextField
                    icon="layers-outline"
                    value={floors}
                    onChangeText={bind(setFloors, 'floors')}
                    placeholder="e.g. 3"
                    keyboardType="number-pad"
                    error={errors.floors}
                  />
                </Field>
              </View>
            ) : null}

            {furnishingConfig ? (
              <Field label={furnishingConfig.label}>
                <Select
                  value={furnishing}
                  options={furnishingConfig.options}
                  onChange={setFurnishing}
                  placeholder="Select (optional)"
                  title={furnishingConfig.label}
                  icon="cube-outline"
                  allowClear
                />
              </Field>
            ) : null}

            {purpose === 'BUY' ? (
              <Field label="Ownership / tenure">
                <Select
                  value={tenure}
                  options={TENURE_OPTIONS}
                  onChange={setTenure}
                  placeholder="Select (optional)"
                  title="Ownership / tenure"
                  icon="document-lock-outline"
                  allowClear
                />
              </Field>
            ) : null}
          </Section>

          {/* Amenities */}
          <Section
            id="amenities"
            icon="sparkles-outline"
            title={isLand ? 'Land features' : 'Amenities and features'}
            hint="Select all that apply, or add your own."
            onMeasure={measureSection}
          >
            <View style={styles.chipGrid}>
              {allAmenityChips.map((a) => (
                <Chip
                  key={a}
                  label={a}
                  active={amenities.includes(a)}
                  onPress={() => toggleAmenity(a)}
                />
              ))}
            </View>

            <Field label="Custom feature">
              <View style={styles.row}>
                <TextField
                  value={customAmenity}
                  onChangeText={setCustomAmenity}
                  placeholder={isCommercial ? 'e.g. Food court' : 'e.g. Rooftop terrace'}
                  returnKeyType="done"
                  onSubmitEditing={addCustomAmenity}
                  maxLength={30}
                  style={{ flex: 1 }}
                />
                <Button
                  label="Add"
                  onPress={addCustomAmenity}
                  a11y="Add custom feature"
                  style={styles.addButton}
                />
              </View>
            </Field>
          </Section>

          {/* Details */}
          <Section id="details" icon="document-text-outline" title="Description" onMeasure={measureSection}>
            <Field
              label="About the property"
              required
              error={errors.description}
              right={
                <Text style={[styles.labelNote, descriptionNoteError && styles.labelNoteError]}>
                  {descriptionWordCount}/{MAX_DESCRIPTION_WORDS} words
                </Text>
              }
            >
              <TextField
                value={description}
                onChangeText={bind(setDescription, 'description')}
                placeholder={copy.descPlaceholder}
                multiline
                error={errors.description}
                accessibilityLabel="About the property"
              />
            </Field>

            <Field label="Nearby places" required error={errors.nearbyPlaces}>
              <TextField
                icon="navigate-outline"
                value={nearbyPlaces}
                onChangeText={bind(setNearbyPlaces, 'nearbyPlaces')}
                placeholder="Schools, shopping centres, transport, separated by commas"
                multiline
                style={{ minHeight: 64 }}
                inputStyle={{ minHeight: 40 }}
                error={errors.nearbyPlaces}
                accessibilityLabel="Nearby places"
              />
            </Field>
          </Section>

          {/* Photos */}
          <Section
            id="photos"
            icon="images-outline"
            title="Photos"
            hint={`Required. Add 1 to ${MAX_TOTAL_IMAGES} photos, from your device or by link. The first is the cover.`}
            onMeasure={measureSection}
          >
            <Button
              label="Upload from device"
              icon="cloud-upload-outline"
              variant="soft"
              onPress={pickImage}
              disabled={totalImages >= MAX_TOTAL_IMAGES}
              a11y={`Upload photos from device, ${totalImages} of ${MAX_TOTAL_IMAGES} added`}
              style={styles.uploadButton}
              right={
                <Text style={styles.countText}>
                  {totalImages}/{MAX_TOTAL_IMAGES}
                </Text>
              }
            />

            <Field label="Add by link">
              <UrlRow
                value={imageUrlInput}
                onChangeText={setImageUrlInput}
                onAdd={addImageUrl}
                placeholder="https://example.com/photo.jpg"
              />
            </Field>

            {totalImages > 0 ? (
              <View style={styles.grid}>
                {images.map((uri, i) => (
                  <PhotoTile
                    key={`local-${uri}`}
                    uri={uri}
                    source="device"
                    isCover={i === 0}
                    onRemove={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                  />
                ))}
                {imageUrls.map((url, i) => (
                  <PhotoTile
                    key={`url-${url}`}
                    uri={url}
                    source="url"
                    isCover={images.length === 0 && i === 0}
                    onRemove={() => setImageUrls((prev) => prev.filter((u) => u !== url))}
                  />
                ))}
              </View>
            ) : (
              <View style={[styles.emptyMedia, errors.images && styles.emptyMediaError]}>
                <Ionicons name="image-outline" size={28} color={errors.images ? C.danger : C.muted} />
                <Text style={styles.emptyMediaText}>No photos added</Text>
              </View>
            )}
            <FieldError message={errors.images} />
          </Section>

          {/* Video */}
          <Section
            id="video"
            icon="videocam-outline"
            title="Video"
            hint="Required. One video, from your device or by link."
            onMeasure={measureSection}
          >
            <Button
              label={video ? 'Replace video' : 'Upload from device'}
              icon="film-outline"
              variant="soft"
              onPress={pickVideo}
              disabled={!!externalVideoUrl}
              a11y={video ? 'Replace video' : 'Upload video from device'}
              style={styles.uploadButton}
            />

            <Field label="Add by link">
              <UrlRow
                value={videoUrlInput}
                onChangeText={setVideoUrlInput}
                onAdd={addVideoUrl}
                placeholder="https://example.com/video.mp4"
                disabled={!!video}
              />
            </Field>

            {video || externalVideoUrl ? (
              <View style={styles.videoRow}>
                <View style={styles.videoIcon}>
                  <Ionicons name={video ? 'film' : 'link'} size={18} color={C.primary} />
                </View>
                <Text style={styles.videoText} numberOfLines={1}>
                  {video ? 'Video from device' : externalVideoUrl}
                </Text>
                <TouchableOpacity
                  style={styles.videoRemove}
                  onPress={removeVideo}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Remove video"
                >
                  <Ionicons name="close" size={16} color={C.danger} />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={[styles.emptyMedia, errors.video && styles.emptyMediaError]}>
                <Ionicons name="videocam-outline" size={28} color={errors.video ? C.danger : C.muted} />
                <Text style={styles.emptyMediaText}>No video added</Text>
              </View>
            )}
            <FieldError message={errors.video} />
          </Section>

          {/* Contact */}
          <Section
            id="contact"
            icon="person-circle-outline"
            title="Contact details"
            hint="Displayed on your listing so buyers and tenants can call or message you on WhatsApp."
            onMeasure={measureSection}
          >
            <Field label="Listed by">
              <Select
                value={listerRole}
                options={LISTER_ROLES}
                onChange={setListerRole}
                title="Listed by"
                icon="ribbon-outline"
              />
            </Field>

            <Field label="Contact name" required error={errors.agentName}>
              <TextField
                icon="person-outline"
                value={agentName}
                onChangeText={bind(setAgentName, 'agentName')}
                placeholder="Your name or agency"
                autoCapitalize="words"
                error={errors.agentName}
                accessibilityLabel="Contact name"
              />
            </Field>

            <Field
              label="Phone / WhatsApp"
              required
              error={errors.agentPhone}
              help="Include the country code (+254 for Kenya). Numbers starting with 07 are converted automatically."
            >
              <TextField
                icon="call-outline"
                value={agentPhone}
                onChangeText={bind(setAgentPhone, 'agentPhone')}
                placeholder="+254712345678"
                keyboardType="phone-pad"
                error={errors.agentPhone}
                accessibilityLabel="Phone or WhatsApp number"
              />
            </Field>
          </Section>
        </ScrollView>

        {/* Footer clears the gesture area / system navigation using the real inset. */}
        <View style={[styles.footer, { paddingBottom: footerBottom }]}>
          <View style={styles.footerMeta}>
            <Ionicons
              name={allDone ? 'checkmark-circle' : 'ellipse-outline'}
              size={16}
              color={allDone ? C.success : C.muted}
            />
            <Text style={[styles.footerMetaText, allDone && { color: C.success }]}>
              {allDone
                ? 'Ready to publish'
                : `${remaining} required ${remaining === 1 ? 'field' : 'fields'} left`}
            </Text>
          </View>
          <Button
            label="Publish listing"
            icon="paper-plane-outline"
            onPress={handleSubmit}
            disabled={!userId}
            style={styles.submit}
            textStyle={styles.submitText}
          />
        </View>
      </KeyboardAvoidingView>

      <LocationPickerModal
        visible={pickerOpen}
        initial={coords}
        county={county}
        counties={KENYA_COUNTIES}
        onClose={() => setPickerOpen(false)}
        onConfirm={handleMapConfirm}
      />
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const TILE_GAP = 10;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingTop: SPACE.xs, paddingBottom: SPACE.xxl },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm },
  disabled: { opacity: 0.5 },

  /* Header */
  header: {
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.md,
    backgroundColor: C.bg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, marginLeft: 14 },
  headerTitle: { ...TYPE.title, color: C.ink },
  headerSubtitle: { marginTop: 1, fontSize: 13, lineHeight: 18, color: C.muted },

  /* Progress */
  progress: {
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    backgroundColor: C.bg,
  },
  progressTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: C.line, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: C.primary },
  progressDone: { backgroundColor: C.success },
  progressText: { minWidth: 34, textAlign: 'right', fontSize: 12.5, fontWeight: '800', color: C.body },

  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    marginBottom: 14,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
  },
  noticeDanger: { backgroundColor: C.dangerSoft },
  noticeText: { flex: 1, fontSize: 13.5, lineHeight: 20, color: C.primary, fontWeight: '600' },

  /* Cards */
  section: {
    padding: SPACE.lg,
    marginBottom: 14,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginBottom: SPACE.xs },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { ...TYPE.section, color: C.ink },
  sectionHint: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: C.muted },

  /* Fields */
  field: { marginTop: SPACE.lg },
  labelRow: {
    marginBottom: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: { ...TYPE.label, color: C.ink },
  required: { color: C.danger },
  labelNote: { ...TYPE.caption, fontWeight: '600', color: C.muted },
  labelNoteError: { color: C.danger },
  fieldHelp: { marginTop: 6, ...TYPE.caption, color: C.muted },
  errorRow: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 5 },
  errorText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: C.danger },

  /* Inputs */
  inputBox: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 14,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.surface,
  },
  inputFocused: {
    borderColor: C.primary,
    ...Platform.select({
      ios: {
        shadowColor: C.primary,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.18,
        shadowRadius: 4,
      },
      android: {},
    }),
  },
  inputError: { borderColor: C.danger, backgroundColor: '#FFF8F7' },
  inputMultiline: { alignItems: 'flex-start', paddingVertical: SPACE.md },
  inputIconTop: { marginTop: 2 },
  inputDisabled: { backgroundColor: C.bg },
  inputText: { flex: 1, ...TYPE.input, color: C.ink, paddingVertical: 0 },
  textArea: { minHeight: 110 },

  selectText: { flex: 1, ...TYPE.input, color: C.ink },
  selectPlaceholder: { color: C.muted },
  currencyBox: { width: 104 },
  unitBox: { width: 118 },

  /* Map */
  mapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  mapButtonActive: { backgroundColor: C.primary },
  mapButtonText: { fontSize: 13, fontWeight: '700', color: C.primary },
  mapButtonTextActive: { color: '#fff' },
  pinStatus: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
  },
  pinStatusText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontWeight: '600', color: C.ink },
  pinStatusRemove: { fontSize: 12.5, fontWeight: '800', color: C.danger },

  warnBox: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: R.md,
    backgroundColor: C.warnSoft,
    borderWidth: 1,
    borderColor: '#F4D9A8',
  },
  warnText: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: C.warn },
  warnAction: { marginTop: 6, fontSize: 13, fontWeight: '800', color: C.primary },
  locationPreview: { marginTop: 10, fontSize: 12.5, lineHeight: 18, color: C.muted },
  locationPreviewValue: { fontWeight: '700', color: C.ink },

  /* Switch row */
  switchRow: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.bg,
  },
  switchTitle: { fontSize: 14, fontWeight: '600', color: C.ink },
  switchHint: { marginTop: 2, fontSize: 12, color: C.muted },

  /* Select bottom sheet */
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: C.overlay },
  sheet: {
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    backgroundColor: C.surface,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.lineStrong,
    marginBottom: SPACE.sm,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: SPACE.md,
  },
  sheetTitle: { flex: 1, ...TYPE.sheetTitle, color: C.ink },
  sheetClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSearch: { marginBottom: SPACE.sm },
  sheetList: { flexGrow: 0, flexShrink: 1 },
  sheetRow: {
    height: ROW_HEIGHT - 4,
    marginVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.md,
    borderRadius: R.md,
  },
  sheetRowActive: { backgroundColor: C.primarySoft },
  sheetRowText: { flex: 1, fontSize: 15.5, color: C.ink },
  sheetRowTextActive: { fontWeight: '700', color: C.primary },
  sheetEmptyWrap: { paddingVertical: 32, alignItems: 'center', gap: 8 },
  sheetEmpty: { fontSize: 14, color: C.muted },
  sheetClear: {
    height: ROW_HEIGHT - 4,
    marginTop: SPACE.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: R.md,
    backgroundColor: C.dangerSoft,
  },
  sheetClearText: { fontSize: 14.5, fontWeight: '700', color: C.danger },

  /* Segmented controls */
  segment: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: R.md,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  segmentItem: {
    flex: 1,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: R.sm + 2,
  },
  segmentItemActive: { backgroundColor: C.primary },
  segmentText: { fontSize: 13.5, fontWeight: '700', color: C.muted },
  segmentTextActive: { color: '#fff' },

  /* Steppers */
  stepper: {
    marginTop: SPACE.md,
    minHeight: 56,
    paddingHorizontal: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.surface,
  },
  stepperLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepperIcon: {
    width: 34,
    height: 34,
    borderRadius: R.sm,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperLabel: { fontSize: 14.5, fontWeight: '600', color: C.ink },
  stepperControls: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { minWidth: 24, textAlign: 'center', fontSize: 16, fontWeight: '700', color: C.ink },

  /* Chips */
  chipGrid: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.md,
    paddingVertical: 9,
    borderRadius: R.pill,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: C.body },
  chipTextActive: { color: '#fff' },

  /* Buttons */
  button: {
    height: 50,
    paddingHorizontal: SPACE.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    borderRadius: R.md,
  },
  buttonText: { ...TYPE.button },
  addButton: { paddingHorizontal: SPACE.xl },
  uploadButton: { marginTop: SPACE.md },
  countText: { fontSize: 12.5, fontWeight: '600', color: C.muted, marginLeft: 4 },

  /* Media */
  grid: { marginTop: SPACE.lg, flexDirection: 'row', flexWrap: 'wrap', gap: TILE_GAP },
  tile: {
    width: '30.5%',
    aspectRatio: 1,
    borderRadius: R.md,
    overflow: 'hidden',
    backgroundColor: '#DCE4E3',
  },
  tileImage: { width: '100%', height: '100%' },
  tileBroken: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  tileBrokenText: { fontSize: 10.5, color: C.muted, fontWeight: '600' },
  tileRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(180,35,24,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverPill: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: R.pill,
    backgroundColor: C.primaryDark,
  },
  coverPillText: { color: '#fff', fontSize: 10.5, fontWeight: '700' },
  sourceBadge: {
    position: 'absolute',
    left: 6,
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(10,25,24,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMedia: {
    marginTop: SPACE.lg,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: R.md,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    borderStyle: 'dashed',
  },
  emptyMediaError: { borderColor: C.danger, backgroundColor: '#FFF8F7' },
  emptyMediaText: { marginTop: 4, fontSize: 13, color: C.muted },

  videoRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: R.md,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  videoIcon: {
    width: 34,
    height: 34,
    borderRadius: R.sm,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoText: { flex: 1, fontSize: 13.5, color: C.ink, fontWeight: '600' },
  videoRemove: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Footer */
  footer: {
    paddingTop: SPACE.md,
    paddingHorizontal: SPACE.lg,
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    borderTopWidth: 1,
    borderColor: C.line,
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
  footerMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  footerMetaText: { fontSize: 12.5, fontWeight: '700', color: C.muted },
  submit: { height: 52 },
  submitText: { fontSize: 16 },
});
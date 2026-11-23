import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  GeocodeError,
  geocodeForward,
  geocodeReverse,
  geocodeSuggest,
  isCancelled,
  isGeocodingConfigured,
} from '../services/geocoding';
import { buildPickerHtml } from '../utils/mapHtml';
import {
  KENYA_CENTER,
  KENYA_COUNTIES,
  formatCoords,
  isInKenya,
  safeText,
} from '../utils/location';

/*
|--------------------------------------------------------------------------
| LocationPickerModal
|--------------------------------------------------------------------------
| Full-screen map for choosing where a listing is. The agent can:
|   - search for a place (live suggestions),
|   - use their current GPS position,
|   - tap the map to drop a pin, and drag it to fine-tune.
| The pin is reverse-geocoded so the county and area can be filled in.
|
| Props
|   visible    boolean
|   initial    { latitude, longitude } | null   existing pin to edit
|   county     string                            county already chosen (centres the map)
|   counties   string[]                          valid county names, used to match results
|   onClose    () => void
|   onConfirm  ({ latitude, longitude, county, neighbourhood, formatted }) => void
|
| Needs: expo-location  (npx expo install expo-location)
| Geocoding lives in src/services/geocoding.js, map markup in src/utils/mapHtml.js.
*/

/* ===================================================================== */
/* TOKENS                                                                */
/* ===================================================================== */

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  bg: '#F6FAFB',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#7B949C',
  line: '#E3EDEF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  warn: '#B54708',
  warnSoft: '#FFF4E5',
};

const R = { sm: 8, md: 10, lg: 14, pill: 999 };

const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
  },
  android: { elevation: 5 },
});

/* ===================================================================== */
/* CONFIG                                                                */
/* ===================================================================== */

const SUGGEST_DEBOUNCE_MS = 650;
const REVERSE_DEBOUNCE_MS = 400;
const SUGGEST_MIN_CHARS = 3;

const PIN_ZOOM = 17;
const COUNTY_ZOOM = 10;
const GPS_ZOOM = 18;

const MAP_LOAD_ERROR = 'The map could not be loaded. Check your connection and try again.';

/* ===================================================================== */
/* COMPONENT                                                             */
/* ===================================================================== */

export default function LocationPickerModal({
  visible,
  initial,
  county,
  counties = KENYA_COUNTIES,
  onClose,
  onConfirm,
}) {
  const insets = useSafeAreaInsets();
  const webRef = useRef(null);
  const readyRef = useRef(false);
  const pendingFly = useRef(null);
  const skipSuggest = useRef(false);

  const configured = isGeocodingConfigured();

  const [openId, setOpenId] = useState(0);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState(null);
  const [picked, setPicked] = useState(null);
  const [address, setAddress] = useState(null);
  const [addressFailed, setAddressFailed] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [suggesting, setSuggesting] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [locating, setLocating] = useState(false);

  // The map HTML is fixed for one opening of the picker. Later pin changes go
  // through injected JavaScript, so the WebView is never reloaded under the user.
  const html = useMemo(
    () =>
      buildPickerHtml(
        initial
          ? { lat: initial.latitude, lng: initial.longitude, zoom: PIN_ZOOM, hasPin: true }
          : { ...KENYA_CENTER, hasPin: false }
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openId]
  );

  const run = useCallback((code) => {
    webRef.current?.injectJavaScript(`${code}; true;`);
  }, []);

  const flyTo = useCallback(
    (point, zoom) => {
      if (readyRef.current) {
        run(`window.flyTo(${point.latitude}, ${point.longitude}, ${zoom})`);
      } else {
        pendingFly.current = { ...point, zoom };
      }
    },
    [run]
  );

  const outsideKenya = !!picked && !isInKenya(picked);

  /* ---------- Reset every time the picker opens ---------- */

  useEffect(() => {
    if (!visible) return undefined;

    readyRef.current = false;
    pendingFly.current = null;
    setOpenId((n) => n + 1);
    setReady(false);
    setMapError(null);
    setPicked(initial || null);
    setAddress(null);
    setAddressFailed(false);
    setQuery('');
    setSuggestions([]);
    setSearchError(null);
    setLocating(false);

    // No pin yet: centre on the county the agent already chose.
    if (!initial && county && configured) {
      const controller = new AbortController();
      geocodeForward(`${county} County, Kenya`, { signal: controller.signal })
        .then((point) => {
          if (!controller.signal.aborted && point) flyTo(point, COUNTY_ZOOM);
        })
        .catch(() => {});
      return () => controller.abort();
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /* ---------- Reverse-geocode the pin (debounced while dragging) ---------- */

  useEffect(() => {
    setAddressFailed(false);

    if (!visible || !picked || !configured || outsideKenya) {
      setAddress(null);
      setResolving(false);
      return undefined;
    }

    const controller = new AbortController();
    setResolving(true);

    const timer = setTimeout(async () => {
      try {
        const result = await geocodeReverse(picked.latitude, picked.longitude, {
          signal: controller.signal,
          counties,
        });
        if (!controller.signal.aborted) setAddress(result);
      } catch (err) {
        if (controller.signal.aborted || isCancelled(err)) return;
        setAddress(null);
        setAddressFailed(true);
      } finally {
        if (!controller.signal.aborted) setResolving(false);
      }
    }, REVERSE_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [picked, visible, configured, outsideKenya, counties]);

  /* ---------- Live search suggestions ---------- */

  useEffect(() => {
    if (skipSuggest.current) {
      skipSuggest.current = false;
      return undefined;
    }

    const q = query.trim();
    if (!visible || !configured || q.length < SUGGEST_MIN_CHARS) {
      setSuggestions([]);
      setSuggesting(false);
      return undefined;
    }

    const controller = new AbortController();
    setSuggesting(true);

    const timer = setTimeout(async () => {
      try {
        const list = await geocodeSuggest(q, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setSuggestions(list);
        setSearchError(list.length ? null : `No places found for "${q}". Try a nearby town.`);
      } catch (err) {
        if (controller.signal.aborted || isCancelled(err)) return;
        setSuggestions([]);
        setSearchError(
          err instanceof GeocodeError ? err.message : 'Search failed. Check your connection and try again.'
        );
      } finally {
        if (!controller.signal.aborted) setSuggesting(false);
      }
    }, SUGGEST_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, visible, configured]);

  /* ---------- Map messages ---------- */

  const handleMessage = useCallback(
    (event) => {
      let msg;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        readyRef.current = true;
        setReady(true);
        const fly = pendingFly.current;
        if (fly) {
          pendingFly.current = null;
          run(`window.flyTo(${fly.latitude}, ${fly.longitude}, ${fly.zoom})`);
        }
      } else if (msg.type === 'unavailable') {
        setMapError(MAP_LOAD_ERROR);
      } else if (msg.type === 'pick' && Number.isFinite(msg.lat) && Number.isFinite(msg.lng)) {
        setPicked({ latitude: msg.lat, longitude: msg.lng });
      }
    },
    [run]
  );

  /* ---------- Search ---------- */

  const choosePlace = (place) => {
    Keyboard.dismiss();
    skipSuggest.current = true;
    setQuery(place.label);
    setSuggestions([]);
    setSearchError(null);
    run(`window.setPin && window.setPin(${place.latitude}, ${place.longitude}, ${PIN_ZOOM})`);
  };

  const submitSearch = () => {
    if (suggestions.length) {
      choosePlace(suggestions[0]);
      return;
    }
    Keyboard.dismiss();
    if (!configured) {
      setSearchError('Search is not set up. Tap the map to place a pin instead.');
    }
  };

  const clearSearch = () => {
    setQuery('');
    setSuggestions([]);
    setSearchError(null);
  };

  /* ---------- Current location ---------- */

  const useMyLocation = async () => {
    if (locating) return;
    Keyboard.dismiss();
    setLocating(true);
    setSearchError(null);

    try {
      if (!(await Location.hasServicesEnabledAsync())) {
        Alert.alert(
          'Turn on location services',
          'Switch on location services in your phone settings to pin where you are.'
        );
        return;
      }

      const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Location access needed',
          'Allow location access to pin the property where you are standing.',
          canAskAgain
            ? [{ text: 'OK' }]
            : [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open settings', onPress: () => Linking.openSettings() },
              ]
        );
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const { latitude, longitude } = position?.coords || {};
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new Error('No coordinates returned');
      }

      run(`window.setPin && window.setPin(${latitude}, ${longitude}, ${GPS_ZOOM})`);
    } catch (err) {
      console.warn('Current location failed:', err?.message || err);
      setSearchError('Could not get your location. Move to an open area and try again.');
    } finally {
      setLocating(false);
    }
  };

  /* ---------- Confirm ---------- */

  const canConfirm = !!picked && !outsideKenya && !resolving;

  const confirm = () => {
    if (!canConfirm) return;
    onConfirm({
      latitude: picked.latitude,
      longitude: picked.longitude,
      county: address?.county || '',
      neighbourhood: address?.neighbourhood || '',
      address: address?.address || '',
      formatted: address?.formatted || '',
    });
  };

  const retryMap = () => {
    readyRef.current = false;
    setMapError(null);
    setReady(false);
    setOpenId((n) => n + 1);
  };

  // Links inside the map (the attribution) open in the browser instead of
  // replacing the map.
  const handleShouldStart = (request) => {
    const url = safeText(request?.url);
    if (/^(about:|data:)/i.test(url)) return true;
    Linking.openURL(url).catch(() => {});
    return false;
  };

  /* ---------- Render ---------- */

  const pinText = picked ? formatCoords(picked) : '';

  const renderInfo = () => {
    if (!picked) {
      return {
        icon: 'hand-left-outline',
        title: 'No pin yet',
        meta: 'Search, use your location, or tap the map. Drag the pin to fine-tune.',
      };
    }
    if (outsideKenya) {
      return {
        icon: 'warning-outline',
        tone: 'danger',
        title: 'This pin is outside Kenya',
        meta: 'Listings must be in a Kenyan county. Move the pin and try again.',
      };
    }
    if (resolving) {
      return { icon: 'location', title: 'Finding address…', meta: pinText };
    }
    if (address?.county) {
      return {
        icon: 'location',
        title: address.address || address.formatted || 'Pinned location',
        meta: `${address.county} County  ·  ${pinText}`,
      };
    }
    let note = pinText;
    if (configured) {
      note = addressFailed
        ? `Couldn't look up the address, you'll fill it in next.  ·  ${pinText}`
        : `Couldn't detect the county, you'll choose it next.  ·  ${pinText}`;
    }
    return {
      icon: 'location',
      title: address?.formatted || 'Pinned location',
      meta: note,
    };
  };

  const info = renderInfo();
  const showSuggestions = suggestions.length > 0;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.container}>
        {/* Header with search */}
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 10,
              paddingLeft: 14 + insets.left,
              paddingRight: 14 + insets.right,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <TouchableOpacity
              style={styles.headerButton}
              onPress={onClose}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Close map"
            >
              <Ionicons name="close" size={22} color="#fff" />
            </TouchableOpacity>
            <View style={styles.headerText}>
              <Text style={styles.headerTitle}>Pin the location</Text>
              <Text style={styles.headerSubtitle}>Search, use GPS, or tap the map</Text>
            </View>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={18} color={C.muted} />
            <TextInput
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                if (searchError) setSearchError(null);
              }}
              placeholder="Search an area, estate or landmark"
              placeholderTextColor={C.muted}
              style={styles.searchInput}
              returnKeyType="search"
              onSubmitEditing={submitSearch}
              autoCorrect={false}
              editable={configured}
            />
            {suggesting ? (
              <ActivityIndicator size="small" color={C.primary} />
            ) : query ? (
              <TouchableOpacity
                onPress={clearSearch}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color={C.muted} />
              </TouchableOpacity>
            ) : null}
          </View>
          {searchError ? <Text style={styles.searchError}>{searchError}</Text> : null}
          {!configured ? (
            <Text style={styles.searchNote}>
              Address search and auto-fill are unavailable right now. You can still use GPS or tap
              the map.
            </Text>
          ) : null}
        </View>

        {/* Map */}
        <View style={styles.content}>
          {mapError ? (
            <View style={styles.stateWrap}>
              <View style={styles.stateIcon}>
                <Ionicons name="cloud-offline-outline" size={32} color={C.danger} />
              </View>
              <Text style={styles.stateTitle}>Couldn't load the map</Text>
              <Text style={styles.stateText}>{mapError}</Text>
              <TouchableOpacity style={styles.retryButton} onPress={retryMap} activeOpacity={0.85}>
                <Ionicons name="refresh" size={17} color="#fff" />
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : visible ? (
            <>
              <WebView
                key={openId}
                ref={webRef}
                originWhitelist={['*']}
                source={{ html }}
                style={styles.map}
                javaScriptEnabled
                setSupportMultipleWindows={false}
                onShouldStartLoadWithRequest={handleShouldStart}
                onMessage={handleMessage}
                onError={() => setMapError(MAP_LOAD_ERROR)}
                onHttpError={() => setMapError(MAP_LOAD_ERROR)}
              />

              {!ready ? (
                <View style={styles.mapLoading} pointerEvents="none">
                  <ActivityIndicator size="large" color={C.primary} />
                </View>
              ) : null}

              {/* GPS button */}
              <TouchableOpacity
                style={[styles.gpsButton, SHADOW]}
                onPress={useMyLocation}
                activeOpacity={0.85}
                disabled={!ready}
                accessibilityRole="button"
                accessibilityLabel="Use my current location"
              >
                {locating ? (
                  <ActivityIndicator size="small" color={C.primary} />
                ) : (
                  <Ionicons name="locate" size={22} color={C.primary} />
                )}
              </TouchableOpacity>

              {/* Info card floating over the map */}
              <View
                style={[styles.infoCard, info.tone === 'danger' && styles.infoCardDanger, SHADOW]}
                pointerEvents="none"
              >
                <View style={[styles.infoIcon, info.tone === 'danger' && styles.infoIconDanger]}>
                  <Ionicons
                    name={info.icon}
                    size={18}
                    color={info.tone === 'danger' ? C.danger : C.primary}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoTitle} numberOfLines={2}>
                    {info.title}
                  </Text>
                  <Text style={styles.infoMeta} numberOfLines={2}>
                    {info.meta}
                  </Text>
                </View>
              </View>

              {/* Search suggestions */}
              {showSuggestions ? (
                <View style={[styles.suggestions, SHADOW]}>
                  {suggestions.map((place, i) => (
                    <TouchableOpacity
                      key={place.id}
                      style={[styles.suggestionRow, i > 0 && styles.suggestionDivider]}
                      onPress={() => choosePlace(place)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={place.label}
                    >
                      <Ionicons name="location-outline" size={18} color={C.muted} />
                      <Text style={styles.suggestionText} numberOfLines={2}>
                        {place.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
        </View>

        {/* Footer */}
        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(insets.bottom, 12),
              paddingLeft: 16 + insets.left,
              paddingRight: 16 + insets.right,
            },
          ]}
        >
          <TouchableOpacity
            style={[styles.confirm, !canConfirm && styles.disabled]}
            onPress={confirm}
            disabled={!canConfirm}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Use this location"
            accessibilityState={{ disabled: !canConfirm }}
          >
            {resolving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Ionicons name="checkmark-circle" size={20} color="#fff" />
            )}
            <Text style={styles.confirmText}>Use this location</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

/* ===================================================================== */
/* STYLES                                                                */
/* ===================================================================== */

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.primary },
  content: { flex: 1, backgroundColor: C.bg },

  header: { paddingBottom: 14, backgroundColor: C.primary },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, marginLeft: 12 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  headerSubtitle: { marginTop: 1, fontSize: 12.5, color: 'rgba(255,255,255,0.75)' },

  searchBox: {
    marginTop: 12,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 14,
    borderRadius: R.md,
    backgroundColor: C.surface,
  },
  searchInput: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 0 },
  searchError: { marginTop: 8, fontSize: 12.5, fontWeight: '600', color: '#FFD9D5' },
  searchNote: { marginTop: 8, fontSize: 12, lineHeight: 17, color: 'rgba(255,255,255,0.8)' },

  map: { flex: 1, backgroundColor: '#DCE4E3' },
  mapLoading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.bg,
  },

  gpsButton: {
    position: 'absolute',
    right: 14,
    bottom: 116,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  infoCard: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  infoCardDanger: { borderColor: C.danger, backgroundColor: '#FFF8F7' },
  infoIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoIconDanger: { backgroundColor: C.dangerSoft },
  infoTitle: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  infoMeta: { marginTop: 2, fontSize: 12, lineHeight: 17, color: C.muted },

  suggestions: {
    position: 'absolute',
    top: 8,
    left: 14,
    right: 14,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    overflow: 'hidden',
  },
  suggestionRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  suggestionDivider: { borderTopWidth: 1, borderTopColor: C.line },
  suggestionText: { flex: 1, fontSize: 14, lineHeight: 19, color: C.ink },

  stateWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  stateIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: { marginTop: 18, fontSize: 18, fontWeight: '800', color: C.ink },
  stateText: { marginTop: 8, textAlign: 'center', fontSize: 14, lineHeight: 21, color: C.muted },
  retryButton: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 46,
    paddingHorizontal: 20,
    borderRadius: R.md,
    backgroundColor: C.primary,
  },
  retryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  footer: {
    paddingTop: 12,
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  confirm: {
    height: 52,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  confirmText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.5 },
});
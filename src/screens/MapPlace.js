import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  GeocodeError,
  geocodeForward,
  isCancelled,
  isGeocodingConfigured,
} from '../services/geocoding';
import { buildViewerHtml } from '../utils/mapHtml';
import {
  buildLocation,
  formatCoords,
  getListingCoords,
  safeText,
} from '../utils/location';

/*
|--------------------------------------------------------------------------
| MapPlace
|--------------------------------------------------------------------------
| Shows one listing on a map.
|
| Route params:
|   latitude / longitude   exact pin; when valid, geocoding is skipped
|   county / neighbourhood structured address, used to geocode older listings
|   location               free-text address (fallback when no structured fields)
|   title                  optional name shown in the pin popup and shared message
|
| Geocoding lives in src/services/geocoding.js, map markup in src/utils/mapHtml.js.
*/

const C = {
  primary: '#1B7089',
  primarySoft: '#E3F1F4',
  bg: '#F6FAFB',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#7B949C',
  line: '#E3EDEF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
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

const MAP_LOAD_ERROR = 'The map could not be loaded. Check your connection and try again.';

// Opens the first URL, falling back to the second if nothing can handle it.
const openWithFallback = async (url, fallback) => {
  try {
    if (!url) throw new Error('No URL');
    await Linking.openURL(url);
  } catch {
    try {
      await Linking.openURL(fallback);
    } catch (err) {
      console.warn('Could not open maps:', err?.message || err);
    }
  }
};

export default function MapPlace() {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();

  const params = route.params || {};

  if (__DEV__) {
    // Shows exactly what reached the map. null/undefined coordinates mean the listing
    // was saved (or loaded) without its pin.
    console.log('MapPlace params:', {
      latitude: params.latitude,
      longitude: params.longitude,
      county: params.county,
      neighbourhood: params.neighbourhood,
      location: params.location,
    });
  }

  const pinned = useMemo(
    () => getListingCoords({ latitude: params.latitude, longitude: params.longitude }),
    [params.latitude, params.longitude]
  );

  // Structured address first (it geocodes more reliably), then the saved text.
  const locationText = useMemo(
    () =>
      buildLocation(params.neighbourhood, params.county) || safeText(params.location).trim(),
    [params.neighbourhood, params.county, params.location]
  );
  const title = safeText(params.title).trim();
  const popupLabel = title || locationText || 'Selected location';
  const subtitle = locationText || title || 'Selected location';

  const [geocoded, setGeocoded] = useState(null);
  const [loading, setLoading] = useState(!pinned);
  const [geocodeError, setGeocodeError] = useState(null);
  const [mapError, setMapError] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const coordinates = pinned || geocoded;
  const isApproximate = !pinned;
  const error = geocodeError || mapError;

  /* ---------- Resolve the address (only when there is no exact pin) ---------- */

  useEffect(() => {
    if (pinned) {
      setLoading(false);
      return undefined;
    }

    if (!locationText) {
      setGeocodeError('No location was provided for this listing.');
      setLoading(false);
      return undefined;
    }

    if (!isGeocodingConfigured()) {
      console.warn(
        'MapPlace: GEOCODING_API_KEY is empty in this build, so the address cannot be looked up. ' +
          'Check .env and restart Metro with a cleared cache (npx expo start -c).'
      );
      setGeocodeError(
        'This listing has no saved map pin, and address search is unavailable right now.'
      );
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    setLoading(true);
    setGeocodeError(null);

    (async () => {
      try {
        // Kenya only: a worldwide fallback could drop the pin in another country.
        const point = await geocodeForward(locationText, { signal: controller.signal });
        if (controller.signal.aborted) return;

        if (point) {
          setGeocoded(point);
        } else {
          setGeocodeError(`Couldn't find "${locationText}" on the map.`);
        }
      } catch (err) {
        if (controller.signal.aborted || isCancelled(err)) return;
        console.warn('Geocoding error:', err?.message || err);
        setGeocodeError(
          err instanceof GeocodeError ? err.message : 'Failed to look up this location. Please try again.'
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [pinned, locationText, reloadKey]);

  const mapHtml = useMemo(
    () => (coordinates ? buildViewerHtml({ ...coordinates, label: popupLabel }) : ''),
    [coordinates, popupLabel]
  );

  /* ---------- Actions ---------- */

  const mapsLinks = useMemo(() => {
    if (!coordinates) return null;
    const { latitude, longitude } = coordinates;
    const pair = `${latitude},${longitude}`;
    const name = encodeURIComponent(popupLabel);

    return {
      view: {
        url: Platform.select({
          ios: `http://maps.apple.com/?ll=${pair}&q=${name}`,
          android: `geo:0,0?q=${pair}(${name})`,
        }),
        fallback: `https://www.google.com/maps/search/?api=1&query=${pair}`,
      },
      directions: {
        url: Platform.select({
          ios: `http://maps.apple.com/?daddr=${pair}&dirflg=d`,
          android: `google.navigation:q=${pair}`,
        }),
        fallback: `https://www.google.com/maps/dir/?api=1&destination=${pair}`,
      },
    };
  }, [coordinates, popupLabel]);

  const openInMaps = useCallback(
    () => mapsLinks && openWithFallback(mapsLinks.view.url, mapsLinks.view.fallback),
    [mapsLinks]
  );

  const getDirections = useCallback(
    () => mapsLinks && openWithFallback(mapsLinks.directions.url, mapsLinks.directions.fallback),
    [mapsLinks]
  );

  // No pin and no geocoder: hand the address text to the phone's Maps app,
  // which does its own search and needs no API key.
  const searchInMaps = useCallback(() => {
    if (!locationText) return;
    const q = encodeURIComponent(`${locationText}, Kenya`);
    openWithFallback(
      Platform.select({
        ios: `http://maps.apple.com/?q=${q}`,
        android: `geo:0,0?q=${q}`,
      }),
      `https://www.google.com/maps/search/?api=1&query=${q}`
    );
  }, [locationText]);

  const shareLocation = useCallback(async () => {
    if (!coordinates) return;
    const { latitude, longitude } = coordinates;
    const lines = [
      popupLabel,
      locationText && locationText !== popupLabel ? locationText : '',
      `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    ].filter(Boolean);

    try {
      await Share.share({ message: lines.join('\n') });
    } catch (err) {
      console.warn('Share failed:', err?.message || err);
    }
  }, [coordinates, popupLabel, locationText]);

  const retry = () => {
    setMapError(null);
    setGeocodeError(null);
    setMapReady(false);
    setReloadKey((k) => k + 1);
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  const handleMessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'ready') setMapReady(true);
    else if (msg.type === 'unavailable') setMapError(MAP_LOAD_ERROR);
  };

  // Links inside the map (such as the attribution) open in the browser
  // instead of replacing the map.
  const handleShouldStart = (request) => {
    const url = safeText(request?.url);
    if (/^(about:|data:)/i.test(url)) return true;
    Linking.openURL(url).catch(() => {});
    return false;
  };

  /* ---------- Render ---------- */

  const showMap = !!coordinates && !error;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* Header sits below the status bar / notch using the real inset. */}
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
        <TouchableOpacity
          style={styles.headerButton}
          onPress={goBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Location
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        {showMap ? (
          <TouchableOpacity
            style={styles.headerButton}
            onPress={shareLocation}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Share location"
          >
            <Ionicons name="share-outline" size={19} color="#fff" />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Body */}
      <View style={styles.content}>
        {error ? (
          <View style={styles.stateWrap}>
            <View style={[styles.stateIcon, { backgroundColor: C.dangerSoft }]}>
              <Ionicons
                name={mapError ? 'cloud-offline-outline' : 'location-outline'}
                size={32}
                color={C.danger}
              />
            </View>
            <Text style={styles.stateTitle}>
              {mapError ? "Couldn't load the map" : "Couldn't find this location"}
            </Text>
            <Text style={styles.stateText}>{error}</Text>
            <View style={styles.stateActions}>
              <TouchableOpacity style={styles.secondaryButton} onPress={goBack} activeOpacity={0.85}>
                <Text style={styles.secondaryButtonText}>Go back</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryButton} onPress={retry} activeOpacity={0.85}>
                <Ionicons name="refresh" size={17} color="#fff" />
                <Text style={styles.primaryButtonText}>Try again</Text>
              </TouchableOpacity>
            </View>
            {!mapError && locationText ? (
              <TouchableOpacity style={styles.linkButton} onPress={searchInMaps} activeOpacity={0.8}>
                <Ionicons name="map-outline" size={17} color={C.primary} />
                <Text style={styles.linkButtonText}>Search this address in Maps</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : loading || !coordinates ? (
          <View style={styles.stateWrap}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={styles.loadingText}>Finding this location…</Text>
          </View>
        ) : (
          <>
            <WebView
              key={reloadKey}
              originWhitelist={['*']}
              source={{ html: mapHtml }}
              style={styles.map}
              javaScriptEnabled
              setSupportMultipleWindows={false}
              onShouldStartLoadWithRequest={handleShouldStart}
              onMessage={handleMessage}
              onError={() => setMapError(MAP_LOAD_ERROR)}
              onHttpError={() => setMapError(MAP_LOAD_ERROR)}
            />

            {!mapReady ? (
              <View style={styles.webviewLoading} pointerEvents="none">
                <ActivityIndicator size="large" color={C.primary} />
              </View>
            ) : null}

            {/* Location card floating over the map */}
            <View style={[styles.infoCard, SHADOW]} pointerEvents="none">
              <View style={styles.infoIcon}>
                <Ionicons name="location" size={18} color={C.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.infoTitle} numberOfLines={2}>
                  {popupLabel}
                </Text>
                <Text style={styles.infoMeta} numberOfLines={2}>
                  {isApproximate
                    ? 'Approximate, based on the listed area'
                    : 'Exact location set by the lister'}
                  {'  ·  '}
                  {formatCoords(coordinates)}
                </Text>
              </View>
            </View>
          </>
        )}
      </View>

      {/* Sticky action bar */}
      {showMap ? (
        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(insets.bottom, 12),
              paddingLeft: 14 + insets.left,
              paddingRight: 14 + insets.right,
            },
          ]}
        >
          <TouchableOpacity
            style={styles.footerPrimary}
            onPress={getDirections}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Get directions"
          >
            <Ionicons name="navigate" size={18} color="#fff" />
            <Text style={styles.footerPrimaryText}>Get directions</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.footerSecondary}
            onPress={openInMaps}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Open in Maps"
          >
            <Ionicons name="map-outline" size={21} color={C.primary} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.primary },
  content: { flex: 1, backgroundColor: C.bg },

  header: {
    paddingBottom: 16,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, marginHorizontal: 12 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  headerSubtitle: { marginTop: 1, fontSize: 12.5, color: 'rgba(255,255,255,0.72)' },

  map: { flex: 1, backgroundColor: '#DCE4E3' },
  webviewLoading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.bg,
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
  infoIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTitle: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  infoMeta: { marginTop: 2, fontSize: 12, lineHeight: 17, color: C.muted },

  stateWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  loadingText: { marginTop: 14, fontSize: 14, color: C.muted, fontWeight: '600' },
  stateIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: { marginTop: 18, fontSize: 18, fontWeight: '800', color: C.ink },
  stateText: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 21,
    color: C.muted,
  },
  stateActions: { marginTop: 22, flexDirection: 'row', gap: 10 },
  linkButton: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
  },
  linkButtonText: { fontSize: 14, fontWeight: '700', color: C.primary },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 46,
    paddingHorizontal: 18,
    borderRadius: R.md,
    backgroundColor: C.primary,
  },
  primaryButtonText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  secondaryButton: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { fontSize: 14.5, fontWeight: '700', color: C.body },

  footer: {
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  footerPrimary: {
    flex: 1,
    height: 52,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  footerPrimaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  footerSecondary: {
    width: 52,
    height: 52,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
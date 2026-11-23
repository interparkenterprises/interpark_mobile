import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  Animated,
  BackHandler,
  Easing,
  Image,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/*
|--------------------------------------------------------------------------
| INTERPARK ONBOARDING
|--------------------------------------------------------------------------
| Three swipeable intro slides.
|
| Layout (same on every slide):
|   - Fixed header : brand wordmark (appears from slide 2) + Skip
|   - Hero card    : photo if you pass one, otherwise a branded illustration
|   - Text block   : headline, one-line description, supporting content
|   - Fixed footer : page dots + one primary button
|
| Dependency:
|   npx expo install expo-linear-gradient
|
| Optional photos (the screens look finished without them):
|
|   <Onboarding
|     images={{
|       welcome: require('../assets/onboarding-house.jpg'),
|       explore: require('../assets/onboarding-living.jpg'),
|       finish:  require('../assets/onboarding-map.jpg'),
|     }}
|     onFinish={() => navigation.replace('GuestMode')}
|   />
*/

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primaryDeep: '#0A4452',
  primarySoft: '#E3F1F4',
  success: '#12805C',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
};

const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

const SHADOW_CARD = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
  },
  android: { elevation: 6, shadowColor: '#0B2530' },
});

const SIDE = 24; // side padding on every slide
const BUTTON_H = 56;
const HEADER_H = 40;
const DOTS_H = 8;
const DOTS_GAP = 18;

const SLIDES = [{ key: 'welcome' }, { key: 'explore' }, { key: 'start' }];

/*
|--------------------------------------------------------------------------
| BRAND LOGO
|--------------------------------------------------------------------------
| The same wordmark as the home screen (PropertiesList): bold black "INTER"
| next to "PARK" in a teal frame. `tone="light"` is the white version for
| dark or photo backgrounds. `size` scales the whole mark.
|
| TIP: move this into src/components/InterparkLogo.js and import it from
| both screens so the brand stays in sync.
*/

const InterparkLogo = ({ size = 22, tone = 'dark' }) => {
  const light = tone === 'light';
  const k = size / 22;

  return (
    <View
      style={styles.logoRow}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Interpark Enterprises Limited"
    >
      <Text
        style={{
          fontSize: size,
          lineHeight: 26 * k,
          fontWeight: '900',
          letterSpacing: 0.5 * k,
          color: light ? '#FFFFFF' : '#0B0B0B',
        }}
      >
        INTER
      </Text>
      <View
        style={{
          marginLeft: 3 * k,
          paddingHorizontal: 5 * k,
          borderWidth: 2.5 * k,
          borderColor: light ? '#FFFFFF' : C.primary,
          backgroundColor: light ? 'transparent' : C.surface,
          justifyContent: 'center',
        }}
      >
        <Text
          style={{
            fontSize: size,
            lineHeight: 24 * k,
            fontWeight: '900',
            letterSpacing: 0.5 * k,
            color: light ? '#FFFFFF' : C.primary,
          }}
        >
          PARK
        </Text>
      </View>
    </View>
  );
};

/*
|--------------------------------------------------------------------------
| SHARED PIECES
|--------------------------------------------------------------------------
*/

/* Gentle fade + slide so content glides in as you swipe. */
const pageMotion = (scrollX, i, width) => ({
  opacity: scrollX.interpolate({
    inputRange: [(i - 0.7) * width, i * width, (i + 0.7) * width],
    outputRange: [0, 1, 0],
    extrapolate: 'clamp',
  }),
  transform: [
    {
      translateX: scrollX.interpolate({
        inputRange: [(i - 1) * width, i * width, (i + 1) * width],
        outputRange: [width * 0.16, 0, -width * 0.16],
        extrapolate: 'clamp',
      }),
    },
  ],
});

const headlineSize = (width, height) =>
  Math.min(36, width * 0.092) * (height < 700 ? 0.9 : 1);

/* Soft decorative circle for the gradient hero cards. */
const Orb = ({ size, style, opacity = 0.08 }) => (
  <View
    pointerEvents="none"
    style={[
      {
        position: 'absolute',
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: `rgba(255,255,255,${opacity})`,
      },
      style,
    ]}
  />
);

/*
 * Rounded hero card. A photo (with a dark scrim so overlays stay readable)
 * when provided, otherwise a branded gradient. The outer view carries the
 * shadow and the inner view clips, so the shadow is never cut off on iOS.
 */
const Hero = ({ image, colors, orbs = true, children }) => (
  <View style={[styles.heroShadow, SHADOW_CARD]}>
    <View style={styles.hero}>
      {image ? (
        <>
          <Image source={image} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <LinearGradient
            colors={['rgba(8,35,44,0.15)', 'rgba(8,35,44,0.6)']}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <LinearGradient
          colors={colors || [C.primary, C.primaryDark, C.primaryDeep]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}

      {!image && orbs ? (
        <>
          <Orb size={260} style={{ top: -90, right: -70 }} opacity={0.08} />
          <Orb size={180} style={{ bottom: -70, left: -50 }} opacity={0.06} />
        </>
      ) : null}

      {children}
    </View>
  </View>
);

/* Shared slide frame: soft background, hero on top, text underneath. */
const SlideShell = ({ i, width, height, top, bottom, scrollX, hero, children }) => (
  <View style={{ width, height }}>
    <LinearGradient
      colors={['#E6F2F5', '#F7FBFC', '#FFFFFF']}
      locations={[0, 0.5, 1]}
      style={StyleSheet.absoluteFill}
    />
    <View style={{ flex: 1, paddingTop: top, paddingBottom: bottom }}>
      <Animated.View style={[styles.heroSlot, pageMotion(scrollX, i, width)]}>{hero}</Animated.View>
      <Animated.View style={[styles.textSlot, pageMotion(scrollX, i, width)]}>{children}</Animated.View>
    </View>
  </View>
);

/* Small white label that floats over a hero. */
const Chip = ({ icon, label, style }) => (
  <View style={[styles.chip, SHADOW_SOFT, style]}>
    <Ionicons name={icon} size={14} color={C.primary} />
    <Text style={styles.chipText}>{label}</Text>
  </View>
);

/*
|--------------------------------------------------------------------------
| SLIDE 1: WELCOME
|--------------------------------------------------------------------------
*/

const FEATURES = [
  { icon: 'home-outline', title: 'Rent', text: 'with ease' },
  { icon: 'key-outline', title: 'Buy', text: 'with confidence' },
  { icon: 'location-outline', title: 'Explore', text: 'Nairobi' },
];

const WelcomeSlide = ({ i, width, height, layout, scrollX, image }) => {
  const logoSize = Math.min(34, (width - SIDE * 2) * 0.105);
  const hs = headlineSize(width, height);

  return (
    <SlideShell
      i={i}
      width={width}
      height={height}
      top={layout.top}
      bottom={layout.bottom}
      scrollX={scrollX}
      hero={
        <Hero image={image}>
          <View style={styles.heroCenter} pointerEvents="none">
            <InterparkLogo size={logoSize} tone="light" />
          </View>
        </Hero>
      }
    >
      <Text style={[styles.headline, { fontSize: hs, lineHeight: hs * 1.14 }]}>
        Find your{'\n'}
        <Text style={styles.headlineAccent}>perfect home</Text>
      </Text>
      <Text style={styles.sub}>Discover the best apartments, houses and more across Nairobi.</Text>

      <View style={styles.tilesRow}>
        {FEATURES.map((f) => (
          <View key={f.title} style={[styles.tile, SHADOW_SOFT]}>
            <View style={styles.tileIcon}>
              <Ionicons name={f.icon} size={19} color={C.primary} />
            </View>
            <Text style={styles.tileTitle}>{f.title}</Text>
            <Text style={styles.tileText} numberOfLines={1}>
              {f.text}
            </Text>
          </View>
        ))}
      </View>
    </SlideShell>
  );
};

/*
|--------------------------------------------------------------------------
| SLIDE 2: EXPLORE PROPERTIES
|--------------------------------------------------------------------------
*/

const EXPLORE_ROWS = [
  {
    icon: 'search-outline',
    title: 'Advanced search',
    text: 'Filter by area, price and bedrooms.',
  },
  {
    icon: 'location-outline',
    title: 'Prime locations',
    text: 'Homes in sought-after neighbourhoods.',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Trusted listings',
    text: 'Posted by real agents and landlords.',
  },
];

const ExploreSlide = ({ i, width, height, layout, scrollX, image }) => {
  const hs = headlineSize(width, height);

  return (
    <SlideShell
      i={i}
      width={width}
      height={height}
      top={layout.top}
      bottom={layout.bottom}
      scrollX={scrollX}
      hero={
        <Hero image={image} colors={['#2A8BA6', C.primary, C.primaryDark]}>
          {!image ? (
            <View style={styles.heroCenter} pointerEvents="none">
              <View style={styles.glassSquare}>
                <Ionicons name="business" size={36} color="#fff" />
              </View>
            </View>
          ) : null}

          <Chip icon="business-outline" label="Apartments" style={{ top: '12%', left: 14 }} />
          <Chip icon="home-outline" label="Houses" style={{ top: '22%', right: 14 }} />
          <Chip icon="map-outline" label="Land" style={{ bottom: '22%', left: 14 }} />
          <Chip icon="storefront-outline" label="Commercial" style={{ bottom: '12%', right: 14 }} />
        </Hero>
      }
    >
      <Text style={[styles.headline, { fontSize: hs, lineHeight: hs * 1.14 }]}>
        Explore{'\n'}
        <Text style={styles.headlineAccent}>amazing properties</Text>
      </Text>
      <Text style={styles.sub}>
        From cosy apartments to spacious homes, find the right place for your lifestyle.
      </Text>

      <View style={styles.rows}>
        {EXPLORE_ROWS.map((r) => (
          <View key={r.title} style={styles.row}>
            <View style={styles.rowIcon}>
              <Ionicons name={r.icon} size={20} color={C.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{r.title}</Text>
              <Text style={styles.rowText} numberOfLines={1}>
                {r.text}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </SlideShell>
  );
};

/*
|--------------------------------------------------------------------------
| SLIDE 3: GET STARTED
|--------------------------------------------------------------------------
*/

const PERKS = ['Real-time listings', 'Search near your location', 'Message agents directly'];

const MapArt = () => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none">
    {/* Parks */}
    <View style={[styles.mapPark, { top: '10%', left: '60%', width: '30%', height: '24%' }]} />
    <View style={[styles.mapPark, { top: '64%', left: '6%', width: '26%', height: '26%' }]} />

    {/* Roads */}
    <View style={[styles.mapRoad, { top: '34%', transform: [{ rotate: '22deg' }] }]} />
    <View style={[styles.mapRoad, { top: '62%', transform: [{ rotate: '-16deg' }] }]} />
    <View style={[styles.mapRoadThin, { top: '46%', transform: [{ rotate: '68deg' }] }]} />
    <View style={[styles.mapRoadThin, { top: '80%', transform: [{ rotate: '4deg' }] }]} />

    {/* Pin with soft rings */}
    <View style={[styles.heroCenter, { paddingBottom: 30 }]}>
      <View style={styles.pinRingOuter}>
        <View style={styles.pinRingInner}>
          <View style={[styles.pinCore, SHADOW_SOFT]}>
            <Ionicons name="location" size={28} color={C.primary} />
          </View>
        </View>
      </View>
    </View>
  </View>
);

const StartSlide = ({ i, width, height, layout, scrollX, image }) => {
  const hs = headlineSize(width, height);

  return (
    <SlideShell
      i={i}
      width={width}
      height={height}
      top={layout.top}
      bottom={layout.bottom}
      scrollX={scrollX}
      hero={
        <Hero image={image} colors={['#DDECF0', '#C9E0E6']} orbs={false}>
          {!image ? <MapArt /> : null}

          <View style={[styles.liveCard, SHADOW_SOFT]} pointerEvents="none">
            <View style={styles.liveDot} />
            <View>
              <Text style={styles.liveTitle}>Live listings</Text>
              <Text style={styles.liveText}>Updated in real time</Text>
            </View>
          </View>
        </Hero>
      }
    >
      <Text style={[styles.headline, { fontSize: hs, lineHeight: hs * 1.14 }]}>
        Explore. <Text style={styles.headlineAccent}>Rent. Buy.</Text>
      </Text>
      <Text style={styles.sub}>Get the best deals, save time and enjoy a seamless experience.</Text>

      <View style={styles.perks}>
        {PERKS.map((p) => (
          <View key={p} style={styles.perkRow}>
            <Ionicons name="checkmark-circle" size={22} color={C.primary} />
            <Text style={styles.perkText}>{p}</Text>
          </View>
        ))}
      </View>
    </SlideShell>
  );
};

/*
|--------------------------------------------------------------------------
| FOOTER: DOTS + BUTTON
|--------------------------------------------------------------------------
*/

/* Active dot stretches into a pill. */
const Dot = ({ active }) => {
  const w = useRef(new Animated.Value(active ? 26 : 8)).current;

  useEffect(() => {
    Animated.timing(w, {
      toValue: active ? 26 : 8,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // width cannot use the native driver
    }).start();
  }, [active, w]);

  return (
    <Animated.View
      style={[styles.dot, { width: w, backgroundColor: active ? C.primary : '#C5D8DE' }]}
    />
  );
};

const Dots = ({ index }) => (
  <View style={styles.dots} pointerEvents="none" accessibilityElementsHidden>
    {SLIDES.map((s, k) => (
      <Dot key={s.key} active={k === index} />
    ))}
  </View>
);

/*
|--------------------------------------------------------------------------
| MAIN
|--------------------------------------------------------------------------
*/

export default function Onboarding({ onFinish, onSkip, images = {} }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const listRef = useRef(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const [index, setIndex] = useState(0);
  const last = SLIDES.length - 1;

  // Fixed header / footer positions. Slides reserve the space they cover.
  const headerTop = insets.top + 10;
  const footerBottom = Math.max(insets.bottom, 12) + 12;
  const layout = {
    top: headerTop + HEADER_H + 14,
    bottom: footerBottom + BUTTON_H + DOTS_GAP + DOTS_H + 22,
  };

  const finish = useCallback(() => {
    if (onFinish) onFinish();
  }, [onFinish]);

  const skip = useCallback(() => {
    if (onSkip) onSkip();
    else finish();
  }, [onSkip, finish]);

  const goTo = useCallback(
    (i) => listRef.current?.scrollToOffset({ offset: i * width, animated: true }),
    [width]
  );

  const goNext = useCallback(() => {
    if (index >= last) finish();
    else goTo(index + 1);
  }, [index, last, finish, goTo]);

  // Android back button steps back through the slides first.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (index > 0) {
        goTo(index - 1);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [index, goTo]);

  const onViewable = useRef(({ viewableItems }) => {
    if (viewableItems?.length && viewableItems[0].index != null) {
      setIndex(viewableItems[0].index);
    }
  }).current;
  const viewConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;

  const renderSlide = ({ item, index: i }) => {
    const common = { i, width, height, layout, scrollX };
    if (item.key === 'welcome') return <WelcomeSlide {...common} image={images.welcome} />;
    if (item.key === 'explore') return <ExploreSlide {...common} image={images.explore} />;
    return <StartSlide {...common} image={images.finish} />;
  };

  const isLast = index === last;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      <Animated.FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(s) => s.key}
        renderItem={renderSlide}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewConfig}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
          useNativeDriver: true,
        })}
      />

      {/* Fixed header: logo appears after the welcome slide (which shows it big), Skip fades out on the last */}
      <View style={[styles.header, { top: headerTop }]} pointerEvents="box-none">
        <Animated.View
          pointerEvents="none"
          style={{
            opacity: scrollX.interpolate({
              inputRange: [0, width * 0.6],
              outputRange: [0, 1],
              extrapolate: 'clamp',
            }),
          }}
        >
          <InterparkLogo size={20} />
        </Animated.View>

        <Animated.View
          pointerEvents={isLast ? 'none' : 'auto'}
          style={{
            opacity: scrollX.interpolate({
              inputRange: [(last - 1) * width, last * width],
              outputRange: [1, 0],
              extrapolate: 'clamp',
            }),
          }}
        >
          <TouchableOpacity
            onPress={skip}
            style={styles.skipBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Skip introduction"
          >
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>

      {/* Fixed footer */}
      <View style={[styles.footer, { bottom: footerBottom }]}>
        <Dots index={index} />
        <TouchableOpacity
          style={[styles.button, SHADOW_CARD]}
          onPress={goNext}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel={isLast ? 'Get started' : 'Next'}
        >
          <Text style={styles.buttonText}>{isLast ? 'Get started' : 'Next'}</Text>
          <Ionicons name="arrow-forward" size={20} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },

  /* Logo */
  logoRow: { flexDirection: 'row', alignItems: 'center' },

  /* Header */
  header: {
    position: 'absolute',
    left: SIDE,
    right: SIDE,
    height: HEADER_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 5,
  },
  skipBtn: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: { fontSize: 13.5, fontWeight: '700', color: C.primaryDark },

  /* Hero */
  heroSlot: { flex: 1, minHeight: 120, marginHorizontal: SIDE },
  heroShadow: { flex: 1, borderRadius: 28, backgroundColor: C.primaryDark },
  hero: { flex: 1, borderRadius: 28, overflow: 'hidden' },
  heroCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassSquare: {
    width: 76,
    height: 76,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    backgroundColor: C.surface,
  },
  chipText: { fontSize: 12.5, fontWeight: '700', color: C.ink },

  /* Text block */
  textSlot: { paddingHorizontal: SIDE, marginTop: 22 },
  headline: { fontWeight: '800', color: C.ink, letterSpacing: -0.7 },
  headlineAccent: { color: C.primary },
  sub: { marginTop: 10, fontSize: 15.5, lineHeight: 22, color: C.body },

  /* Slide 1: feature tiles */
  tilesRow: { marginTop: 18, flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1,
    padding: 12,
    borderRadius: 16,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  tileIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  tileTitle: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  tileText: { marginTop: 1, fontSize: 12, color: C.muted },

  /* Slide 2: feature rows */
  rows: { marginTop: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  rowText: { marginTop: 1, fontSize: 13, color: C.body },

  /* Slide 3: map art */
  mapPark: { position: 'absolute', backgroundColor: '#BFDFCB', borderRadius: 12 },
  mapRoad: {
    position: 'absolute',
    left: '-10%',
    width: '130%',
    height: 10,
    backgroundColor: '#FFFFFF',
  },
  mapRoadThin: {
    position: 'absolute',
    left: '-10%',
    width: '130%',
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  pinRingOuter: {
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(27,112,137,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinRingInner: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: 'rgba(27,112,137,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCore: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveCard: {
    position: 'absolute',
    left: 14,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: C.surface,
  },
  liveDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.success },
  liveTitle: { fontSize: 12.5, fontWeight: '800', color: C.ink },
  liveText: { marginTop: 1, fontSize: 11.5, color: C.muted },
  perks: { marginTop: 16, gap: 10 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  perkText: { fontSize: 15.5, fontWeight: '500', color: C.ink },

  /* Footer */
  footer: { position: 'absolute', left: SIDE, right: SIDE },
  dots: {
    height: DOTS_H,
    marginBottom: DOTS_GAP,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dot: { height: DOTS_H, borderRadius: DOTS_H / 2 },
  button: {
    height: BUTTON_H,
    borderRadius: 16,
    backgroundColor: C.primaryDark,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  buttonText: { fontSize: 17, fontWeight: '700', color: '#fff' },
});
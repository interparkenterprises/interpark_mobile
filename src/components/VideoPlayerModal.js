// src/components/VideoPlayerModal.js
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';

const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
  },
  android: { elevation: 5, shadowColor: '#0B2530' },
});

/*
|--------------------------------------------------------------------------
| IN-APP VIDEO PLAYER
|--------------------------------------------------------------------------
| Requires:  npx expo install expo-video
|
| Plays direct video files (mp4, mov, m4v, webm, m3u8) inside the app with
| native controls, fullscreen and picture-in-picture.
|
| YouTube / Vimeo page links are not video files, so they cannot play in a
| native player. canPlayInApp(url) tells you which kind of link you have, so
| the caller can open those in the browser instead.
*/

const BRAND = '#1B7089';
const BRAND_DARK = '#0F5567';
const BRAND_SOFT = '#E3F1F4';
const INK = '#102A32';
const BODY = '#456069';
const LINE = '#E4EDEF';

// Shows the fullscreen button in the native controls (replaces the deprecated
// `allowsFullscreen` prop). Defined outside the component so it stays stable.
const FULLSCREEN_OPTIONS = { enable: true };

const EMBED_ONLY = /(youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch|instagram\.com|tiktok\.com)/i;

/* True when the link is a video file we can play natively. */
export const canPlayInApp = (url) => {
  const value = String(url || '').trim();
  if (!/^https?:\/\//i.test(value)) return false;
  return !EMBED_ONLY.test(value);
};

/*
|--------------------------------------------------------------------------
| CARD (replaces the old "watch video" button on the details screen)
|--------------------------------------------------------------------------
*/

export const VideoCard = ({ onPress, image, title }) => (
  <View style={styles.videoSection}>
    <Text style={styles.videoHeading}>Video tour</Text>

    <TouchableOpacity
      style={[styles.posterShadow, SHADOW]}
      onPress={onPress}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel="Watch property video"
    >
      <View style={styles.poster}>
        {image ? (
          <Image source={{ uri: image }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <LinearGradient colors={[BRAND, BRAND_DARK]} style={StyleSheet.absoluteFill} />
        )}

        {/* Darkens the photo so the play button and text stay readable */}
        <LinearGradient
          colors={['rgba(8,35,44,0.10)', 'rgba(8,35,44,0.78)']}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.posterBadge}>
          <Ionicons name="videocam" size={13} color="#fff" />
          <Text style={styles.posterBadgeText}>Video</Text>
        </View>

        <View style={styles.posterPlay}>
          <Ionicons name="play" size={30} color={BRAND} style={{ marginLeft: 3 }} />
        </View>

        <View style={styles.posterFooter}>
          <Text style={styles.posterTitle} numberOfLines={1}>
            {title || 'Property video tour'}
          </Text>
          <Text style={styles.posterSub}>Tap to watch in the app</Text>
        </View>
      </View>
    </TouchableOpacity>
  </View>
);

/*
|--------------------------------------------------------------------------
| PLAYER (mounted only while the modal is open, so it is released on close)
|--------------------------------------------------------------------------
*/

const Player = ({ url, title, onClose }) => {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState('loading');
  const [errorText, setErrorText] = useState('');

  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.play();
  });

  useEffect(() => {
    setStatus(player.status || 'loading');
    const sub = player.addListener('statusChange', ({ status: next, error }) => {
      setStatus(next);
      if (next === 'error') setErrorText(error?.message || '');
    });
    return () => sub.remove();
  }, [player]);

  const retry = useCallback(() => {
    setErrorText('');
    setStatus('loading');
    player.replace(url);
    player.play();
  }, [player, url]);

  const openExternally = useCallback(() => {
    Linking.openURL(url).catch(() => {});
  }, [url]);

  const failed = status === 'error';
  const loading = status === 'loading';

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls
        fullscreenOptions={FULLSCREEN_OPTIONS}
        allowsPictureInPicture
      />

      {/* Top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <TouchableOpacity
          style={styles.closeBtn}
          onPress={onClose}
          hitSlop={10}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Close video"
        >
          <Ionicons name="close" size={22} color="#fff" />
        </TouchableOpacity>
        {title ? (
          <Text style={styles.topTitle} numberOfLines={1}>
            {title}
          </Text>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <View style={styles.closeBtnSpacer} />
      </View>

      {/* Loading */}
      {loading && !failed ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#fff" />
          <Text style={styles.overlayText}>Loading video…</Text>
        </View>
      ) : null}

      {/* Error */}
      {failed ? (
        <View style={[styles.overlay, styles.errorOverlay]}>
          <View style={styles.errorIcon}>
            <Ionicons name="videocam-off-outline" size={30} color={BRAND} />
          </View>
          <Text style={styles.errorTitle}>Couldn't play this video</Text>
          <Text style={styles.errorText}>
            {errorText || 'Check your connection and try again.'}
          </Text>

          <TouchableOpacity
            style={styles.errorPrimary}
            onPress={retry}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.errorPrimaryText}>Try again</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.errorSecondary}
            onPress={openExternally}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Open in browser"
          >
            <Text style={styles.errorSecondaryText}>Open in browser</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};

/*
|--------------------------------------------------------------------------
| MODAL
|--------------------------------------------------------------------------
*/

export default function VideoPlayerModal({ visible, url, title, onClose }) {
  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
    >
      {visible && url ? <Player key={url} url={url} title={title} onClose={onClose} /> : null}
    </Modal>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  /* Poster card */
  videoSection: { marginHorizontal: 20, marginTop: 26 },
  videoHeading: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: INK, marginBottom: 12 },
  posterShadow: { borderRadius: 20, backgroundColor: '#fff' },
  poster: {
    aspectRatio: 16 / 9,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: BRAND_DARK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: 'rgba(8,35,44,0.6)',
  },
  posterBadgeText: { fontSize: 11.5, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  posterPlay: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(255,255,255,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterFooter: { position: 'absolute', left: 16, right: 16, bottom: 14 },
  posterTitle: { fontSize: 15.5, fontWeight: '800', color: '#fff' },
  posterSub: { marginTop: 2, fontSize: 12.5, fontWeight: '500', color: 'rgba(255,255,255,0.85)' },

  /* Player */
  screen: { flex: 1, backgroundColor: '#000' },
  video: { flex: 1, backgroundColor: '#000' },

  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnSpacer: { width: 38 },
  topTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },

  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayText: { marginTop: 12, fontSize: 13.5, fontWeight: '600', color: 'rgba(255,255,255,0.9)' },

  errorOverlay: { backgroundColor: '#fff', paddingHorizontal: 32 },
  errorIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: BRAND_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTitle: { marginTop: 18, fontSize: 18, fontWeight: '800', color: INK, textAlign: 'center' },
  errorText: {
    marginTop: 8,
    fontSize: 14.5,
    lineHeight: 21,
    color: BODY,
    textAlign: 'center',
  },
  errorPrimary: {
    marginTop: 22,
    alignSelf: 'stretch',
    height: 48,
    borderRadius: 12,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  errorSecondary: {
    marginTop: 10,
    alignSelf: 'stretch',
    height: 48,
    borderRadius: 12,
    backgroundColor: BRAND_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorSecondaryText: { color: BRAND_DARK, fontSize: 14.5, fontWeight: '700' },
});
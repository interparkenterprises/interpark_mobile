// src/components/chat/ChatUI.js
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, R, SHADOW_SOFT, SPACE } from '../../theme';
import { safeText } from '../../utils/chat';

export const Avatar = ({ name, uri, size = 40 }) => {
  const dim = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return <Image source={{ uri }} style={[styles.avatarImg, dim]} />;
  return (
    <View style={[styles.avatarFallback, dim]}>
      <Text style={[styles.avatarInitial, { fontSize: size * 0.4 }]}>
        {(safeText(name).charAt(0) || '?').toUpperCase()}
      </Text>
    </View>
  );
};

export const TypingDots = () => {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;

  useEffect(() => {
    const loops = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(d, { toValue: 1, duration: 320, useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.3, duration: 320, useNativeDriver: true }),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);

  return (
    <View style={[styles.typingBubble, SHADOW_SOFT]}>
      {dots.map((d, i) => (
        <Animated.View key={i} style={[styles.typingDot, { opacity: d }]} />
      ))}
    </View>
  );
};

/* Shown only while the socket is not online. */
export const ConnectionBanner = ({ status, offlineText = 'You are offline. Reconnecting…' }) => {
  if (status === 'online') return null;
  const offline = status === 'offline';
  return (
    <View style={[styles.banner, offline && styles.bannerOffline]} accessibilityLiveRegion="polite">
      {offline ? (
        <Ionicons name="cloud-offline-outline" size={16} color={C.danger} />
      ) : (
        <ActivityIndicator size="small" color={C.primary} />
      )}
      <Text style={[styles.bannerText, offline && { color: C.danger }]}>
        {offline ? offlineText : 'Connecting…'}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  avatarImg: { backgroundColor: C.primarySoft },
  avatarFallback: { backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontWeight: '800', color: C.primary },

  typingBubble: {
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: SPACE.md + 2,
    paddingVertical: SPACE.md - 2,
    borderRadius: R.lg,
    borderBottomLeftRadius: 4,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  typingDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.muted },

  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    paddingVertical: SPACE.sm,
    backgroundColor: C.accentSoft,
  },
  bannerOffline: { backgroundColor: C.dangerSoft },
  bannerText: { fontSize: 13, fontWeight: '600', color: C.body },
});

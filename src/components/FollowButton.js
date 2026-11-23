// src/components/FollowButton.js
//
//   <FollowButton agentId={id} agentName="Jane" />            full size
//   <FollowButton agentId={id} agentName="Jane" compact />    small pill for cards
//
// Renders nothing for a missing agent id or for your own listings. Decide where
// it appears (clients only) in the screen that uses it.

import React, { useCallback } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '../contexts/AuthContext';
import useFollows from '../hooks/useFollows';
import { C, R, SPACE } from '../theme';

export default function FollowButton({ agentId, agentName, compact = false, style }) {
  const { user } = useAuth();
  const myId = user?.id ? String(user.id) : null;
  const id = agentId ? String(agentId) : null;

  const { isFollowing, isBusy, follow, unfollow } = useFollows(myId);
  const following = isFollowing(id);
  const busy = isBusy(id);
  const name = agentName || 'this agent';

  const toggle = useCallback(async () => {
    if (busy || !id) return;

    if (following) {
      Alert.alert(`Unfollow ${name}?`, 'You will stop getting updates when they add new properties.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unfollow',
          style: 'destructive',
          onPress: async () => {
            const res = await unfollow(id);
            if (!res.ok && res.error) Alert.alert('Could not unfollow', res.error);
          },
        },
      ]);
      return;
    }

    const res = await follow(id);
    if (res.ok) {
      Alert.alert('Following', `You will be notified when ${name} adds a new property.`);
    } else if (res.error) {
      Alert.alert('Could not follow', res.error);
    }
  }, [busy, id, following, name, follow, unfollow]);

  if (!id || !myId || id === myId) return null;

  return (
    <TouchableOpacity
      style={[
        styles.base,
        compact && styles.compact,
        following ? styles.following : styles.follow,
        style,
      ]}
      onPress={toggle}
      disabled={busy}
      activeOpacity={0.8}
      hitSlop={compact ? 6 : undefined}
      accessibilityRole="button"
      accessibilityLabel={following ? `Following ${name}. Tap to unfollow` : `Follow ${name}`}
      accessibilityState={{ busy, selected: following }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={following ? C.primary : '#fff'} />
      ) : (
        <Ionicons
          name={following ? 'checkmark' : 'person-add-outline'}
          size={compact ? 13 : 16}
          color={following ? C.primary : '#fff'}
        />
      )}
      <Text style={[styles.text, compact && styles.textCompact, following && styles.textFollowing]}>
        {following ? 'Following' : 'Follow'}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  compact: { height: 28, paddingHorizontal: SPACE.md, gap: 4 },
  follow: { backgroundColor: C.primary, borderColor: C.primary },
  following: { backgroundColor: C.surface, borderColor: C.primary },
  text: { fontSize: 13.5, fontWeight: '700', color: '#fff' },
  textCompact: { fontSize: 12 },
  textFollowing: { color: C.primary },
});
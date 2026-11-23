// src/components/ConnectionsCard.js
//
// Small "Following | Followers" card for the profile screens.
//   <ConnectionsCard showFollowers />   // agents / landlords (AgentProfile)
//   <ConnectionsCard />                 // clients (Profile.js): Following only

import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { API_BASE_URL } from '../config/api';
import { authedRequest, C, R, SHADOW, SPACE } from './ProfileKit';

/*
 * Preferred endpoint: GET /api/follows/counts -> { following, followers }.
 * If the server does not have it (404), we remember that for this app session
 * and fall back to GET /api/follows, which returns the list the user follows.
 * Followers cannot be derived from that list, so it stays null (shown as "–").
 */
let countsEndpointMissing = false;

const listLength = (data) => {
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.follows)
    ? data.follows
    : Array.isArray(data?.following)
    ? data.following
    : Array.isArray(data?.data)
    ? data.data
    : [];
  return list.length;
};

export function useConnectionCounts() {
  const [counts, setCounts] = useState({ following: null, followers: null });

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      (async () => {
        if (!countsEndpointMissing) {
          try {
            const { data } = await authedRequest({
              method: 'get',
              url: `${API_BASE_URL}/api/follows/counts`,
              timeout: 15000,
            });
            if (!cancelled) {
              setCounts({
                following: Number(data?.following) || 0,
                followers: Number(data?.followers) || 0,
              });
            }
            return;
          } catch (err) {
            if (err?.response?.status === 404) {
              countsEndpointMissing = true; // do not hit it again this session
            } else {
              console.warn('Connection counts unavailable:', err?.response?.status || err?.message);
              return;
            }
          }
        }

        // Fallback: count the follows list.
        try {
          const { data } = await authedRequest({
            method: 'get',
            url: `${API_BASE_URL}/api/follows`,
            timeout: 15000,
          });
          if (!cancelled) setCounts({ following: listLength(data), followers: null });
        } catch (err) {
          console.warn('Following count unavailable:', err?.response?.status || err?.message);
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [])
  );

  return counts;
}

const display = (n) => (n === null || n === undefined ? '–' : String(n));

const Cell = ({ icon, label, value, onPress, divider }) => (
  <TouchableOpacity
    style={[styles.cell, divider && styles.cellDivider]}
    onPress={onPress}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={`${label}, ${value === '–' ? 'unavailable' : value}`}
  >
    <Ionicons name={icon} size={20} color={C.primary} />
    <Text style={styles.value}>{value}</Text>
    <Text style={styles.label}>{label}</Text>
  </TouchableOpacity>
);

export default function ConnectionsCard({ showFollowers = false }) {
  const navigation = useNavigation();
  const counts = useConnectionCounts();

  // "Connections" is registered once, in the Agent / Client dashboard stacks.
  const open = (initialTab) => navigation.navigate('Connections', { initialTab });

  return (
    <View style={[styles.card, SHADOW]}>
      <Cell
        icon="person-add-outline"
        label="Following"
        value={display(counts.following)}
        onPress={() => open('following')}
      />
      {showFollowers ? (
        <Cell
          icon="people-outline"
          label="Followers"
          value={display(counts.followers)}
          onPress={() => open('followers')}
          divider
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    marginHorizontal: SPACE.lg,
    marginBottom: SPACE.md,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    paddingVertical: SPACE.md,
  },
  cell: { flex: 1, alignItems: 'center', gap: 2 },
  cellDivider: { borderLeftWidth: 1, borderLeftColor: C.line },
  value: { fontSize: 20, fontWeight: '800', color: C.ink },
  label: { fontSize: 12.5, fontWeight: '600', color: C.muted },
});
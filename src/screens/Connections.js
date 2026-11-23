// src/screens/Connections.js
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { getAccountKind } from '../utils/roles';
import { tokenStore } from '../services/authApi';
import { API_BASE_URL } from '../config/api';

const C = {
  primary: '#1B7089',
  primarySoft: '#E3F1F4',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
};

const authedRequest = async (config) => {
  let token = null;
  try {
    token = await tokenStore.getAccess();
  } catch {}
  return axios({
    ...config,
    timeout: 20000,
    headers: {
      ...(config.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
};

const nameOf = (u) => u?.name || 'Interpark user';

const kindLabel = (u) => {
  const t = String(u?.accountType || u?.role || '').toUpperCase();
  if (t.includes('LANDLORD')) return 'Landlord';
  if (t.includes('AGENT')) return 'Agent';
  if (t.includes('CLIENT')) return 'Client';
  return '';
};

const since = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-KE', { month: 'short', year: 'numeric' });
};

const Row = ({ user, subtitle, action }) => (
  <View style={styles.row}>
    <View style={styles.avatar}>
      <Text style={styles.avatarText}>{nameOf(user).charAt(0).toUpperCase()}</Text>
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.name} numberOfLines={1}>
        {nameOf(user)}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {subtitle}
      </Text>
    </View>
    {action}
  </View>
);

export default function Connections() {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const isClient = getAccountKind(user) === 'CLIENT';
  const tabs = useMemo(
    () => (isClient ? ['following'] : ['following', 'followers']),
    [isClient]
  );

  const [tab, setTab] = useState(
    tabs.includes(route.params?.initialTab) ? route.params.initialTab : 'following'
  );
  const [following, setFollowing] = useState([]);
  const [followers, setFollowers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Honour a new initialTab when the screen is reopened with different params.
  useEffect(() => {
    const requested = route.params?.initialTab;
    if (requested && tabs.includes(requested)) setTab(requested);
  }, [route.params?.initialTab, tabs]);

  const load = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setError('');

        const calls = [
          authedRequest({ method: 'get', url: `${API_BASE_URL}/api/follows/following` }),
        ];
        if (!isClient) {
          calls.push(
            authedRequest({ method: 'get', url: `${API_BASE_URL}/api/follows/followers` })
          );
        }

        const [a, b] = await Promise.all(calls);
        setFollowing(a.data?.following || []);
        if (b) setFollowers(b.data?.followers || []);
      } catch (err) {
        setError(
          err?.response?.data?.error || 'Could not load. Check your connection and try again.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isClient]
  );

  useEffect(() => {
    load();
  }, [load]);

  const unfollow = useCallback(
    (item) => {
      Alert.alert('Unfollow', `Stop following ${nameOf(item.agent)}?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unfollow',
          style: 'destructive',
          onPress: async () => {
            const prev = following;
            setFollowing((cur) => cur.filter((f) => f.agentId !== item.agentId));
            try {
              await authedRequest({
                method: 'delete',
                url: `${API_BASE_URL}/api/follows/${encodeURIComponent(item.agentId)}`,
              });
            } catch {
              setFollowing(prev);
              Alert.alert('Could not update', 'Please try again.');
            }
          },
        },
      ]);
    },
    [following]
  );

  const data = tab === 'following' ? following : followers;

  const renderItem = ({ item }) =>
    tab === 'following' ? (
      <Row
        user={item.agent}
        subtitle={[
          kindLabel(item.agent),
          `${item.agent?.listingCount || 0} ${item.agent?.listingCount === 1 ? 'listing' : 'listings'}`,
          since(item.createdAt) && `since ${since(item.createdAt)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
        action={
          <TouchableOpacity
            style={styles.btn}
            onPress={() => unfollow(item)}
            accessibilityRole="button"
            accessibilityLabel={`Unfollow ${nameOf(item.agent)}`}
          >
            <Text style={styles.btnText}>Following</Text>
          </TouchableOpacity>
        }
      />
    ) : (
      <Row
        user={item.user}
        subtitle={[kindLabel(item.user), since(item.createdAt) && `followed ${since(item.createdAt)}`]
          .filter(Boolean)
          .join(' · ')}
      />
    );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={10}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={21} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.title}>{isClient ? 'Following' : 'Connections'}</Text>
      </View>

      {!isClient ? (
        <View style={styles.tabs}>
          {tabs.map((t) => {
            const active = tab === t;
            const count = t === 'following' ? following.length : followers.length;
            return (
              <TouchableOpacity
                key={t}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => setTab(t)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {t === 'following' ? 'Following' : 'Followers'} {count}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(i, idx) => String(i.agentId || i.followerId || idx)}
          renderItem={renderItem}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(true)}
              tintColor={C.primary}
              colors={[C.primary]}
            />
          }
          contentContainerStyle={[
            data.length === 0 && { flexGrow: 1 },
            { paddingBottom: insets.bottom + 24 },
          ]}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons
                name={error ? 'cloud-offline-outline' : 'people-outline'}
                size={40}
                color={C.muted}
              />
              <Text style={styles.emptyTitle}>
                {error
                  ? "Couldn't load"
                  : tab === 'following'
                  ? 'Not following anyone yet'
                  : 'No followers yet'}
              </Text>
              <Text style={styles.emptyText}>
                {error ||
                  (tab === 'following'
                    ? 'Tap Follow on any listing to keep up with its agent or landlord.'
                    : 'People who follow you will appear here.')}
              </Text>
              {error ? (
                <TouchableOpacity style={styles.retry} onPress={() => load()}>
                  <Text style={styles.retryText}>Try again</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 16,
    backgroundColor: C.primary,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#fff', fontSize: 20, fontWeight: '800' },
  tabs: {
    flexDirection: 'row',
    backgroundColor: C.surface,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  tab: {
    flex: 1,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  tabActive: { borderBottomColor: C.primary },
  tabText: { fontSize: 14, fontWeight: '600', color: C.muted },
  tabTextActive: { color: C.primary, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: C.surface,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 17, fontWeight: '800', color: C.primary },
  name: { fontSize: 15, fontWeight: '700', color: C.ink },
  sub: { marginTop: 2, fontSize: 12.5, color: C.muted },
  btn: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontSize: 12.5, fontWeight: '700', color: C.primary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyTitle: { marginTop: 12, fontSize: 17, fontWeight: '800', color: C.ink, textAlign: 'center' },
  emptyText: { marginTop: 6, fontSize: 14, color: C.body, textAlign: 'center' },
  retry: {
    marginTop: 18,
    height: 42,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
});
// src/screens/FollowUpdates.js
//
// Inbox of "new listing" updates from the agents the client follows.
// Register it in ClientDashboard's stack as  name="FollowUpdates".

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../contexts/AuthContext';
import { bindUser, fetchUpdates, markUpdatesRead } from '../services/followUpdatesStore';
import { useFollowUnread } from '../hooks/useFollowUpdates';
import { C, R, SHADOW_SOFT, SPACE, TYPE } from '../theme';

const LEGACY_IMAGE_BASE_URL =
  'https://interpark-uploads.nyc3.cdn.digitaloceanspaces.com/Propertypic';

const firstImageUrl = (property) => {
  const raw = Array.isArray(property?.images) ? property.images[0] : null;
  if (!raw) return null;
  const value =
    typeof raw === 'string'
      ? raw
      : raw.url || raw.downloadUrl || raw.downloadURL || raw.path || raw.filename || '';
  if (!value) return null;
  return /^https?:\/\//i.test(value)
    ? value
    : `${LEGACY_IMAGE_BASE_URL}/${encodeURIComponent(value)}`;
};

const timeAgo = (iso) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return '';
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
};

const UpdateRow = memo(function UpdateRow({ item, onPress }) {
  const unread = !item.readAt;
  const image = firstImageUrl(item.property);
  const removed = !item.property;

  return (
    <TouchableOpacity
      style={[styles.card, SHADOW_SOFT, unread && styles.cardUnread]}
      onPress={() => onPress(item)}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${unread ? 'Unread. ' : ''}${item.title}. ${item.body}. ${timeAgo(item.createdAt)}`}
    >
      {image ? (
        <Image source={{ uri: image }} style={styles.thumb} />
      ) : (
        <View style={[styles.thumb, styles.thumbEmpty]}>
          <Ionicons name="home-outline" size={22} color={C.muted} />
        </View>
      )}

      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={2}>
            {item.title}
          </Text>
          {unread ? <View style={styles.dot} /> : null}
        </View>
        <Text style={styles.body} numberOfLines={2}>
          {removed ? 'This listing is no longer available.' : item.body}
        </Text>
        <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
      </View>
    </TouchableOpacity>
  );
});

export default function FollowUpdates() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : null;

  const { unread } = useFollowUnread(userId);

  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const loadingMoreRef = useRef(false);

  const load = useCallback(async ({ refresh = false } = {}) => {
    try {
      refresh ? setRefreshing(true) : setLoading(true);
      setError('');
      const page = await fetchUpdates();
      setItems(page.updates);
      setCursor(page.nextCursor);
    } catch (err) {
      console.warn('Could not load follow updates:', err?.message || err);
      setError('Could not load updates. Check your connection and try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    bindUser(userId);
    if (userId) load();
  }, [userId, load]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchUpdates({ cursor });
      setItems((cur) => {
        const seen = new Set(cur.map((i) => i.id));
        return [...cur, ...page.updates.filter((u) => !seen.has(u.id))];
      });
      setCursor(page.nextCursor);
    } catch (err) {
      console.warn('Could not load more updates:', err?.message || err);
      setCursor(null); // stop retrying in a loop; pull-to-refresh starts over
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [cursor]);

  const openUpdate = useCallback(
    (item) => {
      if (!item.readAt) {
        const now = new Date().toISOString();
        setItems((cur) => cur.map((i) => (i.id === item.id ? { ...i, readAt: now } : i)));
        markUpdatesRead([item.id]).catch(() => {}); // the count self-corrects on next refresh
      }
      if (item.property?.id) {
        navigation.navigate('PropertyDetails', { propertyId: item.property.id });
      }
    },
    [navigation]
  );

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString();
    setItems((cur) => cur.map((i) => (i.readAt ? i : { ...i, readAt: now })));
    try {
      await markUpdatesRead();
    } catch (err) {
      console.warn('Could not mark updates read:', err?.message || err);
      load({ refresh: true }); // restore the true state
    }
  }, [load]);

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

  const renderEmpty = () => {
    if (loading) return null;
    return (
      <View style={styles.emptyWrap}>
        <View style={styles.emptyIcon}>
          <Ionicons
            name={error ? 'cloud-offline-outline' : 'notifications-outline'}
            size={32}
            color={C.primary}
          />
        </View>
        <Text style={styles.emptyTitle}>{error ? "Couldn't load updates" : 'No updates yet'}</Text>
        <Text style={styles.emptyText}>
          {error || 'Follow agents and landlords to hear about their new properties here.'}
        </Text>
        {error ? (
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => load()}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.emptyButtonText}>Try again</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={C.surface} />

      <View style={[styles.header, SHADOW_SOFT, { paddingTop: insets.top + SPACE.md }]}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={goBack}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={C.primary} />
        </TouchableOpacity>

        <View style={styles.headerText}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            Updates
          </Text>
          <Text style={[styles.headerSub, unread > 0 && styles.headerSubUnread]}>
            {unread > 0 ? `${unread} new` : 'From agents you follow'}
          </Text>
        </View>

        {unread > 0 ? (
          <TouchableOpacity
            style={styles.markAll}
            onPress={markAllRead}
            accessibilityRole="button"
            accessibilityLabel="Mark all as read"
          >
            <Text style={styles.markAllText}>Mark all read</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <UpdateRow item={item} onPress={openUpdate} />}
          ListEmptyComponent={renderEmpty}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footer}>
                <ActivityIndicator size="small" color={C.primary} />
              </View>
            ) : null
          }
          contentContainerStyle={[
            items.length === 0 ? styles.emptyList : styles.list,
            { paddingBottom: insets.bottom + 28 },
          ]}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={() => load({ refresh: true })}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  header: {
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.md + 2,
    backgroundColor: C.surface,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 2,
  },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1, marginLeft: SPACE.md },
  headerTitle: { ...TYPE.h1, fontSize: 22, color: C.ink },
  headerSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
  headerSubUnread: { color: C.primary, fontWeight: '700' },
  markAll: {
    height: 34,
    paddingHorizontal: SPACE.md,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markAllText: { fontSize: 12.5, fontWeight: '700', color: C.primary },

  list: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.lg },
  emptyList: { flexGrow: 1, paddingHorizontal: SPACE.xxl },
  footer: { paddingVertical: SPACE.lg, alignItems: 'center' },

  card: {
    flexDirection: 'row',
    padding: SPACE.md,
    marginBottom: SPACE.sm + 2,
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
  },
  cardUnread: { borderColor: C.primarySoft, backgroundColor: '#FDFFFF' },
  thumb: { width: 64, height: 64, borderRadius: R.md, backgroundColor: '#DCE4E3' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1, marginLeft: SPACE.md },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  title: { flex: 1, ...TYPE.h3, fontSize: 14.5, color: C.ink },
  titleUnread: { fontWeight: '800' },
  dot: { width: 9, height: 9, borderRadius: 5, marginLeft: SPACE.sm, marginTop: 5, backgroundColor: C.primary },
  body: { marginTop: 2, fontSize: 13.5, lineHeight: 19, color: C.body },
  time: { marginTop: 4, fontSize: 12, color: C.muted },

  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.md },
  emptyIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink },
  emptyText: { marginTop: SPACE.sm, textAlign: 'center', ...TYPE.body, color: C.muted },
  emptyButton: {
    marginTop: SPACE.xl,
    paddingHorizontal: SPACE.xl + 2,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
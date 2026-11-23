import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  FlatList,
  Image,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import axios from 'axios';

import { useAuth } from '../contexts/AuthContext';
import { API_BASE_URL } from '../config/api';
import { connectSocket, registerUser } from '../services/socket';
import { registerForPushNotifications } from '../services/pushNotifications';

import { C, R, SHADOW_SOFT, SPACE, TYPE } from '../theme';
import useHideTabBar from '../hooks/useHideTabBar';
import useSocketStatus from '../hooks/useSocketStatus';
import { ConnectionBanner } from '../components/chat/ChatUI';
import { firstImage, formatTimestamp, safeText } from '../utils/chat';

/*
 * LIVE UPDATES: new messages normally arrive through the socket
 * ('chat_list_update'). Three safety nets keep the list fresh when the socket
 * is slow, asleep or reconnecting:
 *   1. the user is re-registered on every (re)connect, then the list reloads;
 *   2. the list reloads when the screen gains focus and when the app returns
 *      to the foreground;
 *   3. a light background refresh while the screen is open.
 */
const POLL_INTERVAL_MS = 15000; // checked every 15 s while the screen is focused
const ONLINE_REFRESH_EVERY = 3; // ...and reloaded every 3rd check while online (45 s)
const REFRESH_DEBOUNCE_MS = 500;

const AVATAR_SIZE = 54;

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
];

const lastActivity = (lastMessages, room) => {
  const t = lastMessages?.[room.id]?.timestamp || room.updatedAt || room.createdAt;
  const n = t ? new Date(t).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
};

/* Photo of the property a chat is about, when the room already carries one. */
const photoFromRoom = (room) => {
  if (!room?.property) return null;
  try {
    return firstImage(room.property) || null;
  } catch {
    return null;
  }
};

/*
 * Rooms whose summary has no photo get it from the property itself (once per
 * property, best effort). Rooms that already carry a photo cost no request.
 * Returns { [propertyId]: imageUrl }.
 */
function usePropertyPhotos(rooms) {
  const [fetched, setFetched] = useState({});
  const requestedRef = useRef(new Set());

  const missingKey = useMemo(() => {
    const ids = new Set();
    rooms.forEach((room) => {
      if (room?.propertyId && !photoFromRoom(room)) ids.add(String(room.propertyId));
    });
    return [...ids].join(',');
  }, [rooms]);

  useEffect(() => {
    if (!missingKey) return;

    missingKey.split(',').forEach(async (id) => {
      if (requestedRef.current.has(id)) return;
      requestedRef.current.add(id); // never asked twice, even if it fails

      try {
        const { data } = await axios.get(
          `${API_BASE_URL}/api/properties/${encodeURIComponent(id)}`,
          { timeout: 15000 }
        );
        const property = data?.property || data;
        const uri = property ? firstImage(property) : null;
        if (uri) setFetched((cur) => ({ ...cur, [id]: uri }));
      } catch (err) {
        console.warn('Property photo unavailable:', err?.response?.status || err?.message);
      }
    });
  }, [missingKey]);

  return fetched;
}

/* ---------- Small UI pieces ---------- */

/* The property photo is the conversation's picture; a letter / house icon is the fallback. */
const ChatAvatar = ({ uri, label, unread }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  return (
    <View style={[styles.avatar, unread && styles.avatarUnread]}>
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={styles.avatarImage}
          resizeMode="cover"
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : label ? (
        <Text style={styles.avatarText}>{label.charAt(0).toUpperCase()}</Text>
      ) : (
        <Ionicons name="home-outline" size={22} color={C.primary} />
      )}
    </View>
  );
};

const HeaderButton = ({ icon, label, onPress, disabled, busy }) => (
  <TouchableOpacity
    style={styles.headerIconButton}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.8}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled, busy: !!busy }}
  >
    {busy ? (
      <ActivityIndicator size="small" color={C.primary} />
    ) : (
      <Ionicons name={icon} size={20} color={C.primary} />
    )}
  </TouchableOpacity>
);

/* One conversation row. Memoised so a new message only re-renders its own row. */
const ChatRow = memo(function ChatRow({
  room,
  title,
  rawTitle,
  photo,
  sideLabel,
  unread,
  last,
  userId,
  onPress,
}) {
  const hasUnread = unread > 0;
  const sentByMe = !!last && String(last.senderId) === userId;
  const previewText = last
    ? `${sentByMe ? 'You: ' : ''}${safeText(last.content)}`
    : 'No messages yet';
  const time = last ? formatTimestamp(last.timestamp) : '';

  return (
    <TouchableOpacity
      style={[styles.card, SHADOW_SOFT, hasUnread && styles.cardUnread]}
      onPress={() => onPress(room)}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${sideLabel}. ${hasUnread ? `${unread} unread. ` : ''}${previewText}${
        time ? `. ${time}` : ''
      }`}
    >
      <ChatAvatar uri={photo} label={rawTitle} unread={hasUnread} />

      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <Text style={[styles.cardTitle, hasUnread && styles.cardTitleUnread]} numberOfLines={1}>
            {title}
          </Text>
          {time ? <Text style={[styles.time, hasUnread && styles.timeUnread]}>{time}</Text> : null}
        </View>

        <Text style={styles.sideTag} numberOfLines={1}>
          {sideLabel}
        </Text>

        <View style={styles.cardBottom}>
          <Text style={[styles.preview, hasUnread && styles.previewUnread]} numberOfLines={1}>
            {previewText}
          </Text>
          {hasUnread ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
});

/* Loading placeholder shaped like a conversation row. */
const SkeletonRow = () => {
  const pulse = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.85, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View style={[styles.card, SHADOW_SOFT, { opacity: pulse }]}>
      <View style={[styles.avatar, { backgroundColor: '#E1EBEC' }]} />
      <View style={styles.cardBody}>
        <View style={[styles.skeletonLine, { width: '55%', height: 14 }]} />
        <View style={[styles.skeletonLine, { width: '85%', height: 12, marginTop: 10 }]} />
      </View>
    </Animated.View>
  );
};

/* ---------- Main screen ---------- */

const ChatList = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  useHideTabBar(navigation);

  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState('all'); // all | unread
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [, setTick] = useState(0); // re-renders the list so "5m" / "Now" labels stay accurate

  const {
    user,
    chatRooms,
    properties,
    unreadCounts,
    lastMessages,
    isLoadingChatRooms,
    refreshChatRooms,
    handleChatListUpdate,
    addChatRoom,
    updateProperty,
    updateUnreadCount,
  } = useAuth();

  const userId = user?.id ? String(user.id) : null;

  /* ---------- Property titles ---------- */

  const fetchPropertyTitle = useCallback(
    async (propertyId) => {
      try {
        const { data } = await axios.post(`${API_BASE_URL}/api/properties/titles`, {
          propertyIds: [propertyId],
        });
        const titles = data?.titles;
        if (titles && titles.length > 0) updateProperty(propertyId, titles[0].title);
      } catch (err) {
        console.error('Error fetching property title:', err?.message || err);
      }
    },
    [updateProperty]
  );

  /*
   * Socket handlers and timers must always see the latest context values.
   * They read them through this ref instead of closing over stale copies.
   */
  const latest = useRef({});

  /* Reloads the list in the background (no spinner), batching rapid calls. */
  const refreshTimer = useRef(null);
  const quietRefresh = useCallback((delay = REFRESH_DEBOUNCE_MS) => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      Promise.resolve(latest.current.refreshChatRooms?.()).catch(() => {});
    }, delay);
  }, []);

  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  /* After a reconnect the server has forgotten this socket: register again,
     otherwise live updates silently stop until the next manual refresh. */
  const connection = useSocketStatus({
    enabled: !!userId,
    onConnect: () => {
      registerUser(userId);
      quietRefresh(0);
    },
  });

  latest.current = {
    handleChatListUpdate,
    addChatRoom,
    properties,
    fetchPropertyTitle,
    refreshChatRooms,
    connection,
  };

  /* ---------- Socket events ---------- */

  useEffect(() => {
    if (!userId) return undefined;

    registerForPushNotifications(userId);

    const socket = connectSocket();
    registerUser(userId);

    const onListUpdate = (data) => latest.current.handleChatListUpdate(data);
    const onNewRoom = async (room) => {
      const h = latest.current;
      h.addChatRoom(room);
      if (room?.propertyId && !h.properties?.[room.propertyId]) {
        await h.fetchPropertyTitle(room.propertyId);
      }
    };
    // Backup signal: a message arrived in a room this device is in.
    const onMessage = () => quietRefresh();
    const onError = (err) => console.warn('Socket error:', err?.message || err);

    socket.on('chat_list_update', onListUpdate);
    socket.on('new_chat_room', onNewRoom);
    socket.on('receive_message', onMessage);
    socket.on('error', onError);

    return () => {
      socket.off('chat_list_update', onListUpdate);
      socket.off('new_chat_room', onNewRoom);
      socket.off('receive_message', onMessage);
      socket.off('error', onError);
    };
  }, [userId, quietRefresh]);

  /* Catch up on anything missed while the app was in the background. */
  useEffect(() => {
    if (!userId) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') quietRefresh(0);
    });
    return () => sub.remove();
  }, [userId, quietRefresh]);

  /* Refresh on focus (e.g. coming back from a chat) and keep the list fresh while open. */
  useFocusEffect(
    useCallback(() => {
      if (!userId) return undefined;

      quietRefresh(0);

      let checks = 0;
      const id = setInterval(() => {
        setTick((n) => n + 1);
        checks += 1;
        const offline = latest.current.connection !== 'online';
        if (offline || checks % ONLINE_REFRESH_EVERY === 0) quietRefresh(0);
      }, POLL_INTERVAL_MS);

      return () => clearInterval(id);
    }, [userId, quietRefresh])
  );

  /* ---------- Derived data ---------- */

  const titleFor = useCallback(
    (room) => properties?.[room.propertyId] || 'Property enquiry',
    [properties]
  );

  /* Tells an agent who is also a client which seat they hold in each chat. */
  const sideLabelFor = useCallback(
    (room) =>
      userId && String(room.agentLandlordId) === userId
        ? 'Enquiry from a client'
        : 'Your enquiry',
    [userId]
  );

  const rooms = useMemo(() => (Array.isArray(chatRooms) ? chatRooms : []), [chatRooms]);

  /* Property photos for the list pictures. */
  const fetchedPhotos = usePropertyPhotos(rooms);
  const photoFor = useCallback(
    (room) =>
      photoFromRoom(room) ||
      (room?.propertyId ? fetchedPhotos[String(room.propertyId)] : null) ||
      null,
    [fetchedPhotos]
  );

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

  const unreadRooms = useMemo(
    () => rooms.filter((room) => (unreadCounts?.[room.id] || 0) > 0).length,
    [rooms, unreadCounts]
  );

  const visibleRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = rooms.filter((room) => {
      if (filter === 'unread' && !(unreadCounts?.[room.id] > 0)) return false;
      if (!q) return true;
      return (
        safeText(properties?.[room.propertyId]).toLowerCase().includes(q) ||
        safeText(lastMessages?.[room.id]?.content).toLowerCase().includes(q)
      );
    });

    // Most recent conversation first.
    return [...filtered].sort(
      (a, b) => lastActivity(lastMessages, b) - lastActivity(lastMessages, a)
    );
  }, [rooms, properties, lastMessages, unreadCounts, searchQuery, filter]);

  const isBusy = isLoadingChatRooms || isRefreshing;
  const canGoBack = navigation.canGoBack();

  /* ---------- Actions ---------- */

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('PropertiesList');
  }, [navigation]);

  const handleRefresh = useCallback(async () => {
    try {
      setIsRefreshing(true);
      await refreshChatRooms();
    } catch (err) {
      console.error('Error refreshing chat rooms:', err?.message || err);
      Alert.alert('Could not refresh', 'Check your connection and try again.');
    } finally {
      setIsRefreshing(false);
    }
  }, [refreshChatRooms]);

  const openChat = useCallback(
    (room) => {
      updateUnreadCount(room.id, 0);

      // ChatRoom works out the side (client or owner) from the room itself;
      // the ids are passed along so it can render without another request.
      navigation.navigate('ChatRooms', {
        chatRoomId: room.id,
        clientId: room.clientId,
        agentLandlordId: room.agentLandlordId,
        propertyId: room.propertyId,
      });
    },
    [navigation, updateUnreadCount]
  );

  /* ---------- Rendering ---------- */

  const renderChatRoom = useCallback(
    ({ item }) => (
      <ChatRow
        room={item}
        title={titleFor(item)}
        rawTitle={properties?.[item.propertyId]}
        photo={photoFor(item)}
        sideLabel={sideLabelFor(item)}
        unread={unreadCounts?.[item.id] || 0}
        last={lastMessages?.[item.id]}
        userId={userId}
        onPress={openChat}
      />
    ),
    [titleFor, photoFor, sideLabelFor, properties, unreadCounts, lastMessages, userId, openChat]
  );

  const renderEmpty = () => {
    if (isLoadingChatRooms) return null;
    const searching = searchQuery.trim().length > 0;
    const unreadOnly = filter === 'unread' && !searching;

    let icon = 'chatbubbles-outline';
    let title = 'No conversations yet';
    let text = 'Open a property and tap Chat to message the agent. Replies will show up here.';
    let action = { label: 'Browse properties', onPress: () => navigation.navigate('PropertiesList') };

    if (searching) {
      icon = 'search-outline';
      title = 'No matching chats';
      text = 'Try a different property name or message.';
      action = { label: 'Clear search', onPress: () => setSearchQuery('') };
    } else if (unreadOnly) {
      icon = 'checkmark-done-outline';
      title = "You're all caught up";
      text = 'There are no unread messages right now.';
      action = { label: 'Show all conversations', onPress: () => setFilter('all') };
    }

    return (
      <View style={styles.emptyWrap}>
        <View style={styles.emptyIcon}>
          <Ionicons name={icon} size={34} color={C.primary} />
        </View>
        <Text style={styles.emptyTitle}>{title}</Text>
        <Text style={styles.emptyText}>{text}</Text>
        <TouchableOpacity
          style={styles.emptyButton}
          onPress={action.onPress}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={action.label}
        >
          <Text style={styles.emptyButtonText}>{action.label}</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const subtitle =
    totalUnread > 0
      ? `${totalUnread} unread ${totalUnread === 1 ? 'message' : 'messages'}`
      : rooms.length > 0
        ? `${rooms.length} ${rooms.length === 1 ? 'conversation' : 'conversations'}`
        : 'Your conversations';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={C.surface} />

      {/* White header. paddingTop adds the status-bar height so nothing sits
          under the clock / notification icons. */}
      <View style={[styles.header, SHADOW_SOFT, { paddingTop: insets.top + SPACE.md }]}>
        <View style={styles.headerLeft}>
          {canGoBack ? <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} /> : null}
          <View style={canGoBack ? styles.headerTextWithBack : undefined}>
            <Text style={styles.headerTitle} accessibilityRole="header">
              Messages
            </Text>
            <Text style={[styles.headerSub, totalUnread > 0 && styles.headerSubUnread]}>
              {subtitle}
            </Text>
          </View>
        </View>

        <HeaderButton
          icon="refresh"
          label="Refresh conversations"
          onPress={handleRefresh}
          disabled={isBusy}
          busy={isBusy}
        />
      </View>

      <View style={styles.content}>
        <ConnectionBanner
          status={connection}
          offlineText="You are offline. New messages may be delayed."
        />

        {/* Search */}
        <View style={[styles.searchBox, SHADOW_SOFT]}>
          <Ionicons name="search" size={19} color={C.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by property or message"
            placeholderTextColor={C.muted}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search conversations"
          />
          {searchQuery.length > 0 ? (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={19} color={C.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Filter chips */}
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const count = f.key === 'unread' ? unreadRooms : 0;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f.key)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={count > 0 ? `${f.label}, ${count}` : f.label}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{f.label}</Text>
                {count > 0 ? (
                  <View style={[styles.filterCount, active && styles.filterCountActive]}>
                    <Text style={[styles.filterCountText, active && { color: C.primary }]}>
                      {count > 99 ? '99+' : count}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        {isLoadingChatRooms && rooms.length === 0 ? (
          <View style={styles.list}>
            {[0, 1, 2, 3, 4].map((i) => (
              <SkeletonRow key={i} />
            ))}
          </View>
        ) : (
          <FlatList
            data={visibleRooms}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderChatRoom}
            ListEmptyComponent={renderEmpty}
            extraData={[unreadCounts, lastMessages, properties, fetchedPhotos]}
            contentContainerStyle={[
              visibleRooms.length === 0 ? styles.emptyList : styles.list,
              { paddingBottom: insets.bottom + 28 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            initialNumToRender={10}
            windowSize={9}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { flex: 1, backgroundColor: C.bg },

  /* Header (paddingTop is set at render time from the safe-area inset) */
  header: {
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.md + 2,
    backgroundColor: C.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  headerTextWithBack: { marginLeft: SPACE.md },
  headerTitle: { ...TYPE.h1, fontSize: 24, color: C.ink },
  headerSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
  headerSubUnread: { color: C.primary, fontWeight: '700' },
  headerIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Search */
  searchBox: {
    height: 50,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    backgroundColor: C.surface,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
  },
  searchInput: { flex: 1, marginLeft: 9, fontSize: 15, color: C.ink, paddingVertical: 0 },

  /* Filter chips */
  filterRow: {
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.xs,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.lg - 2,
    paddingVertical: SPACE.sm,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  filterChipActive: { backgroundColor: C.primary },
  filterText: { fontSize: 13.5, fontWeight: '700', color: C.primary },
  filterTextActive: { color: '#fff' },
  filterCount: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterCountActive: { backgroundColor: '#fff' },
  filterCountText: { color: '#fff', fontSize: 11, fontWeight: '800' },

  list: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm },
  emptyList: { flexGrow: 1, paddingHorizontal: SPACE.xxl },

  /* Conversation card */
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: SPACE.sm + 2,
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
  },
  cardUnread: { borderColor: C.primarySoft, backgroundColor: '#FDFFFF' },

  /* Property photo avatar (overflow hidden keeps the photo inside the circle / border) */
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: '100%', height: '100%' },
  avatarUnread: { borderWidth: 2, borderColor: C.accent },
  avatarText: { fontSize: 20, fontWeight: '800', color: C.primary },

  cardBody: { flex: 1, marginLeft: SPACE.md },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { flex: 1, marginRight: SPACE.sm, ...TYPE.h3, color: C.ink },
  cardTitleUnread: { fontWeight: '800' },
  time: { fontSize: 12, color: C.muted },
  timeUnread: { color: C.primary, fontWeight: '700' },
  sideTag: { marginTop: 1, fontSize: 11.5, fontWeight: '700', color: C.primary },

  cardBottom: {
    marginTop: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  preview: { flex: 1, marginRight: SPACE.sm, fontSize: 13.5, color: C.muted },
  previewUnread: { color: C.body, fontWeight: '600' },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },

  /* Skeleton */
  skeletonLine: { borderRadius: R.sm, backgroundColor: '#E1EBEC' },

  /* Empty state */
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

export default ChatList;
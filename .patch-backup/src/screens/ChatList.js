import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import axios from 'axios';
import io from 'socket.io-client';
import * as Notifications from 'expo-notifications';
import { useAuth } from '../contexts/AuthContext';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS  (identical to GuestMode / PropertiesList / ChatRoom)
|--------------------------------------------------------------------------
|
| NOTE: move these into a single `src/theme.js` shared by every screen.
|
*/

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  accentSoft: '#E3FBFD',
  gold: '#C8972E',
  goldSoft: '#FBF3DF',
  bg: '#FBFEFE',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#8AA3AB',
  line: '#EAF2F3',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  overlay: 'rgba(10,45,54,0.55)',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
  h1: { fontSize: 22, fontWeight: '800', lineHeight: 28, letterSpacing: 0.1 },
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  label: { fontSize: 11.5, fontWeight: '700', lineHeight: 15, letterSpacing: 0.3 },
};

/* Secondary elevation: header, search box, conversation cards. */
const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#04121D',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
  android: { elevation: 1.5 },
});

/*
|--------------------------------------------------------------------------
| CONFIG
|--------------------------------------------------------------------------
*/

const API_BASE_URL = 'http://10.0.2.2:8000';

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const safeText = (v) => (v === null || v === undefined ? '' : String(v));

const formatTimestamp = (timestamp) => {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const minutes = Math.floor((now - date) / 60000);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m`;

  const isToday = now.toDateString() === date.toDateString();
  if (isToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (yesterday.toDateString() === date.toDateString()) return 'Yesterday';

  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
};

const lastActivity = (lastMessages, roomId) => {
  const t = lastMessages?.[roomId]?.timestamp;
  const n = t ? new Date(t).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
};

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

const ChatAvatar = ({ label, unread }) => (
  <View style={[styles.avatar, unread && styles.avatarUnread]}>
    {label ? (
      <Text style={styles.avatarText}>{label.charAt(0).toUpperCase()}</Text>
    ) : (
      <Ionicons name="home-outline" size={22} color={C.primary} />
    )}
  </View>
);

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

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

const ChatList = () => {
  const navigation = useNavigation();

  /*
   * Remove the navigator's bottom tab bar while this screen is focused.
   * Hides it on this screen's own navigator and every parent navigator,
   * and restores it on blur / unmount so other screens are unaffected.
   */
  useLayoutEffect(() => {
    const targets = [navigation];
    let current = navigation.getParent();
    while (current) {
      targets.push(current);
      current = current.getParent();
    }

    const hideBars = () =>
      targets.forEach((nav) =>
        nav.setOptions({ tabBarStyle: { display: 'none' }, tabBarVisible: false })
      );
    const showBars = () =>
      targets.forEach((nav) =>
        nav.setOptions({ tabBarStyle: undefined, tabBarVisible: undefined })
      );

    hideBars();
    const unsubFocus = navigation.addListener('focus', hideBars);
    const unsubBlur = navigation.addListener('blur', showBars);

    return () => {
      unsubFocus();
      unsubBlur();
      showBars();
    };
  }, [navigation]);

  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const socketRef = useRef(null);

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

  /* ---------- Push token ---------- */

  const registerForPushNotifications = useCallback(async (id) => {
    try {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') return;
      const token = (await Notifications.getExpoPushTokenAsync()).data;
      await axios.post(`${API_BASE_URL}/api/notifications/register`, { userId: id, token });
    } catch (err) {
      console.error('Error registering push token:', err?.message || err);
    }
  }, []);

  const ensurePushTokenRegistered = useCallback(
    async (id) => {
      try {
        const { data } = await axios.get(`${API_BASE_URL}/api/notifications/token/${id}`);
        if (!data?.hasPushToken) await registerForPushNotifications(id);
      } catch {
        await registerForPushNotifications(id);
      }
    },
    [registerForPushNotifications]
  );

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

  /* ---------- Socket ---------- */

  useEffect(() => {
    if (!userId) return undefined;

    ensurePushTokenRegistered(userId);

    const socket = io(API_BASE_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => socket.emit('register_user', userId));
    socket.on('chat_list_update', (data) => handleChatListUpdate(data));
    socket.on('new_chat_room', async (room) => {
      addChatRoom(room);
      if (room?.propertyId && !properties?.[room.propertyId]) {
        await fetchPropertyTitle(room.propertyId);
      }
    });
    socket.on('error', (err) => console.error('Socket error:', err));

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  /* ---------- Derived data ---------- */

  const visibleRooms = useMemo(() => {
    const rooms = Array.isArray(chatRooms) ? chatRooms : [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = q
      ? rooms.filter((room) =>
        safeText(properties?.[room.propertyId]).toLowerCase().includes(q)
      )
      : rooms;

    // Most recent conversation first.
    return [...filtered].sort(
      (a, b) => lastActivity(lastMessages, b.id) - lastActivity(lastMessages, a.id)
    );
  }, [chatRooms, properties, lastMessages, searchQuery]);

  const totalUnread = useMemo(
    () => Object.values(unreadCounts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0),
    [unreadCounts]
  );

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

      if (socketRef.current && userId) {
        socketRef.current.emit('join_room', { chatRoomId: room.id, userId });
      }

      // No userType needed: ChatRoom works out the role from the logged-in user.
      navigation.navigate('ChatRooms', {
        chatRoomId: room.id,
        clientId: room.clientId,
        agentLandlordId: room.agentLandlordId,
        propertyId: room.propertyId,
      });
    },
    [navigation, updateUnreadCount, userId]
  );

  /* ---------- Rendering ---------- */

  const renderChatRoom = ({ item }) => {
    const title = properties?.[item.propertyId] || 'Property enquiry';
    const unread = unreadCounts?.[item.id] || 0;
    const last = lastMessages?.[item.id];
    const hasUnread = unread > 0;
    const sentByMe = last && String(last.senderId) === userId;
    const previewText = last
      ? `${sentByMe ? 'You: ' : ''}${safeText(last.content)}`
      : 'No messages yet';

    return (
      <TouchableOpacity
        style={[styles.card, SHADOW_SOFT]}
        onPress={() => openChat(item)}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${
          hasUnread ? `${unread} unread. ` : ''
        }${previewText}${last ? `. ${formatTimestamp(last.timestamp)}` : ''}`}
      >
        <ChatAvatar label={properties?.[item.propertyId]} unread={hasUnread} />

        <View style={styles.cardBody}>
          <View style={styles.cardTop}>
            <Text
              style={[styles.cardTitle, hasUnread && styles.cardTitleUnread]}
              numberOfLines={1}
            >
              {title}
            </Text>
            {last ? (
              <Text style={[styles.time, hasUnread && styles.timeUnread]}>
                {formatTimestamp(last.timestamp)}
              </Text>
            ) : null}
          </View>

          <View style={styles.cardBottom}>
            <Text
              style={[styles.preview, hasUnread && styles.previewUnread]}
              numberOfLines={1}
            >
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
  };

  const renderEmpty = () => {
    if (isLoadingChatRooms) return null;
    const searching = searchQuery.trim().length > 0;
    return (
      <View style={styles.emptyWrap}>
        <View style={styles.emptyIcon}>
          <Ionicons
            name={searching ? 'search-outline' : 'chatbubbles-outline'}
            size={34}
            color={C.primary}
          />
        </View>
        <Text style={styles.emptyTitle}>
          {searching ? 'No matching chats' : 'No conversations yet'}
        </Text>
        <Text style={styles.emptyText}>
          {searching
            ? 'Try a different property name.'
            : 'Open a property and tap the chat icon to message the agent. Replies will show up here.'}
        </Text>
        {searching ? (
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => setSearchQuery('')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Text style={styles.emptyButtonText}>Clear search</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => navigation.navigate('PropertiesList')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Browse properties"
          >
            <Text style={styles.emptyButtonText}>Browse properties</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={C.surface} />

      {/* Header: white, like the rest of the app */}
      <View style={[styles.header, SHADOW_SOFT]}>
        <View style={styles.headerLeft}>
          {canGoBack ? (
            <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} />
          ) : null}
          <View style={canGoBack ? styles.headerTextWithBack : undefined}>
            <Text style={styles.headerTitle} accessibilityRole="header">
              Messages
            </Text>
            <Text style={[styles.headerSub, totalUnread > 0 && styles.headerSubUnread]}>
              {totalUnread > 0
                ? `${totalUnread} unread ${totalUnread === 1 ? 'message' : 'messages'}`
                : 'Your conversations'}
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
        <View style={[styles.searchBox, SHADOW_SOFT]}>
          <Ionicons name="search" size={19} color={C.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by property title"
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

        {isLoadingChatRooms && visibleRooms.length === 0 ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={styles.loadingText}>Loading conversations…</Text>
          </View>
        ) : (
          <FlatList
            data={visibleRooms}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderChatRoom}
            ListEmptyComponent={renderEmpty}
            extraData={[unreadCounts, lastMessages, properties]}
            contentContainerStyle={visibleRooms.length === 0 ? styles.emptyList : styles.list}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
          />
        )}
      </View>
    </SafeAreaView>
  );
};

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.surface },
  content: { flex: 1, backgroundColor: C.bg },

  /* Header (white, to match the logo) */
  header: {
    paddingHorizontal: SPACE.xl,
    paddingTop: Platform.OS === 'android' ? SPACE.lg : SPACE.sm,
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
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Search */
  searchBox: {
    height: 50,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.lg,
    marginBottom: SPACE.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    backgroundColor: C.surface,
    borderRadius: R.md,
  },
  searchInput: { flex: 1, marginLeft: 9, fontSize: 15, color: C.ink, paddingVertical: 0 },

  list: { paddingHorizontal: SPACE.lg, paddingTop: 6, paddingBottom: 28 },
  emptyList: { flexGrow: 1, paddingHorizontal: SPACE.xxl, paddingBottom: 40 },

  /* Conversation card */
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: SPACE.sm + 2,
    backgroundColor: C.surface,
    borderRadius: R.lg,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarUnread: { borderWidth: 2, borderColor: C.accent },
  avatarText: { fontSize: 19, fontWeight: '800', color: C.primary },

  cardBody: { flex: 1, marginLeft: SPACE.md },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { flex: 1, marginRight: SPACE.sm, ...TYPE.h3, color: C.ink },
  cardTitleUnread: { fontWeight: '800' },
  time: { fontSize: 12, color: C.muted },
  timeUnread: { color: C.primary, fontWeight: '700' },

  cardBottom: { marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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

  /* States */
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 90 },
  loadingText: { marginTop: SPACE.md, ...TYPE.body, color: C.muted },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.md },
  emptyIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink },
  emptyText: { marginTop: SPACE.sm, textAlign: 'center', ...TYPE.body, color: C.muted },
  emptyButton: { marginTop: SPACE.xl, paddingHorizontal: SPACE.xl + 2, height: 46, borderRadius: R.md, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
});

export default ChatList;
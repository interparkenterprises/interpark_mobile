import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Image,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { GiftedChat, Bubble, Composer, InputToolbar, Send } from 'react-native-gifted-chat';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';

import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import { API_BASE_URL } from '../config/api';
import { connectSocket, getSocket, joinRoom, leaveRoom, registerUser } from '../services/socket';
import { registerForPushNotifications } from '../services/pushNotifications';

import { C, R, SHADOW_SOFT, SPACE, TYPE } from '../theme';
import useHideTabBar from '../hooks/useHideTabBar';
import useSocketStatus from '../hooks/useSocketStatus';
import { Avatar, ConnectionBanner, TypingDots } from '../components/chat/ChatUI';
import { ProfileSheet } from '../components/chat/ContactPanels';
import {
  CHAT,
  QUICK_REPLIES,
  TEXT,
  dayKey,
  dayLabel,
  firstImage,
  formatMoney,
  mergeMessages,
  normalizeProfile,
  otherReadAtMs,
  resolveSide,
  roleLabelFor,
  safeText,
  toGifted,
} from '../utils/chat';

/*
 * The composer adds the bottom safe-area inset itself while the keyboard is
 * closed. If your version of react-native-gifted-chat already pads the
 * toolbar and you see a double gap under the input, set this to false.
 */
const HANDLE_BOTTOM_INSET = true;

/*
 * Agents and landlords can message each other. Set this to true if two
 * agent/landlord accounts should chat without a subscription. The server's
 * subscription gate (POST /api/chat/send) must use the same rule, otherwise
 * it will still answer 402.
 */
const SKIP_PAYWALL_FOR_AGENTS = false;
const AGENT_ROLES = ['agent', 'landlord', 'agent_landlord', 'agent-landlord', 'agentlandlord'];

// Same picture size as the conversation rows in ChatList.
const PHOTO_SIZE = 54;

// Room ids the server answered 404 for. Shared by every ChatRoom screen so a
// missing route is reported once instead of on every screen open.
const MISSING_ROOM_IDS = new Set();

/* ---------- Small UI pieces ---------- */

const HeaderButton = ({ icon, label, onPress, disabled }) => (
  <TouchableOpacity
    style={styles.headerIconButton}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.8}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled }}
  >
    <Ionicons name={icon} size={20} color={C.primary} />
  </TouchableOpacity>
);

const ContactAction = memo(function ContactAction({ icon, label, onPress, dim }) {
  return (
    <TouchableOpacity
      style={styles.actionBtn}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={[styles.actionIcon, dim && styles.actionIconDim]}>
        <Ionicons name={icon} size={19} color={dim ? C.muted : C.primary} />
      </View>
      <Text style={[styles.actionLabel, dim && styles.actionLabelDim]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
});

/*
 * Collapsible contact card for the owner side. It works for any kind of
 * counterpart (client, agent or landlord), so it never says "Client" unless
 * the person really is one.
 */
const ContactCard = memo(function ContactCard({
  name,
  roleText,
  avatar,
  phone,
  email,
  loading,
  error,
  onRetry,
  expanded,
  onToggle,
  onCall,
  onWhatsApp,
  onEmail,
}) {
  const sub = loading ? 'Loading details…' : error ? 'Details unavailable' : roleText;

  return (
    <View style={[styles.contactCard, SHADOW_SOFT]}>
      <TouchableOpacity
        style={styles.contactRow}
        onPress={onToggle}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`${name}. ${sub}. ${expanded ? 'Hide' : 'Show'} contact options`}
        accessibilityState={{ expanded }}
      >
        <Avatar name={name} uri={avatar} size={38} />
        <View style={styles.contactText}>
          <Text style={styles.contactName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.contactSub, !!error && styles.contactSubError]} numberOfLines={1}>
            {sub}
          </Text>
        </View>
        {loading ? (
          <ActivityIndicator size="small" color={C.primary} />
        ) : (
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} />
        )}
      </TouchableOpacity>

      {expanded ? (
        <View style={styles.contactBody}>
          {error ? (
            <View style={styles.errorRow}>
              <Ionicons name="information-circle-outline" size={18} color={C.danger} />
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity
                onPress={onRetry}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Retry loading contact details"
              >
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {phone ? (
            <View style={styles.infoRow}>
              <Ionicons name="call-outline" size={16} color={C.muted} />
              <Text style={styles.infoText} numberOfLines={1}>
                {phone}
              </Text>
            </View>
          ) : null}
          {email ? (
            <View style={styles.infoRow}>
              <Ionicons name="mail-outline" size={16} color={C.muted} />
              <Text style={styles.infoText} numberOfLines={1}>
                {email}
              </Text>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <ContactAction icon="call-outline" label="Call" onPress={onCall} dim={!phone} />
            <ContactAction icon="logo-whatsapp" label="WhatsApp" onPress={onWhatsApp} dim={!phone} />
            <ContactAction icon="mail-outline" label="Email" onPress={onEmail} dim={!email} />
          </View>
        </View>
      ) : null}
    </View>
  );
});

/* ---------- Screen ---------- */

const ChatRoom = ({ route }) => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const params = route.params || {};
  const {
    chatRoomId,
    property: routeProperty,
    propertyId: routePropertyId,
    clientName,
    clientPhone,
    clientEmail,
  } = params;

  const { user, isBackendReady, syncError, chatRooms, properties, updateUnreadCount } = useAuth();
  const { ensureAccess, access } = useSubscription();

  useHideTabBar(navigation);

  /* ---------- Room, sides and property ---------- */

  const roomFromList = useMemo(
    () => (chatRooms || []).find((r) => r.id === chatRoomId) || null,
    [chatRooms, chatRoomId]
  );
  const [fetchedRoom, setFetchedRoom] = useState(null);
  const [roomLookupFailed, setRoomLookupFailed] = useState(false);
  const [otherReadAt, setOtherReadAt] = useState(0); // ms; 0 = unknown

  const missingIds =
    !!chatRoomId &&
    !(params.clientId && params.agentLandlordId) &&
    !(roomFromList?.clientId && roomFromList?.agentLandlordId);
  const lookingUpRoom = missingIds && !roomLookupFailed;

  // A 404 will not fix itself on retry, so stop asking after the first one
  // (remembered across screens until the app restarts). Chatting keeps
  // working: only the "seen" ticks need this request.
  const loadRoom = useCallback(async () => {
    if (!chatRoomId || MISSING_ROOM_IDS.has(chatRoomId)) return;
    try {
      const { data } = await axios.get(`${API_BASE_URL}/api/chat/${encodeURIComponent(chatRoomId)}`, {
        timeout: 15000,
      });
      setFetchedRoom(data);
      setRoomLookupFailed(false);
    } catch (err) {
      const status = err?.response?.status;
      if (status === 404) {
        const firstTime = MISSING_ROOM_IDS.size === 0;
        MISSING_ROOM_IDS.add(chatRoomId);
        if (firstTime) {
          console.warn(
            'Chat room details unavailable (404). The server is probably missing GET /api/chat/:chatRoomId; deploy the updated chat routes and restart it.'
          );
        }
      } else {
        console.warn('Error fetching chat room:', err?.message || err);
      }
      setRoomLookupFailed(true);
    }
  }, [chatRoomId]);

  useEffect(() => {
    loadRoom();
  }, [loadRoom]);

  const room = roomFromList || fetchedRoom || {};
  const clientId = safeText(params.clientId || room.clientId);
  const ownerId = safeText(params.agentLandlordId || room.agentLandlordId);

  const property = useMemo(() => {
    // Richest data wins: the full listing passed from PropertyDetails, then the
    // room fetched from the server, then the copy from the chat list.
    const merged = {
      ...(roomFromList?.property || {}),
      ...(fetchedRoom?.property || {}),
      ...(routeProperty || {}),
    };
    const pid =
      merged.id ??
      routePropertyId ??
      roomFromList?.propertyId ??
      fetchedRoom?.propertyId ??
      null;
    if (!pid && Object.keys(merged).length === 0) return null;
    const mappedTitle = pid ? safeText(properties?.[pid]) : '';
    return { ...merged, id: merged.id ?? pid, title: merged.title || mappedTitle };
  }, [routeProperty, routePropertyId, roomFromList, fetchedRoom, properties]);
  const propertyTitle = safeText(property?.title).trim();
  const propertyImage = useMemo(() => firstImage(property), [property]);

  const myId = user?.id ? String(user.id) : null;
  // The server works out the seat from the room itself, so it wins once the
  // room has loaded. Until then the ids (and finally the account role) decide.
  const serverSide = fetchedRoom?.side;
  const side =
    serverSide === 'owner' || serverSide === 'client'
      ? serverSide
      : resolveSide({ myId, clientId, ownerId, role: user?.role });
  const isOwner = side === 'owner';
  const currentUserId = myId || (isOwner ? ownerId : clientId);
  const otherUserId = isOwner ? clientId : ownerId;

  // Seed the "seen" time from the server copy of the room (never move it backwards).
  useEffect(() => {
    const t = otherReadAtMs(fetchedRoom, isOwner ? 'owner' : 'client');
    if (t) setOtherReadAt((prev) => Math.max(prev, t));
  }, [fetchedRoom, isOwner]);

  /*
   * Who has to pay. The person on the client side of a chat needs an active
   * subscription, unless agent-to-agent chats are set to be free.
   */
  const isAgentAccount = AGENT_ROLES.includes(String(user?.role || '').toLowerCase());
  const mustPay = !isOwner && !(SKIP_PAYWALL_FOR_AGENTS && isAgentAccount);
  const requireAccess = useCallback(
    async () => (mustPay ? !!(await ensureAccess()) : true),
    [mustPay, ensureAccess]
  );

  // Payers only see the other person's number once their subscription is active.
  const phoneLocked = mustPay && access?.allowed !== true;

  /* ---------- State ---------- */

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [profileInfo, setProfileInfo] = useState(null);
  const [profileError, setProfileError] = useState('');
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileVisible, setProfileVisible] = useState(false);
  const [contactCardOpen, setContactCardOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [inputText, setInputText] = useState('');
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [headerPhotoFailed, setHeaderPhotoFailed] = useState(false);

  const messageIdsRef = useRef(new Set());
  const typingIdleRef = useRef(null);
  const typingHideRef = useRef(null);
  const typingSentRef = useRef(false);
  const needsCatchUpRef = useRef(false);
  const markReadTimerRef = useRef(null);

  // Latest values for long-lived callbacks (socket handlers, timers).
  const latest = useRef({});
  latest.current = { currentUserId, updateUnreadCount, ensureAccess };

  useEffect(() => {
    setHeaderPhotoFailed(false);
  }, [propertyImage]);

  /* Counterpart display data. The profile decides the role, not the seat. */
  const otherName =
    safeText(profileInfo?.name).trim() ||
    (isOwner ? safeText(clientName).trim() : '') ||
    (isOwner ? 'Client' : 'Agent / Landlord');
  const otherAvatar = profileInfo?.avatar;
  const otherPhone = safeText(profileInfo?.phone || (isOwner ? clientPhone : '')).trim();
  const otherEmail = safeText(profileInfo?.email || (isOwner ? clientEmail : '')).trim();
  const roleText = profileInfo
    ? roleLabelFor(profileInfo.role, isOwner ? 'Client' : 'Agent / Landlord')
    : isOwner
      ? 'Client'
      : 'Agent / Landlord';
  const otherIsAgent = !!profileInfo?.agentNumber;

  /* ---------- Keyboard ---------- */

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  /* ---------- Read receipts (server-side, so unread counts survive restarts) ---------- */

  const markRead = useCallback(
    (delay = 300) => {
      if (!chatRoomId) return;
      clearTimeout(markReadTimerRef.current);
      markReadTimerRef.current = setTimeout(async () => {
        try {
          await axios.post(`${API_BASE_URL}/api/chat/${chatRoomId}/read`);
          latest.current.updateUnreadCount?.(chatRoomId, 0);
        } catch (err) {
          console.warn('Could not mark chat as read:', err?.message || err);
        }
      }, delay);
    },
    [chatRoomId]
  );

  useEffect(() => () => clearTimeout(markReadTimerRef.current), []);

  /* ---------- Messages ---------- */

  const rememberIds = (list) => list.forEach((m) => messageIdsRef.current.add(m._id));

  const fetchMessages = useCallback(
    async ({ silent = false } = {}) => {
      if (!chatRoomId) return;
      try {
        const { data } = await axios.get(`${API_BASE_URL}/api/chat/${chatRoomId}/messages`, {
          params: { limit: CHAT.PAGE_SIZE },
          timeout: 15000,
        });
        const list = (Array.isArray(data) ? data : []).map(toGifted);
        rememberIds(list);
        if (!silent) setHasEarlier(list.length >= CHAT.PAGE_SIZE);
        setMessages((prev) => mergeMessages(prev, list, latest.current.currentUserId));
        markRead();
      } catch (err) {
        console.error('Error fetching messages:', err?.message || err);
        if (!silent) Alert.alert('Could not load messages', TEXT.loadFailed);
      } finally {
        setLoading(false);
      }
    },
    [chatRoomId, markRead]
  );

  const loadEarlier = useCallback(async () => {
    if (loadingEarlier || !hasEarlier) return;
    // The list is newest-first, so the oldest saved message is the last one.
    const oldest = [...messages].reverse().find((m) => !m.pending && !m.failed);
    if (!oldest) {
      setHasEarlier(false);
      return;
    }
    setLoadingEarlier(true);
    try {
      const { data } = await axios.get(`${API_BASE_URL}/api/chat/${chatRoomId}/messages`, {
        params: { limit: CHAT.PAGE_SIZE, before: oldest.createdAt.toISOString() },
        timeout: 15000,
      });
      const list = (Array.isArray(data) ? data : []).map(toGifted);
      rememberIds(list);
      setHasEarlier(list.length >= CHAT.PAGE_SIZE);
      setMessages((prev) => mergeMessages(prev, list, latest.current.currentUserId));
    } catch (err) {
      console.error('Error loading earlier messages:', err?.message || err);
      Alert.alert('Could not load messages', TEXT.loadEarlierFailed);
    } finally {
      setLoadingEarlier(false);
    }
  }, [chatRoomId, messages, hasEarlier, loadingEarlier]);

  useEffect(() => {
    if (!chatRoomId) {
      setLoading(false);
      return;
    }
    fetchMessages();
  }, [chatRoomId, fetchMessages]);

  // Catch up when the app returns to the foreground (messages and "seen" state).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        fetchMessages({ silent: true });
        loadRoom();
      }
    });
    return () => sub.remove();
  }, [fetchMessages, loadRoom]);

  /* ---------- Counterpart profile ---------- */

  /*
   * The other person can be a client, an agent or a landlord (agents can chat
   * with each other). Ask for the profile type that matches the seat first,
   * then try the other type if the server says it does not exist.
   */
  const fetchProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError('');

    if (!otherUserId) {
      if (lookingUpRoom) return;
      setProfileError('No contact ID was provided for this chat.');
      setProfileLoading(false);
      return;
    }

    if (!isBackendReady) {
      if (syncError) {
        setProfileError(
          syncError === 'email_not_verified'
            ? 'Verify your email address to load contact details.'
            : 'Contact details are not available right now.'
        );
        setProfileLoading(false);
      }
      return; // else still connecting; this re-runs when ready
    }

    const primary = isOwner ? 'client-profile' : 'agent-profile';
    const secondary = isOwner ? 'agent-profile' : 'client-profile';
    const load = (path) =>
      axios.get(`${API_BASE_URL}/api/auth/${path}/${encodeURIComponent(otherUserId)}`, {
        timeout: 15000,
      });

    try {
      let res;
      try {
        res = await load(primary);
      } catch (err) {
        if (err?.response?.status !== 404) throw err;
        res = await load(secondary);
      }
      setProfileInfo(normalizeProfile(res.data));
    } catch (err) {
      const status = err?.response?.status;
      console.warn('Error fetching profile:', status, otherUserId, err?.message);
      setProfileError(
        status === 404
          ? 'No profile was found for this contact. You can still chat.'
          : 'Contact details could not be loaded.'
      );
    } finally {
      setProfileLoading(false);
    }
  }, [isOwner, otherUserId, lookingUpRoom, isBackendReady, syncError]);

  useEffect(() => {
    if (!chatRoomId) {
      setProfileLoading(false);
      return;
    }
    fetchProfile();
  }, [chatRoomId, fetchProfile]);

  /* ---------- Sending ---------- */

  const markFailed = useCallback((tempId) => {
    setMessages((prev) =>
      prev.map((m) => (m._id === tempId && m.pending ? { ...m, pending: false, failed: true } : m))
    );
  }, []);

  /*
   * Every message is sent over REST. The server validates it, applies the
   * subscription gate, saves it, and delivers it live to the other person
   * (receive_message + chat_list_update). The response is the saved message,
   * so the temporary bubble is replaced by the real one right here, and a
   * failure is reported immediately. The socket is only used for live
   * delivery, typing indicators and read receipts.
   */
  const sendViaRest = useCallback(
    async (tempId, text) => {
      try {
        const { data } = await axios.post(
          `${API_BASE_URL}/api/chat/send`,
          { chatRoomId, content: text },
          { timeout: CHAT.REST_TIMEOUT_MS }
        );
        if (data?.id) {
          messageIdsRef.current.add(data.id);
          setMessages((prev) =>
            mergeMessages(
              prev.filter((m) => m._id !== tempId),
              [toGifted(data)],
              latest.current.currentUserId
            )
          );
        } else {
          markFailed(tempId);
        }
      } catch (err) {
        markFailed(tempId);
        const status = err?.response?.status;
        const code = err?.response?.data?.code;
        if (status === 402 || code === 'PAYMENT_REQUIRED') {
          // Free access ended: open the paywall. The message stays tappable to retry.
          latest.current.ensureAccess?.();
        } else if (status === 429) {
          Alert.alert('Slow down', TEXT.rateLimited);
        } else {
          console.warn('REST send failed:', err?.message || err);
        }
      }
    },
    [chatRoomId, markFailed]
  );

  const stopTyping = useCallback(() => {
    clearTimeout(typingIdleRef.current);
    const socket = getSocket();
    if (typingSentRef.current && socket?.connected) {
      socket.emit('typing_stop', { userId: currentUserId, chatRoomId });
    }
    typingSentRef.current = false;
  }, [currentUserId, chatRoomId]);

  /* ---------- Socket ---------- */

  // After every (re)connect the server has forgotten this socket: register and
  // rejoin the room, then fetch anything missed while offline.
  const connection = useSocketStatus({
    enabled: !!chatRoomId && !!currentUserId,
    onConnect: () => {
      registerUser(latest.current.currentUserId);
      joinRoom(chatRoomId);
      if (needsCatchUpRef.current) {
        needsCatchUpRef.current = false;
        fetchMessages({ silent: true });
        loadRoom();
      }
    },
    onDisconnect: () => {
      needsCatchUpRef.current = true;
    },
  });

  useEffect(() => {
    if (!chatRoomId || !currentUserId) return undefined;

    const socket = connectSocket();
    registerUser(currentUserId);
    joinRoom(chatRoomId);

    const onReceive = (incoming) => {
      if (!incoming?.id) return;
      // Ignore anything that belongs to a different conversation.
      if (incoming.chatRoomId && incoming.chatRoomId !== chatRoomId) return;
      if (messageIdsRef.current.has(incoming.id)) return;
      messageIdsRef.current.add(incoming.id);

      const next = toGifted(incoming);
      setMessages((prev) => mergeMessages(prev, [next], currentUserId));

      if (safeText(next.user._id) !== safeText(currentUserId)) {
        setIsTyping(false);
        markRead(); // the chat is open, so this message is read
      }
    };

    // The other person opened the chat: everything I sent up to then is "seen".
    const onMessagesRead = (data) => {
      if (data?.chatRoomId !== chatRoomId) return;
      const t = data?.readAt ? new Date(data.readAt).getTime() : NaN;
      if (Number.isFinite(t)) setOtherReadAt((prev) => Math.max(prev, t));
    };

    const onTyping = (data) => {
      if (data?.chatRoomId && data.chatRoomId !== chatRoomId) return;
      if (data?.userId === currentUserId) return;
      setIsTyping(true);
      clearTimeout(typingHideRef.current);
      typingHideRef.current = setTimeout(() => setIsTyping(false), 4000); // safety net
    };

    const onStopTyping = (data) => {
      if (data?.chatRoomId && data.chatRoomId !== chatRoomId) return;
      if (data?.userId !== currentUserId) setIsTyping(false);
    };

    // Messages are sent over REST now; this only covers errors the shared
    // socket layer may still report. Free access ended: it opens the paywall.
    const onMessageError = (err) => {
      if (err?.code === 'PAYMENT_REQUIRED') return;
      if (err?.code === 'RATE_LIMITED') {
        Alert.alert('Slow down', TEXT.rateLimited);
      }
    };

    const onMessageDeleted = (data) => {
      if (data?.chatRoomId && data.chatRoomId !== chatRoomId) return;
      if (data?.messageId) {
        messageIdsRef.current.delete(data.messageId);
        setMessages((prev) => prev.filter((m) => m._id !== data.messageId));
      }
    };

    socket.on('receive_message', onReceive);
    socket.on('message_deleted', onMessageDeleted);
    socket.on('messages_read', onMessagesRead);
    socket.on('user_typing', onTyping);
    socket.on('user_stop_typing', onStopTyping);
    socket.on('message_error', onMessageError);

    return () => {
      clearTimeout(typingIdleRef.current);
      clearTimeout(typingHideRef.current);

      socket.off('receive_message', onReceive);
      socket.off('message_deleted', onMessageDeleted);
      socket.off('messages_read', onMessagesRead);
      socket.off('user_typing', onTyping);
      socket.off('user_stop_typing', onStopTyping);
      socket.off('message_error', onMessageError);
      leaveRoom(chatRoomId);
    };
  }, [chatRoomId, currentUserId, markRead]);

  /* Push notifications need the backend row, so wait for the sync. */
  useEffect(() => {
    if (currentUserId && isBackendReady) registerForPushNotifications(currentUserId);
  }, [currentUserId, isBackendReady]);

  /* ---------- Navigation ---------- */

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('PropertiesList');
  }, [navigation]);

  /*
   * Opens the full listing. Only the id is passed unless the complete listing
   * came in through the route (from PropertyDetails): the copies held by the
   * chat are summaries, and handing a summary to PropertyDetails would show a
   * half-empty page instead of letting it load the whole record.
   */
  const openProperty = useCallback(() => {
    const id = property?.id;
    if (!id) {
      Alert.alert('Property unavailable', 'This listing could not be found.');
      return;
    }
    navigation.navigate('PropertyDetails', {
      propertyId: id,
      ...(routeProperty ? { property: routeProperty } : {}),
    });
  }, [navigation, property?.id, routeProperty]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (profileVisible) {
        setProfileVisible(false);
        return true;
      }
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [goBack, profileVisible]);

  /* ---------- Contact actions ---------- */

  const openUrl = useCallback(async (url, failMessage) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open', failMessage);
    }
  }, []);

  const callContact = useCallback(async () => {
    if (!otherPhone) {
      Alert.alert('No phone number', TEXT.noPhone);
      return;
    }
    if (!(await requireAccess())) return;
    openUrl(`tel:${otherPhone}`, 'Phone calls are not supported on this device.');
  }, [otherPhone, openUrl, requireAccess]);

  const whatsappContact = useCallback(async () => {
    const digits = otherPhone.replace(/[^0-9]/g, '');
    if (!digits) {
      Alert.alert('No phone number', TEXT.noPhone);
      return;
    }
    if (!(await requireAccess())) return;
    const text = propertyTitle
      ? `Hi, I'm messaging about "${propertyTitle}" on Interpark.`
      : 'Hi from Interpark.';
    openUrl(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, 'WhatsApp is not available.');
  }, [otherPhone, propertyTitle, openUrl, requireAccess]);

  const emailContact = useCallback(() => {
    if (!otherEmail) {
      Alert.alert('No email address', 'This contact has not shared an email address.');
      return;
    }
    openUrl(`mailto:${otherEmail}`, 'No email app is available.');
  }, [otherEmail, openUrl]);

  /* iOS cannot present a second modal while the sheet is on screen: close it first. */
  const fromSheet = useCallback(
    (action) => () => {
      setProfileVisible(false);
      setTimeout(action, Platform.OS === 'ios' ? 450 : 0);
    },
    []
  );

  /* ---------- Composer handlers ---------- */

  const handleInputChanged = useCallback(
    (text) => {
      setInputText(text);
      const socket = getSocket();
      if (!socket?.connected) return;

      if (!text.length) {
        stopTyping();
        return;
      }
      if (!typingSentRef.current) {
        typingSentRef.current = true;
        socket.emit('typing_start', { userId: currentUserId, chatRoomId });
      }
      clearTimeout(typingIdleRef.current);
      typingIdleRef.current = setTimeout(stopTyping, CHAT.TYPING_IDLE_MS);
    },
    [currentUserId, chatRoomId, stopTyping]
  );

  const onSend = useCallback(
    async (newMessages = []) => {
      const text = safeText(newMessages[0]?.text).trim();
      if (!text || !currentUserId) return;

      // The paying side needs an active subscription. If they pay, sending
      // continues; otherwise their text goes back in the box so nothing is lost.
      if (!(await requireAccess())) {
        setInputText(text);
        return;
      }

      setInputText('');
      stopTyping();

      const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
      const optimistic = {
        _id: tempId,
        text,
        createdAt: new Date(),
        user: { _id: currentUserId },
        pending: true,
      };

      setMessages((prev) => GiftedChat.append(prev, [optimistic]));
      sendViaRest(tempId, text);
    },
    [currentUserId, sendViaRest, stopTyping, requireAccess]
  );

  const retryMessage = useCallback(
    async (_ctx, message) => {
      if (!message?.failed) return;
      if (!(await requireAccess())) return;
      setMessages((prev) =>
        prev.map((m) => (m._id === message._id ? { ...m, failed: false, pending: true } : m))
      );
      sendViaRest(message._id, message.text);
    },
    [sendViaRest, requireAccess]
  );

  /* ---------- Deleting messages ---------- */

  const removeLocal = useCallback((id) => {
    messageIdsRef.current.delete(id);
    setMessages((prev) => prev.filter((m) => m._id !== id));
  }, []);

  /*
   * Needs a server route: DELETE /api/chat/:chatRoomId/messages/:messageId
   * (only the sender may delete; it should also emit "message_deleted" with
   * { chatRoomId, messageId } to the room so the other person's screen updates).
   */
  const deleteMessage = useCallback(
    async (message) => {
      // Never reached the server: just drop it from the screen.
      if (message.pending || message.failed) {
        removeLocal(message._id);
        return;
      }
      try {
        await axios.delete(
          `${API_BASE_URL}/api/chat/${encodeURIComponent(chatRoomId)}/messages/${encodeURIComponent(
            message._id
          )}`,
          { timeout: 15000 }
        );
        removeLocal(message._id);
      } catch (err) {
        console.warn('Delete message failed:', err?.response?.status, err?.message || err);
        Alert.alert(
          'Could not delete',
          err?.response?.status === 404
            ? 'Message deleting is not available on the server yet.'
            : 'The message was not deleted. Please try again.'
        );
      }
    },
    [chatRoomId, removeLocal]
  );

  const onLongPressMessage = useCallback(
    (_ctx, message) => {
      if (!message || safeText(message.user?._id) !== safeText(currentUserId)) return; // own messages only
      Alert.alert('Delete message?', 'This message will be removed from the conversation.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteMessage(message) },
      ]);
    },
    [currentUserId, deleteMessage]
  );

  /* ---------- Renderers ---------- */

  const renderTicks = (msg) => {
    if (safeText(msg.user._id) !== safeText(currentUserId)) return null;

    if (msg.failed) {
      return (
        <View style={styles.tickRow} accessible accessibilityLabel="Not sent. Tap to retry.">
          <Ionicons name="alert-circle" size={13} color="#fff" />
          <Text style={styles.failedText}>Not sent · Retry</Text>
        </View>
      );
    }

    // One tick = sent, two accent ticks = the other person has opened the chat since.
    const seen = !msg.pending && !!msg.createdAt && new Date(msg.createdAt).getTime() <= otherReadAt;
    const status = msg.pending ? 'Sending' : seen ? 'Seen' : 'Sent';
    return (
      <View style={styles.tickRow} accessible accessibilityLabel={status}>
        <Ionicons
          name={msg.pending ? 'time-outline' : seen ? 'checkmark-done' : 'checkmark'}
          size={14}
          color={seen ? C.accent : 'rgba(255,255,255,0.8)'}
        />
      </View>
    );
  };

  const renderBubble = (props) => (
    <Bubble
      {...props}
      wrapperStyle={{
        right: [styles.bubbleRight, props.currentMessage?.failed && styles.bubbleFailed],
        left: styles.bubbleLeft,
      }}
      textStyle={{ right: styles.bubbleTextRight, left: styles.bubbleTextLeft }}
      bottomContainerStyle={{ right: styles.bubbleBottomRight, left: styles.bubbleBottomLeft }}
      timeTextStyle={{ right: styles.timeRight, left: styles.timeLeft }}
      renderTicks={renderTicks}
      renderMessageText={renderMessageText}
    />
  );

  // Plain Text renderer: simple break strategy and no font scaling avoid the
  // Android bug where the last word of a bubble is cut off.
  const renderMessageText = (props) => {
    const mine = props.position === 'right';
    return (
      <Text
        style={mine ? styles.bubbleTextRight : styles.bubbleTextLeft}
        textBreakStrategy="simple"
        allowFontScaling={false}
      >
        {safeText(props.currentMessage?.text)}
      </Text>
    );
  };

  /* English day separators: "Today", "Yesterday", "12 March 2025". */
  const renderDay = (props) => {
    const current = props.currentMessage?.createdAt;
    if (!current) return null;
    const currentDate = new Date(current);
    const previous = props.previousMessage?.createdAt;
    if (previous && dayKey(new Date(previous)) === dayKey(currentDate)) return null;
    return (
      <View style={styles.dayRow}>
        <View style={styles.dayWrap}>
          <Text style={styles.dayText} allowFontScaling={false}>
            {dayLabel(currentDate)}
          </Text>
        </View>
      </View>
    );
  };

  const renderLoadEarlier = () => (
    <TouchableOpacity
      style={styles.loadEarlier}
      onPress={loadEarlier}
      disabled={loadingEarlier}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Load earlier messages"
    >
      {loadingEarlier ? (
        <ActivityIndicator size="small" color={C.primary} />
      ) : (
        <Text style={styles.loadEarlierText}>Load earlier messages</Text>
      )}
    </TouchableOpacity>
  );

  const renderInputToolbar = (props) => (
    <InputToolbar
      {...props}
      containerStyle={[
        styles.inputToolbar,
        HANDLE_BOTTOM_INSET && !keyboardVisible ? { paddingBottom: insets.bottom + SPACE.sm } : null,
      ]}
      primaryStyle={styles.inputPrimary}
    />
  );

  const renderComposer = (props) => (
    <Composer {...props} textInputStyle={styles.composer} placeholderTextColor={C.muted} />
  );

  const renderSend = (props) => {
    const enabled = safeText(props.text).trim().length > 0;
    return (
      <Send {...props} disabled={!enabled} containerStyle={styles.sendContainer}>
        <View
          style={[styles.sendButton, !enabled && styles.sendButtonDisabled]}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !enabled }}
        >
          <Ionicons name="send" size={18} color="#fff" style={{ marginLeft: 2 }} />
        </View>
      </Send>
    );
  };

  const renderFooter = () =>
    isTyping ? (
      <View style={styles.typingWrap}>
        <TypingDots />
      </View>
    ) : null;

  const renderChatFooter = () => {
    const showQuickReplies = messages.length === 0 && !inputText;
    const remaining = CHAT.MAX_MESSAGE_LENGTH - inputText.length;
    return (
      <View>
        {showQuickReplies ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.quickRow}
          >
            {(isOwner ? QUICK_REPLIES.owner : QUICK_REPLIES.client).map((q) => (
              <TouchableOpacity
                key={q}
                style={styles.quickChip}
                activeOpacity={0.8}
                onPress={() => onSend([{ text: q }])}
                accessibilityRole="button"
                accessibilityLabel={q}
              >
                <Text style={styles.quickChipText}>{q}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
        {remaining <= 100 ? (
          <Text style={[styles.counter, remaining <= 20 && { color: C.danger }]}>
            {remaining} characters left
          </Text>
        ) : null}
      </View>
    );
  };

  /*
   * The empty state is NOT rendered through GiftedChat's renderChatEmpty.
   * GiftedChat draws its list upside-down, and depending on the library
   * version the empty component comes out flipped (and its text gets clipped).
   * Drawing it as a normal overlay on top of the chat area (see render below)
   * is never affected by the list inversion, on any version.
   */
  const renderEmptyOverlay = () => (
    <View style={styles.emptyOverlay} pointerEvents="none">
      <View style={styles.emptyIcon}>
        <Ionicons name="chatbubbles-outline" size={32} color={C.primary} />
      </View>
      <Text style={styles.emptyTitle}>Start the conversation</Text>
      <Text style={styles.emptyText}>
        {isOwner
          ? 'Reply to keep the enquiry moving.'
          : 'Ask about availability, pricing or book a viewing. Try a quick reply below.'}
      </Text>
    </View>
  );

  /*
   * White header, same as the Messages list: soft shadow, round soft-teal
   * buttons, dark text. The picture is the property photo (the same one the
   * list shows); the person's own avatar is the fallback.
   */
  const renderHeader = (title, showProfile) => (
    <View style={[styles.header, SHADOW_SOFT, { paddingTop: insets.top + SPACE.md }]}>
      <HeaderButton icon="arrow-back" label="Go back" onPress={goBack} />

      {showProfile ? (
        <TouchableOpacity
          style={styles.headerProfile}
          onPress={() => setProfileVisible(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${roleText}. View profile`}
        >
          {propertyImage && !headerPhotoFailed ? (
            <Image
              source={{ uri: propertyImage }}
              style={styles.headerPhoto}
              resizeMode="cover"
              onError={() => setHeaderPhotoFailed(true)}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <Avatar name={title} uri={otherAvatar} size={PHOTO_SIZE - 6} />
          )}
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
            <Text style={[styles.headerSub, isTyping && styles.headerSubTyping]} numberOfLines={1}>
              {isTyping ? 'typing…' : roleText}
            </Text>
            {!isTyping && propertyTitle ? (
              <Text style={styles.headerProperty} numberOfLines={1}>
                {propertyTitle}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>
      ) : (
        <View style={styles.headerProfile}>
          <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        </View>
      )}

      {showProfile ? (
        <HeaderButton
          icon="information-circle-outline"
          label="Contact details"
          onPress={() => setProfileVisible(true)}
        />
      ) : null}
    </View>
  );

  /* ---------- No chat room ---------- */

  if (!chatRoomId) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={C.surface} />
        {renderHeader('Messages', false)}
        <View style={[styles.content, styles.center, { paddingBottom: insets.bottom }]}>
          <View style={styles.emptyIcon}>
            <Ionicons name="chatbubble-outline" size={32} color={C.primary} />
          </View>
          <Text style={styles.emptyTitle}>No conversation yet</Text>
          <Text style={styles.emptyText}>
            Open a property and tap Chat to message the agent or landlord.
          </Text>
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={goBack}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Browse properties"
          >
            <Text style={styles.emptyButtonText}>Browse properties</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  /* ---------- Render ---------- */

  const idValue = otherIsAgent
    ? safeText(profileInfo?.agentNumber)
    : safeText(profileInfo?.id || (isOwner ? clientId : ownerId)).slice(-8).toUpperCase();

  // Hidden while the keyboard is open: the visible area is too small for it.
  const showEmptyOverlay = !loading && messages.length === 0 && !keyboardVisible;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={C.surface} />

      {renderHeader(otherName, true)}

      <View style={styles.content}>
        <ConnectionBanner status={connection} />

        {/* Contact details: owner side only. Works for clients, agents and landlords. */}
        {isOwner ? (
          <ContactCard
            name={otherName}
            roleText={roleText}
            avatar={otherAvatar}
            phone={otherPhone}
            email={otherEmail}
            loading={profileLoading}
            error={profileError}
            onRetry={fetchProfile}
            expanded={contactCardOpen}
            onToggle={() => setContactCardOpen((v) => !v)}
            onCall={callContact}
            onWhatsApp={whatsappContact}
            onEmail={emailContact}
          />
        ) : null}

        {/* Property context */}
        {property ? (
          <TouchableOpacity
            style={[styles.propertyStrip, SHADOW_SOFT]}
            activeOpacity={0.9}
            onPress={openProperty}
            accessibilityRole="button"
            accessibilityLabel={`View details for ${propertyTitle || 'this property'}`}
          >
            {propertyImage ? (
              <Image source={{ uri: propertyImage }} style={styles.propertyThumb} />
            ) : (
              <View style={[styles.propertyThumb, styles.propertyThumbEmpty]}>
                <Ionicons name="home-outline" size={20} color={C.muted} />
              </View>
            )}
            <View style={styles.propertyText}>
              <Text style={styles.propertyLabel}>Enquiry about</Text>
              <Text style={styles.propertyTitle} numberOfLines={1}>
                {propertyTitle || 'Property'}
              </Text>
              {property.price !== undefined && property.price !== null && property.price !== '' ? (
                <Text style={styles.propertyPrice} numberOfLines={1}>
                  {formatMoney(property.price, property.currency)}
                </Text>
              ) : null}
              {property.location ? (
                <Text style={styles.propertyLocation} numberOfLines={1}>
                  {safeText(property.location)}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={C.muted} />
          </TouchableOpacity>
        ) : null}

        {loading ? (
          <View style={[styles.center, { flex: 1 }]}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={styles.loadingText}>Loading messages…</Text>
          </View>
        ) : (
          <View style={styles.chatArea}>
            <GiftedChat
              messages={messages}
              onSend={onSend}
              user={{ _id: currentUserId }}
              onPress={retryMessage}
              onLongPress={onLongPressMessage}
              text={inputText}
              onInputTextChanged={handleInputChanged}
              locale="en"
              timeFormat="h:mm A"
              dateFormat="D MMMM YYYY"
              renderAvatar={null}
              showUserAvatar={false}
              renderBubble={renderBubble}
              renderDay={renderDay}
              renderInputToolbar={renderInputToolbar}
              renderComposer={renderComposer}
              renderSend={renderSend}
              renderFooter={renderFooter}
              renderChatFooter={renderChatFooter}
              renderChatEmpty={() => null}
              renderLoadEarlier={renderLoadEarlier}
              loadEarlier={hasEarlier}
              isLoadingEarlier={loadingEarlier}
              onLoadEarlier={loadEarlier}
              placeholder="Write a message…"
              alwaysShowSend
              scrollToBottom
              scrollToBottomStyle={styles.scrollBtn}
              keyboardShouldPersistTaps="handled"
              textInputProps={{ maxLength: CHAT.MAX_MESSAGE_LENGTH }}
              listViewProps={{ contentContainerStyle: styles.listContent }}
            />
            {showEmptyOverlay ? renderEmptyOverlay() : null}
          </View>
        )}
      </View>

      <ProfileSheet
        visible={profileVisible}
        onClose={() => setProfileVisible(false)}
        name={otherName}
        avatar={otherAvatar}
        phone={otherPhone}
        email={otherEmail}
        roleLabel={roleText}
        idLabel={otherIsAgent ? 'Agent ID' : 'Client ID'}
        idValue={idValue}
        phoneLocked={phoneLocked}
        bottomInset={insets.bottom}
        onCall={fromSheet(callContact)}
        onWhatsApp={fromSheet(whatsappContact)}
        onEmail={fromSheet(emailContact)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  // Same colours as the Messages list: white header, soft-grey body.
  container: { flex: 1, backgroundColor: C.surface },
  content: { flex: 1, backgroundColor: C.bg },
  chatArea: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.xxl },

  /* Header (paddingTop is set at render time from the safe-area inset) */
  header: {
    paddingHorizontal: SPACE.xl,
    paddingBottom: SPACE.md + 2,
    backgroundColor: C.surface,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 2,
  },
  headerIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerProfile: { flex: 1, flexDirection: 'row', alignItems: 'center', marginHorizontal: SPACE.md },
  headerPhoto: {
    width: PHOTO_SIZE - 6,
    height: PHOTO_SIZE - 6,
    borderRadius: (PHOTO_SIZE - 6) / 2,
    backgroundColor: C.primarySoft,
  },
  headerTextWrap: { flex: 1, marginLeft: SPACE.md },
  headerTitle: { ...TYPE.h3, fontSize: 17, lineHeight: 22, color: C.ink },
  headerSub: { marginTop: 1, ...TYPE.caption, fontWeight: '600', color: C.primary },
  headerSubTyping: { fontStyle: 'italic' },
  headerProperty: { marginTop: 1, fontSize: 11.5, lineHeight: 15, color: C.muted },

  /* Contact card */
  contactCard: {
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.md,
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
    overflow: 'hidden',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: SPACE.sm + 2,
  },
  contactText: { flex: 1, marginLeft: SPACE.md, marginRight: SPACE.sm },
  contactName: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: C.ink },
  contactSub: { marginTop: 1, fontSize: 12.5, lineHeight: 17, color: C.muted },
  contactSubError: { color: C.danger },
  contactBody: {
    paddingHorizontal: 14,
    paddingTop: SPACE.sm,
    paddingBottom: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginBottom: SPACE.sm,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, color: C.danger },
  retryText: { fontSize: 13.5, fontWeight: '700', color: C.primary },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingVertical: 3 },
  infoText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: C.body },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACE.md,
  },
  actionBtn: { flex: 1, alignItems: 'center' },
  actionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconDim: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.line },
  actionLabel: { marginTop: 5, fontSize: 12, lineHeight: 16, fontWeight: '600', color: C.primary },
  actionLabelDim: { color: C.muted },

  /* Property strip (same card look and picture size as a Messages row) */
  propertyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.sm + 2,
    marginBottom: SPACE.xs,
    padding: 14,
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
  },
  propertyThumb: {
    width: PHOTO_SIZE,
    height: PHOTO_SIZE,
    borderRadius: PHOTO_SIZE / 2,
    backgroundColor: C.primarySoft,
  },
  propertyThumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  propertyText: { flex: 1, marginLeft: SPACE.md, marginRight: SPACE.xs },
  propertyLabel: { fontSize: 11.5, lineHeight: 15, fontWeight: '700', color: C.primary },
  propertyTitle: { marginTop: 1, fontSize: 14.5, lineHeight: 19, fontWeight: '700', color: C.ink },
  propertyPrice: { marginTop: 2, fontSize: 14, lineHeight: 18, fontWeight: '800', color: C.primary },
  propertyLocation: { marginTop: 1, fontSize: 12, lineHeight: 16, color: C.muted },

  /* Messages */
  listContent: { paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xs },
  bubbleRight: {
    backgroundColor: C.primary,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    marginVertical: 2,
    maxWidth: '82%',
  },
  bubbleLeft: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: C.line,
    marginVertical: 2,
    maxWidth: '82%',
  },
  bubbleFailed: { backgroundColor: C.danger },
  bubbleTextRight: {
    color: '#fff',
    fontSize: 15,
    lineHeight: 21,
    marginTop: 7,
    marginBottom: 2,
    marginLeft: 12,
    marginRight: 8,
    // Slack inside the measured width: some Android fonts render slightly
    // wider than they are measured, which clipped the last word.
    paddingRight: 6,
    includeFontPadding: false,
  },
  bubbleTextLeft: {
    color: C.ink,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 7,
    marginBottom: 2,
    marginLeft: 12,
    marginRight: 8,
    // Slack inside the measured width: some Android fonts render slightly
    // wider than they are measured, which clipped the last word.
    paddingRight: 6,
    includeFontPadding: false,
  },
  bubbleBottomRight: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginRight: 10,
    marginBottom: 5,
  },
  bubbleBottomLeft: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginLeft: 12,
    marginBottom: 5,
  },
  timeRight: { color: 'rgba(255,255,255,0.8)', fontSize: 11, lineHeight: 14, marginLeft: 0, marginRight: 0 },
  timeLeft: { color: C.muted, fontSize: 11, lineHeight: 14, marginLeft: 0, marginRight: 0 },
  tickRow: { flexDirection: 'row', alignItems: 'center', marginLeft: 4, gap: 4 },
  failedText: { fontSize: 11, lineHeight: 14, color: '#fff', fontWeight: '600' },

  // Full-width row so the pill always sizes to its text ("Today" was cut to "Toda").
  dayRow: { width: '100%', alignItems: 'center', marginVertical: SPACE.md },
  dayWrap: {
    paddingHorizontal: SPACE.lg,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  dayText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: C.primary,
    textAlign: 'center',
    includeFontPadding: false,
    paddingHorizontal: 4,
  },

  loadEarlier: {
    alignSelf: 'center',
    minHeight: 32,
    justifyContent: 'center',
    marginVertical: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingVertical: 8,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  loadEarlierText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: C.primary },

  typingWrap: {
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: SPACE.sm - 2,
    alignItems: 'flex-start',
  },

  /* Quick replies */
  quickRow: { gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm + 2 },
  quickChip: {
    paddingHorizontal: SPACE.md + 2,
    paddingVertical: SPACE.sm + 1,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  quickChipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: C.primary },
  counter: {
    textAlign: 'right',
    paddingRight: SPACE.lg,
    paddingBottom: SPACE.xs,
    fontSize: 11.5,
    lineHeight: 15,
    color: C.muted,
  },

  /* Input (bottom padding is set at render time from the safe-area inset) */
  inputToolbar: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    backgroundColor: C.surface,
    paddingTop: SPACE.sm,
    paddingBottom: SPACE.sm,
    paddingHorizontal: SPACE.sm,
  },
  inputPrimary: { alignItems: 'flex-end' },
  composer: {
    backgroundColor: C.bg,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: C.line,
    paddingTop: Platform.OS === 'ios' ? SPACE.sm + 2 : SPACE.sm,
    paddingBottom: Platform.OS === 'ios' ? SPACE.sm + 2 : SPACE.sm,
    paddingHorizontal: SPACE.lg,
    marginLeft: 0,
    marginRight: SPACE.sm,
    minHeight: 44,
    maxHeight: 110,
    fontSize: 15,
    color: C.ink,
  },
  sendContainer: { justifyContent: 'flex-end', alignItems: 'center' },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: { backgroundColor: '#A9BDBB' },
  scrollBtn: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.line },

  /* States */
  loadingText: { marginTop: SPACE.md, fontSize: 14, lineHeight: 20, color: C.muted },

  // Drawn over the chat area (not inside the inverted list), so it is never
  // flipped. The bottom padding keeps it clear of the quick replies and input.
  emptyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl + 8,
    paddingBottom: 130,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink, textAlign: 'center' },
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

/*
 * One fresh ChatRoom per conversation. Keying by the room id throws away all
 * state (messages, contact profile, loaded room, "seen" time, timers) whenever
 * a different chat is opened, so nothing from one conversation can leak into
 * another when the screen instance is reused.
 */
const ChatRoomScreen = (props) => (
  <ChatRoom key={String(props.route?.params?.chatRoomId || 'none')} {...props} />
);

export default ChatRoomScreen;
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  BackHandler,
  Image,
  Linking,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { GiftedChat, Bubble, Composer, Day, InputToolbar, Send } from 'react-native-gifted-chat';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import io from 'socket.io-client';
import axios from 'axios';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';

import { useAuth } from '../contexts/AuthContext';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS  (identical to PropertiesList / GuestMode: black "INTER",
| blue-framed "PARK" brand, teal primary, elevation pair.)
|--------------------------------------------------------------------------
|
| NOTE: move C / R / SPACE / TYPE / SHADOW / SHADOW_SOFT into a single
| `src/theme.js` and import it from every screen so the brand stays in sync.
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

/* Primary elevation: modals, top-layer UI. */
const SHADOW = Platform.select({
  ios: {
    shadowColor: '#04121D',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
  },
  android: { elevation: 3 },
});

/* Secondary elevation: small chrome. */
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
|
| Android emulator: 10.0.2.2 = your computer. Move this to an env/config
| file shared with PropertiesList so there is one source of truth.
|
| IDENTITY: who's chatting (client vs. agent/landlord) and their user id
| come from useAuth() — the same source every other screen in the app
| trusts for "who am I" — NOT from a route param. Earlier versions of
| this screen read a `userType` param that every caller had to remember
| to set; forgetting it silently made the screen treat an agent as the
| client. Deriving identity from the authenticated session instead makes
| that whole bug class impossible: there is no param to forget.
| route.params still supplies clientId, agentLandlordId, chatRoomId,
| propertyId and property — those identify the ROOM and the OTHER party,
| which genuinely can only come from navigation.
|
*/

const API_BASE_URL = 'http://10.0.2.2:8000';
const SOCKET_URL = API_BASE_URL;
const SEND_TIMEOUT_MS = 8000;
const TYPING_IDLE_MS = 1500;
const MAX_MESSAGE_LENGTH = 1000;

const CURRENCY_SYMBOLS = { USD: '$', KES: 'KSh', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$' };

const QUICK_REPLIES = {
  client: [
    'Is this property still available?',
    'Can I schedule a viewing?',
    'Is the price negotiable?',
    'What is included in the rent?',
  ],
  agent: [
    'Thanks for your interest!',
    'When would you like to view it?',
    "I'll share more details shortly.",
    'Yes, it is still available.',
  ],
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const safeText = (v) => (v === null || v === undefined ? '' : String(v));

const toGifted = (m) => ({
  _id: m.id,
  text: m.content,
  createdAt: new Date(m.timestamp),
  user: { _id: m.senderId },
  sent: true,
});

const formatMoney = (amount, currency) => {
  const code = safeText(currency).trim().toUpperCase() || 'KES';
  const normalized = code === 'KSH' ? 'KES' : code;
  const symbol = CURRENCY_SYMBOLS[normalized] || normalized;
  const n = Number(String(amount ?? '').replace(/[^0-9.]/g, '')) || 0;
  return `${symbol} ${Math.round(n).toLocaleString('en-US')}`;
};

const firstImage = (property) => {
  const img = Array.isArray(property?.images) ? property.images[0] : null;
  if (!img) return null;
  const v = typeof img === 'string' ? img : img.url || img.downloadUrl || img.downloadURL || '';
  return /^https?:\/\//i.test(v) ? v : null;
};

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

const Avatar = ({ name, uri, size = 40 }) => {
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

const TypingDots = () => {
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

const InfoRow = ({ icon, label, value, onPress }) => (
  <TouchableOpacity
    style={styles.infoRow}
    onPress={onPress}
    disabled={!onPress}
    activeOpacity={0.7}
    accessibilityRole={onPress ? 'button' : undefined}
    accessibilityLabel={onPress ? `${label}: ${value || 'not available'}` : undefined}
  >
    <View style={styles.infoIcon}>
      <Ionicons name={icon} size={18} color={C.primary} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
        {value || 'Not available'}
      </Text>
    </View>
    {onPress ? <Ionicons name="chevron-forward" size={18} color={C.muted} /> : null}
  </TouchableOpacity>
);

/*
|--------------------------------------------------------------------------
| PROFILE SHEET
|--------------------------------------------------------------------------
*/

const ProfileSheet = ({ visible, onClose, profile, isAgentViewing, onCall, onWhatsApp, onEmail }) => {
  const user = profile?.user;
  const name = user?.username || 'Unknown';
  const phone = profile?.phoneNumber;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetOverlay}>
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close profile"
        />
        <View style={[styles.sheet, SHADOW]}>
          <View style={styles.sheetGrabber} />

          <View style={styles.sheetProfile}>
            <Avatar name={name} uri={user?.avatar} size={72} />
            <Text style={styles.sheetName}>{name}</Text>
            <Text style={styles.sheetRole}>{isAgentViewing ? 'Client' : 'Agent / Landlord'}</Text>
          </View>

          {!isAgentViewing && phone ? (
            <View style={styles.sheetActions}>
              <TouchableOpacity
                style={styles.sheetPrimary}
                onPress={onCall}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Call ${name}`}
              >
                <Ionicons name="call" size={18} color="#fff" />
                <Text style={styles.sheetPrimaryText}>Call</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.sheetSecondary}
                onPress={onWhatsApp}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`WhatsApp ${name}`}
              >
                <Ionicons name="logo-whatsapp" size={18} color={C.primary} />
                <Text style={styles.sheetSecondaryText}>WhatsApp</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
            <View style={styles.infoList}>
              {!isAgentViewing ? (
                <InfoRow icon="call-outline" label="Phone" value={phone} onPress={phone ? onCall : undefined} />
              ) : null}
              <InfoRow
                icon="mail-outline"
                label="Email"
                value={user?.email}
                onPress={user?.email ? onEmail : undefined}
              />
              {!isAgentViewing ? (
                <InfoRow icon="id-card-outline" label="Agent ID" value={safeText(profile?.agentNumber)} />
              ) : (
                <InfoRow icon="person-outline" label="User ID" value={safeText(user?.id)} />
              )}
            </View>
          </ScrollView>

          <TouchableOpacity
            style={styles.sheetClose}
            onPress={onClose}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Text style={styles.sheetCloseText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

const ChatRoom = ({ route }) => {
  const navigation = useNavigation();
  const { chatRoomId, clientId, agentLandlordId, property } = route.params || {};

  /*
   * Identity comes from the authenticated session, not a route param.
   * Whichever of clientId / agentLandlordId matches the signed-in user's
   * own id tells us which side of the conversation they're on; the role
   * from AuthContext ('CLIENT' | 'AGENT_LANDLORD') confirms it.
   */
  const { user } = useAuth();
  const myId = user?.id ? String(user.id) : null;
  const roleIsAgent = safeText(user?.role).toUpperCase() === 'AGENT_LANDLORD';
  const isAgent = roleIsAgent || (!!myId && myId === safeText(agentLandlordId));
  const currentUserId = myId || (isAgent ? agentLandlordId : clientId);

  const [messages, setMessages] = useState([]);
  const [profileInfo, setProfileInfo] = useState(null);
  const [profileVisible, setProfileVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isTyping, setIsTyping] = useState(false);
  const [inputText, setInputText] = useState('');
  const [connection, setConnection] = useState('connecting'); // connecting | online | offline

  const socketRef = useRef(null);
  const messageIdsRef = useRef(new Set());
  const typingIdleRef = useRef(null);
  const typingHideRef = useRef(null);
  const typingSentRef = useRef(false);
  const sendTimersRef = useRef({});
  const hasConnectedOnceRef = useRef(false);
  const appState = useRef(AppState.currentState);

  const otherName = profileInfo?.user?.username || (isAgent ? 'Client' : 'Agent / Landlord');
  const otherAvatar = profileInfo?.user?.avatar;
  const otherPhone = profileInfo?.phoneNumber;

  /* ---------- Data ---------- */

  const fetchMessages = useCallback(async () => {
    if (!chatRoomId) return;
    try {
      const { data } = await axios.get(`${API_BASE_URL}/api/chat/${chatRoomId}/messages`);
      const list = (Array.isArray(data) ? data : [])
        .map(toGifted)
        .sort((a, b) => b.createdAt - a.createdAt); // newest first

      list.forEach((m) => messageIdsRef.current.add(m._id));

      // Keep any messages that are still sending/failed on top of the server list.
      setMessages((prev) => [...prev.filter((m) => m.pending || m.failed), ...list]);
    } catch (err) {
      console.error('Error fetching messages:', err?.message || err);
      Alert.alert('Could not load messages', 'Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [chatRoomId]);

  const fetchProfile = useCallback(async () => {
    try {
      const targetId = isAgent ? clientId : agentLandlordId;
      if (!targetId) return;
      const path = isAgent ? 'client-profile' : 'agent-profile';
      const { data } = await axios.get(`${API_BASE_URL}/api/auth/${path}/${targetId}`);
      setProfileInfo(data.profile);
    } catch (err) {
      console.error('Error fetching profile:', err?.message || err);
      if (err?.response?.status === 404) {
        Alert.alert('Profile not found', 'This contact may no longer be available.');
      }
    }
  }, [isAgent, clientId, agentLandlordId]);

  useEffect(() => {
    if (!chatRoomId) {
      setLoading(false);
      return;
    }
    fetchMessages();
    fetchProfile();
  }, [chatRoomId, fetchMessages, fetchProfile]);

  /* ---------- Sending state helpers ---------- */

  const markFailed = useCallback((tempId) => {
    setMessages((prev) =>
      prev.map((m) => (m._id === tempId && m.pending ? { ...m, pending: false, failed: true } : m))
    );
  }, []);

  const deliver = useCallback(
    (tempId, text) => {
      if (!socketRef.current?.connected) {
        markFailed(tempId);
        return;
      }
      socketRef.current.emit('send_message', {
        chatRoomId,
        senderId: currentUserId,
        content: text,
      });
      clearTimeout(sendTimersRef.current[tempId]);
      // If the server never echoes the message back, flag it so the user can retry.
      sendTimersRef.current[tempId] = setTimeout(() => markFailed(tempId), SEND_TIMEOUT_MS);
    },
    [chatRoomId, currentUserId, markFailed]
  );

  const stopTyping = useCallback(() => {
    clearTimeout(typingIdleRef.current);
    if (typingSentRef.current && socketRef.current?.connected) {
      socketRef.current.emit('typing_stop', { userId: currentUserId, chatRoomId });
    }
    typingSentRef.current = false;
  }, [currentUserId, chatRoomId]);

  /* ---------- Socket ---------- */

  useEffect(() => {
    if (!chatRoomId || !currentUserId) return undefined;

    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      timeout: 5000,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnection('online');
      socket.emit('register_user', currentUserId);
      socket.emit('join_room', chatRoomId);
      // Catch up on anything missed while offline.
      if (hasConnectedOnceRef.current) fetchMessages();
      hasConnectedOnceRef.current = true;
    });

    socket.on('connect_error', () => setConnection('offline'));

    socket.on('disconnect', (reason) => {
      setConnection('offline');
      if (reason === 'io server disconnect') socket.connect();
    });

    socket.io.on('reconnect_attempt', () => setConnection('connecting'));

    socket.on('receive_message', (incoming) => {
      if (!incoming?.id || messageIdsRef.current.has(incoming.id)) return;
      messageIdsRef.current.add(incoming.id);
      const next = toGifted(incoming);

      setMessages((prev) => {
        if (prev.some((m) => m._id === next._id)) return prev;

        // Our own message echoed back: replace the oldest matching pending bubble.
        if (next.user._id === currentUserId) {
          for (let i = prev.length - 1; i >= 0; i -= 1) {
            if (prev[i].pending && prev[i].text === next.text) {
              const copy = [...prev];
              copy[i] = next;
              return copy;
            }
          }
        }
        return GiftedChat.append(prev, [next]);
      });

      if (next.user._id !== currentUserId) setIsTyping(false);
    });

    socket.on('user_typing', (data) => {
      if (data?.userId === currentUserId) return;
      setIsTyping(true);
      clearTimeout(typingHideRef.current);
      typingHideRef.current = setTimeout(() => setIsTyping(false), 4000); // safety net
    });

    socket.on('user_stop_typing', (data) => {
      if (data?.userId !== currentUserId) setIsTyping(false);
    });

    socket.on('message_error', () => {
      Alert.alert('Message not sent', 'Something went wrong. Tap the message to try again.');
    });

    return () => {
      const timers = sendTimersRef.current;
      Object.keys(timers).forEach((k) => clearTimeout(timers[k]));
      clearTimeout(typingIdleRef.current);
      clearTimeout(typingHideRef.current);
      socket.emit('leave_room', chatRoomId);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [chatRoomId, currentUserId, fetchMessages]);

  /* Reconnect when the app returns to the foreground */
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (/inactive|background/.test(appState.current) && next === 'active') {
        if (socketRef.current && !socketRef.current.connected) socketRef.current.connect();
      }
      appState.current = next;
    });
    return () => sub.remove();
  }, []);

  /* ---------- Push notifications ---------- */

  useEffect(() => {
    if (!currentUserId) return;
    (async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('chat-messages', {
            name: 'Chat messages',
            importance: Notifications.AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: C.primary,
          });
        }
        if (!Device.isDevice) return;

        const { status: existing } = await Notifications.getPermissionsAsync();
        let finalStatus = existing;
        if (existing !== 'granted') {
          finalStatus = (await Notifications.requestPermissionsAsync()).status;
        }
        if (finalStatus !== 'granted') return;

        const token = (await Notifications.getExpoPushTokenAsync()).data;
        await axios
          .post(`${API_BASE_URL}/api/notifications/register`, { userId: currentUserId, token })
          .catch(() => {});
      } catch (err) {
        console.error('Push setup failed:', err?.message || err);
      }
    })();
  }, [currentUserId]);

  /* ---------- Navigation ---------- */

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('PropertiesList');
  }, [navigation]);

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

  const callContact = useCallback(() => {
    if (!otherPhone) return Alert.alert('No phone number', 'This contact has not added a phone number.');
    return openUrl(`tel:${otherPhone}`, 'Phone calls are not supported on this device.');
  }, [otherPhone, openUrl]);

  const whatsappContact = useCallback(() => {
    const digits = safeText(otherPhone).replace(/[^0-9]/g, '');
    if (!digits) return Alert.alert('No phone number', 'This contact has not added a phone number.');
    const text = property?.title
      ? `Hi, I'm messaging about "${property.title}" on Interpark.`
      : 'Hi from Interpark.';
    return openUrl(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, 'WhatsApp is not available.');
  }, [otherPhone, property, openUrl]);

  const emailContact = useCallback(() => {
    const email = profileInfo?.user?.email;
    if (email) openUrl(`mailto:${email}`, 'No email app is available.');
  }, [profileInfo, openUrl]);

  /* ---------- Composer handlers ---------- */

  const handleInputChanged = useCallback(
    (text) => {
      setInputText(text);
      if (!socketRef.current?.connected) return;

      if (!text.length) {
        stopTyping();
        return;
      }
      if (!typingSentRef.current) {
        typingSentRef.current = true;
        socketRef.current.emit('typing_start', { userId: currentUserId, chatRoomId });
      }
      clearTimeout(typingIdleRef.current);
      typingIdleRef.current = setTimeout(stopTyping, TYPING_IDLE_MS);
    },
    [currentUserId, chatRoomId, stopTyping]
  );

  const onSend = useCallback(
    (newMessages = []) => {
      const text = safeText(newMessages[0]?.text).trim();
      if (!text) return;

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
      deliver(tempId, text);
    },
    [currentUserId, deliver, stopTyping]
  );

  const retryMessage = useCallback(
    (_ctx, message) => {
      if (!message?.failed) return;
      setMessages((prev) =>
        prev.map((m) => (m._id === message._id ? { ...m, failed: false, pending: true } : m))
      );
      deliver(message._id, message.text);
    },
    [deliver]
  );

  /* ---------- Renderers ---------- */

  const renderBubble = (props) => (
    <Bubble
      {...props}
      wrapperStyle={{
        right: [styles.bubbleRight, props.currentMessage?.failed && styles.bubbleFailed],
        left: styles.bubbleLeft,
      }}
      textStyle={{ right: styles.bubbleTextRight, left: styles.bubbleTextLeft }}
      bottomContainerStyle={{ right: styles.bubbleBottom, left: styles.bubbleBottom }}
      timeTextStyle={{ right: styles.timeRight, left: styles.timeLeft }}
      renderTicks={(msg) => {
        if (msg.user._id !== currentUserId) return null;
        if (msg.failed) {
          return (
            <View style={styles.tickRow}>
              <Ionicons name="alert-circle" size={13} color={C.danger} />
              <Text style={styles.failedText}>Not sent · tap to retry</Text>
            </View>
          );
        }
        return (
          <View style={styles.tickRow}>
            <Ionicons
              name={msg.pending ? 'time-outline' : 'checkmark-done'}
              size={13}
              color="rgba(255,255,255,0.75)"
            />
          </View>
        );
      }}
    />
  );

  const renderDay = (props) => (
    <Day {...props} wrapperStyle={styles.dayWrap} textStyle={styles.dayText} />
  );

  const renderInputToolbar = (props) => (
    <InputToolbar {...props} containerStyle={styles.inputToolbar} primaryStyle={styles.inputPrimary} />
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
    const remaining = MAX_MESSAGE_LENGTH - inputText.length;
    return (
      <View>
        {showQuickReplies ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.quickRow}
          >
            {(isAgent ? QUICK_REPLIES.agent : QUICK_REPLIES.client).map((q) => (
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

  const renderChatEmpty = () => (
    // GiftedChat's list is inverted, so the empty state must be flipped back.
    <View style={[styles.emptyWrap, { transform: [{ scaleY: -1 }] }]}>
      <View style={styles.emptyIcon}>
        <Ionicons name="chatbubbles-outline" size={32} color={C.primary} />
      </View>
      <Text style={styles.emptyTitle}>Start the conversation</Text>
      <Text style={styles.emptyText}>
        {isAgent
          ? 'Reply to this client to keep the enquiry moving.'
          : 'Ask about availability, pricing or book a viewing. Try a quick reply below.'}
      </Text>
    </View>
  );

  const propertyImage = useMemo(() => firstImage(property), [property]);

  /* ---------- No chat room ---------- */

  if (!chatRoomId) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor={C.primary} />
        <View style={[styles.header, SHADOW_SOFT]}>
          <TouchableOpacity
            style={styles.headerIcon}
            onPress={goBack}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Messages</Text>
        </View>
        <View style={[styles.content, styles.center]}>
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
      </SafeAreaView>
    );
  }

  /* ---------- Render ---------- */

  const subtitle = isTyping ? 'typing…' : isAgent ? 'Client' : 'Agent / Landlord';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.primary} />

      {/* Header */}
      <View style={[styles.header, SHADOW_SOFT]}>
        <TouchableOpacity
          style={styles.headerIcon}
          onPress={goBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.headerProfile}
          onPress={() => setProfileVisible(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={`${otherName}, ${subtitle}. View profile`}
        >
          <Avatar name={otherName} uri={otherAvatar} size={40} />
          <View style={{ flex: 1, marginLeft: SPACE.sm + 2 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {otherName}
            </Text>
            <Text style={[styles.headerSub, isTyping && styles.headerSubTyping]} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
        </TouchableOpacity>

        {!isAgent && otherPhone ? (
          <TouchableOpacity
            style={styles.headerIcon}
            onPress={callContact}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Call ${otherName}`}
          >
            <Ionicons name="call-outline" size={20} color="#fff" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.headerIcon, { marginLeft: SPACE.sm }]}
          onPress={() => setProfileVisible(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Contact details"
        >
          <Ionicons name="information-circle-outline" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        {/* Connection banner */}
        {connection !== 'online' ? (
          <View style={[styles.banner, connection === 'offline' && styles.bannerOffline]}>
            {connection === 'connecting' ? (
              <ActivityIndicator size="small" color={C.accent} />
            ) : (
              <Ionicons name="cloud-offline-outline" size={16} color={C.danger} />
            )}
            <Text style={[styles.bannerText, connection === 'offline' && { color: C.danger }]}>
              {connection === 'connecting' ? 'Connecting…' : 'You are offline. Reconnecting…'}
            </Text>
          </View>
        ) : null}

        {/* Property context (pass `property` in route params to show this) */}
        {property ? (
          <TouchableOpacity
            style={[styles.propertyStrip, SHADOW_SOFT]}
            activeOpacity={0.9}
            onPress={() =>
              property.id &&
              navigation.navigate('PropertyDetails', { propertyId: property.id, property })
            }
            accessibilityRole="button"
            accessibilityLabel={`View details for ${safeText(property.title) || 'this property'}`}
          >
            {propertyImage ? (
              <Image source={{ uri: propertyImage }} style={styles.propertyThumb} />
            ) : (
              <View style={[styles.propertyThumb, styles.propertyThumbEmpty]}>
                <Ionicons name="home-outline" size={20} color={C.muted} />
              </View>
            )}
            <View style={{ flex: 1, marginLeft: SPACE.md }}>
              <Text style={styles.propertyTitle} numberOfLines={1}>
                {safeText(property.title) || 'Property'}
              </Text>
              <Text style={styles.propertyPrice} numberOfLines={1}>
                {formatMoney(property.price, property.currency)}
              </Text>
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
          <GiftedChat
            messages={messages}
            onSend={onSend}
            user={{ _id: currentUserId }}
            onPress={retryMessage}
            text={inputText}
            onInputTextChanged={handleInputChanged}
            renderAvatar={null}
            showUserAvatar={false}
            renderBubble={renderBubble}
            renderDay={renderDay}
            renderInputToolbar={renderInputToolbar}
            renderComposer={renderComposer}
            renderSend={renderSend}
            renderFooter={renderFooter}
            renderChatFooter={renderChatFooter}
            renderChatEmpty={renderChatEmpty}
            placeholder="Write a message…"
            alwaysShowSend
            scrollToBottom
            scrollToBottomStyle={styles.scrollBtn}
            keyboardShouldPersistTaps="handled"
            textInputProps={{ maxLength: MAX_MESSAGE_LENGTH }}
            listViewProps={{ contentContainerStyle: styles.listContent }}
          />
        )}
      </View>

      <ProfileSheet
        visible={profileVisible}
        onClose={() => setProfileVisible(false)}
        profile={profileInfo}
        isAgentViewing={isAgent}
        onCall={callContact}
        onWhatsApp={whatsappContact}
        onEmail={emailContact}
      />
    </SafeAreaView>
  );
};

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.primary },
  content: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.xxl },

  /* Header */
  header: {
    paddingHorizontal: SPACE.md + 2,
    paddingTop: Platform.OS === 'android' ? SPACE.lg : SPACE.sm,
    paddingBottom: SPACE.md + 2,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 2,
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerProfile: { flex: 1, flexDirection: 'row', alignItems: 'center', marginHorizontal: SPACE.md },
  headerTitle: { ...TYPE.h3, fontSize: 17, color: '#fff' },
  headerSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: 'rgba(255,255,255,0.72)' },
  headerSubTyping: { color: C.accent, fontStyle: 'italic' },

  /* Avatar */
  avatarImg: { backgroundColor: C.primarySoft },
  avatarFallback: { backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontWeight: '800', color: C.primary },

  /* Banner */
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

  /* Property strip */
  propertyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: SPACE.md,
    marginBottom: SPACE.xs,
    padding: SPACE.sm + 2,
    backgroundColor: C.surface,
    borderRadius: R.md,
  },
  propertyThumb: { width: 54, height: 54, borderRadius: R.sm, backgroundColor: '#DCE4E3' },
  propertyThumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  propertyTitle: { ...TYPE.caption, fontWeight: '700', color: C.ink },
  propertyPrice: { marginTop: 2, fontSize: 14, fontWeight: '800', color: C.primary },
  propertyLocation: { marginTop: 1, fontSize: 12, color: C.muted },

  /* Messages */
  listContent: { paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xs },
  bubbleRight: {
    backgroundColor: C.primary,
    borderRadius: R.lg,
    borderBottomRightRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
    marginVertical: 2,
  },
  bubbleLeft: {
    backgroundColor: C.surface,
    borderRadius: R.lg,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 4,
    paddingVertical: 2,
    marginVertical: 2,
  },
  bubbleFailed: { backgroundColor: C.danger },
  bubbleTextRight: { color: '#fff', fontSize: 15, lineHeight: 21 },
  bubbleTextLeft: { color: C.ink, fontSize: 15, lineHeight: 21 },
  bubbleBottom: { alignItems: 'center', marginRight: 6, marginBottom: 2 },
  timeRight: { color: 'rgba(255,255,255,0.72)', fontSize: 11 },
  timeLeft: { color: C.muted, fontSize: 11 },
  tickRow: { flexDirection: 'row', alignItems: 'center', marginRight: 4, gap: 4 },
  failedText: { fontSize: 11, color: '#fff', fontStyle: 'italic' },

  dayWrap: {
    alignSelf: 'center',
    marginVertical: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: 4,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  dayText: { fontSize: 12, fontWeight: '700', color: C.primary },

  typingWrap: { paddingHorizontal: SPACE.sm + 2, paddingVertical: SPACE.sm - 2, alignItems: 'flex-start' },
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

  /* Quick replies */
  quickRow: { gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm + 2 },
  quickChip: {
    paddingHorizontal: SPACE.md + 2,
    paddingVertical: SPACE.sm + 1,
    borderRadius: R.pill,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.primary,
  },
  quickChipText: { fontSize: 13.5, fontWeight: '600', color: C.primary },
  counter: { textAlign: 'right', paddingRight: SPACE.lg, paddingBottom: SPACE.xs, fontSize: 11.5, color: C.muted },

  /* Input */
  inputToolbar: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    backgroundColor: C.surface,
    paddingVertical: SPACE.sm,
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
  loadingText: { marginTop: SPACE.md, fontSize: 14, color: C.muted },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl + 8,
    paddingVertical: SPACE.xxl + 16,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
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

  /* Profile sheet */
  sheetOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.md,
    paddingBottom: Platform.OS === 'ios' ? SPACE.xxl + 4 : SPACE.lg + 2,
  },
  sheetGrabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.line,
    marginBottom: SPACE.lg,
  },
  sheetProfile: { alignItems: 'center' },
  sheetName: { marginTop: SPACE.md, ...TYPE.h1, fontSize: 20, color: C.ink },
  sheetRole: { marginTop: 2, fontSize: 13, color: C.muted },
  sheetActions: { flexDirection: 'row', gap: SPACE.sm + 2, marginTop: SPACE.lg + 2 },
  sheetPrimary: {
    flex: 1,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    gap: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetPrimaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  sheetSecondary: {
    flex: 1,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    flexDirection: 'row',
    gap: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSecondaryText: { color: C.primary, fontSize: 15, fontWeight: '700' },
  infoList: { marginTop: SPACE.lg + 2, borderRadius: R.md, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md + 2,
    paddingVertical: SPACE.md - 2,
    backgroundColor: C.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.line,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoLabel: { fontSize: 12, color: C.muted, fontWeight: '600' },
  infoValue: { marginTop: 2, fontSize: 14.5, color: C.ink, fontWeight: '600' },
  sheetClose: {
    marginTop: SPACE.lg,
    height: 50,
    borderRadius: R.md,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseText: { fontSize: 14.5, fontWeight: '700', color: C.body },
});

export default ChatRoom;
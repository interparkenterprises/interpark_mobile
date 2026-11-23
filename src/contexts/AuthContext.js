import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { AppState } from 'react-native';

import { API_BASE_URL } from '../config/api';
// Installs the axios interceptors (Bearer token on every call to our API,
// automatic refresh on 401, paywall on HTTP 402). Idempotent.
import '../services/axiosSetup';
import { emitBackendReady } from '../services/sessionEvents';
import { resetPushRegistration } from '../services/pushNotifications';
import {
  fetchMe,
  logoutAccount,
  tokenStore,
  setSessionExpiredHandler,
} from '../services/authApi';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

/* Chat cache is stored per user so one account never sees another's rooms. */
const chatCacheKey = (userId) => `userChatRooms:${userId}`;

/*
|--------------------------------------------------------------------------
| STARTUP TIMEOUTS
|--------------------------------------------------------------------------
|
| The startup spinner stays up until `isLoading` becomes false. These limits
| guarantee that happens even if storage or the server never answers.
|
*/

const STORAGE_TIMEOUT_MS = 4000; // SecureStore can hang on some Android devices
const BOOT_TIMEOUT_MS = 12000; // max wait for GET /api/auth/validate at startup
const HARD_BOOT_LIMIT_MS = 15000; // last resort: drop the spinner no matter what

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const cleanRole = (roleString) => {
  if (!roleString) return null;
  const cleaned = String(roleString).trim().toUpperCase().replace(/[#&\s]+$/, '');
  return cleaned === 'CLIENT' || cleaned === 'AGENT_LANDLORD' ? cleaned : null;
};

/* Rejects after `ms`. The timer is cleared as soon as the promise settles. */
const withTimeout = (promise, ms, label) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

/* Readable one-line description of an axios / network error. */
const describeError = (error) =>
  error?.response
    ? `HTTP ${error.response.status} ${JSON.stringify(error.response.data)}`
    : error?.message || String(error);

const toMillis = (value) => {
  const n = value ? new Date(value).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
};

const sortChatRooms = (rooms) =>
  [...rooms].sort((a, b) => {
    // First priority: unread messages.
    const aUnread = a.unreadCount || 0;
    const bUnread = b.unreadCount || 0;
    if (aUnread !== bUnread) return bUnread - aUnread;

    // Second priority: last message time.
    return (
      toMillis(b.lastMessageTime || b.updatedAt || b.createdAt) -
      toMillis(a.lastMessageTime || a.updatedAt || a.createdAt)
    );
  });

const CACHED_USER_KEY = 'cachedUser';

/*
 * Turns the API user ({ id, username, email, role, isConfirmed, profile }) into the
 * flat shape the screens already use (they read user.phoneNumber, user.agencyName,
 * user.city ... straight off `user`, so existing screens keep working).
 * The id is the backend (Postgres) user id.
 */
const buildUser = (apiUser) => {
  if (!apiUser) return null;
  const { id: _pid, userId: _puid, user: _pu, ...profileFields } = apiUser.profile || {};
  const role = cleanRole(apiUser.role);
  const isAgent = role === 'AGENT_LANDLORD';
  const approved = !isAgent || apiUser.profile?.approvalStatus === 'APPROVED';
  return {
    ...profileFields,
    id: apiUser.id,
    userId: apiUser.id,
    username: apiUser.username || (apiUser.email || '').split('@')[0] || '',
    email: apiUser.email || '',
    avatar: apiUser.avatar || null,
    role,
    isConfirmed: !!apiUser.isConfirmed,
    emailVerified: !!apiUser.isConfirmed,
    isApproved: approved,
    accountStatus: approved ? 'active' : 'pending',
    createdAt: apiUser.createdAt ?? profileFields.createdAt ?? null,
  };
};

// Agents must give phone + ID before they can list; the server stores them at sign-up.
const agentProfileIncomplete = (u) =>
  u?.role === 'AGENT_LANDLORD' && (!u.phoneNumber || !u.nationalIdOrPassport);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [lastRole, setLastRole] = useState(null);

  // True once the signed-in user has been loaded from the backend. Kept (always true
  // while signed in) so screens that wait for it keep working.
  const [isBackendReady, setIsBackendReady] = useState(false);

  // True when an agent still has to provide phone / ID.
  const [needsAgentProfile, setNeedsAgentProfile] = useState(false);
  // null | 'email_not_verified'. The app can show a banner and call resendConfirmation().
  const [syncError, setSyncError] = useState(null);

  // Chat rooms state for preloading and persistent state management.
  const [chatRooms, setChatRooms] = useState([]);
  const [properties, setProperties] = useState({});
  const [unreadCounts, setUnreadCounts] = useState({});
  const [lastMessages, setLastMessages] = useState({});
  const [isLoadingChatRooms, setIsLoadingChatRooms] = useState(false);

  // Guards against a stale async result finishing after the user has
  // signed out (or signed into a different account).
  const authRequestIdRef = useRef(0);
  const userRef = useRef(null);
  userRef.current = user;
  const backendReadyRef = useRef(false);
  backendReadyRef.current = isBackendReady;
  const chatRoomsRef = useRef([]);
  chatRoomsRef.current = chatRooms;
  const preloadInFlightRef = useRef(null); // de-duplicates overlapping chat reloads
  const preloadRerunRef = useRef(null); // a reload requested while another was running

  /*
  |--------------------------------------------------------------------------
  | CHAT STATE
  |--------------------------------------------------------------------------
  */

  const clearChatState = useCallback(() => {
    setChatRooms([]);
    setProperties({});
    setUnreadCounts({});
    setLastMessages({});
    setIsLoadingChatRooms(false);
    preloadRerunRef.current = null;
  }, []);

  /*
   * `requestId` is optional. When provided, every state write is skipped if
   * the user has signed out / switched account since the call started.
   *
   * The loading flag is only raised when there is nothing on screen yet, so
   * background refreshes never flash a spinner.
   */
  const loadChatRooms = useCallback(async (userId, requestId) => {
    const isStale = () => requestId !== undefined && requestId !== authRequestIdRef.current;

    try {
      if (chatRoomsRef.current.length === 0) setIsLoadingChatRooms(true);

      const response = await axios.get(`${API_BASE_URL}/api/chat/rooms/${userId}`, {
        timeout: 10000,
      });

      if (isStale()) return;

      if (response.data && response.data.length > 0) {
        const userChatRooms = response.data;

        const detailedResponse = await axios.post(
          `${API_BASE_URL}/api/chat/detailed-rooms`,
          {
            chatRoomIds: userChatRooms.map((room) => room.id),
            userId: userId.toString(),
          },
          { timeout: 10000 }
        );

        if (isStale()) return;

        if (detailedResponse.data?.success && detailedResponse.data.chatRooms) {
          const detailedRooms = detailedResponse.data.chatRooms;

          setChatRooms(sortChatRooms(detailedRooms));

          const unreadData = {};
          const lastMessageData = {};
          const propertyData = {};

          detailedRooms.forEach((room) => {
            unreadData[room.id] = room.unreadCount || 0;
            if (room.lastMessage) {
              lastMessageData[room.id] = {
                content: room.lastMessage.content,
                timestamp: room.lastMessage.timestamp,
                senderId: room.lastMessage.senderId,
              };
            }
            if (room.property) {
              propertyData[room.propertyId] = room.property.title;
            }
          });

          setUnreadCounts(unreadData);
          setLastMessages(lastMessageData);
          setProperties(propertyData);
        } else {
          // Basic rooms are better than nothing if the detail call said no.
          setChatRooms(sortChatRooms(userChatRooms));
        }
      } else {
        setChatRooms([]);
        setProperties({});
        setUnreadCounts({});
        setLastMessages({});
        await AsyncStorage.removeItem(chatCacheKey(userId));
      }
    } catch (error) {
      console.error('Error preloading chat rooms:', describeError(error));

      if (isStale()) return;

      // Never replace rooms that are already on screen (and already include
      // live updates) with an older cached copy.
      if (chatRoomsRef.current.length > 0) return;

      // Nothing on screen yet: fall back to this user's cached rooms.
      let loadedFromCache = false;
      try {
        const stored = await AsyncStorage.getItem(chatCacheKey(userId));
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed.length > 0 && !isStale()) {
            setChatRooms(parsed);
            loadedFromCache = true;
          }
        }
      } catch (cacheError) {
        console.error('Error loading from cache:', cacheError);
      }

      if (!loadedFromCache && !isStale()) {
        setChatRooms([]);
        setProperties({});
        setUnreadCounts({});
        setLastMessages({});
      }
    } finally {
      if (!isStale()) setIsLoadingChatRooms(false);
    }
  }, []);

  /*
   * Public reload. If one is already running, a single follow-up reload is
   * queued instead of starting an overlapping one, so the list always ends up
   * showing the newest data without hammering the server.
   */
  const preloadChatRooms = useCallback(
    function run(userId, requestId) {
      if (preloadInFlightRef.current) {
        preloadRerunRef.current = { userId, requestId };
        return preloadInFlightRef.current;
      }

      const promise = loadChatRooms(userId, requestId).finally(() => {
        preloadInFlightRef.current = null;
        const again = preloadRerunRef.current;
        preloadRerunRef.current = null;
        if (again && again.requestId === authRequestIdRef.current) {
          run(again.userId, again.requestId);
        }
      });

      preloadInFlightRef.current = promise;
      return promise;
    },
    [loadChatRooms]
  );

  // Persist the latest rooms so they survive a backend outage.
  useEffect(() => {
    const uid = user?.id;
    if (!uid || chatRooms.length === 0) return;
    AsyncStorage.setItem(chatCacheKey(uid), JSON.stringify(chatRooms)).catch((error) =>
      console.error('Error updating stored chat rooms:', error)
    );
  }, [chatRooms, user?.id]);

  /*
  |--------------------------------------------------------------------------
  | SESSION (own backend on DigitalOcean)
  |--------------------------------------------------------------------------
  |
  | Tokens live in SecureStore (services/authApi). The user comes from
  | GET /api/auth/validate. There is no second "sync" step any more: the server
  | creates the user and the Client / Agent row together at registration.
  |
  */

  const clearAuthData = useCallback(async () => {
    try {
      await Promise.all([
        AsyncStorage.removeItem('userToken'),
        AsyncStorage.removeItem('auth_token'),
        AsyncStorage.removeItem('userData'),
        AsyncStorage.removeItem('user'),
        AsyncStorage.removeItem('userId'),
        AsyncStorage.removeItem('userEmail'),
        AsyncStorage.removeItem('username'),
        AsyncStorage.removeItem('userPhoneNumber'),
        AsyncStorage.removeItem(CACHED_USER_KEY),
        // Don't remove lastRole/userRole: they should persist for next login.
      ]);
    } catch (error) {
      console.error('Error clearing auth data:', error);
    }
  }, []);

  const resetLocalSession = useCallback(() => {
    authRequestIdRef.current += 1; // drop any async work still in flight
    resetPushRegistration();
    clearChatState();
    setUser(null);
    setIsAuthenticated(false);
    setIsBackendReady(false);
    setNeedsAgentProfile(false);
    setSyncError(null);
  }, [clearChatState]);

  /*
   * Puts an API user into state. `preload` is false for silent refreshes so the
   * chat list is not reloaded every time the app resumes.
   */
  const applyUser = useCallback(
    async (apiUser, requestId, { preload = true } = {}) => {
      const isStale = () => requestId !== authRequestIdRef.current;
      const nextUser = buildUser(apiUser);
      if (!nextUser || isStale()) return false;

      setUser(nextUser);
      setIsAuthenticated(true);
      setNeedsAgentProfile(agentProfileIncomplete(nextUser));
      setSyncError(nextUser.isConfirmed ? null : 'email_not_verified');

      try {
        const writes = [
          ['userId', String(nextUser.id)],
          ['userEmail', nextUser.email],
          ['username', nextUser.username],
          [CACHED_USER_KEY, JSON.stringify(apiUser)],
        ];
        if (nextUser.role) writes.push(['userRole', nextUser.role], ['lastRole', nextUser.role]);
        await withTimeout(AsyncStorage.multiSet(writes), STORAGE_TIMEOUT_MS, 'persist user');
      } catch (error) {
        console.warn('AuthContext: could not persist user locally:', error);
      }

      if (nextUser.role) setLastRole(nextUser.role);
      if (isStale()) return false;

      const wasReady = backendReadyRef.current;
      setIsBackendReady(true);
      if (!wasReady) emitBackendReady();
      if (preload) preloadChatRooms(nextUser.id, requestId);
      return true;
    },
    [preloadChatRooms]
  );

  /* Call right after loginAccount / registerAccount / googleLoginAccount succeed. */
  const signIn = useCallback(
    async (session) => {
      const requestId = ++authRequestIdRef.current;
      const ok = await applyUser(session?.user, requestId);
      if (requestId === authRequestIdRef.current) setIsLoading(false);
      return ok;
    },
    [applyUser]
  );

  /*
   * Restore the session on app start (and whenever a screen wants a reload).
   *
   * Every await here has a time limit, and `finally` always ends the loading
   * state, so the startup spinner can never stay up forever.
   */
  const checkAuthState = useCallback(async () => {
    const requestId = ++authRequestIdRef.current;
    const isStale = () => requestId !== authRequestIdRef.current;

    try {
      const [access, refresh] = await withTimeout(
        Promise.all([tokenStore.getAccess(), tokenStore.getRefresh()]),
        STORAGE_TIMEOUT_MS,
        'token read'
      );

      if (!access && !refresh) {
        // Guest: nothing to restore.
        if (!isStale()) resetLocalSession();
        return;
      }

      // fetchMe refreshes an expired access token by itself.
      const data = await withTimeout(fetchMe(), BOOT_TIMEOUT_MS, 'fetchMe');
      await applyUser(data.user, requestId);
    } catch (error) {
      if (isStale()) return;
      const status = error?.status ?? error?.response?.status;

      if (status === 401 || status === 403 || status === 404) {
        // The server rejected the session: sign out for real.
        await tokenStore.clear().catch(() => {});
        await clearAuthData();
        resetLocalSession();
      } else {
        // Timeout, offline or server down: open the app with the last known user.
        console.warn('AuthContext: boot fallback ->', error?.message || error);
        try {
          const cached = await withTimeout(
            AsyncStorage.getItem(CACHED_USER_KEY),
            STORAGE_TIMEOUT_MS,
            'cached user read'
          );
          if (cached) await applyUser(JSON.parse(cached), requestId);
        } catch (cacheError) {
          console.warn('AuthContext: could not use cached user:', cacheError);
        }
      }
    } finally {
      if (!isStale()) setIsLoading(false);
    }
  }, [applyUser, clearAuthData, resetLocalSession]);

  useEffect(() => {
    checkAuthState();
  }, [checkAuthState]);

  /*
   * Last-resort safety net: whatever happens above, the startup spinner is
   * dropped after HARD_BOOT_LIMIT_MS. If the server answers later, the user is
   * still applied (the request id is unchanged), so nothing is lost.
   */
  useEffect(() => {
    const t = setTimeout(() => {
      setIsLoading((current) => {
        if (current) console.warn('AuthContext: hard boot limit reached, showing the app');
        return false;
      });
    }, HARD_BOOT_LIMIT_MS);
    return () => clearTimeout(t);
  }, []);

  /* Quietly re-reads the user (for example after the email gets confirmed). */
  const refreshUser = useCallback(async () => {
    if (!userRef.current) return false;
    const requestId = authRequestIdRef.current;
    try {
      const data = await fetchMe();
      return await applyUser(data.user, requestId, { preload: false });
    } catch (error) {
      console.warn('AuthContext: refreshUser failed:', error?.message || error);
      return false;
    }
  }, [applyUser]);

  // Kept under the old names so existing screens keep working.
  const retryBackendSync = refreshUser;
  const verifyAndRetrySync = refreshUser;
  const syncBackendUser = refreshUser;

  // On resume: if the email is still unconfirmed the user may have just confirmed it.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && userRef.current && !userRef.current.isConfirmed) refreshUser();
    });
    return () => sub.remove();
  }, [refreshUser]);

  // The refresh token was rejected (expired, revoked, password reset elsewhere).
  useEffect(() => {
    setSessionExpiredHandler(() => {
      clearAuthData();
      resetLocalSession();
    });
    return () => setSessionExpiredHandler(null);
  }, [clearAuthData, resetLocalSession]);

  /*
  |--------------------------------------------------------------------------
  | LOGOUT
  |--------------------------------------------------------------------------
  */

  const logout = useCallback(async () => {
    const uid = userRef.current?.id;

    try {
      await withTimeout(logoutAccount(), 8000, 'logout'); // revokes the refresh token
    } catch (error) {
      console.warn('Logout: server call failed, signing out locally:', error?.message || error);
    }

    await tokenStore.clear().catch(() => {});
    await clearAuthData();
    if (uid) await AsyncStorage.removeItem(chatCacheKey(uid)).catch(() => {});
    resetLocalSession();
    return true;
  }, [clearAuthData, resetLocalSession]);

  /*
  |--------------------------------------------------------------------------
  | LEGACY login(): pass the session returned by loginAccount()
  |--------------------------------------------------------------------------
  */

  const login = useCallback(
    async (session) => {
      if (session?.user) return signIn(session);
      await checkAuthState();
      return true;
    },
    [signIn, checkAuthState]
  );

  /*
  |--------------------------------------------------------------------------
  | CHAT ROOM ACTIONS (stable references, safe to use in effect dependencies)
  |--------------------------------------------------------------------------
  */

  // Refresh chat rooms (called from ChatList).
  const refreshChatRooms = useCallback(async () => {
    const current = userRef.current;
    const id = current?.id || current?.userId;
    if (id) await preloadChatRooms(id, authRequestIdRef.current);
  }, [preloadChatRooms]);

  const updateChatRoom = useCallback((chatRoomId, updates) => {
    setChatRooms((prevRooms) => {
      const roomIndex = prevRooms.findIndex((room) => room.id === chatRoomId);
      if (roomIndex < 0) return prevRooms;

      const updatedRooms = [...prevRooms];
      updatedRooms[roomIndex] = { ...updatedRooms[roomIndex], ...updates };
      return sortChatRooms(updatedRooms);
    });
  }, []);

  const addChatRoom = useCallback((newRoom) => {
    if (!newRoom?.id) return;
    setChatRooms((prevRooms) =>
      prevRooms.some((room) => room.id === newRoom.id)
        ? prevRooms
        : sortChatRooms([...prevRooms, newRoom])
    );
  }, []);

  const updateUnreadCount = useCallback(
    (chatRoomId, count) => {
      setUnreadCounts((prev) => ({ ...prev, [chatRoomId]: count }));
      updateChatRoom(chatRoomId, { unreadCount: count });
    },
    [updateChatRoom]
  );

  /*
   * `senderId` is stored with the message so the list can tell "You:" from the
   * other person. If the server does not send it, it is left empty rather than
   * keeping the previous sender, which would show the wrong name.
   */
  const updateLastMessage = useCallback(
    (chatRoomId, message, timestamp, senderId = null) => {
      const when = timestamp || new Date().toISOString();

      setLastMessages((prev) => ({
        ...prev,
        [chatRoomId]: { content: message, timestamp: when, senderId },
      }));

      updateChatRoom(chatRoomId, {
        lastMessage: { content: message, timestamp: when, senderId },
        lastMessageTime: when,
      });
    },
    [updateChatRoom]
  );

  const updateProperty = useCallback((propertyId, title) => {
    setProperties((prev) => ({ ...prev, [propertyId]: title }));
  }, []);

  // Chat list updates pushed by the socket.
  const handleChatListUpdate = useCallback(
    (data) => {
      if (!data?.chatRoomId) return;

      const known = chatRoomsRef.current.some((room) => room.id === data.chatRoomId);

      if (typeof data.unreadCount === 'number') {
        updateUnreadCount(data.chatRoomId, data.unreadCount);
      }
      updateLastMessage(
        data.chatRoomId,
        data.lastMessage,
        data.lastMessageTime,
        data.senderId ?? data.lastMessageSenderId ?? null
      );

      // A conversation we have never loaded: fetch the full list so it appears.
      if (!known) refreshChatRooms();
    },
    [updateUnreadCount, updateLastMessage, refreshChatRooms]
  );

  const contextValue = useMemo(
    () => ({
      // User state
      user,
      isAuthenticated,
      isLoading,
      isBackendReady,
      needsAgentProfile,
      syncError,
      lastRole,

      // Chat rooms state
      chatRooms,
      properties,
      unreadCounts,
      lastMessages,
      isLoadingChatRooms,

      // Auth functions
      signIn,
      refreshUser,
      login,
      logout,
      checkAuthState,
      syncBackendUser,
      retryBackendSync,
      verifyAndRetrySync,

      // Chat room functions
      preloadChatRooms,
      refreshChatRooms,
      updateChatRoom,
      addChatRoom,
      updateUnreadCount,
      updateLastMessage,
      updateProperty,
      handleChatListUpdate,
    }),
    [
      user,
      isAuthenticated,
      isLoading,
      isBackendReady,
      needsAgentProfile,
      syncError,
      lastRole,
      chatRooms,
      properties,
      unreadCounts,
      lastMessages,
      isLoadingChatRooms,
      signIn,
      refreshUser,
      login,
      logout,
      checkAuthState,
      syncBackendUser,
      retryBackendSync,
      verifyAndRetrySync,
      preloadChatRooms,
      refreshChatRooms,
      updateChatRoom,
      addChatRoom,
      updateUnreadCount,
      updateLastMessage,
      updateProperty,
      handleChatListUpdate,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
};

export default AuthContext;
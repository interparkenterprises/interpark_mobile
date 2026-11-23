// src/services/socket.js
//
// ONE shared socket for the whole app. Screens attach and remove their own
// listeners with socket.on / socket.off; they never create or disconnect the
// connection. The user registration and joined rooms are remembered here and
// replayed on every (re)connect, so screens do not have to.
//
// Payloads: join_room / leave_room send { chatRoomId }.

import { AppState } from 'react-native';
import { io } from 'socket.io-client';
import { tokenStore, refreshSession, notifySessionExpired } from './authApi';
import { API_BASE_URL } from '../config/api';
import { emitPaywall } from './paywallEvents';

let socket = null;
let registeredUserId = null;
let authRetries = 0;
const MAX_AUTH_RETRIES = 2;
const joinedRooms = new Set();

export function connectSocket() {
  if (socket) return socket;

  socket = io(API_BASE_URL, {
    transports: ['websocket', 'polling'],
    // Re-read on every (re)connect so the newest token is always used.
    auth: async (cb) => {
      try {
        cb({ token: await tokenStore.getAccess() });
      } catch {
        cb({});
      }
    },
    timeout: 8000,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  socket.on('connect', () => {
    authRetries = 0;
    if (registeredUserId) socket.emit('register_user', registeredUserId);
    joinedRooms.forEach((chatRoomId) => socket.emit('join_room', { chatRoomId }));
  });

  // The ONLY place a socket PAYMENT_REQUIRED opens the paywall.
  socket.on('message_error', (err) => {
    if (err?.code === 'PAYMENT_REQUIRED') emitPaywall(err);
  });

  socket.on('connect_error', async (err) => {
    if (__DEV__) console.log('Socket connect error:', err?.message);

    // The server refused the token (usually expired). socket.io does not retry
    // by itself in that case, so refresh the session and connect again.
    if (err?.message !== 'unauthorized' || !socket || socket.active) return;
    if (authRetries >= MAX_AUTH_RETRIES) return;
    authRetries += 1;

    try {
      await refreshSession();
      socket?.connect();
    } catch (refreshError) {
      if (refreshError?.status === 401) await notifySessionExpired();
    }
  });

  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') socket.connect();
  });

  return socket;
}

export const getSocket = () => socket;

export function disconnectSocket() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  registeredUserId = null;
  authRetries = 0;
  joinedRooms.clear();
}

export function registerUser(userId) {
  if (!userId) return;
  registeredUserId = String(userId);
  const s = connectSocket();
  if (s.connected) s.emit('register_user', registeredUserId);
}

export function joinRoom(chatRoomId) {
  if (!chatRoomId) return;
  joinedRooms.add(chatRoomId);
  const s = connectSocket();
  if (s.connected) s.emit('join_room', { chatRoomId });
}

export function leaveRoom(chatRoomId) {
  if (!chatRoomId) return;
  joinedRooms.delete(chatRoomId);
  if (socket?.connected) socket.emit('leave_room', { chatRoomId });
}

// senderId is NOT sent: the server takes it from the verified token.
export const sendSocketMessage = (chatRoomId, content) => {
  const s = socket;
  if (!s?.connected) return false;
  s.emit('send_message', { chatRoomId, content });
  return true;
};

// Reconnect promptly when the app returns to the foreground.
AppState.addEventListener('change', (state) => {
  if (state === 'active' && socket && !socket.connected) socket.connect();
});
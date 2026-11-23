

import axios from 'axios';
import { API_BASE_URL } from '../config/api';

const URL = `${API_BASE_URL}/api/follows/updates`;
const TIMEOUT_MS = 15000;

let snap = { userId: null, unread: 0 };
const listeners = new Set();

const publish = (next) => {
  snap = { ...snap, ...next };
  listeners.forEach((listener) => listener());
};

export const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getSnapshot = () => snap;


export const bindUser = (userId) => {
  if (snap.userId !== userId) publish({ userId, unread: 0 });
};

export const setUnread = (count) => publish({ unread: Math.max(0, Number(count) || 0) });

export const refreshUnread = async () => {
  const userId = snap.userId;
  if (!userId) return;
  try {
    const { data } = await axios.get(`${URL}/unread-count`, { timeout: TIMEOUT_MS });
    if (snap.userId === userId) setUnread(data?.unreadCount);
  } catch (err) {
    console.warn('Could not refresh follow updates count:', err?.message || err);
  }
};

export const fetchUpdates = async ({ cursor, limit = 30 } = {}) => {
  const { data } = await axios.get(URL, {
    params: { limit, ...(cursor ? { cursor } : {}) },
    timeout: TIMEOUT_MS,
  });
  if (typeof data?.unreadCount === 'number') setUnread(data.unreadCount);
  return {
    updates: Array.isArray(data?.updates) ? data.updates : [],
    nextCursor: data?.nextCursor || null,
  };
};

/* Marks the given entries (or, with no ids, everything) as read. */
export const markUpdatesRead = async (ids) => {
  const { data } = await axios.post(
    `${URL}/read`,
    Array.isArray(ids) ? { ids } : {},
    { timeout: TIMEOUT_MS }
  );
  if (typeof data?.unreadCount === 'number') setUnread(data.unreadCount);
  return data;
};
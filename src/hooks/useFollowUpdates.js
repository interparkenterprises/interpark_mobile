// src/hooks/useFollowUpdates.js
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  bindUser,
  getSnapshot,
  refreshUnread,
  subscribe,
} from '../services/followUpdatesStore';

const REFRESH_INTERVAL_MS = 60000;

/*
 * Unread count for the bell badge. Refreshes whenever the screen gains focus
 * and once a minute while it stays focused. Pass null for users without
 * follows (agents, landlords) and nothing is requested.
 */
export function useFollowUnread(userId) {
  const uid = userId ? String(userId) : null;
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    bindUser(uid);
  }, [uid]);

  useFocusEffect(
    useCallback(() => {
      if (!uid) return undefined;
      bindUser(uid);
      refreshUnread();
      const timer = setInterval(refreshUnread, REFRESH_INTERVAL_MS);
      return () => clearInterval(timer);
    }, [uid])
  );

  return { unread: snap.userId === uid ? snap.unread : 0 };
}
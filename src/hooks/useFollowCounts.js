// src/hooks/useFollowCounts.js
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import axios from 'axios';
import { API_BASE_URL } from '../config/api';
import { tokenStore } from '../services/authApi';
import { getSnapshot, loadFollows, subscribe } from '../services/followsStore';

export default function useFollowCounts(userId) {
  const uid = userId ? String(userId) : null;
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [followers, setFollowers] = useState(0);
  const [error, setError] = useState(false);

  // Make sure the shared store has this user's follows loaded.
  useEffect(() => {
    loadFollows(uid);
  }, [uid]);

  const loadFollowers = useCallback(async () => {
    if (!uid) return;
    try {
      const token = await tokenStore.getAccess();
      const { data } = await axios.get(`${API_BASE_URL}/api/follows/followers`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        timeout: 20000,
      });
      setFollowers(Number(data?.followerCount ?? data?.followers?.length ?? 0));
      setError(false);
    } catch (err) {
      // Keep the last good number instead of dropping to 0.
      console.warn('Followers count failed:', err?.response?.status, err?.response?.data || err?.message);
      setError(true);
    }
  }, [uid]);

  useFocusEffect(
    useCallback(() => {
      loadFollowers();
    }, [loadFollowers])
  );

  const mine = snap.userId === uid;

  return {
    followers,
    following: mine ? snap.ids.size : 0, // live, from the same store the Follow buttons use
    loaded: mine && snap.loaded,
    error,
    reload: loadFollowers,
  };
}
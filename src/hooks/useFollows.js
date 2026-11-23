// src/hooks/useFollows.js
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { getSnapshot, loadFollows, setFollowing, subscribe } from '../services/followsStore';

export default function useFollows(userId) {
  const uid = userId ? String(userId) : null;
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    loadFollows(uid);
  }, [uid]);

  const mine = snap.userId === uid;

  const isFollowing = useCallback(
    (agentId) => mine && !!agentId && snap.ids.has(String(agentId)),
    [mine, snap]
  );
  const isBusy = useCallback(
    (agentId) => mine && !!agentId && snap.busy.has(String(agentId)),
    [mine, snap]
  );
  const follow = useCallback((agentId) => setFollowing(agentId, true), []);
  const unfollow = useCallback((agentId) => setFollowing(agentId, false), []);

  return { isFollowing, isBusy, follow, unfollow, loaded: mine && snap.loaded };
}
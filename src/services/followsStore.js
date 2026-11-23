// src/services/followsStore.js
//
// Single source of truth for "who does the signed-in user follow".
// Follow buttons, the Following counts and both dashboards all read from here,
// so a change made anywhere shows up everywhere at once.

import axios from 'axios';
import { API_BASE_URL } from '../config/api';

const URL = `${API_BASE_URL}/api/follows`;

// Replaced (never mutated) on every change so React can detect it.
let snap = { userId: null, ids: new Set(), busy: new Set(), loaded: false };
const listeners = new Set();
let loadingFor = null;

const update = (next) => {
  snap = { ...snap, ...next };
  listeners.forEach((l) => l());
};

export const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getSnapshot = () => snap;

/* Loads the follows for a user once. Passing null (signed out) clears the store. */
export const loadFollows = async (userId) => {
  if (!userId) {
    if (snap.userId !== null) update({ userId: null, ids: new Set(), busy: new Set(), loaded: false });
    return;
  }
  if (snap.userId === userId && (snap.loaded || loadingFor === userId)) return;

  if (snap.userId !== userId) update({ userId, ids: new Set(), busy: new Set(), loaded: false });

  loadingFor = userId;
  try {
    const { data } = await axios.get(URL, { timeout: 15000 });
    if (snap.userId !== userId) return; // signed out / switched meanwhile
    const ids = new Set((data?.follows || []).map((f) => String(f.agentId)));
    update({ ids, loaded: true });
  } catch (err) {
    console.warn('Could not load follows:', err?.message || err);
  } finally {
    if (loadingFor === userId) loadingFor = null;
  }
};

/*
 * Re-syncs from the server (pull to refresh, screen focus, changes made on
 * another device). It never overwrites a follow that is still in flight.
 */
export const refreshFollows = async () => {
  const userId = snap.userId;
  if (!userId || snap.busy.size > 0) return;
  try {
    const { data } = await axios.get(URL, { timeout: 15000 });
    if (snap.userId !== userId || snap.busy.size > 0) return;
    update({ ids: new Set((data?.follows || []).map((f) => String(f.agentId))), loaded: true });
  } catch (err) {
    console.warn('Could not refresh follows:', err?.message || err);
  }
};

/* Optimistic follow / unfollow with rollback. Resolves to { ok, error? }. */
export const setFollowing = async (agentId, follow) => {
  const id = String(agentId || '');
  const userId = snap.userId;
  if (!id || !userId || snap.busy.has(id)) return { ok: false };

  const ids = new Set(snap.ids);
  if (follow) ids.add(id);
  else ids.delete(id);
  update({ ids, busy: new Set(snap.busy).add(id) });

  try {
    if (follow) await axios.post(URL, { agentId: id }, { timeout: 15000 });
    else await axios.delete(`${URL}/${encodeURIComponent(id)}`, { timeout: 15000 });
    return { ok: true };
  } catch (err) {
    if (snap.userId === userId) {
      const back = new Set(snap.ids);
      if (follow) back.delete(id);
      else back.add(id);
      update({ ids: back });
    }
    return { ok: false, error: err?.response?.data?.error || 'Could not update. Try again.' };
  } finally {
    if (snap.userId === userId) {
      const busy = new Set(snap.busy);
      busy.delete(id);
      update({ busy });
    }
  }
};
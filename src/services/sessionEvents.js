// src/services/sessionEvents.js
// Lets AuthContext tell other layers (e.g. SubscriptionContext) that the
// backend Client / Agent record now exists, so their API calls will succeed.

const listeners = new Set();

export const onBackendReady = (fn) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const emitBackendReady = () => {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.warn('Backend-ready listener failed:', err?.message || err);
    }
  });
};
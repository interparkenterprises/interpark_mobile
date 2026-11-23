// src/services/paywallEvents.js
// Tiny event bus so API/socket code can open the paywall from anywhere.
const listeners = new Set();

export const onPaywall = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const emitPaywall = (payload) => {
  listeners.forEach((fn) => fn(payload));
};
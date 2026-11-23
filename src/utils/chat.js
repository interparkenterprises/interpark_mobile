// src/utils/chat.js
// Pure helpers and constants shared by ChatList and ChatRoom.

export const AGENT_ROLES = ['AGENT_LANDLORD', 'AGENT', 'LANDLORD'];

export const CHAT = {
  PAGE_SIZE: 30,
  SEND_TIMEOUT_MS: 8000,
  REST_TIMEOUT_MS: 15000,
  TYPING_IDLE_MS: 1500,
  MAX_MESSAGE_LENGTH: 1000,
};

/* Fixed English messages, so server or device language never leaks into alerts. */
export const TEXT = {
  loadFailed: 'We could not load the messages. Check your connection and try again.',
  loadEarlierFailed: 'We could not load earlier messages. Please try again.',
  sendFailed: 'Your message was not sent. Tap the message to try again.',
  rateLimited: 'You are sending messages too fast. Please wait a moment and try again.',
  noPhone: 'This contact has not added a phone number.',
};

export const QUICK_REPLIES = {
  client: [
    'Is this property still available?',
    'Can I schedule a viewing?',
    'Is the price negotiable?',
    'What is included in the rent?',
  ],
  owner: [
    'Thanks for your interest!',
    'When would you like to view it?',
    "I'll share more details shortly.",
    'Yes, it is still available.',
  ],
};

const CURRENCY_SYMBOLS = { USD: '$', KES: 'KSh', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$' };

export const safeText = (v) => (v === null || v === undefined ? '' : String(v));

/* ---------- Who is who ---------- */

/*
 * A chat room has exactly two seats: the owner side (the agent or landlord
 * who listed the property) and the client. The seat is decided by the room,
 * never by the account role, so an agent who enquires about someone else's
 * property is treated as a client in that room.
 */
export const resolveSide = ({ myId, clientId, ownerId, role }) => {
  const me = safeText(myId);
  if (me && me === safeText(clientId)) return 'client';
  if (me && me === safeText(ownerId)) return 'owner';
  // Room details not known yet: fall back to the account role.
  return AGENT_ROLES.includes(safeText(role).toUpperCase()) ? 'owner' : 'client';
};

export const roleLabelFor = (role, fallback) => {
  switch (safeText(role).toUpperCase()) {
    case 'AGENT':
      return 'Agent';
    case 'LANDLORD':
      return 'Landlord';
    case 'AGENT_LANDLORD':
      return 'Agent / Landlord';
    case 'CLIENT':
      return 'Client';
    default:
      return fallback;
  }
};

/*
 * Accepts several response shapes ({ profile: { user } }, { client }, { user },
 * or a flat object) and reduces them to one object.
 */
export const normalizeProfile = (data) => {
  const p = data?.profile ?? data?.client ?? data?.agent ?? data?.data ?? data ?? {};
  const u = p.user ?? p;
  return {
    id: safeText(u.id ?? u._id ?? p.id ?? p._id),
    name: safeText(u.username || u.fullName || u.name || p.username || p.fullName || p.name),
    avatar: u.avatar || p.avatar || null,
    phone: safeText(p.phoneNumber || p.phone || u.phoneNumber || u.phone || u.mobile || p.mobile),
    email: safeText(u.email || p.email),
    role: safeText(u.role || p.role),
    agentNumber: safeText(p.agentNumber || u.agentNumber),
  };
};

/* ---------- Read receipts ---------- */

/*
 * When the OTHER person last opened this chat, in milliseconds (0 = unknown).
 * A message of mine is "seen" when it is not newer than this time.
 * `side` is who I am in the room: 'owner' or 'client'.
 */
export const otherReadAtMs = (room, side) => {
  const raw = side === 'owner' ? room?.lastReadByClient : room?.lastReadByAgent;
  const n = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
};

/* ---------- Messages ---------- */

export const toGifted = (m) => ({
  _id: m.id,
  text: m.content,
  createdAt: new Date(m.timestamp),
  user: { _id: m.senderId },
  sent: true,
});

/*
 * Merges server messages into the list (newest first) without duplicates.
 * Messages still pending or failed on this device are kept, and are dropped
 * as soon as the server copy of the same text arrives, so a late echo never
 * shows the same message twice.
 */
export const mergeMessages = (prev, incoming, myId) => {
  const map = new Map();
  const unsent = [];
  prev.forEach((m) => (m.pending || m.failed ? unsent.push(m) : map.set(m._id, m)));

  incoming.forEach((m) => {
    if (!map.has(m._id) && safeText(m.user?._id) === safeText(myId)) {
      // unsent is newest-first, so scan from the end to match the oldest first.
      for (let i = unsent.length - 1; i >= 0; i -= 1) {
        const close = m.createdAt.getTime() >= unsent[i].createdAt.getTime() - 60000;
        if (close && unsent[i].text === m.text) {
          unsent.splice(i, 1);
          break;
        }
      }
    }
    map.set(m._id, m);
  });

  return [...map.values(), ...unsent].sort((a, b) => b.createdAt - a.createdAt);
};

/* ---------- Formatting (always English, whatever the phone language is) ---------- */

export const formatMoney = (amount, currency) => {
  const code = safeText(currency).trim().toUpperCase() || 'KES';
  const normalized = code === 'KSH' ? 'KES' : code;
  const symbol = CURRENCY_SYMBOLS[normalized] || normalized;
  const n = Number(String(amount ?? '').replace(/[^0-9.]/g, '')) || 0;
  return `${symbol} ${Math.round(n).toLocaleString('en-US')}`;
};

export const firstImage = (property) => {
  const img = Array.isArray(property?.images) ? property.images[0] : null;
  if (!img) return null;
  const v = typeof img === 'string' ? img : img.url || img.downloadUrl || img.downloadURL || '';
  return /^https?:\/\//i.test(v) ? v : null;
};

export const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export const dayLabel = (d) => {
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return 'Today';
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday';
  try {
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return d.toDateString();
  }
};

export const formatTimestamp = (timestamp) => {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const minutes = Math.floor((now - date) / 60000);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m`;

  try {
    if (now.toDateString() === date.toDateString()) {
      return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (yesterday.toDateString() === date.toDateString()) return 'Yesterday';
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch {
    return date.toDateString();
  }
};
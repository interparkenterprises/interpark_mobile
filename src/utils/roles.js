// src/utils/roles.js

export const UPLOAD_ROLES = ['AGENT_LANDLORD', 'AGENT', 'LANDLORD'];

export const isSubscriptionExempt = (user) =>
  UPLOAD_ROLES.includes(String(user?.role || '').toUpperCase());

const norm = (v) =>
  String(v ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

/**
 * Single source of truth for "who is this user?".
 * Returns exactly one of: 'CLIENT' | 'AGENT' | 'LANDLORD'
 *
 *  role        -> CLIENT / AGENT / LANDLORD / AGENT_LANDLORD (sign-up saves
 *                 agents AND landlords as AGENT_LANDLORD)
 *  accountType -> AGENT / LANDLORD (this is what splits AGENT_LANDLORD)
 *
 * `fallbackAccountType` lets a screen pass the backend's accountType when the
 * Firestore user document does not have one yet.
 */
export const getAccountKind = (user, fallbackAccountType) => {
  const role = norm(user?.role);
  const type = norm(user?.accountType || fallbackAccountType);

  if (role === 'CLIENT' || role === 'TENANT') return 'CLIENT';
  if (role === 'LANDLORD' || type === 'LANDLORD') return 'LANDLORD';
  if (role === 'AGENT' || type === 'AGENT') return 'AGENT';
  if (UPLOAD_ROLES.includes(role)) return 'AGENT'; // AGENT_LANDLORD with no accountType saved
  return 'CLIENT';
};

export const canUploadProperties = (user) => getAccountKind(user) !== 'CLIENT';
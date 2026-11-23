// src/hooks/useContactGate.js
//
// ONE place that decides whether a user may contact an agent, and performs
// the contact. Chat, Call and WhatsApp on every screen go through it, so the
// rules cannot drift apart.
//
//   needsSubscription  true for everyone except agents / landlords. It FAILS
//                      CLOSED: a missing or unrecognised role is gated too.
//   canViewContact     true when the agent's phone number may be shown.
//   requireAccess()    resolves true if the user may proceed. For an unpaid
//                      client it opens the payment screen and waits: if they
//                      pay, it resolves true and the action continues.
//   call(phone)        gate -> tel:
//   whatsapp(phone,m)  gate -> wa.me
//
// call / whatsapp ignore extra taps while a previous one is still waiting
// (e.g. while the payment screen is open).

import { useCallback, useRef } from 'react';
import { Alert, Linking } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';

const STAFF_ROLES = ['AGENT_LANDLORD', 'AGENT', 'LANDLORD'];
const DEFAULT_NO_PHONE = 'This contact has not added a phone number.';

const dialNumber = (raw) => String(raw ?? '').replace(/[^0-9+]/g, '');

// wa.me needs international digits with no '+'. Local Kenyan numbers
// (07xx / 01xx) are given the 254 country code.
const whatsappNumber = (raw) => {
  let digits = String(raw ?? '').replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 10) digits = `254${digits.slice(1)}`;
  return digits;
};

const looksLikePhone = (digits) => digits.replace(/[^0-9]/g, '').length >= 7;

export function useContactGate() {
  const { user } = useAuth();
  const { ensureAccess, access } = useSubscription();

  const role = String(user?.role ?? '').trim().toUpperCase();
  const isStaff = STAFF_ROLES.includes(role);

  const needsSubscription = !isStaff;
  const canViewContact = isStaff || access?.allowed === true;

  const busyRef = useRef(false);

  const requireAccess = useCallback(async () => {
    if (!needsSubscription) return true;
    return ensureAccess();
  }, [needsSubscription, ensureAccess]);

  const run = useCallback(
    async ({ valid, noPhoneMessage, url, failMessage }) => {
      if (busyRef.current) return false;
      busyRef.current = true;
      try {
        if (!valid) {
          Alert.alert('No phone number', noPhoneMessage || DEFAULT_NO_PHONE);
          return false;
        }
        if (!(await requireAccess())) return false;

        try {
          await Linking.openURL(url());
          return true;
        } catch {
          Alert.alert('Unable to open', failMessage);
          return false;
        }
      } finally {
        busyRef.current = false;
      }
    },
    [requireAccess]
  );

  const call = useCallback(
    (rawPhone, options = {}) => {
      const phone = dialNumber(rawPhone);
      return run({
        valid: looksLikePhone(phone),
        noPhoneMessage: options.noPhoneMessage,
        url: () => `tel:${phone}`,
        failMessage: 'Phone calls are not supported on this device.',
      });
    },
    [run]
  );

  const whatsapp = useCallback(
    (rawPhone, message = '', options = {}) => {
      const digits = whatsappNumber(rawPhone);
      return run({
        valid: looksLikePhone(digits),
        noPhoneMessage: options.noPhoneMessage,
        url: () =>
          `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`,
        failMessage: 'WhatsApp is not available on this device.',
      });
    },
    [run]
  );

  return { needsSubscription, canViewContact, requireAccess, call, whatsapp };
}

export default useContactGate;
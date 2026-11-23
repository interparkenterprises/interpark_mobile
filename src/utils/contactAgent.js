// src/utils/contactAgent.js
//
// One place for "Call" and "WhatsApp". Use it from ANY screen with a contact
// button (PropertyDetails, MapPlace, ...), so the paywall rule is identical:
//
//   const { ensureAccess } = useSubscription();
//   await contactAgent({ channel: 'call', phone, title, ensureAccess });
//
// Pass ensureAccess only for clients. Agents and landlords are never gated.

import { Alert, Linking } from 'react-native';

export const cleanPhone = (value) => String(value || '').replace(/[^0-9+]/g, '');

export async function contactAgent({ channel, phone, title, ensureAccess }) {
  // Subscription gate: opens the paywall if needed, resolves false if declined.
  if (typeof ensureAccess === 'function' && !(await ensureAccess())) return false;

  const number = cleanPhone(phone);
  if (!number) {
    Alert.alert(
      'No phone number',
      'The agent has not added a phone number for this listing. You can still send them a message using Chat.'
    );
    return false;
  }

  const url =
    channel === 'whatsapp'
      ? `https://wa.me/${number.replace('+', '')}?text=${encodeURIComponent(
          `Hi, I'm interested in "${title || 'your property'}" on Interpark.`
        )}`
      : `tel:${number}`;

  try {
    await Linking.openURL(url);
    return true;
  } catch {
    Alert.alert('Unable to open', 'Could not start this action on your device.');
    return false;
  }
}
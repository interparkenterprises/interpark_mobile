// src/components/ContactAgentBar.js
//
// Chat / Call / WhatsApp / SMS / Email. Every button goes through ensureAccess():
// no active subscription -> the paywall opens and the action does NOT run.
//
// Usage:
//   <ContactAgentBar property={property} agent={agent} navigation={navigation} />
//
// `agent` needs: id, phone, email.  `property` needs: id, title.

import React, { useCallback } from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSubscription } from '../contexts/SubscriptionContext';

const C = { primary: '#1B7089', primarySoft: '#E3F1F4', muted: '#8AA3AB' };

export default function ContactAgentBar({ property, agent, navigation }) {
  const { ensureAccess } = useSubscription();

  const gated = useCallback(
    (action) => async () => {
      const ok = await ensureAccess();
      if (!ok) return; // paywall opened / user not signed in / user dismissed
      action();
    },
    [ensureAccess]
  );

  const open = (url) =>
    Linking.openURL(url).catch(() =>
      Alert.alert('Unable to open', 'This action is not available on your device.')
    );

  const phone = String(agent?.phone || '').trim();
  const email = String(agent?.email || '').trim();
  const waNumber = phone.replace(/[^0-9]/g, '');
  const title = property?.title || 'your property';

  const actions = [
    {
      key: 'chat',
      icon: 'chatbubble-ellipses-outline',
      label: 'Chat',
      enabled: !!agent?.id,
      run: () =>
        navigation.navigate('ChatRooms', {
          agentLandlordId: agent?.id,
          propertyId: property?.id,
        }),
    },
    { key: 'call', icon: 'call-outline', label: 'Call', enabled: !!phone, run: () => open(`tel:${phone}`) },
    {
      key: 'whatsapp',
      icon: 'logo-whatsapp',
      label: 'WhatsApp',
      enabled: !!waNumber,
      run: () =>
        open(
          `https://wa.me/${waNumber}?text=${encodeURIComponent(
            `Hi, I'm interested in ${title} on Interpark.`
          )}`
        ),
    },
    { key: 'sms', icon: 'chatbox-outline', label: 'SMS', enabled: !!phone, run: () => open(`sms:${phone}`) },
    {
      key: 'email',
      icon: 'mail-outline',
      label: 'Email',
      enabled: !!email,
      run: () => open(`mailto:${email}?subject=${encodeURIComponent(`Enquiry: ${title}`)}`),
    },
  ];

  return (
    <View style={styles.row}>
      {actions.map((a) => (
        <TouchableOpacity
          key={a.key}
          style={[styles.btn, !a.enabled && styles.btnDisabled]}
          onPress={gated(a.run)}
          disabled={!a.enabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          accessibilityState={{ disabled: !a.enabled }}
        >
          <Ionicons name={a.icon} size={22} color={a.enabled ? C.primary : C.muted} />
          <Text style={[styles.label, !a.enabled && { color: C.muted }]}>{a.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12 },
  btn: {
    flex: 1,
    marginHorizontal: 4,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: C.primarySoft,
  },
  btnDisabled: { opacity: 0.5 },
  label: { marginTop: 4, fontSize: 12, fontWeight: '600', color: C.primary },
});
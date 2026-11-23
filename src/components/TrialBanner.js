// src/components/TrialBanner.js
import React from 'react';
import { Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSubscription } from '../contexts/SubscriptionContext';

// Put at the top of your home/property list screen.
export default function TrialBanner() {
  const { access, openPaywall } = useSubscription();
  if (!access) return null;

  if (access.reason === 'free_trial') {
    return (
      <TouchableOpacity style={styles.banner} onPress={openPaywall}>
        <Text style={styles.text}>
          {access.daysRemaining} day(s) of free access left. Tap to see plans.
        </Text>
      </TouchableOpacity>
    );
  }

  if (!access.allowed) {
    return (
      <TouchableOpacity style={[styles.banner, styles.expired]} onPress={openPaywall}>
        <Text style={styles.text}>Free access ended. Subscribe to contact agents.</Text>
      </TouchableOpacity>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  banner: { backgroundColor: '#005478', padding: 10, alignItems: 'center' },
  expired: { backgroundColor: '#c0392b' },
  text: { color: '#fff', fontWeight: '600' },
});
// src/screens/CompleteAgentProfile.js
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import axios from 'axios';

import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';

const C = {
  primary: '#1B7089',
  bg: '#FBFEFE',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#8AA3AB',
  line: '#EAF2F3',
  danger: '#B42318',
};

export default function CompleteAgentProfile() {
  const insets = useSafeAreaInsets();
  const { user, syncBackendUser, logout } = useAuth();

  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || user?.phone || '');
  const [nationalIdOrPassport, setNationalId] = useState(user?.nationalIdOrPassport || '');
  const [agentNumber, setAgentNumber] = useState(user?.agentNumber || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = useCallback(async () => {
    const phone = phoneNumber.trim();
    const nid = nationalIdOrPassport.trim();
    const agentNo = agentNumber.trim();

    if (!phone || !nid || !agentNo) {
      setError('Please fill in all three fields.');
      return;
    }
    if (!user?.id) {
      setError('You are signed out. Please log in again.');
      return;
    }

    setError('');
    setSaving(true);
    try {
      // Save to the backend. The axios interceptors add the session token.
      await axios.put(`${API_BASE_URL}/api/auth/agent-profile/${user.id}`, {
        phoneNumber: phone,
        nationalIdOrPassport: nid,
        agentNumber: agentNo,
      });

      // Reload the user. Once the profile is complete the navigator
      // switches to the dashboard by itself.
      const ok = await syncBackendUser();
      if (!ok) {
        setError('Saved, but we could not reach the server. Please try again.');
      }
    } catch (e) {
      console.error('CompleteAgentProfile: save failed', e?.response?.data || e?.message || e);
      setError(
        e?.response?.data?.error || e?.message || 'Could not save your details. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  }, [phoneNumber, nationalIdOrPassport, agentNumber, syncBackendUser, user?.id]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Complete your agent profile</Text>
        <Text style={styles.subtitle}>
          We need a few details before you can list properties and chat with clients.
        </Text>

        <Text style={styles.label}>Phone number</Text>
        <TextInput
          style={styles.input}
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          placeholder="0712 345 678"
          placeholderTextColor={C.muted}
          keyboardType="phone-pad"
          editable={!saving}
        />

        <Text style={styles.label}>National ID or passport number</Text>
        <TextInput
          style={styles.input}
          value={nationalIdOrPassport}
          onChangeText={setNationalId}
          placeholder="ID / passport"
          placeholderTextColor={C.muted}
          autoCapitalize="characters"
          editable={!saving}
        />

        <Text style={styles.label}>Agent number</Text>
        <TextInput
          style={styles.input}
          value={agentNumber}
          onChangeText={setAgentNumber}
          placeholder="Your agent number"
          placeholderTextColor={C.muted}
          autoCapitalize="characters"
          editable={!saving}
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TouchableOpacity
          style={[styles.button, saving && styles.buttonDisabled]}
          onPress={save}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Save and continue"
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Save and continue</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.link}
          onPress={() =>
            Alert.alert('Log out', 'Do you want to log out?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Log out', style: 'destructive', onPress: logout },
            ])
          }
          accessibilityRole="button"
        >
          <Text style={styles.linkText}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { paddingHorizontal: 24 },
  title: { fontSize: 22, fontWeight: '800', color: C.ink },
  subtitle: { marginTop: 8, fontSize: 14.5, lineHeight: 21, color: C.body },
  label: { marginTop: 20, marginBottom: 8, fontSize: 13.5, fontWeight: '700', color: C.ink },
  input: {
    height: 50,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15.5,
    color: C.ink,
    backgroundColor: '#fff',
  },
  error: { marginTop: 14, fontSize: 13.5, fontWeight: '600', color: C.danger },
  button: {
    marginTop: 26,
    height: 50,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  link: { marginTop: 18, alignItems: 'center', padding: 8 },
  linkText: { color: C.body, fontSize: 14.5, fontWeight: '600' },
});
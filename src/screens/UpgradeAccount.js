// src/screens/UpgradeAccount.js
// Lets an already-registered client (house hunter) register as an Agent or
// Landlord WITHOUT logging out or creating a new account. The form mirrors the
// agent/landlord flow of Register.js (same design tokens, cards and fields),
// but it sends an upgrade request for the signed-in user instead of creating
// a new session.

import React, { useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { authedRequest } from '../components/ProfileKit';

/* ------------------------------------------------------------------ */
/* DESIGN TOKENS (same as Register.js)                                 */
/* ------------------------------------------------------------------ */

const C = {
  primary: '#1B7089',
  primaryDark: '#0A3634',
  primarySoft: '#E3F0EE',
  accent: '#C8912B',
  accentSoft: '#FBF1DC',
  bg: '#F4F6F6',
  surface: '#FFFFFF',
  ink: '#10201F',
  body: '#3F5150',
  muted: '#7A8B8A',
  line: '#E1E7E6',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#1E8E5A',
};

const R = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 };

const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0A1918',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
  },
  android: { elevation: 4 },
});

/* ------------------------------------------------------------------ */
/* CONFIG                                                              */
/* ------------------------------------------------------------------ */

const ACCOUNT_TYPES = [
  { key: 'AGENT', label: 'Agent', icon: 'briefcase-outline' },
  { key: 'LANDLORD', label: 'Landlord', icon: 'home-outline' },
];

const TERMS_URL = 'https://interparkenterprises.co.ke/terms-and-conditions/';
const PRIVACY_URL = 'https://interparkenterprises.co.ke/privacy-policy/';

/*
 * Upgrade endpoint on the DigitalOcean backend. The server identifies the
 * caller from the access token (Authorization: Bearer ...), so no user id is
 * needed in the URL. It keeps the SAME user row (same id, email, username,
 * saved homes, chats) and only flips the role to AGENT_LANDLORD plus saves
 * the agent/landlord profile.
 *
 * Route to add on the backend: PUT /api/auth/upgrade-to-agent
 * (see upgrade-to-agent.route.js). If your backend uses a different path,
 * change only this constant.
 */
const UPGRADE_ENDPOINT = `${API_BASE_URL}/api/auth/upgrade-to-agent`;

/* ------------------------------------------------------------------ */
/* HELPERS                                                             */
/* ------------------------------------------------------------------ */

const normalizePhone = (v) => v.replace(/[\s\-()]/g, '');
const validatePhone = (v) => /^\+?[0-9]{7,15}$/.test(normalizePhone(v));

/* Axios keeps the HTTP status on error.response, not on the error itself. */
const getUpgradeErrorMessage = (error) => {
  const status = error?.response?.status;

  if (status === 429) {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  if (status === 404) {
    return 'The upgrade service is not available yet. Please try again later or contact support.';
  }
  if (status === 409) {
    return (
      error?.response?.data?.error || 'This account is already an agent or landlord account.'
    );
  }
  if (status === 401 || status === 403) {
    return 'Your session has expired. Please sign in again and retry.';
  }

  return error?.response?.data?.error || error?.message || 'Upgrade failed. Please try again.';
};

/* ------------------------------------------------------------------ */
/* UI PIECES (same look as Register.js)                                */
/* ------------------------------------------------------------------ */

const Card = ({ icon, title, hint, children }) => (
  <View style={[styles.card, SHADOW]}>
    <View style={styles.cardHeader}>
      <View style={styles.cardIcon}>
        <Ionicons name={icon} size={18} color={C.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{title}</Text>
        {hint ? <Text style={styles.cardHint}>{hint}</Text> : null}
      </View>
    </View>
    {children}
  </View>
);

const Field = ({ label, icon, required, optional, error, help, right, style, ...inputProps }) => (
  <View style={[styles.field, style]}>
    <Text style={styles.label}>
      {label}
      {required ? <Text style={styles.required}> *</Text> : null}
      {optional ? <Text style={styles.optional}>  (optional)</Text> : null}
    </Text>
    <View style={[styles.inputBox, !!error && styles.inputError]}>
      <Ionicons name={icon} size={18} color={error ? C.danger : C.muted} />
      <TextInput
        placeholderTextColor={C.muted}
        style={styles.inputText}
        autoCorrect={false}
        {...inputProps}
      />
      {right}
    </View>
    {error ? (
      <Text style={styles.errorText}>{error}</Text>
    ) : help ? (
      <Text style={styles.fieldHelp}>{help}</Text>
    ) : null}
  </View>
);

/* ------------------------------------------------------------------ */
/* MAIN SCREEN                                                         */
/* ------------------------------------------------------------------ */

export default function UpgradeAccount({ navigation }) {
  const insets = useSafeAreaInsets();
  // The signed-in hunter. We keep this account and only add the new role.
  const { user, checkAuthState } = useAuth();

  const [accountType, setAccountType] = useState('AGENT');
  const [fullName, setFullName] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [agentNumber, setAgentNumber] = useState('');
  const [city, setCity] = useState('');
  const [isTermsChecked, setTermsChecked] = useState(false);
  const [loading, setLoading] = useState(false);

  /* ---------- Validation (same rules as the Register agent flow) ---------- */

  const fail = (title, message) => {
    Alert.alert(title, message);
    return false;
  };

  const validateInputs = () => {
    if (!user?.id) {
      return fail('Session expired', 'Please sign in again to upgrade your account.');
    }
    if (fullName.trim().length < 2) return fail('Full name required', 'Please enter your full name.');
    if (idNumber.trim().length < 5) {
      return fail('ID required', 'Please enter your National ID or Passport number.');
    }
    if (!city.trim()) return fail('Location required', 'Please enter your town or city.');
    if (accountType === 'AGENT' && !agencyName.trim()) {
      return fail('Agency required', 'Please enter your agency or business name.');
    }
    if (!isTermsChecked) {
      return fail('Terms required', 'You must accept the Terms and Privacy Policy.');
    }
    return true;
  };

  /* ---------- Upgrade ---------- */

  /*
   * One authenticated request upgrades the CURRENT account. The backend keeps
   * the same user row, sets role = 'AGENT_LANDLORD', saves the agent/landlord
   * profile, and (optionally) sends a confirmation email. Nothing about the
   * hunter account is lost: saved homes, chats and messages stay in place.
   */
  const handleUpgrade = async () => {
    if (loading || !validateInputs()) return;

    setLoading(true);

    try {
      await authedRequest({
        method: 'put',
        url: UPGRADE_ENDPOINT,
        data: {
          accountType, // 'AGENT' | 'LANDLORD'
          fullName: fullName.trim(),
          agencyName: agencyName.trim(),
          nationalIdOrPassport: idNumber.trim(),
          agentNumber: agentNumber.trim(),
          city: city.trim(),
        },
        timeout: 15000,
      });

      // Reload the user so AuthContext and the navigator switch to the
      // agent / landlord dashboard automatically.
      await checkAuthState();

      Alert.alert(
        'Welcome to the other side',
        `Your account is now ${accountType === 'LANDLORD' ? 'a Landlord' : 'an Agent'} account, ${fullName.trim()}. Your saved homes and messages are exactly where you left them.`,
        [{ text: 'Continue' }]
      );
    } catch (error) {
      // Logs the real server answer so a 404 / 500 is easy to diagnose.
      console.error('Account upgrade failed:', {
        status: error?.response?.status,
        url: error?.config?.url,
        method: error?.config?.method,
        data: error?.response?.data,
        message: error?.message,
      });
      Alert.alert('Upgrade failed', getUpgradeErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const openLink = async (url, name) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open', `Could not open the ${name} page.`);
    }
  };

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : null);

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={C.primary} />

      {/* Hero: same shape as Register, with a back button and an upgrade badge. */}
      <View style={[styles.hero, { paddingTop: insets.top + 14 }]}>
        <View style={styles.heroTop}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={goBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={styles.logoWrap}>
            <Image source={require('../../assets/logo.png')} style={styles.logoImage} />
          </View>
        </View>
        <Text style={styles.heroTitle}>Become an agent or landlord</Text>
        <Text style={styles.heroSub}>
          No new account needed. You stay signed in as {user?.username || 'yourself'} — your saved
          homes, chats and messages are kept.
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ---------- I am a ---------- */}
          <Card icon="id-card-outline" title="I am a" hint="Choose the option that fits you best.">
            <View style={styles.typeRow}>
              {ACCOUNT_TYPES.map((t) => {
                const active = accountType === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    style={[styles.typeCard, active && styles.typeCardActive]}
                    onPress={() => setAccountType(t.key)}
                    disabled={loading}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={t.label}
                  >
                    <Ionicons name={t.icon} size={20} color={active ? '#fff' : C.primary} />
                    <Text style={[styles.typeText, active && styles.typeTextActive]}>{t.label}</Text>
                    {active ? (
                      <Ionicons name="checkmark-circle" size={18} color="#fff" style={styles.typeCheck} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>

          {/* ---------- Personal details ---------- */}
          <Card icon="person-circle-outline" title="Personal details">
            <Field
              label="Full name"
              icon="person-outline"
              required
              value={fullName}
              onChangeText={setFullName}
              placeholder="As on your ID"
              autoCapitalize="words"
              editable={!loading}
            />
            <Field
              label="National ID / Passport"
              icon="card-outline"
              required
              value={idNumber}
              onChangeText={setIdNumber}
              placeholder="ID or passport number"
              autoCapitalize="characters"
              editable={!loading}
              help="Used to verify your identity. Never shown publicly."
            />
            <Field
              label="Town / city"
              icon="location-outline"
              required
              value={city}
              onChangeText={setCity}
              placeholder="e.g. Nairobi"
              autoCapitalize="words"
              editable={!loading}
            />
          </Card>

          {/* ---------- Business details ---------- */}
          <Card
            icon="business-outline"
            title={accountType === 'AGENT' ? 'Business details' : 'Property details'}
          >
            <Field
              label={accountType === 'AGENT' ? 'Agency / business name' : 'Business name'}
              icon="storefront-outline"
              required={accountType === 'AGENT'}
              optional={accountType === 'LANDLORD'}
              value={agencyName}
              onChangeText={setAgencyName}
              placeholder="e.g. Interpark Realty"
              autoCapitalize="words"
              editable={!loading}
            />
            <Field
              label="Agent / licence number"
              icon="ribbon-outline"
              optional
              value={agentNumber}
              onChangeText={setAgentNumber}
              placeholder="e.g. EARB/1234"
              autoCapitalize="characters"
              editable={!loading}
              help="Adding this helps clients trust your listings."
            />
            <Field
              label="Phone number"
              icon="call-outline"
              value={user?.phoneNumber || ''}
              placeholder="+254 712 345 678"
              keyboardType="phone-pad"
              editable={false}
              help="Taken from your current profile. Update it in Account details if it has changed."
            />
          </Card>

          {/* ---------- Terms ---------- */}
          <TouchableOpacity
            style={styles.termsRow}
            onPress={() => setTermsChecked((v) => !v)}
            activeOpacity={0.8}
            disabled={loading}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isTermsChecked }}
            accessibilityLabel="I agree to the Terms and Privacy Policy"
          >
            <View style={[styles.checkbox, isTermsChecked && styles.checkboxActive]}>
              {isTermsChecked ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
            </View>
            <Text style={styles.termsText}>
              I agree to the{' '}
              <Text style={styles.link} onPress={() => openLink(TERMS_URL, 'Terms and Conditions')}>
                Terms
              </Text>{' '}
              and{' '}
              <Text style={styles.link} onPress={() => openLink(PRIVACY_URL, 'Privacy Policy')}>
                Privacy Policy
              </Text>
            </Text>
          </TouchableOpacity>

          <View style={styles.keepNote}>
            <Ionicons name="shield-checkmark-outline" size={16} color={C.success} />
            <Text style={styles.keepNoteText}>
              Your hunter account stays active — nothing is deleted or reset.
            </Text>
          </View>
        </ScrollView>

        {/* Sticky footer: sits above the gesture / navigation bar */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 14 }]}>
          <TouchableOpacity
            style={[styles.submit, loading && styles.disabled]}
            onPress={handleUpgrade}
            disabled={loading}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Upgrade to agent or landlord"
            accessibilityState={{ disabled: loading, busy: loading }}
          >
            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#fff" />
                <Text style={styles.submitText}>Upgrading account…</Text>
              </View>
            ) : (
              <Text style={styles.submitText}>
                {accountType === 'LANDLORD' ? 'Upgrade to Landlord' : 'Upgrade to Agent'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* STYLES (same tokens as Register.js)                                 */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.primary },
  content: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 16, paddingTop: 0, paddingBottom: 28 },

  /* Hero (paddingTop is set at render time from the safe-area inset) */
  hero: {
    paddingHorizontal: 22,
    paddingBottom: 44,
    backgroundColor: C.primary,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoWrap: {
    width: 48,
    height: 48,
    borderRadius: R.md,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: { width: 34, height: 34, resizeMode: 'contain' },
  heroTitle: { fontSize: 28, fontWeight: '800', color: '#fff', letterSpacing: 0.2 },
  heroSub: { marginTop: 6, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.78)' },

  /* Cards */
  card: {
    padding: 18,
    marginBottom: 14,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 17, fontWeight: '800', color: C.ink },
  cardHint: { marginTop: 2, fontSize: 12.5, lineHeight: 18, color: C.muted },

  /* Fields */
  field: { marginTop: 16 },
  label: { marginBottom: 8, fontSize: 13.5, fontWeight: '700', color: C.ink },
  required: { color: C.danger },
  optional: { fontWeight: '500', color: C.muted },
  inputBox: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.bg,
  },
  inputError: { borderColor: C.danger, backgroundColor: C.dangerSoft },
  inputText: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 0 },
  fieldHelp: { marginTop: 6, fontSize: 12, color: C.muted },
  errorText: { marginTop: 6, fontSize: 12.5, fontWeight: '600', color: C.danger },

  /* Account type */
  typeRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  typeCard: {
    flex: 1,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.bg,
  },
  typeCardActive: { backgroundColor: C.primary, borderColor: C.primary },
  typeText: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  typeTextActive: { color: '#fff' },
  typeCheck: { position: 'absolute', top: 6, right: 6 },

  /* Terms */
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: C.primary,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: { backgroundColor: C.primary },
  termsText: { flex: 1, fontSize: 13.5, lineHeight: 20, color: C.body },
  link: { color: C.primary, fontWeight: '700', textDecorationLine: 'underline' },

  /* Keep-account note */
  keepNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    paddingHorizontal: 4,
  },
  keepNoteText: { flex: 1, fontSize: 12.5, lineHeight: 18, color: C.body },

  /* Footer (bottom padding is set at render time from the safe-area inset) */
  footer: {
    paddingHorizontal: 14,
    paddingTop: 14,
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  submit: {
    height: 54,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  disabled: { opacity: 0.5 },
});
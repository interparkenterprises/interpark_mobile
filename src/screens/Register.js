// Register.js

import React, { useEffect, useMemo, useRef, useState } from 'react';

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

import {
  registerAccount,
  verifyEmailCode,
  resendVerificationCode,
  checkPhoneAvailable, // Safe if missing (the live check is skipped).
} from '../services/authApi';
import { useAuth } from '../contexts/AuthContext';

/* ------------------------------------------------------------------ */
/* DESIGN TOKENS  (identical to GuestMode / Login)                     */
/* ------------------------------------------------------------------ */

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  accentSoft: '#E3FBFD',
  gold: '#C8972E',
  goldDark: '#9A6B0F',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#12805C',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
};

const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

// Side padding shared with the home screen.
const SCREEN_PADDING = 20;

/* ------------------------------------------------------------------ */
/* CONFIG                                                              */
/* ------------------------------------------------------------------ */

const ROLES = [
  { key: 'CLIENT', label: 'Client / Tenant', icon: 'search-outline' },
  { key: 'AGENT_LANDLORD', label: 'Agent / Landlord', icon: 'business-outline' },
];

const ACCOUNT_TYPES = [
  { key: 'AGENT', label: 'Agent', icon: 'briefcase-outline' },
  { key: 'LANDLORD', label: 'Landlord', icon: 'home-outline' },
];

const TERMS_URL = 'https://interparkenterprises.co.ke/terms-and-conditions/';
const PRIVACY_URL = 'https://interparkenterprises.co.ke/privacy-policy/';

const CODE_LENGTH = 6;
// Slightly longer than the server's 50 second resend throttle.
const RESEND_SECONDS = 60;

// Local numbers (0712 345 678) are turned into international ones with this code.
const DEFAULT_COUNTRY_CODE = '254';
// Wait this long after the user stops typing before checking the number.
const PHONE_CHECK_DELAY_MS = 600;

const PHONE_TAKEN_MESSAGE =
  'This phone number is already registered. Use a different number or log in.';

/* ------------------------------------------------------------------ */
/* HELPERS                                                             */
/* ------------------------------------------------------------------ */

const cleanRole = (roleString) => {
  if (!roleString) return null;
  const cleaned = String(roleString).trim().toUpperCase().replace(/[#&\s]+$/, '');
  return ['CLIENT', 'AGENT_LANDLORD'].includes(cleaned) ? cleaned : null;
};

const validateEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const validateUsername = (v) => /^[A-Za-z0-9._]{3,20}$/.test(v);
const normalizePhone = (v) => v.replace(/[\s\-()]/g, '');
const validatePhone = (v) => /^\+?[0-9]{7,15}$/.test(normalizePhone(v));

/*
 * One canonical format for every phone number, so the SAME number can never
 * be registered twice in different spellings:
 *   '0712 345 678'   -> '+254712345678'
 *   '254712345678'   -> '+254712345678'
 *   '+254 712345678' -> '+254712345678'
 *   '00254712345678' -> '+254712345678'
 *   '712345678'      -> '+254712345678'
 * Used for the availability check, the "taken" list and what is sent to the server.
 */
const toE164Phone = (raw) => {
  let p = normalizePhone(String(raw || '')).replace(/[^0-9+]/g, '');
  if (!p) return '';

  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  if (p.startsWith('+')) return `+${p.slice(1).replace(/\D/g, '')}`;

  if (p.startsWith('0')) p = `${DEFAULT_COUNTRY_CODE}${p.slice(1)}`;
  else if (p.length === 9) p = `${DEFAULT_COUNTRY_CODE}${p}`;

  return `+${p}`;
};

/*
 * A phone number can only belong to one account. The backend answers with
 * HTTP 409 and `code: 'PHONE_TAKEN'` (ApiError keeps the server body in
 * `.payload`) or a message that mentions "phone". Always test this BEFORE the
 * "already registered" (email) check, because a phone message may also contain
 * "already registered".
 */
const isPhoneTakenError = (error) =>
  error?.status === 409 &&
  (error?.payload?.code === 'PHONE_TAKEN' || /phone/i.test(error?.message || ''));

const passwordStrength = (pw) => {
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  const levels = [
    { label: 'Too short', color: C.danger },
    { label: 'Weak', color: C.danger },
    { label: 'Fair', color: C.goldDark },
    { label: 'Good', color: C.primary },
    { label: 'Strong', color: C.success },
  ];
  return { score, ...levels[pw ? score : 0] };
};

// The backend returns a readable `error` message; ApiError carries it as `.message`.
// A 429 from our server carries its own "wait Ns" message, so prefer it.
const getRegisterErrorMessage = (error) => {
  if (error?.message && !/^Request failed/i.test(error.message)) return error.message;
  if (error?.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  return 'Registration failed. Please try again.';
};

/*
 * Asks the server whether a phone number is free.
 *   true  -> free
 *   false -> already registered
 *   null  -> could not tell (no endpoint, offline, error). We never block the
 *            user on this: the server re-checks on register and answers 409.
 */
const lookupPhoneAvailable = async (e164) => {
  if (typeof checkPhoneAvailable !== 'function') return null;
  try {
    const res = await checkPhoneAvailable({ phoneNumber: e164 });
    if (typeof res === 'boolean') return res;
    if (typeof res?.available === 'boolean') return res.available;
    if (typeof res?.exists === 'boolean') return !res.exists;
    return null;
  } catch (e) {
    if (isPhoneTakenError(e)) return false;
    return null;
  }
};

/* ------------------------------------------------------------------ */
/* UI PIECES                                                           */
/* ------------------------------------------------------------------ */

const Card = ({ icon, title, hint, children }) => (
  <View style={[styles.card, SHADOW_SOFT]}>
    <View style={styles.cardHeader}>
      <View style={styles.cardIcon}>
        <Ionicons name={icon} size={19} color={C.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>{title}</Text>
        {hint ? <Text style={styles.cardHint}>{hint}</Text> : null}
      </View>
    </View>
    {children}
  </View>
);

const Field = ({
  label,
  icon,
  required,
  optional,
  error,
  help,
  right,
  style,
  onFocus,
  onBlur,
  ...inputProps
}) => {
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.required}> *</Text> : null}
        {optional ? <Text style={styles.optional}>  (optional)</Text> : null}
      </Text>
      <View
        style={[
          styles.inputBox,
          focused && styles.inputFocused,
          !!error && styles.inputError,
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={error ? C.danger : focused ? C.primary : C.muted}
        />
        <TextInput
          placeholderTextColor={C.muted}
          style={styles.inputText}
          autoCorrect={false}
          accessibilityLabel={label}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...inputProps}
        />
        {right}
      </View>
      {error ? (
        <View style={styles.fieldError} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={14} color={C.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : help ? (
        <Text style={styles.fieldHelp}>{help}</Text>
      ) : null}
    </View>
  );
};

const EyeToggle = ({ visible, onPress, disabled }) => (
  <TouchableOpacity
    onPress={onPress}
    hitSlop={10}
    disabled={disabled}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={visible ? 'Hide password' : 'Show password'}
  >
    <Ionicons name={visible ? 'eye-outline' : 'eye-off-outline'} size={21} color={C.muted} />
  </TouchableOpacity>
);

/* Right-hand status of the phone field: spinner while checking, tick when free. */
const PhoneStatusIcon = ({ status }) => {
  if (status === 'checking') return <ActivityIndicator size="small" color={C.muted} />;
  if (status === 'available') {
    return <Ionicons name="checkmark-circle" size={21} color={C.success} accessibilityLabel="Number available" />;
  }
  return null;
};

/* ------------------------------------------------------------------ */
/* PASSWORD BLOCK (shared by both flows)                               */
/* ------------------------------------------------------------------ */

function PasswordBlock({
  password, setPassword, confirmPassword, setConfirmPassword,
  showPassword, setShowPassword, showConfirm, setShowConfirm,
  loading, passwordsMismatch, strength,
}) {
  return (
    <>
      <Field
        label="Password"
        icon="lock-closed-outline"
        required
        value={password}
        onChangeText={setPassword}
        placeholder="At least 6 characters"
        secureTextEntry={!showPassword}
        textContentType="newPassword"
        autoComplete="password-new"
        autoCapitalize="none"
        spellCheck={false}
        editable={!loading}
        right={<EyeToggle visible={showPassword} onPress={() => setShowPassword((v) => !v)} disabled={loading} />}
      />

      {password ? (
        <View style={styles.strengthWrap}>
          <View style={styles.strengthBars}>
            {[1, 2, 3, 4].map((i) => (
              <View
                key={i}
                style={[styles.strengthBar, { backgroundColor: i <= strength.score ? strength.color : C.line }]}
              />
            ))}
          </View>
          <Text style={[styles.strengthLabel, { color: strength.color }]}>{strength.label}</Text>
        </View>
      ) : null}

      <Field
        label="Confirm password"
        icon="shield-checkmark-outline"
        required
        value={confirmPassword}
        onChangeText={setConfirmPassword}
        placeholder="Repeat your password"
        secureTextEntry={!showConfirm}
        textContentType="newPassword"
        autoComplete="password-new"
        autoCapitalize="none"
        spellCheck={false}
        editable={!loading}
        error={passwordsMismatch ? 'Passwords do not match.' : null}
        right={<EyeToggle visible={showConfirm} onPress={() => setShowConfirm((v) => !v)} disabled={loading} />}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* VERIFY STEP  (6-digit code sent to the user's email)                */
/* ------------------------------------------------------------------ */

function VerifyStep({
  email,
  initialCooldown,
  onVerified,
  onChangeEmail,
  onAlreadyVerified,
  onPhoneTaken,
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [resending, setResending] = useState(false);
  const inputRef = useRef(null);
  // Synchronous guard: state updates are async, so two quick calls could both pass `busy`.
  const inFlight = useRef(false);

  // Focus the hidden input once the step has rendered (more reliable than autoFocus).
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(t);
  }, []);

  // Resend countdown
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const submit = async (value) => {
    if (inFlight.current || value.length !== CODE_LENGTH) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const session = await verifyEmailCode({ email, code: value });
      await onVerified(session); // AuthContext takes over from here
    } catch (e) {
      // Someone else took this phone number while the signup was pending.
      if (isPhoneTakenError(e)) {
        onPhoneTaken();
        return;
      }
      // Only a genuine "already verified / registered" answer means: go and log in.
      if (
        e?.status === 409 &&
        (e?.payload?.alreadyVerified || /already (verified|registered)/i.test(e?.message || ''))
      ) {
        onAlreadyVerified();
        return;
      }
      setError(
        e?.status === 429
          ? e?.message || 'Too many attempts. Request a new code.'
          : e?.message || 'Invalid or expired code.'
      );
      setCode('');
      // The input is only editable again after this render, so focus a moment later.
      setTimeout(() => inputRef.current?.focus(), 100);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const onChange = (text) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    setError(null);
    if (digits.length === CODE_LENGTH) submit(digits); // auto-submit when complete
  };

  const resend = async () => {
    if (cooldown > 0 || busy || resending) return;
    setResending(true);
    try {
      const res = await resendVerificationCode({ email });

      // The pending signup expired or was purged: the form has to be filled in again.
      if (res?.restart) {
        Alert.alert('Signup expired', 'Your signup has expired. Please fill in the form again.', [
          { text: 'OK', onPress: onChangeEmail },
        ]);
        return;
      }

      // A code was sent a moment ago; the old one is still valid.
      if (res?.throttled) {
        setCooldown(res.retryAfter || RESEND_SECONDS);
        Alert.alert('Please wait', 'A code was sent a moment ago. Check your inbox and spam folder.');
        return;
      }

      if (res?.emailSent === false) {
        // The server could not send the email: let them try again shortly.
        setCooldown(5);
        Alert.alert('Code not sent', 'We could not send the email. Please try again in a moment.');
      } else {
        setCooldown(RESEND_SECONDS);
        setError(null);
        setCode('');
        Alert.alert('Code sent', `If your signup is still pending, a new code is on its way to ${email}.`);
        setTimeout(() => inputRef.current?.focus(), 100);
      }
    } catch (e) {
      // A 429 means the server throttled us; wait before trying again.
      if (e?.status === 429) setCooldown(RESEND_SECONDS);
      Alert.alert('Could not resend', e?.message || 'Please try again shortly.');
    } finally {
      setResending(false);
    }
  };

  return (
    <View style={[styles.card, SHADOW_SOFT, { marginTop: SPACE.xl }]}>
      <View style={styles.cardHeader}>
        <View style={styles.cardIcon}>
          <Ionicons name="mail-open-outline" size={19} color={C.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>Verify your email</Text>
          <Text style={styles.cardHint} numberOfLines={2}>
            We sent a {CODE_LENGTH}-digit code to {email}
          </Text>
        </View>
      </View>

      {/* Tap the boxes to focus the hidden input that actually receives the digits */}
      <TouchableOpacity
        activeOpacity={1}
        onPress={() => inputRef.current?.focus()}
        style={styles.codeRow}
        accessibilityRole="button"
        accessibilityLabel="Enter verification code"
      >
        {Array.from({ length: CODE_LENGTH }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.codeBox,
              i === code.length && !busy && styles.inputFocused,
              !!error && styles.inputError,
            ]}
          >
            <Text style={styles.codeDigit}>{code[i] || ''}</Text>
          </View>
        ))}
        <TextInput
          ref={inputRef}
          value={code}
          onChangeText={onChange}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={CODE_LENGTH}
          editable={!busy}
          caretHidden
          style={styles.hiddenInput}
          accessibilityLabel="Verification code"
        />
      </TouchableOpacity>

      {error ? (
        <View style={[styles.fieldError, { marginTop: SPACE.md }]} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={14} color={C.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <TouchableOpacity
        style={[
          styles.submit,
          { marginTop: SPACE.xl },
          busy && styles.submitLoading,
          code.length !== CODE_LENGTH && !busy && styles.disabled,
        ]}
        onPress={() => submit(code)}
        disabled={busy || code.length !== CODE_LENGTH}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Verify and continue"
        accessibilityState={{ disabled: busy || code.length !== CODE_LENGTH, busy }}
      >
        {busy ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color="#fff" />
            <Text style={styles.submitText}>Verifying…</Text>
          </View>
        ) : (
          <Text style={styles.submitText}>Verify and continue</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity
        onPress={resend}
        disabled={cooldown > 0 || busy || resending}
        style={styles.resendBtn}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Resend code"
      >
        <Text style={styles.loginText}>
          Didn't get it?{' '}
          <Text style={[styles.link, (cooldown > 0 || resending) && { color: C.muted }]}>
            {resending ? 'Sending…' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </Text>
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={onChangeEmail}
        disabled={busy}
        style={styles.resendBtn}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Wrong email? Go back"
      >
        <Text style={styles.link}>Wrong email? Go back</Text>
      </TouchableOpacity>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* MAIN SCREEN                                                         */
/* ------------------------------------------------------------------ */

export default function Register({ navigation, route }) {
  // Space taken by the status bar (top) and gesture / navigation bar (bottom).
  const insets = useSafeAreaInsets();
  // AuthContext holds the signed-in user; Register hands it the new session
  // only AFTER the email code has been verified.
  const { signIn } = useAuth();

  const [role, setRole] = useState('CLIENT');
  const isAgent = role === 'AGENT_LANDLORD';

  // Shared
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isTermsChecked, setTermsChecked] = useState(false);
  const [loading, setLoading] = useState(false);

  // When set, the code-entry step replaces the form. Login can open this step
  // directly: navigation.navigate('Register', { verifyEmail: 'a@b.com' }).
  const [pendingEmail, setPendingEmail] = useState(route?.params?.verifyEmail ?? null);
  // 0 when the first email failed so the user can resend immediately.
  const [initialCooldown, setInitialCooldown] = useState(RESEND_SECONDS);

  // Phone numbers (E.164) known to be in use: from the live check or a server 409.
  const [takenPhones, setTakenPhones] = useState([]);
  // Live availability check: idle | checking | available | taken
  const [phoneStatus, setPhoneStatus] = useState('idle');
  const phoneCheckId = useRef(0);

  // Client only
  const [username, setUsername] = useState('');

  // Agent / landlord only
  const [accountType, setAccountType] = useState('AGENT');
  const [fullName, setFullName] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [agentNumber, setAgentNumber] = useState('');
  const [city, setCity] = useState('');

  const strength = useMemo(() => passwordStrength(password), [password]);

  const usernameInvalid = !!username && !validateUsername(username.trim());
  const emailInvalid = !!email && !validateEmail(email.trim());
  const phoneInvalid = !!phoneNumber && !validatePhone(phoneNumber.trim());
  const phoneE164 = useMemo(() => toE164Phone(phoneNumber), [phoneNumber]);
  const phoneTaken = !!phoneE164 && takenPhones.includes(phoneE164);
  const passwordsMismatch = !!password && !!confirmPassword && password !== confirmPassword;

  // One message for both phone fields (client + agent forms).
  const phoneError = phoneInvalid
    ? 'Enter a valid phone number (7–15 digits).'
    : phoneTaken
    ? PHONE_TAKEN_MESSAGE
    : null;

  const phoneRight = phoneTaken ? null : <PhoneStatusIcon status={phoneStatus} />;

  const markPhoneTaken = (e164) => {
    if (!e164) return;
    setTakenPhones((list) => (list.includes(e164) ? list : [...list, e164]));
  };

  /*
   * Live check: once the number is valid and the user stops typing, ask the
   * server whether it is already registered. Numbers already known to be taken
   * are not asked again. A request id drops answers for numbers the user has
   * since changed.
   */
  useEffect(() => {
    phoneCheckId.current += 1;
    const myId = phoneCheckId.current;

    if (!phoneNumber || phoneInvalid || !phoneE164) {
      setPhoneStatus('idle');
      return undefined;
    }
    if (takenPhones.includes(phoneE164)) {
      setPhoneStatus('taken');
      return undefined;
    }
    if (typeof checkPhoneAvailable !== 'function') {
      setPhoneStatus('idle');
      return undefined;
    }

    setPhoneStatus('checking');
    const timer = setTimeout(async () => {
      const free = await lookupPhoneAvailable(phoneE164);
      if (phoneCheckId.current !== myId) return; // user kept typing
      if (free === false) {
        markPhoneTaken(phoneE164);
        setPhoneStatus('taken');
      } else {
        setPhoneStatus(free === true ? 'available' : 'idle');
      }
    }, PHONE_CHECK_DELAY_MS);

    return () => clearTimeout(timer);
  }, [phoneNumber, phoneInvalid, phoneE164, takenPhones]);

  const goBack = () => {
    if (pendingEmail) {
      setPendingEmail(null);
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Login');
  };

  /* ---------- Validation ---------- */

  const fail = (title, message) => {
    Alert.alert(title, message);
    return false;
  };

  const showPhoneTakenAlert = () => {
    Alert.alert('Phone number already in use', PHONE_TAKEN_MESSAGE, [
      { text: 'Change number', style: 'cancel' },
      { text: 'Log in', onPress: () => navigation.navigate('Login') },
    ]);
  };

  const validateInputs = () => {
    if (!isAgent && !validateUsername(username.trim())) {
      return fail(
        'Invalid username',
        'Use 3 to 20 characters: letters, numbers, dots or underscores.'
      );
    }
    if (isAgent) {
      if (fullName.trim().length < 2) return fail('Full name required', 'Please enter your full name.');
    }
    if (!validateEmail(email.trim())) return fail('Invalid email', 'Please enter a valid email address.');
    if (!validatePhone(phoneNumber.trim())) {
      return fail('Invalid phone number', 'Enter a valid phone number, e.g. +254712345678.');
    }
    if (takenPhones.includes(phoneE164)) {
      showPhoneTakenAlert();
      return false;
    }
    if (isAgent) {
      if (idNumber.trim().length < 5) {
        return fail('ID required', 'Please enter your National ID or Passport number.');
      }
      if (!city.trim()) return fail('Location required', 'Please enter your town or city.');
      if (accountType === 'AGENT' && !agencyName.trim()) {
        return fail('Agency required', 'Please enter your agency or business name.');
      }
    }
    if (password.length < 6) return fail('Weak password', 'Your password must contain at least 6 characters.');
    if (password !== confirmPassword) return fail('Password error', 'Passwords do not match.');
    if (!cleanRole(role)) return fail('Role required', 'Please select your role.');
    if (!isTermsChecked) {
      return fail('Terms required', 'You must accept the Terms and Privacy Policy.');
    }
    return true;
  };

  /* ---------- Register ---------- */

  /*
   * Step 1: the backend stores a PENDING signup (no user, no profile) and emails
   * a 6-digit code. No account exists yet. Each phone number may only be used
   * once: we check it live, check it again right before submitting, and the
   * backend answers 409 if it is taken anyway.
   * Step 2: the user enters the code (VerifyStep). Only then does the backend create
   * the real account and return the session tokens, and we call signIn(session)
   * so AppNavigator opens the app.
   */
  const handleRegister = async () => {
    if (loading || !validateInputs()) return;

    const cleanEmail = email.trim().toLowerCase();
    const cleanedRole = cleanRole(role);
    // Always the canonical +254... form, so 0712... and +254712... are the same number.
    const cleanPhoneNumber = toE164Phone(phoneNumber.trim());
    // Clients choose their own username; agents use their full name.
    const cleanUsername = isAgent ? fullName.trim() : username.trim();

    setLoading(true);

    try {
      // Fresh check right before creating the signup (the live check may be stale).
      if (phoneStatus !== 'available') {
        const free = await lookupPhoneAvailable(cleanPhoneNumber);
        if (free === false) {
          markPhoneTaken(cleanPhoneNumber);
          setPhoneStatus('taken');
          showPhoneTakenAlert();
          return; // finally{} resets loading
        }
      }

      const payload = {
        role: cleanedRole,
        email: cleanEmail,
        password,
        phoneNumber: cleanPhoneNumber,
        username: cleanUsername,
      };

      if (isAgent) {
        payload.accountType = accountType; // 'AGENT' | 'LANDLORD'
        payload.fullName = fullName.trim();
        payload.agencyName = agencyName.trim();
        payload.nationalIdOrPassport = idNumber.trim();
        payload.agentNumber = agentNumber.trim();
        payload.city = city.trim();
      }

      const result = await registerAccount(payload); // does NOT store tokens

      if (result?.emailSent === false) {
        setInitialCooldown(0); // let them resend immediately
        Alert.alert(
          'Code not sent',
          'We could not send the code just yet. Tap "Resend code" below to try again.'
        );
      } else {
        setInitialCooldown(RESEND_SECONDS);
      }

      setPendingEmail(result?.email || cleanEmail);
    } catch (error) {
      // Phone check comes first: its message may also say "already registered".
      if (isPhoneTakenError(error)) {
        markPhoneTaken(cleanPhoneNumber);
        setPhoneStatus('taken');
        showPhoneTakenAlert();
      } else if (error?.status === 409 && /already registered/i.test(error?.message || '')) {
        Alert.alert('Email already registered', 'This email already has an account.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Log in', onPress: () => navigation.navigate('Login') },
        ]);
      } else {
        Alert.alert('Registration failed', getRegisterErrorMessage(error));
      }
    } finally {
      setLoading(false);
    }
  };

  /* ---------- After the code is verified ---------- */

  const handleVerified = async (session) => {
    const ok = await signIn(session); // AppNavigator swaps to the signed-in stack by itself
    if (!ok) {
      Alert.alert('Almost there', 'Your email is verified. Please log in to continue.', [
        { text: 'Log in', onPress: () => navigation.navigate('Login') },
      ]);
      return;
    }
    Alert.alert(
      'Welcome to Interpark',
      `Your email is verified, ${session?.user?.username || 'welcome'}.`,
      [{ text: 'Continue' }],
      { cancelable: false }
    );
  };

  const handleAlreadyVerified = () => {
    Alert.alert('Already verified', 'This email is already verified. Please log in.', [
      { text: 'Log in', onPress: () => navigation.navigate('Login') },
    ]);
  };

  // The number was taken by someone else while this signup was pending.
  const handlePhoneTakenAtVerify = () => {
    markPhoneTaken(toE164Phone(phoneNumber.trim()));
    Alert.alert(
      'Phone number in use',
      'This phone number was just registered by another account. Please go back and use a different number.',
      [
        { text: 'Change number', onPress: () => setPendingEmail(null) },
        { text: 'Log in', onPress: () => navigation.navigate('Login') },
      ],
      { cancelable: false }
    );
  };

  const openLink = async (url, name) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open', `Could not open the ${name} page.`);
    }
  };

  const handleGoogleRegistration = () => {
    Alert.alert(
      'Google sign-up',
      'Google sign-up is not available yet. Please register with your email.'
    );
  };

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingTop: insets.top + SPACE.md }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top row: back + brand mark */}
          <View style={styles.topRow}>
            <TouchableOpacity
              style={[styles.roundBtn, SHADOW_SOFT]}
              onPress={goBack}
              activeOpacity={0.8}
              hitSlop={6}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={C.ink} />
            </TouchableOpacity>

            <View style={[styles.logoWrap, SHADOW_SOFT]}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.logoImage}
                accessibilityLabel="Interpark logo"
              />
            </View>
          </View>

          {/* Heading */}
          <Text style={styles.heading} accessibilityRole="header">
            {pendingEmail ? 'Check your inbox' : 'Create your account'}
          </Text>
          <Text style={styles.subheading}>
            {pendingEmail
              ? 'Enter the code we emailed you to finish creating your account.'
              : isAgent
              ? 'Tell us about yourself to start listing properties.'
              : 'Find your next home in under a minute.'}
          </Text>

          {pendingEmail ? (
            <VerifyStep
              email={pendingEmail}
              initialCooldown={initialCooldown}
              onVerified={handleVerified}
              onChangeEmail={() => setPendingEmail(null)}
              onAlreadyVerified={handleAlreadyVerified}
              onPhoneTaken={handlePhoneTakenAtVerify}
            />
          ) : (
            <>
              {/* Role switch */}
              <View style={[styles.segment, SHADOW_SOFT]}>
                {ROLES.map((r) => {
                  const active = role === r.key;
                  return (
                    <TouchableOpacity
                      key={r.key}
                      style={[styles.segmentItem, active && styles.segmentItemActive]}
                      onPress={() => setRole(r.key)}
                      disabled={loading}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={r.label}
                    >
                      <Ionicons name={r.icon} size={18} color={active ? '#fff' : C.body} />
                      <Text
                        style={[styles.segmentText, active && styles.segmentTextActive]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        {r.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* ---------- CLIENT: simple form ---------- */}
              {!isAgent && (
                <Card icon="person-add-outline" title="Quick sign up" hint="Just a few details to get started.">
                  <Field
                    label="Username"
                    icon="person-outline"
                    required
                    value={username}
                    onChangeText={setUsername}
                    placeholder="e.g. jane.mwangi"
                    autoCapitalize="none"
                    maxLength={20}
                    editable={!loading}
                    error={usernameInvalid ? 'Use 3 to 20 letters, numbers, dots or underscores.' : null}
                    help="This is the name shown on your profile."
                  />
                  <Field
                    label="Email"
                    icon="mail-outline"
                    required
                    value={email}
                    onChangeText={setEmail}
                    placeholder="you@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    textContentType="emailAddress"
                    editable={!loading}
                    error={emailInvalid ? 'Enter a valid email address.' : null}
                    help="We will send a verification code to this address."
                  />
                  <Field
                    label="Phone number"
                    icon="call-outline"
                    required
                    value={phoneNumber}
                    onChangeText={setPhoneNumber}
                    placeholder="+254 712 345 678"
                    keyboardType="phone-pad"
                    editable={!loading}
                    error={phoneError}
                    right={phoneRight}
                    help="Each phone number can only be used for one account."
                  />
                  <PasswordBlock
                    {...{
                      password, setPassword, confirmPassword, setConfirmPassword,
                      showPassword, setShowPassword, showConfirm, setShowConfirm,
                      loading, passwordsMismatch, strength,
                    }}
                  />
                </Card>
              )}

              {/* ---------- AGENT / LANDLORD: detailed form ---------- */}
              {isAgent && (
                <>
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
                      label="Email"
                      icon="mail-outline"
                      required
                      value={email}
                      onChangeText={setEmail}
                      placeholder="you@example.com"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoComplete="email"
                      textContentType="emailAddress"
                      editable={!loading}
                      error={emailInvalid ? 'Enter a valid email address.' : null}
                      help="We will send a verification code to this address."
                    />
                    <Field
                      label="Phone number"
                      icon="call-outline"
                      required
                      value={phoneNumber}
                      onChangeText={setPhoneNumber}
                      placeholder="+254 712 345 678"
                      keyboardType="phone-pad"
                      editable={!loading}
                      error={phoneError}
                      right={phoneRight}
                      help="Clients will use this number to contact you. Each number can only be used once."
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
                  </Card>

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

                  <Card icon="lock-closed-outline" title="Security">
                    <PasswordBlock
                      {...{
                        password, setPassword, confirmPassword, setConfirmPassword,
                        showPassword, setShowPassword, showConfirm, setShowConfirm,
                        loading, passwordsMismatch, strength,
                      }}
                    />
                  </Card>
                </>
              )}

              {/* Terms */}
              <TouchableOpacity
                style={[styles.termsRow, SHADOW_SOFT]}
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

              {!isAgent && (
                <>
                  <View style={styles.dividerRow}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>or sign up with</Text>
                    <View style={styles.dividerLine} />
                  </View>

                  <TouchableOpacity
                    style={[styles.googleButton, SHADOW_SOFT, loading && styles.disabled]}
                    onPress={handleGoogleRegistration}
                    disabled={loading}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Continue with Google"
                  >
                    <Image source={require('../../assets/google-logo-icon.png')} style={styles.googleIcon} />
                    <Text style={styles.googleButtonText}>Continue with Google</Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                style={styles.loginButton}
                onPress={() => navigation.navigate('Login')}
                disabled={loading}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Already have an account? Log in"
              >
                <Text style={styles.loginText}>
                  Already have an account? <Text style={styles.link}>Log in</Text>
                </Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>

        {/* Sticky action bar (form step only) */}
        {!pendingEmail && (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACE.sm) + SPACE.md }]}>
            <TouchableOpacity
              style={[styles.submit, loading && styles.submitLoading, phoneTaken && styles.disabled]}
              onPress={handleRegister}
              disabled={loading || phoneTaken}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={isAgent ? 'Create agent account' : 'Create account'}
              accessibilityState={{ disabled: loading || phoneTaken, busy: loading }}
            >
              {loading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color="#fff" />
                  <Text style={styles.submitText}>Sending code…</Text>
                </View>
              ) : (
                <Text style={styles.submitText}>
                  {isAgent ? 'Create agent account' : 'Create account'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* STYLES                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingHorizontal: SCREEN_PADDING, paddingBottom: SPACE.xxl },

  /* Top row */
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
  },
  roundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoWrap: {
    width: 46,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: { width: 32, height: 32, resizeMode: 'contain' },

  /* Heading */
  heading: {
    marginTop: SPACE.xl,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: C.ink,
  },
  subheading: { marginTop: SPACE.xs + 2, fontSize: 15.5, lineHeight: 22, color: C.body },

  /* Role segment */
  segment: {
    flexDirection: 'row',
    marginTop: SPACE.xl,
    marginBottom: SPACE.lg,
    padding: 5,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  segmentItem: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: SPACE.sm,
    borderRadius: R.md,
  },
  segmentItemActive: { backgroundColor: C.primary },
  segmentText: { flexShrink: 1, fontSize: 13.5, fontWeight: '700', color: C.body },
  segmentTextActive: { color: '#fff' },

  /* Cards */
  card: {
    padding: SPACE.lg + 2,
    marginBottom: SPACE.lg,
    borderRadius: R.xl,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginBottom: SPACE.xs },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { ...TYPE.h2, color: C.ink },
  cardHint: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },

  /* Fields */
  field: { marginTop: SPACE.lg },
  label: { marginBottom: SPACE.sm, ...TYPE.h3, fontSize: 13.5, color: C.ink },
  required: { color: C.danger },
  optional: { fontWeight: '500', color: C.muted },
  inputBox: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.lg,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.bg,
  },
  inputFocused: { borderColor: C.primary, backgroundColor: C.surface },
  inputError: { borderColor: C.danger, backgroundColor: C.dangerSoft },
  inputText: { flex: 1, fontSize: 15.5, color: C.ink, paddingVertical: 0 },
  fieldHelp: { marginTop: 6, ...TYPE.caption, fontWeight: '500', color: C.muted },
  fieldError: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 5 },
  errorText: { flex: 1, ...TYPE.caption, color: C.danger },

  /* Password strength */
  strengthWrap: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginTop: SPACE.md },
  strengthBars: { flex: 1, flexDirection: 'row', gap: 5 },
  strengthBar: { flex: 1, height: 4, borderRadius: R.pill },
  strengthLabel: { width: 62, textAlign: 'right', fontSize: 12, fontWeight: '700' },

  /* Account type */
  typeRow: { flexDirection: 'row', gap: SPACE.md, marginTop: SPACE.lg },
  typeCard: {
    flex: 1,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    borderRadius: R.lg,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.bg,
  },
  typeCardActive: { backgroundColor: C.primary, borderColor: C.primary },
  typeText: { fontSize: 14.5, fontWeight: '800', color: C.ink },
  typeTextActive: { color: '#fff' },
  typeCheck: { position: 'absolute', top: 6, right: 6 },

  /* Verification code */
  codeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACE.xl,
  },
  codeBox: {
    width: 46,
    height: 56,
    borderRadius: R.md,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeDigit: { fontSize: 22, fontWeight: '800', color: C.ink },
  hiddenInput: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  resendBtn: { marginTop: SPACE.lg, alignItems: 'center' },

  /* Terms */
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: R.lg,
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
  link: { color: C.primary, fontWeight: '700' },

  /* Divider + Google */
  dividerRow: {
    marginTop: SPACE.xl,
    marginBottom: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: C.line },
  dividerText: { ...TYPE.caption, color: C.muted },
  googleButton: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.md - 2,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  googleIcon: { width: 20, height: 20, resizeMode: 'contain' },
  googleButtonText: { fontSize: 14.5, fontWeight: '700', color: C.ink },

  loginButton: { marginTop: SPACE.xl, alignItems: 'center' },
  loginText: { fontSize: 14, color: C.body },

  /* Footer (bottom padding is set at render time from the safe-area inset) */
  footer: {
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: SPACE.md + 2,
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    borderTopWidth: 1,
    borderColor: C.line,
    ...Platform.select({
      ios: {
        shadowColor: '#0B2530',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
      },
      android: { elevation: 12 },
    }),
  },
  submit: {
    height: 54,
    borderRadius: R.lg,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitLoading: { backgroundColor: C.primaryDark },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700', letterSpacing: 0.1 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md - 2 },
  disabled: { opacity: 0.5 },
});
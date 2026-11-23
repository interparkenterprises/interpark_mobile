// Login.js

import React, { useCallback, useRef, useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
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

import { loginAccount } from '../services/authApi';
import { useAuth } from '../contexts/AuthContext';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS  (identical to GuestMode so the two screens feel like one app)
|--------------------------------------------------------------------------
*/

const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  accentSoft: '#E3FBFD',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
};

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
};

const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  android: { elevation: 4, shadowColor: '#0B2530' },
});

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

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

// The backend returns a readable `error`; ApiError exposes it as `.message`.
const getLoginErrorMessage = (error) => {
  if (error?.data?.useGoogleSignIn) {
    return 'This account was created with Google. Please use "Continue with Google".';
  }
  if (error?.status === 401) return 'Incorrect email or password.';
  if (error?.status === 429) return 'Too many login attempts. Please wait a few minutes and try again.';
  return error?.message || 'Login failed. Please try again.';
};

const validateEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

const FieldLabel = ({ children }) => <Text style={styles.label}>{children}</Text>;

const FieldError = ({ message }) =>
  message ? (
    <View style={styles.fieldError} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle" size={14} color={C.danger} />
      <Text style={styles.fieldErrorText}>{message}</Text>
    </View>
  ) : null;

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function Login({ navigation }) {
  // Space taken by the status bar (top) and gesture / navigation bar (bottom).
  const insets = useSafeAreaInsets();
  // AuthContext holds the signed-in user; Login hands it the new session.
  const { signIn } = useAuth();

  const passwordRef = useRef(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [isPasswordVisible, setPasswordVisible] = useState(false);
  const [focused, setFocused] = useState(null);
  const [errors, setErrors] = useState({ email: '', password: '' });

  const canGoBack = typeof navigation?.canGoBack === 'function' && navigation.canGoBack();

  const goBack = useCallback(() => {
    if (canGoBack) navigation.goBack();
  }, [canGoBack, navigation]);

  const clearError = (field) =>
    setErrors((cur) => (cur[field] ? { ...cur, [field]: '' } : cur));

  /* ---------- Email / password login ---------- */

  const handleLogin = async () => {
    if (loading) return;

    const loginEmail = username.trim().toLowerCase();

    const next = { email: '', password: '' };
    if (!loginEmail) next.email = 'Enter your email address.';
    else if (!validateEmail(loginEmail)) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Enter your password.';

    setErrors(next);

    if (next.email || next.password) {
      if (next.email) return;
      passwordRef.current?.focus();
      return;
    }

    Keyboard.dismiss();
    setLoading(true);

    try {
      // One request: the server checks the password and returns the user + tokens
      // (stored in SecureStore by loginAccount).
      const session = await loginAccount(loginEmail, password);

      if (!session?.user?.role) {
        Alert.alert(
          'Account role missing',
          'Your account was successfully logged in, but no Client or Agent/Landlord role was found. Please contact support.'
        );
        return;
      }

      // Hand the session to AuthContext. No manual navigation: AppNavigator watches
      // isAuthenticated, swaps AuthStack -> AppStack by itself and lands on the right
      // dashboard from user.role. (navigation.replace('ClientDashboard') fails here
      // because that screen only exists inside AppStack.)
      await signIn(session);
    } catch (error) {
      console.error('Login error:', error);
      Alert.alert('Login failed', getLoginErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  /* ---------- Google login ---------- */

  const handleGoogleSignIn = async () => {
    if (googleLoading) return;

    setGoogleLoading(true);

    try {
      Alert.alert(
        'Google login',
        'Google login is not connected yet. Please use your email and password to login.'
      );
    } catch (error) {
      console.error('Google login error:', error);
      Alert.alert('Google login failed', error?.message || 'Unable to sign in with Google.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const busy = loading || googleLoading;

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      {/* Light screen, dark status-bar icons; translucent so the page
          background extends behind the clock and battery icons. */}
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
            {canGoBack ? (
              <TouchableOpacity
                style={[styles.roundBtn, SHADOW_SOFT]}
                onPress={goBack}
                activeOpacity={0.8}
                hitSlop={6}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Go back"
              >
                <Ionicons name="arrow-back" size={20} color={C.ink} />
              </TouchableOpacity>
            ) : (
              <View style={styles.roundBtnSpacer} />
            )}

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
            Welcome back
          </Text>
          <Text style={styles.subheading}>Log in to save homes and contact agents.</Text>

          {/* Credentials card */}
          <View style={[styles.card, SHADOW_SOFT]}>
            <FieldLabel>Email</FieldLabel>
            <View
              style={[
                styles.inputBox,
                focused === 'email' && styles.inputFocused,
                !!errors.email && styles.inputInvalid,
              ]}
            >
              <Ionicons
                name="mail-outline"
                size={19}
                color={focused === 'email' ? C.primary : C.muted}
              />
              <TextInput
                value={username}
                onChangeText={(v) => {
                  setUsername(v);
                  clearError('email');
                }}
                placeholder="you@example.com"
                placeholderTextColor={C.muted}
                style={styles.inputText}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => passwordRef.current?.focus()}
                editable={!loading}
                onFocus={() => setFocused('email')}
                onBlur={() => setFocused(null)}
                accessibilityLabel="Email address"
              />
            </View>
            <FieldError message={errors.email} />

            <View style={styles.passwordLabelRow}>
              <FieldLabel>Password</FieldLabel>
              <TouchableOpacity
                onPress={() => navigation.navigate('ForgotPassword')}
                disabled={loading}
                hitSlop={8}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Forgot password"
              >
                <Text style={styles.linkText}>Forgot password?</Text>
              </TouchableOpacity>
            </View>
            <View
              style={[
                styles.inputBox,
                focused === 'password' && styles.inputFocused,
                !!errors.password && styles.inputInvalid,
              ]}
            >
              <Ionicons
                name="lock-closed-outline"
                size={19}
                color={focused === 'password' ? C.primary : C.muted}
              />
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  clearError('password');
                }}
                placeholder="Enter your password"
                placeholderTextColor={C.muted}
                style={styles.inputText}
                secureTextEntry={!isPasswordVisible}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password"
                textContentType="password"
                returnKeyType="done"
                onSubmitEditing={handleLogin}
                underlineColorAndroid="transparent"
                editable={!loading}
                onFocus={() => setFocused('password')}
                onBlur={() => setFocused(null)}
                accessibilityLabel="Password"
              />
              <TouchableOpacity
                onPress={() => setPasswordVisible((v) => !v)}
                hitSlop={10}
                disabled={loading}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={isPasswordVisible ? 'Hide password' : 'Show password'}
              >
                <Ionicons
                  name={isPasswordVisible ? 'eye-outline' : 'eye-off-outline'}
                  size={21}
                  color={C.muted}
                />
              </TouchableOpacity>
            </View>
            <FieldError message={errors.password} />
          </View>

          {/* Divider */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Google */}
          <TouchableOpacity
            style={[styles.googleButton, SHADOW_SOFT, busy && styles.disabled]}
            onPress={handleGoogleSignIn}
            disabled={busy}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
          >
            {googleLoading ? (
              <ActivityIndicator size="small" color={C.primary} />
            ) : (
              <>
                <Image
                  source={require('../../assets/google-logo-icon.png')}
                  style={styles.googleIcon}
                />
                <Text style={styles.googleButtonText}>Continue with Google</Text>
              </>
            )}
          </TouchableOpacity>

          {/* Register */}
          <TouchableOpacity
            style={styles.registerButton}
            onPress={() => navigation.navigate('Register')}
            disabled={loading}
            activeOpacity={0.7}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="New here? Create an account"
          >
            <Text style={styles.registerText}>
              New to Interpark? <Text style={styles.linkText}>Create an account</Text>
            </Text>
          </TouchableOpacity>

          {canGoBack ? (
            <TouchableOpacity
              style={styles.guestButton}
              onPress={goBack}
              disabled={busy}
              activeOpacity={0.7}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Continue browsing as a guest"
            >
              <Ionicons name="compass-outline" size={16} color={C.body} />
              <Text style={styles.guestText}>Continue browsing as a guest</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>

        {/* Sticky action bar: white, rounded top, sits above the gesture bar */}
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACE.sm) + SPACE.md }]}>
          <TouchableOpacity
            style={[styles.submit, loading && styles.submitLoading]}
            onPress={handleLogin}
            disabled={busy}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ busy: loading, disabled: busy }}
            accessibilityLabel={loading ? 'Logging in' : 'Log in'}
          >
            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#fff" />
                <Text style={styles.submitText}>Logging in…</Text>
              </View>
            ) : (
              <Text style={styles.submitText}>Log in</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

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
  roundBtnSpacer: { width: 42, height: 42 },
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

  /* Card */
  card: {
    marginTop: SPACE.xxl,
    padding: SPACE.lg + 2,
    borderRadius: R.xl,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  label: { ...TYPE.h3, fontSize: 13.5, color: C.ink },
  passwordLabelRow: {
    marginTop: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  /* Inputs */
  inputBox: {
    marginTop: SPACE.sm,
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
  inputInvalid: { borderColor: C.danger, backgroundColor: C.dangerSoft },
  inputText: { flex: 1, fontSize: 15.5, color: C.ink, paddingVertical: 0 },

  fieldError: { marginTop: SPACE.sm - 2, flexDirection: 'row', alignItems: 'center', gap: 5 },
  fieldErrorText: { flex: 1, ...TYPE.caption, color: C.danger },

  /* Links */
  linkText: { fontSize: 13.5, fontWeight: '700', color: C.primary },

  /* Divider */
  dividerRow: {
    marginTop: SPACE.xl,
    marginBottom: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: C.line },
  dividerText: { ...TYPE.caption, color: C.muted },

  /* Google */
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

  /* Register + guest */
  registerButton: { marginTop: SPACE.xl, alignItems: 'center' },
  registerText: { fontSize: 14, color: C.body },
  guestButton: {
    marginTop: SPACE.lg,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: SPACE.xs,
  },
  guestText: { fontSize: 13.5, fontWeight: '600', color: C.body },

  /* Footer */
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
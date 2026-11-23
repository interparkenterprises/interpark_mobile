// src/screens/SubscriptionScreen.js
//
// The paywall. It is rendered ONLY by SubscriptionProvider (inside a Modal), never as
// a tab or stack screen. If it is mounted anywhere else it renders nothing and logs
// a warning in development, so a stray registration in a navigator is easy to find.
//
// New users (access.trialEligible === true) also see a "Start 7-day free trial" button.

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { PaywallHostContext } from '../contexts/PaywallHostContext';
import {
  fetchPaymentStatus,
  fetchSubscriptionPlans,
  startFreeTrial,
  startMpesaCheckout,
} from '../services/subscriptionApi';

const C = {
  primary: '#1B7089',
  primarySoft: '#E3F1F4',
  bg: '#FBFEFE',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#8AA3AB',
  line: '#EAF2F3',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#1E8E5A',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const POLL_FIRST_MS = 3000;
const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 90 * 1000;

const PAID = ['PAID', 'SUCCESS', 'COMPLETED'];
const FAILED = ['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'TIMEOUT'];

const normalizePlan = (p, index) => ({
  id: String(p?.id ?? p?._id ?? index),
  name: p?.name || 'Plan',
  durationDays: Number(p?.durationDays) || 0,
  amount: Number(p?.amount) || 0,
  currency: p?.currency || 'KES',
});

const formatPrice = (plan) => `${plan.currency} ${plan.amount.toLocaleString('en-US')}`;

const getDaysLeft = (access) => {
  if (typeof access?.daysRemaining === 'number') return Math.max(0, access.daysRemaining);
  const end = access?.trialEndsAt ? new Date(access.trialEndsAt).getTime() : NaN;
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - Date.now()) / DAY_MS)) : null;
};

/* 0712 345 678 | +254712345678 | 254712345678 | 712345678  ->  254712345678 */
const toMsisdn = (raw) => {
  let n = String(raw || '').replace(/[^0-9]/g, '');
  if (n.startsWith('0')) n = `254${n.slice(1)}`;
  else if (n.length === 9) n = `254${n}`;
  return /^254[17]\d{8}$/.test(n) ? n : null;
};

/*
 * useSafeAreaInsets() THROWS when no <SafeAreaProvider> is above the component.
 * Reading the context directly returns null instead, so this screen still renders.
 */
const FALLBACK_INSETS = { top: StatusBar.currentHeight || 0, bottom: 0, left: 0, right: 0 };

function PaywallContent({ access, onClose, onPaid }) {
  const insets = useContext(SafeAreaInsetsContext) ?? FALLBACK_INSETS;

  const [plans, setPlans] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');
  // idle | sending | waiting | trialing | success | failed
  const [stage, setStage] = useState('idle');
  const [message, setMessage] = useState('');
  // What the success screen should say: 'payment' | 'trial'
  const [successKind, setSuccessKind] = useState('payment');

  const mountedRef = useRef(true);
  const timerRef = useRef(null);
  // Set while a payment may still complete. "Try again" then re-checks THIS
  // payment instead of sending a second M-Pesa prompt (avoids double charges).
  const pendingPaymentRef = useRef(null);

  const stopTimers = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTimers();
    };
  }, [stopTimers]);

  /* Prefill with the number saved at registration. */
  useEffect(() => {
    AsyncStorage.getItem('userPhoneNumber')
      .then((saved) => {
        if (saved && mountedRef.current) setPhone((cur) => cur || saved);
      })
      .catch(() => {});
  }, []);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = (await fetchSubscriptionPlans()).map(normalizePlan);
      if (!mountedRef.current) return;
      setPlans(list);
      setSelected((cur) => cur ?? (list.find((x) => x.id === 'monthly') || list[0])?.id ?? null);
    } catch (e) {
      if (mountedRef.current) setError(e?.message || 'Could not load plans.');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  // The server decides eligibility (never used a trial, no active plan).
  const trialEligible = access?.trialEligible === true;
  // A brand-new user is not "expired": they simply have not started a trial yet.
  const expired = !!access && access.allowed === false && !trialEligible;
  const daysLeft = getDaysLeft(access);
  const selectedPlan = useMemo(() => plans.find((p) => p.id === selected), [plans, selected]);
  const busy = stage === 'sending' || stage === 'waiting' || stage === 'trialing';

  const title = expired
    ? 'Your free access has ended'
    : trialEligible
    ? 'Start your free week'
    : 'Choose a plan';

  const subtitle = trialEligible
    ? 'Try chat, call and WhatsApp free for 7 days. No payment needed.'
    : expired
    ? 'Subscribe to keep contacting agents and landlords.'
    : daysLeft !== null
    ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} of free access left.`
    : 'Pick the plan that suits you.';

  /* ---------- Free trial ---------- */

  const handleStartTrial = useCallback(async () => {
    if (busy) return;

    setMessage('');
    setStage('trialing');

    try {
      await startFreeTrial();
      if (!mountedRef.current) return;

      setSuccessKind('trial');
      setStage('success');
      // onPaid refreshes access in SubscriptionProvider and resolves ensureAccess() as true,
      // so the user's original tap (Chat / Call / WhatsApp) continues.
      timerRef.current = setTimeout(() => onPaid?.(), 1400);
    } catch (e) {
      if (!mountedRef.current) return;
      setStage('idle');
      setMessage(
        e?.status === 409
          ? 'You have already used your free trial. Please choose a plan below.'
          : e?.message || 'Could not start your free trial. Please try again.'
      );
    }
  }, [busy, onPaid]);

  /* ---------- Payment ---------- */

  const pollPayment = useCallback(
    (paymentId) => {
      pendingPaymentRef.current = paymentId;
      const startedAt = Date.now();

      const tick = async () => {
        if (!mountedRef.current) return;

        let payment = null;
        try {
          payment = await fetchPaymentStatus(paymentId);
        } catch {
          // Transient network error: keep polling until the timeout.
        }
        if (!mountedRef.current) return;

        const status = String(payment?.status || '').toUpperCase();

        if (PAID.includes(status)) {
          pendingPaymentRef.current = null;
          setSuccessKind('payment');
          setStage('success');
          timerRef.current = setTimeout(() => onPaid?.(), 1400);
          return;
        }
        if (FAILED.includes(status)) {
          pendingPaymentRef.current = null;
          setStage('failed');
          setMessage(payment?.reason || 'The payment was not completed. You have not been charged.');
          return;
        }

        // The status was checked just above, so a late success is never missed.
        if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
          setStage('failed'); // pendingPaymentRef stays set: "Check payment status" re-checks it
          setMessage(
            'We have not received a confirmation yet. If you entered your PIN, M-Pesa may still be processing. Tap "Check payment status" in a moment. Do not pay again yet.'
          );
          return;
        }
        timerRef.current = setTimeout(tick, POLL_INTERVAL_MS);
      };

      timerRef.current = setTimeout(tick, POLL_FIRST_MS);
    },
    [onPaid]
  );

  const handlePay = useCallback(async () => {
    if (busy || !selectedPlan) return;

    const msisdn = toMsisdn(phone);
    if (!msisdn) {
      setPhoneError('Enter a valid Safaricom number, e.g. 0712 345 678.');
      return;
    }

    setPhoneError('');
    setMessage('');
    setStage('sending');

    try {
      const res = await startMpesaCheckout({ planId: selectedPlan.id, phone: msisdn });
      const paymentId = res?.paymentId ?? res?.payment?.id;
      if (!paymentId) throw new Error('Payment could not be started. Please try again.');
      if (!mountedRef.current) return;

      setStage('waiting');
      pollPayment(paymentId);
    } catch (e) {
      if (!mountedRef.current) return;
      setStage('idle');
      setMessage(
        e?.status === 404
          ? 'M-Pesa payments are not available yet. Please try again later.'
          : e?.message || 'Payment could not be started. Please try again.'
      );
    }
  }, [busy, selectedPlan, phone, pollPayment]);

  const retry = useCallback(() => {
    stopTimers();
    setMessage('');

    // A payment may still be going through: check it again, don't start a new one.
    if (pendingPaymentRef.current) {
      setStage('waiting');
      pollPayment(pendingPaymentRef.current);
      return;
    }
    setStage('idle');
  }, [stopTimers, pollPayment]);

  /* ---------- Render ---------- */

  const payLabel =
    stage === 'sending'
      ? 'Sending request…'
      : stage === 'waiting'
      ? 'Waiting for M-Pesa…'
      : selectedPlan
      ? `Pay ${formatPrice(selectedPlan)} with M-Pesa`
      : 'Select a plan';

  const retryLabel = pendingPaymentRef.current ? 'Check payment status' : 'Try again';

  const renderBody = () => {
    if (stage === 'success') {
      const isTrial = successKind === 'trial';
      return (
        <View style={styles.center}>
          <View style={[styles.statusIcon, { backgroundColor: '#E6F6EE' }]}>
            <Ionicons name="checkmark-circle" size={44} color={C.success} />
          </View>
          <Text style={styles.statusTitle}>
            {isTrial ? 'Your 7-day free trial has started' : 'Payment received'}
          </Text>
          <Text style={styles.centerText}>
            {isTrial
              ? 'You can now chat, call and WhatsApp agents. Taking you back…'
              : 'Your access is now active. Taking you back…'}
          </Text>
        </View>
      );
    }

    if (loading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
          <Text style={styles.centerText}>Loading plans…</Text>
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.center}>
          <View style={[styles.statusIcon, { backgroundColor: C.dangerSoft }]}>
            <Ionicons name="cloud-offline-outline" size={30} color={C.danger} />
          </View>
          <Text style={styles.statusTitle}>Couldn't load plans</Text>
          <Text style={styles.centerText}>{error}</Text>
          <TouchableOpacity
            style={styles.retry}
            onPress={loadPlans}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (plans.length === 0) {
      return (
        <View style={styles.center}>
          <Text style={styles.centerText}>No plans are available right now.</Text>
        </View>
      );
    }

    return (
      <ScrollView
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {trialEligible ? (
          <>
            <TouchableOpacity
              style={[styles.trialBtn, busy && styles.payBtnDisabled]}
              onPress={handleStartTrial}
              disabled={busy}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy: stage === 'trialing' }}
              accessibilityLabel="Start 7-day free trial"
            >
              {stage === 'trialing' ? (
                <ActivityIndicator size="small" color="#fff" style={{ marginRight: 10 }} />
              ) : (
                <Ionicons name="gift-outline" size={19} color="#fff" style={{ marginRight: 8 }} />
              )}
              <Text style={styles.payText}>
                {stage === 'trialing' ? 'Starting trial…' : 'Start 7-day free trial'}
              </Text>
            </TouchableOpacity>

            <Text style={styles.orText}>or subscribe now</Text>
          </>
        ) : null}

        {plans.map((plan) => {
          const active = plan.id === selected;
          return (
            <TouchableOpacity
              key={plan.id}
              style={[styles.card, active && styles.cardActive]}
              onPress={() => setSelected(plan.id)}
              disabled={busy}
              activeOpacity={0.85}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, disabled: busy }}
              accessibilityLabel={`${plan.name}, ${plan.durationDays} days, ${formatPrice(plan)}`}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.planName}>{plan.name}</Text>
                {plan.durationDays ? (
                  <Text style={styles.planDays}>{plan.durationDays} days of access</Text>
                ) : null}
              </View>
              <Text style={styles.price}>{formatPrice(plan)}</Text>
              <Ionicons
                name={active ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={active ? C.primary : C.muted}
                style={{ marginLeft: 12 }}
              />
            </TouchableOpacity>
          );
        })}

        <Text style={styles.label}>M-Pesa phone number</Text>
        <View style={[styles.inputBox, !!phoneError && styles.inputError]}>
          <Ionicons name="call-outline" size={18} color={phoneError ? C.danger : C.muted} />
          <TextInput
            value={phone}
            onChangeText={(v) => {
              setPhone(v);
              if (phoneError) setPhoneError('');
            }}
            placeholder="0712 345 678"
            placeholderTextColor={C.muted}
            keyboardType="phone-pad"
            editable={!busy}
            style={styles.input}
            accessibilityLabel="M-Pesa phone number"
          />
        </View>
        {phoneError ? (
          <Text style={styles.errorText}>{phoneError}</Text>
        ) : (
          <Text style={styles.helpText}>
            You will get an M-Pesa prompt on this number. Enter your PIN to pay.
          </Text>
        )}

        {stage === 'waiting' ? (
          <View style={styles.notice}>
            <ActivityIndicator size="small" color={C.primary} />
            <Text style={styles.noticeText}>
              Check your phone and enter your M-Pesa PIN. This usually takes a few seconds.
            </Text>
          </View>
        ) : null}

        {message ? (
          <View style={[styles.notice, styles.noticeError]}>
            <Ionicons name="alert-circle" size={18} color={C.danger} />
            <Text style={[styles.noticeText, { color: C.danger }]}>{message}</Text>
          </View>
        ) : null}
      </ScrollView>
    );
  };

  const showPay = stage !== 'success' && !loading && !error && plans.length > 0;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.primary} />

      <View style={[styles.header, { paddingTop: insets.top + 20 }]}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>

      {renderBody()}

      <View style={[styles.footer, { paddingBottom: insets.bottom + 14 }]}>
        {showPay ? (
          stage === 'failed' ? (
            <TouchableOpacity
              style={styles.payBtn}
              onPress={retry}
              accessibilityRole="button"
              accessibilityLabel={retryLabel}
            >
              <Text style={styles.payText}>{retryLabel}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.payBtn, (busy || !selectedPlan) && styles.payBtnDisabled]}
              onPress={handlePay}
              disabled={busy || !selectedPlan}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || !selectedPlan, busy }}
              accessibilityLabel={payLabel}
            >
              {stage === 'sending' || stage === 'waiting' ? (
                <ActivityIndicator size="small" color="#fff" style={{ marginRight: 10 }} />
              ) : null}
              <Text style={styles.payText}>{payLabel}</Text>
            </TouchableOpacity>
          )
        ) : null}

        {stage !== 'success' ? (
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            hitSlop={8}
            disabled={stage === 'sending' || stage === 'trialing'}
            accessibilityRole="button"
            accessibilityLabel="Not now"
          >
            <Text style={styles.close}>Not now</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

/*
 * Public component. Renders the paywall only inside SubscriptionProvider's Modal.
 * Anywhere else (a tab, a stack screen) it renders nothing, so the tab bar can
 * never appear around it.
 */
export default function SubscriptionScreen(props) {
  const inHost = useContext(PaywallHostContext);

  if (!inHost) {
    if (__DEV__) {
      console.warn(
        'SubscriptionScreen was rendered outside SubscriptionProvider. ' +
          'Remove it from your navigator/screens; the paywall opens through ensureAccess().'
      );
    }
    return null;
  }

  return <PaywallContent {...props} />;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { backgroundColor: C.primary, paddingHorizontal: 24, paddingBottom: 24 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800' },
  subtitle: { color: 'rgba(255,255,255,0.85)', marginTop: 6, fontSize: 14.5, lineHeight: 21 },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  centerText: { marginTop: 10, textAlign: 'center', fontSize: 14.5, lineHeight: 21, color: C.body },
  statusIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTitle: {
    marginTop: 14,
    fontSize: 18,
    fontWeight: '800',
    color: C.ink,
    textAlign: 'center',
  },
  retry: {
    marginTop: 18,
    paddingHorizontal: 24,
    height: 46,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },

  list: { padding: 16, paddingBottom: 28 },

  /* Free trial */
  trialBtn: {
    flexDirection: 'row',
    backgroundColor: C.success,
    borderRadius: 12,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orText: {
    textAlign: 'center',
    color: C.muted,
    fontSize: 12.5,
    fontWeight: '600',
    marginVertical: 14,
  },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: C.line,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    backgroundColor: C.surface,
  },
  cardActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  planName: { fontSize: 17, fontWeight: '700', color: C.ink },
  planDays: { color: C.body, marginTop: 2, fontSize: 13.5 },
  price: { fontSize: 17, fontWeight: '800', color: C.primary },

  label: { marginTop: 10, marginBottom: 8, fontSize: 13.5, fontWeight: '700', color: C.ink },
  inputBox: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.surface,
  },
  inputError: { borderColor: C.danger, backgroundColor: C.dangerSoft },
  input: { flex: 1, fontSize: 15.5, color: C.ink, paddingVertical: 0 },
  helpText: { marginTop: 6, fontSize: 12.5, lineHeight: 18, color: C.muted },
  errorText: { marginTop: 6, fontSize: 12.5, fontWeight: '600', color: C.danger },

  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    padding: 14,
    borderRadius: 12,
    backgroundColor: C.primarySoft,
  },
  noticeError: { backgroundColor: C.dangerSoft },
  noticeText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: C.body },

  footer: {
    paddingHorizontal: 16,
    paddingTop: 14,
    alignItems: 'center',
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  payBtn: {
    flexDirection: 'row',
    backgroundColor: C.primary,
    borderRadius: 12,
    height: 50,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  payBtnDisabled: { backgroundColor: '#9bb7c4' },
  payText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  closeBtn: { marginTop: 12, paddingVertical: 4 },
  close: { color: C.body, fontSize: 15, fontWeight: '600' },
});
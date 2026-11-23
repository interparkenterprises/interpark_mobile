// src/contexts/SubscriptionContext.js
//
// Hosts the paywall. Browsing is never gated; contact actions are:
//
//   if (!(await ensureAccess())) return;   // before Chat / Call / WhatsApp
//
// Mount order in App.js:  SafeAreaProvider > AuthProvider > SubscriptionProvider

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import SubscriptionScreen from '../screens/SubscriptionScreen';
import { PaywallHostContext } from './PaywallHostContext';
import { fetchAccessStatus } from '../services/subscriptionApi';
import { onPaywall } from '../services/paywallEvents';
import { useAuth } from './AuthContext';

const SubscriptionContext = createContext(null);

export const useSubscription = () => {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    throw new Error('useSubscription must be used within a SubscriptionProvider');
  }
  return ctx;
};

const ACCESS_CACHE_MS = 60 * 1000;

export function SubscriptionProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || null;

  const [visible, setVisible] = useState(false);
  const [access, setAccess] = useState(null);

  const visibleRef = useRef(false);
  const blockedRef = useRef(false); // true after a 402 / negative check, until paid
  const accessRef = useRef(null);
  const allowedAtRef = useRef(0);
  const waitersRef = useRef([]);

  const settleWaiters = useCallback((result) => {
    const waiters = waitersRef.current;
    waitersRef.current = [];
    waiters.forEach((resolve) => resolve(result));
  }, []);

  const openPaywall = useCallback((nextAccess) => {
    const value = { ...(nextAccess || {}), allowed: false };
    accessRef.current = value;
    setAccess(value);
    if (!visibleRef.current) {
      visibleRef.current = true;
      setVisible(true);
    }
  }, []);

  const closePaywall = useCallback(() => {
    visibleRef.current = false;
    setVisible(false);
  }, []);

  /* Backend answered 402 on any request. A 402 body may lack trialEligible,
     so merge in the real status before showing the paywall. */
  useEffect(
    () =>
      onPaywall(async (payload) => {
        blockedRef.current = true;
        allowedAtRef.current = 0;
        let next = payload;
        try {
          next = { ...(payload || {}), ...(await fetchAccessStatus()) };
        } catch {
          /* show the paywall with whatever we have */
        }
        openPaywall(next);
      }),
    [openPaywall]
  );

  /* Different account (or logout): forget everything. */
  useEffect(() => {
    blockedRef.current = false;
    allowedAtRef.current = 0;
    accessRef.current = null;
    setAccess(null);
    closePaywall();
    settleWaiters(false);
  }, [userId, closePaywall, settleWaiters]);

  /* Silent check: updates `access`, never opens the paywall. Returns true/false/null. */
  const refreshAccess = useCallback(async () => {
    try {
      const status = await fetchAccessStatus();
      accessRef.current = status;
      setAccess(status);
      if (status.allowed) {
        blockedRef.current = false;
        allowedAtRef.current = Date.now();
      } else {
        blockedRef.current = true;
        allowedAtRef.current = 0;
      }
      return status.allowed;
    } catch (error) {
      console.warn('SubscriptionContext: refreshAccess failed:', error?.message || error);
      return null;
    }
  }, []);

  const ensureAccess = useCallback(async () => {
    if (Date.now() - allowedAtRef.current < ACCESS_CACHE_MS) return true;

    try {
      const status = await fetchAccessStatus();
      if (status.allowed) {
        blockedRef.current = false;
        allowedAtRef.current = Date.now();
        accessRef.current = status;
        setAccess({ ...status, allowed: true });
        return true;
      }
      blockedRef.current = true;
      allowedAtRef.current = 0;
      accessRef.current = status;
    } catch (error) {
      // Offline / 5xx: fall back to what we know. The server still enforces with a 402.
      console.warn('SubscriptionContext: access check failed:', error?.message || error);
    }

    if (!blockedRef.current) return true;

    return new Promise((resolve) => {
      waitersRef.current.push(resolve);
      openPaywall(accessRef.current);
    });
  }, [openPaywall]);

  /* Called by the paywall after a payment OR a started trial. */
  const handlePaid = useCallback(() => {
    blockedRef.current = false;
    allowedAtRef.current = Date.now();
    accessRef.current = { allowed: true };
    setAccess({ allowed: true });
    closePaywall();
    settleWaiters(true);
  }, [closePaywall, settleWaiters]);

  const handleClose = useCallback(() => {
    closePaywall();
    settleWaiters(false);
  }, [closePaywall, settleWaiters]);

  const value = useMemo(
    () => ({
      access,
      isPaywallVisible: visible,
      ensureAccess,
      refreshAccess,
      showPaywall: openPaywall,
    }),
    [access, visible, ensureAccess, refreshAccess, openPaywall]
  );

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
      <Modal
        visible={visible}
        animationType="slide"
        onRequestClose={handleClose}
        statusBarTranslucent
      >
        <SafeAreaProvider>
          {/* Without this provider, SubscriptionScreen renders null (blank modal). */}
          <PaywallHostContext.Provider value={true}>
            <SubscriptionScreen access={access} onClose={handleClose} onPaid={handlePaid} />
          </PaywallHostContext.Provider>
        </SafeAreaProvider>
      </Modal>
    </SubscriptionContext.Provider>
  );
}

export default SubscriptionContext;
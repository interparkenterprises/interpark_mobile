import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { Alert, Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import SubscriptionScreen from '../screens/SubscriptionScreen';
import { PaywallHostContext } from './PaywallHostContext';
import { useAuth } from './AuthContext';                       // NEW
import { isSubscriptionExempt } from '../utils/roles';         // NEW
import { onPaywall } from '../services/paywallEvents';
import { fetchAccessStatus } from '../services/subscriptionApi';

const SubscriptionContext = createContext(null);



export function SubscriptionProvider({ children }) {
  const { user } = useAuth();                                  // NEW
  const exempt = isSubscriptionExempt(user);  
  console.log('SUB PROVIDER ->', JSON.stringify(user), 'exempt:', exempt);
                 // NEW

  const [access, setAccess] = useState(null);
  const [visible, setVisible] = useState(false);

  const accessRef = useRef(null);
  const pendingRef = useRef(null);

  const refreshAccess = useCallback(async () => {
    const next = await fetchAccessStatus();
    accessRef.current = next;
    setAccess(next);
    return next;
  }, []);

  const openPaywall = useCallback(() => {
    if (exempt) return Promise.resolve(true);                  // NEW: never show for agents
    if (pendingRef.current) return pendingRef.current.promise;

    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    pendingRef.current = { promise, resolve };
    setVisible(true);
    return promise;
  }, [exempt]);

  const finish = useCallback((result) => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    setVisible(false);
    pending?.resolve(result);
  }, []);

  const handlePaid = useCallback(async () => {
    try { await refreshAccess(); } catch { /* the server is the source of truth anyway */ }
    finish(true);
  }, [refreshAccess, finish]);

  const handleClose = useCallback(() => finish(false), [finish]);

  const ensureAccess = useCallback(async () => {
    if (exempt) return true;                                   // NEW: no API call, no paywall

    let current;
    try {
      current = await refreshAccess();
    } catch {
      current = accessRef.current;
      if (!current) {
        Alert.alert('Connection problem', 'We could not verify your subscription. Check your connection and try again.');
        return false;
      }
    }
    if (current?.allowed) return true;
    return openPaywall();
  }, [exempt, refreshAccess, openPaywall]);

  useEffect(() => onPaywall(() => { openPaywall(); }), [openPaywall]);

  /* Load status on mount so banners have data. Skipped for agents/landlords. */
  useEffect(() => {
    if (exempt) {                                              // NEW
      accessRef.current = null;
      setAccess(null);
      return;
    }
    refreshAccess().catch(() => {});
  }, [exempt, refreshAccess]);

  const value = useMemo(
    () => ({
      access,
      ensureAccess,
      refreshAccess,
      exempt,                                                  // NEW: banners can hide on this
      hasAccess: exempt || !!access?.allowed,                  // CHANGED
    }),
    [access, ensureAccess, refreshAccess, exempt]
  );

  return (
    <SubscriptionContext.Provider value={value}>
      {children}

      <Modal
        visible={visible && !exempt}                           // CHANGED
        animationType="slide"
        statusBarTranslucent
        onRequestClose={handleClose}
      >
        <SafeAreaProvider>
          <PaywallHostContext.Provider value={true}>
            <SubscriptionScreen access={access} onClose={handleClose} onPaid={handlePaid} />
          </PaywallHostContext.Provider>
        </SafeAreaProvider>
      </Modal>
    </SubscriptionContext.Provider>
  );
}

export const useSubscription = () => {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) throw new Error('useSubscription must be used inside <SubscriptionProvider>');
  return ctx;
};

export default SubscriptionProvider;
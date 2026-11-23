// src/contexts/PaywallHostContext.js
//
// true only inside the paywall Modal that SubscriptionProvider renders.
// SubscriptionScreen checks it so it can never appear inside a tab or stack.

import { createContext } from 'react';

export const PaywallHostContext = createContext(false);

export default PaywallHostContext;
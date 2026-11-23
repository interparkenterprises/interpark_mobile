// src/services/subscriptionApi.js
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

// No token handling here: services/axiosSetup (installed by AuthContext) adds the
// Bearer token to every call to our API and refreshes it on a 401.

// Throws Error with `.status` (the screen checks 404 and 409) and the server's message.
const request = async (method, path, data) => {
  try {
    const res = await axios({
      method,
      url: `${API_BASE_URL}/api/subscriptions${path}`,
      data,
      timeout: 15000,
    });
    return res.data;
  } catch (err) {
    const body = err?.response?.data;
    const e = new Error(body?.error || body?.message || err?.message || 'Request failed.');
    e.status = err?.response?.status;
    e.data = body;
    throw e;
  }
};

/* -> { allowed, trialEligible, trialActive, daysRemaining, ... } */
export async function fetchAccessStatus() {
  const data = await request('get', '/status');
  return data?.access ?? data;
}

export async function fetchSubscriptionPlans() {
  const data = await request('get', '/plans');
  const plans = data?.plans ?? data;
  return Array.isArray(plans) ? plans : [];
}

/* Starts the one-time free trial. Rejects with status 409 if already used. */
export async function startFreeTrial() {
  const data = await request('post', '/trial/start');
  return data?.access ?? data;
}

/* Body field names must match payment.controller.js (planId, phone). */
export async function startMpesaCheckout({ planId, phone }) {
  return request('post', '/mpesa/checkout', { planId, phone });
}

export async function fetchPaymentStatus(paymentId) {
  const data = await request('get', `/payments/${encodeURIComponent(paymentId)}`);
  return data?.payment ?? data;
}
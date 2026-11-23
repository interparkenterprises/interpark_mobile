// services/adminApi.js
//
// API calls for the admin verification screen.
//
// ADAPT THESE TWO THINGS TO YOUR BACKEND:
//   1. The import below: point it at the same axios-style client your other
//      services (authApi, propertiesApi) use. It must attach the access token.
//   2. The endpoint paths / response shape (documented next to each function).
//
// The server MUST enforce the ADMIN role on every one of these routes. Hiding
// the screen in the app is only a convenience, never the security check.

import apiClient from './apiClient'; // <-- change to your client

export const VERIFICATION_STATUS = {
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
};

/*
 * GET /admin/verifications?status=PENDING&search=jane&page=1&limit=20
 *
 * Expected response:
 * {
 *   items: [{
 *     id, fullName, username, email, phoneNumber,
 *     accountType: 'AGENT' | 'LANDLORD',
 *     agencyName, agentNumber, city, nationalIdOrPassport,
 *     verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED',
 *     rejectionReason, createdAt, reviewedAt
 *   }],
 *   hasMore: boolean,
 *   counts: { pending: number, verified: number, rejected: number }
 * }
 */
export async function fetchVerifications({ status, search = '', page = 1, limit = 20 }) {
  const res = await apiClient.get('/admin/verifications', {
    params: { status, search: search || undefined, page, limit },
  });

  const data = res?.data || {};
  return {
    items: Array.isArray(data.items) ? data.items : [],
    hasMore: !!data.hasMore,
    counts: {
      pending: Number(data.counts?.pending) || 0,
      verified: Number(data.counts?.verified) || 0,
      rejected: Number(data.counts?.rejected) || 0,
    },
  };
}

/* POST /admin/verifications/:id/approve  ->  updated applicant (or { ok: true }) */
export async function approveVerification(id) {
  const res = await apiClient.post(`/admin/verifications/${encodeURIComponent(id)}/approve`);
  return res?.data;
}

/* POST /admin/verifications/:id/reject  { reason }  ->  updated applicant (or { ok: true }) */
export async function rejectVerification(id, reason) {
  const res = await apiClient.post(`/admin/verifications/${encodeURIComponent(id)}/reject`, {
    reason,
  });
  return res?.data;
}
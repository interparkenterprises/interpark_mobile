// src/services/propertiesApi.js  (NEW)
// Public property reads from our own backend (PostgreSQL). Replaces the direct
// Firestore queries in GuestMode, PropertiesList, PropertyDetailKit and ChatRooms.
//
// These endpoints are public, so guests can call them. If the user is signed in,
// the axios interceptor in services/axiosSetup.js adds the Bearer token by itself.
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

const TIMEOUT = 20000;

/**
 * One page of listings, newest first.
 * @returns {Promise<{ properties: object[], hasMore: boolean, nextCursor: string|null }>}
 */
export const fetchPropertiesPage = async ({ limit = 20, cursor = null } = {}) => {
  const res = await axios.get(`${API_BASE_URL}/api/properties`, {
    params: { limit, ...(cursor ? { cursor } : {}) },
    timeout: TIMEOUT,
  });
  const data = res.data || {};
  return {
    properties: Array.isArray(data.properties) ? data.properties : [],
    hasMore: !!data.hasMore,
    nextCursor: data.nextCursor || null,
  };
};

/** One listing by id. Returns null when it does not exist. */
export const fetchPropertyById = async (propertyId) => {
  try {
    const res = await axios.get(`${API_BASE_URL}/api/properties/${encodeURIComponent(propertyId)}`, {
      timeout: TIMEOUT,
    });
    return res.data || null;
  } catch (err) {
    if (err?.response?.status === 404) return null;
    throw err;
  }
};

/** Every listing of one agent / landlord. */
export const fetchAgentProperties = async (agentLandlordId) => {
  const res = await axios.get(
    `${API_BASE_URL}/api/properties/agent/${encodeURIComponent(agentLandlordId)}`,
    { timeout: TIMEOUT }
  );
  return Array.isArray(res.data?.properties) ? res.data.properties : [];
};

/** Titles for a list of property ids (used by chat lists). */
export const fetchPropertyTitles = async (propertyIds) => {
  const res = await axios.post(
    `${API_BASE_URL}/api/properties/titles`,
    { propertyIds },
    { timeout: TIMEOUT }
  );
  return Array.isArray(res.data?.titles) ? res.data.titles : [];
};
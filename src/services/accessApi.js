

import axios from 'axios';
import { API_BASE_URL } from '../config/api';

export const ACCESS_PATH = '/api/subscriptions/status';

export async function fetchAccessStatus() {
  try {
    const { data } = await axios.get(`${API_BASE_URL}${ACCESS_PATH}`, { timeout: 10000 });
    const access = data?.access || {};
    return { ...access, allowed: access.allowed === true };
  } catch (error) {
    if (error?.response?.status === 402) {
      return { ...(error.response.data || {}), allowed: false };
    }
    throw error;
  }
}
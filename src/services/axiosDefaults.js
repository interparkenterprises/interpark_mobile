
import axios from 'axios';

const DEFAULT_TIMEOUT_MS = 15000;

if (!axios.defaults.timeout) {
  axios.defaults.timeout = DEFAULT_TIMEOUT_MS;
}

export default DEFAULT_TIMEOUT_MS;
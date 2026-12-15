import axios from "axios";
import {
  clearLearnerSession,
  getLearnerToken,
  getLearnerUser,
  setLearnerSession,
} from "../../leave/leaveApi";
import { normalizeApiError } from "../../trainer/services/trainerApi";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:5000";

const learnerPortalHttp = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

learnerPortalHttp.interceptors.request.use((config) => {
  const token = getLearnerToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export {
  clearLearnerSession,
  getLearnerToken,
  getLearnerUser,
  setLearnerSession,
};

export async function fetchLearnerProfile() {
  const endpoint = "/api/learner/profile";
  try {
    const res = await learnerPortalHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchLearnerDashboard(params = {}) {
  const endpoint = "/api/learner/dashboard";
  try {
    const res = await learnerPortalHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchLearnerAttendance(params = {}) {
  const endpoint = "/api/learner/attendance";
  try {
    const res = await learnerPortalHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchLearnerCalendar(params = {}) {
  const endpoint = "/api/learner/calendar";
  try {
    const res = await learnerPortalHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function cancelLearnerLeave(leaveId) {
  const endpoint = `/api/learner/leave/${leaveId}/cancel`;
  try {
    const res = await learnerPortalHttp.put(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PUT ${endpoint}`);
  }
}

export async function changeLearnerPassword(payload) {
  const endpoint = "/api/learner/change-password";
  try {
    const res = await learnerPortalHttp.post(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

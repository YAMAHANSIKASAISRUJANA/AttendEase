import axios from "axios";
import { normalizeApiError } from "../trainer/services/trainerApi";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:5000";

const LEARNER_TOKEN_KEY = "learnerToken";
const LEARNER_USER_KEY = "learnerUser";
const ADMIN_TOKEN_KEY = "adminToken";
const ADMIN_USER_KEY = "adminUser";

export function getLearnerToken() {
  return localStorage.getItem(LEARNER_TOKEN_KEY);
}

export function getLearnerUser() {
  const raw = localStorage.getItem(LEARNER_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setLearnerSession(token, user) {
  if (token) localStorage.setItem(LEARNER_TOKEN_KEY, token);
  if (user) localStorage.setItem(LEARNER_USER_KEY, JSON.stringify(user));
}

export function clearLearnerSession() {
  localStorage.removeItem(LEARNER_TOKEN_KEY);
  localStorage.removeItem(LEARNER_USER_KEY);
}

export function getAdminToken() {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function getAdminUser() {
  const raw = localStorage.getItem(ADMIN_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setAdminSession(token, user) {
  if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
  if (user) localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(user));
}

export function clearAdminSession() {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  localStorage.removeItem(ADMIN_USER_KEY);
}

const learnerHttp = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: { "Content-Type": "application/json" },
});

learnerHttp.interceptors.request.use((config) => {
  const token = getLearnerToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const adminHttp = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: { "Content-Type": "application/json" },
});

adminHttp.interceptors.request.use((config) => {
  const token = getAdminToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export async function loginLearner({ email, password }) {
  const endpoint = "/api/auth/learner/login";
  try {
    const res = await learnerHttp.post(endpoint, { email, password });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function requestLearnerPasswordReset({ email }) {
  const endpoint = "/api/auth/forgot-password";
  try {
    const res = await learnerHttp.post(endpoint, { email });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function resetLearnerPassword({
  token,
  new_password,
  confirm_password,
}) {
  const endpoint = "/api/auth/reset-password";
  try {
    const res = await learnerHttp.post(endpoint, {
      token,
      new_password,
      confirm_password,
    });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function fetchLearnerLeaves() {
  const endpoint = "/api/learner/leave";
  try {
    const res = await learnerHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchLearnerLeaveDetail(leaveId) {
  const endpoint = `/api/learner/leave/${leaveId}`;
  try {
    const res = await learnerHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function submitLearnerLeave(payload) {
  const endpoint = "/api/learner/leave";
  try {
    const res = await learnerHttp.post(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function loginAdmin({ email, password }) {
  const endpoint = "/api/auth/admin/login";
  try {
    const res = await adminHttp.post(endpoint, { email, password });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function fetchAdminLeaveRequests(params = {}) {
  const endpoint = "/api/admin/leave-requests";
  try {
    const res = await adminHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function decideAdminLeaveRequest(leaveId, payload) {
  const endpoint = `/api/admin/leave-requests/${leaveId}/decision`;
  try {
    const res = await adminHttp.put(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PUT ${endpoint}`);
  }
}

export async function fetchOfficialLeavePermissions() {
  const endpoint = "/api/admin/official-leave-permissions";
  try {
    const res = await adminHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function createOfficialLeavePermission(payload) {
  const endpoint = "/api/admin/official-leave-permissions";
  try {
    const res = await adminHttp.post(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function fetchAdminEnrolledLearners() {
  const endpoint = "/api/admin/learners";
  try {
    const res = await adminHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

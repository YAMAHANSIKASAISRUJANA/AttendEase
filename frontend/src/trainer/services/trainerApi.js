import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:5000";

const TOKEN_STORAGE_KEYS = ["token", "access_token", "authToken", "jwt"];
const USER_STORAGE_KEYS = ["user", "authUser", "trainerUser"];

/**
 * Retrieve the JWT token stored by the authentication module without inventing credentials.
 */
export function getAuthToken() {
  for (const key of TOKEN_STORAGE_KEYS) {
    const value = localStorage.getItem(key);
    if (value) {
      return value;
    }
  }
  return null;
}

/**
 * Retrieve cached user display metadata if set by login flow.
 */
export function getStoredUser() {
  for (const key of USER_STORAGE_KEYS) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    } catch {
      // Ignore malformed JSON in localStorage
    }
  }
  return null;
}

/**
 * Store authenticated JWT token and trainer metadata returned by /api/auth/login.
 */
export function setAuthSession(token, trainer) {
  if (token) {
    localStorage.setItem("token", token);
  }
  if (trainer && typeof trainer === "object") {
    localStorage.setItem("trainerUser", JSON.stringify(trainer));
  }
}

/**
 * Clear session tokens and user metadata on logout.
 */
export function clearAuthSession() {
  for (const key of TOKEN_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
  for (const key of USER_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
}

const trainerHttp = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

trainerHttp.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Normalize Axios errors into actionable UI error states.
 */
export function normalizeApiError(error, endpointLabel) {
  if (!error.response) {
    return {
      kind: "network",
      status: null,
      endpoint: endpointLabel,
      message:
        "Unable to reach the backend server. Confirm the Flask API is running on " +
        API_BASE_URL +
        ".",
    };
  }

  const { status, data } = error.response;
  const serverMessage =
    data?.error || data?.message || error.message || "Request failed";

  if (status === 401 || status === 403) {
    return {
      kind: "auth",
      status,
      mustChangePassword: Boolean(data?.must_change_password),
      endpoint: endpointLabel,
      message:
        data?.error ||
        data?.message ||
        (status === 401
          ? "Authentication required. Please sign in again."
          : "Access denied. You do not have permission to access this resource."),
    };
  }

  if (status === 404) {
    return {
      kind: "missing_endpoint",
      status,
      endpoint: endpointLabel,
      message: `Backend endpoint ${endpointLabel} is not implemented yet (404).`,
    };
  }

  return {
    kind: "server",
    status,
    endpoint: endpointLabel,
    message: serverMessage,
  };
}

/**
 * Authenticate a trainer against POST /api/auth/login.
 */
export async function loginTrainer({ email, password }) {
  const endpoint = "/api/auth/login";
  try {
    const response = await trainerHttp.post(endpoint, { email, password });
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `POST ${endpoint}`);
  }
}

/**
 * Fetch Trainer Dashboard overview summary, assigned batches, recent activity,
 * and pending leave requests for the authenticated trainer.
 */
export async function fetchTrainerDashboard(params = {}) {
  const endpoint = "/api/trainer/dashboard";
  try {
    const response = await trainerHttp.get(endpoint, { params });
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

/**
 * Fetch only the training batches assigned to the authenticated trainer.
 */
export async function fetchAssignedBatches(params = {}) {
  const endpoint = "/api/trainer/batches";
  try {
    const response = await trainerHttp.get(endpoint, { params });
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

/**
 * Fetch learners belonging to a specific assigned batch (trainer-scoped).
 */
export async function fetchBatchStudents(batchId, params = {}) {
  const endpoint = `/api/trainer/batches/${batchId}/students`;
  try {
    const response = await trainerHttp.get(endpoint, { params });
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

/**
 * Fetch trainer-scoped attendance records (plus optional holiday & approved-leave
 * context when batch_id and attendance_date are provided).
 */
export async function fetchTrainerAttendance(params = {}) {
  const endpoint = "/api/trainer/attendance";
  try {
    const response = await trainerHttp.get(endpoint, { params });
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

/**
 * Submit daily attendance records for an assigned batch and date.
 */
export async function submitTrainerAttendance(payload) {
  const endpoint = "/api/trainer/attendance";
  try {
    const response = await trainerHttp.post(endpoint, payload);
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `POST ${endpoint}`);
  }
}

/**
 * Correct an existing attendance record with a mandatory correction_reason.
 */
export async function correctTrainerAttendance(attendanceId, payload) {
  const endpoint = `/api/trainer/attendance/${attendanceId}`;
  try {
    const response = await trainerHttp.put(endpoint, payload);
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `PUT ${endpoint}`);
  }
}

/**
 * Fetch immutable correction audit logs for a specific attendance record.
 */
export async function fetchAttendanceCorrections(attendanceId) {
  const endpoint = `/api/trainer/attendance/${attendanceId}/corrections`;
  try {
    const response = await trainerHttp.get(endpoint);
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

/**
 * Fetch read-only leave requests & official permissions for batches assigned to the trainer.
 */
export async function fetchTrainerLeaveRequests(params = {}) {
  const endpoint = "/api/trainer/leave-requests";
  try {
    const response = await trainerHttp.get(endpoint, { params });
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

/**
 * Fetch read-only detail for a single leave request in an assigned batch.
 */
export async function fetchTrainerLeaveRequestDetail(leaveId) {
  const endpoint = `/api/trainer/leave-requests/${leaveId}`;
  try {
    const response = await trainerHttp.get(endpoint);
    return response.data;
  } catch (error) {
    throw normalizeApiError(error, `GET ${endpoint}`);
  }
}

export default trainerHttp;

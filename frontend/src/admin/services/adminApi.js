import axios from "axios";
import {
  clearAdminSession,
  getAdminToken,
  getAdminUser,
  setAdminSession,
} from "../../leave/leaveApi";
import { normalizeApiError } from "../../trainer/services/trainerApi";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:5000";

const adminConsoleHttp = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
  },
});

adminConsoleHttp.interceptors.request.use((config) => {
  const token = getAdminToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export { clearAdminSession, getAdminToken, getAdminUser, setAdminSession };

export async function fetchAdminDashboardSummary() {
  const endpoint = "/api/admin/dashboard/summary";
  try {
    const res = await adminConsoleHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchAdminPhases() {
  const endpoint = "/api/admin/phases";
  try {
    const res = await adminConsoleHttp.get(endpoint);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchAdminBatches(params = {}) {
  const endpoint = "/api/admin/batches";
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function createAdminBatch(payload) {
  const endpoint = "/api/admin/batches";
  try {
    const res = await adminConsoleHttp.post(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function updateAdminBatch(batchId, payload) {
  const endpoint = `/api/admin/batches/${batchId}`;
  try {
    const res = await adminConsoleHttp.put(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PUT ${endpoint}`);
  }
}

export async function toggleAdminBatchStatus(batchId, isActive) {
  const endpoint = `/api/admin/batches/${batchId}/status`;
  try {
    const res = await adminConsoleHttp.patch(endpoint, { is_active: isActive });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PATCH ${endpoint}`);
  }
}

export async function assignAdminBatchTrainers(batchId, trainerIds) {
  const endpoint = `/api/admin/batches/${batchId}/trainers`;
  try {
    const res = await adminConsoleHttp.put(endpoint, { trainer_ids: trainerIds });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PUT ${endpoint}`);
  }
}

export async function fetchAdminTrainers(params = {}) {
  const endpoint = "/api/admin/trainers";
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function createAdminTrainer(payload) {
  const endpoint = "/api/admin/trainers";
  try {
    const res = await adminConsoleHttp.post(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function updateAdminTrainer(trainerId, payload) {
  const endpoint = `/api/admin/trainers/${trainerId}`;
  try {
    const res = await adminConsoleHttp.put(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PUT ${endpoint}`);
  }
}

export async function toggleAdminTrainerStatus(trainerId, isActive) {
  const endpoint = `/api/admin/trainers/${trainerId}/status`;
  try {
    const res = await adminConsoleHttp.patch(endpoint, { is_active: isActive });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PATCH ${endpoint}`);
  }
}

export async function fetchAdminLearners(params = {}) {
  const endpoint = "/api/admin/learners";
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function createAdminLearner(payload) {
  const endpoint = "/api/admin/learners";
  try {
    const res = await adminConsoleHttp.post(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `POST ${endpoint}`);
  }
}

export async function updateAdminLearner(learnerId, payload) {
  const endpoint = `/api/admin/learners/${learnerId}`;
  try {
    const res = await adminConsoleHttp.put(endpoint, payload);
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PUT ${endpoint}`);
  }
}

export async function transferAdminLearner(learnerId, batchId) {
  const endpoint = `/api/admin/learners/${learnerId}/transfer`;
  try {
    const res = await adminConsoleHttp.patch(endpoint, { batch_id: batchId });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PATCH ${endpoint}`);
  }
}

export async function toggleAdminLearnerStatus(learnerId, isActive) {
  const endpoint = `/api/admin/learners/${learnerId}/status`;
  try {
    const res = await adminConsoleHttp.patch(endpoint, { is_active: isActive });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `PATCH ${endpoint}`);
  }
}

export async function fetchDailyAttendanceReport(params = {}) {
  const endpoint = "/api/admin/reports/daily";
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchMonthlyAttendanceReport(params = {}) {
  const endpoint = "/api/admin/reports/monthly";
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchIndividualLearnerReport(learnerId, params = {}) {
  const endpoint = `/api/admin/reports/learner/${learnerId}`;
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function fetchBatchAttendanceReport(params = {}) {
  const endpoint = "/api/admin/reports/batch";
  try {
    const res = await adminConsoleHttp.get(endpoint, { params });
    return res.data;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

export async function downloadAdminReportExport(params = {}) {
  const endpoint = "/api/admin/reports/export";
  try {
    const res = await adminConsoleHttp.get(endpoint, {
      params,
      responseType: "blob",
    });
    const disposition = res.headers?.["content-disposition"] || "";
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const ext = params.format === "xlsx" ? "xlsx" : "csv";
    const filename =
      (match && match[1]) || `${params.report_type || "attendance"}_report.${ext}`;

    const url = window.URL.createObjectURL(res.data);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    return filename;
  } catch (err) {
    throw normalizeApiError(err, `GET ${endpoint}`);
  }
}

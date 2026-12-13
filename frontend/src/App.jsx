import React from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import TrainerDashboard from "./trainer/TrainerDashboard";
import AssignedBatches from "./trainer/AssignedBatches";
import MarkAttendance from "./trainer/MarkAttendance";
import AttendanceHistory from "./trainer/AttendanceHistory";
import AttendanceCorrection from "./trainer/AttendanceCorrection";
import TrainerLeaveRequests from "./trainer/TrainerLeaveRequests";
import TrainerLogin from "./trainer/TrainerLogin";
import LearnerLeavePortal, { LearnerLogin } from "./leave/LearnerLeavePortal";
import AdminLeaveManagement, { AdminLogin } from "./leave/AdminLeaveManagement";
import AdminDashboard from "./admin/AdminDashboard";
import AdminBatches from "./admin/AdminBatches";
import AdminTrainers from "./admin/AdminTrainers";
import AdminLearners from "./admin/AdminLearners";
import WelcomePage from "./WelcomePage";
import { getAuthToken } from "./trainer/services/trainerApi";
import { getAdminToken, getLearnerToken } from "./leave/leaveApi";

function TrainerProtectedRoute({ children }) {
  const location = useLocation();
  const token = getAuthToken();

  if (!token) {
    return <Navigate to="/trainer/login" state={{ from: location }} replace />;
  }

  return children;
}

function TrainerPublicRoute({ children }) {
  const token = getAuthToken();

  if (token) {
    return <Navigate to="/trainer" replace />;
  }

  return children;
}

function LearnerProtectedRoute({ children }) {
  if (!getLearnerToken()) {
    return <Navigate to="/learner/login" replace />;
  }
  return children;
}

function LearnerPublicRoute({ children }) {
  if (getLearnerToken()) {
    return <Navigate to="/learner/leaves" replace />;
  }
  return children;
}

function AdminProtectedRoute({ children }) {
  if (!getAdminToken()) {
    return <Navigate to="/admin/login" replace />;
  }
  return children;
}

function AdminPublicRoute({ children }) {
  if (getAdminToken()) {
    return <Navigate to="/admin" replace />;
  }
  return children;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route
          path="/login"
          element={<Navigate to="/trainer/login" replace />}
        />
        <Route
          path="/trainer/login"
          element={
            <TrainerPublicRoute>
              <TrainerLogin />
            </TrainerPublicRoute>
          }
        />
        <Route
          path="/trainer"
          element={
            <TrainerProtectedRoute>
              <TrainerDashboard />
            </TrainerProtectedRoute>
          }
        />
        <Route
          path="/trainer/batches"
          element={
            <TrainerProtectedRoute>
              <AssignedBatches />
            </TrainerProtectedRoute>
          }
        />
        <Route
          path="/trainer/attendance"
          element={
            <TrainerProtectedRoute>
              <MarkAttendance />
            </TrainerProtectedRoute>
          }
        />
        <Route
          path="/trainer/history"
          element={
            <TrainerProtectedRoute>
              <AttendanceHistory />
            </TrainerProtectedRoute>
          }
        />
        <Route
          path="/trainer/correction"
          element={
            <TrainerProtectedRoute>
              <AttendanceCorrection />
            </TrainerProtectedRoute>
          }
        />
        <Route
          path="/trainer/leaves"
          element={
            <TrainerProtectedRoute>
              <TrainerLeaveRequests />
            </TrainerProtectedRoute>
          }
        />
        <Route
          path="/learner/login"
          element={
            <LearnerPublicRoute>
              <LearnerLogin />
            </LearnerPublicRoute>
          }
        />
        <Route
          path="/learner/leaves"
          element={
            <LearnerProtectedRoute>
              <LearnerLeavePortal />
            </LearnerProtectedRoute>
          }
        />
        <Route
          path="/admin/login"
          element={
            <AdminPublicRoute>
              <AdminLogin />
            </AdminPublicRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <AdminProtectedRoute>
              <AdminDashboard />
            </AdminProtectedRoute>
          }
        />
        <Route
          path="/admin/batches"
          element={
            <AdminProtectedRoute>
              <AdminBatches />
            </AdminProtectedRoute>
          }
        />
        <Route
          path="/admin/trainers"
          element={
            <AdminProtectedRoute>
              <AdminTrainers />
            </AdminProtectedRoute>
          }
        />
        <Route
          path="/admin/learners"
          element={
            <AdminProtectedRoute>
              <AdminLearners />
            </AdminProtectedRoute>
          }
        />
        <Route
          path="/admin/leaves"
          element={
            <AdminProtectedRoute>
              <AdminLeaveManagement />
            </AdminProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;

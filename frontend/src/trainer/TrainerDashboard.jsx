import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArcElement,
  Chart as ChartJS,
  Legend,
  Tooltip,
} from "chart.js";
import { Doughnut } from "react-chartjs-2";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FlaskConical,
  Layers,
  RefreshCw,
  UserCheck,
  UserMinus,
  UserX,
  Users,
} from "lucide-react";
import TrainerLayout from "./TrainerLayout";
import { clearAuthSession, fetchTrainerDashboard } from "./services/trainerApi";

ChartJS.register(ArcElement, Tooltip, Legend);

const SAMPLE_PREVIEW_DATA = {
  trainer: {
    id: 2,
    name: "Sample Trainer",
    email: "trainer@calibo.ai",
    role: "Trainer",
  },
  summary: {
    assigned_batches: 4,
    total_learners: 112,
    present_today: 94,
    absent_today: 7,
    late_arrivals: 6,
    on_leave_today: 5,
    pending_leave_requests: 3,
    attendance_percentage: 89.3,
  },
  assigned_batches: [
    {
      batch_id: 101,
      batch_code: "AI-2026-B1",
      batch_name: "GenAI & LLM Engineering",
      course_name: "Applied Generative AI",
      total_learners: 32,
      today_attendance: {
        marked: true,
        present: 28,
        absent: 1,
        late: 2,
        on_leave: 1,
        percentage: 93.8,
      },
    },
    {
      batch_id: 102,
      batch_code: "ML-2026-B3",
      batch_name: "MLOps & Model Deployment",
      course_name: "Production Machine Learning",
      total_learners: 28,
      today_attendance: {
        marked: true,
        present: 24,
        absent: 2,
        late: 1,
        on_leave: 1,
        percentage: 89.3,
      },
    },
    {
      batch_id: 103,
      batch_code: "DS-2026-B2",
      batch_name: "Python & Data Science Core",
      course_name: "Data Science Foundations",
      total_learners: 26,
      today_attendance: {
        marked: true,
        present: 21,
        absent: 2,
        late: 2,
        on_leave: 1,
        percentage: 88.5,
      },
    },
    {
      batch_id: 104,
      batch_code: "CV-2026-B1",
      batch_name: "Computer Vision Systems",
      course_name: "Deep Learning Specialization",
      total_learners: 26,
      today_attendance: {
        marked: false,
        present: 21,
        absent: 2,
        late: 1,
        on_leave: 2,
        percentage: 84.6,
      },
    },
  ],
  recent_activity: [
    {
      id: 1,
      date: "2026-12-12",
      batch_id: 101,
      batch_name: "GenAI & LLM Engineering",
      status: "Submitted",
      present_count: 28,
      total_count: 32,
    },
    {
      id: 2,
      date: "2026-12-12",
      batch_id: 102,
      batch_name: "MLOps & Model Deployment",
      status: "Submitted",
      present_count: 24,
      total_count: 28,
    },
    {
      id: 3,
      date: "2026-12-11",
      batch_id: 103,
      batch_name: "Python & Data Science Core",
      status: "Corrected",
      present_count: 23,
      total_count: 26,
    },
    {
      id: 4,
      date: "2026-12-11",
      batch_id: 104,
      batch_name: "Computer Vision Systems",
      status: "Submitted",
      present_count: 24,
      total_count: 26,
    },
  ],
  pending_leave_requests: [
    {
      leave_id: 401,
      learner_name: "Aarav Sharma",
      batch_name: "GenAI & LLM Engineering",
      start_date: "2026-12-14",
      end_date: "2026-12-15",
      status: "Pending",
    },
    {
      leave_id: 402,
      learner_name: "Meera Nair",
      batch_name: "MLOps & Model Deployment",
      start_date: "2026-12-16",
      end_date: "2026-12-16",
      status: "Pending",
    },
    {
      leave_id: 403,
      learner_name: "Rohan Verma",
      batch_name: "Python & Data Science Core",
      start_date: "2026-12-17",
      end_date: "2026-12-18",
      status: "Pending",
    },
  ],
};

function formatDisplayDate(dateString) {
  if (!dateString) return "—";
  const parsed = new Date(dateString);
  if (Number.isNaN(parsed.getTime())) return dateString;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getStatusPillClass(status) {
  const normalized = (status || "").toLowerCase();
  if (normalized === "submitted" || normalized === "approved") {
    return "status-pill status-success";
  }
  if (normalized === "corrected" || normalized === "late") {
    return "status-pill status-warning";
  }
  if (normalized === "pending") {
    return "status-pill status-lavender";
  }
  if (normalized === "rejected" || normalized === "absent") {
    return "status-pill status-danger";
  }
  return "status-pill status-neutral";
}

function TrainerDashboard() {
  const navigate = useNavigate();

  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState(null);
  const [previewSampleMode, setPreviewSampleMode] = useState(false);

  const [todayFormatted] = useState(() =>
    new Date().toLocaleDateString("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  );

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      const data = await fetchTrainerDashboard();
      setDashboardData(data);
      setPreviewSampleMode(false);
    } catch (error) {
      if (error?.status === 401) {
        clearAuthSession();
        navigate("/trainer/login", { replace: true });
        return;
      }
      setDashboardData(null);
      setApiError(error);
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    let isMounted = true;
    fetchTrainerDashboard()
      .then((data) => {
        if (!isMounted) return;
        setDashboardData(data);
        setPreviewSampleMode(false);
        setApiError(null);
      })
      .catch((error) => {
        if (!isMounted) return;
        if (error?.status === 401) {
          clearAuthSession();
          navigate("/trainer/login", { replace: true });
          return;
        }
        setDashboardData(null);
        setApiError(error);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [navigate]);

  const activeData = previewSampleMode ? SAMPLE_PREVIEW_DATA : dashboardData;
  const summary = activeData?.summary || activeData?.stats || {};
  const analytics = activeData?.attendance_analytics || {};
  const assignedBatches = useMemo(
    () =>
      Array.isArray(activeData?.assigned_batches)
        ? activeData.assigned_batches
        : [],
    [activeData]
  );
  const recentActivity = useMemo(
    () =>
      Array.isArray(activeData?.recent_activity)
        ? activeData.recent_activity
        : [],
    [activeData]
  );
  const pendingLeaves = useMemo(
    () =>
      Array.isArray(activeData?.pending_leave_requests)
        ? activeData.pending_leave_requests
        : [],
    [activeData]
  );

  const presentCount = Number(analytics.present ?? summary.present_today ?? 0);
  const absentCount = Number(analytics.absent ?? summary.absent_today ?? 0);
  const lateCount = Number(analytics.late ?? summary.late_arrivals ?? 0);
  const onLeaveCount = Number(analytics.on_leave ?? summary.on_leave_today ?? 0);
  const totalMarkedToday = presentCount + absentCount + lateCount + onLeaveCount;

  const attendancePercentage = useMemo(() => {
    const rawPct =
      analytics.attendance_percentage ?? summary.attendance_percentage;
    if (rawPct !== undefined && rawPct !== null) {
      return Number(rawPct).toFixed(1);
    }
    const denom = presentCount + absentCount + lateCount;
    if (denom === 0) return "0.0";
    return (((presentCount + lateCount) / denom) * 100).toFixed(1);
  }, [
    analytics.attendance_percentage,
    summary.attendance_percentage,
    presentCount,
    absentCount,
    lateCount,
  ]);

  const statCards = [
    {
      label: "Assigned Batches",
      value: activeData ? (summary.assigned_batches ?? 0) : "—",
      icon: Layers,
      tone: "violet",
      hint: "Active cohorts",
    },
    {
      label: "Total Learners",
      value: activeData ? (summary.total_learners ?? 0) : "—",
      icon: Users,
      tone: "indigo",
      hint: "Across your batches",
    },
    {
      label: "Present Today",
      value: activeData ? presentCount : "—",
      icon: UserCheck,
      tone: "emerald",
      hint: "Checked in on time",
    },
    {
      label: "Absent Today",
      value: activeData ? absentCount : "—",
      icon: UserX,
      tone: "rose",
      hint: "Unexcused / absent",
    },
    {
      label: "Late Arrivals",
      value: activeData ? lateCount : "—",
      icon: Clock,
      tone: "amber",
      hint: "Arrived past cutoff",
    },
    {
      label: "Pending Leave Requests",
      value: activeData ? (summary.pending_leave_requests ?? pendingLeaves.length) : "—",
      icon: CalendarClock,
      tone: "lavender",
      hint: "View-only status",
    },
  ];

  const chartData = useMemo(() => {
    const hasDistribution = totalMarkedToday > 0;
    return {
      labels: ["Present", "Absent", "Late", "On Leave"],
      datasets: [
        {
          data: hasDistribution
            ? [presentCount, absentCount, lateCount, onLeaveCount]
            : [1],
          backgroundColor: hasDistribution
            ? ["#16a34a", "#e11d48", "#d97706", "#7c3aed"]
            : ["#ede9fe"],
          borderColor: "#ffffff",
          borderWidth: 3,
          hoverOffset: hasDistribution ? 6 : 0,
        },
      ],
    };
  }, [totalMarkedToday, presentCount, absentCount, lateCount, onLeaveCount]);

  const chartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      cutout: "72%",
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          enabled: totalMarkedToday > 0,
          backgroundColor: "#1e1633",
          padding: 10,
          cornerRadius: 8,
        },
      },
    }),
    [totalMarkedToday]
  );

  const notifications = useMemo(() => {
    if (!activeData) return [];
    const items = [];
    if (pendingLeaves.length > 0) {
      items.push({
        id: "leaves",
        title: `${pendingLeaves.length} pending leave request(s)`,
        meta: "Assigned batch learners awaiting Member 4 review",
      });
    }
    const unmarkedCount = assignedBatches.filter(
      (b) => !b.today_attendance?.marked
    ).length;
    if (unmarkedCount > 0) {
      items.push({
        id: "unmarked",
        title: `${unmarkedCount} batch(es) pending today's attendance`,
        meta: "Go to Mark Attendance to record today's session",
      });
    }
    return items;
  }, [activeData, pendingLeaves.length, assignedBatches]);

  const analyticsRows = [
    {
      label: "Present Learners",
      count: presentCount,
      toneClass: "dot-emerald",
      barClass: "bar-emerald",
    },
    {
      label: "Absent Learners",
      count: absentCount,
      toneClass: "dot-rose",
      barClass: "bar-rose",
    },
    {
      label: "Late Learners",
      count: lateCount,
      toneClass: "dot-amber",
      barClass: "bar-amber",
    },
    {
      label: "On Leave Learners",
      count: onLeaveCount,
      toneClass: "dot-violet",
      barClass: "bar-violet",
    },
  ];

  return (
    <TrainerLayout
      title="Trainer Dashboard"
      subtitle="Overview & Daily Attendance Pulse"
      trainerProfile={activeData?.trainer || null}
      notifications={notifications}
    >
      {/* Welcome Banner */}
      <section className="welcome-banner">
        <div className="welcome-copy">
          <span className="welcome-date-pill">
            <Calendar size={14} />
            {todayFormatted}
          </span>
          <h2>Welcome back, Trainer!</h2>
          <p>Manage your batches and monitor learner attendance.</p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/trainer/attendance")}
          >
            <ClipboardCheck size={17} />
            <span>Mark Attendance</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary-light"
            onClick={() => navigate("/trainer/batches")}
          >
            <BookOpen size={17} />
            <span>Assigned Batches</span>
          </button>
        </div>
      </section>

      {/* API Status / Preview Mode Banner */}
      {previewSampleMode && (
        <div className="status-banner preview" role="status">
          <div className="status-banner-content">
            <FlaskConical size={18} />
            <div>
              <strong>Sample Preview Mode (Not Live Database Data)</strong>
              <p>
                Showing representative UI layout data while{" "}
                <code>GET /api/trainer/dashboard</code> is pending backend
                integration.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={loadDashboard}
          >
            <RefreshCw size={14} />
            <span>Connect Live API</span>
          </button>
        </div>
      )}

      {!loading && apiError && !previewSampleMode && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={20} />
            <div>
              <strong>Backend API Integration Pending</strong>
              <p>{apiError.message}</p>
              <span className="status-meta-note">
                Missing dependency: <code>GET /api/trainer/dashboard</code>{" "}
                (Member 6 database/API &amp; Member 1 JWT auth integration).
              </span>
            </div>
          </div>
          <div className="status-banner-actions">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={loadDashboard}
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setPreviewSampleMode(true)}
            >
              <FlaskConical size={14} />
              <span>Preview Layout</span>
            </button>
          </div>
        </div>
      )}

      {/* KPI Statistics Cards */}
      <section className="kpi-grid" aria-label="Trainer statistics">
        {loading
          ? Array.from({ length: 6 }).map((_, idx) => (
              <div className="kpi-card skeleton-card" key={idx}>
                <div className="skeleton-circle" />
                <div className="skeleton-lines">
                  <div className="skeleton-line short" />
                  <div className="skeleton-line tall" />
                </div>
              </div>
            ))
          : statCards.map((card) => {
              const Icon = card.icon;
              return (
                <article className="kpi-card" key={card.label}>
                  <div className={`kpi-icon tone-${card.tone}`}>
                    <Icon size={20} />
                  </div>
                  <div className="kpi-body">
                    <span className="kpi-label">{card.label}</span>
                    <strong className="kpi-value">{card.value}</strong>
                    <span className="kpi-hint">{card.hint}</span>
                  </div>
                </article>
              );
            })}
      </section>

      {/* Main Analytics + Pending Leaves Grid */}
      <section className="dashboard-two-col">
        {/* Attendance Analytics */}
        <article className="panel-card analytics-card">
          <div className="panel-header">
            <div>
              <h3>Attendance Analytics</h3>
              <p>Today&apos;s learner distribution across assigned batches</p>
            </div>
            <span className="badge-pill badge-lavender">
              {activeData ? `${attendancePercentage}% Rate` : "No Data"}
            </span>
          </div>

          {loading ? (
            <div className="panel-loading">Loading analytics...</div>
          ) : (
            <>
              <div className="analytics-body">
                <div className="doughnut-wrapper">
                  <Doughnut data={chartData} options={chartOptions} />
                  <div className="doughnut-center">
                    <strong>
                      {activeData ? `${attendancePercentage}%` : "—"}
                    </strong>
                    <span>Attendance</span>
                  </div>
                </div>

                <div className="analytics-breakdown">
                  {analyticsRows.map((row) => {
                    const pct =
                      totalMarkedToday > 0
                        ? Math.round((row.count / totalMarkedToday) * 100)
                        : 0;
                    return (
                      <div className="breakdown-row" key={row.label}>
                        <div className="breakdown-row-top">
                          <span className="breakdown-label">
                            <span className={`legend-dot ${row.toneClass}`} />
                            {row.label}
                          </span>
                          <span className="breakdown-nums">
                            <strong>{activeData ? row.count : "—"}</strong>
                            <small>{activeData ? `${pct}%` : ""}</small>
                          </span>
                        </div>
                        <div className="progress-track">
                          <div
                            className={`progress-fill ${row.barClass}`}
                            style={{ width: `${activeData ? pct : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {activeData && totalMarkedToday === 0 && (
                <div className="empty-state" style={{ marginTop: 14, padding: "14px 16px" }}>
                  <p>
                    No attendance records or approved leaves recorded for today yet.
                  </p>
                </div>
              )}
            </>
          )}
        </article>

        {/* Pending Leave Requests */}
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Pending Leave Requests</h3>
              <p>Learners in your batches (read-only)</p>
            </div>
            <button
              type="button"
              className="link-action-btn"
              onClick={() => navigate("/trainer/leaves")}
            >
              <span>View all</span>
              <ArrowRight size={14} />
            </button>
          </div>

          {loading ? (
            <div className="panel-loading">Loading leave requests...</div>
          ) : pendingLeaves.length === 0 ? (
            <div className="empty-state">
              <UserMinus size={28} />
              <h4>No pending leave requests</h4>
              <p>
                {apiError && !previewSampleMode
                  ? "Connect the backend endpoint to display pending learner leave applications."
                  : "All learners in your assigned batches have no pending leave requests."}
              </p>
            </div>
          ) : (
            <ul className="compact-list">
              {pendingLeaves.map((leave) => (
                <li className="compact-list-item" key={leave.leave_id}>
                  <div className="compact-item-main">
                    <strong>
                      {leave.learner_name}
                      {leave.student_id ? ` (${leave.student_id})` : ""}
                    </strong>
                    <span className="compact-item-sub">
                      {leave.phase_name ? `${leave.phase_name} — ` : ""}
                      {leave.batch_name}
                      {leave.reason ? ` · ${leave.reason}` : ""}
                    </span>
                    <span className="compact-item-date">
                      {formatDisplayDate(leave.start_date)} –{" "}
                      {formatDisplayDate(leave.end_date)}
                      {leave.applied_at
                        ? ` · Submitted ${formatDisplayDate(leave.applied_at)}`
                        : ""}
                    </span>
                  </div>
                  <span className={getStatusPillClass(leave.status)}>
                    {leave.status || "Pending"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>

      {/* Assigned Batch Overview + Recent Attendance Activity */}
      <section className="dashboard-bottom-grid">
        {/* Assigned Batch Overview */}
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Assigned Batch Overview</h3>
              <p>Batches exclusively assigned to your trainer profile</p>
            </div>
            <button
              type="button"
              className="link-action-btn"
              onClick={() => navigate("/trainer/batches")}
            >
              <span>All batches</span>
              <ArrowRight size={14} />
            </button>
          </div>

          {loading ? (
            <div className="panel-loading">Loading assigned batches...</div>
          ) : assignedBatches.length === 0 ? (
            <div className="empty-state">
              <Layers size={28} />
              <h4>No assigned batches loaded</h4>
              <p>
                {apiError && !previewSampleMode
                  ? "Once GET /api/trainer/dashboard is connected, your assigned cohorts will appear here."
                  : "You currently have no active batches assigned."}
              </p>
            </div>
          ) : (
            <>
              <div className="table-wrap desktop-only-table">
                <table className="trainer-table">
                  <thead>
                    <tr>
                      <th>Batch</th>
                      <th>Course</th>
                      <th>Learners</th>
                      <th>Today&apos;s Attendance</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assignedBatches.map((batch) => {
                      const att = batch.today_attendance || {};
                      return (
                        <tr key={batch.batch_id}>
                          <td>
                            <div className="cell-primary">
                              {batch.batch_name}
                            </div>
                            <div className="cell-secondary">
                              {batch.batch_code || `Batch #${batch.batch_id}`}
                            </div>
                          </td>
                          <td>{batch.course_name}</td>
                          <td>
                            <span className="learner-count-chip">
                              {batch.total_learners} learners
                            </span>
                          </td>
                          <td>
                            {att.marked ? (
                              <div className="attendance-cell">
                                <span className="status-pill status-success">
                                  <CheckCircle2 size={12} />
                                  {att.present}/{batch.total_learners} Present (
                                  {att.percentage}%)
                                </span>
                              </div>
                            ) : (
                              <span className="status-pill status-warning">
                                Not Marked Yet
                              </span>
                            )}
                          </td>
                          <td className="text-right">
                            <div className="table-actions">
                              <button
                                type="button"
                                className="btn btn-xs btn-outline"
                                onClick={() =>
                                  navigate(
                                    `/trainer/batches?batchId=${batch.batch_id}`
                                  )
                                }
                              >
                                <Eye size={13} />
                                <span>View Batch</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-primary"
                                onClick={() =>
                                  navigate(
                                    `/trainer/attendance?batchId=${batch.batch_id}`
                                  )
                                }
                              >
                                <ClipboardCheck size={13} />
                                <span>Mark Attendance</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile card representation (no horizontal scrolling) */}
              <div className="mobile-card-list">
                {assignedBatches.map((batch) => {
                  const att = batch.today_attendance || {};
                  return (
                    <div className="mobile-data-card" key={batch.batch_id}>
                      <div className="mobile-card-top">
                        <div>
                          <strong>{batch.batch_name}</strong>
                          <span className="cell-secondary">
                            {batch.course_name} ·{" "}
                            {batch.batch_code || `#${batch.batch_id}`}
                          </span>
                        </div>
                        <span className="learner-count-chip">
                          {batch.total_learners} learners
                        </span>
                      </div>

                      <div className="mobile-card-mid">
                        {att.marked ? (
                          <span className="status-pill status-success">
                            {att.present}/{batch.total_learners} Present (
                            {att.percentage}%)
                          </span>
                        ) : (
                          <span className="status-pill status-warning">
                            Not Marked Yet
                          </span>
                        )}
                      </div>

                      <div className="mobile-card-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-outline"
                          onClick={() =>
                            navigate(
                              `/trainer/batches?batchId=${batch.batch_id}`
                            )
                          }
                        >
                          <Eye size={13} />
                          <span>View Batch</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-primary"
                          onClick={() =>
                            navigate(
                              `/trainer/attendance?batchId=${batch.batch_id}`
                            )
                          }
                        >
                          <ClipboardCheck size={13} />
                          <span>Mark Attendance</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </article>

        {/* Recent Attendance Activity */}
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Recent Attendance Activity</h3>
              <p>Latest submission &amp; correction logs</p>
            </div>
            <button
              type="button"
              className="link-action-btn"
              onClick={() => navigate("/trainer/history")}
            >
              <span>History</span>
              <ArrowRight size={14} />
            </button>
          </div>

          {loading ? (
            <div className="panel-loading">Loading recent activity...</div>
          ) : recentActivity.length === 0 ? (
            <div className="empty-state">
              <ClipboardCheck size={28} />
              <h4>No recent activity</h4>
              <p>
                {apiError && !previewSampleMode
                  ? "Recent attendance submissions will appear once the backend API is connected."
                  : "Submitted attendance sessions will be logged here."}
              </p>
            </div>
          ) : (
            <ul className="compact-list">
              {recentActivity.map((act) => (
                <li className="compact-list-item" key={act.id}>
                  <div className="compact-item-main">
                    <strong>{act.batch_name}</strong>
                    <span className="compact-item-sub">
                      {formatDisplayDate(act.date)}
                      {act.present_count !== undefined &&
                        act.total_count !== undefined &&
                        ` · ${act.present_count}/${act.total_count} present`}
                    </span>
                  </div>
                  <span className={getStatusPillClass(act.status)}>
                    {act.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </TrainerLayout>
  );
}

export default TrainerDashboard;

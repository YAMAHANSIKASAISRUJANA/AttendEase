import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import { Bar, Doughnut } from "react-chartjs-2";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Layers,
  Percent,
  RefreshCw,
  UserCog,
  Users,
  XCircle,
} from "lucide-react";
import AdminLayout from "./AdminLayout";
import {
  clearAdminSession,
  fetchAdminDashboardSummary,
} from "./services/adminApi";

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend
);

function formatShortDate(iso) {
  if (!iso) return "—";
  const parts = String(iso).split("-");
  if (parts.length === 3) {
    const dt = new Date(
      Number(parts[0]),
      Number(parts[1]) - 1,
      Number(parts[2])
    );
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    }
  }
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime())
    ? String(iso)
    : dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function AdminDashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [todayFormatted] = useState(() =>
    new Date().toLocaleDateString("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  );

  useEffect(() => {
    let isMounted = true;
    fetchAdminDashboardSummary()
      .then((res) => {
        if (!isMounted) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAdminSession();
          navigate("/admin/login", { replace: true });
          return;
        }
        setError(err?.message || "Failed to load admin dashboard.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [navigate, reloadTick]);

  function loadDashboard() {
    setLoading(true);
    setError(null);
    setReloadTick((t) => t + 1);
  }

  const summary = data?.summary || {
    total_learners: 0,
    active_learners: 0,
    total_trainers: 0,
    active_trainers: 0,
    total_batches: 0,
    active_batches: 0,
    present_today: 0,
    absent_today: 0,
    late_today: 0,
    on_leave_today: 0,
    attendance_percentage: 0,
    pending_leaves_count: 0,
  };
  const trend = Array.isArray(data?.trend) ? data.trend : [];
  const pendingLeaves = Array.isArray(data?.pending_leaves)
    ? data.pending_leaves
    : [];
  const recentActivity = Array.isArray(data?.recent_activity)
    ? data.recent_activity
    : [];

  const kpiCards = [
    {
      label: "Active Learners",
      value: summary.active_learners,
      hint: `${summary.total_learners} registered`,
      icon: Users,
      tone: "tone-violet",
    },
    {
      label: "Trainers",
      value: summary.active_trainers,
      hint: `${summary.total_trainers} total profiles`,
      icon: UserCog,
      tone: "tone-indigo",
    },
    {
      label: "Active Batches",
      value: summary.active_batches,
      hint: `${summary.total_batches} configured`,
      icon: Layers,
      tone: "tone-lavender",
    },
    {
      label: "Attendance Today",
      value: `${summary.attendance_percentage}%`,
      hint: "Present & Late rate",
      icon: Percent,
      tone: "tone-emerald",
    },
    {
      label: "Present Today",
      value: summary.present_today,
      hint: "Marked present",
      icon: CheckCircle2,
      tone: "tone-emerald",
    },
    {
      label: "Absent Today",
      value: summary.absent_today,
      hint: "Marked absent",
      icon: XCircle,
      tone: "tone-rose",
    },
    {
      label: "Late Arrivals",
      value: summary.late_today,
      hint: "Marked late",
      icon: Clock,
      tone: "tone-amber",
    },
    {
      label: "Pending Leaves",
      value: summary.pending_leaves_count,
      hint: "Awaiting review",
      icon: CalendarClock,
      tone: "tone-indigo",
    },
  ];

  const trendChartData = {
    labels: trend.map((t) => formatShortDate(t.date)),
    datasets: [
      {
        label: "Attendance Rate (%)",
        data: trend.map((t) => t.rate),
        backgroundColor: "#6d28d9",
        borderRadius: 6,
        maxBarThickness: 38,
      },
    ],
  };

  const trendChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      y: {
        beginAtZero: true,
        max: 100,
        ticks: { callback: (v) => `${v}%` },
        grid: { color: "#ede9fe" },
      },
      x: { grid: { display: false } },
    },
  };

  const todayTotal =
    summary.present_today +
    summary.absent_today +
    summary.late_today +
    summary.on_leave_today;

  const doughnutData = {
    labels: ["Present", "Absent", "Late", "On Leave"],
    datasets: [
      {
        data:
          todayTotal > 0
            ? [
                summary.present_today,
                summary.absent_today,
                summary.late_today,
                summary.on_leave_today,
              ]
            : [1],
        backgroundColor:
          todayTotal > 0
            ? ["#10b981", "#f43f5e", "#f59e0b", "#7c3aed"]
            : ["#ede9fe"],
        borderWidth: 0,
      },
    ],
  };

  const doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "68%",
    plugins: { legend: { display: false } },
  };

  return (
    <AdminLayout
      title="Admin Dashboard"
      subtitle="Calibo AI Academy governance & attendance overview"
    >
      <section className="welcome-banner">
        <div className="welcome-copy">
          <div className="welcome-date-pill">
            <Calendar size={14} />
            <span>{todayFormatted}</span>
          </div>
          <h2>Welcome back, Admin!</h2>
          <p>
            Manage batches, trainers, learners, and leave governance from one
            unified AttendEase console.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={loadDashboard}
            disabled={loading}
          >
            <RefreshCw size={16} className={loading ? "spin-icon" : ""} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/admin/leaves")}
          >
            <CalendarClock size={16} />
            <span>Review Leaves</span>
          </button>
        </div>
      </section>

      {error && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Unable to load Admin Dashboard</strong>
              <p>{error}</p>
            </div>
          </div>
          <div className="status-banner-actions">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={loadDashboard}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      <section className="kpi-grid" aria-label="Academy KPIs">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <article className="kpi-card" key={card.label}>
              <div className={`kpi-icon ${card.tone}`}>
                <Icon size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">{card.label}</span>
                <strong className="kpi-value">
                  {loading && !data ? "—" : card.value}
                </strong>
                <span className="kpi-hint">{card.hint}</span>
              </div>
            </article>
          );
        })}
      </section>

      <section className="dashboard-two-col">
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Attendance Rate — Last 7 Days</h3>
              <p>Academy-wide daily attendance trend</p>
            </div>
          </div>
          {trend.length === 0 ? (
            <div className="empty-state">
              <Activity size={24} />
              <h4>No attendance records in the last 7 days</h4>
              <p>Trend bars appear once trainers mark daily attendance.</p>
            </div>
          ) : (
            <div className="admin-chart-box">
              <Bar data={trendChartData} options={trendChartOptions} />
            </div>
          )}
        </article>

        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Today&apos;s Breakdown</h3>
              <p>Distribution across all active batches</p>
            </div>
            <span className="attendance-rate-pill">
              {summary.attendance_percentage}% Rate
            </span>
          </div>
          <div className="analytics-body">
            <div className="doughnut-wrapper">
              <Doughnut data={doughnutData} options={doughnutOptions} />
              <div className="doughnut-center">
                <strong>{todayTotal}</strong>
                <span>Marked</span>
              </div>
            </div>

            <div className="analytics-breakdown">
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-emerald" /> Present
                </span>
                <span className="breakdown-nums">{summary.present_today}</span>
              </div>
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-rose" /> Absent
                </span>
                <span className="breakdown-nums">{summary.absent_today}</span>
              </div>
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-amber" /> Late
                </span>
                <span className="breakdown-nums">{summary.late_today}</span>
              </div>
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-violet" /> On Leave
                </span>
                <span className="breakdown-nums">{summary.on_leave_today}</span>
              </div>
            </div>
          </div>
        </article>
      </section>

      <section className="dashboard-bottom-grid">
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Pending Leave Requests ({summary.pending_leaves_count})</h3>
              <p>Learner applications awaiting authorized review</p>
            </div>
            <button
              type="button"
              className="link-action-btn"
              onClick={() => navigate("/admin/leaves")}
            >
              <span>Manage All</span>
              <ArrowRight size={15} />
            </button>
          </div>

          {pendingLeaves.length === 0 ? (
            <div className="empty-state">
              <CalendarClock size={24} />
              <h4>No pending leave requests</h4>
              <p>All learner leave applications have been reviewed.</p>
            </div>
          ) : (
            <ul className="compact-list">
              {pendingLeaves.map((leave) => (
                <li className="compact-list-item" key={leave.leave_id}>
                  <div className="compact-item-main">
                    <strong>
                      {leave.learner_name} ({leave.student_id})
                    </strong>
                    <span className="compact-item-sub">
                      {leave.phase_name} — {leave.batch_name} ·{" "}
                      {leave.leave_reason}
                    </span>
                  </div>
                  <div className="compact-item-date">
                    <span>
                      {formatShortDate(leave.start_date)} –{" "}
                      {formatShortDate(leave.end_date)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Recent Admin Activity</h3>
              <p>Audit trail of administrative actions</p>
            </div>
          </div>

          {recentActivity.length === 0 ? (
            <div className="empty-state">
              <Activity size={24} />
              <h4>No recent activity recorded</h4>
              <p>
                Creating batches, registering learners, or assigning trainers
                logs events here.
              </p>
            </div>
          ) : (
            <ul className="admin-activity-list">
              {recentActivity.map((item) => (
                <li className="admin-activity-item" key={item.activity_id}>
                  <p className="admin-activity-msg">{item.message}</p>
                  <span className="admin-activity-meta">
                    {item.actor_name} ·{" "}
                    {item.created_at
                      ? new Date(item.created_at).toLocaleString()
                      : "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </AdminLayout>
  );
}

export default AdminDashboard;

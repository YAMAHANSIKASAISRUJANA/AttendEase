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
  AlertCircle,
  ArrowRight,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileEdit,
  Percent,
  RefreshCw,
  UserCheck,
  XCircle,
} from "lucide-react";
import LearnerLayout from "./LearnerLayout";
import {
  clearLearnerSession,
  fetchLearnerDashboard,
} from "./services/learnerApi";

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend
);

function getCurrentYearMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatMonthLabel(ym) {
  if (!ym || !ym.includes("-")) return ym || "—";
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(y, m - 1, 1);
  if (Number.isNaN(dt.getTime())) return ym;
  return dt.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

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
      return dt.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
  }
  return String(iso);
}

function getStatusPillClass(status) {
  switch (String(status || "").toUpperCase()) {
    case "PRESENT":
    case "APPROVED":
      return "status-pill status-success";
    case "ABSENT":
    case "REJECTED":
      return "status-pill status-danger";
    case "LATE":
      return "status-pill status-warning";
    case "ON_LEAVE":
    case "PENDING":
      return "status-pill status-lavender";
    default:
      return "status-pill status-neutral";
  }
}

function LearnerDashboard() {
  const navigate = useNavigate();
  const [month, setMonth] = useState(() => getCurrentYearMonth());
  const [batchId, setBatchId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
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
    const params = { month };
    if (batchId) params.batch_id = batchId;

    fetchLearnerDashboard(params)
      .then((res) => {
        if (!isMounted) return;
        setData(res);
        setError("");
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.mustChangePassword) {
          navigate("/learner/change-password", { replace: true });
          return;
        }
        if (err?.status === 401 || err?.status === 403) {
          clearLearnerSession();
          navigate("/learner/login", { replace: true });
          return;
        }
        setError(err?.message || "Failed to load learner dashboard.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [batchId, month, navigate, reloadTick]);

  function handleRefresh() {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }

  const learner = data?.learner || null;
  const enrollments = Array.isArray(learner?.enrollments)
    ? learner.enrollments
    : [];
  const stats = data?.statistics || {
    present: 0,
    absent: 0,
    late: 0,
    approved_leave: 0,
    eligible_days: 0,
    working_days: 0,
    holidays: 0,
    attendance_percentage: 0,
  };
  const overall = data?.overall_statistics || stats;
  const availableMonths = Array.isArray(data?.available_months)
    ? data.available_months
    : [month];
  const monthlyAnalytics = Array.isArray(data?.monthly_analytics)
    ? data.monthly_analytics
    : [];
  const recentAttendance = Array.isArray(data?.recent_attendance)
    ? data.recent_attendance
    : [];
  const recentCorrections = Array.isArray(data?.recent_corrections)
    ? data.recent_corrections
    : [];
  const recentLeaves = Array.isArray(data?.recent_leaves)
    ? data.recent_leaves
    : [];
  const notifications = Array.isArray(data?.notifications)
    ? data.notifications
    : [];

  const kpiCards = [
    {
      label: "Attendance Rate",
      value: `${stats.attendance_percentage}%`,
      hint: `Overall: ${overall.attendance_percentage}%`,
      icon: Percent,
      tone: "tone-violet",
    },
    {
      label: "Present Days",
      value: stats.present,
      hint: `${formatMonthLabel(month)}`,
      icon: CheckCircle2,
      tone: "tone-emerald",
    },
    {
      label: "Absent Days",
      value: stats.absent,
      hint: `${formatMonthLabel(month)}`,
      icon: XCircle,
      tone: "tone-rose",
    },
    {
      label: "Late Arrivals",
      value: stats.late,
      hint: "Counted toward present rate",
      icon: Clock,
      tone: "tone-amber",
    },
    {
      label: "Approved Leaves",
      value: stats.approved_leave,
      hint: "Excluded from rate denominator",
      icon: CalendarClock,
      tone: "tone-lavender",
    },
    {
      label: "Working Days",
      value: stats.eligible_days,
      hint: `${stats.holidays} holiday(s) this month`,
      icon: CalendarCheck,
      tone: "tone-indigo",
    },
  ];

  const monthlyBarData = {
    labels: monthlyAnalytics.map((m) => formatMonthLabel(m.month)),
    datasets: [
      {
        label: "Attendance %",
        data: monthlyAnalytics.map((m) => m.percentage),
        backgroundColor: "#6d28d9",
        borderRadius: 6,
        maxBarThickness: 42,
      },
    ],
  };

  const monthlyBarOptions = {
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

  const monthTotalMarked =
    stats.present + stats.absent + stats.late + stats.approved_leave;

  const breakdownData = {
    labels: ["Present", "Absent", "Late", "On Leave"],
    datasets: [
      {
        data:
          monthTotalMarked > 0
            ? [stats.present, stats.absent, stats.late, stats.approved_leave]
            : [1],
        backgroundColor:
          monthTotalMarked > 0
            ? ["#10b981", "#f43f5e", "#f59e0b", "#7c3aed"]
            : ["#ede9fe"],
        borderWidth: 0,
      },
    ],
  };

  const breakdownOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "68%",
    plugins: { legend: { display: false } },
  };

  return (
    <LearnerLayout
      title="Learner Dashboard"
      subtitle="Personal attendance analytics, batch details & leave status"
      learnerProfile={learner}
      notifications={notifications}
    >
      <section className="welcome-banner">
        <div className="welcome-copy">
          <div className="welcome-date-pill">
            <Calendar size={14} />
            <span>{todayFormatted}</span>
          </div>
          <h2>Welcome back, {learner?.name || "Learner"}!</h2>
          <p>
            Track your daily attendance, monthly calendar, trainer corrections,
            and leave applications in one place.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleRefresh}
            disabled={loading}
          >
            <RefreshCw size={16} className={loading ? "spin-icon" : ""} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary-light"
            onClick={() => navigate("/learner/calendar")}
          >
            <CalendarDays size={16} />
            <span>Calendar</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/learner/leaves")}
          >
            <CalendarClock size={16} />
            <span>Apply Leave</span>
          </button>
        </div>
      </section>

      {error && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Unable to load dashboard</strong>
              <p>{error}</p>
            </div>
          </div>
          <div className="status-banner-actions">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={handleRefresh}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Profile & Batch Details Card */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h3>My Profile &amp; Enrollment</h3>
            <p>Verified learner details from Calibo AttendEase</p>
          </div>
          <div className="attendance-action-bar">
            {enrollments.length > 1 && (
              <select
                aria-label="Filter by enrolled batch"
                className="filter-select"
                value={batchId}
                onChange={(e) => {
                  setLoading(true);
                  setBatchId(e.target.value);
                }}
              >
                <option value="">All Enrolled Batches</option>
                {enrollments.map((en) => (
                  <option key={en.batch_id} value={en.batch_id}>
                    {en.phase_name} — {en.batch_name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Select attendance month"
              className="filter-select"
              value={month}
              onChange={(e) => {
                setLoading(true);
                setMonth(e.target.value);
              }}
            >
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="learner-profile-grid">
          <div className="learner-profile-field">
            <span className="learner-profile-label">Full Name</span>
            <span className="learner-profile-val">
              {learner?.name || "—"}
            </span>
          </div>
          <div className="learner-profile-field">
            <span className="learner-profile-label">Learner ID / Code</span>
            <span className="learner-profile-val">
              {learner?.student_id || "—"}
            </span>
          </div>
          <div className="learner-profile-field">
            <span className="learner-profile-label">Email Address</span>
            <span className="learner-profile-val">
              {learner?.email || "—"}
            </span>
          </div>
          <div className="learner-profile-field">
            <span className="learner-profile-label">Phase &amp; Batch</span>
            <span className="learner-profile-val">
              {enrollments.length > 0
                ? enrollments
                    .map((en) => `${en.phase_name} — ${en.batch_name}`)
                    .join(", ")
                : "Not Assigned"}
            </span>
          </div>
          <div className="learner-profile-field">
            <span className="learner-profile-label">Branch / Year</span>
            <span className="learner-profile-val">
              {[learner?.branch, learner?.academic_year]
                .filter(Boolean)
                .join(" · ") || "—"}
            </span>
          </div>
          <div className="learner-profile-field">
            <span className="learner-profile-label">College</span>
            <span className="learner-profile-val">
              {learner?.college || "—"}
            </span>
          </div>
        </div>
      </section>

      {/* KPI Grid */}
      <section className="kpi-grid" aria-label="Monthly attendance statistics">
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

      {/* Analytics Section */}
      <section className="dashboard-two-col">
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Monthly Attendance Analytics</h3>
              <p>Formula: (Present + Late) / (Present + Absent + Late) × 100</p>
            </div>
          </div>
          {monthlyAnalytics.length === 0 ? (
            <div className="empty-state">
              <UserCheck size={24} />
              <h4>No attendance analytics yet</h4>
              <p>Monthly trend bars appear once attendance is marked.</p>
            </div>
          ) : (
            <div className="learner-chart-box">
              <Bar data={monthlyBarData} options={monthlyBarOptions} />
            </div>
          )}
        </article>

        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>{formatMonthLabel(month)} Distribution</h3>
              <p>Breakdown of your recorded attendance statuses</p>
            </div>
            <span className="attendance-rate-pill">
              {stats.attendance_percentage}% Rate
            </span>
          </div>
          <div className="analytics-body">
            <div className="doughnut-wrapper">
              <Doughnut data={breakdownData} options={breakdownOptions} />
              <div className="doughnut-center">
                <strong>{monthTotalMarked}</strong>
                <span>Days</span>
              </div>
            </div>

            <div className="analytics-breakdown">
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-emerald" /> Present
                </span>
                <span className="breakdown-nums">{stats.present}</span>
              </div>
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-rose" /> Absent
                </span>
                <span className="breakdown-nums">{stats.absent}</span>
              </div>
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-amber" /> Late
                </span>
                <span className="breakdown-nums">{stats.late}</span>
              </div>
              <div className="breakdown-row-top">
                <span className="breakdown-label">
                  <span className="legend-dot dot-violet" /> Approved Leave
                </span>
                <span className="breakdown-nums">{stats.approved_leave}</span>
              </div>
            </div>
          </div>
        </article>
      </section>

      {/* Recent Attendance, Corrections & Leaves */}
      <section className="dashboard-bottom-grid">
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Recent Attendance &amp; Corrections</h3>
              <p>Latest daily marks and any trainer audit adjustments</p>
            </div>
            <button
              type="button"
              className="link-action-btn"
              onClick={() => navigate("/learner/attendance")}
            >
              <span>Full History</span>
              <ArrowRight size={15} />
            </button>
          </div>

          {recentAttendance.length === 0 ? (
            <div className="empty-state">
              <ClipboardCheck size={24} />
              <h4>No attendance records yet</h4>
              <p>Daily marks recorded by your trainer will show here.</p>
            </div>
          ) : (
            <ul className="compact-list">
              {recentAttendance.map((rec) => (
                <li className="compact-list-item" key={rec.attendance_id}>
                  <div className="compact-item-main">
                    <strong>{formatShortDate(rec.attendance_date)}</strong>
                    <span className="compact-item-sub">
                      {rec.phase_name} — {rec.batch_name}
                      {rec.arrival_time ? ` · Arrived ${rec.arrival_time}` : ""}
                      {rec.absence_reason ? ` · ${rec.absence_reason}` : ""}
                    </span>
                  </div>
                  <span className={getStatusPillClass(rec.status)}>
                    {rec.status}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {recentCorrections.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h4 style={{ margin: "0 0 10px", fontSize: 13.5 }}>
                <FileEdit size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                Recent Attendance Corrections
              </h4>
              <ul className="audit-log-list">
                {recentCorrections.map((c) => (
                  <li className="audit-log-item" key={c.audit_id}>
                    <div className="audit-log-head">
                      <strong>{formatShortDate(c.attendance_date)}</strong>
                      <span className="status-pill status-lavender">
                        {c.old_status} → {c.new_status}
                      </span>
                    </div>
                    <p className="audit-reason">{c.correction_reason}</p>
                    <div className="audit-meta">
                      <span>By: {c.trainer_name}</span>
                      <span>{c.batch_name}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </article>

        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>Recent Leave Applications</h3>
              <p>Submitted requests and reviewer decisions</p>
            </div>
            <button
              type="button"
              className="link-action-btn"
              onClick={() => navigate("/learner/leaves")}
            >
              <span>Manage Leaves</span>
              <ArrowRight size={15} />
            </button>
          </div>

          {recentLeaves.length === 0 ? (
            <div className="empty-state">
              <CalendarClock size={24} />
              <h4>No leave applications yet</h4>
              <p>Use Apply Leave when you need authorized time off.</p>
            </div>
          ) : (
            <ul className="compact-list">
              {recentLeaves.map((lv) => (
                <li className="compact-list-item" key={lv.leave_id}>
                  <div className="compact-item-main">
                    <strong>
                      {formatShortDate(lv.start_date)} –{" "}
                      {formatShortDate(lv.end_date)}
                    </strong>
                    <span className="compact-item-sub">
                      {lv.leave_reason}
                      {lv.reviewer_remarks ? ` · Note: ${lv.reviewer_remarks}` : ""}
                    </span>
                  </div>
                  <span className={getStatusPillClass(lv.leave_status)}>
                    {lv.leave_status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </LearnerLayout>
  );
}

export default LearnerDashboard;

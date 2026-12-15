import React, { useEffect, useMemo, useState } from "react";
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
  ArrowUpDown,
  BarChart3,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  Percent,
  Search,
  User,
  Users,
  XCircle,
} from "lucide-react";
import AdminLayout from "./AdminLayout";
import {
  clearAdminSession,
  downloadAdminReportExport,
  fetchAdminBatches,
  fetchAdminLearners,
  fetchAdminPhases,
  fetchBatchAttendanceReport,
  fetchDailyAttendanceReport,
  fetchIndividualLearnerReport,
  fetchMonthlyAttendanceReport,
} from "./services/adminApi";

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend
);

const REPORT_TABS = [
  { key: "daily", label: "Daily Attendance Report", icon: Calendar },
  { key: "monthly", label: "Monthly Attendance Report", icon: CalendarCheck },
  { key: "learner", label: "Individual Learner Report", icon: User },
  { key: "batch", label: "Batch-wise Attendance Report", icon: Layers },
];

const MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

function AdminReports() {
  const navigate = useNavigate();
  const [todayIso] = useState(() => getTodayIso());
  const [initialYear] = useState(() => new Date().getFullYear());
  const [initialMonth] = useState(() => new Date().getMonth() + 1);

  const [activeTab, setActiveTab] = useState("daily");
  const [phases, setPhases] = useState([]);
  const [batches, setBatches] = useState([]);
  const [allLearners, setAllLearners] = useState([]);
  const [metaError, setMetaError] = useState("");

  // Shared & Tab-specific filters
  const [phaseId, setPhaseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [dailyDate, setDailyDate] = useState(todayIso);
  const [dailyStatus, setDailyStatus] = useState("ALL");

  const [month, setMonth] = useState(initialMonth);
  const [year, setYear] = useState(initialYear);
  const [monthlySortDir, setMonthlySortDir] = useState("desc");
  const [monthlySortBy, setMonthlySortBy] = useState("name");

  const [selectedLearnerId, setSelectedLearnerId] = useState("");
  const [learnerFilterMonth, setLearnerFilterMonth] = useState("");
  const [batchScopeMonth, setBatchScopeMonth] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [limit] = useState(20);

  // Report data state
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [exporting, setExporting] = useState("");
  const [exportMsg, setExportMsg] = useState("");
  const [generateTick, setGenerateTick] = useState(0);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      fetchAdminPhases(),
      fetchAdminBatches({ status: "all" }),
      fetchAdminLearners({ status: "active" }),
    ])
      .then(([pRes, bRes, lRes]) => {
        if (!isMounted) return;
        const pList = Array.isArray(pRes?.phases) ? pRes.phases : [];
        const bList = Array.isArray(bRes?.batches) ? bRes.batches : [];
        const lList = Array.isArray(lRes?.learners) ? lRes.learners : [];
        setPhases(pList);
        setBatches(bList);
        setAllLearners(lList);
        if (bList.length > 0) {
          setBatchId((prev) => prev || String(bList[0].batch_id));
        }
        if (lList.length > 0) {
          setSelectedLearnerId((prev) => prev || String(lList[0].learner_id));
        }
        setMetaError("");
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAdminSession();
          navigate("/admin/login", { replace: true });
          return;
        }
        setMetaError(err?.message || "Failed to load filter options.");
      });
    return () => {
      isMounted = false;
    };
  }, [navigate]);

  const filteredBatches = useMemo(() => {
    if (!phaseId) return batches;
    return batches.filter((b) => String(b.phase_id) === String(phaseId));
  }, [batches, phaseId]);

  const filteredLearnersForDropdown = useMemo(() => {
    if (!batchId) return allLearners;
    const inBatch = allLearners.filter(
      (l) => String(l.batch_id) === String(batchId)
    );
    return inBatch.length > 0 ? inBatch : allLearners;
  }, [allLearners, batchId]);

  useEffect(() => {
    if (activeTab !== "learner" && !batchId) return;
    if (activeTab === "learner" && !selectedLearnerId) return;

    let isMounted = true;

    const runFetch = async () => {
      if (activeTab === "daily") {
        const params = {
          batch_id: batchId,
          date: dailyDate,
          status: dailyStatus,
          page,
          limit,
        };
        if (phaseId) params.phase_id = phaseId;
        if (searchInput.trim()) params.search = searchInput.trim();
        return fetchDailyAttendanceReport(params);
      }
      if (activeTab === "monthly") {
        const params = {
          batch_id: batchId,
          month,
          year,
          sort_by: monthlySortBy,
          sort_dir: monthlySortDir,
          page,
          limit,
        };
        if (phaseId) params.phase_id = phaseId;
        if (searchInput.trim()) params.search = searchInput.trim();
        return fetchMonthlyAttendanceReport(params);
      }
      if (activeTab === "learner") {
        const params = {};
        if (learnerFilterMonth) params.month_year = learnerFilterMonth;
        return fetchIndividualLearnerReport(selectedLearnerId, params);
      }
      const params = { batch_id: batchId, page, limit };
      if (phaseId) params.phase_id = phaseId;
      if (batchScopeMonth) params.month_year = batchScopeMonth;
      if (searchInput.trim()) params.search = searchInput.trim();
      return fetchBatchAttendanceReport(params);
    };

    runFetch()
      .then((res) => {
        if (!isMounted) return;
        setReportData(res);
        setReportError("");
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAdminSession();
          navigate("/admin/login", { replace: true });
          return;
        }
        setReportError(err?.message || "Unable to generate attendance report.");
        setReportData(null);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [
    activeTab,
    batchId,
    batchScopeMonth,
    dailyDate,
    dailyStatus,
    generateTick,
    learnerFilterMonth,
    limit,
    month,
    monthlySortBy,
    monthlySortDir,
    navigate,
    page,
    phaseId,
    searchInput,
    selectedLearnerId,
    year,
  ]);

  function triggerGenerate(e) {
    if (e) e.preventDefault();
    setExportMsg("");
    setPage(1);
    setLoading(true);
    setGenerateTick((t) => t + 1);
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab);
    setReportData(null);
    setReportError("");
    setExportMsg("");
    setSearchInput("");
    setPage(1);
    setLoading(true);
    setGenerateTick((t) => t + 1);
  }

  function handlePhaseChange(val) {
    setPhaseId(val);
    const matching = val
      ? batches.filter((b) => String(b.phase_id) === String(val))
      : batches;
    if (matching.length > 0 && !matching.some((b) => String(b.batch_id) === String(batchId))) {
      setBatchId(String(matching[0].batch_id));
    }
    setPage(1);
    setLoading(true);
  }

  async function handleExport(format) {
    setExporting(format);
    setExportMsg("");
    setReportError("");
    try {
      const params = { report_type: activeTab, format };
      if (activeTab === "daily") {
        params.batch_id = batchId;
        params.date = dailyDate;
        params.status = dailyStatus;
        if (phaseId) params.phase_id = phaseId;
        if (searchInput.trim()) params.search = searchInput.trim();
      } else if (activeTab === "monthly") {
        params.batch_id = batchId;
        params.month = month;
        params.year = year;
        params.sort_by = monthlySortBy;
        params.sort_dir = monthlySortDir;
        if (phaseId) params.phase_id = phaseId;
        if (searchInput.trim()) params.search = searchInput.trim();
      } else if (activeTab === "learner") {
        params.learner_id = selectedLearnerId;
        if (learnerFilterMonth) params.month_year = learnerFilterMonth;
      } else {
        params.batch_id = batchId;
        if (phaseId) params.phase_id = phaseId;
        if (batchScopeMonth) params.month_year = batchScopeMonth;
        if (searchInput.trim()) params.search = searchInput.trim();
      }

      const filename = await downloadAdminReportExport(params);
      setExportMsg(`Exported ${filename} successfully.`);
    } catch (err) {
      setReportError(err?.message || "Failed to export report.");
    } finally {
      setExporting("");
    }
  }

  const pagination = reportData?.pagination || {
    page: 1,
    total_pages: 1,
    total_records: 0,
  };

  // Charts for Batch-wise & Individual Learner reports
  const batchDist = reportData?.distribution || {
    present: 0,
    absent: 0,
    late: 0,
    on_leave: 0,
  };
  const batchDistTotal =
    batchDist.present + batchDist.absent + batchDist.late + batchDist.on_leave;

  const batchDoughnutData = {
    labels: ["Present", "Absent", "Late", "Approved Leave"],
    datasets: [
      {
        data:
          batchDistTotal > 0
            ? [
                batchDist.present,
                batchDist.absent,
                batchDist.late,
                batchDist.on_leave,
              ]
            : [1],
        backgroundColor:
          batchDistTotal > 0
            ? ["#10b981", "#f43f5e", "#f59e0b", "#7c3aed"]
            : ["#ede9fe"],
        borderWidth: 0,
      },
    ],
  };

  const learnerMonthlyBar = useMemo(() => {
    const breakdown = Array.isArray(reportData?.monthly_breakdown)
      ? [...reportData.monthly_breakdown].reverse()
      : [];
    return {
      labels: breakdown.map((m) => m.month),
      datasets: [
        {
          label: "Attendance %",
          data: breakdown.map((m) => m.attendance_percentage),
          backgroundColor: "#6d28d9",
          borderRadius: 6,
          maxBarThickness: 38,
        },
      ],
    };
  }, [reportData]);

  return (
    <AdminLayout
      title="Attendance Reports & Analytics"
      subtitle="Daily, monthly, learner & batch-wise attendance reporting"
    >
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Reports &amp; Exports</span>
          <h2>Attendance Reports Center</h2>
          <p>
            Formula: (Present + Late) / (Working Days - Approved Leave) × 100.
            Holidays and future dates are automatically excluded.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => handleExport("csv")}
            disabled={loading || Boolean(exporting) || !reportData}
          >
            <Download size={16} />
            <span>{exporting === "csv" ? "Exporting..." : "Export CSV"}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => handleExport("xlsx")}
            disabled={loading || Boolean(exporting) || !reportData}
          >
            <FileSpreadsheet size={16} />
            <span>
              {exporting === "xlsx" ? "Exporting..." : "Export Excel"}
            </span>
          </button>
        </div>
      </section>

      {/* Report Type Selector Pills */}
      <section className="panel-card toolbar-card">
        <div className="filter-pills-group">
          {REPORT_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                className={`filter-pill ${
                  activeTab === tab.key ? "active" : ""
                }`}
                onClick={() => handleTabChange(tab.key)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Dynamic Filter Toolbar */}
      <section className="panel-card toolbar-card">
        <form onSubmit={triggerGenerate} className="filter-toolbar">
          {activeTab !== "learner" && (
            <>
              <select
                aria-label="Select Phase"
                className="filter-select"
                value={phaseId}
                onChange={(e) => handlePhaseChange(e.target.value)}
              >
                <option value="">All Phases</option>
                {phases.map((p) => (
                  <option key={p.phase_id} value={p.phase_id}>
                    {p.phase_name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select Batch"
                className="filter-select"
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  setPage(1);
                  setLoading(true);
                }}
              >
                {filteredBatches.map((b) => (
                  <option key={b.batch_id} value={b.batch_id}>
                    {b.phase_name} — {b.batch_name}
                    {b.batch_code ? ` (${b.batch_code})` : ""}
                  </option>
                ))}
              </select>
            </>
          )}

          {activeTab === "daily" && (
            <>
              <input
                aria-label="Attendance Date"
                type="date"
                className="date-input"
                value={dailyDate}
                onChange={(e) => {
                  setDailyDate(e.target.value);
                  setPage(1);
                  setLoading(true);
                }}
              />
              <select
                aria-label="Filter by Status"
                className="filter-select"
                value={dailyStatus}
                onChange={(e) => {
                  setDailyStatus(e.target.value);
                  setPage(1);
                  setLoading(true);
                }}
              >
                <option value="ALL">All Statuses</option>
                <option value="PRESENT">Present</option>
                <option value="ABSENT">Absent</option>
                <option value="LATE">Late</option>
                <option value="ON_LEAVE">Approved Leave</option>
                <option value="NOT_MARKED">Not Marked</option>
              </select>
            </>
          )}

          {activeTab === "monthly" && (
            <>
              <select
                aria-label="Select Month"
                className="filter-select"
                value={month}
                onChange={(e) => {
                  setMonth(Number(e.target.value));
                  setPage(1);
                  setLoading(true);
                }}
              >
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select Year"
                className="filter-select"
                value={year}
                onChange={(e) => {
                  setYear(Number(e.target.value));
                  setPage(1);
                  setLoading(true);
                }}
              >
                {[2024, 2025, 2026, 2027].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => {
                  setMonthlySortBy("percentage");
                  setMonthlySortDir((d) => (d === "desc" ? "asc" : "desc"));
                  setPage(1);
                  setLoading(true);
                }}
              >
                <ArrowUpDown size={14} />
                <span>
                  Sort % (
                  {monthlySortBy === "percentage"
                    ? monthlySortDir.toUpperCase()
                    : "Click"}
                  )
                </span>
              </button>
            </>
          )}

          {activeTab === "learner" && (
            <>
              <select
                aria-label="Filter Batch for Learner Picker"
                className="filter-select"
                value={batchId}
                onChange={(e) => {
                  const nextBid = e.target.value;
                  setBatchId(nextBid);
                  const match = allLearners.find(
                    (l) => String(l.batch_id) === String(nextBid)
                  );
                  if (match) setSelectedLearnerId(String(match.learner_id));
                  setLoading(true);
                }}
              >
                <option value="">All Active Batches</option>
                {batches.map((b) => (
                  <option key={b.batch_id} value={b.batch_id}>
                    {b.phase_name} — {b.batch_name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select Learner"
                className="filter-select"
                value={selectedLearnerId}
                onChange={(e) => {
                  setSelectedLearnerId(e.target.value);
                  setLoading(true);
                }}
              >
                {filteredLearnersForDropdown.map((l) => (
                  <option key={`${l.learner_id}-${l.batch_id}`} value={l.learner_id}>
                    {l.name} ({l.reg_no}) — {l.batch_name}
                  </option>
                ))}
              </select>

              <input
                aria-label="Filter Learner by Month"
                type="month"
                className="date-input"
                value={learnerFilterMonth}
                onChange={(e) => {
                  setLearnerFilterMonth(e.target.value);
                  setLoading(true);
                }}
              />
            </>
          )}

          {activeTab === "batch" && (
            <input
              aria-label="Optional Month Filter"
              type="month"
              className="date-input"
              value={batchScopeMonth}
              onChange={(e) => {
                setBatchScopeMonth(e.target.value);
                setPage(1);
                setLoading(true);
              }}
            />
          )}

          {activeTab !== "learner" && (
            <div className="search-input-wrap">
              <Search size={15} className="search-input-icon" />
              <input
                type="text"
                className="search-input"
                placeholder="Search learner name or ID..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={loading}>
            <BarChart3 size={16} />
            <span>{loading ? "Generating..." : "Generate Report"}</span>
          </button>
        </form>
      </section>

      {exportMsg && (
        <div className="status-banner success" role="status">
          <div className="status-banner-content">
            <CheckCircle2 size={18} />
            <div>
              <strong>Export Ready</strong>
              <p>{exportMsg}</p>
            </div>
          </div>
        </div>
      )}

      {(metaError || reportError) && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Report Error</strong>
              <p>{reportError || metaError}</p>
            </div>
          </div>
        </div>
      )}

      {loading && !reportData ? (
        <section className="panel-card">
          <div className="panel-loading">
            <Loader2 size={20} className="spin-icon" />
            <span>Generating attendance report...</span>
          </div>
        </section>
      ) : null}

      {/* ======================================================
          1. DAILY ATTENDANCE REPORT VIEW
         ====================================================== */}
      {activeTab === "daily" && reportData && (
        <>
          <section className="kpi-grid">
            <article className="kpi-card">
              <div className="kpi-icon tone-violet">
                <Users size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Active Learners</span>
                <strong className="kpi-value">
                  {reportData.summary.total_active_learners}
                </strong>
                <span className="kpi-hint">
                  {reportData.batch.phase_name} — {reportData.batch.batch_name}
                </span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-emerald">
                <CheckCircle2 size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Present</span>
                <strong className="kpi-value">
                  {reportData.summary.present_count}
                </strong>
                <span className="kpi-hint">{reportData.attendance_date}</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-rose">
                <XCircle size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Absent</span>
                <strong className="kpi-value">
                  {reportData.summary.absent_count}
                </strong>
                <span className="kpi-hint">Recorded absent</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-amber">
                <Clock size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Late</span>
                <strong className="kpi-value">
                  {reportData.summary.late_count}
                </strong>
                <span className="kpi-hint">Late arrivals</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-lavender">
                <CalendarClock size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Approved Leave</span>
                <strong className="kpi-value">
                  {reportData.summary.on_leave_count}
                </strong>
                <span className="kpi-hint">Excluded from rate</span>
              </div>
            </article>
          </section>

          {reportData.is_holiday && (
            <div className="status-banner preview">
              <div className="status-banner-content">
                <Calendar size={18} />
                <div>
                  <strong>Academy Holiday: {reportData.holiday_name}</strong>
                  <p>
                    Attendance calculations exclude academy holidays and
                    non-working days.
                  </p>
                </div>
              </div>
            </div>
          )}

          {!reportData.has_attendance_records && !reportData.is_holiday && (
            <div className="status-banner preview">
              <div className="status-banner-content">
                <ClipboardList size={18} />
                <div>
                  <strong>No Attendance Marked Yet</strong>
                  <p>
                    No attendance records have been submitted for{" "}
                    {reportData.batch.phase_name} —{" "}
                    {reportData.batch.batch_name} on{" "}
                    {reportData.attendance_date}.
                  </p>
                </div>
              </div>
            </div>
          )}

          <section className="panel-card">
            <div className="panel-header">
              <div>
                <h3>
                  {reportData.batch.phase_name} — {reportData.batch.batch_name} (
                  {reportData.attendance_date})
                </h3>
                <p>
                  Showing {reportData.rows.length} of{" "}
                  {pagination.total_records} matching learner(s) · Attendance
                  Rate: {reportData.summary.attendance_percentage}%
                </p>
              </div>
            </div>

            {reportData.rows.length === 0 ? (
              <div className="empty-state">
                <Users size={26} />
                <h4>No matching learner records</h4>
                <p>Adjust your status filter or search query.</p>
              </div>
            ) : (
              <>
                <div className="table-wrap desktop-only-table">
                  <table className="trainer-table">
                    <thead>
                      <tr>
                        <th>Learner ID</th>
                        <th>Learner Name</th>
                        <th>Email</th>
                        <th>Attendance Status</th>
                        <th>Attendance Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.rows.map((r) => (
                        <tr key={r.learner_id}>
                          <td>
                            <span className="batch-id-chip">
                              {r.student_id}
                            </span>
                          </td>
                          <td>
                            <strong>{r.learner_name}</strong>
                          </td>
                          <td>{r.email}</td>
                          <td>
                            <span
                              className={getStatusPillClass(r.attendance_status)}
                            >
                              {r.attendance_status}
                            </span>
                          </td>
                          <td>{r.attendance_date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-card-list">
                  {reportData.rows.map((r) => (
                    <div className="mobile-data-card" key={r.learner_id}>
                      <div className="mobile-card-top">
                        <div>
                          <strong>{r.learner_name}</strong>
                          <span className="cell-secondary">
                            {r.student_id} · {r.email}
                          </span>
                        </div>
                        <span
                          className={getStatusPillClass(r.attendance_status)}
                        >
                          {r.attendance_status}
                        </span>
                      </div>
                      <div className="history-mobile-meta">
                        <span>Date: {r.attendance_date}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {pagination.total_pages > 1 && (
              <div className="pagination-bar">
                <span className="pagination-info">
                  Page {pagination.page} of {pagination.total_pages}
                </span>
                <div className="pagination-buttons">
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={pagination.page >= pagination.total_pages}
                    onClick={() =>
                      setPage((p) => Math.min(pagination.total_pages, p + 1))
                    }
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* ======================================================
          2. MONTHLY ATTENDANCE REPORT VIEW
         ====================================================== */}
      {activeTab === "monthly" && reportData && (
        <>
          <section className="kpi-grid">
            <article className="kpi-card">
              <div className="kpi-icon tone-violet">
                <Users size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Total Learners</span>
                <strong className="kpi-value">
                  {reportData.summary.total_learners}
                </strong>
                <span className="kpi-hint">{reportData.month_year}</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-indigo">
                <CalendarCheck size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Working Days</span>
                <strong className="kpi-value">
                  {reportData.summary.total_working_days}
                </strong>
                <span className="kpi-hint">Completed non-holiday days</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-emerald">
                <CheckCircle2 size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Present Days</span>
                <strong className="kpi-value">
                  {reportData.summary.total_present_days}
                </strong>
                <span className="kpi-hint">Total batch present marks</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-rose">
                <XCircle size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Absent Days</span>
                <strong className="kpi-value">
                  {reportData.summary.total_absent_days}
                </strong>
                <span className="kpi-hint">Total batch absent marks</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-amber">
                <Clock size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Late Days</span>
                <strong className="kpi-value">
                  {reportData.summary.total_late_days}
                </strong>
                <span className="kpi-hint">Counted as attended</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-lavender">
                <CalendarClock size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Approved Leave Days</span>
                <strong className="kpi-value">
                  {reportData.summary.total_approved_leave_days}
                </strong>
                <span className="kpi-hint">Excluded from rate</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-emerald">
                <Percent size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Avg Batch Attendance</span>
                <strong className="kpi-value">
                  {reportData.summary.average_attendance_percentage}%
                </strong>
                <span className="kpi-hint">{reportData.batch.batch_name}</span>
              </div>
            </article>
          </section>

          {!reportData.has_attendance_records && (
            <div className="status-banner preview">
              <div className="status-banner-content">
                <ClipboardList size={18} />
                <div>
                  <strong>No Monthly Attendance Recorded Yet</strong>
                  <p>
                    {reportData.batch.phase_name} —{" "}
                    {reportData.batch.batch_name} has zero recorded attendance
                    sessions in {reportData.month_year}.
                  </p>
                </div>
              </div>
            </div>
          )}

          <section className="panel-card">
            <div className="panel-header">
              <div>
                <h3>
                  Learner-wise Monthly Report ({reportData.month_year})
                </h3>
                <p>
                  {reportData.batch.phase_name} — {reportData.batch.batch_name}{" "}
                  · {pagination.total_records} matching learner(s)
                </p>
              </div>
            </div>

            {reportData.rows.length === 0 ? (
              <div className="empty-state">
                <Users size={26} />
                <h4>No matching learners found</h4>
                <p>Try clearing the search query.</p>
              </div>
            ) : (
              <>
                <div className="table-wrap desktop-only-table">
                  <table className="trainer-table">
                    <thead>
                      <tr>
                        <th>Learner ID</th>
                        <th>Learner Name</th>
                        <th>Working Days</th>
                        <th>Present Days</th>
                        <th>Absent Days</th>
                        <th>Late Days</th>
                        <th>Approved Leave</th>
                        <th>Attendance %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.rows.map((r) => (
                        <tr key={r.learner_id}>
                          <td>
                            <span className="batch-id-chip">
                              {r.student_id}
                            </span>
                          </td>
                          <td>
                            <div className="cell-primary">{r.learner_name}</div>
                            <span className="cell-secondary">{r.email}</span>
                          </td>
                          <td>{r.working_days}</td>
                          <td>{r.present_days}</td>
                          <td>{r.absent_days}</td>
                          <td>{r.late_days}</td>
                          <td>{r.approved_leave_days}</td>
                          <td>
                            <span className="attendance-rate-pill">
                              {r.attendance_percentage}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-card-list">
                  {reportData.rows.map((r) => (
                    <div className="mobile-data-card" key={r.learner_id}>
                      <div className="mobile-card-top">
                        <div>
                          <strong>{r.learner_name}</strong>
                          <span className="cell-secondary">{r.student_id}</span>
                        </div>
                        <span className="attendance-rate-pill">
                          {r.attendance_percentage}%
                        </span>
                      </div>
                      <div className="history-mobile-meta">
                        <span>Working: {r.working_days}</span>
                        <span>Present: {r.present_days}</span>
                        <span>Absent: {r.absent_days}</span>
                        <span>Late: {r.late_days}</span>
                        <span>Leave: {r.approved_leave_days}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {pagination.total_pages > 1 && (
              <div className="pagination-bar">
                <span className="pagination-info">
                  Page {pagination.page} of {pagination.total_pages}
                </span>
                <div className="pagination-buttons">
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={pagination.page >= pagination.total_pages}
                    onClick={() =>
                      setPage((p) => Math.min(pagination.total_pages, p + 1))
                    }
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* ======================================================
          3. INDIVIDUAL LEARNER REPORT VIEW
         ====================================================== */}
      {activeTab === "learner" && reportData?.learner && (
        <>
          <section className="panel-card">
            <div className="panel-header">
              <div>
                <h3>
                  {reportData.learner.name} ({reportData.learner.student_id})
                </h3>
                <p>
                  {reportData.learner.phase_name} —{" "}
                  {reportData.learner.batch_name} · Course:{" "}
                  {reportData.learner.course_name} · {reportData.learner.email}
                </p>
              </div>
              <span className="attendance-rate-pill">
                {reportData.summary.attendance_percentage}% Attendance
              </span>
            </div>

            <div className="kpi-grid">
              <article className="kpi-card">
                <div className="kpi-icon tone-violet">
                  <Percent size={18} />
                </div>
                <div className="kpi-body">
                  <span className="kpi-label">Attendance %</span>
                  <strong className="kpi-value">
                    {reportData.summary.attendance_percentage}%
                  </strong>
                  <span className="kpi-hint">
                    {reportData.month_year || "All Recorded Months"}
                  </span>
                </div>
              </article>
              <article className="kpi-card">
                <div className="kpi-icon tone-emerald">
                  <CheckCircle2 size={18} />
                </div>
                <div className="kpi-body">
                  <span className="kpi-label">Present Days</span>
                  <strong className="kpi-value">
                    {reportData.summary.present_days}
                  </strong>
                  <span className="kpi-hint">
                    Out of {reportData.summary.working_days} working days
                  </span>
                </div>
              </article>
              <article className="kpi-card">
                <div className="kpi-icon tone-rose">
                  <XCircle size={18} />
                </div>
                <div className="kpi-body">
                  <span className="kpi-label">Absent Days</span>
                  <strong className="kpi-value">
                    {reportData.summary.absent_days}
                  </strong>
                  <span className="kpi-hint">Not attended</span>
                </div>
              </article>
              <article className="kpi-card">
                <div className="kpi-icon tone-amber">
                  <Clock size={18} />
                </div>
                <div className="kpi-body">
                  <span className="kpi-label">Late Days</span>
                  <strong className="kpi-value">
                    {reportData.summary.late_days}
                  </strong>
                  <span className="kpi-hint">Late arrivals</span>
                </div>
              </article>
              <article className="kpi-card">
                <div className="kpi-icon tone-lavender">
                  <CalendarClock size={18} />
                </div>
                <div className="kpi-body">
                  <span className="kpi-label">Approved Leave</span>
                  <strong className="kpi-value">
                    {reportData.summary.approved_leave_days}
                  </strong>
                  <span className="kpi-hint">Excluded from rate</span>
                </div>
              </article>
            </div>
          </section>

          <section className="dashboard-two-col">
            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Monthly Attendance Trend</h3>
                  <p>Attendance % by recorded month</p>
                </div>
              </div>
              {reportData.monthly_breakdown.length === 0 ? (
                <div className="empty-state">
                  <BarChart3 size={24} />
                  <h4>No monthly attendance history</h4>
                  <p>No attendance sessions recorded for this learner yet.</p>
                </div>
              ) : (
                <div className="admin-chart-box">
                  <Bar
                    data={learnerMonthlyBar}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { display: false } },
                      scales: {
                        y: { beginAtZero: true, max: 100 },
                        x: { grid: { display: false } },
                      },
                    }}
                  />
                </div>
              )}
            </article>

            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Leave Application History</h3>
                  <p>
                    {reportData.leave_history.length} application(s) submitted
                  </p>
                </div>
              </div>
              {reportData.leave_history.length === 0 ? (
                <div className="empty-state">
                  <CalendarClock size={24} />
                  <h4>No leave applications</h4>
                  <p>This learner has not submitted any leave applications.</p>
                </div>
              ) : (
                <ul className="audit-log-list">
                  {reportData.leave_history.map((lv) => (
                    <li className="audit-log-item" key={lv.leave_id}>
                      <div className="audit-log-head">
                        <strong>
                          {lv.start_date} – {lv.end_date}
                        </strong>
                        <span className={getStatusPillClass(lv.leave_status)}>
                          {lv.leave_status}
                        </span>
                      </div>
                      <p className="audit-reason">{lv.leave_reason}</p>
                      <div className="audit-meta">
                        <span>
                          {lv.phase_name} — {lv.batch_name}
                        </span>
                        <span>
                          {lv.reviewer_remarks || "No reviewer remarks"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>

          <section className="panel-card">
            <div className="panel-header">
              <div>
                <h3>Complete Date-wise Attendance History</h3>
                <p>
                  {reportData.attendance_history.length} recorded attendance
                  entry(s)
                </p>
              </div>
            </div>
            {reportData.attendance_history.length === 0 ? (
              <div className="empty-state">
                <ClipboardList size={24} />
                <h4>No attendance records found</h4>
                <p>Attendance history appears once sessions are marked.</p>
              </div>
            ) : (
              <>
                <div className="table-wrap desktop-only-table">
                  <table className="trainer-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Phase &amp; Batch</th>
                        <th>Status</th>
                        <th>Arrival Time</th>
                        <th>Notes</th>
                        <th>Trainer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.attendance_history.map((r) => (
                        <tr key={r.attendance_id}>
                          <td>
                            <strong>{r.attendance_date}</strong>
                          </td>
                          <td>
                            {r.phase_name} — {r.batch_name}
                          </td>
                          <td>
                            <span className={getStatusPillClass(r.status)}>
                              {r.status}
                            </span>
                          </td>
                          <td>{r.arrival_time || "—"}</td>
                          <td>{r.absence_reason || "—"}</td>
                          <td>{r.trainer_name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-card-list">
                  {reportData.attendance_history.map((r) => (
                    <div className="mobile-data-card" key={r.attendance_id}>
                      <div className="mobile-card-top">
                        <div>
                          <strong>{r.attendance_date}</strong>
                          <span className="cell-secondary">
                            {r.phase_name} — {r.batch_name}
                          </span>
                        </div>
                        <span className={getStatusPillClass(r.status)}>
                          {r.status}
                        </span>
                      </div>
                      <div className="history-mobile-meta">
                        <span>Trainer: {r.trainer_name}</span>
                        {r.arrival_time && (
                          <span>Arrival: {r.arrival_time}</span>
                        )}
                        {r.absence_reason && (
                          <span>Notes: {r.absence_reason}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* ======================================================
          4. BATCH-WISE ATTENDANCE REPORT VIEW
         ====================================================== */}
      {activeTab === "batch" && reportData?.batch && (
        <>
          <section className="kpi-grid">
            <article className="kpi-card">
              <div className="kpi-icon tone-violet">
                <Layers size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Active Learners</span>
                <strong className="kpi-value">
                  {reportData.summary.total_active_learners}
                </strong>
                <span className="kpi-hint">
                  {reportData.batch.phase_name} — {reportData.batch.batch_name}
                </span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-emerald">
                <CheckCircle2 size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Present Count</span>
                <strong className="kpi-value">
                  {reportData.summary.present_count}
                </strong>
                <span className="kpi-hint">Total present marks</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-rose">
                <XCircle size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Absent Count</span>
                <strong className="kpi-value">
                  {reportData.summary.absent_count}
                </strong>
                <span className="kpi-hint">Total absent marks</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-amber">
                <Clock size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Late Count</span>
                <strong className="kpi-value">
                  {reportData.summary.late_count}
                </strong>
                <span className="kpi-hint">Total late marks</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-lavender">
                <CalendarClock size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Approved Leave</span>
                <strong className="kpi-value">
                  {reportData.summary.approved_leave_count}
                </strong>
                <span className="kpi-hint">Total leave marks</span>
              </div>
            </article>
            <article className="kpi-card">
              <div className="kpi-icon tone-indigo">
                <Percent size={20} />
              </div>
              <div className="kpi-body">
                <span className="kpi-label">Avg Attendance %</span>
                <strong className="kpi-value">
                  {reportData.summary.average_attendance_percentage}%
                </strong>
                <span className="kpi-hint">
                  {reportData.month_year || "All Completed Sessions"}
                </span>
              </div>
            </article>
          </section>

          <section className="dashboard-two-col">
            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Batch Attendance Distribution</h3>
                  <p>
                    {reportData.batch.phase_name} —{" "}
                    {reportData.batch.batch_name}
                  </p>
                </div>
                <span className="attendance-rate-pill">
                  {reportData.summary.average_attendance_percentage}% Avg
                </span>
              </div>
              <div className="analytics-body">
                <div className="doughnut-wrapper">
                  <Doughnut
                    data={batchDoughnutData}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      cutout: "68%",
                      plugins: { legend: { display: false } },
                    }}
                  />
                  <div className="doughnut-center">
                    <strong>{batchDistTotal}</strong>
                    <span>Marks</span>
                  </div>
                </div>
                <div className="analytics-breakdown">
                  <div className="breakdown-row-top">
                    <span className="breakdown-label">
                      <span className="legend-dot dot-emerald" /> Present
                    </span>
                    <span className="breakdown-nums">{batchDist.present}</span>
                  </div>
                  <div className="breakdown-row-top">
                    <span className="breakdown-label">
                      <span className="legend-dot dot-rose" /> Absent
                    </span>
                    <span className="breakdown-nums">{batchDist.absent}</span>
                  </div>
                  <div className="breakdown-row-top">
                    <span className="breakdown-label">
                      <span className="legend-dot dot-amber" /> Late
                    </span>
                    <span className="breakdown-nums">{batchDist.late}</span>
                  </div>
                  <div className="breakdown-row-top">
                    <span className="breakdown-label">
                      <span className="legend-dot dot-violet" /> Approved Leave
                    </span>
                    <span className="breakdown-nums">{batchDist.on_leave}</span>
                  </div>
                </div>
              </div>
            </article>

            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Learner Comparison Overview</h3>
                  <p>
                    {reportData.has_attendance_records
                      ? "Top learner percentages in current page"
                      : "No attendance recorded for this batch yet"}
                  </p>
                </div>
              </div>
              {!reportData.has_attendance_records ? (
                <div className="empty-state">
                  <BarChart3 size={24} />
                  <h4>No attendance history yet</h4>
                  <p>
                    Summary metrics show 0 until a trainer marks attendance for
                    this batch.
                  </p>
                </div>
              ) : (
                <div className="admin-chart-box">
                  <Bar
                    data={{
                      labels: reportData.rows
                        .slice(0, 10)
                        .map((r) => r.learner_name.split(" ")[0]),
                      datasets: [
                        {
                          label: "Attendance %",
                          data: reportData.rows
                            .slice(0, 10)
                            .map((r) => r.attendance_percentage),
                          backgroundColor: "#7c3aed",
                          borderRadius: 6,
                          maxBarThickness: 32,
                        },
                      ],
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      plugins: { legend: { display: false } },
                      scales: {
                        y: { beginAtZero: true, max: 100 },
                        x: { grid: { display: false } },
                      },
                    }}
                  />
                </div>
              )}
            </article>
          </section>

          <section className="panel-card">
            <div className="panel-header">
              <div>
                <h3>Learner-wise Comparison Table</h3>
                <p>
                  Showing {reportData.rows.length} of{" "}
                  {pagination.total_records} active learner(s)
                </p>
              </div>
            </div>

            {reportData.rows.length === 0 ? (
              <div className="empty-state">
                <Users size={24} />
                <h4>No matching learners</h4>
                <p>Adjust your search filter.</p>
              </div>
            ) : (
              <>
                <div className="table-wrap desktop-only-table">
                  <table className="trainer-table">
                    <thead>
                      <tr>
                        <th>Learner ID</th>
                        <th>Learner Name</th>
                        <th>Working Days</th>
                        <th>Present</th>
                        <th>Absent</th>
                        <th>Late</th>
                        <th>Approved Leave</th>
                        <th>Attendance %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportData.rows.map((r) => (
                        <tr key={r.learner_id}>
                          <td>
                            <span className="batch-id-chip">
                              {r.student_id}
                            </span>
                          </td>
                          <td>
                            <div className="cell-primary">{r.learner_name}</div>
                            <span className="cell-secondary">{r.email}</span>
                          </td>
                          <td>{r.working_days}</td>
                          <td>{r.present_days}</td>
                          <td>{r.absent_days}</td>
                          <td>{r.late_days}</td>
                          <td>{r.approved_leave_days}</td>
                          <td>
                            <span className="attendance-rate-pill">
                              {r.attendance_percentage}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mobile-card-list">
                  {reportData.rows.map((r) => (
                    <div className="mobile-data-card" key={r.learner_id}>
                      <div className="mobile-card-top">
                        <div>
                          <strong>{r.learner_name}</strong>
                          <span className="cell-secondary">
                            {r.student_id} · {r.email}
                          </span>
                        </div>
                        <span className="attendance-rate-pill">
                          {r.attendance_percentage}%
                        </span>
                      </div>
                      <div className="history-mobile-meta">
                        <span>Working: {r.working_days}</span>
                        <span>
                          Present: {r.present_days} · Late: {r.late_days}
                        </span>
                        <span>
                          Absent: {r.absent_days} · Approved Leave:{" "}
                          {r.approved_leave_days}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {pagination.total_pages > 1 && (
              <div className="pagination-bar">
                <span className="pagination-info">
                  Page {pagination.page} of {pagination.total_pages}
                </span>
                <div className="pagination-buttons">
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={pagination.page >= pagination.total_pages}
                    onClick={() =>
                      setPage((p) => Math.min(pagination.total_pages, p + 1))
                    }
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </AdminLayout>
  );
}

export default AdminReports;

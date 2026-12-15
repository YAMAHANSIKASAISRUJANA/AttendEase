import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ClipboardCheck,
  FileEdit,
  Loader2,
  Search,
} from "lucide-react";
import LearnerLayout from "./LearnerLayout";
import {
  clearLearnerSession,
  fetchLearnerAttendance,
} from "./services/learnerApi";

function formatDisplayDate(iso) {
  if (!iso) return "—";
  const parts = String(iso).split("-");
  if (parts.length === 3) {
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
  }
  return String(iso);
}

function getStatusBadge(status) {
  switch (String(status || "").toUpperCase()) {
    case "PRESENT":
      return "status-pill status-success";
    case "ABSENT":
      return "status-pill status-danger";
    case "LATE":
      return "status-pill status-warning";
    case "ON_LEAVE":
      return "status-pill status-lavender";
    default:
      return "status-pill status-neutral";
  }
}

function LearnerAttendance() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [monthFilter, setMonthFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [batchFilter, setBatchFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");

  useEffect(() => {
    let isMounted = true;
    const params = {};
    if (monthFilter) params.month = monthFilter;
    if (statusFilter !== "ALL") params.status = statusFilter;
    if (batchFilter) params.batch_id = batchFilter;

    fetchLearnerAttendance(params)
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
        setError(err?.message || "Unable to fetch attendance history.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [batchFilter, monthFilter, navigate, statusFilter]);

  const records = useMemo(
    () => (Array.isArray(data?.records) ? data.records : []),
    [data]
  );

  const filteredRecords = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      [
        r.attendance_date,
        r.status,
        r.batch_name,
        r.phase_name,
        r.trainer_name,
        r.absence_reason,
        r.remarks,
        r.last_correction_reason,
      ].some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [records, searchInput]);

  const summary = data?.summary || {
    total_records: 0,
    present: 0,
    absent: 0,
    late: 0,
    on_leave: 0,
    attendance_percentage: 0,
  };
  const learner = data?.learner || null;
  const enrollments = Array.isArray(learner?.enrollments)
    ? learner.enrollments
    : [];

  return (
    <LearnerLayout
      title="My Attendance"
      subtitle="Read-only attendance records & trainer correction audit trail"
      learnerProfile={learner}
    >
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Attendance Ledger</span>
          <h2>My Daily Attendance</h2>
          <p>
            Review your marked sessions, late arrival timestamps, approved
            leave status, and any corrections logged by trainers.
          </p>
        </div>

        <div className="intro-summary-chips">
          <div className="intro-stat-chip">
            <ClipboardCheck size={16} />
            <div>
              <strong>{summary.attendance_percentage}%</strong>
              <span>Attendance Rate</span>
            </div>
          </div>
          <div className="intro-stat-chip">
            <div>
              <strong>
                {summary.present}P / {summary.absent}A / {summary.late}L /{" "}
                {summary.on_leave}OL
              </strong>
              <span>{summary.total_records} Recorded Days</span>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Unable to Load Attendance</strong>
              <p>{error}</p>
            </div>
          </div>
        </div>
      )}

      <section className="panel-card toolbar-card">
        <div className="filter-toolbar">
          <div className="search-input-wrap">
            <Search size={15} className="search-input-icon" />
            <input
              type="text"
              className="search-input"
              placeholder="Search date, trainer, remarks, or batch..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <input
            aria-label="Filter by month"
            type="month"
            className="date-input"
            value={monthFilter}
            onChange={(e) => {
              setLoading(true);
              setMonthFilter(e.target.value);
            }}
          />

          {enrollments.length > 1 && (
            <select
              aria-label="Filter by batch"
              className="filter-select"
              value={batchFilter}
              onChange={(e) => {
                setLoading(true);
                setBatchFilter(e.target.value);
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

          <div className="filter-pills-group">
            {["ALL", "PRESENT", "ABSENT", "LATE", "ON_LEAVE"].map((st) => (
              <button
                key={st}
                type="button"
                className={`filter-pill ${statusFilter === st ? "active" : ""}`}
                onClick={() => {
                  setLoading(true);
                  setStatusFilter(st);
                }}
              >
                {st === "ALL" ? "All" : st.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel-card">
        {loading ? (
          <div className="panel-loading">
            <Loader2 size={20} className="spin-icon" />
            <span>Loading your attendance history...</span>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="empty-state">
            <ClipboardCheck size={26} />
            <h4>No matching attendance records</h4>
            <p>
              Try clearing your month/status filter or wait for your trainer to
              submit attendance.
            </p>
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
                    <th>Notes / Reason</th>
                    <th>Marked By</th>
                    <th>Corrections</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((r) => (
                    <tr key={r.attendance_id}>
                      <td>
                        <strong>{formatDisplayDate(r.attendance_date)}</strong>
                      </td>
                      <td>
                        <div className="cell-primary">{r.batch_name}</div>
                        <span className="cell-secondary">{r.phase_name}</span>
                      </td>
                      <td>
                        <span className={getStatusBadge(r.status)}>
                          {r.status}
                        </span>
                      </td>
                      <td>{r.arrival_time || "—"}</td>
                      <td>{r.absence_reason || r.remarks || "—"}</td>
                      <td>{r.trainer_name || "—"}</td>
                      <td>
                        {r.correction_count > 0 ? (
                          <span
                            className="status-pill status-lavender"
                            title={r.last_correction_reason || ""}
                          >
                            <FileEdit size={11} style={{ marginRight: 4 }} />
                            Updated ({r.correction_count})
                          </span>
                        ) : (
                          <span className="cell-secondary">Original</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {filteredRecords.map((r) => (
                <div className="mobile-data-card" key={r.attendance_id}>
                  <div className="mobile-card-top">
                    <div>
                      <strong>{formatDisplayDate(r.attendance_date)}</strong>
                      <span className="cell-secondary">
                        {r.phase_name} — {r.batch_name}
                      </span>
                    </div>
                    <span className={getStatusBadge(r.status)}>{r.status}</span>
                  </div>
                  <div className="history-mobile-meta">
                    <span>Trainer: {r.trainer_name || "—"}</span>
                    {r.arrival_time && <span>Arrival: {r.arrival_time}</span>}
                    {(r.absence_reason || r.remarks) && (
                      <span>Note: {r.absence_reason || r.remarks}</span>
                    )}
                    {r.correction_count > 0 && (
                      <span>
                        Corrected ({r.correction_count}x):{" "}
                        {r.last_correction_reason}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </LearnerLayout>
  );
}

export default LearnerAttendance;

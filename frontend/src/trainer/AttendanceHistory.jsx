import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FilterX,
  History,
  Loader2,
  Percent,
  Search,
  UserCheck,
  UserMinus,
  UserX,
  Users,
  X,
} from "lucide-react";
import TrainerLayout from "./TrainerLayout";
import {
  fetchAssignedBatches,
  fetchTrainerAttendance,
} from "./services/trainerApi";

const STATUS_FILTERS = [
  { value: "", label: "All Statuses" },
  { value: "PRESENT", label: "Present" },
  { value: "ABSENT", label: "Absent" },
  { value: "LATE", label: "Late" },
  { value: "ON_LEAVE", label: "On Leave" },
];

function formatDisplayDate(isoDate) {
  if (!isoDate) return "—";
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return isoDate;
  const parsed = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTimestamp(isoTimestamp) {
  if (!isoTimestamp) return "—";
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp;
  return parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatArrivalTime(rawTime) {
  if (!rawTime) return "—";
  const parts = String(rawTime).split(":");
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}${
      parts[2] ? `:${parts[2].padStart(2, "0")}` : ""
    }`;
  }
  return rawTime;
}

function getStatusPillInfo(status) {
  switch (status) {
    case "PRESENT":
      return { label: "Present", className: "status-pill status-success" };
    case "ABSENT":
      return { label: "Absent", className: "status-pill status-danger" };
    case "LATE":
      return { label: "Late", className: "status-pill status-warning" };
    case "ON_LEAVE":
      return { label: "On Leave", className: "status-pill status-lavender" };
    default:
      return { label: status || "Unknown", className: "status-pill status-neutral" };
  }
}

function AttendanceHistory() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialBatchParam = useRef(searchParams.get("batchId") || "");

  const [trainerProfile, setTrainerProfile] = useState(null);
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);

  // Filters
  const [selectedPhaseId, setSelectedPhaseId] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState(
    () => searchParams.get("batchId") || ""
  );
  const [specificDate, setSpecificDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Pagination
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  // Data state
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    present: 0,
    absent: 0,
    late: 0,
    on_leave: 0,
    attendance_percentage: null,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 15,
    total_records: 0,
    total_pages: 1,
    has_next: false,
    has_prev: false,
  });
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [apiError, setApiError] = useState(null);

  // 1. Load assigned batches for Phase/Batch dropdowns
  useEffect(() => {
    let isMounted = true;
    fetchAssignedBatches()
      .then((data) => {
        if (!isMounted) return;
        const list = Array.isArray(data?.batches) ? data.batches : [];
        setBatches(list);
        setTrainerProfile(data?.trainer || null);

        if (initialBatchParam.current) {
          const matched = list.find(
            (b) => String(b.batch_id) === String(initialBatchParam.current)
          );
          if (matched && matched.phase_id) {
            setSelectedPhaseId(String(matched.phase_id));
          }
        }
      })
      .catch(() => {
        if (!isMounted) return;
      })
      .finally(() => {
        if (isMounted) setLoadingBatches(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // 2. Debounce search text to avoid duplicate API requests while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const dateRangeInvalid = Boolean(
    startDate && endDate && startDate > endDate
  );

  // 3. Fetch attendance records whenever filters or pagination change
  useEffect(() => {
    if (dateRangeInvalid) {
      return;
    }

    let isMounted = true;
    const params = {
      page,
      limit,
    };

    if (selectedPhaseId) params.phase_id = selectedPhaseId;
    if (selectedBatchId) params.batch_id = selectedBatchId;
    if (specificDate) params.attendance_date = specificDate;
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    if (selectedMonth) params.month = selectedMonth;
    if (selectedStatus) params.attendance_status = selectedStatus;
    if (debouncedSearch) params.search = debouncedSearch;

    fetchTrainerAttendance(params)
      .then((data) => {
        if (!isMounted) return;
        setRecords(Array.isArray(data?.records) ? data.records : []);
        setSummary(
          data?.summary || {
            total: 0,
            present: 0,
            absent: 0,
            late: 0,
            on_leave: 0,
            attendance_percentage: null,
          }
        );
        setPagination(
          data?.pagination || {
            page: 1,
            limit,
            total_records: 0,
            total_pages: 1,
            has_next: false,
            has_prev: false,
          }
        );
        setApiError(null);
      })
      .catch((error) => {
        if (!isMounted) return;
        setRecords([]);
        setApiError(error);
      })
      .finally(() => {
        if (isMounted) setLoadingRecords(false);
      });

    return () => {
      isMounted = false;
    };
  }, [
    selectedPhaseId,
    selectedBatchId,
    specificDate,
    startDate,
    endDate,
    selectedMonth,
    selectedStatus,
    debouncedSearch,
    page,
    limit,
    dateRangeInvalid,
  ]);

  const phases = useMemo(() => {
    const map = new Map();
    for (const batch of batches) {
      if (batch.phase_id && batch.phase_name) {
        map.set(String(batch.phase_id), batch.phase_name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [batches]);

  const batchOptions = useMemo(() => {
    if (!selectedPhaseId) return batches;
    return batches.filter((b) => String(b.phase_id) === String(selectedPhaseId));
  }, [batches, selectedPhaseId]);

  function beginLoadingIfValid(nextStart = startDate, nextEnd = endDate) {
    if (!(nextStart && nextEnd && nextStart > nextEnd)) {
      setLoadingRecords(true);
    }
  }

  function handlePhaseChange(nextPhaseId) {
    setSelectedPhaseId(nextPhaseId);
    if (
      selectedBatchId &&
      nextPhaseId &&
      !batches.some(
        (b) =>
          String(b.batch_id) === String(selectedBatchId) &&
          String(b.phase_id) === String(nextPhaseId)
      )
    ) {
      setSelectedBatchId("");
      if (searchParams.has("batchId")) {
        const next = new URLSearchParams(searchParams);
        next.delete("batchId");
        setSearchParams(next, { replace: true });
      }
    }
    setPage(1);
    beginLoadingIfValid();
  }

  function handleBatchChange(nextBatchId) {
    setSelectedBatchId(nextBatchId);
    const next = new URLSearchParams(searchParams);
    if (nextBatchId) {
      next.set("batchId", nextBatchId);
    } else {
      next.delete("batchId");
    }
    setSearchParams(next, { replace: true });
    setPage(1);
    beginLoadingIfValid();
  }

  function handleSpecificDateChange(val) {
    setSpecificDate(val);
    if (val) {
      setStartDate("");
      setEndDate("");
      setSelectedMonth("");
    }
    setPage(1);
    setLoadingRecords(true);
  }

  function handleStartDateChange(val) {
    setStartDate(val);
    if (val) {
      setSpecificDate("");
      setSelectedMonth("");
    }
    setPage(1);
    beginLoadingIfValid(val, endDate);
  }

  function handleEndDateChange(val) {
    setEndDate(val);
    if (val) {
      setSpecificDate("");
      setSelectedMonth("");
    }
    setPage(1);
    beginLoadingIfValid(startDate, val);
  }

  function handleMonthChange(val) {
    setSelectedMonth(val);
    if (val) {
      setSpecificDate("");
      setStartDate("");
      setEndDate("");
    }
    setPage(1);
    setLoadingRecords(true);
  }

  function handleStatusChange(val) {
    setSelectedStatus(val);
    setPage(1);
    beginLoadingIfValid();
  }

  function handleSearchChange(val) {
    setSearchInput(val);
    setPage(1);
    if (val.trim() !== debouncedSearch) {
      beginLoadingIfValid();
    }
  }

  function handleLimitChange(val) {
    setLimit(Number(val));
    setPage(1);
    beginLoadingIfValid();
  }

  function handlePageChange(nextPage) {
    setPage(nextPage);
    beginLoadingIfValid();
  }

  function handleClearFilters() {
    setSelectedPhaseId("");
    setSelectedBatchId("");
    setSpecificDate("");
    setStartDate("");
    setEndDate("");
    setSelectedMonth("");
    setSelectedStatus("");
    setSearchInput("");
    setDebouncedSearch("");
    setPage(1);
    setLoadingRecords(true);
    if (searchParams.has("batchId")) {
      const next = new URLSearchParams(searchParams);
      next.delete("batchId");
      setSearchParams(next, { replace: true });
    }
  }

  const hasActiveFilters = Boolean(
    selectedPhaseId ||
      selectedBatchId ||
      specificDate ||
      startDate ||
      endDate ||
      selectedMonth ||
      selectedStatus ||
      searchInput.trim()
  );

  const startIndex =
    pagination.total_records === 0
      ? 0
      : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(
    pagination.page * pagination.limit,
    pagination.total_records
  );

  return (
    <TrainerLayout
      title="Attendance History"
      subtitle="Read-only historical attendance records across your assigned batches"
      trainerProfile={trainerProfile}
    >
      {/* Page Intro */}
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Trainer Attendance Logs</span>
          <h2>Attendance History</h2>
          <p>
            Inspect submitted attendance records by phase, batch, date, month,
            status, or learner across your assigned cohorts.
          </p>
        </div>

        <div className="welcome-actions">
          <div className="attendance-rate-pill">
            <Percent size={15} />
            <span>
              Attendance Rate:{" "}
              <strong>
                {summary.attendance_percentage !== null &&
                summary.attendance_percentage !== undefined
                  ? `${summary.attendance_percentage}%`
                  : "—"}
              </strong>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() =>
              navigate(
                selectedBatchId
                  ? `/trainer/attendance?batchId=${selectedBatchId}`
                  : "/trainer/attendance"
              )
            }
          >
            <ClipboardCheck size={15} />
            <span>Mark Attendance</span>
          </button>
        </div>
      </section>

      {/* Summary Cards */}
      <section
        className="attendance-summary-grid"
        aria-label="Filtered attendance summary"
      >
        <article className="kpi-card">
          <div className="kpi-icon tone-violet">
            <Users size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Total Records</span>
            <strong className="kpi-value">{summary.total}</strong>
            <span className="kpi-hint">Matching filters</span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-emerald">
            <UserCheck size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Present</span>
            <strong className="kpi-value">{summary.present}</strong>
            <span className="kpi-hint">Counted in rate</span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-rose">
            <UserX size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Absent</span>
            <strong className="kpi-value">{summary.absent}</strong>
            <span className="kpi-hint">Counted in rate</span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-amber">
            <Clock size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Late</span>
            <strong className="kpi-value">{summary.late}</strong>
            <span className="kpi-hint">Counted as attended</span>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-lavender">
            <UserMinus size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">On Leave</span>
            <strong className="kpi-value">{summary.on_leave}</strong>
            <span className="kpi-hint">Excluded from rate</span>
          </div>
        </article>
      </section>

      {/* Filters Panel */}
      <section className="panel-card toolbar-card">
        <div className="history-filters-grid">
          <div className="control-field">
            <label htmlFor="history-phase">Phase</label>
            <select
              id="history-phase"
              className="filter-select"
              value={selectedPhaseId}
              disabled={loadingBatches}
              onChange={(e) => handlePhaseChange(e.target.value)}
            >
              <option value="">All Phases</option>
              {phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="control-field">
            <label htmlFor="history-batch">Batch</label>
            <select
              id="history-batch"
              className="filter-select"
              value={selectedBatchId}
              disabled={loadingBatches}
              onChange={(e) => handleBatchChange(e.target.value)}
            >
              <option value="">All Assigned Batches</option>
              {batchOptions.map((b) => (
                <option key={b.batch_id} value={String(b.batch_id)}>
                  {b.phase_name} — {b.batch_name}
                </option>
              ))}
            </select>
          </div>

          <div className="control-field">
            <label htmlFor="history-status">Attendance Status</label>
            <select
              id="history-status"
              className="filter-select"
              value={selectedStatus}
              onChange={(e) => handleStatusChange(e.target.value)}
            >
              {STATUS_FILTERS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="control-field">
            <label htmlFor="history-date">Specific Date</label>
            <div className="date-input-wrap">
              <Calendar size={15} className="date-input-icon" aria-hidden="true" />
              <input
                id="history-date"
                type="date"
                className="filter-select date-input"
                value={specificDate}
                onChange={(e) => handleSpecificDateChange(e.target.value)}
              />
            </div>
          </div>

          <div className="control-field">
            <label htmlFor="history-month">Month</label>
            <input
              id="history-month"
              type="month"
              className="filter-select"
              value={selectedMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
            />
          </div>

          <div className="control-field">
            <label htmlFor="history-start-date">Range Start</label>
            <input
              id="history-start-date"
              type="date"
              className="filter-select"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
            />
          </div>

          <div className="control-field">
            <label htmlFor="history-end-date">Range End</label>
            <input
              id="history-end-date"
              type="date"
              className="filter-select"
              value={endDate}
              onChange={(e) => handleEndDateChange(e.target.value)}
            />
          </div>

          <div className="control-field history-search-field">
            <label htmlFor="history-search">Search Learner</label>
            <div className="search-input-wrap">
              <Search size={15} className="search-input-icon" />
              <input
                id="history-search"
                type="text"
                className="search-input"
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search by learner name, email, or ID..."
              />
              {searchInput && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => handleSearchChange("")}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="history-toolbar-foot">
          <span className="history-formula-note">
            Attendance % = (Present + Late) / (Present + Absent + Late) × 100
          </span>

          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={handleClearFilters}
            disabled={!hasActiveFilters}
          >
            <FilterX size={14} />
            <span>Clear Filters</span>
          </button>
        </div>
      </section>

      {/* Validation / API Error Alerts */}
      {dateRangeInvalid && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Invalid Date Range</strong>
              <p>Range Start date cannot be later than Range End date.</p>
            </div>
          </div>
        </div>
      )}

      {apiError && !dateRangeInvalid && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Unable to Load Attendance History</strong>
              <p>{apiError.message}</p>
            </div>
          </div>
        </div>
      )}

      {/* Attendance Records Table */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h3>Attendance Records</h3>
            <p>
              {loadingRecords
                ? "Fetching attendance records..."
                : `Showing ${startIndex}–${endIndex} of ${pagination.total_records} record(s)`}
            </p>
          </div>

          <div className="history-page-size">
            <label htmlFor="history-limit">Rows:</label>
            <select
              id="history-limit"
              className="filter-select compact"
              value={limit}
              onChange={(e) => handleLimitChange(e.target.value)}
            >
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        {loadingRecords ? (
          <div className="panel-loading history-loading">
            <Loader2 size={20} className="spin-icon" />
            <span>Loading attendance history...</span>
          </div>
        ) : records.length === 0 ? (
          <div className="empty-state">
            <History size={30} />
            <h4>No attendance records found</h4>
            <p>
              {hasActiveFilters
                ? "No records match your selected filters. Try adjusting or clearing filters."
                : "No attendance has been submitted yet for your assigned batches."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={handleClearFilters}
              >
                <FilterX size={14} />
                <span>Clear Filters</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop & Tablet Table */}
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table history-table">
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th>Learner ID</th>
                    <th>Phase</th>
                    <th>Batch</th>
                    <th>Attendance Date</th>
                    <th>Status</th>
                    <th>Arrival Time</th>
                    <th>Absence Reason</th>
                    <th>Trainer</th>
                    <th>Marked At</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((rec) => {
                    const pill = getStatusPillInfo(rec.attendance_status);
                    return (
                      <tr key={rec.attendance_id}>
                        <td>
                          <div className="cell-primary">{rec.learner_name}</div>
                          <div className="cell-secondary">{rec.learner_email}</div>
                        </td>
                        <td>
                          <span className="learner-count-chip">
                            {rec.student_id}
                          </span>
                        </td>
                        <td>{rec.phase_name}</td>
                        <td>
                          <div className="cell-primary">{rec.batch_name}</div>
                        </td>
                        <td>{formatDisplayDate(rec.attendance_date)}</td>
                        <td>
                          <span className={pill.className}>{pill.label}</span>
                        </td>
                        <td>
                          {rec.attendance_status === "LATE"
                            ? formatArrivalTime(rec.arrival_time)
                            : "—"}
                        </td>
                        <td className="reason-cell">
                          {rec.attendance_status === "ABSENT" && rec.absence_reason
                            ? rec.absence_reason
                            : "—"}
                        </td>
                        <td>{rec.trainer_name}</td>
                        <td>
                          <span className="cell-secondary">
                            {formatTimestamp(rec.marked_at)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mobile-card-list">
              {records.map((rec) => {
                const pill = getStatusPillInfo(rec.attendance_status);
                return (
                  <div className="mobile-data-card" key={rec.attendance_id}>
                    <div className="mobile-card-top">
                      <div>
                        <strong>{rec.learner_name}</strong>
                        <span className="cell-secondary">
                          {rec.student_id} · {rec.learner_email}
                        </span>
                      </div>
                      <span className={pill.className}>{pill.label}</span>
                    </div>

                    <div className="history-mobile-meta">
                      <span>
                        <strong>Cohort:</strong> {rec.phase_name} — {rec.batch_name}
                      </span>
                      <span>
                        <strong>Date:</strong>{" "}
                        {formatDisplayDate(rec.attendance_date)}
                      </span>
                      {rec.attendance_status === "LATE" && rec.arrival_time && (
                        <span>
                          <strong>Arrival:</strong>{" "}
                          {formatArrivalTime(rec.arrival_time)}
                        </span>
                      )}
                      {rec.attendance_status === "ABSENT" &&
                        rec.absence_reason && (
                          <span>
                            <strong>Reason:</strong> {rec.absence_reason}
                          </span>
                        )}
                      <span>
                        <strong>Marked by:</strong> {rec.trainer_name} (
                        {formatTimestamp(rec.marked_at)})
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Controls */}
            {pagination.total_pages > 1 && (
              <div className="pagination-bar">
                <span className="pagination-info">
                  Page <strong>{pagination.page}</strong> of{" "}
                  <strong>{pagination.total_pages}</strong>
                </span>
                <div className="pagination-buttons">
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={!pagination.has_prev}
                    onClick={() => handlePageChange(pagination.page - 1)}
                  >
                    <ChevronLeft size={14} />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    disabled={!pagination.has_next}
                    onClick={() => handlePageChange(pagination.page + 1)}
                  >
                    <span>Next</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </TrainerLayout>
  );
}

export default AttendanceHistory;

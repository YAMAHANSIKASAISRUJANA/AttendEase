import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileEdit,
  History,
  Loader2,
  Lock,
  Search,
  ShieldAlert,
  UserCheck,
  X,
} from "lucide-react";
import TrainerLayout from "./TrainerLayout";
import {
  correctTrainerAttendance,
  fetchAssignedBatches,
  fetchAttendanceCorrections,
  fetchTrainerAttendance,
} from "./services/trainerApi";

const STATUS_CHOICES = [
  { value: "PRESENT", label: "Present", tone: "emerald" },
  { value: "ABSENT", label: "Absent", tone: "rose" },
  { value: "LATE", label: "Late", tone: "amber" },
  { value: "ON_LEAVE", label: "On Leave", tone: "violet" },
];

function formatDisplayDate(isoDate) {
  if (!isoDate) return "—";
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return isoDate;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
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

function toTimeInputValue(timeStr) {
  if (!timeStr) return "09:15";
  const parts = String(timeStr).split(":");
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
  }
  return "09:15";
}

function AttendanceCorrection() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [trainerProfile, setTrainerProfile] = useState(null);
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);

  // Record lookup filters
  const [selectedPhaseId, setSelectedPhaseId] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState(
    () => searchParams.get("batchId") || ""
  );
  const [attendanceDate, setAttendanceDate] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  // Lookup results
  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total_records: 0,
    total_pages: 1,
    has_next: false,
    has_prev: false,
  });
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [recordsError, setRecordsError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Selected record & correction form
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [newStatus, setNewStatus] = useState("");
  const [arrivalTime, setArrivalTime] = useState("09:15");
  const [absenceReason, setAbsenceReason] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  // Confirmation modal & submit feedback
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [submitError, setSubmitError] = useState("");

  // Audit history for selected record
  const [corrections, setCorrections] = useState([]);
  const [loadingCorrections, setLoadingCorrections] = useState(false);
  const [correctionsError, setCorrectionsError] = useState(null);

  // 1. Load trainer's assigned batches
  useEffect(() => {
    let isMounted = true;
    fetchAssignedBatches()
      .then((data) => {
        if (!isMounted) return;
        const list = Array.isArray(data?.batches) ? data.batches : [];
        setBatches(list);
        setTrainerProfile(data?.trainer || null);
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

  // 2. Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // 3. Fetch trainer-scoped attendance records via existing history API
  useEffect(() => {
    let isMounted = true;
    const params = { page, limit: 10 };
    if (selectedPhaseId) params.phase_id = selectedPhaseId;
    if (selectedBatchId) params.batch_id = selectedBatchId;
    if (attendanceDate) params.attendance_date = attendanceDate;
    if (debouncedSearch) params.search = debouncedSearch;

    fetchTrainerAttendance(params)
      .then((data) => {
        if (!isMounted) return;
        const list = Array.isArray(data?.records) ? data.records : [];
        setRecords(list);
        setPagination(
          data?.pagination || {
            page: 1,
            limit: 10,
            total_records: list.length,
            total_pages: 1,
            has_next: false,
            has_prev: false,
          }
        );
        setRecordsError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        setRecords([]);
        setRecordsError(err);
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
    attendanceDate,
    debouncedSearch,
    page,
    reloadTick,
  ]);

  const selectedAttendanceId = selectedRecord?.attendance_id ?? null;

  // 4. Load immutable correction history whenever a record is selected
  useEffect(() => {
    if (!selectedAttendanceId) return;
    let isMounted = true;

    fetchAttendanceCorrections(selectedAttendanceId)
      .then((data) => {
        if (!isMounted) return;
        setCorrections(
          Array.isArray(data?.corrections) ? data.corrections : []
        );
        setCorrectionsError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        setCorrections([]);
        setCorrectionsError(err);
      })
      .finally(() => {
        if (isMounted) setLoadingCorrections(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedAttendanceId, reloadTick]);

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
    setLoadingRecords(true);
  }

  function handleBatchChange(nextBatchId) {
    setSelectedBatchId(nextBatchId);
    const next = new URLSearchParams(searchParams);
    if (nextBatchId) next.set("batchId", nextBatchId);
    else next.delete("batchId");
    setSearchParams(next, { replace: true });
    setPage(1);
    setLoadingRecords(true);
  }

  function handleDateChange(val) {
    setAttendanceDate(val);
    setPage(1);
    setLoadingRecords(true);
  }

  function handleSearchChange(val) {
    setSearchInput(val);
    setPage(1);
    if (val.trim() !== debouncedSearch) {
      setLoadingRecords(true);
    }
  }

  function handleSelectRecord(rec) {
    setSelectedRecord(rec);
    setNewStatus("");
    setArrivalTime(toTimeInputValue(rec.arrival_time));
    setAbsenceReason(rec.absence_reason || "");
    setCorrectionReason("");
    setSubmitError("");
    setSubmitSuccess("");
    setCorrections([]);
    setCorrectionsError(null);
    setLoadingCorrections(true);
  }

  const isLeaveProtected = Boolean(selectedRecord?.is_leave_protected);
  const hasPermissionError =
    recordsError?.status === 403 || correctionsError?.status === 403;
  const isSameStatus =
    Boolean(selectedRecord) &&
    Boolean(newStatus) &&
    newStatus === selectedRecord.attendance_status;
  const isReasonMissing = !correctionReason.trim();

  const canReviewCorrection =
    Boolean(selectedRecord) &&
    Boolean(newStatus) &&
    !isSameStatus &&
    !isReasonMissing &&
    !isLeaveProtected &&
    !hasPermissionError &&
    !submitting;

  function handleOpenReview() {
    setSubmitError("");
    setSubmitSuccess("");
    if (!canReviewCorrection) return;
    setConfirmOpen(true);
  }

  async function handleConfirmCorrection() {
    if (!selectedRecord || !canReviewCorrection) return;
    setSubmitting(true);
    setSubmitError("");

    const payload = {
      new_status: newStatus,
      correction_reason: correctionReason.trim(),
    };
    if (newStatus === "LATE" && arrivalTime) {
      payload.arrival_time =
        arrivalTime.length === 5 ? `${arrivalTime}:00` : arrivalTime;
    }
    if (newStatus === "ABSENT" && absenceReason.trim()) {
      payload.absence_reason = absenceReason.trim();
    }

    try {
      const response = await correctTrainerAttendance(
        selectedRecord.attendance_id,
        payload
      );
      setConfirmOpen(false);
      setSubmitSuccess(
        `Updated ${selectedRecord.learner_name} (${formatDisplayDate(
          selectedRecord.attendance_date
        )}) from ${selectedRecord.attendance_status} to ${newStatus}.`
      );
      if (response?.record) {
        setSelectedRecord(response.record);
      }
      setNewStatus("");
      setCorrectionReason("");
      setLoadingRecords(true);
      setLoadingCorrections(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setConfirmOpen(false);
      setSubmitError(err?.message || "Failed to submit attendance correction.");
    } finally {
      setSubmitting(false);
    }
  }

  const oldPill = getStatusPillInfo(selectedRecord?.attendance_status);
  const newPill = getStatusPillInfo(newStatus);

  return (
    <TrainerLayout
      title="Attendance Correction"
      subtitle="Authorized attendance adjustments with immutable audit logging"
      trainerProfile={trainerProfile}
    >
      {/* Page Intro */}
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Audit-Logged Adjustments</span>
          <h2>Attendance Correction</h2>
          <p>
            Select a previously marked attendance record, specify the corrected
            status and mandatory reason, and review full audit history.
          </p>
        </div>
      </section>

      {/* Filter Bar to Locate Attendance Record */}
      <section className="panel-card toolbar-card">
        <div className="correction-filters-grid">
          <div className="control-field">
            <label htmlFor="corr-phase">Phase</label>
            <select
              id="corr-phase"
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
            <label htmlFor="corr-batch">Assigned Batch</label>
            <select
              id="corr-batch"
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
            <label htmlFor="corr-date">Attendance Date</label>
            <div className="date-input-wrap">
              <Calendar size={15} className="date-input-icon" aria-hidden="true" />
              <input
                id="corr-date"
                type="date"
                className="filter-select date-input"
                value={attendanceDate}
                onChange={(e) => handleDateChange(e.target.value)}
              />
            </div>
          </div>

          <div className="control-field">
            <label htmlFor="corr-search">Search Learner</label>
            <div className="search-input-wrap">
              <Search size={15} className="search-input-icon" />
              <input
                id="corr-search"
                type="text"
                className="search-input"
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Name, email, or learner ID..."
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
      </section>

      {/* Success / Error Notifications */}
      {submitSuccess && (
        <div className="status-banner success" role="status">
          <div className="status-banner-content">
            <CheckCircle2 size={18} />
            <div>
              <strong>Attendance Corrected</strong>
              <p>{submitSuccess}</p>
            </div>
          </div>
        </div>
      )}

      {submitError && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Correction Blocked</strong>
              <p>{submitError}</p>
            </div>
          </div>
        </div>
      )}

      {recordsError && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Unable to Load Attendance Records</strong>
              <p>{recordsError.message}</p>
            </div>
          </div>
        </div>
      )}

      {/* Two-column Correction Workspace: Left = Record Picker, Right = Correction Form + Audit Log */}
      <section className="correction-workspace-grid">
        {/* Left: Selectable Attendance Records */}
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h3>1. Select Attendance Record</h3>
              <p>{pagination.total_records} matching record(s)</p>
            </div>
          </div>

          {loadingRecords ? (
            <div className="panel-loading history-loading">
              <Loader2 size={18} className="spin-icon" />
              <span>Loading records...</span>
            </div>
          ) : records.length === 0 ? (
            <div className="empty-state">
              <FileEdit size={28} />
              <h4>No attendance records found</h4>
              <p>
                Adjust your phase, batch, date, or learner search filters to
                locate a submitted attendance record.
              </p>
            </div>
          ) : (
            <>
              <div className="correction-record-list">
                {records.map((rec) => {
                  const pill = getStatusPillInfo(rec.attendance_status);
                  const isSelected =
                    selectedRecord?.attendance_id === rec.attendance_id;
                  return (
                    <button
                      type="button"
                      key={rec.attendance_id}
                      className={`correction-record-item ${
                        isSelected ? "is-selected" : ""
                      }`}
                      onClick={() => handleSelectRecord(rec)}
                    >
                      <div className="correction-item-top">
                        <div>
                          <strong>{rec.learner_name}</strong>
                          <span className="cell-secondary">
                            {rec.student_id} · {rec.phase_name} —{" "}
                            {rec.batch_name}
                          </span>
                        </div>
                        <span className={pill.className}>{pill.label}</span>
                      </div>

                      <div className="correction-item-foot">
                        <span>
                          Date: {formatDisplayDate(rec.attendance_date)}
                        </span>
                        {rec.is_leave_protected && (
                          <span className="leave-lock-tag">
                            <Lock size={11} />
                            Approved Leave Protected
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {pagination.total_pages > 1 && (
                <div className="pagination-bar">
                  <span className="pagination-info">
                    Page {pagination.page} / {pagination.total_pages}
                  </span>
                  <div className="pagination-buttons">
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      disabled={!pagination.has_prev}
                      onClick={() => {
                        setPage(pagination.page - 1);
                        setLoadingRecords(true);
                      }}
                    >
                      <ChevronLeft size={14} />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      disabled={!pagination.has_next}
                      onClick={() => {
                        setPage(pagination.page + 1);
                        setLoadingRecords(true);
                      }}
                    >
                      <span>Next</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </article>

        {/* Right: Correction Form + Audit History */}
        <div className="correction-right-stack">
          <article className="panel-card">
            <div className="panel-header">
              <div>
                <h3>2. Submit Correction</h3>
                <p>Review details and provide a mandatory reason</p>
              </div>
            </div>

            {!selectedRecord ? (
              <div className="empty-state">
                <UserCheck size={28} />
                <h4>No record selected</h4>
                <p>
                  Choose an attendance record from the left list to inspect and
                  correct its status.
                </p>
              </div>
            ) : (
              <div className="correction-form-body">
                {/* Selected Learner Metadata */}
                <div className="selected-learner-card">
                  <div className="selected-meta-grid">
                    <div>
                      <span>Learner Name</span>
                      <strong>{selectedRecord.learner_name}</strong>
                    </div>
                    <div>
                      <span>Learner ID</span>
                      <strong>{selectedRecord.student_id}</strong>
                    </div>
                    <div>
                      <span>Phase</span>
                      <strong>{selectedRecord.phase_name}</strong>
                    </div>
                    <div>
                      <span>Batch</span>
                      <strong>{selectedRecord.batch_name}</strong>
                    </div>
                    <div>
                      <span>Attendance Date</span>
                      <strong>
                        {formatDisplayDate(selectedRecord.attendance_date)}
                      </strong>
                    </div>
                    <div>
                      <span>Current Status</span>
                      <div className="current-status-wrap">
                        <span className={oldPill.className}>
                          {oldPill.label}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {isLeaveProtected && (
                  <div className="status-banner warning" role="alert">
                    <div className="status-banner-content">
                      <ShieldAlert size={18} />
                      <div>
                        <strong>Approved Leave Protected</strong>
                        <p>
                          This learner has an approved leave application or
                          official academy permission for{" "}
                          {formatDisplayDate(selectedRecord.attendance_date)}.
                          Trainers cannot overwrite approved leave records.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* New Status Selection */}
                <div className="control-field">
                  <label>New Attendance Status</label>
                  <div className="status-segmented">
                    {STATUS_CHOICES.map((opt) => {
                      const isActive = newStatus === opt.value;
                      const isOriginal =
                        opt.value === selectedRecord.attendance_status;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isLeaveProtected || submitting}
                          className={`status-seg-btn tone-${opt.tone} ${
                            isActive ? "is-selected" : ""
                          }`}
                          onClick={() => setNewStatus(opt.value)}
                          title={
                            isOriginal
                              ? "Same as current status"
                              : `Change status to ${opt.label}`
                          }
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {isSameStatus && (
                    <span className="auth-field-error">
                      Select a status different from{" "}
                      {selectedRecord.attendance_status}.
                    </span>
                  )}
                </div>

                {/* Optional Arrival Time or Absence Reason */}
                {newStatus === "LATE" && !isLeaveProtected && (
                  <div className="control-field">
                    <label htmlFor="corr-arrival-time">
                      Arrival Time (optional)
                    </label>
                    <input
                      id="corr-arrival-time"
                      type="time"
                      step="1"
                      className="inline-detail-input time"
                      value={arrivalTime}
                      onChange={(e) => setArrivalTime(e.target.value)}
                    />
                  </div>
                )}

                {newStatus === "ABSENT" && !isLeaveProtected && (
                  <div className="control-field">
                    <label htmlFor="corr-absence-reason">
                      Absence Reason (optional)
                    </label>
                    <input
                      id="corr-absence-reason"
                      type="text"
                      className="inline-detail-input"
                      placeholder="Enter learner absence reason if known"
                      value={absenceReason}
                      onChange={(e) => setAbsenceReason(e.target.value)}
                    />
                  </div>
                )}

                {/* Old vs New Status Comparison */}
                <div className="status-comparison-box">
                  <div className="comparison-side">
                    <span>Previous Status</span>
                    <span className={oldPill.className}>{oldPill.label}</span>
                  </div>
                  <ArrowRight size={18} className="comparison-arrow" />
                  <div className="comparison-side">
                    <span>New Status</span>
                    {newStatus ? (
                      <span className={newPill.className}>{newPill.label}</span>
                    ) : (
                      <span className="status-pill status-neutral">
                        Not selected
                      </span>
                    )}
                  </div>
                </div>

                {/* Mandatory Correction Reason */}
                <div className="control-field">
                  <label htmlFor="corr-reason">
                    Correction Reason <span className="required-star">*</span>
                  </label>
                  <textarea
                    id="corr-reason"
                    rows={3}
                    className="correction-textarea"
                    placeholder="Explain clearly why this attendance record is being corrected..."
                    value={correctionReason}
                    disabled={isLeaveProtected || submitting}
                    onChange={(e) => setCorrectionReason(e.target.value)}
                  />
                  {!isLeaveProtected && newStatus && !isSameStatus && isReasonMissing && (
                    <span className="auth-field-error">
                      A correction reason is mandatory before submission.
                    </span>
                  )}
                </div>

                <div className="correction-submit-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!canReviewCorrection}
                    onClick={handleOpenReview}
                  >
                    <FileEdit size={16} />
                    <span>Review Correction</span>
                  </button>
                </div>
              </div>
            )}
          </article>

          {/* Audit Correction History Section */}
          <article className="panel-card">
            <div className="panel-header">
              <div>
                <h3>Correction History</h3>
                <p>
                  {selectedRecord
                    ? `Immutable audit trail for ${selectedRecord.learner_name}`
                    : "Select an attendance record to view its correction audit logs"}
                </p>
              </div>
              {selectedRecord && (
                <span className="badge-pill badge-lavender">
                  {corrections.length} log(s)
                </span>
              )}
            </div>

            {!selectedRecord ? (
              <div className="empty-state">
                <History size={24} />
                <p>No attendance record selected yet.</p>
              </div>
            ) : loadingCorrections ? (
              <div className="panel-loading history-loading">
                <Loader2 size={18} className="spin-icon" />
                <span>Loading correction history...</span>
              </div>
            ) : correctionsError ? (
              <div className="status-banner error" role="alert">
                <div className="status-banner-content">
                  <AlertCircle size={18} />
                  <div>
                    <strong>Unable to Load Correction History</strong>
                    <p>{correctionsError.message}</p>
                  </div>
                </div>
              </div>
            ) : corrections.length === 0 ? (
              <div className="empty-state">
                <Clock size={24} />
                <h4>No corrections recorded</h4>
                <p>
                  This attendance record has not been modified since initial
                  submission.
                </p>
              </div>
            ) : (
              <ul className="audit-log-list">
                {corrections.map((log) => {
                  const prevPill = getStatusPillInfo(log.old_status);
                  const nextPill = getStatusPillInfo(log.new_status);
                  return (
                    <li className="audit-log-item" key={log.audit_id}>
                      <div className="audit-log-head">
                        <span className="batch-id-chip">
                          Audit #{log.audit_id}
                        </span>
                        <div className="audit-status-change">
                          <span className={prevPill.className}>
                            {prevPill.label}
                          </span>
                          <ArrowRight size={14} />
                          <span className={nextPill.className}>
                            {nextPill.label}
                          </span>
                        </div>
                      </div>
                      <p className="audit-reason">{log.correction_reason}</p>
                      <div className="audit-meta">
                        <span>Corrected by: {log.trainer_name}</span>
                        <span>{formatTimestamp(log.corrected_at)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </div>
      </section>

      {/* Confirmation Dialog */}
      {confirmOpen && selectedRecord && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-correction-title"
          onClick={() => !submitting && setConfirmOpen(false)}
        >
          <div className="trainer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trainer-modal-head">
              <div>
                <h3 id="confirm-correction-title">Confirm Attendance Correction</h3>
                <p>
                  This change updates the attendance record and writes an
                  immutable audit log.
                </p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
                aria-label="Close confirmation dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="confirm-details-box">
              <div className="confirm-detail-row">
                <span>Learner Name</span>
                <strong>{selectedRecord.learner_name}</strong>
              </div>
              <div className="confirm-detail-row">
                <span>Attendance Date</span>
                <strong>
                  {formatDisplayDate(selectedRecord.attendance_date)}
                </strong>
              </div>
              <div className="confirm-detail-row">
                <span>Status Change</span>
                <div className="audit-status-change">
                  <span className={oldPill.className}>{oldPill.label}</span>
                  <ArrowRight size={14} />
                  <span className={newPill.className}>{newPill.label}</span>
                </div>
              </div>
              <div className="confirm-detail-row stack">
                <span>Correction Reason</span>
                <p>{correctionReason.trim()}</p>
              </div>
            </div>

            <div className="trainer-modal-foot">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleConfirmCorrection}
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="spin-icon" />
                    <span>Saving Correction...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    <span>Confirm Correction</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </TrainerLayout>
  );
}

export default AttendanceCorrection;

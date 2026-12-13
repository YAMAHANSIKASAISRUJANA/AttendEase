import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  CalendarOff,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Loader2,
  Lock,
  Search,
  Send,
  UserCheck,
  UserMinus,
  UserX,
  Users,
  X,
} from "lucide-react";
import TrainerLayout from "./TrainerLayout";
import {
  fetchAssignedBatches,
  fetchBatchStudents,
  fetchTrainerAttendance,
  submitTrainerAttendance,
} from "./services/trainerApi";

const STATUS_OPTIONS = [
  { value: "PRESENT", label: "Present", tone: "emerald" },
  { value: "ABSENT", label: "Absent", tone: "rose" },
  { value: "LATE", label: "Late", tone: "amber" },
  { value: "ON_LEAVE", label: "On Leave", tone: "violet" },
];

function getTodayLocalIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function normalizeBatches(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.batches)) return data.batches;
  return [];
}

function normalizeStudents(data) {
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.students)
    ? data.students
    : [];
  return list.filter(
    (s) => !s.enrollment_status || s.enrollment_status.toUpperCase() === "ACTIVE"
  );
}

function toTimeInputValue(timeStr) {
  if (!timeStr) return "09:15";
  const parts = String(timeStr).split(":");
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
  }
  return "09:15";
}

function buildInitialDrafts(studentsList, existingRecords, approvedLeaves) {
  const existingMap = new Map();
  for (const rec of existingRecords || []) {
    existingMap.set(rec.learner_id, rec);
  }

  const leaveMap = new Map();
  for (const lv of approvedLeaves || []) {
    leaveMap.set(lv.learner_id, lv);
  }

  const drafts = {};
  for (const student of studentsList) {
    const existing = existingMap.get(student.learner_id);
    const approved = leaveMap.get(student.learner_id);

    if (existing) {
      drafts[student.learner_id] = {
        attendance_status: existing.attendance_status,
        absence_reason: existing.absence_reason || "",
        arrival_time: toTimeInputValue(existing.arrival_time),
        lockedByLeave: Boolean(approved) || existing.attendance_status === "ON_LEAVE",
        leaveInfo: approved || null,
      };
    } else if (approved) {
      drafts[student.learner_id] = {
        attendance_status: "ON_LEAVE",
        absence_reason: "",
        arrival_time: "09:15",
        lockedByLeave: true,
        leaveInfo: approved,
      };
    } else {
      drafts[student.learner_id] = {
        attendance_status: "PRESENT",
        absence_reason: "",
        arrival_time: "09:15",
        lockedByLeave: false,
        leaveInfo: null,
      };
    }
  }
  return drafts;
}

function MarkAttendance() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [todayIso] = useState(() => getTodayLocalIso());

  const [trainerProfile, setTrainerProfile] = useState(null);
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [batchesError, setBatchesError] = useState(null);

  const [selectedPhase, setSelectedPhase] = useState("ALL");
  const [selectedBatchId, setSelectedBatchId] = useState(
    () => searchParams.get("batchId") || ""
  );
  const [attendanceDate, setAttendanceDate] = useState(todayIso);

  const [students, setStudents] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [existingRecords, setExistingRecords] = useState([]);
  const [holidayInfo, setHolidayInfo] = useState(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sessionError, setSessionError] = useState(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [submitError, setSubmitError] = useState("");
  const initialParamBatchId = useRef(searchParams.get("batchId"));

  // 1. Load trainer's assigned batches on mount
  useEffect(() => {
    let isMounted = true;
    fetchAssignedBatches()
      .then((data) => {
        if (!isMounted) return;
        const list = normalizeBatches(data);
        setBatches(list);
        setTrainerProfile(data?.trainer || null);
        setBatchesError(null);

        const paramBatchId = initialParamBatchId.current;
        if (paramBatchId && list.some((b) => String(b.batch_id) === String(paramBatchId))) {
          const matched = list.find((b) => String(b.batch_id) === String(paramBatchId));
          if (matched.is_active) setLoadingSession(true);
          setSelectedBatchId(String(matched.batch_id));
          if (matched.phase_name) setSelectedPhase(matched.phase_name);
        } else if (list.length > 0) {
          const firstActive = list.find((b) => b.is_active) || list[0];
          if (firstActive.is_active) setLoadingSession(true);
          setSelectedBatchId(String(firstActive.batch_id));
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setBatchesError(err);
      })
      .finally(() => {
        if (isMounted) setLoadingBatches(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const phases = useMemo(() => {
    const names = Array.from(
      new Set(batches.map((b) => b.phase_name).filter(Boolean))
    );
    return names;
  }, [batches]);

  const filteredBatchOptions = useMemo(() => {
    if (selectedPhase === "ALL") return batches;
    return batches.filter((b) => b.phase_name === selectedPhase);
  }, [batches, selectedPhase]);

  const selectedBatch = useMemo(
    () => batches.find((b) => String(b.batch_id) === String(selectedBatchId)) || null,
    [batches, selectedBatchId]
  );

  // 2. Load enrolled active students + existing attendance / holiday / leave status
  const loadBatchSession = useCallback(
    async (batchId, dateStr) => {
      if (!batchId || !dateStr) return;
      setLoadingSession(true);
      setSessionError(null);
      setSubmitError("");

      try {
        const [studentsRes, attendanceRes] = await Promise.all([
          fetchBatchStudents(batchId),
          fetchTrainerAttendance({
            batch_id: batchId,
            attendance_date: dateStr,
          }),
        ]);

        const activeStudents = normalizeStudents(studentsRes);
        const existing = Array.isArray(attendanceRes?.records)
          ? attendanceRes.records
          : [];
        const approvedLeaves = Array.isArray(attendanceRes?.approved_leaves)
          ? attendanceRes.approved_leaves
          : [];

        setStudents(activeStudents);
        setExistingRecords(existing);
        setHolidayInfo(attendanceRes?.holiday || null);
        setDrafts(buildInitialDrafts(activeStudents, existing, approvedLeaves));
      } catch (err) {
        setStudents([]);
        setExistingRecords([]);
        setHolidayInfo(null);
        setDrafts({});
        setSessionError(err);
      } finally {
        setLoadingSession(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!selectedBatchId || !attendanceDate) return;
    if (selectedBatch && !selectedBatch.is_active) {
      return;
    }

    let isMounted = true;
    Promise.all([
      fetchBatchStudents(selectedBatchId),
      fetchTrainerAttendance({
        batch_id: selectedBatchId,
        attendance_date: attendanceDate,
      }),
    ])
      .then(([studentsRes, attendanceRes]) => {
        if (!isMounted) return;
        const activeStudents = normalizeStudents(studentsRes);
        const existing = Array.isArray(attendanceRes?.records)
          ? attendanceRes.records
          : [];
        const approvedLeaves = Array.isArray(attendanceRes?.approved_leaves)
          ? attendanceRes.approved_leaves
          : [];

        setStudents(activeStudents);
        setExistingRecords(existing);
        setHolidayInfo(attendanceRes?.holiday || null);
        setDrafts(buildInitialDrafts(activeStudents, existing, approvedLeaves));
        setSessionError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        setStudents([]);
        setExistingRecords([]);
        setHolidayInfo(null);
        setDrafts({});
        setSessionError(err);
      })
      .finally(() => {
        if (isMounted) setLoadingSession(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedBatchId, attendanceDate, selectedBatch]);

  function handlePhaseChange(nextPhase) {
    setSelectedPhase(nextPhase);
    setSubmitSuccess(null);
    setSubmitError("");
    const nextOptions =
      nextPhase === "ALL"
        ? batches
        : batches.filter((b) => b.phase_name === nextPhase);
    if (
      nextOptions.length > 0 &&
      !nextOptions.some((b) => String(b.batch_id) === String(selectedBatchId))
    ) {
      const nextId = String(nextOptions[0].batch_id);
      setLoadingSession(Boolean(nextOptions[0].is_active));
      setSelectedBatchId(nextId);
      setSearchParams({ batchId: nextId }, { replace: true });
    }
  }

  function handleBatchChange(nextId) {
    setSubmitSuccess(null);
    setSubmitError("");
    const nextBatch = batches.find((b) => String(b.batch_id) === String(nextId));
    setLoadingSession(Boolean(nextBatch?.is_active));
    setSelectedBatchId(nextId);
    if (nextId) {
      setSearchParams({ batchId: nextId }, { replace: true });
    }
  }

  function handleDateChange(nextDate) {
    setSubmitSuccess(null);
    setSubmitError("");
    if (selectedBatch?.is_active) {
      setLoadingSession(true);
    }
    setAttendanceDate(nextDate);
  }

  const isFutureDate = Boolean(attendanceDate && attendanceDate > todayIso);
  const isInactiveBatch = Boolean(selectedBatch && !selectedBatch.is_active);
  const isAlreadySubmitted = existingRecords.length > 0;
  const isBlocked =
    isFutureDate ||
    isInactiveBatch ||
    Boolean(holidayInfo) ||
    isAlreadySubmitted ||
    loadingSession ||
    students.length === 0;

  function updateLearnerDraft(learnerId, patch) {
    setDrafts((prev) => {
      const current = prev[learnerId];
      if (!current) return prev;
      if (current.lockedByLeave && patch.attendance_status && patch.attendance_status !== "ON_LEAVE") {
        return prev;
      }
      return {
        ...prev,
        [learnerId]: {
          ...current,
          ...patch,
        },
      };
    });
  }

  function handleMarkAllPresent() {
    if (isBlocked) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const student of students) {
        const entry = next[student.learner_id];
        if (!entry || entry.lockedByLeave) continue;
        next[student.learner_id] = {
          ...entry,
          attendance_status: "PRESENT",
          absence_reason: "",
        };
      }
      return next;
    });
  }

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let onLeave = 0;

    for (const student of students) {
      const status = drafts[student.learner_id]?.attendance_status;
      if (status === "PRESENT") present += 1;
      else if (status === "ABSENT") absent += 1;
      else if (status === "LATE") late += 1;
      else if (status === "ON_LEAVE") onLeave += 1;
    }

    return {
      total: students.length,
      present,
      absent,
      late,
      onLeave,
    };
  }, [students, drafts]);

  const filteredStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return students.filter((student) => {
      const status = drafts[student.learner_id]?.attendance_status || "PRESENT";
      if (statusFilter !== "ALL" && status !== statusFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        student.name,
        student.email,
        student.student_id,
        student.learner_code,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [students, drafts, searchQuery, statusFilter]);

  function handleOpenSubmitConfirm() {
    setSubmitError("");
    setSubmitSuccess(null);

    if (!selectedBatchId || !attendanceDate) {
      setSubmitError("Please select a batch and attendance date.");
      return;
    }
    if (isFutureDate) {
      setSubmitError("Attendance cannot be marked for a future date.");
      return;
    }
    if (isInactiveBatch) {
      setSubmitError("Cannot submit attendance for an inactive batch.");
      return;
    }
    if (holidayInfo) {
      setSubmitError(
        `Attendance cannot be marked on an academy holiday (${holidayInfo.holiday_name}).`
      );
      return;
    }
    if (isAlreadySubmitted) {
      setSubmitError(
        "Attendance for this batch and date has already been submitted."
      );
      return;
    }
    if (students.length === 0) {
      setSubmitError("No active enrolled learners to mark in this batch.");
      return;
    }

    setConfirmOpen(true);
  }

  async function handleConfirmSubmit() {
    setSubmitting(true);
    setSubmitError("");

    const recordsPayload = students.map((student) => {
      const entry = drafts[student.learner_id] || {
        attendance_status: "PRESENT",
      };
      const record = {
        learner_id: student.learner_id,
        attendance_status: entry.attendance_status,
      };
      if (entry.attendance_status === "ABSENT" && entry.absence_reason?.trim()) {
        record.absence_reason = entry.absence_reason.trim();
      }
      if (entry.attendance_status === "LATE" && entry.arrival_time) {
        record.arrival_time =
          entry.arrival_time.length === 5
            ? `${entry.arrival_time}:00`
            : entry.arrival_time;
      }
      return record;
    });

    try {
      const result = await submitTrainerAttendance({
        batch_id: Number(selectedBatchId),
        attendance_date: attendanceDate,
        records: recordsPayload,
      });
      setConfirmOpen(false);
      setSubmitSuccess(result);
      await loadBatchSession(selectedBatchId, attendanceDate);
    } catch (err) {
      setConfirmOpen(false);
      setSubmitError(err?.message || "Failed to submit attendance.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <TrainerLayout
      title="Mark Attendance"
      subtitle="Record daily session attendance for your assigned batches"
      trainerProfile={trainerProfile}
    >
      {/* Page Intro */}
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Daily Session Register</span>
          <h2>Mark Attendance</h2>
          <p>
            Select a phase, batch, and date to record Present, Absent, Late, or
            On Leave statuses for active enrolled learners.
          </p>
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() =>
              navigate(
                selectedBatchId
                  ? `/trainer/history?batchId=${selectedBatchId}`
                  : "/trainer/history"
              )
            }
          >
            <History size={15} />
            <span>Attendance History</span>
          </button>
        </div>
      </section>

      {/* Phase, Batch & Date Selection Bar */}
      <section className="panel-card toolbar-card">
        {loadingBatches ? (
          <div className="panel-loading">Loading assigned batches...</div>
        ) : batchesError ? (
          <div className="status-banner error" role="alert">
            <div className="status-banner-content">
              <AlertCircle size={18} />
              <div>
                <strong>Unable to Load Assigned Batches</strong>
                <p>{batchesError.message}</p>
              </div>
            </div>
          </div>
        ) : batches.length === 0 ? (
          <div className="empty-state">
            <ClipboardCheck size={28} />
            <h4>No assigned batches available</h4>
            <p>You currently have no batches assigned to mark attendance.</p>
          </div>
        ) : (
          <div className="attendance-controls-grid">
            <div className="control-field">
              <label htmlFor="phase-select">Phase</label>
              <select
                id="phase-select"
                className="filter-select"
                value={selectedPhase}
                onChange={(e) => handlePhaseChange(e.target.value)}
              >
                <option value="ALL">All Phases</option>
                {phases.map((phaseName) => (
                  <option key={phaseName} value={phaseName}>
                    {phaseName}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-field">
              <label htmlFor="batch-select">Batch</label>
              <select
                id="batch-select"
                className="filter-select"
                value={selectedBatchId}
                onChange={(e) => handleBatchChange(e.target.value)}
              >
                {filteredBatchOptions.map((batch) => (
                  <option key={batch.batch_id} value={String(batch.batch_id)}>
                    {batch.phase_name} — {batch.batch_name} ({batch.total_learners}{" "}
                    learners)
                    {!batch.is_active ? " [Inactive]" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-field">
              <label htmlFor="attendance-date-input">Attendance Date</label>
              <div className="date-input-wrap">
                <Calendar size={15} className="date-input-icon" aria-hidden="true" />
                <input
                  id="attendance-date-input"
                  type="date"
                  className="filter-select date-input"
                  value={attendanceDate}
                  max={todayIso}
                  onChange={(e) => handleDateChange(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Policy & Submission Notifications */}
      {submitSuccess && (
        <div className="status-banner success" role="status">
          <div className="status-banner-content">
            <CheckCircle2 size={20} />
            <div>
              <strong>{submitSuccess.message}</strong>
              <p>
                Date: {submitSuccess.attendance_date} · Total:{" "}
                {submitSuccess.total_learners} · Present:{" "}
                {submitSuccess.present} · Absent: {submitSuccess.absent} · Late:{" "}
                {submitSuccess.late} · On Leave: {submitSuccess.on_leave}
              </p>
            </div>
          </div>
        </div>
      )}

      {submitError && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={20} />
            <div>
              <strong>Submission Blocked</strong>
              <p>{submitError}</p>
            </div>
          </div>
        </div>
      )}

      {sessionError && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={20} />
            <div>
              <strong>Unable to Load Batch Learners</strong>
              <p>{sessionError.message}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => loadBatchSession(selectedBatchId, attendanceDate)}
          >
            Retry
          </button>
        </div>
      )}

      {isFutureDate && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <CalendarOff size={20} />
            <div>
              <strong>Future Date Not Allowed</strong>
              <p>
                Attendance can only be recorded for today ({todayIso}) or past
                session dates.
              </p>
            </div>
          </div>
        </div>
      )}

      {isInactiveBatch && (
        <div className="status-banner warning" role="alert">
          <div className="status-banner-content">
            <Lock size={20} />
            <div>
              <strong>Batch Inactive</strong>
              <p>
                {selectedBatch.phase_name} — {selectedBatch.batch_name} is
                currently inactive. Attendance cannot be submitted.
              </p>
            </div>
          </div>
        </div>
      )}

      {holidayInfo && !isInactiveBatch && (
        <div className="status-banner warning" role="alert">
          <div className="status-banner-content">
            <CalendarOff size={20} />
            <div>
              <strong>Academy Holiday: {holidayInfo.holiday_name}</strong>
              <p>
                Attendance cannot be marked on non-working holidays (
                {holidayInfo.holiday_date}).
              </p>
            </div>
          </div>
        </div>
      )}

      {isAlreadySubmitted && !holidayInfo && !isInactiveBatch && (
        <div className="status-banner preview" role="status">
          <div className="status-banner-content">
            <CheckCircle2 size={20} />
            <div>
              <strong>Attendance Already Submitted</strong>
              <p>
                Attendance for {selectedBatch?.phase_name} —{" "}
                {selectedBatch?.batch_name} on {attendanceDate} has already been
                saved ({existingRecords.length} record(s)). Showing saved
                statuses in read-only mode.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() =>
              navigate(`/trainer/history?batchId=${selectedBatchId}`)
            }
          >
            <History size={14} />
            <span>View History</span>
          </button>
        </div>
      )}

      {/* Live Attendance Totals Strip */}
      <section className="attendance-summary-grid" aria-label="Attendance totals">
        <article className="kpi-card">
          <div className="kpi-icon tone-violet">
            <Users size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Total Learners</span>
            <strong className="kpi-value">{counts.total}</strong>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-emerald">
            <UserCheck size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Present</span>
            <strong className="kpi-value">{counts.present}</strong>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-rose">
            <UserX size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Absent</span>
            <strong className="kpi-value">{counts.absent}</strong>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-amber">
            <Clock size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Late</span>
            <strong className="kpi-value">{counts.late}</strong>
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-icon tone-lavender">
            <UserMinus size={19} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">On Leave</span>
            <strong className="kpi-value">{counts.onLeave}</strong>
          </div>
        </article>
      </section>

      {/* Student Search, Filters, Bulk Actions & Attendance Roster */}
      <section className="panel-card">
        <div className="attendance-action-bar">
          <div className="search-input-wrap">
            <Search size={16} className="search-input-icon" />
            <input
              type="text"
              className="search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search learner by name or email..."
              aria-label="Search learners by name or email"
            />
            {searchQuery && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearchQuery("")}
                aria-label="Clear learner search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="filter-pills-group" role="group" aria-label="Filter by status">
            <button
              type="button"
              className={`filter-pill ${statusFilter === "ALL" ? "active" : ""}`}
              onClick={() => setStatusFilter("ALL")}
            >
              All ({counts.total})
            </button>
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`filter-pill ${statusFilter === opt.value ? "active" : ""}`}
                onClick={() => setStatusFilter(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="attendance-submit-group">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={handleMarkAllPresent}
              disabled={isBlocked}
            >
              <CheckCheck size={15} />
              <span>Mark All Present</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleOpenSubmitConfirm}
              disabled={isBlocked || submitting}
            >
              <Send size={15} />
              <span>Submit Attendance</span>
            </button>
          </div>
        </div>

        {loadingSession ? (
          <div className="panel-loading">
            Loading enrolled learners for {selectedBatch?.batch_name || "batch"}...
          </div>
        ) : students.length === 0 ? (
          <div className="empty-state">
            <Users size={28} />
            <h4>No active enrolled learners</h4>
            <p>
              {isInactiveBatch
                ? "This batch is inactive."
                : "No active learners are currently enrolled in this batch."}
            </p>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="empty-state">
            <Search size={26} />
            <h4>No learners match your filter</h4>
            <p>Try clearing the learner search or selecting All statuses.</p>
          </div>
        ) : (
          <>
            {/* Desktop Attendance Table */}
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table attendance-table">
                <thead>
                  <tr>
                    <th>Student ID</th>
                    <th>Learner</th>
                    <th>Attendance Status</th>
                    <th>Details / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map((student) => {
                    const entry = drafts[student.learner_id] || {
                      attendance_status: "PRESENT",
                      absence_reason: "",
                      arrival_time: "09:15",
                      lockedByLeave: false,
                      leaveInfo: null,
                    };
                    const rowReadOnly = isBlocked || entry.lockedByLeave;

                    return (
                      <tr key={student.learner_id}>
                        <td>
                          <span className="learner-count-chip">
                            {student.student_id || student.learner_code}
                          </span>
                        </td>
                        <td>
                          <div className="cell-primary">{student.name}</div>
                          <div className="cell-secondary">{student.email}</div>
                        </td>
                        <td>
                          <div
                            className="status-segmented"
                            role="group"
                            aria-label={`Attendance status for ${student.name}`}
                          >
                            {STATUS_OPTIONS.map((opt) => {
                              const isActive =
                                entry.attendance_status === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={rowReadOnly}
                                  className={`status-seg-btn tone-${opt.tone} ${
                                    isActive ? "is-selected" : ""
                                  }`}
                                  onClick={() =>
                                    updateLearnerDraft(student.learner_id, {
                                      attendance_status: opt.value,
                                    })
                                  }
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="attendance-detail-cell">
                          {entry.lockedByLeave ? (
                            <span className="status-pill status-lavender">
                              <Lock size={12} />
                              {entry.leaveInfo?.approved_by
                                ? `Approved (${entry.leaveInfo.approved_by})`
                                : "Approved Leave Protected"}
                            </span>
                          ) : entry.attendance_status === "ABSENT" ? (
                            <input
                              type="text"
                              className="inline-detail-input"
                              placeholder="Absence reason (optional)"
                              value={entry.absence_reason}
                              disabled={isBlocked}
                              onChange={(e) =>
                                updateLearnerDraft(student.learner_id, {
                                  absence_reason: e.target.value,
                                })
                              }
                              aria-label={`Absence reason for ${student.name}`}
                            />
                          ) : entry.attendance_status === "LATE" ? (
                            <div className="inline-time-group">
                              <span>Arrival:</span>
                              <input
                                type="time"
                                step="1"
                                className="inline-detail-input time"
                                value={entry.arrival_time}
                                disabled={isBlocked}
                                onChange={(e) =>
                                  updateLearnerDraft(student.learner_id, {
                                    arrival_time: e.target.value,
                                  })
                                }
                                aria-label={`Arrival time for ${student.name}`}
                              />
                            </div>
                          ) : entry.attendance_status === "ON_LEAVE" ? (
                            <span className="cell-secondary">
                              Marked On Leave
                            </span>
                          ) : (
                            <span className="cell-secondary">On time</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Attendance Cards */}
            <div className="mobile-card-list">
              {filteredStudents.map((student) => {
                const entry = drafts[student.learner_id] || {
                  attendance_status: "PRESENT",
                  absence_reason: "",
                  arrival_time: "09:15",
                  lockedByLeave: false,
                  leaveInfo: null,
                };
                const rowReadOnly = isBlocked || entry.lockedByLeave;

                return (
                  <div className="mobile-data-card" key={student.learner_id}>
                    <div className="mobile-card-top">
                      <div>
                        <strong>{student.name}</strong>
                        <span className="cell-secondary">
                          {student.student_id || student.learner_code} ·{" "}
                          {student.email}
                        </span>
                      </div>
                    </div>

                    <div className="status-segmented mobile-wrap">
                      {STATUS_OPTIONS.map((opt) => {
                        const isActive = entry.attendance_status === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={rowReadOnly}
                            className={`status-seg-btn tone-${opt.tone} ${
                              isActive ? "is-selected" : ""
                            }`}
                            onClick={() =>
                              updateLearnerDraft(student.learner_id, {
                                attendance_status: opt.value,
                              })
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {entry.lockedByLeave && (
                      <span className="status-pill status-lavender">
                        <Lock size={12} />
                        {entry.leaveInfo?.approved_by
                          ? `Approved (${entry.leaveInfo.approved_by})`
                          : "Approved Leave Protected"}
                      </span>
                    )}

                    {!entry.lockedByLeave && entry.attendance_status === "ABSENT" && (
                      <input
                        type="text"
                        className="inline-detail-input"
                        placeholder="Absence reason (optional)"
                        value={entry.absence_reason}
                        disabled={isBlocked}
                        onChange={(e) =>
                          updateLearnerDraft(student.learner_id, {
                            absence_reason: e.target.value,
                          })
                        }
                      />
                    )}

                    {!entry.lockedByLeave && entry.attendance_status === "LATE" && (
                      <div className="inline-time-group">
                        <span>Arrival Time:</span>
                        <input
                          type="time"
                          step="1"
                          className="inline-detail-input time"
                          value={entry.arrival_time}
                          disabled={isBlocked}
                          onChange={(e) =>
                            updateLearnerDraft(student.learner_id, {
                              arrival_time: e.target.value,
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Confirmation Dialog */}
      {confirmOpen && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-attendance-title"
          onClick={() => !submitting && setConfirmOpen(false)}
        >
          <div className="trainer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trainer-modal-head">
              <div>
                <h3 id="confirm-attendance-title">Confirm Attendance Submission</h3>
                <p>
                  {selectedBatch?.phase_name} — {selectedBatch?.batch_name} ·{" "}
                  {attendanceDate}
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

            <div className="confirm-summary-grid">
              <div className="confirm-stat">
                <span>Total Learners</span>
                <strong>{counts.total}</strong>
              </div>
              <div className="confirm-stat emerald">
                <span>Present</span>
                <strong>{counts.present}</strong>
              </div>
              <div className="confirm-stat rose">
                <span>Absent</span>
                <strong>{counts.absent}</strong>
              </div>
              <div className="confirm-stat amber">
                <span>Late</span>
                <strong>{counts.late}</strong>
              </div>
              <div className="confirm-stat violet">
                <span>On Leave</span>
                <strong>{counts.onLeave}</strong>
              </div>
            </div>

            <p className="confirm-note">
              Once submitted, duplicate submissions for the same batch and date
              are blocked. Any edits later require an authorized Attendance
              Correction with a mandatory reason.
            </p>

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
                onClick={handleConfirmSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="spin-icon" />
                    <span>Saving Attendance...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    <span>Confirm &amp; Submit</span>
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

export default MarkAttendance;

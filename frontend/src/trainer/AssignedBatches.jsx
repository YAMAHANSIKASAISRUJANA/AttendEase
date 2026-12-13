import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FlaskConical,
  History,
  Layers,
  Mail,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import TrainerLayout from "./TrainerLayout";
import {
  fetchAssignedBatches,
  fetchBatchStudents,
} from "./services/trainerApi";

const SAMPLE_PREVIEW_BATCHES = [
  {
    batch_id: 101,
    batch_code: "AI-2026-B1",
    batch_name: "GenAI & LLM Engineering",
    course_name: "Applied Generative AI",
    duration: "12 Weeks (Oct 12 – Jan 04)",
    start_date: "2026-10-12",
    end_date: "2027-01-04",
    total_learners: 6,
    status: "Active",
    attendance_completion: {
      marked_today: true,
      present_count: 5,
      total_count: 6,
      percentage: 83.3,
      label: "Completed Today",
    },
  },
  {
    batch_id: 102,
    batch_code: "ML-2026-B3",
    batch_name: "MLOps & Model Deployment",
    course_name: "Production Machine Learning",
    duration: "10 Weeks (Nov 02 – Jan 11)",
    start_date: "2026-11-02",
    end_date: "2027-01-11",
    total_learners: 4,
    status: "Active",
    attendance_completion: {
      marked_today: false,
      present_count: 0,
      total_count: 4,
      percentage: null,
      label: "Pending Today",
    },
  },
  {
    batch_id: 103,
    batch_code: "DS-2026-B2",
    batch_name: "Python & Data Science Core",
    course_name: "Data Science Foundations",
    duration: "8 Weeks (Dec 21 – Feb 14)",
    start_date: "2026-12-21",
    end_date: "2027-02-14",
    total_learners: 3,
    status: "Upcoming",
    attendance_completion: {
      marked_today: false,
      present_count: 0,
      total_count: 3,
      percentage: null,
      label: "Starts Dec 21",
    },
  },
  {
    batch_id: 104,
    batch_code: "NLP-2026-B1",
    batch_name: "Transformers & Retrieval Systems",
    course_name: "Applied NLP",
    duration: "8 Weeks (Aug 10 – Oct 05)",
    start_date: "2026-08-10",
    end_date: "2026-10-05",
    total_learners: 4,
    status: "Completed",
    attendance_completion: {
      marked_today: true,
      present_count: 4,
      total_count: 4,
      percentage: 94.2,
      label: "100% Sessions Logged",
    },
  },
];

const SAMPLE_PREVIEW_STUDENTS = {
  101: [
    {
      student_id: "CA-2026-1011",
      name: "Aarav Sharma",
      email: "aarav.sharma@calibo.ai",
      batch_name: "GenAI & LLM Engineering",
      attendance_percentage: 92.5,
    },
    {
      student_id: "CA-2026-1012",
      name: "Diya Menon",
      email: "diya.menon@calibo.ai",
      batch_name: "GenAI & LLM Engineering",
      attendance_percentage: 96.0,
    },
    {
      student_id: "CA-2026-1013",
      name: "Kabir Kulkarni",
      email: null,
      batch_name: "GenAI & LLM Engineering",
      attendance_percentage: 81.0,
    },
    {
      student_id: "CA-2026-1014",
      name: "Neha Krishnan",
      email: "neha.k@calibo.ai",
      batch_name: "GenAI & LLM Engineering",
      attendance_percentage: 71.5,
    },
    {
      student_id: "CA-2026-1015",
      name: "Rohan Verma",
      email: "rohan.v@calibo.ai",
      batch_name: "GenAI & LLM Engineering",
      attendance_percentage: 88.0,
    },
    {
      student_id: "CA-2026-1016",
      name: "Sanya Gupta",
      email: null,
      batch_name: "GenAI & LLM Engineering",
      attendance_percentage: 94.0,
    },
  ],
  102: [
    {
      student_id: "CA-2026-2001",
      name: "Meera Nair",
      email: "meera.nair@calibo.ai",
      batch_name: "MLOps & Model Deployment",
      attendance_percentage: 91.2,
    },
    {
      student_id: "CA-2026-2002",
      name: "Vikram Joshi",
      email: "vikram.j@calibo.ai",
      batch_name: "MLOps & Model Deployment",
      attendance_percentage: 78.5,
    },
    {
      student_id: "CA-2026-2003",
      name: "Ananya Rao",
      email: null,
      batch_name: "MLOps & Model Deployment",
      attendance_percentage: 86.0,
    },
    {
      student_id: "CA-2026-2004",
      name: "Ishaan Patel",
      email: "ishaan.p@calibo.ai",
      batch_name: "MLOps & Model Deployment",
      attendance_percentage: 69.0,
    },
  ],
  103: [
    {
      student_id: "CA-2026-3001",
      name: "Tanvi Deshmukh",
      email: "tanvi.d@calibo.ai",
      batch_name: "Python & Data Science Core",
      attendance_percentage: null,
    },
    {
      student_id: "CA-2026-3002",
      name: "Arjun Bhat",
      email: "arjun.b@calibo.ai",
      batch_name: "Python & Data Science Core",
      attendance_percentage: null,
    },
    {
      student_id: "CA-2026-3003",
      name: "Pooja Iyer",
      email: null,
      batch_name: "Python & Data Science Core",
      attendance_percentage: null,
    },
  ],
  104: [
    {
      student_id: "CA-2026-4001",
      name: "Siddharth Roy",
      email: "siddharth.r@calibo.ai",
      batch_name: "Transformers & Retrieval Systems",
      attendance_percentage: 95.0,
    },
    {
      student_id: "CA-2026-4002",
      name: "Kavya Reddy",
      email: "kavya.r@calibo.ai",
      batch_name: "Transformers & Retrieval Systems",
      attendance_percentage: 93.5,
    },
    {
      student_id: "CA-2026-4003",
      name: "Devansh Kapoor",
      email: null,
      batch_name: "Transformers & Retrieval Systems",
      attendance_percentage: 90.0,
    },
    {
      student_id: "CA-2026-4004",
      name: "Nisha Verma",
      email: "nisha.v@calibo.ai",
      batch_name: "Transformers & Retrieval Systems",
      attendance_percentage: 98.0,
    },
  ],
};

function formatDateRange(start, end) {
  if (!start && !end) return "Duration not specified";
  const fmt = (val) => {
    if (!val) return "";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return val;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  return fmt(start || end);
}

function getBatchStatusClass(status) {
  const s = (status || "").toLowerCase();
  if (s === "active" || s === "ongoing") return "status-pill status-success";
  if (s === "upcoming" || s === "scheduled") return "status-pill status-lavender";
  if (s === "completed") return "status-pill status-neutral";
  if (s === "paused" || s === "inactive") return "status-pill status-warning";
  return "status-pill status-neutral";
}

function getAttendanceStandingClass(pct) {
  if (pct === null || pct === undefined) return "status-pill status-neutral";
  const num = Number(pct);
  if (num >= 85) return "status-pill status-success";
  if (num >= 75) return "status-pill status-warning";
  return "status-pill status-danger";
}

function normalizeBatchesResponse(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.batches)) return data.batches;
  if (Array.isArray(data?.assigned_batches)) return data.assigned_batches;
  return [];
}

function normalizeStudentsResponse(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.students)) return data.students;
  if (Array.isArray(data?.learners)) return data.learners;
  return [];
}

function AssignedBatches() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [batchesData, setBatchesData] = useState([]);
  const [trainerProfile, setTrainerProfile] = useState(null);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [batchesError, setBatchesError] = useState(null);
  const [previewSampleMode, setPreviewSampleMode] = useState(false);

  const [batchSearch, setBatchSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  // Selected batch & student roster drawer state (synced with ?batchId=...)
  const requestedBatchId = searchParams.get("batchId");
  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [studentsError, setStudentsError] = useState(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [attendanceFilter, setAttendanceFilter] = useState("All");

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    setBatchesError(null);
    try {
      const data = await fetchAssignedBatches();
      setBatchesData(normalizeBatchesResponse(data));
      setTrainerProfile(data?.trainer || null);
      setPreviewSampleMode(false);
    } catch (error) {
      setBatchesData([]);
      setBatchesError(error);
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    fetchAssignedBatches()
      .then((data) => {
        if (!isMounted) return;
        setBatchesData(normalizeBatchesResponse(data));
        setTrainerProfile(data?.trainer || null);
        setBatchesError(null);
        setPreviewSampleMode(false);
      })
      .catch((error) => {
        if (!isMounted) return;
        setBatchesData([]);
        setBatchesError(error);
      })
      .finally(() => {
        if (isMounted) setLoadingBatches(false);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const activeBatches = previewSampleMode ? SAMPLE_PREVIEW_BATCHES : batchesData;

  const selectedBatch = useMemo(() => {
    if (!requestedBatchId || activeBatches.length === 0) return null;
    return (
      activeBatches.find(
        (b) => String(b.batch_id) === String(requestedBatchId)
      ) || null
    );
  }, [activeBatches, requestedBatchId]);

  const selectedBatchId = selectedBatch?.batch_id ?? null;

  useEffect(() => {
    if (!selectedBatchId || previewSampleMode) return;
    let isMounted = true;
    fetchBatchStudents(selectedBatchId)
      .then((data) => {
        if (!isMounted) return;
        setStudents(normalizeStudentsResponse(data));
        setStudentsError(null);
      })
      .catch((error) => {
        if (!isMounted) return;
        setStudents([]);
        setStudentsError(error);
      })
      .finally(() => {
        if (isMounted) setLoadingStudents(false);
      });
    return () => {
      isMounted = false;
    };
  }, [selectedBatchId, previewSampleMode]);

  const activeStudents = useMemo(() => {
    if (previewSampleMode && selectedBatchId) {
      return SAMPLE_PREVIEW_STUDENTS[selectedBatchId] || [];
    }
    return students;
  }, [previewSampleMode, selectedBatchId, students]);

  const openStudentsDrawer = useCallback(
    (batch) => {
      setStudentSearch("");
      setAttendanceFilter("All");
      setStudentsError(null);
      if (!previewSampleMode) {
        setStudents([]);
        setLoadingStudents(true);
      }
      const next = new URLSearchParams(searchParams);
      next.set("batchId", String(batch.batch_id));
      setSearchParams(next);
    },
    [previewSampleMode, searchParams, setSearchParams]
  );

  const retryLoadStudents = useCallback(async () => {
    if (!selectedBatchId) return;
    setLoadingStudents(true);
    setStudentsError(null);
    try {
      const data = await fetchBatchStudents(selectedBatchId);
      setStudents(normalizeStudentsResponse(data));
    } catch (error) {
      setStudents([]);
      setStudentsError(error);
    } finally {
      setLoadingStudents(false);
    }
  }, [selectedBatchId]);

  const handleCloseDrawer = useCallback(() => {
    setStudents([]);
    setStudentsError(null);
    setLoadingStudents(false);
    if (searchParams.has("batchId")) {
      const next = new URLSearchParams(searchParams);
      next.delete("batchId");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!selectedBatch) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        handleCloseDrawer();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedBatch, handleCloseDrawer]);

  function handleEnablePreview() {
    setPreviewSampleMode(true);
    setStudents([]);
    setStudentsError(null);
    setLoadingStudents(false);
  }

  const availableStatuses = useMemo(() => {
    const base = ["All", "Active", "Upcoming", "Completed"];
    const dynamic = activeBatches
      .map((b) => b.status)
      .filter((s) => s && !base.includes(s));
    return [...base, ...Array.from(new Set(dynamic))];
  }, [activeBatches]);

  const filteredBatches = useMemo(() => {
    const query = batchSearch.trim().toLowerCase();
    return activeBatches.filter((batch) => {
      const matchesStatus =
        statusFilter === "All" ||
        (batch.status || "").toLowerCase() === statusFilter.toLowerCase();

      if (!matchesStatus) return false;
      if (!query) return true;

      const haystack = [
        batch.batch_name,
        batch.batch_code,
        String(batch.batch_id ?? ""),
        batch.course_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [activeBatches, batchSearch, statusFilter]);

  const filteredStudents = useMemo(() => {
    const query = studentSearch.trim().toLowerCase();
    return activeStudents.filter((student) => {
      const pct =
        student.attendance_percentage !== null &&
        student.attendance_percentage !== undefined
          ? Number(student.attendance_percentage)
          : null;

      if (attendanceFilter === "Good" && (pct === null || pct < 85)) {
        return false;
      }
      if (
        attendanceFilter === "Attention" &&
        (pct === null || pct < 75 || pct >= 85)
      ) {
        return false;
      }
      if (attendanceFilter === "Low" && (pct === null || pct >= 75)) {
        return false;
      }
      if (attendanceFilter === "Unavailable" && pct !== null) {
        return false;
      }

      if (!query) return true;
      const haystack = [
        student.student_id,
        student.learner_id,
        student.name,
        student.email,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [activeStudents, studentSearch, attendanceFilter]);

  const summaryMetrics = useMemo(() => {
    const totalBatches = activeBatches.length;
    const totalLearners = activeBatches.reduce(
      (sum, b) => sum + Number(b.total_learners ?? 0),
      0
    );
    const activeCount = activeBatches.filter(
      (b) => (b.status || "").toLowerCase() === "active"
    ).length;
    const completedToday = activeBatches.filter(
      (b) => b.attendance_completion?.marked_today || b.today_attendance?.marked
    ).length;

    return {
      totalBatches,
      totalLearners,
      activeCount,
      completedToday,
    };
  }, [activeBatches]);

  const hasDataContext = !batchesError || previewSampleMode;

  return (
    <TrainerLayout
      title="My Assigned Batches"
      subtitle="Manage your assigned training batches."
      trainerProfile={trainerProfile}
    >
      {/* Page Header & Summary */}
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Trainer Cohort Scope</span>
          <h2>My Assigned Batches</h2>
          <p>Manage your assigned training batches.</p>
        </div>

        <div className="intro-summary-chips">
          <div className="intro-stat-chip">
            <Layers size={18} />
            <div>
              <span>Total Assigned Batches</span>
              <strong>
                {loadingBatches ? "—" : hasDataContext ? summaryMetrics.totalBatches : "—"}
              </strong>
            </div>
          </div>

          <div className="intro-stat-chip">
            <Users size={18} />
            <div>
              <span>Total Learners</span>
              <strong>
                {loadingBatches ? "—" : hasDataContext ? summaryMetrics.totalLearners : "—"}
              </strong>
            </div>
          </div>

          <div className="intro-stat-chip">
            <CheckCircle2 size={18} />
            <div>
              <span>Today&apos;s Attendance Done</span>
              <strong>
                {loadingBatches
                  ? "—"
                  : hasDataContext
                  ? `${summaryMetrics.completedToday}/${summaryMetrics.activeCount || summaryMetrics.totalBatches}`
                  : "—"}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* Preview / API Error Banners */}
      {previewSampleMode && (
        <div className="status-banner preview" role="status">
          <div className="status-banner-content">
            <FlaskConical size={18} />
            <div>
              <strong>Sample Preview Mode (Not Live Database Data)</strong>
              <p>
                Displaying sample trainer-scoped batches &amp; student rosters while{" "}
                <code>GET /api/trainer/batches</code> is pending Flask integration.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={loadBatches}
          >
            <RefreshCw size={14} />
            <span>Connect Live API</span>
          </button>
        </div>
      )}

      {!loadingBatches && batchesError && !previewSampleMode && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={20} />
            <div>
              <strong>Backend API Integration Pending</strong>
              <p>{batchesError.message}</p>
              <span className="status-meta-note">
                Missing endpoints: <code>GET /api/trainer/batches</code> and{" "}
                <code>GET /api/trainer/batches/:batchId/students</code>{" "}
                (Member 6 database/API &amp; Member 1 JWT Trainer RBAC).
              </span>
            </div>
          </div>
          <div className="status-banner-actions">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={loadBatches}
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleEnablePreview}
            >
              <FlaskConical size={14} />
              <span>Preview Layout</span>
            </button>
          </div>
        </div>
      )}

      {/* Search & Status Filter Toolbar */}
      <section className="panel-card toolbar-card">
        <div className="filter-toolbar">
          <div className="search-input-wrap">
            <Search size={16} className="search-input-icon" />
            <input
              type="text"
              className="search-input"
              value={batchSearch}
              onChange={(e) => setBatchSearch(e.target.value)}
              placeholder="Search by batch name, batch ID, or course..."
              aria-label="Search assigned batches"
            />
            {batchSearch && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setBatchSearch("")}
                aria-label="Clear batch search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="filter-pills-group" role="group" aria-label="Filter by batch status">
            <span className="filter-group-label">
              <SlidersHorizontal size={14} />
              Status:
            </span>
            {availableStatuses.map((status) => (
              <button
                key={status}
                type="button"
                className={`filter-pill ${statusFilter === status ? "active" : ""}`}
                onClick={() => setStatusFilter(status)}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Batches Grid */}
      {loadingBatches ? (
        <section className="batches-grid">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div className="panel-card batch-card skeleton-card" key={idx}>
              <div className="skeleton-lines">
                <div className="skeleton-line short" />
                <div className="skeleton-line tall" />
                <div className="skeleton-line short" />
              </div>
            </div>
          ))}
        </section>
      ) : filteredBatches.length === 0 ? (
        <section className="panel-card">
          <div className="empty-state">
            <Layers size={30} />
            <h4>
              {activeBatches.length === 0
                ? "No assigned batches available"
                : "No batches match your filters"}
            </h4>
            <p>
              {batchesError && !previewSampleMode
                ? "Connect GET /api/trainer/batches to load the batches assigned to your trainer account."
                : activeBatches.length === 0
                ? "You do not have any training batches assigned yet."
                : "Try clearing the search term or selecting a different batch status."}
            </p>
            {(batchSearch || statusFilter !== "All") && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => {
                  setBatchSearch("");
                  setStatusFilter("All");
                }}
              >
                Reset Filters
              </button>
            )}
          </div>
        </section>
      ) : (
        <section className="batches-grid" aria-label="Assigned training batches">
          {filteredBatches.map((batch) => {
            const completion =
              batch.attendance_completion || batch.today_attendance || {};
            const isMarkedToday = Boolean(
              completion.marked_today ?? completion.marked
            );
            const pct =
              completion.percentage !== null &&
              completion.percentage !== undefined
                ? Number(completion.percentage)
                : null;
            const durationText =
              batch.duration ||
              formatDateRange(batch.start_date, batch.end_date);
            const isSelected = selectedBatch?.batch_id === batch.batch_id;

            return (
              <article
                className={`batch-card ${isSelected ? "is-selected" : ""}`}
                key={batch.batch_id}
              >
                <div className="batch-card-head">
                  <div className="batch-id-row">
                    <span className="batch-id-chip">
                      ID: {batch.batch_code || `#${batch.batch_id}`}
                    </span>
                    <span className={getBatchStatusClass(batch.status)}>
                      {batch.status || "Active"}
                    </span>
                  </div>

                  <h3 className="batch-title">{batch.batch_name}</h3>
                  <p className="batch-course">
                    <BookOpen size={14} />
                    <span>{batch.course_name}</span>
                  </p>
                </div>

                <div className="batch-meta-grid">
                  <div className="batch-meta-item">
                    <CalendarRange size={15} />
                    <div>
                      <span>Duration</span>
                      <strong>{durationText}</strong>
                    </div>
                  </div>
                  <div className="batch-meta-item">
                    <Users size={15} />
                    <div>
                      <span>Learners</span>
                      <strong>{batch.total_learners ?? 0} enrolled</strong>
                    </div>
                  </div>
                </div>

                <div className="batch-completion-box">
                  <div className="batch-completion-top">
                    <span className="completion-label">
                      <Clock size={13} />
                      Attendance Status
                    </span>
                    <span
                      className={`status-pill ${
                        isMarkedToday ? "status-success" : "status-warning"
                      }`}
                    >
                      {completion.label ||
                        (isMarkedToday ? "Completed Today" : "Pending Today")}
                    </span>
                  </div>

                  {pct !== null && (
                    <div className="completion-meter">
                      <div className="progress-track">
                        <div
                          className="progress-fill bar-violet"
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                      <span className="completion-pct">{pct.toFixed(1)}%</span>
                    </div>
                  )}
                </div>

                <div className="batch-card-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => openStudentsDrawer(batch)}
                  >
                    <Users size={14} />
                    <span>View Students</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() =>
                      navigate(`/trainer/attendance?batchId=${batch.batch_id}`)
                    }
                  >
                    <ClipboardCheck size={14} />
                    <span>Mark Attendance</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm btn-ghost-violet"
                    onClick={() =>
                      navigate(`/trainer/history?batchId=${batch.batch_id}`)
                    }
                  >
                    <History size={14} />
                    <span>View Attendance History</span>
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Student Roster Drawer */}
      {selectedBatch && (
        <div
          className="roster-drawer-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="roster-drawer-title"
          onClick={handleCloseDrawer}
        >
          <aside
            className="roster-drawer"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="roster-drawer-head">
              <div>
                <span className="batch-id-chip">
                  {selectedBatch.batch_code || `Batch #${selectedBatch.batch_id}`}
                </span>
                <h3 id="roster-drawer-title">{selectedBatch.batch_name}</h3>
                <p>
                  {selectedBatch.course_name} ·{" "}
                  {selectedBatch.total_learners ?? activeStudents.length} learners
                </p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={handleCloseDrawer}
                aria-label="Close student roster"
              >
                <X size={18} />
              </button>
            </div>

            {previewSampleMode && (
              <div className="drawer-preview-note">
                <FlaskConical size={14} />
                <span>Sample Preview Roster — Not Live DB Data</span>
              </div>
            )}

            <div className="roster-controls">
              <div className="search-input-wrap">
                <Search size={15} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student ID, name, or email..."
                  aria-label="Search students in batch"
                />
                {studentSearch && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setStudentSearch("")}
                    aria-label="Clear student search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <select
                className="filter-select"
                value={attendanceFilter}
                onChange={(e) => setAttendanceFilter(e.target.value)}
                aria-label="Filter students by attendance percentage"
              >
                <option value="All">All Attendance Levels</option>
                <option value="Good">Good (&ge; 85%)</option>
                <option value="Attention">Watch (75% – 84%)</option>
                <option value="Low">Low (&lt; 75%)</option>
                <option value="Unavailable">No Percentage Yet</option>
              </select>
            </div>

            <div className="roster-body">
              {loadingStudents ? (
                <div className="panel-loading">Loading batch students...</div>
              ) : studentsError ? (
                <div className="status-banner error" role="alert">
                  <div className="status-banner-content">
                    <AlertCircle size={18} />
                    <div>
                      <strong>Unable to Load Batch Students</strong>
                      <p>{studentsError.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-outline"
                    onClick={retryLoadStudents}
                  >
                    Retry
                  </button>
                </div>
              ) : filteredStudents.length === 0 ? (
                <div className="empty-state">
                  <Users size={26} />
                  <h4>No students found</h4>
                  <p>
                    {activeStudents.length === 0
                      ? "No learners are enrolled in this assigned batch."
                      : "No learners match your current search or attendance filter."}
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop / Tablet Table */}
                  <div className="table-wrap desktop-only-table">
                    <table className="trainer-table">
                      <thead>
                        <tr>
                          <th>Student ID</th>
                          <th>Student Name</th>
                          <th>Email</th>
                          <th>Batch</th>
                          <th>Attendance %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredStudents.map((student) => {
                          const sid = student.student_id || student.learner_id || "—";
                          const pct =
                            student.attendance_percentage !== null &&
                            student.attendance_percentage !== undefined
                              ? Number(student.attendance_percentage)
                              : null;

                          return (
                            <tr key={sid}>
                              <td>
                                <span className="learner-count-chip">{sid}</span>
                              </td>
                              <td>
                                <div className="cell-primary">{student.name}</div>
                              </td>
                              <td>
                                {student.email ? (
                                  <span className="email-cell">
                                    <Mail size={13} />
                                    {student.email}
                                  </span>
                                ) : (
                                  <span className="restricted-text">
                                    Not permitted
                                  </span>
                                )}
                              </td>
                              <td>
                                {student.batch_name || selectedBatch.batch_name}
                              </td>
                              <td>
                                {pct !== null ? (
                                  <span className={getAttendanceStandingClass(pct)}>
                                    {pct.toFixed(1)}%
                                  </span>
                                ) : (
                                  <span className="status-pill status-neutral">
                                    N/A
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Student Cards */}
                  <div className="mobile-card-list">
                    {filteredStudents.map((student) => {
                      const sid = student.student_id || student.learner_id || "—";
                      const pct =
                        student.attendance_percentage !== null &&
                        student.attendance_percentage !== undefined
                          ? Number(student.attendance_percentage)
                          : null;

                      return (
                        <div className="mobile-data-card" key={sid}>
                          <div className="mobile-card-top">
                            <div>
                              <strong>{student.name}</strong>
                              <span className="cell-secondary">
                                {sid} · {student.batch_name || selectedBatch.batch_name}
                              </span>
                            </div>
                            {pct !== null ? (
                              <span className={getAttendanceStandingClass(pct)}>
                                {pct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="status-pill status-neutral">N/A</span>
                            )}
                          </div>
                          <div className="cell-secondary">
                            {student.email ? student.email : "Email not permitted"}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="roster-drawer-foot">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() =>
                  navigate(`/trainer/history?batchId=${selectedBatch.batch_id}`)
                }
              >
                <History size={14} />
                <span>View Attendance History</span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  navigate(`/trainer/attendance?batchId=${selectedBatch.batch_id}`)
                }
              >
                <ClipboardCheck size={14} />
                <span>Mark Attendance</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </TrainerLayout>
  );
}

export default AssignedBatches;

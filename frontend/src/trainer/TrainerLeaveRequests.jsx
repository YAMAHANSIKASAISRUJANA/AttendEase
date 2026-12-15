import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Eye,
  FilterX,
  Info,
  Loader2,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import TrainerLayout from "./TrainerLayout";
import {
  fetchAssignedBatches,
  fetchTrainerLeaveRequestDetail,
  fetchTrainerLeaveRequests,
} from "./services/trainerApi";

const STATUS_FILTERS = [
  { value: "PENDING", label: "Pending" },
  { value: "", label: "All Statuses" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "CANCELLED", label: "Cancelled" },
];

function formatDisplayDate(isoVal) {
  if (!isoVal) return "—";
  const parts = String(isoVal).split("-");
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
  const parsed = new Date(isoVal);
  if (Number.isNaN(parsed.getTime())) return isoVal;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getLeaveStatusPill(status) {
  switch (status) {
    case "APPROVED":
      return { label: "Approved", className: "status-pill status-success" };
    case "PENDING":
      return { label: "Pending", className: "status-pill status-lavender" };
    case "REJECTED":
      return { label: "Rejected", className: "status-pill status-danger" };
    case "CANCELLED":
      return { label: "Cancelled", className: "status-pill status-neutral" };
    default:
      return { label: status || "Unknown", className: "status-pill status-neutral" };
  }
}

function TrainerLeaveRequests() {
  const [trainerProfile, setTrainerProfile] = useState(null);
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);

  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [leaveRequests, setLeaveRequests] = useState([]);
  const [officialPermissions, setOfficialPermissions] = useState([]);
  const [loadingLeaves, setLoadingLeaves] = useState(true);
  const [apiError, setApiError] = useState(null);

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    let isMounted = true;
    fetchAssignedBatches()
      .then((data) => {
        if (!isMounted) return;
        setBatches(Array.isArray(data?.batches) ? data.batches : []);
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

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let isMounted = true;
    const params = {};
    if (selectedBatchId) params.batch_id = selectedBatchId;
    if (statusFilter) params.leave_status = statusFilter;
    if (debouncedSearch) params.search = debouncedSearch;

    fetchTrainerLeaveRequests(params)
      .then((data) => {
        if (!isMounted) return;
        setLeaveRequests(
          Array.isArray(data?.leave_requests) ? data.leave_requests : []
        );
        setOfficialPermissions(
          Array.isArray(data?.official_permissions)
            ? data.official_permissions
            : []
        );
        setApiError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        setLeaveRequests([]);
        setOfficialPermissions([]);
        setApiError(err);
      })
      .finally(() => {
        if (isMounted) setLoadingLeaves(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedBatchId, statusFilter, debouncedSearch]);

  async function handleViewDetails(leaveId) {
    setDetailModalOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    setDetailError("");
    try {
      const res = await fetchTrainerLeaveRequestDetail(leaveId);
      setDetailData(res?.leave_request || null);
    } catch (err) {
      setDetailError(err?.message || "Unable to load leave request detail.");
    } finally {
      setDetailLoading(false);
    }
  }

  function handleClearFilters() {
    setSelectedBatchId("");
    setStatusFilter("PENDING");
    setSearchInput("");
    setDebouncedSearch("");
    setLoadingLeaves(true);
  }

  const hasFilters = Boolean(
    selectedBatchId || statusFilter !== "PENDING" || searchInput.trim()
  );

  return (
    <TrainerLayout
      title="Leave Requests"
      subtitle="Read-only leave visibility for learners in your assigned batches"
      trainerProfile={trainerProfile}
    >
      {/* Page Intro */}
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Read-Only Trainer View</span>
          <h2>Pending Leave Requests</h2>
          <p>
            Review leave requests submitted by learners in your assigned
            batches and official permissions communicated by academy leadership.
          </p>
        </div>
        <div className="intro-summary-chips">
          <div className="intro-stat-chip">
            <CalendarClock size={18} />
            <div>
              <span>Matching Requests</span>
              <strong>{loadingLeaves ? "—" : leaveRequests.length}</strong>
            </div>
          </div>
          <div className="intro-stat-chip">
            <ShieldCheck size={18} />
            <div>
              <span>Official Permissions</span>
              <strong>{loadingLeaves ? "—" : officialPermissions.length}</strong>
            </div>
          </div>
        </div>
      </section>

      {/* Policy Notice */}
      <div className="status-banner preview" role="note">
        <div className="status-banner-content">
          <Info size={18} />
          <div>
            <strong>Academy Leave Policy (Read-Only for Trainers)</strong>
            <p>
              Leave approvals/rejections are handled by Authorized Admin Staff.
              Genuine leave approvals communicated through Ravi Kanth Sir are
              recorded under Official Leave Permissions and automatically lock as{" "}
              <code>ON_LEAVE</code> during attendance marking.
            </p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <section className="panel-card toolbar-card">
        <div className="leave-filters-grid">
          <div className="control-field">
            <label htmlFor="tr-leave-batch">Assigned Batch</label>
            <select
              id="tr-leave-batch"
              className="filter-select"
              value={selectedBatchId}
              disabled={loadingBatches}
              onChange={(e) => {
                setSelectedBatchId(e.target.value);
                setLoadingLeaves(true);
              }}
            >
              <option value="">All Assigned Batches</option>
              {batches.map((b) => (
                <option key={b.batch_id} value={String(b.batch_id)}>
                  {b.phase_name} — {b.batch_name}
                </option>
              ))}
            </select>
          </div>

          <div className="control-field">
            <label htmlFor="tr-leave-status">Application Status</label>
            <select
              id="tr-leave-status"
              className="filter-select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setLoadingLeaves(true);
              }}
            >
              {STATUS_FILTERS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="control-field">
            <label htmlFor="tr-leave-search">Search Learner</label>
            <div className="search-input-wrap">
              <Search size={15} className="search-input-icon" />
              <input
                id="tr-leave-search"
                type="text"
                className="search-input"
                value={searchInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchInput(val);
                  if (val.trim() !== debouncedSearch) setLoadingLeaves(true);
                }}
                placeholder="Name, email, or learner ID..."
              />
              {searchInput && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => {
                    setSearchInput("");
                    setLoadingLeaves(true);
                  }}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="leave-clear-wrap">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={handleClearFilters}
              disabled={!hasFilters}
            >
              <FilterX size={14} />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </section>

      {apiError && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Unable to Load Leave Requests</strong>
              <p>{apiError.message}</p>
            </div>
          </div>
        </div>
      )}

      {/* Learner Leave Applications Table */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h3>Learner Leave Applications</h3>
            <p>Filtered to cohorts assigned to your trainer profile</p>
          </div>
        </div>

        {loadingLeaves ? (
          <div className="panel-loading history-loading">
            <Loader2 size={18} className="spin-icon" />
            <span>Loading leave requests...</span>
          </div>
        ) : leaveRequests.length === 0 ? (
          <div className="empty-state">
            <CalendarClock size={28} />
            <h4>No leave requests found</h4>
            <p>
              No learner leave applications match your selected batch or status
              filter.
            </p>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table">
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th>Learner ID</th>
                    <th>Phase / Batch</th>
                    <th>Leave Dates</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Applied On</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {leaveRequests.map((req) => {
                    const pill = getLeaveStatusPill(req.leave_status);
                    return (
                      <tr key={req.leave_id}>
                        <td>
                          <div className="cell-primary">{req.learner_name}</div>
                          <div className="cell-secondary">
                            {req.learner_email}
                          </div>
                        </td>
                        <td>
                          <span className="learner-count-chip">
                            {req.student_id}
                          </span>
                        </td>
                        <td>
                          <div className="cell-primary">{req.batch_name}</div>
                          <div className="cell-secondary">{req.phase_name}</div>
                        </td>
                        <td>
                          {formatDisplayDate(req.start_date)} –{" "}
                          {formatDisplayDate(req.end_date)}
                        </td>
                        <td className="reason-cell">{req.leave_reason}</td>
                        <td>
                          <span className={pill.className}>{pill.label}</span>
                        </td>
                        <td>
                          <span className="cell-secondary">
                            {formatDisplayDate(req.applied_at)}
                          </span>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => handleViewDetails(req.leave_id)}
                          >
                            <Eye size={13} />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {leaveRequests.map((req) => {
                const pill = getLeaveStatusPill(req.leave_status);
                return (
                  <div className="mobile-data-card" key={req.leave_id}>
                    <div className="mobile-card-top">
                      <div>
                        <strong>{req.learner_name}</strong>
                        <span className="cell-secondary">
                          {req.student_id} · {req.phase_name} — {req.batch_name}
                        </span>
                      </div>
                      <span className={pill.className}>{pill.label}</span>
                    </div>
                    <div className="history-mobile-meta">
                      <span>
                        <strong>Dates:</strong>{" "}
                        {formatDisplayDate(req.start_date)} –{" "}
                        {formatDisplayDate(req.end_date)}
                      </span>
                      <span>
                        <strong>Reason:</strong> {req.leave_reason}
                      </span>
                    </div>
                    <div className="mobile-card-actions">
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        onClick={() => handleViewDetails(req.leave_id)}
                      >
                        <Eye size={13} />
                        <span>View Details</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Official Academy Permissions (Read-Only) */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h3>Official Academy Leave Permissions</h3>
            <p>
              Officially communicated approvals (e.g., Ravi Kanth Sir) reflected
              automatically in Mark Attendance
            </p>
          </div>
          <span className="badge-pill badge-lavender">
            {officialPermissions.length}
          </span>
        </div>

        {loadingLeaves ? (
          <div className="panel-loading">Loading official permissions...</div>
        ) : officialPermissions.length === 0 ? (
          <div className="empty-state">
            <ShieldCheck size={26} />
            <h4>No official leave permissions recorded</h4>
            <p>
              When authorized academy staff record official permissions for your
              batches, they will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table">
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th>Phase / Batch</th>
                    <th>Dates</th>
                    <th>Approved By</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {officialPermissions.map((perm) => (
                    <tr key={perm.permission_id}>
                      <td>
                        <div className="cell-primary">{perm.learner_name}</div>
                        <div className="cell-secondary">{perm.student_id}</div>
                      </td>
                      <td>
                        {perm.phase_name} — {perm.batch_name}
                      </td>
                      <td>
                        {formatDisplayDate(perm.start_date)} –{" "}
                        {formatDisplayDate(perm.end_date)}
                      </td>
                      <td>
                        <span className="status-pill status-success">
                          {perm.approved_by_name}
                        </span>
                      </td>
                      <td>{perm.reason || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {officialPermissions.map((perm) => (
                <div className="mobile-data-card" key={perm.permission_id}>
                  <div className="mobile-card-top">
                    <div>
                      <strong>{perm.learner_name}</strong>
                      <span className="cell-secondary">
                        {perm.student_id} · {perm.phase_name} — {perm.batch_name}
                      </span>
                    </div>
                    <span className="status-pill status-success">
                      {perm.approved_by_name}
                    </span>
                  </div>
                  <div className="history-mobile-meta">
                    <span>
                      Dates: {formatDisplayDate(perm.start_date)} –{" "}
                      {formatDisplayDate(perm.end_date)}
                    </span>
                    {perm.reason && <span>Reason: {perm.reason}</span>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Leave Request Detail Modal */}
      {detailModalOpen && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setDetailModalOpen(false)}
        >
          <div className="trainer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trainer-modal-head">
              <div>
                <h3>Leave Application Details</h3>
                <p>Read-only trainer inspection</p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setDetailModalOpen(false)}
                aria-label="Close detail dialog"
              >
                <X size={18} />
              </button>
            </div>

            {detailLoading ? (
              <div className="panel-loading">Loading details...</div>
            ) : detailError ? (
              <div className="status-banner error">{detailError}</div>
            ) : detailData ? (
              <div className="confirm-details-box">
                <div className="confirm-detail-row">
                  <span>Learner</span>
                  <strong>
                    {detailData.learner_name} ({detailData.student_id})
                  </strong>
                </div>
                <div className="confirm-detail-row">
                  <span>Cohort</span>
                  <strong>
                    {detailData.phase_name} — {detailData.batch_name}
                  </strong>
                </div>
                <div className="confirm-detail-row">
                  <span>Leave Dates</span>
                  <strong>
                    {formatDisplayDate(detailData.start_date)} –{" "}
                    {formatDisplayDate(detailData.end_date)}
                  </strong>
                </div>
                <div className="confirm-detail-row">
                  <span>Status</span>
                  <span
                    className={
                      getLeaveStatusPill(detailData.leave_status).className
                    }
                  >
                    {getLeaveStatusPill(detailData.leave_status).label}
                  </span>
                </div>
                <div className="confirm-detail-row stack">
                  <span>Reason</span>
                  <p>{detailData.leave_reason}</p>
                </div>
                {detailData.reviewer_remarks && (
                  <div className="confirm-detail-row stack">
                    <span>
                      Reviewer Remarks ({detailData.reviewer_name || "Admin"})
                    </span>
                    <p>{detailData.reviewer_remarks}</p>
                  </div>
                )}
              </div>
            ) : null}

            <div className="trainer-modal-foot">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setDetailModalOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </TrainerLayout>
  );
}

export default TrainerLeaveRequests;

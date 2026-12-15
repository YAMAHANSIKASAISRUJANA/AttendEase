import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  LogIn,
  Mail,
  PlusCircle,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import AdminLayout from "../admin/AdminLayout";
import {
  clearAdminSession,
  createOfficialLeavePermission,
  decideAdminLeaveRequest,
  fetchAdminEnrolledLearners,
  fetchAdminLeaveRequests,
  fetchOfficialLeavePermissions,
  getAdminToken,
  loginAdmin,
  setAdminSession,
} from "./leaveApi";
import "../trainer/trainer.css";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

function getTodayLocalIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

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
      return { label: "APPROVED", className: "status-pill status-success" };
    case "PENDING":
      return { label: "PENDING", className: "status-pill status-lavender" };
    case "REJECTED":
      return { label: "REJECTED", className: "status-pill status-danger" };
    case "CANCELLED":
      return { label: "CANCELLED", className: "status-pill status-neutral" };
    default:
      return { label: status || "UNKNOWN", className: "status-pill status-neutral" };
  }
}

export function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setServerError("");
    const errs = {};
    if (!email.trim()) errs.email = "Email address is required.";
    else if (!EMAIL_PATTERN.test(email.trim()))
      errs.email = "Enter a valid email address.";
    if (!password) errs.password = "Password is required.";
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const data = await loginAdmin({ email: email.trim(), password });
      if (!data?.token) {
        setServerError("Login failed: no token returned.");
        return;
      }
      setAdminSession(data.token, data.user || null);
      navigate("/admin", { replace: true });
    } catch (err) {
      setServerError(err?.message || "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="trainer-auth-page">
      <div className="trainer-auth-container">
        <div className="auth-brand-header">
          <div className="auth-brand-logo">
            <div className="brand-mark" aria-hidden="true">
              <GraduationCap size={22} />
            </div>
            <div>
              <span className="auth-brand-org">Calibo AI Academy</span>
              <h1 className="auth-brand-title">Calibo AttendEase</h1>
            </div>
          </div>
          <span className="auth-role-badge">
            <ShieldCheck size={14} />
            Authorized Admin
          </span>
        </div>

        <section className="trainer-auth-card">
          <div className="auth-card-head">
            <h2>Admin Console Sign In</h2>
            <p>
              Sign in with an authorized Admin account to manage batches,
              trainers, learners, leave approvals, and official Ravi Kanth Sir
              permissions.
            </p>
          </div>

          {serverError && (
            <div className="auth-error-alert" role="alert">
              <AlertCircle size={18} />
              <span>{serverError}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label htmlFor="admin-email">Email Address</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.email ? "has-error" : ""
                }`}
              >
                <Mail size={17} className="auth-input-icon" />
                <input
                  id="admin-email"
                  type="email"
                  placeholder="admin@calibo.ai"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                />
              </div>
              {fieldErrors.email && (
                <span className="auth-field-error">{fieldErrors.email}</span>
              )}
            </div>

            <div className="auth-field">
              <label htmlFor="admin-password">Password</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.password ? "has-error" : ""
                }`}
              >
                <Lock size={17} className="auth-input-icon" />
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fieldErrors.password && (
                <span className="auth-field-error">{fieldErrors.password}</span>
              )}
            </div>

            <button
              type="submit"
              className="btn btn-primary auth-submit-btn"
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <Loader2 size={18} className="spin-icon" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn size={18} />
                  <span>Sign in as Admin</span>
                </>
              )}
            </button>
          </form>

          <div className="auth-card-footer portal-links-footer">
            <Link to="/">Role Selection</Link>
            <span>·</span>
            <Link to="/trainer/login">Trainer Login</Link>
            <span>·</span>
            <Link to="/learner/login">Learner Leave Portal</Link>
          </div>
        </section>
      </div>
    </div>
  );
}

function AdminLeaveManagement() {
  const navigate = useNavigate();
  const [todayIso] = useState(() => getTodayLocalIso());

  const [activeTab, setActiveTab] = useState("requests");
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [officialPermissions, setOfficialPermissions] = useState([]);
  const [learners, setLearners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  // Decision modal
  const [decisionTarget, setDecisionTarget] = useState(null);
  const [decisionType, setDecisionType] = useState("APPROVED");
  const [reviewerRemarks, setReviewerRemarks] = useState("");
  const [deciding, setDeciding] = useState(false);

  // Official permission form
  const [selectedLearnerKey, setSelectedLearnerKey] = useState("");
  const [permStartDate, setPermStartDate] = useState(todayIso);
  const [permEndDate, setPermEndDate] = useState(todayIso);
  const [approvedByName, setApprovedByName] = useState("Ravi Kanth Sir");
  const [approvalRef, setApprovalRef] = useState("");
  const [permReason, setPermReason] = useState("");
  const [savingPerm, setSavingPerm] = useState(false);

  const [actionSuccess, setActionSuccess] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!getAdminToken()) {
      navigate("/admin/login", { replace: true });
      return;
    }

    let isMounted = true;
    const reqParams = {};
    if (statusFilter) reqParams.leave_status = statusFilter;
    if (debouncedSearch) reqParams.search = debouncedSearch;

    Promise.all([
      fetchAdminLeaveRequests(reqParams),
      fetchOfficialLeavePermissions(),
      fetchAdminEnrolledLearners(),
    ])
      .then(([reqData, permData, learnerData]) => {
        if (!isMounted) return;
        setLeaveRequests(
          Array.isArray(reqData?.leave_requests) ? reqData.leave_requests : []
        );
        setOfficialPermissions(
          Array.isArray(permData?.official_permissions)
            ? permData.official_permissions
            : []
        );
        const lList = Array.isArray(learnerData?.learners)
          ? learnerData.learners
          : [];
        setLearners(lList);
        if (lList.length > 0 && !selectedLearnerKey) {
          setSelectedLearnerKey(`${lList[0].learner_id}:${lList[0].batch_id}`);
        }
        setApiError(null);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAdminSession();
          navigate("/admin/login", { replace: true });
          return;
        }
        setApiError(err);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [navigate, statusFilter, debouncedSearch, reloadTick, selectedLearnerKey]);

  const selectedLearnerObj = useMemo(() => {
    const [lid, bid] = selectedLearnerKey.split(":");
    return (
      learners.find(
        (l) => String(l.learner_id) === lid && String(l.batch_id) === bid
      ) || null
    );
  }, [learners, selectedLearnerKey]);

  function openDecisionModal(req, type) {
    setActionError("");
    setActionSuccess("");
    setDecisionTarget(req);
    setDecisionType(type);
    setReviewerRemarks("");
  }

  async function handleConfirmDecision() {
    if (!decisionTarget) return;
    setDeciding(true);
    setActionError("");
    try {
      const res = await decideAdminLeaveRequest(decisionTarget.leave_id, {
        decision: decisionType,
        reviewer_remarks: reviewerRemarks.trim() || undefined,
      });
      setDecisionTarget(null);
      setActionSuccess(
        res?.message ||
          `Leave request #${decisionTarget.leave_id} ${decisionType.toLowerCase()}.`
      );
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setDecisionTarget(null);
      setActionError(err?.message || "Failed to record decision.");
    } finally {
      setDeciding(false);
    }
  }

  async function handleCreateOfficialPermission(e) {
    e.preventDefault();
    setActionError("");
    setActionSuccess("");

    if (!selectedLearnerObj) {
      setActionError("Select an enrolled learner.");
      return;
    }
    if (!permStartDate || !permEndDate || permStartDate > permEndDate) {
      setActionError("Valid start and end dates are required (start <= end).");
      return;
    }
    if (!approvedByName.trim()) {
      setActionError("Approved by authority name is required.");
      return;
    }

    setSavingPerm(true);
    try {
      const res = await createOfficialLeavePermission({
        learner_id: selectedLearnerObj.learner_id,
        batch_id: selectedLearnerObj.batch_id,
        start_date: permStartDate,
        end_date: permEndDate,
        approved_by_name: approvedByName.trim(),
        approval_reference: approvalRef.trim() || undefined,
        reason: permReason.trim() || undefined,
      });
      setActionSuccess(
        res?.message || "Official leave permission recorded successfully."
      );
      setApprovalRef("");
      setPermReason("");
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setActionError(err?.message || "Failed to record official permission.");
    } finally {
      setSavingPerm(false);
    }
  }

  return (
    <AdminLayout
      title="Leave Management & Official Approvals"
      subtitle="Authorized staff review & Ravi Kanth Sir official permissions"
    >
        <section className="page-intro-card">
          <div>
            <span className="page-eyebrow">Authorized Leave Governance</span>
            <h2>Leave Management &amp; Official Permissions</h2>
            <p>
              Approve or reject learner leave applications and record official
              leave approvals communicated through Ravi Kanth Sir.
            </p>
          </div>
          <div className="filter-pills-group">
            <button
              type="button"
              className={`filter-pill ${
                activeTab === "requests" ? "active" : ""
              }`}
              onClick={() => setActiveTab("requests")}
            >
              Leave Applications ({leaveRequests.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${
                activeTab === "official" ? "active" : ""
              }`}
              onClick={() => setActiveTab("official")}
            >
              Official Permissions ({officialPermissions.length})
            </button>
          </div>
        </section>

        {actionSuccess && (
          <div className="status-banner success" role="status">
            <div className="status-banner-content">
              <CheckCircle2 size={18} />
              <div>
                <strong>Success</strong>
                <p>{actionSuccess}</p>
              </div>
            </div>
          </div>
        )}

        {(actionError || apiError) && (
          <div className="status-banner error" role="alert">
            <div className="status-banner-content">
              <AlertCircle size={18} />
              <div>
                <strong>Action Error</strong>
                <p>{actionError || apiError?.message}</p>
              </div>
            </div>
          </div>
        )}

        {activeTab === "requests" ? (
          <section className="panel-card">
            <div className="attendance-action-bar">
              <div className="search-input-wrap">
                <Search size={15} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  value={searchInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchInput(val);
                    if (val.trim() !== debouncedSearch) setLoading(true);
                  }}
                  placeholder="Search learner name, email, or ID..."
                />
              </div>
              <div className="filter-pills-group">
                {["PENDING", "", "APPROVED", "REJECTED"].map((st) => (
                  <button
                    key={st || "ALL"}
                    type="button"
                    className={`filter-pill ${
                      statusFilter === st ? "active" : ""
                    }`}
                    onClick={() => {
                      setStatusFilter(st);
                      setLoading(true);
                    }}
                  >
                    {st || "ALL"}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="panel-loading history-loading">
                <Loader2 size={18} className="spin-icon" />
                <span>Loading leave applications...</span>
              </div>
            ) : leaveRequests.length === 0 ? (
              <div className="empty-state">
                <CalendarClock size={28} />
                <h4>No leave applications found</h4>
                <p>No requests match the selected status or search filter.</p>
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
                        <th>Reason</th>
                        <th>Status</th>
                        <th className="text-right">Decision</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leaveRequests.map((req) => {
                        const pill = getLeaveStatusPill(req.leave_status);
                        return (
                          <tr key={req.leave_id}>
                            <td>
                              <div className="cell-primary">
                                {req.learner_name}
                              </div>
                              <div className="cell-secondary">
                                {req.student_id} · {req.learner_email}
                              </div>
                            </td>
                            <td>
                              {req.phase_name} — {req.batch_name}
                            </td>
                            <td>
                              {formatDisplayDate(req.start_date)} –{" "}
                              {formatDisplayDate(req.end_date)}
                            </td>
                            <td className="reason-cell">{req.leave_reason}</td>
                            <td>
                              <span className={pill.className}>
                                {pill.label}
                              </span>
                              {req.reviewer_remarks && (
                                <div className="cell-secondary">
                                  {req.reviewer_remarks}
                                </div>
                              )}
                            </td>
                            <td className="text-right">
                              {req.leave_status === "PENDING" ? (
                                <div className="table-actions">
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-primary"
                                    onClick={() =>
                                      openDecisionModal(req, "APPROVED")
                                    }
                                  >
                                    <CheckCircle2 size={13} />
                                    <span>Approve</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-xs btn-outline"
                                    onClick={() =>
                                      openDecisionModal(req, "REJECTED")
                                    }
                                  >
                                    <XCircle size={13} />
                                    <span>Reject</span>
                                  </button>
                                </div>
                              ) : (
                                <span className="cell-secondary">
                                  By {req.reviewer_name || "Admin"}
                                </span>
                              )}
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
                              {req.student_id} · {req.phase_name} —{" "}
                              {req.batch_name}
                            </span>
                          </div>
                          <span className={pill.className}>{pill.label}</span>
                        </div>
                        <div className="history-mobile-meta">
                          <span>
                            Dates: {formatDisplayDate(req.start_date)} –{" "}
                            {formatDisplayDate(req.end_date)}
                          </span>
                          <span>Reason: {req.leave_reason}</span>
                          {req.reviewer_remarks && (
                            <span>Remarks: {req.reviewer_remarks}</span>
                          )}
                        </div>
                        {req.leave_status === "PENDING" ? (
                          <div className="mobile-card-actions">
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              onClick={() => openDecisionModal(req, "APPROVED")}
                            >
                              <CheckCircle2 size={13} />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              onClick={() => openDecisionModal(req, "REJECTED")}
                            >
                              <XCircle size={13} />
                              <span>Reject</span>
                            </button>
                          </div>
                        ) : (
                          <span className="cell-secondary">
                            Reviewed by {req.reviewer_name || "Admin"}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        ) : (
          <section className="correction-workspace-grid">
            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Record Official Leave Permission</h3>
                  <p>
                    Record leave approvals communicated by Ravi Kanth Sir or
                    academy leadership
                  </p>
                </div>
              </div>

              <form
                className="auth-form"
                onSubmit={handleCreateOfficialPermission}
              >
                <div className="control-field">
                  <label htmlFor="off-learner">Learner &amp; Batch</label>
                  <select
                    id="off-learner"
                    className="filter-select"
                    value={selectedLearnerKey}
                    onChange={(e) => setSelectedLearnerKey(e.target.value)}
                  >
                    {learners.map((l) => (
                      <option
                        key={`${l.learner_id}:${l.batch_id}`}
                        value={`${l.learner_id}:${l.batch_id}`}
                      >
                        {l.name} ({l.student_id}) — {l.phase_name} {l.batch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="leave-form-dates">
                  <div className="control-field">
                    <label htmlFor="off-start">Start Date</label>
                    <input
                      id="off-start"
                      type="date"
                      className="filter-select"
                      value={permStartDate}
                      onChange={(e) => setPermStartDate(e.target.value)}
                    />
                  </div>
                  <div className="control-field">
                    <label htmlFor="off-end">End Date</label>
                    <input
                      id="off-end"
                      type="date"
                      className="filter-select"
                      value={permEndDate}
                      onChange={(e) => setPermEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="control-field">
                  <label htmlFor="off-approver">Approved By</label>
                  <input
                    id="off-approver"
                    type="text"
                    className="inline-detail-input"
                    value={approvedByName}
                    onChange={(e) => setApprovedByName(e.target.value)}
                    placeholder="Ravi Kanth Sir"
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="off-ref">
                    Approval Reference / Communication Note (optional)
                  </label>
                  <input
                    id="off-ref"
                    type="text"
                    className="inline-detail-input"
                    value={approvalRef}
                    onChange={(e) => setApprovalRef(e.target.value)}
                    placeholder="e.g., Communicated to academy team on WhatsApp/Email"
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="off-reason">Reason (optional)</label>
                  <textarea
                    id="off-reason"
                    rows={3}
                    className="correction-textarea"
                    value={permReason}
                    onChange={(e) => setPermReason(e.target.value)}
                    placeholder="Genuine leave reason..."
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingPerm}
                >
                  {savingPerm ? (
                    <>
                      <Loader2 size={16} className="spin-icon" />
                      <span>Recording...</span>
                    </>
                  ) : (
                    <>
                      <PlusCircle size={16} />
                      <span>Record Official Permission</span>
                    </>
                  )}
                </button>
              </form>
            </article>

            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Recorded Official Permissions</h3>
                  <p>Automatically reflected as ON_LEAVE during attendance</p>
                </div>
              </div>
              {officialPermissions.length === 0 ? (
                <div className="empty-state">
                  <ShieldCheck size={26} />
                  <h4>No official permissions yet</h4>
                  <p>Recorded official approvals will appear here.</p>
                </div>
              ) : (
                <ul className="audit-log-list">
                  {officialPermissions.map((p) => (
                    <li className="audit-log-item" key={p.permission_id}>
                      <div className="audit-log-head">
                        <strong>
                          {p.learner_name} ({p.student_id})
                        </strong>
                        <span className="status-pill status-success">
                          {p.approved_by_name}
                        </span>
                      </div>
                      <span className="cell-secondary">
                        {p.phase_name} — {p.batch_name} ·{" "}
                        {formatDisplayDate(p.start_date)} –{" "}
                        {formatDisplayDate(p.end_date)}
                      </span>
                      {p.reason && <p className="audit-reason">{p.reason}</p>}
                      <div className="audit-meta">
                        <span>Recorded by: {p.recorded_by_name}</span>
                        <span>{p.approval_reference || "—"}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        )}
      {decisionTarget && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => !deciding && setDecisionTarget(null)}
        >
          <div className="trainer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trainer-modal-head">
              <div>
                <h3>
                  {decisionType === "APPROVED" ? "Approve" : "Reject"} Leave
                  Request #{decisionTarget.leave_id}
                </h3>
                <p>
                  {decisionTarget.learner_name} ·{" "}
                  {formatDisplayDate(decisionTarget.start_date)} –{" "}
                  {formatDisplayDate(decisionTarget.end_date)}
                </p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setDecisionTarget(null)}
                disabled={deciding}
              >
                <X size={18} />
              </button>
            </div>
            <div className="control-field">
              <label htmlFor="adm-remarks">Reviewer Remarks (optional)</label>
              <textarea
                id="adm-remarks"
                rows={3}
                className="correction-textarea"
                value={reviewerRemarks}
                onChange={(e) => setReviewerRemarks(e.target.value)}
                placeholder="Add remarks for the learner and trainer..."
              />
            </div>
            <div className="trainer-modal-foot">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setDecisionTarget(null)}
                disabled={deciding}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleConfirmDecision}
                disabled={deciding}
              >
                {deciding ? "Saving..." : `Confirm ${decisionType}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default AdminLeaveManagement;

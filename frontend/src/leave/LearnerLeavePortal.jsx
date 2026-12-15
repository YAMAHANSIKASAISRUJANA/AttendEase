import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  History,
  Info,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import LearnerLayout from "../learner/LearnerLayout";
import { cancelLearnerLeave } from "../learner/services/learnerApi";
import {
  clearLearnerSession,
  fetchLearnerLeaveDetail,
  fetchLearnerLeaves,
  getLearnerToken,
  getLearnerUser,
  loginLearner,
  setLearnerSession,
  submitLearnerLeave,
} from "./leaveApi";
import "../trainer/trainer.css";

const LEARNER_LOGIN_PATTERN = /^([^\s@]+@[^\s@]+|[a-zA-Z0-9._-]{2,})$/;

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

export function LearnerLogin() {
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
    if (!email.trim()) errs.email = "Email or Learner ID is required.";
    else if (!LEARNER_LOGIN_PATTERN.test(email.trim()))
      errs.email = "Enter a valid email address or Learner ID.";
    if (!password) errs.password = "Password is required.";
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const data = await loginLearner({ email: email.trim(), password });
      if (!data?.token) {
        setServerError("Login failed: no token returned.");
        return;
      }
      setLearnerSession(data.token, data.user || null);
      const mustChange = Boolean(
        data?.must_change_password ?? data?.user?.must_change_password
      );
      navigate(mustChange ? "/learner/change-password" : "/learner", {
        replace: true,
      });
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
            Learner Portal
          </span>
        </div>

        <section className="trainer-auth-card">
          <div className="auth-card-head">
            <h2>Learner Sign In</h2>
            <p>
              Sign in with your Calibo AttendEase learner account to submit and
              track leave applications.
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
              <label htmlFor="learner-email">Email or Learner ID</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.email ? "has-error" : ""
                }`}
              >
                <Mail size={17} className="auth-input-icon" />
                <input
                  id="learner-email"
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  placeholder="learner@calibo.ai or Learner ID"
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
              <label htmlFor="learner-password">Password</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.password ? "has-error" : ""
                }`}
              >
                <Lock size={17} className="auth-input-icon" />
                <input
                  id="learner-password"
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
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  marginTop: 6,
                }}
              >
                <Link
                  to="/learner/forgot-password"
                  style={{
                    fontSize: "13px",
                    fontWeight: 600,
                    color: "var(--tr-violet-600)",
                    textDecoration: "none",
                  }}
                >
                  Forgot Password?
                </Link>
              </div>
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
                  <span>Sign in to Learner Portal</span>
                </>
              )}
            </button>
          </form>

          <div className="auth-card-footer portal-links-footer">
            <Link to="/">Role Selection</Link>
            <span>·</span>
            <Link to="/trainer/login">Trainer Login</Link>
            <span>·</span>
            <Link to="/admin/login">Admin Console</Link>
          </div>
        </section>
      </div>
    </div>
  );
}

function LearnerLeavePortal() {
  const navigate = useNavigate();
  const [todayIso] = useState(() => getTodayLocalIso());
  const cachedUser = getLearnerUser();

  const [learner, setLearner] = useState(null);
  const [applications, setApplications] = useState([]);
  const [officialPermissions, setOfficialPermissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Form state
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [leaveReason, setLeaveReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [formSuccess, setFormSuccess] = useState("");

  // History filter + detail & cancel modals
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!getLearnerToken()) {
      navigate("/learner/login", { replace: true });
      return;
    }

    let isMounted = true;
    fetchLearnerLeaves()
      .then((data) => {
        if (!isMounted) return;
        setLearner(data?.learner || null);
        setApplications(
          Array.isArray(data?.leave_applications)
            ? data.leave_applications
            : []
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
        if (err?.mustChangePassword) {
          navigate("/learner/change-password", { replace: true });
          return;
        }
        if (err?.status === 401 || err?.status === 403) {
          clearLearnerSession();
          navigate("/learner/login", { replace: true });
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
  }, [navigate, reloadTick]);

  const filteredApplications = useMemo(() => {
    if (statusFilter === "ALL") return applications;
    return applications.filter((a) => a.leave_status === statusFilter);
  }, [applications, statusFilter]);

  async function handleSubmitLeave(e) {
    e.preventDefault();
    setFormError("");
    setFormSuccess("");

    if (!startDate || !endDate) {
      setFormError("Both start date and end date are required.");
      return;
    }
    if (startDate > endDate) {
      setFormError("Start date cannot be after end date.");
      return;
    }
    if (startDate < todayIso) {
      setFormError(
        "Past leave dates cannot be submitted. Contact academy staff for retroactive official permissions."
      );
      return;
    }
    if (!leaveReason.trim()) {
      setFormError("Reason for leave is mandatory.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitLearnerLeave({
        start_date: startDate,
        end_date: endDate,
        leave_reason: leaveReason.trim(),
      });
      setFormSuccess(
        res?.message || "Leave application submitted and awaiting review."
      );
      setLeaveReason("");
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setFormError(err?.message || "Failed to submit leave application.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenDetail(leaveId) {
    setDetailModalOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    setDetailError("");
    try {
      const res = await fetchLearnerLeaveDetail(leaveId);
      setDetailData(res?.leave_application || null);
    } catch (err) {
      setDetailError(err?.message || "Failed to load application details.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setFormError("");
    setFormSuccess("");
    try {
      const res = await cancelLearnerLeave(cancelTarget.leave_id);
      setCancelTarget(null);
      setFormSuccess(res?.message || "Leave application cancelled successfully.");
      setLoading(true);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setCancelTarget(null);
      setFormError(err?.message || "Unable to cancel leave application.");
    } finally {
      setCancelling(false);
    }
  }

  const displayName = learner?.name || cachedUser?.name || "Learner";
  const displayId =
    learner?.student_id || cachedUser?.learner_code || "—";

  return (
    <LearnerLayout
      title="Leave & Permissions"
      subtitle="Apply for leave, cancel pending requests & track approvals"
      learnerProfile={learner}
    >
        {/* Learner Identity Card */}
        <section className="page-intro-card">
          <div>
            <span className="page-eyebrow">Learner Profile</span>
            <h2>{displayName}</h2>
            <p>
              ID: <strong>{displayId}</strong> ·{" "}
              {learner?.phase_name && learner?.batch_name
                ? `${learner.phase_name} — ${learner.batch_name}`
                : "Enrollment details loading..."}
            </p>
          </div>
          <div className="intro-summary-chips">
            <div className="intro-stat-chip">
              <CalendarClock size={18} />
              <div>
                <span>Applications</span>
                <strong>{applications.length}</strong>
              </div>
            </div>
            <div className="intro-stat-chip">
              <ShieldCheck size={18} />
              <div>
                <span>Official Permissions</span>
                <strong>{officialPermissions.length}</strong>
              </div>
            </div>
          </div>
        </section>

        <div className="status-banner preview" role="note">
          <div className="status-banner-content">
            <Info size={18} />
            <div>
              <strong>Calibo AI Academy Leave Policy</strong>
              <p>
                Submitted requests begin as <code>PENDING</code> and are reviewed
                by authorized academy staff. For genuine urgent leaves, approach
                Ravi Kanth Sir so the academy team can record an official
                permission.
              </p>
            </div>
          </div>
        </div>

        {apiError && (
          <div className="status-banner error" role="alert">
            <div className="status-banner-content">
              <AlertCircle size={18} />
              <div>
                <strong>Error Loading Leave Portal</strong>
                <p>{apiError.message}</p>
              </div>
            </div>
          </div>
        )}

        <section className="correction-workspace-grid">
          {/* Leave Application Form */}
          <article className="panel-card">
            <div className="panel-header">
              <div>
                <h3>Apply for Leave</h3>
                <p>All applications require staff approval</p>
              </div>
            </div>

            {formSuccess && (
              <div className="status-banner success" role="status">
                <div className="status-banner-content">
                  <CheckCircle2 size={18} />
                  <div>
                    <strong>Submitted</strong>
                    <p>{formSuccess}</p>
                  </div>
                </div>
              </div>
            )}

            {formError && (
              <div className="status-banner error" role="alert">
                <div className="status-banner-content">
                  <AlertCircle size={18} />
                  <div>
                    <strong>Validation Error</strong>
                    <p>{formError}</p>
                  </div>
                </div>
              </div>
            )}

            <form className="auth-form" onSubmit={handleSubmitLeave}>
              <div className="leave-form-dates">
                <div className="control-field">
                  <label htmlFor="lv-start">Leave Start Date</label>
                  <div className="date-input-wrap">
                    <Calendar size={15} className="date-input-icon" />
                    <input
                      id="lv-start"
                      type="date"
                      className="filter-select date-input"
                      min={todayIso}
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>

                <div className="control-field">
                  <label htmlFor="lv-end">Leave End Date</label>
                  <div className="date-input-wrap">
                    <Calendar size={15} className="date-input-icon" />
                    <input
                      id="lv-end"
                      type="date"
                      className="filter-select date-input"
                      min={startDate || todayIso}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                </div>
              </div>

              <div className="control-field">
                <label htmlFor="lv-reason">
                  Reason for Leave <span className="required-star">*</span>
                </label>
                <textarea
                  id="lv-reason"
                  rows={4}
                  className="correction-textarea"
                  placeholder="Provide a clear reason for your leave request..."
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin-icon" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <Send size={16} />
                    <span>Submit Leave Request</span>
                  </>
                )}
              </button>
            </form>
          </article>

          {/* Leave History & Official Permissions */}
          <div className="correction-right-stack">
            <article className="panel-card">
              <div className="panel-header">
                <div>
                  <h3>Application History</h3>
                  <p>Track review decisions and remarks</p>
                </div>
              </div>

              <div className="filter-pills-group" style={{ marginBottom: 14 }}>
                {["ALL", "PENDING", "APPROVED", "REJECTED", "CANCELLED"].map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      className={`filter-pill ${
                        statusFilter === st ? "active" : ""
                      }`}
                      onClick={() => setStatusFilter(st)}
                    >
                      {st === "ALL" ? "All" : st}
                    </button>
                  )
                )}
              </div>

              {loading ? (
                <div className="panel-loading history-loading">
                  <Loader2 size={18} className="spin-icon" />
                  <span>Loading leave history...</span>
                </div>
              ) : filteredApplications.length === 0 ? (
                <div className="empty-state">
                  <History size={26} />
                  <h4>No leave applications</h4>
                  <p>Your submitted leave applications will appear here.</p>
                </div>
              ) : (
                <ul className="audit-log-list">
                  {filteredApplications.map((app) => {
                    const pill = getLeaveStatusPill(app.leave_status);
                    return (
                      <li className="audit-log-item" key={app.leave_id}>
                        <div className="audit-log-head">
                          <strong>
                            {formatDisplayDate(app.start_date)} –{" "}
                            {formatDisplayDate(app.end_date)}
                          </strong>
                          <span className={pill.className}>{pill.label}</span>
                        </div>
                        <p className="audit-reason">{app.leave_reason}</p>
                        {app.reviewer_remarks && (
                          <div className="reviewer-remark-box">
                            <strong>
                              Reviewer Remarks (
                              {app.reviewer_name || "Academy Staff"}):
                            </strong>{" "}
                            {app.reviewer_remarks}
                          </div>
                        )}
                        <div className="audit-meta">
                          <span>
                            Applied: {formatDisplayDate(app.applied_at)}
                          </span>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-xs btn-outline"
                              onClick={() => handleOpenDetail(app.leave_id)}
                            >
                              <Eye size={12} />
                              <span>Details</span>
                            </button>
                            {app.leave_status === "PENDING" && (
                              <button
                                type="button"
                                className="btn btn-xs btn-secondary-light"
                                onClick={() => setCancelTarget(app)}
                              >
                                <XCircle size={12} />
                                <span>Cancel</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>

            {officialPermissions.length > 0 && (
              <article className="panel-card">
                <div className="panel-header">
                  <div>
                    <h3>Official Academy Permissions</h3>
                    <p>Officially approved leaves recorded by staff</p>
                  </div>
                </div>
                <ul className="audit-log-list">
                  {officialPermissions.map((perm) => (
                    <li className="audit-log-item" key={perm.permission_id}>
                      <div className="audit-log-head">
                        <strong>
                          {formatDisplayDate(perm.start_date)} –{" "}
                          {formatDisplayDate(perm.end_date)}
                        </strong>
                        <span className="status-pill status-success">
                          {perm.approved_by_name}
                        </span>
                      </div>
                      {perm.reason && (
                        <p className="audit-reason">{perm.reason}</p>
                      )}
                      <div className="audit-meta">
                        <span>Recorded by: {perm.recorded_by_name}</span>
                        <span>{formatDisplayDate(perm.recorded_at)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            )}
          </div>
        </section>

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
                <h3>Leave Application #{detailData?.leave_id || ""}</h3>
                <p>
                  {detailData?.phase_name} — {detailData?.batch_name}
                </p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setDetailModalOpen(false)}
                aria-label="Close modal"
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
                  <span>Dates</span>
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

      {cancelTarget && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => !cancelling && setCancelTarget(null)}
        >
          <div className="trainer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trainer-modal-head">
              <div>
                <h3>Cancel Pending Leave Request?</h3>
                <p>
                  {formatDisplayDate(cancelTarget.start_date)} –{" "}
                  {formatDisplayDate(cancelTarget.end_date)}
                </p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setCancelTarget(null)}
                disabled={cancelling}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>
            <p className="confirm-note">
              This will mark leave application #{cancelTarget.leave_id} as{" "}
              <strong>CANCELLED</strong>.
            </p>
            <div className="trainer-modal-foot">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setCancelTarget(null)}
                disabled={cancelling}
              >
                Keep Request
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleConfirmCancel}
                disabled={cancelling}
              >
                {cancelling ? "Cancelling..." : "Yes, Cancel Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </LearnerLayout>
  );
}

export default LearnerLeavePortal;

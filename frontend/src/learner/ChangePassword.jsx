import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import {
  changeLearnerPassword,
  clearLearnerSession,
  getLearnerUser,
  setLearnerSession,
} from "./services/learnerApi";
import "../trainer/trainer.css";

function ChangePassword() {
  const navigate = useNavigate();
  const cachedUser = getLearnerUser();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!successMessage) return undefined;
    const timer = setTimeout(() => {
      navigate("/learner", { replace: true });
    }, 900);
    return () => clearTimeout(timer);
  }, [navigate, successMessage]);

  function validateForm() {
    const errs = {};
    if (!currentPassword) {
      errs.currentPassword = "Current password is required.";
    }
    if (!newPassword) {
      errs.newPassword = "New password is required.";
    } else if (newPassword.length < 8) {
      errs.newPassword = "Password must be at least 8 characters long.";
    } else if (newPassword === "12345678") {
      errs.newPassword =
        "Please choose a new password different from the default initial password.";
    } else if (newPassword === currentPassword) {
      errs.newPassword =
        "New password must be different from your current password.";
    } else if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      errs.newPassword =
        "Include at least one letter and one number for password strength.";
    }

    if (!confirmPassword) {
      errs.confirmPassword = "Please confirm your new password.";
    } else if (confirmPassword !== newPassword) {
      errs.confirmPassword = "New password and confirmation do not match.";
    }
    return errs;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setServerError("");
    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const res = await changeLearnerPassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });

      const updatedUser = res?.user || {
        ...(cachedUser || {}),
        must_change_password: false,
      };
      setLearnerSession(res?.token, updatedUser);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage(
        res?.message ||
          "Password updated successfully! Opening your Learner Dashboard..."
      );
    } catch (err) {
      if (err?.status === 403) {
        clearLearnerSession();
        navigate("/learner/login", { replace: true });
        return;
      }
      setServerError(err?.message || "Unable to change password.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleCancelLogout() {
    clearLearnerSession();
    navigate("/", { replace: true });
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
            First-Time Security
          </span>
        </div>

        <section
          className="trainer-auth-card"
          aria-labelledby="change-password-heading"
        >
          <div className="auth-card-head">
            <h2 id="change-password-heading">Change Your Initial Password</h2>
            <p>
              Signed in as{" "}
              <strong>{cachedUser?.email || cachedUser?.name || "Learner"}</strong>
              . Set a personal password before accessing your Learner Dashboard.
            </p>
          </div>

          {successMessage && (
            <div className="status-banner success" role="status" style={{ marginBottom: 14 }}>
              <div className="status-banner-content">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Password Updated</strong>
                  <p>{successMessage}</p>
                </div>
              </div>
            </div>
          )}

          {serverError && (
            <div className="auth-error-alert" role="alert">
              <AlertCircle size={18} />
              <span>{serverError}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label htmlFor="cp-current">Current Password</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.currentPassword ? "has-error" : ""
                }`}
              >
                <Lock size={17} className="auth-input-icon" />
                <input
                  id="cp-current"
                  type={showCurrent ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your current password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (fieldErrors.currentPassword) {
                      setFieldErrors((p) => ({ ...p, currentPassword: "" }));
                    }
                  }}
                  disabled={submitting || Boolean(successMessage)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowCurrent((p) => !p)}
                  aria-label={showCurrent ? "Hide password" : "Show password"}
                >
                  {showCurrent ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fieldErrors.currentPassword && (
                <span className="auth-field-error">
                  {fieldErrors.currentPassword}
                </span>
              )}
            </div>

            <div className="auth-field">
              <label htmlFor="cp-new">New Password</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.newPassword ? "has-error" : ""
                }`}
              >
                <KeyRound size={17} className="auth-input-icon" />
                <input
                  id="cp-new"
                  type={showNew ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Min 8 chars, letters & numbers"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (fieldErrors.newPassword) {
                      setFieldErrors((p) => ({ ...p, newPassword: "" }));
                    }
                  }}
                  disabled={submitting || Boolean(successMessage)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowNew((p) => !p)}
                  aria-label={showNew ? "Hide password" : "Show password"}
                >
                  {showNew ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fieldErrors.newPassword && (
                <span className="auth-field-error">
                  {fieldErrors.newPassword}
                </span>
              )}
            </div>

            <div className="auth-field">
              <label htmlFor="cp-confirm">Confirm New Password</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.confirmPassword ? "has-error" : ""
                }`}
              >
                <KeyRound size={17} className="auth-input-icon" />
                <input
                  id="cp-confirm"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (fieldErrors.confirmPassword) {
                      setFieldErrors((p) => ({ ...p, confirmPassword: "" }));
                    }
                  }}
                  disabled={submitting || Boolean(successMessage)}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowConfirm((p) => !p)}
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                >
                  {showConfirm ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fieldErrors.confirmPassword && (
                <span className="auth-field-error">
                  {fieldErrors.confirmPassword}
                </span>
              )}
            </div>

            <button
              type="submit"
              className="btn btn-primary auth-submit-btn"
              disabled={submitting || Boolean(successMessage)}
            >
              {submitting ? (
                <>
                  <Loader2 size={18} className="spin-icon" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={18} />
                  <span>Update Password &amp; Continue</span>
                </>
              )}
            </button>
          </form>

          <div className="auth-card-footer">
            <span>
              Must be at least 8 characters with letters and numbers (not
              12345678).
            </span>
            <div className="portal-links-footer" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="link-action-btn"
                onClick={handleCancelLogout}
                disabled={submitting}
              >
                <LogOut size={14} />
                <span>Sign out &amp; return to Welcome</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default ChangePassword;

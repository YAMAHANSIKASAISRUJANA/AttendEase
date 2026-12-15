import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { resetLearnerPassword } from "../leave/leaveApi";
import "../trainer/trainer.css";

function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get("token") || "").trim();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!successMessage) return undefined;
    const timer = setTimeout(() => {
      navigate("/learner/login", { replace: true });
    }, 1500);
    return () => clearTimeout(timer);
  }, [navigate, successMessage]);

  function validateForm() {
    const errs = {};
    if (!newPassword) {
      errs.newPassword = "New password is required.";
    } else if (newPassword.length < 8) {
      errs.newPassword = "Password must be at least 8 characters long.";
    } else if (newPassword === "12345678") {
      errs.newPassword =
        "Please choose a password different from the default initial password.";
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
    if (!token) {
      setServerError(
        "Reset token is missing from the link. Please request a new password reset link."
      );
      return;
    }

    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const res = await resetLearnerPassword({
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage(
        res?.message ||
          "Password updated successfully! Redirecting to Learner Login..."
      );
    } catch (err) {
      setServerError(
        err?.message || "This reset link is invalid, expired, or already used."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const missingToken = !token;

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
            Password Reset
          </span>
        </div>

        <section
          className="trainer-auth-card"
          aria-labelledby="reset-password-heading"
        >
          <div className="auth-card-head">
            <h2 id="reset-password-heading">Create a New Password</h2>
            <p>
              Enter and confirm your new Learner Portal password below.
            </p>
          </div>

          {successMessage && (
            <div
              className="status-banner success"
              role="status"
              style={{ marginBottom: 14 }}
            >
              <div className="status-banner-content">
                <CheckCircle2 size={18} />
                <div>
                  <strong>Password Updated Successfully</strong>
                  <p>{successMessage}</p>
                </div>
              </div>
            </div>
          )}

          {(missingToken || serverError) && (
            <div className="auth-error-alert" role="alert">
              <AlertCircle size={18} />
              <div>
                <span>
                  {serverError ||
                    "No reset token was found in this URL. Please request a new password reset link."}
                </span>
                <div style={{ marginTop: 8 }}>
                  <Link
                    to="/learner/forgot-password"
                    style={{
                      color: "var(--tr-violet-700)",
                      fontWeight: 600,
                      textDecoration: "underline",
                    }}
                  >
                    Request a new reset link
                  </Link>
                </div>
              </div>
            </div>
          )}

          {!missingToken && !successMessage && (
            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              <div className="auth-field">
                <label htmlFor="rp-new">New Password</label>
                <div
                  className={`auth-input-wrap ${
                    fieldErrors.newPassword ? "has-error" : ""
                  }`}
                >
                  <KeyRound size={17} className="auth-input-icon" />
                  <input
                    id="rp-new"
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
                    disabled={submitting}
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
                <label htmlFor="rp-confirm">Confirm New Password</label>
                <div
                  className={`auth-input-wrap ${
                    fieldErrors.confirmPassword ? "has-error" : ""
                  }`}
                >
                  <KeyRound size={17} className="auth-input-icon" />
                  <input
                    id="rp-confirm"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Re-enter your new password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (fieldErrors.confirmPassword) {
                        setFieldErrors((p) => ({
                          ...p,
                          confirmPassword: "",
                        }));
                      }
                    }}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowConfirm((p) => !p)}
                    aria-label={
                      showConfirm ? "Hide password" : "Show password"
                    }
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
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 size={18} className="spin-icon" />
                    <span>Resetting Password...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck size={18} />
                    <span>Reset Password</span>
                  </>
                )}
              </button>
            </form>
          )}

          <div className="auth-card-footer portal-links-footer">
            <Link
              to="/learner/login"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ArrowLeft size={14} />
              <span>Back to Login</span>
            </Link>
            <span>·</span>
            <Link to="/learner/forgot-password">Request New Link</Link>
          </div>
        </section>
      </div>
    </div>
  );
}

export default ResetPassword;

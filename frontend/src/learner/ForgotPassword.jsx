import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
} from "lucide-react";
import { requestLearnerPasswordReset } from "../leave/leaveApi";
import "../trainer/trainer.css";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [serverError, setServerError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setFieldError("");
    setServerError("");
    setSuccessMessage("");

    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setFieldError("Registered email address is required.");
      return;
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setFieldError("Enter a valid registered email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestLearnerPasswordReset({ email: trimmed });
      setSuccessMessage(
        res?.message ||
          "If an account exists with this email, a password reset link has been sent."
      );
      setEmail("");
    } catch (err) {
      setServerError(
        err?.message || "Unable to process password reset request."
      );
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
            Learner Recovery
          </span>
        </div>

        <section
          className="trainer-auth-card"
          aria-labelledby="forgot-password-heading"
        >
          <div className="auth-card-head">
            <h2 id="forgot-password-heading">Forgot Password?</h2>
            <p>
              Enter your registered AttendEase learner email address and we will
              send a one-time reset link valid for 15 minutes.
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
                  <strong>Reset Link Requested</strong>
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
              <label htmlFor="fp-email">Registered Email Address</label>
              <div
                className={`auth-input-wrap ${fieldError ? "has-error" : ""}`}
              >
                <Mail size={17} className="auth-input-icon" />
                <input
                  id="fp-email"
                  type="email"
                  autoComplete="email"
                  placeholder="learnername@gmail.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldError) setFieldError("");
                  }}
                  disabled={submitting}
                />
              </div>
              {fieldError && (
                <span className="auth-field-error">{fieldError}</span>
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
                  <span>Sending Reset Link...</span>
                </>
              ) : (
                <>
                  <Send size={18} />
                  <span>Send Reset Link</span>
                </>
              )}
            </button>
          </form>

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
          </div>
        </section>
      </div>
    </div>
  );
}

export default ForgotPassword;

import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { loginTrainer, setAuthSession } from "./services/trainerApi";
import "./trainer.css";

const LOGIN_ID_PATTERN = /^[^\s@]+@[^\s@]+$/;

function TrainerLogin() {
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const redirectTarget = location.state?.from?.pathname
    ? `${location.state.from.pathname}${location.state.from.search || ""}`
    : "/trainer";

  function validateForm() {
    const errors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      errors.email = "Email or login ID is required.";
    } else if (!LOGIN_ID_PATTERN.test(trimmedEmail)) {
      errors.email = "Enter a valid email or login ID (e.g., name@123).";
    }

    if (!password) {
      errors.password = "Password is required.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setServerError("");

    if (!validateForm()) {
      return;
    }

    setSubmitting(true);
    try {
      const data = await loginTrainer({
        email: email.trim(),
        password,
      });

      if (!data?.token) {
        setServerError("Login succeeded but no authentication token was returned.");
        return;
      }

      setAuthSession(data.token, data.trainer || null);
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      setServerError(
        error?.message || "Unable to sign in. Please check your credentials."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="trainer-auth-page">
      <div className="trainer-auth-container">
        {/* Brand Header */}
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
            Trainer Portal
          </span>
        </div>

        {/* Login Card */}
        <section className="trainer-auth-card" aria-labelledby="trainer-login-heading">
          <div className="auth-card-head">
            <h2 id="trainer-login-heading">Sign in to your account</h2>
            <p>
              Enter your trainer credentials to manage assigned batches and
              learner attendance.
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
              <label htmlFor="trainer-email">Email or Login ID</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.email ? "has-error" : ""
                }`}
              >
                <Mail size={17} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="trainer-email"
                  name="email"
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  placeholder="trainer@calibo.ai or karunakar@123"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: "" }));
                    }
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={
                    fieldErrors.email ? "trainer-email-error" : undefined
                  }
                />
              </div>
              {fieldErrors.email && (
                <span id="trainer-email-error" className="auth-field-error">
                  {fieldErrors.email}
                </span>
              )}
            </div>

            <div className="auth-field">
              <label htmlFor="trainer-password">Password</label>
              <div
                className={`auth-input-wrap ${
                  fieldErrors.password ? "has-error" : ""
                }`}
              >
                <Lock size={17} className="auth-input-icon" aria-hidden="true" />
                <input
                  id="trainer-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: "" }));
                    }
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? "trainer-password-error" : undefined
                  }
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  disabled={submitting}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fieldErrors.password && (
                <span id="trainer-password-error" className="auth-field-error">
                  {fieldErrors.password}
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
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn size={18} />
                  <span>Login to Dashboard</span>
                </>
              )}
            </button>
          </form>

          <div className="auth-card-footer">
            <span>
              Protected by JWT Role-Based Access Control · Trainer accounts only
            </span>
            <div className="portal-links-footer" style={{ marginTop: 8 }}>
              <Link to="/">Role Selection</Link>
              <span>·</span>
              <Link to="/learner/login">Learner Leave Portal</Link>
              <span>·</span>
              <Link to="/admin/login">Admin Console</Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export default TrainerLogin;

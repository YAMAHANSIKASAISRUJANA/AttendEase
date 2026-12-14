
import React, { useState } from "react";
import axios from "axios";
import "./login.css";

const API_URL = "http://127.0.0.1:5000/api/learner";

function Login() {
  const [learnerId, setLearnerId] = useState(
    localStorage.getItem("rememberedLearnerId") || ""
  );

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [rememberMe, setRememberMe] = useState(
    Boolean(localStorage.getItem("rememberedLearnerId"))
  );

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    const enteredLearnerId = learnerId.trim().toUpperCase();

    if (!enteredLearnerId || !password) {
      setError("Please enter your Learner ID and password.");
      return;
    }

    setLoading(true);

    try {
      // Step 1: Authenticate learner with Flask backend
      const loginResponse = await axios.post(
        `${API_URL}/login`,
        {
          learner_id: enteredLearnerId,
          password: password,
        }
      );

      const token = loginResponse.data.token;

      if (!token) {
        throw new Error("Authentication token was not received.");
      }

      // Step 2: Store JWT for this browser session
      sessionStorage.setItem("token", token);

      // Step 3: Fetch actual learner profile
      const profileResponse = await axios.get(
        `${API_URL}/profile`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      // Step 4: Store actual learner details
      sessionStorage.setItem(
        "user",
        JSON.stringify(profileResponse.data)
      );

      // Step 5: Remember only the Learner ID if selected
      if (rememberMe) {
        localStorage.setItem(
          "rememberedLearnerId",
          enteredLearnerId
        );
      } else {
        localStorage.removeItem("rememberedLearnerId");
      }

      // Step 6: Navigate to learner dashboard
      window.location.href = "/dashboard";

    } catch (err) {
      // Clear incomplete login information
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("user");

      if (err.response) {
        setError(
          err.response.data.message ||
          "Login failed. Please check your credentials."
        );
      } else if (err.message === "Network Error") {
        setError(
          "Unable to connect to the server. Please make sure the backend is running."
        );
      } else {
        setError(
          err.message || "Something went wrong. Please try again."
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">

      {/* Left Section */}
      <div className="login-left">
        <div className="login-brand">
          <div className="brand-logo">A</div>
          <div>
            <h1>AttendEase</h1>
            <p>Smart Attendance Management</p>
          </div>
        </div>

        <div className="login-welcome">
          <span className="welcome-tag">LEARNER PORTAL</span>

          <h2>Your learning journey, made easier.</h2>

          <p>
            Stay updated with your attendance, manage leave
            applications, and keep track of your learning progress
            in one place.
          </p>

          <div className="login-features">
            <div>
              <span>✓</span>
              <p>Track your daily attendance</p>
            </div>

            <div>
              <span>✓</span>
              <p>View your monthly attendance</p>
            </div>

            <div>
              <span>✓</span>
              <p>Apply and manage leave requests</p>
            </div>
          </div>
        </div>

        <div className="login-left-footer">
          © 2026 AttendEase. All rights reserved.
        </div>
      </div>

      {/* Right Section */}
      <div className="login-right">
        <div className="login-card">

          <div className="login-icon">🎓</div>

          <h2>Welcome Back!</h2>

          <p className="login-subtitle">
            Sign in to continue to your learner account.
          </p>

          <form onSubmit={handleLogin}>

            {/* Learner ID */}
            <div className="login-input-group">
              <label htmlFor="learnerId">Learner ID</label>

              <div className="input-with-icon">
                <span>👤</span>

                <input
                  id="learnerId"
                  type="text"
                  placeholder="Enter your Learner ID"
                  value={learnerId}
                  onChange={(e) => {
                    setLearnerId(e.target.value);
                    setError("");
                  }}
                  autoComplete="username"
                  required
                />
              </div>
            </div>

            {/* Password */}
            <div className="login-input-group">
              <label htmlFor="password">Password</label>

              <div className="input-with-icon password-wrapper">
                <span>🔒</span>

                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError("");
                  }}
                  autoComplete="current-password"
                  required
                />

                <button
                  type="button"
                  className="show-password"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={
                    showPassword ? "Hide password" : "Show password"
                  }
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {/* Login Options */}
            <div className="login-options">
              <label className="remember-option">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />

                <span>Remember me</span>
              </label>

              <button
                type="button"
                className="forgot-password"
                onClick={() => setShowHelp(!showHelp)}
              >
                Forgot password?
              </button>
            </div>

            {/* Forgot Password Help */}
            {showHelp && (
              <div className="login-help">
                <strong>Need help signing in?</strong>

                <p>
                  Please contact your trainer or system administrator
                  to reset your learner account password.
                </p>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="login-error">
                <span>⚠</span>
                {error}
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              className="login-button"
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="login-spinner"></span>
                  Signing in...
                </>
              ) : (
                <>
                  Sign In <span>→</span>
                </>
              )}
            </button>

          </form>

          <div className="login-security">
            <span>🔐</span>
            <p>Your learner account is protected.</p>
          </div>

          <div className="login-footer">
            AttendEase | Learner Portal
          </div>

        </div>
      </div>

    </div>
  );
}

export default Login;

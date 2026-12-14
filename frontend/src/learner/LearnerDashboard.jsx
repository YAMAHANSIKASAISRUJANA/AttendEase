
import React, { useEffect, useState } from "react";
import axios from "axios";
import "./learner.css";

import MyAttendance from "./MyAttendance";
import AttendanceCalendar from "./AttendanceCalendar";
import ApplyLeave from "./ApplyLeave";
import LeaveHistory from "./LeaveHistory";

const API_URL = "http://127.0.0.1:5000/api/learner";

const monthOptions = [
  { value: "2026-12", label: "December 2026" },
  { value: "2026-11", label: "November 2026" },
  { value: "2026-10", label: "October 2026" },
];

function LearnerDashboard() {
  const [activeTab, setActiveTab] = useState("Dashboard");
  const [selectedStat, setSelectedStat] = useState("Present Days");
  const [month, setMonth] = useState("2026-12");

  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const navigation = [
    { name: "Dashboard", icon: "🏠" },
    { name: "My Attendance", icon: "📋" },
    { name: "Attendance Calendar", icon: "🗓️" },
    { name: "Apply Leave", icon: "➕" },
    { name: "Leave History", icon: "📑" },
  ];

  // Fetch dashboard data from Flask API
  useEffect(() => {
    const fetchDashboard = async () => {
      const token = sessionStorage.getItem("token");

      if (!token) {
        window.location.href = "/login";
        return;
      }

      setLoading(true);
      setError("");

      try {
        const response = await axios.get(
          `${API_URL}/dashboard`,
          {
            params: { month },
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        setDashboardData(response.data);
      } catch (err) {
        if (err.response?.status === 401) {
          sessionStorage.removeItem("token");
          sessionStorage.removeItem("user");
          window.location.href = "/login";
          return;
        }

        setError(
          err.response?.data?.message ||
          "Unable to load dashboard data. Please try again."
        );
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();
  }, [month]);

  // Logout function
  const handleLogout = () => {
    const confirmLogout = window.confirm(
      "Are you sure you want to logout?"
    );

    if (confirmLogout) {
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("user");
      localStorage.removeItem("token");
      localStorage.removeItem("user");
      localStorage.removeItem("learner");

      window.location.href = "/login";
    }
  };

  const learner = dashboardData?.learner;
  const statistics = dashboardData?.statistics;

  const percentage = statistics?.attendance_percentage ?? 0;

  const stats = statistics
    ? [
        {
          title: "Working Days",
          value: statistics.working_days,
          icon: "📅",
        },
        {
          title: "Present Days",
          value: statistics.present,
          icon: "✅",
        },
        {
          title: "Absent Days",
          value: statistics.absent,
          icon: "❌",
        },
        {
          title: "Approved Leaves",
          value: statistics.approved_leave,
          icon: "📄",
        },
      ]
    : [];

  const renderContent = () => {
    if (activeTab === "My Attendance") {
      return <MyAttendance />;
    }

    if (activeTab === "Attendance Calendar") {
      return <AttendanceCalendar />;
    }

    if (activeTab === "Apply Leave") {
      return <ApplyLeave />;
    }

    if (activeTab === "Leave History") {
      return <LeaveHistory />;
    }

    if (activeTab === "Dashboard") {
      if (loading) {
        return <div className="coming-soon">Loading your dashboard...</div>;
      }

      if (error) {
        return (
          <div className="coming-soon">
            <h2>Unable to load dashboard</h2>
            <p>{error}</p>
          </div>
        );
      }

      if (!dashboardData) {
        return <div className="coming-soon">No dashboard data available.</div>;
      }

      return (
        <>
          <div className="welcome-banner">
            <div>
              <h1>Welcome back, {learner.name}!</h1>
              <p>Here is your attendance overview.</p>
            </div>
            <span className="welcome-icon">👋</span>
          </div>

          <div className="profile-card">
            <h2>My Profile</h2>
            <div className="profile-grid">
              <p><strong>Name:</strong> {learner.name}</p>
              <p><strong>Learner ID:</strong> {learner.learner_id}</p>
              <p><strong>Batch:</strong> {learner.batch}</p>
              <p><strong>Course:</strong> {learner.course}</p>
            </div>
          </div>

          <div className="section-heading">
            <h2>Attendance Overview</h2>

            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            >
              {monthOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="attendance-cards">
            {stats.map((stat) => (
              <button
                className={`attendance-card ${
                  selectedStat === stat.title ? "selected" : ""
                }`}
                key={stat.title}
                onClick={() => setSelectedStat(stat.title)}
              >
                <span className="stat-icon">{stat.icon}</span>
                <h3>{stat.title}</h3>
                <p>{stat.value}</p>
              </button>
            ))}
          </div>

          <div className="selected-detail">
            <h3>{selectedStat}</h3>
            <p>
              {selectedStat === "Present Days"
                ? `You have attended ${statistics.present} days.`
                : selectedStat === "Absent Days"
                ? `You have been absent for ${statistics.absent} days.`
                : selectedStat === "Approved Leaves"
                ? `You have ${statistics.approved_leave} approved leave days.`
                : `There are ${statistics.working_days} working days.`}
            </p>
          </div>

          <div className="percentage-section">
            <h2>Attendance Percentage</h2>
            <h3>{percentage.toFixed(2)}%</h3>

            <div className="progress-bar">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.min(percentage, 100)}%`,
                }}
              ></div>
            </div>

            <p>
              Attendance for{" "}
              {monthOptions.find((option) => option.value === month)?.label || month}
            </p>
          </div>
        </>
      );
    }

    return (
      <div className="coming-soon">
        <h2>{activeTab}</h2>
        <p>This section will be implemented next.</p>
      </div>
    );
  };

  const displayName = learner?.name || "Learner";

  return (
    <div className="learner-layout">
      {/* Sidebar */}
      <aside className="sidebar">
        <h2 className="logo">AttendEase</h2>

        <p className="sidebar-label">LEARNER MENU</p>

        {navigation.map((item) => (
          <button
            key={item.name}
            className={`nav-item ${
              activeTab === item.name ? "active" : ""
            }`}
            onClick={() => setActiveTab(item.name)}
          >
            <span>{item.icon}</span>
            {item.name}
          </button>
        ))}

        {/* Sidebar Footer */}
        <div className="sidebar-footer">
          <div className="avatar">
            {displayName.charAt(0).toUpperCase()}
          </div>

          <div className="sidebar-user">
            <strong>{displayName}</strong>
            <small>Learner</small>
          </div>

          <button
            className="logout-btn"
            onClick={handleLogout}
            title="Logout"
          >
            <span>↪</span>
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        <header className="topbar">
          <div>
            <h2>{activeTab}</h2>
            <p>AttendEase / {activeTab}</p>
          </div>

          <div className="user-info">
            <span>🔔</span>
            <span className="avatar small">
              {displayName.charAt(0).toUpperCase()}
            </span>
            <strong>{displayName}</strong>
          </div>
        </header>

        <section className="page-content">
          {renderContent()}
        </section>
      </main>
    </div>
  );
}

export default LearnerDashboard;

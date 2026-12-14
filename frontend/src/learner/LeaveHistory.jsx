
import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";

const API_URL =
  import.meta.env.VITE_API_URL ||
  "http://127.0.0.1:5000/api/learner";

function LeaveHistory() {
  const [applications, setApplications] = useState([]);
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [selectedApplication, setSelectedApplication] = useState(null);
  const [cancelId, setCancelId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const getHeaders = () => ({
    Authorization: `Bearer ${sessionStorage.getItem("token")}`,
  });

  // Fetch applications from MySQL through Flask
  const fetchApplications = async () => {
    setLoading(true);
    setError("");

    try {
      const response = await axios.get(`${API_URL}/leave`, {
        headers: getHeaders(),
      });

      setApplications(response.data.applications || []);
    } catch (err) {
      console.error("Leave history error:", err.response?.data || err);
      setError(
        err.response?.data?.message ||
        "Unable to load leave history. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, []);

  // Summary counts
  const summary = [
    {
      title: "Total Applications",
      status: "All",
      icon: "📋",
      count: applications.length,
    },
    {
      title: "Pending",
      status: "Pending",
      icon: "⏳",
      count: applications.filter((a) => a.status === "Pending").length,
    },
    {
      title: "Approved",
      status: "Approved",
      icon: "✅",
      count: applications.filter((a) => a.status === "Approved").length,
    },
    {
      title: "Rejected",
      status: "Rejected",
      icon: "❌",
      count: applications.filter((a) => a.status === "Rejected").length,
    },
  ];

  // Filter and search
  const filteredApplications = useMemo(() => {
    return applications.filter((application) => {
      const matchesFilter =
        filter === "All" || application.status === filter;

      const searchText = search.toLowerCase();

      const matchesSearch = [
        application.leaveType,
        application.startDate,
        application.endDate,
        application.reason,
        application.status,
      ].some((value) =>
        String(value || "").toLowerCase().includes(searchText)
      );

      return matchesFilter && matchesSearch;
    });
  }, [applications, filter, search]);

  // Cancel pending application through backend
  const confirmCancellation = async () => {
    if (!cancelId) return;

    setError("");
    setMessage("");

    try {
      await axios.put(
        `${API_URL}/leave/${cancelId}/cancel`,
        {},
        { headers: getHeaders() }
      );

      setCancelId(null);
      setMessage("Leave application cancelled successfully.");
      await fetchApplications();
    } catch (err) {
      console.error("Cancellation error:", err.response?.data || err);
      setError(
        err.response?.data?.message ||
        "Unable to cancel this application."
      );
    }
  };

  return (
    <div className="leave-history-page">

      <div className="history-header">
        <div>
          <h2>Leave History</h2>
          <p>View and manage your leave applications.</p>
        </div>

        <div className="history-total">
          {applications.length} Applications
        </div>
      </div>

      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}

      <div className="leave-summary">
        {summary.map((item) => (
          <div
            className={`leave-summary-card ${
              filter === item.status ? "active-summary" : ""
            }`}
            key={item.status}
            onClick={() => setFilter(item.status)}
            style={{ cursor: "pointer" }}
          >
            <div className="summary-icon">{item.icon}</div>
            <div>
              <h3>{item.count}</h3>
              <p>{item.title}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="history-toolbar">
        <div className="history-search">
          <span>🔍</span>
          <input
            type="text"
            placeholder="Search by reason, date or leave type..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="All">All Applications</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      <div className="history-list">
        <div className="history-list-heading">
          <h3>Application Records</h3>
          <span>{filteredApplications.length} result(s)</span>
        </div>

        {loading ? (
          <p>Loading leave applications...</p>
        ) : filteredApplications.length > 0 ? (
          filteredApplications.map((application) => (
            <div
              className="leave-application-card"
              key={application.id}
            >
              <div className="application-main">
                <div className="application-icon">📋</div>

                <div className="application-info">
                  <h3>{application.leaveType} Leave</h3>

                  <p>
                    {application.startDate}
                    {application.endDate !== application.startDate
                      ? ` to ${application.endDate}`
                      : ""}
                  </p>

                  <p className="application-reason">
                    Reason: {application.reason}
                  </p>

                  {application.documentName && (
                    <p>Document: {application.documentName}</p>
                  )}

                  <p>
                    Applied:{" "}
                    {application.appliedAt
                      ? new Date(application.appliedAt).toLocaleString()
                      : "N/A"}
                  </p>
                </div>
              </div>

              <div className="application-actions">
                <span
                  className={`leave-status ${String(
                    application.status
                  ).toLowerCase()}`}
                >
                  {application.status}
                </span>

                <button
                  className="view-details-btn"
                  onClick={() => setSelectedApplication(application)}
                >
                  View Details
                </button>

                {application.status === "Pending" && (
                  <button
                    className="cancel-leave-btn"
                    onClick={() => setCancelId(application.id)}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="history-empty">
            <h3>No applications found</h3>
            <p>Your leave applications will appear here.</p>
          </div>
        )}
      </div>

      {selectedApplication && (
        <div className="history-modal-overlay">
          <div className="history-modal">
            <div className="modal-header">
              <h2>Leave Application Details</h2>
              <button
                className="modal-close"
                onClick={() => setSelectedApplication(null)}
              >
                ×
              </button>
            </div>

            <div className="modal-details">
              <p>
                <strong>Leave Type:</strong>{" "}
                {selectedApplication.leaveType}
              </p>
              <p>
                <strong>Start Date:</strong>{" "}
                {selectedApplication.startDate}
              </p>
              <p>
                <strong>End Date:</strong>{" "}
                {selectedApplication.endDate}
              </p>
              <p>
                <strong>Reason:</strong>{" "}
                {selectedApplication.reason}
              </p>
              <p>
                <strong>Status:</strong>{" "}
                {selectedApplication.status}
              </p>
              <p>
                <strong>Document:</strong>{" "}
                {selectedApplication.documentName || "No document"}
              </p>
            </div>

            <button
              className="modal-done-btn"
              onClick={() => setSelectedApplication(null)}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {cancelId !== null && (
        <div className="history-modal-overlay">
          <div className="confirmation-modal">
            <div className="confirm-icon">⚠️</div>
            <h2>Cancel Leave Application?</h2>
            <p>
              Are you sure you want to cancel this pending
              leave application? This action will update its status.
            </p>

            <div className="confirm-actions">
              <button
                className="keep-application-btn"
                onClick={() => setCancelId(null)}
              >
                Keep Application
              </button>

              <button
                className="confirm-cancel-btn"
                onClick={confirmCancellation}
              >
                Yes, Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default LeaveHistory;


import React, { useState } from "react";
import axios from "axios";

const API_URL =
  import.meta.env.VITE_API_URL ||
  "http://127.0.0.1:5000/api/learner";

function ApplyLeave() {
  const [leaveType, setLeaveType] = useState("Full Day");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [document, setDocument] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");

    if (!startDate || !endDate || !reason.trim()) {
      setMessage("Please fill in all required fields.");
      return;
    }

    if (endDate < startDate) {
      setMessage("End date cannot be earlier than start date.");
      return;
    }

    if (leaveType === "Half Day" && startDate !== endDate) {
      setMessage("Half Day leave must have the same start and end date.");
      return;
    }

    if (startDate < new Date().toLocaleDateString("en-CA")) {
      setMessage("Past dates cannot be selected.");
      return;
    }

    if (document) {
      const allowedTypes = [
        "application/pdf",
        "image/jpeg",
        "image/png",
      ];

      if (!allowedTypes.includes(document.type)) {
        setMessage("Only PDF, JPG, JPEG and PNG files are allowed.");
        return;
      }

      if (document.size > 5 * 1024 * 1024) {
        setMessage("Document size must not exceed 5 MB.");
        return;
      }
    }

    const formData = new FormData();
    formData.append("leave_type", leaveType);
    formData.append("start_date", startDate);
    formData.append("end_date", endDate);
    formData.append("reason", reason.trim());

    if (document) {
      formData.append("document", document);
    }

    try {
      setLoading(true);

      const token = sessionStorage.getItem("token");

      if (!token) {
        setMessage("Session expired. Please log in again.");
        return;
      }

      const response = await axios.post(
        `${API_URL}/leave`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      setMessage(
        response.data.message ||
        "Leave application submitted successfully!"
      );

      setLeaveType("Full Day");
      setStartDate("");
      setEndDate("");
      setReason("");
      setDocument(null);

      e.target.reset();

    } catch (error) {
      console.error("Leave application error:", error);

      setMessage(
        error.response?.data?.message ||
        "Unable to submit leave application. Please try again."
      );

    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="leave-page">
      <h2>Apply for Leave</h2>
      <p>Submit your leave application below.</p>

      <form className="leave-form" onSubmit={handleSubmit}>

        <div className="form-group">
          <label>Leave Type</label>
          <select
            value={leaveType}
            onChange={(e) => {
              const value = e.target.value;
              setLeaveType(value);

              if (value === "Half Day" && startDate) {
                setEndDate(startDate);
              }
            }}
          >
            <option>Full Day</option>
            <option>Half Day</option>
          </select>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>Start Date</label>
            <input
              type="date"
              value={startDate}
              min={new Date().toLocaleDateString("en-CA")}
              onChange={(e) => {
                setStartDate(e.target.value);

                if (leaveType === "Half Day") {
                  setEndDate(e.target.value);
                }
              }}
              required
            />
          </div>

          <div className="form-group">
            <label>End Date</label>
            <input
              type="date"
              value={endDate}
              min={startDate || new Date().toLocaleDateString("en-CA")}
              disabled={leaveType === "Half Day"}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="form-group">
          <label>Reason for Leave</label>
          <textarea
            rows="4"
            placeholder="Enter your reason for leave..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label>Supporting Document (Optional)</label>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={(e) =>
              setDocument(e.target.files[0] || null)
            }
          />
          <small>Allowed formats: PDF, JPG, JPEG and PNG. Maximum 5 MB.</small>
        </div>

        <button
          type="submit"
          className="submit-leave-btn"
          disabled={loading}
        >
          {loading ? "Submitting..." : "Submit Application"}
        </button>

        {message && (
          <p className="leave-message" role="status">
            {message}
          </p>
        )}

      </form>
    </div>
  );
}

export default ApplyLeave;

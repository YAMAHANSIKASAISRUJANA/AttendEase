
import React, { useEffect, useState } from "react";
import axios from "axios";

const API_URL =
  import.meta.env.VITE_API_URL ||
  "http://127.0.0.1:5000/api/learner";
function MyAttendance() {
  const [filter, setFilter] = useState("All");
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const fetchAttendance = async () => {
      const token = sessionStorage.getItem("token");

      if (!token) {
        window.location.href = "/login";
        return;
      }

      try {
        const response = await axios.get(`${API_URL}/attendance`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        setAttendanceRecords(
          (response.data.attendance || []).map((record) => ({
            date: record.date,
            checkIn: record.check_in,
            checkOut: record.check_out,
            status: record.status,
          }))
        );
      } catch (err) {
        if (err.response?.status === 401) {
          sessionStorage.removeItem("token");
          sessionStorage.removeItem("user");
          window.location.href = "/login";
          return;
        }

        setError(
          err.response?.data?.message ||
          "Unable to load attendance records. Please try again."
        );
      } finally {
        setLoading(false);
      }
    };

    fetchAttendance();
  }, []);

  const filteredRecords =
    filter === "All"
      ? attendanceRecords
      : attendanceRecords.filter((record) => record.status === filter);

  const getStatusStyle = (status) => {
    const styles = {
      Present: { background: "#dcfce7", color: "#166534" },
      Absent: { background: "#fee2e2", color: "#991b1b" },
      Late: { background: "#fef3c7", color: "#92400e" },
      "Approved Leave": { background: "#dbeafe", color: "#1e40af" },
    };

    return styles[status] || {};
  };

  return (
    <div className="attendance-page">
      <h2>My Attendance</h2>
      <p>View your daily attendance records.</p>

      <div className="attendance-filter">
        <label htmlFor="attendance-filter">Filter by status: </label>
        <select
          id="attendance-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option>All</option>
          <option>Present</option>
          <option>Absent</option>
          <option>Late</option>
          <option>Approved Leave</option>
        </select>
      </div>

      {loading ? (
        <p>Loading attendance records...</p>
      ) : error ? (
        <p style={{ color: "#dc2626" }}>{error}</p>
      ) : (
        <div className="attendance-table-container">
          <table className="attendance-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Check-in</th>
                <th>Check-out</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {filteredRecords.length > 0 ? (
                filteredRecords.map((record) => (
                  <tr key={record.date}>
                    <td>{record.date}</td>
                    <td>{record.checkIn}</td>
                    <td>{record.checkOut}</td>
                    <td>
                      <span
                        className="attendance-status"
                        style={getStatusStyle(record.status)}
                      >
                        {record.status}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="4">No attendance records found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default MyAttendance;

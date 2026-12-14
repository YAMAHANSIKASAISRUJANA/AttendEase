
import React, { useEffect, useState } from "react";
import axios from "axios";

const API_URL =
  import.meta.env.VITE_API_URL ||
  "http://127.0.0.1:5000/api/learner";

function AttendanceCalendar() {
  const [month, setMonth] = useState("2026-12");
  const [attendanceData, setAttendanceData] = useState({});
  const [holidayData, setHolidayData] = useState({});
  const [selectedDate, setSelectedDate] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Fetch attendance and holidays from MySQL
  useEffect(() => {
    const fetchCalendar = async () => {
      setLoading(true);
      setError("");

      try {
        const token = sessionStorage.getItem("token");

        const response = await axios.get(
          `${API_URL}/calendar?month=${month}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const attendanceMap = {};
        const holidaysMap = {};

        (response.data.attendance || []).forEach((record) => {
          attendanceMap[record.date] = record.status;
        });

        (response.data.holidays || []).forEach((holiday) => {
          holidaysMap[holiday.date] = holiday.name;
        });

        setAttendanceData(attendanceMap);
        setHolidayData(holidaysMap);
      } catch (err) {
        console.error(
          "Calendar error:",
          err.response?.data || err
        );

        setError(
          err.response?.data?.message ||
          "Unable to load attendance calendar."
        );

        setAttendanceData({});
        setHolidayData({});
      } finally {
        setLoading(false);
      }
    };

    fetchCalendar();
  }, [month]);

  const [year, monthNumber] = month.split("-").map(Number);

  const daysInMonth = new Date(
    year,
    monthNumber,
    0
  ).getDate();

  const firstDay = new Date(
    year,
    monthNumber - 1,
    1
  ).getDay();

  const monthName = new Date(
    year,
    monthNumber - 1,
    1
  ).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });

  const getDateKey = (day) =>
    `${month}-${String(day).padStart(2, "0")}`;

  const getStatus = (day) => {
    const dateKey = getDateKey(day);

    if (holidayData[dateKey]) {
      return "Holiday";
    }

    return attendanceData[dateKey] || "Not Marked";
  };

  const statusClass = (status) => {
    switch (status) {
      case "Present":
        return "present";
      case "Absent":
        return "absent";
      case "Late":
        return "late";
      case "Approved Leave":
        return "approved-leave";
      case "Holiday":
        return "holiday";
      default:
        return "not-marked";
    }
  };

  const selectedStatus = selectedDate
    ? getStatus(selectedDate)
    : null;

  const selectedHoliday = selectedDate
    ? holidayData[getDateKey(selectedDate)]
    : null;

  return (
    <div className="calendar-page">
      <div className="calendar-heading">
        <div>
          <h2>Attendance Calendar</h2>
          <p>View your monthly attendance details.</p>
        </div>

        <input
          type="month"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setSelectedDate(null);
          }}
        />
      </div>

      <h3 className="calendar-month">{monthName}</h3>

      {loading && <p>Loading attendance calendar...</p>}

      {error && (
        <p role="alert" style={{ color: "red" }}>
          {error}
        </p>
      )}

      {!loading && !error && (
        <>
          <div className="calendar-grid">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
              (day) => (
                <div className="calendar-weekday" key={day}>
                  {day}
                </div>
              )
            )}

            {Array.from({ length: firstDay }).map((_, index) => (
              <div
                className="calendar-empty"
                key={`empty-${index}`}
              />
            ))}

            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const status = getStatus(day);

              return (
                <button
                  key={day}
                  type="button"
                  className={`calendar-day ${statusClass(status)} ${
                    selectedDate === day ? "selected-day" : ""
                  }`}
                  onClick={() => setSelectedDate(day)}
                >
                  <span>{day}</span>
                  <small>{status}</small>
                </button>
              );
            })}
          </div>

          <div className="calendar-legend">
            {[
              ["present", "Present"],
              ["absent", "Absent"],
              ["late", "Late"],
              ["approved-leave", "Approved Leave"],
              ["holiday", "Holiday"],
              ["not-marked", "Not Marked"],
            ].map(([className, label]) => (
              <div className="legend-item" key={label}>
                <span className={`legend-color ${className}`} />
                {label}
              </div>
            ))}
          </div>

          {selectedDate && (
            <div className="calendar-detail">
              <h3>Attendance Details</h3>

              <p>
                Date: {String(selectedDate).padStart(2, "0")}/
                {String(monthNumber).padStart(2, "0")}/{year}
              </p>

              <p>
                Status: <strong>{selectedStatus}</strong>
              </p>

              {selectedHoliday && (
                <p>
                  Holiday: <strong>{selectedHoliday}</strong>
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default AttendanceCalendar;

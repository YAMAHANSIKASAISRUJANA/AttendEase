import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, CalendarDays, Loader2 } from "lucide-react";
import LearnerLayout from "./LearnerLayout";
import {
  clearLearnerSession,
  fetchLearnerCalendar,
  fetchLearnerProfile,
} from "./services/learnerApi";

function getCurrentYearMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function statusMeta(status) {
  switch (String(status || "").toUpperCase()) {
    case "PRESENT":
      return { label: "Present", cls: "st-present" };
    case "ABSENT":
      return { label: "Absent", cls: "st-absent" };
    case "LATE":
      return { label: "Late", cls: "st-late" };
    case "ON_LEAVE":
      return { label: "Leave", cls: "st-leave" };
    case "HOLIDAY":
      return { label: "Holiday", cls: "st-holiday" };
    default:
      return { label: "—", cls: "st-unmarked" };
  }
}

function LearnerCalendar() {
  const navigate = useNavigate();
  const [month, setMonth] = useState(() => getCurrentYearMonth());
  const [batchId, setBatchId] = useState("");
  const [profile, setProfile] = useState(null);
  const [calendarData, setCalendarData] = useState({
    attendance: [],
    holidays: [],
  });
  const [selectedDay, setSelectedDay] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let isMounted = true;
    fetchLearnerProfile()
      .then((res) => {
        if (isMounted) setProfile(res?.learner || null);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    const params = { month };
    if (batchId) params.batch_id = batchId;

    fetchLearnerCalendar(params)
      .then((res) => {
        if (!isMounted) return;
        setCalendarData({
          attendance: Array.isArray(res?.attendance) ? res.attendance : [],
          holidays: Array.isArray(res?.holidays) ? res.holidays : [],
        });
        setError("");
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.mustChangePassword) {
          navigate("/learner/change-password", { replace: true });
          return;
        }
        if (err?.status === 401 || err?.status === 403) {
          clearLearnerSession();
          navigate("/learner/login", { replace: true });
          return;
        }
        setError(err?.message || "Unable to load attendance calendar.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [batchId, month, navigate]);

  const attendanceMap = useMemo(() => {
    const map = {};
    for (const rec of calendarData.attendance) {
      map[rec.date] = rec;
    }
    return map;
  }, [calendarData.attendance]);

  const holidayMap = useMemo(() => {
    const map = {};
    for (const h of calendarData.holidays) {
      map[h.date] = h;
    }
    return map;
  }, [calendarData.holidays]);

  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay();
  const monthTitle = new Date(year, monthNumber - 1, 1).toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric" }
  );

  const enrollments = Array.isArray(profile?.enrollments)
    ? profile.enrollments
    : [];

  const selectedDateIso = selectedDay
    ? `${month}-${String(selectedDay).padStart(2, "0")}`
    : null;
  const selectedHoliday = selectedDateIso ? holidayMap[selectedDateIso] : null;
  const selectedAttendance = selectedDateIso
    ? attendanceMap[selectedDateIso]
    : null;

  return (
    <LearnerLayout
      title="Attendance Calendar"
      subtitle="Monthly visual view of attendance marks & academy holidays"
      learnerProfile={profile}
    >
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Monthly Grid</span>
          <h2>{monthTitle}</h2>
          <p>
            Click any date tile to inspect your recorded attendance status,
            arrival time, or academy holiday details.
          </p>
        </div>

        <div className="attendance-action-bar">
          {enrollments.length > 1 && (
            <select
              aria-label="Filter by batch"
              className="filter-select"
              value={batchId}
              onChange={(e) => {
                setLoading(true);
                setBatchId(e.target.value);
                setSelectedDay(null);
              }}
            >
              <option value="">All Enrolled Batches</option>
              {enrollments.map((en) => (
                <option key={en.batch_id} value={en.batch_id}>
                  {en.phase_name} — {en.batch_name}
                </option>
              ))}
            </select>
          )}
          <input
            aria-label="Select month"
            type="month"
            className="date-input"
            value={month}
            onChange={(e) => {
              if (!e.target.value) return;
              setLoading(true);
              setMonth(e.target.value);
              setSelectedDay(null);
            }}
          />
        </div>
      </section>

      {error && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Calendar Error</strong>
              <p>{error}</p>
            </div>
          </div>
        </div>
      )}

      <section className="panel-card">
        {loading ? (
          <div className="panel-loading">
            <Loader2 size={20} className="spin-icon" />
            <span>Loading {monthTitle}...</span>
          </div>
        ) : (
          <>
            <div className="learner-cal-weekdays">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div className="learner-cal-weekday" key={d}>
                  {d}
                </div>
              ))}
            </div>

            <div className="learner-cal-grid">
              {Array.from({ length: firstWeekday }).map((_, idx) => (
                <div className="learner-cal-empty" key={`empty-${idx}`} />
              ))}

              {Array.from({ length: daysInMonth }, (_, idx) => {
                const day = idx + 1;
                const iso = `${month}-${String(day).padStart(2, "0")}`;
                const h = holidayMap[iso];
                const att = attendanceMap[iso];
                const status = h ? "HOLIDAY" : att?.status || "UNMARKED";
                const meta = statusMeta(status);

                return (
                  <button
                    key={day}
                    type="button"
                    className={`learner-cal-day ${meta.cls} ${
                      selectedDay === day ? "is-selected" : ""
                    }`}
                    onClick={() => setSelectedDay(day)}
                  >
                    <span className="learner-cal-num">{day}</span>
                    <span className="learner-cal-tag">{meta.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="learner-cal-legend">
              {[
                ["present", "Present"],
                ["absent", "Absent"],
                ["late", "Late"],
                ["leave", "Approved Leave"],
                ["holiday", "Holiday"],
                ["unmarked", "Not Marked"],
              ].map(([cls, label]) => (
                <span className="learner-cal-legend-item" key={label}>
                  <span className={`learner-cal-swatch ${cls}`} />
                  {label}
                </span>
              ))}
            </div>
          </>
        )}
      </section>

      {selectedDateIso && (
        <section className="panel-card">
          <div className="panel-header">
            <div>
              <h3>
                <CalendarDays
                  size={17}
                  style={{ verticalAlign: "middle", marginRight: 6 }}
                />
                Details for {selectedDateIso}
              </h3>
            </div>
          </div>

          <div className="confirm-details-box">
            <div className="confirm-detail-row">
              <span>Status</span>
              <strong>
                {selectedHoliday
                  ? `HOLIDAY (${selectedHoliday.name})`
                  : selectedAttendance?.status || "Not Marked"}
              </strong>
            </div>
            {selectedAttendance?.batch_name && (
              <div className="confirm-detail-row">
                <span>Batch</span>
                <strong>
                  {selectedAttendance.phase_name} —{" "}
                  {selectedAttendance.batch_name}
                </strong>
              </div>
            )}
            {selectedAttendance?.arrival_time && (
              <div className="confirm-detail-row">
                <span>Arrival Time</span>
                <strong>{selectedAttendance.arrival_time}</strong>
              </div>
            )}
            {(selectedAttendance?.absence_reason ||
              selectedHoliday?.description) && (
              <div className="confirm-detail-row stack">
                <span>Notes</span>
                <p>
                  {selectedAttendance?.absence_reason ||
                    selectedHoliday?.description}
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </LearnerLayout>
  );
}

export default LearnerCalendar;

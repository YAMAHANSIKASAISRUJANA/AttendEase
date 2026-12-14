# Calibo AttendEase — Shared Database Architecture (`attendease_db`)

This directory defines the shared MySQL schema for **Calibo AttendEase**, designed for compatibility across all six team modules:
- **Member 1**: Authentication & JWT RBAC (`roles`, `users`)
- **Member 2**: Trainer Dashboard & Attendance Management (`trainers`, `batches`, `trainer_batches`, `learners`, `attendance`, `attendance_audit_logs`, `consecutive_absence_alerts`, read access to `holidays` & `leave_applications`)
- **Member 3**: Learner Portal (`learners`, `attendance`, `leave_applications`, `holidays`)
- **Member 4**: Leave Management (`leave_applications`, including official Ravi Kanth Sir permission recording)
- **Member 5**: Admin Management & Reports (`users`, `roles`, `batches`, `trainers`, `trainer_batches`, `learners`, `holidays`, `attendance`, `attendance_audit_logs`, `consecutive_absence_alerts`, `discipline_records`)
- **Member 6**: Shared Backend & Database Integration

---

## Entity-Relationship Overview

```text
roles (1) ──────< users (1) ────── (1) trainers (1) ──────< trainer_batches >────── (1) batches
                    │                                                                    │
                    └────── (1) learners (M) >───────────────────────────────────────────┤
                                  │                                                      │
                                  ├── (1) ──────< leave_applications (M) >───────────────┤
                                  │                     │ (optional FK)                  │
                                  ├── (1) ──────< attendance (M) >───────────────────────┤
                                  │                 ├── < attendance_audit_logs (M)      │
                                  │                 └── < discipline_records (M)         │
                                  │                                                      │
                                  └── (1) ──────< consecutive_absence_alerts (M) >───────┘
                                                        └── < discipline_records (M)

holidays ──> optional FK to batches (NULL = academy-wide holiday)
```

---

## Tables & Relationships

### Existing Core Tables (Preserved)

1. **`roles`**: Defines RBAC role names (`admin`, `trainer`, `learner`). `UNIQUE (name)`.
2. **`users`**: Shared authentication and identity table (`role_id` → `roles.id`, `UNIQUE (email)`). Stores `password_hash` only (never plain-text passwords).
3. **`trainers`**: Trainer profile metadata linked 1-to-1 with `users` (`UNIQUE (user_id)`, `UNIQUE (employee_code)`).
4. **`batches`**: Training cohorts managed by Admin (`UNIQUE (batch_code)`, `CHECK (end_date >= start_date)`).
5. **`trainer_batches`**: Many-to-many assignment table mapping trainers to batches (`UNIQUE (trainer_id, batch_id)`), with an `is_active` flag.
6. **`learners`**: Learner profile linked 1-to-1 with `users` and enrolled in a `batch` (`UNIQUE (user_id)`, `UNIQUE (student_code)`). Includes optional `guardian_name` and `guardian_phone` fields for manual parent follow-up.
7. **`holidays`**: Academy-wide non-working days (`UNIQUE (holiday_date)`).
8. **`leave_applications`**: Learner leave requests owned by Member 4 (Leave Management) and read-only for Member 2 (Trainer).
   - Student submissions default to `leave_status = 'PENDING'`; admin review stores `reviewed_by`, `reviewed_at`, and `reviewer_remarks`.
   - **Official Leave Permission Policy**: Officially communicated approvals (e.g., approved by **Ravi Kanth Sir**) are stored separately in `official_leave_permissions`, including `approved_by_name`, `reason`, `approval_reference`, and `recorded_by`.
9. **`attendance`**: Daily attendance per learner, batch, and date.
   - `UNIQUE (learner_id, batch_id, attendance_date)` prevents duplicate attendance records.
   - `attendance_status`: `PRESENT`, `ABSENT`, `LATE`, or `ON_LEAVE`.
   - **Leave Protection**: Trainer routes block corrections when an approved learner leave or official permission covers the attendance date. Approval creates `ON_LEAVE` records only for scheduled/completed batch sessions outside academy holidays, using an active trainer assignment. Existing non-`ON_LEAVE` attendance blocks approval rather than being overwritten. These protections use the leave tables; the current `attendance` schema has no leave foreign-key or lock-flag columns.
   - **Daily Absence Monitoring**: `absence_reason`, `absence_reason_status` (`Unverified`, `Valid`, `Invalid`), `reason_recorded_by`, `reason_recorded_at`.
   - **Punctuality Monitoring**: `late_minutes` and `punctuality_remarks` capture lateness metrics for performance evaluation and Reports.
10. **`attendance_audit_logs`**: Immutable correction audit trail (`attendance_id`, `learner_id`, `batch_id`, `previous_status`, `new_status`, `correction_reason`, `corrected_by_user_id`, `corrected_by_trainer_id`, `corrected_at`).

### Newly Added Policy Tables

11. **`consecutive_absence_alerts`**:
    - Tracks learners absent for more than 2 consecutive days (`CHECK (consecutive_absent_days >= 3)`).
    - `UNIQUE (learner_id, batch_id, streak_start_date)` prevents duplicate alerts for the same streak.
    - Stores manual parent-contact follow-up records (`alert_status`, `parent_contacted`, `contact_method`, `contacted_by_user_id`, `contacted_at`, `follow_up_notes`). **No automated parent messaging is performed.**
12. **`discipline_records`**:
    - Maintains structured attendance and discipline incidents (`Consecutive Absence`, `Repeated Late Arrival`, `Unexcused Absence`, `Conduct`, `Other`) with `severity` (`Low`, `Medium`, `High`), `status`, `summary`, `action_taken`, `recorded_by_user_id`, and `resolved_by_user_id`.
    - Optionally links to `attendance_id` and `alert_id` without duplicating attendance/alert data, feeding Member 5's Reports & Analytics module.

---

## Updated API Requirements

### Member 2 (Trainer & Attendance Management)
- `GET /api/trainer/dashboard` — Trainer-scoped summary, analytics, batches, recent activity, pending leaves.
- `GET /api/trainer/batches` — Batches assigned to authenticated trainer (`trainer_batches`).
- `GET /api/trainer/batches/:batchId/students` — Students in an assigned batch.
- `POST /api/attendance` — Submit daily attendance (supports `late_minutes`, `punctuality_remarks`, `absence_reason`, `absence_reason_status`; blocks duplicates, holidays, and overwriting approved `On Leave` rows).
- `GET /api/attendance/history` — Read-only attendance history with filters.
- `POST /api/attendance/correct` — Authorized attendance correction with `attendance_audit_logs` entry.
- `GET /api/trainer/leave-requests` — Read-only view of pending & approved leave applications for assigned batches.
- `GET /api/trainer/absences` — Daily absent learners and absence history for assigned batches.
- `PATCH /api/trainer/absences/:attendanceId/reason` — Record/validate absence reason.
- `GET /api/trainer/alerts/consecutive-absences` — View `> 2` consecutive absent day alerts for assigned batches.
- `PATCH /api/trainer/alerts/consecutive-absences/:alertId/follow-up` — Record manual parent-contact follow-up notes.
- `GET /api/trainer/punctuality` — Late arrival logs and punctuality metrics for assigned batches.

### Member 4 Leave Endpoints
- `PUT /api/admin/leave-requests/:leaveId/decision` *(Admin)* — Record the decision, reviewer, timestamp, and remarks. Approval and its session/holiday-aware `ON_LEAVE` attendance synchronization commit or roll back together.
- `POST /api/admin/official-leave-permissions` *(Admin)* — Record officially communicated permission (e.g., approved by Ravi Kanth Sir) and synchronize eligible attendance in the same transaction.

### Member 5 Coordinated Endpoints
- `GET /api/reports/discipline` & `GET /api/reports/punctuality` *(Member 5)* — Aggregate `discipline_records` and `attendance.late_minutes`.

---

## How to Run `schema.sql` in MySQL Workbench

1. Open **MySQL Workbench** and connect to your local MySQL 8.0+ server.
2. Go to **File → Open SQL Script...** and select `database/schema.sql`.
3. Click the **Execute** button to run the script after final design approval.
4. Refresh the **Schemas** sidebar and confirm `attendease_db` shows all 12 tables and the 3 seeded roles (`admin`, `trainer`, `learner`).
5. Copy `.env.example` to `.env` locally (never commit `.env`) and set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME=attendease_db`.

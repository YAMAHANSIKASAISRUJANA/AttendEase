
from datetime import date, datetime
import re

import mysql.connector
from flask import Blueprint, g, jsonify, request

from config.database import get_db_connection
from middleware.auth import trainer_required

VALID_ATTENDANCE_STATUSES = {"PRESENT", "ABSENT", "LATE", "ON_LEAVE"}
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MONTH_PATTERN = re.compile(r"^\d{4}-\d{2}$")
TIME_PATTERN = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$")


trainer_bp = Blueprint(
    "trainer_bp",
    __name__,
    url_prefix="/api/trainer"
)


# ============================================================
# HELPER FUNCTIONS
# ============================================================

def format_iso(value):
    """Convert date and datetime values into JSON-friendly strings."""
    if value is None:
        return None

    if hasattr(value, "isoformat"):
        return value.isoformat()

    return str(value)


def close_database(cursor, connection):
    """Safely close database cursor and connection."""
    if cursor is not None:
        try:
            cursor.close()
        except mysql.connector.Error:
            pass

    if connection is not None:
        try:
            if connection.is_connected():
                connection.close()
        except mysql.connector.Error:
            pass


def check_trainer_batch_access(cursor, trainer_id, batch_id):
    """
    Verify that the batch exists, is active, and is assigned
    to the authenticated trainer.

    Returns:
        (batch, None) when access is allowed.
        (None, (json_response, status_code)) otherwise.
    """

    cursor.execute(
        """
        SELECT
            b.batch_id,
            b.batch_name,
            b.start_date,
            b.end_date,
            b.is_active,
            p.phase_id,
            p.phase_name
        FROM batches b
        INNER JOIN phases p
            ON b.phase_id = p.phase_id
        WHERE b.batch_id = %s
        LIMIT 1
        """,
        (batch_id,)
    )

    batch = cursor.fetchone()

    if not batch:
        return None, (
            jsonify({"error": "Batch not found."}),
            404
        )

    if not batch["is_active"]:
        return None, (
            jsonify({"error": "This batch is currently inactive."}),
            403
        )

    cursor.execute(
        """
        SELECT assignment_id
        FROM trainer_batches
        WHERE trainer_id = %s
          AND batch_id = %s
          AND is_active = TRUE
        LIMIT 1
        """,
        (trainer_id, batch_id)
    )

    assignment = cursor.fetchone()

    if not assignment:
        return None, (
            jsonify({
                "error": "Forbidden. You are not assigned to this batch."
            }),
            403
        )

    return batch, None


# ============================================================
# 1. GET TRAINER ASSIGNED BATCHES
# GET /api/trainer/batches
# ============================================================

@trainer_bp.route("/batches", methods=["GET"])
@trainer_required
def get_trainer_batches():

    connection = get_db_connection()

    if not connection:
        return jsonify({
            "error": "Database connection unavailable."
        }), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                b.batch_id,
                b.batch_name,
                p.phase_id,
                p.phase_name,
                b.start_date,
                b.end_date,
                b.is_active,
                tb.assigned_at,
                u.full_name AS trainer_name,

                (
                    SELECT COUNT(*)
                    FROM learner_batches lb
                    WHERE lb.batch_id = b.batch_id
                      AND lb.status = 'ACTIVE'
                ) AS total_learners,

                (
                    SELECT COUNT(*)
                    FROM attendance a
                    WHERE a.batch_id = b.batch_id
                      AND a.attendance_date = CURDATE()
                ) AS marked_today_count,

                (
                    SELECT COUNT(*)
                    FROM attendance a
                    WHERE a.batch_id = b.batch_id
                      AND a.attendance_date = CURDATE()
                      AND a.attendance_status = 'PRESENT'
                ) AS present_today_count

            FROM trainer_batches tb

            INNER JOIN trainers t
                ON tb.trainer_id = t.trainer_id

            INNER JOIN users u
                ON t.user_id = u.user_id

            INNER JOIN batches b
                ON tb.batch_id = b.batch_id

            INNER JOIN phases p
                ON b.phase_id = p.phase_id

            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE

            ORDER BY
                p.phase_id ASC,
                b.batch_id ASC
            """,
            (g.trainer_id,)
        )

        rows = cursor.fetchall()

        batches = []

        for row in rows:

            total_learners = int(row["total_learners"] or 0)
            marked_today_count = int(row["marked_today_count"] or 0)
            present_today_count = int(row["present_today_count"] or 0)

            marked_today = marked_today_count > 0

            percentage = (
                round(
                    (present_today_count / total_learners) * 100,
                    1
                )
                if total_learners > 0
                else None
            )

            batches.append({
                "batch_id": row["batch_id"],
                "batch_name": row["batch_name"],
                "phase_id": row["phase_id"],
                "phase_name": row["phase_name"],

                "course_name": row["phase_name"],

                "start_date": format_iso(row["start_date"]),
                "end_date": format_iso(row["end_date"]),

                "is_active": bool(row["is_active"]),

                "status": (
                    "Active"
                    if row["is_active"]
                    else "Inactive"
                ),

                "assigned_at": format_iso(row["assigned_at"]),

                "total_learners": total_learners,

                "attendance_completion": {
                    "marked_today": marked_today,
                    "marked_count": marked_today_count,
                    "present_count": present_today_count,
                    "total_count": total_learners,
                    "percentage": percentage,

                    "label": (
                        "Completed Today"
                        if marked_today
                        else "Pending Today"
                    )
                }
            })

        return jsonify({
            "trainer": {
                "trainer_id": g.current_user["trainer_id"],
                "user_id": g.current_user["user_id"],
                "name": g.current_user["full_name"],
                "email": g.current_user["email"],
                "role": g.current_user["role"]
            },

            "batches": batches,
            "total_batches": len(batches)

        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to fetch assigned batches."
        }), 500

    finally:
        close_database(cursor, connection)


# ============================================================
# 2. GET LEARNERS IN AN ASSIGNED BATCH
# GET /api/trainer/batches/<batch_id>/students
# ============================================================

@trainer_bp.route(
    "/batches/<int:batch_id>/students",
    methods=["GET"]
)
@trainer_required
def get_batch_students(batch_id):

    connection = get_db_connection()

    if not connection:
        return jsonify({
            "error": "Database connection unavailable."
        }), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        # Verify trainer assignment and batch status.
        batch, error_response = check_trainer_batch_access(
            cursor,
            g.trainer_id,
            batch_id
        )

        if error_response:
            return error_response

        # Fetch only active learners enrolled in this batch.
        cursor.execute(
            """
            SELECT
                l.learner_id,
                l.learner_code,
                u.full_name,
                u.email,
                lb.enrollment_date,
                lb.status AS enrollment_status,

                b.batch_id,
                b.batch_name,
                p.phase_name,

                las.total_recorded_days,
                las.present_days,
                las.absent_days,
                las.late_days,
                las.leave_days,
                las.attendance_percentage

            FROM learner_batches lb

            INNER JOIN learners l
                ON lb.learner_id = l.learner_id

            INNER JOIN users u
                ON l.user_id = u.user_id

            INNER JOIN batches b
                ON lb.batch_id = b.batch_id

            INNER JOIN phases p
                ON b.phase_id = p.phase_id

            LEFT JOIN learner_attendance_summary las
                ON las.learner_id = l.learner_id
                AND las.batch_id = lb.batch_id

            WHERE lb.batch_id = %s
              AND lb.status = 'ACTIVE'
              AND u.is_active = TRUE

            ORDER BY u.full_name ASC
            """,
            (batch_id,)
        )

        rows = cursor.fetchall()

        students = []

        for row in rows:

            students.append({
                "learner_id": row["learner_id"],

                "student_id": (
                    row["learner_code"]
                    or str(row["learner_id"])
                ),

                "learner_code": row["learner_code"],
                "name": row["full_name"],
                "email": row["email"],

                "enrollment_date": format_iso(
                    row["enrollment_date"]
                ),

                "enrollment_status": row["enrollment_status"],

                "batch_id": row["batch_id"],
                "batch_name": row["batch_name"],
                "phase_name": row["phase_name"],

                "attendance_summary": {
                    "total_recorded_days": row["total_recorded_days"],
                    "present_days": row["present_days"],
                    "absent_days": row["absent_days"],
                    "late_days": row["late_days"],
                    "leave_days": row["leave_days"],

                    "attendance_percentage": (
                        float(row["attendance_percentage"])
                        if row["attendance_percentage"] is not None
                        else None
                    )
                }
            })

        return jsonify({

            "batch": {
                "batch_id": batch["batch_id"],
                "batch_name": batch["batch_name"],
                "phase_id": batch["phase_id"],
                "phase_name": batch["phase_name"],

                "start_date": format_iso(batch["start_date"]),
                "end_date": format_iso(batch["end_date"]),

                "is_active": bool(batch["is_active"])
            },

            "students": students,
            "total_students": len(students)

        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to fetch batch students."
        }), 500

    finally:
        close_database(cursor, connection)


def _parse_iso_date(raw_value, field_name="attendance_date"):
    """Validate and parse YYYY-MM-DD date strings."""
    if not isinstance(raw_value, str) or not DATE_PATTERN.match(raw_value.strip()):
        return None, f"{field_name} must be in YYYY-MM-DD format."
    try:
        return datetime.strptime(raw_value.strip(), "%Y-%m-%d").date(), None
    except ValueError:
        return None, f"{field_name} is not a valid calendar date."


def _normalize_arrival_time(raw_value):
    """Validate HH:MM or HH:MM:SS arrival time and normalize to HH:MM:SS."""
    if raw_value is None or str(raw_value).strip() == "":
        return None, None
    text = str(raw_value).strip()
    match = TIME_PATTERN.match(text)
    if not match:
        return None, "arrival_time must be in HH:MM or HH:MM:SS (24-hour) format."
    hour, minute, second = match.group(1), match.group(2), match.group(3) or "00"
    return f"{hour}:{minute}:{second}", None


def _get_approved_leaves_map(cursor, batch_id, target_date):
    """
    Collect learners covered by approved leave applications or official
    academy leave permissions for the given batch and date.
    """
    approved = {}

    cursor.execute(
        """
        SELECT
            leave_id,
            learner_id,
            leave_reason
        FROM leave_applications
        WHERE batch_id = %s
          AND leave_status = 'APPROVED'
          AND %s BETWEEN start_date AND end_date
        """,
        (batch_id, target_date),
    )
    for row in cursor.fetchall():
        approved[row["learner_id"]] = {
            "learner_id": row["learner_id"],
            "source": "leave_application",
            "reference_id": row["leave_id"],
            "approved_by": "Leave Management",
            "reason": row["leave_reason"],
        }

    cursor.execute(
        """
        SELECT
            permission_id,
            learner_id,
            approved_by_name,
            reason
        FROM official_leave_permissions
        WHERE batch_id = %s
          AND %s BETWEEN start_date AND end_date
        """,
        (batch_id, target_date),
    )
    for row in cursor.fetchall():
        approved[row["learner_id"]] = {
            "learner_id": row["learner_id"],
            "source": "official_permission",
            "reference_id": row["permission_id"],
            "approved_by": row["approved_by_name"],
            "reason": row["reason"],
        }

    return approved


# ============================================================
# 3. SUBMIT BULK / SESSION ATTENDANCE
# POST /api/trainer/attendance
# ============================================================

@trainer_bp.route("/attendance", methods=["POST"])
@trainer_required
def submit_trainer_attendance():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    raw_batch_id = data.get("batch_id")
    raw_date = data.get("attendance_date")
    records = data.get("records")

    try:
        batch_id = int(raw_batch_id)
        if batch_id <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "A valid positive integer batch_id is required."}), 400

    parsed_date, date_err = _parse_iso_date(raw_date, "attendance_date")
    if date_err:
        return jsonify({"error": date_err}), 400

    if parsed_date > date.today():
        return jsonify({"error": "Attendance cannot be marked for a future date."}), 400

    if not isinstance(records, list) or len(records) == 0:
        return jsonify({"error": "Attendance records must be a non-empty list."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        # Verify batch exists, is active, and is assigned to this trainer.
        _, error_response = check_trainer_batch_access(cursor, g.trainer_id, batch_id)
        if error_response:
            return error_response

        # Block attendance on academy holidays.
        cursor.execute(
            """
            SELECT holiday_id, holiday_name
            FROM holidays
            WHERE holiday_date = %s
            LIMIT 1
            """,
            (parsed_date,),
        )
        holiday = cursor.fetchone()
        if holiday:
            return (
                jsonify(
                    {
                        "error": f"Attendance cannot be marked on an academy holiday ({holiday['holiday_name']})."
                    }
                ),
                400,
            )

        # Prevent duplicate submission for the same batch and date.
        cursor.execute(
            """
            SELECT learner_id
            FROM attendance
            WHERE batch_id = %s
              AND attendance_date = %s
            """,
            (batch_id, parsed_date),
        )
        existing_rows = cursor.fetchall()
        if existing_rows:
            return (
                jsonify(
                    {
                        "error": f"Attendance for this batch on {parsed_date.isoformat()} has already been submitted. Duplicate attendance is not allowed."
                    }
                ),
                409,
            )

        # Fetch all active enrolled learners for this batch.
        cursor.execute(
            """
            SELECT l.learner_id, u.full_name
            FROM learner_batches lb
            INNER JOIN learners l ON lb.learner_id = l.learner_id
            INNER JOIN users u ON l.user_id = u.user_id
            WHERE lb.batch_id = %s
              AND lb.status = 'ACTIVE'
              AND u.is_active = TRUE
            """,
            (batch_id,),
        )
        active_learners = {
            row["learner_id"]: row["full_name"] for row in cursor.fetchall()
        }

        if not active_learners:
            return (
                jsonify({"error": "No active learners are enrolled in this batch."}),
                400,
            )

        approved_leaves = _get_approved_leaves_map(cursor, batch_id, parsed_date)

        seen_learners = set()
        validated_rows = []

        for idx, item in enumerate(records):
            if not isinstance(item, dict):
                return (
                    jsonify({"error": f"Record at index {idx} must be a JSON object."}),
                    400,
                )

            try:
                learner_id = int(item.get("learner_id"))
                if learner_id <= 0:
                    raise ValueError
            except (TypeError, ValueError):
                return (
                    jsonify({"error": f"Invalid learner_id at record index {idx}."}),
                    400,
                )

            if learner_id in seen_learners:
                return (
                    jsonify(
                        {
                            "error": f"Duplicate learner_id ({learner_id}) in attendance submission."
                        }
                    ),
                    400,
                )
            seen_learners.add(learner_id)

            if learner_id not in active_learners:
                return (
                    jsonify(
                        {
                            "error": f"Learner ID {learner_id} is not an active learner in batch {batch_id}."
                        }
                    ),
                    400,
                )

            raw_status = item.get("attendance_status")
            if not isinstance(raw_status, str):
                return (
                    jsonify(
                        {
                            "error": f"attendance_status is required for learner ID {learner_id}."
                        }
                    ),
                    400,
                )

            status = raw_status.strip()
            if status not in VALID_ATTENDANCE_STATUSES:
                return (
                    jsonify(
                        {
                            "error": f"Invalid attendance_status '{status}' for learner ID {learner_id}. Allowed: PRESENT, ABSENT, LATE, ON_LEAVE."
                        }
                    ),
                    400,
                )

            if learner_id in approved_leaves and status != "ON_LEAVE":
                leave_info = approved_leaves[learner_id]
                learner_name = active_learners[learner_id]
                return (
                    jsonify(
                        {
                            "error": (
                                f"{learner_name} (ID {learner_id}) has an approved leave "
                                f"({leave_info['approved_by']}) on {parsed_date.isoformat()} "
                                f"and cannot be marked {status}."
                            )
                        }
                    ),
                    403,
                )

            arrival_time, time_err = _normalize_arrival_time(item.get("arrival_time"))
            if time_err:
                return (
                    jsonify(
                        {"error": f"Learner ID {learner_id}: {time_err}"}
                    ),
                    400,
                )

            if status != "LATE":
                arrival_time = None

            raw_reason = item.get("absence_reason")
            absence_reason = (
                str(raw_reason).strip()
                if raw_reason is not None and str(raw_reason).strip() != ""
                else None
            )
            if status != "ABSENT":
                absence_reason = None

            raw_remarks = item.get("remarks")
            remarks = (
                str(raw_remarks).strip()
                if raw_remarks is not None and str(raw_remarks).strip() != ""
                else None
            )

            validated_rows.append(
                (
                    learner_id,
                    batch_id,
                    g.trainer_id,
                    parsed_date,
                    status,
                    arrival_time,
                    absence_reason,
                    remarks,
                )
            )

        cursor.executemany(
            """
            INSERT INTO attendance (
                learner_id,
                batch_id,
                trainer_id,
                attendance_date,
                attendance_status,
                arrival_time,
                absence_reason,
                remarks
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            validated_rows,
        )
        connection.commit()

        # Compute summary directly from saved attendance records.
        cursor.execute(
            """
            SELECT
                COUNT(*) AS saved_count,
                COALESCE(SUM(attendance_status = 'PRESENT'), 0) AS present_count,
                COALESCE(SUM(attendance_status = 'ABSENT'), 0) AS absent_count,
                COALESCE(SUM(attendance_status = 'LATE'), 0) AS late_count,
                COALESCE(SUM(attendance_status = 'ON_LEAVE'), 0) AS on_leave_count
            FROM attendance
            WHERE batch_id = %s
              AND attendance_date = %s
            """,
            (batch_id, parsed_date),
        )
        counts = cursor.fetchone()

        return (
            jsonify(
                {
                    "message": "Attendance saved successfully",
                    "batch_id": batch_id,
                    "attendance_date": parsed_date.isoformat(),
                    "total_learners": len(active_learners),
                    "saved_records": int(counts["saved_count"] or 0),
                    "present": int(counts["present_count"] or 0),
                    "absent": int(counts["absent_count"] or 0),
                    "late": int(counts["late_count"] or 0),
                    "on_leave": int(counts["on_leave_count"] or 0),
                }
            ),
            201,
        )

    except mysql.connector.IntegrityError as exc:
        if connection.is_connected():
            connection.rollback()
        if exc.errno == 1062:
            return (
                jsonify(
                    {
                        "error": "Duplicate attendance record detected for this learner, batch, and date."
                    }
                ),
                409,
            )
        return jsonify({"error": "Database integrity error while saving attendance."}), 400
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to save attendance records."}), 500
    finally:
        close_database(cursor, connection)


# ============================================================
# 4. GET ATTENDANCE HISTORY / SESSION CONTEXT
# GET /api/trainer/attendance
# ============================================================

@trainer_bp.route("/attendance", methods=["GET"])
@trainer_required
def get_trainer_attendance():
    raw_phase_id = request.args.get("phase_id")
    raw_batch_id = request.args.get("batch_id")
    raw_date = request.args.get("attendance_date")
    raw_start_date = request.args.get("start_date")
    raw_end_date = request.args.get("end_date")
    raw_month = request.args.get("month")
    raw_status = request.args.get("attendance_status")
    raw_learner_id = request.args.get("learner_id")
    raw_search = request.args.get("search")
    raw_page = request.args.get("page")
    raw_limit = request.args.get("limit")

    phase_id = None
    if raw_phase_id is not None and raw_phase_id.strip() != "":
        try:
            phase_id = int(raw_phase_id)
            if phase_id <= 0:
                raise ValueError
        except ValueError:
            return jsonify({"error": "Invalid phase_id filter."}), 400

    batch_id = None
    if raw_batch_id is not None and raw_batch_id.strip() != "":
        try:
            batch_id = int(raw_batch_id)
            if batch_id <= 0:
                raise ValueError
        except ValueError:
            return jsonify({"error": "Invalid batch_id filter."}), 400

    parsed_date = None
    if raw_date is not None and raw_date.strip() != "":
        parsed_date, date_err = _parse_iso_date(raw_date, "attendance_date")
        if date_err:
            return jsonify({"error": date_err}), 400

    parsed_start_date = None
    if raw_start_date is not None and raw_start_date.strip() != "":
        parsed_start_date, start_err = _parse_iso_date(raw_start_date, "start_date")
        if start_err:
            return jsonify({"error": start_err}), 400

    parsed_end_date = None
    if raw_end_date is not None and raw_end_date.strip() != "":
        parsed_end_date, end_err = _parse_iso_date(raw_end_date, "end_date")
        if end_err:
            return jsonify({"error": end_err}), 400

    if parsed_start_date and parsed_end_date and parsed_start_date > parsed_end_date:
        return jsonify({"error": "start_date cannot be later than end_date."}), 400

    month_start = None
    if raw_month is not None and raw_month.strip() != "":
        if not MONTH_PATTERN.match(raw_month.strip()):
            return jsonify({"error": "month must be in YYYY-MM format."}), 400
        try:
            month_start = datetime.strptime(
                f"{raw_month.strip()}-01", "%Y-%m-%d"
            ).date()
        except ValueError:
            return jsonify({"error": "month is not a valid calendar month."}), 400

    date_modes_count = sum(
        [
            1 if parsed_date is not None else 0,
            1 if (parsed_start_date is not None or parsed_end_date is not None) else 0,
            1 if month_start is not None else 0,
        ]
    )
    if date_modes_count > 1:
        return (
            jsonify(
                {
                    "error": "Provide only one date filter mode at a time: attendance_date, start_date/end_date range, or month."
                }
            ),
            400,
        )

    status_value = None
    if raw_status is not None and raw_status.strip() != "":
        status_value = raw_status.strip().upper()
        if status_value not in VALID_ATTENDANCE_STATUSES:
            return (
                jsonify(
                    {
                        "error": "Invalid attendance_status filter. Allowed: PRESENT, ABSENT, LATE, ON_LEAVE."
                    }
                ),
                400,
            )

    learner_id = None
    if raw_learner_id is not None and raw_learner_id.strip() != "":
        try:
            learner_id = int(raw_learner_id)
            if learner_id <= 0:
                raise ValueError
        except ValueError:
            return jsonify({"error": "Invalid learner_id filter."}), 400

    search_term = raw_search.strip() if raw_search and raw_search.strip() else None

    use_pagination = (raw_page is not None and raw_page.strip() != "") or (
        raw_limit is not None and raw_limit.strip() != ""
    )
    page = 1
    limit = None
    if use_pagination:
        if raw_page is not None and raw_page.strip() != "":
            try:
                page = int(raw_page)
                if page < 1:
                    raise ValueError
            except ValueError:
                return jsonify({"error": "page must be a positive integer (>= 1)."}), 400
        limit = 20
        if raw_limit is not None and raw_limit.strip() != "":
            try:
                limit = int(raw_limit)
                if limit < 1 or limit > 100:
                    raise ValueError
            except ValueError:
                return (
                    jsonify({"error": "limit must be an integer between 1 and 100."}),
                    400,
                )

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)

        if batch_id is not None:
            cursor.execute(
                "SELECT batch_id FROM batches WHERE batch_id = %s LIMIT 1",
                (batch_id,),
            )
            if not cursor.fetchone():
                return jsonify({"error": "Batch not found."}), 404

            cursor.execute(
                """
                SELECT assignment_id
                FROM trainer_batches
                WHERE trainer_id = %s
                  AND batch_id = %s
                  AND is_active = TRUE
                LIMIT 1
                """,
                (g.trainer_id, batch_id),
            )
            if not cursor.fetchone():
                return (
                    jsonify({"error": "Forbidden. You are not assigned to this batch."}),
                    403,
                )

        where_clauses = ["tb.trainer_id = %s", "tb.is_active = TRUE"]
        params = [g.trainer_id]

        if phase_id is not None:
            where_clauses.append("b.phase_id = %s")
            params.append(phase_id)

        if batch_id is not None:
            where_clauses.append("a.batch_id = %s")
            params.append(batch_id)

        if parsed_date is not None:
            where_clauses.append("a.attendance_date = %s")
            params.append(parsed_date)

        if parsed_start_date is not None:
            where_clauses.append("a.attendance_date >= %s")
            params.append(parsed_start_date)

        if parsed_end_date is not None:
            where_clauses.append("a.attendance_date <= %s")
            params.append(parsed_end_date)

        if month_start is not None:
            where_clauses.append(
                "a.attendance_date >= %s AND a.attendance_date < DATE_ADD(%s, INTERVAL 1 MONTH)"
            )
            params.append(month_start)
            params.append(month_start)

        if status_value is not None:
            where_clauses.append("a.attendance_status = %s")
            params.append(status_value)

        if learner_id is not None:
            where_clauses.append("a.learner_id = %s")
            params.append(learner_id)

        if search_term is not None:
            like_pattern = f"%{search_term}%"
            where_clauses.append(
                "(u.full_name LIKE %s OR u.email LIKE %s OR l.learner_code LIKE %s)"
            )
            params.extend([like_pattern, like_pattern, like_pattern])

        where_sql = " AND ".join(where_clauses)

        # Compute summary across ALL matching filtered records (not just current page).
        cursor.execute(
            f"""
            SELECT
                COUNT(*) AS total_records,
                COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_count,
                COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_count,
                COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_count,
                COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS on_leave_count
            FROM attendance a
            INNER JOIN trainer_batches tb
                ON tb.batch_id = a.batch_id
            INNER JOIN batches b
                ON b.batch_id = a.batch_id
            INNER JOIN phases p
                ON p.phase_id = b.phase_id
            INNER JOIN learners l
                ON l.learner_id = a.learner_id
            INNER JOIN users u
                ON u.user_id = l.user_id
            INNER JOIN trainers tr
                ON tr.trainer_id = a.trainer_id
            INNER JOIN users tu
                ON tu.user_id = tr.user_id
            WHERE {where_sql}
            """,
            tuple(params),
        )
        agg = cursor.fetchone() or {}
        total_records = int(agg.get("total_records") or 0)
        present_count = int(agg.get("present_count") or 0)
        absent_count = int(agg.get("absent_count") or 0)
        late_count = int(agg.get("late_count") or 0)
        on_leave_count = int(agg.get("on_leave_count") or 0)

        denominator = present_count + absent_count + late_count
        attendance_percentage = (
            round(((present_count + late_count) / denominator) * 100, 1)
            if denominator > 0
            else None
        )

        summary = {
            "total": total_records,
            "present": present_count,
            "absent": absent_count,
            "late": late_count,
            "on_leave": on_leave_count,
            "attendance_percentage": attendance_percentage,
        }

        limit_sql = ""
        query_params = list(params)
        if use_pagination:
            offset = (page - 1) * limit
            limit_sql = "LIMIT %s OFFSET %s"
            query_params.extend([limit, offset])

        cursor.execute(
            f"""
            SELECT
                a.attendance_id,
                a.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                u.email AS learner_email,
                a.batch_id,
                b.batch_name,
                p.phase_id,
                p.phase_name,
                a.trainer_id,
                tu.full_name AS trainer_name,
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.absence_reason,
                a.remarks,
                a.marked_at,
                a.updated_at,
                (
                    EXISTS(
                        SELECT 1
                        FROM leave_applications la
                        WHERE la.learner_id = a.learner_id
                          AND la.batch_id = a.batch_id
                          AND la.leave_status = 'APPROVED'
                          AND a.attendance_date BETWEEN la.start_date AND la.end_date
                    )
                    OR EXISTS(
                        SELECT 1
                        FROM official_leave_permissions olp
                        WHERE olp.learner_id = a.learner_id
                          AND olp.batch_id = a.batch_id
                          AND a.attendance_date BETWEEN olp.start_date AND olp.end_date
                    )
                ) AS is_leave_protected
            FROM attendance a
            INNER JOIN trainer_batches tb
                ON tb.batch_id = a.batch_id
            INNER JOIN batches b
                ON b.batch_id = a.batch_id
            INNER JOIN phases p
                ON p.phase_id = b.phase_id
            INNER JOIN learners l
                ON l.learner_id = a.learner_id
            INNER JOIN users u
                ON u.user_id = l.user_id
            INNER JOIN trainers tr
                ON tr.trainer_id = a.trainer_id
            INNER JOIN users tu
                ON tu.user_id = tr.user_id
            WHERE {where_sql}
            ORDER BY a.attendance_date DESC, u.full_name ASC, a.attendance_id ASC
            {limit_sql}
            """,
            tuple(query_params),
        )
        rows = cursor.fetchall()

        records = [
            {
                "attendance_id": row["attendance_id"],
                "learner_id": row["learner_id"],
                "student_id": row["learner_code"] or str(row["learner_id"]),
                "learner_name": row["learner_name"],
                "learner_email": row["learner_email"],
                "batch_id": row["batch_id"],
                "batch_name": row["batch_name"],
                "phase_id": row["phase_id"],
                "phase_name": row["phase_name"],
                "trainer_id": row["trainer_id"],
                "trainer_name": row["trainer_name"],
                "attendance_date": format_iso(row["attendance_date"]),
                "attendance_status": row["attendance_status"],
                "arrival_time": format_iso(row["arrival_time"]),
                "absence_reason": row["absence_reason"],
                "remarks": row["remarks"],
                "marked_at": format_iso(row["marked_at"]),
                "updated_at": format_iso(row["updated_at"]),
                "is_leave_protected": bool(row["is_leave_protected"]),
            }
            for row in rows
        ]

        effective_limit = limit if use_pagination else (total_records or 1)
        total_pages = (
            max(1, (total_records + effective_limit - 1) // effective_limit)
            if use_pagination
            else 1
        )

        response_payload = {
            "records": records,
            "summary": summary,
            "pagination": {
                "page": page if use_pagination else 1,
                "limit": limit if use_pagination else total_records,
                "total_records": total_records,
                "total_pages": total_pages,
                "has_next": use_pagination and page < total_pages,
                "has_prev": use_pagination and page > 1,
            },
        }

        if batch_id is not None and parsed_date is not None:
            cursor.execute(
                """
                SELECT holiday_id, holiday_date, holiday_name, description
                FROM holidays
                WHERE holiday_date = %s
                LIMIT 1
                """,
                (parsed_date,),
            )
            holiday = cursor.fetchone()
            response_payload["holiday"] = (
                {
                    "holiday_id": holiday["holiday_id"],
                    "holiday_date": format_iso(holiday["holiday_date"]),
                    "holiday_name": holiday["holiday_name"],
                    "description": holiday["description"],
                }
                if holiday
                else None
            )
            approved_map = _get_approved_leaves_map(cursor, batch_id, parsed_date)
            response_payload["approved_leaves"] = list(approved_map.values())

        return jsonify(response_payload), 200

    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch attendance records."}), 500
    finally:
        close_database(cursor, connection)


# ============================================================
# 5. CORRECT AN ATTENDANCE RECORD (WITH AUDIT LOG)
# PUT /api/trainer/attendance/<attendance_id>
# ============================================================

@trainer_bp.route("/attendance/<int:attendance_id>", methods=["PUT"])
@trainer_required
def correct_trainer_attendance(attendance_id):
    if attendance_id <= 0:
        return jsonify({"error": "Invalid attendance_id."}), 400

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    raw_new_status = data.get("new_status")
    if not isinstance(raw_new_status, str) or not raw_new_status.strip():
        return jsonify({"error": "new_status is required."}), 400

    new_status = raw_new_status.strip().upper()
    if new_status not in VALID_ATTENDANCE_STATUSES:
        return (
            jsonify(
                {
                    "error": f"Invalid new_status '{new_status}'. Allowed: PRESENT, ABSENT, LATE, ON_LEAVE."
                }
            ),
            400,
        )

    raw_reason = data.get("correction_reason")
    if not isinstance(raw_reason, str) or not raw_reason.strip():
        return jsonify({"error": "correction_reason is required and cannot be empty."}), 400
    correction_reason = raw_reason.strip()

    arrival_time, time_err = _normalize_arrival_time(data.get("arrival_time"))
    if time_err:
        return jsonify({"error": time_err}), 400
    if new_status != "LATE":
        arrival_time = None

    raw_absence_reason = data.get("absence_reason")
    absence_reason = (
        str(raw_absence_reason).strip()
        if raw_absence_reason is not None and str(raw_absence_reason).strip() != ""
        else None
    )
    if new_status != "ABSENT":
        absence_reason = None

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        # Lock the target attendance row during the transaction.
        cursor.execute(
            """
            SELECT
                a.attendance_id,
                a.learner_id,
                a.batch_id,
                a.trainer_id,
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.absence_reason,
                a.remarks,
                b.batch_name,
                p.phase_name,
                l.learner_code,
                u.full_name AS learner_name,
                u.email AS learner_email
            FROM attendance a
            INNER JOIN batches b ON b.batch_id = a.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            INNER JOIN learners l ON l.learner_id = a.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            WHERE a.attendance_id = %s
            LIMIT 1
            FOR UPDATE
            """,
            (attendance_id,),
        )
        record = cursor.fetchone()

        if not record:
            connection.rollback()
            return jsonify({"error": "Attendance record not found."}), 404

        batch_id = record["batch_id"]
        learner_id = record["learner_id"]
        attendance_date = record["attendance_date"]
        old_status = record["attendance_status"]

        # Verify the authenticated trainer is actively assigned to this batch.
        cursor.execute(
            """
            SELECT assignment_id
            FROM trainer_batches
            WHERE trainer_id = %s
              AND batch_id = %s
              AND is_active = TRUE
            LIMIT 1
            """,
            (g.trainer_id, batch_id),
        )
        if not cursor.fetchone():
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "Forbidden. You are not assigned to the batch for this attendance record."
                    }
                ),
                403,
            )

        # Verify the learner belongs to this batch.
        cursor.execute(
            """
            SELECT enrollment_id
            FROM learner_batches
            WHERE learner_id = %s
              AND batch_id = %s
            LIMIT 1
            """,
            (learner_id, batch_id),
        )
        if not cursor.fetchone():
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "Learner is not enrolled in the batch for this attendance record."
                    }
                ),
                400,
            )

        if old_status == new_status:
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": f"Attendance status is already {old_status}. Select a different status to make a correction."
                    }
                ),
                400,
            )

        # Approved leave protection: check leave_applications (APPROVED) & official_leave_permissions.
        approved_leaves = _get_approved_leaves_map(cursor, batch_id, attendance_date)
        if learner_id in approved_leaves:
            leave_info = approved_leaves[learner_id]
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": (
                            f"Correction blocked: {record['learner_name']} has an approved leave "
                            f"({leave_info['approved_by']}) covering {format_iso(attendance_date)}. "
                            f"Approved leave records cannot be overwritten."
                        )
                    }
                ),
                403,
            )

        # Update attendance record and insert immutable audit log atomically.
        cursor.execute(
            """
            UPDATE attendance
            SET attendance_status = %s,
                arrival_time = %s,
                absence_reason = %s
            WHERE attendance_id = %s
            """,
            (new_status, arrival_time, absence_reason, attendance_id),
        )

        cursor.execute(
            """
            INSERT INTO attendance_audit_logs (
                attendance_id,
                trainer_id,
                old_status,
                new_status,
                correction_reason
            )
            VALUES (%s, %s, %s, %s, %s)
            """,
            (attendance_id, g.trainer_id, old_status, new_status, correction_reason),
        )
        audit_id = cursor.lastrowid
        connection.commit()

        cursor.execute(
            """
            SELECT
                aal.audit_id,
                aal.attendance_id,
                aal.old_status,
                aal.new_status,
                aal.correction_reason,
                aal.trainer_id,
                tu.full_name AS trainer_name,
                aal.corrected_at,
                a.updated_at
            FROM attendance_audit_logs aal
            INNER JOIN attendance a ON a.attendance_id = aal.attendance_id
            INNER JOIN trainers tr ON tr.trainer_id = aal.trainer_id
            INNER JOIN users tu ON tu.user_id = tr.user_id
            WHERE aal.audit_id = %s
            LIMIT 1
            """,
            (audit_id,),
        )
        audit_row = cursor.fetchone()

        return (
            jsonify(
                {
                    "message": "Attendance corrected successfully.",
                    "record": {
                        "attendance_id": record["attendance_id"],
                        "learner_id": learner_id,
                        "student_id": record["learner_code"] or str(learner_id),
                        "learner_name": record["learner_name"],
                        "learner_email": record["learner_email"],
                        "batch_id": batch_id,
                        "batch_name": record["batch_name"],
                        "phase_name": record["phase_name"],
                        "attendance_date": format_iso(attendance_date),
                        "attendance_status": new_status,
                        "arrival_time": format_iso(arrival_time),
                        "absence_reason": absence_reason,
                        "updated_at": format_iso(audit_row["updated_at"])
                        if audit_row
                        else None,
                        "is_leave_protected": False,
                    },
                    "audit_log": {
                        "audit_id": audit_id,
                        "attendance_id": attendance_id,
                        "old_status": old_status,
                        "new_status": new_status,
                        "correction_reason": correction_reason,
                        "trainer_id": g.trainer_id,
                        "trainer_name": audit_row["trainer_name"]
                        if audit_row
                        else g.current_user["full_name"],
                        "corrected_at": format_iso(audit_row["corrected_at"])
                        if audit_row
                        else None,
                    },
                }
            ),
            200,
        )

    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to correct attendance record."}), 500
    finally:
        close_database(cursor, connection)


# ============================================================
# 6. GET CORRECTION AUDIT HISTORY FOR AN ATTENDANCE RECORD
# GET /api/trainer/attendance/<attendance_id>/corrections
# ============================================================

@trainer_bp.route("/attendance/<int:attendance_id>/corrections", methods=["GET"])
@trainer_required
def get_attendance_corrections(attendance_id):
    if attendance_id <= 0:
        return jsonify({"error": "Invalid attendance_id."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT attendance_id, batch_id
            FROM attendance
            WHERE attendance_id = %s
            LIMIT 1
            """,
            (attendance_id,),
        )
        attendance_row = cursor.fetchone()
        if not attendance_row:
            return jsonify({"error": "Attendance record not found."}), 404

        cursor.execute(
            """
            SELECT assignment_id
            FROM trainer_batches
            WHERE trainer_id = %s
              AND batch_id = %s
              AND is_active = TRUE
            LIMIT 1
            """,
            (g.trainer_id, attendance_row["batch_id"]),
        )
        if not cursor.fetchone():
            return (
                jsonify(
                    {
                        "error": "Forbidden. You are not assigned to the batch for this attendance record."
                    }
                ),
                403,
            )

        cursor.execute(
            """
            SELECT
                aal.audit_id,
                aal.attendance_id,
                aal.old_status,
                aal.new_status,
                aal.correction_reason,
                aal.trainer_id,
                u.full_name AS trainer_name,
                aal.corrected_at
            FROM attendance_audit_logs aal
            INNER JOIN trainers tr ON tr.trainer_id = aal.trainer_id
            INNER JOIN users u ON u.user_id = tr.user_id
            WHERE aal.attendance_id = %s
            ORDER BY aal.corrected_at DESC, aal.audit_id DESC
            """,
            (attendance_id,),
        )
        rows = cursor.fetchall()

        corrections = [
            {
                "audit_id": row["audit_id"],
                "attendance_id": row["attendance_id"],
                "old_status": row["old_status"],
                "new_status": row["new_status"],
                "correction_reason": row["correction_reason"],
                "trainer_id": row["trainer_id"],
                "trainer_name": row["trainer_name"],
                "corrected_at": format_iso(row["corrected_at"]),
            }
            for row in rows
        ]

        return (
            jsonify(
                {
                    "attendance_id": attendance_id,
                    "corrections": corrections,
                    "total_corrections": len(corrections),
                }
            ),
            200,
        )

    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch correction history."}), 500
    finally:
        close_database(cursor, connection)


# ============================================================
# 7. TRAINER READ-ONLY LEAVE REQUESTS (ASSIGNED BATCHES ONLY)
# GET /api/trainer/leave-requests
# GET /api/trainer/leave-requests/<leave_id>
# ============================================================

VALID_LEAVE_STATUSES = {"PENDING", "APPROVED", "REJECTED", "CANCELLED"}


@trainer_bp.route("/leave-requests", methods=["GET"])
@trainer_required
def get_trainer_leave_requests():
    raw_batch_id = request.args.get("batch_id")
    raw_status = request.args.get("leave_status") or request.args.get("status")
    raw_search = request.args.get("search")

    batch_id = None
    if raw_batch_id is not None and raw_batch_id.strip() != "":
        try:
            batch_id = int(raw_batch_id)
            if batch_id <= 0:
                raise ValueError
        except ValueError:
            return jsonify({"error": "Invalid batch_id filter."}), 400

    status_filter = None
    if raw_status is not None and raw_status.strip() != "":
        status_filter = raw_status.strip().upper()
        if status_filter not in VALID_LEAVE_STATUSES:
            return (
                jsonify(
                    {
                        "error": "Invalid leave_status filter. Allowed: PENDING, APPROVED, REJECTED, CANCELLED."
                    }
                ),
                400,
            )

    search_term = raw_search.strip() if raw_search and raw_search.strip() else None

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)

        if batch_id is not None:
            cursor.execute(
                "SELECT batch_id FROM batches WHERE batch_id = %s LIMIT 1",
                (batch_id,),
            )
            if not cursor.fetchone():
                return jsonify({"error": "Batch not found."}), 404

            cursor.execute(
                """
                SELECT assignment_id
                FROM trainer_batches
                WHERE trainer_id = %s
                  AND batch_id = %s
                  AND is_active = TRUE
                LIMIT 1
                """,
                (g.trainer_id, batch_id),
            )
            if not cursor.fetchone():
                return (
                    jsonify({"error": "Forbidden. You are not assigned to this batch."}),
                    403,
                )

        where_clauses = ["tb.trainer_id = %s", "tb.is_active = TRUE"]
        params = [g.trainer_id]

        if batch_id is not None:
            where_clauses.append("la.batch_id = %s")
            params.append(batch_id)

        if status_filter is not None:
            where_clauses.append("la.leave_status = %s")
            params.append(status_filter)

        if search_term is not None:
            like = f"%{search_term}%"
            where_clauses.append(
                "(u.full_name LIKE %s OR u.email LIKE %s OR l.learner_code LIKE %s)"
            )
            params.extend([like, like, like])

        where_sql = " AND ".join(where_clauses)

        cursor.execute(
            f"""
            SELECT
                la.leave_id,
                la.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                u.email AS learner_email,
                la.batch_id,
                b.batch_name,
                p.phase_id,
                p.phase_name,
                la.start_date,
                la.end_date,
                la.leave_reason,
                la.leave_status,
                la.applied_at,
                la.reviewed_at,
                la.reviewer_remarks,
                ru.full_name AS reviewer_name
            FROM leave_applications la
            INNER JOIN trainer_batches tb
                ON tb.batch_id = la.batch_id
            INNER JOIN batches b
                ON b.batch_id = la.batch_id
            INNER JOIN phases p
                ON p.phase_id = b.phase_id
            INNER JOIN learners l
                ON l.learner_id = la.learner_id
            INNER JOIN users u
                ON u.user_id = l.user_id
            LEFT JOIN users ru
                ON ru.user_id = la.reviewed_by
            WHERE {where_sql}
            ORDER BY (la.leave_status = 'PENDING') DESC, la.applied_at DESC, la.leave_id DESC
            """,
            tuple(params),
        )
        rows = cursor.fetchall()

        # Also fetch official academy leave permissions (read-only) for assigned batches.
        off_where = ["tb.trainer_id = %s", "tb.is_active = TRUE"]
        off_params = [g.trainer_id]
        if batch_id is not None:
            off_where.append("olp.batch_id = %s")
            off_params.append(batch_id)
        if search_term is not None:
            like = f"%{search_term}%"
            off_where.append(
                "(u.full_name LIKE %s OR u.email LIKE %s OR l.learner_code LIKE %s)"
            )
            off_params.extend([like, like, like])

        cursor.execute(
            f"""
            SELECT
                olp.permission_id,
                olp.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                u.email AS learner_email,
                olp.batch_id,
                b.batch_name,
                p.phase_name,
                olp.start_date,
                olp.end_date,
                olp.reason,
                olp.approved_by_name,
                olp.approval_reference,
                olp.recorded_at
            FROM official_leave_permissions olp
            INNER JOIN trainer_batches tb
                ON tb.batch_id = olp.batch_id
            INNER JOIN batches b
                ON b.batch_id = olp.batch_id
            INNER JOIN phases p
                ON p.phase_id = b.phase_id
            INNER JOIN learners l
                ON l.learner_id = olp.learner_id
            INNER JOIN users u
                ON u.user_id = l.user_id
            WHERE {" AND ".join(off_where)}
            ORDER BY olp.recorded_at DESC, olp.permission_id DESC
            """,
            tuple(off_params),
        )
        official_rows = cursor.fetchall()

        return (
            jsonify(
                {
                    "leave_requests": [
                        {
                            "leave_id": r["leave_id"],
                            "learner_id": r["learner_id"],
                            "student_id": r["learner_code"] or str(r["learner_id"]),
                            "learner_name": r["learner_name"],
                            "learner_email": r["learner_email"],
                            "batch_id": r["batch_id"],
                            "batch_name": r["batch_name"],
                            "phase_id": r["phase_id"],
                            "phase_name": r["phase_name"],
                            "start_date": format_iso(r["start_date"]),
                            "end_date": format_iso(r["end_date"]),
                            "leave_reason": r["leave_reason"],
                            "leave_status": r["leave_status"],
                            "applied_at": format_iso(r["applied_at"]),
                            "reviewed_at": format_iso(r["reviewed_at"]),
                            "reviewer_remarks": r["reviewer_remarks"],
                            "reviewer_name": r["reviewer_name"],
                        }
                        for r in rows
                    ],
                    "official_permissions": [
                        {
                            "permission_id": o["permission_id"],
                            "learner_id": o["learner_id"],
                            "student_id": o["learner_code"] or str(o["learner_id"]),
                            "learner_name": o["learner_name"],
                            "learner_email": o["learner_email"],
                            "batch_id": o["batch_id"],
                            "batch_name": o["batch_name"],
                            "phase_name": o["phase_name"],
                            "start_date": format_iso(o["start_date"]),
                            "end_date": format_iso(o["end_date"]),
                            "reason": o["reason"],
                            "approved_by_name": o["approved_by_name"],
                            "approval_reference": o["approval_reference"],
                            "recorded_at": format_iso(o["recorded_at"]),
                        }
                        for o in official_rows
                    ],
                    "total_requests": len(rows),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch leave requests."}), 500
    finally:
        close_database(cursor, connection)


@trainer_bp.route("/leave-requests/<int:leave_id>", methods=["GET"])
@trainer_required
def get_trainer_leave_request_detail(leave_id):
    if leave_id <= 0:
        return jsonify({"error": "Invalid leave_id."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                u.email AS learner_email,
                la.batch_id,
                b.batch_name,
                p.phase_id,
                p.phase_name,
                la.start_date,
                la.end_date,
                la.leave_reason,
                la.leave_status,
                la.applied_at,
                la.reviewed_at,
                la.reviewer_remarks,
                ru.full_name AS reviewer_name
            FROM leave_applications la
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            INNER JOIN learners l ON l.learner_id = la.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            LEFT JOIN users ru ON ru.user_id = la.reviewed_by
            WHERE la.leave_id = %s
            LIMIT 1
            """,
            (leave_id,),
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({"error": "Leave request not found."}), 404

        cursor.execute(
            """
            SELECT assignment_id
            FROM trainer_batches
            WHERE trainer_id = %s
              AND batch_id = %s
              AND is_active = TRUE
            LIMIT 1
            """,
            (g.trainer_id, row["batch_id"]),
        )
        if not cursor.fetchone():
            return (
                jsonify(
                    {
                        "error": "Forbidden. You are not assigned to the batch for this leave request."
                    }
                ),
                403,
            )

        return (
            jsonify(
                {
                    "leave_request": {
                        "leave_id": row["leave_id"],
                        "learner_id": row["learner_id"],
                        "student_id": row["learner_code"] or str(row["learner_id"]),
                        "learner_name": row["learner_name"],
                        "learner_email": row["learner_email"],
                        "batch_id": row["batch_id"],
                        "batch_name": row["batch_name"],
                        "phase_id": row["phase_id"],
                        "phase_name": row["phase_name"],
                        "start_date": format_iso(row["start_date"]),
                        "end_date": format_iso(row["end_date"]),
                        "leave_reason": row["leave_reason"],
                        "leave_status": row["leave_status"],
                        "applied_at": format_iso(row["applied_at"]),
                        "reviewed_at": format_iso(row["reviewed_at"]),
                        "reviewer_remarks": row["reviewer_remarks"],
                        "reviewer_name": row["reviewer_name"],
                    }
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch leave request detail."}), 500
    finally:
        close_database(cursor, connection)


# ============================================================
# 8. TRAINER DASHBOARD SUMMARY, ANALYTICS & PENDING LEAVES
# GET /api/trainer/dashboard
# ============================================================

@trainer_bp.route("/dashboard", methods=["GET"])
@trainer_required
def get_trainer_dashboard():
    raw_date = request.args.get("date")
    if raw_date is not None and raw_date.strip() != "":
        target_date, date_err = _parse_iso_date(raw_date, "date")
        if date_err:
            return jsonify({"error": date_err}), 400
    else:
        target_date = date.today()

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)

        # 1. Active assigned batches and active learner count per batch
        cursor.execute(
            """
            SELECT
                b.batch_id,
                b.batch_name,
                p.phase_id,
                p.phase_name,
                b.is_active,
                COUNT(DISTINCT CASE
                    WHEN lb.status = 'ACTIVE' AND u.is_active = TRUE
                    THEN lb.learner_id
                END) AS total_learners
            FROM trainer_batches tb
            INNER JOIN batches b ON b.batch_id = tb.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            LEFT JOIN learner_batches lb ON lb.batch_id = b.batch_id
            LEFT JOIN learners l ON l.learner_id = lb.learner_id
            LEFT JOIN users u ON u.user_id = l.user_id
            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE
              AND b.is_active = TRUE
            GROUP BY b.batch_id, b.batch_name, p.phase_id, p.phase_name, b.is_active
            ORDER BY p.phase_id ASC, b.batch_id ASC
            """,
            (g.trainer_id,),
        )
        batch_rows = cursor.fetchall()

        # 2. Per-batch attendance counts for target_date
        cursor.execute(
            """
            SELECT
                a.batch_id,
                COUNT(DISTINCT a.learner_id) AS marked_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'PRESENT' THEN a.learner_id END) AS present_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'ABSENT' THEN a.learner_id END) AS absent_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'LATE' THEN a.learner_id END) AS late_count,
                COUNT(DISTINCT CASE WHEN a.attendance_status = 'ON_LEAVE' THEN a.learner_id END) AS on_leave_count
            FROM attendance a
            INNER JOIN trainer_batches tb ON tb.batch_id = a.batch_id
            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE
              AND a.attendance_date = %s
            GROUP BY a.batch_id
            """,
            (g.trainer_id, target_date),
        )
        batch_att_map = {row["batch_id"]: row for row in cursor.fetchall()}

        assigned_batches = []
        for brow in batch_rows:
            bid = brow["batch_id"]
            total_in_batch = int(brow["total_learners"] or 0)
            att = batch_att_map.get(bid)
            marked = bool(att and int(att["marked_count"] or 0) > 0)
            p_cnt = int(att["present_count"] or 0) if att else 0
            a_cnt = int(att["absent_count"] or 0) if att else 0
            l_cnt = int(att["late_count"] or 0) if att else 0
            ol_cnt = int(att["on_leave_count"] or 0) if att else 0
            denom = p_cnt + a_cnt + l_cnt
            pct = round(((p_cnt + l_cnt) / denom) * 100, 1) if denom > 0 else 0.0

            assigned_batches.append(
                {
                    "batch_id": bid,
                    "batch_code": brow["phase_name"],
                    "batch_name": brow["batch_name"],
                    "phase_name": brow["phase_name"],
                    "course_name": brow["phase_name"],
                    "total_learners": total_in_batch,
                    "today_attendance": {
                        "marked": marked,
                        "present": p_cnt,
                        "absent": a_cnt,
                        "late": l_cnt,
                        "on_leave": ol_cnt,
                        "percentage": pct,
                    },
                }
            )

        # 3. Total distinct active learners across assigned active batches
        cursor.execute(
            """
            SELECT COUNT(DISTINCT lb.learner_id) AS total_learners
            FROM trainer_batches tb
            INNER JOIN batches b ON b.batch_id = tb.batch_id
            INNER JOIN learner_batches lb ON lb.batch_id = b.batch_id
            INNER JOIN learners l ON l.learner_id = lb.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE
              AND b.is_active = TRUE
              AND lb.status = 'ACTIVE'
              AND u.is_active = TRUE
            """,
            (g.trainer_id,),
        )
        total_learners = int((cursor.fetchone() or {}).get("total_learners") or 0)

        # 4. Deduplicated daily distribution (marked attendance + approved leaves not yet marked)
        cursor.execute(
            """
            SELECT
                COALESCE(SUM(effective_status = 'PRESENT'), 0) AS present_today,
                COALESCE(SUM(effective_status = 'ABSENT'), 0) AS absent_today,
                COALESCE(SUM(effective_status = 'LATE'), 0) AS late_arrivals,
                COALESCE(SUM(effective_status = 'ON_LEAVE'), 0) AS on_leave_today
            FROM (
                SELECT
                    lb.learner_id,
                    CASE
                        WHEN SUM(a.attendance_status = 'PRESENT') > 0 THEN 'PRESENT'
                        WHEN SUM(a.attendance_status = 'LATE') > 0 THEN 'LATE'
                        WHEN SUM(a.attendance_status = 'ABSENT') > 0 THEN 'ABSENT'
                        WHEN SUM(a.attendance_status = 'ON_LEAVE') > 0 THEN 'ON_LEAVE'
                        WHEN COUNT(la.leave_id) > 0 OR COUNT(olp.permission_id) > 0 THEN 'ON_LEAVE'
                        ELSE NULL
                    END AS effective_status
                FROM trainer_batches tb
                INNER JOIN batches b ON b.batch_id = tb.batch_id
                INNER JOIN learner_batches lb ON lb.batch_id = b.batch_id
                INNER JOIN learners l ON l.learner_id = lb.learner_id
                INNER JOIN users u ON u.user_id = l.user_id
                LEFT JOIN attendance a
                    ON a.learner_id = lb.learner_id
                   AND a.batch_id = lb.batch_id
                   AND a.attendance_date = %s
                LEFT JOIN leave_applications la
                    ON la.learner_id = lb.learner_id
                   AND la.batch_id = lb.batch_id
                   AND la.leave_status = 'APPROVED'
                   AND %s BETWEEN la.start_date AND la.end_date
                LEFT JOIN official_leave_permissions olp
                    ON olp.learner_id = lb.learner_id
                   AND olp.batch_id = lb.batch_id
                   AND %s BETWEEN olp.start_date AND olp.end_date
                WHERE tb.trainer_id = %s
                  AND tb.is_active = TRUE
                  AND b.is_active = TRUE
                  AND lb.status = 'ACTIVE'
                  AND u.is_active = TRUE
                GROUP BY lb.learner_id
            ) AS learner_daily_status
            """,
            (target_date, target_date, target_date, g.trainer_id),
        )
        dist = cursor.fetchone() or {}
        present_today = int(dist.get("present_today") or 0)
        absent_today = int(dist.get("absent_today") or 0)
        late_arrivals = int(dist.get("late_arrivals") or 0)
        on_leave_today = int(dist.get("on_leave_today") or 0)

        total_marked = present_today + absent_today + late_arrivals + on_leave_today
        rate_denom = present_today + absent_today + late_arrivals
        attendance_percentage = (
            round(((present_today + late_arrivals) / rate_denom) * 100, 1)
            if rate_denom > 0
            else 0.0
        )

        # 5. Pending leave requests count & recent pending list (assigned batches only)
        cursor.execute(
            """
            SELECT COUNT(DISTINCT la.leave_id) AS pending_count
            FROM leave_applications la
            INNER JOIN trainer_batches tb ON tb.batch_id = la.batch_id
            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE
              AND la.leave_status = 'PENDING'
            """,
            (g.trainer_id,),
        )
        pending_leave_count = int((cursor.fetchone() or {}).get("pending_count") or 0)

        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                b.batch_id,
                b.batch_name,
                p.phase_name,
                la.start_date,
                la.end_date,
                la.leave_reason,
                la.leave_status,
                la.applied_at
            FROM leave_applications la
            INNER JOIN trainer_batches tb ON tb.batch_id = la.batch_id
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            INNER JOIN learners l ON l.learner_id = la.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE
              AND la.leave_status = 'PENDING'
            ORDER BY la.applied_at DESC, la.leave_id DESC
            LIMIT 6
            """,
            (g.trainer_id,),
        )
        pending_rows = cursor.fetchall()
        pending_leave_requests = [
            {
                "leave_id": r["leave_id"],
                "learner_id": r["learner_id"],
                "student_id": r["learner_code"] or str(r["learner_id"]),
                "learner_name": r["learner_name"],
                "batch_id": r["batch_id"],
                "batch_name": r["batch_name"],
                "phase_name": r["phase_name"],
                "start_date": format_iso(r["start_date"]),
                "end_date": format_iso(r["end_date"]),
                "reason": r["leave_reason"],
                "status": r["leave_status"],
                "applied_at": format_iso(r["applied_at"]),
            }
            for r in pending_rows
        ]

        # 6. Recent attendance activity (submissions & corrections in assigned batches)
        cursor.execute(
            """
            SELECT
                a.attendance_date AS activity_date,
                a.batch_id,
                b.batch_name,
                p.phase_name,
                COUNT(*) AS total_count,
                COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_count,
                MAX(a.marked_at) AS latest_marked_at,
                MAX(CASE WHEN aal.audit_id IS NOT NULL THEN 1 ELSE 0 END) AS has_corrections
            FROM attendance a
            INNER JOIN trainer_batches tb ON tb.batch_id = a.batch_id
            INNER JOIN batches b ON b.batch_id = a.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            LEFT JOIN attendance_audit_logs aal ON aal.attendance_id = a.attendance_id
            WHERE tb.trainer_id = %s
              AND tb.is_active = TRUE
            GROUP BY a.attendance_date, a.batch_id, b.batch_name, p.phase_name
            ORDER BY a.attendance_date DESC, latest_marked_at DESC
            LIMIT 6
            """,
            (g.trainer_id,),
        )
        activity_rows = cursor.fetchall()
        recent_activity = [
            {
                "id": f"{format_iso(act['activity_date'])}-{act['batch_id']}",
                "date": format_iso(act["activity_date"]),
                "batch_id": act["batch_id"],
                "batch_name": f"{act['phase_name']} — {act['batch_name']}",
                "status": "Corrected" if act["has_corrections"] else "Submitted",
                "present_count": int(act["present_count"] or 0),
                "total_count": int(act["total_count"] or 0),
            }
            for act in activity_rows
        ]

        stats_payload = {
            "assigned_batches": len(assigned_batches),
            "total_learners": total_learners,
            "present_today": present_today,
            "absent_today": absent_today,
            "late_arrivals": late_arrivals,
            "on_leave_today": on_leave_today,
            "pending_leave_requests": pending_leave_count,
            "attendance_percentage": attendance_percentage,
        }

        analytics_payload = {
            "date": target_date.isoformat(),
            "present": present_today,
            "absent": absent_today,
            "late": late_arrivals,
            "on_leave": on_leave_today,
            "total_marked": total_marked,
            "attendance_percentage": attendance_percentage,
        }

        return (
            jsonify(
                {
                    "success": True,
                    "date": target_date.isoformat(),
                    "trainer": {
                        "trainer_id": g.current_user["trainer_id"],
                        "user_id": g.current_user["user_id"],
                        "name": g.current_user["full_name"],
                        "email": g.current_user["email"],
                        "role": g.current_user["role"],
                    },
                    "stats": stats_payload,
                    "summary": stats_payload,
                    "attendance_analytics": analytics_payload,
                    "assigned_batches": assigned_batches,
                    "recent_activity": recent_activity,
                    "pending_leave_requests": pending_leave_requests,
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to load trainer dashboard data."}), 500
    finally:
        close_database(cursor, connection)

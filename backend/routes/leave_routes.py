from datetime import date, datetime
import re

import mysql.connector
from flask import Blueprint, g, jsonify, request

from config.database import get_db_connection
from middleware.auth import admin_required, learner_required

learner_bp = Blueprint("learner_bp", __name__, url_prefix="/api/learner")
admin_leave_bp = Blueprint("admin_leave_bp", __name__, url_prefix="/api/admin")

DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VALID_LEAVE_STATUSES = {"PENDING", "APPROVED", "REJECTED", "CANCELLED"}
VALID_DECISIONS = {"APPROVED", "REJECTED"}


def _format_iso(value):
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _close_db(cursor, connection):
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


def _parse_date(raw_value, field_name):
    if not isinstance(raw_value, str) or not DATE_PATTERN.match(raw_value.strip()):
        return None, f"{field_name} must be in YYYY-MM-DD format."
    try:
        return datetime.strptime(raw_value.strip(), "%Y-%m-%d").date(), None
    except ValueError:
        return None, f"{field_name} is not a valid calendar date."


def _sync_leave_attendance(
    cursor, learner_id, batch_id, start_date, end_date, source, source_id
):
    """Create missing ON_LEAVE records for scheduled non-holiday batch sessions."""
    cursor.execute(
        """
        SELECT session_date, trainer_id
        FROM sessions
        WHERE batch_id = %s
          AND session_date BETWEEN %s AND %s
          AND session_status IN ('SCHEDULED', 'COMPLETED')
        ORDER BY session_date, session_id
        FOR UPDATE
        """,
        (batch_id, start_date, end_date),
    )
    session_trainers = {}
    for row in cursor.fetchall():
        session_trainers.setdefault(row["session_date"], []).append(row["trainer_id"])
    session_dates = set(session_trainers)
    if not session_dates:
        return None

    cursor.execute(
        """
        SELECT holiday_date
        FROM holidays
        WHERE holiday_date BETWEEN %s AND %s
        FOR UPDATE
        """,
        (start_date, end_date),
    )
    holiday_dates = {row["holiday_date"] for row in cursor.fetchall()}
    session_dates.difference_update(holiday_dates)
    if not session_dates:
        return None

    cursor.execute(
        """
        SELECT trainer_id
        FROM trainer_batches
        WHERE batch_id = %s
          AND is_active = TRUE
        ORDER BY trainer_id
        FOR UPDATE
        """,
        (batch_id,),
    )
    active_trainers = [row["trainer_id"] for row in cursor.fetchall()]
    if not active_trainers:
        return (
            f"Cannot synchronize leave for batch {batch_id}: no active trainer "
            "is assigned to the scheduled session. The leave was not saved."
        )

    active_trainer_ids = set(active_trainers)
    for attendance_date in sorted(session_dates):
        cursor.execute(
            """
            SELECT attendance_id, attendance_status
            FROM attendance
            WHERE learner_id = %s
              AND batch_id = %s
              AND attendance_date = %s
            FOR UPDATE
            """,
            (learner_id, batch_id, attendance_date),
        )
        existing = cursor.fetchone()
        if existing:
            if existing["attendance_status"] == "ON_LEAVE":
                continue
            return (
                f"Cannot approve leave for {attendance_date.isoformat()}: "
                f"attendance is already {existing['attendance_status']}. "
                "Correct the attendance conflict before approving; no changes were saved."
            )

        trainer_id = next(
            (
                session_trainer_id
                for session_trainer_id in session_trainers[attendance_date]
                if session_trainer_id in active_trainer_ids
            ),
            active_trainers[0],
        )
        cursor.execute(
            """
            INSERT INTO attendance (
                learner_id,
                batch_id,
                trainer_id,
                attendance_date,
                attendance_status,
                remarks
            )
            VALUES (%s, %s, %s, %s, 'ON_LEAVE', %s)
            """,
            (
                learner_id,
                batch_id,
                trainer_id,
                attendance_date,
                f"{source} #{source_id}",
            ),
        )

    return None


# ============================================================
# LEARNER LEAVE APPLICATION APIs
# ============================================================


@learner_bp.route("/leave", methods=["POST"])
@learner_required
def submit_learner_leave():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    start_date, start_err = _parse_date(data.get("start_date"), "start_date")
    if start_err:
        return jsonify({"error": start_err}), 400

    end_date, end_err = _parse_date(data.get("end_date"), "end_date")
    if end_err:
        return jsonify({"error": end_err}), 400

    if start_date > end_date:
        return jsonify({"error": "start_date cannot be after end_date."}), 400

    if start_date < date.today():
        return (
            jsonify(
                {
                    "error": "Leave start_date cannot be in the past. Contact authorized academy staff for retroactive permissions."
                }
            ),
            400,
        )

    raw_reason = data.get("leave_reason") or data.get("reason")
    if not isinstance(raw_reason, str) or not raw_reason.strip():
        return jsonify({"error": "leave_reason is required."}), 400
    leave_reason = raw_reason.strip()

    requested_batch_id = data.get("batch_id")
    parsed_batch_id = None
    if requested_batch_id is not None and str(requested_batch_id).strip() != "":
        try:
            parsed_batch_id = int(requested_batch_id)
            if parsed_batch_id <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid batch_id."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        # Verify active enrollment in learner_batches for g.learner_id.
        if parsed_batch_id is not None:
            cursor.execute(
                """
                SELECT lb.batch_id, b.batch_name, p.phase_name
                FROM learner_batches lb
                INNER JOIN batches b ON b.batch_id = lb.batch_id
                INNER JOIN phases p ON p.phase_id = b.phase_id
                WHERE lb.learner_id = %s
                  AND lb.batch_id = %s
                  AND lb.status = 'ACTIVE'
                  AND b.is_active = TRUE
                LIMIT 1
                FOR UPDATE
                """,
                (g.learner_id, parsed_batch_id),
            )
        else:
            cursor.execute(
                """
                SELECT lb.batch_id, b.batch_name, p.phase_name
                FROM learner_batches lb
                INNER JOIN batches b ON b.batch_id = lb.batch_id
                INNER JOIN phases p ON p.phase_id = b.phase_id
                WHERE lb.learner_id = %s
                  AND lb.status = 'ACTIVE'
                  AND b.is_active = TRUE
                ORDER BY lb.enrollment_date DESC
                LIMIT 1
                FOR UPDATE
                """,
                (g.learner_id,),
            )

        enrollment = cursor.fetchone()
        if not enrollment:
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "No active batch enrollment found for your learner account."
                    }
                ),
                400,
            )

        batch_id = enrollment["batch_id"]

        # The enrollment row lock serializes leave submissions and reviews.
        cursor.execute(
            """
            SELECT leave_id, leave_status, start_date, end_date
            FROM leave_applications
            WHERE learner_id = %s
              AND batch_id = %s
              AND leave_status IN ('PENDING', 'APPROVED')
              AND start_date <= %s
              AND end_date >= %s
            LIMIT 1
            """,
            (g.learner_id, batch_id, end_date, start_date),
        )
        overlap = cursor.fetchone()
        if overlap:
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": (
                            f"You already have a {overlap['leave_status']} leave application "
                            f"(#{overlap['leave_id']}) overlapping {_format_iso(overlap['start_date'])} "
                            f"to {_format_iso(overlap['end_date'])}."
                        )
                    }
                ),
                409,
            )

        cursor.execute(
            """
            SELECT permission_id, start_date, end_date
            FROM official_leave_permissions
            WHERE learner_id = %s
              AND batch_id = %s
              AND start_date <= %s
              AND end_date >= %s
            LIMIT 1
            FOR UPDATE
            """,
            (g.learner_id, batch_id, end_date, start_date),
        )
        permission_overlap = cursor.fetchone()
        if permission_overlap:
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": (
                            "An official leave permission already covers part of "
                            f"this date range ({_format_iso(permission_overlap['start_date'])} "
                            f"to {_format_iso(permission_overlap['end_date'])})."
                        )
                    }
                ),
                409,
            )

        cursor.execute(
            """
            INSERT INTO leave_applications (
                learner_id,
                batch_id,
                start_date,
                end_date,
                leave_reason,
                leave_status
            )
            VALUES (%s, %s, %s, %s, %s, 'PENDING')
            """,
            (g.learner_id, batch_id, start_date, end_date, leave_reason),
        )
        leave_id = cursor.lastrowid
        connection.commit()

        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                la.batch_id,
                b.batch_name,
                p.phase_name,
                la.start_date,
                la.end_date,
                la.leave_reason,
                la.leave_status,
                la.applied_at
            FROM leave_applications la
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE la.leave_id = %s
            LIMIT 1
            """,
            (leave_id,),
        )
        created = cursor.fetchone()

        return (
            jsonify(
                {
                    "message": "Leave application submitted successfully and is pending review.",
                    "leave_application": {
                        "leave_id": created["leave_id"],
                        "learner_id": created["learner_id"],
                        "batch_id": created["batch_id"],
                        "batch_name": created["batch_name"],
                        "phase_name": created["phase_name"],
                        "start_date": _format_iso(created["start_date"]),
                        "end_date": _format_iso(created["end_date"]),
                        "leave_reason": created["leave_reason"],
                        "leave_status": created["leave_status"],
                        "applied_at": _format_iso(created["applied_at"]),
                    },
                }
            ),
            201,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to submit leave application."}), 500
    finally:
        _close_db(cursor, connection)


@learner_bp.route("/leave", methods=["GET"])
@learner_required
def get_learner_leaves():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                l.learner_id,
                l.learner_code,
                u.full_name,
                u.email,
                lb.batch_id,
                b.batch_name,
                p.phase_id,
                p.phase_name
            FROM learners l
            INNER JOIN users u ON u.user_id = l.user_id
            LEFT JOIN learner_batches lb
                ON lb.learner_id = l.learner_id AND lb.status = 'ACTIVE'
            LEFT JOIN batches b ON b.batch_id = lb.batch_id
            LEFT JOIN phases p ON p.phase_id = b.phase_id
            WHERE l.learner_id = %s
            LIMIT 1
            """,
            (g.learner_id,),
        )
        profile = cursor.fetchone()

        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                la.batch_id,
                b.batch_name,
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
            LEFT JOIN users ru ON ru.user_id = la.reviewed_by
            WHERE la.learner_id = %s
            ORDER BY la.applied_at DESC, la.leave_id DESC
            """,
            (g.learner_id,),
        )
        leave_rows = cursor.fetchall()

        cursor.execute(
            """
            SELECT
                olp.permission_id,
                olp.batch_id,
                b.batch_name,
                p.phase_name,
                olp.start_date,
                olp.end_date,
                olp.reason,
                olp.approved_by_name,
                olp.approval_reference,
                olp.recorded_at,
                ru.full_name AS recorded_by_name
            FROM official_leave_permissions olp
            INNER JOIN batches b ON b.batch_id = olp.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            INNER JOIN users ru ON ru.user_id = olp.recorded_by
            WHERE olp.learner_id = %s
            ORDER BY olp.recorded_at DESC, olp.permission_id DESC
            """,
            (g.learner_id,),
        )
        official_rows = cursor.fetchall()

        return (
            jsonify(
                {
                    "learner": {
                        "learner_id": profile["learner_id"],
                        "student_id": profile["learner_code"]
                        or str(profile["learner_id"]),
                        "name": profile["full_name"],
                        "email": profile["email"],
                        "batch_id": profile["batch_id"],
                        "batch_name": profile["batch_name"],
                        "phase_name": profile["phase_name"],
                    },
                    "leave_applications": [
                        {
                            "leave_id": r["leave_id"],
                            "learner_id": r["learner_id"],
                            "batch_id": r["batch_id"],
                            "batch_name": r["batch_name"],
                            "phase_name": r["phase_name"],
                            "start_date": _format_iso(r["start_date"]),
                            "end_date": _format_iso(r["end_date"]),
                            "leave_reason": r["leave_reason"],
                            "leave_status": r["leave_status"],
                            "applied_at": _format_iso(r["applied_at"]),
                            "reviewed_at": _format_iso(r["reviewed_at"]),
                            "reviewer_remarks": r["reviewer_remarks"],
                            "reviewer_name": r["reviewer_name"],
                        }
                        for r in leave_rows
                    ],
                    "official_permissions": [
                        {
                            "permission_id": o["permission_id"],
                            "batch_id": o["batch_id"],
                            "batch_name": o["batch_name"],
                            "phase_name": o["phase_name"],
                            "start_date": _format_iso(o["start_date"]),
                            "end_date": _format_iso(o["end_date"]),
                            "reason": o["reason"],
                            "approved_by_name": o["approved_by_name"],
                            "approval_reference": o["approval_reference"],
                            "recorded_by_name": o["recorded_by_name"],
                            "recorded_at": _format_iso(o["recorded_at"]),
                        }
                        for o in official_rows
                    ],
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch learner leave history."}), 500
    finally:
        _close_db(cursor, connection)


@learner_bp.route("/leave/<int:leave_id>", methods=["GET"])
@learner_required
def get_learner_leave_detail(leave_id):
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
                la.batch_id,
                b.batch_name,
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
            LEFT JOIN users ru ON ru.user_id = la.reviewed_by
            WHERE la.leave_id = %s
            LIMIT 1
            """,
            (leave_id,),
        )
        row = cursor.fetchone()
        if not row:
            return jsonify({"error": "Leave application not found."}), 404

        if row["learner_id"] != g.learner_id:
            return (
                jsonify(
                    {
                        "error": "Forbidden. You cannot view another learner's leave application."
                    }
                ),
                403,
            )

        return (
            jsonify(
                {
                    "leave_application": {
                        "leave_id": row["leave_id"],
                        "learner_id": row["learner_id"],
                        "batch_id": row["batch_id"],
                        "batch_name": row["batch_name"],
                        "phase_name": row["phase_name"],
                        "start_date": _format_iso(row["start_date"]),
                        "end_date": _format_iso(row["end_date"]),
                        "leave_reason": row["leave_reason"],
                        "leave_status": row["leave_status"],
                        "applied_at": _format_iso(row["applied_at"]),
                        "reviewed_at": _format_iso(row["reviewed_at"]),
                        "reviewer_remarks": row["reviewer_remarks"],
                        "reviewer_name": row["reviewer_name"],
                    }
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch leave application."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# ADMIN LEAVE MANAGEMENT & OFFICIAL PERMISSIONS APIs
# ============================================================


@admin_leave_bp.route("/leave-requests", methods=["GET"])
@admin_required
def admin_list_leave_requests():
    raw_batch_id = request.args.get("batch_id")
    raw_status = request.args.get("leave_status")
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
            return jsonify({"error": "Invalid leave_status filter."}), 400

    search_term = raw_search.strip() if raw_search and raw_search.strip() else None

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        where_clauses = ["1=1"]
        params = []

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
                la.reviewed_by,
                la.reviewed_at,
                la.reviewer_remarks,
                ru.full_name AS reviewer_name
            FROM leave_applications la
            INNER JOIN learners l ON l.learner_id = la.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            LEFT JOIN users ru ON ru.user_id = la.reviewed_by
            WHERE {where_sql}
            ORDER BY (la.leave_status = 'PENDING') DESC, la.applied_at DESC, la.leave_id DESC
            """,
            tuple(params),
        )
        rows = cursor.fetchall()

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
                            "start_date": _format_iso(r["start_date"]),
                            "end_date": _format_iso(r["end_date"]),
                            "leave_reason": r["leave_reason"],
                            "leave_status": r["leave_status"],
                            "applied_at": _format_iso(r["applied_at"]),
                            "reviewed_by": r["reviewed_by"],
                            "reviewer_name": r["reviewer_name"],
                            "reviewed_at": _format_iso(r["reviewed_at"]),
                            "reviewer_remarks": r["reviewer_remarks"],
                        }
                        for r in rows
                    ],
                    "total_requests": len(rows),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch leave requests."}), 500
    finally:
        _close_db(cursor, connection)


@admin_leave_bp.route("/leave-requests/<int:leave_id>/decision", methods=["PUT"])
@admin_required
def decide_leave_request(leave_id):
    if leave_id <= 0:
        return jsonify({"error": "Invalid leave_id."}), 400

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    raw_decision = data.get("decision")
    if not isinstance(raw_decision, str) or not raw_decision.strip():
        return jsonify({"error": "decision is required (APPROVED or REJECTED)."}), 400

    decision = raw_decision.strip().upper()
    if decision not in VALID_DECISIONS:
        return jsonify({"error": "decision must be APPROVED or REJECTED."}), 400

    raw_remarks = data.get("reviewer_remarks")
    reviewer_remarks = (
        str(raw_remarks).strip()
        if raw_remarks is not None and str(raw_remarks).strip() != ""
        else None
    )

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                la.batch_id,
                la.leave_status,
                la.start_date,
                la.end_date,
                la.leave_reason,
                u.full_name AS learner_name,
                b.batch_name,
                p.phase_name
            FROM leave_applications la
            INNER JOIN learners l ON l.learner_id = la.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE la.leave_id = %s
            LIMIT 1
            """,
            (leave_id,),
        )
        leave_row = cursor.fetchone()
        if not leave_row:
            connection.rollback()
            return jsonify({"error": "Leave application not found."}), 404

        cursor.execute(
            """
            SELECT enrollment_id, status
            FROM learner_batches
            WHERE learner_id = %s
              AND batch_id = %s
            LIMIT 1
            FOR UPDATE
            """,
            (leave_row["learner_id"], leave_row["batch_id"]),
        )
        enrollment = cursor.fetchone()
        if decision == "APPROVED" and (
            not enrollment or enrollment["status"] != "ACTIVE"
        ):
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "The learner is no longer actively enrolled in this batch. The leave decision was not saved."
                    }
                ),
                409,
            )

        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                la.batch_id,
                la.leave_status,
                la.start_date,
                la.end_date,
                la.leave_reason,
                u.full_name AS learner_name,
                b.batch_name,
                p.phase_name
            FROM leave_applications la
            INNER JOIN learners l ON l.learner_id = la.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE la.leave_id = %s
            LIMIT 1
            FOR UPDATE
            """,
            (leave_id,),
        )
        leave_row = cursor.fetchone()
        if not leave_row:
            connection.rollback()
            return jsonify({"error": "Leave application not found."}), 404

        if leave_row["leave_status"] != "PENDING":
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": (
                            f"Leave application #{leave_id} is already {leave_row['leave_status']} "
                            "and cannot be modified."
                        )
                    }
                ),
                409,
            )

        if decision == "APPROVED":
            cursor.execute(
                """
                SELECT leave_id
                FROM leave_applications
                WHERE learner_id = %s
                  AND batch_id = %s
                  AND leave_id <> %s
                  AND leave_status = 'APPROVED'
                  AND start_date <= %s
                  AND end_date >= %s
                LIMIT 1
                FOR UPDATE
                """,
                (
                    leave_row["learner_id"],
                    leave_row["batch_id"],
                    leave_id,
                    leave_row["end_date"],
                    leave_row["start_date"],
                ),
            )
            overlapping_approval = cursor.fetchone()
            if overlapping_approval:
                connection.rollback()
                return (
                    jsonify(
                        {
                            "error": (
                                "This application overlaps already approved leave "
                                f"application #{overlapping_approval['leave_id']}. "
                                "The decision was not saved."
                            )
                        }
                    ),
                    409,
                )

            cursor.execute(
                """
                SELECT permission_id
                FROM official_leave_permissions
                WHERE learner_id = %s
                  AND batch_id = %s
                  AND start_date <= %s
                  AND end_date >= %s
                LIMIT 1
                FOR UPDATE
                """,
                (
                    leave_row["learner_id"],
                    leave_row["batch_id"],
                    leave_row["end_date"],
                    leave_row["start_date"],
                ),
            )
            overlapping_permission = cursor.fetchone()
            if overlapping_permission:
                connection.rollback()
                return (
                    jsonify(
                        {
                            "error": (
                                "This application overlaps official leave permission "
                                f"#{overlapping_permission['permission_id']}. "
                                "The decision was not saved."
                            )
                        }
                    ),
                    409,
                )

            sync_error = _sync_leave_attendance(
                cursor,
                leave_row["learner_id"],
                leave_row["batch_id"],
                leave_row["start_date"],
                leave_row["end_date"],
                "Approved leave application",
                leave_id,
            )
            if sync_error:
                connection.rollback()
                return jsonify({"error": sync_error}), 409

        cursor.execute(
            """
            UPDATE leave_applications
            SET leave_status = %s,
                reviewed_by = %s,
                reviewed_at = NOW(),
                reviewer_remarks = %s
            WHERE leave_id = %s
            """,
            (decision, g.user_id, reviewer_remarks, leave_id),
        )
        connection.commit()

        cursor.execute(
            """
            SELECT leave_status, reviewed_by, reviewed_at, reviewer_remarks
            FROM leave_applications
            WHERE leave_id = %s
            LIMIT 1
            """,
            (leave_id,),
        )
        updated = cursor.fetchone()

        return (
            jsonify(
                {
                    "message": f"Leave application #{leave_id} {decision.lower()}.",
                    "leave_application": {
                        "leave_id": leave_id,
                        "learner_id": leave_row["learner_id"],
                        "learner_name": leave_row["learner_name"],
                        "batch_id": leave_row["batch_id"],
                        "batch_name": leave_row["batch_name"],
                        "phase_name": leave_row["phase_name"],
                        "start_date": _format_iso(leave_row["start_date"]),
                        "end_date": _format_iso(leave_row["end_date"]),
                        "leave_reason": leave_row["leave_reason"],
                        "leave_status": updated["leave_status"],
                        "reviewed_by": updated["reviewed_by"],
                        "reviewer_name": g.current_user["full_name"],
                        "reviewed_at": _format_iso(updated["reviewed_at"]),
                        "reviewer_remarks": updated["reviewer_remarks"],
                    },
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to record leave decision."}), 500
    finally:
        _close_db(cursor, connection)


@admin_leave_bp.route("/official-leave-permissions", methods=["GET"])
@admin_required
def list_official_leave_permissions():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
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
                olp.recorded_by,
                ru.full_name AS recorded_by_name,
                olp.approval_reference,
                olp.recorded_at
            FROM official_leave_permissions olp
            INNER JOIN learners l ON l.learner_id = olp.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = olp.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            INNER JOIN users ru ON ru.user_id = olp.recorded_by
            ORDER BY olp.recorded_at DESC, olp.permission_id DESC
            """
        )
        rows = cursor.fetchall()

        return (
            jsonify(
                {
                    "official_permissions": [
                        {
                            "permission_id": r["permission_id"],
                            "learner_id": r["learner_id"],
                            "student_id": r["learner_code"] or str(r["learner_id"]),
                            "learner_name": r["learner_name"],
                            "learner_email": r["learner_email"],
                            "batch_id": r["batch_id"],
                            "batch_name": r["batch_name"],
                            "phase_name": r["phase_name"],
                            "start_date": _format_iso(r["start_date"]),
                            "end_date": _format_iso(r["end_date"]),
                            "reason": r["reason"],
                            "approved_by_name": r["approved_by_name"],
                            "recorded_by": r["recorded_by"],
                            "recorded_by_name": r["recorded_by_name"],
                            "approval_reference": r["approval_reference"],
                            "recorded_at": _format_iso(r["recorded_at"]),
                        }
                        for r in rows
                    ],
                    "total_permissions": len(rows),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch official leave permissions."}), 500
    finally:
        _close_db(cursor, connection)


@admin_leave_bp.route("/official-leave-permissions", methods=["POST"])
@admin_required
def create_official_leave_permission():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    try:
        learner_id = int(data.get("learner_id"))
        batch_id = int(data.get("batch_id"))
        if learner_id <= 0 or batch_id <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "Valid learner_id and batch_id are required."}), 400

    start_date, start_err = _parse_date(data.get("start_date"), "start_date")
    if start_err:
        return jsonify({"error": start_err}), 400

    end_date, end_err = _parse_date(data.get("end_date"), "end_date")
    if end_err:
        return jsonify({"error": end_err}), 400

    if start_date > end_date:
        return jsonify({"error": "start_date cannot be after end_date."}), 400

    raw_approved_by = data.get("approved_by_name")
    if not isinstance(raw_approved_by, str) or not raw_approved_by.strip():
        return jsonify({"error": "approved_by_name is required (e.g. Ravi Kanth Sir)."}), 400
    approved_by_name = raw_approved_by.strip()

    raw_reason = data.get("reason")
    reason = (
        str(raw_reason).strip()
        if raw_reason is not None and str(raw_reason).strip() != ""
        else None
    )

    raw_ref = data.get("approval_reference")
    approval_reference = (
        str(raw_ref).strip()
        if raw_ref is not None and str(raw_ref).strip() != ""
        else None
    )

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT lb.enrollment_id, u.full_name AS learner_name, b.batch_name, p.phase_name
            FROM learner_batches lb
            INNER JOIN learners l ON l.learner_id = lb.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = lb.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE lb.learner_id = %s
              AND lb.batch_id = %s
              AND lb.status = 'ACTIVE'
              AND b.is_active = TRUE
            LIMIT 1
            FOR UPDATE
            """,
            (learner_id, batch_id),
        )
        enrollment = cursor.fetchone()
        if not enrollment:
            connection.rollback()
            return (
                jsonify(
                    {"error": "Learner is not actively enrolled in the selected batch."}
                ),
                400,
            )

        cursor.execute(
            """
            SELECT leave_id
            FROM leave_applications
            WHERE learner_id = %s
              AND batch_id = %s
              AND leave_status = 'APPROVED'
              AND start_date <= %s
              AND end_date >= %s
            LIMIT 1
            FOR UPDATE
            """,
            (learner_id, batch_id, end_date, start_date),
        )
        overlapping_application = cursor.fetchone()
        if overlapping_application:
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": (
                            "An approved learner leave application already overlaps "
                            "this official permission (application "
                            f"#{overlapping_application['leave_id']})."
                        )
                    }
                ),
                409,
            )

        cursor.execute(
            """
            SELECT permission_id
            FROM official_leave_permissions
            WHERE learner_id = %s
              AND batch_id = %s
              AND start_date <= %s
              AND end_date >= %s
            LIMIT 1
            """,
            (learner_id, batch_id, end_date, start_date),
        )
        if cursor.fetchone():
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "An overlapping official leave permission already exists for this learner and date range."
                    }
                ),
                409,
            )

        cursor.execute(
            """
            INSERT INTO official_leave_permissions (
                learner_id,
                batch_id,
                start_date,
                end_date,
                reason,
                approved_by_name,
                recorded_by,
                approval_reference
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                learner_id,
                batch_id,
                start_date,
                end_date,
                reason,
                approved_by_name,
                g.user_id,
                approval_reference,
            ),
        )
        permission_id = cursor.lastrowid
        sync_error = _sync_leave_attendance(
            cursor,
            learner_id,
            batch_id,
            start_date,
            end_date,
            "Official leave permission",
            permission_id,
        )
        if sync_error:
            connection.rollback()
            return jsonify({"error": sync_error}), 409

        connection.commit()

        cursor.execute(
            """
            SELECT recorded_at
            FROM official_leave_permissions
            WHERE permission_id = %s
            LIMIT 1
            """,
            (permission_id,),
        )
        created = cursor.fetchone()

        return (
            jsonify(
                {
                    "message": "Official leave permission recorded successfully.",
                    "official_permission": {
                        "permission_id": permission_id,
                        "learner_id": learner_id,
                        "learner_name": enrollment["learner_name"],
                        "batch_id": batch_id,
                        "batch_name": enrollment["batch_name"],
                        "phase_name": enrollment["phase_name"],
                        "start_date": _format_iso(start_date),
                        "end_date": _format_iso(end_date),
                        "reason": reason,
                        "approved_by_name": approved_by_name,
                        "recorded_by": g.user_id,
                        "recorded_by_name": g.current_user["full_name"],
                        "approval_reference": approval_reference,
                        "recorded_at": _format_iso(created["recorded_at"])
                        if created
                        else None,
                    },
                }
            ),
            201,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to record official leave permission."}), 500
    finally:
        _close_db(cursor, connection)


@admin_leave_bp.route("/learners", methods=["GET"])
@admin_required
def admin_list_enrolled_learners():
    """Lookup active batches and enrolled learners for official permission entry."""
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT
                l.learner_id,
                l.learner_code,
                u.full_name,
                u.email,
                lb.batch_id,
                b.batch_name,
                p.phase_name
            FROM learner_batches lb
            INNER JOIN learners l ON l.learner_id = lb.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = lb.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE lb.status = 'ACTIVE'
              AND u.is_active = TRUE
            ORDER BY p.phase_id ASC, b.batch_id ASC, u.full_name ASC
            """
        )
        rows = cursor.fetchall()
        return (
            jsonify(
                {
                    "learners": [
                        {
                            "learner_id": r["learner_id"],
                            "student_id": r["learner_code"] or str(r["learner_id"]),
                            "name": r["full_name"],
                            "email": r["email"],
                            "batch_id": r["batch_id"],
                            "batch_name": r["batch_name"],
                            "phase_name": r["phase_name"],
                        }
                        for r in rows
                    ]
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch enrolled learners."}), 500
    finally:
        _close_db(cursor, connection)

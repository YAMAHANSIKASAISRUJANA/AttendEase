from datetime import date, datetime
import re
import secrets

import bcrypt
import mysql.connector
from flask import Blueprint, g, jsonify, request

from config.database import get_db_connection
from middleware.auth import admin_required

admin_bp = Blueprint("admin_bp", __name__, url_prefix="/api/admin")

EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PHONE_PATTERN = re.compile(r"^[0-9+\-\s]{7,20}$")
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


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


def _parse_optional_date(raw_value, field_name):
    if raw_value is None or str(raw_value).strip() == "":
        return None, None
    val = str(raw_value).strip()
    if not DATE_PATTERN.match(val):
        return None, f"{field_name} must be in YYYY-MM-DD format."
    try:
        return datetime.strptime(val, "%Y-%m-%d").date(), None
    except ValueError:
        return None, f"{field_name} is not a valid calendar date."


def _clean_optional_str(value):
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None


def _hash_password(raw_password):
    secret = (
        raw_password
        if isinstance(raw_password, str) and raw_password.strip()
        else secrets.token_urlsafe(24)
    )
    return bcrypt.hashpw(secret.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _record_activity(cursor, actor_user_id, message):
    cursor.execute(
        """
        INSERT INTO activity_log (actor_user_id, message)
        VALUES (%s, %s)
        """,
        (actor_user_id, message[:255]),
    )


def _fetch_batch_detail(cursor, batch_id):
    cursor.execute(
        """
        SELECT
            b.batch_id,
            b.phase_id,
            p.phase_name,
            b.batch_name,
            b.batch_code,
            b.course_name,
            b.start_date,
            b.end_date,
            b.is_active,
            b.created_at,
            (
                SELECT COUNT(*)
                FROM learner_batches lb
                INNER JOIN learners l ON l.learner_id = lb.learner_id
                INNER JOIN users lu ON lu.user_id = l.user_id
                WHERE lb.batch_id = b.batch_id
                  AND lb.status = 'ACTIVE'
                  AND lu.is_active = TRUE
            ) AS learner_count
        FROM batches b
        INNER JOIN phases p ON p.phase_id = b.phase_id
        WHERE b.batch_id = %s
        LIMIT 1
        """,
        (batch_id,),
    )
    row = cursor.fetchone()
    if not row:
        return None

    cursor.execute(
        """
        SELECT
            t.trainer_id,
            u.full_name AS name,
            u.email,
            t.employee_code
        FROM trainer_batches tb
        INNER JOIN trainers t ON t.trainer_id = tb.trainer_id
        INNER JOIN users u ON u.user_id = t.user_id
        WHERE tb.batch_id = %s
          AND tb.is_active = TRUE
        ORDER BY u.full_name ASC
        """,
        (batch_id,),
    )
    trainers = cursor.fetchall()

    return {
        "batch_id": row["batch_id"],
        "phase_id": row["phase_id"],
        "phase_name": row["phase_name"],
        "batch_name": row["batch_name"],
        "batch_code": row["batch_code"] or f"P{row['phase_id']}-B{row['batch_id']}",
        "course_name": row["course_name"] or row["phase_name"],
        "start_date": _format_iso(row["start_date"]),
        "end_date": _format_iso(row["end_date"]),
        "is_active": bool(row["is_active"]),
        "learner_count": int(row["learner_count"] or 0),
        "trainer_ids": [t["trainer_id"] for t in trainers],
        "trainers": [
            {
                "trainer_id": t["trainer_id"],
                "name": t["name"],
                "email": t["email"],
                "employee_code": t["employee_code"],
            }
            for t in trainers
        ],
        "created_at": _format_iso(row["created_at"]),
    }


def _sync_batch_trainers(cursor, batch_id, trainer_ids):
    if trainer_ids is None:
        return None

    if not isinstance(trainer_ids, list):
        return "trainer_ids must be a list of trainer IDs."

    parsed_ids = []
    for raw_tid in trainer_ids:
        try:
            tid = int(raw_tid)
            if tid <= 0:
                raise ValueError
            if tid not in parsed_ids:
                parsed_ids.append(tid)
        except (TypeError, ValueError):
            return "All trainer_ids must be positive integers."

    if parsed_ids:
        placeholders = ", ".join(["%s"] * len(parsed_ids))
        cursor.execute(
            f"SELECT trainer_id FROM trainers WHERE trainer_id IN ({placeholders})",
            tuple(parsed_ids),
        )
        found_ids = {r["trainer_id"] for r in cursor.fetchall()}
        missing = [tid for tid in parsed_ids if tid not in found_ids]
        if missing:
            return f"Unknown trainer_id(s): {', '.join(map(str, missing))}."

    if parsed_ids:
        placeholders = ", ".join(["%s"] * len(parsed_ids))
        cursor.execute(
            f"""
            UPDATE trainer_batches
            SET is_active = FALSE
            WHERE batch_id = %s
              AND trainer_id NOT IN ({placeholders})
            """,
            (batch_id, *parsed_ids),
        )
        for tid in parsed_ids:
            cursor.execute(
                """
                INSERT INTO trainer_batches (trainer_id, batch_id, is_active)
                VALUES (%s, %s, TRUE)
                ON DUPLICATE KEY UPDATE is_active = TRUE
                """,
                (tid, batch_id),
            )
    else:
        cursor.execute(
            "UPDATE trainer_batches SET is_active = FALSE WHERE batch_id = %s",
            (batch_id,),
        )
    return None


def _sync_trainer_batches(cursor, trainer_id, batch_ids):
    if batch_ids is None:
        return None

    if not isinstance(batch_ids, list):
        return "batch_ids must be a list of batch IDs."

    parsed_ids = []
    for raw_bid in batch_ids:
        try:
            bid = int(raw_bid)
            if bid <= 0:
                raise ValueError
            if bid not in parsed_ids:
                parsed_ids.append(bid)
        except (TypeError, ValueError):
            return "All batch_ids must be positive integers."

    if parsed_ids:
        placeholders = ", ".join(["%s"] * len(parsed_ids))
        cursor.execute(
            f"SELECT batch_id FROM batches WHERE batch_id IN ({placeholders})",
            tuple(parsed_ids),
        )
        found_ids = {r["batch_id"] for r in cursor.fetchall()}
        missing = [bid for bid in parsed_ids if bid not in found_ids]
        if missing:
            return f"Unknown batch_id(s): {', '.join(map(str, missing))}."

    if parsed_ids:
        placeholders = ", ".join(["%s"] * len(parsed_ids))
        cursor.execute(
            f"""
            UPDATE trainer_batches
            SET is_active = FALSE
            WHERE trainer_id = %s
              AND batch_id NOT IN ({placeholders})
            """,
            (trainer_id, *parsed_ids),
        )
        for bid in parsed_ids:
            cursor.execute(
                """
                INSERT INTO trainer_batches (trainer_id, batch_id, is_active)
                VALUES (%s, %s, TRUE)
                ON DUPLICATE KEY UPDATE is_active = TRUE
                """,
                (trainer_id, bid),
            )
    else:
        cursor.execute(
            "UPDATE trainer_batches SET is_active = FALSE WHERE trainer_id = %s",
            (trainer_id,),
        )
    return None


def _fetch_trainer_detail(cursor, trainer_id):
    cursor.execute(
        """
        SELECT
            t.trainer_id,
            u.user_id,
            u.full_name,
            u.email,
            u.phone,
            u.is_active,
            u.created_at,
            t.employee_code,
            t.specialization,
            t.joining_date
        FROM trainers t
        INNER JOIN users u ON u.user_id = t.user_id
        WHERE t.trainer_id = %s
        LIMIT 1
        """,
        (trainer_id,),
    )
    row = cursor.fetchone()
    if not row:
        return None

    cursor.execute(
        """
        SELECT
            b.batch_id,
            b.batch_name,
            b.batch_code,
            p.phase_name
        FROM trainer_batches tb
        INNER JOIN batches b ON b.batch_id = tb.batch_id
        INNER JOIN phases p ON p.phase_id = b.phase_id
        WHERE tb.trainer_id = %s
          AND tb.is_active = TRUE
        ORDER BY p.phase_id ASC, b.batch_id ASC
        """,
        (trainer_id,),
    )
    batches = cursor.fetchall()

    return {
        "trainer_id": row["trainer_id"],
        "user_id": row["user_id"],
        "employee_code": row["employee_code"] or f"TR-{row['trainer_id']:03d}",
        "name": row["full_name"],
        "email": row["email"],
        "phone": row["phone"] or "",
        "specialization": row["specialization"] or "",
        "joining_date": _format_iso(row["joining_date"]),
        "is_active": bool(row["is_active"]),
        "batch_ids": [b["batch_id"] for b in batches],
        "batches": [
            {
                "batch_id": b["batch_id"],
                "batch_name": b["batch_name"],
                "batch_code": b["batch_code"] or f"{b['phase_name']} - {b['batch_name']}",
                "phase_name": b["phase_name"],
            }
            for b in batches
        ],
        "created_at": _format_iso(row["created_at"]),
    }


def _fetch_learner_detail(cursor, learner_id):
    cursor.execute(
        """
        SELECT
            l.learner_id,
            l.user_id,
            l.learner_code,
            u.full_name,
            u.email,
            COALESCE(NULLIF(l.phone, ''), u.phone, '') AS phone,
            u.is_active,
            l.parent_name,
            l.parent_phone,
            l.branch,
            l.academic_year,
            l.college,
            lb.batch_id,
            lb.status AS enrollment_status,
            lb.enrollment_date,
            b.batch_name,
            b.batch_code,
            p.phase_name
        FROM learners l
        INNER JOIN users u ON u.user_id = l.user_id
        LEFT JOIN learner_batches lb
            ON lb.learner_id = l.learner_id
           AND lb.status = 'ACTIVE'
        LEFT JOIN batches b ON b.batch_id = lb.batch_id
        LEFT JOIN phases p ON p.phase_id = b.phase_id
        WHERE l.learner_id = %s
        ORDER BY lb.enrollment_date DESC, lb.enrollment_id DESC
        LIMIT 1
        """,
        (learner_id,),
    )
    row = cursor.fetchone()
    if not row:
        return None

    return {
        "learner_id": row["learner_id"],
        "user_id": row["user_id"],
        "student_id": row["learner_code"] or str(row["learner_id"]),
        "reg_no": row["learner_code"] or str(row["learner_id"]),
        "name": row["full_name"],
        "email": row["email"],
        "phone": row["phone"] or "",
        "is_active": bool(row["is_active"]),
        "batch_id": row["batch_id"],
        "batch_name": row["batch_name"],
        "batch_code": row["batch_code"],
        "phase_name": row["phase_name"],
        "enrollment_status": row["enrollment_status"],
        "enrollment_date": _format_iso(row["enrollment_date"]),
        "parent_name": row["parent_name"] or "",
        "parent_phone": row["parent_phone"] or "",
        "branch": row["branch"] or "",
        "academic_year": row["academic_year"] or "",
        "college": row["college"] or "",
    }


# ============================================================
# 1. ADMIN DASHBOARD SUMMARY
# ============================================================


@admin_bp.route("/dashboard/summary", methods=["GET"])
@admin_required
def admin_dashboard_summary():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                (SELECT COUNT(*) FROM learners l INNER JOIN users u ON u.user_id = l.user_id) AS total_learners,
                (SELECT COUNT(*) FROM learners l INNER JOIN users u ON u.user_id = l.user_id WHERE u.is_active = TRUE) AS active_learners,
                (SELECT COUNT(*) FROM trainers t INNER JOIN users u ON u.user_id = t.user_id) AS total_trainers,
                (SELECT COUNT(*) FROM trainers t INNER JOIN users u ON u.user_id = t.user_id WHERE u.is_active = TRUE) AS active_trainers,
                (SELECT COUNT(*) FROM batches) AS total_batches,
                (SELECT COUNT(*) FROM batches WHERE is_active = TRUE) AS active_batches,
                (SELECT COUNT(*) FROM leave_applications WHERE leave_status = 'PENDING') AS pending_leaves_count
            """
        )
        counts = cursor.fetchone() or {}

        cursor.execute(
            """
            SELECT attendance_status, COUNT(*) AS cnt
            FROM attendance
            WHERE attendance_date = CURDATE()
            GROUP BY attendance_status
            """
        )
        today_map = {r["attendance_status"]: int(r["cnt"] or 0) for r in cursor.fetchall()}

        present_today = today_map.get("PRESENT", 0)
        absent_today = today_map.get("ABSENT", 0)
        late_today = today_map.get("LATE", 0)
        on_leave_today = today_map.get("ON_LEAVE", 0)
        eligible_today = present_today + absent_today + late_today
        attendance_pct = (
            round(((present_today + late_today) / eligible_today) * 100, 1)
            if eligible_today > 0
            else 0.0
        )

        cursor.execute(
            """
            SELECT
                attendance_date,
                SUM(attendance_status = 'PRESENT') AS present_count,
                SUM(attendance_status = 'ABSENT') AS absent_count,
                SUM(attendance_status = 'LATE') AS late_count,
                SUM(attendance_status = 'ON_LEAVE') AS on_leave_count,
                ROUND(
                    (
                        SUM(attendance_status IN ('PRESENT', 'LATE'))
                        / NULLIF(SUM(attendance_status IN ('PRESENT', 'ABSENT', 'LATE')), 0)
                    ) * 100,
                    1
                ) AS rate
            FROM attendance
            WHERE attendance_date >= CURDATE() - INTERVAL 6 DAY
            GROUP BY attendance_date
            ORDER BY attendance_date ASC
            """
        )
        trend_rows = cursor.fetchall()

        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                b.batch_name,
                p.phase_name,
                la.start_date,
                la.end_date,
                la.leave_reason,
                la.applied_at
            FROM leave_applications la
            INNER JOIN learners l ON l.learner_id = la.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            INNER JOIN batches b ON b.batch_id = la.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE la.leave_status = 'PENDING'
            ORDER BY la.applied_at DESC, la.leave_id DESC
            LIMIT 10
            """
        )
        pending_leaves = cursor.fetchall()

        cursor.execute(
            """
            SELECT
                a.activity_id,
                a.message,
                a.created_at,
                u.full_name AS actor_name
            FROM activity_log a
            LEFT JOIN users u ON u.user_id = a.actor_user_id
            ORDER BY a.activity_id DESC
            LIMIT 12
            """
        )
        activity_rows = cursor.fetchall()

        return (
            jsonify(
                {
                    "summary": {
                        "total_learners": int(counts.get("total_learners") or 0),
                        "active_learners": int(counts.get("active_learners") or 0),
                        "total_trainers": int(counts.get("total_trainers") or 0),
                        "active_trainers": int(counts.get("active_trainers") or 0),
                        "total_batches": int(counts.get("total_batches") or 0),
                        "active_batches": int(counts.get("active_batches") or 0),
                        "present_today": present_today,
                        "absent_today": absent_today,
                        "late_today": late_today,
                        "on_leave_today": on_leave_today,
                        "attendance_percentage": attendance_pct,
                        "pending_leaves_count": int(counts.get("pending_leaves_count") or 0),
                    },
                    "trend": [
                        {
                            "date": _format_iso(t["attendance_date"]),
                            "present": int(t["present_count"] or 0),
                            "absent": int(t["absent_count"] or 0),
                            "late": int(t["late_count"] or 0),
                            "on_leave": int(t["on_leave_count"] or 0),
                            "rate": float(t["rate"]) if t["rate"] is not None else 0.0,
                        }
                        for t in trend_rows
                    ],
                    "pending_leaves": [
                        {
                            "leave_id": r["leave_id"],
                            "learner_id": r["learner_id"],
                            "student_id": r["learner_code"] or str(r["learner_id"]),
                            "learner_name": r["learner_name"],
                            "batch_name": r["batch_name"],
                            "phase_name": r["phase_name"],
                            "start_date": _format_iso(r["start_date"]),
                            "end_date": _format_iso(r["end_date"]),
                            "leave_reason": r["leave_reason"],
                            "applied_at": _format_iso(r["applied_at"]),
                        }
                        for r in pending_leaves
                    ],
                    "recent_activity": [
                        {
                            "activity_id": r["activity_id"],
                            "message": r["message"],
                            "actor_name": r["actor_name"] or "System",
                            "created_at": _format_iso(r["created_at"]),
                        }
                        for r in activity_rows
                    ],
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch admin dashboard summary."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/phases", methods=["GET"])
@admin_required
def list_phases():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            "SELECT phase_id, phase_name, description FROM phases ORDER BY phase_id ASC"
        )
        return jsonify({"phases": cursor.fetchall()}), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch phases."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 2. BATCH MANAGEMENT
# ============================================================


@admin_bp.route("/batches", methods=["GET"])
@admin_required
def list_admin_batches():
    q = (request.args.get("q") or "").strip()
    status = (request.args.get("status") or "all").strip().lower()
    phase_id = request.args.get("phase_id")

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        sql = """
            SELECT b.batch_id
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE 1=1
        """
        params = []

        if q:
            like = f"%{q}%"
            sql += """
                AND (
                    b.batch_name LIKE %s
                    OR COALESCE(b.batch_code, '') LIKE %s
                    OR COALESCE(b.course_name, '') LIKE %s
                    OR p.phase_name LIKE %s
                )
            """
            params.extend([like, like, like, like])

        if status == "active":
            sql += " AND b.is_active = TRUE"
        elif status == "inactive":
            sql += " AND b.is_active = FALSE"

        if phase_id:
            try:
                pid = int(phase_id)
                sql += " AND b.phase_id = %s"
                params.append(pid)
            except (TypeError, ValueError):
                return jsonify({"error": "Invalid phase_id filter."}), 400

        sql += " ORDER BY p.phase_id ASC, b.batch_id ASC"
        cursor.execute(sql, tuple(params))
        ids = [r["batch_id"] for r in cursor.fetchall()]

        batches = [_fetch_batch_detail(cursor, bid) for bid in ids]
        batches = [b for b in batches if b is not None]
        return jsonify({"batches": batches, "total_batches": len(batches)}), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch batches."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/batches", methods=["POST"])
@admin_required
def create_admin_batch():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    try:
        phase_id = int(data.get("phase_id"))
        if phase_id <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "Valid phase_id is required."}), 400

    batch_name = _clean_optional_str(data.get("batch_name"))
    if not batch_name:
        return jsonify({"error": "batch_name is required."}), 400

    batch_code = _clean_optional_str(data.get("batch_code"))
    course_name = _clean_optional_str(data.get("course_name"))
    start_date, s_err = _parse_optional_date(data.get("start_date"), "start_date")
    if s_err:
        return jsonify({"error": s_err}), 400
    end_date, e_err = _parse_optional_date(data.get("end_date"), "end_date")
    if e_err:
        return jsonify({"error": e_err}), 400
    if start_date and end_date and end_date < start_date:
        return jsonify({"error": "end_date cannot be before start_date."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            "SELECT phase_id, phase_name FROM phases WHERE phase_id = %s LIMIT 1",
            (phase_id,),
        )
        phase = cursor.fetchone()
        if not phase:
            connection.rollback()
            return jsonify({"error": "Selected phase does not exist."}), 404

        cursor.execute(
            """
            SELECT batch_id FROM batches
            WHERE phase_id = %s AND LOWER(batch_name) = LOWER(%s)
            LIMIT 1
            """,
            (phase_id, batch_name),
        )
        if cursor.fetchone():
            connection.rollback()
            return (
                jsonify({"error": "A batch with this name already exists in the selected phase."}),
                409,
            )

        if batch_code:
            cursor.execute(
                "SELECT batch_id FROM batches WHERE LOWER(batch_code) = LOWER(%s) LIMIT 1",
                (batch_code,),
            )
            if cursor.fetchone():
                connection.rollback()
                return jsonify({"error": "A batch with this batch_code already exists."}), 409

        cursor.execute(
            """
            INSERT INTO batches (phase_id, batch_name, batch_code, course_name, start_date, end_date, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, TRUE)
            """,
            (phase_id, batch_name, batch_code, course_name, start_date, end_date),
        )
        batch_id = cursor.lastrowid

        if "trainer_ids" in data:
            sync_err = _sync_batch_trainers(cursor, batch_id, data.get("trainer_ids"))
            if sync_err:
                connection.rollback()
                return jsonify({"error": sync_err}), 400

        _record_activity(
            cursor,
            g.user_id,
            f"Batch '{phase['phase_name']} - {batch_name}' created",
        )
        connection.commit()
        return jsonify({"message": "Batch created successfully.", "batch": _fetch_batch_detail(cursor, batch_id)}), 201
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to create batch."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/batches/<int:batch_id>", methods=["PUT"])
@admin_required
def update_admin_batch(batch_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    try:
        phase_id = int(data.get("phase_id"))
        if phase_id <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "Valid phase_id is required."}), 400

    batch_name = _clean_optional_str(data.get("batch_name"))
    if not batch_name:
        return jsonify({"error": "batch_name is required."}), 400

    batch_code = _clean_optional_str(data.get("batch_code"))
    course_name = _clean_optional_str(data.get("course_name"))
    start_date, s_err = _parse_optional_date(data.get("start_date"), "start_date")
    if s_err:
        return jsonify({"error": s_err}), 400
    end_date, e_err = _parse_optional_date(data.get("end_date"), "end_date")
    if e_err:
        return jsonify({"error": e_err}), 400
    if start_date and end_date and end_date < start_date:
        return jsonify({"error": "end_date cannot be before start_date."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute("SELECT batch_id FROM batches WHERE batch_id = %s LIMIT 1", (batch_id,))
        if not cursor.fetchone():
            connection.rollback()
            return jsonify({"error": "Batch not found."}), 404

        cursor.execute(
            "SELECT phase_id, phase_name FROM phases WHERE phase_id = %s LIMIT 1",
            (phase_id,),
        )
        phase = cursor.fetchone()
        if not phase:
            connection.rollback()
            return jsonify({"error": "Selected phase does not exist."}), 404

        cursor.execute(
            """
            SELECT batch_id FROM batches
            WHERE phase_id = %s AND LOWER(batch_name) = LOWER(%s) AND batch_id <> %s
            LIMIT 1
            """,
            (phase_id, batch_name, batch_id),
        )
        if cursor.fetchone():
            connection.rollback()
            return (
                jsonify({"error": "A batch with this name already exists in the selected phase."}),
                409,
            )

        if batch_code:
            cursor.execute(
                "SELECT batch_id FROM batches WHERE LOWER(batch_code) = LOWER(%s) AND batch_id <> %s LIMIT 1",
                (batch_code, batch_id),
            )
            if cursor.fetchone():
                connection.rollback()
                return jsonify({"error": "A batch with this batch_code already exists."}), 409

        cursor.execute(
            """
            UPDATE batches
            SET phase_id = %s,
                batch_name = %s,
                batch_code = %s,
                course_name = %s,
                start_date = %s,
                end_date = %s
            WHERE batch_id = %s
            """,
            (phase_id, batch_name, batch_code, course_name, start_date, end_date, batch_id),
        )

        if "trainer_ids" in data:
            sync_err = _sync_batch_trainers(cursor, batch_id, data.get("trainer_ids"))
            if sync_err:
                connection.rollback()
                return jsonify({"error": sync_err}), 400

        _record_activity(
            cursor,
            g.user_id,
            f"Batch '{phase['phase_name']} - {batch_name}' updated",
        )
        connection.commit()
        return jsonify({"message": "Batch updated successfully.", "batch": _fetch_batch_detail(cursor, batch_id)}), 200
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update batch."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/batches/<int:batch_id>/status", methods=["PATCH"])
@admin_required
def toggle_admin_batch_status(batch_id):
    data = request.get_json(silent=True) or {}
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT b.batch_id, b.batch_name, b.is_active, p.phase_name
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE b.batch_id = %s
            LIMIT 1
            """,
            (batch_id,),
        )
        batch = cursor.fetchone()
        if not batch:
            connection.rollback()
            return jsonify({"error": "Batch not found."}), 404

        new_active = (
            bool(data["is_active"])
            if "is_active" in data
            else not bool(batch["is_active"])
        )
        cursor.execute(
            "UPDATE batches SET is_active = %s WHERE batch_id = %s",
            (new_active, batch_id),
        )
        _record_activity(
            cursor,
            g.user_id,
            f"Batch '{batch['phase_name']} - {batch['batch_name']}' {'activated' if new_active else 'deactivated'}",
        )
        connection.commit()
        return jsonify({"message": "Batch status updated.", "batch": _fetch_batch_detail(cursor, batch_id)}), 200
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update batch status."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/batches/<int:batch_id>/trainers", methods=["PUT"])
@admin_required
def assign_admin_batch_trainers(batch_id):
    data = request.get_json(silent=True) or {}
    trainer_ids = data.get("trainer_ids", [])

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT b.batch_id, b.batch_name, p.phase_name
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE b.batch_id = %s
            LIMIT 1
            """,
            (batch_id,),
        )
        batch = cursor.fetchone()
        if not batch:
            connection.rollback()
            return jsonify({"error": "Batch not found."}), 404

        sync_err = _sync_batch_trainers(cursor, batch_id, trainer_ids)
        if sync_err:
            connection.rollback()
            return jsonify({"error": sync_err}), 400

        _record_activity(
            cursor,
            g.user_id,
            f"Trainer assignments updated for '{batch['phase_name']} - {batch['batch_name']}'",
        )
        connection.commit()
        return jsonify({"message": "Batch trainers updated.", "batch": _fetch_batch_detail(cursor, batch_id)}), 200
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update batch trainers."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 3. TRAINER MANAGEMENT
# ============================================================


@admin_bp.route("/trainers", methods=["GET"])
@admin_required
def list_admin_trainers():
    q = (request.args.get("q") or "").strip()
    status = (request.args.get("status") or "all").strip().lower()

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        sql = """
            SELECT t.trainer_id
            FROM trainers t
            INNER JOIN users u ON u.user_id = t.user_id
            WHERE 1=1
        """
        params = []
        if q:
            like = f"%{q}%"
            sql += """
                AND (
                    u.full_name LIKE %s
                    OR u.email LIKE %s
                    OR COALESCE(t.employee_code, '') LIKE %s
                    OR COALESCE(t.specialization, '') LIKE %s
                )
            """
            params.extend([like, like, like, like])

        if status == "active":
            sql += " AND u.is_active = TRUE"
        elif status == "inactive":
            sql += " AND u.is_active = FALSE"

        sql += " ORDER BY u.full_name ASC, t.trainer_id ASC"
        cursor.execute(sql, tuple(params))
        ids = [r["trainer_id"] for r in cursor.fetchall()]
        trainers = [_fetch_trainer_detail(cursor, tid) for tid in ids]
        trainers = [t for t in trainers if t is not None]
        return jsonify({"trainers": trainers, "total_trainers": len(trainers)}), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch trainers."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/trainers", methods=["POST"])
@admin_required
def create_admin_trainer():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    name = _clean_optional_str(data.get("name"))
    email = (_clean_optional_str(data.get("email")) or "").lower()
    phone = _clean_optional_str(data.get("phone"))
    employee_code = _clean_optional_str(data.get("employee_code"))
    specialization = _clean_optional_str(data.get("specialization"))
    joining_date, j_err = _parse_optional_date(data.get("joining_date"), "joining_date")
    if j_err:
        return jsonify({"error": j_err}), 400

    raw_password = data.get("password")
    if isinstance(raw_password, str) and raw_password.strip() != "" and len(raw_password) < 8:
        return jsonify({"error": "Initial password must be at least 8 characters."}), 400

    if not name or not email:
        return jsonify({"error": "name and email are required."}), 400
    if not EMAIL_PATTERN.match(email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if phone and not PHONE_PATTERN.match(phone):
        return jsonify({"error": "Enter a valid phone number (7-20 digits)."}), 400

    raw_password = data.get("password")
    if isinstance(raw_password, str) and raw_password.strip() != "" and len(raw_password) < 8:
        return jsonify({"error": "Password must be at least 8 characters."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            "SELECT user_id FROM users WHERE LOWER(email) = LOWER(%s) LIMIT 1",
            (email,),
        )
        if cursor.fetchone():
            connection.rollback()
            return jsonify({"error": "A user with this email already exists."}), 409

        if employee_code:
            cursor.execute(
                "SELECT trainer_id FROM trainers WHERE LOWER(employee_code) = LOWER(%s) LIMIT 1",
                (employee_code,),
            )
            if cursor.fetchone():
                connection.rollback()
                return jsonify({"error": "This employee_code is already in use."}), 409

        password_hash = _hash_password(raw_password)
        cursor.execute(
            """
            INSERT INTO users (full_name, email, password_hash, role, phone, is_active)
            VALUES (%s, %s, %s, 'TRAINER', %s, TRUE)
            """,
            (name, email, password_hash, phone),
        )
        user_id = cursor.lastrowid

        cursor.execute(
            """
            INSERT INTO trainers (user_id, employee_code, specialization, joining_date)
            VALUES (%s, %s, %s, %s)
            """,
            (user_id, employee_code, specialization, joining_date),
        )
        trainer_id = cursor.lastrowid

        if "batch_ids" in data:
            sync_err = _sync_trainer_batches(cursor, trainer_id, data.get("batch_ids"))
            if sync_err:
                connection.rollback()
                return jsonify({"error": sync_err}), 400

        _record_activity(cursor, g.user_id, f"Trainer '{name}' added")
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Trainer added successfully.",
                    "trainer": _fetch_trainer_detail(cursor, trainer_id),
                }
            ),
            201,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to add trainer."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/trainers/<int:trainer_id>", methods=["PUT"])
@admin_required
def update_admin_trainer(trainer_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    name = _clean_optional_str(data.get("name"))
    email = (_clean_optional_str(data.get("email")) or "").lower()
    phone = _clean_optional_str(data.get("phone"))
    employee_code = _clean_optional_str(data.get("employee_code"))
    specialization = _clean_optional_str(data.get("specialization"))
    joining_date, j_err = _parse_optional_date(data.get("joining_date"), "joining_date")
    if j_err:
        return jsonify({"error": j_err}), 400

    if not name or not email:
        return jsonify({"error": "name and email are required."}), 400
    if not EMAIL_PATTERN.match(email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if phone and not PHONE_PATTERN.match(phone):
        return jsonify({"error": "Enter a valid phone number (7-20 digits)."}), 400

    raw_password = data.get("password")
    if isinstance(raw_password, str) and raw_password.strip() != "" and len(raw_password) < 8:
        return jsonify({"error": "Password must be at least 8 characters."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            "SELECT trainer_id, user_id FROM trainers WHERE trainer_id = %s LIMIT 1",
            (trainer_id,),
        )
        trainer = cursor.fetchone()
        if not trainer:
            connection.rollback()
            return jsonify({"error": "Trainer not found."}), 404

        cursor.execute(
            "SELECT user_id FROM users WHERE LOWER(email) = LOWER(%s) AND user_id <> %s LIMIT 1",
            (email, trainer["user_id"]),
        )
        if cursor.fetchone():
            connection.rollback()
            return jsonify({"error": "A user with this email already exists."}), 409

        if employee_code:
            cursor.execute(
                "SELECT trainer_id FROM trainers WHERE LOWER(employee_code) = LOWER(%s) AND trainer_id <> %s LIMIT 1",
                (employee_code, trainer_id),
            )
            if cursor.fetchone():
                connection.rollback()
                return jsonify({"error": "This employee_code is already in use."}), 409

        cursor.execute(
            """
            UPDATE users
            SET full_name = %s, email = %s, phone = %s
            WHERE user_id = %s
            """,
            (name, email, phone, trainer["user_id"]),
        )
        cursor.execute(
            """
            UPDATE trainers
            SET employee_code = %s, specialization = %s, joining_date = %s
            WHERE trainer_id = %s
            """,
            (employee_code, specialization, joining_date, trainer_id),
        )

        if "batch_ids" in data:
            sync_err = _sync_trainer_batches(cursor, trainer_id, data.get("batch_ids"))
            if sync_err:
                connection.rollback()
                return jsonify({"error": sync_err}), 400

        _record_activity(cursor, g.user_id, f"Trainer '{name}' updated")
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Trainer updated successfully.",
                    "trainer": _fetch_trainer_detail(cursor, trainer_id),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update trainer."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/trainers/<int:trainer_id>/status", methods=["PATCH"])
@admin_required
def toggle_admin_trainer_status(trainer_id):
    data = request.get_json(silent=True) or {}
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT t.trainer_id, t.user_id, u.full_name, u.is_active
            FROM trainers t
            INNER JOIN users u ON u.user_id = t.user_id
            WHERE t.trainer_id = %s
            LIMIT 1
            """,
            (trainer_id,),
        )
        trainer = cursor.fetchone()
        if not trainer:
            connection.rollback()
            return jsonify({"error": "Trainer not found."}), 404

        new_active = (
            bool(data["is_active"])
            if "is_active" in data
            else not bool(trainer["is_active"])
        )
        cursor.execute(
            "UPDATE users SET is_active = %s WHERE user_id = %s",
            (new_active, trainer["user_id"]),
        )
        _record_activity(
            cursor,
            g.user_id,
            f"Trainer '{trainer['full_name']}' {'activated' if new_active else 'deactivated'}",
        )
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Trainer status updated.",
                    "trainer": _fetch_trainer_detail(cursor, trainer_id),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update trainer status."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 4. LEARNER MANAGEMENT (BACKWARDS-COMPATIBLE WITH LEAVE MODULE)
# ============================================================


def _transfer_learner_enrollment(cursor, learner_id, target_batch_id):
    cursor.execute(
        """
        SELECT b.batch_id, b.batch_name, b.is_active, p.phase_name
        FROM batches b
        INNER JOIN phases p ON p.phase_id = b.phase_id
        WHERE b.batch_id = %s
        LIMIT 1
        """,
        (target_batch_id,),
    )
    target_batch = cursor.fetchone()
    if not target_batch:
        return None, ("Selected batch does not exist.", 404)
    if not target_batch["is_active"]:
        return None, ("Cannot assign or transfer a learner to an inactive batch.", 400)

    cursor.execute(
        """
        SELECT enrollment_id, batch_id
        FROM learner_batches
        WHERE learner_id = %s AND status = 'ACTIVE'
        """,
        (learner_id,),
    )
    active_rows = cursor.fetchall()
    if any(r["batch_id"] == target_batch_id for r in active_rows):
        return target_batch, None

    cursor.execute(
        """
        UPDATE learner_batches
        SET status = 'INACTIVE'
        WHERE learner_id = %s AND status = 'ACTIVE'
        """,
        (learner_id,),
    )
    cursor.execute(
        """
        INSERT INTO learner_batches (learner_id, batch_id, enrollment_date, status)
        VALUES (%s, %s, CURDATE(), 'ACTIVE')
        ON DUPLICATE KEY UPDATE
            status = 'ACTIVE',
            enrollment_date = CURDATE()
        """,
        (learner_id, target_batch_id),
    )
    return target_batch, None


@admin_bp.route("/learners", methods=["GET"])
@admin_required
def list_admin_learners():
    q = (request.args.get("q") or "").strip()
    # Preserve backwards-compatible default ('active' when omitted) for AdminLeaveManagement.jsx
    status = (request.args.get("status") or "active").strip().lower()
    batch_id = request.args.get("batch_id")

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        sql = """
            SELECT
                l.learner_id,
                l.user_id,
                l.learner_code,
                u.full_name,
                u.email,
                COALESCE(NULLIF(l.phone, ''), u.phone, '') AS phone,
                u.is_active,
                l.parent_name,
                l.parent_phone,
                l.branch,
                l.academic_year,
                l.college,
                lb.batch_id,
                lb.status AS enrollment_status,
                lb.enrollment_date,
                b.batch_name,
                b.batch_code,
                p.phase_id,
                p.phase_name
            FROM learners l
            INNER JOIN users u ON u.user_id = l.user_id
            LEFT JOIN learner_batches lb
                ON lb.learner_id = l.learner_id
               AND lb.status = 'ACTIVE'
            LEFT JOIN batches b ON b.batch_id = lb.batch_id
            LEFT JOIN phases p ON p.phase_id = b.phase_id
            WHERE 1=1
        """
        params = []

        if status == "active":
            sql += " AND u.is_active = TRUE AND lb.status = 'ACTIVE'"
        elif status == "inactive":
            sql += " AND u.is_active = FALSE"

        if q:
            like = f"%{q}%"
            sql += """
                AND (
                    u.full_name LIKE %s
                    OR u.email LIKE %s
                    OR COALESCE(l.learner_code, '') LIKE %s
                )
            """
            params.extend([like, like, like])

        if batch_id:
            try:
                bid = int(batch_id)
                sql += " AND lb.batch_id = %s"
                params.append(bid)
            except (TypeError, ValueError):
                return jsonify({"error": "Invalid batch_id filter."}), 400

        sql += " ORDER BY COALESCE(p.phase_id, 999) ASC, COALESCE(b.batch_id, 999) ASC, u.full_name ASC"
        cursor.execute(sql, tuple(params))
        rows = cursor.fetchall()

        learners = [
            {
                "learner_id": r["learner_id"],
                "user_id": r["user_id"],
                "student_id": r["learner_code"] or str(r["learner_id"]),
                "reg_no": r["learner_code"] or str(r["learner_id"]),
                "name": r["full_name"],
                "email": r["email"],
                "phone": r["phone"] or "",
                "is_active": bool(r["is_active"]),
                "batch_id": r["batch_id"],
                "batch_name": r["batch_name"],
                "batch_code": r["batch_code"],
                "phase_name": r["phase_name"],
                "enrollment_status": r["enrollment_status"],
                "enrollment_date": _format_iso(r["enrollment_date"]),
                "parent_name": r["parent_name"] or "",
                "parent_phone": r["parent_phone"] or "",
                "branch": r["branch"] or "",
                "academic_year": r["academic_year"] or "",
                "college": r["college"] or "",
            }
            for r in rows
        ]
        return jsonify({"learners": learners, "total_learners": len(learners)}), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch learners."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/learners", methods=["POST"])
@admin_required
def create_admin_learner():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    name = _clean_optional_str(data.get("name"))
    email = (_clean_optional_str(data.get("email")) or "").lower()
    reg_no = _clean_optional_str(data.get("reg_no") or data.get("learner_code"))
    phone = _clean_optional_str(data.get("phone"))
    parent_name = _clean_optional_str(data.get("parent_name"))
    parent_phone = _clean_optional_str(data.get("parent_phone"))
    branch = _clean_optional_str(data.get("branch"))
    academic_year = _clean_optional_str(data.get("academic_year"))
    college = _clean_optional_str(data.get("college"))

    try:
        batch_id = int(data.get("batch_id"))
        if batch_id <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "Valid batch_id is required."}), 400

    if not name or not email:
        return jsonify({"error": "name and email are required."}), 400
    if not EMAIL_PATTERN.match(email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if phone and not PHONE_PATTERN.match(phone):
        return jsonify({"error": "Enter a valid phone number (7-20 digits)."}), 400

    raw_password = data.get("password")
    if isinstance(raw_password, str) and raw_password.strip() != "" and len(raw_password) < 8:
        return jsonify({"error": "Password must be at least 8 characters."}), 400

    raw_password = data.get("password")
    if isinstance(raw_password, str) and raw_password.strip() != "" and len(raw_password) < 8:
        return jsonify({"error": "Initial password must be at least 8 characters."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            "SELECT batch_id, is_active FROM batches WHERE batch_id = %s LIMIT 1",
            (batch_id,),
        )
        batch = cursor.fetchone()
        if not batch:
            connection.rollback()
            return jsonify({"error": "Selected batch does not exist."}), 404
        if not batch["is_active"]:
            connection.rollback()
            return jsonify({"error": "Cannot assign a learner to an inactive batch."}), 400

        cursor.execute(
            "SELECT user_id FROM users WHERE LOWER(email) = LOWER(%s) LIMIT 1",
            (email,),
        )
        if cursor.fetchone():
            connection.rollback()
            return jsonify({"error": "A user with this email already exists."}), 409

        if reg_no:
            cursor.execute(
                "SELECT learner_id FROM learners WHERE LOWER(learner_code) = LOWER(%s) LIMIT 1",
                (reg_no,),
            )
            if cursor.fetchone():
                connection.rollback()
                return jsonify({"error": "Registration number is already registered."}), 409

        password_hash = _hash_password(raw_password)
        cursor.execute(
            """
            INSERT INTO users (full_name, email, password_hash, role, phone, is_active)
            VALUES (%s, %s, %s, 'LEARNER', %s, TRUE)
            """,
            (name, email, password_hash, phone),
        )
        user_id = cursor.lastrowid

        cursor.execute(
            """
            INSERT INTO learners (
                user_id, learner_code, phone, parent_name, parent_phone,
                branch, academic_year, college
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                user_id,
                reg_no,
                phone,
                parent_name,
                parent_phone,
                branch,
                academic_year,
                college,
            ),
        )
        learner_id = cursor.lastrowid

        cursor.execute(
            """
            INSERT INTO learner_batches (learner_id, batch_id, enrollment_date, status)
            VALUES (%s, %s, CURDATE(), 'ACTIVE')
            """,
            (learner_id, batch_id),
        )

        _record_activity(cursor, g.user_id, f"Learner '{name}' registered")
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Learner registered successfully.",
                    "learner": _fetch_learner_detail(cursor, learner_id),
                }
            ),
            201,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to register learner."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/learners/<int:learner_id>", methods=["PUT"])
@admin_required
def update_admin_learner(learner_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    name = _clean_optional_str(data.get("name"))
    email = (_clean_optional_str(data.get("email")) or "").lower()
    reg_no = _clean_optional_str(data.get("reg_no") or data.get("learner_code"))
    phone = _clean_optional_str(data.get("phone"))
    parent_name = _clean_optional_str(data.get("parent_name"))
    parent_phone = _clean_optional_str(data.get("parent_phone"))
    branch = _clean_optional_str(data.get("branch"))
    academic_year = _clean_optional_str(data.get("academic_year"))
    college = _clean_optional_str(data.get("college"))

    batch_id = None
    if data.get("batch_id") is not None and str(data.get("batch_id")).strip() != "":
        try:
            batch_id = int(data.get("batch_id"))
            if batch_id <= 0:
                raise ValueError
        except (TypeError, ValueError):
            return jsonify({"error": "Invalid batch_id."}), 400

    if not name or not email:
        return jsonify({"error": "name and email are required."}), 400
    if not EMAIL_PATTERN.match(email):
        return jsonify({"error": "Enter a valid email address."}), 400
    if phone and not PHONE_PATTERN.match(phone):
        return jsonify({"error": "Enter a valid phone number (7-20 digits)."}), 400

    raw_password = data.get("password")
    if isinstance(raw_password, str) and raw_password.strip() != "" and len(raw_password) < 8:
        return jsonify({"error": "Password must be at least 8 characters."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            "SELECT learner_id, user_id FROM learners WHERE learner_id = %s LIMIT 1",
            (learner_id,),
        )
        learner = cursor.fetchone()
        if not learner:
            connection.rollback()
            return jsonify({"error": "Learner not found."}), 404

        cursor.execute(
            "SELECT user_id FROM users WHERE LOWER(email) = LOWER(%s) AND user_id <> %s LIMIT 1",
            (email, learner["user_id"]),
        )
        if cursor.fetchone():
            connection.rollback()
            return jsonify({"error": "A user with this email already exists."}), 409

        if reg_no:
            cursor.execute(
                "SELECT learner_id FROM learners WHERE LOWER(learner_code) = LOWER(%s) AND learner_id <> %s LIMIT 1",
                (reg_no, learner_id),
            )
            if cursor.fetchone():
                connection.rollback()
                return jsonify({"error": "Registration number is already registered."}), 409

        if isinstance(raw_password, str) and raw_password.strip() != "":
            password_hash = _hash_password(raw_password)
            cursor.execute(
                """
                UPDATE users
                SET full_name = %s, email = %s, phone = %s, password_hash = %s, must_change_password = FALSE
                WHERE user_id = %s
                """,
                (name, email, phone, password_hash, learner["user_id"]),
            )
        else:
            cursor.execute(
                """
                UPDATE users
                SET full_name = %s, email = %s, phone = %s
                WHERE user_id = %s
                """,
                (name, email, phone, learner["user_id"]),
            )
        cursor.execute(
            """
            UPDATE learners
            SET learner_code = %s,
                phone = %s,
                parent_name = %s,
                parent_phone = %s,
                branch = %s,
                academic_year = %s,
                college = %s
            WHERE learner_id = %s
            """,
            (
                reg_no,
                phone,
                parent_name,
                parent_phone,
                branch,
                academic_year,
                college,
                learner_id,
            ),
        )

        if batch_id is not None:
            _, transfer_err = _transfer_learner_enrollment(cursor, learner_id, batch_id)
            if transfer_err:
                connection.rollback()
                msg, status_code = transfer_err
                return jsonify({"error": msg}), status_code

        _record_activity(cursor, g.user_id, f"Learner '{name}' updated")
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Learner updated successfully.",
                    "learner": _fetch_learner_detail(cursor, learner_id),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update learner."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/learners/<int:learner_id>/transfer", methods=["PATCH"])
@admin_required
def transfer_admin_learner(learner_id):
    data = request.get_json(silent=True) or {}
    try:
        target_batch_id = int(data.get("batch_id"))
        if target_batch_id <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({"error": "Valid batch_id is required."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT l.learner_id, u.full_name
            FROM learners l
            INNER JOIN users u ON u.user_id = l.user_id
            WHERE l.learner_id = %s
            LIMIT 1
            """,
            (learner_id,),
        )
        learner = cursor.fetchone()
        if not learner:
            connection.rollback()
            return jsonify({"error": "Learner not found."}), 404

        cursor.execute(
            """
            SELECT batch_id FROM learner_batches
            WHERE learner_id = %s AND status = 'ACTIVE'
            LIMIT 1
            """,
            (learner_id,),
        )
        current_enrollment = cursor.fetchone()
        if current_enrollment and current_enrollment["batch_id"] == target_batch_id:
            connection.rollback()
            return jsonify({"error": "Learner is already actively enrolled in this batch."}), 400

        target_batch, transfer_err = _transfer_learner_enrollment(
            cursor, learner_id, target_batch_id
        )
        if transfer_err:
            connection.rollback()
            msg, status_code = transfer_err
            return jsonify({"error": msg}), status_code

        _record_activity(
            cursor,
            g.user_id,
            f"Learner '{learner['full_name']}' transferred to {target_batch['phase_name']} - {target_batch['batch_name']}",
        )
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Learner transferred successfully.",
                    "learner": _fetch_learner_detail(cursor, learner_id),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to transfer learner."}), 500
    finally:
        _close_db(cursor, connection)


@admin_bp.route("/learners/<int:learner_id>/status", methods=["PATCH"])
@admin_required
def toggle_admin_learner_status(learner_id):
    data = request.get_json(silent=True) or {}
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT l.learner_id, l.user_id, u.full_name, u.is_active
            FROM learners l
            INNER JOIN users u ON u.user_id = l.user_id
            WHERE l.learner_id = %s
            LIMIT 1
            """,
            (learner_id,),
        )
        learner = cursor.fetchone()
        if not learner:
            connection.rollback()
            return jsonify({"error": "Learner not found."}), 404

        new_active = (
            bool(data["is_active"])
            if "is_active" in data
            else not bool(learner["is_active"])
        )
        cursor.execute(
            "UPDATE users SET is_active = %s WHERE user_id = %s",
            (new_active, learner["user_id"]),
        )
        _record_activity(
            cursor,
            g.user_id,
            f"Learner '{learner['full_name']}' {'activated' if new_active else 'deactivated'}",
        )
        connection.commit()
        return (
            jsonify(
                {
                    "message": "Learner status updated.",
                    "learner": _fetch_learner_detail(cursor, learner_id),
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to update learner status."}), 500
    finally:
        _close_db(cursor, connection)

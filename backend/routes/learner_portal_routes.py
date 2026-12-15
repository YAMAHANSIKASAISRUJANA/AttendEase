from datetime import date, datetime, timedelta, timezone
import os
import re

import bcrypt
import jwt
import mysql.connector
from flask import Blueprint, g, jsonify, request

from config.database import get_db_connection
from middleware.auth import learner_password_change_required, learner_required
from routes.auth_routes import _verify_password

learner_portal_bp = Blueprint(
    "learner_portal_bp", __name__, url_prefix="/api/learner"
)

MONTH_PATTERN = re.compile(r"^\d{4}-\d{2}$")
VALID_ATTENDANCE_STATUSES = {"PRESENT", "ABSENT", "LATE", "ON_LEAVE"}


def _format_iso(value):
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _format_time(value):
    if value is None:
        return None
    if hasattr(value, "total_seconds"):
        total_seconds = int(value.total_seconds())
        hours = (total_seconds // 3600) % 24
        minutes = (total_seconds % 3600) // 60
        seconds = total_seconds % 60
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"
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


def _parse_month_range(raw_month):
    month_str = (raw_month or date.today().strftime("%Y-%m")).strip()
    if not MONTH_PATTERN.match(month_str):
        return None, None, None, "month must be in YYYY-MM format."
    try:
        month_start = datetime.strptime(month_str + "-01", "%Y-%m-%d").date()
    except ValueError:
        return None, None, None, "Invalid calendar month."
    if month_start.month == 12:
        month_end = month_start.replace(year=month_start.year + 1, month=1, day=1)
    else:
        month_end = month_start.replace(month=month_start.month + 1, day=1)
    return month_str, month_start, month_end, None


def _compute_percentage(present_count, absent_count, late_count):
    eligible = present_count + absent_count + late_count
    if eligible <= 0:
        return 0.0
    return round(((present_count + late_count) / eligible) * 100, 2)


def _fetch_learner_profile_and_enrollments(cursor, learner_id):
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
            l.college
        FROM learners l
        INNER JOIN users u ON u.user_id = l.user_id
        WHERE l.learner_id = %s
        LIMIT 1
        """,
        (learner_id,),
    )
    row = cursor.fetchone()
    if not row:
        return None, []

    cursor.execute(
        """
        SELECT
            lb.enrollment_id,
            lb.batch_id,
            lb.enrollment_date,
            lb.status AS enrollment_status,
            b.batch_name,
            b.batch_code,
            b.course_name,
            b.start_date,
            b.end_date,
            p.phase_id,
            p.phase_name
        FROM learner_batches lb
        INNER JOIN batches b ON b.batch_id = lb.batch_id
        INNER JOIN phases p ON p.phase_id = b.phase_id
        WHERE lb.learner_id = %s
          AND lb.status = 'ACTIVE'
        ORDER BY p.phase_id ASC, b.batch_id ASC
        """,
        (learner_id,),
    )
    enrollments = cursor.fetchall()
    primary = enrollments[0] if enrollments else None

    profile = {
        "learner_id": row["learner_id"],
        "user_id": row["user_id"],
        "student_id": row["learner_code"] or str(row["learner_id"]),
        "learner_code": row["learner_code"],
        "name": row["full_name"],
        "email": row["email"],
        "phone": row["phone"] or "",
        "is_active": bool(row["is_active"]),
        "branch": row["branch"] or "",
        "academic_year": row["academic_year"] or "",
        "college": row["college"] or "",
        "parent_name": row["parent_name"] or "",
        "parent_phone": row["parent_phone"] or "",
        "batch_id": primary["batch_id"] if primary else None,
        "batch_name": primary["batch_name"] if primary else None,
        "batch_code": (
            primary["batch_code"]
            if primary and primary["batch_code"]
            else (
                f"P{primary['phase_id']}-B{primary['batch_id']}" if primary else None
            )
        ),
        "course_name": (
            primary["course_name"] or primary["phase_name"] if primary else None
        ),
        "phase_id": primary["phase_id"] if primary else None,
        "phase_name": primary["phase_name"] if primary else None,
        "enrollment_date": _format_iso(primary["enrollment_date"]) if primary else None,
        "enrollments": [
            {
                "enrollment_id": e["enrollment_id"],
                "batch_id": e["batch_id"],
                "batch_name": e["batch_name"],
                "batch_code": e["batch_code"] or f"P{e['phase_id']}-B{e['batch_id']}",
                "course_name": e["course_name"] or e["phase_name"],
                "phase_id": e["phase_id"],
                "phase_name": e["phase_name"],
                "enrollment_date": _format_iso(e["enrollment_date"]),
                "status": e["enrollment_status"],
            }
            for e in enrollments
        ],
    }
    return profile, [e["batch_id"] for e in enrollments]


def _validate_optional_batch_filter(raw_batch_id, enrolled_batch_ids):
    if raw_batch_id is None or str(raw_batch_id).strip() == "":
        return None, None
    try:
        bid = int(raw_batch_id)
        if bid <= 0:
            raise ValueError
    except (TypeError, ValueError):
        return None, ("Invalid batch_id parameter.", 400)
    if bid not in enrolled_batch_ids:
        return None, ("Forbidden. You are not enrolled in this batch.", 403)
    return bid, None


# ============================================================
# 1. LEARNER PROFILE
# ============================================================


@learner_portal_bp.route("/profile", methods=["GET"])
@learner_required
def get_learner_profile():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        profile, _ = _fetch_learner_profile_and_enrollments(cursor, g.learner_id)
        if not profile:
            return jsonify({"error": "Learner profile not found."}), 404
        return jsonify({"learner": profile}), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch learner profile."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 2. LEARNER DASHBOARD & MONTHLY ANALYTICS
# ============================================================


@learner_portal_bp.route("/dashboard", methods=["GET"])
@learner_required
def get_learner_dashboard():
    month_param = request.args.get("month")
    month_str, month_start, month_end, month_err = _parse_month_range(month_param)
    if month_err:
        return jsonify({"error": month_err}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        profile, enrolled_batch_ids = _fetch_learner_profile_and_enrollments(
            cursor, g.learner_id
        )
        if not profile:
            return jsonify({"error": "Learner profile not found."}), 404

        batch_filter, batch_err = _validate_optional_batch_filter(
            request.args.get("batch_id"), enrolled_batch_ids
        )
        if batch_err:
            msg, code = batch_err
            return jsonify({"error": msg}), code

        batch_clause = " AND a.batch_id = %s" if batch_filter is not None else ""
        batch_params = (batch_filter,) if batch_filter is not None else ()

        # Selected month attendance counts
        cursor.execute(
            f"""
            SELECT
                COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_days,
                COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_days,
                COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_days,
                COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS on_leave_days,
                COUNT(*) AS total_recorded_days
            FROM attendance a
            WHERE a.learner_id = %s
              AND a.attendance_date >= %s
              AND a.attendance_date < %s
              {batch_clause}
            """,
            (g.learner_id, month_start, month_end, *batch_params),
        )
        m_stats = cursor.fetchone() or {}
        m_present = int(m_stats.get("present_days") or 0)
        m_absent = int(m_stats.get("absent_days") or 0)
        m_late = int(m_stats.get("late_days") or 0)
        m_leave = int(m_stats.get("on_leave_days") or 0)
        m_eligible = m_present + m_absent + m_late
        m_working = m_eligible + m_leave
        m_pct = _compute_percentage(m_present, m_absent, m_late)

        # Overall all-time statistics
        cursor.execute(
            f"""
            SELECT
                COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_days,
                COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_days,
                COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_days,
                COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS on_leave_days,
                COUNT(*) AS total_recorded_days
            FROM attendance a
            WHERE a.learner_id = %s
              {batch_clause}
            """,
            (g.learner_id, *batch_params),
        )
        o_stats = cursor.fetchone() or {}
        o_present = int(o_stats.get("present_days") or 0)
        o_absent = int(o_stats.get("absent_days") or 0)
        o_late = int(o_stats.get("late_days") or 0)
        o_leave = int(o_stats.get("on_leave_days") or 0)
        o_eligible = o_present + o_absent + o_late
        o_working = o_eligible + o_leave
        o_pct = _compute_percentage(o_present, o_absent, o_late)

        # Holidays in selected month
        cursor.execute(
            """
            SELECT holiday_date, holiday_name, description
            FROM holidays
            WHERE holiday_date >= %s AND holiday_date < %s
            ORDER BY holiday_date ASC
            """,
            (month_start, month_end),
        )
        month_holidays = cursor.fetchall()

        # Monthly analytics (last 6 months with attendance records)
        cursor.execute(
            f"""
            SELECT
                DATE_FORMAT(a.attendance_date, '%Y-%m') AS ym,
                COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_days,
                COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_days,
                COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_days,
                COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS on_leave_days
            FROM attendance a
            WHERE a.learner_id = %s
              {batch_clause}
            GROUP BY ym
            ORDER BY ym DESC
            LIMIT 6
            """,
            (g.learner_id, *batch_params),
        )
        monthly_rows = list(reversed(cursor.fetchall()))
        monthly_analytics = []
        for mr in monthly_rows:
            mp = int(mr["present_days"] or 0)
            ma = int(mr["absent_days"] or 0)
            ml = int(mr["late_days"] or 0)
            mol = int(mr["on_leave_days"] or 0)
            monthly_analytics.append(
                {
                    "month": mr["ym"],
                    "present": mp,
                    "absent": ma,
                    "late": ml,
                    "on_leave": mol,
                    "percentage": _compute_percentage(mp, ma, ml),
                }
            )

        # Distinct available months for selector (always include current month + selected)
        cursor.execute(
            """
            SELECT DISTINCT DATE_FORMAT(attendance_date, '%Y-%m') AS ym
            FROM attendance
            WHERE learner_id = %s
            ORDER BY ym DESC
            """,
            (g.learner_id,),
        )
        ym_set = {r["ym"] for r in cursor.fetchall()}
        ym_set.add(date.today().strftime("%Y-%m"))
        ym_set.add(month_str)
        available_months = sorted(ym_set, reverse=True)

        # Recent attendance records (latest 5)
        cursor.execute(
            f"""
            SELECT
                a.attendance_id,
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.absence_reason,
                b.batch_name,
                p.phase_name
            FROM attendance a
            INNER JOIN batches b ON b.batch_id = a.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE a.learner_id = %s
              {batch_clause}
            ORDER BY a.attendance_date DESC, a.attendance_id DESC
            LIMIT 5
            """,
            (g.learner_id, *batch_params),
        )
        recent_attendance = [
            {
                "attendance_id": r["attendance_id"],
                "attendance_date": _format_iso(r["attendance_date"]),
                "status": r["attendance_status"],
                "arrival_time": _format_time(r["arrival_time"]),
                "absence_reason": r["absence_reason"],
                "batch_name": r["batch_name"],
                "phase_name": r["phase_name"],
            }
            for r in cursor.fetchall()
        ]

        # Recent attendance corrections affecting this learner
        cursor.execute(
            """
            SELECT
                aal.audit_id,
                a.attendance_date,
                aal.old_status,
                aal.new_status,
                aal.correction_reason,
                aal.corrected_at,
                b.batch_name,
                tu.full_name AS trainer_name
            FROM attendance_audit_logs aal
            INNER JOIN attendance a ON a.attendance_id = aal.attendance_id
            INNER JOIN batches b ON b.batch_id = a.batch_id
            INNER JOIN trainers t ON t.trainer_id = aal.trainer_id
            INNER JOIN users tu ON tu.user_id = t.user_id
            WHERE a.learner_id = %s
            ORDER BY aal.corrected_at DESC, aal.audit_id DESC
            LIMIT 5
            """,
            (g.learner_id,),
        )
        recent_corrections = [
            {
                "audit_id": c["audit_id"],
                "attendance_date": _format_iso(c["attendance_date"]),
                "old_status": c["old_status"],
                "new_status": c["new_status"],
                "correction_reason": c["correction_reason"],
                "corrected_at": _format_iso(c["corrected_at"]),
                "batch_name": c["batch_name"],
                "trainer_name": c["trainer_name"],
            }
            for c in cursor.fetchall()
        ]

        # Recent leave applications + counts
        cursor.execute(
            """
            SELECT
                la.leave_id,
                la.start_date,
                la.end_date,
                la.leave_reason,
                la.leave_status,
                la.applied_at,
                la.reviewed_at,
                la.reviewer_remarks,
                b.batch_name
            FROM leave_applications la
            INNER JOIN batches b ON b.batch_id = la.batch_id
            WHERE la.learner_id = %s
            ORDER BY la.applied_at DESC, la.leave_id DESC
            LIMIT 5
            """,
            (g.learner_id,),
        )
        recent_leaves = [
            {
                "leave_id": lv["leave_id"],
                "start_date": _format_iso(lv["start_date"]),
                "end_date": _format_iso(lv["end_date"]),
                "leave_reason": lv["leave_reason"],
                "leave_status": lv["leave_status"],
                "applied_at": _format_iso(lv["applied_at"]),
                "reviewed_at": _format_iso(lv["reviewed_at"]),
                "reviewer_remarks": lv["reviewer_remarks"],
                "batch_name": lv["batch_name"],
            }
            for lv in cursor.fetchall()
        ]

        # Upcoming academy holidays & announcements/notifications
        cursor.execute(
            """
            SELECT holiday_date, holiday_name, description
            FROM holidays
            WHERE holiday_date >= CURDATE()
            ORDER BY holiday_date ASC
            LIMIT 5
            """
        )
        upcoming_holidays = [
            {
                "date": _format_iso(h["holiday_date"]),
                "name": h["holiday_name"],
                "description": h["description"],
            }
            for h in cursor.fetchall()
        ]

        notifications = []
        for lv in recent_leaves[:3]:
            if lv["leave_status"] in ("APPROVED", "REJECTED"):
                notifications.append(
                    {
                        "id": f"leave-{lv['leave_id']}",
                        "type": "leave",
                        "title": f"Leave Request #{lv['leave_id']} {lv['leave_status']}",
                        "meta": f"{lv['start_date']} to {lv['end_date']}"
                        + (
                            f" — {lv['reviewer_remarks']}"
                            if lv["reviewer_remarks"]
                            else ""
                        ),
                    }
                )
        for corr in recent_corrections[:3]:
            notifications.append(
                {
                    "id": f"corr-{corr['audit_id']}",
                    "type": "correction",
                    "title": f"Attendance Corrected ({corr['attendance_date']})",
                    "meta": f"{corr['old_status']} -> {corr['new_status']} by {corr['trainer_name']}",
                }
            )
        for uh in upcoming_holidays[:2]:
            notifications.append(
                {
                    "id": f"holiday-{uh['date']}",
                    "type": "holiday",
                    "title": f"Upcoming Holiday: {uh['name']}",
                    "meta": uh["date"],
                }
            )

        return (
            jsonify(
                {
                    "learner": profile,
                    "month": month_str,
                    "available_months": available_months,
                    "statistics": {
                        "present": m_present,
                        "absent": m_absent,
                        "late": m_late,
                        "approved_leave": m_leave,
                        "eligible_days": m_eligible,
                        "working_days": m_working,
                        "holidays": len(month_holidays),
                        "attendance_percentage": m_pct,
                    },
                    "overall_statistics": {
                        "present": o_present,
                        "absent": o_absent,
                        "late": o_late,
                        "approved_leave": o_leave,
                        "eligible_days": o_eligible,
                        "working_days": o_working,
                        "attendance_percentage": o_pct,
                    },
                    "monthly_analytics": monthly_analytics,
                    "recent_attendance": recent_attendance,
                    "recent_corrections": recent_corrections,
                    "recent_leaves": recent_leaves,
                    "upcoming_holidays": upcoming_holidays,
                    "notifications": notifications,
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch learner dashboard."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 3. LEARNER ATTENDANCE HISTORY (READ-ONLY)
# ============================================================


@learner_portal_bp.route("/attendance", methods=["GET"])
@learner_required
def get_learner_attendance():
    month_param = (request.args.get("month") or "").strip()
    status_param = (request.args.get("status") or "").strip().upper()
    raw_batch_id = request.args.get("batch_id")

    month_start = None
    month_end = None
    if month_param:
        _, month_start, month_end, month_err = _parse_month_range(month_param)
        if month_err:
            return jsonify({"error": month_err}), 400

    if status_param and status_param != "ALL" and status_param not in VALID_ATTENDANCE_STATUSES:
        return jsonify({"error": "Invalid attendance status filter."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        profile, enrolled_batch_ids = _fetch_learner_profile_and_enrollments(
            cursor, g.learner_id
        )
        if not profile:
            return jsonify({"error": "Learner profile not found."}), 404

        batch_filter, batch_err = _validate_optional_batch_filter(
            raw_batch_id, enrolled_batch_ids
        )
        if batch_err:
            msg, code = batch_err
            return jsonify({"error": msg}), code

        sql = """
            SELECT
                a.attendance_id,
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.absence_reason,
                a.remarks,
                a.marked_at,
                a.batch_id,
                b.batch_name,
                p.phase_name,
                tu.full_name AS trainer_name,
                (
                    SELECT COUNT(*)
                    FROM attendance_audit_logs aal
                    WHERE aal.attendance_id = a.attendance_id
                ) AS correction_count,
                (
                    SELECT aal.correction_reason
                    FROM attendance_audit_logs aal
                    WHERE aal.attendance_id = a.attendance_id
                    ORDER BY aal.corrected_at DESC, aal.audit_id DESC
                    LIMIT 1
                ) AS last_correction_reason
            FROM attendance a
            INNER JOIN batches b ON b.batch_id = a.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            INNER JOIN trainers t ON t.trainer_id = a.trainer_id
            INNER JOIN users tu ON tu.user_id = t.user_id
            WHERE a.learner_id = %s
        """
        params = [g.learner_id]

        if batch_filter is not None:
            sql += " AND a.batch_id = %s"
            params.append(batch_filter)
        if month_start and month_end:
            sql += " AND a.attendance_date >= %s AND a.attendance_date < %s"
            params.extend([month_start, month_end])
        if status_param and status_param != "ALL":
            sql += " AND a.attendance_status = %s"
            params.append(status_param)

        sql += " ORDER BY a.attendance_date DESC, b.batch_id ASC, a.attendance_id DESC"
        cursor.execute(sql, tuple(params))
        rows = cursor.fetchall()

        present_cnt = sum(1 for r in rows if r["attendance_status"] == "PRESENT")
        absent_cnt = sum(1 for r in rows if r["attendance_status"] == "ABSENT")
        late_cnt = sum(1 for r in rows if r["attendance_status"] == "LATE")
        leave_cnt = sum(1 for r in rows if r["attendance_status"] == "ON_LEAVE")

        return (
            jsonify(
                {
                    "learner": profile,
                    "records": [
                        {
                            "attendance_id": r["attendance_id"],
                            "attendance_date": _format_iso(r["attendance_date"]),
                            "status": r["attendance_status"],
                            "arrival_time": _format_time(r["arrival_time"]),
                            "absence_reason": r["absence_reason"],
                            "remarks": r["remarks"],
                            "marked_at": _format_iso(r["marked_at"]),
                            "batch_id": r["batch_id"],
                            "batch_name": r["batch_name"],
                            "phase_name": r["phase_name"],
                            "trainer_name": r["trainer_name"],
                            "correction_count": int(r["correction_count"] or 0),
                            "last_correction_reason": r["last_correction_reason"],
                        }
                        for r in rows
                    ],
                    "summary": {
                        "total_records": len(rows),
                        "present": present_cnt,
                        "absent": absent_cnt,
                        "late": late_cnt,
                        "on_leave": leave_cnt,
                        "attendance_percentage": _compute_percentage(
                            present_cnt, absent_cnt, late_cnt
                        ),
                    },
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch attendance history."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 4. MONTHLY ATTENDANCE CALENDAR
# ============================================================


@learner_portal_bp.route("/calendar", methods=["GET"])
@learner_required
def get_learner_calendar():
    month_str, month_start, month_end, month_err = _parse_month_range(
        request.args.get("month")
    )
    if month_err:
        return jsonify({"error": month_err}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        _, enrolled_batch_ids = _fetch_learner_profile_and_enrollments(
            cursor, g.learner_id
        )
        batch_filter, batch_err = _validate_optional_batch_filter(
            request.args.get("batch_id"), enrolled_batch_ids
        )
        if batch_err:
            msg, code = batch_err
            return jsonify({"error": msg}), code

        sql = """
            SELECT
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.absence_reason,
                b.batch_name,
                p.phase_name
            FROM attendance a
            INNER JOIN batches b ON b.batch_id = a.batch_id
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE a.learner_id = %s
              AND a.attendance_date >= %s
              AND a.attendance_date < %s
        """
        params = [g.learner_id, month_start, month_end]
        if batch_filter is not None:
            sql += " AND a.batch_id = %s"
            params.append(batch_filter)
        sql += " ORDER BY a.attendance_date ASC, a.attendance_id ASC"
        cursor.execute(sql, tuple(params))

        attendance_list = [
            {
                "date": _format_iso(r["attendance_date"]),
                "status": r["attendance_status"],
                "arrival_time": _format_time(r["arrival_time"]),
                "absence_reason": r["absence_reason"],
                "batch_name": r["batch_name"],
                "phase_name": r["phase_name"],
            }
            for r in cursor.fetchall()
        ]

        cursor.execute(
            """
            SELECT holiday_date, holiday_name, description
            FROM holidays
            WHERE holiday_date >= %s AND holiday_date < %s
            ORDER BY holiday_date ASC
            """,
            (month_start, month_end),
        )
        holidays = [
            {
                "date": _format_iso(h["holiday_date"]),
                "name": h["holiday_name"],
                "description": h["description"],
                "status": "HOLIDAY",
            }
            for h in cursor.fetchall()
        ]

        return (
            jsonify(
                {
                    "month": month_str,
                    "attendance": attendance_list,
                    "holidays": holidays,
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch attendance calendar."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 5. CANCEL PENDING LEAVE APPLICATION (FROM MEMBER 3)
# ============================================================


@learner_portal_bp.route("/leave/<int:leave_id>/cancel", methods=["PUT"])
@learner_required
def cancel_learner_leave(leave_id):
    if leave_id <= 0:
        return jsonify({"error": "Invalid leave_id."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT leave_id, leave_status
            FROM leave_applications
            WHERE leave_id = %s
              AND learner_id = %s
            LIMIT 1
            FOR UPDATE
            """,
            (leave_id, g.learner_id),
        )
        leave_row = cursor.fetchone()
        if not leave_row:
            connection.rollback()
            return jsonify({"error": "Leave application not found."}), 404

        if str(leave_row["leave_status"]).upper() != "PENDING":
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": f"Only PENDING leave applications can be cancelled (current status: {leave_row['leave_status']})."
                    }
                ),
                400,
            )

        cursor.execute(
            """
            UPDATE leave_applications
            SET leave_status = 'CANCELLED'
            WHERE leave_id = %s
              AND learner_id = %s
              AND leave_status = 'PENDING'
            """,
            (leave_id, g.learner_id),
        )
        connection.commit()

        return (
            jsonify(
                {
                    "message": "Leave application cancelled successfully.",
                    "leave_id": leave_id,
                    "leave_status": "CANCELLED",
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to cancel leave application."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# 6. MANDATORY FIRST-TIME & SELF-SERVICE PASSWORD CHANGE
# ============================================================


@learner_portal_bp.route("/change-password", methods=["POST"])
@learner_password_change_required
def change_learner_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    current_password = data.get("current_password") or ""
    new_password = data.get("new_password") or ""
    confirm_password = (
        data.get("confirm_password")
        if data.get("confirm_password") is not None
        else (data.get("confirm_new_password") or "")
    )

    if not current_password or not new_password or not confirm_password:
        return (
            jsonify(
                {
                    "error": "Current password, new password, and confirmation are required."
                }
            ),
            400,
        )

    if new_password != confirm_password:
        return (
            jsonify({"error": "New password and confirmation do not match."}),
            400,
        )

    if len(new_password) < 8:
        return (
            jsonify({"error": "New password must be at least 8 characters long."}),
            400,
        )

    if new_password == "12345678":
        return (
            jsonify(
                {
                    "error": "You cannot reuse the default initial password (12345678)."
                }
            ),
            400,
        )

    if new_password == current_password:
        return (
            jsonify(
                {
                    "error": "New password must be different from your current password."
                }
            ),
            400,
        )

    if not re.search(r"[A-Za-z]", new_password) or not re.search(
        r"\d", new_password
    ):
        return (
            jsonify(
                {
                    "error": "New password must include at least one letter and one number."
                }
            ),
            400,
        )

    jwt_secret = os.getenv("JWT_SECRET")
    algorithm = os.getenv("JWT_ALGORITHM", "HS256")
    if not jwt_secret:
        return jsonify({"error": "JWT configuration is missing."}), 503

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
                u.user_id,
                u.full_name,
                u.email,
                u.password_hash,
                u.role,
                u.is_active,
                l.learner_id,
                l.learner_code
            FROM users u
            INNER JOIN learners l ON l.user_id = u.user_id
            WHERE u.user_id = %s
              AND UPPER(u.role) = 'LEARNER'
            LIMIT 1
            FOR UPDATE
            """,
            (g.user_id,),
        )
        user = cursor.fetchone()
        if not user or not user["is_active"]:
            connection.rollback()
            return jsonify({"error": "Learner account is unavailable."}), 403

        if not _verify_password(current_password, user.get("password_hash")):
            connection.rollback()
            return jsonify({"error": "Current password is incorrect."}), 401

        new_hash = bcrypt.hashpw(
            new_password.encode("utf-8"),
            bcrypt.gensalt(),
        ).decode("utf-8")

        cursor.execute(
            """
            UPDATE users
            SET password_hash = %s,
                must_change_password = FALSE
            WHERE user_id = %s
              AND UPPER(role) = 'LEARNER'
            """,
            (new_hash, g.user_id),
        )
        if cursor.rowcount != 1:
            connection.rollback()
            return jsonify({"error": "Failed to update learner password."}), 500

        connection.commit()

        expiration_hours = int(os.getenv("JWT_EXPIRATION_HOURS", "8"))
        token = jwt.encode(
            {
                "user_id": user["user_id"],
                "role": "LEARNER",
                "must_change_password": False,
                "exp": datetime.now(timezone.utc) + timedelta(hours=expiration_hours),
            },
            jwt_secret,
            algorithm=algorithm,
        )

        return (
            jsonify(
                {
                    "message": "Password changed successfully. Your account is now active.",
                    "token": token,
                    "must_change_password": False,
                    "user": {
                        "user_id": user["user_id"],
                        "learner_id": user["learner_id"],
                        "learner_code": user["learner_code"],
                        "name": user["full_name"],
                        "email": user["email"],
                        "role": "LEARNER",
                        "must_change_password": False,
                    },
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to change password."}), 500
    finally:
        _close_db(cursor, connection)

from calendar import monthrange
import csv
from datetime import date, datetime
from io import BytesIO, StringIO
import re

from flask import Blueprint, jsonify, request, send_file
import mysql.connector
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from config.database import get_db_connection
from middleware.auth import admin_required

admin_reports_bp = Blueprint(
    "admin_reports_bp", __name__, url_prefix="/api/admin/reports"
)

DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VALID_DAILY_FILTERS = {"ALL", "PRESENT", "ABSENT", "LATE", "ON_LEAVE", "NOT_MARKED"}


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


def _calc_attendance_pct(present_days, late_days, working_days, approved_leave_days):
    """
    Canonical attendance formula:
    (Present Days + Late Days) / (Working Days - Approved Leave Days) * 100
    Never divides by zero and never subtracts approved leave twice.
    """
    countable = int(working_days) - int(approved_leave_days)
    if countable <= 0:
        return 0.0
    attended = int(present_days) + int(late_days)
    return round((attended / countable) * 100, 2)


def _parse_int_param(raw_val, field_name, min_val=1, max_val=None):
    try:
        val = int(raw_val)
        if val < min_val or (max_val is not None and val > max_val):
            raise ValueError
        return val, None
    except (TypeError, ValueError):
        return None, f"Valid {field_name} is required."


def _parse_pagination(args):
    try:
        page = int(args.get("page", 1))
        limit = int(args.get("limit", 25))
        if page < 1:
            page = 1
        if limit < 1:
            limit = 25
        if limit > 500:
            limit = 500
    except (TypeError, ValueError):
        return 1, 25
    return page, limit


def _parse_month_year(args):
    raw_ym = (args.get("month_year") or "").strip()
    if raw_ym and re.match(r"^\d{4}-\d{2}$", raw_ym):
        y, m = map(int, raw_ym.split("-"))
    else:
        today = date.today()
        m_raw = args.get("month")
        y_raw = args.get("year")
        if isinstance(m_raw, str) and re.match(r"^\d{4}-\d{2}$", m_raw.strip()):
            y, m = map(int, m_raw.strip().split("-"))
        else:
            m = int(m_raw) if m_raw not in (None, "") else today.month
            y = int(y_raw) if y_raw not in (None, "") else today.year

    if not (1 <= m <= 12) or not (2000 <= y <= 2100):
        raise ValueError("Invalid month or year.")

    last_day = monthrange(y, m)[1]
    start_dt = date(y, m, 1)
    end_dt = date(y, m, last_day)
    return y, m, start_dt, end_dt


def _fetch_batch_meta(cursor, batch_id):
    cursor.execute(
        """
        SELECT
            b.batch_id,
            b.phase_id,
            p.phase_name,
            b.batch_name,
            b.batch_code,
            b.course_name,
            b.is_active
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
    return {
        "batch_id": row["batch_id"],
        "phase_id": row["phase_id"],
        "phase_name": row["phase_name"],
        "batch_name": row["batch_name"],
        "batch_code": row["batch_code"] or f"P{row['phase_id']}-B{row['batch_id']}",
        "course_name": row["course_name"] or row["phase_name"],
        "is_active": bool(row["is_active"]),
    }


def _build_daily_report_data(cursor, args):
    batch_id, b_err = _parse_int_param(args.get("batch_id"), "batch_id")
    if b_err:
        return None, (b_err, 400)

    raw_date = (args.get("date") or args.get("attendance_date") or "").strip()
    if not raw_date:
        target_date = date.today()
    elif not DATE_PATTERN.match(raw_date):
        return None, ("attendance_date must be in YYYY-MM-DD format.", 400)
    else:
        try:
            target_date = datetime.strptime(raw_date, "%Y-%m-%d").date()
        except ValueError:
            return None, ("Invalid calendar date.", 400)

    batch = _fetch_batch_meta(cursor, batch_id)
    if not batch:
        return None, ("Batch not found.", 404)

    raw_phase = args.get("phase_id")
    if raw_phase not in (None, ""):
        pid, p_err = _parse_int_param(raw_phase, "phase_id")
        if p_err:
            return None, (p_err, 400)
        if pid != batch["phase_id"]:
            return None, ("Selected batch does not belong to the chosen phase.", 400)

    cursor.execute(
        "SELECT holiday_name, description FROM holidays WHERE holiday_date = %s LIMIT 1",
        (target_date,),
    )
    holiday = cursor.fetchone()

    cursor.execute(
        """
        SELECT
            l.learner_id,
            l.learner_code,
            u.full_name AS learner_name,
            u.email,
            a.attendance_id,
            a.attendance_status,
            a.arrival_time,
            a.absence_reason,
            a.remarks,
            a.marked_at
        FROM learner_batches lb
        INNER JOIN learners l ON l.learner_id = lb.learner_id
        INNER JOIN users u ON u.user_id = l.user_id
        LEFT JOIN attendance a
            ON a.learner_id = l.learner_id
           AND a.batch_id = lb.batch_id
           AND a.attendance_date = %s
        WHERE lb.batch_id = %s
          AND lb.status = 'ACTIVE'
          AND u.is_active = TRUE
        ORDER BY u.full_name ASC, l.learner_id ASC
        """,
        (target_date, batch_id),
    )
    all_rows = cursor.fetchall()

    total_active = len(all_rows)
    present_cnt = sum(1 for r in all_rows if r["attendance_status"] == "PRESENT")
    absent_cnt = sum(1 for r in all_rows if r["attendance_status"] == "ABSENT")
    late_cnt = sum(1 for r in all_rows if r["attendance_status"] == "LATE")
    leave_cnt = sum(1 for r in all_rows if r["attendance_status"] == "ON_LEAVE")
    marked_cnt = present_cnt + absent_cnt + late_cnt + leave_cnt
    not_marked_cnt = total_active - marked_cnt

    # Exclude approved leave & holidays from denominator; future dates have 0 completed attendance pct
    is_future = target_date > date.today()
    attendance_pct = (
        0.0
        if holiday or is_future
        else _calc_attendance_pct(present_cnt, late_cnt, marked_cnt, leave_cnt)
    )

    search = (args.get("search") or "").strip().lower()
    status_filter = (args.get("status") or "ALL").strip().upper()
    if status_filter not in VALID_DAILY_FILTERS:
        return None, ("Invalid status filter.", 400)

    filtered = []
    for r in all_rows:
        st = r["attendance_status"] or "NOT_MARKED"
        student_id = r["learner_code"] or str(r["learner_id"])
        if status_filter != "ALL" and st != status_filter:
            continue
        if search and not any(
            search in str(v or "").lower()
            for v in (student_id, r["learner_name"], r["email"])
        ):
            continue
        filtered.append(
            {
                "learner_id": r["learner_id"],
                "student_id": student_id,
                "learner_name": r["learner_name"],
                "email": r["email"],
                "attendance_status": st,
                "attendance_date": _format_iso(target_date),
                "arrival_time": _format_time(r["arrival_time"]),
                "absence_reason": r["absence_reason"] or r["remarks"] or "",
                "marked_at": _format_iso(r["marked_at"]),
            }
        )

    export_all = str(args.get("all", "")).lower() == "true"
    page, limit = _parse_pagination(args)
    total_filtered = len(filtered)
    if export_all:
        paged_rows = filtered
        total_pages = 1
    else:
        total_pages = max(1, (total_filtered + limit - 1) // limit)
        if page > total_pages:
            page = total_pages
        start_idx = (page - 1) * limit
        paged_rows = filtered[start_idx : start_idx + limit]

    return {
        "batch": batch,
        "attendance_date": _format_iso(target_date),
        "is_holiday": bool(holiday),
        "holiday_name": holiday["holiday_name"] if holiday else None,
        "is_future_date": is_future,
        "has_attendance_records": marked_cnt > 0,
        "summary": {
            "total_active_learners": total_active,
            "marked_count": marked_cnt,
            "present_count": present_cnt,
            "absent_count": absent_cnt,
            "late_count": late_cnt,
            "on_leave_count": leave_cnt,
            "not_marked_count": not_marked_cnt,
            "attendance_percentage": attendance_pct,
        },
        "rows": paged_rows,
        "pagination": {
            "page": page,
            "limit": limit,
            "total_records": total_filtered,
            "total_pages": total_pages,
        },
    }, None


def _build_monthly_report_data(cursor, args):
    batch_id, b_err = _parse_int_param(args.get("batch_id"), "batch_id")
    if b_err:
        return None, (b_err, 400)

    try:
        year, month, start_dt, end_dt = _parse_month_year(args)
    except ValueError as err:
        return None, (str(err), 400)

    batch = _fetch_batch_meta(cursor, batch_id)
    if not batch:
        return None, ("Batch not found.", 404)

    raw_phase = args.get("phase_id")
    if raw_phase not in (None, ""):
        pid, p_err = _parse_int_param(raw_phase, "phase_id")
        if p_err:
            return None, (p_err, 400)
        if pid != batch["phase_id"]:
            return None, ("Selected batch does not belong to the chosen phase.", 400)

    today = date.today()
    # Never count future dates as completed working days
    effective_end = min(end_dt, today)

    if effective_end < start_dt:
        batch_working_days = 0
        agg_rows = []
        cursor.execute(
            """
            SELECT l.learner_id, l.learner_code, u.full_name AS learner_name, u.email
            FROM learner_batches lb
            INNER JOIN learners l ON l.learner_id = lb.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            WHERE lb.batch_id = %s AND lb.status = 'ACTIVE' AND u.is_active = TRUE
            ORDER BY u.full_name ASC, l.learner_id ASC
            """,
            (batch_id,),
        )
        for lr in cursor.fetchall():
            agg_rows.append(
                {
                    "learner_id": lr["learner_id"],
                    "learner_code": lr["learner_code"],
                    "learner_name": lr["learner_name"],
                    "email": lr["email"],
                    "working_days": 0,
                    "present_days": 0,
                    "absent_days": 0,
                    "late_days": 0,
                    "approved_leave_days": 0,
                }
            )
    else:
        cursor.execute(
            """
            SELECT COUNT(DISTINCT a.attendance_date) AS working_days
            FROM attendance a
            LEFT JOIN holidays h ON h.holiday_date = a.attendance_date
            WHERE a.batch_id = %s
              AND a.attendance_date BETWEEN %s AND %s
              AND h.holiday_id IS NULL
            """,
            (batch_id, start_dt, effective_end),
        )
        batch_working_days = int((cursor.fetchone() or {}).get("working_days") or 0)

        cursor.execute(
            """
            SELECT
                l.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                u.email,
                COUNT(DISTINCT a.attendance_date) AS working_days,
                COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_days,
                COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_days,
                COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_days,
                COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS approved_leave_days
            FROM learner_batches lb
            INNER JOIN learners l ON l.learner_id = lb.learner_id
            INNER JOIN users u ON u.user_id = l.user_id
            LEFT JOIN (
                SELECT att.*
                FROM attendance att
                LEFT JOIN holidays h ON h.holiday_date = att.attendance_date
                WHERE att.batch_id = %s
                  AND att.attendance_date BETWEEN %s AND %s
                  AND h.holiday_id IS NULL
            ) a
                ON a.learner_id = l.learner_id
               AND a.batch_id = lb.batch_id
            WHERE lb.batch_id = %s
              AND lb.status = 'ACTIVE'
              AND u.is_active = TRUE
            GROUP BY l.learner_id, l.learner_code, u.full_name, u.email
            ORDER BY u.full_name ASC, l.learner_id ASC
            """,
            (batch_id, start_dt, effective_end, batch_id),
        )
        agg_rows = cursor.fetchall()

    total_learners = len(agg_rows)
    total_present = sum(int(r["present_days"] or 0) for r in agg_rows)
    total_absent = sum(int(r["absent_days"] or 0) for r in agg_rows)
    total_late = sum(int(r["late_days"] or 0) for r in agg_rows)
    total_leave = sum(int(r["approved_leave_days"] or 0) for r in agg_rows)
    total_recorded_working = sum(int(r["working_days"] or 0) for r in agg_rows)
    avg_pct = _calc_attendance_pct(
        total_present, total_late, total_recorded_working, total_leave
    )

    search = (args.get("search") or "").strip().lower()
    sort_by = (args.get("sort_by") or "name").strip().lower()
    sort_dir = (args.get("sort_dir") or "asc").strip().lower()
    reverse = sort_dir == "desc"

    processed = []
    for r in agg_rows:
        student_id = r["learner_code"] or str(r["learner_id"])
        w_days = int(r["working_days"] or 0)
        p_days = int(r["present_days"] or 0)
        a_days = int(r["absent_days"] or 0)
        l_days = int(r["late_days"] or 0)
        lv_days = int(r["approved_leave_days"] or 0)
        pct = _calc_attendance_pct(p_days, l_days, w_days, lv_days)

        if search and not any(
            search in str(v or "").lower()
            for v in (student_id, r["learner_name"], r["email"])
        ):
            continue

        processed.append(
            {
                "learner_id": r["learner_id"],
                "student_id": student_id,
                "learner_name": r["learner_name"],
                "email": r["email"],
                "working_days": w_days,
                "present_days": p_days,
                "absent_days": a_days,
                "late_days": l_days,
                "approved_leave_days": lv_days,
                "countable_days": max(0, w_days - lv_days),
                "attendance_percentage": pct,
            }
        )

    if sort_by == "percentage":
        processed.sort(
            key=lambda x: (x["attendance_percentage"], x["learner_name"].lower()),
            reverse=reverse,
        )
    elif sort_by == "student_id":
        processed.sort(key=lambda x: x["student_id"].lower(), reverse=reverse)
    else:
        processed.sort(key=lambda x: x["learner_name"].lower(), reverse=reverse)

    export_all = str(args.get("all", "")).lower() == "true"
    page, limit = _parse_pagination(args)
    total_filtered = len(processed)
    if export_all:
        paged_rows = processed
        total_pages = 1
    else:
        total_pages = max(1, (total_filtered + limit - 1) // limit)
        if page > total_pages:
            page = total_pages
        start_idx = (page - 1) * limit
        paged_rows = processed[start_idx : start_idx + limit]

    return {
        "batch": batch,
        "month": month,
        "year": year,
        "month_year": f"{year:04d}-{month:02d}",
        "start_date": _format_iso(start_dt),
        "end_date": _format_iso(end_dt),
        "has_attendance_records": total_recorded_working > 0,
        "summary": {
            "total_learners": total_learners,
            "total_working_days": batch_working_days,
            "total_present_days": total_present,
            "total_absent_days": total_absent,
            "total_late_days": total_late,
            "total_approved_leave_days": total_leave,
            "average_attendance_percentage": avg_pct,
        },
        "rows": paged_rows,
        "pagination": {
            "page": page,
            "limit": limit,
            "total_records": total_filtered,
            "total_pages": total_pages,
        },
    }, None


def _build_learner_report_data(cursor, learner_id, args):
    cursor.execute(
        """
        SELECT
            l.learner_id,
            l.user_id,
            l.learner_code,
            u.full_name,
            u.email,
            u.is_active,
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
    learner_row = cursor.fetchone()
    if not learner_row:
        return None, ("Learner not found.", 404)

    cursor.execute(
        """
        SELECT
            lb.batch_id,
            lb.status AS enrollment_status,
            lb.enrollment_date,
            b.batch_name,
            b.batch_code,
            b.course_name,
            p.phase_id,
            p.phase_name
        FROM learner_batches lb
        INNER JOIN batches b ON b.batch_id = lb.batch_id
        INNER JOIN phases p ON p.phase_id = b.phase_id
        WHERE lb.learner_id = %s
        ORDER BY (lb.status = 'ACTIVE') DESC, lb.enrollment_date DESC, b.batch_id ASC
        """,
        (learner_id,),
    )
    enrollments = cursor.fetchall()
    primary = enrollments[0] if enrollments else None

    raw_batch = args.get("batch_id")
    batch_filter = None
    if raw_batch not in (None, ""):
        batch_filter, b_err = _parse_int_param(raw_batch, "batch_id")
        if b_err:
            return None, (b_err, 400)

    has_month_filter = bool(
        (args.get("month_year") or "").strip()
        or args.get("month") not in (None, "")
        or args.get("year") not in (None, "")
    )
    month_label = None
    start_dt = None
    end_dt = None
    if has_month_filter:
        try:
            year, month, start_dt, end_dt = _parse_month_year(args)
            month_label = f"{year:04d}-{month:02d}"
        except ValueError as err:
            return None, (str(err), 400)

    today = date.today()
    sql = """
        SELECT
            a.attendance_id,
            a.attendance_date,
            a.attendance_status,
            a.arrival_time,
            a.absence_reason,
            a.remarks,
            a.batch_id,
            b.batch_name,
            p.phase_name,
            tu.full_name AS trainer_name
        FROM attendance a
        INNER JOIN batches b ON b.batch_id = a.batch_id
        INNER JOIN phases p ON p.phase_id = b.phase_id
        INNER JOIN trainers t ON t.trainer_id = a.trainer_id
        INNER JOIN users tu ON tu.user_id = t.user_id
        LEFT JOIN holidays h ON h.holiday_date = a.attendance_date
        WHERE a.learner_id = %s
          AND a.attendance_date <= %s
          AND h.holiday_id IS NULL
    """
    params = [learner_id, today]
    if batch_filter is not None:
        sql += " AND a.batch_id = %s"
        params.append(batch_filter)
    if start_dt and end_dt:
        sql += " AND a.attendance_date BETWEEN %s AND %s"
        params.extend([start_dt, min(end_dt, today)])
    sql += " ORDER BY a.attendance_date DESC, b.batch_id ASC"

    cursor.execute(sql, tuple(params))
    att_rows = cursor.fetchall()

    working_days = len(att_rows)
    present_days = sum(1 for r in att_rows if r["attendance_status"] == "PRESENT")
    absent_days = sum(1 for r in att_rows if r["attendance_status"] == "ABSENT")
    late_days = sum(1 for r in att_rows if r["attendance_status"] == "LATE")
    leave_days = sum(1 for r in att_rows if r["attendance_status"] == "ON_LEAVE")
    pct = _calc_attendance_pct(present_days, late_days, working_days, leave_days)

    # Monthly breakdown (all non-holiday dates up to today)
    mb_sql = """
        SELECT
            DATE_FORMAT(a.attendance_date, '%Y-%m') AS ym,
            COUNT(*) AS working_days,
            COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_days,
            COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_days,
            COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_days,
            COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS approved_leave_days
        FROM attendance a
        LEFT JOIN holidays h ON h.holiday_date = a.attendance_date
        WHERE a.learner_id = %s
          AND a.attendance_date <= %s
          AND h.holiday_id IS NULL
    """
    mb_params = [learner_id, today]
    if batch_filter is not None:
        mb_sql += " AND a.batch_id = %s"
        mb_params.append(batch_filter)
    mb_sql += " GROUP BY ym ORDER BY ym DESC"
    cursor.execute(mb_sql, tuple(mb_params))
    monthly_breakdown = []
    for mr in cursor.fetchall():
        mw = int(mr["working_days"] or 0)
        mp = int(mr["present_days"] or 0)
        ma = int(mr["absent_days"] or 0)
        ml = int(mr["late_days"] or 0)
        mlv = int(mr["approved_leave_days"] or 0)
        monthly_breakdown.append(
            {
                "month": mr["ym"],
                "working_days": mw,
                "present_days": mp,
                "absent_days": ma,
                "late_days": ml,
                "approved_leave_days": mlv,
                "attendance_percentage": _calc_attendance_pct(mp, ml, mw, mlv),
            }
        )

    cursor.execute(
        """
        SELECT
            la.leave_id,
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
        (learner_id,),
    )
    leave_history = [
        {
            "leave_id": lv["leave_id"],
            "batch_id": lv["batch_id"],
            "batch_name": lv["batch_name"],
            "phase_name": lv["phase_name"],
            "start_date": _format_iso(lv["start_date"]),
            "end_date": _format_iso(lv["end_date"]),
            "leave_reason": lv["leave_reason"],
            "leave_status": lv["leave_status"],
            "applied_at": _format_iso(lv["applied_at"]),
            "reviewed_at": _format_iso(lv["reviewed_at"]),
            "reviewer_remarks": lv["reviewer_remarks"],
            "reviewer_name": lv["reviewer_name"],
        }
        for lv in cursor.fetchall()
    ]

    return {
        "learner": {
            "learner_id": learner_row["learner_id"],
            "student_id": learner_row["learner_code"] or str(learner_row["learner_id"]),
            "name": learner_row["full_name"],
            "email": learner_row["email"],
            "is_active": bool(learner_row["is_active"]),
            "branch": learner_row["branch"] or "",
            "academic_year": learner_row["academic_year"] or "",
            "college": learner_row["college"] or "",
            "phase_name": primary["phase_name"] if primary else "—",
            "batch_id": primary["batch_id"] if primary else None,
            "batch_name": primary["batch_name"] if primary else "Unassigned",
            "course_name": (
                primary["course_name"] or primary["phase_name"] if primary else "—"
            ),
            "enrollments": [
                {
                    "batch_id": e["batch_id"],
                    "batch_name": e["batch_name"],
                    "phase_name": e["phase_name"],
                    "course_name": e["course_name"] or e["phase_name"],
                    "status": e["enrollment_status"],
                }
                for e in enrollments
            ],
        },
        "month_year": month_label,
        "summary": {
            "working_days": working_days,
            "present_days": present_days,
            "absent_days": absent_days,
            "late_days": late_days,
            "approved_leave_days": leave_days,
            "countable_days": max(0, working_days - leave_days),
            "attendance_percentage": pct,
        },
        "monthly_breakdown": monthly_breakdown,
        "attendance_history": [
            {
                "attendance_id": r["attendance_id"],
                "attendance_date": _format_iso(r["attendance_date"]),
                "status": r["attendance_status"],
                "batch_id": r["batch_id"],
                "batch_name": r["batch_name"],
                "phase_name": r["phase_name"],
                "arrival_time": _format_time(r["arrival_time"]),
                "absence_reason": r["absence_reason"] or r["remarks"] or "",
                "trainer_name": r["trainer_name"],
            }
            for r in att_rows
        ],
        "leave_history": leave_history,
    }, None


def _build_batch_report_data(cursor, args):
    batch_id, b_err = _parse_int_param(args.get("batch_id"), "batch_id")
    if b_err:
        return None, (b_err, 400)

    batch = _fetch_batch_meta(cursor, batch_id)
    if not batch:
        return None, ("Batch not found.", 404)

    raw_phase = args.get("phase_id")
    if raw_phase not in (None, ""):
        pid, p_err = _parse_int_param(raw_phase, "phase_id")
        if p_err:
            return None, (p_err, 400)
        if pid != batch["phase_id"]:
            return None, ("Selected batch does not belong to the chosen phase.", 400)

    has_month = bool(
        (args.get("month_year") or "").strip()
        or args.get("month") not in (None, "")
        or args.get("year") not in (None, "")
    )
    today = date.today()
    date_filter_sql = " AND att.attendance_date <= %s "
    date_params = [today]
    month_label = None
    if has_month:
        try:
            year, month, start_dt, end_dt = _parse_month_year(args)
            month_label = f"{year:04d}-{month:02d}"
            eff_end = min(end_dt, today)
            if eff_end < start_dt:
                date_filter_sql = " AND 1=0 "
                date_params = []
            else:
                date_filter_sql = " AND att.attendance_date BETWEEN %s AND %s "
                date_params = [start_dt, eff_end]
        except ValueError as err:
            return None, (str(err), 400)

    cursor.execute(
        f"""
        SELECT
            l.learner_id,
            l.learner_code,
            u.full_name AS learner_name,
            u.email,
            COUNT(DISTINCT a.attendance_date) AS working_days,
            COALESCE(SUM(a.attendance_status = 'PRESENT'), 0) AS present_days,
            COALESCE(SUM(a.attendance_status = 'ABSENT'), 0) AS absent_days,
            COALESCE(SUM(a.attendance_status = 'LATE'), 0) AS late_days,
            COALESCE(SUM(a.attendance_status = 'ON_LEAVE'), 0) AS approved_leave_days
        FROM learner_batches lb
        INNER JOIN learners l ON l.learner_id = lb.learner_id
        INNER JOIN users u ON u.user_id = l.user_id
        LEFT JOIN (
            SELECT att.*
            FROM attendance att
            LEFT JOIN holidays h ON h.holiday_date = att.attendance_date
            WHERE att.batch_id = %s
              AND h.holiday_id IS NULL
              {date_filter_sql}
        ) a
            ON a.learner_id = l.learner_id
           AND a.batch_id = lb.batch_id
        WHERE lb.batch_id = %s
          AND lb.status = 'ACTIVE'
          AND u.is_active = TRUE
        GROUP BY l.learner_id, l.learner_code, u.full_name, u.email
        ORDER BY u.full_name ASC, l.learner_id ASC
        """,
        (batch_id, *date_params, batch_id),
    )
    rows = cursor.fetchall()

    total_learners = len(rows)
    present_cnt = sum(int(r["present_days"] or 0) for r in rows)
    absent_cnt = sum(int(r["absent_days"] or 0) for r in rows)
    late_cnt = sum(int(r["late_days"] or 0) for r in rows)
    leave_cnt = sum(int(r["approved_leave_days"] or 0) for r in rows)
    working_total = sum(int(r["working_days"] or 0) for r in rows)
    avg_pct = _calc_attendance_pct(present_cnt, late_cnt, working_total, leave_cnt)

    search = (args.get("search") or "").strip().lower()
    comparison_rows = []
    for r in rows:
        student_id = r["learner_code"] or str(r["learner_id"])
        w_days = int(r["working_days"] or 0)
        p_days = int(r["present_days"] or 0)
        a_days = int(r["absent_days"] or 0)
        l_days = int(r["late_days"] or 0)
        lv_days = int(r["approved_leave_days"] or 0)
        pct = _calc_attendance_pct(p_days, l_days, w_days, lv_days)
        if search and not any(
            search in str(v or "").lower()
            for v in (student_id, r["learner_name"], r["email"])
        ):
            continue
        comparison_rows.append(
            {
                "learner_id": r["learner_id"],
                "student_id": student_id,
                "learner_name": r["learner_name"],
                "email": r["email"],
                "working_days": w_days,
                "present_days": p_days,
                "absent_days": a_days,
                "late_days": l_days,
                "approved_leave_days": lv_days,
                "attendance_percentage": pct,
            }
        )

    export_all = str(args.get("all", "")).lower() == "true"
    page, limit = _parse_pagination(args)
    total_filtered = len(comparison_rows)
    if export_all:
        paged_rows = comparison_rows
        total_pages = 1
    else:
        total_pages = max(1, (total_filtered + limit - 1) // limit)
        if page > total_pages:
            page = total_pages
        start_idx = (page - 1) * limit
        paged_rows = comparison_rows[start_idx : start_idx + limit]

    return {
        "batch": batch,
        "month_year": month_label,
        "has_attendance_records": working_total > 0,
        "summary": {
            "total_active_learners": total_learners,
            "present_count": present_cnt,
            "absent_count": absent_cnt,
            "late_count": late_cnt,
            "approved_leave_count": leave_cnt,
            "average_attendance_percentage": avg_pct,
        },
        "distribution": {
            "present": present_cnt,
            "absent": absent_cnt,
            "late": late_cnt,
            "on_leave": leave_cnt,
        },
        "rows": paged_rows,
        "pagination": {
            "page": page,
            "limit": limit,
            "total_records": total_filtered,
            "total_pages": total_pages,
        },
    }, None


# ============================================================
# REPORT JSON ENDPOINTS
# ============================================================


@admin_reports_bp.route("/daily", methods=["GET"])
@admin_required
def admin_daily_report():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503
    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        payload, err = _build_daily_report_data(cursor, request.args)
        if err:
            return jsonify({"error": err[0]}), err[1]
        return jsonify(payload), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to generate daily attendance report."}), 500
    finally:
        _close_db(cursor, connection)


@admin_reports_bp.route("/monthly", methods=["GET"])
@admin_required
def admin_monthly_report():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503
    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        payload, err = _build_monthly_report_data(cursor, request.args)
        if err:
            return jsonify({"error": err[0]}), err[1]
        return jsonify(payload), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to generate monthly attendance report."}), 500
    finally:
        _close_db(cursor, connection)


@admin_reports_bp.route("/learner/<int:learner_id>", methods=["GET"])
@admin_required
def admin_individual_learner_report(learner_id):
    if learner_id <= 0:
        return jsonify({"error": "Valid learner_id is required."}), 400
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503
    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        payload, err = _build_learner_report_data(cursor, learner_id, request.args)
        if err:
            return jsonify({"error": err[0]}), err[1]
        return jsonify(payload), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to generate learner report."}), 500
    finally:
        _close_db(cursor, connection)


@admin_reports_bp.route("/batch", methods=["GET"])
@admin_required
def admin_batch_report():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503
    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        payload, err = _build_batch_report_data(cursor, request.args)
        if err:
            return jsonify({"error": err[0]}), err[1]
        return jsonify(payload), 200
    except mysql.connector.Error:
        return jsonify({"error": "Failed to generate batch attendance report."}), 500
    finally:
        _close_db(cursor, connection)


# ============================================================
# REPORT EXPORT (CSV & EXCEL)
# ============================================================


def _prepare_export_table(cursor, report_type, args):
    export_args = dict(args)
    export_args["all"] = "true"

    if report_type == "daily":
        data, err = _build_daily_report_data(cursor, export_args)
        if err:
            return None, err
        title = (
            f"Daily Attendance Report - {data['batch']['phase_name']} / "
            f"{data['batch']['batch_name']} ({data['attendance_date']})"
        )
        headers = [
            "Learner ID",
            "Learner Name",
            "Email",
            "Attendance Status",
            "Attendance Date",
            "Arrival Time",
            "Notes",
        ]
        rows = [
            [
                r["student_id"],
                r["learner_name"],
                r["email"],
                r["attendance_status"],
                r["attendance_date"],
                r["arrival_time"] or "",
                r["absence_reason"] or "",
            ]
            for r in data["rows"]
        ]
        filename = f"daily_attendance_batch_{data['batch']['batch_id']}_{data['attendance_date']}"
        return {"title": title, "headers": headers, "rows": rows, "filename": filename}, None

    if report_type == "monthly":
        data, err = _build_monthly_report_data(cursor, export_args)
        if err:
            return None, err
        title = (
            f"Monthly Attendance Report - {data['batch']['phase_name']} / "
            f"{data['batch']['batch_name']} ({data['month_year']})"
        )
        headers = [
            "Learner ID",
            "Learner Name",
            "Email",
            "Total Working Days",
            "Present Days",
            "Absent Days",
            "Late Days",
            "Approved Leave Days",
            "Attendance Percentage (%)",
        ]
        rows = [
            [
                r["student_id"],
                r["learner_name"],
                r["email"],
                r["working_days"],
                r["present_days"],
                r["absent_days"],
                r["late_days"],
                r["approved_leave_days"],
                r["attendance_percentage"],
            ]
            for r in data["rows"]
        ]
        filename = f"monthly_attendance_batch_{data['batch']['batch_id']}_{data['month_year']}"
        return {"title": title, "headers": headers, "rows": rows, "filename": filename}, None

    if report_type == "learner":
        learner_id, l_err = _parse_int_param(args.get("learner_id"), "learner_id")
        if l_err:
            return None, (l_err, 400)
        data, err = _build_learner_report_data(cursor, learner_id, export_args)
        if err:
            return None, err
        lr = data["learner"]
        title = (
            f"Individual Learner Report - {lr['name']} ({lr['student_id']}) "
            f"[{data['summary']['attendance_percentage']}%]"
        )
        headers = [
            "Attendance Date",
            "Phase",
            "Batch",
            "Attendance Status",
            "Arrival Time",
            "Notes / Reason",
            "Marked By Trainer",
        ]
        rows = [
            [
                r["attendance_date"],
                r["phase_name"],
                r["batch_name"],
                r["status"],
                r["arrival_time"] or "",
                r["absence_reason"] or "",
                r["trainer_name"] or "",
            ]
            for r in data["attendance_history"]
        ]
        filename = f"learner_report_{lr['learner_id']}"
        return {"title": title, "headers": headers, "rows": rows, "filename": filename}, None

    if report_type == "batch":
        data, err = _build_batch_report_data(cursor, export_args)
        if err:
            return None, err
        title = (
            f"Batch-wise Attendance Report - {data['batch']['phase_name']} / "
            f"{data['batch']['batch_name']}"
        )
        headers = [
            "Learner ID",
            "Learner Name",
            "Email",
            "Working Days",
            "Present Days",
            "Absent Days",
            "Late Days",
            "Approved Leave Days",
            "Attendance Percentage (%)",
        ]
        rows = [
            [
                r["student_id"],
                r["learner_name"],
                r["email"],
                r["working_days"],
                r["present_days"],
                r["absent_days"],
                r["late_days"],
                r["approved_leave_days"],
                r["attendance_percentage"],
            ]
            for r in data["rows"]
        ]
        filename = f"batch_report_{data['batch']['batch_id']}"
        return {"title": title, "headers": headers, "rows": rows, "filename": filename}, None

    return None, ("report_type must be one of daily, monthly, learner, batch.", 400)


@admin_reports_bp.route("/export", methods=["GET"])
@admin_required
def export_admin_report():
    report_type = (request.args.get("report_type") or "daily").strip().lower()
    export_format = (request.args.get("format") or "csv").strip().lower()
    if export_format not in ("csv", "xlsx"):
        return jsonify({"error": "format must be csv or xlsx."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        table_data, err = _prepare_export_table(cursor, report_type, request.args)
        if err:
            return jsonify({"error": err[0]}), err[1]

        if export_format == "csv":
            sio = StringIO()
            writer = csv.writer(sio)
            writer.writerow(table_data["headers"])
            for row in table_data["rows"]:
                writer.writerow(row)
            csv_bytes = BytesIO(sio.getvalue().encode("utf-8-sig"))
            return send_file(
                csv_bytes,
                mimetype="text/csv; charset=utf-8",
                as_attachment=True,
                download_name=f"{table_data['filename']}.csv",
            )

        wb = Workbook()
        ws = wb.active
        ws.title = report_type.title()

        ws.append([table_data["title"]])
        ws.merge_cells(
            start_row=1,
            start_column=1,
            end_row=1,
            end_column=len(table_data["headers"]),
        )
        ws["A1"].font = Font(bold=True, size=12, color="1E113A")
        ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
        ws.append([f"Generated: {date.today().isoformat()}"])
        ws.append([])

        header_row_idx = 4
        ws.append(table_data["headers"])
        header_fill = PatternFill(
            start_color="4C1D95", end_color="4C1D95", fill_type="solid"
        )
        header_font = Font(bold=True, color="FFFFFF")
        for col_idx in range(1, len(table_data["headers"]) + 1):
            cell = ws.cell(row=header_row_idx, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="left", vertical="center")

        for r in table_data["rows"]:
            ws.append(r)

        for col_idx, header in enumerate(table_data["headers"], start=1):
            max_len = len(str(header))
            for r in table_data["rows"][:200]:
                if col_idx - 1 < len(r):
                    max_len = max(max_len, len(str(r[col_idx - 1])))
            col_letter = ws.cell(row=header_row_idx, column=col_idx).column_letter
            ws.column_dimensions[col_letter].width = min(42, max(14, max_len + 4))

        bio = BytesIO()
        wb.save(bio)
        bio.seek(0)
        return send_file(
            bio,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"{table_data['filename']}.xlsx",
        )
    except mysql.connector.Error:
        return jsonify({"error": "Failed to export attendance report."}), 500
    finally:
        _close_db(cursor, connection)

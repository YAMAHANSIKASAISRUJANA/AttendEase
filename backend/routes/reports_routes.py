from datetime import date, datetime, timedelta

import mysql.connector
import csv
import io
from flask import Blueprint, jsonify, request, Response

from config.database import get_db_connection
from middleware.auth import admin_required


reports_bp = Blueprint(
    "reports_bp",
    __name__,
    url_prefix="/api/admin/reports"
)


def _close_db(cursor, connection):
    if cursor is not None:
        cursor.close()

    if connection is not None and connection.is_connected():
        connection.close()


def _parse_date(value, field_name):
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        raise ValueError(
            f"Invalid {field_name}. Use YYYY-MM-DD format."
        )


def _get_report_filters():
    start_value = request.args.get("start_date")
    end_value = request.args.get("end_date")
    batch_value = request.args.get("batch_id")

    try:
        start_date = _parse_date(
            start_value, "start_date"
        ) if start_value else date.today()

        end_date = _parse_date(
            end_value, "end_date"
        ) if end_value else start_date

        if start_date > end_date:
            return None, "start_date cannot be after end_date."

        batch_id = None
        if batch_value:
            batch_id = int(batch_value)
            if batch_id <= 0:
                raise ValueError

        return {
            "start_date": start_date,
            "end_date": end_date,
            "batch_id": batch_id
        }, None

    except (ValueError, TypeError):
        return None, "Invalid date or batch_id filter."


@reports_bp.route("/daily", methods=["GET"])
@admin_required
def get_daily_report():
    report_date_value = request.args.get("date")

    try:
        report_date = (
            _parse_date(report_date_value, "date")
            if report_date_value
            else date.today()
        )
    except ValueError as error:
        return jsonify({"error": str(error)}), 400

    batch_id = request.args.get("batch_id")

    try:
        if batch_id:
            batch_id = int(batch_id)
            if batch_id <= 0:
                raise ValueError
    except (ValueError, TypeError):
        return jsonify({"error": "Invalid batch_id."}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({
            "error": "Database connection unavailable."
        }), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        sql = """
            SELECT
                a.attendance_id,
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.remarks,
                l.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                b.batch_id,
                b.batch_name,
                b.batch_code,
                p.phase_name
            FROM attendance a
            INNER JOIN learners l
                ON l.learner_id = a.learner_id
            INNER JOIN users u
                ON u.user_id = l.user_id
            INNER JOIN batches b
                ON b.batch_id = a.batch_id
            INNER JOIN phases p
                ON p.phase_id = b.phase_id
            WHERE a.attendance_date = %s
        """

        params = [report_date]

        if batch_id:
            sql += " AND a.batch_id = %s"
            params.append(batch_id)

        sql += """
            ORDER BY p.phase_name, b.batch_name, u.full_name
        """

        cursor.execute(sql, tuple(params))
        records = cursor.fetchall()

        status_counts = {
            "PRESENT": 0,
            "ABSENT": 0,
            "LATE": 0,
            "ON_LEAVE": 0
        }

        for record in records:
            status = record["attendance_status"]
            if status in status_counts:
                status_counts[status] += 1

            if record["attendance_date"]:
                record["attendance_date"] = (
                    record["attendance_date"].isoformat()
                )

            if record["arrival_time"]:
                record["arrival_time"] = str(
                    record["arrival_time"]
                )

        return jsonify({
            "report_date": report_date.isoformat(),
            "total_records": len(records),
            "status_counts": status_counts,
            "attendance_records": records
        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to generate daily report."
        }), 500

    finally:
        _close_db(cursor, connection)


@reports_bp.route("/summary", methods=["GET"])
@admin_required
def get_attendance_summary():
    filters, error = _get_report_filters()

    if error:
        return jsonify({"error": error}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({
            "error": "Database connection unavailable."
        }), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        sql = """
            SELECT
                a.attendance_status,
                COUNT(*) AS total
            FROM attendance a
            WHERE a.attendance_date BETWEEN %s AND %s
        """

        params = [
            filters["start_date"],
            filters["end_date"]
        ]

        if filters["batch_id"]:
            sql += " AND a.batch_id = %s"
            params.append(filters["batch_id"])

        sql += """
            GROUP BY a.attendance_status
            ORDER BY a.attendance_status
        """

        cursor.execute(sql, tuple(params))
        rows = cursor.fetchall()

        status_counts = {
            "PRESENT": 0,
            "ABSENT": 0,
            "LATE": 0,
            "ON_LEAVE": 0
        }

        for row in rows:
            status = row["attendance_status"]
            if status in status_counts:
                status_counts[status] = int(row["total"])

        total_records = sum(status_counts.values())

        return jsonify({
            "start_date": filters["start_date"].isoformat(),
            "end_date": filters["end_date"].isoformat(),
            "batch_id": filters["batch_id"],
            "total_records": total_records,
            "status_counts": status_counts
        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to generate attendance summary."
        }), 500

    finally:
        _close_db(cursor, connection)




@reports_bp.route("/learner/<int:learner_id>", methods=["GET"])
@admin_required
def get_individual_learner_report(learner_id):

    start_value = request.args.get("start_date")
    end_value = request.args.get("end_date")
    batch_value = request.args.get("batch_id")

    try:
        if not start_value or not end_value or not batch_value:
            return jsonify({
                "error": "start_date, end_date and batch_id are required."
            }), 400

        start_date = _parse_date(start_value, "start_date")
        end_date = _parse_date(end_value, "end_date")
        batch_id = int(batch_value)

        if start_date > end_date or batch_id <= 0:
            return jsonify({
                "error": "Invalid date range or batch_id."
            }), 400

    except (ValueError, TypeError) as error:
        return jsonify({"error": str(error)}), 400

    connection = get_db_connection()

    if not connection:
        return jsonify({
            "error": "Database connection unavailable."
        }), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        # 1. Verify learner and batch enrollment
        cursor.execute("""
            SELECT
                l.learner_id,
                l.learner_code,
                u.full_name AS learner_name,
                lb.batch_id
            FROM learners l
            INNER JOIN users u
                ON u.user_id = l.user_id
            INNER JOIN learner_batches lb
                ON lb.learner_id = l.learner_id
            WHERE l.learner_id = %s
            AND lb.batch_id = %s
        """, (learner_id, batch_id))

        learner = cursor.fetchone()

        if not learner:
            return jsonify({
                "error": "Learner not found in the selected batch."
            }), 404

        # 2. Get completed sessions
        cursor.execute("""
            SELECT session_date
            FROM sessions
            WHERE batch_id = %s
            AND session_status = 'COMPLETED'
            AND session_date BETWEEN %s AND %s
        """, (batch_id, start_date, end_date))

        session_dates = {
            row["session_date"]
            for row in cursor.fetchall()
        }

        # 3. Get holidays
        cursor.execute("""
            SELECT holiday_date
            FROM holidays
            WHERE holiday_date BETWEEN %s AND %s
        """, (start_date, end_date))

        holiday_dates = {
            row["holiday_date"]
            for row in cursor.fetchall()
        }

        # 4. Collect approved leave dates from both tables
        approved_leave_dates = set()

        cursor.execute("""
            SELECT start_date, end_date
            FROM leave_applications
            WHERE learner_id = %s
            AND batch_id = %s
            AND leave_status = 'APPROVED'
            AND start_date <= %s
            AND end_date >= %s
        """, (learner_id, batch_id, end_date, start_date))

        leave_rows = cursor.fetchall()

        cursor.execute("""
            SELECT start_date, end_date
            FROM official_leave_permissions
            WHERE learner_id = %s
            AND batch_id = %s
            AND start_date <= %s
            AND end_date >= %s
        """, (learner_id, batch_id, end_date, start_date))

        leave_rows.extend(cursor.fetchall())

        for leave in leave_rows:
            current_date = max(leave["start_date"], start_date)
            last_date = min(leave["end_date"], end_date)

            while current_date <= last_date:
                if (
                    current_date in session_dates
                    and current_date not in holiday_dates
                ):
                    approved_leave_dates.add(current_date)

                current_date += timedelta(days=1)

        # 5. Calculate effective working dates
        working_dates = session_dates - holiday_dates
        effective_working_dates = (
            working_dates - approved_leave_dates
        )

        # 6. Get attendance records
        cursor.execute("""
            SELECT attendance_date, attendance_status
            FROM attendance
            WHERE learner_id = %s
            AND batch_id = %s
            AND attendance_date BETWEEN %s AND %s
        """, (learner_id, batch_id, start_date, end_date))

        attendance_rows = cursor.fetchall()

        status_counts = {
            "PRESENT": 0,
            "LATE": 0,
            "ABSENT": 0,
            "ON_LEAVE": 0
        }

        recorded_dates = set()

        for row in attendance_rows:
            attendance_date = row["attendance_date"]

            if attendance_date not in effective_working_dates:
                continue

            status = row["attendance_status"]

            if status in status_counts:
                status_counts[status] += 1
                recorded_dates.add(attendance_date)

        # 7. Calculate attendance percentage
        effective_working_days = len(effective_working_dates)

        present_days = status_counts["PRESENT"]
        late_days = status_counts["LATE"]

        attended_days = present_days + late_days

        unmarked_sessions = (
            effective_working_days - len(recorded_dates)
        )

        absent_days = (
            effective_working_days - attended_days
        )

        if effective_working_days > 0:
            attendance_percentage = round(
                (attended_days / effective_working_days) * 100,
                2
            )

            if attendance_percentage < 75:
                risk_status = "AT_RISK"
            elif attendance_percentage <= 90:
                risk_status = "NEEDS_MONITORING"
            else:
                risk_status = "GOOD_ATTENDANCE"
        else:
            attendance_percentage = None
            risk_status = "NO_WORKING_DAYS"

        return jsonify({
            "learner_id": learner_id,
            "learner_name": learner["learner_name"],
            "learner_code": learner["learner_code"],
            "batch_id": batch_id,
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "total_completed_sessions": len(session_dates),
            "holidays_excluded": len(
                session_dates & holiday_dates
            ),
            "approved_leave_days": len(approved_leave_dates),
            "working_days": effective_working_days,
            "present_days": present_days,
            "late_days": late_days,
            "absent_days": absent_days,
            "unmarked_sessions": unmarked_sessions,
            "attended_days": attended_days,
            "attendance_percentage": attendance_percentage,
            "risk_status": risk_status,
            "status_counts": status_counts
        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to generate individual learner report."
        }), 500

    finally:
        _close_db(cursor, connection)



@reports_bp.route("/batch-wise", methods=["GET"])
@admin_required
def get_batch_wise_report():

    filters, error = _get_report_filters()
    if error:
        return jsonify({"error": error}), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        start_date = filters["start_date"]
        end_date = filters["end_date"]
        batch_filter = filters["batch_id"]

        batch_sql = """
            SELECT b.batch_id, b.batch_name, b.batch_code,
                   b.course_name, p.phase_name
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
        """
        batch_params = []

        if batch_filter:
            batch_sql += " WHERE b.batch_id = %s"
            batch_params.append(batch_filter)

        cursor.execute(batch_sql, tuple(batch_params))
        batches = cursor.fetchall()

        cursor.execute("""
            SELECT batch_id, learner_id
            FROM learner_batches
            WHERE status = 'ACTIVE'
        """)
        enrollments = cursor.fetchall()

        cursor.execute("""
            SELECT batch_id, session_date
            FROM sessions
            WHERE session_status = 'COMPLETED'
            AND session_date BETWEEN %s AND %s
        """, (start_date, end_date))
        sessions = cursor.fetchall()

        cursor.execute("""
            SELECT holiday_date
            FROM holidays
            WHERE holiday_date BETWEEN %s AND %s
        """, (start_date, end_date))
        holidays = {
            row["holiday_date"] for row in cursor.fetchall()
        }

        cursor.execute("""
            SELECT learner_id, batch_id, start_date, end_date
            FROM leave_applications
            WHERE leave_status = 'APPROVED'
            AND start_date <= %s AND end_date >= %s

            UNION ALL

            SELECT learner_id, batch_id, start_date, end_date
            FROM official_leave_permissions
            WHERE start_date <= %s AND end_date >= %s
        """, (end_date, start_date, end_date, start_date))
        leave_rows = cursor.fetchall()

        cursor.execute("""
            SELECT learner_id, batch_id, attendance_date,
                   attendance_status
            FROM attendance
            WHERE attendance_date BETWEEN %s AND %s
        """, (start_date, end_date))
        attendance_rows = cursor.fetchall()

        enrollment_map = {}
        for row in enrollments:
            enrollment_map.setdefault(row["batch_id"], set()).add(
                row["learner_id"]
            )

        session_map = {}
        for row in sessions:
            if row["session_date"] not in holidays:
                session_map.setdefault(row["batch_id"], set()).add(
                    row["session_date"]
                )

        leave_map = {}
        for leave in leave_rows:
            current = max(leave["start_date"], start_date)
            last = min(leave["end_date"], end_date)

            while current <= last:
                leave_map.setdefault(
                    (leave["batch_id"], leave["learner_id"]), set()
                ).add(current)
                current += timedelta(days=1)

        attendance_map = {}
        for row in attendance_rows:
            attendance_map[
                (row["batch_id"], row["learner_id"], row["attendance_date"])
            ] = row["attendance_status"]

        reports = []

        for batch in batches:
            batch_id = batch["batch_id"]
            learners = enrollment_map.get(batch_id, set())
            session_dates = session_map.get(batch_id, set())

            present = 0
            late = 0
            absent = 0
            on_leave = 0
            approved_leave_days = 0

            for learner_id in learners:
                approved_dates = leave_map.get(
                    (batch_id, learner_id), set()
                )

                for session_date in session_dates:
                    if session_date in approved_dates:
                        approved_leave_days += 1
                        continue

                    status = attendance_map.get(
                        (batch_id, learner_id, session_date)
                    )

                    if status == "PRESENT":
                        present += 1
                    elif status == "LATE":
                        late += 1
                    elif status == "ON_LEAVE":
                        on_leave += 1
                        absent += 1
                    else:
                        # ABSENT and unmarked sessions
                        absent += 1

            working_records = (
                present + late + absent
            )

            attended = present + late

            percentage = (
                round(attended / working_records * 100, 2)
                if working_records else None
            )

            if percentage is None:
                risk_status = "NO_WORKING_DAYS"
            elif percentage < 75:
                risk_status = "AT_RISK"
            elif percentage <= 90:
                risk_status = "NEEDS_MONITORING"
            else:
                risk_status = "GOOD_ATTENDANCE"

            reports.append({
                "batch_id": batch_id,
                "batch_name": batch["batch_name"],
                "batch_code": batch["batch_code"],
                "course_name": batch["course_name"],
                "phase_name": batch["phase_name"],
                "total_learners": len(learners),
                "total_completed_sessions": len(session_dates),
                "holidays_excluded": len(
                    holidays & session_dates
                ),
                "approved_leave_records_excluded": approved_leave_days,
                "present_records": present,
                "late_records": late,
                "absent_records": absent,
                "on_leave_records": on_leave,
                "total_attendance_records": working_records,
                "attended_records": attended,
                "attendance_percentage": percentage,
                "risk_status": risk_status
            })

        return jsonify({
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "batch_id": batch_filter,
            "total_batches": len(reports),
            "batch_reports": reports
        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to generate batch-wise report."
        }), 500

    finally:
        _close_db(cursor, connection)


@reports_bp.route("/export/csv", methods=["GET"])
@admin_required
def export_attendance_csv():

    filters, error = _get_report_filters()

    if error:
        return jsonify({"error": error}), 400

    connection = get_db_connection()

    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None

    try:
        cursor = connection.cursor(dictionary=True)

        start_date = filters["start_date"]
        end_date = filters["end_date"]
        batch_id = filters["batch_id"]

        sql = """
            SELECT
                a.attendance_id,
                a.learner_id,
                a.batch_id,
                b.batch_name,
                a.attendance_date,
                a.attendance_status,
                a.arrival_time,
                a.absence_reason,
                a.remarks
            FROM attendance a
            INNER JOIN batches b
                ON a.batch_id = b.batch_id
            WHERE a.attendance_date BETWEEN %s AND %s
        """

        params = [start_date, end_date]

        if batch_id:
            sql += " AND a.batch_id = %s"
            params.append(batch_id)

        sql += " ORDER BY a.attendance_date, a.batch_id, a.learner_id"

        cursor.execute(sql, tuple(params))
        records = cursor.fetchall()

        output = io.StringIO()
        output.write("\ufeff")

        writer = csv.writer(output)

        writer.writerow([
            "Attendance ID",
            "Learner ID",
            "Batch ID",
            "Batch Name",
            "Attendance Date",
            "Attendance Status",
            "Arrival Time",
            "Absence Reason",
            "Remarks"
        ])

        for row in records:
            writer.writerow([
                row["attendance_id"],
                row["learner_id"],
                row["batch_id"],
                row["batch_name"],
                row["attendance_date"],
                row["attendance_status"],
                row["arrival_time"],
                row["absence_reason"],
                row["remarks"]
            ])

        filename = (
            f"attendance_report_{start_date}_{end_date}.csv"
        )

        return Response(
            output.getvalue(),
            mimetype="text/csv",
            headers={
                "Content-Disposition":
                    f'attachment; filename="{filename}"'
            }
        )

    except mysql.connector.Error:
        return jsonify({
            "error": "Failed to export attendance report."
        }), 500

    finally:
        _close_db(cursor, connection)

# =========================
# ADMIN HOLIDAY MANAGEMENT
# =========================

@reports_bp.route("/holidays", methods=["GET"])
@admin_required
def get_holidays():
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute("""
            SELECT holiday_id, holiday_date, holiday_name, description
            FROM holidays
            ORDER BY holiday_date
        """)

        holidays = cursor.fetchall()

        for holiday in holidays:
            holiday["holiday_date"] = holiday["holiday_date"].isoformat()

        return jsonify({
            "total": len(holidays),
            "holidays": holidays
        }), 200

    except mysql.connector.Error:
        return jsonify({"error": "Failed to fetch holidays."}), 500

    finally:
        _close_db(cursor, connection)


@reports_bp.route("/holidays", methods=["POST"])
@admin_required
def add_holiday():
    data = request.get_json(silent=True) or {}

    holiday_date = data.get("holiday_date")
    holiday_name = data.get("holiday_name")
    description = data.get("description")

    if not holiday_date or not holiday_name:
        return jsonify({
            "error": "holiday_date and holiday_name are required."
        }), 400

    try:
        parsed_date = datetime.strptime(
            holiday_date, "%Y-%m-%d"
        ).date()
    except (ValueError, TypeError):
        return jsonify({
            "error": "holiday_date must use YYYY-MM-DD format."
        }), 400

    holiday_name = str(holiday_name).strip()
    if not holiday_name or len(holiday_name) > 150:
        return jsonify({
            "error": "holiday_name must contain 1 to 150 characters."
        }), 400

    if description is not None:
        description = str(description).strip()
        if len(description) > 255:
            return jsonify({
                "error": "description cannot exceed 255 characters."
            }), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor()
        cursor.execute("""
            INSERT INTO holidays
                (holiday_date, holiday_name, description)
            VALUES (%s, %s, %s)
        """, (parsed_date, holiday_name, description))

        connection.commit()

        return jsonify({
            "message": "Holiday added successfully.",
            "holiday_id": cursor.lastrowid
        }), 201

    except mysql.connector.IntegrityError:
        connection.rollback()
        return jsonify({
            "error": "A holiday already exists for this date."
        }), 409

    except mysql.connector.Error:
        connection.rollback()
        return jsonify({"error": "Failed to add holiday."}), 500

    finally:
        _close_db(cursor, connection)


@reports_bp.route("/holidays/<int:holiday_id>", methods=["PUT"])
@admin_required
def update_holiday(holiday_id):
    data = request.get_json(silent=True) or {}

    holiday_date = data.get("holiday_date")
    holiday_name = data.get("holiday_name")
    description = data.get("description")

    if not holiday_date or not holiday_name:
        return jsonify({
            "error": "holiday_date and holiday_name are required."
        }), 400

    try:
        parsed_date = datetime.strptime(
            holiday_date, "%Y-%m-%d"
        ).date()
    except (ValueError, TypeError):
        return jsonify({
            "error": "holiday_date must use YYYY-MM-DD format."
        }), 400

    holiday_name = str(holiday_name).strip()
    if not holiday_name or len(holiday_name) > 150:
        return jsonify({
            "error": "holiday_name must contain 1 to 150 characters."
        }), 400

    if description is not None:
        description = str(description).strip()
        if len(description) > 255:
            return jsonify({
                "error": "description cannot exceed 255 characters."
            }), 400

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor()
        cursor.execute("""
            UPDATE holidays
            SET holiday_date = %s,
                holiday_name = %s,
                description = %s
            WHERE holiday_id = %s
        """, (parsed_date, holiday_name, description, holiday_id))

        if cursor.rowcount == 0:
            connection.rollback()
            return jsonify({"error": "Holiday not found."}), 404

        connection.commit()
        return jsonify({"message": "Holiday updated successfully."}), 200

    except mysql.connector.IntegrityError:
        connection.rollback()
        return jsonify({
            "error": "A holiday already exists for this date."
        }), 409

    except mysql.connector.Error:
        connection.rollback()
        return jsonify({"error": "Failed to update holiday."}), 500

    finally:
        _close_db(cursor, connection)


@reports_bp.route("/holidays/<int:holiday_id>", methods=["DELETE"])
@admin_required
def delete_holiday(holiday_id):
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor()
        cursor.execute("""
            DELETE FROM holidays
            WHERE holiday_id = %s
        """, (holiday_id,))

        if cursor.rowcount == 0:
            return jsonify({"error": "Holiday not found."}), 404

        connection.commit()
        return jsonify({"message": "Holiday deleted successfully."}), 200

    except mysql.connector.Error:
        connection.rollback()
        return jsonify({"error": "Failed to delete holiday."}), 500

    finally:
        _close_db(cursor, connection)



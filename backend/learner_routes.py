
from datetime import datetime, timedelta
import os
import traceback
import uuid
from werkzeug.utils import secure_filename
from flask import Blueprint, request, jsonify
from flask_jwt_extended import (
    create_access_token,
    jwt_required,
    get_jwt_identity
)
from werkzeug.security import check_password_hash

from database import get_db_connection


learner_bp = Blueprint(
    "learner",
    __name__,
    url_prefix="/api/learner"
)
# --------------------------------------------------
# LEAVE DOCUMENT CONFIGURATION
# --------------------------------------------------

UPLOAD_FOLDER = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "uploads",
    "leave_documents"
)

ALLOWED_EXTENSIONS = {"pdf", "jpg", "jpeg", "png"}

os.makedirs(UPLOAD_FOLDER, exist_ok=True)


def allowed_file(filename):
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS
    )


# --------------------------------------------------
# HELPER: FORMAT ATTENDANCE TIME
# --------------------------------------------------

def format_attendance_time(value):

    if value is None:
        return "-"

    if isinstance(value, str):
        return value

    if isinstance(value, datetime):
        return value.strftime("%I:%M %p")

    if isinstance(value, timedelta):

        total_seconds = int(value.total_seconds())

        hours = (total_seconds // 3600) % 24
        minutes = (total_seconds % 3600) // 60

        period = "AM" if hours < 12 else "PM"
        display_hour = hours % 12 or 12

        return f"{display_hour:02d}:{minutes:02d} {period}"

    return str(value)


# --------------------------------------------------
# 1. LEARNER LOGIN
# --------------------------------------------------

@learner_bp.route("/login", methods=["POST"])
def learner_login():

    data = request.get_json(silent=True) or {}

    learner_id = data.get("learner_id", "").strip().upper()
    password = data.get("password", "")

    if not learner_id or not password:
        return jsonify({
            "message": "Learner ID and password are required"
        }), 400

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                learner_id,
                name,
                email,
                batch,
                course,
                password_hash
            FROM learners
            WHERE learner_id = %s
            """,
            (learner_id,)
        )

        learner = cursor.fetchone()

        if not learner or not learner["password_hash"]:
            return jsonify({
                "message": "Invalid learner ID or password"
            }), 401

        if not check_password_hash(
            learner["password_hash"],
            password
        ):
            return jsonify({
                "message": "Invalid learner ID or password"
            }), 401

        access_token = create_access_token(
            identity=learner["learner_id"]
        )

        return jsonify({
            "message": "Login successful",
            "token": access_token,
            "user": {
                "learner_id": learner["learner_id"],
                "name": learner["name"],
                "email": learner["email"],
                "batch": learner["batch"],
                "course": learner["course"],
                "role": "learner"
            }
        }), 200

    except Exception as error:
        print("Login error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Login failed due to a server error"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 2. LEARNER PROFILE
# --------------------------------------------------

@learner_bp.route("/profile", methods=["GET"])
@jwt_required()
def learner_profile():

    learner_id = get_jwt_identity()

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                learner_id,
                name,
                email,
                batch,
                course
            FROM learners
            WHERE learner_id = %s
            """,
            (learner_id,)
        )

        learner = cursor.fetchone()

        if not learner:
            return jsonify({
                "message": "Learner not found"
            }), 404

        learner["role"] = "learner"

        return jsonify(learner), 200

    except Exception as error:
        print("Profile error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to fetch learner profile"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 3. LEARNER DASHBOARD
# --------------------------------------------------

@learner_bp.route("/dashboard", methods=["GET"])
@jwt_required()
def learner_dashboard():

    learner_id = get_jwt_identity()

    selected_month = request.args.get(
        "month",
        datetime.now().strftime("%Y-%m")
    )

    try:
        month_date = datetime.strptime(
            selected_month,
            "%Y-%m"
        )

        start_date = month_date.replace(day=1).date()

        if month_date.month == 12:
            end_date = month_date.replace(
                year=month_date.year + 1,
                month=1,
                day=1
            ).date()

        else:
            end_date = month_date.replace(
                month=month_date.month + 1,
                day=1
            ).date()

    except ValueError:
        return jsonify({
            "message": "Invalid month format. Use YYYY-MM."
        }), 400

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                learner_id,
                name,
                email,
                batch,
                course
            FROM learners
            WHERE learner_id = %s
            """,
            (learner_id,)
        )

        learner = cursor.fetchone()

        if not learner:
            return jsonify({
                "message": "Learner not found"
            }), 404

        cursor.execute(
            """
            SELECT
                COUNT(CASE WHEN status = 'Present'
                    THEN 1 END) AS present,

                COUNT(CASE WHEN status = 'Absent'
                    THEN 1 END) AS absent,

                COUNT(CASE WHEN status = 'Late'
                    THEN 1 END) AS late,

                COUNT(CASE WHEN status = 'Approved Leave'
                    THEN 1 END) AS approved_leave,

                COUNT(CASE WHEN status = 'Holiday'
                    THEN 1 END) AS holidays

            FROM attendance

            WHERE learner_id = %s
            AND attendance_date >= %s
            AND attendance_date < %s
            """,
            (learner_id, start_date, end_date)
        )

        attendance = cursor.fetchone()

        present = attendance["present"] or 0
        absent = attendance["absent"] or 0
        late = attendance["late"] or 0
        approved_leave = attendance["approved_leave"] or 0
        holidays = attendance["holidays"] or 0

        working_days = (
            present + absent + late + approved_leave
        )

        eligible_days = working_days - approved_leave

        if eligible_days > 0:
            percentage = (
                (present + late) / eligible_days
            ) * 100
        else:
            percentage = 0

        return jsonify({
            "learner": {
                "learner_id": learner["learner_id"],
                "name": learner["name"],
                "email": learner["email"],
                "batch": learner["batch"],
                "course": learner["course"]
            },

            "month": selected_month,

            "statistics": {
                "working_days": working_days,
                "present": present,
                "absent": absent,
                "late": late,
                "approved_leave": approved_leave,
                "holidays": holidays,
                "attendance_percentage": round(
                    percentage,
                    2
                )
            }
        }), 200

    except Exception as error:
        print("Dashboard error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to fetch dashboard data"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 4. MY ATTENDANCE RECORDS
# --------------------------------------------------

@learner_bp.route("/attendance", methods=["GET"])
@jwt_required()
def learner_attendance():

    learner_id = get_jwt_identity()

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                attendance_date,
                check_in,
                check_out,
                status
            FROM attendance
            WHERE learner_id = %s
            ORDER BY attendance_date DESC
            """,
            (learner_id,)
        )

        records = cursor.fetchall()

        attendance_records = []

        for record in records:

            attendance_records.append({
                "date": (
                    record["attendance_date"].isoformat()
                    if record["attendance_date"]
                    else None
                ),

                "check_in": format_attendance_time(
                    record["check_in"]
                ),

                "check_out": format_attendance_time(
                    record["check_out"]
                ),

                "status": record["status"]
            })

        return jsonify({
            "attendance": attendance_records
        }), 200

    except Exception as error:
        print("Attendance error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to fetch attendance records",
            "error": str(error)
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 5. ATTENDANCE CALENDAR
# --------------------------------------------------

@learner_bp.route("/calendar", methods=["GET"])
@jwt_required()
def learner_calendar():

    learner_id = get_jwt_identity()

    selected_month = request.args.get(
        "month",
        datetime.now().strftime("%Y-%m")
    )

    try:
        month_date = datetime.strptime(
            selected_month,
            "%Y-%m"
        )

        start_date = month_date.replace(day=1).date()

        if month_date.month == 12:
            end_date = month_date.replace(
                year=month_date.year + 1,
                month=1,
                day=1
            ).date()
        else:
            end_date = month_date.replace(
                month=month_date.month + 1,
                day=1
            ).date()

    except ValueError:
        return jsonify({
            "message": "Invalid month format. Use YYYY-MM."
        }), 400

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        # Fetch attendance records
        cursor.execute(
            """
            SELECT
                attendance_date,
                status
            FROM attendance
            WHERE learner_id = %s
            AND attendance_date >= %s
            AND attendance_date < %s
            ORDER BY attendance_date
            """,
            (learner_id, start_date, end_date)
        )

        attendance_records = cursor.fetchall()

        attendance = [
            {
                "date": record["attendance_date"].isoformat(),
                "status": record["status"]
            }
            for record in attendance_records
        ]

        # Fetch actual holidays
        cursor.execute(
            """
            SELECT
                holiday_date,
                holiday_name
            FROM holidays
            WHERE holiday_date >= %s
            AND holiday_date < %s
            ORDER BY holiday_date
            """,
            (start_date, end_date)
        )

        holiday_records = cursor.fetchall()

        holidays = [
            {
                "date": record["holiday_date"].isoformat(),
                "name": record["holiday_name"],
                "status": "Holiday"
            }
            for record in holiday_records
        ]

        return jsonify({
            "month": selected_month,
            "attendance": attendance,
            "holidays": holidays
        }), 200

    except Exception as error:
        print("Calendar error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to fetch calendar data"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()
# --------------------------------------------------
# 6. APPLY FOR LEAVE
# --------------------------------------------------

@learner_bp.route("/leave", methods=["POST"])
@jwt_required()
def apply_leave():

    learner_id = get_jwt_identity()

    leave_type = request.form.get("leave_type", "").strip()
    start_date = request.form.get("start_date", "").strip()
    end_date = request.form.get("end_date", "").strip()
    reason = request.form.get("reason", "").strip()

    if leave_type not in ["Full Day", "Half Day"]:
        return jsonify({"message": "Invalid leave type"}), 400

    if not start_date or not end_date or not reason:
        return jsonify({"message": "All required fields are required"}), 400

    try:
        start = datetime.strptime(start_date, "%Y-%m-%d").date()
        end = datetime.strptime(end_date, "%Y-%m-%d").date()

        if start < datetime.now().date():
            return jsonify({"message": "Past dates cannot be selected"}), 400

        if end < start:
            return jsonify({"message": "End date cannot be earlier than start date"}), 400

        if leave_type == "Half Day" and start != end:
            return jsonify({"message": "Half Day leave must have the same start and end date"}), 400

    except ValueError:
        return jsonify({"message": "Invalid date format"}), 400

    document = request.files.get("document")
    document_name = None
    saved_path = None

    if document and document.filename:

        if not allowed_file(document.filename):
            return jsonify({
                "message": "Only PDF, JPG, JPEG and PNG files are allowed"
            }), 400

        document.seek(0, 2)
        file_size = document.tell()
        document.seek(0)

        if file_size > 5 * 1024 * 1024:
            return jsonify({
                "message": "Document size must not exceed 5 MB"
            }), 400

        original_name = secure_filename(document.filename)
        extension = original_name.rsplit(".", 1)[1].lower()

        unique_name = f"{uuid.uuid4().hex}.{extension}"
        saved_path = os.path.join(UPLOAD_FOLDER, unique_name)

        document.save(saved_path)
        document_name = original_name

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute(
            """
            INSERT INTO leave_applications
            (
                learner_id,
                leave_type,
                start_date,
                end_date,
                reason,
                document_name,
                status
            )
            VALUES (%s, %s, %s, %s, %s, %s, 'Pending')
            """,
            (
                learner_id,
                leave_type,
                start,
                end,
                reason,
                document_name
            )
        )

        connection.commit()

        return jsonify({
            "message": "Leave application submitted successfully",
            "leave_id": cursor.lastrowid,
            "status": "Pending"
        }), 201

    except Exception as error:
        if connection:
            connection.rollback()

        if saved_path and os.path.exists(saved_path):
            os.remove(saved_path)

        print("Apply leave error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to submit leave application"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 7. GET LEAVE HISTORY
# --------------------------------------------------

@learner_bp.route("/leave", methods=["GET"])
@jwt_required()
def leave_history():

    learner_id = get_jwt_identity()

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT
                leave_id,
                leave_type,
                start_date,
                end_date,
                reason,
                document_name,
                status,
                applied_at
            FROM leave_applications
            WHERE learner_id = %s
            ORDER BY applied_at DESC
            """,
            (learner_id,)
        )

        records = cursor.fetchall()

        applications = []

        for record in records:
            applications.append({
                "id": record["leave_id"],
                "leaveType": record["leave_type"],
                "startDate": record["start_date"].isoformat(),
                "endDate": record["end_date"].isoformat(),
                "reason": record["reason"],
                "documentName": record["document_name"] or "No document",
                "status": record["status"],
                "appliedAt": (
                    record["applied_at"].isoformat()
                    if record["applied_at"]
                    else None
                )
            })

        return jsonify({
            "applications": applications
        }), 200

    except Exception as error:
        print("Leave history error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to fetch leave history"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


# --------------------------------------------------
# 8. CANCEL PENDING LEAVE
# --------------------------------------------------

@learner_bp.route("/leave/<int:leave_id>/cancel", methods=["PUT"])
@jwt_required()
def cancel_leave(leave_id):

    learner_id = get_jwt_identity()

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute(
            """
            UPDATE leave_applications
            SET status = 'Cancelled'
            WHERE leave_id = %s
            AND learner_id = %s
            AND status = 'Pending'
            """,
            (leave_id, learner_id)
        )

        connection.commit()

        if cursor.rowcount == 0:
            return jsonify({
                "message": "Application not found or it is no longer pending"
            }), 404

        return jsonify({
            "message": "Leave application cancelled successfully"
        }), 200

    except Exception as error:
        if connection:
            connection.rollback()

        print("Cancel leave error:", error)
        traceback.print_exc()

        return jsonify({
            "message": "Unable to cancel leave application"
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()



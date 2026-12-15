
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
import hashlib
import os
import re
import secrets
import smtplib
import threading
import time

import bcrypt
import jwt
import mysql.connector
from dotenv import load_dotenv
from flask import Blueprint, jsonify, request
from werkzeug.security import check_password_hash as werkzeug_check_password_hash

from config.database import get_db_connection
from services.email_service import (
    EmailConfigurationError,
    ensure_smtp_configured,
    send_password_reset_email,
)

load_dotenv()

auth_bp = Blueprint("auth_bp", __name__, url_prefix="/api/auth")

EMAIL_FORMAT_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
RESET_WINDOW_SECONDS = 900
RESET_MAX_PER_EMAIL = 5
RESET_MAX_PER_IP = 25
_reset_rate_lock = threading.Lock()
_reset_email_hits = defaultdict(deque)
_reset_ip_hits = defaultdict(deque)


def _check_reset_rate_limit(client_ip, email):
    """Sliding-window rate limiter for forgot-password requests."""
    now = time.monotonic()
    cutoff = now - RESET_WINDOW_SECONDS
    with _reset_rate_lock:
        ip_q = _reset_ip_hits[client_ip]
        while ip_q and ip_q[0] < cutoff:
            ip_q.popleft()
        email_q = _reset_email_hits[email]
        while email_q and email_q[0] < cutoff:
            email_q.popleft()

        if len(ip_q) >= RESET_MAX_PER_IP or len(email_q) >= RESET_MAX_PER_EMAIL:
            return True

        ip_q.append(now)
        email_q.append(now)
        return False


def _validate_reset_password_strength(new_password, confirm_password):
    if not new_password or not confirm_password:
        return "New password and confirmation are required."
    if new_password != confirm_password:
        return "New password and confirmation do not match."
    if len(new_password) < 8:
        return "New password must be at least 8 characters long."
    if new_password == "12345678":
        return "You cannot reuse the default initial password (12345678)."
    if not re.search(r"[A-Za-z]", new_password) or not re.search(r"\d", new_password):
        return "New password must include at least one letter and one number."
    return None


def _verify_password(plain_password, stored_hash):
    """Verify plaintext password against stored bcrypt or Werkzeug hash safely."""
    if not plain_password or not stored_hash or not isinstance(stored_hash, str):
        return False
    if stored_hash.startswith(("$2a$", "$2b$", "$2y$")):
        try:
            return bcrypt.checkpw(
                plain_password.encode("utf-8"),
                stored_hash.encode("utf-8"),
            )
        except (ValueError, TypeError):
            return False
    if stored_hash.startswith(("pbkdf2:", "scrypt:")):
        try:
            return werkzeug_check_password_hash(stored_hash, plain_password)
        except (ValueError, TypeError):
            return False
    return False


@auth_bp.route("/login", methods=["POST"])
def login():

    data = request.get_json(silent=True) or {}
    if str(data.get("portal") or data.get("role") or "").strip().upper() == "LEARNER":
        return _authenticate_portal_user("LEARNER")

    email = str(data.get("email", "")).strip().lower()
    password = data.get("password", "")

    if not email or not password:
        return jsonify({
            "error": "Email and password are required."
        }), 400

    jwt_secret = os.getenv("JWT_SECRET")
    algorithm = os.getenv("JWT_ALGORITHM", "HS256")

    if not jwt_secret:
        return jsonify({
            "error": "JWT configuration is missing."
        }), 503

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
                u.user_id,
                u.full_name,
                u.email,
                u.password_hash,
                u.role,
                u.is_active,
                t.trainer_id
            FROM users u
            LEFT JOIN trainers t ON t.user_id = u.user_id
            WHERE LOWER(u.email) = %s
            LIMIT 1
            """,
            (email,)
        )

        user = cursor.fetchone()

        if not user or not user["is_active"]:
            return jsonify({
                "error": "Invalid email or password."
            }), 401

        if not _verify_password(password, user.get("password_hash")):
            return jsonify({
                "error": "Invalid email or password."
            }), 401

        if str(user["role"]).strip().upper() != "TRAINER" or not user["trainer_id"]:
            return jsonify({
                "error": "This login is for trainers only."
            }), 403

        expiration_hours = int(
            os.getenv("JWT_EXPIRATION_HOURS", "8")
        )

        payload = {
            "user_id": user["user_id"],
            "role": user["role"],
            "exp": datetime.now(timezone.utc)
                   + timedelta(hours=expiration_hours)
        }

        token = jwt.encode(
            payload,
            jwt_secret,
            algorithm=algorithm
        )

        return jsonify({
            "message": "Trainer login successful.",
            "token": token,
            "trainer": {
                "user_id": user["user_id"],
                "trainer_id": user["trainer_id"],
                "name": user["full_name"],
                "email": user["email"],
                "role": user["role"]
            }
        }), 200

    except mysql.connector.Error:
        return jsonify({
            "error": "Database error during login."
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection.is_connected():
            connection.close()


def _authenticate_portal_user(expected_role):
    """Shared JWT login helper for LEARNER and ADMIN portals without altering trainer /login."""
    data = request.get_json(silent=True) or {}
    raw_identifier = data.get("email")
    if expected_role == "LEARNER" and not raw_identifier:
        raw_identifier = data.get("learner_id")
    email = str(raw_identifier or "").strip().lower()
    password = data.get("password", "")

    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    jwt_secret = os.getenv("JWT_SECRET")
    algorithm = os.getenv("JWT_ALGORITHM", "HS256")
    if not jwt_secret:
        return jsonify({"error": "JWT configuration is missing."}), 503

    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        if expected_role == "LEARNER":
            cursor.execute(
                """
                SELECT
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.password_hash,
                    u.role,
                    u.is_active,
                    u.must_change_password,
                    l.learner_id,
                    l.learner_code
                FROM users u
                LEFT JOIN learners l ON l.user_id = u.user_id
                WHERE (
                    LOWER(u.email) = %s
                    OR LOWER(COALESCE(l.learner_code, '')) = %s
                )
                LIMIT 1
                """,
                (email, email),
            )
        else:
            cursor.execute(
                """
                SELECT
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.password_hash,
                    u.role,
                    u.is_active,
                    u.must_change_password,
                    l.learner_id,
                    l.learner_code
                FROM users u
                LEFT JOIN learners l ON l.user_id = u.user_id
                WHERE LOWER(u.email) = %s
                LIMIT 1
                """,
                (email,),
            )
        user = cursor.fetchone()

        if not user or not user["is_active"]:
            return jsonify({"error": "Invalid email or password."}), 401

        if not _verify_password(password, user.get("password_hash")):
            return jsonify({"error": "Invalid email or password."}), 401

        normalized_role = str(user["role"]).strip().upper()
        if normalized_role != expected_role:
            return (
                jsonify(
                    {"error": f"This login is for {expected_role.lower()}s only."}
                ),
                403,
            )

        if expected_role == "LEARNER" and not user.get("learner_id"):
            return jsonify({"error": "Learner profile not found."}), 403

        must_change_password = bool(user.get("must_change_password"))
        expiration_hours = int(os.getenv("JWT_EXPIRATION_HOURS", "8"))
        payload = {
            "user_id": user["user_id"],
            "role": normalized_role,
            "must_change_password": must_change_password,
            "exp": datetime.now(timezone.utc) + timedelta(hours=expiration_hours),
        }
        token = jwt.encode(payload, jwt_secret, algorithm=algorithm)

        user_info = {
            "user_id": user["user_id"],
            "name": user["full_name"],
            "email": user["email"],
            "role": normalized_role,
            "must_change_password": must_change_password,
        }
        if expected_role == "LEARNER":
            user_info["learner_id"] = user["learner_id"]
            user_info["learner_code"] = user["learner_code"]

        return (
            jsonify(
                {
                    "message": (
                        "Password change required before accessing dashboard."
                        if must_change_password
                        else f"{expected_role.title()} login successful."
                    ),
                    "token": token,
                    "must_change_password": must_change_password,
                    "user": user_info,
                }
            ),
            200,
        )
    except mysql.connector.Error:
        return jsonify({"error": "Database error during login."}), 500
    finally:
        if cursor:
            cursor.close()
        if connection.is_connected():
            connection.close()


@auth_bp.route("/learner/login", methods=["POST"])
def learner_login():
    return _authenticate_portal_user("LEARNER")


@auth_bp.route("/admin/login", methods=["POST"])
def admin_login():
    return _authenticate_portal_user("ADMIN")


@auth_bp.route("/forgot-password", methods=["POST"])
def forgot_learner_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    email = str(data.get("email") or "").strip().lower()
    if not email or not EMAIL_FORMAT_PATTERN.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400

    client_ip = (request.remote_addr or "unknown").strip()
    if _check_reset_rate_limit(client_ip, email):
        return (
            jsonify(
                {
                    "error": "Too many password reset requests. Please wait a few minutes before trying again."
                }
            ),
            429,
        )

    try:
        smtp_cfg = ensure_smtp_configured()
    except EmailConfigurationError as err:
        return (
            jsonify(
                {
                    "error": str(err),
                    "missing_config": err.missing_vars,
                }
            ),
            503,
        )

    generic_response = {
        "message": "If an account exists with this email, a password reset link has been sent."
    }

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
                u.email,
                u.role,
                u.is_active,
                l.learner_id
            FROM users u
            INNER JOIN learners l ON l.user_id = u.user_id
            WHERE LOWER(u.email) = %s
            LIMIT 1
            """,
            (email,),
        )
        learner_user = cursor.fetchone()

        if (
            not learner_user
            or not learner_user.get("is_active")
            or str(learner_user.get("role", "")).strip().upper() != "LEARNER"
        ):
            connection.rollback()
            return jsonify(generic_response), 200

        utc_now = datetime.now(timezone.utc).replace(tzinfo=None)
        expires_at = utc_now + timedelta(minutes=15)

        # Invalidate any previously issued unused tokens for this learner.
        cursor.execute(
            """
            UPDATE password_reset_tokens
            SET is_used = TRUE, used_at = %s
            WHERE user_id = %s AND is_used = FALSE
            """,
            (utc_now, learner_user["user_id"]),
        )

        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

        cursor.execute(
            """
            INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, is_used)
            VALUES (%s, %s, %s, FALSE)
            """,
            (learner_user["user_id"], token_hash, expires_at),
        )

        reset_link = f"{smtp_cfg['frontend_url']}/learner/reset-password?token={raw_token}"
        send_password_reset_email(learner_user["email"], reset_link)

        connection.commit()
        return jsonify(generic_response), 200

    except (smtplib.SMTPException, OSError):
        if connection.is_connected():
            connection.rollback()
        return (
            jsonify(
                {
                    "error": "Unable to deliver password reset email via SMTP. Check your SMTP credentials and try again."
                }
            ),
            502,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Failed to process password reset request."}), 500
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()


@auth_bp.route("/reset-password", methods=["POST"])
def reset_learner_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    raw_token = str(data.get("token") or "").strip()
    new_password = data.get("new_password") or ""
    confirm_password = (
        data.get("confirm_password")
        if data.get("confirm_password") is not None
        else (data.get("confirm_new_password") or "")
    )

    if not raw_token:
        return jsonify({"error": "Password reset token is missing or invalid."}), 400

    pwd_err = _validate_reset_password_strength(new_password, confirm_password)
    if pwd_err:
        return jsonify({"error": pwd_err}), 400

    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    utc_now = datetime.now(timezone.utc).replace(tzinfo=None)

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
                prt.token_id,
                prt.user_id,
                prt.expires_at,
                prt.is_used,
                u.role,
                u.is_active,
                l.learner_id
            FROM password_reset_tokens prt
            INNER JOIN users u ON u.user_id = prt.user_id
            LEFT JOIN learners l ON l.user_id = u.user_id
            WHERE prt.token_hash = %s
            LIMIT 1
            FOR UPDATE
            """,
            (token_hash,),
        )
        token_row = cursor.fetchone()

        if not token_row:
            connection.rollback()
            return jsonify({"error": "Invalid or expired password reset link."}), 400

        if token_row.get("is_used"):
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "This password reset link has already been used. Please request a new reset link."
                    }
                ),
                400,
            )

        expires_at = token_row.get("expires_at")
        if expires_at is None or expires_at <= utc_now:
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "This password reset link has expired. Please request a new reset link."
                    }
                ),
                400,
            )

        if (
            str(token_row.get("role", "")).strip().upper() != "LEARNER"
            or not token_row.get("is_active")
            or not token_row.get("learner_id")
        ):
            connection.rollback()
            return (
                jsonify(
                    {
                        "error": "Password reset via this link is only permitted for active learner accounts."
                    }
                ),
                403,
            )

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
            (new_hash, token_row["user_id"]),
        )
        if cursor.rowcount != 1:
            connection.rollback()
            return jsonify({"error": "Failed to update learner password."}), 500

        cursor.execute(
            """
            UPDATE password_reset_tokens
            SET is_used = TRUE,
                used_at = COALESCE(used_at, %s)
            WHERE user_id = %s
              AND is_used = FALSE
            """,
            (utc_now, token_row["user_id"]),
        )

        connection.commit()
        return (
            jsonify(
                {
                    "message": "Password reset successfully. You can now log in with your new password."
                }
            ),
            200,
        )
    except mysql.connector.Error:
        if connection.is_connected():
            connection.rollback()
        return jsonify({"error": "Database error during password reset."}), 500
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()

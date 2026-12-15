import os
from functools import wraps

import jwt
import mysql.connector
from dotenv import load_dotenv
from flask import g, jsonify, request

from config.database import get_db_connection

load_dotenv()


def _extract_bearer_token():
    """Extract JWT from the Authorization: Bearer <token> header."""
    auth_header = request.headers.get("Authorization", "").strip()
    if not auth_header:
        return None
    parts = auth_header.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]


def _decode_token_for_role(expected_role):
    """
    Validate Bearer JWT signature, expiry, expected role, and user_id claim.
    Returns (payload, None) on success or (None, error_response_tuple).
    """
    jwt_secret = os.getenv("JWT_SECRET")
    if not jwt_secret:
        return None, (
            jsonify(
                {
                    "error": "Authentication is not configured yet (JWT_SECRET missing)."
                }
            ),
            503,
        )

    token = _extract_bearer_token()
    if not token:
        return None, (
            jsonify(
                {
                    "error": "Authentication required. Provide a valid Bearer token."
                }
            ),
            401,
        )

    algorithm = os.getenv("JWT_ALGORITHM", "HS256")
    try:
        payload = jwt.decode(token, jwt_secret, algorithms=[algorithm])
    except jwt.ExpiredSignatureError:
        return None, (jsonify({"error": "Authentication token has expired."}), 401)
    except jwt.InvalidTokenError:
        return None, (jsonify({"error": "Invalid authentication token."}), 401)

    role = str(payload.get("role", "")).upper()
    if role != expected_role:
        return None, (
            jsonify(
                {
                    "error": f"Forbidden. Only authenticated {expected_role.lower()}s can access this resource."
                }
            ),
            403,
        )

    user_id = payload.get("user_id") or payload.get("sub")
    if not user_id:
        return None, (
            jsonify({"error": "Invalid token payload: user_id is required."}),
            401,
        )

    return payload, None


def trainer_required(fn):
    """
    Verify JWT authentication and TRAINER role without bypassing auth.
    Attaches g.user_id, g.trainer_id, and g.current_user on success.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        payload, err_response = _decode_token_for_role("TRAINER")
        if err_response:
            return err_response

        user_id = payload.get("user_id") or payload.get("sub")
        connection = get_db_connection()
        if not connection:
            return jsonify({"error": "Database connection unavailable."}), 503

        cursor = None
        try:
            cursor = connection.cursor(dictionary=True)
            cursor.execute(
                """
                SELECT
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.role,
                    u.is_active,
                    t.trainer_id,
                    t.employee_code,
                    t.specialization
                FROM users u
                INNER JOIN trainers t ON t.user_id = u.user_id
                WHERE u.user_id = %s
                LIMIT 1
                """,
                (user_id,),
            )
            trainer = cursor.fetchone()
        except mysql.connector.Error:
            return jsonify({"error": "Failed to verify trainer account."}), 500
        finally:
            if cursor is not None:
                cursor.close()
            if connection.is_connected():
                connection.close()

        if not trainer:
            return jsonify({"error": "Forbidden. Trainer profile not found."}), 403

        if (
            not trainer.get("is_active")
            or str(trainer.get("role", "")).upper() != "TRAINER"
        ):
            return (
                jsonify(
                    {
                        "error": "Forbidden. Trainer account is inactive or unauthorized."
                    }
                ),
                403,
            )

        g.user_id = trainer["user_id"]
        g.trainer_id = trainer["trainer_id"]
        g.current_user = trainer
        return fn(*args, **kwargs)

    return wrapper


def _verify_learner_request(allow_password_change=False):
    """Shared verification helper for @learner_required and password-change endpoints."""
    payload, err_response = _decode_token_for_role("LEARNER")
    if err_response:
        return err_response

    user_id = payload.get("user_id") or payload.get("sub")
    connection = get_db_connection()
    if not connection:
        return jsonify({"error": "Database connection unavailable."}), 503

    cursor = None
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT
                u.user_id,
                u.full_name,
                u.email,
                u.role,
                u.is_active,
                u.must_change_password,
                l.learner_id,
                l.learner_code
            FROM users u
            INNER JOIN learners l ON l.user_id = u.user_id
            WHERE u.user_id = %s
            LIMIT 1
            """,
            (user_id,),
        )
        learner = cursor.fetchone()
    except mysql.connector.Error:
        return jsonify({"error": "Failed to verify learner account."}), 500
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()

    if not learner:
        return jsonify({"error": "Forbidden. Learner profile not found."}), 403

    if (
        not learner.get("is_active")
        or str(learner.get("role", "")).upper() != "LEARNER"
    ):
        return (
            jsonify(
                {
                    "error": "Forbidden. Learner account is inactive or unauthorized."
                }
            ),
            403,
        )

    must_change = bool(learner.get("must_change_password"))
    if not allow_password_change and must_change:
        return (
            jsonify(
                {
                    "error": "Password change required before accessing the Learner Dashboard.",
                    "must_change_password": True,
                }
            ),
            403,
        )

    g.user_id = learner["user_id"]
    g.learner_id = learner["learner_id"]
    g.must_change_password = must_change
    g.current_user = learner
    return None


def learner_required(fn):
    """
    Verify JWT authentication, LEARNER role, and completed password activation.
    Attaches g.user_id, g.learner_id, g.must_change_password, and g.current_user.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        err_response = _verify_learner_request(allow_password_change=False)
        if err_response:
            return err_response
        return fn(*args, **kwargs)

    return wrapper


def learner_password_change_required(fn):
    """
    Verify JWT authentication and LEARNER role, allowing accounts with
    must_change_password = TRUE so they can change their own password.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        err_response = _verify_learner_request(allow_password_change=True)
        if err_response:
            return err_response
        return fn(*args, **kwargs)

    return wrapper


def admin_required(fn):
    """
    Verify JWT authentication and ADMIN role.
    Attaches g.user_id and g.current_user on success.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        payload, err_response = _decode_token_for_role("ADMIN")
        if err_response:
            return err_response

        user_id = payload.get("user_id") or payload.get("sub")
        connection = get_db_connection()
        if not connection:
            return jsonify({"error": "Database connection unavailable."}), 503

        cursor = None
        try:
            cursor = connection.cursor(dictionary=True)
            cursor.execute(
                """
                SELECT
                    u.user_id,
                    u.full_name,
                    u.email,
                    u.role,
                    u.is_active
                FROM users u
                WHERE u.user_id = %s
                LIMIT 1
                """,
                (user_id,),
            )
            admin_user = cursor.fetchone()
        except mysql.connector.Error:
            return jsonify({"error": "Failed to verify admin account."}), 500
        finally:
            if cursor is not None:
                cursor.close()
            if connection.is_connected():
                connection.close()

        if not admin_user:
            return jsonify({"error": "Forbidden. Admin account not found."}), 403

        if (
            not admin_user.get("is_active")
            or str(admin_user.get("role", "")).upper() != "ADMIN"
        ):
            return (
                jsonify(
                    {
                        "error": "Forbidden. Admin account is inactive or unauthorized."
                    }
                ),
                403,
            )

        g.user_id = admin_user["user_id"]
        g.current_user = admin_user
        return fn(*args, **kwargs)

    return wrapper

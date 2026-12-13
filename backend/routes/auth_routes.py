
import os
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
import mysql.connector

from flask import Blueprint, request, jsonify
from dotenv import load_dotenv

from config.database import get_db_connection

load_dotenv()

auth_bp = Blueprint("auth_bp", __name__, url_prefix="/api/auth")


@auth_bp.route("/login", methods=["POST"])
def login():

    data = request.get_json(silent=True) or {}

    email = data.get("email", "").strip()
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
            WHERE u.email = %s
            LIMIT 1
            """,
            (email,)
        )

        user = cursor.fetchone()

        if not user or not user["is_active"]:
            return jsonify({
                "error": "Invalid email or password."
            }), 401

        if not bcrypt.checkpw(
            password.encode("utf-8"),
            user["password_hash"].encode("utf-8")
        ):
            return jsonify({
                "error": "Invalid email or password."
            }), 401

        if user["role"] != "TRAINER" or not user["trainer_id"]:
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
    email = str(data.get("email", "")).strip()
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
            LEFT JOIN learners l ON l.user_id = u.user_id
            WHERE u.email = %s
            LIMIT 1
            """,
            (email,),
        )
        user = cursor.fetchone()

        if not user or not user["is_active"]:
            return jsonify({"error": "Invalid email or password."}), 401

        if not bcrypt.checkpw(
            password.encode("utf-8"), user["password_hash"].encode("utf-8")
        ):
            return jsonify({"error": "Invalid email or password."}), 401

        if str(user["role"]).upper() != expected_role:
            return (
                jsonify(
                    {"error": f"This login is for {expected_role.lower()}s only."}
                ),
                403,
            )

        if expected_role == "LEARNER" and not user.get("learner_id"):
            return jsonify({"error": "Learner profile not found."}), 403

        expiration_hours = int(os.getenv("JWT_EXPIRATION_HOURS", "8"))
        payload = {
            "user_id": user["user_id"],
            "role": user["role"],
            "exp": datetime.now(timezone.utc) + timedelta(hours=expiration_hours),
        }
        token = jwt.encode(payload, jwt_secret, algorithm=algorithm)

        user_info = {
            "user_id": user["user_id"],
            "name": user["full_name"],
            "email": user["email"],
            "role": user["role"],
        }
        if expected_role == "LEARNER":
            user_info["learner_id"] = user["learner_id"]
            user_info["learner_code"] = user["learner_code"]

        return (
            jsonify(
                {
                    "message": f"{expected_role.title()} login successful.",
                    "token": token,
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

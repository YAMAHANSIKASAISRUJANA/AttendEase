"""Securely activate or reset an existing LEARNER account password in attendease_db.

Run interactively from the backend directory:
    python set_learner_password.py

- Finds the existing LEARNER account by email or learner_code without changing
  user_id, learner_id, role, or batch enrollments.
- Prompts privately via getpass (minimum 8 chars + confirmation) and hashes
  with bcrypt. Never prints or logs plaintext passwords or password hashes.
- Verifies POST /api/auth/learner/login and GET /api/learner/dashboard after commit.
"""

import getpass
import bcrypt
import mysql.connector

from app import app
from config.database import get_db_connection


def main():
    identifier = input("Enter learner email or learner_code: ").strip().lower()
    if not identifier:
        raise SystemExit("Learner email or learner_code is required.")

    connection = get_db_connection()
    if not connection:
        raise SystemExit("FAILED: Could not connect to attendease_db.")

    cursor = None
    password = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT u.user_id, u.full_name, u.email, u.role, u.is_active,
                   l.learner_id, l.learner_code
            FROM users u
            INNER JOIN learners l ON l.user_id = u.user_id
            WHERE LOWER(u.email) = %s
               OR LOWER(COALESCE(l.learner_code, '')) = %s
            LIMIT 1
            FOR UPDATE
            """,
            (identifier, identifier),
        )
        learner = cursor.fetchone()
        if not learner:
            connection.rollback()
            raise SystemExit(f"No learner found matching '{identifier}'.")
        if str(learner["role"]).strip().upper() != "LEARNER":
            connection.rollback()
            raise SystemExit(
                f"Refused: account has role '{learner['role']}', not LEARNER."
            )

        print(
            f"Found learner: user_id={learner['user_id']}, learner_id={learner['learner_id']}, "
            f"name={learner['full_name']}, email={learner['email']}"
        )

        while True:
            password = getpass.getpass("Enter new learner password (min 8 chars): ")
            if len(password) < 8:
                print("Password must contain at least 8 characters. Try again.")
                continue
            confirm = getpass.getpass("Confirm new learner password: ")
            if password != confirm:
                print("Passwords do not match. Try again.")
                continue
            break

        password_hash = bcrypt.hashpw(
            password.encode("utf-8"),
            bcrypt.gensalt(),
        ).decode("utf-8")

        cursor.execute(
            """
            UPDATE users
            SET password_hash = %s, is_active = TRUE, must_change_password = FALSE
            WHERE user_id = %s AND UPPER(role) = 'LEARNER'
            """,
            (password_hash, learner["user_id"]),
        )
        connection.commit()
        print("Learner password activated/updated successfully (IDs & enrollments preserved).")

        client = app.test_client()
        login_res = client.post(
            "/api/auth/learner/login",
            json={"email": learner["email"], "password": password},
        )
        if login_res.status_code != 200:
            raise SystemExit(
                f"Login check failed with HTTP {login_res.status_code}."
            )
        token = (login_res.get_json() or {}).get("token")
        dash_res = client.get(
            "/api/learner/dashboard",
            headers={"Authorization": f"Bearer {token}"},
        )
        if dash_res.status_code != 200:
            raise SystemExit(
                f"Dashboard check failed with HTTP {dash_res.status_code}."
            )
        print("Verified: Learner login (200 OK) and Learner Dashboard (200 OK).")

    except mysql.connector.Error as err:
        if connection.is_connected():
            connection.rollback()
        raise SystemExit(f"Database error: {err}")
    finally:
        password = None
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()


if __name__ == "__main__":
    main()

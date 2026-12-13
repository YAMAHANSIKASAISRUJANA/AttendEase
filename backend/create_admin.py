"""Securely update (or initialize if missing) the single ADMIN account in attendease_db.

Run interactively from the backend directory:
    python create_admin.py

- Inspects attendease_db.users for any existing ADMIN account first.
- If one exists, preserves its user_id and ADMIN role, checks uniqueness of the
  target email (default: admin123@gmail.com), updates ONLY that row's email and
  bcrypt password_hash (prompted privately via getpass), and commits in a
  transaction.
- If zero ADMIN accounts exist, creates a single ADMIN account (no duplicates).
- Never prints or logs plaintext passwords or password hashes.
- Verifies login (POST /api/auth/admin/login) and Admin Dashboard access
  (GET /api/admin/dashboard/summary) immediately after committing.
"""

import getpass
import json
import urllib.error
import urllib.request

import bcrypt
import mysql.connector

from app import app
from config.database import get_db_connection

DEFAULT_ADMIN_EMAIL = "admin123@gmail.com"


def prompt_private_password():
    """Prompt privately in the terminal without echoing or logging the password."""
    while True:
        password = getpass.getpass("Enter new admin password (min 8 chars): ")
        if len(password) < 8:
            print("Password must contain at least 8 characters. Try again.")
            continue
        confirm = getpass.getpass("Confirm new admin password: ")
        if password != confirm:
            print("Passwords do not match. Try again.")
            continue
        return password


def verify_admin_login_and_dashboard(email, password):
    """Verify login and Admin Dashboard against Flask app and live port 5000 if up."""
    client = app.test_client()
    login_res = client.post(
        "/api/auth/admin/login",
        json={"email": email, "password": password},
    )
    if login_res.status_code != 200:
        raise RuntimeError(
            f"Admin login test failed with HTTP {login_res.status_code}."
        )
    login_data = login_res.get_json() or {}
    token = login_data.get("token")
    if not token:
        raise RuntimeError("Admin login test failed: no JWT token returned.")

    dash_res = client.get(
        "/api/admin/dashboard/summary",
        headers={"Authorization": f"Bearer {token}"},
    )
    if dash_res.status_code != 200:
        raise RuntimeError(
            f"Admin dashboard check failed with HTTP {dash_res.status_code}."
        )
    summary = (dash_res.get_json() or {}).get("summary", {})
    print(
        "Verified (Flask app): POST /api/auth/admin/login -> 200 OK; "
        "GET /api/admin/dashboard/summary -> 200 OK "
        f"(active_batches={summary.get('active_batches')}, "
        f"active_trainers={summary.get('active_trainers')}, "
        f"active_learners={summary.get('active_learners')})."
    )

    # Also verify live backend server on 127.0.0.1:5000 if running.
    try:
        req = urllib.request.Request(
            "http://127.0.0.1:5000/api/auth/admin/login",
            data=json.dumps({"email": email, "password": password}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            live_data = json.loads(resp.read().decode("utf-8"))
        live_token = live_data.get("token")
        dash_req = urllib.request.Request(
            "http://127.0.0.1:5000/api/admin/dashboard/summary",
            headers={"Authorization": f"Bearer {live_token}"},
        )
        with urllib.request.urlopen(dash_req, timeout=3) as dresp:
            if dresp.status != 200:
                raise RuntimeError(
                    f"Live port 5000 dashboard returned HTTP {dresp.status}."
                )
        print("Verified (live http://127.0.0.1:5000): Admin login & dashboard -> 200 OK.")
    except urllib.error.URLError:
        print("Note: Live server on http://127.0.0.1:5000 is not reachable; Flask app check passed.")


def main():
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
            SELECT user_id, full_name, email, role, is_active
            FROM users
            WHERE UPPER(role) = 'ADMIN'
            ORDER BY user_id ASC
            FOR UPDATE
            """
        )
        admins = cursor.fetchall()

        target_admin = None
        if len(admins) == 1:
            target_admin = admins[0]
            print(
                f"Existing ADMIN account found: user_id={target_admin['user_id']}, "
                f"name={target_admin['full_name']}, email={target_admin['email']}."
            )
        elif len(admins) > 1:
            print("Multiple ADMIN accounts found:")
            for adm in admins:
                print(
                    f"  - user_id={adm['user_id']}, name={adm['full_name']}, "
                    f"email={adm['email']}, active={bool(adm['is_active'])}"
                )
            chosen_id = input("Enter user_id of the ADMIN account to update: ").strip()
            target_admin = next(
                (a for a in admins if str(a["user_id"]) == chosen_id), None
            )
            if not target_admin:
                connection.rollback()
                raise SystemExit("Invalid ADMIN user_id selected.")
        else:
            print(
                "No existing ADMIN account found in attendease_db.users. "
                "A single ADMIN account will be created (no duplicates)."
            )

        entered_email = input(
            f"Admin email [{DEFAULT_ADMIN_EMAIL}]: "
        ).strip().lower()
        new_email = entered_email or DEFAULT_ADMIN_EMAIL
        if "@" not in new_email:
            connection.rollback()
            raise SystemExit("A valid email address is required.")

        # Ensure email is not used by any other user_id.
        exclude_uid = target_admin["user_id"] if target_admin else 0
        cursor.execute(
            """
            SELECT user_id, role, email
            FROM users
            WHERE LOWER(email) = %s
              AND user_id <> %s
            LIMIT 1
            """,
            (new_email, exclude_uid),
        )
        conflict = cursor.fetchone()
        if conflict:
            connection.rollback()
            raise SystemExit(
                f"Refused: {new_email} is already used by user_id={conflict['user_id']} "
                f"(role={conflict['role']})."
            )

        if not target_admin:
            full_name = input("Enter Admin full name [Administrator]: ").strip() or "Administrator"

        password = prompt_private_password()
        password_hash = bcrypt.hashpw(
            password.encode("utf-8"),
            bcrypt.gensalt(),
        ).decode("utf-8")

        if target_admin:
            cursor.execute(
                """
                UPDATE users
                SET email = %s,
                    password_hash = %s,
                    role = 'ADMIN',
                    is_active = TRUE
                WHERE user_id = %s
                  AND UPPER(role) = 'ADMIN'
                """,
                (new_email, password_hash, target_admin["user_id"]),
            )
            if cursor.rowcount != 1:
                connection.rollback()
                raise SystemExit("Unexpected row count updating ADMIN account.")
            user_id = target_admin["user_id"]
            full_name = target_admin["full_name"]
            action_word = "updated"
        else:
            cursor.execute(
                """
                INSERT INTO users (full_name, email, password_hash, role, is_active)
                VALUES (%s, %s, %s, 'ADMIN', TRUE)
                """,
                (full_name, new_email, password_hash),
            )
            user_id = cursor.lastrowid
            action_word = "created"

        connection.commit()
        print(f"\nADMIN account {action_word} successfully!")
        print(f"user_id: {user_id}, name: {full_name}, email: {new_email}, role: ADMIN")

        verify_admin_login_and_dashboard(new_email, password)

    except (mysql.connector.Error, RuntimeError) as err:
        if connection.is_connected():
            connection.rollback()
        raise SystemExit(f"Operation failed: {err}")
    finally:
        password = None
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()


if __name__ == "__main__":
    main()

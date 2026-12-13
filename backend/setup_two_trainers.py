"""Create and verify Karunakar and Mariyamma trainer accounts privately.

Run interactively from the backend directory:
    python setup_two_trainers.py

Passwords are prompted privately in the terminal via getpass, hashed with bcrypt,
never hardcoded, and never printed or logged.
"""

import getpass
import mysql.connector
import bcrypt

from app import app
from config.database import get_db_connection

TRAINER_SPECS = [
    {
        "full_name": "Karunakar",
        "email": "karunakar@123",
        "batches": [("Phase 1", "Batch 1"), ("Phase 2", "Batch 2")],
        "forbidden_sample": ("Phase 1", "Batch 2"),
    },
    {
        "full_name": "Mariyamma",
        "email": "mariyamma@123",
        "batches": [("Phase 1", "Batch 3")],
        "forbidden_sample": ("Phase 2", "Batch 1"),
    },
]


def prompt_private_password(full_name, login_id):
    """Prompt privately in terminal for a password without echoing or logging it."""
    while True:
        pwd = getpass.getpass(
            f"Enter password for {full_name} ({login_id}) [min 8 chars]: "
        )
        if len(pwd) < 8:
            print("Password must contain at least 8 characters. Try again.")
            continue
        confirm = getpass.getpass(
            f"Confirm password for {full_name} ({login_id}): "
        )
        if pwd != confirm:
            print("Passwords do not match. Try again.")
            continue
        return pwd


def main():
    connection = get_db_connection()
    if not connection:
        raise SystemExit("FAILED: Could not connect to attendease_db.")

    cursor = None
    entered_passwords = {}
    results = []

    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        # Resolve batches dynamically by actual phase_name and batch_name.
        cursor.execute(
            """
            SELECT b.batch_id, p.phase_name, b.batch_name
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
            """
        )
        batch_lookup = {
            (r["phase_name"].strip().lower(), r["batch_name"].strip().lower()): r[
                "batch_id"
            ]
            for r in cursor.fetchall()
        }

        for spec in TRAINER_SPECS:
            email = spec["email"].strip().lower()
            full_name = spec["full_name"].strip()

            # Check existing user by email to prevent duplicates.
            cursor.execute(
                """
                SELECT u.user_id, u.full_name, u.email, u.role, t.trainer_id
                FROM users u
                LEFT JOIN trainers t ON t.user_id = u.user_id
                WHERE LOWER(u.email) = %s
                LIMIT 1
                """,
                (email,),
            )
            existing = cursor.fetchone()

            if existing:
                if str(existing["role"]).upper() != "TRAINER":
                    raise RuntimeError(
                        f"Account {email} already exists with role {existing['role']}."
                    )
                user_id = existing["user_id"]
                trainer_id = existing["trainer_id"]
                if not trainer_id:
                    cursor.execute(
                        "INSERT INTO trainers (user_id) VALUES (%s)",
                        (user_id,),
                    )
                    trainer_id = cursor.lastrowid
                status_label = "Existing account reused (no duplicate created)"
            else:
                raw_password = prompt_private_password(full_name, email)
                entered_passwords[email] = raw_password
                password_hash = bcrypt.hashpw(
                    raw_password.encode("utf-8"),
                    bcrypt.gensalt(),
                ).decode("utf-8")

                cursor.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role, is_active)
                    VALUES (%s, %s, %s, 'TRAINER', TRUE)
                    """,
                    (full_name, email, password_hash),
                )
                user_id = cursor.lastrowid

                cursor.execute(
                    "INSERT INTO trainers (user_id) VALUES (%s)",
                    (user_id,),
                )
                trainer_id = cursor.lastrowid
                status_label = "Created"

            # Resolve target batch IDs and apply assignments ONLY for this trainer.
            target_batch_ids = []
            for phase_name, batch_name in spec["batches"]:
                key = (phase_name.lower(), batch_name.lower())
                if key not in batch_lookup:
                    raise RuntimeError(
                        f"Missing batch in database: {phase_name} - {batch_name}"
                    )
                target_batch_ids.append(batch_lookup[key])

            cursor.execute(
                "DELETE FROM trainer_batches WHERE trainer_id = %s",
                (trainer_id,),
            )
            for bid in target_batch_ids:
                cursor.execute(
                    """
                    INSERT INTO trainer_batches (trainer_id, batch_id, is_active)
                    VALUES (%s, %s, TRUE)
                    """,
                    (trainer_id, bid),
                )

            results.append(
                {
                    "full_name": full_name,
                    "email": email,
                    "user_id": user_id,
                    "trainer_id": trainer_id,
                    "status": status_label,
                    "assigned_batches": spec["batches"],
                    "assigned_batch_ids": target_batch_ids,
                    "forbidden_batch_id": batch_lookup[
                        (
                            spec["forbidden_sample"][0].lower(),
                            spec["forbidden_sample"][1].lower(),
                        )
                    ],
                }
            )

        connection.commit()
    except (mysql.connector.Error, RuntimeError) as exc:
        if connection.is_connected():
            connection.rollback()
        raise SystemExit(f"Transaction rolled back due to error: {exc}")
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()

    print("\n=== Trainer Account & Batch Assignment Summary ===")
    client = app.test_client()

    for res in results:
        batch_desc = ", ".join(f"{p} - {b}" for p, b in res["assigned_batches"])
        print(
            f"\n{res['full_name']} ({res['email']}) [{res['status']}]\n"
            f"  user_id: {res['user_id']}\n"
            f"  trainer_id: {res['trainer_id']}\n"
            f"  assigned_batches: {batch_desc} (batch_ids={res['assigned_batch_ids']})"
        )

        # Verify login & strict batch isolation if password was entered in this run.
        pwd = entered_passwords.pop(res["email"], None)
        if pwd:
            login_res = client.post(
                "/api/auth/login",
                json={"email": res["email"], "password": pwd},
            )
            del pwd
            if login_res.status_code != 200:
                print(
                    f"  Login verification FAILED: HTTP {login_res.status_code}"
                )
                continue

            token = login_res.get_json()["token"]
            hdrs = {"Authorization": f"Bearer {token}"}
            batches_res = client.get("/api/trainer/batches", headers=hdrs)
            got_ids = [b["batch_id"] for b in batches_res.get_json().get("batches", [])]
            forbidden_res = client.get(
                f"/api/trainer/batches/{res['forbidden_batch_id']}/students",
                headers=hdrs,
            )
            print(
                f"  Login test: HTTP {login_res.status_code} | "
                f"GET /api/trainer/batches: {got_ids} | "
                f"Unassigned batch HTTP: {forbidden_res.status_code}"
            )


if __name__ == "__main__":
    main()

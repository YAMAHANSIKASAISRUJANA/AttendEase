"""Populate empty Phase 2 (Batch 1, Batch 2) and KLU Batch 1 with up to 45 synthetic learners each.

Run from backend directory:
    python populate_empty_batches.py

Idempotent and safe:
- Looks up target batches dynamically in attendease_db (no hardcoded ID assumptions).
- Checks existing ACTIVE enrollment counts in each target batch and inserts only
  the remaining records needed to reach 45 (without duplicating emails or learner_codes).
- Uses bcrypt password hashing for the existing first-login policy (must_change_password=TRUE).
- Preserves all existing Phase 1 learners, trainers, attendance, and leave records.
"""

from datetime import date
import bcrypt
import mysql.connector

from config.database import get_db_connection

TARGET_PER_BATCH = 45
ENROLLMENT_DATE = date(2026, 12, 15)
INITIAL_PASSWORD_BYTES = b"12345678"

FIRST_NAMES = [
    "Aarav", "Aditi", "Akshay", "Ananya", "Arjun",
    "Bhavana", "Chaitanya", "Deepika", "Devansh", "Divya",
    "Eshan", "Gayatri", "Harish", "Ishita", "Karthik",
]
LAST_NAMES = [
    "Bhat", "Choudhary", "Desai", "Iyer", "Joshi",
    "Kulkarni", "Menon", "Nair", "Patel", "Rao",
    "Reddy", "Varma",
]

BATCH_SPECS = [
    {
        "label": "Phase 2 - Batch 1",
        "phase_name": "Phase 2",
        "batch_name": "Batch 1",
        "code_prefix": "P2B1",
        "email_tag": "p2b1",
        "phone_base": 9000021000,
        "branch": "AI & Machine Learning",
        "academic_year": "Phase 2",
        "college": "Calibo AI Academy (Synthetic Test)",
        "name_offset": 0,
    },
    {
        "label": "Phase 2 - Batch 2",
        "phase_name": "Phase 2",
        "batch_name": "Batch 2",
        "code_prefix": "P2B2",
        "email_tag": "p2b2",
        "phone_base": 9000022000,
        "branch": "Data Science & GenAI",
        "academic_year": "Phase 2",
        "college": "Calibo AI Academy (Synthetic Test)",
        "name_offset": 45,
    },
    {
        "label": "KLU - Batch 1",
        "phase_name": "Phase 1",
        "batch_name": "klu batch 1",
        "batch_code_fallback": "KLU B1",
        "code_prefix": "KLUB1",
        "email_tag": "klu1",
        "phone_base": 9000031000,
        "branch": "CSE - AI & Data Engineering",
        "academic_year": "4th Year",
        "college": "KLU (Synthetic Test)",
        "name_offset": 90,
    },
]


def build_unique_names():
    names = []
    for first in FIRST_NAMES:
        for last in LAST_NAMES:
            names.append(f"{first} {last}")
    return names


def resolve_batch(cursor, spec):
    if spec.get("batch_code_fallback"):
        cursor.execute(
            """
            SELECT b.batch_id, b.batch_name, p.phase_name
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE (LOWER(p.phase_name) = LOWER(%s) AND LOWER(b.batch_name) = LOWER(%s))
               OR LOWER(COALESCE(b.batch_code, '')) = LOWER(%s)
            LIMIT 1
            """,
            (spec["phase_name"], spec["batch_name"], spec["batch_code_fallback"]),
        )
    else:
        cursor.execute(
            """
            SELECT b.batch_id, b.batch_name, p.phase_name
            FROM batches b
            INNER JOIN phases p ON p.phase_id = b.phase_id
            WHERE LOWER(p.phase_name) = LOWER(%s)
              AND LOWER(b.batch_name) = LOWER(%s)
            LIMIT 1
            """,
            (spec["phase_name"], spec["batch_name"]),
        )
    return cursor.fetchone()


def main():
    all_names = build_unique_names()
    assert len(all_names) >= 135

    connection = get_db_connection()
    if not connection:
        raise SystemExit("FAILED: Could not connect to attendease_db.")

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute("SELECT LOWER(email) AS email FROM users")
        existing_emails = {r["email"] for r in cursor.fetchall() if r["email"]}

        cursor.execute(
            "SELECT LOWER(learner_code) AS code FROM learners WHERE learner_code IS NOT NULL"
        )
        existing_codes = {r["code"] for r in cursor.fetchall() if r["code"]}

        total_inserted = 0

        for spec in BATCH_SPECS:
            batch = resolve_batch(cursor, spec)
            if not batch:
                raise RuntimeError(
                    f"Target batch not found in database: {spec['label']}"
                )
            batch_id = batch["batch_id"]

            cursor.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM learner_batches lb
                INNER JOIN learners l ON l.learner_id = lb.learner_id
                INNER JOIN users u ON u.user_id = l.user_id
                WHERE lb.batch_id = %s
                  AND lb.status = 'ACTIVE'
                  AND u.is_active = TRUE
                """,
                (batch_id,),
            )
            current_count = int(cursor.fetchone()["cnt"] or 0)
            needed = max(0, TARGET_PER_BATCH - current_count)

            print(
                f"{spec['label']} (batch_id={batch_id}, {batch['phase_name']} / {batch['batch_name']}): "
                f"existing={current_count}, needed={needed}"
            )

            if needed == 0:
                continue

            inserted_for_batch = 0
            seq = 1
            while inserted_for_batch < needed:
                full_name = all_names[(spec["name_offset"] + seq - 1) % len(all_names)]
                slug = full_name.lower().replace(" ", ".")
                learner_code = f"{spec['code_prefix']}-{seq:03d}"
                email = f"{slug}.{spec['email_tag']}.{seq:02d}@example.com"
                phone = str(spec["phone_base"] + seq)
                seq += 1

                if email.lower() in existing_emails or learner_code.lower() in existing_codes:
                    continue

                pw_hash = bcrypt.hashpw(
                    INITIAL_PASSWORD_BYTES,
                    bcrypt.gensalt(rounds=10),
                ).decode("utf-8")

                cursor.execute(
                    """
                    INSERT INTO users (
                        full_name, email, password_hash, role, phone,
                        is_active, must_change_password
                    )
                    VALUES (%s, %s, %s, 'LEARNER', %s, TRUE, TRUE)
                    """,
                    (full_name, email, pw_hash, phone),
                )
                user_id = cursor.lastrowid

                cursor.execute(
                    """
                    INSERT INTO learners (
                        user_id, learner_code, phone, branch, academic_year, college
                    )
                    VALUES (%s, %s, %s, %s, %s, %s)
                    """,
                    (
                        user_id,
                        learner_code,
                        phone,
                        spec["branch"],
                        spec["academic_year"],
                        spec["college"],
                    ),
                )
                learner_id = cursor.lastrowid

                cursor.execute(
                    """
                    INSERT INTO learner_batches (
                        learner_id, batch_id, enrollment_date, status
                    )
                    VALUES (%s, %s, %s, 'ACTIVE')
                    """,
                    (learner_id, batch_id, ENROLLMENT_DATE),
                )

                existing_emails.add(email.lower())
                existing_codes.add(learner_code.lower())
                inserted_for_batch += 1
                total_inserted += 1

            print(f"  -> Inserted {inserted_for_batch} synthetic learners into batch_id={batch_id}.")

        connection.commit()
        print(f"\nCommitted successfully. Total new learners inserted: {total_inserted}")

    except (mysql.connector.Error, RuntimeError) as err:
        if connection.is_connected():
            connection.rollback()
        raise SystemExit(f"Rolled back due to error: {err}")
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()


if __name__ == "__main__":
    main()

"""Import DIET Phase 1 Batch 1-3 students into Calibo AttendEase.

Run from the backend directory:
    python import_phase1_students.py "C:\\path\\to\\DIET-4th Year 1st Sem Batches.xlsx"

Existing learner accounts are reused by email. New learner accounts receive
random, undisclosed temporary passwords (bcrypt hashes); set up a password
reset/activation flow before allowing learners to log in.
"""

import os
import secrets
import sys
from pathlib import Path

import bcrypt
import mysql.connector
from openpyxl import load_workbook

from config.database import get_db_connection

SHEET_TO_BATCH = {
    "DIETP2B1": "Batch 1",
    "DIETP2B2": "Batch 2",
    "DIETP2B3": "Batch 3",
}
PHASE_NAME = "Phase 1"


def clean(value):
    return "" if value is None else str(value).strip()


def ensure_learner_columns(cursor):
    """Add Excel profile fields if the current learners table lacks them."""
    columns_to_add = {
        "branch": "VARCHAR(50) NULL",
        "academic_year": "VARCHAR(20) NULL",
        "college": "VARCHAR(100) NULL",
    }
    cursor.execute("SELECT DATABASE() AS db_name")
    db_name = cursor.fetchone()[0]

    for column, definition in columns_to_add.items():
        cursor.execute(
            """SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = %s AND table_name = 'learners'
                 AND column_name = %s""",
            (db_name, column),
        )
        if cursor.fetchone()[0] == 0:
            cursor.execute(f"ALTER TABLE learners ADD COLUMN {column} {definition}")


def main():
    if len(sys.argv) < 2:
        print('Usage: python import_phase1_students.py "path-to-workbook.xlsx"')
        raise SystemExit(1)

    workbook_path = Path(sys.argv[1])
    if not workbook_path.is_file():
        print(f"Excel file not found: {workbook_path}")
        raise SystemExit(1)

    workbook = load_workbook(workbook_path, data_only=True, read_only=True)
    missing = set(SHEET_TO_BATCH) - set(workbook.sheetnames)
    if missing:
        print("Missing expected worksheets:", ", ".join(sorted(missing)))
        raise SystemExit(1)

    connection = get_db_connection()
    if not connection:
        print("Could not connect to attendease_db. Check backend/.env.")
        raise SystemExit(1)

    cursor = None
    inserted_users = 0
    inserted_learners = 0
    inserted_enrollments = 0
    reused_accounts = 0
    imported_rows = 0

    try:
        cursor = connection.cursor()
        ensure_learner_columns(cursor)

        # Resolve batch IDs by their actual phase and batch names.
        batch_ids = {}
        for batch_name in SHEET_TO_BATCH.values():
            cursor.execute(
                """SELECT b.batch_id
                   FROM batches b
                   JOIN phases p ON p.phase_id = b.phase_id
                   WHERE p.phase_name = %s AND b.batch_name = %s
                     AND b.is_active = TRUE
                   LIMIT 1""",
                (PHASE_NAME, batch_name),
            )
            result = cursor.fetchone()
            if not result:
                raise RuntimeError(f"Could not find active {PHASE_NAME} {batch_name}.")
            batch_ids[batch_name] = result[0]

        for sheet_name, batch_name in SHEET_TO_BATCH.items():
            sheet = workbook[sheet_name]
            rows = sheet.iter_rows(values_only=True)
            headers = [clean(value).lower() for value in next(rows)]
            required = ["firstname", "last name", "email address", "branch", "year", "college"]
            missing_headers = [header for header in required if header not in headers]
            if missing_headers:
                raise RuntimeError(
                    f"Worksheet {sheet_name} is missing columns: {', '.join(missing_headers)}"
                )
            indexes = {header: headers.index(header) for header in required}

            for row_number, row in enumerate(rows, start=2):
                first_name = clean(row[indexes["firstname"]])
                last_name = clean(row[indexes["last name"]])
                email = clean(row[indexes["email address"]]).lower()
                branch = clean(row[indexes["branch"]])
                academic_year = clean(row[indexes["year"]])
                college = clean(row[indexes["college"]])

                # Ignore completely blank rows; reject incomplete student rows.
                if not any([first_name, last_name, email, branch, academic_year, college]):
                    continue
                if not first_name or not email:
                    raise RuntimeError(
                        f"Missing first name or email in {sheet_name}, row {row_number}."
                    )

                full_name = " ".join(part for part in (first_name, last_name) if part and part.upper() != "NA")
                cursor.execute(
                    "SELECT user_id, role FROM users WHERE email = %s LIMIT 1",
                    (email,),
                )
                user = cursor.fetchone()

                if user:
                    user_id, role = user
                    if str(role).upper() != "LEARNER":
                        raise RuntimeError(
                            f"Email {email} already belongs to a non-learner account."
                        )
                    reused_accounts += 1
                    cursor.execute(
                        "UPDATE users SET full_name = %s WHERE user_id = %s",
                        (full_name, user_id),
                    )
                else:
                    # Random password is not disclosed or usable by the student.
                    random_password = secrets.token_urlsafe(32).encode("utf-8")
                    password_hash = bcrypt.hashpw(
                        random_password, bcrypt.gensalt()
                    ).decode("utf-8")
                    cursor.execute(
                        """INSERT INTO users
                           (full_name, email, password_hash, role, is_active)
                           VALUES (%s, %s, %s, 'LEARNER', TRUE)""",
                        (full_name, email, password_hash),
                    )
                    user_id = cursor.lastrowid
                    inserted_users += 1

                cursor.execute(
                    "SELECT learner_id FROM learners WHERE user_id = %s LIMIT 1",
                    (user_id,),
                )
                learner = cursor.fetchone()

                if learner:
                    learner_id = learner[0]
                    cursor.execute(
                        """UPDATE learners
                           SET branch = %s, academic_year = %s, college = %s
                           WHERE learner_id = %s""",
                        (branch or None, academic_year or None, college or None, learner_id),
                    )
                else:
                    cursor.execute(
                        """INSERT INTO learners
                           (user_id, branch, academic_year, college)
                           VALUES (%s, %s, %s, %s)""",
                        (user_id, branch or None, academic_year or None, college or None),
                    )
                    learner_id = cursor.lastrowid
                    inserted_learners += 1

                batch_id = batch_ids[batch_name]
                cursor.execute(
                    """SELECT enrollment_id FROM learner_batches
                       WHERE learner_id = %s AND batch_id = %s LIMIT 1""",
                    (learner_id, batch_id),
                )
                enrollment = cursor.fetchone()

                if enrollment:
                    cursor.execute(
                        """UPDATE learner_batches
                           SET status = 'ACTIVE'
                           WHERE enrollment_id = %s""",
                        (enrollment[0],),
                    )
                else:
                    cursor.execute(
                        """INSERT INTO learner_batches
                           (learner_id, batch_id, enrollment_date, status)
                           VALUES (%s, %s, CURDATE(), 'ACTIVE')""",
                        (learner_id, batch_id),
                    )
                    inserted_enrollments += 1

                imported_rows += 1

        connection.commit()
        print("\nIMPORT COMPLETED SUCCESSFULLY")
        print(f"Rows processed: {imported_rows}")
        print(f"New user accounts: {inserted_users}")
        print(f"Existing learner accounts reused: {reused_accounts}")
        print(f"New learner profiles: {inserted_learners}")
        print(f"New batch enrollments: {inserted_enrollments}")
        print("\nPhase 1 enrollment totals:")
        for batch_name in SHEET_TO_BATCH.values():
            cursor.execute(
                """SELECT COUNT(*) FROM learner_batches lb
                   JOIN batches b ON b.batch_id = lb.batch_id
                   JOIN phases p ON p.phase_id = b.phase_id
                   WHERE p.phase_name = %s AND b.batch_name = %s
                     AND lb.status = 'ACTIVE'""",
                (PHASE_NAME, batch_name),
            )
            print(f"{batch_name}: {cursor.fetchone()[0]} active learners")
        print("\nNew learner passwords are random and unknown. Set up a secure password activation/reset process before learner login.")

    except Exception as error:
        connection.rollback()
        print("IMPORT FAILED; database changes were rolled back.")
        print("Reason:", error)
        raise
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()
        workbook.close()


if __name__ == "__main__":
    main()

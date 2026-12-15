"""Initialize common first-time login password (12345678) for all existing LEARNERs.

Safe and idempotent migration + initializer for attendease_db:
1. Adds users.must_change_password (BOOLEAN NOT NULL DEFAULT FALSE) if missing.
2. Preserves all existing valid learner emails, user_ids, learner_ids, and
   batch enrollments. Only generates a unique normalized Gmail-style address if
   an existing learner email is missing or invalid.
3. Sets bcrypt password hash for initial password '12345678' and sets
   must_change_password = TRUE ONLY on accounts with role = 'LEARNER'.
4. Never alters ADMIN or TRAINER accounts and never prints plaintext passwords
   or password hashes.
"""

import re
import bcrypt
import mysql.connector

from config.database import get_db_connection

INITIAL_LEARNER_SECRET = b"12345678"
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _normalize_gmail(full_name, used_emails):
    slug = re.sub(r"[^a-z0-9]+", ".", str(full_name or "learner").strip().lower()).strip(".")
    if not slug:
        slug = "learner"
    candidate = f"{slug}@gmail.com"
    suffix = 1
    while candidate.lower() in used_emails:
        suffix += 1
        candidate = f"{slug}{suffix}@gmail.com"
    used_emails.add(candidate.lower())
    return candidate


def _column_exists(cursor, db_name, table_name, column_name):
    cursor.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM information_schema.columns
        WHERE table_schema = %s
          AND table_name = %s
          AND column_name = %s
        """,
        (db_name, table_name, column_name),
    )
    return cursor.fetchone()["cnt"] > 0


def main():
    connection = get_db_connection()
    if not connection:
        raise SystemExit("FAILED: Could not connect to attendease_db.")

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        cursor.execute("SELECT DATABASE() AS db_name")
        db_name = cursor.fetchone()["db_name"]

        if not _column_exists(cursor, db_name, "users", "must_change_password"):
            cursor.execute(
                """
                ALTER TABLE users
                ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE
                AFTER is_active
                """
            )
            print("Added users.must_change_password column (DEFAULT FALSE).")
        else:
            print("users.must_change_password column already exists.")

        # Pre-update verification snapshot
        cursor.execute("SELECT role, COUNT(*) AS cnt FROM users GROUP BY role ORDER BY role")
        print("BEFORE users by role:", cursor.fetchall())
        cursor.execute("SELECT COUNT(*) AS cnt FROM learners")
        print("BEFORE learners rows:", cursor.fetchone()["cnt"])
        cursor.execute("SELECT COUNT(*) AS cnt FROM learner_batches WHERE status = 'ACTIVE'")
        print("BEFORE active enrollments:", cursor.fetchone()["cnt"])

        cursor.execute("SELECT LOWER(email) AS em FROM users")
        used_emails = {r["em"] for r in cursor.fetchall() if r["em"]}

        cursor.execute(
            """
            SELECT u.user_id, u.full_name, u.email, u.role
            FROM users u
            INNER JOIN learners l ON l.user_id = u.user_id
            WHERE UPPER(u.role) = 'LEARNER'
            ORDER BY u.user_id ASC
            FOR UPDATE
            """
        )
        learner_rows = cursor.fetchall()

        generated_emails = 0
        updated_learners = 0

        for row in learner_rows:
            email = (row["email"] or "").strip()
            new_email = email
            if not email or not EMAIL_PATTERN.match(email):
                new_email = _normalize_gmail(row["full_name"], used_emails)
                generated_emails += 1

            pw_hash = bcrypt.hashpw(
                INITIAL_LEARNER_SECRET,
                bcrypt.gensalt(rounds=10),
            ).decode("utf-8")

            cursor.execute(
                """
                UPDATE users
                SET email = %s,
                    password_hash = %s,
                    must_change_password = TRUE
                WHERE user_id = %s
                  AND UPPER(role) = 'LEARNER'
                """,
                (new_email, pw_hash, row["user_id"]),
            )
            if cursor.rowcount != 1:
                raise RuntimeError(f"Failed updating user_id={row['user_id']}")
            updated_learners += 1

        connection.commit()
        print(
            f"Transaction committed: initialized {updated_learners} learner accounts "
            f"(generated_missing_emails={generated_emails})."
        )

        # Post-update verification snapshot
        cursor.execute("SELECT role, COUNT(*) AS cnt FROM users GROUP BY role ORDER BY role")
        print("AFTER users by role:", cursor.fetchall())
        cursor.execute("SELECT COUNT(*) AS cnt FROM learners")
        print("AFTER learners rows:", cursor.fetchone()["cnt"])
        cursor.execute("SELECT COUNT(*) AS cnt FROM learner_batches WHERE status = 'ACTIVE'")
        print("AFTER active enrollments:", cursor.fetchone()["cnt"])
        cursor.execute(
            """
            SELECT UPPER(role) AS role, must_change_password, COUNT(*) AS cnt
            FROM users
            GROUP BY UPPER(role), must_change_password
            ORDER BY role, must_change_password
            """
        )
        print("AFTER must_change_password status:", cursor.fetchall())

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

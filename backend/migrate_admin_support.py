"""Idempotent database migration adding Member 1 Admin Console support to attendease_db.

Preserves all existing users, trainers, learners, batches, attendance, leaves,
and trainer_batches assignments.
"""

import mysql.connector
from config.database import get_db_connection


def column_exists(cursor, db_name, table_name, column_name):
    cursor.execute(
        """
        SELECT COUNT(*)
        FROM information_schema.columns
        WHERE table_schema = %s
          AND table_name = %s
          AND column_name = %s
        """,
        (db_name, table_name, column_name),
    )
    return cursor.fetchone()[0] > 0


def index_exists(cursor, db_name, table_name, index_name):
    cursor.execute(
        """
        SELECT COUNT(*)
        FROM information_schema.statistics
        WHERE table_schema = %s
          AND table_name = %s
          AND index_name = %s
        """,
        (db_name, table_name, index_name),
    )
    return cursor.fetchone()[0] > 0


def main():
    connection = get_db_connection()
    if not connection:
        raise SystemExit("FAILED: Could not connect to attendease_db.")

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor()
        cursor.execute("SELECT DATABASE()")
        db_name = cursor.fetchone()[0]

        if not column_exists(cursor, db_name, "batches", "batch_code"):
            cursor.execute(
                "ALTER TABLE batches ADD COLUMN batch_code VARCHAR(50) NULL AFTER batch_name"
            )
            print("Added batches.batch_code column.")
        else:
            print("batches.batch_code already exists.")

        if not index_exists(cursor, db_name, "batches", "uq_batches_batch_code"):
            cursor.execute(
                "ALTER TABLE batches ADD CONSTRAINT uq_batches_batch_code UNIQUE (batch_code)"
            )
            print("Added unique constraint uq_batches_batch_code.")

        if not column_exists(cursor, db_name, "batches", "course_name"):
            cursor.execute(
                "ALTER TABLE batches ADD COLUMN course_name VARCHAR(120) NULL AFTER batch_code"
            )
            print("Added batches.course_name column.")
        else:
            print("batches.course_name already exists.")

        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS activity_log (
                activity_id INT AUTO_INCREMENT PRIMARY KEY,
                actor_user_id INT NULL,
                message VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
                    ON DELETE SET NULL
            )
            """
        )
        print("Verified activity_log table exists.")

        connection.commit()
        print("Admin support migration completed successfully.")
    except mysql.connector.Error as err:
        if connection.is_connected():
            connection.rollback()
        raise SystemExit(f"Migration failed: {err}")
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()


if __name__ == "__main__":
    main()

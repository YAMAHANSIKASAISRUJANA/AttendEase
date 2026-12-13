"""Assign trainers to their authorized Phase/Batch cohorts in attendease_db.

Usage (from backend directory):
    python assign_trainer_batches.py
"""

import mysql.connector

from config.database import get_db_connection

# Desired assignments keyed by canonical trainer name and acceptable aliases.
TARGET_ASSIGNMENTS = [
    {
        "label": "Naveen",
        "name_aliases": ("naveen",),
        "batches": [("Phase 1", "Batch 2"), ("Phase 2", "Batch 1")],
    },
    {
        "label": "Karunakar",
        "name_aliases": ("karunakar",),
        "batches": [("Phase 1", "Batch 1"), ("Phase 2", "Batch 2")],
    },
    {
        "label": "Mariyamma",
        "name_aliases": ("mariyamma", "mariamma", "mariymma"),
        "batches": [("Phase 1", "Batch 3")],
    },
]


def apply_trainer_assignments(cursor):
    """
    Resolve trainers and batches by actual database names inside an open transaction,
    remove prior assignments for each matched trainer, and insert new assignments.
    """
    cursor.execute(
        """
        SELECT b.batch_id, p.phase_name, b.batch_name
        FROM batches b
        INNER JOIN phases p ON p.phase_id = b.phase_id
        """
    )
    batch_lookup = {
        (row["phase_name"].strip().lower(), row["batch_name"].strip().lower()): row[
            "batch_id"
        ]
        for row in cursor.fetchall()
    }

    cursor.execute(
        """
        SELECT t.trainer_id, u.user_id, u.full_name, u.email
        FROM trainers t
        INNER JOIN users u ON u.user_id = t.user_id
        WHERE u.role = 'TRAINER'
        """
    )
    trainer_rows = cursor.fetchall()

    updated = []
    missing_trainers = []

    for spec in TARGET_ASSIGNMENTS:
        aliases = {a.lower() for a in spec["name_aliases"]}
        matched_trainer = next(
            (
                row
                for row in trainer_rows
                if row["full_name"].strip().lower() in aliases
            ),
            None,
        )

        if not matched_trainer:
            missing_trainers.append(spec["label"])
            continue

        trainer_id = matched_trainer["trainer_id"]

        target_batch_ids = []
        for phase_name, batch_name in spec["batches"]:
            key = (phase_name.lower(), batch_name.lower())
            if key not in batch_lookup:
                raise RuntimeError(
                    f"Required batch not found in database: {phase_name} - {batch_name}"
                )
            bid = batch_lookup[key]
            if bid not in target_batch_ids:
                target_batch_ids.append(bid)

        # Remove old assignments for this trainer without touching users/attendance/leaves.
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

        updated.append(
            {
                "trainer_id": trainer_id,
                "name": matched_trainer["full_name"],
                "email": matched_trainer["email"],
                "batches": spec["batches"],
                "batch_ids": target_batch_ids,
            }
        )

    return updated, missing_trainers


def main():
    connection = get_db_connection()
    if not connection:
        raise SystemExit("FAILED: Could not connect to attendease_db.")

    cursor = None
    try:
        connection.autocommit = False
        cursor = connection.cursor(dictionary=True)

        updated, missing = apply_trainer_assignments(cursor)
        connection.commit()

        print("Updated trainer batch assignments:")
        for item in updated:
            print(
                f"  - {item['name']} (trainer_id={item['trainer_id']}, {item['email']}): "
                + ", ".join(f"{p} {b}" for p, b in item["batches"])
            )

        if missing:
            print(
                "\nPending trainer accounts not yet found in users/trainers (create via create_trainer.py, then re-run):"
            )
            for name in missing:
                print(f"  - {name}")
    except (mysql.connector.Error, RuntimeError) as exc:
        if connection.is_connected():
            connection.rollback()
        raise SystemExit(f"Transaction rolled back due to error: {exc}")
    finally:
        if cursor is not None:
            cursor.close()
        if connection.is_connected():
            connection.close()


if __name__ == "__main__":
    main()

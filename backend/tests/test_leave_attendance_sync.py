import unittest
from datetime import date

from routes.leave_routes import _sync_leave_attendance


class SyncCursor:
    def __init__(
        self,
        session_dates=None,
        holidays=None,
        trainer_ids=None,
        session_trainers=None,
        attendance=None,
    ):
        self.session_dates = session_dates or []
        self.holidays = holidays or []
        self.trainer_ids = [17] if trainer_ids is None else trainer_ids
        self.session_trainers = session_trainers or {}
        self.attendance = attendance or {}
        self.inserted = []
        self.query = ""
        self.queries = []
        self.rows = []
        self.row = None

    def execute(self, query, params=()):
        self.query = query
        self.queries.append(query)
        self.rows = []
        self.row = None

        if "FROM sessions" in query:
            self.rows = [
                {
                    "session_date": day,
                    "trainer_id": trainer_id,
                    "session_id": index,
                }
                for index, day in enumerate(self.session_dates, 1)
                for trainer_id in self.session_trainers.get(
                    day, [self.trainer_ids[0] if self.trainer_ids else 17]
                )
            ]
        elif "FROM holidays" in query:
            self.rows = [{"holiday_date": day} for day in self.holidays]
        elif "FROM trainer_batches" in query:
            self.rows = [{"trainer_id": trainer_id} for trainer_id in self.trainer_ids]
        elif "FROM attendance" in query:
            self.row = self.attendance.get(params[2])
        elif "INSERT INTO attendance" in query:
            self.inserted.append(
                {
                    "learner_id": params[0],
                    "batch_id": params[1],
                    "trainer_id": params[2],
                    "attendance_date": params[3],
                    "attendance_status": "ON_LEAVE",
                    "remarks": params[4],
                }
            )
        else:
            raise AssertionError(f"Unexpected query: {query}")

    def fetchall(self):
        return self.rows

    def fetchone(self):
        return self.row


class LeaveAttendanceSyncTests(unittest.TestCase):
    def test_inserts_only_missing_non_holiday_session_days(self):
        existing_day = date(2026, 12, 16)
        holiday_day = date(2026, 12, 17)
        insert_day = date(2026, 12, 18)
        cursor = SyncCursor(
            session_dates=[existing_day, holiday_day, insert_day],
            holidays=[holiday_day],
            trainer_ids=[17, 42],
            session_trainers={insert_day: [42]},
            attendance={
                existing_day: {
                    "attendance_id": 5,
                    "attendance_status": "ON_LEAVE",
                }
            },
        )

        error = _sync_leave_attendance(
            cursor,
            learner_id=9,
            batch_id=3,
            start_date=existing_day,
            end_date=insert_day,
            source="Approved leave application",
            source_id=12,
        )

        self.assertIsNone(error)
        self.assertEqual(len(cursor.inserted), 1)
        self.assertEqual(
            cursor.inserted[0],
            {
                "learner_id": 9,
                "batch_id": 3,
                "trainer_id": 42,
                "attendance_date": insert_day,
                "attendance_status": "ON_LEAVE",
                "remarks": "Approved leave application #12",
            },
        )
        session_query = next(
            query for query in cursor.queries if "FROM sessions" in query
        )
        self.assertIn("FOR UPDATE", session_query)

    def test_existing_attendance_is_not_overwritten(self):
        target_day = date(2026, 12, 16)
        for status in ("PRESENT", "ABSENT", "LATE"):
            with self.subTest(status=status):
                cursor = SyncCursor(
                    session_dates=[target_day],
                    attendance={
                        target_day: {
                            "attendance_id": 5,
                            "attendance_status": status,
                        }
                    },
                )

                error = _sync_leave_attendance(
                    cursor,
                    9,
                    3,
                    target_day,
                    target_day,
                    "Approved leave application",
                    12,
                )

                self.assertIn(f"already {status}", error)
                self.assertEqual(cursor.inserted, [])

    def test_inactive_session_trainer_uses_an_active_batch_trainer(self):
        target_day = date(2026, 12, 16)
        cursor = SyncCursor(
            session_dates=[target_day],
            trainer_ids=[42],
            session_trainers={target_day: [99]},
        )

        error = _sync_leave_attendance(
            cursor, 9, 3, target_day, target_day, "Approved leave application", 12
        )

        self.assertIsNone(error)
        self.assertEqual(cursor.inserted[0]["trainer_id"], 42)

    def test_missing_active_trainer_prevents_attendance_creation(self):
        target_day = date(2026, 12, 16)
        cursor = SyncCursor(session_dates=[target_day], trainer_ids=[])

        error = _sync_leave_attendance(
            cursor, 9, 3, target_day, target_day, "Official leave permission", 8
        )

        self.assertIn("no active trainer", error)
        self.assertEqual(cursor.inserted, [])

    def test_no_session_means_no_attendance_record(self):
        target_day = date(2026, 12, 16)
        cursor = SyncCursor(session_dates=[])

        error = _sync_leave_attendance(
            cursor, 9, 3, target_day, target_day, "Approved leave application", 12
        )

        self.assertIsNone(error)
        self.assertEqual(cursor.inserted, [])
        self.assertIn(
            "session_status IN ('SCHEDULED', 'COMPLETED')", cursor.queries[0]
        )


if __name__ == "__main__":
    unittest.main()


from config.database import get_db_connection

connection = get_db_connection()

if connection:
    print("SUCCESS: Connected to AttendEase database!")

    cursor = connection.cursor()
    cursor.execute("SHOW TABLES")

    for table in cursor.fetchall():
        print(table[0])

    cursor.close()
    connection.close()
else:
    print("FAILED: Could not connect to database.")


import getpass
import bcrypt
import mysql.connector

from config.database import get_db_connection

# Trainer details
name = input("Enter trainer name: ").strip()
email = input("Enter trainer email: ").strip().lower()
password = getpass.getpass("Create trainer password: ")

if not name or not email or not password:
    raise SystemExit("All fields are required.")

if len(password) < 8:
    raise SystemExit("Password must contain at least 8 characters.")

# Generate bcrypt password hash
password_hash = bcrypt.hashpw(
    password.encode("utf-8"),
    bcrypt.gensalt()
).decode("utf-8")

connection = get_db_connection()

if not connection:
    raise SystemExit("Database connection failed.")

cursor = None

try:
    cursor = connection.cursor()

    cursor.execute(
        """
        INSERT INTO users
        (full_name, email, password_hash, role, is_active)
        VALUES (%s, %s, %s, 'TRAINER', TRUE)
        """,
        (name, email, password_hash)
    )

    user_id = cursor.lastrowid

    cursor.execute(
        """
        INSERT INTO trainers (user_id)
        VALUES (%s)
        """,
        (user_id,)
    )

    connection.commit()

    print("\nTrainer account created successfully!")
    print("User ID:", user_id)
    print("Email:", email)

except mysql.connector.Error as error:
    connection.rollback()
    print("Database error:", error)

finally:
    if cursor:
        cursor.close()

    if connection.is_connected():
        connection.close()

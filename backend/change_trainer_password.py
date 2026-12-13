
import getpass
import bcrypt

from config.database import get_db_connection

email = "vedanvitha.d@gmail.com"

new_password = getpass.getpass("Enter your new password: ")
confirm_password = getpass.getpass("Confirm your new password: ")

if new_password != confirm_password:
    raise SystemExit("Passwords do not match.")

if len(new_password) < 8:
    raise SystemExit("Password must contain at least 8 characters.")

password_hash = bcrypt.hashpw(
    new_password.encode("utf-8"),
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
        UPDATE users
        SET password_hash = %s
        WHERE email = %s
          AND role = 'TRAINER'
        """,
        (password_hash, email)
    )

    if cursor.rowcount == 0:
        connection.rollback()
        print("Trainer account not found. Password not changed.")
    else:
        connection.commit()
        print("Trainer password updated successfully!")

except Exception as error:
    connection.rollback()
    print("Error:", error)

finally:
    if cursor:
        cursor.close()
    if connection.is_connected():
        connection.close()

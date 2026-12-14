
import os

from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager

from database import get_db_connection
from learner_routes import learner_bp

app = Flask(__name__)

CORS(app)

# JWT configuration
app.config["JWT_SECRET_KEY"] = os.getenv("JWT_SECRET_KEY")
app.config["JWT_ACCESS_TOKEN_EXPIRES"] = 3600

jwt = JWTManager(app)

# Register learner API routes
app.register_blueprint(learner_bp)


@app.route("/", methods=["GET"])
def home():
    return jsonify({
        "message": "AttendEase Learner Backend is running!"
    })


@app.route("/api/test-db", methods=["GET"])
def test_database():
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor()

        cursor.execute("SELECT COUNT(*) FROM learners")
        result = cursor.fetchone()

        return jsonify({
            "message": "MySQL connected successfully",
            "total_learners": result[0]
        })

    except Exception as error:
        return jsonify({
            "message": "Database connection failed",
            "error": str(error)
        }), 500

    finally:
        if cursor:
            cursor.close()

        if connection and connection.is_connected():
            connection.close()


if __name__ == "__main__":
    app.run(debug=True, port=5000)

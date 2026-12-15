from routes.reports_routes import reports_bp
from flask import Flask
from flask_cors import CORS

from routes.auth_routes import auth_bp
from routes.trainer_routes import trainer_bp
from routes.leave_routes import learner_bp, admin_leave_bp
from routes.admin_routes import admin_bp

# 1. Create Flask application first
app = Flask(__name__)

# 2. Configure CORS
CORS(
    app,
    origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_headers=["Content-Type", "Authorization"],
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
)

# 3. Register Blueprints
app.register_blueprint(auth_bp)
app.register_blueprint(trainer_bp)
app.register_blueprint(learner_bp)
app.register_blueprint(admin_leave_bp)
app.register_blueprint(admin_bp)
app.register_blueprint(reports_bp)

# 4. Root route
@app.route("/")
def home():
    return {
        "message": "Calibo AttendEase Backend is running!"
    }


# 5. Start Flask server
if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )

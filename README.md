# AttendEase – Attendance and Leave Tracking System

<p align="center">

**A Smart, Centralized Web-Based Attendance Management Platform**

</p>

## 📌 About the Project

**AttendEase** is a web-based Attendance and Leave Tracking System developed for Calibo AI Academy. It simplifies attendance management, student monitoring, leave tracking, and report generation through a centralized platform.

The system provides three role-based portals: Admin, Trainer, and Learner. Each role has dedicated features and permissions to ensure efficient attendance management, transparency, and secure access to information.

## 🎯 Problem Statement

Educational institutions often face challenges in managing student attendance, monitoring punctuality, handling leave requests, and maintaining accurate attendance records.

Traditional attendance management processes involve manual work, consume valuable time, and make it difficult to track student absences, manage leave permissions, monitor attendance percentages, and generate reports.

AttendEase addresses these challenges by providing a centralized digital platform that automates and simplifies attendance-related activities.

## ✨ Key Features

### 👨‍💼 Admin Module
- Admin authentication and dashboard.
- Manage trainers and learners.
- Create and manage phases and batches.
- Assign trainers to specific batches.
- Monitor attendance across batches.
- View daily and monthly attendance reports.
- Generate attendance reports and exports.
- Manage leave requests and decisions.
- Monitor overall attendance activities.

### 👨‍🏫 Trainer Module
- Secure trainer login.
- View assigned batches only.
- View learners belonging to assigned batches.
- Mark daily attendance.
- Track attendance history.
- Correct attendance records with mandatory reasons.
- View attendance information.
- Monitor learner absences.

### 🎓 Learner Module
- Secure learner login.
- First-time password change.
- View personal attendance records.
- Monitor attendance percentage.
- View attendance history and calendar.
- Submit and track leave applications.
- View leave application status and remarks.
- Forgot password and password reset functionality.

### 📊 Attendance Management
- Track Present, Absent, Late, and On Leave statuses.
- Maintain attendance history.
- Prevent duplicate daily attendance entries.
- Record attendance corrections and audit logs.
- Monitor consecutive absences.
- Calculate attendance percentages.
- Exclude approved leave from countable attendance days.

### 📱 Responsive Design
- Mobile-friendly interface.
- Desktop and tablet support.
- Responsive navigation and dashboards.
- Mobile-friendly forms, tables, and reports.

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React.js, Vite, JavaScript |
| Styling | Tailwind CSS |
| Animations | Framer Motion |
| Charts | Recharts |
| Icons | React Icons |
| Backend | Python, Flask |
| API Communication | REST APIs, Axios |
| Database | MySQL |
| Database Connector | mysql-connector-python |
| Authentication | JWT |
| Password Security | Bcrypt |
| Cross-Origin Requests | Flask-CORS |
| Version Control | Git and GitHub |
| Development Tools | VS Code, MySQL Workbench |

## 🏗️ System Architecture

AttendEase follows a three-layer architecture.

1. **Presentation Layer:** React.js frontend provides role-based user interfaces.
2. **Application Layer:** Flask backend handles API requests, authentication, and business logic.
3. **Data Layer:** MySQL stores user details, attendance records, batches, leave applications, and reports.

### Architecture Flow

```text
          ADMIN / TRAINER / LEARNER
                     |
                     v
             REACT + VITE
               FRONTEND
                     |
                     v
              FLASK REST API
                BACKEND
                     |
          -----------------------
          |          |          |
          v          v          v
      AUTHENTICATION BUSINESS   REPORTS
                     LOGIC
          |          |          |
          -----------------------
                     |
                     v
                MYSQL DB
```

## 🗄️ Database

Database Name: `attendease_db`

The database manages:

- Users and authentication.
- Trainer and learner information.
- Phases and batches.
- Trainer batch assignments.
- Learner batch enrollments.
- Attendance records.
- Leave applications.
- Official leave permissions.
- Attendance audit logs.
- Absence follow-ups.
- Discipline records.
- Sessions and attendance summaries.

## 📂 Project Structure

```text
AttendEase/
│
├── backend/
│   ├── app.py
│   ├── config/
│   │   └── database.py
│   ├── middleware/
│   │   └── auth.py
│   ├── routes/
│   ├── .env.example
│   └── requirements.txt
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── admin/
│   │   ├── trainer/
│   │   ├── learner/
│   │   ├── leave/
│   │   ├── components/
│   │   └── services/
│   ├── package.json
│   └── vite.config.js
│
├── database/
│   ├── schema.sql
│   └── README.md
│
├── .gitignore
└── README.md
```

*Note: The structure above represents the main project organization. Individual files and folders may vary as the project evolves.*

## ⚙️ Installation and Setup

### Prerequisites

Install the following before running the project:

- Python 3.x
- Node.js and npm
- MySQL Server
- MySQL Workbench
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/YAMAHANSIKASAISRUJANA/AttendEase.git
```

Navigate into the project:

```bash
cd AttendEase
```

### 2. Database Configuration

1. Open MySQL Workbench.
2. Connect to your MySQL server.
3. Execute the SQL script located at:

```text
database/schema.sql
```

4. Verify that the `attendease_db` database and its tables are created successfully.

### 3. Backend Setup

Navigate to the backend directory:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv .venv
```

Activate it on Windows:

```powershell
.\.venv\Scripts\Activate.ps1
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Configure your backend `.env` file using `.env.example` as a reference.

Example configuration:

```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=attendease_db
DB_PORT=3306

JWT_SECRET=your_secure_secret
JWT_ALGORITHM=HS256
```

Add email SMTP settings if the password-reset email feature is enabled.

Start the Flask server:

```bash
python app.py
```

Backend URL:

```text
http://127.0.0.1:5000
```

### 4. Frontend Setup

Open another terminal and navigate to:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Create a frontend `.env` file:

```env
VITE_API_URL=http://127.0.0.1:5000
```

Start the frontend:

```bash
npm run dev
```

Frontend URL:

```text
http://localhost:5173
```

### 5. Access the Application

Open the frontend URL in your browser.

The welcome page provides access to three portals:

- Admin
- Trainer
- Learner

Log in using the respective authorized account credentials.

## 🔐 Security Features

- JWT-based authentication.
- Bcrypt password hashing.
- Role-based access control.
- Protected API endpoints.
- Batch-level trainer access restrictions.
- Learner-specific data access.
- Attendance correction audit logs.
- Secure password reset workflow.
- Environment-based configuration for credentials.

## 📈 Attendance Calculation

Attendance percentage is calculated using:

**Attendance Percentage =**

\[
\frac{\text{Present Days + Late Days}}
{\text{Countable Working Days}}\times100
\]

Approved leave days and non-working holidays are excluded from countable working days.

## 🌐 Responsive Compatibility

AttendEase is designed to work across:

- Desktop computers
- Laptops
- Tablets
- Android smartphones
- Mobile web browsers

No separate Android application is required.

## 👥 Project Team

**Project:** Calibo AttendEase – Attendance and Leave Tracking System

Developed collaboratively as part of the Calibo AI Academy training project.

The project includes separate contributions across administration, trainer attendance, learner management, leave management, reporting, and system integration.

## 🚀 Future Enhancements

- Advanced attendance analytics.
- Automated attendance notifications.
- Enhanced dashboard visualizations.
- Improved reporting and insights.
- Additional attendance monitoring features.

## 📄 License

This project was developed as an academic and training project for Calibo AI Academy.

---

**AttendEase – Making Attendance Management Smarter, Simpler, and More Efficient.**

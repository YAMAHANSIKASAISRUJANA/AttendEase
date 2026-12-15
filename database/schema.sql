-- ============================================================
-- CALIBO AI ACADEMY
-- Trainer Attendance Management System - Database Schema
-- Database: attendease_db
-- MySQL 8.0+
-- ============================================================

CREATE DATABASE IF NOT EXISTS attendease_db;
USE attendease_db;

-- ============================================================
-- 1. USERS
-- Stores login details for Admins, Trainers and Learners
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('ADMIN', 'TRAINER', 'LEARNER') NOT NULL,
    phone VARCHAR(20),
    is_active BOOLEAN DEFAULT TRUE,
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP
);

-- ============================================================
-- 2. TRAINERS
-- Additional information for trainer accounts
-- ============================================================

CREATE TABLE IF NOT EXISTS trainers (
    trainer_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    employee_code VARCHAR(50) UNIQUE,
    specialization VARCHAR(100),
    joining_date DATE,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE
);

-- ============================================================
-- 3. LEARNERS
-- Additional information for learner accounts
-- ============================================================

CREATE TABLE IF NOT EXISTS learners (
    learner_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    learner_code VARCHAR(50) UNIQUE,
    phone VARCHAR(20),
    parent_name VARCHAR(100),
    parent_phone VARCHAR(20),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE
);

-- ============================================================
-- 4. PHASES
-- Calibo AI Academy has Phase 1 and Phase 2
-- ============================================================

CREATE TABLE IF NOT EXISTS phases (
    phase_id INT AUTO_INCREMENT PRIMARY KEY,
    phase_name VARCHAR(50) NOT NULL UNIQUE,
    description VARCHAR(255)
);

INSERT IGNORE INTO phases (phase_name, description)
VALUES
('Phase 1', 'Calibo AI Academy Phase 1'),
('Phase 2', 'Calibo AI Academy Phase 2');

-- ============================================================
-- 5. BATCHES
-- Phase 1: Batch 1, Batch 2, Batch 3
-- Phase 2: Batch 1, Batch 2
-- ============================================================

CREATE TABLE IF NOT EXISTS batches (
    batch_id INT AUTO_INCREMENT PRIMARY KEY,
    phase_id INT NOT NULL,
    batch_name VARCHAR(50) NOT NULL,
    batch_code VARCHAR(50) UNIQUE,
    course_name VARCHAR(120),
    start_date DATE,
    end_date DATE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_batches_phase
        FOREIGN KEY (phase_id) REFERENCES phases(phase_id),

    CONSTRAINT unique_batch_per_phase
        UNIQUE (phase_id, batch_name)
);

INSERT IGNORE INTO batches (phase_id, batch_name)
SELECT phase_id, 'Batch 1'
FROM phases
WHERE phase_name = 'Phase 1';

INSERT IGNORE INTO batches (phase_id, batch_name)
SELECT phase_id, 'Batch 2'
FROM phases
WHERE phase_name = 'Phase 1';

INSERT IGNORE INTO batches (phase_id, batch_name)
SELECT phase_id, 'Batch 3'
FROM phases
WHERE phase_name = 'Phase 1';

INSERT IGNORE INTO batches (phase_id, batch_name)
SELECT phase_id, 'Batch 1'
FROM phases
WHERE phase_name = 'Phase 2';

INSERT IGNORE INTO batches (phase_id, batch_name)
SELECT phase_id, 'Batch 2'
FROM phases
WHERE phase_name = 'Phase 2';

-- ============================================================
-- 6. TRAINER-BATCH ASSIGNMENTS
-- Controls which batches each trainer can access after login
-- ============================================================

CREATE TABLE IF NOT EXISTS trainer_batches (
    assignment_id INT AUTO_INCREMENT PRIMARY KEY,
    trainer_id INT NOT NULL,
    batch_id INT NOT NULL,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,

    CONSTRAINT fk_trainer_batches_trainer
        FOREIGN KEY (trainer_id) REFERENCES trainers(trainer_id)
        ON DELETE CASCADE,

    CONSTRAINT fk_trainer_batches_batch
        FOREIGN KEY (batch_id) REFERENCES batches(batch_id)
        ON DELETE CASCADE,

    CONSTRAINT unique_trainer_batch
        UNIQUE (trainer_id, batch_id)
);

CREATE INDEX idx_trainer_batches_trainer
ON trainer_batches(trainer_id, is_active);

-- ============================================================
-- 7. LEARNER-BATCH ENROLLMENTS
-- A learner can be enrolled in a batch
-- ============================================================

CREATE TABLE IF NOT EXISTS learner_batches (
    enrollment_id INT AUTO_INCREMENT PRIMARY KEY,
    learner_id INT NOT NULL,
    batch_id INT NOT NULL,
    enrollment_date DATE NOT NULL,
    status ENUM('ACTIVE', 'COMPLETED', 'INACTIVE')
        DEFAULT 'ACTIVE',

    FOREIGN KEY (learner_id) REFERENCES learners(learner_id),
    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),

    UNIQUE (learner_id, batch_id)
);

-- ============================================================
-- 8. HOLIDAYS
-- Holidays and non-working days are excluded from attendance
-- percentage calculations
-- ============================================================

CREATE TABLE IF NOT EXISTS holidays (
    holiday_id INT AUTO_INCREMENT PRIMARY KEY,
    holiday_date DATE NOT NULL UNIQUE,
    holiday_name VARCHAR(150) NOT NULL,
    description VARCHAR(255)
);

-- ============================================================
-- 9. ATTENDANCE
-- Present, Absent, Late and On Leave
-- One record per learner, batch and date
-- ============================================================

CREATE TABLE IF NOT EXISTS attendance (
    attendance_id INT AUTO_INCREMENT PRIMARY KEY,
    learner_id INT NOT NULL,
    batch_id INT NOT NULL,
    trainer_id INT NOT NULL,
    attendance_date DATE NOT NULL,

    attendance_status ENUM(
        'PRESENT',
        'ABSENT',
        'LATE',
        'ON_LEAVE'
    ) NOT NULL,

    arrival_time TIME,
    absence_reason TEXT,
    remarks TEXT,

    marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (learner_id) REFERENCES learners(learner_id),
    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
    FOREIGN KEY (trainer_id) REFERENCES trainers(trainer_id),

    CONSTRAINT unique_learner_batch_date
        UNIQUE (learner_id, batch_id, attendance_date)
);

CREATE INDEX idx_attendance_batch_date
ON attendance(batch_id, attendance_date);

CREATE INDEX idx_attendance_learner_date
ON attendance(learner_id, attendance_date);

CREATE INDEX idx_attendance_status
ON attendance(attendance_status);

-- ============================================================
-- 10. LEAVE APPLICATIONS
-- Preserves the existing learner leave application feature
-- ============================================================

CREATE TABLE IF NOT EXISTS leave_applications (
    leave_id INT AUTO_INCREMENT PRIMARY KEY,
    learner_id INT NOT NULL,
    batch_id INT NOT NULL,

    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    leave_reason TEXT NOT NULL,

    leave_status ENUM(
        'PENDING',
        'APPROVED',
        'REJECTED',
        'CANCELLED'
    ) DEFAULT 'PENDING',

    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reviewed_by INT,
    reviewed_at DATETIME,
    reviewer_remarks TEXT,

    FOREIGN KEY (learner_id) REFERENCES learners(learner_id),
    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
    FOREIGN KEY (reviewed_by) REFERENCES users(user_id),

    CHECK (end_date >= start_date)
);

CREATE INDEX idx_leave_batch_status
ON leave_applications(batch_id, leave_status);

-- ============================================================
-- 11. OFFICIAL LEAVE PERMISSIONS
-- Records leave approvals communicated through
-- Ravi Kanth Sir or another authorized academy representative.
-- This is separate from the learner application workflow.
-- ============================================================

CREATE TABLE IF NOT EXISTS official_leave_permissions (
    permission_id INT AUTO_INCREMENT PRIMARY KEY,
    learner_id INT NOT NULL,
    batch_id INT NOT NULL,

    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    reason TEXT,

    approved_by_name VARCHAR(100) NOT NULL,
    recorded_by INT NOT NULL,
    approval_reference VARCHAR(255),

    recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (learner_id) REFERENCES learners(learner_id),
    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id),

    CHECK (end_date >= start_date)
);

-- ============================================================
-- 12. ATTENDANCE AUDIT LOGS
-- Stores every attendance correction
-- ============================================================

CREATE TABLE IF NOT EXISTS attendance_audit_logs (
    audit_id INT AUTO_INCREMENT PRIMARY KEY,
    attendance_id INT NOT NULL,
    trainer_id INT NOT NULL,

    old_status ENUM(
        'PRESENT',
        'ABSENT',
        'LATE',
        'ON_LEAVE'
    ) NOT NULL,

    new_status ENUM(
        'PRESENT',
        'ABSENT',
        'LATE',
        'ON_LEAVE'
    ) NOT NULL,

    correction_reason TEXT NOT NULL,
    corrected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (attendance_id)
        REFERENCES attendance(attendance_id),

    FOREIGN KEY (trainer_id)
        REFERENCES trainers(trainer_id)
);

-- ============================================================
-- 13. ABSENCE FOLLOW-UP
-- Tracks learners absent for more than two consecutive days
-- and records parent-contact follow-up.
-- ============================================================

CREATE TABLE IF NOT EXISTS absence_followups (
    followup_id INT AUTO_INCREMENT PRIMARY KEY,
    learner_id INT NOT NULL,
    batch_id INT NOT NULL,

    consecutive_absent_days INT NOT NULL,
    alert_date DATE NOT NULL,

    parent_contacted BOOLEAN DEFAULT FALSE,
    contacted_by INT,
    contact_date DATETIME,
    contact_remarks TEXT,

    followup_status ENUM(
        'PENDING',
        'CONTACTED',
        'RESOLVED'
    ) DEFAULT 'PENDING',

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (learner_id) REFERENCES learners(learner_id),
    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
    FOREIGN KEY (contacted_by) REFERENCES users(user_id),

    CHECK (consecutive_absent_days > 2)
);

CREATE INDEX idx_absence_followups_learner
ON absence_followups(learner_id, alert_date);

-- ============================================================
-- 14. DISCIPLINE RECORDS
-- Records punctuality and participation-related observations.
-- Does not perform automatic camera monitoring.
-- ============================================================

CREATE TABLE IF NOT EXISTS discipline_records (
    record_id INT AUTO_INCREMENT PRIMARY KEY,
    learner_id INT NOT NULL,
    batch_id INT NOT NULL,
    trainer_id INT NOT NULL,

    record_date DATE NOT NULL,

    record_type ENUM(
        'LATE_ARRIVAL',
        'LOW_PARTICIPATION',
        'CAMERA_OFF',
        'OTHER'
    ) NOT NULL,

    description TEXT,
    recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (learner_id) REFERENCES learners(learner_id),
    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
    FOREIGN KEY (trainer_id) REFERENCES trainers(trainer_id)
);

CREATE INDEX idx_discipline_batch_date
ON discipline_records(batch_id, record_date);

-- ============================================================
-- 15. SESSION DETAILS
-- Supports daily attendance monitoring by session
-- ============================================================

CREATE TABLE IF NOT EXISTS sessions (
    session_id INT AUTO_INCREMENT PRIMARY KEY,
    batch_id INT NOT NULL,
    session_date DATE NOT NULL,
    session_title VARCHAR(150),
    start_time TIME,
    end_time TIME,
    trainer_id INT NOT NULL,

    session_status ENUM(
        'SCHEDULED',
        'COMPLETED',
        'CANCELLED'
    ) DEFAULT 'SCHEDULED',

    FOREIGN KEY (batch_id) REFERENCES batches(batch_id),
    FOREIGN KEY (trainer_id) REFERENCES trainers(trainer_id)
);

CREATE INDEX idx_sessions_batch_date
ON sessions(batch_id, session_date);

-- ============================================================
-- 16. ATTENDANCE REPORTING VIEW
-- Basic attendance totals per learner and batch
-- ============================================================

CREATE OR REPLACE VIEW learner_attendance_summary AS
SELECT
    a.learner_id,
    a.batch_id,
    COUNT(*) AS total_recorded_days,

    SUM(a.attendance_status = 'PRESENT') AS present_days,
    SUM(a.attendance_status = 'ABSENT') AS absent_days,
    SUM(a.attendance_status = 'LATE') AS late_days,
    SUM(a.attendance_status = 'ON_LEAVE') AS leave_days,

    ROUND(
        (
            SUM(a.attendance_status IN ('PRESENT', 'LATE'))
            / NULLIF(
                SUM(a.attendance_status IN ('PRESENT', 'ABSENT', 'LATE')),
                0
            )
        ) * 100,
        2
    ) AS attendance_percentage

FROM attendance a
GROUP BY a.learner_id, a.batch_id;

-- ============================================================
-- 17. TRAINER BATCH LIST VIEW
-- Shows the batches assigned to each trainer
-- ============================================================

CREATE OR REPLACE VIEW trainer_assigned_batches AS
SELECT
    t.trainer_id,
    u.full_name AS trainer_name,
    p.phase_name,
    b.batch_id,
    b.batch_name,
    b.is_active AS batch_active,
    tb.is_active AS assignment_active

FROM trainer_batches tb
JOIN trainers t ON tb.trainer_id = t.trainer_id
JOIN users u ON t.user_id = u.user_id
JOIN batches b ON tb.batch_id = b.batch_id
JOIN phases p ON b.phase_id = p.phase_id;

-- ============================================================
-- 18. ADMIN ACTIVITY LOG
-- Records administrative actions across batches, trainers,
-- learners, and leave governance
-- ============================================================

CREATE TABLE IF NOT EXISTS activity_log (
    activity_id INT AUTO_INCREMENT PRIMARY KEY,
    actor_user_id INT NULL,
    message VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
        ON DELETE SET NULL
);

-- ============================================================
-- 19. PASSWORD RESET TOKENS
-- Stores SHA-256 hashes of one-time password reset tokens
-- ============================================================

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE,

    INDEX idx_reset_token_user (user_id, is_used, expires_at)
);

-- ============================================================
-- END OF DATABASE SCHEMA
-- ============================================================

-- Non-destructive migration for Learner First-Time Login & Mandatory Password Change
-- Safe for existing attendease_db data (preserves all users, learners, trainers, enrollments).

USE attendease_db;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE AFTER is_active;

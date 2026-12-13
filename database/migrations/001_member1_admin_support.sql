-- Non-destructive migration for Member 1 Admin Console integration
-- Safe for existing attendease_db data (preserves all users, batches, learners, attendance, leaves).

USE attendease_db;

ALTER TABLE batches
    ADD COLUMN IF NOT EXISTS batch_code VARCHAR(50) NULL UNIQUE AFTER batch_name,
    ADD COLUMN IF NOT EXISTS course_name VARCHAR(120) NULL AFTER batch_code;

CREATE TABLE IF NOT EXISTS activity_log (
    activity_id INT AUTO_INCREMENT PRIMARY KEY,
    actor_user_id INT NULL,
    message VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (actor_user_id) REFERENCES users(user_id)
        ON DELETE SET NULL
);

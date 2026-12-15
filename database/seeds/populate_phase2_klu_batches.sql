-- Idempotent SQL helper for populating empty Phase 2 & KLU Batch 1 (45 learners each).
-- NOTE: In this project, execution is performed transactionally via
-- backend/populate_empty_batches.py so each synthetic learner receives a uniquely
-- salted bcrypt hash for the first-login policy (must_change_password = TRUE)
-- without duplicating existing emails/enrollments or altering Phase 1 records.

USE attendease_db;

-- Verification query across all 6 target batches:
SELECT
    b.batch_id,
    p.phase_name,
    b.batch_name,
    b.batch_code,
    COUNT(lb.enrollment_id) AS active_learners
FROM batches b
INNER JOIN phases p ON p.phase_id = b.phase_id
LEFT JOIN learner_batches lb
    ON lb.batch_id = b.batch_id
   AND lb.status = 'ACTIVE'
GROUP BY b.batch_id, p.phase_name, b.batch_name, b.batch_code
ORDER BY p.phase_id ASC, b.batch_id ASC;

-- Totals verification query:
SELECT
    (SELECT COUNT(*) FROM users WHERE UPPER(role) = 'LEARNER') AS total_learner_users,
    (SELECT COUNT(*) FROM learners) AS total_learner_profiles,
    (SELECT COUNT(*) FROM learner_batches WHERE status = 'ACTIVE') AS total_active_enrollments;

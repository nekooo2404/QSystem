-- QSystem PostgreSQL Performance & RLS Diagnostics Pack (Section 3.7)
-- Run in staging/pre-production with representative data and role `qsystem_app`.

-- =============================================================================
-- 1. Top 20 cumulative slowest queries (requires shared_preload_libraries = 'pg_stat_statements')
-- =============================================================================
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

SELECT
  queryid,
  calls,
  ROUND(total_exec_time::numeric, 2) AS total_ms,
  ROUND(mean_exec_time::numeric, 2) AS avg_ms,
  rows,
  shared_blks_read,
  LEFT(query, 150) AS query
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 20;

-- =============================================================================
-- 2. Active locks, waiting transactions & connection pool pressure
-- =============================================================================
SELECT
  state,
  wait_event_type,
  wait_event,
  COUNT(*) AS sessions
FROM pg_stat_activity
WHERE datname = current_database()
GROUP BY state, wait_event_type, wait_event
ORDER BY sessions DESC;

-- =============================================================================
-- 3. RLS-Scoped EXPLAIN (ANALYZE, BUFFERS) Templates
--    Replace 'REPLACE_WITH_USER_ID' with a real EMPLOYEE / MANAGER / DIRECTOR id.
-- =============================================================================

-- 3a. My Tasks (should hit tasks_assignee_created_id_idx)
BEGIN;
SELECT set_config('app.current_user_id', 'REPLACE_WITH_USER_ID', true);
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title, status, due_date, completed_at
FROM tasks
WHERE assignee_id = 'REPLACE_WITH_USER_ID'
ORDER BY created_at DESC, id DESC
LIMIT 25;
ROLLBACK;

-- 3b. Open / Overdue Tasks (should hit tasks_open_due_date_idx partial index)
BEGIN;
SELECT set_config('app.current_user_id', 'REPLACE_WITH_USER_ID', true);
EXPLAIN (ANALYZE, BUFFERS)
SELECT COUNT(*)
FROM tasks
WHERE status <> 'Hoàn thành' AND due_date < to_char(CURRENT_DATE, 'YYYY-MM-DD');
ROLLBACK;

-- 3c. Messenger Conversation Messages (should hit social_messages_conv_created_id_idx)
BEGIN;
SELECT set_config('app.current_user_id', 'REPLACE_WITH_USER_ID', true);
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, sender_id, content, created_at
FROM social_messages
WHERE conversation_id = 'REPLACE_WITH_CONV_ID'
ORDER BY created_at DESC, id DESC
LIMIT 50;
ROLLBACK;

-- 3d. Notification Worker PENDING poll (should hit notifications_pending_worker_idx)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, channel, recipient, attempts
FROM notifications
WHERE status = 'PENDING'
  AND attempts < 3
  AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
  AND (locked_until IS NULL OR locked_until < NOW())
ORDER BY created_at ASC
LIMIT 20;

-- =============================================================================
-- 4. Index Usage Audit (detect unused or bloated indexes before adding more)
-- =============================================================================
SELECT
  schemaname,
  relname AS table_name,
  indexrelname AS index_name,
  idx_scan,
  pg_size_pretty(pg_relation_size(indexrelid)) AS index_size
FROM pg_stat_user_indexes
ORDER BY idx_scan ASC, pg_relation_size(indexrelid) DESC
LIMIT 30;

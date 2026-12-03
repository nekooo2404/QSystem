-- Additive: existing projects retain their tasks and start with an empty plan.
ALTER TABLE projects ADD COLUMN methodology TEXT NOT NULL DEFAULT 'WATERFALL',
  ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN milestones JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN budget_vnd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD CONSTRAINT projects_budget_nonnegative CHECK (budget_vnd >= 0);
ALTER TABLE tasks ADD COLUMN start_date TEXT, ADD COLUMN estimated_hours DOUBLE PRECISION;
ALTER TABLE tasks ADD CONSTRAINT tasks_estimate_positive CHECK (estimated_hours IS NULL OR estimated_hours > 0);
ALTER TABLE purchase_requests ADD COLUMN project_id TEXT;
ALTER TABLE cash_vouchers ADD COLUMN project_id TEXT, ADD COLUMN task_id TEXT;
ALTER TABLE hrm_performance_goals ADD COLUMN source_project_id TEXT;
CREATE INDEX purchase_requests_project_idx ON purchase_requests(project_id);
CREATE INDEX cash_vouchers_project_idx ON cash_vouchers(project_id);

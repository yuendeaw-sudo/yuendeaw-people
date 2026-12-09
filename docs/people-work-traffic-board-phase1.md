# People Work — PM Traffic Board (Phase 1)
Status: implementation specification; not deployed.
Date: 2026-12-04

## Goal
Give project managers a single view of assigned work, team capacity, deadlines and scheduling conflicts across YuenDeaw. The board is a planning aid, not a staff ranking or automatic performance verdict.

## First release
- Day / week views, grouped by employee, with assigned tasks, estimated effort, due dates, and status.
- Filters: team, project, assignee, status, date range.
- Unassigned work lane and overdue / blocked tasks.
- PM can allocate and reschedule tasks within permitted projects; every change is logged.
- Show capacity as planned hours against available working hours. Account for approved leave, holidays, and WFH scheduling without interpreting WFH as absence.
- Warnings for over-allocation, deadline conflicts, blocked tasks and tasks with no update for 24 hours; warnings are not misconduct flags.
- Each task has project, title, assignee(s), priority, estimate, start/due dates, status, dependencies, origin system, external ID, and audit history.
- Statuses: backlog, ready, in_progress, review, revision, approved, done, blocked. Define allowed transitions before implementation.
- Preserve employee UUIDs from public.employees. Separate task evidence from confidential performance review, compensation and HR notes.

## Data model proposal (migration pending review)
- work_projects: id, name, owner_employee_id, status, start_date, due_date, source_system, external_id.
- work_tasks: id, project_id, title, description, status, priority, estimate_minutes, start_at, due_at, created_by, source_system, external_id, created_at, updated_at.
- work_task_assignments: task_id, employee_id, allocation_minutes, role.
- work_task_events: id, task_id, actor_employee_id, event_type, old_value, new_value, created_at.
- work_task_dependencies: task_id, depends_on_task_id.
- work_capacity_overrides: employee_id, date, available_minutes, reason.
- Enforce foreign keys, unique source IDs, indexes, and row-level security before use.

## Access
- Owner: all project and allocation views.
- PM/Manager: view assigned teams/projects, create and allocate within scope.
- Employee: own assignments and relevant project tasks; no confidential evaluations.
- Restrict write operations server-side and with RLS; never rely on hidden UI alone.

## Integration boundaries
- People owns work assignments and capacity calculations.
- Communeed booking and STANd show data: read-only connectors later, after contract and permission review.
- Do not edit or reuse Communeed Post Room at this stage.

## Acceptance criteria
1. PM can see all work allocated to permitted team members in weekly view.
2. Leave reduces available capacity; WFH does not.
3. Two tasks exceeding available time trigger a warning without blocking manual allocation.
4. Every assignment/date/status change has an attributable audit event.
5. Employee cannot access other teams' private work or review drafts.
6. No live data, migrations or production releases until verified against current schema and policies.

## Implementation order
1. Inspect current migrations, authentication helpers, and app routes.
2. Draft additive SQL migration with RLS and test cases.
3. Build Traffic Board using test fixtures and accessible mobile layout.
4. Wire CRUD endpoints and audit logs.
5. Test permission matrix, capacity logic, and build on preview.
6. Request review before merge and production migration.

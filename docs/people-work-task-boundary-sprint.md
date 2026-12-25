# Work task boundary — draft sprint (2026-12-06)
**Not applied to any hosted database; not connected to UI.** The draft lives outside the migration directory deliberately. CI uses a disposable PostgreSQL 17 service and synthetic identity fixtures only. This does not prove compatibility with the full People/Supabase schema, JWT gateway, existing grants, or real role runtime.

## Sprint acceptance (defined before implementation)
- A trusted, explicitly enrolled Work identity may create an own task in a permitted project; PM can create unassigned tasks, assign project members and reschedule them only in scope.
- Employees may advance assigned tasks to review, never approve/complete on their own; manager approval required. Disabled identities and cross-project actions fail closed.
- Assignment and status/date changes write attributable audit events in the same transaction. No authenticated direct table writes or self-enrollment; no anonymous access.
- CI SQL assertions against a disposable PostgreSQL instance; hosted QA role tests and UI still required.

## Decisions and limits
Work enrollment is separate from the legacy app_users.is_owner flag and permission helpers because their trust boundaries have not yet been verified. Only a trusted admin may provision Work principals, project memberships and projects; no public enrollment RPC. Verify grant provenance, active-employee linkage, revocation, and administrative workflow before use. The SQL assumes UUID employee/user IDs and an active status value, confirmed from catalog column types and current app query; real policies and triggers remain to be validated.
This draft supports multiple assignments, initial assignment/upsert/unassignment, self-edit before work starts, date scheduling and explicit status transitions. It does not yet implement general manager task editing/deletion, dependencies, per-day effort, work logs, project administration UI, or capacity calculation. No employee records copied into the test fixture.

## Release gates
Hosted QA must be isolated, schema-equivalent and proven not to point at production. The Supabase branch creation requires separate cost confirmation; migration history is empty, so merely creating a branch does not establish schema parity. Before applying, reconcile baseline schema without employee data; check existing legacy identity/leave authorization with negative tests; inspect default grants and function owners. Run authenticated role tests through actual Supabase JWT/API and the app with test users only. Do not widen current owner-only Traffic Board access, merge, or apply the draft to production before acceptance.

## Follow-on slice acceptance
- A self-created, sole own-assignment task in backlog/ready can be edited, synchronizing its estimate and allocation atomically; invalid dates roll back; no editing PM-created or multi-assignee tasks.
- A scoped manager may remove an assignment; removing the last assignment returns a task to the unassigned queue and immediately revokes former assignee read access. Each removal is audited; approved/done allocation is frozen. Employee cannot remove assignments. These are conservative lifecycle choices for the draft, pending product/runtime review.

Self-edit permission is one-way: PM assignment/reschedule/unassignment or departure from backlog/ready permanently freezes employee detail edits. This prevents a sole assignee from overwriting a PM-controlled schedule after the PM takes over.

# People Work — operation-specific form integration sprint (draft)

Acceptance before implementation:
- Build form options only from a validated project snapshot; unavailable is not an empty authorized project.
- Assign uses active scoped roster; plan uses current assignments (including inactive assignments for cleanup); unassign requires no planned days. Closed work blocks allocations and reporting.
- Self edit/plan mirror SQL ownership, state and sole assignment; report requires own current assignment and eligible status. SQL remains the final authority.
- Bangkok wall-clock dates and existing daily totals prefill; never expose other employees' reported rows to the form.
- Regression, targeted lint, typecheck, build, readback. Hosted QA/role/browser are separate gates. No live route or migration.

Design: daily form sets total minutes rather than an increment; existing assigned/plan/reported minutes prefill when selecting the task, employee and date. Rescheduling matches current SQL (including closed tasks); timestamps display minute precision, as supported by existing RPC. UI options may become stale; the backend must recheck and refresh after writes.

# Work command and form sprint — draft, not mounted
Acceptance defined before implementation:
- All eight existing Work mutation RPCs have a typed operation-to-argument mapping; no actor/role/service credentials in arguments.
- Strict UUID, integer minutes, date/time, and title validation; explicit Bangkok wall time; no invalid dates or inverted range.
- Employee UI does not offer PM assignment, removal, reschedule, approval/revision/completion. SQL remains authoritative for every operation and current membership/status.
- Responsive labeled form offers create, edit, status, allocation, removal, schedule, day plan and reported time according to mode. Single in-flight submit; explicit replacement/zero behavior; no automatic retry of ambiguous results.
- Tests cover command mapping, malformed inputs, role boundary, safe failure messages and static HTML. Targeted lint, typecheck, build required.
- No mounted live UI, real data adapter, hosted migration or production writes until hosted QA and identity gate. Options and authenticated execution callback are required from a future trusted integration; static rendering is not browser acceptance.
- Known follow-up: task-specific valid status transitions, scoped employee options and current-value prefill, readback/revalidation after successful writes, actual user-session server actions, browser/runtime tests. Do not claim end-to-end readiness.

Follow-up review hardening: task-specific allowed operations and employee choices supplied by trusted adapter; edit/schedule inputs prefill existing values, valid next statuses are filtered by SQL transition graph, and every dispatched attempt requires a fresh snapshot before another write. These are UX safeguards, not authorization. Browser and actual server integration remain unverified.

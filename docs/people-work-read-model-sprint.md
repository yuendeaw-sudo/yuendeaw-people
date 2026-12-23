# Scoped Work read model and overview — isolated implementation
Acceptance defined before implementation:
- Accept a complete authorized snapshot only; unavailable input must not appear as zero.
- Employee model permits own assignment and own reported time only; manager model is scoped to managed projects and supplied employee IDs. Reject cross-scope rows, duplicate rows, invalid dates/minutes, missing joins, and incomplete source flag.
- Aggregate only selected Bangkok week planned and reported minutes; all plan dates required for remainder. Manager-visible historical time retained. Due date calculated in Bangkok, stale means >=24h, closed tasks excluded from active queue/warnings. Closed historical plans remain in workload; unplanned remainder is not active backlog.
- Read-only overview has explicit unavailable/empty states, manager-only queue, accessible native task details, mobile-friendly stacking and distinct estimate/plan/reported labels; test rendered HTML, lint, typecheck and build.
- No live database query, fake data in live app, role expansion, mutation, migration or production release. The caller must enforce actual RLS and snapshot completeness; this adapter is defense in depth, not authorization. Scoped totals must not be represented as company-wide hours.
- Deferred: actual server loader, filter interactions, task edit forms, personal capacity, mobile/desktop browser and hosted JWT/RLS tests. Test fixtures only exist in tests.

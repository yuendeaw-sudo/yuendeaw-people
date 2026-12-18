# People Work — scoped weekly capacity (draft)

Acceptance:
- Date-specific explicit schedule; no inferred working days/hours. Table has no authenticated grants and RLS enabled. No live seed or provisioning.
- Scoped SQL returns only net minutes after approved leave, never leave type/reason/evidence or raw schedule. PM current members only; historical-only or disabled availability is unknown. Employee self only; cross-project/anon/disabled denied.
- Full-day and half-day single requests, WFH/event/onsite, pending requests, ambiguous multi-day fractions and missing schedule tested in disposable PostgreSQL.
- Server decoder verifies actor/project/week and exact seven-day roster set, applies published company closures without subtracting leave twice. Unknown year remains unknown; denied composite read clears workspace. Both scoped reads must run in a single stable invoker SQL statement, and actor/project/mode must agree.
- Hosted schema, trusted schedule import, database permissions, performance and role/browser runtime remain separate gates.

Design: legacy approved multi-day totals are only allocated when every calendar day is explicitly covered by the recorded total; ambiguous dates remain unknown. Existing holiday calendar is the source of published closures; 2026 is not silently filled. Scope limit 2,000 roster entries per capacity read. This is a draft SQL and unmounted server adapter, not a migration on production.

Review follow-up: separate reads could combine a stale manager snapshot with a later employee capacity result if the roster happened to be identical. The composite stable RPC removes that inter-statement gap; role and scope are revalidated in the decoder. Concurrent role-revocation behavior still requires hosted QA.

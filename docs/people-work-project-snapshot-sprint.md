# Scoped atomic project snapshot — draft sprint

Acceptance (defined before implementation):
- One SQL statement using the authenticated invoker and existing RLS; derive actor and manager mode on the database, not from client input.
- Select exactly one authorized project; distinguish denied/oversize (null) from verified empty arrays. Include all dated plans, assignments and historical permitted reported entries, without pagination races or silent truncation.
- Employee sees only own assignment/time and own membership; PM only the selected managed project; disabled/anonymous denied. No HR names, leave details, user IDs, secrets or audit payloads.
- Bound serialized rows to 20,000 combined; fail closed above bound. This is an interim response-size guard, not a performance guarantee (query still scans authorized rows).
- Verify in disposable PostgreSQL fixture; no hosted invocation or migration. Follow-up: typed server adapter, scoped minimal directory/eligibility, personal schedule source, form options and runtime acceptance. This single-project slice intentionally does not claim company-wide capacity or combined PM/employee portfolio.

Adapter acceptance: verified auth and independently resolved actor, exact project match, strict snapshot parsing and orphan/scope checks, preserve unknown capacity (never 40h fallback), historical reported people distinct from current member choices, no route mount or hosted calls. Tests cover ready-empty versus unavailable, weekly and all-date plan totals, historical records and malformed/foreign data. Directory and actual form options remain follow-up.

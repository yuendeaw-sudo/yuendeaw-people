# People Work — composed weekly workspace (draft)
Acceptance:
- Build a minimal view from authorized snapshot + optional verified weekly capacity; reject cross-scope/malformed inputs and unknown capacity remains unknown.
- Weekly cells contain only explicitly planned dates. Reported time remains separate and filters do not change aggregate capacity or planned hours.
- Show unassigned work, status/assignee filters, desktop table, mobile expandable cards, and command form from the same scoped model.
- After command, form stays locked until a fresh server snapshot; failed reload clears the prior view. No automatic mutation retries.
- Regression and static markup, lint/typecheck/build, readback. Browser and hosted role runtime remain separate acceptance.

This is an unmounted composition, not a live route. No Supabase schema or data is modified. Capacity input must be supplied by an independently verified scoped server reader; no assumed 40h. Project-only load is not company-wide total. The form expansion limit (100k task × roster) rejects rather than truncates; actual performance remains to be measured. Project/team navigation, priority/dependencies, audit drawer and hosted acceptance remain pending.

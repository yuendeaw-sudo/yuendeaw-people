# People Work initial migration release candidate (not release approval)

Acceptance: the ten previously tested Work draft SQL bodies are preserved in order in `supabase/migrations/0023_people_work_initial.sql`, under one transaction after 0022; no seed or automatic enrollment; independent full-HR QA applies the tracked chain exactly once, checks equivalence with standalone draft fixtures, and exercises actual Auth/PostgREST scoped roles and existing HR behavior. Any failure blocks release.

Local QA is not hosted acceptance. Before any hosted application, verify an explicitly authorized isolated QA project, synthetic-only data, no production credentials or fallback, and a reviewed migration history and schema inventory. Use the tracked SQL only; do not also apply the drafts. Verify the migration and schema readback, then run actual Employee/PM/Owner browser and direct API denial cases on both viewport sizes. Keep the Work preview gate closed for hosted/production until isolation and release criteria are met. The initial Work owner must be explicitly enrolled by a trusted administrator in an isolated synthetic fixture; no production enrollment is authorized.

No production database access, release flag change, merge or deployment is authorized by this file.

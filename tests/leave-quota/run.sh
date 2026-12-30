#!/usr/bin/env bash
# DATA-18 leave quota guard: disposable synthetic PostgreSQL ONLY.
# Usage: PSQL="psql -h 127.0.0.1 -U postgres -d leave_test" tests/leave-quota/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PSQL:?set PSQL to a psql command for a throwaway database}"
q() { $PSQL -v ON_ERROR_STOP=1 -q "$@"; }

q < tests/leave-quota/supabase-stub.sql
for f in 0001_init 0002_rls 0003_seed 0024_security_owner_flag_leave_guard 0031_leave_quota_guard; do
  q < "supabase/migrations/$f.sql" 2>/dev/null
done
q < supabase/migrations/0031_leave_quota_guard.sql 2>/dev/null   # idempotent: second run is fine
# print every check even when one fails, so the CI log shows which one
guard_rc=0
q -o /dev/null < tests/leave-quota/guard.sql || guard_rc=$?
echo "select n, case when ok then 'PASS' else 'FAIL' end, label, coalesce(detail, '') from t.results order by n" | $PSQL -tA -F " | "
[ "$guard_rc" = 0 ] || exit "$guard_rc"

# Two requests at the same time (two tabs): quota 3, each asks for 2 days.
as6="select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',false), set_config('request.jwt.claim.role','authenticated',false); set role authenticated;"
first="$as6 begin; insert into public.leave_requests(employee_id, leave_type_id, start_date, end_date, total_days, reason) values ('20000000-0000-0000-0000-000000000006', t.lt('personal'), '2027-06-07', '2027-06-08', 2, 'fixture tab 1'); select pg_sleep(3); commit;"
second="$as6 insert into public.leave_requests(employee_id, leave_type_id, start_date, end_date, total_days, reason) values ('20000000-0000-0000-0000-000000000006', t.lt('personal'), '2027-06-09', '2027-06-10', 2, 'fixture tab 2');"
echo "$first" | q -o /dev/null &
pid=$!
sleep 1
if out=$(echo "$second" | q -o /dev/null 2>&1); then second_ok=1; else second_ok=0; fi
wait "$pid"
rows=$(echo "select count(*) from public.leave_requests where employee_id = '20000000-0000-0000-0000-000000000006'" | $PSQL -tA)
if [ "$second_ok" = 0 ] && [ "$rows" = 1 ] && grep -q "คงเหลือไม่พอ" <<<"$out"; then
  echo "PASS two requests at the same time: only the first is saved"
else
  echo "FAIL two requests at the same time: second_ok=$second_ok rows=$rows $out"; exit 1
fi
echo "leave quota guard: all checks passed"

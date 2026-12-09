# Browser fixture sprint — acceptance before ref update

- Run actual Chromium interactions at 1280px and 390px against isolated Next development server containing only Work components, synthetic fixture records, and repository design tokens.
- No live routes or database, no real account, no Supabase credentials; test app only created inside disposable GitHub runner.
- Assert create flow, navigation lock until reload, retained valid status filter, weekly navigation, no viewport overflow, mobile/desktop layout, employee-only options and redaction after denied refresh.
- A denied refresh must also hide previous directory/project names, not just the workspace. Force a new full-page read rather than reuse stale props.
- Browser test is synthetic UX QA only. Hosted real role/runtime and production release remain blocked.

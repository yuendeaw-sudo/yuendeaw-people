# PM Traffic Board — Weekly UI Specification v1.1
Decision confirmed: weekly view is the default. Prioritize scanability.
Date: 2026-12-04

## Desktop layout
1. Sticky header: Traffic Board, current Mon–Sun date range, previous/next week, Today, team/project filters, Add Task.
2. Compact summary strip: active tasks, due soon, overloaded people, unassigned tasks. Click to filter.
3. Main matrix: fixed left employee column; days Mon–Sun across; compact task blocks in cells. Each employee row shows weekly assigned/available hours, load ratio and warning state.
4. Task blocks: short title, project abbreviation, estimated hours, status marker; hover/click opens side drawer with assignee, deadline, dependencies, change history.
5. Unassigned work queue and alerts in collapsible right rail (or below matrix at narrower widths).
6. Avoid visual noise: no rainbow status colors, use restrained neutrals and only amber/red for actionable warnings; tooltips for truncated titles.
7. Sorting: overloaded first / team / alphabetical. Preserve filter and view state while navigating weeks.

## Mobile
- Weekly date navigator and summary strip at top.
- Employee cards with weekly workload and expandable day/task sections; no forced horizontal scrolling.
- Accessible touch targets and clear text warnings, not color-only indicators.

## Capacity logic
- Planned minutes divided by available minutes for the selected week; never divide by zero.
- Approved leave and holidays reduce available minutes; WFH does not.
- Show hours as estimates, not measures of employee worth.
- Warn on over-capacity and overlapping assignments; don't prevent PM override.
- Show unscheduled tasks separately from calendar blocks.

## UX acceptance checks
- PM identifies overloaded employees and tasks due soon without opening individual tasks.
- PM can filter by team and navigate weeks in at most one interaction each.
- Each task has one clear detail action; assignment changes are audited.
- Empty/loading/error states and long names work on mobile and desktop.
- Use sample data until RLS, migration and live data contracts are verified.

## Boundaries
No changes to Communeed Post Room. No production migration/deploy before tests and review.

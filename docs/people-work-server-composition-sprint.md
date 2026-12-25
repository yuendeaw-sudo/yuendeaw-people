# Draft workspace server composition — acceptance

Before updating ref:
- Resolve project and week only after authenticated directory read. Never load a denied/empty/unavailable project.
- Only return ready workspace when actor/project/week/mode match; discard directory if the selected workspace fails or mismatches.
- Use cookie-session read helpers; no service credential, route mount, server action exposure, database changes or hosted invocation.
- Keep valid task filters on refresh; clear employee selection if absent from newly scoped roster and clear all filters when data is denied. Native week navigation still resets filters; do not place employee identifiers in URLs.
- Regression tests verify denied/empty lookup suppression and mismatched workspace redaction. Browser and hosted QA remain outstanding.

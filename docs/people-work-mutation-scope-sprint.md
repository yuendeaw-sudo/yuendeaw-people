# Work workspace mutation scope and navigation safety — acceptance

Before ref update, acceptance criteria:
- An authenticated workspace mutation must compare expected actor, project and mode with freshly verified session and per-project authority; mismatch rejects before RPC. Expected scope is a restriction, not an authorization grant. SQL remains authoritative.
- While a command outcome has not been reconciled by a fresh workspace read, block project/week controls and duplicate workspace commands. Browser unload warning is best effort only; it cannot guarantee delivery.
- A failed or denied refresh clears the previous workspace, releases navigation lock, and must not claim success.
- Add regression assertions for actor/project/mode mismatch, create and task paths. Existing static navigation checks must remain green.
- No mounted live route, no schema install, no production release. Browser interaction and hosted role/runtime acceptance remain separate mandatory gates.

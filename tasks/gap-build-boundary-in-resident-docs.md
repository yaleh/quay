---
id: gap-build-boundary-in-resident-docs
title: Build/test boundary in CLAUDE.md and AGENTS.md (the principle was
  restated four times)
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
On 2026-12-06 12:40-12:46 the user restated four times: a complete build must not run inside any automatic test, fan-in, or CI; build runs only as a real build step producing artifacts, and tests consume artifacts. The rule is implemented in gap-default-suite-excludes-real-builds (done, 8b1cb76f4), but it is absent from the always-injected CLAUDE.md and the Codex-facing AGENTS.md, so new turns rediscovered it and required repeated correction. Put the durable boundary in both resident docs; keep details in the task sources.

## Plan
- CLAUDE.md: after the scripts/test.sh bullet, add one durable discipline (about 3 lines): a complete build runs only as a real build step producing artifacts; do not run build verification inside fan-in/CI/test processes (nested builds included); scripts/test.sh consumes prebuilt dist and fails with PREBUILT_DIST_MISSING (exit 3) when absent; point to tasks/gap-default-suite-excludes-real-builds.md and tasks/gap-build-stage-memory-scope-contract.md.
- AGENTS.md: add a 3-line "## Build/test boundary" section before "## Concurrent-work protection"; state the principle only, no commands or task-body copies. Keep non-empty lines <= 120 (currently 71).
- Do not copy lists, command blocks, or task AC/DoD; do not add a second build mechanism.
- Verify: node --experimental-strip-types scripts/agents-claude-drift-check.ts exits 0; check non-empty line budget; scripts/test.sh --for-task gap-build-boundary-in-resident-docs is green.

## AC
- [ ] CLAUDE.md carries the durable build-boundary entry and the two task pointers, without copying task bodies or adding command blocks.
- [ ] AGENTS.md carries a Build/test boundary section of at most 3 lines and stays within 120 non-empty lines; agents-claude-drift-check.ts exits 0.
- [ ] Both files state: build only as a real build step; no build verification inside fan-in/CI/tests; tests consume prebuilt dist.
- [ ] scripts/test.sh --for-task gap-build-boundary-in-resident-docs passes; the change lands in develop via fan-in.
- [ ] Evidence includes the drift-check output and the relevant line numbers in both files.

## DoD
A fresh session can read the build boundary from the resident docs without looking up a task; both docs and the drift check agree; the change lands.

## Touches
- CLAUDE.md
- AGENTS.md
- tasks/gap-build-boundary-in-resident-docs.md

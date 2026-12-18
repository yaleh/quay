---
id: gap-quay-semantic-warmup-continuous-drain
title: Add resumable continuous warmup drain for all dirty sections in one workspace
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-task-semantic-maintenance-routine
---
## Proposal

The existing `task-semantic` quality routine correctly scans all tasks and processes a bounded number of dirty sections, but periodic routine scheduling is not a cold-start drain: the routine interval floor is 60 minutes and its default work slice is 12 sections. Add an explicit, persistent workspace warmup run that repeatedly drains the frozen initial set of all eligible dirty sections without waiting for the next routine interval. Use the benchmark-supported batch size 10 as the initial default, preserve individual section identities/validation/cache objects, and expose progress and resumability. No window, billing, user, tenant or budget behavior is introduced.

<!-- dedup-ref --> Related completed task `gap-quay-task-semantic-maintenance-routine` supplies the single-round scan, fair backlog, section lock and checkpoint primitives; this task adds the operator-controlled continuous run lifecycle and batch execution, a separate mechanism from periodic routine scheduling.

## Plan

Add `semantic warmup plan|start|status|pause|resume|cancel` for one workspace. `plan` is model-free and freezes a full task snapshot, reports eligible/hit/miss/deferred and namespace. `start` persists a runId/snapshot and immediately loops bounded rounds until the initial snapshot's eligible sections are complete or explicitly failed/deferred/cancelled; each round retains the 10-minute wall cap and restarts immediately instead of waiting for interval. Batch up to 10 sections per Claude call, with prompt/token limits, max concurrency from the run declaration, 120-second per-call timeout, strict per-item ID/schema checks, and write-through object/index after each validated item. Retry only failed items as single-section requests, once per attempt policy; persist attempt-start before spawn and attempt-end after response. Order the frozen backlog by task `updatedAt` newest-first, then stable key, while preserving the durable cursor/firstDirtyAt aging order for remaining work; new edits after the frozen snapshot form a subsequent drain, not a silent mutation of this run. Pause/resume/cancel are idempotent and never remove completed cache objects.

## Acceptance Criteria

- [x] `node --test plugin/test/semantic-warmup-drain.test.mjs` proves start captures a frozen full-workspace target, continuously launches the next bounded round without interval sleep, stops only at a named terminal condition, and `status` reports snapshot, completed/total, dirty, failed, deferred, calls and usage states.
- [x] `node --test plugin/test/semantic-warmup-batching.test.mjs` proves 10 requested sections are sent in one request, each response item is matched and validated independently, successful items are atomically cached immediately, malformed/missing items alone are retried singly, and cache namespace binds served model and contract versions.
- [x] `node --test plugin/test/semantic-warmup-priority-resume.test.mjs` proves recent task updates are processed first within the frozen snapshot, interruption/resume skips completed objects, cursor/aging guarantees every remaining old section is eventually attempted, and edits after snapshot do not rewrite the run's frozen inputs.
- [x] `node --test plugin/test/semantic-warmup-lifecycle.test.mjs` proves pause/resume/cancel idempotency; running sections finish or record an interrupted attempt, completed cache objects remain reusable, and a cancelled run cannot be resumed under its old runId.
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts semantic warmup start --root . --batch-size 10 --max-concurrency 8 --json` returns a persistent runId immediately; `semantic warmup status <runId>` observes continued progress across multiple rounds without waiting for the configured periodic interval.

## DoD

A real single workspace has run continuous warmup from a frozen snapshot through the existing Quay Claude launcher, with 10-section batching, strict per-section write-through cache, persisted attempts and resume evidence; a partial or failed run remains explicitly incomplete and does not claim full semantic coverage.

Real-run evidence (2026-12-18, bundle `.quay/ac-warmup-evidence.md` + `.quay/ac-warmup-evidence.d/`): two native-provider workspaces (3 tasks × 4 sections) drained through the workspace's own `meta-driver` launcher role. The post-fix run finished 12/12 in 2 calls — one 10-section batch + one 2-section batch — with 0 single retries, 0 failures, usage turns=2 durationMs=19524 costUsd=0.1925; its journal holds 12 attempt-start + 12 attempt-end records alongside 12 objects and 12 index entries. The literal AC5 command at `--root .` (3582 tasks / 12294 eligible) returned a runId in 11.6 s while the run was still `running`; `status` then read 0/12294 and later 10/12294, and the run was cancelled on purpose — it reports `coverage.complete=false` with named reasons and never claims full coverage. A subsequent `plan` on that workspace reads hit=80 (the cancelled run's objects) / eligible=12214, i.e. completed objects remain reusable. Resume evidence: the replay tests exercise pause→resume and crash→resume with zero re-calls, and the first real run's journal shows the same attempt ledger a resume reads.

- L_D archguard: packageCycles=0 maxScc=1
  (archguard package-scope cycle reading over this worktree's typescript scope — 7791 entities, the new
  `packages/quay/src/cli/semantic-warmup.ts` indexed, 2026-12-18; the change adds no dependency cycle. The
  new module only adds edges of the existing allowed directions: product→`core/plugin-root` and
  product→`semantic/*`, plus plugin→product for the drain runner, the same direction the routine already
  used. The shared dirty scan was EXTRACTED (`scanDirtySections`) rather than copied, so there is one
  definition of 「which sections are dirty」, not two.)

## Touches

- packages/quay/src/semantic/task-semantic-service.ts
- packages/quay/src/semantic/semantic-store.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- packages/quay/src/cli/semantic-warmup.ts (new)
- packages/quay/src/cli/help.ts
- packages/quay/bin/quay.ts
- packages/quay/src/mcp-handlers.ts
- delivery-manifest.json
- docs/carrier-registry.json
- packages/quay/test/cli.test.mjs
- plugin/test/semantic-warmup-drain.test.mjs (new)
- plugin/test/semantic-warmup-batching.test.mjs (new)
- plugin/test/semantic-warmup-priority-resume.test.mjs (new)
- plugin/test/semantic-warmup-lifecycle.test.mjs (new)
- tasks/gap-quay-semantic-warmup-continuous-drain.md

## Blocker

**2026-12-18T02:55:56.756Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 未登记的载体 / unregistered carriers (code has a carrier name that docs/carrier-registry.json does not declare — add an entry): [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/carrier-registry-completeness.test.mjs,plugin/test/carrier-registry-completeness.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：ffc94a5a-bfce-4ca2-aad7-008ca7174620

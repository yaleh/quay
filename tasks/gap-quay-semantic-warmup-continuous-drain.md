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

- [ ] `node --test plugin/test/semantic-warmup-drain.test.mjs` proves start captures a frozen full-workspace target, continuously launches the next bounded round without interval sleep, stops only at a named terminal condition, and `status` reports snapshot, completed/total, dirty, failed, deferred, calls and usage states.
- [ ] `node --test plugin/test/semantic-warmup-batching.test.mjs` proves 10 requested sections are sent in one request, each response item is matched and validated independently, successful items are atomically cached immediately, malformed/missing items alone are retried singly, and cache namespace binds served model and contract versions.
- [ ] `node --test plugin/test/semantic-warmup-priority-resume.test.mjs` proves recent task updates are processed first within the frozen snapshot, interruption/resume skips completed objects, cursor/aging guarantees every remaining old section is eventually attempted, and edits after snapshot do not rewrite the run's frozen inputs.
- [ ] `node --test plugin/test/semantic-warmup-lifecycle.test.mjs` proves pause/resume/cancel idempotency; running sections finish or record an interrupted attempt, completed cache objects remain reusable, and a cancelled run cannot be resumed under its old runId.
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts semantic warmup start --root . --batch-size 10 --max-concurrency 8 --json` returns a persistent runId immediately; `semantic warmup status <runId>` observes continued progress across multiple rounds without waiting for the configured periodic interval.

## DoD

A real single workspace has run continuous warmup from a frozen snapshot through the existing Quay Claude launcher, with 10-section batching, strict per-section write-through cache, persisted attempts and resume evidence; a partial or failed run remains explicitly incomplete and does not claim full semantic coverage.

## Touches

- packages/quay/src/semantic/task-semantic-service.ts
- packages/quay/src/semantic/semantic-store.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- packages/quay/src/cli/semantic-warmup.ts (new)
- packages/quay/src/cli/help.ts
- packages/quay/bin/quay.ts
- packages/quay/src/mcp-handlers.ts
- plugin/test/semantic-warmup-drain.test.mjs (new)
- plugin/test/semantic-warmup-batching.test.mjs (new)
- plugin/test/semantic-warmup-priority-resume.test.mjs (new)
- plugin/test/semantic-warmup-lifecycle.test.mjs (new)
- tasks/gap-quay-semantic-warmup-continuous-drain.md
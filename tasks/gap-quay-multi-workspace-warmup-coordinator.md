---
id: gap-quay-multi-workspace-warmup-coordinator
title: Coordinate semantic warmup fairly across multiple Quay workspaces
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-quay-semantic-warmup-continuous-drain
---
## Proposal

A workspace-local warmup cap cannot safely be multiplied across several active Quay workspaces: four projects each configured for concurrency 16 could launch 64 Claude subprocesses. Add a host-level coordinator that accepts an explicit set of workspace roots, keeps each project's snapshot/backlog/cache/run carrier inside that workspace, but enforces one shared maximum of 16 in-flight model calls across the coordinated run. Start with a per-workspace ceiling of 8 and dynamically lend unused global slots; use fair workspace rotation so a large cold project cannot starve smaller projects. No billing, user/tenant identity, cost policy or budget ledger is introduced.

<!-- dedup-ref --> `gap-routine-driver-consistency` reports whether configured routines have an enabled owner per workspace; it is read-only and does not schedule work. This task executes a bounded multi-workspace semantic warmup and persists project-local section results, so it is a different mechanism.

## Plan

Add `semantic warmup projects plan|start|status|pause|resume|cancel` over a caller-provided workspace manifest. Canonicalize/validate roots, reject duplicate realpaths and unreadable task stores before starting, resolve each workspace's own Quay config and Claude role/model, and preserve workspace cache namespaces. The coordinator owns one host-level run manifest and global semaphore; workspace-local manifests remain authoritative for their extraction attempts. Schedule eligible work round-robin across workspaces, at most 8 concurrent calls for a workspace and 16 globally; unused slots can be borrowed up to the global cap. A failed or cancelled workspace is isolated and named; other workspaces continue. Coordinator restart reconstructs progress from its manifest plus each workspace's persisted warmup run, never replays completed sections, and cannot silently retarget a symlinked root.

## Acceptance Criteria

- [ ] `node --test plugin/test/semantic-warmup-multi-workspace.test.mjs` proves a manifest with at least three fixture workspaces is canonicalized, duplicate realpath roots are refused, unreadable/malformed workspaces get independent not-evaluated rows, and valid workspaces proceed without cross-root task/cache writes.
- [ ] `node --test plugin/test/semantic-warmup-global-concurrency.test.mjs` drives delayed fake Claude calls and proves in-flight calls never exceed the host-wide cap 16, a single workspace never exceeds 8, idle workspace slots can be lent, and round-robin fairness bounds each active workspace's wait while another project continuously has work.
- [ ] `node --test plugin/test/semantic-warmup-coordinator-resume.test.mjs` interrupts after completed batches in two workspaces, restarts the coordinator, and proves completed section calls are 0 on resume, each workspace retains its own model/namespace/cache, and failure/cancel in one workspace does not corrupt another's run.
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts semantic warmup projects plan --manifest <fixture> --json` reports each workspace's task/section snapshot, cache coverage, requested/effective concurrency, and aggregate global slot plan without spawning Claude.
- [ ] A real coordinated run over at least two configured Quay workspaces records host-wide peak in-flight <=16, per-workspace peak <=8, workspace-specific snapshots and caches, and a final summary naming complete/incomplete/failed projects; no report is marked complete for a workspace with unresolved eligible sections.

## DoD

One coordinator has cold-started at least two real Quay workspaces using their configured launcher profiles, with fair scheduling under a shared concurrency cap, persisted/resumable per-workspace progress and isolated caches; the coordinator summary and workspace carriers let an operator verify every workspace's completion state independently.

## Touches

- plugin/scripts/semantic-warmup-coordinator.ts (new)
- plugin/scripts/semantic-warmup-global-slot.ts (new)
- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/cli/help.ts
- packages/quay/bin/quay.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/semantic-warmup-multi-workspace.test.mjs (new)
- plugin/test/semantic-warmup-global-concurrency.test.mjs (new)
- plugin/test/semantic-warmup-coordinator-resume.test.mjs (new)
- tasks/gap-quay-multi-workspace-warmup-coordinator.md
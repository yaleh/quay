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

- [x] `node --test plugin/test/semantic-warmup-multi-workspace.test.mjs` proves a manifest with at least three fixture workspaces is canonicalized, duplicate realpath roots are refused, unreadable/malformed workspaces get independent not-evaluated rows, and valid workspaces proceed without cross-root task/cache writes.
- [x] `node --test plugin/test/semantic-warmup-global-concurrency.test.mjs` drives delayed fake Claude calls and proves in-flight calls never exceed the host-wide cap 16, a single workspace never exceeds 8, idle workspace slots can be lent, and round-robin fairness bounds each active workspace's wait while another project continuously has work.
- [x] `node --test plugin/test/semantic-warmup-coordinator-resume.test.mjs` interrupts after completed batches in two workspaces, restarts the coordinator, and proves completed section calls are 0 on resume, each workspace retains its own model/namespace/cache, and failure/cancel in one workspace does not corrupt another's run.
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts semantic warmup projects plan --manifest <fixture> --json` reports each workspace's task/section snapshot, cache coverage, requested/effective concurrency, and aggregate global slot plan without spawning Claude.
- [x] A real coordinated run over at least two configured Quay workspaces records host-wide peak in-flight <=16, per-workspace peak <=8, workspace-specific snapshots and caches, and a final summary naming complete/incomplete/failed projects; no report is marked complete for a workspace with unresolved eligible sections.

## DoD

One coordinator has cold-started at least two real Quay workspaces using their configured launcher profiles, with fair scheduling under a shared concurrency cap, persisted/resumable per-workspace progress and isolated caches; the coordinator summary and workspace carriers let an operator verify every workspace's completion state independently.

AC evidence (2026-12-18, bundle `.quay/ac-coord/EVIDENCE.md` + `.quay/ac-coord/*.json` in the task worktree): the three ACs' test files pass (10/10). AC4's literal command over three real configured workspaces (quay worktree 12312 eligible, meta-cc 657, archguard 422, plus one absent root) exits 0 with `writes:0 modelCalls:0`, per-workspace `requested/effective/ceiling = 8/5/8`, and `slotPlan {global:16, workspace:8, active:3, fairShare:5, boundBy:global-cap}`; the absent root is an independent `unreadable-root` not-evaluated row. AC5: two real workspaces (`/home/yale/work/quay-worktrees/ac-coord-fixtures/{ws-a,ws-b}`, each with its own config.yml + profiles.yml, 4 tasks × 4 sections) were cold-started through their own `meta-driver` launcher role (`claude-fjdac`, model v4.1flash): run `wsp-1797566277812-4w4d9y` recorded `peakGlobalInFlight=16`, `peakPerWorkspace {ws-a:8, ws-b:8}`, was paused mid-flight at 8/16 sections per workspace, resumed to `completed` 16/16 with 16 calls each, `remainingEligible=0`, and per-workspace carriers (`wsw-1797566278344-vztiep` scope `ws:8f5de1c2b1bd01fb`, `wsw-1797566278480-xvm7dj` scope `ws:a38b3ac66361c3df`; 16 attempt-start/16 attempt-end/16 objects each) prove the resume re-called nothing (`max_attempts_per_section=1`, no identity with >1 attempt). An INDEPENDENT process-table sample counted at most 16 concurrent `claude … --max-turns 1` processes, matching the recorded peak. Mid-run and paused readings are `complete:false` with named reasons ("8 of 16 frozen target(s) have no cached object"), so no workspace is ever marked complete over unresolved eligible sections; the closing summary reads `complete=[ws-a, ws-b] incomplete=[] failed=[] not-evaluated=[]`.

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=732
  (the statement-position dependency reading over this worktree, 2026-12-18; the two new plugin scripts
  add only the already-allowed plugin→product edges and one plugin→plugin edge, and the product module
  gains no new outbound edge beyond the existing lazy imports of `../config.ts`, `../provider-connect.ts`
  and `../semantic/report-plan.ts`, so no value or type SCC and no `packages/** → plugin/**` reverse edge
  appears. The scheduler is a plugin module precisely because the product layer must not acquire that edge.)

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
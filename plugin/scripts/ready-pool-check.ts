// plugin/scripts/ready-pool-check.ts — the "ready-pool maintenance" mechanism
// (tasks/gap-promotion-cadence-is-role-volition-not-product-mechanism).
//
// RETIRED FILTER LAYER (AC48, 2026-08-13 — tasks/gap-ac48-code-retirement-pool-filter-and-scripts):
// the `pool < floor` (floor = cap × 4) gate on todo→ready BULK promotion is CANCELLED. The
// promotion-driver runs `--apply` every round (AC135 退役 outer 的 A22 心跳，晋升改由常驻驱动);
// after AC48 it promotes EVERY eligible todo candidate regardless of pool size
// (合格即晋, 不看 pool 大小) — matching SPEC-task-status-flow's target model (outer 修不合格 + 尽力晋,
// 不考虑 pool). The `pool`/`floor`/`deficit` fields remain as REPORTED signals (report string /
// judgment-consumer still read them) but no longer GATE bulk promotion. Negative control: no eligible
// candidate ⇒ `promotions` empty ⇒ zero writes. This header note + the in-body annotations are the
// REASON ARCHIVE for the retired gate (kept, not deleted).
//
// PROBLEM IT FIXES: todo→ready promotion cadence/priority used to live in an outer's VOLUNTARY
// AC-queue (`orchestration/outer-phase-goal.md`) — role volition that vanishes when the session or
// model changes. A cold-start session had nothing to inherit: `fast-mode-loop-tick.md` had ZERO
// `author|promote|晋级` hits. This script is the PRODUCT mechanism any future cold-start session
// inherits (the tick doc's "就绪池维护" step invokes it mechanically, not by memory).
//
// WHAT IT DOES (a DETECTOR/RECOMMENDER, not a gate — always exits 0, never writes tasks/**):
//   1. Compute the REAL ready pool = `status: ready` tasks MINUS the three non-dispatchable classes:
//        (a) not-yet-flipped — the declared work has LANDED but status is still `ready` (this batch's
//            work is done, waiting fan-in to flip to `done`); mechanically: taskWorkLanded(body) OR a
//            COMMIT-TRACE record (`inner: <id>` / `fan-in: task/<id>` / `fan-in <id>` commit subjects,
//            read from `git log --all` — PERSISTENT across branch deletion and visible on the two-line
//            model's integration where a stale `master` sees nothing; gap-nyf-branch-existence-vs-
//            commit-trace) — does NOT depend on AC checkbox state (the fan-in merges without ticking
//            ACs)
//        (b) fixture         — `labels: fixture` (gate demo fixtures, never real work)
//        (c) PARKED          — a LINE-START body `**PARKED` marker (task-level suspension; plain-text
//            mentions of the WORD "PARKED" in AC prose are NOT markers, and neither is a bold mention
//            mid-sentence or a verbatim citation inside a code span/fence — see PARKED_MARKER_RE)
//   2. Report `dispatchable_disjoint` — the size of the largest subset of the pool whose members are
//      pairwise touches-disjoint (checkTouchesPair disjoint, using the SAME declared-path expander
//      the dispatch gate uses — concrete paths resolve whether or not they exist, wildcards expand
//      against the tree). CAVEAT: "concrete paths resolve whether or not they exist" describes ONLY
//      the DISJOINTNESS expander here (two not-yet-existing paths can still collide if they share a
//      prefix). The ADMISSION gate (`touchesResolve` below) is stricter: a non-(new) Touches entry
//      MUST exist on disk, or the candidate fails touchesResolve — so a PRE-CLAIMED new file must be
//      tagged `(new)` (touches-parser.ts) to be admission-eligible (gap-check-set-…-judged-objects).
//      THIS is the criterion, not the raw pool count: `dispatchable_disjoint >=
//      cap` is satisfied when 5 all-disjoint candidates are ready, and gets flagged when 30 all-
//      colliding ones are. floor is the MEANS; dispatchable capacity is the RESULT.
//   3. RETIRED pool<floor GATE (AC48, 2026-08-13): this step USED to say "When pool < floor
//      (floor = cap × 4, default 12), recommend todo→ready promotions..." — the pool<floor condition
//      GATED the bulk promotion. AC48 CANCELS that gate: the promotion now runs for EVERY eligible
//      todo candidate regardless of pool size (合格即晋 — see the header RETIRED FILTER LAYER note).
//      The ORDER stays: touch-disjointness FIRST (vs the pool + in-flight candidates,
//      checkTouchesPair), then the explicit `priority:*` label tiebreaker (p1 > p2 > none —
//      gap-priority-has-no-mechanism-reader AC1; a PREFERENCE that only decides WITHIN an equal-
//      disjointness bucket, never above the safety axis, AC3), then `gap-*` defects before `DIR-*`
//      capabilities (other kinds last), then touches-resolvable before not. Only candidates with deps
//      ready + four artifacts complete + touches resolve + not fixture + not PARKED are eligible (合格).
//      The touchesResolve guard is KEPT (AC5 — ADR-022 lesson: a big pool only promotes cleanly,
//      never pollutes).
//   4. RETIRED-MECHANISM INTERCEPT (gap-ready-pool-promotion-ignores-retired-mechanism-candidate-check,
//      AC1/AC2/AC4): a candidate that references an ADR-022-deleted classic-pipeline script
//      (prepare-milestone.js / execute-milestone.js / milestone-worktree.ts) without annotation is a
//      premise-void todo (promoting it wastes an agent round). Before ANY promotion (bulk pool<floor
//      OR --targeted) the candidate is judged by the SAME pool-candidate stale check the
//      strategic-doc-staleness-check CLI exposes (--pool-candidate <id>, review-cadence AC8) — flagged
//      ⇒ never eligible, and the intercept is MECHANICALLY recorded in the `intercepted` output
//      (reason + refs) so a no-promotion is a traceable decision, not a silent skip.
//
// COST ASYMMETRY (AC6 — why the floor biases toward OVER-promotion): over-promotion (promoting a
// candidate the current tick doesn't dispatch) is FRONT-LOADED, not wasted — the pool is deeper and
// the next tick dispatches it. Under-promotion (pool below floor while work waits) leaves EMPTY
// dispatch slots that are pure waste — nobody can fill them in the same tick. Bias toward over.
//
// The output is JSON so the tick-doc step can read the `pool` / `dispatchable_disjoint` / `floor`
// fields mechanically (Contract measure keys read stdout's fields). Mirrors
// task-status-drift-check.ts's detector shape (read-only, exit 0 always).
//
// RELEVANCE SIGNAL (gap-value-prioritization-has-no-mechanism — the manager layer's prioritization
// function): each candidate additionally carries a `relevance` object computed from three MECHANICAL
// sources — strategicTrace (body grep for `FINDING-*`/`RESEARCH-*`/`GOAL-*`/`REVIEW-cadence`),
// unblocks (how many non-done tasks have this candidate as their `parent`), costTouches (declared
// `## Touches` parsed scale). `--top <N>` emits `top_relevance` — the N highest-value CURRENT todos
// with a reason each (NOT the pool<floor promotion list; that keeps its existing gap>DIR order, AC4).
// Priority query:   node --experimental-strip-types plugin/scripts/ready-pool-check.ts --top 5
//
// SUITE-BLOCKING AXIS (tasks/gap-ready-relevance-blind-to-suite-blocking-signal): computeRelevance's
// `blocking` axis used to read ONLY static parent/children dependency — a defect consecutively
// red-ing the FULL SUITE ranked value 0.25 / position 7 with blocking:false, so slot-refill never
// picked it. The relevance signal now ALSO reads the consecutive-red window
// (<root>/.quay/verification-round.jsonl ≥ `--red-window-min` consecutive `state:red` rounds, default
// 3) and, when the latest failure detail (full-suite-state.json failures[], or per-round `failures`)
// hits a task's declared `## Touches`, flips that task's `blocking` true + `blocking_suite` true + a
// value bonus (SUITE_BLOCKING_WEIGHT=2) so it jumps the dispatch queue. A SIGNAL, not a gate: it only
// re-ranks ready_relevance / slot-refill recommended; dispatch decisions stay criterion-driven. The
// negative control is structural (AC4): no red window / no failure hit ⇒ suite_blocking.tasks empty ⇒
// the pre-signal ranking is byte-identical.
//
// TARGETED PROMOTION (gap-targeted-promotion-operation-does-not-exist): the pool<floor refill above
// is the BULK path (inner's mechanical product mechanism, AC3 — keep byte-unchanged). A stage-goal
// task the bulk path leaves in todo (pool<floor gate blocks it, e.g. pool=24>floor=20) needs a SECOND,
// floor-INDEPENDENT operation: TARGETED promotion — the OUTER picks a specific task per stage goal
// (selection = outer; dispatch = inner), and this checker MECHANICALLY validates it + emits the
// promote command:
//   node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root <repo> --targeted <id>
// reads stdout `targeted_promotion`: eligible=true ⇒ run `quay promote <id>` (never gated on
// `pool < floor`). The target's identity is the outer's stage-goal choice; this checker contributes
// ONLY the mechanical eligibility checks (four artifacts / deps / touches-resolve / not fixture /
// not PARKED) — it does not itself decide "which task" (AC3 — no stage-goal input in the checker).
//
// LANDING-BLOCKED AXIS (gap-landing-blocked-invisible-to-dispatch-criteria): beyond criterion_met the
// output carries `landing_blocked` / `landing_blocked_reason` (and the report string appends a
// lowercase `landing-blocked` literal) — develop behind master ≥ threshold AND the merge target frozen
// (AC17 catch-up incomplete) is reported EXPLICITLY, never "has candidates = healthy". Fail-safe: a
// missing ref / non-git root is NOT blocked. A SIGNAL, not a gate (AC4: normal landing never
// false-reports; the dispatch decision stays criterion-driven).
//
// Run:
//   node --experimental-strip-types plugin/scripts/ready-pool-check.ts [--root <repo>]
//       [--cap <n>] [--floor-mult <n>] [--in-flight <id1,id2>] [--top <n>]
//       [--targeted <id>] [--develop <ref>] [--integration <ref>] [--master <ref>]
//       [--landing-staleness-ms <n>] [--landing-behind-threshold <n>] [--apply] [--json]
//   --apply              HEARTBEAT MODE (gap-ready-pool-promotion-same-class-as-slot-refill): the
//                        tick heartbeat (fast-mode-loop-tick.md step 3.6) runs ready-pool-check
//                        unconditionally each tick. The detector/recommender above answers "which
//                        todo→ready promotions would be made" but the ACTUAL status write
//                        used to depend on the inner's volition (manually running `quay promote`
//                        per candidate) — a forced doc step with no mechanical guarantee, the SAME
//                        root cause as gap-slot-refill-only-triggered-on-completion-not-tick-
//                        heartbeat (slot-refill only answered, nobody asked). `--apply` closes the
//                        loop: promotions non-empty ⇒ the recommended promotions LAND ON DISK
//                        (frontmatter `status: todo → ready` in tasks/<id>.md), no volition (AC1).
//                        RETIRED GATE (AC48): the pool<floor condition is gone — every eligible
//                        candidate promotes regardless of pool size (合格即晋); the negative control is
//                        promotions empty ⇒ ZERO writes (no busy-work). Output is the analyzeTasks JSON
//                        plus `should_apply` and `applied_promotions`. Default (no `--apply`) is
//                        UNCHANGED: a pure detector/recommender that never writes tasks/**.
//   --cap / --floor-mult   override the derived floor (default cap=3, floor-mult=4 ⇒ floor 12)
//   --in-flight            task ids of currently in-flight subagents (ranked against for disjointness)
//   --top <n>              VALUE-PRIORITIZATION QUERY (gap-value-prioritization-has-no-mechanism):
//                          emit `top_relevance` = the highest-value n TODO tasks + reasons (the AC2
//                          "which of the N todos matters most" mechanical answer). `ready_relevance`
//                          (ready pool ranked by the same signal — the AC6 "who to dispatch next"
//                          answer) is always emitted. Sources are mechanical: strategic traceability
//                          (body references FINDING-*/SYNTHESIS-*/SPEC-*/REVIEW-cadence), blocking
//                          (parent/children fields), cost (touches scale). No human scoring.
//   --targeted <id>        TARGETED-PROMOTION QUERY (gap-targeted-promotion-operation-does-not-exist):
//                          emit `targeted_promotion` for ONE task id — the OUTER's stage-goal
//                          selection mechanically validated (four artifacts / deps / touches-resolve /
//                          not fixture / not PARKED) + the `quay promote <id>` command. Never gated on
//                          `pool < floor` (AC2). Since AC48 the BULK path also no longer gates on
//                          `pool < floor` (合格即晋), so targeted and bulk agree on the same eligible set —
//                          targeted remains the outer's stage-goal pick (selection = outer).
//   --json                 accepted for Contract parity; output is always JSON
//
// FIXED CAP (gap-fixed-cap-5-dynamic-cap-retired, human ruling 2026-08-09): the dynamic/adaptive cap
// is retired — the tick passes the fixed cap 5 (via cap-from-gate's FIXED_EFFECTIVE_CAP, now derived
// from driver-config's defaultDriverConfig().worker.cap, AC155). The bare CONCURRENCY_CAP_DEFAULT below
// is that SAME single source when no --cap is passed (manual runs) — ⛔ NOT a parallel `= 3` literal
// (gap-execution-loop-p4-dispatch-productization AC1 folds the old floor-12 false reading into the
// dispatch single source).
//
// The pure functions are exported and unit-tested; `main()` is a thin CLI over them.

import fs from "node:fs";
import { repoRoot } from "./repo-root.ts";
// gap-shape-section-tables-dual-copy-no-single-source: the shape section-name lists (which headings
// count as proposal/plan/ac/dod per shape) were hand-copied twice — SHAPE_SECTIONS below and
// packages/quay-native/src/store.ts's SHAPE_REGISTRY — and had already drifted twice (draft + suffix
// variants landed only on this side). Now imported from plugin/scripts/shape-sections.ts (the single
// source, shared with store.ts). It lives in plugin/scripts/ (not packages/) because quay-init lays
// this dir into consumers WITHOUT a packages/ source tree — a static `import` of store.ts from here
// would ERR_MODULE_NOT_FOUND in a laid-down consumer.
import { SHAPE_SECTIONS } from "./shape-sections.ts";
// Re-export for backward-compat importers (e.g. gate-shape-dispatch.test.mjs) — SHAPE_SECTIONS is
// the single source now, not a local hand-copied map.
export { SHAPE_SECTIONS };
// gap-ready-check-duplicated-algorithm-store-vs-ready-pool-check: the shape JUDGE that reads those
// lists — `detectShape` + `artifactsComplete` (+ the per-section content floor `MIN_SECTION_CHARS`) —
// used to be written a SECOND time here, mirroring quay-native store.check(). Two hand-kept copies
// could (and did) drift. It now lives ONCE in the kernel
// (packages/quay/src/kernel/task-shape-artifacts.ts), imported here by the same
// `../../packages/quay/src/…` route this file's shipped sibling scripts already use
// (profile-policy.ts, driver-shared.ts, …) and inlined into dist/ready-pool-check.js by the plugin
// bundler. Re-exported so existing importers (rework-predictors.ts, gate-shape-dispatch.test.mjs, the
// test harness) keep resolving unchanged.
import { artifactsComplete, detectShape, MIN_SECTION_CHARS } from "../../packages/quay/src/kernel/task-shape-artifacts.ts";
export { artifactsComplete, detectShape, MIN_SECTION_CHARS };
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  parseTask, extractSection, readDependsOn, readTaskStatusAtRef, readFrontField,
  // LANDING-PREREQUISITE DIMENSION (gap-depends-on-landing-prerequisite-dimension): `lands_after`
  // is the SECOND relation — it gates the DONE flip, never the ready flip. Read + judged through the
  // schema layer's single implementation (⛔ no parallel reader here; worker-driver consumes the
  // SAME `judgeLandsAfter`).
  readLandsAfter, judgeLandsAfter,
  // CONTENT-ADDRESSED STATUS MEMO (gap-ready-pool-apply-zero-promotion-fixed-overhead C2/C3): the
  // ref→oid pin + the oid-keyed status memo + the batch primer. `readTaskStatusAtRef` itself is now
  // (root, resolved refOid, taskId)-keyed — its former per-call `git show <ref>:path` spawned once
  // per dependency per candidate (7,169 spawns / 2.55 s on the 3,582-task store).
  resolveTaskStatusRefOid, readTaskStatusAtOid, primeTaskStatusAtRefCache,
  beginTaskStatusRefSnapshot, endTaskStatusRefSnapshot, taskStatusAtRefStats, statusFromTaskFileRaw,
} from "./task-schema.ts";
// The ONE {id} → {id, body} task-store reader (task gap-routine-semantic-dedup-scan-readtasks-
// duplicate). ⛔ never re-declare this closure locally — inner-wakeup-heartbeat-check.ts calls the
// same import, and two copies is exactly the drift the task removed.
import { readTaskBodiesById } from "./task-body-by-id.ts";
// ADR-007 per-milestone predicate (tasks/gap-adr007-per-milestone-dark-axis-enforcement-gate) — the
// pool report answers "would this ready task survive the ready→done dark-axis gate?" BEFORE it is
// dispatched. The classification is Core's (packages/quay/src/gate/dark-axis-record.ts), reached
// through the plugin's CLI entry so this file shares one implementation with the CLI and the gate.
import { classifyDarkAxisRecord } from "./dark-axis-record-check.ts";
// gap-task-ops-consolidate-driver-frontmatter-writers：frontmatter parse/patch + commit 单一真相源
// 上收到 task-ops.ts（setTaskStatus / retreatReadyToTodo / commitTaskStatus 共用，⛔ 不再本文件手搓
// fence 切分 + status/labels 行正则）。ensureDeliveryCriticalLabel re-export 保持旧 import 面。
import { splitTaskFile, statusFromFrontmatter, ensureDeliveryCriticalLabel, commitTaskFile, commitTaskFiles, hasPriorCommit } from "./task-ops.ts";
export { ensureDeliveryCriticalLabel } from "./task-ops.ts";
// GOAL-030 ② (gap-goal030-promotion-writes-via-kernel-transition): this file's two status writes
// (todo→ready in applyPromotions, ready→todo in applyRevaluations) no longer patch a frontmatter
// directly. They go through the kernel's transition DECISION first (`decideTransition`, three-state)
// and, when it allows, through the kernel's patch primitive + the kernel's structured event writer.
// A `refuse` / `not-evaluated` verdict writes NOTHING and is surfaced in the output's
// `transition_refusals` (⛔ never a silent skip — 硬规则 3/3b).
//
// The `patchStatusField as applyKernelStatusPatch` alias is deliberate, not cosmetic: the ONLY place
// this file may patch a status line is `kernelDecideAndPatch()` below, and every other status writer
// in the tree still imports the same symbol under its own name. Keeping the un-aliased spelling out
// of this file is exactly what GOAL-030's AC-336 criterion measures
// (`grep -cE 'patchStatusField\(' plugin/scripts/ready-pool-check.ts` must be 0) — a future edit that
// reintroduces a bare, decision-free write turns that criterion red instead of passing silently.
import { decideTransition, patchStatusField as applyKernelStatusPatch, appendTaskStatusEvent, gitBlobSha } from "../../packages/quay/src/domain/task-transition.ts";
// AC152：依赖判定的核复用 driver-filters.ts（depsSatisfied 谓词同一份实现，⛔ 不各写一遍
// 「逐个查 status !== done」的循环）。gap-superseded-dependency-blocks-dispatch-forever：复用点从
// 布尔投影 allDepsDone 上移到【三值】judgeDeps —— 本文件必须能区分「依赖全 done」与「依赖已退役」，
// 布尔投影只够准入判定，不够读数（硬规则 3b）。
// gap-routine-semantic-dedup-scan-rev-parse-head-identical：`revParseHeadOf` 也复用 driver-filters.ts
// 的那一份（本文件此前的 `revParseHead` 是逐字副本 —— 单一实现，⛔ 不各写一遍）。
// `resolveDocBranch` — the doc/work branch is derived at runtime (the checked-out branch), ⛔ never a
// hardcoded "author" (gap-doc-branch-hardcoded-author-breaks-third-party-develop-sync). The C1
// short-circuit below measures `develop..<docBranch>` through THIS, so the reading and the sync it
// guards name the same branch by construction.
// `WORKER_OUTCOME_REL` — the worker driver's attempt ledger path (a gitignored runtime carrier).
// Imported, ⛔ not re-typed: the zero-commit-orphan veto below reads the ledger the driver writes,
// and a second literal for its path is exactly the drift gap-meta-finalizeorphandispatch removes.
import { judgeDeps, syncDocDevelopBidirectional, revParseHeadOf, resolveDocBranch, WORKER_OUTCOME_REL } from "./driver-filters.ts";
// criterion-cost self-record (gap-no-criterion-records-its-own-cost-checker-cost-jsonl): this
// criterion KNOWS its input size n (the ready pool count) — the ONLY field that splits "the
// criterion got slower" into "n got bigger" vs "the machine got busier" (the 35.8→91.2→157.0
// attribution case). Every CLI run appends ONE {name, ms, n: pool, load, at} row to
// .quay/checker-cost.jsonl — pure append, zero judgment. CHECKER_COST_SKIP=1 disables it (a
// hermetic test seam; the real loop always records).
import { recordCheckerCost, getLoad1 } from "./checker-cost.ts";
import {
  checkTaskTouchesResolve,
  checkTouchesNarrow,
  parseTouches,
  checkTouchesPair,
  walkFiles,
  // AC1 (gap-ac46-pool-criteria-in-gate): the C8 self-touch judge (the dispatch gate's per-candidate
  // "own tasks/<id>.md in ## Touches without (new)" check) — now ALSO gates todo→ready promotion, so
  // a candidate lacking its self-touch is rejected at the gate, not deferred after entering the pool.
  // Reused from slot-refill's step-4 (single source, no parallel copy).
  selfTouchCheck,
  // OVERBROAD GLOB JUDGE (task gap-touches-judgement-codes-author-surface): the SAME semantic
  // predicate the orthogonality pre-flight and `task-schema-check` use — ⛔ not a second
  // implementation. See the promotion-boundary guard next to the multi-path one in applyPromotions.
  isOverbroadDeclaration,
} from "./touches-orthogonality-check.ts";
// The dispatch gate's OWN declared-path expander (single-source — ready-pool-check must not carry a
// parallel copy of "which files does a Touches declaration intend to touch?").
// MERGE-SURFACE LIVENESS (gap-merge-worktree-surface-lacks-liveness-overbroad AC2) shares the SAME
// single source as the task-worktree arm (gap-routine-semantic-dedup-scan-worktree-liveness-
// predicate-private): `isDeadInFlightWorktree` (the dead predicate) + `INFLIGHT_WORKTREE_STALE_MS`
// (the threshold) live in concurrent-batch-scheduler.ts. This file used to carry byte-identical
// private copies of the dead predicate — 硬规则 5b: a divergence between the two paths silently flips
// dead to alive on one of them, so the copy is deleted, not maintained.
// ⛔ The per-worktree `lastCommitMsOfWorktree` import was RETIRED here (gap-anchor-polling-git-fork-
// storm): it is one git fork PER WORKTREE, and this file reads the same quantity for ALL worktrees in
// two forks via `worktreeLastCommitMsMap` below. The predicate (`isDeadInFlightWorktree`) is still the
// shared one — only the measurement of its `lastCommitMs` input changed shape.
import {
  expandDeclaredTouches,
  INFLIGHT_WORKTREE_STALE_MS,
  isDeadInFlightWorktree,
} from "./concurrent-batch-scheduler.ts";
// MERGE-WORKTREE LIVENESS (gap-merge-worktree-surface-lacks-liveness-overbroad AC2): the same
// worktree-process-reaper /proc enumerator the in-flight-worktree liveness uses (concurrent-batch-
// scheduler.ts imports it for computeInFlightWorktreeTouches) — enumerateProcs + cwdUnder, NOT a
// hand-rolled /proc scan. The shared staleness threshold (INFLIGHT_WORKTREE_STALE_MS, above) and
// this enumerator give the merge-surface path the SAME liveness judgment as the task-worktree path.
import { enumerateProcs, cwdUnder } from "./worktree-process-reaper.ts";
import { isDirectEntry, helpExit, readJsonLines } from "./gate-script-base.ts";
// AC-995 PARITY VERDICT: deterministic JSON for the before/after comparison. Deep key-sort matters
// here: the two arms are separate processes, and an insertion-order difference in a nested decision
// object (`excluded`, `landing_blocked`) would otherwise read as a parity mismatch.
import { canonicalJson } from "./canonical-json-lib.ts";
import { TASK_STATUS, isTaskStatus } from "./task-status.ts";
// DISPATCH-CAP SINGLE SOURCE (tasks/gap-execution-loop-p4-dispatch-productization AC1): the dispatch
// concurrency cap derives from driver-config's defaultDriverConfig().worker.cap — the SAME single
// source cap-from-gate.ts (FIXED_EFFECTIVE_CAP) / promotion-driver.ts (CAP_DEFAULT) / worker-driver.ts
// (driverCap) consume (AC155). ready-pool-check's floor must not carry a parallel literal (the fixed-
// cap-5 ruling retired the dynamic cap; the old CONCURRENCY_CAP_DEFAULT=3 ⇒ floor=12 was a false
// reading vs the true dispatch floor 5×4=20 — red-on-omission-audit a6_fixed_cap.redReading).
import { defaultDriverConfig } from "./driver-config.ts";
// Reused "work has landed on master" signal (AC6: reuse, never a parallel copy) — the same
// symbol-resolution / touch-file evidence task-status-drift-check.ts uses to judge landing.
// buildGitHistoryIndex is the BATCHED git-history source (gap-ready-pool-check-times-out-after-
// git-history-signal): ONE `git log` over all of the landing ref (integration/develop/master per
// landingRef — gap-git-history-landed-master-stale-under-two-line-model), matched in memory per task,
// instead of ~30-50 per-task `git log -- <paths>` calls (each O(history) — the >150s pool-check timeout).
import { taskWorkLanded, buildGitHistoryIndex, countAcCheckboxes, landingRef, wordMatch, isCodeTouchEntry } from "./task-status-drift-check.ts";
// RETIRED-MECHANISM INTERCEPT (gap-ready-pool-promotion-ignores-retired-mechanism-candidate-check):
// promotion must NOT advance a candidate that references an ADR-022-deleted classic-pipeline script
// (prepare-milestone.js / execute-milestone.js / milestone-worktree.ts) without annotation — a todo
// pointing at a RETIRED pipeline mechanism is premise-void (dispatching it wastes a whole agent round).
// Reuse the SAME pool-candidate judge the strategic-doc-staleness-check CLI exposes (--pool-candidate
// <id>, review-cadence AC8) — single source, no parallel copy.
import { judgePoolCandidate } from "./strategic-doc-staleness-check.ts";
// gap-suite-blocking-experiment-rounds-count-toward-consecutive-red AC2: the DEFAULT lane count is
// nproc-derived (single source — full-suite-runner's defaultLaneCount, NOT a parallel copy of the
// nproc formula). An experiment round (--lane-count 8 vs the 4-lane default on this box) carries a
// laneCount ≠ this default and is excluded from the consecutive-red count; its red is an experiment
// finding, not a regression.
import { defaultLaneCount } from "./full-suite-runner.ts";
// MERGE-WORKTREE SURFACE (tasks/gap-dispatch-gate-blind-to-inflight-merge-worktree): the open-worktree
// enumerator (`git worktree list --porcelain`) — single source (fast-mode-telemetry's listWorktrees,
// not a parallel porcelain parser). The merge-worktree detector below reuses it to find worktrees
// where a MERGE is in flight.
// SUFFIX-TRUNCATED WORKTREE NAMES (gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption):
// `resolveWorktreeTaskId` / `mismatchedWorktreeNames` / `isQuayWorktreePath` join the exact-equality
// judgment. A worktree whose name lost a suffix matched nothing, so the leftover-worktree exemption
// below never fired and the task sat outside the pool with zero signal — the diagnostic records make
// that state readable instead of isomorphic to "all names bind".
import {
  isQuayWorktreePath,
  listTaskIds,
  listWorktrees,
  mismatchedWorktreeNames,
  resolveWorktreeTaskId,
  worktreeExists,
  worktreeMatchesTask,
} from "./fast-mode-telemetry.ts";
// MULTI-PATH TOUCHES GUARD (gap-promotion-driver-commit-bypasses-precommit-touches-guard): the
// promotion commit path runs `git commit --no-verify` (a mechanical status flip is content-neutral),
// so the pre-commit hook's Touches「一条目一路径」detector never runs there — a multi-path Touches bullet
// silently lands in develop (production: e7be44a0 landed a `serve-handlers.ts + serve.ts` bullet).
// Re-run the SAME judgment at the promotion write boundary, BEFORE the status write, so a multi-path
// candidate is NOT promoted (stays todo, tree stays clean, block reason surfaces on the applied
// record). Single source: checkTaskOneEntryOnePath — the SAME judge precommit-guard.ts uses (no
// second Touches parser).
import { checkTaskOneEntryOnePath, readOneEntryBaseline } from "./touches-one-entry-one-path-check.ts";
// TOUCHES JUDGEMENT CODES — the ONE naming point (kernel JUDGEMENT table, rendered by `quay task
// create --help`). The promotion guard below references these constants instead of re-typing the
// literals, so the code an author sees in a block reason is byte-identical to the code the help
// documents (task gap-touches-judgement-codes-author-surface).
import {
  TOUCHES_JUDGEMENT_CODE_OVERBROAD,
  TOUCHES_JUDGEMENT_CODE_MULTI_PATH,
} from "../../packages/quay/src/domain/touches-annotation.ts";
// The ONE Touches bullet parser — the overbroad guard reads the SAME entries `task-schema-check`
// reads (no `**`-append shaping here: the judgement must agree with the checker that already
// emits this code, not with the different `dir/` → `dir/**` reading the overlap expander uses).
import { extractTouchesSection, parseTouchEntries } from "./touches-parser.ts";
// TOUCH-ABSENT-FROM-REF VETO (gap-nyf-doneflipready-arm-bypasses-leftover-worktree-exemption): parse
// the task's ## Touches with STRUCTURAL TAGS (`(new)`/`(delete)`) — the tag-aware read from the
// touches-parser single source, so a `(delete)`-tagged touch (whose absence from the landing ref is
// the DESIRED end state) is excluded from the veto below.
import { parseTouchEntriesWithTags } from "./touches-parser.ts";
// THE blob-OID persistent cache — ONE implementation, now in the kernel
// (tasks/gap-task-read-authority-ref-batch-reread-per-page AC4): the task store's read face
// re-derived the same blobs on every query because this cache was not reachable from `packages/**`.
// Both read faces now import it forward (`plugin/` → `packages/`). ⛔ The wrappers in the cache
// section below are DELEGATIONS, not copies: grep that section for `renameSync` /
// `execFileSync("git"` and you find none.
import {
  blobCacheDir,
  blobCacheFile,
  loadBlobParseCache,
  writeBlobCacheJson,
  // ⛔ `readVersionedCacheJson`, NOT `readBlobCacheJson`: this cache dir holds three payloads and
  // only the store cache is `entries`-shaped. The backoff state (`{v,key,streak,at,report}`) and the
  // history index (`{v,refOid,commits,byPath}`) are versioned JSON with their OWN shapes — reading
  // them through the blob-cache reader made every one of them `corrupt`, so `backoff.mode` was
  // always `full` (plugin/test/ready-pool-check-git-exec-count.test.mjs AC2/AC3/AC5 red).
  readVersionedCacheJson,
  listRefTaskBlobs as listRefTaskBlobsShared,
  resolveCommitOid,
  keySetSignature,
} from "../../packages/quay/src/kernel/git-blob-parse-cache.ts";

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// GIT SUBPROCESS ACCOUNTING (tasks/gap-anchor-polling-git-fork-storm)
//
// EVERY git spawn in this file goes through `gitExec()` from checker-cost.ts (the module that already
// owns "what did this criterion cost"): it counts the spawn and — when `QUAY_GIT_EXEC_LOG` names a
// file — appends ONE JSON line per spawn `{tag, argv}`. That log is the COUNTING FIXTURE's
// instrument (`plugin/test/ready-pool-check-git-exec-count.test.mjs` spawns the real CLI over a
// synthetic N-task workspace and counts REAL leaf spawns by line count) — never a wall-clock
// inference, never a monkey-patched `child_process`.
//
// The implementation lives in checker-cost.ts, not here, because `task-status-drift-check.ts` needs
// the SAME instrument and is pinned to zero filesystem-write primitives (its AC6) — one module, one
// copy, and the append stays out of the detector.
import { gitExec, gitExecCount, gitExecTags, resetGitExecCount, gitExecLogEnabled } from "./checker-cost.ts";
// SUITE 槽读数（gap-develop-bookkeeping-churn-inflates-fan-in-base-advances Plan §3）：「本轮最多晋
// 几个」必须由【当前可用 suite 槽】这个读数量出，⛔ 不写一个并发常量（硬规则 4 推论二）。S 与在持
// 槽数都取自 suite-lock-slots.ts 的单一实现（与 scripts/test.sh 的 bash 金标同语义）。
import { suiteLockSlotCount, countHeldSuiteLocks, suiteLockBase } from "./suite-lock-slots.ts";
export { gitExecCount, gitExecTags, resetGitExecCount, gitExecLogEnabled };

/** Default concurrency cap (max in-flight subagents) — derived from driver-config's
 *  defaultDriverConfig().worker.cap (the DISPATCH single source, AC155), NOT a parallel literal.
 *  The old CONCURRENCY_CAP_DEFAULT=3 (⇒ floor 12) was a FALSE reading vs the fixed-cap-5 ruling's
 *  true dispatch floor (5×4=20) — gap-execution-loop-p4-dispatch-productization AC1 folds it into
 *  the single source, so `analyzeTasks` with no --cap and `slot-refill` no longer diverge (3 vs 5).
 *  An explicit --cap still overrides (manual/test runs); only the DEFAULT is the single source. */
export const CONCURRENCY_CAP_DEFAULT = defaultDriverConfig().worker.cap;

/** Default floor multiplier: floor = cap × this. 4× leaves one notch of headroom, far below the old
 *  10× (historical 08-02→08-04 stable pool of 11 = 9 real/3 cap = 3.0× proven; 4× is not the floor
 *  but leaves margin). */
export const POOL_FLOOR_MULT_DEFAULT = 4;

/** The healthy ready-pool floor: pool must be ≥ this before promotion pressure releases.
 *  floor = cap × 4 (cap=5 ⇒ 20 — derived from the dispatch single source, not a hardcoded literal).
 *  RETIRED GATE (AC48): this is now a REPORTED signal only — it no longer GATES bulk promotion
 *  (the pool<floor condition was cancelled; the promotion-driver promotes every eligible candidate, 合格即晋). */
export const POOL_FLOOR = CONCURRENCY_CAP_DEFAULT * POOL_FLOOR_MULT_DEFAULT;

/** floor = cap × floorMult (default 4×). The one definition of the floor; analyzeTasks calls this.
 * gap-ready-pool-floor-tied-to-volatile-cap: the floor must NOT ride the VOLATILE current cap — a
 * cap that drops under load (cap 4 → 3) would lower the floor (16 → 12) and let the SAME pool go
 * from ②true to ②false without any work — the "obligation disappears when the machine is busy"
 * channel. Fix: floor uses the WINDOW-MAX cap, never the current one. `floorCap` is the caller's
 * view of the max cap in the window (>= current cap); when omitted, the conservative floor cap
 * DEFAULT is used so the floor can never drop below cap × floorMult for the default cap.
 * RETIRED GATE (AC48): the floor still DERIVES the reported `deficit`/`pool_big_all_colliding`
 * fields but no longer gates the bulk promotion path. */
export function computePoolFloor(cap = CONCURRENCY_CAP_DEFAULT, floorMult = POOL_FLOOR_MULT_DEFAULT, floorCap?: number) {
  // floorCap undefined ⇒ pure `cap × floorMult` (the existing math — small explicit caps in
  // tests/experiments stay exact). floorCap passed ⇒ floor uses max(cap, floorCap) so a volatile
  // cap drop (cap 4→3 under load) never lowers the floor (gap-ready-pool-floor-tied-to-volatile-cap:
  // the "obligation disappears when the machine is busy" channel is closed).
  const effectiveFloorCap = floorCap === undefined ? cap : Math.max(cap, floorCap);
  return effectiveFloorCap * floorMult;
}

// ── AC-995 PARITY SURFACE (gap-goal-ready-pool-parity-requires-all-eight-keys) ──────────────────
// The A/B carrier's `parity` object is what the goal criterion reads. Two defects motivated this
// tightened checker:
//   1. the compared-key set was a FREE list owned by the producer, so a drifted producer could compare
//      six or seven keys and still report zero mismatches; and
//   2. a missing key was read as `json[key] ?? null`, which conflates "absent" with "explicitly null"
//      — a surface that STOPPED emitting a decision field compared "equal" and passed.
// This is the ONE home of the judgment. The compared set must be EXACTLY these eight keys and the
// count must be exactly eight: six or seven compared keys can never pass. AC-995's live criterion
// (`keys_compared>=6`) is deliberately NOT edited — an exact-eight reading satisfies it, so the
// follow-up only strengthens the reading without touching the active ready-pool task or its ACs.
// `promotions` is a report-array field, not a scalar; it is compared like every other key (deep JSON
// equality) so that "省掉的只是等待，不是判定" stays a two-sided claim.
export const PARITY_DECISION_KEYS = [
  "pool",
  "floor",
  "deficit",
  "dispatchable_disjoint",
  "criterion_met",
  "landing_blocked",
  "excluded",
  "promotions",
] as const;

export type ParityDecisionKey = (typeof PARITY_DECISION_KEYS)[number];

/** The REQUIRED compared-key count — derived from the list, never a parallel literal. */
export const PARITY_REQUIRED_KEY_COUNT = PARITY_DECISION_KEYS.length;

/** The count gate, isolated so a weakened threshold (`>=6`) is detectable by its own assertion
 *  rather than only through the aggregate verdict (AC4's mutation control). */
export function parityCountIsExact(keysCompared: number): boolean {
  return keysCompared === PARITY_REQUIRED_KEY_COUNT;
}

function hasOwnKey(o: unknown, key: string): boolean {
  return !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, key);
}

export interface ReadyPoolParityComparison {
  /** true iff the exact eight decision keys were compared, exactly once each, with zero mismatches. */
  ok: boolean;
  /** How many of the eight canonical keys were actually compared (present in BOTH surfaces). The
   *  gate is `=== 8`; a seven-key control therefore fails on the COUNT, which is what makes a
   *  weakened `>=6` threshold visible to the focused test. */
  keys_compared: number;
  expected_keys: string[];
  requested_keys: string[];
  compared_keys: string[];
  /** Canonical keys not compared — omitted by the caller or absent from a surface. Reported (so the
   *  control "identifies the omitted key") but never a SEPARATE gate: `keys_compared===8` subsumes
   *  it, and a second gate would hide a weakened count. */
  missing_keys: string[];
  /** Requested keys outside the canonical eight. */
  extra_keys: string[];
  /** Keys requested more than once — "compared exactly once" is part of the contract. */
  duplicate_keys: string[];
  /** A NUMBER (not an array) on purpose: AC-995's live criterion reads `q.mismatches!==0`. */
  mismatches: number;
  mismatch_keys: string[];
  keys: Record<string, { before: unknown; after: unknown; equal: boolean }>;
}

/** Compare the before/after decision surfaces. `requestedKeys` defaults to the canonical eight; a
 *  caller that asks for fewer (the seven-key negative control) gets `ok:false` plus the omitted key
 *  in `missing_keys`. Unknown/duplicate requests fail too — the contract is the exact set. */
export function compareReadyPoolParity(
  before: unknown,
  after: unknown,
  requestedKeys: readonly string[] = PARITY_DECISION_KEYS,
): ReadyPoolParityComparison {
  const canonical = [...PARITY_DECISION_KEYS] as string[];
  const canonicalSet = new Set(canonical);
  const requested: string[] = [];
  const duplicateKeys: string[] = [];
  const requestedSet = new Set<string>();
  for (const raw of requestedKeys) {
    const key = String(raw);
    if (requestedSet.has(key)) { duplicateKeys.push(key); continue; }
    requestedSet.add(key);
    requested.push(key);
  }
  const extraKeys = requested.filter((k) => !canonicalSet.has(k));
  const missingKeys: string[] = [];
  const comparedKeys: string[] = [];
  const mismatchKeys: string[] = [];
  const detail: Record<string, { before: unknown; after: unknown; equal: boolean }> = {};
  for (const key of canonical) {
    if (!requestedSet.has(key) || !hasOwnKey(before, key) || !hasOwnKey(after, key)) {
      missingKeys.push(key);
      continue;
    }
    const b = (before as Record<string, unknown>)[key];
    const a = (after as Record<string, unknown>)[key];
    const equal = canonicalJson(b) === canonicalJson(a);
    if (!equal) mismatchKeys.push(key);
    comparedKeys.push(key);
    detail[key] = { before: b ?? null, after: a ?? null, equal };
  }
  const keysCompared = comparedKeys.length;
  return {
    ok: parityCountIsExact(keysCompared) && mismatchKeys.length === 0 && extraKeys.length === 0 && duplicateKeys.length === 0,
    keys_compared: keysCompared,
    expected_keys: canonical,
    requested_keys: requested,
    compared_keys: comparedKeys,
    missing_keys: missingKeys,
    extra_keys: extraKeys,
    duplicate_keys: duplicateKeys,
    mismatches: mismatchKeys.length,
    mismatch_keys: mismatchKeys,
    keys: detail,
  };
}

/** Validate a standalone parity fixture — the same judgment the producer applies to the real A/B
 *  arms, reachable without a 3,582-task sandbox. Shape: `{ before, after, requested_keys? }`. */
export function checkParityFixture(fixture: unknown): ReadyPoolParityComparison {
  if (!fixture || typeof fixture !== "object") throw new Error("parity fixture must be a JSON object");
  const f = fixture as { before?: unknown; after?: unknown; requested_keys?: unknown };
  if (!f.before || typeof f.before !== "object") throw new Error("parity fixture needs a `before` object");
  if (!f.after || typeof f.after !== "object") throw new Error("parity fixture needs an `after` object");
  const requested = Array.isArray(f.requested_keys) ? (f.requested_keys as string[]) : [...PARITY_DECISION_KEYS];
  return compareReadyPoolParity(f.before, f.after, requested);
}

// `MIN_SECTION_CHARS` (the per-section non-whitespace floor, mirroring quay-native store.ts) now
// lives with the ONE judge — packages/quay/src/kernel/task-shape-artifacts.ts — and is imported +
// re-exported at the top of this file (gap-ready-check-duplicated-algorithm-store-vs-ready-pool-check).

/** Task-level PARKED marker: a LINE-START bold `**PARKED`, optionally inside a blockquote — the
 *  mechanical "suspended / do not re-dispatch" state a worker or the outer stamps on a task.
 *  Plain-text "PARKED" in AC prose (e.g. this task's exclusion-rule description) is NOT a marker —
 *  matched only when bolded AND at a line start.
 *
 *  POSITION-BASED (hard-rule ②), mirroring SUPERSEDED_MARKER_RE / RETREATED_MARKER_RE below: the
 *  pre-2026-10-16 form `/\*\*PARKED\b/i` was a whole-body substring match, so ANY bold mention of
 *  the marker ANYWHERE — a worker's own Evidence line recording that it stamped the marker, a task
 *  describing the marker's regex, a sibling cross-reference — parked the task that merely MENTIONED
 *  it. The live victim (tasks/gap-suite-heavy-files-and-phase-concurrency-under-16g-pressure-
 *  baseline-comparison, 2026-10-16) stayed parked after its first-line marker was deleted, because
 *  the match had moved to the Evidence sentence at body offset 12629 / line 177; its own un-park
 *  instruction ("delete that block") was therefore unsatisfiable (gap-parked-marker-matches-its-own-
 *  mention-in-prose). The line-start + optional-blockquote anchor is the fix.
 *
 *  NOTE: `isParked` additionally masks fenced code blocks and inline code spans before applying this
 *  regex (see `stripCodeSpansAndFences`) — recording the marker VERBATIM inside a code fence is the
 *  normal way to cite it, and such a citation must not park the citing task. This exported regex is
 *  the anchored marker form alone; prefer `isParked` as the reader. */
export const PARKED_MARKER_RE = /^\s*(?:>\s*)?\*\*PARKED\b/im;

/** Blank out fenced code blocks (``` / ~~~) and inline code spans (`…`) in a task body, preserving
 *  LENGTH so every offset/line number in the masked string still refers to the original body.
 *
 *  Why a mask rather than a strip: `isParked` is a position-based judgment, and quoting a marker
 *  verbatim (in a fence or an inline span) is how a task CITES it — a citation is not a stamp. The
 *  real marker is never written inside a code span, so masking leaves it intact (verified against
 *  every real marker in the store: gap-a6-fan-in-full-gate / gap-per-test-tail-percentiles-
 *  conditional / gap-official-dist-delivery-… / gap-retire-inner-state-one-observer-targets-by-
 *  parameter — all four sit outside any fence). */
export function stripCodeSpansAndFences(body) {
  const lines = String(body ?? "").split("\n");
  let fence = null; // the fence character currently open ("`" or "~"), or null
  const masked = lines.map((line) => {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence !== null) {
      if (m && m[1][0] === fence) fence = null;
      return " ".repeat(line.length);
    }
    if (m) {
      fence = m[1][0];
      return " ".repeat(line.length);
    }
    return line.replace(/`[^`]*`/g, (span) => " ".repeat(span.length));
  });
  return masked.join("\n");
}

/** Task-level SUPERSEDED marker: a LINE-START bold `**SUPERSEDED`, optionally inside a blockquote —
 *  the outer retreat's `> **SUPERSEDED / 作废（…）**` (verified against the real store: every
 *  superseded task carries it as the first line of the body, never inline). Plain-text "SUPERSEDED"
 *  in prose — a task DISCUSSING the superseded category (e.g. naming the `superseded-capability`
 *  checker, an inline cross-reference to a `**SUPERSEDED by…**` roadmap, or this task body's own
 *  被取代 column) — is NOT a marker: position-based judgment (hard-rule ②), mirroring
 *  PARKED_MARKER_RE. The line-start + optional-blockquote anchor distinguishes the actual marker from
 *  any inline mention (a mid-sentence `**SUPERSEDED**` documenting the regex itself must not mark its
 *  task superseded — the 2026-08-13 self-flagging of this task's own Evidence text). */
export const SUPERSEDED_MARKER_RE = /^\s*(?:>\s*)?\*\*SUPERSEDED\b/im;

/** Task-level RETREATED / 搁置 marker (tasks/gap-retreated-state-not-mechanized): a LINE-START bold
 *  `**RETREATED`, optionally inside a blockquote — the mechanical "retreated / shelved" state a task
 *  carries after a load-induced retreat (done→ready rollback that must NOT be re-dispatched until the
 *  fix-scope gate lands). Position-based (hard-rule ②), mirroring SUPERSEDED_MARKER_RE: the
 *  line-start + optional-blockquote anchor distinguishes the actual marker from any inline mention (a
 *  prose sentence naming "retreated" — e.g. this task's own Finding — is NOT a marker; only the bold
 *  line-start form marks the task shelved). Un-shelving (解除搁置) = removing the marker line, which
 *  restores dispatchability. */
export const RETREATED_MARKER_RE = /^\s*(?:>\s*)?\*\*RETREATED\b/im;

// ── LANDING-BLOCKED signal (tasks/gap-landing-blocked-invisible-to-dispatch-criteria) ───────────────
// The dispatch criterion (`dispatchable_disjoint >= cap`) answers ONLY "are there ≥cap mutually-
// disjoint candidates" (the touches-conflict graph, grep-verified: it reads NO merge/landing state).
// slot-refill measures slot release. So criterion_met=True stays True when landing is STRUCTURALLY
// blocked (AC17 catch-up: develop/integration frozen ~2h at a stale commit while master has un-migrated
// commits) — "dispatchable visible, landable invisible" (the heartbeat-vs-consciousness instance:
// the criterion has no basis yet still answers). This axis adds landing VISIBILITY next to
// criterion_met: when develop is behind master by ≥ behindThreshold AND the merge target (integration)
// has been frozen (no commit for > stalenessMs), it reports landing_blocked:true with a reason — the
// ready pool then says "dispatchable candidates exist, BUT landing is blocked", never "has candidates
// = healthy". It is a SIGNAL, not a gate: landing_blocked does NOT stop dispatch (AC4 negative control
// = normal landing never false-reports); the dispatch decision stays criterion-driven.

/** Landing-blocked staleness window: the merge target (integration) is "frozen" when it has received
 *  no commit within this window. Matches the AC17 catch-up scenario (develop/integration frozen ~2h
 *  at a stale commit). The 20-25 min tick cadence leaves ample headroom — normal operation (tasks
 *  landing on integration) never reaches it. */
export const LANDING_STALENESS_MS_DEFAULT = 2 * 60 * 60 * 1000; // 2h

/** How far develop must be behind master before a landing-block is flagged. master's release role is
 *  EMPTY in quay (no release flow) — ANY commit on master that develop lacks is an un-migrated
 *  anomaly, so the default is 1. Exposed for single-line downstreams where master may legitimately
 *  diverge (pass a higher threshold / master==develop to disable). */
export const LANDING_BEHIND_THRESHOLD_DEFAULT = 1;

/** Pure landing-blocked decision — unit-tested, no git. All inputs mechanical:
 *  @param {object} i
 *  @param {number} i.developBehindMaster   commits reachable from master but not develop
 *                                         (`git rev-list --count develop..master`); 0 when unknown
 *  @param {number|null} i.integrationStalenessMs ms since the last commit on integration; null when
 *                                         the ref does not exist (single-line downstream ⇒ never frozen)
 *  @param {number} i.now                   epoch ms (injected for testability)
 *  @param {number} [i.stalenessMs]         freeze window (default LANDING_STALENESS_MS_DEFAULT)
 *  @param {number} [i.behindThreshold]     min behind-master commits (default 1)
 *  @returns {{ landing_blocked: boolean, reason: string|null }}
 */
export function computeLandingBlocked({ developBehindMaster, integrationStalenessMs, now, stalenessMs = LANDING_STALENESS_MS_DEFAULT, behindThreshold = LANDING_BEHIND_THRESHOLD_DEFAULT }) {
  const behind = developBehindMaster >= behindThreshold;
  const frozen = integrationStalenessMs !== null && integrationStalenessMs > stalenessMs;
  if (behind && frozen) {
    return {
      landing_blocked: true,
      reason:
        `landing-blocked: develop is ${developBehindMaster} commit(s) behind master and integration ` +
        `has had no commit for ${Math.round(integrationStalenessMs / 1000)}s (frozen) — AC17 catch-up incomplete`,
    };
  }
  return { landing_blocked: false, reason: null };
}

/** FAIL-SAFE git read: `git rev-list --count <range>` → count, or null when the refs don't exist /
 *  root isn't a git repo (a missing ref / non-git test workspace is NOT landing-blocked). */
export function readGitRevCount(root, range) {
  try {
    const out = gitExec("rev-count", ["-C", root, "rev-list", "--count", range], {
      encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"],
    });
    const n = Number.parseInt(out.trim(), 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** FAIL-SAFE git read: epoch-ms of the last commit on `ref` (`git log -1 --format=%ct`), or null when
 *  the ref doesn't exist / root isn't a git repo. null ⇒ staleness unknown ⇒ NOT frozen (fail-safe: a
 *  single-line downstream without an integration ref never reports landing-blocked). */
export function readLastCommitMs(root, ref) {
  try {
    const out = gitExec("last-commit", ["-C", root, "log", "-1", "--format=%ct", ref], {
      encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"],
    });
    const sec = Number.parseInt(out.trim(), 10);
    return Number.isFinite(sec) ? sec * 1000 : null;
  } catch {
    return null;
  }
}

/** Detect landing-blocked from the two-line branch model's git state (fail-safe: any missing ref /
 *  non-git root ⇒ not blocked). `develop` / `integration` / `master` are the CONFIGURED ref names —
 *  a single-line downstream passes master/master/master and this never fires (develop..master is
 *  empty). */
export function detectLandingBlocked(root, { develop = "develop", integration = "integration", master = "master", stalenessMs = LANDING_STALENESS_MS_DEFAULT, behindThreshold = LANDING_BEHIND_THRESHOLD_DEFAULT, now = Date.now() } = {}) {
  const developBehindMaster = readGitRevCount(root, `${develop}..${master}`);
  const lastIntegrationCommitMs = readLastCommitMs(root, integration);
  return computeLandingBlocked({
    developBehindMaster: developBehindMaster ?? 0,
    integrationStalenessMs: lastIntegrationCommitMs === null ? null : now - lastIntegrationCommitMs,
    now,
    stalenessMs,
    behindThreshold,
  });
}

// ── MERGE-WORKTREE SURFACE (tasks/gap-dispatch-gate-blind-to-inflight-merge-worktree) ─────────────
// The dispatch gate's touches-overlap judgment used to cover only in-flight TASK worktrees (the peer
// set slot-refill/ready-pool-check rank against) — a worktree where a MERGE is in flight holds a
// conflict surface (`git -C <wt> diff --name-only HEAD`, the merge's uncommitted surface) that was
// STRUCTURALLY invisible: outer deferred tasks that collide with the merge surface got dispatched
// anyway by the inner's slot-refill (the vhs-merge coordination accident: `deferred` showed only
// `peer <task>` reasons, none naming the merge worktree). These helpers surface merge-in-flight
// worktrees + their conflict surfaces so the touches-overlap judgment — slot-refill's step-4 check
// AND ready-pool-check's dispatchable_disjoint criterion — can include them. Fail-soft throughout:
// a non-git root / unreadable worktree list ⇒ [] (never a fabricated block from an unavailable
// source — hard rule 5: absent evidence is not a verdict).

/** True when `wtPath`'s index has unmerged entries — the `UU` state git leaves during a CONFLICTED
 *  merge (a real merge with conflicts writes stages 1/2/3 into the index; `git ls-files -u` lists
 *  them). This is the AC3 negative-control shape. Fail-soft: any git failure ⇒ false. */
export function hasUnmergedEntries(wtPath) {
  try {
    const out = gitExec("unmerged-entries", ["-C", wtPath, "ls-files", "-u"], {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
    });
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

/** The git dir of a worktree WITHOUT spawning git: a linked worktree's `<path>/.git` is a FILE
 *  containing `gitdir: <abs path>`; the main checkout's is a directory. Returns null when unreadable
 *  (caller falls back to the previous behaviour rather than fabricating an answer). */
export function worktreeGitDir(wtPath) {
  try {
    const dotGit = path.join(wtPath, ".git");
    if (fs.statSync(dotGit).isDirectory()) return dotGit;
    const text = fs.readFileSync(dotGit, "utf8").trim();
    const m = /^gitdir:\s*(.+)$/m.exec(text);
    return m ? path.resolve(wtPath, m[1].trim()) : null;
  } catch {
    return null;
  }
}

/** True when a git MERGE is in progress in `wtPath` — the MERGE_HEAD file exists (`git merge` writes
 *  it from the start of the merge, before any conflict resolution). A worktree mid-merge is exactly
 *  the "merge 中的 worktree" whose uncommitted surface is a conflict surface for new dispatches.
 *
 *  ⛔ ZERO GIT PROCESSES (gap-anchor-polling-git-fork-storm): this used to be
 *  `git -C <wt> rev-parse --git-path MERGE_HEAD` — ONE git fork PER WORKTREE, and the merge-surface
 *  scan calls it for EVERY open worktree on the host (measured 2026-11-06: 77 worktrees ⇒ 77
 *  `git rev-parse` forks per ready-pool-check call, 77 more for `ls-files -u`). `rev-parse
 *  --git-path` only RESOLVES the path; the path is derivable from `<wt>/.git` by the documented
 *  linked-worktree layout, so the resolution itself was pure fork cost. */
export function mergeHeadPresent(wtPath) {
  const gitDir = worktreeGitDir(wtPath);
  if (gitDir === null) return false; // unreadable worktree ⇐ not a merge (the pre-fix fail-soft answer)
  return fs.existsSync(path.join(gitDir, "MERGE_HEAD"));
}

/** True when a git MERGE is in flight in `wtPath` — MERGE_HEAD present OR unmerged (`UU`) entries.
 *  The union is deliberate: MERGE_HEAD catches an in-progress merge before conflicts are detected;
 *  unmerged entries catch a conflicted merge even if MERGE_HEAD has been removed (the negative-control
 *  shape). A task worktree without a merge in progress carries neither ⇒ never flagged.
 *
 *  ⛔ The `ls-files -u` fork is the EXPENSIVE half and is now reached only when MERGE_HEAD is absent
 *  AND the worktree is not known-dead (see `resolveMergeWorktreeSurfaces`'s liveness-first order):
 *  a dead worktree never contributes a surface, so probing its index was pure fork cost. */
export function isMergeWorktree(wtPath) {
  return mergeHeadPresent(wtPath) || hasUnmergedEntries(wtPath);
}

/** The merge's CONFLICT surface: the repo-relative paths of the unmerged (`UU`) index entries —
 *  `git -C <wt> ls-files -u`, deduped to one entry per conflicted path (not one per stage 1/2/3).
 *  NARROWED from the former `git diff --name-only HEAD` (gap-merge-worktree-surface-lacks-liveness-
 *  overbroad AC3): a conflicted merge's full HEAD delta also listed every cleanly-merged change, so
 *  a dead 3-file conflict read as a 121-file surface and locked out the whole dispatch pool. The
 *  surface is now ONLY the true conflict paths. Repo-relative. Fail-soft: git failure ⇒ []
 *  (never a fabricated surface). */
export function unmergedConflictPaths(wtPath) {
  try {
    const out = gitExec("conflict-paths", ["-C", wtPath, "ls-files", "-u"], {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"],
    });
    const files = new Set();
    for (const line of out.split("\n")) {
      if (!line) continue;
      const tab = line.indexOf("\t");
      const p = tab >= 0 ? line.slice(tab + 1) : line;
      if (p) files.add(p);
    }
    return [...files];
  } catch {
    return [];
  }
}

/** PURE core: resolve open-worktree listings to merge conflict surfaces, applying the liveness
 *  DIRECT quantity. The worktree list / merge predicate / conflict-file enumerator / liveness facts
 *  are all INJECTED so tests exercise the resolution without faking git or /proc;
 *  `computeMergeWorktreeSurfaces` is the production wiring. A worktree contributes a surface only
 *  when it is (a) not the main checkout, (b) mid-merge (`isMerge`), (c) NOT dead (liveness), and
 *  (d) a non-empty conflict surface (`conflictFiles`).
 *  @param {Array<{path:string, branch:string|null}>} worktrees from listWorktrees (inject in tests)
 *  @param {object} o
 *  @param {string} o.root main checkout root (the main worktree is excluded)
 *  @param {(wtPath:string) => boolean} [o.isMerge] injected merge-in-flight predicate (default isMergeWorktree)
 *  @param {(wtPath:string) => string[]} [o.conflictFiles] injected conflict-surface enumerator (default unmergedConflictPaths)
 *  @param {(wt:{path:string, branch:string|null}) => ({hasLiveProcess:boolean, lastCommitMs:number|null})|null|undefined} [o.liveness]
 *         injected per-worktree liveness facts; null (default) ⇒ every worktree is alive (pre-fix).
 *  @param {number} [o.nowMs] fixed "now" for hermetic staleness tests (default Date.now())
 *  @param {number} [o.staleMs] the staleness threshold (default INFLIGHT_WORKTREE_STALE_MS)
 *  @returns {Array<{name:string, path:string, files:string[]}>} live mid-merge conflict surfaces
 */
export function resolveMergeWorktreeSurfaces(worktrees, {
  root,
  isMerge = isMergeWorktree,
  conflictFiles = unmergedConflictPaths,
  liveness = null,
  nowMs = Date.now(),
  staleMs = INFLIGHT_WORKTREE_STALE_MS,
} = {}) {
  const mainRoot = root ? path.resolve(root) : null;
  const out = [];
  for (const wt of worktrees || []) {
    if (!wt || !wt.path) continue;
    if (mainRoot !== null && path.resolve(wt.path) === mainRoot) continue; // main checkout, not a merge worktree
    // LIVENESS (AC2) — evaluated BEFORE the merge probe (gap-anchor-polling-git-fork-storm): a DEAD
    // mid-merge worktree (zero live processes + stale HEAD commit — the exited-not-landed
    // merge-develop half-failure shape) must not present a conflict surface, else a dead 3-file
    // conflict locks out the whole dispatch pool. Since a dead worktree contributes NOTHING, probing
    // its index first was pure fork cost: `isMerge` runs `git ls-files -u` (a spawn) for every
    // worktree that is not MERGE_HEAD, i.e. for every dead one. Ordering the cheap /proc fact first
    // is observationally identical (the surface set is the same) and bounds the forked half to the
    // worktrees that can actually contribute.
    const lv = liveness ? liveness(wt) : null;
    if (isDeadInFlightWorktree(lv, nowMs, staleMs)) continue;
    if (!isMerge(wt.path)) continue;
    const files = conflictFiles(wt.path);
    if (files.length === 0) continue; // a merge with no conflict surface blocks nothing
    out.push({ name: path.basename(wt.path), path: wt.path, files });
  }
  return out;
}

/** `{ path -> lastCommitMs }` for every open worktree, from ONE `for-each-ref` (+ at most ONE
 *  `git log --no-walk` for detached HEADs). ⛔ Replaces the per-worktree
 *  `lastCommitMsOfWorktree()` (one git fork EACH — 77 forks per ready-pool-check call on the
 *  2026-11-06 host). The worktree's HEAD is read off DISK (`<gitdir>/HEAD`, an fs read), the branch
 *  tip times come from the single ref listing, and only the OIDs that are not branch tips (detached
 *  worktrees) need the second call. Unreadable ⇒ an empty map ⇒ `lastCommitMs` unknown ⇒ the
 *  conservative "alive" the old null produced. */
export function worktreeLastCommitMsMap(root, worktrees) {
  const out = new Map(); // worktree path -> ms (or absent = unknown)
  const byBranch = new Map(); // refs/heads/x -> ms
  try {
    const r = gitExec("ref-committer-dates", ["-C", root, "for-each-ref", "--format=%(refname)%00%(committerdate:unix)"], {
      encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of r.split("\n")) {
      const [ref, secs] = line.split("\0");
      const n = Number(secs);
      if (ref && Number.isFinite(n)) byBranch.set(ref, n * 1000);
    }
  } catch { /* unreadable refs ⇒ unknown */ }
  const detachedOids = new Map(); // oid -> [worktree path]
  for (const wt of worktrees || []) {
    if (!wt || !wt.path) continue;
    const gitDir = worktreeGitDir(wt.path);
    let head = null;
    try { head = gitDir ? fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim() : null; } catch { head = null; }
    if (!head) continue;
    const ref = /^ref:\s*(.+)$/.exec(head);
    if (ref) {
      const ms = byBranch.get(ref[1].trim());
      if (ms !== undefined) out.set(wt.path, ms);
    } else if (/^[0-9a-f]{40,64}$/.test(head)) {
      const list = detachedOids.get(head) || [];
      list.push(wt.path);
      detachedOids.set(head, list);
    }
  }
  if (detachedOids.size > 0) {
    try {
      const r = gitExec("detached-committer-dates", ["-C", root, "log", "--no-walk=unsorted", "--format=%H %ct", ...[...detachedOids.keys()]], {
        encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of r.split("\n")) {
        const [oid, secs] = line.trim().split(/\s+/);
        const n = Number(secs);
        if (!oid || !Number.isFinite(n)) continue;
        for (const p of detachedOids.get(oid) || []) out.set(p, n * 1000);
      }
    } catch { /* unknown */ }
  }
  return out;
}

/** Enumerate the conflict surfaces of all in-flight MERGE worktrees under `root`. The MAIN checkout
 *  itself is excluded — the outer's own hot-file edits in the main tree are the SEPARATE
 *  `--outer-inflight` occupancy axis (fast-mode-loop-tick.md step 3b), not a merge surface. Returns
 *  `[{ name, path, files }]`: `name` is the worktree basename (the identifier the deferred reason
 *  names), `path` its absolute path, `files` the unmerged-conflict surface (non-empty). A DEAD
 *  mid-merge worktree (zero live processes + stale commit) contributes nothing (liveness, AC2).
 *  Fail-soft: non-git root / unreadable worktree list / empty surface ⇒ [] — never a fabricated
 *  block.
 *
 *  ⛔ FORK BUDGET (gap-anchor-polling-git-fork-storm): this scan used to fork 2 git processes per
 *  OPEN WORKTREE on the host (`rev-parse --git-path MERGE_HEAD` + `ls-files -u`), plus one
 *  `git log -1` per dead worktree for liveness — O(worktrees), not O(tasks), and the host's
 *  worktree count grows without bound (measured 2026-11-06: 77 worktrees ⇒ 168 git forks per
 *  `ready-pool-check` call, 92% of its total). Now: MERGE_HEAD is an fs read, liveness times come
 *  from `worktreeLastCommitMsMap` (2 forks total), and `ls-files -u` is reached only for the
 *  LIVE worktrees that lack MERGE_HEAD. */
export function computeMergeWorktreeSurfaces(root) {
  const worktrees = listWorktrees(root);
  // Enumerate live processes ONCE (shared across every worktree) — the /proc scan is the cost, and
  // it must not be re-done per worktree (same as concurrent-batch-scheduler's computeInFlightWorktreeTouches).
  const procs = enumerateProcs();
  const lastCommitMs = worktreeLastCommitMsMap(root, worktrees);
  return resolveMergeWorktreeSurfaces(worktrees, {
    root,
    liveness: (wt) => ({
      hasLiveProcess: procs.some((p) => p.state !== "Z" && cwdUnder(p.cwd, wt.path)),
      // ABSENT (not null) for a worktree whose HEAD time could not be resolved; `isDeadInFlightWorktree`
      // treats unknown as alive, which is the conservative direction it already documented.
      lastCommitMs: lastCommitMs.has(wt.path) ? lastCommitMs.get(wt.path) : null,
    }),
  });
}

/** The merge-worktree arm of the touches-overlap judgment — the DEFERRED-REASON DISTINCTION (AC2):
 *  a candidate's parsed touches vs every in-flight merge worktree's conflict surface. Returns
 *  `{ blocked, name }`: `name` is the merge worktree basename when the candidate's touches overlap
 *  its surface (the caller builds the reason `touches-overlap-in-flight (merge-worktree <name>)`),
 *  `null` when no merge surface blocks it (the PEER arm then applies — peer reasons stay distinct,
 *  never silently conflated). Uses the SAME checkTouchesPair the peer arm uses, with the merge
 *  surface as a synthetic parsed-touches side (`hasSection: true, globs: files` — concrete paths
 *  always participate whether or not they exist on disk, the declared-path rule). */
export function mergeSurfaceBlock(parsed, surfaces, expand) {
  for (const s of surfaces || []) {
    if (!Array.isArray(s.files) || s.files.length === 0) continue;
    const surfaceParsed = { hasSection: true, globs: s.files };
    if (!checkTouchesPair(parsed, surfaceParsed, expand).disjoint) {
      return { blocked: true, name: s.name };
    }
  }
  return { blocked: false, name: null };
}

// ── Value-prioritization relevance signal (tasks/gap-value-prioritization-has-no-mechanism) ─────────
// The "which of the N todos matters most" question gets a MECHANICAL answer (no human scoring, AC3).
// Four signal sources, all mechanical:
//   strategic     — body references a written strategic question: the orchestration/ strategic-doc
//                   naming convention FINDING-* / SYNTHESIS-* / SPEC-* / REVIEW-cadence (grep).
//   blocking      — dependency reverse edges: the task is a parent (children non-empty) OR is named
//                   as `parent:` by another task OR is listed in another task's `depends_on` (the
//                   depends_on reverse-edge, gap-value-priority-signal-degraded-to-1-over-cost AC1) —
//                   landing it unblocks that dependent.
//   consolidating — SUBTRACTION/CONSOLIDATION merit (gap-dispatch-value-has-no-consolidation-axis):
//                   the task declares `extra.consolidates: N` (N = the number of duplicate
//                   implementations it consolidates away). A MECHANICAL FRONTMATTER declaration, NOT
//                   body prose — a task that merely SAYS it consolidates in prose gets NO weight (the
//                   negative control that keeps this axis from becoming a second STRATEGIC_REF_RE
//                   keyword match). Read via readConsolidates (task.extra).
//   cost          — declared Touches scale (parseTouches glob count; a MISSING Touches section is
//                   unknown scope, treated as high cost — the same conservative stance the dispatch
//                   gate takes: no usable Touches collides with everything).
// value = strategic*STRATEGIC_WEIGHT + blocking*BLOCKING_WEIGHT + consolidating*CONSOLIDATION_WEIGHT
//       + costBenefit(1/cost capped at 1).
// The consolidation axis is BINARY (consolidating = extra.consolidates > 0), not scaled by the
// declared magnitude N — the magnitude is reported (for post-landing reverse-verification of the
// net-deleted implementation count) but multiplying value by N would make it unbounded and gameable
// (a task could claim consolidates: 99999). CONSOLIDATION_WEIGHT = 1 is the MINIMAL weight that makes
// EVERY consolidating task (however wide — costBenefit → 0) outrank EVERY pure-cost task (however
// narrow — costBenefit 1), which is exactly the starvation this axis fixes (a 120-touch consolidation
// read 1/120 = 0.008 and was 40× below a 3-touch guard's 1/3); it is the dominance requirement, not a
// fabricated magnitude, and AC4 confirms it against real ordering. It sits STRICTLY below blocking
// (min 2) and strategic (min 4) — consolidation re-ranks WITHIN the non-traceable, non-blocking
// class instead of displacing the "unblocks a dependent" priority. Sort is value desc (stable by id
// asc). Output to JSON as `top_relevance` (the --top N todo query) + `ready_relevance` (the ready
// pool, "who to dispatch next" — AC6). The existing gap-* > DIR-* / disjointness promotion ORDER is
// untouched (AC4).
// gap-value-priority-signal-degraded-to-1-over-cost AC1 — the strategic axis取数 bug: the old regex
// required a literal hyphen after the strategic-doc prefix (`SPEC-`), so a body that references the
// strategic doc as `SPEC §11 阶段 2` (the pilot's actual reference form — the SPEC doc is cited by
// section, not by hyphenated filename) read strategic N. Word-boundary matching catches BOTH forms:
// `SPEC §11` (space+section) and `SPEC-per-task-suite-verification-2026-08-13.md` (hyphenated doc
// name). Still case-sensitive (a lowercase `spec` in prose is not a strategic-doc reference).
export const STRATEGIC_REF_RE = /\b(?:SPEC|FINDING|SYNTHESIS)\b|REVIEW-cadence/;
export const STRATEGIC_WEIGHT = 4;
export const BLOCKING_WEIGHT = 2;
// gap-dispatch-value-has-no-consolidation-axis — the SUBTRACTION/CONSOLIDATION axis weight. See the
// value-function comment above for the calibration rationale (minimal weight that lifts a
// consolidating task above EVERY pure-cost task, keeping the strict chain blocking(2) > consolidation
// (1) > costBenefit(≤1)). NOT scaled by the declared N — binary (consolidating Y/N).
export const CONSOLIDATION_WEIGHT = 1;

// ── SUITE-BLOCKING signal (tasks/gap-ready-relevance-blind-to-suite-blocking-signal) ────────────────
// computeRelevance's `blocking` axis used to read ONLY static parent/children dependency — a defect
// that was consecutively red-ing the FULL SUITE (verification-round.jsonl `state: red` rows) ranked
// value 0.25 / position 7 with blocking:false, so the inner's slot-refill never picked it. This
// signal adds the "currently blocking the suite" axis: a task whose `## Touches` hits the failure
// file(s) of a ≥N-consecutive-red window gets `blocking` flipped true + a value bonus so it jumps
// the dispatch queue. Sources are the two .quay ledgers the outer already writes:
//   <root>/.quay/verification-round.jsonl — one line per full-suite run (state/reason/round…)
//   <root>/.quay/full-suite-state.json    — the LATEST run, carries failures[] (file/line)
// The signal is a RECOMMENDER axis (never a gate): it only re-ranks ready_relevance / slot-refill
// recommended — dispatch decisions stay criterion-driven.
export const SUITE_BLOCKING_WEIGHT = 2;

/** Minimum consecutive red rounds before a suite-blocking signal fires (the Contract band:
 *  连续 ≥3 轮红同一 Touches 命中 ⇒ blocking true). */
export const RED_WINDOW_MIN_DEFAULT = 3;

// The shape-aware JUDGE — `detectShape`, `artifactsComplete`, and the `sectionNonWsLength` helper it
// used — now lives ONCE in packages/quay/src/kernel/task-shape-artifacts.ts (imported + re-exported
// at the top of this file). The second hand-kept copy that used to sit here is gone
// (gap-ready-check-duplicated-algorithm-store-vs-ready-pool-check). Note the `extractSection` still
// imported below from ./task-schema.ts is a different concern (this file's own AC/DoD checkbox and
// shape-heading reading); it matches its heading LITERALLY — the function escapes the heading itself
// (task gap-extract-section-heading-interpolated-unescaped-into-regexp) — so callers pass the raw
// registered heading (`## AC (draft)` matches literally) and must NOT pre-escape (that would
// double-escape the backslashes and break the match).

/** Kind classification by task-id prefix: `gap-*` defects > `DIR-*` capabilities > other. */
export function classifyKind(id) {
  if (/^gap[-_]/i.test(id)) return "gap";
  if (/^DIR[-_]/i.test(id)) return "dir";
  return "other";
}

export function kindOrder(kind) {
  return kind === "gap" ? 0 : kind === "dir" ? 1 : 2;
}

// ── COMMIT-TRACE work-landed signal (tasks/gap-nyf-branch-existence-vs-commit-trace) ──────────────
// The not-yet-flipped criterion's existing workLanded signals depend on TRANSIENT or narrow artifacts:
// the task/<id> branch existing+unmerged (a branch merged+DELETED makes that signal vanish), and the
// git-history signal hardcoded to `master` (STALE under the two-line branch model — master..integration
// = 2224 on 2026-08-11, so integration-landed commits are invisible to it). Both hide "work already
// landed, still ready" tasks — the 16 phantom ready tasks (2026-08-11), each verified via
// `git log --all | grep -E "inner: <id>|fan-in: task/<id>"`. The COMMIT-TRACE signal is PERSISTENT:
// commit SUBJECTS survive branch deletion, and reading `--all` covers the two-line model's integration
// fan-in that a stale `master` misses. A commit whose subject names the task in one of the live commit
// conventions —
//   `inner: <id> …`                 (the inner executor's implementation commit)
//   `fan-in: task/<id> …` / `merge: fan-in task/<id> …` / `merge: fan-in <id> …`
//                                  (the outer's fan-in merge of the task branch)
// — is a durable record that the task was DISPATCHED and its work committed ⇒ it is "work landed, not
// yet flipped" (waiting fan-in or already merged), NEVER fresh dispatchable work.

/** ONE `git log --all` pass for commit SUBJECTS (the commit-trace signal needs no path data — subjects
 *  alone carry the inner:/fan-in: convention). `--all` covers integration + develop + master + any live
 *  task branch, so a task whose work landed on integration (invisible to a stale `master`) is still
 *  caught. Fail-closed: any git failure / non-git root ⇒ empty array (never a positive from an
 *  unavailable source). Called ONCE per analyzeTasks (the pool scan), never per task. */
export function buildCommitTraceIndex(repoRoot) {
  try {
    const out = gitExec("commit-trace", ["log", "--all", "--format=%s"], {
      cwd: repoRoot, encoding: "utf8", timeout: 15_000, maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

/** True when a commit subject records the task's work in one of the live commit conventions.
 *  Position-based (CLAUDE.md hard rule 2): the task id must appear as a DELIMITED word after the
 *  `inner: ` / `fan-in: task/` / `fan-in ` prefix — a subject that merely mentions the id elsewhere
 *  (e.g. an `outer:` closure commit listing many ids) is NOT a trace. The four forms cover the
 *  observed real formats: `inner: <id>`, `fan-in: task/<id>`, `merge: fan-in task/<id>`, and the bare
 *  `merge: fan-in <id>` (no `task/` prefix, e.g. gap-manager-tick-core-exclusion-now-inert-after-c9-fix). */
export function commitSubjectTracesTask(subject, taskId) {
  return wordMatch(subject, `inner: ${taskId}`)
    || wordMatch(subject, `fan-in: task/${taskId}`)
    || wordMatch(subject, `fan-in task/${taskId}`)
    || wordMatch(subject, `fan-in ${taskId}`);
}

/** Batched commit-trace check: true when ANY subject in the analyzeTasks-built index traces the task. */
export function commitTraceLanded(taskId, subjects) {
  return subjects.some((s) => commitSubjectTracesTask(s, taskId));
}

// gap-ready-pool-completion-checkboxes-shape-aware — the not-yet-flipped criterion's "AC 无未勾项"
// conjunct (gap-ready-pool-commit-trace-subject-not-proof-of-done) and the A9 population split
// (gap-ready-pool-nyf-split-backlog-vs-contradiction) must SEE the task's ACTUAL completion checkboxes.
// The old `extractSection(body, "Acceptance Criteria")` misses the `## AC` / `## AC（draft）` / `## AC
// (draft)` / `## DoD（draft）` headings that real finding-shape gap-* tasks use (same draft-heading
// family the author→ready gate's SHAPE_SECTIONS already recognizes) — a task judged "landed" with open
// checkboxes under those headings got total=0 (the no-AC fallback) and was silently swallowed. Reuse
// the shape-aware heading registry so "AC 无未勾项" means what the task body actually declares.
function extractSectionByShape(body, kind) {
  const literal = kind === "ac" ? "Acceptance Criteria" : "Definition of Done";
  const shape = detectShape(body);
  const spec = SHAPE_SECTIONS[shape];
  const headings = spec ? spec[kind] : [];
  // Try the shape's registered headings (covers `## AC` / `## AC（draft）` / `## AC (draft)` for the
  // finding shape), then the literal full heading as a fallback (a task with NO shape-defining heading
  // — unknown shape — still has its `## Acceptance Criteria` section read; the no-AC fallback must not
  // fire on a task that HAS checkboxes under a shape-less heading).
  for (const h of [...headings, literal]) {
    const sec = extractSection(body, h);
    if (sec !== null) return sec;
  }
  return null;
}

/** Extract the text of each UNCHECKED checkbox ITEM in a section (`- [ ]` / `- [~]`; `[x]`/`[X]` are
 *  checked, `[~]` counts as unchecked matching the gate semantics).
 *
 *  MULTI-LINE ITEMS (gap-unchecked-item-multiline-annotation): this used to match ONE PHYSICAL LINE
 *  (`/^\s*-\s+\[[^xX]\]\s+(.+)$/gm`), so an item written as a checkbox line plus indented
 *  continuation lines was truncated at its first line. That mattered because `（待外部）` is a
 *  POSITION judgment (it must sit at the END of the item, see isExternalVerificationItem): an
 *  annotation on the continuation line was invisible ⇒ a genuinely external item read as
 *  `（待本任务）`. Production reading 2026-12-13T16:04 — two real tasks
 *  (gap-adopted-orphan-reason-carries-fan-in-attribution @ c266bcad8,
 *  gap-baseline-red-unevaluable-reason-carries-rerun-status @ 9450c2775) were parked needs-human by
 *  the promotion judge with their annotation stranded on a continuation line. The item now spans its
 *  whole list entry: the checkbox line plus every following line, stopping at the next checkbox line,
 *  a heading, a blank line, or the section end. Lines are trimmed and joined with "\n", so the END of
 *  the item stays the END of its LAST line — the position contract is NOT widened (an annotation with
 *  a word after it, or in a middle continuation line, still fails). The counts are a DIFFERENT path
 *  (countAcCheckboxes, kernel single source) and are deliberately untouched by this change. */
const CHECKBOX_LINE = /^\s*-\s+\[(.)\](?:\s+(.*))?$/;
const HEADING_LINE = /^\s*#{1,6}\s/;
const BLANK_LINE = /^\s*$/;

function uncheckedItems(section) {
  if (!section) return [];
  const items = [];
  let current = null;
  const flush = () => {
    if (current === null) return;
    const text = current.join("\n").trim();
    if (text) items.push(text);
    current = null;
  };
  for (const line of section.split(/\r?\n/)) {
    const box = CHECKBOX_LINE.exec(line);
    if (box) {
      flush();
      // `[x]`/`[X]` are CHECKED: they CLOSE an item but never open one. `[~]` and `[ ]` are unchecked.
      if (!/[xX]/.test(box[1])) current = [box[2] ?? ""];
      continue;
    }
    if (HEADING_LINE.test(line) || BLANK_LINE.test(line)) {
      flush();
      continue;
    }
    if (current !== null) current.push(line.trim());
  }
  flush();
  return items;
}

/** Count the task's SELF-DECLARED completion checkboxes (AC + DoD sections, shape-aware heading
 *  recognition). `checked === total` ⟺ "AC 无未勾项" (every completion box the task body declares is
 *  ticked). A task judged "landed" with unchecked boxes here is a CONTRADICTION (乙), not backlog (甲)
 *  — UNLESS every unchecked box is annotated `（待外部）` (see isExternalVerificationItem), the
 *  awaiting-verification shape. `uncheckedItems` carries the unchecked item TEXTS so the workLanded arm
 *  can judge their DECLARED nature (all external ⇒ awaiting-verification; any implementation ⇒ NOT
 *  landed, stays dispatchable). Exported for slot-refill's LANDED-IMPLEMENTATION completion gate
 *  (gap-slot-refill-recommends-landed-code-complete-tasks — the same shape-aware counter, single
 *  source: the literal-heading extractSection is exactly why all-checked phantom tasks under `## AC`
 *  were NOT caught). */
export function countCompletionCheckboxes(body) {
  const acSection = extractSectionByShape(body, "ac");
  const dodSection = extractSectionByShape(body, "dod");
  const ac = countAcCheckboxes(acSection);
  const dod = countAcCheckboxes(dodSection);
  // sectionFound (gap-ac47-completion-predicate-consumer-fail-closed, AC1/AC4): FALSE when EITHER the
  // AC or DoD section is ABSENT / UNRECOGNIZED (extractSectionByShape null). When a section is
  // absent, its count is NaN (countAcCheckboxes fail-closed), so `total/checked/unchecked` are NaN —
  // every aggregate consumer (isLandedCodeComplete / isBodyLanded / notYetFlipped) fails "complete/
  // landed" structurally. `sectionFound` is the explicit, distinguishable read for consumers that
  // check it directly (the flip-done gate refuses on sectionFound:false). A section PRESENT but with
  // ZERO checkboxes stays `total: 0` + sectionFound:true — the "段存在且零未勾" state, distinct from
  // "段不存在".
  return {
    total: ac.total + dod.total,
    checked: ac.checked + dod.checked,
    unchecked: ac.unchecked + dod.unchecked,
    uncheckedItems: [...uncheckedItems(acSection), ...uncheckedItems(dodSection)],
    acSectionFound: ac.sectionFound,
    dodSectionFound: dod.sectionFound,
    sectionFound: ac.sectionFound && dod.sectionFound,
  };
}

// gap-ready-pool-remaining-external-vs-implementation (HUMAN mechanism ruling, 2026-08-12): the
// workLanded arm's "verification-window done-flip" leniency used to be a RATIO (acRatio > 0.5), which
// could not distinguish "the remaining unchecked boxes depend only on EXTERNAL events (full suite
// green / outer verification-round)" from "the remaining unchecked boxes include this task's OWN
// implementation/evidence" — the gap-cli-import-refactor misfire (AC 5/5 + DoD 4/4 = 5/9 = 55.6% >
// 50%: the DoD still carried the run()/shell golden-replay EVIDENCE — real remaining implementation —
// yet it was excluded as "landed"). The human ruling REPLACES the ratio (and ANY wording heuristic —
// 判据只读注解、不猜) with a DECLARED annotation: the task AUTHOR writes the remaining-item nature at
// the END of each unchecked item; the criterion only READS the annotation, never guesses.
//
// Judgment contract (the ruling):
//  1. POSITION: the annotation lives at the END of the item text (position-based judgment, hard rule 2).
//  2. CLOSED ENUM (enumerate, never boolean — hard rule 3): `（待外部）` / `（待本任务）`.
//       （待外部）   depends only on an EXTERNAL event (suite green / outer verification / someone's merge)
//       （待本任务）  this task's OWN implementation/evidence to produce
//  3. FAIL-CLOSED: an UNANNOTATED unchecked item defaults to 待本任务 — if the default were 待外部, a
//     missing annotation = wrongly landed = today's 5-swallowed-tasks defect recurs.
//  4. awaiting-verification ⟺ EVERY remaining unchecked item is annotated `（待外部）`; ANY （待本任务）
//     or unannotated item ⇒ stays ready (dispatchable).
//  5. The >50% ratio branch is DELETED — its function is taken over by the annotation (a declared
//     signal, never a guessed ratio).
//
// SENTENCE TERMINATOR AFTER THE ANNOTATION (gap-meta-isexternalverificationitem, 2026-12-07): the
// annotation is often written as the tail of a full SENTENCE — `… verdict=pass（待外部）。` — and the
// old `/（待外部）\s*$/` read the closing `。` as CONTINUATION TEXT, i.e. "unannotated". Production
// reading: `tasks/gap-ac349-forwarding-clause-survived-shim-deletion.md` AC(g) carries exactly that
// shape ⇒ judged 待本任务 ⇒ `judgeUnsatisfiableUnannotatedAc` hit ⇒ todo→ready refused ⇒ the task sat
// outside the pool for 3 days while promotion flipped it todo→needs-human 11 times. The fix is a
// CLOSED ENUM of sentence terminators only (`。` CJK / `.` EN): punctuation at the item END is the
// sentence's terminator, not words. ⛔ Any WORD after the annotation (`（待外部）以便复核`) still fails
// the position judgment — the fail-closed direction is unchanged.
const EXTERNAL_ANNOTATION_SENTENCE_END = /（待外部）\s*[。.]*\s*$/;
export function isExternalVerificationItem(text) {
  return EXTERNAL_ANNOTATION_SENTENCE_END.test(text);
}

/** True when the unchecked item is NOT declared `（待外部）` — i.e. it is `（待本任务）` OR unannotated
 *  (the fail-closed default is 待本任务). */
export function isPendingImplementationItem(text) {
  return !isExternalVerificationItem(text);
}

// ── EXECUTOR-UNSATISFIABLE AC, UNANNOTATED (gap-executor-unsatisfiable-ac-unannotated-burns-rounds) ──
// The gap: an AC whose OWN TEXT declares that the executor cannot satisfy it ("the human gives the
// ruling — this AC must not be written by the executor", "only a human yale writes this line",
// "after it is merged into develop", "measure again after landing") but which does NOT carry the
// `（待外部）` annotation. The fail-closed default of the AC-completion gate (unannotated ⇒ 待本任务)
// is CORRECT and is NOT changed here; the defect is on the AUTHORING side — the todo→ready gate did
// not intercept such a task, so it entered `ready`, a worker did everything else, and every round
// ended「AC 未全勾」with the whole round discarded (生产读数 38 轮 / 其中 10 轮 6 个任务属于此族).
//
// 判据 (position-based, 硬规则② — the ONLY surface read is the TEXT of unchecked AC/DoD list items,
// never `## Proposal` prose, never a fenced code block, never a quote):
//   hit ⟺ the item is UNCHECKED ∧ it is NOT annotated `（待外部）` ∧ its text carries one of the
//   declaration phrases below IN A DECLARATIVE POSITION (see next paragraph). The phrase list is a
//   CLOSED ENUM in ONE place, split into the two families it actually describes.
//
// ⚠️ WHY THE FAMILIES ARE SPLIT (gap-meta-declaresunsatisfiablebyexecutor): a bare substring match on
// the AFTER-LANDING family is a false-positive generator. `落地后` also appears inside an EVIDENCE
// INSTRUCTION — the clause that asks the executor to paste/explain evidence, e.g.
//   `贴出立案基线（exit 2）与落地后绿灯两份输出` (tasks/gap-semantic-admission-contract-module.md AC1)
// — and inside a HYPOTHETICAL/fallback clause, e.g.
//   `若 peer 落地后仍命中 ⇒ 本任务执行 fallback` (tasks/gap-ac355-… AC; the first instance, worked
//   around then by rewriting the AC, which is why the judge misfired a second time on another task).
// Both are satisfiable by their own executor, yet both were judged `hit` ⇒ never dispatchable ⇒
// promotion-driver flipped the task to needs-human (AC-919's verdict stayed `fail` for 18 rounds).
//
//   · HUMAN-GATE family (`只能由人` / `不得由执行者代写`): unconditional substring match — these mean
//     "a human, not the executor, writes this" whichever clause they sit in.
//   · AFTER-LANDING family (`合入 develop` / `落地后`): counts as a DECLARATION only when its owning
//     clause is declarative — i.e. the phrase is NOT preceded, within the same strong clause, by
//     (a) an evidence-demand verb (`贴出` / `提供` / `输出` / `记录` / …) or (b) a conditional marker
//     (`若` / `如果` / `一旦` / …), and the phrase is NOT the OPERAND of a temporal bound (see (c)).
//     Clause = text between `。` / `；` / `;` / newline — NOT `，`, because
//     in the evidence sample the phrase is separated from `贴出` only by a comma/parenthesis. This
//     keeps the real declarations HIT (`落地后实测复查：…`, `真实落地（合入 develop …）：…`, the
//     `实现落地后，…读数` corpus form, and `落地后时间窗内…（贴路径…）` where the phrase PRECEDES the
//     evidence verb) while the evidence-instruction and hypothetical-fallback families go CLEAN.
//     (c) TEMPORAL BOUND (gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo): `不晚于落地后 30 天`
//     is a DEADLINE — a reference point for a time window, inside which the executor picks a date —
//     not a statement that the item is only satisfiable after landing. The bound operator must
//     GOVERN the phrase (immediately before it); an unrelated `晚于` elsewhere in the clause does
//     not clear a real declaration. Verbatim production sample: `续期到新日期（晚于落地时刻、
//     不晚于落地后 30 天）` was judged `hit` and the task was parked needs-human 3 rounds.
//     (d) ATTRIBUTIVE MODIFIER (gap-unsatisfiable-ac-judge-attributive-modifier-false-positive):
//     `A1 落地后的脚本` = "the script that exists after A1 landed" — a noun-phrase MODIFIER, and A1
//     is ANOTHER task that already landed, so it does not say THIS task's item is only satisfiable
//     after landing. The modifier `的` sits AFTER the phrase, which the three arms above (all
//     left-context) cannot see; the fourth arm reads it. Verbatim production sample: AC4
//     `对 A1 落地后的脚本本体跑同一 grep ⇒ 0 命中（…；贴两条读数）` was judged `hit` — the evidence
//     verb `贴` is in the FOLLOWING clause (`；`), also outside the left read.
//
// Why the annotation is not "guessed": the existing ruling (gap-ready-pool-remaining-external-vs-
// implementation, 人 2026-08-12) is 判据只读注解、不猜. This check does not ADD a new judgment about
// what an item MEANS — it only reads the author's OWN words in the item text and asks whether the
// author also wrote the machine-readable annotation that says "the executor is not the one who
// finishes this". The annotation stays the author's to write; ⛔ a worker must never add it itself
// (that would be a self-exemption, and the fix for a hit is to rewrite the AC or annotate it — a
// HUMAN/authoring decision, not a worker's).
export const UNSATISFIABLE_AC_HUMAN_GATE_PHRASES = Object.freeze([
  // the executor may not write the line on the human's behalf (verbatim sample:
  // `AC9 人评审门：…这条 AC 不得由执行者代写` / `…该行只能由人 yale 写入，执行者不得代写`)
  "不得由执行者代写",
  "执行者不得代写",
  "只能由人",
]);

export const UNSATISFIABLE_AC_AFTER_LANDING_PHRASES = Object.freeze([
  // satisfiable only AFTER this task lands (verbatim samples: `AC6 真实落地（合入 develop 并推送
  // yaleh 之后）：触发 Desktop Release…` / `落地后实测复查：sqlite3 … 里 agent 档不再增长`)
  "合入 develop",
  "落地后",
]);

/** The union — the public "declaration vocabulary" list. ONE source: the two family arrays above. */
export const UNSATISFIABLE_AC_DECLARATION_PHRASES = Object.freeze([
  ...UNSATISFIABLE_AC_HUMAN_GATE_PHRASES,
  ...UNSATISFIABLE_AC_AFTER_LANDING_PHRASES,
]);

/** Evidence-demand verbs: a clause that asks the executor to PASTE/PROVIDE/EXPLAIN evidence is an
 *  instruction, not a declaration that the executor cannot satisfy the item. Closed enum, one place. */
export const EVIDENCE_DEMAND_VERBS = Object.freeze([
  "贴出", "贴上", "贴进", "贴", "附上", "提供", "给出", "打印", "输出",
  "说明", "记录", "列出", "摘录", "回填",
]);

/** Conditional markers: `若 … 落地后 …` is a hypothetical/fallback condition — the item is judged
 *  after an EXTERNAL event, which does not mean THIS task's executor cannot satisfy it. Closed enum,
 *  one place. (Two-char markers only — a bare `如` would also match `如下`/`例如`.) */
export const CONDITIONAL_CLAUSE_MARKERS = Object.freeze([
  "若", "如果", "假若", "倘若", "如若", "一旦", "除非", "要是",
]);

/** Temporal-bound operators: `不晚于落地后 30 天` / `晚于合入 develop 的提交` names a DEADLINE — a
 *  reference point for a time window — NOT a declaration that the executor cannot satisfy the item.
 *  The executor picks a date/commit INSIDE the bound, so the item is dispatchable. Closed enum, one
 *  place. (Verbatim production sample — tasks/gap-instrument-decay-fan-in-step-trace-adjudications-
 *  expired.md AC4 `续期到新日期（晚于落地时刻、不晚于落地后 30 天）` — was judged `hit` ⇒ the task
 *  was parked needs-human on 3 consecutive rounds while it was satisfiable.) */
export const TEMPORAL_BOUND_OPERATORS = Object.freeze([
  "不晚于", "不早于", "不迟于", "晚于", "早于", "迟于", "截止",
]);

/** Index just past the last STRONG clause boundary before `at` (0 when there is none). Commas are
 *  deliberately NOT boundaries: in the evidence sample (`贴出…（exit 2，CAUSE=…）与落地后红灯…`) the
 *  evidence verb and the phrase are separated only by a comma/parenthesis, so splitting on `，` would
 *  hide the instruction and resurrect the false positive. */
function clauseStartBefore(text, at) {
  let start = 0;
  for (const m of text.matchAll(/[。；;\n]/g)) {
    if (m.index >= at) break;
    start = m.index + m[0].length;
  }
  return start;
}

/** Is the phrase the OPERAND of a temporal bound? i.e. does the text immediately before it (spaces
 *  and an opening bracket allowed) END with a bound operator (`…不晚于|落地后`). ADJACENCY is the
 *  judgment: an unrelated `晚于` earlier in the same clause must NOT clear a real post-landing
 *  declaration (`…commit 晚于基线，落地后实测复查…` stays HIT) — only the operator that GOVERNS the
 *  phrase turns it into a deadline. */
function inTemporalBoundPosition(prefix) {
  const tail = prefix.replace(/[\s（(【\[]+$/, "");
  return TEMPORAL_BOUND_OPERATORS.some((op) => tail.endsWith(op));
}

/** Is the phrase used ATTRIBUTIVELY — does a `的` immediately follow it (`A1 落地后的脚本` = "the
 *  script that exists after A1 landed")? The modifier that turns the phrase into a noun-phrase
 *  qualifier sits to its RIGHT, so the three left-context arms above cannot see it — this is the
 *  RIGHT-side mirror of `inTemporalBoundPosition`. ADJACENCY is the judgment, exactly as in the
 *  temporal-bound arm: `落地后，…的轮次` (a comma, then an unrelated `的` later in the clause) is NOT
 *  attributive and stays a declaration. Whitespace and markdown emphasis may intervene
 *  (`落地后**的**`). Closed shape, no vocabulary. (Production sample — tasks/gap-…-attributive-
 *  modifier-false-positive AC4 `对 A1 落地后的脚本本体跑同一 grep` — was judged `hit` ⇒ the task
 *  would have been parked needs-human though the item is satisfiable.) */
const ATTRIBUTIVE_MODIFIER_AFTER_RE = /^[\s*]*的/;

function inAttributiveModifierPosition(text, at, phraseLength) {
  const after = text.slice(at + phraseLength, at + phraseLength + 8);
  return ATTRIBUTIVE_MODIFIER_AFTER_RE.test(after);
}

/** Is the occurrence at `at` in a DECLARATIVE position? (inside an evidence instruction, a
 *  hypothetical clause, a temporal bound, or an attributive noun phrase ⇒ no). Position-based
 *  judgment: only the clause prefix BEFORE the phrase plus the immediately-governing character
 *  AFTER it are read, never the phrase's own wording. */
function inDeclarativePosition(text, at, phraseLength) {
  if (inAttributiveModifierPosition(text, at, phraseLength)) return false;
  const prefix = text.slice(clauseStartBefore(text, at), at);
  if (inTemporalBoundPosition(prefix)) return false;
  if (EVIDENCE_DEMAND_VERBS.some((v) => prefix.includes(v))) return false;
  if (CONDITIONAL_CLAUSE_MARKERS.some((m) => prefix.includes(m))) return false;
  return true;
}

/** Does the ITEM TEXT itself declare that the executor structurally cannot satisfy it? Position-based
 *  (硬规则②): the caller must have already restricted the argument to a single list-item's text. */
export function declaresUnsatisfiableByExecutor(text) {
  if (UNSATISFIABLE_AC_HUMAN_GATE_PHRASES.some((p) => text.includes(p))) return true;
  return UNSATISFIABLE_AC_AFTER_LANDING_PHRASES.some((p) => {
    for (let at = text.indexOf(p); at !== -1; at = text.indexOf(p, at + p.length)) {
      if (inDeclarativePosition(text, at, p.length)) return true;
    }
    return false;
  });
}

/** Strip fenced code blocks from a section before its list items are read (位置判定, 硬规则②): a
 *  declaration QUOTED inside a fence (documentation of this very check, a pasted sample) is not the
 *  AC's own text and must not be a hit. */
function stripFencedBlocks(section) {
  return section.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, "");
}

/** The three-valued judgment (硬规则③b — a structure that could not find what it judges must NOT
 *  print the passing value):
 *    { evaluated:true,  status:"clean",        hits:[] }     — AC/DoD read, every unchecked item clean
 *    { evaluated:true,  status:"hit",          hits:[…] }    — ≥1 unchecked item declares executor-
 *                                                              unsatisfiability without `（待外部）`
 *    { evaluated:false, status:"not-evaluated",hits:[], reason:"no-ac-or-dod-section" }
 *      — no recognizable AC/DoD section ⇒ 未评估, a value DISTINCT from "clean" (never folded into it).
 *  `hits` carries the offending item TEXTS verbatim so the consumer can name WHICH item blocked. */
export function judgeUnsatisfiableUnannotatedAc(body) {
  const acSection = extractSectionByShape(body, "ac");
  const dodSection = extractSectionByShape(body, "dod");
  if (acSection === null && dodSection === null) {
    return { evaluated: false, status: "not-evaluated", hits: [], reason: "no-ac-or-dod-section" };
  }
  const items = [
    ...uncheckedItems(stripFencedBlocks(acSection ?? "")),
    ...uncheckedItems(stripFencedBlocks(dodSection ?? "")),
  ];
  const hits = items.filter((it) => isPendingImplementationItem(it) && declaresUnsatisfiableByExecutor(it));
  return { evaluated: true, status: hits.length > 0 ? "hit" : "clean", hits };
}

// ── TOUCH-ABSENT-FROM-REF VETO (gap-nyf-doneflipready-arm-bypasses-leftover-worktree-exemption) ─────
// The landed signals (taskWorkLanded's symbol-resolution / touch-file existence) read the main
// checkout's DISK working tree — a file the task EDITS already exists there regardless of whether THIS
// task's change landed, so "the file exists" carries zero information (hard rule 4b, measured
// 2026-09-08: gap-mechanical-fan-in-loses-per-phase-accounting declared
// `plugin/test/suite-accounting.test.mjs` — ABSENT from develop — yet taskWorkLanded read true via
// symbol-resolution in the PRE-EXISTING `suite-accounting.ts`). The DIRECT quantity is "is every
// declared specific code-root Touches file present in the LANDING REF's tree" — a file ABSENT from the
// ref is positive evidence the work has NOT landed. The veto only fires on POSITIVE absence evidence:
// an unreadable ref (non-git root) does NOT veto, because a false veto (keep dispatching) is
// self-healing while a false non-veto is the exact "task disappears from the pool FOREVER" failure.

/** Does the landing ref resolve in this repo? Non-git roots (the makeWorkspace test fixture) have no
 *  ref — there is no tree to check against, so the veto must stay OFF (fail-soft, original behavior). */
// ── REF-TREE SET (gap-anchor-polling-git-fork-storm) ────────────────────────────────────────────
// `hasTouchAbsentFromRef` used to answer "is this path in the landing ref's tree?" with ONE
// `git cat-file -e <ref>:<path>` PER DECLARED TOUCH (plus one `rev-parse` per ready task for the ref
// itself) — O(ready tasks × touches) forks per tick, i.e. exactly the "per-task git derivation with
// no cache" the finding describes. The ref's tree is CONTENT-ADDRESSED, so ONE
// `git ls-tree -r --name-only <ref>` names every path and every later question is a Set lookup.
//
// ⛔ The set is NOT memoized at module scope, and NOT keyed by the ref NAME: a ref name's content
// moves between two calls in the same process (a promotion commits; a fixture commits), and a
// name-keyed memo answers with the tree the ref had at the FIRST call. It is computed ONCE per
// `analyzeTasks` pass and injected (`opts.refTree`) — the window in which the ref is provably
// immutable — and every other caller pays one `ls-tree` for its own answer.
// Fail-soft: an unreadable tree (non-git root / missing ref) is null, which the caller reads as
// "no veto" — the exact pre-fix behaviour when the ref did not resolve.

/** Every path in `ref`'s tree (repo-relative), or null when the tree could not be read. */
export function refTreePaths(repoRoot, ref) {
  try {
    const out = gitExec("ref-tree", ["-C", repoRoot, "ls-tree", "-r", "--name-only", ref], {
      encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 30_000, stdio: ["ignore", "pipe", "ignore"],
    });
    return new Set(out.split("\n").filter(Boolean));
  } catch {
    return null;
  }
}

function hasTouchAbsentFromRef(taskBody, repoRoot, opts) {
  const touchesSection = extractSection(taskBody, "Touches");
  if (!touchesSection) return false;
  const ref = landingRef(repoRoot, opts);
  // Injected per-analysis set (see the block comment): the ref cannot move inside one `analyzeTasks`
  // pass, so the whole scan shares ONE `ls-tree`. Absent ⇒ this caller pays its own.
  const injected = opts && typeof opts === "object" && !Array.isArray(opts) ? opts.refTree : undefined;
  const tree = injected !== undefined ? injected : refTreePaths(repoRoot, ref);
  if (tree === null) return false; // fail-soft: no ref / unreadable tree ⇒ no veto
  return parseTouchEntriesWithTags(touchesSection)
    .filter((e) => e.tag !== "delete")
    .map((e) => e.path)
    .filter((p) => p && !p.includes("*") && !p.includes("?"))
    .filter((p) => isCodeTouchEntry(p))
    .some((p) => !tree.has(p));
}

/** True when the task is in the "this batch done, not yet flipped to done" state — the declared
 *  work has landed on the mainline (task-status-drift-check's symbol-resolution / touch-file /
 *  git-history evidence — the last over integration/develop/master per landingRef, not hardcoded
 *  master, gap-git-history-landed-master-stale-under-two-line-model — OR the COMMIT-TRACE record
 *  below) but `status` is still `ready` (fan-in has not flipped it). The signal is a UNION of three
 *  INDEPENDENT closure indicators:
 *   (1) taskWorkLanded — work-landed evidence (symbol-resolution / touch-file / git-history) that
 *       catches the "merged-but-AC-incomplete" half (the inner's fan-in merges WITHOUT ticking AC
 *       boxes; gap-ready-pool-check-counts-merged-not-flipped-tasks-in-the-pool). By itself it means
 *       "SOME work landed", NOT "the task is done" — so it excludes ONLY when the completion
 *       checkboxes are all checked, OR every remaining unchecked box is annotated `（待外部）`
 *       (the awaiting-verification done-flip shape — the remaining work depends only on suite green /
 *       outer verification / someone else's merge; e.g. gap-mcp-server 9/11 with two `全量套件绿` DoD
 *       boxes),
 *       OR the task has no completion checkboxes at all (total===0 — structurally unable to tick
 *       boxes, its landing is its closeout; gap-git-history-landed-master-stale-under-two-line-model
 *       AC4). A workLanded task with ANY remaining box that is this task's OWN implementation/evidence
 *       (e.g. gap-cli-import-refactor's run()/shell golden-replay EVIDENCE) has REAL remaining
 *       implementation — STUCK-WORK — and must stay dispatchable (gap-ready-pool-worklanded-traps-
 *       stuck-work AC2), not be trapped out of both dispatch AND done-flip.
 *   (2) COMMIT-TRACE (tasks/gap-nyf-branch-existence-vs-commit-trace) — a commit whose SUBJECT names
 *       the task in the `inner: <id>` / `fan-in: task/<id>` / `fan-in <id>` conventions. PERSISTENT:
 *       commit subjects survive branch deletion (the old branch-existence signal vanished when the
 *       merged branch was deleted), and it reads `--all` (the two-line model's INTEGRATION fan-in
 *       invisible to the stale-master git-history signal). Joins workLanded under the SAME
 *       completion-completeness gate — the manager's "别改它" on
 *       gap-ready-pool-worklanded-traps-stuck-work: a traced task whose completion boxes are not all
 *       checked is STUCK-WORK with real remaining implementation and stays dispatchable.
 *   (3) Completion-complete — `all_checked && status == ready` (countCompletionCheckboxes, total > 0):
 *       the COMPLETION state as written by the checkboxes, independent of AC writing style
 *       (gap-closure-detection-reads-symbols-not-checkboxes). A prose-AC completed task whose work
 *       landed but shows no resolvable symbols / `(new)` touches / git-history reference is invisible
 *       to (1) yet IS a closure candidate — this second signal surfaces it. Complements, never
 *       replaces, taskWorkLanded (the union, not an either/or).
 *       ONE VETO applies to (3) alone: when the task's LATEST driver-recorded attempt was an orphan
 *       finalized on a MEASURED dead worker whose task branch carried MEASURED ZERO commits
 *       (`isZeroCommitOrphanFinalizedOutcome`), the boxes it wrote are the writeback of an attempt
 *       that landed nothing — they are not a done-flip, and excluding the task would strand it
 *       outside the pool with no fan-in to flip it (gap-meta-finalizeorphandispatch).
 *  A task is excluded from the dispatchable pool when ANY of the three fires (a legal done-flip
 *  candidate) — except arm (3) under that veto. `taskId` is passed through so the git-history signal
 *  (gap-ready-pool-taskworklanded-underdetects-prose-ac-merged-tasks) can anchor on the task's own
 *  id without depending on the self-touch Touches entry. `opts` is either the analyzeTasks-built
 *  commit-subject index (ONE `git log --all` per pool scan; null/empty ⇒ the commit-trace signal is
 *  off — the legacy caller form) or an options bag `{ ref, commitTraceSubjects }` (the current
 *  analyzeTasks caller): `ref` names the landing ref (default: landingRef's integration→develop→master
 *  resolution). */
export function notYetFlipped(task, repoRoot, gitIndex, opts = null) {
  if (task.status !== TASK_STATUS.READY) return false;
  // opts is EITHER the legacy commit-subject array OR an options bag { ref, commitTraceSubjects }.
  const commitTraceSubjects = Array.isArray(opts) ? opts : (opts ? opts.commitTraceSubjects : null);
  const o = { taskId: task.id };
  if (gitIndex) o.gitIndex = gitIndex; // batched git-history index (see buildGitHistoryIndex)
  if (opts && !Array.isArray(opts) && opts.ref) o.ref = opts.ref; // landing ref (two-line model)
  // The once-per-scan open-worktree list. It was DOCUMENTED as threaded in ("enumerated ONCE per
  // analyze pass and threaded in via o.worktrees", :1023) and `analyzeTasks` has always passed it —
  // but nothing ever copied it onto `o`, so the injected-list branch below was DEAD and every ready
  // task re-ran its own `git worktree list --porcelain` (the very O(tasks) subprocess cost the note
  // says it removed). Copied by PRESENCE: an empty list is a meaningful input (this scan saw no
  // worktree), not an absent one.
  if (opts && !Array.isArray(opts) && opts.worktrees) o.worktrees = opts.worktrees;
  // The real task-id set the truncated-name resolution grounds against (see the exemption below).
  // Same presence rule as `worktrees`: an EMPTY set means "nothing to ground against" (exact equality
  // only), which is different from "not supplied" (read the store here).
  if (opts && !Array.isArray(opts) && opts.taskIds) o.taskIds = opts.taskIds;
  // The once-per-scan landing-ref tree (see refTreePaths). Copied by PRESENCE like the two above:
  // `undefined` means "not supplied, compute your own"; a `null` tree is a MEANINGFUL input
  // ("the ref's tree could not be read") and must survive the copy, so the check is `!== undefined`.
  if (opts && !Array.isArray(opts) && opts.refTree !== undefined) o.refTree = opts.refTree;
  // The once-per-scan set of tasks whose LATEST driver-recorded attempt was orphan-finalized with
  // ZERO commits (see readZeroCommitOrphanFinalizedTasks). Copied by PRESENCE like the three above:
  // an EMPTY set is a meaningful input ("this scan measured no such attempt"), different from "not
  // supplied" (read the ledger here — the legacy direct-call form).
  if (opts && !Array.isArray(opts) && opts.zeroCommitOrphanFinalizedTasks) o.zeroCommitOrphanFinalizedTasks = opts.zeroCommitOrphanFinalizedTasks;
  // LEFTOVER-WORKTREE EXEMPTION — HOISTED ABOVE EVERY ARM
  // (gap-nyf-doneflipready-arm-bypasses-leftover-worktree-exemption): an OPEN `task/<id>` worktree is
  // the DIRECT "fan-in not yet complete" quantity (ff-merge success is what deletes it) — while it
  // exists the task must stay dispatchable REGARDLESS of any landed/completion signal. The OLD form
  // (gap-ready-pool-notyflipped-allchecked-leftover-worktree-exemption) gated ONLY the standalone
  // `allChecked` arm, so a FALSE "landed" on the `doneFlipReady` arm (symbol-resolution / touch-file
  // existence reading the main checkout's DISK working tree instead of the landing ref — hard rule 4b)
  // bypassed the exemption entirely and made a worktree-open task disappear from the pool FOREVER
  // (measured 2026-09-08: gap-mechanical-fan-in-loses-per-phase-accounting + gap-perfile-failure-rate-
  // baseline-step-change, both worktree-open + taskWorkLanded=true while their files are ABSENT from
  // develop). Hoisting also skips the taskWorkLanded grep for worktree-open tasks. `worktreeExists` is
  // fail-soft (non-git root / unreadable list ⇒ false ⇒ the arms below still judge normally).
  // The open-worktree list is enumerated ONCE per analyze pass and threaded in via `o.worktrees`
  // (gap-ready-pool-check-is-o-pool-size-…): `worktreeExists` runs `git worktree list --porcelain`
  // itself, so asking it per ready task re-ran the same subprocess once per task (~40 ms × the ready
  // count, on a host holding 45 worktrees). The MATCH PREDICATE is still the single source
  // `worktreeMatchesTask` (exported by fast-mode-telemetry) — this shares the enumeration, not a copy
  // of the judgment. Omitted ⇒ the original per-task `worktreeExists` call (which now carries the
  // truncated-name arm itself). `o.taskIds` is the real task-id set the truncated-name resolution
  // grounds against (`analyzeTasks` threads ONE set for the whole scan); omitted ⇒ this call reads it
  // from disk (`listTaskIds`, fail-soft), so the legacy direct-call form gets the same judgment.
  // The matching arm is `worktreeMatchesTask` (EXACT equality) UNIONED with the suffix-truncated
  // resolution `resolveWorktreeTaskId` grounded against the real task-id set
  // (gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption). Exact equality alone is
  // blind to a worktree whose name lost a suffix: measured 2026-09-15, a worktree created as
  // `…/quay-worktrees/gap-worker-driver-counts-transient-rate-limit` for the task
  // `…-as-fast-death-and-parks-task-needs-human` matched nothing ⇒ this exemption never fired ⇒ the
  // task fell through to the arms below, was judged `not-yet-flipped`, and sat outside the pool for
  // 30+ hours with no signal distinguishing that from "work really is done, only the status flip is
  // missing" (hard rule 3b). The exact arm stays ALWAYS evaluated — it is the whole judgment when the
  // task store is unreadable (`resolveWorktreeTaskId` then answers `ungrounded`, never a guess).
  // The SLUG-SUFFIX direction joins the same judgment (gap-worktree-branch-task-id-slug-suffix-
  // unmatched): a worker's natural `task/<ID>-<slug>` worktree is LONGER than the id, so neither
  // exact equality nor the truncation arm sees it — measured 2026-12-18 (MU-02): the task was
  // excluded as `not-yet-flipped` while its implementation sat in an open worktree, zeroing the pool.
  // `worktreeMatchesTask` gets `taskIdSet` so the suffix arm is GROUNDED (an ambiguous name is
  // claimed by nobody rather than by every candidate).
  const taskIdSet = o.taskIds ?? new Set(listTaskIds(repoRoot));
  const hasLeftoverWorktree = o.worktrees
    ? o.worktrees.some(
        (wt) => worktreeMatchesTask(wt, task.id, taskIdSet) || resolveWorktreeTaskId(wt, taskIdSet).taskId === task.id,
      )
    : worktreeExists(repoRoot, task.id);
  if (hasLeftoverWorktree) return false;
  const workLanded = taskWorkLanded(task.body, repoRoot, o);
  // COMMIT-TRACE (gap-nyf-branch-existence-vs-commit-trace): a commit whose subject names the task in
  // the inner:/fan-in: conventions is a PERSISTENT work-landed record — it survives branch deletion AND
  // reads `--all` (the two-line model's integration fan-in invisible to the stale-master git-history
  // signal). It joins workLanded under the SAME AC-completeness gate below (the manager's "别改它" on
  // gap-ready-pool-worklanded-traps-stuck-work): a traced task whose ACs are far from complete is
  // STUCK-WORK with real remaining implementation and stays dispatchable.
  const traced = commitTraceSubjects ? commitTraceLanded(task.id, commitTraceSubjects) : false;
  // gap-ready-pool-completion-checkboxes-shape-aware — count the task's SELF-DECLARED completion
  // checkboxes (AC + DoD, shape-aware: `## AC` / `## AC（draft）` / `## AC (draft)` / `## DoD（draft）`
  // included). The old `extractSection(body, "Acceptance Criteria")` returned null (→ total=0 → the
  // no-AC fallback) for the 9 finding-shape tasks, so a "landed" task with OPEN boxes was swallowed.
  const { total, checked, uncheckedItems: remainingItems } = countCompletionCheckboxes(task.body);
  const allChecked = total > 0 && checked === total;
  // gap-ready-pool-remaining-external-vs-implementation (HUMAN mechanism ruling, 2026-08-12): the
  // workLanded arm's "verification-window" leniency is no longer a >50% RATIO (which could not tell
  // "the remaining unchecked boxes are only external verification" from "the remaining unchecked boxes
  // include this task's OWN implementation"). The remaining-item nature is DECLARED by the task author
  // at the END of each unchecked item (`（待外部）` / `（待本任务）`, closed enum; UNANNOTATED = 待本任务,
  // fail-closed). A workLanded task is a done-flip ONLY when EVERY remaining unchecked completion item
  // is annotated `（待外部）`; ANY `（待本任务）` or unannotated item ⇒ NOT landed ⇒ stays dispatchable.
  const remainingAllExternal = remainingItems.length > 0 && remainingItems.every(isExternalVerificationItem);
  // NO-AC fallback (gap-git-history-landed-master-stale-under-two-line-model AC4): a task with NO
  // completion checkboxes — AC nor DoD — anywhere (total=0) is STRUCTURALLY unable to tick boxes:
  // allChecked is always false, so it can never be a done-flip through the checkbox signals and would
  // sit in the ready pool forever (measured 2026-08-11: last-pane / suite-red). When its work HAS
  // landed (workLanded OR commit-trace), the landing itself is its closeout signal: total===0 joins
  // the all-checked / remaining-all-external gate. A no-checkbox task whose work has NOT landed stays
  // dispatchable (workLanded false keeps doneFlipReady false).
  // gap-ready-pool-commit-trace-subject-not-proof-of-done (manager 2026-08-12, higher-priority than the
  // reason-axis fix — a false "landed" makes a task disappear from the pool FOREVER): a commit SUBJECT
  // naming the task is a WEAKER work-landed signal than taskWorkLanded (which reads symbol-resolution /
  // touch-file / git-history evidence of the MERGED CODE). A subject hit only proves "someone committed
  // with the task id in the subject" — an INNER's intermediate-step commit can name the id without
  // completing the work (measured: gap-cli-import-refactor-run-shell-architecture inner committed
  // "导出 7 函数", subject hit ⇒ judged landed ⇒ excluded, but AC 5/9 unchecked, bin/quay.ts did not
  // shrink, cli.test.mjs's 7 derivation points never dropped — 5 ready tasks swallowed by the trace
  // alone). So the COMMIT-TRACE arm requires the task's SELF-DECLARED completion condition: ALL
  // checkboxes checked (or total===0, the no-AC fallback — a no-AC task is structurally unable to
  // tick boxes, its landing is its closeout). ANY unchecked checkbox ⇒ NOT landed regardless of the
  // trace — the trace alone is never enough.
  const commitTraceReady = traced && (allChecked || total === 0);
  const workLandedReady = workLanded && (allChecked || remainingAllExternal || total === 0);
  // TOUCH-ABSENT-FROM-REF VETO (gap-nyf-doneflipready-arm-bypasses-leftover-worktree-exemption, step 2):
  // a declared CODE-ROOT Touches file ABSENT from the landing ref's tree is DIRECT evidence the work
  // has NOT landed — the existence / symbol-resolution landed signals read the main checkout's DISK
  // working tree, which contains pre-existing files the task EDITS (existence ⇒ zero information, hard
  // rule 4b). Absent ⇒ the landed arms must not fire (fail-closed toward dispatchable). The veto is
  // fail-soft: an unreadable ref (non-git root) does NOT veto — a false veto (keep dispatching) is
  // self-healing, while a false non-veto is the exact "disappear from the pool FOREVER" catastrophe.
  const doneFlipReady = !hasTouchAbsentFromRef(task.body, repoRoot, o) && (workLandedReady || commitTraceReady);
  if (doneFlipReady) return true;
  if (!allChecked) return false;
  // ZERO-COMMIT-ORPHAN VETO on the standalone `allChecked` arm (gap-meta-finalizeorphandispatch).
  // Arm (3) is the ONLY arm that fires with no work-landed evidence — it reads the task body's own
  // completion boxes ("the COMPLETION state as written by the checkboxes"). That self-report is not
  // evidence of a LANDING, and the driver can MEASURE that the attempt which wrote it produced
  // nothing: an orphan finalize whose task branch carried zero commits (see
  // isZeroCommitOrphanFinalizedOutcome). Treating those boxes as a done-flip excluded the task from
  // the dispatchable pool while no fan-in existed to flip it — structurally stranded at both ends
  // (measured 2026-12-23: gap-goal923-served-model-provenance-enforceable-ac, 6/6 boxes, one
  // zero-commit orphan attempt, pool empty). ⛔ The veto is scoped to arm (3): ANY landing signal
  // (workLanded / commit-trace, the arms above) still excludes the task, and a genuinely
  // landed-but-invisible pair of boxes (no such measured attempt) is still a done-flip candidate —
  // the 2026-08-08 completion-complete signal is preserved, not replaced.
  const zeroCommitOrphanFinalizedTasks =
    o.zeroCommitOrphanFinalizedTasks ??
    (repoRoot ? readZeroCommitOrphanFinalizedTasks(repoRoot) : new Set());
  return !zeroCommitOrphanFinalizedTasks.has(task.id);
}

export function isFixture(task) {
  return (task.labels || []).includes("fixture");
}

export function isParked(task) {
  // Mask code spans/fences first: citing the marker verbatim (the normal way to record "I stamped
  // it" in Evidence) is not the same act as stamping it. See PARKED_MARKER_RE / stripCodeSpansAndFences.
  return PARKED_MARKER_RE.test(stripCodeSpansAndFences(task.body));
}

/** True when the task carries the RETREATED / 搁置 marker (tasks/gap-retreated-state-not-mechanized) —
 *  a task the outer retreated (load-induced red rollback) but which must stay out of the dispatch
 *  recommendation until the fix-scope gate lands and the marker is removed (解除搁置). The RECOGNITION
 *  half only; the EXCLUSION half lives in slot-refill's step-4 (defer "retreated"), mirroring the
 *  SUPERSEDED recognition/exclusion split. */
export function isRetreated(task) {
  return RETREATED_MARKER_RE.test(task.body);
}

// AC-record exclusion (SPEC-three-layer-unified-architecture §5 AC-tracking, manager AC20-AC35
// migration): an `ac`-labelled task is a tracked acceptance-criterion record, NOT a dispatchable
// work item — it lives in the task store for gate/ledger purposes but must not enter the ready pool
// or pollute dispatchable_disjoint. Distinct from `fixture` (gate demo, never real work) and
// `parked` (temporarily shelved) — an AC record is permanently non-dispatchable by kind.
export function isAcRecord(task) {
  return (task.labels || []).includes("ac");
}

/** PRIORITY TIEBREAKER (gap-priority-has-no-mechanism-reader, C17): read the explicit `priority:*`
 *  frontmatter label — the SAME labels source the dispatch sort reads (parseTask/parseCandidate,
 *  cf. the delivery-critical read at buildCandidate). A promotion-candidate's priority is a
 *  PREFERENCE, never a safety override: it only decides order WITHIN an equal-disjointness bucket
 *  (the promotion sort ranks disjointScore FIRST — the non-negotiable concurrency-safety axis).
 *  Returns a numeric rank used as an ASCENDING sort key: p1=1 (earliest), p2=2, no priority=Infinity
 *  (last). An unregistered `priority:*` level (neither p1 nor p2, e.g. the distinct `priority:urgent`
 *  human-steered milestone convention) is treated as no-priority — fail-open: an unregistered level
 *  never outranks a registered one. */
export function priorityLevel(labels = []) {
  if (labels.includes("priority:p1")) return 1;
  if (labels.includes("priority:p2")) return 2;
  return Infinity;
}

/** Parse the `children:` frontmatter field — flow `[a, b]` or block `- a` list. Mirrors the labels
 *  parser in task-schema.ts (lenient; no YAML dep). Returns the child task-id array. */
export function readChildren(frontmatterRaw) {
  const flow = frontmatterRaw.match(/^children:\s*\[([^\]]*)\]\s*$/m);
  if (flow) {
    return flow[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  }
  const lines = frontmatterRaw.split(/\r?\n/);
  const idx = lines.findIndex((l) => /^children:\s*$/.test(l));
  if (idx < 0) return [];
  const out = [];
  for (let i = idx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s+-\s+(.+?)\s*$/);
    if (m) out.push(m[1].replace(/^["']|["']$/g, "").trim());
    else if (/^\S/.test(lines[i])) break; // next top-level key ends the list
  }
  return out;
}

// ── PROSE-PREREQUISITE GAP (tasks/gap-prerequisite-gates-prose-invisible-to-mechanisms) ────────────
// The mechanism paths that judge dispatch-readiness — the A15② dependency check
// (it0-split-or-commit-check.ts's PARENT-DONE-IFF-CHILDREN), the ready-pool author→ready gate, and
// the pre-dispatch readiness scan — read RELATION EDGES (parent/children/depends_on). A prerequisite
// written ONLY as prose (a `[[task-id]]` wikilink inside a "Do not dispatch until … lands / 前置 /
// depends on" declaration) is invisible to all three: the task stays ready/dispatchable and only a
// subagent reading the body discovers it. This detector makes prose-declared prerequisites
// FAIL-CLOSED: a task whose body declares a prerequisite that is NOT expressed as a relation edge is
// excluded from the ready pool and ineligible for author→ready promotion (it stays dispatchable ONLY
// when the prose prereq is ALSO a relation edge — a normal dependency, handled by depsReadyFor).
//
// Precision constraints (verified against the real store, 2026-08-11; widened 2026-09-10):
//   - WIKILINKS INSIDE CODE SPANS ARE SKIPPED: a paragraph QUOTING another task's prereq prose inside
//     backticks (`` `[[gap-…]]` `` — e.g. this very task's Proposal describing the empirical task) is
//     an illustrative mention, not a prereq declaration. The WIKILINK arm matches on an inline-stripped
//     copy so a QUOTED wikilink stays skipped, while the BACKTICK arm (below) matches the repo's
//     DOMINANT citation form `` `gap-xxx` ``.
//   - A prereq keyword ALONE is not enough — the paragraph must ALSO carry a resolvable task-id
//     reference (wikilink or backtick span) to an EXISTING task file (a broken link is a different
//     defect, not a prereq claim).
//   - "依赖" alone is deliberately NOT in the keyword set (a "无代码依赖 / no code dependency" mention
//     would false-fire); only gating constructions qualify. "阻塞" IS in the set — it is the repo's
//     dominant blocking word (empirically 102 paragraphs vs 1 for the prior table; the pre-edge
//     AC-207 corpus had 63/64 paragraphs invisible to the old table for exactly this reason).
export const PREREQ_KEYWORD_RE =
  /前置|depends?\s+on|depends_on|do\s+not\s+dispatch|勿派|不得派发|不得派|禁止派发|先决|前序|声明依赖|依赖前序|先落地|先完成|先跑|阻塞/i;
const WIKILINK_RE = /\[\[([A-Za-z0-9][A-Za-z0-9-]*)(?:[#|][^\]]*)?\]\]/g;
// The repo's DOMINANT task-id citation form is the inline backtick span (`gap-xxx`): 740 task files
// cite ids this way vs 67 wikilink files (≈11:1). These are the citation convention itself, NOT code
// — so they are matched alongside wikilinks, gated by the prereq keyword on the paragraph (the keyword
// gate decides whether the paragraph DECLARES a prereq; a pure example mention like "同族于 `gap-x`"
// carries no keyword and is skipped). A bare single-token span (`done` / `阻塞`) has no dash and never
// matches; the existsSync resolution below filters out non-task ids (code files, skill names).
const BACKTICK_ID_RE = /`([A-Za-z0-9][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+)`/g;

// gap-arch-import-cycles-zero — the code-span stripping family moved to the leaf module
// code-span-strip.ts. `stripFences`/`stripInlineCodeSpans` stay IMPORTED (this file still uses them
// below); `stripCodeSpans` is also re-exported so this module's public API is byte-for-byte unchanged.
import { stripFences, stripInlineCodeSpans, stripCodeSpans } from "./code-span-strip.ts";
export { stripCodeSpans } from "./code-span-strip.ts";

/** The task's declared relation-edge set — parent + children + depends_on (the fields every
 *  dependency mechanism reads). A prereq written into ANY of these is mechanism-visible. */
export function relationEdges(frontmatterRaw) {
  const edges = new Set();
  const parent = readFrontField(frontmatterRaw, "parent");
  if (parent && parent !== "null" && parent !== "~") edges.add(parent);
  for (const c of readChildren(frontmatterRaw)) edges.add(c);
  for (const d of readDependsOn(frontmatterRaw)) edges.add(d);
  return edges;
}

/** Sibling/heritage/example markers: a task-id mention introduced by one of these is NOT a prereq
 *  declaration — it names a RELATED / sibling / root-cause / heritage task ("同族于 X"、"已另立 X"、
 *  "此外 X 亦已 done"、"且是 X 遗漏的调用点"、"架构性任务 X"、"它是 X 的产物"、"实证对象：X"、纯
 *  "参见 X" 例举). Genuine prereq declarations ("阻塞 X"、"待 X 落地"、"前序任务 X"、"修复任务 X"、
 *  "depends on X") carry no such marker. Corpus-derived from the AC-207 body + this task's own Proposal. */
const SIBLING_MENTION_RE = /同族于|已另立|另立|此外|参见|类似|参照|产物|实证对象|架构性任务|遗漏的调用点|遗漏调用点/;

/** The ENGLISH half of the table above — corpus-derived the same way (`grep` of `tasks/*.md`,
 *  2026-09-16), ⛔ NOT a translation of the Chinese list. The Chinese table was blind to English
 *  prose, so "related-but-not-duplicate of `gap-x`" — semantically identical to "同族于 `gap-x`" —
 *  was read as a genuine prereq (production, 2026-09-15). Every entry below was OBSERVED introducing
 *  a task-id in this repo's prose while carrying no prerequisite claim:
 *    - `duplicate of`  6 adjacent-id hits — covers all three observed spellings ("related-but-not-
 *                      duplicate of `…`", "not a duplicate of `…`", "not duplicates: `…`"), because
 *                      13 chars is the fragment that fits a 16-char window of the 28-char phrase;
 *    - `sibling of`    4 hits, all wikilink-form heritage notes ("Sibling of [[DIR-031]]");
 *    - `counterpart`   4 hits ("the INTERNAL counterpart to [[DIR-043]]");
 *    - `see also`      2 hits;   `unrelated to`  1 hit.
 *  ⛔ Deliberately NOT included, though they read like translations of the Chinese table, because the
 *  corpus says otherwise: `distinct from` (12 adjacent-id hits, but every one of them compares a
 *  string / temp dir / commit — never a task relation) and `child of` (9 hits — a CHILD relation is a
 *  real relation edge, so filtering it would HIDE a genuine mechanism-invisible gap rather than
 *  remove a false positive). Corpus evidence decides the vocabulary, not vocabulary symmetry. */
const SIBLING_MENTION_EN_RE = /duplicate of|sibling of|counterpart|see also|unrelated to/i;

/** A ref is a sibling/heritage mention when a sibling marker sits within this many chars of the span
 *  (before or after). Tight enough that "阻塞 X；此外还…" does not bleed, wide enough for "已另立 X". */
const SIBLING_MENTION_WINDOW = 16;
function isSiblingMention(para, start, end) {
  const before = para.slice(Math.max(0, start - SIBLING_MENTION_WINDOW), start);
  const after = para.slice(end, end + SIBLING_MENTION_WINDOW);
  if (SIBLING_MENTION_RE.test(before) || SIBLING_MENTION_RE.test(after)) return true;
  // ENGLISH arm — BEFORE the span ONLY (⛔ not the Chinese arm's ±16). Two reasons, both measured:
  //   ① every marker above is a construction that INTRODUCES the id it names ("… of `x`"). Measured
  //      id-THEN-marker occurrences in the corpus: 0 for `duplicate of` / `sibling of` / `see also` /
  //      `unrelated to`, and 1 for `counterpart` — and that single hit (`sea-verify-node-free` …
  //      `counterpart sea-verify-node-free-cross-platform`) names a workflow JOB, not a task id, so it
  //      never reaches this guard. A ±window would therefore buy nothing here;
  //   ② a symmetric window is what makes the arm UNSAFE. "阻塞 `gap-a`；unrelated to `gap-b`"-shaped
  //      prose puts a marker AFTER `gap-a`; under a ±window that marker would filter `gap-a` — a
  //      FALSE NEGATIVE, i.e. a genuine prereq silently dropped. One-directional, a marker can only
  //      ever bind the id that follows it, which is exactly what the English construction means.
  // (The 16-char window is shared with the Chinese arm: same discipline, no new geometry.)
  if (SIBLING_MENTION_EN_RE.test(before)) return true;
  // List continuation: "另立两任务 `A`（ready）与 `B`（ready）" — the second item is introduced by
  // "与" and inherits sibling-ness from the "另立" list-opener earlier in the same clause. Genuine
  // "阻塞 `A` 与 `B`" lists are untouched (no "另立" opener, so the second item is still flagged).
  const farBefore = para.slice(Math.max(0, start - 80), start);
  if (/与\s*$/.test(before) && /另立/.test(farBefore)) return true;
  return false;
}

/** Sentence split for the prose-prereq scan. The keyword→id ASSOCIATION is SENTENCE-scoped, not
 *  paragraph-scoped (gap-prose-prereq-negation-blind-and-paragraph-scoped Plan 1). The paragraph
 *  scope let ONE keyword occurrence claim EVERY id in the paragraph, however many sentences away —
 *  measured: `gap-ac240-e2e-closure-same-run-pairing` has exactly 1 keyword hit in its body
 *  (`depends_on`, inside a sentence that DENIES a prereq) and 5 ids harvested from it, 3 of them in
 *  a previous sentence carrying no keyword at all. Split on the terminators this repo's prose
 *  actually uses (。！？ plus their ASCII forms) and on line breaks (hard-wrapped markdown). */
export const SENTENCE_SPLIT_RE = /[。！？.!?]+|\r?\n+/;

/** Negation of a prereq keyword. PREREQ_KEYWORD_RE is matched literally, so an explicitly DENYING
 *  construction is indistinguishable from a declaring one under a bare `test()`:
 *  "⛔ 不另立 `depends_on` 边" / "⛔ 不作为本任务的阻塞" / "非前置声明" all read as declarations.
 *  Measured cost (2 occurrences, 2026-09-10): two tasks sat at todo — one of them the only fix for a
 *  deterministic full-suite red — because their dedup-backlink paragraphs deny a prereq.
 *
 *  Shape: a negation marker sitting IMMEDIATELY before the keyword occurrence — at most 8 chars
 *  between them, and NO clause boundary (，,；;：:、（）()[]。！？!?) in that gap. So a marker in an
 *  earlier clause ("⛔ 不要跳过：前置 `gap-x`") does not negate this occurrence, and the match stays
 *  local to the keyword. This is the same kind of lexical guard as `isSiblingMention` below — the
 *  repo's accepted precedent that "a mention is not a declaration" — applied to the KEYWORD rather
 *  than to the id (⛔ deliberately NOT a positive-keyword blacklist: that drifts with wording, and
 *  the previous widen of the keyword set is precisely what amplified this false-positive side).
 *
 *  MEASURED on the full store at landing (2026-09-11, 2026 task files): scope+polarity together
 *  drop 105 refs across 82 tasks — 102 by SCOPE, 3 by POLARITY, 0 ADDED anywhere (a strict
 *  narrowing) — and all 82 are `done`/`superseded`, so the derived pool view (ready/excluded/
 *  candidates/promotions) is byte-identical before and after. The guard fires rarely (3/2026
 *  tasks) and each firing was inspected: all three sentences are traceability notes ("与已有任务
 *  关系"、"不由本任务的阻塞承担"、"无法区分阻塞/非阻塞"), none is a prereq claim. */
const NEGATION_MARKER_RE =
  /(?:(?:不|非|无|未|勿)|(?<![A-Za-z0-9_-])(?:not|no)(?![A-Za-z0-9_-]))[^，,；;：:、（）()\[\]。！？!?]{0,8}$/;
/** The fixed idiom 不得不 ("have to") is an AFFIRMATIVE obligation, not a negation — but it carries
 *  不, so it would otherwise be read as one ("不得不先完成 `gap-x`" would lose a genuine prereq).
 *  Neutralised (same-length, so the `$`-anchored geometry is unchanged) before the marker test. */
const AFFIRMATIVE_IDIOM_RE = /不得不/g;
/** How far before a keyword occurrence the negation window reaches. */
const NEGATION_WINDOW = 16;

/** MIRROR arm — the negation sitting IMMEDIATELY AFTER the keyword occurrence, which the
 *  before-only window above is structurally incapable of seeing. English writes the same denial in
 *  the opposite order: `Depends_on: none (…)`, `Depends on nothing;`. There `Depends_on` matches
 *  PREREQ_KEYWORD_RE and it opens the sentence, so the before-window has nothing to match against and
 *  the sentence reads as a DECLARATION (production, 2026-09-15: one fully four-artifact-complete task
 *  was refused promotion for rounds 378-382+ on `prosePrereqGap=[gap-driver-status-…]`, where the
 *  named task was already `done` and the sentence's whole point was that it is NOT a prereq).
 *
 *  Shape: `^` — between the keyword and the marker only FIELD-SEPARATOR chars may sit (`[\s:：=]*`),
 *  then the marker, then a trailing word boundary. Concretely:
 *    - the separator class is what makes `Depends_on: none` match (`: ` is two of its chars) while
 *      keeping `depends_on (not just via extra escape hatch)` — a real AC line in
 *      `gap-unified-frontmatter-parser` — AFFIRMATIVE: `(` is not a separator, so a qualifier in the
 *      parenthetical is not read as a denial OF the keyword. It is deliberately tiny: `，`/`；`/`。`
 *      are NOT in it, so a denial in a LATER clause cannot reach back and disarm this occurrence
 *      (the mirror of the before-arm's no-clause-crossing rule).
 *    - `^` makes the leading lookbehind unnecessary (nothing precedes position 0 of the slice): the
 *      marker always sits either at the slice start or right after a non-word separator.
 *    - the TRAILING `(?![A-Za-z0-9_-])` is the load-bearing one, and `-` is in that class on purpose:
 *      it is what keeps `nonetheless` / `note` / `now` from reading as `no`, and
 *      `not-yet-landed` from reading as `not`.
 *  The window is the same NEGATION_WINDOW the before-arm uses (no new geometry; `: none` consumes 6
 *  of the 16).
 *
 *  ⚠️ KNOWN BOUNDARY (documented, deliberately NOT coded around): the idiomatic "depends on nothing
 *  but `gap-x`" ASSERTES `gap-x` as the sole prereq, yet this arm reads it as negated — a false
 *  negative. It is left unguarded because the shape has **0 occurrences in all 2202 task files**
 *  (grepped: `nothing but` appears nowhere in the corpus, and neither does keyword+`none|no|not|
 *  nothing`+`but`). Per the repo's discipline, a mechanism for a thing that has never happened is a
 *  liability, not a safeguard — if it ever appears, this is the line to revisit. */
const NEGATION_MARKER_AFTER_RE = /^[\s:：=]*(?:none|nothing|not|no)(?![A-Za-z0-9_-])/;

/** Is the keyword occurrence spanning `[keywordStart, keywordEnd)` explicitly negated? Both arms are
 *  per-OCCURRENCE (a sentence that denies one construction and declares another still declares) and
 *  neither may look past a clause boundary. */
function isNegatedPrereqKeyword(sentence, keywordStart, keywordEnd) {
  const before = sentence
    .slice(Math.max(0, keywordStart - NEGATION_WINDOW), keywordStart)
    .replace(AFFIRMATIVE_IDIOM_RE, "...");
  if (NEGATION_MARKER_RE.test(before)) return true;
  const after = sentence.slice(keywordEnd, keywordEnd + NEGATION_WINDOW);
  return NEGATION_MARKER_AFTER_RE.test(after);
}

/** Does this SENTENCE assert a prerequisite — i.e. carry ≥1 prereq-keyword occurrence that is not
 *  negated? Negation is judged per occurrence, so a sentence that both denies one construction and
 *  declares another still declares ("阻塞 `gap-a`；⛔ 不另立 depends_on 边：`gap-b`" keeps `gap-a`). */
export function declaresPrereq(sentence) {
  PREREQ_KEYWORD_SCAN_RE.lastIndex = 0;
  let m;
  while ((m = PREREQ_KEYWORD_SCAN_RE.exec(sentence)) !== null) {
    if (!isNegatedPrereqKeyword(sentence, m.index, m.index + m[0].length)) return true;
  }
  return false;
}

/** Global scan copy of PREREQ_KEYWORD_RE (same source/flags + `g`), reset per declaresPrereq call.
 *  Kept separate so the exported PREREQ_KEYWORD_RE stays the stateless `test()` predicate callers
 *  (and tests) already use. */
const PREREQ_KEYWORD_SCAN_RE = new RegExp(PREREQ_KEYWORD_RE.source, `${PREREQ_KEYWORD_RE.flags}g`);

/** Dedup-backlink exemption marker (Plan 3). `quay-file-task` step 2 ORDERS the author of a new
 *  task to cite the related-but-distinct ids it found — "note the related id in the new task's
 *  Proposal/Finding for traceability" — and a traceability paragraph that happens to use a gating
 *  word ("⛔ 不重复立案…不另立 depends_on 边") then silently made the task promotion-ineligible.
 *  The two conventions fought each other. A paragraph whose first non-whitespace content is this
 *  marker is read as traceability ONLY: no prereq keyword in it counts, whatever it says.
 *
 *  Node-side note: this is the marker the skill writes, so the two sides share one literal. */
export const DEDUP_REF_MARKER = "<!-- dedup-ref -->";

/** A paragraph is dedup-exempt when the marker OPENS it (first non-whitespace content). Anchoring on
 *  the paragraph start — rather than "the marker appears anywhere" — keeps a task that merely QUOTES
 *  the marker (e.g. this task's own AC4) from exempting the paragraph it quotes it in. */
function isDedupExemptParagraph(para) {
  return para.trimStart().startsWith(DEDUP_REF_MARKER);
}

/** The SENTENCE-scoped twin of DEDUP_REF_MARKER (gap-prose-prereq-exemption-paragraph-scoped-not-
 *  sentence). A separate literal on purpose: `startsWith` on the paragraph marker must keep meaning
 *  "opens the paragraph", and the sentence marker must not be readable as one.
 *
 *  WHY IT EXISTS — the asymmetry the paragraph marker cannot cover. SCOPE was narrowed from paragraph
 *  to SENTENCE (see the Plan 1 comment on prosePrereqScan), but the EXEMPTION stayed paragraph-scoped.
 *  So a citation sentence sitting inside a list block had no reachable exemption: `## AC` is ONE
 *  paragraph (paragraphs split on blank lines, and the `- [ ]` items are hard-wrapped single-spaced
 *  lines), so exempting the paragraph exempts the whole AC list — including the genuine prereq
 *  declarations AC is the most common home of. The finer the judgment got, the LESS escapable the
 *  false positive became at exactly the most citation-dense position.
 *
 *  MEASURED (production root, 2026-09-24): `gap-superseded-dependency-blocks-dispatch-forever` —
 *  four artifacts complete, self-touch present, Touches resolving, every other pool criterion passed —
 *  sat excluded for 40+ consecutive rounds (`.quay/worker-round.jsonl` rounds 43→48 onward, all
 *  `pool-empty`) on ONE AC3 line: 「且 `gap-ac194-production-criterion-owner` 的生产 `depends_on`
 *  里现在还有第二条活边」, a sentence that names the OTHER task's `depends_on` FIELD (traceability)
 *  but matches the keyword. The author had already put `<!-- dedup-ref -->` on two other paragraphs
 *  and it could not help here: the offending sentence is inside `## AC`, whose other sentences are
 *  non-triggering, so a paragraph-level exemption would have blinded the AC list wholesale.
 *
 *  QUOTING GEOMETRY — the same species of guard as the paragraph marker's "must OPEN the paragraph",
 *  chosen so a task merely DISCUSSING the marker does not exempt the sentence it discusses it in: the
 *  marker is read off the INLINE-CODE-STRIPPED sentence, and quoting a marker in this repo's prose
 *  means wrapping it in backticks (every existing dedup-ref test does exactly that). A bare marker in
 *  a sentence is therefore an author's explicit annotation; a backtick-wrapped one is an illustration.
 *  (The paragraph arm needs no such rule because its `startsWith` anchor already excludes quotations.) */
export const DEDUP_REF_INLINE_MARKER = "<!-- dedup-ref:inline -->";

/** The same token in terminator-free delimiters. An HTML comment OPENS with `<!`, and `!` is one of
 *  SENTENCE_SPLIT_RE's terminators — so the author-facing literal CANNOT survive sentence splitting,
 *  and a sentence-scoped check run on the split pieces would degrade to matching the fragment
 *  `-- dedup-ref:inline -->`. Neutralise it BEFORE splitting so the marker arrives at the sentence
 *  check intact — the same trick this file already uses to keep the affirmative idiom `不得不` from
 *  reading as a negation marker (AFFIRMATIVE_IDIOM_RE).
 *
 *  The paragraph-scoped marker needs none of this: it is tested with `startsWith` on the UNSPLIT
 *  paragraph, so its `!` never reaches SENTENCE_SPLIT_RE. That asymmetry is precisely why the
 *  paragraph scope worked and a naive sentence scope would not.
 *
 *  The delimiters are deliberately NOT prose-reachable (`<<…>>` is not a markdown construct, and
 *  this spelling appears nowhere in the task corpus): the sentinel is only ever produced by
 *  `neutralizeInlineMarker`, so prose that happens to spell something similar cannot self-exempt. */
const NEUTRAL_INLINE_MARKER = "<<dedup-ref:inline>>";

/** Replace the inline marker with its terminator-free twin, so splitting cannot shred it. */
function neutralizeInlineMarker(text) {
  return text.split(DEDUP_REF_INLINE_MARKER).join(NEUTRAL_INLINE_MARKER);
}

/** Is this SENTENCE annotated as traceability-only? See DEDUP_REF_INLINE_MARKER for the geometry.
 *
 *  ⚠️ The argument is expected to come from NEUTRALISED text (the scan neutralises before splitting),
 *  so the token searched for here is NEUTRAL_INLINE_MARKER, not the author-facing literal. Getting
 *  that backwards is SILENT — the check simply never fires and the exemption looks inert rather than
 *  broken (硬规则③b's failure shape), which is why the two names are kept visually distinct.
 *
 *  The marker must sit IN the sentence — append it to the offending line, or prefix that same line;
 *  putting it alone on its own line does NOT work (that line becomes its own sentence piece, so the
 *  claim it would exempt lives in a different piece). That is deliberate: a marker on a line of its
 *  own makes "which sentence does this apply to?" ambiguous, and a whole-paragraph exemption already
 *  exists for the case where an entire paragraph is traceability. */
function isDedupExemptSentence(sentence) {
  return stripInlineCodeSpans(sentence).includes(NEUTRAL_INLINE_MARKER);
}

/** Split a paragraph into sentences (empty/whitespace-only pieces dropped). */
function splitSentences(text) {
  return text.split(SENTENCE_SPLIT_RE).filter((s) => s.trim().length > 0);
}

/** Read a task's `status:` frontmatter field straight off disk (null when the file/field is absent).
 *  Used to drop refs to NON-GAP targets — `superseded` (a retired task is not a valid current-prereq
 *  target: its body reference is a stale name; the successor carries the real dependency) and `done`
 *  (a finished task is not an UNSATISFIED prereq). Every other value, including null, is left to the
 *  caller's fail-closed test. */
function readTaskStatusOnDisk(tasksDir, id) {
  const file = path.join(tasksDir, `${id}.md`);
  if (!fs.existsSync(file)) return null;
  const head = fs.readFileSync(file, "utf8");
  const fm = head.match(/^---\n([\s\S]*?)\n---/);
  return fm ? readFrontField(fm[1], "status") : null;
}

/** Add `id` to `refs` when it is a real UNSATISFIED prereq target. Every reader below shares this one
 *  resolution filter, so the exemption scopes can never disagree about what counts as a target. */
function addResolvedRef(tasksDir, refs, id) {
  if (refs.has(id)) return;
  const status = readTaskStatusOnDisk(tasksDir, id);
  // A retired task (`superseded`) is not a current-prereq target — its successor carries the real
  // dependency. A FINISHED task (`done`) is not an UNSATISFIED prereq — the cited reference is a
  // satisfied one. Both are non-gaps; every OTHER value (todo / ready / in-progress / "" / a junk
  // token / null) stays IN the gap set, fail-closed: a status this function cannot read must never
  // be mistaken for `done` (硬规则③b — 读不懂不得伪装成合格). Dropping `done` here is what makes the
  // citing task self-healing: before it, a prose sentence whose cited task later COMPLETED stayed a
  // permanent promotion block (production, 2026-09-18: 88 consecutive skips of
  // gap-touches-parser-early-subheading-latch-hides-declaration on
  // prosePrereqGap=[gap-git-history-window-notes-ref-dominates], whose cited task had been done
  // since 14:28Z that day — no future event could ever clear it, so the only exit was a human
  // rewording the sentence).
  if (status === "superseded" || status === "done") return;
  const file = path.join(tasksDir, `${id}.md`);
  if (fs.existsSync(file)) refs.add(id);
}

/** Harvest one declaring SENTENCE's ids of one citation FORM into `into` (sibling mentions dropped). */
function collectSentenceRefs(sentence, citationRe, tasksDir, into) {
  for (const m of sentence.matchAll(citationRe)) {
    if (isSiblingMention(sentence, m.index, m.index + m[0].length)) continue;
    addResolvedRef(tasksDir, into, m[1]);
  }
}

/** THE single prose-prereq SCAN. `prosePrereqRefs` / `prosePrereqGap` / `prosePrereqAssessment` are
 *  all derived from it, so the two exemption scopes share one pass and cannot drift apart. Two
 *  citation forms are recognized (both gated by the prereq keyword on the sentence — the keyword
 *  decides whether the sentence DECLARES a prerequisite at all):
 *    - wikilinks `[[id]]`, matched on an inline-backtick-stripped copy so a QUOTED wikilink stays an
 *      illustrative mention (the original stripCodeSpans intent);
 *    - inline backtick spans `` `id` `` — the repo's dominant citation form (≈11:1 over wikilinks),
 *      matched on a fence-only copy (inline spans are KEPT here because they ARE the citation).
 *  Scope + polarity are the two axes the paragraph-scoped version got wrong
 *  (gap-prose-prereq-negation-blind-and-paragraph-scoped):
 *    - SCOPE is the SENTENCE, never the paragraph — a keyword in one sentence may not claim ids in
 *      another (see SENTENCE_SPLIT_RE / splitSentences);
 *    - POLARITY is checked per keyword occurrence — a sentence whose only keyword occurrences are
 *      NEGATED ("⛔ 不另立 depends_on 边") declares nothing (see declaresPrereq).
 *  An EXEMPT statement is traceability rather than a prereq claim, and the exemption exists at BOTH
 *  scopes the judgment has (gap-prose-prereq-exemption-paragraph-scoped-not-sentence — the marker
 *  family is only useful to the extent it reaches every granularity the detector does):
 *    - a paragraph OPENED with DEDUP_REF_MARKER ⇒ exempt wholesale (the whole paragraph is skipped);
 *    - a SENTENCE carrying DEDUP_REF_INLINE_MARKER ⇒ that sentence alone is exempt, which is the only
 *      reachable form inside a one-paragraph list block such as `## AC` (see that marker's doc).
 *  Exemptions SPLIT the scan's output instead of erasing it: a sentence that declares and is exempt
 *  lands in `exempted`, not in `declared`. That is deliberate (硬规则③b) — the two are separate
 *  return VALUES so a caller can tell "this task's only declaration is an exempted citation" from
 *  "this task declares nothing", which one merged empty array could not express.
 *  Two further ref-level filters keep the detector PRECISE (a sibling/heritage mention is not a
 *  prereq):
 *    - a ref whose context carries a sibling marker is dropped (see SIBLING_MENTION_RE);
 *    - a ref to a SUPERSEDED task (its successor is the real prereq) or to a DONE task (a finished
 *      task is not an UNSATISFIED prereq) is dropped — see `addResolvedRef` for why the `done` arm is
 *      what makes the citing task self-healing rather than permanently blocked.
 *  Only ids that resolve to an existing task file whose status is neither `superseded` nor `done` are
 *  returned; todo / ready / in-progress / unreadable status stay in the set (fail-closed). */
function prosePrereqScan(body, tasksDir) {
  const declared = new Set();
  const exempted = new Set();
  const noFence = stripFences(body);
  // Neutralise the inline marker BEFORE any splitting (its own `!` would otherwise be eaten by
  // SENTENCE_SPLIT_RE — see NEUTRAL_INLINE_MARKER). Everything downstream reads the neutralised
  // text; only the marker's spelling differs, so ids, keywords and polarity are untouched.
  const splittable = neutralizeInlineMarker(noFence);
  const inlineStripped = stripInlineCodeSpans(splittable);
  const paras = splittable.split(/\r?\n\s*\r?\n/);
  const inlineParas = inlineStripped.split(/\r?\n\s*\r?\n/);
  for (let i = 0; i < paras.length; i++) {
    const para = paras[i];
    // Dedup-backlink exemption, paragraph scope (Plan 3): a paragraph the author OPENED with the
    // marker is traceability, not a prereq claim — no keyword in it counts (see DEDUP_REF_MARKER).
    if (isDedupExemptParagraph(para)) continue;
    // Cheap paragraph gate first (unchanged): no keyword anywhere ⇒ nothing to attribute.
    if (!PREREQ_KEYWORD_RE.test(para)) continue;
    const inlinePara = inlineParas[i] ?? "";
    // The keyword→id association is SENTENCE-scoped (Plan 1) and a sentence only declares when it
    // carries a NON-NEGATED keyword occurrence (Plan 2) — see SENTENCE_SPLIT_RE / declaresPrereq.
    // PLAN 4: each declaring sentence then lands in ONE of the two sets — `exempted` when the
    // sentence itself is annotated (dedup-ref, sentence scope), else `declared`. The wikilink arm
    // reads the inline-STRIPPED sentence (a quoted wikilink is an illustration); the backtick arm
    // reads the fence-only one (inline spans ARE the citation) — which is why isDedupExemptSentence
    // strips inline spans itself rather than relying on its input already being stripped.
    for (const sent of splitSentences(inlinePara)) {
      if (!declaresPrereq(sent)) continue;
      collectSentenceRefs(sent, WIKILINK_RE, tasksDir, isDedupExemptSentence(sent) ? exempted : declared);
    }
    for (const sent of splitSentences(para)) {
      if (!declaresPrereq(sent)) continue;
      collectSentenceRefs(sent, BACKTICK_ID_RE, tasksDir, isDedupExemptSentence(sent) ? exempted : declared);
    }
  }
  return { declared, exempted };
}

/** Task ids referenced inside prereq-declaration SENTENCES of the body — the EFFECTIVE declarations
 *  (`prosePrereqScan`'s `declared`). Sentence-scoped exempt citations are NOT here; they are reported
 *  separately by `prosePrereqAssessment`, never silently dropped. See `prosePrereqScan` for the full
 *  contract (citation forms, scope, polarity, both exemption scopes, resolution filter). */
export function prosePrereqRefs(body, tasksDir) {
  return [...prosePrereqScan(body, tasksDir).declared];
}

/** Prose-declared prerequisites that are NOT expressed as a relation edge. Empty array = no gap (all
 *  prose-declared prereqs are also edges, or there are none). A non-empty result is the fail-closed
 *  signal: this task declares a prerequisite the mechanisms cannot see. */
export function prosePrereqGap(body, frontmatterRaw, tasksDir) {
  const { declared } = prosePrereqScan(body, tasksDir);
  if (declared.size === 0) return [];
  const edges = relationEdges(frontmatterRaw);
  return [...declared].filter((r) => !edges.has(r));
}

/** The FULL prose-prereq judgment, three-valued (硬规则③b — a reader must be able to tell "checked and
 *  clean" from "exempted" from "not evaluated"; `gap` alone cannot, because every clean outcome
 *  collapses to `[]`):
 *    - `declared`   ids cited by a declaring, NON-exempt sentence (== `prosePrereqRefs`);
 *    - `exempted`   ids cited by a declaring sentence the author annotated with
 *                   DEDUP_REF_INLINE_MARKER — removed from the gap set by an EXPLICIT annotation, and
 *                   reported here so that removal stays observable rather than indistinguishable
 *                   from "there was nothing to find";
 *    - `gap`        `declared` minus the ids that are already relation edges (== `prosePrereqGap`,
 *                   the exclusion driver);
 *    - `evaluated`  `true` — this scan is total over the body (it always runs, on any input), so the
 *                   third state is expressed by the three LISTS, not by a flag that could only ever
 *                   take one value. It is carried explicitly so a consumer that reads a bare `[]`
 *                   from an upstream wrapper still has a shape that can say "not evaluated" without a
 *                   type change (硬规则③b: no output vocab that lacks an "unevaluated" state).
 *  A task with no prose prereq at all reads `declared: [], exempted: [], gap: []`; a task whose only
 *  declaration is an exempted citation reads `declared: [], exempted: [<id>], gap: []`. Two DIFFERENT
 *  readings — which is the whole point. */
export function prosePrereqAssessment(body, frontmatterRaw, tasksDir) {
  const { declared, exempted } = prosePrereqScan(body, tasksDir);
  const edges = relationEdges(frontmatterRaw);
  return {
    evaluated: true,
    declared: [...declared].sort(),
    exempted: [...exempted].sort(),
    gap: [...declared].filter((r) => !edges.has(r)).sort(),
  };
}

/** Mechanical strategic-traceability grep: does the body reference a written strategic question
 *  (the orchestration/ strategic-doc naming convention — FINDING-, SYNTHESIS-, SPEC-, or
 *  REVIEW-cadence)? */
export function strategicTraceable(body) {
  return STRATEGIC_REF_RE.test(body);
}

/** Declared Touches scale — { hasSection, count }. No Touches section = unknown scope (high cost). */
export function touchesScale(body) {
  const { hasSection, globs } = parseTouches(body);
  return { hasSection, count: globs.length };
}

/** The consolidation declaration — `extra.consolidates: N` (N = the number of duplicate
 *  implementations this task consolidates away). A MECHANICAL frontmatter field (parseTask's `extra`
 *  projection, the same single YAML parser readDependsOn uses), NOT body prose — a task that only
 *  SAYS it consolidates in prose has no `extra.consolidates` field and reads 0 here (the negative
 *  control: this axis must not become a second STRATEGIC_REF_RE keyword match). Returns the declared
 *  N as a non-negative integer; 0 when the field is absent / non-numeric / ≤0 (fail-open — absence
 *  means "not consolidating"). The axis weight is BINARY (N>0), not scaled by N: the magnitude is
 *  reported for post-landing reverse-verification (net-deleted implementation count), but scaling
 *  value by N would make it unbounded and gameable. */
export function readConsolidates(task) {
  const extra = task && task.extra && typeof task.extra === "object" && !Array.isArray(task.extra) ? task.extra : {};
  const n = Number(extra.consolidates);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** The composite relevance signal for one task. All inputs mechanical (grep / frontmatter fields /
 *  touches count) — no human scoring. `childrenByTask` / `parentRefCount` are precomputed once per
 *  analyzeTasks call (blocking needs to know if ANY other task names this id as its parent).
 *  `suiteBlockingIds` (a Set of task ids, optional) is the consecutive-red-window signal
 *  (gap-ready-relevance-blind-to-suite-blocking-signal AC2): a task implicated in the current
 *  suite-blocking window gets `blocking` flipped true, `blocking_suite` true, and a value bonus
 *  (SUITE_BLOCKING_WEIGHT) so it jumps the dispatch queue. */
export function computeRelevance(id, task, childrenByTask = new Map(), parentRefCount = new Map(), suiteBlockingIds = null, dependedOnCount = new Map()) {
  const strategic = strategicTraceable(task.body);
  const children = childrenByTask.get(id) || [];
  const suiteBlocking = suiteBlockingIds ? suiteBlockingIds.has(id) : false;
  // gap-value-priority-signal-degraded-to-1-over-cost AC1 — the blocking axis取数 gap: blocking read
  // only parent/children frontmatter, so a task that OTHER tasks `depends_on` (a reverse dependency
  // edge — its landing unblocks dependents, the same semantic as being named parent) read blocking N.
  // `dependedOnCount` counts how many tasks list this id in their `depends_on`; >0 flips blocking true.
  const dependedOn = (dependedOnCount.get(id) || 0) > 0;
  const blocking = children.length > 0 || (parentRefCount.get(id) || 0) > 0 || dependedOn || suiteBlocking;
  // gap-dispatch-value-has-no-consolidation-axis — the SUBTRACTION/CONSOLIDATION axis: a mechanical
  // `extra.consolidates: N` declaration (N = duplicate implementations consolidated away), NOT body
  // prose. Binary (N>0), weighted CONSOLIDATION_WEIGHT — see the value-function comment for why.
  const consolidates = readConsolidates(task);
  const consolidating = consolidates > 0;
  const { hasSection, count } = touchesScale(task.body);
  const cost = hasSection ? count : 0;
  const costBenefit = hasSection && count > 0 ? Math.min(1, 1 / count) : 0;
  const value = (strategic ? STRATEGIC_WEIGHT : 0) + (blocking ? BLOCKING_WEIGHT : 0) + (suiteBlocking ? SUITE_BLOCKING_WEIGHT : 0) + (consolidating ? CONSOLIDATION_WEIGHT : 0) + costBenefit;
  const v = Number(value.toFixed(3));
  // reason's blocking clause names the blocking source(s): children / parent-ref / depends-on / suite.
  const blockSources = [];
  if (children.length > 0) blockSources.push(`${children.length} ${children.length === 1 ? "child" : "children"}`);
  if ((parentRefCount.get(id) || 0) > 0) blockSources.push(`parent-ref ${parentRefCount.get(id)}`);
  if (dependedOn) blockSources.push(`depends-on ${dependedOnCount.get(id)}`);
  if (suiteBlocking) blockSources.push("suite");
  return {
    id,
    strategic,
    blocking,
    blocking_suite: suiteBlocking,
    consolidating,
    consolidates,
    cost,
    value: v,
    reason:
      `value ${v} · strategic ${strategic ? "Y" : "N"} · ` +
      `blocking ${blocking ? `Y(${blockSources.join(" · ")})` : "N"} · ` +
      `suite-blocking ${suiteBlocking ? "Y" : "N"} · ` +
      `consolidating ${consolidating ? `Y(${consolidates})` : "N"} · ` +
      `cost ${cost} touch${cost === 1 ? "" : "es"}`,
  };
}

/** The depends_on REVERSE-EDGE index (gap-value-priority-signal-degraded-to-1-over-cost AC1, extracted
 *  as a standalone helper for gap-ff-starvation-no-dynamic-cap-relief): how many tasks list each id in
 *  their `depends_on`. A task others depend on IS blocking (its landing unblocks dependents) — the same
 *  semantic as being named `parent`. `analyzeTasks` builds this map once and feeds it to computeRelevance
 *  (single source — the ff-starvation relief reuses it to order starved live tasks「阻塞下游多的优先纾解」,
 *  never a parallel copy). Pure. */
export function computeDependedOnCount(allTasks) {
  const dependedOnCount = new Map();
  for (const [, t] of allTasks) {
    for (const d of readDependsOn(t.frontmatterRaw)) {
      dependedOnCount.set(d, (dependedOnCount.get(d) || 0) + 1);
    }
  }
  return dependedOnCount;
}

// ── Consecutive-red-window reader (gap-ready-relevance-blind-to-suite-blocking-signal AC2/AC4) ──────
// Best-effort JSONL parse of the .quay ledgers the outer's full-suite runner already writes. Absent
// file / corrupt line ⇒ skip (an absent ledger = no suite history = no suite-blocking signal) — the
// shared fail-open family of gate-script-base.ts's readJsonLines, which is where the reader now lives
// (semantic-dedup-scan finding `readjsonlines-seven-defs-three-behaviors`).
//
// ⚠️ `readJsonLines` is re-exported here, NOT re-implemented: it is imported from gate-script-base.ts
// and named in this module's export surface because plugin/test/helpers/ready-pool-check-harness.mjs
// blanket-imports it from THIS module by name (removing the name would fail that harness's link).
export { readJsonLines };

/** Read <root>/.quay/verification-round.jsonl — one row per full-suite run. Absent ⇒ []. */
export function readVerificationRounds(root) {
  return readJsonLines(path.join(root, ".quay", "verification-round.jsonl"));
}

/** AC84 (gap-ac84-suite-source-starvation-reader-disposition AC2) — read
 *  <root>/.quay/per-task-suite-records.jsonl — the ONLY ongoing suite data source after AC84 retired
 *  the outer's auto-suite (the runner no longer writes verification-round.jsonl; full-suite-state.json
 *  has no writer). Written by per-task-suite-record.ts (taskId/runId/state/laneCount/durationMs/
 *  failedFiles/fullSuiteRan/skipReason/startedAt/finishedAt). Absent ⇒ []. */
export function readPerTaskSuiteRecords(root) {
  return readJsonLines(path.join(root, ".quay", "per-task-suite-records.jsonl"));
}

// ── ZERO-COMMIT ORPHAN-FINALIZED ATTEMPTS (gap-meta-finalizeorphandispatch) ────────────────────────
// The driver's attempt ledger is the ONLY carrier that holds the driver's OWN MEASUREMENT of an
// attempt's output. `notYetFlipped`'s standalone `allChecked` arm is a SELF-REPORT (the task body's
// boxes); every other arm is work-landed evidence. An attempt the reconcile finalized as an orphan
// AFTER measuring (a) the worker's death and (b) a task branch with ZERO commits produced nothing —
// so the `- [x]` boxes the task body carries at that moment are a writeback of an attempt that
// landed no work. Measured 2026-12-23: `gap-goal923-served-model-provenance-enforceable-ac` ready +
// 6/6 boxes + zero-commit orphan finalize ⇒ `allChecked` alone excluded it as a done-flip and no
// fan-in existed to flip it (AC-1045/AC-1046 stayed not-evaluated, pool empty).
//
// ⛔ This is NOT a second "did the work land?" judge (the arms in notYetFlipped are); it is the
// NEGATIVE half — the driver proved THIS attempt produced nothing. Strictly fail-closed:
// `orphan_pid_liveness` must be the MEASURED "exited" (never "alive"/"unknown" — 硬规则 3b) and
// `worktree_cleanup_has_commits` must be the MEASURED `false` (cleanupOrphanWorktree writes `null`
// when it could not read the branch, and `null` is NOT zero commits). Absent/unreadable ledger ⇒
// empty set ⇒ no veto ⇒ today's behavior (the only direction that can un-exclude a task).

/** Read `<root>/.quay/worker-outcome.jsonl` — one row per attempt (driver runtime state, gitignored).
 *  Absent ⇒ [] (same fail-open family as the other `.quay` ledger readers above). */
export function readWorkerOutcomes(root) {
  return readJsonLines(path.join(root, WORKER_OUTCOME_REL));
}

/** The task ids whose **latest** outcome row is a zero-commit orphan finalize. Line order = time
 *  order (the file is append-only), so the last row for an id is its current attempt state — a LATER
 *  attempt supersedes the orphan (the same "the ledger's latest row is the present state" reading
 *  driver-filters' latestWorkerOutcome uses for ff-retry eligibility). ONE pass over the ledger for
 *  the whole pool scan (⛔ never a per-task re-read). */
export function readZeroCommitOrphanFinalizedTasks(root) {
  const latestById = new Map();
  for (const rec of readWorkerOutcomes(root)) {
    if (!rec || typeof rec.task !== "string") continue;
    latestById.set(rec.task, rec);
  }
  const out = new Set();
  for (const [id, rec] of latestById) {
    if (isZeroCommitOrphanFinalizedOutcome(rec)) out.add(id);
  }
  return out;
}

/** A record produced by `finalizeOrphanDispatch` on a **measured dead** worker whose task branch
 *  carried **measured zero** commits. Both facts are structured fields the driver writes (the
 *  failure_reason prose is never parsed — 硬规则 2). */
export function isZeroCommitOrphanFinalizedOutcome(rec) {
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return false;
  return (
    rec.final_state === "failed" &&
    rec.orphan_pid_liveness === "exited" &&
    rec.worktree_cleanup_has_commits === false
  );
}

/** Classify one suite-result row as RED (suite not green). Canonical rows carry `state`
 *  ("red"|"green"); legacy rows (the appendSuiteDurationRecord shape) carry only pass/fail. An
 *  aborted round (state:red, reason:aborted — or a per-task record's explicit state:"aborted") is
 *  STILL red — the suite is not green — so it does NOT break the consecutive window (the manager's
 *  own reading counts round-192/193/195/196 as consecutive red with round-194 aborted in between);
 *  it just contributes no failure attribution. */
export function isRedRound(r) {
  if (!r) return false;
  if (r.state === "red" || r.state === "aborted") return true;
  if ((r.state === undefined || r.state === null) && Number(r.fail) > 0) return true;
  return false;
}

/** AC84 (gap-ac84-suite-source-starvation-reader-disposition AC2) — is a suite-result row a DOC-ONLY
 *  SKIP (per-task-suite-record with fullSuiteRan === false — NO full suite ran)? A skip says NOTHING
 *  about the suite, so it is NEUTRAL to the red window: it neither counts toward consecutive red nor
 *  breaks the window (a green skip must not reset a red window — the suite has not gone green; a skip
 *  must not add a red). Verification-round rows (no fullSuiteRan field) are never skips. */
export function isSuiteRecordSkip(r) {
  return Boolean(r) && r.fullSuiteRan === false;
}

/** Count consecutive RED rounds at the END of the round history (last row backwards). A green round
 *  breaks the window; an aborted round is still red (does not break it). AC84: a doc-only skip
 *  (fullSuiteRan === false) is NEUTRAL — neither counts nor breaks. */
export function consecutiveRedRounds(rounds) {
  let n = 0;
  for (let i = rounds.length - 1; i >= 0; i--) {
    const r = rounds[i];
    if (isSuiteRecordSkip(r)) continue; // doc-only skip — neutral, no suite verdict
    if (isRedRound(r)) n++;
    else break;
  }
  return n;
}

/** AC84 (gap-ac84-suite-source-starvation-reader-disposition AC1) — derive the reference DEFAULT lane
 *  from the records the RUNNER ACTUALLY wrote, instead of the checker's own env (which can diverge:
 *  the runner recorded laneCount=16 with QUAY_MAX_OVERSUBSCRIPTION=2, while the checker's env reads
 *  oversub=1 ⇒ defaultLaneCount()=8 ⇒ every normal round looked like an experiment round ⇒
 *  consecutiveRed 恒 0 / window_active 恒 false since round 24). The runner's normal-lane reference is
 *  the MODE of the recorded laneCounts — the lane it used for typical (non-experiment) rounds. A
 *  doc-only skip (fullSuiteRan === false, laneCount ~1) is NOT a lane observation (no full suite ran).
 *  No laneCount data / empty ⇒ `fallback` (the env-derived defaultLaneCount()). */
export function deriveDefaultLane(records, fallback) {
  const lanes = new Map();
  for (const r of records || []) {
    if (!r || r.fullSuiteRan === false) continue;
    const lane = Number(r.laneCount);
    if (Number.isFinite(lane) && lane >= 1) lanes.set(lane, (lanes.get(lane) || 0) + 1);
  }
  let bestLane = null;
  let bestCount = 0;
  for (const [lane, count] of lanes) {
    if (count > bestCount) { bestCount = count; bestLane = lane; }
  }
  return bestLane !== null ? bestLane : fallback;
}

/** gap-suite-blocking-experiment-rounds-count-toward-consecutive-red AC2 — is a verification-round a
 *  one-off CONTROLLED-EXPERIMENT round (excluded from the consecutive-red count)? Mechanically
 *  identifiable by a NON-DEFAULT laneCount: the default lane is the RUNNER's ACTUAL normal lane —
 *  since AC84 (gap-ac84-suite-source-starvation-reader-disposition AC1) the reference default is
 *  derived from the records the runner actually wrote (deriveDefaultLane — the MODE laneCount, e.g.
 *  16 on this box), NOT the checker's own env (which read oversub=1 ⇒ 8 and misclassified every normal
 *  round as an experiment). A record with NO laneCount field (legacy rows) is NOT an experiment round —
 *  only an EXPLICIT non-default laneCount marks one, so existing/legacy rounds keep counting normally. */
export function isExperimentRound(r, defaultLane) {
  if (!r) return false;
  if (r.laneCount === undefined || r.laneCount === null) return false;
  const lane = Number(r.laneCount);
  const def = Number(defaultLane);
  return Number.isFinite(lane) && Number.isFinite(def) && lane !== def;
}

/** Collect the failure-file set implicated by a set of red rounds + the state file's failures.
 *  A round may carry its own `failures` array (fixture / the round-record writer — gap-suite-round-
 *  record-missing-failures-field AC2 now writes failures[] into red round records); the state file's
 *  failures[] is the production source for the LATEST red run. Files are repo-relative paths.
 *  gap-streaming-red-cascade-amplifies-failures-array AC5 — `windowSize` (the CURRENT red window's
 *  consecutive-red count) SLICES the rounds to the last `windowSize` rows: before this, collectFailureFiles
 *  accumulated ALL red rounds' files (a Set that only grows) — 239 historical files vs ~12 in the
 *  current 3-round window — so `touches ∩ failure_files ⇒ stop-dispatch` blocked "touched any
 *  historical failing file", not "touches the current red cause" (monotonic tightening toward a
 *  locked pool, each step looking normal). Omit windowSize (or pass 0/null) for the pre-slice
 *  all-history behavior (backward compat). A no-file entry is NOT silently dropped from the COUNT —
 *  see countUnattributedFailures (AC6); it just cannot join the file set (nothing to attribute). */
/** EPOCH-MILLISECONDS from an ISO-8601 or epoch-seconds timestamp (null/""/unparseable ⇒ NaN).
 *  gap-full-suite-state-stale-no-writer AC2 — the bounded state-union compares the state file's
 *  startedAt against the current window's oldest round's startedAt on a NUMERIC epoch axis, so the
 *  comparison never falls for an ISO-vs-epoch shape mismatch. */
function toEpochMs(v) {
  if (v == null || v === "") return NaN;
  if (typeof v === "number") return Number.isFinite(v) ? (v < 1e12 ? v * 1000 : v) : NaN;
  const n = Number(v);
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(String(v));
  return Number.isNaN(d) ? NaN : d;
}

/** gap-full-suite-state-stale-no-writer AC2 — is the state file's own round INSIDE the current red
 *  window (so its failures are attributable, not a stale frozen red's)?
 *  The state file is a SINGLE-STATE file: when its writer is absent (the detached fan-in suite never
 *  went through full-suite-runner.ts), it freezes at an old red with old failures[]. The unbounded
 *  union injected those old failures into every subsequent suite-blocking computation with NO expiry
 *  ("touched a HISTORICAL failing file", not "touches the current red cause"). The bound: the state's
 *  round is in-window iff its startedAt is NOT strictly older than the window's oldest round.
 *  Backward-compat fallbacks (all "cannot bound ⇒ include", NOT fail-closed — an unboundable bound
 *  must not silently drop a legitimate state failure): no window (0/null/undefined) ⇒ all-history;
 *  no state timestamp / unparseable ⇒ include; no window round carries a parseable startedAt ⇒ include. */
function stateFailuresInWindow(windowSize, windowRounds, stateStartedAt) {
  if (windowSize == null || windowSize <= 0) return true;
  if (stateStartedAt == null || stateStartedAt === "") return true;
  const stateMs = toEpochMs(stateStartedAt);
  if (!Number.isFinite(stateMs)) return true;
  let windowStart = Infinity;
  for (const r of windowRounds) {
    const rMs = toEpochMs(r && r.startedAt);
    if (Number.isFinite(rMs) && rMs < windowStart) windowStart = rMs;
  }
  if (!Number.isFinite(windowStart)) return true;
  return stateMs >= windowStart;
}

export function collectFailureFiles(rounds, stateFailures, windowSize, stateStartedAt) {
  const windowRounds = windowSize != null && windowSize > 0 ? rounds.slice(-windowSize) : rounds;
  const out = new Set();
  for (const r of windowRounds) {
    if (Array.isArray(r && r.failures)) {
      for (const f of r.failures) if (f && f.file) out.add(String(f.file));
    }
    // AC84 (gap-ac84-suite-source-starvation-reader-disposition AC2): a per-task-suite-record
    // carries `failedFiles` (array of file strings) instead of the verification-round `failures`
    // ({file,line}[]). Normalize BOTH shapes so a per-task red record attributes its failed files.
    if (Array.isArray(r && r.failedFiles)) {
      for (const f of r.failedFiles) if (f != null) out.add(String(f));
    }
  }
  // gap-full-suite-state-stale-no-writer AC2 — BOUNDED state union: only union the state file's
  // failures when the state's own round falls INSIDE the current window (see stateFailuresInWindow).
  // No window / no state timestamp ⇒ backward-compat unconditional union (all-history).
  if (stateFailuresInWindow(windowSize, windowRounds, stateStartedAt)) {
    for (const f of stateFailures || []) if (f && f.file) out.add(String(f.file));
  }
  return [...out];
}

/** gap-streaming-red-cascade-amplifies-failures-array AC6 — count the NO-FILE failure entries in a
 *  red window that collectFailureFiles must structurally drop (a no-file entry cannot attribute to a
 *  task's Touches set). Before this task the drop was SILENT (round 130: 3 of 10 failures = 30% had
 *  no file — invisible to every consumer). Reads the round records' `failures` + `unattributed`
 *  segments and the state's `failures` + `unattributed` (derived cascade entries are NOT counted here:
 *  they carry a file and are separately listed in the state's `derived` field — AC1). Same
 *  `windowSize` slicing as collectFailureFiles (AC5). */
export function countUnattributedFailures(rounds, stateFailures, stateUnattributed, windowSize, stateStartedAt) {
  const windowRounds = windowSize != null && windowSize > 0 ? rounds.slice(-windowSize) : rounds;
  let n = 0;
  const bump = (f) => { if (!(f && f.file)) n++; };
  for (const r of windowRounds) {
    for (const f of (r && r.failures) || []) bump(f);
    for (const f of (r && r.unattributed) || []) bump(f);
  }
  // gap-full-suite-state-stale-no-writer AC2 — the SAME bounded union as collectFailureFiles (a stale
  // state's no-file entries must not be counted forever either — same defect class, same bound).
  if (stateFailuresInWindow(windowSize, windowRounds, stateStartedAt)) {
    for (const f of stateFailures || []) bump(f);
    for (const f of stateUnattributed || []) bump(f);
  }
  return n;
}

/** gap-suite-blocking-directory-glob-overbroad AC2 — is `glob` a DIRECTORY glob (a bare directory
 *  such as `plugin/test/` — with or without the trailing slash — or an explicit `dir/**`)? A
 *  directory glob expands to EVERY file under the directory, so matching it against a failure FILE
 *  over-attributes: a task whose `## Touches` merely names a directory (e.g. `plugin/test/`) becomes
 *  a suite-blocker for ANY failure inside it. Only FILE-SCOPED globs — a concrete path like
 *  `plugin/test/checker-cost.test.mjs`, or a wildcard that targets files like
 *  `plugin/test/*.test.mjs` — are attributable.
 *
 *  A glob is directory-shaped when, after stripping a trailing `/**` (the DIR-106 directory form that
 *  parseTouches appends to trailing-slash entries) or a trailing `/`, the remainder carries no
 *  wildcard and its basename has no file extension. (A bare extensionless FILE such as `Makefile` is
 *  mis-classified directory-shaped too, but failure files are test files with extensions — an
 *  extensionless path never appears in the failure list, so that false positive is harmless.)
 */
export function isDirectoryGlob(glob) {
  const g = String(glob);
  if (/^[*?]+$/.test(g)) return true; // all-wildcard glob matches every file — directory-like
  const m = g.match(/^(.*?)\/\*\*\/?$/);
  const prefix = (m ? m[1] : g).replace(/\/+$/, "");
  if (/[*?]/.test(prefix)) return false;
  const base = prefix.split("/").pop() || "";
  return !base.includes(".");
}

/**
 * gap-suite-round-record-missing-failures-field AC3 — does a failure FILE match a task's expanded
 * declared-Touches path set? The failure-file shape is INCONSISTENT across rounds (round-210 bare
 * basename `send-keys-verified.sh` vs round-212 repo-relative `plugin/scripts/send-keys-verified.sh`),
 * so the attribution reverse-lookup must normalize BOTH forms when matching against Touches:
 *   - an EXACT repo-relative match always counts (the canonical round-212 form);
 *   - a BARE BASENAME (no `/`) also matches any declared touch whose basename equals it (the
 *     round-210 form — a bare basename carries no directory, so only the basename is comparable);
 *   - a declared touch that is itself a bare basename likewise matches a full-path failure file;
 *   - two FULL repo-relative paths that share only a basename (a/foo.ts vs b/foo.ts) do NOT match —
 *     a full path already carries the directory, so the exact comparison is the fair one (no
 *     over-attribution across directories).
 */
function failureFileMatches(declared, file) {
  if (declared.has(file)) return true;
  const fileStr = String(file);
  const fileBase = fileStr.split("/").pop();
  const fileBare = !fileStr.includes("/");
  if (!fileBase) return false;
  for (const d of declared) {
    if (d === file) return true;
    const dStr = String(d);
    // SHAPE CONSTRAINT (gap-suite-blocking-directory-glob-overbroad AC2): a DIRECTORY-SHAPED
    // declared entry (a bare directory token — e.g. `plugin/test` — whose basename carries no file
    // extension) is not a FILE, so it must never attribute a failure FILE through the basename
    // reverse-lookup. Without this guard, a failure file whose basename happens to equal a directory
    // name (e.g. a bare `test`) would pull in every task that touches a directory of that name.
    // Concrete file paths (extension-bearing) and file-scoped wildcards are unaffected.
    if (isDirectoryGlob(dStr)) continue;
    if (fileBare || !dStr.includes("/")) {
      if (dStr.split("/").pop() === fileBase) return true;
    }
  }
  return false;
}

// gap-suite-blocking-self-lock-blocks-fix-family — suite-fix task exemption (AC2). A task whose
// PURPOSE is the suite is exactly the task that must dispatch when the suite is red — blocking it is
// the self-lock (.halt 裁定同型: 停派发好让 outer 修红是死锁，修红要靠派发). The marker set is deliberately
// conservative so the exemption cannot reverse-release an unrelated task (AC3):
//   - fix        whole word only — "fixture" (the label every fixture carries) is NOT a fix-intent;
//   - red        whole word only — reduce/redesign/redundant are not "the suite is red";
//   - 修 / 红     the Chinese fix/red intent chars;
//   - install    prefix boundary — installation/installer/reinstall are all install-family;
//   - suite      prefix boundary — suites/suite-blocking/full-suite are all suite-family.
// The family the self-lock actually hit — gap-install-family / gap-serial-phase-install /
// gap-suite-* — all carry these markers in their task id.
const SUITE_FIX_MARKER_RE = /(\bfix(?:e[ds]|ing)?\b|\binstall|\bsuite|修|红|\bred\b)/i;
// Proposal arm is NARROWER than the id/title arm (AC3 reverse control): a bare marker in a Proposal
// is not intent — a Proposal that merely MENTIONS the suite ("nothing to do with the suite", "the
// suite is red, diagnose separately") must NOT exempt an unrelated task. The Proposal exempts only
// on FIX-INTENT CO-OCCURRENCE: a fix marker (fix/修/red/红) and a suite reference (install/suite)
// both present — the "I am here to fix the suite" phrasing, in either order.
const SUITE_FIX_PROPOSAL_RE = /(?:\bfix(?:e[ds]|ing)?\b|修|\bred\b|红)[\s\S]*?(?:\binstall|\bsuite)|(?:\binstall|\bsuite)[\s\S]*?(?:\bfix(?:e[ds]|ing)?\b|修|\bred\b|红)/i;

/** True when a task self-identifies as a suite-fix task. TWO arms:
 *   (1) id/frontmatter-title carries a suite-fix marker (install/suite/fix/red/修/红) — a strong
 *       intent signal (the self-lock family gap-install-family / gap-serial-phase-install /
 *       gap-suite-* all carry install/suite in the id);
 *   (2) the ## Proposal carries FIX-INTENT CO-OCCURRENCE (fix/修/red/红 AND install/suite together) —
 *       "fix the install-family suite flake" exempts, but "nothing to do with the suite" does NOT.
 * Such a task IS the one that must dispatch when the suite is red, so it is exempt from
 * suite_blocking attribution (the self-lock break, AC2). A task failing BOTH arms is an unrelated
 * task touching a failing file — it stays suite-blocked (AC3 reverse control). */
export function isSuiteFixTask(task, id) {
  const idStr = String(id || (task && task.id) || "");
  const fm = (task && task.frontmatterRaw) || "";
  if (SUITE_FIX_MARKER_RE.test(`${idStr} ${fm}`)) return true;
  const proposal = extractSection((task && task.body) || "", "Proposal") || "";
  return SUITE_FIX_PROPOSAL_RE.test(proposal);
}

/** gap-suite-blocking-self-lock-blocks-fix-family AC3 (反向控制) — the exemption is a TWO-condition
 *  AND: a task is exempt from suite_blocking ONLY when it is a suite-fix task (isSuiteFixTask) AND
 *  its declared Touches really hit a failing file (failureHit). Neither half alone exempts — a
 *  non-suite-fix task touching a failing file stays blocked, and a suite-fix task whose Touches do
 *  NOT intersect THIS red window is not the one fixing it and stays blocked too. Encoded as one
 *  exported predicate so the reverse control is mechanically testable (a marker alone can never
 *  release an unrelated task). */
export function exemptFromSuiteBlocking(task, id, failureHit) {
  return Boolean(failureHit) && isSuiteFixTask(task, id);
}

/** Compute the suite-blocking signal for the whole task store.
 *  @param {object} i
 *  @param {Array<object>} i.rounds         verification-round.jsonl rows
 *  @param {Array<object>} i.stateFailures  full-suite-state.json failures[]
 *  @param {Array<object>} [i.stateUnattributed]  full-suite-state.json unattributed[] (no-file entries;
 *                                          the derived[] cascade entries are NOT counted as
 *                                          unattributed — they carry a file and are listed in the
 *                                          state's `derived` field instead, AC1)
 *  @param {string} [i.stateStartedAt]   full-suite-state.json startedAt (ISO/epoch) — the state file's
 *                                          OWN round timestamp. Bounds the state-union
 *                                          (gap-full-suite-state-stale-no-writer AC2): a stale state's
 *                                          failures are only merged when its round falls inside the
 *                                          current window. Omitted ⇒ backward-compat unconditional union.
 *  @param {Map<string,object>} i.tasks     id → task ({body})
 *  @param {number} [i.minRedWindow]        consecutive red rounds required (default RED_WINDOW_MIN_DEFAULT)
 *  @param {(globs:string[])=>Set<string>} i.expand  declared-Touches expander (fs-backed in prod)
 *  @param {number} [i.defaultLane]         the nproc-derived DEFAULT laneCount (default: full-suite-
 *                                          runner's defaultLaneCount()); rounds with a laneCount ≠ this
 *                                          are CONTROLLED-EXPERIMENT rounds, excluded from the
 *                                          consecutive-red count (AC2 — gap-suite-blocking-experiment-
 *                                          rounds-count-toward-consecutive-red). Injectable for hermetic
 *                                          tests.
 *  @returns {{ ids:Set<string>, consecutiveRed:number, windowActive:boolean, failureFiles:string[],
 *              unattributedCount:number }}
 *  A task is suite-blocking when the window is active AND one of its declared ## Touches expands to
 *  one of the window's failure files. Only dispatchable-status tasks (ready/todo) are candidates — a
 *  done task's work has already landed, so it is never re-prioritized. Negative control (AC4): no
 *  window OR no failure hit ⇒ ids empty. AC2 exemption (gap-suite-blocking-self-lock-blocks-fix-
 *  family): a SUITE-FIX task (isSuiteFixTask — id/title/Proposal carries install/suite/fix/red/修/红)
 *  whose Touches hit a failing file is exactly the one dispatched to fix the red, so it is NOT added
 *  (blocking it is the self-lock). Reverse control (AC3): a non-suite-fix task touching a failing
 *  file carries no marker and stays in ids.
 *  gap-streaming-red-cascade-amplifies-failures-array AC5 — failureFiles is sliced to the CURRENT
 *  red window (`consecutiveRed`), never all history (the 239→~12 negative control).
 *  gap-streaming-red-cascade-amplifies-failures-array AC3 — the old fail-open branch
 *  (`failureFiles.length === 0 ⇒ windowActive=true + ids=空`, "a possibly-open gate") is ELIMINATED:
 *  an active red window with NOTHING attributable is a real state, not a mislabeled "possibly-open
 *  gate". windowActive stays TRUE (slot-refill's cap narrowing reads it — the red window ALONE
 *  narrows the cap per the 2026-08-13 human ruling), ids stays empty (nothing to attribute), and
 *  `unattributedCount` reports the no-file/derived population that collectFailureFiles structurally
 *  drops (AC6 — the drop is explicit, not silent). */
export function computeSuiteBlocking({ rounds, stateFailures, stateUnattributed = [], stateStartedAt, tasks, minRedWindow = RED_WINDOW_MIN_DEFAULT, expand, defaultLane }) {
  // gap-suite-blocking-experiment-rounds-count-toward-consecutive-red AC2: a one-off CONTROLLED-
  // EXPERIMENT round (laneCount ≠ default) is an experiment finding, not a regression — it must not
  // push the consecutive-red window. Skip such rounds ENTIRELY (count AND failure attribution): their
  // red stays recorded in the round record itself (state/reason preserved), it just does not drive
  // suite-blocking. `defaultLane` is injectable so tests are hermetic (they pass an explicit default
  // rather than depending on the host nproc).
  // AC84 (gap-ac84-suite-source-starvation-reader-disposition AC1): when `defaultLane` is NOT passed,
  // derive it from the records the RUNNER ACTUALLY wrote (deriveDefaultLane — the MODE laneCount: the
  // runner's normal lane, e.g. 16 on this box) instead of the checker's OWN env (defaultLaneCount()
  // = 8 with oversub=1 — the runner recorded laneCount=16 with oversub=2 ⇒ every normal round was
  // misclassified as an experiment round ⇒ consecutiveRed 恒 0 / window_active 恒 false since round
  // 24). An EXPLICIT defaultLane (hermetic tests) still wins.
  const def = defaultLane ?? deriveDefaultLane(rounds, defaultLaneCount());
  const realRounds = rounds.filter((r) => !isExperimentRound(r, def));
  const consecutiveRed = consecutiveRedRounds(realRounds);
  if (consecutiveRed < minRedWindow) {
    return { ids: new Set(), consecutiveRed, windowActive: false, failureFiles: [], unattributedCount: 0 };
  }
  // AC5 — slice to the CURRENT red window only (the 239→~12 negative control: pre-slice the Set only
  // grew, so a task touching ANY historical failing file was blocked — "touched any history", not
  // "touches the current red cause").
  const failureFiles = collectFailureFiles(realRounds, stateFailures, consecutiveRed, stateStartedAt);
  const unattributedCount = countUnattributedFailures(realRounds, stateFailures, stateUnattributed, consecutiveRed, stateStartedAt);
  const ids = new Set();
  for (const [id, task] of tasks) {
    if (task.status !== TASK_STATUS.READY && task.status !== TASK_STATUS.TODO) continue;
    const parsed = parseTouches(task.body);
    if (!parsed.hasSection || parsed.globs.length === 0) continue;
    // gap-suite-blocking-directory-glob-overbroad AC2 — a DIRECTORY glob (a bare directory like
    // `plugin/test/`, which parseTouches turns into `plugin/test/**`) expands to every file under
    // the directory, so it would attribute the task as the suite-blocker for ANY failure in that
    // directory. Directory globs do NOT attribute: only FILE-SCOPED globs (concrete paths or
    // wildcards that target files) are expanded and matched against failure files.
    const fileGlobs = parsed.globs.filter((g) => !isDirectoryGlob(g));
    if (fileGlobs.length === 0) continue;
    const declared = expand(fileGlobs);
    // AC3 — match with the shape-normalizing comparator (bare basename AND repo-relative failure
    // files both resolve against declared Touches; see failureFileMatches).
    let failureHit = false;
    for (const f of failureFiles) {
      if (failureFileMatches(declared, f)) { failureHit = true; break; }
    }
    if (!failureHit) continue;
    // AC2/AC3 (gap-suite-blocking-self-lock-blocks-fix-family): a suite-fix task is the very one that
    // must dispatch when the suite is red — exempt it; an unrelated task (no marker) stays blocked.
    if (exemptFromSuiteBlocking(task, id, failureHit)) continue;
    ids.add(id);
  }
  return { ids, consecutiveRed, windowActive: true, failureFiles, unattributedCount };
}

/** COMPOUND AGGREGATION (gap-compound-depsreadyfor-structural-deadlock AC2): true when the task's
 *  frontmatter declares `role: compound`. A compound parent is an AGGREGATE — the parent IS the sum
 *  of its children (children are the parent's implementation, not its successors) — so the
 *  parent→child relation is a DECOMPOSITION edge, never a prerequisite a child waits on. Exported so
 *  the slot-refill compound gate shares the SAME judgment (rule: reuse, no parallel copy). A missing
 *  task / absent `role` ⇒ not compound (fail closed toward the conservative parent-edge behavior). */
export function isCompoundTask(task) {
  if (!task || !task.frontmatterRaw) return false;
  return readFrontField(task.frontmatterRaw, "role") === "compound";
}

export function depsReadinessFor(task, allTasks, root, develop = "develop") {
  // ALL prerequisites — parent AND every depends_on entry (gap-prerequisite-gates-prose-invisible-
  // to-mechanisms AC2: prereqs live in relation edges and the author→ready gate reads the SAME field
  // the dispatch check reads). Each must be settled; a missing file fails closed.
  const deps = [];
  const parent = task.parent;
  if (parent && parent !== "null" && parent !== "~") {
    // COMPOUND AGGREGATION (gap-compound-depsreadyfor-structural-deadlock AC2): a `role: compound`
    // parent is an AGGREGATE — the parent is only `done` once ALL its children are done
    // (parent-done-iff-children, DIR-026), so a child waiting on its compound parent is the
    // 双向互等 structural deadlock (child waits on parent, parent waits on children). The
    // compound-parent edge is EXCLUDED from a child's deps — children dispatch on their own
    // `depends_on` (true predecessor) edges alone. A missing or non-compound parent still pushes the
    // edge and fails closed below (parent cannot be confirmed done).
    if (!isCompoundTask(allTasks.get(parent))) deps.push(parent);
  }
  for (const d of readDependsOn(task.frontmatterRaw)) deps.push(d);
  // AC152：依赖判定的核复用 driver-filters.ts 的 judgeDeps（单一实现，⛔ 不各写一遍「逐个查
  // status !== done」的循环）。
  // gap-ready-pool-depends-on-status-stale-read：statusOf 原从 allTasks Map 读依赖状态，而 allTasks
  // 由主检出 disk 构建（硬规则 4b 的陈旧代理量）——依赖已在 develop done 仍报 blocking。改为读
  // canonical develop ref（readTaskStatusAtRef，与 (乙) gap-dispatch-reads-stale-main-checkout-
  // task-status 统一 task 自身 status 的读源）。ref 读成功即权威；ref 读不可用（非 git fixture
  // root / 依赖不在 ref）退回 allTasks 内存 status（既有行为，null ⇒ fail closed）。
  // gap-superseded-dependency-blocks-dispatch-forever：返回【三值读数】而非布尔 —— 退役依赖
  // （superseded，终态）不再阻塞，但走自己的集合，⛔ 不与 done 合并（硬规则 3b）。parent 边与
  // depends_on 边共用同一份判定（本条 AC7：parent 边是 superseded 也得给可区分读数）。
  // ── C3 (gap-ready-pool-apply-zero-promotion-fixed-overhead): the dependency-set read is CONTENT-
  // ADDRESSED — resolve the ref to its oid ONCE, then read every dependency at that oid. Inside an
  // `analyzeTasks` pass the oid is already pinned (`beginTaskStatusRefSnapshot`), so this costs ZERO
  // spawns and every answer comes from the ONE batched prefetch below; outside a pass it costs one
  // `rev-parse` per call instead of one `git show` per dependency. ⛔ Not a ref-name-keyed cache: the
  // oid IS the content identity, so a ref that moved mid-process is observed rather than hidden.
  // (The pinning lives in `dependencyStatusReader` now — the SAME reader serves the landing dimension,
  // so there is one status source and not two.)
  return judgeDeps(deps, dependencyStatusReader(root, allTasks, develop));
}

/** THE one status source for a RELATION edge (start-side `depends_on` / parent, and landing-side
 *  `lands_after`): the canonical ref's status first (硬规则 4b — the disk is a stale agent-proxy),
 *  the in-memory store only as the fallback for a ref that does not carry the id. Both dimensions
 *  therefore read prerequisites from the SAME place; a landing prerequisite cannot be judged against
 *  a different state than the dispatch prerequisite of the same task.
 *
 *  ⛔ Returns null (not "done", not "not-done") when NEITHER source can answer — `judgeDeps` maps
 *  null to `blocking`, i.e. fail-closed, never "satisfied". */
function dependencyStatusReader(root, allTasks, develop = "develop") {
  const depRefOid = root ? resolveTaskStatusRefOid(root, develop) : null;
  return (depId) => {
    const refStatus = depRefOid !== null ? readTaskStatusAtOid(root, depRefOid, depId) : null;
    if (refStatus !== null) return refStatus;
    const p = allTasks.get(depId);
    return p ? p.status : null;
  };
}

/** ── `lands_after`: the LANDING-prerequisite dimension (gap-depends-on-landing-prerequisite-dimension)
 *  — what `depsReadinessFor` is to "may this task START", this is to "may its result LAND".
 *
 *  The two are DELIBERATELY separate readings, never one boolean: the defect this closes is exactly
 *  the collapse of both questions into the `depends_on` relation, which forces the dispatch gate to
 *  take the stricter answer and serialises work that could have run in parallel. A consumer that wants
 *  "can it be dispatched" reads `depsReady`; a consumer that wants "can it be called done" reads
 *  `landingDepsReady`; ⛔ no consumer may derive one from the other.
 *
 *  `landingDepsReady` is a CONJUNCTION of both dimensions (`depends_on` AND `lands_after`): a task
 *  whose start prerequisite never landed cannot have landed either (it could not have run). */
export function landingPrereqReadinessFor(task, allTasks, root, develop = "develop") {
  return judgeLandsAfter(readLandsAfter(task.frontmatterRaw), dependencyStatusReader(root, allTasks, develop));
}

/** ONE `git cat-file --batch` for EVERY dependency id the pass can ask about (parent edges +
 *  `depends_on` edges, shape-aware: a compound parent is an aggregate, not a prerequisite — the same
 *  exclusion `depsReadinessFor` applies), priming the oid-keyed memo so each later per-candidate
 *  `depsReadinessFor` is a cache hit. Returns the readings the carrier consumes: how many ids were
 *  asked for and how many the ref actually carries (0 present ⇒ nothing primed — ⛔ a wholesale git
 *  failure must not be memoized as "absent"). */
function primeDependencyStatuses(root, ref, allTasks) {
  const ids = new Set();
  for (const [, t] of allTasks) {
    const parent = t.parent;
    if (parent && parent !== "null" && parent !== "~" && !isCompoundTask(allTasks.get(parent))) ids.add(parent);
    for (const d of readDependsOn(t.frontmatterRaw)) ids.add(d);
    // The LANDING relation's prerequisites are asked about by the same pass
    // (gap-depends-on-landing-prerequisite-dimension) — prime them here too, otherwise each of them
    // pays one un-batched `git show` per candidate (the exact cost this primer removes for
    // `depends_on`).
    for (const d of readLandsAfter(t.frontmatterRaw).ids) ids.add(d);
  }
  if (ids.size === 0) return { ids: 0, present: 0, primed: 0 };
  const rawById = readTaskFilesAtRefBatch(root, ref, [...ids]);
  if (rawById.size === 0) return { ids: ids.size, present: 0, primed: 0 };
  // Absent ids are primed as null too: "this ref does not carry it" is an ANSWER (the caller then
  // falls back to the in-memory store), not a reason to spawn a doomed `git show` per dependency.
  const entries = [];
  for (const id of ids) {
    entries.push([id, rawById.has(id) ? statusFromTaskFileRaw(rawById.get(id)) : null]);
  }
  return { ids: ids.size, present: rawById.size, primed: primeTaskStatusAtRefCache(root, ref, entries) };
}

/** Boolean projection of `depsReadinessFor` — the admission judge. ⚠️ `true` means "no LIVE unmet
 *  prerequisite" (done OR retired-superseded), NOT "every dep is literally done". Callers that must
 *  TELL THE TWO APART (readings / ledgers — 硬规则 3b) use `depsReadinessFor` and its separate
 *  `doneDeps` / `supersededDeps` / `blockingDeps` sets, never this projection. */
function depsReadyFor(task, allTasks, root, develop = "develop") {
  return depsReadinessFor(task, allTasks, root, develop).ready;
}

/** Largest subset of `parsed` (an array of parseTouches results) whose members are pairwise
 *  touches-disjoint (checkTouchesPair disjoint, via the injected `expand`). Exact maximum
 *  independent set on the conflict graph — a pair conflicts when checkTouchesPair returns
 *  disjoint:false, INCLUDING the conservative no/empty/overbroad-Touches and empty-expansion cases
 *  (a task that declares no usable Touches collides with everything, which is correct: it is not
 *  safely batchable with anyone). Pools are small (≤ ~30); include-first branch-and-bound with the
 *  `size + (n - idx)` bound is exact and fast. */
export function maxMutuallyDisjointSubset(parsed, expand) {
  const n = parsed.length;
  if (n === 0) return 0;
  const conflict = Array.from({ length: n }, () => new Array(n).fill(false));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const r = checkTouchesPair(parsed[i], parsed[j], expand);
      const c = !r.disjoint;
      conflict[i][j] = c;
      conflict[j][i] = c;
    }
  }
  const inSet = new Array(n).fill(false);
  let best = 0;
  const rec = (idx, size) => {
    // Even adding every remaining vertex can't beat the incumbent → prune.
    if (size + (n - idx) <= best) return;
    if (idx === n) { best = size; return; }
    // Include idx when none of its (already-decided) neighbors is in the set.
    let ok = true;
    for (let j = 0; j < idx; j++) if (inSet[j] && conflict[idx][j]) { ok = false; break; }
    if (ok) {
      inSet[idx] = true;
      rec(idx + 1, size + 1);
      inSet[idx] = false;
    }
    rec(idx + 1, size);
  };
  rec(0, 0);
  return best;
}

function buildCandidate(id, task, root, allTasks, poolParsed, inFlightParsed, expand, childrenByTask = new Map(), parentRefCount = new Map(), dependedOnCount = new Map(), develop = "develop", bodyFreshnessOf = null) {
  const kind = classifyKind(id);
  // BODY-FRESHNESS (gap-ready-pool-body-still-read-from-stale-main-checkout): the body-derived
  // judgments below (touchesResolve / touchesNarrow / fourArtifacts / selfTouch / prosePrereqGap)
  // are computed from `task.body` — the copy the analysis READ (the develop ref when taskReadRef is
  // set). When the write face is measurably ahead of that read source, those judgments are about a
  // body the mechanism cannot vouch for, so they carry a THIRD state instead of a verdict.
  const bodyFreshness = bodyFreshnessOf ? bodyFreshnessOf(id) : { status: "fresh", reason: "not-applicable", evidence: null };
  const bodyEvaluated = bodyFreshness.status === "fresh";
  const touches = checkTaskTouchesResolve(task.body, root);
  const touchesResolve = !touches.majorityMissing;
  // TOUCHES-WIDTH (2026-08-28, gap-touches-breadth-silent-global-dispatch-lock): a directory-level
  // `## Touches` glob (`plugin/scripts/**`, `plugin/test/**`) passes the existence-only touchesResolve
  // but is a silent global dispatch lock while in flight. Gate it AT PROMOTION so the fix-worker
  // narrows it before it ever enters the pool (overbroad → can't land; dir-glob → locks all peers).
  const touchesNarrow = checkTouchesNarrow(task.body);
  // gap-superseded-dependency-blocks-dispatch-forever: the candidate carries the FULL three-value
  // dependency reading, not just the boolean — `depsReady` alone cannot distinguish "every dep is
  // done" from "a dep was retired (superseded)" (硬规则 3b: 不可满足 must not share a shape with
  // 尚未满足). The candidate output below exposes `supersededDeps` / `blockingDeps` alongside it.
  const depsReadiness = depsReadinessFor(task, allTasks, root, develop);
  const depsReady = depsReadiness.ready;
  // ── LANDING-PREREQUISITE DIMENSION (gap-depends-on-landing-prerequisite-dimension) ────────────
  // `depends_on` answers "may this task START"; `lands_after` answers "may its result LAND". They are
  // TWO readings of TWO relations and are reported separately: before this relation existed the only
  // edge was `depends_on`, so a landing-only prerequisite had to be declared as a start prerequisite —
  // the dispatch gate then took the stricter answer and serialised work that could run in parallel
  // (measured 2026-12-31: 4 landing-only edges collapsed a width-2 DAG to a dispatched width of 1).
  // ⛔ `eligible` below stays keyed on `depsReady` ALONE — this relation never withholds a promotion;
  // it withholds only the DONE flip (worker-driver's computeLandingState consumes the SAME
  // `judgeLandsAfter` judgment).
  const landingReadiness = landingPrereqReadinessFor(task, allTasks, root, develop);
  const landingDepsReady = depsReady && landingReadiness.ready;
  const four = artifactsComplete(task.body);
  // EXECUTOR-UNSATISFIABLE AC, UNANNOTATED (gap-executor-unsatisfiable-ac-unannotated-burns-rounds):
  // an unchecked AC/DoD item whose own text declares the executor cannot satisfy it, with no
  // `（待外部）` annotation ⇒ never promotion-eligible. The whole point is to intercept at
  // todo→ready, BEFORE the task burns a worker round on「AC 未全勾」.
  const unsatisfiableAc = judgeUnsatisfiableUnannotatedAc(task.body);
  const parsed = parseTouches(task.body);
  // AC1 (gap-ac46-pool-criteria-in-gate): the pool-layer static criteria that slot-refill's step-4
  // used to check AFTER promotion now gate the todo→ready promotion ITSELF — a task is rejected at
  // the gate (with the blocking reason on the candidate), not deferred after entering the ready pool.
  // COMPOUND: a `role: compound` aggregate is never leaf dispatchable work (its children are its
  // implementation — slot-refill step-4 "compound-not-dispatchable"); promoting it would occupy a
  // pool slot forever. SELF-TOUCH: the dispatch gate's C8 requires the candidate's OWN tasks/<id>.md
  // in ## Touches without `(new)` (slot-refill step-4 "self-touch-missing-c8"); a candidate lacking
  // it is rejected at promotion, not dispatched-then-rejected by the inner's A15 gate ⑤.
  const compound = isCompoundTask(task);
  const selfTouch = selfTouchCheck(task.body, id);
  // RETIRED-MECHANISM INTERCEPT (AC1/AC2 — gap-ready-pool-promotion-ignores-retired-mechanism-
  // candidate-check): before a todo candidate is promotion-eligible, judge it with the same
  // pool-candidate stale check the strategic-doc-staleness-check CLI exposes (--pool-candidate <id>,
  // review-cadence AC8). An unannotated reference to an ADR-022-deleted classic-pipeline script
  // (prepare-milestone.js / execute-milestone.js / milestone-worktree.ts) ⇒ the candidate targets a
  // RETIRED mechanism ⇒ never eligible (AC2: gap-prepare-milestone-no-size-aware-routing must be
  // intercepted, not promoted).
  const staleRefs = judgePoolCandidate(root, id); // null when tasks/<id>.md is missing — not a live candidate
  const retiredMechanism = staleRefs !== null && staleRefs.length > 0;
  // SUPERSEDED GUARD (2026-08-11, outer retreat of gap-send-keys-verified): a task whose body carries
  // the `**SUPERSEDED**` marker (implementation premise deleted by a human ruling) must never be
  // promoted to ready — the outer retreats such a task to todo, and a promotion mechanism that does
  // not read the marker silently re-promotes it (dispatchable_disjoint stays a false reading).
  // Same principle as retiredMechanism: the marker is the mechanism's signal, not a verdict to waive.
  // Position-based (hard-rule ②): only the bold MARKER matches — a task merely DISCUSSING the
  // superseded category (e.g. naming the `superseded-capability` checker) is NOT excluded
  // (gap-ac46-superseded-keyword-vs-marker, 2026-08-13 — AC5 sample gap-slot-refill-clique-ignores-
  // landed-touches was wrongly blocked by the bare word).
  const superseded = SUPERSEDED_MARKER_RE.test(task.body);
  // AC1 (gap-delivery-critical-label-at-promote-not-after-dispatch): the candidate's delivery-critical
  // status, read from its OWN frontmatter labels (parseTask — the SAME single source the dispatch
  // sort reads via parseCandidate in concurrent-batch-scheduler.ts). The promote gate determines it
  // AT PROMOTE so the label can be written together with ready ("标签与 ready 同现") — see
  // setTaskStatus/applyPromotions. A candidate with no frontmatter / no such label ⇒ false
  // (conservative default, matching the dispatch side).
  const deliveryCritical = (task.labels || []).includes("delivery-critical");
  // GOAL-LAYER SOURCE IS NOT AN ADMISSION INPUT — the standing invariant (人 2026-09-11 裁定；
  // 机械守着：plugin/scripts/eligible-no-goal-source-check.ts):
  //   准入集合只由 task 自身的自足属性决定；goal 信息最多改变集合内的顺序，永不改变成员资格。
  // 理由是单调性——排序不减少可执行集合（最坏是次序不优），准入可把集合减到空（产生僵尸）。
  // ⛔ 即便未来 goal 加了优先级，它也只能进 sort key、缺值时退化为默认序；
  //    绝不出现「goal 优先级未设 ⇒ 不可派发」这一同形缺陷的新版本。
  // 此前这里有过一道 `goalAcMissing` 判据（delivery-critical 但无 goal_ac ⇒ 永不晋升）：
  // 它与 goals/AC-190-task-ac.md 的 origin（人 2026-09-07 就 GOAL-007 裁定【丁：上移 goal 层】）
  // 反向——长期保证的执行面在 goal 层（long-term-guarantee-goal-backed-check.ts，每轮重评估、
  // 有生效线 ACTIVATION_LINE_ISO），在 task 层准入闸再塞一份就是落点错；且准入闸每轮重新评估
  // 全部 todo，必须人工补一条 cutoff 去模拟「只对新立案生效」，补丁漏一半 ⇒ 僵尸任务。
  // PRIORITY TIEBREAKER (gap-priority-has-no-mechanism-reader): the explicit `priority:*` label
  // (p1 > p2 > none), read from the SAME frontmatter-labels source (parseTask) the dispatch sort
  // reads. A PREFERENCE, never a safety override — the promotion sort ranks disjointScore FIRST
  // (AC3), and priority only breaks ties within an equal-disjointness bucket.
  const priority = priorityLevel(task.labels || []);
  // PROSE-PREREQUISITE GAP (gap-prerequisite-gates-prose-invisible-to-mechanisms AC3): a candidate
  // whose body declares a prerequisite in prose WITHOUT a corresponding relation edge must NOT be
  // promoted to ready — it would enter the ready pool with a dependency no mechanism can see.
  const prosePrereqGapIds = prosePrereqGap(task.body, task.frontmatterRaw, path.join(root, "tasks"));
  // Touch-disjointness score: how many of the already-pooled ready tasks + in-flight tasks this
  // candidate is pairwise touches-DISJOINT from (checkTouchesPair, the real dispatch judge). Higher
  // = promotes into a pool that stays dispatchable-disjoint (AC4 — disjointness ranks FIRST).
  let disjointScore = 0;
  for (const p of poolParsed) if (checkTouchesPair(parsed, p.touches, expand).disjoint) disjointScore++;
  for (const p of inFlightParsed) if (checkTouchesPair(parsed, p.touches, expand).disjoint) disjointScore++;
  return {
    id,
    kind,
    kindOrder: kindOrder(kind),
    touchesResolve,
    touchesNarrow: touchesNarrow.narrow,
    wideTouches: touchesNarrow.wideGlobs,
    // TOUCHES JUDGEMENT CODES (task gap-touches-judgement-codes-author-surface AC2): the NAMED
    // judgement rows for this candidate's `## Touches` — `[{code, what}]`, empty when no judgement
    // fires. Before this field, a `src/*` declaration produced a bare `eligible:false` plus a
    // positional `wideTouches` array: an author could see that SOMETHING was wrong but had no code
    // to look up in `quay task create --help` and no sentence saying what to write instead.
    // ⛔ NOT derived from `wideTouches`: that list ALSO carries `packages/quay/**` and `dir/`
    // shapes (checkTouchesNarrow's own, stricter width rule), and reporting those as
    // `touches-overbroad` would contradict the documented judgement (a ≥2-segment-anchored glob is
    // NOT overbroad). The rows come from the ONE predicate, `isOverbroadDeclaration`.
    touchesJudgement: checkTouchesNotOverbroad(task.body),
    depsReady,
    // gap-superseded-dependency-blocks-dispatch-forever (AC4, 硬规则 3b): the DEPENDENCY BREAKDOWN —
    // three disjoint sets so a reader (and the promotion ledger) can tell
    //   all-done        (doneDeps   = N, supersededDeps = [], blockingDeps = [])
    // from
    //   had-a-retired-dep (supersededDeps = [<id>], blockingDeps = [], depsReady = true)
    // which the single boolean `depsReady` renders IDENTICAL. Without this, a dep retired by a human
    // ruling shows up exactly like a satisfied one (and, before the fix, exactly like an unmet one).
    depsDone: depsReadiness.doneDeps,
    supersededDeps: depsReadiness.supersededDeps,
    blockingDeps: depsReadiness.blockingDeps,
    // ── LANDING-PREREQUISITE READING (gap-depends-on-landing-prerequisite-dimension AC1) ────────
    // A SEPARATE field from `depsReady`, not a second name for it — AC1's falsifiable form is "at
    // least one candidate where the two values DIFFER", which a single boolean collapsed into one
    // name can never produce. `landsAfterStatus` keeps absent / declared / malformed distinguishable
    // so "this task declares no landing prerequisite" never shares a shape with "its declaration
    // could not be read" (硬规则 3b).
    landingDepsReady,
    landsAfter: landingReadiness.landsAfter,
    landsAfterStatus: landingReadiness.status,
    doneLands: landingReadiness.doneLands,
    supersededLands: landingReadiness.supersededLands,
    blockingLands: landingReadiness.blockingLands,
    landsAfterReason: landingReadiness.reason,
    fourArtifacts: four.complete,
    missingArtifacts: four.missing,
    disjointScore,
    // AC1 (gap-delivery-critical-label-at-promote-not-after-dispatch): the delivery-critical
    // determination — consumed by applyPromotions so the label is written AT PROMOTE (标签与 ready
    // 同现). Same frontmatter-labels source the dispatch sort reads.
    deliveryCritical,
    // PRIORITY TIEBREAKER (gap-priority-has-no-mechanism-reader): the candidate's explicit
    // `priority:*` label rank (p1=1, p2=2, none=Infinity) — consumed by the promotion sort as the
    // tiebreaker WITHIN an equal-disjointness bucket (AC1). Never above disjointScore (AC3).
    priority,
    // AC1 (gap-value-prioritization-has-no-mechanism): every candidate carries the relevance signal —
    // strategic traceability (grep) + blocking (parent/children/depends_on reverse edges) + cost
    // (touches parsed scale).
    relevance: computeRelevance(id, task, childrenByTask, parentRefCount, null, dependedOnCount),
    // AC1/AC2: the retired-mechanism guard — a candidate that references an ADR-022-deleted script
    // is never eligible (the intercept reason is mechanically carried for the `intercepted` output).
    retiredMechanism,
    retiredRefs: staleRefs !== null ? staleRefs : [],
    // SUPERSEDED guard — a task whose body carries the SUPERSEDED marker is never
    // promotion-eligible (outer retreat + mechanism would re-promote it otherwise).
    superseded,
    // AC1 (gap-ac46-pool-criteria-in-gate): the pool-layer static criteria now gate promotion.
    // COMPOUND — a `role: compound` aggregate is never leaf dispatchable work; SELF-TOUCH — the
    // dispatch gate's C8 own-file grant. Carried on the candidate so the blocking reason is visible
    // in the `candidates` output (AC1: 给出阻碍原因, not a silent skip).
    compound,
    selfTouchOk: selfTouch.ok,
    // PROSE-PREREQUISITE GAP (AC3): prose-declared prereqs with no relation edge — never eligible.
    prosePrereqGap: prosePrereqGapIds,
    // EXECUTOR-UNSATISFIABLE AC, UNANNOTATED: the three-valued reading (evaluated / status / hits) —
    // `hits` names the offending item(s) verbatim, so a blocked promotion is a traceable decision
    // (点名是哪一条), never a silent skip. `evaluated:false` ⇒ 未评估 (no AC/DoD section read).
    unsatisfiableUnannotatedAc: unsatisfiableAc,
    // BODY-FRESHNESS (gap-ready-pool-body-still-read-from-stale-main-checkout): the three-valued
    // freshness of the body the checks above were computed from, plus the boolean the `eligible`
    // conjunction consumes. `fresh` is the ONLY value that lets the body verdicts stand; the other
    // two are carried with their own reason + evidence so "not evaluated" never shares a shape with
    // "evaluated and clean" (硬规则 3b). The consumer is promotion-driver's classifyCandidate, which
    // must NOT send a fix worker for these (the defect may exist only in the stale copy).
    bodyFreshness: bodyFreshness.status,
    bodyEvaluated,
    bodyFreshnessReason: bodyFreshness.reason,
    bodyStaleEvidence: bodyFreshness.evidence,
    // AC5: the touchesResolve guard is KEPT — majority-missing candidates are never eligible.
    // AC1: the retired-mechanism guard is ADDED — a candidate targeting a retired pipeline mechanism
    // is never eligible either.
    // AC3: the prose-prereq-no-edge guard is ADDED — a candidate whose prose prereqs have no relation
    // edge is never eligible (promotion would put an invisible dependency into the ready pool).
    // SUPERSEDED guard (2026-08-11): a candidate carrying the SUPERSEDED marker is never eligible —
    // its implementation premise is deleted by a human ruling (gap-send-keys-verified retreat).
    // AC1 (2026-08-13): the compound + self-touch guards are ADDED — slot-refill's step-4 defers now
    // gate promotion, so a task is rejected before ready instead of deferred after (判据1).
    // TOUCHES-WIDTH (2026-08-28): the touchesNarrow guard is ADDED — a candidate with a
    // directory-level `## Touches` glob is never eligible (it would silently lock the whole dispatch
    // pool while in flight; the fix-worker narrows it before it ever enters ready).
    // GOAL-LAYER SOURCE IS NOT AN ADMISSION INPUT (see the invariant above): no goal-derived term
    // may enter this conjunction — `eligible-no-goal-source-check.ts` asserts exactly that.
    // BODY-FRESHNESS (gap-ready-pool-body-still-read-from-stale-main-checkout): `bodyEvaluated` is
    // ADDED — a body judged from a read source measurably behind the write face must not be promoted
    // on that judgment. It is NOT a goal-derived term (the invariant above is untouched) and it is
    // fail-closed only toward WITHHOLDING a promotion, never toward a needs-human flip: the consumer
    // (promotion-driver) treats it as its own class, not as a fixable defect.
    // EXECUTOR-UNSATISFIABLE AC, UNANNOTATED: `unsatisfiableAc.hits.length === 0` is ADDED — an AC the
    // executor structurally cannot tick, with no `（待外部）` annotation, must never enter `ready`
    // (otherwise the worker finishes everything else and every round is discarded on「AC 未全勾」).
    // A clean OR not-evaluated reading does NOT block (only a real `hit` does): a task body with no
    // AC/DoD section already fails `four.complete` above, so the not-evaluated state can never be a
    // back door, and it must not be conflated with a hit (硬规则③b).
    eligible: depsReady && four.complete && touchesResolve && touchesNarrow.narrow && !retiredMechanism && !superseded && prosePrereqGapIds.length === 0 && !compound && selfTouch.ok && bodyEvaluated && unsatisfiableAc.hits.length === 0,
  };
}

/** TARGETED PROMOTION (gap-targeted-promotion-operation-does-not-exist): the OUTER picks a task per
 *  stage goal; this function MECHANICALLY validates it and emits the promote command. It is the
 *  floor-INDEPENDENT second operation — NEVER gated on `pool < floor` (AC2). The identity of the
 *  target is the outer's selection (the checker carries no stage-goal input, AC3); the checker only
 *  answers "is this task mechanically promotable, and what command promotes it". `task` is
 *  `undefined` when the id is not in the store → found:false. */
export function buildTargetedPromotion(id, task, root, allTasks, develop = "develop") {
  if (!task) {
    return { id, found: false, eligible: false, floor_independent: true, reason: "task-not-found" };
  }
  if (task.status !== TASK_STATUS.TODO) {
    return {
      id,
      found: true,
      status: task.status,
      eligible: false,
      floor_independent: true,
      reason: `status-${task.status}`, // already at/above ready — nothing to promote
    };
  }
  if (isFixture(task)) {
    return { id, found: true, status: task.status, eligible: false, floor_independent: true, reason: "fixture" };
  }
  if (isParked(task)) {
    return { id, found: true, status: task.status, eligible: false, floor_independent: true, reason: "parked" };
  }
  // SUPERSEDED GUARD (gap-judgepoolcandidate-keyword-vs-position, 2026-08-12): the TARGETED path
  // previously never read the **SUPERSEDED** marker — buildCandidate's comment warns "a promotion
  // mechanism that does not read the marker silently re-promotes it", and targeted was exactly that
  // (bulk reads it at buildCandidate). A task whose implementation premise is deleted by a human
  // ruling must not be promoted by an outer stage-goal selection either — a task like
  // gap-split-decision-finality-not-enforced (superseded 2026-08-12) would otherwise become
  // targeted-promotable once its backticked retired-script mentions are correctly read as quotes.
  // Position-based (gap-ac46-superseded-keyword-vs-marker, 2026-08-13): only the bold MARKER matches —
  // a task merely DISCUSSING the superseded category is NOT excluded (the AC5 sample
  // gap-slot-refill-clique-ignores-landed-touches names `superseded-capability` and must ADMIT).
  if (SUPERSEDED_MARKER_RE.test(task.body)) {
    return {
      id,
      found: true,
      status: task.status,
      eligible: false,
      floor_independent: true,
      reason: `superseded: ${id} carries the SUPERSEDED marker (premise deleted by a human ruling) — not promotable`,
      checks: { superseded: true },
    };
  }
  // AC1 (gap-ac46-pool-criteria-in-gate): the pool-layer static criteria gate TARGETED promotion too
  // (判据1 — 原 pool 层的全部静态判据移入 todo→ready 提升闸; targeted is the floor-independent second
  // promotion path, so the SAME static gates apply). COMPOUND: a `role: compound` aggregate is never
  // leaf dispatchable work (slot-refill step-4 "compound-not-dispatchable"). SELF-TOUCH: the dispatch
  // gate's C8 own-file grant (slot-refill step-4 "self-touch-missing-c8").
  const compound = isCompoundTask(task);
  const selfTouch = selfTouchCheck(task.body, id);
  if (compound) {
    return {
      id,
      found: true,
      status: task.status,
      eligible: false,
      floor_independent: true,
      reason: `compound: ${id} is a role:compound aggregate — never leaf dispatchable work, not promotable`,
      checks: { compound: true },
    };
  }
  if (!selfTouch.ok) {
    return {
      id,
      found: true,
      status: task.status,
      eligible: false,
      floor_independent: true,
      reason: `self-touch: ${id} lacks its own tasks/${id}.md in ## Touches (C8) — not promotable`,
      checks: { selfTouchOk: false },
    };
  }
  // RETIRED-MECHANISM INTERCEPT (gap-ready-pool-promotion-ignores-retired-mechanism-candidate-check):
  // the same pool-candidate stale check gates TARGETED promotion too — an outer stage-goal selection
  // must not promote a candidate that references an ADR-022-deleted classic-pipeline script.
  const staleRefs = judgePoolCandidate(root, id);
  if (staleRefs !== null && staleRefs.length > 0) {
    const hits = staleRefs.map((r) => r.hit).join(", ");
    return {
      id,
      found: true,
      status: task.status,
      eligible: false,
      floor_independent: true,
      reason: `retired-mechanism: ${id} references ADR-022-deleted script(s) ${hits} — not promotable`,
      checks: { retiredMechanism: true, retiredRefs: staleRefs },
    };
  }
  // GOAL-LAYER SOURCE IS NOT AN ADMISSION INPUT (人 2026-09-11 裁定；见 buildCandidate 处的不变式):
  // the TARGETED path used to mirror the bulk path's `goalAcMissing` early return — an outer
  // stage-goal selection could not promote a delivery-critical task lacking goal_ac either. That is
  // the same wrong landing point and is removed with it: the goal-layer half lives in
  // long-term-guarantee-goal-backed-check.ts (per-round re-evaluation, activation line), never here.
  const four = artifactsComplete(task.body);
  // Same three-value dependency reading as the bulk path (gap-superseded-dependency-blocks-dispatch-
  // forever): the targeted checks block carries the breakdown, not just the boolean.
  const depsReadiness = depsReadinessFor(task, allTasks, root, develop);
  const depsReady = depsReadiness.ready;
  // Same LANDING reading as the bulk path (gap-depends-on-landing-prerequisite-dimension): targeted
  // promotion is the other way a task enters ready, so the reading must be nameable there too. It is
  // REPORTED, never a promotion gate — `eligible` below stays keyed on the start-side `depsReady`
  // alone (`lands_after` withholds the DONE flip, not the promotion).
  const landingReadiness = landingPrereqReadinessFor(task, allTasks, root, develop);
  const landingDepsReady = depsReady && landingReadiness.ready;
  const touches = checkTaskTouchesResolve(task.body, root);
  const touchesResolve = !touches.majorityMissing;
  const touchesNarrow = checkTouchesNarrow(task.body);
  // PROSE-PREREQUISITE GAP (AC3): targeted promotion must NOT advance a task whose prose-declared
  // prereqs have no relation edge — same fail-closed as the bulk path.
  const prosePrereqGapIds = prosePrereqGap(task.body, task.frontmatterRaw, path.join(root, "tasks"));
  // EXECUTOR-UNSATISFIABLE AC, UNANNOTATED: the outer's stage-goal selection gates on the SAME
  // judgment as the bulk path — an AC the executor cannot tick (no `（待外部）`) must not be promoted
  // by either path.
  const unsatisfiableAc = judgeUnsatisfiableUnannotatedAc(task.body);
  // No goal-derived term in the membership conjunction (invariant above).
  const eligible = four.complete && depsReady && touchesResolve && touchesNarrow.narrow && prosePrereqGapIds.length === 0 && !compound && selfTouch.ok && unsatisfiableAc.hits.length === 0;
  const checks = {
    fourArtifacts: four.complete,
    missingArtifacts: four.missing,
    depsReady,
    // gap-superseded-dependency-blocks-dispatch-forever (AC4): the distinguishable dependency
    // reading on the targeted path too — same three disjoint sets as the bulk candidate.
    depsDone: depsReadiness.doneDeps,
    supersededDeps: depsReadiness.supersededDeps,
    blockingDeps: depsReadiness.blockingDeps,
    // LANDING dimension on the targeted path (gap-depends-on-landing-prerequisite-dimension): the
    // same fields as the bulk candidate so a ledger can compare the two paths without a translation.
    landingDepsReady,
    landsAfter: landingReadiness.landsAfter,
    landsAfterStatus: landingReadiness.status,
    blockingLands: landingReadiness.blockingLands,
    landsAfterReason: landingReadiness.reason,
    touchesResolve,
    touchesNarrow: touchesNarrow.narrow,
    wideTouches: touchesNarrow.wideGlobs,
    // Same NAMED judgement rows as the bulk candidate (AC2) — the targeted path is the other way a
    // task enters ready, so the code must be nameable there too.
    touchesJudgement: checkTouchesNotOverbroad(task.body),
    prosePrereqGap: prosePrereqGapIds,
    // EXECUTOR-UNSATISFIABLE AC, UNANNOTATED: the three-valued reading on the targeted path too —
    // `hits` names the offending item(s) verbatim.
    unsatisfiableUnannotatedAc: unsatisfiableAc,
    notFixture: true,
    notParked: true,
    superseded: false,
    retiredMechanism: false,
    compound,
    selfTouchOk: selfTouch.ok,
  };
  return {
    id,
    found: true,
    status: task.status,
    eligible,
    floor_independent: true, // targeted promotion never walks the pool<floor gate (AC2)
    checks,
    promote_cmd: `quay promote ${id}`,
    reason: eligible
      ? `${id}: targeted promotion (outer stage-goal selection) — mechanically eligible; run \`quay promote ${id}\``
      : `${id}: not eligible · four-artifacts ${four.complete ? "complete" : `missing ${four.missing.join(",")}`} · ` +
        `deps ${depsReady ? (depsReadiness.supersededDeps.length > 0 ? `ready(retired: ${depsReadiness.supersededDeps.join(",")})` : "ready") : `NOT-ready(${depsReadiness.blockingDeps.join(",")})`} · touches ${touchesResolve ? "resolve" : "MISSING"} · ` +
        `prose-prereq ${prosePrereqGapIds.length === 0 ? "ok" : `GAP(${prosePrereqGapIds.join(",")})`} · ` +
        `unsatisfiable-ac ${unsatisfiableAc.hits.length === 0 ? (unsatisfiableAc.evaluated ? "ok" : "not-evaluated") : `UNANNOTATED(${unsatisfiableAc.hits.join(" | ")})`}`,
  };
}

function buildReport({ pool, floor, cap, floorMult, dispatchableDisjoint, criterionMet, poolBigAllColliding, deficit, landingBlocked, landingReason }) {
  let s = `pool ${pool}/${floor} (floor = cap(${cap}) × ${floorMult}) · dispatchable_disjoint ${dispatchableDisjoint}/${cap}`;
  s += criterionMet
    ? " — criterion met (≥cap mutually-disjoint candidates)"
    : " — criterion NOT met (<cap mutually-disjoint candidates)";
  if (poolBigAllColliding) s += " · POOL BIG BUT ALL COLLIDING (pool ≥ floor yet dispatchable_disjoint < cap)";
  // LANDING-BLOCKED (gap-landing-blocked-invisible-to-dispatch-criteria): the landing visibility axis
  // beyond criterion_met — a blocked landing is reported explicitly, never "has candidates = healthy".
  // The lowercase `landing-blocked` literal is the Contract measure's grep surface.
  if (landingBlocked) s += ` · landing-blocked (${landingReason})`;
  if (deficit > 0) s += ` · deficit ${deficit}`;
  return s;
}

/** Read task files from a git ref in ONE `git cat-file --batch` process — the batched SINGLE-SOURCE
 *  dispatch read face (tasks/gap-dispatch-reads-stale-main-checkout-task-status): the canonical store
 *  is the develop ref; the manager working branch's disk is a STALE agent-proxy (硬规则 4b). Per-task
 *  `git show` would be ~N subprocesses (the pool check already has a >150s timeout from per-task
 *  git-history — gap-ready-pool-check-times-out-after-git-history-signal — so the develop read is
 *  batched the same way). Returns a Map<taskId, rawContent> for the ids PRESENT at the ref; absent
 *  ids are simply missing (callers fall back to the working-tree read). Returns an EMPTY map on any
 *  git failure (never a positive from an unavailable source). Synchronous (dispatch callers are
 *  sync); worker-driver.ts's async `readTaskStatusAtRef` is the same judgment in an async mechSh
 *  context. */
export function readTaskFilesAtRefBatch(root, ref, ids) {
  if (ids.length === 0) return new Map();
  const input = ids.map((id) => `${ref}:tasks/${id}.md`).join("\n") + "\n";
  let buf;
  try {
    buf = gitExec("read-tasks-batch", ["-C", root, "cat-file", "--batch"], {
      input,
      maxBuffer: 64 * 1024 * 1024,
      timeout: 30_000,
      stdio: ["pipe", "pipe", "ignore"],
    });
  } catch {
    return new Map();
  }
  const map = new Map();
  let off = 0;
  for (const id of ids) {
    const nl = buf.indexOf(0x0a, off);
    if (nl === -1) break;
    const header = buf.slice(off, nl).toString("utf8");
    off = nl + 1;
    const m = / blob (\d+)$/.exec(header);
    if (!m) continue; // `<revspec> missing` (or unparseable) — no content line; off is already past the header
    const size = Number(m[1]);
    map.set(id, buf.slice(off, off + size).toString("utf8"));
    off += size + 1; // skip content + the trailing newline after it
  }
  return map;
}

/** Read a single task file's raw content from a git ref (the per-task wrapper over the batched
 *  reader; null when the ref/path is absent or git fails). */
export function readTaskFileAtRef(root, ref, taskId) {
  return readTaskFilesAtRefBatch(root, ref, [taskId]).get(taskId) ?? null;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// BODY-FRESHNESS — the third state for "the gate's read source may not carry the write face's body"
// (tasks/gap-ready-pool-body-still-read-from-stale-main-checkout)
//
// THE OBSERVED DEFECT (2026-09-14, read from the production carriers, not inferred). `gap-rework-
// multiplier-predictors` was flipped needs-human not because its authoring was bad but because the
// gate judged a body the write face had already replaced:
//   04:47:15Z  filing committed on the write face (author/disk), ff-propagated to develop   ⇒ propagated:true
//   05:05:16Z  the FIX (the missing `(new)` annotations) committed on the write face
//   05:05:17Z  its propagation FAILED — `.quay/store-commit-propagation.jsonl` records
//              `branchClass:"other" changeKind:"must-propagate" propagated:false`
//   ~05:09Z/05:12Z  the gate (which reads the DEVELOP REF — `taskReadRef`, not the disk) still read
//              the pre-fix body ⇒ `touchesResolve=false` ⇒ fix worker ⇒ timeout ⇒ retry ⇒ 3rd ⇒
//              needs-human.
// Replaying both historical bodies through the SAME `checkTaskTouchesResolve` on the SAME root: the
// filed body ⇒ `mustExist:5 missing:3 majorityMissing:true`, the fixed body ⇒ `mustExist:2 missing:0
// majorityMissing:false`. The fixed body passes the gate BY CONSTRUCTION — so the gate did not read
// it. The read SOURCE was correct (the ref); the ref was BEHIND THE WRITE FACE.
//
// WHY THIS IS NOT THE `gap-dispatch-reads-stale-main-checkout-task-status` FAMILY — it is its mirror.
// That family: the disk lags the ref, so reading the REF is the fix. This one: the WRITE FACE
// (author/disk, where every task write lands first — 人 2026-08-31 裁定) is ahead of the ref because
// a propagation FAILED, so reading the ref is what goes stale. The two directions need opposite
// evidence, and only the propagation ledger carries it.
//
// ⛔ SCOPE (this round, deliberately narrow — see the task's Plan 1/2): the ledger trace is CONSUMED
// and the judgment gets a distinguishable third state; the body READ SOURCE is NOT changed. Widening
// to the read source requires a reading of the reverse trap (Plan 3) that does not exist yet.
//
// ── The trigger is TWO independent readings, one of which is a DIRECT量 (硬规则 4b) ────────────────
//   (a) the LEDGER says the write face's last write for this task failed to propagate — the trace
//       that was previously written by nobody-reads (`logPropagationOutcome`, store.ts); and
//   (b) `git rev-list --count <ref>..HEAD -- tasks/<id>.md` > 0 — commits touching THIS task file
//       that exist on the write face but NOT on the ref. That count is the direct量: it answers the
//       direction question (which side is behind) natively, so the "disk lags the ref" case — the
//       NORMAL case this repo already handles by reading the ref — measures 0 and is NOT flagged.
//   (a) alone would over-fire (a failed propagate is usually healed by the next sync, and the ledger
//   keeps saying `false`); (b) alone would fire on every in-flight write. Together they are precise.
//
// ── Three values, never two (硬规则 3b) ───────────────────────────────────────────────────────────
//   "fresh"          — the ref carries the write face's content for this task (or there is no
//                      evidence of a failed write at all) ⇒ the body judgment stands.
//   "stale-suspected"— the write face is measurably ahead of the read source ⇒ NOT EVALUATED.
//   "unknown"        — the failed-propagate trace exists but the direction could not be MEASURED
//                      (git unavailable / ref missing). Distinct from both of the above: a reading
//                      that could not be taken must never share a value with one that was taken and
//                      came back clean.
//   `bodyEvaluated` (= status === "fresh") is the single boolean the admission conjunction consumes.
//
// ── Self-healing, by construction ────────────────────────────────────────────────────────────────
//   Nothing here is sticky: once the content reaches the ref (a later successful write, or any sync
//   that brings the write face to the ref) reading (b) returns 0 and the task is judged normally on
//   the next round. There is no cache and no recorded state — both readings are taken每轮.

/** The propagation ledger (relative to the repo root). Written best-effort by
 *  `packages/quay-native/src/store.ts`'s `logPropagationOutcome`, one JSON line per committed
 *  task write/delete. */
export const PROPAGATION_LEDGER_REL = ".quay/store-commit-propagation.jsonl";

/** Last ledger record per task id, or an EMPTY map when the ledger is absent/unreadable. Absent is
 *  not "clean" — it is "nothing was ever recorded", which the judgment below treats as no failed
 *  write (the ledger is append-only and chronological, so the last record for an id is its latest
 *  write attempt). */
export function readLastPropagationRecords(root) {
  const map = new Map();
  let text;
  try {
    text = fs.readFileSync(path.join(root, PROPAGATION_LEDGER_REL), "utf8");
  } catch {
    return map;
  }
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; } // a torn/partial line is skipped, not fatal
    if (!rec || typeof rec !== "object" || typeof rec.id !== "string") continue;
    map.set(rec.id, rec);
  }
  return map;
}

/** Is this ledger record a WRITE-FACE PROPAGATION FAILURE? Narrow on purpose — two other shapes in
 *  the same ledger say `propagated:false` BY DESIGN and are not staleness:
 *    `branchClass:"task-branch"`  — a worktree write: fan-in is its only path into develop;
 *    `changeKind:"self-only"`     — an AC tick / Evidence write on a non-task branch, carried by
 *                                   the task's own fan-in.
 *  Only `other` + `must-propagate` + `false` means "a write that HAD to reach develop did not". */
export function isWriteFacePropagationFailure(rec) {
  return !!rec && rec.propagated === false && rec.changeKind === "must-propagate" && rec.branchClass === "other";
}

/** Commits that touch `tasks/<id>.md` and exist on HEAD (the write face) but NOT on `ref` — the
 *  DIRECT量 for "which side is behind". `> 0` ⇒ the write face carries a version of this task file
 *  the ref does not. Returns null when the reading could not be taken (no ref / git failure) —
 *  never a positive from an unavailable source (硬规则 5/6).
 *
 *  ⛔ BATCHED (gap-anchor-polling-git-fork-storm): this used to be ONE `git rev-list --count
 *  ref..HEAD -- tasks/<id>.md` per SUSPECT task — O(tasks) forks for a quantity that ONE
 *  `git log --format= --name-only ref..HEAD -- tasks/` answers for every task at once. The range is
 *  per (root, ref) and the result is memoized for the life of the process. A task absent from the
 *  batch is 0 (the batch enumerated every path the range touches). */
const _commitsAheadCache = new Map(); // `${root}\0${ref}\0${headOid}` -> Map<path, count> | null
// ⛔ HEAD is NOT memoized at module scope: the write face moves between two calls in the same process
// (a promotion commits; a fixture commits), and a root-keyed HEAD memo answered the SECOND call with
// the FIRST call's HEAD — the ahead-measure then said 0 for a write face that was one commit ahead
// (body-freshness AC2 fixture). Callers that ask many times in one pass resolve HEAD once and pass it
// in (`headOid`); every other caller pays one `rev-parse`.
function _headOidOf(root) {
  try {
    return gitExec("head-oid", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"],
    }).trim() || null;
  } catch { return null; }
}

function _commitsAheadMap(root, ref, headOid) {
  const key = `${root}\0${ref}\0${headOid}`;
  if (_commitsAheadCache.has(key)) return _commitsAheadCache.get(key);
  let map = null;
  try {
    const out = gitExec(
      "commits-ahead-batch",
      ["-C", root, "log", "--format=", "--name-only", `${ref}..HEAD`, "--", "tasks/"],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    map = new Map();
    for (const line of out.split("\n")) {
      const p = line.trim();
      if (!p) continue;
      map.set(p, (map.get(p) || 0) + 1);
    }
  } catch { map = null; }
  _commitsAheadCache.set(key, map);
  return map;
}

export function commitsAheadOfRefForTask(root, ref, id, headOid = undefined) {
  if (!ref) return null;
  const map = _commitsAheadMap(root, ref, headOid === undefined ? _headOidOf(root) : headOid);
  if (map === null) return null; // unreadable range ⇒ "not measured", never a fabricated 0
  return map.get(`tasks/${id}.md`) || 0;
}

/** Which source did the body the analysis is holding come from? `"ref"` (the task store read the
 *  blob at `taskReadRef`) or `"disk"` (the ref did not carry the id, so the working-tree file —
 *  the WRITE FACE — was read). "unknown" when this cannot be measured (硬规则 3b: never folded
 *  into either value). */
export function bodySourceAtRef(root, ref, id) {
  try {
    const out = gitExec("body-source", ["-C", root, "ls-tree", "--name-only", ref, "--", `tasks/${id}.md`], {
      encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out ? "ref" : "disk";
  } catch { return "unknown"; }
}

/** The body-freshness judgment: `{ status, reason, evidence }` with status ∈
 *  "fresh" | "stale-suspected" | "unknown". `ref` is the ref the store was actually READ from
 *  (`taskReadRef`); null ⇒ the analysis read the disk, and the disk IS the write face, so nothing
 *  can be stale relative to it.
 *
 *  ⛔ THE SOURCE OF THE BODY, NOT ONLY THE REF, DECIDES (gap-meta-judgebodyfreshness). The ahead-
 *  measure below answers "does the write face carry a version of `tasks/<id>.md` the ref does not".
 *  For a task the ref has NEVER carried, one of those versions is the COMMIT THAT CREATED THE
 *  FILE — so the measure reads >0 even though the body in hand was read from the DISK (the
 *  documented ref-fallback), i.e. it IS the write face's own latest version. Judging that stale is
 *  a closed loop: a brand-new task can never be evaluated ⇒ never promoted ⇒ doc→develop never
 *  syncs it ⇒ the ref never carries it. `bodySource` is the caller's DIRECT fact from the store
 *  read; a caller that does not pass it measures it (one `ls-tree`). */
export function judgeBodyFreshness({ root, id, ref, lastRecords, headOid = undefined, bodySource = undefined }) {
  const rec = lastRecords ? lastRecords.get(id) : null;
  if (!rec) return { status: "fresh", reason: "no-propagation-record", evidence: null };
  const evidence = {
    ts: typeof rec.ts === "string" ? rec.ts : null,
    verb: rec.verb ?? null,
    changeKind: rec.changeKind ?? null,
    branchClass: rec.branchClass ?? null,
    propagated: rec.propagated ?? null,
  };
  if (!isWriteFacePropagationFailure(rec)) {
    return { status: "fresh", reason: "last-write-not-a-failed-propagate", evidence };
  }
  if (!ref) return { status: "fresh", reason: "no-ref-read", evidence };
  const source = bodySource ?? bodySourceAtRef(root, ref, id);
  if (source === "unknown") {
    // The trace says a write failed; WHICH version of the body is in hand could not be measured ⇒
    // not the same value as a clean measurement (硬规则 3b) and not fresh.
    return { status: "unknown", reason: "body-source-unmeasurable", evidence };
  }
  if (source === "disk") {
    // The body was read from the write face itself — the freshest version that exists, so there is
    // no older version of it to be stale. (The ref simply does not carry this id yet.)
    return { status: "fresh", reason: "body-read-from-write-face", evidence };
  }
  const ahead = commitsAheadOfRefForTask(root, ref, id, headOid);
  if (ahead === null) {
    // The trace says a write failed; the direction could not be measured ⇒ NOT the same value as a
    // measurement that came back clean (硬规则 3b).
    return { status: "unknown", reason: "ahead-unmeasurable", evidence };
  }
  if (ahead > 0) {
    return { status: "stale-suspected", reason: "write-face-ahead-of-ref", evidence: { ...evidence, commitsAhead: ahead } };
  }
  return { status: "fresh", reason: "ref-not-behind-write-face", evidence };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// PERSISTENT CONTENT-KEYED CACHES
// (tasks/gap-ready-pool-check-is-o-pool-size-and-costs-as-much-as-the-whole-suite)
//
// THE COST: this checker ran 75,571 times in 33 days and consumed 212.7 h — 97.8% of all checker cost,
// the same order as the ENTIRE test suite (231 h). Every call re-derived, from scratch and in a fresh
// process, two pure functions of git CONTENT that had not changed since the previous call ~0.6 s
// earlier:
//   1. the parsed task store   — read all 2,141 blobs (`cat-file --batch`, 5.1 s) and YAML-parse them
//   2. the landing history index — one full-history `git log --name-only` over 21,309 commits
//                                  (11 MB of text, 9.1 s) plus its 0.9 s in-memory index build
// Together those two were ~75% of a 19–35 s call.
//
// THE FIX (and the shape of it): a git ref is CONTENT-ADDRESSED — "develop at OID X" always has
// byte-identical content. So neither derivation has to happen twice for the same content. Two
// persistent caches keyed by git OBJECT IDENTITY (never by mtime, never by wall clock) let a poll pay
// only for what actually changed:
//   - the task-store cache is keyed PER BLOB OID, so when develop advances by one commit only the
//     handful of blobs that commit changed are re-read and re-parsed (`git ls-tree` names the OIDs
//     without reading the blobs: 28 ms for 2,141 files vs 5,100 ms to read them); and
//   - the history cache stores the index plus the OID it was built at, and advances INCREMENTALLY via
//     `buildGitHistoryIndex(root, {ref: "<oldOid>..<newOid>"})` (the SAME function, the same flags,
//     the same parser — a range is a single valid git revision argument), so a develop advance costs a
//     few commits rather than 21,309.
//
// ⛔ WHAT THIS DOES **NOT** CHANGE — the invariant the cache must not break
// (gap-dispatch-reads-stale-main-checkout-task-status, 硬规则 4b): the single-source DISPATCH READ
// still comes from the ref, never from the working-tree disk. The cache holds the parse of blobs AT
// THE REF; the disk is consulted for exactly the same case as before (an id the ref does not carry).
// Nothing here reads a task status off the disk.
//
// ⛔ FAIL-SOFT, ALWAYS: every cache read is a hit or a miss — never a source of truth. An absent,
// truncated, corrupt or version-drifted cache file, a git failure, a non-git root, a ref without
// `tasks/`: each falls back to the pre-fix uncached path, which stays in the file verbatim. A wrong
// cache can therefore only ever cost TIME, never correctness (the only way it could is by returning a
// value for content that is not that content — which content addressing makes structurally impossible).
//
// QUAY_READY_POOL_CACHE=0 forces the uncached path (the negative control's seam: it makes the before/
// after reading takeable on ONE commit, so "the cache is what changed" is separable from "the code
// changed").
// ═════════════════════════════════════════════════════════════════════════════════════════════════

// ── THE cache primitives now live in the kernel (tasks/gap-task-read-authority-ref-batch-reread-per-page)
// ⛔ Unchanged on purpose: the cache DIRECTORY (`<git-common-dir>/quay-ready-pool-cache/`, see the
// kernel module's header for the two load-bearing reasons), the file names, and the payload version —
// renaming any of them would orphan the cache that already exists on every machine.

const RPC_CACHE_VERSION = 1;
const RPC_STORE_CACHE_FILE = "ready-pool-store-cache.json";
const RPC_HISTORY_CACHE_FILE = "ready-pool-history-cache.json";
const RPC_BACKOFF_FILE = "ready-pool-backoff.json";
// Size cap for the store cache (the history cache is O(history), not O(churn), and needs no cap).
// Sized to hold several times the current store (19 MB for 2,141 tasks) so a normal poll — which
// re-keeps everything it reads — never trips it, while unbounded churn still cannot accumulate.
// Overridable so a test can drive a cap small enough to exercise the eviction path; a cap that cannot
// be tested is a cap nobody knows works. Read PER CALL, not at import — a test must be able to change
// it after the module is loaded (a module-level const would be frozen at import time and untestable).
export function rpcStoreCacheMaxBytes() {
  return Number(process.env.QUAY_READY_POOL_CACHE_MAX_BYTES) || 64 * 1024 * 1024;
}

/** Cache kill-switch (test/experiment seam, not a production knob). */
export function rpcCacheEnabled() {
  return process.env.QUAY_READY_POOL_CACHE !== "0";
}

// The cache lives in the repo's GIT DIR (`<git-common-dir>/quay-ready-pool-cache/`), not in `.quay/`.
// Two reasons, both load-bearing (the full argument is in the kernel module's header — the cache
// location is ONE decision, not two):
//   1. It keeps the WORKING TREE CLEAN (a new `.quay/` carrier shows up as `?? .quay/` until
//      someone edits .gitignore, which is a real behaviour change for every `git status --porcelain`
//      consumer).
//   2. It is the right home semantically: the cache is keyed by GIT OBJECT IDENTITY, which lives in
//      that same git dir. Worktrees share the common dir, so a worktree cache-hits on the entries the
//      main checkout parsed — which is what object-addressed caching means.
// Non-git root (or no common dir) ⇒ null ⇒ every caller takes the uncached path.
const rpcCacheDir = blobCacheDir;
const rpcCacheFile = blobCacheFile;

/** Read a cache file, returning null on ANY doubt (absent / unreadable / corrupt / version drift).
 *  缺值 = 未查 (硬规则 6): a miss must be a miss, never a partially-believed structure.
 *  ⛔ The DISTINCT failure state is kept by the kernel implementation (`lastBlobCacheReading()`);
 *  this legacy wrapper folds it to null because its callers' contract is "miss or value".
 *  ⛔ GENERIC reader: this function serves the backoff state and the history index as well as the
 *  store cache — only the store cache is `entries`-shaped, so the `entries` requirement must NOT be
 *  applied here (a distinct payload shape read as `corrupt` silently disables the backoff). */
function readCacheJson(file) {
  return readVersionedCacheJson(file, RPC_CACHE_VERSION).value;
}

/** Write a cache file atomically (tmp + rename) so a concurrent reader never sees a half-written
 *  file; every failure is swallowed — losing the cache costs time, never correctness. */
function writeCacheJson(file, obj) {
  writeBlobCacheJson(file, obj);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// TICK BACKOFF (tasks/gap-anchor-polling-git-fork-storm, AC5)
//
// THE COST THIS TARGETS: the anchor runs this checker on a fixed cadence whether or not anything
// changed. Every tick re-derives the same pool from the same git content — the caches above make each
// individual derivation cheap, but the tick itself still forks the (now bounded) probe set, walks the
// store, re-runs every candidate judgment, and re-walks the tree for Touches expansion.
//
// THE MECHANISM: a COMPLETE input fingerprint (the change key) is recorded with each full run. When a
// tick's key is byte-identical to the previous tick's for K consecutive ticks, the tick REPLAYS the
// previous report instead of recomputing it, and says so — `backoff.mode = "quiescent"`, with the age
// of the replayed report and the list of fields re-derived anyway.
//
// ⛔ WHAT MAKES THE REPLAY SOUND, and what does not:
//   - The change key covers EVERY input `analyzeTasks` reads: the landing ref's OID, HEAD, every
//     branch tip, the task store's on-disk signature (name/size/mtime), the propagation + suite
//     ledgers, and the worktree set. A change in ANY of them breaks the key ⇒ full recompute.
//   - Fields that depend on the WALL CLOCK rather than on that state (`landing_blocked`, which is a
//     staleness window) are RECOMPUTED on the replaying tick and patched into the report — replaying
//     a time-derived verdict is exactly the "cached proxy for a direct quantity" failure (硬规则 4b).
//   - The replay is for the PURE DETECTOR path only: `--apply` / `--revaluate-apply` always
//     recompute (a write must never be decided by a replayed report).
//   - The ANALYSIS OPTIONS are part of the key (`--targeted`, `--top`, `--in-flight`, `--cap`, …):
//     two different questions over the same inputs must not share an answer.
//   - `QUAY_READY_POOL_BACKOFF=0` disables it (the negative control); `..._BACKOFF_K` sets K.
// ⛔ KNOWN RESIDUAL (deliberately not recomputed): the merge-worktree conflict surfaces carry a
//     liveness judgment whose input (`INFLIGHT_WORKTREE_STALE_MS` vs the worktree's last commit time)
//     drifts with the clock while no file changes. A replayed report can therefore keep naming a
//     merge worktree that has since gone quiet. It is the SAFE direction (an extra `deferred` reason,
//     never an over-dispatch), it self-heals on the first real change, and `replayed_report_age_ms`
//     makes the staleness visible instead of silent (硬规则 3b).
// ═════════════════════════════════════════════════════════════════════════════════════════════════

/** K = the number of consecutive unchanged ticks after which a ticking report is labelled `quiescent`
 *  (default 3). ⛔ It does NOT gate the replay: the replay begins at the FIRST unchanged tick, because
 *  the report is a pure function of a COMPLETE input fingerprint — a hit is already a proof of "no
 *  input changed", and re-deriving a proven-unchanged answer for two more ticks is exactly the cost
 *  this task exists to remove. K only separates "same state as one tick ago" (labelled `cache-hit`)
 *  from "N stable ticks in a row" (labelled `quiescent`), which is what a reader wants to know about
 *  a report they are about to trust. */
export function backoffThresholdK() {
  const n = Number(process.env.QUAY_READY_POOL_BACKOFF_K);
  return Number.isFinite(n) && n >= 1 ? n : 3;
}

/** Backoff kill-switch (test/experiment seam). */
export function backoffEnabled() {
  return process.env.QUAY_READY_POOL_BACKOFF !== "0";
}

/** `size:mtimeMs` signature of every `.md` in `dir` (sorted), or `-` when the dir is unreadable.
 *  FS ONLY — this is the cheap half of the change key: a task file edited on disk is a write-face
 *  change the analysis DOES read, so it must break the key even when no git ref moved. */
function dirSignature(dir, filter = () => true) {
  try {
    const names = fs.readdirSync(dir).filter(filter).sort();
    const parts = [];
    for (const n of names) {
      try {
        const st = fs.statSync(path.join(dir, n));
        if (st.isFile()) parts.push(`${n}:${st.size}:${Math.trunc(st.mtimeMs)}`);
      } catch { parts.push(`${n}:?`); }
    }
    return parts.join("|");
  } catch {
    return "-";
  }
}

/** `size:mtimeMs` of ONE file, or `-`. */
function fileSignature(file) {
  try {
    const st = fs.statSync(file);
    return `${st.size}:${Math.trunc(st.mtimeMs)}`;
  } catch {
    return "-";
  }
}

/** The worktree SET, fs-only: the HEAD file of each `<common-dir>/worktrees/<name>/` entry (git
 *  writes one dir per linked worktree, and its HEAD file is what a branch switch rewrites). */
function worktreeSignature(root) {
  const dir = rpcCacheDir(root);
  if (!dir) return "-";
  const common = path.dirname(dir);
  try {
    const names = fs.readdirSync(path.join(common, "worktrees")).sort();
    const parts = [];
    for (const n of names) {
      let head = "?";
      try { head = fs.readFileSync(path.join(common, "worktrees", n, "HEAD"), "utf8").trim(); } catch { /* unknown */ }
      parts.push(`${n}=${head}`);
    }
    return parts.join("|");
  } catch {
    return "-";
  }
}

/** One git probe, recorded so the report can ENUMERATE the probes a tick paid for (AC2's "O(1)
 *  HEAD/mtime probes, listed one by one"). */
function _probe(root, tag, argv) {
  try {
    return gitExec(tag, ["-C", root, ...argv], {
      encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null; // unreadable ⇒ null ⇒ the key records "unknown" (never a fabricated value)
  }
}

/**
 * The COMPLETE input fingerprint for `analyzeTasks`, plus the enumerated probe list it cost.
 * @returns {{ key: string, probes: Array<{tag:string, argv:string[], value:(string|null)}> }}
 */
export function computeChangeKey(root, { develop = "develop", integration = "integration", master = "master", landRef = null, options = null } = {}) {
  const probes = [];
  const add = (tag, argv) => {
    const value = _probe(root, tag, argv);
    probes.push({ tag, argv: ["git", ...argv], value });
    return value;
  };
  // The two HEAD probes + the ref listing: O(1) in the task count, and all three are needed — the
  // landing ref's OID and HEAD name the committed state, the family covers `git log --all` (the
  // commit-trace index reads --all, so a new branch/commit anywhere changes the report).
  const landing = landRef || landingRef(root, { candidates: [integration, develop, master] });
  const landOid = add("probe-land-ref", ["rev-parse", "--verify", "-q", landing]);
  const headOid = add("probe-head", ["rev-parse", "HEAD"]);
  const refs = add("probe-refs", ["for-each-ref", "--format=%(refname)%00%(objectname)", "refs/heads"]);
  const storeSig = dirSignature(path.join(root, "tasks"), (n) => n.endsWith(".md"));
  const ledgerSig = [
    fileSignature(path.join(root, PROPAGATION_LEDGER_REL)),
    fileSignature(path.join(root, ".quay", "per-task-suite-records.jsonl")),
    fileSignature(path.join(root, ".quay", "verification-round.jsonl")),
    fileSignature(path.join(root, ".quay", "worker-control.json")),
    fileSignature(path.join(root, ".quay", "promotion-control.json")),
    // The driver's attempt ledger is an INPUT of the analysis (the zero-commit-orphan veto reads
    // its latest row per task), so a new outcome row MUST invalidate a replayed report — omitting
    // it would let the cache serve "not-yet-flipped" for a task whose latest attempt was just
    // orphan-finalized with zero commits (the exclusion this task exists to stop).
    fileSignature(path.join(root, WORKER_OUTCOME_REL)),
  ].join(",");
  const wtSig = worktreeSignature(root);
  // ⛔ The ANALYSIS OPTIONS are part of the key: `--targeted <id>`, `--top N`, `--in-flight <ids>`,
  // `--cap`, … all change the report while the INPUTS are identical. Omitting them would let a
  // `--targeted` answer be replayed to a plain detector tick (and vice versa) — a cache that returns
  // a value for a question nobody asked. Callers that pass options MUST include them here.
  const payload = JSON.stringify({ v: 1, landing, landOid, headOid, refs, storeSig, ledgerSig, wtSig, options });
  let key;
  try {
    key = createHash("sha256").update(payload).digest("hex");
  } catch {
    key = `len:${payload.length}:${keySetSignature([payload])}`; // fail-soft: still a stable key
  }
  return { key, probes };
}

/** Key-set signature: the ONE implementation lives in
 *  `packages/quay/src/kernel/git-blob-parse-cache.ts` (`keySetSignature`, imported above) — the same
 *  helper the blob-cache store entry-set skip uses. This file consumes it for the backoff change
 *  key (a second copy here was the `architecture-analysis` duplication finding
 *  `dup-key-set-signature-kernel-vs-ready-pool`). */

/** Read the persisted backoff state (absent/corrupt ⇒ null — 缺值 = 未查). */
export function readBackoffState(root) {
  const file = rpcCacheFile(root, RPC_BACKOFF_FILE);
  if (!file) return null;
  const o = readCacheJson(file);
  if (!o || typeof o.key !== "string" || typeof o.streak !== "number") return null;
  return o;
}

/** Persist the backoff state (report included only on a full run). */
export function writeBackoffState(root, state) {
  const file = rpcCacheFile(root, RPC_BACKOFF_FILE);
  if (!file) return;
  writeCacheJson(file, { v: RPC_CACHE_VERSION, ...state });
}

/** Re-derive the WALL-CLOCK-dependent fields of a replayed report (see the block comment above). */
export function refreshClockFields(report, root, { develop = "develop", integration = "integration", master = "master", now = Date.now() } = {}) {
  if (!report || typeof report !== "object") return report;
  const lb = detectLandingBlocked(root, { develop, integration, master, now });
  report.landing_blocked = lb.landing_blocked;
  report.landing_blocked_reason = lb.reason;
  return report;
}

/** `{ id -> blobOid }` for `tasks/*.md` at `ref`, in ONE `git ls-tree -r` pass. This is the CHEAP half
 *  of the ref read: it NAMES the content (measured 28 ms for 2,141 files) without reading a single
 *  blob (5,100 ms), which is what lets the store cache be keyed by blob OID instead of by ref tip —
 *  so a develop advance only invalidates the blobs that commit actually changed. Returns null on any
 *  git failure (caller falls back to the uncached batched read).
 *  ⛔ DELEGATION: the implementation is the kernel's (shared with the task store's read face). The
 *  `tasks/` relative dir is this caller's workspace convention, so it stays named here. */
export function listRefTaskBlobs(root, ref) {
  return listRefTaskBlobsShared(root, "tasks", ref);
}

/** `git rev-parse --verify <ref>^{commit}` → OID, or null. ⛔ DELEGATION (kernel implementation —
 *  the history cache's tip resolver and the blob cache's ref resolver are the same git question). */
// `resolveCommitOid` is imported from the kernel at the top of this file.

/** Is `a` an ancestor of (or equal to) `b`? Guards the incremental history merge: a `A..B` range only
 *  yields a correct SUPERSET-union when everything A contributed is still reachable from B. A rewritten
 *  / rebased / unrelated tip answers false ⇒ full rebuild (fail-soft toward correctness). */
function isAncestorCommit(root, a, b) {
  try {
    gitExec("is-ancestor", ["-C", root, "merge-base", "--is-ancestor", a, b], { timeout: 30_000, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** PARSE-CACHED task-store read at a git ref — the drop-in replacement for
 *  `readTaskFilesAtRefBatch(...)` + `parseTask(...)` over the whole store, returning the SAME shape
 *  (a Map<id, parseTaskOutput>) for the ids PRESENT at the ref (absent ids stay absent, so the caller's
 *  working-tree fallback is unchanged).
 *
 *  Content key = the blob OID. Two polls against an unchanged ref share every entry; a ref that moved
 *  by one task re-reads and re-parses exactly one file. The cache file is pruned to the OIDs this poll
 *  actually referenced and rewritten only when that key set changed (so the steady state is a pure
 *  read — one `ls-tree` + one JSON.parse).
 *
 *  Aliasing guard: two ids whose files are byte-identical share one blob OID and therefore one parsed
 *  object. `analyzeTasks` stamps `id`/`status`/`parent` onto the objects it is handed, so a shared
 *  object would make the last id win — the first holder keeps the object, every later one gets a clone.
 *  (Measured on the real store: 0 such pairs; the guard is there so a future one cannot corrupt.)
 *
 *  ⛔ DELEGATION (tasks/gap-task-read-authority-ref-batch-reread-per-page AC4): the cache mechanism
 *  (OID listing, batched read, union policy, byte cap, eviction, atomic write) lives ONCE in
 *  `packages/quay/src/kernel/git-blob-parse-cache.ts`, shared with the task store's read face. What
 *  stays here is the only thing that is this caller's: its file name, its kill-switch/cap knobs, and
 *  its `parseTask` projection. */
export function loadParsedTaskStoreAtRef(root, ref, ids) {
  const uncached = () => {
    const out = new Map();
    for (const [id, text] of readTaskFilesAtRefBatch(root, ref, ids)) out.set(id, parseTask(text));
    return out;
  };
  if (!rpcCacheEnabled() || ids.length === 0) return uncached();
  const blobs = listRefTaskBlobs(root, ref);
  if (!blobs) return uncached();
  const file = rpcCacheFile(root, RPC_STORE_CACHE_FILE);
  if (!file) return uncached();
  return loadBlobParseCache(
    {
      gitRoot: root,
      relTasksDir: "tasks",
      ref,
      ids,
      cacheFileName: RPC_STORE_CACHE_FILE,
      version: RPC_CACHE_VERSION,
      enabled: rpcCacheEnabled(),
      maxBytes: rpcStoreCacheMaxBytes(),
      parse: parseTask,
      // `analyzeTasks` stamps fields onto the objects it is handed (see the aliasing guard above).
      clone: structuredClone,
    },
    blobs,
  );
}

/** History index (`{commits: Map<hash,{hash,parents,subject,paths:Set}>, byPath: Map<path,Set<hash>>}`,
 *  the exact shape `buildGitHistoryIndex` returns) served from a persistent cache keyed by the landing
 *  ref's COMMIT OID, advancing incrementally when the ref moves forward.
 *
 *  Why incremental is not optional: on this repo `landingRef` resolves to `develop` (the two-line
 *  model's `integration` ref does not exist), and develop is exactly the ref that advances most often —
 *  a cache that rebuilt on every advance would miss on most polls and buy nothing.
 *
 *  The delta reuses `buildGitHistoryIndex` itself with `ref: "<cachedOid>..<newOid>"` — one range
 *  argument is a valid git revision, so the dump command, its flags and its parser stay SINGLE-SOURCED
 *  (no parallel copy of the `--full-history -m` format here). Commits are additive and `-m` repeats a
 *  merge's header per parent, so unioning the delta into the cached maps reproduces a full rebuild
 *  exactly when the cached tip is an ancestor. */
export function loadLandingIndex(root, ref) {
  const full = () => buildGitHistoryIndex(root, { ref });
  if (!rpcCacheEnabled()) return full();
  const oid = resolveCommitOid(root, ref);
  if (!oid) return full();

  const file = rpcCacheFile(root, RPC_HISTORY_CACHE_FILE);
  if (!file) return full();
  const cached = readCacheJson(file);
  const rehydrate = (c) => {
    const commits = new Map();
    const byPath = new Map();
    for (const [hash, parents, subject] of c.commits || []) commits.set(hash, { hash, parents, subject, paths: new Set() });
    for (const [p, hashes] of c.byPath || []) {
      const set = new Set(hashes);
      byPath.set(p, set);
      // `paths` is the same relation stored the other way round — rebuilt from byPath so a consumer
      // that reads `commits[hash].paths` (buildGitHistoryIndex's own shape) is not silently handed an
      // empty set (硬规则 3b: never return a "read it and it was empty" for "never loaded").
      for (const h of hashes) commits.get(h)?.paths.add(p);
    }
    return { commits, byPath };
  };
  const serialize = (index, refOid) => ({
    v: RPC_CACHE_VERSION,
    refOid,
    commits: [...index.commits].map(([h, r]) => [h, r.parents, r.subject]),
    byPath: [...index.byPath].map(([p, hs]) => [p, [...hs]]),
  });
  const mergeInto = (base, delta) => {
    for (const [hash, rec] of delta.commits) {
      let target = base.commits.get(hash);
      if (!target) { target = { hash, parents: rec.parents, subject: rec.subject, paths: new Set() }; base.commits.set(hash, target); }
      for (const p of rec.paths) {
        target.paths.add(p);
        let set = base.byPath.get(p);
        if (!set) { set = new Set(); base.byPath.set(p, set); }
        set.add(hash);
      }
    }
    return base;
  };

  if (cached && cached.refOid === oid) return rehydrate(cached);

  if (cached && cached.refOid && isAncestorCommit(root, cached.refOid, oid)) {
    const delta = buildGitHistoryIndex(root, { ref: `${cached.refOid}..${oid}` });
    const merged = mergeInto(rehydrate(cached), delta);
    writeCacheJson(file, serialize(merged, oid));
    return merged;
  }

  const built = full();
  writeCacheJson(file, serialize(built, oid));
  return built;
}

// readTaskStatusAtRef — SINGLE-SOURCE in task-schema.ts (gap-task-status-parsing-reimplemented-13-sites).
// Formerly verbatim-copied here + driver-filters.ts + worker-driver.ts (async); now imported + re-exported
// (ready-pool-check.test.mjs / slot-refill.test.mjs import it from this module). readTaskFileAtRef /
// readTaskFilesAtRefBatch above are unchanged — they read the RAW file content (the batched dispatch read),
// distinct from the status projection now owned by task-schema.ts.
export { readTaskStatusAtRef };

/** Analyze a task store. Returns { pool, floor, cap, floorMult, deficit, dispatchable_disjoint,
 *  criterion_met, pool_big_all_colliding, report, ready, excluded, candidates, promotions,
 *  scanned, top_relevance, ready_relevance, closed_but_live, targeted_promotion }. `root` is the repo
 *  root used to resolve `## Touches` existence claims; `tasksDir` defaults to `<root>/tasks`;
 *  `cap`/`floorMult` derive the floor (default 3×4 ⇒ 12); `inFlight` is an optional array of
 *  `{ id, body }` for currently in-flight tasks (ranked against); `closedButLive` is an optional
 *  array of `{ id, body }` for tasks whose telemetry bracket CLOSED but whose executor is still
 *  observably present (gap-closed-bracket-leaves-live-agent-consuming-slots) — they rank in the
 *  in-flight disjointness set and are excluded from ready_relevance; `topN` is the
 *  value-prioritization query size — when > 0 the `top_relevance` array (the highest-value N todo
 *  tasks + reasons, the AC2 "which matters most" answer) is produced; `targetedId` is the
 *  TARGETED-PROMOTION query (gap-targeted-promotion-operation-does-not-exist) — when set, a
 *  `targeted_promotion` result for that one id is produced (floor-INDEPENDENT, AC2), supplemental
 *  to and never altering the bulk `promotions` path (AC3). */
// ── SNAPSHOT SCOPE (gap-ready-pool-apply-zero-promotion-fixed-overhead C2/C3) ─────────────────────
// One analysis pass is the window in which the read refs provably CANNOT move: the pass only derives
// (every write in the write path happens after it returns). Pinning `develop` (and the dispatch read
// ref) here makes each status-at-ref read cost ZERO `rev-parse`, while the content memo stays keyed by
// the resolved oid — so a ref that moves between two passes is read fresh, never answered from the
// previous pass's tree. The pin is closed in `finally`; a pin outliving its pass is the only way this
// memo could hide a move.
export function analyzeTasks(opts) {
  const root = opts.root;
  const refs = [opts.develop ?? "develop", opts.taskReadRef ?? null];
  if (root) beginTaskStatusRefSnapshot(root, refs);
  try {
    return analyzeTasksInner(opts);
  } finally {
    if (root) endTaskStatusRefSnapshot(root);
  }
}

function analyzeTasksInner({ tasksDir, root, cap = CONCURRENCY_CAP_DEFAULT, floorMult = POOL_FLOOR_MULT_DEFAULT, floorCap, inFlight = [], closedButLive = [], topN = 0, targetedId = null, develop = "develop", integration = "integration", master = "master", landingStalenessMs = LANDING_STALENESS_MS_DEFAULT, landingBehindThreshold = LANDING_BEHIND_THRESHOLD_DEFAULT, redWindowMin = RED_WINDOW_MIN_DEFAULT, now = Date.now(), taskReadRef = null }) {
  const allTasks = new Map();
  const fileNames = fs.existsSync(tasksDir)
    ? fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md"))
    : [];
  // SINGLE-SOURCE dispatch read (gap-dispatch-reads-stale-main-checkout-task-status): when
  // taskReadRef names a git ref, ALL task files are read from THAT ref (the canonical develop store)
  // in ONE batched `git cat-file --batch` process, falling back to the working-tree disk only for
  // tasks not yet on the ref. The manager working branch's disk is a stale agent-proxy — reading it
  // for status re-dispatches already-done tasks (硬规则 4b).
  // PARSE-CACHED single-source read (gap-ready-pool-check-is-o-pool-size-and-costs-as-much-as-the-
  // whole-suite): same ref, same ids, same fallback — but a blob whose content this store has already
  // parsed (keyed by blob OID) is not re-read and not re-parsed. The ref remains the ONLY status
  // source (硬规则 4b); the disk is still consulted for exactly the ids the ref does not carry.
  const refTasks = taskReadRef
    ? loadParsedTaskStoreAtRef(root, taskReadRef, fileNames.map((f) => f.replace(/\.md$/, "")))
    : null;
  for (const f of fileNames) {
    const id = f.replace(/\.md$/, "");
    const task = (refTasks && refTasks.get(id)) || parseTask(fs.readFileSync(path.join(tasksDir, f), "utf8"));
    task.id = id;
    const rawStatus = readFrontField(task.frontmatterRaw, "status");
    task.status = isTaskStatus(rawStatus) ? rawStatus : "";
    task.parent = readFrontField(task.frontmatterRaw, "parent");
    allTasks.set(id, task);
  }

  // ── C3 (gap-ready-pool-apply-zero-promotion-fixed-overhead): ONE batched dependency-status read for
  // the whole pass. The store above is read from the ref already (`loadParsedTaskStoreAtRef`), but a
  // DEPENDENCY's status must be the ref's (硬规则 4b) and was read with one `git show` per dependency
  // per candidate — the dominant fixed cost of a zero-promotion `--apply`. Priming is safe here for
  // exactly the reason the ref-tree veto above injects its `ls-tree`: this pass cannot move the ref.
  const depPriming = root ? primeDependencyStatuses(root, develop, allTasks) : { ids: 0, present: 0, primed: 0 };
  // BODY-FRESHNESS (gap-ready-pool-body-still-read-from-stale-main-checkout): ONE ledger read per
  // analysis; the per-task git measurement is MEMOIZED and only paid for the tasks whose last ledger
  // record is a write-face propagation failure (rare — the ledger's `propagated:false` is mostly the
  // by-design task-branch/self-only shapes, which `isWriteFacePropagationFailure` excludes).
  // `taskReadRef` is the ref the store was actually read from: null ⇒ the analysis read the disk,
  // which IS the write face, so nothing can be stale relative to it.
  const lastPropagationRecords = readLastPropagationRecords(root);
  const bodyFreshnessMemo = new Map();
  // HEAD is resolved AT MOST ONCE for the whole analysis (the write face cannot move under one pass),
  // so N stale-bodied tasks cost ONE `rev-parse HEAD` + ONE batched `git log`, not N of each.
  let headOidForFreshness;
  const bodyFreshnessOf = (id) => {
    if (!bodyFreshnessMemo.has(id)) {
      if (headOidForFreshness === undefined) headOidForFreshness = _headOidOf(root);
      // An id the ref CARRIES was read from the ref; any other id fell back to the working tree
      // (the write face). Only the "ref" half is known for free here — the disk half must still
      // distinguish "the ref resolves and does not carry this id" from "the ref is unreadable"
      // (硬规则 3b), so it is measured lazily inside the judge, and only for tasks the ledger
      // flags (gap-meta-judgebodyfreshness).
      const bodySource = refTasks && refTasks.has(id) ? "ref" : undefined;
      bodyFreshnessMemo.set(id, judgeBodyFreshness({ root, id, ref: taskReadRef, lastRecords: lastPropagationRecords, headOid: headOidForFreshness, bodySource }));
    }
    return bodyFreshnessMemo.get(id);
  };

  // Value-prioritization index (built once — blocking needs to know if ANY other task names this id
  // as its parent, so the maps are precomputed here rather than re-scanned per task).
  const childrenByTask = new Map();
  const parentRefCount = new Map();
  // gap-value-priority-signal-degraded-to-1-over-cost AC1 — the depends_on reverse-edge index: how
  // many tasks list this id in their `depends_on`. A task others depend on IS blocking (its landing
  // unblocks dependents) — the same semantic as being named `parent`. Built once like parentRefCount.
  // gap-ff-starvation-no-dynamic-cap-relief: the depends_on reverse-edge index is now the exported
  // single-source computeDependedOnCount (shared with slot-refill's relief ordering — never a parallel
  // copy); the childrenByTask/parentRefCount loop stays inline.
  const dependedOnCount = computeDependedOnCount(allTasks);
  for (const [id, t] of allTasks) {
    childrenByTask.set(id, readChildren(t.frontmatterRaw));
    if (t.parent && t.parent !== "null" && t.parent !== "~") {
      parentRefCount.set(t.parent, (parentRefCount.get(t.parent) || 0) + 1);
    }
  }

  // Real ready pool: `status: ready` minus the three non-dispatchable classes.
  // BATCHED git-history (gap-ready-pool-check-times-out-after-git-history-signal): build the
  // master-history path→commit index ONCE for the whole pool scan — ONE `git log` pass instead of
  // ~30-50 per-task `git log -- <paths>` calls (each O(history) — the >150s pool-check timeout).
  const readyCount = [...allTasks.values()].filter((t) => t.status === TASK_STATUS.READY).length;
  // Landing ref for the git-history signal (gap-git-history-landed-master-stale-under-two-line-model):
  // follow the two-line model's working line — the CONFIGURED integration/develop/master refs
  // (--integration/--develop/--master) resolved to the first that exists, so a stale master no longer
  // misjudges everything landed after it as unlanded. "Config source" = these CLI flags, which the
  // outer loop drives from .quay/config.yml's branch model (gap-quay-init-never-writes-branch-model-config).
  const landRef = landingRef(root, { candidates: [integration, develop, master] });
  // ONE `ls-tree -r` for the whole scan: the touch-absent-from-ref veto asks "is this path in the
  // landing ref's tree?" per ready task and per declared touch (see refTreePaths) — the ref cannot
  // move inside one pass, so the answer is shared instead of re-forked.
  const refTreeForVeto = readyCount > 0 ? refTreePaths(root, landRef) : undefined;
  // Cached + incremental (gap-ready-pool-check-is-o-pool-size-…): a full-history dump over 21,309
  // commits cost 9.1 s of EVERY call. Keyed by the landing ref's commit OID; a forward move pays a
  // `A..B` delta through the same builder, a rewrite falls back to a full rebuild.
  const gitIndex = readyCount > 0 ? loadLandingIndex(root, landRef) : null;
  // COMMIT-TRACE (gap-nyf-branch-existence-vs-commit-trace): ONE `git log --all` subject pass for the
  // whole pool scan (like buildGitHistoryIndex's batched index — never per-task git calls). Reads
  // `--all` so the two-line model's INTEGRATION fan-in is visible where the stale-master git-history
  // index sees nothing (master..integration=2224 on 2026-08-11).
  const commitTraceSubjects = readyCount > 0 ? buildCommitTraceIndex(root) : [];
  // ONE open-worktree enumeration for the whole ready scan (see notYetFlipped's `o.worktrees`).
  const worktrees = readyCount > 0 ? listWorktrees(root) : [];
  // ONE pass over the driver's attempt ledger for the whole ready scan (the zero-commit-orphan veto
  // on notYetFlipped's completion arm — see readZeroCommitOrphanFinalizedTasks). Enumerated once,
  // like the indexes above: never a per-task re-read. Empty (absent ledger) ⇒ no veto.
  const zeroCommitOrphanFinalizedTasks = readyCount > 0 ? readZeroCommitOrphanFinalizedTasks(root) : new Set();
  // The real task-id set the truncated-name resolution grounds against — ONE set for the whole scan
  // (the sibling of the batched git index / commit-trace index above: never a per-task store read).
  const taskIdSet = new Set(allTasks.keys());
  // AC2 (gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption): the mismatched-worktree
  // diagnostic. Enumerated independently of `readyCount` — when the pool is empty `worktrees` above is
  // [] by construction, and reporting "no mismatched worktree" from an enumeration that never ran is
  // the silent-green shape (hard rule 4). `evaluated:false` marks the ungrounded case so an
  // unreadable store can never be read as a clean bill of health (hard rule 3b).
  const worktreesForDiagnostic = readyCount > 0 ? worktrees : listWorktrees(root);
  const mismatchedWorktrees = mismatchedWorktreeNames(worktreesForDiagnostic, taskIdSet, {
    isQuayWorktree: (p) => isQuayWorktreePath(p, root),
  });
  const ready = [];
  const excluded = [];
  let nyfBacklogCount = 0; // 甲 — not-yet-flipped AND every completion checkbox checked (work done, only the status flip missing)
  let nyfContradictionCount = 0; // 乙 — not-yet-flipped AND an open box that is this task's OWN implementation/evidence (judged landed but NOT done — criterion misfire)
  let awaitingVerificationCount = 0; // awaiting-verification — not-yet-flipped AND every open box is annotated （待外部） (work done, legitimately waiting for suite green / outer verification)
  for (const [id, t] of allTasks) {
    if (t.status !== TASK_STATUS.READY) continue;
    const reasons = [];
    if (isFixture(t)) reasons.push("fixture");
    if (isParked(t)) reasons.push("parked");
    if (isAcRecord(t)) reasons.push("ac-record");
    let acOpen = -1; // sentinel: not a not-yet-flipped exclusion (no ac_open field on the entry)
    let pendingVerification = false;
    const nyf = notYetFlipped(t, root, gitIndex, { ref: landRef, commitTraceSubjects, worktrees, taskIds: taskIdSet, refTree: refTreeForVeto, zeroCommitOrphanFinalizedTasks });
    if (nyf) {
      reasons.push("not-yet-flipped");
      // gap-ready-pool-nyf-split-backlog-vs-contradiction (A9 population split): a not-yet-flipped
      // task is 甲/backlog when EVERY completion checkbox the body declares (AC + DoD, shape-aware) is
      // checked (ac_open=0 — work really done, only the fan-in status flip is missing) and
      // 乙/contradiction when an open box is this task's OWN implementation/evidence (ac_open>0 —
      // judged "landed" but the task body says NOT done; ONE such task is a criterion misfire, A9
      // threshold = 1). gap-ready-pool-remaining-external-vs-implementation (human ruling 2026-08-12)
      // adds the THIRD class — awaiting-verification (ac_open>0 but EVERY open box is annotated
      // （待外部） — legitimately waiting for suite green / outer verification, NOT a misfire; this is
      // the task's entry into the awaiting-verification state). The `ac_open` marker rides on the
      // excluded entry so A9 triggers without re-deriving it; the three counters give the report a
      // ready-made split. gap-ready-pool-commit-trace-subject-not-proof-of-done makes the COMMIT-TRACE
      // arm already require all-checked — 乙 through this path is the WORK-LANDED arm's
      // remaining-all-external leniency (real merged-code evidence, gap-ready-pool-worklanded-traps-
      // stuck-work preserved: any open IMPLEMENTATION box keeps the task dispatchable).
      const cb = countCompletionCheckboxes(t.body);
      acOpen = cb.unchecked;
      pendingVerification = cb.uncheckedItems.length > 0 && cb.uncheckedItems.every(isExternalVerificationItem);
      if (acOpen > 0 && !pendingVerification) nyfContradictionCount++;
      else if (acOpen === 0) nyfBacklogCount++;
      else awaitingVerificationCount++;
    }
    // PROSE-PREREQUISITE GAP (gap-prerequisite-gates-prose-invisible-to-mechanisms AC3): a ready task
    // whose body declares a prerequisite in prose WITHOUT a relation edge is NOT dispatchable — it
    // would be dispatched with an invisible dependency and only a subagent reading the body would
    // discover it. Fail-closed at the pool: excluded (never dispatchable until the edge is added).
    // The reason carries the 前置 literal (the Contract measure's grep surface).
    const proseGap = prosePrereqGap(t.body, t.frontmatterRaw, tasksDir);
    if (proseGap.length > 0) reasons.push(`prose-prereq-no-edge (前置无边: ${proseGap.join(",")})`);
    if (reasons.length > 0) excluded.push({ id, reasons, ...(acOpen >= 0 ? { ac_open: acOpen, ...(pendingVerification ? { awaiting_verification: true } : {}) } : {}) });
    else ready.push(id);
  }
  ready.sort();
  excluded.sort((a, b) => a.id.localeCompare(b.id));

  // ── REVALUATION (AC46 判据3 / AC2 — gap-ac46-pool-criteria-in-gate-plus-revaluation-executor):
  // re-run the promotion-gate's static conditions on the DISPATCHABLE ready pool (`ready` — already
  // excludes fixture/parked/ac-record/not-yet-flipped/prose-prereq, the classes that are NOT retreats).
  // The static conditions DECAY after promotion (superseded marker lands, ## Touches files get deleted,
  // self-touch goes missing, a dependency is reopened, a role:compound task was promoted by mistake).
  // A decayed condition ⇒ `destination: "todo"` — the legal `ready.back="todo"` transition
  // (lifecycle.ts TRANSITIONS) that the revaluation EXECUTOR applies (`applyRevaluations`). Each entry
  // carries grep-able `reasons` (判据2's 阻碍原因 + 去向). NOT-yet-flipped / landed-implementation are
  // DONE-flips (work already landed — the fan-in flips them), never retreats — so they are excluded
  // here by construction (they are in `excluded`, not `ready`).
  const revaluation = [];
  for (const id of ready) {
    const task = allTasks.get(id);
    if (!task) continue;
    const reasons = [];
    if (SUPERSEDED_MARKER_RE.test(task.body)) reasons.push("superseded");
    if (isCompoundTask(task)) reasons.push("compound-not-dispatchable");
    const st = selfTouchCheck(task.body, id);
    if (!st.ok && !st.compound) reasons.push("self-touch-missing-c8");
    if (checkTaskTouchesResolve(task.body, root).majorityMissing) reasons.push("touches-majority-missing");
    if (!depsReadyFor(task, allTasks, root, develop)) reasons.push("deps-not-ready");
    const fourR = artifactsComplete(task.body);
    if (!fourR.complete) reasons.push(`four-artifacts-incomplete (${fourR.missing.join(",")})`);
    if (reasons.length > 0) {
      revaluation.push({ id, reasons, destination: TASK_STATUS.TODO });
    }
  }

  // ── SUITE-BLOCKING signal (gap-ready-relevance-blind-to-suite-blocking-signal AC2/AC3/AC4).
  // AC84 (gap-ac84-suite-source-starvation-reader-disposition AC2): the red-window THROTTLE reads
  // per-task-suite-records.jsonl — the ONLY ongoing suite data source after AC84 retired the outer's
  // auto-suite (the runner no longer writes verification-round.jsonl; full-suite-state.json has no
  // writer and is frozen at a stale red@<superseded> + phantom failures). verification-round.jsonl is
  // NO LONGER a throttling input — its phantom tail (rounds 208-212, a leftover Monitor verifying an
  // orphaned commit) must NOT trigger the red window. Per-task red records carry their own failedFiles
  // for Touches attribution (collectFailureFiles normalizes both shapes). The ONE tree walk is shared
  // with the dispatchable-disjoint scan below (walk-once, gap-select-preflight-json-real-store-too-
  // slow pattern). Negative control (AC4): no red window / no failure hit ⇒ empty id set ⇒ the
  // relevance ranking below is byte-identical to the pre-signal ordering.
  const sharedFiles = walkFiles(root);
  const expand = (globs) => expandDeclaredTouches(globs, root, sharedFiles);
  const suiteBlocking = computeSuiteBlocking({
    rounds: readPerTaskSuiteRecords(root),
    stateFailures: [],
    tasks: allTasks,
    minRedWindow: redWindowMin,
    expand,
  });

  // ── Value-prioritization relevance (AC1/AC2/AC6 — tasks/gap-value-prioritization-has-no-mechanism).
  // todo_relevance: every non-done, non-fixture, non-parked todo ranked by the mechanical value
  // signal — the "which of the N todos matters most" answer. top_relevance = the top-N query slice.
  // ready_relevance: the READY pool ranked by the same signal — the "who to dispatch next" answer
  // (AC6), which the gap-* > DIR-* mechanical tiebreak alone cannot give. Both carry per-entry
  // { strategic, blocking, blocking_suite, cost, value, reason }. Existing promotion order is
  // untouched (AC4).
  const relevanceOf = (id) => computeRelevance(id, allTasks.get(id), childrenByTask, parentRefCount, suiteBlocking.ids, dependedOnCount);
  const todoRelevance = [...allTasks.values()]
    .filter((t) => t.status === TASK_STATUS.TODO && !isFixture(t) && !isParked(t))
    .map((t) => relevanceOf(t.id))
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  // ready_relevance ranks the ready pool by value — the "who to dispatch next" answer. In-flight ids
  // (the --in-flight param) AND closed-bracket-but-live ids (gap-closed-bracket-leaves-live-agent-
  // consuming-slots — a closed bracket whose executor is still present is NOT dispatchable room) are
  // excluded so the ranking reflects the actually-dispatchable set.
  const inFlightIds = new Set([...(inFlight || []), ...(closedButLive || [])].map((t) => t.id));
  const readyRelevance = ready
    .filter((id) => !inFlightIds.has(id))
    .map(relevanceOf)
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const topRelevance = topN > 0 ? todoRelevance.slice(0, topN) : [];

  const floor = computePoolFloor(cap, floorMult, floorCap);
  const pool = ready.length;
  const deficit = Math.max(0, floor - pool);

  // dispatchable_disjoint — the criterion. The same expander the dispatch gate uses for its
  // pairwise checkTouchesPair: concrete declared paths resolve whether or not they exist, only
  // wildcards hit the filesystem (expandDeclaredTouches, single-source from the batch scheduler).
  // WALK-ONCE (gap-select-preflight-json-real-store-too-slow pattern): the O(n²) pairwise scan
  // would re-walk the whole tree per glob side (190ms × ~146 glob pairs = ~28s on the real store);
  // one shared walkFiles(root) makes the whole scan one walk — shared with the suite-blocking
  // computation above (same `sharedFiles`/`expand`).
  const poolParsed = ready.map((id) => ({ id, touches: parseTouches(allTasks.get(id).body) }));
  // In-flight ranking includes closed-bracket-but-live agents (gap-closed-bracket-leaves-live-agent-
  // consuming-slots): a new dispatch must be pairwise-disjoint from a still-present executor's touches
  // even if its telemetry bracket already closed — bracket-close ≠ agent-exit.
  const inFlightParsed = [...(inFlight || []), ...(closedButLive || [])].map((t) => ({ id: t.id, touches: parseTouches(t.body) }));
  // MERGE-WORKTREE SURFACE (tasks/gap-dispatch-gate-blind-to-inflight-merge-worktree): the
  // dispatchable_disjoint criterion must not count a candidate that collides with an in-flight MERGE
  // worktree's conflict surface — such a candidate is NOT actually dispatchable (its fan-in would
  // collide with the merge), so counting it inflates the dispatchable capacity. A candidate whose
  // touches overlap a merge surface is excluded from the subset count (it stays in pool.ready —
  // slot-refill's per-candidate step-4 check defers it with the explicit merge-worktree reason).
  // Fail-soft: no merge worktree in flight ⇒ the filter is a no-op (dispatchable_disjoint unchanged).
  const mergeSurfaces = computeMergeWorktreeSurfaces(root);
  const dispatchablePoolParsed = poolParsed.filter((p) => !mergeSurfaceBlock(p.touches, mergeSurfaces, expand).blocked);
  const dispatchableDisjoint = maxMutuallyDisjointSubset(dispatchablePoolParsed.map((p) => p.touches), expand);

  const criterionMet = dispatchableDisjoint >= cap;
  // AC3 self-report: pool big (≥ floor) but all colliding (< cap mutually-disjoint) ⇒ the mechanism
  // says so. The inverse (pool < floor but criterion already met) must NOT be reported.
  const poolBigAllColliding = pool >= floor && dispatchableDisjoint < cap;

  // LANDING-BLOCKED (gap-landing-blocked-invisible-to-dispatch-criteria): the landing VISIBILITY axis
  // next to criterion_met. criterion_met answers "≥cap mutually-disjoint candidates" (dispatchable);
  // detectLandingBlocked answers "can that work actually land?" — develop behind master AND the merge
  // target frozen (AC17 catch-up incomplete). Reported, never gating (AC4: normal landing ⇒ false).
  const landing = detectLandingBlocked(root, {
    develop,
    integration,
    master,
    stalenessMs: landingStalenessMs,
    behindThreshold: landingBehindThreshold,
    now,
  });

  // RETIRED GATE (AC48, 2026-08-13 — tasks/gap-ac48-code-retirement-pool-filter-and-scripts): this
  // block USED to be wrapped in `if (deficit > 0)` — the `pool < floor` bulk-promotion gate — and
  // capped at `deficit` promotions. AC48 CANCELS the gate: the candidate scan ALWAYS runs and EVERY
  // eligible candidate is promoted (合格即晋, 不看 pool 大小), matching SPEC-task-status-flow's target
  // model (outer 修不合格 + 尽力晋). `pool`/`floor`/`deficit` remain as REPORTED signals (report
  // string / judgment-consumer), they no longer gate. Negative control: no eligible candidate ⇒ an
  // empty `promotions` array ⇒ zero writes in applyPromotions.
  const candidates = [];
  const promotions = [];
  const intercepted = [];
  for (const [id, t] of allTasks) {
    if (t.status !== TASK_STATUS.TODO) continue;
    if (isFixture(t) || isParked(t)) continue; // never promotion candidates
    candidates.push(buildCandidate(id, t, root, allTasks, poolParsed, inFlightParsed, expand, childrenByTask, parentRefCount, dependedOnCount, develop, bodyFreshnessOf));
  }
  // AC4: disjointness FIRST (how many pool/in-flight tasks the candidate is pairwise-disjoint
  // from) — the non-negotiable concurrency-safety axis (AC3: priority NEVER overrides it); then
  // the `priority:*` label tiebreaker (p1 > p2 > none, WITHIN an equal-disjointness bucket —
  // gap-priority-has-no-mechanism-reader AC1); then `gap-*` > `DIR-*`; then touches-resolvable
  // before not. Infinity-rank (no priority) minus Infinity-rank is NaN ⇒ falsy ⇒ falls through
  // to the next key; Infinity-rank minus a registered level is ±Infinity ⇒ registered wins.
  candidates.sort(
    (a, b) =>
      b.disjointScore - a.disjointScore ||
      a.priority - b.priority ||
      a.kindOrder - b.kindOrder ||
      (a.touchesResolve === b.touchesResolve ? 0 : a.touchesResolve ? -1 : 1),
  );
  // AC4 (gap-ready-pool-promotion-ignores-retired-mechanism-candidate-check): the FULL
  // retired-mechanism intercept set is mechanically recorded — every candidate that references an
  // ADR-022-deleted script is listed with reason + refs (not only the ones that happen to sort
  // inside the promotion window). A no-promotion is a traceable decision, never a silent skip.
  for (const c of candidates) {
    if (c.retiredMechanism) {
      intercepted.push({ id: c.id, reason: "retired-mechanism", refs: c.retiredRefs });
    }
    // AC1 (gap-ac46-pool-criteria-in-gate): the compound/self-touch gate rejections are recorded in
    // `intercepted` too (with the blocking reason) so a promotion that does NOT happen is a traceable
    // decision, not a silent skip — the same discipline as the retired-mechanism intercept.
    if (c.superseded) intercepted.push({ id: c.id, reason: "superseded" });
    if (c.compound) intercepted.push({ id: c.id, reason: "compound-not-dispatchable" });
    if (!c.selfTouchOk) intercepted.push({ id: c.id, reason: "self-touch-missing-c8" });
    // BODY-FRESHNESS (gap-ready-pool-body-still-read-from-stale-main-checkout): a candidate withheld
    // because its body could not be judged is recorded here too — a withheld promotion must stay a
    // traceable decision. The reason carries the freshness value + its cause, so `stale-suspected`
    // (measured) is never confusable with `unknown` (unmeasurable).
    if (!c.bodyEvaluated) intercepted.push({ id: c.id, reason: `body-not-evaluated (${c.bodyFreshness}: ${c.bodyFreshnessReason})` });
    // EXECUTOR-UNSATISFIABLE AC, UNANNOTATED (gap-executor-unsatisfiable-ac-unannotated-burns-rounds):
    // the blocked promotion is recorded here too, WITH the offending item texts — so「为什么这个 todo
    // 一直不晋升」is answerable from the ledger (点名是哪一条), not a silent stay-in-todo.
    if (c.unsatisfiableUnannotatedAc.hits.length > 0) {
      intercepted.push({ id: c.id, reason: "unsatisfiable-ac-unannotated", hits: c.unsatisfiableUnannotatedAc.hits });
    }
  }
  // BODY-FRESHNESS — the output's OWN word-list entry for the third state (AC2 of
  // gap-ready-pool-body-still-read-from-stale-main-checkout): the candidates whose body dimensions
  // were NOT evaluated, each with the distinct freshness value, its cause, and the evidence (the
  // ledger record + the measured commit gap). Separate from `intercepted` because it is a READING of
  // the read source's freshness, not a defect list — and separate from `promotions`/`candidates`, so
  // a consumer can answer "was anything withheld for staleness this round?" in one read.
  const notEvaluated = candidates
    .filter((c) => !c.bodyEvaluated)
    .map((c) => ({ id: c.id, freshness: c.bodyFreshness, reason: c.bodyFreshnessReason, evidence: c.bodyStaleEvidence }));
  // RETIRED GATE (AC48): the `promotions.length >= deficit` cap is removed — the bulk path now
  // promotes EVERY eligible candidate (合格即晋), not just enough to reach the floor.
  for (const c of candidates) {
    if (!c.eligible) continue;
    promotions.push({
      id: c.id,
      disjointScore: c.disjointScore,
      // PRIORITY TIEBREAKER (gap-priority-has-no-mechanism-reader): the promotion record carries
      // the candidate's priority label (p1/p2, or 0 when none) so a caller can see WHICH tiebreak
      // promoted it — the "P1/P2 from outside the tangent to inside" DoD evidence. 0 = no label.
      priority: Number.isFinite(c.priority) ? c.priority : 0,
      reason:
        `${c.kind}-* candidate · disjoint ${c.disjointScore}/${poolParsed.length + inFlightParsed.length} · ` +
        `deps ${c.depsReady ? (c.supersededDeps?.length ? `ready(retired: ${c.supersededDeps.join(",")})` : "ready") : `NOT-ready(${c.blockingDeps?.join(",") ?? ""})`} · ` +
        `touches ${c.touchesResolve ? "resolve" : "MISSING"} · ` +
        `four-artifacts ${c.fourArtifacts ? "complete" : `INCOMPLETE (${c.missingArtifacts.join(",")})`}` +
        (c.compound ? " · compound-NOT-dispatchable" : "") +
        (c.selfTouchOk ? "" : " · self-touch-MISSING"),
    });
  }

  // AC2 (gap-value-prioritization-has-no-mechanism): the priority query — "当前 todo 里价值最高的
  // N 条 + 理由", a SEPARATE output from the pool-maintenance `promotions` (which keeps its existing
  // disjointness-first / gap>DIR order — AC4). Scans ALL todo candidates (not gated on deficit>0),
  // ranks by the mechanical relevance signal (strategicTrace > unblocks > cost, score below), then
  // gap>DIR as the final tiebreak (AC4 retained), then id for determinism. Only emitted when the
  // `--top N` flag is passed (default output byte-unchanged for existing consumers).
  const top_relevance = [];
  if (topN > 0) {
    const ranked = [];
    for (const [id, t] of allTasks) {
      if (t.status !== TASK_STATUS.TODO) continue;
      if (isFixture(t) || isParked(t)) continue;
      const c = buildCandidate(id, t, root, allTasks, poolParsed, inFlightParsed, expand, childrenByTask, parentRefCount, dependedOnCount, develop, bodyFreshnessOf);
      ranked.push({ id, kind: c.kind, kindOrder: c.kindOrder, relevance: c.relevance, eligible: c.eligible, reason: c.relevance.reason });
    }
    ranked.sort(
      (a, b) =>
        b.relevance.relevanceScore - a.relevance.relevanceScore ||
        a.kindOrder - b.kindOrder ||
        a.id.localeCompare(b.id),
    );
    top_relevance.push(...ranked.slice(0, topN));
  }

  // TARGETED PROMOTION (gap-targeted-promotion-operation-does-not-exist): the outer's stage-goal
  // selection, mechanically validated. NOT gated on `deficit > 0` / `pool < floor` (AC2) — the
  // targeted op is a SEPARATE operation from the bulk refill. Supplemental only: bulk `promotions`
  // and the rest of the output are computed exactly as before (AC3).
  const targeted_promotion = targetedId
    ? { ...buildTargetedPromotion(targetedId, allTasks.get(targetedId), root, allTasks, develop), pool, floor, cap }
    : null;

  // ── ADR-007 per-milestone dark-axis record (gap-adr007-per-milestone-dark-axis-enforcement-gate) ─
  // The ready→done path REFUSES a task whose body records no L_D/L_G reading and carries no explicit
  // `该轴仍暗,理由:<...>` declaration, whenever the workspace declares ADR-007 in its gate config
  // (packages/quay/src/gate/lifecycle.ts runComplete → the `dark-axis` gate). This block names which
  // READY tasks that refusal would hit, so the pool answers "can this one actually land?" at DISPATCH
  // time rather than at the gate — the ADR's per-milestone question asked where it can still change a
  // decision. REPORTED, NOT GATING: the pool's own dispatch rules are untouched (the refusal itself
  // belongs to the lifecycle path and is enforced there); hard rule 3 keeps the three states
  // enumerated rather than folded into one boolean, so "not recorded" is a list, not a flag.
  const darkAxis = { recorded: [], disclaimed: [], missing: [] };
  for (const id of ready) {
    const t = allTasks.get(id);
    const state = classifyDarkAxisRecord(t ? t.body : undefined).state;
    if (state === "RECORDED") darkAxis.recorded.push(id);
    else if (state === "DISCLAIMED") darkAxis.disclaimed.push(id);
    else darkAxis.missing.push(state === "MISSING" ? id : { id, state });
  }

  return {
    pool,
    floor,
    cap,
    floorMult,
    deficit,
    dispatchable_disjoint: dispatchableDisjoint,
    criterion_met: criterionMet,
    pool_big_all_colliding: poolBigAllColliding,
    landing_blocked: landing.landing_blocked,
    landing_blocked_reason: landing.reason,
    // SUITE-BLOCKING (gap-ready-relevance-blind-to-suite-blocking-signal AC2/AC3): the consecutive-
    // red-window signal — which tasks are currently blocking the full suite (blocking_suite=true in
    // ready_relevance / top_relevance), the window count, and the failure files that implicate them.
    // slot-refill consumes `tasks` to rank the suite-blocker first. A SIGNAL, not a gate.
    // gap-streaming-red-cascade-amplifies-failures-array AC3/AC5/AC6: failure_files is the CURRENT
    // red window only (not all history — 239→~12); unattributed_count makes the no-file/derived
    // population visible (never silently dropped). window_active stays true on any active red window
    // (slot-refill cap narrowing reads it) even when nothing is file-attributable.
    suite_blocking: {
      consecutive_red: suiteBlocking.consecutiveRed,
      min_red_window: redWindowMin,
      window_active: suiteBlocking.windowActive,
      failure_files: [...suiteBlocking.failureFiles].sort(),
      unattributed_count: suiteBlocking.unattributedCount,
      tasks: [...suiteBlocking.ids].sort(),
    },
    report: buildReport({ pool, floor, cap, floorMult, dispatchableDisjoint, criterionMet, poolBigAllColliding, deficit, landingBlocked: landing.landing_blocked, landingReason: landing.reason }),
    ready,
    excluded,
    // gap-ready-pool-nyf-split-backlog-vs-contradiction (A9 population split): 甲 = nyf + ac_open 0
    // (work done, only the status flip missing — quantity, threshold ≥floor/2); 乙 = nyf + ac_open>0
    // with an open IMPLEMENTATION box (judged landed but NOT done — criterion misfire, ONE is enough,
    // threshold 1); awaiting_verification = ac_open>0 but EVERY open box is annotated （待外部）
    // (legitimately waiting — the task's entry into the awaiting-verification state, neither 甲 nor
    // 乙). A9 reads these counters + each excluded entry's `ac_open` without re-deriving the count.
    nyf_backlog: nyfBacklogCount,
    nyf_contradiction: nyfContradictionCount,
    awaiting_verification: awaitingVerificationCount,
    candidates,
    promotions,
    intercepted,
    // BODY-FRESHNESS (gap-ready-pool-body-still-read-from-stale-main-checkout): the third state —
    // candidates whose body dimensions were not evaluated because the read source is measurably
    // behind the write face (`stale-suspected`), or because that direction could not be measured
    // (`unknown`). Empty ⇒ every candidate's body was judged from content the write face agrees with
    // (the normal case: negative control).
    not_evaluated: notEvaluated,
    // REVALUATION (AC46 判据3 / AC2 — gap-ac46-pool-criteria-in-gate-plus-revaluation-executor): the
    // ready tasks whose static conditions have decayed, each with grep-able `reasons` + a
    // `destination: "todo"` (the legal ready.back="todo" transition). The revaluation EXECUTOR
    // (`applyRevaluations`) writes the retreats; this detector makes "no silent stay in pool" a
    // mechanically readable fact (判据2: 产出是「修好后晋级」或「明确的阻碍原因 + 去向」).
    revaluation,
    revaluation_count: revaluation.length,
    top_relevance,
    scanned: allTasks.size,
    // C3 reading: the dependency-status prefetch performed by THIS pass — one `cat-file --batch`
    // covers `ids` dependency ids, `present` of which the ref actually carries (0 present ⇒ nothing
    // primed and the per-dependency fallback path is live). ⛔ A zero here is a measurement ("nothing
    // to prefetch" or "the batch failed"), not an absence of the mechanism.
    dep_status_prefetch: depPriming,
    top_relevance: topRelevance,
    ready_relevance: readyRelevance,
    closed_but_live: (closedButLive || []).map((t) => t.id),
    targeted_promotion,
    // ADR-007 per-milestone predicate — see the `darkAxis` block above. 甲/乙-style enumerated
    // populations (recorded / disclaimed / missing), read by the operator before dispatch.
    dark_axis: darkAxis,
    // MISMATCHED WORKTREE NAMES (gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption
    // AC2): worktrees under this workspace's worktree namespace (or on a `task/*` branch) whose name
    // binds to NO real task id. `evaluated:false` = the task store could not be read, so nothing was
    // judged — deliberately NOT the same shape as `evaluated:true, count:0` (checked, all names
    // bind), because an unreadable store reported as a clean bill of health is the hard-rule-3b
    // failure this field exists to prevent.
    mismatched_worktrees: {
      evaluated: mismatchedWorktrees.evaluated,
      count: mismatchedWorktrees.records.length,
      records: mismatchedWorktrees.records,
    },
  };
}

// ── HEARTBEAT MODE (gap-ready-pool-promotion-same-class-as-slot-refill) ────────────────────────────
// The tick doc's step 3.6 ("就绪池 < floor ⇒ 本 tick 补晋") was a FORCED prose step whose actual
// execution depended on the inner's volition — the same root cause as slot-refill-only-triggered-on-
// completion-not-tick-heartbeat (a detector that answers, with nothing mechanical guaranteed to ask
// it). `--apply` closes the loop: promotions non-empty ⇒ the recommended promotions land on disk
// (status todo → ready) as a side effect of the unconditional tick-heartbeat invocation — no volition
// (AC1). RETIRED GATE (AC48): the `pool < floor AND` condition was cancelled — every eligible
// candidate promotes regardless of pool size (合格即晋). The negative control (AC3) is structural:
// an empty `promotions` array (no eligible candidate) ⇒ zero writes.

// ensureDeliveryCriticalLabel 已迁至 task-ops.ts（gap-task-ops-consolidate-driver-frontmatter-writers），
// 本文件 re-export 保持旧 import 面（ready-pool-check.test.mjs 直接 import 它）。单一实现，⛔ 无平行副本。

// ── GOAL-030 ② — the kernel transition gate + the structured event, in ONE place ──────────────────
// The two writers in this file (todo→ready / ready→todo) must not be able to disagree about which
// edges are legal or about what a landed flip leaves behind. Both call `kernelDecideAndPatch()` for
// the judgement+patch and `recordStatusEvent()` for the trace, so there is exactly one decision point
// and exactly one event shape.

/** The `{kind, id}` actor stamped on each event (contract v1 — `kind` is the writer CLASS, `id` the
 *  producing ENTRY POINT), so a reading can tell a tick-heartbeat promotion from a manual
 *  `--revaluate-apply` run WITHOUT parsing a string. This file IS the promotion driver's instrument
 *  (`promotion-driver.ts` shells `ready-pool-check --apply`; the A22 manual path runs the same verb),
 *  so the class is `promotion-driver` on both — never guessed, the class is read off the caller. */
const PROMOTION_EVENT_ACTOR = { kind: "promotion-driver", id: "ready-pool-check --apply" } as const;
const REVALUATION_EVENT_ACTOR = { kind: "promotion-driver", id: "ready-pool-check --revaluate-apply" } as const;
/** Fallback actor for direct (non-CLI) calls of the two exported writers — a test harness or the A22
 *  manual path. `kind: "unknown"` is the honest value: from inside this module a direct call is NOT
 *  distinguishable from a driver-driven one (硬规则 6 — 缺值 = 未查, never a guess). */
const DIRECT_EVENT_ACTOR = { kind: "unknown", id: "ready-pool-check" } as const;

// `revParseHeadOf` (evidence.commit — the sha carrying the status-line change) is imported from
// driver-filters.ts: it was a byte-identical local copy here until
// gap-routine-semantic-dedup-scan-rev-parse-head-identical. ⛔ do not re-declare it.

/**
 * Decide `from → to` with the KERNEL (`decideTransition`) and patch the frontmatter only when the
 * decision allows. Returns, on allow, the patched frontmatter plus the declared edge's `kind` (written
 * into the event); otherwise a refusal carrying the verdict verbatim.
 *
 * ⛔ Nothing is patched on `refuse` / `not-evaluated`, and the two are NOT collapsed: `not-evaluated`
 * ("this string is not a status, I cannot judge it") is a different answer from `refuse` ("a known
 * pair, no walkable edge") — merging them is 硬规则 3b's failure mode.
 *
 * @returns {{ok: true, from: string, to: string, fm: string, kind: string} |
 *           {ok: false, from: string, to: string, verdict: string, transitionReason: string}}
 */
function kernelDecideAndPatch(frontmatterRaw, from, to) {
  const decision = decideTransition(from, to);
  if (decision.verdict !== "allow") {
    return { ok: false, from, to, verdict: decision.verdict, transitionReason: decision.reason };
  }
  const patched = applyKernelStatusPatch(frontmatterRaw, to, from);
  if (!patched.ok) {
    // The kernel judged the EDGE walkable but the file has no `status:` line to patch — a malformed
    // task, not a transition refusal. Surface it as a `refuse` with its own cause, never as a write.
    return { ok: false, from, to, verdict: "refuse", transitionReason: `patch-failed: ${patched.reason}` };
  }
  return { ok: true, from, to, fm: patched.fm, kind: decision.edge.kind };
}

/**
 * Append ONE structured v1 transition event for a flip that has ALREADY landed on disk (called after
 * the write, never before — 硬规则 7). The kernel writer is fail-open-but-visible: it returns
 * `{ok:false, reason}` rather than throwing (and counts + logs the failure). That failure is turned
 * into a returned reason so the caller can surface it on its own record (⛔ never swallowed —
 * 硬规则 3b: an unwritten event must not look like a written one). Returns `undefined` on success, so
 * the success record shape is unchanged.
 *
 * `evidence` carries the two checkable readings of the write: the commit sha that carries the
 * status-line change (null when no commit landed, with the reason) and the git blob hash of the exact
 * content written.
 */
function recordStatusEvent(root, id, from, to, kind, actor, evidence) {
  const res = appendTaskStatusEvent(root, { taskId: id, from, to, kind, actor, evidence });
  return res.ok ? undefined : res.reason;
}

/** Patch ONE task file's frontmatter `status` line. Only rewrites when the current status is `todo`
 *  (a concurrently-flipped task is left alone — no clobbering a `ready`/`done` written by another
 *  writer). Returns { id, ok, from, to, reason, deliveryCritical }.
 *  @param {string} root  repo root (tasks/<id>.md lives here)
 *  @param {string} id    task id
 *  @param {string} newStatus  target status (ready)
 *  @param {object} [opts]  { ensureDeliveryCritical: boolean, actor: {kind,id}, commit: () => boolean } — AC1
 *      (gap-delivery-critical-label-at-promote-not-after-dispatch): when the promote gate has
 *      DETERMINED this candidate is delivery-critical, the label is written into the frontmatter AT
 *      PROMOTE TIME (标签与 ready 同现) so the dispatch sort key can act on it in the NEXT selection.
 *      GOAL-030 ②: `actor` is stamped on the structured transition event (defaults to
 *      DIRECT_EVENT_ACTOR for non-CLI callers). A refused/not-evaluated edge returns
 *      `{ok:false, verdict, transitionReason}` and writes NOTHING.
 *      gap-task-status-events-contract-v1: `commit` (optional) is invoked BETWEEN the status write
 *      and the event append, so the event's `evidence.commit` is the sha the flip actually landed in
 *      — the ordering the v1 contract requires (the event traces the write AND its commit; an event
 *      appended before the commit can only say "no commit", which is exactly the gap the task fixes).
 */
export function setTaskStatus(root, id, newStatus, opts = {}) {
  const file = path.join(root, "tasks", `${id}.md`);
  if (!fs.existsSync(file)) return { id, ok: false, reason: "missing" };
  const raw = fs.readFileSync(file, "utf8");
  // gap-task-ops-consolidate-driver-frontmatter-writers：frontmatter 读/写经 task-ops.ts（splitTaskFile /
  // statusFromFrontmatter / patchStatusField，单一 parser，⛔ 不再手搓 fence 切分 + status/labels 行正则）。
  const split = splitTaskFile(raw);
  if (!split) return { id, ok: false, reason: "no-frontmatter" };
  // 判「当前是否 todo」读 develop ref（canonical），⛔ 读工作树盘上 status——上一轮 commitTaskStatus
  // 提交失败会残留【未提交的 ready】，把后续轮毒化成 not-todo 永不重提交（develop 永远 todo；
  // gap-promotion-uncommitted-flip-poisons-settaskstatus，硬规则 4b 代理量）。develop 不可用
  // （非 git root / 任务尚未入 develop）退回盘上（既有行为）。develop 仍 todo 而盘上残留 ready 时，
  // 下面的 patch 是 no-op（盘上无 `todo` 可替换），写回即把残留 ready 重新提交 → develop 收敛。
  const developStatus = readTaskStatusAtRef(root, "develop", id);
  const currentIsTodo = developStatus !== null
    ? developStatus === TASK_STATUS.TODO
    : statusFromFrontmatter(split.frontmatterRaw) === TASK_STATUS.TODO;
  if (!currentIsTodo) return { id, ok: false, reason: "not-todo" };
  // GOAL-030 ②: the kernel transition decision is the gate in FRONT of every byte this file writes.
  // `refuse` / `not-evaluated` ⇒ nothing is patched; the verdict travels back to applyPromotions,
  // which records it in `transition_refusals` (⛔ not a silent skip).
  const decided = kernelDecideAndPatch(split.frontmatterRaw, TASK_STATUS.TODO, newStatus);
  if (decided.ok === false) return { id, ok: false, ...decided };
  let fm = decided.fm;
  let deliveryCritical = opts.ensureDeliveryCritical === true;
  if (deliveryCritical) {
    const ensured = ensureDeliveryCriticalLabel(fm);
    fm = ensured.fm;
    deliveryCritical = ensured.deliveryCritical;
  }
  const written = `${split.open}${fm}${split.close}${split.body}`;
  fs.writeFileSync(file, written);
  // The COMMIT (when the caller has one) happens between the write and the event: the event's
  // `evidence.commit` must name the commit that carries this status line, not "whatever HEAD was
  // before it". Contract v1's ordering (task body Plan §2).
  const committed = typeof opts.commit === "function" ? opts.commit() === true : false;
  const commit = committed ? revParseHeadOf(root) : null;
  // 合批模式（gap-develop-bookkeeping-churn-inflates-fan-in-base-advances）：调用方把 N 个状态写入
  // 先全部落盘、再一条 commit、再补事件 ⇒ 本函数只把「事件该带着什么」交回去，⛔ 不写事件。
  // 硬规则 7 的次序仍成立：事件仍由调用方在【commit 之后】写，`evidence.commit` 仍是那条真提交。
  if (opts.deferEvent === true) {
    return {
      id, ok: true, from: TASK_STATUS.TODO, to: newStatus, deliveryCritical, committed: false,
      pendingEvent: {
        id, from: decided.from, to: decided.to, kind: decided.kind,
        actor: opts.actor || DIRECT_EVENT_ACTOR, statusBlobSha: gitBlobSha(written),
      },
    };
  }
  // Event AFTER the write (硬规则 7): the file is the product, the event its trace.
  const eventError = recordStatusEvent(root, id, decided.from, decided.to, decided.kind, opts.actor || DIRECT_EVENT_ACTOR, {
    commit,
    statusBlobSha: gitBlobSha(written),
    ...(commit === null
      ? { commitAbsentReason: committed ? "git rev-parse HEAD returned no sha" : "no commit performed by this writer path" }
      : {}),
  });
  return {
    id, ok: true, from: TASK_STATUS.TODO, to: newStatus, deliveryCritical, committed,
    ...(eventError ? { eventError } : {}),
  };
}

/** COMMIT-AFTER-WRITE (gap-apply-promotions-commit-status-writes): a todo→ready status write must be
 *  committed to git IMMEDIATELY — `applyPromotions` is the SINGLE write point shared by the A22 manual
 *  path and the promotion-driver auto path, and a status write left uncommitted makes the main checkout
 *  dirty (`git status --porcelain` non-empty) ⇒ fan-in-ff-merge.sh treats it as a dirty tree and exits 2
 *  BEFORE the bypass check runs, blocking EVERY fan-in (3× observed; memory
 *  uncommitted-promotion-blocks-fan-in-clean-tree). Hard rule 11: add and commit happen back-to-back with
 *  no wait; the commit is pathspec-limited to the single task file (⛔ never a bare `git commit`, which
 *  would sweep whatever another layer staged into the SHARED index — memory
 *  git-commit-no-pathspec-commits-shared-index). `--no-verify` skips the pre-commit hook: a mechanical
 *  status flip is content-neutral (the hook's doc-class + Touches checks guard authored CONTENT, and
 *  shelling `scripts/test.sh --static-checks-doc` per promotion is slow and could fail on a doc change
 *  another layer left in-flight). Returns true when the commit landed.
 *  ⛔ 单一真相源：git add/commit 复用 task-ops.ts 的 commitTaskFile 族（gap-task-ops-consolidate-
 *  driver-frontmatter-writers 收敛；gap-mark-needs-human-commit-after-write 修过的缺陷不再复发），
 *  本函数只剩「组装 message + 落 committed」。
 *  @param {string} root  repo root (tasks/<id>.md lives here)
 *  @param {string} id    task id
 *  @param {string} from  old status (todo)
 *  @param {string} to    new status (ready)
 */
function commitTaskStatus(root, id, from, to) {
  const rel = path.join("tasks", `${id}.md`);
  // FIRST-REGISTRATION JUDGMENT (gap-promotion-commit-message-misleading-on-first-track)：目标文件此前
  // 从未提交（本次提交是其 git 诞生提交，谈不上 todo→ready「翻转」）⇒ 如实标「首次登记」，不得沿用
  // 暗示翻转发生过的「机械晋升」措辞。已有提交历史 ⇒ 真实翻转，沿用原有文案。
  const message = hasPriorCommit(root, rel)
    ? `tasks: ${id} ${from}→${to}（promotion-driver 机械晋升）`
    : `tasks: ${id} 首次登记（status=${to}，promotion-driver 机械落盘）`;
  const committed = commitTaskFile(root, rel, message);
  return committed;
}

// ── 晋升节流（gap-develop-bookkeeping-churn-inflates-fan-in-base-advances Plan §3 / AC4）────────────
// WHY：每次 `todo→ready` 都是一条到 develop 的簿记提交，而 develop 每前进一次就让在飞 fan-in 的
// candidate base 作废。一次把 7 个候选全翻 ready ⇒ 7 条 base 前进，而当时 suite 槽只有 S=1、
// 在飞已经 5 个——多出来的晋升既不能更快开跑，只是多推了 7 次 base。⇒ 本轮晋升数由【当前可用
// suite 槽】这个读数量出：占满就 `deferred`，并【点名】被推迟的任务（⛔ 不静默、⛔ 不一起翻）。

/** 当前可用 suite 槽读数。三态：`evaluated:false` = 读不出（非 git root / 探测抛错）；
 *  ⛔ 读不出不得与「槽为 0」或「槽充足」同形（硬规则 3b/6）。 */
export function availableSuiteSlots(root): { evaluated: boolean; slots: number | null; held: number | null; available: number | null } {
  try {
    const base = suiteLockBase(root);
    const slots = suiteLockSlotCount(base);
    const held = countHeldSuiteLocks(root);
    return { evaluated: true, slots, held, available: Math.max(0, slots - held) };
  } catch {
    return { evaluated: false, slots: null, held: null, available: null };
  }
}

/** 按可用槽给本轮的合格候选分两桶：`promote`（本次真翻）+ `deferred`（本轮不翻，带【可读原因】）。
 *  纯函数，判据可取假：可用槽为 0 ⇒ promote 必为空、deferred 必含全部候选。
 *  ⛔ 不设「每轮至少晋一个」的下界：那是一个结构上恒为真的豁免，会把 AC4 的负控制变成恒假。 */
export function throttlePromotionsBySuiteSlots(promotions, reading): { promote: any[]; deferred: Array<{ id: string; reason: string }> } {
  const list = Array.isArray(promotions) ? promotions : [];
  if (reading?.evaluated !== true || typeof reading.available !== "number") {
    // 读不出槽 ⇒ 无法证明「有位置」，退化为最保守的一档：全部 deferred，原因点明未评估。
    return { promote: [], deferred: list.map((p) => ({ id: String(p && p.id ? p.id : p), reason: "suite-slot-not-evaluated" })) };
  }
  if (reading.available <= 0) {
    return { promote: [], deferred: list.map((p) => ({ id: String(p && p.id ? p.id : p), reason: `no-suite-slot（S=${reading.slots} held=${reading.held}）` })) };
  }
  return {
    promote: list.slice(0, reading.available),
    deferred: list.slice(reading.available).map((p) => ({
      id: String(p && p.id ? p.id : p),
      reason: `suite-slots-full（available=${reading.available} S=${reading.slots} held=${reading.held}）`,
    })),
  };
}

/** 一轮晋升的【一条】合批提交：N 个已写盘的任务文件合成一条 commit（同轮次），文案点名 id 清单。
 *  单条时沿用逐条文案（逐字保持既有可读证据）。返回 {committed, files}——空批 = false/files:[]。 */
function commitTaskStatusBatch(root, ids: string[], from: string, to: string) {
  if (ids.length === 0) return { committed: false, files: [] };
  if (ids.length === 1) {
    return { committed: commitTaskStatus(root, ids[0], from, to), files: [path.join("tasks", `${ids[0]}.md`)] };
  }
  const rels = ids.map((id) => path.join("tasks", `${id}.md`));
  const message = `tasks: 簿记合批 ${ids.length} 个任务，todo→ready（promotion-driver 机械晋升）（${ids.join(" · ")}）`;
  return { committed: commitTaskFiles(root, rels, message), files: rels };
}

/**
 * The `touches-overbroad` judgement for ONE task body (task gap-touches-judgement-codes-author-surface,
 * Plan §1/§3). Returns `[]` when the task has no `## Touches` (NOT-EVALUATED — 硬规则 3b: "no
 * declaration" never shares a shape with "judged clean"), and `[{code, what}]` when at least one
 * declared entry is too broad to constrain writes.
 *
 * ⛔ NOT a second implementation: the predicate is `isOverbroadDeclaration` (the ONE semantic judge —
 * wildcard reachable with fewer than two CONCRETE leading path segments), and the entry list is
 * `parseTouchEntries` from the ONE Touches parser, fed from `extractTouchesSection` — exactly the
 * pipeline `task-schema-check` already uses to emit this same code. ⛔ The `dir/` → `dir/**`
 * shaping `parseTouches` applies is deliberately NOT used here: that reading belongs to the
 * overlap expander, and borrowing it would make the promotion gate reject declarations the
 * schema checker calls well-formed (two surfaces disagreeing about one task).
 */
export function checkTouchesNotOverbroad(body) {
  const { hasSection, section } = extractTouchesSection(body);
  if (!hasSection) return [];
  const overbroad = parseTouchEntries(section).filter((g) => isOverbroadDeclaration(g));
  if (overbroad.length === 0) return [];
  return [{
    code: TOUCHES_JUDGEMENT_CODE_OVERBROAD,
    what:
      `## Touches 含过宽 glob 声明（判据 x3-1，${TOUCHES_JUDGEMENT_CODE_OVERBROAD}）：` +
      `${overbroad.map((g) => `\`${g}\``).join(" · ")} — 通配符前需 ≥2 段具体路径，或写精确路径` +
      `（例：\`src/*\` ⇒ 枚举具体文件，或锚定到 ≥2 段深：\`packages/quay/**\`）；` +
      `过宽声明在在飞期间对任何 stray write 都不构成约束`,
  }];
}

/** HEARTBEAT MODE entry: run the same analysis as `analyzeTasks` (all options pass through) and —
 *  when promotions non-empty — land the recommended promotions on disk. Returns the full analyzeTasks
 *  result plus `should_apply` (the AC1 condition) and `applied_promotions` (the per-candidate
 *  setTaskStatus outcome). Purely additive: the default (non-`--apply`) output is byte-unchanged for
 *  existing consumers.
 *
 *  RETIRED GATE (AC48, 2026-08-13): `should_apply` used to require `deficit > 0` (pool < floor). That
 *  condition is CANCELLED — every eligible candidate promotes regardless of pool size (合格即晋, 不看
 *  pool 大小). The negative control is now purely structural: an empty `promotions` array (no eligible
 *  candidate) ⇒ `should_apply` false ⇒ zero writes.
 *
 *  AC1 (gap-delivery-critical-label-at-promote-not-after-dispatch): the delivery-critical label is
 *  DETERMINED AT PROMOTE — each promoted candidate's deliveryCritical status comes from its own
 *  frontmatter labels (the SAME single source the dispatch sort reads via parseCandidate), and the
 *  label is written together with the ready status ("标签与 ready 同现"). Each applied record carries
 *  the determination (`deliveryCritical: true`) so "a delivery-critical task entered the ready pool
 *  with its label in place" is mechanically checkable — the dispatch-time axis is guaranteed in place
 *  for the NEXT selection, instead of being applied (too late) after dispatch. */
export function applyPromotions(opts) {
  const readStatsAtEntry = taskStatusAtRefStats();
  const result = analyzeTasks(opts);
  const shouldApply = result.promotions.length > 0;
  const applied = [];
  // GOAL-030 ②: every candidate the kernel REFUSED to flip (or could not judge) is listed here —
  // `{id, from, to, verdict, reason}`. A refusal is a visible outcome, never an absent one (硬规则 3b).
  const transitionRefusals = [];
  // 节流读数与合批结果在 if 之外声明：两者都要进返回值（AC4 的 deferred 清单 / 本轮的合批提交面）。
  let slotReading = null;
  let deferred = [];
  let batchCommitted = false;
  let batchFiles = [];
  if (shouldApply) {
    const candidateById = new Map(result.candidates.map((c) => [c.id, c]));
    // MULTI-PATH TOUCHES GUARD (gap-promotion-driver-commit-bypasses-precommit-touches-guard): the
    // promotion commit runs `git commit --no-verify`, so the pre-commit hook's Touches detector never
    // fires here (production: e7be44a0 landed a `serve-handlers.ts + serve.ts` multi-path bullet).
    // Re-run the SAME judgment BEFORE writing anything — a multi-path candidate is NOT promoted
    // (stays todo, tree stays clean, block reason surfaces on the applied record).
    //
    // OVERBROAD TOUCHES GUARD (task gap-touches-judgement-codes-author-surface, Plan §3): the SAME
    // shape judgement, applied to the OTHER named judgement code. `touches-overbroad` used to live
    // only in `task-schema-check` / `prepare-admission-check`, neither of which runs on the
    // promotion write boundary — a `src/*` declaration could therefore enter the ready pool and be
    // dispatched with a Touches that constrains nothing. The predicate is REUSED
    // (`isOverbroadDeclaration`), never re-implemented; the entry list is the SAME bullet parse
    // `task-schema-check` uses (`parseTouchEntries`, no `**`-append) so the two surfaces cannot
    // disagree about the same task.
    const { baseline } = readOneEntryBaseline(opts.root);
    // ── SUITE 槽节流（Plan §3 / AC4）────────────────────────────────────────────────────────────
    // `opts.suiteSlotThrottle === true` 才启用：A22 手工路径与既有单测（直接调本函数、无 suite 锁
    // 载体）保持逐条晋升的原语义；生产 argv（promotion-driver 的 defaultPromotionCheckArgv）显式打开。
    const slotReadingLocal = opts.suiteSlotThrottle === true ? availableSuiteSlots(opts.root) : null;
    slotReading = slotReadingLocal;
    const throttle = slotReadingLocal
      ? throttlePromotionsBySuiteSlots(result.promotions, slotReadingLocal)
      : { promote: result.promotions, deferred: [] };
    const deferredLocal = throttle.deferred;
    deferred = deferredLocal;
    // 按候选原顺序占位，最后按序过滤 ⇒ 合批不改变 `applied_promotions` 的顺序语义。
    const slots: any[] = [];
    const writtenIds: string[] = [];
    const pendingEvents: Array<{ out: any; deliveryCritical: boolean }> = [];
    for (let idx = 0; idx < throttle.promote.length; idx += 1) {
      const p = throttle.promote[idx];
      const cand = candidateById.get(p.id);
      const deliveryCritical = !!(cand && cand.deliveryCritical);
      const rel = path.join("tasks", `${p.id}.md`);
      const file = path.join(opts.root, rel);
      const body = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
      const overbroadBlock = checkTouchesNotOverbroad(body);
      if (overbroadBlock.length > 0) {
        slots[idx] = {
          id: p.id, ok: false, from: TASK_STATUS.TODO, to: null, deliveryCritical, committed: false,
          reason: TOUCHES_JUDGEMENT_CODE_OVERBROAD,
          detail: overbroadBlock.map((v) => v.what).join(" · "),
        };
        continue;
      }
      const touchesBlock = checkTaskOneEntryOnePath(body, rel, baseline);
      if (touchesBlock.length > 0) {
        slots[idx] = {
          id: p.id, ok: false, from: TASK_STATUS.TODO, to: null, deliveryCritical, committed: false,
          reason: TOUCHES_JUDGEMENT_CODE_MULTI_PATH,
          detail: touchesBlock.map((v) => v.what).join(" · "),
        };
        continue;
      }
      // ① 写盘（立即）+ 事件延后：本轮所有合格候选先全部落盘，② 再合成【一条】commit，
      // ③ 最后补事件——事件仍写在 commit 之后（硬规则 7），`evidence.commit` 仍是承载这次翻转的
      // 那条提交（gap-task-status-events-contract-v1 的次序不变，只是从「每条一个 commit」变成
      // 「每轮一个 commit」——gap-develop-bookkeeping-churn-inflates-fan-in-base-advances）。
      const out = setTaskStatus(opts.root, p.id, TASK_STATUS.READY, {
        ensureDeliveryCritical: deliveryCritical,
        actor: PROMOTION_EVENT_ACTOR,
        deferEvent: true,
      });
      // GOAL-030 ②: a kernel refusal (or a not-evaluated pair) never wrote a byte — record it
      // explicitly alongside the applied record, which still carries the ok:false outcome.
      if (out.verdict) transitionRefusals.push({ id: p.id, from: out.from, to: out.to, verdict: out.verdict, reason: out.transitionReason });
      if (out.ok) {
        writtenIds.push(p.id);
        pendingEvents.push({ out, deliveryCritical });
      } else {
        // A refused / not-evaluated outcome wrote nothing ⇒ `committed` is false, keeping the applied
        // record's shape byte-identical to the pre-v1 contract for every consumer.
        slots[idx] = { ...out, deliveryCritical, committed: false };
      }
    }
    // ② 一条合批 commit（单条时沿用逐条文案，逐字保持既有可读证据）。
    const batch = commitTaskStatusBatch(opts.root, writtenIds, TASK_STATUS.TODO, TASK_STATUS.READY);
    batchCommitted = batch.committed;
    batchFiles = batch.files;
    const batchCommit = batch.committed ? revParseHeadOf(opts.root) : null;
    // ③ 事件（写在 commit 之后）。
    for (const { out, deliveryCritical } of pendingEvents) {
      const ev = out.pendingEvent;
      const eventError = recordStatusEvent(opts.root, ev.id, ev.from, ev.to, ev.kind, ev.actor, {
        commit: batchCommit,
        statusBlobSha: ev.statusBlobSha,
        ...(batchCommit === null
          ? { commitAbsentReason: batch.committed ? "git rev-parse HEAD returned no sha" : "no commit performed by this writer path" }
          : {}),
      });
      const idx = throttle.promote.findIndex((q) => q.id === out.id);
      slots[idx] = {
        id: out.id, ok: true, from: out.from, to: out.to, deliveryCritical, committed: batch.committed,
        ...(eventError ? { eventError } : {}),
      };
    }
    for (const s of slots) if (s !== undefined) applied.push(s);
  }
  // 分歧检测双向同步（gap-sync-trigger-divergence-detection-bidirectional）：每轮无条件触发——读两 ref
  // （author ↔ develop）不同即双向同步，⛔ 不依赖 shouldApply/翻转落地（池空无翻转也要同步，
  // 缺口 2026-08-31 主检出落后 10 提交）。syncDocDevelopBidirectional 内部按分歧门控，无分歧/非 git
  // no-op。
  //
  // ── C1 (gap-ready-pool-apply-zero-promotion-fixed-overhead): ZERO-PROMOTION SHORT-CIRCUIT ─────────
  // THE MEASURED COST: with `applied_promotions=0` the run still entered the doc→develop half. When
  // the doc branch carries NO commit develop lacks, that half has nothing to propagate — yet
  // `ffPushToDevelop` (`git push . <doc>:develop`) is REJECTED (develop is ahead ⇒ non-fast-forward),
  // which escalates to `semanticSyncDocToDevelop` → `collectStatusAlignments` → two `git show` per
  // task file (7,169 spawns / 2.4 s of the 2.55 s total on the 3,582-task store).
  //
  // The decision is made from TWO readings, never from "we did not write anything" (which is an
  // inference, not a measurement):
  //   ① `applied_promotions` is empty — no status write happened, so no new commit on this side;
  //   ② `git rev-list --count develop..<docBranch>` is 0 — the doc branch has nothing develop lacks.
  // ② unreadable (null: non-git root / ref absent) ⇒ ⛔ NOT short-circuited — "could not measure" is
  // not "nothing to propagate" (硬规则 3b/6). The develop→doc half still runs: it is the 2026-08-31
  // divergence-fix and this task does not narrow it.
  const syncReading = computeSyncShortCircuit(opts.root, applied.length);
  const bidirectional = syncDocDevelopBidirectional(opts.root, undefined, { skipDocToDevelop: syncReading.short_circuited });
  const readStatsAtExit = taskStatusAtRefStats();
  return {
    ...result, should_apply: shouldApply, applied_promotions: applied, transition_refusals: transitionRefusals,
    // AC4 的生产可读面：本轮因【可用 suite 槽不足】被推迟的候选 + 具名原因。⛔ 空数组 = 没有推迟项
    // （「没启用节流」由 suite_slots=null 区分，见上——两者不同形，硬规则 3b）。
    deferred_promotions: deferred,
    suite_slots: slotReading,
    // 本轮合批提交面：「一条还是 N 条」这个量是 AC2 的机制读数（files 是本次 commit 携带的任务文件）。
    promotion_commit: { committed: batchCommitted, files: batchFiles },
    // ── the C1 reading (three-state, ⛔ never folded into one boolean) ──────────────────────────────
    // `rev_list_count: null` = the range could not be measured; `short_circuited: false` then. The
    // negative control (doc branch ahead ⇒ count > 0 ⇒ short_circuited false) is what proves the
    // short-circuit is a measurement rather than a constant.
    sync: { ...syncReading, bidirectional },
    // ── the C2/C3 reading: status reads at a ref, and how many of them cost a git spawn ────────────
    // Delta over THIS run (a resident process calling applyPromotions repeatedly must not report the
    // previous run's counters).
    git_read_stats: diffTaskStatusStats(readStatsAtEntry, readStatsAtExit),
  };
}

/** `git rev-list --count develop..<docBranch>` + the applied-promotion count → the C1 decision, with
 *  its inputs kept verbatim (a bare boolean would make "measured zero" and "could not measure"
 *  indistinguishable — 硬规则 3b). */
export function computeSyncShortCircuit(root, appliedPromotions, docBranch = resolveDocBranch(root)) {
  const count = docBranch === null ? null : readGitRevCount(root, `develop..${docBranch}`);
  return {
    doc_branch: docBranch,
    applied_promotions: appliedPromotions,
    rev_list_count: count,
    short_circuited: appliedPromotions === 0 && count === 0,
  };
}

/** Per-run delta of the task-schema status-reader counters. */
function diffTaskStatusStats(before, after) {
  const out = {};
  for (const key of Object.keys(after)) out[key] = after[key] - (before[key] ?? 0);
  return out;
}

/** REVALUATION WRITE (AC46 判据3 / AC2 — gap-ac46-pool-criteria-in-gate-plus-revaluation-executor):
 *  write `status: ready → todo` (the legal `ready.back="todo"` transition, lifecycle.ts TRANSITIONS —
 *  the missing EXECUTOR the task body names) for a ready task whose static conditions have decayed.
 *  Appends a `## Revaluation` record to the task body — the grep-able 阻碍原因 + 去向 (判据2's
 *  product: `grep -n "## Revaluation" tasks/<id>.md` + the reason line), so the retreat is an audit
 *  surface, never a silent status flip. Returns { id, ok, from, to, reasons, record }. A task already
 *  at/after todo (or missing) fails closed with reason, never overwrites.
 *  @param {object} [opts] { actor: {kind,id}, commit: () => boolean } — both GOAL-030 ② fields: the
 *      `actor` stamped on the structured transition event, defaulting to DIRECT_EVENT_ACTOR for
 *      non-CLI callers; and (gap-task-status-events-contract-v1) the optional COMMIT callback, run
 *      between the status write and the event append exactly as in `setTaskStatus`. */
export function retreatReadyToTodo(root, id, reasons = [], opts = {}) {
  const file = path.join(root, "tasks", `${id}.md`);
  if (!fs.existsSync(file)) return { id, ok: false, reason: "missing" };
  const raw = fs.readFileSync(file, "utf8");
  // gap-task-ops-consolidate-driver-frontmatter-writers：frontmatter 读/写经 task-ops.ts（单一 parser，
  // ⛔ 不再手搓 fence 切分 + status 行正则）。
  const split = splitTaskFile(raw);
  if (!split) return { id, ok: false, reason: "no-frontmatter" };
  if (statusFromFrontmatter(split.frontmatterRaw) !== TASK_STATUS.READY) return { id, ok: false, reason: "not-ready" };
  // GOAL-030 ②: same kernel gate as the promote edge — ready→todo is judged against LIFECYCLE_EDGES,
  // not assumed. A refusal writes nothing and travels back to applyRevaluations.
  const decided = kernelDecideAndPatch(split.frontmatterRaw, TASK_STATUS.READY, TASK_STATUS.TODO);
  if (decided.ok === false) return { id, ok: false, ...decided };
  const record =
    `\n## Revaluation\n\n**执行 ${new Date().toISOString()} — 静态条件变质，ready.back="todo"**\n\n` +
    `- 去向：ready → todo\n- 阻碍原因：${reasons.join(", ")}\n`;
  const written = `${split.open}${decided.fm}${split.close}${split.body}${record}`;
  fs.writeFileSync(file, written);
  // Same write→commit→event ordering as setTaskStatus (contract v1). ⛔ The commit stays OPTIONAL
  // here: applyRevaluations is the only live caller and does not commit today, so the pre-existing
  // behaviour is preserved and the event records `commit:null` WITH its reason rather than inventing
  // a sha (the retreat's divergence is the caller's to resolve, not this writer's to hide).
  const committed = typeof opts.commit === "function" ? opts.commit() === true : false;
  const commit = committed ? revParseHeadOf(root) : null;
  const eventError = recordStatusEvent(root, id, decided.from, decided.to, decided.kind, opts.actor || DIRECT_EVENT_ACTOR, {
    commit,
    statusBlobSha: gitBlobSha(written),
    ...(commit === null
      ? { commitAbsentReason: committed ? "git rev-parse HEAD returned no sha" : "no commit performed by this writer path" }
      : {}),
  });
  return {
    id, ok: true, from: TASK_STATUS.READY, to: TASK_STATUS.TODO, reasons, record, committed,
    ...(eventError ? { eventError } : {}),
  };
}

/** REVALUATION EXECUTOR (AC46 判据3 / AC2 — gap-ac46-pool-criteria-in-gate-plus-revaluation-executor):
 *  the `ready.back="todo"` automatic caller. Runs the same analysis as `analyzeTasks` (whose output
 *  now ALWAYS carries the `revaluation` detector — the ready tasks whose static conditions decayed)
 *  and, when `revaluation` is non-empty, WRITES the retreats (status ready → todo + a `## Revaluation`
 *  body record per task). Returns the full analyzeTasks result plus `should_revaluate` and
 *  `applied_revaluations`. Purely additive: the detector output is identical to analyzeTasks; the
 *  write only happens under this executor. The 署名退出条件 (task body DoD): this is a TRANSITIONAL
 *  facility — once per-task full-suite verification becomes the default certification (inner flips
 *  done in its own tree), this executor retires (the revaluation detector stays as a report). */
export function applyRevaluations(opts) {
  const result = analyzeTasks(opts);
  const applied = [];
  // GOAL-030 ②: kernel refusals on the retreat edge, same contract as applyPromotions' array.
  const transitionRefusals = [];
  if (result.revaluation.length > 0) {
    for (const r of result.revaluation) {
      const out = retreatReadyToTodo(opts.root, r.id, r.reasons, { actor: REVALUATION_EVENT_ACTOR });
      if (out.verdict) transitionRefusals.push({ id: r.id, from: out.from, to: out.to, verdict: out.verdict, reason: out.transitionReason });
      applied.push(out);
    }
  }
  return { ...result, should_revaluate: result.revaluation.length > 0, applied_revaluations: applied, transition_refusals: transitionRefusals };
}

function main(argv) {
  let root = null;
  let apply = false;
  // ── 晋升节流开关（gap-develop-bookkeeping-churn-inflates-fan-in-base-advances Plan §3）──
  // 单机 promotion-driver argv 显式打开；⛔ 不是默认值——A22 手工 `quay promote` 与既有单测
  // （无 suite 锁载体的 hermetic root）保持逐条晋升的原语义，避免把「没有锁文件」读成「槽为 0」。
  let suiteSlotThrottle = false;
  let revaluateApply = false; // REVALUATION EXECUTOR (AC46 判据3/AC2): --revaluate-apply
  let cap = CONCURRENCY_CAP_DEFAULT;
  let floorMult = POOL_FLOOR_MULT_DEFAULT;
  let floorCap = undefined; // gap-ready-pool-floor-tied-to-volatile-cap: when set, floor = max(cap, floorCap)×mult (never drops under load)
  let inFlightIds = [];
  let closedButLiveIds = [];
  let topN = 0;
  let targetedId = null;
  let develop = "develop";
  let integration = "integration";
  let master = "master";
  let landingStalenessMs = LANDING_STALENESS_MS_DEFAULT;
  let landingBehindThreshold = LANDING_BEHIND_THRESHOLD_DEFAULT;
  let redWindowMin = RED_WINDOW_MIN_DEFAULT;
  // AC-995 parity checker (gap-goal-ready-pool-parity-requires-all-eight-keys): validate a standalone
  // parity fixture and exit 0 iff the exact eight decision keys were compared. Not part of the
  // promotion/detector path — a caller that never passes the flag is byte-identically unchanged.
  let parityFixturePath = null;
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    helpExit(`usage: node --experimental-strip-types plugin/scripts/ready-pool-check.ts [--root <repo>] [--cap <n>] [--floor-mult <n>] [--floor-cap <n>] [--in-flight <ids>] [--closed-but-live <ids>] [--top <n>] [--targeted <id>] [--develop <ref>] [--integration <ref>] [--master <ref>] [--landing-staleness-ms <n>] [--landing-behind-threshold <n>] [--red-window-min <n>] [--apply] [--revaluate-apply] [--suite-slot-throttle] [--parity-check <fixture>] [--json]`);
  }
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--root") root = args[++i];
    else if (args[i] === "--json") { /* output is always JSON — accepted for Contract parity */ }
    else if (args[i] === "--apply") { apply = true; } // heartbeat mode: land the promotions on disk
    else if (args[i] === "--revaluate-apply") { revaluateApply = true; } // REVALUATION EXECUTOR (AC46 判据3/AC2): write ready→todo for decayed ready tasks
    else if (args[i] === "--cap") cap = Number(args[++i]);
    else if (args[i] === "--floor-mult") floorMult = Number(args[++i]);
    else if (args[i] === "--floor-cap") floorCap = Number(args[++i]); // gap-ready-pool-floor-tied-to-volatile-cap: window-max cap for the floor
    else if (args[i] === "--top") topN = Number(args[++i]); // value-prioritization query: top-N todos by relevance
    else if (args[i] === "--targeted") targetedId = String(args[++i] || "").trim() || null; // targeted-promotion query
    else if (args[i] === "--develop") develop = String(args[++i] || "develop");
    else if (args[i] === "--integration") integration = String(args[++i] || "integration");
    else if (args[i] === "--master") master = String(args[++i] || "master");
    else if (args[i] === "--landing-staleness-ms") landingStalenessMs = Number(args[++i]);
    else if (args[i] === "--landing-behind-threshold") landingBehindThreshold = Number(args[++i]);
    else if (args[i] === "--red-window-min") redWindowMin = Number(args[++i]); // suite-blocking consecutive-red threshold (default 3)
    else if (args[i] === "--in-flight") {
      inFlightIds = String(args[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    } else if (args[i] === "--closed-but-live") {
      closedButLiveIds = String(args[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    } else if (args[i] === "--suite-slot-throttle") {
      suiteSlotThrottle = true;
    } else if (args[i] === "--parity-check") {
      parityFixturePath = String(args[++i] || "");
      if (!parityFixturePath) { console.error("ready-pool-check: --parity-check needs a fixture path"); process.exit(2); }
    } else if (args[i] === "--promote") {
      // gap-ready-pool-unknown-flag-fail-open AC3: `--promote` is NOT a flag here — promote is
      // executed by `quay promote <id>` (the caller reads stdout `targeted_promotion`/`promotions`
      // and runs it). Accepting it as a silent no-op would be the exact fail-open this task kills.
      // Fail closed with the pointer so a typo'd `--promote` never "looks done but isn't".
      console.error("ready-pool-check: --promote is not a flag. Use `quay promote <id>` (or `--targeted <id>` to query, then run quay promote).");
      process.exit(2);
    } else {
      // gap-ready-pool-unknown-flag-fail-open AC2: unknown flag ⇒ fail closed. Before this fix an
      // invented/misspelled flag (e.g. `--this-flag-does-not-exist-xyz`) was silently ignored with a
      // normal JSON + exit 0 — "looks done but isn't" (same family as no-action-zero-cost, 1/4-as-label).
      console.error(`ready-pool-check: unknown flag: ${args[i]} (run with --help for the full flag list)`);
      process.exit(2);
    }
  }
  // AC-995 PARITY CHECKER MODE. Short-circuits BEFORE any workspace read: a fixture is the whole
  // input. Exit 0 iff the exact eight decision keys were compared with zero mismatches, 1 on a
  // parity failure (the negative controls), 2 when the fixture itself cannot be read/shaped — an
  // unreadable fixture must never be mistaken for a passing comparison.
  if (parityFixturePath !== null) {
    let fixture;
    try { fixture = JSON.parse(fs.readFileSync(parityFixturePath, "utf8")); }
    catch (e) { console.error(`ready-pool-check: cannot read --parity-check fixture ${parityFixturePath}: ${(e as Error).message}`); return 2; }
    let result;
    try { result = checkParityFixture(fixture); }
    catch (e) { console.error(`ready-pool-check: invalid --parity-check fixture: ${(e as Error).message}`); return 2; }
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.ok ? 0 : 1;
  }
  const rootDir = root ? path.resolve(root) : repoRoot(process.cwd());
  const tasksDir = path.join(rootDir, "tasks");
  // The in-flight / closed-but-live id sets → {id, body}[]. The reader's ONE definition lives at
  // task-body-by-id.ts (task gap-routine-semantic-dedup-scan-readtasks-duplicate): this file and
  // inner-wakeup-heartbeat-check.ts used to carry two closures of the same body.
  const inFlight = readTaskBodiesById(tasksDir, inFlightIds);
  const closedButLive = readTaskBodiesById(tasksDir, closedButLiveIds);
  const t0 = Date.now();
  const base = { tasksDir, root: rootDir, cap, floorMult, floorCap, inFlight, closedButLive, topN, targetedId, develop, integration, master, landingStalenessMs, landingBehindThreshold, redWindowMin };
  // HEARTBEAT MODE (gap-ready-pool-promotion-same-class-as-slot-refill): with `--apply`, pool < floor
  // && promotions non-empty ⇒ the recommended promotions are written to disk (status todo → ready) as
  // a side effect of the unconditional tick-heartbeat run. Without it, this stays a pure detector.
  // REVALUATION EXECUTOR (AC46 判据3/AC2): `--revaluate-apply` runs the SAME analysis (whose output
  // always carries the `revaluation` detector) and additionally writes the decayed ready tasks back to
  // todo (status ready → todo + a `## Revaluation` body record per task) — the automatic caller of the
  // legal `ready.back="todo"` transition the task body names. The detector half is always in the JSON;
  // this flag is the write half. Precedence: --revaluate-apply over --apply (a single run either
  // promotes OR revalues, never both mid-flight).
  // PROMOTION DECISION READS DEVELOP (gap-dispatch-reads-stale-main-checkout-task-status AC6): the
  // `--apply` write path must JUDGE candidates from the develop ref, not the disk — the write side
  // (gap-ff-propagate-…, 1e7fb9be4) flips develop and restores the disk to the pre-promotion status,
  // so a disk-read here would re-promote the same task every tick (duplicate same-content commits).
  // Same taskReadRef as the dispatch-read arm below: develop is the single source of truth.
  let result;
  if (revaluateApply) {
    result = applyRevaluations(base);
  } else if (apply) {
    result = applyPromotions({ ...base, taskReadRef: develop, suiteSlotThrottle });
  } else if (backoffEnabled()) {
    // ── TICK BACKOFF (AC5) — pure detector path only ──────────────────────────────────────────────
    // The change key is computed BEFORE the analysis: it is what decides whether there is anything
    // to analyse. Every input `analyzeTasks` reads is in it (see computeChangeKey), so "same key"
    // means "same report" — except for the WALL-CLOCK-derived fields, which are recomputed on the
    // replayed tick and patched in (`refreshClockFields`).
    const { key, probes } = computeChangeKey(rootDir, {
      develop, integration, master,
      // Every input the analysis takes from argv — see computeChangeKey's note.
      options: {
        cap, floorMult, floorCap: floorCap ?? null, topN, targetedId, inFlightIds, closedButLiveIds,
        develop, integration, master, redWindowMin, landingStalenessMs, landingBehindThreshold, taskReadRef: develop,
      },
    });
    const K = backoffThresholdK();
    const prev = readBackoffState(rootDir);
    const streak = prev && prev.key === key ? prev.streak + 1 : 0;
    if (prev && prev.key === key && prev.report) {
      const replayed = refreshClockFields(JSON.parse(JSON.stringify(prev.report)), rootDir, { develop, integration, master });
      replayed.backoff = {
        mode: streak >= K ? "quiescent" : "cache-hit",
        unchanged_streak: streak,
        threshold_k: K,
        change_key: key,
        replayed_report_from: prev.at ?? null,
        replayed_report_age_ms: prev.at ? Date.now() - Date.parse(prev.at) : null,
        probes: probes.map((p) => ({ tag: p.tag, argv: p.argv })),
        recomputed: ["landing_blocked", "landing_blocked_reason"],
        note:
          "no derivation re-ran: every input in the change key is byte-identical to the last full tick " +
          "(the report is a pure function of that key); wall-clock-derived fields were recomputed. " +
          `mode quiescent from streak ${K}; set QUAY_READY_POOL_BACKOFF=0 to disable.`,
      };
      writeBackoffState(rootDir, { key, streak, at: prev.at ?? null, report: prev.report });
      if (process.env.CHECKER_COST_SKIP !== "1") {
        recordCheckerCost({ root: rootDir, name: "ready-pool-check", ms: Date.now() - t0, n: replayed.pool, load: getLoad1() });
      }
      process.stdout.write(`${JSON.stringify(replayed, null, 2)}\n`);
      return 0;
    }
    result = analyzeTasks({ ...base, taskReadRef: develop });
    result.backoff = {
      mode: "full",
      unchanged_streak: streak,
      threshold_k: K,
      change_key: key,
      probes: probes.map((p) => ({ tag: p.tag, argv: p.argv })),
      note: "inputs changed (no replayable report for this key) ⇒ full derivation",
    };
    writeBackoffState(rootDir, {
      key,
      streak,
      at: new Date().toISOString(),
      report: JSON.stringify(result).length <= 8 * 1024 * 1024 ? JSON.parse(JSON.stringify(result)) : null,
    });
  } else {
    result = analyzeTasks({ ...base, taskReadRef: develop });
  }

  if (process.env.CHECKER_COST_SKIP !== "1") {
    recordCheckerCost({ root: rootDir, name: "ready-pool-check", ms: Date.now() - t0, n: result.pool, load: getLoad1() });
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return 0;
}

if (isDirectEntry(import.meta, undefined, "ready-pool-check")) {
  process.exitCode = main(process.argv);
}

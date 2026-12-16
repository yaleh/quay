---
id: gap-suite-infra-abort-retry-budget
title: incomplete suite outcomes need confirmed-infrastructure attribution and a
  durable bounded retry budget
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

The suite already records incomplete/abort evidence and has retry classification, OOM attribution, and a worker-level retry cap, but these mechanisms do not consistently distinguish an incomplete suite from an attributable test failure or prevent confirmed infrastructure failures from consuming the implementation retry budget. Extend the existing Quay outcome and status-event mechanisms rather than creating a parallel attempt ledger by default. First record the suite as incomplete/not-evaluated with its run-correlated evidence (planned/terminal/missing counts, abort marker, watchdog/signal details, and per-run OOM/cgroup evidence when present). A watchdog marker, signal, missing files, or an unattributable log alone is not proof of infrastructure cause. Only independently corroborated infrastructure evidence may enter the separate infra budget; test-file assertion failures remain implementation failures, and uncertain/incomplete evidence remains not-evaluated rather than being silently classified as infra. The infra budget is task-level, bounded, persistent across driver restarts, and separate from the ordinary implementation retry cap. A second confirmed infra failure within the active generation parks with a reasoned evidence summary. A durable `needs-human -> ready` `kind=resolve` status event is the generation reset boundary; it also preserves the existing behavior that resolve clears the ordinary consecutive-failure count. The status event proves an explicit resolve boundary, not the operator's human identity.

<!-- dedup-ref -->Related but not duplicate: `gap-meta-abortdetected` (done) fixes aborted-round inert-guard dimension attribution; `gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable` (done) records and classifies cgroup OOM evidence; `gap-needs-human-note-carries-step-verdict` (done) preserves the failed-step verdict in parking notes. This task joins those existing evidence surfaces to a bounded, durable infrastructure retry decision without redoing their fixes.

## Plan

1. Trace the current incomplete-suite marker, run-correlated suite/OOM evidence, `judgeRetryExemption`, `unattributablePriorAttempts`, `retryExemptionDoesNotCount`, worker outcome schema, and status-event/reconcile reset path. Prefer existing durable carriers; add only the smallest missing field or event needed for restart-safe attribution.
2. Define an explicit result vocabulary separating complete test failure, confirmed infra abort/OOM subtype, and incomplete/unknown not-evaluated. Require independent evidence for confirmed infra; do not infer it solely from missing files, `suite-watchdog`, a signal marker, or zero parsed failures.
3. Derive a bounded infra count from persisted final worker outcomes in the active resolve generation (do not count internal suite recovery rungs as separate attempts); keep it independent of the ordinary implementation retry counter. A `kind=resolve` event starts the next generation and retains the current ordinary-counter reset semantics.
4. Make the decision auditable: report the generation boundary (`eventId`, `at`, `seq`), included outcomes and verdict counts, excluded pre-reset outcomes, ambiguous/missing timestamp records, and remaining infra budget. If existing carriers cannot safely identify a generation, return not-evaluated and specify the minimal durable extension instead of guessing. Any per-attempt carrier extension must use immutable dispatch intent plus append-only events/outcomes/reconciliations, with reducer-based idempotency; do not add this machinery if existing journals suffice.
5. Add positive and negative controls for outcome classification, persistent counting across process restart, resolve reset, repeated infra park, ordinary implementation retry non-interference, and concurrent/repeated reconciliation if a new carrier is necessary.

## AC

- [x] An incomplete suite writes or retains a run-correlated not-evaluated record with planned/terminal/missing and the available abort/OOM evidence; it cannot be reported as a complete green or as a file-level assertion failure merely because parsing found no failed test file.
- [x] Negative controls prove `suite-watchdog` alone, a bare external-signal marker, missing planned files without corroborating infrastructure evidence, and an unattributable empty failure set do not enter the confirmed-infra budget; positive controls prove independently correlated infrastructure evidence is classified with a named subtype, while a real file-level assertion remains an implementation failure.
- [x] Confirmed infra suite attempts use a separate task-level bounded budget (one retry; the second confirmed infra attempt parks), do not consume the ordinary implementation retry cap, and internal lower-concurrency recovery rungs count as part of one worker attempt rather than separate attempts.
- [x] Infra budget is re-derived from persisted carriers after a worker-driver restart and does not reset on restart; the latest `needs-human -> ready` `kind=resolve` event is the explicit generation boundary, and resolve keeps the current ordinary retry-counter clearing behavior.
- [x] Generation accounting uses stable event identity/order (`eventId`, `(carrierEpoch, seq)`) and strict attempt-start comparison; outcomes exactly at the boundary, missing timestamps, or invalid records are separately reported as ambiguous/not-evaluated and are not silently counted in either generation. If a durable attempt-generation field is needed, it is captured at dispatch and copied from the same attempt into its terminal outcome, never looked up from a mutable current-dispatch projection at completion.
- [x] The decision output exposes the reset boundary, included/excluded outcome counts and verdict classes, ambiguous records, and remaining infra budget; repeated scans/restarts do not duplicate budget counts.
- [x] Focused tests exercise all classification and budget arms, including ordinary implementation retry unaffected, infra retry cap, driver restart persistence, resolve reset, malformed/missing evidence, and equal-time boundary handling; existing suite OOM attribution and retry-classification tests remain green.

## DoD

A real post-change Quay worker outcome and task-status-event history have been re-read through the production classifier/reducer, with the computed generation boundary and budget accounting recorded. The existing full-suite-runner and worker-driver fan-in path has then completed a real suite, and its structured terminal outcome agrees with the classifier. Injected fixtures may prove rare infra/ambiguous branches but do not substitute for reading the production outcome/status-event carriers. No new attempt journal is shipped unless the initial carrier audit proves existing data cannot support restart-safe counting; if added, the real dispatch/outcome lifecycle must be operated end-to-end and reducer output verified after a driver restart.

## Touches

- plugin/scripts/worker-retry-exemption.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/driver-filters.ts
- plugin/scripts/worker-pool.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/worker-driver-retry-classification.test.mjs
- plugin/test/driver-filters.test.mjs
- tasks/gap-suite-infra-abort-retry-budget.md

## Evidence

### Dark axis (ADR-007) — L_D measured, not prose

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=696 edges=2130, evaluated=true; run in the task worktree: `node --experimental-strip-types plugin/scripts/import-graph-check.ts . --json`)

### What landed (single classifier, no parallel ledger)

- New verdict `suite-incomplete` (`plugin/scripts/worker-retry-exemption.ts`): an incomplete suite is NOT-EVALUATED. The completeness judgment (`SUITE-INCOMPLETE` / `SUITE-PLAN completeness=incomplete`, parsed by the existing `worker-fan-in.ts` extractors — ⛔ no second parser) now runs BEFORE failure attribution, so a partial log's `__PERFILE__ passed=false` lines are recorded as evidence (`suiteIncomplete.partialFailingFiles`) and never as the verdict.
- `RetryExemptionJudgment.suiteIncomplete` carries `{reason, planned, terminal, missing, oomKill, completeness, abortMarkers, watchdog, signal, partialFailingFiles}` — the run-correlated not-evaluated record.
- `InfraSubtype` = `oom` | `refused` | `race`, produced ONLY by independent corroboration: this round's per-run cgroup evidence `oom_kill>0` (`suite-oom`), the runner's structured `SUITE-NOT-RUN branch=…` (`infra-refused-exempt`), or the fan-in's structured `step=validated-candidate-stale` (`infra-race-exempt`). `confirmedInfraSubtype()` is the one vocabulary; ⛔ no call-site copies.
- `readInfraBudget(root, taskId)` (independent, bounded, restart-safe): derives the generation boundary from `.quay/task-status-events.jsonl` via the kernel reader (`readResolveGenerationBoundary` in `driver-filters.ts` — latest `needs-human→ready` resolve, identity = `eventId` / `(carrierEpoch,seq)` / carrier order), counts confirmed-infra attempts from `.quay/worker-outcome.jsonl` in that generation with a STRICT attempt-start comparison (`started_at`/`dispatched_at` copied into the outcome at dispatch; ⛔ never `.quay/worker-dispatch.json`). `INFRA_RETRY_BUDGET_DEFAULT = 1`: first confirmed infra ⇒ allow-retry, second ⇒ `kind=park`.
- `suite-oom` moved into the exemption arm (`retryExemptionDoesNotCount`): a confirmed infra failure no longer consumes the implementation retry cap; the bounded infra budget is what stops the loop. `Reconcile` still clears the ordinary counter on resolve (unchanged, pinned by test).
- Driver wiring (`worker-driver.ts` `normalizeWorkerOutcome`): `readInfraBudget` is called with the round's own judgment (one classifier), the reading goes into the round record as `infra_budget` (production driver has no `--json`, so the round record is the only read face), and `infraPark` overrides the action to `stop-terminal` ONLY when `infra.evaluated && infra.kind === "park"` (⛔ no park on `not-evaluated`).
- Park note (`worker-pool.ts` `exitedNotLandedStopNote`): a confirmed-infra park renders `subtype=<…> … 基建重试预算已用尽 … ⛔ 未计入实现重试预算` and ⛔ does not reuse the 「无法归因 / 基建·契约疑似」 head (that head belongs to a different real state).
- No new attempt journal: the carrier audit (below) showed the two existing durable carriers answer every question, so no dispatch-intent/events/reducer machinery was added.

### AC evidence (commands run in the task worktree)

- Focused suites, all green: `plugin/test/worker-driver-retry-classification.test.mjs` 72/72; `plugin/test/driver-filters.test.mjs` 109/109; `plugin/test/worker-driver-suite-oom-attribution.test.mjs` + `worker-pool.test.mjs` + `worker-pool-extension-point.test.mjs` + `driver-filters-retry-cap.test.mjs` + `needs-human-park-durability.test.mjs` 33/33 (existing OOM attribution and retry-classification tests remain green).
- AC1: `AC1 — incomplete suite ⇒ suite-incomplete（未评估），带 planned/terminal/missing 与 abort/OOM 证据` (planned=579 terminal=65 missing=514 oomKill=unknown; `failingTestFiles=[]`, `partialFailingFiles=[plugin/test/partial.test.mjs]`).
- AC2 negative: `AC2 负控制 ①` (suite-watchdog + external-signal + 514 missing files ⇒ `confirmedCount=0`, `allow-retry`), `②` (missing files without corroboration), `③` (watchdog/signal-only log ⇒ `insufficient-data-fallback`), `④` (unattributable empty failure set). Positive: `AC2 正对照 ①` (`oom`), `②` (`refused` + `race`), `③` (real file-level assertion ⇒ `own-defect-counted`, `confirmedCount=0`).
- AC3: `AC3 — 已确认基建：本代第一次 allow-retry、第二次 park；实现重试计数不受影响` (pool dispatch declares no `retryAdvance` ⇒ counts 2⇒2), `AC3 — 预算用尽时才停派…` (note names `subtype=oom`), `AC3 — 内部降并发恢复梯算【一次】尝试` (3 rungs in one record ⇒ 1 count; the function's source never reads the ladder/step-trace).
- AC4: `AC4 — 预算从耐久载体重算…` (two reads ⇒ identical), `AC4 — 最近一条 needs-human→ready resolve 是代际边界…` (excluded-pre-reset=2, confirmed-in-generation restarts), `AC4 — needs-human→todo（retreat）⛔ 不是代际重置`, `AC4 — resolve 保持既有实现计数清零语义`.
- AC5: `AC5 — 尝试起点【恰好等于】边界 ⇒ ambiguous`, `AC5 — 起点缺失 ⇒ ambiguous`, `AC5 — 边界本身缺可读时间戳 ⇒ evaluated:false`, `AC5 — 坏行 / 重复行`, `AC5 — 起点严格大于/小于边界` (both arms of the strict comparison are exercised).
- AC6: `AC6 — 决策输出含全部六项读数，round 记录带 infra_budget` + `AC6/AC3（接线）` (source-pinned: the park override requires `infra.evaluated`).

### DoD — production carriers re-read through the production classifier/reducer

Carrier sizes at read time (2026-12-16): `.quay/worker-outcome.jsonl` 4 222 lines / 2 037 `exited-not-landed` records / 936 tasks; `.quay/task-status-events.jsonl` 2.37 MB (23 `needs-human→ready` resolve events). Read command (worktree code, main-checkout carriers, read-only):

`node --no-warnings --experimental-strip-types -e "const {readInfraBudget}=await import('./plugin/scripts/worker-retry-exemption.ts'); console.log(JSON.stringify(readInfraBudget('/data/home/yale/work/quay','<task>')))"`

| task | generation boundary | included (verdict classes) | confirmed infra | excluded pre-reset | kind |
|---|---|---|---|---|---|
| gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state | `eventId=675b7f6da2a63b0d411a0a5c73ed9a7c` `at=2026-12-14T16:22:49.620Z` `carrierEpoch=f0abc6d11b8c4c6aefdd687eb6b308dc` `seq=2646` | 6 (`infra-race-exempt`=6) | 6/1 (race=6) | 3 (confirmed 3) | park |
| gap-fan-in-admission-bounded-by-suite-slots | genesis (no resolve event) | 3 (`infra-race-exempt`=3) | 3/1 (race=3) | 0 | park |
| gap-task-store-read-authority-develop-ref | genesis | 6 (`infra-race-exempt`=5, `insufficient-data-fallback`=1) | 5/1 (race=5) | 0 | park |
| gap-instrument-decay-fan-in-step-trace-adjudications-expired | `eventId=a0d8687b560825741887cc09004c57eb` `at=2026-12-12T09:26:57.505Z` `seq=2344` | 0 | 0/1 | 2 (confirmed 0) | allow-retry |
| gap-retire-session-liveness (negative control on real data) | genesis | 23 (`own-defect-counted`=21, `ac-not-checked-shortcircuit`=1, `insufficient-data-fallback`=1) | 0/1 | 0 | allow-retry |

The three park rows are the real 2026-12-14/15 scheduling-race storm: under the new rule each of those tasks would have stopped after its second confirmed infra attempt instead of spending the further sessions the carrier shows. The last row is the real-data negative control: 21 implementation failures stay at `confirmed-infra=0/1` — implementation failures never enter the infra budget.

Remaining DoD leg (not claimed as verified here): the post-change fan-in full-suite run and the structured terminal outcome it writes are produced by this task's own fan-in AFTER this worker exits; that outcome is read back by the same `judgeRetryExemption` → `readInfraBudget` pair (which is exactly what `normalizeWorkerOutcome` runs each round), not by a separate reader.
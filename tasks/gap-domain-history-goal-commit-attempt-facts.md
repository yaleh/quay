---
id: gap-domain-history-goal-commit-attempt-facts
title: Domain-history goal, commit, lifecycle, gate and worker-attempt facts
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/domain-history-facts.test.mjs &&
    node scripts/analysis/domain-history-facts.mjs --check
depends_on:
  - gap-domain-history-task-theme-synthesis
goal_ac: AC-1105
---
## Proposal

Extend the task-only interim analyzer with actual Quay goal/AC/task links, git commit objects, lifecycle events, gate events and worker attempts for GOAL-932 / AC-1105. Facts must enter the frozen model input and be reachable as evidence, not merely appear in an unused manifest. Quay remains independently usable with no Cloudpit service/profile/UI/session-content dependency. Keep process-attempt outcome, fan-in result, task done and goal achieved semantically separate. Full immutable domain reports remain authoritative; graph derivatives are optional.

<!-- dedup-ref --> Granularity decision: a distinct facts/coverage acceptance boundary after gap-domain-history-task-theme-synthesis, with its exact same-store dependency in frontmatter. ABI overlap searches found no unrelated open task on observation/records.ts; coordinator instrument found no external peer. Cohort shared-file changes intentionally serialize. Preserve old completed PEC/GOAL-923/929/931 records and all active GOAL-920 obligations; do not infer full-goal completion from the earlier task-only report.

## Plan

1. Add domain-history/facts.ts with small registered collector adapters using existing Provider ABI task log/trace, goal log/statusLog and gate-event readers. Freeze goal/AC/task identity and links with per-field authority/provenance. Do not reimplement log storage or couple Quay to consumer sessions. Unsupported provider stays unknown/unsupported, never fabricated empty.
2. Read actual git commit objects for the selected workspace/repository and preserve object SHA, parents, source clocks and the matching basis relating commits to tasks/goals (explicit link, structured field, message reference or inferred match). A textual mention is not automatically a verified implementation commit, and a commit/fan-in result is not proof that task/goal acceptance passed. Matching rules and unresolved/ambiguous matches must be auditable.
3. Reuse observation/records.ts readFanInAttempts and its existing parser. Extend that parser only as needed to preserve dispatched_at, worker_exited_at and fan-in timestamps when present; retain missing fields explicitly. Distinguish final_state (process attempt), mechanical fan-in outcome, task status and goal state. Disclose ended_at meaning when it is observation/write time rather than true process termination. Running intervals retain open end and observedThrough, not invented completion. Current/live projection is a separate asOf view and cannot rewrite frozen facts.
4. Attempt identity must not be run_id alone: wk-prod-anchor is reused. Bind workspace/task plus available dispatch/session/attempt identity and stable source locator; where necessary preserve row position and content fingerprint with explicit rotation/rebase semantics. Session references are opaque scope-qualified identifiers only; never read or emit session message content, UI IDs or provider identity guessed from a missing field.
5. Enumerate full selected fact sets with bounded pages, explicit counts/cursors/hasMore and declared coverage; bounded pages cannot silently become a bounded corpus. Record per-source absent/unsupported/unimported/truncated/read-failed/rotation states, clock precision and event/observed/generated basis. Extend the immutable manifest and task analyzer/prompt/codec to consume these real facts and retain evidence refs through synthesis.
6. Own scripts/analysis/domain-history-facts.mjs --check. Operate actual collectors on configured isolated stores/git/carriers, inspect produced frozen facts AND captured production model request/replay output, and validate source-to-input-to-evidence lineage. Missing/malformed source or implementation is named nonpass for required evidence, not file-existence green or test data treated as live-project evaluation.

7. Original-scope repair pass (human-requested re-authoring, 2026-12-30): preserve the existing implementation and supported evidence; first turn Q5-I1 through Q5-I5 and the legacy attempt-projection regression recorded below into durable regression witnesses on configured isolated stores/carriers. Reproduce the old behavior before repair; do not equate the earlier 130-test / 14-arm positives with coverage of these failures. Retain the existing accepted clock/state-axis behavior and old adverse controls.
8. Q5-I1: consume the supported task lifecycle log/trace reader, not only gate-events.jsonl. A selected task's real todo-to-ready transition written through appendTaskStatusEvent and returned by readTaskLog must enter frozen facts and remain source-bound evidence. Keep unsupported/unreadable provider readings distinct from evaluated-zero and reuse existing readers rather than building divergent log storage/parsers.
9. Q5-I5: include gate events for the selected tasks' explicitly frozen linked AC/Goal identities, not only events whose item_id equals a task id. Exercise the actual criterion-writer shape (item_id/pipeline_id = AC id, gate = goal), a direct-task gate positive, and unrelated task/criterion exclusions. Preserve auditable association basis and never infer task done or goal achieved from a gate event.
10. Q5-I2: make chunked UTF-8 decoding preserve raw content across read boundaries. The same ordinary event reason 验证失败 with its first multibyte character beginning at byte 1048575 and at 1048576 must agree with the existing public reader; hashes/citation spans must derive from the uncorrupted frozen bytes. Keep bounded streaming; do not make the fix a full-carrier allocation or silent replacement/truncation.
11. Q5-I3: propagate source incompleteness into derived opaque session-reference coverage. One valid attempt plus a torn line cannot produce complete:true for the session set when the upstream attempt set is incomplete. Preserve the parsed valid evidence, explicit source state/diagnostics and honest known-versus-unknown counts; repairing the second attempt with another session must expose the additional reference. Do not read session content or fabricate an exact distinct-session omitted count from malformed rows.
12. Q5-I4: detect actual carrier disappearance/replacement during scanning, including a successful first read followed by rename and final-path stat failure. Preserve readable frozen facts but report rotation/read uncertainty independently of complete success. Include a real rename witness and an unchanged-carrier positive; distinguish absence before reading from rotation during reading.
13. Legacy compatibility repair: retain the newly required dispatch/process-exit/fan-in clocks for domain facts without unconditionally changing the pre-existing public driver-log attempt JSON projection for legacy rows. Reproduce packages/quay/test/cli.test.mjs's driver-log-since exact-shape failure first. Repair the parser/projection boundary compatibly, adding or adjusting a narrowly scoped internal opt-in/projection only if needed; retain existing consumer semantics. Do not merely relax the existing exact-key assertion to bless the regression. Prove both the old public projection and domain access to available new timing facts.
14. Strengthen scripts/analysis/domain-history-facts.mjs --check and canonical node:test witnesses so the five collector defects and legacy projection regression are behaviorally detectable, not source-token checks or pass receipts. Rerun the original packaged counterexamples (or durable semantically equivalent witnesses with documented schema adaptation), each positive control, captured request-to-frozen-report citations, legacy CLI regression, existing domain-history/observation anti-rollback cases, scoped checks and the normal driver fan-in. Tests/checkers invoke neither builds nor live models. Keep completed partial readings/evidence and explicit uncertainty; do not mark required AC/DoD passed until the repaired implementation supplies evidence.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; production collectors enumerate goal/AC/task links, actual git objects, task/goal/gate events and worker attempts across pages with exact selected counts, source authority and evidence. Captured analyzer requests contain each enabled fact family and replay output cites those facts.
- [x] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; parser cases preserve available dispatch/process-exit/fan-in times, distinguish observed ended_at and open observedThrough intervals, and keep process final_state, fan-in outcome, task done and goal achieved independent under adversarial combinations.
- [x] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; repeated wk-prod-anchor run IDs remain distinct attempts, stable source identity survives supported rereads, rotation/truncation/failure/unsupported provider are explicit, opaque session refs carry scope without session content, and live-asOf changes cannot mutate frozen facts.
- [x] `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` exits 0; anti-rollback cases preserve legacy observation parser fields, claims schema/default/latest behavior and task-only historical artifacts. Removing a fact family from the model-input path or inventing an end time makes the corresponding negative control fail.
- [x] `node scripts/analysis/domain-history-facts.mjs --check` exits 0 only on actually collected and consumed facts with auditable matching/evidence; malformed/missing required source, duplicate attempt identity and changed source span/hash each yield named fail/not-evaluated nonzero.

## Definition of Done

- [x] Evidence records concrete collector/reader call sites, exact frozen scope/counts/pages/coverage, source-to-request-to-citation examples, clock/attempt identity readings and all command exits. Do not claim a model examined data that was only attached to a manifest.
- [x] Tests use node:test with declared group and scripts/test.sh only, isolated configured stores/git/JSONL carriers, deterministic replay and no live models/builds. Parser extensions preserve existing consumer behavior and are tested against old/new rows.
- [x] Final criterion and semantic negative controls pass on implementation; all required families are genuinely consumed or remain honestly incomplete. No external repository/task/goal status mutation, consumer dependency or global provider policy change. Record relevant architecture direction checks or unmeasured axes.

## Touches

- packages/quay/src/observation/records.ts
- packages/quay/src/semantic/domain-history/facts.ts (new)
- packages/quay/src/semantic/domain-history/snapshot.ts (new)
- packages/quay/src/semantic/domain-history/task-analyzer.ts (new)
- packages/quay/src/semantic/domain-history/task-prompts.ts (new)
- packages/quay/src/semantic/domain-history/task-codec.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- packages/quay/src/semantic/domain-history/analyzer.ts (the frozen-input seam: a fact family is one INPUT ROW, so removing a family moves the accepted plan's address)
- packages/quay/src/semantic/domain-history/registry.ts (the interim operation's note now states that the artifact — not the registry — decides the collected families)
- plugin/test/domain-history-facts.test.mjs (new)
- scripts/analysis/domain-history-facts.mjs (new)
- tasks/gap-domain-history-goal-commit-attempt-facts.md
- packages/quay/src/cli/driver.ts (legacy public attempt projection boundary, only if repair requires it)
- packages/quay/test/cli.test.mjs (existing legacy driver-log projection regression; do not loosen its contract)

## Filing boundary

Initially todo, parent null, strict same-store dependency only. Drivers control readiness. Implementation/replay evidence is separate from subsequent real model evaluation and release.

## Premature-completion correction

2026-12-30 — Corrected the existing approved Q4→Q5 execution order through the lifecycle ABI: Q5 ready→todo because its original dependency `gap-domain-history-task-theme-synthesis` is not accepted/done. The coordinator's pre-landing independent generation/semantic counterexamples persist unchanged in the Q4 landed source; original Q4 acceptance remains absent. Q4 integration is not acceptance. Keep the unchanged dependency and await normal promotion only after it is satisfied; this is not a new requirement, task or scope expansion. The ready→todo retreat inserted no banner in this body; none was removed. Preserve the unchecked state established by retreat and all original wording/history/Touches/extra/goal_ac. No implementation rollback, process/config action, worker termination, goal edit or acceptance-pass claim is part of this correction.

## ADR-007 dark-axis record

- L_D import-graph-check (`node --experimental-strip-types plugin/scripts/import-graph-check.ts` in this worktree, AFTER the 2026-12-30 repair: `facts.ts` now also imports `domain/task-transition.ts`): files=849, edges=2832 (value 2580 / type 252), valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0, retiredShimHits=0 ⇒ PASS. The new domain→semantic edge adds no value/type cycle and no gate-layer edge.
- L_G archguard: godPackages=1 — `(root)` of `packages/quay/src/semantic/domain-history`: fanOut=94, entityCount=250, fileCount=9, reasons=`highFanOut`+`tooManyEntities` (re-measured 2026-12-30T03:06:43Z on this worktree: the SAME reading the pre-repair pass recorded, ⛔ unchanged by the repair). This is the MODULE DIRECTORY counted as one package (a pre-existing 8-file concentration plus the one leaf file this task added), ⛔ not a new package and ⛔ not a cycle (`valueSccs=0`). Recorded as an open structural reading, not discharged.

## Evidence (AC-1105 run, 2026-12-30)

Every reading below is a command's output, not a claim. Worktree
`/data/home/yale/work/quay-worktrees/gap-domain-history-goal-commit-attempt-facts`, branch
`task/gap-domain-history-goal-commit-attempt-facts`.

### What was built (call sites)

- `packages/quay/src/semantic/domain-history/facts.ts` (new) — five collectors registered through the
  Q1 seam (`registerFactSource`/`dispatchFactSource`): `collectGoalFacts` (via
  `core/goal-store-reads.ts#createGoalReads`, including each record's `statusLog`),
  `collectCommitFacts` (`git log` over the workspace's own repository — object SHAs, parents,
  author/committer clocks, and an AUDITABLE match basis), `collectEventFacts`
  (`.quay/gate-events.jsonl`, streamed in 1 MiB chunks so a 300 MB carrier is not a 700 MB
  allocation), `collectAttemptFacts` (`observation/records.ts#readFanInAttempts` — the ONE reader),
  `collectSessionRefFacts` (a `sha256(scope NUL id)` digest: ⛔ no session content, no message text,
  no UI id). `collectDomainFacts` freezes them into `DomainFactsBundle` with a `factsHash`.
- `packages/quay/src/observation/records.ts` — the parser now ALSO preserves `dispatched_at`,
  `worker_exited_at`, `fanin_ended_at`, `lock_acquired_at`, `suite_started_at`, `suite_ended_at`
  (ADDED; every pre-existing key keeps its exact meaning).
- `snapshot.ts` — `FreezeInput.facts`, `manifest.facts` (the bundle's address, folded into
  `manifestHashInput`), `snapshot.facts`, coverage rows derived from the COLLECTED readings, and a
  re-derivation in `verifyDomainHistorySnapshot` (bundle hash, scope, selection, per-family
  state/count). A snapshot frozen WITHOUT a bundle is byte-identical to the pre-AC-1105 shape (the
  `facts` key is OMITTED from the hash input, so historical snapshot ids still re-derive).
- `analyzer.ts` — `AnalyzerFrozenSource.factRows`: one INPUT ROW per family
  (`fact:<source>`, state, family digest, exact count), inside `inputHash`.
- `task-prompts.ts` (prompt v3) — `TaskCorpus.facts`, `PromptFacts`, `unitFactMaterial` /
  `synthesisFactMaterial`, a `FACT FAMILIES` block in BOTH prompts, a scope sentence DERIVED from
  the corpus, and a digest that covers the printed facts (`familyDigest`, counts, per-fact ids).
- `task-codec.ts` (codec v2) — the digest covers the facts; `coverageClaimProblem` judges coverage
  claims against what THIS corpus collected (state AND exact count), so a fabricated family claim is
  `answer-fabricated-coverage`.
- `task-analyzer.ts` — `factMechanicalItems` projects the frozen facts into the report: goal↔task
  relations, commit→task relations, an open item per unachieved goal/criterion, per failing gate
  event and per non-landed attempt, each citing the FACT's own bytes. A session ref is cited on the
  attempt whose record carried it. Fact-derived items are capped with `omitted` stated.
- `scripts/analysis/domain-history-facts.mjs` (new) — the criterion: 14 arms + 5 injectable controls.
- `plugin/test/domain-history-facts.test.mjs` (new) — 20 node:test cases.

### Readings

- `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` ⇒ exit 0, **20 node:test cases**
  (collectors/pages/times/identity/states/frozen/model-input/citations/anti-rollback/criterion).
- `node scripts/analysis/domain-history-facts.mjs --check` ⇒ exit 0, **14 passed / 0 failed /
  0 not-evaluated**, including `COLLECT-LIVE` on THIS checkout: `goal=evaluated-nonzero(501)
  commit=truncated(20) event=absent(no count)` — a family this checkout never wrote on this surface
  reads `absent` BY NAME, never `evaluated-zero`.
- `--inject-control-failure family-dropped|invented-end|duplicate-identity|span-hash|unmatched-link`
  ⇒ exit 1 each, with EXACTLY the injected arm red (`13 passed, 1 failed`).
- Model input: 5 fact rows in the accepted input; 2/2 captured shard requests print all five
  families and echo the frozen `factsHash`; dropping the commit family moves `inputHash` AND makes
  the full-material recording `answer-corpus-drift`.
- Citations: the report cites `goal`/`commit`/`event`/`attempt`/`session-ref`; every span re-derives
  (`sha256(excerpt) === excerptHash === rawHash` = the fact's frozen bytes); coverage rows equal the
  readings; AC-9102 stays open while a sibling task reads `done`; the achieved AC-9101 is not open.
- Attempt identity: 3 attempts under the SAME `wk-prod-anchor` are 3 distinct identities
  (`<task>#<carrier-position>-<content-fingerprint>`), a reread reproduces them and the bundle
  address, and a duplicate is `facts-duplicate-identity`.
- Times: dispatch 08:00 / process-exit 08:10 / fan-in 08:12 / suite 08:10:30–08:11:30 preserved;
  `endedAtBasis=process-exit` on the landed attempt, `unknown` on the running one, whose interval
  stays OPEN against `observedThrough`; process/fan-in/task/goal never collapse (a `done` task under
  an exited-not-landed attempt under an unachieved criterion).
- Frozen: a live gate-event/git/goal change after the freeze left `snapshot.facts` and its address
  untouched; a one-character change to a fact's bytes is `facts-raw-hash-mismatch`; the freeze
  refuses a tampered bundle with `facts-invalid`.
- Anti-rollback: `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs
  plugin/test/domain-history-snapshot.test.mjs plugin/test/domain-history-runtime.test.mjs
  plugin/test/domain-history-task-analysis.test.mjs` ⇒ exit 0 (90 cases); the claims capabilities,
  the default kind, latest-pointer and the task-only artifacts are unchanged; the SHIPPING
  fact-source registry still carries no collector (the five families stay `unimported` there).
- `npx tsc --noEmit -p packages/quay` ⇒ 0 errors.
- `bash scripts/test.sh --for-task gap-domain-history-goal-commit-attempt-facts --allow-thin` ⇒ exit
  0 (98 cases; the scoped selection includes all five domain-history test files).
- ⛔ Not claimed: model quality, release readiness, full GOAL-932 completion (Q8/Q9 remain); no live
  model call was made; no external repository, task, goal or consumer UI was mutated.

## Blocker

**2026-12-30T03:35:31.391Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: __PERFILE__ duration_ms=13129 packages/quay/test/cli.test.mjs passed=false end_ms=1798601382849 cpu_ms=27677.846 mem_peak_kb=170732 [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/cli.test.mjs,packages/quay/test/cli.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：37dc7ea1-cbc9-4a4f-baef-b68b84b6b875

## Needs-Human

**执行 2026-12-30T03:35:31.978Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：suite 红已归因到 1 个失败文件（packages/quay/test/cli.test.mjs）——这些红点没能被判为既存红（基线比较 / 落地未通过）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙：suite red was attributed to 1 failing file(s) (packages/quay/test/cli.test.mjs) but could not be cleared as pre-existing red in 2 consecutive rounds (bounded to at most one retry) — baseline comparison HARD RED (task-introduced-red): this round's red set is not a subset of the baseline's — stopping instead of spending another worker session
- 失败步/判词：step=suite: __PERFILE__ duration_ms=13129 packages/quay/test/cli.test.mjs passed=false end_ms=1798601382849 cpu_ms=27677.846 mem_peak_kb=170732 [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/cli.test.mjs,packages/quay/test/cli.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：37dc7ea1-cbc9-4a4f-baef-b68b84b6b875
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-domain-history-goal-commit-attempt-facts~wk-prod-anchor~1798600254907-617d8b.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-domain-history-goal-commit-attempt-facts-wk-prod-anchor.log

## Independent Q5 acceptance correction — 2026-12-30

This corrects unsupported acceptance claims in the existing approved Q5 implementation program; it adds no scope, AC, DoD or dependency. Source collection and honest coverage/failure reporting were already required by original Plan 1/5 and AC1/AC3/AC5. AC1, AC3 and AC5 are unchecked; DoD1 and DoD3 are unchecked because final acceptance evidence is refuted. AC2 remains checked, supported by the independent nominal controls. Follow-up canonical CLI reproduction also refutes legacy projection compatibility: AC4 and DoD2 are now unchecked, not falsely green on the earlier anti-rollback claim. All original AC/DoD wording is unchanged. Earlier evidence is retained as historical readings, not sufficient final acceptance. Status remains needs-human, implementation not landed; the existing Blocker/Needs-Human history, dependency, Touches, extra and goal_ac are unchanged. No recovery, requeue, promotion, completion or goal mutation is authorized or performed by this correction.

### Revision binding and reproducibility

- Candidate: `0f9bc25f0f28edfc70828f077f1a0aeb7084f9ee` (`0f9bc25f0`); implementation: `0636e63760d6d871e8e43d8df00b7e343d632010`. First four finding runs used the candidate; final review used `edbb00887c977bf5a981f4c48a89bd213d73e476`, unchanged before/after that run, with tracked working tree clean. The intervening develop merge did not change the relevant reviewed sources.
- Reviewer source-identity command: `git -C /data/home/yale/work/quay-worktrees/gap-domain-history-goal-commit-attempt-facts diff --exit-code 0f9bc25f0 edbb00887 -- packages/quay/src/semantic/domain-history/facts.ts packages/quay/src/observation/records.ts packages/quay/src/semantic/domain-history/snapshot.ts packages/quay/src/core/goal-store-reads.ts packages/quay/src/core/gate-event-store.ts packages/quay/src/cli/task-log.ts packages/quay/src/domain/task-status-events.ts` returned exit 0 (byte-identical relevant sources). Recorded `facts.ts` SHA-256: `d3755891b9b06d52f76fd035852bd339a94c6d77a37d1ffe3d258b1a797ce7f1`.
- Independent review records the original **130 tests passing**, checker **14 pass / 0 fail / 0 not-evaluated**, and five named injected negative controls (`family-dropped`, `invented-end`, `duplicate-identity`, `span-hash`, `unmatched-link`) each failing individually with exit 1 / 13 pass / 1 fail. These passing nominal/injected checks do not cover or discharge the five concrete counterexamples below.
- Reviewer reproduction: `node /tmp/q5-independent-zH6hrO/probe.mjs /data/home/yale/work/quay-worktrees/gap-domain-history-goal-commit-attempt-facts /tmp/q5-independent-zH6hrO/evidence-final` returned exit 1, `setupError:null`, all five defect cases true and all six nominal controls passing; setup-failure control returned exit 2. The coordinator independently reran the unchanged packaged probe at the same `edbb00887c977bf5a981f4c48a89bd213d73e476`, output root `/tmp/q5-facts-rerun-MarLwJ`, again exit 1, `setupError:null`, five defects true and six controls passing; revision before/after and the four recorded source hashes match.
- All review/probe execution was offline with default file/git readers and isolated configured stores/JSONL carriers: no actual models, builds, full suite, raw node --test or source task/goal mutation. The ABI correction records supplied review results; it does not claim to have rerun these commands itself. Public-source facts, identities, clocks and independent outcome axes pass their nominal controls. Q4 production model/config binding and dynamic budget are already owned by the queued execution-binding task, not new Q5 requirements; this review makes no model-quality or full source-to-prompt/report-consumption claim.

### Inline counterexamples and discriminating controls

All line numbers below are candidate-bound. `facts.ts` means `packages/quay/src/semantic/domain-history/facts.ts`; the goal writer is `packages/quay/src/core/goal-store.ts`.

1. **Q5-I1 — supported lifecycle source omitted (AC1).** On selected task `gap-q5-selected`, supported `appendTaskStatusEvent` writes `{taskId:"gap-q5-selected",from:"todo",to:"ready",kind:"promote",at:"2026-12-30T09:00:00.000Z"}` to `.quay/task-status-events.jsonl`; `readTaskLog` returns that real transition with `source:"task-status-events"`, `inferred:false`. `collectDomainFacts` returns event `state:"absent",recordCount:null`, with no lifecycle event, because only the gate carrier is read. Add one ordinary direct-task gate event without changing that transition: collector now returns `evaluated-nonzero`, count 1, proving the task selection and gate collection work while lifecycle history is missing. Anchors: `facts.ts:317-325,879-904` (also 500-502).
2. **Q5-I2 — UTF-8 corruption silently marked complete (AC1/AC5).** Put `验` of gate payload reason `验证失败` at zero-based byte **1048575**, crossing the 1 MiB reader boundary; 1764 ordinary prefix rows precede the selected event, total 1765 parseable events / 1048591 bytes. Supported `queryGateEvents` returns exact `验证失败`; collector returns `���证失败`, `evaluated-nonzero`, count 1, `window.complete:true`. Add exactly one padding byte so `验` begins at **1048576** (1048592 total bytes): public reader and collector both return exact `验证失败`, still count 1 and complete true. This isolates chunk-boundary decoding, not malformed source or selection. Anchor: `facts.ts:431-445`.
3. **Q5-I3 — derived session refs erase upstream incompleteness (AC3/AC5).** Carrier with one valid attempt and one torn JSON line yields public reader `status:"malformed-lines",totalLines:2,malformedLines:1`; attempt family is `truncated`, count 1, omitted 1, `hasMore:true`, 492-byte window `complete:false`. Derived session-ref instead reports `evaluated-nonzero`, count 1, omitted null, `hasMore:false`, `complete:true`; `verifyDomainFacts` accepts that bundle. Repair the torn second line to an ordinary attempt with a different opaque session id: session-ref count becomes 2. Thus a real missing session ref can be hidden behind claimed complete coverage; no session content is read. Anchor: `facts.ts:1136-1186`.
4. **Q5-I4 — actual mid-read disappearance is not rotation (AC3/AC5).** Rename the gate carrier to `.quay/gate-events.jsonl.rotated` after the first successful read; the observer verifies `didRename:true`, and final stat of the original path fails. With `after:null`, rotation computation returns `rotated:false`. Collector returns `evaluated-nonzero`, count 1, omitted null, `hasMore:false`, 224-byte window `complete:true`, no rotation diagnostic. The no-rename positive control returns the identical success shape. The actual filesystem rename observer fired and was restored in finally, rather than merely injecting an artificial stat result. Anchor: `facts.ts:470-477`.
5. **Q5-I5 — selected task's linked criterion gate discarded (AC1/AC5).** Select task ids `["gap-q5-selected"]`, with `taskGoalLinks:[{taskId:"gap-q5-selected",acId:"AC-1105"}]`. Existing goal reader confirms `AC-1105` under `GOAL-932` and records that task link. The public gate writer/reader uses `{id:"selected-ac-gate",item_id:"AC-1105",pipeline_id:"AC-1105",gate:"goal",verdict:"fail",timestamp:"2026-12-30T09:00:00.000Z",payload:{reason:"criterion failed"}}`; the public reader returns this event, but collector reports `evaluated-zero`, count 0, `hasMore:false`, 204-byte window `complete:true`, because matching uses only task ids. Append direct-task event `selected-task-gate`: collector returns count 1, only `selected-task-gate`, still dropping the linked criterion's failing gate. This reads the existing criterion/link but writes only a synthetic event to an isolated temporary carrier; it neither evaluates nor mutates the real goal. Anchors: `facts.ts:879-904` (especially 902-903); `core/goal-store.ts:2122-2129` (criterion writer sets item_id/pipeline_id to criterion id and gate to goal).

The five counterexamples refute full required lifecycle/goal-gate enumeration, honest source/derived completeness and criterion-only-on-complete-required-facts claims despite nominal tests/checker success. They do not refute the supported process/exit/fan-in clock separation, stable distinct repeated-run attempt identities under unchanged rereads, or existing anti-rollback controls. Hence the selective checkbox correction, not wholesale erasure of supported evidence.

### Separate mechanical blocker and secondary evidence

The existing mechanical `packages/quay/test/cli.test.mjs` suite HARD RED remains a separate not-landed blocker. Follow-up evidence now confirms a legacy public attempt-projection compatibility failure, rather than an unknown root: `packages/quay/src/observation/records.ts:196-201` unconditionally adds six timing keys (`dispatched_at`, `worker_exited_at`, `fanin_ended_at`, `lock_acquired_at`, `suite_started_at`, `suite_ended_at`) even for legacy rows; `packages/quay/src/cli/driver.ts:302-307` reads and JSON-serializes the public projection, while the existing `packages/quay/test/cli.test.mjs:2840-2844` asserts the exact legacy attempt key sequence. Persisted candidate in-round rerun `/data/home/yale/work/quay/.quay/fan-in-suite-gap-domain-history-goal-commit-attempt-facts~wk-prod-anchor~rerun-1798601584263-81cd88.log:398` reports `[driver-log-since] FAIL: AC4 the attempt projection is unchanged`, showing precisely those six added keys, and exits 1 with one failed assertion. Baseline control `/data/home/yale/work/quay/.quay/fan-in-suite-gap-domain-history-goal-commit-attempt-facts~wk-prod-anchor~baseline-1798601645755-da319b.log:398` reports that same legacy projection assertion PASS with none of the six added keys; the baseline run is green (exit 0; tests 7 / pass 7 / fail 0). The coordinator's fresh canonical reproduction, `bash /data/home/yale/work/quay-worktrees/gap-domain-history-goal-commit-attempt-facts/scripts/test.sh packages/quay/test/cli.test.mjs` from the Q5 worktree, also exits 1: `/tmp/quay-q5-cli-failure-independent-20261230.txt:2723` contains the identical named projection failure; lines 2746-2761 report tests 1 / pass 0 / fail 1 / cancelled 0 / skipped 0 and the failed CLI file. Earlier generic static mutation-test `FAIL` output is expected injected output, not an additional actual failing test. This concrete compatibility regression refutes original AC4 and DoD2; both are therefore unchecked, with their wording preserved. It is separate from Q5-I1 through Q5-I5: no causal claim ties those five collector defects to the CLI suite failure. This audit does not resolve, replace or loosen the existing blocker/history, and performs no source edits or recovery.

Secondary debugging pointers (not the sole durable evidence): `/tmp/q5-independent-zH6hrO/review-final.json`, `/tmp/q5-independent-zH6hrO/probe.mjs`, `/tmp/q5-independent-zH6hrO/evidence-final/results.json`; coordinator reproduction `/tmp/quay-q5-parent-structural-repro-20261230.json` and `/tmp/q5-facts-rerun-MarLwJ`. Revision bindings, exact inputs/readings, discriminating controls, source anchors and result counts are retained inline above so the correction does not depend only on temporary files.

## Human-requested original-scope repair re-authoring — 2026-12-30

The human directly requested in this conversation: “将 Q5 退回 todo，按已确认的六项缺陷重新编排原范围修复，保留原验收要求和历史，交现有 driver 执行；不要直接恢复 ready，不要勾选未通过项。” This is NEEDS-REAUTHOR, not a finding that the failed gate was stale or wrong: the five collector counterexamples and the old public attempt-projection regression remain genuine unmet original obligations. The task is re-authored for repair through the existing promotion/worker path, not directly recovered to ready. No AC/DoD is ticked or its wording changed, no prior evidence/refutation/blocker/history is deleted, no goal is mutated, and no source fix, passed acceptance or completion is claimed by this administrative action.

At preflight the worker and promotion drivers were both alive and control.halted=false (anchor pid 2703235); their reported progress times were 2026-12-30T04:07:24.045Z and 2026-12-30T04:10:54.662Z respectively. No active Q5 dispatch was present. These are time-bound readings, not a permanent liveness claim. This operation does not start/restart a driver, launch a worker, clear old runtime evidence, remove a worktree or reset implementation commits. Keep the candidate implementation/history available for the assigned worker to reconcile through its normal task worktree. Drivers own later promotion, dispatch, verification and fan-in; transition to todo is not evidence that any repair has run.

The new Plan entries explain how to satisfy the existing requirements and close the recorded six failures; they do not add Q8 model-quality or Q9 release obligations. Model/config shard-cache binding and actual late-bound synthesis context enforcement remain owned by the separately queued production-execution-binding task, after Q5. Existing downstream dependencies remain unchanged.

## Evidence — original-scope repair pass (Q5-I1..I5 + the legacy projection), 2026-12-30

Repair commit `cbcf81f14` on `task/gap-domain-history-goal-commit-attempt-facts`, followed by a
clean `git merge --no-edit develop` (develop `ace16943a667d26a051531e0113c1bb08eb4fc33`). Every
reading below is a command's output, not a claim.

### The six repairs, with the call site that now decides the reading

- **Q5-I1 — the lifecycle source is read.** `collectEventFacts` reads TWO carriers and names each on
  its own fact AND on `Reading.carriers[]`: `.quay/gate-events.jsonl`, and
  `.quay/task-status-events.jsonl` through the SHIPPING reader
  `domain/task-status-events.ts#readTaskStatusTransitions` (the same view `quay task log` /
  `quay task trace` publish — ⛔ no second parser, no second carrier format). A selected task's real
  `appendTaskStatusEvent` todo→ready transition is collected with `carrier:"task-status-events"`,
  `from/to/kind/at`, `recordSource`, `inferred` and a `direct-task` association. An absent gate
  carrier inside a non-empty family is NAMED per carrier instead of collapsing the family to
  `absent`.
- **Q5-I5 — the selected task's linked criterion is collected.** The association is resolved against
  the FROZEN SELECTION: `item_id` = a selected task ⇒ `direct-task`; `item_id` = an AC linked by a
  frozen task row's `goal_ac` ⇒ `linked-criterion` (`taskIds` = every frozen task linking it,
  `chain` = [AC, its parent goal read from the goal store]); `item_id` = that goal ⇒
  `linked-goal`; anything else is NOT collected. ⛔ A verdict never decides an association and never
  infers a task status or a goal state: the analyzer projects a lifecycle event as a
  `task-lifecycle-transition` RELATION and a failing gate event as an open item, both citing the
  fact's own bytes.
- **Q5-I2 — UTF-8 across the read boundary.** `scanJsonlCarrier` decodes through
  `node:string_decoder` (`StringDecoder`), so a multibyte character straddling a 1 MiB chunk
  boundary is carried into the next chunk instead of becoming U+FFFD. Memory stays bounded (⛔ not a
  whole-carrier allocation) and nothing is silently replaced or truncated.
- **Q5-I3 — derived completeness is inherited.** `collectSessionRefFacts` can no longer be more
  complete than the attempt set it is derived from: an incomplete source ⇒ `state:"truncated"` when
  a count is knowable (with `omitted` naming the unreadable upstream ROWS — ⛔ explicitly NOT a
  distinct-session count) or an evaluated state with `window.complete:false` +
  `incompleteReason`, plus a `derived-incomplete:` diagnostic. `verifyDomainFacts` refuses a
  derived family whose window is complete over an incomplete source
  (`facts-derived-coverage-complete`).
- **Q5-I4 — rotation is its own reading.** `scanJsonlCarrier` compares the post-read `statSync` of
  the path with the `fstatSync` of the OPENED fd: a FAILED final stat ⇒ `vanished`, a different
  dev/ino ⇒ `replaced`, a moved size/mtime ⇒ `modified`. The family KEEPS the records it read; the
  rotation lives on `window.rotation` with `window.complete:false`, `incompleteReason` and a
  `rotation:` diagnostic. Absence BEFORE the read remains `absent`. `verifyDomainFacts` refuses
  `facts-rotation-complete` (a rotated carrier blessed as complete) and `facts-rotation-unnamed`
  (rotation without its diagnostic). A `JsonlScanOptions.afterChunk` observation point lets the
  witness move the REAL path under a REAL read (a real `fs.renameSync`); it cannot alter what was
  parsed, and production never passes it.
- **Legacy attempt-projection compatibility.** `fanInAttemptFromRecord` is bounded by
  `ATTEMPT_PROJECTION_KEYS` (the 21-key public sequence) and the six attempt clocks are released only
  to an `attemptClocks:true` caller — `DEFAULT_FACT_READERS.readAttempts` is that caller. A row that
  states no clock keeps the key ABSENT (⛔ never `null`). `packages/quay/test/cli.test.mjs` was NOT
  edited: its exact-key assertion still pins the public projection.

### Command exits (all in this worktree, after the develop merge)

- `npx tsc --noEmit -p packages/quay` ⇒ 0 errors.
- `bash scripts/test.sh plugin/test/domain-history-facts.test.mjs` ⇒ exit 0, **26 node:test cases**
  (the original 20 + repair witnesses 11a–11f).
- `node scripts/analysis/domain-history-facts.mjs --check` ⇒ exit 0, **20 passed / 0 failed /
  0 not-evaluated**; the six new arms are `REPAIR-LIFECYCLE`, `REPAIR-UTF8`, `REPAIR-DERIVED`,
  `REPAIR-ROTATION`, `REPAIR-CRITERION-GATE`, `REPAIR-LEGACY-PROJECTION`.
- `--inject-control-failure <c>` for ALL ELEVEN controls (`family-dropped`, `invented-end`,
  `duplicate-identity`, `span-hash`, `unmatched-link`, `lifecycle-blind`, `utf8-boundary`,
  `derived-complete`, `rotation-hidden`, `criterion-gate-blind`, `legacy-projection`) ⇒ exit 1
  each, with EXACTLY ONE arm red — the injected one.
- `bash scripts/test.sh packages/quay/test/cli.test.mjs packages/quay/test/observation.test.mjs` ⇒
  exit 0 (**68 cases**). The legacy `[driver-log-since] AC4 the attempt projection is unchanged`
  regression is GREEN with its assertion unmodified — the failure the previous round died on.
- `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs plugin/test/domain-history-snapshot.test.mjs plugin/test/domain-history-runtime.test.mjs plugin/test/domain-history-task-analysis.test.mjs`
  ⇒ exit 0 (**90 cases**; the anti-rollback set is unchanged).
- `bash scripts/test.sh --for-task gap-domain-history-goal-commit-attempt-facts --allow-thin` ⇒ exit
  0 (**105 cases**), and it includes `packages/quay/test/cli.test.mjs` (`✔ … 13109ms`).
- `node --experimental-strip-types plugin/scripts/import-graph-check.ts` ⇒ PASS
  (`valueSccs=0`, `typeSccs=0`, `reverseEdges=0`; the refreshed L_D reading is in the ADR-007 block).
- `node …/registry-bare-filename-scan.ts --check --root <worktree>` ⇒ exit 0 (PASS).
- `node …/anti-drift-touches-check.ts --task gap-domain-history-goal-commit-attempt-facts --worktree <wt> --merge-target develop`
  ⇒ exit 0 (10 actual file(s), all within the declared Touches).
- `worker-driver.ts --write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written", …
  "developSha":"ace16943a667d26a051531e0113c1bb08eb4fc33"}`.

### What each witness establishes — and what it does NOT

- **I1**: the REAL transition (written by `appendTaskStatusEvent`, returned by
  `readTaskStatusTransitions`) is in the frozen facts with `from/to/kind/at`; an unselected task's
  transition stays out; the absent gate carrier is named per carrier; the fact's bytes re-derive.
- **I2**: `验证失败` with `验` starting at zero-based byte **1048575** (straddling the boundary) and
  at **1048576** reads EXACTLY as `core/gate-event-store.ts#queryGateEvents` does — no U+FFFD — and
  `sha256(raw) === rawHash`.
- **I3**: one valid attempt + one torn line ⇒ session-ref `truncated`, `window.complete:false`,
  `omitted:1` (an upstream ROW, ⛔ not a distinct session), a `derived-incomplete:` diagnostic;
  claiming complete over that source is `facts-derived-coverage-complete`; repairing the torn row
  with a DIFFERENT session id exposes the second reference (count 2, window complete).
- **I4**: an UNCHANGED carrier ⇒ `rotation:null` + complete; a REAL `fs.renameSync` under a REAL
  read ⇒ `rotation:"vanished"`, the records read preserved, `complete:false`, the rotation named;
  blessing it complete ⇒ `facts-rotation-complete`; erasing the diagnostic ⇒
  `facts-rotation-unnamed`; a rename BEFORE the read ⇒ `absent` (never `rotation`).
- **I5**: the criterion-writer event (`item_id`/`pipeline_id` = the AC id, gate `goal`) is
  collected with `basis:"linked-criterion"`, `taskIds` = every frozen task whose `goal_ac` links
  it, and `chain` = [AC id, its goal]; direct-task gate events survive; an unlinked criterion and an
  unselected task stay out; the goal store's own statuses are untouched (`AC-9002/AC-9102` stays
  `active`, the achieved criterion is not turned open).
- **Legacy**: the PUBLIC projection is exactly `ATTEMPT_PROJECTION_KEYS` for a legacy row AND for a
  row carrying the clocks; `attemptClocks:true` exposes only the clocks a row states; the legacy row
  keeps the clock keys ABSENT; the DOMAIN facts read those same clocks from the same reader and keep
  `endedAtBasis` separation.
- ⛔ NOT claimed: model quality, release readiness, full GOAL-932 completion (Q8/Q9 remain); no live
  model call was made; no external repository, task, goal or consumer surface was mutated. The `(root)`
  god-package reading of the domain-history directory stays OPEN (see the ADR-007 block above).

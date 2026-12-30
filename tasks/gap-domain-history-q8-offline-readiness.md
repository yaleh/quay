---
id: gap-domain-history-q8-offline-readiness
title: "Offline domain-history evaluation readiness: grounded codec, rejected
  raw replies, kind validation and full facts"
status: ready
labels:
  - gap
  - defect
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-offline-readiness.test.mjs && node
    scripts/analysis/domain-history-offline-readiness.mjs --check
depends_on:
  - gap-domain-history-public-query-evidence
goal_ac: AC-1107
---
## Proposal

Repair the four Q8-discovered gaps as ONE offline end-to-end readiness deliverable for GOAL-932: grounded reply/codec handling, durable rejected-reply evidence, kind-correct public validation, and full available-fact input. Primary goal_ac is the existing AC-1107 public-contract obligation; this also repairs the existing AC-1104 codec, AC-1103 raw-evidence and AC-1105 fact-consumption boundaries. Do not create or change goal criteria. Keep the original real-evaluation acceptance separate: offline success is not Q8 semantic/model success and not Q9 release evidence.

<!-- dedup-ref --> Mechanism dedup of every parsed open task found only gap-domain-history-real-project-evaluation discussing the failures; that task owns evaluation/evidence, not the packages/ implementation repair. Granularity decision: separate from that parked evaluation, but combine the four repair legs because they meet at the same public generation/frozen-evidence lifecycle and share report-service/CLI/regression fixtures. There is no independent real-model acceptance inside this repair. Preserve all previously completed Q1–Q7 work; do not reopen Q5 or repeat its fixed six counterexamples as current defects. Existing Q8 failure evidence and worktree must be preserved and reused, not discarded or relabelled as successful.

## Plan

1. Reproduce the existing failures offline before repair. The Quay frozen real snapshot carries shared-report-runtime -> authority-aware-snapshot, yet dependency-edge value with Unicode arrow is refused as if the corpus lacked the edge. Independent positive/negative comparison: ASCII arrow with the same endpoints passes; Unicode arrow fails; nonexistent edge fails. Source anchors: task-codec.ts dependency-edge branch and task-prompts.ts synthesis answer shape. Existing wesep invented-label and plantuml absent-section refusals are CORRECT adverse controls, not validator bugs to bypass. Preserve this attribution distinction.
2. Make edge syntax and truth checks distinct. Support the declared arrow formats consistently (at least ASCII -> and Unicode right arrow with whitespace), require exactly two nonempty endpoints, and emit a named parse/format refusal for malformed values rather than a false corpus assertion. A syntactically valid nonexistent edge must still fail. Strengthen the existing prompts/structured reference contract so theme meanings are not invented source labels and citations select actual frozen section references; never silently replace a fabricated label/section to make it pass. If corrective feedback is added, keep the existing bounded retry policy, record every attempt and preserve default zero-retry/zero-model protections. No model/provider switch or live profile edit.
3. Persist the complete returned raw reply for EVERY actual analyzer attempt, including decoder rejection, before retry or failure can discard it. Bind raw bytes/hash, run/shard/attempt, producer identity and refusal to an immutable run-scoped carrier using the existing run store. A rejected answer must not become an accepted shared-cache shard or a published artifact. Preserve failed/cancelled evidence, usage, old rows/readers, and previous eligible latest. Historical missing rejected bytes remain explicitly unavailable; they cannot be reconstructed from a reason string. Exercise process interruption after persistence with offline replies. Use safe scoped readers/paths, not arbitrary filesystem evidence access.
4. Route public report validate by explicit kind/run identity through the SAME domain service and frozen artifact/query/evidence rules. A successful domain artifact must yield an evaluated domain validation, not claims-absent. Wrong/unknown kinds, corrupt/missing frozen bytes, cross-scope substitutions and incompatible run-kind must be named nonpass before claims fallback. Uncollected source, rejected/cancelled/nonterminal runs and integrity/semantic truth remain distinct. Keep legacy claims/default/latest/validate behavior and optional-graph independence. No second generator, role host or report manager.
5. Wire full available facts without reinventing the Q5 collectors. First establish the boundary: the existing Q8 producer calls freezeDomainHistorySnapshot without facts; this does NOT prove the collectors themselves are missing. Reuse collectDomainFacts and existing source readers, freeze fact selection/authority/cutoffs with the accepted task corpus, and pass the same bundle through public planning/run handoff into actual requests and the artifact. If public plan/run needs glue, add it to the existing CLI/service, not a consumer-specific shortcut. Preserve an explicit task-only mode/historical artifacts. Real absence/unsupported/read-failed/rotation/truncation are honest coverage, never forced nonzero counts. Bounded output pages cannot become a silently bounded source corpus. Demonstrate on configured isolated stores with actual temporary git/task/goal/lifecycle/gate/attempt carriers, with complete multi-page enumeration and citations; Cloudpit/session contents are never inputs.
6. Reuse/adopt the already-written Q8 harness and recorded failure evidence from its retained task worktree with provenance (currently branch task/gap-domain-history-real-project-evaluation, head 7cc804daf43043c9ab287ab1992613882b865332). Selectively integrate only its declared checker/producer/attribution/test/evidence files; do NOT merge its entire branch or task/goal metadata. Do not run its producer during this offline task. Preserve the original paid bundles under the authorized project runtimes and retain the prior failure document as immutable historical evidence. New implementation hashes must not be substituted into old run receipts. Historical failures are judged against their original implementation binding; current readiness uses new offline witnesses. Keep the harness portable, small-leaf/reuse discipline, full raw reply replay, and public-command semantics. The producer must acquire the full fact bundle, make a zero-model plan/cost preflight and refuse any live launch until the explicit accepted scope/role/budget matches; model access unavailable is not done.
7. Own scripts/analysis/domain-history-offline-readiness.mjs --check and its node:test witness. Exercise real public command/service paths with preflight-verified exclusive generated OFFLINE launchers, not modelIdentity monkeypatches or fixtures returned as authentic real evaluations. Prove valid generation -> persisted raw replies -> full fact input -> published offline artifact -> public validate/query/evidence, plus all four negative legs. Retain original domain codec/runtime/query/facts/legacy compatibility controls and strengthen the relevant existing checkers; do not loosen their promises. All tests/checkers are build-free and live-model-free. A real build, if required to provide test artifacts, is a separate real build step, not inside tests or checker validation.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs` exits 0 with nonzero cases. Real shipping codec accepts the SAME actual frozen dependency with ASCII and Unicode arrow, rejects malformed/multi-endpoint syntax by a format reading and rejects nonexistent edges by a factual reading. Invented member labels, nonexistent section refs, wrong hashes/scope and altered relation meanings still fail; fixtures are explicitly diagnostic-derived where historical refused raw bytes are absent.
  - evidence: witness 1a/1b/1c/1d/1e. The edge is read from THIS checkout's own files `tasks/gap-domain-history-shared-report-runtime.md` → `tasks/gap-domain-history-authority-aware-snapshot.md` (frontmatter `depends_on`), never hand-written. ASCII `->`, Unicode `→` and spaced spellings are ALL accepted; multi-endpoint / half edge / no arrow / undeclared `⇒` read `answer-edge-syntax-invalid` while a reversed or absent edge reads `answer-theme-basis-mismatch` (two different codes). `plugin/test/fixtures/domain-history-q8-refusal-cases.json` states in its own provenance that historical rejected bytes were NEVER persisted and each case is DIAGNOSTIC-DERIVED. Invented member label → `answer-unlabelled-member`, nonexistent section → `answer-missing-ref`, wrong hash → `answer-excerpt-mismatch`, cross-scope → `answer-cross-scope-ref`, rewritten relation note → `answer-relation-drift`.
- [x] `bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs` exits 0. A generated offline caller returning a contract-invalid answer leaves exact immutable raw bytes/hash and attempt/refusal/producer linkage on disk before retry/failure, recoverable after interruption with accurate usage. Such bytes are never accepted shared-cache hits, report publication or latest movement. Old attempt rows, successful reply replay and cancel/failure terminals remain compatible.
  - evidence: witness 2a–2e. New carrier `report/run-store/analyzer-attempts.ts`: `.quay/reports/runs/<runId>/analyzer-attempts/<shard>--e<execution>-a<attempt>.json`, written BEFORE the retry decision and re-read from disk with a re-derived digest. 2a asserts the exact bytes, `rawHash = sha256(bytes)`, attempt/execution, producer (kind/schema/codec/prompt/model/plan), `answer-malformed-json`, and usage 1 invocation / 100 tokens, joined to the SAME ledger row. 2c kills a REAL child process between attempt 1 and its retry: attempt 1's bytes survive and the ledger keeps its spend. 2d shows a retried shard keeping BOTH attempts while the ACCEPTED one populates the shared cache the resume path reads. 2b asserts no shard cache entry, no `analyzer-report.json`, and no latest movement came from the refused bytes. 2e proves the record is immutable and digest-bound (hand-edit ⇒ `unreadable`; different re-write ⇒ named throw).
- [x] `bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs` exits 0. Actual public domain plan/run/validate/query/evidence on an isolated configured workspace works without a graph or Cloudpit. Validate is evaluated over the domain artifact and frozen source; unknown kind, mismatched run kind, forged evidence and corrupt/missing frozen bytes are named nonpass. Legacy claims/default/latest validation remains unchanged.
  - evidence: witness 3a–3f. `report plan --kind domain-history --out <file>` (CLI) → `prepareReportRun`/`executeReportRun` with a GENERATED OFFLINE launcher → CLI `validate/query/evidence`. 3a: `validate --kind domain-history` is `evaluated:true`, `nonpass:null`, `binding.state:"bound"`, every evidence id verified. 3b: unknown kind exit 2 `unknown-kind`; a claims run validated as domain exit 1 `run-kind-mismatch`. 3c: an artifact RE-SEALED so its own reportHash still re-derives, carrying a rewritten span, reads `forged-evidence` (exit 1). 3d: a corrupt frozen artifact exits 1 (`frozen-bytes-corrupt`) while a MISSING one exits 3 (`frozen-snapshot-absent`) — different readings. 3e: `query task/theme/member/relation/fact/evidence` and `evidence <id>` all pass with no `.archguard` directory present. 3f: legacy claims validate keeps `quay-report-validate/v1` and `latest` is unchanged.
- [x] `bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs` exits 0. Existing collectors supply all five available non-task fact families plus tasks through the accepted public generation path; captured actual requests and persisted citations consume them, source coverage/counts/cursors re-derive over more than one page, and source/derived incompleteness remains explicit. The Q8 producer uses the same factful frozen handoff; its no-launch preflight is tested with an offline launcher and cannot initiate a paid invocation by default in this task.
  - evidence: witness 4a–4e. `semantic/domain-history/collection-service.ts` is the ONE generation service; `report plan --kind domain-history` and the producer both call it. 4a: `goal, commit, event, attempt, session-ref` all `evaluated-nonzero` with real counts, plus 3 frozen tasks; the bundle re-derives and is INSIDE the manifest address. 4b: every captured request prints the five-family roster and the reduce prints fact raw bytes; persisted fact citations re-derive via `report evidence` (`frozen.kind === "fact"`). 4c: the goal family spans 2 pages, the pages CHAIN by cursor, `recordCount` is the corpus (not the page), and the last page says `hasMore:false`. 4d: `--no-facts` carries no `facts` key and is a DIFFERENT manifest hash + input hash. 4e: the producer preflight records `modelCalls:0`, `launchAuthorized:false`, the offline launcher's sha256 with `executed:false`, mints no run and moves no pointer; `--preflight --launch` exits 2 (`preflight-cannot-launch`); a DEFAULT invocation (no flag) is plan-only.
- [x] `node scripts/analysis/domain-history-offline-readiness.mjs --check` exits 0 only on actual offline mechanism executions/carrier readings for the four legs. Named controls for false edge acceptance, rejected-raw loss, claims-fallback validation and fact-family omission each make the corresponding arm nonpass. Existing domain-history task-analysis/runtime/facts/query checkers retain their original adverse controls; no file-existence or copied receipt can satisfy readiness. No real-model or release success is asserted.
  - evidence: `--check` → `4 passed, 0 failed, 0 not-evaluated`, exit 0, arms CODEC-GROUNDED / REJECTED-RAW / DOMAIN-VALIDATE / FACTFUL-COVERAGE. Each of the four `--inject-control-failure` runs exits 1 and reddens ONLY its own arm (CODEC-GROUNDED, REJECTED-RAW, DOMAIN-VALIDATE, FACTFUL-COVERAGE respectively) with the CONTROL arm green — witness 5b. Every arm IMPORTS and RUNS the shipping modules over mkdtemp workspaces; the receipt in `docs/evidence/domain-history-offline-readiness.json` is a RECORD of a run, and the exit code comes from the live execution, ⛔ never from the file's presence. The existing `domain-history-task-analysis.mjs` checker was STRENGTHENED (two new edge controls: malformed ⇒ `answer-edge-syntax-invalid`, Unicode ⇒ fact reading) and still passes 17/17 arms with 24 adverse cases; its runtime/facts/query siblings still pass. No arm asserts model or release success.

## Definition of Done

- [x] Evidence records source revision, original counterexamples and discriminating controls, exact offline launcher identity, frozen task/fact scopes/hashes, rejected and accepted raw reply carriers, public validation/query/evidence results and command exits. Original paid failed runs are preserved with their old source/producer binding, never overwritten or fabricated into full raw replay.
  - evidence: `docs/evidence/domain-history-offline-readiness.{json,md}` (branch/head, implementation digest + its inline `digestRecipe` so the reading is re-derivable rather than trusted, 4 arms, 4 control runs with exits, offline launcher identity `offline-launcher:generated`, limitations); `docs/evidence/domain-history-q8-baseline-refusals.{json,md}` pins the ORIGINAL task/branch/head `7cc804daf…` and the ORIGINAL implementation digest, copied verbatim with the note that new hashes are not substituted. Historical rejected bytes are stated UNAVAILABLE, not reconstructed.
- [x] Implementation, hermetic node:test witnesses and criterion run through the existing driver and genuine fan-in with no new directory/type cycles, global policy/model configuration change, second report engine, Cloudpit dependency, live models or nested build tests. All required offline acceptance genuinely passes; unmeasured architecture axes are named, not invented.
  - evidence: `tsc -p tsconfig.json --noEmit` clean. No new directory cycle: `collection-service.ts` does not import `report/`, and `domainSnapshotFrozenSource` is ONE definition living in `semantic/domain-history/snapshot.ts` (the artifact's own module) with `report-service.ts` RE-EXPORTING it. That placement is the executable layering claim, not a prose one: the develop-side guard `packages/quay/test/domain-history-layering.test.mjs` (added after this branch forked) first read L1 (the new `collection-service.ts` was unclassified ⇒ silently outside the guard) and L2 (`analyzer.ts`, PRIMITIVES, imported `./snapshot.ts`, DERIVE — an upward edge) in this branch's tree; both are now fixed structurally rather than by relaxing the guard — the builder moved DOWN to `snapshot.ts` (which needs only `type AnalyzerFrozenSource`, a legal derive→primitives edge) and `collection-service.ts` is declared `surface` (imports facts/snapshot/analyzer; imported by nobody inside the directory). The guard now passes 8/8 including its fixture arms (upward edge / same-layer cycle / unclassified file each still take it false). No provider/model/profile/config change; no second report engine; no Cloudpit/graph input; no live model in any test or checker; `dist` was produced as a SEPARATE real build step (`build-dist.mjs` ×2 + `sync-vendor --sync-dist`), never inside a test.
- [x] The retained evaluation tooling is made available without discarding its failed-run evidence; source ready, offline-ready, real evaluated and released remain independent. The repaired producer can preflight the next bounded Q8 evaluation with declared roots/IDs/exclusions, fact coverage, model/config identity, context/output/retry/wall protection and estimate. This task never launches that paid evaluation, completes Q8/Q9, or weakens their AC/DoD.
  - evidence: the six retained files are adopted VERBATIM (`domain-history-real-evaluation.mjs`, `-produce.mjs`, `domain-history-refusal-attribution.mjs`, `domain-history-evaluation-checker.test.mjs`, and both `docs/evidence/domain-history-real-evaluation.*`); its witness passes 16/16 in this worktree. Its `IMPLEMENTATION` arm now reads drift BY DESIGN (the historical receipt is pinned to the pre-repair code) and is deliberately ⛔ not used as readiness. The producer preflights with declared roots/selection, the ACCEPTED budget, fact coverage and launcher identity, and no invocation in this task reached `--launch`.

## Architecture axis (ADR-007)

- L_D / L_G (archguard): 未测量
该轴仍暗,理由: archguard MCP 未连接（ToolSearch 对 archguard_detect_cycles / archguard_summary 返回零结果 —— 硬规则 10 所述的真故障信号），因此没有 L_D/L_G 的数值读数；环与度均未测量。本轮唯一可执行的替代读数来自新落地的文件级分层守卫 `packages/quay/test/domain-history-layering.test.mjs`（L3 = 目录内文件级 SCC 为空，arm 2 实测通过，8/8）—— 那是文件级无环，⛔ 不是 archguard 的包级 L_D/L_G，故本轴仍记为未评估。

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/facts.ts
- packages/quay/src/semantic/domain-history/snapshot.ts
- packages/quay/src/semantic/domain-history/collection-service.ts (new)
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-readings.ts
- packages/quay/src/report/domain-validation.ts (new)
- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/run-manifest.ts
- packages/quay/src/report/run-store/model-shards.ts
- packages/quay/src/report/run-store/analyzer-attempts.ts (new)
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/semantic/domain-history/capabilities.ts
- packages/quay/test/domain-history-layering.test.mjs
- plugin/test/domain-history-offline-readiness.test.mjs (new)
- plugin/test/fixtures/domain-history-q8-refusal-cases.json (new)
- plugin/test/domain-history-task-analysis.test.mjs
- plugin/test/domain-history-runtime.test.mjs
- plugin/test/domain-history-cli.test.mjs
- plugin/test/domain-history-facts.test.mjs
- scripts/analysis/domain-history-offline-readiness.mjs (new)
- scripts/analysis/domain-history-task-analysis.mjs
- scripts/analysis/domain-history-runtime.mjs
- scripts/analysis/domain-history-query.mjs
- scripts/analysis/domain-history-facts.mjs
- scripts/analysis/domain-history-real-evaluation.mjs (new)
- scripts/analysis/domain-history-real-evaluation-produce.mjs (new)
- scripts/analysis/domain-history-refusal-attribution.mjs (new)
- plugin/test/domain-history-evaluation-checker.test.mjs (new)
- docs/evidence/domain-history-real-evaluation.json (new)
- docs/evidence/domain-history-real-evaluation.md (new)
- docs/evidence/domain-history-q8-baseline-refusals.json (new)
- docs/evidence/domain-history-q8-baseline-refusals.md (new)
- docs/evidence/domain-history-offline-readiness.json (new)
- docs/evidence/domain-history-offline-readiness.md (new)
- tasks/gap-domain-history-q8-offline-readiness.md

## Filing boundary

Create todo, parent null, labels gap/defect/domain-history, goal_ac AC-1107, depends_on only the already completed public-query task. All checkboxes start unchecked. The same-session human authorized offline repair before more model expenditure and conditional Q8 recovery. Do not interpret that as permission to change provider/model profiles, call models inside this repair, publish a release or waive any current Q8 failure. No external task IDs or reverse dependency on the evaluation are introduced.

## Blocker

**2026-12-30T17:41:16.137Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: unclassified module(s): assign each to a layer in LAYERS (base/primitives/derive/surface/task) — an unlisted file is silently outside this guard [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/domain-history-layering.test.mjs,packages/quay/test/domain-history-layering.test.mjs,packages/quay/test/domain-history-layering.test.mjs changed=-]
- run_id：wk-prod-anchor
- 已在本轮修复（结构修复，⛔ 非放宽守卫）：`domainSnapshotFrozenSource` 下移到 `semantic/domain-history/snapshot.ts`（derive），`analyzer.ts` 不再 import `./snapshot.ts`（消除 primitives→derive 上行边）；新增的 `collection-service.ts` 在守卫的 LAYERS 里声明为 surface。`node --test packages/quay/test/domain-history-layering.test.mjs` 8/8 通过（含三条取假 arm）。

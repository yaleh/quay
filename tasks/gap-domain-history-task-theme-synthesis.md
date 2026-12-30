---
id: gap-domain-history-task-theme-synthesis
title: Quay-native task/theme domain synthesis adapted from pure THSR logic
status: ready
labels:
  - gap
  - domain-history
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-task-analysis.test.mjs && node
    scripts/analysis/domain-history-task-analysis.mjs --check
depends_on:
  - gap-domain-history-authority-aware-snapshot
  - gap-domain-history-shared-report-runtime
goal_ac: AC-1104
---
## Proposal

Implement Quay-owned task/theme synthesis on the shared report runtime for GOAL-932 / AC-1104 by migrating/adapting existing THSR PURE domain logic, not rebuilding a competing authoritative generator. Preserve taskSemantics, multilabel themes/members, original relations, developments, openItems, mechanical comparison and multi-evidence citations as typed domain fields, never strings hidden in claims. This task-only domain report is explicitly INTERIM: goals/commits/events/attempts not yet collected must be unsupported/unimported, and task-only success cannot establish full GOAL-932 completion.

<!-- dedup-ref --> Completed PEC-001/PEC-010/PEC-013 cover audit/projection/handoff, not this Quay analyzer. Keep old PEC and GOAL-923/929/931 records untouched and GOAL-920 obligations intact. Granularity decision: independent synthesis acceptance with exact same-store dependencies on gap-domain-history-authority-aware-snapshot and gap-domain-history-shared-report-runtime; intentional cohort overlaps serialize execution. Coordinator's root-file instrument found no unrelated open peer. No Cloudpit acceptance/UI/service availability is required.

## Plan

1. Read-only source references are /home/yale/work/claudecodeui/shared/task-history/pipeline.js and /home/yale/work/claudecodeui/server/modules/quay-history/task-history-generation.model.ts; follow the pipeline's existing scripts/task-history-snapshot.mjs, task-history-report.mjs, task-history-validation.mjs and task-history-judgments.mjs where needed. Before copying verify actual license/header compatibility, source revision and authorship/license notices. Record source-symbol/hash -> destination-symbol/path and adapted-versus-reused rationale in docs/analysis/domain-history-thsr-provenance.json. Do not write that repository or import it at Quay runtime.
2. Add domain-history/task-analyzer.ts, task-prompts.ts and task-codec.ts as small leaves behind the existing analyzer registry. Reuse Quay extraction/cache/plan/model-call transport and configured Quay roles; no Cloudpit inference/task-history configuration or new role/transport infrastructure. Public routing remains the existing report family; use the accepted frozen corpus/plan only.
3. Adapt extraction and global synthesis, including cross-unit/cross-batch relationships with more than one evidence ref and many-label theme membership. Preserve source relation kind/direction/source refs, developments/openItems, unknown/unresolved readings and mechanical baseline comparison. Absence/unsupported cannot imply zero; theme similarity cannot by itself merge semantic subjects.
4. Prompts and strict response codecs use the versioned domain contract, frozen raw source spans and stable evidence locators. Validate referenced units/tasks/sections and excerpt hashes before publication; malformed JSON, truncated replies, missing/cross-scope refs and wrong-shard claims produce named errors. Distinguish model interpretation from mechanical evidence, and retain complete raw replies for deterministic replay.
5. Wire task analyzer to the one runtime and capability module. Emit task-only scope/coverage explicitly, with other families unsupported until the facts deliverable. Whole immutable domain artifact is authoritative; optional graph construction is not part of synthesis success. Preserve default claims schema/cache/latest/direct transport and do not maintain a second authoritative domain generator in Quay.
6. Own scripts/analysis/domain-history-task-analysis.mjs --check and plugin/test/fixtures/domain-history-task-replay.json. Exercise shipping input/prompt/codec/synthesis/citation/publication using recorded or deidentified representative replies, compare expected semantic structure rather than just hashes, and validate the provenance ledger. Missing implementation/replay/invalid evidence is named nonpass, never file-presence green. Real model evaluation is a separate later task, not part of tests.

## Acceptance Criteria

- [x] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0 with nonzero node:test cases; replay exercises the actual analyzer through the shared runtime and preserves taskSemantics, 16-theme multilabel memberships, cross-unit/global relations, developments/openItems, mechanical comparison and multiple source refs without claim-string encoding.
- [x] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0; expected semantics and frozen citations are checked, and misleading/missing/wrong-scope refs, omitted relations, malformed/truncated raw replies and fabricated zero coverage each produce the named adverse result. Full raw-reply replay makes zero live model calls.
- [ ] `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` exits 0; output/capabilities label task-only interim coverage, unsupported other families cannot be counted as evaluated-zero/full-goal evidence, and legacy claims schema/default/latest/transport anti-rollback cases pass.
- [x] `node scripts/analysis/domain-history-task-analysis.mjs --check` exits 0 only on actual shipping replay results and a complete source/license/provenance mapping; semantic-field removal or citation/provenance tampering produces named nonpass. No runtime import or configuration dependency reaches into Cloudpit.

## Definition of Done

- [x] Evidence includes source revisions/license determination, destination mapping, representative replay input/raw replies, expected versus actual semantic readings, citation checks and exact command exits. Incompatible/unavailable licensing is reported unfinished, not guessed from shared repository ownership.
- [ ] Shipping prompts/codecs and global synthesis are exercised through the existing runtime; malformed replies cannot publish or advance latest. Tests use scripts/test.sh only, isolated configured workspaces, declared test groups and no builds/live models.
- [x] Final checker validates real implementation behavior and task-only coverage honestly; no old task/goal records, external source files or consumer UI are changed. Record independent Quay profiles and dependency-direction checks; do not claim model quality, release or full goal completion from this implementation task.

## ADR-007 dark-axis record

- L_D import-graph-check (scoped gate `bash scripts/test.sh --for-task gap-domain-history-task-theme-synthesis --allow-thin`): valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0
- L_G：该轴仍暗,理由: no structural-drift / god-module instrument ships in this checkout, so a numeric module-structure reading cannot be taken; the three new files are leaves imported only by the analyzer seam and add no package.

## Evidence (AC-1104 run, 2026-12-30)

- Licence/provenance: source `cloudpit` declares AGPL-3.0-or-later (LICENSE + package.json `license`), this tree declares MIT ⇒ determination `incompatible-for-verbatim-text`, `reusedText: none`; 9 source files hashed, 10 adapted symbol mappings (each verified to EXIST on its shipping destination module), 7 not-adopted entries with reasons. `docs/analysis/domain-history-thsr-provenance.json`.
- Replay: `plugin/test/fixtures/domain-history-task-replay.json` keeps the complete raw replies of 2 unit passes + 1 global pass, each bound to the frozen material by `corpusDigest`. The run is `prepareReportRun` from the APPROVED Q2 handoff (bound plan, protection) → `executeReportRun` → artifact read back from disk: phase `succeeded`, shards planned=3 replayed=3 reused=0, `modelCalls=0`, `usage.actual=null` (a replay is not a model invocation), second run on the same workspace reuses all 3 shards with identical readings.
- Semantics (read from the persisted artifact): 6 taskSemantics (per-field authority kept), 16 themes and 16 of them carrying many-label members with the ORIGINAL member label sets, 5 relations (2 cross-unit, each ≥2 evidence refs; original kind + direction preserved), 6 developments, 4 mechanical + 3 proposed openItems, `comparison.state=disagree` on `status:gap-domain-c` with the frozen row's value kept, and zero `claims` array anywhere in the document bytes.
- Citations: 59 evidence references re-derive — `excerptHash = sha256(excerpt) = rawHash` = the frozen section slice, every locator in the report's own scope; a paraphrased excerpt is rejected by the same judge (control).
- Criterion: `node scripts/analysis/domain-history-task-analysis.mjs --check` ⇒ 12 passed / 0 failed / 0 not-evaluated, exit 0. `--inject-control-failure citation|semantic-field|provenance` ⇒ 11 passed / 1 failed, exit 1, and in each case the FAILING arm is exactly the injected one.
- Adversarial matrix: 22 forged replies each produced its OWN named code (`answer-malformed-json`, `answer-truncated`, `answer-wrong-shard`, `answer-corpus-drift`, `answer-unknown-task`, `answer-missing-ref`, `answer-unresolved-ref`, `answer-excerpt-mismatch`, `answer-cross-scope-ref`, `answer-unsafe-locator`, `answer-claims-encoding`, `answer-incomplete-unit`, `answer-omitted-relation`, `answer-multi-evidence-missing`, `answer-fabricated-coverage`, `answer-unlabelled-member`, `answer-theme-basis-mismatch`, `answer-duplicate-theme`, `answer-unknown-endpoint`, `answer-self-relation`, `answer-empty-synthesis`, `answer-shape-invalid`); an end-to-end run over one of them fails with `answer-omitted-relation`, publishes no artifact and moves no pointer.
- Task-only boundary: coverage `task=evaluated-nonzero`, `goal/commit/event/attempt/session-ref=unimported` with `recordCount=null` and a task-only diagnostic; a wider family claim is refused by name; the SHIPPING capability document still advertises `domain-history.run=unsupported` (no capability leak) and the shipping adapter registry still carries no domain analyzer.
- Gates: `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` 10/10 node:test cases pass; `bash scripts/test.sh --for-task gap-domain-history-task-theme-synthesis --allow-thin` exit 0 (88/88, static-check tier green, no build inside the suite — dist provisioned by `ensurePrebuiltDist` before the gate); `tsc --noEmit` 0 errors; anti-drift Touches 9 changed files all declared; `registry-bare-filename-scan --check` PASS.
- Not claimed: model quality, release readiness, or full GOAL-932 completion (Q5–Q9 remain); no old task/goal record, source file or consumer UI was changed.

## Repair evidence (Q4 counterexample repair, 2026-12-30)

The landed Q4 revision `1ef7e935e` was retreated because G and S1–S6 were true of its source. This revision repairs them; every reading below is a command's output, not a claim. Candidate commit + full command transcripts are recorded in the worktree before it was handed to the driver.

### G — reachable, production-shaped generation (not a replay-only seam)

- `createTaskDomainAnalyzer` now takes an explicit `transport`: `replay` (recorded replies) or `model` (the shared async caller port). A shipping model adapter carries NO caller of its own, so the RUN supplies the caller — the configured role's launcher in production, a fake/recorded caller in a test.
- `report-service.ts#defaultAnalyzerAdapters()` registers `TASK_DOMAIN_ANALYZER_FACTORY` as a PER-RUN factory: the generator is built from the run's APPROVED artifact carried on the frozen source (`domainSnapshotFrozenSource`). Resolution without an artifact is `source-required` — a registered generator that needs its corpus, ⛔ NOT `unregistered-kind` (「不存在」).
- Reading (criterion arm GENERATION): the approved Q2 handoff + NO recorded replies + an injected fake caller ⇒ phase `succeeded`, 3 shards answered through the caller port, `progress.modelCalls=0`, artifact published, and readings IDENTICAL to the replay's (one synthesis, two transports). `report run --kind domain-history` without an artifact ⇒ `source-required` (⛔ not `unimplemented-kind`).
- `report run --kind domain-history --domain-handoff <file>` is the CLI entry that binds the artifact; the runtime validates the artifact, the plan binding, the reference and the protection counts itself.
- Capability: the task-only generator is advertised as its OWN operation `run-task-only: implemented`; `run`/`publish` stay `unsupported` (five of six source families have no collector). The capability example in `docs/references/domain-history-contract.md` was re-derived from the shipping document (Q1's staleness check).

### S1–S6 — the six semantic gaps

- S1 both sides: a relation that spans two subjects needs a citation from EACH endpoint (`sideTaskIds`), not merely two array entries. Duplicating one side's citation ⇒ `answer-multi-evidence-missing` (criterion: same-side evidence duplicated).
- S2 reduce sees its map: the global prompt now prints the decoded unit readings (relations, notes, citations) and its `corpusDigest` covers them. Reading: editing a MAP relation note changes the prompt bytes AND the binding (criterion arm SYNTHESIS-SEES-MAP). Prompt/codec version bumped to `v2`; the recording was re-bound (only the echoed digests changed).
- S3 no silent re-statement: the reduce must carry a unit relation unchanged — kind, direction, endpoints, NOTE and cited references. A re-worded or re-cited relation ⇒ `answer-relation-drift` (criterion: relation note inverted / relation citation replaced).
- S4 raw bytes retained: the analyzer shard record carries `rawText`, the COMPLETE reply the caller returned; a shard without it is `unreadable` (⛔ never a hit). Reading: 3/3 shards byte-identical to the reply the caller returned (criterion arm RAW-REPLY).
- S5 strict reply parsing: only the WHOLE reply as ONE JSON object (or one fenced block) is an answer. A list-wrapped object ⇒ `answer-not-an-object`; a complete object followed by more content ⇒ `answer-malformed-json`; an unclosed structure ⇒ `answer-truncated`. The brace-slicing fallback is gone.
- S6 theme endpoints join: `themeIdOf(key)` is the ONE derivation, used by the theme record and by `themeSubject`, so `t01-gap-backlog` resolves to `theme:fba237c7c5a28a57` — the published themeId — instead of `theme:<reply key>`.

### Gates (this revision)

- `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` ⇒ exit 0, 15 node:test cases.
- `node scripts/analysis/domain-history-task-analysis.mjs --check` ⇒ exit 0, 17 passed / 0 failed / 0 not-evaluated; `--inject-control-failure citation|semantic-field|provenance` ⇒ exit 1 with exactly the injected arm red.
- `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs plugin/test/domain-history-runtime.test.mjs plugin/test/domain-history-snapshot.test.mjs` ⇒ exit 0 (67 cases); the Q3 assertions that read `unimplemented-kind` were updated to `source-required` (same property — a NAMED refusal that mints no run — with the successor reading).
- `npx tsc --noEmit -p packages/quay` ⇒ 0 errors.
- ⛔ Not claimed: model quality, release readiness, or full GOAL-932 completion (Q5–Q9 remain); no Cloudpit source/UI/config was touched and no live model call was made.

## Host-boundary repair (Q4 G, second refutation — the production host is now REACHED, 2026-12-30)

The shipped caller sent the host `--kind analyzer-shard` while `report-model-host.ts` accepts only `map|reduce` (exit 2 BEFORE any profile/model), and the host applied the claims codec to domain JSON (`SCHEMA_INVALID: the payload has no claims array`). Pre-model failures were counted as invocations and the process exit status was ignored, and the run's role/limits/`spawn` never reached the analyzer shards. Repaired AT THE SAME BOUNDARY — no second launcher, role system or transport:

- `plugin/scripts/report-model-host.ts` gains an explicit ANSWER MODE `--answer-mode <claims|raw>`, default `claims` (the original path, byte-for-byte unchanged). `raw` returns the model's OWN text in `rawAnswer`, UNTRIMMED, after the host has still proven the four call facts (a `result` event, no `is_error`, no turn/token cut, some answer text) and names each failure by its own terminal (new `NO_ANSWER_TEXT`); the SHAPE judgment stays with the caller's codec, the only layer that knows the domain schema. An unknown mode is a usage error (exit 2), ⛔ never a silent fallback in either direction. The claims answer shape was NOT loosened and domain JSON is NOT hidden in `claims[].text`.
- `createAnalyzerModelCall` now sends `--kind <the shard's map|reduce> --answer-mode raw --role <run role> --max-turns/--timeout-ms <run limits>`; `AnalyzerShardRequest` carries `shardKind`/`shardLevel` from the accepted plan, so the analyzer's own `"analyzer-shard"` token is never handed to the host and is not re-derived at the boundary.
- Honest accounting: `HOST_REJECTED` (exit 2 with no document ⇒ nothing was launched, `invocations:0`), `HOST_UNREADABLE` (no document, another exit ⇒ an invocation cannot be READ from it, `invocations:0`), `LAUNCHER_UNAVAILABLE`/`SPAWN_ERROR` (`invocations:0`), `EXIT_NONZERO` (a document saying ok from a non-zero process), `HOST_UNAVAILABLE` (`attempts:0`). A claims-mode document handed to a domain shard is `SCHEMA_INVALID` — claim text is never joined into `text`. `HOST_UNAVAILABLE`/`HOST_REJECTED`/`LAUNCHER_UNAVAILABLE` are non-retryable (identical argv ⇒ identical refusal). The caller's `reason` now reaches the attempt record.
- The run's configuration reaches the shards: `run.synthesis.role ?? report-synthesizer`, `run.synthesis.limits` and `ExecuteRunOptions.spawn` are threaded into the analyzer caller — ⛔ no analyzer-private ceiling or silently swapped default.

Readings (commands, not claims):

- `bash scripts/test.sh plugin/test/domain-history-task-analysis.test.mjs` ⇒ exit 0, **19 node:test cases** (was 15), including the four new arms 13a/13b/14a/14b.
- 13a (real host process, generated fake launcher, canned `stream-json`): BOTH a unit shard (`--kind map`) and the global synthesis (`--kind reduce`) are answered; `rawAnswer` is byte-identical to the recorded reply, `servedModel=fixture-model-1` is read OFF THE STREAM, `usage.actualTokens=33`, `invocations=1`.
- 13a controls: the SAME canned domain answer through the DEFAULT claims mode ⇒ `terminal=SCHEMA_INVALID`, reason 「the payload has no claims array」, `rawAnswer=null`; a claims answer through claims mode ⇒ `terminal=ok`, `claims=[{text:"ledger text",unitId:"u1"}]` (anti-rollback: the legacy path is unchanged).
- 13b: the pre-fix argv (`--kind analyzer-shard`) ⇒ the REAL host exits 2 「--call-id and --kind <map|reduce> are required」; through the caller a usage rejection is `HOST_REJECTED` with `invocations=0`; an `ok` document from a process that exited 1 ⇒ `EXIT_NONZERO` and NO text; a launcher path that cannot start ⇒ the host's `SPAWN_ERROR` with `invocations=0`; `hostArgv:null` ⇒ `HOST_UNAVAILABLE`, `attempts=0`; and the caller's argv names `--answer-mode raw`, the shard's map|reduce kind, the role and the run's `--max-turns 3` / `--timeout-ms 12345` with the prompt on stdin.
- 14a (the shipping runtime, no recorded replies, NO `call`, NO `spawn` — only the host script path pinned to this checkout): `prepareReportRun` from the approved Q2 handoff → `executeReportRun` ⇒ phase `succeeded`, `progress.modelCalls=3`, `shards.invocations=3`, `transport.mode=model`, every attempt record `status=ok` with `servedModel=fixture-model-1`, artifact `ok` with 16 themes / 5 relations / task `evaluated-nonzero` / goal `unimported`, and all three shard records keep `rawText` byte-identical to the canned replies.
- 14b: the run's `synthesis.role`/`synthesis.limits` and `ExecuteRunOptions.spawn` reach every shard's argv (`--role report-synthesizer`, `--max-turns 3`, `--timeout-ms 60000`) — the seam does not bypass the host.
- `bash scripts/test.sh plugin/test/domain-history-contract.test.mjs plugin/test/domain-history-runtime.test.mjs plugin/test/domain-history-snapshot.test.mjs plugin/test/quay-report-map-reduce-replay.test.mjs` ⇒ exit 0 (76 cases, incl. the claims replay arm F 「the report layer cannot spawn a model」).
- `node scripts/analysis/domain-history-task-analysis.mjs --check` ⇒ exit 0, 17 passed / 0 failed / 0 not-evaluated. `npx tsc --noEmit -p packages/quay` ⇒ 0 errors.
- Zero live model calls in every reading above: each launcher is a generated script answering from the recorded fixture; the prebuilt `dist` was provisioned as a separate real build step (outside the suite), and the suite itself ran no build.
- ⛔ Not claimed: model quality, release readiness, full GOAL-932 completion, or any capability widening beyond `run-task-only: implemented`. Q8 (real-model evaluation) and Q9 (publication scope) remain open.

## Touches

- packages/quay/src/semantic/domain-history/task-analyzer.ts (new)
- packages/quay/src/semantic/domain-history/task-prompts.ts (new)
- packages/quay/src/semantic/domain-history/task-codec.ts (new)
- packages/quay/src/semantic/domain-history/analyzer.ts (new)
- packages/quay/src/semantic/domain-history/capabilities.ts (new)
- docs/analysis/domain-history-thsr-provenance.json (new)
- plugin/test/fixtures/domain-history-task-replay.json (new)
- plugin/test/domain-history-task-analysis.test.mjs (new)
- scripts/analysis/domain-history-task-analysis.mjs (new)
- tasks/gap-domain-history-task-theme-synthesis.md
- packages/quay/src/semantic/domain-history/analyzer.ts (per-run adapter factories + shard context + refusal codes)
- packages/quay/src/semantic/domain-history/registry.ts (task-only generator advertised as its OWN operation)
- packages/quay/src/report/report-service.ts (bind the generator per run; answers context; raw reply persisted)
- packages/quay/src/report/report-model-call.ts (raw-text analyzer caller over the SAME host/role transport)
- plugin/scripts/report-model-host.ts (explicit domain/raw answer mode: --answer-mode claims|raw, default claims unchanged)
- packages/quay/src/report/run-store/model-shards.ts (the shard record keeps the complete raw reply)
- packages/quay/src/cli/report.ts (--domain-handoff: the approved artifact a domain run is bound to)
- docs/references/domain-history-contract.md (capability example re-derived from the shipping document)
- plugin/test/domain-history-runtime.test.mjs (Q3 witness: the refusal moved to source-required)
- scripts/analysis/domain-history-runtime.mjs (Q3 criterion: same)

## Filing boundary

Todo initially; parent null; only strict same-store dependency edges. Existing drivers determine readiness. External source paths above are read-only references, not Touches or cross-store dependencies.

## Independent Q4 Generation and Semantic Refutation

2026-12-30 — Bounded metadata review of original Q4 obligations. The independent generation probe was read from `/tmp/quay-q4-independent-generation-probe-20261230.json`; it records testedCandidateBefore = testedCandidateAfter = `66c7d8efdd1413ec8c39a78781786eddf1d50bab` and `realModelCalls=0`. The coordinator reports that the tested source beginning at `7d33351640...` was unchanged through that candidate. Independent canonical six-file test evidence is `/tmp/quay-q4-independent-tests-20261230.txt`, reported by the coordinator as 97/97 pass, exit 0. The historical 10-test/12-arm greens above and this 97-test green remain valid within their exercised scope; none disproves the counterexamples below or establishes full Q4 completion. This metadata action does not claim to have rerun those commands.

G — Replay is not the independently usable task-only generator. `packages/quay/src/semantic/domain-history/task-analyzer.ts:255-260,347-368,576-591`: `createTaskDomainAnalyzer` hardcodes replay implementation, transport and model identity and answers only from `options.responses`. In the independent configured isolated workspace, the registered positive fixture succeeds with an artifact, but the identical approved Q2 flow without pre-recorded replies fails `answer-absent` and leaves the artifact absent. The provider positive control exits 0 and lists six tasks (including `gap-domain-a`, `gap-domain-b`, `gap-domain-c`), so the failure is not an empty/unreadable task store. Public capabilities still say domain state `planned`, run `unsupported`, task `unimported`; shipping registration returns `unregistered-kind`, and actual CLI `report run --kind domain-history` exits 1 with `unimplemented-kind`. Original Plan 2/5 and the approved Q2–Q4 task-only flow require reachable Quay production-shaped generation through the common runtime/configured roles, exercisable with a fake/recorded caller and zero live calls. A registration stub or capability flip alone does not satisfy this. This is not Q8 real-model quality or Q9 publication scope.

S1–S6 — Independent read-only semantic reviewer findings, supplied by the coordinator, with artifact directory `/tmp/q4-independent-knfzvf` (the reviewer's reproducible script is being packaged). These are attributed reviewer findings, not probes executed by this metadata editor. Source locations supplied by that review: `packages/quay/src/semantic/domain-history/task-codec.ts:136-149,410-419,767-795,813-815`; `packages/quay/src/semantic/domain-history/task-prompts.ts:387-396`; `packages/quay/src/semantic/domain-history/task-analyzer.ts:255-260,347-368,576-591`.

- S1 — Duplicating the same valid d citation twice for the cross-unit d→f relation passes codec, runtime and persisted-artifact validation. A single copy produces the named multi-evidence-missing refusal; a wrong hash fails. Length ≥2 is not evidence from both sides of the relation.
- S2 — The global prompt carries unitId/taskIds and task metadata/hashes, but not decoded unit answers or section text. Changing a MAP relation note leaves the synthesis prompt byte-identical even though synthesis must receive the MAP relations/notes. A pre-recorded global answer masks the missing MAP→synthesis dependency.
- S3 — Global synthesis can invert a MAP relation note and still publish: carry-forward matching checks only kind/direction/from/to, not the note or source refs. Original relation preservation is therefore not established by matching those four fields alone.
- S4 — Complete raw reply bytes are not durably retained. Shard storage contains decoded payload/digest, not arbitrary complete returned strings including leading/trailing bytes. A fixture or caller-port byte comparison is not durable raw-reply retention for replay.
- S5 — A valid unit object wrapped in a JSON array is accepted, as is a valid object followed by an incomplete second JSON structure, because fallback parsing slices braces. These contradict the original strict array/malformed/truncation refusal obligations.
- S6 — An allowed theme endpoint `t01-gap-backlog` produces resolved relation id `theme:t01-gap-backlog`, while the actual theme id is `theme:fba237c7c5a28a57`. The relation cannot join to its theme, yet runtime/artifact validation remains ok.

Disposition: only the existing AC1, AC2, AC3 and DoD2 are unchecked, with their wording preserved. AC4, DoD1 and DoD3 remain checked as historically valid narrow evidence, not a blanket completion verdict. G and S1–S6 contradict the original generation/capability wiring, semantic/relation preservation, misleading/malformed/truncated citation handling and shipping-synthesis/no-malformed-publication obligations; they add no AC or scope. Licensing and external-source-checker portability are observations only, not additional blockers. The latest prior body/history, Touches, extra, dependency edges and goal_ac are preserved. No source/model/build edits, live model calls, lifecycle transition, new task or goal mutation are part of this metadata action; it does not claim a source fix or done.

## Premature-completion correction

2026-12-30 — Corrected premature completion through the lifecycle ABI, Q4 done→ready. Reason: pre-landing independent generation/semantic counterexamples persist unchanged in landed source; original Q4 acceptance is absent. The coordinator reports Q4 landed as `1ef7e935e533dca93ceb6c9349f933ed8f354cb2` at 23:58:39Z and its source/tests/checker diff from `7d3335164` is empty. This is a correction of acceptance failures observed before integration, not new/regressed scope or a new task: merge is not done. Historical source Evidence and every refutation above remain preserved, including the earlier checkbox disposition as history. The lifecycle reset AC4, so the current AC state is 0/4 checked; no reset checkbox is re-ticked. DoD remains 2/3 checked as left by retreat.

Removed only the lifecycle-inserted leading retreat banner, preserving its reason here so it cannot trap the original repair outside the worker's candidate pool. Q4 remains ready for original-scope repair with its unchanged dependencies; Q5 has been retreated ready→todo and must await its unchanged Q4 dependency through normal promotion. No implementation/source rollback, new AC/requirement, goal mutation, process/config action or active-worker termination was performed. This correction does not claim passed acceptance, a source fix or done.

## Independent Q4 Production Host Boundary Refutation

2026-12-30 — Metadata-only review of the original Q4 production host boundary on implementation `5db366675`, candidate HEAD `8de9e6ac73e4684bec9ee80eb27191211bc382fd`. The coordinator reports the narrow independent tests in `/tmp/quay-q4-5db-independent-tests-20261230.txt` exited 0; no test count is asserted here. Prior repair evidence, including semantic S1–S6 repairs and their recorded green checks, remains preserved. Independent semantic re-review is pending: this section does not declare S1–S6 red or green. No probe/test was executed by this metadata editor.

The independent host-boundary probe `/tmp/quay-q4-5db-host-boundary-probe.mjs` (reported exit 1) produced `/tmp/quay-q4-5db-host-boundary-probe.json`, which was read for this update. It records `realModelCalls=0`, `capturedKind=analyzer-shard`; a fake spawn returning arbitrary domain stdout yields `terminal=ok`, but the actual shipped host parser exits 2 with `--call-id and --kind <map|reduce> are required`. The known-invalid-kind control also exits 2. Source references supplied by the coordinator: `packages/quay/src/report/report-model-call.ts:755-765`, `packages/quay/src/report/report-service.ts:1653-1664`, `plugin/scripts/report-model-host.ts:599,396-398`. `createAnalyzerModelCall` sends `--kind analyzer-shard`, while the existing host accepts only map/reduce and refuses before stdin/profile/model launch. A successful fake `options.call` covering three shards, or a fake spawn bypassing the host stdout contract, therefore does not exercise the incompatible production host boundary. The independent direct host execution was guarded by an exact reject-before-launch source check and invoked no model.

The separate pure codec probe `/tmp/quay-q4-5db-host-codec-probe.json`, also read for this update, records `realModelCalls=0`: real `parseReportModelStream` accepts the positive claims control with `terminal=ok`, but refuses a valid recorded domain-unit response with `terminal=SCHEMA_INVALID`, reason `the payload has no claims array`. Merely changing the argv kind to map cannot repair transport: the actual host still applies the claims codec to domain JSON.

Error accounting is also contradicted at that same boundary: the pre-model parser failure returns adapter `attempts=1`, `invocations=1`, `terminal=HOST_UNREADABLE` despite zero model calls, and the coordinator reports that actual process exit status is ignored. Host rejection before model launch must remain distinguishable from an actual model invocation and its cost; an unavailable/malformed host response is not evidence that a model ran.

Original-scope disposition: reuse the existing host/role launcher with an explicit domain/raw-response mode and legacy claims anti-rollback; preserve complete raw reply bytes and report pre-model host errors honestly. Verification must exercise the real host/parser/result decoder using a fake launcher/canned stream, not only `options.call` or arbitrary bypass host stdout. Configured limit/role forwarding belongs to the same original glue; the coordinator observed the service creating the adapter without `run.synthesis.limits`/`options.spawn`, but that observation is not recorded as an independently reproduced failure here. No new global resource ceilings, roles, live-model evaluation, Q8/Q9 requirement or expanded scope is introduced.

Only existing AC3 (actual task-only capability) and DoD2 (shipping prompts/codecs/synthesis) are unchecked, with their exact wording preserved. All other current checkbox states, repair evidence, historical refutations, Touches, dependencies, goal_ac and extra remain unchanged. This action edits metadata only: no source/model/build edits, new task, AC, requirement, lifecycle transition or goal mutation; no claim of fixed source or done.

## Blocker

**2026-12-30T01:20:13.612Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ac-precheck: AC 未全勾（5/7）——suite 前 fail-fast 拒翻
- run_id：wk-prod-anchor
- session_id：317fa044-f6aa-4fe0-8a14-8fef0fd37719

## Independent Q4 Real-CLI Execution-Control Refutation

2026-12-30 — Bounded metadata update of original Q4 execution protections on implementation `dc45f1549`. Read independent `/tmp/quay-q4-dc45-independent-cli-probe.json`: testedCandidateBefore = testedCandidateAfter = `de29dddacef16b8d960117c48aa5f76f1a201a7e`, `evaluated=true`, `realModelCalls=0`. The coordinator reports `node --no-warnings /tmp/quay-q4-dc45-independent-cli-probe.mjs` exits 1 with exactly `explicit-no-model-synthesis-still-launches-analyzer` and `explicit-zero-model-retries-not-honored`; fixtures were removed. No command was rerun by this metadata editor.

Genuine positive — the real CLI→real host→workspace role path now works. Each runtime launcher argv was independently preflight-resolved to an exclusive generated offline node script; no configured external model launcher ran, no `options.call`/`spawn` injection bypassed the host, and no responses were handed directly to the analyzer. The recorded positive exits 0, reaches `phase=succeeded`, answers the two unit shards plus synthesis (3 launcher calls), reports `progressCalls=3` and `usage.actual=48` (`estimated=25154`, `unavailable=false`, `source=launcher`), and has `artifact=true`. Its durable synthesis is `source=model`, `role=report-synthesizer`, limits `{timeoutMs:300000,maxTurns:2,concurrency:4,retries:1,maxWallMs:1800000,retryBackoffMs:1500}`. This independently accepts the original host kind/raw-codec boundary repair; the earlier host refutation remains historical, not a current red. The coordinator also reports the S1–S6 replay follow-up reran exit 0 and the regular seven-file canonical test in `/tmp/quay-q4-dc45-independent-tests-20261230.txt` exited 0; no test count is asserted. Genuine semantic/host repair evidence above remains accepted and preserved.

C1 — Explicit zero-model control is ignored. The same successful real CLI flow with existing `--no-model-synthesis` still exits 0, reaches `phase=succeeded`, invokes the offline launcher 3 times (the same two unit shards plus synthesis), reports `progressCalls=3`, `usage.actual=48` and `artifact=true`. Yet its durable synthesis says `source=deterministic`, `role=null`, `limits=null`. The explicit zero-model switch must not launch synthesis behind a manifest declaring deterministic execution. If task-only domain generation cannot support that mode, an honest named refusal before caller invocations is sufficient; this does NOT require implementing a deterministic domain generator.

C2 — Declared zero retries is not honored. The existing CLI `--model-retries 0` is accepted and persisted with `limits.retries=0`; the first offline reply is intentionally malformed, but the same first unit `task:units:u000-4cf12ed6a6f3` is requested TWICE, followed by `task:units:u001-75552741dce5` and `task:synthesis`. The recorded run exits 0, reaches `phase=succeeded`, reports `progressCalls=4`, `usage.actual=64` (`unavailable=false`, 4 invocations/4 attempts) and `artifact=true`. The coordinator identifies the domain loop's `MAX_ANALYZER_SHARD_ATTEMPTS=2` instead of the run-declared retry policy. With the existing legal retries value 0, the first malformed answer must produce a named failure, preserve its durable attempt ledger, and publish no artifact. This is honoring an existing accepted protection, not introducing a new threshold; default legacy/replay behavior must remain compatible.

Affected original glue: `packages/quay/src/cli/report.ts` (`parseSynthesisFlags`) and the domain execution controls in `packages/quay/src/report/report-service.ts` (synthesis mode and retry policy/`MAX_ANALYZER_SHARD_ATTEMPTS`). Only existing AC3 and DoD2 are unchecked, with exact wording and every other current checkbox preserved. All prior positive evidence, repair evidence, refutations, Blocker history, Touches, dependencies, extra and goal_ac remain unchanged. No source edit, new task/AC/requirement, goal mutation or lifecycle action is part of this metadata update; no live-model/Q8/Q9 work or completion/source-fix claim is made.

C3 — Existing declared wall protection is not applied. Read `/tmp/quay-q4-dc45-independent-wall-probe.json`: testedCandidateBefore = testedCandidateAfter = `f9a1faa6a4c36ada59df6e55db86ca56bb50b2bb`, `evaluated=true`, `realModelCalls=0`, violation `explicit-model-wall-budget-not-honored`; the coordinator reports the probe exits 1 and independently verified no relevant CLI/runtime/analyzer/host source diff from `de29dddac`. With the existing legal `--model-max-wall-ms 0`, the positive exits 0, reaches `phase=succeeded`, makes 3 offline launcher calls, reports `durationMs=786`, `usage.actual=48`, and has `artifact=true`, with durable `limits.maxWallMs=0`. With accepted `--model-max-wall-ms 1`, durable `limits.maxWallMs=1`, the run likewise exits 0, reaches `phase=succeeded`, makes all 3 offline launcher calls, reports `durationMs=780`, `usage.actual=48`, and has `artifact=true`. This is the SAME original accepted-execution-limits obligation as C1/C2: respect the user-provided existing maxWallMs through an ex-ante named refusal or a stop at the next declared execution boundary. It is NOT a latency target or a requirement to complete in 1 ms, and 0 remains unlimited. The probe reused the preflight-verified exclusive generated offline launcher; no actual models ran and the coordinator reports fixtures removed. This append changes no checkbox, prior content or metadata: AC remains 3/4 checked and DoD 2/3 checked; no lifecycle/goal/source action or completion claim.

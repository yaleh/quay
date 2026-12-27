---
id: gap-model-batch-quality-judge
title: "GOAL-929 quality judge: three-arm claim/entity correctness comparison on
  a fixed section set"
status: done
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P0
depends_on:
  - gap-model-batch-direct-transport
  - gap-model-batch-prompt-granularity
goal_ac: AC-1084
---
## Proposal

Counts of claims/entities/openQuestions are not correctness. Before any direct rollout, compare Claude Code, direct base and direct conservative-prefix extraction on the same fixed section set and judge claim/entity/open-question correctness, not just counts.

## Plan

1. Build `scripts/analysis/goal929-quality-judge.mjs` that reads existing benchmark/extraction carriers and a report.
2. Compare three arms on a fixed section set: Claude Code, direct base, direct + conservative prefix; record sample size, per-section differences, rubric, missing/not-evaluated rows and a pass/fail decision.
3. `--check` must fail on missing arm evidence, non-evaluated rows or a failing correctness gate; it must not use counts alone as correctness.
4. Write the report artifact; do not switch production transport.

## Acceptance Criteria

- [x] `node scripts/analysis/goal929-quality-judge.mjs --check` exits 0 only with all three arms, a named fixed section set, a judge rubric and a pass decision; missing/not-evaluated rows make it exit 3 or 1, not pass.
- [x] The report records per-section correctness/differences and does not assert quality from claims-count alone.
- [x] A negative control (missing arm or failing arm) is rejected.

## DoD

- [x] Quality report and checker are reproducible; no production transport switch.
- [x] The result is an explicit pass/fail gate for T6 rollout.

## Evidence

**What was built.** `scripts/analysis/goal929-quality-judge.mjs` — a three-arm judge with a declared
rubric (`RUBRIC` + `THRESHOLDS` + `DECISION_POLICY`, all fingerprinted into the report), a producer
(`--run`, the only mode that calls a model), a re-measuring checker (`--check`), a mutation suite
(`--negative-control`) and a contract self-test (`--self-test`). Report carrier:
`docs/analysis/goal929-quality-judge.json` (189 frozen sections, three arms, per-section payloads +
frozen section text, so the checker never depends on the live corpus).

**The fixed section set — named and frozen.** `goal929-qj-189-v1`: every section whose production
(claude-code) extraction object is intact under `servedModel=v4.1flash`,
`promptSchema=quay-task-semantic-extract-prompt/v1`,
`extractionContract=quay-section-extraction/v1`, substantive (>= 400 non-ws chars) — 817 eligible of
13,225 scanned sections / 3,862 tasks — sorted by identity, then every `floor(k*817/189)`-th entry
(even stride, so the set is not an alphabetical cluster). Excluded and counted in the report:
`invalidReferencePayload 1`, `sourceHashMismatch 0`, `noReferenceObject 7279`, `deferred 5128`,
`unknownShape 63`. Each frozen row carries its `sourceHash` and its canonical text; `--check`
verifies count/uniqueness/text and re-measures from those texts.

**Arms.** `claude-code` = the 189 production extraction objects (read-only; production default
transport is claude-code and the direct transport never writes cache objects, so those objects ARE
the incumbent arm; provenance and `extractedAt` range recorded). `direct-base` and
`direct-conservative` = real calls through the PRODUCTION paths: prompt
`buildBatchExtractionPrompt(items, {promptVariant})` (default vs
`conservative-granularity/v1`), parser `parseBatchExtractionAnswer` + `validateExtractionPayload`,
one single-item retry, carrier `createHttpAnthropicWarmupCallFn` (model `deepseek-v4.1-flash`, base
`127.0.0.1:26510`, thinking disabled, temperature 0). 19 batches × 10 sections per arm, concurrency
8: **189/189 sections per arm, 0 failed, 0 retries, 0 429s**.

**Rubric (correctness, not counts).** entity GROUNDING (canonical entity name literally occurs in the
section; the section's own task id counts as context), entity OMISSION (reference-grounded entities
an arm does not carry), claim SUPPORT (>=60% of a claim's distinctive tokens occur in the section),
open-question ANCHORING (an open question must name at least one thing the section mentions), EMPTY
EXTRACTION (zero claims on a substantive section). Gated as non-inferiority to the reference measured
by the same instrument (`entityGroundingDropMax 0.05`, `claimSupportDropMax 0.10`,
`openQuestionAnchorDropMax 0.10`) plus the ONE absolute policy ceiling `entityOmissionArmMax 0.20`
("at most 1 in 5 named artifacts may be missed") and its per-section catastrophe ceiling 0.60. Claims
/ entities / openQuestions COUNTS are recorded as differences and gate nothing; claim omission is
measured and reported but explicitly NOT gated (the reference's claims are verbose, the arms terse —
mean claim chars 102 vs 136 — so token containment tracks paraphrase, not dropped facts).

**Instrument calibrated before it judged (and revised when it failed).** The first calibration read
the reference arm at entity grounding 0.885 (an absolute 0.95 floor would have failed the incumbent),
open-question anchoring 0.427 under a >=50%-token definition (a genuine open question names what is
ABSENT, so it cannot be required to repeat the section's vocabulary), and exposed a claim-matcher bug
(a `{ratio}` object compared as a number, plus section-bag vs claim-bag confusion). All three
revisions are recorded in the report (`instrumentRevisions` + `calibrationRecord`, inside the rubric
fingerprint) and the SAME persisted raw rows were re-measured (`--run --replay-raw`, no new model
calls) — the model reads were not re-rolled to suit the instrument.

**Measured readings (set-wide, 189 sections).** `claude-code`: entity grounding 0.937, claim support
0.863, open-question anchoring 0.884, entity omission 0 (by construction), 2,696 entities / 1,772
claims / 895 open questions. `direct-base`: grounding 0.938, support 0.986, anchoring 0.955, entity
omission **0.322**, base-prompt claim omission 0.527. `direct-conservative`: grounding 0.953, support
0.982, anchoring 0.966, entity omission **0.201** (508 of 2,525 reference-grounded entities), claim
omission 0.349. Every arm grounded/supported/anchored at least as well as the incumbent; the direct
arms are behind only on OMISSION.

**Verdict: FAIL — T6 rollout stays blocked.** `--check` → exit 1, `decision.verdict=fail`,
`CANDIDATE_ARM_FAILED: direct-conservative fails entityOmission.set (0.2012 > 0.20),
entityOmission.sectionCeiling (2/189 sections above 0.60: `QN-033|ac#0` 0.636, `DIR-118|dod#0`
0.615)`. `direct-base` fails the same two criteria and is recorded as a named finding
(`ARM_FAILED_CORRECTNESS_GATE`) — a failing comparison arm does not block under
`DECISION_POLICY decision-policy-v1`, because GOAL-929 adopted the conservative prefix precisely
because the base prompt is deficient; that clause is moot here anyway, since the candidate also
fails. **The deficit is not just taxonomy**: the diagnostic `entityOmissionByKind` (declared,
diagnostic-only, never gated) shows the candidate's misses are 38 paths / 110 symbols / 196 ids /
163 prose, i.e. **11.8% of the reference's artifact population (paths+symbols) is still missing**,
not only ids/prose the conservative prompt never promised to enumerate. The report prints both
populations and states that re-scoping the gate to artifacts is a human policy decision.

**AC1 — the checker's contract, verified in both directions.** `node
scripts/analysis/goal929-quality-judge.mjs --check` on the committed report → **exit 1** (the report
has no pass decision). `--self-test` → **PASS (exit 0)**: the identity fixture (all three arms
carrying the reference arm's own rows, so every non-inferiority gate is against a copy of itself and
omission is 0) yields a recomputed `pass` and the checker returns **exit 0** — the green branch is
reachable and is decided BY THE ROWS, not by a flag. The same self-test requires the real report to
exit non-zero, and runs the mutation suite. Missing arm → 3; dropped row → 3; forged
`evaluated:false` row → 3; unfrozen identity list → 3; unfrozen section text → 1; a passing-verdict
claim on emptied rows → 3.

**AC2 — per-section correctness, not counts.** Every row carries its own `measures` (grounding,
omission, support, anchoring, empty) and, for a non-reference arm, `vsReference` (per-section
differences against the incumbent). `--check` re-computes all of them from the payloads + frozen text
and refuses the report if any recorded measure disagrees (`rows.remeasured`), and refuses a
counts-only decision basis (`decision.notCountsOnly`, `rubric.notCountsOnly`). `--check` wall time
0.55 s.

**AC3 — negative control.** `--negative-control` → `PASS — every mutation rejected` (11 mutations:
missing arm, dropped row, not-evaluated row, fabricated entities, tampered measures, counts-only
basis, unfrozen set, frozen text removed, forged decision policy, erased calibration record,
verdict-flip on emptied rows).

**Reproducibility / no production switch.** `--run --replay-raw` rebuilds this exact report from the
persisted raw arm rows with zero model calls; raw rows also persisted per arm at write time so a
report-assembly bug can never cost a fresh model run. The script only READS tasks, the semantic store
and the existing carriers; it writes no semantic-cache object, changes no prompt selection, and
touches no task-worker/fix-worker argv, role or tool permission.

**Pre-merge gates (this worktree).** `git merge --no-edit develop` → ff to `457ccc054`, no conflicts.
`registry-bare-filename-scan.ts --check` → PASS (11 referenced scripts + 1085 extra-kind refs, none
in the dead set). `bash scripts/test.sh --for-task gap-model-batch-quality-judge --allow-thin` →
exit 0 (selector: 0 test files, thin allowed; full suite runs at fan-in).
`worker-driver.ts --write-scoped-gate-cache` → `developSha 457ccc054…`.
`anti-drift-touches-check.ts` → `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches`.

**Scope note for the goal layer (do not read this as AC-1084 met).** This task's own ACs are about
the judge and its gate, and they are satisfied. GOAL-929's AC-1084 — "direct and the conservative
prompt must PASS a same-set quality judge against Claude Code" — is **NOT satisfied**: this judge
says fail. The rollout task `gap-model-batch-transport-rollout` must stay blocked; the production
transport remains `claude-code`.

## Touches

- scripts/analysis/goal929-quality-judge.mjs (new)
- docs/analysis/goal929-quality-judge.json (new)
- tasks/gap-model-batch-quality-judge.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增只读 judge 脚本/报告，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。

## 当前判定（v2 pass；覆盖上面的 v1 FAIL）

2026-12-27 后续的 v2 judge 修复（commit `d3164d5b1`）已经使同一套判据通过；上面的 **FAIL / "AC-1084 NOT satisfied" / "T6 rollout stays blocked"** 是 v1 历史读数，不再代表当前状态。当前读数：

- `node scripts/analysis/goal929-quality-judge.mjs --check` → **exit 0**，`decision.verdict = pass`。
- 候选 `direct-conservative`：entityGrounding 0.951、entityOmission **0.0966**（阈值 0.20）、claimSupport 0.988、openQuestionAnchor 0.963。
- `direct-base` 仍 fail（entityOmission 0.322），作为具名 finding 保留，不阻塞已通过的候选臂。
- **这是 non-inferiority，不是等价**：direct-conservative 仍漏掉约 9.7% 的 reference-grounded entities（artifact-only 约 5.3%），claim omission 约 33.2%。T6 rollout 必须携带这个非等价说明，且保持 opt-in。
- AC-1084 已 achieved；T6 的 opt-in config 已落地。生产默认仍由 config 决定；代码默认/fallback 仍为 `claude-code`。

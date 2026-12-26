---
id: gap-routine-architecture-analysis-sha256-hex-wrapper-five-live-copies-outside-the
title: "architecture-analysis: plugin/scripts/sha256.ts:1 declares itself 'the
  ONE sha256 helper pair' and has 7 importers, yet 5 live same-digest sha256Hex
  definitions remain (outer-cron-"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
plugin/scripts/sha256.ts:1 declares itself 'the ONE sha256 helper pair' and has 7 importers, yet 5 live same-digest sha256Hex definitions remain (outer-cron-registry 2026-08-17 and codex-stage1-live-proof-audit 2026-10-29 predate the leaf and were missed by the 2026-11-01 consolidation's by-name census; suite-scheduler, dispatch-gap-profile and execution-throughput-profile all landed 2026-12-11, after it), and detect_duplicates structurally cannot see them because each body is 1 statement / <50 tokens — measured on scope 4747cc54: scannedFunctions=12328, totalGroups=2, neither group sha256 — so the leaf's single-home claim is not enforced by anything (the two profile copies dispatch-gap-profile.ts:137 and execution-throughput-profile.ts:253 are additionally byte-identical to each other).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798286092621` · ts `2026-12-26T11:54:52.621Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`
- 观测符号：`sha256Hex`、`sha256OfString`、`sha256OfBuffer`
- 涉及文件：
- `plugin/scripts/outer-cron-registry.ts:166`
- `plugin/scripts/suite-scheduler.ts:622`
- `plugin/scripts/codex-stage1-live-proof-audit.ts:128`
- `plugin/scripts/dispatch-gap-profile.ts:137`
- `plugin/scripts/execution-throughput-profile.ts:253`
- `plugin/scripts/sha256.ts:1`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
Make the leaf's claim mechanical rather than prose: add a census check (no `function sha256*` definition whose body is only createHash('sha256') outside plugin/scripts/sha256.ts and packages/quay/src/kernel/sha256.ts) with a fixture negative control that must red — a new-copy predicate below the duplicate floor, since the shape instrument provably cannot catch it; then either convert the 5 to sha256OfString/sha256OfBuffer imports (digests are identical: Buffer.from(s,'utf8') and update(s,'utf8') agree) or record each in a declared allowlist citing the recorded 'coincidental idiom' ruling in tasks/gap-routine-semantic-dedup-scan-ident-fcdeccc5d81b054c.md:43 — AC is the census exit 0 with an empty allowlist OR 5 reasoned entries, plus its negative control exit 1 on a planted sixth copy.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-26T11:54:52.621Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`（routine `architecture-analysis`，runId `architecture-analysis-1798286092621`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/outer-cron-registry.ts`
- `plugin/scripts/suite-scheduler.ts`
- `plugin/scripts/codex-stage1-live-proof-audit.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/build-evidence-manifest.ts`
- `plugin/scripts/codebuddy-skill-delivery-probe.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `plugin/scripts/sha256.ts`
- `plugin/scripts/sha256-single-home-census.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/sha256-single-home-census.test.mjs`
- `tasks/gap-routine-architecture-analysis-sha256-hex-wrapper-five-live-copies-outside-the.md`

## ADR-007 dark axis
实测读数（本任务 worktree、archguard scope `32f606fa` = plugin/scripts (typescript)，6282 entities，9320 relations，generatedAt `2026-12-26T12:20:09.477Z`，staleness fresh）：
- L_G archguard: cycles=0
按位置读：`--sources plugin/scripts`（8 个被转换文件 + 叶片的依赖面）；L_D（SCC/层级）无新增边改变结构 —— 8 条新边全部指向 `sha256.ts` 叶片，而该叶片只 import `node:crypto`（裸说明符），故不可能成环。
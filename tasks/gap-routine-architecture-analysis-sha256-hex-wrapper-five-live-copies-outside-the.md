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
- [x] `.quay/routine-findings.jsonl` 中 finding `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`（routine `architecture-analysis`，runId `architecture-analysis-1798286092621`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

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

## Evidence（处置：已修掉，且留下机械判据；读数逐条可复跑）

**1. 新增判据（把单点声明变成机械普查）** — `plugin/scripts/sha256-single-home-census.ts`：
按**位置**（`buildNonCodeMask` 掩注释/字符串/正则后再找声明）与**函数体形状**（单一 `return createHash("sha256").update(<本函数自己的入参>[, "utf8"]).digest("hex")`）判定，**与名字无关**；三态输出（0 通过 / 1 有违规 / 3 未评估），并单列 out-of-population（文件哈希 / 组合键派生：没有叶提供 `sha256OfFile`，属另一种职责）。
- `node --no-warnings --experimental-strip-types plugin/scripts/sha256-single-home-census.ts` ⇒ **exit 0**：`0 sha256 hex wrappers outside the leaves across 682 source file(s); leaves carry 3 declaration(s) (predicate live); 3 sha256 chain(s) out of population`
- 负控制（**必须红**）：fixture 植入第六份副本 ⇒ **exit 1** 且点名 `plugin/scripts/planted-sixth-copy.ts#sha256Hex`；改名 + 箭头两种拼写（`hashOfThing` / `hashArrow`）同样被抓（两臂均由 `plugin/test/sha256-single-home-census.test.mjs` 走真 CLI 断言）
- 未评估面：空面 / 无叶片面 ⇒ **exit 3**（真仓叶片声明必须可见，否则谓词取不到真值 ⇒ 读数只能是回显）
- allowlist：**为空**（全部转换；另有 stale-entry 棘轮，条目一旦不再对应活违规即红）—— 满足 AC 的“empty allowlist”分支

**2. 普查首次红跑点名的不是 5 份而是 8 份** —— 多出的三份正是 by-name 普查的盲区（同一行体、另一个名字）：`build-evidence-manifest.ts#sha256String`、`codebuddy-skill-delivery-probe.ts#sha256Text`、`open-semantic-discovery-routine.ts#sha256Of`。八份全部改为 import `./sha256.ts`；`sha256.ts` 增加 `sha256Hex(string | Buffer)` 分派器，使 4 个联合类型调用点无需各自再declare 一份分派器；保留的导出名改为叶片的别名（digest 不变，FIPS 向量 + 别名等价性由测试钉住）。

**3. 实跑读数（全部可复跑）**
- 新判据自测：`--selftest` ⇒ 5/5 臂 PASS（clean / planted / file-and-composed / empty / blind）
- 新测试：`node --test plugin/test/sha256-single-home-census.test.mjs` ⇒ 8/8 pass
- 被转换模块的既有测试：`outer-cron-registry + build-evidence-manifest + dispatch-gap-profile + execution-throughput-profile` ⇒ 86 tests / 78 pass / 0 fail；`suite-scheduler + codebuddy-skill-delivery-probe + open-semantic-discovery-routine` ⇒ 174/174 pass
- 每包 `tsc --noEmit` ⇒ exit 0；`import-graph-check` ⇒ valueSccs=0 / typeSccs=0 / reverseEdges=0
- scoped gate（`scripts/test.sh --for-task … --allow-thin`，merge develop 之后）⇒ **exit 0**，570 tests / 562 pass / 0 fail / 8 skipped（8 条为既存「活 inner 注册表缺失（来源不完备）」跳过），`tmp-leak-pairing-check` 0 unpaired、`test-isolation-check` 无新增违规
- driver 自证：`--verify-run` ⇒ `{"classification":"green","exitCode":0,"mustFix":[]}`；`--verify-rerun` ⇒ `nothing-to-rerun`
- `anti-drift-touches-check` ⇒ 12 个实际改动文件全在 Touches 内；`registry-bare-filename-scan --check` ⇒ PASS（死集不变，新脚本有真实引用者）
- capability-catalog（入口闸）⇒ `503 scripts | 503 declared | 0 unclassified`

**4. 为何不是「已注意到」而是修掉**：声明从散文变成可判定的普查（含必须取假的反臂）+ 8 份实现收敛到叶片；finding 点名的 5 份与它看不见的 3 份同名异体一并处置。
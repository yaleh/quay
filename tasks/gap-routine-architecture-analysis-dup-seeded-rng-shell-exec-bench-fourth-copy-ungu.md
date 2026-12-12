---
id: gap-routine-architecture-analysis-dup-seeded-rng-shell-exec-bench-fourth-copy-ungu
title: "architecture-analysis: archguard detect_duplicates group
  d9b8495ee7523471 (153 tokens / 7 statements) shows shell-exec-bench.ts:229
  mulberry32 byte-identical to the canonical seede"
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
archguard detect_duplicates group d9b8495ee7523471 (153 tokens / 7 statements) shows shell-exec-bench.ts:229 mulberry32 byte-identical to the canonical seededRng at gate-script-base.ts:841, including the 0x6D2B79F5 increment — a fourth copy that the done consolidation task gap-routine-semantic-dedup-scan-seeded-prng-three-copies-two-names-reproducibili never covered; shell-exec-bench.ts already imports gate-script-base at :72, so the copy sits beside its own canonical.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797055551496` · ts `2026-12-12T06:05:51.496Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded`
- 观测符号：`mulberry32`、`seededRng`
- 涉及文件：
- `plugin/scripts/shell-exec-bench.ts:229`
- `plugin/scripts/gate-script-base.ts:841`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
Re-export the canonical seededRng from ./gate-script-base.ts in shell-exec-bench.ts (keep the mulberry32 name as an alias so recorded seeds stay comparable) and extend the positioning guard to assert an empty grep for 0x6d2b79f5 outside gate-script-base.ts.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T06:05:51.496Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded`（routine `architecture-analysis`，runId `architecture-analysis-1797055551496`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## 复核（两半各自独立复算，⛔ 不转抄 finding 的结论）
- 命中范围：`grep -rn '0x6d2b79f5'`（大小写不敏感）收敛前 3 处 —— `gate-script-base.ts:844`（canonical）、
  `shell-exec-bench.ts:232`（本 finding 的第四份）、`plugin/test/capability-catalog.test.mjs:148`（第五份，
  finding 未覆盖的测试侧私有副本，见硬规则 5b）；收敛后余 1 处，即 canonical。
- 逐字相同：本 finding 的那份与 canonical 除函数名/注释外逐字相同，增量字面量 `0x6D2B79F5` 亦相同（被测符号标定到此）。

## 处置（修掉，不是「已注意到」）
- `plugin/scripts/shell-exec-bench.ts`：删除本地 `mulberry32` 本体，改为 `export { seededRng as mulberry32 }`
  （历史名保留 ⇒ 已记录的 seed 仍给同一序列）；内部调用点改调 canonical 名 `seededRng(seed)`，
  使再导出名不再是可再次分叉出第二本体的引用点。
- `plugin/scripts/gate-script-base.ts`：canonical 注释补记第四/第五份的来源与新的类级守卫（原文只写「三份」）。
- `plugin/test/capability-catalog.test.mjs`：私有 `mulberry32`（`a |= 0` / `(t + …) ^ t` 变体）改 import canonical
  —— 硬规则 5b：只修被报出来的那一个就是半修。
- 新增 `plugin/test/seeded-rng-single-source.test.mjs`：把判据从「这一个文件」升级为**类**——
  ①`plugin/scripts` 与 `plugin/test` 的 CODE 位置（`source-text-lib.codeOnlyText`，按位置不按关键词，硬规则 2）
  零增量字面量；②`seededRng` 单一定义、历史名不得再定义；③四个历史名 `=== seededRng`（身份，不是「等价实现」）；
  ④seed 序列钉死到具体数值。
- 负控制：同一谓词对**逐字退役本体**读 true、对扰动增量读 false、对只是注释提及读 false，
  且对 canonical 自身读 true（证明针是真的，别处的零不是盲针 —— 硬规则 2/3b）。

## 实跑
- `node --experimental-strip-types --test plugin/test/seeded-rng-single-source.test.mjs`
  → tests 8 / pass 8 / fail 0（含两条控制 + 正半 + 两条目录扫描 + 定义唯一性 + 身份 + 序列钉死）。
- `plugin/test/shell-exec-bench.test.mjs` 17 / pass 17；`plugin/test/capability-catalog.test.mjs` 18 / pass 18
  —— 迁移后既有断言（含 AC5 的 seeded 抽样）仍绿，序列未变。
- scoped gate（与 fan-in 同一条）：`bash scripts/test.sh --for-task <本任务> --allow-thin`
  → tests 184 / pass 184 / fail 0 / exit 0。
- `anti-drift-touches-check.ts --merge-target develop`：`ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (5 glob(s))`。

## Dark axis (ADR-007)
- L_G import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, verdict=ok
  该测量照旧是收敛后的读数（去重只删一份私有可执行体、未新增 import 边；shell-exec-bench.ts 本来就已经 import gate-script-base）。

## Touches
- `plugin/scripts/shell-exec-bench.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/capability-catalog.test.mjs`
- `plugin/test/seeded-rng-single-source.test.mjs`
- `tasks/gap-routine-architecture-analysis-dup-seeded-rng-shell-exec-bench-fourth-copy-ungu.md`

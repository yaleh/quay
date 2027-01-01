---
id: gap-domain-history-structured-quantitative-claims
title: "domain-history: 数量/范围搬进结构化字段并由判据核对，不再只写在散文里"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

最新一跑（quay-cohort `rep-20270101T061738Z-852dd9`，prompt v11）独立复核 32 条：27 supported、5 adverse。其中 **4 条是散文里的数字或范围**，且都不是"看错"，而是**根本没被任何判据约束**：

- `dev:contract-capabilities`：「**两次** attempt 在 step=suite 以 HARD RED 结束」——记录里**一次**；另一次停在 `step=ac-precheck`，根本没走到 suite。
- `dev:identity-legacy-report-compat`：「**五个**文件记为 shipped（… analyzer.ts …）」——说五个**列了六个**，且 `analyzer.ts` 在冻结任务里只出现在 `## Touches`、不在 shipped 列表。
- `rel:c79eff9b93b26135`：「两个任务在**本 unit 之外**」——两个都在 unit 内，越界计数为 **0**。
- `open:goal-commit-attempt-facts#2`：「该任务**不在本 unit** 的冻结材料里、状态不可见」——它是 10 个冻结任务之一，状态 `done`。

同一跑里**结构化claim 的整件检查是 0 错**：311/311 引用、9/9 `depends_on` 方向、60/60 机械开放项、10/10 状态、5/5 主题。差别不在模型能力，而在**有没有判据**。

本任务把这两类断言搬进可校验的结构，使它们从"散文里的一句话"变成"必须对得上的字段"。

## Plan

1. 契约新增结构化主张集合（例如 `counts: [{ family, value, refs? }]` 与 `scope: [{ subject, inUnit }]`，或等价的具名结构）。这些字段是**唯一**允许出现数量/归属断言的地方。
2. 判据（零容错，具名拒绝）：
   - `counts[].value` 必须等于冻结该族的 `recordCount`（或其所列 refs 的实际条数），不符即拒绝，点名族与两个数字。
   - `scope[].subject` 必须是本 unit 内的 ref 或冻结语料中存在的 ref；`inUnit` 必须与冻结的 unit 成员表一致，不符即拒绝。
3. 报告渲染：数量与归属的**句子由这些字段生成**，⛔ 不从自由散文复制——这样散文写错也不会进入报告。
4. 散文本身不追 0（政策如此），但**不得再承载数量与归属断言**：prompt 明确"数字与内外归属只能进结构化字段"。⛔ 不改 `TASK_SECTION_EXCERPT_CHARS` / `FACT_PRINT_LIMIT`。

## 实施记录

**落地形状**（两套契约同一判据）：

- `counts: [{ family, value, refs?: string[] }]`、`scope: [{ subject, inUnit: boolean }]` —— `task-codec.ts` 的 `QuantitativeCount` / `UnitScopeClaim`，两个字段**均可选**；缺省 ⇒ 无断言可判（⛔ 不是 0，硬规则 6）。
- 判据 `quantitativeCountProblem` / `unitScopeProblem`（`task-codec.ts`），在 `decodeUnitAnswer` 与 `checkSynthesisPayload` 两处调用 ⇒ v4 与 compact 两套契约共用同一个判据。
- 四种具名拒绝（`analyzer.ts`，并在 `refusal-repair.ts` 归入 not-repairable，与最接近的 `answer-fabricated-coverage` 同族）：`answer-count-contradicts-frozen`、`answer-count-unverifiable`、`answer-scope-contradicts-frozen`、`answer-scope-subject-unfrozen`。**第三态独立**：未采集的族、未冻结的 subject 各自具名，⛔ 不与"相符"共用输出（硬规则 3b）。
- compact 翻译层（`compact-answer.ts`）：`translateQuantitativeClaims` 只做**引用解析**（`t…`→taskId、`f…`→factId），数值真伪留给 codec。⚠️ 该层按显式 key 列表重建 payload，未列出的字段会**静默消失**——所以必须在此显式搬运，否则回复的任何断言都到不了判据。
- 报告渲染：`renderQuantitativeClaims`（`compact-answer.ts`）**只读** `counts`/`scope`，无散文入参；`task-analyzer.ts#assemble` 把 unit 与 reduce 两处的句子取并集去重后写入报告新字段 `quantitativeClaims`（`contract.ts` 报告契约 + 闭键表 + 校验）。空则**整个字段不出现**（⛔ 不是空数组，硬规则 6）。
- prompt：`QUANTITATIVE_CLAIMS_RULE`（`task-prompts.ts`，两套契约共用同一句），answer shape 印出两个字段 ⇒ **字节移动，版本轴随之移动**：`TASK_PROMPT_VERSION` v4→**v5**、`COMPACT_PROMPT_VERSION` v11→**v12**。codec 轴**不动**（两字段可选，已接受的 payload 读法未变，判据只是"拒得更多"）。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-structured-claims.test.mjs` 退出码 0，含四臂：`ARM COUNT-MISMATCH-REFUSED`、`ARM COUNT-MATCH-ACCEPTED`、`ARM SCOPE-MISMATCH-REFUSED`、`ARM SCOPE-MATCH-ACCEPTED`
- [x] 两个 ACCEPTED 臂是负控制：正确的数量与归属**必须被接受**（判据不误杀）
- [x] 报告渲染断言：数量句由 `counts[]` 生成——把 `counts[].value` 改一个数，渲染输出跟着变；散文里同样的数改了**不影响**输出（证明不是从散文复制的）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红

## DoD

- [x] 判据能取假：分别关掉数量核对与归属核对 ⇒ 对应臂各红（读数记进任务体）
- [x] 变更落在 develop，`task_check` 返回 `ok:true`
- [x] 任务体记录上面四条 adverse 的逐字读数作为因果证据

## Evidence

### E1 — 四臂与三条附加臂（`plugin/test/domain-history-structured-claims.test.mjs`，8 tests / 8 pass）

隔离 mkdtemp 工作区，3 个冻结任务、`planTaskUnits(…, 1)` ⇒ 3 个 unit（unit0 只有 1 个任务，于是「本 unit 之外」有真实 subject，⛔ 不是空集）；⛔ 不采集任何事实族（`corpus.facts === null`），这样「本跑没采集的族」可达。payload 全部由发货构造器产出。

```
✔ 0 ARM THE-ASK-STATES-THE-FIELDS      v5 与 v12 两个 prompt 的 answer shape 都印出 counts/scope/inUnit，且都带 NUMBERS AND UNIT MEMBERSHIP GO IN `counts` AND `scope` 规则
✔ 1 ARM COUNT-MISMATCH-REFUSED         counts:[{family:"task",value:frozen+3}] ⇒ answer-count-contradicts-frozen @ counts[0]，reason 同时含 6 与 3 与 family
✔ 2 ARM COUNT-MATCH-ACCEPTED           counts:[{family:"task",value:frozen}] ⇒ ok:true 且 counts 被**保留**；refs 子集 (2 条) 亦被接受；同一子集数错 +1 仍被拒
✔ 3 ARM SCOPE-MISMATCH-REFUSED         unit0 任务标 inUnit:false / 另一 unit 任务标 inUnit:true ⇒ 两个方向都 answer-scope-contradicts-frozen @ scope[0]，reason 含 subject
✔ 4 ARM SCOPE-MATCH-ACCEPTED           {inside:true, outside:false} 同时被接受并保留 —— 负控制双向都测（只会拒 inUnit:false 的判据会通过臂 3 却恰好错在真答案为 0 的那句）
✔ 5 ARM RENDER-FROM-FIELDS             counts 3→5 输出跟着变；把 5/3/五个 写进 summary/note/title 输出**一字不变**；scope 内外两句可区分；{} 与 null 渲染为空
✔ 6 ARM UNVERIFIABLE-IS-NOT-PASS       attempt（未采集）⇒ answer-count-unverifiable；refs 含未冻结 id ⇒ 同码；subject 未冻结 ⇒ answer-scope-subject-unfrozen；两者都不等于拒绝也不等于相符
✔ 7 ARM COMPACT-CARRIES-THE-CLAIM      经 decodeCompactUnitAnswer 端到端：真断言被接受**且保留**（翻译层若静默丢弃即红），假断言由**同一判据**拒为 answer-count-contradicts-frozen
```

### E2 — DoD「判据能取假」：两次关断的实测读数

在 `task-codec.ts#decodeUnitAnswer` 里把对应调用换成 `null`（其余字节不动），跑同一测试文件：

| 关断 | 结果 | 红臂 |
|---|---|---|
| 数量核对 `quantitativeCountProblem` → `null` | `tests 8 / pass 4 / fail 4` | 1, 2, 6, 7 |
| 归属核对 `unitScopeProblem` → `null` | `tests 8 / pass 6 / fail 2` | 3, 6 |

两次读数**互相区分**（关数量不红臂 3/4，关归属不红臂 1/2/7），臂 6 同时覆盖两族故两次皆红。恢复后 `tests 8 / pass 8 / fail 0`，工作树内 `FALSIFIABILITY PROBE` 标记计数 **0**。

### E3 — 四条 adverse 的逐字读数（因果证据）

`rep-20270101T061738Z-852dd9`（prompt v11）四条，**同为"散文里没被判据读过的数量/归属"**，不是模型看错材料：

1. `dev:contract-capabilities` — 报告写「两次 attempt 在 step=suite 以 HARD RED 结束」；冻结记录里 suite 红 **1** 次，第二次停在 `step=ac-precheck`，**从未进入 suite**。
2. `dev:identity-legacy-report-compat` — 写「五个文件记为 shipped」并**列出六个**；`analyzer.ts` 在冻结任务里只出现于 `## Touches`，**不在 shipped 列表**。
3. `rel:c79eff9b93b26135` — 写「两个任务在本 unit 之外」；两个**都在** unit 内，越界计数 **0**。
4. `open:goal-commit-attempt-facts#2` — 写「该任务不在本 unit 的冻结材料里、状态不可见」；它是该 unit **10 个冻结任务之一**，状态 `done`。

对照组（同一跑、有判据的那一半）：311/311 引用、9/9 `depends_on` 方向、60/60 机械开放项、10/10 状态、5/5 主题 —— **0 错**。⇒ 差别是可判性，不是能力；本任务即把第 1/2 条（数量）与第 3/4 条（归属）变成可判。

### E4 — 全量 domain-history 不新增红

```
bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs
ℹ tests 276   ℹ pass 276   ℹ fail 0
```

（本任务新增 8 tests ⇒ 基线 268；改动后 276/276 全绿。）

### E5 — 版本轴移动与其代价（已按各 pin 的既定程序重测，⛔ 未改断言消息）

prompt 字节移动 ⇒ 版本轴必须移动（各测试自己的 guard：「字节动了，版本轴就得跟着动，硬规则 3b」）：

- `TASK_PROMPT_VERSION` **v4→v5**；`COMPACT_PROMPT_VERSION` **v11→v12**；两套 codec 版本**不动**（字段可选 ⇒ 已接受 payload 读法未变，判据只"拒得更多"）。
- `domain-history-answer-protocol-on-run-path`：`GOLDEN.v4PromptVersion=v5`、`v4UnitPromptChars 7501→8367`、`v4UnitPromptSha 911a12…→e2c387…`（该 GOLDEN 自带「若字节因别的理由移动，必须刻意重测」的注释，按其程序重测）。
- `domain-history-compact-answer`：`repairedPromptHash → ef38f16e…`（旧值存 `repairedPromptHashV11`），`realDuplicateHeading.promptSha256` 与 `round7Refusal.promptSha256 → 3031bdb5…`（旧值存 `promptSha256V11`）；两处 `catalogDigest` **未动**（材料没动，只有问法动了），并新增 v11 的 `notEqual` 锚点。
- 判据脚本 `scripts/analysis/domain-history-compact-answer.mjs --check`：**15/15 arm(s) passed, 0 failed, 0 not-evaluated**，exit 0（该脚本本身**未**改动，只重录它读的 fixture）。

### ADR-007 暗轴

- L_D archguard: `registry-bare-filename-scan.ts --check` 在合并后工作树 exit 0（无死集脚本裸文件名钉住）；本任务未新增跨包依赖，`packages/quay/src/semantic/domain-history/` 内部新增的边为 `task-prompts → (无)`、`compact-answer → task-prompts`（既有方向），无新增环。
- 该轴仍暗,理由:本任务改的是域内 answer 契约与判据，未运行 archguard 全量 `analyze`（L_D 的 cycle/god-package 读数属该工具独立运行的产物，不在本任务的判据面上）。

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/semantic/domain-history/contract.ts
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- packages/quay/src/semantic/domain-history/task-analyzer.ts
- packages/quay/src/report/report-service.ts
- plugin/test/domain-history-structured-claims.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- plugin/test/domain-history-answer-protocol-on-run-path.test.mjs
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs
- tasks/gap-domain-history-structured-quantitative-claims.md

## 政策依据

2027-01-01 采纳的取舍：**结构化 0 容错；散文不追 0，靠缩小散文面降错。** 本任务是把散文面缩小的第一步（数量与归属），也是收益最大的一步：今天的 adverse 里约一半属于这一类。

---
## 并发重复实现的处置（2027-01-01）

同一个 worktree 路径被两个执行者同时写入：manager 起的实现 agent 与 driver 派发的 worker。两者都完成了，产物**不兼容**（一份把 `counts`/`scope` 放在条目上并由渲染层合成句子；另一份在 `DomainHistoryReport` 上放顶层 `quantitativeClaims`）。

**决定：采纳规范 worktree 上的这一份**（分支 `task/gap-domain-history-structured-quantitative-claims`），理由是我自己实测的读数，不是它的自述：

| 项 | 读数（manager 亲跑） |
|---|---|
| 见证 `domain-history-structured-claims` | **8/8**，含 `6 ARM UNVERIFIABLE-IS-NOT-PASS`（未采集族/未冻结主体 ⇒ 判「无法评估」，⛔ 不是「一致」）与 `7 ARM COMPACT-CARRIES-THE-CLAIM` |
| domain-history 家族串行 | **276/276** |
| 分层 | **8/8** |

另一支（`…-b`，commit `857359878`）已删除：它只有 5 臂，且没有「无法评估 ≠ 通过」这一条；两条不可合并，保留会造成两份并行机制。

**教训（机制级）**：`todo` 任务会被 promotion driver 在分钟级晋升为 `ready` 并被 worker-driver 派发到**由 task id 派生的固定 worktree 路径**；manager 若也按同一路径开工，两者必然撞车，且没有任何守卫会拦。要 manager 亲自实现，必须先把任务停在不可派发状态（本仓库只有 `needs-human` 能表达），否则就是这次的重演。
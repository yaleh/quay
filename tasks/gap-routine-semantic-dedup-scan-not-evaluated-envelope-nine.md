---
id: gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine
title: "semantic-dedup-scan: the {evaluated:false, reason, …emptied counts}
  envelope is hand-built over nine report skeletons and has drifted on bone key
  name (reason vs cause) and on the "
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
the {evaluated:false, reason, …emptied counts} envelope is hand-built over nine report skeletons and has drifted on bone key name (reason vs cause) and on the null-vs-zero count policy; driver-result.ts#notEvaluated is a tagged-union constructor that cannot express a report skeleton, so no existing helper is being bypassed — one is missing.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798803948836` · ts `2027-01-01T11:45:48.836Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|not-evaluated-envelope-nine`
- 观测符号：`notEvaluated`
- 涉及文件：
- `plugin/scripts/ready-pool-starvation.ts:195`
- `plugin/scripts/sh-census-check.ts:737`
- `plugin/scripts/shipped-set-rules.ts:202`
- `plugin/scripts/shipped-shell-reachability.ts:167`
- `plugin/scripts/touches-relax-tighten.ts:222`
- `plugin/scripts/routine-file-gate.ts:1100`
- `plugin/scripts/role-carrier-criterion-address-check.ts:261`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|not-evaluated-envelope-nine` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T11:45:48.836Z

## Disposition（本任务执行结论）

**复核结论：finding 成立，已修掉（⛔ 不是「已有机制在管、失败在某一步」）。**

三条读数都按**位置**判定（`checker-lib.ts#buildNonCodeMask`，注释/字符串/模板里的提及不算；证据 `.quay/ac-envelope-nine/readings.txt`）：

1. **手搓信封确实存在，且比 finding 报的多。** 七个文件里 `{evaluated:false, reason, …emptied skeleton}` 的代码位置字面量实测 **12** 处（finding 说九处；其中 11 处是非评估信封，1 处是 ready-pool-starvation.ts 的 builder 预填）。修后 **1** 处 —— 只剩那 1 处预填，它在每个正常 return 前被 `report.evaluated = true` 覆盖，而该函数 5 个早退**全部**走 `notEvaluated()`，故从不以信封形态逃逸。
2. **骨键名漂移是真的，且是 3b 的失败形态。** `role-carrier-criterion-address-check.ts` 用 `cause:`（类型 + 构造器共 2 处），其余六个用 `reason` ⇒ 按共享键读的读者在这里读到 `undefined`，「读不懂」于是退化成「没给原因」。修后 `cause:` 键 **0** 处；唯一消费者（stderr 行）与测试同步改为 `reason`，并把「`cause` 不得回归」写成断言。
3. **null-vs-zero 此前【无处声明】**：ready-pool-starvation.ts 全 `null`（读不到 ⇒ null，⛔ 不是 0），sh-census-check.ts / shipped-set-rules.ts / shipped-shell-reachability.ts 全 0 —— 两种都成立，但谁都没说，读者无法知道自己看的数字遵循哪一套。

修法 = **抽出缺失的那个 helper**（⛔ 不是「绕过已有 helper」：`driver-result.ts#notEvaluated` 是 `{state:"not-evaluated"}` 的**判定联合体**，结构上装不下报告体 —— 缺的就是它）：

- `plugin/scripts/not-evaluated-report.ts` —— 报告级 NOT-EVALUATED 信封的唯一构造器：
  - 骨（`evaluated`/`reason`/`countsPolicy`）**最后展开** ⇒ 报告体在运行期也覆盖不了它（有负臂：报告体夹带 `evaluated:true` 仍返回 `false`）；
  - 报告体在**类型层**禁止携带 `evaluated`/`reason`/`cause`/`countsPolicy`（`?: never`）⇒ 转换点无法再把漂移写回来；
  - `reason` 为空/非串 ⇒ **抛出**（空原因就是缺陷本身，不是它的简短形式）；`countsPolicy` 缺省/非法 ⇒ 抛出（**不给默认值**正是第二处漂移的成因）；
  - `countsPolicy: "null" | "zero"` 是**必填具名字段** ⇒ 「这套数字怎么被清空的」从约定变成一条读数（`grep -n countsPolicy plugin/scripts/*.ts` 一屏可读完）；
  - `emptiedCountsViolations()` 把声明的策略变成**可对照报告判定**的读数，违约时**具名到字段路径**（硬规则 3：枚举，不布尔）。
- 七个文件全部改为经它构造，各自策略**显式声明**：ready-pool-starvation.ts = `"null"`；sh-census-check.ts / shipped-set-rules.ts / shipped-shell-reachability.ts / touches-relax-tighten.ts / routine-file-gate.ts / role-carrier-criterion-address-check.ts = `"zero"`（本次没扫到东西 ⇒ 定义上是 0，靠 `evaluated:false` + `reason` 与「真的没东西」分开）。routine-file-gate.ts 的两条 escalation 臂与两条 producer 臂（无报告体，仅两骨）走 `notEvaluatedEnvelope()`。
- `plugin/scripts/capability-catalog-declarations.json` 补一条 `not-evaluated-report.ts` 的六字段声明 —— 新 plugin 脚本必须在 capability catalog 里可分类（`capability-catalog.test.mjs` 的 `unclassified == 0` 是硬闸；首个 `--for-task` 跑就是被它挡下的，读数 510 scripts | 509 declared | 1 unclassified）。
- `plugin/test/not-evaluated-report.test.mjs` 把这件事**钉住**（种群 = finding 点名的七个文件，写成显式清单而非 glob）：必须 import 构造器；不得再自建超额度字面量（额度**按文件实测**、逐条注明理由，⛔ 不是一刀切 0 —— 一刀切会被「换个字段名」满足）；不得出现 `cause:` 键；策略字面量必须与表一致。
- **负控制实跑**（`negative-control-red.txt` / `negative-control-restored-green.txt`）：把 sh-census-check.ts 改回 `cause:` + 自建 `evaluated:false` + 非法策略 ⇒ **3 条臂变红，exit 1**；恢复 ⇒ **9/9 绿，exit 0**。

**未覆盖面（⛔ 不得读作「全仓已无双份」）**：本次种群 = finding 点名的七个文件。全仓 `grep -l "evaluated: false" plugin/scripts/*.ts` 约 90 个文件带该字面量，其中多数是**判定级**（`{evaluated:false, reason}`，无报告体）。把「报告体级信封」这一类的种群扩到全仓是**另一个** finding，不在本任务定义内 —— 此处只报读数、不声称覆盖。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `not-evaluated-envelope-nine`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798803948836`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Dark axes (ADR-007)

- L_D import-graph-check: files=885 edges=2953 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2027-01-01 本任务 worktree 实测；新增的 `not-evaluated-report.ts` 是一条新的**单向**边，不构成 SCC）
- L_G 该轴仍暗,理由:本任务只把七个文件内联的信封骨收进一个新模块并删掉重复，未新增/移动模块边界或包结构，也未跑 archguard 重算 god-package/duplicate 分组，故本 diff 无独立的 L_G 读数

## Evidence

- `.quay/ac-envelope-nine/readings.txt` — 七个文件 before(develop)/after(HEAD) 的代码位置计数：手搓 `evaluated:false` **12 → 1**，`cause:` 键 **2 → 0**，外加每文件的构造器调用数与 `cause`/策略实测。
- `.quay/ac-envelope-nine/negative-control-red.txt` — 注入缺陷（`cause:` + 自建信封 + 非法策略）后 3 臂红、exit 1。
- `.quay/ac-envelope-nine/negative-control-restored-green.txt` — 恢复后 9/9 绿、exit 0。
- `.quay/ac-envelope-nine/scoped-gate.log` — `scripts/test.sh --for-task … --allow-thin` 的 scoped 门输出（含 capability-catalog 18/18 与被它挡下时的那次读数）。
- 被改动的既有测试：`plugin/test/role-carrier-criterion-address-check.test.mjs`（`report.cause` → `report.reason`，并新增「`cause` 不得回归」断言；⛔ 未删任何断言）。

## Touches
- `plugin/scripts/ready-pool-starvation.ts`
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/shipped-shell-reachability.ts`
- `plugin/scripts/touches-relax-tighten.ts`
- `plugin/scripts/routine-file-gate.ts`
- `plugin/scripts/role-carrier-criterion-address-check.ts`
- `plugin/scripts/not-evaluated-report.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/not-evaluated-report.test.mjs`
- `plugin/test/role-carrier-criterion-address-check.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine.md`
---
id: gap-routine-semantic-dedup-scan-duplicate-readcheckercost
title: "semantic-dedup-scan: The same symbol name parses the same
  checker-cost.jsonl carrier with the same skip-malformed loop, differing only
  in an added Number.isFinite(ms) predicate"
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
The same symbol name parses the same checker-cost.jsonl carrier with the same skip-malformed loop, differing only in an added Number.isFinite(ms) predicate

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796952100026` · ts `2026-12-11T01:21:40.026Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|duplicate-readcheckercost`
- 观测符号：`readCheckerCost`
- 涉及文件：
- `plugin/scripts/checker-cost.ts:102`
- `plugin/scripts/verification-marginal-return.ts:209`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
merge into one reader parameterized by a record predicate

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|duplicate-readcheckercost` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T01:21:40.026Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `duplicate-readcheckercost`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796952100026`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

### AC1 —— finding 逐字复核（先取来源，再判）

来源记录（`.quay/routine-findings.jsonl:4465`，逐字）：

```
{"ts":"2026-12-11T01:21:40.026Z","kind":"finding","routine":"semantic-dedup-scan","probe":"semantic-dedup-scan","runId":"semantic-dedup-scan-1796952100026","findingId":"duplicate-readcheckercost","concept_key":"semantic-dedup-scan|duplicate-readcheckercost","concept_key_reason":null,"dupKind":"same-symbol-multi-file","subject":null,"symbols":["readCheckerCost"],"files":["plugin/scripts/checker-cost.ts:102","plugin/scripts/verification-marginal-return.ts:209"],"verdict":"real-duplication","rationale":"The same symbol name parses the same checker-cost.jsonl carrier with the same skip-malformed loop, differing only in an added Number.isFinite(ms) predicate","suggestedAction":"merge into one reader parameterized by a record predicate","margin":null}
```

动手前在 `develop` 基线上逐点核对（不是转述）：两个坐标**命中且确为**同形函数 ——
`checker-cost.ts:102` 与 `verification-marginal-return.ts:209` 各有一个
`export function readCheckerCost(file: string): CheckerCostRecord[]`，函数体逐字同构
（`existsSync` 早退 → `split("\n")` → `trim()` 空行跳过 → `JSON.parse` in try → `r && typeof r.name === "string"` 守卫 → catch 静默跳过），
唯一差异是 vmr 那份多一个 `&& Number.isFinite(r.ms)`。⇒ 与 finding 的 `real-duplication` 判词一致
（不是 divergent-implementation：两份的**读取语义**在其余每一行上都相同）。

定义数 A/B（`grep -c 'function readCheckerCost'`）：

```
before (develop)  checker-cost.ts: 1   verification-marginal-return.ts: 1   ⇒ 2 份定义
after  (本分支)   checker-cost.ts: 1   verification-marginal-return.ts: 0   ⇒ 1 份定义
```

### AC2 —— 处置：**修掉**（不是「已注意到」）

共享读取者 `plugin/scripts/checker-cost.ts:117` `readCheckerCost(file, accept?)` 接受一个
**record predicate**：永远在线的形状守卫（`r && typeof r.name === "string"`）之上，调用方按自己
的数据集追加一条谓词，⛔ 不再各自维护 skip-malformed 循环。

`plugin/scripts/verification-marginal-return.ts:214` 删掉私有循环，改为
`readCostRows(file) = readCheckerCost(file, (r) => Number.isFinite(r.ms))`（成本要拿 `ms` 求和 ⇒
非数值行必须先剔除，否则 `aggregateCost` 把成本静默算成 NaN）。同文件的局部
`interface CheckerCostRecord` 也删掉，改成 `export type { CheckerCostRecord }` 从共享模块再导出
（`verdict?: CheckerVerdict` ⊂ `string`；vmr 只把 `r.verdict` 当 map 键/等值比较用，无需任何窄化）。

同一载体的其它读者**核对过、未并入**（写明理由，不是漏查）：
- `plugin/scripts/guard-lineage-check.ts:204` `readVerdicts` —— 不同符号、不同输出形状（边解析边
  聚合 verdict 统计，不返回记录数组），不是本 finding 点名的 same-symbol 重复；
- `plugin/scripts/trend-check.ts:289` / `plugin/scripts/execution-throughput-profile.ts:218` ——
  已用共享的通用 `readJsonLines` / 通用 source-spec 读取器（由更早的 `readjsonlines-seven-defs-three-behaviors`
  finding 统一），没有第二份 checker-cost 专用循环。

**新增长效仪器**（本任务结案后仍防止它再长回来），`plugin/test/verification-marginal-return.test.mjs` 三条：
1. 单一来源 ratchet —— `plugin/scripts` 下 `function readCheckerCost` 恰好只有 1 处（`checker-cost.ts`）；
2. 负控制 —— vmr 不得再定义它，且必须 `import` 共享的那个并传 `Number.isFinite(r.ms)` 谓词
   （只删不 import 仍会过第 1 条，这一半才是「提取了」与「只是删了」的判别）；
3. 谓词是真谓词 —— 只带 `name` 的行被共享读取者保留，缺 `ms` / `ms` 非数值的行被 vmr 的成本读取者剔除。

**实跑证据**：

```
$ node --no-warnings --experimental-strip-types --test plugin/test/verification-marginal-return.test.mjs
ℹ tests 44   ℹ pass 44   ℹ fail 0

$ node --no-warnings --experimental-strip-types --test plugin/test/inner-wakeup-heartbeat-check.test.mjs
ℹ tests 66   ℹ pass 66   ℹ fail 0
```

（第二个文件是共享读取者的**另一个生产消费者** —— 改共享读取者必须同时跑它，⛔ 只看新增的那份。）

ratchet 自身的负控制（注入第二份定义 ⇒ 必须红，证明它不是恒真检查）：

```
$ printf 'export function readCheckerCost(x: string) { return [x]; }\n' \
    > plugin/scripts/__mutation_probe_readcheckercost.ts
$ node ... --test plugin/test/verification-marginal-return.test.mjs
✖ duplicate-readcheckercost: readCheckerCost 在 plugin/scripts 下只有一个定义（checker-cost.ts）
ℹ pass 43   ℹ fail 1
（探针文件随即删除；语料库恢复后重跑 44/44 绿）
```

Effect Prediction 的可跑核（结案时存量）：`.quay/routine-findings.jsonl` 里同 concept_key 的
**finding 记录数 = 1**（即本 finding 自身；0 条后续复发）。修复后用同一条命令复跑，
「后续记录数 = 0」才成立 —— 这是**观察项**，本任务不把尚未发生的生产轮次当作已取得的证据。

### ADR-007 暗轴记录

- L_G archguard: cycles=0
  entitySccCount=0
  directoryCycleCount=0
  directoryCyclesEvaluated=true
  scopes=6
  exit=0
  command: `node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`
  reading: 六个 scope（src / scripts / quay-native-src / quay-github-src / quay-backlog-src / experiments-scripts）
  全部 `evaluated=true`，`PASS — no dependency cycles in any scope`。

## Touches
- `plugin/scripts/checker-cost.ts`
- `plugin/scripts/verification-marginal-return.ts`
- `plugin/test/verification-marginal-return.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-duplicate-readcheckercost.md`

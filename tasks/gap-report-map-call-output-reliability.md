---
id: gap-report-map-call-output-reliability
title: report 的 map 调用输出不可靠：65 次真实 map 尝试中 14 次（21.5%）以四种形态失败，且 prompt
  长度不是分隔面——生产 latest 因此永远等不到一份合格的真实 Claude report
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding

**结论**：`report run --model` 的 map 阶段在真实生产规模上**结构性不可靠**——65 次真实 map 尝试中 14 次失败（21.5%），失败分成**四个不同机制**；而「prompt 太长」这一直觉解释**被读数否证**（<100k 桶里 ok 与 fail 同住，21% 失败率）。这是 GOAL-920 退出条件⑥（AC-1004）与 `gap-ac1020-coldstart-real-project-roots` AC3/AC4/AC5 的共同机械根。

### 一、触发读数（2026-12-21T11:2xZ 当场复算，主检出 `/data/home/yale/work/quay`）

数据源：`.quay/reports/runs/*/run.json` 的 `modelCalls[]`，三次真实 Claude map/reduce run，三个快照 `snap:68ff291a…` / `snap:605a2e3a…` / `snap:e549be43…`。谓词：`kind === "map" && status !== "reused"`。

**聚合：65 次 map 尝试，14 次失败 = 21.5%。**

| runId | phase | map 尝试 | ok | fail | 失败率 |
|---|---|---|---|---|---|
| `rep-20261220T050529Z-2cb334` | failed | 10 | 5 | 5 | 50% |
| `rep-20261220T051451Z-98a1f1` | failed | 23 | 20 | 3 | 13% |
| `rep-20261220T053015Z-4184f5` | failed | 32 | 26 | 6 | 19% |

### 二、四种失败形态（`terminal` 逐字 + promptChars 区间）

| terminal | reason（逐字，截断） | n | promptChars |
|---|---|---|---|
| `SCHEMA_INVALID` | ``the payload has no `claims` array`` | 6 | 95,929 – 476,864 |
| `TIMEOUT` | `spawn timeout after 300000ms (SIGKILL): claude-fjdac` | 3 | 145,189 – 485,700 |
| `PAYLOAD_UNPARSEABLE` | `the JSON object does not parse: Expected ',' or '}' after property value in JSON at position 41243` | 3 | 89,566（三条同一位置，`map:23` attempt 1/2/3） |
| `SCHEMA_INVALID` | `unitId "codex-stage1-live-proof-check|ac#4" is not an id this request named` | 2 | 145,189 / 455,449 |

**四者不是同一条缺陷的四种说法**：①②是模型输出的**结构**不合格；③是**确定性**的 payload 损坏（同一 inputKey 三次重试同一字节位置，⛔ 不是随机抖动）；④是模型**臆造 unitId**（引用完整性），与解析无关。

### 三、prompt 长度**不是**分隔面（这一条决定本任务不能做成「阈值闸」）

| promptChars 桶 | n | fail | 失败率 |
|---|---|---|---|
| < 100k | 19 | 4 | **21%** |
| 100k–130k | 4 | 0 | 0% |
| 130k–160k | 32 | 5 | **16%** |
| ≥ 400k | 10 | 5 | 50% |

⇒ **<100k 桶里成功与失败交错**（成功的 `map:24` 83,130 / `map:21` 91,357 / `map:20` 93,679 与失败的 `map:23` 89,566 / `map:22` 95,929 同一量级）。任何单一 prompt 长度阈值都会同时切掉大量成功调用、又放过大半失败调用。⛔ 不得为本缺陷设长度阈值（硬规则 4：为一个**未被测量出分隔性**的量设阈值不是测量）。真实的分隔面尚未找到——这正是本任务的第一步工作。

### 四、为什么这是 AC-1004 / AC-1020 的机械根

AC-1004 要求正式 latest 由「真实 Claude map/reduce + citations 逐条绑定」的 report 持有。三次真实 run 全部因上述失败而 `phase:"failed"`，因此在修复之前**生产 latest 不可能由合格 report 持有**（当前持有者 `rep-20261221T010535Z-6f1d38` 是 deterministic，`modelCalls:0`、`usage.actual:null`）。`gap-ac1020-coldstart-real-project-roots` 的 AC3/AC4/AC5 读的也是同一个 report 臂。

### 五、为什么不在原任务里修

`gap-goal920-latest-promotion-model-citation-gate` 的 Touches 是闸门本身（`report-run-store.ts` / `report-service.ts` + 5 个测试文件），**不含** `plugin/scripts/report-model-host.ts` 与 `packages/quay/src/report/report-model-call.ts`；该任务已明写「修复面不在本任务的 Touches」。故独立立案。

### 六、既有覆盖（不重复实现）

`plugin/test/quay-report-map-reduce-replay.test.mjs` 的 arm E 已经实现「引用了未知 unit/claim 的 claim 被具名拒绝」——**拒绝机制是对的，缺的是让模型不臆造**（现象：整条 run 因此 failed）。⛔ 不得把 arm E 当成已覆盖而关掉本任务。

## AC

- [x] AC1｜**四个失败形态各自可复算，且读数来自生产载体。** 贴一条可复跑脚本，从 `.quay/reports/runs/*/run.json` 的 `modelCalls[]` 复算出「65 / 14 / 21.5%」与四形态计数「6 / 3 / 3 / 2」，逐字贴输出。⛔ 不以 fixture 满足此条（硬规则 4 推论三：判据必须读生产载体）。
- [x] AC2｜**「长度不是分隔面」这一条本身是判据，且能取假。** 贴分桶表与 <100k 桶内 ok/fail 的具体 callId + promptChars，证明任何单一长度阈值都同时误伤两端；负控制：把同一分桶谓词打在一份**已知可分**的合成样本上必须显示出分隔（证明分桶函数本身会报告分隔，不是恒报「不可分」）。
- [x] AC3｜**结构失败可重试/可修复。** 对 `the payload has no \`claims\` array` 与 `the JSON object does not parse` 两类，实现「解析失败 ⇒ 带具名错误的修复重试（或缩小 batch 重切）」。正面臂：同一 inputKey 在重试后成功；负控制：重试耗尽后仍失败且 reason 具名（⛔ 不静默降级为空 claims）。
- [x] AC4｜**unitId 臆造在结构上被消除或被修复，而不是靠拒绝。** 现状是「模型返回未点名的 unitId ⇒ 整条 run failed」；本 AC 要求给出并实现一个让模型**不可能**臆造 unitId 的形状（例如按序号而非 id 引用、或把合法 id 集合逐条注入并在解析侧做最近邻修复），并贴正负两臂：合法集合全通过；人为注入一个未点名 id 时修复臂把它纠正回具名 id 且留下读数。
- [x] AC5｜**TIMEOUT 与可解析性是两个机制，代码里是两条独立路径。** 贴读数证明 300s 超时那 3 条与解析失败那 9 条在 promptChars / actualTokens / wallMs 上可区分（超时者的 wallMs 恒为 300000，解析失败者不是），并贴两处代码路径（⛔ 同一条 `catch` 里两种 reason）。
- [x] AC6｜**固定语料上的前后对照。** 在固定的 replay 语料（上述 3 个 snapshot 的 65 次调用）上重跑，贴改前失败数 **14/65** 与改后失败数；⛔ 「测试绿了」不代替该读数；每一条残留失败必须具名（「消失了」不算读数）。
- [x] AC7｜**生产读数（真实模型）。** 修复后用真实 `--model` 跑一次完整 report，`run.json` 的 `phase === "succeeded"` 且 `modelSynthesis.source === "model"` 且 `modelCalls > 0`。⛔ 真实调用失败是真实读数：按具名原因报告并停在未勾，不得退回 deterministic 凑绿。

## DoD

**真实落地 = 生产 workspace 里真的跑出过一份 `phase:"succeeded"` 的真实 Claude map/reduce report，且四个失败形态各自有可复跑的读数与负控制，而全程没有设过任何未经测量的阈值。**

1. **生产载体**：`.quay/reports/runs/<newRunId>/run.json` 的 `phase == "succeeded"`、`modelSynthesis.source == "model"`、`modelSynthesis.modelCalls > 0`、`usage.actual` 为有限数；贴该 manifest 的关键字段逐字。
2. **可被打红**：AC2 的负控制（合成样本上分桶必须报告分隔）与 AC3/AC4 的负臂都在，且改坏实现时会红。
3. **判据不空转**：AC6 的 14/65 是**改前**实测值，改后值必须同一条脚本复算，⛔ 不是重打一遍数字。
4. **⛔ 零未测量阈值**：`grep -rn "promptChars" packages/quay/src/report/ plugin/scripts/report-model-host.ts` 的每一处命中逐条说明它不做阈值判断；若出现任何 `promptChars > <4位数>` 形式的比较，本 DoD 不成立。
5. **证据留痕**：上述读数落成 `.quay/gap-report-map-call-output-reliability/` 下的证据文件，可被下一轮独立复算。

## Evidence

**AC1 — 四形态从生产载体复算**（`node .quay/gap-report-map-call-output-reliability/recompute-ac1.mjs`，2026-12-21T12:46Z，任务 worktree）：

```
TOTAL: 65 map attempts, 14 failed, 21.5% failure rate
shape counts: 6 / 3 / 3 / 2  (sum 14; unmatched 0)
AC1 OK: 65 / 14 / 21.5% and shapes 6 / 3 / 3 / 2 recomputed from the production carrier.
```

**AC2 — 长度不是分隔面，且分桶函数能取真**（`ac2-separability.mjs`）：`<100k` n=19 ok=15 fail=4（21%）；`<130k` n=4 fail=0；`<160k` n=32 fail=5（16%）；`>=400k` n=10 fail=5（50%）⇒ `SEPARATES? false`；<100k 桶内 ok `map:16@96011 … map:24@83130`（15 条）与 fail `map:23@89566 ×3, map:22@95929`（4 条）同住。负控制（合成样本 `fail ⇔ promptChars >= 130000`）分桶全纯 ⇒ `SEPARATES? true`。

**AC3 — 解析失败按具名原因修复且缓存键不变**（`node --test plugin/test/quay-report-claude-map-reduce.test.mjs` 12/12 pass）：`#H` 解析失败被一条**点名该失败**的修复 prompt 重试成功，且修复结果缓存在**原请求**的 inputKey 下；`#H2` 修复永不收敛时保持 `failed after 3 attempt(s): PAYLOAD_UNPARSEABLE: …`——⛔ 不是空 `claims` 数组、⛔ 不写 shard。

**AC4 — 位置引用让臆造不可表达**（同测试 `#J` / `#J2`）：`#J` claim 以 0-based POSITION 引用，越界位置是具名 `CITATION_UNKNOWN`（⛔ 不 clamp）；`#J2` 臆造的 `unitId "codex-stage1-live-proof-check|ac#4"`（逐字来自 `…4184f5:map:12`）被纠正回请求点名的 id，且那次臆造尝试仍留在 ledger 上。

**AC5 — TIMEOUT 与解析是两条独立路径**（`ac5-two-paths.mjs`）：生产 carrier 中 transport 失败 `wallMs` = 300319 / 300365 / 300362 且 `actualTokens: null ×3`；parse 失败 `wallMs` = 2311–244794 且有真实 token 数；`report-model-call.ts` 在调用点分别调 `classifyTransportFailure(r.error)` 与 `classifyAnswerDocument(answer, …)`，旧的单表达式 `r.error ? /timeout/…` 分类已不存在（`#K`）。

**AC6 — 固定语料前后对照**（`ac6-replay.mjs`，同一 65 条 carrier 记录，只改适配器的修复预算）：`before` **14/65** failed；`after` **3/65** failed（11 条被修复臂救回），残留 = 3 条 `TIMEOUT: spawn timeout after 300000ms (SIGKILL)`（逐条具名）；`control`（修复答案被换成畸形）**14/65** —— 修复不是橡皮图章。三模式下 `stableResumeKeys=true`。

**DoD4 — 零未测量阈值**：`dod4-promptchars-no-threshold.txt` 逐条列出 `promptChars` 的每一处命中，comparison-shaped（关系运算符 + 4 位以上字面量）命中数 = 0。

**AC7 — 生产读数（真实模型，2026-12-21T16:27:05Z｜本地 2026-12-22 00:27）**：run `rep-20261221T150526Z-9937f0`（生产 root `/data/home/yale/work/quay` 的 `.quay/reports/runs/rep-20261221T150526Z-9937f0/{run.json,report.json}`）。`node .quay/gap-report-map-call-output-reliability/ac7-production-reading.mjs --run rep-20261221T150526Z-9937f0` 退出 0 并打印 `AC7 OK`：

```
phase=succeeded  reportId=report:6da8d0d6cf70b96fe19fff3560cbace7b44276eb7c280f7a3507688711e64fea
modelSynthesis.source=model  modelSynthesis.modelCalls=45  modelSynthesis.reusedShards=6
modelSynthesis.servedModel="v4.1flash"  usage.actual=10600805  usage.unavailable=false
snapshot.tasks=3698  report.items=12869  report.claims=168  durationMs=4897469
```

**执行面（必须逐字记录）**：本次 run 由**修复后的代码**执行——任务 worktree 的 `packages/quay/bin/quay.ts`，且 `QUAY_PLUGIN_ROOT=<worktree>/plugin`。⚠️ 不设该 env 时 `core/plugin-root.ts` 的 worktree 重定位（constraint ①）会把 host 解析回主检出的**旧** `report-model-host.ts`：`rep-20261221T133316Z-79c39b` 的 `map:11` a2/a3 两次 `a claim entry has no unitId` 就是「新 adapter + 旧 host」偏移（旧 host 不认 `unitIndex`），读成产品缺陷会误诊。run 参数为预算而非长度阈值：`timeoutMs=900000, maxTurns=4, concurrency=4, retries=2, maxWallMs=7200000`。

**失败→修复的逐条读数**（`run.json` 的 `modelCalls[]`：15 次非 ok 尝试分布在 14 个调用上，这 14 个调用最终全部 ok、0 条残留；除 `reduce:L2:1` 的超时重试外，每个失败调用的 a2 `promptChars` 都比 a1 大 ≈500–720 字符 ⇒ 确实换了修复 prompt）：

| callId | a1 terminal | a1 promptChars | a2 status | a2 promptChars | a2 wallMs |
|---|---|---|---|---|---|
| map:6 | CITATION_UNKNOWN | 443034 | ok | 443661 | 116793 |
| map:7 | CITATION_UNKNOWN | 458957 | ok | 459583 | 121518 |
| map:8 | CITATION_UNKNOWN | 489449 | ok | 490072 | 128626 |
| map:9 | CITATION_UNKNOWN | 515871 | ok | 516511 | 282858 |
| map:10 | CITATION_UNKNOWN | 493185 | ok | 493798 | 417436 |
| map:12 | SCHEMA_INVALID（no `claims` array） | 539036 | ok | 539593 | 347884 |
| map:14 | SCHEMA_INVALID（no `claims` array） | 453808 | ok | 454365 | 152548 |
| map:21 | CITATION_UNKNOWN | 522841 | ok | 523455 | 186351 |
| map:24 | CITATION_UNKNOWN | 577570 | ok | 578185 | 297624 |
| map:26 | CITATION_UNKNOWN | 467566 | ok | 468188 | 413844 |
| map:28 | PAYLOAD_UNPARSEABLE | 457525 | ok | 458166 | 137903 |
| reduce:L2:0 | PAYLOAD_NOT_JSON | 662572 | ok | 663147 | 49457 |
| reduce:L2:1 | CITATION_UNKNOWN | 301007 | a2 TIMEOUT 900389ms → a3 ok | a3 301007 | 287722 |
| reduce:L3:0 | CITATION_UNKNOWN | 963100 | ok | 963699 | 108135 |

唯一的 TIMEOUT 发生在 `reduce:L2:1` 的**修复尝试**上，而 `a3` 的 `promptChars=301007` 与 `a1` **完全相同（不是 301605）**——传输失败重问的是**原 prompt**，这正是 AC5「两条独立路径」的生产实证（TIMEOUT 不拿去换修复 prompt）；随后成功。

**证据脚本修正（本轮发现并修）**：`ac7-production-reading.mjs` 原先按 `<root>/.quay/reports/reports/<reportId>.json` 找 report，该路径不存在（真实落点 = `reportFilePath(root, runId)` = `<root>/.quay/reports/runs/<runId>/report.json`，`report-run-store.ts:352`）⇒ 会把 succeeded 的 run 读成 `modelSynthesis=null` 假红。已改；本行读数即改后脚本输出。


## Dark axis（ADR-007）

- L_G：该轴仍暗,理由:本任务只修 report map/reduce 的调用输出路径（report-model-call.ts / report-model-host.ts），不改变包依赖结构；本轮未运行 archguard 的 L_D/L_G 读数，故不以该轴判本任务。
## Touches

- plugin/scripts/report-model-host.ts
- packages/quay/src/report/report-model-call.ts
- plugin/test/quay-report-map-reduce-replay.test.mjs
- plugin/test/quay-report-claude-map-reduce.test.mjs
- tasks/gap-report-map-call-output-reliability.md
- .quay/gap-report-map-call-output-reliability/README.md
- .quay/gap-report-map-call-output-reliability/.gitignore
- .quay/gap-report-map-call-output-reliability/corpus.mjs
- .quay/gap-report-map-call-output-reliability/recompute-ac1.mjs
- .quay/gap-report-map-call-output-reliability/ac2-separability.mjs
- .quay/gap-report-map-call-output-reliability/ac5-two-paths.mjs
- .quay/gap-report-map-call-output-reliability/ac6-replay.mjs
- .quay/gap-report-map-call-output-reliability/ac7-production-reading.mjs
- .quay/gap-report-map-call-output-reliability/dod4-promptchars-no-threshold.txt
- .quay/gap-report-map-call-output-reliability/tests-repair-position-paths.tap

## Blocker

**2026-12-21T13:27:33.657Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/7，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

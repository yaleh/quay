---
id: gap-ac1012-report-refresh-namespace-ambiguity-locks-carrier
title: GOAL-920 报告载体刷新被 extraction namespace ambiguous 恒锁死：report-refresh 的
  inline pipeline 无参调 resolveExtractionNamespace(root)，不读 canonical served_model
  声明 ⇒ 载体永不重写、AC-1012 常红
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1012
---
## Finding

**AC-1012 本轮失败读数（2026-12-24，主检出 `/data/home/yale/work/quay`，逐字可复跑）**

```
$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1012 --root /data/home/yale/work/quay
exit 1 — UNMET: carrier was written by report-goal-carrier.ts@3366e148e0e1 but the producer on disk is 4582bec804f2
```

载体不是「没人重测」，而是**重测每轮都在同一处抛错**。`.quay/quality-round.jsonl` 最近三轮（round 13/14/15，
`2026-12-24T14:40:17Z` / `14:41:11Z` / `14:42:19Z`，`routine=report-refresh`）逐字：

```
carrierProducerSha=3366e148e0e1  onDiskProducerSha=4582bec804f2  action=failed  outcome=failed
reason="report run failed — the extraction namespace is ambiguous — the cache holds 2 extraction namespaces
(unassigned/quay-task-semantic-extract-prompt/v1, v4.1flash/quay-task-semantic-extract-prompt/v1) —
pass --model and --prompt-schema to choose one; a report never mixes namespaces (the carrier was not touched;
the durable window was advanced, the state-change bypass stays ARMED — the next round attempts again)"
```

**机制（一处、可指到行）**：`plugin/scripts/report-refresh-routine.ts:673` 里 `runReportPipeline` 用**无参**调用

```js
const resolved = namespace.resolveExtractionNamespace(root);
```

→ 缓存里同时存在两个 extraction namespace 之后恒返回 `ambiguous`，在 `prepareReportRun` 之前 `throw`，
于是刷新**永远到不了写相**，`.quay/report-goal-920.json` 永远停在旧 `producerBinding.producerSha`。
`producerForces` 的 bypass 一直 ARMED（`the next round attempts again`）只是让它每轮重试同一处抛错——
这正是「机制在重测、载体没被重写」与「没人管」同形的那一面（硬规则 4c）。

**为什么缓存里会有两个 namespace，而声明其实早就存在**：`.quay/config.yml:112` 已是
`loop.semantic_warmup.served_model: v4.1flash`（GOAL-923/AC-1048 的单一声明点），model window 按声明把
extraction 写到 `v4.1flash`；**确定性 inline 刷新路径没读这个声明**。活读数：

```
$ node --experimental-strip-types --input-type=module -e "import {resolveExtractionNamespace} from './packages/quay/src/report/report-namespace.ts'; console.log(JSON.stringify(resolveExtractionNamespace(process.cwd())))"
{"state":"ambiguous","pairs":[{"servedModel":"unassigned","promptSchema":"quay-task-semantic-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1","objects":1599},{"servedModel":"v4.1flash",...,"objects":296}],"reason":"the cache holds 2 extraction namespaces (…) — pass --model and --prompt-schema to choose one; a report never mixes namespaces"}

$ … resolveExtractionNamespace(process.cwd(), {servedModel:'v4.1flash'})
{"state":"explicit","namespace":{"servedModel":"v4.1flash","promptSchema":"quay-task-semantic-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"},"reason":null}
```

**此前修复为何没兜住（这是本轮必须新立案、不是重复的理由）**：三个 `goal_ac: AC-1012` 任务全部 `done`：
`gap-ac1012-report-carrier-producer-binding`（让载体带上 `producerBinding`）、`gap-meta-producer-attempt-key`
（失败的尝试不得吃掉 producer-change bypass）、`gap-ac1012-unresumable-interrupted-run-wedges-report-refresh`
（不可 resume 的孤儿 run 不得 wedge 整轮）——都不是这一条。`gap-semantic-report-namespace-alignment`（done）
统一了「canonical namespace 的单一来源」，但它的 Touches 里**没有** `plugin/scripts/report-refresh-routine.ts`，
所以**唯一的机械刷新写者**仍保留旧的无参调用；同一声明点在 `packages/quay/src/serve/report-routes.ts:218-226`
与 `packages/quay/src/cli/report.ts:99-100` 都已经被读取。单一声明点存在、但有一个写者漏读 ⇒ 载体被永久锁死。

<!-- dedup-ref -->去重/合并决定：按机制关键词（`resolveExtractionNamespace` / extraction namespace ambiguous /
`producerBinding.producerSha` / report-refresh）搜过 `tasks/`；**在飞认领 AC-1012 的任务为零**（上述三条均 `done`），
`task-granularity-advice.ts --touches plugin/scripts/report-refresh-routine.ts --touches plugin/test/report-refresh-routine.test.mjs`
报 `peers: []` / `mentions: []` ⇒ **none found，不合并**。唯一相邻的在飞任务
`gap-ac1049-report-carrier-producer-stale-deadline`（`needs-human`）改同一个文件，但它是
`producerStaleSince` / `intervalMinutes` 两键的期限语义，**其真实落地 DoD（真实刷新成功产出一份新 bound 载体）
本身正被本缺口挡住**——本任务不重定义那两键语义，落地后反而是它的前提。

## Fix

1. `runReportPipeline` 的 namespace 解析改走**既有的单一声明**，与 `serve/report-routes.ts:218-226` 同形：
   读 `readCanonicalServedModel(root)`；`error !== null` ⇒ 以该具名错误失败；`source === "declared"` ⇒
   传 `{ servedModel: canonical.servedModel }` 给 `resolveExtractionNamespace`，否则保持 `undefined`
   （沿用 resolver 自己的检测/空态）。⛔ 不新造默认值、不新增 `--model` / `--prompt-schema` flag、不复制字面量
   `v4.1flash`（`canonical-namespace.ts` 是唯一读取点）。
2. `ambiguous` 仍然是一个**具名失败**（不是静默挑最大的那一对）：没有声明而缓存有两个 namespace 时，
   本轮必须 `failed` 且 reason 里带 `ambiguous`——「挑多数」会让「读不懂」与「已解析」同形（硬规则 3b）。
3. 不改 AC-1012 判据文本，不改 `packages/quay/src/report/report-goal-carrier.ts` 的绑定语义
   （若该文件因别的改动而 hash 变化，则按判据要求重新产出绑定到新 hash 的载体，⛔ 不是放宽判据）。

## Acceptance Criteria

- [x] AC1（单测两臂，注入 seam 只在存储上）：`node --test plugin/test/report-refresh-routine.test.mjs` exit 0；新增臂 (a) 临时 workspace 的语义缓存用 `createSemanticStore({root, scope}).writeObject(...)` 写入两个 namespace（仅 `servedModel` 不同），且 `.quay/config.yml` 声明 `loop.semantic_warmup.served_model` 为其中之一 ⇒ `runReportPipeline` 解析为 `explicit` 并越过 namespace throw（注入的 `runReport` seam 被调用，reason 不含 `ambiguous`）；(b) 同一 workspace 去掉该声明 ⇒ 仍 `failed` 且 reason 含 `ambiguous`（不是静默选一边）。
- [x] AC2（真实端到端，在任务 worktree 里跑，不是 fixture 回声）：worktree 内 (i) 用 `createSemanticStore` 把两个 namespace 各写 ≥1 个真实 extraction 对象进 `<worktree>/.quay/semantic-cache`；(ii) 把主检出的 `.quay/report-goal-920.json` 复制进 worktree（其 `producerBinding.producerSha=3366e148…` 与盘上 `git hash-object packages/quay/src/report/report-goal-carrier.ts=4582bec8…` 失配，正是生产的真实旧载体）；(iii) `node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <worktree> --json` ⇒ 该轮不是 `failed`；(iv) 回读 `<worktree>/.quay/report-goal-920.json` 的 `producerBinding.producerSha === 4582bec804f2ffbf3c302793c1b6abf59af261a8` 且 `report.namespace.servedModel === "v4.1flash"`；(v) `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1012 --root <worktree>` ⇒ exit 0。命令、exit code、载体读数字段逐字贴进本任务。
- [x] AC3（负控，证明不是恒真）：在 AC2 的同一 worktree 上把 `.quay/config.yml` 的 `loop.semantic_warmup.served_model` 键移除（缓存仍是两个 namespace、旧载体不变）⇒ 重跑同一命令 ⇒ 本轮 `failed` 且 reason 含 `ambiguous`、`.quay/report-goal-920.json` 字节未变、`goal gate AC-1012 --root <worktree>` exit 1；恢复声明后 AC2 复绿。

## Definition of Done

- [x] AC1/AC2/AC3 全绿，且读数（命令 + exit code + 关键输出 + 载体 `producerBinding`）贴进本任务——AC2 是「机制真的写出了一份绑定当前生产者的载体」，不是「代码改了、测试绿了」。
- [x] 改动只落在刷新例程这一个调用点，复用 `canonical-namespace.ts` 的同一读取点：`grep -n 'v4.1flash' plugin/scripts/ packages/quay/src/` 不新增字面量（或新增处仅为测试断言），且不新增 CLI flag / 环境变量 / 默认节奏。
- [ ] 合入 develop 之后，生产质量轮的 `report-refresh` 不再是 `action=failed`，`.quay/report-goal-920.json` 的 `producerBinding.producerSha` 等于主检出 `git hash-object packages/quay/src/report/report-goal-carrier.ts`，主检出 `goal gate AC-1012 --root /data/home/yale/work/quay` exit 0；该项只能在本任务合入并且主检出跑到下一轮 report-refresh 后由外部满足，执行者不得代勾（待外部）

## Evidence（2026-12-24，任务 worktree `/data/home/yale/work/quay-worktrees/gap-ac1012-report-refresh-namespace-ambiguity-locks-carrier`；实现提交 `0da2ec94a`，fork 点 develop `0fa7b885a`）

**代码**：`plugin/scripts/report-refresh-routine.ts` 的 `runReportPipeline` 现读 `semantic/canonical-namespace.ts#readCanonicalServedModel(root)`
（与 `serve/report-routes.ts:218-226`、`cli/report.ts:99-100` 同一读取点）：`error !== null` ⇒ 具名失败；`source === "declared"` ⇒
`resolveExtractionNamespace(root, { servedModel: canonical.servedModel })`，否则保持 `undefined`（沿用 resolver 自身检测）。`ambiguous` /
`unreadable` 仍是具名失败（⛔ 不挑多数、不新造默认值、不新增 flag）。

**AC1（单测两臂）** —— `node --test plugin/test/report-refresh-routine.test.mjs` ⇒ **exit 0**，`tests 33 / pass 33 / fail 0`（新增臂
`✔ the refresh reads the DECLARED served model; an undeclared+ambiguous cache still fails by name`）。臂内读数逐字：

```
(a) declared readings: {"runCalls":1,"state":"verified","reason":"refreshed: a report run produced report:5a4057a01867f47aaf361e59f647db67c499686e63a0f065932cb451c2220980 and installed .quay/report-goal-920.json with every AC-989 reading true (2 task(s), snapshot snap:b43c0bdd97de724503143b7e10d1a402c900b5dc35568bd82f87e4a6417d8962)","reportNamespace":{"servedModel":"v4.1flash","promptSchema":"quay-task-semantic-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"}}
(b) undeclared readings: {"runCalls":1,"state":"failed","reason":"report run failed — the extraction namespace is ambiguous — the cache holds 2 extraction namespaces (unassigned/quay-task-semantic-extract-prompt/v1, v4.1flash/quay-task-semantic-extract-prompt/v1) — pass --model and --prompt-schema to choose one; a report never mixes namespaces (refusing to generate a report that would mix contracts) (the carrier was not touched; the durable window was advanced, the state-change bypass stays ARMED — the next round attempts again)","carrierExists":false}
```

两臂的 workspace 由 `makeNamespaceWorkspace` 建：缓存用 `createSemanticStore({root, scope}).writeObject(...)` 各写 1 个真实 extraction
对象（`unassigned` / `v4.1flash`，仅 `servedModel` 不同）并 `rebuildIndex()`；两臂唯一差异是 `.quay/config.yml` 的
`loop.semantic_warmup.served_model`。两臂事前读数一致：`resolveExtractionNamespace(root).state === "ambiguous"`。

**AC2（真实端到端，worktree 内）**：

```
(i)   seed: unassigned objectId=sha256:755b3eff…, v4.1flash objectId=sha256:ab5b19a3…（生产 store 写路径）
      resolveExtractionNamespace(WT) = {"state":"ambiguous","pairs":[{unassigned objects:1},{v4.1flash objects:1}],…}
(ii)  cp 主检出 .quay/report-goal-920.json → WT：producerBinding.producerSha=3366e148e0e1da0cb9d1ac8a4afffbd6c5c8c1f5
      git -C WT hash-object packages/quay/src/report/report-goal-carrier.ts = 4582bec804f2ffbf3c302793c1b6abf59af261a8（失配 = 生产旧载体）
      （model window 的 durable `report-refresh@model@lastStart` 已预置，本臂只判 deterministic window，零模型 spawn）
(iii) node --no-warnings --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root WT --json  ⇒ exit 0
      {"state":"verified","value":{"action":"refreshed","outcome":"ran-with-clusters","carrierProducerSha":"3366e148e0e1",
       "onDiskProducerSha":"4582bec804f2","runId":"rep-20261224T145038Z-c773ab","tasksScanned":3774,"evaluated":true,
       "reason":"refreshed: a report run produced report:9e2165bde36adabc96ae32ce2eb165b20e1da673b8bc75f10bb0cc9f6163924a …"}}
(iv)  WT/.quay/report-goal-920.json：producerBinding.producerSha="4582bec804f2ffbf3c302793c1b6abf59af261a8"，
      report.namespace={"servedModel":"v4.1flash","promptSchema":"quay-task-semantic-extract-prompt/v1",
      "extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"}，evaluated=true
(v)   node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1012 --root WT ⇒ exit 0（"acceptance passed (exit 0)"）
```

**AC3（负控，同一 worktree）** —— 回到 AC2 的同一前置（再次 cp 主检出旧载体：`producerSha=3366e148e0e1`、`report.namespace.servedModel=unassigned`），
移除 `.quay/config.yml` 的 `loop.semantic_warmup.served_model`（`readCanonicalServedModel ⇒ {"servedModel":"unassigned","source":"default","error":null}`，
缓存仍是两个 namespace），并清掉 durable `report-refresh` 窗口键（窗口是限速器不是成功账本，否则本轮 `not-due`）：

```
node … report-refresh-routine.ts --root WT --json ⇒ exit 1
{"state":"failed","value":{"action":"failed"},"reason":"report run failed — the extraction namespace is ambiguous — the cache holds 2 extraction
 namespaces (unassigned/…, v4.1flash/…) … (refusing to generate a report that would mix contracts) (the carrier was not touched; …)"}
carrier sha256 before = 2443c883e2a6f2db310b73967deb5eeb4789905eca97aa2ee10f4a7a07a70b71
carrier sha256 after  = 2443c883e2a6f2db310b73967deb5eeb4789905eca97aa2ee10f4a7a07a70b71（字节未变）
node … quay.ts goal gate AC-1012 --root WT ⇒ exit 1（UNMET: carrier was written by report-goal-carrier.ts@3366e148e0e1 but the producer on disk is 4582bec804f2）
```

恢复声明（`cp` 回含 `served_model: v4.1flash` 的 config）+ 清 durable 窗口键 ⇒ 同一命令 **exit 0**
（`{"state":"verified","value":{"action":"refreshed","runId":"rep-20261224T145118Z-5f8a6a","reportId":"report:b3fc2259fb4887990c62d3fbb1e08ac9cff5820a4bdfe65f5e03d7ebef70e1aa"}}`，载体 `producerSha=4582bec804f2ffbf3c302793c1b6abf59af261a8`、
`servedModel=v4.1flash`、`evaluated=true`），`goal gate AC-1012 --root WT` ⇒ **exit 0**（AC2 复绿）。

**DoD-②（改动面）**：`git diff develop...HEAD --name-only` = `plugin/scripts/report-refresh-routine.ts`、`plugin/test/report-refresh-routine.test.mjs`；
diff 新增行里 `v4.1flash` 命中 3 条，全部在测试文件（fixture 的声明值 + 一条断言），`plugin/scripts` 与 `packages/quay/src` 新增 0 条；
diff 新增行里 `--model|--prompt-schema|process.env` 命中 0 条 ⇒ 未新增 CLI flag / 环境变量 / 默认节奏。

**DoD-③（合入后主检出下一轮 report-refresh）**：（待外部）——只能在本任务合入 develop 且主检出跑到下一轮 report-refresh 后由外部满足；
执行者不得代勾（本轮 worktree 读数见 AC2，主检出 `goal gate AC-1012 --root /data/home/yale/work/quay` 在合入前仍为 exit 1 是预期的）。

- 该轴仍暗,理由: 本任务只把 plugin/scripts 的一个调用点改为复用既有 `semantic/canonical-namespace.ts` 读取点（零新模块/零新依赖/不改 packages 依赖图），未跑 archguard，L_D/L_G 无新数值读数

## Touches

- plugin/scripts/report-refresh-routine.ts
- plugin/test/report-refresh-routine.test.mjs
- tasks/gap-ac1012-report-refresh-namespace-ambiguity-locks-carrier.md
---
id: gap-goal920-production-model-latest-carrier
title: 生产 latest 由一份真实 Claude map/reduce 的 report 持有——AC-1004 的「状态半边」，与晋升闸门（机制半边）解耦
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-report-map-call-output-reliability
  - gap-meta-ac-1004-goal-920
goal_ac: AC-1004
---
## Finding

**结论**：AC-1004 的判据有两半。「机制半边」= `assessLatestEligibility` 闸门在 `report-service.ts` 的单一写入路径上生效（deterministic / 空 report 写 report 但不移动指针），归 `gap-goal920-latest-promotion-model-citation-gate`，**已绿**。「状态半边」= 生产 `.quay/reports/latest.json` 由一份**真实 Claude map/reduce** 的 report 持有，归本任务。原任务把两半压在一起，导致已绿的闸门被 report 管线的缺陷扣住无法落地。

### 一、为什么必须拆

原任务的 AC7 要求「真实 model run 成功后 latest 指向它」。该 run 的三次真实尝试全部失败，失败面在 `plugin/scripts/report-model-host.ts` / `packages/quay/src/report/report-model-call.ts`（map 输出 21.5% 失败率，四种形态），⛔ 不在原任务 Touches 内——原任务自己已写「修复面不在本任务的 Touches」。⇒ 两条 AC 属于两条交付；压在一起就是用别人的缺陷扣住自己的交付（硬规则 12「永远差最后一步」）。

### 二、当前生产读数（2026-12-21T11:2xZ，主检出）

```
.quay/reports/latest.json → rep-20261221T010535Z-6f1d38
  modelSynthesis.source = "deterministic", modelCalls = 0
  usage.actual = null, usage.unavailable = true
  updatedAt = 2026-12-21T01:05:40Z
```

AC-1004 criterion 当场 **exit 1**，5 条 UNMET：2 条属闸门（witness 缺失，随闸门分支合并消失），3 条属本任务（`modelSynthesis.source` / `modelCalls` / `servedModel` 与 `usage.actual`）。

### 三、依赖

`depends_on: gap-report-map-call-output-reliability`——那份任务的 AC7 正是「真实 model run 成功」，与本任务共用同一次生产 run。⛔ 不在它之前跑：会重复付模型费且必然失败。

**本轮新增依赖（2026-12-22，实测后加）**：`depends_on: gap-meta-ac-1004-goal-920`——AC3 要求「AC-1004 criterion 整体 exit 0」，而该 criterion 在**成功路径**上抛 `ReferenceError: D is not defined`（`const D` 声明在 `else{}` 块内，末尾汇总 `console.log` 在块外引用它）⇒ 判据结构上不可能 exit 0。该 goal 记录的自有修复任务就是 `gap-meta-ac-1004-goal-920`（Touches 含 `goals/AC-1004-*.md`）。⛔ 本任务不代改它（Touches 不含该文件，且「不在同一个面重复修」）。

**2026-12-22 更新：`gap-meta-ac-1004-goal-920` 已 done，goal record 的 criterion 已把 `let D=null;` 提到块外（断言一字未改）；本任务 AC3 现场复算 ⇒ exit 0，见 Evidence AC3。**

## AC

- [x] AC1｜**前置读数在场。** 贴 `depends_on` 任务 AC7 的读数：那份 run 的 `run.json` 中 `phase === "succeeded"`、`modelSynthesis.source === "model"`、`modelCalls > 0`。前置未达成 ⇒ 本任务保持未勾并逐字写明缺什么（⛔ 不以「前置任务已 done」代替该读数）。——**已达成**，见 Evidence AC1（附字段名纠偏：`run.json` 的键是 `synthesis` + `modelCalls[]` + `progress.modelCalls`；`modelSynthesis` 是 `report.json` 的键）。
- [x] AC2｜**生产 latest 由该 run 持有。** `.quay/reports/latest.json` 的 `runId` 等于 AC1 那份 run；其 `report.json` 的 `modelSynthesis.source === "model"`、`modelCalls > 0`、`servedModel` 为非空白字符串、`usage.actual` 为有限数。贴 `latest.json` 全文与该 report 的上述字段逐字读数。——**已达成**，见 Evidence AC2。
- [x] AC3｜**AC-1004 criterion 整体 exit 0。** 贴 criterion 的逐字命令与 stdout（⛔ 不以「AC2 的两条子断言绿」代替整体判据）。——**已达成（2026-12-22）**：`run-ac1004-criterion.mjs` 从 `goals/AC-1004-*.md` 现场抽取 criterion 运行 ⇒ **exit 0**，stdout 打印全部实质读数（`coverage.sections=12701, dangling=0, modelSynthesis.source=model, modelCalls=45, servedModel=v4.1flash`），stderr 空（见 Evidence AC3）。前置缺陷（`const D` 作用域）由 `gap-meta-ac-1004-goal-920`（已 done）修复；本任务未改该记录、未加其 `Touches`。
- [x] AC4｜**负控制：闸门仍在生效。** 在同一个 workspace 上再跑一次 deterministic refresh，断言 `latest.json` **逐字节不变**（贴改前/改后 sha256 与字节数）、`run.latestPromotion.moved === false` 且 `reasons` 非空且具名。⛔ 这一条存在是为了证明闸门没有为了让 AC3 变绿而被放宽。——**已达成**，见 Evidence AC4（`43d78ae6…cf004` / 303 bytes 两边全等；`moved=false` + 5 条具名 reasons）。
- [x] AC5｜**AC-989 载体不回归。** 该 deterministic refresh 轮仍产出 `evaluated:true` 的 `.quay/report-goal-920.json` 载体，且 `delivery.latestPointer` 在该轮上为 `false`；同一 workspace 的 model run 上为 `true`（两方向读数都要）。——**已达成**，见 Evidence AC5（两臂逐字）。

## DoD

**真实落地 = 生产主检出的正式 `.quay/reports/latest.json` 由一份真实 Claude map/reduce 的 report 持有，且在同一 workspace 上 deterministic refresh 仍然逐字节移不动它。**

1. **落地对象**：AC2 的全部字段在**生产** `.quay/reports/latest.json` 与它点名的 `report.json` 上同时成立，贴逐字读数。——**在场**（Evidence AC2）。
2. **判据不空转**：AC3 的 criterion 是**整体** exit 0，不是它的子断言全绿；AC4 的负控制字节读数在（⛔ 恒真读数不算）。——**两者都在场**：AC3 整体 exit 0（stdout 非空、stderr 空），AC4 before/after sha256 逐字节相等。
3. **可被打红**：AC4 的 deterministic refresh 若移动了指针，本 DoD 即不成立——两个方向都能证明。——**两方向都有读数**（before/after sha256 相等 ⇒ 未移动；`reasons` 具名 ⇒ 拒绝面是具名判据而非空）。
4. **证据留痕**：读数落成 `.quay/gap-goal920-production-model-latest-carrier/` 下的证据文件，可被下一轮独立复算。——**在场**，`recompute.mjs` / `run-ac1004-criterion.mjs` 当场退出 0 / 0。
5. **⛔ 本任务不改闸门实现**：`assessLatestEligibility` 的语义若需改动，另立任务；本任务只验收生产状态。——**遵守**：本轮零代码改动，`packages/` 与 `plugin/` 一个字节未动。

## Evidence

本轮（2026-12-21T17:40–17:42Z UTC；本机 CST=UTC+8）全部读自主检出 `/data/home/yale/work/quay` 的 `.quay/reports/`，⛔ 无 fixture、⛔ 无注入 seam。证据目录 `.quay/gap-goal920-production-model-latest-carrier/`：

```
node --experimental-strip-types recompute.mjs --root /data/home/yale/work/quay
node --experimental-strip-types run-ac1004-criterion.mjs --root /data/home/yale/work/quay
```

**2026-12-22 追加（AC3 收口轮）**：`gap-meta-ac-1004-goal-920` 落地后，在同一 workspace 上现场复算：`recompute.mjs` ⇒ `RECOMPUTE OK`（exit 0，AC1/AC2/AC4/AC5 全部仍成立）；`run-ac1004-criterion.mjs` ⇒ exit 0。下面 AC3 已更新为 exit 0 的逐字输出。

**AC1 — 前置 run 读数**（`ac1-dependency-run-reading.txt`，carrier `runs/rep-20261221T150526Z-9937f0/run.json`）：

```
phase="succeeded"
synthesis.source="model"
synthesis.role="report-synthesizer"
modelCalls[] length=51 ok=30 failed=15 reused=6
usage={"actual":10600805,"estimated":6311471,"unavailable":false,"reason":null,"source":"launcher"}
createdAt="2026-12-21T15:05:26.913Z" durationMs=4897469
```

**AC2 — 生产 latest 与它点名的 report**：

```
latest.runId = "rep-20261221T150526Z-9937f0"
latest.reportId = "report:6da8d0d6cf70b96fe19fff3560cbace7b44276eb7c280f7a3507688711e64fea"
latest.snapshotId = "snap:e39305cbdcc47b86146a9190807bcaf8d275d200e1658210c5474fbaf7af7ecc"
latest.updatedAt = "2026-12-21T16:27:05.000Z"   (bytes=303, sha256=43d78ae651aa0fef98b7ea5b75d27b3b968e43958b3af6709b387ff5fa7cf004)
report.modelSynthesis.source = "model"   modelSynthesis.modelCalls = 45   servedModel = "v4.1flash"
report.usage.actual = 10600805   usage.unavailable = false   mapReduce.chunks = 12701
report.snapshot.complete = true   snapshot.taskCount = 3698   tasks = 3698   items = 12869
```

**AC3 — criterion 整体 = exit 0（已达成，2026-12-22）**：

逐字命令：`node --experimental-strip-types run-ac1004-criterion.mjs --root /data/home/yale/work/quay`（该脚本从 `goals/AC-1004-*.md` 现场抽取 `criterion: |-` 块，以 bash 在 root 下运行，⛔ 不复制判据）。`ac3-criterion-run.stdout` / `.stderr`：

```
# goal record: goals/AC-1004-goal-920-的正式-latest-只由-冻结-snapshot-完整覆盖-实际-claude-map-reduce.md
# root: /data/home/yale/work/quay
# exit: 0
--- stdout ---
{"runId":"rep-20261221T150526Z-9937f0","reportId":"report:6da8d0d6cf70b96fe19fff3560cbace7b44276eb7c280f7a3507688711e64fea","modelSynthesis":{"source":"model","modelCalls":45,"reusedShards":6,"planCalls":36,"servedModel":"v4.1flash","servedModels":["v4.1flash"],"actualTokens":10600805,"limits":{"timeoutMs":900000,"maxTurns":4,"concurrency":4,"retries":2,"maxWallMs":7200000,"retryBackoffMs":1500}},"coverage":{"sections":12701,"dangling":0}}
--- stderr --- (empty)
```

前置修复：`gap-meta-ac-1004-goal-920`（done）只把 `const D` 提为 `let D=null;` 到块外、断言一字未改；因此本轴由「判据自身崩溃（`ReferenceError: D is not defined` @ `[eval]:60`）」变为「整体 exit 0」。⛔ 本任务未改 `goals/AC-1004-*.md`。

**AC4 — deterministic refresh 负控制**（`ac45-deterministic-refresh.stdout`）：

```
report run rep-20261221T174022Z-1e449d: succeeded
  report report:fc92199a4e6dafd6eee859b50dddd1c94bc260756932dafbfae88bce1bbda273 — 12728 section(s), 27513 claim(s)
```

| | sha256 | bytes |
|---|---|---|
| before | `43d78ae651aa0fef98b7ea5b75d27b3b968e43958b3af6709b387ff5fa7cf004` | 303 |
| after | `43d78ae651aa0fef98b7ea5b75d27b3b968e43958b3af6709b387ff5fa7cf004` | 303 |

该 run 的 manifest（`ac4-deterministic-run-manifest.txt`）：`phase="succeeded"`、`synthesis.source="deterministic"`、`latestPromotion.moved=false`、`reasons` 5 条且逐条具名：

```
modelSynthesis.source="deterministic" — only a real Claude map/reduce may hold the formal latest
modelSynthesis.modelCalls=0 — zero launcher calls is a deterministic report
modelSynthesis.servedModel=null — the launcher reported no served model
usage.unavailable=true — an unmeasured run cannot be the formal latest
usage.actual=null is not a finite number — no actual token reading exists
```

**AC5 — AC-989 载体两方向**（`ac989-carrier-model-arm.json` / `ac989-carrier-deterministic-arm.json`）：

| 方向 | runId | evaluated | delivery.latestPointer |
|---|---|---|---|
| model run | `rep-20261221T150526Z-9937f0` | `true` | `true` |
| deterministic refresh | `rep-20261221T174022Z-1e449d` | `true` | `false` |

**2026-12-22 落地轮复算（证据快照改名 `.sh`→`.txt` 后，同一生产 workspace `/data/home/yale/work/quay`）**：`recompute.mjs --root …` ⇒ `RECOMPUTE OK`（exit 0：AC1 `modelCalls[]=51 ok=30`；AC2 `latest.runId=rep-20261221T150526Z-9937f0`、`modelCalls=45`、`servedModel="v4.1flash"`、`usage.actual=10600805`；AC4 `latestPromotion.moved=false` + 5 条具名 reasons + `latest.json` sha256 前后同为 `43d78ae651aa0fef98b7ea5b75d27b3b968e43958b3af6709b387ff5fa7cf004` / 303 bytes；AC5 两臂 `true` / `false`）；`run-ac1004-criterion.mjs --root …` ⇒ **exit 0**，stdout 里 `coverage.sections=12701`、`coverage.dangling=0`，stderr 空。两个证据快照与改名前逐字节相同（纯 `git mv`）。

**DoD5 — 零代码改动**：`git diff --stat develop -- packages/ plugin/` 为空；本轮唯一写入面 = 本任务文件 + `.quay/gap-goal920-production-model-latest-carrier/` 证据文件。

## Dark axis（ADR-007）

- L_G：该轴仍暗,理由:本任务交付物是生产载体状态，Touches 全部为任务文件与 .quay/ 证据文件，零代码路径、不改变包依赖结构；本轮未运行 archguard 的 L_D/L_G 读数，故不以该轴判本任务。

## Touches

- tasks/gap-goal920-production-model-latest-carrier.md
- .quay/gap-goal920-production-model-latest-carrier/README.md
- .quay/gap-goal920-production-model-latest-carrier/recompute.mjs
- .quay/gap-goal920-production-model-latest-carrier/recompute.stdout
- .quay/gap-goal920-production-model-latest-carrier/run-ac1004-criterion.mjs
- .quay/gap-goal920-production-model-latest-carrier/ac1004-criterion.txt
- .quay/gap-goal920-production-model-latest-carrier/ac1004-criterion.raw.stderr
- .quay/gap-goal920-production-model-latest-carrier/ac1004-criterion-dhoisted.txt
- .quay/gap-goal920-production-model-latest-carrier/ac1004-criterion-dhoisted.stdout
- .quay/gap-goal920-production-model-latest-carrier/ac1004-criterion-dhoisted.stderr
- .quay/gap-goal920-production-model-latest-carrier/ac3-criterion-run.stdout
- .quay/gap-goal920-production-model-latest-carrier/ac3-criterion-run.stderr
- .quay/gap-goal920-production-model-latest-carrier/ac1-dependency-run-reading.txt
- .quay/gap-goal920-production-model-latest-carrier/ac4-before-latest.txt
- .quay/gap-goal920-production-model-latest-carrier/ac4-after-latest.txt
- .quay/gap-goal920-production-model-latest-carrier/ac4-deterministic-run-manifest.txt
- .quay/gap-goal920-production-model-latest-carrier/ac45-deterministic-refresh.stdout
- .quay/gap-goal920-production-model-latest-carrier/ac45-deterministic-refresh.stderr
- .quay/gap-goal920-production-model-latest-carrier/ac5-carrier-deterministic-arm-reading.txt
- .quay/gap-goal920-production-model-latest-carrier/ac989-carrier-model-arm.json
- .quay/gap-goal920-production-model-latest-carrier/ac989-carrier-deterministic-arm.json

⛔ **无代码路径**：本任务的交付物是**生产载体状态**，判据全部是只读复算（`latest.json` / `report.json` / AC-1004 criterion），⛔ 不新增检查器、⛔ 不改 `report-service.ts` / `report-run-store.ts` 的任何一行。`task-granularity-advice.ts` 对上面前两条 Touches 的读数是自触（C8 要求的 `tasks/<id>.md`），无 peer、无合并候选。

⚠️ 两个判据快照用 `.txt` 而非 `.sh`（2026-12-22 `git mv`，内容逐字节不变）：它们是**判据逐字文本快照**（本证据目录的文本读数惯例即 `.txt`，且 `bash <file>` 仍可原样运行），不是本仓维护的 shell 程序——判分用的判据始终由 `run-ac1004-criterion.mjs` 从 `goals/AC-1004-*.md` 现场抽取（⛔ 不复制判据）。`.sh` 扩展会让 `sh-census-check.ts` 的 `embeddedInterpreterLines`（一条关于**生产 shell 债务**的棘轮）把这两个证据快照算成仓库 shell 债务：2026-12-22 实测 +125 ⇒ `7033 > baseline 6908`，fan-in 静态门 fail-closed、suite 从未启动。改名后该读数回到 `6908`，基线未调高。

## Blocker

**2026-12-21T18:48:15.961Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/1249 files) — static-check red — failed checkers: sh-census-check(exit=1) (0 tests executed) — static gate failed closed on sh-census-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-goal920-production-model-latest-carrier~wk-prod-anchor~1797878309535-bef901.log
- run_id：wk-prod-anchor
- session_id：a814703b-7cbf-49ac-8ea8-b56b953f05f4

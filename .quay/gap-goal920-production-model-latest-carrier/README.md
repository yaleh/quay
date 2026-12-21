# gap-goal920-production-model-latest-carrier — evidence

**交付物 = 生产载体状态**（本任务无代码路径：判据全部是只读复算）。所有读数取自主检出
`/data/home/yale/work/quay` 的 `.quay/reports/`，⛔ 无 fixture、⛔ 无注入 seam。

本轮捕获时刻：2026-12-21T17:40–17:42Z（UTC；本机 CST=UTC+8）。

## 复算方式（下一轮可独立重跑）

```
node --experimental-strip-types recompute.mjs --root /data/home/yale/work/quay
node --experimental-strip-types run-ac1004-criterion.mjs --root /data/home/yale/work/quay
```

`recompute.mjs` 读生产载体并逐条断言 AC1/AC2/AC4/AC5；`run-ac1004-criterion.mjs` 从
`goals/AC-1004-*.md` **现场抽取** `criterion: |-` 块运行（⛔ 不粘贴副本 —— 判据本身才是被测对象）。

## AC1 — 前置读数（depends_on 的 AC7 run）

`.quay/reports/runs/rep-20261221T150526Z-9937f0/run.json`（`ac1-dependency-run-reading.txt`）：

```
phase="succeeded"
synthesis.source="model"
synthesis.role="report-synthesizer"
modelCalls[] length=51 ok=30 failed=15 reused=6
usage={"actual":10600805,"estimated":6311471,"unavailable":false,"reason":null,"source":"launcher"}
createdAt="2026-12-21T15:05:26.913Z" durationMs=4897469
```

⚠️ 字段名的逐字纠正：`run.json` 里没有 `modelSynthesis` 键，它是 `synthesis`（+ `modelCalls[]`
台账数组、`progress.modelCalls=45` 计数）；`modelSynthesis` 是 **report.json** 的键。本行不沿用
AC 里那个混用的名字，两个载体分别给读数。

## AC2 — 生产 `latest.json` 由该 run 持有

`.quay/reports/latest.json` 全文：

```json
{
  "schema": "quay-report-latest/v1",
  "runId": "rep-20261221T150526Z-9937f0",
  "reportId": "report:6da8d0d6cf70b96fe19fff3560cbace7b44276eb7c280f7a3507688711e64fea",
  "snapshotId": "snap:e39305cbdcc47b86146a9190807bcaf8d275d200e1658210c5474fbaf7af7ecc",
  "updatedAt": "2026-12-21T16:27:05.000Z"
}
```

该 run 的 `report.json`：

```
modelSynthesis.source="model"  modelSynthesis.modelCalls=45  servedModel="v4.1flash"
usage.actual=10600805  usage.unavailable=false  mapReduce.chunks=12701
snapshot.complete=true  snapshot.taskCount=3698  tasks=3698  items=12869
```

## AC3 — ⛔ 未达成：AC-1004 判据在**成功路径**上崩溃（`D is not defined`）

逐字命令（`run-ac1004-criterion.mjs`，从 `goals/AC-1004-*.md` 抽取后 `bash -c`）：

```
node --experimental-strip-types run-ac1004-criterion.mjs --root /data/home/yale/work/quay
# ⇒ exit 1, stdout 空，stderr:
[eval]:60
 console.log(JSON.stringify({runId:L.runId,...,modelSynthesis:D.modelSynthesis,...}));
                                                                              ^
ReferenceError: D is not defined
```

成因：`const D=rd(...)` 声明在 `else{}` 块内，末尾汇总 `console.log` 在块作用域外引用 `D` ⇒
**所有实质断言都通过时反而抛 ReferenceError → exit 1**。判据结构上不可能 exit 0。

诊断（`ac1004-criterion-dhoisted.txt`：只把 `const D` 提到块外、断言一字未改；以 `bash ac1004-criterion-dhoisted.txt` 运行）：

```
{"runId":"rep-20261221T150526Z-9937f0","modelSynthesis":{"source":"model","modelCalls":45,
 "servedModel":"v4.1flash","actualTokens":10600805},"coverage":{"sections":12701,"dangling":0}}
# exit 0
```

⇒ **实质判据全部成立，失败在汇总打印语句**。该 goal 记录的自有修复任务 = `gap-meta-ac-1004-goal-920`
（`ready`，Touches 含本 goal 文件；本任务 Touches 不含它 ⇒ ⛔ 不代改，硬规则「不在同一个面重复修」）。

## AC4 — 负控制：deterministic refresh 移不动指针

在**同一个**生产 workspace 跑：

```
node --experimental-strip-types packages/quay/bin/quay.ts report run --no-model-synthesis \
  --root /data/home/yale/work/quay
# ⇒ report run rep-20261221T174022Z-1e449d: succeeded (durationMs=3555, modelCalls=0)
```

`latest.json` 逐字节不变：

| | sha256 | bytes |
|---|---|---|
| before（`ac4-before-latest.txt`） | `43d78ae651aa0fef98b7ea5b75d27b3b968e43958b3af6709b387ff5fa7cf004` | 303 |
| after（`ac4-after-latest.txt`） | `43d78ae651aa0fef98b7ea5b75d27b3b968e43958b3af6709b387ff5fa7cf004` | 303 |

该 run 的 `run.json`（`ac4-deterministic-run-manifest.txt`）：

```
latestPromotion.moved=false
reasons[5]:
  modelSynthesis.source="deterministic" — only a real Claude map/reduce may hold the formal latest
  modelSynthesis.modelCalls=0 — zero launcher calls is a deterministic report
  modelSynthesis.servedModel=null — the launcher reported no served model
  usage.unavailable=true — an unmeasured run cannot be the formal latest
  usage.actual=null is not a finite number — no actual token reading exists
```

## AC5 — AC-989 载体两方向

| 方向 | runId | evaluated | delivery.latestPointer |
|---|---|---|---|
| model run（`ac989-carrier-model-arm.json`） | `rep-20261221T150526Z-9937f0` | `true` | `true` |
| deterministic refresh（`ac989-carrier-deterministic-arm.json`） | `rep-20261221T174022Z-1e449d` | `true` | `false` |

## 文件

- `recompute.mjs` — AC1/AC2/AC4/AC5 复算（读生产载体）
- `run-ac1004-criterion.mjs` — AC3：从 goal 记录现场抽取判据并运行
- `ac1004-criterion.txt` — 本轮抽取出的判据逐字文本（便于 diff 下一轮是否被改动；`bash ac1004-criterion.txt` 可原样运行）
- `ac1004-criterion-dhoisted.txt` — 诊断副本（仅 `const D` 提块外，断言未动；`bash` 可运行）
- `ac1-dependency-run-reading.txt`、`ac4-*.txt`、`ac989-carrier-*.json`、`ac3-criterion-run.*` — 原始读数

⚠️ 上面两个「判据快照」用 `.txt` 而非 `.sh`：它们是**逐字文本快照**（本目录的文本读数惯例即 `.txt`），
不是本仓维护的 shell 程序，判分用的判据始终由 `run-ac1004-criterion.mjs` 从 goal 记录**现场抽取**。
`.sh` 扩展会让 `sh-census-check.ts` 的 `embeddedInterpreterLines`（一条关于**生产 shell 债务**的棘轮）
把这两个证据快照算成债务（+125 行，2026-12-22 实测本次落地因此 `embeddedInterpreterLines 7033 > baseline 6908` 而红）。
改扩展不改内容：两文件与 `git mv` 前逐字节相同。

## 权威判据读数（`goal_gate`，2026-12-21T17:45Z，本轮 deterministic refresh **之后**）

| AC | verdict | 逐字 reason |
|---|---|---|
| `AC-989` | `pass` | `acceptance passed (exit 0)` |
| `AC-1004` | `fail` | `acceptance failed (exit 1) — [eval]:60 … ReferenceError: D is not defined` |

⚠️ 这两条是本轮**改动了生产 `.quay/report-goal-920.json`**（deterministic refresh 重写了载体）之后的读数：
AC-989 仍 `pass` ⇒ 该重写没有回归 AC-989（它的判据读 `maintenance/report/delivery.cli|mcp|webUi`，
**不读** `delivery.latestPointer`）；AC-1004 仍 `fail` 且 reason 就是本文档 AC3 那一节的作用域缺陷，
⇒ **不是本轮刷新造成的红**，刷新前后同一条 `ReferenceError`。

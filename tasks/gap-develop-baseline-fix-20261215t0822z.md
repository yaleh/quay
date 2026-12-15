---
id: gap-develop-baseline-fix-20261215t0822z
title: develop 基线连续 1 次非 clean（84 分钟，not-evaluated）—— 修基线，别让 baseline-red-exempt
  继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 5271ab41ff1bdb3035aef59fd9a8b1c42b727b19
  nonCleanSince: 2026-12-15T08:22:57.000Z
  consecutiveNonClean: 1
  ageMinutes: 84
  state: not-evaluated
---
## Finding

develop 基线已经连续 **1** 次求值非 clean（起点 `2026-12-15T08:22:57.000Z`，年龄 84 分钟；state=not-evaluated (no-observation-on-green-round: no-observation-on-green-round)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=5271ab41ff1bdb3035aef59fd9a8b1c42b727b19，evaluatedAt=2026-12-15T09:47:36.000Z）：
- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)

## Requested action

修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录，2026-12-15）

请求动作的第一臂**没有对象**：载体 `reds: []`，上面「当前记录的 develop 红文件」是空的 —— 没有一条可重跑的红测试。⇒ 走第二臂：修基线评估/信号本身。

**两条直接量（不是代理量）：**

1. 连续段起点 `2026-12-15T08:22:57.000Z` 是**绿轮**：`.quay/fan-in-step-trace.jsonl` 该时刻是
   `gap-meta-collectsynchealth-2` 的 `suite-end ok:true`；此后到 `09:47Z` 的所有轮次**没有** `baseline-red` 步
   （`grep '"step":"baseline-red"'` 的最后一条是 `2026-12-15T04:02:00.884Z`，task=`gap-meta-flushbookkeepingcommits`）
   ⇒ 这段时间**没有任何一轮观测过 develop**。绿轮从不进 baseline-red A/B，所以它本来就没有观测源
   （`gap-develop-red-set-honest-not-evaluated-on-green-round` 的设计），载体写 `not-evaluated` 是对的。
2. 载体 `reds: []`（零个已知红点）而 `reading.ageMinutes=84`：绿轮分支「年龄照实增长」⇒ `ageMinutes >= 60`
   越线 ⇒ 立了本任务。

⇒ 优先级信号回答的是「develop **红**太久了」。绿轮**没有观测 develop**，且**没有已知红点** ⇒ 这条判定
**没有输入**。旧实现只能在 `crossed:true`（越线立案）与 `crossed:false`（低于阈值）之间取值，于是 84 分钟
的**空转**被读成一次真实越线 —— 立出一条没有红文件可修的 `priority:p1` 假任务。

**修法（`plugin/scripts/worker-fan-in.ts` + `plugin/scripts/worker-driver.ts`）：**

- `developRedPrioritySignal(reading, evaluatedAt, facts, thresholds?)` 新增**必填** `facts:
  { knownReds, reasonKind }`（⛔ 缺值 = 未查，硬规则 6：拿不到「有没有红可修 / 这一轮是不是绿轮」的判定
  无法区分「develop 红太久」与「没人观测且无红可修」）。
- 当 `reasonKind === "no-observation-on-green-round"` **且** `knownReds === 0` 时判定**被抑制**：
  `crossed:false` + `triggeredBy:[]` + 载体落下**独立取值** `suppressed:"no-observation-on-green-round"`
  （⛔ 不与「低于阈值」同形 —— 硬规则 3b：两种世界不得共用同一个取值）。
- 抑制范围**故意很窄**（两个负控臂见 EV2）：
  · 尝试读 develop 但失败的轮次（`oom-killed` / `incomplete` / `task-side-signatures-unevaluable` …）
    **仍然**越线 —— 那是「修基线评估」的真实升级信号；
  · 绿轮但载体仍带着**已知红**（>60 分钟未被重新证实）**仍然**越线 —— 陈旧红臂保留。
- 载体校验器接受这个**新增可选字段**（旧载体没有 ⇒ `null`），并拒绝「被抑制却声明越线/带动作」的载体
  （`bad-prioritySignal:suppressed-with-action`）与未知 token（`bad-prioritySignal:suppressed`）。

⛔ 未改：suite 红/绿判据、baseline-red-exempt 豁免判据、绿轮三态（`not-evaluated` + `reds` 原样沿用 +
计数不增不减）、立案 spec/filer、`--develop-red-reading` 的 `state`/`reds`/`reading` 三个量。

## Touches

- tasks/gap-develop-baseline-fix-20261215t0822z.md
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/test/develop-red-set.test.mjs

## Acceptance Criteria

- [x] AC1（生产复放，修复对象）：以生产载体的逐字形状（`state:not-evaluated` / `reasonKind:no-observation-on-green-round` / `reds:[]` / `reading.ageMinutes:84`）为前态，下一轮绿轮**不越线、不立案**（`crossed:false`、`triggeredBy:[]`、`action:"none"`、`filed.length===0`），且载体落下 `suppressed:"no-observation-on-green-round"`。判据：`plugin/test/develop-red-set.test.mjs` 的 `AC1 (production replay)` 用例 pass + 贴出 BEFORE/AFTER JSON。→ EV1
- [x] AC2（负控两臂，⛔ 抑制不得外溢）：(a) 尝试读 develop 失败（`oom-killed`、零已知红）**仍然**越线（`triggeredBy:["ageMinutes"]`、`suppressed:null`）；(b) 绿轮但带 1 条已知红**仍然**越线。判据：两条用例 pass + 贴出读数。→ EV2
- [x] AC3（读面区分）：`--develop-red-reading` 对生产载体输出 `crossed:false` ∧ `suppressed:"no-observation-on-green-round"`，同时 `state:"not-evaluated"` / `reds:0` / `reading.consecutiveNonClean:1` 逐字不变。判据：逐字 stdout。→ EV3
- [x] AC4（载体自洽 + 向后兼容）：旧载体（无 `suppressed` 键）读成 `suppressed:null`；`suppressed` 非空却声明 `crossed:true`/带动作的载体**读不懂**（`bad-prioritySignal:suppressed-with-action`）；未知 token 读不懂。判据：三条断言 pass + 真实生产载体仍可读。→ EV4
- [x] AC5（回归）：`bash scripts/test.sh --for-task gap-develop-baseline-fix-20261215t0822z --allow-thin` rc=0。判据：贴出 rc 与 `# tests` / `# pass` / `# fail`。→ EV5
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## Definition of Done

- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（`prioritySignal.crossed:false`）（待外部）

## Evidence

### EV1 — AC1：生产载体 + 一轮绿轮（BEFORE / AFTER，真实写入路径 `applyDevelopRedObservation`）

复跑：`node --no-warnings --experimental-strip-types /tmp/devbaseline-ev/repro.mjs <worktree>`（只读 import 生产模块；fixture 前态**逐字**取自生产 `.quay/develop-red-set.json`；`prioritySignal` 置 null 以排除「同段已立案 ⇒ already-filed」这条混淆路径 —— 本轮不立案必须只能由抑制解释）。

BEFORE（生产载体，逐字）：

```json
{"develop":"5271ab41ff1bdb3035aef59fd9a8b1c42b727b19","evaluatedAt":"2026-12-15T09:47:36.000Z","state":"not-evaluated","reasonKind":"no-observation-on-green-round","reason":"no-observation-on-green-round","reds":[],"reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-15T08:22:57.000Z","ageMinutes":84,"state":"not-evaluated"},"prioritySignal":null}
```

AFTER（下一轮绿轮 @`2026-12-15T10:30:00.000Z`；年龄已到 127 分钟，远超 60 分钟阈值）：

```json
{"develop":"5271ab41ff1bdb3035aef59fd9a8b1c42b727b19","evaluatedAt":"2026-12-15T10:30:00.000Z","state":"not-evaluated","reasonKind":"no-observation-on-green-round","reason":"no-observation-on-green-round","reds":[],"reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-15T08:22:57.000Z","ageMinutes":127,"state":"not-evaluated"},"prioritySignal":{"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"suppressed":"no-observation-on-green-round","at":"2026-12-15T10:30:00.000Z","action":"none","taskId":null,"reason":null,"actedAt":null}}
```

返回值：`{"crossed":false,"triggeredBy":[],"suppressed":"no-observation-on-green-round","action":"none","taskId":null,"filed":[]}`。

⇒ 三态读数逐字不变（`state` / `reds:[]` / 连续段 1 / 年龄照实增长），只有优先级轴从「越线」变成「被抑制」，
且**没有立任何任务**（`filed: []`）。

### EV2 — AC2 负控两臂（抑制不得外溢）

```
B_OOM    {"crossed":true,"triggeredBy":["ageMinutes"],"suppressed":null, ...}   ← 尝试读 develop 失败（oom-killed，零已知红）仍越线
C_KNOWN  {"crossed":true,"triggeredBy":["ageMinutes"],"suppressed":null, ...}   ← 绿轮但带 1 条已知红仍越线
```

同一读数（`consecutiveNonClean:2 / ageMinutes:90`），只有 `facts` 不同 ⇒ 抑制是**按世界**取值的，不是按年龄
一刀切。对应用例：`AC2 (negative control) — a round that TRIED to read develop and failed still crosses with
zero reds` / `AC2 (negative control) — a green round carrying a KNOWN red still crosses (the stale-red arm survives)`。

**变异负控（三个变异各自实测，跑完即还原）**：① 关掉抑制（条件改 `false`）⇒ 2 条红
（production replay + 读面）；② 把抑制放宽成「所有零红轮次」⇒ 2 条红
（`oom-killed` 负控 + 既有 `AC2 — the pure spec builder … still yields a valid, self-touching task`）。
两臂都红 ⇒ 判据两侧都可证伪。

### EV3 — AC3：`--develop-red-reading` 逐字 stdout（生产载体）

```json
{"carrier":".quay/develop-red-set.json","evaluated":true,"reason":null,"develop":"5271ab41ff1bdb3035aef59fd9a8b1c42b727b19","evaluatedAt":"2026-12-15T09:47:36.000Z","state":"not-evaluated","reds":0,"reasonKind":"no-observation-on-green-round","notEvaluatedReason":"no-observation-on-green-round","reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-15T08:22:57.000Z","ageMinutes":84,"state":"not-evaluated"},"derived":false,"liveAgeMinutes":102,"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"suppressed":"no-observation-on-green-round","action":null}
```

读面三件事仍分开：`state:"not-evaluated"`（没测量）∧ `reds:0`（上次已知红条数）∧ `reading`（连续段/起点/年龄）。
`crossed` 由 true 变 false，且 `suppressed` 说出**为什么**不是「低于阈值」。

### EV4 — AC4：载体自洽 + 向后兼容（含**真实**生产载体）

```
E1_LEGACY  {"evaluated":true,"suppressed":null}                                  ← 旧记录（无 suppressed 键）仍可读，读成 null
E2_LYING   {"evaluated":false,"reason":"bad-prioritySignal:suppressed-with-action"}  ← 抑制却声明越线/动作 ⇒ 读不懂
E3_UNKNOWN {"evaluated":false,"reason":"bad-prioritySignal:suppressed"}          ← 未知 token ⇒ 读不懂（不猜）
F_REAL_CARRIER {"evaluated":true,"state":"not-evaluated","reds":0,"suppressed":null,"crossed":true,"action":"filed"}
```

`F_REAL_CARRIER` 读的是**主检出的真实生产载体**（由旧代码写出，含 `action:"filed"`）：新校验器**仍读得懂**，
`suppressed:null` —— 新增字段是向后兼容的，不会让现网载体变成「读不懂」。

### EV5 — AC5：scoped 门（与 driver 的 fan-in 跑的同一条命令）

```
$ bash scripts/test.sh --for-task gap-develop-baseline-fix-20261215t0822z --allow-thin
rc=0
ℹ tests 227
ℹ pass 226
ℹ fail 0
ℹ skipped 1
ℹ duration_ms 78315.890807
tmp-root-telemetry: root=/tmp/quay-suite-993557-rx6itE created=9 reaped=9 leaked=0 evaluated=true
```

（本条门的 prebuilt-dist 前置是**真实 build 步骤**，在 worktree 内先跑
`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`；产物不进 git。）

### EV6 — 生产读数（修复前后，可复跑）

修复前（本任务的立案依据）：

```
node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json
{"state":"not-evaluated","reasonKind":"no-observation-on-green-round","reds":0,"reading":{"consecutiveNonClean":1,"nonCleanSince":"2026-12-15T08:22:57.000Z","ageMinutes":84,"state":"not-evaluated"},"liveAgeMinutes":93,"crossed":true,"triggeredBy":["ageMinutes"],"action":{"action":"filed","taskId":"gap-develop-baseline-fix-20261215t0822z"}}
```

修复后（本任务落地后，下一轮 fan-in 写出）：

```
node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json
# 期望：crossed:false ∧ suppressed:"no-observation-on-green-round" ∧ state:"not-evaluated"（绿轮），
#       或一次真实求值后的 state:"clean" / consecutiveNonClean:0（若那一轮是红轮且 develop 干净）。
```

## ADR-007 暗轴

- L_D import-graph-check: files=689 edges=2095 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

本任务只改一个纯判定函数的输入契约 + 载体 schema 的一个**新增可选**字段，未新增模块、未移动文件 ⇒ 两条读数
与基线同值（`valueSccs/typeSccs/reverseEdges` 均 0）。

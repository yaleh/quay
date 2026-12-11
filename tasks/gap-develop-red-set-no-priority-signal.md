---
id: gap-develop-red-set-no-priority-signal
title: develop 基线红持续约 4 小时没有「优先修」信号：17/18 轮 suite 红、14 次 baseline-red-exempt 照常落地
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
2026-12-11 08:34（本地）`6cd925128` 把 `early-gate-boundary.test.mjs` 的 AC5 以 `row?.ms ?? Number.POSITIVE_INFINITY` 形式带上 develop；suite 环境下 `run_early_gate` 合法跳过、不写成本行 ⇒ 该测试在 develop 上恒红。到 12:35（`6c798e16e`，任务 `gap-meta-earlystageverdict`）修复，约 **4 小时**。

这 4 小时里机制本身是**对的**：`baseline-red-exempt` 按「task 红集与 develop 红集逐字相等」连续豁免并落地 14 次，没有放宽门（新红仍硬红）。但**没有任何信号把「develop 自己红了」升级为优先动作**：6 小时窗口 27 轮 suite 中 23 轮红（17 轮由同一条 AC5、4 轮由 goal-store AC8 生产面），同时跑了 21 次 baseline-red（29.3 min）与 21 次 rerun（23.8 min）。红通道在这 4 小时里不再具有任务级区分力，基线修复任务是在约 3h50m 后才被人工立案的。

硬规则 12 的发生率读数：本窗口实测 1 次；同族先例 `gap-goal-acceptance-active-leaks-into-suite-via-driver-anchor-env`（done，环境泄漏导致 8 个测试恒红、视 anchor 谱系时而落地时而烧重试）是第 2 次。因此这里不是「预防新前置」，而是给已发生 ≥2 次的形态补一个读数与动作。

约束：不改 baseline A/B 的豁免判据，不复活 `.halt` 哨兵，不新建第二个红集载体（`gap-develop-red-set-writer` / `gap-develop-red-set-empty-conflates-clean-with-not-evaluated` 已定三态与唯一写者）。

## AC
- [x] AC1（读数存在且三态）：每次 develop-red-set 求值都落一个派生读数（`reading.consecutiveNonClean` / `reading.nonCleanSince` / `reading.ageMinutes` / `reading.state`），且在 clean / not-evaluated / non-clean 三态下都可区分；`node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --root <repo>` 从真实载体 `.quay/develop-red-set.json` 打印它。证据：`plugin/test/develop-red-set.test.mjs` 的三条 `AC1*` 用例 + Evidence §AC1。
- [x] AC2（阈值动作，两臂）：读数越过声明阈值（`DEVELOP_RED_PRIORITY_THRESHOLDS = { consecutiveNonClean: 3, ageMinutes: 60 }`）时，driver 在 `--mechanical-fan-in` 写点产出具名 `prioritySignal` 记录并**经 Provider ABI** 立一条 `priority:p1` 的 `gap-develop-baseline-fix-*` 基线修复任务；阈值以下什么都不做。两个方向用同一 fixture 时钟（观测自带的 `evaluatedAt`，⛔ 不读墙钟）实测。证据：`AC2 (below)` / `AC2 (above, N arm)` / `AC2 (above, T arm)` / `AC2 (failure arm)` 用例。
- [ ] AC3（生产面）：一次真实非 clean 求值在**生产载体**里留下该读数与动作记录；时间窗只计实现落地之后的记录（硬规则 4 推论三：AC 至少有一条读生产载体）。当前生产载体 `2026-12-11T07:50:22Z` 仍是旧写法（`reading:null`，`derived:true`，`liveAgeMinutes=38`），读数要由**落地之后**的下一次真实 fan-in 写入 —— 落地前无法由 worker 产生。可跑 unpark 检查见 Evidence §AC3。 （待外部）
- [x] AC4（不回归）：clean 求值把读数归零且不动作；既有 `baseline-red-exempt` 的逐字相等判据与三态语义不变（逐字断言 + `developRedSetView` 投影对照 + 读数关掉的负控臂）。证据：`AC4 — a clean evaluation zeroes the reading…` 与 `DoD negative control …` 用例。

## DoD
- [x] 反例判据：把派生读数关掉后（`priority.deriveReading:false`），阈值动作消失而载体的 `state` / `reds` / `reasonKind` / `reason` 逐字不变、豁免投影仍是 `reds` ⇒ 证明动作由该读数驱动，不是旁路。变异负控：`consecutiveNonClean` 恒为 1 时 9 条判据变红（Evidence §DoD）。
- [x] clean 集不产生动作：clean 求值把 `consecutiveNonClean` 归零、`action:"none"`、立案器零调用，且下一次非 clean 从 1 起算（上一段不复活）。
- [ ] 真实落地：读数出现在生产载体的真实一轮；阈值动作在真实运行中至少可观察一次（具名 `prioritySignal.action=filed` 记录）。落地前不可得，unpark 检查见 Evidence §AC3。 （待外部）
- L_D archguard(plugin/scripts): entitySccCount=0 directoryCycleCount=0 entities=5449 relations=13025

## Touches
- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs
- tasks/gap-develop-red-set-no-priority-signal.md

## Evidence

实现分支 `task/gap-develop-red-set-no-priority-signal`，提交 `95c1e9084`（实现）+ `d8edc6cf7`（去重改走载体记录，去掉 `tasks/*.md` 探测）+ merge develop `0609363cb`。三个实现文件 + 本任务文件。

### 机制（一句话）

同一个载体 `.quay/develop-red-set.json`（⛔ 不新建第二个红集载体）每次求值多落两个字段：
- `reading = { consecutiveNonClean, nonCleanSince, ageMinutes, state }` —— 派生读数；
- `prioritySignal = { threshold, crossed, triggeredBy, at, action, taskId, reason, actedAt }` —— 具名阈值动作记录。

判定的时钟 = **观测自带的 `evaluatedAt`**（`advanceDevelopRedReading` 是纯函数，⛔ 不读墙钟），因此两臂可用同一 fixture 时钟实测。`applyDevelopRedObservation` 仍是**唯一** `writeDevelopRedSet` 调用点；动作只在 `--mechanical-fan-in` 入口以 `priority:{enabled:true}` 打开（纯维护调用行为逐字不变）。

### AC1 — 三态读数与可运行命令

三条 `AC1*` 用例断言（`node --no-warnings --experimental-strip-types --test plugin/test/develop-red-set.test.mjs` ⇒ `tests 29 / pass 29 / fail 0`）：

- clean：`{"consecutiveNonClean":0,"nonCleanSince":null,"ageMinutes":null,"state":"clean"}`；
- reds（第 2 轮）：`{"consecutiveNonClean":2,"nonCleanSince":"2026-12-11T00:00:00.000Z","ageMinutes":10,"state":"reds"}`（起点**沿用**，不是每轮重置）；
- not-evaluated（第 3 轮）：`{"consecutiveNonClean":3,"nonCleanSince":"2026-12-11T00:00:00.000Z","ageMinutes":20,"state":"not-evaluated"}` —— 读不懂的一轮**不把连续段归零**，但与 `reds` 由 `state` 分开。三者两两 `notDeepEqual`。

载体逐字样例（fixture，3 轮非 clean 后越线立案）：

```json
{
  "develop": "dddddddddddddddddddddddddddddddddddddddd",
  "evaluatedAt": "2026-12-11T00:20:00.000Z",
  "state": "reds",
  "reasonKind": null,
  "reason": null,
  "reds": [ { "key": "plugin/test/a.test.mjs::AC2 — a", "files": ["plugin/test/a.test.mjs"], "firstSeenAt": "2026-12-11T00:00:00.000Z", "lastSeenAt": "2026-12-11T00:20:00.000Z", "blockedTasks": ["gap-fixture"], "lastSignature": "AC2 — a" } ],
  "reading": { "consecutiveNonClean": 3, "nonCleanSince": "2026-12-11T00:00:00.000Z", "ageMinutes": 20, "state": "reds" },
  "prioritySignal": { "threshold": { "consecutiveNonClean": 3, "ageMinutes": 60 }, "crossed": true, "triggeredBy": ["consecutiveNonClean"], "at": "2026-12-11T00:20:00.000Z", "action": "filed", "taskId": "gap-develop-baseline-fix-20261211t0000z", "reason": null, "actedAt": "2026-12-11T07:52:50.512Z" }
}
```

可运行命令（AC1 的判据；⛔ 只读，字节/mtime 用例已断言不变）在**真实生产载体**上的读取：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --root /data/home/yale/work/quay
{"carrier":".quay/develop-red-set.json","evaluated":true,"reason":null,"develop":"dbe5bbc8ea246f63e8fa46bbbea02f5f8b4a0564","evaluatedAt":"2026-12-11T07:50:22.132Z","state":"reds","reading":null,"derived":true,"liveAgeMinutes":38,"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"action":null}
```

旧载体（本任务落地前写下的）没有 `reading`：打印面从**真实红集的 `firstSeenAt`** 推导年龄（`derived:true`，38 分钟），但 `reading` 保持 `null`、`crossed:false` —— ⛔ 不把未知的连续轮数伪造成 0 或 1（硬规则 6）。落地之后写者会落下 `reading`，该字段即变为非 null（AC3 的 unpark 判据）。

`AC1 (pure)` 用例另断言：`prev=null` ⇒ 从 1 起算（不伪造历史）；`prev.state=clean` ⇒ 从 1 起算；时间戳读不懂 / 时钟回卷 ⇒ `ageMinutes:null`（⛔ 不是 0）。

### AC2 — 阈值动作（两臂 / 同一 fixture 时钟）

- `AC2 (below)`：t0 与 t0+10min 两轮（N=2<3、T=10<60）⇒ `crossed:false`、`action:"none"`、`taskId:null`、立案器 **0 次调用**（「阈值以下什么都不做」）。
- `AC2 (above, N arm)`：第 3 轮 t0+20min ⇒ `crossed:true`、`triggeredBy:["consecutiveNonClean"]`、`action:"filed"`，立案 spec：`labels ["gap","priority:p1"]`、`taskId` 形如 `gap-develop-baseline-fix-20261211t0000z`、body 是 finding shape（`## Finding`/`## Touches`/`## AC（draft）`/`## DoD（draft）`）且 Touches 含 `tasks/<id>.md` 与红文件。第 4 轮 ⇒ `action:"already-filed"`、同一 `taskId`、立案器仍 1 次（同一连续段只立一次）。
- `AC2 (above, T arm)`：第 2 轮跨 61 分钟 ⇒ `triggeredBy:["ageMinutes"]`、`crossed:true`、立案。
- `AC2 (failure arm)`：立案失败 ⇒ `action:"filing-failed"`、`reason` 逐字入载体（读不懂 ≠ 已处理，下一轮会重试）。
- `AC2 — the pure spec builder`：`not-evaluated` 连续段（无已知红文件）也产出合法、自触碰的立案 spec。

`priority:p1` 是**已有机制读者**（`ready-pool-check.ts#priorityLevel` 的 promotion sort），不是新造优先级通道。

### AC3 — 生产面（（待外部））

生产载体当前读数见 AC1 段的真实输出：`state:"reds"`、`derived:true`、`liveAgeMinutes=38`、`reading:null`。读数要由**落地之后**的下一次真实 fan-in 写入（落地前 driver 跑的是主检出旧代码：机械 fan-in 经 `workerDriverSelfArgv` 锚在本 kernel 安装位置 = 主检出，而主检出尚未含本提交）。这一条按任务定义「时间窗只计实现落地之后的记录」不可由 worker 在落地前产出；⛔ 不以 fixture 输出充数。

可跑 unpark 检查（落地后任一时刻）：

```bash
# PASS(exit 0) ⇔ 生产载体已带上派生读数（即落地之后发生过一次真实求值）
node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts \
  --develop-red-reading --root /data/home/yale/work/quay \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);process.exit(j.reading&&typeof j.reading.consecutiveNonClean==="number"?0:1)})'
# PASS(exit 0) ⇔ 阈值动作在真实运行中可观察（具名记录 action=filed / already-filed + taskId）
node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts \
  --develop-red-reading --root /data/home/yale/work/quay \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);process.exit(j.action&&(j.action.action==="filed"||j.action.action==="already-filed")?0:1)})'
```

### AC4 — 不回归（逐字断言 + 投影对照）

- `AC4 — a clean evaluation zeroes the reading…`：clean 求值 ⇒ `reading` 归零、`crossed:false`、`action:"none"`、立案器 0 次；`maintainDevelopRedSet` 对同一输入仍给出 `state:"reds"` / `reasonKind:null` / `reason:null` / `reds.length:1`（既有三态语义逐字不变）；`developRedSetView` 对「有 reading」与「无 reading」的同一 clean 载体给出同一个 `kind:"clean"`（读数不投票）；clean 之后的下一次红从 1 起算。
- 既有 19 条用例（含 `AC3/AC4 (e2e)` real fan-in、`AC2 ①+②` carrier-has-no-vote、`AC2` last-known-reds 仍重跑）在加入读数后**全部仍然绿**（29/29）。

### DoD — 反例判据（动作由读数驱动）

变异负控 A（`consecutiveNonClean` 恒 1，即读数不再累积）后重跑命中文件：

```
ℹ tests 29 · pass 20 · fail 9
✖ AC1 — every evaluation lands a derived reading; clean / reds / not-evaluated are DISTINGUISHABLE
✖ AC1 (pure) — advanceDevelopRedReading…
✖ AC1 (runnable command) — `--develop-red-reading`…
✖ AC2 (below) / (above, N arm) / (above, T arm) / (failure arm) / pure spec builder
✖ DoD negative control — turning the derived reading OFF…
（随后从备份恢复，`sha1sum` 与变异前一致，29/29 绿）
```

变异负控 B（`priority.deriveReading:false`，成型判据，`DoD negative control` 用例）：读数落 `null` ⇒ `crossed:false`、`action:"none"`、立案 0 次；而载体 `state`/`reds`/`reasonKind`/`reason` 与读数正常的同钟臂**逐字相等**，两臂的 `developRedSetView(...).kind` 都是 `"reds"` ⇒ 豁免行为不变，动作确由读数驱动。

### 门

- `npx tsc --noEmit` ⇒ exit 0。
- `bash scripts/test.sh --for-task gap-develop-red-set-no-priority-signal --allow-thin` ⇒ **exit 0**，`tests 194 / pass 193 / fail 0 / skipped 1`（scoped 静态检查全绿 + 命中文件套件）。
- `instrument-failure-check --gate` ⇒ PASS（5/5 族，`detected 43 = baseline 43`；新增的两处读数打印行已带「距今」新鲜度标记，⛔ 不是压制检测器：它们的正确形态正是 freshness-checked snapshot read）。
- `task-file-bypass-check --gate` ⇒ PASS（43 hits 全在 allowlist；本次去重改走载体记录，**没有**新增 `tasks/*.md` 探测）。`worker-driver.ts` 的 `expected 4 vs got 10` WARN 为既有漂移（10 处均为本任务之前就存在的行）。
- 约束核对：`writeDevelopRedSet` 仍恰有 **1** 个生产调用点（既有 AC4 用例继续断言）；载体仍只有 `.quay/develop-red-set.json` 一个；`.halt` 未复活；baseline-red-exempt 判据未改（`runMechanicalFanIn` 的 A/B 路径一行未动）。

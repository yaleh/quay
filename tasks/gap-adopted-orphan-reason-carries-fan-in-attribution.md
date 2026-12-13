---
id: gap-adopted-orphan-reason-carries-fan-in-attribution
title: 接管孤儿的终态 reason 必须携带机械 fan-in 的 step/原因（⛔ 不是只写「task status=ready」）
status: ready
labels:
  - gap
  - observability
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`resumeExitedOrphanFanIn` 跑完机械 fan-in 后，**已经**把 `mechanical_fan_in`（含 `step` / `reason` /
`suiteOutcome` / `suiteLog`）挂在 outcome 上（`plugin/scripts/worker-driver.ts:6458-6460`），但
**`failure_reason` 这一列没有用它**：`computeResumedAfterExitOutcome`（`:6351-6396`）只取
`opts.landing.reason`，即 `computeLandingState` 的通用串 `task status=ready (not done) and leftover
worktree task/<id> still present`。

`failure_reason` 是 `## Blocker` 投影、`exitedNotLandedStopNote`、看板与续做 prompt 的**唯一**人读面
（`:2245-2290`、`driver-filters.ts:1634-1646`）。于是「为什么没落地」——suite 红 / ff 非快进 / merge
conflict——在**每一处人读面上都消失了**。

### 一、立案轮读数（2026-12-13，7 天窗口，主检出）

1. **24 条 adopted-orphan 记录，`failure_reason` 全部是同一句通用串**：

   ```
   $ node -e "const fs=require('fs');for(const l of fs.readFileSync('.quay/worker-outcome.jsonl','utf8').trim().split('\n')){const o=JSON.parse(l);if(String(o.failure_reason||'').includes('resumed orphan'))console.log(o.task,'|',o.failure_reason.slice(0,120))}" | head -3
   gap-c-quote-sibling-path-emitters-unswept | resumed orphan worker (exit status unobservable) — task status=ready (not done) and leftover worktree task/gap-c-quote-sibling-path-emitters-unswept still present
   ...
   $ ... | wc -l
   24
   ```

2. **同一批记录的 `mechanical_fan_in.step` 非空**（机械 fan-in 真跑过），即归因信息**在记录里、不在 reason 里**。

3. **单一实现已存在**：`formatExitedNotLandedReason`（`plugin/scripts/driver-filters.ts:1618-1627`）
   已实现「优先 `step=…: reason`，否则回退传入的 failureReason」，当前只被 blocker 投影消费。

⇒ 这不是「加一个新字段」，是**把既有单一实现接到 reason 的生产点**（硬规则 1 / 5b）。

## Contract

### 要实现的形状

`computeResumedAfterExitOutcome` 的 `opts` 增加一个**可选**字段（类型已在本文件 import，
`worker-driver.ts:534/575`）：

```ts
fanIn?: MechanicalFanInResult | null;
```

非 verified 且非 AC 短路的落点（`:6373-6376`）改为：

```ts
finalState = "exited-not-landed";
failureReason = `resumed orphan worker (exit status unobservable) — ${
  formatExitedNotLandedReason(opts.landing.reason ?? "task did not land", opts.fanIn)
}`;
```

调用点（`:6442-6456`）透传 `fanIn: mechResult`。

### 三条硬约束

1. **回退逐字不变**：`fanIn` 为 `null`（无 worktree / 未跑 fan-in）时，`formatExitedNotLandedReason`
   原样返回第二个实参 ⇒ 与今天**逐字节相同**。⛔ 不重写回退分支。
2. **⛔ 不动 `computeAdoptedOutcome`**（`:6198-6238`）：其 `timedOut:false` 两条分支是**被刻意保留的
   修前负控**（注释 `:6194-6197` 逐字说明「负控制夹具直接以同一状态调用本函数即复现」）。改它 =
   删掉一条可跑的对照。
3. **AC 短路分支优先**（`:6365-6369`）：`shortCircuitReason != null` 时仍用短路真因，⛔ 不被
   fan-in 归因覆盖（`AC 未全勾` 是它自己的正常理由）。

measure adopted_orphan_reason_step = 含 `step=` 的 adopted_after_exit 记录数（0/24 → 24/24）
band adopted_orphan_reason_step = 1
invariant reason_fallback_byte_identical = fanIn 为 null 时 failure_reason 与修前逐字节相同
invoke `node --test --test-reporter=tap plugin/test/worker-driver.test.mjs`
control 把 failureReason 改回 `opts.landing.reason ?? "task did not land"` ⇒ AC1/AC3 变红
resume n/a: 纯函数改动，不占用长跑资源，无恢复语义


## Verification

### 生产载体读数（修前基线：`withStep` 0）

```
$ node -e "const fs=require('fs');const a=fs.readFileSync('.quay/worker-outcome.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l)).filter(o=>o.adopted_after_exit===true);const s=a.filter(o=>/step=/.test(String(o.failure_reason||'')));console.log(JSON.stringify({adopted:a.length,withStep:s.length}))"
{"adopted":231,"withStep":0}
```

（立案轮 7 天窗口是 0/24；同一谓词在全量载体上是 0/231。修后读数须等一次真实接管 ⇒ DoD 末条的（待外部）项。）

### AC1 / AC2 / AC3 — 纯函数正臂 + 逐字回退负控 + 落盘集成臂

```
$ node --experimental-strip-types --test --test-reporter=tap \
    --test-name-pattern='接管终态 reason|fanIn 缺失|落盘记录：failure_reason' \
    plugin/test/worker-driver.test.mjs
ok 1 - AC1 (能取假) — 接管终态 reason 携带机械 fan-in 的 step/原因（⛔ 不是只写通用串）
ok 2 - AC2 (负控制) — fanIn 缺失/null ⇒ failure_reason 与修前逐字节相同
ok 3 - AC3 (集成臂) — resumeExitedOrphanFanIn 的落盘记录：failure_reason 含 step=suite: suite red 且 mechanical_fan_in.step === 'suite'
# tests 3
# pass 3
# fail 0
```

AC3 读的是**落盘记录**（`readOutcomeLines` → `.quay/worker-outcome.jsonl`），原始 JSON（节选）：
```
"failure_reason":"resumed orphan worker (exit status unobservable) — step=suite: suite red"
"adopted_after_exit":true
"mechanical_fan_in":{"outcome":"red",...,"step":"suite","reason":"suite red",...}
```
（AC1 另外两臂：`merge-develop` 冲突同样拼成 `step=merge-develop: CONFLICT in tasks/x.md`；`step:null` ⇒ 回退通用串，⛔ 不伪造 step。）

### AC4 — 取假（把那一行改回 `opts.landing.reason ?? "task did not land"`）

取假读数：
```
not ok 1 - AC1 (能取假) — 接管终态 reason 携带机械 fan-in 的 step/原因（⛔ 不是只写通用串）
ok 2 - AC2 (负控制) — fanIn 缺失/null ⇒ failure_reason 与修前逐字节相同
not ok 3 - AC3 (集成臂) — resumeExitedOrphanFanIn 的落盘记录：failure_reason 含 step=suite: suite red 且 mechanical_fan_in.step === 'suite'
# tests 3
# pass 1
# fail 2
```
恢复后读数：
```
ok 1 - AC1 (能取假) — 接管终态 reason 携带机械 fan-in 的 step/原因（⛔ 不是只写通用串）
ok 2 - AC2 (负控制) — fanIn 缺失/null ⇒ failure_reason 与修前逐字节相同
ok 3 - AC3 (集成臂) — resumeExitedOrphanFanIn 的落盘记录：failure_reason 含 step=suite: suite red 且 mechanical_fan_in.step === 'suite'
# tests 3
# pass 3
# fail 0
```
（AC2 在两侧都绿，正是负控的应有形态：回退分支未被本改动触碰。）

### AC5 — 既有对照仍绿（同一整文件运行）

```
ok 107 - AC1 (能取假) — 死孤儿 + worktree 有产出：跑机械 fan-in 接管并落地；负控制=旧 finalize 路径写 failed:orphaned
ok 108 - AC2 (能取假) — 死孤儿 + AC 未全勾的 worktree：按【它自己的正常理由】拒绝（exited-not-landed / AC 短路），⛔ 不是 failed:orphaned；任务保持 ready、提交完好
```

### DoD — 整文件 `# fail 0`

```
$ node --test --test-reporter=tap plugin/test/worker-driver.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"
# tests 158
# pass 157
# fail 0
# cancelled 0
# skipped 1
```
（`EXIT=0`；`skipped 1` 是既有跳过项，非本改动引入。）

### DoD — scoped 门 / tsc / anti-drift

```
$ bash scripts/test.sh --for-task gap-adopted-orphan-reason-carries-fan-in-attribution --allow-thin
（首次 EXIT=3 = PREBUILT_DIST_MISSING ⇒ 在本 worktree 跑
 node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs
 && bash plugin/scripts/sync-vendor.sh --sync-dist 后重跑）
EXIT=0
ℹ pass 157
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
```

```
$ npx tsc --noEmit -p tsconfig.json
（无输出）TSC_EXIT=0
```

```
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts \
    --task gap-adopted-orphan-reason-carries-fan-in-attribution \
    --worktree <worktree> --merge-target develop
ANTI-DRIFT OK: task gap-adopted-orphan-reason-carries-fan-in-attribution — 2 actual file(s), all within declared Touches (3 glob(s))
EXIT=0
```

### 硬规则 5b 扫（同载体其它适用点，产物 = 命中数 + 逐条判词）

```
$ grep -rn "resumed orphan worker (exit status unobservable)" plugin/scripts/
plugin/scripts/worker-driver.ts:6445:    failureReason = `resumed orphan worker (exit status unobservable) — ${
1 hit
$ grep -rn "formatExitedNotLandedReason(" plugin/scripts/
driver-filters.ts:1618（定义）/ :1684（exitedNotLandedAttempts）
worker-driver.ts:6446（本改动）/ :6541（resume 路径 blocker 投影）/ :7067（正常 worker finish 的 blocker 投影）
5 hits
$ grep -rn "adopted orphan worker exited" plugin/scripts/
worker-driver.ts:6280（computeAdoptedOutcome —— Contract 硬约束 2 明令不改的修前负控）/ :6560（注释）
2 hits
```
⇒ 通用串只有 **1** 个生产点，即本改动；两条人读面（`:6541` / `:7067`）本来就把 `mechanical_fan_in` 传给
`formatExitedNotLandedReason` ⇒ 已带 step；`:6280` 是被刻意保留、可跑的修前负控。无「修了一处漏了兄弟」的残留。

## AC

- [x] AC1 纯函数正臂：`computeResumedAfterExitOutcome({...fanIn:{step:"suite",reason:"suite red"}})` 的
  `failure_reason` 逐字等于
  `resumed orphan worker (exit status unobservable) — step=suite: suite red`。
- [x] AC2 负控制（回退逐字不变）：`fanIn: null` ⇒ `failure_reason` 逐字等于今天的形态
  `resumed orphan worker (exit status unobservable) — <landing.reason>`；`landing.reason` 为 null 时
  回退到 `task did not land`。
- [x] AC3 集成臂：`resumeExitedOrphanFanIn` 用替身 `fanInRunner` 返回
  `{outcome:"red", step:"suite", reason:"suite red", ...}` ⇒ 落盘记录（`worker-outcome.jsonl`）的
  `failure_reason` 含 `step=suite: suite red`，且 `mechanical_fan_in.step === "suite"`。
- [x] AC4 取假：把上述一行改回 `opts.landing.reason ?? "task did not land"` ⇒ AC1 与 AC3 变红；
  恢复后 `# fail 0`。两个读数都贴进 §Verification。
- [x] AC5 既有对照仍绿：`plugin/test/worker-driver.test.mjs` 里 `AC1 post-fix` / `AC2 (能取假)`
  两条（`adopted_after_exit` / `short_circuit:"ac-not-checked"` 断言）逐条通过。

## DoD

- [x] AC1–AC5 全部通过，命令与原始输出逐字贴进本任务 §Verification（含 AC4 的两个对照读数）。
- [x] `node --test --test-reporter=tap plugin/test/worker-driver.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"` 打印 `# fail 0`。
- [x] `bash scripts/test.sh --for-task gap-adopted-orphan-reason-carries-fan-in-attribution --allow-thin` 绿
      （首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑
      `node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、
      `bash plugin/scripts/sync-vendor.sh --sync-dist` 三条再重跑）。
- [x] `npx tsc --noEmit -p tsconfig.json` 绿；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-adopted-orphan-reason-carries-fan-in-attribution --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [ ] 合入 develop 后，下一次 anchor 自刷新/接管产生的 adopted-orphan 记录里出现 `step=`（可复跑 unpark 检查与期望读数见 §Verification「生产载体读数」，期望 `withStep:true`）。（待外部）

## Touches

- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver.test.mjs
- tasks/gap-adopted-orphan-reason-carries-fan-in-attribution.md

## Dark Axis

该轴仍暗，理由：本改动只把一个**已存在**的纯函数（`formatExitedNotLandedReason`）接到同一个文件的
另一个调用点，不新增模块间 import 边、不新增包依赖、不改任何生产默认、并发与资源行为，L_D/L_G 的依赖
图与环结构与改动前相同，故无可采的数值读数。

## Needs-Human

已解除：停放判据已知失效：（待外部） 注解落在续行，parking judge 只读 checkbox 首行；body 已改为首行行尾注解 + 补 `## Contract` 六键，重跑 judge=clean。

**解除方式**：2026-12-13T16:14Z `lifecycle_retreat needs-human→todo`（reason 同上），随后晋升驱动机械翻回 `ready`。停放判据复跑读数：`judgeUnsatisfiableUnannotatedAc` = `clean`（hits 0）。

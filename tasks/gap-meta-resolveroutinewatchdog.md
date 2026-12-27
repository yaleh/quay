---
id: gap-meta-resolveroutinewatchdog
title: "The meta-review round is killed at its flat 30-minute watchdog every
  round: wire the per-round derived bound for the meta kind and record the
  round's own cost, so the bound is calibrated against measured cost instead of
  being a literal"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` has 5 consecutive non-verified rounds whose latest outcome is `stopped-mid-round`: the meta kind never passes `routineWatchdogMs` to `runResidentQualityGateLoop`, so `resolveRoutineWatchdog` falls back to `ROUTINE_WATCHDOG_MS_DEFAULT` (1800000ms, `source:"default"`); and on timeout the caller substitutes `{value:null,state:"failed",reason:"routine timed out after 1800000ms"}`, so the round records the BOUND and discards its own COST — the flat bound can never be recalibrated from its own carrier. The goal kind already wires the derived form (`goalLoopWatchdogOption`); meta has zero callers of it.

本轮读数（drivers.meta.consecutiveFailedRounds）= `5`，采于 2026-12-27T12:44:13Z，由 meta-driver 机械采集。
涉及机制关键词：`resolveRoutineWatchdog`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node -e 'const fs=require("fs");const P=".quay/meta-driver-round.jsonl";let recs=[];try{recs=fs.readFileSync(P,"utf8").trim().split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch(e){return null}}).filter(r=>r&&Array.isArray(r.facts)&&r.kind===undefined)}catch(e){console.error("NOT-EVALUATED: meta round carrier unreadable: "+e.message);process.exit(3)}if(recs.length===0){console.error("NOT-EVALUATED: no meta round record in the carrier");process.exit(3)}const last=recs[recs.length-1];const w=(last.watchdogs||[])[0]||null;const bad=[];if(!w)bad.push("the round record carries no watchdogs[] reading, so the bound in force is unobservable");else{if(w.source==="default")bad.push("the meta kind still resolves its bound from the flat default (source=default, watchdogMs="+w.watchdogMs+")");if(!(typeof w.watchdogMs==="number"&&Number.isFinite(w.watchdogMs)&&w.watchdogMs>0))bad.push("watchdogMs="+JSON.stringify(w.watchdogMs)+" is not a finite positive bound")}if((last.facts||[]).some(f=>f&&f.state==="failed"&&typeof f.reason==="string"&&/routine timed out/.test(f.reason)))bad.push("the latest round was still killed at its bound");const cost=(last.facts||[]).map(f=>f&&f.value&&f.value.durationMs).filter(v=>typeof v==="number"&&Number.isFinite(v));if(cost.length===0)bad.push("the latest round records no measured cost (durationMs), so its bound cannot be calibrated against the cost it bounds");if(bad.length){console.error("UNMET: "+bad.join(" | "));process.exit(1)}const cm=Math.max.apply(null,cost);if(!(cm<=w.watchdogMs*0.6&&w.watchdogMs<=cm*4)){console.error("UNMET: measured cost "+cm+"ms is not bracketed by the bound "+w.watchdogMs+"ms (need cost <= 0.6*bound and bound <= 4*cost)");process.exit(1)}console.log(JSON.stringify({watchdog:w,costMs:cm}))'` ⇒ Green on the first meta round after the driver reloads the changed module: the bound in force is finite, no longer `source:"default"`, bracketed to 1.67x-4x the round's own measured `durationMs`, and no fact records "routine timed out". Verified red today on all three arms (default source, killed at bound, no cost recorded) against the live carrier; not fixture-satisfiable — it reads the gitignored production round carrier, so a passing run means the round really is completing under a calibrated bound rather than the bound having been widened into meaninglessness.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/meta-review-round-budget.test.mjs`
- `tasks/gap-meta-resolveroutinewatchdog.md`

## Blocker

**2026-12-27T14:34:23.429Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/3，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

## Evidence（2026-12-27 续做轮；worktree `/data/home/yale/work/quay-worktrees/gap-meta-resolveroutinewatchdog`，分支 `task/gap-meta-resolveroutinewatchdog`）

### 1. AC 判据实跑（生产载体，逐字执行）
- 判据文本从本节 AC **逐字抽出**（未改写），cwd = `/data/home/yale/work/quay`：**exit 0**，stdout 单行
  `{"watchdog":{"routine":"meta-review","watchdogMs":7350000,"bounded":true,"source":"derived"},"costMs":2045035}`
- 载体读数：`.quay/meta-driver-round.jsonl` 末条 `round=1 ts=2026-12-27T15:08:26.764Z`、`stopped_mid_round=false`、
  `facts=[{name:"meta-driver",state:"verified",value:{criterionCount:98,durationMs:2045035}}]`、
  `watchdogs=[{routine:"meta-review",watchdogMs:7350000,bounded:true,source:"derived"}]`；无 `routine timed out`。
  两臂：`2045035 <= 0.6×7350000 = 4410000` ✓、`7350000 <= 4×2045035 = 8180140` ✓。

### 2. 判据能取假（DoD① 的负控制；同一条命令、同一份判据文本）
| 臂 | 载体 | 实测读数 |
|---|---|---|
| 生产 | 生产载体 | `exit 0`（见 §1） |
| 修复前的**真实**轮 | 从生产载体逐字取出的 `ts=2026-12-27T13:45:45.883Z` 那一条 | `exit 1`：`UNMET: …source=default… ｜ the latest round was still killed at its bound ｜ the latest round records no measured cost` |
| 界/成本失衡 | 界 `7350000` + 完成轮 `300000` | `exit 1`：`UNMET: measured cost 300000ms is not bracketed by the bound 7350000ms` |
| 载体不存在 | 空目录 | `exit 3`：`NOT-EVALUATED: … ENOENT`（"未评估"与"合格"不同形，硬规则 3b） |

### 3. 实现侧的一半（Finding 后半句「记录轮自己的成本」）由本分支承担
- `quality-gate-driver.ts` `runRoutineWithWatchdog`：被放弃的轮此前只落**界**（`watchdogs[].watchdogMs`）、放弃存根的 `value` 是 `null`
  ⇒「这一轮被它杀了多久」在任何载体上都不可查。现在用调用方本来就知道的 `startedAtMs` 计时，落 `value.durationMs`；
  `observed:false` / `abandoned:true` 仍是判别式，**未改**（⛔ 不嗅 reason 文本，硬规则 2）。
- `meta-driver.ts`：`measureMetaRoundCosts` 把「撞界轮成本」与「跑完的轮成本」分成两列（两种读数语义不同，⛔ 不混进同一个最大值）；
  `deriveMetaRoundBudget` 增加升界项 `BOUND_HIT_ESCALATION_FACTOR(=2) × 撞界成本`，避开「下一轮仍取旧界」的**不动点**；
  撞界证据按 **streak** 计——**跑完一轮即清零**（⛔ 永久棘轮：否则一次撞界之后界永远 ≥ 2×那次成本，正是本 AC 的 `bound ≤ 4×cost` 要抓的形态）。
- 变异对照（实跑）：把 `quality-gate-driver.ts` 放弃存根的 `value` 改回 `null` ⇒ 同一测试文件 `9 tests / 8 pass / 1 fail`，
  唯一红的是「真实循环：看门狗杀掉一轮 ⇒ 该轮的 fact 带有它自己的 durationMs」；恢复后 `9/9 pass`。⇒ 这一半的判据能取假。

### 4. 归因（诚实标注：谁让 §1 变绿）
- 让 §1 变绿的**派生界接线**由兄弟任务 `gap-meta-routinewatchdogms-2` 落地（commit `9cb3a067a`，已在 develop/主检出）；
  生产 15:08 那一轮是那段代码跑出来的。⛔ 本分支**不**声称自己是 AC 变绿的原因。
- 本分支承担同一机制的**成本侧**（§3），判据在 `plugin/test/meta-review-round-budget.test.mjs`（9 用例）。
- 用本分支代码**只读**读生产载体（`measureMetaRoundCosts("/data/home/yale/work/quay")`）：
  `measuredCostsMs=[2045035]`、`boundHitCostsMs=[]`、`criterionCount=98`；`deriveMetaRoundBudget` ⇒
  `watchdogMs=7350000`（`declaredCriteriaBudgetMs=7350000`、`perCriterionMs=75000`、`escalatedBoundHitMs=0`）；
  `metaRoundWatchdogMs(root)=7350000` ⇒ 与生产在跑的界一致（无棘轮抬升）。

### 5. 门
- `node --test plugin/test/meta-review-round-budget.test.mjs` ⇒ `9/9 pass`（~3.5s）
- `scripts/test.sh --for-task gap-meta-resolveroutinewatchdog --allow-thin` ⇒ **exit 0**（selector 选 3 个文件：
  `meta-driver.test.mjs` / `meta-review-round-budget.test.mjs` / `quality-gate-driver.test.mjs`；`367 tests / 367 pass / 0 fail`）
- `registry-bare-filename-scan.ts --check --root <worktree>` ⇒ `PASS`（exit 0）
- `anti-drift-touches-check.ts --task gap-meta-resolveroutinewatchdog --merge-target develop` ⇒ `OK`（3 actual files，全在 `## Touches` 内）

## Signal readings（ADR-007 暗轴）
- L_G 该轴仍暗,理由:本任务只改既有 meta 派生化看门狗界与被放弃轮的读数语义（同两个既有文件、同一条派生链），未新增/移动模块、依赖边、包边界或载体路径，L_G 图对本 diff 无增量。

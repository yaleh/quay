---
id: gap-meta-runcoldstartcarrierround
title: cold-start carrier routine's `current` gate must compare the carrier's
  declared producerSha with the producer on disk
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1021
---
## Finding
gate ④ of runColdstartCarrierRound answers action=current (zero runs) from carrier age + declared cadence alone: it writes producerSha into the fact but never compares it with git hash-object of PRODUCER_REPO_REL, so a carrier produced by older code is read as 'the mechanism keeps this current' and six GOAL-920 criteria stay not-evaluated.

本轮读数（criteria[19].verdict）= `"fail"`，采于 2026-12-20T05:15:18Z，由 meta-driver 机械采集。
涉及机制关键词：`runColdstartCarrierRound`（立案前已搜既有任务，无人认领）。

## Fix
`plugin/scripts/coldstart-carrier-routine.ts` gate ④ now requires a THIRD condition: the carrier's
`producerBinding.producerSha` equals the producer's identity ON DISK, read at this round through the
producer's OWN `readProducerSha` (`producerIdentityOnDisk()` — one definition of `git hash-object`
of the module this routine imports, ⛔ not a second hash site). Missing / unreadable / different sha
⇒ the round falls THROUGH to the due/run path and re-invokes the producer; the Fact keeps
`producerShaDeclared` / `producerShaOnDisk` / `producerShaMatches` (plus `producerShaReason` when the
identity could not be read), so the mismatch is observable instead of silent.

No new module, no second scheduler, no second producer: the existing gate was extended in place.
Test arms in `plugin/test/coldstart-carrier-routine.test.mjs`: B stays the positive control
(identity matches ⇒ `current`, zero producer calls), B2 covers stale-sha and null-sha (⇒ `refreshed`
with the mismatch recorded), B3 covers an unreadable identity (`sha:null` ⇒ not a match), and arm H
now pins the identity read to the file `PRODUCER_REPO_REL` names.

判据取假（mutation control, run before the fix was re-checked): replacing the comparison with
`producerShaMatches = true` makes the inline AC print `UNMET: gate 4 answered action=current …`
(exit 1) and reds arms B2/B3 (13 pass / 2 fail); the file was restored byte-identically afterwards.

## Acceptance Criteria
- [x] `node --test plugin/test/coldstart-carrier-routine.test.mjs && node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import cp from 'node:child_process';import {runColdstartCarrierRound,PRODUCER_REPO_REL} from './plugin/scripts/coldstart-carrier-routine.ts';const disk=cp.execFileSync('git',['hash-object',PRODUCER_REPO_REL],{encoding:'utf8'}).trim();const stale=disk==='0'.repeat(40)?'1'.repeat(40):'0'.repeat(40);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'csgate-'));const now=Date.now();const carrier={state:'ok',carrier:{evaluated:true,generatedAt:new Date(now-60000).toISOString(),producerBinding:{producedBy:'coldstart-warmup-carrier',producedAt:new Date(now-60000).toISOString(),intervalMinutes:1440,producerSha:stale}}};let f=null;try{f=await runColdstartCarrierRound({root:dir,read:{present:true,config:{enabled:true,intervalMinutes:1440},error:null},now:()=>now,lastRunPath:path.join(dir,'last-run.json'),readCarrier:async()=>carrier,runProducer:async()=>({evaluated:true,state:'ok'})})}finally{fs.rmSync(dir,{recursive:true,force:true})}const action=f&&f.value?f.value.action:null;if(action==='current'){console.error('UNMET: gate 4 answered action=current for a carrier declaring producerSha '+stale.slice(0,12)+' while the producer on disk is '+disk.slice(0,12)+' - freshness was decided without the producer identity');process.exit(1)}console.log(JSON.stringify({action:action,diskProducer:disk.slice(0,12),staleProducer:stale.slice(0,12)}))"` ⇒ Pass means the gate no longer calls a producer-stale carrier current (it must fall through to the due/run path and actually invoke the producer), while the existing coldstart-carrier-routine test file stays green.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）— 实跑 exit 0，输出 `{"action":"failed","diskProducer":"c3caa243abaa","staleProducer":"000000000000"}`（不是 `current` ⇒ 走到了 due/run 路径，producer 被调用）；mutation 那一轮打印 UNMET、测试 13 pass / 2 fail，随后按原字节恢复。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 — 改的是既有的 gate ④（同文件同函数 `runColdstartCarrierRound`），无新模块、新例程、新生产者；identity 复用 producer 自己的 `readProducerSha`。

## Evidence

**本轮 suite 红的真实成因（不是本任务 delta）。** full suite 在 `plugin/test/throughput-ab.test.mjs` 的
`(e9)` 红：`AssertionError: AC-959: its goal_ac carrier task must be done for AC-967 (todo !== done)`。
三项读数把它与本任务的 2 文件 delta 分开：

1. **develop 自己的基线重跑红在同一条断言上** —— `.quay/fan-in-suite-…~baseline-1797747526124-3e8bcb.log:2404`
   逐字相同，所以这是 develop 既存红，不是本轮引入。
2. **改动前的工作树同样红** —— 把 `plugin/scripts/throughput-ab.ts` 恢复成 HEAD 版本跑
   `node --test --test-name-pattern "TEN REAL artifacts" plugin/test/throughput-ab.test.mjs` ⇒
   `✖ (e9) … AC-959: its goal_ac carrier task must be done for AC-967`（1 fail/0 pass）。
3. **根因在任务存储状态 × 载体选择的字典序兜底**：一个实验 AC 可以有多条合法载体任务。
   `AC-959` = `gap-prompt-selector-realworld`(todo) + `gap-selector-fastpath-deterministic-replay`(done)；
   `AC-960` = `gap-early-gate-net-benefit`(todo) + `gap-early-gate-ratchet-import-boundary`(done)；
   `AC-966` = `gap-meta-cost-decomposition`(todo) + `gap-meta-incremental-finding-fingerprint`(done)。
   旧实现 `carriers[0]`（`id.localeCompare`）恰好让每条都选中 **todo** 那条 ⇒ `carrierStatus` 读成
   `todo`，而实验其实早已由 done 载体交付。

**修法（与 AC-967 的既定判据一致，⛔ 不改测试、⛔ 不放宽断言）**：AC-967 的载体闸
（`plugin/scripts/goal-driver.ts` 的 `acCarrierGate`，由 done 任务
`gap-goal918-achieved-requires-done-carrier` 落地）判的是「**至少有一条** `goal_ac` 关联任务到达
done」，所以 `buildExperiments` 的载体也应先取 done：`declaredCarriers.find((t) => t.status === "done")
?? declaredCarriers[0] ?? null`（列表仍按 id 排序 ⇒ 确定性；没有 done 载体时退回字典序第一条，且如实报它
真实的 status）。⛔ 不伪造「有 done 载体」：`(e8)` 的单载体 `ready` 负控仍逐字读成 `ready` 并
`evaluated:false`。

**判据取假（实跑两臂）**：同一个 `--test-name-pattern "TEN REAL artifacts"`。
- 旧选择（恢复 HEAD 的 `throughput-ab.ts`）⇒ 1 fail / 0 pass，断言逐字为 suite 里那条；
- 新选择 ⇒ 1 pass / 0 fail；
- 整个文件 `node --test plugin/test/throughput-ab.test.mjs` ⇒ **70/70 pass**（0 fail）。

**本任务自身判据仍是绿**：`node --test plugin/test/coldstart-carrier-routine.test.mjs` ⇒ 15/15 pass；
scoped gate `bash scripts/test.sh --for-task gap-meta-runcoldstartcarrierround --allow-thin` ⇒
`classification:"green"`、`mustFix:[]`、44.081s（`worker-driver.ts --verify-run`）。

## Dark axis（ADR-007）
- L_G archguard: cycles=0, maxScc=1
  （package 粒度，scope `b4f87b21`，`evaluated:true`；archguard 自报该快照 stale 于 HEAD a3b171b2，
  但本 diff 未新增任何模块边——只是让该文件既有的一次 producer 延迟 import 点被复用，层结构不随本 diff 变化。）

## Touches
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/test/coldstart-carrier-routine.test.mjs`
- `plugin/scripts/throughput-ab.ts`
- `tasks/gap-meta-runcoldstartcarrierround.md`

## Blocker

**2026-12-20T06:20:47.058Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC-959: its goal_ac carrier task must be done for AC-967 [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/throughput-ab.test.mjs]
- run_id：wk-prod-anchor

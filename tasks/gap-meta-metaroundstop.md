---
id: gap-meta-metaroundstop
title: A meta round that ends with phases deferred must record WHAT requested
  the stop, so consecutive deferrals are attributable instead of anonymous
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` is the only kind whose last 3 rounds are non-verified (lastRoundOutcome not-evaluated, consecutiveFailedRounds 3) while every other kind's last round is verified; each such round records the phase it stopped at and what it deferred, but not what requested the stop, so neither a human nor a driver can tell an anchor request from a CLI stop from a watchdog — the streak is unreadable by construction.

本轮读数（drivers.meta.consecutiveFailedRounds）= `3`，采于 2026-12-26T13:38:05Z，由 meta-driver 机械采集。
涉及机制关键词：`MetaRoundStop`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/quality-gate-driver-loop-watchdog.test.mjs && node --experimental-strip-types --input-type=module -e "import {runMetaRound} from './plugin/scripts/meta-driver.ts';
const base={root:process.cwd(),focus:null,noLlm:true,k:0,dryRun:true};
const sig=(r)=>{const c=new AbortController(); if(r===undefined)c.abort(); else c.abort(r); return c.signal};
const named=await runMetaRound({...base,signal:sig('anchor-kind-stop')});
const anon=await runMetaRound({...base,signal:sig(undefined)});
const bad=[];const f1=named&&named.fact,f2=anon&&anon.fact;
if(!f1){bad.push('the named-stop round returned no fact')}else{
 const s1=f1.value&&f1.value.stop;
 if(f1.state!=='not-evaluated')bad.push('named-stop fact state='+JSON.stringify(f1.state));
 if(String(f1.reason||'').indexOf('stopped-mid-round')<0)bad.push('named-stop reason lost the shared stopped-mid-round token');
 if(String(f1.reason||'').indexOf('stopped-mid-round')===0)bad.push('named-stop reason STARTS with the token, which flips the record-level stopped_mid_round flag that means the round did not finish');
 if(!s1)bad.push('named-stop fact carries no value.stop');
 else if(s1.by!=='anchor-kind-stop')bad.push('stop.by='+JSON.stringify(s1.by)+' instead of the reason the caller aborted with, so a deferred round does not name what stopped it')}
if(!f2){bad.push('the anonymous-stop round returned no fact')}else{
 const s2=f2.value&&f2.value.stop;
 if(!s2)bad.push('the anonymous-stop round carries no value.stop');
 else if(s2.by!==undefined&&s2.by!==null)bad.push('the anonymous-stop round fabricated stop.by='+JSON.stringify(s2.by)+' from a signal that carried no reason')}
if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
console.log(JSON.stringify({named:f1.value.stop.by,anonymous:String((f2.value.stop||{}).by)}))"` ⇒ Exit 0 means: an abort carrying a reason lands verbatim as `value.stop.by` on the deferred round; an abort with no reason leaves `by` absent rather than inventing a source; and the shared STOPPED_MID_ROUND contract (present in the reason, not leading it) plus the existing stop-cooperation tests are intact.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 实现与验证记录（本轮）

### 改了什么（`## Touches` 内三个文件，无第四处）
- `plugin/scripts/meta-driver.ts`：`MetaRoundStop` 新增 `by`（**键缺席** = 这次停机没有点名来源）；新增 `stopReasonBy(signal)` 从 `AbortSignal.reason` 取具名请求者（字符串逐字；`TimeoutError` 这类有名错误记 `name: message`；`AbortError`——`abort()` 无参时 Node 合成的缺省值——按「没有来源」处理 ⇒ 缺席），5 处 `stoppedMetaFact` 调用点全部接线。
- `plugin/scripts/quality-gate-driver.ts`：`RoutineStopCooperation.stopReason`（注入「谁请求的停机」，⛔ 不从 reason 文本反推）；`runRoutineWithWatchdog` 的取消改用 `ac.abort(<by>)`，取不出名字时**不带 reason**；`runResidentQualityGateLoop` 在盘探针读到 `stopped` 时，把 `.quay/anchor-kind-stops.json` 里**已经写着**的 `by`（写侧 `recordKindStop`，取值如 `quay-driver-stop` / `quay-driver-restart-aborted`）取出来交给它——这个名字此前在 `kindStopProbe.read()` 被折成三态时丢掉，线索断在轮记录之前一层。
- `plugin/test/quality-gate-driver-loop-watchdog.test.mjs`：新增用例走**生产链路**（真实 `runResidentQualityGateLoop` + 真实 `runMetaRound` + 真实盘上停机记录），⛔ 不 mock `runMetaRound`（硬规则 4 推论三：只在 fixture 上成立的判据证明的是「能产出」）。

### AC 实跑（判据命令逐字取自上面的 AC 段）
- `node --test plugin/test/quality-gate-driver-loop-watchdog.test.mjs` ⇒ tests 7 / pass 7 / fail 0，exit 0。
- 内联判据 ⇒ 输出 `{"named":"anchor-kind-stop","anonymous":"undefined"}`，exit 0。

### 判据能取假（三个反向对照，每个只改一处、跑完立即还原）
- 对照 A（把 `by` 从 fact 里删掉 = 修前形状）⇒ `stop.by` 变 `undefined` ⇒ 正臂红。
- 对照 B（把 `AbortError` 也折进 `by` ⇒ 凭空造一个来源）⇒ 匿名臂读到 `"AbortError: This operation was aborted"` ⇒ 负臂红。
- 对照 C（`runRoutineWithWatchdog` 改回无 reason 的 `ac.abort()`）⇒ 新用例正臂红（`停机请求者必须逐字进 value.stop.by`），同文件其余 6 条仍绿 ⇒ 该用例测的正是这条接线，不是回声。

### 同族回归
`node --test plugin/test/meta-round-stop-during-criteria.test.mjs plugin/test/meta-review-stop-cooperation.test.mjs plugin/test/goal-ring-stop-cooperation.test.mjs plugin/test/probe-write-guard-concurrent-writer.test.mjs` ⇒ tests 13 / pass 13 / fail 0，exit 0（`value.stop` 的既有消费者全部照常）。

### 残留（如实登记，⛔ 不静默）
- 进程信号（SIGTERM/SIGINT）与 dev 树上的进程内 `requestKindStop` **不经过**盘上停机记录 ⇒ 那两条通道的停机在本字段上仍无具名来源（`by` 缺席）。把它写成 `"unknown"` 会让「不知道」与「知道」在记录上同形，故不做；要覆盖须给 `driver-shared.ts` 的 `ResidentLoopStop` 补一个来源位（不在本任务 Touches 内，未擅自扩面）。

### ADR-007 dark-axis record
- L_D import-graph-check（本 worktree 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`）: files=804 edges=2606 valueEdges=2370 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0
- L_G 该轴仍暗,理由:本任务只补一条停机记录的归属字段，未改任何目标的判据或目标侧载体，没有可测的闭合读数（本任务可测的那一轴见上面的 L_D 读数）。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/quality-gate-driver-loop-watchdog.test.mjs`
- `tasks/gap-meta-metaroundstop.md`
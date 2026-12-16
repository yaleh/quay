---
id: gap-goal-outcome-disposition-lags-carrier-promotion
title: goal-outcome-disposition 记录等到整轮结束才落盘：载体 promote 后的 in-flight 窗口内 AC-988
  判据为假（前次修复只在轮末成立）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-988
---
## Finding
AC-988 现在为假，且根因不是「没有任何机制」——done 任务 gap-meta-goal-outcome-disposition（也认领 goal_ac: AC-988）的修复只在【整轮结束之后】才成立。

证据（2026-12-16T23:10Z 主检出实测）：
- `.quay/throughput-ab.json` 的 `candidate.windowEnd` = `2026-12-16T23:04:32.783Z`，载体文件于 `23:05:16Z` 写盘（quality 轮在跑 `throughput-ab-refresh` 时 promote 了新载体）。
- `.quay/quality-round.jsonl` 最后一行仍是 `ts=2026-12-16T23:03:56.233Z`，其 `goal-outcome-disposition` Fact 描述的是旧窗口 `carrierWindowEnd=2026-12-16T22:49:27.570Z`；新窗口的 Fact 只在【本轮所有例程跑完之后】才随轮记录追加（上一轮记录 `22:48:59Z` → 下一轮记录 `23:03:56Z` ≈ 15 分钟；`plugin/scripts/quality-gate-driver.ts:4393` 在整轮末尾构造 `at: new Date().toISOString()`，`:4400` 才 `appendFileSync`）。
- 在同一窗口内，goal-driver 的 `achievedFailing` 阶段（本轮 251s）重跑 AC-988 判据 ⇒ exit 1（实测错误：`no goal-outcome-disposition record carries verdict continue for GOAL-918 at/after the carrier window end 2026-12-16T23:04:32.783Z`）。

根因：`goal-outcome-disposition` 是 `throughput-ab-refresh` routine 返回值里的一个 Fact，`buildThroughputAbRefreshRoutine`（`plugin/scripts/throughput-ab-refresh-routine.ts:1619`）在 promote 后重新读载体生成它，但 quality-gate-driver 只在整轮结束（所有例程跑完）统一落盘 ⇒ 在 [载体 promote, 轮记录落盘] 之间（正常轮约 14–15 分钟）载体已携带新 verdict 却没有 ts ≥ windowEnd 的处置记录；若本轮被中止则永远缺失。消费者（goal-driver）在窗口内读到的是一份「无人处置」的结论，AC-988 要闭合的「只测不处置」在时间上仍未闭合。

<!-- dedup-ref --> 相关但不合并：已 ready 的 gap-meta-buildthroughputabrefreshroutine 处理的是 `ctx.signal` 中止时【不要 promote 载体】（abandoned 半）；本任务处理正常 promote 之后 disposition 记录等到轮结束才落盘（promote→落盘的可见性/耐久性半）。该 peer 已 ready 即将派发，故分列，不并入。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-disposition-consumer.test.mjs plugin/test/throughput-ab-refresh-routine.test.mjs plugin/test/ac979-carrier-measurement-witness.test.mjs` ⇒ exit 0；新增臂必须证明：在【宿主轮尚未写轮记录（轮在飞，或轮被中止）】的形状下，一个 enabled 的 refresh 把带 `goalOutcome.verdict` 的载体 promote 之后，`.quay/quality-round.jsonl`（或 `.quay/goal-round.jsonl`）里已存在 `facts[].name==='goal-outcome-disposition'`、`value.goal`+`value.verdict` 逐字取自该载体且记录 `ts >= candidate.windowEnd` 的行；对该 fixture 直接跑 AC-988 判据 ⇒ exit 0。负控制：去掉即时落盘（改坏实现）⇒ 同一 fixture 上 AC-988 判据 exit 1，证明判据能取假。
- [ ] `node -e "const fs=require('fs');let d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(e){console.error('carrier not evaluated — unreadable throughput carrier: '+e.message);process.exit(3)}const o=d.goalOutcome;if(!o||o.evaluated!==true||['achieved','continue','not-achieved'].indexOf(o.verdict)<0){console.error('carrier not evaluated — no evaluated goalOutcome verdict: '+JSON.stringify(o&&o.verdict));process.exit(3)}const cw=Date.parse((d.candidate||{}).windowEnd);if(!Number.isFinite(cw)){console.error('carrier not evaluated — candidate.windowEnd is unparseable');process.exit(3)}const paths=['.quay/goal-round.jsonl','.quay/quality-round.jsonl'];const hits=[];for(const p of paths){let t;try{t=fs.readFileSync(p,'utf8')}catch(e){continue}for(const line of t.split(String.fromCharCode(10))){if(line.indexOf('goal-outcome-disposition')<0)continue;let r;try{r=JSON.parse(line)}catch(e){continue}const ts=Date.parse(r.ts);if(!Number.isFinite(ts)||ts<cw)continue;for(const f of (r.facts||[])){if(!f||f.name!=='goal-outcome-disposition')continue;const v=f.value||{};if(v.goal===o.goal&&v.verdict===o.verdict)hits.push({ts:r.ts,carrier:p,verdict:v.verdict})}}}if(hits.length===0){console.error('no goal-outcome-disposition record carries verdict '+o.verdict+' for '+o.goal+' at/after the carrier window end '+((d.candidate||{}).windowEnd)+': the carrier records a goal-level conclusion that no mechanism consumes');process.exit(1)}console.log(JSON.stringify({goal:o.goal,verdict:o.verdict,dispositions:hits.slice(-3)}))"` ⇒ 在 AC-988 载体 promote 之后的任一时刻（含下一轮 refresh 尚未 start、宿主轮仍在飞的窗口）在主检出 /data/home/yale/work/quay 上实跑 AC-988 判据 exit 0（生产载体读数，落地后观测）（待外部）

> **land 时 AC 勾选说明（worker 轮）**：AC1 在本 worktree 内实跑通过（三条套件 39 项全绿，新增臂 (f)/(g) 证明在飞窗口内判据 exit 0、关掉即时落盘后 exit 1）。AC2 读的是**主检出 / 生产载体**上「落地后的下一轮」，本 worker 结构上取不到该读数（不写主检出、不改生产 driver 的进程）⇒ 按仓库第三态保留未勾并以 `（待外部）` 结尾，由 fan-in 的 ac-completion gate 判 `pass-external`。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 本会话：夹具在轮未结束/被中止形状下 promote 后，AC-988 判据 exit 0、负臂 exit 1；既有 disposition/refresh 套件全绿
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 取证：修复落在既有 `plugin/scripts/throughput-ab-refresh-routine.ts`（与 `plugin/scripts/quality-gate-driver.ts` 的轮记录落盘时机），零新增脚本/例程

## Dark axis (ADR-007)
该轴仍暗,理由:本任务只改既有例程的 disposition 落盘时机（不在模块依赖图上新增/移动模块或依赖边），L_D/L_G 结构读数不因本 diff 改变，无可归因增量读数。

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/goal-outcome-disposition-consumer.test.mjs`
- `plugin/test/throughput-ab-refresh-routine.test.mjs`
- `plugin/test/quality-gate-driver-force-due.test.mjs`
- `tasks/gap-goal-outcome-disposition-lags-carrier-promotion.md`
---
id: gap-meta-goal-outcome-disposition
title: Emit a goal-outcome-disposition fact when the throughput carrier records
  goalOutcome.verdict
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
The throughput carrier records goalOutcome.verdict='not-achieved' for GOAL-918, but no mechanism anywhere emits a goal-outcome-disposition record, so the goal-level conclusion the project spent AC-981/AC-986 building has no consumer (AC-988's criterion exits 1 on the production carriers).

本轮读数（criteria[29].verdict）= `"fail"`，采于 2026-12-15T17:34:50Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-outcome-disposition`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [ ] `node -e "const fs=require('fs');const p='.quay/quality-round.jsonl';let t;try{t=fs.readFileSync(p,'utf8')}catch(e){console.error('carrier not evaluated — unreadable quality-round carrier: '+e.message);process.exit(3)}const lines=t.split(String.fromCharCode(10));let hit=0;let last=null;for(const l of lines){if(l.indexOf('goal-outcome-disposition')<0)continue;let r;try{r=JSON.parse(l)}catch(e){continue}for(const f of (r.facts||[])){if(!f||f.name!=='goal-outcome-disposition')continue;const v=f.value||{};if(v.goal&&v.verdict){hit++;last={ts:r.ts,goal:v.goal,verdict:v.verdict}}}}if(hit===0){console.error('no goal-outcome-disposition fact in the production quality-round carrier: the carrier records a goal-level conclusion that no mechanism consumes');process.exit(1)}console.log(JSON.stringify({dispositions:hit,last}))"` ⇒ Exit 0 once a production quality round emits a goal-outcome-disposition fact naming the carrier's goalOutcome.goal and goalOutcome.verdict (currently exit 1, since no such fact exists); exit 3 if the quality-round carrier cannot be read, so an unmeasured state never reads as a pass. 生产质量轮次的读数（待外部）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）—— 本会话：本机制产出的 round 记录喂给 AC-988 判据 ⇒ exit 0；四个负臂（记录早于窗口终点 / 另一 verdict / fact 改名 / 载体未评估）⇒ exit 1/1/1/3，见 `plugin/test/ac979-carrier-measurement-witness.test.mjs`
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 取证：立案前 `git grep -c goal-outcome-disposition HEAD -- plugin/scripts packages` = 0 个文件命中（无既有机制）；修在【既有】载体读者 `plugin/scripts/throughput-ab-refresh-routine.ts` 上（唯一命中的文件），未新增脚本、未新增例程（`quality-gate-driver.ts` 本 diff 零改动）

## Dark axis (ADR-007)
该轴仍暗,理由:本任务只给既有例程 `throughput-ab-refresh` 增加一条 Fact（goal 级处置记录），零新增/移动模块与依赖边，L_D/L_G 的结构读数不因本 diff 改变，无可归因的增量读数。

## Evidence
- 机制：`throughput-ab-refresh` 例程每次 enabled 调用在既有轮读数之外再交出一条 `goal-outcome-disposition` Fact（`goal` + `verdict` 逐字取自载体 `goalOutcome`，另带 `notMet` / `guardrailViolations` / `contradictedAchieved` / `carrierWindowEnd`）；六种具名拒绝（载体自身的 `no-carrier` / `carrier-unreadable` / `foreign-schema` 逐一镜像，加 `no-goal-outcome` / `not-evaluated` / `unreadable-verdict`）都带 `not-evaluated`，⛔ 不与 `recorded` 同形；kill switch（`enabled:false`）不产出该读数。
- 判据实跑（本会话）：把本机制从生产形状载体产出的 round 记录喂给 AC-988 判据 ⇒ exit 0（`{"goal":"GOAL-918","verdict":"not-achieved","dispositions":[...]}`）；负臂 exit 1/1/1、未评估载体 exit 3。测试文件 `plugin/test/ac979-carrier-measurement-witness.test.mjs` 12/12 绿。
- 生产读数（未取，故本任务 AC 标注待外部）：worker worktree 里没有生产 `.quay/quality-round.jsonl`（gitignored 运行时载体），且本 worker 不得写主检出。落地后生产 quality 轮次（refresh 例程 ≤120m 一次）会写出该 Fact；unpark 检查 = 在主检出 /data/home/yale/work/quay 下重跑本任务的那条 AC 命令（只读，期望 exit 0 且 `dispositions >= 1`）。

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/ac979-carrier-measurement-witness.test.mjs`
- `tasks/gap-meta-goal-outcome-disposition.md`
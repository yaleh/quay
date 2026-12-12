---
id: gap-meta-buildguardrails
title: throughput-ab guardrails must report 'not measured' — not a violated
  bound — when the candidate arm is below the headline's sample floor
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-973
---
## Finding
The same carrier answers two incompatible things about one arm: candidate.evaluated:false with reason candidate-sample-too-small (2 landings), yet guardrails.evaluated:true with violated bounds, which makes AC-973 assert a substantive 20.43pp / 41.38pp regression that a 2-landing sample cannot support — and it repeats (repeatCount 17, streak 19) at every refreeze window.

本轮读数（divergences.AC-973.reason）= `"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 20.43pp > 2pp | regressionPerLandedTask: +41.38pp > 1pp"`，采于 2026-12-12T18:29:33Z，由 meta-driver 机械采集。
⚠️ 机制词 `buildGuardrails` 命中【已完成】任务：gap-goal918-human-intervention-guardrail-causes.md[done]、gap-goal918-phase2-baseline-refreeze.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --test plugin/test/throughput-ab.test.mjs` ⇒ The producer's guardrail arms pass, including a NEW arm in which a candidate sample below MIN_CANDIDATE_LANDED yields guardrails.evaluated:false plus a named reason and no pass/fail verdicts, while the existing at-floor measured-violation arm still yields evaluated:true, satisfied:false (a measured violation must stay a measured violation).

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

- AC 逐字实跑（本任务 worktree，2026-12-13）：`node --test plugin/test/throughput-ab.test.mjs` ⇒ `tests 41 / pass 41 / fail 0`。新增两条：`(o) candidate below the headline sample floor ⇒ not measured, never a violated bound`（extras=2：candidate.landedTasks=2、guardrails.evaluated=false、reason=`guardrail-candidate-sample-too-small`、satisfied=null、五个 verdict 全为 `not-evaluated`、candidate 读数与 dropPp/increasePp 全为 null、baseline 与原始计数仍可见）与 `(o2) boundary control`（n=9 拒判；n=10 恰好在地板上，同样的违规仍为 evaluated:true/satisfied:false，humanIntervention verdict=fail）。新臂编号取 `(o)/(o2)` 而非 `(n)/(n2)`：本套件已有 `(n1)-(n7)` 复杂度/覆盖组，复用编号会让两个不同测试共用同一臂号（硬规则 8）。
- 负控制（判据能取假）：把 `candidateSampleTooSmall` 强制为 `false` 后重跑两条新臂 ⇒ `not ok 1 - (o) …` + `not ok 2 - (o2) …`（tests 2 / pass 0 / fail 2）；恢复后 2/2 pass。
- 生产载体 A/B（同一批真实 `.quay/*.jsonl` 载体，`--now 2026-12-12T17:47:22.442Z` 复现本轮窗口；`--root /data/home/yale/work/quay --out /tmp/...`，只读主检出）：BEFORE（主检出旧代码）candidate.landedTasks=2 / guardrails.evaluated=true / satisfied=false / dropPp=20.4348 / increasePp=41.3793；AFTER（本任务代码）guardrails.evaluated=false / reason=`guardrail-candidate-sample-too-small` / satisfied=null / 五个 verdict 全 `not-evaluated` / dropPp=null / increasePp=null。
- AC-973 判据对 AFTER 载体实跑：`guardrails.evaluated=false (a not-evaluated guardrail must not read as a pass) | firstLandingRate: needs numeric baseline/candidate (null is not 0) | workerRoundsPerTask.P50: ... | regressionPerLandedTask: ...`（exit 1，仍是诚实的「未测」；BEFORE 载体上逐字复现了任务体里那句 `dropped 20.43pp > 2pp | +41.38pp > 1pp`）。
- 「已有机制在管」核对：gap-goal918-phase2-baseline-refreeze 的 AC6 明确要求 `buildGuardrails` 零 hunk（只重冻基线常量），gap-goal918-human-intervention-guardrail-causes 走的是「重冻基线/按原因拆分」的裁定而非样本地板 ⇒ 两任务都没碰这条语义。本任务就地修 `buildGuardrails` 本身，⛔ 未新建并行机制。
- scoped 门（与 fan-in 同一命令）：`bash scripts/test.sh --for-task gap-meta-buildguardrails --allow-thin` ⇒ exit 0（41/41 pass，含 (o)/(o2)）。首次跑 exit 3 `PREBUILT_DIST_MISSING`，在 worktree 内跑 build-dist（quay + quay-native）+ `sync-vendor.sh --sync-dist` 后重跑变绿；dist 全在 `.gitignore` 的 `dist/` 下，未进 diff。
- L_D import-graph-check: files=683 edges=2052 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS，本任务 worktree 实测）
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」，同一 worktree）

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-buildguardrails.md`
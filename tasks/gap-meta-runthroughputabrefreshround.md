---
id: gap-meta-runthroughputabrefreshround
title: "throughput-ab refresh: a producer source change must force a re-measure
  instead of waiting for the wall-clock age bound"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-977
---
## Finding
`runThroughputAbRefreshRound` spawns `plugin/scripts/throughput-ab.ts` only when `now − candidate.windowEnd > max_age_hours`, so after the producer source changes the production carrier keeps being read as current until the clock expires — and GOAL-918's four exit-condition ACs (973/975/976/977) sit red on exactly that superseded-producer carrier across rounds while each of their carrier tasks is `done`. AC-977's own criterion forbids reading such a carrier as current, yet the only mechanism that could re-measure it has no producer-identity trigger.

本轮读数（divergences.AC-977.reason）= `"acceptance failed (exit 1) — carrier does not bind the producer source identity (producerBinding.producerSha missing): a carrier whose producer changed since it was written must not read as current"`，采于 2026-12-12T16:44:49Z，由 meta-driver 机械采集。
涉及机制关键词：`runThroughputAbRefreshRound`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --test --test-reporter=tap --test-name-pattern 'producer identity change forces a re-measure' plugin/test/throughput-ab-refresh-routine.test.mjs > /tmp/meta-throughput-refresh-producer-change.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/meta-throughput-refresh-producer-change.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<1||!f||+f[1]!==0){console.error('expected >=1 passing and 0 failing; got pass='+(p&&p[1])+' fail='+(f&&f[1]));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ The named behavioural case passes: with a carrier whose `producerBinding.producerSha` is absent or names a different producer blob than the on-disk producer, exactly one producer spawn happens and the promoted carrier carries the current producerSha even though its age is under `max_age_hours`; a carrier whose binding still matches spawns nothing, and the routine's existing arms (age threshold, staging validation, halt, durable window, missing/foreign-schema carrier) keep their verdicts.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑（worktree `gap-meta-runthroughputabrefreshround`，实现提交 `754369981`）：`pass=1 fail=0`（`/tmp/meta-throughput-refresh-producer-change.log`）。
- 整文件回归：`node --test plugin/test/throughput-ab-refresh-routine.test.mjs` ⇒ `pass=18 fail=0`（既有 (a)~(f) 臂、阈值不等式、例程表装配、durable window、halt 全部保持原判）。
- 取假两处变异实跑：① `producerIdentityForcesRemeasure(...)` 恒 `false` ⇒ 命名用例 `not ok`；② 跳过提升前的 `producerBinding` 校验 ⇒ 同一用例 `not ok`；恢复实现后 `ok`。
- 修的是既有机制：`runThroughputAbRefreshRound` 新增 ⑤b 身份闸（读 `git -C <root> hash-object plugin/scripts/throughput-ab.ts`，与生产者写入 `producerBinding` 的读法同源）+ 提升前绑定校验（`producer-binding-missing` / `producer-binding-stale`，载体字节不变），未新建并行例程或并行生产者。
- 五值身份比较（`match` / `mismatch` / `carrier-unbound` / `carrier-binding-malformed` / `unavailable`）：`unavailable` 不复用 `match` 形态、也不伪造「需要重测」，回落年龄闸并在 Fact 里点明。

## ADR-007 暗轴记录
该轴仍暗,理由: 本任务只在既有例程内加一道判定闸与一个 `node:child_process` 导入，未新增模块或跨包依赖边，L_D/L_G 结构读数无位移；本轮未运行 archguard，故不报数值

## Touches
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/throughput-ab-refresh-routine.test.mjs`
- `tasks/gap-meta-runthroughputabrefreshround.md`

## Blocker

**2026-12-12T17:15:03.312Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-meta-runthroughputabrefreshround.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-meta-runthroughputabrefreshround -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：a72fd62b-6d21-4c3d-a17c-a90b0eee5e8c

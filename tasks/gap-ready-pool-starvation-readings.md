---
id: gap-ready-pool-starvation-readings
title: ready 池“为什么没任务可派”只有 pool=0：新增只读分因计数与 top-N
  阻塞清单（PARKED/needs-human/Touches/依赖/label/AC 未勾）
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-task-check-self-touch-single-verdict-landing
---
## Proposal

**问题（读数）**：`docs/analysis/dispatch-gap-72h.json/.md` 的 72h idle slot-hours = 187.56h：depends-on 148.15h、no-ready-candidate 20.42h、touches 18.26h、poll-wait 仅 0.13h；dispatch gap 归因 task-not-ready 60.0%、depends-on 22.8%。`.quay/worker-outcome.jsonl` 同族。`ready-pool-check --json` 的 `excluded[]` 只给布尔 reasons，没有分因总数与 top-N 阻塞任务清单。

**目标**：新增**只读** `plugin/scripts/ready-pool-starvation.ts` + `plugin/test/ready-pool-starvation.test.mjs`，输出每类原因计数与 top-N 阻塞任务；不改调度、不写状态。

## Contract

measure starvation-counts = `node --experimental-strip-types plugin/scripts/ready-pool-starvation.ts --root . --json` 的 `reasons{}` 与 `topBlocked[]`
band starvation-counts = fixture 五类原因逐项计数相等；生产 run 输出 `total` 与 top 10
invariant starvation-partition = 每个被排除的 todo/ready 任务恰好落一个原因（或显式 unknown），`sum(reasons) === excludedTotal`
invoke `node --test plugin/test/ready-pool-starvation.test.mjs`
control 在 fixture 里移除一个 PARKED 标记 ⇒ 该任务离开 `parked` 计数；恢复后回原计数
resume n/a: 只读统计，不改 driver 生命周期或轮次续跑状态

## AC

- [ ] AC1 fixture 五类原因（parked / needs-human / touches-missing / deps-unmet / non-dispatchable-label）逐项计数相等；贴输入与输出。
- [ ] AC2 生产 root 跑出 `total` + top 10（task id + reason），贴读数；至少点名一个可行动阻塞任务。
- [ ] AC3 输入不可读 ⇒ `evaluated:false` + 具名 reason，⛔ 不补零。
- [ ] AC4 `node --test plugin/test/ready-pool-starvation.test.mjs` exit 0；贴 tests/pass/fail。
- [ ] AC5 新脚本在 `plugin/scripts/capability-catalog-declarations.json` 声明齐 6 个字段；`capability-catalog.sh --summary` 无 unclassified。
- [ ] AC6 scoped 门 + 机械 fan-in 绿。

## DoD

- AC1–AC6 全绿；真实 run 的分因读数贴进任务体；⛔ 不以 fixture 冒充生产读数。
- 只读：不写任何任务状态、不改调度。

## Touches

- plugin/scripts/ready-pool-starvation.ts (new)
- plugin/test/ready-pool-starvation.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-ready-pool-starvation-readings.md

## Dark Axis

该轴仍暗,理由:新增一个只读统计叶子与其测试，不改变调度或状态写入路径，不新增并发行为，无 L_D / L_G 读数可采。
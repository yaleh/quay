---
id: gap-suite-oom-events-local-vs-hierarchical
title: 套件 OOM 判据读层级 memory.events：fixture 的故意 OOM 一旦嵌套进套件 cgroup 就会把整轮判成 oom-killed
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

`plugin/scripts/host-resource-adapter.ts` 的 `readMemoryEvents()` 读的是 cgroup 的 `memory.events`（cgroup v2 中**层级聚合**，包含所有后代 cgroup），不是 `memory.events.local`（本 cgroup 自己的事件）。同一容器上的直接读数（2026-12-11）：`memory.events.local` 为 `oom 0 / oom_kill 0`，层级 `memory.events` 为 `oom 1736 / oom_kill 1736`。差出的 1736 次全部来自 fixture 的瞬态 scope。

当前 fixture scope 由 `systemd-run --scope` 创建在 `user@N.service/app.slice/` 下，与套件自己的 cgroup 是**兄弟**，所以层级读数暂时不会把它们的 OOM 算进套件。但这是**布局的巧合，不是判据**：一旦某个 fixture 改在套件 cgroup 内部嵌套（`unshare`、把进程写进 `cgroup.procs`、或未来重构把测试子进程放进套件 scope），这些「故意 OOM」就会进入套件的 `oomKill`，而套件规则是 `oomKill > 0` **永不判绿**（`not-evaluated: incomplete` / `oom-killed (n)`）⇒ 每一轮都被自家负控制判死。

这是硬规则 4b/3b 的同一形态：**层级聚合量让「被测对象的 OOM」与「被测对象内部夹具的 OOM」同形**。

## Plan

1. `readMemoryEvents()` 优先读 `memory.events.local` 作为「本 cgroup 自身的 kill」；同时读层级 `memory.events`，把差值显式命名为 `oomKillDescendants`，两个字段都进 evidence，⛔ 不合并成一个数。
2. `.local` 不存在（旧内核/非统一层级）时回落到层级读数，但必须带具名 reason `local-events-unavailable:hierarchical`，让「无法区分」成为独立取值（硬规则 3b）；⛔ 不得把回落值静默当成「本层」。
3. 套件 verdict / fan-in 的 `oom-killed` 判据只消费 `localOomKill`；`oomKillDescendants` 只做报告（若 >0 且不属于已知 `quay-negctl-oom-*` fixture，另记一条 `unattributed-descendant-oom`，仍需可见）。
4. 加一条不变式测试：在真实 cgroup 上创建 fixture 的兄弟 scope，断言 fixture 单元路径不是套件 scope 路径的后代；同时用合成目录钉住 `events=5 / events.local=1 ⇒ local=1, descendants=4`。
5. 更新 `full-suite-runner-types.ts` 的 evidence 字段与所有消费者（`worker-fan-in.ts` 的 `oomKill` 判读、`worker-driver.ts:4222` 的 fan-in 决策）；旧字段保留一个 release 的兼容读。

## Acceptance Criteria

- [ ] 单元（合成 cgroup 目录）：`memory.events` oom_kill=5、`memory.events.local` oom_kill=1 时，适配器返回 `localOomKill=1`、`oomKillDescendants=4`，且 verdict 输入 `oomKill` 只等于 1；没有 `.local` 时返回层级值 + `reason=local-events-unavailable`，⛔ 不是 0 也不是无 reason 的 5。
- [ ] 负控制：合成目录里 `.local` 存在但缺 `oom_kill` 键 ⇒ `not-evaluated`，⛔ 不得落成 0 或 5。
- [ ] 真实 cgroup：容器内对容器 cgroup 读一次，`events.local.oom_kill=0` 而 `events.oom_kill>=1000` 时，适配器输出 local=0、descendants>0、evaluated=true（本次实测值见 Proposal）；CI runner 上若读到不同值，记录实际值并说明成因。
- [ ] 不变式测试：故意 OOM fixture 的真实单元路径不是套件 cgroup 的后代；把 fixture 改成嵌套 cgroup 时该测试必须变红（注入一次负控制并贴出红证据）。
- [ ] `node --no-warnings --experimental-strip-types --test plugin/test/host-resource-adapter.test.mjs plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-oom-policy.test.mjs` exit 0；一次真实套件跑过三处故意 OOM 后，round evidence 中 `localOomKill=0`、`descendants>=3`，verdict 不为 `oom-killed`。
- [ ] fan-in 不被 `oomKillDescendants>0` 卡住：一次真实（或 fixture 形态）round 证明 `oom-killed` 只由 local 触发；负控制：把 local 注成 1 时必须判 `oom-killed`（两条臂都贴证据）。

## Definition of Done

一次真实 suite 轮次同时满足：跑过 64M/256M/300M 三处故意 OOM，evidence 里 `localOomKill=0`、`oomKillDescendants>=3` 且分字段可见，而 verdict/landing 判据只被 local 触发、该轮不被判 `oom-killed`；把 local 注入为 1 的负控制则必须判 `oom-killed`。适配器、类型、消费者与不变式测试全部落地。

## Touches

- plugin/scripts/host-resource-adapter.ts
- plugin/scripts/full-suite-runner-types.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/test/host-resource-adapter.test.mjs
- plugin/test/full-suite-runner-cgroup.test.mjs
- plugin/test/full-suite-runner-oom-policy.test.mjs
- tasks/gap-suite-oom-events-local-vs-hierarchical.md

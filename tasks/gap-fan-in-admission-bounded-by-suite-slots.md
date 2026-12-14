---
id: gap-fan-in-admission-bounded-by-suite-slots
title: 机械 fan-in 的准入按 suite 槽数限流——candidate-base 必须在拿到许可之后才读，队列长度永远 ≤ 1 个 suite
status: needs-human
labels:
  - gap
  - mechanism
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

**直接量（2026-12-14）**：`.quay/worker-round.jsonl` 显示同一时刻最多 **5 个任务在飞**（`loop.concurrency: 4` + 20:33/20:46 两批共 7 个 `todo→ready`），而 suite 槽 `S=1`（`.quay/verification-round.jsonl` 的 `concurrentSuiteSlots:1`，同一批记录里出现 `concurrentSuitesRunning:3`）。21:49 三个机械 fan-in 同时进入验证段：一个拿到槽跑 941s，另外两个在槽外等满 900s 被静默看门狗杀掉。

**P0-1 修好之后仍然要做**：排队不再被杀，但排队长度本身就是成本——第 k 个排队者要等约 k×suite 时长（当前 suite 894–968s）。更关键的是 **candidate-base 在排队之前读取**：一个等了两轮 suite 的 fan-in，它的 baseSha 落地时已经旧了约 30 分钟，stale 概率显著升高（`.quay/fan-in-validated-candidates.jsonl` 的 6 次 `base-advanced` 里有 3 次集中在同一个任务的三连试上）。所以本任务的判据不是「少排一会」，而是「**candidate-base 必须在拿到许可之后才读取**」。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-fanin-suite-two-slot-canary.md`（done）证明 S=2 可配置且第三个 suite 会等待，但它管的是 **suite** 这一层的槽，不限制**进入验证段的 fan-in 数量**；`tasks/gap-fanin-validated-candidate-outside-global-lock.md`（done）把验证移出全局锁，正是并发上升的前提。本条在 fan-in 编排层加准入，不改 S 的取值。

## Plan

1. 在机械 fan-in 的**无锁段之前**加一个准入许可：许可数与 suite 槽同数 `S`，从同一 SSOT 读取（`plugin/scripts/suite-slot-lib.sh` 的 `suite_slot_count` / `plugin/scripts/suite-lock-slots.ts` 的 `suiteLockSlotCount`），⛔ 不新写一个并发常量（硬规则 4 推论二）。
2. 顺序是本任务的要害：`candidate-base` 与 `merge-develop` 必须在**取得许可之后**执行；否则排队期会重新引入「拿着旧 base 跑完整套」。
3. 等待复用 P0-1 已落地的静默语义（slot-holder 排队期发心跳，见 `plugin/scripts/suite-driver.ts` 的 `__SUITE_SLOT_WAIT__`），⛔ 不新增第二套超时；许可只在验证段持有，ff 之后立即释放。
4. 负控制：`S+1` 个并发 fan-in 时，第 `S+1` 个的 `candidate-base` 时刻必须晚于第 1 个的 `suite-end`，而不是与它同时。

## AC

- [ ] AC1（能取假）：hermetic 夹具并发起 `S+1` 个机械 fan-in（fake suite），断言第 `S+1` 个的 `candidate-base` 事件时刻晚于第 1 个的 `suite-end`；贴 `.quay/fan-in-step-trace.jsonl` 的相关片段与所用命令。
- [ ] AC2（生产载体）：落地后 48h 窗口内统计 `.quay/fan-in-step-trace.jsonl` 里重叠的 `suite-start..suite-end` 区间数，必须 ≤ `suite_slot_count`；贴命令、窗口起止与读数。
- [ ] AC3（不误伤）：无并发时准入不引入额外等待——单任务 fan-in 的 `candidate-base`→`suite-start` 间隔与改前同量级；贴改前、改后各 1 条读数。
- [ ] AC4（回归）：fan-in 步骤序列（无锁段 → 锁段）不变，`node --test plugin/test/fan-in-*.test.mjs` 全绿；贴失败数 0 的读数。

## DoD

准入许可由单一 SSOT 派生；`candidate-base` 结构上不可能早于许可（有并发负控制的 trace 为证）；AC1–AC4 全勾且各附实测读数。

## Touches

- tasks/gap-fan-in-admission-bounded-by-suite-slots.md
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/suite-driver.ts
- plugin/scripts/suite-lock-slots.ts
- plugin/test/fan-in-admission-bounded-by-suite-slots.test.mjs
## Needs-Human

**执行 2026-12-14T16:25:16.452Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC2（生产载体）：落地后 48h 窗口内统计 `.quay/fan-in-step-trace.jsonl` 里重叠的 `suite-start..suite-end` 区间数，必须 ≤ `suite_slot_count`；贴命令、窗口起止与读数。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

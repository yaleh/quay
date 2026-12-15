---
id: gap-fan-in-admission-bounded-by-suite-slots
title: 机械 fan-in 的准入按 suite 槽数限流——candidate-base 必须在拿到许可之后才读，队列长度永远 ≤ 1 个 suite
status: ready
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

## 实现（落地）

- `plugin/scripts/suite-lock-slots.ts`：新增 `suiteAdmissionLockBase` / `suiteAdmissionSlotPaths`——准入槽是 suite 槽的**兄弟家族**（`${base}.admission.0..S-1`），槽数从 `suiteLockSlotCount(base)` 读（⛔ 不读 `${base}.admission.concurrency`，那是另一个文件、会静默回落到 1）。为什么两个家族：fan-in 跨 `spawnSuiteAndWait` 持有许可，而 suite 的 slot-holder 在子进程里 flock 一个 suite 槽；共用文件时 S=1 的 fan-in 自己的许可正是它 suite 在等的槽 ⇒ 死锁。两个家族、一个计数。
- `plugin/scripts/suite-driver.ts`：新增 `acquireSuiteAdmissionPermit` + `SUITE_ADMISSION_HOLDER`（bash holder：开全部 S 个槽 → 非阻塞试 → 全忙则每心跳重试并打印 P0-1 的 `__SUITE_SLOT_WAIT__` → 取得时打印 `__SUITE_SLOT_ACQUIRED__ ... slot=<path>` → `cat >/dev/null` 阻塞）。无界等待（ADR-034 同契约），释放只靠 holder 退出关 fd（⛔ 无第二套超时）。两个标记常量上收为导出常量，holder 模板与解析器共用一份。
- `plugin/scripts/worker-fan-in.ts`：`runMechanicalFanIn` 的 try 首步取许可（在 2a worktree 复核【之前】，使复核读数不再受排队期污染），`candidate-base` 事件改走 `traceSuiteEvent`（镜像进共享载体 `.quay/fan-in-step-trace.jsonl`——负控制的取证面），ff 成功后 `releaseAdmission()`，`finally` 幂等兜底。
- `plugin/test/fan-in-admission-bounded-by-suite-slots.test.mjs`：S+1 并发负控制 / 无并发不引入等待 / 步骤序列不变。

## AC

- [x] AC1（能取假）：hermetic 夹具并发起 `S+1` 个机械 fan-in（fake suite），断言第 `S+1` 个的 `candidate-base` 事件时刻晚于第 1 个的 `suite-end`；贴 `.quay/fan-in-step-trace.jsonl` 的相关片段与所用命令。

  **命令**：`node --no-warnings --experimental-strip-types --test plugin/test/fan-in-admission-bounded-by-suite-slots.test.mjs`（夹具内 `S=1` ⇒ 起 `S+1=2` 个并发；fake suite `sleep 1.5`）。
  **读数（改后，2026-12-14T21:04Z，共享载体 `.quay/fan-in-step-trace.jsonl`，`event=step-end`）**：
  - `adm-task-1`：`candidate-base` ts=`2026-12-14T21:04:29.885Z` → `suite-end` ts=`2026-12-14T21:04:32.255Z`
  - `adm-task-2`：`candidate-base` ts=`2026-12-14T21:04:34.504Z`（`suite-admission.waited_ms=4621`）
  ⇒ 第 2 个的 `candidate-base`（…34.504Z）**晚于**第 1 个的 `suite-end`（…32.255Z）。
  **负控制（改前，同一夹具、`git checkout HEAD~1 -- plugin/scripts/*.ts` 后复跑）**：两次 run 的 `candidate-base` 分别为 `21:08:00.877Z` / `21:08:00.880Z`，而两次 `suite-end` 分别为 `21:08:03.381Z` / `21:08:04.883Z` ⇒ 两个 `candidate-base` 都**早于**任何 `suite-end`（base 在排队之前就读了），且 `suite-admission` 事件 **ABSENT** ⇒ 本条断言在改前是红的。

- [x] AC2（生产 writer 的直接量，执行时即可取）：上面那次并发里，`candidate-base` / `suite-start` / `suite-end` 三类事件行必须由**生产 writer**（`plugin/scripts/worker-fan-in.ts` 的 `trace()`）写出，⛔ 不是测试手写进 jsonl；同时贴出 `suite_slot_count` 的读取命令与值，证明断言里的 `S` 是解析出来的而不是字面量。

  **生产 writer 证据**：测试在并发起跑【之前】断言 `.quay/fan-in-step-trace.jsonl` **不存在**（测试没有任何写该文件的代码路径），三条事件行各带 `event="step-end"` + 本次 `runId`（`adm-run-adm-task-1` / `adm-run-adm-task-2`）+ 数值 `durationMs`；`suite-admission` 行带 `slots` / `source` / `slot` / `waited_ms`。
  **S 的读取命令与值**：`source plugin/scripts/suite-slot-lib.sh; suite_slot_count <slotBase>` ⇒ `1`；TS 侧 `suiteLockSlotCount(<slotBase>)` ⇒ `1`（I4 跨语言对照断言相等），测试用该值构造 `S+1=2` 个 fan-in；`suite-admission.slots` 记录的正是 `1`，`source` = `knob`（`QUAY_MAX_CONCURRENT_SUITES=1`，非 `default` ⇒ 硬规则 3b 可区分「配了 1」与「没配」）。

- [x] AC3（不误伤）：无并发时准入不引入额外等待——单任务 fan-in 的 `candidate-base`→`suite-start` 间隔与改前同量级；贴改前、改后各 1 条读数。

  **同一 hermetic 夹具（单任务，无并发）**：
  - 改前（`git checkout HEAD~1 -- plugin/scripts/{worker-fan-in,suite-driver,suite-lock-slots}.ts`）：`candidate-base`=`21:04:56.948Z` → `suite-start`=`21:04:57.875Z` ⇒ **927 ms**
  - 改后（HEAD）：`candidate-base`=`21:04:29.885Z` → `suite-start`=`21:04:30.745Z` ⇒ **878 ms**（测试内另一轮 878 ms，`suite-admission.waited_ms=3`）
  ⇒ 同量级（差 ~5%）；无并发时许可只花一次本地 flock 探测（`waited_ms=3–5`）。

- [x] AC4（回归）：fan-in 步骤序列（无锁段 → 锁段）不变，`node --test plugin/test/fan-in-*.test.mjs` 全绿；贴失败数 0 的读数。

  **读数**：`node --no-warnings --experimental-strip-types --test plugin/test/fan-in-*.test.mjs` ⇒ `tests 357 / pass 357 / fail 0`（23.2s）。
  步骤序列（测试从 per-run 过程日志断言）：`suite-admission` → `candidate-base` → `merge-develop` → … → `suite-start` → `suite-end` → … → `ff` → `release-suite-admission` → `cleanup`，且 `acquire-fan-in-lock` 仍在 `suite-end` **之后**（锁外验证协议逐字不变）；`release-suite-admission` 恰一次。
  同轮另跑：`plugin/test/suite-driver.test.mjs` + `suite-slot-ssot-check.test.mjs` + `suite-two-slot-canary.test.mjs` ⇒ `tests 42 / pass 42 / fail 0`；静态门 `suite-slot-ssot-check --gate` / `concurrency-literal-check --gate` / `test-framework-policy-check --gate` 全 PASS。

## DoD

准入许可由单一 SSOT 派生；`candidate-base` 结构上不可能早于许可（有并发负控制的 trace 为证）；AC1–AC4 全勾且各附实测读数。生产侧长窗口的对照交给 routines 轨道：把同一条统计命令写进 `## Evidence`，由后续轮次读取。

## Touches

- tasks/gap-fan-in-admission-bounded-by-suite-slots.md
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/suite-driver.ts
- plugin/scripts/suite-lock-slots.ts
- plugin/test/fan-in-admission-bounded-by-suite-slots.test.mjs

## Evidence

**生产侧长窗口统计命令（routines 轨道，后续轮次读取；⛔ 本任务不伪造生产读数）**：

    jq -r 'select(.event=="step-end" and (.step=="suite-admission" or .step=="candidate-base" or .step=="suite-end")) | [.task, .runId, .step, .ts, (.waited_ms // "-")] | @tsv' .quay/fan-in-step-trace.jsonl | tail -60

**判据**：按 `runId` 分组，`candidate-base.ts` 必须晚于该轮之前最近的 `suite-end.ts`（准入把排队期挡在 candidate-base 之前）；
`waited_ms > 0` 的 run 就是排过队的 run。取「存在 `waited_ms>0` 的 run 中，`candidate-base` 早于上一个 `suite-end` 的条数」：
改前该条数 = 全部（candidate-base 读在排队之前），改后应为 0。⛔ 该统计只在生产跑过若干轮之后才有值——落地当轮没有生产窗口，读数在后续轮次补。

## 验证记录

- L_G archguard: cycles=0 scopes=6/6 evaluated basis=module-graph — `plugin/scripts/archguard-runner.ts` 的 `readDirectoryCycleReading`，artifact 2026-12-14T18:41:33Z；本任务只改既有模块的 import 面，未新增依赖边
- 本地 scoped gate（`scripts/test.sh --for-task … --allow-thin`）与 anti-drift Touches 门见 fan-in 轮次读数。

## Blocker

**2026-12-15T01:17:59.922Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (packages/quay-native/src/store.ts packages/quay/src/kernel/task-read-authority.ts plugin/scripts/driver-runtime.ts plugin/scripts/goal-driver.ts plugin/test/task-store-read-authority.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded b2fdf963f3649f591f860d48e262cd892995b3bb observed 3eda4ed721c0b7910215c8bde8d87b036d9fb88a. The pre-landing checks verified dcf7efd17c1c4a6e75d9dc1c6d7c7ce94986c312 on base b2fdf963f3649f591f860d48e262cd892995b3bb; develop is now 3eda4ed721c0b7910215c8bde8d87b036d9fb88a. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate dcf7efd17c1c4a6e75d9dc1c6d7c7ce94986c312 was verified on base b2fdf963f3649f591f860d48e262cd892995b3bb; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：ba292808-5f93-4a18-a48e-863f8e8952b3

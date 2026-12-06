---
id: gap-goal-next-dispatch-three-state-reading
title: goal next 每行携带 worker 控制面三态派发读数（running/halted/not-evaluated）
status: ready
labels:
  - gap
  - goal-driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-948
---
## Proposal

**现状读数（2026-12-05 在主检出实测，非转述）**

- `quay goal next --root . --json` 当前每行的字段是 `goal/ac/gapState/rank/owner/action/evidenceRefs/blocker/streakKey/unchangedRounds/unchangedRoundsEvaluated/escalated`，**没有派发面读数**；AC-948 判据原样跑 ⇒ exit 1，stderr 逐字 `rows without a three-state dispatch reading: GOAL-914/AC-936`。
- 同一时刻 `.quay/worker-control.json` 是 `halted:true, halted_by:"quay-driver-drain", halted_at:"2026-12-04T19:04:02.138Z"`，而该行仍把下一步写成 `owner:"human"` / `action.kind:"ask-human"` 的常态投影 —— 「被 drain 的派发面」与「自驱」投影共存，正是 AC-948 要消掉的那一格。
- 控制面读取早有单一实现：`packages/quay/src/kernel/control-state.ts` 的 `readControlState(root, env, rel)`（缺省 `rel = CONTROL_STATE_REL = ".quay/worker-control.json"`，正是 worker 面），返回 `{ state: { halted, ... }, parseError }`；读失败/解析失败 ⇒ `halted:true + parseError`（fail-closed），ENOENT ⇒ 该模块**文档化**的缺省「未 halt」。读面在 `packages/quay/src/cli/goal.ts` 的 `sub === "next"` 分支，已有 `--root` 与行数组。

**本任务做什么**

1. 在 `packages/quay/src/core/goal-analysis.ts` 定义**唯一一份**三态词表与两个纯函数（不读 fs、不读时钟）：
   - `type GoalDispatchState = "running" | "halted" | "not-evaluated"` + `GOAL_DISPATCH_STATES`（枚举，⛔ 不是布尔）；
   - `dispatchReadingOf(read: { halted: boolean } | null, problem?: string | null): GoalDispatchReading`：`problem` 非空或 `read === null` ⇒ `not-evaluated`；`read.halted === true` ⇒ `halted`；否则 `running`；
   - `withDispatchReading(rows, reading)`：把同一个读数贴到每一行（缺读数一律 `not-evaluated`，⛔ 缺省值不得是 `running`）。
2. `packages/quay/src/cli/goal.ts` 的 `goal next` 在**读取时刻**调 `readControlState(root)` 取一次读数，用上面两个函数贴到输出行（`--json` 仍是行数组，形状不变；文本模式每行加 `dispatch=<state>`）。
   - ⛔ 读数取在读取时刻，不是转述轮载体里的快照：载体是轮快照（代理量），控制面才是直接量（硬规则 4b）；AC-948 的缺陷形态正是「旧轮写 running、此后被 drain」，若透传快照则缺陷照旧。
   - `reason` 必须点明来源，使同态不同因可分（硬规则 3b）：可读且未 halt ⇒ 写「worker control plane says halted=false（派发面开放；worker 进程活性是另一维读数，不在本三态里）」；文件缺失 ⇒ 写「no worker-control.json — 控制面的文档化缺省是 halted=false」；不可读/不可解析 ⇒ 写实际错误。
3. 更新既有测试的「CLI 输出 == fact 行逐字节相等」断言（`packages/quay/test/goal-analysis.test.mjs` 的 AC4）：加入 `dispatch` 后该断言不再成立，改为「投影字段逐字节相等 + `dispatch` 由读取时刻的控制面派生」——这是新契约，⛔ 不是回归。

**三态的边界（写下来，免得下一轮误读）**

- `running` = 控制面可读且 `halted !== true`（含文档化缺省），**不**声称 worker 进程活着。进程活性属于 meta-driver 的 `drivers[].running`（另一平面）；把两维折成一个三态必须要么加第四个值、要么撒谎。
- `not-evaluated` = 读不出控制面（EACCES / 解析失败等）。读不懂 ≠ 合格（硬规则 3b）。
- 缺失文件按控制面自身契约算 `halted=false ⇒ running`，但 `reason` 必须写出「文件缺失」，让「从未写过」与「写了 halted=false」两个读数可区分。

**非目标**：不改 `goalNextProjection` 的排序 / owner / action / rank（投影是读面，不参与 spawn/flip；改 action 属另一机制）；不改 goal-driver 的 round fact 行形状（本任务只给消费面附加一个外部平面的观测，⛔ 不写第二份投影）；不把进程活性折进三态。

**合并候选裁定**（`task-granularity-advice.ts`，Touches 同一份）：`packages/quay/src/cli/goal.ts` 与 `plugin/scripts/goal-driver.ts` 上有 peers（`gap-ac908-postmerge-criterion-stale-carrier-and-deadline`、`gap-meta-call-ac-936-goal-914`、`gap-meta-goaldriverroutines` 等）。**分离**（kept separate）：那些是各自独立的机制与验收，本任务的验收是 AC-948 自己的判据脚本；本任务**不触碰** `plugin/scripts/goal-driver.ts`。

## AC

- [x] AC-948 的判据脚本（`mcp__plugin_quay_quay__goal_get` 取 AC-948 的 `criterion` 字段）在主检出原样执行并 exit 0：每行都有 `dispatch.state ∈ {"running","halted","not-evaluated"}`，且当 `.quay/worker-control.json` 为 `halted:true` 时没有任何行报 `running`。（原样脚本在本任务 worktree 执行 exit 0；主检出的最终读数见 AC7 / 证据节）
- [x] fixture 三态矩阵（临时 workspace + 一行 complete round fact）：控制面 `halted:true` ⇒ 每行 `dispatch.state === "halted"`；`halted:false` ⇒ `"running"`；文件缺失 ⇒ `"running"` 且 `dispatch.reason` 含「no worker-control.json」；文件内容不可解析 ⇒ `"not-evaluated"`。四情形命令都 exit 0，且四种读数两两可分（not-evaluated 与 halted 不同形）。
- [x] 负控制（新鲜度，正是本缺口的形状，须能取假）：round fact 里的行写 `dispatch.state="running"`，随后把 `.quay/worker-control.json` 改成 `halted:true` ⇒ `goal next --json` 每行必须读成 `"halted"`。把该覆盖实现换成「透传载体值」时这条必须红。
- [x] 纯函数单测：`dispatchReadingOf` 对 `{halted:true}` ⇒ halted、`{halted:false}` ⇒ running、`null`/`problem` ⇒ not-evaluated；`withDispatchReading` 的缺省读数是 not-evaluated（⛔ 不是 running）。`node --test packages/quay/test/goal-analysis.test.mjs` exit 0。
- [x] 文本模式（非 `--json`）每行带 `dispatch=<state>`；not-evaluated 打印 `NOT-EVALUATED`，与 `--json` 的读数逐行一致。
- [x] `scripts/test.sh --for-task gap-goal-next-dispatch-three-state-reading` exit 0（typecheck + scoped 静态检查 + 相关测试）。
- [ ] 合入 develop 之后，在主检出重跑 AC-948 判据得到 `{"rows":N,"halted":true,"states":["halted"]}`（待外部）

## DoD

真实落地（DIR-026 Reading A）：生产主检出上 `quay goal next --root . --json` 的每一行都带 `dispatch`，且与**验证时刻**的 `.quay/worker-control.json` 一致——`halted:true` 时全部 `halted`、`halted:false` 时全部 `running`；AC-948 判据从 exit 1 变 exit 0 的那个对象被真正操作过，`--json` 与文本模式读数一致。代码与测试改动落在 develop，`scripts/test.sh --for-task` 绿。

⛔ 三条红线：不改 AC-948 / AC-935 的 `criterion` 或 status 让判据变绿；不把 `dispatch` 写进 round fact 冒充「轮内读数」（本任务只做读取时刻的控制面观测）；不用 fixture 回显代替主检出的真实判据读数（硬规则 4 推论三）。

## Evidence（worker 2026-12-07，worktree `/data/home/yale/work/quay-worktrees/gap-goal-next-dispatch-three-state-reading`）

**AC-948 判据原样执行**（从 `goals/AC-948-*.md` 的 `criterion` 字段原样取出，`bash /tmp/ac948-criterion.js`，cwd = worktree）。轮载体用**真实生产轮**（`.quay/goal-round.jsonl` 第 21462 行，round 4 / 2026-12-06T14:59:56.535Z，`goal-next` evaluated=true、1 行 GOAL-914/AC-936），因为主检出当前最新轮不是可读投影（见下）：

- 无 `.quay/worker-control.json` ⇒ `{"rows":1,"halted":null,"states":["running"]}`，exit 0；
- `.quay/worker-control.json` 写 `halted:true, halted_by:"quay-driver-drain"` ⇒ `{"rows":1,"halted":true,"states":["halted"]}`，exit 0；
- 文本模式同一时刻：`GOAL-914	AC-936	...	rounds=65	dispatch=halted	⬆escalated`（与 `--json` 逐行一致）。

**为什么这条读数只能在 worktree 出、主检出留待外部**：验证时刻主检出 `node --experimental-strip-types packages/quay/bin/quay.ts goal next --root . --json` 返回 `{"evaluated":false,"cause":"no-projection","reason":"round 20 carries goal-next as not-evaluated: … cause=goal-list-unreadable"}`，exit 3；生产 carrier 的 round 5..20 的 `goal-next` fact 全是 `goal-list-unreadable`，即当前**没有任何行**可供 AC-948 判据读取。这是 goal-driver 侧 goal-list 读取的独立故障，不是本任务能修的面 ⇒ AC7 保持（待外部）：goal-driver 恢复一轮可读投影后，在主检出原样重跑判据即得 `{"rows":N,"halted":true,"states":["halted"]}`。

**其余验收读数**

- `node --test packages/quay/test/goal-analysis.test.mjs`：27/27 通过（含 5 条新 AC-948 用例：纯函数三态、缺省 not-evaluated、四情形矩阵、新鲜度负控制、文本/json 一致）。
- `bash scripts/test.sh --for-task gap-goal-next-dispatch-three-state-reading --allow-thin`：exit 0（99 tests / 99 pass / 0 fail；scoped 静态检查全绿）。
- `anti-drift-touches-check --merge-target develop`：`3 actual file(s), all within declared Touches (4 glob(s))`。
- `dark-axis-record-check`：DISCLAIMED（见下节）。

## ADR-007 dark axis

该轴仍暗，理由：本任务只给既有读面附加一个来自控制面 kernel 的观测字段与两个纯函数，不改模块依赖边、不新建 carrier、不增 L_D/L_G 数值。

## Touches

- packages/quay/src/core/goal-analysis.ts
- packages/quay/src/cli/goal.ts
- packages/quay/test/goal-analysis.test.mjs
- tasks/gap-goal-next-dispatch-three-state-reading.md
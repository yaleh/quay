---
id: gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance
title: runPromote 只重读 status 就往下走：并发已被 driver 推进时，一次 todo→ready 调用被当成 ready→done
  执行，失败信息还点名调用方从未触发的 acceptance gate
status: ready
labels:
  - gap
  - defect
  - lifecycle
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**现象**（2027-01-01 12:52，求值根 `/data/home/yale/work/wesep-js`）：一个 agent 调 `lifecycle_promote` 想把新建的任务推一步（todo→ready），得到的是 `{ok:false, reason:"no acceptance command defined (set with `quay task edit <id> --acceptance '<cmd>'`)", to:null}`，并在 `.quay/gate-events.jsonl` 里留下一条 **acceptance** gate fail。它据此判断「同一 verb 在两条路径上要求不同」——这个判断是错的。真实时间线（`.quay/task-status-events.jsonl` + gate-events 对得上）：

```
12:51:56.616   gap-cascade-metric-corrections  create            todo            (actor cli:5901)
12:52:15.103   gap-cascade-metric-corrections  promote           todo → ready    (actor promotion-driver / ready-pool-check --apply, commit 53f14e8)
12:52:16.380   gap-cascade-metric-corrections  gate=acceptance   fail            (actor quay-cli ← 调用方的 lifecycle_promote)
```

相隔 1.277 秒。调用方调 promote 时任务**已经是 ready**，于是 `runPromote` 走的是 ready 分支（委托 `runComplete` → acceptance gate），不是它以为的 todo→ready（dod gate）。它引作反例的那次 `ok:true` 是同日 `12:34:57` 对另一个任务的 **todo→ready**（dod pass，payload `{"from":"todo","to":"ready"}`）——两条不是同一条 lifecycle 边。

**机制**：`packages/quay/src/gate/lifecycle.ts` 的 `runPromote` 先 `client.taskGet(id)`，然后 `assertTransition(task.status, "forward")` + `legalForward(task.status)`，**按当前读到的 status 决定走哪条边**；status=ready 时直接委托 `runComplete`。调用方没有任何办法声明「我想走的是哪一条边」。

**影响**：
- 返回的错误指向一个调用方从未触发的 gate（acceptance），无法与「真的在推进这条边」区分 ⇒ 读的人会把机制关系推错（本条提案就是这么来的）。
- 更坏但更窄的情形：若该任务**有** acceptance 且它通过，一次只想「推一步」的调用会直接把任务做到 done —— 不需要额外授权，因为 `runComplete` 本来就允许 ready→done。
- 发生次数：1 次，有载体可查（上面三条记录）。

**明确不在范围内**：ready→done 缺 acceptance 时拒绝，是**正确**的 fail-closed，不改。

## Plan

1. `runPromote` 增加「调用方意图」入口：可选 `expectStatus`。**缺省时既有行为逐字不变**。给了 `expectStatus` 且实际 status ≠ 它 ⇒ 返回独立取值 `ok:false, to:null`，reason 具名形如 `already-advanced: expected todo but actual ready (by promotion-driver, 2027-01-01T12:52:15.103Z)`，**不进入任何 gate**（⛔ 不与「门失败」同形，硬规则 3b）。
2. 表层：MCP `lifecycle_promote` 与 CLI `quay promote` 增可选 `expectedStatus`；不传 ⇒ 行为不变（默认不变式）。
3. 文案：当 promote 委托到 `runComplete`、且该任务没有 acceptance meter 时，reason 开头加一句具名说明（形如「this promote advanced past todo→ready because the task was already ready; completing requires an acceptance meter」），让报错说出「边被谁走掉了」。

## AC

- [ ] **复现臂**：fixture 里 status 已 ready，调 `runPromote({expectStatus:"todo"})` ⇒ 返回 `already-advanced`（含 actor 与时刻），且 **gate-events 里新增条数为 0**（证明它没进 acceptance gate）。
- [ ] **不变臂**：同一 fixture，不传 `expectStatus` ⇒ 与改前逐字一致（贴改前/改后两次输出，diff 为空）。
- [ ] **文案臂**：任务无 acceptance 且 status=ready 时，委托到 `runComplete` 的失败 reason 含上面那句具名说明（贴输出）。
- [ ] `node scripts/test.sh --for-task <本任务 id>` 通过，贴末 20 行。

## DoD

- 代码经 fan-in ff 落到 develop。
- 4 条 AC 的读数在任务体里（命令 + 输出），不是「已实现」。
- 不改 gate 判定本身；不放宽 acceptance 的 fail-closed 语义；`expectStatus` 缺省路径的行为差异为 0。

## Touches

- packages/quay/src/gate/lifecycle.ts
- packages/quay/src/cli/lifecycle.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay/test/lifecycle-a1-transitions.test.mjs
- packages/quay/test/lifecycle-a2-complete-fail.test.mjs
- packages/quay/test/lifecycle-promote-expect-status.test.mjs
- tasks/gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance.md
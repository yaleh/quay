---
id: gap-task-write-done-branch-drops-body
title: task_write 的 status:'done' 分支丢弃 body（及其它 patch 字段）并返回 ok —— 静默丢弃，与硬规则 3b 同形
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding

`task_write` 在 `status:"done"` 分支**静默丢弃同一次调用里的 body 及其它 patch 字段**，并返回一个成功形态的响应。

实测（2026-12-10 19:11，本会话）：对一个已 done 的任务做"只补 Evidence 段"的 `task_write`，参数 `{ id, status:"done", completeReason:"…", body:"<新 body>" }`。结果：返回 `ok:true`、对象 `updatedAt` 前进、`.quay/gate-events.jsonl` 追加了一条 `complete` 事件（`from:"done" to:"done"`，`verifiedBy:"Evidence-only body revision…"`），但**磁盘上的 body 与写前逐字节相同**；换成只传 `{ id, body }`（不传 status）后一次成功。

根因（`packages/quay/src/mcp-handlers.ts:325-368`）：handler 在 `:319` 解构 `async ({ provider, id, completeReason, correlationId, ...patch })`；`status === TASK_STATUS.DONE` 分支（`:325`）只读取 `expectedStatus`（`:353`）并调 `runCompleteOutOfBand`（`:347-356`），**`patch` 之后再也没有被转发**；随后 `:363` 的 `client.taskGet(id)` 把写前状态当作响应返回，于是响应看起来像一次成功更新。

影响面不止 `body`：这一支丢的是整个 `patch`——`title` / `labels` / `parent` / `children` / `depends_on` / `goal_ac` / `extra` 全部不生效；只有 `expectedStatus` 被透传给 `runCompleteOutOfBand` 的 CAS。

为什么危险（硬规则 3b）：`ok:true` + `updatedAt` 前进 + 追加 `complete` GateEvent，与"真的改了"**同形**；调用方若只看响应或只看 `updatedAt`，无法区分"接受了"与"改成了"。它还留下一条针对**从未落地**的修订的 complete 事件。

现有测试未覆盖：`packages/quay/test/mcp-handlers.test.mjs` 只测了"无 completeReason 被拒"（`:93`）、"reason 太短被拒"（`:105`）与"带 reason 的正常完成"（`:118`），**没有**任何一条把 `body` 与 `status:"done"` 放在同一次调用里。

## AC

- [ ] `status:"done"` + `completeReason` + `body` 同一次调用时，body 真的落盘，且 complete 事件同时追加；读回（`task_get` 与磁盘文件）能看到新 body。⛔ 不得只返回 `ok` 而 body 不变。
  证据（可跑）：临时 workspace（真 native provider）上发 `task_write`，前后 `cmp`/`diff` 任务文件字节，并回读 `task_get().body`；同时 `grep -c` 该任务新增的 `complete` 事件。
- [ ] 同一支上的其它 patch 字段不再被静默丢弃：`title` / `labels` / `parent` / `children` / `depends_on` / `goal_ac` / `extra` 与 `status:"done"` 同时给出时，要么全部生效，要么**整次调用被拒并点名**不支持的字段（⛔ 第三种形态"接受但丢掉"不允许）。按硬规则 5b，修的是这一类，不是只修 `body` 一个实例。
- [ ] 失败面 fail-closed：body 写失败 ⇒ 响应必须是 `isError:true` 且**不得**声称完成；若 body 写成功而 complete 事件失败（或反过来），错误必须点名是哪一条腿失败，⛔ 不得返回 `ok:true` 让调用方以为两条腿都成了。
- [ ] CAS 仍生效且覆盖两条腿：`expectedStatus` 不匹配 ⇒ 不写 body、不追加事件、状态不变；匹配 ⇒ body 与 complete 事件都落地。回归：`packages/quay/test/mcp-handlers.test.mjs` 既有"无 reason 被拒 / reason 太短被拒 / 正常完成"三条保持绿，并新增覆盖 `body + status:"done"` 与其它 patch 字段的用例；负控制：只传 `body`（不传 status）仍然正常写入。

## DoD

真实落地：在临时 workspace（真 native provider，真 `task_write` MCP 调用）上对一条 todo/ready 任务发 `{ status:"done", completeReason, body }`，从 `task_get` 与磁盘任务文件回读 —— body 已变、status=done、恰好新增一条 `complete` 事件；再跑 `expectedStatus` 不匹配臂，证明 body/事件/状态都没动；最后在同一入口跑"只传 body"的负控制。命令原文与输出贴进 Evidence；只用 mock client 不算（既有单测可与真实调用并列，但不能替代）。

## Touches

- `tasks/gap-task-write-done-branch-drops-body.md`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/test/mcp-handlers.test.mjs`

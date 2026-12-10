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

- [x] `status:"done"` + `completeReason` + `body` 同一次调用时，body 真的落盘，且 complete 事件同时追加；读回（`task_get` 与磁盘文件）能看到新 body。⛔ 不得只返回 `ok` 而 body 不变。
  证据（可跑）：临时 workspace（真 native provider）上发 `task_write`，前后 `cmp`/`diff` 任务文件字节，并回读 `task_get().body`；同时 `grep -c` 该任务新增的 `complete` 事件。
- [x] 同一支上的其它 patch 字段不再被静默丢弃：`title` / `labels` / `parent` / `children` / `depends_on` / `goal_ac` / `extra` 与 `status:"done"` 同时给出时，要么全部生效，要么**整次调用被拒并点名**不支持的字段（⛔ 第三种形态"接受但丢掉"不允许）。按硬规则 5b，修的是这一类，不是只修 `body` 一个实例。
- [x] 失败面 fail-closed：body 写失败 ⇒ 响应必须是 `isError:true` 且**不得**声称完成；若 body 写成功而 complete 事件失败（或反过来），错误必须点名是哪一条腿失败，⛔ 不得返回 `ok:true` 让调用方以为两条腿都成了。
- [x] CAS 仍生效且覆盖两条腿：`expectedStatus` 不匹配 ⇒ 不写 body、不追加事件、状态不变；匹配 ⇒ body 与 complete 事件都落地。回归：`packages/quay/test/mcp-handlers.test.mjs` 既有"无 reason 被拒 / reason 太短被拒 / 正常完成"三条保持绿，并新增覆盖 `body + status:"done"` 与其它 patch 字段的用例；负控制：只传 `body`（不传 status）仍然正常写入。

## DoD

真实落地：在临时 workspace（真 native provider，真 `task_write` MCP 调用）上对一条 todo/ready 任务发 `{ status:"done", completeReason, body }`，从 `task_get` 与磁盘任务文件回读 —— body 已变、status=done、恰好新增一条 `complete` 事件；再跑 `expectedStatus` 不匹配臂，证明 body/事件/状态都没动；最后在同一入口跑"只传 body"的负控制。命令原文与输出贴进 Evidence；只用 mock client 不算（既有单测可与真实调用并列，但不能替代）。

## Evidence

实现提交 `fe243e54f`（worktree `/home/yale/work/quay-worktrees/gap-task-write-done-branch-drops-body`，branch `task/gap-task-write-done-branch-drops-body`）。修法：`status:"done"` 支拆成**同一 CAS base 上的两条腿** —— ①Provider 字段 patch（不带 `status`，让状态翻转仍与其 `complete` 事件不可分），②`runCompleteOutOfBand`；内容先、生命周期后，任一条腿失败都点名，绝不返回成功形态。单测新覆盖 5 条（`packages/quay/test/mcp-handlers.test.mjs`），并保留既有 3 条 silent-guard 用例。

### E1 — 真实调用（真 native provider + 真 Core MCP `task_write`，非 mock）

命令原文（在 worktree 根目录执行；脚本见 `.quay/evidence-gap-task-write-done-branch-drops-body/probe.mjs`，临时 workspace 由脚本自建）：

```
node .quay/evidence-gap-task-write-done-branch-drops-body/probe.mjs
```

输出（原文，exit 0）：

```
quay mcp: aggregating enabled providers [native] (default: native)
workspace: /tmp/ac-done-body-ws-QIQ6pk
core entry: /home/yale/work/quay-worktrees/gap-task-write-done-branch-drops-body/packages/quay/dist/quay.js
native entry: /home/yale/work/quay-worktrees/gap-task-write-done-branch-drops-body/packages/quay-native/dist/quay-native.js

── ARM 1: task_write { status:'done', completeReason, body } ──
quay-native mcp: serving tasks from /tmp/ac-done-body-ws-QIQ6pk/tasks, ADRs from /tmp/ac-done-body-ws-QIQ6pk/adr, meta from /tmp/ac-done-body-ws-QIQ6pk/meta
call: task_write { id:"AC-PROBE-DONE-BODY", status:"done", completeReason:"evidence-only revision bundled with the out-of-band completion", body:"<new body>" }
PASS — status=done (out-of-band, todo → done)
  isError: undefined
  response task.status: done
  response task.body === sent body: true
  task_get: status=done bodyMatches=true
  disk sha256[0..16]: before=a6daeb0116e032e5 after=38def5d50f101146 changed=true
  disk file contains marker "probe: arm1": true
  complete GateEvents for AC-PROBE-DONE-BODY: 1 (verifiedBy="evidence-only revision bundled with the out-of-band completion")
  PASS  body landed + status=done + exactly one complete event

── ARM 2: same call with a STALE expectedStatus (CAS) ──
call: task_write { id:"AC-PROBE-CAS", status:"done", completeReason:"...", expectedStatus:"ready", body:"<new body>" }  [task is todo]
  isError: true
  error text:
    task_write failed on the FIELD-PATCH leg (body) for AC-PROBE-CAS: CAS conflict: CAS conflict on AC-PROBE-CAS: expected status "ready" but actual current status is "todo" — another writer changed it first; refusing to overwrite (write() aborted, nothing written to disk)
    The COMPLETION leg was NOT attempted: status is unchanged and no `complete` GateEvent was appended.
  disk sha256[0..16]: before=781b5af621287ab2 after=781b5af621287ab2 unchanged=true
  task_get: status=todo bodyContainsMarker=false
  complete GateEvents for AC-PROBE-CAS: 0
  PASS  CAS mismatch wrote nothing, appended nothing, and named the failing leg

── ARM 3 (negative control): task_write { id, body } — no status ──
call: task_write { id:"AC-PROBE-BODY-ONLY", body:"<new body>" }
  isError: undefined
  task_get: status=todo bodyMatches=true
  complete GateEvents for AC-PROBE-BODY-ONLY: 0
  PASS  body-only write still lands and appends no complete event

RESULT: all arms PASS
```

（ARM 1 之前，同一 id 的文件 sha256 前缀为 `a6daeb0116e032e5`、不含 marker；调用后变为 `38def5d50f101146` 且含 `probe: arm1` —— 即 AC1 要求的"前后字节不同 + 新 body 在磁盘上"。）

### E2 — 单测（回归 + 新增，同一 entry）

```
node --test packages/quay/test/mcp-handlers.test.mjs
```

`tests 10 / pass 10 / fail 0`。既有三条（无 reason 被拒 / reason 太短被拒 / 正常完成）保持绿；新增五条：`body + status:"done"`（AC1）、其它 patch 字段全落地（AC2）、CAS 不匹配臂（AC4）、completion-leg 失败点名（AC3）、只传 body 负控制（AC4）。

### E3 — ADR-007 暗轴读数

- L_G archguard: cycles=0, entitySccCount=0, directoryCycleCount=0, evaluated scopes=6/6（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .` ⇒ exit 0，`PASS — no dependency cycles in any scope`，worktree HEAD `fe243e54f`）

## Touches

- `tasks/gap-task-write-done-branch-drops-body.md`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/test/mcp-handlers.test.mjs`

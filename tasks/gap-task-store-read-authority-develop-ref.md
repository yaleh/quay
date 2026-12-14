---
id: gap-task-store-read-authority-develop-ref
title: 读面权威落到 develop ref：task_get/task_list/goal 从 merge-target 读并带来源标记（人裁定 C=a）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

人 2026-12-15 裁定（C）：task store 的**权威载体取 (a) merge-target ref**（本仓 `develop`）。现场读数与诊断见 finding `gap-task-store-read-face-diverges-when-checkout-off-merge-target`：claudecodeui 实测主检出在 `author`（`develop..author`=6、`author..develop`=18），盘上 `tasks/THSR-005.md` = `ready`，`git show develop:tasks/THSR-005.md` = `done`，而 MCP `task_get` 读盘 ⇒ 读面报 ready，goal 缺口计算同源。

改造边界：
- 读数必须来自 merge-target ref，并**带来源标记**（读的人能看出这是哪个 ref 的读数）；
- merge-target 上不存在的 id（新立案、尚未传播）必须给**独立取值**（`absent-on-merge-target`），⛔ 不是猜测 ready/todo，也⛔ 不是静默回退盘上值；
- ref 不可读 ⇒ `not-evaluated` + reason，⛔ 不折成盘上值；
- `task_get` / `task_list` 与 goal 缺口计算（`goal-driver.ts` 的 `computeGoalGaps`）用**同一个读取器**；
- ⛔ 不改写面（status 翻转仍落主检出 author，由现有 propagate/ff-only 同步到 develop）；本任务只改正读面权威。

## Contract

```
measure store_read_provenance = `quay task get <id> --json` 输出的 status 与 readFrom 两个字段
measure goal_gap_input = `node --no-warnings --experimental-strip-types plugin/scripts/goal-driver.ts --json` 的 gaps 数组（同一读取器）
band store_read_provenance = author 落后 develop 的拓扑上 status 取 develop 值且 readFrom 标出 merge-target；develop 缺该 id 时 readFrom 标 absent-on-merge-target
invariant 读面单一权威：同一 id 的 status 只能来自 merge-target ref；不可读 ⇒ not-evaluated；⛔ 任何路径静默回退盘上值
invoke `bash scripts/test.sh --for-task gap-task-store-read-authority-develop-ref --allow-thin`
control 负控：只有盘上存在的 id 在 merge-target 缺失 ⇒ absent-on-merge-target（⛔ 不是 ready/todo）；ref 不可读 ⇒ not-evaluated；ref 与盘一致时读数与今日逐字相同
resume 读取器 / MCP 读面 / goal 面 三处，任一落地即提交，其余留可续说明
```

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人裁定 C=(a) merge-target ref 为权威载体；本任务只改读面，不动写面与同步机制。

## AC

- [ ] AC1（正臂，落后拓扑）：author 落后 develop 且两者对同一 id 状态不同的拓扑上，`task_get` 返回 **develop 的 status** 且带来源字段（`readFrom` 标出 merge-target ref）；贴出逐字 JSON 与两向 `git rev-list --count`。
- [ ] AC2（负控：新立案未传播）：只在盘上存在、merge-target 上不存在的 id ⇒ 返回独立取值 `absent-on-merge-target`（或等价 token），⛔ 不是 `todo`/`ready`。判据：测试用例 pass + 贴出输出。
- [ ] AC3（不可读）：merge-target ref 不存在/不可解析 ⇒ `not-evaluated` + reason，且输出里**不含**盘上 status。判据：测试用例 pass + 贴出输出。
- [ ] AC4（goal 面同源）：`computeGoalGaps` 的输入来自同一读取器（grep 调用点），并在落后拓扑上按 merge-target 的 status 计算缺口。判据：grep 命中 + 一次 goal 读数。
- [ ] AC5（回归）：`bash scripts/test.sh --for-task gap-task-store-read-authority-develop-ref --allow-thin` rc=0 且相关测试 `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail`。

## DoD

- 五条 AC 全绿，改动经 `scripts/test.sh` 泳道通过并合入 develop。
- **真实落后拓扑读数**：本机主检出（author）与 develop 分叉时，`task_get` 的 status 与 `git show develop:tasks/<id>.md` 的 status 一致，且 `readFrom` 指向 merge-target；before/after 两向都贴。
- ⛔ 不修改写面（status 翻转仍落主检出）；若同步机制（propagate/ff-only）暴露新缺口，另立任务，不在本任务里一并改。

## Touches

- packages/quay/src/kernel/task-read-authority.ts
- packages/quay-native/src/store.ts
- packages/quay-native/src/mcp-server.ts
- plugin/scripts/task-schema.ts
- plugin/scripts/goal-driver.ts
- plugin/test/task-store-read-authority.test.mjs
- tasks/gap-task-store-read-authority-develop-ref.md
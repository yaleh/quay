---
id: gap-task-create-dedup-preflight
title: task_write 创建路径的 dedup 前置：最近邻匹配 + warnings + 落痕，不阻断
status: ready
labels:
  - gap
  - defect
  - task-store
  - abi
parent: null
children: []
extra: {}
depends_on:
  - gap-registry-bare-filename-scan-check-delta-tier-change
---
## Finding

**创建路径没有 dedup 前置**：2026-12-13T12:55:07Z `gap-quay-suite-provider-home-isolation` 被创建，21 秒后（12:55:28Z）被同一会话改为 `superseded`，原因写在该任务体末尾：它是 `gap-suite-child-provider-home-isolation` 的重复，后者 12:36:13Z 已创建、12:36:48Z 已晋升、当时正在执行（13:07:06Z 完成），并且 `gap-temporary-projects-cleanup-center` 的 Evidence 已引用它。创建者是在读 Evidence 之前先写了任务。

`packages/quay-native/src/mcp-server.ts` 的 `task_write` 创建路径（`store.write`）没有任何最近邻检查；`quay-file-task` 的 dedup 是 prompt 级步骤，被「先写后读」绕过。重复立案会留下永久的 `superseded` 记录（store 里现有 81 条）并消耗一次人工/agent 纠错。

**成本**：约 1 小时。

### 改法

1. 新增纯匹配模块 `packages/quay/src/domain/task-dedup.ts`（无 fs、无副作用）：`nearestTasks(candidate, existing, topN=3)`，按 Touches 交集（Jaccard）、标题 token 重叠、共享 label 打分，返回 `{id, score, reason}`。
2. `packages/quay-native/src/mcp-server.ts` 的 `task_write` handler 在写入前判 CREATE（`store.get(id) === null`），用同一份 store 快照算最近邻：
   - 响应里追加 `warnings[]`，点名前 3 个候选与分值理由（**警告，不阻断**，不新增前置）；
   - 追加一行 `.quay/task-create-dedup.jsonl`：`{ts, id, created: true, nearest: [{id, score}]}`；
   - 非 CREATE 的 `task_write` 行为逐字不变。
3. 新载体需要 `.gitignore` 条目与 `docs/carrier-registry.json` 登记（owner=quay-native MCP server、reader 枚举）。
4. 可选：`quay task create` CLI 输出复用同一 matcher。

### 负控制

- 用 2026-12-13 的重复对创建 ⇒ warning 点名 `gap-suite-child-provider-home-isolation`，carrier 有 1 行。
- 与任何现有任务无 Touches/标题重叠 ⇒ 无 warning（或低于阈值），carrier 的 `nearest` 为空。
- 对已存在 id 的 `task_write`（非创建）⇒ 不触发 preflight，响应与改前一致。
- matcher 必须用写入前的 store 快照，不得依赖新任务已在 store 中（夹具断言）。

### 验证读数

- 临时 workspace 放入 sibling 任务，`task_write` 创建重复 id ⇒ 响应 `warnings` 含 sibling（贴原文）；`.quay/task-create-dedup.jsonl` 1 行（贴）。
- 同一 workspace 创建无关 id ⇒ 无 warning；carrier 行 `nearest: []`（贴）。
- `node --test packages/quay-native/test/task-dedup-preflight.test.mjs` 贴 tests/pass/fail。

## AC

- [ ] AC1 纯 matcher + topN + reason；重复/无关两组单测。
- [ ] AC2 MCP 创建路径输出 warnings + carrier 行；非创建路径不变。
- [ ] AC3 负控制：无关任务不告警；重复对命中；非创建不触发。
- [ ] AC4 验证读数：事故对/无关对各一次 response + carrier 行（贴）。
- [ ] AC5 `scripts/test.sh --for-task gap-task-create-dedup-preflight` exit 0。

## DoD

REAL LANDING：在临时 workspace 里实际创建一次重复任务，MCP 响应点名 sibling，且 carrier 落盘；对无关任务创建同一路径不告警。

- [ ] AC1–AC5 通过并贴读数。
- [ ] 不阻断任何现有创建调用；无新前置（警告 + 落痕）。
- [ ] `.gitignore` 与 `docs/carrier-registry.json` 均已登记新载体。

## Touches

- tasks/gap-task-create-dedup-preflight.md
- packages/quay/src/domain/task-dedup.ts
- packages/quay-native/src/mcp-server.ts
- packages/quay-native/test/task-dedup-preflight.test.mjs
- .gitignore
- docs/carrier-registry.json

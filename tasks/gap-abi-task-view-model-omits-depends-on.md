---
id: gap-abi-task-view-model-omits-depends-on
title: task_get/task_list 的 view-model 不返回 depends_on：关系边可写不可审计（task_write 接受、读面丢弃）
status: ready
labels:
  - gap
  - defect
  - abi
  - task-store
parent: null
children: []
extra: {}
---
## Finding

**关系边可写不可读**：2026-12-14T00:04–00:05（本地）本轮通过 `task_write` 给三条任务补了依赖边（`depends_on` 是 `packages/quay-native/src/mcp-server.ts` inputSchema 里的一等顶层字段）。写入被接受、CAS 满足、磁盘 frontmatter 正确（用 `plugin/scripts/task-schema.ts` 的 `readDependsOn` 解析得到精确数组），但：
- MCP `task_get` 返回对象只有 `id/title/status/labels/parent/children/role/extra/body/goal_ac/updatedAt`，**没有 `depends_on`**；
- `quay-native task get <id> --json` 同样没有；
- `packages/quay-native/src/store.ts:942-956` 的 `toViewModel()` 只投影 `goal_ac`（那里专门留了一条「它曾是 write-only」的注释），`depends_on` 仍停在同一个缺口。

⇒ 通过 ABI 写入的依赖边**无法通过 ABI 审计**；用户/agent 只能 grep `tasks/*.md`，而 ABI-only 的 `quay:quay-task` agent 结构上做不到。这不是「字段没写」，是**读面缺投影**。相关但不同：`gap-abi-missing-commit-delete-dependson-primitives`（删除原语）与 `docs/references/task-schema-canonical.md`（写面 schema）。

**成本**：约 1–2 小时。

### 改法

1. `packages/quay/src/core/types.ts` 的 `Task` 增加 `depends_on?: string[] | null`（null = 字段缺席，⛔ 不与空数组同形；若团队选择缺省 `[]`，必须在 AC 里钉死并说明缺值口径）。
2. `packages/quay-native/src/store.ts` 的 `toViewModel()` 用**既有单一 parser**（`task-schema.ts` 的 `readDependsOn` / `frontmatterDependsOn`）投影该字段；⛔ 不手写第二份 YAML/正则读取。
3. 同一投影同时服务 `task_get`、`task_list`、`quay-native task get/list --json` 与 Core 的 provider 透传（`provider-client.ts`）——一处改，四处同形。
4. `docs/references/task-schema-canonical.md` 的 `depends_on` 节补一句「读面已暴露，写面/读面同源」。

### 负控制（若判据为假则结果不同）

- 无 `depends_on` 的任务：读面返回约定的缺值（`null` 或 `[]`），**不得**伪造一条边。
- 只有 legacy `extra.depends_on` 的任务：读面按同一 parser 返回同样的边（单源），不得两种写法读出不同结果。
- 写面未改：`task_write` 的 CAS/提交行为逐字不变（改的是投影，不是写路径）。
- 引用不存在的任务 id：读面仍返回该字符串（本任务只保证**可见性**，不做存在性校验；校验是另一条判据）。

### 验证读数

<!-- dedup-ref:inline -->- 用本轮三条真实任务（`gap-fan-in-lock-recheck-worktree-absent-already-landed`、`gap-worker-premerge-dead-set-check`、`gap-task-create-dedup-preflight`）跑 `task_get`，逐条贴出 `depends_on` 精确数组（与磁盘 `readDependsOn` 读数一致）。
- 一条无边的任务（如 `gap-orphan-already-landed-third-state-and-outcome-timestamps`）返回缺值（贴）。
- `node --test packages/quay-native/test/store.test.mjs packages/quay/test/provider-abi-conformance.test.mjs` 贴 `# tests / # pass / # fail`。

## AC

- [ ] AC1 `Task` 类型 + `toViewModel()` 投影 `depends_on`；block 与 flow 两种 YAML 写法都读出相同数组。
- [ ] AC2 `task_get` 与 `task_list` 都返回该字段（贴两条真实读数）。
- [ ] AC3 负控制：无字段 ⇒ 约定缺值（不得伪造）；legacy `extra.depends_on` ⇒ 与顶层同值；写路径逐字不变。
- [ ] AC4 验证读数：本轮三条真实任务的 `depends_on` 与磁盘 `readDependsOn` 逐条一致（贴）。
- [ ] AC5 `scripts/test.sh --for-task gap-abi-task-view-model-omits-depends-on` exit 0。

## DoD

REAL LANDING：在一个真实 workspace 里通过 ABI 读回本轮写入的依赖边（`task_get` 的数组 === 磁盘 `readDependsOn` 的数组），而不是只在 fixture 里。

- [ ] AC1–AC5 通过并贴读数。
- [ ] 不改 `task_write` 的写路径与 CAS 语义。
- [ ] 文档的写面/读面口径一致。

## Touches

- tasks/gap-abi-task-view-model-omits-depends-on.md
- packages/quay/src/core/types.ts
- packages/quay/src/kernel/frontmatter.ts
- packages/quay/src/task-parsing.ts
- packages/quay-native/src/store.ts
- packages/quay-native/test/store.test.mjs
- packages/quay/test/provider-abi-conformance.test.mjs
- plugin/scripts/task-schema.ts
- docs/references/task-schema-canonical.md

## Dark Axis

该轴仍暗，理由：本改动只在既有 view-model 投影上增加一个只读字段，复用既有 parser，不新增模块间依赖、不改并发/资源/生产默认，L_D/L_G 图与改前相同，故无可采的数值读数。

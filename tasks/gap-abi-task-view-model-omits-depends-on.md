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

- [x] AC1 `Task` 类型 + `toViewModel()` 投影 `depends_on`；block 与 flow 两种 YAML 写法都读出相同数组。
- [x] AC2 `task_get` 与 `task_list` 都返回该字段（贴两条真实读数）。
- [x] AC3 负控制：无字段 ⇒ 约定缺值（不得伪造）；legacy `extra.depends_on` ⇒ 与顶层同值；写路径逐字不变。
- [x] AC4 验证读数：本轮三条真实任务的 `depends_on` 与磁盘 `readDependsOn` 逐条一致（贴）。
- [x] AC5 `scripts/test.sh --for-task gap-abi-task-view-model-omits-depends-on` exit 0。

## DoD

REAL LANDING：在一个真实 workspace 里通过 ABI 读回本轮写入的依赖边（`task_get` 的数组 === 磁盘 `readDependsOn` 的数组），而不是只在 fixture 里。

- [x] AC1–AC5 通过并贴读数。
- [x] 不改 `task_write` 的写路径与 CAS 语义。
- [x] 文档的写面/读面口径一致。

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

## Evidence

### 实现（一条规则，两个结果形）

- `packages/quay/src/kernel/frontmatter.ts`：新增 `frontmatterDependsOnOrNull(fm)`（顶层 `depends_on` 优先，legacy `extra.depends_on` 兜底；**缺字段 ⇒ `null`**，显式 `[]` ⇒ `[]`，非数组标量不编成边）与 `frontmatterDependsOn(fm)`（= `?? []` 的数组形，既有 mechanism 消费者的契约）。
- `packages/quay-native/src/store.ts`：`toViewModel()` 投影 `depends_on: frontmatterDependsOnOrNull(frontmatter)`；每次调用 map 出新数组，沿用 labels/children 的「不污染 parsedCache」不变量。`write()` / CAS 路径**零行改动**（`git diff <merge-base> HEAD -- packages/quay-native/src/store.ts` 只有 import 行 + toViewModel 一个字段）。
- **与「改法 2」的一处偏差（如实记录）**：store 不能 import `plugin/scripts/task-schema.ts`——`packages/** → plugin/**` 是 `plugin/scripts/import-graph-check.ts` 棘轮在 0 的反向边。故把**规则本身**上移到两层都能 import 的 kernel 叶，由 `packages/quay/src/task-parsing.ts` 与 `plugin/scripts/task-schema.ts` 各自 import + re-export（同一 function object，无第二份实现）。「既有单一 parser、⛔ 不手写第二份」的要求因此更强地成立：单源从 mechanism 层挪到了 kernel。
- 四处同形：`task_get`、`task_list`、`quay-native task get|list --json`、Core provider 透传都只读这一个 view-model。

### AC1 — block 与 flow 同值（`packages/quay-native/test/store.test.mjs`）

```
✔ AC1: toViewModel projects depends_on — block and flow frontmatter read the SAME array
```
断言：`depends_on: ["DEP-A", "DEP-B"]`（flow）与 `depends_on:\n  - DEP-A\n  - DEP-B`（block）经 `store.get()` 都得 `["DEP-A","DEP-B"]`，且等于 `frontmatterDependsOn(YAML.parse(frontmatter))`（同一 function object，非第二份实现）。类型面 `depends_on?: string[] | null` 由 `npx tsc --noEmit` 覆盖（exit 0）。

### AC2 / AC4 — 真实 workspace 的 ABI 读数（非 fixture）

`.quay/ac-abi-depends-on/probe.mjs`（只读挂载主检出的 `tasks/`，走 MCP stdio `task_get` / `task_list`）：

```
--- gap-fan-in-lock-recheck-worktree-absent-already-landed
  task_get .depends_on    = ["gap-orphan-already-landed-third-state-and-outcome-timestamps"]
  task_list .depends_on   = ["gap-orphan-already-landed-third-state-and-outcome-timestamps"]
  disk readDependsOn()    = ["gap-orphan-already-landed-third-state-and-outcome-timestamps"]  (raw depends_on key present: true)
  AGREE(abi===list===disk)= true
--- gap-worker-premerge-dead-set-check
  task_get .depends_on    = ["gap-fan-in-lock-recheck-worktree-absent-already-landed"]
  task_list .depends_on   = ["gap-fan-in-lock-recheck-worktree-absent-already-landed"]
  disk readDependsOn()    = ["gap-fan-in-lock-recheck-worktree-absent-already-landed"]  (raw depends_on key present: true)
  AGREE(abi===list===disk)= true
--- gap-task-create-dedup-preflight
  task_get .depends_on    = ["gap-registry-bare-filename-scan-check-delta-tier-change"]
  task_list .depends_on   = ["gap-registry-bare-filename-scan-check-delta-tier-change"]
  disk readDependsOn()    = ["gap-registry-bare-filename-scan-check-delta-tier-change"]  (raw depends_on key present: true)
  AGREE(abi===list===disk)= true
--- gap-orphan-already-landed-third-state-and-outcome-timestamps
  task_get .depends_on    = null
  task_list .depends_on   = null
  disk readDependsOn()    = []  (raw depends_on key present: false)
  AGREE(abi===list===disk)= true

mismatches=0
```

无边的任务 `null` 与 `readDependsOn` 的 `[]` 不是矛盾：数组形 reader 把「缺席」折叠成空列表，view-model 保留 `null`（缺值 ≠ 空，硬规则 6）；一致性的可证伪判据是「raw frontmatter 里根本没有 `depends_on:` 键」——上表末行 `false` 即该判据的读数。

CLI 面同形（`QUAY_NATIVE_TASKS_DIR=<真实 tasks>`，`quay-native task get|list --json`）：

```
"depends_on": [
    "gap-registry-bare-filename-scan-check-delta-tier-change"
  ],
gap-orphan-already-landed-third-state-and-outcome-timestamps -> None
gap-task-create-dedup-preflight -> ['gap-registry-bare-filename-scan-check-delta-tier-change']
```

### AC3 — 负控制（`store.test.mjs`，全部通过）

- 无字段 ⇒ `depends_on === null`（不是 `[]`、不是伪造 id）；
- 显式 `depends_on: []` ⇒ `[]`（与 `null` 可区分）；
- 只有 legacy `extra.depends_on` 的任务 ⇒ 与顶层写法**同值**（两条断言：字面值 + 两者互等）；
- 顶层与 legacy 同时存在 ⇒ 顶层胜出（`["DEP-TOP"]`）；
- 非数组标量（`depends_on: DEP-SCALAR`）⇒ `null`，不编成边；
- 写路径：一次 `store.write(depends_on)` 落顶层、不进 extra；**同参数二次写入后文件字节完全相同**（序列化/提交路径未受影响）。CAS/提交语义另由本文件既有 commit-after-write / 分支感知 / CAS 用例继续覆盖（scoped 门全绿）。

### AC5 — scoped 门

`bash scripts/test.sh --for-task gap-abi-task-view-model-omits-depends-on --allow-thin` → **exit 0**
（`ℹ tests 133 · ℹ pass 132 · ℹ fail 0 · ℹ skipped 1`；唯一 skip 是默认 opt-in 的 live-GitHub 差分用例。）

两文件直跑：
- `packages/quay-native/test/store.test.mjs` → `tests 25 · pass 25 · fail 0`
- `packages/quay/test/provider-abi-conformance.test.mjs` → `tests 3 · pass 2 · fail 0 · skipped 1`（`OFFLINE write differential` 用例内新增的 `depends_on` ABI 断言，常驻默认套件）

`npx tsc --noEmit` → exit 0。

### 文档口径

`docs/references/task-schema-canonical.md` 的 `depends_on` 节 + round-trip 段：写明写面/读面同源（规则在 kernel 叶、view-model 投影）、缺值为 `null`、显式空为 `[]`、写路径（CAS/序列化/提交）不受投影影响。

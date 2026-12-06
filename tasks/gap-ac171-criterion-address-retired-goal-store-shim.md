---
id: gap-ac171-criterion-address-retired-goal-store-shim
title: AC-171 判据地址指向已删 shim（MODULE_NOT_FOUND）——重锚到 core/goal-store.ts 并让 goal gate 复位
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-171
---
## Proposal

**本轮逐字实测（2026-12-04，主检出 `/data/home/yale/work/quay`；这是直接测量，不是 ledger 尾巴）**

```
$ node packages/quay/src/goal-store.ts list
Error: Cannot find module '/data/home/yale/work/quay/packages/quay/src/goal-store.ts'
exit 1

$ node packages/quay/bin/quay.js goal gate AC-171 --root . --json
… "verdict": "fail" … "reason": "acceptance failed (exit 1) — … Cannot find module
'/data/home/yale/work/quay/packages/quay/src/goal-store.ts' …"
```

同一谓词换到实现真正的落点（控制臂：若「保证本身失守」，这里不会是 27）：

```
$ node packages/quay/src/core/goal-store.ts list | grep -c '"id": "AC-1[4-6][0-9]"'
27
$ node packages/quay/bin/quay.js goal list --json --no-evidence | grep -c '"id": "AC-1[4-6][0-9]"'
27
```

⇒ **保证仍在，死的是仪器。** AC-171 要的是「当前阶段 AC143–155 与下一阶段 AC156–169 共 ≥27 条已
成为 store 记录」。记录今天确实在：`quay goal list --goal GOAL-002` = 13、`--goal GOAL-003` = 14、
`--goal GOAL-001` = 0（13+14=27；第三条同时是谓词**能取假**的负控制）。判据只是仍指向 AC-911
之前的那条路径。

**成因（有提交号，不是推测）**：`fb1c1a240`（`refactor(core): delete 10 src-root forwarding shims;
repoint all consumers to src/core`，AC-911）删除了 `packages/quay/src/goal-store.ts`，实现下沉到
`packages/quay/src/core/goal-store.ts`。该提交按 import / 测试 spawn 扫了消费方，**没有扫 goal
criterion 的命令串**——判据是数据（YAML `criterion:` 块），不是 import，在代码里 grep 看不见它。

**为什么上一次的修没顶住**：`gap-goal-store-migrate-prose-phase-acs-to-records`（status: done，
`goal_ac: AC-171`）确实把 27 条记录迁进了 store，但它的验收读的是 **store 的内容**（list 能读出
27 条），从没读 **判据自己的地址能否解析**。AC-911 之后 store 内容没变、判据地址变了 ⇒ 这条
achieved AC 一旦离开复验域（GOAL-001 已 achieved、无 `long-term: true`），每轮被重跑、每轮记一次
fail，而故障面是 `MODULE_NOT_FOUND`，与「迁移真的丢了」同形（硬规则 3b：仪器坏伪装成被测量物坏）。

**修法（已裁：不重建 shim）**：重建 `packages/quay/src/goal-store.ts` 与 AC-911 方向相反，且
`plugin/scripts/import-graph-check.ts` 的 `retired-shim-file-reappears` fixture 会因此变红
⇒ 只能改判据地址。首选**同模块最小改址**：`packages/quay/src/goal-store.ts` →
`packages/quay/src/core/goal-store.ts`（verb 仍是 `list`、输出形态与 grep 谓词逐字不动）；
文档化 CLI 等价面 `quay goal list --json --no-evidence` 实测同为 27，可作备选。**每条只改地址**：
grep 谓词、`CAUSE=too-few-migrated-acs` 文案、`echo … >&2; exit 1` 同行形态、exit 码逐字保留。

**同族（按位置判，硬规则 2；本任务只报不批量改）**：`grep -rl 'packages/quay/src/goal-store\.ts'
goals/ | wc -l` = 24。这一族的清扫由在飞任务承载（见下），本任务只负责 AC-171 这一条。

<!-- dedup-ref -->
**去重与粒度**：机制级去重，`grep -l '^goal_ac: *AC-171' tasks/*.md` 只命中 done 的
`gap-goal-store-migrate-prose-phase-acs-to-records`（本任务正文已写明它为什么没顶住）。
相邻在飞任务两条、均 `status: ready`，其 AC 覆盖同一批地址清扫且 Touches 含本任务要改的 goal 文件：
`gap-ac174-criterion-address-retired-goal-store-shim`（`goal_ac: AC-174`）与
`gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`（`goal_ac: AC-188`）。
**决定：separate** —— 驱动按 top-level `goal_ac` 判重，AC 级闭环需要一条自己挂 `goal_ac: AC-171`
的任务；若上述任一条已改好 AC-171 的地址，本任务退化为「重跑 gate + 留痕」的验证工作（读数仍须
由本次执行产出），不重复清扫那 20 条。
`task-granularity-advice.ts --touches goals/AC-171-migrate-live-phases-into-store.md --json`
→ `peers: []`、`mentions: []`（`goals/` 属非实质路径，调度不按它串行）。

## AC

- [x] (a) AC-171 的判据真的通过：`node packages/quay/bin/quay.js goal gate AC-171 --root . --json` 输出 `"verdict": "pass"`（贴完整 JSON 原文）。
- [x] (b) 只改地址、不改语义：`git diff <base>...HEAD -- goals/AC-171-migrate-live-phases-into-store.md` 的删/增行成对且差异只在命令地址；`grep -c 'packages/quay/src/goal-store\.ts' goals/AC-171-migrate-live-phases-into-store.md` = 0，`grep -c 'packages/quay/src/core/goal-store\.ts' goals/AC-171-migrate-live-phases-into-store.md` = 1；`grep -c 'CAUSE=too-few-migrated-acs' …` = 1、`grep -c '"id": "AC-1\[4-6\]\[0-9\]"' …` = 1（谓词与 CAUSE 文案逐字未变）。
- [x] (c) 谓词仍能取假（负控制，枚举到读数）：`quay goal list --goal GOAL-002 --json --no-evidence | grep -c '"id": "AC-1[4-6][0-9]"'` = 13、`--goal GOAL-003` = 14、`--goal GOAL-001` = 0；三条读数逐条贴出。**三条若都等于 27，说明谓词被放宽，判红。**
- [x] (d) 失败归因形态未破：`node --no-warnings --experimental-strip-types plugin/scripts/criterion-failure-attribution-check.ts --root .` exit 0（棘轮未上升），且 `grep -n 'CAUSE=too-few-migrated-acs' goals/AC-171-migrate-live-phases-into-store.md` 命中的那一行**同时**含 ` >&2; exit 1;`（贴该行原文）。
- [x] (e) 同族只报不改：贴 `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` 的读数，并把 `plugin/scripts/` 下的命中逐条分类——`import-graph-check.ts` 的 `RETIRED_SRC_ROOT_SHIMS` 与 fixture 是**合法保留**，`criterion-failure-attribution-check.ts:19,292` 的文档串已 stale；**不得**批量替换。
- [x] (f) 自检：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac171-criterion-address-retired-goal-store-shim.md` exit 0。

## DoD

- AC-171 在**真实载体**（`goals/`，不是 fixture）上读两次并留痕：改址前 `goal gate AC-171 --json` = fail（`Cannot find module …/packages/quay/src/goal-store.ts`），改址后 = pass；两次 JSON 原文进任务 Notes（硬规则 4 推论三：判据必须读生产载体）。
- 判据没有被削弱：grep 谓词、`CAUSE=` 文案、exit 码、`echo … >&2; exit 1` 同行形态逐字保留，diff 里只有地址变化；⛔ 不得靠给判断加豁免名单求绿。
- 未重建 shim：`git ls-files packages/quay/src/goal-store.ts` 为空、`import-graph-check.ts` 的 `retiredShimHits` 为 0；未新增第二个地址解析检查器（该守卫由在飞的 AC-188 任务承载）。
- 若相邻在飞任务已先落地并改好地址，本任务以其**本次执行**的读数为准复跑 gate 并留痕；不得引用他人记录冒充自己的读数。
- 生产面再评估：合入 develop 后 goal-driver 的下一轮把 AC-171 记为 pass、不再为它立「真缺」任务——这一步只能在本任务落地后观察，不作为执行者的勾选项。

## Notes

**执行记录（2026-12-07，worker；worktree `/data/home/yale/work/quay-worktrees/gap-ac171-criterion-address-retired-goal-store-shim`，所有读数均由本次执行产出）**

**先决发现（有提交号）**：AC-171 的改址已由相邻任务
`gap-ac174-criterion-address-retired-goal-store-shim`（status: done，其 `## Touches` 明确含
`goals/AC-171-migrate-live-phases-into-store.md`）在提交 `761971b84`（"goals: 重锚 24 条 goal 记录的
goal-store 地址…"）落地；`git merge-base --is-ancestor 761971b84 develop` = YES。
按本任务 Proposal 的降级条款（"若上述任一条已改好 AC-171 的地址，本任务退化为「重跑 gate + 留痕」
的验证工作"），本次执行**不重复改址**，只产出本任务自己的两次读数与逐条核对。

**(a) gate 前后两次读数（真实载体 `goals/`；本次执行产出）**

改址前——worktree 内临时 `git show 761971b84^:goals/AC-171-migrate-live-phases-into-store.md`
还原死地址后运行（读数后立即 `git checkout --` 还原；worktree `git status` 干净）：

```json
{
  "id": "AC-171",
  "verdict": "fail",
  "cause": null,
  "reason": "acceptance failed (exit 1) — node:internal/modules/cjs/loader:1568 throw err; ^ Error: Cannot find module '/data/home/yale/work/quay-worktrees/gap-ac171-criterion-address-retired-goal-store-shim/packages/quay/src/goal-store.ts' at Module._resolveFilename (node:internal/modules/cjs/loader:1564:15) at wrapResolveFilename (node:internal/modules/cjs/loader:1118:27) at defaultResolveImplForCJSLoading (node:internal/modules/cjs/loader:1142:10) at resolveForCJ … [truncated, 867 chars of stderr omitted]",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-06T18:57:44.413Z",
  "dryRun": false,
  "event": {
    "id": "fe2f036b-59f7-477e-9823-7b1aee5387c7",
    "item_id": "AC-171",
    "pipeline_id": "AC-171",
    "gate": "goal",
    "actor": "goal-cli",
    "verdict": "fail",
    "timestamp": "2026-12-06T18:57:44.413Z",
    "payload": {
      "reason": "acceptance failed (exit 1) — node:internal/modules/cjs/loader:1568 throw err; ^ Error: Cannot find module '/data/home/yale/work/quay-worktrees/gap-ac171-criterion-address-retired-goal-store-shim/packages/quay/src/goal-store.ts' at Module._resolveFilename (node:internal/modules/cjs/loader:1564:15) at wrapResolveFilename (node:internal/modules/cjs/loader:1118:27) at defaultResolveImplForCJSLoading (node:internal/modules/cjs/loader:1142:10) at resolveForCJ … [truncated, 867 chars of stderr omitted]",
      "evaluationRoot": "/data/home/yale/work/quay-worktrees/gap-ac171-criterion-address-retired-goal-store-shim",
      "treeSha": "f494c07ad8378fdbfa9d8e662a182d36a8d39b9b"
    }
  }
}
```

（`reason` 内的 `… [truncated …]` 是 gate 工具自身对 stderr 的截断标记，非人工删改。）

改址后——同一 worktree、同一命令：

```json
{
  "id": "AC-171",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-06T18:57:47.714Z",
  "dryRun": false,
  "event": {
    "id": "b56b8d72-6331-4af2-93b3-25a6b92d81f3",
    "item_id": "AC-171",
    "pipeline_id": "AC-171",
    "gate": "goal",
    "actor": "goal-cli",
    "verdict": "pass",
    "timestamp": "2026-12-06T18:57:47.714Z",
    "payload": {
      "reason": "acceptance passed (exit 0)",
      "evaluationRoot": "/data/home/yale/work/quay-worktrees/gap-ac171-criterion-address-retired-goal-store-shim",
      "treeSha": "f494c07ad8378fdbfa9d8e662a182d36a8d39b9b"
    }
  }
}
```

**(b) 只改地址、不改语义**

`git diff 761971b84^ 761971b84 -- goals/AC-171-migrate-live-phases-into-store.md` 为 1 行删 / 1 行增，
两行仅 `src/goal-store.ts` → `src/core/goal-store.ts` 不同：

```
-  n="$(node packages/quay/src/goal-store.ts list | grep -c '"id": "AC-1[4-6][0-9]"')"
+  n="$(node packages/quay/src/core/goal-store.ts list | grep -c '"id": "AC-1[4-6][0-9]"')"
```

读数为：old-path count = 0、core-path count = 1、`CAUSE=too-few-migrated-acs` = 1、predicate = 1。
本任务分支对该文件相对 develop 的 diff = 0 行（改址已在 develop，本任务不重复改）。

**(c) 负控制（枚举到读数）**

- `--goal GOAL-002` = 13
- `--goal GOAL-003` = 14
- `--goal GOAL-001` = 0

（13+14 = 27 ≥ 27；GOAL-001 = 0 证明谓词未被放宽成恒真。）

**(d) 失败归因形态未破**

- `node --no-warnings --experimental-strip-types plugin/scripts/criterion-failure-attribution-check.ts --root .`
  → `PASS: criterion failure attribution intact: inDomain=247 bareAcs=0 ≤ baseline 0 (bareLines=0)`，exit 0。
- 命中行原文（第 9 行，含 ` >&2; exit 1;`）：
  `9:  test "$n" -ge 27 || { echo "CAUSE=too-few-migrated-acs — goal-store list 中 AC-14x…AC-169 区间记录数 n=$n < 27" >&2; exit 1; }`

**(e) 同族只报不改**

- `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` = **0**（24 条同族已在 `761971b84` 一并清扫；本任务未再动任何一条）。
- `plugin/scripts/` 命中逐条分类：
  - `import-graph-check.ts:204`（`RETIRED_SRC_ROOT_SHIMS` 名单）、`:974`/`:977`（retired-shim fixture）
    → **合法保留**（AC-911 防线本身）。
  - `criterion-failure-attribution-check.ts:19,292` → 注释/文档串已 stale（无运行影响），**本次不改**。
  - `checker-mutation-cases/criterion-failure-attribution-check.sh:92`、`kernel-sibling-resolution-check.sh:163`
    → mutation fixture 故意保留该路径形态，**合法保留**。
  - `driver-runtime.ts:409/412`、`profile-policy.ts:171` → 注释引用（stale 文档串），**本次不改**。
- **未批量替换任何一条。**

**(f) 自检**

`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac171-criterion-address-retired-goal-store-shim.md`
→ `N/A legacy (no schema marker)`，`1 total, 0 pass, 1 N/A-legacy, 0 fail`，exit 0。

**DoD 补充读数**

- `git ls-files packages/quay/src/goal-store.ts | wc -l` = 0（未重建 shim）。
- `import-graph-check.ts --root .` → `retiredShimsChecked=true retiredShimHits=0`。
- 未新增第二个地址解析检查器（该守卫由在飞的 AC-188 任务承载）。

**ADR-007 暗轴记录**

该轴仍暗,理由:本次改动只重锚 goals/ 判据地址并留执行痕迹（数据面），不改任何代码或模块依赖，L_D/L_G 不因本改动改变。

**未做（如实）**

- 未改 `criterion-failure-attribution-check.ts:19,292` 的 stale 文档串：超出本任务 Touches，且仅为注释，无运行影响；同族清扫归在飞任务。

## Touches

- goals/AC-171-migrate-live-phases-into-store.md
- tasks/gap-ac171-criterion-address-retired-goal-store-shim.md

> 本任务只改 goal 记录数据（criterion 地址），不写代码/测试；判据地址解析的守卫由
> `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen` 承载，故 Touches 里没有测试文件。
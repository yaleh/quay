---
id: gap-ac208-criterion-address-retired-goal-store-shim
title: AC-208 判据地址指向已删 shim（MODULE_NOT_FOUND）——重锚到 core/goal-store.ts 并让 goal gate 复位
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-208
---
## Proposal

**本轮逐字实测（2026-12-04，主检出 `/data/home/yale/work/quay`；这是直接测量，不是 ledger 尾巴）**

```
$ node packages/quay/src/goal-store.ts list
Error: Cannot find module '/data/home/yale/work/quay/packages/quay/src/goal-store.ts'
exit 1

$ node packages/quay/bin/quay.js goal gate AC-208 --root . --json
… "verdict": "fail" … "reason": "acceptance failed (exit 1) — … Cannot find module
'/data/home/yale/work/quay/packages/quay/src/goal-store.ts' …"
```

同一谓词换到实现真正的落点（控制臂：若「业务目标真的缺」而非「仪器坏」，这里不会是 0）：

```
$ node packages/quay/src/core/goal-store.ts list | python3 -c '… sum(… body<40 …)'
n = 0
exit 0
```

负控制（谓词确实能取假，硬规则 4 推论四）：把一份 `goals/` 复制到临时 root，注入一条 body 为空的 `GOAL-998`，同一条谓词读到 `n = 1`：

```
$ TMP=$(mktemp -d); cp -r goals "$TMP/goals"; <write GOAL-998 with empty body>
$ node … packages/quay/src/core/goal-store.ts list --root "$TMP" | … count body<40 …
n = 1
```

⇒ **保证仍在，死的是仪器。** AC-208 要的是「非 superseded/retired 的 GOAL 中 body<40 非空白字符的条数 == 0」——今天在 `core/goal-store.ts` 上读到 0，注入一条空 body 后读到 1。判据只是仍指着 AC-911 之前的那条路径。

**成因（有提交号，不是推测）**：`fb1c1a240`（`refactor(core): delete 10 src-root forwarding shims; repoint all consumers to src/core`，AC-911）删除了 `packages/quay/src/goal-store.ts`，实现下沉到 `packages/quay/src/core/goal-store.ts`。该提交按 import / 测试 spawn 扫了消费方，**没有扫 goal criterion 的命令串**——判据是数据（YAML `criterion:` 块），不是 import，代码里 grep 看不见它。

**为什么上一次的修没顶住**：`gap-goal-store-backfill-legacy-empty-body`（status: done，`goal_ac: AC-208`）确实把 GOAL-005/007/008 的 body 从 `origin` 回填进 store，它今天仍在（n=0 就是它的成果）。但它的验收读的是 **store 的内容**（body 长度），从没读 **判据自己的地址能否解析**。AC-911 之后 store 内容没变、判据地址变了 ⇒ 这条 achieved AC 一旦离开复验域（GOAL-010 已 achieved、无 `long-term: true`），每轮被重跑、每轮记一次 fail，而故障面是 `MODULE_NOT_FOUND`，与「业务目标真的缺」同形（硬规则 3b：仪器坏伪装成被测量物坏）。

**修法（已裁：不重建 shim）**：重建 `packages/quay/src/goal-store.ts` 与 AC-911 方向相反，且 `plugin/scripts/import-graph-check.ts` 的 `retired-shim-file-reappears` fixture 会因此变红 ⇒ 只能改判据地址。首选**同模块最小改址**：`packages/quay/src/goal-store.ts` → `packages/quay/src/core/goal-store.ts`（verb 仍是 `list`、输出形态与 python 谓词逐字不动）；文档化 CLI 等价面 `quay goal list --json` 可作备选。**每条只改地址**：python 谓词、`CAUSE=goal-without-readable-objective` 文案、`echo … >&2; exit 1;` 同行形态、exit 码逐字保留。

**同族（按位置判，硬规则 2；本任务只报不批量改）**：`grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` = 24。这一族的清扫由在飞任务承载（见下），本任务只负责 AC-208 这一条。

<!-- dedup-ref -->
**去重与粒度**：机制级去重，`grep -l '^goal_ac: *AC-208' tasks/*.md` 只命中 done 的 `gap-goal-store-backfill-legacy-empty-body`（本任务正文已写明它为什么没顶住）。相邻在飞任务四条、均 `status: ready`，其 AC 覆盖同一批地址清扫且 Touches 含本任务要改的 goal 文件：`gap-ac171-criterion-address-retired-goal-store-shim`（`goal_ac: AC-171`）、`gap-ac172-criterion-address-retired-goal-store-shim`（`goal_ac: AC-172`）、`gap-ac174-criterion-address-retired-goal-store-shim`（`goal_ac: AC-174`）、`gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`（`goal_ac: AC-188`）。**决定：separate** —— 驱动按 top-level `goal_ac` 判重，AC 级闭环需要一条自己挂 `goal_ac: AC-208` 的任务；若上述任一条已改好 AC-208 的地址，本任务退化为「重跑 gate + 留痕」的验证工作（读数仍须由本次执行产出），不重复清扫那 24 条。`task-granularity-advice.ts --touches goals/AC-208-…md --json` → `peers: []`、`mentions: []`。

## AC

- [x] (a) AC-208 的判据真的通过：`node packages/quay/bin/quay.js goal gate AC-208 --root . --json` 输出 `"verdict": "pass"`（贴完整 JSON 原文）。
- [x] (b) 只改地址、不改语义：`git diff <base>...HEAD -- 'goals/AC-208-*.md'` 的删/增行成对且差异只在命令地址；`grep -c 'packages/quay/src/goal-store\.ts' goals/AC-208-*.md` = 0，`grep -c 'packages/quay/src/core/goal-store\.ts' goals/AC-208-*.md` = 1；`grep -c 'CAUSE=goal-without-readable-objective' goals/AC-208-*.md` = 1、`grep -c '>&2; exit 1;' goals/AC-208-*.md` = 1（谓词与 CAUSE 文案逐字未变）。
- [x] (c) 谓词仍能取假（负控制，枚举到读数）：生产 `goals/` 上 `n = 0`；临时 root 注入一条空 body 的 `GOAL-998` 后同一条谓词读到 `n = 1`。两条读数逐条贴出。**若两条都等于 0，说明谓词被放宽，判红。**
- [x] (d) 失败归因形态未破：`node --no-warnings --experimental-strip-types plugin/scripts/criterion-failure-attribution-check.ts --root .` exit 0（棘轮未上升），且 `grep -n 'CAUSE=goal-without-readable-objective' goals/AC-208-*.md` 命中的那一行**同时**含 ` >&2; exit 1;`（贴该行原文）。
- [x] (e) 同族只报不改：贴 `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` 的读数，并把 `plugin/scripts/` 下的命中逐条分类——`import-graph-check.ts` 的 `RETIRED_SRC_ROOT_SHIMS` 与 fixture 是**合法保留**，`criterion-failure-attribution-check.ts` 的文档串若已 stale 记一条，**不得**批量替换。
- [x] (f) 自检：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac208-criterion-address-retired-goal-store-shim.md` exit 0。

## DoD

- AC-208 在**真实载体**（`goals/`，不是 fixture）上读两次并留痕：改址前 `goal gate AC-208 --json` = fail（`Cannot find module …/packages/quay/src/goal-store.ts`），改址后 = pass；两次 JSON 原文进任务 Notes（硬规则 4 推论三：判据必须读生产载体）。
- 判据没有被削弱：python 谓词、`CAUSE=` 文案、exit 码、`echo … >&2; exit 1;` 同行形态逐字保留，diff 里只有地址变化；⛔ 不得靠给判断加豁免名单求绿。
- 未重建 shim：`git ls-files packages/quay/src/goal-store.ts` 为空、`import-graph-check.ts` 的 `retiredShimHits` 为 0；未新增第二个地址解析检查器（该守卫由在飞的 AC-188 任务承载）。
- 若相邻在飞任务已先落地并改好地址，本任务以其**本次执行**的读数为准复跑 gate 并留痕；不得引用他人记录冒充自己的读数。
- 生产面再评估：合入 develop 后 goal-driver 的下一轮把 AC-208 记为 pass、不再为它立「真缺」任务——这一步只能在本任务落地后观察，不作为执行者的勾选项。

## Touches

- goals/AC-208-存量-goal-的退出条件齐备-非-superseded-retired-的-goal-全部有可读的业务目标.md
- tasks/gap-ac208-criterion-address-retired-goal-store-shim.md

> 本任务只改 goal 记录数据（criterion 地址），不写代码/测试；判据地址解析的守卫由
> `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen` 承载，故 Touches 里没有测试文件。

## Notes

**本次执行的事实基础。** AC-208 的判据地址在本次执行开始时**已经**由提交 `761971b8456e1d24ecdfff9c3fb1ba81d2bdce26`（`goals: 重锚 24 条 goal 记录的 goal-store 地址`，2026-12-04，develop 历史、非本分支产出）改好——本分支从 `develop`（`d86507074`）分出时即含该提交 ⇒ 本任务按 Proposal 的预告退化为「复跑 gate + 留痕」的验证工作，不再重复清扫那 24 条。**下面的读数全部由本次执行产出，没有引用他人记录冒充。**

为满足 DoD「在真实载体上读两次」，本次取 fail 读数的方法：把该提交**之前**的 AC-208 判据正文（`git show 761971b84^:<goal file>`；谓词/CAUSE/exit 逐字相同，只有命令地址是死路径）临时写回**真实 `goals/` 载体** → 跑 gate 取 fail → `git checkout --` 复原。复原校验：`git hash-object` = `f97f8dbdfe0e5aa50ddb08a15d11b380e03b969b`（与实验前同一哈希）、`git status --porcelain -- goals/` 为空。**没有提交任何临时改动。**

### AC (a) — 改后 = pass（真实载体，完整 JSON 原文）

```json
{
  "id": "AC-208",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-06T16:06:32.155Z",
  "dryRun": false,
  "event": {
    "id": "8cd4aa39-3c1d-4ee1-84c7-f8af76f632ed",
    "item_id": "AC-208",
    "pipeline_id": "AC-208",
    "gate": "goal",
    "actor": "goal-cli",
    "verdict": "pass",
    "timestamp": "2026-12-06T16:06:32.155Z",
    "payload": {
      "reason": "acceptance passed (exit 0)",
      "evaluationRoot": "/data/home/yale/work/quay-worktrees/gap-ac208-criterion-address-retired-goal-store-shim",
      "treeSha": "7503b5a8f6d73290774a088dc699eb0c476be230"
    }
  }
}
```

### DoD 前一半 — 改址前 = fail（同一真实载体，完整 JSON 原文）

```json
{
  "id": "AC-208",
  "verdict": "fail",
  "cause": null,
  "reason": "acceptance failed (exit 1) — node:internal/modules/cjs/loader:1568 throw err; ^ Error: Cannot find module '/data/home/yale/work/quay-worktrees/gap-ac208-criterion-address-retired-goal-store-shim/packages/quay/src/goal-store.ts' at Module._resolveFilename (node:internal/modules/cjs/loader:1564:15) at wrapResolveFilename (node:internal/modules/cjs/loader:1118:27) at defaultResolveImplForCJSLoading (node:internal/modules/cjs/loader:1142:10) at resolveForC … [truncated, 1581 chars of stderr omitted]",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-06T16:06:29.121Z",
  "dryRun": false,
  "event": {
    "id": "00c5c652-cf6b-4b48-af63-fcaa5b4d904a",
    "item_id": "AC-208",
    "pipeline_id": "AC-208",
    "gate": "goal",
    "actor": "goal-cli",
    "verdict": "fail",
    "timestamp": "2026-12-06T16:06:29.121Z",
    "payload": {
      "reason": "acceptance failed (exit 1) — node:internal/modules/cjs/loader:1568 throw err; ^ Error: Cannot find module '/data/home/yale/work/quay-worktrees/gap-ac208-criterion-address-retired-goal-store-shim/packages/quay/src/goal-store.ts' at Module._resolveFilename (node:internal/modules/cjs/loader:1564:15) at wrapResolveFilename (node:internal/modules/cjs/loader:1118:27) at defaultResolveImplForCJSLoading (node:internal/modules/cjs/loader:1142:10) at resolveForC … [truncated, 1581 chars of stderr omitted]",
      "evaluationRoot": "/data/home/yale/work/quay-worktrees/gap-ac208-criterion-address-retired-goal-store-shim",
      "treeSha": "7503b5a8f6d73290774a088dc699eb0c476be230"
    }
  }
}
```

⇒ 同一载体、同一命令、只差判据地址：fail(MODULE_NOT_FOUND) → pass。**仪器坏 ≠ 被测量物坏**这一同形在此被分开。

### AC (b) — 只改地址、不改语义

- 本分支 `git diff develop...HEAD -- 'goals/AC-208-*.md'` = **0 行**（地址重锚提交 `761971b84` 先于本分支存在；本任务不再改动 goal）。该提交对 AC-208 的 numstat = `1 1`（删/增各一行），差异只在地址：

```
-  n="$(node --no-warnings --experimental-strip-types packages/quay/src/goal-store.ts list | python3 -c '…逐字相同…')"
+  n="$(node --no-warnings --experimental-strip-types packages/quay/src/core/goal-store.ts list | python3 -c '…逐字相同…')"
```

- `grep -c 'packages/quay/src/goal-store\.ts' goals/AC-208-*.md` = **0**
- `grep -c 'packages/quay/src/core/goal-store\.ts' goals/AC-208-*.md` = **1**
- `grep -c 'CAUSE=goal-without-readable-objective' goals/AC-208-*.md` = **1**
- `grep -c '>&2; exit 1;' goals/AC-208-*.md` = **1**

### AC (c) — 谓词仍能取假（两条读数不等）

- 生产 `goals/`：`n = 0`（exit 0）
- 临时 root `/tmp/ac208-negctl-DeW1vO`（`cp -r goals` 后注入 body 为空的 `GOAL-998`）：同一条谓词 `n = 1`，被计数的 id = `['GOAL-998']`。该 root 共解析 327 条记录、其余 GOAL 未被计入 ⇒ 不是「什么都算」也不是「什么都不算」。
- 两条不相等 ⇒ **谓词没有被放宽**。

### AC (d) — 失败归因形态未破

`node --no-warnings --experimental-strip-types plugin/scripts/criterion-failure-attribution-check.ts --root .` →

```
PASS: criterion failure attribution intact: inDomain=247 bareAcs=0 ≤ baseline 0 (bareLines=0)
EXIT=0
```

命中行原文（`grep -n` 第 9 行，`echo … >&2; exit 1;` 在**同一行**）：

```
9:  test "$n" -eq 0 || { echo "CAUSE=goal-without-readable-objective — 仍在流通（非 superseded/retired）却 body<40 非空白字符的 GOAL 数 n=$n ≠ 0" >&2; exit 1; }
```

### AC (e) — 同族只报不改

- `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` = **0**（Proposal 写此读数时为 24；24 条已由 `761971b84` 全部重锚）。反向读数：`grep -rl 'packages/quay/src/core/goal-store\.ts' goals/ | wc -l` = **19**。
- `plugin/scripts/` 下共 **9 条**命中，逐条按位置分类（硬规则 2；下面引用的是命中所在行，不是关键词出现在正文里就算）：

| # | 位置 | 分类 | 理由 |
|---|---|---|---|
| 1 | `criterion-failure-attribution-check.ts:19` | **STALE，只报不改** | 模块头注释 "now lives in `packages/quay/src/goal-store.ts`"；AC-911 后应为 `core/goal-store.ts` |
| 2 | `criterion-failure-attribution-check.ts:292` | **STALE，只报不改** | `usage` 串末行 "The predicate itself lives in packages/quay/src/goal-store.ts"，`--help` 原样打印；这是新判据的生成模板，漂移会继续扩散 |
| 3 | `import-graph-check.ts:204` | 合法保留 | `RETIRED_SRC_ROOT_SHIMS` 成员，必须点名已删路径才能判其复现 |
| 4 | `import-graph-check.ts:974` | 合法保留 | `retired-shim-file-reappears` fixture 名 |
| 5 | `import-graph-check.ts:977` | 合法保留 | 同一 fixture 的合成主体（故意让它复现） |
| 6 | `driver-runtime.ts:412` | 合法保留（历史叙述） | 引用的是当时**真实出现**的错误串 `Cannot find module '<project>/packages/quay/src/goal-store.ts'`；改写即篡改事故记录 |
| 7 | `profile-policy.ts:171` | **STALE，只报不改** | 注释仍把产品层消费者描述为 `packages/quay/src/goal-store.ts` 的保真性判定器 |
| 8 | `checker-mutation-cases/criterion-failure-attribution-check.sh:92` | 合法保留 | 注释明写 "AC-172's criterion BEFORE its 2026-09-12 rewrite"，是逐字历史样本 |
| 9 | `checker-mutation-cases/kernel-sibling-resolution-check.sh:163` | 合法保留 | fixture 自造的假解析结果，不对应真实文件 |

- **未批量替换**（地址解析守卫由在飞的 `gap-ac188-…` 承载）。STALE 三条（#1/#2/#7）保留给那个守卫或后续清扫。

### AC (f) — 自检

`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac208-criterion-address-retired-goal-store-shim.md` →

```
N/A legacy (no schema marker): tasks/gap-ac208-criterion-address-retired-goal-store-shim.md

1 total, 0 pass, 1 N/A-legacy, 0 fail
EXIT=0
```

### DoD 其余条目

- **未重建 shim**：`git ls-files packages/quay/src/goal-store.ts` 输出为空（count=0）；`import-graph-check.ts --root .` → `retiredShimsChecked=true retiredShimHits=0`，exit 0 PASS。
- **未新增第二个地址解析检查器**：本任务零代码改动（分支 diff 只有任务文件）。
- **未加豁免名单、判据未被削弱**：上述 (b)/(c)/(d) 三组读数即是。
- **生产面再评估**（合入后 goal-driver 下一轮把 AC-208 记为 pass，不再为它立「真缺」任务）：本任务落地后才能观察，按 DoD 明文不作为执行者的勾选项。

### 结构读数（ADR-007 dark axis）

- L_D: import-graph-check files=644 edges=1858 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G: archguard-runner scopes=6 entitySccCount=0 directoryCycleCount=0（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

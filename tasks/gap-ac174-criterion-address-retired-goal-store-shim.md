---
id: gap-ac174-criterion-address-retired-goal-store-shim
title: AC-174 判据地址指向已删 shim（MODULE_NOT_FOUND）——重锚到 `quay goal check` 并清扫 20 条同族
  criterion
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-174
---
## Proposal

**本轮逐字实测（2026-12-04，主检出 /data/home/yale/work/quay；不是 ledger 尾巴）**

```
$ node packages/quay/src/goal-store.ts check
Error: Cannot find module '/data/home/yale/work/quay/packages/quay/src/goal-store.ts'
exit 1
```

同一谓词换到实现真正的落点（控制臂：若「保证本身失守」，这里不会是 true）：

```
$ node packages/quay/src/core/goal-store.ts check
{ "withinCap": true, "hasDirection": true, "activeCount": 1, "cap": 5, "active": ["GOAL-914"] }
exit 0
$ node packages/quay/bin/quay.js goal check      # 文档化 CLI 面，同 JSON，exit 0
```

⇒ **保证仍在，死的是仪器。** AC-174 要的是「`status: active` 的 GOAL 数 ≤ cap，且 `check` 把
`withinCap`（不变式）与 `hasDirection`（有没有方向）分开报」，`core/goal-store.ts` 的
`checkWithinCap()` 正在这么做；判据只是还指着 AC-911 之前的那条路径。

**成因（有提交号，不是推测）**：`fb1c1a240`（2026-10-21，AC-911）
`refactor(core): delete 10 src-root forwarding shims; repoint all consumers to src/core`
删掉了 `packages/quay/src/goal-store.ts`，实现下沉到 `packages/quay/src/core/goal-store.ts`。
该提交按 import / 测试 spawn 扫了消费方，**没有扫 goal criterion 的命令串**——判据是数据，
不是 import。`grep -r` 也看不见它：它只出现在 YAML 的 `criterion:` 块里。

**为什么上一次的修没顶住**：`gap-goal-store-hard-cap-staleness-three-state`
（status: done，`goal_ac: AC-174`）确实实现了 I1′（`withinCap` + cap 写时 fail-closed +
拒绝时枚举当前 active 集合），但它的验收读的是 **store 的行为**，从没读 **判据自己的地址能否解析**。
AC-911 之后 store 行为没变、判据地址变了 ⇒ 这条 achieved AC 一旦离开复验域
（GOAL-001 已 achieved 且无 `long-term: true`），每轮被重跑、每轮记一次 fail，
而故障面是 `MODULE_NOT_FOUND`，与「不变式真的被突破」同形（硬规则 3b 的反面：仪器的坏也伪装成被测量物的坏）。

**同族普查（按位置判，只读每条记录的 `criterion` 文本，硬规则 2）**：
**20 条** goal 记录的 criterion 文本里含 `packages/quay/src/goal-store.ts` —
AC-170 / 171 / 172 / 174 / 175 / 180(retired) / 188 / 191 / 195 / 208 / 217 / 223 /
290 / 291 / 292 / 297 / 301 / 302 / 303 / 359。其中 19 条 `achieved`、1 条 `retired`（AC-180）。
19 条 achieved 全部出复验域 ⇒ 每轮各被重跑一次、各自被误判成「真缺」再立一条新任务
（硬规则 5b：缺陷是成簇的，被报出来的那条通常不是唯一该修的那条）。

**本轮的重锚试算（把路径替换为 `packages/quay/src/core/goal-store.ts` 后在临时副本里逐条实跑，不是推测）**：
- **19 条 pass**：AC-170 / 171 / 172 / 175 / 180 / 188 / 191 / 195 / 208 / 217 / 223 /
  290 / 291 / 292 / 297 / 301 / 302 / 303，以及 AC-174 本身；
- **1 条仍 fail，且 CAUSE 是另一个**：AC-359
  `CAUSE=not-converged -- expected exactly 1 call to computeDispatchExclusion between the
  ready-pool and apply-filters steps … found 0` —— 这是 GOAL-036 的真失败，
  **不在本任务范围**：本任务只重锚它的 `git diff --name-only` pathspec（那条 pathspec 今天指向已删文件，
  等于把 goal store 的改动从「越界改动」集合里静默删掉），失败语义原样保留，原文进 Notes。

**修法（已裁：不重建 shim）**
重建 `packages/quay/src/goal-store.ts` 与 AC-911 的方向相反：`plugin/scripts/import-graph-check.ts`
把它列进 `RETIRED_SRC_ROOT_SHIMS`，并有一条 fixture `retired-shim-file-reappears
(packages/quay/src/goal-store.ts back in git ls-files ⇒ FAIL, named)`。
⇒ 只能改判据的地址。优先改指**文档化 CLI 面** `node packages/quay/bin/quay.js goal <verb>`
（`packages/quay/src/cli/goal.ts:419-422` 的注释逐字写着「drivers 过去 spawn
`<quayCodeRoot>/packages/quay/src/goal-store.ts`，那条路在 installed layout 里不存在，
现在改走 `quay goal gate|check|batch|write`」）；CLI 没有对应旗标的
（例如 AC-172 的 `--expect-absent` 与「不传 `--status` 默认落 draft」），
改指现存的 `packages/quay/src/core/goal-store.ts`。
每条**只改地址**：grep 谓词、`CAUSE=` 文案、exit 码、负控分支逐字保留；改完逐条重跑，读数贴 Notes。

**非目标**：不重建 shim；不新造地址解析检查器（判据地址解析的守卫是
`packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 的扩充，由下面点名的
AC-188 任务承载——两份同判定必漂移）；不改 AC-359 的 `not-converged` 语义；
不动 `packages/quay/src/core/**` 实现。

**去重与粒度**
<!-- dedup-ref -->
- 机制级去重：`grep -l 'goal_ac: *AC-174' tasks/*.md` 只命中 done 的
  `gap-goal-store-hard-cap-staleness-three-state`（本任务正文已写明它为什么没顶住）。
- 相邻的在飞任务：`gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`
  （status: ready，`goal_ac: AC-188`），其 AC(e) 点名 AC-174 在内的一批 criterion 做同样的地址清扫，
  Touches 也含 `goals/AC-174-hard-cap-replaces-singleton.md`。**决定：separate** ——
  AC 级闭环需要一条自己挂 `goal_ac: AC-174` 的任务（driver 下一轮按该字段判重）；
  若那条任务已完成，本任务退化为「重跑 20 条 + 留痕」的验证工作，地址解析守卫的归属仍以那条为准。
- `node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches … --json`：
  `peers: []`、`mentions: []`。

## AC

- [x] (a) AC-174 的判据真的通过：`node packages/quay/bin/quay.js goal gate AC-174 --root . --json` 输出 `"verdict":"pass"`（贴完整 JSON 原文）；且 `node --no-warnings --experimental-strip-types packages/quay/src/core/goal-store.ts check` exit 0、stdout 含 `"withinCap": true`。
- [x] (b) 只改地址，不改语义：`git diff develop...HEAD -- goals/AC-174-hard-cap-replaces-singleton.md` 的删/增行成对且差异只在命令地址（贴 diff）；`grep -c '"withinCap": true'` 与 `CAUSE=` 文案、`echo … >&2; exit 1` 同行形态逐字未变（贴 grep 读数）。
- [x] (c) 同族清扫完备（枚举，不布尔）：对 AC-170/171/172/174/175/180/188/191/195/208/217/223/290/291/292/297/301/302/303/359 二十条逐条打印 `id → criterion 里 packages/quay/src/goal-store.ts 的计数`，二十个计数全为 0；并贴一条全库 `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` = 0。
- [x] (d) 重锚后的逐条读数：对 19 条 achieved AC 逐条 `node packages/quay/bin/quay.js goal gate <id> --root . --json`，打印 `id → verdict`；期望 18 条 pass、AC-359 仍 fail 且 `CAUSE=not-converged … found 0` 原文贴出（非目标，只重锚其 pathspec）。出现第三条 fail 时必须逐条点名并给出成因，不得沉默。
- [x] (e) 没有重建 shim：`git ls-files packages/quay/src/goal-store.ts` 输出为空；`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root . --json` exit 0 且 `retiredShimHits` 为 0（贴 JSON 片段）。
- [x] (f) 自检：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac174-criterion-address-retired-goal-store-shim.md` exit 0。

## DoD

- AC-174 在**真实载体**（`goals/`，不是 fixture）上读两次并留痕：修前 `goal gate AC-174` = fail（`Cannot find module`），修后 = pass，两次 JSON 原文进任务 Notes（硬规则 4 推论三：判据要读生产载体）。
- 20 条同族 criterion 的地址全部解析到**现存**文件或文档化 CLI，逐条 `id → 新地址 → gate 读数` 列出（不是抽查几个）；AC-359 的 `not-converged` 在交付说明里单列，不冒充「地址修好 = 保证修好」。
- 没有任何判据被削弱：谓词、`CAUSE=` 文案、exit 码、负控分支逐字保留，diff 里只有地址变化；⛔ 不得靠给判断加豁免名单求绿。
- 未重建 shim（`git ls-files` 空 + `import-graph-check` 绿），未新增第二个检查器。
- 生产面再评估：合入 develop 后 goal-driver 的下一轮把 AC-174 记为 pass、不再为它立「真缺」任务——这一步只能在本任务落地后观察，不作为执行者的勾选项。

## Touches

- goals/AC-170-goal-id-vocabulary-migration.md
- goals/AC-171-migrate-live-phases-into-store.md
- goals/AC-172-draft-status-real-carrier.md
- goals/AC-174-hard-cap-replaces-singleton.md
- goals/AC-175-staleness-three-state-and-divergence.md
- goals/AC-176-abi-encapsulation.md
- goals/AC-180-active-ac.md
- goals/AC-188-goal-ac-criterion.md
- goals/AC-191-goal-ac-evidence-at.md
- goals/AC-195-store-git-commit-0-store-commit-ts.md
- goals/AC-208-存量-goal-的退出条件齐备-非-superseded-retired-的-goal-全部有可读的业务目标.md
- goals/AC-217-每个活跃-goal-至少有一条-ac-活跃目标无退出条件不可判定达成.md
- goals/AC-223-分诊判出-activate-后-driver-必须执行它-判决零消费等于-分诊-只做了一半-goal-010-退出条件①.md
- goals/AC-229-保真性闸双向可判且接在-真实激活路径-上-vacuous-拒绝激活-faithful-放行-not-evaluated.md
- goals/AC-290-tasks-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-291-live-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-292-board-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-297-git-history-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-301-goal-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-302-doc-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-303-architecture-页面在-zh-下真实切换-导航当前项标签与该页面自己的-title-都相对英文基线发生变化.md
- goals/AC-359-结构护栏-computedispatchexclusion-是-inflight-retryexhausted-的唯一纯.md
- goals/GOAL-001-goal-mechanism-enablement.md
- goals/GOAL-013-判据保真性-criterion-必须能在它-expect-声称的对象上取假-把-achieved-but-vacuous.md
- tasks/gap-ac174-criterion-address-retired-goal-store-shim.md

> 本任务只改 goal 记录数据（criterion 地址），不写代码/测试；判据地址解析的守卫由
> `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen` 的 AC(f) 承载，故 Touches 里没有测试文件。

## Notes

### 修前 / 修后：AC-174 在真实载体（`goals/`）上的两次读数（DoD 第 1 条）

修前（develop 版记录原样放进临时 root `.quay/ac174/before-root/goals/`，同一 runner、同一判据）：

```json
{
  "id": "AC-174",
  "verdict": "fail",
  "cause": null,
  "reason": "acceptance failed (exit 1) — node:internal/modules/cjs/loader:1568 throw err; ^ Error: Cannot find module '<before-root>/packages/quay/src/goal-store.ts' at Module._resolveFilename … [truncated, 903 chars of stderr omitted]",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-04T15:20:18.416Z",
  "dryRun": false,
  "event": { "id": "2ad670e6-323b-4fe1-abe7-1e9999e2b828", "item_id": "AC-174", "pipeline_id": "AC-174",
             "gate": "goal", "actor": "goal-cli", "verdict": "fail", "timestamp": "2026-12-04T15:20:18.416Z",
             "payload": { "evaluationRoot": "<wt>/.quay/ac174/before-root",
                          "treeSha": "6a300db82e947ff9ee37ac973cf431202e0e11d1" } }
}
```

修后（本 worktree root，本轮 2026-12-04T15:52:45.783Z 复验）：

```json
{
  "id": "AC-174",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-04T15:52:45.783Z",
  "dryRun": false,
  "event": { "id": "32647a5c-e025-401b-ba3a-32995b9c7237", "item_id": "AC-174", "pipeline_id": "AC-174",
             "gate": "goal", "actor": "goal-cli", "verdict": "pass", "timestamp": "2026-12-04T15:52:45.783Z",
             "payload": { "reason": "acceptance passed (exit 0)", "evaluationRoot": "<wt>",
                          "treeSha": "6a300db82e947ff9ee37ac973cf431202e0e11d1" } }
}
```

`node --no-warnings --experimental-strip-types packages/quay/src/core/goal-store.ts check` → exit 0：

```json
{ "withinCap": true, "hasDirection": true, "activeCount": 1, "cap": 5, "active": [ "GOAL-914" ] }
```

### 实测与 Proposal 试算的差异（先记下来，别把它当成回归）

Proposal 写「19 条 pass」，那是在**临时副本里逐条实跑 shell 命令**量到的。本轮在**真 store + 能力闸**
下量到，写盘时的真实分布更差：**12 fail**（`MODULE_NOT_FOUND`）、**2 not-evaluated 由能力闸在【执行前】
拒绝**（AC-217 / AC-223，`criterion-capability-unevaluable … uncertifiable-executed-artifact:
packages/quay/src/goal-store.ts`——同一条死地址，只是这次先被另一个仪器拦住）、**6 not-evaluated
（declared exit 3）**、**1 pass**（AC-195）。⇒「19 条 pass」只数了 shell，没数能力闸；判据地址死掉时，
**不止「跑起来才失败」，还有一整类连跑都跑不到的**。

### AC(c) 枚举：20 条逐条计数（全 0）+ 全库计数（本轮复验）

```
AC-170 -> 0    AC-171 -> 0    AC-172 -> 0    AC-174 -> 0    AC-175 -> 0
AC-180 -> 0    AC-188 -> 0    AC-191 -> 0    AC-195 -> 0    AC-208 -> 0
AC-217 -> 0    AC-223 -> 0    AC-290 -> 0    AC-291 -> 0    AC-292 -> 0
AC-297 -> 0    AC-301 -> 0    AC-302 -> 0    AC-303 -> 0    AC-359 -> 0
$ grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l
0
```

### 逐条「id → 新地址 → 读数」（DoD 第 2 条，不是抽查）

读数分两列，因为**两种 root 读的不是同一件事**：`worktree gate` = 在本任务 worktree 里
`quay goal gate <id> --root . --json`（本地 ledger 是空的、也没有活 serve）；
`production criterion` = 把**修好后的判据原文**在**生产 root** `/data/home/yale/work/quay` 下直接跑一遍
（只读，**不写生产 GateEvent**——所以没有污染生产台账）。

| id | 新地址 | worktree gate | production criterion |
|---|---|---|---|
| AC-170 | core/goal-store.ts (`get`) | pass | exit 0 |
| AC-171 | core/goal-store.ts (`list`) | pass | exit 0 |
| AC-172 | core/goal-store.ts (`write --expect-absent`, 临时 root) | pass | exit 0 |
| AC-174 | `quay goal check`（文档化 CLI 面） | pass | exit 0 |
| AC-175 | `quay goal check --staleness` | pass | exit 0 |
| AC-180 | core/goal-store.ts (`list`) | pass | exit 0 |
| AC-188 | core/goal-store.ts (`list`, execFileSync) | pass | exit 0 |
| AC-191 | core/goal-store.ts (`list`, execFileSync) | **fail**（见下「worktree 伪失败」） | exit 0 |
| AC-195 | core/goal-store.ts（同行另 4 个 store 文件的 grep，其中 2 个也是死地址，见「同族残留」②） | pass | exit 0 |
| AC-208 | core/goal-store.ts (`list`) | pass | exit 0 |
| AC-217 | core/goal-store.ts (`list`) | pass（修前被能力闸拒绝） | exit 0 |
| AC-223 | core/goal-store.ts (`list`) | pass（修前被能力闸拒绝） | exit 0 |
| AC-290 | core/goal-store-rotation.ts:155-158（注释） | not-evaluated (declared, exit 3) | exit 0 |
| AC-291 | 同上 | not-evaluated (declared, exit 3) | exit 0 |
| AC-292 | 同上 | not-evaluated (declared, exit 3) | exit 0 |
| AC-297 | 同上 | not-evaluated (declared, exit 3) | exit 0 |
| AC-301 | 同上 | not-evaluated (declared, exit 3) | exit 0 |
| AC-302 | 同上 | not-evaluated (declared, exit 3) | exit 0 |
| AC-303 | 同上 | not-evaluated (declared, exit 3) | exit 0 |
| AC-359 | pathspec → core/goal-store.ts | **fail（真失败）** | **exit 1（真失败）** |

**两类「worktree 里的非 pass」都不判据缺陷，逐条给出成因（AC(d) 要求点名，不许沉默）**：

- **AC-191 的 worktree fail 是 worktree 伪失败**：判据读 `r.evidence.at`，而 `evidence` **不落盘**，
  是 `core/goal-store.ts` 在读取时**从 gitignored 台账 `.quay/gate-events.jsonl` 派生**的
  （`gap-goal-evidence-cache-should-not-enter-git`）。worktree 的台账是空的 ⇒ `evidence.at=none` ⇒
  修前它的 fail 是 `MODULE_NOT_FOUND`、修后变成 `CAUSE=migrated-ac-evidence-not-at`，**两条都不是
  「AC-192/193/194 丢了证据」**：生产台账里这三条各有 447/445/599 条事件，同一份判据在生产 root 下 exit 0
  （本轮复验：`AC-192/193/194 … OK`）。⇒ **地址修好之后，同一条判据在两种 root 下读数不同，
  根因是 root 携带的 gitignored 载体不同**，不是判据变了。⛔ 不要把这个 worktree 读数当成 GOAL-007 的
  真失败去立新任务。
- **AC-290/291/292/297/301/302/303 的 `not-evaluated` 是判据自己声明的第三态**（exit 3，
  `CAUSE=no-derivable-address -- pgrep -f 'quay.ts serve' × cwd=<worktree>`）：这几条要在「cwd =
  活 serve 所在的仓库根」下才可评估，worktree 里没有那个 serve ⇒ 正确地报 NOT-EVALUATED（硬规则 3b），
  ⛔ 不是 fail。生产 root 下这些判据读到活 serve（`nserve=1`），本轮复验 7 条全部 exit 0。

### AC-359：地址修好了，保证还没修好（单列，不冒充）

```
$ bash <fixed AC-359 criterion>   # cwd=/data/home/yale/work/quay
exit=1
CAUSE=not-converged -- expected exactly 1 call to computeDispatchExclusion between the
ready-pool and apply-filters steps (both consumers must read the same computed value), found 0
CAUSE=structural-scan-red -- the scan above printed the specific CAUSE
```

本任务**只**把它的 `git diff --name-only` pathspec 从已删的 `packages/quay/src/goal-store.ts`
改指 `packages/quay/src/core/goal-store.ts`（那条 pathspec 指向死文件时，`git diff` 不报错，
等于把 goal store 的改动从「越界改动」集合里**静默删掉**）；`not-converged` 的语义、文案、exit 码逐字未动。
它属于 GOAL-036 的真缺口，**不在本任务范围**。

### 只改地址的证据（AC(b)）

```
$ git diff develop...HEAD -- goals/AC-174-hard-cap-replaces-singleton.md
-  if ! node packages/quay/src/goal-store.ts check | grep -q '"withinCap": true'; then
+  if ! node packages/quay/bin/quay.js goal check | grep -q '"withinCap": true'; then
    echo "CAUSE=withinCap-not-true — …" >&2; exit 1
（numstat：del=1 add=1）

grep -c '"withinCap": true'   develop=2  HEAD=2
grep -c 'CAUSE='              develop=2  HEAD=2
grep -c 'echo .*>&2; exit 1'  develop=1  HEAD=1
```

全仓 diff：**24 files changed, 26 insertions(+), 26 deletions(-)**——逐行成对，每处只换地址 token。

### 未重建 shim（AC(e)）

```
$ git ls-files packages/quay/src/goal-store.ts      # 输出为空（0 行）
$ node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root . --json
exit 0；片段：{ "retiredShimHits": [], "verdict": { "ok": true, …, "retiredShimsBlocked": false } }
```

### AC(f) 自检

```
$ node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac174-criterion-address-retired-goal-store-shim.md
N/A legacy (no schema marker): tasks/gap-ac174-criterion-address-retired-goal-store-shim.md
1 total, 0 pass, 1 N/A-legacy, 0 fail
exit 0
```

### Touches 为什么会比 Proposal 列的多 4 个文件

AC(c) 要求 `grep -rl 'packages/quay/src/goal-store\.ts' goals/ | wc -l` = **0**——是**全目录**，
不是「那 20 条」。按位置普查（硬规则 2）另外命中 4 个文件，它们的同一 token 在**散文**里
（不参与执行）：`goals/AC-176-abi-encapsulation.md`、`goals/AC-229-…`（expect 块）、
`goals/GOAL-001-…`（背景段）、`goals/GOAL-013-…`（origin/退出条件段）。已按同一条纪律只换地址，
并**通过 task ABI 补进 `## Touches`**（不是手改）。

### 同族残留（本轮**不**改，带实测数字，供下一条任务立案）

1. **`packages/quay/src/gate/acceptance-runner.ts`（同一次 fb1c1a240 删掉的另一个 shim）**：
   8 处 / 8 个文件仍在引用——`AC-179`、`AC-289`、`AC-290`、`AC-291`、`AC-292`、`AC-303`、
   `GOAL-034`（2 处）。实现现存于 `packages/quay/src/core/acceptance-runner.ts`
   （`NOT_RUNNABLE_EXIT_CODES` :101、`verdictFromAcceptance` :121）。
   本条不属于本任务的 token 口径（AC(c) 只数 `goal-store.ts`），且其中 3 个文件不在本任务 Touches 内 ⇒
   留作下一条任务，**不在这里顺手扩大 diff**。
2. **AC-195 的判据自身还有两条死地址**：同一行的
   `packages/quay/src/adr-store.ts` / `packages/quay/src/document-store.ts` 也已被
   fb1c1a240 删除（现存 `core/adr-store.ts` / `core/document-store.ts`）。因为该行带 `2>/dev/null`，
   死路径被**静默丢弃**，读数照样是 0 ⇒ 判据恒绿而覆盖面已经少了两项。这是「地址死掉被静默吞掉」
   的同族实例，本轮只修了 token 内的那一个（改成 core 后计数仍为 0，读数未变）。

### ADR-007 暗轴

该轴仍暗,理由:本任务零代码改动（只改 goal 记录的 criterion 地址文本），L_D/L_G 的结构读数不因本 diff 变化，故不产生新的结构轴读数

## Blocker

**2026-12-04T15:50:26.284Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/6，剩余未勾 6）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

（已续做：6 条 AC 本轮逐条复验通过并勾选，证据见 `## Notes`。）

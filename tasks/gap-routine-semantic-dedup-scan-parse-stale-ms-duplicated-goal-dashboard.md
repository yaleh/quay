---
id: gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard
title: "semantic-dedup-scan: Same number-to-days arm, same
  `/^(\\d+(?:\\.\\d+)?)\\s*(d|h|m)$/i` regex, same multipliers, same null, plus
  copied DEFAULT_GOAL_CAP scalars; serve-dashboard's comm"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Same number-to-days arm, same `/^(\d+(?:\.\d+)?)\s*(d|h|m)$/i` regex, same multipliers, same null, plus copied DEFAULT_GOAL_CAP scalars; serve-dashboard's comment says 'Mirrors goal-store.parseStaleMs' because its AC3 forbids importing goal-store.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797254740574` · ts `2026-12-14T13:25:40.574Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parse-stale-ms-duplicated-goal-dashboard`
- 观测符号：`parseStaleMs`、`parseGoalStaleMs`
- 涉及文件：
- `packages/quay/src/core/goal-store.ts:343`
- `packages/quay/src/serve/view/serve-dashboard.ts:533`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract to a neutral leaf both layers may import

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parse-stale-ms-duplicated-goal-dashboard` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T13:25:40.574Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `parse-stale-ms-duplicated-goal-dashboard`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797254740574`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence
处置结论：**修掉**（不是「已有机制在管」）。复核与落点：

- 复核：`.quay/routine-findings.jsonl:4706` 逐字命中 —— `dupKind=byte-identical-body`、
  `symbols=["parseStaleMs","parseGoalStaleMs"]`、`verdict=real-duplication`。本 worktree 内按位置
  grep 时长文法 `/^(\d+(?:\.\d+)?)\s*(d|h|m)$/i`，修复前只在上述两个源文件各一份（`/dist/`、`/vendor/`
  的打包副本不计），与 finding 一致；无第三份。
- 处置：新增 `packages/quay/src/core/goal-policy.ts` 作为**中立叶子**（只 import `node:fs` /
  `node:path` / `yaml`，不 import goal-store），持有 `DEFAULT_GOAL_CAP` / `DEFAULT_GOAL_STALE_MS` /
  `parseGoalStaleMs` / `readGoalPolicy`。
  - `core/goal-store.ts`：删掉本地常量 + `parseStaleMs` + 整个 config 读体，`readGoalConfig` 保留为
    一行转发（quay-native 的 re-export shim 与 `mcp-server.ts` 仍按该名字 import），
    `createGoalStore` 改用 leaf 的 `DEFAULT_GOAL_STALE_MS`。
  - `serve/view/serve-dashboard.ts`：删掉本地常量 + `parseGoalStaleMs` + `readGoalPolicy` 本体
    （含因此不再使用的 `node:fs` / `node:path` / `yaml` import），改为 import + `export { readGoalPolicy }`
    —— 公开面不变，AC-179 的 AC3（该文件零 `goal-store` import 行）照旧成立。
- 反复发产物：`packages/quay/test/goal-policy.test.mjs` —— ① 时长文法表（`7d`/`12h`/`90m`/小数/裸数字=天，
  不可解析 ⇒ `null` 而非 `0`）；② `dashboardReadGoalPolicy === readGoalPolicy` 的**函数对象同一性**断言
  （就地重新内联一份 reader 会取假）。
- 实跑（本 worktree，退出码为真）：
  - `node --test packages/quay/test/goal-policy.test.mjs` ⇒ `# pass 3 / # fail 0`
  - `node --test packages/quay/test/goal-store.test.mjs packages/quay/test/gap-dashboard-goal-card-provider-backed.test.mjs`
    ⇒ `# pass 113 / # fail 0`（含 AC3 的「serve-dashboard 零 goal-store import」断言）
  - `npx tsc --noEmit -p packages/quay` ⇒ exit 0
  - `scripts/test.sh --for-task <本任务> --allow-thin` ⇒ `tests 195 / pass 195 / fail 0`（新测试在其中执行：
    `✔ parseGoalStaleMs: …`、`✔ ONE implementation: the dashboard re-exports …`）
  - `worker-driver.ts --verify-run` ⇒ `exitCode:0, classification:"green", failures:[]`
  - `registry-bare-filename-scan.ts --check` ⇒ exit 0

ADR-007 暗轴记录（本 worktree 实测，非转抄）：
- L_D import-graph-check: files=688 edges=2086 valueSccs=0 typeSccs=0 reverseEdges=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

### 续记 2026-12-15 — 两次 exited-not-landed 的真因是排队饿死，⛔ 不是实现缺陷；本任务已重新验证通过

前两轮 `step=suite` 被判「挂死」，两轮 `verification-round.jsonl` 读数形状完全一致：
`durationMs=901898 / 901892`、`reason:"watchdog-killed"`、`evaluated:false`、`concurrentSuitesRunning:1`，
且两轮 suite 日志均为 **0 字节**（`wc -c` = 0）。0 字节 = suite **从未启动**：`suite-driver.ts` 的取槽
holder 在 `exec` 之前抢槽，而它的等待循环当时**一字不印**，于是「在别人后面排队」与「真挂死」共用
15 分钟静默看门狗 ⇒ 前者被记成后者。旁证：同窗口兄弟任务的 suite 日志 2.2MB、跨越
22:15:49→22:35:49（`...-write-state-unguarded...`），它持有单飞槽，正是本任务排队的那一段。

处置不落在本任务的代码上：`develop` 侧的 `d33f77cb2`（「queue≠hung」）已给 holder 加上
`__SUITE_SLOT_WAIT__` 心跳 + `__SUITE_SLOT_ACQUIRED__` 标记，并新增 `phase:"queue"|"suite"` 让两种成因
不再共用取值（硬规则 3b）。本轮 merge develop 后重跑，读数如下（⛔ 均为实跑，非转抄）：

- `scripts/test.sh --for-task <本任务> --allow-thin` ⇒ `tests 195 / pass 195 / fail 0`，exit 0（跑了两遍：
  merge develop 前 `596377de` 未到一次，merge 到 `596377de` 后再跑一次，两次均绿）
- `worker-driver.ts --verify-run` ⇒ `exitCode:0, classification:"green", failures:[]`
- `registry-bare-filename-scan.ts --check` ⇒ exit 0（PASS，dead-set 无命中）
- `anti-drift-touches-check.ts --merge-target develop` ⇒ PASS「4 actual file(s), all within declared Touches (5 glob(s))」
- 首次 scoped gate 曾以 exit 3 `PREBUILT_DIST_STALE` 中止（非红）：merge 后源码 mtime 新于 dist，
  按脚本提示重跑 `build-dist.mjs`（quay + quay-native）+ `sync-vendor.sh --sync-dist` 后再跑即绿。

行首 `sha256 e3b0c44298fc…` 是**空文件**的哈希 —— 两轮「byte-identical」因此是「两轮都没写任何输出」，
它结构上不可能取到别的值，⛔ 不是一条能把「基建」与「实现」分开的测量（硬规则 4）。

## Touches
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-policy.ts`
- `packages/quay/src/serve/view/serve-dashboard.ts`
- `packages/quay/test/goal-policy.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard.md`

## Needs-Human

> **2026-12-15 更正 —— 本条的前提是假的，故其结论（不再重派）不再成立。** 原文把
> `sha256 e3b0c44298fc…` 当作「两轮不可区分」，而它是**空文件**哈希：两轮都没写任何输出，
> 恰好是「suite 取槽前就被看门狗杀掉」的形状。`develop` 的 `d33f77cb2` 已让排队期可读
> （`phase:"queue"`），本轮 merge 后重跑 scoped gate 与 `--verify-run` 均绿，AC/DoD 2/2。
> 以下原文保留作档案，⛔ 不再作为停派依据。

**执行 2026-12-14T14:29:54.092Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed 失败无法归因（基建/契约疑似，非实现缺陷）——停止重派，⛔ 不再拿新会话撞同一堵墙：suite log content is byte-identical to a prior unattributable round for this task (sha256 e3b0c44298fc…) — a retry provably cannot change the result
- 失败步/判词：step=suite: suite hung: silence watchdog killed the suite (no output ≥ silence timeout)
- run_id：wk-prod-anchor
- session_id：b9e46c76-a321-400f-97c5-66e8183a5773
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard~wk-prod-anchor~1797257651765-1f2d55.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard-wk-prod-anchor.log

## Blocker

**2026-12-14T20:26:20.651Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/instrument-decay-check.ts plugin/test/instrument-decay-check.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded ebd158866fae7df16d9aaad4b7dfa086f7aa5da2 observed 2f3d49696b713281653596038fd129322749fd86. The pre-landing checks verified 7069442cd5e4fbd653e52029f69a48ea35b2016c on base ebd158866fae7df16d9aaad4b7dfa086f7aa5da2; develop is now 2f3d49696b713281653596038fd129322749fd86. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate 7069442cd5e4fbd653e52029f69a48ea35b2016c was verified on base ebd158866fae7df16d9aaad4b7dfa086f7aa5da2; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor

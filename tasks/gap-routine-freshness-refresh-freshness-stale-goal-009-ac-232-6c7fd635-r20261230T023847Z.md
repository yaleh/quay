---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-232-6c7fd635-r20261230T023847Z
title: "freshness-refresh: AC-232's newest evidence is 2026-12-23T15:52:59Z
  (carrier line 559), margin 17 against a 0.0936 fraction, and it shares
  coldstart-face's single run with AC-203/2"
status: ready
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
---
## Finding
AC-232's newest evidence is 2026-12-23T15:52:59Z (carrier line 559), margin 17 against a 0.0936 fraction, and it shares coldstart-face's single run with AC-203/207.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798598327959` · ts `2026-12-30T02:38:47.959Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-232`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `.quay/productization-verification.jsonl:559`
- `.quay/goal-freshness-margin.json`
- `plugin/freshness-producers.json`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face from this host with a target-recognized --driving-profiles

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-232` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T02:38:47.959Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-232`（routine `freshness-refresh`，runId `freshness-refresh-1798598327959`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-232-6c7fd635-r20261230T023847Z.md`

## Evidence

**处置 = 修掉：AC-232 的载体证据已在 `2026-12-30T02:57:18Z` 由派发链执行的 coldstart-face 运行真跑刷新。**
本 worker 复核该读数（判据本体 + 负控制 + 运行落痕），并给出 AC2 的另一半「机制在管、失败在哪一步」（④），
外加本轮修掉的那一处 2 轮误读（⑤，落在 `## Touches` 内的 `plugin/freshness-producers.json`）。⛔ 不以「已注意到」结案。

### ① 处置前后读数（同一实现、同一判据）

| 量 | 立案时 | 处置后（本轮实测） |
|---|---|---|
| AC-232 最新载体记录 | `.quay/productization-verification.jsonl:559`，`ts=2026-12-23T15:52:59Z`，`build_sha=25890cf8e968b7beacefa58300fab981321c55db`，`project_root=/home/yale/quay-verify-coldstart-25890cf8-root` | `:573`，`ts=2026-12-30T02:57:18Z`，`build_sha=51708276039d5c9873cf9e2558ef43166e57142a`，`project_root=/home/yale/quay-verify-coldstart-51708276-root`，`goal_write_ok=true`、`goal_read_back_ok=true`、`goal_records=2` |
| `d`（交付面内容距离，`K=200`） | **187**（本轮对立案时那条 `build_sha` 复算；立案正文写「margin 17」⇔ 当时 d=183，此后 develop 前移 4 个交付面**内容**提交） | **3** |
| `margin = K − d` | 13（立案时点 17） | **197** |
| 比 `2026-12-30T02:57:18Z` 更新的 AC-232 记录数 | — | **0**（`:573` 即最新；全部 48 条 AC-232 记录里 `ts` 的最大值就是它） |

判据本体（`goals/AC-214-交付证据必须新鲜-…md` 的 `criterion:`，`yaml.parseAllDocuments` 取出后 `bash` 执行；cwd = **本任务 worktree**，
载体是该 worktree 内从主检出复制的只读副本 `.quay/productization-verification.jsonl`）本轮逐字输出：

```
freshness GOAL-009-AC-201: 3/200 (margin 197)
freshness GOAL-009-AC-232: 3/200 (margin 197)
freshness GOAL-009-AC-205: 3/200 (margin 197)
freshness GOAL-009-AC-207: 3/200 (margin 197)
freshness GOAL-009-AC-203: 3/200 (margin 197)
freshness GOAL-009-AC-238: 68/200 (margin 132)
freshness GOAL-009-AC-239: 68/200 (margin 132)
EXIT=0
```

同一读数的原始形状（`plugin/freshness-producers.json` 的 `delivery_face.command` + `--from <sha> --json`）：

```json
{"state":"computed","distance":3,"contentCommits":3,"contentMerges":0,"bookkeepingMerges":1,
 "tip":"c51a34fac745084c61b521d76c98cd3a79abae29",
 "reason":"3 = 3 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent content
  (1 merge(s) proved content-free: tree identical to the parents' clean auto-merge) over 51708276039d5c98…..develop"}
```

主体自己的判据（`goals/AC-232-…md` 的 `criterion:`）在本 worktree 也 **exit 0**。⚠️ 但那条判据只断言「存在一条
`host≠本机` ∧ `project_root∉本仓` ∧ 三字段合格的记录」，**不读新鲜度** ⇒ 它一旦转绿就永久绿，恰恰是 AC-214 存在的理由
（不要再把 AC-232 的绿读成「刚刚跑过」）。

⚠️ AC-238/239 属 upgrade-face，不是本条 producer 的 subject，其 68/200 不是本轮产物、也没被本轮刷新。

### ② 负控制（硬规则 4：判据能取假，⛔ 不是恒绿）

- 同一谓词对**立案时那条** `build_sha` 干跑 ⇒ `{"state":"computed","distance":187,"contentCommits":183,"contentMerges":4,"bookkeepingMerges":100}`、`rc=0`
  —— ⛔ 不是 0 ⇒ 「3/200」是这次运行的真实读数，不是谓词恒绿。
- 对不存在的 sha（40 个 0）干跑 ⇒ `{"state":"not-evaluated","distance":null,…}`、`rc=3`
  —— 「没查成」与「合格」不同形（硬规则 3b：`state` 三态，`distance` 缺失时是 `null` 而非 0）。

### ③ 真跑的落痕（同一 run，逐字可核）

- 远端 stdout（主检出只读）：`.quay/verify-coldstart-remote-B-51708276.log`
  `:41` `goal_write_ok=1 goal_read_back_ok=1 goal_records=2 evaluated=1 host=orangevps project_root=/home/yale/quay-verify-coldstart-51708276-root`；
  `:42` `ac232 record written → /home/yale/quay-verify-coldstart-evidence-51708276.jsonl`；`:149` `VERIFY-RC 0`；`:151` `EVIDENCE-LINES 10`。
- 载体在该 run 新增 10 行 `ts=2026-12-30T02:57:18Z`；`grep '"ts":"2026-12-30' … | sort -u` ⇒ **只有一个 ts**（11 行）
  ⇒ 2026-12-30 只跑过**一次**产出者，AC-232 的刷新就来自这一次。
- **本 finding 要求的 `--driving-profiles` 条件成立**：同轮 `:66-69` `TARGET_PROFILES_STATUS=configured` /
  `TARGET_PROFILES_LAUNCHER=claude-fjdac` / `TARGET_PROFILES_MODEL=deepseek-v4-pro-anthropic` / `TARGET_PROFILES_AUTH=token`
  （载体同轮 AC88 行同形：`target_profiles_status=configured`）⇒ 推送的就是**目标主机网关认得的那一份**。
- ⚠️ 读法：同轮 AC88 行 `ok=false` / `coldstart(3) live=no` 在历次运行里同形（隔离副本里没有活的三层循环），是数据不是缺陷 ——
  要读的是 `ac232 record written` 与载体新增行。

### ④ AC2 的另一半：机制在管，失败在哪一步

**在管的三层逐层点名（都不是失败点）**：① 登记面 `plugin/freshness-producers.json` 的
`coldstart-face.subjects` **含** `GOAL-009-AC-232`；② 覆盖判据 `freshness-producer-coverage-check.ts` ⇒
`PASS — consistent — 7 observed subject(s), 7 registered`；③ 判据本体 exit 0；④ 产出者可执行且本轮**真的跑成了**
（`remedy_availability=executable`，`02:57:18Z` 落账）。

**失败点不在机制，在「时间」这一层**：本 `concept_key` 在 `.quay/routine-findings.jsonl` 里**已立案 10 次**
（2026-09-25、11-01、12-06×2、12-11、12-14、12-17、12-23、12-30 …），margin 轨迹
`20 → 13 → 16 → −2 → −3 → 105 → 82 → 43 → 18 → 17`：每次重跑把 margin 推回 ≈197，随后随 develop 前移单调下降。
⇒ **两次重跑之间没有任何东西在阈值前主动跑 coldstart-face**；刷新只发生在「例程立案 → 派发链真跑产出者」之后，
而例程本身是 FILE-ONLY（本轮 `scan-round` notes 结尾逐字 `No producer was executed; read-only throughout.`），它只能立案。
这条链**每次都成立**（10/10 都在随后一轮内被重跑），代价是每次一次 ~20 分钟跨机运行 + 一个 worker 会话。
⇒ 「阈值前的自动触发」属 manager 层锚的选型，⛔ 不在本任务 `## Touches` 内，本轮**只记为观察项**（发生率 10，见上）。

### ⑤ 本轮修掉的那一处「误读」（登记面，在 `## Touches` 内）

同一轮 `scan-round`（`.quay/routine-findings.jsonl:5595`）与上一轮 `:5545` 都写了同一句误读：
`Partial-run signature: the 2026-12-28 run refreshed AC-201 … but left AC-203/207/232`。**复核后它是错的**：
2026-12-28T16:48:21Z 那次是 **upgrade-face** 运行（`.quay/verify-upgrade-remote-B-98710d3f.log:119`
`E2E_CLOSURE_NOTE=--ac207-e2e 未传入 —— 本次运行未尝试 e2e`、`:103` `AC238_EVALUATED=1`），按设计**不写** AC-203/207/232；
它写下的那条 AC-201 来自**共享收尾**的 `append_ac201_record`（`plugin/scripts/verify-deliver-coldstart.sh:922` 定义），
该调用在 `:9002` **无条件**执行、位置在两个副面分派链（`:8707`–`:8772`）之外 ⇒ `--verify-upgrade` 同样追加 AC-201。

⇒ 结论：**AC-201 新鲜 ⛔ 不等于 coldstart-face 跑过**。判这一点的直接量是 AC-203/207/232 —— 三者各自的写入步骤
在本脚本里都只有**一个**调用点，且都落在非 upgrade / 非 marketplace 的 `else` 分支内
（`step5_dual_carrier` `:8758`、`step_ac232_goal_carrier_write` `:8761`、`step5_e2e` `:8768`）。

⇒ 修法：在 `plugin/freshness-producers.json` 的 `coldstart-face` 条目上新增 `_ac201_written_by_both_faces` 一行注记
（沿用该文件既有的 `_same_run_as` / `_ac239_refresh_shape` 读者注记惯例），把「谁写 AC-201」钉成登记面事实 —— 探针读的正是这个文件。
**发生次数 2 轮**（`:5545`、`:5595`），满足硬规则 12「先给发生率」；改动后 `JSON.parse` 通过、覆盖判据仍 `PASS`、scoped 门仍绿。

### ⑥ DoD#2（探针只立案不执行）

- 产出者由**派发链的 worker 会话**执行：`.quay/worker-round.jsonl` `2026-12-30T02:52:56Z` 的 `in_flight_task_starts` 里
  `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-…-r20261230T023847Z` 起于 `02:51:10.678Z`，
  而这次运行 `02:57:18Z` 落账 ⇒ 同轮**兄弟任务**的执行体跑了那 20 分钟（finding 的 `suggestedAction` 明写这一 run
  「covers」同轮多条主体，故本 worker 只**复核**）。
- 本 worker ⛔ 没有再跑一次产出者：`:573` 已是该 run 的产物，重跑只会产出同一读数的第二份副本，并再占 B/C 两台资源闸。

### ⑦ 复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

- 同 `concept_key` 历史共 **10** 条；处置后**零新增**（无 `2026-12-30T02:57:18Z` 之后的同 key finding）。
- 覆盖整个 120m 观测间隔的整窗读数要等**下一次**扫描轮（现无该轮记录）⇒ 本轮不为此编读数。

### ⑧ 收尾 gate 的读数（本 worktree，逐字）

- `worker-driver.ts --verify-run`（两次：合并 `author` 前后各一次）⇒ 均
  `{"exitCode":0,"classification":"green","mustFix":[],"baselineRed":[],"globalSurface":[],"baselineAvailable":true}`、
  `wallMs=51090` / `wallMs=45080`（argv 即 `bash <本 worktree>/scripts/test.sh --for-task <本任务> --allow-thin`）。
- `scripts/test.sh --for-task <本任务> --allow-thin` ⇒ **exit 0**：`selector selected 0 test files (thin allowed); nothing to run, full suite still runs at fan-in`；
  静态检查全 PASS —— `import-graph` `valueSccs=0 typeSccs=0 reverseEdges=0`、`sh-census` `duplicateCopies=0 symlinkedCopies=61`
  （`embeddedInterpreterLines=6907 ≤ 6907`）、`tmp-root-telemetry leaked=0 evaluated=true`。
- `registry-bare-filename-scan.ts --check --root <本 worktree>` ⇒ **exit 0**：`PASS: … none in dead set (after=15)`。
- `anti-drift-touches-check.ts --task <本任务> --worktree <本 worktree> --merge-target develop` ⇒ **exit 0**：
  提交后读数 `1 actual file(s)`（`plugin/freshness-producers.json`），`all within declared Touches`；提交前为 `0 actual file(s)`
  （该检查读的是**已提交**的 delta，硬规则 4b：未提交的改动不在它的读数里）。
- fan-in 的 ac-precheck 本人预先跑过（同一脚本同一 argv）⇒ `fan-in-ac-completion-gate.ts --task <本任务> --worktree <本 worktree> --json`
  ⇒ `{"ok":true,"status":"pass","total":4,"checked":4,"unchecked":0,"message":"AC 全勾（4/4）——可翻 done"}`。

### ⑨ 勾选是怎么到达 worktree 的（branch-aware 的实证，⛔ 无手改）

- AC/DoD 的 4 个 `- [x]` 全部由 **Provider ABI** 写入（`task_check` → `task_write`），落成提交 `a164c980d`
  （`tasks: … task_write by cli:2752887`）。该提交由 store 的 branch-aware 规则落在**写面分支**（`author`），
  且 `commitTaskWrite` 对 `task_write`+`self-only` 明确 **不** ff 到 develop（`packages/quay-native/src/store.ts:1836-1841`：
  「the task's own fan-in carries it to develop with the worktree branch」）。
- 而 fan-in 的 ac-precheck 读的是 **worktree 内**的 `tasks/<id>.md`（`fan-in-ac-completion-gate.ts:110`），不是 develop。
  ⇒ 本 worker 在本 worktree 里 `git merge --no-edit author` 把上面那条 ABI 提交带进任务分支（`7adf759e6`），
  **⛔ 没有任何一处手写 `- [x]`**；此后 `git show HEAD:tasks/<id>.md` 的勾选与 ABI 写入逐字相同，`fan-in-ac-completion-gate` 读 4/4。

### ADR-007（暗轴）

- L_D import-graph: files=847 edges=2822 valueEdges=2572 typeEdges=250 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true
- L_G：该轴仍暗,理由:本任务只改一行登记面 JSON 注记 + 任务体，不改包依赖方向或模块结构（无新增 import 边、无新抽象、无新脚本），且本轮未运行 archguard 仪器 —— ⛔ 不把「没跑」写成 cycles=0。

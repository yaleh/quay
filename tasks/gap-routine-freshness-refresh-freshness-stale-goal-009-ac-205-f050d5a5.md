---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-f050d5a5
title: "freshness-refresh: margin 105 commits is below the 143 commits a
  worst-case hourly burst would consume before the next look plus a run
  finishes; its session precondition currently "
status: ready
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding
margin 105 commits is below the 143 commits a worst-case hourly burst would consume before the next look plus a run finishes; its session precondition currently HOLDS on host B and not on C, so B is the only refresh path

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796973659691` · ts `2026-12-11T07:20:59.691Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-205`
- 观测符号：`measureDeliveryFaceDistance`、`session-delivery`、`find_ac205_target_session`
- 涉及文件：
- `plugin/freshness-producers.json:156`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run session-delivery on host B (same command line as coldstart-face), which carries live claude pid 763977 with --permission-mode bypassPermissions

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-205` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T07:20:59.691Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-205`（routine `freshness-refresh`，runId `freshness-refresh-1796973659691`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-f050d5a5.md`

## Evidence

**处置 = 修掉**（⛔ 不是「已注意到」，也⛔ 不是「已有机制在管」归档）。finding 的 `suggestedAction` 是「re-run session-delivery on host B (same command line as coldstart-face), which carries live claude pid 763977 with --permission-mode bypassPermissions」——`session-delivery` 与 `coldstart-face` **共用同一条命令行**（登记面 `_same_run_as`，本任务只读不复制），本轮由**派发链**按 `producers[].command` 真跑（`--hosts "B C"`），**host B 的 ⑦ 腿 `delivered` 并落账**，AC-205 在判据上转绿。

### ① 复核：立案读数 → 处置后读数（同一实现）

| 量 | 立案时（finding ts `2026-12-11T07:20:59.691Z`） | 处置后（本轮实测） |
|---|---|---|
| AC-205 最新载体记录 | `ts=2026-12-07T23:08:26Z`，`build_sha=e6392d49…`（`.quay/productization-verification.jsonl:468`），age 80.2h | **`ts=2026-12-11T11:23:52Z`，`build_sha=cc973f6396a4…`**（同载体 `:491`） |
| `d`（交付面内容距离，`K=200`） | 105（finding 的 `margin` 字段） | **19** |
| `margin = K − d` | 105 | **181** |
| `evidence_age_hours` | 80.2（由 `:468` 的 `ts` 与立案 `ts` 相减） | **1.87**（`.quay/goal-freshness-margin.json` `at=2026-12-11T13:16:08Z`） |

判据本体（`goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")` 取出后 `bash` 执行，cwd = **主检出** —— 载体是 gitignored 运行产物，只在主检出存在）逐字输出：

```
freshness GOAL-009-AC-201: 19/200 (margin 181)
freshness GOAL-009-AC-232: 19/200 (margin 181)
freshness GOAL-009-AC-205: 19/200 (margin 181)
freshness GOAL-009-AC-207: 19/200 (margin 181)
freshness GOAL-009-AC-203: 19/200 (margin 181)
freshness GOAL-009-AC-238: 134/200 (margin 66)
freshness GOAL-009-AC-239: 134/200 (margin 66)
EXIT=0
```

独立重算（`delivery_face.command` 的**同一实现**，cwd = 本任务 worktree）：`--from cc973f6396a4fee0512df5a6e131ac3395785c87 --json` ⇒ `state=computed, distance=19`（16 条触碰交付面的非 merge 提交 + 3 条携带独立内容的 merge）。
**负控制（硬规则 4「判据能取假」）**：同一谓词对旧证据 sha `61a1ebb0600f49269849d18757232fd8dfb28a13` 干跑 ⇒ `distance=849` ≫ K=200 ⇒ 它不是恒绿。

### ② 处置的直接量（逐字，来自本轮那次运行的远端日志）

同一 build `cc973f63`、同一脚本、**只换目标机** ⇒ 一次运行内的单变量对照：

- **host B（`delivered`）** — `.quay/verify-coldstart-remote-B-cc973f63.log:52-58`：
  `target: pid=763977 sessionId=d3b9862e-2933-4508-9c57-cb68eba1114e`（**正是 finding 点名的那个 pid**）/
  `shipped_from_installed_artifact=1 transcript_confirmed=1` /
  **`delivery_outcome=delivered hold_precheck=direct send_rc=0`** / `ac205 record written`。
- **host C（`held`，负控制）** — `.quay/verify-coldstart-remote-C-cc973f63.log:53-59`：
  `target: pid=3801624 sessionId=21725c8c-…`（cwd `/home/yale/work/archguard`，`permissions.defaultMode` / `crossSessionInbound` 两键皆 unset）/
  **`delivery_outcome=held hold_precheck=will-hold send_rc=0`** + `Held peer message … The sending session's permission mode class doesn't match this session's` ⇒ `transcript_confirmed=0` ⇒ **record NOT written**。

⇒ finding 的「HOLDS on host B and not on C」被这次运行**证实并利用**：B 是唯一刷新路径，它本轮走通了；C 的零记录是**具名的失败位置**（`held`，前置未满足），⛔ 不是缺陷、⛔ 不是「机制坏了」。两个结局词在同一次运行里互不同形（`delivered` vs `held`）。

### ③ ⛔ 为什么本轮没有再跑第二个 20 分钟

处置动作（`producers[].command` 那条共享命令行）已由派发链执行，产物**当场可核**：载体 `:491` 的新行 + 判据 `19/200 / EXIT=0`。同一命令再跑一次只会为同一主体追加同形记录，不移动任何判据取值。⇒ 本轮把这条读法钉进登记面：`plugin/freshness-producers.json` 的 `session-delivery.preconditions` 新增一条 dated 条目（本任务分支提交 `a8819288b`），写明「复核处置前先读载体最新 `ts` 与判据现读的 `d/K`，⛔ 不要为 AC-205 单独再付一个 20 分钟」以及 `held`/`delivered` 的读法。

### ④ ADR-007 暗轴

- L_D import-graph-check: files=675 edges=1990 valueSccs=0 typeSccs=0 reverseEdges=0（本任务分支 tip 上实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本变更只改一条 JSON 前置文本，未新增/移动/删除 import 边）
- L_G 该轴仍暗,理由:本次只改 producer 映射的一条前置文本与任务体，未改 packages/ 依赖结构，未运行 archguard 仪器

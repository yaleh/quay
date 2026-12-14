---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-232
title: "freshness-refresh: Newest carrier record is 2026-12-11T12:00:41Z (age
  60.31h, d=118 of K=200); 82 commits of margin (41%) is less than the ~126
  commits a 54/h burst consumes before"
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
Newest carrier record is 2026-12-11T12:00:41Z (age 60.31h, d=118 of K=200); 82 commits of margin (41%) is less than the ~126 commits a 54/h burst consumes before a run started now completes.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797207923149` · ts `2026-12-14T00:25:23.149Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-232`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face on host B (yale@orangevps.wan.hwang.men) with --hosts "B C" and host B's own ~/quay-driving-profiles.yml; folded into the same run as AC-203/AC-207.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-232` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T00:25:23.149Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-232`（routine `freshness-refresh`，runId `freshness-refresh-1797207923149`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-232.md`

## Evidence

**处置 = 修掉（⛔ 不是「已注意到」，也⛔ 不是「已有机制在管」归档）。** finding 的 `suggestedAction` 本身就写明
「the same run also refreshes AC-201/207/232」——同一轮派发链（AC-203 的 worker 会话）已于
`2026-12-14T02:20Z–02:57Z` 按登记面 `producers[].command` 真跑 `coldstart-face`，**AC-232 与 AC-203/207/201
在同一份 `subjects` 里被同一次运行刷新**。本轮（复核）独立重算确认该主体已离开 stale 态，并逐条复跑判据。

### ① 复核：立案读数 → 本轮读数（同一实现，⛔ 不采信上一轮）

| 量 | 立案时（finding `2026-12-14T00:25:23Z`） | 本轮复核（快照 `2026-12-14T03:41:38Z`） |
|---|---|---|
| AC-232 最新载体记录 | `ts=2026-12-11T12:00:41Z`，`build_sha=cc973f6396a4…` | **`ts=2026-12-14T02:40:06Z`（host C）+ `02:25:34Z`（host B），`build_sha=dbf0892cf4bb…`** |
| `d`（交付面内容距离，`K=200`） | 118 | **4** |
| `margin = K − d` | 82 | **196** |
| `evidence_age_hours` | 60.31 | **1.02** |

载体新增两行（`.quay/productization-verification.jsonl` 现 526 行）逐字要点：`:512` host `orangevps`
`ts=2026-12-14T02:25:34Z`、`:522` host `instance-20221019-1509` `ts=2026-12-14T02:40:06Z`，两条均
`ac=GOAL-009-AC-232` ∧ `goal_write_ok=true` ∧ `goal_read_back_ok=true` ∧ `goal_records=2` ∧
`build_sha=dbf0892cf4bbea647e8fe893635949f283a50e47`。

独立重算（`plugin/freshness-producers.json` 的 `delivery_face.command` = **同一实现**，cwd = 主检出）：

```
node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
  --delivery-face-distance --from dbf0892cf4bbea647e8fe893635949f283a50e47 --json
→ {"state":"computed","distance":4,"contentCommits":4,"contentMerges":0,"bookkeepingMerges":6,
   "tip":"f79304bf343c01963a3ab0b69050e200ed98ae02", …}
```

**负控制（硬规则 4：判据能取假）**：同一谓词对 finding 点名的旧证据 sha
`cc973f6396a4fee0512df5a6e131ac3395785c87` 干跑 ⇒ `distance=141`（`contentCommits=131` +
`contentMerges=10`，127 条记账 merge 被丢弃）。两次读数不同且都非 0 ⇒ 该判据不是恒绿。

### ② 判据实跑（逐字输出）

- **AC-232 本体判据**（`goals/AC-232-….md` 的 `criterion:` 折叠块经 `YAML.parseAllDocuments()[0].get("criterion")`
  取出后 `bash` 执行，cwd = **主检出** —— 载体是 gitignored 运行产物，只在主检出存在）：**exit 0**。判定的是
  「存在 host ≠ 本机（`VM-16-5-ubuntu`）∧ `project_root` 不在本仓 ∧ 三字段全真」的记录，命中上面两条新记录。
- **AC-214 新鲜度判据**（就是产出本 finding 的那条机制，本轮复核读数快照 `2026-12-14T03:41:38Z`）：

```
freshness GOAL-009-AC-201: 4/200 (margin 196)
freshness GOAL-009-AC-232: 4/200 (margin 196)
freshness GOAL-009-AC-205: 4/200 (margin 196)
freshness GOAL-009-AC-207: 4/200 (margin 196)
freshness GOAL-009-AC-203: 4/200 (margin 196)
freshness GOAL-009-AC-238: 82/200 (margin 118)
freshness GOAL-009-AC-239: 82/200 (margin 118)
EXIT=0
```

- **完整性（不是新鲜度）**：`freshness-producer-coverage-check.ts --json` ⇒ `evaluated=true ok=true`，
  `observedSubjects = registeredSubjects = marginSubjects = 7/7/7`，`findings: []` —— 没有 missing-producer 洞。

### ③ 复发窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

`.quay/routine-findings.jsonl` 中同 `concept_key` 的记录数 = **2**（`2026-12-11T07:20:59Z` 与
`2026-12-14T00:25:23Z` 两次 finding）；**处置时刻 `2026-12-14T02:40:06Z` 之后的新 finding = 0 条**；处置后
该例程跑过一轮 `scan-round` `ts=2026-12-14T02:47:10.509Z` ⇒ `findings: 0`（其 notes 的
`min_margin_commits: 62`、`worst_bucket_commits_per_hour: 12`、`producer_reachability_probe_rc: 0`）。
⚠️ 覆盖到下一次完整扫描的整窗读数要等下几轮；本任务⛔ 不为此编一个假读数。

### ④ 失败点 / 复发成因（观察，⛔ 不是「已结案」）

产出者在**本机没有低频自动锚**：`crontab -l` 无 `develop-deliver-tgz` / `coldstart` 条目；
`systemctl --user list-timers --all` 无匹配 timer；`~/.config/systemd/user/` 无引用 `develop-deliver-tgz` 的 unit。
⇒ 该产出者只在【被派发链执行】时跑，证据必然在两次派发之间老化，同一主体约每两天复发（与 AC-203 证据 ⑤
同一结论，本轮独立复核）。锚的选型属 **manager 层**，不在本任务 `## Touches` 内，本轮⛔ 不新增锚。

附带观察（⛔ 不是本任务要改的东西）：本次立案的算术用了 worst-hour `R=54/h`（⇒ 需 ~126 提交），而同日
后续 `scan-round 02:47:10Z` 实测 worst bucket 为 `12/h`、7 天均值 `1.79/h` ⇒ 单小时突发会让 finding 偏早触发。
这是 `plugin/probes/freshness-refresh.md` 明确「use the WORST」的规格选择，探针文件不在本任务 Touches，
本轮只登记读数、⛔ 不改阈值口径。

### ⑤ ADR-007 暗轴

- L_D import-graph-check: files=686 edges=2078 valueEdges=1909 typeEdges=169 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务分支 tip `f79304bf3` 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本变更只写任务体证据，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本任务只写任务体证据、未改 packages/ 依赖结构，未运行 archguard 仪器
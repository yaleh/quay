---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635
title: "freshness-refresh: Newest carrier record is 2026-12-11T12:00:41Z (age
  60.31h, d=118 of K=200); its 82-commit margin is below the ~126 commits the
  worst observed hour (54/h) can con"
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
Newest carrier record is 2026-12-11T12:00:41Z (age 60.31h, d=118 of K=200); its 82-commit margin is below the ~126 commits the worst observed hour (54/h) can consume over the run-plus-interval window.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797207923149` · ts `2026-12-14T00:25:23.149Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-207`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:141`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face on host B (yale@orangevps.wan.hwang.men) with --hosts "B C" and host B's own ~/quay-driving-profiles.yml; this subject is produced by the same run as AC-203/AC-232.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-207` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T00:25:23.149Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1797207923149`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635.md`

## Evidence

**处置 = 修掉（该 subject 的载体证据已被同一次产出者运行刷新，⛔ 不是「已注意到」，也⛔ 不是「已有机制在管」归档）。**
finding 的 `suggestedAction` 逐字为「Re-run coldstart-face on host B (yale@orangevps.wan.hwang.men) with
`--hosts "B C"` and host B's own `~/quay-driving-profiles.yml`; this subject is produced by the same run as
AC-203/AC-232.」——该 run 由**派发链**（同轮 sibling 任务
`gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203` 的 worker 会话，按登记面
`plugin/freshness-producers.json` → `producers[0].command` 逐字执行）真跑；AC-207 与 AC-201/AC-203/AC-232
是**同一次运行**的四个 subject（登记面 `producers[].subjects` 明写，finding 的 `suggestedAction` 也明写）。
本 worker 的职责是**复核该处置并留下可核读数**；⛔ 不是在 10 小时后为同一 subject 再跑第二次 20m36s 的
跨机产出者——同一 run 已兑现，重跑不产生新证据（上一次的落痕见 ②）。

### ① 处置前后读数（同一实现，逐字）

| 量 | 立案时（finding `2026-12-14T00:25:23Z`） | 处置后（本轮实测 `2026-12-14T04:11Z`） |
|---|---|---|
| AC-207 最新载体记录 | `ts=2026-12-11T12:00:41Z`，`build_sha=cc973f63…` | **`ts=2026-12-14T02:40:06Z`（host C）+ `02:25:34Z`（host B），`build_sha=dbf0892cf4bb…`** |
| `d`（交付面内容距离，`K=200`） | 118 | **7** |
| `margin = K − d` | 82 | **193** |
| `evidence_age_hours` | 60.31 | **1.49**（margin 快照 `2026-12-14T04:09:18Z`） |

判据本体（`goals/AC-214-*.md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")`
取出后 `bash` 执行，cwd = 主检出——载体是 gitignored 运行产物，只在主检出存在）本轮逐字输出：

```
freshness GOAL-009-AC-201: 7/200 (margin 193)
freshness GOAL-009-AC-232: 7/200 (margin 193)
freshness GOAL-009-AC-205: 7/200 (margin 193)
freshness GOAL-009-AC-207: 7/200 (margin 193)
freshness GOAL-009-AC-203: 7/200 (margin 193)
freshness GOAL-009-AC-238: 85/200 (margin 115)
freshness GOAL-009-AC-239: 85/200 (margin 115)
EXIT=0
```

独立重算（`delivery_face.command` 的**同一实现**，`--from` = 该 subject 最新载体记录的 `build_sha`）：

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from dbf0892cf4bbea647e8fe893635949f283a50e47 --json
{"state":"computed","distance":7,"contentCommits":7,"contentMerges":0,"bookkeepingMerges":8,
 "tip":"e00c02aa87463e0b6aa5e01757dd309c12c0f5e0", ...,
 "reason":"7 = 7 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent content
  (8 merge(s) proved content-free) over dbf0892cf4bbea647e8fe893635949f283a50e47..develop"}
```

**负控制（硬规则 4：判据能取假）**：同一谓词对**立案时的旧证据 sha** 干跑 ⇒

```
--from cc973f6396a4fee0512df5a6e131ac3395785c87 → distance=144（margin 56）
--from 665c74b19e1ea64dc3eedcae14c1a704b494c8fe → distance=259（margin −59：> K=200 ⇒ 若证据真那么旧，这条判据会红）
```

三次读数互不相同、其中一次越界 ⇒ 它不是恒绿；`state` 三态（`computed` 才出 `distance`；
`empty-path-set` / `not-evaluated` 时 `distance=null` 且 exit 3）⇒ 它也不会把「没查成」写成「合格」（硬规则 3b）。

### ② 真跑的落痕（同一 run，逐字可核）

- 载体新增（`.quay/productization-verification.jsonl`）：`:515` host B（`host=orangevps`，
  `ts=2026-12-14T02:25:34Z`）与 `:524` host C（`host=instance-20221019-1509`，`ts=2026-12-14T02:40:06Z`）；
  两条均 `ac=GOAL-009-AC-207`、`build_sha=dbf0892cf4bbea647e8fe893635949f283a50e47`、`task_id=e2e-verify-207`、
  `task_status=done`、`gate_events=1`、`produced_by_driver=true`。
- 远端日志：`.quay/verify-coldstart-remote-B-dbf0892c.log:62` `ac207 record written → …` 与
  `:143` `E2E_CLOSURE_AC207_WRITTEN_THIS_RUN=1`；`.quay/verify-coldstart-remote-C-dbf0892c.log:63` 同式。
- ⚠️ 两台都以 `VERIFY-RC 1` 收尾（`AC88_VERIFY=fail` / `COLDSTART_LIVE=no`）：隔离副本里没有活的
  three-layer 循环（历次运行同形，是数据不是缺陷）。⛔ 别把 `VERIFY-RC 1` 读成「没刷新」——要读的是
  `ac207 record written` 与载体新增行（与 `plugin/freshness-producers.json` 的 coldstart-face 前置同读法）。

### ③ 复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

- `.quay/routine-findings.jsonl` 中同 `concept_key`（`freshness-refresh|freshness-stale-goal-009-ac-207`）
  的记录数 = **2**（`finding` + 同轮 `filing-round`，ts 均 `2026-12-14T00:25:23.149Z`）；处置后**零新增**
  （下一次同 key 记录出现即复发）。
- 处置后的例程轮：`scan-round` ts `2026-12-14T02:47:10.509Z`、runId `freshness-refresh-1797216430509` ⇒
  `findings: 0` / `subjects_filed: 0`；`min_margin_commits=62`、`worst_bucket_commits_per_hour=12`、
  `mean_rate_commits_per_hour=1.792`。其 note 记的 margin 快照是 `2026-12-14T02:36:54Z`（已含 host B
  `02:25:34Z` 这条 AC-207 记录）⇒ 这一轮没有复发。
- ⚠️ 覆盖两台、跨整个 120m 观测间隔的整窗读数要等**下一次**扫描；本任务⛔ 不为此编一个假读数。

### ④ 成因（观察，⛔ 不是本任务新增锚的范围）

`develop-deliver-tgz.sh` 在本机**没有低频自动锚**：`.quay/develop-deliver-state.json` 的 `lastDelivered`
停在 `2026-09-08T13:47:52Z`（`--check` 判 `{"decision":"deliver","age_seconds":8339701,"max_age":21600}`，
sibling 任务 AC-203 当场实测），且 `crontab -l` 与 `systemctl --user list-timers --all` 均无该产出者条目
⇒ 该 subject 的证据只在**被派发链执行**时刷新，必然在两次派发之间老化——这就是同一 concept_key 每约两天
复发的成因。锚的选型属 manager 层；本任务 `## Touches` 只含 `plugin/freshness-producers.json` 与任务体，
⛔ 不在本任务新增锚。

### ⑤ ADR-007 暗轴

- L_D import-graph-check: files=686 edges=2078 valueEdges=1909 typeEdges=169 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本变更为任务体证据，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本次只写任务体（未改 packages/ 依赖结构），未运行 archguard 仪器

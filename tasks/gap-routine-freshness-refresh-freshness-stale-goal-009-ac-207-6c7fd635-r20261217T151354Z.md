---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635-r20261217T151354Z
title: "freshness-refresh: AC-207's newest evidence
  (.quay/productization-verification.jsonl:524, ts 2026-12-14T02:40:06Z, 84.51h
  old) is 43 commits from the tip — 0.215 of K against a 0.2"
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
AC-207's newest evidence (.quay/productization-verification.jsonl:524, ts 2026-12-14T02:40:06Z, 84.51h old) is 43 commits from the tip — 0.215 of K against a 0.2223 threshold, i.e. inside the window by 0.007.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797520434327` · ts `2026-12-17T15:13:54.327Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-207`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `.quay/productization-verification.jsonl:524`
- `plugin/freshness-producers.json:141`
- `plugin/scripts/develop-deliver-tgz.sh`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face (already covered by the AC-203/AC-205 run above — --ac207-e2e is on its command line).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-207` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T15:13:54.327Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-207`（routine `freshness-refresh`，runId `freshness-refresh-1797520434327`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/develop-deliver-tgz.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-6c7fd635-r20261217T151354Z.md`

## Evidence

**处置 = 修掉（该 subject 的载体证据已被冷启动产出者在立案后真跑刷新，⛔ 不是「已注意到」，也⛔ 不是「已有机制在管」归档）。**
finding 的 `suggestedAction` 逐字为「Re-run coldstart-face (already covered by the AC-203/AC-205 run above —
`--ac207-e2e` is on its command line).」——AC-207 与 AC-201/AC-203/AC-232 是**同一次 coldstart-face 运行**的
四个 subject（登记面 `plugin/freshness-producers.json` 的 `producers[0].subjects` 明写），所以本 subject ⛔ 不需要
再单独跑一次 20m36s 的跨机产出者；本 worker 的职责是**复核该处置并留下可核读数**。该 run 由**派发链**执行
（host B `yale@orangevps.wan.hwang.men`，`--ac207-e2e` 在命令行上），⛔ 不由例程代跑（DoD 第 2 条）。

### ① 处置前后读数（同一实现，逐字）

| 量 | 立案时（finding `2026-12-17T15:13:54.327Z`） | 处置后（本轮实测 `2026-12-17T17:59Z`） |
|---|---|---|
| AC-207 最新载体记录 | `ts=2026-12-14T02:40:06Z`，`build_sha=dbf0892cf4bb…` | **`ts=2026-12-17T16:27:46Z`，`build_sha=9010464c9087…`**（另有 `15:28:57Z` `a599cc0d52f1…`） |
| `d`（交付面内容距离，`K=200`） | 157 | **6** |
| `margin = K − d` | 43 | **194** |
| `margin / K`（finding 阈值 `0.2223`） | 0.215（≤ 0.2223 ⇒ 立案） | **0.970**（> 0.2223 ⇒ 不在窗口） |
| `evidence_age_hours` | 84.51 | **1.53** |

判据本体（`goals/AC-214-*.md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")` 取出后
`bash` 执行，cwd = 本任务 worktree，载体为从主检出复制的 gitignored 运行产物）本轮逐字输出：

```
freshness GOAL-009-AC-201: 6/200 (margin 194)
freshness GOAL-009-AC-232: 6/200 (margin 194)
freshness GOAL-009-AC-205: 6/200 (margin 194)
freshness GOAL-009-AC-207: 6/200 (margin 194)
freshness GOAL-009-AC-203: 6/200 (margin 194)
freshness GOAL-009-AC-238: 65/200 (margin 135)
freshness GOAL-009-AC-239: 65/200 (margin 135)
EXIT=0
```

**立案读数的复现（`--tip` 钉到立案时刻，⛔ 不拿今天的 tip 冒充当时的读数）**——同一实现、
`--from` = 立案时该 subject 的最新载体记录 `build_sha`：

```
$ TIP=$(git rev-list -1 --before=2026-12-17T15:13:54Z develop)   # e4c571ca312a51546f931428cc88075d85369f2d
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from dbf0892cf4bbea647e8fe893635949f283a50e47 --tip "$TIP" --json
{"state":"computed","distance":157,"contentCommits":150,"contentMerges":7,"bookkeepingMerges":124,
 "tip":"e4c571ca312a51546f931428cc88075d85369f2d",
 "reason":"157 = 150 non-merge commit(s) touching the delivery face + 7 merge(s) carrying independent
  content (124 merge(s) proved content-free) over dbf0892cf4bb..e4c571ca312a"}
```

⇒ `157 + 43 = 200`，与 finding 的「43 提交余量 / `0.215 of K` / 阈值 `0.2223`」逐字对齐（finding 正文的
「43 commits from the tip」指的是 **margin**，不是 distance；distance 当时是 157）。

**负控制（硬规则 4：判据能取假）**：同一谓词对**更旧的**证据 sha 干跑 ⇒

```
--from cc973f6396a4fee0512df5a6e131ac3395785c87 → distance=300（> K=200 ⇒ 判据 exit 1）
--from 0000000000000000000000000000000000000000 → rc=3, state="not-evaluated", distance=null
```

两次读数互不相同、其中一次越界 ⇒ 它不是恒绿；`state` 三态（`computed` 才出 `distance`；读不出时
`state=not-evaluated` 且 `distance=null` + exit 3）⇒ 它也不会把「没查成」写成「合格」（硬规则 3b）。

### ② 真跑的落痕（同一 run，逐字可核）

- 载体新增（`.quay/productization-verification.jsonl`）：`:538`（`ts=2026-12-17T15:28:57Z`，
  `build_sha=a599cc0d52f19e41acd0a749c0eee0cdcf9eb225`）与 `:548`（`ts=2026-12-17T16:27:46Z`，
  `build_sha=9010464c9087d53ec4314badf2e06b31d34e3ba9`）；两条均 `ac=GOAL-009-AC-207`、`host=orangevps`、
  `project_root=/home/yale/quay-verify-coldstart-<sha>-root`、`task_id=e2e-verify-207`、`task_status=done`、
  `gate_events=1`、`produced_by_driver=true`。
- 远端日志：`.quay/verify-coldstart-remote-B-9010464c.log:62` `ac207 record written → …`；
  `:143` `E2E_CLOSURE_AC207_WRITTEN_THIS_RUN=1`；`:149` `VERIFY-RC 0`。
  同一次运行对同一 `project_root` 也写出了 AC-201/AC-203/AC-232/AC-205 记录（`E2E_CLOSURE_SELF_EVIDENCED=1`），
  与 `producers[0].subjects` 的共享关系一致。
- ⚠️ 读法：本产出者的 `AC88_VERIFY` 三步里 coldstart 活体判 `live=no`（隔离副本里没有活的三层循环，
  历次运行同形，是数据不是缺陷）；⛔ 别把它读成「没刷新」——要读的是 `ac207 record written` 与载体新增行。

### ③ 复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

- `.quay/routine-findings.jsonl` 中同 `concept_key`（`freshness-refresh|freshness-stale-goal-009-ac-207`）
  的记录共 30 条，**最新一条即本次立案**（`2026-12-17T15:13:54.327Z` 的 `finding` + 同轮 `filing-round`）；
  处置后**零新增**。
- 处置后的例程轮：`scan-round` ts `2026-12-17T17:21:03.722Z`、runId `freshness-refresh-1797528063722` ⇒
  `findings: 0` / `malformed: 0`；其 note 记 margin 快照 `2026-12-17T16:36:43Z` 下「200 ×5 和 141 ×2」、
  阈值 `0.1872`（coldstart-face/session-delivery）与 `0.1904`（upgrade-face）对实测分数 `1.000` / `0.705`
  ⇒ 无 subject 进入窗口，且 `execution_probe host-b-ssh rc=0` ⇒ 本条 remedy 在 B 上可执行。
- ⚠️ 覆盖整个 120m 观测间隔的整窗读数要等**下一次**扫描；本任务⛔ 不为此编一个假读数。

### ④ 成因（观察，⛔ 不是本任务新增锚的范围）

`develop-deliver-tgz.sh` 在本机**没有低频自动锚**：`.quay/develop-deliver-state.json` 的 `lastDelivered`
停在 `2026-09-08T13:47:52Z`，且 `crontab -l` 与 `systemctl --user list-timers --all` 均无该产出者条目
⇒ 该 subject 的证据只在**被派发链执行**时刷新，必然在两次派发之间老化——这就是同一 concept_key
反复复发的成因。锚的选型属 manager 层；本任务 `## Touches` 只含 `plugin/freshness-producers.json`、
`plugin/scripts/develop-deliver-tgz.sh` 与任务体，⛔ 不在本任务新增锚。

### ⑤ ADR-007 暗轴

- L_D import-graph-check: files=721 edges=2260 valueEdges=2062 typeEdges=198 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务 worktree tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本变更为任务体证据，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本次只写任务体（未改 packages/ 依赖结构），未运行 archguard 仪器
---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-6c7fd635
title: "freshness-refresh: AC-203's newest evidence
  (.quay/productization-verification.jsonl:520, ts 2026-12-14T02:40:06Z, 84.51h
  old, build dbf0892cf4bb) sits 43 delivery-face commits fro"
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
AC-203's newest evidence (.quay/productization-verification.jsonl:520, ts 2026-12-14T02:40:06Z, 84.51h old, build dbf0892cf4bb) sits 43 delivery-face commits from the develop tip — 0.215 of K, below the 0.2223 window that must cover one producer wall clock plus one observation interval.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797520434327` · ts `2026-12-17T15:13:54.327Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-203`
- 观测符号：`coldstart-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `.quay/productization-verification.jsonl:520`
- `plugin/freshness-producers.json:141`
- `plugin/scripts/develop-deliver-tgz.sh`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run coldstart-face once on the driving host: bash plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e --hosts "B C" --force --root <main-checkout> --driving-profiles <profile-the-target-host-gateway-serves>

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-203` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T15:13:54.327Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-203`（routine `freshness-refresh`，runId `freshness-refresh-1797520434327`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/develop-deliver-tgz.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-6c7fd635.md`

## Evidence

**处置 = 修掉（复核确认该 subject 的载体证据已被 coldstart-face 的产出者运行刷新；AC-214 判据本轮读数 4/200、margin 196、evidence_age_hours 0.96）。** ⛔ 不是「已注意到」，也 ⛔ 不是「已有机制在管、失败在某一步」的归档：本任务立案 15 分钟后（finding ts `2026-12-17T15:13:54.327Z` → 首个新载体记录 `ts=2026-12-17T15:28:57Z`），派发链已经把产出者跑完并落账；本 worker 的职责是**当场重取读数并留下可核的处置记录**，⛔ 不是在同一 subject 已新鲜（d=4 ≪ K=200）时再烧一次 20m36s 的跨机运行。

### ① 复核：立案读数 → 处置后读数（同一实现，逐字）

| 量 | 立案时（finding `2026-12-17T15:13:54.327Z`） | 本轮实测（`2026-12-17T17:25:28Z`） |
|---|---|---|
| AC-203 最新载体记录 | `.quay/productization-verification.jsonl:520`，`ts=2026-12-14T02:40:06Z`，`build_sha=dbf0892cf4bb…` | **`:542/:543` `ts=2026-12-17T16:27:46Z`，`build_sha=9010464c9087d53ec4314badf2e06b31d34e3ba9`（host `orangevps`，`kind=promotion`+`kind=goal`）；前一条刷新为 `:532/:533` `ts=2026-12-17T15:28:57Z`，`build_sha=a599cc0d52f19e41acd0a749c0eee0cdcf9eb225`** |
| `d`（交付面内容距离，`K=200`） | 43（finding 读数；口径 = `plugin/freshness-producers.json` → `delivery_face.command` 的唯一实现） | **4** |
| `margin = K − d` | 43 ⇒ `43/200 = 0.215 ≤ 0.2223`（触发） | **196 ⇒ `196/200 = 0.98`（远高于阈值 0.2223）** |
| `evidence_age_hours` | 84.51 | **0.96** |

独立重算（**同一实现**，cwd = 本任务 worktree；`--from` = 该 subject 最新载体记录的 `build_sha`）：

```
node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
  --delivery-face-distance --from 9010464c9087d53ec4314badf2e06b31d34e3ba9 --json
→ {"state":"computed","distance":4,"contentCommits":4,"contentMerges":0,"bookkeepingMerges":2,
   "tip":"81c942897132fe04287e4bfac642f21e9799baaa",
   "reason":"4 = 4 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent
    content (2 merge(s) proved content-free) over 9010464c9087d53ec4314badf2e06b31d34e3ba9..develop"}
```

判据本体（`goals/AC-214-*.md` 的 `criterion:` 折叠块，`YAML.parseAllDocuments()[0].get("criterion")`
取出后 `bash` 执行，cwd = **主检出** —— 载体是 gitignored 运行产物，只在主检出存在）本轮逐字输出：

```
freshness GOAL-009-AC-201: 4/200 (margin 196)
freshness GOAL-009-AC-232: 4/200 (margin 196)
freshness GOAL-009-AC-205: 4/200 (margin 196)
freshness GOAL-009-AC-207: 4/200 (margin 196)
freshness GOAL-009-AC-203: 4/200 (margin 196)
freshness GOAL-009-AC-238: 63/200 (margin 137)
freshness GOAL-009-AC-239: 63/200 (margin 137)
EXIT=0
```

margin 快照 `.quay/goal-freshness-margin.json` 本轮写出的直接量：`at=2026-12-17T17:25:28Z`、
`producer_latest_ts=2026-12-17T16:27:46Z`、`GOAL-009-AC-203 = {d:4, margin:196, evidence_ts:2026-12-17T16:27:46Z,
evidence_age_hours:0.96}`。

### ② 处置的落痕（谁在哪一步刷新了它，逐字可核）

两次 coldstart-face 运行都落在**本 finding 立案之后**，且都由 **B 机（orangevps）** 写出 AC-203 记录：

- `.quay/verify-coldstart-remote-B-a599cc0d.log`（本地写出时刻 `2026-12-18 00:05 +0800`）：
  `ts=2026-12-17T15:28:57Z` · `target-profiles: configured (launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token …)`
  · `E2E_CLOSURE_SELF_EVIDENCED=1` · `E2E_CLOSURE_AC203_WRITTEN_THIS_RUN=1` ·
  `ac201 record appended … build_sha=a599cc0d52f19e41acd0a749c0eee0cdcf9eb225` · `VERIFY-RC 0` · `EVIDENCE-LINES 10`。
- `.quay/verify-coldstart-remote-B-9010464c.log`（本地写出时刻 `2026-12-18 00:48 +0800`）：同形，
  `ts=2026-12-17T16:27:46Z`、`build_sha=9010464c9087d53ec4314badf2e06b31d34e3ba9`、`E2E_CLOSURE_AC203_WRITTEN_THIS_RUN=1`、`VERIFY-RC 0`。
- ⚠️ 两次都只有 B 侧日志（不存在 `verify-coldstart-remote-C-{a599cc0d,9010464c}.log`）⇒ 运行形态是 `--hosts B` 而非
  finding `suggestedAction` 里写的 `--hosts "B C"`；对本 subject 这不构成缺口——AC-203 的载体行由
  `host=orangevps` 写出（`:542/:543`），判据读的就是这条；⛔ 不据此声称 C 也被刷新（C 侧本轮无新记录）。
- **是派发链执行的，⛔ 不是例程代跑（DoD 2）**：`.quay/worker-round.jsonl` round 185（`ts=2026-12-17T15:24:53.945Z`）
  `in_flight_tasks=["gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-6c7fd635"]`，round 186（`15:29:38.228Z`）
  `cold_start_inflight` 同一条 ⇒ 首跑落在本任务首个派发会话的在飞窗口内；16:27:46Z 那跑与另一支派发链 worker
  (`gap-meta-readgoaloutcomedisposition`) 同窗并存。两支都是 worker 会话的 shell 调用；`freshness-refresh` 探针规格
  明写 FILE-ONLY，本任务的 `## Evidence` 里也没有任何由例程执行的痕迹。

### ③ 负控制（硬规则 4：判据能取假，⛔ 不是恒绿）

同一谓词对 **finding 里那条已过时的 build_sha** 干跑（cwd = 本任务 worktree，`--from dbf0892cf4bbea647e8fe893635949f283a50e47`）：

```
{"state":"computed","distance":161,"contentCommits":154,"contentMerges":7,"bookkeepingMerges":126,
 "tip":"81c942897132fe04287e4bfac642f21e9799baaa"}
```

⇒ `161/200`、`margin 39`、`39/200 = 0.195 ≤ 0.2223`：**若证据没有被刷新，这条判据现在仍在触发区**。
同一谓词在本轮给出 4（新证据）与 161（旧证据）两个互不相同的读数，其中旧读数已越过探针窗口 ⇒ 它不是恒绿，
也不是「读数缺失伪装成 0」（三态 `computed / empty-path-set / not-evaluated`，后两者 `distance=null` 且 exit 3）。

### ④ 复发观测窗（Effect Prediction 的另一半，⛔ 不谎报为已测量）

- `.quay/routine-findings.jsonl` 中同 `concept_key`（`freshness-refresh|freshness-stale-goal-009-ac-203`）的
  `kind:"finding"` 记录共 **3** 条：`2026-12-11T07:20:59.691Z`、`2026-12-14T00:25:23.149Z`、`2026-12-17T15:13:54.327Z`。
- `routine:"freshness-refresh"` 的最后一条 `scan-round` 仍是立案那一轮（`ts=2026-12-17T15:13:54.327Z`，
  `findings=4`）——**处置后的扫描尚未发生**。⇒「修复后同 concept_key 复发数 = 0」 presently **无观测窗**，
  ⛔ 本任务不为此编一个假读数；下一次该例程扫描（此前节奏为 ~2h：`09:07:04Z / 11:12:22Z / 13:13:12Z / 15:13:54Z`）
  才会把它变成可测。

### ⑤ 机制：证据为什么会老化到 84.51h，以及本次卡在哪一步（结论：本次没有卡住）

- **立案面**：`freshness-refresh` 探针按 `(W+I)×R/K` 判定，W=0.34h（coldstart-face 实测 20m36s）、I=2h、K=200；
  这次 `43/200 = 0.215 ≤ 0.2223` ⇒ 按规格立案（finding 的算术逐字见 `## Finding`）。
- **执行面**：coldstart-face 在本机**没有低频自动锚**——当场复核 `crontab -l`（无 deliver/coldstart/freshness 条目）、
  `systemctl --user list-timers --all`（无匹配），且产出者自己的 `.quay/develop-deliver-state.json` 的
  `lastDelivered` 仍停在 `2026-09-08T13:47:52Z` ⇒ 该 subject 的证据只在「例程立案 → driver 派发 worker →
  worker 执行产出者」这条链上刷新，两次派发之间必然老化。
- **本次失败位置 = 无**：该链在 15 分钟内闭合（`15:13:54Z` 立案 → `15:28:57Z` 首次新记录 → `16:27:46Z` 第二次
  → `17:25:28Z` 判据 `4/200` `EXIT=0`）。是否给产出者加低频自动锚（把 ~3 天一次的复发变成更密的刷新）
  属 manager 层选型，⛔ 不在本任务 `## Touches` 范围内新增锚。

### ⑥ ADR-007 暗轴

- L_D import-graph-check: files=721 edges=2259 valueEdges=2062 typeEdges=197 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本变更为任务体证据，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本次只写任务体（未改 packages/ 或 plugin/ 代码），未运行 archguard 仪器

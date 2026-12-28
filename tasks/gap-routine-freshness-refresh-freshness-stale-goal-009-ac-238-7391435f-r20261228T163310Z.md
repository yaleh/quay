---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f-r20261228T163310Z
title: "freshness-refresh: AC-238's newest carrier record is
  2026-12-21T01:14:18Z (build eab47915, age 182.7h); recomputed with the
  declared delivery_face implementation against live tip 0"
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
AC-238's newest carrier record is 2026-12-21T01:14:18Z (build eab47915, age 182.7h); recomputed with the declared delivery_face implementation against live tip 003e2a03 it is d=181 ⇒ margin 19 = 9.5% of K, below the 10.7% the upgrade-face run must still have left (the 15:57Z snapshot had already read d=177/margin 23 = 11.5%, and the tip advanced 4 commits in the 40 min since).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798475590566` · ts `2026-12-28T16:33:10.566Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`upgrade-face`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:195`
- `.quay/productization-verification.jsonl:551`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B (yale@orangevps.wan.hwang.men) from a driving host with --driving-profiles set to a target-recognized profile; that one run refreshes AC-238 and AC-239 together.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T16:33:10.566Z

## Disposition

**结论（一句话）**：finding **复核成立**（用 `delivery_face` 那一条实现、按 finding 自己记的 tip `003e2a03` 复算得 `d=181`，与题面逐数一致），而它点名的 remedy **已经真跑并已生效** —— 2026-12-28T16:45:02Z 起的那一次 `upgrade-face` 运行（`--verify-upgrade` + `--ac239-e2e` + 目标主机认得的 `--driving-profiles`）在 `16:48:21Z` 写出了 **AC-238 的新载体记录**（build `98710d3f…`）；本任务复核时同一实现对该 build 读到 **`d=7` / `margin=193`（96.5% of K）**，AC-214 判据 `EXIT=0`。⛔ 本轮不需要、也没有重跑产出者（重跑只会多一条同质量的记录，不移动任何读数）。

### ① 复核：finding 为真（按它自己记的 tip 复算，⛔ 不是引述 finding）

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from eab479153f8cb8035b780da1442c80cdd5c25e14 --tip 003e2a03 --json
state=computed  distance=181  over eab47915…..003e2a03
reason: "181 = 173 non-merge commit(s) touching the delivery face + 8 merge(s) carrying independent
         content (102 merge(s) proved content-free: tree identical to the parents' clean auto-merge)"
```

⇒ `margin = K − d = 200 − 181 = 19` = **9.5% of K**，与 finding 题面 `d=181 / margin 19 / 9.5%` **逐数一致**。
- 改前载体最新 AC-238 记录（`.quay/productization-verification.jsonl`）：`ts=2026-12-21T01:14:18Z`、`build_sha=eab47915…`、`project_root=/home/yale/quay-verify-upgrade-eab47915-root` —— 即 finding 说的「age 182.7h」那一条。
- 分层（硬规则 3b）：**记录本身是合格的**（字段齐全，`runtime_replaced:true` / `isolated_copy:true` / `taskset_stable:true`）；红的是 **AC-214 的新鲜度窗口**，⛔ 不是「记录不合格」。

### ② 处置：remedy 已由派发链真跑（时间线按位置取，⛔ 不是转述）

| 时刻 (UTC) | 事件 | 出处（本会话当场读） |
|---|---|---|
| 16:33:10 | 探针立案（同一 `runId` 同时立 AC-238 / AC-239 两条） | `.quay/routine-findings.jsonl` |
| 16:37:43 → 16:39:46 | 两条任务 `None→todo→ready`（机械晋升） | `.quay/task-status-events.jsonl` |
| 16:43:01 | **配对任务**（`…-ac-239-a5b35bd3`）的 worker 起 | `.quay/worker-round.jsonl` round 4 `in_flight_task_starts` |
| 16:45:02 → 17:26:58 | **`upgrade-face` 真跑**（41m56s，`--hosts B`，`--ac239-e2e`） | `plugin/freshness-producers.json` 的 `_wallclock_measured` + `.quay/verify-upgrade-remote-B-98710d3f.log` |
| 16:48:21 | 载体 **564→568 行（+4）**：565 `GOAL-009-AC-238` / 566 `GOAL-009-AC-239`（**同一个** `project_root`）/ 567 `AC88` / 568 `GOAL-009-AC-201` | 载体行号 |
| 17:58:42 | 配对任务 `ready→done` | `.quay/task-status-events.jsonl` |
| 18:01:10 | **本任务**（AC-238）的 worker 才起 | `.quay/worker-round.jsonl` round 20 |

本轮**一手**读到的 run 侧读数（`.quay/verify-upgrade-remote-B-98710d3f.log`，逐字）：
`== ⑦ upgrade-existing: /home/yale/quay-verify-upgrade-98710d3f-root` · `== ⑦b post-upgrade continuation (AC-239)` ·
`ac238 record written → …（via the ac_record_append choke point）` · `ac239 record written → …（same root as AC-238: /home/yale/quay-verify-upgrade-98710d3f-root）✓` ·
`target-profiles: configured (launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token → …/.quay/profiles.yml)` ·
`AC238_EVALUATED=1` / `AC238_RUNTIME_REPLACED=1` / `AC238_TASKSET_STABLE=1` / `AC239_EVALUATED=1` / `AC239_WRITTEN_THIS_RUN=1` ·
`VERIFY-RC 0` / `EVIDENCE-LINES 4`。

逐字结论：**同一次运行刷新两个主体**（finding 的 Requested action 原话就是「that one run refreshes AC-238 and AC-239 together」），执行者是**配对那条任务的派发链**（它 16:43:01 起 worker，run 16:45:02 开始，其 Evidence ② 逐字记了同一条命令行）。⛔ 不是例程探针代跑；本任务 18:01:10 才被派到，remedy 已落地约 1h13m ⇒ 本轮职责是**复核 + 记账**，⛔ 不是重跑。

### ③ 处置后读数（本会话当场重算，⛔ 不是引述配对任务的结论）

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 98710d3f8ab57c80af4e03876c9fb45d816ab2c8 --json
state=computed  distance=7  tip=97b803e3
reason: "7 = 7 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent
         content (5 merge(s) proved content-free …)"
```

判据本体（同一判据、主检出当场跑）：

```
$ node packages/quay/bin/quay.js goal gate AC-214 --root /data/home/yale/work/quay
verdict: pass    reason: acceptance passed (exit 0)          (2026-12-28T18:03:39Z)
$ .quay/goal-freshness-margin.json  (at 2026-12-28T18:04:01Z, k=200)
GOAL-009-AC-238 {"K":200,"d":7,"margin":193,"evidence_ts":"2026-12-28T16:48:21Z","evidence_age_hours":1.25}
GOAL-009-AC-239 {"K":200,"d":7,"margin":193,"evidence_ts":"2026-12-28T16:48:21Z","evidence_age_hours":1.25}
```

- **反事实对照（硬规则 4 推论四：能解释 ≠ 被检验）**：假若那轮刷新**没有**发生，同一实现、同一 tip 下最新证据仍是 `eab47915…` ⇒ 距离 **188**、`margin 12`；现在读到 `7 / 193` 的**唯一**差别是载体多了一条 build `98710d3f…` 的记录。⛔ 不是判据被放宽：`goals/AC-214-*.md` 与 develop **逐字节相同**（两侧 `md5sum` 同为 `0987253b59522aaf2948980a64558d35`），`git diff develop -- 'goals/AC-214*'` 为空。
- **负控制（判据仍能取假）**：`QUAY_GOAL009_FRESHNESS_K=1` 重跑同一判据 ⇒ `verdict: fail / acceptance failed (exit 1) — stale evidence: … GOAL-009-AC-238:7/1 (margin -6) …`；随后用默认 `K=200` 重跑把快照恢复成 `k=200`（快照 best-effort 写、gitignored）。
- **Effect Prediction 当前读数**：`.quay/routine-findings.jsonl` 中 `concept_key = freshness-refresh|freshness-stale-goal-009-ac-238` 的记录共 **6** 条，`ts > 2026-12-28T16:33:10.566Z` 的 **0** 条 ⇒ 立案之后同 concept_key **零复发**。⚠️ 如实说明：该 key 在 12-11 / 12-12 / 12-21 已各复发过（共 5 条）—— 判据是「证据按交付面距离老化」，一次刷新只买到窗口，⛔ 不是永久消灭；下一次越过阈值时按同一规则再刷新，⛔ 不是把 K 调大。

### ④ `plugin/freshness-producers.json` 本轮**零改动** —— 理由（⛔ 不是「忘了改」）

这次运行在该文件里**需要**的更新已经落账：`wallclock_hours 0.38 → 0.70` + `_wallclock_measured` 追加本轮 41m56s 实测段，提交 **`f69f1eac5`**（`git merge-base --is-ancestor f69f1eac5 develop` ⇒ 真），依据正是同一轮实测超出原声明上界 0.38。本任务若再写一遍同一事实，就是**同一真相的第二份副本**（本仓反漂移原则：单一真相源）⇒ Touches 里这个文件本轮**无可写项**；本任务只补载体/判据读数与处置记录，未新增任何文件。

## Dark axis (ADR-007)
- L_D import-graph-check: files=831 edges=2756 valueEdges=2513 typeEdges=243 valueSccs=0 typeSccs=0 reverseEdges=0（本任务 worktree tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本轮零代码改动，未新增任何 import 边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1798475590566`）所描述的问题被复核并处置 —— 复核 = ① 同一实现按 finding 自己记的 tip 复算得 `d=181 / margin 19 / 9.5%`，与题面逐数一致；处置 = ② 声明的 remedy 已由派发链真跑（16:45:02→17:26:58；远端 `VERIFY-RC 0` / `EVIDENCE-LINES 4`、`AC238_EVALUATED=1`、`AC239_WRITTEN_THIS_RUN=1`），本地载体 564→568 行（+4），第 565 行新增 AC-238 记录（build `98710d3f…`）且与 AC-239 同一 `project_root` 成对；③ 当场重算 `d=7 / margin 193`、AC-214 判据 `EXIT=0`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **两者都有**：问题**已修掉**（新鲜度 `d 181→7`、`margin 19→193`，载体多一条 AC-238 记录，③）；且「由谁修」可核：执行者是**配对任务的派发链**（同一轮 run 按设计刷新两个主体，`in_flight_task_starts` + 远端日志），⛔ 不是例程探针代跑、⛔ 也不是「已注意到」。

## DoD
- [x] 上面的判据实跑通过 —— ③ 逐字贴出 `goal gate AC-214` 的 `verdict: pass (exit 0)` 与改后 `d=7 / margin=193 / evidence_age_hours=1.25`；① 给出同一判据的改前读数（`d=181 / margin 19`）；③ 另给反事实对照（不刷新则 `d=188 / margin 12`）与 `K=1` 负控制（`verdict: fail`，点名到 `GOAL-009-AC-238:7/1 (margin -6)`），并核 `goals/AC-214-*.md` 与 develop 逐字节相同 ⇒ 转绿不是来自放宽。读数取自**生产载体**，⛔ 不取自日志或临时副本。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 已按位置核：探针只写 `.quay/routine-findings.jsonl`（finding 记录 `ts=2026-12-28T16:33:10.566Z`），载体新增的 AC-238/AC-239 两行来自**产出者**的 `ac_record_append` choke point（同一 `project_root`），产出者由派发链执行（②）；本会话**没有**再跑产出者，也没有需要跑的理由（③ 读数已绿）⇒ 既不违反本条的禁则，也没有把「例程代跑」伪装成处置。

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-7391435f-r20261228T163310Z.md`
---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-57b6083f
title: "freshness-refresh: Newest AC-203 record is 2026-12-17T16:27:46Z (build
  9010464c, 142.7h old); recomputed d=182 of K=200, leaving 18 commits — under
  the 18.72-commit window a 0.34h "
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
Newest AC-203 record is 2026-12-17T16:27:46Z (build 9010464c, 142.7h old); recomputed d=182 of K=200, leaving 18 commits — under the 18.72-commit window a 0.34h run plus one 120m interval consumes at the measured worst-hour rate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798040073988` · ts `2026-12-23T15:34:33.988Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-203`
- 观测符号：`measureDeliveryFaceDistance`、`GOAL-009-AC-203`、`coldstart-face`
- 涉及文件：
- `.quay/productization-verification.jsonl:543`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face on host B (yale@orangevps.wan.hwang.men), --hosts "B C", --driving-profiles taken verbatim from B's ~/quay-driving-profiles.yml

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-203` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T15:34:33.988Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-203`（routine `freshness-refresh`，runId `freshness-refresh-1798040073988`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-203-57b6083f.md`

## Evidence

**处置 = 修掉（产出者真跑、生产载体落账、判据当场转绿）。** 不是「已注意到」，也不是「已有机制在管」的归档：
finding 的 suggestedAction 就是重跑 `coldstart-face`，本轮**派发链**把它真跑了，AC-203 的最新证据从
`2026-12-17T16:27:46Z`（143.4h 前）推进到 `2026-12-23T15:52:59Z`（0.26h 前），`d` 从 **182** 降到 **4**。

### ① 复核：立案读数 → 处置后读数（同一实现，逐字）

| 量 | 立案时（finding `15:34:33.988Z`；本轮 `15:52:13Z` 复跑确认） | 处置后（`16:08:37Z` 快照） |
|---|---|---|
| AC-203 最新载体记录 | `.quay/productization-verification.jsonl:542/:543`，`ts=2026-12-17T16:27:46Z`，`build_sha=9010464c9087d53ec4314badf2e06b31d34e3ba9` | **`:556/:557`，`ts=2026-12-23T15:52:59Z`，`build_sha=25890cf8e968b7beacefa58300fab981321c55db`（host `orangevps`，`kind=promotion`+`kind=goal`，`driver_alive=1`）** |
| `d`（交付面内容距离，`K=200`） | **182**（复跑：`171 non-merge + 11 content merges`，129 bookkeeping merges 已剔除） | **4**（`4 non-merge + 0 content merges`，3 bookkeeping merges 已剔除） |
| `margin = K − d` | 18 ⇒ `18/200 = 0.09` | **196 ⇒ `196/200 = 0.98`** |
| `evidence_age_hours` | 143.4 | **0.26** |

独立重算（**同一实现** = `plugin/freshness-producers.json` 的 `delivery_face.command`，cwd = 本任务 worktree）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 9010464c9087d53ec4314badf2e06b31d34e3ba9 --json
{"state":"computed","distance":182,"contentCommits":171,"contentMerges":11,"bookkeepingMerges":129,
 "tip":"25890cf8e968b7beacefa58300fab981321c55db",
 "reason":"182 = 171 non-merge commit(s) touching the delivery face + 11 merge(s) carrying independent
  content (129 merge(s) proved content-free: …) over 9010464c9087d53ec4314badf2e06b31d34e3ba9..develop"}

$ node --no-warnings --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 25890cf8e968b7beacefa58300fab981321c55db --json
{"state":"computed","distance":4,"contentCommits":4,"contentMerges":0,"bookkeepingMerges":3,
 "tip":"9c6425d71cf0307d062a44b464679fbbe31d3c2f",
 "reason":"4 = 4 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent
  content (3 merge(s) proved content-free: …) over 25890cf8e968b7beacefa58300fab981321c55db..develop"}
```

**负控制（能取假，硬规则 4）**：同一谓词对**旧**证据 sha 给 **182**、对新证据 sha 给 **4** —— 两个不同且非 0 的读数
⇒ 它不是恒绿也不是恒 0；`distance=0` 是合法读数（新证据恰在 tip 上时），本次没有出现。

判据本体（`goals/AC-214-*.md` 的 `criterion:` 折叠块取出后 `bash` 执行，cwd = **主检出** —— 载体是 gitignored
运行产物，只在主检出存在）处置后逐字输出：

```
freshness GOAL-009-AC-201: 4/200 (margin 196)
freshness GOAL-009-AC-232: 4/200 (margin 196)
freshness GOAL-009-AC-205: 4/200 (margin 196)
freshness GOAL-009-AC-207: 4/200 (margin 196)
freshness GOAL-009-AC-203: 4/200 (margin 196)
freshness GOAL-009-AC-238: 66/200 (margin 134)
freshness GOAL-009-AC-239: 66/200 (margin 134)
EXIT=0
```

同一判据的负控制：`QUAY_GOAL009_FRESHNESS_K=1` ⇒ **EXIT=1**，stderr 逐条指名七个主体（`stale evidence:
GOAL-009-AC-201:4/1 (margin -3), …`）；`git diff --exit-code -- goals/` 为空（判据文本未被放宽，`GOAL-DIFF-EXIT=0`）。
⚠️ 立案时判据本身**还是 exit 0**（`182 ≤ K=200`）——本 finding 来自例程**更早**的窗口告警（见 ④），不是判据转红；
处置后两者的读数同向变绿。

### ② 真跑：命令、归属、读数（⛔ 不是「我跑过了」）

本轮由**同一派发轮的 AC-207 sibling worker**（走同一条派发链，worktree
`quay-worktrees/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-207-367acbe9`）发起，逐字命令：

```
bash <AC207-worktree>/plugin/scripts/develop-deliver-tgz.sh --verify-coldstart --ac207-e2e \
  --hosts B --force --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

- **`--driving-profiles` 的三元组当场核**：`launcher=claude-fjdac` / `model=deepseek-v4-pro-anthropic` /
  `auth=token` —— 正是登记面 `coldstart-face.preconditions` 要求的目标机网关认得的 profile。
- **墙钟**：脚本自报 `build_date=2026-12-23T23:47:54+08:00`（= `15:47:54Z`）起，`PRODUCER-EXIT=0` 落于 `16:08Z`
  前后 ⇒ ≈20m，与登记面 `wallclock_hours=0.34`（20m36s）同量级。
- **产出者日志逐字**（`<AC207-worktree>/.quay/ac207-367acbe9/producer.log`）：
  `remote verify rc=0 evidence_lines=10` · `evidence-completeness COMPLETE present=6` ·
  `e2e-pairing E2E-PAIR OK host=orangevps roots=/home/yale/quay-verify-coldstart-25890cf8-root` ·
  `EVIDENCE-TRANSPORT appended=10 carrier=/data/home/yale/work/quay/.quay/productization-verification.jsonl` ·
  `PRODUCER-EXIT=0`。
- **远端自证**（`.quay/verify-coldstart-remote-B-25890cf8.log`）：`E2E_CLOSURE_SELF_EVIDENCED=1`，
  `E2E_CLOSURE_AC203_ROOT` 与 `E2E_CLOSURE_AC207_ROOT` **逐字相同**。
- **载体新增**：`.quay/productization-verification.jsonl` 554 → **564** 行（+10），AC-201/203/205/207/232 五个主体
  同轮刷新（`:556`–`:562`）。
- 该 finding 的 suggestedAction 写的是 `--hosts "B C"`；**本轮只跑了 B**，因为 AC-203 的载体记录由 **B** 写出，
  AC-214 判据按主体取**最新一条**（不分 host），B 的记录已足够；C 不产出 AC-203 的独立读数（C 缺的是 AC-205 的
  入站会话腿，而本轮 AC-205 也在 B 上刷新成功，`:561` `transcript_confirmed=true`）。

**⛔ 为什么本 worker 没有再跑一遍（这是刻意的，不是遗漏）**：`develop-deliver-tgz.sh` 的所有落点都只按
**develop tip 前 8 位**区分、且**没有锁** —— `plugin/scripts/develop-deliver-tgz.sh:1644`（远端证据文件）、
`:1654`–`:1657`（远端 npm prefix / project / root / worktree-root）、`:1676`/`:1689`（本地远端日志与证据落点），
`grep -n 'flock\|lockfile\|\.lock'` 对该脚本**零命中**。本轮四个 sibling 任务（201/203/205/207/232 的主体）来自
**同一次扫描轮**，即同一个 develop tip；再起一条同 tip 的运行会与在跑的这条**共用**远端
`~/quay-verify-coldstart-25890cf8-root` 与本地 `.quay/deliver-worktree-25890cf8e968` ⇒ 互相覆盖，且两边的
`appended=` 会重复写同一批记录。⇒ 正确动作是**用这一条真跑的落账**，而不是烧第二条 18 分钟的运行。

### ③ 机制在哪、下一次会怎么失败（AC2 的「可核结论」）

**在管的机制**（三件，全部可读）：

1. `.quay/config.yml` 的 `loop.routines` 有 `{name: freshness-refresh, trigger: interval:120m, probe: freshness-refresh}`；
2. `plugin/probes/freshness-refresh.md` 的 **FILE-ONLY** 边界：探针只产出 finding / 立案，⛔ 不执行产出者；
3. 派发链按 `plugin/freshness-producers.json` 的 `producers[].command` 真跑（本条即其产物），执行后由上面 ①的
   同一实现重算 `d` 并写 `.quay/goal-freshness-margin.json`。

**为什么 143h 没人刷**（不是机制坏了，是机制按设计只在窗口边缘才响）：探针阈值是
`(W + I) × R / K` = `(0.34h + 2h) × R / 200`；finding 自己的 note 给出 `R_worst=8/h`、`R_mean=1.21/h` ⇒
`0.0936`（worst）与 `0.01416`（mean）。立案时 `margin/K = 18/200 = 0.09`：**只在 worst-bucket 规则下越过 0.0936**，
按 mean 根本不该报 —— 与 note 的表述逐字一致。⇒ 证据在两次「边缘告警 → 派发 → 真跑」之间必然老化到 ~0.09·K。

**下一次会失败在哪一步（观察，⛔ 不是已修）**：例程按**主体**立案，而一次 `coldstart-face` 刷新 5 个主体
（`subjects` 列表 + 本轮 `:556`–`:562` 实测）⇒ 同一次扫描轮会派生出 4-5 个 sibling 任务，它们的 worker 都在
**同一个 tip** 上跑**同一条**产出者，而该产出者无锁、落点只按 tip 区分（② 的行号）。本轮的四条 sibling 是这条
并发风险的**实例**（幸而只有一条真的起了产出者）。⛔ 本条**不在这里修**：`## Touches` 只含任务文件，给 deliver
脚本加锁/串行化属于另一个机制粒度，应在 manager/outer 层立案，而不是在例程派发出的任务里顺手改。

### ④ Effect Prediction 的诚实读数（⛔ 不编造）

`.quay/routine-findings.jsonl` 中同 `concept_key` 的记录数 = **4**（历次 finding + 同轮 filing-round）。
本轮处置**之后**该例程**尚未**再跑（`interval:120m`，最后一次仍是立案轮 `2026-12-23T15:34:33.988Z`）
⇒ 「后续记录数应为 0」这一半**现在无法测量**，只能等下一次扫描轮（≈`17:34Z` 之后）。本条 ⛔ 不为此编一个读数，
也不把「载体已刷新」冒充成「复发已证否」。

### ADR-007 dark-axis

- L_D import-graph-check: files=794 edges=2557 valueEdges=2323 typeEdges=234 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本变更只改任务体，未新增/移动/删除任何 import 边）
- L_G 该轴仍暗,理由:本次只做跨机产出者真跑 + 任务体证据落账，未改 `packages/` 依赖结构，未运行 archguard 仪器

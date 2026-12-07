---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-201-07101f58
title: "freshness-refresh: AC-201 evidence is d=184/200 (margin 16, 846.2h old)
  while the delivery face advanced 10 commits in a single recent hour, so the
  remaining 16-commit margin is un"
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
AC-201 evidence is d=184/200 (margin 16, 846.2h old) while the delivery face advanced 10 commits in a single recent hour, so the remaining 16-commit margin is under 2 hours of burst at that rate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796596957910` · ts `2026-12-06T22:42:37.910Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`measureDeliveryFaceDistance`、`coldstart-face`、`develop-deliver-tgz.sh`
- 涉及文件：
- `.quay/goal-freshness-margin.json:1`
- `plugin/freshness-producers.json:148`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run coldstart-face from a host authorized to B and C (both ssh rc=0 here) with --driving-profiles set to a file whose worker-default.model the target gateway accepts

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-201` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:42:37.910Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-201`（routine `freshness-refresh`，runId `freshness-refresh-1796596957910`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-201-07101f58.md`

## Evidence

**处置 = 修掉（⛔ 不是「已注意到」）。** 本任务立案后，派发链的兄弟任务 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-205-4e5274e4` 已从本机真跑 coldstart-face 产出者（2026-12-07T05:52:50Z），同一跑次刷新了 AC-201。本轮**当场复核**该刷新确实落地、且判据能取假（负控制），因此**不再重跑**（d 已 0，重跑只增加 ~20min 跨机成本、不改变任何读数）。

### ① 立案读数复核（⛔ 不引述上一轮；同一实现独立重算）

- `delivery_face.command` 的**同一实现**（cwd = 本任务 worktree；`--from` = 最新 AC-201 载体记录的 build_sha）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from 26d11cfb9586287b38b46ecdf6297ac9f85ac351 --json`
  ⇒ `{"state":"computed","distance":0,"contentCommits":0,"contentMerges":0,"bookkeepingMerges":0,"tip":"3822d73e8d22d6d67cce4b0216b1f764aeaebe38"}`。
- **负控制**（finding 立案时的旧证据 sha）：`--from e823c014ccce21afb344df1f4ca0f438a2f6386f --json`
  ⇒ `{"state":"computed","distance":229,"contentCommits":213,"contentMerges":16}` ≫ K=200 ⇒ 该谓词能取假、不是恒绿（硬规则 4）。
- 载体最新 AC-201 记录 = `.quay/productization-verification.jsonl:461`（逐字）：
  `{"build_sha":"26d11cfb9586287b38b46ecdf6297ac9f85ac351","ts":"2026-12-07T05:52:50Z","ac":"GOAL-009-AC-201","tgz_sha256":"4ef222b5dd1d6abb20531329655a9ab8be71097fcddc8f0b293ac50a630b8c21"}`
- 快照（`.quay/goal-freshness-margin.json` at `2026-12-07T06:16:53Z`）：
  `GOAL-009-AC-201: {"K":200,"d":0,"evidence_age_hours":0.4,"evidence_ts":"2026-12-07T05:52:50Z","margin":200}`。
- 判据侧实跑（`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-214 --json`）：
  `verdict=fail`，`reason="acceptance failed (exit 1) — stale evidence: GOAL-009-AC-207:229/200 (margin -29), GOAL-009-AC-239:234/200 (margin -34)"`
  ⇒ **AC-201 不在 stale 列表中**（d=0/margin=200）；整体 exit 1 由 AC-207/AC-239 两条**别的主体**决定，⛔ 不计入本任务。

### ② 处置结论（可核）

| 量 | 立案时 | 本轮复核 |
|---|---|---|
| AC-201 d | 184 | **0** |
| margin | 16 | **200** |
| 最新证据 ts | 2026-11-01T16:13:19Z（846.2h 旧） | **2026-12-07T05:52:50Z**（0.4h 旧） |

⇒ 修掉。产出者 coldstart-face 的刷新由派发链（兄弟任务 AC-205）执行，⛔ 不是例程代跑（DoD 第 2 条）；finding 的 `--driving-profiles` 前置（目标网关认得的 `worker-default.model`）正是那次运行满足的：取自 B 的 `~/quay-driving-profiles.yml`（135 字节：launcher `claude-fjdac` / model `deepseek-v4-pro-anthropic` / auth `token`）。

### ③ 5b 扫描 / 本任务 ⛔ 未做的事

- 5b（同载体其它适用点）：`coldstart-face` 的其余三个主体同跑次刷新 ⇒ `GOAL-009-AC-203` d=0、`GOAL-009-AC-232` d=0（快照同轮）；`GOAL-009-AC-207` d=229 仍红 —— 它是**别的主体**（`--ac207-e2e` 腿，本轮跑次未带），已有其自己的任务 `gap-routine-freshness-refresh-stale-goal-009-ac-207.md`（status: done），⛔ 不并入本任务。
- ⛔ 未改 `plugin/freshness-producers.json`：`command` / `subjects` / `preconditions` 经本轮逐条复核均成立；把运行史写进该文件违反其头注释声明的单源原则（与 2026-11-01 轮及 AC-205 兄弟任务同结论）。
- ⛔ 未改 K、`goals/`、AC-214/AC-201 的 criterion 或探针阈值。
- ⛔ 未删改载体 `.quay/productization-verification.jsonl` 的任何既有行（只由产出者 transport 追加）。
- ⛔ 本轮未重跑产出者（d 已 0；重跑无新读数）。

- 该轴仍暗,理由：本任务只复核跨机产出者刷新后的 AC-201 新鲜度读数并记录证据，未改 packages/ 依赖结构、未新增/移动/删除模块或 import 边，L_D/L_G 结构读数不因本轮变化。
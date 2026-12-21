---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-93e10a2b
title: "freshness-refresh: AC-239 shares the AC-238 evidence timestamp
  (2026-12-16T08:03:31Z, 112.65h old, d=178 of K=200) and has NO separate
  command — it is produced only by the same upg"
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
AC-239 shares the AC-238 evidence timestamp (2026-12-16T08:03:31Z, 112.65h old, d=178 of K=200) and has NO separate command — it is produced only by the same upgrade-face run with --ac239-e2e, and a run that lands AC-238 but goes PARTIAL leaves AC-239 on this aged record, so the same start-now arithmetic applies

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797814286581` · ts `2026-12-21T00:51:26.581Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`GOAL-009-AC-239`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json`
- `.quay/goal-freshness-margin.json`
- `.quay/productization-verification.jsonl`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B (yale@orangevps.wan.hwang.men) with --verify-upgrade --ac239-e2e and a profile that target host's gateway recognizes

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T00:51:26.581Z

## Evidence

### ① 复核：finding 为真，且用判据/探针共用的【同一实现】重算

- finding 自报（`.quay/routine-findings.jsonl:5038`，`runId=freshness-refresh-1797814286581`，逐字）：`margin: 22`、`verdict: act-now`、rationale 点名旧证据 `2026-12-16T08:03:31Z`（112.65h）。
- 我实测（worktree tip = develop `39ff71b32`）：载体里 `ac == "GOAL-009-AC-239"` 的**倒数第二条**（finding 指的那条陈旧记录）在第 **528** 行，
  `ts=2026-12-16T08:03:31Z`、`build_sha=31f7979e8275b097c598d769a673ef8283cd1da7`、`project_root=/home/yale/quay-verify-upgrade-31f7979e-root`。
- 距离重算（**不是**另写一份 `git rev-list`，就是 `plugin/freshness-producers.json → delivery_face.command` 那一条 argv）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from 31f7979e8275b097c598d769a673ef8283cd1da7 --json`
  ⇒ `state=computed, distance=180`（`180 = 170 non-merge commit(s) touching the delivery face + 10 merge(s) carrying independent content (127 merge(s) proved content-free)`）。
- ⇒ finding 的读数同向复现：`d` 178→180（随 develop 前进单调变宽），`margin` 22→20；窗口仍在，`act-now` 判读成立，⛔ 不是误报。

### ② 处置：唯一刷新路径**已由派发链真跑**（⛔ 不是本会话跑的，⛔ 也不是手写记录）

`_ac239_refresh_shape` (i) 钉死：⛔ 不存在「只刷新 AC-239」的命令，AC-239 的唯一刷新路径是**同一次** upgrade-face 运行（必须**同时**带 `--verify-upgrade` 与 `--ac239-e2e`）。该运行由**同一条派发链**在兄弟任务
`gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18-r20261221T005126Z` 的 worker 会话里真跑（同一 routine run 立案的两个主体，一次运行同时刷两条）：

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
  --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
  --root /data/home/yale/work/quay \
  --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

远端逐字（`.quay/verify-upgrade-remote-B-eab47915.log`）：

```
AC239_EVALUATED=1
AC239_PROJECT_ROOT=/home/yale/quay-verify-upgrade-eab47915-root
AC239_TASK_ID=ac239-subagent-session-id-scan AC239_TASK_CREATED=1 AC239_DRIVERS_STARTED=1
AC239_TASK_STATUS=done AC239_COMMIT_SHA=14c2e58ef57f AC239_GATE_EVENTS=158 AC239_PRODUCED_BY_DRIVER=1
AC239_WRITTEN_THIS_RUN=1 AC239_WRITTEN_ROOT=/home/yale/quay-verify-upgrade-eab47915-root
VERIFY-RC 0
EVIDENCE-LINES 4
```

### ③ 载体新读数 + 配对断言（读**生产载体**，⛔ 不读日志）

`.quay/productization-verification.jsonl`（append-only，**554** 行 / md5 `720cc9759f18d9b4e876ed6f3c24d563`）：

| 量（我实测） | 读数 |
|---|---|
| `GOAL-009-AC-239` 条数 | **15**（最新 = 第 **552** 行，`ts=2026-12-21T01:14:18Z`、`build_sha=eab479153f8cb8035b780da1442c80cdd5c25e14`、`project_root=/home/yale/quay-verify-upgrade-eab47915-root`、`task_status=done`、`commit_sha=14c2e58ef57ff617b9b725ee060d81364811c555`、`gate_events=158`、`produced_by_driver=true`） |
| `GOAL-009-AC-238` 条数 | **21**（最新 = 第 **551** 行，同 `ts` / 同 `project_root` / 同 `build_sha`） |
| 配对断言（⛔ 不只「两行都在」） | `same ts: true` / `same root: true` / `same build_sha: true` ⇒ `UPGRADE-PAIR OK` 在**成功方向**上复现（AC-239 不是 PARTIAL 留下的旧读数） |
| 陈旧记录仍在原位 | 第 **528** 行 `ts=2026-12-16T08:03:31Z`（旧行未被删改） |

### ④ 判据现跑（criterion 本体，⛔ 不是「我看它绿了」）

`2026-12-21T01:59:01Z`，cwd = 主检出（载体所在），
`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-214` ⇒ `verdict: "pass"`、`reason: "acceptance passed (exit 0)"`、
GateEvent `3af74e03-e94e-4425-9a24-67a082b5caf3`，**EXIT=0**。

快照 `.quay/goal-freshness-margin.json`（`at=2026-12-21T01:59:01Z`，criterion 自己写的）：
`k=200`、`producer_latest_ts=2026-12-21T01:14:18Z`，
AC-239 `{"d":1,"K":200,"margin":199,"evidence_ts":"2026-12-21T01:14:18Z","evidence_age_hours":0.74}`（AC-238 逐字相同）。
⇒ AC-239：`d 180 → 1`、`margin 20 → 199`、证据墙钟年龄 `112.65h → 0.74h`。

### ⑤ 负控制（判据仍能取假；转绿⛔ 不来自放宽）

- `QUAY_GOAL009_FRESHNESS_K=0` 重跑同一判据 ⇒ **`EXIT=1`**，逐条点名七条主体，含 `GOAL-009-AC-239:1/0 (margin -1)` ⇒ AC-239 这一条**可被取假**。
- `QUAY_GOAL009_FRESHNESS_K=1` ⇒ **`EXIT=1`**，点名 `GOAL-009-AC-232:121/1`、`GOAL-009-AC-205:121/1`、`GOAL-009-AC-207:121/1`、`GOAL-009-AC-203:121/1`。
- 改前/改后同一实现成对：`distance=180`（旧 `31f7979e…`）→ `distance=1`（新 `eab47915…`）⇒ 转绿来自**新记录**。
- 判据文本与产出者登记面逐字节未变：worktree `git diff --stat develop -- goals/ plugin/freshness-producers.json` **为空**。

### ⑥ 处置结论 + finding 题面那一半（结构风险）可核

**修掉。** AC-239 的证据从 `2026-12-16T08:03:31Z`（112.65h）刷新到 `2026-12-21T01:14:18Z`（0.74h），`d 180 → 1`、`margin 199`，陈旧证据这一条**已经不成立**。

finding 还点名「AC-239 无独立命令、PARTIAL 会把它留在旧读数」—— 按位置复核，**机制在管、失败点可核**：
- (i) 无独立命令：`--ac239-e2e` 在 `develop-deliver-tgz.sh` 里只有两个读数点，都在 `verify_upgrade_mode` 函数体内 ⇒ 单独传不产任何 AC-239 记录（正本 `plugin/freshness-producers.json` 的 `_ac239_refresh_shape` (i)）。
- (ii) 落账发生在判定**之前**：`develop-deliver-tgz.sh:1849` `transport_evidence_append` 先追加整份 evidence，**之后**才跑 `:1859` `check_evidence_completeness` 与 `:1870` `check_upgrade_pairing`；两者只改**退出码**（`:1873` `PARTIAL` + `UPGRADE_PAIR_MISSING=1`），⛔ 不回滚已追加的记录 ⇒ 一次只产 AC-238 的运行会刷新 AC-238 而 AC-239 留在旧读数。
- 判定侧三态可区分（硬规则 3b）：`AC239_EVALUATED=1` 是「四件读数全成立」，⛔ 与「未评估」不同形。
- **本次运行不是 PARTIAL**：`AC239_WRITTEN_THIS_RUN=1` ∧ `UPGRADE-PAIR OK` ∧ `VERIFY-RC 0`，日志中**无** `FAILED` / `PARTIAL` / `UPGRADE_PAIR_MISSING` 行 ⇒ AC-239 被同一次运行写出。

### ⑦ DoD2「探针只立案不执行」的直接读数

- 探针规格自己钉死的边界：`plugin/probes/freshness-refresh.md:32` 逐字 `⛔ **FILE ONLY. DO NOT EXECUTE ANY PRODUCER.**`
- 该轮例程的 `filing-round` 记录（`.quay/routine-findings.jsonl:5039`，`runId=freshness-refresh-1797814286581`）：`remedy_availability: executable`、`filed` 两条、`rejected: []` —— 探针只立案。
- 产出者由**派发链**（兄弟任务 `…-ac-238-08ff4a18-r20261221T005126Z` 的 worker 会话）执行，② 贴出其命令与机械读数；**本会话未运行任何产出者**，只做复核与判据现跑（④/⑤）。

## Dark axis (ADR-007)
- L_D import-graph-check: files=757 edges=2393 valueEdges=2178 typeEdges=215 valueSccs=0 typeSccs=0 reverseEdges=0（worktree tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本轮无代码改动，未新增 import 边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1797814286581`）所描述的问题被复核并处置 —— 复核 = ① 用判据/探针共用的同一实现重算 `distance=180`（旧 `build_sha=31f7979e…`，载体第 528 行 `ts=2026-12-16T08:03:31Z`）；处置 = ② 唯一的刷新路径由派发链真跑（远端 `VERIFY-RC 0`、`AC239_WRITTEN_THIS_RUN=1`）⇒ 载体第 **552** 行新记录 `ts=2026-12-21T01:14:18Z`、`build_sha=eab47915…`；③ 判据 `EXIT=0`、AC-239 `1/200 (margin 199)`、`evidence_age_hours=0.74`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **两者都给**：已刷新（`d 180→1`、`margin 199`，载体 15 条 AC-239 记录，旧第 528 行未动）；且给出机制与失败点（⑥）：AC-239 无独立命令（`_ac239_refresh_shape` (i)）、落账发生在判定之前（`develop-deliver-tgz.sh:1849` 先追加，`:1870` pairing 只改退出码、`:1873` PARTIAL + `UPGRADE_PAIR_MISSING=1`，不回滚）；本次运行**不是** PARTIAL（`AC239_WRITTEN_THIS_RUN=1` ∧ `UPGRADE-PAIR OK` ∧ `VERIFY-RC 0`）。

## DoD
- [x] 上面的判据实跑通过 —— ④ 逐字贴出 `goal gate AC-214` `verdict: pass`（GateEvent `3af74e03…`）+ 快照 AC-239 `d=1 / margin=199 / age 0.74h`；① 给出改前同一判据的 `distance=180`；⑤ 给出 `K=0`（点名 `GOAL-009-AC-239:1/0`）与 `K=1` 两条负控制，以及「判据/登记面逐字节未变」（`git diff --stat develop -- goals/ plugin/freshness-producers.json` 为空），两者合起来证明转绿来自新记录而非放宽。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者由**派发链的 worker 会话**（兄弟任务 `…-ac-238-08ff4a18-r20261221T005126Z`，同一次运行同时刷新 AC-238/AC-239）执行，② 贴出其命令与两处机械读数；`freshness-refresh` 探针该轮职责止于立案（`.quay/routine-findings.jsonl:5039`），本会话未运行任何产出者（⑦）。

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-93e10a2b.md`

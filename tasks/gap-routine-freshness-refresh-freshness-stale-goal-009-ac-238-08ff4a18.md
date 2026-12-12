---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18
title: "freshness-refresh: upgrade-face evidence is 106.11h
  (2026-12-07T23:55:21Z) old with d=169 of K=200 (fresh re-read 10:17Z: d=172,
  margin 28) — 6.7h of the window is already inside o"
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
upgrade-face evidence is 106.11h (2026-12-07T23:55:21Z) old with d=169 of K=200 (fresh re-read 10:17Z: d=172, margin 28) — 6.7h of the window is already inside one producer run (W+I=2.38h at the worst measured 54 content-commits/h).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797070253067` · ts `2026-12-12T10:10:53.067Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`upgrade-face`、`measureDeliveryFaceDistance`、`GOAL-009-AC-238`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:194`
- `.quay/productization-verification.jsonl:481`
- `.quay/goal-freshness-margin.json:1`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on the driver host (ssh to B is authorized, B has 12G free and the aged source exists)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T10:10:53.067Z

## Evidence（本轮 2026-12-12，host B = orangevps；读数全部在 worktree tip = develop `b7f5a92b5` 上取得）

### ① 复核：finding 为真，且用的是判据/探针共用的【同一实现】

- 距离重算（**不是**另写一份 `git rev-list`，就是 `plugin/freshness-producers.json → delivery_face.command` 那一条 argv）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from 665c74b19e1ea64dc3eedcae14c1a704b494c8fe --json`
  ⇒ `state=computed, distance=177`（`177 = 166 non-merge commit(s) touching the delivery face + 11 merge(s) carrying independent content (143 merge(s) proved content-free)`）。
- 改前状态用**同一判据**复现（把载体回退到 08:31:44Z 那次运行之前的 503 行，`head -503`，工作树内副本，⛔ 未动生产载体）：
  `freshness GOAL-009-AC-238: 177/200 (margin 23)` / `GOAL-009-AC-239: 177/200 (margin 23)`，`EXIT=0`。
- filing 当时逐字为 `margin=31`（`.quay/routine-findings.jsonl:4575`），同轮兄弟任务 10:29Z 的独立重算为 `174/200 (margin 26)`，本轮为 `177/200 (margin 23)` —— 同向、随 develop 前进单调变窄，finding 的题面成立。

### ② 处置：唯一刷新路径**已由派发链真跑**（⛔ 不是本任务/例程跑的，⛔ 也不是手写记录）

AC-238 与 AC-239 共用同一条记录，唯一刷新路径是同一次运行（`_ac239_refresh_shape` (i)：⛔ 不存在只刷一个的命令）。该运行由**同一条派发链**在兄弟任务 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-e9e3ca60` 的 worker 会话里真跑：

```
bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
  --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
  --root /data/home/yale/work/quay \
  --driving-profiles <目标主机网关认得的那份 profile>
```

- 远端逐字（`.quay/verify-upgrade-remote-B-ea28153b.log`）：头 `ts=2026-12-12T10:31:44Z`；尾
  `AC238_EVALUATED=1` / `AC238_PROJECT_ROOT=/home/yale/quay-verify-upgrade-ea28153b-root` /
  `AC238_PRE_UPGRADE_RUNTIME_AGE_DAYS=113.48 AC238_RUNTIME_REPLACED=1` /
  `AC239_EVALUATED=1 AC239_TASK_STATUS=done` / `VERIFY-RC 0` / `EVIDENCE-LINES 4`。
- 载体 `.quay/productization-verification.jsonl`：**503 → 507 行**，4 行全部经运输追加，旧行未删改：
  `:504` `GOAL-009-AC-238` `ts=2026-12-12T10:31:44Z` `build_sha=ea28153b0c1a30575f103911b7a379f11adb5dee`
  `project_root=/home/yale/quay-verify-upgrade-ea28153b-root` `runtime_replaced=true` `isolated_copy=true`
  `upgrade_init_rc=0` `taskset_stable=true`；`:505` AC-239 同 `ts`/同 `build_sha`/逐字同 `project_root`
  （`UPGRADE-PAIR OK` 的机械含义）。旧的一对仍在原位：`:481`/`:482`，`ts 2026-12-07T23:55:21Z`。

### ③ 判据改后读数（criterion 本体，⛔ 不是「我看它绿了」）

`2026-12-12T11:27:54Z`，`EXIT=0`：

```
freshness GOAL-009-AC-201: 3/200 (margin 197)
freshness GOAL-009-AC-232: 62/200 (margin 138)
freshness GOAL-009-AC-205: 62/200 (margin 138)
freshness GOAL-009-AC-207: 62/200 (margin 138)
freshness GOAL-009-AC-203: 62/200 (margin 138)
freshness GOAL-009-AC-238: 3/200 (margin 197)
freshness GOAL-009-AC-239: 3/200 (margin 197)
```

- `quay goal gate AC-214`（本 worktree）⇒ `verdict: "pass"`、`reason: "acceptance passed (exit 0)"`、
  GateEvent `cdaf055e-4600-4854-9922-e3a0529d0d64` @ `2026-12-12T11:27:54.741Z`。
- 快照 `.quay/goal-freshness-margin.json`（本 worktree，`at=2026-12-12T11:27:54Z`）：
  `k=200`、`producer_latest_ts=2026-12-12T10:31:44Z`，
  AC-238 `{"d":3,"K":200,"margin":197,"evidence_ts":"2026-12-12T10:31:44Z","evidence_age_hours":0.94}`。
  生产检出同一份快照在 `11:22:49Z` 给出同一读数（`d=3 / margin=197 / age 0.85h`）。
- ⇒ AC-238：`d 177 → 3`、`margin 23 → 197`、证据墙钟年龄 `106.6h → 0.94h`。

### ④ 负控制（判据仍能取假；转绿⛔ 不来自放宽）

- `QUAY_GOAL009_FRESHNESS_K=1` 重跑同一判据 ⇒ **`EXIT=1`**，逐条点名七条主体，含
  `stale evidence: … GOAL-009-AC-238:3/1 (margin -2), GOAL-009-AC-239:3/1 (margin -2)`。
- 改前/改后同一实现成对：`177/200 (margin 23)` → `3/200 (margin 197)`（①/③），转绿来自**新记录**，⛔ 不来自改判据。
- 判据文本与产出者登记面逐字节未变：worktree `git diff --stat develop -- goals/ plugin/freshness-producers.json` **为空**。
- 负控制后已用默认 `K=200` 重跑一次把快照恢复（快照是 best-effort 写，gitignored）。

### ⑤ 处置结论：「已有机制在管」，失败点是**写死可核**的那一步

- **机制在管**：探针 ② 的阈值是 `threshold = (W+I)×R/K`（`plugin/probes/freshness-refresh.md`），
  `W=0.38`（`producers[].wallclock_hours`）、`I=2h`（`.quay/config.yml` 的 `interval:120m`）、`R=54 c/h`（实测最坏小时）、`K=200`
  ⇒ `0.6426`。本轮三次观测的 `margin/K`：`60/200=0.30`、`54/200=0.27`、`31/200=0.155`，**三次都低于阈值 ⇒ 探针每轮都正确开火**。
- **失败在哪一步**：开火之后的**立案闸**。同一 subject 连续两轮被 routine 级 rate 闸拒掉，逐字：
  - `2026-12-11T16:15:30.194Z`（runId `freshness-refresh-1797005730194`，`margin=60`）→
    `rejected: rate: 3 routine-filed tasks this window ≥ cap 3 (subject recurrence: 2 round(s))`
  - `2026-12-12T03:25:57.912Z`（runId `freshness-refresh-1797045957912`，`margin=54`）→
    同一条 `rate:` 拒绝（`subject recurrence: 3 round(s)`）
  - `2026-12-12T10:10:53.067Z`（runId `freshness-refresh-1797070253067`，`margin=31`）→ `filed`
  （cap 来源：`plugin/scripts/driver-config.ts` `DEFAULT_ROUTINE_QUOTA_K=3` / `DEFAULT_ROUTINE_QUOTA_WINDOW_MS=24h`；
  gate 分支 `plugin/scripts/routine-file-gate.ts:538`。）
- **这一形态不会升级到人可见通道，原因也是写死的**：`repeat-rejection` 升级（`routine-file-gate.ts:467/494`）的谓词要求
  `margin < 0`；本轮两轮被拒时 margin 是 `+60`/`+54` ⇒ 判为「限流策略按设计工作」，只落 `rejected` 行。
  ⇒ 结论逐字：**探针每轮都正确开火；阻塞发生在立案闸的 routine 级 rate cap（3/24h）上，持续约 18h，期间 margin 60→54→31；
  升级通道的 `margin<0` 谓词使这一「正 margin 但已低于探针阈值」的形态静默。**
- **本轮没有丢掉窗口的实测依据**：立案 `10:10:53Z` → 记录 `10:31:44Z`（21min），期间 develop 只前进 3 个交付面提交，
  最大距离 `177 < K=200` ⇒ 窗口未关闭。
- **产出者登记面逐项复核（`plugin/freshness-producers.json`，⛔ 未改）**：`command` 与实际执行同形（`--verify-upgrade` +
  `--upgrade-source` + `--ac239-e2e` + `--hosts B` + `--force` + `--root` + `--driving-profiles`）；
  `subjects` 两条本轮都落账；`_aged_source` 的 `runtime_age_days=113.48` / `isolated_copy:true` 成立。
  **`wallclock_hours=0.38` 的复测**：这次运行远端头 `ts=10:31:44Z` 到本地日志末次写入 `11:20:16Z` ⇒ **48m32s = 0.81h**
  （与字段自述的 09-17 测法「头 ts → 末行写入」同法）。它**不是本轮 binding 约束**：三次开火时 `margin/K` 在
  `W=0.38` 与 `W=0.81` 两种取值下都低于阈值（`0.30/0.27/0.155 < 0.6426/0.759`）。
  ⇒ 该样本记在这里供下一次 re-measurement（字段自述「0.38 是 floor，不是settled constant」），⛔ 不把运行史写进单一真相源文件。

## Dark axis (ADR-007)
- L_D import-graph-check: files=679 edges=2029 valueEdges=1860 typeEdges=169 valueSccs=0 typeSccs=0 reverseEdges=0（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本轮无代码改动，未新增 import 边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1797070253067`）所描述的问题被复核并处置 —— 复核 = ① 用判据/探针共用的同一实现重算 `distance=177`，并用改前 503 行载体复现 `177/200 (margin 23)`；处置 = ② 唯一的刷新路径由派发链真跑（远端 `VERIFY-RC 0`、`AC238_EVALUATED=1`）⇒ 载体 `:504` 新记录 `ts=2026-12-12T10:31:44Z`、`build_sha=ea28153b…`；③ 判据 `EXIT=0`、AC-238 `3/200 (margin 197)`、`evidence_age_hours=0.94`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **两者都给**：已刷新（`d 177→3`、`margin 23→197`，载体 503→507 行，旧 `:481` 未动）；且给出机制与失败点（⑤）：探针阈值 `(W+I)R/K=0.6426` 三次都正确开火，阻塞在 routine 级 rate cap（`rate: 3 routine-filed tasks this window ≥ cap 3`，`routine-file-gate.ts:538`，cap=3/24h）持续两轮；`repeat-rejection` 升级要求 `margin<0`，而本轮 margin 为 `+60/+54` ⇒ 静默。窗口未关闭的实测：立案→记录 21min、最大 `d=177 < K=200`。

## DoD
- [x] 上面的判据实跑通过 —— ③ 逐字贴出改后七行 freshness + `EXIT=0` + `goal gate AC-214` `verdict: pass`（GateEvent `cdaf055e…`）；① 给出改前同一判据的 `177/200 (margin 23)`；④ 给出 `K=1` 负控制（`EXIT=1`、七条主体逐条点名）与「判据/登记面逐字节未变」（`git diff --stat develop -- goals/ plugin/freshness-producers.json` 为空），两者合起来证明转绿来自新记录而非放宽。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者由**派发链的 worker 会话**（兄弟任务 `…-ac-239-e9e3ca60`，同一次运行同时刷新 AC-238/AC-239）执行，② 贴出其命令与两处机械读数；`freshness-refresh` 探针该轮职责止于立案（`.quay/routine-findings.jsonl:4575`/`:4577`），本会话未运行任何产出者。

## Touches
- `plugin/freshness-producers.json`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18.md`
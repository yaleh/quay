---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-e9e3ca60
title: "freshness-refresh: AC-239 shares the 2026-12-07T23:55:21Z upgrade-face
  record (d=169, margin 31); its only refresh path is the same run, and a
  PARTIAL run refreshes AC-238 while le"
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
AC-239 shares the 2026-12-07T23:55:21Z upgrade-face record (d=169, margin 31); its only refresh path is the same run, and a PARTIAL run refreshes AC-238 while leaving AC-239 on the old reading.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797070253067` · ts `2026-12-12T10:10:53.067Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`step_upgrade_drive_continue`、`GOAL-009-AC-239`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:195`
- `.quay/productization-verification.jsonl:482`
- `.quay/goal-freshness-margin.json:1`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on the driver host with BOTH --verify-upgrade and --ac239-e2e (AC-239 has no standalone command); read VERIFY-RC and the carrier, not the log

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T10:10:53.067Z

## Evidence（本轮，2026-12-12，host B = orangevps）

### ① 复核：finding 为真，方向已由【同一实现】独立复现

- 距离重算（判据与探针共用的那一条实现，⛔ 不另写一份）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from 665c74b19e1ea64dc3eedcae14c1a704b494c8fe --json`
  ⇒ `state=computed, distance=174`（`contentCommits=163` + `contentMerges=11`；`bookkeepingMerges=138` 已证内容为空），tip `ea28153b0`。
- AC-214 criterion 改前干跑（`2026-12-12T10:29Z`，主检出）：`EXIT=0`，逐字
  `freshness GOAL-009-AC-238: 174/200 (margin 26)` / `freshness GOAL-009-AC-239: 174/200 (margin 26)`；
  两条的 `evidence_ts` 同为 `2026-12-07T23:55:21Z`（age `106.57h`）。
- ⇒ 与 finding 同向：`d` 169→174、`margin` 31→26，且**两个主体落在同一条记录上**（这正是 finding 的题面）。

### ② 处置：唯一的刷新路径**真跑**（两个 flag 同时传，⛔ 不存在只刷 AC-239 的命令）

```
$ bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml

develop-deliver: develop tip = ea28153b0c1a
develop-deliver: B (orangevps.wan.hwang.men) remote stdout persisted → .quay/verify-upgrade-remote-B-ea28153b.log (rc=0)
EVIDENCE-TRANSPORT appended=4 carrier=.quay/productization-verification.jsonl
develop-deliver: evidence-completeness COMPLETE present=2
develop-deliver: upgrade-pairing UPGRADE-PAIR OK host=orangevps roots=/home/yale/quay-verify-upgrade-ea28153b-root
develop-deliver: --verify-upgrade OK
```

远端逐字（`.quay/verify-upgrade-remote-B-ea28153b.log`）：

```
VERIFY-RC 0
AC239_EVALUATED=1
AC239_PROJECT_ROOT=/home/yale/quay-verify-upgrade-ea28153b-root
AC239_TASK_ID=ac239-subagent-session-id-scan AC239_TASK_CREATED=1 AC239_DRIVERS_STARTED=1
AC239_TASK_STATUS=done AC239_COMMIT_SHA=dd66e755cdcc AC239_GATE_EVENTS=159 AC239_PRODUCED_BY_DRIVER=1
AC239_WRITTEN_THIS_RUN=1 AC239_WRITTEN_ROOT=/home/yale/quay-verify-upgrade-ea28153b-root
```

⚠️ 该次运行为后台 nohup 派发，**未直接捕获进程退出码** —— 退出形态以上面两处机械读数为准
（`evidence-completeness COMPLETE present=2` ∧ `UPGRADE-PAIR OK` ∧ 远端 `VERIFY-RC 0`，日志中**无** `FAILED` / `PARTIAL` / `UPGRADE_PAIR_MISSING` 行），⛔ 不以「我跑过了」代替。

### ③ 载体新读数（读**生产载体**，⛔ 不读日志）

- `.quay/productization-verification.jsonl`：**503 → 507 行**，4 行全部由 `transport_evidence_append` 追加，
  既有行未被删/改（旧的一对仍在原位：`:481` AC-238 / `:482` AC-239，`ts 2026-12-07T23:55:21Z`、`build_sha 665c74b1`）。
- `:504` `GOAL-009-AC-238`：`ts=2026-12-12T10:31:44Z`、`build_sha=ea28153b0c1a30575f103911b7a379f11adb5dee`、
  `project_root=/home/yale/quay-verify-upgrade-ea28153b-root`、`runtime_replaced=true`、`isolated_copy=true`、`upgrade_init_rc=0`。
- `:505` `GOAL-009-AC-239`：**同一个** `ts` / **同一个** `build_sha` / **逐字相同的** `project_root`，
  `task_id=ac239-subagent-session-id-scan`、`task_status=done`、`commit_sha=dd66e755cdcc5eaab3a0647cfeaafae5ac5241c5`、
  `commit_files=["internal/version/ldflags_test.go"]`、`gate_events=159`、`produced_by_driver=true`。
- `:506` AC88、`:507` GOAL-009-AC-201 由同一次运行按设计一并刷新。
- ⇒ 这就是 `UPGRADE-PAIR OK` 的机械含义：AC-238 与 AC-239 在**同一个 `project_root`** 上成对落账 ——— ⛔ 手写记录、⛔ 搬运旧记录一律没有发生在本轮（4 行都有运输行对应）。

### ④ 判据改后读数（criterion 本体，⛔ 不是「我看它绿了」）

`2026-12-12T11:20:53Z` 快照，`EXIT=0`：

```
freshness GOAL-009-AC-238: 3/200 (margin 197)
freshness GOAL-009-AC-239: 3/200 (margin 197)
```

`.quay/goal-freshness-margin.json`：`k=200`、`producer_latest_ts=2026-12-12T10:31:44Z`，
AC-239 `{"d": 3, "K": 200, "margin": 197, "evidence_ts": "2026-12-12T10:31:44Z", "evidence_age_hours": 0.82}`
（其余五个主体 margin 138–197，全部为正）。
`goal-store gate AC-214 --root .` ⇒ `verdict: "pass"`（`reason: "acceptance passed (exit 0)"`，`2026-12-12T11:21:18.100Z`）。

⇒ AC-239：`d 174 → 3`、`margin 26 → 197`、证据墙钟年龄 `106.57h → 0.82h`。

### ⑤ 负控制（判据仍能取假，且转绿⛔ 不来自放宽）

- `QUAY_GOAL009_FRESHNESS_K=1` 重跑 criterion ⇒ **`EXIT=1`**，stderr 逐条点名七条主体，含
  `stale evidence: … GOAL-009-AC-238:3/1 (margin -2), GOAL-009-AC-239:3/1 (margin -2)` —— 判据仍可被取假。
- 判据文本**逐字节未变**：`git diff --stat -- goals/ plugin/freshness-producers.json` **为空** ⇒ 转绿不可能来自改判据。
- 负控制后已用默认 `K=200` 重跑一次把快照恢复为 `k=200`（快照是 best-effort 写，gitignored）。

### ⑥ finding 点名的「一次 PARTIAL 只刷新 AC-238、AC-239 留在旧读数」这一形态：**已有机制在管，且失败在哪一步是写死的**

`plugin/freshness-producers.json` 的 `_ac239_refresh_shape` (i)/(ii) 已逐字写明；本轮按位置复核：

- **(i) 无独立命令**：⑦b 的调用点嵌在 `UPGRADE_EXISTING=1` 之内，`--ac239-e2e` 单独传不产任何 AC-239 记录。
  本轮按 `producers[].command` 同形执行（`--verify-upgrade` 与 `--ac239-e2e` **同时**传），这是唯一刷新路径。
- **(ii) 运输发生在判定之前**：`transport_evidence_append` 先追加，之后才跑 `check_evidence_completeness` /
  `check_upgrade_pairing`；这两个判定**只改退出码**（rc=2 = PARTIAL），⛔ 不回滚已追加的行 ⇒ 出现「AC-238 变新、AC-239 仍旧」。
  **失败在哪一步是写死的、可区分的**：`evidence-completeness rc=2 missing=GOAL-009-AC-239` +
  `upgrade-pairing rc=2 UPGRADE_PAIR_MISSING=1`（硬规则 3b：PARTIAL 与「实现失败」不同形，也与 COMPLETE 不同形）。
- **该形态不会静默**：AC-214 判据按**每个主体各自的** `build_sha` 独立算距离（本轮改前两条都 `174` 是因为它们
  共用一条记录；一旦只刷新 AC-238，两者会**分裂**，AC-239 自己随 develop 前进转红），且 `freshness-refresh` 探针
  是**按主体**立 finding 的（本轮 AC-238/AC-239 就是两条独立 finding、两个独立任务）。
- 本轮**没有撞到** PARTIAL（见 ② 的三处读数）。曾经制造 PARTIAL 的那个阻塞缺陷（2026-12-07 修的 ⑦b ①b）仍在位，
  且本轮**被实际执行到**：远端 `[⑦b] target-profiles: WARNING — could not commit .quay/profiles.yml; driver
  activation will refuse the dirty tracked tree` → `[⑦b] tracked-tree prep: committed (dirty before=4, after=0)`
  → `[⑦b] driver start: promotion rc=0 worker rc=0 started=1 (tracked-tree prep=committed)`。

### ⑦ `plugin/freshness-producers.json` 逐项复核 —— **未改**（理由在末条）

- `producers[upgrade-face].command`：与实际执行同形（`--verify-upgrade` + `--upgrade-source` + `--ac239-e2e`
  + `--hosts B` + `--force` + `--root <main-checkout>` + `--driving-profiles <目标网关认得的 profile>`）✅
- `subjects: ["GOAL-009-AC-238", "GOAL-009-AC-239"]`：本轮**两条都落账**，与声明一致 ✅
- `_aged_source` 前置：`runtime_age_days=113.48`、`isolated_copy: true`、`upgrade_source=/home/yale/work/meta-cc-aged-ac238-copy` ✅
- `_ac239_refresh_shape` / `preconditions` 的「无独立命令」「两侧判定只改退出码」等逐条与本次按位置的读数一致 ✅
- ⛔ **不改**：该文件的自述原则是「运行史不进此文件」（单一真相源）；本轮没有任何一条声明被实测证伪，
  把「这次跑成功了」写进去反而制造第二个真相源，也会让 `plugin/test/freshness-distance-counting.test.mjs`
  一类钉住该文件的测试需要同步改。⇒ 复核结论是**正确、无需变更**，不是「已注意到」。

## Dark axis (ADR-007)
- L_D import-graph-check: files=678 edges=2026 valueEdges=1857 typeEdges=169 valueSccs=0 typeSccs=0 reverseEdges=0（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本轮无代码改动，未新增任何 import 边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1797070253067`）所描述的问题被复核并处置 —— 复核 = ① 同一实现独立重算复现同向老化（`665c74b1…` ⇒ `distance=174`；criterion 改前 `174/200 (margin 26)`、`evidence_age 106.57h`、两条 `evidence_ts` 相同）；处置 = ② 按登记面 `producers[].command` **真跑** upgrade-face（`--verify-upgrade` + `--ac239-e2e` 同传）⇒ `VERIFY-RC 0` / `UPGRADE-PAIR OK` → ③ 载体 `:504`/`:505` 在同一 `project_root` 上成对落账 → ④ 判据 `EXIT=0`、AC-239 `d=3 / margin=197`、`evidence_age_hours=0.82`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **两者都给**：本轮**已刷新**（`d 174→3`、`margin 26→197`，载体 503→507 行，四行全部经 `transport_evidence_append` 追加，旧行未动）；而 finding 点名的「PARTIAL 只刷新 AC-238、AC-239 留旧读数」这一**耦合成因**是**已有机制在管**的：`_ac239_refresh_shape` (i)/(ii) 逐字写明「无独立命令」与「先运输后判定、判定只改退出码」，失败点写死为 `evidence-completeness rc=2 missing=GOAL-009-AC-239` + `upgrade-pairing rc=2 UPGRADE_PAIR_MISSING=1`，且 AC-214 判据**按主体独立**算距离、探针**按主体独立**立案 ⇒ 该形态不会静默。本轮未撞到 PARTIAL（②⑥ 逐字）。

## DoD
- [x] 上面的判据实跑通过 —— ④ 逐字贴出改后七行 freshness + `CRITERION_EXIT=0` + `goal gate AC-214` `verdict: pass`；① 给出改前同一判据的 `EXIT=0` 读数；⑤ 给出 `K=1` 负控制（`EXIT=1`、七条主体逐条点名）与「判据文本逐字节未变」（`git diff --stat -- goals/ plugin/freshness-producers.json` 空），两条合起来证明转绿不是来自放宽判据。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者由**本任务的派发链 worker**（本会话）执行（② 的命令与两处机械读数）；探针该轮的职责止于立案，其记录见 `.quay/routine-findings.jsonl` 的 `kind=finding` 行。

## Touches
- `plugin/freshness-producers.json`
- `goals/AC-214-交付证据必须新鲜-四条载体型判据不得-一旦转绿即永久绿.md`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-e9e3ca60.md`
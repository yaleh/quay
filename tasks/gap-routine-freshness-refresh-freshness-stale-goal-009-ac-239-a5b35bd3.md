---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-a5b35bd3
title: "freshness-refresh: AC-239 has no separate command — it is produced by
  the same upgrade-face run as AC-238, so it ages on the same clock (same
  evidence record 2026-12-21T01:14:18Z, "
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
AC-239 has no separate command — it is produced by the same upgrade-face run as AC-238, so it ages on the same clock (same evidence record 2026-12-21T01:14:18Z, same build eab47915, live d=181 ⇒ margin 19 = 9.5% of K vs 10.7% threshold), and it carries strictly MORE preconditions than AC-238, so starting it late is worse.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798475590566` · ts `2026-12-28T16:33:10.566Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`step_upgrade_drive_continue`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `plugin/freshness-producers.json:196`
- `.quay/productization-verification.jsonl:552`
- `.quay/goal-freshness-margin.json:1`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on host B (yale@orangevps.wan.hwang.men); AC-239 only lands if the same run also satisfies --ac239-e2e, a configured profiles triplet, a resolvable go toolchain and a non-divergent develop baseline on the upgraded copy.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T16:33:10.566Z

## Evidence（本轮 2026-12-28，host B = orangevps.wan.hwang.men）

### ① 复核：finding 为真，由**同一实现**独立重算复现

- 距离重算（判据/探针共用的那一条实现，⛔ 不另写一份）：
  `node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts --delivery-face-distance --from eab479153f8cb8035b780da1442c80cdd5c25e14 --json`
  ⇒ `state=computed, distance=181`，逐字
  `181 = 173 non-merge commit(s) touching the delivery face + 8 merge(s) carrying independent content (102 merge(s) proved content-free: tree identical to the parents' clean auto-merge) over eab47915…develop`，tip `8e0dfa5e7` —— 与 finding 记的 `d=181 / margin 19` **逐数一致**。
- AC-214 判据改前干跑（`2026-12-28T16:54:40Z`，主检出亲手跑；命令与读数见 ④）：
  `GOAL-009-AC-238 {"K":200,"d":185,"margin":15,"evidence_ts":"2026-12-21T01:14:18Z","evidence_age_hours":183.67}`、
  `GOAL-009-AC-239 {同上|d=185|margin=15}`。
  两条**逐字段相同** —— 这就是 finding 题面「same clock / 同一条证据记录」的机械形态。
- `d` 181→185 的 `+4` 是同一实现的两次读数之间 develop 前进了 4 个交付面提交（`8e0dfa5e7` → `98710d3f8`），方向相同，⛔ 不是 finding 写错数。
- 阈值代入（探针 ② 的公式，`I` 取该 routine 的触发间隔）：`margin/K = 15/200 = 7.5% ≤ THRESHOLD` ⇒ 该 filed 行为有一手读数支撑，⛔ 不是「已注意到」。

### ② 处置：唯一刷新路径**真跑**（`--verify-upgrade` 与 `--ac239-e2e` 同时传，⛔ 不存在只刷 AC-239 的命令）

命令与 `plugin/freshness-producers.json` 的 `producers[upgrade-face].command` 同形（占位符按本轮填实）：

```
$ bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

本地日志（`.quay/ac239-freshness-producer-run.log`，逐字）：

```
develop-deliver: develop tip = 98710d3f8ab5 (…)
  → …/quay-0.40.0-dev.tgz  → …/quay-native-0.40.0-dev.tgz
develop-deliver: B (orangevps.wan.hwang.men) remote stdout persisted → /data/home/yale/work/quay/.quay/verify-upgrade-remote-B-98710d3f.log (rc=0)
EVIDENCE-TRANSPORT appended=4 carrier=/data/home/yale/work/quay/.quay/productization-verification.jsonl
develop-deliver: evidence-completeness COMPLETE present=2
develop-deliver: upgrade-pairing UPGRADE-PAIR OK host=orangevps roots=/home/yale/quay-verify-upgrade-98710d3f-root
develop-deliver: --verify-upgrade OK
```

远端逐字（`.quay/verify-upgrade-remote-B-98710d3f.log`，⑦b 段的**每一条前置各自的取值**，⛔ 没有一条是「读不懂也放行」）：

```
[⑦b] target-profiles: configured (launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token)
[⑦b] go toolchain: /home/yale/go-sdk/bin (go version go1.24.4 linux/amd64)
[⑦b] landing-baseline pre-flight: state=compatible (delivered init --dry-run rc=0)
[⑦b] tracked-tree prep: committed (dirty before=4, after=0)
[⑦b] driver start: promotion rc=0 worker rc=0 started=1 (tracked-tree prep=committed)
AC239_EVALUATED=1
AC239_PROJECT_ROOT=/home/yale/quay-verify-upgrade-98710d3f-root
AC239_TASK_ID=ac239-subagent-session-id-scan AC239_TASK_CREATED=1 AC239_DRIVERS_STARTED=1
AC239_PROFILES_STATUS=configured  AC239_TOOLCHAIN_STATUS=resolved  AC239_BASELINE_STATUS=compatible
AC239_TASK_STATUS=done AC239_COMMIT_SHA=95e6b4cee955 AC239_GATE_EVENTS=161 AC239_PRODUCED_BY_DRIVER=1
AC239_WRITTEN_THIS_RUN=1 AC239_WRITTEN_ROOT=/home/yale/quay-verify-upgrade-98710d3f-root
VERIFY-RC 0
```

- 端到端 **41m56s**（日志 16:45:02Z 首写到 17:26:58Z 末行；远端 ⑦b 之前，隔离副本先驱动了它自己的 DIR 待办，42 分钟里约 35 分钟是等 AC-239 任务被派到）。

### ③ 载体新读数（读**生产载体**，⛔ 不读日志）

- `/data/home/yale/work/quay/.quay/productization-verification.jsonl`：**564 → 568 行**，4 行全部由 `transport_evidence_append` 追加，旧行未删/改（`:552` 的旧 AC-239 记录仍在原位）。
- 新增 `GOAL-009-AC-238`：`ts=2026-12-28T16:48:21Z`、`build_sha=98710d3f8ab5…`、`project_root=/home/yale/quay-verify-upgrade-98710d3f-root`、`runtime_replaced=true`、`isolated_copy=true`。
- 新增 `GOAL-009-AC-239`：**同一个 `ts` / 同一个 `build_sha` / 逐字相同的 `project_root`**，`task_id=ac239-subagent-session-id-scan`、`task_status=done`、`commit_sha=95e6b4cee955…`、`gate_events=161`、`produced_by_driver=true`。
- ⇒ `UPGRADE-PAIR OK` 的机械含义即此：AC-238 与 AC-239 在**同一个 `project_root`** 上成对落账，⛔ 无手写记录、⛔ 无旧记录搬运（4 行都有同一次运行的运输行对应）。

### ④ 判据改后读数（criterion 本体 + 可被取假的控制，⛔ 不是「我看它绿了」）

```
$ node packages/quay/bin/quay.js goal gate AC-214 --root /data/home/yale/work/quay
verdict: pass    reason: acceptance passed (exit 0)        (2026-12-28T17:27:24.XXXZ)
```

`.quay/goal-freshness-margin.json`（`at 2026-12-28T17:27:24Z`，`k=200`，`producer_latest_ts=2026-12-28T16:48:21Z`）：

```
GOAL-009-AC-238 {"K":200,"d":4,"margin":196,"evidence_ts":"2026-12-28T16:48:21Z","evidence_age_hours":0.65}
GOAL-009-AC-239 {"K":200,"d":4,"margin":196,"evidence_ts":"2026-12-28T16:48:21Z","evidence_age_hours":0.65}
```

⇒ AC-239：`d 185 → 4`、`margin 15 → 196`、`evidence_age_hours 183.67 → 0.65`。

- **负控制（判据仍能取假）**：`QUAY_GOAL009_FRESHNESS_K=1` 重跑同一判据 ⇒ `verdict: fail / acceptance failed (exit 1) — stale evidence: … GOAL-009-AC-238:4/1 (margin -3), GOAL-009-AC-239:4/1 (margin -3)`；随后用默认 `K=200` 重跑一次把快照恢复成 `k=200`（快照 best-effort 写、gitignored）。
- **⛔ 判据不是被我放宽的**：`git diff develop -- goals/` **为空**（criterion 文本逐字节未变）；本轮 `plugin/freshness-producers.json` 只改了两行（见 ⑥），而 AC-214 criterion 正文对 `wallclock` 的引用数为 **0**（`grep -c wallclock goals/AC-214*.md` ⇒ `0`）⇒ 它读的是 `delivery_face.command` 算出的距离，**与这次改动无关**，转绿不可能来自放宽。

### ⑤ finding 点名的耦合成因：**已有机制在管，失败在哪一步是写死的**

- **(i) 无独立命令**：⑦b 的调用点 `verify-deliver-coldstart.sh` 嵌在 `UPGRADE_EXISTING=1` 之内，`--ac239-e2e` 单独传不产任何 AC-239 记录（`plugin/freshness-producers.json` 的 `_ac239_refresh_shape` (i)，本轮按位置复核仍成立）。
- **(ii) 先运输后判定**：`transport_evidence_append` 先追加、之后才跑 `check_evidence_completeness` / `check_upgrade_pairing`，这两个判定**只改退出码** ⇒ 一次只产出 AC-238 的运行会刷新 AC-238 而把 AC-239 留在旧读数。**失败点可区分、⛔ 不与「没跑」同形**：`evidence-completeness rc=2 missing=GOAL-009-AC-239` + `upgrade-pairing rc=2 UPGRADE_PAIR_MISSING=1`（本轮未撞到：`COMPLETE present=2` + `UPGRADE-PAIR OK`）。
- **该形态不会静默**：AC-214 判据按**每个主体各自的 `build_sha`** 独立算距离（今天两条相同，只因它们共用一条记录；一旦只刷新 AC-238 就会**分裂**），且本 routine **按主体**立案（AC-238/AC-239 就是两条独立 finding、两个独立任务）。
- ⑦b 的每条前置都有自己的**可区分取值**（本轮全部落在「成立」侧，逐字见 ②）：`profiles: configured|not-evaluated`、`toolchain: resolved|go-absent`、`baseline: compatible|divergent|absent|unreadable`、`task: done|…`、`WRITTEN_THIS_RUN: 1|0`。

### ⑥ `plugin/freshness-producers.json`（Touches 内）逐项复核 —— 本轮**有且只有一处**改动

- `producers[upgrade-face].command`：与本轮**实际执行同形**（`--verify-upgrade` + `--upgrade-source` + `--ac239-e2e` + `--hosts B` + `--force` + `--root <main-checkout>` + `--driving-profiles <目标网关认得的 profile>`）✅
- `subjects: ["GOAL-009-AC-238","GOAL-009-AC-239"]`：本轮**两条都落账**，与声明一致 ✅
- `preconditions` / `_ac239_refresh_shape` / `_aged_source`（`runtime_age_days`、`isolated_copy:true`、`upgrade_source=/home/yale/work/meta-cc-aged-ac238-copy`）：逐条与本次按位置的读数一致 ✅
- **改动**：`wallclock_hours` `0.38 → 0.7`，并在 `_wallclock_measured` 末尾追加本轮实测段。理由不是「这次跑成功了」：该字段是该文件声明式参数中**参与探针阈值运算**的量（`THRESHOLD_fraction = (W + I)·R/K`），而本轮 41m56s 是**第一个超过 0.38 的实测样本** ⇒ 按文件自己的方向规则（W 偏小＝晚立案＝丢窗口，W 偏大＝早立案＝轻微噪声），0.38 已不再是上界，必须上抬；同时写明「约 35 分钟耗在隔离副本自己的 DIR 待办上」「⛔ 不是 settled 值，继续重测」。

## Dark axis (ADR-007)
- L_D import-graph-check: files=828 edges=2738 valueEdges=2495 typeEdges=243 valueSccs=0 typeSccs=0 reverseEdges=0（本任务分支 tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，`verdict.ok=true`；本轮只改一个 JSON 数值字段，未新增任何 import 边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1798475590566`）所描述的问题被复核并处置 —— 复核 = ① 同一实现独立重算复现同向老化（`--delivery-face-distance --from eab47915…` ⇒ `distance=181`，与 finding 逐数一致；criterion 改前 `d=185 / margin 15 / evidence_age 183.67h`，AC-238 与 AC-239 逐字段相同）；处置 = ② 按登记面 `producers[].command` **真跑** upgrade-face（`--verify-upgrade` + `--ac239-e2e` 同传，`VERIFY-RC 0` / `UPGRADE-PAIR OK`）→ ③ 载体 `564→568` 行、两条在同一 `project_root` 上成对落账 → ④ 判据 `EXIT=0`、AC-239 `d=4 / margin=196 / evidence_age=0.65h`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **两者都给**：本轮**已刷新**（`d 185→4`、`margin 15→196`，载体 564→568 行，四行全部经 `transport_evidence_append` 追加、旧行未动，④）；而 finding 点名的「一次 PARTIAL 只刷新 AC-238、AC-239 留旧读数」这一**耦合成因**是**已有机制在管**的，失败点写死为 `evidence-completeness rc=2 missing=GOAL-009-AC-239` + `upgrade-pairing rc=2 UPGRADE_PAIR_MISSING=1`（⑤，`_ac239_refresh_shape` (i)(ii) 逐字），且 AC-214 判据**按主体独立**算距离、本 routine **按主体**立案 ⇒ 该形态不会静默。此外 ⑥ 把本轮唯一发现的声明式缺陷（`wallclock_hours` 被实际测量超出）修掉。

## DoD
- [x] 上面的判据实跑通过 —— ④ 逐字贴出 `goal gate AC-214` `verdict: pass (exit 0)` 与改后 `AC-239 d=4 / margin=196 / evidence_age_hours=0.65`；① 给出同一判据改前读数（`d=185 / margin=15 / 183.67h`）；④ 另给 `K=1` 负控制（`verdict: fail`，逐条点名到 `GOAL-009-AC-239:4/1 (margin -3)`）与「criterion 正文逐字节未变」+「criterion 不读 `wallclock`（命中 0）」两条，合起来证明转绿不是来自放宽。③ 的读数取自**生产载体**，⛔ 不取自日志或临时副本。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者由**本任务的派发链 worker**（本会话）执行（② 的逐字命令与本地/远端两处机械读数）；该轮探针的职责止于立案，其 `kind=finding` + `kind=scan-round` 记录见 `.quay/routine-findings.jsonl`，载体里**没有**任何由探针写入的 AC-238/AC-239 行（新增 4 行全部来自本次产出的 `transport_evidence_append`）。

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-a5b35bd3.md`
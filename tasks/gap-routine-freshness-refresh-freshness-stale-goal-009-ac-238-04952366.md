---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-04952366
title: "freshness-refresh: AC-238's newest carrier record is
  .quay/productization-verification.jsonl:565 at 2026-12-28T16:48:21Z and the
  declared delivery-face implementation recomputes d="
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
AC-238's newest carrier record is .quay/productization-verification.jsonl:565 at 2026-12-28T16:48:21Z and the declared delivery-face implementation recomputes d=174 to tip 52d2c8ca (margin 26 of K=200 = 0.13), below the upgrade-face threshold 0.162 built from the measured 12 c/h worst hourly bucket.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798845456966` · ts `2027-01-01T23:17:36.966Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`upgrade-face`、`deliveryFaceDistance`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json`
- `plugin/scripts/freshness-producer-coverage-check.ts:406`
- `.quay/goal-freshness-margin.json`
- `.quay/productization-verification.jsonl:565`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Re-run upgrade-face from a host authorized to B: bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade --upgrade-source <aged-third-party-project> --ac239-e2e --hosts B --force --root <main-checkout> --driving-profiles <profile-the-target-host-gateway-serves>

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T23:17:36.966Z

## Disposition

**结论（一句话）**：finding **复核成立且已恶化**（同一实现按同一 build 复算，`d` 从立案时的 174 走到 **191** ⇒ `margin 9/200 = 0.045`，远低于阈值 0.162），处置 = 本任务的**派发链真跑了**声明的 upgrade-face（`--hosts B` + `--ac239-e2e` + 目标机认得的 `--driving-profiles`，0.583h），本地载体 578→**582** 行新增 AC-238/AC-239 成对记录，同一实现从新 build 读到 **`d=0` / `margin=200`**，AC-214 判据 `verdict: pass (exit 0)`。

### ① 复核：finding 为真（按同一 build 复算，⛔ 不是引述 finding）

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 98710d3f8ab57c80af4e03876c9fb45d816ab2c8 --tip develop --json
state=computed  distance=191
reason: "191 = 189 non-merge commit(s) touching the delivery face + 2 merge(s) carrying independent
         content (118 merge(s) proved content-free: tree identical to the parents' clean auto-merge)
         over 98710d3f8ab57c80af4e03876c9fb45d816ab2c8..develop"
```

- 载体最新 AC-238 记录（改前）：`.quay/productization-verification.jsonl:565`、`ts=2026-12-28T16:48:21Z`、`build_sha=98710d3f8ab57c80af4e03876c9fb45d816ab2c8`、`project_root=/home/yale/quay-verify-upgrade-98710d3f-root` —— 与 finding 点名的**同一条**（⛔ 不是另一条更旧的）。
- 立案时 finding 记 `d=174 / margin 26 / 0.13`；本会话复算 `d=191 / margin 9 / 0.045` —— develop 在同一 build 之后又走了 17 个交付面提交。**方向与 finding 一致，且更差**（⛔ 不是 finding 写错数）。
- 阈值复核（探针 ② 的公式，代入项逐条取真值）：`W=0.70`（`plugin/freshness-producers.json` → `producers[upgrade-face].wallclock_hours`）、`I=2.0`（`.quay/config.yml` 的 `trigger: interval:120m`）、`K=200`（margin 快照）⇒ `(0.70+2.0) × 12 / 200 = 0.162`，与 finding **逐数一致**。
- `R` 我另测（同一实现，⛔ 不抄散文）：7 天窗口 `distance=270 / 168h = 1.607 c/h`（探针当轮记 261/168 = 1.554）；近 72h 逐小时桶 72 个 ⇒ 均值 **1.528 c/h**、**最坏桶 7 c/h**。用**我自己的**最坏桶代入 ⇒ 阈值 `(0.70+2.0) × 7 / 200 = 0.0945`，而 `margin/K = 0.045 ≤ 0.0945` ⇒ **两种最坏桶读数下都 fire**，⛔ 结论不依赖探针那一个 12。
- 时间换算（这条为什么是急）：`margin 9 ÷ 1.528 c/h ≈ 5.9h` 后越过 `K=200` 转红。

### ② 处置：声明的 remedy 由本任务的派发链真跑（时间线按位置取，⛔ 不是转述）

命令与 `plugin/freshness-producers.json` 的 `producers[upgrade-face].command` 同形（占位符按本轮填实）：

```
$ bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
```

- 前置**逐个当场复核**（⛔ 不引述 `preconditions` 散文）：`ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo PROBE-OK; df -h /'` ⇒ rc=0 / `PROBE-OK` / 4.1G free（远高于 4.1MB 那次 `cp -a` 失败点，且这是环境状态读数⛔ 不是常量）；aged 源 `/home/yale/work/meta-cc-aged-ac238-copy` 存在（749M）；`--driving-profiles` 给的是目标机认得的那份（`launcher=claude-fjdac model=deepseek-v4-pro-anthropic auth=token`）。
- 运行：process start `10:16:20Z` → 传输+配对完成 `~10:51:20Z` = **0.583h**（`W` 的声明值 0.70 ⛔ 不动，理由见 ⑤）。
- 本地逐字（`.quay/ac238-freshness-producer-run.log`）：`EVIDENCE-TRANSPORT appended=4 carrier=/data/home/yale/work/quay/.quay/productization-verification.jsonl` · `evidence-completeness COMPLETE present=2` · `upgrade-pairing UPGRADE-PAIR OK host=orangevps roots=/home/yale/quay-verify-upgrade-8d88aa23-root` · `develop-deliver: --verify-upgrade OK`。
- 远端逐字（`.quay/verify-upgrade-remote-B-8d88aa23.log`）：`VERIFY-RC 0` · `EVIDENCE-LINES 4` · `AC238_EVALUATED=1` · `AC238_RUNTIME_REPLACED=1` · `AC238_TASKSET_STABLE=1` · `AC238_PRE_UPGRADE_RUNTIME_AGE_DAYS=134.472` · `AC239_EVALUATED=1` · `AC239_WRITTEN_THIS_RUN=1` · `AC239_TASK_STATUS=done AC239_COMMIT_SHA=f5d519fa3856 AC239_GATE_EVENTS=157` · `AC239_PROFILES_STATUS=configured` · `AC239_TOOLCHAIN_STATUS=resolved` · `AC239_BASELINE_STATUS=compatible`。
- **同一次运行刷新两个主体**（AC-238 与 AC-239 的 `project_root` 逐字相同）—— 即 finding 的 Requested action 原话，⛔ 没有为 AC-239 再跑一次。

### ③ 处置后读数（本会话当场重算，⛔ 不引述运行日志的结论行）

- 载体 578 → **582** 行（+4），四条 `ts=2027-01-02T10:20:15Z`：`579 GOAL-009-AC-238`（`build_sha=8d88aa23c325bc45bbae12243a1af2c26e28ae99`、`isolated_copy:true` / `runtime_replaced:true` / `taskset_stable:true` / `upgrade_init_rc:0`）、`580 GOAL-009-AC-239`（同一 `project_root`）、`581 AC88`、`582 GOAL-009-AC-201`。
- 距离（同一实现）：`--from 8d88aa23c325bc45bbae12243a1af2c26e28ae99 --tip develop` ⇒ `state=computed distance=0`。
- AC-214 判据本体（主检出当场跑）：`verdict: pass` / `reason: acceptance passed (exit 0)`；同轮写下的 `.quay/goal-freshness-margin.json`（`at=2027-01-02T10:51:18Z`, `k=200`）⇒ `GOAL-009-AC-238 {"K":200,"d":0,"margin":200,"evidence_ts":"2027-01-02T10:20:15Z","evidence_age_hours":0.52}`，`GOAL-009-AC-239` 逐字段相同。
- **三臂对照（判据仍能取假，⛔ 与「验过了」同形）**：把判据正文从 `goals/AC-214-*.md` 按 YAML（folded scalar）**原样取出**，在 detached scratch worktree 里跑，⛔ 未碰生产载体：
  - 臂 A 改前载体（前 578 行）+ `K=200` ⇒ `AC-238: 191/200 (margin 9)`，exit **0** —— 改前是「绿，但只剩 9 个交付面提交」。
  - 臂 B 同一改前载体 + `K=150` ⇒ `AC-238: 191/150 (margin -41)`，exit **1** —— 判据能红且逐条点名。
  - 臂 C 本次刷新后的载体（582 行）+ `K=200` ⇒ `AC-238: 0/200 (margin 200)`，exit **0** —— 读数改变**只**因为载体多了这一条，⛔ 不是判据被放宽（`goals/AC-214-*.md` 与 develop 逐字节相同）。
- **反事实**：若本轮**没有**刷新，同一实现下最新证据仍是 `98710d3f…` ⇒ `d=191 / margin 9`，按实测均值 1.528 c/h 约 **5.9h** 后转红。

### ④ Effect Prediction 当前读数

`.quay/routine-findings.jsonl` 中 subject `GOAL-009-AC-238`（routine `freshness-refresh`）的记录共 **56** 条，其中 `ts > 2027-01-01T23:17:36.966Z` 的 **0** 条 ⇒ 立案之后同 concept_key **零复发**。⚠️ 如实说明：该 subject 历史上已复发多次（56 条里含 12-11 / 12-12 / 12-21 等历次立案）—— 判据量的是「证据按交付面距离老化」，一次刷新只买到窗口，⛔ 不是永久消灭；下次越阈值时按同一规则再刷新，⛔ 不是把 K 调大。

### ⑤ `plugin/freshness-producers.json` 本轮**零改动** + 一条观察（⛔ 不是「忘了改」）

- `wallclock_hours` **不动**：本轮实测 0.583h **低于**声明 0.70h，而该字段的方向规则是「W 只会抬高探针阈值 ⇒ 偏大 = 早立案（安全）、偏小 = 丢窗口」⇒ 没有需要抬的值；把一个更小的新样本写进去是往**不安全**方向改。
- 观察（**不构成改动、不阻塞**）：finding 立案 `2027-01-01T23:17:36Z` → 本 worker 起 `2027-01-02T10:14:52Z`，派发延迟 **10.95h**，而阈值公式的 `I` 只覆盖「一次观测间隔 2h」，⛔ 不覆盖派发延迟；这 10.95h 里 margin 从 26 掉到 9。本轮**只有这一个一手样本**（历史 dispatch 记录已轮转、未读到 ⇒ 属「未查」⛔ 不是「为假」），按硬规则 12 降为观察项，⛔ 不据此改公式。
- `plugin/scripts/freshness-producer-coverage-check.ts:406`（`deliveryFaceDistance`）本轮复核后**无缺陷**：它就是 finding 引用的那条纯度规则，`--from/--tip` 复算与判据调用的是同一个导出，读数可复现 ⇒ 无需修改。

## Dark axis (ADR-007)
- L_D import-graph-check: files=891 edges=2974 valueEdges=2702 typeEdges=272 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务 worktree 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本轮零代码改动，未新增任何 import 边）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1798845456966`）所描述的问题被复核并处置 —— 复核 = ① 同一实现按同一 build 复算得 `d=191 / margin 9 / 0.045`（finding 记 `174/26/0.13`，方向一致且更差），阈值 `0.162` 的代入项 `W=0.70 I=2.0 K=200 R=12` 逐条取到真值、并用我自测的最坏桶 7 c/h 复算得 `0.0945`（两种都 fire）；处置 = ② 声明的 upgrade-face 由本任务派发链**真跑**（`VERIFY-RC 0` / `EVIDENCE-LINES 4` / `AC238_EVALUATED=1` / `AC239_WRITTEN_THIS_RUN=1` / `UPGRADE-PAIR OK`），载体 578→582 行（+4）第 579 行新增 AC-238 记录；③ 当场重算 `d=0 / margin=200`、AC-214 判据 `verdict: pass`。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **已修掉且可核**：新鲜度 `d 191→0`、`margin 9→200`、`evidence_age_hours 113.05→0.52`，三臂对照（改前 K=200 绿但 margin 9 / 改前 K=150 **红且点名 margin -41** / 改后 K=200 margin 200）证明该转绿只来自载体新增的这一条，⛔ 不是判据放宽；反事实给出不刷新则 ~5.9h 后转红。执行者可核：本任务 worker 自己的日志 + 目标机日志逐字，⛔ 不是「已有机制在管但它没跑」。

## DoD
- [x] 上面的判据实跑通过 —— ③ 逐字贴出 `verdict: pass (exit 0)` 与 `d=0 / margin=200 / evidence_age_hours=0.52` 的生产快照读数、①给出改前读数（`d=191 / margin 9`）、③ 另给三臂对照（含 `K=150` 的 exit 1 负控制）与反事实；读数取自**生产载体** `.quay/productization-verification.jsonl` 与判据自己写下的 `.quay/goal-freshness-margin.json`，⛔ 不取自日志或临时副本。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 已按位置核：探针在 `2027-01-01T23:17:36.966Z` 只写了 `.quay/routine-findings.jsonl`（finding 记录），产出者在 `2027-01-02T10:16:20Z` 由**本任务的 worker（派发链）** 启动并跑完；本会话是执行者，⛔ 没有把「例程代跑」伪装成处置，也⛔ 没有让探针去碰任何产出者。

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/freshness-producer-coverage-check.ts`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-04952366.md`

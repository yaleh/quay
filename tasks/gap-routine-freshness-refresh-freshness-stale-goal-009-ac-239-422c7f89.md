---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-422c7f89
title: "freshness-refresh: AC-239 rides the same producer run and the same aged
  evidence (carrier :566, ts 2026-12-28T16:48:21Z, d=174 recomputed to the same
  tip), but its leg has strictly"
status: needs-human
labels:
  - gap
  - routine-filed
  - freshness-refresh
parent: null
children: []
extra: {}
---
## Finding
AC-239 rides the same producer run and the same aged evidence (carrier :566, ts 2026-12-28T16:48:21Z, d=174 recomputed to the same tip), but its leg has strictly more preconditions than AC-238 (go toolchain, configured profiles, non-divergent develop baseline on the upgraded copy), so it decays identically and refreshes only if AC-238's leg passes first.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1798845456966` · ts `2027-01-01T23:17:36.966Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-239`
- 观测符号：`upgrade-face`、`step_upgrade_drive_continue`、`measureDeliveryFaceDistance`
- 涉及文件：
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh:1653`
- `.quay/goal-freshness-margin.json`
- `.quay/productization-verification.jsonl:566`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
Same single run as AC-238 (one run refreshes both): re-run upgrade-face from a host authorized to B with --ac239-e2e; do not budget a second run for AC-239 alone.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-239` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T23:17:36.966Z

## Disposition（2027-01-02，本任务 worker）

**结论（一句话）**：finding **复核成立**（同一实现按立案时那个 build 复算，`d` 由立案记的 174 走到 **193**、`margin 26 → 7`）；处置 = **finding 自己指定的那一次运行已经发生，且一次刷新两个主体** —— 配对任务 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-04952366` 的派发链于 `2027-01-02T10:20:15Z` 跑了 upgrade-face（`--verify-upgrade` + `--ac239-e2e` + `--hosts B`），生产载体 `.quay/productization-verification.jsonl` 第 **579/580** 行成对写入 `GOAL-009-AC-238` 与 `GOAL-009-AC-239`（**同一个 `ts` / `build_sha` / `project_root`**）；从该 build 到 develop 的交付面距离复算 = **2**（`margin 198/200`）。⛔ 本任务**没有**为 AC-239 再跑第二次（Finding 原话：`do not budget a second run for AC-239 alone`）。另修掉 finding 自身引用位置的失效（④，唯一代码改动）。

### ① 复核：finding 为真（按同一实现独立重算，⛔ 不是引述 finding）

命令 = `plugin/freshness-producers.json` 的 `delivery_face.command` 声明的那**一条**实现（判据与探针共用，本轮未另写第二份计数）：

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 98710d3f8ab57c80af4e03876c9fb45d816ab2c8 --tip develop --json
state=computed  distance=193
reason: "193 = 191 non-merge commit(s) touching the delivery face + 2 merge(s) carrying independent
         content (120 merge(s) proved content-free: tree identical to the parents' clean auto-merge)
         over 98710d3f8ab57c80af4e03876c9fb45d816ab2c8..develop"
```

- 立案记 `d=174 / margin 26`；本会话按**同一 build** 复算 `d=193 / margin 7` —— develop 在同一 build 之后又走了 19 个交付面提交，**方向与 finding 一致且更差**（⛔ finding 没写错数，是时间往前走）。
- 载体第 **566** 行逐字就是 finding 点名的那条：`{"build_sha":"98710d3f8ab5…","ts":"2026-12-28T16:48:21Z","ac":"GOAL-009-AC-239",…,"project_root":"/home/yale/quay-verify-upgrade-98710d3f-root",…}` ⇒ `carrier :566` / `ts` / `build_sha` 三点与 finding 对得上。
- 阈值复核（探针公式 `THRESHOLD_fraction = (W + I) × R / K`，代入项各自取**真值**）：`W=0.70`（`producers[upgrade-face].wallclock_hours`）、`I=2.0`（`.quay/config.yml` 的 `freshness-refresh` → `trigger: interval:120m`）、`K=200`（margin 快照）。
  - 用探针自己的 R（finding 的算术记 `worst hourly bucket = 12 c/h`）⇒ `(0.70+2.0)×12/200 = 0.162`；立案 `margin/K = 26/200 = 0.13 ≤ 0.162` ⇒ **fire 判定复现** ✓
  - 我另按同一实现测了窗口均值：`--since "7 days ago"` ⇒ `state=computed distance=267`（`267/168h = 1.589 c/h`）；`--since "3 days ago"` ⇒ `distance=106`（`106/72h = 1.472 c/h`）。⚠️ 如实标注口径差：**窗口均值不是"最坏桶"**，用 `R=1.589` 算阈值只有 `0.0215`，立案时的 `0.13` 就**不会** fire ⇒ 这条 finding 的成立依赖探针「use the WORST」这一口径。⇒ 所以下面③的结论我不靠单一 R：**当前侧的 no-fire 在两种 R 下都成立**。

### ② 处置：同一次运行刷新两个主体（⛔ 没有第二次运行）

生产载体 `.quay/productization-verification.jsonl` **578 → 582 行**（+4，append-only，旧行未删/未改），其中成交叉配对的两条（逐字，字段截取）：

```
579 {"build_sha":"8d88aa23c325bc45bbae12243a1af2c26e28ae99","ts":"2027-01-02T10:20:15Z","ac":"GOAL-009-AC-238",
     "host":"orangevps","project_root":"/home/yale/quay-verify-upgrade-8d88aa23-root","runtime_replaced":true,
     "isolated_copy":true,"taskset_stable":true,"upgrade_init_rc":0,…}
580 {"build_sha":"8d88aa23c325bc45bbae12243a1af2c26e28ae99","ts":"2027-01-02T10:20:15Z","ac":"GOAL-009-AC-239",
     "host":"orangevps","project_root":"/home/yale/quay-verify-upgrade-8d88aa23-root","task_id":"ac239-subagent-session-id-scan",
     "task_status":"done","commit_sha":"f5d519fa3856…","gate_events":157,"produced_by_driver":true}
```

- `ts` / `build_sha` / `project_root` **三条逐字相同** ⇒ 机械含义：**一次** upgrade-face 运行同时产出 AC-238 与 AC-239 的记录 —— 正是本任务 Requested action 的原话 “Same single run as AC-238 (one run refreshes both)”。
- 我**没有**重跑 producer：Finding 明写 `do not budget a second run for AC-239 alone`，而该 remedy 已由**配对任务（AC-238，同一 routine run `freshness-refresh-1798845456966`）的派发链 worker** 启动并于 `2027-01-02T10:20:15Z` 落账（其 body ② 段逐字记了命令与 `VERIFY-RC 0` / `EVIDENCE-LINES 4` / `AC239_WRITTEN_THIS_RUN=1` / `AC239_BASELINE_STATUS=compatible`）。⛔ 这不是「已有机制在管但它没跑」—— 它跑了，我读的是它跑出来的**生产载体**，并在③里**自己重算**，不引述它的结论行。

### ③ 处置后读数（当场重算 + 判据本体 + 负控制）

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 8d88aa23c325bc45bbae12243a1af2c26e28ae99 --tip develop --json
state=computed  distance=2
reason: "2 = 2 non-merge commit(s) touching the delivery face + 0 merge(s) carrying independent content …"
```

- AC-239 最新证据 = 第 580 行 ⇒ `d=2 / margin=198 / margin/K=0.99`。
- 判据本体（**读生产载体**，主检出当场跑 `2027-01-02T13:02:04Z`）：`quay goal gate AC-214 --root <main-checkout>` ⇒ `verdict: pass` / `reason: acceptance passed (exit 0)`；判据自己写下的快照 `AC-238` 与 `AC-239` **逐字段相同**：`{"K":200,"d":2,"margin":198,"evidence_ts":"2027-01-02T10:20:15Z","evidence_age_hours":2.7}`。
- **负控制（判据仍能取假，⛔ 与「验过了」同形）**：同一判据在**载体副本**（582 行，复制进本任务 worktree，⛔ 未碰生产载体）上以 `QUAY_GOAL009_FRESHNESS_K=1` 跑 ⇒ `verdict: fail`、`reason: acceptance failed (exit 1) — stale evidence: … GOAL-009-AC-239:2/1 (margin -1) …`，gate exit **1**。⇒ 转绿不可能来自判据被放宽：`git diff develop -- goals/` 为空（criterion 正文逐字节未变），载体只**追加**不改写。
- 阈值侧对照：当前 `0.99` 在 `R=12`（阈值 `0.162`）与我自己测的 `R=1.589`（阈值 `0.0215`）下**都不 fire** ⇒「刷新后同一规则不会再立案」这个结论**不依赖 R 的取值**（与①的①立案侧相反，那里依赖）。

### ④ finding 自身引用失效：`verify-deliver-coldstart.sh:1653` 并不含 `step_upgrade_drive_continue`（本任务的代码改动）

- 按位置核（硬规则 2）：`grep -n 'step_upgrade_drive_continue() {' plugin/scripts/verify-deliver-coldstart.sh` ⇒ **:1737**；`:1653` 是 `ac239_baseline_state()` 的函数头注释。`grep -rn 1653 plugin/` 在 `plugin/freshness-producers.json` **之外零命中** ⇒ finding 的 `files` 里那条位置是**从声明的旧行号抄来的**（⛔ 不是探针另算错，⛔ 也不是我今天新引入的）。
- 根因 = `plugin/freshness-producers.json` 的 `_ac239_refresh_shape` 与 AC-239 前置条目里**一整簇**过期 `file:line`：`:1653/:1660/:1664/:1668/:1686/:1703/:1735` 被函数上方插入的代码整体推移 **+84** 行、`:8796/:8803-8804` 反向漂移 **-89** 行、`develop-deliver-tgz.sh` 的 `:1778/:1857/:1837/:1847/:1826` 在重构（`py_steps` + `verify_upgrade_mode`）后**全部失效**、`AC239_POLL_SECS` 的上界连**文件**都引错（原写 `develop-deliver-tgz.sh:1782`，实为 `verify-deliver-coldstart.sh:1929`）、`packages/quay/src/kernel/control-state.ts:194` 的**目录也已改名**（现 `packages/quay/src/domain/control-state.ts:163`）。
- **修法**：每条引用改为【**锚字面**（可 grep 的代码原文）+ **带日期的行号**】，并在字段开头写明「上一版行号已漂移、锚字面才是可复核的量」。⛔ 只改数字修不了这一类：一个裸行号在下一次重构后会**指向另一段代码且不报错**（本 finding 自己就是活证据）。
- 机械自检（本会话实跑，⛔ 不是"我读过了"）：对**改到的每一条** `(file, line, anchor)` 断言「该行确实含该字面」⇒ **31/31 命中、0 mismatch**；`JSON.parse` OK；并逐键比对 develop 版本：**只有** `producers[2]._ac239_refresh_shape` 与 `producers[2].preconditions` 变了，`delivery_face`（AC-214 判据读它）/ `subjects` / `wallclock_hours` **逐字节未变**。`wallclock_hours` 本轮**不动**：新样本 0.583h（10:16:20Z→10:51Z）**低于**声明 0.70h，而该字段的方向规则是「W 只会抬高探针阈值 ⇒ 偏大=早立案(安全)、偏小=丢窗口」⇒ 往下写是往**不安全**方向改。
- ⛔ 我没有为这簇引用造检测器（新脚本超出本任务 Touches，且按硬规则 12 降为观察项）：**观察** = 仓内没有任何检查器校验 `freshness-producers.json` 里的 `file:line`；本轮是人工按位置复核 + 锚断言。

### ⑤ 耦合成因是「已有机制在管」，失败点逐条写死（⛔ 不是「已注意到」）

- **(i) 无独立命令**：⑦b 的调用点 = `verify-deliver-coldstart.sh` 里 `if [ "$AC239_E2E" = "1" ]`（**:8714**）之下的 `step_upgrade_drive_continue "$ROOT"`（**:8715**），嵌在 `if [ "$UPGRADE_EXISTING" = 1 ]`（**:8707**）之内 ⇒ 单独传 `--ac239-e2e` 不产任何 AC-239 记录。
- **(ii) AC-239 腿的门槛严格多于 AC-238**（按位置，全是 `if` 形）：`:1744` `AC239_E2E != 1` → `not-evaluated`；`:1748` `AC238_EVALUATED != 1 || AC238_PROJECT_ROOT != $root`；`:1752` `AC238_RUNTIME_REPLACED != 1`；`:1770` `AC239_PROFILES_STATUS != configured`；`:1787` `AC239_TOOLCHAIN_STATUS="go-absent"`；`:1819` 基线 divergent/absent；另有 `:1929` 的 `AC239_POLL_SECS` 缺省 3600s 墙钟上界（超时不写记录，fail-closed）。这些**正是** finding 题面「strictly more preconditions」的可核形态。
- **(iii) 「只刷新 AC-238」是可区分的失败态**：`develop-deliver-tgz.sh` 的 `transport_evidence_append`（:1858）**先**追加证据，`check_evidence_completeness`（:1868）与 `check_upgrade_pairing`（:1879）**之后**只改退出码 ⇒ `--verify-upgrade PARTIAL` + `UPGRADE_PAIR_MISSING=1`（:1882 / :1896-1897），与「这次没跑」不同形。
- ⚠️ 如实标注**本轮未重测**的部分：(iii) 的负控制（需要「只含 AC-238」的夹具）我**没有**今天重跑，只有仓内 `selfcheck_upgrade_pairing`（:849）的 hermetic 控制作**历史**证据 ⇒ 它是本轮结论的**方向依据、不是本轮读数**，⛔ 我不把它算成本轮实测。

### ⑥ Effect Prediction 当前读数

`.quay/routine-findings.jsonl` 里 `GOAL-009-AC-239` 的 `freshness-refresh` 记录共 **66** 条（全部 `kind=finding`），其中 `ts > 2027-01-01T23:17:36.966Z` 的 = **0** ⇒ 立案之后**零复发**。⚠️ 该主体历史上已多次到期（66 条含历次立案）：一次刷新只买一个窗口，⛔ 不是永久消灭；下次越阈值按同一规则再刷新，⛔ 不是把 K 调大。

## Dark axis (ADR-007)
- L_D import-graph-check: files=891 edges=2974 valueEdges=2702 typeEdges=272 valueSccs=0 typeSccs=0 reverseEdges=0 verdict.ok=true（本任务 worktree tip 实跑 `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`；本轮零 import 边改动，只改一个 JSON 的两段说明文字）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1798845456966`）所描述的问题被复核并处置 —— **复核** = ① 同一实现按同一 build 复算 `distance=193`（立案记 `174`，方向一致且更差）、载体 `:566` 三点对上、阈值 `(0.70+2.0)×12/200=0.162` 复现 fire（`0.13 ≤ 0.162`）；**处置** = ② finding 指定的**同一次运行**已发生（载体 578→582 行，`:579`/`:580` 的 `ts`/`build_sha`/`project_root` 逐字相同）+ ③ 当场重算 `d=2 / margin=198`、`goal gate AC-214` `verdict: pass`、`K=1` 负控制 `exit 1` 且点名 `GOAL-009-AC-239:2/1 (margin -1)`；⛔ 没有为 AC-239 重跑第二次。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **两者都给且都可核**：**已修掉**（AC-239 的陈旧证据被同一次运行刷新：`d 174/193 → 2`、`margin 26/7 → 198`、`evidence_age_hours → 2.7`，读数取自生产载体与判据自己写的快照，并配 `K=1` 负控制证明判据仍能取红）；**耦合成因已有机制在管、失败点写死**（⑤(i)(ii)(iii)：⑦b 嵌在 `UPGRADE_EXISTING=1` 内 `:8707/:8714-8715`；AC-239 腿的六道入口门 `:1744/:1748/:1752/:1770/:1787/:1819` + 3600s 上界 `:1929`；只刷 AC-238 会以 `PARTIAL` + `UPGRADE_PAIR_MISSING=1` `:1882` 可区分地暴露）。另外**修掉** finding 自己引用失效的根因（④：`plugin/freshness-producers.json` 里一整簇过期 `file:line` → 锚字面 + 带日期行号，机械自检 31/31，`delivery_face`/`subjects`/`wallclock_hours` 逐字节未变）。

## DoD
- [x] 上面的判据实跑通过 —— ③ 逐字贴出生产载体上的 `goal gate AC-214` `verdict: pass (exit 0)` 与判据自写快照 `AC-239 {"K":200,"d":2,"margin":198,"evidence_ts":"2027-01-02T10:20:15Z","evidence_age_hours":2.7}`；① 给出同一条判据的**改前**读数（`d=193 / margin=7`，立案记 `174/26`）；③ 另给 `K=1` 负控制（`verdict: fail`，`exit 1`，逐条点名到 `GOAL-009-AC-239:2/1 (margin -1)`）与「`goals/` 本轮零改动 + 载体只追加」两条，合起来证明转绿不来自放宽。读数取自**生产载体** `.quay/productization-verification.jsonl` 与判据自己写下的 `.quay/goal-freshness-margin.json`，⛔ 不取自日志或临时副本。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 按位置核：探针在 `2027-01-01T23:17:36.966Z` 只写了 `.quay/routine-findings.jsonl` 的 `kind=finding` 记录；产出者由**配对 AC-238 任务的派发链 worker** 于 `2027-01-02T10:16:20Z` 启动、`10:20:15Z` 落账（②），本任务 worker（本会话）**只读生产载体并自己重算**，⛔ 没有让例程代跑、⛔ 也没有把「例程代跑」伪装成处置。

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-422c7f89.md`

## Blocker

**2027-01-02T15:27:41.940Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T15:27:08.958Z reason="another runner is already in flight (state=red, pid=34522); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：b5c0467a-c054-41ab-955f-7e5cd1c38450

## Needs-Human

**执行 2027-01-02T15:27:42.331Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T15:27:08.958Z reason="another runner is already in flight (state=red, pid=34522); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：b5c0467a-c054-41ab-955f-7e5cd1c38450
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-422c7f89~wk-prod-anchor~1798902743668-853715.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-422c7f89-wk-prod-anchor.log

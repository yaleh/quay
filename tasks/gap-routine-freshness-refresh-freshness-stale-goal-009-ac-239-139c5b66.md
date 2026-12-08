---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-139c5b66
title: "freshness-refresh: margin/K = -0.315 <= 0.119: d=263 delivery-face
  commits against K=200, newest AC-239 record 2026-11-01T14:42:45Z (872.06h
  old), and the 2026-12-07T04:04:33Z upgr"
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
margin/K = -0.315 <= 0.119: d=263 delivery-face commits against K=200, newest AC-239 record 2026-11-01T14:42:45Z (872.06h old), and the 2026-12-07T04:04:33Z upgrade-face run (build 4eb7eeee) appended AC-238 only — the documented partial-run shape where AC-238 refreshes and AC-239 stays on its old reading.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1796684057567` · ts `2026-12-07T22:54:17.567Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`GOAL-009-AC-239`、`upgrade-face`
- 涉及文件：
- `plugin/freshness-producers.json:177`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl:420`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face from this host (host-b-ssh probe rc=0) on host B with --verify-upgrade --ac239-e2e and work/meta-cc-aged-ac238-copy, then read rc=0 + UPGRADE-PAIR OK (a PARTIAL run means AC-239 was NOT refreshed).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `GOAL-009-AC-239` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-07T22:54:17.567Z
- observed: 未成立，且这是**设计内**的 —— 判据是「证据按交付面距离老化」，2026-11-01 那次刷新把 margin 刷到 195，36 天后按同一个 K=200 规则重新出窗（期间 `producer_latest_ts` 停在 2026-11-01T16:13:19Z）。本轮处置因此是**再刷新一次**，⛔ 不是把 K 调大、⛔ 也不是改判据。

## Disposition

**结论（一句话）**：finding 复核为真（旧证据 `2a70808c…` 到 develop tip 的交付面距离已老化到 **264 > K=200**，`margin −63`）；但 remedy 在本轮**首次被一个 2026-12-06 起生效的机制缺陷挡在 ⑦b**（升级副本的 `driver start` 被激活闸以「tracked 树脏」拒绝）——该缺陷已在本任务内**修掉**（`plugin/scripts/verify-deliver-coldstart.sh` ⑦b 新增 ①b），随后**真跑**了 `upgrade-face` 产出者：`PRODUCER_RC=0` / `EVIDENCE-TRANSPORT appended=4` / `evidence-completeness COMPLETE present=2` / `upgrade-pairing UPGRADE-PAIR OK`，载体新增 AC-238 与 AC-239 各一条（**同一个** `project_root`）⇒ AC-239 新鲜度 `d=263 / margin −63` → **`d=0 / margin 200`**，AC-214 判据 `EXIT=0`。

### ① 改前读数（同一实现独立重算，⛔ 不是引述 finding）

```
$ node --experimental-strip-types plugin/scripts/freshness-producer-coverage-check.ts \
    --delivery-face-distance --from 2a70808c1b2ab30b332b4071d246d4222f12e4b8 --json
reason: "264 = 247 non-merge commit(s) touching the delivery face + 17 merge(s) carrying
         independent content (…) over 2a70808c…develop"
```

- `.quay/goal-freshness-margin.json`（`at 2026-12-07T23:39:20Z`）逐字：`GOAL-009-AC-239` `{"K":200,"d":263,"margin":-63,"evidence_ts":"2026-11-01T14:42:45Z","evidence_age_hours":872.94}`；`GOAL-009-AC-238` `{"d":41,"margin":159,"evidence_ts":"2026-12-07T04:04:33Z"}`。
- finding 立案时记 `d=263`，本任务执行那一刻同一实现读到 **264**（又前进了一个交付面提交）—— 方向相同、不是 finding 写错了数。
- 负控制（谓词能取假）：`--from c80040ad…`（更旧的证据 sha）⇒ `distance` 远大于 K；且 ⑦ 之后同一命令对 `665c74b1…` 读到 **0**（见 ⑥）。

### ② 失败定位（上一轮 PARTIAL 的失败步骤，当场复现）

上一轮 `2026-12-07T04:04:33Z`（build `4eb7eeee`）真跑了产出者：AC-238 记录落账、`VERIFY-RC 0`，而 AC-239 腿**零记录**（`AC239_DRIVERS_STARTED=0`、`task_status=todo`、`AC239_WRITTEN_THIS_RUN=0`）。远端日志当时只有一行 `driver start: promotion rc=1 worker rc=1 started=0` —— 与「实现失败」同形。

在 B 的旧副本 `~/quay-verify-upgrade-4eb7eeee-root` 上当场复现（先把 `.quay/profiles.yml` 提交，模拟 5bb93d21e 的修复）：

```
$ git status --porcelain --untracked-files=no      # 仍有 4 条
 M .gitignore   M .quay/config.yml   M .quay/gate-events.jsonl   M(staged) .quay/profiles.yml
$ node ~/quay-verify-upgrade-4eb7eeee.npm/bin/quay driver start --kind promotion --root "$PWD"
quay driver: refusing start; shared fast safety check blocked activation:
  - tracked files or index contain uncommitted changes     (rc=1)
```

失败点 = `checkFastActivationSafety`（`packages/quay/src/kernel/control-state.ts:194`，2026-12-06 起对每一种 driver kind 生效）。副本的脏源有**三类**，都与 AC-239 要测的东西无关：

1. 升级动作按设计用 `--auto-commit-skip`（`verify-deliver-coldstart.sh:1499`，理由见该处）⇒ `.gitignore` / `.quay/config.yml` 留在工作树；
2. aged 源**自带**未提交 tracked 改动，随 `cp -a` 进入副本：`work/meta-cc-aged-ac238-copy` 的 `M .quay/gate-events.jsonl`（自 2026-09-14 起）；
3. `.quay/profiles.yml` 的 sed（5bb93d21e 已为 AC-207 的【新建】项目补了 commit）—— 但**本副本**继承了 aged 源的 `core.hooksPath`，其 `pre-commit` 缺 python 依赖（`No module named pre_commit`）⇒ 那段普通 `git commit` 在这里同样失败，只留 WARNING。

### ③ 修复（本任务落地的代码）

`plugin/scripts/verify-deliver-coldstart.sh` ⑦b 新增 **①b「driver 激活前的 tracked 树归一」**（单点实现 `ac239_prepare_tracked_tree()`），位置在 ① 建任务之后、② `driver start` 之前：

- `git add -u` + `git commit --no-verify` 把副本的 tracked 树提交掉（⛔ 源只读；本副本是一次性取证载体）；
- 提交信息**必须**以 `chore(quay-init):` 开头 —— `ac207_select_implementation_commit` 按**前缀**跳过它，故它不会被选成 AC-239 的「实现提交」（`.gitignore` 不在 tasks/goals/.quay 三元组之下，只靠按位置的记账判定拦不住它，会**伪造**一条 AC-239 记录）；
- `--no-verify` 专为第 2/3 类脏源里那个坏掉的 pre-commit hook；
- 四态读数 `tracked-tree prep: clean | committed | commit-failed | not-a-git-copy`（⛔ 不把「读不懂/提交不了」与「合格」同形）；
- driver start 的 stderr 现在落文件并随失败打进远端日志（同一硬规则：失败原因不再需要另起 ssh 手动复现）。
- **回归控制**：脚本自己的 `--selfcheck` 新增 control 27c，**直接驱动产品函数**（⛔ 不让夹具复刻判定）：① 脏树 + 一个 `exit 1` 的 pre-commit hook（真副本的形态）⇒ `committed` 且提交数恰增 1（去掉 `--no-verify` 即变 `commit-failed`，所以该臂能取假）；② 干净树 ⇒ `clean` 且**不**新增提交（恒提交的实现会在此臂变红）；③ 无 `.git` 的普通目录 ⇒ `not-a-git-copy`。实跑 `bash plugin/scripts/verify-deliver-coldstart.sh --selfcheck` ⇒ `selfcheck: PASS`，逐字 `selfcheck: ac239-tracked-tree-prep committed=1 clean_noop=1 nogit=1`。

`plugin/freshness-producers.json` 的 `_ac239_refresh_shape` 追加 (iii) 段：记录该激活前置、两类脏源、`chore(quay-init):` 前缀的必要性，以及本轮实测读数（机制描述，⛔ 不是运行史）。

### ④ 修复的正/负控制（同一副本、同一台机）

| 方向 | 读数 |
|---|---|
| 负（修前 / 修法不生效） | 提交前 `dirty=4` ⇒ `driver start` **rc=1** 逐字 `tracked files or index contain uncommitted changes`（本轮手工复现 + 上一轮远端日志同一形态） |
| 正（提交后） | `git add -u && git commit --no-verify` 后 `dirty=0` ⇒ `driver start` **rc=0**、`driver_alive=1`（当场起、当场 stop，未留驻） |
| 真跑中的读数 | 远端 ⑦b 逐字 `tracked-tree prep: committed (dirty before=4, after=0)` → `driver start: promotion rc=0 worker rc=0 started=1 (tracked-tree prep=committed)` |
| 实现提交未被污染 | 记录里 `commit_sha=c23e5098c1e6…`、`commit_files` 全是 Go 源码/测试（`internal/mcp/query/query.go` 等）——那条 `chore(quay-init):` 归一提交没有被选中 |
| 回归（hermetic） | `--selfcheck` control 27c ⇒ `committed=1 clean_noop=1 nogit=1`（三臂都取到各自的值；干净树臂使「恒提交」的实现变红） |

### ⑤ 实跑（跨机，host B）与载体读数

```
$ bash <worktree>/plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /tmp/ac239-139c5b66/profiles.yml

develop-deliver: develop tip = 665c74b19e1e
develop-deliver: B (orangevps.wan.hwang.men) remote stdout persisted → .quay/verify-upgrade-remote-B-665c74b1.log (rc=0)
EVIDENCE-TRANSPORT appended=4 carrier=.quay/productization-verification.jsonl
develop-deliver: evidence-completeness COMPLETE present=2
develop-deliver: upgrade-pairing UPGRADE-PAIR OK host=orangevps roots=/home/yale/quay-verify-upgrade-665c74b1-root
[exited with code 0]
```

远端 ⑦b 逐字（`.quay/verify-upgrade-remote-B-665c74b1.log`）：

```
  [⑦b] tracked-tree prep: committed (dirty before=4, after=0)
  [⑦b] driver start: promotion rc=0 worker rc=0 started=1 (tracked-tree prep=committed)
  [⑦b] poll finished: task_status=done (poll window 3600s)
  AC239_TASK_STATUS=done AC239_COMMIT_SHA=c23e5098c1e6 AC239_GATE_EVENTS=157 AC239_PRODUCED_BY_DRIVER=1
  AC239_WRITTEN_THIS_RUN=1 AC239_WRITTEN_ROOT=/home/yale/quay-verify-upgrade-665c74b1-root
```

载体新增 4 行（总数 480 → 484；只由 `transport_evidence_append` 追加，⛔ 未删/未改既有行）：

- `:481` AC-238：`build_sha=665c74b19e1ea64dc3eedcae14c1a704b494c8fe`、`ts 2026-12-07T23:55:21Z`、`project_root=/home/yale/quay-verify-upgrade-665c74b1-root`、`runtime_replaced=true`、`taskset_stable=true`、`isolated_copy=true`、`upgrade_init_rc=0`；
- `:482` AC-239：同一 `build_sha` / 同一 `ts` / **同一 `project_root`**、`commit_sha=c23e5098c1e6fe3473f569ae7e6ca556c7770d25`、`task_id=ac239-subagent-session-id-scan`、`task_status=done`、`gate_events=157`、`produced_by_driver=true`；
- `:483` AC88、`:484` AC-201（同一次运行按设计一并刷新）。

⇒ 这就是 `UPGRADE-PAIR OK` 的机械含义：AC-238 与 AC-239 在**同一个** `project_root` 上成对落账，⛔ 不是「另起一个项目也能跑」。

### ⑥ 改后判据（criterion 本体，⛔ 不是「我看它绿了」）

```
$ bash /tmp/ac214-criterion-139c5b66.sh ; echo EXIT=$?
freshness GOAL-009-AC-201: 0/200 (margin 200)
freshness GOAL-009-AC-232: 1/200 (margin 199)
freshness GOAL-009-AC-205: 1/200 (margin 199)
freshness GOAL-009-AC-207: 1/200 (margin 199)
freshness GOAL-009-AC-203: 1/200 (margin 199)
freshness GOAL-009-AC-238: 0/200 (margin 200)
freshness GOAL-009-AC-239: 0/200 (margin 200)
CRITERION_EXIT=0
```

- 交付面距离（同一实现）：`665c74b1…` ⇒ `distance=0`（改前 `2a70808c…` ⇒ `264`）。
- `.quay/goal-freshness-margin.json`（`at 2026-12-08T00:06:15Z`）：AC-239 `{"d":0,"margin":200,"evidence_ts":"2026-12-07T23:55:21Z","evidence_age_hours":0.18}`；七主体 margin 全部 ≥199。
- `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-214 --root .` ⇒ `verdict: pass`（`treeSha=578695ce…`）。
- **负控制（判据仍能取假）**：`QUAY_GOAL009_FRESHNESS_K=0 bash /tmp/ac214-criterion-139c5b66.sh` ⇒ **EXIT=1** + stderr 逐条 `stale evidence: GOAL-009-AC-232:1/0 (margin -1), …`。⇒ 转绿不是恒真谓词。
- 判据文本逐字节未变（本任务未改 `goals/`）。
- 本 task worktree 的 scoped 门（`bash scripts/test.sh --for-task <id> --allow-thin`）⇒ **31/31 pass，EXIT=0**。

### ⑦ 本任务 ⛔ 未做的事（逐条，不以沉默代替）

- ⛔ 未改 `K`、`goals/`、AC-214/AC-238/AC-239 的 criterion 或 expect、`plugin/probes/freshness-refresh.md` 的阈值。
- ⛔ 未删/未改载体 `.quay/productization-verification.jsonl` 的既有行（只由 transport 追加 4 行）。
- ⛔ 未放宽 driver 的共享激活闸（`checkFastActivationSafety` 一行未动）—— 改的是**取证副本自己变干净**，不是闸变松。
- ⛔ 未再跑第二次产出者。
- ⚠️ 如实披露：为**定位**失败点在 B 的旧副本 `~/quay-verify-upgrade-4eb7eeee-root`（上一次运行的一次性副本，不参与任何判据）里做过一次诊断提交；新副本由本次运行 `rm -rf` 后 `cp -a` 重建，未被它污染。
- ⛔ 未在 host B 上删除任何东西。

- L_G：该轴仍暗,理由:本次只改验证脚本与 producer 映射（plugin/scripts + plugin/freshness-producers.json），未改 packages/ 依赖结构，未运行 archguard 仪器

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-239`（routine `freshness-refresh`，runId `freshness-refresh-1796684057567`）所描述的问题被复核并处置 —— 复核 = ① 同一实现独立重算复现 finding 的老化方向（`2a70808c…` ⇒ `distance=264`，margin snapshot `d=263 / margin −63`）；处置 = ② 定位并**修掉**挡住 remedy 的 ⑦b 激活闸缺陷（③，正/负控制见 ④，回归控制见 ③ 的 control 27c）→ ③ `upgrade-face` 真跑 `PRODUCER_RC=0` / `UPGRADE-PAIR OK`（⑤）→ ④ 判据 `EXIT=0`、AC-239 `d=0 / margin 200`（⑥）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **已修掉**：缺陷修在 `plugin/scripts/verify-deliver-coldstart.sh` ⑦b ①b（`ac239_prepare_tracked_tree()` + selfcheck control 27c）；改后 AC-239 由 `d=263 / margin −63` 变为 `d=0 / margin 200`，载体 `:482` 与 AC-238 `:481` 在**同一 `project_root`** 上成对落账（`UPGRADE-PAIR OK`）。

## DoD
- [x] 上面的判据实跑通过 —— ⑥ 逐字贴出 criterion 的七行 freshness + `CRITERION_EXIT=0` + `goal gate AC-214` `verdict: pass`；并给出 K=0 负控制（EXIT=1）证明判据能取假；④ 给出修复的两个方向（提交前 rc=1 / 提交后 rc=0 + driver_alive=1）与 hermetic 回归控制（`--selfcheck` `committed=1 clean_noop=1 nogit=1`）；scoped 门 31/31 pass。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 产出者与代码修复都由本任务的**派发链 worker** 执行（⑤ 的命令与远端日志），探针职责止于立案。

## Touches
- `plugin/freshness-producers.json`
- `plugin/scripts/verify-deliver-coldstart.sh`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-139c5b66.md`

## Blocker

**2026-12-08T00:22:10.978Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: __PERFILE__ duration_ms=3029 plugin/test/sh-census-check.test.mjs passed=false end_ms=1796689142560 cpu_ms=2506.092 mem_peak_kb=237212
- run_id：wk-prod-anchor
- session_id：bbc3fae1-87a2-4a04-9d9e-c3e01a48583d

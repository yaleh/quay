---
id: gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18-r20261221T005126Z
title: "freshness-refresh: newest AC-238 evidence is 2026-12-16T08:03:31Z
  (112.65h old) at d=178 of K=200; a burst hour advances the delivery face 12
  commits, so the remaining 22 commits a"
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
newest AC-238 evidence is 2026-12-16T08:03:31Z (112.65h old) at d=178 of K=200; a burst hour advances the delivery face 12 commits, so the remaining 22 commits are ~1.8h of wall clock while the producer itself needs ~0.4h plus the 2h observation interval — start now or the window closes before it finishes

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797814286581` · ts `2026-12-21T00:51:26.581Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|freshness-stale-goal-009-ac-238`
- 观测符号：`upgrade-face`、`GOAL-009-AC-238`、`measureDeliveryFaceDistance`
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
- statement: 修复后 `freshness-refresh|freshness-stale-goal-009-ac-238` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T00:51:26.581Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `freshness-stale-goal-009-ac-238`（routine `freshness-refresh`，runId `freshness-refresh-1797814286581`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

**处置 = 修掉：requested action（驱动主机上重跑 `upgrade-face`，`--hosts B` + `--ac239-e2e`，配一份目标主机网关认得的 profile）已由【本任务的派发链】真跑并落账 —— `PRODUCER-EXIT=0`，**AC-238 与 AC-239 两条载体记录同一次运行写出，`d` 从 179 归 0。**

⛔ 这不是「已注意到」；⛔ 也不是例程代跑（⑤ 给出 DoD2 的直接读数）。本任务做三件事：① 独立复核 finding 的读数；② **自己**执行 requested action；③ 当场重跑判据取自己的读数。

### ① 复核：finding 的读数 vs 我当场实测（⛔ 不把别人的读数冒充成我的）

| 量 | 来源 | 读数 |
|---|---|---|
| finding 自报 margin | `.quay/routine-findings.jsonl`，`runId=freshness-refresh-1797814286581` / `findingId=freshness-stale-goal-009-ac-238`（逐字） | `"margin":22`，`"ts":"2026-12-21T00:51:26.581Z"` |
| finding 点名的旧证据时刻 | 同上 `rationale` 逐字 | `2026-12-16T08:03:31Z`（112.65h） |
| AC-238 记录数（**我实测**，跑前） | 解析载体，`ac == "GOAL-009-AC-238"` | **20** |
| AC-238 最新记录（**我实测**，跑前） | 载体第 **527** 行 | `ts=2026-12-16T08:03:31Z` / `build_sha=31f7979e8275…` / `project_root=/home/yale/quay-verify-upgrade-31f7979e-root` |
| AC-239 记录数（**我实测**，跑前） | 同上，`ac == "GOAL-009-AC-239"` | **14**（最新同为 `2026-12-16T08:03:31Z`，同 root） |
| 载体基线（**我实测**，跑前） | `wc -l` + `md5sum` | **550** 行 / `abac12cfdf23fca114757702260ba655` |
| d（**我实测**，用声明的实现） | `freshness-producer-coverage-check.ts --delivery-face-distance 31f7979e… --json` | `state=computed distance=179` over `31f7979e…..develop`：`169` non-merge + `10` content merge，`127` bookkeeping merge 被证无内容 |

⇒ finding 的三条读数（margin 22 / 旧证据 `2026-12-16T08:03:31Z` / 在窗口内）本轮**逐条复现**；d 从立案时的 178 涨到 **179**（窗口仍在收窄）⇒ `act-now` 判读成立，⛔ 不是误报。

### ② requested action 的前置逐条当场复核（⛔ 不推断，逐条取读数）

| 前置（`plugin/freshness-producers.json` 的 `preconditions`） | 当场读数 |
|---|---|
| 0 号：本机 → B 的 ssh 被授权 | `ssh -o BatchMode=yes -o ConnectTimeout=8 yale@orangevps.wan.hwang.men 'echo PROBE-OK; df -h /'` ⇒ `PROBE-OK` / **rc=0** |
| 目标机空余磁盘 | `/dev/sda1 96G 90G **6.3G** 94% /` ⇒ 够放 749M 隔离副本 |
| aged 源在 B 上存在 | `/home/yale/work/meta-cc-aged-ac238-copy` 存在 |
| `--driving-profiles` 必须是**目标主机网关认得**的模型名 | 文件 `/data/home/yale/work/quay-driving-profiles-target.yml` 的 `worker-default.model: deepseek-v4-pro-anthropic`；当场实测 `claude-fjdac -p "reply with exactly: MODEL-OK" --model deepseek-v4-pro-anthropic` ⇒ **`MODEL-OK` rc=0**（`[claude-code:unrecognized_model]` 是既知非致命装饰警告，见该 profiles 文件注释）。⛔ 未原样推本仓 `.quay/profiles.yml`（`v4.1flash` 是驱动主机网关专属，B 会 400） |

### ③ 真跑：逐字命令与产出者的自报读数

```
$ bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade \
    --upgrade-source work/meta-cc-aged-ac238-copy --ac239-e2e --hosts B --force \
    --root /data/home/yale/work/quay \
    --driving-profiles /data/home/yale/work/quay-driving-profiles-target.yml
develop-deliver: develop tip = eab479153f8c (eab479153f8cb8035b780da1442c80cdd5c25e14)
  → quay-0.40.0-dev.tgz / quay-native-0.40.0-dev.tgz          # build 在 develop-tip 的临时 worktree 里
develop-deliver: B (orangevps.wan.hwang.men) remote stdout persisted → .quay/verify-upgrade-remote-B-eab47915.log (rc=0)
EVIDENCE-TRANSPORT appended=4 carrier=…/.quay/productization-verification.jsonl evidence=…/verify-upgrade-evidence-B-eab47915.jsonl
develop-deliver: evidence-completeness COMPLETE present=2
develop-deliver: B (orangevps.wan.hwang.men) — declared ac set [GOAL-009-AC-238 GOAL-009-AC-239] transported into …/productization-verification.jsonl ✓
develop-deliver: upgrade-pairing UPGRADE-PAIR OK host=orangevps roots=/home/yale/quay-verify-upgrade-eab47915-root
develop-deliver: --verify-upgrade OK — GOAL-009-AC-238 record transported into …/productization-verification.jsonl
PRODUCER-EXIT=0
```

远端日志 `.quay/verify-upgrade-remote-B-eab47915.log` 的判据字段（逐字，⛔ 不转述）：

```
ts=2026-12-21T01:14:18Z | project=quay-verify-upgrade-eab47915 | root=/home/yale/quay-verify-upgrade-eab47915-root
AC238_EVALUATED=1
AC238_PRE_TASK_COUNT=103 AC238_POST_TASK_COUNT=103
AC238_PRE_UPGRADE_RUNTIME_AGE_DAYS=122.093 AC238_RUNTIME_REPLACED=1
AC238_TASK_LIST_OK=1 AC238_TASKSET_STABLE=1 AC238_SAMPLE_TASK=AC118-001
AC238_RETIRED_MATCHES_PRE=1
AC239_EVALUATED=1
AC239_PROJECT_ROOT=/home/yale/quay-verify-upgrade-eab47915-root   # 与 AC238_PROJECT_ROOT 逐字一致
AC239_TASK_ID=ac239-subagent-session-id-scan AC239_TASK_CREATED=1 AC239_DRIVERS_STARTED=1
AC239_PROFILES_STATUS=configured
AC239_TOOLCHAIN_STATUS=resolved
AC239_BASELINE_STATUS=compatible
AC239_TASK_STATUS=done AC239_COMMIT_SHA=14c2e58ef57f AC239_GATE_EVENTS=158 AC239_PRODUCED_BY_DRIVER=1
AC239_WRITTEN_THIS_RUN=1
VERIFY-RC 0
EVIDENCE-LINES 4
```

**墙钟端到端 = 14m15s（0.238h）**：进程起 `2026-12-21T01:11:05Z` → 本地日志末行 `01:25:20Z`（`stat` 的 mtime，⛔ 不是自报时间戳）。

### ④ 落账：载体新增与判据现跑（都是我自己读的）

| 量 | 跑前 | 跑后 |
|---|---|---|
| 载体行数 / md5 | 550 / `abac12cf…` | **554** / `720cc9759f18d9b4e876ed6f3c24d563` |
| `GOAL-009-AC-238` 条数 | 20 | **21**（第 **551** 行，`ts=2026-12-21T01:14:18Z`，`build_sha=eab479153f8cb8035b780da1442c80cdd5c25e14`，`project_root=/home/yale/quay-verify-upgrade-eab47915-root`，`runtime_replaced=true`，`isolated_copy=true`，`upgrade_init_rc=0`，`taskset_stable=true`） |
| `GOAL-009-AC-239` 条数 | 14 | **15**（第 **552** 行，同 `ts` / 同 `project_root` / 同 `build_sha`，`task_status=done`，`commit_sha=14c2e58ef57ff617b9b725ee060d81364811c555`，`gate_events=158`，`produced_by_driver=true`） |
| 配对断言（我实测，⛔ 不只「两行都在」） | — | `same ts: true` / `same root: true` / `same build_sha: true` ⇒ `UPGRADE-PAIR OK` 在**成功方向**上复现 |
| 判据现跑（AC-214 criterion 原样，cwd=主检出） | `freshness GOAL-009-AC-238: 179/200 (margin 21)` | **`freshness GOAL-009-AC-238: 0/200 (margin 200)`**，`freshness GOAL-009-AC-239: 0/200 (margin 200)`，**EXIT=0** |
| margin 快照（criterion 自己写的） | `at 2026-12-21T01:15:43Z`：AC-238 `d=179 margin=21 age=113.20h evidence_ts=2026-12-16T08:03:31Z` | `at 2026-12-21T01:26:36Z`：AC-238 `d=0 margin=200 age=0.20h evidence_ts=2026-12-21T01:14:18Z`（AC-239 逐字相同）；`producer_latest_ts` `2026-12-17T16:27:46Z` → **`2026-12-21T01:14:18Z`** |

**负控制（硬规则 4 推论二：恒零的读数携带零信息）**：同一条命令、同一个工作树，把 `--from` 换回**旧** `build_sha` ⇒ `distance=179`（`contentCommits=169 contentMerges=10 bookkeepingMerges=127`）。⇒ 新读数的 `0` 是「证据就在交付面 tip 上」，⛔ 不是仪器卡在零。

**诚实披露（⛔ 不冒领）**：`appended=4` 的另两条是 `AC88` 与 `GOAL-009-AC-201`；副作用是 **AC-201 的 d 也从 120 归 0**。那是产出者自己的附带记录，⛔ 不是本 finding 的主体，也不构成本任务的处置结论。

### ⑤ 处置结论（可核）+ DoD2 的读数

**修掉。** 判据从 `179/200 (margin 21)` 变为 `0/200 (margin 200)`，`EXIT=0`；陈旧证据这一条**已经不成立**，subject 离开立案窗口（余量从 21 个交付面提交变为 **200**，远超本轮阈值 28.56）。

**DoD2「探针只立案不执行」的直接读数**（⛔ 不是自述）：
- 探针规格自己钉死的边界：`plugin/probes/freshness-refresh.md:32` 逐字 `⛔ **FILE ONLY. DO NOT EXECUTE ANY PRODUCER.**`
- 该轮例程的 `scan-round` 记录（`runId=freshness-refresh-1797814286581`）`notes` 末段逐字：`… this proves authorization/source/disk only — the per-run target-recognized profiles input and AC-205's live-inbound-session precondition were NOT re-evaluated, **and no producer was executed (FILE-ONLY)**.`
- 时间线可核：finding `00:51:26Z` 立案 → 载体在该时刻仍是 550 行 / `abac12cf…`、AC-238 最新仍 `2026-12-16T08:03:31Z`（即立案后**零产出**）→ 本派发链 `01:11:05Z` 起跑 → `01:25:23Z` 落账。`filing-round` 记录逐字 `"filed":["…-ac-238-…","…-ac-239-…"]` ⇒ 探针只立了两个任务，没有执行任何产出者。

### ⑥ 阈值算术（代入值各自的出处，⛔ 无自由常数）

```
阈值 = (W_p + I) × R / K = (0.38h + 2.0h) × 12 / 200 = 28.56 / 200 = 0.1428
  W_p = 0.38  ← plugin/freshness-producers.json  upgrade-face.wallclock_hours
  I   = 2.0   ← .quay/config.yml:246  trigger: interval:120m  (120/60)
  R   = 12    ← finding 那一轮 probe 自报的实测**最坏小时桶**（均值 1.643/h；probe 规定用最坏值）
  K   = 200   ← .quay/goal-freshness-margin.json  "k"
立案时 margin/K = 22/200 = 0.1100 ≤ 0.1428  ⇒ 立案正确
跑前    margin/K = 21/200 = 0.1050 ≤ 0.1428  ⇒ 窗口确实在收窄（d 178→179）
跑后    margin/K = 200/200 = 1.0000 ≫ 0.1428 ⇒ 离开窗口
```

### ⑦ 边界 / 未做（⛔ 不以沉默代替）

- **改了 `plugin/freshness-producers.json` 的哪一处**：只改 `upgrade-face._wallclock_measured`（provenance 散文），记录本轮端到端复测 **14m15s（0.238h）** 与三样本离散度；**`wallclock_hours` 仍是 `0.38`，⛔ 未改数值**。理由是该字段自己的指令「treat 0.38 as a floor to re-measure」——复测结果**低于** 0.38，而 W 只会**抬高**阈值 ⇒ 0.38 是「早报（安全）」那一侧，把它降到今天的样本会把阈值推向「晚报（丢窗口）」的错方向（硬规则 4 推论二的反向用法）。⛔ 也没有把运行史写进映射的其它字段。
- ⛔ **未跑 coldstart-face**：AC-203/205/207/232 本轮仍是 `d=120 margin=80`（另一条产出者、另一个主体集合），本 finding 不涉及它们，⛔ 不顺手冒领。
- ⛔ **未冒充 Effect Prediction 已验证**：下一轮 `freshness-refresh`（`interval:120m`）才判「同一 concept_key 不再复发」；本任务只给**前置读数**（该 concept_key 的 `finding` 记录目前仍是立案那 1 条）。
- ⚠️ **一处诚实的机制观测（观察项，⛔ 不是新前置）**：`upgrade-face` 的**一次运行同时**刷新 AC-238 与 AC-239，而姊妹任务 `gap-routine-freshness-refresh-freshness-stale-goal-009-ac-239-93e10a2b` 由**同一轮** finding 立出、与本任务**同在 pool 里**。两条任务若被并发派发，会在**同一 develop tip** 上算出**同一远端 root**（`/home/yale/quay-verify-upgrade-<sha8>-root`，脚本内无锁）⇒ `rm -rf` / `cp -a` 互相踩。本轮实测并发**未发生**（跑前 `ps` 无第二条 `develop-deliver-tgz.sh`，跑中轮询亦然）。按硬规则 12 记为观察项（发生率 1），⛔ 不因此加阻塞前置。
- **共享检出未被污染（可核）**：跑前、跑中、跑后三次 `git status --porcelain --untracked-files=no`（主检出）均为空；产出者只写 `.quay/` 下 gitignore 的运行时载体与它自己的 build worktree（跑完自行 `worktree remove`）。⚠️ 残留一个分支 `deliver-build-eab479153f8c`（脚本的孤儿清扫发生在**下一次** build 开头，属其既有契约，未手删）。
- **黑轴记录**（本任务无 `packages/` 代码改动、无新增依赖边）：

该轴仍暗,理由:本任务只复核并处置一条例程 finding（跨机产出者重跑 + 载体落账），无 packages/ 代码改动、无新增/删除依赖边，L_D/L_G 结构读数不随载体记录刷新而移动

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-freshness-stale-goal-009-ac-238-08ff4a18-r20261221T005126Z.md`
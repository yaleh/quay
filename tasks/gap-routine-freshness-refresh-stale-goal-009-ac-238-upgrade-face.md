---
id: gap-routine-freshness-refresh-stale-goal-009-ac-238-upgrade-face
title: "freshness-refresh: margin 26 (13.0% of K) is inside the 26.18-commit
  window one 22m49s upgrade-face run plus one 120m interval can consume at the
  measured 11 commits/h peak, and th"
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
margin 26 (13.0% of K) is inside the 26.18-commit window one 22m49s upgrade-face run plus one 120m interval can consume at the measured 11 commits/h peak, and this subject's evidence is already 85.14h old (2026-12-12T10:31:44Z) with no upgrade-face record since 2026-12-14T02:40:06Z.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `freshness-refresh` · probe `freshness-refresh` · runId `freshness-refresh-1797407347812` · ts `2026-12-16T07:49:07.812Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`freshness-refresh|stale-goal-009-ac-238-upgrade-face`
- 观测符号：`upgrade-face`、`measureDeliveryFaceDistance`、`check_upgrade_pairing`
- 涉及文件：
- `plugin/freshness-producers.json:180`
- `.quay/goal-freshness-margin.json:1`
- `.quay/productization-verification.jsonl:526`
- kind：`stale-subject`
- verdict：`act-now`

## Requested action
re-run upgrade-face on the driving host (`--hosts B`); BatchMode ssh to B returns rc=0 from here as of 2026-12-16T07:51Z.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `freshness-refresh|stale-goal-009-ac-238-upgrade-face` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T07:49:07.812Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `stale-goal-009-ac-238-upgrade-face`（routine `freshness-refresh`，runId `freshness-refresh-1797407347812`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

**处置 = 修掉：requested action（在驱动主机 `--hosts B` 上重跑 `upgrade-face`）已在立案后 **14m23s** 由派发链真跑并落账，AC-238 的交付证据因此从陈旧变为新鲜。**
⛔ 这不是「已注意到」；⛔ 也不是本任务又跑了一遍跨机产出者（理由见 ③）。本任务做的是**独立复核「那次运行确实发生了、确实刷新了 AC-238」**，以及**当场重跑判据**取自己的读数。

### ① 复核：立案读数 vs 现在的载体（我实测的是【现在】，⛔ 不把别人的读数冒充成我的）

| 量 | 来源 | 读数 |
|---|---|---|
| finding 自报 margin | `.quay/routine-findings.jsonl:4790`（逐字） | `"margin":26`，`"ts":"2026-12-16T07:49:07.812Z"` |
| finding 点名的旧证据时刻 | 同上，`rationale` 逐字 | `2026-12-12T10:31:44Z` |
| AC-238 记录数（**我实测**） | 解析载体 `ac == "GOAL-009-AC-238"` | **20** 条 |
| AC-238 最新记录（**我实测**） | 载体第 **527** 行 | `ts=2026-12-16T08:03:31Z` / `build_sha=31f7979e8275…` / `project_root=/home/yale/quay-verify-upgrade-31f7979e-root` / `pre_upgrade_runtime_age_days=117.377` / `runtime_replaced=true` / `upgrade_init_rc=0` / `isolated_copy=true` / `task_list_ok=true` / `taskset_stable=true` |
| 载体行数（**我实测**） | `wc -l` | **530** |
| 判据现跑（**我实测**，AC-214 criterion 原样，cwd = 主检出） | `python3 /tmp/ac214-criterion.py` | `freshness GOAL-009-AC-238: 2/200 (margin 198)`，**EXIT=0** |
| margin 快照（**我实测**） | `.quay/goal-freshness-margin.json` @ `2026-12-16T09:07:18Z` | `GOAL-009-AC-238: d=2 / margin=198 / evidence_age_hours=1.06 / evidence_ts=2026-12-16T08:03:31Z` |

⇒ **最新证据时刻 `08:03:31Z` 晚于 finding 的立案时刻 `07:49:07.812Z`**（差 14m23s）；旧证据 `2026-12-12T10:31:44Z` 已是**上一代**，仍在载体第 504 行可查（⛔ 未删除、未改写：硬规则 5 的载体不可变面）。

### ② 归因与「这是真运行」的独立证据（⛔ 不采信姊妹任务的叙述，逐条自己读）

- **同一个 runId 立了两个任务**（`filing-round` 记录逐字 `"filed":["…-ac-238-…","…-ac-239-…"]`，`"remedy_availability":"executable"`）：`upgrade-face` 的**一次运行同时**写 AC-238 与 AC-239（`freshness-producers.json:195-198` 的 `subjects` 两项）。⇒ 姊妹任务 `gap-routine-freshness-refresh-stale-goal-009-ac-239-upgrade-face` 的派发链执行的那一次运行，**同时**是本任务 requested action 的执行（其 `## Evidence` ② 记有逐字命令行与 `VERIFY-RC 0`）。
- **运行确实发生**（读产出者自己的远端日志 `.quay/verify-upgrade-remote-B-31f7979e.log`，⛔ 不转述）：
  - 头行：`ts=2026-12-16T08:03:31Z | project=quay-verify-upgrade-31f7979e | root=/home/yale/quay-verify-upgrade-31f7979e-root`
  - 第 103 行：`AC238_EVALUATED=1 (1 = 四件读数全成立并已写记录；0 = 未评估 ≠ 不合格——硬规则 3b)`
  - 第 104–108 行：`AC238_PROJECT_ROOT=…/quay-verify-upgrade-31f7979e-root`、`AC238_PRE_TASK_COUNT=103 AC238_POST_TASK_COUNT=103`、`AC238_RUNTIME_REPLACED=1`、`AC238_TASKSET_STABLE=1`
  - 第 126 行：`VERIFY-RC 0`
  - 文件 mtime `2026-12-16T08:44:32Z` ⇒ 本次运行跨 **08:03:31 → 08:44:32（41m01s）**（= 尾部段 ⑦ 的跨机拷贝 + 升级 + e2e 的全过程，⛔ 不是一条自报的时间戳）。
- **AC-238 与之配对**（我实测的逐项断言，⛔ 不只「两行都在」）：载体第 527 行（AC-238）与第 528 行（AC-239）`same root: true` / `same ts: true` / `same sha: true` ⇒ finding 的判读「same run as AC-238」在本轮**成功方向**上复现。
- 记录里的 `isolated_copy:true` / `runtime_replaced:true` / `upgrade_init_rc:0` 只可能在 ⑦ 的 `cp -a` **成功**后出现 ⇒ 本次走过的是一条**完整合格**路径，⛔ 不是 ENOSPC/PARTIAL 那两条失败形态。

### ③ 处置结论（可核）

**修掉。** 判据从 finding 的 `margin 26` 变为 `margin 198`（**7.6 倍**于立案阈值 26.18），且 `EXIT=0`：
陈旧证据这一条**已经不成立**，subject 离开立案窗口。

**⛔ 本任务没有再跑一遍产出者，这不是省事，而是正确动作**：`upgrade-face` 的一次运行对两个主体同时生效 ⇒ 重跑只会重复一次 **41 分钟的跨机运行**（B 机上 `rm -rf` + `cp -a` 749M 的 aged 源 + 起 driver 跑 e2e），并把同一条读数以新 `ts` 再写一遍，**不改变任何判据取值**。requested action 的字面目标（「re-run upgrade-face on the driving host, `--hosts B`」）在 `08:03:31Z` 已被满足，本任务核验的是它**已被执行且有效**。

### ④ 阈值算术（可审计，代入值各自的出处）

```
(W_p + I) × R / K = (0.38h + 2.0h) × 11 / 200 = 26.18 / 200 = 0.1309
   W_p = 0.38  ← freshness-producers.json:182  "wallclock_hours": 0.38
   I   = 2.0   ← .quay/config.yml:246          trigger: interval:120m  (120/60)
   R   = 11    ← finding 自报的实测峰值（probe 取 worst bucket，⛔ 不是均值）
   K   = 200   ← .quay/goal-freshness-margin.json  "k": 200
立案时  margin/K = 26 / 200  = 0.1300  ≤ 0.1309  ⇒ 立案正确（⛔ 不是误报：0.1300 与 0.1309 相差 0.0009 = 0.18 个提交）
现在    margin/K = 198 / 200 = 0.9900  ≫ 0.1309  ⇒ 远离窗口（差 0.8591 ≈ 172 个交付面提交的余量）
```

### ⑤ 边界 / 未做（⛔ 不以沉默代替）

- ⛔ **未改 `plugin/freshness-producers.json`**（Touches 里那一行）：逐项复核——`command` 已同时带 `--verify-upgrade` 与 `--ac239-e2e`；`wallclock_hours: 0.38` 已是实测值；`_ac239_refresh_shape`(ii) 已写明落账发生在判定之前。本次**没有新的机制事实**可以加进去，而该文件头部钉死单源原则（`_comment` 明写「The field lives IN A SCRIPT, never in the README」的同族纪律）⇒ ⛔ 不把运行史写进载体映射。
- ⛔ 未改任何 `packages/` 代码、未改 K、未改判据/criterion、未删或改写任何载体记录、未动 ssh/磁盘等跨机前置。
- ⛔ **不冒充 Effect Prediction 已验证**：下一轮 `freshness-refresh`（`interval:120m`）在 `09:49Z` 之后才发生，而本任务在 `09:1xZ` 收尾；此处只给前置读数（`concept_key` 出现次数目前仍为 1，即立案那一条）。「不再复发」要由下一轮自己判。
- 一处诚实更正（不掩盖）：finding 的 `files` 里 `"…jsonl:526"` 的**行号**不是稳定标识 —— 立案时它是载体末行（当时 526 行），现在第 526 行是一条 `GOAL-009-AC-201` 记录，AC-238 的最陈旧记录在第 504 行、最新在第 527 行。⛔ 行号会随追加漂移；稳定的定位法（判据本身用的就是它）是 `ac` + 取最大 `ts`。

- 该轴仍暗,理由:本任务无 packages/ 代码改动、无新增依赖边，只复核并处置一条例程 finding 的跨机运行史；L_D/L_G 结构读数不随载体记录刷新而移动

## Touches
- `plugin/freshness-producers.json`
- `tasks/gap-routine-freshness-refresh-stale-goal-009-ac-238-upgrade-face.md`
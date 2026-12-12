---
id: gap-goal918-phase2-baseline-refreeze
title: GOAL-918 phase-2：重冻 72h 基线到
  2026-12-09T17:00Z→2026-12-12T17:00Z，保持护栏语义不变并按 AC-970 重测不重叠两臂
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**裁定（人 2026-12-12，选项 A）**：humanIntervention 护栏在当前窗口结构上不可关闭（`7/91=7.69%`，≤1% 需 700 landed；见 `gap-goal918-human-intervention-guardrail-causes`）。按 goal 的分阶段设计，**重冻一个 72h 基线窗口**，保持护栏语义逐字不变，让 phase-1 的提案爆发期落入新基线。

新基线窗口（72h，滑动到当前阶段边界）：
- startIso = `2026-12-09T17:00:00.000Z`
- endIso = `2026-12-12T17:00:00.000Z`
- hours = 72

phase-2 候选臂从 `2026-12-12T17:00:00Z` 起（producer 取 `max(changeAnchor, baselineEnd)`），与基线臂**不重叠**（AC-970）。必须同时更新的两处正本：`plugin/scripts/throughput-ab.ts` 的 `BASELINE_WINDOW` 常量，以及冻结 artifact `docs/analysis/execution-throughput-profile-72h.json/.md`（用 `execution-throughput-profile.ts --end 2026-12-12T17:00:00Z --window-hours 72` 重新生成；artifact 的 window 必须与常量逐字相等，否则 producer 的 control 会 `artifact-window-mismatch`）。

## Contract

measure phase2-window = `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/phase2.json --json` 输出里的字段 baseline.windowStart, baseline.windowEnd, candidate.windowStart
band phase2-window = `baseline.windowStart === "2026-12-09T17:00:00.000Z"` 且 `baseline.windowEnd === "2026-12-12T17:00:00.000Z"` 且 `candidate.windowStart >= baseline.windowEnd`
invariant arms-disjoint = AC-970 的两臂不重叠在重测后仍成立；护栏判据的阈值/字段语义逐字未变
invoke `node --test plugin/test/throughput-ab.test.mjs`
control 把 `BASELINE_WINDOW.endIso` 改回旧值而 artifact 不动 ⇒ producer 的输出 `evaluated:false` 且 `reasons` 含 `baseline-artifact-window-mismatch`（⛔ 不是 exit 1：producer 的 exit 0 只表示「写出了载体」，评估失败以 evaluated/reasons 表达；实测 2026-12-12T17:18Z 已得到该读数），证明两处必须一起改
resume n/a: 本任务不改 driver 生命周期或轮次续跑状态

## AC

- [x] AC1 常量更新：`BASELINE_WINDOW = { startIso: "2026-12-09T17:00:00.000Z", endIso: "2026-12-12T17:00:00.000Z", hours: 72 }`；贴 `git diff`。
  - 提交 `8def7834f`（分支 `task/gap-goal918-phase2-baseline-refreeze`），`git diff 8def7834f^..8def7834f -- plugin/scripts/throughput-ab.ts` 的相关 hunk：
    - `-  startIso: "2026-12-07T23:00:00.000Z",` → `+  startIso: "2026-12-09T17:00:00.000Z",`
    - `-  endIso: "2026-12-10T23:00:00.000Z",` → `+  endIso: "2026-12-12T17:00:00.000Z",`
    - `   hours: 72,`（未变）
- [x] AC2 artifact 重生成：`node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts --project quay=<root> --end 2026-12-12T17:00:00Z --window-hours 72 --out-json docs/analysis/execution-throughput-profile-72h.json --out-md docs/analysis/execution-throughput-profile-72h.md`；artifact 的 window 与常量逐字相等，贴读数。
  - `<root>` 取**生产根** `/data/home/yale/work/quay`（不是临时 worktree 路径，否则 artifact 的 `replayCommand` 会钉住一个会被回收的路径）：`--project quay=/data/home/yale/work/quay --end 2026-12-12T17:00:00Z --window-hours 72`。
  - artifact `window` = `{"start":"2026-12-09T17:00:00.000Z","end":"2026-12-12T17:00:00.000Z","hours":72,"timezone":"UTC"}` ⇒ 与 `BASELINE_WINDOW` 逐字相等（`startIso`/`endIso`/`hours` 三项）。
  - artifact `projects[quay].landed` = `{"acceptedTasks":116,"landedCommits":125,"windowHours":72,"tasksPerHour":1.611111}`。
  - artifact `projects[quay].retry` = `{"nTasks":116,"nRounds":162,"roundsPerTaskP50":1,"roundsPerTaskP95":3,"excludedNoWorkerEnd":73}`（护栏 control 用它对账；旧 artifact 的 36/55 已随窗口作废）。
  - md 首行：`> 生成于 2026-12-12T17:31Z 前后 · 窗口 2026-12-09T17:00:00.000Z → 2026-12-12T17:00:00.000Z（UTC，72h）`。
  - `plugin/test/throughput-ab.test.mjs` 里读**真实 artifact** 的那条 pin 同步更新为 `acceptedTasks=116` / `tasksPerHour=quantize(116/72)=1.611111`，并断言 artifact window 与 `BASELINE_WINDOW` 相等。
- [x] AC3 真实重测（任务 worktree 内，真实 git 历史）：跑 producer `--out <worktree>/.quay/throughput-ab.json`，贴 `baseline.windowStart/End`、`candidate.windowStart/End`、`candidate.landedTasks`；断言 `candidate.windowStart >= baseline.windowEnd`（AC-970）。⛔ 不要求 worker 写主检出载体。
  - `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root <worktree> --out <worktree>/.quay/throughput-ab.json --json`，EXIT 0：
    - `baseline.windowStart` = `2026-12-09T17:00:00.000Z`，`baseline.windowEnd` = `2026-12-12T17:00:00.000Z`，`baseline.landedTasks` = `116`，`baseline.acceptedLandedTasksPerHour` = `1.611111`，`baseline.evaluated` = `true`
    - `baseline.control.reproduced` = `true`：`recomputed 116 distinct / 72h = 1.6111111111111112 tasks/h (1.611111 at the artifact's 6dp precision); artifact 116 / 72h = 1.611111`
    - `candidate.windowStart` = `2026-12-12T17:00:00.000Z`，`candidate.windowEnd` = `2026-12-12T17:30:53.286Z`，`candidate.landedTasks` = `1`，`candidate.evaluated` = `false` / `candidate-sample-too-small`（下限 10）
    - **AC-970 断言：`candidate.windowStart (2026-12-12T17:00:00.000Z) >= baseline.windowEnd (2026-12-12T17:00:00.000Z)` ⇒ true（相等）**；`method.windowOverlap.armsDisjoint` = `true`
  - 护栏三份 carrier 在 worktree 里不存在，故本次把**生产 `.quay/{worker-outcome,task-status-events,fan-in-step-trace}.jsonl` 复制进 worktree 的 `.quay/`** 再跑（只读生产文件，⛔ 未写主检出载体）；复制后 `guardrails.evaluated` = `true`、`control.baselineWorkerRoundsReproduced` = `true`。
  - **Contract 的负控制已实测**：把 `BASELINE_WINDOW.endIso` 改回 `2026-12-10T23:00:00.000Z`、artifact 不动再跑 ⇒ **EXIT 0**，`evaluated:false`，`reasons` 含 `baseline-artifact-window-mismatch`，detail = `artifact window {"start":"2026-12-09T17:00:00.000Z","end":"2026-12-12T17:00:00.000Z","hours":72} != frozen {"startIso":"2026-12-09T17:00:00.000Z","endIso":"2026-12-10T23:00:00.000Z","hours":72}`；随后 `git checkout --` 复原，工作树 clean。
- [x] AC4 四条 gate 重跑：`goal gate AC-973/975/976/977`，贴 verdict；如实报告新候选臂样本不足导致的 not-evaluable/fail（⛔ 不得为换绿改阈值或补样本）。
  - `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-<n> --root <worktree> --json`（carrier = 上条 worktree 内 `.quay/throughput-ab.json`）：
    - **AC-973 `fail`**：`guardrails not satisfied: firstLandingRate: dropped 70.43pp > 2pp | workerRoundsPerTask.P50: +100.00% > 5% | regressionPerLandedTask: +91.38pp > 1pp`。成因是**候选臂只有 1 个 landed 样本**（`candidateLandedWithWorkerRounds=1`；该样本 1/1 计为回滚、0/1 首轮落地），⛔ 不是阈值改动或样本补充：`guardrails.evaluated=true`、`control.baselineWorkerRoundsReproduced=true`，判定逻辑与阈值逐字未动。
    - **AC-975 `fail`**：`candidate.evaluated=false (a not-evaluated arm must not read as a complexity-matched pass) | matched changedLines/touches/testTier: no stratum has n>=5 in BOTH arms`。同样是候选样本不足的预期态。
    - **AC-976 `pass`**（`acceptance passed (exit 0)`）。
    - **AC-977 `pass`**（`acceptance passed (exit 0)`）。
  - ⛔ 未放宽任何判据、未补样本、未改 carrier 以换绿；新候选臂从 0 起，`goal achieved` 不宣称。
- [x] AC5 回归：`node --test plugin/test/throughput-ab.test.mjs` exit 0（fixture 若钉住旧窗口，按符号/新窗口更新）；scoped 门 + 机械 fan-in 绿。
  - `node --test plugin/test/throughput-ab.test.mjs` ⇒ `# tests 39 / # pass 39 / # fail 0`，exit 0。
  - fixture 已按符号改：所有 fixture 时刻由 `BASELINE_WINDOW` **派生**（`NOW_MS = baselineEnd + 90min`、基线落地按窗口均分、候选 extras 从 `baselineEnd + 5min` 起、status/worker-outcome carrier 时刻同样派生），并新增 `(c2)` 臂钉住「6dp 量化后的速率必须复现 + 未量化 artifact 仍判不复现」。
  - scoped 门：`bash scripts/test.sh --for-task gap-goal918-phase2-baseline-refreeze --allow-thin` ⇒ **EXIT 0**（首次 exit 3 是 `PREBUILT_DIST_MISSING`，在 worktree 内跑了 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 后复跑；两个 dist 均 gitignored，工作树无 tracked 改动）。
  - 机械 fan-in 由 worker-driver 在本会话退出后执行 —— 本行不预称其绿；它的 verdict 是 done flip 本身的产物。
- [x] AC6 护栏语义未变：`git diff` 证明只改 `BASELINE_WINDOW` 常量、artifact 与测试 fixture，不改 `buildGuardrails` 的阈值/字段。
  - `buildGuardrails`（`throughput-ab.ts:1508` 起，含 bounds/verdicts/字段名）**零 hunk**：`git diff 8def7834f^..8def7834f` 里没有任何一行落在该函数体内；四条护栏的阈值与字段语义逐字未变（AC-973 的 fail 正是它们照旧生效的读数）。
  - **如实披露：本 diff 超出了本 AC 列出的三处（常量/artifact/fixture）**，另有两处改动，均非护栏语义：
    1. **基线 control 的精度对齐**（`BASELINE_RATE_TOLERANCE` **未改**，仍 1e-9）：control 把 git 重算出的速率先量化到 artifact 自己的发布精度（新增 `BASELINE_RATE_DECIMALS=6`，来自 `execution-throughput-profile.ts` 的 `ratio()` 6dp 取整）再比。原因：旧窗口 `36/72 = 0.5` 恰在 6dp 上精确，所以 1e-9 容差从没暴露过；`116/72 = 1.611111…` 不精确 ⇒ 不改则 control 恒判 `baseline-not-reproduced`（恒假检查，硬规则 4c 的镜像形态），冻结基线将永久不可评估。计数仍**逐字精确**比较，两条读数（全精度 + 量化后）都写进 `baseline.control`；**可证伪性**由 `(c2)` 臂钉住：未量化的 artifact 仍判 `reproduced:false`。
    2. `plugin/scripts/capability-catalog-declarations.json` 里该工具的 QUESTION / INVALIDATION 两行**删掉了硬编码的旧基线数值**，改为指向 artifact + `BASELINE_WINDOW`（避免再造一份会漂移的副本）。已加入 `## Touches`。

## DoD

- AC1–AC6 全绿；AC-970 两臂不重叠。
- 落地后由 manager 会话在主检出重测一次并把读数贴进本任务（生产载体只能由主检出/例程写；worker 不越界）。
- **新 phase 的候选臂从 0 开始**：AC-968/973 在样本成熟前会 fail/not-evaluable；这是分阶段设计的预期态，⛔ 不宣称 goal achieved，也不放宽任何判据。

## Touches

- plugin/scripts/throughput-ab.ts
- docs/analysis/execution-throughput-profile-72h.json
- docs/analysis/execution-throughput-profile-72h.md
- plugin/test/throughput-ab.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-goal918-phase2-baseline-refreeze.md

## Dark Axis

该轴仍暗,理由:本次只改冻结基线窗口常量与其 artifact，不改护栏/指标的判定语义，不新增依赖边或并发行为，无独立 L_D / L_G 读数可采。

## Post-landing re-measure（manager，2026-12-12T17:47Z，主检出）

- 生产者写 `.quay/throughput-ab.json`（前值 sha `10ba33e0…`）：`generatedAt 2026-12-12T17:47:56.264Z`，`before sha` 之后的 carrier 已由新窗口生成。
- 两臂：baseline `2026-12-09T17:00:00Z → 2026-12-12T17:00:00Z`（72h，landed **116**，rate **1.611/h**）；candidate `2026-12-12T17:00:00Z → 2026-12-12T17:47:22Z`（**0.7896h**，landed **2**，rate **2.533/h**，**evaluated:false / candidate-sample-too-small**）。
- AC-970 不重叠：`candidate.windowStart (17:00) >= baseline.windowEnd (17:00)` ⇒ **true**。
- 同轮 gate 真实判词：**968 fail**（candidate sample too small: 2）、**970 fail**（candidate sample below floor: 2）、**971 pass**、**973 fail**（2 样本上 firstLandingRate −20.43pp / regressionPerLandedTask +41.38pp，噪声读数）、**975 fail**（candidate.evaluated=false；无可评估分层）、**976 pass**、**977 pass**。
- 判读：phase-2 候选臂从 0 起，需累计 **≥10** landed 才能评估 AC-968/970；AC-975 需各层 n≥5。⛔ 上述 fail/not-evaluable 是分阶段设计的**预期态**，不据此宣称 goal achieved，也不放宽任何判据。
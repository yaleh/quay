---
id: gap-opt-exposure-audit
title: P0 OPT-EXPOSURE-AUDIT：AC-957..966 与同期 fan-in/资源门/GOAL-921 变更的 exposure 时间表
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P0
  schema: execution
depends_on: []
goal_ac: AC-968
---
## Proposal

GOAL-918 的 A/B 主指标已被完整评估且读数为负（AC-968/974/975），但既有实验任务只记录实验完成，没有把 AC-957..966 与同期实际 fan-in、资源门、GOAL-921 变更的 exposure 时间表对齐：实验完成 ≠ 合并 ≠ 部署/Driver SHA ≠ effective config ≠ 首次实际执行。没有这张表，任何「改动前后」比较都可能把未生效窗口算进去。本任务建立可复用 manifest，不改写任何历史记录、不改阈值、不重测 A/B。

<!-- dedup-ref --> 已有 `gap-exec-profile-72h-critical-path`（AC-957）等 AC-957..966 实验任务、`gap-goal918-throughput-ab-production-carrier`、`gap-goal918-phase2-baseline-refreeze`、`gap-goal918-exclusive-arm-window`、`gap-goal918-producer-identity-bypasses-durable-window`、`gap-goal918-carrier-remeasure-invocation-interval-gate`；本任务不重复实验，只补 exposure 时间表与 first done-flip anchor 核对。

## Plan

1. 从 git log、worker/promotion/quality/goal round/outcome 载体、`.quay/*.json(l)`、`drivers.yml`、`profiles.yml`、`throughput-ab.ts` 读取每个 AC-957..966 实验的：完成、合并、部署/Driver SHA、effective config、首次实际执行；无法确定标 `unknown`（不猜）。
2. 核对 `throughput-ab.ts` 的 first done-flip anchor（AC-95x/96x）与生产实际生效差异；原冻结 72h 与更新窗口的重叠；总体 -33% 读数的口径；保留原记录。
3. 产出 `docs/analysis/goal918-exposure-manifest.json`，每行含 `ac`、`task`、`completedAt`、`mergedAt`、`deployedSha`、`effectiveConfig`、`firstActualExecutionAt`、`sources[]`（文件/查询/窗口/代码 SHA）、`unknown[]`。
4. `scripts/analysis/goal918-exposure-audit.mjs --check` 校验字段完整性与 unknown 显式；负臂删一行/一个字段或把 unknown 改成猜测值必须红。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-exposure-audit.mjs --check` exit 0；manifest 覆盖 AC-957..966 与 GOAL-921 相关变更；每行有 source/query/window/code SHA；unknown 显式。
  - 实测 2026-12-20：exit 0，`PASS — 16 rows, every re-derivable reading agrees`（带 `--carriers /data/home/yale/work/quay/.quay`，即重读生产载体那一档）；不带 `--carriers` 时同一命令 exit 0，但把 9 条读不到的读数逐条打成 `NOT-EVALUATED`（⛔ 不冒充通过）。16 行 = AC-957..966 + GOAL-921 的 AC-995/996/997/998/1000 + 仍为 `draft` 的 AC-1003（全 `unknown` 行，是「unknown 必须显式」的负控）。每行五字段各带 `state/value/sourceRefs`，每个 source 带 `kind/source/query/window/codeSha/observedAt`；`unknown[]` 由字段状态派生，结构上不可能与状态不一致。
- [x] 负臂：删一行/一个字段或把 `unknown` 改成猜测值 ⇒ 同一脚本 exit 1。
  - 实测五臂，逐臂 exit 1，每臂后 manifest 逐字节还原（`diff -q` identical）：删 AC-960 行 ⇒ `missing required row AC-960`；删 `AC-957.deployedSha` ⇒ `missing key deployedSha`；AC-961 的 unknown→猜测值且保留 `unknown[]` ⇒ `listed in unknown[] but state=measured — contradictory` + `no sourceRefs`；unknown→猜测值 + 清 `unknown[]` + 给不匹配 kind 的 sourceRef ⇒ `sourceRef s1 does not resolve`；篡改 `AC-957.mergedAt` ⇒ `manifest at=… ≠ re-derived=2026-12-11T00:19:00.000Z`。

## DoD

- [x] manifest 可被 T2–T8 直接复用；first done-flip anchor 与生产生效差异有逐条读数；原冻结 72h 与更新窗口重叠有读数；总体 -33% 口径保留原记录。
  - 可复用：单文件 JSON，每行固定五字段 + 逐行 `anchorDelta`（anchor→merged/deploy/first 三个 Δ，单位小时）+ `initialFindings`（全部标 `hypothesis`）；脚本另有 `--rebuild`（从 live 源重生成）与 `--check [--carriers <dir>]`（重算仓内读数、可选重读生产载体）。
  - anchor vs 生效（逐条）：`anchorDelta.mergedDeltaHours` GOAL-918 十行 94.216h..125.193h、GOAL-921 五行 269.79h..302.344h；`firstActualDeltaHours`（有读数者）AC-960 102.751h、AC-995 301.51h、AC-998 299.867h、AC-1000 304.569h。
  - 重叠：`windows.overlap` = **72h**（`2026-12-09T17:00:00Z..2026-12-12T17:00:00Z`），`changeAnchorPrecedesBaseline=true`、`clampedByBaseline=true`；GOAL-918 十行落地时刻**全部**落在冻结 baseline 窗口内（`landedInsideBaselineWindow=true`）。
  - -33% 口径：`headlineReading` 逐字引用 `.quay/throughput-ab.json`（relativeImprovement −0.3414 / CI [−0.5517, −0.1341] / 阈值 +10% / `not-achieved`），`preservedAsIs=true`，本任务不重算、不改阈值、不改写基线；提案里的 -33% 作为它自己的历史记录保留，两者的口径差异只进 `initialFindings`（标 `hypothesis`，不裁决）。
- [x] 不改生产配置、不改阈值、不改写历史记录、不重测 A/B；报告中的初步发现只作待核对假设。
  - 本分支只新增两个文件（`scripts/analysis/goal918-exposure-audit.mjs`、`docs/analysis/goal918-exposure-manifest.json`）；`.quay/`、`drivers.yml`、`profiles.yml`、`goals/*.md`、历史 artifact 一律未动；A/B 未重跑。`initialFindings` 五项全部 `status: "hypothesis"` 并各带 `needsVerification`。

## Touches

- scripts/analysis/goal918-exposure-audit.mjs
- docs/analysis/goal918-exposure-manifest.json
- tasks/gap-opt-exposure-audit.md

## Evidence

**两张载体：** `docs/analysis/goal918-exposure-manifest.json`（`--rebuild` 生成，16 行）+ `scripts/analysis/goal918-exposure-audit.mjs`（同一脚本的 `--check` / `--rebuild` 两模式）。

**方法（可被独立重跑的部分）：**

- `completedAt`：`goals/<AC>-*.md` frontmatter 的 statusLog 里最后一条 `to: achieved`；同时记录任务自身 done-flip 时刻（它与判据通过时刻不同）。
- `mergedAt`：`git log --reverse develop -- tasks/<id>.md` 中第一个 blob 满足 `/^status: done$/` 的提交（即 fan-in fast-forward 的那个对象）的 committer 时间。
- `deployedSha`：`git reflog show author` 里**第一个**包含该提交的 `author` tip（并记录前一个 tip 以便复证「不是它」）。⛔ 不从 commit graph 推：`author` 会接收在任务分支上创建的提交，`--first-parent` 上的 committer 时间**不单调**（实测 `git rev-list -1 --first-parent --before=2026-12-11T08:43Z author` 返回 2026-11-06 的提交）⇒ 改用 reflog（本地 ~90 天缓存，source 条目已写明该前提）。
- `effectiveConfig`：`drivers.yml` 就地读的配置值（AC-998）、代码锚点是否无条件在产路径上、env/flag 门的 code default + live driver `/proc/<pid>/environ` 直接读。
- `firstActualExecutionAt`：命名谓词扫生产载体（`worker-outcome` / `checker-cost` / `worker-round` / `goal-round` / `quality-round` / `promotion-round`），窗口起点 = **变化进入 driver 检出**的时刻（不是合并时刻）；载体起点晚于落地 ⇒ 记 `unknown`，不把「没搜到」当 0。

**读数（逐条，不是聚合）：**

- change anchor：`2026-12-07T02:06:01Z` / `e61f18fe9` / 任务 `gap-meta-routinewatchdogms`，其 `goal_ac: AC-951` —— **不在 AC-957..966 内**，比第一个实验落地早 **94.216h**。
- 冻结 72h 与「自变更起」窗口：重叠 **72h**，`changeAnchorPrecedesBaseline=true`、`clampedByBaseline=true`；GOAL-918 十行落地全部在冻结 baseline 窗口内（10/10）。
- merge→deploy：0.6m..30.8m（AC-1000 110.2m）；deploy→首次生产执行：AC-960 **7.9h**、AC-998 **29.0h**、AC-995 2.8h、AC-996 0.0h、AC-1000 0.4h。
- 生产暴露：`no-production-evidence` 且覆盖完整 = AC-959、AC-966；`unknown` = AC-961（无载体记录 prompt packet 渲染）、AC-962（`worker-round` 覆盖起点晚于落地）、AC-964（无载体记录 shard 数）；`not-applicable` = AC-957/958/965（只读仪器）、AC-963（artifact `implementedCallSiteChanges=0`、`globalReplacementCount=0`）、AC-997（一次性退役，另有 `path-absent-at-ref develop:tasks/-h.md` 断言）。

**已知测量边界（都写进 `method`，不藏起来）：**

- `.quay/*.jsonl` 不记录 root 也不记录进程树 ⇒ 任务 worktree 自己 scoped 门里的执行与生产执行**无法区分**；`measured` 的首次执行时刻是「生产执行最早可能被记录到的时刻」，不是「第一条记录确为生产」。
- `git reflog` 是 ~90 天缓存 ⇒ deploy 读数的可复现期有限。
- 任务 worktree 的 `.quay` 是 suite launcher 复制的**部分快照**（2026-12-20 实测 `checker-cost.jsonl` 被截断：同一谓词只命中 1 条而非 5 条）⇒ 脚本**不自动**读取 `<root>/.quay`，重读生产载体必须显式 `--carriers <workspace>/.quay`，否则「这份拷贝不完整」会伪造成红判。

## ADR-007 dark axis

- 该轴仍暗,理由:本任务只新增一个只读叶子仪器与其 JSON 产物（无既有模块 import 它、它只 import node 内建模块），未对 worktree 跑 archguard_analyze，故不冒充结构读数。

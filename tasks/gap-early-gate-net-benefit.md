---
id: gap-early-gate-net-benefit
title: P1 EARLY-GATE-NET-BENEFIT：提前发现收益 vs 全量 gate 开销与误判
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P1
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-960
---
## Proposal

EARLY-GATE 的净收益没有被单独核算：提前发现错误、避免的 suite 成本、全量 gate 开销、误判/重试需要一起算。AC-960 的 maintain 文档与 `scripts/test.sh` 默认调用存在冲突；必须核实运行时实际加载的是 dist 还是源码，否则「实际启用」可能只是文档声明。

<!-- dedup-ref --> 已有 `gap-early-gate-ratchet-import-boundary`（AC-960）、`gap-fan-in-ac-precheck-before-suite`、`gap-default-suite-excludes-real-builds`、`gap-build-stage-memory-scope-contract`；本任务不重复实现 gate，只做净收益与运行面核实。

## Plan

1. 核实 early-gate 的实际启用面：`scripts/test.sh`、fan-in 路径、`dist`/源码加载、配置与 round 载体；区分文档声明与实际调用。
2. 统计：提前发现的错误数、避免的 suite 成本（CPU/time）、全量 gate 自身开销、误判/重试/额外轮次；给出净收益区间与 n。
3. 复核 AC-960 maintain 文档与默认调用的冲突；若运行时是 dist，记录 dist SHA。
4. 产出 `docs/analysis/goal918-early-gate.json`；`scripts/analysis/goal918-early-gate.mjs --check` 校验净收益字段、分母/单位、n、缺失覆盖、dist/源码判定。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-early-gate.mjs --check` exit 0；JSON 含实际启用面、提前发现数、避免成本、gate 开销、误判/重试、净收益、n、单位、dist/源码判定。
  - 实测 2026-12-20（合并 develop 后、本任务自身 scoped gate 之后）：`--check --carriers /data/home/yale/work/quay/.quay` → exit 0，`PASS — 32 reading(s) re-derived and agree, 5 not-evaluated`；裸 `--check`（AC 原命令）同样 exit 0，`PASS — 18 reading(s) re-derived and agree, 1 not-evaluated`（载体读数需显式 `--carriers`，⛔ 未评估不算通过）。⚠️ 这正是设计取值：随 worktree 回收而消失的载体行只报 `NOT-EVALUATED`，⛔ 绝不算通过——冻结那一刻 37 条全部重算一致，此后 tick 重跑为 36 条一致 + 1 条未评估，本次合并 develop 后为 32 条一致 + 5 条未评估（5 个 worktree 载体被回收）。
  - 九项内容逐项有落点（`AC1_SURFACE` 表把它们钉到字段路径，缺一项即 `INVALID`）：实际启用面 `enablement.{callSites,skipConditions,earlySet,fanInPath,ciPath}`；提前发现数 `earlyDetections.{redsTotal,totalObserved}`；避免成本 `avoidedCost.{totalObservedMs,perEventMs,brackets}`；gate 开销 `overhead.{perInvocationMs,totalObservedMs}`；误判/重试 `misjudgmentRetries.{falseReds,abortedRoundCostMs,retriesCaused,scopedSelection}`；净收益 `netBenefit.{observedNetMs,perLayer,breakEven}`；n 见 `overhead.mainCarrier.n` / `overhead.worktreeSnapshot.n`；单位见 `meta.units.{time,rate,work,n}`；dist/源码判定 `distVsSource.{state,value,negativeControl}`。
  - 负臂 9 条，逐臂 exit 1（改完即从仓内 JSON 重生成，原件 `diff -q` 逐字节未变）：删 `netBenefit.landedPerHour` ⇒ `missing reading`；把 `avoidedCost.perEventMs` 的 unknown 塞进猜测值 ⇒ `state=unknown but value=744477 — a guess in unknown clothing`；`redsTotal` 1→0 ⇒ `re-derived 1 ≠ recorded 0`；改 `observedNetMs` +5000 ⇒ 三处账不平（总额、ΣperLayer）；把 C3 的 relation 改成 `agrees-with-doc` ⇒ `contradictions[] has 3 entries but 2 item(s) carry relation=contradicts-doc`；删 `unknowns[]` 一条 ⇒ `omits state-unknown paths`；把 L3 的 `netMsObserved` 清零 ⇒ `Σ perLayer.netMsObserved ≠ observedNetMs`；把 `skipConditionCount` 改 0 ⇒ `re-derived 2 ≠ recorded 0`；把 `distVsSource.value` 改 dist ⇒ `re-derived "source" ≠ recorded "dist"`。
- [x] AC-960 maintain 文档 vs `scripts/test.sh` 默认调用冲突被逐项核实；无法核实的项标 `unknown`。
  - 8 项逐条（`ac960Conflict.items`，每项带 `predicate` + `status`（判据是否成立）+ `relation`（对文档主张是支持还是相反），`--check` 逐条重算 status 与 relation）：C1 文档 `conclusion=maintain` — confirmed/agrees；C2 `conclusionReason` 逐字含 “the default does not change” — confirmed/agrees；C3 `scripts/test.sh` 的 `run_selected` 入口无条件调用 `run_early_gate`（`check_group_declarations; run_early_gate`）— confirmed/**contradicts**；C4 `.quay/config.yml` 0 个 /early/i 配置键（唯一旁路是 `QUAY_TEST_NESTED` 同根嵌套 与 `QUAY_TEST_SKIP_STATIC_CHECKS`，后者关掉整个静态门而不只是 early）— confirmed/**contradicts**；C5 记录 maintain 的那一个提交 `6cd925128` 自己就带 `scripts/test.sh` — confirmed/**contradicts**；C6 任务体原文「未达到则结论必须为 maintain 且不得切换生产默认」— confirmed；C7「无足够样本则 maintain」— confirmed；C8「maintain 是否本意涵盖这次接线」— **unknown**（无任何载体记录决定人，提交信息与artifact互相矛盾，二者都不是决定记录）。
  - 结论：`CONFLICT CONFIRMED`，3 项与文档主张相反。`--check` 里另有一条守卫：`contradictions>0` 而 verdict 写 “no conflict” 即判红——第一版工具正是这样自相矛盾（status 与 relation 混同），已修并列入负臂。

## DoD

- [x] 能回答「early-gate 的净收益是否为正、在哪些分层为正」；不以 gate 变快代替 landed/h。
  - 分层答案（窗口 `2026-12-11T00:34:27Z .. 2026-12-20T10:27:01Z`，n=15 次调用：主检出载体 5 + 存活 worktree 载体 10）：**只有 L1（worker 合入前自己跑 scoped gate）可能为正**，且只在「真红」时为正——那时整轮 fan-in 不会开始（L1 括号 = 红轮总成本中位数 **744477 ms**，n=192）；**L2（fan-in scoped gate）在 early checker 不在该任务的 scoped 选择里时，避不开任何工作**，本窗口唯一那次红正属此类；**L3（全量 suite）几乎恒为负**——同一调用里 `run_static_checks` 在 **~1 s** 后跑同一个 checker（同轮配对 5 对：1000/1000/1000/6000/5000 ms，载体时间戳只有秒精度，故有 1 s 分辨率）。
  - 观测净收益 = **−64690 ms**（避免成本 0 − 开销 10644 − 被中断轮 54046）。逐层：L1 0（0 次真红）、L2 −54088、L3 −3666、L1-or-L2（无法判层的 worktree 行）−6936；四层之和 = 总额（`--check` 断言）。
  - 收支平衡：`996` 次调用 / 1 次真红（L1 整轮括号 ÷ 每次开销中位数 748 ms）。
  - landed/h：`netBenefit.landedPerHour` = **unknown** 并写明理由；`--check` 有一条守卫：它若变成 `measured` 即判红（拒绝把 gate 变快当吞吐）。
- [x] 不改生产配置、不删 gate、不发起高负载实验；初步发现仅作待核对假设。
  - 本分支只新增两个文件（`scripts/analysis/goal918-early-gate.mjs`、`docs/analysis/goal918-early-gate.json`）；`.quay/config.yml`、`plugin/scripts/runner-static-gate.ts`、`scripts/test.sh` 一律未改，gate 未删未降级，无 A/B 重跑、无额外负载实验（唯一主动执行的是任务要求的 scoped gate，以及一次 90 ms 的空目录对照）。
  - `initialFindings` 三条全部 `status: hypothesis` 并各带 `needsVerification`。

## Evidence

**两个载体：** `scripts/analysis/goal918-early-gate.mjs`（`--rebuild` / `--check` 两模式，只 import node 内建模块的叶子仪器）+ `docs/analysis/goal918-early-gate.json`（冻结窗口的读数，1445 行）。

**实际启用面（读代码，不是读文档）：**

- 两个调用点：`scripts/test.sh:1140` `check_group_declarations; run_early_gate`（`run_selected` 入口 ⇒ 默认全量 / `--group <g>` 无显式文件），`scripts/test.sh:1699` `run_early_gate; run_scoped_static_checks "${task_id}"`（`--for-task` / `--scoped`）。⚠️ 后者在 **test 选择之后**（`:1682` 的 `select-tests-for-touches.ts` 先跑），所以 fan-in scoped gate 里 early 判定并不在步骤起点。
- 两个跳过条件（均在 `run_early_gate` 体内）：`QUAY_TEST_NESTED=1` 且 `QUAY_TEST_NESTED_ROOT == repo_root`；`QUAY_TEST_SKIP_STATIC_CHECKS=1`。
- early 集合 = **1 个** checker（`import-graph-check`），由 `# @early-gate` 标记 + `run_early_gate` 自己那条 awk 派生（脚本用的就是同一条 awk，不是手抄清单）；空集合 fail-closed（`EARLY_GATE_FAILED`，⛔ 空 ≠ 通过）。
- 4 个 dispatch 分支在到达 `run_static_checks` 时不经过 early gate（`--group <g>` + 显式文件、`--static-checks`、`--static-checks-doc`、`--static-checks-operational`）；`run_selected` 体内那一个调用点则有。
- fan-in：`.quay/config.yml` `loop.scoped_command = ["bash","{worktree}/scripts/test.sh","--for-task","{task}","--allow-thin"]`、`loop.suite_runner = quay-buckets`（全量 suite 仍走 `scripts/test.sh`）⇒ worktree 内运行，early 行落 **worktree 自己的 `.quay/checker-cost.jsonl`**，不进主载体（这就是 worktree 层只能给 snapshot 的原因）。CI 的 `exec bash scripts/test.sh --test-concurrency=16` 同理启用。

**dist / 源码判定 = `source`（不是 dist）：** `run_early_gate` 的注册表路径是 `${repo_root}/plugin/scripts/runner-static-gate.ts`，`scripts/test.sh` 直接 `source` 那个 `.ts`；负控：`plugin/vendor/quay/dist/quay.js` 与 `quay-native.js` 都不含 `run_early_gate`（quay.js sha256 `85b13524c9069ed311ae76ad925c3f74a559dbf6e65b6a310676eb3d5231880e`），且不存在 `plugin/scripts/dist/`。⇒ 「若运行时是 dist，记录 dist SHA」这一支**不适用**；dist SHA 只作负控记录。

**读数（逐条）：**

- 15 次调用（主载体 5 + 存活 worktree 载体 10），切换成本中位数 **748 ms**（p75 785、min 42、max 816），合计 **10644 ms**。
- 唯一一次红：`gap-fan-in-ff-failure-touches-starvation` @ `2026-12-14T02:45:28Z`，**42 ms**，verdict=fail；同一 checker 在同窗口的真正运行是 701–839 ms（解析整张图），42 ms 连读图都来不及。
- 那一次红**中断的 round** = 54046 ms（`fan-in-step-trace`：merge 36 + anti-drift 138 + delta 3 + typecheck 131 + doc-check 26035 + build-dist 664 + scoped-gate 27039，scoped-gate 以 fail 收尾，`at` 与该行同一毫秒）。
- 关键读数：用 `select-static-checks-for-touches.ts --touches <该任务在红那一刻的 ## Touches> --names` 重算，该任务的 scoped 选择是 7 个 checker，**`import-graph-check` 不在其中** ⇒ 若没有 early gate，那次 scoped gate 本会**通过**；所以它是**误判成本**（54046 ms 的一轮）而不是「把判定提前了一点」。
- 误判原因 = **unknown**（载体只记 verdict+ms，不记 exit code/stderr）。假设=「git 读不到树」，可证伪的控制：空非 git 目录里同一 checker exit 2、**90 ms**，输出 `NOT-EVALUATED — git ls-files failed`；但该树当时是否仍有 `.git` 无载体可证 ⇒ 保持 unknown。
- 重复性（同一轮实测，本任务自己的 scoped gate）：early `10:25:57Z` 785 ms，紧接着 scoped tier 在同一秒内又跑同一个 checker 731 ms ⇒ 绿树上 early 是**新增一次**，不是替代。
- 括号（⛔ 不是把假设当读数）：L1 整轮 744477 ms（n=192，红轮 ≥1 s）；L2 该轮 suite 段 523354 ms（n=189）；L3 同轮配对缺口 1000 ms（n=5，1 s 分辨率）。

**已知测量边界（写进 `method.limits`，不藏）：** worktree 的 `.quay` 随 worktree 消失（本窗口就有 3 行在两次扫描之间消失，其中一行是 `gap-suite-resource-profile@10:11:37Z`），故 worktree 行逐行复核、缺载体只报 `NOT-EVALUATED`；worktree `.quay` 会被 suite launcher 从主载体刷新，故与主载体 `(name,at,ms)` 逐字节相同的行按**拷贝**剔除（否则刷新会既重复计数又让「冻结窗口」变胖）；`checker-cost.jsonl` 无 run id、无 exit code，`fan-in-step-trace.jsonl` 无判定内容。

**复现：**

```
node scripts/analysis/goal918-early-gate.mjs --rebuild --carriers /data/home/yale/work/quay/.quay
node scripts/analysis/goal918-early-gate.mjs --check   --carriers /data/home/yale/work/quay/.quay
```

## Dark axis (ADR-007)

- 该轴仍暗,理由:本任务只新增一个只读叶子仪器与其 JSON 产物（只 import node 内建模块、无任何仓库模块 import 它、不动模块依赖结构），未对依赖结构取 archguard 读数，故不冒充 L_D/L_G。

## Touches

- scripts/analysis/goal918-early-gate.mjs (new)
- docs/analysis/goal918-early-gate.json (new)
- tasks/gap-early-gate-net-benefit.md

## Blocker

**2026-12-20T11:31:22.334Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging tasks/gap-early-gate-net-benefit.md
CONFLICT (content): Merge conflict in tasks/gap-early-gate-net-benefit.md
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor

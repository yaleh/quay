// plugin/scripts/goal-driver.ts — G6 (tasks/gap-goal-driver-mechanical-ring): goal 机械环例程型 driver。
// G9 (tasks/gap-goal-driver-gap-semantic-filing-ring): 缺口非空 ⇒ spawn 短命 agent 经 ABI 立案（照
// promotion-driver 的 fix-worker 现成形态），下一轮 readTaskFacts 独立复核（⛔ 不信 agent 自述）。
//
// WHY THIS EXISTS（orchestration/SPEC-goal-mechanism-2026-09-06.md §6 + goals/AC-177-*）：
// `goal-store.ts` 2026-08-09 落地后 28 天零使用，根因是【没有强制消费者】——前五期把 store 做对、
// 迁入真实数据、断掉旧路、封了 ABI，但至今没有一个常驻进程在读它。`goal-store.ts check --staleness`
// 把 GOAL-001/GOAL-002 全部判进 `notEvaluated`（它们的 AC 一条 `evidence.at` 都没有）。本 driver 就是
// 那个消费者：每轮对每个 active GOAL 跑其 AC 的 criterion → verdict → 写 evidence（落 GateEvent），
// I2 推导 flip achieved、I3 判陈旧三态、I4 查分歧，一条 Fact[] 写 `.quay/goal-round.jsonl`。
//
// 职责边界（人 2026-09-06 裁定 3+5 划定 + 人 2026-09-07 DIR-131 边界裁定，⛔ 逐条不得越界）：
//   ✅ 跑 AC criterion、写 evidence（goal-store gate 自带）——观测性、可逆、不改变系统行为。
//   ✅ I2 推导：AC pass 且未 achieved ⇒ 机械 flip AC；GOAL 全部 AC achieved ⇒ 机械 flip GOAL
//      （裁定 5：active→achieved 是 I2 的确定性推导，不算自动晋升）。
//   ✅ I3 判陈旧三态（fresh/stale/notEvaluated）+ I4 查分歧——复用 `goal-store check --staleness`
//      的单一真相源（⛔ 不在本文件重算 I3/I4，避免与 store 漂移）。
//   ✅ 缺口读数 + 缺口非空时经 ABI（quay-file-task）立案——立案是 goal 侧的【最后一个动作】；
//      此后 todo→done 全程（晋升门 / 派发 / worktree / fan-in / 落地）归 promotion-driver /
//      worker-driver 驱动。⛔ goal 侧对 needs-human 只如实报 stalled 并停止空派 gap-filing agent，
//      不去替 task 机制恢复它（落地速率 / ready 池积压 / needs-human 恢复都是 task 机制的指标，
//      不是 goal 机制的缺陷——DIR-131 Finding 里的错误归因反例）。
//   ⛔ draft→active（激活）——只经分诊判 activate + ⑧ 落地（裁定「晋升应当是语义的」；激活判据 =
//      「这条 AC 作为判据是否就绪」而非「有没有任务牵引」——gap-goal-driver-ac-activation-gated-on-
//      traction-not-goal-semantics）。re-anchor / needs-human / hold 只落痕不 flip。
//   ⛔ active→retired（放弃）——人裁定。放弃是判断不是计算，本 driver 只报红不翻状态。
//      分诊不再判「retire」（AC-219：无任务牵引≠死信）——draft AC 无牵引分诊为 activate，⛔ 不翻 retired。
//   ⛔ 不直接改 task 状态（撞 lifecycle/promotion-driver 的 expectedStatus CAS）。
//   ⛔ 不机械写 tasks/*.md（全仓四个 driver 零先例）——缺口立案由 G9 的语义环 spawn 短命 agent
//      经 ABI（quay-file-task）做，driver 自己仍不手写任务文件。
//
// 分层（AC151 两级抽象）：本文件继承 Layer 0 + 1b（例程型，同 outer/quality/meta），⛔ 不继承
// Layer 1a（无候选池 source / 无任务选择 select / 无 verify 复核）——单元是【例程】不是【任务】，
// 产出是【读数】不是【任务终态】。常驻循环复用 quality-gate-driver 的 runResidentQualityGateLoop
// （收 RoutineSpec[]、评估 due、汇 Facts、写轮记录），⛔ 不再抄一份样板。
//
// Run:
//   node --experimental-strip-types plugin/scripts/goal-driver.ts --root <repo> --once [--json]
//   node --experimental-strip-types plugin/scripts/goal-driver.ts --root <repo> [--interval <ms>]  # 常驻
// Exit: 0 = 轮跑完（含 not-evaluated）; 1 = 轮失败（failed fact）; 2 = usage。

import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { createHash } from "node:crypto";
import { spawnSync, spawn } from "node:child_process";
import { isDirectEntry } from "./gate-script-base.ts";
import { git as runGit } from "./git-runner.ts";
// Layer 0（driver-runtime 单一实现）：DRIVER_KINDS（controlFile/carriers 单源）、runAsync（非阻塞
// spawn）、launchArgv（LLM 调用配置单一构造点）、splitArgs（测试缝覆盖命令切分）、Fact / RoutineSpec
// （Layer 1b 例程契约）、parseBinaryVerdict（GOAL-032 判定器 stdout → 三态 verdict 的解析算法，
// kernel leaf；⛔ 本文件只表达「我需要这个符号」，布局知识留 Layer 0 —— 同 regex-escape 的落点论证）。
// 同一条导入面还提供 ⑧b 用的**能力判定器**（`judgeCriterionCapability` / `readCapabilityDeclaration`，
// Core `criterion-capability.ts` 的单一实现，gap-meta-writegoalstatus）：⛔ 不从激活拒绝的散文里抠
// 缺失载体——store 把它回传成**被截断到 200 字符**的 stderr，路径正好落在截断点之外（硬规则 4c：
// 判据点名的量必须穿过所有中间层还取得到）；同一判定器在本进程重判得到的 `reasons[].detail` 才是。
import { DRIVER_KINDS, runAsync, launchArgv, splitArgs, kernelSiblingArgv, kernelConfigPath, resolveQuayCodeRoot, parseBinaryVerdict, goalDriverChildTimeoutMs, GOAL_STORE_SIGTERM_GRACE_MS, readLockPid, judgeCriterionCapability, readCapabilityDeclaration, goalNextProjection, readGoalNextHistory, GOAL_NEXT_UNCHANGED_ESCALATE_THRESHOLD, BLOCKED_GAP_STATES, appendJsonlRow, readTaskFilesAtRef, resolveReadAuthority, type Fact, type RoutineSpec, type RoutineRunContext, type GapState, type GoalGap, type GoalNextRow, type BlockedGapState, type GoalBlocker, type GoalBlockerTask, type ReadAuthority } from "./driver-runtime.ts";
// Layer 1b 常驻循环（quality-gate-driver 的通用例程型循环 + 统一轮记录信封，同 meta-driver 的接法）。
import { runResidentQualityGateLoop } from "./quality-gate-driver.ts";
// goal 动词的 argv 单一构造点 + 「quay CLI 解析得出吗」的判据（同 meta-driver，⛔ 本文件不另拼路径）。
// `listGoalRecords` / `gateCriterion` 同属 meta-driver 的单一实现（本模块 re-export，见下方
// goal-store CLI 客户端一节）。
import { goalStoreArgv, goalCliResolvable, listGoalRecords, gateCriterion } from "./meta-driver.ts";
// AC155：轮询间隔的单一真相源（drivers.yml 经 driver-config 加载，⛔ 不各写一份字面量）。
import { defaultDriverConfig, loadDriverConfig, DRIVERS_CONFIG_REL } from "./driver-config.ts";
// G7（缺口计算）：task→AC 关联字段 goal_ac 的单一读取路径（parseFrontmatterCompletely +
// frontmatterStatus / frontmatterGoalAc 投影，⛔ 不在本文件另写一份 frontmatter 解析）。
import { parseFrontmatterCompletely, frontmatterStatus, frontmatterGoalAc } from "./task-schema.ts";
// 读面权威（gap-task-store-read-authority-develop-ref）：`readTaskFacts` 的 status 与 store 读面
// （`task_get` / `task_list`）**同一个读取器**——merge-target ref。符号经 `driver-runtime.ts` 的
// Layer-0 导入面取（`readTaskFilesAtRef` / `resolveReadAuthority`），⛔ 本文件不写 Core 源码树字面量
// （AC-262：出厂布局里没有那棵树），也⛔ 不另写一份「从哪个载体读 status」的判断（硬规则 5b）。
// GOAL-031 ①：task 状态词表消费插件树正本 task-status.ts（TASK_STATUS.NEEDS_HUMAN），⛔ 不在本文件
// 另写一份 "needs-human" 生命周期字面量（硬规则 5b）。⚠️ GOAL-AC 的 status 字段是【另一套词表】
// （active/achieved/needs-human，在域 AC 集合处），与本 import 无关，绝不在此替换。
import { TASK_STATUS } from "./task-status.ts";
// AC150 同族（G9 语义环）：资源门 + halt 判定与 worker/promotion 共用同一份实现（driver-shared.ts，
// ⛔ 非复制粘贴）。
import { resourceGateCheck, isHalted } from "./driver-shared.ts";
// AC140-4：llm_invoked 判定读配置声明的 LLM 命令集（单一实现 = promotion-driver 的 isLlmInvocation，
// ⛔ 不在本文件另写一份 base==="claude" 字面量判定）。
import { isLlmInvocation } from "./promotion-driver.ts";
// 每轮缺口立案 spawn 上限的声明式正源（drivers.yml）就地解析用（⛔ 本任务 Touches 不含
// driver-config.ts——见 goalSpawnCap 的注释）。
import { parse as parseYaml } from "yaml";
// AC-216 复验域的单一判据定义（`inAchievedReverifyScope`，Core 侧）。本 driver【必须】用它而不是
// 在本地重推一遍「achieved ∧ long-term ∧ goal 非 active」——存量缺口正是「声明在 Core、只有 I5 接了线，
// 每轮 gate 集合与缺口立案集合各自另算」：重推一份即第二处定义，正是 gap-meta-computegoalgaps 要关的
// 那个口（硬规则 5b）。goal 动词的 argv 构造仍走 meta-driver 的 goalStoreArgv（⛔ 不绕过 store）。
//
// ⚠️ 从 driver-runtime（Layer 0）取这两个核心符号，⛔ 不在此处直接写 Core 源码树的 import 字面量：
// 「Core 的源码树在哪」是布局知识，唯一落点是 Layer 0（driver-runtime 的 Core 导入面）。
import { inAchievedReverifyScope, readsFrozenPopulation, GOAL_ACCEPTANCE_ACTIVE_ENV, goalCriterionWorktreeDir, goalBranchName, goalBranchRefExists, goalBranchTip, ensureGoalBranch, readGoalMergeResults, realpathOrSelf, snapshotQuayDirInto, stopPreviewServe, ensureWorktreeNodeModules, goalRequestLedgerPath, readGoalRequestLedger, openGoalRequests, terminalStateOfVerdict, settleGoalRequests, type GoalBranchAction, type QuaySnapshotReading, type PreviewStopReading, type WorktreeNodeModulesReading, type GoalRequestTerminalState, type GoalRequestSettlement } from "./driver-runtime.ts";

// ⑨ CI run 载体的**生产调用点**（tasks/gap-develop-ci-first-decisive-green Requested action 2）。
// ⛔ 本 driver 是 AC-265 的评估者，而 AC-265 读的是 `.quay/ci-runs.jsonl` 这个**本地载体**——
// 没有生产者时判据只能报 `carrier-absent`/`collection-stalled`，与「CI 真红」在读法上同形。
// 采集器自己声明了「每轮」的节奏（capability-catalog 的 CADENCE 行），这里就是兑现它的那处调用。
// ⛔ 与 DIR-131 边界无关：读的是**外部 CI 系统**的状态（GitHub Actions），不是本仓 task 的落地率。
import { collectForRound, DEFAULT_COLLECT_THROTTLE_MS, GH_CALL_TIMEOUT_MS, type CiRunsRoundReading } from "./ci-runs-collect.ts";

// 目标级结论（goalOutcome）的**消费者**（tasks/gap-meta-goaloutcomedispositionconsumer）。
// ⛔ 读/建两侧都取生产者的单一实现（`readThroughputAbCarrier` 是那纸载体的唯一读取器、
// `buildGoalOutcomeDispositionFact` 是处置记录的唯一定义）——本文件**不**另写一份 JSON 解析或
// 另立一套 verdict 词表（硬规则 5b：第二份解析就是两处口径漂移的起点）。
// ⚠️ 分工：生产者只**记录**结论（`disposition:"recorded"`），⛔ 不裁决；本文件是**消费者**，
// 它做的是生产者结构上做不到的那件事——把结论变成一条**处置**（含 needs-human 升级）。
import {
  buildGoalOutcomeDispositionFact,
  readThroughputAbCarrier,
  type GoalOutcomeDispositionValue,
} from "./throughput-ab-refresh-routine.ts";

// ── 常量（由 DRIVER_KINDS registry 派生，⛔ 不另写一份路径字面量）──────────────────────────
const GOAL_SPEC = DRIVER_KINDS.goal;
/** 轮记录载体（.quay/goal-round.jsonl，gitignored 运行时日志——heartbeat，与 round 记录同族）。
 *  carriers[0] 是 basename（registry 约定，carrierStats 读 .quay/<basename>），故此处补 .quay/ 前缀
 *  （同 meta-driver 的 ROUND_CARRIER_REL = .quay/meta-driver-round.jsonl）。 */
export const GOAL_ROUND_REL = path.join(".quay", GOAL_SPEC.carriers[0]);
/** 控制态文件（.quay/goal-control.json，halt 单一真相源，与 promotion/worker-control.json 同族）。 */
export const GOAL_CONTROL_STATE_REL = path.posix.join(".quay", GOAL_SPEC.controlFile);

/** 轮间隔缺省（毫秒）。AC155：值从 drivers.yml 派生（单一真相源）；生产由 --interval 覆盖，测试传小值。 */
export const INTERVAL_MS_DEFAULT = defaultDriverConfig().goal.intervalMs;

/** 机械 spawn（一次 `list` / 一次 `check --staleness` …）的 wall-clock 上限（毫秒）——那些确实是快速
 *  机械 node 调用。
 *
 *  ⛔ 它【不再】用于跑 criterion 的两条路径（`gate` / 激活 `write`）：那两条包裹的是**任意慢的用户
 *  工作**，其截止由 record 的 `timeoutMs` 声明，而本字面量低于该声明时会把内层 deadline 提前杀掉
 *  （实测 4 个项目 104 次 `spawn timeout after 120000ms`）。二者的上限现由
 *  `goalDriverChildTimeoutMs(record.timeoutMs, kind)` 从**内层 deadline 派生**（外层 > 内层，构造上
 *  成立）——见两台 spawn 各自的调用点。
 *  (tasks/gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks) */
export const CRITERION_TIMEOUT_MS = 120_000;

/** 读【复核执行根新鲜度】的两条本地只读 git 命令的 wall-clock 上界（毫秒）。⛔ 不是性能阈值
 *  （硬规则 4 推论：不设与机器规格相关的字面量）——它只防「git 挂住把整轮拖住」，取值与宿主无关。 */
export const GIT_READ_TIMEOUT_MS = 10_000;

/** gap-filing agent spawn 的 wall-clock 上限【缺省回退值】（毫秒，detached 子进程的后台 SIGKILL 预算）。
 *  正源 = drivers.yml
 *  goal.gap_worker_timeout_ms（goalGapWorkerTimeoutMs 就地读，⛔ 不写死字面量——硬规则 4 推论二）。
 *  值由实测导出（⛔ 硬规则 4 推论：成本结构未知前不设数值阈值；此处结构已知，必须引用测量）：
 *  gap-filing 角色单次墙钟实测 elapsed_s=602.9（本任务 gap-goal-gap-filing-spawn-budget-too-small-
 *  ring-spins-empty 立案时的 900s 对照，exit=0、timedOut=false），故缺省 900_000（900s）> 602.9s，
 *  留 ~1.5x 余量。promotion-driver 的 fix-worker 保持 180s（最近 400 轮 266/266 零超时）——两角色
 *  工作量本就不同（fix-worker 改已定位代码；gap-filing 要读 AC、查重、撰四件套、过 ABI 落盘），
 *  「同值」不再是节省，而是把一个角色钉死在不可能完成的预算上。 */
export const GAP_WORKER_TIMEOUT_MS_DEFAULT = 900_000;

/** 充分性语义判定 spawn 的 wall-clock 上限（毫秒）。单次 LLM 判定（退出条件 vs 在域 AC，提示词已
 *  内嵌全部事实，⛔ 无需工具调用）——成本结构与 promotion 的 fix-worker（180s，最近 400 轮 266/266
 *  零超时）同族，故取 180_000。sufficiencyTimeoutMs 测试缝可覆盖（负控制 b 的「超时」注入小值）。 */
export const SUFFICIENCY_TIMEOUT_MS = 180_000;

/** 配置声明的 LLM 命令集缺省（AC140-4：判定读集合，⛔ 不靠 base==="claude" 字面量）。`claude-fjdac` =
 *  本仓 dev-tree launcher（.quay/profiles.yml 的 worker-default.launcher）——promotion 缺省只落
 *  ["claude"]，本 driver 把 dev-tree launcher 一并列入使 llm_invoked 在生产取真（⛔ 不硬编码
 *  llm_invoked=true，换集仍然能取假）。 */
export const LLM_COMMAND_SET_DEFAULT: readonly string[] = ["claude", "claude-fjdac"];

/** 每轮缺口立案 spawn 上限缺省（G9 语义环；正源 = drivers.yml goal.spawn_cap，⛔ 此处仅作
 *  drivers.yml 缺失/不可读时的保守回退，同 driver-config DEFAULT_DRIVER_CAP 的接法）。
 *  concurrency-default-fallback：drivers.yml 缺失/不可解析时回退到该值（有理由的默认值，非悄悄写死）。 */
export const GOAL_SPAWN_CAP_DEFAULT = 3;

/** 例程的「每轮必跑」触发（goal 机械环是每 tick 必跑；interval minutes=0 ⇒ 恒 due）。真正的节奏由
 *  常驻循环的 --interval / drivers.yml goal.interval_ms 控制。 */
export const EVERY_ROUND = { kind: "interval" as const, minutes: 0 };

/** 每轮缺口立案 spawn 上限（G9 语义环）：explicit（CLI --spawn-cap）优先 → drivers.yml 的
 *  goal.spawn_cap → 保守缺省 GOAL_SPAWN_CAP_DEFAULT。⛔ 不写死字面量（硬规则 4 推论二）。
 *  ⚠️ 就地读 drivers.yml 而非经 driver-config.loadDriverConfig：driver-config 的 DriverKindConfig
 *  尚不知 spawn_cap（会 merge 丢弃），而本任务 Touches 不含 driver-config.ts。后续若把 spawn_cap
 *  上收 driver-config，应删除本函数改走 loadDriverConfig(root).goal.spawnCap。 */
export function goalSpawnCap(root: string, explicit?: number): number {
  if (explicit != null && Number.isInteger(explicit) && explicit >= 0) return explicit;
  try {
    // ⚠️ 路径经 driver-config 的 DRIVERS_CONFIG_REL（单一真相源，与 loadDriverConfig 读同一个文件），
    // ⛔ 不在此处另拼一份 `plugin/scripts/drivers.yml` 字面量：那正是本任务要消灭的第二处布局知识
    // （gap-drivers-resolve-quay-scripts-under-project-root-not-plugin-root AC3）。
    // ⚠️ 基准仍是 **workspace root**（不是 kernel 安装位置）：spawn 上限 / 超时是【被驱动项目】的声明，
    //    与「交付物版本」那条（读 kernel 自身随包出厂的清单文件）不同族；第三方项目未声明 ⇒ 落缺省，
    //    与 driver-config.loadDriverConfig 的语义一致（避免两个 reader 各读一个文件）。
    const text = fs.readFileSync(path.join(root, DRIVERS_CONFIG_REL), "utf8");
    const parsed = parseYaml(text) as { kinds?: { goal?: { spawn_cap?: unknown } } } | null;
    const v = parsed?.kinds?.goal?.spawn_cap;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  } catch {
    /* drivers.yml 缺失/不可解析 ⇒ 回退缺省（同 loadDriverConfig 的 fail-open） */
  }
  return GOAL_SPAWN_CAP_DEFAULT;
}

/** gap-filing agent spawn 的 wall-clock 上限（毫秒）：explicit（测试缝/CLI --gap-worker-timeout-ms）优先
 *  → drivers.yml 的 goal.gap_worker_timeout_ms → 保守缺省 GAP_WORKER_TIMEOUT_MS_DEFAULT。⛔ 不写死
 *  字面量（硬规则 4 推论二）。接法照 goalSpawnCap：就地读 drivers.yml 而非经 driver-config.loadDriverConfig
 *  （DriverKindConfig 尚不知 gap_worker_timeout_ms，会 merge 丢弃）；后续若把该字段上收 driver-config，
 *  应删除本函数改走 loadDriverConfig(root).goal.gapWorkerTimeoutMs。 */
export function goalGapWorkerTimeoutMs(root: string, explicit?: number): number {
  if (explicit != null && Number.isInteger(explicit) && explicit > 0) return explicit;
  try {
    // 同 goalSpawnCap：经 DRIVERS_CONFIG_REL 单一真相源、基准是 workspace root。
    const text = fs.readFileSync(path.join(root, DRIVERS_CONFIG_REL), "utf8");
    const parsed = parseYaml(text) as { kinds?: { goal?: { gap_worker_timeout_ms?: unknown } } } | null;
    const v = parsed?.kinds?.goal?.gap_worker_timeout_ms;
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  } catch {
    /* drivers.yml 缺失/不可解析 ⇒ 回退缺省（同 goalSpawnCap 的 fail-open） */
  }
  return GAP_WORKER_TIMEOUT_MS_DEFAULT;
}

/** ⑨ 每轮 CI run 采集的开关。**代码缺省 false、生产真源 drivers.yml 显式 true**（见 GoalRoundOptions
 *  的同名字段注释：这条读数会 spawn gh + 走网络，默认打开会让每个跑 runGoalRound 的测试都打真 API）。
 *  接法照 goalSpawnCap：就地读 drivers.yml（单一真相源 DRIVERS_CONFIG_REL，基准 = workspace root）。 */
export function goalCiRunsCollect(root: string, explicit?: boolean): boolean {
  if (typeof explicit === "boolean") return explicit;
  try {
    const text = fs.readFileSync(path.join(root, DRIVERS_CONFIG_REL), "utf8");
    const parsed = parseYaml(text) as { kinds?: { goal?: { ci_runs_collect?: unknown } } } | null;
    const v = parsed?.kinds?.goal?.ci_runs_collect;
    if (typeof v === "boolean") return v;
  } catch {
    /* drivers.yml 缺失/不可解析 ⇒ 回退缺省（同 goalSpawnCap 的 fail-open） */
  }
  return false;
}

/** ⑨ CI run 采集的节流间隔（毫秒）：explicit（测试缝 / CLI）→ drivers.yml 的
 *  goal.ci_runs_collect_throttle_ms → DEFAULT_COLLECT_THROTTLE_MS（采集器自己的常量，⛔ 不在这里
 *  再写一个字面量）。0 是**合法值**（= 不节流），故 `>= 0` 而不是 `> 0`。 */
export function goalCiRunsThrottleMs(root: string, explicit?: number): number {
  if (explicit != null && Number.isInteger(explicit) && explicit >= 0) return explicit;
  try {
    const text = fs.readFileSync(path.join(root, DRIVERS_CONFIG_REL), "utf8");
    const parsed = parseYaml(text) as { kinds?: { goal?: { ci_runs_collect_throttle_ms?: unknown } } } | null;
    const v = parsed?.kinds?.goal?.ci_runs_collect_throttle_ms;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  } catch {
    /* 同 goalSpawnCap 的 fail-open */
  }
  return DEFAULT_COLLECT_THROTTLE_MS;
}

/** 充分性「持续 insufficient」信号的 stall 窗口（毫秒）。**缺省是一个【函数】，不是一个字面量**：
 *
 *      stallWindowMs = judgeWallclockMs + roundIntervalMs
 *
 *    judgeWallclockMs = 充分性判官自己的墙钟上限（SUFFICIENCY_TIMEOUT_MS；opts.sufficiencyTimeoutMs 可覆盖）
 *    roundIntervalMs  = 本 driver 自己的轮间隔（drivers.yml goal.interval_ms；main() 把【生效值】传进来，
 *                       故 --interval 覆盖也一并跟着走，⛔ 不在此处另读一份造成第二个布局知识）
 *
 *  WHY 恰好这两项（可核的理由，不是一个拍出来的系数）：窗口必须覆盖【一个完整的「判官判定 + driver 再
 *  看一眼」周期】—— 那正是「一个合法的裁决变化会被观察到」所需的最长时间。充分性裁决是**确定性**的：
 *  同一语义输入（sufficiencyCacheKey）恒给同一裁决，只有【输入变了】才会重判；而输入变化只可能来自
 *  （a）人改 GOAL 标题/退出条件/范围节，或（b）在域 AC 集合增删改 —— 两者都不是时钟驱动的。故一个已
 *  超过该周期仍未变的 insufficient，**不再有任何机制会自己去改它**；唯一剩下的改变途径正是本条信号要
 *  请人做的那件事（改退出条件，或改 AC 集合）。⛔ 门槛比这更短会把「判官刚给出结论、driver 还没轮到
 *  下一眼」误报成卡死；更长则白白延后一个人本来该被叫醒的时刻。
 *
 *  ⛔ 上下限都不加字面量：换机器 / 换 interval / 换判官超时，窗口自动跟着走（硬规则 4 推论二）。
 *  可显式覆盖（CLI --sufficiency-stall-window-ms → drivers.yml kinds.goal.sufficiency_stall_window_ms
 *  → 本推导式），⛔ 但缺省路径里没有任何自由常数。
 *  同族先例：AC-214 freshness routine 的触发阈值 `(W_p + I) × R / K` —— 同为「已测量量的函数」，非常量。 */
export function sufficiencyStallWindowMs(
  root: string,
  opts: { explicit?: number; judgeWallclockMs?: number; roundIntervalMs?: number } = {},
): number {
  const { explicit, judgeWallclockMs, roundIntervalMs } = opts;
  if (explicit != null && Number.isInteger(explicit) && explicit >= 0) return explicit;
  try {
    // 同 goalSpawnCap：经 DRIVERS_CONFIG_REL 单一真相源、基准是 workspace root。
    const text = fs.readFileSync(path.join(root, DRIVERS_CONFIG_REL), "utf8");
    const parsed = parseYaml(text) as { kinds?: { goal?: { sufficiency_stall_window_ms?: unknown } } } | null;
    const v = parsed?.kinds?.goal?.sufficiency_stall_window_ms;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  } catch {
    /* drivers.yml 缺失/不可解析 ⇒ 回退【推导缺省】（⛔ 不是回退到另一个字面量） */
  }
  const judge = judgeWallclockMs != null && Number.isFinite(judgeWallclockMs) && judgeWallclockMs > 0
    ? judgeWallclockMs
    : SUFFICIENCY_TIMEOUT_MS;
  let interval = roundIntervalMs;
  if (interval == null || !Number.isFinite(interval) || interval <= 0) {
    try {
      interval = loadDriverConfig(root).goal.intervalMs;
    } catch {
      interval = INTERVAL_MS_DEFAULT;
    }
  }
  return judge + interval;
}

// ── goal-store CLI 客户端（单一 argv 构造点经 meta-driver 的 goalStoreArgv；读/写/check 在本文件）。
//    `listGoalRecords` 与 `gateCriterion` 的**单一实现**都在 meta-driver（它们接受可选的 dataRoot，
//    缺省 = scriptRoot），本模块 import 并 re-export，保留既有 import 面（routine semantic-dedup-scan
//    findings `list-goal-records-duplicated` / `gate-criterion-driver-twin`）。

export { listGoalRecords, gateCriterion };

/** 翻一条记录的状态（AC active→achieved / GOAL active→achieved）。经 `goal-store write`（provider
 *  写路径 + I1′/origin 校验，⛔ 不直改 goals/*.md 文件）。⛔ 不再回传 origin（gap-goal-store-write-
 *  surface-semantics P2：回传快照里的 origin 会在「人改了 origin 而快照是旧的」时静默覆盖新值——
 *  goal-store 的 write 本就是 patch 语义，省略 `--origin` 即保留存储值，竞态随回传一起消失）。
 *
 *  ⚠️ 【反向翻转只有一处受控例外】（gap-goal918-achieved-requires-done-carrier / AC-967）：调用点写
 *  `"achieved"`（I2 达成 / GOAL 达成）或 `"active"`（⑧ 分诊激活 + I2 的载体清退）。**载体清退是唯一
 *  把 achieved 写回 active 的路径**——依据是**载体证据的确定性判定**（该 AC 的 `goal_ac` 关联任务无一
 *  done，或它的零 link 且出生在规则之后，见 `acCarrierGate` 的 `not-done` / `unlinked-postrule`），
 *  ⛔ 不是「判据暂时红」的回退（后者仍归 I5 只报红、不翻状态，见
 *  gap-goal-achieved-but-failing-no-handler）。除此之外没有任何路径把 achieved 翻回 active/draft；
 *  一旦翻成 achieved 且载体证据成立即【锁定】。⇒ 只有「达成后不再回退」的状态才配写成目标判据；
 *  活性/监控类判据（如「某载体末次写入距今 < N 分钟」）会回退，翻 achieved 后该记录将永久声称
 *  一件已不成立的事。立 AC 的人不得把监控项写成 goal 判据（AC-181 即此类，已由立条人自陈）。
 *
 *  ⛔ 本函数只发 `--status/--actor/--reason`（+ 可选 fidelity seam），**从不回传 criterion/expect**
 *  ⇒ 载体清退在 goal-store 侧恒为**纯状态清退**（`pureRetreat`），P6（能力/可评估性）不再拦它；清退
 *  因此不需要 `--force`，那也正是 AC-967 能落地的前提（gap-meta-capabilityrefusalreason）。
 *  ⚠️ 豁免的边界**只到 P6，不到 P6b**（develop 221b0de17 的裁定：整体豁免会连 P6b 与 `--force`
 *  留痕一起关掉）。P6b 在清退上照旧执行——生产里没有接 `fidelityJudge` seam 时它只落一个
 *  `not-evaluated / no judge configured` 值、不拒绝，所以清退这条路是通的；⛔ 别据此以为 P6b 被关掉了。 */
export async function writeGoalStatus(
  scriptRoot: string | null,
  id: string,
  status: string,
  dataRoot: string,
  opts: { actor?: string; reason?: string; fidelityJudgeArgv?: string; recordTimeoutMs?: unknown; spawnTimeoutMs?: number } = {},
): Promise<{ ok: boolean; reason: string }> {
  const extra: string[] = [];
  if (opts.actor) extra.push("--actor", opts.actor);
  if (opts.reason) extra.push("--reason", opts.reason);
  // 保真性判定器 argv（JSON 数组）——仅激活路径传；goal-store 把 prompt 作末参数追加。缺省不传 ⇒
  // goal-store 记 `fidelity: {verdict:"not-evaluated", reason:"no judge configured"}`（诚实留痕，
  // fail-open）。⛔ 不入每轮 gate 路径（本函数只被 ⑧ 激活与 I2 达成两处调用，达成不传）。
  if (opts.fidelityJudgeArgv) extra.push("--fidelity-judge-argv", opts.fidelityJudgeArgv);
  const argv = goalStoreArgv(scriptRoot, ["write", id, "--status", status, ...extra], dataRoot);
  // The OUTER bound is DERIVED from the child's own inner deadline + the P6b fidelity-judge bound
  // (activation runs BOTH), ⛔ never `CRITERION_TIMEOUT_MS`: the child holds `goals/<id>.lock`
  // (withFileLock) across the criterion AND the judge, so a hard-coded literal below the record's
  // declared `timeoutMs` both pre-empts the child AND orphans that lock
  // (gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks).
  // ⚠️ `spawnTimeoutMs` is the TEST SEAM (a short bound to exercise the kill path); production omits it.
  const timeoutMs = opts.spawnTimeoutMs ?? goalDriverChildTimeoutMs(opts.recordTimeoutMs, "activation");
  const r = await runAsync(argv, { timeoutMs, collectStderr: true, killGraceMs: GOAL_STORE_SIGTERM_GRACE_MS });
  if (r.error) {
    // The child we just killed was mid-`withFileLock` (it is why we killed it); its `finally` never
    // ran (SIGTERM is deferred while it is blocked in the criterion's spawnSync, then SIGKILL). Remove
    // the lock IF AND ONLY IF it is the one WE orphaned — its content equals the killed child's pid.
    // ⛔ Never remove a lock a live process now holds (a different pid).
    removeOrphanedGoalLock(dataRoot, id, r.pid);
    return { ok: false, reason: `write spawn error: ${r.error.message}` };
  }
  if (r.status !== 0) return { ok: false, reason: `write exit ${r.status}: ${(r.stderr || "").trim().slice(0, 200)}` };
  return { ok: true, reason: "written" };
}

/** Remove `goals/<id>.lock` when (and ONLY when) its recorded pid equals the child we just killed.
 *  `pid === null` (spawn failed / no pid) ⇒ nothing to remove. Returns whether a lock was removed —
 *  a returned `false` is NOT "nothing was wrong": it also covers "the lock was already gone" (the
 *  child released it, or the store's stale-recovery did). The caller does not gate on it; it is for
 *  the test to read. Exported so AC4's test asserts the pid-match guard directly. */
export function removeOrphanedGoalLock(dataRoot: string, id: string, pid: number | null): boolean {
  if (pid === null) return false;
  const lockPath = path.join(dataRoot, "goals", `${id}.lock`);
  if (readLockPid(lockPath) !== pid) return false;
  try {
    fs.rmSync(lockPath, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** 保真性判定器 argv 前缀的 JSON 编码（真 LLM，launchArgv 单一构造点——⛔ 不手拼 `claude -p`）。
 *  goal-store 的 `--fidelity-judge-argv` seam 把 prompt 作末参数追加，故此处取
 *  launchArgv("fix-worker", "", root) 去掉末尾空 prompt 后的 `-p` 前缀。⛔ profiles.yml 缺失/非法 ⇒
 *  launchArgv 抛错（调用方 catch 后不传 seam ⇒ goal-store 记 "no judge configured"，fail-open +
 *  诚实留痕，AC1）。 */
export function fidelityJudgeArgvJson(root: string): string {
  return JSON.stringify(launchArgv("fix-worker", "", root).slice(0, -1));
}

/** 读 I3 三桶 + I4 分歧（复用 goal-store 的单一真相源 checkStaleness，⛔ 不在本文件重算）。
 *  退出码 1 = 存在 divergent（是发现不是错误），打印 JSON 桶到 stdout。读不懂 ⇒ null。
 *  ⛔ PURE-READ——不跑 criterion（跑判据的 I5 在 checkAchievedFailing，独立子命令）。
 *  scopeSize/evaluated 透传 goal-store 的取值（0 active goal ⇒ evaluated:false、scopeSize:0——
 *  空作用域与「查过且全过」按字段区分，⛔ 同形，硬规则 3b）。 */
export async function checkStaleness(
  scriptRoot: string | null,
  dataRoot: string,
): Promise<{ fresh: string[]; stale: string[]; notEvaluated: string[]; divergent: string[]; scopeSize: number; evaluated: boolean } | null> {
  const r = await runAsync(goalStoreArgv(scriptRoot, ["check", "--staleness"], dataRoot), { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });
  if (r.error) return null;
  try {
    const j = JSON.parse(String(r.stdout ?? "").trim());
    const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
    return {
      fresh: arr(j.fresh), stale: arr(j.stale), notEvaluated: arr(j.notEvaluated), divergent: arr(j.divergent),
      scopeSize: typeof j.scopeSize === "number" ? j.scopeSize : -1,
      evaluated: j.evaluated === true,
    };
  } catch {
    return null;
  }
}

/** 读 I5 achieved-but-failing（复用 goal-store 的单一真相源 checkAchievedFailing，⛔ 不在本文件重算）。
 *  退出码：0 = 全过；1 = 存在 achieved-but-failing AC **或**作用域为空（evaluated:false）；
 *  4 = 无红但至少一条 NOT-EVALUATED（timeout / spawn / not-runnable / declared）。三种非 0 都把
 *  JSON 打到 stdout，故这里只看 stdout、只看 `r.error`（spawn/超时才是错误）。
 *
 *  ⛔ 读不到**不再是裸 `null`**（硬规则 3b / 本任务 DoD）：失败落在 `cause` 的独立取值上，
 *  `null` 只留给「本轮停机、这条读数没跑」（整字段 null，见 `composeAchievedFailingReading`）。
 *
 *  ⛔ 上限**从工作量派生**（`goalDriverChildTimeoutMs(…, "achieved-failing", …, workload)`），
 *  ⛔ 不是 120s 字面量：那条字面量在 61 条作用域 + 高负载下把子进程连**枚举**一起杀掉
 *  （tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap，实测 164.8s / 判据全绿）。
 *  `spawnTimeoutMs` 是调用方的派生值（`achievedFailingSpawnBoundMs`）——生产由 round 传，
 *  ⛔ 不走缺省；缺省只给直接调用者一个单判据 envelope。
 *
 *  ⛔ `achievedNotEvaluated` 是**独立的第三个桶**（gap-goal-achieved-failing-folds-not-evaluated-into-red）：
 *  「criterion 超时 / 起不来 / 不可运行 / 自陈 exit 3」不等于「criterion 为假」。它被**带出来**是为了
 *  让下游看见（`computeGoalGaps` 的常设不变式分支把它读成 not-evaluated，⛔ 既不是 standing-ok 也不是
 *  standing-violated），但**永不并入** `achievedButFailing`——后者是 goal standings 里立 gap 的输入面，
 *  并进去就是每轮立一条 phantom gap。 */
export async function checkAchievedFailing(
  scriptRoot: string | null,
  dataRoot: string,
  opts: { spawnTimeoutMs?: number } = {},
): Promise<{
  achievedButFailing: string[];
  achievedNotEvaluated: Array<{ id: string; cause: string; reason: string }>;
  evaluated: boolean;
  scopeSize: number;
  inScope: string[];
  cause: AchievedFailingCause | null;
}> {
  const timeoutMs = opts.spawnTimeoutMs ?? goalDriverChildTimeoutMs(null, "achieved-failing", process.env, 1);
  const r = await runAsync(goalStoreArgv(scriptRoot, ["check", "--achieved-failing"], dataRoot), { timeoutMs, collectStderr: true });
  const cause = childFailureCause(r.error);
  if (cause !== null) {
    return { achievedButFailing: [], achievedNotEvaluated: [], evaluated: false, scopeSize: -1, inScope: [], cause };
  }
  try {
    const j = JSON.parse(String(r.stdout ?? "").trim());
    const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
    // 逐条校验形状：读不懂的条目**丢弃**而不是拼成 `{id:"undefined"}`——后者会变成一个看似可归因的
    // AC id（硬规则 3b：读不懂不得伪装成一条读数）。桶本身仍然出现（空数组 ≠ 该字段缺席）。
    const notEvaluated = Array.isArray(j.achievedNotEvaluated)
      ? j.achievedNotEvaluated
          .filter((e: unknown) => e !== null && typeof e === "object" && typeof (e as { id?: unknown }).id === "string")
          .map((e: { id: string; cause?: unknown; reason?: unknown }) => ({
            id: String(e.id),
            cause: String(e.cause ?? ""),
            reason: String(e.reason ?? ""),
          }))
      : [];
    return {
      achievedButFailing: arr(j.achievedButFailing),
      achievedNotEvaluated: notEvaluated,
      evaluated: j.evaluated === true,
      scopeSize: typeof j.scopeSize === "number" ? j.scopeSize : -1,
      inScope: arr(j.inScope),
      cause: null,
    };
  } catch {
    // 跑完了但输出读不懂：与「起不来」不同形（cause 三态，硬规则 3b）。
    return { achievedButFailing: [], achievedNotEvaluated: [], evaluated: false, scopeSize: -1, inScope: [], cause: "unreadable" };
  }
}

/** 子进程读不成的成因三态（⛔ 不是布尔：超时 / 起不来 / 输出读不懂互不同形）。 */
export type AchievedFailingCause = "spawn-timeout" | "spawn-error" | "unreadable";

/** `runAsync` 的错误 → 成因：只有 runAsync 自己的超时错误是 `spawn-timeout`，其余（ENOENT/EACCES…）
 *  是 `spawn-error`。⛔ 不把两者折成一句「失败」——处置完全不同（调期限 vs 修宿主）。 */
function childFailureCause(error: Error | null): AchievedFailingCause | null {
  if (error === null) return null;
  return /spawn timeout after/.test(error.message) ? "spawn-timeout" : "spawn-error";
}

/** 复验域的**纯读**枚举（`goal check --reverify-scope`，零 criterion 执行）。
 *
 *  ⛔ 与 `checkAchievedFailing` **解耦是修法本身**（同一任务命题②）：枚举的成本只随 store 规模走、
 *  与「跑 61 条判据」无关 ⇒ 即使判据执行那条子进程被杀，`inScope` 仍然落盘（AC-216 的生产半边
 *  因此不再是结构性为假）。成本实测 4.5s / 61 条。
 *
 *  失败同样是成因三态（`cause`），⛔ 不是空数组冒充「域内零条」（硬规则 3b）。 */
export async function readReverifyScope(
  scriptRoot: string | null,
  dataRoot: string,
  opts: { spawnTimeoutMs?: number } = {},
): Promise<{ inScope: string[]; scopeSize: number; evaluated: boolean; cause: AchievedFailingCause | null }> {
  const timeoutMs = opts.spawnTimeoutMs ?? goalDriverChildTimeoutMs(null, "scope-read");
  const r = await runAsync(goalStoreArgv(scriptRoot, ["check", "--reverify-scope"], dataRoot), { timeoutMs, collectStderr: true });
  const cause = childFailureCause(r.error);
  if (cause !== null) return { inScope: [], scopeSize: -1, evaluated: false, cause };
  try {
    const j = JSON.parse(String(r.stdout ?? "").trim());
    const entries = Array.isArray(j.inScope) ? j.inScope : [];
    const ids = entries
      .filter((e: unknown) => e !== null && typeof e === "object" && typeof (e as { id?: unknown }).id === "string")
      .map((e: { id: string }) => String(e.id));
    return {
      inScope: ids,
      scopeSize: typeof j.scopeSize === "number" ? j.scopeSize : -1,
      evaluated: j.evaluated === true,
      cause: null,
    };
  } catch {
    return { inScope: [], scopeSize: -1, evaluated: false, cause: "unreadable" };
  }
}

/** I5 聚合读数那条子进程的**派生上限**（毫秒）。
 *
 *  上下文：`check --achieved-failing` 逐条跑作用域内全部 criterion ⇒ 成本 ≈ 条数 × 单条期限。
 *  上限 = 域内【声明】的最大 `timeoutMs`（或 env/缺省链）× 条数 + grace——**随工作量走**。
 *  ⛔ 与 `CRITERION_TIMEOUT_MS` 那个漏了写的字面量无关：后者只在单判据 spawn 上有意义。
 *
 *  `env` 可注入（测试缝）；缺省共享进程环境（与子进程同一份 chain）。 */
export function achievedFailingSpawnBoundMs(
  scope: { inScope: string[]; scopeSize: number },
  records: Array<Record<string, unknown>>,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const byId = new Map(records.map((r) => [String(r.id ?? ""), r]));
  let maxDeclared: number | undefined;
  for (const id of scope.inScope) {
    const raw = (byId.get(id) as { timeoutMs?: unknown } | undefined)?.timeoutMs;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      maxDeclared = maxDeclared === undefined ? raw : Math.max(maxDeclared, raw);
    }
  }
  // 作用域读不成（inScope 空、scopeSize=-1）⇒ 退回单条上限，⛔ 不把「不知道」当成「零条」。
  const units = scope.inScope.length > 0 ? scope.inScope.length : Math.max(1, scope.scopeSize);
  return goalDriverChildTimeoutMs(maxDeclared, "achieved-failing", env, units);
}

/** I5 轮 fact 的合成：**判据执行**那条读数（判决三桶 + 成因）与**纯读枚举**那条读数（在域清单 +
 *  它自己的成因）合成一条。⛔ `inScope` 一律取纯读那条：判据执行被杀时它仍完整——这正是本任务
 *  要保住的那个量（AC-216 criterion 读的就是 `value.achievedFailing.inScope`）。 */
export function composeAchievedFailingReading(
  scope: { inScope: string[]; scopeSize: number; cause: AchievedFailingCause | null },
  verdict: {
    achievedButFailing: string[];
    achievedNotEvaluated: Array<{ id: string; cause: string; reason: string }>;
    evaluated: boolean;
    scopeSize: number;
    cause: AchievedFailingCause | null;
  },
): {
  achievedButFailing: string[];
  achievedNotEvaluated: Array<{ id: string; cause: string; reason: string }>;
  evaluated: boolean;
  scopeSize: number;
  inScope: string[];
  cause: AchievedFailingCause | null;
  scopeCause: AchievedFailingCause | null;
} {
  return {
    achievedButFailing: verdict.achievedButFailing,
    achievedNotEvaluated: verdict.achievedNotEvaluated,
    evaluated: verdict.evaluated,
    // 作用域读数优先；它自己也读不成时才退回判据执行那条的透传值（-1 表示读不成）。
    scopeSize: scope.cause === null ? scope.scopeSize : verdict.scopeSize,
    inScope: scope.inScope,
    cause: verdict.cause,
    scopeCause: scope.cause,
  };
}

// ── 冻结population 的「此刻为假」读数（第三个 population 的输入面）────────────────────────────
//
// 为什么需要这第三个 population（gap-frozen-achieved-ac-no-owner-after-ledger-tail-mutation）：
// `computeGoalGaps` 此前恰好有两个 population —— ① `status: active` 的 AC；② AC-216 复验域
// （achieved ∧ long-term ∧ GOAL 非 active）。一条 `achieved ∧ 已离开复验域` 的 AC 两者都不属，
// **一条缺口读数都不会产生**。而它的台账尾 verdict 却可被**任何一次一次性判据运行**（扫掠 / 探针 /
// 调查）改写成 `fail` —— 这个过程里**没有任何关闭动作发生**，故 goal-closure-freezes-failing-ac-
// outside-reverify-scope 那条关闭闸结构上看不见它（实际日期：四条 GOAL 于 09-06..09-10 关闭，
// 而四条 fail 尾事件是 09-12T01:43:51–01:45:34Z 一次性连写的，晚于关闭闸落地）。
// ⇒ 禁态可以不经过关闭而被造出来，且此后**检测得到（AC-242 每轮红）却无消费者**——没有立案分支。
//
// ⛔ 判据来源：**不在此处重推**「尾事件 + 新鲜度」这套口径 —— 它归 goal-store 的 `check --stale-pass`
// （AC-242 判据的【同一实现】）。本文件只消费它的**退出码三态 + JSON**，⛔ 不重算谓词优先级
// （硬规则 5b：判据在 Core 定义一次，消费方读它，不自算第二份）。

/** 冻结population 的判定三态读数（⛔ 不是布尔——硬规则 3b：「查过且此刻为真」与「查不成」必须不同形）。
 *  三态的权威来源 = `check --stale-pass` 的**退出码**（goal-store 单一实现）：
 *    0 ⇒ `clean`（查过，population 中无此刻为假的）  1 ⇒ `violated`（查过，failing 非空）
 *    3 ⇒ `not-evaluated`（查不成：轮转从未跑过，或有判据自己声明「此地无法评估」）
 *  其余（spawn 错误 / 读不懂 stdout）⇒ 本文件判 `unreadable`（**台账读不到**），同样落 `not-evaluated`
 *  ——⛔ 绝不与 `clean` 同形：那是「零条」冒充「查过且全好」的经典形态。 */
export interface FrozenFailingReading {
  /** 此刻为假的 AC id（**枚举**，硬规则 3——⛔ 不布尔化）。`judgment !== "violated"` 时恒空。 */
  failing: string[];
  /** 三态：查过且无违反 / 查过且有违反 / 查不成。 */
  judgment: "clean" | "violated" | "not-evaluated";
  /** `judgment === "not-evaluated"` 的成因（枚举，⛔ 不布尔）；其余态恒 null。
   *  `unreadable` 与另外两者**不同形**（前者是「台账/命令读不到」，后者是「读到了但读数不可用」）。
   *  `round-stopped`（gap-meta-routinestopcooperation）是第四种、也是唯一一种**与台账无关**的成因：
   *  这一轮在阶段边界收到了停机要求，这条读数**根本没有发起**。⛔ 不复用 `unreadable`——那会把
   *  「我们没跑」记成「台账坏了」（两种成因的救火动作完全不同）。 */
  cause: "no-rotation" | "criterion-not-evaluated" | "unreadable" | "round-stopped" | null;
  /** 读数时的 population 规模（语境量；⛔ 不是枚举本身）。读不到 ⇒ -1（⛔ 不与 0 同形）。 */
  frozenScope: number;
}

/** `check --stale-pass` 的 stdout + 退出码 ⇒ `FrozenFailingReading`（**纯函数**：无 spawn / 无 exec /
 *  ⛔ 不跑任何 criterion —— AC-242 判据的成本上界就是「一个台账解析」，本函数与它同量级）。
 *  ⛔ 三态判定**只读退出码**，不在此处重算 goal-store 的优先级（failing 优先于 not-evaluated 那套
 *  规则连同它的 stderr 归因都归 CLI 一处）。 */
export function parseFrozenFailingReading(stdout: unknown, exitStatus: number | null): FrozenFailingReading {
  let j: Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(stdout ?? "").trim());
    if (!parsed || typeof parsed !== "object") throw new Error("not an object");
    j = parsed as Record<string, unknown>;
  } catch {
    return { failing: [], judgment: "not-evaluated", cause: "unreadable", frozenScope: -1 };
  }
  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
  const frozenScope = typeof j.frozenScope === "number" ? j.frozenScope : -1;
  if (exitStatus === 1) return { failing: arr(j.failing), judgment: "violated", cause: null, frozenScope };
  if (exitStatus === 0) return { failing: [], judgment: "clean", cause: null, frozenScope };
  if (exitStatus === 3) {
    // 两个成因**可区分**（透传 goal-store 的读数，⛔ 不重算它的优先级）：轮转从未跑过 = 机制不在；
    // 否则是某条判据自己声明「此地无法评估」（例如它的载体在临时 worktree 里不存在）。
    const rot = (j.rotation ?? {}) as Record<string, unknown>;
    const sweptEver = typeof rot.sweptEver === "number" ? rot.sweptEver : -1;
    return {
      failing: [],
      judgment: "not-evaluated",
      cause: sweptEver === 0 ? "no-rotation" : "criterion-not-evaluated",
      frozenScope,
    };
  }
  // 其余退出码（含 spawn 失败传 null）⇒ 台账/命令读不到。
  return { failing: [], judgment: "not-evaluated", cause: "unreadable", frozenScope: -1 };
}

/** 读冻结population 的「此刻为假」读数：跑 `check --stale-pass` 的**纯读**模式（⛔ 不传 `--sweep`
 *  ——那才执行判据；本函数零 criterion 执行，与 AC-242 判据同一条命令、同一成本类）。
 *  一条命令/一个台账解析，独立于每轮的轮转（`sweepFrozenAcs` 是【动作】半边，本函数是【判定】输入面）。 */
export async function readFrozenFailing(scriptRoot: string | null, dataRoot: string): Promise<FrozenFailingReading> {
  const r = await runAsync(goalStoreArgv(scriptRoot, ["check", "--stale-pass"], dataRoot), { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });
  // ⛔ spawn 错误不是「零条」：parseFrozenFailingReading 收 null 退出码 ⇒ 落 unreadable。
  return parseFrozenFailingReading(r.error ? null : r.stdout, r.error ? null : r.status);
}

// ── 立案前【直接量复核】（**两个 population 共用一条执行路径**）───────────────────────────────────
//   ③ 冻结population（gap-frozen-violated-files-on-stale-verdict）——读数是**台账尾**，缺陷是**时差**。
//   ② AC-216 复验域常设判据（gap-standing-violated-false-spawn-no-prefiling-recheck）——读数是本轮
//      I5 跑的，缺陷是**单次读数在宿主不健康时失准**（ENOSPC 实测）。
//   两个 population 互斥（域内 vs 域外，同一处 `inAchievedReverifyScope` 判据的两侧）⇒ 同一轮
//   ⛔ 不会对同一条 AC 跑两遍；而「立案前真跑一次、三态分派」这条修法是**同一条**，故执行与落痕
//   单点实现在 `runPrefilingRecheck`，两个包装只各自回答「谁进复核集」。
//
// ③ 的缺陷（该分支存在的理由）：`frozenReading.failing` 是**台账读数**，而台账尾是一条**轮转
// verdict**，其新鲜度界是 `DEFAULT_STALE_PASS_MAX_AGE_MS = 4h`，轮转周期实测 13–101 min。
// ⇒ 一次修复落地之后，那条 AC 的台账尾最长数小时仍写 `fail`，而 `computeGoalGaps` 的 ③ 分支
// 直接把尾 verdict 当作「此刻为假」立案，且 prompt 逐字告诉下游「the earlier fix did not hold」
// ——把一个**不存在的缺陷**指给 worker（本仓已有一条任务标题逐字写着「⛔ 勿再找不存在的缺陷」）。
//
// 发生率（硬规则 12b：查历史，⛔ 不等下一轮；本文件内可复核的读数，2026-09-15 从
// `.quay/gate-events.jsonl` 全量重算——`actor=goal-sweep ∧ gate=goal` 的 fail→pass 翻转对）：
//   **9 对 / 7 条 AC**（AC-162 / 169 / 172 / 179×3 / 194 / 203 / 228），翻转窗 **13–101 min**。
//   其中已确证产生 gap 立案的 **3 例**：AC-162（09-15T00:2xZ）、AC-194（09-15T03:3xZ）、
//   AC-194（09-15T10:0xZ = 本任务立案那一轮）。
//
// 修法**不是**收紧 `maxAgeMs`：那个值（4h）是按轮转周期刻意放宽的（收紧会让读数随轮转红绿抖动），
// 而缺口是「**读数与立案之间没有直接量**」——台账说的是「最后一次看见它是什么时候」，立案却拿它
// 当「现在」。⇒ 立案前真跑一次那条 criterion（**直接量**），只有复核后**仍非 0** 才产 frozen-violated。
//
// 成本有据：`goal-store.ts` 的设计注释实测 avg **1.31s/criterion**（21 条样本），且只对命中的
// （通常 0–1 条）跑 ⇒ 每轮增量 ≈ 1.3s × |命中集|（两个 population 各算一次，互斥故不叠加同一 AC）。
//
// ⛔ 重入闸：跑判据必须参与 `GOAL_ACCEPTANCE_ACTIVE_ENV` 那道闸（2026-09-07 递归事故 host load
// 41.89，边界逐字写在该闸的注释里）。共用核**照 `checkAchievedFailing` / `sweepFrozen` 的同一形态**：
// 已在跑判据（本进程已有该变量）⇒ **拒绝**，并落一个**独立取值**（`not-evaluated` + cause
// `guard-refused`），⛔ 绝不与「复核通过」同形（硬规则 3b）。置位本身也让 criterion 的子 shell 继承它，
// 从而那条判据若回调任何判据执行器，孙进程会看到该变量并拒绝——闸的作用域因此覆盖这条新路径。

/** 一条 AC 的复核结局（**三态 + 成因**，⛔ 不布尔化——硬规则 3/3b）。
 *  ⚠️ 本类型被**两个 population** 共用（域内常设 ② / 域外冻结 ③）——两者互斥、复核路径同一条，
 *  故只有一个类型（硬规则 8：⛔ 不为「同一件事的第二个调用方」复制一份形状）。 */
export interface PrefilingRecheckEntry {
  ac: string;
  /** `confirmed-failing` = 复核后仍非 0（立案照旧）；`cleared` = 复核后 exit 0（那条「此刻为假」
   *  的读数是**失准的读数**，⛔ 不立案）；`not-evaluated` = 复核跑不成（独立取值，⛔ 与上面两者都不同形）。 */
  outcome: "confirmed-failing" | "cleared" | "not-evaluated";
  /** 成因（枚举）：still-false / now-true / guard-refused / unreadable / checkout-lagging-develop。
   *  `unreadable` 与 `guard-refused` **不同形**——前者是「命令跑不出读数」，后者是「闸主动拒绝跑」。
   *  ⛔ `checkout-lagging-develop` 是**第五个独立取值**（硬规则 3b/8）：复核**跑了且回了 fail**，
   *  但那个 fail 量的是**滞后的执行根**、不是 develop 的实况 ⇒ 既⛔不落 `confirmed-failing`（那是
   *  把一个不存在的缺陷立案），也⛔不落 `cleared`（那会把「不知道 develop 上真不真」说成「为真」）
   *  ——两者都会让「读不懂输入」伪装成一个有结论的读数。 */
  cause: "still-false" | "now-true" | "guard-refused" | "unreadable" | "checkout-lagging-develop";
  /** 判据自己的输出原因（截断），供落痕归因。 */
  reason: string;
  /** 这条判据本次复核的**原始 verdict**（pass / fail / not-evaluated，`gateCriterion` 归一化后的取值）。
   *  与 `outcome` 同源而出处不同：`outcome` 是本驱动的**分派结论**，`verdict` 是判据执行器的**读数**
   *  ——分开落痕，使「复核真跑过且回了 pass」与「复核被分派成 cleared」在没有复算映射时也读得出。 */
  verdict: "pass" | "fail" | "not-evaluated";
  /** 本次 criterion 执行的墙钟毫秒。⛔ `null` = **没跑**（闸拒绝；⛔ 不与 0 同形——0 会被读成
   *  「跑得极快」，硬规则 3b/6）。 */
  durationMs: number | null;
  /** 复核那一刻**根文件系统**的可用字节（`statfs("/")`）。⛔ 不是指标、不设阈值——它只回答
   *  「这次复核跑在什么机器状态下」。判据断言的保证与宿主健康无关，而两者在**失败读数**上同形
   *  （本类型存在的理由：2026-09-16 实测 ENOSPC 时窗内一条常设判据变红，其真值完好）
   *  ⇒ 把环境量与该次读数钉在一起，事后才可分。读不出 ⇒ null（⛔ 不与 0 同形：0 = 盘满）。 */
  hostFreeBytes: number | null;
  /** 复核那一刻的 1 分钟 load average（`os.loadavg()[0]`）。成因同上；非 Linux 宿主该值恒 0
   *  （=「此平台不提供」而非「机器空闲」），故它**只作旁证**，判读以 `hostFreeBytes` 为主。
   *  读不出 ⇒ null。 */
  load1: number | null;
  /** 复核执行根的 `HEAD` sha（见 `RecheckRootFreshness`）。读不出（非 git 根 / 无 git）⇒ null。 */
  headSha: string | null;
  /** 复核执行根落后 `develop` 的提交数。`0` = 齐平；`> 0` = 滞后（**本条判据因此改判**）；
   *  读不出（非 git 根 / 无 `develop` ref）⇒ null ⇒ **行为与改动前一致**（照旧 `still-false`）。
   *  ⛔ 与 `0` 不同形（硬规则 3b/6）。 */
  behindDevelop: number | null;
}

/** 一轮的复核读数（⛔ 恒非 null —— 没跑复核时它是 `ran:false` 的显式读数，不与「复核通过」同形）。 */
export interface PrefilingRecheckReading {
  /** 本轮是否真的进入了复核循环（`guard-refused` / 目标集为空 / 未传 = false）。 */
  ran: boolean;
  /** 复核对象条数（= 立案前那一刻目标集的规模；语境量，⛔ 不是枚举本身）。 */
  attempted: number;
  /** 逐条落痕（枚举，⛔ 不布尔化）。 */
  entries: PrefilingRecheckEntry[];
  /** 闸拒绝：本进程已在跑判据 ⇒ 本轮一条都没复核（⛔ 与「复核了且全过」不同形）。 */
  guardRefused: boolean;
}

/** 宿主健康量（复核读数的**环境**半边）。⛔ 读宿主、不写字面量（硬规则 4 推论二：一个恰好等于
 *  当前机器规格的字面量不是「无限制」，换台机器就变成真限制）。
 *  读不出 ⇒ `null`（⛔ 不与 0 同形——`hostFreeBytes: 0` 是「盘满」，`null` 是「没读到」）。 */
export function readHostHealth(): { hostFreeBytes: number | null; load1: number | null } {
  let hostFreeBytes: number | null = null;
  try {
    const st = fs.statfsSync("/");
    const bytes = Number(st.bavail) * Number(st.bsize);
    if (Number.isFinite(bytes) && bytes >= 0) hostFreeBytes = bytes;
  } catch {
    hostFreeBytes = null;
  }
  let load1: number | null = null;
  try {
    const l = os.loadavg()[0];
    if (typeof l === "number" && Number.isFinite(l)) load1 = l;
  } catch {
    load1 = null;
  }
  return { hostFreeBytes, load1 };
}

/** 复核执行根的**新鲜度读数**（复核读数的**版本**半边；⛔ 旁证量——不设阈值、不参与判据语义、
 *  不改变任何判据的真假，只回答「这次复核跑在哪个根上」）。
 *
 *  为什么必须有（gap-frozen-recheck-lagging-checkout-false-gap-filing，2026-09-18 实测一例）：
 *  复核的执行根 = `<dataRoot>` = **主检出工作树**，而修复落地在 `develop`；主检出要等下一次
 *  ff 同步才拿到它（实测窗口 67 秒，最长可到「落后 develop 数十提交」）。⇒ 当修复任务恰在这段
 *  窗口内翻 done 时，复核量的**不是 develop 上的实况，而是主检出工作树上的实况**，一条**已修复**
 *  的判据被复核成 `confirmed-failing` ⇒ 立案成 `frozen-violated` ⇒ spawn 一个 prompt 逐字断言
 *  「the earlier fix did not hold」的 agent，给下游指一个**不存在的缺陷**。
 *  ⛔ 与 `hostFreeBytes` / `load1` 的分工：那两个描述「跑在什么机器状态下」（宿主），本条描述
 *  「跑在哪个版本的世界里」（输入面）。三者都不改判据真假，都只为事后可归因。 */
export interface RecheckRootFreshness {
  /** 复核执行根的 `HEAD` sha（`git -C <root> rev-parse HEAD`）。读不出 ⇒ null。 */
  headSha: string | null;
  /** 复核执行根**落后** `develop` 的提交数（`git -C <root> rev-list --count HEAD..develop`）。
   *  `0` = 与 develop 齐平（或领先）；`> 0` = 滞后。读不出（非 git 根 / 无 `develop` ref /
   *  git 不可用）⇒ **null**——⛔ 与 `0` **不同形**（硬规则 3b/6）：`0` 是「齐平」，
   *  `null` 是「读不到」。把「读不到」读成「不滞后」会让一条**未知**的读数冒充「已查过且根是新的」。 */
  behindDevelop: number | null;
}

/** 读复核执行根的新鲜度（两条**本地只读** git 命令，⛔ 零 criterion 执行、零写、无副作用）。
 *  ⛔ 读不出 ⇒ 各字段 null（⛔ 不回退到 `0`/空串：那会把「不知道」伪装成「齐平」）。
 *  ⛔ 只在**复核对象非空**时被调用（`runPrefilingRecheck` 内）⇒ 每轮至多两次（两个 population
 *  互斥、各一次），成本 = 两条 git 只读命令。 */
export function readRecheckRootFreshness(root: string): RecheckRootFreshness {
  // The INVOCATION is git-runner.ts's (semantic-dedup-scan finding `git-wrapper-eight-contracts`,
  // runId `semantic-dedup-scan-1796827307783`); the fold — anything that is not a clean, non-empty
  // answer is `null` ("could not read"), never `0`/`""` — stays here.
  const git = (args: string[]): string | null => {
    const r = runGit(root, args, { timeout: GIT_READ_TIMEOUT_MS });
    if (r.status !== 0) return null;
    const out = r.stdout.trim();
    return out === "" ? null : out;
  };
  const headSha = git(["rev-parse", "HEAD"]);
  const behindRaw = git(["rev-list", "--count", "HEAD..develop"]);
  const behindNum = behindRaw === null ? null : Number(behindRaw);
  const behindDevelop = behindNum !== null && Number.isInteger(behindNum) && behindNum >= 0 ? behindNum : null;
  return { headSha, behindDevelop };
}

/**
 * 立案前【直接量复核】的**共用核**（单一实现）：对 `targets` 里每条 AC 真跑一次它的 criterion
 * （复用 goal-store 的 `gate` 动词——即 pass 1 每轮对 active AC 用的同一条 acceptance 执行路径，
 * 单一定义、⛔ 不另写一份跑判据的代码）。两个 population 的**选取条件**在各自的包装里
 * （`recheckFrozenFailing` / `recheckStandingFailing`），**执行与落痕在这里**，⛔ 不复制第二份循环。
 *
 * `targets` 为空 ⇒ 不跑任何判据，返回 `ran:false` 的空读数（零成本，且**不与「复核通过」同形**：
 * `ran` 字段把它们分开）。
 *
 * ⛔ 副作用是设计如此（同 `gateCriterion`）：`goal-store gate` 把本次复核的 verdict 追加进
 * `.quay/gate-events.jsonl`（actor=`goal-cli`）——这正是「复核发生过」的**产物**（硬规则 9：
 * 可见性 ≠ 执行；一条没有落痕的复核，读者无法与「没复核」区分）。
 */
async function runPrefilingRecheck(
  scriptRoot: string | null,
  dataRoot: string,
  targets: string[],
  // The round's records, when the caller has them — used ONLY to read each target's declared
  // `timeoutMs` so the OUTER spawn bound exceeds the child's inner deadline. Absent (test path) ⇒
  // the bound falls back to the shared env/default chain, which is the pre-existing behaviour.
  records: Array<Record<string, unknown>> = [],
): Promise<PrefilingRecheckReading> {
  const empty: PrefilingRecheckReading = { ran: false, attempted: 0, entries: [], guardRefused: false };
  if (targets.length === 0) return empty;
  const timeoutById = new Map(records.map((r) => [String(r.id ?? ""), r.timeoutMs]));
  const host = readHostHealth();
  // 复核执行根的新鲜度（**版本半边**，见 `RecheckRootFreshness`）：本函数跑判据的根就是 `dataRoot`
  // ——生产里即主检出工作树，它可能滞后 `develop`（修复落在 develop 而主检出要等下一次 ff）。
  // ⛔ 只读一次：本函数内所有 entry 描述的是**同一刻、同一个根**。
  const rootFreshness = readRecheckRootFreshness(dataRoot);
  // ⛔ 重入闸（先于任何判据执行）：本进程若已在跑判据，则**不再**跑（同 checkAchievedFailing /
  // sweepFrozen 的拒绝形态）——拒绝是一个**独立结局**，不是「零条违反」。
  if (process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] === "1") {
    return {
      ran: false,
      attempted: targets.length,
      entries: targets.map((ac) => ({
        ac,
        outcome: "not-evaluated",
        cause: "guard-refused",
        reason: "re-entrancy guard held — this process is already running criteria",
        verdict: "not-evaluated",
        // ⛔ 没跑 ⇒ 时长 null（⛔ 不写 0：0 会被读成「跑得极快」）。宿主量照读——它描述的是
        // 「拒绝发生在什么环境下」，仍然有用。根新鲜度同理照读（拒绝发生在哪个版本的世界里）。
        durationMs: null,
        hostFreeBytes: host.hostFreeBytes,
        load1: host.load1,
        headSha: rootFreshness.headSha,
        behindDevelop: rootFreshness.behindDevelop,
      })),
      guardRefused: true,
    };
  }
  const prev = process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
  process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = "1";
  const entries: PrefilingRecheckEntry[] = [];
  try {
    for (const ac of targets) {
      // 复用 pass 1 的 acceptance 执行路径（`goal-store gate <id>`）：同一条命令、同一个闸、
      // 同一本台账。⛔ 不在此处直接 spawn criterion 文本（那会绕开 store 的 verdict 语义与落账）。
      const t0 = Date.now();
      const { verdict, reason } = await gateCriterion(scriptRoot, ac, dataRoot, { recordTimeoutMs: timeoutById.get(ac) });
      const entry = {
        ac, verdict, reason, durationMs: Date.now() - t0,
        hostFreeBytes: host.hostFreeBytes, load1: host.load1,
        headSha: rootFreshness.headSha, behindDevelop: rootFreshness.behindDevelop,
      };
      if (verdict === "fail") {
        // ⛔ 三态分派的关键一格（gap-frozen-recheck-lagging-checkout-false-gap-filing）：`fail` 只说
        // 「在这个根上非 0」，而**这个根是不是 develop 的实况**是另一个问题——根滞后 develop 时，
        // 那条 fail 可能正是「修复已在 develop 落地、而本地工作树还没拿到」的产物。⇒ 落**独立取值**
        // `not-evaluated` + `checkout-lagging-develop`，本轮**不立案**，等下一次复核（届时根已同步）。
        // ⛔ 不是「一律放过」：`behindDevelop` 为 `0`（齐平）或 `null`（读不到 ⇒ ⛔ 不得当成滞后，
        // 硬规则 3b/6）时**照旧** `confirmed-failing` ⇒ 立案照旧（正控制见 AC2）。
        // ⛔ 也不收紧任何阈值：判据是**结构性的**（「复核根 ≠ 权威基线」），不是「落后 N 个提交」。
        if (rootFreshness.behindDevelop !== null && rootFreshness.behindDevelop > 0) {
          entries.push({ ...entry, outcome: "not-evaluated", cause: "checkout-lagging-develop" });
        } else {
          entries.push({ ...entry, outcome: "confirmed-failing", cause: "still-false" });
        }
      } else if (verdict === "pass") entries.push({ ...entry, outcome: "cleared", cause: "now-true" });
      else entries.push({ ...entry, outcome: "not-evaluated", cause: "unreadable" });
    }
  } finally {
    if (prev === undefined) delete process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
    else process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = prev;
  }
  return { ran: true, attempted: targets.length, entries, guardRefused: false };
}

/**
 * ③（冻结population）的立案前复核：对 `reading.failing` 命中的每条 AC 真跑一次 criterion。
 * `reading` 为 null / `judgment !== "violated"` / `failing` 为空 ⇒ `ran:false`（零成本）。
 * 执行与落痕见 `runPrefilingRecheck`（⛔ 本函数只做选取）。
 */
export async function recheckFrozenFailing(
  scriptRoot: string | null,
  dataRoot: string,
  reading: FrozenFailingReading | null,
  records: Array<Record<string, unknown>> = [],
): Promise<PrefilingRecheckReading> {
  if (reading === null || reading.judgment !== "violated") return { ran: false, attempted: 0, entries: [], guardRefused: false };
  return runPrefilingRecheck(scriptRoot, dataRoot, [...reading.failing], records);
}

/**
 * ②（AC-216 复验域内常设判据）的立案前复核（gap-standing-violated-false-spawn-no-prefiling-recheck）：
 * 对 `standings.achievedButFailing` 命中的每条 AC **再**跑一次 criterion。
 *
 * 与 ③ 的差别是**缺陷形态不同、修法同一条**（⛔ 这两个 population 互斥，故同一轮不会重复跑同一条 AC）：
 *   · ③ 的读数是**台账尾**（轮转 verdict，新鲜度界 4h ≫ 轮转周期）⇒ 时差可长达小时级。
 *   · ② 的读数（I5 `check --achieved-failing`）**就是本轮跑的**、没有时差——但它只有**一次**。
 *     一次读数在宿主进入不健康态时会**失准**：2026-09-16 实测 ENOSPC 时窗内 AC-233（判据为真、
 *     复跑 11 次全绿）在那一轮被判 fail ⇒ driver 据此 spawn 一个 prompt 逐字断言「the guarantee it
 *     asserts has regressed」的 agent，给下游指一个**不存在的缺陷**（本 agent 逐条复测才发现前提不成立）。
 *   ⇒ 立案前再跑一次：两次直接量一致才立案；不一致 ⇒ 那次 fail 是读数失准，不立案。
 *     **修法不是**给判据加环境门/重试阈值（那是硬规则 4 推论「成本结构未知前不设阈值」），
 *     也不是动 AC-233 的判据（它断言的保证完好，动它会把尺子从「安装位置可运行」挪走）。
 *     成本有据：只对 `achievedButFailing` 命中的（通常 0–1 条）跑，同 `gateCriterion` 的 1.31s 量级。
 * `standings` 为 null（读不到 I5 读数）/ 命中集为空 ⇒ `ran:false`（零成本；缺口分派已在
 * `computeGoalGaps` 的对应分支落 not-evaluated，⛔ 不在这里重判一次）。
 */
export async function recheckStandingFailing(
  scriptRoot: string | null,
  dataRoot: string,
  standings: { achievedButFailing: string[]; evaluated: boolean } | null,
  records: Array<Record<string, unknown>> = [],
): Promise<PrefilingRecheckReading> {
  if (standings === null) return { ran: false, attempted: 0, entries: [], guardRefused: false };
  return runPrefilingRecheck(scriptRoot, dataRoot, [...standings.achievedButFailing], records);
}

/** AC-242 successor 的【动作】半边（gap-achieved-ac-rot-invisible-when-ledger-tail-is-stale-pass）：
 *  一次【有界轮转】—— 把「冻结population」（achieved ∧ criterion 非空 ∧ ⛔ 不在 `inAchievedReverifyScope`）
 *  里最久未被轮转验证的至多 budget 条判据重跑一遍，每条 verdict 以 `actor=goal-sweep` 落进**同一本台账**。
 *
 *  为什么必须有这个动作：该population 里的一条 AC「在最后一次记录【之后】才失效」时，同时逃出 I5
 *  （域外不跑）与 AC-242（尾事件仍是旧的 pass）—— 2026-09-12 实测 4 条（AC-147/AC-149/AC-172/AC-228）
 *  尾事件全 pass、实跑全 exit≠0，对所有机制不可见。**判定无法凭台账得知判据当前真假——那需要跑**；
 *  ⛔ 而「把全部冻结 AC 每轮无差别重跑」是 AC-216 已裁定的成本边界之外的放宽，故这里只做**有界轮转**。
 *
 *  ⛔ 本函数是【动作】不是【判定】：判定归 AC-242 的判据（`check --stale-pass`，纯读）。本函数只让
 *  冻结的尾事件不再冻结，并**不**翻任何 status（同 I5：⛔ 不反向翻转 achieved→active）。
 *  成本上界（goal-store 侧强制，⛔ 不在此处重算）：≤ budget 条 × 判据超时，且 ≤ wallMs 墙钟
 *  —— 故本驱动的一轮最多被拖 wallMs。
 *  读不懂输出 ⇒ null（⛔ 不与「轮转了且全过」同形，硬规则 3b）。退出码 1（存在当前为假的 AC）是
 *  **正常结局**、不是错误：stdout 照样是合法 JSON，故只有 spawn 错误/解析失败才归 null。 */
export async function sweepFrozenAcs(
  scriptRoot: string | null,
  dataRoot: string,
): Promise<{ eligible: number; ran: Array<{ id: string; verdict: string }>; stoppedBy: string } | null> {
  const r = await runAsync(
    goalStoreArgv(scriptRoot, ["check", "--stale-pass", "--sweep"], dataRoot),
    { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true },
  );
  if (r.error) return null;
  try {
    const j = JSON.parse(String(r.stdout ?? "").trim());
    const s = (j && typeof j === "object" ? (j as Record<string, unknown>).sweep : null) as Record<string, unknown> | null;
    if (!s || typeof s !== "object") return null;
    const ranRaw = Array.isArray(s.ran) ? s.ran : [];
    return {
      eligible: typeof s.eligible === "number" ? s.eligible : -1,
      ran: ranRaw.map((x) => {
        const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
        return { id: String(o.id ?? ""), verdict: String(o.verdict ?? "") };
      }),
      stoppedBy: String(s.stoppedBy ?? ""),
    };
  } catch {
    return null;
  }
}

/** 一条 task 的读数。`mtimeMs` = 该任务文件的最后修改时刻（null = 取不到）——**立案台账的核对口径**
 *  要它（「任务在 spawn 之后才落盘吗」），而直接在这里取而不是在消费方另开一条 tasks/ 路径，
 *  保持「谁读任务文件」只有这一处（task-file-bypass ratchet 的意图）。 */
export interface TaskFact {
  id: string;
  status: string | null;
  goalAc: string | null;
  /** 文件 mtime（毫秒）；null = stat 失败（⛔ 不当 0 用：那会把「读不到」伪装成「很久以前」）。 */
  mtimeMs: number | null;
}

/** 读 tasks/*.md → 每条 { id, status, goalAc, mtimeMs }。⛔ 读不到 tasks 目录（不存在 / 读失败）⇒ null，
 * 与「零任务」不同形（硬规则 3b：读不懂输入不得返回空数组冒充「没有任务」）。单文件读失败跳过该条
 *  （best-effort，不冒充「该任务无 goal_ac」，也不让一条坏文件拖垮整个缺口读数）。
 *
 *  ── 读面权威（gap-task-store-read-authority-develop-ref，人 2026-12-15 裁定 C=(a)）──────────────
 *  `status`（以及同一载体上的 `goalAc`）取自 **merge-target ref**，用的是 store 读面（`task_get` /
 *  `task_list`）**同一个读取器**（kernel 叶 `task-read-authority.ts`，符号经 `driver-runtime.ts` 取）：
 *   · ref 上存在该 id           ⇒ status/goalAc 取自 ref；
 *   · ref 上不存在（新立案未传播）⇒ status = null（`absent-on-merge-target`），⛔ 不拿盘上值顶上；
 *   · ref 不可读                ⇒ status = null（`not-evaluated`），⛔ 不拿盘上值顶上。
 *  这两态在 `TaskFact` 上都是 `status: null`：`isTractionStatus(null)` 为假 ⇒ 该任务不构成牵引。
 *  ⛔ 这不是「读不到就当作没有任务」——任务是有的（id 在盘上），只是它的**状态**在权威载体上还没有
 *  值；缺口读数因此也不会把「未传播」误读成「已就绪」。工作区没声明 merge target
 *  （`resolveReadAuthority().active === false`，例如 temp-dir 单测）⇒ 逐条读盘，与今日逐字相同。
 *
 *  `mtimeMs` 仍取自**盘上文件**：它是「这一轮之后有没有新文件落盘」的核对口径，ref 上没有 mtime。 */
export async function readTaskFacts(dataRoot: string): Promise<TaskFact[] | null> {
  const dir = path.join(dataRoot, "tasks");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  } catch {
    return null;
  }
  const authority = resolveReadAuthority(dir);
  const batch = authority.active ? readTaskFilesAtRef(authority) : null;
  const out: TaskFact[] = [];
  // The id set is the UNION of the working tree and the authoritative carrier: a task that exists
  // on the merge target but not in this checkout is still a task (the checkout being behind is the
  // very divergence this task is about). A ref-only id carries `mtimeMs: null` — ⛔ not 0 (that
  // would fake "long ago").
  const ids = new Set<string>(files.map((f) => f.slice(0, -".md".length)));
  if (batch !== null && batch.kind === "ok") {
    for (const id of batch.files.keys()) ids.add(id);
  }
  for (const id of ids) {
    const file = path.join(dir, `${id}.md`);
    let raw: string | null = null;
    let mtimeMs: number | null = null;
    try {
      raw = fs.readFileSync(file, "utf8");
      mtimeMs = fs.statSync(file).mtimeMs;
    } catch {
      // Absent from the working tree (ref-only id) — the disk part stays null.
      raw = null;
      mtimeMs = null;
    }
    const diskFm = (() => {
      if (raw === null) return null;
      const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      return m ? parseFrontmatterCompletely(m[1]) : null;
    })();
    if (batch !== null) {
      const refText = batch.kind === "ok" ? batch.files.get(id) : undefined;
      if (refText !== undefined) {
        const m = refText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (!m) continue;
        const fm = parseFrontmatterCompletely(m[1]);
        out.push({ id, status: frontmatterStatus(fm), goalAc: frontmatterGoalAc(fm), mtimeMs });
        continue;
      }
      // Not on the carrier (absent-on-merge-target / not-evaluated): NO status value. The task's
      // identity / goal linkage still come from the working tree — only `status` is authoritative.
      out.push({ id, status: null, goalAc: diskFm === null ? null : frontmatterGoalAc(diskFm), mtimeMs });
      continue;
    }
    if (diskFm === null) continue;
    out.push({ id, status: frontmatterStatus(diskFm), goalAc: frontmatterGoalAc(diskFm), mtimeMs });
  }
  return out;
}

/** tasks/ 下的 `.md` 文件数（null = 读不到）。立案台账用它判「spawn 之后**有没有新文件落盘**」——
 *  ⛔ 不用「有没有文件被改过」当替代量：本仓的 promotion/worker driver 每几分钟就会改一条既有任务的
 *  状态，那会让 `no-task` 在真实生产里恒不可达（每一次未立案都会被判成 `no-goal-ac`）。
 *  ⚠️ 读法与 `readTaskFacts` 同形（`dir` 变量承载路径），故本函数不新增一处直接 tasks/ 路径操作。 */
export function countTaskFiles(dataRoot: string): number | null {
  const dir = path.join(dataRoot, "tasks");
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).length;
  } catch {
    return null;
  }
}

// ── 纯推导（可单测）────────────────────────────────────────────────────────────────────────

/** AC-967 规则的诞生时刻 = AC-967 记录自身的 `activatedAt`（`goals/AC-967-*.md`）。
 *
 *  ⚠️ 这是**钉死的策略量**，⛔ 不是从 store 现读的读数（gap-meta-accarriergate-2）：现读有两个失败
 *  方向——① 它可被 `goal write` 改写 ⇒ 每一次改写都会静默改变「哪些 AC 算历史记录」，从而批量放行或
 *  批量清退；② 出厂/第三方工作区**根本没有 AC-967 这条记录** ⇒ 「规则何时生效」不可知，而把不可知
 *  折成「谁都不受约束」正是本任务要修的洞。
 *
 *  ⇒ 它有一处防漂移守卫：`goal-ac-carrier-gate-postrule.test.mjs` 断言本常量 === 仓库里 AC-967 记录的
 *  `activatedAt`（硬规则 5b：复制一份单源事实，就要有一条能取假的对照）。 */
export const AC_CARRIER_RULE_EPOCH_MS = Date.parse("2026-12-11T01:35:38.439Z");

/** AC-967（GOAL-918）——一条 AC 的「载体背书」五态。实验 AC 只有在其 `goal_ac` 关联任务**已 done**
 *  之后才配 achieved；零 link 的 AC 只在**它出生早于本规则**（或出生时刻不可证）时才沿用历史逃生口
 *  （实测 2026-12-12：全仓 27 条 achieved 记录零 `goal_ac` link，必须原样不动；而 51 条 achieved 记录
 *  连 `activatedAt`/`statusLog` 两个出生源都没有 ⇒ 它们的出生时刻不可证）。
 *
 *  ⚠️ `unlinked-postrule`（gap-meta-accarriergate-2）：规则落地**之后**才出生的 AC 在零 link 时不再
 *  享受逃生口。它与 `unlinked` 的**处置相反**（拦 vs 放行），故 ⛔ 不共用一个取值（硬规则 3b）。
 *  ⚠️ `unlinked` 仍承载两种成因（出生早于规则 / 出生时刻不可证），因为两者的处置相同——都可放行：
 *  对两种时间源都没有的历史记录，「它出生在规则之后」没有正面证据，而按不可证即清退会把 51 条历史
 *  achieved 记录一次性打回 active（源头是 `goal-store write` 只在 active 转换时写 `activatedAt`，
 *  早于该字段的记录永远补不上）。 */
export type AcCarrierState = "backed" | "not-done" | "unlinked" | "unlinked-postrule" | "not-evaluated";

/** 一条 AC 的载体读数（`acCarrierGate` 的输出）。`tasks` = `goal_ac` 关联的每条任务 `{id,status}`；
 *  `unlinked` / `unlinked-postrule` / `not-evaluated` 时为 `[]`（那三种态下没有「关联任务」可枚举）。 */
export interface AcCarrierReading {
  ac: string;
  state: AcCarrierState;
  tasks: Array<{ id: string; status: string | null }>;
}

/** 一条 AC 的「出生时刻」读数（ms）。**唯一的派生点**（⛔ 各处自算，硬规则 5b）；返回 null = 不可证。
 *
 *  口径：`activatedAt` 与 `statusLog` 里**最早**的时间戳（首次激活 / 首次可归因的状态移动）。
 *  取「最早」而不是「优先 `activatedAt`」：两者本应同刻，而历史记录可能只有其中一个源；且 `statusLog`
 *  里后续的 achieved/清退条目必然更晚，早取不会把「最后一次状态移动」误当出生。
 *  ⛔ **不用 `updatedAt`/mtime**：那是最后触碰时刻，每次 goal-store 重写都会前移，拿它判「出生」会把
 *  每一条历史记录都变成「刚刚出生」（代理量与实际偏离，硬规则 4b）。 */
export function acBirthMs(record: Record<string, unknown> | null | undefined): number | null {
  if (record === null || record === undefined) return null;
  const stamps: number[] = [];
  const act = typeof record.activatedAt === "string" ? Date.parse(record.activatedAt) : Number.NaN;
  if (Number.isFinite(act)) stamps.push(act);
  const log = Array.isArray(record.statusLog) ? record.statusLog : [];
  for (const e of log) {
    if (e === null || typeof e !== "object") continue;
    const at = Date.parse(String((e as { at?: unknown }).at ?? ""));
    if (Number.isFinite(at)) stamps.push(at);
  }
  return stamps.length === 0 ? null : Math.min(...stamps);
}

/** AC-967（GOAL-918）的纯判定：出五态，⛔ 不折成布尔（硬规则 3b）。
 *
 *    · `backed`           — 至少一条关联任务 `status=done` ⇒ 可翻 achieved / 已 achieved 保持不变；
 *    · `not-done`         — 有 link、但无一 done（`tasks` 枚举每条的 `{id,status}`）⇒ 不翻 / 已 achieved 退回；
 *    · `unlinked`         — 零 link，且该 AC 出生**早于**规则（或出生时刻不可证）⇒ 沿用历史逃生口
 *                           （历史 achieved 记录原样不动）；
 *    · `unlinked-postrule`— 零 link，且该 AC 出生**不早于**规则 ⇒ ⛔ 不享受逃生口：不翻 achieved，
 *                           已 achieved 的退回 active（gap-meta-accarriergate-2）；
 *    · `not-evaluated`    — `taskFacts === null`（`tasks/` 读不到）⇒ 不放行，也 ⛔ 不回退：读不到输入
 *                           不是「没有载体」的证据，与两种 `unlinked` 绝不共用取值。
 *
 *  `bornAtMs` 由调用方经 `acBirthMs(record)` 传入（纯函数，⛔ 不在本函数里读记录）；缺省 null 的语义
 *  是「出生时刻不可证」⇒ 走历史逃生口（与加入本参数之前的全部调用点行为一致）。
 *
 *  链接口径只沿用 `TaskFact.goalAc`（`readTaskFacts` 的单一 tasks/ 读取路径），⛔ 不新开第二条。 */
export function acCarrierGate(taskFacts: TaskFact[] | null, acId: string, bornAtMs: number | null = null): AcCarrierReading {
  if (taskFacts === null) return { ac: acId, state: "not-evaluated", tasks: [] };
  const linked = taskFacts.filter((t) => t.goalAc === acId);
  if (linked.length === 0) {
    if (bornAtMs !== null && bornAtMs >= AC_CARRIER_RULE_EPOCH_MS) return { ac: acId, state: "unlinked-postrule", tasks: [] };
    return { ac: acId, state: "unlinked", tasks: [] };
  }
  const tasks = linked.map((t) => ({ id: t.id, status: t.status }));
  if (linked.some((t) => t.status === TASK_STATUS.DONE)) return { ac: acId, state: "backed", tasks };
  return { ac: acId, state: "not-done", tasks };
}

/** 一条 GOAL 的【在域】AC 集合（status ∈ {active, achieved, needs-human}）。draft/superseded/retired
 *  不在域。goalAchievedFromRecords 与充分性判定共用此口径（⛔ 口径分叉会重演 draft 三头不占）。 */
export function inScopeAcsOf(records: Array<Record<string, unknown>>, goalId: string): Array<Record<string, unknown>> {
  return records.filter(
    (r) => String(r.id ?? "").startsWith("AC-") &&
      String(r.goal ?? "") === goalId &&
      (r.status === "active" || r.status === "achieved" || r.status === "needs-human"),
  );
}

/** I2（GOAL 层）：一个 GOAL 是否「全部【在域】AC achieved」。零在域 AC ⇒ false。
 *
 *  在域（in-scope）= status ∈ {active, achieved, needs-human}——「已激活待达成」「已达成」「需人裁定」
 *  都算在域。draft（未激活，裁定 3 人/manager 手动激活）/ superseded（已被取代）/ retired（人裁定放弃）
 *  均【不在域】，不参与「目标是否达成」判定。
 *  needs-human 计入在域（人 2026-09-09 裁定 2：needs-human 阻塞 GOAL 达成，gap-goal-needs-human-blocking）：
 *  一条要人裁定的 AC 若不计数，就与 draft 完全同形——既不挡 GOAL 达成、也不计缺口，等于白加一个状态。
 *
 *  ⚠️ 此口径与 computeGoalGaps 对 draft/superseded/retired 一致（都【排除】），修
 *  gap-goal-driver-draft-ac-invisible-yet-blocking 的死角：旧实现 `every(status === "achieved")`
 *  把 draft 计入「是否全部 achieved」⇒ 一条 draft AC 既不被 :267 flip（只翻 active）、又不计缺口
 *  （computeGoalGaps 只数 active）、却仍挡着 GOAL 达成——三头不占。
 *
 *  ⚠️ 与 goal-store.isGoalAchieved 的差异：后者仍是 `every(status === "achieved")`，会把 draft/
 *  superseded/retired 也算成阻塞（store 侧同款死角，另案处理——本任务 Touches 只含 driver 侧）。 */
export function goalAchievedFromRecords(records: Array<Record<string, unknown>>, goalId: string): boolean {
  const inScope = inScopeAcsOf(records, goalId);
  if (inScope.length === 0) return false;
  return inScope.every((r) => r.status === "achieved");
}

/** 充分性三态词表（AC-212 闸 / AC-213 可区分性；⛔ 加态即改 AC-212 判据的 `verdict in (...)` 集合）：
 *  covered = 退出条件被在域 AC 覆盖；insufficient = 结构上可证覆盖不成立；
 *  not-evaluated = 判不出（⛔ 不与 covered 同形，硬规则 3b——语义半不可用时不得放行关闭）。 */
export type SufficiencyVerdict = "covered" | "insufficient" | "not-evaluated";

/** not-evaluated 的成因（AC3 三方向可区分；⛔ 三种成因都仍是 not-evaluated，只是【可区分】——硬规则 3b
 *  与 cause-carrier-must-be-distinguishable：把多个不同成因写成同一取值，会让「机制如实报语义分歧」与
 *  「判定器根本没跑起来」同形）：
 *  samples-disagree   两次取样不一致（一致性守卫正确工作——诚实报判不出，⛔ 不掷硬币），这是好消息；
 *  judge-unavailable  判定器不可用：空命令前缀 / launchArgv 失败（profiles 缺失）/ spawn 失败 / 超时 /
 *                     非零退出（判定器进程本身失败）——环境问题，与判据内容无关；
 *  judge-unparseable  判定器跑通（exit 0）但 stdout 无法解析成明确的 covered/insufficient——读不懂。 */
export type SufficiencyNotEvaluatedCause = "samples-disagree" | "judge-unavailable" | "judge-unparseable";

/** 充分性语义判定的明细：verdict 三态 + not-evaluated 的成因。cause 只在 verdict==="not-evaluated"
 *  时非 null；covered/insufficient 的 cause 恒 null（无成因可言）。 */
export interface SufficiencyVerdictDetail {
  verdict: SufficiencyVerdict;
  cause: SufficiencyNotEvaluatedCause | null;
}

/** I2（GOAL 层）充分性闸：flip 当且仅当「全部【在域】AC achieved」且充分性判定为 `covered`。
 *  insufficient / not-evaluated / null ⇒ 不 flip（GOAL-010 退出条件②：覆盖与否判不出时取
 *  「未评估」而非放行；GOAL-010 风险 2：判不出 ⇒ 不 flip 且报 not-evaluated）。 */
export function goalFlipDecision(
  records: Array<Record<string, unknown>>,
  goalId: string,
  sufficiency: { verdict?: SufficiencyVerdict | null } | null | undefined,
): boolean {
  return goalAchievedFromRecords(records, goalId) && sufficiency?.verdict === "covered";
}

// ── 关闭前置：不许把「已知失败」冻结在复验域之外（gap-goal-closure-freezes-failing-ac-outside-reverify-scope）──
//
// 缺陷（实测 2026-09-08）：`goalFlipDecision` 只读 AC 的【存储 status】与本轮充分性 verdict，**不读判据读数**。
// 于是一条 `status=achieved` 而判据已变红的 AC，只要同 GOAL 其余 AC 全 achieved 且充分性 covered，GOAL 就照样
// 被机械关闭 —— 关闭后 `:1105` 的每轮循环只遍历 activeGoals，该 AC 从此不再被 gate：台账尾事件永久定格为
// `fail`，且没有任何机制会再跑它。实测：round 149（2026-09-08T19:55:07.756Z）中 AC-161 是唯一 fail 项，
// 同一轮 GOAL-003 被 flip achieved。冻结的失败同时让 AC-241（「台账不得留下不可归因的 fail」）结构上永不通过，
// 被误读成「还有真缺陷」——与 AC-216 的成本边界（未声明的 achieved AC 随 GOAL 关闭离开复验域）叠加后无人拥有。
//
// 修法：给机械关闭加一条与 AC-242 判据**同谓词**的前置 —— 该 GOAL 名下不得存在
// `status=achieved ∧ 台账尾事件 verdict=fail ∧ 未声明 long-term: true` 的 AC。
// ⛔ 数据来源是 goal-store 的 `evidence` 投影（`list` 已返回；它就是 `.quay/gate-events.jsonl` 中该 id 的
// 最后一条 gate=goal 事件），**不是本轮 criteria 读数** —— gateCriterion 在判据输出读不懂时返回
// not-evaluated，而台账尾事件仍是旧的 fail，用读数会漏报（硬规则 4c）。
// ⛔ 不得反向翻转 AC 状态（achieved→active；裁定 3：激活归人）。本前置只约束【机械关闭】这一条路径；
// 人工/`goal-cli` 的直接关闭（`goal-store write --status achieved`）不在射程内。
// ⛔ 与 AC-222（「GOAL 必须能自动关闭」，防「永不达成」）的张力靠【逃生口】化解：声明的语义是 AC 自己写出
// `long-term: true` ⇒ 它自认是常设不变式，不该拖住 GOAL 关闭。逃生口在 AC 侧、不在 GOAL 侧，故关闭路径
// 无需豁免名单；负控制须双向证明（可关 vs 被挡）。

/** 一条 AC 的台账尾 verdict（goal-store 的 `evidence` 投影；`null` = 该 AC 在台账中【零事件】——
 *  ⛔ 与「尾事件是 fail」不同形，也⛔不与「台账读不到」同形，后者由 ledgerProbe 单独承载）。
 *  evidence 形如 `{ at, verdict, reading, firstAt }`（`ledgerEvidenceMap` 的单趟投影，末条覆盖前条）。 */
function ledgerTailVerdict(ac: Record<string, unknown>): string | null {
  const ev = ac.evidence;
  if (ev === null || typeof ev !== "object") return null;
  const v = (ev as Record<string, unknown>).verdict;
  return typeof v === "string" ? v : null;
}

/** 关闭阻塞五态词表（⛔ 加态即改 AC-242 之外的判据集合）：
 *  clear             台账可读且该 GOAL 名下没有「achieved ∧ 尾 fail ∧ 未声明 long-term」的 AC，
 *                    且 branch-mode goal 的分支已并入（或不存在且已并入过）⇒ 放行关闭；
 *  blocked-failing-ac 存在这样的 AC（枚举在 `acs`）⇒ 关闭被拒；
 *  not-evaluated     台账读不到（成因在 `cause`）⇒ 关闭被拒（⛔ 不与 clear 同形，硬规则 3b：
 *                    读不懂输入不得返回与合格同形的值——否则删掉台账就能把任何红 AC 静默冻结）；
 *  blocked-unmerged-branch branch-mode goal 的 `goal/<id>` 仍存在且不是 `develop` 的祖先
 *                    （分支 tip 枚举在 `branchTip`）⇒ 关闭被拒
 *                    （gap-goal-branch-goal-flips-achieved-before-its-branch-merges：并入之前
 *                    不许把 goal 翻成 achieved——提前 achieved 会让 `quay goal merge` 因
 *                    「只允许 active」拒绝，分支永远并不进去的死结）；
 *  blocked-branch-absent branch-mode goal 的 `goal/<id>` **不存在**、且账本里没有该 goal 的 landed
 *                    并入结果（`readGoalMergeResults` 的 outcome==="landed"）⇒ 关闭被拒
 *                    （gap-goal-branch-absent-branch-does-not-block-goal-achieved：cantus GOAL-002
 *                    的分支被守卫误删后 goal 照常被翻 achieved，隔离承诺无声落空）。
 *                    ⚠️ 它与 blocked-unmerged-branch 是【两个方向】：那条管「分支在且没并」，本条管
 *                    「分支不在且从没并过」。⛔ 不并入 not-evaluated（那不是「读不懂」，而是**读到了**
 *                    「分支不存在 + 无并入记录」这个可操作的事实）；⛔ 也不并入 blocked-unmerged-branch
 *                    （那条的读数是分支 tip，本条没有 tip 可点名——折成一个态会让「分支在」与「分支不在」
 *                    同形，硬规则 3b）。
 *                    ⛔ 必须与「并入后已被 quay 自己删掉」区分：那时账本里有 landed 的并入结果 ⇒ 放行。 */
export type GoalCloseBlockVerdict = "clear" | "blocked-failing-ac" | "not-evaluated" | "blocked-unmerged-branch" | "blocked-branch-absent";

/** not-evaluated 的成因（⛔ 两种成因仍都是 not-evaluated，只是【可区分】——硬规则 3b /
 *  cause-carrier-must-be-distinguishable）：
 *  ledger-absent     `.quay/gate-events.jsonl` 不存在（从未跑过任何判据，或台账被清掉）；
 *  ledger-unreadable 存在但读不出来（权限 / I/O 错误）——环境问题，与判据内容无关。 */
export type GoalCloseBlockCause = "ledger-absent" | "ledger-unreadable";

export interface GoalCloseBlock {
  verdict: GoalCloseBlockVerdict;
  /** blocked-failing-ac 时非空：被点名的 AC id（排序，⛔ 枚举不布尔——硬规则 3）。 */
  acs: string[];
  /** 只在 verdict==="not-evaluated" 时非 null；clear / blocked-failing-ac 恒 null。 */
  cause: GoalCloseBlockCause | null;
}

/** 台账探针结果（`probeLedger` 的返回类型 = `goalCloseBlockFromRecords` 的第三参）。
 *  ⚠️ 两者共用一个判别联合，⛔ 不给判定函数另开一个 `{ledgerReadable, ledgerCause}` 选项面——
 *  那样探针的 `{readable}` 传进去会静默落进「读不到」分支（`!undefined` 恒真），把每条 clear 判成
 *  not-evaluated。这一形态实测发生过一次：`tsc` 对 `plugin/scripts/**` 结构上不覆盖
 *  （根 tsconfig 的 `include` 只含 `packages/**`），故该错配一路绿到运行时才被测试抓到。 */
export type LedgerProbe = { readable: true } | { readable: false; cause: GoalCloseBlockCause };

/** 探针：`.quay/gate-events.jsonl` 是否可读。⚠️ 这是对【输入通道】的存在性探测，不是对台账内容的二次解析
 *  ——尾 verdict 一律取自 goal-store 的 `evidence` 投影（单一真相源，⛔ 不在本文件重写一份 ledger 解析）。
 *  必要性：`ledgerEvidenceMap` 在台账缺失时返回空 map，于是「台账不在」与「该 AC 零事件」在 records 上同形
 *  ——那正是硬规则 3b 禁止的形态，故在此把它单独取出来。 */
export function probeLedger(root: string): LedgerProbe {
  const p = path.join(root, ".quay", "gate-events.jsonl");
  if (!fs.existsSync(p)) return { readable: false, cause: "ledger-absent" };
  try {
    fs.accessSync(p, fs.constants.R_OK);
    return { readable: true };
  } catch {
    return { readable: false, cause: "ledger-unreadable" };
  }
}

/** 关闭前置判定（纯函数，⛔ 不跑判据、⛔ 不改状态）：该 GOAL 名下是否存在
 *  `status=achieved ∧ 台账尾 verdict=fail ∧ longTerm !== true` 的 AC。
 *
 *  与 AC-242 判据同谓词，但作用域是【这条 GOAL 名下的 AC】而非全库：AC-242 断言的是「全库不许有这种 AC」，
 *  本函数断言的是「不许带着这种 AC 关闭这条 GOAL」。两者互补——AC-242 是事后读数的红，本函数是事前关闭的闸。 */
export function goalCloseBlockFromRecords(
  records: Array<Record<string, unknown>>,
  goalId: string,
  ledger: LedgerProbe,
): GoalCloseBlock {
  if (!ledger.readable) {
    return { verdict: "not-evaluated", acs: [], cause: ledger.cause };
  }
  const acs = records
    .filter((r) =>
      String(r.id ?? "").startsWith("AC-") &&
      String(r.goal ?? "") === goalId &&
      r.status === "achieved" &&
      r.longTerm !== true &&
      ledgerTailVerdict(r) === "fail")
    .map((r) => String(r.id))
    .sort();
  if (acs.length > 0) return { verdict: "blocked-failing-ac", acs, cause: null };
  return { verdict: "clear", acs: [], cause: null };
}

/** `git` 的退出码探针（⛔ 与 `gitIn` 分开：`merge-base --is-ancestor` 的 exit 1「不是祖先」与
 *  exit ≥2「git 报错」是【两个方向】，折进 `ok` 布尔会把前者伪装成后者或反之，硬规则 3b）。
 *  返回 `null` = spawn 失败（git 不可用）；否则为进程退出码。 */
function gitExit(cwd: string, args: string[]): number | null {
  // INVOCATION: git-runner.ts (finding `git-wrapper-eight-contracts`). `-1` = the process never ran,
  // which is the `null` arm this probe promises — ⛔ not an exit code git produced.
  const r = runGit(cwd, args);
  return r.status === -1 ? null : r.status;
}

/** `goal/<id>` 分支的并入态读数（gap-goal-branch-goal-flips-achieved-before-its-branch-merges）。
 *
 *  缺陷（2026-10-04 GOAL-904 合并演练，生产直接量）：branch-mode goal 的 `achieved` 翻转
 *  （`goalFlipDecision` 及其 `writeGoalStatus` 写 `"achieved"` 的调用点）只看 I2（全部 AC achieved）与 sufficiency
 *  （covered），**不看它的 goal 分支是否已并入 develop**。`orchestration/SPEC-goal-branch-2026-10-03.md`
 *  §4.7 的生命周期是「pre-merge AC 全部达成 → 人触发并入 → 并入后再判 post-merge AC → achieved」，
 *  它默认 goal 至少带一条 post-merge AC；一个 AC 全是 pre-merge 的 branch-mode goal 在并入之前就满足
 *  I2 与 sufficiency ⇒ 被提前翻成 `achieved`，随后 `quay goal merge` 因 `goal-not-active` 被拒
 *  ⇒ 分支永远并不进去的死结（`goal-merge.ts` 只允许 active）。
 *
 *  四态（硬规则 3b：⛔ 不折成布尔）：
 *    unmerged       分支存在且不是 `develop` 的祖先（带分支名与 tip sha）⇒ 关闭前置【拦】；
 *    absent         branch-mode goal 的 `goal/<id>` **不存在** ⇒ 取值独立（⛔ 不再折进 settled——
 *                   折进去正是 gap-goal-branch-absent-branch-does-not-block-goal-achieved 的形态：
 *                   「分支不在」与「查过且已并入」同形，于是一条从未并入的 goal 照常被翻 achieved）。
 *                   本函数只如实分类【分支在不在】（纯 git 引用读）；「从未创建 / 被误删」与
 *                   「并入后已被 quay 自己删」的分野要读 goal 侧账本事件，由消费方
 *                   （runGoalRound 的 `landedMergeGoals`，同 backfillMissingGoalBranches 的读法，
 *                   ⛔ 不引入第二个「已并入」定义——硬规则 5b）决定拦不拦；
 *    settled        非 branch-mode / 已是 `develop` 的祖先 ⇒ 不拦；
 *    not-evaluated  分支存在但 `develop` 引用解析不出（或 git 不可用）⇒ 不拦，但取值与 settled
 *                   【不同形】——不把「读不出」伪装成「查过且已并入」。判定与消费分开：本函数只如实
 *                   分类，消费方（runGoalRound）决定不拦（保留改动前的放行方向，避免在无 develop 的
 *                   仓库里凭空造出一个新死结）。
 *  ⛔ 只读 git 引用；⛔ 只对 `goal.branch === true` 的 goal 探分支（非 branch-mode 结构上直接 settled）。 */
export type GoalBranchMergeState =
  | { state: "unmerged"; branch: string; tip: string }
  | { state: "absent" }
  | { state: "settled" }
  | { state: "not-evaluated"; reason: string };

export function goalBranchMergeState(root: string, goal: Record<string, unknown>): GoalBranchMergeState {
  if (goal.branch !== true) return { state: "settled" };
  const goalId = String(goal.id ?? "");
  // ⛔ 分支缺失【先于】develop 解析判定：absence 是纯引用存在性读数，不依赖任何基线的可解析性。
  // （旧实现在这里返回 settled；那就是本任务要修的缺陷——见上面类型注释。）
  if (!goalBranchRefExists(root, goalId)) return { state: "absent" };
  // `develop` 必须先能解析：`merge-base --is-ancestor <branch> <missing-ref>` 以 exit ≥2 结束，与
  // 「确实不是祖先」的 exit 1 若共用「非零 ⇒ 非祖先」的读法，就会在无 develop 的仓库里凭空拦下
  // 每一个 branch-mode goal（一个新死结）。先探 develop，把「读不出」独立成 not-evaluated。
  if (gitExit(root, ["rev-parse", "--verify", "--quiet", "develop^{commit}"]) !== 0) {
    return { state: "not-evaluated", reason: "develop ref unresolved" };
  }
  const branch = goalBranchName(goalId);
  const code = gitExit(root, ["merge-base", "--is-ancestor", branch, "develop"]);
  if (code === 0) return { state: "settled" }; // exit 0 = 是祖先（已并入）
  if (code !== 1) return { state: "not-evaluated", reason: `merge-base exit ${code === null ? "spawn-error" : code}` };
  // exit 1 = 不是祖先。分支在两次 git 调用之间消失（并发删除）⇒ 再次确认 tip 可读，读不出即【分支已不在】
  // ——与本函数开头那次存在性探测同一个读数（⛔ 不再折进 settled：那会让「删除发生在两次调用之间」与
  // 「查过且已并入」同形，正是硬规则 3b 禁止的形态）。
  const tip = goalBranchTip(root, goalId);
  if (tip === null) return { state: "absent" };
  return { state: "unmerged", branch, tip };
}

/** 一个被抽出的节：`heading` = 标题行去掉前导 `##`/空白后的**逐字**文本（含标题自带的后缀限定语，
 *  如 `范围（docs/design/… §7 阶段2）`——判官要能看到限定语本身，见 `scopeSections`），
 *  `text` = 标题后至下一 `## ` 标题（或结尾）的节体，已 trim。 */
interface BodySection {
  heading: string;
  text: string;
}

/** 把 body 按 `## ` 标题切分成节（**唯一**一份切分正则；⛔ 不抄第二份——两份漂移是下一个「读不到」
 *  缺陷的源头，同 `regex-escape.ts` 收拢十二条逐字重复体的理由）。
 *
 *  `heading` = 标题行去掉前导 `##`/尾随水平空白后的文本；`text` = 标题后至下一 `## ` 标题（或结尾）的
 *  节体，已 trim。**按哪种标题取节**由各调用方的谓词决定（逐字 / 前缀 / 段级），本函数不认识「退出条件」。
 *
 *  ⛔ 标题后只允许水平空白，不用 `\s*`——`\s` 含 \n，会把「标题后紧跟的空行 + 下一节标题」吞进标题
 *  匹配，导致空节被误判为「有内容」（原 `exitConditionsText` 注释的同一理由）。 */
function splitSections(body: string): BodySection[] {
  const re = /##[ \t]+([^\r\n]*?)[ \t]*\r?\n([\s\S]*?)(?=\r?\n##[ \t]|$)/g;
  const out: BodySection[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    out.push({ heading: m[1].trim(), text: m[2].trim() });
    // 空匹配不可能出现（每个匹配至少吃掉标题行 + 换行），但显式防御死循环。
    if (re.lastIndex === m.index) re.lastIndex += 1;
  }
  return out;
}

/** 取 body 里标题逐字等于 `heading`（`allowHeadingSuffix` 打开时改为**前缀**匹配）的全部节。
 *
 *  `allowHeadingSuffix` 用于 `范围`（真实标题几乎都带后缀：`## 范围（docs/…）` / `## 范围与非目标`），
 *  逐字匹配在这种情况下**结构上读不到这一节**，正是本任务要修的缺陷原样重现（同
 *  `task-status-drift-check.ts` 的 `## Acceptance Criteria (runnable — …)` 那个实例）。
 *
 *  ⚠️ 退出条件**不走本函数**：`## 统一指标与退出条件` 把限定语放在**前面**，前缀模式同样读不到，
 *  故它走段级谓词 `isExitConditionsHeading`（见下）。 */
function extractSections(body: string, heading: string, opts: { allowHeadingSuffix?: boolean } = {}): BodySection[] {
  return splitSections(body).filter((s) =>
    opts.allowHeadingSuffix === true ? s.heading.startsWith(heading) : s.heading === heading,
  );
}

/** 合并标题里连接两个并列块的**段分隔符**（`## 统一指标与退出条件` 的 `与`、`## 退出条件、范围` 的 `、` …）。 */
const HEADING_SEGMENT_SEP = /[与和及、,，/／]/;

/** 一个 `## ` 标题是否**就是**（或**并列含有**）`segment` 这一节（本文件两处按名取节共用**一份**谓词：
 *  `退出条件` 与 `业务目标`；⛔ 不抄第二份）。
 *
 *  接受（以 `退出条件` 为例）：`退出条件`、`退出条件（终态）`、`统一指标与退出条件`、`退出条件与元机制回读`。
 *  ⛔ 拒绝：`教训回读（不是退出条件）`、`非退出条件`——含 token 但**不是**这一节，所以按「段」判：
 *  以分隔符切开、剥掉段尾的括号限定语后，**某一段逐字等于** `segment`。直接用 `includes("退出条件")`
 *  会把本仓 GOAL-909/910 的真实标题 `## 教训回读（不是退出条件）` 读成退出条件节。
 *
 *  WHY（2026-12-11 cross-project dogfood `c1-0lg3ed`，本仓 GOAL-918 实例）：旧实现要求标题逐字
 *  等于 `退出条件`，`## 统一指标与退出条件` 结构上读不到 ⇒ `hasExitConditions` 返回 false ⇒
 *  `goalSufficiencyVerdict` 在**读任何在域 AC 之前**就 `return "insufficient"`（硬规则 3b 的镜像
 *  形态：不是把「读不懂」伪装成合格，而是把「写下了」读成「没写」，目标静默卡死）。
 *  ⛔ 三态语义不变：本谓词只扩大「这一节在哪」的识别面；判不出仍取 insufficient，方向不变。 */
function headingCarriesSegment(heading: string, segment: string): boolean {
  return heading
    .split(HEADING_SEGMENT_SEP)
    .map((seg) => seg.trim().replace(/[（(][\s\S]*$/, ""))
    .some((seg) => seg === segment);
}

/** `## 退出条件`（含合并/带限定语形态）的标题谓词，见 `headingCarriesSegment`。 */
function isExitConditionsHeading(heading: string): boolean {
  return headingCarriesSegment(heading, "退出条件");
}

/** 取 body 的 `## 退出条件` 节文本（标题后至下一 `## ` 标题或结尾；节体 trim）。无该节 / 节体空 ⇒ ""。
 *  多个命中取**第一个**（与本次改动前 `all[0]` 的行为一致）。标题识别见 `isExitConditionsHeading`。 */
function exitConditionsText(body: string): string {
  const all = splitSections(body).filter((s) => isExitConditionsHeading(s.heading));
  return all.length > 0 ? all[0].text : "";
}

/** body 是否含非空的 `## 退出条件` 节（标题存在且节体有非空白内容——「写下了」，⛔ 不是「只有标题」）。 */
function hasExitConditions(body: string): boolean {
  return exitConditionsText(body).length > 0;
}

/** 取 body 里全部 `## 范围…` 节（标题前缀匹配 ⇒ 带后缀的标题也算，见 `extractSections`）。
 *  只收**节体非空**的节（空节不携带任何「该目标有几块」的信息，进 prompt 只会占位）。
 *
 *  WHY（本任务的机制缺口）：`buildSufficiencyPrompt` 原先把 `goal_title` + `## 退出条件` + 在域 AC
 *  三样喂给充分性判官。而本仓/靶子仓的退出条件刻意写成**不写死数字**的结构性自指句式（「本目标名下未被
 *  superseded 的全部 criterion 状态为 achieved」）——它对任意数量的在域 AC 都同样成立，本身**不携带**
 *  「这个目标应该有几块」的信息。那个信息实际写在 `## 范围` 节，而判官看不到这一节 ⇒ 判官能否识别
 *  「当前只有 1 条 AC，还不够」完全依赖**标题是否恰好写得够详细**，没有任何结构性保障。 */
function scopeSections(body: string): BodySection[] {
  return extractSections(body, "范围", { allowHeadingSuffix: true }).filter((s) => s.text.length > 0);
}

/** 一条 GOAL 的充分性判定（机械可证部分）：读 body 的 `## 退出条件` vs 在域 AC 集合。
 *  insufficient  结构上可证覆盖不成立：GOAL body 无【非空】`## 退出条件` 文本（退出条件从未写下，
 *                覆盖无从谈起——GOAL-005/007/008 空 body 形态），或零在域 AC（空集合无法覆盖）。
 *  not-evaluated body 有退出条件、有在域 AC，但「这组 AC 是否覆盖退出条件」是语义判定，需 LLM
 *                （GOAL-010 风险 2 与 AC-213 的提示词/成本上限），本函数不机械产 covered——
 *                硬性判 covered 会重演「纯语法合取即关闭」的缺陷（AC-212 的 origin）。 */
export function goalSufficiencyVerdict(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
): SufficiencyVerdict {
  if (!hasExitConditions(String(goal.body ?? ""))) return "insufficient";
  if (inScopeAcs.length === 0) return "insufficient";
  return "not-evaluated";
}

// ── 充分性语义判定（AC-222 语义半：让充分性闸能产 covered，⛔ 硬约束不可用/超时/读不懂 ⇒ not-evaluated）──

/** 语义判定 stdout → 三态词表（AC-222 负控制 b 的 fail-closed 核心）：
 *  只有【明确、可解析】的 `covered` 才返回 covered；`insufficient` 同理；其余一切（非零退出、空输出、
 *  读不懂、超时、JSON 解析失败）⇒ not-evaluated。⛔ 绝不把「读不懂」回落成 covered——「无条件
 *  return covered」的放水实现会原样重演 AC-212 记录过的三次假 achieved。
 *
 *  GOAL-032：解析算法已收敛到 kernel 单一实现（`kernel/verdict-parse.ts::parseBinaryVerdict`，经
 *  Layer 0 `driver-runtime.ts` 取符号——本文件不写 Core 源码树字面量）——此前本函数与产品侧
 *  criterion-fidelity.ts::parseFidelityVerdict 逐字相同的解析循环现已结构化；本函数只是把本领域的
 *  合法值字面量传入的薄包装，签名/返回类型不变。 */
export function parseSemanticSufficiencyVerdict(stdout: string | null, exitCode: number | null): SufficiencyVerdict {
  return parseBinaryVerdict(stdout, exitCode, "covered", "insufficient");
}

/** 充分性语义判定的 prompt：把 GOAL 的退出条件文本 + `## 范围` 节 + 在域 AC 集合（id/title/expect）
 *  结构化给 LLM，要求只输出一行 JSON。⛔ 非散文指令——结构化事实 + 输出契约
 *  （解析靠 parseSemanticSufficiencyVerdict）。
 *
 *  ⛔ 范围节**单独成节**、不与退出条件文本合并：判官必须能分辨「哪段是手段（退出条件）、哪段是目的
 *  分解（范围）」（Plan 第 1 条的可追溯性）。且 `hasExitConditions`/`goalSufficiencyVerdict` 的机械层
 *  ⛔ 不因范围节非空而改变行为——本函数只扩展**语义判官的输入**。
 *
 *  范围节**缺失**时的取值是显式选择（Plan 第 2 条要求明确选一个）：**不改判结构，但在 prompt 里把
 *  「没写」这件事说出来**。理由：① 不 fail-closed 成 insufficient——那等于给「必须写 `## 范围`」加了
 *  一条硬性前置，历史 GOAL（GOAL-001 等可能没写这节）会被结构性判死（DoD 明确排除该范围）；
 *  ② 也不静默当成「没有范围限制」——那正是本任务要修的形态（缺席与「已声明无限制」同形，硬规则 3b）。
 *  说出缺席是零代价的：判定权仍在判官手里，但「AC 集是否完整」不再有一个看不见的默认答案。 */
export function buildSufficiencyPrompt(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  root: string,
): string {
  const gid = String(goal.id ?? "");
  const title = String(goal.title ?? "");
  const body = String(goal.body ?? "");
  const exitText = exitConditionsText(body);
  const scope = scopeSections(body);
  const scopeLines = scope.length === 0
    ? [
        "## 范围 (scope):",
        "(NOT WRITTEN DOWN in the goal body. The title and the exit conditions above are therefore your ONLY",
        "basis for judging completeness. Do NOT read the absence of a scope section as evidence that the AC set",
        "is complete; if the title and exit conditions do not themselves enumerate the work, answer insufficient.)",
      ]
    : [
        "## 范围 (scope, verbatim headings and bodies from the goal body):",
        ...scope.map((s) => `### ${s.heading}\n${s.text}`),
      ];
  const acLines = inScopeAcs.length === 0
    ? "(none)"
    : inScopeAcs.map((ac) => `- ${String(ac.id ?? "")}: ${String(ac.title ?? "")} | expect=${String(ac.expect ?? "")}`).join("\n");
  return [
    "You are a sufficiency judge in the quay repo. Decide whether the goal's in-scope AC set fully covers its exit conditions.",
    "The exit conditions often do not enumerate how many pieces of work the goal contains (they are written as a",
    "structural self-reference valid for ANY number of ACs). The scope section, when present, is where that",
    "decomposition is actually written down — judge the AC set against it, not against the exit conditions alone.",
    `Repo root: ${root}.`,
    `goal_id=${gid} goal_title=${title}`,
    "## 退出条件 (exit conditions):",
    exitText,
    ...scopeLines,
    "## In-scope ACs:",
    acLines,
    'Reply with EXACTLY one line of JSON and nothing else: {"verdict":"covered"} if every exit condition is covered by the AC set, otherwise {"verdict":"insufficient"}.',
  ].join("\n");
}

/** 充分性判定的输入哈希（确定性缓存 key）：goal.id ‖ **goal.title** ‖ 退出条件文本 ‖ `## 范围` 节文本
 *  ‖ 在域 AC 的 (id,title,expect) 有序列表——即 buildSufficiencyPrompt 的全部【语义】输入（⛔ root 与
 *  固定指令文本是常量，不入 key；换机器/换指令文本会按各自常量独立判，不影响「语义输入是否变化」）。
 *  任一在域 AC 的 expect / goal 标题 / 退出条件 / **范围节** / AC 集合（增删序）变化 ⇒ 哈希变 ⇒ 自动
 *  重判（AC3 的「输入变化必重判」）。
 *
 *  ⛔ 范围节必须进 key（与「AC 集合变化触发重判」同一条纪律）：范围节是判官的输入之一，若它改了而 key
 *  不变，缓存会把**旧范围下的裁决**原样回给新范围——判据空转，且与「判过了」同形（硬规则 3b）。
 *  含标题逐字（`范围（…）` vs `范围与非目标` 是两个不同的节）。
 *
 *  ⛔ title 也进 key：它与范围节同理（都是 prompt 的语义输入），原先漏掉。而本任务的实测证据恰好指出
 *  判官此刻**唯一**的结构性依赖就是标题——标题改了而 key 不变，等于把「标题写得不够详细」时得到的
 *  insufficient 原样回给一个标题已改详细的目标，与「领域知识最新」同形。本条与本任务同源、同一函数、
 *  同一条纪律，故一并修（⛔ 只修被报出来的那一个，是硬规则 5b 记过的形态）。 */
export function sufficiencyCacheKey(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
): string {
  const canonical = JSON.stringify({
    goal: String(goal.id ?? ""),
    title: String(goal.title ?? ""),
    exit: exitConditionsText(String(goal.body ?? "")),
    scope: scopeSections(String(goal.body ?? "")).map((s) => [s.heading, s.text]),
    acs: inScopeAcs.map((ac) => [String(ac.id ?? ""), String(ac.title ?? ""), String(ac.expect ?? "")]),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** 充分性裁决的确定性缓存（模块级）：key = sufficiencyCacheKey，value = 已【确定】的裁决 + 写入时刻。
 *  ⛔ not-evaluated 永不入缓存——缓存只对【已确定】的输入生效（硬规则 3b：缓存不得把「判不出」变成
 *  「合格」）。模块级 ⇒ 常驻 driver 同一进程内跨轮持久（每轮 runGoalRound → semanticSufficiencyVerdict
 *  命中同一份 Map）。
 *
 *  跨重启持久（gap-sufficiency-cache-in-memory-only…）：内存 Map 之外另落盘到 .quay/ 下的载体
 *  （sufficiencyCacheDir 指定目录；生产 runGoalRound 传 path.join(root, ".quay")）。进程启动时按该目录
 *  加载，命中即用——同一输入跨 goal-driver 重启仍给同一裁决（⛔ 仍只缓存 2 次一致才 commit 的确定裁决，
 *  不是把一次抽签 latch 成永久答案）。 */
interface SufficiencyCacheEntry {
  verdict: SufficiencyVerdict; // 只存 covered / insufficient（⛔ not-evaluated 永不入缓存）
  ts: string;                  // 该裁决 commit 入缓存的写入时刻（ISO）
}

const sufficiencyCache = new Map<string, SufficiencyCacheEntry>();

/** 缓存载体 basename（.quay/ 下，同 goal-round.jsonl 族——runtime 载体，gitignored/不 commit）。 */
const SUFFICIENCY_CACHE_BASENAME = "goal-sufficiency-cache.json";

/** 已加载缓存的目录（load 后）。null = 未加载（仅内存态，未指定落盘目录）。进程重启后回 null，
 *  首次判定按传入目录重新加载（跨重启存活的那一半）。 */
let sufficiencyCacheDir: string | null = null;

/** 按目录加载落盘缓存（幂等：同目录只加载一次）。⛔ 读不到/读不懂 ⇒ 空缓存开始（fail-closed：
 *  「读不懂」不得冒充「命中」——重新判，硬规则 3b）。只认已确定裁决（covered/insufficient）的条目，
 *  not-evaluated 条目即使出现也被丢弃（防御性：写侧本就不落 not-evaluated）。 */
function ensureSufficiencyCacheLoaded(dir: string): void {
  if (sufficiencyCacheDir === dir) return;
  sufficiencyCache.clear();
  sufficiencyCacheDir = dir;
  // 载体读写复用业务目标层的通用实现（readCacheMap/writeCacheMap，定义在下方业务目标层一节；
  // 函数声明提升 ⇒ 此处调用合法）。⛔ 不为第二层抄一份同形代码——两份解析器漂移是下一个假命中源。
  const loaded = readCacheMap<SufficiencyCacheEntry>(dir, SUFFICIENCY_CACHE_BASENAME, (v) => {
    const verdict = v.verdict;
    if (verdict !== "covered" && verdict !== "insufficient") return null;
    return { verdict, ts: typeof v.ts === "string" ? v.ts : "" };
  });
  for (const [k, v] of loaded) sufficiencyCache.set(k, v);
}

/** 落盘缓存（整份覆盖写；写失败 ⇒ 内存缓存仍在，跨重启退化到重新判——观测性退化，⛔ 非正确性破坏）。 */
function persistSufficiencyCache(dir: string): void {
  writeCacheMap(dir, SUFFICIENCY_CACHE_BASENAME, sufficiencyCache);
}

/** 清空充分性裁决缓存（测试缝：不同 test 隔离状态；⛔ 生产不调）。同时解绑落盘目录，使下一次按传入
 *  目录重新加载（测试缝模拟「进程重启」：内存 Map 清空 + 从盘上重新 load，跨重启存活那条路径可被
 *  直接测到，无需真的起两个进程）。 */
export function resetSufficiencyCacheForTest(): void {
  sufficiencyCache.clear();
  sufficiencyCacheDir = null;
}

/** 充分性裁决缓存的只读快照（测试断言「入缓存 / 不入缓存」用；⛔ 生产不调）。 */
export function sufficiencyCacheSnapshot(): ReadonlyMap<string, SufficiencyCacheEntry> {
  return sufficiencyCache;
}

/** 单次充分性语义采样（一次 LLM spawn）。⛔ 不可用 / 超时 / 读不懂 ⇒ not-evaluated，绝不回落 covered
 *  （parseSemanticSufficiencyVerdict 的 fail-closed）。从 semanticSufficiencyVerdict 抽出，供「2 次一致
 *  才入缓存」的一致性守卫对同一输入做两次独立采样。
 *
 *  AC3 成因（cause）：把 not-evaluated 拆成可区分的三种成因，⛔ 三者仍是 not-evaluated（不新增「合格」态）：
 *  judge-unavailable（空命令 / launchArgv 失败 / spawn 失败 / 超时 / 非零退出）与 judge-unparseable
 *  （exit 0 但输出不可解析）在此处按「判定器跑没跑通」区分，samples-disagree 由上层 2 次取样不一致产出。 */
async function sampleSemanticSufficiency(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  root: string,
  opts: { sufficiencyCmd?: string[] | null; sufficiencyTimeoutMs?: number },
): Promise<{ verdict: SufficiencyVerdict; cause: SufficiencyNotEvaluatedCause | null }> {
  const prompt = buildSufficiencyPrompt(goal, inScopeAcs, root);
  let argv: string[];
  try {
    if (opts.sufficiencyCmd != null) {
      if (opts.sufficiencyCmd.length === 0) return { verdict: "not-evaluated", cause: "judge-unavailable" };
      argv = [...opts.sufficiencyCmd, prompt];
    } else {
      argv = launchArgv("fix-worker", prompt, root);
    }
  } catch {
    // launchArgv 抛错（profiles.yml 缺失/非法）⇒ 判不出，⛔ 不回落 covered。
    return { verdict: "not-evaluated", cause: "judge-unavailable" };
  }
  const r = await runAsync(argv, { timeoutMs: opts.sufficiencyTimeoutMs ?? SUFFICIENCY_TIMEOUT_MS });
  if (r.error) return { verdict: "not-evaluated", cause: "judge-unavailable" };
  // 非零退出 = 判定器进程本身失败（未跑通）⇒ 不可用，⛔ 不是「输出不可解析」。
  if (r.status !== 0) return { verdict: "not-evaluated", cause: "judge-unavailable" };
  const parsed = parseSemanticSufficiencyVerdict(r.stdout, r.status);
  if (parsed === "not-evaluated") return { verdict: "not-evaluated", cause: "judge-unparseable" };
  return { verdict: parsed, cause: null };
}

/** semanticSufficiencyVerdict / Detail 的选项。 */
export interface SufficiencyVerdictOpts {
  sufficiencyCmd?: string[] | null;
  sufficiencyTimeoutMs?: number;
  /** 缓存落盘目录（.quay 类）。null/undefined ⇒ 只内存缓存（⛔ 不落盘——单测直接调本函数默认此态，
   *  不污染 repo .quay/）。生产 runGoalRound 传 path.join(root, ".quay") ⇒ 跨重启存活（AC2）。 */
  sufficiencyCacheDir?: string | null;
}

/** 充分性语义判定（AC-222 语义半 + 确定性缓存 + 成因拆分）：机械可证部分判不出（有退出条件 + 有在域
 *  AC）时，判「这组 AC 是否覆盖退出条件」⇒ covered / insufficient。⛔ 硬约束：LLM 不可用 / 超时 /
 *  读不懂 ⇒ not-evaluated，绝不允许回落成 covered（parseSemanticSufficiencyVerdict 的 fail-closed）。
 *
 *  确定性（跨轮/跨重启）：同一输入（sufficiencyCacheKey 相同）给同一裁决——
 *  ① 命中缓存 ⇒ 直接返回缓存值（⛔ 不重问 LLM）；sufficiencyCacheDir 指定时缓存落盘，进程重启后
 *     按同目录重新加载 ⇒ 跨重启仍命中（AC2）；
 *  ② 缓存未命中 ⇒ 首次判定做 2 次独立采样，2 次一致才入缓存并返回（防把一次抽签 latch 成永久答案）；
 *     2 次不一致 ⇒ 记 not-evaluated（cause=samples-disagree）、不入缓存，下一轮再试（⛔ 不取多数票）；
 *  ③ 缓存未命中 ∧ 采样判不出 ⇒ not-evaluated（cause=judge-unavailable / judge-unparseable），⛔ 不把
 *     「判不出」变「合格」，也不沿用别的输入的缓存值——缓存 key 按输入隔离。
 *  返回 SufficiencyVerdictDetail：verdict 三态 + not-evaluated 的成因（cause 只在 not-evaluated 时非 null，
 *  ⛔ 成因不改变判定语义——三种成因都仍是 not-evaluated，goalFlipDecision 只看 verdict）。
 *  sufficiencyCmd = 测试缝（同 readyPoolCmd 的数组形态：覆盖命令前缀，prompt 作末参数追加）；
 *  缺省 = launchArgv("fix-worker") 真 LLM。 */
export async function semanticSufficiencyVerdictDetail(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  root: string,
  opts: SufficiencyVerdictOpts = {},
): Promise<SufficiencyVerdictDetail> {
  const key = sufficiencyCacheKey(goal, inScopeAcs);
  if (opts.sufficiencyCacheDir) ensureSufficiencyCacheLoaded(opts.sufficiencyCacheDir);
  const cached = sufficiencyCache.get(key);
  if (cached !== undefined) return { verdict: cached.verdict, cause: null };

  // 缓存未命中 ⇒ 首次判定：2 次独立采样，2 次一致才入缓存。
  const s1 = await sampleSemanticSufficiency(goal, inScopeAcs, root, opts);
  if (s1.verdict === "not-evaluated") return { verdict: "not-evaluated", cause: s1.cause };
  const s2 = await sampleSemanticSufficiency(goal, inScopeAcs, root, opts);
  if (s2.verdict === "not-evaluated") return { verdict: "not-evaluated", cause: s2.cause };
  if (s1.verdict === s2.verdict) {
    const entry: SufficiencyCacheEntry = { verdict: s1.verdict, ts: new Date().toISOString() };
    sufficiencyCache.set(key, entry);
    if (opts.sufficiencyCacheDir) persistSufficiencyCache(opts.sufficiencyCacheDir);
    return { verdict: s1.verdict, cause: null };
  }
  // 2 次不一致 ⇒ 判不出、不入缓存，下一轮再试（⛔ 不取多数票）。
  return { verdict: "not-evaluated", cause: "samples-disagree" };
}

/** 充分性语义判定的【仅裁决】视图（向后兼容既有调用/单测——只返回 SufficiencyVerdict，成因丢弃）。
 *  需要成因的路径（runGoalRound 写轮记录）用 semanticSufficiencyVerdictDetail。 */
export async function semanticSufficiencyVerdict(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  root: string,
  opts: SufficiencyVerdictOpts = {},
): Promise<SufficiencyVerdict> {
  return (await semanticSufficiencyVerdictDetail(goal, inScopeAcs, root, opts)).verdict;
}

// ── 业务目标层（第二层提问：退出条件 ⊨ 业务目标）────────────────────────────────────────────
//
// 缺陷（2026-09-12 实测，本任务立案依据）：上一节判的是 **`AC ⊇ 退出条件`**——GOAL-016 判 `covered`
// 是对的（四条 AC 逐条覆盖了正文写下的退出条件）。但同日人工审计给出**相反结论**：该 AC 集对其
// **业务目标**（quay 能否自主、可重复地驱动第三方项目开发）不充分——样本量 = 1、从未验证失败拦截、
// 没有任何 AC 约束人介入次数。⇒ ⛔ 不是判错，是**没有任何机制在问上一层**。
//
// 本节的第二层只回答一个问题：**「退出条件本身 ⊨ 业务目标吗」**——注意这不是语义换皮：退出条件是
// **手段**（「四条 AC 全绿」），业务目标是**目的**（「这个能力真的成立吗」）。GOAL-016 的实例里，
// 四条 AC 全绿**完全成立**而目的**不成立**——两层必须能给出**相反**的结论，故⛔ **绝不合并成一个判决**。
//
// 症状二（同一任务）：第一层只吐 `covered`/`insufficient` 一个词，而**语义判断天然产出「能解释的
// 说法」**（硬规则推论四：能解释 ≠ 被检验）⇒ 判决不可机械复核。⇒ 本层对 `unsubstantiated` 强制要求
// 一条**指认**——「本 GOAL 已达成 AC 的**全部**证据记录，其 `<field>` 均为 `<value>`」——并**在产出侧
// 机械复核**它（字段白名单 / 每条记录该字段非空 / 全部取同一值 / 值逐字相符）。指认缺失或不成立
// ⇒ `not-evaluated`（cause=assertion-missing / assertion-unverifiable），⛔ 绝不默认 `covered`。
//
// ⛔ 输入里必须有**证据来源**（已达成 AC 的载体记录，`host`/`project_root`/`task_id`）：没有它，
// 判定器**结构上看不见**「证据同质」——而这正是 GOAL-016 的例子被漏掉的那个维度（AC-234 的判据
// 之所以后来被发现「绿不覆盖真实形态」，靠的就是「语义提出可疑处 → 机械验证模式匹配」；
// 若当初的判决带这种指认，它本可以早被发现）。

/** 业务目标层三态词表。⛔ 与 SufficiencyVerdict **取值不同形**：两层命题不同，共用词表会让两层判决
 *  在轮记录里同形（硬规则 3b 同族：可区分的东西不得写成同一取值）。 */
export type ObjectiveVerdict = "substantiated" | "unsubstantiated" | "not-evaluated";

/** 业务目标层的 not-evaluated 成因（⛔ 六种成因都仍是 not-evaluated，只是【可区分】）：
 *  no-evidence-records    该 GOAL 名下已达成 AC 的载体记录 = 0 ⇒ 结构上看不见业务目标层，判决无从谈起；
 *  judge-unavailable      判定器不可用（空命令 / launchArgv 失败 / spawn 失败 / 超时 / 非零退出）；
 *  judge-unparseable      判定器跑通（exit 0）但输出不可解析成明确 substantiated/unsubstantiated；
 *  samples-disagree       两次取样不一致（一致性守卫正确工作）；
 *  assertion-missing      判 `unsubstantiated` 却**没给指认** ⇒ 硬规则 3b：不可复核的判决不得冒充结论；
 *  assertion-unverifiable 给了指认，但**机械复核不成立**（字段不在白名单 / 某条记录该字段为空 /
 *                         取值不唯一 / 与所指认的值逐字不符）。 */
export type ObjectiveNotEvaluatedCause =
  | "no-evidence-records"
  | "judge-unavailable"
  | "judge-unparseable"
  | "samples-disagree"
  | "assertion-missing"
  | "assertion-unverifiable";

/** 指认可指认的字段白名单（**封闭集**）：只认载体记录上这三个可机械比对的标量字段。⛔ 不接受自由
 *  文本字段名——一个指认若不能落到封闭字段集上，「一条命令复核」就无从谈起（可复核性正是本层的产物）。 */
export const OBJECTIVE_ASSERTION_FIELDS = ["project_root", "host", "task_id"] as const;
export type ObjectiveAssertionField = (typeof OBJECTIVE_ASSERTION_FIELDS)[number];

/** 一条**可机械复核**的指认：断言「本 GOAL 已达成 AC 的**全部**证据记录，其 `<field>` 均为 `<value>`」。
 *  `matched`/`total` 由产出侧机械算出（⛔ 判定器不提供，故不可被编造）；`command` 是复核它的**一条命令**。 */
export interface ObjectiveAssertion {
  kind: "single-value-field";
  field: ObjectiveAssertionField;
  value: string;
  /** 被考察的 AC id（载体里 `ac` 字段的原始形态，如 `GOAL-016-AC-247`），已排序。 */
  acs: string[];
  /** 指认的证据来源（**repo-root-relative** 路径，如 `.quay/productization-verification.jsonl`），
   *  已排序——⛔ 不是 basename：`command` 要在仓库根直接跑，故必须带 `.quay/` 前缀。 */
  carriers: string[];
  matched: number;
  total: number;
  /** 复核此指认的一条 shell 命令（在仓库根执行；打印 `matched=<n> total=<n>`，全中则 exit 0）。 */
  command: string;
}

/** 一条证据记录（载体 jsonl 行）的规范化视图。缺字段 → 空串（⛔ 与「该字段为 null」不同形，
 *  空串在复核里必然不匹配任何非空 value ⇒ fail-closed）。 */
export interface ObjectiveEvidenceRecord {
  ac: string;
  host: string;
  project_root: string;
  task_id: string;
  carrier: string;
  line: number;
}

/** 证据概况（**机械可算**，进 prompt 也进轮记录）：判定器与审计者都靠它看「证据是否同质」。 */
export interface ObjectiveEvidenceProfile {
  records: number;
  acs: string[];
  distinctProjectRoots: string[];
  distinctHosts: string[];
  distinctTasks: string[];
}

/** 业务目标层判决明细。`assertion` 只在 `unsubstantiated` 时非 null（substantiated 无需指认；
 *  not-evaluated 的指认不成立故不携带——⛔ 带一条未复核通过的指认会让它与「复核通过」同形）。 */
export interface ObjectiveVerdictDetail {
  verdict: ObjectiveVerdict;
  cause: ObjectiveNotEvaluatedCause | null;
  assertion: ObjectiveAssertion | null;
  /** 判定器实际看到的证据概况；零记录时仍非 null（records=0）——「查过且零条」与「没查」不同形。 */
  profile: ObjectiveEvidenceProfile;
}

/** 证据载体所在目录（相对仓库根）。 */
export const OBJECTIVE_EVIDENCE_DIR_REL = ".quay";

/** 证据载体缺省清单（`OBJECTIVE_EVIDENCE_DIR_REL` 下的 basename）。⛔ **有界**：⛔ 不扫 `.quay/*.jsonl`
 *  （该目录下有 18MB 的 gate-events 与 57MB 的 meta-driver-round，逐轮全扫会把 driver 拖死）。 */
export const OBJECTIVE_EVIDENCE_CARRIERS: readonly string[] = ["productization-verification.jsonl"];

/** AC id 归一：剥掉 `GOAL-NNN-` 前缀，使 `GOAL-016-AC-247` 与 `AC-247` 同形可比
 *  （载体记的是前者，`goals/` 里的 id 是后者——两处形态不同是本仓的既成事实）。 */
function normalizeAcId(id: string): string {
  return id.replace(/^GOAL-\d+-/, "");
}

/** 收集本 GOAL 已达成 AC 的证据记录（⛔ 只读、⛔ 不 spawn、⛔ 不改任何状态）。读不到载体/读不懂某行
 *  ⇒ 跳过该行（fail-soft：**读不到**与**读到零条**在本层的处置相同——都是 `no-evidence-records`，
 *  因为业务目标层需要的「证据」在两种情形下同样不可见；这与硬规则 3b 不冲突：本层不产出「合格」态）。 */
export function collectObjectiveEvidence(
  root: string,
  acIds: string[],
  carriers: readonly string[] = OBJECTIVE_EVIDENCE_CARRIERS,
  carrierDirRel: string = OBJECTIVE_EVIDENCE_DIR_REL,
): ObjectiveEvidenceRecord[] {
  const want = new Set(acIds.map(normalizeAcId));
  const out: ObjectiveEvidenceRecord[] = [];
  for (const name of carriers) {
    // 记录的 carrier 是 **repo-root-relative** 路径（`root` 之下的载体目录 + basename）——`command`
    // 要在仓库根直接跑，⛔ 不是裸 basename（实测：裸 basename 在仓库根必然 FileNotFoundError）。
    const rel = path.posix.join(carrierDirRel, name);
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(root, carrierDirRel, name), "utf8");
    } catch {
      continue; // 载体缺失 ⇒ 本载体零记录（其余载体照读）
    }
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line === "") continue;
      let r: Record<string, unknown>;
      try {
        r = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (r === null || typeof r !== "object") continue;
      const ac = String(r.ac ?? "");
      if (!want.has(normalizeAcId(ac))) continue;
      out.push({
        ac,
        host: String(r.host ?? ""),
        project_root: String(r.project_root ?? ""),
        task_id: String(r.task_id ?? ""),
        carrier: rel,
        line: i + 1,
      });
    }
  }
  return out;
}

/** 证据概况（纯函数）。distinct* 均排序、去重，⛔ 不含空串（空值不是「一个取值」，它是「该字段没写」；
 *  混进来会让「唯一取值」的判读被一条无值记录污染）。 */
export function objectiveEvidenceProfile(evidence: ObjectiveEvidenceRecord[]): ObjectiveEvidenceProfile {
  const uniq = (xs: string[]): string[] => [...new Set(xs.filter((s) => s !== ""))].sort();
  return {
    records: evidence.length,
    acs: uniq(evidence.map((e) => e.ac)),
    distinctProjectRoots: uniq(evidence.map((e) => e.project_root)),
    distinctHosts: uniq(evidence.map((e) => e.host)),
    distinctTasks: uniq(evidence.map((e) => e.task_id)),
  };
}

/** 机械复核一条指认（纯函数，⛔ 不写盘、⛔ 不 spawn）：字段在白名单内，且**每一条**被考察记录该字段
 *  非空、逐字等于所指认的值。返回 matched/total——`ok` 当且仅当 `total>0 ∧ matched===total`
 *  （零记录不算通过：空集上的全称命题恒真，那是硬规则 4 的「结构上不可能取假的量」）。 */
export function verifyObjectiveAssertion(
  field: string,
  value: string,
  evidence: ObjectiveEvidenceRecord[],
): { ok: boolean; matched: number; total: number; reason: string } {
  const total = evidence.length;
  if (!(OBJECTIVE_ASSERTION_FIELDS as readonly string[]).includes(field)) {
    return { ok: false, matched: 0, total, reason: `field-not-in-vocabulary:${field}` };
  }
  if (value === "") return { ok: false, matched: 0, total, reason: "empty-value" };
  const f = field as ObjectiveAssertionField;
  const matched = evidence.filter((e) => e[f] === value).length;
  if (total === 0) return { ok: false, matched, total, reason: "no-evidence-records" };
  if (matched !== total) return { ok: false, matched, total, reason: `partial-match:${matched}/${total}` };
  return { ok: true, matched, total, reason: "all-records-match" };
}

/** shell 单引号转义（`'` ⇒ `'\''`）。 */
function shSingleQuote(s: string): string {
  return `'${s.split("'").join(`'\\''`)}'`;
}

/** 指认的一条复核命令（纯字符串构造）：在仓库根执行，读**同一批载体**里**同一批 AC** 的记录，
 *  打印 `matched=<n> total=<n>`，全中 exit 0、否则 exit 1。⛔ 这份命令与 `verifyObjectiveAssertion`
 *  是同一个谓词的两种执行体（一个跑在 driver 进程内、一个可被人/别的会话独立复跑）——
 *  「判决不可复核」这个症状的**产物**就是它。 */
export function objectiveAssertionCommand(
  acs: string[],
  field: string,
  value: string,
  carriers: readonly string[] = OBJECTIVE_EVIDENCE_CARRIERS,
): string {
  const acsJson = JSON.stringify([...new Set(acs.map(normalizeAcId))].sort());
  const carriersJson = JSON.stringify([...carriers].sort());
  const py =
    `import json,re;` +
    `acs=set(${acsJson});carriers=${carriersJson};` +
    `norm=lambda s: re.sub(r'^GOAL-\\d+-','',s);` +
    `rs=[json.loads(l) for c in carriers for l in open(c) if l.strip()];` +
    `rs=[r for r in rs if norm(str(r.get("ac") or "")) in acs];` +
    `m=[r for r in rs if str(r.get(${JSON.stringify(field)}) or "")==${JSON.stringify(value)}];` +
    `print("matched=%d total=%d" % (len(m),len(rs)));` +
    `raise SystemExit(0 if len(rs)>0 and len(m)==len(rs) else 1)`;
  return `python3 -c ${shSingleQuote(py)}`;
}

/** 业务目标的正文文本：body 的 `## 业务目标` 节；无该节 ⇒ ""（⛔ 不拿整篇 body 顶替——那是把「没写明」
 *  伪装成「写明了」，硬规则 6）。无该节时 prompt 明确告知判定器「未显式写下，从标题与退出条件推断」，
 *  使「目标未写明」本身成为一个可被判定器看见的事实，而不是一段空白。
 *  标题识别走 `headingCarriesSegment`（与退出条件同一个谓词）：`## 业务目标（…）` 是写下了，不是没写。 */
function businessObjectiveText(body: string): string {
  const all = splitSections(body).filter((s) => headingCarriesSegment(s.heading, "业务目标"));
  return all.length > 0 ? all[0].text : "";
}

/** 业务目标层的 prompt：把**两层命题分别**摆明（第一层：AC 覆盖退出条件；第二层：退出条件在**实际
 *  取得的证据**下是否 ⊨ 业务目标），并把证据概况与逐条证据**结构化**喂进去（⛔ 散文指令）。
 *  输出契约（解析靠 parseObjectiveJudge）：只输出一行 JSON；判 unsubstantiated **必须**带
 *  `field`/`value` 指认（值取自下面 `distinct_*` 列表——⛔ 不是让判定器去编一个值）。 */
export function buildObjectivePrompt(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  evidence: ObjectiveEvidenceRecord[],
  root: string,
): string {
  const gid = String(goal.id ?? "");
  const title = String(goal.title ?? "");
  const body = String(goal.body ?? "");
  const objective = businessObjectiveText(body);
  const exitText = exitConditionsText(body);
  const profile = objectiveEvidenceProfile(evidence);
  const acLines = inScopeAcs.length === 0
    ? "(none)"
    : inScopeAcs
        .map((ac) => `- ${String(ac.id ?? "")}: ${String(ac.title ?? "")} | expect=${String(ac.expect ?? "")}`)
        .join("\n");
  const evLines = evidence.length === 0
    ? "(none)"
    : evidence
        .map((e) => `- ${e.ac} host=${e.host} project_root=${e.project_root} task_id=${e.task_id}`)
        .join("\n");
  return [
    "You are a goal-objective judge in the quay repo. A separate judge already answers a DIFFERENT question:",
    "  (layer 1) does the in-scope AC set cover the goal's exit conditions?  <-- NOT your question.",
    "Your question is (layer 2): do the exit conditions themselves substantiate the goal's BUSINESS OBJECTIVE —",
    "the real-world outcome the goal exists to bring about? Exit conditions are a MEANS; the objective is the END.",
    "A goal whose exit conditions are fully met can still fail to substantiate its objective (e.g. the evidence",
    "shows a single instance where the objective claims a capability; or a failure path the objective depends on",
    "was never exercised). Judge ONLY this layer; the two layers may and should disagree.",
    `Repo root: ${root}.`,
    `goal_id=${gid}`,
    `goal_title=${title}`,
    "## 业务目标 (business objective, verbatim from the goal body):",
    objective === "" ? "(NOT WRITTEN DOWN in the goal body — infer it from the title and exit conditions below, and treat the absence itself as a weakness of substantiation.)" : objective,
    "## 退出条件 (exit conditions):",
    exitText,
    "## In-scope ACs:",
    acLines,
    "## Evidence actually collected for the achieved ACs (normalized carrier records):",
    evLines,
    "## Evidence profile (mechanically computed):",
    `records=${profile.records} distinct_project_roots=${JSON.stringify(profile.distinctProjectRoots)} ` +
      `distinct_hosts=${JSON.stringify(profile.distinctHosts)} distinct_tasks=${JSON.stringify(profile.distinctTasks)}`,
    "## Output contract (EXACTLY one line of JSON, nothing else):",
    '{"verdict":"substantiated"} — the exit conditions, on this evidence, establish the business objective.',
    '{"verdict":"unsubstantiated","field":"<f>","value":"<v>"} — they do not, AND you can point at a',
    `mechanically checkable reason: every evidence record above has field <f> equal to <v>. <f> must be one of ${JSON.stringify([...OBJECTIVE_ASSERTION_FIELDS])}; <v> must be copied VERBATIM from the distinct values listed above (a value you invent will fail mechanical re-verification and your verdict will be discarded).`,
    "If you cannot express such a checkable reason, still answer unsubstantiated WITHOUT the field/value keys —",
    "the result will be recorded as not-evaluated rather than as a substantiated/unsupported claim.",
  ].join("\n");
}

/** 判定器的解析结果：verdict + （仅 unsubstantiated 时可能有的）指认字段/值。⛔ 判定器**不提供**
 *  matched/total——那两个数由产出侧机械算出，故判定器编不出来。 */
export interface ObjectiveJudgeParse {
  verdict: ObjectiveVerdict;
  field: string | null;
  value: string | null;
}

/** 业务目标层 stdout → 三态词表（fail-closed 核心，同 parseSemanticSufficiencyVerdict 的手法）：
 *  只有【明确、可解析】的 `substantiated`/`unsubstantiated` 才返回；其余一切（非零退出、空输出、
 *  读不懂、JSON 解析失败）⇒ not-evaluated。⛔ 绝不把「读不懂」回落成 substantiated。 */
export function parseObjectiveJudge(stdout: string | null, exitCode: number | null): ObjectiveJudgeParse {
  if (exitCode !== 0) return { verdict: "not-evaluated", field: null, value: null };
  const text = (stdout ?? "").trim();
  if (text === "substantiated" || text === "unsubstantiated") {
    return { verdict: text, field: null, value: null };
  }
  const candidates = [text, ...text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).reverse()];
  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand) as Record<string, unknown> | null;
      if (obj === null || typeof obj !== "object") continue;
      if (obj.verdict !== "substantiated" && obj.verdict !== "unsubstantiated") continue;
      const field = typeof obj.field === "string" ? obj.field : null;
      const value = typeof obj.value === "string" ? obj.value : null;
      return { verdict: obj.verdict as ObjectiveVerdict, field, value };
    } catch {
      /* 非 JSON 行，继续向上找 */
    }
  }
  return { verdict: "not-evaluated", field: null, value: null };
}

/** 业务目标层的输入哈希（确定性缓存 key）：goal.id ‖ 退出条件 ‖ 在域 AC ‖ **证据概况 + 每条证据记录的
 *  规范键**。⛔ 证据进 key 是本层的要害（AC4）：载体记录一变（多一条来自新 project_root 的记录、
 *  或某条记录的 host 变了），key 必变 ⇒ 自动重判，⛔ 不会拿旧证据下的裁决继续用。 */
export function objectiveCacheKey(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  evidence: ObjectiveEvidenceRecord[],
): string {
  const canonical = JSON.stringify({
    goal: String(goal.id ?? ""),
    exit: exitConditionsText(String(goal.body ?? "")),
    objective: businessObjectiveText(String(goal.body ?? "")),
    acs: inScopeAcs.map((ac) => [String(ac.id ?? ""), String(ac.title ?? ""), String(ac.expect ?? "")]),
    evidence: evidence.map((e) => [e.carrier, e.line, e.ac, e.host, e.project_root, e.task_id]),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** 业务目标层裁决的缓存条目。⛔ 与第一层一样只存**确定**裁决（substantiated / unsubstantiated），
 *  not-evaluated 永不入缓存（硬规则 3b：缓存不得把「判不出」变成「合格」）。指认随裁决一并入缓存
 *  ——它是裁决的一部分（「判决 + 指认」才是本层的输出形态），丢了指认会让缓存命中退化成「无指认的
 *  unsubstantiated」，那正是本层禁止的形态。 */
interface ObjectiveCacheEntry {
  verdict: ObjectiveVerdict;
  assertion: ObjectiveAssertion | null;
  ts: string;
}

const objectiveCache = new Map<string, ObjectiveCacheEntry>();
const OBJECTIVE_CACHE_BASENAME = "goal-objective-cache.json";
let objectiveCacheDir: string | null = null;

/** 缓存载体的通用读（JSON：`{version, entries:{k:{...}}}`）。`keep` 把一条原始条目映射成内部形态；
 *  返回 null ⇒ 丢弃该条（⛔ 读不懂的单条不得冒充命中）。整份读不到/解析失败 ⇒ 空 Map（fail-closed）。 */
function readCacheMap<T>(dir: string, basename: string, keep: (v: Record<string, unknown>) => T | null): Map<string, T> {
  const out = new Map<string, T>();
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(dir, basename), "utf8");
  } catch {
    return out;
  }
  try {
    const parsed = JSON.parse(raw) as { entries?: unknown } | null;
    const entries = parsed && typeof parsed === "object" ? parsed.entries : null;
    if (entries && typeof entries === "object") {
      for (const [k, v] of Object.entries(entries as Record<string, unknown>)) {
        if (v && typeof v === "object") {
          const kept = keep(v as Record<string, unknown>);
          if (kept !== null) out.set(k, kept);
        }
      }
    }
  } catch {
    /* 读不懂 ⇒ 空缓存开始（重新判，⛔ 不冒充命中） */
  }
  return out;
}

/** 缓存载体的通用写（整份覆盖；写失败 ⇒ 静默退化到进程内持久，观测性退化而非正确性破坏）。 */
function writeCacheMap<T>(dir: string, basename: string, entries: Map<string, T>): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const obj: Record<string, T> = {};
    for (const [k, v] of entries) obj[k] = v;
    fs.writeFileSync(path.join(dir, basename), JSON.stringify({ version: 1, entries: obj }, null, 2) + "\n");
  } catch {
    /* 写失败 ⇒ 不抛 */
  }
}

function ensureObjectiveCacheLoaded(dir: string): void {
  if (objectiveCacheDir === dir) return;
  objectiveCache.clear();
  objectiveCacheDir = dir;
  const loaded = readCacheMap<ObjectiveCacheEntry>(dir, OBJECTIVE_CACHE_BASENAME, (v) => {
    const verdict = v.verdict;
    if (verdict !== "substantiated" && verdict !== "unsubstantiated") return null;
    const a = v.assertion;
    const assertion =
      a && typeof a === "object" && typeof (a as ObjectiveAssertion).field === "string" &&
      typeof (a as ObjectiveAssertion).value === "string"
        ? (a as ObjectiveAssertion)
        : null;
    return { verdict, assertion, ts: typeof v.ts === "string" ? v.ts : "" };
  });
  for (const [k, v] of loaded) objectiveCache.set(k, v);
}

/** 清空业务目标层缓存（测试缝：模拟进程重启 / 隔离不同 test 的状态；⛔ 生产不调）。 */
export function resetObjectiveCacheForTest(): void {
  objectiveCache.clear();
  objectiveCacheDir = null;
}

/** 业务目标层缓存的只读快照（测试断言「入缓存 / 不入缓存」用；⛔ 生产不调）。 */
export function objectiveCacheSnapshot(): ReadonlyMap<string, ObjectiveCacheEntry> {
  return objectiveCache;
}

/** 业务目标层的选项。 */
export interface ObjectiveVerdictOpts {
  /** 覆盖判定器命令前缀（测试缝；prompt 作末参数追加）。null/undefined ⇒ launchArgv("fix-worker") 真 LLM；
   *  空数组 ⇒ not-evaluated（不可用）。 */
  objectiveCmd?: string[] | null;
  /** 覆盖 spawn 超时（缺省 = SUFFICIENCY_TIMEOUT_MS）。 */
  objectiveTimeoutMs?: number;
  /** 缓存落盘目录（.quay 类）；null/undefined ⇒ 只内存缓存（测试默认，不污染 repo .quay/）。 */
  objectiveCacheDir?: string | null;
  /** 证据载体清单覆盖（缺省 OBJECTIVE_EVIDENCE_CARRIERS）。 */
  evidenceCarriers?: readonly string[];
}

/** 单次业务目标层采样（一次 LLM spawn）。⛔ 不可用 / 超时 / 读不懂 ⇒ not-evaluated，绝不回落
 *  substantiated（parseObjectiveJudge 的 fail-closed）。同 sampleSemanticSufficiency 的形状。 */
async function sampleObjectiveJudge(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  evidence: ObjectiveEvidenceRecord[],
  root: string,
  opts: ObjectiveVerdictOpts,
): Promise<{ parsed: ObjectiveJudgeParse; cause: ObjectiveNotEvaluatedCause | null }> {
  const prompt = buildObjectivePrompt(goal, inScopeAcs, evidence, root);
  let argv: string[];
  try {
    if (opts.objectiveCmd != null) {
      if (opts.objectiveCmd.length === 0) {
        return { parsed: { verdict: "not-evaluated", field: null, value: null }, cause: "judge-unavailable" };
      }
      argv = [...opts.objectiveCmd, prompt];
    } else {
      argv = launchArgv("fix-worker", prompt, root);
    }
  } catch {
    return { parsed: { verdict: "not-evaluated", field: null, value: null }, cause: "judge-unavailable" };
  }
  const r = await runAsync(argv, { timeoutMs: opts.objectiveTimeoutMs ?? SUFFICIENCY_TIMEOUT_MS });
  if (r.error) return { parsed: { verdict: "not-evaluated", field: null, value: null }, cause: "judge-unavailable" };
  if (r.status !== 0) return { parsed: { verdict: "not-evaluated", field: null, value: null }, cause: "judge-unavailable" };
  const parsed = parseObjectiveJudge(r.stdout, r.status);
  if (parsed.verdict === "not-evaluated") {
    return { parsed, cause: "judge-unparseable" };
  }
  return { parsed, cause: null };
}

/** 把一次判定器的输出落成**可复核的**判决（纯函数，⛔ 不 spawn、⛔ 不写盘）——本层「输出不可复核」
 *  这个症状的修法落点，四条分支**互不同形**：
 *    substantiated                ⇒ 接受（无需指认：拿不出指认的是「不充分」这一侧）。
 *    unsubstantiated + 指认       ⇒ **机械复核**；复核过 ⇒ 接受并带上 matched/total/command；
 *                                    复核不过 ⇒ not-evaluated(cause=assertion-unverifiable)。
 *    unsubstantiated 无指认       ⇒ not-evaluated(cause=assertion-missing)（AC3 负控制：⛔ 不默认 covered）。
 *    not-evaluated                ⇒ 原样透传（cause 由调用侧给）。 */
export function adjudicateObjectiveJudgment(
  parsed: ObjectiveJudgeParse,
  evidence: ObjectiveEvidenceRecord[],
): ObjectiveVerdictDetail {
  const profile = objectiveEvidenceProfile(evidence);
  if (parsed.verdict === "not-evaluated") {
    return { verdict: "not-evaluated", cause: "judge-unparseable", assertion: null, profile };
  }
  if (parsed.verdict === "substantiated") {
    return { verdict: "substantiated", cause: null, assertion: null, profile };
  }
  // unsubstantiated：指认缺失 ⇒ 不可复核的判决不得冒充结论。
  if (parsed.field === null || parsed.value === null) {
    return { verdict: "not-evaluated", cause: "assertion-missing", assertion: null, profile };
  }
  const check = verifyObjectiveAssertion(parsed.field, parsed.value, evidence);
  if (!check.ok) {
    return { verdict: "not-evaluated", cause: "assertion-unverifiable", assertion: null, profile };
  }
  const acs = [...new Set(evidence.map((e) => e.ac))].sort();
  const carriers = [...new Set(evidence.map((e) => e.carrier))].sort();
  return {
    verdict: "unsubstantiated",
    cause: null,
    assertion: {
      kind: "single-value-field",
      field: parsed.field as ObjectiveAssertionField,
      value: parsed.value,
      acs,
      carriers,
      matched: check.matched,
      total: check.total,
      command: objectiveAssertionCommand(acs, parsed.field, parsed.value, carriers),
    },
    profile,
  };
}

/** 业务目标层判定（第二层提问 + 指认 + 机械复核 + 确定性缓存 + 成因拆分）。
 *
 *  输入：goal（标题/正文）、在域 AC、**证据记录**（已达成 AC 的载体记录，⛔ 缺了它判定器结构上看不见
 *  「证据同质」）、以及 .quay 目录与 root。
 *
 *  确定性（同第一层的三条纪律）：
 *  ① 命中缓存 ⇒ 直接返回（判决 + 指认一并返回，⛔ 不重问 LLM）；objectiveCacheDir 指定时落盘跨重启；
 *  ② 未命中 ⇒ 2 次独立采样，2 次一致才入缓存；不一致 ⇒ not-evaluated(cause=samples-disagree)、
 *     不入缓存、下轮再试（⛔ 不取多数票）；
 *  ③ 零证据记录 ⇒ not-evaluated(cause=no-evidence-records)，⛔ 不问 LLM 也不入缓存（无可判之据）。
 */
export async function objectiveSufficiencyVerdictDetail(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  evidence: ObjectiveEvidenceRecord[],
  root: string,
  opts: ObjectiveVerdictOpts = {},
): Promise<ObjectiveVerdictDetail> {
  const key = objectiveCacheKey(goal, inScopeAcs, evidence);
  if (opts.objectiveCacheDir) ensureObjectiveCacheLoaded(opts.objectiveCacheDir);
  const cached = objectiveCache.get(key);
  if (cached !== undefined) {
    return { verdict: cached.verdict, cause: null, assertion: cached.assertion, profile: objectiveEvidenceProfile(evidence) };
  }
  if (evidence.length === 0) {
    return { verdict: "not-evaluated", cause: "no-evidence-records", assertion: null, profile: objectiveEvidenceProfile(evidence) };
  }
  const s1 = await sampleObjectiveJudge(goal, inScopeAcs, evidence, root, opts);
  if (s1.cause !== null) {
    return { verdict: "not-evaluated", cause: s1.cause, assertion: null, profile: objectiveEvidenceProfile(evidence) };
  }
  const s2 = await sampleObjectiveJudge(goal, inScopeAcs, evidence, root, opts);
  if (s2.cause !== null) {
    return { verdict: "not-evaluated", cause: s2.cause, assertion: null, profile: objectiveEvidenceProfile(evidence) };
  }
  const sameJudgment =
    s1.parsed.verdict === s2.parsed.verdict && s1.parsed.field === s2.parsed.field && s1.parsed.value === s2.parsed.value;
  if (!sameJudgment) {
    return { verdict: "not-evaluated", cause: "samples-disagree", assertion: null, profile: objectiveEvidenceProfile(evidence) };
  }
  const detail = adjudicateObjectiveJudgment(s1.parsed, evidence);
  if (detail.verdict === "not-evaluated") return detail; // 指认缺失/不成立 ⇒ 不入缓存（下轮再判）
  objectiveCache.set(key, { verdict: detail.verdict, assertion: detail.assertion, ts: new Date().toISOString() });
  if (opts.objectiveCacheDir) writeCacheMap(opts.objectiveCacheDir, OBJECTIVE_CACHE_BASENAME, objectiveCache);
  return detail;
}

/** 业务目标层的【仅裁决】视图（需要指认/成因/概况的路径用 objectiveSufficiencyVerdictDetail）。 */
export async function objectiveSufficiencyVerdict(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  evidence: ObjectiveEvidenceRecord[],
  root: string,
  opts: ObjectiveVerdictOpts = {},
): Promise<ObjectiveVerdict> {
  return (await objectiveSufficiencyVerdictDetail(goal, inScopeAcs, evidence, root, opts)).verdict;
}

// ── 缺口态族（G7 + G9 stalled + done-unresolved 三分，硬规则 3b：读不懂输入不得返回与「合格」同形——
//    「缺口」/「无牵引」/「未评估」分离；硬规则 3：枚举不布尔——每一种成因一个不同形的取值）──

/** 单条 AC 的缺口态（十态并存，not-evaluated 保留——读不到 tasks 输入与「缺口/无牵引」不同形，硬规则 3b）。
 *  ⛔ **类型定义已上收 Core**：Core 的 `goal-analysis.ts` 里的 `GapState`（逐值语义写在那边，
 *  包含 in-progress / gap / workable / world-gated / unclassified / stalled / not-evaluated / standing-ok /
 *  standing-violated / frozen-violated / derived-routed）。理由是**同一套词表有两个消费者**：本 driver 写
 *  `goal-next` fact，Core CLI `quay goal next` 读它——两处各写一份就是硬规则 5b 的漂移。
 *  这里 re-export 只为保持既有导入面（本文件的消费方与单测都按 `goal-driver.ts` 的导出取符号）。
 *  ⛔ 新增/改名一个态只能改 Core 那处，本文件不得重写一份词表。 */
export type { GapState } from "./driver-runtime.ts";

/** 生产载体（production carrier）路径的机械判别——**判据文本里出现的一个 `.quay/<file>` 路径 token**。
 *
 *  为什么需要它（gap-done-unresolved-conflates-workable-with-world-gated）：一条 active AC 的缺口，
 *  当关联任务全部非牵引（done/superseded）而判据仍未达成时，**成因有两种、处置相反**：
 *    · 判据的真值是一个**仓库内的工作产物**（代码/文件/测试）⇒ 还有 worker 能改变它 ⇒ 该立案（workable）；
 *    · 判据读的是 `.quay/<file>` 这类**由生产写入、不在仓库工作产物内**的载体（ci-runs.jsonl /
 *      release-branch-finish.jsonl …）⇒ 它的真值是**立案之后的未来生产事件**，没有任何 worker
 *      能产出它 ⇒ ⛔ 不 spawn，改由复读路由接住（world-gated）。
 *  两者此前被压成同一个 `done-unresolved` ⇒ 后者是终点黑洞（永久静默、无人立案）。
 *
 *  判定**按位置**（硬规则 2）：输入不是散文，是**可执行的判据文本**本身——`.quay/…` 作为路径
 *  token 出现在判据里就是「这条判据会去读那个载体」，不是「某处提到过」。与 goal-store 的
 *  `readsFrozenPopulation` 同一手法（criterion 文本切词后判 token），⛔ 不重推一套与判据无关的启发式。
 *  `.quay` 必须**成词**出现（前/后一字符都不是 `[\w.-]`）⇒ `my.quay/x`、`.quayx` 这类子串不算。
 *  ⚠️ **目录本身也算**（`(?:\/[\w.*-]+)?` 可省）：生产判据常写成「`.quay` 目录 + 其下的 glob」，
 *  例如 `d = "$T/.quay"` 再对 `d` 做通配匹配（本仓实测 AC-318）——只认 `.quay/<file>` 会漏掉这一
 *  形态，把它误判成 workable 而每轮派一个产不出该事件的 worker。
 *
 *  ⛔ 误判的代价是**有界的**且方向单一：把一条工作产物型判据误判成 world-gated ⇒ 它**不 spawn**
 *  （少派一个 worker，但那条 AC 仍在每轮 gate 集合里被判据复读，且路由留痕可见）；把 world-gated
 *  误判成 workable ⇒ 多派一个 worker（浪费名额，但不会造成永久静默）。两个方向都比「永久静默」轻。 */
export const PRODUCTION_CARRIER_TOKEN_RE = /(?:^|[^\w.-])(\.quay(?:\/[\w.*-]+)?)(?![\w.-])/g;

/** 判据文本里读到的生产载体路径（去重、保序）。⛔ 非判据（缺字段/非字符串）⇒ 空数组。 */
export function productionCarriersOf(criterion: unknown): string[] {
  const s = typeof criterion === "string" ? criterion : "";
  const out: string[] = [];
  for (const m of s.matchAll(PRODUCTION_CARRIER_TOKEN_RE)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** 这条判据是否读生产载体（`productionCarriersOf` 非空）。 */
export function readsProductionCarrier(criterion: unknown): boolean {
  return productionCarriersOf(criterion).length > 0;
}

/** 判据载体的三分类——**与 `GapState` 的三个取值逐字同名**（单一真相源，⛔ 不另立一套词表）。
 *  · world-gated  判据读 `.quay/<file>` 生产载体 ⇒ 真值是未来生产事件（⛔ 无 worker 能产出）。
 *  · workable     判据只读仓库内工作产物 ⇒ 还有 worker 能改变它。
 *  · unclassified **读不到 / 解析不出判据载体**（criterion 缺失或空）⇒ 独立取值（硬规则 3b：
 *                 读不懂不得冒充任一实质态）。 */
export const CRITERION_KINDS = ["world-gated", "workable", "unclassified"] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];

/** 一条 AC 的判据属哪一类载体（见 `CRITERION_KINDS`）。空/非字符串 criterion ⇒ `unclassified`。 */
export function classifyCriterionKind(criterion: unknown): CriterionKind {
  const s = typeof criterion === "string" ? criterion.trim() : "";
  if (s === "") return "unclassified";
  return readsProductionCarrier(s) ? "world-gated" : "workable";
}

/** 一条 AC 的缺口读数。taskCount 只在 not-evaluated 时为 null（⛔ 与 0 不同形）。
 *  ⛔ **定义已上收 Core**（`core/goal-analysis.ts` 的 `GoalGap`，`taskCount: number | null` 的语义写在
 *  那边）：Core CLI 的 `goal-next` 读面与 `goalNextProjection` 也消费这个形状 ⇒ 只留一处定义。
 *  这里 re-export 保持既有导入面（同上面的 `GapState`，硬规则 5b）。 */
export type { GoalGap } from "./driver-runtime.ts";

/** ready-pool-check 派生出的「任务能否自行前进」判定（G9 stalled 第四态的结构量，⛔ 不用计时器）。
 *  eligibleTodoIds = todo 任务里 ready-pool-check 判合格（candidates[].eligible===true，可被 promotion
 *  晋升）的集合；excludedReadyIds = ready 任务里被 ready-pool-check 排进 excluded（不可派发）的集合。 */
export interface ReadyPoolJudgment {
  eligibleTodoIds: Set<string>;
  excludedReadyIds: Set<string>;
}

/** 一条关联任务「无法自行前进」的**成因**（枚举，⛔ 不布尔）——`isTaskStuck` 的枚举化半边，
 *  **单一真相源**（`isTaskStuck` 就是它取非 null；⛔ 两处各写一份谓词即漂移，硬规则 5b）：
 *  · `blocked-needs-human` 任务已离开 todo/ready、需人处理（⛔ 与 judgment 无关：needs-human 不需要
 *    ready-pool 结构量就能判「不能自行前进」）。
 *  · `blocked-promotion`   todo 但不在 eligibleTodoIds（晋升门判不合格 / 不在候选，含 fixture/parked）
 *    ⇒ 缺的是四件套。
 *  · `blocked-dispatch`    ready 但在 excludedReadyIds（被 pool 排除）⇒ 派不出去，查依赖与 worktree。
 *  · `null`                可自行前进（todo 合格 / ready 可派发），或本就不在「推进中」集合
 *    （done/superseded —— computeGoalGaps 只数 todo/ready/needs-human）。 */
export function taskBlockCause(
  task: { id: string; status: string | null },
  judgment: ReadyPoolJudgment,
): BlockedGapState | null {
  if (task.status === TASK_STATUS.NEEDS_HUMAN) return "blocked-needs-human";
  if (task.status === "todo") return judgment.eligibleTodoIds.has(task.id) ? null : "blocked-promotion";
  if (task.status === "ready") return judgment.excludedReadyIds.has(task.id) ? "blocked-dispatch" : null;
  return null;
}

/** 一条关联任务是否「无法自行前进」（G9 的结构判据）。⛔ 只是上面 `taskBlockCause` 的布尔投影 ——
 *  保留旧名给既有调用方/单测，判定不另写一遍。 */
export function isTaskStuck(task: { id: string; status: string | null }, judgment: ReadyPoolJudgment): boolean {
  return taskBlockCause(task, judgment) !== null;
}

/** 一组在飞任务的**阻断读数**：**全部**无法自行前进 ⇒ 一条 `blocked-*` 态 + 逐条成因；否则 null
 *  （不是「卡住」）。`state` 取 `BLOCKED_GAP_STATES` 的**优先级序**里的第一个（needs-human >
 *  promotion > dispatch：人的决定解开其余一切），而 `blocker.tasks` 逐条带出**每一条任务自己的**
 *  成因（硬规则 3：⛔ 不把第二种成因压在第一种下面）。
 *
 *  `judgment === null`（读不到 ready-pool-check）⇒ 只有 needs-human 成因可判（它不需要结构量）；
 *  任一任务读不懂成因 ⇒ 整组**不判** blocked（回落 in-progress）——⛔ 不把「读不懂」伪装成「卡住」，
 *  今日语义逐字保留。 */
export function blockedReadingOf(
  tasks: Array<{ id: string; status: string | null }>,
  judgment: ReadyPoolJudgment | null,
): { state: BlockedGapState; blocker: GoalBlocker } | null {
  if (tasks.length === 0) return null;
  const perTask: GoalBlockerTask[] = [];
  for (const t of tasks) {
    const cause = judgment === null
      ? (t.status === TASK_STATUS.NEEDS_HUMAN ? "blocked-needs-human" : null)
      : taskBlockCause(t, judgment);
    if (cause === null) return null; // 有可自行前进（或读不懂）的任务 ⇒ 整组不是 blocked
    perTask.push({ id: t.id, cause });
  }
  perTask.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  const cause = BLOCKED_GAP_STATES.find((s) => perTask.some((t) => t.cause === s));
  // `perTask` 非空且每条都有成因 ⇒ find 必命中；写成显式分支只为让类型可证（⛔ 不 assert）。
  if (cause === undefined) return null;
  return { state: cause, blocker: { cause, tasks: perTask } };
}

/** 一组在飞任务的缺口读数：全阻断 ⇒ 对应 `blocked-*` 态（带 blocker）；否则 `in-progress`。
 *  ⛔ 五处曾各自写一遍「全 needs-human / 全 isTaskStuck / 否则 in-progress」的三段式 —— 收敛到这里，
 *  新增一种成因只改 `taskBlockCause` 一处（硬规则 5b）。 */
function inFlightOrBlocked(
  goal: string,
  ac: string,
  inFlight: Array<{ id: string; status: string | null }>,
  judgment: ReadyPoolJudgment | null,
): GoalGap {
  const blocked = blockedReadingOf(inFlight, judgment);
  if (blocked === null) return { goal, ac, state: "in-progress", taskCount: inFlight.length };
  return { goal, ac, state: blocked.state, taskCount: inFlight.length, blocker: blocked.blocker };
}

/** 「牵引」状态集合的单一真相源：一条关联任务处于「推进中」的状态（todo/ready/needs-human）。
 *  done/superseded 等其余状态不是牵引（工作已做过/已放弃）——computeGoalGaps 与 triageDraftAc 都调它
 *  （⛔ 两处各写一份字面量即漂移，硬规则 5b——gap-goal-gap-done-task-not-traction-respawns-every-round AC3）。 */
export function isTractionStatus(status: string | null | undefined): boolean {
  return status === "todo" || status === "ready" || status === TASK_STATUS.NEEDS_HUMAN;
}

/** 本轮 active GOAL 的 id 集合（⛔ 只从 records 投影，不另读一份 GOAL 列表）。 */
export function activeGoalIdsOf(records: Array<Record<string, unknown>>): Set<string> {
  return new Set(
    records
      .filter((r) => String(r.id ?? "").startsWith("GOAL-") && String(r.status ?? "") === "active")
      .map((r) => String(r.id ?? "")),
  );
}

/** AC-216 复验域成员（本次轮读数里的全部）——**每轮 gate 集合与缺口立案集合的唯一枚举点**：
 *  achieved ∧ 声明在 Core 的 `inAchievedReverifyScope` 域内 ∧ GOAL 非 active ∧ criterion 非空。
 *  ⛔ 只做「从 records 枚举成员」这一步，判据本身在 Core（重推一份口径即第二处定义，硬规则 5b）；
 *  ⛔ criterion 为空的不算（与 I5 一致：空 criterion 是 no-criterion 另一种，不是「一条会开始失败的判据」）；
 *  ⛔ 其 GOAL 仍 active 的不在此列（那部分已由 pass 1 原有的 active GOAL 循环 gate，⛔ 不重复跑两遍）。 */
export function standingReverifyAcs(
  records: Array<Record<string, unknown>>,
  activeGoalIds: ReadonlySet<string>,
): Array<Record<string, unknown>> {
  return records.filter((r) => {
    if (!String(r.id ?? "").startsWith("AC-")) return false;
    if (String(r.status ?? "") !== "achieved") return false;
    if (!inAchievedReverifyScope(r, activeGoalIds)) return false;
    if (activeGoalIds.has(String(r.goal ?? ""))) return false;
    return String(r.criterion ?? "").trim() !== "";
  });
}

/** 缺口计算（G7 机械量，SPEC §6.2 ⑤）：对每条【未达成（status=active）AC】与每条【AC-216 复验域内
 *  的 achieved AC】出恰好一条读数。两类 population 的问句不同（硬规则 5 同族：同一个容器里装两类
 *  population 时，只用覆盖一类的工具判空会把非空读成空）：
 *
 *  ① active AC —— 问「有没有牵引」。七态：gap（零关联任务——真缺口 ⇒ 立案）/ **有关联任务但全部非牵引
 *  （done/superseded 等）、判据仍未达成——按判据载体再三分（`classifyCriterionKind`，硬规则 3b 三个取值
 *  互不同形，gap-done-unresolved-conflates-workable-with-world-gated）**：workable（判据只读仓库内工作
 *  产物 ⇒ 还有 worker 能改变它 ⇒ 立案）/ world-gated（判据读 `.quay/<file>` 生产载体 ⇒ 真值是立案之后
 *  的未来生产事件、无 worker 能产出 ⇒ ⛔ 不 spawn，走复读路由）/ unclassified（读不到/解析不出判据 ⇒
 *  独立取值、⛔ 不消耗名额）；另加**三态阻断**（有牵引任务但全都无法自行前进——G9，按**成因**分派，
 *  见 `blockedReadingOf` / `taskBlockCause`）：blocked-needs-human（全 parked needs-human ⇒ 人）/
 *  blocked-promotion（全 todo 过不了晋升门 ⇒ 修四件套）/ blocked-dispatch（全 ready 被 pool 排除 ⇒
 *  查依赖与 worktree）；外加 in-progress（有牵引且可前进）/ not-evaluated（taskFacts == null）。
 *  ⚠️ 旧字面量 `stalled` 保留在 `GapState` 词表里做**迁移期兼容**（旧轮载体、fixture、历史导入面），
 *  但本函数 **不再 emit 它**（2026-11-07 起，gap-goal-driver-blocked-taxonomy）。
 *  judgment===null（读不到 ready-pool-check）⇒ 不判 promotion/dispatch（⛔ 不把「读不懂」伪装成
 *  「卡住」，也不伪装成「推进中」——它们只是对 in-progress 的细化，读不懂时回到 in-progress），
 *  ⛔ 例外：关联集合全为 needs-human 时无论 judgment 有无都判 blocked-needs-human（needs-human 不需要
 *  ready-pool 结构量即可判定「不能自行前进」）。
 *  ⛔ 本仓任务无独立 in-flight 态——派发中的任务 status 仍为 todo/ready，故「牵引」集合 =
 *  {todo, ready, needs-human}（单一真相源 = isTractionStatus）。done/superseded 等非牵引态
 *  不再与「零关联任务」同判 gap（gap-goal-gap-done-task-not-traction-respawns-every-round）；
 *  draft/superseded/retired 的 AC 不是缺口对象（未激活 / 已放弃）。
 *  ⚠️ workable / world-gated / unclassified 三态**共用同一前置**（有关联任务、全非牵引、判据未达成），
 *  分歧点**只在判据载体**（`classifyCriterionKind`）——⛔ 不是三条独立的启发式。
 *  ⚠️ 上述「判据载体三分」在**先读本轮判据读数**之后才轮得到（`verdicts` 入参）：
 *  一条判据可以在正文里【没有任何 `.quay/` token】的情况下**自陈无法评估**（criterion exit 3 ⇒
 *  `gateCriterion` 判 `not-evaluated`），此时按文本把它当 `workable` 立出的 worker 无论产出什么都改不了
 *  它的真值（真值等的是世界/人的动作）⇒ 每轮空转一个名额。三个取值互不同形（硬规则 3b）：
 *    · `verdicts.get(ac) === "not-evaluated"` ⇒ `state: "not-evaluated"`、`taskCount: null`
 *      （⛔ 不与 `workable` 同形；`isFilingGapState` 为 false ⇒ 不 spawn）。
 *    · `"fail"` / 读不到（`null`/map 无此项）⇒ **回落今日行为**（按判据载体分类）——⛔ 缺值 ≠ 为假
 *      （硬规则 6），不得静默变成「查不成 ⇒ 不立案」。
 *    · `"pass"` 到不了这里：pass 1 已把 `verdict==="pass" && status==="active"` 的 AC 机械翻 achieved
 *      （下面的 `status !== "active"` 已跳过它）。
 *  `verdicts === null`（缺省；既有调用方/单测不传）⇒ 逐字节保持今日行为。
 *  （gap-goal-active-ac-gap-classification-ignores-round-verdict）
 *
 *  ② AC-216 复验域（achieved ∧ long-term ∧ GOAL 非 active，`standingReverifyAcs`）—— 问「此刻成立吗」
 *  （`standings` = I5 `check --achieved-failing` 的读数，goal-store 单一实现）。三态：standing-ok
 *  （域内且此刻成立 ⇒ 无工作可立）/ standing-violated（域内且此刻违反 且【没有在飞任务】⇒ 该 spawn
 *  立案；⛔ done 的关联任务不压下——它不覆盖回归）/ not-evaluated（读不到 taskFacts 或读不到 I5 读数）。
 *  ⚠️ 第四态 `derived-routed`：违反的是**真值派生自 ③ 主体population** 的判据（criterion 读 ③ 的输入面
 *  `check --stale-pass`）且 ③ 本轮已判 `violated` ⇒ ② 让位，不独立立案（见 GapState 的该条注释与
 *  `readsFrozenPopulation`）。
 *  ⚠️ 第五态 `not-evaluated` 的第二个来源：I5 判违反、而**立案前复核**（`recheckStandingFailing`，
 *  `standingRecheck` 入参）跑不成 ⇒ 独立取值 not-evaluated（⛔ 既不与 standing-ok 也不与
 *  standing-violated 同形）；复核 `cleared` ⇒ 不产生读数（那次 fail 是读数失准，⛔ 不立案）。
 *  ⚠️ 第三个来源（gap-goal-achieved-failing-folds-not-evaluated-into-red）：I5 自己的**第三个桶**
 *  `standings.achievedNotEvaluated`（criterion 超时 / 起不来 / 不可运行 / 自陈 exit 3）⇒ 同样落
 *  not-evaluated：⛔ 不立案（并进 achievedButFailing 会每轮立一条 phantom gap），也 ⛔ 不与
 *  standing-ok 同形（那会把「测不了」读成「此刻成立」）。
 *  违反但已有在飞任务 ⇒ 复用 ① 的 in-progress / stalled。⛔ 此前这个域只被 I5 跑、不进本读数：
 *  achievedButFailing 只落轮读数与一行日志，「违规」既无写入者也无执行者
 *  （gap-meta-computegoalgaps）。
 *
 *  ③ **冻结population**（achieved ∧ criterion 非空 ∧ ⛔ 不在 `inAchievedReverifyScope`）—— 问
 *  「此刻为假吗」（`frozen` = `check --stale-pass` 的读数，goal-store 单一实现、纯读、零 criterion
 *  执行）。也就是「已离开复验域、却仍被记录为假」这一禁态。⛔ 它在 ①/② 里**都没有分支**：不 active
 *  故不进 ①、不在域内故不进 ② ⇒ 此前一条读数都不产生，检测得到（AC-242 每轮红）却**没有消费者**。
 *  四态：frozen-violated（此刻为假 且【没有在飞任务】⇒ 该 spawn 立案；⛔ done/superseded 的关联任务
 *  **不**压下——它不覆盖「此刻仍为假」）/ 违反但已有在飞任务 ⇒ 复用 ① 的 in-progress / stalled /
 *  not-evaluated（读不到读数 ⇒ 逐条 not-evaluated，⛔ 绝不与「查过且零违反」同形，硬规则 3b）/
 *  其余（查过且此刻为真）⇒ **不产生读数**（population 78 条，无事可立；⛔ 但「查不成」必须产生，
 *  否则读不到被静默读成「全好」）。
 *  ⛔ 成本上界与 AC-242 判据同量级（纯读台账 + frontmatter，零 criterion 执行）——⛔ 不是把 78 条
 *  域外 AC 无差别纳入每轮复跑（那是 AC-216 已裁定的成本边界之外的放宽；重跑归**有界轮转**
 *  `sweepFrozenAcs`，它每轮至多 budget 条）。
 *
 *  ④ **复验域的「归属 GOAL 仍 active」臂**（achieved ∧ GOAL active，`gap-meta-computegoalgaps-2`）——
 *  问「此刻违反吗」，与本函数的 ①/②/③ 都不同 population：AC-216 的域是 achieved ∧ (GOAL active ∨
 *  `long-term: true`)，而 ① 只数 active、② 只取 `long-term: true` 且 GOAL 非 active 那一臂、③ 只取
 *  域外 ⇒ 这一臂**四条分支都不收**，判据每轮跑了、读数被丢弃（生产实测 15 轮）。三态：
 *  active-goal-violated（本轮 gate 判违反 且【没有在飞任务】⇒ 该 spawn 立案；⛔ done/superseded 的关联
 *  任务**不**压下——它不覆盖「此刻仍为假」）/ 违反但已有在飞任务 ⇒ 复用 ① 的 in-progress / blocked-*
 *  / not-evaluated / 其余（查过且此刻成立）⇒ **不产生读数**。
 *  ⚠️ 读数是**本轮的 gate 直接量**（`verdicts`：pass 1 对 active GOAL 名下每条 AC 都跑，含 achieved）——
 *  无时差；只有本轮没有这条 AC 的 verdict（轮被停机截断）时才回落 I5 的域读数。两者都在时，若 I5
 *  **这一轮读成了**却没把这条 AC 列进任一红桶，两次直接量互相矛盾 ⇒ 独立取值 not-evaluated（⛔ 不拿
 *  其中一次去立案，也 ⛔ 不读成「此刻成立」）。I5 这一轮**没读成**（`evaluated === false`）不构成矛盾
 *  样本（缺值 = 未查 ≠ 为假，硬规则 6）⇒ 照旧按本轮 gate 读数继续。
 *  ⛔ 与 ② 的 `standing-violated` **不同形**：成员由不同声明取得（`long-term: true` vs GOAL 尚 active），
 *  立案 prompt 因此不同——把一条从未声明常设的判据说成「常设保证回归了」是给下游 agent 指错病。 */

/**
 * SPEC-goal-branch §4.7 (裁定⑭⑮) — the AC ids EXCLUDED from evaluation before the merge: a
 * `phase: post-merge` AC whose owning GOAL is branch-mode AND whose `goal/<id>` branch still exists.
 * Pre-merge these read `not-evaluated` (`pre-merge-phase`) and ⛔ do not enter the gap reading; once
 * the branch is gone (merged §4.7 / discarded §4.2) the SAME AC is evaluated normally.
 *
 * Pure over `records` + an injected `branchExists` predicate (git is the caller's concern), so the
 * split rule is unit-testable without a repository — the same discipline `resolveCriterionRoot` uses
 * on the store side (branch existence is derived from git, never from a stored flag).
 */
export function preMergePhaseExcludedAcIds(
  records: Array<Record<string, unknown>>,
  branchExists: (goalId: string) => boolean,
): Set<string> {
  const branchGoals = new Set<string>();
  for (const r of records) {
    const id = String(r.id ?? "");
    if (!id.startsWith("GOAL-") || r.branch !== true) continue;
    if (branchExists(id)) branchGoals.add(id);
  }
  const out = new Set<string>();
  for (const r of records) {
    const id = String(r.id ?? "");
    // Only an explicitly-declared `post-merge` is excluded — the projected default (`pre-merge`, or a
    // legacy/hand-written token) is evaluated on the criterion worktree as before.
    if (!id.startsWith("AC-") || r.phase !== "post-merge") continue;
    if (branchGoals.has(String(r.goal ?? ""))) out.add(id);
  }
  return out;
}

export function computeGoalGaps(
  records: Array<Record<string, unknown>>,
  taskFacts: Array<{ id: string; status: string | null; goalAc: string | null }> | null,
  judgment: ReadyPoolJudgment | null = null,
  standings: {
    achievedButFailing: string[];
    /** I5's THIRD bucket — achieved ACs the criterion could NOT judge (timeout / spawn /
     *  not-runnable / declared exit 3). ⛔ NEVER merged into `achievedButFailing`: this bucket must
     *  not file a gap (that was the phantom-gap defect), but it must also not be read as
     *  `standing-ok` (that would be the mirror false-green). Optional so existing callers/tests that
     *  only pass the failing bucket keep their exact behaviour. */
    achievedNotEvaluated?: Array<{ id: string; cause: string; reason: string }>;
    evaluated: boolean;
    /** 判据执行那条子进程的失败成因（`AchievedFailingCause`）。非 null ⇒ 这一轮的判决**没读成**：
     *  ⛔ 不得把空桶当「查过且零违反」读成 standing-ok（硬规则 3b）。Optional so existing callers/
     *  tests that pass the pre-decoupling shape keep their exact behaviour. */
    cause?: AchievedFailingCause | null;
  } | null = null,
  frozen: FrozenFailingReading | null = null,
  frozenRecheck: PrefilingRecheckReading | null = null,
  standingRecheck: PrefilingRecheckReading | null = null,
  verdicts: Map<string, "pass" | "fail" | "not-evaluated"> | null = null,
  preMergePhaseAcIds: Set<string> | null = null,
): Array<GoalGap> {
  const activeGoalIds = activeGoalIdsOf(records);
  // SPEC-goal-branch §4.7 (裁定⑭⑮) — a post-merge AC under a branch-mode goal whose branch still
  // exists is NOT evaluated before the merge (its truth needs real production running the code after
  // landing), so it must NOT enter this gap reading: filing a task for an AC that is structurally
  // impossible to satisfy yet would be a false gap, every round, forever. The caller computes the set
  // (it needs git for branch existence — this function stays pure); `null` (the default) means "no
  // phase split", so the pre-existing behaviour is unchanged for every existing caller/unit test.
  const phaseExcluded = preMergePhaseAcIds;
  // 四类 population 落在同一个 gaps 读数里（⚠️ 但判据不同——见上）：
  //   ① active AC：牵引四态（G7/G9）。
  //   ② AC-216 复验域的 **long-term 臂**（achieved ∧ `long-term: true` ∧ GOAL 非 active）：按 I5 复验
  //      读数判「此刻成立 / 此刻违反 / 读不到」。
  //   ③ 冻结population：按 `check --stale-pass` 的读数判「此刻为假 / 查不成」。
  //   ④ AC-216 复验域的 **归属 GOAL 仍 active 臂**（achieved ∧ GOAL active）：按**本轮 gate 直接量**
  //      （`verdicts`）判「此刻违反 / 判不了 / 没查」，没有本轮读数时回落到 I5。
  // 集合取自 standingReverifyAcs / frozenAchievedAcs（与每轮 gate 集合、轮转集合同一处判据
  // `inAchievedReverifyScope`，⛔ 不各自重推一遍口径——硬规则 5b）。
  const standingIds = new Set(standingReverifyAcs(records, activeGoalIds).map((r) => String(r.id ?? "")));
  // ⛔ 判据执行**没读成**（cause 非 null，例如派生上限下仍超时被杀）⇒ 与「读数缺席」同形的 null，
  // 下游据此落 not-evaluated。若按空桶读，那就是「读不到」被洗成「查过且零违反」= 假绿（硬规则 3b）。
  const standingFailing =
    standings === null || (standings.cause ?? null) !== null ? null : new Set(standings.achievedButFailing);
  // ② 的第四种输入：I5 判「无法评估」（超时 / 起不来 / 不可运行 / exit 3）。**独立集合**，
  // ⛔ 绝不并进 `standingFailing`（那会立 phantom gap——正是本任务修的缺陷），也 ⛔ 绝不静默：
  // 不单独处理的话，这类 AC 会掉进下面的 `!standingFailing.has(id)` ⇒ 被读成 `standing-ok`
  // （「此刻成立」），这是同一缺陷的镜像半边（硬规则 3b：读不到不得与合格同形）。
  // 缺省（既有调用方 / 单测不传该键）⇒ null，逐字节保持今日行为。
  const standingNotEvaluated =
    standings === null || standings.achievedNotEvaluated === undefined
      ? null
      : new Set(standings.achievedNotEvaluated.map((e) => String(e.id)));
  // ③ 的成员 = 域外（未声明 long-term 且 GOAL 非 active）∧ achieved ∧ criterion 非空。与 goal-store 的
  // `frozenAchievedAcs()` **同谓词**（同一处 `inAchievedReverifyScope` + 同一条 criterion 非空规则）。
  const frozenIds = new Set(
    records
      .filter(
        (r) =>
          String(r.id ?? "").startsWith("AC-") &&
          String(r.status ?? "") === "achieved" &&
          !inAchievedReverifyScope(r, activeGoalIds) &&
          String(r.criterion ?? "").trim() !== "",
      )
      .map((r) => String(r.id ?? "")),
  );
  const frozenReading = frozen;
  const out: Array<GoalGap> = [];
  for (const r of records) {
    const id = String(r.id ?? "");
    if (!id.startsWith("AC-")) continue;
    // SPEC-goal-branch §4.7: pre-merge, a post-merge AC is not evaluated ⇒ no gap entry at all
    // (⛔ not a `not-evaluated` entry either — that would still be a per-round reading demanding
    // attention; the AC is simply out of scope until the branch is gone).
    if (phaseExcluded !== null && phaseExcluded.has(id)) continue;
    const goal = String(r.goal ?? "");
    // ③ 冻结population：问句是「此刻为假吗」，⛔ 不是「有没有任务」。先于 ① 判定（③ 的成员在 ① 里
    // 本就被 `status !== "active"` 排除，顺序不影响结果；放在前面只为让「谁在管这条 AC」一目了然）。
    if (frozenIds.has(id)) {
      if (frozenReading === null || frozenReading.judgment === "not-evaluated") {
        // 读不到（本文件未传读数 / spawn 失败 / 台账读不到 / 轮转从未跑过 / 判据声明无法评估）⇒
        // 独立取值 not-evaluated（taskCount null）。⛔ 绝不与「查过且零违反」同形（硬规则 3b）。
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      if (frozenReading.judgment === "clean") continue; // 查过且此刻为真 ⇒ 无工作可立（⛔ 不产生读数）
      if (!frozenReading.failing.includes(id)) continue; // 查过且有违反，但不是这一条
      // ── 立案前【直接量复核】（gap-frozen-violated-files-on-stale-verdict）────────────────────
      // 台账尾的 `fail` 是一条**轮转 verdict**，新鲜度界 4h ≫ 轮转周期 13–101 min ⇒ 修复落地后
      // 尾读数最长数小时仍写 `fail`。立案**不得**拿它当「现在」（那是硬规则 4b 的形态：代理量被当
      // 直接量）。复核结局按三态分派，⛔ 三态互不同形：
      //   · `cleared`（复核后 exit 0）⇒ 台账尾是**陈旧读数** ⇒ ⛔ 不立案（也不产生读数——此刻无工作可立）。
      //   · `not-evaluated`（复核跑不成：闸拒绝 / 命令读不出）⇒ **独立取值** `not-evaluated`
      //     （taskCount null）。⛔ 既不与「复核通过」也不与「复核后仍为假」同形（硬规则 3b）。
      //   · **第三个成因 `checkout-lagging-develop`（gap-frozen-recheck-lagging-checkout-false-
      //     gap-filing）在前一条之外**：那条 fail 量的是**滞后的执行根**、不是 develop 的实况 ⇒
      //     本读数对它**不产出任何条**（`continue`）——即「本轮无工作可立」，与 `cleared` 在
      //     本函数里的落点相同。⛔ 这不是「与 cleared 同形」：区分它们的载体是 `frozenRecheck.entries`
      //     （那边两条的 `outcome`+`cause` 逐条不同：`cleared`/`now-true` vs
      //     `not-evaluated`/`checkout-lagging-develop`）——本函数的落点只回答「这一轮要不要有人做」，
      //     而**这两条都不需要有人做**（一条是「此刻为真」，一条是「此刻不知道，等下一次复核」）。
      //   · `confirmed-failing`（复核后仍非 0）⇒ 立案照旧。
      //   · 未传复核读数（`null`，既有调用方/单测的缺省）⇒ 照旧立案（fail-visible：漏传不得静默
      //     变成「复核通过」）。
      const rc = frozenRecheck === null ? null : frozenRecheck.entries.find((e) => e.ac === id) ?? null;
      if (rc !== null && rc.outcome === "cleared") continue;
      // 复核根滞后 develop ⇒ 本读数**不产出任何条**（AC1：「该轮 computeGoalGaps 不产出该 AC 的
      // frozen-violated（`gaps` 无该条、`gap_spawns` 为空）」）：那条 fail 量的是滞后的根、不是
      // develop 的实况 ⇒ 本轮**无可立**（等下一次复核，届时主检出已同步）。
      // ⛔ 与上面 `unreadable`/`guard-refused` 的 not-evaluated **不同形是刻意的**：那两条的意思是
      // 「这一轮没查成 ⇒ 该有人看一眼」，而本条的意思是「这一轮问错了根 ⇒ 下一轮再问」——把后者也
      // 落成 not-evaluated 会在主检出落后 develop 的整段窗口里每轮产出一条恒清不掉的读数。
      // ⛔ 「查过且合格」与「根滞后没查成」仍**可区分**——载体是 `frozenRecheck.entries`（AC5）。
      if (rc !== null && rc.outcome === "not-evaluated" && rc.cause === "checkout-lagging-develop") continue;
      if (rc !== null && rc.outcome === "not-evaluated") {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      // 此刻为假 ⇒ 要有人做。只有「在飞任务」压下立案（同 ②：done/superseded ⛔ 不压下）。
      const inFlight = taskFacts === null ? null : taskFacts.filter((t) => t.goalAc === id && isTractionStatus(t.status));
      if (inFlight === null) {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
      } else if (inFlight.length === 0) {
        out.push({ goal, ac: id, state: "frozen-violated", taskCount: 0 });
      } else {
        // 在飞但全都无法自行前进 ⇒ 按**成因**三态（blocked-needs-human / -promotion / -dispatch，
        // 见 `blockedReadingOf`）；否则 in-progress。⛔ 不再压成同一个 `stalled`。
        out.push(inFlightOrBlocked(goal, id, inFlight, judgment));
      }
      continue;
    }
    const isStanding = standingIds.has(id);
    if (isStanding) {
      // 常设不变式：问句是「此刻成立吗」，⛔ 不是「有没有任务」。读不到（无 tasks 输入 / I5 未评估）
      // 给独立取值 not-evaluated——⛔ 绝不与 standing-ok 同形（硬规则 3b）。
      if (taskFacts === null || standingFailing === null) {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      // I5 说「这条没评估成」（超时 / 起不来 / 不可运行 / 自陈 exit 3）⇒ **独立的 not-evaluated**：
      // ⛔ 不立案（`isFilingGapState("not-evaluated") === false`，这就是 phantom gap 的修复），
      // 但也 ⛔ 不落 `standing-ok`（读不到 ≠ 此刻成立）。必须排在 `!standingFailing.has` 之前，
      // 否则它会被当成绿。缺省 `null`（既有调用方没带该桶）⇒ 不改变今日行为。
      if (standingNotEvaluated !== null && standingNotEvaluated.has(id)) {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      if (!standingFailing.has(id)) {
        out.push({ goal, ac: id, state: "standing-ok", taskCount: 0 });
        continue;
      }
      // ── 立案前【直接量复核】（gap-standing-violated-false-spawn-no-prefiling-recheck）────────────
      // `standingFailing` 是 I5 本轮的读数、**没有时差**（这点与 ③ 相反），但它只有**一次**：宿主进入
      // 不健康态（2026-09-16 实测 ENOSPC）时那一次为真值为真的常设判据给出 fail，据此 spawn 一个
      // prompt 逐字断言「保证已回归」的 agent ⇒ 给下游指一个**不存在的缺陷**（那轮之后逐条复测，判据
      // 11 次全绿）。⇒ 立案前**再跑一次**：两次直接量一致才立案。三态分派，⛔ 三态互不同形（硬规则 3b）：
      //   · `cleared`（复核后 exit 0）⇒ 那次 fail 是**读数失准** ⇒ ⛔ 不立案，也不产生读数
      //     （此刻确无工作可立——与 standing-ok 同形的静默是正确的，因为真值为真）。
      //   · `not-evaluated`（复核跑不成：闸拒绝 / 命令读不出 / **复核根滞后 develop**）⇒ **独立取值**
      //     `not-evaluated`（taskCount null）。⛔ 既不与「复核通过」（无读数）也不与「复核后仍为假」
      //     （standing-violated）同形。第三个成因是 gap-frozen-recheck-lagging-checkout-false-gap-filing
      //     加的（共用核 ⇒ 共用三态）；⚠️ 本分支**必须**落 not-evaluated 而**不能**静默——这里静默会
      //     直接掉到下面的 standing-violated ⇒ **照旧立案**，正是该任务要挡住的那个动作（③ 分支的落点
      //     与这里不同，理由写在 ③ 的对应注释里：那里的静默落点 = 「本轮无工作可立」）。
      //   · `confirmed-failing`（复核后仍非 0）⇒ 立案照旧。
      //   · 未传复核读数（`null`，既有调用方/单测的缺省）⇒ 照旧立案（fail-visible：漏传不得静默
      //     变成「复核通过」）。
      // ⛔ 位置：在**派生判据**之前——若复核已说明此刻为真，则「这条红该由谁消」的问句不成立。
      const src = standingRecheck === null ? null : standingRecheck.entries.find((e) => e.ac === id) ?? null;
      if (src !== null && src.outcome === "cleared") continue;
      if (src !== null && src.outcome === "not-evaluated") {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      // 派生判据（本任务缺陷①）：这条常设判据读的就是 ③ 的输入面 ⇒ 它的真值是「冻结population 中
      // 存在此刻为假的 AC」这一命题的派生量，而那个命题的**唯一判据与执行者都是 ③**。③ 已在本轮为
      // 那条为假的 AC 产出了路由（frozen-violated / in-progress / stalled，见上面的 ③ 分支）⇒ ②
      // **不再**为这条元判据独立立案：为它立案会造出 DoD 结构上只能由【别的 AC 的 owner】关闭的任务
      // （AC-242 的复绿条件不在它自己的域内），每轮一条、永远关不掉。
      // ⛔ 复用 ③ 已算出的态（⛔ 不在此处新写一份「有没有主」的判定——那是硬规则 5b）：本分支只读
      // `frozenReading.judgment`，即 ③ 的读数本身。
      // ⛔ 闸不恒开：③ 读不到 / 未评估 / 并未判 violated ⇒ 派生条件不成立 ⇒ 回落 standing-violated
      // 照旧立案（成因不明时仍要有人看，硬规则 6：缺值 = 未查 ≠ 为假）。
      // 返回 `taskCount: null`：本态回答的不是「有几条任务是它的」（⛔ 与 0 不同形）。
      if (readsFrozenPopulation(String(r.criterion ?? "")) && frozenReading !== null && frozenReading.judgment === "violated") {
        out.push({ goal, ac: id, state: "derived-routed", taskCount: null });
        continue;
      }
      // 此刻违反 ⇒ 要有人做。**只有「在飞任务」才压下新一轮立案**：done/superseded 的关联任务
      // ⛔ 不压下（它不覆盖回归——那正是「回归后再无人立案」的成因，与 ① 的 `workable` 同一条守卫）。
      // 有一条在飞任务被立案后即由下面的牵引态接手，故不会每轮重复 spawn。
      const inFlight = taskFacts.filter((t) => t.goalAc === id && isTractionStatus(t.status));
      if (inFlight.length === 0) {
        out.push({ goal, ac: id, state: "standing-violated", taskCount: 0 });
      } else {
        out.push(inFlightOrBlocked(goal, id, inFlight, judgment));
      }
      continue;
    }
    // ── ④ 复验域的【归属 GOAL 仍 active】那一臂（gap-meta-computegoalgaps-2）─────────────────────
    // AC-216 的复验域定义是 achieved ∧ (GOAL active ∨ `long-term: true`)，但本函数此前只接了两臂之外
    // 的三块：① 只数 `status === "active"`、② 取 `standingReverifyAcs`（它**显式排除** active goal）、
    // ③ 只取域外（`!inAchievedReverifyScope`）。⇒ 「achieved ∧ GOAL 仍 active」这条 AC **四条分支都
    // 不收**：被 ① 的 `status !== "active"` 挡下（下面那行）、被 ② 的 `!activeGoalIds.has(goal)` 挡下、
    // 被 ③ 的域外谓词挡下 ⇒ **一条读数都不产生**。实测（2026-12-14）：AC-973 在 GOAL-918 名下
    // achieved-but-failing 连续 15 轮，`gaps` 里零条、无任务、无 retreat——判据每轮都算了，读数被丢弃。
    //
    // 本臂的读数是**本轮的 gate 直接量**：pass 1 遍历 active GOAL 的**全部** AC（含 achieved），每条
    // 都跑一次 criterion 并把 verdict 落进 `criteria` ⇒ `verdicts` 里就有这条 AC 的当轮判决（无时差，
    // 硬规则 4b 的直接量）。I5 的 `achievedButFailing` 是同一域的第二条读数（它同样覆盖本臂），只在
    // 「本轮没 gate 到它」时兜底；两者都在时，**两次直接量不一致**是独立取值 `not-evaluated`（同 ② 的
    // 复核口径：单次失准不得变成一次 phantom 立案，但也不得被读成「此刻成立」）。
    // ⛔ 判据口径（谁在域内 / 什么时候算违反）⛔ 不在此处重推：域的谓词仍是 Core 的
    // `inAchievedReverifyScope`，违反的读数仍是 I5 / pass 1，本分支只回答「这一轮该不该有人做」。
    if (String(r.status ?? "") === "achieved" && activeGoalIds.has(goal)) {
      const roundVerdict = verdicts === null ? null : verdicts.get(id) ?? null;
      // 一、本轮 gate 判「没违反」⇒ 无工作可立（与 ③ 的 `clean` 落点相同，⛔ 不产生读数）。
      if (roundVerdict === "pass") continue;
      // 二、本轮 gate 判「判不了」⇒ 独立取值（⛔ 不与「此刻成立」同形，硬规则 3b）。
      if (roundVerdict === "not-evaluated") {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      // 三、本轮 gate 判「违反」时，若 I5 这一轮**也读成了**且没有把这条 AC 列进它的任一红桶，
      // 两次直接量互相矛盾（非确定性判据 / 环境类失准）⇒ `not-evaluated`：⛔ 不拿其中一次去立案
      // （那正是 gap-standing-violated-false-spawn-no-prefiling-recheck 的事故形态），也 ⛔ 不读成绿。
      // ⚠️ I5 这一轮**没读成**（`evaluated === false`，如重入闸拒绝 / 停机）**不构成**矛盾样本：
      // 缺值 = 未查 ≠ 为假（硬规则 6）⇒ 照旧按本轮的 gate 直接量继续。
      const i5Read = standings !== null && standings.evaluated === true;
      if (roundVerdict === "fail") {
        const i5Disagrees =
          i5Read && standingFailing !== null && !standingFailing.has(id) &&
          !(standingNotEvaluated !== null && standingNotEvaluated.has(id));
        if (i5Disagrees) {
          out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
          continue;
        }
      } else {
        // 四、本轮**没有**这条 AC 的 gate 读数（轮被停机截断 / 它在本轮遍历集之外）⇒ 回落 I5 的域读数，
        // 三态分派与 ② 逐条一致（`standings === null` 是「读不到」，⛔ 不与「零违反」同形）。
        if (taskFacts === null || standingFailing === null) {
          out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
          continue;
        }
        if (standingNotEvaluated !== null && standingNotEvaluated.has(id)) {
          out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
          continue;
        }
        if (!standingFailing.has(id)) continue; // 查过且此刻成立 ⇒ 无工作可立
      }
      // 五、立案前【直接量复核】：与 ② 同一入参、同一三态口径（`recheckStandingFailing` 的 population
      // 就是 I5 的红桶，而本臂全在域内 ⇒ 它的条目同样覆盖这里）。`cleared` ⇒ 那次 fail 是读数失准，
      // ⛔ 不立案；`not-evaluated` ⇒ 独立取值；`confirmed-failing` / 未传复核读数 ⇒ 立案照旧（fail-visible）。
      const src = standingRecheck === null ? null : standingRecheck.entries.find((e) => e.ac === id) ?? null;
      if (src !== null && src.outcome === "cleared") continue;
      if (src !== null && src.outcome === "not-evaluated") {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
        continue;
      }
      const inFlight = taskFacts === null ? null : taskFacts.filter((t) => t.goalAc === id && isTractionStatus(t.status));
      if (inFlight === null) {
        out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
      } else if (inFlight.length === 0) {
        out.push({ goal, ac: id, state: "active-goal-violated", taskCount: 0 });
      } else {
        out.push(inFlightOrBlocked(goal, id, inFlight, judgment));
      }
      continue;
    }
    if (String(r.status ?? "") !== "active") continue;
    if (taskFacts === null) {
      out.push({ goal, ac: id, state: "not-evaluated", taskCount: null });
      continue;
    }
    // 关联任务 = 所有 goal_ac==id 的任务（任意状态）；牵引 = 其中的 todo/ready/needs-human。
    const allAssociated = taskFacts.filter((t) => t.goalAc === id);
    const traction = allAssociated.filter((t) => isTractionStatus(t.status));
    const count = traction.length;
    let state: GapState;
    // ⛔ `number | null`：not-evaluated 时 taskCount 是 null（⛔ 与 0 不同形，硬规则 3b）——「有几条任务
    // 是它的」这个问句在「没查成」时没有答案。
    let taskCount: number | null;
    if (allAssociated.length === 0) {
      state = "gap";                  // 真缺口：零关联任务 ⇒ 该 spawn 立案
      taskCount = 0;
    } else if (count === 0) {
      // 有关联任务但全部非牵引（done/superseded）而判据仍未达成 ⇒ 按**判据载体**机械三分
      // （gap-done-unresolved-conflates-workable-with-world-gated；此前压成一个 done-unresolved，
      // 使生产事件型落成终点黑洞：任务做完了、判据仍红、机制按设计不立案 ⇒ 永久静默）：
      //   workable     —— 判据只读仓库内工作产物 ⇒ 还有 worker 能改变它 ⇒ 立案（isFilingGapState）。
      //   world-gated  —— 判据读 `.quay/<file>` 生产载体 ⇒ 真值是立案之后的未来生产事件、
      //                   ⛔ 无 worker 能产出 ⇒ 不消耗名额，走 `worldGatedRoutes` 的复读路由并留痕。
      //   unclassified —— 读不到/解析不出判据（criterion 缺失或空）⇒ 独立取值（硬规则 3b），⛔ 不 spawn。
      // ⛔ 三态共用同一前置、只分歧在载体 ⇒ 不是三条独立启发式（单一真相源 = classifyCriterionKind）。
      // ⚠️ 先读**本轮判据读数**（`verdicts`，pass 1 的 criteria[] 投影）：判据可以自陈无法评估（exit 3）
      // 而正文里没有任何 `.quay/` token ⇒ 文本分类会误判成 workable（每轮空转一个 worker，而它的真值
      // 等的是世界/人的动作）。⇒ `not-evaluated` 独占一态（taskCount null，⛔ 不与 workable 同形，
      // 硬规则 3b），`fail`/读不到回落下面的文本分类（⛔ 缺值 ≠ 为假，硬规则 6）。
      // （gap-goal-active-ac-gap-classification-ignores-round-verdict）
      const roundVerdict = verdicts === null ? null : verdicts.get(id) ?? null;
      // ⚠️ 形态二（gap-ac903-retired-goal-active-ac-phantom-workable-spawn）：AC 的**所属 GOAL 已在 store 里
      // 是一条非 active 的记录**（retired/achieved/superseded/draft）⇒ pass 1 的 gate 集合只遍历【active
      // GOAL 的 AC】（见本文件 pass 1 `for (const goal of activeGoals)`，:3479 一带）⇒ 这条 AC **本轮结构上
      // 从不被 gate** ⇒ `verdicts` 里**根本没有这个键**。这不是「判据为假」（fail），是「判据根本没被问过」
      // （缺值）——硬规则 6：缺值 = 未查 ≠ 为假。给它独立取值 `not-evaluated`（taskCount null，⛔ 与
      // `workable`/`gap` 都不同形），**绝不**回落文本分类产出一个可立案的 `workable`：那正是本形态每轮
      // 空转 spawn 一条产不出任何东西的 worker 的成因（上一条已修的是「判据自陈无法评估」，那条在
      // `verdicts` 里是**有键且值为 not-evaluated**；本条是**缺键**，两者同族但机制不同）。
      // ⛔ 判据是「GOAL **记录存在**且其 status ≠ active」——GOAL 记录**整个缺失**是另一种形态（真正的缺值，
      // 硬规则 6：不从「找不到 GOAL」推断「GOAL 已 retired」），保持今日行为（回落文本分类）。
      const goalId = String(r.goal ?? "");
      const goalRec = records.find((x) => String(x.id ?? "") === goalId && goalId.startsWith("GOAL-"));
      const neverGated = roundVerdict === null && goalRec !== undefined && String(goalRec.status ?? "") !== "active";
      if (roundVerdict === "not-evaluated" || neverGated) {
        state = "not-evaluated";
        taskCount = null;
      } else {
        state = classifyCriterionKind(r.criterion);
        taskCount = allAssociated.length; // 枚举关联数（⛔ 非布尔化，硬规则 3）
      }
    } else {
      // 有牵引但全都无法自行前进 ⇒ 按成因三态（见 `blockedReadingOf`）；否则 in-progress。
      // ⛔ 三态互不同形（硬规则 3b）：needs-human 要人、promotion 要四件套、dispatch 要查依赖/worktree，
      // 处置完全不同，压回一个 `stalled` 正是本任务修的缺陷（gap-goal-driver-blocked-taxonomy）。
      const blocked = blockedReadingOf(traction, judgment);
      if (blocked === null) {
        state = "in-progress";
        taskCount = count;
      } else {
        out.push({ goal, ac: id, state: blocked.state, taskCount: count, blocker: blocked.blocker });
        continue;
      }
    }
    out.push({ goal, ac: id, state, taskCount });
  }
  return out;
}

/** 从 records 取一条记录（GOAL/AC）的 title（读不到 ⇒ ""）。 */
function recordTitleOf(records: Array<Record<string, unknown>>, id: string): string {
  const r = records.find((x) => String(x.id ?? "") === id);
  return r ? String(r.title ?? "") : "";
}

/** 从 records 取一条 AC 的 expect（读不到 ⇒ ""）。 */
function acExpectOf(records: Array<Record<string, unknown>>, id: string): string {
  const r = records.find((x) => String(x.id ?? "") === id);
  return r ? String(r.expect ?? "") : "";
}

/** 读 ready-pool-check 的判定面（G9 stalled 第四态的结构量来源）。缺省命令 = 全池 --json；
 *  readyPoolCmd = 测试缝。读不懂/非零退出 ⇒ null（⛔ 与「零 stuck」不同形——judgment=null 时
 *  computeGoalGaps 不判 stalled，回到 in-progress）。 */
export async function readReadyPoolJudgment(root: string, readyPoolCmd: string[] | null = null): Promise<ReadyPoolJudgment | null> {
  const argv = readyPoolCmd ?? kernelSiblingArgv("ready-pool-check.ts", ["--root", root, "--json"]);
  // 机件解析不出 ⇒ null（⛔ 与「零 stuck」不同形——判据面缺失必须可区分；硬规则 3b）。
  if (argv === null) return null;
  const r = await runAsync(argv, { timeoutMs: CRITERION_TIMEOUT_MS });
  if (r.error || r.status !== 0) return null;
  let j: unknown;
  try {
    j = JSON.parse(String(r.stdout ?? "").trim());
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const obj = j as Record<string, unknown>;
  const eligibleTodoIds = new Set<string>();
  for (const c of Array.isArray(obj.candidates) ? obj.candidates : []) {
    if (c && typeof c === "object") {
      const cc = c as Record<string, unknown>;
      if (typeof cc.id === "string" && cc.eligible === true) eligibleTodoIds.add(cc.id);
    }
  }
  const excludedReadyIds = new Set<string>();
  for (const e of Array.isArray(obj.excluded) ? obj.excluded : []) {
    if (e && typeof e === "object" && typeof (e as Record<string, unknown>).id === "string") {
      excludedReadyIds.add(String((e as Record<string, unknown>).id));
    }
  }
  return { eligibleTodoIds, excludedReadyIds };
}

// ── draft AC 分诊（GOAL-010 范围② / AC-210；AC-219 修正 retire 默认分支）───────────────
// 对象集 = active GOAL 名下 status=draft 的 AC（扩 G9 的 active-only 对象集，⛔ 不影响
// computeGoalGaps 只数 active 的口径）。对每条 draft AC 出四态判决之一：
//   activate / re-anchor / needs-human / hold
// 激活判据 =「这条 AC 作为判据是否就绪」（goal 锚合法 + criterion 非空 + 无 posture），⛔ 不是
// 「有没有任务牵引」——牵引是下游调度事实，由 computeGoalGaps 四态读，不决定是否纳入判定
// （gap-goal-driver-ac-activation-gated-on-traction-not-goal-semantics）。activate 判决被 ⑧
// 消费（writeGoalStatus 翻 active）；re-anchor / needs-human / hold 仍只落痕不 flip。
// 「无任务牵引」≠「死信」——刚提案的 draft AC 天然无牵引，分诊为 activate 而非 retire→needs-human
// （AC-219，gap-meta-goal-triage-fresh-draft-not-retire）。
//
// 判决函数是纯函数（record + goal posture ⇒ decision；taskFacts 参数不再参与判决），
// ⛔ 不读进程存活/时钟——使四态可单测（goal-triage.test.mjs），并使 AC-215（posture 挡 activate）可落地。

/** 四态判决词表（AC-210 判据读它；retire 已按 AC-219 移除——「无任务牵引」≠「死信」，放弃归人）。
 *  ⛔ 加态即改判据与 AC-215 的「其余三态」口径。 */
export const TRIAGE_DECISIONS = ["activate", "re-anchor", "needs-human", "hold"] as const;
export type TriageDecision = (typeof TRIAGE_DECISIONS)[number];

/** 一条 draft AC 的分诊落痕：ac 唯一、decision ∈ 四态、reason 非空（逐条落痕，硬规则 3 枚举不布尔）。 */
export interface TriageEntry {
  ac: string;
  decision: TriageDecision;
  reason: string;
}

/** 对一条 draft AC 出四态判决之一。纯函数、确定性、⛔ 不读进程存活/时钟。
 *
 * 输入：
 *  - record     该 draft AC 的 goal-store 视图模型（id / goal / criterion / expect / …）
 *  - goalPosture 所属 GOAL 的 posture（AC-215 的读取端，本任务只收不读——production 侧由 AC-215
 *               从 goal 记录读出后传入；非空即视为「declared hold」，具体词表由 AC-215 定）
 *  - taskFacts  readTaskFacts 的读数（可能 null = 读不到 tasks）。⛔ 不再参与判决——激活判据是
 *               「这条 AC 作为判据是否就绪」，不是「有没有任务牵引」（牵引由 computeGoalGaps 四态
 *               读，不决定是否纳入判定——gap-goal-driver-ac-activation-gated-on-traction-not-
 *               goal-semantics）。
 *
 * 判决顺序（每条各判一个可区分的前置，⛔ 顺序即语义）：
 *  1. re-anchor   goal 锚缺失/非法（非 GOAL-NNN）⇒ 需重指向一条 GOAL-NNN
 *  2. needs-human criterion 缺失/空 ⇒ 无法评估，需人补判据或确认退役
 *  3. hold        goal 声明 posture ⇒ 按住不激活（尊重人「先测量后承诺」的姿态，AC-215）
 *  4. activate    其余（结构完备 = goal 锚合法 + criterion 非空 + 无 posture）⇒ 建议激活进入
 *                 判定。「无任务牵引」≠「死信」也≠「不激活」——刚提案的 draft AC 天然无牵引，
 *                 激活后 computeGoalGaps 会看见它并立案（⛔ 不判退役，AC-219）
 */
export function triageDraftAc(
  record: Record<string, unknown>,
  goalPosture: string | null | undefined,
  taskFacts: Array<{ id: string; status: string | null; goalAc: string | null }> | null,
): TriageEntry {
  const ac = String(record.id ?? "");
  const goalRef = String(record.goal ?? "").trim();
  const criterion = String(record.criterion ?? "").trim();
  const posture = typeof goalPosture === "string" ? goalPosture.trim() : "";

  if (goalRef === "" || !/^GOAL-\d{3,}$/.test(goalRef)) {
    return { ac, decision: "re-anchor", reason: `goal 锚缺失/非法（"${goalRef}"）——需重指向一条 GOAL-NNN` };
  }
  if (criterion === "") {
    return { ac, decision: "needs-human", reason: "无 criterion——无法评估，需人补判据或确认退役" };
  }
  if (posture !== "") {
    return { ac, decision: "hold", reason: `goal 声明 posture "${posture}"——按住不激活（尊重人姿态）` };
  }
  return { ac, decision: "activate", reason: "结构完备（goal 锚合法 + criterion 非空 + 无 posture）——这条 AC 作为判据已就绪，建议激活进入判定（牵引由 computeGoalGaps 读，不决定是否纳入判定）" };
}

// ── ⑧b 激活被能力闸拒绝时的【具名阻塞读数】（gap-meta-writegoalstatus）──────────────────────────
//
// 缺陷形态（本读数存在的唯一理由）：⑧ 对分诊判 activate 的 draft AC 调 writeGoalStatus ⇒ goal-store
// 的能力闸（Core `criterion-capability.ts`，**不可**被 `--force` 越过）拒绝 ⇒ 此前只留下
// `flips{ok:false, reason:<散文>}`。没有任何消费者读 `ok:false`，而「缺失载体路径」埋在
// writeGoalStatus **截断到 200 字符**的 stderr 里（前缀就占 ~150 字符）⇒ 那条 draft AC 每轮重判、
// 永不激活，也永不进入缺口环（`computeGoalGaps` 只数 active AC）——「被能力闸挡住」与「还没轮到」
// 在读法上同形（硬规则 3b），而它的缺失载体因此永不被委托。
//
// ⇒ 本读数把那次拒绝落成**具名条目**：ac + cause + **枚举出的缺失载体路径**。
// ⛔ 纯读数：不改任何 flip / spawn / 分诊判定。
// ⛔ 路径**不从散文里抠**：由 Core 的**同一份**能力判定器在本进程重判得到（单一实现，硬规则 5b）。
//    只有「cause 的稳定码」在复判没复现时退回 store 回传文本里那个码（见 classifyActivationRefusal）。

/** 阻塞成因词表（轮记录口径，枚举——硬规则 3）。
 *
 *  ⚠️ 它与 store 的机读码是**近形词**，且这是**记录在案的**、⛔ 不是笔误：
 *   · `criterion-capability-unevaluated` = 判据的能力无法被认证（Core `uncertifiable-executed-artifact`
 *     轴：判据**执行**的载体在它将要运行的那棵树里不存在）；
 *   · `criterion-side-effect` = 工作区**声明**了这条判据会写（Core 轴 1/2）。
 *  store 自己的稳定码 `criterion-capability-unevaluable`（`-able` 结尾）**逐字**存在 `storeCode`
 *  字段里。⛔ 不要「统一」两者：一个是对外词表（本任务的 AC 契约钉死了它的拼写），一个是 store 的
 *  诊断码；改任一都会静默打断读另一边的消费者（硬规则 5b）。 */
export const ACTIVATION_BLOCKED_CAUSES = ["criterion-capability-unevaluated", "criterion-side-effect"] as const;
export type ActivationBlockedCause = (typeof ACTIVATION_BLOCKED_CAUSES)[number];

/** 一条被能力闸拒绝的 draft AC 激活（⑧ 的失败半边）的具名落痕。 */
export interface ActivationBlockedReading {
  /** 被拒的 draft AC id。 */
  ac: string;
  /** 它所属的 GOAL id（分诊对象集按 active GOAL 过滤得来）。 */
  goal: string;
  /** 阻塞成因（见 `ACTIVATION_BLOCKED_CAUSES`）。 */
  cause: ActivationBlockedCause;
  /** store 回传的稳定码，逐字（⛔ 不改写）。null = 复判没复现且回传文本里也无码可认。 */
  storeCode: string | null;
  /** 判据**执行**而运行树里不存在的载体路径（Core `uncertifiable-executed-artifact` 的 `detail`，
   *  判据里的写法原样）。**这就是修的人要造的那个文件**。枚举（硬规则 3）。
   *  ⚠️ `[]` 有两种成因，靠 `carrierReading` 区分，⛔ 不与「复核过且无缺失载体」同形。 */
  missingCarriers: string[];
  /** 命中的 Core 轴（`CapabilityRule` 词表，枚举）。 */
  rules: string[];
  /** 载体枚举的来源：`judged` = 本进程用 Core 同一判定器复判得到；`not-reproduced` = 复判没复现
   *  store 的拒绝（判时那棵树与本地不同，例如 workspace 是某个 git 仓库的子目录）⇒ 载体清单不可
   *  归因。⛔ 两者不同形（硬规则 3b）。 */
  carrierReading: "judged" | "not-reproduced";
  /** store 的拒绝原文（**可能已被 writeGoalStatus 截断到 200 字符**）——它是证据，不是索引。 */
  reason: string;
}

/** 把一次「激活写失败」分类成具名阻塞条目；`null` ⇒ 这次拒绝**不是**能力闸造成的（调用方据此不落
 *  条目，⛔ 不把其它失败——锁超时、锁被占、usage 错——伪装成「判据能力有问题」）。
 *
 *  `criterion` 取自**轮开始时**的 records 快照：那正是 ⑧ 拿去激活的同一条记录，两者不会互相漂移。
 *  `root` 与 store 判据运行树同源：store 在激活路径上用 `resolveGitRoot(<root>/goals) ?? <root>`；
 *  这里传 workspaceRoot（生产布局与裸目录夹具下二者相同）。若某个布局下二者不同，复判会落
 *  `not-reproduced` 分支并保留 store 的码——⛔ 不会静默落成「无缺失载体」（硬规则 3b）。 */
export function classifyActivationRefusal(
  root: string,
  entry: { ac: string; goal: string; criterion: string },
  reason: string,
): ActivationBlockedReading | null {
  const criterion = typeof entry.criterion === "string" ? entry.criterion : "";
  const j = criterion.trim() === ""
    ? null
    : judgeCriterionCapability(criterion, { root, declaration: readCapabilityDeclaration(root) });
  if (j !== null && j.capability !== "read-only") {
    return {
      ac: entry.ac,
      goal: entry.goal,
      cause: j.capability === "not-evaluated" ? "criterion-capability-unevaluated" : "criterion-side-effect",
      storeCode: j.code,
      // ⛔ 只收 `uncertifiable-executed-artifact`：另外三条轴（声明的写命令 / 真实端点 / @real-infra
      // 载体）**没有**「缺失载体」可言——它们的修法是改声明或改判据，不是造文件。混在一起会让
      // 「该造哪个文件」读不出来。
      missingCarriers: j.reasons.filter((r) => r.rule === "uncertifiable-executed-artifact").map((r) => r.detail),
      rules: j.reasons.map((r) => r.rule),
      carrierReading: "judged",
      reason,
    };
  }
  // 复判没复现 ⇒ 只有 store 回传文本里点名的稳定码能证明这次拒绝确实是能力闸。码出现在拒绝串的
  // 最前面（截断点之前），所以这一步对截断不敏感。
  const m = /criterion-(capability-unevaluable|side-effect):/.exec(reason);
  if (m === null) return null;
  return {
    ac: entry.ac,
    goal: entry.goal,
    cause: m[1] === "side-effect" ? "criterion-side-effect" : "criterion-capability-unevaluated",
    storeCode: `criterion-${m[1]}`,
    missingCarriers: [],
    rules: [],
    carrierReading: "not-reproduced",
    reason,
  };
}

// ── G9 缺口语义环（spawn 短命 agent 经 ABI 立案，照 promotion-driver 的 fix-worker 现成形态）──────

/** gap-filing agent 的 prompt：一条 gap AC 的结构化信息（goal/ac/title/expect），⛔ 非散文指令。
 *  agent 立案必须经 quay-file-task（其【按机制去重】步骤防重复立案）；文件须带顶层 goal_ac 供下一轮
 *  readTaskFacts 独立复核（⛔ 不信 agent 自述）。
 *
 *  去重规则**按成因分叉**（`gap.state`）：`gap` 是「从未有人处理」（任何状态的既有认领都算重复）；
 *  `workable` / `standing-violated` / `active-goal-violated` / `frozen-violated` 是「判据此刻为假而
 *  既有认领已 done」
 *  （done 的既有认领恰恰是**回归 / 修得不彻底**的证据，⛔ 不是重复——按 `gap` 的口径去重会让 agent
 *  每轮都拒绝立案，该缺口就永远没有执行者）。
 *  ⛔ 只对**可立案态**（`isFilingGapState`）有意义：`world-gated`（无 worker 能产出该生产事件）与
 *  `unclassified`（判据读不到）**不该**走到这里（`runGapSpawnPass` 的选取面已排除它们）。
 *
 *  `escalation`（`gap-meta-reconcilegoalfiling`）：该 AC 的上一次立案**已因去重而空手**（
 *  `goalFilingDeadEnds` 的 `rung:"escalate"`）⇒ 追加一段**升级段**，把「本轮只许产出两种载体之一」
 *  写成硬约束。⛔ 不是为了「提醒得更醒目」：上一轮已经说了 done 不算重复，agent 仍然停了，所以这一段
 *  改的是**命题**（只许两种终态 + 不许再因去重停下），不是语气。⛔ 只在 regressed 臂追加——`gap` 态的
 *  去重是对的，给它加升级段会诱导它重复立案。 */
export function buildGapWorkerPrompt(gap: GoalGap, goalTitle: string, acTitle: string, acExpect: string, root: string, escalation?: { attempts: number; blockedBy: string[] }): string {
  const standing = gap.state === "standing-violated";
  const frozen = gap.state === "frozen-violated";
  const activeGoal = gap.state === "active-goal-violated";
  const workable = gap.state === "workable";
  // ⛔ 三态都属「判据此刻为假而既有认领已 done」这一**去重口径**（done 的既有认领是回归的证据，
  // 不是重复）；本臂（active-goal-violated）同样如此——它由 GOAL 记录的 active 状态取得成员资格，
  // 与 standing（`long-term: true`）是不同声明、不同 prompt 文本，但去重规则相同。
  const regressed = standing || frozen || activeGoal || workable;
  return [
    frozen
      // ⛔ 口径必须是**可核的**：这里曾逐字写「No other mechanism re-runs it, so without a task it
      // stays false forever」——自 AC-242 successor 引入**有界轮转**（每轮抽 subset 重跑、并按年龄排序）
      // 后这句是**假的**，且与 `checkStalePass` 自己的设计注释（「the tail stops being frozen and starts
      // meaning 'the last time we actually looked'」）互相矛盾。⇒ 改为陈述**本轮真的做了什么**：
      // 立案前对这条 AC 跑过一次 criterion（直接量），所以「此刻为假」是**量出来的**，不是台账尾的
      // 陈旧读数（gap-frozen-violated-files-on-stale-verdict）。
      ? "You are a gap-filing agent in the quay repo. An achieved goal criterion (AC) that has LEFT the reverify scope — its GOAL is no longer active and it is NOT declared `long-term: true` — is recorded as CURRENTLY FALSE in the gate ledger. This round RE-RAN its criterion directly before filing (the filing is a direct measurement, not a stale ledger tail), so the criterion is false as of now."
      // ⛔ 常设口径同样必须陈述**本轮真的做了什么**（同 frozen 半边，gap-standing-violated-false-
      // spawn-no-prefiling-recheck）：I5 的那次读数是本轮的、没有时差，但它只有**一次** —— 所以
      // 「此刻为假」是**立案前重跑一次后仍然为假**（两次直接量一致），不是一个孤立的单次读数。
      // 这句不是修辞：它把「一次环境类失准」与「真的回归」在下游 agent 眼里区分开（本任务立案的
      // 正是前者被当成后者）。
      : standing
        ? "You are a gap-filing agent in the quay repo. A STANDING goal criterion (AC) — declared `long-term: true`, already achieved — now FAILS again: the guarantee it asserts has regressed. This round RE-RAN the criterion before filing and it failed a SECOND time, so the regression is confirmed by two independent measurements, not by a single reading."
        : activeGoal
          // ⛔ 与 standing 半边**必须分开**（硬规则 3b）：本臂的成员是「GOAL 仍 active」，⛔ 从未声明
          // `long-term`，说成「常设保证回归了」会给下游 agent 指错病（它会去查那份不存在的声明）。
          // 陈述的也必须是**本轮真的做了什么**：读数就是本轮 pass 1 对这条 AC 跑出的 verdict（直接量、
          // 无时差）——⛔ 不写「复核过两次」（本态不保证有第二次读数）。
          ? "You are a gap-filing agent in the quay repo. An ACHIEVED goal criterion (AC) whose GOAL is STILL ACTIVE now FAILS. Its GOAL has not been closed, so this AC is still a live criterion of it — but it is already marked achieved, which means no todo/ready/needs-human task owns the failure. This round's gate RAN its criterion directly and it exited non-zero; no todo/ready/needs-human task advances it right now."
          : workable
          // ⛔ 与 `gap` 的口径必须分开：`workable` 的关联任务**存在但全已 done/superseded**——工作做过了、
          // 判据仍未达成（做的不够 / 复验没过）。按 `gap`「从未有人处理」的去重口径立案会被 agent 每轮
          // 拒绝（既有认领已存在），缺口就永远没有执行者。
          ? "You are a gap-filing agent in the quay repo. A goal criterion (AC) is still FALSE while every task that claimed it is already done/superseded — the earlier work did NOT hold. Its truth is a repo working product (code / file / test), so a new task CAN still change it. No todo/ready/needs-human task advances it right now."
          : "You are a gap-filing agent in the quay repo. A goal criterion (AC) has a structural gap: no todo/ready/needs-human task advances it.",
    `Repo root: ${root}.`,
    `goal_id=${gap.goal} goal_title=${goalTitle}`,
    `ac_id=${gap.ac} ac_title=${acTitle}`,
    `ac_expect=${acExpect}`,
    // ⛔ Name the tool EXACTLY (namespace included). The former wording "(goal_get MCP)" was
    // accurate only as a description; on the aggregator `goal_get` did not exist at all
    // (gap-goal-get-meta-get-mcp-name-collision), and an agent reading it called the
    // nearest-sounding `meta_get` instead, got `no such META: AC-326`, and fell back to grep.
    // The tool now exists (registerGoalHandlers in Core's aggregator) AND the name is pinned so
    // no nearest-name substitution is possible.
    // ⛔ Same rule for the SKILL, and it failed the same way (gap-meta-buildgapworkerprompt —
    // the sibling of the goal_get fix above, in the very same prompt, hard rule 5b): the registry
    // name is `quay:quay-file-task`, and the bare `quay-file-task` this line used to carry made the
    // filing agent's Skill call return `Unknown skill: quay-file-task` — so the gap silently lost
    // its only executor (the driver only saw "the agent filed nothing").
    "Read the AC record via the `goal_get` MCP tool (`mcp__plugin_quay_quay__goal_get`) to understand the work it demands, then file ONE child task that closes this gap via the `quay:quay-file-task` skill (Skill tool).",
    ...(regressed
      ? [
          "The `quay:quay-file-task` skill performs MECHANISM-BASED dedup: if a task claiming this AC via a top-level `goal_ac:` field is still IN FLIGHT (todo/ready/needs-human), do NOT file a duplicate — report the existing task id instead.",
          "⚠️ A `done`/`superseded` task claiming this AC is NOT a duplicate here — it is evidence the earlier fix did not hold. The criterion must be TRUE NOW, so file a NEW task that makes it true again (and say in the task body why the earlier fix did not hold).",
          // frozen-violated 的三条终态（DoD）：⛔ 声明 long-term 是【搬进复验域】而不是消解——它让
          // 「无主红」变成「每轮被重跑的红」，只在「这条保证今天仍必须为真」时才成立。
          ...(frozen
            ? [
                "Legal terminal states for this AC (the driver re-files you every round until one holds): (a) make the criterion TRUE again, so the ledger tail flips to pass; (b) `superseded` the AC record with a WRITTEN reason that the guarantee it asserted is no longer the repo's intent; (c) declare `long-term: true` ONLY IF the guarantee must stay in re-verification — that moves it into the AC-216 reverify scope (re-run every round), it does NOT resolve it.",
              ]
            : // active-goal-violated 的终态：⛔ 声明 `long-term: true` 在这里**不是**一个终态——它已经在
              // 复验域内（GOAL 尚 active），声明不会改变任何东西。真正能关掉它的只有「判据重新为真」或
              // 「这条判据不再是仓库意图」（ps. 若判据本身已过期——例如它锚在一个不可重现的窗口上——
              // 那属于人的裁定，agent 可把该判断写进任务体，但⛔ 不得自己放宽判据）。
              activeGoal
              ? [
                  "Legal terminal states for this AC (the driver re-files you every round until one holds): (a) make the criterion TRUE again, so this round's gate verdict flips to pass; (b) `superseded` the AC record with a WRITTEN reason that the criterion it asserts is no longer the repo's intent. ⛔ Declaring `long-term: true` resolves NOTHING here — the AC is already inside the AC-216 reverify scope because its GOAL is still active.",
                  "⛔ Do NOT loosen, re-anchor or re-tick the criterion to make it pass — if the red is a measurement you cannot change, file the task as `needs-human` and say so in its body; a human ruling is the terminal state, not a rewritten criterion.",
                ]
              : []),
        ]
      : [
          "The `quay:quay-file-task` skill performs MECHANISM-BASED dedup: if a task already claims this AC via a top-level `goal_ac:` field (ANY status, including needs-human), do NOT file a duplicate — report the existing task id instead.",
        ]),
    // 升级段（只在 regressed 臂 + 上一轮已去重空手时出现）：⛔ 不得与普通段合并——普通段说「done 不是
    // 重复」，升级段说的是「所以你只许产出载体，⛔ 不许再停」，两者是**不同强度**的命题。
    ...(regressed && escalation !== undefined
      ? [
          `⚠️ THIS IS A REPEAT FILING, NOT A FIRST ONE: ${escalation.attempts === 1 ? "one previous round" : `${escalation.attempts} previous rounds`} for this AC ended \`not-filed / deduped-by-skill\`${escalation.blockedBy.length > 0 ? ` — stopped by the existing claim(s) ${escalation.blockedBy.map((id) => `\`${id}\``).join(", ")}` : ""}. A silent repeat is NOT an acceptable outcome for this round.`,
          "You have exactly TWO legal outcomes — produce ONE of them:",
          "(a) a REAL CARRIER: file the task with top-level `goal_ac:` for this AC and leave it in flight (todo/ready). A `done`/`superseded` task claiming this AC does NOT block this — it is evidence the earlier fix did not hold (the `quay:quay-file-task` skill's dedup step says the same for a regressed criterion).",
          "(b) an EXPLICIT NEEDS-HUMAN CARRIER: if the red is a measurement no worker can change, still file the task carrying `goal_ac:` for this AC and then move it to `status: needs-human` (via the `task_write` MCP tool) with a body that says what only a human can decide. Filing NOTHING is not this branch — a needs-human CARRIER must exist.",
          "⛔ Do NOT terminate this round with another dedup stop. If you nonetheless conclude a dedup is genuinely correct, you must name WHICH task id and WHICH mechanism — the driver records that as a dead end and hands the AC to a human instead of re-sending this prompt.",
        ]
      : []),
    `The filed task MUST carry top-level frontmatter \`goal_ac: ${gap.ac}\` so the driver's next round can independently verify it (readTaskFacts counts goal_ac).`,
  ].join("\n");
}

/** gap-filing agent argv = launchArgv("fix-worker", <prompt>)（短命，launcher/model/--bare 由
 *  .quay/profiles.yml 的 profiles/roles 承载——AC140 单一构造点；⛔ 本任务 Touches 不含 profiles.yml，
 *  故复用既有 fix-worker role 的 profile，语义由 prompt 承载）。gapWorkerCmd 覆盖【前缀】时把
 *  prompt 作为末参数追加（测试缝捕获真实 prompt，同 promotion 的 --fix-worker-cmd）。 */
export function buildGapWorkerArgv(gap: GoalGap, goalTitle: string, acTitle: string, acExpect: string, root: string, gapWorkerCmd?: string | null, escalation?: { attempts: number; blockedBy: string[] }): string[] {
  const prompt = buildGapWorkerPrompt(gap, goalTitle, acTitle, acExpect, root, escalation);
  if (gapWorkerCmd != null) {
    const prefix = splitArgs(gapWorkerCmd);
    if (prefix.length === 0) return launchArgv("fix-worker", prompt, root);
    return [...prefix, prompt];
  }
  return launchArgv("fix-worker", prompt, root);
}

/** 充分性卡死信号的 agent prompt（AC1）。⛔ 与 buildGapWorkerPrompt 是**两个命题**，故两份 prompt
 *  ⛔ 不合并：G9 问的是「某条 AC 没人推进」（判定对象上的缺口），本条问的是「这组 AC 的**定义**没有
 *  覆盖 GOAL 的退出条件」（判定输入上的缺口）。合并会把「AC 全绿而目标不成立」这条形态重新藏回
 *  「有缺口」里——而那正是本任务立案的那两个实例的共同形态。
 *
 *  ⛔ 边界（同 G9 环 + DIR-131）：只**提议**、只**立案**，⛔ 不写 goal-store、⛔ 不翻任何状态。
 *  proposer 是语义 agent（不是 driver 自己），因为「该补哪条 AC / 退出条件是否写过头」是内容判断，
 *  不是计算——driver 只负责把「判官已经说了不够」这件事变成有人看得见的立案。 */
export function buildSufficiencyFollowupPrompt(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  root: string,
  elapsedMs: number,
): string {
  const gid = String(goal.id ?? "");
  const title = String(goal.title ?? "").replace(/\s+/g, " ").trim();
  const body = String(goal.body ?? "");
  const exit = exitConditionsText(body).trim();
  const acs = inScopeAcs.map(
    (ac) => `  - ${String(ac.id ?? "")}: ${String(ac.title ?? "").replace(/\s+/g, " ").trim()}\n    expect: ${String(ac.expect ?? "").replace(/\s+/g, " ").trim()}`,
  );
  // card-facing 摘要的机械句（⛔ 零 LLM：句子按机械分支选定、不生成）。**句子由产生该裁决的同一个
  // 函数选定**：先问 `goalSufficiencyVerdict`——它不是 `insufficient` ⇒ 没有机械句（语义裁决的卡片摘要
  // 仍由下方「quote VERBATIM」的既有指令承载）；是 ⇒ 用裁决自己的谓词 `hasExitConditions` / 零在域 AC
  // 区分两条机械句。⛔ 不在这里重推 `exit === ""` 那份平行判据：dogfood `c2-0lg3ed` 的形态就是「句子由
  // 一个本地重写的谓词选定」——谓词与裁决一旦漂移，卡片就把作者支到错的修法（合并标题读成「缺节」）。
  const verdict = goalSufficiencyVerdict(goal, inScopeAcs);
  const mechanicalReason =
    verdict !== "insufficient"
      ? null
      : !hasExitConditions(body)
        ? `${gid} 充分性 insufficient：正文缺非空 ## 退出条件 节`
        : acs.length === 0
          ? `${gid} 充分性 insufficient：在域 AC 集合为空`
          : null;
  return [
    "You are a goal-sufficiency follow-up agent in the quay repo. A goal's sufficiency judge has rendered a DETERMINATE verdict of `insufficient` for this goal, and that verdict has stayed unchanged well past one full judge+look cycle. The verdict means: the goal's in-scope AC set does NOT cover the goal's exit conditions.",
    "⛔ No other mechanism consumes this verdict. It has been repeating in the round log every round with nobody acting on it, so the goal will stay stuck at `active` forever unless someone changes either the AC set or the exit-conditions text. That is the job your task creates.",
    `Repo root: ${root}.`,
    `goal_id=${gid}`,
    `goal_title=${title}`,
    `elapsed_since_first_observed_ms=${elapsedMs}`,
    "## The goal's exit conditions (verbatim)",
    exit === ""
      ? "(NONE — the goal body carries no non-empty `## 退出条件` section. That absence is ITSELF why the mechanical layer judged `insufficient`, without ever consulting the semantic judge.)"
      : exit,
    "## The in-scope AC set that was judged insufficient",
    acs.length === 0
      ? "  (EMPTY — this goal has zero in-scope ACs. That emptiness is ITSELF why the mechanical layer judged `insufficient`.)"
      : acs.join("\n"),
    "## Your job",
    "Read the goal record via the `goal_get` MCP tool (`mcp__plugin_quay_quay__goal_get`) and whatever repo sources you need. Then PROPOSE — you do NOT apply — exactly one of:",
    "  (a) a candidate NEW AC, with a runnable criterion, that closes a gap between the exit conditions and the current AC set; or",
    "  (b) a REVISION of the exit-conditions / scope text, if the exit conditions as written demand more than this goal should.",
    "In the task body: quote VERBATIM the exit condition (or the part of the goal title) that is currently uncovered, say why the existing AC set does not cover it, and say why your proposal does. A proposal that does not name the uncovered part is not reviewable and will be rejected.",
    ...(mechanicalReason === null
      ? []
      : [
          "The task body MUST also carry a card-facing decision summary, VERBATIM (the sentence is mechanically determined — copy it exactly, ⛔ do not reword or regenerate it). Put it in exactly ONE of these two places:",
          `  (a) inside a \`## Needs-Human\` section, as the line \`阻碍原因：${mechanicalReason}\`; or`,
          `  (b) as the FIRST line of the \`## Proposal\` section: \`${mechanicalReason}\`.`,
        ]),
    "⛔ Do NOT write the goal store. ⛔ Do NOT mark any GOAL or AC achieved / active / draft / retired. ⛔ Do NOT edit `goals/*.md`. Your product is a TASK, not a state change — a human decides the AC set.",
    // ⛔ NAMESPACED, for the same reason as buildGapWorkerPrompt above (gap-meta-buildgapworkerprompt
    // covers both prompt builders): a bare `quay-file-task` is not a registered skill name.
    "File ONE task via the `quay:quay-file-task` skill (Skill tool). ⛔ Not more than one. If an in-flight task already proposes an AC / exit-condition change for this goal, do NOT file a duplicate — report that task's id instead.",
    "Then move it to `status: needs-human` (task_write MCP) so a human reviews the proposal before it is dispatched as work.",
  ].join("\n");
}

/** 信号 agent argv = launchArgv("fix-worker", <prompt>)（短命；launcher/model/--bare 由 .quay/profiles.yml
 *  的 profiles/roles 承载——AC140 单一构造点）。⛔ 复用既有 fix-worker role 的 profile（语义由 prompt
 *  承载），与 G9 缺口环同一个角色——两者都是「读→建议→立案」的一次性语义 agent。followupCmd 覆盖
 *  【前缀】时把 prompt 作为末参数追加（测试缝捕获真实 prompt，同 --gap-worker-cmd）。 */
export function buildSufficiencyFollowupArgv(
  goal: Record<string, unknown>,
  inScopeAcs: Array<Record<string, unknown>>,
  root: string,
  elapsedMs: number,
  followupCmd?: string | null,
): string[] {
  const prompt = buildSufficiencyFollowupPrompt(goal, inScopeAcs, root, elapsedMs);
  if (followupCmd != null) {
    const prefix = splitArgs(followupCmd);
    if (prefix.length === 0) return launchArgv("fix-worker", prompt, root);
    return [...prefix, prompt];
  }
  return launchArgv("fix-worker", prompt, root);
}

/** gap spawn 的诊断日志目录（相对 workspace root）。**子进程直写文件，父进程一个字节都不读**：
 *  管道（`stdio: pipe`）是 ref 住父进程事件循环的句柄，把子进程的输出接回本进程就等于把「等它退出」
 *  换了个名字——那正是本目录存在的原因。落在 `.quay/` 下 ⇒ 不进 `quay-runtime-artifacts.txt`（该清单只
 *  收 `.quay/` 之外、quay-init 的 `.quay/*` 规则覆盖不到的运行时载体），见其 INCLUSION CRITERION。 */
export const GAP_SPAWN_LOG_DIR_REL = path.join(".quay", "goal-gap-spawn-logs");

/** 一次 gap spawn 的**发起**读数（⛔ 不含退出码：本轮不等它退出，见 `spawnGapWorker`）。 */
export interface GapWorkerSpawnResult {
  /** 枚举，⛔ 不是布尔（硬规则 3）：`launched` = 子进程已起（pid 拿到，posix_spawn 成功）；
   *  `spawn-failed` = 起不来（空 argv / 日志打不开 / 可执行文件缺失）。两者**不共用**取值。 */
  state: "launched" | "spawn-failed";
  pid: number | null;
  error: string | null;
  /** 该次 spawn 的完整 stdout/stderr 落盘路径 + 退出 footer（见 file 尾行）；spawn 前就打不开 ⇒ null。 */
  logPath: string | null;
}

/** 子进程退出后回传给**后台**监督者的读数（⛔ 不进本轮轮记录：轮记录在它退出之前就已写出）。 */
export interface GapWorkerExit {
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
}

/** 日志文件名里的标签净化（只留 `[A-Za-z0-9._-]`；空 ⇒ `spawn`）。 */
function spawnLogLabel(label: string): string {
  return String(label).replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "spawn";
}

/** 本进程内的 spawn 序号（同一毫秒内两次 spawn 不得撞文件名）。 */
let gapSpawnSeq = 0;

/** 一条 spawn 的日志路径（`<root>/.quay/goal-gap-spawn-logs/<ISO>-<pid>-<seq>-<label>.log`）。 */
export function gapSpawnLogPath(root: string, label: string): string {
  gapSpawnSeq += 1;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(root, GAP_SPAWN_LOG_DIR_REL, `${stamp}-${process.pid}-${gapSpawnSeq}-${spawnLogLabel(label)}.log`);
}

/** 向日志追加一行（失败 ⇒ 静默：日志是诊断面，⛔ 不得因为写不动它就影响 spawn）。 */
function appendSpawnLog(logPath: string | null, line: string): void {
  if (logPath === null) return;
  try {
    fs.appendFileSync(logPath, `${line}\n`);
  } catch { /* 诊断面写失败不致命 */ }
}

/** spawn 一个短命 gap-filing agent（`claude -p`，或 gapWorkerCmd 覆盖前缀）——**只起，不等待**。
 *
 *  ⛔ 为什么不再 spawnSync（gap-meta-goaldriverroutines 的缺陷）：spawnSync 把**共享 anchor 的整个事件
 *  循环**按住，最长 `spawn_cap × gap_worker_timeout_ms`（生产值 900s/条）。按住期间：①本轮写不出轮记录
 *  ⇒ 心跳 stale；②`runRoutineWithWatchdog` 的 `setTimeout` 看门狗**结构上无法 fire**（定时器只在事件
 *  循环空闲时触发）；③anchor 里其他 kind 的心跳一起停（gap-meta-runroutinewithwatchdog 修的是 quality
 *  路径的同一类缺陷，goal 路径漏了）。⇒ 本函数改成 **detached + 文件 stdio + unref**：父进程一拿到 pid
 *  就返回，子进程的输出直写 `logPath`，退出后由一条 **unref 的后台监督链**补 footer 并回调 `onExit`。
 *
 *  ⛔ `spawn()` 失败**同步可判**：uv_spawn 失败（ENOENT/EACCES）时 Node 不填 `child.pid` ⇒ 不用等
 *  `error` 事件就能区分「起了」与「起不来」（硬规则 3b：起不来不得与起了同形）。错误详情由 `error`
 *  事件补进日志。
 *
 *  ⛔ 超时**不是**「本轮等 900s 再看」：`timeoutMs` 到期由后台监督链 SIGKILL 整个进程组（detached ⇒ 子
 *  进程是组长；⛔ 不用 `child.kill` ——那只会杀 `sh -c '…'` 留下孙进程），footer 记 `timedOut=true`。
 *  监督链与它的定时器全部 `unref()`：**它们不得成为「父进程为什么还活着」的答案**（硬规则 4b；进程
 *  退出时子进程作为 detached 进程继续跑完——spawn 即达成）。
 *
 *  ⛔ `spawn` 即达成；⛔ 不验证立没立案（下一轮 `readTaskFacts` 独立复核），⛔ 不信 agent 自述。 */
export function spawnGapWorker(
  argv: string[],
  root: string,
  timeoutMs: number = GAP_WORKER_TIMEOUT_MS_DEFAULT,
  opts: { label?: string; onExit?: (r: GapWorkerExit) => void } = {},
): GapWorkerSpawnResult {
  if (!Array.isArray(argv) || argv.length === 0) {
    return { state: "spawn-failed", pid: null, error: "empty gap-worker argv", logPath: null };
  }
  const logPath = gapSpawnLogPath(root, opts.label ?? argv[0] ?? "spawn");
  let fd: number;
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fd = fs.openSync(logPath, "a");
  } catch (e) {
    return { state: "spawn-failed", pid: null, error: `cannot open spawn log ${logPath}: ${(e as Error).message}`, logPath: null };
  }
  let child: ReturnType<typeof spawn>;
  try {
    // ⛔ detached：子进程自成进程组（超时按组 SIGKILL 才杀得干净），且父进程先死时它继续跑完。
    // ⛔ stdio 一律不接管道：文件 fd 与 /dev/null 都不 ref 父进程的事件循环。
    child = spawn(argv[0], argv.slice(1), { cwd: root, detached: true, stdio: ["ignore", fd, fd] });
  } catch (e) {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    return { state: "spawn-failed", pid: null, error: `spawn threw: ${(e as Error).message}`, logPath };
  }
  // 父进程自己的 fd 用不上了——子进程已 dup 一份。
  try { fs.closeSync(fd); } catch { /* ignore */ }
  appendSpawnLog(logPath, `[goal-driver] spawn argv0=${argv[0]} at=${new Date().toISOString()}`);

  if (child.pid == null) {
    child.on("error", (e) => appendSpawnLog(logPath, `[goal-driver] spawn-failed: ${e.message}`));
    return { state: "spawn-failed", pid: null, error: `spawn returned no pid (binary missing/unexecutable? see ${logPath})`, logPath };
  }
  const pid = child.pid;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
      }
    }, timeoutMs);
    // ⛔ 定时器不得锚住父进程（见函数头注释）。
    if (typeof (timer as unknown as { unref?: () => void }).unref === "function") {
      (timer as unknown as { unref: () => void }).unref();
    }
  }
  child.on("error", (e) => appendSpawnLog(logPath, `[goal-driver] spawn error: ${e.message}`));
  child.on("close", (code, signal) => {
    if (timer) { clearTimeout(timer); timer = null; }
    appendSpawnLog(
      logPath,
      `[goal-driver] spawn exit: code=${code === null ? "null" : code} signal=${signal ?? "none"} ` +
      `timedOut=${timedOut} at=${new Date().toISOString()}`,
    );
    try { opts.onExit?.({ exitCode: code, signal: signal ?? null, timedOut }); } catch { /* 回调失败不杀进程 */ }
  });
  // ⛔ 不锚住父进程：本轮不等待它（本函数存在的全部意义）。
  child.unref();
  return { state: "launched", pid, error: null, logPath };
}

/** 一条 gap spawn 的逐条**发起**读数（ac · goal · state · pid · error · logPath）。
 *
 *  ⛔ 本结构**不再带 exitCode / stdout / stderr / timedOut**：本轮不等子进程退出（见 `spawnGapWorker`），
 *  退出码与完整输出在 `logPath` 指向的文件里（末行 footer 带 code/signal/timedOut）。诊断面没有消失——
 *  gap-fix-worker-spawn-zero-diagnostic-info 要的「卡在哪一步」由该文件回答，而且比原先的 4000 字符尾部
 *  截断**更完整**。⛔ 不要为了「留个字段」把退出码塞回轮记录：那是**读不到的字段**（写轮记录时子进程还
 *  在跑），恒 null 的字段与「没跑起来」同形（硬规则 3b/4）。 */
export interface GapSpawnOutcome {
  ac: string;
  goal: string;
  state: "launched" | "spawn-failed";
  pid: number | null;
  error: string | null;
  logPath: string | null;
}

// ── 立案台账（.quay/goal-filing.jsonl）：spawn → filed/not-filed 的可核实生命周期 ────────────────
//
// 症状：`runGapSpawnPass` 此前只记 `gap_spawns[].exitCode`（今日已换成发起读数 `state`/`logPath`——
// 见 spawnGapWorker——但结论不变），并明写「不验证立没立案，下一轮
// readTaskFacts 独立复核」。下一轮复核能看出「该 AC 有没有带 goal_ac 的任务」，但**看不出三种完全不同
// 的成因**：agent 根本没落盘 / 落了盘但没写 goal_ac / 落了盘但被 quay-file-task 的去重挡下。三者在下一
// 轮都表现为同一个 `gap`，于是驱动再次 spawn（生产上 AC-109 一天内 5 次 spawn 混着这个成分）。
//
// 本台账把【spawn 意图】与【下一轮的核验结论】分成两类行落盘：
//   {state:"spawned"}     spawn **之前**写（requestId / ac / goal / at / promptSha / round）
//   {state:"filed"}       下一轮 readTaskFacts 之后，找到一个 `goal_ac == ac` 且 mtime 晚于 spawned.at
//                          的任务 ⇒ 该次 spawn 真的立了案
//   {state:"not-filed"}   ⛔ **独立取值**（不与 filed 同形，硬规则 3b），reason 是枚举：
//                           no-task           tasks/ 里没有任何在 spawn 之后落盘的文件
//                           no-goal-ac        有文件落盘，但没有一个带 `goal_ac == ac`
//                           deduped-by-skill  零新文件，但**已存在**一条认领该 AC 的任务（quay-file-task
//                                             的去重谓词：`gap` 态下任何状态的既有认领都算重复）
//                           spawn-time-unreadable  spawned.at 读不懂 ⇒ 时钟不可比（⛔ 不与前三种同形）
// `not-filed` **不直接重派**——节流归 gap-goal-driver-filing-throttle（本任务只落读数）。
//
// ── 立案死局（`gap-meta-reconcilegoalfiling`）：`deduped-by-skill` 不是所有缺口态都一样 ─────────────
//
// `deduped-by-skill` 此前是**同一份读数**，不论缺口态：节流 6h 后**原样重发同一条 prompt**，下一轮
// 又 dedup，AC 永远没有载体（生产实测：AC-973 三天内 5 次 `spawned` → `not-filed/deduped-by-skill`，
// 逐字见 `.quay/goal-filing.jsonl`）。而对 **regressed 臂**（`workable` / `standing-violated` /
// `active-goal-violated` / `frozen-violated`）来说，既有认领**已 done/superseded**——那恰恰是「修得不
// 彻底」的证据，⛔ 不是重复（`buildGapWorkerPrompt` 的 regressed 分支逐字这么写）。所以这种去重是一
// **死局**：agent 停了，driver 又发同样的话，谁也不会改。
//
// 修法不是「再发一次」，而是三级梯子（纯函数 `goalFilingDeadEnds` 算，⛔ 不靠记忆）：
//   attempts = 0  ⇒ 普通 prompt（首次立案）
//   attempts = 1  ⇒ **升级 prompt**（`buildGapWorkerPrompt` 的 escalation 段）：本轮只许产出两种载体之一
//                   ——带顶层 `goal_ac` 的真载体任务，或显式 `status: needs-human` 的载体；⛔ 再因去重停下
//   attempts ≥ 2  ⇒ `dead-end` 硬挡（节流的第五个取值）：⛔ 不再 spawn，`nextEligibleAt` 为 null（⛔ 不排期），
//                   逐条落进轮记录的 `filing_deadends`，交人裁定
// ⇒ 「第二轮不得复现同一条 spawn」是这条梯子的**直接后果**，不是靠冷却时长碰巧成立。
//
// 行形态是**对外契约**：GOAL-914 的 AC-934 判据逐字读 `state` / `requestId`，⛔ 改名会让它恒红。
// 新增字段一律**可选**（旧行没有它们 ⇒ 读数把它们算作「无法归因」并计数，⛔ 不静默当成 false）。

/** 台账载体 basename（.quay/ 下，gitignored 运行时载体；已登记 docs/carrier-registry.json）。 */
export const GOAL_FILING_BASENAME = "goal-filing.jsonl";
/** 台账相对路径（相对 workspace root）。 */
export const GOAL_FILING_REL = path.join(".quay", GOAL_FILING_BASENAME);

/** `not-filed` 的成因（枚举，⛔ 布尔）。四态互不同形——尤其 `spawn-time-unreadable`：
 *  「时钟读不懂」不得与「确实没立案」共用一个取值（硬规则 3b）。 */
export type GoalFilingReason = "no-task" | "no-goal-ac" | "deduped-by-skill" | "spawn-time-unreadable";

/** 一次 spawn 的意图行（spawn **之前**写）。 */
export interface GoalFilingSpawnedRow {
  state: "spawned";
  requestId: string;
  ac: string;
  goal: string;
  at: string;
  /** spawn 的 prompt 的 sha256 前缀（把「spawn 了什么」也钉进载体，⛔ 不只一个时间戳）。 */
  promptSha: string;
  round: string;
  /** spawn 那一刻 `tasks/*.md` 的文件数（null = 读不到）。核对时用它判「有没有**新文件**落盘」——
   *  ⛔ 不用「有没有文件被改过」（那会把并发的状态翻转误读成立案）。 */
  taskCount: number | null;
  /** spawn 那一刻该缺口的 `GapState`（`gap-meta-reconcilegoalfiling`）。核对时用它判「这次去重是不是
   *  死局」——只有 regressed 臂（既有认领已 done/superseded）才可能是死局。⛔ 缺省 **不是** `"gap"`：
   *  旧行没有这个字段，缺值 = 未记录（硬规则 6），`goalFilingDeadEnds` 把它算作无法归因并计数。 */
  gapState?: GapState;
}

/** 一次 spawn 的核验终态行（下一轮写）。 */
export interface GoalFilingTerminalRow {
  state: "filed" | "not-filed";
  requestId: string;
  ac: string;
  goal: string;
  /** 核验时刻。 */
  at: string;
  /** 对应 spawned 行的 at（跨行可读，⛔ 不要求读者回原行拼装）。 */
  spawnedAt: string;
  taskId: string | null;
  reason: GoalFilingReason | null;
  /** spawn 那一刻的缺口态（从该次 `spawned` 行搬过来，跨行可读）。⛔ 缺省 = 旧行没记（硬规则 6）。 */
  gapState?: GapState;
  /** `deduped-by-skill` 时：**挡下这次立案的既有认领**（task id，按 id 排序 ⇒ 同一份输入恒同一串）。
   *  ⛔ 此前恒 `taskId: null` ——「谁挡的」不可查，读者只能自己回去 grep 任务体。 */
  blockedBy?: string[];
  /** `true` = 这是一次**死局**去重：spawn 时的缺口态属 regressed 臂（既有认领已 done/superseded ⇒
   *  「done 不算重复」的 prompt 被跳过）。⛔ 缺省与 `false` 不同形：缺省 = 该行没有这个判断。 */
  deadEnd?: boolean;
}

export type GoalFilingRow = GoalFilingSpawnedRow | GoalFilingTerminalRow;

/** 台账路径（单一构造点）。 */
export function goalFilingLedgerPath(root: string): string {
  return path.join(root, GOAL_FILING_REL);
}

/** requestId 的稳定派生：`<goal>|<ac>|<round>|<序号>`。同一轮重放同一条缺口 ⇒ 同一个 id（可去重）；
 *  下一轮的同一缺口 ⇒ 不同 round ⇒ 新 id（**两次 spawn 是两件事**，⛔ 不折叠）。 */
export function goalFilingRequestId(goal: string, ac: string, round: string, index: number): string {
  return `${goal}|${ac}|${round}|${index}`;
}

/** prompt 指纹（sha256 前 16 hex）。 */
export function goalFilingPromptSha(prompt: string): string {
  return createHash("sha256").update(prompt).digest("hex").slice(0, 16);
}

export interface GoalFilingLedgerRead {
  /** false = 台账存在但读不动（⛔ 与「台账还不存在」不同形）。 */
  readable: boolean;
  rows: GoalFilingRow[];
  /** 解析不出的行数（跳过并计数，⛔ 不让一行坏数据拖垮整份台账）。 */
  badLines: number;
  cause: string | null;
}

/** 读台账。文件**不存在** ⇒ readable:true + 零行（「从未 spawn 过」是一个测量，不是读不动）。 */
export function readGoalFilingLedger(ledgerPath: string): GoalFilingLedgerRead {
  let text: string;
  try {
    text = fs.readFileSync(ledgerPath, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { readable: true, rows: [], badLines: 0, cause: null };
    return { readable: false, rows: [], badLines: 0, cause: `ledger-unreadable: ${(e as Error).message}` };
  }
  const rows: GoalFilingRow[] = [];
  let badLines = 0;
  for (const line of text.split("\n")) {
    const s = line.trim();
    if (s === "") continue;
    let o: unknown;
    try {
      o = JSON.parse(s);
    } catch {
      badLines++;
      continue;
    }
    const rec = (o && typeof o === "object" ? o : {}) as Record<string, unknown>;
    const state = String(rec.state ?? "");
    const requestId = rec.requestId;
    const isKnownState = state === "spawned" || state === "filed" || state === "not-filed";
    if (!isKnownState || typeof requestId !== "string" || requestId === "") {
      badLines++;
      continue;
    }
    rows.push(rec as unknown as GoalFilingRow);
  }
  return { readable: true, rows, badLines, cause: null };
}

/** 追加一行（fsync-less append；⛔ 失败不杀整轮——调用方把 error 记进读数）。类型钉住的具名别名：
 *  实现只有一份（Core `goal-request.ts` 的 `appendJsonlRow`，经 driver-runtime 面转出，⛔ 不在本文件
 *  重写；semantic-dedup-scan finding `goal-ledger-row-appenders` 报的就是这里与请求队列的逐字副本）。 */
export const appendGoalFilingRow: (
  ledgerPath: string,
  row: GoalFilingRow,
) => { ok: boolean; error: string | null } = appendJsonlRow;

/** 一条 open spawned 行的核验结论。 */
export interface GoalFilingReconcileEntry {
  requestId: string;
  ac: string;
  goal: string;
  state: "filed" | "not-filed";
  reason: GoalFilingReason | null;
  taskId: string | null;
}

/** 台账核对读数（落进轮 fact 的 `value.filing`，供节流任务消费）。⛔ 三态可分（硬规则 3b）：
 *  evaluated:false + cause = **没核对成**；evaluated:true + openAfter:0 = **查过且全部有终态**。 */
export interface GoalFilingReading {
  evaluated: boolean;
  cause: string | null;
  ledger: string;
  /** 跳过并计数的坏行数。 */
  badLines: number;
  /** 本轮开始时仍 open 的 spawned 行数。 */
  openBefore: number;
  /** 本轮写终态之后仍 open 的 spawned 行数（恒 0，除非写终态失败——⛔ 不假装成功）。 */
  openAfter: number;
  /** 本轮写下的终态行数。 */
  appended: number;
  /** 逐条核验结论。 */
  reconciled: GoalFilingReconcileEntry[];
  /** 写终态失败的 requestId（⛔ 零诊断：失败必须留痕）。 */
  errors: string[];
}

/** 下一轮（readTaskFacts **之后**）对每条仍 open 的 spawned 行核对并写终态。
 *
 *  `taskFacts === null`（tasks/ 读不到）⇒ 不写任何终态，落 `evaluated:false + cause:"tasks-unreadable"`：
 *  读不到输入时写「没立案」就是把「不知道」写成结论（硬规则 3b/6）。
 *
 *  ⚠️ mtime 口径是 Plan 写定的「创建/更新时间晚于 spawned.at」。它的已知局限：与本 AC 无关的并发任务
 *  文件更新也会落进 `newer`，使 `no-task` 被判成 `no-goal-ac`——两者都是 `not-filed`，只影响成因细分，
 *  ⛔ 不影响「立没立案」这个二值结论。 */
export function reconcileGoalFiling(
  dataRoot: string,
  taskFacts: TaskFact[] | null,
  opts: { ledgerPath?: string; now?: () => Date } = {},
): GoalFilingReading {
  const ledgerPath = opts.ledgerPath ?? goalFilingLedgerPath(dataRoot);
  const nowIso = (opts.now ?? (() => new Date()))().toISOString();
  const base: GoalFilingReading = {
    evaluated: false,
    cause: null,
    ledger: ledgerPath,
    badLines: 0,
    openBefore: 0,
    openAfter: 0,
    appended: 0,
    reconciled: [],
    errors: [],
  };
  if (taskFacts === null) return { ...base, cause: "tasks-unreadable" };
  const read = readGoalFilingLedger(ledgerPath);
  base.badLines = read.badLines;
  if (!read.readable) return { ...base, cause: read.cause ?? "ledger-unreadable" };
  const terminalIds = new Set(
    read.rows.filter((r) => r.state === "filed" || r.state === "not-filed").map((r) => r.requestId),
  );
  const open = read.rows.filter((r): r is GoalFilingSpawnedRow => r.state === "spawned" && !terminalIds.has(r.requestId));
  base.openBefore = open.length;
  base.openAfter = open.length;
  if (open.length === 0) return { ...base, evaluated: true };

  // 「spawn 之后有没有**新文件**落盘」：文件数是主判据（见 countTaskFiles 的注释）；读不到计数时
  // 回落到「有没有文件的 mtime 晚于 spawned.at」（较弱，但⛔ 不把「读不到」当成「没有」）。
  const currentTaskCount = countTaskFiles(dataRoot);
  const newerThan = (ms: number): TaskFact[] =>
    taskFacts.filter((t) => typeof t.mtimeMs === "number" && t.mtimeMs > ms);
  const claimsAc = (ac: string): TaskFact[] => taskFacts.filter((t) => t.goalAc === ac);

  for (const row of open) {
    const spawnedAtMs = Date.parse(row.at);
    let state: "filed" | "not-filed";
    let reason: GoalFilingReason | null = null;
    let taskId: string | null = null;
    let blockedBy: string[] | undefined;
    let deadEnd: boolean | undefined;
    if (!Number.isFinite(spawnedAtMs)) {
      // 时钟不可比 ⇒ 独立取值（⛔ 不猜「没立案」，也⛔ 不猜「立了」）。
      state = "not-filed";
      reason = "spawn-time-unreadable";
    } else {
      const newer = newerThan(spawnedAtMs);
      const recordedCount = typeof row.taskCount === "number" ? row.taskCount : null;
      // 两侧计数都读得到 ⇒ 文件数是硬判据；任一读不到 ⇒ 回落到 mtime（⛔ 不把「读不到」当「没长」）。
      const countsComparable = recordedCount !== null && currentTaskCount !== null;
      const grew = countsComparable ? (currentTaskCount as number) > (recordedCount as number) : newer.length > 0;
      // 没有增长 ⇒ 结构上不可能有新文件 ⇒ ⛔ 不判 filed（否则一条既有认领被并发状态翻转就会被误读成
      // 「这次 spawn 立了案」）。计数读不到时 grew 已回落到 mtime，这里不需要第三个分支。
      const filedTask = grew ? (newer.find((t) => t.goalAc === row.ac) ?? null) : null;
      if (filedTask !== null) {
        state = "filed";
        taskId = filedTask.id;
      } else if (grew) {
        state = "not-filed";
        reason = "no-goal-ac";
      } else if (claimsAc(row.ac).length > 0) {
        state = "not-filed";
        reason = "deduped-by-skill";
        // 「谁挡的」逐条落盘（⛔ 只留一个 null 让读者自己回去 grep）；按 id 排序 ⇒ 同一份输入恒同一串。
        blockedBy = claimsAc(row.ac).map((t) => t.id).sort();
        // 死局判定：只有 regressed 臂里既有认领**已 done/superseded** 时，「done 不算重复」才适用于这次
        // 去重（见本节头注释的三级梯子）。⛔ 缺 `gapState` 的旧行不猜：不写这个字段（= 未判断）；缺口态
        // 读得到但不是 regressed ⇒ 写 `false`（「判过且不是死局」），⛔ 不与缺省同形（硬规则 3b）。
        if (row.gapState !== undefined) {
          deadEnd = isRegressedFilingState(row.gapState);
        }
      } else {
        state = "not-filed";
        reason = "no-task";
      }
    }
    const entry: GoalFilingReconcileEntry = { requestId: row.requestId, ac: row.ac, goal: row.goal, state, reason, taskId };
    const w = appendGoalFilingRow(ledgerPath, {
      state,
      requestId: row.requestId,
      ac: row.ac,
      goal: row.goal,
      at: nowIso,
      spawnedAt: row.at,
      taskId,
      reason,
      ...(row.gapState !== undefined ? { gapState: row.gapState } : {}),
      ...(blockedBy !== undefined ? { blockedBy } : {}),
      ...(deadEnd !== undefined ? { deadEnd } : {}),
    });
    if (!w.ok) {
      base.errors.push(`${row.requestId}: ${w.error}`);
      continue; // ⛔ 不把写失败的行算作已核对：openAfter 仍把它计为 open。
    }
    base.appended++;
    base.openAfter--;
    base.reconciled.push(entry);
  }
  return { ...base, evaluated: true };
}

// ── 立案死局（`gap-meta-reconcilegoalfiling`）：dedup 终态必须被消费，⛔ 不得原样重发 ──────────────
//
// 症状（生产读数，`.quay/goal-filing.jsonl`，2026-12-04 → 2026-12-15）：30 条 `not-filed /
// deduped-by-skill` 分布在 20 个 AC 上，其中 AC-973 三天 5 次、每次一条新 `spawned` 行 ⇒ 五次**逐字
// 相同**的 prompt、零个载体任务。缺口态是 `active-goal-violated`（判据此刻为假、既有认领已 done），
// 而 prompt 里逐字写着「done 不是重复」——所以每次去重都是**误停**，而 driver 从未消费这条终态。
//
// 死局的定义（可核、⛔ 不猜）：
//   · 该 AC **最近一次**终态是 `not-filed / deduped-by-skill`；
//   · 那次 spawn 的缺口态属 **regressed 臂**（`workable` / `standing-violated` /
//     `active-goal-violated` / `frozen-violated`）——只有这一臂里「既有认领已 done/superseded」才成立，
//     去重才是误停。`gap` 态的去重是**对的**（从未有人处理时既有认领确实是重复），⛔ 不进死局。
//   · `filed` 终态把连续计数清零（真的立了案）。
// 梯子：attempts=1 ⇒ 升级 prompt；attempts≥2 ⇒ 硬挡 + `ask-human`（⛔ 不再 spawn，⛔ 不排期）。

/** regressed 臂的单一真相源（⛔ 不在三处各写一遍：prompt 分支 / 死局判定 / 判据必须同一份）。
 *  与 `buildGapWorkerPrompt` 的 `regressed` 谓词是同一个命题（那里还多算 `gap` 的措辞分叉）。 */
export const REGRESSED_FILING_STATES: readonly GapState[] = [
  "workable",
  "standing-violated",
  "active-goal-violated",
  "frozen-violated",
];

/** 该缺口态是否属 regressed 臂（`done`/`superseded` 的既有认领不是重复）。 */
export function isRegressedFilingState(state: GapState | null | undefined): boolean {
  return state !== null && state !== undefined && REGRESSED_FILING_STATES.includes(state);
}

/** 一条立案死局。⛔ 不是计数：谁的、谁挡的、试了几次、下一步归谁，逐条可读。 */
export interface GoalFilingDeadEnd {
  ac: string;
  goal: string;
  /** 最近一次 spawn 时的缺口态（regressed 臂之一）。 */
  gapState: GapState;
  /** 挡下立案的既有认领（task id，按 id 排序）。台账里记不到 ⇒ 空数组（⛔ 不编造）。 */
  blockedBy: string[];
  /** 连续死局去重的次数（1 = 第一次）。 */
  attempts: number;
  /** 最近一次死局的终态时刻（ISO）。 */
  lastAt: string;
  /** 升级梯级：`escalate` = 下一轮改发升级 prompt；`exhausted` = 升级也去重了 ⇒ 硬挡并交人。
   *  ⛔ 布尔化会抹掉「再给它一次机会」与「没机会了」的差别（硬规则 3）。 */
  rung: "escalate" | "exhausted";
  /** 本轮该谁动作（与 `rung` 一一对应，⛔ 各写一份就会漂移）。 */
  action: "escalated-filing" | "ask-human";
}

/** 死局读数（落进轮 fact 的 `filing_deadends`）。⛔ 三态可分（硬规则 3b）：
 *  `evaluated:false + cause` = 没读成；`evaluated:true + 空数组` = 查过且零条死局（一个测量）。 */
export interface GoalFilingDeadEndsReading {
  evaluated: boolean;
  cause: string | null;
  ledger: string;
  /** 逐条死局（按 ac 排序 ⇒ 同一份输入恒同一串）。 */
  deadEnds: GoalFilingDeadEnd[];
  /** 无法归因的 `deduped-by-skill` 终态行数（旧行缺 `gapState`）——⛔ 不静默丢：它们是「可能有死局、
   *  但载体没记够」的那一撮，计数本身就是读数（硬规则 3）。 */
  unattributed: number;
}

/** 从台账算死局（纯函数、无 I/O：⛔ 不读 tasks/、⛔ 不改任何行）。
 *
 *  连续计数按 AC 的终态行**文件顺序**走（台账是 append-only，顺序即时序）：
 *   `filed` ⇒ 清零；`not-filed/deduped-by-skill` + `deadEnd:true` ⇒ +1；其余 `not-filed` ⇒ 清零
 *   （换了一个成因就不是同一条死局链）。
 *  ⚠️ 仍在飞（有 open `spawned` 行、尚无终态）的 AC 照常按**已知终态**报：那条在飞的尝试尚未判定，
 *  但「上一轮已被去重」这个事实没有被它抹掉——下一次能不能 spawn 仍由节流/梯子决定。 */
export function goalFilingDeadEnds(
  read: Pick<GoalFilingLedgerRead, "readable" | "rows" | "cause">,
  ledgerPath: string,
): GoalFilingDeadEndsReading {
  const base: GoalFilingDeadEndsReading = {
    evaluated: false,
    cause: null,
    ledger: ledgerPath,
    deadEnds: [],
    unattributed: 0,
  };
  if (!read.readable) return { ...base, cause: read.cause ?? "ledger-unreadable" };
  // 每条 AC 的终态行（文件顺序）。
  const byAc = new Map<string, GoalFilingTerminalRow[]>();
  for (const r of read.rows) {
    if (r.state !== "filed" && r.state !== "not-filed") continue;
    const list = byAc.get(r.ac) ?? [];
    list.push(r);
    byAc.set(r.ac, list);
  }
  const deadEnds: GoalFilingDeadEnd[] = [];
  let unattributed = 0;
  for (const [ac, terminals] of byAc) {
    // 连续死局链：从**最后一条**终态往回数。最后一条不是死局 ⇒ 该 AC 不在死局里（清零）。
    let attempts = 0;
    let last: GoalFilingTerminalRow | null = null;
    for (let i = terminals.length - 1; i >= 0; i--) {
      const r = terminals[i];
      const isDeadEnd = r.state === "not-filed" && r.reason === "deduped-by-skill" && r.deadEnd === true;
      if (!isDeadEnd) break;
      attempts++;
      if (last === null) last = r;
    }
    // 无法归因：本 AC 有 `deduped-by-skill` 终态但载体没记够（缺 `deadEnd` / 缺 `gapState`，旧行）⇒
    // 既⛔ 不算死局（不猜），也⛔ 不清零（不假装它没发生）——只计数，让「可能有死局但读不出」可见。
    for (const r of terminals) {
      if (r.state !== "not-filed" || r.reason !== "deduped-by-skill") continue;
      if (r.deadEnd === undefined || r.gapState === undefined) unattributed++;
    }
    if (attempts === 0 || last === null) continue;
    const gapState = last.gapState;
    if (gapState === undefined) continue; // 计数已在上面的 unattributed 里，⛔ 不猜缺口态
    const exhausted = attempts >= 2;
    deadEnds.push({
      ac,
      goal: last.goal,
      gapState,
      blockedBy: Array.isArray(last.blockedBy) ? [...last.blockedBy].sort() : [],
      attempts,
      lastAt: last.at,
      rung: exhausted ? "exhausted" : "escalate",
      action: exhausted ? "ask-human" : "escalated-filing",
    });
  }
  deadEnds.sort((a, b) => a.ac.localeCompare(b.ac, "en", { numeric: true }));
  return { ...base, evaluated: true, deadEnds, unattributed };
}

// ── 立案节流（gap-goal-driver-filing-throttle）：每 AC 冷却 + 每日上限 ─────────────────────────────
//
// 缺口（本任务 Proposal）：`runGapSpawnPass` 此前只有**每轮全局** `spawn_cap`——同一个 AC 只要仍处缺口
// 态，下一轮就能再立案一次，没有任何 per-AC 维度。生产读数（`.quay/goal-round.jsonl` 的 `gap_spawns`，
// 2026-09-07 → 2026-11-06）：373 次立案事件 / 172 个 AC / 74 个 AC 被重复立案；AC-214 34 次、最短间隔
// 2.9 分钟（逐字读数见 docs/evidence/2026-11-06-goal-filing-throttle.md）。这不是「重复任务」，是同一
// AC 的重复立案成本。
//
// 选区（本实现）：**先节流、后切名额**。⛔ 顺序不可反：先 `slice(0, cap)` 会让一条仍在冷却里的 AC
// 占掉一个名额、把一条真正可立案的 AC 挤到下一轮——节流就变成了「用冷却换空转」。
//
// 台账 = `readGoalFilingLedger`（单一真相源，⛔ 不另读 `goal-round` 的 `gap_spawns` 重推一遍口径）：
//   · `spawned` 行的 `at`          = 一次立案**意图**的时刻
//   · `filed`/`not-filed` 行的 `spawnedAt` = 同一次意图（跨行可读）。两者按 `requestId` 去重 ⇒ 一次
//     立案只计一次（⛔ 不因「意图 + 结论」两行而算成两次）。
//   ⇒ `lastFiledAt` = 该 AC 最近一次立案意图的时刻；`filed`/`not-filed` **两种终态都算**（节流管的是
//   成本，不是成功率：一次 not-filed 的 spawn 一样烧了 token）。

/** 立案节流的「一日」窗口（毫秒）。⚠️ 语义常量（一天的宽度），⛔ 不是宿主相关的资源上限。 */
export const GOAL_FILING_DAY_MS = 24 * 60 * 60 * 1000;

/** 一条候选 AC 被节流的成因（枚举，⛔ 布尔）。五态互不同形——尤其两个 `unreadable`：
 *  「台账读不动」与「台账里的时间戳读不懂」是**两个不同的仪器故障**，⛔ 不得与「还在冷却」共用一个取值
 *  （硬规则 3b）。被节流的几个取值方向一致（都不 spawn），但读者能据此知道该修哪里。
 *  · `dead-end`（`gap-meta-reconcilegoalfiling`）：该 AC 的立案**连续两次因去重而空手**，且缺口态属
 *    regressed 臂 ⇒ 这不是「等一等就好」，是**没人能产出的死局**——⛔ 不用冷却时长糊住，交人。 */
export type GoalFilingThrottleReason =
  | "cooldown"
  | "daily-cap"
  | "dead-end"
  | "ledger-time-unreadable"
  | "ledger-unreadable";

/** 一条被节流的候选 AC 的读数（**具名、不静默**：AC3 要求轮 fact 里逐条可读）。 */
export interface GoalFilingThrottleEntry {
  ac: string;
  goal: string;
  reason: GoalFilingThrottleReason;
  /** 何时可以再立案（ISO）。⛔ 两个 `unreadable` 与 `dead-end` 取值下为 null —— 「不知道」/「没有下一次
   *  自动尝试」都与「已排定」不同形。 */
  nextEligibleAt: string | null;
  /** 该 AC 最近一次立案意图的时刻（ISO）。无历史 ⇒ null（**合法的「从没立过案」**，是一个非常态）。 */
  lastFiledAt: string | null;
  /** 尾随 24h 窗口内该 AC 的立案次数（去重后）。台账读不动 ⇒ null（⛔ 不是 0）。 */
  filingsInWindow: number | null;
  /** `dead-end` 时：挡下那两次立案的既有认领（task id）与连续次数。其余取值不出现（⛔ 空数组会与
   *  「查过且无人阻挡」同形，硬规则 3b）。 */
  blockedBy?: string[];
  deadEndAttempts?: number;
}

/** 一次节流选取的读数。⛔ `evaluated:false` + `cause` = **没判成**（台账读不动），与
 *  「判过、零条被节流」不同形（硬规则 3b）——后者是 `evaluated:true` + 空数组。 */
export interface GoalFilingThrottleReading {
  evaluated: boolean;
  cause: string | null;
  /** 送入节流的候选数（= `isFilingGapState` 为真的缺口数）。 */
  candidates: number;
  /** 节流后仍可立案的 AC 数。 */
  eligible: number;
  /** 逐条被节流的候选（`candidates - eligible` 条，⛔ 只报计数不报名单会让「谁被挡住」不可查）。 */
  throttled: GoalFilingThrottleEntry[];
}

/** 该 AC 的全部立案**意图**时刻（毫秒），按 `requestId` 去重（一次立案 = 一行意图，⛔ 不是两行）。
 *  `unparseable` = 有几行时间戳读不懂（⛔ 不丢弃它们：丢掉最晚的那行会让节流变松，见调用方）。 */
function filingAttemptsOf(
  rows: readonly GoalFilingRow[],
  ac: string,
): { times: number[]; unparseable: number } {
  // 一次立案的**意图时刻**：`spawned.at`（意图行）或 `filed`/`not-filed.spawnedAt`（结论行回指的同一
  // 时刻）。同一个 requestId 的两行因此指向同一个值 ⇒ 用 Map 按 requestId 去重，⛔ 不数成两次立案。
  const byRequest = new Map<string, unknown>();
  for (const r of rows) {
    if (r.ac !== ac) continue;
    const ts = r.state === "spawned" ? r.at : (r as GoalFilingTerminalRow).spawnedAt;
    if (!byRequest.has(r.requestId)) byRequest.set(r.requestId, ts);
  }
  const times: number[] = [];
  let unparseable = 0;
  for (const ts of byRequest.values()) {
    const ms = Date.parse(String(ts ?? ""));
    if (Number.isFinite(ms)) times.push(ms);
    else unparseable++;
  }
  return { times, unparseable };
}

/**
 * 立案节流的**纯判定面**：给定候选 AC 集 + 台账读数 + 配置 + 时刻，返回仍可立案的 AC 与逐条被节流的
 * 读数。⛔ 无 I/O、⛔ 不改入参（AC4 的负控钉的就是「节流不得改变 `goal-gaps` 的状态取值」）。
 *
 * 判定顺序（每一步都是**独立取值**，⛔ 不折叠）：
 *   1. 台账读不动（`readable:false`）⇒ 全部候选 `ledger-unreadable`（fail-closed：读数不可用时不 spawn，
 *      ⛔ 不把「不知道有没有立过案」当成「没立过」——那正是重复立案的方向）。
 *   2. 该 AC 有读不懂的时间戳 ⇒ `ledger-time-unreadable`（fail-closed，同上：丢掉最晚一行会让节流变松）。
 *   3. 该 AC 已是**耗尽级死局**（连续 ≥2 次因去重空手）⇒ `dead-end`，`nextEligibleAt = null`（⛔ 不排期：
 *      再等 6 小时发同一条 prompt 正是本任务要消灭的形态）。排在冷却**之前**——死局不是「还没到点」。
 *   4. 距最近一次立案 < 冷却 ⇒ `cooldown`，`nextEligibleAt = 最近一次 + 冷却`。
 *   5. 尾随 24h 内立案次数 ≥ 日上限 ⇒ `daily-cap`，`nextEligibleAt = 窗口内**最早**那次 + 24h`
 *      （那一刻它离开窗口 ⇒ 最早可能重新可立案的时刻；⛔ 不等于「届时一定立」——第 4 步仍要过）。
 *   6. 其余 ⇒ 可立案。
 *
 *  `deadEnds` 是 `goalFilingDeadEnds` 的读数（单一真相源，⛔ 不在这里重推一遍「什么算死局」）。
 *  只有 `rung:"exhausted"` 挡住本 pass；`rung:"escalate"` 仍可立案——但 `runGapSpawnPass` 会用**升级
 *  prompt** 派它，⛔ 不是原样重发。
 */
export function goalFilingThrottle<T extends { ac: string; goal: string }>(
  candidates: ReadonlyArray<T>,
  ledger: Pick<GoalFilingLedgerRead, "readable" | "rows" | "cause">,
  cfg: { perAcCooldownMs: number; perAcPerDay: number },
  nowMs: number,
  deadEnds: readonly GoalFilingDeadEnd[] = [],
): { reading: GoalFilingThrottleReading; eligible: T[] } {
  const throttled: GoalFilingThrottleEntry[] = [];
  const eligible: T[] = [];
  const base = { candidates: candidates.length, eligible: 0, throttled };
  const exhausted = new Map<string, GoalFilingDeadEnd>();
  for (const d of deadEnds) if (d.rung === "exhausted") exhausted.set(d.ac, d);
  if (!ledger.readable) {
    for (const c of candidates) {
      throttled.push({
        ac: c.ac,
        goal: c.goal,
        reason: "ledger-unreadable",
        nextEligibleAt: null,
        lastFiledAt: null,
        filingsInWindow: null,
      });
    }
    return {
      reading: { evaluated: false, cause: ledger.cause ?? "ledger-unreadable", ...base },
      eligible,
    };
  }
  for (const c of candidates) {
    const { times, unparseable } = filingAttemptsOf(ledger.rows, c.ac);
    if (unparseable > 0) {
      throttled.push({
        ac: c.ac, goal: c.goal, reason: "ledger-time-unreadable",
        nextEligibleAt: null,
        lastFiledAt: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
        filingsInWindow: null,
      });
      continue;
    }
    const dead = exhausted.get(c.ac);
    if (dead !== undefined) {
      throttled.push({
        ac: c.ac, goal: c.goal, reason: "dead-end",
        nextEligibleAt: null,
        lastFiledAt: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
        filingsInWindow: times.filter((t) => nowMs - t < GOAL_FILING_DAY_MS).length,
        blockedBy: dead.blockedBy,
        deadEndAttempts: dead.attempts,
      });
      continue;
    }
    if (times.length === 0) {
      // 「从没立过案」是一个**测量**（台账存在且该 AC 无行），⛔ 不是读不懂 ⇒ 直接可立案。
      eligible.push(c);
      continue;
    }
    const last = Math.max(...times);
    const inWindow = times.filter((t) => nowMs - t < GOAL_FILING_DAY_MS);
    const entry = (reason: GoalFilingThrottleReason, nextEligibleAt: string | null): void => {
      throttled.push({
        ac: c.ac, goal: c.goal, reason, nextEligibleAt,
        lastFiledAt: new Date(last).toISOString(),
        filingsInWindow: inWindow.length,
      });
    };
    if (nowMs - last < cfg.perAcCooldownMs) {
      entry("cooldown", new Date(last + cfg.perAcCooldownMs).toISOString());
      continue;
    }
    if (inWindow.length >= cfg.perAcPerDay) {
      entry("daily-cap", new Date(Math.min(...inWindow) + GOAL_FILING_DAY_MS).toISOString());
      continue;
    }
    eligible.push(c);
  }
  return {
    reading: { evaluated: true, cause: null, ...base, eligible: eligible.length },
    eligible,
  };
}

/** 逐态计数的**可读摘要**（按态名排序 ⇒ 同一份输入恒得同一串，便于人读与 diff）。 */
export function throttleSummary(reading: GoalFilingThrottleReading): string {
  const counts = new Map<GoalFilingThrottleReason, number>();
  for (const t of reading.throttled) counts.set(t.reason, (counts.get(t.reason) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([r, n]) => `${r}=${n}`)
    .join(" ");
}

/** G9 缺口语义环的 spawn pass 结果。 */
export interface GapSpawnPassResult {
  spawned: number;
  llmInvoked: boolean;
  outcomes: GapSpawnOutcome[];
  /** 立案节流本轮的选取读数（每 AC 冷却 + 日上限 + 死局，输入 = 立案台账）。⛔ 恒非 null：
   *  `evaluated:false + cause` = 没判成（台账读不动），⛔ 不与「判过且零条被节流」同形（硬规则 3b）。 */
  throttle: GoalFilingThrottleReading;
  /** 立案死局读数（`gap-meta-reconcilegoalfiling`，输入 = 同一份台账快照）。⛔ 恒非 null：
   *  `evaluated:false + cause` = 没读成；`evaluated:true + 空数组` = 查过且零条死局（一个测量）。
   *  ⛔ 不是纯装饰读数：`rung:"exhausted"` 的 AC 由 `throttle` 的 `dead-end` 挡下、`rung:"escalate"`
   *  的 AC 由 `escalation` 换升级 prompt —— 这条读数同时是**判定输入**与**人可读的surface**。 */
  deadEnds: GoalFilingDeadEndsReading;
  /** 立案台账本轮写下的 `spawned` 行（⛔ 与 spawn 结果分开：spawn 的 exitCode **不是**立案结论）。 */
  filing: {
    ledger: string;
    appended: number;
    rows: Array<{ requestId: string; ac: string; goal: string; at: string }>;
    /** 写台账失败（⛔ 不静默：spawn 照常发生，但台账少一行的原因必须留下来）。 */
    errors: string[];
  };
}

/** spawn 选取面：哪些缺口态该立案（**单一真相源**——`runGapSpawnPass` 与判据都读它，⛔ 不各写一份谓词）。
 *  五态该立案，且成因不同：`gap`（active AC 零关联任务）+ `workable`（active AC 有关联任务但全非牵引、
 *  判据只读**仓库内工作产物** ⇒ 还有 worker 能改变它）+ `standing-violated`（AC-216 复验域的 **long-term
 *  臂**：常设不变式此刻违反且无在飞任务）+ `active-goal-violated`（同一复验域的**归属 GOAL 仍 active 臂**：
 *  已 achieved 的判据此刻违反且无在飞任务——⛔ 与 standing-violated 是两个 arm（成员由不同声明取得：
 *  `long-term: true` vs GOAL 尚 active），合并会让立案 prompt 把一条从未声明常设的判据说成「常设保证
 *  回归了」，故独立取值）+ `frozen-violated`（**冻结population**：已离开复验域、台账尾读数说此刻为假、
 *  且无在飞任务——⛔ 与 standing-violated 是两个 population（域外/域内），合并即把「离开域后没人管」
 *  这条正好要修的形态重新藏起来）。其余态⛔ 不消耗 spawn 名额：blocked-*（needs-human / promotion /
 *  dispatch）/in-progress 已有人或已在处理（blocked-* 的下一步是**修那条任务**，⛔ 不是再立一条新任务），
 *  `stalled` 是迁移期输入字面量（⛔ 本轮 fact 不再 emit，见 computeGoalGaps），
 *  `world-gated`（判据读生产载体 ⇒ 真值是未来生产事件、⛔ 无 worker 能产出它——见 `worldGatedRoutes` 的
 *  复读路由）、`unclassified` 是**读不到判据载体**（硬规则 3b），standing-ok 无工作要立，
 *  not-evaluated 是读不到 tasks/I5 而不是缺口，`derived-routed` 的红归 ③ 的主体 AC、⛔ 不归这条元判据
 *  （为它立案会每轮造一条关不掉的任务——它的复绿条件在别的 AC 的域内，见 GapState 的该条注释）。 */
export function isFilingGapState(state: GapState): boolean {
  return state === "gap" || state === "workable" || state === "standing-violated" || state === "active-goal-violated" || state === "frozen-violated";
}

/** `goal-gaps` fact 的名字——与 goal-ring / goal-sufficiency / goal-objective / goal-target-health 并列
 *  落进同一份轮记录（`.quay/goal-round.jsonl`）。 */
export const GOAL_GAPS_FACT_NAME = "goal-gaps";

/** 视图滤掉的「安静态」——**单一真相源**（⛔ 不在消费方各写一份谓词）。
 *  `in-progress`（已有人在推进）与 `standing-ok`（常设判据此刻成立）都是「本轮没有信号要给谁看」。
 *  **其余各态每一个都是一条要被看见的读数**，尤其 `world-gated`：它有 done/superseded 任务认领、判据
 *  依然为假、**且没有任何 worker 能改变它**（真值是未来生产事件）——`isFilingGapState` 有意把它排除在
 *  spawn 之外（见其注释，那是防浪费的设计、不是缺陷）：driver 每轮都算出了这个事实，此前却与 workable
 *  压成同一个 `done-unresolved`、只活在当轮进程内存里，人要看得自己写外部脚本把同一套推导重做一遍。
 *  ⛔ `world-gated` / `unclassified` / `workable` 都是非安静态（各自要被看见）。 */
export const GAP_VIEW_QUIET_STATES: readonly GapState[] = ["in-progress", "standing-ok"];

/** `world-gated` 缺口的**路由去向**——「谁会在世界变化后复读它」。这是一句**可核的**陈述，不是修辞：
 *  一条 world-gated 的 AC 仍是 active GOAL 的判据 ⇒ 它**仍在每轮 gate 集合（pass 1 的 `criteria`）里**，
 *  每轮都会被重新执行一次；世界一变（CI 跑完 / release tag 切出），下一轮读数自然转绿。
 *  ⛔ 本路由**不 spawn worker**（无 worker 能产出该生产事件——派了是浪费名额）。
 *  ⛔ 它不是「无事可做」：路由本身是本 fact 里一条**留痕**（`value.routed`），使人/常设例程能看见
 *  「这条 AC 等的是世界、不是工人」。 */
export const WORLD_GATED_ROUTE = "round-gate-reread";

/** 本轮 world-gated 缺口的**路由留痕**：逐条带出 `{goal, ac, carriers, route}`（硬规则 3 枚举不布尔）。
 *  `carriers` = 该 AC 判据文本里读到的生产载体路径（`productionCarriersOf`，去重保序）——人据此知道
 *  它在等哪个生产事件。⛔ 纯派生读数，不进任何 spawn/flip 判定。 */
export function worldGatedRoutes(
  gaps: Array<GoalGap>,
  records: Array<Record<string, unknown>>,
): Array<{ goal: string; ac: string; carriers: string[]; route: string }> {
  return gaps
    .filter((g) => g.state === "world-gated")
    .map((g) => ({
      goal: g.goal,
      ac: g.ac,
      carriers: productionCarriersOf(records.find((r) => String(r.id ?? "") === g.ac)?.criterion),
      route: WORLD_GATED_ROUTE,
    }));
}

/** 本轮缺口读数的**视图**：只保留非安静态，逐条带出 `{goal, ac, state, taskCount}`。
 *  ⛔ 这是一条**派生视图**，不是第二处计算：输入就是 `computeGoalGaps` 的同一个返回数组
 *  （`goal-ring` fact 的 `value.gaps` 仍写全量，meta-driver 等既有消费者不受影响），本函数只做
 *  过滤 + 投影 ⇒ 两者同一轮同一份来源，不可能互相漂移（硬规则 5b：⛔ 不各自重推一遍口径）。
 *  ⛔ `taskCount` 原样带出（`not-evaluated` 时是 `null`，⛔ 不与 `0` 同形，硬规则 3）。 */
export function gapViewEntries(
  gaps: Array<GoalGap>,
): Array<{ goal: string; ac: string; state: GapState; taskCount: number | null; blocker?: GoalBlocker }> {
  return gaps
    .filter((g) => !GAP_VIEW_QUIET_STATES.includes(g.state))
    // ⚠️ `blocker` 只对被阻断的读数是第五键——非阻断条目仍是**恰好四键**（既有消费方的形状不变，
    // ⛔ 也不给它们补一个空的 blocker：空对象会与「查过且无阻断」同形，硬规则 3b）。
    .map((g) =>
      g.blocker === undefined
        ? { goal: g.goal, ac: g.ac, state: g.state, taskCount: g.taskCount }
        : { goal: g.goal, ac: g.ac, state: g.state, taskCount: g.taskCount, blocker: g.blocker },
    );
}

/** 组装 `goal-gaps` fact。⛔ 两个半边必须**可分**（硬规则 3b）：
 *  · 算出过（`evaluated: true`）⇒ `value.gaps` = 非安静态视图；**空数组 = 查过且本轮零条**，是测量。
 *  · 没算成（`evaluated: false`，成因在 `cause`）⇒ `value.gaps` 恒为 `[]`，由这两个字段把它与
 *    「查过且零条」分开——⛔ 绝不让「读不到缺口」长得像「没有缺口」。
 *  ⛔ 本 fact **不参与任何判定**：它由 `gaps` 单向派生，spawn 决策读的仍是原数组
 *  （`runGapSpawnPass(gaps, …)`）——新增本 fact 前后 spawn 结果逐字节相同（单测的负控制钉的就是这条）。
 *
 *  `records`（可选）= 判据文本的来源，用于给 `world-gated` 缺口算出 `value.routed`（路由留痕，见
 *  `worldGatedRoutes`）。⛔ 不传 ⇒ `value.routed: null`（「没算」与「算过且零条」不同形，硬规则 3b），
 *  **绝不**落成 `[]`（那会与「查过且无 world-gated」同形）。 */
export function gapViewFact(
  gaps: Array<GoalGap> | null,
  cause: string | null = null,
  records: Array<Record<string, unknown>> | null = null,
): Fact<Record<string, unknown>> {
  if (gaps === null) {
    return {
      name: GOAL_GAPS_FACT_NAME,
      value: { gaps: [], routed: null, evaluated: false, cause: cause ?? "gaps-not-computed" },
      state: "not-evaluated",
      reason: `未评估（cause=${cause ?? "gaps-not-computed"}）——⛔ 不是「零缺口」`,
    };
  }
  const entries = gapViewEntries(gaps);
  // world-gated 的路由留痕：不传 records ⇒ null（没算），传了 ⇒ 逐条 `{goal, ac, carriers, route}`。
  const routed = records === null ? null : worldGatedRoutes(gaps, records);
  // 逐态计数（按态名排序 ⇒ 同一份输入恒得同一串，便于人读与 diff）。
  const counts = new Map<GapState, number>();
  for (const e of entries) counts.set(e.state, (counts.get(e.state) ?? 0) + 1);
  const summary = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([s, n]) => `${s}=${n}`)
    .join(" ");
  return {
    name: GOAL_GAPS_FACT_NAME,
    value: { gaps: entries, routed, evaluated: true, cause: null },
    state: "verified",
    // 分母（本轮 computeGoalGaps 的总条数）一并带出，使「视图滤掉了多少」当场可核。
    // world-gated 的路由条数一并带出 ⇒ 「等世界的那几条有没有被接住」当场可核（⛔ 不是只落在 value 里）。
    reason:
      `非安静态 ${entries.length}/${gaps.length} 条${summary ? `：${summary}` : ""}` +
      (routed !== null && routed.length > 0 ? `；world-gated 路由 ${routed.length} 条（${WORLD_GATED_ROUTE}，⛔ 不 spawn）` : ""),
  };
}

/** `goal-next` fact 的名字（tasks/gap-goal-next-projection, AC-935）——与 goal-ring / goal-gaps /
 *  goal-sufficiency / goal-objective / goal-target-health 并列落进同一份轮记录。Core CLI
 *  `quay goal next` 读的就是它（**唯一**投影载体，⛔ CLI 不自己再算一遍——那是第二处实现）。 */
export const GOAL_NEXT_FACT_NAME = "goal-next";

/** 组装 `goal-next` fact。⛔ 两个半边必须**可分**（硬规则 3b）：
 *  · 算出过（`rows` 非 null）⇒ `value.rows` = 每 active GOAL 恰好一行；**空数组 = 查过且本轮零 active
 *    GOAL**，是一个测量。
 *  · 没算成（`rows === null`，成因在 `cause`）⇒ `value.rows` 恒为 `[]`，由 `evaluated:false` + `cause`
 *    把它与「查过且零条」分开——⛔ 绝不让「算不出投影」长得像「没有下一步」。
 *  ⛔ 本 fact **不参与任何判定**：它由 `gaps` 单向派生（`goalNextProjection` 是纯函数），spawn / flip
 *  决策读的仍是原 gaps 数组——新增本 fact 前后那些判定逐字节相同。 */
export function goalNextFact(
  rows: Array<GoalNextRow> | null,
  cause: string | null = null,
  activeGoalCount: number | null = null,
): Fact<Record<string, unknown>> {
  if (rows === null) {
    return {
      name: GOAL_NEXT_FACT_NAME,
      value: { rows: [], evaluated: false, cause: cause ?? "projection-not-computed" },
      state: "not-evaluated",
      reason: `未评估（cause=${cause ?? "projection-not-computed"}）——⛔ 不是「没有下一步」`,
    };
  }
  const escalated = rows.filter((r) => r.escalated === true);
  return {
    name: GOAL_NEXT_FACT_NAME,
    value: { rows, evaluated: true, cause: null },
    state: "verified",
    // 分母（本轮 active GOAL 数）一并带出 ⇒ 「每个 active GOAL 是否恰好一行」当场可核（⛔ 不是只落在
    // value 里让人自己数）。成因分布同样落进 reason，便于人一眼看出这一轮卡在哪一态。
    // 升级行数（tasks/gap-goal-next-unchanged-rounds-escalation）同样逐轮带出：`0` 是一个**测量**
    // （查过且本轮没有长驻等待），⛔ 不是「没查」——查不成时走的是上面 `rows === null` 分支。
    reason:
      `active goal ${activeGoalCount ?? "?"} 个 ⇒ ${rows.length} 行` +
      (rows.length > 0 ? `：${rows.map((r) => `${r.goal}/${r.ac}/${r.rank}/${r.owner}/${r.action.kind}`).join(" ")}` : "") +
      `；升级 ${escalated.length} 行（连续 ≥${GOAL_NEXT_UNCHANGED_ESCALATE_THRESHOLD} 轮未变的 wait ⇒ ask-human）`,
  };
}

/** G9 缺口语义环的 spawn pass：可立案缺口（isFilingGapState）非空 ⇒ 过 halt + 资源门 + 每轮上限，
 *  逐条 spawn 短命 agent（一条 gap AC 一个 agent，经 quay-file-task 立案）。返回 spawned（实际 spawn 数）
 *  与 llmInvoked（派生自真实 argv，⛔ 不硬编码）。
 *
 *  **本 pass 在每条 spawn 之前写一行 `spawned` 进 `.quay/goal-filing.jsonl`**（见上方的立案台账一节），
 *  但⛔ 仍**不在本 pass 里**判立案结论——spawn 的 exitCode 是诊断量，不是立案结论；核验由
 *  `reconcileGoalFiling` 在**下一轮** readTaskFacts 之后做（⛔ 不信 agent 自述）。 */
export function runGapSpawnPass(
  gaps: Array<GoalGap>,
  records: Array<Record<string, unknown>>,
  root: string,
  opts: {
    gapWorkerCmd?: string | null;
    gapWorkerTimeoutMs?: number;
    llmCommands?: readonly string[];
    spawnCap?: number;
    resourceGateArgv?: string[] | null;
    halted?: boolean;
    /** 本轮标识（requestId 的稳定派生项）。缺省 = 本 pass 开始时刻（同一轮内恒同一串）。 */
    filingRound?: string;
    /** 台账路径覆盖（测试缝）；缺省 `<root>/.quay/goal-filing.jsonl`。 */
    filingLedgerPath?: string;
    /** 立案节流配置覆盖（测试缝）；缺省 = `loadDriverConfig(root).goal.filing`（drivers.yml
     *  `kinds.goal.filing`，见 driver-config.ts 的「goal 立案节流」一节）。 */
    filingThrottle?: { perAcCooldownMs: number; perAcPerDay: number };
    /** 时钟（测试缝）。 */
    now?: () => Date;
  } = {},
): GapSpawnPassResult {
  const outcomes: GapSpawnOutcome[] = [];
  const ledger = opts.filingLedgerPath ?? goalFilingLedgerPath(root);
  const filing: GapSpawnPassResult["filing"] = { ledger, appended: 0, rows: [], errors: [] };
  const gapAcs = gaps.filter((g) => isFilingGapState(g.state));
  // 立案节流（gap-goal-driver-filing-throttle）：**先节流、后切名额**（理由见上方「立案节流」一节）。
  // ⚠️ 它在 halt / 资源门 / 名额之前算：①只读台账，零副作用；②使得「本轮没 spawn」的**成因**可区分
  // （halt / 资源门 / 冷却 / 日上限 / 死局 / 全局名额是六种不同的事，⛔ 不得都表现为一个 0）。
  // 台账**只读一次**：节流与死局读数共用同一份快照（⛔ 读两遍会让两次读数来自两个时刻）。
  const ledgerRead = readGoalFilingLedger(ledger);
  const deadEnds = goalFilingDeadEnds(ledgerRead, ledger);
  const throttleCfg = opts.filingThrottle ?? loadDriverConfig(root).goal.filing;
  const throttleNowMs = (opts.now ?? (() => new Date()))().getTime();
  const { reading: throttle, eligible } = goalFilingThrottle(
    gapAcs, ledgerRead, throttleCfg, throttleNowMs, deadEnds.deadEnds,
  );
  // 升级级死局（上一轮已因去重空手、还没到耗尽）：本轮仍可立案，但派的是**升级 prompt**。
  const escalateByAc = new Map<string, GoalFilingDeadEnd>();
  for (const d of deadEnds.deadEnds) if (d.rung === "escalate") escalateByAc.set(d.ac, d);
  if (gapAcs.length === 0 || opts.halted) return { spawned: 0, llmInvoked: false, outcomes, filing, throttle, deadEnds };
  // 资源门（AC150-1 同族）：spawn LLM gap-filing agent 前判定，WAIT ⇒ 退避本轮（⛔ 机械 criterion/
  // 缺口读数不受约束，零 LLM）。
  const gate = resourceGateCheck(root, opts.resourceGateArgv ?? null);
  if (!gate.go) return { spawned: 0, llmInvoked: false, outcomes, filing, throttle, deadEnds };
  // 每轮上限读配置（goalSpawnCap：CLI --spawn-cap → drivers.yml goal.spawn_cap → 缺省），⛔ 不写死。
  const cap = goalSpawnCap(root, opts.spawnCap);
  // 每 spawn 超时读配置（goalGapWorkerTimeoutMs：显式 → drivers.yml goal.gap_worker_timeout_ms → 缺省）。
  const timeoutMs = goalGapWorkerTimeoutMs(root, opts.gapWorkerTimeoutMs);
  // ⛔ 名额切在**节流之后**：还在冷却里的 AC 不得占掉一个名额再空转。
  const targets = eligible.slice(0, cap);
  const round = opts.filingRound ?? (opts.now ?? (() => new Date()))().toISOString();
  let llmInvoked = false;
  for (let i = 0; i < targets.length; i++) {
    const g = targets[i];
    // 升级段只在「上一轮已因去重空手」的 AC 上出现 ⇒ 同一 AC 的第二轮**不再复现同一条 spawn**（prompt
    // 文本不同、promptSha 不同），这正是 `gap-meta-reconcilegoalfiling` 的判据所量的事。
    const dead = escalateByAc.get(g.ac);
    const escalation = dead === undefined ? undefined : { attempts: dead.attempts, blockedBy: dead.blockedBy };
    const argv = buildGapWorkerArgv(
      g,
      recordTitleOf(records, g.goal),
      recordTitleOf(records, g.ac),
      acExpectOf(records, g.ac),
      root,
      opts.gapWorkerCmd,
      escalation,
    );
    // llm_invoked 派生自真实 argv（⛔ 不硬编码 true）；全部 targets 用同一命令前缀 ⇒ 取首条即可。
    if (i === 0) llmInvoked = isLlmInvocation(argv, opts.llmCommands ?? LLM_COMMAND_SET_DEFAULT);
    // 台账**先**于 spawn 落盘（Plan 步骤 2）：spawn 是同步的，写在线程里等于「先有结论再有问题」；
    // 写失败 ⛔ 不阻断 spawn（fail-soft），但错误必须留痕——否则台账会静默少一行。
    const at = (opts.now ?? (() => new Date()))().toISOString();
    const prompt = argv.length > 0 ? String(argv[argv.length - 1]) : "";
    const requestId = goalFilingRequestId(g.goal, g.ac, round, i);
    const w = appendGoalFilingRow(ledger, {
      state: "spawned",
      requestId,
      ac: g.ac,
      goal: g.goal,
      at,
      promptSha: goalFilingPromptSha(prompt),
      round,
      taskCount: countTaskFiles(root),
      // 缺口态随意图行落盘：下一轮核对据此判「这次去重是不是死局」（regressed 臂才可能是）。
      gapState: g.state,
    });
    if (w.ok) {
      filing.appended++;
      filing.rows.push({ requestId, ac: g.ac, goal: g.goal, at });
    } else {
      filing.errors.push(`${requestId}: ${w.error}`);
    }
    // ⛔ 只起不等待：`spawnGapWorker` 起完子进程就返回（detached），本轮记录的是**发起**读数；
    // 退出码/完整输出在 logPath 指向的诊断文件里（末行 footer）。这样本轮写轮记录的时刻与 agent
    // 跑多久**解耦**——正是 gap-meta-goaldriverroutines 要消除的「一轮按住 anchor 事件循环」。
    const r = spawnGapWorker(argv, root, timeoutMs, { label: requestId });
    outcomes.push({
      ac: g.ac, goal: g.goal, state: r.state, pid: r.pid, error: r.error, logPath: r.logPath,
    });
  }
  // `spawned` = 本轮**发起**的 spawn 次数（含 spawn-failed——逐条 `state` 区分，⛔ 不是「成功数」；
  // 与旧口径逐字一致：旧实现也把失败也记一条 outcome）。
  return { spawned: outcomes.length, llmInvoked, outcomes, filing, throttle, deadEnds };
}

// ── 请求队列消费（tasks/gap-goal-request-queue / GOAL-914 AC-936）─────────────────────────────────
//
// 缺口：goal 层此前只能「验收」——上层（manager / quay-fleet / 人）想说「请重新评估这条 AC」时，
// 唯一的路是读 driver 内部状态或直接写 goal store。`quay goal request <goal> <ac> --reason` 写
// `.quay/goal-requests.jsonl` 的 `submitted` 行；本 pass 就是那个队列的**唯一消费者**：每轮取出仍
// open 的提交，用**既有** `gateCriterion` 重跑该 AC 的判据，写一条终态行（accepted / refused /
// not-evaluated，带 consumedAt）。
//
// ⛔ 边界（GOAL-914 非目标）：本 pass **不**翻任何状态、**不**改缺口分类、**不**立案、**不**通知。
// 它只回答「这次重新评估的结果是什么」。AC 的 achieved 翻转仍归 pass 1 的 I2——下一轮照常发生。
//
// 三态，⛔ 不是布尔（硬规则 3b）：判据没跑成（AC 已不在 / 判据读不懂）记 `not-evaluated`，
// 与「跑了且失败」(`refused`) 不同形。幂等归 `settleGoalRequests`（它自己再核一次重复终态）。

/** 本 pass 的读数（落进轮 fact 的 `value.requests`）。⛔ 恒非 null 且每轮都写：
 *  `evaluated:true` + `openBefore:0` = 「查过且本轮零条待办」（一个测量）；
 *  `evaluated:false` + `cause` = 「台账读不动」（没查成）——两者不同形（硬规则 3b）。 */
export interface GoalRequestPassReading {
  evaluated: boolean;
  cause: string | null;
  ledger: string;
  /** 跳过并计数的坏行数（⛔ 一行坏数据不得让整份队列消失）。 */
  badLines: number;
  /** 本轮开始时仍 open 的 `submitted` 行数。 */
  openBefore: number;
  /** 本轮写终态之后仍 open 的行数（写失败的行仍算 open——⛔ 不假装已答）。 */
  openAfter: number;
  /** 本轮真正追加的终态行数。 */
  appended: number;
  /** 逐条本轮落定的结论（⛔ 不是计数：谁的、什么结论、为什么，逐条可读）。 */
  settled: Array<{ requestId: string; goal: string; ac: string; state: GoalRequestTerminalState; verdict: "pass" | "fail" | "not-evaluated" | null; detail: string }>;
  /** 到达时**已有**终态、因而本轮不重复写的 requestId（幂等的可核形态）。 */
  alreadySettled: string[];
  /** 写失败（⛔ 零诊断：失败必须留痕，且这些行仍计入 openAfter）。 */
  errors: string[];
}

/** 消费请求队列里仍 open 的 `submitted` 行。
 *
 *  `records` 是本轮的 goal 快照（与 pass 1 同一份）：它回答「这条 AC 还在不在、还属不属于这个
 *  GOAL」。不在 ⇒ 终态 `not-evaluated` + `detail:ac-not-found-under-goal`，⛔ **不 spawn 一个
 *  判据**（对一条已不存在的 AC 跑 `goal gate` 只会得到一个读不懂的 usage 错误，那是仪器故障，
 *  不是「这次请求被拒绝」）。 */
export async function runGoalRequestPass(
  scriptRoot: string | null,
  dataRoot: string,
  records: Array<Record<string, unknown>>,
  opts: { ledgerPath?: string; now?: () => Date } = {},
): Promise<GoalRequestPassReading> {
  const ledger = opts.ledgerPath ?? goalRequestLedgerPath(dataRoot);
  const base: GoalRequestPassReading = {
    evaluated: false,
    cause: null,
    ledger,
    badLines: 0,
    openBefore: 0,
    openAfter: 0,
    appended: 0,
    settled: [],
    alreadySettled: [],
    errors: [],
  };
  const read = readGoalRequestLedger(ledger);
  if (!read.readable) return { ...base, cause: read.cause ?? "ledger-unreadable" };
  base.badLines = read.badLines;
  const open = openGoalRequests(read.rows);
  base.openBefore = open.length;
  base.openAfter = open.length;
  if (open.length === 0) return { ...base, evaluated: true };

  const byId = new Map(records.map((r) => [String(r.id ?? ""), r]));
  const settlements: GoalRequestSettlement[] = [];
  for (const req of open) {
    const rec = byId.get(req.ac);
    if (rec === undefined || String(rec.goal ?? "") !== req.goal) {
      settlements.push({
        requestId: req.requestId,
        goal: req.goal,
        ac: req.ac,
        reason: req.reason,
        submittedAt: req.at,
        state: "not-evaluated",
        verdict: null,
        detail: `ac-not-found-under-goal: ${req.ac} is not a ${req.goal} criterion in this round's snapshot`,
      });
      continue;
    }
    // 复用 pass 1 的同一个判据执行面（⛔ 不另写一份 spawn / verdict 解析）。
    const { verdict, reason } = await gateCriterion(scriptRoot, req.ac, dataRoot, { recordTimeoutMs: rec.timeoutMs });
    settlements.push({
      requestId: req.requestId,
      goal: req.goal,
      ac: req.ac,
      reason: req.reason,
      submittedAt: req.at,
      state: terminalStateOfVerdict(verdict),
      verdict,
      detail: reason.slice(0, 500),
    });
  }
  const w = settleGoalRequests(ledger, settlements, { now: opts.now });
  const skipped = new Set(w.alreadySettled);
  base.settled = settlements
    .filter((s) => !skipped.has(s.requestId))
    .map((s) => ({ requestId: s.requestId, goal: s.goal, ac: s.ac, state: s.state, verdict: s.verdict, detail: s.detail }));
  base.alreadySettled = w.alreadySettled;
  base.appended = w.appended;
  base.errors = w.errors;
  // 只有**真的写进去**的才算已答；写失败的那条仍是 open（⛔ 不假装成功）。
  base.openAfter = open.length - w.appended;
  return { ...base, evaluated: true };
}


// ── 充分性卡死信号（AC1~AC3 / gap-goal-sufficiency-insufficient-has-no-followup-signal）────────
//
// 缺口（2026-09-15，两个真实工作区各独立确认一次，⛔ 不是假说）：确定裁决 `insufficient` 写进
// `.quay/goal-sufficiency-cache.json` 之后**没有任何下游消费者**——它只在每一轮
// `.quay/goal-round.jsonl` 里原样重复，不升级成 finding/立案、不提醒、不上面板。两个实例：
//   ① 本仓 GOAL-018：body 缺 `## 退出条件` ⇒ 机械层直接判 insufficient（从未调语义判官）⇒ GOAL 静默卡死；
//   ② quay-fleet GOAL-005：在域 AC 全部真实 achieved，而语义判官对这组 AC 的裁决是 `insufficient`
//      （`.quay/goal-sufficiency-cache.json` 里是一条**已确定**的缓存记录，约 35 轮原样重复）
//      ⇒ GOAL 永久卡在 active，无人知道要去改 AC 集合或退出条件。
//
// 本节补的就是那条：把「持续 insufficient」变成**一条人可见的立案**——过 halt + 资源门 + 每轮上限后
// spawn 一个短命语义 agent，读 GOAL 的退出条件/范围/在域 AC 集合，**提议**（⛔ 不直接写）一条候选新 AC
// 或退出条件修订说明，经 `quay-file-task` 立案供人审核。⛔ 不写 goal-store；⛔ 不翻任何 GOAL/AC 状态。
//
// ⛔ 与 G9 缺口立案环是**两条并行的 spawn pass，⛔ 不合并**：G9 的输入是「AC 零任务牵引 / 常设不变式被
// 违反 / 冻结population 此刻为假」——都是**判定对象**上的缺口；本条的输入是「判据集合对目标是否充分
// 这件事上，判官已经给出否定结论而没人处理」——是**判定输入**上的缺口。合并会把「AC 全绿而目标不
// 成立」这条形态重新藏回「有缺口」里。

/** 持续 insufficient 信号的台账条目。台账 map 的键 = GOAL id；一条 entry 只记【当前】那个裁决实例
 *  （`key` = sufficiencyCacheKey）。裁决一变化 ⇒ 新实例覆盖旧实例 ⇒ 计时自动重新开始（AC2）。
 *  ⛔ 每个 (GOAL, 裁决实例) 最多 file 一次——「不是每轮都触发」由 filedAt 保证，不由阈值保证。 */
export interface SufficiencyStallEntry {
  /** 该 insufficient 裁决实例的身份 = sufficiencyCacheKey（语义输入哈希）。 */
  key: string;
  /** 该实例【首次被观察到】的时刻（ISO）。 */
  since: string;
  /** 已为该实例 file 过信号的时刻（ISO）；null = 尚未 file。 */
  filedAt: string | null;
}

/** 台账载体 basename（.quay/ 下，同 goal-sufficiency-cache.json / goal-round.jsonl 族——gitignored
 *  运行时载体，⛔ 不 commit）。 */
const SUFFICIENCY_STALL_BASENAME = "goal-sufficiency-followup.json";

/** 台账条目的解析（**单一实现**）：本 pass 的读与后台退订（`onExit` 失败回退 filedAt）共用它，
 *  ⛔ 不各写一份（两份解析器漂移 = 下一个假命中源）。读不懂的单条 ⇒ null（⛔ 不冒充命中）。 */
function keepSufficiencyStallEntry(v: Record<string, unknown>): SufficiencyStallEntry | null {
  if (typeof v.key !== "string" || typeof v.since !== "string") return null;
  return { key: v.key, since: v.since, filedAt: typeof v.filedAt === "string" ? v.filedAt : null };
}

/** 一条裁决实例的 stall 判定（**纯函数**：state 与时钟都从入参来 ⇒ 可被直接单测，无需起 driver）。
 *  四态互不同形（硬规则 3b）——⛔ 不折叠成一个布尔：
 *    not-insufficient  当前裁决不是 insufficient（covered / not-evaluated）⇒ 条目删除、不计时（AC3）；
 *    wait              是 insufficient，但本实例计时未到阈值 ⇒ 本轮不 file；
 *    file              是 insufficient 且计时已到阈值且尚未 file ⇒ 本轮 file（AC1/AC2）；
 *    already-filed     本实例已经 file 过 ⇒ ⛔ 不再 file（AC2：不是每轮都触发）。
 *  `next` = 更新后该 GOAL 应持有的台账条目；null ⇒ **删除**（⛔ 不保留陈旧实例——留着会让裁决变化后
 *  的计时不重置，正是 AC2 禁止的形态）。`elapsedMs` = 本实例已计时时长；not-insufficient 时 null
 *  （⛔ 「不计时」与「计时 0 秒」不得同形）。 */
export function sufficiencyStallReading(
  verdict: SufficiencyVerdict,
  currentKey: string,
  prior: SufficiencyStallEntry | null,
  nowMs: number,
  windowMs: number,
): { decision: "not-insufficient" | "wait" | "file" | "already-filed"; next: SufficiencyStallEntry | null; elapsedMs: number | null } {
  if (verdict !== "insufficient") return { decision: "not-insufficient", next: null, elapsedMs: null };
  const nowIso = new Date(nowMs).toISOString();
  const sameInstance = prior !== null && prior.key === currentKey;
  // ⛔ prior.since 读不懂 ⇒ 从此刻**重新计时**（方向 = 「再等一个窗口」）：硬规则 3b —— 「读不懂」
  // 不得冒充「已经等够了」而立即 file，也不得冒充「没到阈值」而永久静默。
  const parsedSince = sameInstance ? Date.parse(prior.since) : NaN;
  const sinceValid = Number.isFinite(parsedSince);
  const entry: SufficiencyStallEntry = {
    key: currentKey,
    since: sinceValid ? prior.since : nowIso,
    filedAt: sameInstance ? prior.filedAt : null,
  };
  const elapsedMs = nowMs - (sinceValid ? parsedSince : nowMs);
  if (entry.filedAt !== null) return { decision: "already-filed", next: entry, elapsedMs };
  if (elapsedMs >= windowMs) return { decision: "file", next: entry, elapsedMs };
  return { decision: "wait", next: entry, elapsedMs };
}

/** 一条 stall 信号的逐条**发起**读数（同 GapSpawnOutcome 的形态：⛔ 零诊断信息的 spawn 不可接受——
 *  一个没跑起来的信号 agent 必须留下「卡在哪一步」，否则它自己就是下一个静默缺口）。
 *
 *  ⛔ 与 GapSpawnOutcome 同理：本轮不等 agent 退出 ⇒ 这里没有 exitCode/stdout/timedOut；退出码与完整
 *  输出在 `logPath` 指向的诊断文件里（footer 行）。`state` 是枚举（⛔ 布尔）：`spawn-failed` 含
 *  「launchArgv 构造失败」（argv 都没拼出来，⛔ 那是另一件比 spawn 失败更早的事，但下游关心的读数
 *  相同：这次没有 agent 被发起）。 */
export interface SufficiencyStallOutcome {
  goal: string;
  key: string;
  state: "launched" | "spawn-failed";
  pid: number | null;
  error: string | null;
  logPath: string | null;
}

/** 充分性卡死信号的 pass 读数。⛔ 五个计数互不同形（硬规则 3b）：本 pass **每轮都跑**，故
 *  「本轮零条 insufficient」是一个**测量**（不是一个缺席）；「被 halt/资源门/上限挡住」也单独计数，
 *  ⛔ 不得与「还没到阈值」折叠成同一个 0。 */
export interface SufficiencyStallPassResult {
  /** 本轮裁决为 insufficient 的 active GOAL 数。 */
  insufficient: number;
  /** 本轮仍在计时、未到阈值的实例数。 */
  waiting: number;
  /** 本轮已 file 过、不再重复 file 的实例数。 */
  alreadyFiled: number;
  /** 本轮**发出**的信号数（= spawn 成功发起，`state==="launched"`）。⛔ 不等待 agent 的退出码：
   *  退出非 0 / 超时的实例由后台监督链把 `filedAt` 退回 null（下一轮仍在阈值内即可重试），
   *  与旧实现「exitCode===0 才消耗机会」的**结论**一致，只是这个结论晚一轮到达。 */
  filed: number;
  /** 本轮到达阈值但被 halt / 资源门 / 每轮上限挡下的条数（⛔ 与 waiting 不同形）。 */
  deferred: number;
  /** 本轮 spawn 是否调用了 LLM（派生自真实 argv，⛔ 不硬编码）。 */
  llmInvoked: boolean;
  /** 逐条 spawn 诊断。 */
  outcomes: SufficiencyStallOutcome[];
  /** 本轮在阶段边界收到了停机要求 ⇒ 本 pass **没有发起**（gap-meta-routinestopcooperation）。
   *  此时上面三个「实例计数」是 `-1`（= 没数，⛔ 不是「数出来零条」；硬规则 3b），`outcomes` 为空。
   *  ⛔ 缺省 absent = 跑过 —— 既有消费者与既有轮记录的字段集逐字不变。 */
  stopped?: boolean;
}

/** 充分性卡死信号的 pass：对每条【本轮裁决为 insufficient】的 active GOAL 过一遍台账——
 *  首次观察 ⇒ 开始计时；计时 ≥ 阈值且未 file 过 ⇒ spawn 一个短命语义 agent 去**提议**一条候选
 *  新 AC / 退出条件修订并立案（⛔ 不写 goal-store）。⛔ 每个裁决实例最多 file 一次。
 *
 *  ⛔ 计时与 spawn 分开：halt / 资源门 / 每轮上限只挡 **spawn**，⛔ 不挡**计时**（读数零 LLM，
 *  不受资源约束——同 G9 环「机械 criterion/缺口读数不受 halt 约束」的口径）。被挡下的条数记进
 *  `deferred`，下一轮仍在阈值内即重试。 */
export function runSufficiencyFollowupPass(
  readings: Array<{ goal: string; verdict: SufficiencyVerdict; key: string }>,
  records: Array<Record<string, unknown>>,
  root: string,
  opts: {
    /** 覆盖信号 agent 命令前缀（测试缝；prompt 仍作末参数追加）。 */
    followupCmd?: string | null;
    /** 覆盖信号 agent spawn 超时（缺省 = 同 gap-filing 的 drivers.yml 字段）。 */
    followupTimeoutMs?: number;
    llmCommands?: readonly string[];
    spawnCap?: number;
    resourceGateArgv?: string[] | null;
    halted?: boolean;
    /** 覆盖 stall 窗口（缺省 = sufficiencyStallWindowMs 的推导式）。 */
    stallWindowMs?: number;
    /** 推导缺省窗口用的两项（main() 传生效值；⛔ 不传则各自回落）。 */
    roundIntervalMs?: number;
    judgeWallclockMs?: number;
    /** 测试缝：注入「现在」（缺省 Date.now()）。 */
    nowMs?: number;
  } = {},
): SufficiencyStallPassResult {
  const nowMs = opts.nowMs ?? Date.now();
  const dir = path.join(root, ".quay");
  const windowMs = opts.stallWindowMs ?? sufficiencyStallWindowMs(root, {
    roundIntervalMs: opts.roundIntervalMs,
    judgeWallclockMs: opts.judgeWallclockMs,
  });
  // 台账载体的读写复用通用实现（readCacheMap/writeCacheMap）——⛔ 不为这条抄一份同形代码
  // （两份解析器漂移是下一个假命中源，同 sufficiency cache 的接法）。
  const ledger = readCacheMap<SufficiencyStallEntry>(dir, SUFFICIENCY_STALL_BASENAME, keepSufficiencyStallEntry);
  const toFile: Array<{ goal: string; key: string }> = [];
  let insufficient = 0;
  let waiting = 0;
  let alreadyFiled = 0;
  for (const r of readings) {
    const d = sufficiencyStallReading(r.verdict, r.key, ledger.get(r.goal) ?? null, nowMs, windowMs);
    if (d.next === null) ledger.delete(r.goal);
    else ledger.set(r.goal, d.next);
    if (r.verdict !== "insufficient") continue;
    insufficient++;
    if (d.decision === "wait") waiting++;
    else if (d.decision === "already-filed") alreadyFiled++;
    else if (d.decision === "file") toFile.push({ goal: r.goal, key: r.key });
  }
  // 台账**先**落盘（记下「何时开始计时」）：spawn 失败不丢计时起点——下一轮仍在阈值内即可重试。
  writeCacheMap(dir, SUFFICIENCY_STALL_BASENAME, ledger);

  const outcomes: SufficiencyStallOutcome[] = [];
  let llmInvoked = false;
  let deferred = 0;
  let spawnable = toFile;
  if (spawnable.length > 0) {
    // halt / 资源门 / 每轮上限与 G9 缺口环【同一份实现】（driver-shared / goalSpawnCap 的单一真相源，
    // ⛔ 不各写一份谓词）。三者的语义都是「本轮不 spawn」，但都记进 deferred（⛔ 不静默丢弃）。
    if (opts.halted) {
      deferred = spawnable.length;
      spawnable = [];
    } else {
      const gate = resourceGateCheck(root, opts.resourceGateArgv ?? null);
      if (!gate.go) {
        deferred = spawnable.length;
        spawnable = [];
      } else {
        const cap = goalSpawnCap(root, opts.spawnCap);
        if (spawnable.length > cap) {
          deferred = spawnable.length - cap;
          spawnable = spawnable.slice(0, cap);
        }
      }
    }
  }
  // 每 spawn 超时：与 gap-filing agent 同源（同为 fix-worker 角色、同为一次性语义 agent），
  // ⛔ 不另立一个字面量；测试缝可覆盖。
  const timeoutMs = goalGapWorkerTimeoutMs(root, opts.followupTimeoutMs);
  for (let i = 0; i < spawnable.length; i++) {
    const t = spawnable[i];
    const goal = records.find((r) => String(r.id ?? "") === t.goal) ?? {};
    const inScope = inScopeAcsOf(records, t.goal);
    const entry = ledger.get(t.goal);
    const elapsedMs = entry ? Math.max(0, nowMs - Date.parse(entry.since)) : 0;
    let argv: string[];
    try {
      argv = buildSufficiencyFollowupArgv(goal, inScope, root, Number.isFinite(elapsedMs) ? elapsedMs : 0, opts.followupCmd);
    } catch (e) {
      // launchArgv 抛错（profiles.yml 缺失/非法）⇒ 记诊断，⛔ 不静默：这条 spawn 没发生。
      outcomes.push({
        goal: t.goal, key: t.key, state: "spawn-failed", pid: null,
        error: `launchArgv failed: ${e && typeof e === "object" && "message" in e ? String((e as Error).message) : String(e)}`,
        logPath: null,
      });
      continue;
    }
    // llm_invoked 派生自真实 argv（⛔ 不硬编码 true）；全部 targets 用同一命令前缀 ⇒ 取首条即可。
    if (i === 0) llmInvoked = isLlmInvocation(argv, opts.llmCommands ?? LLM_COMMAND_SET_DEFAULT);
    // ⛔ 只起不等待（同 G9 缺口环，同一个 `spawnGapWorker`）：本轮不等 agent 退出。
    // `filedAt` 的语义随之拆成两拍——
    //   ① **发起即消耗**：launch 成功 ⇒ 立刻记 filedAt（否则下一轮会在 agent 还在跑时重复派发，
    //      同一实例被 spawn 多次）；
    //   ② **失败则退回**：后台 `onExit` 读到超时/非零退出 ⇒ 把 filedAt 清回 null（下一轮仍在阈值内
    //      即可重试）。这与旧实现「exitCode===0 才记 filedAt」的**结论**一致，只是结论晚一轮到达；
    //      退回是保守方向（漏退 = 不重试，⛔ 不会变成重复派发）。
    // ⛔ 不解析 agent 自述判「立没立案」（同 G9：⛔ 不信自述）——本 pass 的产物是「信号被发出」这件事，
    // 信号到没到由 agent 自己的 ABI 写路径保证。
    const r = spawnGapWorker(argv, root, timeoutMs, {
      label: `sufficiency-${t.goal}`,
      onExit: (x) => {
        if (x.exitCode === 0 && !x.timedOut) return; // 成功 ⇒ 保持已消耗
        // 失败 ⇒ 退回「没消耗」。重读一次再写：闭包里那份 map 是**本轮开头**的快照，直接用会覆盖掉
        // 本轮之后写入的其它 goal 条目；只在该 goal 的裁决实例仍是同一个时才退（换了实例 = 旧结论已失效）。
        const fresh = readCacheMap<SufficiencyStallEntry>(dir, SUFFICIENCY_STALL_BASENAME, keepSufficiencyStallEntry);
        const cur = fresh.get(t.goal);
        if (!cur || cur.key !== t.key || cur.filedAt === null) return;
        fresh.set(t.goal, { ...cur, filedAt: null });
        writeCacheMap(dir, SUFFICIENCY_STALL_BASENAME, fresh);
      },
    });
    outcomes.push({ goal: t.goal, key: t.key, state: r.state, pid: r.pid, error: r.error, logPath: r.logPath });
    if (r.state === "launched" && entry) entry.filedAt = new Date(nowMs).toISOString();
  }
  if (outcomes.length > 0) writeCacheMap(dir, SUFFICIENCY_STALL_BASENAME, ledger);
  return {
    insufficient,
    waiting,
    alreadyFiled,
    filed: outcomes.filter((o) => o.state === "launched").length,
    deferred,
    llmInvoked,
    outcomes,
  };
}

// ── 判据 worktree（SPEC-goal-branch-2026-10-03 §5 B1 / §4.10，裁定⑩㉒）─────────────────────────
//
// B1：AC 判据的 cwd 曾是主检出的 git root，而主检出跟 `develop`——branch-mode goal 的代码只在
// `goal/<id>` 上 ⇒ 判据看不到 ⇒ AC 永不 achieved ⇒ goal 永不并入。**是死锁，不是延迟。**
//
// 本条兑现裁定⑩的「每个 branch-mode goal 一个 detached 判据 worktree」，并把它按裁定㉒ 归给
// goal-driver：创建 / 刷新 / 删除都在这里（store 只按 AC 的 GOAL 选 cwd，⛔ 不自己建）。
// ⛔ **detached，⛔ 不检出 `goal/<id>` 本身**：一个分支被第二个 worktree 检出后，
// `git push . <sha>:refs/heads/goal/<id>` 会被拒（「branch is checked out」），而那正是 goal 分支
// 自己快进的通道——detached 是这个选择成立的前提，不是风格。
// ⛔ 路径经 `goalCriterionWorktreeDir`（Core 单一推导：配置解析出的 worktree 命名空间 + `goal-<id>`），
// goal-driver 不自己拼「quay-worktrees」这类字面量。
//
// **刷新与求值串行**（§4.10）：本函数在 runGoalRound 的 pass 1 之前【同步】跑完，故判据绝不会跑在
// 半更新的树上。**存在性 = 分支存在性**（单一谓词，⛔ 不另存一个「该不该有 worktree」的标志）：
// `goal/<id>` 在 ⇒ 该有 worktree；分支已删（并入 §4.7 / 废弃 §4.2）⇒ 删掉 worktree，判据自动回到
// 主检出（与 store 侧 `resolveCriterionRoot` 的同一条派生规则互为镜像）。

/** 一条判据 worktree 的本轮处置读数。`state` 是枚举（硬规则 3）：⛔ 不折成布尔——「本来就不该有」
 *  （no-branch）与「该有却建不出来」（failed）必须可区分，否则失败会伪装成正常。 */
export interface CriterionWorktreeReading {
  goal: string;
  branch: string;
  path: string;
  state: "created" | "refreshed" | "current" | "removed" | "no-branch" | "failed";
  /** worktree 处置后其 HEAD 的 sha；null = 读不到（⛔ 与「没有 worktree」不同形，硬规则 3b）。 */
  headSha: string | null;
  reason: string | null;
  /** §4.10 裁定㉓ —— 建/刷时对判据 worktree 做的 `.quay/` 只读快照读数；null = 本轮没做快照
   *  （`current`/`no-branch`/`failed`），⛔ 与「做了且零文件」不同形（硬规则 3b）。 */
  quaySnapshot: QuaySnapshotReading | null;
  /** §4.10 裁定㉒ —— 删 worktree **之前**停掉其上 serve 的读数；null = 本轮没有删除（不适用）。
   *  ⛔ 与「删了但没有 serve」不同形：后者是 `not-running` 的显式读数。 */
  previewStop: PreviewStopReading | null;
  /** 判/预览 worktree 的依赖装配读数（`ensureWorktreeNodeModules`，单一实现）：一个裸
   *  `git worktree add` 不带 gitignored 的 `node_modules`，预览 serve / 判据求值都会
   *  ERR_MODULE_NOT_FOUND。建/刷/沿用（current）时处置并如实记读数；null = 本轮没走到处置
   *  （no-branch/failed/removed），⛔ 与「处置了且主检出没有依赖」（source-absent）不同形（硬规则 3b）。 */
  nodeModules: WorktreeNodeModulesReading | null;
}

/** git 的机械调用（同步、无 shell）。⛔ 失败不抛——调用方要看的是读数，不是异常。 */
function gitIn(cwd: string, args: string[]): { ok: boolean; stdout: string; stderr: string } {
  // INVOCATION: git-runner.ts (finding `git-wrapper-eight-contracts`); the trimmed-streams fold stays.
  const r = runGit(cwd, args);
  if (r.status === -1) return { ok: false, stdout: "", stderr: "git could not be invoked" };
  return { ok: r.status === 0, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}

/** 一个 goal 的判据 worktree 是否存在（`git worktree list --porcelain` 的登记面，⛔ 不是「目录在不在」：
 *  目录被手工删掉而登记还在时，`git worktree add` 会因「already registered」拒绝）。
 *
 *  ⛔ 两侧都取 `realpathOrSelf`，⛔ 不用 `path.resolve`：`git worktree add` 登记的是**真实路径**
 *  （`/data/home/yale/...`）而 `goalCriterionWorktreeDir` 推导的是**别名**（`/home/yale/...`，指向它的
 *  符号链接），`path.resolve` 不解析符号链接 ⇒ 永远不等 ⇒ 已登记的 worktree 每轮被当「未登记」重
 *  `add` ⇒ `already exists` 失败 ⇒ 判据树冻结在首次 tip
 *  （gap-goal-criterion-worktree-registered-check-blind-to-symlinked-root）。 */
function criterionWorktreeRegistered(root: string, wtPath: string): boolean {
  const r = gitIn(root, ["worktree", "list", "--porcelain"]);
  if (!r.ok) return false;
  const target = realpathOrSelf(wtPath);
  for (const line of r.stdout.split("\n")) {
    if (!line.startsWith("worktree ")) continue;
    if (realpathOrSelf(line.slice("worktree ".length).trim()) === target) return true;
  }
  return false;
}

/** 让一个 branch-mode goal 的判据 worktree 停在该分支 tip 上（建/刷）。返回处置读数。
 *
 *  §4.10 裁定㉓：建/刷之后立刻做一次主检出 `.quay/` 的**只读快照**（快照语义与排除项在 Core
 *  `snapshotQuayDirInto` 单一实现里）。⛔ 只在建/刷时做，`current` 不做——每轮对 5G 级的 `.quay/`
 *  重拷是把「快照」变成一次事故，而 refresh 正是「树变了、副本该重来」的那一次。 */
function ensureGoalCriterionWorktree(root: string, goalId: string): CriterionWorktreeReading {
  const branch = goalBranchName(goalId);
  const wtPath = goalCriterionWorktreeDir(root, goalId);
  const tip = goalBranchTip(root, goalId);
  const base = { goal: goalId, branch, path: wtPath, headSha: null as string | null, reason: null as string | null, quaySnapshot: null as QuaySnapshotReading | null, previewStop: null as PreviewStopReading | null, nodeModules: null as WorktreeNodeModulesReading | null };
  if (tip === null) return { ...base, state: "no-branch", reason: `branch ${branch} not resolvable` };

  const registered = criterionWorktreeRegistered(root, wtPath);
  if (!registered) {
    const add = gitIn(root, ["worktree", "add", "--detach", wtPath, tip]);
    if (add.ok) return { ...base, state: "created", headSha: tip, quaySnapshot: snapshotQuayDirInto(root, wtPath), nodeModules: ensureWorktreeNodeModules(root, wtPath) };
    // 「already registered」而登记表里没有 = 陈旧登记（目录被手工删过）⇒ prune 后重试一次。
    gitIn(root, ["worktree", "prune"]);
    const retry = gitIn(root, ["worktree", "add", "--detach", wtPath, tip]);
    if (retry.ok) return { ...base, state: "created", headSha: tip, quaySnapshot: snapshotQuayDirInto(root, wtPath), nodeModules: ensureWorktreeNodeModules(root, wtPath) };
    return { ...base, state: "failed", reason: `worktree add failed: ${retry.stderr.slice(0, 200)}` };
  }

  const head = gitIn(wtPath, ["rev-parse", "HEAD"]);
  if (head.ok && head.stdout === tip) return { ...base, state: "current", headSha: tip, nodeModules: ensureWorktreeNodeModules(root, wtPath) };

  // 刷新：detached 移动 HEAD 到新 tip。`--force` 丢弃 worktree 里的本地改动——判据 worktree 是**一次性的
  // 求值面**（§4.10：预览内的写操作随刷新丢弃），保留它们只会让下一轮判据跑在一棵混合树上。
  const co = gitIn(wtPath, ["checkout", "--detach", "--force", tip]);
  if (co.ok) return { ...base, state: "refreshed", headSha: tip, quaySnapshot: snapshotQuayDirInto(root, wtPath), nodeModules: ensureWorktreeNodeModules(root, wtPath) };

  // 刷新失败（例如未跟踪文件挡路）⇒ 拆掉重建，⛔ 不把失败留在原地当「已刷新」。
  // ⛔ 删之前先停 serve（§4.10）：否则留下一个 cwd 已被删除的孤儿进程。
  const previewStop = stopPreviewServe(wtPath);
  gitIn(root, ["worktree", "remove", "--force", wtPath]);
  const readd = gitIn(root, ["worktree", "add", "--detach", wtPath, tip]);
  if (readd.ok) return { ...base, state: "created", headSha: tip, quaySnapshot: snapshotQuayDirInto(root, wtPath), previewStop, nodeModules: ensureWorktreeNodeModules(root, wtPath) };
  return { ...base, state: "failed", reason: `refresh failed (${co.stderr.slice(0, 120)}) and re-add failed (${readd.stderr.slice(0, 120)})`, previewStop };
}

/** 一条 goal 分支补建读数（gap-goal-branch-active-branch-mode-goal-without-branch-never-self-heals）。 */
export interface GoalBranchBackfillReading {
  goal: string;
  branch: string;
  /** `ensureGoalBranch` 的分类（created/reused/blocked/unreadable）——⛔ 不折成布尔（硬规则 3）。 */
  action: GoalBranchAction;
  ok: boolean;
  /** created/reused 之外的第三种「没做成但也没失败」的取值（读不出输入，硬规则 3b）。 */
  notEvaluated: boolean;
  /** 补建后分支的 tip（created ⇒ 分支落点；reused ⇒ 既有 tip；blocked/unreadable ⇒ null）。 */
  sha: string | null;
  base: string | null;
  detail: string;
}

/**
 * 幂等的 goal 分支补建（gap-goal-branch-active-branch-mode-goal-without-branch-never-self-heals）。
 *
 * 缺陷（2026-10-05 在 cantus 只读核实）：`goal/<id>` 只在「把 goal 写成 active」或「`branch` 第一次
 * 置 true」的那一次 store 写入里创建（goal-store 的 `ensureGoalBranch` 调用点，条件
 * `enteringActive || branchJustSet`）——此后没有任何 driver 事后补建。于是一个 active ∧ `branch:true`
 * 而没有 `goal/<id>` 的 goal 会一直这样（激活由不带这段代码的旧 CLI 完成 / 分支被手工删 / 创建失败只
 * 打了一行 stderr）。此时任务按 `goal_ac` 解析合并目标得到 `develop`（reason=branch-absent），
 * isolation 的全部价值静默失效而没有任何读数提示。
 *
 * 本轮处置：对每个 branch-mode GOAL，若 ①`status` 为 active ②`goal/<id>` 不存在 ③账本里没有该 goal 的
 * **landed** 并入结果 ⇒ 调 Core 的 `ensureGoalBranch`（`goal/<id>` 的【唯一创建落点】）补建，并如实
 * 落一条读数（含 action 与 tip sha）。
 *
 * ③ 的必要性（硬规则 3b：「从未创建」与「并入后已删」是两种形态）：并入成功后 `goal/<id>` 被删、而
 * goal 仍 active 直到 achieved——只按「分支缺失」补建会凭空再造一条分支。判据取已落账的并入结果事件
 * （`readGoalMergeResults`，goal 侧可读的账本载体），⛔ 不引入第二个「已并入」定义（硬规则 5b）。
 *
 * ⛔ 只读 git 引用与 goal 侧账本事件；⛔ 不写 task、⛔ 不参与任何 flip / 关闭判定。幂等：分支已存在时
 * 直接跳过（⛔ 不调 `ensureGoalBranch`、⛔ 不移动 tip）。
 */
export function backfillMissingGoalBranches(
  root: string,
  goals: Array<Record<string, unknown>>,
): GoalBranchBackfillReading[] {
  const out: GoalBranchBackfillReading[] = [];
  // 账本只在真有候选（缺失分支的 active branch-mode goal）时才读一次——无候选 = 零 git/gate 读。
  let landedGoals: Set<string> | null = null;
  for (const g of goals) {
    if (g.branch !== true) continue;
    const gid = String(g.id ?? "");
    if (!gid.startsWith("GOAL-")) continue;
    if (g.status !== "active") continue;
    if (goalBranchRefExists(root, gid)) continue; // 已存在 ⇒ 幂等跳过（⛔ 不调 ensureGoalBranch）
    if (landedGoals === null) {
      landedGoals = new Set(
        readGoalMergeResults(root).filter((r) => r.outcome === "landed").map((r) => r.goalId),
      );
    }
    if (landedGoals.has(gid)) continue; // 并入后已删 ⇒ ⛔ 不得补建
    const rep = ensureGoalBranch(root, gid);
    out.push({
      goal: gid,
      branch: rep.name,
      action: rep.action,
      ok: rep.ok,
      notEvaluated: rep.notEvaluated,
      sha: rep.sha,
      base: rep.base,
      detail: rep.detail,
    });
  }
  return out;
}

/** 本轮处置：branch:true 的每个 GOAL 一条读数（⛔ 只扫 branch:true——普通 goal 结构上没有判据 worktree，
 *  逐条探 200 个 goal 的分支存在性是白花的 git 调用）。 */
export function syncGoalCriterionWorktrees(
  root: string,
  goals: Array<Record<string, unknown>>,
): CriterionWorktreeReading[] {
  const out: CriterionWorktreeReading[] = [];
  for (const g of goals) {
    if (g.branch !== true) continue;
    const gid = String(g.id ?? "");
    if (!gid.startsWith("GOAL-")) continue;
    const wtPath = goalCriterionWorktreeDir(root, gid);
    const exists = goalBranchRefExists(root, gid);
    if (!exists) {
      // 分支已删（并入 §4.7 / 废弃 §4.2）⇒ 判据回主检出；留在盘上的 worktree 是孤儿，删掉。
      // ⛔ state=removed 与 no-branch 分开：前者是「本轮真删了一个」，后者是「本来就没有」。
      if (criterionWorktreeRegistered(root, wtPath)) {
        // §4.10 裁定㉒：**先停 serve 再删 worktree**——否则留下一个 cwd 已被删除的孤儿进程。
        // 读的是【该 root 自己】的 .quay/server.json（⛔ 不是主检出的登记），停不掉时读数照实带出。
        const previewStop = stopPreviewServe(wtPath);
        const rm = gitIn(root, ["worktree", "remove", "--force", wtPath]);
        if (rm.ok) { gitIn(root, ["worktree", "prune"]); out.push({ goal: gid, branch: goalBranchName(gid), path: wtPath, state: "removed", headSha: null, reason: null, quaySnapshot: null, previewStop, nodeModules: null }); }
        else out.push({ goal: gid, branch: goalBranchName(gid), path: wtPath, state: "failed", headSha: null, reason: `worktree remove failed: ${rm.stderr.slice(0, 200)}`, quaySnapshot: null, previewStop, nodeModules: null });
      } else {
        out.push({ goal: gid, branch: goalBranchName(gid), path: wtPath, state: "no-branch", headSha: null, reason: null, quaySnapshot: null, previewStop: null, nodeModules: null });
      }
      continue;
    }
    out.push(ensureGoalCriterionWorktree(root, gid));
  }
  return out;
}

// ── 一轮（机械环）─────────────────────────────────────────────────────────────────────────

/** 轮内一个阶段的实测工时（tasks/gap-goal-ring-round-never-completes-under-flat-watchdog 步 1）。 */
export interface GoalPhaseTiming {
  /** 阶段名（见 `GOAL_PHASE_NAMES`；⛔ 不复用 / 不缩写——判据按名字读数）。 */
  name: string;
  /** 该阶段本轮累计实测毫秒（同一阶段被多次进入时相加）。⛔ 数值，⛔ 不是 "?" 之类的占位。 */
  durationMs: number;
}

/** 读不到阶段工时时的**独立取值**（硬规则 3b）：`{evaluated:false, cause}` 与「一个空数组」不同形
 *  —— 空数组会让「没测到」与「测到了，全是零」共用同一个输出。 */
export interface GoalPhasesNotEvaluated {
  evaluated: false;
  cause: string;
}

export type GoalPhasesReading = GoalPhaseTiming[] | GoalPhasesNotEvaluated;

/** 阶段名的单一真相源。⚠️ 这里只有**名字**；每个阶段在 `runGoalRound` 里各自被包一次计时。
 *  前四段是判据必须覆盖的（pass-1 criteria / sufficiency / standingRecheck / ciRuns）；其余是实现
 *  里真实存在的阶段，一并计时是为了让「哪一段吃掉了 20 分钟」对**所有**阶段可回答，而不只对四个。 */
export const GOAL_PHASE_NAMES = [
  "criteria",          // pass 1 + pass 1b：逐条 criterion 的 gateCriterion
  "sufficiency",       // 充分性语义判定（LLM）
  "objective",         // 业务目标层判定（LLM）
  "standingRecheck",   // ②b 常设域内立案前直接量复核
  "ciRuns",            // ⑨ CI run 载体采集
  "storeList",         // pass 1 / pass 2 的 goal list
  "taskFacts",         // tasks/*.md 读取
  "filing",            // 立案台账核对
  "criterionWorktrees",// 判据 worktree 建/刷/删
  "flips",             // writeGoalStatus（I2 达成翻转 / ⑧ 激活）
  "frozenSweep",       // pass 1c 冻结域轮转
  "requests",          // pass 1d 请求队列消费
  "staleness",         // I3/I4
  "achievedFailing",   // I5
  "frozenFailing",     // ③ 冻结域「此刻为假」纯读
  "frozenRecheck",     // ③b 冻结域立案前复核
  "readyPool",         // ⑤ stalled 的结构量
  "gaps",              // ⑤ 缺口计算
  "next",              // ⑤b 下一步投影
  "goalOutcome",       // ⑤c 目标级负结论的处置（读载体 + 消费者的动作）
  "triage",            // ⑦/⑧ draft AC 分诊与激活
  "gapSpawn",          // ⑥ G9 spawn pass
  "sufficiencyStall",  // ⑥b 卡死信号 pass
  "targetHealth",      // 被驱动系统健康度探针（在 runGoalRound 之外、由例程包一层）
] as const;

/** 阶段计时器：一处 `add`，多处调用点。⛔ 不改判定——只累加毫秒。 */
export interface GoalPhaseClock {
  /** 已计时的阶段（数组身份稳定：调用方传来的 `phasesOut` 与 `value.phases` 是同一个数组）。 */
  readonly phases: GoalPhaseTiming[];
  add(name: string, durationMs: number): void;
}

/** 造一个计时器。`sink` 为空 ⇒ 自建数组；否则就地写入调用方的数组（`goalDriverRoutines` 用它把
 *  `targetHealth` 这段**在 runGoalRound 之外**的工时也并进同一条读数）。 */
export function makeGoalPhaseClock(sink?: GoalPhaseTiming[]): GoalPhaseClock {
  const phases: GoalPhaseTiming[] = sink ?? [];
  return {
    phases,
    add(name: string, durationMs: number): void {
      if (!Number.isFinite(durationMs) || durationMs < 0) return;
      const hit = phases.find((p) => p.name === name);
      if (hit) hit.durationMs += Math.round(durationMs);
      else phases.push({ name, durationMs: Math.round(durationMs) });
    },
  };
}

/** 「这一轮在下一个可中断边界被停机要求截断」的哨兵值（`stopAware` 的返回值）。
 *
 *  ⛔ 不用 `null` / `undefined` / 一个空对象当哨兵：本文件里 `null` 已经在多处表示「读不到输入」，
 *  再来一个同形的 `null` 会让「停机截断」与「spawn 失败」在调用点上无法区分（硬规则 3b）。 */
export const STOPPED = Symbol("goal-round-stopped");

/** 停机感知的 await（gap-meta-routinestopcooperation）。
 *
 *  WHY（本轮要消灭的形态）：`runResidentQualityGateLoop` 的轮内停机协作会先 `abort()` 传进来的
 *  `signal`、再给例程 `stopGraceMs`（缺省 5s）自己收尾，过时不候就**放弃整轮**（写下一条
 *  `abandonedMidRound` 的 `not-evaluated` 事实，这一轮 routine 自己的 Facts 一条都不落）。goal 环
 *  此前**从不看 signal**（`run` 声明上没有 `RoutineRunContext`）⇒ 每一次自刷新/停机的请求都落在轮
 *  中途，于是每一条 goal 轮都是「被放弃的轮」，而不是一条完成的轮。
 *
 *  ⛔ 为什么是「停止等待」而不是「杀掉子进程」：在飞的那一段是 `runAsync` 派出去的子进程，本文件
 *  没有它的句柄（`runAsync` 不带取消通道），而给它加取消通道要改全仓共享的 spawn 原语。被留在飞的那
 *  条子进程是 `quay goal gate <AC>` / 一个判官 —— 前者只往台账追加一条**幂等**的 GateEvent、下一轮
 *  照旧重判，后者只写自己的缓存；故「不再等它」的残留是一条可解释的证据，而不是一个未落痕的动作。
 *  ⚠️ 反过来，**写**路径（`writeGoalStatus`，持有 `goals/<id>.lock`）⛔ 不走这条通道：停机之后我们
 *  不再**发起**任何写（见 `runGoalRound` 里各 `stopRequested()` 闸），在飞的那一笔照旧 await 到它
 *  自己收尾（它有派生自记录声明的上界），因此不会留下孤儿锁。
 *
 *  契约：`signal` 缺省 ⇒ 逐字等于 `await p`（手动单发 / `--once` / 所有既有调用方零行为变化）。 */
export async function stopAware<T>(p: Promise<T>, signal?: AbortSignal): Promise<T | typeof STOPPED> {
  if (signal === undefined) return await p;
  // 落选分支的 rejection 必须被消费掉：否则一条「我们已经不再等」的 spawn 失败会升级成进程级
  // unhandledRejection（anchor 的 crash 兜底会把整个进程打掉 —— 那正是本机制要避免的形态）。
  void p.catch(() => { /* see above */ });
  if (signal.aborted) return STOPPED;
  return await new Promise<T | typeof STOPPED>((resolve, reject) => {
    const onAbort = (): void => resolve(STOPPED);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e) => { signal.removeEventListener("abort", onAbort); reject(e); },
    );
  });
}

/** 把一段（同步或异步）工作包进计时器：原样返回它的值、原样传播它的异常（⛔ 不改行为）。
 *  失败路径同样记账——「这一段花了 8 分钟然后抛了」正是要能读到的形态。 */
export async function withPhase<T>(clock: GoalPhaseClock, name: string, fn: () => T | Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } finally {
    clock.add(name, Date.now() - t0);
  }
}

/** 本轮的**声明预算**（毫秒）——轮工时界从它派生，⛔ 不用任何扁平字面量（硬规则 4：依赖外生 N 的
 *  量不能用扁平字面量当界）。
 *
 *  组成（每一项都是**已经存在的**某段代码自己的 deadline，⛔ 不引入新的魔法数）：
 *   · 每条 criterion：`2 × (record.timeoutMs ?? CRITERION_TIMEOUT_MS)` —— 一条判据一轮里**最多被判两次**
 *     ：一次在 pass 1 / pass 1b，另一次在**立案前直接量复核**（`recheckStandingFailing` /
 *     `recheckFrozenFailing`；两个 population 互斥，故每条 AC 至多加一次）。⛔ 只算一次会低估 ——
 *     实测那 4 条复核各 ~108s，而它们原本就已经在 pass 1 里被 gate 过一次；
 *   · 每条 active GOAL：两个判官各一个 `SUFFICIENCY_TIMEOUT_MS`（充分性 / 业务目标层）；
 *   · 一次 CI 采集：`GH_CALL_TIMEOUT_MS`（`collectForRound` 每轮拉日志的墙钟预算，与此同源）；
 *   · 一次健康度探针：`HEALTH_PROBE_TIMEOUT_MS`；
 *   · 4 个**每轮一次**的纯读 store 读面（list×2 / staleness / stale-pass / 冻结轮转），每个的截止
 *     都是 `CRITERION_TIMEOUT_MS`；
 *   · I5 复验域的**第二次判据执行**（`check --achieved-failing`）：它的上限现在按工作量派生
 *     （域内条数 × 声明期限），而域 ⊂ 本轮 achieved 的 criteria ⇒ 预算里加一份 achieved 子集的
 *     期限和（与立案前复核那一项同量级、同一枚举）。⛔ 少了这项，看门狗会先杀掉一个合法慢轮
 *     （tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap）。
 *  这些阶段**串行**执行，所以「每段各自有界」之和就是整轮合法工时的上界——这正是看门狗应该取的值：
 *  低于它 ⇒ 杀掉一个合法慢轮；高于它 ⇒ 只在子步骤真的越过自己的截止时才可能到达（而那时子进程会被
 *  它自己的 deadline 杀掉）。⛔ 本函数**不是**「把缺省调大」：返回值随 criteria 集合逐轮变化。
 *
 *  `fixedStageMs` 是**测试缝**：只覆盖「固定阶段」那一半（criterion 那一半仍按声明预算派生）——
 *  负控制要在毫秒级跑完一轮，不能等真实的 20 分钟固定预算。 */
export function deriveGoalRoundWatchdogMs(input: {
  criteria: ReadonlyArray<{ timeoutMs?: unknown; status?: unknown }>;
  activeGoals: number;
  fixedStageMs?: number;
}): number {
  const deadlineOf = (ac: { timeoutMs?: unknown }): number =>
    typeof ac.timeoutMs === "number" && Number.isFinite(ac.timeoutMs) && ac.timeoutMs > 0
      ? ac.timeoutMs
      : CRITERION_TIMEOUT_MS;
  const perCriterion = input.criteria.reduce<number>((sum, ac) => sum + deadlineOf(ac), 0);
  const goals = Number.isFinite(input.activeGoals) && input.activeGoals > 0 ? Math.floor(input.activeGoals) : 0;
  // 立案前复核那一次：只对 **achieved** 的 AC 可能发生（两个复核 population 都是 achieved 的子集）。
  const recheck = input.criteria.reduce<number>(
    (sum, ac) => (String(ac.status ?? "") === "achieved" ? sum + deadlineOf(ac) : sum),
    0,
  );
  // I5 复验域那一遍：域 ⊆ 本轮 achieved 的 criteria，其派生上限 ≈ 该子集的期限和 ⇒ 预算取同一份和
  // （上界，⛔ 不是精确值——精确枚举要等 store 的子进程，预算必须在此之前算出来）。
  const reverify = recheck;
  const fixed = input.fixedStageMs ?? (
    4 * CRITERION_TIMEOUT_MS
    + goals * 2 * SUFFICIENCY_TIMEOUT_MS
    + GH_CALL_TIMEOUT_MS
    + HEALTH_PROBE_TIMEOUT_MS
  );
  return Math.round(perCriterion + recheck + reverify + fixed);
}

/** 本轮 gate 集合（与 `runGoalRound` 的 pass 1 + pass 1b **同一个枚举口径**，供派生看门狗读）。
 *  ⛔ 不在这里另造一套 population：pass 1 是「active GOAL 名下的**全部** AC」（`runGoalRound` 的筛选
 *  条件逐字相同——⛔ 不是 `inScopeAcsOf`：那个还会把 draft/superseded/retired 排除掉，而 pass 1 照样会
 *  gate 它们，用它会**低估**派生界），pass 1b 是 `standingReverifyAcs`（同一个函数），pre-merge 排除来自
 *  `preMergePhaseExcludedAcIds`（pass 1 用的同一个）。 */
export function goalRoundCriteriaOf(
  root: string,
  records: Array<Record<string, unknown>>,
  branchExists: (goalId: string) => boolean = (gid) => goalBranchRefExists(root, gid),
): Array<Record<string, unknown>> {
  const activeGoalIds = activeGoalIdsOf(records);
  const preMerge = preMergePhaseExcludedAcIds(records, branchExists);
  const standingIds = new Set(standingReverifyAcs(records, activeGoalIds).map((r) => String(r.id ?? "")));
  const out: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const r of records) {
    const id = String(r.id ?? "");
    if (!id.startsWith("AC-")) continue;
    // pass 1：active GOAL 名下的 AC（任何状态），减去本轮不评估的 post-merge AC。
    const inPass1 = activeGoalIds.has(String(r.goal ?? "")) && !preMerge.has(id);
    // pass 1b：常设复验域（`standingReverifyAcs` 已经保证「GOAL 非 active」，与本组不重叠）。
    const inPass1b = standingIds.has(id);
    if (!inPass1 && !inPass1b) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(r);
  }
  return out;
}

/** 生产派生函数：**每轮**读一次 goal 记录，按本轮声明预算导出看门狗界。
 *
 *  ⛔ 不用「上一轮记下的 criteria 集合」：那个集合在两次读之间会变（AC 增减 / GOAL 关闭），拿旧集合
 *  当本轮的界会让界系统性偏小（正是本任务要消灭的那条形态，只是把 30min 换成另一个固定值）。
 *  读不到 ⇒ 返回 `null`（交给循环回落安全缺省并落痕）；⛔ 不返回 0 / Infinity 冒充一个界。 */
export async function goalRoundWatchdogMs(
  root: string,
  opts: GoalRoundOptions = {},
): Promise<number | null> {
  const scriptRoot = opts.scriptRoot ?? resolveQuayCodeRoot();
  if (!goalCliResolvable(scriptRoot)) return null;
  const listRecords = opts.listGoalRecordsFn ?? ((sr: string | null, dr: string, o: { noEvidence?: boolean }) => listGoalRecords(sr, dr, o));
  let records: Array<Record<string, unknown>>;
  try {
    records = await listRecords(scriptRoot, root, { noEvidence: true });
  } catch {
    return null;
  }
  return deriveGoalRoundWatchdogMs({
    criteria: goalRoundCriteriaOf(root, records),
    activeGoals: activeGoalIdsOf(records).size,
  });
}

// ── 目标级负结论的**消费者**（tasks/gap-meta-goaloutcomedispositionconsumer）───────────────────
// THE DEFECT (measured 2026-12-16T13:52:45Z, `divergences[0].repeatCount = 12`):
// `throughput-ab-refresh-routine.ts` copies the carrier's `goalOutcome` into a
// `goal-outcome-disposition` Fact every enabled round — and that Fact had ZERO readers in
// production code (`grep -rn GOAL_OUTCOME_DISPOSITION_FACT` hits only the producer and its own
// test). So a goal-level `not-achieved` conclusion was written down and dropped, and the ONLY
// mechanism that ever saw it was the re-measure clock (⑤d reads `notMet` as "is a re-measure
// due"). AC-968/974/975 stayed `active`+failing for 12 rounds and AC-973 stayed `achieved`+failing
// for 12 rounds, each round's reply to a NEGATIVE conclusion being "measure again".
//
// WHAT THIS SECTION IS (and ⛔ is not). It is the missing consumer: every round it reads the
// carrier through the PRODUCER's own reader, has the producer's own builder make the disposition
// record, and then takes a **disposition** — which is the one thing the producer structurally
// cannot do (`buildGoalOutcomeDispositionFact`'s contract says "The routine still does not
// ADJUDICATE"). The consumer's record is therefore ⛔ NOT a copy of the producer's record:
//   · the producer's vocabulary is `disposition` (`recorded` | six refusal kinds);
//   · the consumer's is `action` (`escalate-needs-human` | `carry-on` | `concluded` |
//     `goal-not-active` | `not-evaluated`) plus an `escalation` object naming WHO must act;
//   · `escalate-needs-human` is decided from a fact the carrier cannot carry: the STORE's own
//     status for the named goal THIS ROUND (a negative verdict about a goal the store no longer
//     has `active` is not an escalation — that goal is already closed/parked).
// ⇒ "the same bytes were copied twice" is distinguishable from "a goal-level disposition was
//   taken" by a field the producer can never emit (`escalation`), not by a comment.
//
// THREE-VALUED, never a boolean (hard rules 3/3b). A refused carrier read must NOT read as
// `carry-on`: "nobody disposed of a conclusion" and "there was no conclusion to dispose of" are
// different operational facts, and the second one is not evidence that anything is fine. So every
// refusal keeps the producer's own named cause verbatim and lands `action:"not-evaluated"`.
//
// ⛔ NO status flip, and that is deliberate. Writing the goal to `needs-human` here would park the
// goal (it leaves `active`, so pass 1 stops gating every AC under it) off a verdict this carrier
// RECOMPUTES every window — one bad window would halt the goal's whole criterion set and the next
// good window could not raise it back (the only sanctioned reverse flip is the carrier-retreat path).
// The escalation is therefore a RECORD carrying `target:"human"` + the exact things a human needs
// to rule (goal · verdict · window · outstanding ACs · breached arms), ⛔ not a silent state
// change. It re-records every round the verdict stays negative, so the carrier itself shows how
// long it has been standing.

/** The phase name this read is timed under (`GOAL_PHASE_NAMES` 的单一真相源在本节下方登记)。 */
export const GOAL_OUTCOME_CONSUMER_PHASE = "goalOutcome";

/** 消费者**自己的**动作词表（⛔ 与生产者的 `disposition` 词表不同形，见本节头注释）。 */
export const GOAL_OUTCOME_DISPOSITION_ACTIONS = [
  "escalate-needs-human",
  "carry-on",
  "concluded",
  "goal-not-active",
  "not-evaluated",
] as const;
export type GoalOutcomeDispositionAction = (typeof GOAL_OUTCOME_DISPOSITION_ACTIONS)[number];

/** 升级对象：**人**要做什么、为什么、对应哪一窗结论。`null` ⇔ 本轮不需要升级。 */
export interface GoalOutcomeEscalation {
  /** 固定 `human`：这条结论改变不了自己的真值，下一个动作只能是人给的裁定（重新定义目标/退役/判测量无效）。 */
  target: "human";
  /** 与生命周期词表同名的动作（GOAL 侧 `needs-human` 就是这个意思）。 */
  kind: "needs-human";
  reason: string;
  /** 被处置的那一窗结论的结束时刻（载体原样），使升级可定位到读数。 */
  carrierWindowEnd: string | null;
}

/** 一轮的目标级处置读数。⛔ 恒非 null（每轮都写）：`not-evaluated` 是一个**测量过的拒绝**，
 *  与「查过且无需动作」按 `action` 区分，⛔ 不共形。 */
export interface GoalOutcomeDispositionReading {
  /** 消费者的动作（词表见 `GOAL_OUTCOME_DISPOSITION_ACTIONS`）。 */
  action: GoalOutcomeDispositionAction;
  /** true ⇔ 载体确实带着一条**已记录**的目标级结论（生产者 `disposition:"recorded"`）。 */
  evaluated: boolean;
  /** 拒因：生产者六种拒态之一（`no-carrier` / `carrier-unreadable` / `foreign-schema` /
   *  `no-goal-outcome` / `not-evaluated` / `unreadable-verdict`），或消费者的 `unknown-verdict`
   *  ——⛔ 绝不折成一个布尔。`null` ⇔ `evaluated:true`。 */
  cause: string | null;
  goal: string | null;
  /** 本轮 store 里该 goal 的 status（`null` = 没有这条记录 / 读不出 status）——升级只对**仍 active**
   *  的目标成立，这个字段就是那条判定的可核半边。 */
  goalStatus: string | null;
  verdict: string | null;
  escalation: GoalOutcomeEscalation | null;
  /** 结论的三个旁证，原样带出（`null` = 载体没发布该列表；`[]` = 发布了一个**测量过**的空表）。 */
  notMet: string[] | null;
  guardrailViolations: string[] | null;
  contradictedAchieved: string[] | null;
  carrierWindowEnd: string | null;
  carrierPath: string;
  /** 生产者那条记录自己的 reason（原样），使消费者记录可回溯到它处置的那条读数。 */
  producerReason: string | null;
}

/** 从**生产者已经建好的**处置记录导出消费者的动作。纯函数（⛔ 不读盘、⛔ 不重算 verdict）。
 *
 *  `goalStatus` = 本轮 `goal list` 里那个 goal 的 status（`null` = 没有这条记录）。
 *  ⛔ verdict 不从 `fact.state` 或 reason 文本里嗅（硬规则 2）：它取自 `value.verdict`，那个字段由
 *  生产者按自己闭集词表填，未记录时恒 null。 */
export function consumeGoalOutcomeDisposition(
  fact: Fact<GoalOutcomeDispositionValue>,
  goalStatus: string | null,
): GoalOutcomeDispositionReading {
  const v = fact.value;
  const base = {
    evaluated: false,
    goal: v.goal,
    goalStatus,
    verdict: v.verdict,
    escalation: null,
    notMet: v.notMet,
    guardrailViolations: v.guardrailViolations,
    contradictedAchieved: v.contradictedAchieved,
    carrierWindowEnd: v.carrierWindowEnd,
    carrierPath: v.carrierPath,
    producerReason: v.reason,
  };
  // ① 生产者拒绝了一条结论 ⇒ 消费者也拒绝处置它，并**原样保留**拒因。⛔ 不是 `carry-on`：
  //    「没人处置」不得长得像「没东西要处置」（硬规则 3b）。
  if (v.disposition !== "recorded") {
    return { ...base, action: "not-evaluated", cause: v.disposition };
  }
  // ② 记录态：verdict 来自生产者的闭集词表。闭集外的取值 ⇒ 自己的拒因，⛔ 猜成任何一个已知态。
  const verdict = v.verdict;
  if (verdict === "achieved") return { ...base, evaluated: true, cause: null, action: "concluded" };
  if (verdict === "continue") return { ...base, evaluated: true, cause: null, action: "carry-on" };
  if (verdict !== "not-achieved") {
    return { ...base, action: "not-evaluated", cause: "unknown-verdict" };
  }
  // ③ 负结论。只有**store 里仍 active** 的目标才需要人裁定：已退役/已达成/分诊停放的目标，
  //    人已经处置过它了，再升级一次是假陈述。
  if (goalStatus !== "active") {
    return { ...base, evaluated: true, cause: null, action: "goal-not-active" };
  }
  const counts: string[] = [];
  if (v.notMet !== null) counts.push(`${v.notMet.length} AC(s) still active`);
  if (v.guardrailViolations !== null) counts.push(`${v.guardrailViolations.length} guardrail arm(s) breached`);
  if (v.contradictedAchieved !== null && v.contradictedAchieved.length > 0) {
    counts.push(`${v.contradictedAchieved.length} achieved AC(s) refuted`);
  }
  const windowEnd = v.carrierWindowEnd ?? "unknown";
  return {
    ...base,
    evaluated: true,
    cause: null,
    action: "escalate-needs-human",
    escalation: {
      target: "human",
      kind: "needs-human",
      reason:
        `goal-level verdict "${verdict}" for ${v.goal ?? "an unnamed goal"} (carrier window ending ${windowEnd})` +
        (counts.length > 0 ? ` — ${counts.join(", ")}` : "") +
        ": re-measuring the same carrier cannot turn a negative conclusion positive, so the next step belongs to a human" +
        " — re-scope the goal, retire it, or rule the measurement invalid",
      carrierWindowEnd: v.carrierWindowEnd,
    },
  };
}

/** 本轮读一次载体并处置它。⛔ 一个读取器、一个建器、一个判器（全在上面/生产者侧），本函数只做接线。 */
export function readGoalOutcomeDisposition(
  root: string,
  records: Array<Record<string, unknown>>,
): GoalOutcomeDispositionReading {
  const fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  const goalId = fact.value.goal;
  const goalRecord = goalId === null ? undefined : records.find((r) => String(r.id ?? "") === goalId);
  // status 缺失 ⇒ `null`（⛔ 不当成 "active"：读不出状态的目标不配得到一条升级，同 `hasNeedsHumanTask`）。
  const goalStatus =
    goalRecord === undefined ? null : typeof goalRecord.status === "string" && goalRecord.status.trim() !== "" ? goalRecord.status.trim() : null;
  return consumeGoalOutcomeDisposition(fact, goalStatus);
}

/** 一轮的读数。 */
export interface GoalRoundReadings {
  goalCount: number;
  criterionCount: number;
  /** 本轮的**停机协作读数**（gap-meta-routinestopcooperation）——null = 本轮没有收到停机要求
   *  （⛔ 与「收到了但一条都没截断」同形的问题在这里被排除：收到就一定有对象，`deferred` 可能为空）。
   *
   *  WHY 要有它：轮内停机让这一轮提前在**阶段边界**收尾，而提前收尾的一轮**不得**与跑满的一轮在
   *  记录上同形（硬规则 3b）。⛔ 但它也**不是**一条「半轮」事实：那种形态（`not-evaluated` +
   *  `STOPPED_MID_ROUND`）表示**调用方放弃了等待、例程自己的读数全丢**，与这里「例程自己按契约在
   *  边界收尾并交出本轮的读数」是两件事 —— 后者仍是一条**完成的轮**（它的 fact 带着本轮真跑过的
   *  那些阶段），故记录级的 `stopped_mid_round` 仍为 false，而截断面由本字段逐项点名。 */
  stop: {
    /** 观测到停机要求的时刻（ISO）。 */
    at: string;
    /** 观测到的那个阶段边界（`GoalPhaseTiming.name` 词表里的取值）。 */
    phase: string;
    /** 因此**没有跑**的后续阶段（`GoalPhaseTiming.name` 词表里的取值，按轮内顺序）。 */
    deferred: string[];
    /** 被截断的判据条数：已枚举到、但本轮没有 gate 的 AC 数（⛔ 0 = 恰好停在最后一条之后）。 */
    criteriaDeferred: number;
  } | null;
  /** 本轮各阶段的**实测工时**（tasks/gap-goal-ring-round-never-completes-under-flat-watchdog 步 1）。
   *
   *  WHY：轮总时长是**被测对象自己产生的量**（硬规则 4b）——用它去归因它自己，得到的是「轮很慢」，
   *  不是「哪一段慢」。有了逐段 durationMs，「哪一段吃掉了 20 分钟」才是一条可读、可复跑的读数，
   *  而不是靠猜一个阶段。⛔ 单向观测：不改任何判定（spawn / flip / 关闭 / 分派都不读它）。
   *
   *  形状（⛔ 两个取值互不同形，硬规则 3b）：**数组** = 本轮跑完了、每项 `{name, durationMs}` 都是实测；
   *  `{evaluated:false, cause}` = 这一轮到不了计时点（list 读不到 / CLI 解析不出）——⛔ 绝不落成
   *  空数组冒充「零耗时」。 */
  phases: GoalPhasesReading;
  /** 判据 worktree（SPEC-goal-branch §5 B1，裁定⑩㉒）的本轮处置读数：branch:true 的每个 GOAL 一条。
   *  ⛔ 空数组 = 本轮没有 branch-mode goal（「查过且零条」），不是「没跑这条」——本 pass 无条件执行。
   *  state ∈ 枚举（created/refreshed/current/removed/no-branch/failed），⛔ 不折成布尔（硬规则 3）。 */
  criterionWorktrees: CriterionWorktreeReading[];
  /** 本轮的 goal 分支补建读数（gap-goal-branch-active-branch-mode-goal-without-branch-never-self-heals）：
   *  active ∧ branch:true 而 `goal/<id>` 缺失、且账本无 landed 并入结果的 goal，每条一条；`action` =
   *  `ensureGoalBranch` 的分类（created/reused/blocked/unreadable，⛔ 不折成布尔）。
   *  ⛔ 空数组 = 本轮无补建（「查过且零条」），不是「没跑这条」——本 pass 无条件执行（硬规则 3b）。 */
  goalBranchBackfills: GoalBranchBackfillReading[];
  /** ⑤c 目标级结论的**处置**（tasks/gap-meta-goaloutcomedispositionconsumer）：本轮读一次那纸载体，
   *  把生产者记录下的目标级 verdict 变成**消费者自己的**动作（`escalate-needs-human` / `carry-on` /
   *  `concluded` / `goal-not-active` / `not-evaluated`），并保留升级所需的全部原样读数。
   *  ⛔ 恒非 null（每轮都写）：读不到载体是一条 `not-evaluated` + 具名拒因，⛔ 不与「查过且无需动作」
   *  同形（硬规则 3b）——后者是 `carry-on`/`concluded`/`goal-not-active`。
   *  ⛔ 不改任何 spawn / flip / 关闭 / 分诊判定（单向只读；本字段是它的**唯一**产出）。 */
  goalOutcomeDisposition: GoalOutcomeDispositionReading;
  criteria: Array<{ id: string; goal: string; status: string; verdict: "pass" | "fail" | "not-evaluated"; reason: string }>;
  /** AC-967（GOAL-918）——本轮每条【判据 pass】的 AC 的载体背书态（`acCarrierGate` 的四态）。
   *  `not-done` 带 `tasks`（`{id,status}` 列表），使「被闸挡住」/「零关联任务」/「tasks 读不到」三者在
   *  `.quay/goal-round.jsonl` 上互相可区分（⛔ 布尔折叠，硬规则 3b）。空数组 = 本轮没有 pass 的 AC
   *  （「查过且零条」），不是「没跑这条」——pass 1 无条件执行。 */
  acCarriers: Array<{ id: string; goal: string; state: AcCarrierState; tasks: Array<{ id: string; status: string | null }> }>;
  /** SPEC-goal-branch §4.7 (裁定⑭⑮) — branch-mode goals whose ACs are split by phase.
   *  `excluded`: this round's post-merge ACs NOT evaluated before the merge (their `criteria` entry is
   *  `not-evaluated` / `pre-merge-phase`, and they are absent from `gaps`). `maybePostMerge`: a
   *  pre-merge AC that declared carrier-absence (exit 3 ⇒ cause `declared`) on the goal-branch tree —
   *  a HINT that it may actually belong to `post-merge`. ⛔ A hint only: it never reclassifies the AC
   *  (that is the author's declaration), it just makes the misclassification visible.  Both are empty
   *  arrays when there are no branch-mode goals — "no split" is not the same shape as "not run". */
  phaseSplit: { excluded: string[]; maybePostMerge: string[] };
  /** 本轮 driver 做的全部状态翻写：I2 达成翻转（to=achieved）+ ⑧ 分诊 activate 执行（to=active）。
   *  ⛔ 分诊不翻其余三态（re-anchor / needs-human / hold 只落痕，AC-219）。 */
  flips: Array<{ id: string; to: string; ok: boolean; reason: string }>;
  /** 关闭前置读数（gap-goal-closure-freezes-failing-ac-outside-reverify-scope；branch 半边
   *  gap-goal-branch-goal-flips-achieved-before-its-branch-merges +
   *  gap-goal-branch-absent-branch-does-not-block-goal-achieved）：每条 active GOAL 一条
   *  `{goal, verdict, acs, cause}`（blocked-unmerged-branch 时多一个 `branchTip`）。verdict ∈ 五态
   *  clear / blocked-failing-ac / not-evaluated / blocked-unmerged-branch / blocked-branch-absent
   *  （⛔ 互不同形：blocked-failing-ac 带被点名 AC 清单、not-evaluated 带台账成因、
   *  blocked-unmerged-branch 带分支 tip、blocked-branch-absent 由 `goal` 字段点名该 goal（它没有 tip
   *  可带——分支不在）、clear 三者皆空）。
   *  空数组 = 本轮无 active GOAL——「查过且零条」与「未跑该判定」按字段存在性区分（硬规则 3b）。
   *  ⚠️ `branchTip` 是【可选键】：非 blocked-unmerged-branch 的条目与本次改动前的形状逐字相同
   *  （既有消费方按四键 deepEqual 的判据不受影响）。 */
  closeBlocks: Array<{ goal: string; verdict: GoalCloseBlockVerdict; acs: string[]; cause: GoalCloseBlockCause | null; branchTip?: string }>;
  /** I3 三桶 + I4 分歧；null = check --staleness 读不到（⛔ 与「零 stale」不同形，硬规则 3b）。
   *  scopeSize = 枚举出的 active goal 数（作用域规模）；evaluated = scopeSize > 0。0 active goal ⇒
   *  evaluated:false、scopeSize:0——空作用域与「查过且全过」按字段区分（⛔ 同形，硬规则 3b）。 */
  staleness: { fresh: string[]; stale: string[]; notEvaluated: string[]; divergent: string[]; scopeSize: number; evaluated: boolean } | null;
  /** I5 achieved-but-failing，由**两条独立子进程**合成（`composeAchievedFailingReading`）：
   *  纯读枚举（`--reverify-scope`，`inScope`/`scopeSize` 的正本）＋ 判据执行（`--achieved-failing`，
   *  判决三桶）。
   *  · `scopeSize` = 枚举出的作用域规模（active goal 下 achieved AC 或 long-term achieved AC，criterion 非空）；
   *  · `inScope` = 该作用域 AC id 枚举（AC-216：含其 GOAL 已 achieved 的 long-term AC）；
   *  · `evaluated` = 判据执行真跑完且 scopeSize > 0。空作用域与「查过且全过」按字段区分（硬规则 3b）；
   *  · `cause` = **判据执行**没读成的独立成因（超时/起不来/读不懂），`scopeCause` = **纯读枚举**的对应成因。
   *  ⇒ 判据执行被杀时 `inScope` 仍非空、`cause` 非 null：⛔ 不与「本轮停机没跑」（整字段 null）同形，
   *    也 ⛔ 不与「查过且零违反」同形（tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap）。 */
  achievedFailing: {
    achievedButFailing: string[];
    achievedNotEvaluated: Array<{ id: string; cause: string; reason: string }>;
    evaluated: boolean;
    scopeSize: number;
    inScope: string[];
    cause: AchievedFailingCause | null;
    scopeCause: AchievedFailingCause | null;
  } | null;
  /** 冻结population（achieved ∧ 已离开复验域 ∧ criterion 非空）的「此刻为假」读数（③ 的输入面）。
   *  judgment 三态，⛔ 不是布尔（硬规则 3b）：clean（查过且无此刻为假的）/ violated（查过且有，枚举
   *  在 failing 里）/ not-evaluated（查不成，成因在 cause）。⛔ 恒非 null —— 「没跑这条读数」不得与
   *  「查过且全好」同形：读不到时它自己落 not-evaluated。 */
  frozenFailing: FrozenFailingReading;
  /** ③b 立案前【直接量复核】的读数（gap-frozen-violated-files-on-stale-verdict）——对
   *  `frozenFailing.failing` 命中的每条 AC 真跑一次 criterion 的逐条三态落痕。⛔ 恒非 null
   *  （没跑时它是 `ran:false` 的显式读数，⛔ 不与「复核了且全过」同形，硬规则 3b）。 */
  frozenRecheck: PrefilingRecheckReading;
  /** ②b 立案前【直接量复核】的读数（gap-standing-violated-false-spawn-no-prefiling-recheck）——对
   *  `achievedFailing.achievedButFailing` 命中的每条**常设域内** AC 再跑一次 criterion 的逐条三态
   *  落痕，含 `{ac, outcome, cause, verdict, durationMs, hostFreeBytes, load1}`：前四项回答
   *  「复核的结论」，后三项回答「复核跑在什么环境下」——**环境类误读与真回归正是靠后者事后可分**
   *  （2026-09-16 ENOSPC 那次要区分二者只能跨进程取证）。⛔ 恒非 null（同 `frozenRecheck`）。
   *  ⛔ 与 `frozenRecheck` 是**两个互斥 population** 的两条读数（域内 / 域外），⛔ 不合并。 */
  standingRecheck: PrefilingRecheckReading;
  /** ⑤ 缺口读数（G7 + G9 stalled）：每条 active AC 的四态；taskFacts==null ⇒ 逐条 not-evaluated。 */
  gaps: Array<GoalGap>;
  /** ⑤b 下一步投影（tasks/gap-goal-next-projection, AC-935）：**每个 active GOAL 恰好一行**
   *  `{goal, ac, gapState, rank, owner, action, evidenceRefs}`，按 `GOAL_NEXT_PRIORITY` 排序。
   *  由 `goalNextProjection(records, gaps, taskFacts)` **纯派生**——⛔ 不改任何 spawn / flip 判定。
   *  ⚠️ 它回答的是「下一步归谁做什么」，不是第二套缺口读数：`gapState` 逐字取自 `gaps`，`rank` 只在
   *  AC 关联任务停在 `needs-human` 时把它提到最前（`owner: human` / `ask-human`）。 */
  next: Array<GoalNextRow>;
  /** ⑥ G9 语义环：本轮实际 spawn 的 gap-filing agent 数（过 halt/资源门/上限后；0 = 未 spawn）。 */
  spawned: number;
  /** ⑥ G9 语义环：本轮 spawn 是否调用了 LLM（派生自真实 argv，⛔ 不硬编码）。 */
  llm_invoked: boolean;
  /** ⑥ G9 语义环：逐条 spawn **发起**读数（ac · goal · state · pid · error · logPath，⛔ 零诊断信息）。
   *  ⛔ 不含退出码/stdout：本轮不等 agent 退出（spawnGapWorker 改成 detached 只起不等），完整输出与
   *  退出 footer 在同条 `logPath` 指向的文件里。 */
  gap_spawns: Array<GapSpawnOutcome>;
  /** ⑦ draft AC 分诊（GOAL-010 范围② / AC-210）：active GOAL 名下每条 draft AC 恰好一条
   *  {ac, decision, reason}（decision ∈ 四态；ac 唯一）。无 draft AC ⇒ 空数组——字段仍在，
   *  「查过且零条」与「未跑分诊」按字段存在性区分（硬规则 3b）。 */
  triage: Array<TriageEntry>;
  /** ⑧b 激活阻塞读数（gap-meta-writegoalstatus）：本轮 ⑧ 执行 `activate` 时被 goals 能力闸拒绝的
   *  每一条 draft AC 一条 `{ac, goal, cause, storeCode, missingCarriers, rules, carrierReading, reason}`。
   *  ⛔ 这是「被拒的激活」的**唯一具名读数**——`flips` 的 `ok:false` 与它重复但在读法上不够：
   *  flip 的 reason 被截断、且没有消费者能枚举「缺哪个载体」。
   *  ⛔ 空数组 = 本轮 ⑧ 执行过且零条被拒（「查过且零条」），不是「没跑这条」——⑧ 无条件执行；
   *  整轮失败路径（list 读不到 / CLI 解析不出）根本不构造 `value`，本字段不出现（硬规则 3b）。 */
  activationBlocked: Array<ActivationBlockedReading>;
  /** ⑩ 不可达的 draft：draft GOAL 及其名下 draft AC。⛔ 本字段存在的理由：`goalCount` 只数 active
   *  goal，`triage` 只收 active GOAL 名下的 draft AC——于是一个 draft GOAL 连同它吞掉的 N 条 AC
   *  **在任何既有 field 里都不存在**（「被静默吞掉」与「不存在」同形，硬规则 3b）。 */
  unreachableDrafts: UnreachableDraftsReading;
  /** ⑥b 充分性卡死信号（AC1~AC3）：本轮 insufficient 实例数 / 计时中 / 已 file 过 / 新 file 数 /
   *  被 halt·资源门·上限挡下数 / 逐条 spawn 诊断。⛔ 每轮都产出（`insufficient: 0` 是一个**测量**，
   *  不是「没跑这条」——本 pass 无条件执行，硬规则 3b）。 */
  sufficiency_stall: SufficiencyStallPassResult;
  /** ⑨ CI run 载体采集（tasks/gap-develop-ci-first-decisive-green）：本轮是否真采集了、以及
   *  **可区分**的成因（status ∈ ok / throttled / gh-unavailable / error / disabled）。
   *  ⛔ 恒非 null：没跑这条读数时它是显式的 `disabled`，⛔ 不与「采集了零条」同形（硬规则 3b）。
   *  它是 AC-265 判据**本地载体**的活性证明，也是该判据「采集停了」与「CI 真红」的分界。 */
  ciRuns: CiRunsRoundReading;
  /** 立案台账（`.quay/goal-filing.jsonl`）本轮核对读数（gap-goal-driver-filing-ledger）：
   *  本轮写终态的条数 + 逐条 `{state, reason, taskId}` + 仍 open 的行数。
   *  ⛔ 恒非 null（**每轮都核对**）：`evaluated:false` + `cause` = 没核对成（tasks/ 读不到），
   *  ⛔ 不与「核对过且零条 open」同形（硬规则 3b）。下游节流任务（gap-goal-driver-filing-throttle）
   *  消费的就是这个字段。 */
  filing: GoalFilingReading;
  /** 立案台账本轮写下的 `spawned` 行（**意图**，⛔ 不是立案结论）：`{ledger, appended, rows, errors}`。
   *  ⛔ 与 `filing`（结论）分开：把两者折成一个字段会让「本轮 spawn 了」与「上一轮 spawn 立没立案」
   *  共用同一个形状（硬规则 3b）。 */
  filing_spawned: GapSpawnPassResult["filing"];
  /** 立案节流（gap-goal-driver-filing-throttle）本轮选取读数：`{evaluated, cause, candidates, eligible,
   *  throttled[]}`，每条被节流的候选带 `{ac, goal, reason, nextEligibleAt, lastFiledAt, filingsInWindow}`。
   *  ⛔ 恒非 null 且**每轮都写**：`throttled: []` = 查过且本轮零条被节流（一个测量），
   *  `evaluated:false + cause` = 没判成（台账读不动）——两者不同形（硬规则 3b）。
   *  ⛔ 它是把「本轮为什么没立案」从五种成因（halt / 资源门 / 冷却 / 日上限 / 全局名额）里区分出来的
   *  那一半：只报 `spawned: 0` 时五者同形。 */
  filing_throttled: GoalFilingThrottleReading;
  /** 立案死局本轮读数（`gap-meta-reconcilegoalfiling`）：`{evaluated, cause, deadEnds[], unattributed}`。
   *  每条带 `{ac, goal, gapState, blockedBy, attempts, lastAt, rung, action}`。
   *  ⛔ 恒非 null 且**每轮都写**：`deadEnds: []` = 查过且本轮零条死局（一个测量），
   *  `evaluated:false + cause` = 没读成（台账读不动）——两者不同形（硬规则 3b）。
   *  ⛔ 它回答的是 `filing_throttled` 回答不了的问题：「这条 AC 的立案**连续两次**因去重空手，是不是该
   *  交人了」——只报 `dead-end=1` 时读者知道被挡，这条读数告诉他谁挡的、试了几次、下一步归谁。 */
  filing_deadends: GoalFilingDeadEndsReading;
  /** 请求队列（`.quay/goal-requests.jsonl`）本轮消费读数（tasks/gap-goal-request-queue，AC-936）：
   *  本轮落定的逐条 `{state, verdict, detail}` + 仍 open 的行数 + 被幂等跳过的 requestId。
   *  ⛔ 恒非 null（**每轮都消费**）：`evaluated:false` + `cause` = 台账读不动，
   *  ⛔ 不与「查过且零条待办」同形（硬规则 3b）。 */
  requests: GoalRequestPassReading;
}

/** ⑩ 不可达的 draft：draft GOAL 及其名下的 draft AC（gap-goal-driver-draft-ac-invisible-yet-blocking
 *  的读数半边）。
 *
 *  分诊（⑦）的对象集是【active GOAL 名下】的 draft AC，且 ⑧ 只消费 `activate` 一态；
 *  **没有任何路径激活一个 draft GOAL 本身**。⇒ draft GOAL 的子 AC 落在分诊集合之外：它们不进
 *  `gaps`（`computeGoalGaps` 只数 active AC）、不进 `triage`（父 GOAL 非 active）、也不进
 *  `closeBlocks`（关闭判定只见 active GOAL）。⇒ `spawned: 0` 与「真的全达成」同形，
 *  而实际可能是「若干条判据被一个 draft GOAL 静默吞着」。
 *  ⛔ 纯读数：不改任何 spawn / flip / 分诊判定；只为让该形态在轮记录里可读。 */
export interface UnreachableDraftsReading {
  /** draft GOAL 的 id（kind=goal ∧ status=draft）。 */
  goals: string[];
  /** 父 GOAL ∈ `goals` 的 draft AC 的 id（kind=criterion ∧ status=draft ∧ goal 指向 draft GOAL）。 */
  acs: string[];
  /** 恒 true —— 本字段只在 records 读取成功后构造。⛔ `{goals:[],acs:[]}` 是「查过且无不可达
   *  draft」，与「records 读不到」不同形：后者整轮走 list-failed 分支，`value` 根本不构造、
   *  本字段不出现（硬规则 3b）。 */
  evaluated: boolean;
}

export interface GoalRoundOptions {
  /** quay CLI 的代码根（缺省 = `resolveQuayCodeRoot()`——从【本 kernel 自身安装位置】反推，⛔ 不是
   *  dataRoot/workspaceRoot：第三方项目 root 下没有 quay 自己的代码树，按 root 拼会得到
   *  `Cannot find module '<project>/…goal-store.ts'`）。它现在的唯一用途是定位
   *  **quay CLI 入口**（`goalStoreArgv` → `resolveCliInvocation`），因为 goal 读写已改经
   *  `quay goal …` 动词（gap-ac262-…）。测试缝可显式传，使 goals/ 与代码根分离；传一个不存在
   *  的根 ⇒ 解析不出 ⇒ 逐条读数落 not-evaluated/unreadable（负控制钉的就是这条契约）。
   *  缺省解析不出（`resolveQuayCodeRoot()` 返回 null）⇒ 回退到本 kernel 自己 plugin root 下的
   *  vendored bundle（出厂布局）。 */
  scriptRoot?: string;
  /** 覆盖 resource-gate 命令（测试缝；缺省 = 与 worker/promotion 同一 resourceGateCheck 缺省）。 */
  resourceGateArgv?: string[] | null;
  /** 覆盖 gap-filing agent 命令【前缀】（测试缝；prompt 仍作末参数追加，同 promotion --fix-worker-cmd）。 */
  gapWorkerCmd?: string | null;
  /** 覆盖 ready-pool-check 命令（测试缝；stalled 第四态的结构量来源）。 */
  readyPoolCmd?: string[] | null;
  /** 配置声明的 LLM 命令集（缺省 LLM_COMMAND_SET_DEFAULT；AC140-4 判定读此集合）。 */
  llmCommands?: readonly string[];
  /** 覆盖每轮 spawn 上限（缺省 = drivers.yml goal.spawn_cap；CLI --spawn-cap）。 */
  spawnCap?: number;
  /** 覆盖 gap-filing agent spawn 超时（缺省 = drivers.yml goal.gap_worker_timeout_ms；CLI --gap-worker-timeout-ms）。 */
  gapWorkerTimeoutMs?: number;
  /** 覆盖充分性语义判定命令前缀（测试缝；prompt 仍作末参数追加，同 readyPoolCmd 的数组形态）。
   *  null/undefined ⇒ launchArgv("fix-worker") 真 LLM；空数组 ⇒ not-evaluated（不可用）。 */
  sufficiencyCmd?: string[] | null;
  /** 覆盖充分性语义判定 spawn 超时（缺省 = SUFFICIENCY_TIMEOUT_MS；负控制 b 的「超时」注入小值）。
   *  ⚠️ 它同时是 ⑥b stall 窗口推导式的一项（judgeWallclockMs）——换它就是换判官墙钟，窗口跟着走。 */
  sufficiencyTimeoutMs?: number;
  /** ⑥b 覆盖充分性卡死信号的 stall 窗口（毫秒）（测试缝 / CLI --sufficiency-stall-window-ms；缺省 =
   *  sufficiencyStallWindowMs 的【推导式】，⛔ 不是一个字面量）。 */
  sufficiencyStallWindowMs?: number;
  /** ⑥b 覆盖信号 agent 命令前缀（测试缝；prompt 仍作末参数追加）。null/undefined ⇒ launchArgv("fix-worker")。 */
  sufficiencyFollowupCmd?: string | null;
  /** ⑥b 覆盖信号 agent spawn 超时（缺省 = 同 gap-filing 的 drivers.yml goal.gap_worker_timeout_ms）。 */
  sufficiencyFollowupTimeoutMs?: number;
  /** 本轮生效的轮间隔（毫秒）。⛔ 只用于 ⑥b stall 窗口的**推导式**（`judgeWallclockMs + roundIntervalMs`）：
   *  main() 把生效值传进来 ⇒ `--interval` 覆盖也一并跟着走；不传则回落 loadDriverConfig(root).goal.intervalMs。 */
  roundIntervalMs?: number;
  /** 被驱动系统（目标项目）所在主机；缺省读 drivers.yml `kinds.goal.target_host`（空 = 目标在本机）。 */
  targetHost?: string | null;
  /** 被驱动系统（目标项目）根路径；缺省读 drivers.yml `kinds.goal.target_root`。 */
  targetRoot?: string | null;
  /** 业务目标层判定命令前缀（测试缝；prompt 仍作末参数追加）。null/undefined ⇒ launchArgv("fix-worker")
   *  真 LLM；空数组 ⇒ not-evaluated（不可用）。 */
  objectiveCmd?: string[] | null;
  /** 覆盖业务目标层 spawn 超时（缺省 = SUFFICIENCY_TIMEOUT_MS）。 */
  objectiveTimeoutMs?: number;
  /** 业务目标层证据载体清单覆盖（缺省 OBJECTIVE_EVIDENCE_CARRIERS）。 */
  objectiveEvidenceCarriers?: readonly string[];
  /** 健康度探针的 argv **前缀**覆盖（测试缝；后接 `<root> <carrier...>`）。⛔ 换的是**传输层**，
   *  ⛔ 不是答案——读数仍由探针脚本从真实文件系统 / 进程表读出（硬规则 4 推论三）。 */
  healthProbePrefix?: string[] | null;
  /** `fan-in-failing` 信号的 fan-in 窗口（秒）；缺省 HEALTH_WINDOW_SEC_DEFAULT（由任务实测的
   *  2 小时窗口导出）。⛔ 读的是**目标项目自己的** fan-in-step-trace.jsonl（人 2026-09-12 DIR-131
   *  补充裁定：外部被驱动系统读数 ≠ 本仓落地率读数）。 */
  healthWindowSec?: number;
  /** ⑨ 每轮 CI run 载体采集的开关。缺省读 drivers.yml `kinds.goal.ci_runs_collect`（代码缺省 **false**）。
   *  ⛔ 代码缺省 false 而**生产真源 drivers.yml 里显式 true**：这条读数会 spawn gh + 走网络，
   *  测试里默认打开会让每个跑 runGoalRound 的用例都打真 API（慢且依赖网络）——「生产开、测试不意外开」
   *  由「配置真源显式置位」表达，⛔ 不是把默认写成 true 再让测试各自关它。 */
  ciRunsCollect?: boolean;
  /** ⑨ 覆盖采集节流间隔（毫秒）；缺省 drivers.yml `kinds.goal.ci_runs_collect_throttle_ms`
   *  → DEFAULT_COLLECT_THROTTLE_MS。0 ⇒ 每轮都采。 */
  ciRunsThrottleMs?: number;
  /** ⑨ 采集函数注入（测试缝）。缺省 = ci-runs-collect 的 collectForRound（真跑 gh）。 */
  ciRunsCollectFn?: (root: string, opts: { throttleMs?: number }) => CiRunsRoundReading;
  /** 本轮标识（立案台账 requestId 的稳定派生项；测试缝：同一输入 ⇒ 同一 requestId，可断言重放）。 */
  roundTag?: string;
  /** 立案台账路径覆盖（测试缝）。缺省 `<root>/.quay/goal-filing.jsonl`。 */
  filingLedgerPath?: string;
  /** 请求队列路径覆盖（测试缝）。缺省 `<root>/.quay/goal-requests.jsonl`。 */
  requestLedgerPath?: string;
  /** 轮载体路径覆盖（测试缝；tasks/gap-goal-next-unchanged-rounds-escalation）。
   *  它同时是 `goal-next` 投影的 history 输入：缺省 `<root>/.quay/goal-round.jsonl`——与
   *  `runResidentQualityGateLoop` 写轮记录的文件**同一份**（`--round-log` 覆盖时由 main 一并传进来，
   *  ⛔ 否则读的与写的会是两个文件、持久度恒为「第一轮」）。 */
  goalRoundCarrierPath?: string;
  /** 阶段计时的输出数组（测试缝 / `goalDriverRoutines` 用）。不传 ⇒ `runGoalRound` 自建一个。
   *  ⚠️ 传入的数组与 `fact.value.phases` 是**同一个数组**：调用方可以往里面再补一段
   *  （`goalDriverRoutines` 用它把 `targetHealth` 这段在 `runGoalRound` 之外的工时并进同一条读数，
   *  ⛔ 不让「例程总工时」少掉最后那一段）。 */
  phasesOut?: GoalPhaseTiming[];
  /** 常驻循环的**协作式取消信号**（`RoutineRunContext.signal`，见 `driver-runtime.ts` 的契约注释）。
   *
   *  gap-meta-routinestopcooperation：本环此前**从不接收**它 —— 于是停机只能由调用方在
   *  `stopGraceMs` 之后放弃整轮（一次自刷新就丢一轮，实测自 round 9 起没有一条完成的轮）。
   *  现在本函数在阶段边界观察它：观测到 ⇒ 在飞的那一段不再等（`stopAware`），后续阶段不再**发起**，
   *  本轮按已有的三态纪律落一条**完成的**轮（`value.stop` 点名截断面），而不是被放弃。
   *
   *  ⛔ 缺省 `undefined` ⇒ 行为与从前逐字相同（手动单发 / `--once` / 测试的单次调用都不传它）。 */
  signal?: AbortSignal;
  /** 时钟（测试缝）。 */
  now?: () => Date;
  /** `goal list` 的调用注入（测试缝）。缺省 = meta-driver 的 listGoalRecords。
   *  ⚠️ 接缝存在的理由：pass 1 必须 `noEvidence:true`、pass 2 必须带 evidence，这是**调用事实**，
   *  ⛔ 不是一句注释——注入后两次调用的 opts 可被逐字断言（AC「grep 可核」的可执行形态）。 */
  listGoalRecordsFn?: (
    scriptRoot: string | null,
    dataRoot: string,
    opts: { noEvidence?: boolean },
  ) => Promise<Array<Record<string, unknown>>>;
}

export interface GoalRoundResult {
  fact: Fact<Record<string, unknown>>;
  /** 每条 active GOAL 的充分性判定（独立 Fact，name="goal-sufficiency"，value.sufficiency={goal, verdict}
   *  ＋ not-evaluated 时另有 cause ∈ 三成因 samples-disagree/judge-unavailable/judge-unparseable；
   *  verdict ∈ 三态 covered/insufficient/not-evaluated）。AC-212 判据 grep 的正是 facts[].value.sufficiency。
   *  零 active GOAL ⇒ 空数组——字段仍在，「查过且零条」与「未跑判定」按字段存在性区分（硬规则 3b）。 */
  sufficiencyFacts: Array<Fact<Record<string, unknown>>>;
  /** 每条 active GOAL 的**业务目标层**判定（独立 Fact，name="goal-objective"，value.objective=
   *  {goal, verdict, cause?, assertion?, profile}；verdict ∈ substantiated/unsubstantiated/not-evaluated）。
   *  ⛔ 与 sufficiencyFacts 是**两条并列的 fact、两个不同的命题**——合并会让「退出条件 ⊆ AC」的绿
   *  遮住「退出条件 ⊭ 业务目标」的红（本任务立案的正是这个形态）。 */
  objectiveFacts: Array<Fact<Record<string, unknown>>>;
  /** 本轮缺口读数的**可见性 fact**（name="goal-gaps"，恰好 0 或 1 条），`value.gaps` = 非安静态
   *  （⛔ 不是 `in-progress`/`standing-ok`）的 `{goal, ac, state, taskCount}` 视图。⛔ 纯观测性新增：
   *  它由 `gaps` 单向派生，⛔ 不进 `runGapSpawnPass`、⛔ 不进 `goalFlipDecision` ⇒ 不改变任何判定。
   *  零条时**不是空数组**——`value.evaluated:false` + `cause` 与「查过且零条」分开（硬规则 3b）。
   *  （gap-goal-driver-computed-gaps-never-surfaced-as-a-round-fact） */
  gapFacts: Array<Fact<Record<string, unknown>>>;
  /** ⑤b 下一步投影的 fact（name="goal-next"，恰好 1 条）。`value.rows` = 每 active GOAL 一行；
   *  ⛔ 与 `goal-gaps` 同一条三态纪律：`evaluated:false` + `cause` 与「查过且零行」不同形（硬规则 3b）。
   *  Core CLI `quay goal next` 读的就是它——⛔ CLI 不得自己再算一遍（第二处实现即漂移，硬规则 5b）。 */
  nextFacts: Array<Fact<Record<string, unknown>>>;
}

/** 跑一轮 goal 机械环：枚举 active GOAL → 逐 AC 跑 criterion → 写 GateEvent（gate 自带；evidence
 *  是账本派生的，不回写文件）→ I2 flip → I3/I4（check --staleness）。返回一条 Fact（明细全在
 *  fact.value 里，统一信封 = computeRoundRecord）。 */
export async function runGoalRound(root: string, opts: GoalRoundOptions = {}): Promise<GoalRoundResult> {
  // scriptRoot = quay 自身代码所在地（经 kernel 安装位置反推），⛔ 不是 root（workspaceRoot）——
  // 两者在开发检出里恰好重合，在第三方项目里分离：按 root 拼会去 <project>/packages/quay/src/
  // 找 goal-store.ts 并报 `Cannot find module`（2026-09-13 /home/yale/work/quay-fleet 实测，
  // 四个 driver 进程 alive=1、载体在写，而 goal-ring state=failed）。
  const scriptRoot = opts.scriptRoot ?? resolveQuayCodeRoot();
  const dataRoot = root;

  // ── 阶段计时（tasks/gap-goal-ring-round-never-completes-under-flat-watchdog 步 1）──────────────
  // ⛔ 纯观测：`clock.add` 只累加毫秒，不改任何判定。四个**判据必须覆盖**的阶段先落成 0 起点，
  // 之后每次进入都累加——「这一轮确实测过它、本轮花了 0ms」与「没测到」因此不同形（硬规则 3b）。
  const clock = makeGoalPhaseClock(opts.phasesOut);
  for (const name of ["criteria", "sufficiency", "standingRecheck", "ciRuns"] as const) clock.add(name, 0);

  // ── 轮内协作式停机（gap-meta-routinestopcooperation）────────────────────────────────────────────
  // `signal` 只在**常驻循环**调用本函数时才有值（`goalDriverRoutines` 把 `RoutineRunContext.signal`
  // 传进来）。语义（与 `driver-runtime.ts` 的 `RoutineRunContext.signal` 契约同一份口径）：
  //   · 在**可中断边界**（阶段边界 / 逐 AC 的判据边界）观察它；
  //   · 观测到之后 ⛔ 不再**发起**任何新工作（判据 / 判官 / 写 / spawn），在飞的那一段不再等；
  //   · 本轮**照常落一条完成的轮**：跑过的阶段照写读数，没跑的按各字段自己的三态纪律记「没跑」，
  //     `value.stop` 点名截断面与被推迟的阶段。
  // ⛔ 为什么不是「半轮读数」：`STOPPED_MID_ROUND` 那条契约描述的是**调用方放弃等待、例程读数全丢**。
  //   这里的例程**没有**被放弃——它按契约自己收尾并交出了本轮全部已有读数，故记录级
  //   `stopped_mid_round` 保持 false（「被放弃的轮」与「跑完的轮」仍然不同形：前者由调用方写、只带
  //   一条 observed:false 的存根；后者由本函数写、带 criteria/gaps/next 等真读数）。
  const signal = opts.signal;
  const stopRequested = (): boolean => signal?.aborted === true;
  let stopReading: GoalRoundReadings["stop"] = null;
  /** 观测到停机：**第一次**观测点（阶段名 + 时刻）为权威，其余调用只**并入**被推迟的阶段与判据条数
   *  （⛔ 不覆盖：后来的边界不是「停在哪」的答案，只是同一个截断面的更多细节）。 */
  const noteStop = (phase: string, deferred: string[] = []): void => {
    if (stopReading === null) stopReading = { at: new Date().toISOString(), phase, deferred: [], criteriaDeferred: 0 };
    for (const d of deferred) if (!stopReading.deferred.includes(d)) stopReading.deferred.push(d);
  };

  if (!goalCliResolvable(scriptRoot)) {
    // fail-closed 且**可诊断**：报「quay CLI 解析不出」而不是让下游 spawn 一个不存在的路径
    // （后者会把「配置/安装布局不对」伪装成 `Cannot find module` 这种像代码缺陷的读数）。
    // ⚠️ gap-ac262-…：判据换了——不再是「有没有 packages/quay/src 源码树」（出厂布局结构上没有），
    //    而是「quay CLI 入口解析得出吗」（源检出 = bin/quay.ts；出厂 = <pluginRoot>/vendor/quay/dist/quay.js）。
    return {
      fact: {
        name: "goal-ring",
        // 阶段工时这一轮**到不了**计时点 ⇒ 独立取值（⛔ 不是空数组冒充「零耗时」）。
        value: { phase: "list", phases: { evaluated: false, cause: "quay-cli-unresolvable" } },
        state: "failed",
        reason: "quay CLI unresolvable (neither <codeRoot>/packages/quay/bin/quay.ts nor <pluginRoot>/vendor/quay/dist/quay.js)",
      },
      sufficiencyFacts: [],
      objectiveFacts: [],
      // ⛔ gaps 从未算出 ⇒ 独立取值（evaluated:false + cause），绝不落成「零缺口」（硬规则 3b）。
      gapFacts: [gapViewFact(null, "quay-cli-unresolvable")],
      // 投影从未算过 ⇒ 独立取值（evaluated:false + cause），⛔ 绝不落成「零下一步」（硬规则 3b）。
      nextFacts: [goalNextFact(null, "quay-cli-unresolvable")],
    };
  }

  // 本轮标识（立案台账的 requestId 稳定派生项；一次 runGoalRound 内恒同一串）。
  const roundTag = opts.roundTag ?? new Date().toISOString();
  // list 的两处调用点（pass 1 / pass 2）只差 `noEvidence`：pass 1 不消费 evidence（唯一消费者
  // `ledgerTailVerdict` 在 pass 2），而 evidence 由 206MB 的 `.quay/gate-events.jsonl` 派生（实测 14.4s
  // vs 1.4s）。测试缝可整体替换（`listGoalRecordsFn`），使「pass 1 要 no-evidence、pass 2 要 evidence」
  // 成为**可观测的调用事实**，而不是一句注释。
  const listRecords = opts.listGoalRecordsFn ?? ((sr: string | null, dr: string, o: { noEvidence?: boolean }) => listGoalRecords(sr, dr, o));

  let records: Array<Record<string, unknown>>;
  try {
    // pass 1：无台账投影（`--no-evidence`）。
    const t0 = Date.now();
    records = await listRecords(scriptRoot, dataRoot, { noEvidence: true });
    clock.add("storeList", Date.now() - t0);
  } catch (e) {
    return {
      fact: {
        name: "goal-ring",
        value: { phase: "list", phases: { evaluated: false, cause: "goal-list-unreadable" } },
        state: "failed",
        reason: `list failed: ${(e as Error).message}`,
      },
      sufficiencyFacts: [],
      objectiveFacts: [],
      gapFacts: [gapViewFact(null, "goal-list-unreadable")],
      nextFacts: [goalNextFact(null, "goal-list-unreadable")],
    };
  }

  // ⑤ 的输入（tasks/*.md 的 goal_ac）在这里就位，**先于 pass 1**：`reconcileGoalFiling` 要给上一轮留下的
  // `spawned` 行写终态，而 AC-934 这类「台账有没有 open 行」的判据就在 pass 1 里跑。若照旧在 pass 1 之后
  // 才读，每条 spawn 会让判据多红一整轮（真值正确、读法滞后）。tasks/ 不被 pass 1 修改（pass 1 只翻 goal
  // 记录），故把这个只读快照提前不改变任何语义。
  const taskFacts = await withPhase(clock, "taskFacts", () => readTaskFacts(dataRoot));
  // 立案台账核对（Plan 步骤 3/4）：对仍 open 的 spawned 行写 filed / not-filed 终态。⛔ 不重派——
  // 节流归 gap-goal-driver-filing-throttle；本处只把「立没立案、为何没立」写成可核的读数。
  const filing = await withPhase(clock, "filing", async () => reconcileGoalFiling(dataRoot, taskFacts, { ledgerPath: opts.filingLedgerPath, now: opts.now }));

  const isGoal = (r: Record<string, unknown>): boolean => String(r.id ?? "").startsWith("GOAL-");
  const isAc = (r: Record<string, unknown>): boolean => String(r.id ?? "").startsWith("AC-");
  const activeGoals = records.filter((r) => isGoal(r) && r.status === "active");
  // ⑩ 不可达的 draft（纯读数）：draft GOAL 名下的 draft AC。分诊对象集是「active GOAL 名下的 draft
  // AC」，故这些 AC 既不被分诊、也不被 computeGoalGaps 计数 ⇒ 不出现在任何既有 field 里。
  const draftGoalIds = records.filter((r) => isGoal(r) && r.status === "draft").map((r) => String(r.id));
  const draftGoalIdSet = new Set(draftGoalIds);
  const unreachableDrafts: UnreachableDraftsReading = {
    goals: draftGoalIds,
    acs: records
      .filter((r) => isAc(r) && r.status === "draft" && draftGoalIdSet.has(String(r.goal ?? "")))
      .map((r) => String(r.id)),
    evaluated: true,
  };
  const activeGoalIds = activeGoalIdsOf(records);
  // §5 B1 —— 判据 worktree 的建立 / 刷新 / 删除**先于任何判据求值**（§4.10「刷新与求值串行」）：
  // 下面 pass 1 的每条 criterion 都以 `goal/<id>` 的代码为 cwd（store 侧 resolveCriterionRoot 派生），
  // 树没就位就会跑在主检出上——正是本任务要消灭的那个死锁。⛔ 不计入本轮的失败态：它是处置读数。
  // §5 B1 的**前置补建**（gap-goal-branch-active-branch-mode-goal-without-branch-never-self-heals）：
  // active ∧ branch:true 而 `goal/<id>` 缺失（且账本无 landed 并入结果）⇒ 本轮先幂等补建，再走判据
  // worktree 的建/刷。顺序要紧：补建在 `syncGoalCriterionWorktrees` 【之前】，否则本函数会把该 goal 判成
  // 「分支已删」⇒ 判据回主检出、任务也静默落 develop（本任务要消灭的正是这一形态）。
  // ⛔ 只读 git 引用与 goal 侧账本事件；⛔ 不改任何 flip / 关闭判定。
  const goalBranchBackfills = backfillMissingGoalBranches(dataRoot, records);
  const criterionWorktrees = await withPhase(clock, "criterionWorktrees", () => syncGoalCriterionWorktrees(dataRoot, records));
  // SPEC-goal-branch §4.7 (裁定⑭⑮) — the pre-merge/post-merge split. `preMergePhaseAcIds` are the
  // post-merge ACs of branch-mode goals whose branch still exists ⇒ they are NOT evaluated this round
  // (and ⛔ do not enter the gap reading). `branchModeGoalIds` is the same "branch-mode ∧ branch
  // exists" predicate, kept so pass 1 can also raise the `maybe-post-merge` hint below. Branch
  // existence is read from git (⛔ never from a stored flag) — one probe per branch-mode GOAL.
  const branchModeGoalIds = new Set<string>();
  for (const r of records) {
    const gid = String(r.id ?? "");
    if (!gid.startsWith("GOAL-") || r.branch !== true) continue;
    if (goalBranchRefExists(dataRoot, gid)) branchModeGoalIds.add(gid);
  }
  const preMergePhaseAcIds = preMergePhaseExcludedAcIds(records, (gid) => branchModeGoalIds.has(gid));
  const phaseSplit: GoalRoundReadings["phaseSplit"] = { excluded: [...preMergePhaseAcIds], maybePostMerge: [] };
  const criteria: GoalRoundReadings["criteria"] = [];
  const acCarriers: GoalRoundReadings["acCarriers"] = [];
  const flips: GoalRoundReadings["flips"] = [];
  const closeBlocks: GoalRoundReadings["closeBlocks"] = [];
  const sufficiencyFacts: Array<Fact<Record<string, unknown>>> = [];
  const objectiveFacts: Array<Fact<Record<string, unknown>>> = [];
  // ⑥b 充分性卡死信号的输入面：pass 1 逐 GOAL 收集（裁决 + 裁决实例身份），pass 1 全部跑完才过
  // stall 台账（⛔ 不在 pass 1 里 spawn——那时的读数还不是完整的「本轮裁决集」）。
  const stallReadings: Array<{ goal: string; verdict: SufficiencyVerdict; key: string }> = [];
  // 关闭判定【延后到本轮全部 gate 落账之后】（pass 2，见下）。原因（硬规则 4c：判据点名的量必须穿过所有
  // 中间层还取得到）：`records` 是【轮开始时】读的快照，其 `evidence`（台账尾）比本轮晚一拍 —— 一条
  // 「上一轮 pass、本轮转红」的 achieved AC，若拿轮初快照判，尾 verdict 仍是 pass ⇒ 漏报并放行关闭，
  // 正是本任务要堵的缺陷形态。台账可读性探针同理放在 pass 2：本轮第一次 gate 之前台账可能尚不存在，
  // 那时探针会报 ledger-absent 而把一条本该 clear 的 GOAL 记成 not-evaluated（探针测的是「此刻读不读得到」，
  // 不是「历史上有没有过」）。
  const pendingCloses: Array<{ goal: Record<string, unknown>; gid: string; sufficiency: SufficiencyVerdict }> = [];

  // pass 1 — 对每个 active GOAL：① 跑其每条 AC 的 criterion；② I2 推导（AC pass→achieved，全达成→GOAL achieved）。
  // 停机闸（gap-meta-routinestopcooperation）：每个 AC 之前观察一次 `signal` —— 判据是本轮最贵的一段
  // （生产实测 58 条 / 1185s），停机请求绝大多数落在这里 ⇒ 这正是最要紧的那个边界。⛔ 已 gate 过的
  // 那些**照旧**落进 `criteria`（它们是本轮真跑过的读数），只是后面不再发起新的。
  /** 本轮 pass 1 **真的 gate 过**的 AC 条数（`criteriaDeferred` 由它与「应 gate 总数」相减派生，
   *  ⛔ 不逐点自增计数：停机可能从三处（外层循环 / 内层循环 / 在飞 gate）离开这一段，逐点计数漏一处
   *  就会让 `value.stop.criteriaDeferred` 恒报 0 —— 一个结构上取不到真值的字段（硬规则 4）。 */
  let gatedCount = 0;
  /** 本轮**应 gate** 的 AC 总数（= 各 active GOAL 名下非 pre-merge 的 AC）。pre-merge AC ⛔ 不计：
   *  它们在**任何**一轮都不 gate（那一维由 `phaseSplit` 承载），把它算成「被停机截断」是假归因。 */
  const totalGateable = activeGoals.reduce(
    (n, g) => n + records.filter((r) => isAc(r) && String(r.goal ?? "") === String(g.id) && !preMergePhaseAcIds.has(String(r.id ?? ""))).length,
    0,
  );
  /** 本轮**会被停机闸跳过**的工作单元，按轮内顺序（`requests` / `gaps` / `next` / `triage` 不在此列：
   *  它们不受停机闸约束、照常跑——见各自的调用点）。`deferAfter(u)` = 「在 u 处停下时，还有哪些单元
   *  没跑」⇒ ⛔ 不手写一份份「推迟清单」（手写的那份必然与代码实际跳过的东西漂移，硬规则 5b）。 */
  const ROUND_UNITS = ["criteria", "sufficiency", "objective", "frozenSweep", "staleness", "achievedFailing", "standingRecheck", "frozenFailing", "frozenRecheck", "readyPool", "closeBlocks", "flips", "gapSpawn", "sufficiencyStall", "ciRuns"] as const;
  const deferAfter = (unit: string): string[] => {
    const i = ROUND_UNITS.indexOf(unit as (typeof ROUND_UNITS)[number]);
    return i < 0 ? [unit] : ROUND_UNITS.slice(i);
  };
  for (let gi = 0; gi < activeGoals.length; gi++) {
    const goal = activeGoals[gi];
    if (stopRequested()) { noteStop("criteria", deferAfter("criteria")); break; }
    const gid = String(goal.id);
    const acs = records.filter((r) => isAc(r) && String(r.goal ?? "") === gid);
    for (const ac of acs) {
      if (stopRequested()) continue;
      const id = String(ac.id);
      // SPEC-goal-branch §4.7 (裁定⑭⑮) — pre-merge, a post-merge AC is NOT evaluated: its reading is
      // `not-evaluated` with the exact reason `pre-merge-phase`, and it is neither flipped nor gapped.
      // ⛔ `not-evaluated` (not `fail`) so a reader can tell "waiting for the merge" from "false".
      if (preMergePhaseAcIds.has(id)) {
        criteria.push({ id, goal: gid, status: String(ac.status ?? ""), verdict: "not-evaluated", reason: "pre-merge-phase" });
        continue;
      }
      const gateT0 = Date.now();
      // ⛔ 在飞的这一条判据由 `stopAware` 兜住：它是一条约 20s 的子进程，等它就会撞穿调用方的
      //    `stopGraceMs`（缺省 5s）⇒ 整轮被放弃。不再等它的残留 = 一条幂等的 GateEvent（见 `stopAware`）。
      const gated = await stopAware(gateCriterion(scriptRoot, id, dataRoot, { recordTimeoutMs: ac.timeoutMs }), signal);
      clock.add("criteria", Date.now() - gateT0);
      if (gated === STOPPED) continue;
      gatedCount += 1;
      const { verdict, reason, cause } = gated;
      criteria.push({ id, goal: gid, status: String(ac.status ?? ""), verdict, reason });
      // SPEC-goal-branch §4.7 裁定⑮ 辅助读数: a PRE-merge AC under a branch-mode goal that ended in
      // carrier-absence (exit 3 ⇒ cause `declared`) on the goal-branch tree is a HINT that it may
      // really be post-merge. ⛔ A hint only — the phase is declared by the author, never reclassified
      // here (hard rule 2); this just makes the misclassification visible in the round reading.
      if (branchModeGoalIds.has(gid) && ac.phase !== "post-merge" && verdict === "not-evaluated" && cause === "declared") {
        phaseSplit.maybePostMerge.push(id);
      }
      // AC-967（GOAL-918）的载体闸：`taskFacts` 在本轮开头就已读出（立案台账核对需要它），故这里复用
      // 同一份快照，⛔ 不新开第二条 tasks/ 读取路径。`taskFacts === null`（tasks/ 读不到）是独立的
      // `not-evaluated` 取值，⛔ 不与「没有关联任务」（unlinked）同形（硬规则 3b）。
      // 出生时刻经 `acBirthMs(ac)` 传入——零 link 的 AC 要不要走历史逃生口，取决于它**出生在规则之前**
      // 还是之后（gap-meta-accarriergate-2：只看 link 数的旧口径把任何年龄的零 link AC 都放行了）。
      const carrier = acCarrierGate(taskFacts, id, acBirthMs(ac));
      // I2（AC 层）：判据 pass 且 AC 为 active ⇒ 机械 flip active→achieved（裁定 5 的确定性推导，不算自动晋升）。
      // ⛔ 裁定 3：draft→active（激活）是人/manager 手动——本驱动不得把 draft（或 superseded/retired）AC 翻成 achieved。
      // AC-967：只有 `backed`（有 done 载体）/ `unlinked`（历史无链接记录，出生早于规则或不可证）才放行；
      // `not-done` / `unlinked-postrule` / `not-evaluated` 不翻——AF 自由率由下面的 `acCarriers` 读数
      // 逐条点名，使「被闸挡住」与「判据没跑」在生产载体上互相可区分。
      if (verdict === "pass" && ac.status === "active") {
        if (carrier.state === "backed" || carrier.state === "unlinked") {
          const w = await withPhase(clock, "flips", () => writeGoalStatus(scriptRoot, id, "achieved", dataRoot, { actor: "goal-driver", reason: "I2: criterion pass", recordTimeoutMs: ac.timeoutMs }));
          flips.push({ id, to: "achieved", ok: w.ok, reason: w.reason });
          if (w.ok) ac.status = "achieved";
        }
      } else if (ac.status === "achieved" && (carrier.state === "not-done" || carrier.state === "unlinked-postrule")) {
        // 唯一受控的反向翻转（见 `writeGoalStatus` 上方的注释）：achieved 但载体证据不成立——`not-done`
        // （linked 任务无一 done）或 `unlinked-postrule`（零 link 且出生在规则之后，即 AC-971 那种
        // 「新立的 AC 零载体就被翻 achieved」）⇒ 该 AC 从未由实验落地背书。⛔ 不是「判据暂时红」的回退
        // ——判据在此不参与，载体证据才是确定性判定。
        // 写回 active 是一【纯状态清退】：只带 `--status/--actor/--reason`，criterion 与 expect 原样不动
        // ⇒ goal-store 的 `pureRetreat` 判定成立，P6（能力/可评估性）这道【准入】闸不再拦它（gap-meta-
        // capabilityrefusalreason：此前它把「清退」当成「新准入」来判，凡是 criterion 里嵌
        // `quay task check <非 done 任务>` 的 AC（GOAL-918 的 AC-961/962/964/965/966 全是）就永远退不回来，
        // 而这些 AC 恰恰是被 AC-967 要求退的 ⇒ 死锁）。
        // ⚠️ P6b（保真性）**仍在**：豁免只到 P6（develop 221b0de17 裁定）；生产未接 judge seam，
        // 它只落 `not-evaluated / no judge configured`、不拒绝。写仍可能因其它原因被拒（如锁/竞态）：把失败
        // 如实记进 flips，下一轮照旧重判（不丢信息），⛔ 不在此吞掉。
        const linked = carrier.tasks.map((t) => `${t.id}:${t.status}`).join(",");
        const w = await withPhase(clock, "flips", () => writeGoalStatus(scriptRoot, id, "active", dataRoot, {
          actor: "goal-driver",
          // 两种证据各带各的可回溯理由：`not-done` 列出关联任务，`unlinked-postrule` 说明是零 link
          // 且出生不早于规则（`acCarriers` 读数里有同一个取值，故理由与读数可互证）。
          reason: carrier.state === "unlinked-postrule"
            ? "AC-967: achieved AC born after the rule epoch has no goal_ac links"
            : `AC-967: achieved without a done goal_ac carrier (${linked})`,
          recordTimeoutMs: ac.timeoutMs,
        }));
        flips.push({ id, to: "active", ok: w.ok, reason: w.reason });
        if (w.ok) ac.status = "active";
      }
      // 载体读数：每条【判据 pass】的 AC 一条，五态互不同形（not-done 带任务列表）。
      if (verdict === "pass") acCarriers.push({ id, goal: gid, state: carrier.state, tasks: carrier.tasks });
      // achieved-but-failing（status=achieved 而 criterion 现 fail）由 goal-store
      // `check --achieved-failing` 的 achievedButFailing 桶报出（见下方 ③④ achievedFailing 读数，
      // 随本轮 Fact 落地），本驱动不翻回——⛔ 反向翻转（achieved→active）会与裁定 3（激活归人）
      // 打架，且判据可能只是暂时红。唯一例外是上面 AC-967 的载体清退（依据是 done 载体缺失这条
      // 确定性证据，⛔ 不是判据红）。
    }
    // 停机闸（第二处，见上）：判据之后、两条判官之前。判官是**外部 LLM spawn**（生产实测 150s / 轮），
    // 停机之后 ⛔ 一条都不再发起——否则「一轮被截断」还会顺带把预算花在一件没人等它的重活上。
    if (stopRequested()) { noteStop("criteria", deferAfter("criteria")); break; }
    // 充分性闸（AC-212）：对每条 active GOAL 出三态充分性判定并落轮记录（⛔ 判不出也写 not-evaluated，
    // 不静默丢弃——否则 AC-212 判据 part 1 结构上永远无法满足）。读 body 的 `## 退出条件` vs 在域 AC 集合，
    // 机械可证的部分判 insufficient（无退出条件 / 零在域 AC），覆盖与否的语义判定归 AC-213 的 LLM。
    const inScope = inScopeAcsOf(records, gid);
    // 充分性闸（AC-212 机械 + AC-222 语义）：先机械可证部分（无退出条件 / 零在域 AC ⇒ insufficient），
    // 有退出条件 + 有在域 AC ⇒ 语义判定（LLM 判 covered/insufficient；不可用/超时/读不懂 ⇒ not-evaluated，
    // ⛔ 绝不回落 covered——semanticSufficiencyVerdict 的 fail-closed）。
    // 缓存落盘目录 = path.join(root, ".quay")（生产 root = 仓库根 ⇒ 跨重启存活；测试 root = 临时目录 ⇒
    // 落临时目录、随 mkdtemp 清理，不污染 repo）。
    const mechanical = goalSufficiencyVerdict(goal, inScope);
    let sufficiency: SufficiencyVerdict;
    let sufficiencyCause: SufficiencyNotEvaluatedCause | null = null;
    if (mechanical === "not-evaluated") {
      const detailR = await stopAware(withPhase(clock, "sufficiency", () => semanticSufficiencyVerdictDetail(goal, inScope, root, {
        sufficiencyCmd: opts.sufficiencyCmd,
        sufficiencyTimeoutMs: opts.sufficiencyTimeoutMs,
        sufficiencyCacheDir: path.join(root, ".quay"),
      })), signal);
      // 停机落在判官（一次外部 LLM spawn）在飞时：⛔ 不伪造一条 not-evaluated 判词（那会把「没人判」
      // 洗成「判官不可用」），而是不再等它、把这一条 GOAL 连同后面的一切计入 `value.stop.deferred`。
      if (detailR === STOPPED) { noteStop("sufficiency", deferAfter("sufficiency")); break; }
      const detail = detailR;
      sufficiency = detail.verdict;
      sufficiencyCause = detail.cause;
    } else {
      sufficiency = mechanical;
    }
    sufficiencyFacts.push({
      name: "goal-sufficiency",
      value: {
        sufficiency: {
          goal: gid,
          verdict: sufficiency,
          ...(sufficiencyCause !== null ? { cause: sufficiencyCause } : {}),
        },
      },
      state: "verified",
      reason: `sufficiency=${sufficiency}${sufficiencyCause !== null ? `（cause=${sufficiencyCause}）` : ""}（在域 AC ${inScope.length} 条）`,
    });

    // 业务目标层（第二层提问，独立 fact，⛔ 不改上面第一层的任何取值/结论）：拿该 GOAL **已达成 AC** 的
    // 载体记录当证据，问「退出条件本身 ⊨ 业务目标吗」。⛔ 证据从盘上读（collectObjectiveEvidence），
    // 不采信任何自述；载体缺失/零记录 ⇒ not-evaluated(cause=no-evidence-records)，⛔ 不默认 substantiated。
    // ⛔ 本层**不参与 goalFlipDecision**——它是一条并列读数（第一层的闸门语义原样保留：DoD 要求
    // 「加了新提问层不得让原判定退化」，把第二层接进 flip 条件会改变既有闸门语义）。
    const achievedIds = inScope.filter((ac) => ac.status === "achieved").map((ac) => String(ac.id ?? ""));
    const evidence = collectObjectiveEvidence(
      root,
      achievedIds,
      opts.objectiveEvidenceCarriers ?? OBJECTIVE_EVIDENCE_CARRIERS,
    );
    const objective = await stopAware(withPhase(clock, "objective", () => objectiveSufficiencyVerdictDetail(goal, inScope, evidence, root, {
      objectiveCmd: opts.objectiveCmd,
      objectiveTimeoutMs: opts.objectiveTimeoutMs,
      objectiveCacheDir: path.join(root, ".quay"),
      evidenceCarriers: opts.objectiveEvidenceCarriers,
    })), signal);
    if (objective === STOPPED) { noteStop("objective", deferAfter("objective")); break; }
    objectiveFacts.push({
      name: "goal-objective",
      value: {
        objective: {
          goal: gid,
          verdict: objective.verdict,
          ...(objective.cause !== null ? { cause: objective.cause } : {}),
          ...(objective.assertion !== null ? { assertion: objective.assertion } : {}),
          profile: objective.profile,
        },
      },
      state: "verified",
      reason:
        `objective=${objective.verdict}${objective.cause !== null ? `（cause=${objective.cause}）` : ""}` +
        `（已达成 AC ${achievedIds.length} 条 / 证据记录 ${objective.profile.records} 条` +
        ` / distinct project_root ${objective.profile.distinctProjectRoots.length}）` +
        (objective.assertion !== null ? ` 指认：全部证据记录 ${objective.assertion.field}=${objective.assertion.value}` : ""),
    });

    // ⑥b 的输入面：本 GOAL 本轮的充分性裁决 + 其**裁决实例身份**（sufficiencyCacheKey = 判官的全部语义
    // 输入哈希）。⛔ 机械路径（无退出条件 / 零在域 AC）也要收——那正是本任务实例①（GOAL-018 body 缺
    // `## 退出条件`）的形态：机械层直接判 insufficient、从未调语义判官，而它同样会永久卡死。
    // 用 key 而非 goal id 当实例身份：判官重判出新结果（输入变了）⇒ key 变 ⇒ 台账换实例 ⇒ 计时重开（AC2）。
    stallReadings.push({ goal: gid, verdict: sufficiency, key: sufficiencyCacheKey(goal, inScope) });

    // 关闭判定不在本 pass 做——见上方 pendingCloses 与下方 pass 2（本轮全部 gate 落账后才刷台账尾）。
    pendingCloses.push({ goal, gid, sufficiency });
  }

  // pass 1b — AC-216 复验域：把【声明在 Core、此前只有 I5 在跑】的常设不变式接进**每轮 gate 集合**。
  // 不接的后果（本任务立案读数，可复现）：AC-161 的 GOAL-003 早年翻 achieved 后它再没被 gate 过，台账
  // 尾事件永久定格为旧 runner 写的裸 fail（无成因）⇒ AC-241（「任何 goal-gate fail 的 reason 不得是空因
  // 模板」）结构上永不通过——即 AC-242 自己标题预言的「被误读成还有真缺陷」的同一形态，只是逃逸口在
  // long-term 上。域内 AC 逐轮重跑 ⇒ 尾事件随本轮 verdict 刷新、reason 携带判据自己写出的成因。
  // ⛔ 不翻任何状态：域内 AC 已是 achieved，I2 的 active→achieved 分支对它不适用（保持既有裁定
  // 「⛔ 不反向翻转 achieved→active，激活归人」——见 gap-goal-achieved-but-failing-no-handler）。
  // 集合与 computeGoalGaps 取自同一处枚举（standingReverifyAcs），⛔ 不各自重推一遍口径（硬规则 5b）。
  for (const ac of standingReverifyAcs(records, activeGoalIds)) {
    if (stopRequested()) { noteStop("criteria", deferAfter("criteria")); break; }
    const id = String(ac.id);
    const gateT0 = Date.now();
    const gated = await stopAware(gateCriterion(scriptRoot, id, dataRoot, { recordTimeoutMs: ac.timeoutMs }), signal);
    clock.add("criteria", Date.now() - gateT0);
    if (gated === STOPPED) { noteStop("criteria", deferAfter("criteria")); break; }
    const { verdict, reason } = gated;
    criteria.push({ id, goal: String(ac.goal ?? ""), status: String(ac.status ?? ""), verdict, reason });
  }

  // pass 1c — AC-242 successor 的【动作】：对**冻结population**（achieved ∧ criterion 非空 ∧
  // ⛔ 不在复验域：GOAL 非 active 且未声明 long-term）做一次**有界轮转**重跑。pass 1b 只覆盖
  // 「域内」的常设不变式；域外那批此前**没有任何机制重跑**，其台账尾事件永久定格 ⇒ 一条在最后一次
  // 记录之后才失效的 AC 对所有机制不可见（2026-09-12 实测 4 条）。
  // ⛔ 放在 pass 2 的「刷新台账尾」**之前**：本轮轮转写下的 verdict 必须进入 pass 2 判关闭时读到的
  // 尾事件，否则一条**此刻为假**的 AC 会被用来放行关闭（正是 gap-goal-closure-freezes-failing-ac-
  // outside-reverify-scope 的形态，只是逃逸口从 long-term 换到冻结域）。
  // ⛔ 判定不在这里：本函数只落账。判定归 AC-242 的判据（`check --stale-pass`，纯读）。
  // ⛔ 轮转结果**不**推进 `criteria` 读数：`criteria` 的构造是「各 ACTIVE GOAL 名下全部 AC」
  // （读它的判据按这个口径断言），塞入 goal="" 的冻结 AC 会污染那个口径。轮转的**产物是台账**
  // ——判定与消费都从台账读，本轮的日志行只是可观测性。
  const frozenSweep = stopRequested()
    ? (noteStop("frozenSweep", deferAfter("frozenSweep")), null)
    : await withPhase(clock, "frozenSweep", () => sweepFrozenAcs(scriptRoot, dataRoot));

  // pass 1d — 请求队列消费（tasks/gap-goal-request-queue / AC-936）。
  // 位置有理由：在 pass 1（本轮判据集）之后、pass 2（刷新台账尾 + 判关闭）之前 —— 请求触发的这次
  // 重跑写下的 verdict 因此进入**本轮**关闭判定读到的尾事件，而不是晚一轮（同 pass 1c 的排布理由）。
  // ⛔ 纯消费：不翻状态、不改缺口分类、不 spawn（见 `runGoalRequestPass` 的注释）。
  // ⛔ 停机闸：本 pass **照跑**（gap-meta-routinestopcooperation 的刻意例外）。WHY：它是「纯消费、不
  // spawn、不翻状态」的一段（见上），而**最近一条完成的轮**必须携带它的读数——AC-945 的判据正是从那
  // 一条轮里读 `goal-ring.requests`；被截断的轮若漏掉这个维度，修好停机丢轮之后反而会让 AC-945 转红。
  // 代价可核：生产实测这一阶段 durationMs=0（队列通常为空）。
  const requests = await withPhase(clock, "requests", () => runGoalRequestPass(scriptRoot, dataRoot, records, {
    ledgerPath: opts.requestLedgerPath,
    now: opts.now,
  }));

  // pass 2 — 刷新台账尾 verdict，再逐条判关闭。
  //
  // ⚠️ 刷新的是【尾 verdict】而非整份 records：status 的权威快照就是本轮这条（I2 已就地改过 `records`
  // 里的 `ac.status`，且每次翻写都已落盘），重读整份再替换会让「本轮刚翻 achieved 的 AC 是否计入 GOAL
  // 达成」这一语义在被测代码外悄悄变化。只把 `evidence` 换成 gate 落账后的读数，其余一切保持原样。
  // `goal-store list` 是唯一真相源（`evidence` 由它从 `.quay/gate-events.jsonl` 派生，⛔ 本文件不重写
  // 一份 ledger 解析）。重读失败 ⇒ 台账降级为「读不到」（fail-closed：宁可不关，也不拿不知新旧的读数放行）。
  // 探针（每轮一次，⛔ 不逐 GOAL 重探）只把「台账读不到」与「该 AC 零事件」拆开——后者在 records 上
  // 同形（都是 evidence===null），是硬规则 3b 禁止的形态。
  let ledger = probeLedger(dataRoot);
  // 停机闸（gap-meta-routinestopcooperation）：台账尾的**重读**是一次 `quay goal list` spawn（生产实测
  // 1.4s 量级）。停机之后不再发起它 ⇒ `records[].evidence` 保持轮初快照，而下面的关闭循环本就不跑
  // （`pendingCloses` 只在 pass 1 的判官之后才 push，停机后为空），故没有「拿旧尾读数放行关闭」的风险。
  if (ledger.readable && !stopRequested()) {
    try {
      // pass 2：**保留** evidence 刷新（`noEvidence:false`）——本 pass 判关闭时读的正是台账尾 verdict。
      const t0 = Date.now();
      const fresh = await listRecords(scriptRoot, dataRoot, { noEvidence: false });
      clock.add("storeList", Date.now() - t0);
      const evidenceById = new Map(fresh.map((r) => [String(r.id ?? ""), r.evidence]));
      for (const r of records) {
        const id = String(r.id ?? "");
        if (evidenceById.has(id)) r.evidence = evidenceById.get(id);
      }
    } catch {
      ledger = { readable: false, cause: "ledger-unreadable" };
    }
  }
  // pass 2 的关闭判定半边：停机之后 `pendingCloses` 为空（它只在 pass 1 的判官之后才 push）⇒ 本循环
  // 自然空转；这里把该半边记进 `value.stop.deferred`，使「本轮没判关闭」在记录上显式可读（⛔ 不与
  // 「判过且零条」同形）。
  if (stopRequested()) noteStop("closeBlocks", deferAfter("closeBlocks"));

  // 分支【不存在】的 branch-mode goal：分野「从未创建 / 被误删」与「并入后已被 quay 自己删」要靠 goal 侧
  // 账本里有没有该 goal 的 landed 并入结果（`readGoalMergeResults`——与 backfillMissingGoalBranches 取同
  // 一个定义，⛔ 不引入第二个「已并入」口径，硬规则 5b）。账本按需只读一次（无候选 ⇒ 零读）。
  let landedMergeGoals: Set<string> | null = null;

  for (const { goal, gid, sufficiency } of pendingCloses) {
    // 停机闸（gap-meta-routinestopcooperation）：关闭判定本身是纯函数，但它的**动作**半边（GOAL 级
    // `writeGoalStatus`）是一次 goal-store 写（持 `goals/<id>.lock`）。停机之后 ⛔ 不再发起任何写——
    // 半轮里翻状态会让「哪一轮让它关闭的」不可归因。⛔ 不翻不丢信息：下一轮照旧从头判一次。
    if (stopRequested()) { noteStop("closeBlocks", deferAfter("closeBlocks")); break; }
    // I2（GOAL 层）：充分性闸——全部在域 AC achieved 且充分性 covered ⇒ 机械 flip GOAL（裁定 5）。
    // insufficient / not-evaluated ⇒ 不 flip（GOAL-010 退出条件②：判不出取「未评估」而非放行）。
    // ⛔ 追加前置（gap-goal-closure-freezes-failing-ac-outside-reverify-scope）：上述两项都满足也**不得**
    // 在该 GOAL 名下有「achieved ∧ 台账尾 fail ∧ 未声明 long-term」的 AC 时关闭——否则该 AC 随 GOAL 离开
    // 每轮 gate 循环，其失败被永久冻结在复验域之外，且 AC-241 结构上永不通过。
    // ⛔ 第二条追加前置（gap-goal-branch-goal-flips-achieved-before-its-branch-merges）：branch-mode goal
    // 的分支仍存在且不是 develop 的祖先 ⇒ 同样不得关闭（并入之前 achieved 会让 `quay goal merge` 因
    // 「只允许 active」拒绝 ⇒ 分支永远并不进去的死结）。⛔ 只读 git 引用，⛔ 不动 I2 / sufficiency 判据。
    // ⛔ 第三条追加前置（gap-goal-branch-absent-branch-does-not-block-goal-achieved）：branch-mode goal 的
    // 分支**不存在**且账本里从没有过该 goal 的 landed 并入结果 ⇒ 也不得关闭（cantus GOAL-002：分支被守卫
    // 误删后，一个从未并入的 goal 照常被翻 achieved，隔离承诺无声落空）。⛔ 与第二条是两个方向：那条管
    // 「分支在且没并」（读数带 tip），本条管「分支不在且从没并过」（没有 tip 可带）。
    // ⚠️ 补建（backfillMissingGoalBranches）每轮先跑，正常路径下分支缺失会被它补上 ⇒ 本轮到此已是
    // settled；本前置是**兜底**：补建被 blocked / unreadable，或分支在本轮补建之后才被删时仍不翻。
    const closeBlock = goalCloseBlockFromRecords(records, gid, ledger);
    const branchMerge = goalBranchMergeState(dataRoot, goal);
    const unmerged = branchMerge.state === "unmerged" ? branchMerge : null;
    let branchAbsent = false;
    if (branchMerge.state === "absent") {
      if (landedMergeGoals === null) {
        landedMergeGoals = new Set(
          readGoalMergeResults(dataRoot).filter((r) => r.outcome === "landed").map((r) => r.goalId),
        );
      }
      branchAbsent = !landedMergeGoals.has(gid); // 已并入过（分支是并入后被删的）⇒ ⛔ 不拦
    }
    // 台账判定优先（既有读数形状与语义逐字保留）：台账非 clear ⇒ 报台账成因；台账 clear 而分支未并入
    // ⇒ 报 blocked-unmerged-branch；台账 clear、分支不存在且从未并入 ⇒ 报 blocked-branch-absent。
    // 三者同时成立时台账成因更可操作（点名具体红 AC），且这样退回改动不改变既有判据读到的任何一条取值。
    const closeVerdict: GoalCloseBlockVerdict =
      closeBlock.verdict !== "clear"
        ? closeBlock.verdict
        : unmerged !== null
          ? "blocked-unmerged-branch"
          : branchAbsent
            ? "blocked-branch-absent"
            : "clear";
    closeBlocks.push({
      goal: gid,
      verdict: closeVerdict,
      acs: closeBlock.acs,
      cause: closeBlock.cause,
      ...(unmerged !== null ? { branchTip: unmerged.tip } : {}),
    });
    if (goal.status === "active" && goalFlipDecision(records, gid, { verdict: sufficiency })) {
      if (closeVerdict !== "clear") {
        // 关闭【被拒】——落痕用独立成因取值（⛔ 不与 insufficient / not-evaluated-充分性 同形）：
        // blocked-failing-ac 带被点名的 AC 清单；not-evaluated 带台账成因；
        // blocked-branch-absent 点名该 goal（没有分支 tip 可带——分支不在）。`ok:false` 是消费方的判据
        // （既有消费者只读 `ok`/`to`，一条 ok:false 的 to=achieved 不会被误读成「关了」）。
        flips.push({
          id: gid,
          to: "achieved",
          ok: false,
          reason: closeVerdict === "blocked-failing-ac"
            ? `blocked-failing-ac: ${closeBlock.acs.join(", ")}`
            : closeVerdict === "not-evaluated"
              ? `not-evaluated: close-block ${closeBlock.cause}`
              : closeVerdict === "blocked-unmerged-branch"
                // 独立成因取值（⛔ 不与充分性 / 台账成因同形），点名分支与 tip。
                ? `blocked-unmerged-branch: ${unmerged?.branch} @ ${unmerged?.tip}`
                : `blocked-branch-absent: goal/${gid}`,
        });
      } else {
        const w = await writeGoalStatus(scriptRoot, gid, "achieved", dataRoot, { actor: "goal-driver", reason: "I2: all ACs achieved + sufficiency covered", recordTimeoutMs: goal.timeoutMs });
        flips.push({ id: gid, to: "achieved", ok: w.ok, reason: w.reason });
        if (w.ok) goal.status = "achieved";
      }
    }
  }

  // 停机闸（gap-meta-routinestopcooperation）：以下五段全是「对全部在域 AC 再跑一遍 / 再读一遍台账」
  // 的**旁路读数**（生产实测 staleness 45s + achievedFailing 13s + frozenFailing 54s），停机之后
  // 一律记为「本轮没跑」——各自的三态取值都有现成的「没跑」形状（见下），⛔ 不伪造 pass/clean。
  const sideReadingsStopped = stopRequested();
  if (sideReadingsStopped) noteStop("staleness", deferAfter("staleness"));

  // ③ I3 判陈旧 + ④ I4 查分歧：复用 goal-store 的单一真相源（读的是 gate 写回后的最新 evidence）。
  // 停机 ⇒ null（该字段本来的语义就是「读不到/没读」的显式取值，⛔ 与「零 stale」不同形）。
  const staleness = sideReadingsStopped ? null : await withPhase(clock, "staleness", () => checkStaleness(scriptRoot, dataRoot));
  // I5 复验域 = **两条独立子进程**（tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap）：
  //   ① 纯读枚举 `check --reverify-scope`（零判据，成本 ~4.5s / 61 条）—— `inScope` 的正本；
  //   ② 判据执行 `check --achieved-failing`——只出判决三桶，上限由 ① 的作用域规模派生。
  // ⛔ 此前两者绑在同一次 spawn 里，120s 字面量一杀，**枚举与判决一起消失** ⇒ AC-216 生产半边
  //    结构性为假。解耦之后「判据执行被杀」只影响判决桶，`inScope` 每轮照落（硬规则 4b：直接量）。
  const reverifyScope = sideReadingsStopped
    ? null
    : await withPhase(clock, "achievedFailing", () => readReverifyScope(scriptRoot, dataRoot));
  const achievedFailingVerdict = sideReadingsStopped
    ? null
    : await withPhase(clock, "achievedFailing", () => checkAchievedFailing(scriptRoot, dataRoot, {
        spawnTimeoutMs: reverifyScope === null ? undefined : achievedFailingSpawnBoundMs(reverifyScope, records),
      }));
  // 两条都跑了才合成；停机 ⇒ 整字段 null（= 「本轮没跑这条读数」，⛔ 与「跑了但超时」（带 cause）不同形）。
  const achievedFailing = reverifyScope === null || achievedFailingVerdict === null
    ? null
    : composeAchievedFailingReading(reverifyScope, achievedFailingVerdict);

  // ②b 立案前【直接量复核】（gap-standing-violated-false-spawn-no-prefiling-recheck）：上一行那次读数
  // 是**本轮跑的**、没有时差，但它只有**一次**——宿主进入不健康态时（2026-09-16 实测 ENOSPC）它为
  // 真值为真的常设判据给出 fail，据此 spawn 一个 prompt 逐字断言「保证已回归」的 agent 就是给下游
  // 指一个不存在的缺陷。⇒ 对 `achievedButFailing` 命中的每条**再跑一次** criterion（第二次直接量，
  // 复用同一 `runPrefilingRecheck` / 同一道重入闸），只有复核后**仍非 0** 才产 standing-violated。
  // 产物落两处：`.quay/gate-events.jsonl`（actor=goal-cli 的这次复核）+ 本轮 fact 的 `standingRecheck`
  // （逐条三态 + `durationMs` + 复核那一刻的宿主健康量 ⇒ 环境类误读与真回归事后可分）。
  // ⛔ 成本：只对命中的（通常 0–1 条）跑，实测 avg 1.31s/criterion。⛔ 与 ③b 不重叠：两个 population
  // 互斥（域内 vs 域外），同一轮不会对同一条 AC 跑两遍。
  const standingRecheck = sideReadingsStopped
    ? { ran: false, attempted: 0, entries: [], guardRefused: false }
    : await withPhase(clock, "standingRecheck", () => recheckStandingFailing(scriptRoot, dataRoot, achievedFailing, records));

  // ③ 冻结population 的「此刻为假」读数（**纯读**：`check --stale-pass` 不传 `--sweep` ⇒ 零 criterion
  // 执行，与 AC-242 判据同一条命令、同一成本类）。⛔ 它【不是】`sweepFrozenAcs` 的结果——那个是【动作】
  // 半边（重跑并落账），这个是【判定】输入面。两者分开：动作失败仍要能读到判定，反之亦然。
  const frozenFailing: FrozenFailingReading = sideReadingsStopped
    ? { failing: [], judgment: "not-evaluated", cause: "round-stopped", frozenScope: -1 }
    : await withPhase(clock, "frozenFailing", () => readFrozenFailing(scriptRoot, dataRoot));

  // ③b 立案前【直接量复核】（gap-frozen-violated-files-on-stale-verdict）：上一行读出的是**台账**
  // 读数（轮转 verdict，新鲜度界 4h ≫ 轮转周期）——⛔ 不是「此刻」。对 `failing` 命中的每条 AC 真跑
  // 一次它的 criterion（复用 pass 1 的 `gateCriterion`，同一道重入闸），只有复核后仍非 0 才保留在
  // 「此刻为假」里。产物落两处：`.quay/gate-events.jsonl`（actor=goal-cli 的这次复核）+ 本轮 fact
  // 的 `frozenRecheck`（逐条三态落痕）。
  // ⛔ 成本：只对 `failing` 命中的跑（通常 0–1 条），实测 avg 1.31s/criterion。
  const frozenRecheck = sideReadingsStopped
    ? { ran: false, attempted: 0, entries: [], guardRefused: false }
    : await withPhase(clock, "frozenRecheck", () => recheckFrozenFailing(scriptRoot, dataRoot, frozenFailing, records));

  // ⑤ 算缺口（G7 + G9 stalled + AC-216 复验域 + 冻结population）：读 tasks/*.md 的 goal_ac → 对每条
  // active AC 给四态，对每条 AC-216 复验域 AC 给「此刻成立 / 违反 / 读不到」，对每条冻结population 的
  // AC 给「此刻为假 / 查不成 / 无读数（此刻为真）」。taskFacts==null ⇒ 逐条 not-evaluated。
  // stalled 的结构量来自 ready-pool-check（只在存在 goal_ac 关联任务时才跑，避免每轮无谓地起一次昂贵的
  // 全池判定）。`achievedFailing`（③④ 刚读的 I5 读数）直接传进去——复验域的态由它判，⛔ 不重跑一遍判据。
  // `taskFacts` 在函数开头就读了（见上：立案台账核对必须早于 pass 1），此处复用同一份快照。
  const hasGoalAcTasks = taskFacts !== null && taskFacts.some((t) => t.goalAc !== null);
  // 停机闸（gap-meta-routinestopcooperation）：`readReadyPoolJudgment` 是一次全池 `ready-pool-check`
  // spawn。停机之后不发起它 ⇒ `judgment:null`，而 `computeGoalGaps` 对 null 的既有语义正是「stalled
  // 这一维读不到 ⇒ 不判 stalled，回到 in-progress」（⛔ 不伪造「零 stuck」）。下面两段（gaps/next）
  // **照跑**：纯函数，且「最近一条完成的轮」必须带 evaluated 的 goal-next（AC-950）——被截断的轮漏掉它
  // 会让修好停机丢轮之后 AC-950 反而转红。
  let judgment: ReadyPoolJudgment | null = null;
  if (hasGoalAcTasks) {
    if (stopRequested()) noteStop("readyPool", deferAfter("readyPool"));
    else judgment = await withPhase(clock, "readyPool", () => readReadyPoolJudgment(root, opts.readyPoolCmd));
  }
  // ① 缺口分类读取**本轮判据读数**（gap-goal-active-ac-gap-classification-ignores-round-verdict）：pass 1
  // 刚跑出的 `criteria`（AC id → 本轮 verdict）投影成 map 传入 ⇒ 一条【自陈无法评估】的判据（exit 3）
  // 不再按文本误判成 `workable` 每轮空转 spawn（见 computeGoalGaps 的 `count === 0` 分支）。
  // ⛔ 单向输入：只读 pass 1 已算出的读数，⛔ 不重跑任何判据、⛔ 不改 spawn/flip 判定面。
  const verdictByAc = new Map<string, "pass" | "fail" | "not-evaluated">(criteria.map((c) => [c.id, c.verdict]));
  const gaps = await withPhase(clock, "gaps", () => computeGoalGaps(records, taskFacts, judgment, achievedFailing, frozenFailing, frozenRecheck, standingRecheck, verdictByAc, preMergePhaseAcIds));

  // ⑤b 下一步投影（tasks/gap-goal-next-projection, AC-935）：把「每个 active GOAL 的下一步归谁做什么」
  // 从同一轮的 records / gaps / taskFacts 纯派生出来。⛔ 它是**读面**，不是判定：下面的 spawn / flip /
  // 分诊读的仍是 `gaps` 与 `records`，投影改变不了任何一个既有结论（单测的负控制钉的就是这条）。
  // 实现住在 Core（`core/goal-analysis.ts`，经 driver-runtime 取符号）——同一份口径供 Core CLI
  // `quay goal next` 复用，⛔ 不在 driver 侧另算一份（硬规则 5b）。
  //
  // 第 4 参 history（tasks/gap-goal-next-unchanged-rounds-escalation）：轮载体里**本轮之前**那些带可读
  // `goal-next` 的轮（oldest→newest）。单轮快照上没有「持续多久」，只有跨轮载体有 ⇒ 投影的持久度维
  // 只能从这里来。⛔ 读失败传 `null`，**绝不**传 `[]`：`[]` 的含义是「读到了，这是第一轮」，而读失败是
  // 「没读到」——两者在行上是 `unchangedRoundsEvaluated` 的 true/false，传 `[]` 会让仪器故障伪装成
  // 「一切正常且刚在等」（硬规则 3b）。⛔ 有界 tail 读（生产载体 368MB），⛔ 全量解析。
  const goalNextCarrier = opts.goalRoundCarrierPath ?? path.join(dataRoot, GOAL_ROUND_REL);
  const goalNextHistory = readGoalNextHistory(goalNextCarrier);
  const next = await withPhase(clock, "next", () => goalNextProjection(records, gaps, taskFacts, goalNextHistory));

  // ⑤c 目标级结论的处置（tasks/gap-meta-goaloutcomedispositionconsumer）：在此之前，那纸载体里的
  // `goalOutcome.verdict` 在生产代码里**只有写入者**，而唯一「读」它的是再测一次的时钟（⑤d 把
  // `notMet` 当 due 判据）⇒ 一条负结论换来的是又一轮测量。本段是它的消费者：读一次载体（经生产者
  // 自己的读取器）、由生产者自己的建器造出记录、再由本 driver 取**处置动作**（见上方那节头注释）。
  // ⛔ 单向只读：不改任何 spawn / flip / 关闭 / 分诊判定，⛔ 不翻任何目标的状态（理由见节头）。
  // ⛔ 停机之后不发起：它是一次盘上读（无 spawn、无网络），保留观测值不会拖长一轮；仍放进
  //    withPhase 让「这一段花了多久」在工时读数里可查。
  const goalOutcomeDisposition = await withPhase(clock, GOAL_OUTCOME_CONSUMER_PHASE, () =>
    readGoalOutcomeDisposition(dataRoot, records));

  // ⑦ draft AC 分诊（GOAL-010 范围② / AC-210）：对 active GOAL 名下每条 draft AC 出四态判决并逐条
  // 落痕。分诊循环只【产出判决】，⛔ 不 flip 任何 AC status——判决的消费在 ⑧（仅 activate 一态被
  // 执行；re-anchor / needs-human / hold 仍只落痕不 flip；放弃 retired 归人，且分诊不再判 retire，
  // AC-219）。taskFacts 已在 ⑤读出，直接传入（⛔ 不再读一次）。goal posture 由 goal 记录
  // 读出后传入（AC-215：`measure-only` 名下 draft AC 不得判 activate——判决函数已按 posture 入参预留
  // seam）。对象集 = 轮开始时 active 的 GOAL 名下的 draft AC。
  const triage: TriageEntry[] = [];
  const triageT0 = Date.now();
  for (const goal of activeGoals) {
    const gid = String(goal.id);
    const posture = typeof goal.posture === "string" ? goal.posture : null;
    for (const r of records) {
      if (!isAc(r) || r.status !== "draft" || String(r.goal ?? "") !== gid) continue;
      triage.push(triageDraftAc(r, posture, taskFacts));
    }
  }
  clock.add("triage", Date.now() - triageT0);

  // ⑧ 执行 activate 判决（GOAL-010 退出条件① / AC-223）：分诊只做了「产出判决」那一半，消费
  // 从未接线——此处补上消费。⛔ 只消费 `activate` 一态：对每条 decision==="activate" 的 triage
  // 条目调 writeGoalStatus 把 draft AC 机械翻 active。激活走 goal-store write，会被 P6
  // not-evaluated 前置闸与 cap 闸挡住（AC-223 origin 风险 C 的守护，driver 无需复制该判断）。
  // ⛔ 不写 retired（裁定 1，AC-211 单测守着）；re-anchor / needs-human / hold 仍不 flip。
  //
  // gap-fidelity-judge-unwired-in-production-and-verdict-stubbed-in-tests — 激活接线真保真性判定器：
  // 激活路径经 `--fidelity-judge-argv` 把 launchArgv("fix-worker") 的真 LLM argv 前缀传给 goal-store，
  // 由 goal-store 跑判定并拒 vacuous/not-evaluated（P6b）。profiles.yml 缺失 ⇒ 不传 ⇒ goal-store
  // 诚实记 "no judge configured"（fail-open + 留痕）。⛔ 不在每轮 gate 路径（gateCriterion 不碰它）。
  // The activation spawn's OUTER bound is derived from the AC's own declared `timeoutMs` (the child
  // runs BOTH the criterion and the P6b fidelity judge under `withFileLock`) — see writeGoalStatus.
  const recordTimeoutById = new Map(records.map((r) => [String(r.id ?? ""), r.timeoutMs]));
  // ⑧b 的读数容器（gap-meta-writegoalstatus）：**恒产出**，`[]` = 本轮执行过且零条被拒。
  const activationBlocked: Array<ActivationBlockedReading> = [];
  const recordById = new Map(records.map((r) => [String(r.id ?? ""), r]));
  for (const t of triage) {
    if (t.decision !== "activate") continue;
    // 停机闸（gap-meta-routinestopcooperation）：激活是一次 goal-store 写（持 `goals/<id>.lock`，
    // 且激活路径还会跑 P6b 保真性判定器 = 一次 LLM spawn）。停机之后 ⛔ 不发起 —— 判决本身已经落进
    // `triage`（纯函数产出），下一轮照旧重判一次，⛔ 不丢判决。
    if (stopRequested()) { noteStop("flips", deferAfter("flips")); break; }
    let fidelityJudgeArgv: string | undefined;
    try {
      fidelityJudgeArgv = fidelityJudgeArgvJson(root);
    } catch {
      fidelityJudgeArgv = undefined; // profiles.yml 缺失/非法 ⇒ 不传 seam，goal-store 记 "no judge configured"
    }
    const w = await withPhase(clock, "flips", () => writeGoalStatus(scriptRoot, t.ac, "active", dataRoot, {
      actor: "goal-driver", reason: "triage: activate", fidelityJudgeArgv,
      recordTimeoutMs: recordTimeoutById.get(t.ac),
    }));
    flips.push({ id: t.ac, to: "active", ok: w.ok, reason: w.reason });
    // ⑧b 失败半边（gap-meta-writegoalstatus）：写失败**若**是能力闸造成的，落一条具名阻塞读数。
    // ⛔ 不是每次写失败都落——`classifyActivationRefusal` 返回 null 时（锁超时 / usage / 其它）
    // 条目不存在，那类失败由 `flips.reason` 如实携带，⛔ 不被伪装成「判据能力有问题」。
    // ⛔ 只读：本步不重试、不改写盘上任何东西、不影响本轮其余判定。
    if (!w.ok) {
      const rec = recordById.get(t.ac);
      const blocked = classifyActivationRefusal(
        root,
        {
          ac: t.ac,
          goal: String(rec?.goal ?? ""),
          criterion: typeof rec?.criterion === "string" ? rec.criterion : "",
        },
        w.reason,
      );
      if (blocked !== null) activationBlocked.push(blocked);
    }
  }

  // ⑥ G9 缺口语义环：缺口（state==="gap"）非空 ⇒ 过 halt + 资源门 + 每轮上限，spawn 短命 agent 经 ABI
  // 立案。halt 与资源门在 spawn pass 内读（单一真相源 = isHalted / resourceGateCheck，与 worker/promotion
  // 同一实现）——机械 criterion/缺口读数不受 halt 约束（观测性，零 LLM），只有 spawn 被 halt 挡住。
  const halted = isHalted(root, process.env, GOAL_CONTROL_STATE_REL);
  // 停机闸（gap-meta-routinestopcooperation）：⑥/⑥b 是**外部 LLM spawn** 的两段，停机之后一条都不
  // 发起。它们各自的返回形状里带有能表达「本轮没跑」的取值（见下），⛔ 不用一个「跑过且零条」的空壳
  // 冒充它（硬规则 3b）——所以这里为「没跑」构造显式的 `stopped` 读数，而不是 `runGapSpawnPass(空输入)`。
  const spawnStopped = stopRequested();
  if (spawnStopped) noteStop("gapSpawn", deferAfter("gapSpawn"));
  const spawnPass: GapSpawnPassResult = spawnStopped
    ? {
        spawned: 0,
        llmInvoked: false,
        outcomes: [],
        // ⛔ `evaluated:false + cause`：与「判过且零条被节流」不同形（硬规则 3b）。`candidates:-1` /
        // `eligible:-1` 同理（-1 = 没数，⛔ 不是「数出来零条」）。
        throttle: { evaluated: false, cause: "round-stopped", candidates: -1, eligible: -1, throttled: [] },
        // ⛔ 同一个三态纪律：本轮没读台账 ⇒ `evaluated:false + cause`，⛔ 不与「查过且零条死局」同形。
        deadEnds: { evaluated: false, cause: "round-stopped", ledger: opts.filingLedgerPath ?? path.join(root, ".quay", "goal-filing.jsonl"), deadEnds: [], unattributed: 0 },
        filing: { ledger: opts.filingLedgerPath ?? path.join(root, ".quay", "goal-filing.jsonl"), appended: 0, rows: [], errors: [] },
      }
    : await withPhase(clock, "gapSpawn", () => runGapSpawnPass(gaps, records, root, {
        gapWorkerCmd: opts.gapWorkerCmd,
        gapWorkerTimeoutMs: opts.gapWorkerTimeoutMs,
        llmCommands: opts.llmCommands,
        spawnCap: opts.spawnCap,
        resourceGateArgv: opts.resourceGateArgv,
        halted,
        // 立案台账：spawn 之前逐条写 `spawned` 行（下一轮由 reconcileGoalFiling 写终态）。
        filingRound: roundTag,
        filingLedgerPath: opts.filingLedgerPath,
        now: opts.now,
      }));

  // ⑥b 充分性卡死信号（AC1~AC3）：pass 1 收集的裁决集非空（或本轮为空——一样要过台账，把上一轮留下的
  // 条目按「当前裁决不是 insufficient」删掉，⛔ 不保留陈旧实例）⇒ 过 stall 台账；到达阈值且未 file 过的
  // 实例 spawn 一个短命语义 agent 提议新 AC / 退出条件修订并立案（⛔ 不写 goal-store）。
  // halt / 资源门 / 每轮上限与 ⑥ 同一份实现（pass 内读），⛔ 不在这里重推一遍。
  const stallPass: SufficiencyStallPassResult = spawnStopped
    ? { insufficient: -1, waiting: -1, alreadyFiled: -1, filed: 0, deferred: 0, llmInvoked: false, outcomes: [], stopped: true }
    : await withPhase(clock, "sufficiencyStall", () => runSufficiencyFollowupPass(stallReadings, records, root, {
    followupCmd: opts.sufficiencyFollowupCmd,
    followupTimeoutMs: opts.sufficiencyFollowupTimeoutMs,
    llmCommands: opts.llmCommands,
    spawnCap: opts.spawnCap,
    resourceGateArgv: opts.resourceGateArgv,
    halted,
    stallWindowMs: opts.sufficiencyStallWindowMs,
    roundIntervalMs: opts.roundIntervalMs,
    judgeWallclockMs: opts.sufficiencyTimeoutMs,
  }));

  // ⑨ CI run 载体采集（生产调用点）。⛔ 与上面各 pass 的关键差别：它**只写载体、不判定**
  // （判据是 AC-265，由 ① 的 gateCriterion 独立跑）——所以它不需要过 halt / 资源门，也不参与
  // 「本轮能不能翻状态」。⛔ 但它必须**每轮**留下一条读数：停采与「CI 真红」在载体上同形，
  // 而这条读数就是分界（硬规则 3b）。
  const ciRunsEnabled = goalCiRunsCollect(root, opts.ciRunsCollect);
  const ciT0 = Date.now();
  let ciRuns: CiRunsRoundReading;
  // ⚠️ 这里重新观察一次（⛔ 不用上面那个 `spawnStopped`）：⑨ 在 ⑥/⑥b 之后，停机可能在它们跑的时候才到。
  const ciStopped = stopRequested();
  if (ciStopped && !spawnStopped) noteStop("ciRuns", deferAfter("ciRuns"));
  if (ciStopped) {
    // 停机闸（gap-meta-routinestopcooperation）：⑨ 会 spawn `gh` + 走网络（生产实测 48s）。停机之后不
    // 发起 ⇒ 独立取值 `stopped`（⛔ 不与 `disabled`「配置关」/ `throttled`「节流跳过」同形）。
    ciRuns = {
      status: "stopped",
      ran: false,
      reason: "round observed a stop request at a phase boundary before the CI-run collection phase — collection is deferred to the next round",
      carrier: path.join(root, ".quay", "ci-runs.jsonl"),
      appended: 0,
      skipped: 0,
      attributed: 0,
      enriched: 0,
      logsFetched: 0,
      testFilesDerived: 0,
      warnings: [],
    };
  } else if (!ciRunsEnabled) {
    ciRuns = {
      status: "disabled",
      ran: false,
      reason: "drivers.yml kinds.goal.ci_runs_collect 未置位（或缺省 false）—— 本机不采集 CI 载体",
      carrier: path.join(root, ".quay", "ci-runs.jsonl"),
      appended: 0,
      skipped: 0,
      attributed: 0,
      enriched: 0,
      logsFetched: 0,
      testFilesDerived: 0,
      warnings: [],
    };
  } else {
    const throttleMs = goalCiRunsThrottleMs(root, opts.ciRunsThrottleMs);
    const fn = opts.ciRunsCollectFn ?? ((r: string, o: { throttleMs?: number }) => collectForRound(r, o));
    try {
      ciRuns = fn(root, { throttleMs });
    } catch (e) {
      // ⛔ 采集坏掉不得把整轮判失败（它是旁路读数）：折算成一条可区分的 error 读数。
      ciRuns = {
        status: "error",
        ran: false,
        reason: `采集抛错: ${e instanceof Error ? e.message : String(e)}`,
        carrier: path.join(root, ".quay", "ci-runs.jsonl"),
        appended: 0,
        skipped: 0,
        attributed: 0,
        enriched: 0,
        logsFetched: 0,
        testFilesDerived: 0,
        warnings: [],
      };
    }
  }
  clock.add("ciRuns", Date.now() - ciT0);

  const value: GoalRoundReadings = {
    goalCount: activeGoals.length,
    criterionCount: criteria.length,
    // 停机协作读数（gap-meta-routinestopcooperation）：null = 本轮没收到停机要求。
    stop: stopReading,
    // 阶段工时：数组身份与 `opts.phasesOut` 相同（调用方可以再补一段，见 `targetHealth`）。
    phases: clock.phases,
    criterionWorktrees,
    goalBranchBackfills,
    // ⑤c 目标级结论的处置（消费者的动作 + 升级对象 + 原样旁证）：每轮一条，⛔ 不是生产者的副本。
    goalOutcomeDisposition,
    criteria,
    acCarriers,
    phaseSplit,
    flips,
    closeBlocks,
    staleness,
    achievedFailing,
    frozenFailing,
    frozenRecheck,
    standingRecheck,
    gaps,
    // ⑤b 下一步投影（AC-935）：每 active GOAL 一行；`nextFacts` 是同一份数据的并列 fact。
    next,
    triage,
    activationBlocked,
    unreachableDrafts,
    spawned: spawnPass.spawned,
    llm_invoked: spawnPass.llmInvoked,
    gap_spawns: spawnPass.outcomes,
    sufficiency_stall: stallPass,
    ciRuns,
    // 立案台账：核对读数（上一轮 spawned 行的**结论**）与本轮写下的 spawned 行（**意图**）分开落。
    filing,
    filing_spawned: spawnPass.filing,
    // 立案节流（gap-goal-driver-filing-throttle）：本轮 per-AC 冷却/日上限的逐条读数。
    filing_throttled: spawnPass.throttle,
    // 立案死局（gap-meta-reconcilegoalfiling）：连续因去重空手的 AC、谁挡的、下一步归谁——逐条可读。
    filing_deadends: spawnPass.deadEnds,
    // 请求队列（gap-goal-request-queue）：本轮消费 `submitted` 行写下的终态读数。
    requests,
  };
  // ⑥c 缺口可见性 fact（gap-goal-driver-computed-gaps-never-surfaced-as-a-round-fact）：`gaps` 在 ⑤ 算出后
  // 此前只喂 `runGapSpawnPass`，本 fact 把它（非安静态子集）落进轮记录 ⇒ 「哪条 AC 卡在 workable /
  // world-gated 没人管」当场可查；`value.routed` 另行带出 world-gated 的**复读路由留痕**（值在等哪个
  // 生产载体、去向是 round-gate-reread——本任务 AC 之一）。⛔ 单向派生、⛔ 不改任何 spawn/flip 判定
  // （spawn 读的仍是原 gaps）。
  const gapFacts = [gapViewFact(gaps, null, records)];
  // ⑤b 的 fact：与 `value.next` 同一份数组（同一轮同一份来源，⛔ 不可能互相漂移）。分母 = 本轮 active GOAL
  // 数（即投影的输入作用域），使「每个 active GOAL 恰好一行」当场可核。
  const nextFacts = [goalNextFact(next, null, activeGoals.length)];
  // ── 停机截断的轮（gap-meta-routinestopcooperation）──────────────────────────────────────────────
  // ⛔ `state` 绝不取 `verified`：这一轮**没有跑满**，把它读成「检查过且合格」正是硬规则 3b 禁止的
  // 同形。⛔ 也不取 `failed`：例程没有失败（AC-950 的判据把 `failed` 的轮判成红——那会让一次自刷新
  // 把活性读数打红，恰恰是本任务要消灭的形态）。⇒ `not-evaluated` + 一条**不以下游取词开头**的 reason
  // （`stopped-mid-round` 那条取词表示「调用方放弃等待、例程读数全丢」，与本条是两件事；见 `value.stop`）。
  if (stopReading !== null) {
    // 被截断的判据条数在这里**一次算出**（应 gate 总数 − 真 gate 过的条数），⛔ 不在三处离开点各自自增。
    stopReading.criteriaDeferred = Math.max(0, totalGateable - gatedCount);
    return {
      fact: {
        name: "goal-ring",
        value,
        state: "not-evaluated",
        reason:
          `round completed at a stop boundary: ${criteria.length} criteria gated, ${flips.length} flip(s); ` +
          `stop observed at phase ${stopReading.phase} — deferred: [${stopReading.deferred.join(",")}]` +
          (stopReading.criteriaDeferred > 0 ? `, criteria deferred: ${stopReading.criteriaDeferred}` : "") +
          ` (gaps + goal-next still computed for this round; ⛔ not a verified round)`,
      },
      sufficiencyFacts,
      objectiveFacts,
      gapFacts,
      nextFacts,
    };
  }
  if (staleness === null) {
    return {
      fact: {
        name: "goal-ring",
        value,
        state: "not-evaluated",
        reason: `${criteria.length} criteria gated, ${flips.length} flip(s); staleness check unreadable`,
      },
      sufficiencyFacts,
      objectiveFacts,
      // ⚠️ 本路径上 gaps **已算出**（staleness 读不到不影响 ⑤）⇒ 照常落痕（⛔ 不因旁路读数坏掉而丢弃它）。
      gapFacts,
      // 同理：投影只依赖 ⑤ 的输出，旁路读数坏掉不影响它 ⇒ 照常落痕。
      nextFacts,
    };
  }
  return {
    fact: {
      name: "goal-ring",
      value,
      state: "verified",
      reason:
        `${criteria.length} criteria gated, ${flips.length} flip(s): ` +
        `fresh=${staleness.fresh.length} stale=${staleness.stale.length} notEvaluated=${staleness.notEvaluated.length} divergent=${staleness.divergent.length} ` +
        // `?` = 本轮停机没跑这条读数；`cause` 非 null = 跑了但没读成（⛔ 两者不同形，硬规则 3b）。
        `achievedButFailing=${achievedFailing ? achievedFailing.achievedButFailing.length : "?"} ` +
        `achievedFailingCause=${achievedFailing ? (achievedFailing.cause ?? "-") : "?"} ` +
        `closeBlocked=${closeBlocks.filter((b) => b.verdict === "blocked-failing-ac").length} ` +
        `closeNotEvaluated=${closeBlocks.filter((b) => b.verdict === "not-evaluated").length} ` +
        // branch 半边两个取值（⛔ 不折成一个）：`unmerged` = 分支在且没并入、`absent` = 分支不在且从没并入。
        // ⚠️ 后两个是本次补的：`blocked-unmerged-branch` 加进来时这一行没同步（同一条 5b 遗漏），
        // 一行读数漏掉两个取值 ⇒ 拦截发生了却在日志里读不出来。
        `closeUnmergedBranch=${closeBlocks.filter((b) => b.verdict === "blocked-unmerged-branch").length} ` +
        `closeBranchAbsent=${closeBlocks.filter((b) => b.verdict === "blocked-branch-absent").length} ` +
        // 冻结域轮转（pass 1c）：`-` = 读不到；`0/0` = 本轮无合格对象（未到 minAge，正常）。
        `frozenSweep=${frozenSweep === null ? "-" : `${frozenSweep.ran.length}/${frozenSweep.eligible}`} ` +
        // ⑧b 激活阻塞（gap-meta-writegoalstatus）：被能力闸拒绝的 draft AC 数。⛔ 加进这一行不是陪衬——
        // 拦截发生了却在轮记录的一行摘要里读不出来，正是 `closeUnmergedBranch` 那次 5b 遗漏的形态。
        `activationBlocked=${activationBlocked.length} ` +
        // ⑤c 目标级处置（gap-meta-goaloutcomedispositionconsumer）：`<action>(<goal>/<verdict>)`。
        // ⛔ 不是陪衬：一条 needs-human 升级发生了却在这一行里读不出来，就正是本任务要消灭的
        // 「结论被写下来又被丢掉」的形态（同 `activationBlocked` 那次 5b 遗漏）。没读成时是
        // `not-evaluated:<具名拒因>`，⛔ 不折成一个「无需动作」的取值（硬规则 3b）。
        `goalOutcome=${goalOutcomeDisposition.action === "not-evaluated" ? `not-evaluated:${goalOutcomeDisposition.cause ?? "unknown"}` : `${goalOutcomeDisposition.action}(${goalOutcomeDisposition.goal ?? "?"}/${goalOutcomeDisposition.verdict ?? "?"})`} ` +
        // 立案台账（gap-goal-driver-filing-ledger）：`terminal/open` = 本轮写终态条数 / 仍 open 的行数；
        // 没核对成 ⇒ `-`（⛔ 不折成 0——读不到与「核过且零 open」同形正是硬规则 3b 禁止的）。
        `filing=${filing.evaluated ? `${filing.appended}/${filing.openAfter}` : "-"} ` +
        `filingSpawned=${spawnPass.filing.appended} ` +
        // 立案节流（gap-goal-driver-filing-throttle）：`/候选数` + 逐条成因（`cooldown=1 daily-cap=1`）。
        // ⛔ 没判成 ⇒ `-`（不折成 0——「读不到台账」与「判过且零条被节流」同形正是硬规则 3b 禁止的）。
        `filing-throttled=${spawnPass.throttle.evaluated ? `${spawnPass.throttle.throttled.length}/${spawnPass.throttle.candidates}` : "-"}` +
        (spawnPass.throttle.throttled.length > 0 ? `(${throttleSummary(spawnPass.throttle)})` : "") + " " +
        // ⑨ CI run 采集：`ok(a+b+c)` = 追加 a / 补全 b / 归因 c；其余态逐字带出 status（⛔ 不折成一个布尔）。
        `ciRuns=${ciRuns.status}` +
        (ciRuns.status === "ok"
          ? `(appended=${ciRuns.appended},enriched=${ciRuns.enriched},attributed=${ciRuns.attributed},logs=${ciRuns.logsFetched})`
          : `(${ciRuns.reason})`),
    },
    sufficiencyFacts,
    objectiveFacts,
    gapFacts,
    nextFacts,
  };
}

// ── 被驱动系统的外部视角（gap-goal-driver-blind-to-driven-system-health）──────────────────────
//
// 症状（2026-09-12 实测）：本 driver 连续跑 6 天 / 5308 轮，每轮只产出两条 fact
// （goal-ring + goal-sufficiency）——**全部是内省读数**。它驱动的那个系统（目标项目）在同一时段
// 两小时内 fan-in 失败 9 次（ff 5 / scoped-gate 3 / merge-develop 1），其中一轮 277 秒全量 suite
// 全绿、唯独最后一步 ff 因主检出工作树不干净失败 ⇒ 任务判 exited-not-landed、suite 白烧，
// 而本 driver **对此全程无感**，直到人来问。
//
// ⛔ 这不是「goal-driver 坏了」：它的职责是「评判据 + 判充分性」，它做到了且很勤。缺的是**外部视角**
// ——「我驱动的那个系统还好吗」。本节补的就是那条：一组针对**目标项目**的直接量读数，作为一条
// **并列的 fact**（name="goal-target-health"）落进同一份轮记录。
//
// ⛔ **职责边界（人 2026-09-07 DIR-131，2026-09-12 补充裁定见下）**：goal 侧**不得以本仓自身的
// task 落地类载体为输入**——「创建 task 之后到落地的全过程」归 promotion/worker 机制。受禁载体的
// **清单与判据只有一个正本**：`plugin/scripts/goal-driver-task-boundary-check.ts` 的 Detector 3
// （⛔ 不在本注释里复制一份——复制出来的清单就是下一个漂移源）。
//
// **2026-09-12 补充裁定（DIR-131 AC6 口径澄清，三选一之①）**：「读外部被驱动系统」与「读本仓自身
// 落地率」是两件事，前者不构成 DIR-131 的反例形态——它不驱动/佐证本仓任何 task 的判定（AC2），
// 只是把**目标项目自己的** fan-in 失败分布如实报出来。Detector 3 据此新增一个**结构性**豁免：
// 仅当 fan-in/落地率类 token 同时满足①落在 `DIR-131-TARGET-PROBE-BEGIN`/`-END` 精确配对的标记
// 之间、②落在字符串/模板字面量内部（`str[i]===1`，即"载荷即数据"而非本文件自身执行代码）时豁免；
// 标记不配对 ⇒ 不豁免任何位置（fail-closed）。本文件下方 `HEALTH_PROBE_SCRIPT` 的探针载荷——一段
// 经 stdin 送到**目标机**用 `node -` 执行、只认 `process.argv[2]`（目标根）为输入的自足脚本字符串
// ——就落在该标记范围内：它读的是 `<目标根>/.quay/fan-in-step-trace.jsonl`，⛔ 不是本仓的同名文件。
// 未落在标记内的 fan-in/落地率引用（如本仓自身逻辑里直接拼 `.quay/fan-in-step-trace.jsonl` 这类
// 裸字面量）仍然 RED——那才是 DIR-131 原裁定要挡的形态，本次澄清没有放宽它。
//
// 四条设计约束（各自对应一条 AC）：
//   ① 能取假（AC1）：三条 categorical、无阈值的信号 —— `not-driving`（目标项目零个 driver 进程）、
//      `plugin-version-mismatch`（配置形状落后于交付物，均非落地指标）、以及 `fan-in-failing`
//      （**目标项目自己的** fan-in 窗口内有 `ok:false` 步骤——读的是外部系统，不是本仓）。各态均有
//      真实读数对照。
//   ② 不阻塞（AC2）：本读数**不参与任何判定** —— `goalFlipDecision` 的输入里没有它。本函数在
//      `runGoalRound` **之外**被调用（⛔ 不改 `runGoalRound`、⛔ 不改 `goalFlipDecision` 的签名与语义），
//      且 fact.state 只取 verified / not-evaluated（⛔ 不取 failed ⇒ 不会把本轮标成失败）。
//   ③ 未评估可区分（AC3）：目标项目不可达 / 关键载体缺失 / 探针输出读不懂 ⇒ `verdict="not-evaluated"`
//      ∧ `signals === null`（⛔ 不是 []）∧ `cause` 取枚举值（⛔ 不与 healthy 同形，硬规则 3b）。
//   ④ 边界机械化（DIR-131）：读的始终是目标项目自己的载体，⛔ 从不读本仓 `.quay/fan-in-step-trace.jsonl`
//      ——`goal-driver-task-boundary-check.ts` 的双向负控制核对这一点（标记内豁免 / 标记外仍红）。
//
// 直接量 vs 代理量（硬规则 4b）：`driverProcesses.count` 与 `roundRecords.newestAgeSec` 都是**读数**，
// ⛔ **不进 verdict** —— 进程存在 ≠ 在干活（4b 实证：pane 一直在而 tick 停 21 分钟），而把「round 记录
// 多久没更新」判成红需要一个活性阈值，其成本结构未测（硬规则 4 推论：成本结构未知前不设数值阈值）。
// ⇒ 活性单独成 categorical 字段 `liveness`（driving / idle / unknown），与 verdict 并列，
// ⛔ 不把两件事压进同一个词（那样必然丢掉一个）。
//
// 传输：探针脚本经 **stdin** 送达目标机的 node（`node - <root> <carrier...>`），本地与远端同一份载荷。
// ⛔ 这是刻意的：目标项目安装的 quay 版本可能**落后于**本仓（正是本 fact 要报的 AC4 缺陷之一），
// 故探针**绝不能**依赖目标机上存在任何本项目文件——它必须自足（只用 node 内置 fs/path/child_process）。
//
// ⛔ 本节（BEGIN/END 之间）整体豁免 goal-driver-task-boundary-check.ts Detector 3 的 fan-in/落地率
// token 扫描：这里的每一处 fan-in 引用（探针载荷、carrier 名单、not-evaluated 成因、signals 词表、
// 人读摘要）都描述**目标项目自己的** fan-in-step-trace.jsonl（探针只读 `<目标根>/.quay/…`，
// `root = process.argv[2]`——⛔ 从不是本仓 process.cwd() 下的同名文件），不构成 DIR-131 禁止的
// 「以本仓落地率为输入」。豁免要求 BEGIN/END 是【各自独占一行】的精确配对标记且**恰好一对**——
// 标记数目不对/顺序颠倒 ⇒ 不豁免任何位置（fail-closed，见该检查器 `exemptSpans` 的实现与其双向
// 负控制）。

/** 本 fact 的名字（与 goal-ring / goal-sufficiency 并列落进同一份轮记录）。
 *  ⚠️ 它是一条**旁路读数**：不参与本轮任何判定（AC2：`goalFlipDecision` 看不到它）。因此轮终态读方
 *  也不得让它的 `state` 决定整轮终态——读侧登记的正本是 `driver-carrier-readings.ts` 的
 *  `BYPASS_FACT_NAMES`（⛔ 不在此处复制一份名册；**改名必须同步登记**，`plugin/test/meta-driver.test.mjs`
 *  有一条 pin 断言核对这两处一致。缺陷现场 → `tasks/gap-meta-targethealthfact.md`：未登记时 goal 轮
 *  因本 fact 恒 `not-evaluated` 而结构上永远读不成 `verified`，连续失败轮数只能单调上升）。 */
// DIR-131-TARGET-PROBE-BEGIN
export const TARGET_HEALTH_FACT_NAME = "goal-target-health";

/** 探针 spawn 的 wall-clock 上限（毫秒）。结构：ssh ConnectTimeout(8s) + 目标机本地读几个小文件 +
 *  一次 `ps`（自带 10s 上限）⇒ 20s 为最坏路径留 2x 余量。⛔ 必须有界：探针挂死会让整条例程撞
 *  caller 侧看门狗（30min）而被整轮丢弃——那才是真正的阻塞（AC2 的反面）。 */
export const HEALTH_PROBE_TIMEOUT_MS = 20_000;

/** ssh 传输的连接超时（秒）。⛔ 禁用 `BatchMode=yes` 之外的交互：目标机不可达时必须快速失败成
 *  not-evaluated，而不是挂在那里等人输密码。 */
export const HEALTH_SSH_CONNECT_TIMEOUT_SEC = 8;

/** verdict 相关的**关键载体**（缺失 ⇒ not-evaluated，⛔ 不与「零信号」同形，硬规则 3b）：
 *  `verification-round.jsonl` = 被驱动系统**跑过一轮复验**的最小痕迹。从未跑过复验的系统不能被判成
 *  「健康」——它是「这个项目真的在被驱动过」的**结构性**痕迹，不是落地率/积压/恢复类指标。
 *  `fan-in-step-trace.jsonl` = `fan-in-failing` 信号的**唯一**来源（**目标项目自己的**那一份，⛔ 不是
 *  本仓同名文件——见头注 2026-09-12 补充裁定）；缺了它「窗口内零失败」不可知，⛔ 不能与「零失败」同形。 */
export const HEALTH_REQUIRED_CARRIERS: readonly string[] = ["verification-round.jsonl", "fan-in-step-trace.jsonl"];

/** 仅作**存在性读数**的载体（⛔ 不进 verdict）：缺了只记 `present:false`，不影响判定。 */
export const HEALTH_OBSERVED_CARRIERS: readonly string[] = [
  "worker-outcome.jsonl",
  "promotion-outcome.jsonl",
  "gate-events.jsonl",
];

/** `fan-in-failing` 信号窗口缺省（秒）：**由实测导出，⛔ 非拍脑袋**——任务立案读数即「两小时内
 *  fan-in 失败 9 次」（本 driver 6 天 5308 轮一无所知的那个窗口）。改窗口 = 改作用域，不是改阈值。 */
export const HEALTH_WINDOW_SEC_DEFAULT = 7200;

/** 探针读**目标项目自己的** `fan-in-step-trace.jsonl` 时只取**尾部窗口**的字节上限（1 MiB）。
 *  ⛔ 是全量的有界近似：超限时截断并置 `traceTruncated:true`（读数自曝其截断，⛔ 不静默），
 *  且丢掉被截断的首行。 */
export const HEALTH_MAX_TRACE_BYTES = 1 << 20;

/** 探针载荷（JS 源文，经 stdin 送 `node -`）。⛔ 只用 node 内置模块、⛔ 不 require 任何项目文件
 *  ——目标机的 quay 安装版本可能落后（这正是 AC4 要报的缺陷），依赖它就会「读不懂输入 ⇒ 返回
 *  与合格同形的值」（硬规则 3b）。输出**单行 JSON**；⛔ 探针自身对「根不存在」也 exit 0（那是一个
 *  读数，不是传输失败）——传输失败由 call 侧的 exit code 承载，两者必须可分。
 *  ⛔ 以下字符串字面量是发往**目标机**执行的载荷——它读的是 `<目标根>/.quay/…`
 *  （`root = process.argv[2]`），⛔ 不是本文件所在进程对本仓 `.quay/` 的读取（本节头注的豁免范围
 *  覆盖本段）。 */
export const HEALTH_PROBE_SCRIPT = `
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const root = process.argv[2] || '';
const carrierNames = process.argv.slice(3);
const nowMs = Date.now();
const out = {
  probeVersion: 2, root: root, rootPresent: false, nowMs: nowMs,
  roundRecords: [], driverProcesses: null,
  initStatePresent: false, initStateMode: 'unknown', initStatePluginVersion: null,
  initStateLaidAt: null, initStateAgeSec: null,
  carriers: {}, fanInSteps: null, traceTruncated: false, fanInParseErrors: 0,
};
const q = path.join(root, '.quay');
try { out.rootPresent = fs.statSync(root).isDirectory(); } catch (e) { out.rootPresent = false; }
for (const name of carrierNames) {
  try { out.carriers[name] = fs.existsSync(path.join(q, name)); } catch (e) { out.carriers[name] = null; }
}
if (out.rootPresent) {
  try {
    for (const f of fs.readdirSync(q)) {
      if (!/-round\\.jsonl$/.test(f)) continue; // ⛔ 含 verification-round.jsonl —— 故读数里点名最新文件名（见 roundRecords）
      try {
        const st = fs.statSync(path.join(q, f));
        out.roundRecords.push({ rel: '.quay/' + f, mtimeMs: st.mtimeMs, bytes: st.size });
      } catch (e) {}
    }
  } catch (e) {}
  out.roundRecords.sort(function (a, b) { return b.mtimeMs - a.mtimeMs; });
  // 项目指引链接 <root>/.quay/plugin —— 版本从链接**目标自己**的 plugin.json 派生，龄从**链接本身**的
  // lstat mtime 派生（⛔ 不跟随链接：跟随会把目标目录的 mtime 当成「上次 init 的时刻」，那是另一个量）。
  // ⚠️ 链接**不存在** = 'retired'（缺省是正常态；退役正本见 driver-runtime.ts 的
  // PointerReadingState，⛔ 不在本文件重复日期/版本）；**在但读不懂** = 'unreadable'（不是符号链接 /
  // 悬空 / 目标无 plugin.json）。⛔ 用布尔 present 把两者压成一态正是本任务修的缺陷（硬规则 3b）。
  // 路径拼成完整三段 <root>/.quay/plugin（⛔ 不写成 q 变量后接 plugin 名字的两参拼法：那正是
  // kernel-sibling-resolution-check 的 DRIVER-SCOPE 判定所报的缺陷**形**——「把 quay 自己的
  // plugin/ 树锚在 target root」的拼法恰是 <rootVar> 后紧跟第 2 段 plugin。本探针是**发往目标机
  // 执行的自包含载荷**（⛔ 不 require 任何项目文件），只能自己拼目标侧路径、无法经 Layer 0 取值；
  // 三段形与 driver-runtime 的 pointerReading 同形，按位置判定（硬规则 2）不是缺陷形）。
  const linkPath = path.join(root, '.quay', 'plugin');
  try {
    const lst = fs.lstatSync(linkPath);
    out.initStatePresent = true;
    out.initStateMode = 'unreadable'; // 先假设读不懂；只有真读出 version 才升为 'present'
    out.initStateLaidAt = lst.mtimeMs / 1000;
    out.initStateAgeSec = Math.max(0, Math.round(nowMs / 1000 - lst.mtimeMs / 1000));
  } catch (e) {
    out.initStatePresent = false;
    out.initStateMode = 'retired';
  }
  if (out.initStatePresent) {
    try {
      const pj = JSON.parse(fs.readFileSync(path.join(linkPath, '.claude-plugin', 'plugin.json'), 'utf8'));
      if (pj && typeof pj.version === 'string' && pj.version.length > 0) {
        out.initStatePluginVersion = pj.version;
        out.initStateMode = 'present';
      }
    } catch (e) {}
  }
  const tracePath = path.join(q, 'fan-in-step-trace.jsonl'); // 目标项目自己的载体，⛔ 不是本仓同名文件
  try {
    const st = fs.statSync(tracePath);
    let text;
    if (st.size > ${HEALTH_MAX_TRACE_BYTES}) {
      const fd = fs.openSync(tracePath, 'r');
      const buf = Buffer.alloc(${HEALTH_MAX_TRACE_BYTES});
      fs.readSync(fd, buf, 0, ${HEALTH_MAX_TRACE_BYTES}, st.size - ${HEALTH_MAX_TRACE_BYTES});
      fs.closeSync(fd);
      text = buf.toString('utf8');
      out.traceTruncated = true;
      const nl = text.indexOf('\\n');
      if (nl >= 0) text = text.slice(nl + 1);
    } else {
      text = fs.readFileSync(tracePath, 'utf8');
    }
    const rows = [];
    for (const line of text.split('\\n')) {
      if (!line.trim()) continue;
      let r;
      try { r = JSON.parse(line); } catch (e) { out.fanInParseErrors += 1; continue; } // ⛔ 静默丢弃 = 把「读不懂」伪装成「零失败」
      if (!r || r.event !== 'step-end') continue;
      rows.push({
        step: typeof r.step === 'string' ? r.step : null,
        task: typeof r.task === 'string' ? r.task : null,
        epoch: typeof r.epoch === 'number' ? r.epoch : null,
        ok: typeof r.ok === 'boolean' ? r.ok : null,
      });
    }
    out.fanInSteps = rows;
  } catch (e) { out.fanInSteps = null; }
  try {
    const ps = execSync('ps -eo pid=,args=', { encoding: 'utf8', maxBuffer: 16777216, timeout: 10000 });
    const hit = [];
    for (const line of ps.split('\\n')) {
      if (line.indexOf('--root ' + root) < 0) continue;
      if (!/(?:^|[\\s\\/])(?:promotion|worker|goal|meta|quality|outer)-driver\\.(?:js|ts)|(?:^|[\\s\\/])driver-runtime\\.(?:js|ts)/.test(line)) continue;
      hit.push(line.trim().slice(0, 200));
    }
    out.driverProcesses = { count: hit.length, samples: hit.slice(0, 3) };
  } catch (e) { out.driverProcesses = null; }
}
process.stdout.write(JSON.stringify(out) + '\\n');
`;

/** 健康度三态词表（⛔ 加态即改判据集合，同 GoalCloseBlockVerdict 的接法）：
 *  healthy        探针可达 ∧ 关键载体齐全 ∧ 窗口内零失败；
 *  unhealthy      探针可达 ∧ 关键载体齐全 ∧ 窗口内 ≥1 个 `ok:false` 步骤（成因在 failedByStep）；
 *  not-evaluated  探针跑不成 / 目标根不存在 / 关键载体缺失 / 输出读不懂（成因在 cause，⛔ 不返回 0）。 */
export type TargetHealthVerdict = "healthy" | "unhealthy" | "not-evaluated";

/** not-evaluated 的成因（⛔ 枚举而非自由文本；detail 另置 causeDetail）：
 *  no-target-configured  未声明目标项目（drivers.yml 无 target_root 且无 CLI 覆盖）⇒ 本读数无从谈起；
 *  probe-failed          探针命令非零退出 / spawn 失败（含 ssh 连不上、目标机无 node）——环境问题；
 *  probe-unparseable     探针 exit 0 但 stdout 不是本探针的 JSON 形态（版本漂移 / 被别的东西顶替）；
 *  target-root-absent    探针跑通但目标根在目标机上不存在（路径错 / 项目被删）；
 *  carrier-missing       关键载体缺失（枚举在 causeDetail）——「没跑过」不得与「零信号」同形；
 *  process-list-unreadable 进程表读不到（`ps` 不可用 / 被沙箱挡）⇒ 「有没有 driver 在跑」不可知
 *                        ——⛔ 不可知不得回落成「在跑」（硬规则 3b：读不懂不得与合格同形）；
 *  plugin-link-unreadable 目标项目的 `.quay/plugin` **在但读不懂**（不是符号链接 / 悬空 / 目标无
 *                        plugin.json 或 JSON 坏）⇒ 链接目标版本与本 fact 的陈旧度都无从谈起。
 *                        ⛔ 链接**不存在**不是这个成因：那是 `retired`（已退役，缺省是正常态；
 *                        正本见 driver-runtime.ts 的 PointerReadingState）；
 *  trace-unreadable      **目标项目自己的** `fan-in-step-trace.jsonl` 在、但读不出来（权限 / I/O /
 *                        它其实是个目录）——⛔ 与「零失败」不同形；
 *  trace-unparseable     该载体读出来了、但其中有**读不懂的行**（JSON 坏 / 缺 epoch / ok 非布尔）
 *                        ——⛔ 静默丢弃坏行会让「读不懂」伪装成「零失败」（硬规则 3b）;
 *  trace-truncated       尾部窗口被 1 MiB 上限截断且窗口起点未被覆盖 ⇒ 「零失败」是**下界**不是事实
 *                        （截断时**有**失败仍报 unhealthy —— 那一半是可取假的真结论）。 */
export type TargetHealthCause =
  | "no-target-configured"
  | "probe-failed"
  | "probe-unparseable"
  | "target-root-absent"
  | "carrier-missing"
  | "process-list-unreadable"
  | "plugin-link-unreadable"
  | "trace-unreadable"
  | "trace-unparseable"
  | "trace-truncated";

/** 目标项目绑定（drivers.yml `kinds.goal.target_host` / `target_root`，CLI 可覆盖）。
 *  `host === null` ⇒ 目标根在**本机**（直接本地读）；`root === null` ⇒ 未声明目标（读数 not-evaluated）。 */
export interface TargetBinding {
  host: string | null;
  root: string | null;
}

/** 探针输出（目标机侧读出的**原始**读数；字段名即探针脚本的键，⛔ 不在这里重命名）。 */
export interface TargetProbeReading {
  probeVersion: number;
  root: string;
  rootPresent: boolean;
  nowMs: number;
  roundRecords: Array<{ rel: string; mtimeMs: number; bytes: number }>;
  driverProcesses: { count: number; samples: string[] } | null;
  initStatePresent: boolean;
  /** 项目指引链接的三态（⛔ 布尔会把「已退役」与「读不懂」压成一态）：
   *  `present` 路径在、是符号链接、目标 plugin.json 的 version 读出来了；
   *  `retired` 路径**不存在** —— 已退役（缺省是正常态；正本见 driver-runtime.ts 的
   *            `PointerReadingState`，⛔ 不在本文件重复日期/版本）；
   *  `unreadable` 路径在但读不懂（不是符号链接 / 悬空 / 目标无 plugin.json 或 JSON 坏）；
   *  `unknown` 探针没给出该读数（旧载荷 / 形态不全）—— 消费方必须 fail-closed 到 not-evaluated。 */
  initStateMode: "present" | "retired" | "unreadable" | "unknown";
  initStatePluginVersion: string | null;
  /** `.quay/plugin` 链接的 lstat mtime（epoch 秒）与其龄（秒）——版本读数**必须带陈旧度**：
   *  不带龄的版本读数分不清「刚 init 过」与「装了一个月没更新」（同盘上任何快照读数的纪律）。 */
  initStateLaidAt: number | null;
  initStateAgeSec: number | null;
  carriers: Record<string, boolean | null>;
  /** 窗口内 fan-in 步骤（源：**目标项目自己的** `fan-in-step-trace.jsonl`，只算 `step-end` 行）。
   *  ⛔ 探针读不到该载体 ⇒ null（不是 []，硬规则 3b）。 */
  fanInSteps: Array<{ step: string | null; task: string | null; epoch: number | null; ok: boolean | null }> | null;
  /** 尾部窗口是否被 `HEALTH_MAX_TRACE_BYTES` 截断。 */
  traceTruncated: boolean;
  /** 尾部窗口里 JSON 坏掉的行数（⛔ 探针自己计数，不静默丢弃——硬规则 3b）。 */
  fanInParseErrors: number;
}

/** `goal-target-health` 的 fact.value（全部是直接量；每个字段的来源见各字段注释）。
 *  ⛔ 三态：`verdict` 独立取值，且 not-evaluated 时 `signals === null`（⛔ 不是 []）——两者都不可省。 */
export interface TargetHealthReading {
  target: { host: string | null; root: string | null };
  verdict: TargetHealthVerdict;
  /** verdict==="not-evaluated" 时非 null（枚举）；healthy/unhealthy 恒 null（无成因可言）。 */
  cause: TargetHealthCause | null;
  causeDetail: string[];
  /** 活性读数（categorical，⛔ 不进 verdict，见本节头注）：从 `ps` 里数「cmdline 含 `--root <目标根>`
   *  且匹配 `<kind>-driver.js|ts` / `driver-runtime.js|ts`」的进程。`unknown` = ps 读不到
   *  （⛔ 与「零个进程」不同形）。 */
  liveness: { state: "driving" | "idle" | "unknown"; count: number | null; samples: string[] };
  /** 目标项目的 round 类心跳载体（`<目标根>/.quay/*-round.jsonl`，含 `verification-round.jsonl`）：
   *  条数 + 最新一条的**文件名与龄**（秒）。⛔ 点名文件是必要的——只报「最新龄」会把「driver 在跳」
   *  与「只有复验轮在写」读成同一个数（硬规则 4b：别用代理量代替直接量）。
   *  ⛔ 纯读数（不进 verdict）：龄的阈值成本结构未测（硬规则 4 推论）。 */
  roundRecords: { count: number; newestRel: string | null; newestAgeSec: number | null } | null;
  /** verdict 的**可取假信号**清单（枚举，⛔ 不是布尔）。每条都是 categorical、不依赖任何阈值：
   *  - `not-driving`          目标项目**零个** driver 进程（进程表可读 ⇒ 这个 0 是真读数；
   *                           「进程停了」与「在跑但慢」是两件事，本条只报前者）。
   *  - `plugin-version-mismatch` 目标配置形状版本 ≠ 交付物版本（AC4 的机械可检读数）。
   *  - `fan-in-failing`       窗口内**目标项目自己的** fan-in 步骤有 `ok:false`（`fanIn.failed>0`；
   *                           读的是 `<目标根>/.quay/fan-in-step-trace.jsonl`，⛔ 不是本仓同名文件）。
   *  ⛔ 陈旧度（round 记录龄 / 安装龄）**不进 signals** —— 判它「太老」需要一个活性阈值，其成本结构
   *  未测（硬规则 4 推论：成本结构未知前不设数值阈值）。它们是读数，不是判据。
   *  ⛔ 本清单**不含任何本仓自身**的 task 落地指标——人 2026-09-07 DIR-131 裁定禁的是「goal 侧以
   *  **本仓**落地率为输入」；`fan-in-failing` 读的是**目标项目自己**的载体、不驱动/佐证本仓任何
   *  task 判定（AC2），2026-09-12 补充裁定把两者在 `goal-driver-task-boundary-check.ts` Detector 3
   *  里分开豁免（见本节头注 `DIR-131-TARGET-PROBE-BEGIN`）。 */
  signals: string[];
  /** 逐条 verdict 输入当时的**可读性**快照（三条 verdict 输入：进程表、配置形状、fan-in 载体）。
   *  ⛔ not-evaluated 时恒 null（与 `signals` 同步）。它与 `cause` 冗余但**独立可得**：消费方拿到的是
   *  一条 fact 的**自描述**——「这个 healthy 是在三条输入都读到的情况下给的」不必反查 cause 枚举就能确认。
   *  `initStateReadable` 对 `retired` 也是 true —— 「链接已退役」是一个**读到了**的结论（缺省是正常
   *  态），⛔ 不是「读不到」；只有 `unreadable`/`unknown` 才不可读（那两态在下面已 fail-closed）。 */
  signalScope: { livenessReadable: boolean; initStateReadable: boolean; fanInReadable: boolean } | null;
  /** 窗口内 fan-in 步骤成败（源：**目标项目自己的** `<目标根>/.quay/fan-in-step-trace.jsonl`，只算
   *  `step-end` 行——⛔ 不是本仓的同名文件）。⛔ not-evaluated 时恒 null（不与 `failed:0` 同形）。 */
  fanIn: {
    windowSec: number;
    steps: number;
    ok: number;
    failed: number;
    failedByStep: Record<string, number>;
    failedTasks: string[];
    /** 窗口外 / 字段残缺（无 epoch / 非布尔 ok）而被跳过的行数——⛔ 静默丢弃不可取。 */
    skipped: number;
    truncated: boolean;
    /** 窗口起点是否确被读到（`truncated:false` 恒 true）。false ⇒ `failed` 只是**下界**，此时
     *  `failed:0` 不足以判 healthy（⛔ 与「查过且零失败」同形，硬规则 3b）。 */
    windowFullyCovered: boolean;
  } | null;
  /** AC4：目标项目指引链接版本（`.quay/plugin` 目标的 plugin.json version）与
   *  **交付物** plugin 版本（本仓 `plugin/.claude-plugin/plugin.json`，即 quay-init 写入该字段的同源）
   *  并排出现；`equal === false` 即「目标项目装的 quay 已落后于当前交付物」的机械可检读数。
   *  `targetAgeSec` = 该配置形状的龄（陈旧度）——版本不等时它区分「一分钟前刚补跑过」与「一个月没更新」。
   *  ⛔ 任一侧读不到 ⇒ `equal:null`（⛔ 不与 true 同形，硬规则 3b）。 */
  pluginVersion: {
    target: string | null;
    delivered: string | null;
    equal: boolean | null;
    initStatePresent: boolean | null;
    /** 链接三态（⛔ 布尔压两态）：`present` 读出了版本 / `retired` 已退役（缺省是正常态）/
     *  `unreadable` 在但读不懂 / `unknown` 没探测。⛔ `retired` 与 `unreadable` 不同形（硬规则 3b）。 */
    initStateMode: "present" | "retired" | "unreadable" | "unknown";
    targetAgeSec: number | null;
  };
  /** 逐条关键载体的存在性（required=true 的那几条缺失 ⇒ verdict not-evaluated）。⛔ null = 未探测。 */
  carriers: Array<{ rel: string; present: boolean | null; required: boolean }> | null;
}

/** 读 drivers.yml 的 `kinds.goal.target_host` / `target_root`（就地解析，接法同 goalSpawnCap；
 *  本任务 Touches 不含 driver-config.ts）。缺省/空串 ⇒ null（= 未声明目标 / 目标在本机）。 */
export function declaredTargetBinding(root: string): TargetBinding {
  try {
    // ⚠️ 基准是 **workspace root**（经 DRIVERS_CONFIG_REL 单一真相源）：被驱动系统的绑定是【该项目】
    // 的声明，⛔ 不是 kernel 出厂配置——若锚到 kernel，每个第三方项目都会拿 quay 自己的
    // target_host（如 ad-arm1）去 ssh，即「测试缝/第三方静默打到另一个生产目标上」（下方 resolveTargetBinding
    // 的整体性覆盖注释讲的正是这个形态）。第三方项目未声明 ⇒ {null,null} = 未声明目标（诚实读数）。
    const text = fs.readFileSync(path.join(root, DRIVERS_CONFIG_REL), "utf8");
    const parsed = parseYaml(text) as { kinds?: { goal?: { target_host?: unknown; target_root?: unknown } } } | null;
    const g = parsed?.kinds?.goal;
    const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
    return { host: str(g?.target_host), root: str(g?.target_root) };
  } catch {
    return { host: null, root: null };
  }
}

/** 目标项目绑定的单一解析点：显式（CLI/测试缝）优先 → drivers.yml → 未声明。
 *
 *  ⛔ **覆盖是整体性的，不与 drivers.yml 逐键混搭**：只要显式给了 `host` 或 `root` 之一，整个绑定就
 *  取自显式值（未给的那一半 = null）。理由是安全性而非省事——逐键混搭会让「只指定 root 到本机夹具」
 *  变成「拿 drivers.yml 里的 host 去 ssh 生产机」，即**测试缝会静默打到生产目标上**（实测：本轮
 *  AC1/AC3/AC4 三个用例首跑就撞上这个形态，全部 ssh 到了真机）。要「原 host + 新 root」就两个都显式给。 */
export function resolveTargetBinding(
  root: string,
  override: { host?: string | null; root?: string | null } = {},
): TargetBinding {
  const explicitHost = override.host ?? null;
  const explicitRoot = override.root ?? null;
  if (override.host !== undefined || override.root !== undefined) {
    const norm = (v: string | null): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
    return { host: norm(explicitHost), root: norm(explicitRoot) };
  }
  return declaredTargetBinding(root);
}

/** shell 单引号转义（远端 `node - '<root>'` 经 ssh 拼成一条命令串，路径含空格/元字符时必须安全）。 */
export function shellQuoteArg(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

/** 探针 argv 的单一构造点。返回**完整 argv**（调用方 spawnSync 的第一个元素 = 程序，其余为参数）：
 *  本地 = `[process.execPath, "-", <root>, ...carriers]`（载荷走 stdin）；
 *  远端 = `[ssh, -o BatchMode=yes, -o ConnectTimeout=<n>, <host>, "node - '<root>' <carrier>..."]`
 *         （ssh 把余下实参拼成一条**远端命令串**，故 root 需转义）；
 *  缝  = `<prefix...> <root> <carrier...>`（测试缝换的是**传输层**，⛔ 不是答案：读数仍由探针脚本
 *        从真实文件系统/进程表读出）。
 *  `binding.root === null` ⇒ null（未声明目标，调用方据此出 not-evaluated，⛔ 不起任何进程）。 */
export function buildHealthProbeArgv(
  binding: TargetBinding,
  opts: { probePrefix?: string[] | null } = {},
): string[] | null {
  if (binding.root === null) return null;
  const carriers = [...HEALTH_REQUIRED_CARRIERS, ...HEALTH_OBSERVED_CARRIERS];
  if (opts.probePrefix && opts.probePrefix.length > 0) return [...opts.probePrefix, binding.root, ...carriers];
  if (binding.host) {
    const remoteCmd = ["node", "-", shellQuoteArg(binding.root), ...carriers].join(" ");
    return [
      "ssh", "-o", "BatchMode=yes", "-o", `ConnectTimeout=${HEALTH_SSH_CONNECT_TIMEOUT_SEC}`,
      binding.host, remoteCmd,
    ];
  }
  return [process.execPath, "-", binding.root, ...carriers];
}

/** 交付物 plugin 版本：本仓 `plugin/.claude-plugin/plugin.json` 的 `version` —— 与 quay-init 写入目标项目
 *  `.quay/plugin` 链接目标的 plugin.json `version` **同源**（同为「插件根的版本」）；目标侧另带陈旧度
 *  （TargetProbeReading.initStateAgeSec）。任一侧读不到 ⇒ null（⛔ 不与相等同形）。 */
export function readDeliveredPluginVersion(root: string): string | null {
  try {
    // 交付物版本 = 【本 kernel 所在 plugin】的 version（⛔ 非 <root>/plugin/…：第三方项目 root 下没有
    // plugin/，按 root 读恒 null ⇒ 该读数在第三方恒 not-evaluated = 空转）。`root` 保留为 API 兼容。
    const raw = fs.readFileSync(kernelConfigPath(path.join(".claude-plugin", "plugin.json")), "utf8");
    const j = JSON.parse(raw) as { version?: unknown };
    return typeof j?.version === "string" ? j.version : null;
  } catch {
    return null;
  }
}

/** 探针 stdout 的一行 JSON → 读数（严格校验形态；⛔ 形态不对 ⇒ null ⇒ 调用方记 probe-unparseable，
 *  绝不把半个对象当读数用——那正是硬规则 3b 的形态）。取**最后一条非空行**（探针只打一行，容错）。 */
export function parseHealthProbe(stdout: string): TargetProbeReading | null {
  const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  let o: unknown;
  try {
    o = JSON.parse(lines[lines.length - 1]);
  } catch {
    return null;
  }
  if (o === null || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  if (typeof r.root !== "string" || typeof r.rootPresent !== "boolean") return null;
  if (typeof r.nowMs !== "number" || !Number.isFinite(r.nowMs)) return null;
  if (!Array.isArray(r.roundRecords)) return null;
  if (r.carriers === null || typeof r.carriers !== "object") return null;
  if (r.fanInSteps !== null && !Array.isArray(r.fanInSteps)) return null;
  return {
    probeVersion: typeof r.probeVersion === "number" ? r.probeVersion : 0,
    root: r.root,
    rootPresent: r.rootPresent,
    nowMs: r.nowMs,
    roundRecords: (r.roundRecords as TargetProbeReading["roundRecords"]).filter(
      (e) => e && typeof e.rel === "string" && typeof e.mtimeMs === "number",
    ),
    driverProcesses: (() => {
      const dp = r.driverProcesses as { count?: unknown; samples?: unknown } | null;
      if (!dp || typeof dp !== "object" || typeof dp.count !== "number") return null;
      return { count: dp.count, samples: Array.isArray(dp.samples) ? (dp.samples as string[]) : [] };
    })(),
    initStatePresent: r.initStatePresent === true,
    // 显式读数优先；旧载荷（无 `initStateMode`）按 `initStatePresent` 派生——探针载荷由本文件随进程
    // 一起送出，不存在真实的旧载荷，此分支只为既有 fixture 兼容（形态缺 ⇒ `unknown`，fail-closed）。
    initStateMode: ((): TargetProbeReading["initStateMode"] => {
      const m = r.initStateMode;
      if (m === "present" || m === "retired" || m === "unreadable" || m === "unknown") return m;
      if (r.initStatePresent === true) return "present";
      if (r.initStatePresent === false) return "retired";
      return "unknown";
    })(),
    initStatePluginVersion: typeof r.initStatePluginVersion === "string" ? r.initStatePluginVersion : null,
    initStateLaidAt: typeof r.initStateLaidAt === "number" && Number.isFinite(r.initStateLaidAt) ? r.initStateLaidAt : null,
    initStateAgeSec: typeof r.initStateAgeSec === "number" && Number.isFinite(r.initStateAgeSec) ? r.initStateAgeSec : null,
    carriers: r.carriers as Record<string, boolean | null>,
    fanInSteps: r.fanInSteps === null ? null : (r.fanInSteps as TargetProbeReading["fanInSteps"]),
    traceTruncated: r.traceTruncated === true,
    fanInParseErrors: typeof r.fanInParseErrors === "number" && Number.isFinite(r.fanInParseErrors) ? r.fanInParseErrors : 0,
  };
}

/** 纯函数：探针读数 → verdict/字段（⛔ 不 spawn、⛔ 不读盘 ⇒ 可被单测穷举各态）。 */
export function deriveTargetHealth(
  binding: TargetBinding,
  probe: { ok: true; reading: TargetProbeReading } | { ok: false; cause: TargetHealthCause; detail: string[] },
  opts: {
    /** 交付物 plugin 版本（由调用方从**本仓**读出——探针在目标机上，读不到它）。 */
    deliveredPluginVersion: string | null;
    /** `fan-in-failing` 窗口（秒）；缺省 HEALTH_WINDOW_SEC_DEFAULT。 */
    windowSec: number;
  },
): TargetHealthReading {
  const target = { host: binding.host, root: binding.root };
  const required = [...HEALTH_REQUIRED_CARRIERS];
  const observed = [...HEALTH_OBSERVED_CARRIERS];
  const base = {
    target,
    liveness: { state: "unknown" as const, count: null as number | null, samples: [] as string[] },
    roundRecords: null,
    signals: null,
    signalScope: null,
    fanIn: null,
    pluginVersion: {
      target: null, delivered: opts.deliveredPluginVersion, equal: null as boolean | null,
      initStatePresent: null as boolean | null,
      initStateMode: "unknown" as TargetProbeReading["initStateMode"],
      targetAgeSec: null as number | null,
    },
    carriers: null,
  };
  if (!probe.ok) {
    return { ...base, verdict: "not-evaluated", cause: probe.cause, causeDetail: probe.detail };
  }
  const r = probe.reading;
  const carriers = [...required.map((rel) => ({ rel, present: r.carriers[rel] ?? null, required: true })),
    ...observed.map((rel) => ({ rel, present: r.carriers[rel] ?? null, required: false }))];
  const pluginVersion = {
    target: r.initStatePluginVersion,
    delivered: opts.deliveredPluginVersion,
    equal: r.initStatePluginVersion !== null && opts.deliveredPluginVersion !== null
      ? r.initStatePluginVersion === opts.deliveredPluginVersion
      : null,
    initStatePresent: r.initStatePresent,
    initStateMode: r.initStateMode,
    targetAgeSec: r.initStateAgeSec,
  };
  const liveness = r.driverProcesses === null
    ? { state: "unknown" as const, count: null, samples: [] as string[] }
    : { state: r.driverProcesses.count > 0 ? ("driving" as const) : ("idle" as const), count: r.driverProcesses.count, samples: r.driverProcesses.samples };
  const roundRecords = {
    count: r.roundRecords.length,
    newestRel: r.roundRecords.length > 0 ? r.roundRecords[0].rel : null,
    newestAgeSec: r.roundRecords.length > 0 ? Math.max(0, Math.round((r.nowMs - r.roundRecords[0].mtimeMs) / 1000)) : null,
  };
  // 未评估的成因按「越根本越先」排序（根不在 → 关键载体缺 → 进程表读不到 → 配置形状读不到 →
  // fan-in 载体读不懂）；⛔ 全部是 not-evaluated，只是彼此可区分（硬规则 3b / cause-carrier）。
  const missing = carriers.filter((c) => c.required && c.present !== true).map((c) => c.rel);
  if (!r.rootPresent) {
    // 根不在 ⇒ 读数按「零条 / unknown / 全 false」如实给出（⛔ 不回落到 base 的空壳：那会让「根不在」
    // 与「探针没跑成」在字段上同形，而两者是可区分的）——判定仍是 not-evaluated。
    return { verdict: "not-evaluated", cause: "target-root-absent", causeDetail: [r.root], target, liveness, roundRecords, signals: null, signalScope: null, fanIn: null, pluginVersion, carriers };
  }
  if (missing.length > 0) {
    return { ...base, verdict: "not-evaluated", cause: "carrier-missing", causeDetail: missing, pluginVersion, liveness, roundRecords, carriers };
  }
  // 逐条 verdict 输入都先问「读得到吗」——⛔ 任何一条读不到都不得回落成「零信号 ⇒ healthy」（硬规则 3b）。
  if (r.driverProcesses === null) {
    return { ...base, verdict: "not-evaluated", cause: "process-list-unreadable", causeDetail: ["ps -eo pid=,args="], pluginVersion, liveness, roundRecords, carriers };
  }
  if (r.initStateMode === "unreadable" || r.initStateMode === "unknown" || (r.initStateMode === "present" && r.initStatePluginVersion === null)) {
    // 路径在、但读不出/读不懂 ⇒ **不能判**（硬规则 3b）。⛔ 链接**不存在**不走这里：那是 `retired`
    // （缺省是正常态），只在 pluginVersion 上留读数，不阻塞 verdict。
    return { ...base, verdict: "not-evaluated", cause: "plugin-link-unreadable", causeDetail: [".quay/plugin"], pluginVersion, liveness, roundRecords, carriers };
  }
  // 「载体在」不等于「读得出来 / 读得懂」——⛔ 下面两条各自把一种「读不懂」挡在 healthy 之外（硬规则 3b）：
  // 否则一个坏文件（权限、它其实是个目录、JSON 坏、字段缺）会**恰好**给出 `failed:0`，与「零失败」同形。
  if (r.fanInSteps === null) {
    return { ...base, verdict: "not-evaluated", cause: "trace-unreadable", causeDetail: ["fan-in-step-trace.jsonl"], pluginVersion, liveness, roundRecords, carriers };
  }
  if (r.fanInParseErrors > 0) {
    return { ...base, verdict: "not-evaluated", cause: "trace-unparseable", causeDetail: [`json-parse-errors=${r.fanInParseErrors}`], pluginVersion, liveness, roundRecords, carriers };
  }
  const cutoffSec = Math.floor(r.nowMs / 1000) - opts.windowSec;
  const failedByStep: Record<string, number> = {};
  const failedTasks = new Set<string>();
  let steps = 0;
  let ok = 0;
  let failed = 0;
  let skipped = 0;
  let minEpoch: number | null = null; // 尾部窗口里最早的一行（判「窗口是否被截断截掉了起点」）
  for (const s of r.fanInSteps) {
    if (s.epoch === null) { skipped += 1; continue; } // 无位置 = 无法归窗 ⇒ 它可能藏着一个窗口内的失败
    if (minEpoch === null || s.epoch < minEpoch) minEpoch = s.epoch;
    if (s.epoch < cutoffSec) continue;
    if (s.ok === null) { skipped += 1; continue; } // 窗口内但 ok 读不懂 ⇒ 它是失败还是成功不可知
    steps += 1;
    if (s.ok) { ok += 1; continue; }
    failed += 1;
    const step = s.step ?? "(unknown)";
    failedByStep[step] = (failedByStep[step] ?? 0) + 1;
    if (s.task !== null) failedTasks.add(s.task);
  }
  if (skipped > 0) {
    return { ...base, verdict: "not-evaluated", cause: "trace-unparseable", causeDetail: [`unreadable-rows=${skipped}`], pluginVersion, liveness, roundRecords, carriers };
  }
  // 截断（>1 MiB 只读尾部）时，窗口起点可能根本没被读到 ⇒ 「零失败」只是**下界**（⛔ 不能当 facts 报）。
  // 另一半是取得假的：截断里**有**失败仍然报 unhealthy —— 找到一个失败就是找到了。
  const windowFullyCovered = !r.traceTruncated || (minEpoch !== null && minEpoch <= cutoffSec);
  const fanIn = {
    windowSec: opts.windowSec, steps, ok, failed,
    failedByStep, failedTasks: [...failedTasks].sort(),
    skipped, truncated: r.traceTruncated, windowFullyCovered,
  };
  if (failed === 0 && !windowFullyCovered) {
    return { ...base, verdict: "not-evaluated", cause: "trace-truncated", causeDetail: [`window ${opts.windowSec}s not fully covered (cap ${HEALTH_MAX_TRACE_BYTES} B)`], pluginVersion, liveness, roundRecords, carriers, fanIn };
  }
  // 三条 categorical、可取假的信号（⛔ 无阈值；`fan-in-failing` 读的是目标项目自己的载体，非本仓落地率）。
  const signals: string[] = [];
  if (r.driverProcesses.count === 0) signals.push("not-driving");
  if (pluginVersion.equal === false) signals.push("plugin-version-mismatch");
  if (failed > 0) signals.push("fan-in-failing");
  return {
    target, verdict: signals.length > 0 ? "unhealthy" : "healthy", cause: null, causeDetail: [],
    liveness, roundRecords, signals, signalScope: { livenessReadable: true, initStateReadable: true, fanInReadable: true },
    fanIn, pluginVersion, carriers,
  };
}

/** 一条 `goal-target-health` fact 的人读摘要（⛔ 只描述读数，不作判定 —— 判定在 verdict 字段里）。 */
function targetHealthReason(v: TargetHealthReading): string {
  const where = `${v.target.host ? v.target.host + ":" : ""}${v.target.root ?? "(未声明目标)"}`;
  if (v.verdict === "not-evaluated") {
    return `${where}: not-evaluated (cause=${v.cause}${v.causeDetail.length > 0 ? `: ${v.causeDetail.join(", ")}` : ""})`;
  }
  const ver = v.pluginVersion;
  const ageNote = ver.targetAgeSec === null ? "" : `(陈旧度 ${ver.targetAgeSec}s)`;
  const versionNote = ver.equal === false
    ? ` pluginVersion MISMATCH ${ver.target}≠${ver.delivered}${ageNote}`
    : ver.equal === true
      ? ` pluginVersion ok${ageNote}`
      : ver.initStateMode === "retired"
        ? " pluginVersion n/a（.quay/plugin 已退役；缺省是正常态）"
        : " pluginVersion 读不到（.quay/plugin 在但读不出）";
  const f = v.fanIn;
  const fanInNote = f === null ? "" : `, fan-in ${f.failed > 0
    ? `${f.failed} failed / ${f.steps} steps [${Object.entries(f.failedByStep).map(([k, n]) => `${k}×${n}`).join(" ")}]`
    : `0 failed / ${f.steps} steps${f.windowFullyCovered ? "" : "(下界：窗口未全覆盖)"}`} (window ${f.windowSec}s)`;
  return `${where}: ${v.verdict}${v.signals && v.signals.length > 0 ? ` [${v.signals.join(" ")}]` : ""} — ` +
    `liveness=${v.liveness.state}${v.liveness.count !== null ? `(${v.liveness.count})` : ""}, ` +
    `roundRecords=${v.roundRecords?.count ?? "?"}${v.roundRecords?.newestAgeSec != null ? `(newest ${v.roundRecords.newestRel} ${v.roundRecords.newestAgeSec}s)` : ""}` +
    versionNote + fanInNote;
}

/** 探被驱动系统的健康度（AC1/AC3/AC4 的读数载体）。⚠️ 同步 spawnSync（有界 20s）——它在 goal 例程
 *  的同一回合里跑，必须短且必定返回；⛔ 任何失败路径都返回一条 fact（⛔ 不抛、⛔ 不阻塞本轮）。 */
export function targetHealthFact(root: string, opts: GoalRoundOptions = {}): Fact<Record<string, unknown>> {
  const binding = resolveTargetBinding(root, { host: opts.targetHost, root: opts.targetRoot });
  const delivered = readDeliveredPluginVersion(root);
  const windowSec = (() => {
    const w = opts.healthWindowSec;
    return typeof w === "number" && Number.isFinite(w) && w > 0 ? Math.floor(w) : HEALTH_WINDOW_SEC_DEFAULT;
  })();
  const deriveOpts = { deliveredPluginVersion: delivered, windowSec };
  const notEvaluated = (cause: TargetHealthCause, detail: string[]): Fact<Record<string, unknown>> => {
    const value = deriveTargetHealth(binding, { ok: false, cause, detail }, deriveOpts);
    return { name: TARGET_HEALTH_FACT_NAME, value: value as unknown as Record<string, unknown>, state: "not-evaluated", reason: targetHealthReason(value) };
  };
  if (binding.root === null) return notEvaluated("no-target-configured", []);
  const argv = buildHealthProbeArgv(binding, { probePrefix: opts.healthProbePrefix });
  if (argv === null) return notEvaluated("no-target-configured", []);
  let res: ReturnType<typeof spawnSync>;
  try {
    res = spawnSync(argv[0], argv.slice(1), {
      input: HEALTH_PROBE_SCRIPT,
      encoding: "utf8",
      timeout: HEALTH_PROBE_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (e) {
    return notEvaluated("probe-failed", [`spawn threw: ${(e as Error).message}`]);
  }
  if (res.error || res.status !== 0) {
    const detail = [
      `exit=${res.status === null ? "null" : res.status}`,
      ...(res.error ? [`error=${res.error.message}`] : []),
      ...(res.stderr ? [`stderr=${String(res.stderr).trim().split("\n").slice(-2).join(" | ").slice(0, 300)}`] : []),
    ];
    return notEvaluated("probe-failed", detail);
  }
  const reading = parseHealthProbe(String(res.stdout ?? ""));
  if (reading === null) {
    return notEvaluated("probe-unparseable", [`stdout head: ${String(res.stdout ?? "").slice(0, 200)}`]);
  }
  const value = deriveTargetHealth(binding, { ok: true, reading }, deriveOpts);
  return {
    name: TARGET_HEALTH_FACT_NAME,
    value: value as unknown as Record<string, unknown>,
    // ⛔ unhealthy 也是 **verified**（读数取到了，值说它不健康）；只有「没取到」才是 not-evaluated。
    // ⛔ 绝不取 failed —— 那会把本 driver 自己的轮标成失败（AC2 的反面）。
    state: value.verdict === "not-evaluated" ? "not-evaluated" : "verified",
    reason: targetHealthReason(value),
  };
}

// ── 常驻形态（例程，复用通用例程型循环）────────────────────────────────────────────────────

/** 本 driver 的例程集：**只此一条**（goal 机械环 + G9 语义环 + 一条被驱动系统健康度读数）。复用
 *  quality-gate-driver 的通用例程型常驻循环（收 RoutineSpec[]、评估 due、汇 Facts、写轮记录），
 *  ⛔ 不抄一份样板。
 *
 *  ⚠️ `targetHealthFact` 在 `runGoalRound` **之外**调用（AC2 的结构保证）：goal 达成判定看不到它，
 *  ⛔ 不构成任何前置。它只**追加一条并列的 fact**（gap-goal-driver-blind-to-driven-system-health）。 */
/** `main()` 交给通用常驻循环的 `routineWatchdogMs` —— **函数形态**
 *  （tasks/gap-goal-ring-round-never-completes-under-flat-watchdog 的 AC「派生界的形状」）。
 *
 *  ⛔ 本文件因此**没有**任何扁平看门狗字面量（判据按符号名在本文件里计数为 0；连注释里也不写它，
 *  否则「按位置判定」的计数会把这个词本身当成一次违规）：
 *  界从**本轮声明预算**派生（`goalRoundWatchdogMs` → `deriveGoalRoundWatchdogMs`），随 criteria 集合
 *  逐轮变化。派生不出（store 读不到 / CLI 解析不出）⇒ 返回 `null` ⇒ 循环回落它**自己的**安全缺省并在
 *  轮记录的 `watchdogs[].source` 落 `default`（⛔ 不在此处另抄一个数字，也不返回 0/Infinity 冒充一个界）。 */
export function goalLoopWatchdogOption(
  root: string,
  opts: GoalRoundOptions = {},
): (routine: RoutineSpec) => Promise<number | null> {
  // 参数 routine 本轮不用：goal driver 只有一条例程（`goalDriverRoutines` 的 `goal-ring`），而派生函数
  // 读的是 store 里的**本轮 gate 集合**。保留形参是为了满足循环的 `(routine) => …` 契约（未来多例程时
  // 派生可以按例程分流），⛔ 不把它当成「每条例程一个界」的假实现。
  return async () => goalRoundWatchdogMs(root, opts);
}

export function goalDriverRoutines(root: string, opts: GoalRoundOptions = {}): RoutineSpec[] {
  return [{
    name: "goal-ring",
    schedule: EVERY_ROUND,
    // ⚠️ `ctx` **必须**收下并转交（gap-meta-routinestopcooperation）：此前这里声明为无参，于是
    // `runResidentQualityGateLoop` 传进来的 `RoutineRunContext.signal` 根本到不了 `runGoalRound` ⇒
    // 每一次自刷新/停机的请求都让整轮被调用方**放弃**（一次自刷新丢一轮；实测自 round 9 起没有一条
    // 完成的轮）。转交之后轮在阶段边界自己收尾，落一条**完成的**轮（见 `GoalRoundReadings.stop`）。
    run: async (ctx?: RoutineRunContext) => {
      // 阶段计时数组由例程拥有：`runGoalRound` 往里写轮内各段，例程自己再补 `targetHealth` 这段
      // ——它按设计跑在 `runGoalRound` **之外**，不并进同一条读数的话，轮的阶段工时之和会缺最后一段
      // （⛔ 不是「测到零」，是「没测」）。
      const phases: GoalPhaseTiming[] = [];
      const { fact, sufficiencyFacts, objectiveFacts, gapFacts, nextFacts } = await runGoalRound(root, { ...opts, phasesOut: phases, signal: ctx?.signal });
      const thT0 = Date.now();
      // ⛔ 停机之后不再发起健康度探针：它是 `spawnSync`（最坏 HEALTH_PROBE_TIMEOUT_MS=20s，且会**冻住
      // 事件循环**——正是这个常驻循环其余部分刻意避免的形态），而调用方的协作宽限只有 5s ⇒ 等它就等于
      // 把这一条就要落盘的完成轮重新变成被放弃的轮。⇒ 这一轮不产出 `goal-target-health` fact（它本来就
      // 是**并列的旁路读数**、不参与任何判定），下一轮照常产出。
      if (ctx?.signal?.aborted === true) {
        return [fact, ...sufficiencyFacts, ...objectiveFacts, ...gapFacts, ...nextFacts];
      }
      const health = targetHealthFact(root, opts);
      const clock = makeGoalPhaseClock(phases);
      clock.add("targetHealth", Date.now() - thT0);
      return [fact, ...sufficiencyFacts, ...objectiveFacts, ...gapFacts, ...nextFacts, health];
    },
  }];
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────

const HELP = [
  "goal-driver.ts — G6 goal 机械环例程型 driver + G9 缺口语义环（跑 criterion→写 GateEvent→I2 flip→I3/I4 报出→缺口 spawn agent）",
  "",
  "Usage: node --experimental-strip-types plugin/scripts/goal-driver.ts [options]",
  "  --root <dir>           仓库根（缺省 cwd；goals/ 与 .quay/ 都在其下）",
  "  --script-root <dir>    goal-store.ts 所在的 quay 代码根（缺省 = 从本 kernel 安装位置反推；测试缝/负控制把 goals/ 与脚本根分离）",
  "  --interval <ms>        循环滴答间隔（缺省 " + INTERVAL_MS_DEFAULT + "，来自 drivers.yml goal.interval_ms）",
  "  --once                 跑一轮即退出（手动单发 / 测试）",
  "  --max-rounds <n>       跑满 N 轮退出（测试缝）",
  "  --round-log <path>     轮记录文件（缺省 <root>/.quay/goal-round.jsonl）",
  "  --run-id <id>          轮记录里的 run_id",
  "  --pid-file <path>      把驱动自身 pid 写到该文件（外部观测 + kill 抓手）",
  "  --gap-worker-cmd <s>   覆盖 gap-filing agent 命令前缀（测试缝；prompt 仍作末参数追加）",
  "  --resource-gate-cmd <s> 覆盖 resource-gate 命令（测试缝；spawn 前判定，exit 0=GO）",
  "  --ready-pool-cmd <s>   覆盖 ready-pool-check 命令（测试缝；stalled 第四态的结构量来源）",
  "  --llm-commands <csv>   配置声明的 LLM 命令集，逗号分隔（缺省 claude,claude-fjdac）",
  "  --spawn-cap <n>        覆盖每轮缺口立案 spawn 上限（缺省 drivers.yml goal.spawn_cap）",
  "  --gap-worker-timeout-ms <ms> 覆盖 gap-filing agent spawn 超时（缺省 drivers.yml goal.gap_worker_timeout_ms）",
  "  --sufficiency-stall-window-ms <ms> 覆盖充分性卡死信号的 stall 窗口（缺省 = 推导式 judgeWallclockMs + roundIntervalMs，",
  "                         即 drivers.yml 不写值就是推导值；显式值可用 drivers.yml kinds.goal.sufficiency_stall_window_ms）",
  "  --sufficiency-followup-cmd <s> 覆盖信号 agent 命令前缀（测试缝；prompt 仍作末参数追加）",
  "  --sufficiency-followup-timeout-ms <ms> 覆盖信号 agent spawn 超时（缺省同 gap-filing 的 drivers.yml 字段）",
  "  --target-host <h>       覆盖被驱动系统所在主机（缺省 drivers.yml goal.target_host；空 = 目标在本机）",
  "  --target-root <dir>     覆盖被驱动系统根路径（缺省 drivers.yml goal.target_root；未声明 ⇒ 该读数 not-evaluated）",
  "  --health-window-sec <n> 被驱动系统健康度的 fan-in 窗口（秒，缺省 " + HEALTH_WINDOW_SEC_DEFAULT + "）",
  "  --json                 每轮向 stdout 打一条 JSON 事件行",
  "",
  "Exit: 0 = 轮跑完（含 not-evaluated）; 1 = 轮失败; 2 = usage",
].join("\n");

export async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2);
  let root: string | undefined;
  let intervalRaw: string | undefined;
  let once = false;
  let maxRounds: number | null = null;
  let roundLogPath: string | undefined;
  let runId: string | undefined;
  let pidFile: string | undefined;
  let json = false;
  let gapWorkerCmd: string | undefined;
  let resourceGateCmd: string | undefined;
  let readyPoolCmd: string | undefined;
  let llmCommandsRaw: string | undefined;
  let spawnCapRaw: string | undefined;
  let gapWorkerTimeoutMsRaw: string | undefined;
  let scriptRootRaw: string | undefined;
  let targetHostRaw: string | undefined;
  let targetRootRaw: string | undefined;
  let healthWindowSecRaw: string | undefined;
  let sufficiencyStallWindowMsRaw: string | undefined;
  let sufficiencyFollowupCmd: string | undefined;
  let sufficiencyFollowupTimeoutMsRaw: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--root") root = args[++i];
    else if (a === "--script-root") scriptRootRaw = args[++i];
    else if (a === "--interval") intervalRaw = args[++i];
    else if (a === "--once") once = true;
    else if (a === "--max-rounds") maxRounds = Number(args[++i]);
    else if (a === "--round-log") roundLogPath = args[++i];
    else if (a === "--run-id") runId = args[++i];
    else if (a === "--pid-file") pidFile = args[++i];
    else if (a === "--gap-worker-cmd") gapWorkerCmd = args[++i];
    else if (a === "--resource-gate-cmd") resourceGateCmd = args[++i];
    else if (a === "--ready-pool-cmd") readyPoolCmd = args[++i];
    else if (a === "--llm-commands") llmCommandsRaw = args[++i];
    else if (a === "--spawn-cap") spawnCapRaw = args[++i];
    else if (a === "--gap-worker-timeout-ms") gapWorkerTimeoutMsRaw = args[++i];
    else if (a === "--target-host") targetHostRaw = args[++i];
    else if (a === "--target-root") targetRootRaw = args[++i];
    else if (a === "--health-window-sec") healthWindowSecRaw = args[++i];
    else if (a === "--sufficiency-stall-window-ms") sufficiencyStallWindowMsRaw = args[++i];
    else if (a === "--sufficiency-followup-cmd") sufficiencyFollowupCmd = args[++i];
    else if (a === "--sufficiency-followup-timeout-ms") sufficiencyFollowupTimeoutMsRaw = args[++i];
    else if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") { process.stdout.write(HELP + "\n"); return 0; }
    else { process.stderr.write(`goal-driver: unknown argument: ${a}\n${HELP}\n`); return 2; }
  }

  const rootDir = root ? path.resolve(root) : path.resolve(process.cwd());
  const intervalMs = intervalRaw !== undefined && /^\d+$/.test(intervalRaw)
    ? Number(intervalRaw)
    : loadDriverConfig(rootDir).goal.intervalMs;
  if (maxRounds !== null && (!Number.isInteger(maxRounds) || maxRounds < 1)) {
    process.stderr.write("goal-driver: --max-rounds must be a positive integer\n");
    return 2;
  }

  const roundLogFile = roundLogPath ? path.resolve(roundLogPath) : path.join(rootDir, GOAL_ROUND_REL);
  const resolvedRunId = runId ?? `goal-${Date.now()}`;
  // G9：每轮 spawn 上限（--spawn-cap 覆盖；缺省 = goalSpawnCap 读 drivers.yml）。非负整数才合法。
  const spawnCap = spawnCapRaw === undefined
    ? undefined
    : (() => {
        const n = Number(spawnCapRaw);
        if (!Number.isInteger(n) || n < 0) return null;
        return n;
      })();
  if (spawnCapRaw !== undefined && spawnCap === null) {
    process.stderr.write("goal-driver: --spawn-cap must be a non-negative integer\n");
    return 2;
  }
  // G9：每 spawn 超时（--gap-worker-timeout-ms 覆盖；缺省 = goalGapWorkerTimeoutMs 读 drivers.yml）。正整数才合法。
  const gapWorkerTimeoutMs = gapWorkerTimeoutMsRaw === undefined
    ? undefined
    : (() => {
        const n = Number(gapWorkerTimeoutMsRaw);
        if (!Number.isInteger(n) || n <= 0) return null;
        return n;
      })();
  if (gapWorkerTimeoutMsRaw !== undefined && gapWorkerTimeoutMs === null) {
    process.stderr.write("goal-driver: --gap-worker-timeout-ms must be a positive integer\n");
    return 2;
  }
  // ⑥b：stall 窗口（--sufficiency-stall-window-ms 覆盖；缺省 = 推导式）。非负整数才合法——0 合法
  // （「观察到的当轮就 file」，测试缝/紧急放行用），负值非法（负窗口在任何时钟下都无意义）。
  const sufficiencyStallWindowMs = sufficiencyStallWindowMsRaw === undefined
    ? undefined
    : (() => {
        const n = Number(sufficiencyStallWindowMsRaw);
        if (!Number.isInteger(n) || n < 0) return null;
        return n;
      })();
  if (sufficiencyStallWindowMsRaw !== undefined && sufficiencyStallWindowMs === null) {
    process.stderr.write("goal-driver: --sufficiency-stall-window-ms must be a non-negative integer\n");
    return 2;
  }
  // ⑥b：信号 agent 超时（--sufficiency-followup-timeout-ms 覆盖；缺省 = goalGapWorkerTimeoutMs 读
  // drivers.yml 的 gap_worker_timeout_ms——两者同为 fix-worker 角色的一次性语义 agent，⛔ 不另立字面量）。
  const sufficiencyFollowupTimeoutMs = sufficiencyFollowupTimeoutMsRaw === undefined
    ? undefined
    : (() => {
        const n = Number(sufficiencyFollowupTimeoutMsRaw);
        if (!Number.isInteger(n) || n <= 0) return null;
        return n;
      })();
  if (sufficiencyFollowupTimeoutMsRaw !== undefined && sufficiencyFollowupTimeoutMs === null) {
    process.stderr.write("goal-driver: --sufficiency-followup-timeout-ms must be a positive integer\n");
    return 2;
  }
  // AC140-4：配置声明的 LLM 命令集（缺省 LLM_COMMAND_SET_DEFAULT；--llm-commands 逗号分隔注入）。
  const llmCommands = llmCommandsRaw === undefined
    ? [...LLM_COMMAND_SET_DEFAULT]
    : llmCommandsRaw.split(",").map((s) => s.trim()).filter(Boolean);

  const roundOpts: GoalRoundOptions = {
    scriptRoot: scriptRootRaw ? path.resolve(scriptRootRaw) : undefined,
    gapWorkerCmd: gapWorkerCmd ?? null,
    resourceGateArgv: resourceGateCmd ? splitArgs(resourceGateCmd) : null,
    readyPoolCmd: readyPoolCmd ? splitArgs(readyPoolCmd) : null,
    llmCommands,
    spawnCap: spawnCap ?? undefined,
    gapWorkerTimeoutMs: gapWorkerTimeoutMs ?? undefined,
    // 显式传 null 表示「本次运行不读 drivers.yml 的绑定」（--target-host '' 的用法），undefined 才回落。
    targetHost: targetHostRaw,
    targetRoot: targetRootRaw,
    healthWindowSec: healthWindowSecRaw !== undefined ? Number(healthWindowSecRaw) : undefined,
    sufficiencyStallWindowMs: sufficiencyStallWindowMs ?? undefined,
    sufficiencyFollowupCmd: sufficiencyFollowupCmd ?? null,
    sufficiencyFollowupTimeoutMs: sufficiencyFollowupTimeoutMs ?? undefined,
    // ⑥b stall 窗口推导式的第二项：把【生效的】轮间隔传进去（--interval 覆盖也一并跟着走）。
    roundIntervalMs: intervalMs,
    // 持久度的读面必须与轮记录的写面是**同一个文件**：`--round-log` 覆盖时两处一起走，
    // ⛔ 否则 readGoalNextHistory 读的是缺省路径、每轮都读到空的「第一轮」。
    goalRoundCarrierPath: roundLogFile,
  };

  // 常驻（例程型）：复用通用例程型循环，⛔ 不另写一份。缺省 = 常驻（once=false）；--once 跑一轮即退。
  return await runResidentQualityGateLoop({
    root: rootDir,
    intervalMs,
    once,
    maxRounds,
    roundLogFile,
    runId: resolvedRunId,
    json,
    pidFile,
    kind: "goal",
    controlStateRel: GOAL_CONTROL_STATE_REL,
    routines: goalDriverRoutines(rootDir, roundOpts),
    // 看门狗 = **函数**：每轮按本轮声明预算派生（⛔ 不传扁平字面量，见 `goalLoopWatchdogOption`）。
    routineWatchdogMs: goalLoopWatchdogOption(rootDir, roundOpts),
  });
}

// ⛔ argv1 必须留 undefined（让它读 process.argv[1]）：传本模块自身路径会使 basename 恒等于
// expectedBase ⇒ 恒为真 ⇒ 被 import 时就跑一整轮。
if (isDirectEntry(import.meta, undefined, "goal-driver")) {
  main(process.argv).then((c) => { process.exitCode = c; });
}
// DIR-131-TARGET-PROBE-END

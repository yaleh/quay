// worker-driver.ts — SPEC-worker-driven-inner-2026-08-16 §5 阶段 2：机械驱动进程 spawn 多个
// claude -p worker 跑完整任务（选择 → worktree → 开发 → suite → ff），并发由驱动数自己的子进程控制，
// 超时 SIGTERM、⛔ 不 stash 主检出（gap-worker-driver-stashifdirty-stashes-others-uncommitted）。退出码 + 结构化 outcome 落盘；任何异常死亡终态清理 orphan
// worktree（⛔ exited-not-landed = exit 0 跑到 fan-in 底但没落地——needs-human 闸拒绝属工作有效，保留
// 分支/worktree 供续做，不走销毁；见 gap-worker-needs-human-destroys-branch-worktree）。
//
// WHY THIS EXISTS (SPEC §2 ①，硬规则 4b)：「在飞」现在是【驱动进程自己 fork 的子进程数】——直接量，
// 不是估的。旧的三个代理量（worktree 数 / 任务 subagent 数 / 遥测括号 implementing 段）双向偏差，
// 根因是「让被测对象自己数自己」。本驱动是 spawner ⇒ 它数的子进程数是真值（AC1：在飞 = 驱动子进程数，
// 与任何代理量比对不一致时以驱动为准）。
//
// 权责边界（SPEC §3.2，人裁定的硬线）：
//   驱动  ⛔ 不做任何 commit  ⛔ 不调用 LLM 做判断  ⛔ 不 stash 主检出  ✅ 起/杀 worker、数并发、超时、记录 outcome
//   worker ✅ 自己的 worktree 内全权  ✅ 最后 ff merge 到 develop  ⛔ 除最后 merge 外不碰 develop
//   主检出 是【共享面】（manager/outer 都在此工作）——驱动【不】checkout、也【不】stash 它：驱动自己的
//         写入全在 .quay/（gitignored），主检出上任何可被 stash 的未提交改动必属他人（gap-worker-driver-
//         stashifdirty-stashes-others-uncommitted）。ff 前的干净判据由 ff-merge.ts 模块自持，非驱动代劳。
//
// 阶段 2 新增（AC116，相对阶段 1 的三条能力）：
//   ① 并发 N —— --task 可重复、--concurrency N 上限；在飞 = 驱动当前活子进程数（直接量，非硬编码 1）。
//   ② 超时 SIGTERM —— --timeout <ms>（缺省 0 = 无超时，SPEC §4④：成本结构未知前不设阈值）。超时 ⇒
//      SIGTERM worker、outcome 记 final_state=timed-out（worktree_preserved=true）。⛔ 超时【保留
//      worktree】（SPEC §1 设计点3「超时即杀 worker 会话，但保留 worktree」；gap-worker-print-bg-wait-
//      ceiling-600s AC3）——超时≠其它异常死亡（failed/killed/exited-not-landed 仍清 orphan worktree，
//      gap-worker-driver-no-record-on-abnormal-death AC2）。
//   ③ ⛔ 不 stash 主检出 —— spawn 前【观察】主检出脏状态但不 stash（归属检查：可被 stash 的脏改动必属
//      他人，卷走 = 本缺陷）。非 git 仓库 no-op。ff 的干净判据在 ff-merge.ts 模块，不在这里。
//
// outcome 记录（SPEC §4③，人裁定「跨任务行为检查由 outer 执行 ⇒ outer 只能读记录」）：
//   每任务一条 JSONL，写入 <root>/.quay/worker-outcome.jsonl（gitignored 运行时日志，
//   dispatch-record.jsonl 同族）。字段 = SPEC §4③ {task, selector 理由, worker exit code, 墙钟,
//   终态, 失败原因} + 直接量的在飞计数（AC1）+ 超时标记（AC3）+ 时间戳/pid/runId。
//
// ## Retires（AC116，SPEC §5 阶段 2 退役清单——本阶段退役了什么、现在由什么防）：
//   ① cap-from-gate / process-budget 的并发裁决用途 —— 驱动数自己的子进程（直接量），不再读
//      effective_cap / total-process-budget 来裁决派发并发。标记落点：cap-from-gate.sh / cap-from-gate.ts /
//      process-budget.sh 头部「并发裁决用途 RETIRED」横幅。剩余面（observation / test.sh C 面 /
//      resource-gate A 面）不退役。
//   ② A6「检查 fan-in 是否走 workflow」—— worker 永不自己调 fan-in-execute workflow（创建 + 续做
//      两条 prompt 都走 driverFanInNote：worker 实现后退出、driver 接手机械跑 fan-in；语义兜底归
//      driver 按 red step 决定），结构上不需要事后检查「有没有走」。原 A6 检查器已随
//      gap-retire-fan-in-executor-workflow-identity-checkers（08-29）删除（SUPERSEDED），无残留检查面。
//
// Run:
//   node --experimental-strip-types plugin/scripts/worker-driver.ts \
//     --root <repo> --task <id> [--task <id> …] [--reason "<selector reason>"] \
//     [--concurrency <N>] [--timeout <ms>] [--worker-cmd "<prefix>"] [--worker-cmd-exact "<argv>"] \
//     [--pid-file <path>] [--outcome <path>] [--run-id <id>] [--json]
//   --task <id>         要跑的任务 id（可重复；无 --task ⇒ 常驻选择环——见阶段 4）
//   --reason <r>        selector 理由（一句话「为什么选它」）；缺省 = "explicit --task selection"
//   --concurrency <N>   并发上限（同时存活 worker 数）。缺省读 QUAY_MAX_TASK_SUBAGENTS（定义点），
//                       再缺省 = 任务数。驱动数自己的子进程，达 cap 则等一个结束再起下一个。
//   --timeout <ms>      单任务墙钟超时（毫秒）。缺省 0 = 无超时（SPEC §4④：先无阈值记录时长分布）。
//                       超时 ⇒ SIGTERM worker、保留 worktree、final_state=timed-out。
//   --worker-cmd <s>    覆盖 worker 命令【前缀】（AC140-3 覆盖语义统一：prompt 仍作为末参数追加）。
//                       缺省 = launchArgv 经 L2 policy 解析（profile launcher + --settings + --model + -n）。
//   --worker-cmd-exact <s> 整体替换 worker 命令（测试捕获/注入专用，⛔ prompt 不进 argv）。
//                          取假/测试缝：`node -e process.exit(7)`、`sleep 100`。
//   --pid-file <path>   spawn 后把 worker pid 写到此文件（每 worker 一行；外部可观测 + 杀 worker 抓手）。
//   --outcome <path>    outcome 文件，缺省 <root>/.quay/worker-outcome.jsonl
//   --run-id <id>       run id，缺省 = `fm-<task>-<unix-ms>`
//   --json             spawn 后向 stdout 打 JSON 事件行（stash / worker-spawned / worker-done）
// Exit: 0 = 全部 worker 退出码 0（completed）；非 0 = 首个非零（worker 非零 / 被杀 / 超时 / spawn 失败）。
//       ⛔ 任何终态都写 outcome 记录（阶段 1 AC3：杀 worker 不静默丢任务）。
//
// 阶段 3 新增（AC117，SPEC §5 阶段 3——MCP 控制面）：
//   ① MCP 面（HTTP/SSE）—— serveControlPlane 起一个 StreamableHTTPServerTransport（streamable HTTP，
//      同时支持 POST JSON-RPC 与 GET SSE），暴露三操作 halt / setPreference / forceDispatch。
//   ② 调用方身份显式传且可核（AC2）—— 身份走【header `Mcp-Caller-Id`】或【tool 参数 `caller`】，
//      与 Mcp-Session-Id 无关（后者只能区分「连接」，2026-08-16 实测不知道调用方是 outer 还是 manager）。
//      可核 = 校验调用方 ∈ knownCallers()（QUAY_CONTROL_CALLERS，缺省 outer,manager）。
//   ③ 取假验证（AC3）—— 不带身份调用 ⇒ 拒（isError + "no caller identity"），⛔ 不得按默认身份放行；
//      未知身份（不在 knownCallers）同样拒（"unknown caller"）。
//   halt 语义（AC1）—— 停止【新】派发、⛔ 不杀在飞：halt 只写控制态 halted=true；派发环在【spawn 前】
//   逐任务读控制态，halted ⇒ 记一条 final_state=not-dispatched 的 outcome 并跳过（已 spawn 的在飞 worker
//   完全不受影响——驱动从不因 halt 发信号杀在飞）。
//
// 单一真相源（SPEC §5 阶段 3 退役清单）：
//   `.halt` 文件机制对【驱动】退役 —— 驱动的停机态 = `.quay/worker-control.json`（MCP halt 写、派发环读），
//   ⛔ 驱动【不再】读 `.halt`、⛔ 不两者并存（两个真相源）。worker-control.json 与 worker-outcome.jsonl 同族
//   （gitignored 运行时状态）。读失败 fail-closed（读失败/解析失败 ⇒ halted=true，硬规则 3b：读不懂 ≠ 合格）。
//   注：.halt 哨兵机制已随 gap-retire-halt-file-driver-based（08-29）整体退役——旧三层循环的消费点已删除
//   （SUPERSEDED）。本文件只管【驱动】这一条停机来源（.quay/worker-control.json），不读 .halt。
//
// 控制态文件（.quay/worker-control.json，单一真相源）：
//   { schemaVersion:1, halted:boolean, halted_by, halted_at, preference:{k:v}, forced:[{task,reason,caller,at}] }
//   - halt({halted=true})  ⇒ 写 halted/halted_by/halted_at
//   - setPreference(k,v)   ⇒ 写 preference[k]=v（selector 的倾向存储，SPEC §3.1）
//   - forceDispatch(task)  ⇒ append forced[]（强制派发记录，驻留驱动的 selector 环消费；本阶段驱动仍用
//     显式 --task，forceDispatch 落盘记录即可观测）
//
// Run（MCP 控制面）—— ⛔ 本文件没有控制面入口：控制面由每个 kind 的 supervisor 起（Layer 0，
// `driver-runtime.ts` 的 runSupervisor → serveKindControlPlane）。逐 kind 的 URL/端口回读面 =
// `<root>/.quay/<prefix>-control-plane.json`（`statePaths().controlPlaneFile`）。见 GOAL-017/AC-252。
//
// 阶段 4 新增（AC129，SPEC §5 阶段 4——常驻驱动 + 自主选任务，把「谁决定现在跑哪个任务」从 inner 的
// LLM tick 会话移到本常驻进程）：
//   ① 常驻循环 —— 无 --task 启动 ⇒ 驱动不再「单次 spawn 后退出」，而是常驻：跑完一个 worker 不退出，
//      池非空且未达并发 cap 时自动起下一个（AC1）。
//   ② 选择环 —— 每次起新 worker 前，调 ready-pool-check 取可行集 → 减内存中在飞集 → 打散 → 交短命
//      selector worker（LLM 语义选择，SPEC §1 设计点1）挑一个，`selector_reason` 落 selector 的真实理由
//      （不再恒为 "explicit --task selection"，AC2）。selector 无有效选择 ⇒ fail-closed 回退打散后首个。
//   ③ 判停（AC3，能取假）—— 起新 worker 前逐轮判：MCP halt（isHalted，AC117 单一真相源）/
//      resource-gate 报 WAIT（exit 非 0，fail-closed）/ 池空 ⇒ 停止起新 worker，⛔ 不杀在飞（在飞 worker
//      跑完才退出）。⛔ 不读 `.halt` 文件（与 AC117 退役清单一致——驱动停机态只有一个真相源）。
//
// Run（常驻选择环）:
//   node --experimental-strip-types plugin/scripts/worker-driver.ts \
//     --root <repo> [--concurrency <N>] [--timeout <ms>] [--worker-cmd "<prefix>"] [--worker-cmd-exact "<argv>"] \
//     [--selector-cmd "<argv>"] [--ready-pool-cmd "<argv>"] [--resource-gate-cmd "<argv>"] \
//     [--pid-file <path>] [--outcome <path>] [--run-id <id>] [--json]
//   ⛔ 无 --task ⇒ 常驻选择环（不再报错退出）。--task 仍走显式批量派发（行为不变）。
//   --selector-cmd <s>      selector worker 命令（短命 LLM，输出一行 `<task-id> <一句理由>`）。
//                           缺省 = `claude -p <选择 prompt（内联打散后的候选 id 列表）>`。
//   --ready-pool-cmd <s>    覆盖 ready-pool-check 命令（测试缝）。缺省 = `node …ready-pool-check.ts
//                           --root <root> --cap <cap> [--in-flight <ids>] --json`。输出须为 analyzeTasks
//                           JSON（读其 `ready` 数组）。解析失败/非零 ⇒ fail-closed 视为池空。
//   --resource-gate-cmd <s> 覆盖 resource-gate 命令（测试缝）。缺省 = `bash …resource-gate.sh
//                           --for full-suite --json`。exit 0 = GO，非 0 = WAIT（fail-closed）。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { isDirectEntry, normalizeRel } from "./gate-script-base.ts";
import { RESOLVE_ALL_FLAG } from "./conflict-resolution-rules.ts";
import { readProcCmdlineText } from "../../packages/quay/src/kernel/proc-identity.ts";
import { TASK_STATUS } from "./task-status.ts";
// P50/P95 走【唯一分位叶子】（dist-stats.ts）：nearest-rank 索引数学只在那里声明，
// ⛔ 不在本文件再推导 `ceil(p·n)−1`（dist-stats-ssot.test.mjs ⑧b 按位置钉死这一点）。
import { quantile } from "./dist-stats.ts";
import { extractSection, countAcCheckboxes, fetchTaskStatusAtRef, parseFrontmatterCompletely, frontmatterGoalAc, parseTask, readDependsOn, readTaskStatusAtRef } from "./task-schema.ts";
// PROMPT-COMPACT packet 的 `## Touches` 读数走【唯一解析器】（touches-parser.ts，ADR-004 单一真相源）；
// ⛔ 不在本文件再写一份 bullet 解析（两份解析器对同一行的判断会分叉）。
import { extractTouchesSection, parseTouchEntries } from "./touches-parser.ts";
// goal 分支派发接线（SPEC-goal-branch-2026-10-03 §4.3）：解析链 task→goal_ac→AC.goal→GOAL 需要
// ① 按 id 找到 `<root>/goals/<AC-NNN>-*.md`（frontmatter-store-base 的 fileNameForId，四个 store 共用）；
// ② 读该 GOAL 的 status/branch（复用 §4.8 身份检查的 lookupGoalBranchMode——「活跃 branch-mode GOAL」
// 这一问的单一实现，⛔ 不在本文件重写一份谓词）；③ 派生分支名与存在性（branch-model 的
// goalBranchName/goalBranchRefExists，均为 leaf：只 import node 内建，无反向边 ⇒ 不新增值 SCC）。
import { fileNameForId } from "../../packages/quay/src/core/frontmatter-store-base.ts";
import { goalBranchName, goalBranchRefExists, goalIdFromBranchToken } from "../../packages/quay/src/core/branch-model.ts";
// goal→develop 最终 fan-in（SPEC-goal-branch-2026-10-03 §4.7）：请求/结果事件形状与「待执行」派生读数
// 的单一实现住在 Core（`quay goal merge` 与测试共用同一份，⛔ 本文件不重写）。执行侧（runGoalMergeFanIn）
// 住在 worker-fan-in.ts（同机械 fan-in 的锁/suite/ff 基建），本文件每轮调它。
import {
  pendingGoalMerges,
  readGoalMergeRequests,
  readGoalMergeResults,
  type GoalMergeRequest,
  type GoalMergeResult,
  type PendingGoalMerge,
} from "../../packages/quay/src/goal-merge.ts";
import { lookupGoalBranchMode } from "./target-identity-literal-check.ts";
// gap-task-ops-consolidate-driver-frontmatter-writers：flipTaskDone 的 status 读/写经 task-ops.ts
// （splitTaskFile / statusFromFrontmatter / patchStatusField，单一 parser，⛔ 不再手搓 status 行正则）。
import { splitTaskFile, statusFromFrontmatter, patchStatusField, commitTaskFile } from "./task-ops.ts";
import { repoRoot } from "./repo-root.ts";
// escapeRegExp 的消费者已随 hasLiveWorkerForTask 迁到 driver-shared.ts；本文件不再直接使用它。
import { parseTouchEntriesWithTags } from "./touches-parser.ts";
import { parseLoadSensitiveAnnotation } from "./known-load-sensitive.ts";
// AC150-3：资源门判定 + 控制态 + 身份闸 + MCP 控制面，抽到 driver-shared.ts 供 promotion-driver 复用
// （函数级复用，⛔ 非复制粘贴）。本文件仍 re-export 保持旧 import 面（worker-driver.test.mjs 等）。
import {
  resourceGateCheck,
  isHalted,
  // environment-fatal 停机（gap-worker-quick-death-environment-fatal-halts-driver）：写控制态 halted。
  // 经 driver-shared 的 re-export（单一真相源 = kernel control-state.ts），⛔ 不在此手搓 JSON 写盘。
  readControlState,
  writeControlState,
  applyHalt,
  CONTROL_STATE_REL,
  type ControlState,
  // gap-per-kind-stop-…：盘上停机探针的**分片轮询周期**与 resident-loop 那几个 kind 共用同一个常量
  // （⛔ 不在本文件另写一个字面量——那正是「停机延迟」这件事出现第二个真相源的形态）。
  DISK_STOP_POLL_MS_DEFAULT as WORKER_STOP_POLL_MS,
  // worker 进程身份 + dispatch 载体（gap-worker-dispatch-carrier-owner-and-contract-unregistered）：
  // 定义在 driver-shared.ts，本文件只 import + re-export（⛔ 不在此再写一份）。
  WORKER_PROCESS_NAME,
  resolveWorkerProcessName,
  readPidCmdline,
  hasLiveWorkerForTask,
  classifyOrphanDispatch,
  dispatchStoreFile,
  readDispatchStore,
  writeDispatchStore,
  upsertDispatchRecord,
  removeDispatchRecord,
  type DispatchRecord,
} from "./driver-shared.ts";
export {
  CONTROL_STATE_REL,
  CONTROL_CALLERS_ENV,
  DEFAULT_CALLERS,
  CONTROL_HEADER,
  CONTROL_HEADER_NAME,
  defaultControlState,
  mergeControlState,
  readControlState,
  writeControlState,
  isHalted,
  applyHalt,
  applyPreference,
  applyForceDispatch,
  knownCallers,
  resolveCaller,
  headerValue,
  resourceGateCheck,
  serveControlPlane,
  WORKER_PROCESS_NAME,
  WORKER_DISPATCH_REL,
  WORKER_DISPATCH_RECORD_SCHEMA,
  resolveWorkerProcessName,
  readPidCmdline,
  hasLiveWorkerForTask,
  classifyOrphanDispatch,
  dispatchStoreFile,
  readDispatchStore,
  writeDispatchStore,
  upsertDispatchRecord,
  removeDispatchRecord,
  type DispatchRecord,
  type DispatchRecordInput,
} from "./driver-shared.ts";
// AC152：派发前过滤的【可组合谓词列表】单一实现（driver-filters.ts）。worker 的派发环消费
// applyTaskFilters（函数级复用，⛔ 不各写一遍）。readTaskStatus 亦上收到 driver-filters.ts，
// 本文件 re-export 保持旧 import 面（worker-driver.test.mjs / computeLandingState 等）。
import { applyTaskFilters, makeFilterContext, computeDispatchExclusion, readTaskStatus, advanceRetryCap, reconcileNeedsHumanWithDisk, RETRY_CAP_DEFAULT, lastExitedNotLandedReason, exitedNotLandedAttempts, formatExitedNotLandedReason, syncDocDevelopBidirectional, queueBookkeepingCommit, flushBookkeepingCommits, pendingBookkeepingFiles, WORKER_OUTCOME_REL, relaxedDispatchEntry, judgeDeps, taskBranchAheadOf, readTaskStatusAtMergeTarget, type RetryState, type ExitedNotLandedAttempt, type NeedsHumanKind, type FilterTraceEntry } from "./driver-filters.ts";
export { readTaskStatus, lastExitedNotLandedReason, exitedNotLandedAttempts, WORKER_OUTCOME_REL } from "./driver-filters.ts";
// GOAL-037（AC-366）：放宽账本的【写入器】与【读取器】（AC-363）。⛔ 路径字面量只经它的
// `RELAXED_DISPATCH_REL`；⛔ 本文件不复写第二份 jsonl 解析（名额 / 「不连锁」的读数源 = 它的
// `readRelaxedDispatchLedger`，经 `FilterContext.relaxedTaskIds` 传给谓词）。
// 依赖方向：worker-driver → relaxed-dispatch-ledger → driver-filters（无环；⛔ driver-filters 反向
// import 它会成值环，`import-graph-check` 的 valueSccs 棘轮钉在 0）。
import { appendRelaxedDispatch, buildRelaxedDispatchReport, readRelaxedDispatchLedger, type AppendResult } from "./relaxed-dispatch-ledger.ts";
// GOAL-037（AC-367）自动收紧：判定 + 写控制态的**单一实现**在 touches-relax-tighten.ts（⛔ 本文件
// 不重写判定、⛔ 不自己写控制态 json——`applyAutoTighten` 内部走 domain 的 read/writeControlState）。
// 依赖方向：worker-driver → touches-relax-tighten → {relaxed-dispatch-ledger, touches-relax-config,
// domain/control-state}（无环：tighten 不 import driver-filters / worker-driver）。
// `loadTouchesRelaxConfig` 也取自它复用的 AC-364 配置读取器（⛔ 本文件不解析 config.yml）。
import { applyAutoTighten, evaluateAutoTighten, toRoundRecord, type AutoTightenRoundRecord } from "./touches-relax-tighten.ts";
import { loadTouchesRelaxConfig } from "./touches-relax-config.ts";
// AC155：并发 cap / 轮询间隔 / 协调地板的单一真相源（drivers.yml 经 driver-config 加载，⛔ 不各写一份字面量、
// ⛔ 不再读 QUAY_MAX_TASK_SUBAGENTS env——env 源已并入声明式配置）。
import { defaultDriverConfig, loadDriverConfig, driverCap } from "./driver-config.ts";
// AC153：核心不变式单一实现（「⛔ 不信执行者自述，用独立量复核」）+ DriverResult 词表强制含
// not-evaluated。computeLandingState 消费它（⛔ 不各写一遍 exitCode/自述判定）。
import { verifyIndependently, type DriverResult } from "./driver-result.ts";
// AC153：re-export verifyIndependently 值——测试用「同一函数身份」证两 driver 共用单一实现（⛔ 非平行副本）。
export { verifyIndependently } from "./driver-result.ts";
export type { DriverResult } from "./driver-result.ts";
// 名字→真实任务 id 的绑定（gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption）：本文件
// 多处把 worktree/分支名【当作任务 id】去查状态或路径。名字掉了后缀（实测 2026-09-15）时逐字相等判据
// 全数落空 ⇒ 用截断名查真实任务库 ⇒ 判 `unreadable`（"读不懂"的伪装）或找不到路径。resolveTaskName /
// resolveWorktreeTaskId 是那条绑定的单一实现，⛔ 不在此另写前缀匹配。
import {
  listTaskIds,
  listWorktrees,
  parseWorktreePorcelain,
  resolveTaskName,
  resolveWorktreeTaskId,
  taskIdFromBranch,
  worktreeMatchesTask,
} from "./fast-mode-telemetry.ts";
import { isDue } from "./routine-scheduler.ts";
// 门②「cwd 在该 worktree 内的活进程」直接量单一真相源（gap-worktree-remove-orphans-probes 的 /proc
// 枚举器 enumerateProcs + cwdUnder——⛔ 不手搓 /proc 扫描，同 concurrent-batch-scheduler.ts 的 in-flight
// worktree 活性判定）。reaper 步骤亦复用同一脚本（--worktree <path> 模式，先 reaper 再 remove）。
import { enumerateProcs, cwdUnder, type ProcInfo } from "./worktree-process-reaper.ts";
// AC151：worker 继承 Layer 0（driver-runtime：profile/liveness/loop/stopCondition）+ Layer 1a
// （task-processing：source/select）。⛔ 不各写一遍 launchArgv/liveness/shuffle/readyPoolCheck/
// selector——全部经 import 消费单一实现。runAsync 只 import 不 re-export（本文件内部用，非公开面）。
import {
  splitArgs,
  launchArgv,
  runAsync,
  defaultLivenessCheckArgv,
  runLivenessCheck,
  runLivenessCheckAsync,
  LIVENESS_CHECK_TIMEOUT_MS,
  shuffle,
  defaultReadyPoolArgv,
  readyPoolCheck,
  defaultSelectorArgv,
  parseSelectorOutput,
  appendHeartbeatLine,
  runSelectorWorker,
  type SelectorFailClosedDetail,
  kindStopRequested,
  kindStopProbe,
  makeStopCondition,
  registerKindStop,
  resolveKernelSibling,
  kernelSiblingArgv,
  resolveKernelScriptsDir,
  resolveKernelPluginRoot,
  resolveKernelShellSibling,
  resolveQuaySrcModule,
  type LivenessResult,
  // dispatch wake events（gap-event-dispatch-wakeup-fallback）：事件 carrier + 去抖队列 + store 侧生产者。
  DISPATCH_WAKE_EVENTS_REL,
  DISPATCH_WAKE_CURSOR_REL,
  DISPATCH_WAKE_CLASSES,
  WAKE_EVENT_COALESCE_MS_DEFAULT,
  appendDispatchWakeEvents,
  readDispatchWakeCursor,
  replayDispatchWakeEvents,
  writeDispatchWakeCursor,
  DispatchWakeQueue,
  DispatchWakeObserver,
  type DispatchWakeClass,
  type DispatchWakeEvent,
  type DispatchWakeObserverReading,
} from "./driver-runtime.ts";
// worker 进程名解析（resolveWorkerProcessName）已随进程身份判定迁到 driver-shared.ts。
// 机械 fan-in（gap-fan-in-driver-mechanical-orchestration / SPEC-fan-in-driver-mechanical-
// orchestration-2026-08-27）：suite 不再 detach（setsid+&+disown 孤儿）——改由 driver 直接 spawn 并 wait
// （进程级父子，ppid 指向 driver，AC3）。复用 suite-driver.ts 的 spawnSuiteAndWait（同一单飞槽语义 +
// 静默看门狗，⛔ 不新写一份 suite 生命周期）。suiteLockBase 读 TS 侧单一真相源槽路径。
import { spawnSuiteAndWait, type SuiteOutcome, type SuiteRunResult } from "./suite-driver.ts";
import { suiteLockBase } from "./suite-lock-slots.ts";
// gap-ac271-finish-step-needs-self-acting-carrier：release 收尾步的【自作用】载体。AC-271 的两种合规
// 形态里，SPEC §12.2 把版本 tag 钉在合回 develop 的合并点上 ⇒ `tag --points-at <branch>` 恒空 ⇒ 形态 (b)
// 对按规程切的版结构上不可达 ⇒ **删除是唯一可达的合规形态**，整条长期保证全压在收尾这一步上。而这一步
// 此前只靠人记得（实测 3 次：v0.10.0 / ac4-reading / v0.11.0 的残留与零痕迹消失）。与本步同族——
// janitor 走 AC-271【同一份枚举】，红且被 tag 持有者【经 release-branch-finish.sh】结束（⛔ 不自己
// `git branch -D`），无许可者【留在原地】（判据必须继续抓到的形态）；结果进本轮 round 记录（生产载体）。
import { runReleaseBranchJanitor, type JanitorResult } from "./release-branch-janitor.ts";
// D7：机械 fan-in 的 bucket suite 绿后，把本轮 suite 状态镜像到权威载体 full-suite-state.json
// （复用 mirror-full-suite-state.ts 的 build/write/skip 单一实现，⛔ 不另写一份 state shape）。
import { buildMirrorState, writeMirrorState, shouldSkipMirrorWrite, readCurrentState } from "./mirror-full-suite-state.ts";
// D7：laneCount 取 full-suite-runner.ts 的 defaultLaneCount（nproc-derived 单一真相源，读宿主 + QUAY_MAX_*
// 定义点，⛔ 不写字面量 1——concurrency-literal-check P4 会把 `laneCount: 1` 判为未声明并发字面量违规）；
// readLoadAvg 同源（/proc/loadavg 1min，verification-round 的 load 轴——与 full-suite-runner 同一读法）。
import { defaultLaneCount, readLoadAvg } from "./full-suite-runner.ts";
// gap-fan-in-suite-refusal-reports-as-suite-red AC1/AC2：suite log 里「本轮没跑（拒绝）」的标记前缀。
// ⛔ 前缀的唯一真相源在 full-suite-runner.ts（writer 侧）——本层是 reader，import 同一常量而不是自己
// 写一份字面量（两份前缀 = 漂移，硬规则 5b：改了 writer 忘了 reader 时判据静默恒假）。
import { SUITE_LOG_NOT_RUN_PREFIX, SUITE_LOG_RUN_START_PREFIX } from "./full-suite-runner.ts";
// gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable — the per-run cgroup OOM evidence
// TYPE (written by full-suite-runner.ts, read here for the `suite-oom` red classification). Type-only:
// the leaf module imports nothing back (⛔ no cycle, hard-rule 5b — one definition of the evidence shape).
import type { SuiteMemoryEvidence } from "./full-suite-runner-types.ts";
// gap-verification-round-bound-to-quay-shaped-suite-entry：第三方项目（无 scripts/test.sh，suite 由它自己的
// loop.test_command 跑）不经 full-suite-runner ⇒ 那条唯一 writer 不在路径上 ⇒ /tests 的
// verification-round.jsonl 结构性不产生（web 恒显示「未接入」）。本层补写【复用既有 shared writer】
// pre-verified-round-record.ts 的 builder + appender（⛔ 不新造第三个 writer；该模块的 CLI main 由
// isDirectEntry 守卫，import 不触发执行）。
import { buildPreVerifiedRoundRecord, appendPreVerifiedRound } from "./pre-verified-round-record.ts";
// gap-worker-ac-check-shortcircuit：finishAsync 在 spawn 机械 fan-in 前查 worktree 任务体 AC/DoD 全勾。
// ⛔ 不新造计数函数——复用 flip 闸 fan-in-ac-completion-gate.ts 的 flipAcGateVerdict（与机械 fan-in
// step 6.5 ac-precheck / step 8 ac-gate 同源，countCompletionCheckboxes / isLandedCodeComplete 单一真相源）。
import { flipAcGateVerdict } from "./fan-in-ac-completion-gate.ts";
// gap-fan-in-instrument-availability-self-check：仪器可用性读数（分类器 / reaper 是否可解析）的类型。
// ⛔ `import type`（编译期擦除）——运行期符号仍经 loadFfMergeModule 的动态 import 取（见其注释）；若改成
// 值 import，Core 源码树字面量就会以【静态边】进入本 kernel 的 bundle，而它必须仍由 coreSrcAliasPlugin
// 按同一处 specifier 内联。
import type { InstrumentProbe } from "../../packages/quay/src/fan-in/ff-merge.ts";
export {
  splitArgs,
  launchArgv,
  defaultLivenessCheckArgv,
  runLivenessCheck,
  runLivenessCheckAsync,
  LIVENESS_CHECK_TIMEOUT_MS,
  shuffle,
  defaultReadyPoolArgv,
  readyPoolCheck,
  defaultSelectorArgv,
  parseSelectorOutput,
  runSelectorWorker,
  makeStopCondition,
  type LivenessResult,
} from "./driver-runtime.ts";
// 环境级签名（单一真相源 = driver-runtime.ts，见该处「为什么这份表住在 Layer 0」）：① `quay driver
// start` 的启动冒烟与 ② 本文件的快速死亡分类器**必须共用同一份清单**（两份 = 漂移：签名加在一处、
// 另一处静默漏判）。方向只能这一个——worker-driver 已从 driver-runtime import，反向会造出新的
// value SCC（import-graph-check 是 shrink-only 棘轮，基线 valueSccs=0 ⇒ 直接红）。
import { matchEnvironmentFatalSignature, dispatchProvenance, type DispatchProvenance, type ArgvSource } from "./driver-runtime.ts";
export { ENVIRONMENT_FATAL_SIGNATURES, type EnvFatalSignature } from "./driver-runtime.ts";
export { dispatchProvenance, readTranscriptRealModel, type DispatchProvenance, type ArgvSource } from "./driver-runtime.ts";
// 常驻池的 retry/backoff 状态拥有者（AC-914 / GOAL-909）：状态与转移住在 worker-pool.ts 的
// `export class WorkerPool`（`#retryState` / `#backoffState` 私有字段），本文件只持有一个实例。
// 快速死亡退避的【整簇实现】同时迁到了那里——下面 re-export 旧名字，既有消费者
// （plugin/test/helpers/*、plugin/test/worker-driver-*.test.mjs）的 import 面逐字不变。
// ⛔ 方向只能这一个：worker-pool.ts 不 import 本文件（否则成 import cycle，import-graph-check 直接红）。
import {
  QUICK_DEATH_BACKOFF_DEFAULT,
  WorkerPool,
  WORKER_STDERR_TAIL_MAX_BYTES,
  classifyQuickDeathCause,
  isQuickDeath,
  normalizeAssertionSignature,
  recordQuickDeathBackoff,
  type ExitedNotLandedOutcome,
  type QuickDeathBackoffConfig,
  type QuickDeathCause,
  type QuickDeathRecord,
  type WorkerOutcomeEvent,
} from "./worker-pool.ts";
export {
  BUILTIN_OUTCOME_HANDLER_IDS,
  ENV_FATAL_FANOUT_WINDOW_MS,
  QUICK_DEATH_BACKOFF_DEFAULT,
  WorkerPool,
  WORKER_STDERR_TAIL_MAX_BYTES,
  backoffDelayMs,
  classifyQuickDeathCause,
  classifyQuickDeathEvidence,
  environmentFatalHaltReason,
  exitedNotLandedStopNote,
  isBackedOff,
  isQuickDeath,
  newQuickDeathBackoffState,
  normalizeAssertionSignature,
  parseRateLimitResetAtMs,
  quickDeathSignature,
  recordQuickDeathBackoff,
  registerBuiltinOutcomeHandlers,
} from "./worker-pool.ts";
export type {
  ExitedNotLandedOutcome,
  NeedsHumanDeclaration,
  OutcomeDispatchReport,
  OutcomeHandlerUnit,
  OutcomeTransition,
  OutcomeTransitionResult,
  QuickDeathBackoffConfig,
  QuickDeathBackoffState,
  QuickDeathCause,
  QuickDeathClassification,
  QuickDeathLiveness,
  QuickDeathRecord,
  WorkerOutcomeEvent,
} from "./worker-pool.ts";
// 可恢复长实验的簿记（manifest / checkpoint / 身份指纹 / resume 计划）住在 experiment-manifest.ts；
// 本文件只 import 它的纯函数来把「哪些 stage 已付过钱」写进派发 prompt（见 experimentResumeClause）。
// ⛔ 反向 import 会造新的 value SCC（import-graph-check shrink-only 棘轮，基线 valueSccs=0 ⇒ 直接红）。
import {
  experimentStateDir,
  invalidationsFile,
  readManifest,
  readCheckpoints,
  planResume,
  computeIdentity,
  resolveCommit,
  resolveHost,
} from "./experiment-manifest.ts";
import { computeDocCheckFaceKey, readDocCheckCache, writeDocCheckCache } from "./doc-check-cache.ts";
import { runPushLagCheck, resolvePushLagThresholdMs, type PushLagOutcome } from "./fan-in-push-lag-check.ts";
import { parse as parseYaml } from "yaml";
// gap-arch-worker-fan-in-extract-from-worker-driver：机械 fan-in 区域（含其独占的工具面：scoped 门 /
// doc-check 命令解析、kernel sibling argv 前缀、scoped-gate 缓存写入签名、ff-merge 模块加载与仪器摘要）
// 已抽到 worker-fan-in.ts。该模块 ⛔ 不反指本文件 ⇒ 无值环（AC4）；下面两条语句是【同一处】的两半：
//   · import —— 本文件仍需【直接调用】的少数符号（⛔ `export { … } from` 不建立本地绑定，不能替代）；
//   · re-export —— 保持既有 test 文件对 worker-driver.ts 的 import 面逐字不变（AC2），零测试迁移成本。
//
// 机械 fan-in 步链【不含】archguard 结构闸步（gap-fan-in-remove-archguard-gate：零发火、零指引、
// 27s/次串行关键路径），已降级为【按需命令】——⛔ 不是静默消失，需要结构信号时手动跑：
//   node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <repo-root>
// 步链本体（连同该说明的完整正文）现随机械 fan-in 一并住在 worker-fan-in.ts；此处留指路牌，使读本文件
// （机械 fan-in 的驱动侧入口）的人在同一处看得到这件事。
import {
  runMechanicalFanIn,
  spawnMechanicalFanIn,
  appendCompleteGateEvent,
  scopedGateKey,
  writeScopedGateCache,
  scopedGateCacheWriteSignature,
  // 旧锁归属口径（按 (task, runId) 取最后一组）。⛔ 它**只**被 readAttemptPhaseTimestamps 当负控制
  // 对照读（legacyJoin）；新归属键是**尝试窗口**。注意：下面的 `export { … } from "./worker-fan-in.ts"`
  // 块里同名的那一条**只是再导出**，不产生本地绑定——本行才让本模块内能用它。
  readFanInLockHold,
  resolveScopedGateCommand,
  // suite 日志失败行解析（gap-suite-failure-attribution-third-party-layout 的实现）随本模块对 fan-in 的
  // 反向依赖迁到 worker-fan-in.ts —— 机械 fan-in 的【本轮重跑失败文件】也要这份读数，而 worker-fan-in
  // ⛔ 不能 import 本文件（值环）。单一真相源住在被依赖的下层，本文件只 re-export 给既有消费者。
  parseSuiteLogFailures,
  failingTestFilesFromSuiteLog,
  // gap-fanin-suite-gate-no-baseline-equivalent-exception：既存红死锁的电路断路器（AC4）。判定住在
  // worker-fan-in.ts（耐久载体的写者与签名的定义处），本文件只消费它的读数 ⇒ 单一真相源。
  baselineRedDeadlockReading,
  // gap-worker-verify-condenser：worker 会话内验证入口（--verify-run / --verify-rerun）复用 fan-in 的
  // 失败文件解析 + 签名比较 + 命令解析，⛔ 不复制第二份实现（值环方向：worker-fan-in ⛔ import 本文件）。
  readFailedTestFiles,
  parseFailureSignatures,
  compareFailureSignatures,
  resolveRerunCommand,
  mechSh,
  // gap-verify-run-baseline-worktree-lacks-dist：基线树的预构建 dist 与 fan-in 基线 A/B / 任务侧
  // **同一入口**（同一套 build 命令 + 按 HEAD^{tree} 键控的复用）——⛔ 不复制第二份构建逻辑。
  ensurePrebuiltDist,
  type PrebuiltDistSource,
  combinedOutput,
  scopedGateCommandFor,
  defaultMechanicalSuiteCommand,
  workerDriverSelfInvocation,
  type FailureSignature,
  type FailureSignatureParse,
  type FailedTestFilesReading,
  type BaselineEquivalenceVerdict,
  // 当前 develop 红签名集（`gap-develop-red-set-writer`）：读取 / 纯维护 / **唯一的落盘函数**——
  // 三者都 import 到本模块的本地绑定里（⛔ 下面那条 `export { … } from` 只是再导出，不建立绑定），
  // `applyDevelopRedObservation` 与 `--mechanical-fan-in` 入口用的就是这个绑定。
  readDevelopRedSet,
  maintainDevelopRedSet,
  markDevelopRedNotEvaluated,
  // 绿轮无观测（`gap-develop-red-set-honest-not-evaluated-on-green-round`）：第三态的**另一个**成因——
  // 「这一轮没测量」而不是「测量失败」。⛔ 二者不得共用一条落盘路径上的同一个 token。
  markDevelopRedGreenRoundNoObservation,
  writeDevelopRedSet,
  // 派生读数 + 阈值动作（`gap-develop-red-set-no-priority-signal`）：读数/判定/立案 spec 都在
  // `worker-fan-in.ts`（与载体形状同处），本文件只负责在**唯一写点**上启用动作并落盘。
  DEVELOP_RED_PRIORITY_THRESHOLDS,
  developRedPrioritySignal,
  developRedReadingReport,
  developRedPriorityTaskSpec,
  existingDevelopRedPriorityFiling,
  // AC2 的段内终止条件（解析不出 ⇒ 同段不再 spawn）。⛔ 它只收 `cli-not-resolvable` 一类失败。
  existingDevelopRedPriorityAttempt,
  fileDevelopRedPriorityTask,
  type DevelopRedSetReading,
  type DevelopRedPrioritySignalRecord,
  type DevelopRedPriorityTaskSpec,
  type DevelopRedPriorityThresholds,
  type DevelopRedReading,
  type DevelopRedState,
  runGoalMergeFanIn,
  appendGoalMergeResultEvent,
  // SPEC §4.7 裁定⑫：goal 并入红的 gap 立案（worker-driver 侧）。
  fileGoalBranchUnmergedGaps,
  type GoalBranchGapFilingResult,
  // 过程日志文件名（`.quay/fan-in-<task>-<runIdSafe>.log` 的**唯一**命名函数——`readAttemptPhaseTimestamps`
  // 按它定位本次尝试的过程日志，⛔ 不在这里重算 sanitize）。
  fanInLogFileName,
  type GoalMergeFanInOptions,
  type GoalMergeFanInResult,
  type MechanicalFanInResult,
  // 「是否已落地」的唯一谓词（`landed` / `landed-already`）：机械 fan-in 的落地判定与出口码都用它，
  // ⛔ 不在本文件各写一份 `outcome === "landed"`（那会让新增的 `landed-already` 在此处静默变成「未落地」）。
  isLandedFanInOutcome,
} from "./worker-fan-in.ts";
// 复用给测试/消费者的 import 面：goal-merge 事件读数 + 待执行派生 + 执行侧（同机械 fan-in 的既有面）。
export {
  pendingGoalMerges,
  readGoalMergeRequests,
  readGoalMergeResults,
  type GoalMergeRequest,
  type GoalMergeResult,
  type PendingGoalMerge,
} from "../../packages/quay/src/goal-merge.ts";
export {
  runGoalMergeFanIn,
  appendGoalMergeResultEvent,
  fileGoalBranchUnmergedGaps,
  type GoalMergeFanInOptions,
  type GoalMergeFanInResult,
  type GoalBranchGapFilingResult,
} from "./worker-fan-in.ts";
export {
  parseSuiteLogFailures,
  failingTestFilesFromSuiteLog,
  type SuiteLogFailureParse,
  resolveScopedGateCommand,
  scopedGateCommandFor,
  resolveDocCheckCommand,
  docCheckCommandFor,
  readLoopFanInContract,
  readLoopTestOutput,
  type CapabilityDecl,
  type LoopFanInContract,
  type ScopedGateResolution,
  // gap-worker-verify-condenser：worker 会话内验证入口消费/复用的 fan-in 解析面（测试经 worker-driver
  // 的 import 面拿同一实现，⛔ 不直接 import worker-fan-in 的另一个模块实例）。
  readFailedTestFiles,
  type FailedTestFilesReading,
  type FailureSignatureParse,
  resolveRerunCommand,
  workerDriverSelfInvocation,
  type MechanicalFanInOptions,
  type MechanicalFanInStepVerdict,
  type MechanicalFanInResult,
  mechSh,
  appendFanInStepTrace,
  combinedOutput,
  extractSuiteNotRunLine,
  extractFailureSummary,
  extractFirstFailureLine,
  readFanInLockHold,
  fanInLockFile,
  fanInLockFileNamed,
  fanInLockFileForMergeTarget,
  type FanInLockHandle,
  acquireFanInLock,
  readPreviousGreenSuiteCommit,
  resolveKernelSrcModule,
  appendCompleteGateEvent,
  newMechanicalSuiteRunId,
  defaultMechanicalSuiteCommand,
  suiteRunsOutsideRunner,
  appendDelegatedSuiteRound,
  fanInLogFileName,
  suiteLogFileName,
  newSuiteLogAttemptSuffix,
  pruneTaskSuiteLogs,
  appendFanInTrace,
  // ⛔ 不在此重复导入 readFanInLockHold（上面 `::398` 的 import 面已含它）——重复导入 = Duplicate
  // export 编译错误。它在 readAttemptPhaseTimestamps 里只当**负控制对照**读（见 legacyJoin），
  // 新归属键是尝试窗口，⛔ 不消费它做判定。
  scopedGateKey,
  type ScopedGateCacheEntry,
  readScopedGateCache,
  writeScopedGateCache,
  runMechanicalFanIn,
  spawnMechanicalFanIn,
  mirrorMechanicalFanInSuiteState,
  // 既存红死锁电路断路器（AC4）与其纯函数面（夹具经此处消费，⛔ 不各写一份判定）。
  baselineRedDeadlockReading,
  decideBaselineRedCircuitBreaker,
  compareFailureSignatures,
  parseFailureSignatures,
  failureSignatureSetKey,
  readBaselineRedRounds,
  appendBaselineRedRound,
  type FailureSignature,
  type BaselineEquivalenceVerdict,
  type BaselineRedRound,
  type CircuitBreakerVerdict,
} from "./worker-fan-in.ts";
// gap-ac8-production-surface-billed-per-task — the GLOBAL production-surface registry + splitter live in
// runner-red-parse.ts (the red-parsing family's leaf; ⛔ one definition, consumed by fan-in / verify).
import { splitAttributableFailures } from "./runner-red-parse.ts";

// ── 常量 ───────────────────────────────────────────────────────────────────────────────────────────

/** round 记录（无条件心跳）的仓库相对路径（gitignored 运行时日志，worker-outcome.jsonl 同族）。 */
export const WORKER_ROUND_REL = ".quay/worker-round.jsonl";

// WORKER_DISPATCH_REL 已随 dispatch 载体抽到 driver-shared.ts（本文件 re-export 保持旧 import 面）。

// ── `.quay/live-state.json` — 在飞/相位的字节级、事件驱动快照（gap-live-state-small-carrier-…）───
//
// 载体名 / wire schema / 相位词表都 import 自 core 的零依赖叶模块 `driver-vocab.ts`（读侧
// `observation.readLiveState` 与 `cli/help.ts` 从同一处取）⇒ 写侧与读侧**结构上不可能**对同一文件
// 用不同名字/不同相位词表（⛔ 不在此另抄一份字面量）。
import { LIVE_STATE_REL, LIVE_STATE_SCHEMA, type WorkerLivePhase } from "../../packages/quay/src/driver-vocab.ts";

/** 快照里的一条在飞任务。**字段集是发布契约**（外部消费者按它反序列化）：
 *  ⛔ 新增字段 = breaking change；缺值用 null（workerPid），⛔ 不省略键。 */
export interface WorkerLiveEntry {
  taskId: string;
  runId: string;
  phase: WorkerLivePhase;
  startedAtMs: number;
  workerPid: number | null;
  lastHeartbeatMs: number;
}

export interface WorkerLiveSnapshot {
  schema: typeof LIVE_STATE_SCHEMA;
  writtenAt: string;
  source: "worker-driver";
  inFlight: WorkerLiveEntry[];
}

/**
 * `.quay/live-state.json` 的**唯一写入方**：原子重写（tmp + rename），`writtenAt` = 本次写入时刻，
 * 每条 `lastHeartbeatMs` 同步刷新。调用点是常驻环里的四个事件（见 `LiveStateProjection`）。
 *
 * ⛔ 它是**投影，不是新真相源**：在飞集合的权威仍是 driver 自己的 `running` / dispatch 载体；本文件
 * 只是它的原子快照，读侧据 `writtenAt` 判断是否可信（`observation.readLiveState` 的四态）。
 * ⛔ 写入失败不致命（运行时日志同族），但必须**不静默**：调用方 `#write` 把错误写 stderr。
 */
export function writeWorkerLiveState(
  rootDir: string,
  entries: readonly WorkerLiveEntry[],
  { nowMs = Date.now() }: { nowMs?: number } = {},
): WorkerLiveSnapshot {
  const snapshot: WorkerLiveSnapshot = {
    schema: LIVE_STATE_SCHEMA,
    writtenAt: new Date(nowMs).toISOString(),
    source: "worker-driver",
    inFlight: entries
      .map((e) => ({ ...e, lastHeartbeatMs: nowMs }))
      .sort((a, b) => a.taskId.localeCompare(b.taskId)),
  };
  const file = path.join(rootDir, LIVE_STATE_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // tmp 名带 pid：同进程的并发写仍被单线程串行化；跨进程（异常双 driver）也不会互踩半个文件。
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`);
  fs.renameSync(tmp, file); // rename 在同一文件系统内原子 ⇒ 读者永远看不到半个 JSON
  return snapshot;
}

/** 快照投影的输入：`running` 条目上的 driver 侧已知量。 */
export interface LiveStateInput {
  taskId: string;
  runId: string;
  phase: WorkerLivePhase;
  startedAtMs: number;
  workerPid: number | null;
}

/**
 * driver 侧的相位投影：记住每个在飞任务**在哪个时刻被 driver 观测到哪一相位**，并在四个事件上
 * 重写快照：
 *   ① `spawn`     — worker 进程 spawn 成功（implementing）；
 *   ② `exit`      — 子进程退出（进入落地流水线 ⇒ fan-in；否则 awaiting-land）；
 *   ③ `terminal`  — 终态计算完成 ⇒ 条目离开在飞集；
 *   ④ `heartbeat` — 每轮无条件一次（保底新鲜度），以调用方的**权威在飞集**同步本投影。
 *
 * ⛔ 只用于**写快照**：本类不参与任何派发/判停/重试判定（权威是常驻环的 `running` + 载体读取）。
 * ⛔ 不做相位推导：相位由调用方在它确实知道的时刻传入（spawn / child exit / outcome），不从这里
 * 读别的载体「猜」（硬规则 3b：读不到 ≠ 可以编造）。`nowMs` 可注入 ⇒ 测试能确定性地驱动四个事件。
 */
export class LiveStateProjection {
  readonly #rootDir: string;
  readonly #now: () => number;
  readonly #entries = new Map<string, WorkerLiveEntry>();

  constructor(rootDir: string, { nowMs = () => Date.now() }: { nowMs?: () => number } = {}) {
    this.#rootDir = rootDir;
    this.#now = nowMs;
  }

  /** ① spawn 成功。`workerPid` 为 null = 进程没起来（spawn-failed 也会很快被 `terminal` 收走）。 */
  spawn(input: LiveStateInput): void {
    this.#entries.set(input.taskId, { ...input, lastHeartbeatMs: this.#now() });
    this.#write();
  }

  /** ② worker 进程退出。`fan-in` = 立刻进入落地流水线；`awaiting-land` = 不会跑 fan-in（非零退出 /
   *  spawn 失败 / 无 worktree），实现已结束、终态与落地判定尚未完成。 */
  exit(taskId: string, phase: "fan-in" | "awaiting-land"): void {
    const entry = this.#entries.get(taskId);
    if (entry == null) return; // 未观测到 spawn（或已终态）⇒ 不凭空造条目
    entry.phase = phase;
    this.#write();
  }

  /** ③ 终态计算完成：条目离开在飞集。返回是否真的有条目被移除（可区分「移除了」与「本就不在」）。 */
  terminal(taskId: string): boolean {
    const removed = this.#entries.delete(taskId);
    if (removed) this.#write();
    return removed;
  }

  /** ④ 每轮心跳：以调用方的权威在飞集同步投影（补上冷启动/接管条目、移除已不在飞者），并刷新
   *  `writtenAt` / 每条 `lastHeartbeatMs`。⛔ 传进来的 `phase` 就是权威相位（调用方在转换点写过）。 */
  heartbeat(known: readonly LiveStateInput[]): void {
    const now = this.#now();
    const ids = new Set(known.map((k) => k.taskId));
    for (const id of [...this.#entries.keys()]) {
      if (!ids.has(id)) this.#entries.delete(id);
    }
    for (const k of known) this.#entries.set(k.taskId, { ...k, lastHeartbeatMs: now });
    this.#write();
  }

  /** 当前投影（排序后的克隆）——测试/取证用；⛔ 消费方不应把它当权威在飞集。 */
  snapshot(): WorkerLiveEntry[] {
    return [...this.#entries.values()]
      .map((e) => ({ ...e }))
      .sort((a, b) => a.taskId.localeCompare(b.taskId));
  }

  #write(): void {
    try {
      writeWorkerLiveState(this.#rootDir, [...this.#entries.values()], { nowMs: this.#now() });
    } catch (err) {
      // 运行时日志同族的失败语义：不致命，⛔ 但绝不静默（静默会让「载体停更」与「一切正常」同形）。
      process.stderr.write(
        `worker-driver: live-state write failed — ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
  }
}

/** 终态枚举：**completed（退出码 0 且落地——成功态就是它）** / exited-not-landed（退出码 0 但没落地）/
 *  failed（非零退出）/ killed（被信号杀）/ timed-out（超时 SIGTERM）/ spawn-failed（起不来）/
 *  not-dispatched（halt 未派）。
 *
 *  🔴 词表陷阱（gap-worker-outcome-final-state-landed-is-a-dead-value）：同一条 outcome 记录里的
 *  `mechanical_fan_in.outcome` 用的是**另一个**词表（`MechanicalFanInOutcome`：`"landed"` /
 *  `"landed-already"` / `"red"`）。两者描述同一个事件
 *  （机械 fan-in 是否落地）却**不同名** ⇒ `landed` 极易被写进 `final_state`。实测生产载体
 *  `.quay/worker-outcome.jsonl` 里有 **1** 条这样的记录（2026-08-28，一次手工 fan-in 的手写落盘，
 *  非本文件任何代码路径所写）。**后果**：任何按 `final_state == "landed"` 统计吞吐的消费者读到 **0**，
 *  与「系统完全停摆」同形、且不可区分（硬规则 3b/4b）——本任务的定量复核作者本人就在这里栽过一跤
 *  （见 `docs/analysis/suite-got-5x-faster-and-throughput-did-not-follow.md` §6）。
 *  ⇒ `landed` ⛔ 不是本词表的取值；**成功态是 `completed`**。
 *  **enforce**：`assertFinalState` 在唯一落盘闸 `appendOutcomeToFile` 上拒收词表外的取值
 *  （硬规则 9：给规则造产物，不靠提醒；硬规则 3b：写不对 ⇒ 不得与「合格」同形）。 */
export const FINAL_STATES = ["completed", "exited-not-landed", "failed", "killed", "timed-out", "spawn-failed", "not-dispatched"] as const;

/** `v` 是否为 `final_state` 词表内取值（`FINAL_STATES.includes` 的类型谓词版——供落盘闸与读者共用，
 *  ⛔ 不各写一份词表副本）。 */
export function isFinalState(v: unknown): v is (typeof FINAL_STATES)[number] {
  return typeof v === "string" && (FINAL_STATES as readonly string[]).includes(v);
}

/** 落盘闸把关：`final_state ∉ FINAL_STATES` ⇒ **抛**（⛔ 不静默写入、⛔ 不归一化伪造成合法值——
 *  归一化会把「写错了」变成「写对了」，正是硬规则 3b 禁止的「读不懂 ⇒ 与合格同形」）。
 *
 *  **它为什么不是恒真闸**：本文件四个 outcome 构造器（computeOutcome / computeAdoptedOutcome /
 *  computeOrphanFinalizedOutcome / computeHaltedOutcome）都只产出词表内取值 ⇒ 生产路径上本断言
 *  不可达，**恰恰因此它才是测量**（硬规则 4）——它拦的是「未来某个调用方 / 重构 / 手工脚本写进一个
 *  词表外的取值」。没有它，2026-08-28 那条 `final_state:"landed"` 就是**静默**落盘的；
 *  负控制见 `plugin/test/worker-driver.test.mjs`（传 `"landed"` 必须抛，传词表内取值必须不抛）。 */
export function assertFinalState(value: unknown, ctx: string): void {
  if (isFinalState(value)) return;
  const trap =
    value === "landed" || value === "red"
      ? ` — ${JSON.stringify(value)} 是 mechanical_fan_in.outcome 的取值，⛔ 不是 final_state；成功态写 "completed"`
      : "";
  throw new Error(
    `worker-driver: refusing to write an out-of-vocabulary final_state ${JSON.stringify(value)} (${ctx})${trap}. ` +
      `Known final_state values: ${FINAL_STATES.join(" | ")}`,
  );
}

/** 驱动对 exited-not-landed 的退出码（gap-worker-driver-fake-completion-exit-0：exit 0 ≠ 落地，
 *  区别于 spawn-failed=2 / killed=128+sig / timed-out=128+SIGTERM=143 / failed=worker 码）。 */
export const EXITED_NOT_LANDED_EXIT = 3;

// ── GOAL-037（AC-366）：把一次【真实放宽放行】落进 AC-363 的账本 ─────────────────────────────────────
//
// 为什么写面在**这里**而不是 `driver-filters.ts`（本条 Plan §3 的落点）或 AC-363 的模块里：
// ① `driver-filters.ts` **不能** import 账本模块 —— `relaxed-dispatch-ledger.ts` 已从它取
//    `WORKER_OUTCOME_REL`，反向 import 成**值环**，而 `import-graph-check` 的 shrink-only 棘轮把
//    `valueSccs` 钉在 0（实测：本 worktree 上 `files=476 edges=1369 value 1248 type 121 valueSccs=0`）。
// ② 谓词必须保持**纯**（不写盘）：放行决策在 `judgeLiveRelax` 里做，写入只发生在**派发那一刻**。
// 于是映射（trace 条目 → 五键）与写入都在调用方，且**只有这一处**。
//
// ✅ 复用 AC-363 的写入器 `appendRelaxedDispatch`（它自己走 `RELAXED_DISPATCH_REL`）——⛔ 本文件不写
// 第二个账本路径字面量（硬规则 1：路径的单一来源是那个导出）。

/** 把一条【trace 条目】映射成 AC-363 的 `RelaxedDispatchRecord` 五键并追加写一行账本。
 *
 *  ⛔ 失败**不抛**：调用方是派发环，账本写不进去不得让一次已经判定放行的派发失败 —— 但**必须留痕**
 *  （返回的 `AppendResult.reason` 指名字段，由调用方打印）。这与 `appendRelaxedDispatch` 的
 *  fail-closed 拒写是同一件事的两端：拒写 + 留痕 ⇒ 半个字节都不落盘，且「没写」不是静默的。 */
export function recordRelaxedDispatch(root: string, entry: FilterTraceEntry, opts: { nowMs: number }): AppendResult {
  return appendRelaxedDispatch(root, {
    task: entry.task,
    // ⚠️ **单** blocker：AC-362 的 trace 形状就是单 blocker（`FilterTraceEntry.blocker` 的顺序确定 =
    // `ctx.inFlight` 里第一个重叠者），⛔ 本条不得凭空把它扩成多对手。无 blocker ⇒ 空数组 ⇒ AC-363
    // 的校验拒写（放宽若无对手，就不是放宽）。
    blockers: entry.blocker === null ? [] : [entry.blocker],
    overlapFiles: entry.overlapFiles,
    // ⛔ 缺值**原样**传（`null`）：AC-363 的校验会 fail-closed 拒写并指名字段，⛔ 不折成 0
    // （缺值与「等了 0 分钟」形状必须不同，硬规则 6/3b）。
    waitedMinutes: entry.waitedMinutes,
    // 注入的 now（⛔ 不用裸 `Date.now()` —— 那是第二份时刻读数，测试不可判）。
    dispatchedAt: new Date(opts.nowMs).toISOString(),
  });
}

// ── GOAL-037（AC-367）：轮末的自动收紧一步 ────────────────────────────────────────────────────────
//
// 三态（硬规则 3b），由本函数的**返回值本身**表达，⛔ 不靠调用方判：
//   · `null`   —— 本步**没跑**：`loop.touches_relax` 未声明 / `mode: off` / 读不懂。放宽没启用时
//                 没有「放宽预算」可收紧 ⇒ 这不是「跑过且未超阈值」，⛔ 两者不得同形（AC8）。
//   · 对象      —— 本步**跑了**，带 verdict / reason / 分步读数 / 实际阈值 / 是否真的落盘。
//
// 判定与写盘都委托 `touches-relax-tighten.ts`（单一实现）；本函数只负责「跑不跑」与装配轮记录。
// ⛔ 此处**不吞异常也不能吞**：轮末一步抛错会被驻留环的 error 边界记成 action=error 轮（error_step
// 指到 auto-tighten），⛔ 不静默跳过——「本步炸了」与「本步没跑」必须可分。
export function runAutoTightenPass(root: string, nowMs: number): AutoTightenRoundRecord | null {
  const load = loadTouchesRelaxConfig(root);
  // `shadow` / `live` 才跑：这两态是「放宽这件事开着」的两个档（影子期不放行但读数在积累）。
  if (load.state !== "shadow" && load.state !== "live") return null;
  const config = load.config ?? { mode: "off" as const, shared_files: [], never_relax: [] };
  // 读数复用 AC-363 的报告（⛔ 本文件不读 relaxed-dispatch.jsonl / worker-outcome.jsonl 这两份载体
  // 的第二个解析器；硬规则 1：口径单一来源）。
  const report = buildRelaxedDispatchReport(root, { nowMs });
  const decision = evaluateAutoTighten(root, { nowMs, config, report });
  const applied = applyAutoTighten(root, decision);
  // 拒写（verdict 非 halt / 已 halted）不是错误，但**不静默**：`applied:false` + verdict 在轮记录里
  // 逐字可读，故「没收紧」的成因不需要从「收紧没生效」里猜。
  return toRoundRecord(decision, applied);
}

/** 并发上限的旧 env 定义点（concurrency-literal-check 的旧旋钮①）。AC155：env 源已退役——并发缺省
 *  改读 driver-config 的 drivers.yml（loadDriverConfig / driverCap 单一真相源）。本常量保留仅为历史
 *  引用/命名稳定性，⛔ 不再是并发解析的输入。 */
export const MAX_TASK_SUBAGENTS_ENV = "QUAY_MAX_TASK_SUBAGENTS";

// WORKER_PROCESS_NAME / resolveWorkerProcessName 已抽到 driver-shared.ts（duration-report 必须用同一份
// 判定；本文件 re-export 保持旧 import 面）。见该文件「worker 进程身份」一节。

/** 常驻循环【无在飞 worker 且瞬时 WAIT】时的轮询间隔（ms，测试缝经 --interval 传小值）。与
 *  promotion-driver 的 INTERVAL_MS_DEFAULT 同语义：resource-gate-wait / pool-empty 是瞬时态
 *  （闸随负载降会放行、池随 promotion-driver 持续补），等 intervalMs 后重读而非退出
 *  （gap-worker-driver-stopreason-latch-permanent-stop）。AC155：值从 driver-config 的
 *  drivers.yml 派生（单一真相源，⛔ 本文件不再有独立字面量）。 */
export const RESIDENT_INTERVAL_MS_DEFAULT = defaultDriverConfig().worker.intervalMs;

/** 协调地板（gap-worker-driver-reconcile-interval，SPEC §5.5）的缺省周期：至少每 N 秒协调一次，
 *  哪怕所有边沿事件（worker 退出）都丢了 ⇒ 降级「慢但正确」而非「静默停摆」（AC155 AC3 兜底轮询）。
 *  缺省【保守】——协调一趟只是读文件+扫进程+算 diff（配合异步化后廉价且有界），300s = 5 分钟：
 *  远小于停摆窗口（今日实测 1h48m），又不会高频重算 ready 池浪费资源（硬规则 4 推论：成本结构已知
 *  为「廉价」后才设值）。AC155：值从 driver-config 的 drivers.yml 派生（单一真相源）。 */
export const RECONCILE_INTERVAL_SECS_DEFAULT = defaultDriverConfig().worker.reconcileIntervalSecs;

// ── 纯函数（可单测） ───────────────────────────────────────────────────────────────────────────────

/**
 * 一条结构化 outcome 记录（SPEC §4③ 字段齐全 + 直接量 + 超时标记 + 落地判定 + transcript session_id）。
 * @returns {object} { ts, task, selector_reason, exit_code, signal, wall_clock_ms, final_state,
 *   failure_reason, started_at, ended_at, worker_pid, run_id, in_flight_count, timed_out, session_id }
 *   ＋ 快速死亡时追加 `quick_death_cause`（"environment-fatal" | "transient-external" | "ordinary" |
 *   "unclassifiable"；非快速死亡 ⇒ 缺键。见下方发射点注释）
 *   ＋ 捕获到 worker stderr 尾部时追加 `worker_stderr_tail`（未捕获 ⇒ 缺键）。
 */
export function computeOutcome({
  task,
  selectorReason,
  exitCode,
  signal,
  startedAtMs,
  endedAtMs,
  workerPid,
  runId,
  spawnError = null,
  inFlightCount = 1,
  timedOut = false,
  landed = null,
  landReason = null,
  sessionId = null,
  lockWaitMs = null,
  lockHoldMs = null,
  stderrTail = null,
  shortCircuit = null,
  workerExitedAtMs = null,
  faninEndedAtMs = null,
  phases = null,
}: {
  task: string;
  selectorReason: string;
  exitCode: number | null;
  signal: string | null;
  startedAtMs: number;
  endedAtMs: number;
  workerPid: number | null;
  runId: string;
  spawnError?: string | null;
  inFlightCount?: number;
  timedOut?: boolean;
  landed?: boolean | null;
  landReason?: string | null;
  /** worker stderr 的【末尾】捕获（runOneWorker 边转发边留的尾部窗口）。null = 未捕获（未 spawn /
   *  孤儿 finalize 等无子进程路径）。它同时是成因分类的第二个判定面（`classifyQuickDeathEvidence`）
   *  与生产载体字段 `worker_stderr_tail` 的来源——本条缺陷的一个成因就是「worker stderr 以
   *  stdio:"inherit" 流走，判定面与载体都看不到它」。 */
  stderrTail?: string | null;
  /** 本次尝试的 transcript session id（gap-worker-task-transcript-access-webui AC1：spawn 传
   *  `--session-id <uuid>`，同一 uuid 落盘 ⇒ web 可逐次访问该尝试的 transcript）。null = 无会话
   *  （not-dispatched 等未 spawn 路径）。 */
  sessionId?: string | null;
  /** gap-suite-lock-starvation-long-validation-hold AC2 — the suite's single-flight flock metrics,
   *  读自 verification-round.jsonl（与 worker 的 runId 对齐）。null = 无记录 / 该轮没取锁（scoped/doc
   *  / 读不懂）⇒ outcome 字段缺省（缺键，⛔ 不是伪造的 0）。 */
  lockWaitMs?: number | null;
  lockHoldMs?: number | null;
  /** gap-park-reason-mislabels-ac-precheck-as-suite-red：worker exit 0 但【未 spawn 机械 fan-in】的短路
   *  成因（当前唯一取值 `"ac-not-checked"`：AC 未全勾）。null = 未短路（⇒ 缺键，硬规则 6：缺值 ≠ 某取值）。
   *  它是 judgeRetryExemption 把「AC 短路」与「fan-in 跑过但归因不出」分开的【结构化】判据——旧实现
   *  只能从 failure_reason 文本猜，两者同形（硬规则 3b）。 */
  shortCircuit?: string | null;
  /** worker 进程退出的时刻（epoch ms，runOneWorker 在 `child.on("close")` 里直接读）。null = 未观测
   *  （adopt 的孤儿 / 未 spawn 的路径——**未评估**，⛔ 不是「就在 ended_at」）。它是把「实现完成」与
   *  「fan-in 落地」分开的唯一直接量：`ended_at` 含整段 fan-in。 */
  workerExitedAtMs?: number | null;
  /** 机械 fan-in 进程结束的时刻（epoch ms，runOneWorker 在 `spawnMechanicalFanIn` resolve 后直接读）。
   *  null = 本次尝试没跑机械 fan-in（**不适用**，⛔ 不是「未评估」——两者由 `fanin_ran` 分开）。 */
  faninEndedAtMs?: number | null;
  /** 分阶段时间戳（`readAttemptPhaseTimestamps` 的输出；缺 ⇒ 全部 null）。 */
  phases?: AttemptPhaseTimestamps | null;
}) {
  // AC3（能取假，超时路径）：timedOut ⇒ final_state=timed-out（区别于外部 kill 的 killed）。
  //   被信号杀（非超时）⇒ final_state=killed + signal 落盘，⛔ 静默丢任务。
  let finalState = "completed";
  let failureReason = null;
  let exit = exitCode;
  if (spawnError) {
    finalState = "spawn-failed";
    failureReason = spawnError;
    exit = null;
  } else if (timedOut) {
    finalState = "timed-out";
    failureReason = `worker timed out and was SIGTERM'd (worktree preserved)`;
    exit = null;
  } else if (signal) {
    finalState = "killed";
    failureReason = `worker killed by ${signal}`;
    exit = null;
  } else if (exitCode !== 0) {
    finalState = "failed";
    failureReason = `worker exited with code ${exitCode}`;
  } else if (landed !== true) {
    // gap-worker-driver-fake-completion-exit-0：exit 0 只是「进程正常退出」，⛔ 不是「任务落地」。
    //   completed 必须与 status=done ∧ 无残留 worktree 一致（AC1 判据不写在 exit_code 上）。
    //   landed=false（确认没落地）与 landed=null（读不懂，fail-closed 朝未落地）都不等于完成——
    //   两者共用独立取值 exited-not-landed（硬规则 3b：跑完没落地 ≠ 完成，⛔ 不伪造成 completed）。
    finalState = "exited-not-landed";
    failureReason =
      landReason ??
      (landed === false
        ? "worker exited 0 but task did not land (status≠done or leftover worktree)"
        : "worker exited 0 but landing not verified (task status / worktree read failed)");
  }
  return {
    ts: new Date(endedAtMs).toISOString(),
    task,
    selector_reason: selectorReason,
    exit_code: exit,
    signal: signal ?? null,
    wall_clock_ms: endedAtMs - startedAtMs,
    final_state: finalState,
    failure_reason: failureReason,
    started_at: new Date(startedAtMs).toISOString(),
    ended_at: new Date(endedAtMs).toISOString(),
    worker_pid: workerPid,
    run_id: runId,
    in_flight_count: inFlightCount,
    timed_out: timedOut,
    session_id: sessionId,
    // gap-suite-lock-starvation-long-validation-hold AC2 — the suite's flock metrics, so a reader of
    //   worker-outcome.jsonl can distinguish「长时间持锁」(high lock_hold_ms) from「worker 慢 / 排队饿死」
    //   (high lock_wait_ms + low lock_hold_ms = starved in the queue; low both + high wall_clock = slow
    //   outside the lock). Absent (缺键) when the suite didn't take the lock or no record matches the runId.
    ...(lockWaitMs !== null && lockWaitMs !== undefined ? { lock_wait_ms: lockWaitMs } : {}),
    ...(lockHoldMs !== null && lockHoldMs !== undefined ? { lock_hold_ms: lockHoldMs } : {}),
    // 快速死亡成因（gap-worker-driver-counts-transient-rate-limit-as-fast-death-and-parks-task-needs-human
    // AC5）：踩生产载体 .quay/worker-outcome.jsonl 的字段——含 "session limit" 的记录取值为
    // "transient-external"。⛔ 只在【本记录是快速死亡】时发射（缺键 = 不适用，硬规则 6：缺值 ≠ 某个取值；
    // hard rule 3b：completed/exited-not-landed 不得落成某个成因取值）。⛔ 此处按机制缺省 quickDeathMs
    // 判定；driver 的 --quick-death-ms 覆盖只影响退避决策，不回溯改写已落盘记录——记录同带 final_state
    // + wall_clock_ms，自定义阈值下的读者可自行复算（差异在此注明，⛔ 不静默）。
    ...(isQuickDeath(finalState, endedAtMs - startedAtMs)
      ? { quick_death_cause: classifyQuickDeathCause(selectorReason, stderrTail) }
      : {}),
    // worker stderr 尾部（gap-worker-quick-death-environment-fatal-halts-driver）：只有【捕获到了】
    // 才发射（null ⇒ 缺键，硬规则 6：缺值 ≠ 空字符串）。这是生产实例里「载体中 model_not_found 出现
    // 0 次」的直接修法——分类判据与事后取证读的是同一个面，⛔ 不再需要谁去翻 driver 的日志流。
    ...(typeof stderrTail === "string" && stderrTail.length > 0 ? { worker_stderr_tail: stderrTail } : {}),
    // gap-park-reason-mislabels-ac-precheck-as-suite-red：短路成因（AC 未全勾）。null ⇒ 缺键（硬规则 6：
    // 缺值 ≠ 某个取值；硬规则 3b：未短路不得与「短路成因为 X」同形）。它是「没有 mechanical_fan_in」
    // 的两种成因里【哪一种是哪一种】的结构化判据。
    ...(typeof shortCircuit === "string" && shortCircuit.length > 0 ? { short_circuit: shortCircuit } : {}),
    // ── 分阶段时间戳（gap-attempt-task-phase-timing-fields-incomplete-lock-wait-field-broken）──
    // 下面这一组是本次任务新增的**具名阶段**。纪律（硬规则 3b/6）：
    //   · 缺值 ⇒ 显式 `null`（**未评估 / 不适用**），⛔ 绝不落成 `started_at` 的别名让读者以为测过；
    //   · `terminal` 是**显式取值**而不是「有没有 ended_at」的推断——in-flight 尝试的载体是
    //     `.quay/worker-dispatch.json`（query 侧读它、写 `terminal:false`），本写入点落盘的每一条
    //     都是终态 ⇒ 恒 `true`，两半靠**同一个字段名**区分（读者不必靠记录的【缺席】去猜在飞）。
    terminal: true,
    // `dispatched_at` = 本次派发开始的时刻，与既有 `started_at` **同一个读数**（startedAtMs 单一来源）。
    // ⛔ 不另算一次 Date.now()——两个同义字段若各算一次就会漂移（同载体两个同义字段 = 漂移源）。
    // 保留 `started_at` 是 DoD「No existing field is removed」；`dispatched_at` 是它的**正名**。
    dispatched_at: new Date(startedAtMs).toISOString(),
    worker_exited_at: workerExitedAtMs !== null && workerExitedAtMs !== undefined ? new Date(workerExitedAtMs).toISOString() : null,
    fanin_ended_at: faninEndedAtMs !== null && faninEndedAtMs !== undefined ? new Date(faninEndedAtMs).toISOString() : null,
    // 锁：**新归属键 = 尝试窗口**（见 readAttemptPhaseTimestamps 的 WHY）。缺 ⇒ null（未评估）。
    lock_requested_at: phases?.lockRequestedAtMs != null ? new Date(phases.lockRequestedAtMs).toISOString() : null,
    lock_acquired_at: phases?.lockAcquiredAtMs != null ? new Date(phases.lockAcquiredAtMs).toISOString() : null,
    // suite 段：与锁同窗口（同一个 run 的过程日志），⛔ 不需要第二次 join。
    suite_started_at: phases?.suiteStartedAtMs != null ? new Date(phases.suiteStartedAtMs).toISOString() : null,
    suite_ended_at: phases?.suiteEndedAtMs != null ? new Date(phases.suiteEndedAtMs).toISOString() : null,
    // 真正从尝试窗口量出来的锁等待（ms）——与既有 `lock_wait_ms`（读 verification-round.jsonl，
    // 是 **suite 单飞锁** 的排队时长，另一把锁）**不是**同一个量，故用独立字段名，⛔ 不覆盖它。
    fan_in_lock_wait_ms: phases?.lockWaitMs ?? null,
    // 旧归属口径的对照读数（负控制）：当它 != 窗口口径时，读者能看出「旧算法在这条记录上错在哪」。
    // 只在**窗口内确有 acquire** 时给出判定；否则 false/true 都无意义 ⇒ null（未评估，硬规则 3b）。
    ...(phases && phases.legacyJoinMismatch !== null
      ? {
          legacy_lock_join: {
            lock_acquire_epoch_ms: phases.legacyJoin.lockAcquireEpochMs,
            lock_release_epoch_ms: phases.legacyJoin.lockReleaseEpochMs,
            lock_hold_secs: phases.legacyJoin.lockHoldSecs,
            mismatch: phases.legacyJoinMismatch,
          },
        }
      : {}),
  };
}

// ── ff-not-fast-forward 续做识别（gap-continue-cycle-misses-ff-not-fast-forward-redispatch）───────────
// 机械 fan-in 的 ff 步失败「not a fast-forward」= develop 在长 suite 窗口期间前进、task 分支落后——
// ⛔ 非代码缺陷（分支滞后），重派（CONTINUE：merge develop 再 ff）即可自愈，continueConflictResolutionNote
// 已教该消解。但旧 continue-cycle 把这条 exited-not-landed 与「真缺陷」（suite red / merge-develop 冲突 /
// anti-drift 违反）同形计数进重试上限 ⇒ 3 次（含 2 次 ff 滞后）撞 cap ⇒ 误标 needs-human ⇒ 静置不派、
// 需人手动救回（2026-08-30 实况：gap-retire-governance-group-merge-into-bucket 两次 ff 撞重试上限，
// 人翻转 needs-human→ready 才恢复）。本判定把它与真缺陷区分开，使 continue-cycle 把它识别为 transient
// 续做态（不计重试上限、继续重派），⛔ 不改变「真缺陷达上限标 needs-human」的既有行为。

/** 该 exited-not-landed outcome 是否由 ff-not-fast-forward（develop 前进、分支滞后）造成。识别依据 =
 *  mechanical_fan_in.step === "ff" 且 reason 含 "not a fast-forward"（⛔ 不匹配 ff 步的其它失败——
 *  post-check FAILED / 防活锁 escalation（attempt ≥ 3，exit 3）仍是真缺陷，照常计上限）。mechanical_fan_in
 *  缺（非机械 fan-in 失败）/ 读不懂 ⇒ false（fail-closed 朝「计入上限」——宁可多标 needs-human，不把一个
 *  真缺陷漏判成 transient）。纯谓词，可单测（AC2）。 */
export function isFfNotFastForwardFailure(outcome: unknown): boolean {
  if (!outcome || typeof outcome !== "object") return false;
  const m = (outcome as { mechanical_fan_in?: unknown }).mechanical_fan_in;
  if (!m || typeof m !== "object") return false;
  if ((m as { step?: unknown }).step !== "ff") return false;
  const reason = (m as { reason?: unknown }).reason;
  return typeof reason === "string" && /not a fast-forward/i.test(reason);
}

// ── 轮次分类词表（AC-973 / GOAL-918 首轮落地率的判据）───────────────────────────────────────────
// WHY：GOAL-918 的 `firstLandingRate` 只数「该任务在窗口内恰好 1 轮」——一个任务第二轮才落地，就永远
// 失去「首轮落地」身份。要修它，先要能把【一轮为什么没落地】**枚举**地数出来，而不是把 `failure_reason`
// 当自由文本搜关键词（硬规则 2：按位置判定）。本词表因此是**唯一**分类判据：生产读数
// （`summarizeCandidateRounds`）、两臂测试、看板诊断一律消费它（⛔ 不写第二份）。
//
// 五类（**枚举**，词表外一律 `other`；硬规则 3b：`other` ⛔ 不得与「落地」同形）：
//   completed               该轮真的落地（final_state=completed）
//   orphan-resumed          worker 退出状态从未被观测（driver 重启/刷新间隙里被接管的那一轮）
//   leftover-worktree-ready exit 0 走到 fan-in 底但任务仍 `ready` + worktree 残留（= 本任务的主类）
//   genuine-continuation    AC 未全勾——续做只需验证并勾选 AC（唯一「实质续做」类）
//   other                   读不懂 / 词表外（**不是**任何 pass 类；见 WORKER_ROUND_PASS_CLASSES）
export const WORKER_ROUND_CLASSES = [
  "completed",
  "orphan-resumed",
  "leftover-worktree-ready",
  "genuine-continuation",
  "other",
] as const;

export type WorkerRoundClass = (typeof WORKER_ROUND_CLASSES)[number];

/** 「算落地」的类集——⛔ `other` 永不在此。把它并进来的实现必须让 AC1 的负臂红。 */
export const WORKER_ROUND_PASS_CLASSES: readonly WorkerRoundClass[] = ["completed"];

/** 该轮次类是否算「落地」。任何把 `other` 也算成落地的改动都会让这条判据与 AC1 负臂冲突。 */
export function isPassingWorkerRoundClass(c: WorkerRoundClass): boolean {
  return WORKER_ROUND_PASS_CLASSES.includes(c);
}

/** 孤儿接管轮的原因前缀（`computeResumedAfterExitOutcome` 发射，唯一写点用同一个常量）。 */
export const ORPHAN_RESUMED_REASON_PREFIX = "resumed orphan worker (exit status unobservable) — ";

/** 「AC 未全勾」续做轮的原因形状（`acShortCircuitVerdict` 发射的第二条分支）。 */
const GENUINE_CONTINUATION_REASON_RE = /^AC 未全勾（checked \d+\/\d+，剩余未勾 \d+）——续做只需验证并勾选 AC$/;

/** 按**位置**（不是关键词搜）把一条 worker-outcome 记录归入 {@link WORKER_ROUND_CLASSES}。
 *  读不懂（非对象 / `final_state` 缺失）⇒ `other`——**缺值 = 未查**（硬规则 6），且 `other` 不与任何
 *  pass 类同形（硬规则 3b）。 */
export function classifyWorkerRound(rec: unknown): WorkerRoundClass {
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return "other";
  const r = rec as { final_state?: unknown; failure_reason?: unknown };
  if (typeof r.final_state !== "string") return "other";
  if (r.final_state === "completed") return "completed";
  const reason = typeof r.failure_reason === "string" ? r.failure_reason : "";
  if (reason === "") return "other";
  // ① 孤儿接管：原因由本文件的 computeResumedAfterExitOutcome 以固定前缀发射（同一常量，⛔ 不猜）。
  if (reason.startsWith(ORPHAN_RESUMED_REASON_PREFIX)) return "orphan-resumed";
  // ② 任务仍 ready + worktree 残留：`landingFailedReason` 用 " and " 拼两段，⛔ 不整串匹配（顺序/措辞
  //    变动会让整串匹配静默失配 —— 那是「读不懂伪装成没这一类」）。两段都**逐段精确**命中才算。
  const parts = reason.split(" and ");
  const statusReady = parts.some((p) => /^task status=ready \(not done\)$/.test(p));
  const leftover = parts.some((p) => /^leftover worktree task\/.+ still present$/.test(p));
  if (statusReady && leftover) return "leftover-worktree-ready";
  // ③ AC 未全勾的续做轮（唯一「实质续做」）。
  if (GENUINE_CONTINUATION_REASON_RE.test(reason)) return "genuine-continuation";
  // ④ 词表外（failed / killed / suite 红 / ff 非快进 … 的原因串）——**不是** pass 类。
  return "other";
}

/** 一条 landed 任务的轮次读数（`summarizeCandidateRounds` 的逐条输出）。 */
export interface CandidateRoundLine {
  task: string;
  rounds: number;
  /** 按发生顺序的每轮类。 */
  classes: WorkerRoundClass[];
}

/** 候选臂的轮次归因读数（AC2 的生产读数）。 */
export interface CandidateRoundsSummary {
  /** false = 载体读不出（缺 throughput-ab.json / 无 candidate 窗口 / 无 taskIds）——⛔ 不是「0 条」。 */
  evaluated: boolean;
  reason: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  landed: number;
  multiRound: number;
  /** **多轮任务的首轮**类分布（立案读数的口径：`orphanResumed=10, leftoverWorktreeReady=15,
   *  genuineContinuation=1`，且 `completed` 必须打印 0——枚举，不是布尔）。 */
  byClass: Record<WorkerRoundClass, number>;
  /** 全部轮次（含单轮任务的落地轮）的类分布——更宽的那一面，与 byClass 并列而非替代。 */
  byClassAllRounds: Record<WorkerRoundClass, number>;
  tasks: CandidateRoundLine[];
}

/** 从**生产载体**（`.quay/throughput-ab.json` 的候选臂窗口 + `.quay/worker-outcome.jsonl`）复算
 *  逐任务轮数与每轮类。AC2 的「一条命令」就是调它，⛔ 不在测试夹具里造读数。
 *  `reconstructed === true` 的记录照旧**排除**（与 throughput-ab 的 roundsByTask 同一口径）。 */
export function summarizeCandidateRounds(root: string): CandidateRoundsSummary {
  const empty = (): Record<WorkerRoundClass, number> => ({ completed: 0, "orphan-resumed": 0, "leftover-worktree-ready": 0, "genuine-continuation": 0, other: 0 });
  const base: CandidateRoundsSummary = {
    evaluated: false, reason: null, windowStart: null, windowEnd: null,
    landed: 0, multiRound: 0, byClass: empty(), byClassAllRounds: empty(), tasks: [],
  };
  let artifact: { candidate?: { windowStart?: unknown; windowEnd?: unknown; taskIds?: unknown } };
  try {
    artifact = JSON.parse(fs.readFileSync(path.join(root, ".quay", "throughput-ab.json"), "utf8"));
  } catch (e) {
    return { ...base, reason: `throughput-ab.json unreadable: ${(e as Error)?.message ?? String(e)}` };
  }
  const cand = artifact?.candidate;
  const ws = typeof cand?.windowStart === "string" ? Date.parse(cand.windowStart) : NaN;
  const we = typeof cand?.windowEnd === "string" ? Date.parse(cand.windowEnd) : NaN;
  const taskIds = Array.isArray(cand?.taskIds) ? cand.taskIds.filter((t): t is string => typeof t === "string") : null;
  if (!Number.isFinite(ws) || !Number.isFinite(we) || taskIds === null || taskIds.length === 0) {
    return { ...base, reason: "candidate arm window/taskIds unreadable (缺值 ≠ 0 条)" };
  }
  const records: unknown[] = [];
  let text = "";
  try {
    text = fs.readFileSync(path.join(root, WORKER_OUTCOME_REL), "utf8");
  } catch (e) {
    return { ...base, reason: `worker-outcome.jsonl unreadable: ${(e as Error)?.message ?? String(e)}` };
  }
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try { records.push(JSON.parse(t)); } catch { /* 坏行跳过（运行时日志；⛔ 不因坏行把整体判成空） */ }
  }
  const byTask = new Map<string, { tsMs: number; rec: unknown }[]>();
  const landedSet = new Set(taskIds);
  for (const rec of records) {
    const r = rec as { ts?: unknown; task?: unknown; reconstructed?: unknown };
    if (r.reconstructed === true) continue;
    if (typeof r.ts !== "string" || typeof r.task !== "string") continue;
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t) || t < ws || t >= we) continue;
    if (!landedSet.has(r.task)) continue;
    (byTask.get(r.task) ?? byTask.set(r.task, []).get(r.task)!).push({ tsMs: t, rec });
  }
  const byClass = empty();
  const byClassAllRounds = empty();
  const tasks: CandidateRoundLine[] = [];
  let multiRound = 0;
  for (const id of [...taskIds].sort()) {
    const rounds = (byTask.get(id) ?? []).sort((a, b) => a.tsMs - b.tsMs);
    const classes = rounds.map((x) => classifyWorkerRound(x.rec));
    for (const c of classes) byClassAllRounds[c] += 1;
    if (classes.length > 1) {
      multiRound += 1;
      byClass[classes[0]] += 1; // 多轮任务的**首轮**（立案读数口径）
    }
    tasks.push({ task: id, rounds: classes.length, classes });
  }
  return {
    evaluated: true, reason: null,
    windowStart: new Date(ws).toISOString(), windowEnd: new Date(we).toISOString(),
    landed: taskIds.length, multiRound, byClass, byClassAllRounds, tasks,
  };
}

// ── 轮内重试：把「本轮可自愈的 fan-in 红」留在同一轮（gap-goal918-firstlanding-...）──────────────
// 缺陷（生产读数，见任务体 Finding）：机械 fan-in 一处失败就把**整轮**记成 exited-not-landed，任务要
// 等下一次派发（新一轮 worker 会话）才落地 ⇒ 该任务永远失去「首轮落地」身份。其中两类红的成因
// 完全不在 worker 的产出上，而是**合并目标在长 suite 窗口里前进了**：
//   · `validated-candidate-stale`（ff code 4）：候选验证做完了，但 CAS 时 mergeTarget 已前进 ⇒ 候选作废。
//     fan-in 自己的结论逐字写着「rebuild it from the new tip … the next fan-in does this」；
//   · `ff` + "not a fast-forward"：分支落后 ⇒ fan-in 自己的结论逐字写着「Return to 无锁段 step 1
//     (merge develop again) … re-run」。
// ⇒ 两者都要求**再跑一次 fan-in**（step 1 会重新 merge 新 tip）。旧实现把「再跑」推给下一轮 crew 会话，
// 于是它烧掉一整轮。这里把它留在轮内（有界），其余红（suite / anti-drift / delta / merge 冲突）逐字
// 不变——它们是**真缺陷**，重试只会把同一棵树再跑一遍。
export const IN_ROUND_FANIN_RETRY_MAX = 1;

/** 一次 fan-in 红是否属于「本轮可自愈」类（合并目标前进 ⇒ 重跑即可，⛔ 不是 worker 的产出问题）。 */
export function selfHealingFanInRedClass(result: unknown): "validated-candidate-stale" | "ff-not-fast-forward" | null {
  if (!result || typeof result !== "object") return null;
  const r = result as { outcome?: unknown; step?: unknown; reason?: unknown };
  if (r.outcome !== "red") return null;
  if (r.step === "validated-candidate-stale") return "validated-candidate-stale";
  if (r.step === "ff" && typeof r.reason === "string" && /not a fast-forward/i.test(r.reason)) return "ff-not-fast-forward";
  return null;
}

/** 轮内 fan-in 重试结果（`attempts` = 真跑过几次；`retriedClasses` = **触发过重试**的类，长度恒为
 *  `attempts - 1`；`terminalRedClass` = 最后一次红的自愈类，null = 最终的红不是自愈类/不是红）。 */
export interface InRoundFanInOutcome {
  result: Awaited<ReturnType<MechanicalFanInRunner>>;
  attempts: number;
  retriedClasses: Array<"validated-candidate-stale" | "ff-not-fast-forward">;
  terminalRedClass: "validated-candidate-stale" | "ff-not-fast-forward" | null;
}

/** 落进 `worker-outcome.jsonl` 的 `fan_in_retry` 读数（只有**真重试过**才发射——缺键 = 不适用）。 */
export interface InRoundFanInRetryReading {
  attempts: number;
  retried_classes: string[];
  /** 最终那次红的自愈类；null = 重试后仍非自愈类红（或重试落地）。 */
  terminal_class: string | null;
}

/** 跑一次机械 fan-in；若红属于「本轮可自愈」类且有界余量，**重跑**（fan-in step 1 会把新 tip 重新
 *  merge 进来）。⛔ 不新增判定点：调用方仍用返回的 `result` 走原来的落地判定/原因组装（逐字不变）。 */
export async function runFanInWithInRoundRetry(opts: {
  runner: MechanicalFanInRunner;
  task: string;
  worktree: string;
  root: string;
  runId: string;
  mergeTarget: string;
  /** 总尝试上限（含首次）。缺省 = 1 + IN_ROUND_FANIN_RETRY_MAX。 */
  maxAttempts?: number;
  /** 每次尝试**之前**（含重试）调用——重跑前要 flush 合批记账提交（ff 的前置是干净树）。 */
  onAttempt?: (attempt: number) => void;
}): Promise<InRoundFanInOutcome> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 1 + IN_ROUND_FANIN_RETRY_MAX);
  const retriedClasses: Array<"validated-candidate-stale" | "ff-not-fast-forward"> = [];
  let attempts = 0;
  let result: Awaited<ReturnType<MechanicalFanInRunner>>;
  let terminalRedClass: "validated-candidate-stale" | "ff-not-fast-forward" | null = null;
  for (;;) {
    attempts += 1;
    opts.onAttempt?.(attempts);
    result = await opts.runner({
      task: opts.task, worktree: opts.worktree, root: opts.root, runId: opts.runId, mergeTarget: opts.mergeTarget,
    });
    const klass = selfHealingFanInRedClass(result);
    terminalRedClass = klass;
    if (klass === null) break;          // 非自愈类红 / 落地 ⇒ 同一轮结束（⛔ 不重试真缺陷）
    if (attempts >= maxAttempts) break; // 有界：余量用完（终态仍是自愈类红，如实留在 terminalRedClass）
    retriedClasses.push(klass);         // 只有**真重试**才记（attempts - 1 === retriedClasses.length）
  }
  return { result, attempts, retriedClasses, terminalRedClass };
}

// ── suite 锁指标（gap-suite-lock-starvation-long-validation-hold AC2）────────────────────────────
// worker（claude -p）是黑盒，driver 不直接看到 suite 日志；但 worker 跑 fan-in 时，verification-round.jsonl
// （<root>/.quay/，经 git common-dir 解析到主检出）会落一条带 runId 的记录，其 lock_wait_ms/lock_hold_ms
// 就是本次尝试的锁等待/持有分段。worker 退出后读【最后一个 runId+taskId 匹配】的记录取这两个字段。
// 读不到（无记录 / 该轮没取锁 / 字段缺省 / JSON 坏行）⇒ null（缺键，⛔ 不伪造 0）。runId 复用重派时，
// 最后一个匹配记录是【本次尝试】的（后落盘者最新）——旧轮同 runId 记录被顺序覆盖。
export function readLockMetricsForRun(
  root: string,
  runId: string,
  taskId: string,
): { lockWaitMs: number | null; lockHoldMs: number | null } {
  const file = path.join(root, ".quay", "verification-round.jsonl");
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { lockWaitMs: null, lockHoldMs: null };
  }
  let lockWaitMs: number | null = null;
  let lockHoldMs: number | null = null;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    let rec: Record<string, unknown>;
    try {
      rec = JSON.parse(t);
    } catch {
      continue;
    }
    if (rec.runId !== runId) continue;
    if (taskId && rec.taskId !== taskId) continue;
    if (typeof rec.lock_wait_ms === "number") lockWaitMs = rec.lock_wait_ms;
    if (typeof rec.lock_hold_ms === "number") lockHoldMs = rec.lock_hold_ms;
  }
  return { lockWaitMs, lockHoldMs };
}

// ── 尝试级阶段时间戳（gap-attempt-task-phase-timing-fields-incomplete-lock-wait-field-broken）─────
// WHY THIS EXISTS。诊断（2026-10-14，只读）要按阶段拆一次尝试：dispatch / 实现完成（worker exit）/
// 锁等待 / suite / fan-in 落地。既有载体只能给「整段（含 fan-in）」：
//   · `worker-outcome.jsonl` 的 `started_at`/`ended_at` = 整段，**没有单独记 worker 退出的时刻**；
//   · 锁等待只能靠 `mechanical_fan_in.lockAcquireEpoch/lockReleaseEpoch` 或 per-run 过程日志的
//     `acquire-fan-in-lock` 步的 `wall_ms`——两者都**按 (task, runId) 归属**。
//
// ⛔ 断掉的正是这个归属键：常驻 `anchor` 的 `runId` 是一个**进程级常量**（实测 `.quay/worker-outcome.jsonl`
// 里 `wk-prod-anchor` = 1148 条尝试 / 635 个任务；`.quay/fan-in-lock-events.jsonl` 里同一 runId = 986 次
// acquire）。⇒ `fan-in-<task>-<runId>.log` 一个文件装着同一任务**多轮**的 acquire，`readFanInLockHold`
// 取「最后一组 acquire/release」会跨轮配对；诊断据此把一次尝试的锁等待读成了 **P90 264 分钟 > 全程中位
// 18 分钟**（值大于整段尝试 ⇒ 结构上不可能是这次尝试的锁等待）。这就是「它不测锁等待」的真因：
// **不是算术错，是归属键不是【尝试】**。
//
// 修法（本模块，⛔ 不改 worker-fan-in.ts 的写入侧）：driver 手里有本次尝试自己的窗口
// `[startedAtMs, endedAtMs]`——按 **ts 落在窗口内** 选出**本次尝试自己**的 acquire/suite 记录，
// 于是归属键 = 尝试，不再是 (task, runId)。窗口选择是直接量（记录自带的 `ts`），⛔ 不猜。
// 旧归属的读数**保留同名并存**在 `legacyJoin` 里（⛔ 不移除既有字段），使「旧算法错在哪」可当负控制复算。

/** 一条 fan-in 过程日志记录（`appendFanInTrace` 写的形状；只取本模块用得到的字段）。 */
export interface FanInTraceRecord {
  tsMs: number;
  step: string;
  /** 步内墙钟（ms）；缺字段 ⇒ null（缺值 = 未查，⛔ 不与 0 共用取值）。 */
  wallMs: number | null;
}

/** 读 `.quay/fan-in-<task>-<runIdSafe>.log` 的原始记录（按文件顺序）。读不到 / 坏行 ⇒ 跳过（best-effort
 *  运行时日志；⛔ 不因日志坏而炸 driver）。 */
export function readFanInTraceRecords(file: string): FanInTraceRecord[] {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const out: FanInTraceRecord[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    let rec: { ts?: unknown; step?: unknown; wall_ms?: unknown };
    try {
      rec = JSON.parse(t);
    } catch {
      continue;
    }
    if (typeof rec.step !== "string") continue;
    if (typeof rec.ts !== "string") continue;
    const tsMs = Date.parse(rec.ts);
    if (!Number.isFinite(tsMs)) continue;
    out.push({ tsMs, step: rec.step, wallMs: typeof rec.wall_ms === "number" ? rec.wall_ms : null });
  }
  return out;
}

/** 一次尝试分阶段时间戳（全部 epoch ms；`null` = 本次尝试没有这个阶段/读不到，⛔ 不是 0）。 */
export interface AttemptPhaseTimestamps {
  /** 请求 fan-in 锁的时刻（= acquire 记录的 `ts` − 它的 `wall_ms`；两个读数都来自**同一条**记录）。 */
  lockRequestedAtMs: number | null;
  /** 拿到 fan-in 锁的时刻（= acquire 记录自己的 `ts`）。 */
  lockAcquiredAtMs: number | null;
  /** 真正的锁等待（ms）= acquired − requested；两读数缺一 ⇒ null。 */
  lockWaitMs: number | null;
  suiteStartedAtMs: number | null;
  suiteEndedAtMs: number | null;
  /** 承载本次读数的过程日志 basename（可核；读不到 ⇒ null）。 */
  sourceLog: string | null;
  /** **旧归属口径**（`readFanInLockHold(root, task, runId)` 按 (task, runId) 取最后一组）的同名读数，
   *  保留供负控制复算；窗口内没有 acquire ⇒ 全部 null。 */
  legacyJoin: { lockAcquireEpochMs: number | null; lockReleaseEpochMs: number | null; lockHoldSecs: number | null };
  /** `true` ⟺ 窗口内**确有**本次尝试的 acquire ∧ 旧口径与它不一致（**旧算法在这条记录上是错的**）。
   *  旧口径读不到 / 窗口内无 acquire ⇒ `null`（**未评估**，⛔ 不与 `false` 共用取值——硬规则 3b）。 */
  legacyJoinMismatch: boolean | null;
}

/** 从过程日志里按**尝试窗口**取分阶段时间戳（归属键 = 尝试，⛔ 不是 (task, runId)）。 */
export function readAttemptPhaseTimestamps(
  root: string,
  task: string,
  runId: string,
  startMs: number,
  endMs: number,
): AttemptPhaseTimestamps {
  const file = path.join(root, ".quay", fanInLogFileName(task, runId));
  const inWindow = readFanInTraceRecords(file).filter((r) => r.tsMs >= startMs && r.tsMs <= endMs);
  // 同一次 fan-in 只写一条 acquire（成功或失败）。多条 ⇒ 取**最后**一条（与「本次尝试」最近的）——
  // 但这本身是异常形态，故仍只按窗口归属，⛔ 不回退到 (task, runId) 的旧口径。
  const acquires = inWindow.filter((r) => r.step === "acquire-fan-in-lock");
  const acquire = acquires.length > 0 ? acquires[acquires.length - 1] : null;
  const suiteStart = inWindow.find((r) => r.step === "suite-start") ?? null;
  const suiteEnd = [...inWindow].reverse().find((r) => r.step === "suite-end" || r.step === "suite-skip") ?? null;
  const lockAcquiredAtMs = acquire ? acquire.tsMs : null;
  const lockRequestedAtMs = acquire && acquire.wallMs !== null ? acquire.tsMs - acquire.wallMs : null;
  const lockWaitMs = lockRequestedAtMs !== null && lockAcquiredAtMs !== null ? Math.max(0, lockAcquiredAtMs - lockRequestedAtMs) : null;
  // 旧口径对照：`readFanInLockHold` 的 epoch 单位是【秒】⇒ 换成 ms 再比。它读不到 ⇒ null（未评估）。
  const legacy = readFanInLockHold(root, task, runId);
  const legacyJoin = {
    lockAcquireEpochMs: legacy.lockAcquireEpoch !== null ? Math.round(legacy.lockAcquireEpoch * 1000) : null,
    lockReleaseEpochMs: legacy.lockReleaseEpoch !== null ? Math.round(legacy.lockReleaseEpoch * 1000) : null,
    lockHoldSecs: legacy.lockHoldSecs,
  };
  let legacyJoinMismatch: boolean | null = null;
  if (lockAcquiredAtMs !== null && legacyJoin.lockAcquireEpochMs !== null) {
    // 容差 2s：旧口径的 epoch 是**秒**粒度（`date +%s`），换算必然截断。
    legacyJoinMismatch = Math.abs(legacyJoin.lockAcquireEpochMs - lockAcquiredAtMs) > 2000;
  }
  return {
    lockRequestedAtMs, lockAcquiredAtMs, lockWaitMs,
    suiteStartedAtMs: suiteStart ? suiteStart.tsMs : null,
    suiteEndedAtMs: suiteEnd ? suiteEnd.tsMs : null,
    sourceLog: fs.existsSync(file) ? path.basename(file) : null,
    legacyJoin, legacyJoinMismatch,
  };
}

// ── 落地判定（gap-worker-driver-fake-completion-exit-0）──────────────────────────────────────────
// exit_code=0 只是「进程正常退出」，⛔ 不是「任务落地」。写 final_state=completed 前必须读一次任务侧
// 直接量：status=done（任务文件 frontmatter）∧ 无残留 worktree（`git worktree list` 无 task/<id> 分支）。
// 共同纪律（同族 gap-fix-worker-edit-exit-4）：驱动写任何终态之前，必须读任务侧的直接量。
// readTaskStatus / depsSatisfied / touchesDisjoint 已上收 driver-filters.ts（AC152 单一实现），本文件
// 只 re-export readTaskStatus、派发环消费 applyTaskFilters。

/** 是否存在本任务残留 worktree（形状感知——路径 basename ∨ 分支去掉可选 `task/` 前缀 == taskId，
 *  gap-task-branch-prefix-assumption-scattered-read-sites-orphan-enumeration-blind）。判定收敛到
 *  fast-mode-telemetry 的 worktreeMatchesTask，⛔ 不各自手写 `refs/heads/task/<id>` 正则。
 *  fan-in 成功后 `git worktree remove` + `git branch -d task/<id>` 把该分支删掉 ⇒ 无该 worktree = 无残留。
 *  读失败（非 git 仓库 / git 错误）⇒ null（硬规则 3b：读不懂 ≠ 无残留）。
 *
 *  名字掉了后缀的 worktree 由逐字相等判据看不见（gap-worktree-task-id-mismatch-defeats-leftover-
 *  worktree-exemption）⇒ 在逐字相等之外并上 resolveWorktreeTaskId 的后缀截断臂，对真实任务 id 集接地
 *  （listTaskIds fail-soft ⇒ 空集 ⇒ 该臂贡献为零，逐字相等臂仍照判）。 */
export function worktreePresentForTask(root: string, taskId: string): boolean | null {
  // ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): the
  // porcelain path is matched against a task id / task-id set; C-quoting a non-ASCII path would
  // make a LIVE worktree read as absent (the leftover-worktree exemption then misses it).
  const r = spawnSync("git", ["-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], { encoding: "utf8" });
  if (r.status !== 0 || r.error) return null;
  const taskIdSet = new Set(listTaskIds(root));
  return parseWorktreePorcelain(String(r.stdout ?? "")).some(
    (wt) => worktreeMatchesTask(wt, taskId) || resolveWorktreeTaskId(wt, taskIdSet).taskId === taskId,
  );
}

/** 本任务残留 worktree 的路径列表（形状感知，判定同 worktreePresentForTask，含后缀截断臂）。读失败
 *  （非 git 仓库 / git 错误）⇒ []（硬规则 3b：读不懂 ≠ 确认无残留，用 worktreePresentForTask 区分
 *  「读不懂」（null）与「确认无残留」（false））。 */
export function worktreePathsForTask(root: string, taskId: string): string[] {
  // ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): the
  // porcelain path is matched against a task id / task-id set; C-quoting a non-ASCII path would
  // make a LIVE worktree read as absent (the leftover-worktree exemption then misses it).
  const r = spawnSync("git", ["-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], { encoding: "utf8" });
  if (r.status !== 0 || r.error) return [];
  const taskIdSet = new Set(listTaskIds(root));
  const paths: string[] = [];
  for (const wt of parseWorktreePorcelain(String(r.stdout ?? ""))) {
    if (wt.path && (worktreeMatchesTask(wt, taskId) || resolveWorktreeTaskId(wt, taskIdSet).taskId === taskId)) {
      paths.push(wt.path);
    }
  }
  return paths;
}

/** worktreePresentForTask 的异步版（常驻循环体用——⛔ spawnSync git 会冻住协调地板）。语义一致：
 *  读失败（git 失败）⇒ null（读不懂 ≠ 无残留），⛔ 不是 false。 */
export async function worktreePresentForTaskAsync(root: string, taskId: string): Promise<boolean | null> {
  const r = await runAsync(["git", "-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], { timeoutMs: 5_000 });
  if (r.error || r.status !== 0) return null;
  const taskIdSet = new Set(listTaskIds(root));
  return parseWorktreePorcelain(r.stdout).some(
    (wt) => worktreeMatchesTask(wt, taskId) || resolveWorktreeTaskId(wt, taskIdSet).taskId === taskId,
  );
}

/** worktreePathsForTask 的异步版（常驻循环体用）。读失败 ⇒ []（与同步版一致）。 */
export async function worktreePathsForTaskAsync(root: string, taskId: string): Promise<string[]> {
  const r = await runAsync(["git", "-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], { timeoutMs: 5_000 });
  if (r.error || r.status !== 0) return [];
  const taskIdSet = new Set(listTaskIds(root));
  const paths: string[] = [];
  for (const wt of parseWorktreePorcelain(r.stdout)) {
    if (wt.path && (worktreeMatchesTask(wt, taskId) || resolveWorktreeTaskId(wt, taskIdSet).taskId === taskId)) {
      paths.push(wt.path);
    }
  }
  return paths;
}

// ── 冷启动在飞枚举（gap-worker-driver-cold-start-inflight-blind）───────────────────────────────────
// driver 的 running 是纯内存数组、冷启动从空集起：restart / supervisor 崩溃自动 respawn 后，新进程
// 不认得重启前就存活的 worker。`ready-pool-check` 的 notInFlight 完全依赖调用方传入的 in-flight id
// 列表、无独立「该 task 已有存活 worktree」维度 ⇒ 新 driver 会重复派发这些 task（撞同一 worktree），
// 重复者被杀后 failed 终态又触发 cleanupOrphanWorktree 误删原 worker 仍在用的共享 worktree+分支。
// 修法（manager 裁定）：枚举真实存活的 task worktree + 交叉核对存活 quay-task-worker 进程 pid，
// 把「worktree 在 ∧ 存活 worker 在」的 task 预先纳入「已在飞」排除集。worktree 复用 fast-mode-
// telemetry 的 listWorktrees/taskIdFromBranch（单一真相源，⛔ 不另写 porcelain 解析器）。

/** 一个 task worktree 的「呈现名 → 真实任务 id」绑定（gap-worktree-task-id-mismatch-defeats-leftover-
 *  worktree-exemption）。`match` 是 resolveTaskName 的四值判定：exact / prefix（名字掉了后缀，唯一前缀
 *  指向一个真实任务 id）/ unmatched（接地过、绑不上）/ ungrounded（无任务库可接地——⛔ 与 unmatched 不同形）。 */
export interface TaskWorktreeRef {
  /** 分支呈现的名字（`task/<name>` 去掉前缀）——枚举口径与旧 enumerateTaskWorktreeTasks 一致。 */
  name: string;
  path: string | null;
  branch: string | null;
  /** 绑上的真实任务 id；unmatched / ungrounded ⇒ null（⛔ 不拿名字冒充 id）。 */
  taskId: string | null;
  match: "exact" | "prefix" | "unmatched" | "ungrounded";
}

/** 枚举所有开着的 task worktree 的名字→id 绑定（`task/<name>` 分支口径，同旧 enumerateTaskWorktreeTasks）。
 *  git 失败 / 非 git 仓库 ⇒ []。名字接地于真实任务库（listTaskIds，fail-soft ⇒ ungrounded）。 */
export function enumerateTaskWorktreeRefs(root: string): TaskWorktreeRef[] {
  const taskIdSet = new Set(listTaskIds(root));
  const refs: TaskWorktreeRef[] = [];
  for (const wt of listWorktrees(root)) {
    const name = taskIdFromBranch(wt?.branch);
    if (name == null) continue;
    const { taskId, match } = resolveTaskName(name, taskIdSet);
    refs.push({ name, path: wt.path ?? null, branch: wt.branch ?? null, taskId, match });
  }
  return refs;
}

/** 枚举所有开着的 task worktree 的 task id（`task/<id>` 分支）。git 失败 / 非 git 仓库 ⇒ []。
 *  名字绑不上真实任务时回落到名字本身（⛔ 不丢条目——丢条目会把「有个名字对不上的 worktree」变成
 *  「没有这个 worktree」，正是本任务要消除的静默）。绑得上时给出【真实】id：名字掉后缀的 worktree
 *  因此能对上存活 worker 的 cmdline（gap-worker-driver-cold-start-inflight-blind 的方向是「多排除 ⇒
 *  少重派」，偏安全）。诊断口径见 enumerateTaskWorktreeRefs（不丢名字，`match` 可区分）。 */
export function enumerateTaskWorktreeTasks(root: string): string[] {
  return enumerateTaskWorktreeRefs(root).map((r) => r.taskId ?? r.name);
}

/** 扫描 /proc/<pid>/cmdline，返回所有含 `quay-task-worker` 的存活进程 cmdline（空格 join，读失败跳过）。
 *  procDir 是测试缝（缺省 /proc）。读不到 /proc（非 Linux / 权限）⇒ []（硬规则 3b：读不懂 ≠ 无存活，
 *  由调用方 fail-closed——enumerateColdStartInflight 交集为空即不排除，方向是「少排除 ⇒ 可能重派」，
 *  比「误判全部存活」安全）。 */
export function enumerateLiveWorkerCmdlines(procDir: string = "/proc", workerName: string = WORKER_PROCESS_NAME): string[] {
  let entries: string[];
  try {
    entries = fs.readdirSync(procDir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    if (!/^\d+$/.test(e)) continue;
    // 读 /proc/<pid>/cmdline 由 kernel leaf 单点实现（本文件原有第二份手搓副本 —
    // gap-judgment-rewrites-route-through-proc-identity-leaf）；procDir 原样透传作 leaf 的 procRoot。
    // ⛔ 读不成 ⇒ null ⇒ 跳过（与迁移前 catch 同路），不折成空串。
    const text = readProcCmdlineText(e, procDir);
    if (text === null) continue; // 进程已退 / 无权限 ⇒ 跳过
    const cmdline = text.trim();
    if (cmdline.includes(workerName)) out.push(cmdline);
  }
  return out;
}

// hasLiveWorkerForTask 已抽到 driver-shared.ts（与 readPidCmdline / classifyOrphanDispatch 同处，
// duration-report 经它取同一份判定）。本文件 re-export 保持旧 import 面。

/** 解出该 task 存活 worker 的 pid：重扫 /proc，返回第一个其 cmdline（空格 join）命中
 *  hasLiveWorkerForTask 的 pid；无命中 ⇒ null（读不到 /proc 也 null——硬规则 3b：读不懂 ≠ 无存活，
 *  由调用方决定是否信号）。procDir 是测试缝（与 enumerateLiveWorkerCmdlines 同款）。 */
function findLiveWorkerPid(taskId: string, procDir: string = "/proc", workerName: string = WORKER_PROCESS_NAME): number | null {
  let entries: string[];
  try {
    entries = fs.readdirSync(procDir);
  } catch {
    return null;
  }
  for (const e of entries) {
    if (!/^\d+$/.test(e)) continue;
    const text = readProcCmdlineText(e, procDir);
    if (text === null) continue; // 进程已退 / 无权限 ⇒ 跳过
    const cmdline = text.trim();
    if (hasLiveWorkerForTask(taskId, [cmdline], workerName)) return Number(e);
  }
  return null;
}

/** 某 pid 的存活【三值】读数（硬规则 3：三个取值互不同形，⛔ 缺「未评估」态就会把「没查成」读成“已退出”）。
 *   - "alive"   : procDir 可读 ∧ pid 条目在 ∧ 其 cmdline 可读且非空（真活进程）。
 *   - "exited"  : procDir 可读且**看得到进程表**（≥1 个 pid 条目）∧ pid 不在其中 ⇒ 测到的「不存在」；
 *                 或 pid 条目在但 cmdline 为空（僵尸/已退未收尸：读到了，它就是空的 ⇒ 也是测量）。
 *   - "unknown" : 读不到 procDir（非 Linux / 权限）∧ 或读到的是**没有任何 pid 条目的目录**
 *                 ⇒ 拿不到进程表 ⇒ 没查成，⛔ 不与 "exited" 同形（硬规则 3b）。
 *
 *  ⚠️ 判据选择：`≥1 个 pid 条目`而非「存在某个 procfs 特征文件」——本机 /proc 的 pid 条目数恒 ≥1
 *  （至少 pid 1），无需假设文件名；同时使「注入一个空目录」可被明确读成“没查成”而不是“进程都没了”。
 *  本函数只测【这个 pid 是否存在】，不测【它是不是本任务的 worker】（后者是 classifyOrphanDispatch
 *  的 hasLiveWorkerForTask 复核——两件事分开，⛔ 不合并成一个布尔）。 */
export type PidLiveness = "alive" | "exited" | "unknown";

export function probePidLiveness(pid: number, procDir: string = "/proc"): PidLiveness {
  let entries: string[];
  try {
    entries = fs.readdirSync(procDir);
  } catch {
    return "unknown";
  }
  const pids = entries.filter((e) => /^\d+$/.test(e));
  if (pids.length === 0) return "unknown"; // 看不到进程表 ⇒ 没查成（⛔ 不是「进程不存在」）
  if (!pids.includes(String(pid))) return "exited";
  // ⚠️ 这里【必须】用 Text 形而【不是】argv 形：本函数的契约要求区分「读不成」（⇒ unknown）与
  // 「读到了但空」（僵尸/已退未收尸 ⇒ exited，是【测量】而非「没查成」）。argv 形把空折成 null，
  // 那一折正好是硬规则 3b 的失败形态。读由 kernel leaf 单点实现
  // （gap-judgment-rewrites-route-through-proc-identity-leaf）；leaf 对二者分别给出 "" / null。
  const text = readProcCmdlineText(pid, procDir);
  if (text === null) return "unknown"; // 条目在但读不到（权限 / 竞态）⇒ 没查成
  return text.trim().length === 0 ? "exited" : "alive";
}

/** 冷启动「已在飞」排除集：task id 同时满足 ① 有 task/<id> worktree、② 有存活 worker 进程。二者缺一
 *  不纳入（只有 worktree 无进程 = orphan，可清、可重派；只有进程无 worktree = 尚未 fork，由内存
 *  running 覆盖）。opts.worktreeTasks / opts.workerCmdlines 是测试缝（null ⇒ 用真实 git / /proc）。 */
export function enumerateColdStartInflight(
  root: string,
  opts: { worktreeTasks?: string[] | null; workerCmdlines?: string[] | null; workerName?: string } = {},
): Set<string> {
  const worktreeTasks = opts.worktreeTasks ?? enumerateTaskWorktreeTasks(root);
  if (worktreeTasks.length === 0) return new Set(); // 无 task worktree ⇒ 无冷启动在飞（⛔ 不白扫 /proc）
  const workerName = opts.workerName ?? resolveWorkerProcessName(root);
  const workerCmdlines = opts.workerCmdlines ?? enumerateLiveWorkerCmdlines("/proc", workerName);
  const out = new Set<string>();
  for (const taskId of worktreeTasks) {
    if (hasLiveWorkerForTask(taskId, workerCmdlines, workerName)) out.add(taskId);
  }
  return out;
}

/** listWorktrees 的异步版（常驻循环体用——⛔ fast-mode-telemetry.listWorktrees 用 execFileSync 会冻住
 *  协调地板）。解析逻辑与其一致：`git worktree list --porcelain` → [{path, branch}]，git 失败 ⇒ []（fail-soft）。 */
async function listWorktreesAsync(root: string): Promise<Array<{ path: string; branch: string | null }>> {
  const r = await runAsync(["git", "-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], { timeoutMs: 5_000 });
  if (r.error || r.status !== 0) return [];
  const worktrees: Array<{ path: string; branch: string | null }> = [];
  let cur: { path: string; branch: string | null } | null = null;
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: line.slice("worktree ".length), branch: null };
      worktrees.push(cur);
    } else if (line.startsWith("branch ") && cur) {
      cur.branch = line.slice("branch ".length);
    }
  }
  return worktrees;
}

/** enumerateTaskWorktreeRefs 的异步版（常驻循环体用）。 */
async function enumerateTaskWorktreeRefsAsync(root: string): Promise<TaskWorktreeRef[]> {
  const taskIdSet = new Set(listTaskIds(root));
  const refs: TaskWorktreeRef[] = [];
  for (const wt of await listWorktreesAsync(root)) {
    const name = taskIdFromBranch(wt?.branch);
    if (name == null) continue;
    const { taskId, match } = resolveTaskName(name, taskIdSet);
    refs.push({ name, path: wt.path ?? null, branch: wt.branch ?? null, taskId, match });
  }
  return refs;
}

/** enumerateTaskWorktreeTasks 的异步版（常驻循环体用）。回落规则同同步版（⛔ 不丢条目）。 */
async function enumerateTaskWorktreeTasksAsync(root: string): Promise<string[]> {
  return (await enumerateTaskWorktreeRefsAsync(root)).map((r) => r.taskId ?? r.name);
}

/** enumerateColdStartInflight 的异步版（常驻循环体用）：git worktree list 改 spawn；/proc 扫进程仍是
 *  同步 fs（廉价、无 spawnSync 阻塞——task 4 只点名 git，不点名 /proc）。opts 测试缝同同步版。 */
export async function enumerateColdStartInflightAsync(
  root: string,
  opts: { worktreeTasks?: string[] | null; workerCmdlines?: string[] | null; workerName?: string } = {},
): Promise<Set<string>> {
  const worktreeTasks = opts.worktreeTasks ?? await enumerateTaskWorktreeTasksAsync(root);
  if (worktreeTasks.length === 0) return new Set(); // 无 task worktree ⇒ 无冷启动在飞（⛔ 不白扫 /proc）
  const workerName = opts.workerName ?? resolveWorkerProcessName(root);
  const workerCmdlines = opts.workerCmdlines ?? enumerateLiveWorkerCmdlines("/proc", workerName);
  const out = new Set<string>();
  for (const taskId of worktreeTasks) {
    if (hasLiveWorkerForTask(taskId, workerCmdlines, workerName)) out.add(taskId);
  }
  return out;
}

/** exit_code=143（128+SIGTERM=15）⇒ 外部 SIGTERM 杀——wrapper/shell 把信号转成退出码上报（Node 的 close
 *  事件 code=143、signal=null），区别于 worker 自崩（真实非零退出码）。failed 桶正是用它区分「外部杀」
 *  （driver 重启误伤 / 外部 kill，worker 正干着活被打断）与「自崩」（worker 缺陷）。 */
export function isSigtermExitCode(exitCode: number | null): boolean {
  return exitCode === 128 + signalExitCode("SIGTERM");
}

/** 该 task 分支相对 develop 是否有提交（直接量、可取假）：`git log develop..task/<id>` 非空 ⇒ 有实现
 *  产出（worker 在 worktree 里提交过）；空 ⇒ 零提交无产出。读失败（非 git 仓库 / develop 或 task/<id>
 *  分支不存在 / git 错误）⇒ null（硬规则 3b：读不懂 ≠ 无产出，⛔ 不得当「零提交」清掉）。
 *  gap-ff-retry-touches-state-relaxation：git 读法上收到 `driver-filters.ts` 的
 *  `taskBranchAheadOf(root, taskId, mergeTarget)`（touches 谓词的 ff-retry 资格要按**实际 merge target**
 *  读同一件事，而 driver-filters 不能反向 import 本文件——值环）。本函数是它 `mergeTarget="develop"`
 *  的薄委托：三态、语义与改动前逐字相同（既有调用方/测试仍从这里取名）。 */
export function taskBranchHasCommits(root: string, taskId: string): boolean | null {
  return taskBranchAheadOf(root, taskId, "develop");
}

/** `task/<id>` 分支 tip 的读数 —— **三态**（硬规则 3b：读不懂不得与「分支已消失」同形）。
 *  「分支缺失」是 already-landed 判据的一臂（落地后 fan-in 会删掉分支），而「git 读失败」⛔ 不能
 *  冒充成它：把读不懂折进 `absent` 就会让一次 git 故障被记成「代码已在合并目标上」。
 *  `git rev-parse --verify --quiet <ref>`：exit 0 = 有该 ref；exit 1 = 该 ref 不存在；其余（含
 *  spawn 错误、非 git 仓库）= unreadable。 */
export type TaskBranchTipReading =
  | { state: "present"; sha: string }
  | { state: "absent" }
  | { state: "unreadable" };

export function readTaskBranchTip(root: string, taskId: string): TaskBranchTipReading {
  const r = spawnSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `refs/heads/task/${taskId}`], { encoding: "utf8" });
  if (r.error) return { state: "unreadable" };
  if (r.status === 1) return { state: "absent" };
  if (r.status !== 0) return { state: "unreadable" };
  const sha = String(r.stdout ?? "").trim();
  return sha.length > 0 ? { state: "present", sha } : { state: "unreadable" };
}

/** orphan worktree 清理结果（可观测：removed/分支删除/错误/存活跳过/产出判定/信号区分）。 */
export interface OrphanCleanupResult {
  /** 找到 worktree 且 `git worktree remove --force` 全部成功。 */
  removed: boolean;
  /** 首个被移除（或移除失败）的 worktree 路径；未找到 ⇒ null。 */
  worktreePath: string | null;
  /** `task/<id>` 分支是否删除成功（worktree remove 不删分支；分支还在 ⇒ 下一轮 `-b` 重建仍失败）。 */
  branchDeleted: boolean;
  /** 移除失败的错误（worktree 找到但 remove 失败）；无错误 ⇒ null。 */
  error: string | null;
  /** worktree 有存活 worker 正在用 ⇒ 跳过清理（⛔ 不是「没找到」也不是「remove 失败」——独立取值，
   *  硬规则 3b：跳过 ≠ 已清）。false = 未跳过（已清 / 无 worktree / 正常失败）。 */
  skippedLiveWorker: boolean;
  /** 清理前 `git log develop..task/<id>` 判产出的读数（直接量）。true = 有提交、false = 零提交、
   *  null = 读不懂。false ⇒ 可清；true ⇒ 保留；null ⇒ fail-closed 保留（读不懂 ≠ 无产出）。 */
  hasCommits: boolean | null;
  /** 因「有提交 ⇒ 有实现产出」而跳过清理（⛔ 与 skippedLiveWorker 区分：后者是存活 worker 在用，前者是
   *  分支有产出）。仅 hasCommits === true 时为 true。 */
  preservedForCommits: boolean;
  /** failed 桶按信号区分：final_state=failed 且 exit_code=143 ⇒ 外部 SIGTERM 杀（区别于 worker 自崩）。 */
  sigtermExternal: boolean;
}

/**
 * orphan worktree 清理（gap-worker-driver-no-record-on-abnormal-death AC2）：worker 异常死亡（failed /
 * killed——worker 没跑完、无完成实现）后，其 orphan worktree 永久残留会挡 driver 下轮对同一
 * task 的 `git worktree add`（撞已存在路径 / 分支失败 ⇒ 需人工 remove）。清理 =
 * `git worktree remove --force <path>` + `git branch -D task/<id>`。⛔ 只在 worker 已退出（close 事件后）
 * 调用；⛔ completed 路径不调（落地判定已确认无残留）；⛔ exited-not-landed 路径不调——那是 worker
 * exit 0 跑到 fan-in 底但没落地（needs-human 闸拒绝 = 工作有效，套件绿 + 实现完成），分支/worktree
 * 必须保留供续做（gap-worker-needs-human-destroys-branch-worktree AC1），销毁会让完成实现永久丢失。
 * best-effort：移除失败（脏树 / 锁 / 活进程）不致命，error 落盘供观测，⛔ 不抛。
 *
 * gap-worker-driver-cold-start-inflight-blind AC2（存活校验）：重复派发场景下，被 kill 的【重复者】走
 * failed 终态触发本清理，而【原 worker】仍活、仍在用同一个 worktree——此时删除会连带误删原 worker 的
 * 共享 worktree+分支。故移除前先核：worktree 有存活 worker 正在用 ⇒ 跳过（skippedLiveWorker=true，
 * ⛔ 只清真 orphan）。workerCmdlines 是测试缝（null ⇒ 读真实 /proc）。
 *
 * gap-worker-cleanup-judgment-precision（清理判据精确化，AC1+AC2）：清理前查 `git log develop..task/<id>`
 * 判有无产出（直接量、可取假）——零提交 ⇒ 无产出可清；有提交 ⇒ 有实现保留（⛔ 纯终态字符串布尔判断
 * 会误删 SIGTERM 打断时有提交的 worktree）。failed 桶按信号区分：exit_code=143（外部 SIGTERM 杀）vs
 * 自崩，前者有提交则保留。outcome 是终态上下文（finalState/exitCode）——测试与调用方注入，null ⇒ 不
 * 区分信号（sigtermExternal=false，仅按 git log 判产出）。
 */
export function cleanupOrphanWorktree(
  root: string,
  taskId: string,
  workerCmdlines: string[] | null = null,
  outcome: { finalState?: string | null; exitCode?: number | null } | null = null,
  workerName: string = WORKER_PROCESS_NAME,
): OrphanCleanupResult {
  const paths = worktreePathsForTask(root, taskId);
  if (paths.length === 0) {
    return {
      removed: false, worktreePath: null, branchDeleted: false, error: null, skippedLiveWorker: false,
      hasCommits: null, preservedForCommits: false, sigtermExternal: false,
    };
  }
  const live = workerCmdlines ?? enumerateLiveWorkerCmdlines("/proc", workerName);
  if (hasLiveWorkerForTask(taskId, live, workerName)) {
    return {
      removed: false, worktreePath: paths[0] ?? null, branchDeleted: false, error: null, skippedLiveWorker: true,
      hasCommits: null, preservedForCommits: false, sigtermExternal: false,
    };
  }
  // 判产出（AC1）：零提交 ⇒ 清；有提交 ⇒ 保留；读不懂 ⇒ fail-closed 保留（⛔ 不得当「零提交」清掉）。
  const hasCommits = taskBranchHasCommits(root, taskId);
  const sigtermExternal = (outcome?.finalState ?? null) === "failed" && isSigtermExitCode(outcome?.exitCode ?? null);
  if (hasCommits !== false) {
    // hasCommits === true（有提交）⇒ 保留；=== null（读不懂）⇒ 保留但不声称「有提交」。
    return {
      removed: false, worktreePath: paths[0] ?? null, branchDeleted: false, error: null, skippedLiveWorker: false,
      hasCommits, preservedForCommits: hasCommits === true, sigtermExternal,
    };
  }
  let error: string | null = null;
  let removed = true;
  for (const p of paths) {
    const rm = spawnSync("git", ["-C", root, "worktree", "remove", "--force", p], { encoding: "utf8" });
    if (rm.status !== 0) {
      removed = false;
      error = (rm.stderr || "").trim() || `git worktree remove ${p} failed`;
    }
  }
  let branchDeleted = false;
  if (removed) {
    const bd = spawnSync("git", ["-C", root, "branch", "-D", `task/${taskId}`], { encoding: "utf8" });
    branchDeleted = bd.status === 0;
  }
  return {
    removed, worktreePath: paths[0] ?? null, branchDeleted, error, skippedLiveWorker: false,
    hasCommits, preservedForCommits: false, sigtermExternal,
  };
}

// ── superseded worktree 回收（gap-superseded-task-residual-worktree-never-reclaimed）──────────────
// 任务生命周期终止（supersede，经 task_write 改 status）后，其残留 worktree 单调累积、现有清理路径
// （cleanupOrphanWorktree 只在 worker 异常死亡路径触发、且保留有提交的）够不着。每轮 reconcile 步枚举
// task/<id> worktree、仅 status=superseded 进候选，双闸通过者按机件顺序回收。⛔ 分支一律保留（见函数 doc）。

/** worktree-process-reaper.ts 脚本绝对路径（本文件同目录，module-relative 解析——主检出 / worktree /
 *  bundle 同义）。superseded 回收的 reaper 步骤经 subprocess 调用（⛔ 不 import 其函数手搓——按机件顺序
 *  跑 gap-worktree-remove-orphans-probes 已建的正确入口）。 */
const WORKTREE_PROCESS_REAPER_ENTRY = fileURLToPath(new URL("./worktree-process-reaper.ts", import.meta.url));

/** 缺省 reaper 命令（--worktree <path> 模式）：收探针 / 挂死 runner。⛔ 脚本自持「不杀 real claude
 *  session / 不杀调用方自身进程树」安全包络（worktree-process-reaper.ts AC2）。 */
function defaultSupersededReaperCmd(root: string, worktreePath: string): string[] {
  return [process.execPath, "--experimental-strip-types", WORKTREE_PROCESS_REAPER_ENTRY, "--worktree", worktreePath, "--root", root];
}

/** 单个 task worktree 的 superseded 回收结果（可观测：status / 回收 / 双闸跳过 / 分支保留）。 */
export interface SupersededWorktreeReclaimResult {
  taskId: string;
  /** 该 task 的 status 读数：superseded / ready / done / needs-human / todo / unreadable（缺失或读不懂），
   *  另有 "worktree-name-unmatched"（该 worktree 的名字绑不上任何真实任务 id —— 见 ReclaimSupersededResult.
   *  mismatchedWorktreeNames）。四者两两不等（硬规则 3b）：unreadable 不与可回收（superseded）也不与跳过
   *  （任一真 status）同形；worktree-name-unmatched 更不同形——它说的不是「任务读不懂」，而是「这个
   *  worktree 的名字根本对不上任务库」，旧实现把它伪装成 unreadable（用截断名查真实库自然查不到）。 */
  status: string;
  /** 该 task worktree 路径（worktreePathsForTask 首条）；无 worktree ⇒ null。 */
  worktreePath: string | null;
  /** 实际回收成功（reaper 已跑 + `git worktree remove --force` 全部成功）。 */
  reclaimed: boolean;
  /** 因存活 worker 命中而跳过（⛔ 不清）。 */
  skippedLiveWorker: boolean;
  /** 门①命中且 status=superseded 时，本轮是否真的对存活 worker 发了 SIGTERM（⛔ 与 skippedLiveWorker
   *  区分——「跳过且已信号」与「跳过而未信号」必须可区分，硬规则 3b）。非门①分支恒 false。 */
  liveWorkerSignaled: boolean;
  /** 因 cwd 在 worktree 内的活进程（非 zombie ⇒ 活性；zombie 是死而未收，非活动）而跳过（⛔ 不清）。 */
  skippedLiveProcess: boolean;
  /** 移除后分支是否仍保留（`git rev-parse --verify task/<id>` exit 0 ⇒ true）。仅 reclaimed=true 时
   *  才读；其余 null。读失败（spawn error）⇒ null（读不懂 ≠ 已删）。 */
  branchPreserved: boolean | null;
  /** 移除失败的错误（尝试过但失败）；无 ⇒ null。 */
  error: string | null;
}

/** superseded worktree 回收（整轮）结果。 */
export interface ReclaimSupersededResult {
  /** 枚举到的候选（status === superseded）task 数。无候选 ⇒ 0（⛔ 不省略——「跑过且无候选」与「没跑」
   *  在载体上可区分，硬规则 4 推论三的读生产载体半边）。 */
  candidateCount: number;
  /** 每个被枚举的 task worktree 的回收结果（枚举序）。 */
  perTask: SupersededWorktreeReclaimResult[];
  /** 实际回收（reclaimed=true）的 task id。 */
  reclaimed: string[];
  /** 候选（superseded）但被双闸跳过的 task id（存活 worker / 活进程）。 */
  skipped: string[];
  /** 枚举到的、名字绑不上任何真实任务 id 的 worktree 名（gap-worktree-task-id-mismatch-defeats-
   *  leftover-worktree-exemption AC2/AC3 诊断载体）。与 perTask 的 status 独立：`candidateCount` 只数
   *  superseded，这些名字永远不进候选，⛔ 不能靠「候选为 0」推断「没有名字对不上的 worktree」。 */
  mismatchedWorktreeNames: string[];
}

/** 测试缝（与 cleanupOrphanWorktree 同款，null ⇒ 用真实 git / /proc / readTaskStatus）。 */
export interface SupersededReclaimOpts {
  /** 存活 worker cmdline 列表（null ⇒ enumerateLiveWorkerCmdlines()）。 */
  workerCmdlines?: string[] | null;
  /** 枚举到的 task/<id> worktree 的 task id（null ⇒ enumerateTaskWorktreeTasksAsync(root)）。 */
  worktreeTasks?: string[] | null;
  /** 名字→真实任务 id 的绑定（null ⇒ enumerateTaskWorktreeRefsAsync(root)）。优先于 worktreeTasks；
   *  诊断口径（mismatchedWorktreeNames / status:"worktree-name-unmatched"）只在此路径上可测。 */
  taskWorktreeRefs?: TaskWorktreeRef[] | null;
  /** task id → status 读取（null ⇒ readTaskStatus(root, id)）。 */
  statusOf?: ((taskId: string) => string | null) | null;
  /** task id → worktree 路径列表（null ⇒ worktreePathsForTaskAsync(root, id)）。 */
  pathsOf?: ((taskId: string) => Promise<string[]>) | null;
  /** 门②活进程列表（null ⇒ enumerateProcs()）。 */
  procs?: ProcInfo[] | null;
  /** reaper 命令（null ⇒ 真实 worktree-process-reaper.ts --worktree <path>）。入参 worktree 路径。 */
  reaperCmd?: ((worktreePath: string) => string[]) | null;
  /** pid 解析器（null ⇒ findLiveWorkerPid 重扫 /proc 按 cmdline 匹配解出 pid）。入参 task id，返回存活
   *  worker 的 pid；读不到 ⇒ null（⛔ 不伪造 pid）。 */
  pidOf?: ((taskId: string) => number | null) | null;
  /** 信号发送器（null ⇒ process.kill）。入参 pid + 信号名（"SIGTERM"）。默认 process.kill 可抛
   *  （进程已退/无权限）——调用方 best-effort 捕获，失败 ⇒ liveWorkerSignaled=false。 */
  sendSignal?: ((pid: number, signal: string) => void) | null;
  /** 本 workspace 的 worker `-n` 名（null ⇒ 解析自 root 的 .quay/profiles.yml）。⛔ 缺省不可回落到
   *  写死的 `quay-task-worker`——第三方项目改名后门①恒不命中 ⇒ 会回收（并 SIGTERM）在飞 worker 的
   *  worktree（与 orphan-finalize 同一缺陷面，见 resolveWorkerProcessName）。 */
  workerName?: string | null;
}

/**
 * superseded worktree 回收（gap-superseded-task-residual-worktree-never-reclaimed）：任务生命周期终止
 * （supersede，经 task_write 改 status）后，其残留 worktree 单调累积、只有人工手清路径。修法 = 每轮
 * reconcile 步枚举 task/<id> worktree，仅 status=superseded 进候选，双闸通过者按机件顺序回收：
 *   ① 先 `worktree-process-reaper.ts --worktree <path>`（收探针/挂死 runner——已建的正确入口，脚本自持
 *     「不杀 real claude」安全包络）；
 *   ② 再 `git worktree remove --force <path>`。
 * 双闸（回收前）：① hasLiveWorkerForTask 命中 ⇒ skippedLiveWorker（⛔ 不清，同 cleanupOrphanWorktree）；
 * ② cwd 在 worktree 内的活进程（非 zombie）⇒ skippedLiveProcess（⛔ 不清）。⛔ 分支一律保留
 * （不 `git branch -D`）——superseded 的实现偶有被后继「取用」的先例（实证表里 gap-execution-loop 的
 * ff-merge.ts 正是这么被搬走的），删分支会让这条路径永久断掉；回收的是磁盘，不是历史。
 * 门①命中且 status=superseded（本函数候选集恒 superseded，显式判 status 是防御性自证）时，对存活
 * worker 解出 pid 并发 SIGTERM（gap-superseded-mid-flight-live-worker-not-stopped）：撤回后的 worker
 * 正实现一个已知为假的前提，「继续实现」在定义上不存在有效工作可保护，故跳过磁盘回收、但终止进程；
 * 进程退出是异步的，磁盘回收留给下一轮 reconcile（届时 hasLiveWorkerForTask 已判 false）。结果独立
 * 字段 liveWorkerSignaled 记录「是否真发了信号」（⛔ 与 skippedLiveWorker 共用一个布尔会把「跳过未信号」
 * 与「跳过已信号」读成同值，硬规则 3b）。发信号失败（pid 读不到/进程已退/无权限）不致命，记 false。
 * 读不懂（任务文件缺失 / status 解析不出）给独立取值 "unreadable"，不与可回收（superseded）也不与
 * 跳过（任一真 status）同形（硬规则 3b），且一律不清。
 *
 * 名字掉了后缀的 worktree（gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption）：
 * 旧实现把分支名直接当任务 id 去查（statusOf(name)），掉后缀的名字查不到真实任务 ⇒ 记成 "unreadable"
 * ——「用错误字符串查不到」伪装成了「读不懂」。修法：枚举改走 enumerateTaskWorktreeRefsAsync，名字先经
 * resolveTaskName 绑回真实任务 id（唯一前缀 ⇒ 正确关联，例：quay-worktrees/gap-worker-driver-counts-
 * transient-rate-limit → gap-worker-driver-counts-transient-rate-limit-as-fast-death-and-parks-task-
 * needs-human，绑不上 ⇒ 独立取值 "worktree-name-unmatched" 并落进 mismatchedWorktreeNames，⛔ 不冒充
 * unreadable）。
 * best-effort：移除失败（脏树/锁/活进程）不致命，error 落盘供观测，⛔ 不抛。
 */
export async function reclaimSupersededWorktrees(
  root: string,
  opts: SupersededReclaimOpts = {},
): Promise<ReclaimSupersededResult> {
  // 用 refs（名字→id 绑定）而非裸名字：诊断需要「名字」与「绑上的 id」两个值同时在场
  // （硬规则 3b——`unmatched` 必须与 `unreadable` 可区分）。worktreeTasks 测试缝保留（裸名字 ⇒ 视为
  // exact，与旧行为逐字一致）。
  const refs: TaskWorktreeRef[] = opts.taskWorktreeRefs
    ?? (opts.worktreeTasks
      ? opts.worktreeTasks.map((name) => ({ name, path: null, branch: null, taskId: name, match: "exact" as const }))
      : await enumerateTaskWorktreeRefsAsync(root));
  const mismatchedWorktreeNames = refs.filter((r) => r.match === "unmatched").map((r) => r.name);
  if (refs.length === 0) {
    return { candidateCount: 0, perTask: [], reclaimed: [], skipped: [], mismatchedWorktreeNames };
  }
  const statusOf = opts.statusOf ?? ((taskId: string) => readTaskStatus(root, taskId));
  // 路径查找优先用本轮枚举的 refs（它们的 path 就是这次的读数，且【名字对不上时也在场】——⛔ 不再按
  // 名字重跑一次精确匹配，否则掉后缀的 worktree 永远查不到路径、回收步骤对它形同虚设）；refs 没带路径时
  // （worktreeTasks 测试缝只给名字）回落到 worktreePathsForTaskAsync（它自己也带后缀截断臂）。
  const pathsOf = opts.pathsOf ?? (async (taskId: string) => {
    const fromRefs = refs.filter((r) => (r.taskId ?? r.name) === taskId && r.path).map((r) => r.path as string);
    return fromRefs.length > 0 ? fromRefs : worktreePathsForTaskAsync(root, taskId);
  });

  // 第一遍：读 status，仅 superseded 进候选。
  const statusByTask = new Map<string, string>();
  const candidates: string[] = [];
  for (const ref of refs) {
    const key = ref.taskId ?? ref.name;
    const status = ref.match === "unmatched" ? "worktree-name-unmatched" : (statusOf(key) ?? "unreadable");
    statusByTask.set(key, status);
    if (status === TASK_STATUS.SUPERSEDED) candidates.push(key);
  }

  // 双闸共享扫 /proc（仅在有候选时；无候选不白扫——同 enumerateColdStartInflight 的 short-circuit）。
  const workerName = opts.workerName ?? resolveWorkerProcessName(root);
  const workerCmdlines = candidates.length > 0 ? (opts.workerCmdlines ?? enumerateLiveWorkerCmdlines("/proc", workerName)) : [];
  const procs = candidates.length > 0 ? (opts.procs ?? enumerateProcs()) : [];
  const reclaimed: string[] = [];
  const skipped: string[] = [];

  const perTask: SupersededWorktreeReclaimResult[] = [];
  for (const ref of refs) {
    const taskId = ref.taskId ?? ref.name;
    const status = statusByTask.get(taskId)!;
    if (status !== TASK_STATUS.SUPERSEDED) {
      perTask.push({ taskId, status, worktreePath: ref.path ?? null, reclaimed: false, skippedLiveWorker: false, liveWorkerSignaled: false, skippedLiveProcess: false, branchPreserved: null, error: null });
      continue;
    }
    const paths = await pathsOf(taskId);
    const p = paths[0] ?? null;
    if (p === null) {
      perTask.push({ taskId, status, worktreePath: null, reclaimed: false, skippedLiveWorker: false, liveWorkerSignaled: false, skippedLiveProcess: false, branchPreserved: null, error: null });
      continue;
    }
    // 门①：存活 worker（同 cleanupOrphanWorktree）。
    if (hasLiveWorkerForTask(taskId, workerCmdlines, workerName)) {
      skipped.push(taskId);
      // 仅 status=superseded 才发 SIGTERM（⛔ 不含 needs-human——该状态活 worker 可能正合法收尾，语义不如
      // superseded 干净）。此分支只在候选（superseded）内到达，status 恒为 superseded；显式判 status 是
      // 防御性自证（若候选集将来扩到 needs-human，仍不会误信号）。
      let liveWorkerSignaled = false;
      if (status === TASK_STATUS.SUPERSEDED) {
        const resolvePid = opts.pidOf ?? ((taskId) => findLiveWorkerPid(taskId, "/proc", workerName));
        const send = opts.sendSignal ?? ((pid, signal) => process.kill(pid, signal));
        const pid = resolvePid(taskId);
        if (pid != null) {
          try {
            send(pid, "SIGTERM");
            liveWorkerSignaled = true;
          } catch {
            liveWorkerSignaled = false; // 进程已退/无权限 ⇒ 记未发（best-effort，⛔ 不抛）。
          }
        }
      }
      perTask.push({ taskId, status, worktreePath: p, reclaimed: false, skippedLiveWorker: true, liveWorkerSignaled, skippedLiveProcess: false, branchPreserved: null, error: null });
      continue;
    }
    // 门②：cwd 在 worktree 内的活进程（非 zombie）。
    if (procs.some((proc) => proc.state !== "Z" && cwdUnder(proc.cwd, p))) {
      skipped.push(taskId);
      perTask.push({ taskId, status, worktreePath: p, reclaimed: false, skippedLiveWorker: false, liveWorkerSignaled: false, skippedLiveProcess: true, branchPreserved: null, error: null });
      continue;
    }
    // 回收动作（机件顺序）：先 reaper 再 remove。
    const reaperArgv = opts.reaperCmd ? opts.reaperCmd(p) : defaultSupersededReaperCmd(root, p);
    await runAsync(reaperArgv, { timeoutMs: 30_000 });
    const rm = await runAsync(["git", "-C", root, "worktree", "remove", "--force", p], { timeoutMs: 30_000, collectStderr: true });
    const removed = rm.status === 0;
    let branchPreserved: boolean | null = null;
    if (removed) {
      const br = await runAsync(["git", "-C", root, "rev-parse", "--verify", `task/${taskId}`], { timeoutMs: 5_000 });
      branchPreserved = br.status === 0 ? true : (br.status === null ? null : false);
    }
    if (removed) reclaimed.push(taskId);
    perTask.push({
      taskId, status, worktreePath: p, reclaimed: removed,
      skippedLiveWorker: false, liveWorkerSignaled: false, skippedLiveProcess: false,
      branchPreserved,
      error: removed ? null : (rm.stderr || "").trim() || `git worktree remove ${p} failed`,
    });
  }

  return { candidateCount: candidates.length, perTask, reclaimed, skipped, mismatchedWorktreeNames };
}

/** verified 态的证据载体：status 已读为 "done"、worktree 已确认无残留。 */
export interface LandingEvidence {
  status: typeof TASK_STATUS.DONE;
  worktreePresent: false;
}

/** `landedSha` 是否为 `branch`（缺省 develop）的 tip 或祖先（`git merge-base --is-ancestor`）。
 *  D5：机械 fan-in 落地后，落地判定从 ff 结果派生——读【正确的】独立量（git develop 状态），
 *  ⛔ 不再读主检出工作分支的 `tasks/*.md`（主检出停 doc-only 分支 = 合法滞后，读它 ⇒ 假 not-landed）。
 *  git 读失败（非 git 仓库 / 对象不存在 / rev-parse 失败）⇒ null（读不懂 ≠ 非祖先）。 */
export function isShaAncestorOfBranch(root: string, sha: string, branch: string = "develop"): boolean | null {
  const tip = spawnSync("git", ["-C", root, "rev-parse", branch], { encoding: "utf8" });
  if (tip.status !== 0 || tip.error || !(tip.stdout ?? "").trim()) return null;
  const r = spawnSync("git", ["-C", root, "merge-base", "--is-ancestor", sha, (tip.stdout ?? "").trim()], { encoding: "utf8" });
  if (r.error) return null;
  return r.status === 0;
}

// ── 当前 develop 红签名集：**唯一的写侧**（`gap-develop-red-set-writer` AC4）────────────────────────
//
// 分工：`worker-fan-in.ts` 只**观测**（`DevelopRedReading`，随 fan-in 结果回传）；落盘只在这里、
// 只被 `--mechanical-fan-in` 入口调用一次。fleet 侧（另一个工作区）对同一载体只有消费权、没有写权限
// ——「写者只有 driver 进程」因此是可核的结构事实，而不是一句约定（`plugin/test/develop-red-set.test.mjs`
// 的 AC4 用两条判据守着：调用点数 = 1 且落在本文件；fleet 侧的只读路径不产生任何磁盘写入）。
//
// 判定（Plan 第 3 条）：红 ⇒ upsert 该 key；绿（本轮在 develop 基线树上真的跑过且没再红，且 develop 前进）
// ⇒ 移除该 key——**移除就是「红消失」的机械信号**。
//
// 三态落盘（`gap-develop-red-set-empty-conflates-clean-with-not-evaluated`）：判定的**只有**「完整评估过」
// 的观测；一次**没评估成**的观测（`state: "not-evaluated"`）写出的是一份**显式的未评估载体**
// （`state` + `reasonKind` + `reason`，`reds` 原样沿用），⛔ 不再「本轮不写」—— 那会让旧的 `reds: []`
// 继续冒充「基线干净」，正是本任务要消灭的折叠。`null`（这一轮没进 A/B）仍不写：它是不适用，⛔ 不是
// 「没评估成」（两者在类型上分开）。
/** 一轮机械 fan-in 是否「**绿轮**且没有 develop 观测」——判据**只读**结果上的直接量，⛔ 不猜、⛔ 不读墙钟。
 *
 *  病（`gap-develop-red-set-carrier-stale-on-green-round`）：`baseline-red` 的 A/B **只在 suite 红时**
 *  才跑（`worker-fan-in.ts` 的 `runBaselineEquivalence` 挂在红块上）⇒ 绿轮**结构上**永远拿不到观测，
 *  `observation === null` ⇒ 旧实现整轮不写 ⇒ 载体停在上一个红轮。本函数把「这一轮确实是绿轮」这个
 *  事实从结果里**取出来**，让写侧能落第三态而不是当作「不适用」。
 *
 *  绿轮的两条**互斥**来路（都与「没跑 suite」不同形）：
 *   · `suiteOutcome === "done"` —— suite 真跑过且绿；
 *   · `rerun.state === "rerun-green"` —— suite 红、但本轮内重跑点名文件后转绿（终态仍是绿）。
 *  ⛔ `landed-already`（分支早就在 develop 上、**suite 根本没跑**）⇒ `suiteOutcome === null` ⇒ 这里
 *  返回 `null`：它没有观测，也没有「绿」这个事实，⛔ 不能冒充一次绿轮（否则每次陈旧 worktree 重入
 *  都会把载体刷成 not-evaluated 并让年龄读数虚增）。
 *  `evaluatedAt` 取**这一轮自己的** suite 结束时刻（`suiteFinishedEpoch`），⛔ 不取墙钟：两个方向的
 *  年龄读数才是同一把尺。取不到 ⇒ 省略（由调用方用 `now()` 兜底，⛔ 不在这里伪造一个时刻）。 */
export function greenRoundWithoutDevelopObservation(
  result: Pick<MechanicalFanInResult, "outcome" | "suiteOutcome" | "suiteFinishedEpoch" | "rerun" | "developSha">,
  task: string,
): { task: string; evaluatedAt?: string; develop?: string | null } | null {
  if (!isLandedFanInOutcome(result.outcome)) return null;
  const green = result.suiteOutcome === "done" || result.rerun?.state === "rerun-green";
  if (!green) return null;
  const epoch = result.suiteFinishedEpoch;
  const evaluatedAt = typeof epoch === "number" && Number.isFinite(epoch) && epoch > 0
    ? new Date(epoch * 1000).toISOString()
    : undefined;
  // 本轮**已知**的基线 SHA（mergeTarget tip，ff 之前）——它是这一轮真正对之运行的那棵树；
  // 取不到 ⇒ `null`（纯函数侧沿用上一份，⛔ 不伪造）。
  const develop = typeof result.developSha === "string" && result.developSha.trim() !== "" ? result.developSha : null;
  return { task, ...(evaluatedAt === undefined ? {} : { evaluatedAt }), develop };
}

/** 阈值动作（AC2）的启用/注入面。
 *  ⛔ **缺省不启用**：`applyDevelopRedObservation` 的生产动作只由 driver 的 `--mechanical-fan-in`
 *  入口打开（`priority.enabled`）—— 于是纯维护调用（含既有测试）保持逐字行为，而「动作来自读数」
 *  是一条可核的接线，不是隐式副作用。
 *  `deriveReading:false` = **把派生读数关掉**（DoD 的反例判据）：读数落 `null` ⇒ 阈值判定拿不到
 *  读数 ⇒ 动作消失，而载体的三态 / 红集**逐字不变**。
 *  `filer` = 注入缝（测试用固定时钟 + 假立案器）；缺省经 Provider ABI 真立案。 */
export interface DevelopRedPriorityOptions {
  enabled: boolean;
  deriveReading?: boolean;
  thresholds?: DevelopRedPriorityThresholds;
  quayNativeCli?: string;
  /** 本 kernel 的 plugin root（第三方宿主里 `<kernel>/vendor/quay-native/dist/quay-native.js` 的锚点）。
   *  缺省 = `resolveKernelPluginRoot()`；显式 `null` = 没有 kernel 根（hermetic 负控）。
   *  ⛔ 不把 CLI 路径本身传进来：路径解析只有 `resolveTaskCliEntry` 一份（AC3）。 */
  kernelPluginRoot?: string | null;
  /** 注入缝：`null` = 真实立案。返回 `{ ok, taskId, reason }`。 */
  filer?: ((spec: DevelopRedPriorityTaskSpec) => { ok: boolean; taskId: string; reason: string }) | null;
}

export function applyDevelopRedObservation(opts: {
  root: string;
  /** 取 SHA 祖先关系的 git 上下文（通常是 fan-in worktree）；缺省 = root。 */
  worktree?: string;
  observation: DevelopRedReading | null | undefined;
  /** **绿轮**（suite 真跑过、终态绿）却**没有** baseline-red 观测 —— 显式的第三态输入
   *  （`gap-develop-red-set-honest-not-evaluated-on-green-round`）。
   *  ⛔ 缺省/`null` ⇒ 逐字旧行为（`observation` 为空 ⇒ `no-observation`，整轮不写）：
   *  「这一轮**没进** A/B」（不适用）与「这一轮是绿轮、**没有观测源**」在类型上分开，⛔ 不共用一个 `null`
   *  （硬规则 3b：两种不同的世界不得共用同一个取值）。 */
  greenRound?: {
    /** 做这次 fan-in 的任务（进载体的溯源面）。 */
    task: string;
    /** 这一轮的时刻（ISO）；缺省取 `now()`。 */
    evaluatedAt?: string;
    /** 本轮已知的基线 SHA（mergeTarget tip）；不知道 ⇒ 省略（⛔ 不伪造）。 */
    develop?: string | null;
  } | null;
  /** 注入缝（测试用）；缺省走 `git merge-base --is-ancestor`。 */
  isAncestor?: (ancestor: string, descendant: string) => boolean | null;
  /** 阈值动作（AC2）：缺省 `null` ⇒ 只落读数与判定，不立案。 */
  priority?: DevelopRedPriorityOptions | null;
  /** 时钟注入缝（动作记录的时刻）；缺省真实时钟。 */
  now?: () => Date;
}): {
  written: boolean; reason: string | null; develop: string | null; reds: number;
  /** 本次落盘的评估态（未写 ⇒ null）。消费方据**这三个互不相等的取值**分叉，⛔ 不据 `reds.length`。 */
  state: DevelopRedState | null;
  /** 本次落盘的派生读数（未写 / 读数被关掉 ⇒ null）。 */
  reading: DevelopRedSetReading | null;
  /** 本次落盘的阈值动作记录（未写或未启用动作 ⇒ 仍是纯判定记录，`action:"none"`）。 */
  prioritySignal: DevelopRedPrioritySignalRecord | null;
} {
  const obs = opts.observation;
  const green = opts.greenRound ?? null;
  if ((obs === null || obs === undefined) && green === null) {
    return { written: false, reason: "no-observation", develop: null, reds: 0, state: null, reading: null, prioritySignal: null };
  }
  const prev = readDevelopRedSet(opts.root);
  // 读不懂现有载体（坏 JSON / 坏行）⇒ **本轮不写**：把「读不出旧红集」当成「旧红集为空」会让
  // 所有未观测到的 key 静默消失（硬规则 3b 的反面）。文件缺失是合法的首轮状态，不算读不懂。
  if (!prev.evaluated && prev.reason !== "missing-file") {
    return { written: false, reason: `carrier-unreadable: ${prev.reason}`, develop: null, reds: 0, state: null, reading: null, prioritySignal: null };
  }
  const prevSet = prev.evaluated ? prev.set : null;
  // ── 三条分支，**一个**写调用点（既有 AC4 的「写者唯一」判据按调用点数计，⛔ 不因新增分支而放宽）──
  let next;
  if (obs === null || obs === undefined) {
    // 绿轮无观测（第三态的**另一个**成因）：⛔ 不是「不写」（那样载体永远停在上一个红轮），也⛔ 不是
    // 「clean」（任务树绿 ≠ develop 绿 —— 硬规则 4b）。写显式的未测量载体，`reds` 与连续计数原样沿用。
    next = markDevelopRedGreenRoundNoObservation(prevSet, {
      task: green!.task,
      evaluatedAt: green!.evaluatedAt ?? (opts.now ?? (() => new Date()))().toISOString(),
      ...(typeof green!.develop === "string" && green!.develop.trim() !== "" ? { develop: green!.develop } : {}),
    });
    // 同款守卫：一个说不出 develop 是谁的载体没有信息量（⛔ 不伪造一个 SHA）。
    if (next.develop.trim() === "") {
      return { written: false, reason: "green-round-without-develop-sha", develop: null, reds: 0, state: null, reading: null, prioritySignal: null };
    }
  } else if (obs.state === "not-evaluated") {
    // 未评估：写一份**显式的**未评估载体（AC1 ①），`reds` 原样沿用。
    next = markDevelopRedNotEvaluated(prevSet, obs);
    // ⛔ 一个说不出 develop 是谁的载体没有信息量（且会让旧读者把它当「这一版 develop 上没有红」）。
    // 首轮就没评估成 ⇒ 不写（调用方已被告知 reason），⛔ 不伪造一个 SHA。
    if (next.develop.trim() === "") {
      return { written: false, reason: "not-evaluated-without-develop-sha", develop: null, reds: 0, state: null, reading: null, prioritySignal: null };
    }
  } else {
    const gitDir = opts.worktree ?? opts.root;
    const isAncestor = opts.isAncestor ?? ((a: string, b: string): boolean | null => {
      if (a === b) return true;
      const r = spawnSync("git", ["-C", gitDir, "merge-base", "--is-ancestor", a, b], { encoding: "utf8" });
      if (r.error) return null;
      if (r.status === 0) return true;
      // exit 1 = 明确「不是祖先」；其它（对象不存在 / 非 git 仓库）⇒ 读不懂（⛔ 不折成 false 以外的判断）。
      return r.status === 1 ? false : null;
    });
    // develop 是否前进（Plan 第 3 条的移除前提③）。⛔ 读不懂祖先关系（null）⇒ **不删**任何 key——
    // 那时「这一轮通过」说明不了「在这个 develop 上消失了」。
    const advanced = prevSet !== null ? isAncestor(prevSet.develop, obs.develop) === true : true;
    next = maintainDevelopRedSet(prevSet, obs, { developAdvanced: advanced });
  }

  // ── 阈值动作（AC2）──────────────────────────────────────────────────────────────────────────────
  // `priority` 缺省 null ⇒ 只落读数与判定（`action:"none"`）。生产动作只由 `--mechanical-fan-in`
  // 入口启用 —— 「动作来自读数」因此是一条可核的接线，而不是隐式副作用。
  const priority = opts.priority ?? null;
  if (priority !== null && priority.enabled) {
    // 注入阈值（测试缝）：阈值原样落进载体的 `prioritySignal.threshold`，于是「声明阈值」可核。
    const thresholds = priority.thresholds ?? DEVELOP_RED_PRIORITY_THRESHOLDS;
    if (priority.deriveReading === false) {
      // DoD 反例判据：**把派生读数关掉** —— 读数 `null` ⇒ 判定拿不到读数 ⇒ 动作必然消失；
      // 载体的 `state` / `reds` / `reasonKind` 逐字不变（⛔ 不是把整条求值旁路掉）。
      next.reading = null;
      next.prioritySignal = developRedPrioritySignal(null, next.evaluatedAt, {
        knownReds: next.reds.length, reasonKind: next.reasonKind,
      }, thresholds);
    } else if (next.prioritySignal !== null) {
      next.prioritySignal = {
        ...developRedPrioritySignal(next.reading, next.evaluatedAt, {
          knownReds: next.reds.length, reasonKind: next.reasonKind,
        }, thresholds),
      };
      if (next.reading !== null && next.prioritySignal.crossed) {
        const actedAt = (opts.now ?? (() => new Date()))().toISOString();
        const already = existingDevelopRedPriorityFiling(prevSet, next.reading);
        if (already !== null) {
          next.prioritySignal = {
            ...next.prioritySignal,
            action: "already-filed",
            taskId: already,
            reason: null,
            actedAt,
          };
        } else {
          const attempted = existingDevelopRedPriorityAttempt(prevSet, next.reading);
          if (attempted !== null) {
            // 同段内已尝试过、且失败原因是「解析不出 CLI」⇒ ⛔ 不再 spawn（它只会原样重演）。
            // 独立取值：⛔ 不折叠成 `filing-failed`（那读作「这次失败、下次再试」，正是本缺陷的形态）。
            next.prioritySignal = {
              ...next.prioritySignal,
              action: "already-attempted",
              taskId: null,
              reason: attempted.reason,
              actedAt,
            };
          } else {
            const spec = developRedPriorityTaskSpec(next, next.reading, next.prioritySignal);
            const filed = priority.filer
              ? priority.filer(spec)
              : fileDevelopRedPriorityTask(opts.root, spec, {
                ...(priority.quayNativeCli === undefined ? {} : { quayNativeCli: priority.quayNativeCli }),
                ...(priority.kernelPluginRoot === undefined ? {} : { kernelPluginRoot: priority.kernelPluginRoot }),
              });
            next.prioritySignal = {
              ...next.prioritySignal,
              action: filed.ok ? "filed" : "filing-failed",
              taskId: filed.ok ? filed.taskId : null,
              reason: filed.ok ? null : filed.reason,
              actedAt,
            };
          }
        }
      }
    }
  }

  const w = writeDevelopRedSet(opts.root, next);
  return {
    written: w.written, reason: w.reason, develop: next.develop, reds: next.reds.length, state: next.state,
    reading: next.reading, prioritySignal: next.prioritySignal,
  };
}

/** 落地判定（AC1 判据），经 AC153 单一不变式 verifyIndependently 表达成 DriverResult（⛔ 不信
 *  exitCode，读任务侧独立直接量）。两态输入： *   - `landedSha`（机械 fan-in 落地后传入）= ff 结果的落地 sha ⇒ 判定从 ff 结果派生
 *     （landedSha 是 `branch` tip/祖先 ∧ 无残留 worktree），⛔ 不读 readTaskStatus（D5）；
 *   - `landedSha` null（未跑机械 fan-in / red / 旧路径）⇒ 沿用 status-based 判定（status=done ∧ 无残留）。
 * `branch`（缺省 develop）= 本任务的合并目标分支名（resolveTaskMergeTarget：`develop` 或 `goal/<GOAL>`）——
 * 落 goal 分支的任务其落地提交按设计不在 develop 上，⛔ 不能拿 develop 当基准判祖先（否则成功落地被记
 * exited-not-landed，gap-goal-branch-landing-judged-against-develop-not-merge-target）。仅在 `landedSha`
 * 非空时被读到；缺省 develop ⇒ 既有行为逐字不变。
 * 三态（证伪优先）：
 *   verified      = 落地判据证实（独立判据证实落地）
 *   failed        = 任一独立量证伪（⛔ 不需读全另一量）
 *   not-evaluated = 既未证真也未证伪（读不懂，⛔ 不伪造成 failed）
 * 下游 computeOutcome 把 verified→completed、failed/not-evaluated→exited-not-landed（fail-closed 朝
 * 「未完成」，但保留 reason 区分「证伪」与「未评估」）。 */
export function computeLandingState(
  root: string,
  taskId: string,
  landedSha: string | null = null,
  branch: string = "develop",
): DriverResult<LandingEvidence> {
  const worktreePresent = worktreePresentForTask(root, taskId);

  // D5：机械 fan-in 落地后，判定从 ff 结果派生（读 git <branch> 状态，⛔ 非主检出工作分支的 tasks/*.md）。
  // gap-goal-branch-landing-judged-against-develop-not-merge-target：`branch` = 本任务的合并目标
  // （resolveTaskMergeTarget），落 goal/<id> 的任务落地提交按设计不在 develop 上 ⇒ 拿 develop 判祖先
  // 会把成功落地记成 exited-not-landed。develop 缺省 ⇒ 既有行为逐字不变（AC1②）。
  if (landedSha != null && landedSha !== "") {
    const ancestor = isShaAncestorOfBranch(root, landedSha, branch);
    const failedParts: string[] = [];
    if (ancestor === false) failedParts.push(`landedSha ${landedSha} is not ${branch} tip/ancestor`);
    if (worktreePresent === true) failedParts.push(`leftover worktree task/${taskId} still present`);
    return verifyIndependently(
      {
        value: { status: "done", worktreePresent: false },
        verifiedBy: `landedSha is ${branch} tip/ancestor ∧ no leftover worktree (ff-result-derived, ⛔ not stale main-checkout status)`,
        failedReason: failedParts.join(" and "),
        notEvaluatedReason:
          ancestor === null
            ? "landedSha ancestry unreadable (git merge-base failed)"
            : "worktree state unreadable (git worktree list failed)",
      },
      () => {
        // 证伪优先：landedSha 不在 <branch> 历史 / 残留 worktree，任一证伪 ⇒ failed。
        if (ancestor === false) return false;
        if (worktreePresent === true) return false;
        // 证真：landedSha 是 <branch> tip/祖先 ∧ 确认无残留。
        if (ancestor === true && worktreePresent === false) return true;
        // 读不懂（ancestor 或 worktree 读不到，且未证伪）⇒ not-evaluated。
        return null;
      },
    );
  }

  const status = readTaskStatus(root, taskId);
  return verifyIndependently(
    {
      value: { status: TASK_STATUS.DONE, worktreePresent: false },
      verifiedBy: "task status=done ∧ no leftover worktree (independent task-side read)",
      failedReason: landingFailedReason(status, worktreePresent, taskId),
      notEvaluatedReason:
        status === null
          ? "task status unreadable (task file missing or unreadable)"
          : "worktree state unreadable (git worktree list failed)",
    },
    () => {
      // 证伪优先：任一独立量可读且证伪 ⇒ failed（⛔ 不等另一量）。
      if (status !== null && status !== TASK_STATUS.DONE) return false; // status 可读且 ≠ done
      if (worktreePresent === true) return false; // 残留 worktree
      // 证真：status=done ∧ 确认无残留。
      if (status === TASK_STATUS.DONE && worktreePresent === false) return true;
      // 读不到（status 或 worktree 读不到，且未证伪）⇒ not-evaluated（⛔ 不伪造成 failed）。
      return null;
    },
  );
}

/** 证伪理由（独立判据证伪落地时用：status≠done 或 残留 worktree，逐条拼）。 */
function landingFailedReason(status: string | null, worktreePresent: boolean | null, taskId: string): string {
  const parts: string[] = [];
  if (status !== null && status !== TASK_STATUS.DONE) parts.push(`task status=${status} (not done)`);
  else if (status === null) parts.push("task status unreadable");
  if (worktreePresent === true) parts.push(`leftover worktree task/${taskId} still present`);
  return parts.join(" and ");
}

/** 把一条 outcome 追加写入指定文件（mkdir -p + appendFileSync，一行一 JSON）。
 *
 *  **词表闸**（gap-worker-outcome-final-state-landed-is-a-dead-value）：本函数是 `worker-outcome.jsonl`
 *  的**唯一**落盘点（4 个内部调用点 + appendOutcome 包装都经它）⇒ `assertFinalState` 放在这里，
 *  就把「`landed` 这类词表外取值」从**写入面**上移除掉了，而不仅是在文档里声明它不合法。
 *  闸在 mkdir/append **之前**：拒收时不留半条记录、不留新目录（负控制断言载体文件不存在）。 */
export function appendOutcomeToFile(file: string, outcome: ReturnType<typeof computeOutcome>): string {
  assertFinalState(outcome.final_state, `appendOutcomeToFile → ${path.basename(file)}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(outcome) + "\n", "utf8");
  return file;
}

/** 把一条 outcome 追加写入 <root>/.quay/worker-outcome.jsonl（gitignored 运行时日志）。 */
export function appendOutcome(root: string, outcome: ReturnType<typeof computeOutcome>): string {
  return appendOutcomeToFile(path.join(root, WORKER_OUTCOME_REL), outcome);
}

// ── 「为什么卡住」投影到【任务记录】（gap-worker-blocker-reason-invisible-on-the-board）────────────────
// 缺陷（两处逐字读数见任务体 / AC1）：
//  ① worker 在 worktree 里写进 `tasks/<id>.md` 的阻塞记录，只有在 fan-in 的 ff 真的落地时才进 develop
//     —— 任务因故不落地 ⇒ 它自己的说明永远不落地。
//  ② 失败原因其实【已经在】唯一的耐久台账 `.quay/worker-outcome.jsonl`（`failure_reason`），但那是
//     gitignored 运行态：干净 checkout 里根本没有，看板（读 provider 任务存储）也读不到
//     ⇒ 「任务为何卡住」在人看的地方不可见、循环静默。
//
// 归属（AC1 指名）：写 reason 的是本文件 computeOutcome（`failure_reason`）→ appendOutcomeToFile
// （worker-outcome.jsonl 的【唯一】落盘点）；而任务记录上此前【从未】被写任何失败字段——`lastFailure`
// 不是 canonical schema 的键（`task-schema.ts` 无此字段），任务体里那两处命中是正文散文而非 frontmatter
// （硬规则 2：按位置判定，不按关键词）。
//
// 裁定（AC4）：复用【任务记录】作为通道——不新开一个 `.quay/` 运行态文件，那类通道**已经存在**、正是本
// 缺陷。投影成任务体上 driver 独占的 `## Blocker` 段（与 markNeedsHuman 的 `## Needs-Human` 同形；放
// 正文而非 frontmatter：frontmatter 无处安放自由文本，且 `lastFailure` 槽并不存在）。同一原因不重复重写
// （不 churn）；落地（completed）即清除，故已落地的任务读出来是空的（AC3 负控制靠这条）。

/** 任务记录上「卡住原因」段的标题。driver 独占；⛔ 不与 `## Needs-Human` 共用——后者语义是「已停派」，
 *  一个仍在被重派的任务挂 Needs-Human 标题就是「小标题谎报成因」（gap-park-reason-mislabels-... 的同族）。 */
export const BLOCKER_HEADING = "## Blocker";

/** 投影段里承载原因的行标签。⛔ 刻意【不】用 `阻碍原因：`——serve-needs-human.ts 的
 *  `extractNeedsHumanReason` 用 `/^[-*]\s*阻碍原因[：:]\s*(.+)$/m` 取**全篇第一个**匹配，同标签会让
 *  它在「先写了 Blocker 段」的任务上取到卡住原因、冒充 needs-human 的阻碍原因。 */
const BLOCKER_REASON_LABEL = "未落地原因";

/** 原因读不出时写进段里的哨兵文本。**不是一个原因**：读侧（`blockerRecordInBody`）据此回 null ⇒ 下游
 *  not-evaluated，⛔ 不让一个「读不懂」在停放重判里冒充一个可识别的停放理由。写读两侧共用这一个常量。 */
export const UNREADABLE_BLOCKER_REASON = "(原因读不出)";

/** 从任务体切掉 `## Blocker` 段（标题行到下一个 `## ` 标题止）。无该段 ⇒ 原样返回（逐字不变，
 *  ⛔ 不做全局空白重排——那会顺手改动无关内容）。仅处理行首精确 `## Blocker`，⛔ 不匹配前缀相同的
 *  其它标题（如 `## BlockerNotes`）。 */
export function stripBlockerSection(body: string): string {
  const lines = body.split("\n");
  const start = lines.findIndex((l) => l.trim() === BLOCKER_HEADING);
  if (start < 0) return body;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^## /.test(lines[i])) { end = i; break; }
  }
  const before = lines.slice(0, start);
  const after = lines.slice(end);
  // 只吃掉删除处两侧留下的空行，⛔ 不 collapse 全篇空白（硬规则 5b：只修被点名的那个实例不够，
  // 但也不能借机重排——逐字保留其余内容）。
  while (before.length > 0 && before[before.length - 1].trim() === "") before.pop();
  while (after.length > 0 && after[0].trim() === "") after.shift();
  const head = before.join("\n");
  const tail = after.join("\n");
  return [head, tail].filter((s) => s !== "").join("\n\n") + "\n";
}

/** 把 `## Blocker` 段写进任务体：先切旧的，再（section 非 null 时）追加到末尾。section=null ⇒ 只切不收
 *  （清除）。⛔ 永远只留一个 `## Blocker` 段（不会一轮一段地堆积——旧实现形态的病根）。 */
export function upsertBlockerSection(body: string, section: string | null): string {
  const base = stripBlockerSection(body).replace(/\s+$/, "");
  if (section == null) return `${base}\n`;
  return `${base}\n\n${section}\n`;
}

/** 段里已记录的原因（无段 / 无该行 ⇒ null）。用于「同一原因不重复重写」的去重。 */
export function blockerReasonInBody(body: string): string | null {
  const m = new RegExp(`^[-*]\\s*${BLOCKER_REASON_LABEL}[：:]\\s*(.+)$`, "m").exec(body);
  return m ? m[1].trim() : null;
}

/** 一条 `## Blocker` 记录在任务体里的位置：段标题行号 + 已记录的原因。段在而无原因行 ⇒ reason:null；
 *  无段 ⇒ null（与「有段没原因」区分，硬规则 3b）。
 *
 *  ⛔ 这个【读】函数住在【写】它的模块里，和 buildBlockerSection / stripBlockerSection 共用同一个
 *  BLOCKER_HEADING 与 BLOCKER_REASON_LABEL：行标签只在这里出现一次，消费者拿不到可以漂移的副本。
 *  这正是本函数存在的理由 —— `needs-human-parking-recheck.ts` 的 readParkingRecord 曾经自己只认
 *  `## Needs-Human` + `阻碍原因`，于是【本模块写的整个人群】每轮都落 not-evaluated，停放理由永不重判
 *  （tasks/gap-meta-readparkingrecord）。
 *
 *  取【最后一个】段（本模块的 upsertBlockerSection 永远只留一个且追加在末尾；出现多个时后来的才是当前
 *  记录）；围栏内的 `## Blocker` 是引用不是段（位置判定，硬规则 2）。 */
export function blockerRecordInBody(body: string): { index: number; reason: string | null } | null {
  const lines = String(body ?? "").split("\n");
  let inFence = false;
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*(?:```|~~~)/.test(lines[i])) { inFence = !inFence; continue; }
    if (!inFence && lines[i].trim() === BLOCKER_HEADING) start = i;
  }
  if (start < 0) return null;
  const reasonRe = new RegExp(`^[-*]\\s*${BLOCKER_REASON_LABEL}[：:]\\s*(.*)$`);
  let reason: string | null = null;
  let reasonIndex = start;
  let fence = false;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(?:```|~~~)/.test(line)) { fence = !fence; continue; }
    if (!fence && /^## /.test(line)) break;
    if (fence) continue;
    const m = reasonRe.exec(line);
    if (m) { reasonIndex = i; reason = m[1].trim(); }
  }
  // `(原因读不出)` 是 buildBlockerSection 写下的【读不懂】哨兵，不是一个原因：把它当成原因交出去，
  // 就是「读不懂伪装成读懂了」。⇒ 如实回 null（下游落 not-evaluated）。
  if (reason !== null && (reason === "" || reason === UNREADABLE_BLOCKER_REASON)) reason = null;
  return { index: reason !== null ? reasonIndex : start, reason };
}

/** 由一次 exited-not-landed 构造 `## Blocker` 段文本。reason=null（读不懂）⇒ 如实写「(原因读不出)」，
 *  ⛔ 不伪造一个原因（硬规则 3b：读不懂不得与「合格/无原因」同形）。 */
export function buildBlockerSection(
  reason: string | null,
  meta: { ts?: string | null; runId?: string | null; sessionId?: string | null } = {},
): string {
  const ts = meta.ts && meta.ts.trim() !== "" ? meta.ts : new Date().toISOString();
  const lines = [
    BLOCKER_HEADING,
    "",
    `**${ts} — worker 未落地（exited-not-landed）**`,
    "",
    `- ${BLOCKER_REASON_LABEL}：${reason && reason.trim() !== "" ? reason : UNREADABLE_BLOCKER_REASON}`,
  ];
  if (meta.runId) lines.push(`- run_id：${meta.runId}`);
  if (meta.sessionId) lines.push(`- session_id：${meta.sessionId}`);
  return lines.join("\n");
}

/** `projectBlockerToTaskRecord` 的返回值（**每个取值独立，⛔ 不折叠**，硬规则 3b）。
 *  `statusPreserved` 是本任务（gap-goal918-blockernote-replays-stale-status-unlands-landed-task）新加的
 *  **具名三态读数**，AC5 要求它落进每轮的载体里 —— 所以它随 outcome 记录一起写进
 *  `.quay/worker-outcome.jsonl`（`blocker_note`），⛔ 不是只活在 stdout 的 worker-done 事件里：
 *    true   写盘完成，且写入后的 `status:` 取自 merge target（注记没有改变 landed 状态）
 *    false  拒绝写入（读不到 merge target 的 status / 本地 status 行读不懂），具名原因在 `refusal`
 *    null   本轮根本没写盘（no-op / 原因逐字相同 / 非本函数管辖的 final_state）⇒ 未评估 */
export interface BlockerNoteResult {
  ok: boolean;
  changed: boolean;
  committed: boolean;
  queued: boolean;
  statusPreserved: boolean | null;
  /** 本次写入采用的 `status:` 来源：`merge-target` = 读到并采用 merge target 上的值；
   *  `local-absent-on-merge-target` = 该任务在 merge target 上还没有文件（从未落地过），用本地值；
   *  null = 未写盘。 */
  statusSource: "merge-target" | "local-absent-on-merge-target" | null;
  /** 本次解析出的 merge target（`develop` 或 `goal/<GOAL-NNN>`）——AC5 的读数要能指名它。 */
  mergeTarget: string;
  /** 读到的 merge-target status；未读到 / 未评估 ⇒ null（⛔ 不与某个具体状态同形）。 */
  mergeTargetStatus: string | null;
  /** 拒绝写盘的具名原因（ok=true ⇒ null）。 */
  refusal: string | null;
}

/** 投影「上一次卡住的原因」到任务记录（AC4 裁定的通道，AC2 的一条命令读的就是它）。
 *  exited-not-landed ⇒ 写/更新 `## Blocker`；completed ⇒ 清除（已落地不留噪声，AC3）；其它 final_state
 *  ⇒ no-op（本任务只裁 exited-not-landed——failed/killed/timed-out 的成因另有观测面）。
 *
 *  ⚠️ **本函数的最初缺陷（gap-goal918-blockernote-replays-stale-status-unlands-landed-task）**：它做的是
 *  **主检出工作树**上整文件 read-modify-write，把 `split.frontmatterRaw`（含 `status:`）原样写回并
 *  propagate 到 develop。主检出落后 develop 时，那份 `status:` 是上一轮的旧值 ⇒ 一条「记录未落地原因」
 *  的注记把本轮机械 fan-in 刚翻成 `done` 的任务在 develop 上打回 `ready`（窗口内 61/61 条注记提交写回
 *  `ready`、30 条 fan-in reset ⇒ 14 个 landed 任务被计成回归）。
 *  **修法**：写盘前的 `status:` 一律取 **merge target** 上的值（`readTaskStatusAtMergeTarget`），⛔ 不沿用
 *  本地旧值；读不到 ⇒ fail-closed 拒绝写盘并给出具名 `refusal`（⛔ 不静默沿用旧值、⛔ 不写回 null）。
 *  ⛔ 不新增第二个状态写入口/第二个注记载体——落点仍是本函数与它已用的 `commitTaskFile` /
 *  `syncDocDevelopBidirectional`。
 *
 *  返回见 {@link BlockerNoteResult}（ok / changed / committed / queued 各自独立）：
 *    ok=false       任务文件缺失 / 无 frontmatter / merge-target 状态读不到（读不懂，⛔ 不等于「没有卡住」）
 *    changed=false  本次没改（无段可写 / 原因与上次逐字相同 / 已落地且本无段）
 *    queued=true    写盘已完成、提交交给本轮的簿记合批队列（`opts.deferCommit`），
 *                   ⇒ committed 必为 false 但【不是提交失败】（gap-develop-bookkeeping-churn-
 *                   inflates-fan-in-base-advances：同一轮的派生注记合成一条 commit，减少 develop
 *                   前进次数；盘上仍是唯一真相，看板/派发读者读盘不受影响）
 *    committed=false 未提交（repo-less 单测临时目录 no-op，或 git 提交失败——与 markNeedsHuman 同形） */
export function projectBlockerToTaskRecord(
  root: string,
  taskId: string,
  finalState: string,
  reason: string | null,
  meta: { ts?: string | null; runId?: string | null; sessionId?: string | null } = {},
  opts: { deferCommit?: boolean; mergeTarget?: string } = {},
): BlockerNoteResult {
  const done = (
    r: Partial<Omit<BlockerNoteResult, "mergeTarget">> & { ok: boolean; changed: boolean; committed: boolean },
    ctx: { mergeTarget: string; mergeTargetStatus: string | null },
  ): BlockerNoteResult => ({
    ok: r.ok,
    changed: r.changed,
    committed: r.committed,
    queued: r.queued === true,
    statusPreserved: r.statusPreserved ?? null,
    statusSource: r.statusSource ?? null,
    mergeTarget: ctx.mergeTarget,
    mergeTargetStatus: ctx.mergeTargetStatus,
    refusal: r.refusal ?? null,
  });
  // merge target 在这里解析一次（与 fan-in / 派发同一个解析函数，⛔ 不写死 develop）。
  const mergeTarget =
    typeof opts.mergeTarget === "string" && opts.mergeTarget.trim() !== ""
      ? opts.mergeTarget.trim()
      : resolveTaskMergeTarget(taskId, root);
  const idle = { mergeTarget, mergeTargetStatus: null };
  if (finalState !== "exited-not-landed" && finalState !== "completed") {
    return done({ ok: false, changed: false, committed: false }, idle);
  }
  const rel = path.join("tasks", `${taskId}.md`);
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    return done({ ok: false, changed: false, committed: false }, idle);
  }
  const split = splitTaskFile(raw);
  if (!split) return done({ ok: false, changed: false, committed: false }, idle);

  if (finalState === "completed") {
    // 落地即清除。本无段 ⇒ 不写盘、不提交（成功路径零副作用——⛔ 不让每个正常落地都产生一条提交）。
    if (split.body.trim() === stripBlockerSection(split.body).trim()) {
      return done({ ok: true, changed: false, committed: false }, idle);
    }
  } else {
    // exited-not-landed：同一原因不重复重写（去重靠原因文本，⛔ 不靠时间戳——每轮新 ts 会让去重失效）。
    const rendered = reason && reason.trim() !== "" ? reason : UNREADABLE_BLOCKER_REASON;
    if (blockerReasonInBody(split.body) === rendered) {
      return done({ ok: true, changed: false, committed: false }, idle);
    }
  }

  // ── 到这里【确定要写盘】才去读 merge target 的 status（no-op 轮次零 git 调用）────────────────────
  const mtReading = readTaskStatusAtMergeTarget(root, rel, mergeTarget);
  if (!mtReading.evaluated) {
    const ctx = { mergeTarget, mergeTargetStatus: null };
    return done(
      { ok: false, changed: false, committed: false, statusPreserved: false, refusal: `merge-target-status-unreadable: ${mtReading.reason}` },
      ctx,
    );
  }
  if (mtReading.present && mtReading.status === null) {
    const ctx = { mergeTarget, mergeTargetStatus: null };
    return done(
      { ok: false, changed: false, committed: false, statusPreserved: false, refusal: `merge-target-status-unreadable: no-status-line(${mergeTarget}:${rel})` },
      ctx,
    );
  }
  let statusToWrite: string;
  let statusSource: "merge-target" | "local-absent-on-merge-target";
  if (mtReading.present) {
    statusToWrite = mtReading.status as string;
    statusSource = "merge-target";
  } else {
    // 该任务在 merge target 上还没有文件（从未落地过）⇒ 没有第二份可落后的副本，用本地值。
    const localStatus = statusFromFrontmatter(split.frontmatterRaw);
    const trimmed = typeof localStatus === "string" ? localStatus.trim() : "";
    if (trimmed === "") {
      const ctx = { mergeTarget, mergeTargetStatus: null };
      return done(
        { ok: false, changed: false, committed: false, statusPreserved: false, refusal: `local-status-unreadable: absent-on-merge-target(${mergeTarget})` },
        ctx,
      );
    }
    statusToWrite = trimmed;
    statusSource = "local-absent-on-merge-target";
  }
  const patchedFm = patchStatusField(split.frontmatterRaw, statusToWrite);
  if (!patchedFm.ok) {
    const ctx = { mergeTarget, mergeTargetStatus: mtReading.present ? (mtReading.status as string) : null };
    return done(
      { ok: false, changed: false, committed: false, statusPreserved: false, refusal: `local-frontmatter-${patchedFm.reason}` },
      ctx,
    );
  }
  const ctx = { mergeTarget, mergeTargetStatus: mtReading.present ? (mtReading.status as string) : null };
  const writeResult = (landed: { ok: boolean; changed: boolean; committed: boolean; queued?: boolean }) =>
    done({ ...landed, statusPreserved: true, statusSource }, ctx);

  /** 写盘已完成 ⇒ 提交（或入合批队列）。合批只在【本轮】内发生，flush 由轮末/机械 fan-in 前/
   *  驱动停机负责；⛔ 不跨轮累积（跨轮脏树会挡住 fan-in-ff-merge.sh）。 */
  const land = (message: string) => {
    if (opts.deferCommit === true && queueBookkeepingCommit(root, rel, message)) {
      return writeResult({ ok: true, changed: true, committed: false, queued: true });
    }
    const committed = commitTaskFile(root, rel, message);
    syncDocDevelopBidirectional(root);
    return writeResult({ ok: true, changed: true, committed, queued: false });
  };

  if (finalState === "completed") {
    const body = upsertBlockerSection(split.body, null);
    fs.writeFileSync(path.join(root, rel), `${split.open}${patchedFm.fm}${split.close}${body}`);
    return land(`tasks: ${taskId} 清除未落地原因（已落地）`);
  }
  const body = upsertBlockerSection(split.body, buildBlockerSection(reason, meta));
  fs.writeFileSync(path.join(root, rel), `${split.open}${patchedFm.fm}${split.close}${body}`);
  return land(`tasks: ${taskId} 记录未落地原因（worker exited-not-landed）`);
}

// liveness 检查（gap-resident-driver-stable-carrier-liveness Finding）已上收 driver-runtime.ts
// （Layer 0 · liveness）：defaultLivenessCheckArgv / runLivenessCheck / runLivenessCheckAsync /
// LivenessResult / LIVENESS_CHECK_TIMEOUT_MS / runAsync 全部经 import 消费（⛔ 不各写一遍存活判定）。
// 单一真相源从「bash promotion-driver-launch.sh liveness」改为「node driver-runtime.ts liveness」——
// supervisor 港进 TS 后 liveness 子命令随 kernel 一起（AC151）。

/** 本轮的 push 滞后检查读数（gap-fan-in-push-silently-fails-no-detection AC7 的**生产可观测载体**：
 *  生产 driver argv 无 `--json`，round 记录是它唯一每轮必写的载体——检测器的结论必须落在这里，否则
 *  「报出来了」只在测试里成立，硬规则 4 推论三的读生产载体半边缺席）。 */
export interface PushLagRoundRecord {
  verdict: string;
  ahead: number | null;
  behind: number | null;
  oldestAheadSha: string | null;
  lagMs: number | null;
  /** null = 阈值没解析出来（本步自己抛错的那一支）——⛔ 不与「阈值 = 0」共用取值。 */
  thresholdMs: number | null;
  thresholdSource: string;
  retry: string | null;
  laggingAtMeasure: boolean;
  eventFile: string | null;
}

/** 把一次 push 滞后判定投影成 round 载体的字段（⛔ 不整个 PushLagOutcome 塞进去：round 记录每轮写，
 *  reading 里的大对象会让载体无谓膨胀；投影保留全部【判定取值】字段，⛔ 不丢可区分性）。 */
export function projectPushLag(outcome: PushLagOutcome): PushLagRoundRecord {
  const r = outcome.reading;
  return {
    verdict: outcome.verdict,
    ahead: r.ahead, behind: r.behind,
    oldestAheadSha: r.oldestAheadSha,
    lagMs: r.lagMs,
    thresholdMs: r.thresholdMs,
    thresholdSource: r.thresholdSource,
    retry: outcome.retry,
    laggingAtMeasure: outcome.laggingAtMeasure,
    eventFile: outcome.eventFile,
  };
}

/** 常驻环每轮跑一次 push 滞后检查（gap-fan-in-push-silently-fails-no-detection AC7 的挂点实现）。
 *  **⛔ 本步抛错绝不冒泡**：远端不可达 / 凭据失效 / 瞬时 fs 异常都是「下一轮重试」而不是「整轮 error」。
 *  但也不返回 null——null 的语义是「本轮没跑该步」，与「跑了但炸了」混同就是硬规则 3b 的镜像半边
 *  （读不懂伪装成没这回事）。⇒ 返回一条 verdict=not-evaluated 的读数，来源串带上真因。 */
export function runPushLagPass(root: string, branch: string, remote: string, roundIntervalMs: number): PushLagRoundRecord {
  try {
    const th = resolvePushLagThresholdMs({ root, roundIntervalMs });
    return projectPushLag(runPushLagCheck({ root, branch, remote, thresholdMs: th.ms, thresholdSource: th.source }));
  } catch (e) {
    return {
      verdict: "not-evaluated",
      ahead: null, behind: null, oldestAheadSha: null, lagMs: null,
      thresholdMs: null,
      thresholdSource: `error:${(e as Error)?.message ?? "unknown"}`,
      retry: null, laggingAtMeasure: false, eventFile: null,
    };
  }
}

/**
 * worker round 的 `action` 判定（gap-worker-round-action-field-conflates-dispatch-and-wait）：四态语义，
 * ⛔ 不再用「`reason != null ? "stop" : inFlight > 0 ? "dispatch" : "idle"`」——那会把【终态 halt】与
 * 【瞬时等待】压成同一个 `stop`，又把【cap 已满的空转轮】（inFlight>0 但本轮未 spawn）误标成 `dispatch`。
 *   - stop     — 终态停泊（mcp-halt，terminal=true）；只这一种写 stop。
 *   - wait     — 瞬时等待（resource-gate-wait / pool-empty / filtered-empty / backoff / selector-infra-
 *                failure，terminal=false）；下一轮重读闸/池，⛔ 不退出。
 *   - dispatch — 本轮【实际】spawn 了 ≥1 个 worker（spawned>0），且 ready-pool 步确实跑过（pool!==null，
 *                pool===null ⇒ 本轮物理上不可能派发）。
 *   - idle     — 以上皆非：cap 已满的空转轮（在飞占满 cap、循环体未进入）、kind 停机且无在飞等无动作轮。
 * `terminal` 由 stopCondition() 的 `sc.terminal` 原样透传（halt=true / 其余=false），⛔ 在写盘这步不再丢弃。
 */
export function computeWorkerRoundAction(opts: {
  reason: string | null;
  terminal: boolean;
  spawned: number;
  pool: number | null;
}): "wait" | "stop" | "dispatch" | "idle" {
  if (opts.reason !== null) return opts.terminal ? "stop" : "wait";
  if (opts.spawned > 0 && opts.pool !== null) return "dispatch";
  return "idle";
}

// ── 在飞任务的【归宿】读数（gap-meta-computeworkerroundaction）──────────────────────────────────
//
// 缺陷：派发判定先读 driver 自己的在飞集（`running` / `cold_start_inflight` / worktree 枚举）再从池里
// 挑，而 `in_flight` 是在 `ready-pool-check` **之前**就减掉的（`readyPoolCheck(..., exclusion.inFlight, …)`）
// ⇒ 一条 store 里 `ready`、无阻塞依赖的任务，只要被在飞集占住，就**永远不会被重新选中**，且 round 载体
// 里没有任何字段说明「为什么它这一轮没被派」——「被占着不派」与「池里没活」在载体上**同形**（硬规则 3b
// / C29：枚举了，未处置）。`filter_trace`（AC-362）盖不到它：那条任务在 filter 步**之前**就被减掉了，
// 根本不会成为一个候选。
//
// 修法 = 把「在飞集会占住什么」写成一条**逐任务的处置读数**，进同一个 round 载体（⛔ 不新建并行机制）。
// 三态互不同形，⛔ 不让「读不出」与任一「判出来了」共用输出：
//   - "held-in-flight-dispatchable"     — store status=ready ∧ 无阻塞依赖 ⇒ 若没被占住，它**本来会被派**。
//                                          这条记录把「占着不派」变成可读事实（正是 finding 要的那条）。
//   - "held-in-flight-not-dispatchable" — store status≠ready，或仍有阻塞依赖 ⇒ 即使释放也不可派，
//                                          不存在「被静静地占住」这件事。
//   - "not-evaluated"                   — status / depends_on 读不出 ⇒ 没查成（硬规则 3b），⛔ 不冒充上两者。
export type InFlightDisposition =
  | "held-in-flight-dispatchable"
  | "held-in-flight-not-dispatchable"
  | "not-evaluated";

/** 一条在飞任务的归宿读数。`reason` 非空且自解释（载体消费者无需回放整轮即可判读）。 */
export interface InFlightTaskDisposition {
  task: string;
  disposition: InFlightDisposition;
  reason: string;
}

/** 判「释放后是否可派」所需的存储层事实（注入，纯函数不做 I/O）。
 *  `status` 是 frontmatter 原值；`blockingDeps` 是 `judgeDeps` 那套判官给出的**活阻塞集**
 *  （done / superseded 都不算阻塞）。读不出 ⇒ 注入方返回 `null`，⛔ 不用 `{status:null, blockingDeps:[]}`
 *  冒充「读了、没事」。 */
export interface InFlightStoreFacts {
  status: string;
  blockingDeps: string[];
}

/** 在飞集 → 逐任务归宿。纯函数：判定口径可被单测直接钉住，⛔ 不在循环体里重写一份。
 *  同一 task 重复出现（`in_flight_tasks` 会把 `running` 与 `coldInflight` 各列一次）⇒ 只记一条：
 *  归宿是「这个任务此刻被占住的性质」，不是「被占住几次」。 */
export function computeInFlightTaskDispositions(
  taskIds: string[],
  factsOf: (taskId: string) => InFlightStoreFacts | null,
): InFlightTaskDisposition[] {
  const out: InFlightTaskDisposition[] = [];
  const seen = new Set<string>();
  for (const task of taskIds) {
    if (seen.has(task)) continue;
    seen.add(task);
    let facts: InFlightStoreFacts | null;
    try {
      facts = factsOf(task);
    } catch {
      facts = null; // 读抛错也是「没查成」（⛔ 不许落到 dispatchable 分支）
    }
    if (facts === null) {
      out.push({
        task,
        disposition: "not-evaluated",
        reason:
          "could not read this task's status/depends_on from the store — whether the in-flight hold hides dispatchable work is unverified",
      });
      continue;
    }
    if (facts.status === TASK_STATUS.READY && facts.blockingDeps.length === 0) {
      out.push({
        task,
        disposition: "held-in-flight-dispatchable",
        reason:
          "store status=ready with no blocking depends_on — it is subtracted from the ready pool by the in-flight set, so it is never re-selected while the hold lasts (held, not idle)",
      });
      continue;
    }
    const why =
      facts.status === TASK_STATUS.READY
        ? `store status=ready but ${facts.blockingDeps.length} blocking depends_on (${facts.blockingDeps.join(", ")}), so it is not dispatchable even if the hold is released`
        : `store status=${facts.status} — not dispatchable even if the hold is released`;
    out.push({ task, disposition: "held-in-flight-not-dispatchable", reason: why });
  }
  return out;
}

/** `computeInFlightTaskDispositions` 的生产注入：读 `<root>/tasks/<id>.md` 的 status 与 depends_on。
 *  status 走 `readTaskStatus`（develop ref 的规范读法，⛔ 不读陈旧主检出快照）；依赖活性走 `judgeDeps`
 *  （与派发谓词 `depsSatisfied` **同一个**判官，⛔ 不另写一份 `=== "done"`）。
 *  任一读不出 ⇒ `null`（未评估）。⚠️ 任务体读不出时 ⛔ 不得默认「无依赖」——那会把一条读不懂的任务
 *  报成 dispatchable，正是本条要消灭的那种静默。 */
export function readInFlightStoreFacts(root: string, taskId: string): InFlightStoreFacts | null {
  const status = readTaskStatus(root, taskId);
  if (status === null) return null;
  let frontmatterRaw: string;
  try {
    frontmatterRaw = parseTask(fs.readFileSync(path.join(root, "tasks", `${taskId}.md`), "utf8")).frontmatterRaw;
  } catch {
    return null;
  }
  const readiness = judgeDeps(readDependsOn(frontmatterRaw), (depId) => readTaskStatus(root, depId));
  return { status, blockingDeps: readiness.blockingDeps };
}

/**
 * 一条 worker round 记录（AC138-3 无条件心跳）：⛔ 与 outcome 分工——outcome 只在任务真完成（或
 * 终态）时写，池空时 outcome 停更会被 supervisor status 的 last_record_ts（读全载体 max）误读为
 * 「死亡」；round 每轮循环无条件写一条（含池空/判停轮），作 liveness 直接量。ts 是首字段
 * （supervisor _carrier_stats 的 `"ts"` grep 依赖）。
 */
export interface DispatchWakeRoundRecord {
  mode: "event";
  /** observer 三态读数：watching / unavailable（+ reason）。⛔ 「没在看」不得与「看了没事件」同形。 */
  observer: DispatchWakeObserverReading | null;
  ingested_total: number;
  duplicates_total: number;
  classes_total: Record<DispatchWakeClass, number>;
  wake_count_total: number;
  fallback_count_total: number;
  replayed_events: number;
  /** 本轮「事件 ts → 派发成功」的时延（ms，逐事件；AC2 的 P50/P95 读它）。 */
  latencies_ms: number[];
  last_drain: { events: number; tasks: string[]; cursor: number } | null;
  cursor_consumed: number;
}

export function computeWorkerRoundRecord(opts: {
  round: number;
  runId: string;
  pid: number;
  at: string;
  action: "start" | "dispatch" | "idle" | "stop" | "wait" | "error";
  inFlight: number;
  pool: number | null;
  stopReason: string | null;
  /** stopCondition() 的 `terminal` 原样透传（halt=true / 瞬时等待与其它非停轮=false）。缺省 false。 */
  terminal?: boolean;
  /** 驻留环错误边界（gap-worker-driver-resident-loop-intermittent-hang）：本轮循环体抛错时的原始
   *  message（⛔ 无错 ⇒ null）。 */
  error?: string | null;
  /** 抛错时循环体所在的步骤（step-trace：cold-start-inflight / liveness / reap / reconcile /
   *  dispatch-loop / ready-pool / apply-filters / selector / spawn-worker / write-round / sleep /
   *  wait-in-flight）。AC1 定位：error_step 指到具体步骤。 */
  errorStep?: string | null;
  liveness?: LivenessResult | null;
  /** 本轮现观测到的冷启动在飞 task id（排序后）。空数组 = 观测过且无（⛔ 与「没观测」可区分）。 */
  coldStartInflight: string[];
  /** 本轮在飞的 task id（实现中 + 机械 fan-in + 冷启动在飞，= inFlightTasks() 的返回值）。空数组 =
   *  观测过且无（⛔ 与「没观测」可区分）。gap-live-mechanical-fan-in-inflight-invisible：机械 fan-in
   *  窗口 worker 已 exit、无 outcome、无 workflow-events，round 的 task id 是 Live 页唯一可见载体。 */
  inFlightTasks?: string[];
  /** 每任务派发时刻（task id → ISO 起始时间戳，= inFlightTaskStarts() 的返回值）。gap-live-fan-in-
   *  window-elapsed-zero：round 载体此前只带 task id 不带起点，readLive 只能回退 nowMs ⇒ fan-in 窗口
   *  elapsed 恒 0。冷启动在飞 task 无内存起点（从 worktree 枚举，非本驱动派发）⇒ 不入此图，readLive
   *  对缺起点 task 仍回退 nowMs（诚实「刚起步」，⛔ 不伪造长时长）。 */
  inFlightTaskStarts?: Record<string, string>;
  /** 在飞集里**每一个**任务的归宿读数（gap-meta-computeworkerroundaction）：`{task, disposition, reason}`。
   *  三态（硬规则 3b，见 computeInFlightTaskDispositions）：
   *    []    — 跑过该步、本轮在飞集为空（⛔ 与「没跑」可区分）；
   *    非空   — 逐任务处置（`held-in-flight-dispatchable` 正是「占着不派」那条可读事实）；
   *    null/缺省 — 本轮**没跑**该步（在 cold-start 观测之前就抛错的 error 轮）。
   *  ⛔ null ≠ []——把「被占住」与「池里没活」压成同一个形态正是本字段存在的理由。 */
  inFlightTaskDispositions?: InFlightTaskDisposition[] | null;
  /** 本轮 markNeedsHuman 翻转的结果（含 committed——gap-mark-needs-human-commit-after-write：翻转写盘
   *  即提交，committed=false 表示 repo-less no-op / 提交失败，可观测非静默）。缺省 = 本轮无翻转。 */
  needsHuman?: Array<{ id: string; ok: boolean; committed: boolean; reason: string }>;
  /** 本轮内存 needsHuman 与磁盘 status 对账清除的 task id（gap-retrystate-needshuman-no-reconcile-
   *  with-disk-ready：人把 needs-human 翻回 ready 后，内存集合据此清除、下一轮重新可派）。非空 =
   *  有对账发生（可观测非静默）；缺省/空 = 本轮无对账（⛔ 与「没观测」可区分——恒有该字段）。 */
  reconciledNeedsHuman?: string[];
  /** 本轮重试上限豁免判定的结果（gap-retry-cap-flip-conflates-own-defect-with-unrelated-flaky）。
   *  verdict ∈ unrelated-flaky-exempt / own-defect-counted / insufficient-data-fallback /
   *  static-phase-attributed——各态在记录里可区分（AC5，硬规则 3b：判不出 ≠ 判为无关 ≠ 静态相位已归因）。
   *  staticPhase* 三键（gap-suite-red-attribution-blind-to-static-phase AC5 的生产读数面）：静态相位红
   *  时记下点名的 checker 与文件，⛔ 只记 retry_exemptions 的既有键无法区分「读到了什么」。缺省/空 =
   *  本轮无豁免判定。 */
  retryExemptions?: Array<{
    task: string;
    verdict: string;
    reason: string;
    failingTestFiles: string[];
    recurredTasks: string[];
    staticPhaseRed?: boolean;
    staticPhaseCheckers?: string[];
    staticPhaseNamedFiles?: string[];
  }>;
  /** 本轮「suite 红但归因不出失败测试文件」的【后续动作】判定（gap-fan-in-suite-red-with-no-
   *  attributable-test-still-redispatches-worker）：{ task, kind, verdict, reason, suiteLogHash }。
   *  kind ∈ count-and-retry / stop-terminal——两取值可区分（AC3，硬规则 3b：读不懂的 verdict 不得与
   *  「已归因」共用同一动作）。缺省/空 = 本轮无该判定。 */
  exitedNotLandedStops?: Array<{ task: string; kind: string; verdict: string; reason: string; suiteLogHash: string | null }>;
  /** 本轮 superseded worktree 回收结果（gap-superseded-task-residual-worktree-never-reclaimed AC7）：
   *  { candidateCount, reclaimed, skipped, perTask }。候选数为 0 时 candidateCount=0（⛔ 不省略——「跑过
   *  且无候选」与「压根没跑」在载体上可区分，硬规则 4 推论三的读生产载体半边）。缺省 null = 没跑该步
   *  （⛔ 与 candidateCount=0 区分）。 */
  supersededReclaim?: ReclaimSupersededResult | null;
  /** 本轮 release 分支 janitor 的结果（gap-ac271-finish-step-needs-self-acting-carrier）。缺省 null =
   *  本轮**没跑**该步（⛔ 与「跑了、枚举为空」区分：后者 evaluated:true + branchCount:0，硬规则 4
   *  推论三的读生产载体半边——AC6 的生产读数正是读它）。 */
  releaseBranchJanitor?: JanitorResult | null;
  /** 本轮 push 滞后检查的读数（gap-fan-in-push-silently-fails-no-detection AC7）。缺省 null = 本轮
   *  **没跑**该步（⛔ 与「跑了且 in-sync」可区分——同 supersededReclaim 的约定，硬规则 4 推论三）。 */
  pushLag?: PushLagRoundRecord | null;
  /** SPEC-goal-branch §4.3：本轮在飞任务各自解析出的落地目标（task id → "develop" / "goal/<id>"），
   *  使「这个任务落到了哪条线」事后可查（直接回答裁定②的「无法区分」）。空 = 本轮无在飞任务。 */
  mergeTargets?: Record<string, string>;
  /** SPEC-goal-branch §4.9（裁定⑧⑰）：本轮检出的「无 goal_ac 且 Touches 与 branch-mode goal 在飞任务
   *  重叠」读数（只报告不阻塞）。空数组 = 跑过且无重叠（⛔ 与「没跑」可区分——后者为 null）。 */
  goalBranchUntaggedOverlaps?: GoalBranchUntaggedOverlap[] | null;
  /** GOAL-037（AC-362）：本轮 apply-filters 步的【逐候选 × 逐谓词】归因条目。三态可分（硬规则 3b，
   *  同族先例见上面 supersededReclaim 的「跑过且无 / 没跑」约定）：
   *    []    — 跑过该步、无候选被滤（含 pool-empty 轮：`shuffled.length === 0`）；
   *    非空   — 跑过该步、逐条归因（一个候选可命中多个谓词 ⇒ 多条）；
   *    null  — 本轮**没跑**该步（cap 已满 / stopCondition 提前 break / 在 apply-filters 之前抛错的
   *            error 轮）。⛔ null ≠ []——一个 `filtered-empty` 字面量压掉的五种成因据此可分。
   *  缺省 null = 没跑该步。 */
  filterTrace?: FilterTraceEntry[] | null;
  /** 本轮因 kind 停机【脱钩】交给下一个循环的在飞 task（gap-worker-kind-stop-waits-for-all-in-flight-
   *  workers-instead-of-detaching-for-adoption）。非空 = 本循环退环时把它们的 adopt / 退出后 fan-in
   *  交给了下一个循环 ⇒ 「停机时留下在飞并退环」在盘上可读（生产 driver argv 无 --json，round 记录
   *  是这件事唯一的可观测载体）。空 = 本轮没有脱钩发生。 */
  detachedWorkers?: string[];
  /** 同上，但【不可脱钩】（收尾流水线已在跑）：停机轮要等它们收尾才能退环。空 = 无。 */
  undetachableWorkers?: string[];
  /** GOAL-037（AC-367）：本轮轮末自动收紧判定的读数。三态可分（硬规则 3b，同族先例见上面
   *  supersededReclaim 的「跑过且无 / 没跑」约定）：
   *    对象 — 跑过该步，带 verdict（`not-evaluated` | `within-budget` | `halt`）/ reason /
   *           分步读数 / **实际用的阈值** / `applied`（是否真的把 `relax_halted` 翻过去）；
   *    null — 本轮**没跑**该步（`loop.touches_relax` 未声明 / `mode: off` / 读不懂 ⇒ 没有放宽预算
   *           可收紧；或本步之前就抛错的 error 轮）。⛔ null ≠ 「跑过且未超阈值」。
   *  缺省 null = 没跑该步。 */
  autoTighten?: AutoTightenRoundRecord | null;
  /** dispatch wake 读数（gap-event-dispatch-wakeup-fallback）。三态（硬规则 3b）：
   *   对象   — event 模式：本轮的 wake/fallback/时延/cursor 读数；
   *    null  — 本轮**没跑**事件面（`dispatchWakeMode === "polling"`，生产默认）。
   *   ⛔ 不用「全 0」伪装成「跑了但没事件」。 */
  dispatchWake?: DispatchWakeRoundRecord | null;
}) {
  return {
    ts: opts.at,
    round: opts.round,
    run_id: opts.runId,
    pid: opts.pid,
    action: opts.action,
    in_flight: opts.inFlight,
    pool: opts.pool,
    stop_reason: opts.stopReason,
    terminal: opts.terminal ?? false,
    error: opts.error ?? null,
    error_step: opts.errorStep ?? null,
    liveness: opts.liveness ?? null,
    cold_start_inflight: opts.coldStartInflight,
    in_flight_tasks: opts.inFlightTasks ?? [],
    in_flight_task_starts: opts.inFlightTaskStarts ?? {},
    // gap-meta-computeworkerroundaction：在飞集里每个任务的**归宿**（对象 = 跑过该步；null = 没跑该步）。
    // ⛔ 与 in_flight_tasks 并列而不是合并：后者是 id 清单（含重复），前者是「它为什么这一轮没被派」。
    in_flight_task_dispositions: opts.inFlightTaskDispositions ?? null,
    needs_human: (opts.needsHuman ?? []).map((n) => n.id),
    needs_human_committed: (opts.needsHuman ?? []).map((n) => ({ id: n.id, committed: n.committed })),
    reconciled_needs_human: opts.reconciledNeedsHuman ?? [],
    retry_exemptions: opts.retryExemptions ?? [],
    exited_not_landed_stops: opts.exitedNotLandedStops ?? [],
    superseded_reclaim: opts.supersededReclaim ?? null,
    // gap-ac271-finish-step-needs-self-acting-carrier：本轮 release 分支 janitor 读数（枚举为空也记，
    // ⛔ 不省略——「跑过且无分支可处理」与「没跑该步」在载体上可区分；后者为 null）。
    release_branch_janitor: opts.releaseBranchJanitor ?? null,
    // gap-fan-in-push-silently-fails-no-detection AC7：本轮 push 滞后检查读数（in-sync 也记，
    // ⛔ 不省略——「跑过且无滞后」与「没跑该步」在载体上可区分；后者为 null）。
    push_lag: opts.pushLag ?? null,
    // SPEC-goal-branch §4.3：本轮在飞任务解析出的落地目标（事后可查「落到哪条线」）。
    merge_targets: opts.mergeTargets ?? {},
    // SPEC-goal-branch §4.9：未标注重叠读数（空数组 = 跑过且无；null = 没跑该步）。
    goal_branch_untagged_overlaps: opts.goalBranchUntaggedOverlaps ?? null,
    // GOAL-037（AC-362）：本轮 filtered-empty 的归因读数（空数组 = 跑过且无候选被滤；null = 没跑该步
    // ——同 goal_branch_untagged_overlaps 的约定，硬规则 3b）。
    filter_trace: opts.filterTrace ?? null,
    // gap-worker-kind-stop-…：kind 停机轮的在飞归宿（脱钩 / 不可脱钩）。恒有该字段（空数组 = 本轮无）。
    detached_workers: opts.detachedWorkers ?? [],
    undetachable_workers: opts.undetachableWorkers ?? [],
    // GOAL-037（AC-367）：本轮自动收紧读数（对象 = 跑过带读数；null = 没跑该步——⛔ 与「跑过且未
    // 超阈值」可区分，同 superseded_reclaim 的约定）。
    auto_tighten: opts.autoTighten ?? null,
    // dispatch wake（gap-event-dispatch-wakeup-fallback）：event 模式 = 对象；polling（生产默认）= null。
    dispatch_wake: opts.dispatchWake ?? null,
  };
}

// ── round 落盘：append 的【单一实现】不再是本文件的私有副本 ──────────────────────────────────────
// gap-routine-semantic-dedup-scan-append-heartbeat-vs-round（routine `semantic-dedup-scan`，finding
// `append-heartbeat-vs-round`，runId `semantic-dedup-scan-1792168649663`）：本文件原先自己实现了一份与
// driver-runtime.ts 的 `appendHeartbeatLine` **逐字节相同**的函数体（mkdir -p + appendFileSync 一行一 JSON
// + return file）。driver-runtime.ts 的那一份**就是**「一条 append 的单一实现，两 driver 共用」的落点
// （outer-driver / suite-driver 已 import 它），而本文件也早已从同一模块 import 别的东西 ⇒ 两份体不是
// 「量体裁衣」，是漂移面：任一侧改了 mkdir 语义或换行约定，另一侧静默不变，且没有任何检查在盯这个同一性
// （发现它的一直是 semantic-dedup-scan 例程自己——同一簇自 2026-09-18 起已重复立案 ≥10 轮）。
// ⇒ 函数体删除、改走 import；`appendRoundToFile` 这个名字作为**导出别名**保留，让既有消费者继续解析
//   （`plugin/test/touches-relax-filter-trace.test.mjs` 的 import、`orchestration/worker-driver-log-carriers.md`
//   对 `.quay/worker-round.jsonl` 写手的点名）。⚠️ 它绑的是**同一个函数对象**，⛔ 不是第二份实现——
//   这条同一性由 `plugin/test/worker-driver.test.mjs` 的 SSOT 棘轮断言（声明点计数 + `===` + 负控制）。
export { appendHeartbeatLine as appendRoundToFile };

/** worker 命令覆盖的两个旋钮（AC140-3 覆盖语义统一）：prefix = 前缀（prompt 追加）；exact = 整体替换（测试专用）。 */
export interface WorkerCmdOptions {
  prefix: string | null;
  exact: string | null;
}

/** fan-in 归属说明（gap-fan-in-driver-mechanical-orchestration）：worker 只实现、实现后退出，
 *  driver 接手 worktree 机械跑 fan-in（锁/merge/delta/typecheck/scoped门/suite/ff）——worker 不再自己
 *  跑 suite、也不再以 scriptPath 调 fan-in-execute workflow（那套「子代理串行跑机械步骤」被 driver 取代，
 *  只作机械失败的语义兜底）。创建 prompt 与续做 prompt 共用（步骤序号由调用方填）。
 *
 *  gap-prompt-string-assert-seven-rules-disposition（`driverFanInNote-2` = remove）：原来的括号步骤清单
 *  `(merge develop → delta 判定 → typecheck → scoped门 → suite → ff)` 已删除。理由：它**不是一条可独立
 *  违反的规则**，而是本函数的另一句（driver 接管并机械跑 fan-in）的机制细节复述——worker 无论读没读到
 *  这一步清单，行为都不变；而它是**机制正本（`runMechanicalFanIn` 的 step 序列）的一份手抄副本**，
 *  fan-in 增删步时它静默漂移，没有任何判据在盯这个同一性。判据面在 fan-in 自己的 step trace 上
 *  （`fan-in-driver-mechanical-orchestration.test.mjs` 跑真 repo 读真 trace），不在提示词里。 */
function driverFanInNote(): string {
  return [
    `exit — the worker-driver takes over your worktree and mechanically runs fan-in.`,
    `You do NOT run the suite and do NOT call the fan-in workflow yourself.`,
  ].join(" ");
}

/** AC 勾选指令（gap-worker-prompt-ac-check-via-abi-not-hand-edit）：worker 实现后逐条验证 AC、然后
 *  经 Provider ABI（`task_check` + `task_write`）记录勾选状态——⛔ 不再让 worker 手工编辑任务体的
 *  `- [ ]`/`- [x]` 复选框字符（那是「ABI 可达写却手搓」的最高频实例；依赖的 commit-after-write 已由
 *  gap-abi-missing-commit-delete-dependson-primitives 落地 ⇒ `task_write` 自己分支感知提交
 *  tasks/<id>.md）。fan-in 的 ac-precheck（suite 前 fail-fast，读 `checked===total`）会因未全勾拒翻、
 *  烧掉整条 fan-in。创建 prompt 与续做 prompt 共用。 */
function acCheckNote(): string {
  return [
    `verify each Acceptance Criterion one-by-one; record the AC state through the Provider ABI — do NOT`,
    `hand-edit the \`- [ ]\`/\`- [x]\` checkboxes: \`task_check\` to confirm, then \`task_write\` the updated`,
    `\`## Acceptance Criteria\` section (satisfied as \`- [x]\`); \`task_write\` commits \`tasks/<id>.md\``,
    `branch-aware, so the tick reaches fan-in's ac-precheck (an unchecked AC fails it and burns the run).`,
  ].join(" ");
}

/** Bash 写入护栏（gap-worker-prompt-guards-file-tools-not-bash）：CRITICAL 段原先只点名 file tools
 *  （Read/Edit/Write 的 file_path），对 Bash 只字未提 ⇒ 一个在 Bash 命令/脚本里硬编码主检出根
 *  `${root}` 作为写入目标的 worker，**逐字符合旧护栏**（2026-09-30 实证：worker 设对了 `WT=<worktree>`，
 *  却在 `cat > "$WT/tmp/x.mjs"` 的脚本体内硬编码 `const T = "${root}/packages/quay/test"` +
 *  `fs.writeFileSync`，把 17 个文件写进共享检出）。护栏必须保护**实际会写文件的通道**，不只是它点名的那条；
 *  Bash 与 file tools 同样不感知 shell `cd` ⇒ 写入目标必须显式写成 worktree 绝对路径。
 *  创建 prompt 与续做 prompt 共用（单一真相源，硬规则 5b：兄弟实例同文件；worktree 引用由调用方填）。 */
function bashWriteTargetGuardNote(root: string, worktreeClause: string): string {
  return [
    `⛔ THIS GUARD ALSO COVERS BASH: any Bash command, shell script, or inline \`node -e\`/\`python -c\``,
    `that writes a file must target ${worktreeClause} — never hardcode the main-checkout root \`${root}\` as a`,
    `write target (writing under \`${root}\` lands the files in the develop shared checkout, exactly like a`,
    `main-checkout file_path does).`,
  ].join(" ");
}

/** worker 退出前 pre-merge + scoped test 步骤（gap-worker-premerge-scoped-gate-cache 阶段 a）：worker
 *  （agent，非纯脚本）实现+提交+勾 AC 之后、driverFanInNote 退出之前，先自己 merge develop 到 worktree、
 *  跑与 fan-in 完全相同的 scoped 门命令；冲突/红则用 agent 判断力修到绿；绿后机械写 scoped-gate 缓存
 *  （供 driver 锁内 merge 到同一 develop tip 时跳过冗余 scoped-gate）；再提交退出。之所以放在 agent 回合
 *  而非纯机械脚本：收益不只是「更早发现问题」，而是「很大一部分冲突在此被直接解决掉，根本不再进入
 *  fan-in 失败路径」。创建 prompt 与续做 prompt 共用（worktree 路径由调用方填）。 */
function preMergeNote(task: string, root: string, worktree: string): string {
  const scoped = resolveScopedGateCommand(task, root, worktree);
  const lines = [
    `before exiting, do the pre-merge + scoped-gate step in your worktree:`,
    `(i) merge develop (\`git -C ${worktree} merge --no-edit develop\`) — resolve conflicts with Edit, do NOT skip;`,
    deadSetStep(worktree),
  ];
  if (scoped.kind === "run") {
    lines.push(
      `(iii) run the SAME scoped gate the driver's fan-in runs: \`${scoped.argv.join(" ")}\`;`,
      `(iv) if red, fix and rerun until green;`,
      `(v) then record the scoped-gate cache: \`${scopedGateCacheWriteSignature(task, root, worktree)}\`;`,
      `(vi) commit and exit.`,
    );
  } else if (scoped.kind === "skip") {
    lines.push(
      `(iii) no scoped gate is declared (${scoped.reason}: the driver's fan-in goes straight to the full suite);`,
      `(iv) commit and exit.`,
    );
  } else {
    // 声明了但读不懂 ⇒ 本项目不会跑 scoped 门（fan-in 会 fail-closed）；prompt 里如实说明，⛔ 不假装跳过。
    lines.push(
      `(iii) NOTE: the scoped gate cannot run — ${scoped.reason}`,
      `(iv) fix loop.scoped_command in .quay/config.yml (or remove it) and re-run; the driver's fan-in fails closed on an unreadable declaration.`,
      `(v) commit and exit.`,
    );
  }
  return lines.join(" ");
}

/** preMergeNote 的 (ii) 步：退出前的死集裸文件名自检
 *  （gap-worker-premerge-dead-set-check）。事故形态（2026-12-13 `a219ccf90`）：worker 在测试里以字符串
 *  字面量 pin 了 `plugin/scripts` 的裸文件名，而该脚本在 `docs/analysis/dead-set-recomputed.json` 的死集
 *  里 ⇒ `registry-bare-filename-scan --check` 只在 worker 退出后的全量 suite 报红，任务记
 *  `exited-not-landed`，一整次新会话被花在删那一个字面量上（重派 `04c104e06` 才修）。
 *  argv 与 fan-in 的 `gateArgv` 【同源】：`kernelSiblingArgv(name)`（源检出 ⇒ raw `.ts` +
 *  `--experimental-strip-types`；shipped dist ⇒ `dist/<name>.js`；⛔ 不锚在 `root/plugin/scripts`，第三方
 *  项目没有 `plugin/`，ENOENT 会被读成「跑过了、没数据」，硬规则 3b）。
 *  三态如实：exit 0 = 通过；exit 1 = 死集脚本被裸文件名 pin（stderr 点名，在本会话内修）；exit 3 = 载体
 *  缺失/解析不出 ⇒ **未评估**，⛔ 不得当通过。解析不出 sibling ⇒ 如实说，⛔ 不假装跳过。 */
function deadSetStep(worktree: string): string {
  const argv = kernelSiblingArgv("registry-bare-filename-scan.ts");
  if (argv === null) {
    return `(ii) the dead-set bare-filename check cannot be resolved from this kernel installation (no registry-bare-filename-scan.ts sibling nor its bundled dist) — report it as not-evaluated, ⛔ do not claim it passed;`;
  }
  return `(ii) run \`${argv.join(" ")} --check --root ${worktree}\` — exit 1 ⇒ a dead-set script is bare-pinned: fix it here; exit 3 ⇒ not-evaluated (⛔ a pass);`;
}

/** worker 退出前的 anti-drift Touches 自检（gap-worker-prompt-omits-anti-drift-pre-exit-check-costs-a-
 *  session-per-touches-miss）。fan-in 把 `anti-drift-touches-check.ts` 当【HARD pre-merge 门】跑
 *  （worker-fan-in.ts 的 gateArgv → antiDrift 步）：凡任务分支改了 `## Touches` 之外的文件即拒落地。
 *  worker 此前对它一无所知 —— 越界的写入只在会话【结束之后】才被发现，任务记 `exited-not-landed`，
 *  一条全新的 LLM 会话被花在「把文件加进 `## Touches`」这种一行修复上（跨 6 项目实测 162 次）。
 *  本 note 把该门的【逐字 argv】放进 prompt，让 worker 在自己退出前跑一次、在同一会话内修掉。
 *
 *  argv 与 fan-in 的 `gateArgv` 【同源】：`kernelSiblingArgv(name)`（源检出 ⇒ raw `.ts` +
 *  `--experimental-strip-types`；shipped dist ⇒ `dist/<name>.js`）。⛔ 不锚在 `root/plugin/scripts`
 *  ——第三方项目没有 `plugin/`，硬编码主检出路径会指向不存在的文件，而 spawn 不存在的文件只得到
 *  ENOENT，被读成「跑过了、没数据」（硬规则 3b；同 resolveKernelSibling 的既有论证）。
 *  解析不出 sibling ⇒ **如实说明**（「跑不了」不得与「跑了且通过」同形，硬规则 3b），⛔ 不假装跳过。
 *
 *  `--merge-target` 用 `resolveTaskMergeTarget`（与 fan-in 的 mergeTarget 单一来源），使 goal 分支
 *  任务的自检与 fan-in 判同一组文件。创建 prompt 与续做 prompt 共用（worktree 路径由调用方填）。 */
function antiDriftPreExitNote(task: string, root: string, worktree: string): string {
  const mergeTarget = resolveTaskMergeTarget(task, root);
  const argv = kernelSiblingArgv("anti-drift-touches-check.ts");
  if (argv === null) {
    return [
      `ALSO before exiting, run the SAME anti-drift Touches check the driver's fan-in runs as a HARD pre-merge gate —`,
      `but NOTE: that check cannot be resolved from this kernel installation (no anti-drift-touches-check.ts sibling`,
      `nor its bundled dist). fan-in fails closed on an unresolvable gate, so make sure EVERY file your branch changed`,
      `is declared in the task's \`## Touches\`.`,
    ].join(" ");
  }
  return [
    `ALSO before exiting, run the SAME anti-drift Touches check the driver's fan-in runs as a HARD pre-merge gate:`,
    `\`${argv.join(" ")} --task ${task} --worktree ${worktree} --merge-target ${mergeTarget}\`.`,
    `Exit 1 names every file you changed outside the task's \`## Touches\` — fix it in THIS session (⛔ don't burn a retry session):`,
    `(a) declare the file in \`## Touches\` **through the task ABI** (\`task_write\`) if genuinely part of the task (hand edits don't reach fan-in), or (b) revert the stray write.`,
  ].join(" ");
}

// ── 可恢复长实验：把 manifest 接进【既有】 adopt/restart 派发路径 ───────────────────────────────
//
// gap-resumable-long-experiments-via-driver-adopt-restart-not-separate-scheduler：一个长测量实验
// （32/48/64 lane × ≥3 round 之类）必须能跨 driver 重启 / worker 重派续做，而【不】另造调度器。
// 分工严格：
//   · experiment-manifest.ts 持全部【簿记】（manifest 形状 / checkpoint 载体 / 身份指纹 / resume 计划）。
//   · 本驱动【只做一件事】：重派时若发现该任务有一个**未跑完的实验 manifest**，就把这件事写进 prompt，
//     让 worker 在自己的回合里按计划续做（跳已完成 + 身份相符的 stage，只跑剩下的）。⛔ 驱动不起第二个
//     进程、不轮询、不 cron——那正是本任务 DoD 禁止的形态；实验跑在 worker 自己的回合里，因而天然出现在
//     既有的 worker-round 观测面、并可被既有的 per-kind/per-worker stop 路径停掉。
//
// ⛔ 状态目录在**主检出**（`<root>/.quay/experiments/<task>/`），⛔ 不在 worktree：worktree 会被重建/清理，
// 而「worktree 没了但 checkpoint 还在」正是本能力要覆盖的那一刻。`.quay/` 下的未跟踪运行时状态是 fan-in
// ff 的 benign-runtime-dirty（`?? .quay/…` 直通），故不新增 gitignore/registry 条目。

/** 一个任务的可恢复实验状态目录（与 experiment-manifest.ts 的 layout 单一来源——⛔ 不在此重拼）。 */
export function experimentStateDirFor(root: string, task: string): string {
  return experimentStateDir(root, task);
}

/**
 * 派发/续做 prompt 的「可恢复长实验」子句；**null = 该任务没有未跑完的实验**（opt-in：无 manifest 的任务
 * 其 prompt 与今天逐字相同）。
 *
 * 为什么是 prompt 子句而不是驱动自己起循环：见本段头注释——驱动的职责是让**重派出来的 worker** 知道
 * 「哪些 stage 已经付过钱、⛔ 不许重算」，计划本身由 experiment-manifest.ts 从盘上的 manifest+checkpoints
 * 机械算出。三类返回：
 *   · 无 manifest            ⇒ null（今天的行为）
 *   · manifest 读不懂        ⇒ 【不得当成「没有实验」】——明说读不懂，让 worker 先去查（硬规则 3b）
 *   · 有 manifest 且有欠账   ⇒ 计划摘要（skip 哪些、欠哪些、哪些被身份/输入变更判废）+ CLI 调用形
 *
 * `measureRootExpr` = 身份 commit 该从哪棵树读：**被测的那棵树**（worker 的 worktree / 任务分支），
 * ⛔ 不是主检出。主检出的 HEAD 每一轮都可能被别的任务 ff 推进 ⇒ 绑定它会让一条长实验在每一轮都被判
 * 「身份已变」而永远跑不完（硬规则 12 的「永远差最后一步」形态）。worktree 未知（创建 prompt 那一刻）
 * ⇒ 传占位符文本，与本文件其余子句同一约定（见 preMergeNote / antiDriftPreExitNote）。 */
export function experimentResumeClause(root: string, task: string, measureRootExpr: string | null): string | null {
  const stateDir = experimentStateDir(root, task);
  const read = readManifest(stateDir);
  if (!read.exists) return null;
  if (!read.readable || read.manifest === null) {
    return [
      `RESUMABLE LONG EXPERIMENT: ${task} has a manifest at ${stateDir} but it is NOT READABLE (${read.error ?? "unknown"}).`,
      `⛔ Do NOT treat that as "no experiment": the state dir holds checkpoints for stages that were already paid for.`,
      `Fix or restore the manifest before running anything, so stages are not silently recomputed.`,
    ].join(" ");
  }
  const manifest = read.manifest;
  // The plan shown here must be the plan the worker's CLI will compute — so the identity commit is read
  // from the SAME tree: the retained worktree when the driver knows its path, else the workspace root.
  // The fallback is not arbitrary: a FRESH worktree is created off the workspace root's HEAD, so the
  // root's commit IS the commit the new worktree will start at (and `measureRootExpr` is then the same
  // placeholder the CLI invocation in the clause carries).
  const measureRoot = measureRootExpr && !measureRootExpr.startsWith("<") ? measureRootExpr : root;
  const identity = computeIdentity({ commit: resolveCommit(measureRoot), host: resolveHost(), config: manifest.config });
  const plan = planResume({ manifest, checkpoints: readCheckpoints(stateDir), identity });
  if (plan.run.length === 0 && plan.invalidated.length === 0) return null; // 实验已完成：无话可说
  const argv = kernelSiblingArgv("experiment-manifest.ts") ?? [`node`, `--experimental-strip-types`, path.join(resolveKernelPluginRoot(), "scripts", "experiment-manifest.ts")];
  const measureArg = `--measure-root ${measureRootExpr ?? "<the worktree path you created in step 1>"}`;
  const skipped = plan.skip.length > 0 ? `ALREADY PAID FOR (${plan.skip.length}) — ⛔ MUST NOT be recomputed: ${plan.skip.join(", ")}.` : "";
  const refused = plan.invalidated.length > 0
    ? `REFUSED by identity/inputs change (${plan.invalidated.length}) — these re-run ON PURPOSE, and each refusal is recorded in ${invalidationsFile(stateDir)}: ${plan.invalidated.map((i) => `${i.stageId} [${i.reason}]`).join("; ")}.`
    : "";
  return [
    `RESUMABLE LONG EXPERIMENT (state written by the ${manifest.stages.length}-stage manifest at ${stateDir}; the identity commit is read from the TREE UNDER TEST, i.e. ${measureArg}):`,
    `${stateDir} is OUTSIDE your worktree — it holds the checkpoints and ⛔ must never be deleted.`,
    skipped,
    refused,
    `It still owes ${plan.run.length} stage(s): ${plan.run.join(", ")}.`,
    `Read the plan first (\`${argv.join(" ")} --plan --task ${task} --root ${root} ${measureArg}\`) and run the remainder with`,
    `\`${argv.join(" ")} --run --task ${task} --root ${root} ${measureArg}\` — it is SYNCHRONOUS and runs in YOUR turn, one stage at a time,`,
    `checkpointing after each. ⛔ Do NOT start a background loop / cron / second dispatcher for the experiment:`,
    `resumability is this dispatch path re-entering the plan, and the experiment stays visible/stoppable exactly`,
    `because it runs inside your own worker turn.`,
  ].filter(Boolean).join(" ");
}

// ── goal 分支的 mergeTarget 解析（SPEC-goal-branch-2026-10-03 §4.3，裁定①③⑥）───────────────────
//
// 【单一解析函数，三处共用】——worktree 分叉点（`dispatch-worktree-setup.sh --base`）、机械 fan-in 的
// `mergeTarget`、fan-in 锁文件。三处各自解析 ⇒ 分叉点与落点可能不一致（§4.3 原话）。
//
// 解析链 `task → goal_ac → AC.goal → GOAL` 是 schema 里已有的（§3）。一条任务落到 `goal/<GOAL-NNN>`
// 当且仅当该 GOAL 为 `active` ∧ 声明 `branch: true` ∧ 派生分支确实存在；否则 `develop`——即 SPEC 的
// 缺省 = 今天的行为：无 `goal_ac`（或指向非 branch-mode goal）的任务派发路径逐字不变（裁定④ opt-in）。
//
// 分支名是【派生量，不存储】（裁定④/硬规则 4b，`goalBranchName`），存在性是**活的 git 读**
// （`goalBranchRefExists`）——⛔ 不读任何自称的 stored flag（硬规则 4b）。

/** `resolveTaskMergeTargetDetail` 为何返回该结果——分类器，供派发记录区分「本就该落 develop」与
 *  「本意是 goal 分支但条件不满足」（缺值不得与「查过且无」同形，硬规则 3b）。 */
export type MergeTargetReason =
  | "goal-branch" // active ∧ branch:true ∧ 分支存在 ⇒ goal/<GOAL>
  | "no-goal-ac" // 任务无 goal_ac ⇒ develop（opt-in 缺省）
  | "task-unreadable" // tasks/<id>.md 读不到 ⇒ develop
  | "ac-unreadable" // goal_ac 有值但 AC 记录缺失/无 goal 字段 ⇒ develop
  | "goal-unreadable" // AC 找到了但 GOAL 记录缺失/读不到 ⇒ develop
  | "goal-not-active" // GOAL 非 active（draft/achieved/superseded/retired）⇒ develop
  | "not-branch-mode" // GOAL 活跃但未声明 branch: true ⇒ develop
  | "branch-absent"; // active ∧ branch-mode 但 goal/<GOAL> 不存在 ⇒ develop

export interface TaskMergeTargetResolution {
  /** `"develop"` 或 `"goal/<GOAL-NNN>"`。 */
  mergeTarget: string;
  /** mergeTarget 是 goal 分支时的 GOAL id；develop ⇒ null。 */
  goalId: string | null;
  reason: MergeTargetReason;
}

/** 经【单一 frontmatter 解析器】（`parseFrontmatterCompletely`，四个 store 的 reader 都委托到它）读一个
 *  `goals/` 记录。返回 null = 文件缺失 / 读不到 / 无 frontmatter 围栏（⛔ 与「读到且为空」同形——
 *  调用方一律按「未查」处理，硬规则 6）。 */
function goalsRecordFrontmatter(root: string, id: string): Record<string, unknown> | null {
  let file: string | null;
  try {
    file = fileNameForId(path.join(root, "goals"), id);
  } catch {
    return null; // goals/ 缺失/不可读 ⇒ 未查，⛔ 不当作「记录不在」
  }
  if (file === null) return null;
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(root, "goals", file), "utf8");
  } catch {
    return null;
  }
  const split = splitTaskFile(raw);
  if (split === null) return null;
  try {
    return parseFrontmatterCompletely(split.frontmatterRaw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 解析一条任务的落地目标（§4.3）。任何一环读不到或条件不满足 ⇒ `develop`（fail-safe：opt-in 的
 *  安全侧是「照旧落 develop」，⛔ 不是「猜一个 goal 分支」）。 */
export function resolveTaskMergeTargetDetail(task: string, root: string): TaskMergeTargetResolution {
  const develop = (reason: MergeTargetReason): TaskMergeTargetResolution => ({ mergeTarget: "develop", goalId: null, reason });
  const taskFm = readTaskFrontmatter(root, task);
  if (taskFm === null) return develop("task-unreadable");
  const goalAc = frontmatterGoalAc(taskFm);
  if (goalAc === null) return develop("no-goal-ac");
  const acFm = goalsRecordFrontmatter(root, goalAc);
  if (acFm === null) return develop("ac-unreadable");
  const goalIdRaw = acFm.goal;
  const goalId = typeof goalIdRaw === "string" && goalIdRaw.trim() !== "" ? goalIdRaw.trim() : null;
  if (goalId === null) return develop("ac-unreadable");
  // 「活跃 branch-mode GOAL」这一问的单一实现（§4.8 身份检查的 lookupGoalBranchMode）——⛔ 不重写谓词。
  const lookup = lookupGoalBranchMode(root, goalId);
  if (!lookup.readable || lookup.goal === null) return develop("goal-unreadable");
  if (lookup.goal.status !== "active") return develop("goal-not-active");
  if (lookup.goal.branch !== true) return develop("not-branch-mode");
  if (!goalBranchRefExists(root, goalId)) return develop("branch-absent");
  return { mergeTarget: goalBranchName(goalId), goalId, reason: "goal-branch" };
}

/** 任务文件的 frontmatter（`tasks/<id>.md` 精确名，与 taskTouches 同读法）。null = 读不到/无围栏。 */
function readTaskFrontmatter(root: string, task: string): Record<string, unknown> | null {
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(root, "tasks", `${task}.md`), "utf8");
  } catch {
    return null;
  }
  const split = splitTaskFile(raw);
  if (split === null) return null;
  try {
    return parseFrontmatterCompletely(split.frontmatterRaw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 一条任务的落地目标：`"develop"` 或 `"goal/<GOAL-NNN>"`（§4.3 的单一解析函数）。 */
export function resolveTaskMergeTarget(task: string, root: string): string {
  return resolveTaskMergeTargetDetail(task, root).mergeTarget;
}

// ── §4.9 `goal_ac` 纪律读数：无 goal_ac 的任务与 branch-mode goal 在飞任务 Touches 重叠 ────────────
//
// 无 `goal_ac` 的任务，其 `## Touches` 若与一条【落到 goal 分支】的在飞任务重叠，正是裁定⑧ 警告的
// 静默绕过形态：它的变更直落 develop，绕开了隔离。首版是**报告，不阻塞**（裁定⑰）——每次派发这样一条
// 任务就写一条 `goal-branch-untagged-overlap` 读数；升级为阻塞与否等实测发生率（硬规则 12）。

/** 一条未标注重叠读数（kind 是记录里的可 grep token，AC3 的判据面）。 */
export interface GoalBranchUntaggedOverlap {
  kind: "goal-branch-untagged-overlap";
  task: string;
  peer: string;
  goal: string;
  overlap: string[];
}

/** 纯核：一个未标注任务的 Touches 与在飞任务的交集。两侧 Touches 都必须可读——读不到的一侧不贡献
 *  任何读数（缺值 = 未查，⛔ 不报成「查过且无重叠」，硬规则 6/3b）。 */
export function untaggedGoalBranchOverlaps(opts: {
  task: string;
  taskTouches: string[] | null;
  peers: Array<{ id: string; mergeTarget: string; touches: string[] | null }>;
}): GoalBranchUntaggedOverlap[] {
  if (opts.taskTouches === null || opts.taskTouches.length === 0) return [];
  const mine = new Set(opts.taskTouches);
  const out: GoalBranchUntaggedOverlap[] = [];
  for (const p of opts.peers) {
    if (p.id === opts.task) continue;
    const goalId = goalIdFromBranchToken(p.mergeTarget);
    if (goalId === null) continue; // 对端不落 goal 分支 ⇒ 不在本读数的域内
    if (p.touches === null) continue; // 对端 Touches 读不到 ⇒ 未查
    const overlap = p.touches.filter((t) => mine.has(t));
    if (overlap.length > 0) out.push({ kind: "goal-branch-untagged-overlap", task: opts.task, peer: p.id, goal: goalId, overlap });
  }
  return out;
}

/** 从盘上装配一个未标注任务的读数：读它的 Touches + 每个在飞对端的（解析出的 mergeTarget, Touches）。
 *  任务自身有 `goal_ac` ⇒ 不适用（它已被标注，不在本读数域内）⇒ 返回 []。 */
export function findGoalBranchUntaggedOverlap(root: string, task: string, peerTaskIds: string[]): GoalBranchUntaggedOverlap[] {
  const taskFm = readTaskFrontmatter(root, task);
  if (taskFm === null || frontmatterGoalAc(taskFm) !== null) return [];
  const mine = taskTouches(root, task);
  const peers = peerTaskIds
    .filter((id) => id !== task)
    .map((id) => ({ id, mergeTarget: resolveTaskMergeTarget(id, root), touches: taskTouches(root, id) }));
  return untaggedGoalBranchOverlaps({ task, taskTouches: mine, peers });
}

/** dispatch-worktree-setup.sh 调用签名（gap-dispatch-worktree-setup-zero-production-callers）：每个
 *  被派发的 worktree 创建后【必须】跑一次（node_modules symlink-or-install + config.yml 经
 *  worktree-include.sh），机制接管 bootstrap——worker 不再手工 `ln -s`/`cp config.yml`（正是该脚本被
 *  写出来要消灭的 AGENT-REMEMBERING 失败模式）。脚本幂等：已 provision 的 worktree 重跑是 no-op。
 *  `base`（缺省 develop）：goal 分支任务的 worktree 必须从 `goal/<id>` 分叉，故把解析出的 mergeTarget
 *  作为 `--base` 传入，使 fork-point 自检针对正确的基线而不是永远针对 develop。 */
function dispatchSetupSignature(root: string, worktree: string, base?: string): string {
  // ⛔ 非 root/plugin/scripts/（第三方项目无 plugin/）——resolveKernelShellSibling 锚在本 kernel 安装
  // 位置；缺 ⇒ 回退 kernel plugin root 下的同路径（运行期 `bash <缺失路径>` 报错 ⇒ fail-closed）。
  const setupScript = resolveKernelShellSibling("dispatch-worktree-setup.sh")
    ?? path.join(resolveKernelPluginRoot(), "scripts", "dispatch-worktree-setup.sh");
  const baseArg = base && base !== "develop" ? ` --base ${base}` : "";
  return `bash ${setupScript} ${worktree}${baseArg}`;
}

/** ADR-007 per-milestone hand-off (gap-mechanical-fan-in-flip-bypasses-adr007-dark-axis-predicate).
 *  The mechanical fan-in now runs the dark-axis predicate immediately before the done flip, so a
 *  worker that says nothing about L_D/L_G costs a whole fan-in run. The predicate is NOT a keyword
 *  scan of prose mentions (see `packages/quay/src/gate/dark-axis-record.ts`): the axis token must sit
 *  at a LINE START and be followed by a concrete numeric quantity, or the body must carry the
 *  explicit, reasoned declaration. Both accepted forms are spelled out here because the worker is
 *  the only actor who can discharge the obligation, and it cannot read the gate's code from the task
 *  body. 创建 prompt 与续做 prompt 共用（单一真相源，硬规则 5b）。 */
function darkAxisRecordNote(): string {
  return [
    `ADR-007 dark-axis record — the mechanical fan-in REFUSES the done flip unless the task body carries ONE of:`,
    `(a) a numeric L_D/L_G reading: token \`L_D\`/\`L_G\` at a LINE START plus a concrete \`key=value\`/\`key: value\` quantity — e.g. \`- L_G archguard: cycles=0\`; a prose mention is NOT a reading;`,
    `(b) \`该轴仍暗,理由:<one-line reason>\` — a bare "still dark" does NOT discharge it.`,
    `Record whichever via \`task_write\` (never hand-edit the file).`,
  ].join(" ");
}

/** 续做 prompt 里对「上一轮就是被 dark-axis 步拒的」的指名：只在上轮失败原因含 dark-axis 时出现
 *  （不向所有续做轮次重复一遍通用说明——那会稀释真正需要它的那一轮）。reason 逐字引用，让 worker
 *  看到 gate 自己的判词（缺读数 / 缺声明 / NOT-EVALUATED）。 */
function continueDarkAxisNote(state: { failureReason: string | null }): string {
  const reason = state.failureReason ?? "";
  if (!/dark-axis/i.test(reason)) return "";
  return `The previous round was refused BY THE dark-axis STEP (verbatim: ${reason}) — add the missing L_D/L_G reading or 该轴仍暗,理由:... declaration to the task body via \`task_write\` before exiting.`;
}

/** worker 会话内验证入口（gap-worker-verify-condenser）的 prompt 子句：把「自己跑 scoped 门并读原始日志」
 *  换成「调用 --verify-run / --verify-rerun」。入口与 scoped-gate-cache 写入同一 `node …worker-driver.ts`
 *  （workerDriverSelfInvocation 单一真相源）。⛔ 极简：预退出跑完整 scoped 门仍是 preMergeNote 的硬路径
 *  （本子句不替代它）；长度受 gap-worker-prompt-note-family-slimming 的合并字符上限约束。 */
function verifyLoopNote(task: string, root: string, worktree: string): string {
  const base = workerDriverSelfInvocation();
  return `ITERATIVE VERIFY: WT=${worktree}; \`${base} --verify-run --task ${task} --worktree "$WT" --root ${root}\`; \`--verify-rerun --task ${task} --worktree "$WT"\` (must-fix only)`;
}

/** 创建 prompt（无保留 worktree 时的 implement-only prompt，单一真相源）。续做 prompt 见
 *  buildContinueWorkerPrompt；两者由 workerPromptForTask 按「保留 worktree 在不在」择一。
 *  gap-fan-in-driver-mechanical-orchestration：worker 只实现、实现后退出（⛔ 不自己跑 suite / 不调
 *  fan-in workflow），driver 接手 worktree 机械跑 fan-in——取代旧「worker 以 scriptPath 调
 *  fan-in-execute workflow 子代理」的全链式 prompt（fanInSignature 已退役）。 */
export function buildWorkerPrompt(task: string, root: string): string {
  // SPEC-goal-branch §4.3：分叉点由【同一解析函数】给出——branch-mode goal 的任务其 worktree 必须从
  // `goal/<id>` 分叉（⛔ 不是 develop），并把该 base 传给 provisioning 的 fork-point 自检。非 goal 任务
  // （mergeTarget === "develop"）两条 prompt 文本逐字不变（opt-in 缺省 = 今天行为，AC1）。
  const mergeTarget = resolveTaskMergeTarget(task, root);
  const baseNote =
    mergeTarget !== "develop"
      ? `rooted at \`${mergeTarget}\` (git worktree add -b task/${task} <path> ${mergeTarget}), `
      : "";
  return [
    `You are a per-task worker in the quay repo (SPEC-worker-driven-inner §5 阶段 2).`,
    `Task: ${task}. Repo root: ${root}.`,
    `Run the implementation chain: (1) create an isolated git worktree for ${task}, ${baseNote}then immediately`,
    `provision it by running \`${dispatchSetupSignature(root, "<the worktree path you created in step 1>", mergeTarget)}\``,
    `(node_modules symlink + config.yml via worktree-include — mechanism, not agent-remembering);`,
    `(2) implement the task per its Proposal/Plan/AC/DoD, committing your implementation on the task branch; ${acCheckNote()}`,
    `${darkAxisRecordNote()}`,
    `${verifyLoopNote(task, root, "<the worktree path you created in step 1>")}`,
    `(2b) ${preMergeNote(task, root, "<the worktree path you created in step 1>")}`,
    `(2c) ${antiDriftPreExitNote(task, root, "<the worktree path you created in step 1>")}`,
    `${experimentResumeClause(root, task, null) ?? ""}`,
    `(3) ${driverFanInNote()}`,
    `⚠️ CRITICAL: for CODE files, every Read/Edit/Write file_path MUST be your worktree's absolute path — never the main-checkout path \`${root}\`, never a relative path (file tools do NOT sense shell \`cd\`). ${bashWriteTargetGuardNote(root, "your worktree's absolute path")} This rule does NOT cover the task file — it is edited only via \`task_write\`, never Read/Edit/Write.`,
    `You own your worktree fully; apart from the final merge (done by the driver) do not touch develop.`,
  ].join(" ");
}

/** 按覆盖旋钮解析一个 task 的 worker argv（单一构造 + AC140-3 覆盖语义统一）：
 *  exact 非空 ⇒ 整体替换（--worker-cmd-exact，测试捕获/注入专用，prompt 不进 argv 是预期）；
 *  否则 prefix 非空 ⇒ 前缀 + prompt（--worker-cmd，wrapper/测试前缀可用，prompt 作为末参数追加）；
 *  否则 ⇒ launchArgv("task-worker", prompt)（配置承载的缺省，经 policy 解析 kind → profile）。 */
export function workerArgvForTask(task: string, root: string, opts: WorkerCmdOptions = { prefix: null, exact: null }): string[] {
  return workerArgvForTaskWithSource(task, root, opts).argv;
}

/** 同 `workerArgvForTask`，但同时给出 **argv 由哪一层产生**（AC4 的「CLI 参数层」覆盖来源）。
 *  ⛔ 覆盖分支只有这一份实现（`workerArgvForTask` 转调本函数；异步版 `workerArgvForTaskWithSourceAsync`
 *  与之逐字同形，只差 prompt 的取法）——两处各写一遍的话，「exact 覆盖却仍被标成 launchArgv」
 *  这种 provenance 撒谎不会有任何测试取假。 */
export function workerArgvForTaskWithSource(
  task: string,
  root: string,
  opts: WorkerCmdOptions = { prefix: null, exact: null },
): { argv: string[]; source: ArgvSource } {
  return workerArgvFromPrompt(workerPromptForTask(task, root), root, opts);
}

/** 覆盖语义的唯一实现（同步/异步两条入口共用；⛔ 不各写一份 exact>prefix>launchArgv 的分支）。 */
function workerArgvFromPrompt(prompt: string, root: string, opts: WorkerCmdOptions): { argv: string[]; source: ArgvSource } {
  if (opts.exact != null) {
    const a = splitArgs(opts.exact);
    if (a.length > 0) return { argv: a, source: "cli-exact" };
  }
  if (opts.prefix != null) {
    const p = splitArgs(opts.prefix);
    if (p.length > 0) return { argv: [...p, prompt], source: "cli-prefix" };
  }
  return { argv: launchArgv("task-worker", prompt, root), source: "launchArgv" };
}

/** 缺省 worker 命令：launchArgv("task-worker", <full-chain prompt>)（argv 形，child 即 worker，超时
 *  SIGTERM 杀得准）。launcher/model/--bare 由 `.quay/profiles.yml` 的 profiles/roles 承载（AC140-2 可配，
 *  L3 经 profile-policy.ts 解析）。prompt（创建 + 续做）都走 driverFanInNote——worker 只实现后退出、
 *  ⛔ 永不自己以 scriptPath 调 fan-in-execute workflow（机械 fan-in 由 driver 接手；语义兜底归 driver
 *  按 red step 决定）⇒ A6「检查 fan-in 是否走 workflow」退役（SPEC §5 阶段 2 退役清单②）。 */
export function defaultWorkerArgv(task: string, root: string): string[] {
  return launchArgv("task-worker", workerPromptForTask(task, root), root);
}

// ── 续做复用（gap-worker-worktree-continue-reuse）──────────────────────────────────────────────
// destroy-path 修复（0a8e7a8d）落地后 exited-not-landed 的 worktree 被【正确保留】但没人接着做：
// 派发 prompt 仍是 buildWorkerPrompt 的「create an isolated git worktree」⇒ 重派 worker 一上来就
// `git worktree add` 撞已存在对象硬失败（路径+分支都在 ⇒ fatal）。本段补「派发前检测已有 worktree ⇒
// 走续做 prompt（复用 + 携带前一轮状态）」，让保留的 worktree 被【接着做】而非从头重做（57 次量级）。
// ⛔ 驱动仍只做机械读取（git log / 任务文件 AC 段 / worker-outcome.jsonl），不调 LLM 判断。

/** 续做状态：exited-not-landed 保留 worktree 的任务重派时，派发前机械搜集「前一轮做到哪」。 */
export interface ContinueWorkerState {
  /** 保留 worktree 的路径（`git worktree list --porcelain` 的 worktree <path> 行）。null = 读不懂。 */
  worktreePath: string | null;
  /** task/<id> 分支【自己】的提交数（HEAD..task/<id>，⛔ 不含继承历史）。null = 读不懂（git 失败）；0 = 读懂了但无提交。 */
  branchCommits: number | null;
  /** 分支最新【自己】提交主题（HEAD..task/<id>）。null = 无提交 / 读不懂。 */
  branchHeadSubject: string | null;
  /** AC 勾选状态（勾了几条）。null = 任务文件 AC 段读不懂（硬规则 3b：读不懂 ≠ 零）。 */
  acChecked: number | null;
  /** AC 总条数。null = 任务文件 AC 段读不懂（与 checked 同源）。 */
  acTotal: number | null;
  /** 上次 exited-not-landed 的失败原因（worker-outcome.jsonl 该 task 最近一条）。null = 无记录 / 读不懂。 */
  failureReason: string | null;
  /** 全部 exited-not-landed 尝试（时间序）——B：续做 prompt 带前 N 次 (ts, step, reason) 清单 + suite
   *  日志绝对路径，⛔ 只带最后一条 reason 会让重跑 worker 看不到前两次栽在哪（病根）。空 = 无记录 / 读不懂。 */
  attempts: ExitedNotLandedAttempt[];
}

/** AC 勾选状态（AC2）：读任务文件的 Acceptance Criteria 段，数 `- [x]`（勾）与 `- [ ]`（未勾）。
 *  段从 `## Acceptance Criteria` / `## AC`（含 `（draft）` / `(draft)` 后缀）标题起，到下一个 `## ` 标题止。
 *  文件缺失 / 无 AC 段 ⇒ {checked:null,total:null}（硬规则 3b：读不懂 ≠ 零——与「读到 0 条」可区分）。
 *  复选框计数委托给 task-schema.ts 的 countAcCheckboxes（gap-ac-checkbox-counting-four-counters-
 *  drifted）——`[~]`（部分完成）计入 total、算未勾，与规范实现一致；heading 识别（section-finding）
 *  仍本地持有。 */
export function readAcCheckState(root: string, taskId: string): { checked: number | null; total: number | null } {
  const section = readAcSection(root, taskId);
  if (!section.found) return { checked: null, total: null };
  const ac = countAcCheckboxes(section.lines.join("\n"));
  return { checked: ac.checked, total: ac.total };
}

/** `## Acceptance Criteria` / `## AC` 段的【行】（含 `（draft）`/`(draft)` 后缀形式），到下一个 `## `
 *  标题止。段缺失 / 文件读不到 ⇒ `{found:false, lines:[]}`（⛔ 与「段在但为空」可区分）。
 *  ⛔ 计数与「剩余条目文本」两个消费者共用这一份段识别——两份 heading 谓词就是两处漂移源
 *  （硬规则 5b；PROMPT-COMPACT 的 remainingAc 证据读的就是它）。 */
function readAcSection(root: string, taskId: string): { found: boolean; lines: string[] } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, "tasks", `${taskId}.md`), "utf8");
  } catch {
    return { found: false, lines: [] };
  }
  const lines = text.split("\n");
  let inAc = false;
  let found = false;
  const acLines: string[] = [];
  for (const line of lines) {
    if (/^##\s+/i.test(line)) {
      if (inAc) break; // 下一个标题 ⇒ AC 段结束
      if (/^##\s+(Acceptance Criteria|AC)\b/i.test(line)) {
        inAc = true;
        found = true;
      }
      continue;
    }
    if (inAc) acLines.push(line);
  }
  return { found, lines: found ? acLines : [] };
}

/** AC 段的【剩余未勾条目文本】（PROMPT-COMPACT 的 remainingAc 证据）。段缺失 ⇒ `{sectionFound:false}`
 *  （硬规则 3b：读不懂 ≠ 零条剩余）。计数与 readAcCheckState 同源（countAcCheckboxes）。 */
export function readRemainingAcItems(
  root: string,
  taskId: string,
): { sectionFound: boolean; checked: number | null; total: number | null; items: string[]; ordinals: number[] } {
  const section = readAcSection(root, taskId);
  if (!section.found) return { sectionFound: false, checked: null, total: null, items: [], ordinals: [] };
  const ac = countAcCheckboxes(section.lines.join("\n"));
  const items: string[] = [];
  const ordinals: number[] = [];
  let ordinal = 0;
  for (const line of section.lines) {
    const m = /^\s*[-*]\s*\[([ xX~])\]\s*(.*\S)\s*$/.exec(line);
    if (!m) continue;
    ordinal += 1;
    if (m[1].toLowerCase() !== "x") {
      items.push(m[2]);
      ordinals.push(ordinal);
    }
  }
  return { sectionFound: true, checked: ac.checked, total: ac.total, items, ordinals };
}

/** task/<id> 分支「自己的」提交数（AC2「分支已有提交」）——`HEAD..task/<id>`：只数前一轮 worker 提交的
 *  实现（⛔ 不含继承的 develop 历史，否则恒为整库提交数、无信息）。HEAD = 主检出当前分支（=develop，
 *  驱动在主检出跑、仍停在 develop（不 checkout、不 stash，见 gap-worker-driver-stashifdirty-stashes-
 *  others-uncommitted））。git 失败 / 分支不存在 ⇒ null（读不懂 ≠ 0 提交）。 */
export function countBranchCommits(root: string, taskId: string): number | null {
  const r = spawnSync("git", ["-C", root, "rev-list", "--count", `HEAD..task/${taskId}`], { encoding: "utf8" });
  if (r.status !== 0 || r.error) return null;
  const out = String(r.stdout ?? "").trim();
  if (out === "") return 0;
  const n = Number(out);
  return Number.isFinite(n) ? n : null;
}

/** task/<id> 分支最新【自己】提交主题（AC2「分支已有提交」的 head 上下文，`HEAD..task/<id>`）。
 *  无自己的提交 / 读失败 ⇒ null。 */
export function branchHeadSubject(root: string, taskId: string): string | null {
  const r = spawnSync("git", ["-C", root, "log", "-1", "--format=%s", `HEAD..task/${taskId}`], { encoding: "utf8" });
  if (r.status !== 0 || r.error) return null;
  const out = String(r.stdout ?? "").trim();
  return out === "" ? null : out;
}

/** countBranchCommits 的异步版（常驻循环体用——⛔ spawnSync git 会冻住协调地板）。语义一致：
 *  git 失败 / 分支不存在 ⇒ null（读不懂 ≠ 0 提交）。 */
export async function countBranchCommitsAsync(root: string, taskId: string): Promise<number | null> {
  const r = await runAsync(["git", "-C", root, "rev-list", "--count", `HEAD..task/${taskId}`], { timeoutMs: 5_000 });
  if (r.error || r.status !== 0) return null;
  const out = r.stdout.trim();
  if (out === "") return 0;
  const n = Number(out);
  return Number.isFinite(n) ? n : null;
}

/** branchHeadSubject 的异步版（常驻循环体用）。无自己的提交 / 读失败 ⇒ null。 */
export async function branchHeadSubjectAsync(root: string, taskId: string): Promise<string | null> {
  const r = await runAsync(["git", "-C", root, "log", "-1", "--format=%s", `HEAD..task/${taskId}`], { timeoutMs: 5_000 });
  if (r.error || r.status !== 0) return null;
  const out = r.stdout.trim();
  return out === "" ? null : out;
}

/** 派发前搜集续做状态（AC1 复用 / AC2 状态）。⛔ 无 worktree（worktreePresentForTask 非 true）⇒ null
 *  （走创建 prompt）。worktree 读不懂（null）⇒ null（创建，与「确认无残留」同向——撞死由 git 自己报，
 *  比误判复用更安全；且读不懂时 `git worktree add` 同样会失败，属 git 不可用的同一次故障）。 */
export function continueStateForTask(root: string, taskId: string): ContinueWorkerState | null {
  if (worktreePresentForTask(root, taskId) !== true) return null;
  return continueStateForTaskUnchecked(root, taskId);
}

/** 同 continueStateForTask，但⛔ 不以「worktree 是否存在」为门：PROMPT-COMPACT 的 retry packet 与
 *  A/B replay 要读【真实失败记录】（保留 worktree 可能已被清理，记录仍在）⇒ 这条路径必须拿得到状态。
 *  单一组装点（硬规则 5b）：continueStateForTask 转调本函数，⛔ 不各写一份字段列表。 */
export function continueStateForTaskUnchecked(root: string, taskId: string): ContinueWorkerState {
  const paths = worktreePathsForTask(root, taskId);
  const ac = readAcCheckState(root, taskId);
  const attempts = exitedNotLandedAttempts(root, taskId);
  return {
    worktreePath: paths[0] ?? null,
    branchCommits: countBranchCommits(root, taskId),
    branchHeadSubject: branchHeadSubject(root, taskId),
    acChecked: ac.checked,
    acTotal: ac.total,
    failureReason: attempts.length > 0 ? attempts[attempts.length - 1].reason : null,
    attempts,
  };
}

/** continueStateForTask 的异步版（常驻循环体用——⛔ spawnSync git 会冻住协调地板）。语义一致：
 *  无 worktree（worktreePresentForTaskAsync 非 true）⇒ null（创建路径）；worktree 读不懂（null）⇒ null
 *  （创建，与「确认无残留」同向）。/proc 与任务文件读仍是同步 fs（廉价，task 4 只点名 git，不点名 /proc）。 */
export async function continueStateForTaskAsync(root: string, taskId: string): Promise<ContinueWorkerState | null> {
  if ((await worktreePresentForTaskAsync(root, taskId)) !== true) return null;
  return continueStateForTaskUncheckedAsync(root, taskId);
}

/** continueStateForTaskUnchecked 的异步版（常驻循环体用；语义逐字同形，只把 git 换成不冻协调地板的
 *  runAsync）。 */
export async function continueStateForTaskUncheckedAsync(root: string, taskId: string): Promise<ContinueWorkerState> {
  const paths = await worktreePathsForTaskAsync(root, taskId);
  const ac = readAcCheckState(root, taskId);
  const attempts = exitedNotLandedAttempts(root, taskId);
  return {
    worktreePath: paths[0] ?? null,
    branchCommits: await countBranchCommitsAsync(root, taskId),
    branchHeadSubject: await branchHeadSubjectAsync(root, taskId),
    acChecked: ac.checked,
    acTotal: ac.total,
    failureReason: attempts.length > 0 ? attempts[attempts.length - 1].reason : null,
    attempts,
  };
}

/** 冲突消解协议（gap-continue-prompt-conflict-resolution-protocol + gap-fan-in-continue-resolution-
 *  dual-copy-and-ff-not-fast-forward）：机械 fan-in 的 merge develop 步在 CONTINUE 轮撞冲突时，旧
 *  prompt 只带失败原因、不含消解指令 ⇒ 消冲突靠 worker 自行发挥（运气）。本段按文件类型分派消解动作：
 *  take-develop docs（tick doc / outline）取 develop 版（⛔ 不手并计数）、code 文件取语义并集、
 *  任务文件（tasks/<id>.md）取 per-hunk 并集（⛔ 不取 develop 版，否则抹掉本轮 - [x] AC 勾选）、
 *  dual-copy 文件两副本同步字节一致、modify/delete 判删除侧、ff-not-fast-forward 重 merge
 *  develop 再 ff，然后 `git commit --no-edit` 完成 merge——⛔ 禁止带着 unmerged paths（UU）退出，
 *  否则下一轮 fan-in 的 merge step 再失败。
 *
 *  ── gap-conflict-mechanical-resolver-not-wired：机器可判的一半改成【跑一条命令】 ─────────────────
 *  缺陷：规则 (1) take-develop / (3) dual-copy 的消解动作早已在 `conflict-resolution-rules.ts` 里
 *  可执行（`resolveConflictMechanically` 真跑 `git checkout develop --` / 字节同步），且有行为测试；
 *  但 worker/driver 的**生产路径零调用者** —— prompt 仍用 1842 字符教 agent 手跑同样的 git 命令
 *  （硬规则 9：可见性 ≠ 执行）。修法：本段 (1) 只给**单一命令**（`--resolve-all <worktree>`，旗标
 *  从 `RESOLVE_ALL_FLAG` 渲染，⛔ 不在此处写第二份字面），并要求「只处理它点名 MANUAL 的文件」；
 *  判断型规则 (2) code 并集 / (2b) 任务文件 / (5) modify-delete 判删除侧 / (6) add+commit / FF
 *  逐字保留（机器判不了）。
 *  ⛔ 解析不出该 sibling（非源检出且无 dist bundle）⇒ **如实说明跑不了**，⛔ 不假装跳过（硬规则 3b）；
 *  此时判断型规则仍完整给出，worker 照旧可手工消解。
 *  ⛔ 编号 (3)、(4) 自本任务/gap-conflict-outline-half-only-in-prompt-prose 起【留空】
 *  （(3) dual-copy 的手跑散文随机器承接一并删除；(4) tick-doc 已并入 (1) 同一注册表条目），
 *  **不复用**（硬规则 8：编号不得复用）。 */
function continueConflictResolutionNote(worktree: string): string {
  const argv = kernelSiblingArgv("conflict-resolution-rules.ts", [RESOLVE_ALL_FLAG, worktree]);
  const mechanical =
    argv === null
      ? `(1) the mechanical resolver (conflict-resolution-rules.ts ${RESOLVE_ALL_FLAG}) cannot be resolved from this kernel installation — it is NOT available here, so resolve every file per the rules below by hand.`
      : `(1) run the mechanical resolver FIRST — ONE command: \`${argv.join(" ")}\` — it solves the machine-decidable conflicts (take-develop docs, dual-copy, modify/delete) and PRINTS what it left MANUAL; ⛔ hand-run nothing it covers — handle ONLY the files it names (rules 2/2b/5).`;
  return [
    `CONFLICT RESOLUTION — if the worktree has unmerged paths (UU in \`git status\`) or \`git merge develop\` reports CONFLICT, resolve it BEFORE continuing implementation; ⛔ never exit while unmerged paths remain.`,
    mechanical,
    `(2) code files: read both sides and take the semantic union (keep both changes where they do not conflict).`,
    `(2b) task files (\`tasks/<id>.md\`): take the per-hunk union — keep develop's edits (\`## Touches\`/Needs-Human/\`status:\`) AND keep your branch's edits (\`- [x]\` AC ticks, \`## Evidence\`). ⛔ do NOT "take the develop version" (it silently drops your AC ticks). ⛔ do NOT write \`status:\` frontmatter yourself: on a \`status:\` conflict take develop's value verbatim.`,
    `(5) modify/delete CONFLICT: first judge WHICH side deleted — if your branch deleted intentionally (a replacement lives on the branch), read develop's version (\`git show develop:<file>\`) and absorb its changes, THEN \`git rm <file>\`; if develop deleted, \`git rm <file>\`. ⛔ never silently restore the deleted file.`,
    `(6) \`git add <resolved files>\` then \`git commit --no-edit\` to complete the merge.`,
    `FF NOT FAST-FORWARD — if the prior failure was \`step=ff: ... not fast-forward\` (develop advanced during the long suite): merge develop again (\`git merge develop\`, resolving any conflict per the rules above), \`git commit --no-edit\`, then re-exit — the driver re-runs fan-in and the ff will then succeed. ⛔ do NOT re-implement.`,
  ].join(" ");
}

/** 续做 prompt 前 N 次尝试清单的上限（B）。N=3 = 重试上限默认（RETRY_CAP_DEFAULT）——⛔ 不写更大的
 *  字面值让 prompt 无限长（任务体⛔ 不 copy 逐轮历史——历史仍在 worker-outcome.jsonl 单一真相源）。 */
const CONTINUE_ATTEMPT_LIST_MAX = 3;

/** B（gap-worker-execution-history-index-not-reachable-from-task）：续做 prompt 的前 N 次尝试清单。
 *  只带最后一条 reason（旧）⇒ 重跑 worker 看不到前两次栽在哪；本段把最近 N 次 exited-not-landed 尝试的
 *  (ts, step, reason) 拼进 prompt（⛔ 只取最后一条是病根）。 */
function continueAttemptsNote(attempts: ExitedNotLandedAttempt[]): string {
  if (attempts.length === 0) return "";
  const recent = attempts.slice(-CONTINUE_ATTEMPT_LIST_MAX);
  const lines = recent.map((a) => {
    const ts = a.ts ? a.ts.slice(0, 19) : "unknown-ts";
    const step = a.step ?? "unknown-step";
    const raw = a.reason ?? "(unknown)";
    // formatExitedNotLandedReason 已把 step 拼进 reason（"step=<step>: …"）；清单再写一次 step= 会重复——
    // 剥掉前缀让清单干净（⛔ 不回退 formatExitedNotLandedReason 本身——markNeedsHuman 仍要那个带 step 的判词）。
    const reason = raw.startsWith(`step=${step}: `) ? raw.slice(`step=${step}: `.length) : raw;
    return `[${ts}] step=${step}: ${reason}`;
  });
  return `prior exited-not-landed attempts (latest last, up to ${CONTINUE_ATTEMPT_LIST_MAX}): ${lines.join(" | ")}.`;
}

/** B：续做 prompt 的 suite 真因日志绝对路径（⛔ 只靠命名约定猜不出的 .quay/fan-in-suite-*.log——硬规则
 *  4c 穿不过中间层的量）。取最近一条带 suiteLog 的尝试；无 suite 红 ⇒ 空串（不伪造）。 */
function continueSuiteLogNote(attempts: ExitedNotLandedAttempt[]): string {
  for (let i = attempts.length - 1; i >= 0; i -= 1) {
    if (attempts[i].suiteLog) {
      return `the true-cause suite log from the last suite-red attempt is at ${attempts[i].suiteLog} — read it before re-implementing.`;
    }
  }
  return "";
}

// ── 续做 prompt delta-relatedness 信号 (gap-continue-prompt-delta-relatedness-note) ──────────────────
//
// 续做 prompt 已带前 N 次尝试清单 + suite 日志路径 + 冲突消解协议，唯独缺「这次 suite 失败的测试与
// 本任务改动是否相关」这条机械信号——worker 每次续做都要从零判断「这次红是不是我的问题」。本段补两条
// 【纯结构性计算、不调 LLM】的信号：
//   信号1 delta 相关性：失败测试文件本身是否在本任务 `## Touches` / 实际 diff 里；不在，再查一跳导入
//   （失败测试直接 import 的源文件）是否与本任务改动文件相交。
//   信号2 load-sensitive 注册表命中：失败测试文件是否已 `@load-sensitive` 标注（复用 known-load-
//   sensitive.ts 的注解解析，⛔ 不新造分类）。这是一条【事前存在、独立于本次失败】的证据。
// ⛔ 边界（不做什么）：只产提示不产「跳过」判断；读不懂 ⇒ "unknown"，不与「无关/未标注」同形（硬规则 3b）。

/** 信号 verdict 词表：related / unrelated（信号1 正常结论）、load-sensitive / not-annotated（信号2 正常
 *  结论）、unknown（读不懂的独立取值，⛔ 与任何正常结论共用措辞）。 */
export type RelatednessVerdict = "related" | "unrelated" | "load-sensitive" | "not-annotated" | "unknown";

/** 一条 delta-relatedness 信号。可扩展输出结构（信号3「同一 runId 连续失败同一测试」落地时追加条目，
 *  ⛔ 不重写 note 函数）。 */
export interface RelatednessSignal {
  signal: "delta-relatedness" | "load-sensitive";
  failingTest: string | null;
  verdict: RelatednessVerdict;
  reason: string;
}

// ── suite 失败行解析 → 已迁往 worker-fan-in.ts（**单一真相源**）────────────────────────────────────
// gap-fan-in-suite-red-no-in-round-rerun-of-red-files：机械 fan-in 的「suite 红后本轮重跑【日志点名的】
// 失败文件」也要这份读数，而 worker-fan-in.ts ⛔ 不能值 import 本文件（本文件已值 import 它 ⇒ 值环，
// import-graph-check 的 valueSccs 基线为 0）。修法是【把实现搬到被依赖的下层】，本文件反向 import 并
// re-export（见文件顶部两条语句）——既有消费者（judgeRetryExemption / stop-terminal 判词 / 既有测试）
// 的 import 面逐字不变，⛔ 不复制第二份解析器（复制 = 两处漂移源）。

/** 判词的「读到了什么」半边：伪阶段名 + 读不懂的 token 摘要（judgeRetryExemption 与 stop-terminal 判词
 *  共用一份措辞，⛔ 不各写一遍——两份措辞就是两处漂移）。 */
function suiteTokenDetail(pseudoStages: string[], unclassified: string[]): string {
  const extra: string[] = [];
  if (pseudoStages.length) extra.push(`pseudo-stage tokens: ${pseudoStages.slice(0, 5).join(", ")}`);
  if (unclassified.length) extra.push(`unrecognized tokens: ${unclassified.slice(0, 5).join(", ")}`);
  return extra.length ? `; ${extra.join("; ")}` : "";
}

// ── 静态相位失败的归因（gap-suite-red-attribution-blind-to-static-phase）────────────────────────────
// 上游缺陷：本模块的重试豁免归因【只有一条路】——失败测试文件（`__PERFILE__ … passed=false` /
// `not ok - …`）。而 suite 死在【静态相位】时日志里根本没有失败测试行（实测 `# tests 0`），真因写在
// `STATIC_CHECK_FAILED: <checker> exit=<rc>` 机器行 + 它上面那段 checker 违规输出里。于是
// `failingTestFiles.length === 0` 恒成立 ⇒ 一律 insufficient-data-fallback ⇒ 终局判词
// 「infra/contract suspected, not an implementable defect」——**而那个相位逐字点名了本任务新文件里的
// 可修缺陷**。实测（`gap-arch-tsify-checker-mutation-check-sh` 的 fan-in 日志，2026-09-20T20:37Z）：
//   checker-mechanical-spine-check — 133 checker(s), 1 violation(s), 0 exempted
//   FAIL: 1 unexempted violation(s):
//     - checker-mutation-check.ts (json): --json claimed but no JSON primitive
//   STATIC_CHECK_FAILED: checker-mechanical-spine-check exit=1
//   # tests 0 / # fail 47 / # suite red static-check
// 而该任务的 delta 里就有 `plugin/scripts/checker-mutation-check.ts`（本段修复时 grep 复核过）。
// 与硬规则 3b 同源、方向相反：一个「读不懂」的输入不得触发与「已读懂且判为不可修」相同的动作。

/** 静态相位失败的解析结果（三态可区分，硬规则 3b）。 */
export interface StaticPhaseFailureParse {
  /** 日志是不是【静态相位红】（`STATIC_CHECK_FAILED:` 机器行 或 `# suite red static-check` 结束行）。
   *  ⛔ 与「suite 红但走测试相位」分开：只有它为真才谈得上静态相位归因。 */
  staticPhaseRed: boolean;
  /** `STATIC_CHECK_FAILED: <name> exit=<rc>` 点名的 checker 名（去重，按出现序）。 */
  failedCheckers: string[];
  /** 失败块内【指名】的 artifact token（原样留证，⛔ 不解析成猜测路径；去重，按出现序）。 */
  namedArtifacts: string[];
}

/** `STATIC_CHECK_FAILED: <name> exit=<rc>`（checker-cost-lib 的 fail-closed 机器行，stderr）——静态相位
 *  【唯一】的机器可读失败信号。与 `full-suite-runner.ts` 的 `STATIC_CHECK_FAILED_RE` 同形（薄本地副本，
 *  ⛔ 不 import 那个模块：worker-driver 与 full-suite-runner 之间不新开一条边，import-graph 闸的
 *  valueSccs 基线为 0）。 */
const STATIC_CHECK_FAILED_LINE_RE = /^STATIC_CHECK_FAILED:\s*(\S+)\s+exit=(\d+)/;
/** 静态相位红的 suite 收尾行（test.sh 静态检查失败时打的字面量；与机器行互补——任一在 ⇒ 这是静态相位红）。 */
const STATIC_PHASE_RED_END_RE = /^#\s*suite red static-check\s*$/;
/** 静态相位失败【块】的起始行。⛔ 只在块内取指名 artifact：baselined 的违规明细在【通过】的 checker
 *  输出里照样逐条打印——本仓库实测一份 fan-in 日志里有 44 条 `VIOLATION:` 明细而 task-contract-check
 *  并未失败（它 print 的是 grandfather 名单）。不加这一层 scoping 会把既有违规误归因到每一个任务，
 *  那是硬规则 3b 的反面（把「不是我的」伪装成「是我的」）。形状取自 `full-suite-runner.ts` 的
 *  `isStaticCheckFailureLine`（a passing run never emits these）。 */
const STATIC_FAIL_BLOCK_START_RE =
  /^(?:FAIL:\s*\d+\s+(?:\S+\s+)?violation|new since baseline:\s*[1-9]|CEILING BREACH|ceiling was RAISED)/;
/** 失败块【内】一条违规明细行 → 它指名的 artifact token（无 ⇒ null）。两种形态各带一个结构标记
 *  （`(dimension)` / `— code:`），⛔ 纯 `  - foo:` 的句子碎片不算指名（那会引入假归因）。 */
function staticBlockNamedArtifact(line: string): string | null {
  const dash = /^\s+-\s+(\S+)\s+\([a-z0-9_-]+\)\s*:/.exec(line);
  if (dash) return dash[1];
  const vio = /^\s*VIOLATION:\s*(\S+)\s*(?:—|-)\s*\S+\s*:/.exec(line);
  if (vio) return vio[1];
  return null;
}

/** suite 日志 → 静态相位失败解析。⛔ 不返回「有没有可修对象」这种布尔——`staticPhaseRed`、
 *  `failedCheckers`、`namedArtifacts` 三个读数分开给，调用方据此写出如实判词（硬规则 3/3b）。 */
export function parseStaticCheckFailures(logText: string): StaticPhaseFailureParse {
  const failedCheckers: string[] = [];
  const namedArtifacts: string[] = [];
  let staticPhaseRed = false;
  let inBlock = false;
  for (const raw of String(logText ?? "").split("\n")) {
    const line = raw.replace(/\r$/, "");
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = STATIC_CHECK_FAILED_LINE_RE.exec(trimmed);
    if (m) {
      staticPhaseRed = true;
      inBlock = false; // 机器行是收尾汇总，它自己不开一个失败块
      if (!failedCheckers.includes(m[1])) failedCheckers.push(m[1]);
      continue;
    }
    if (STATIC_PHASE_RED_END_RE.test(trimmed)) { staticPhaseRed = true; inBlock = false; continue; }
    if (STATIC_FAIL_BLOCK_START_RE.test(trimmed)) { inBlock = true; continue; }
    if (!inBlock) continue;
    // 块内续行 = 缩进的明细行；非缩进行 ⇒ 块结束（下一段 checker 输出 / 下一节标题）。
    if (!/^\s/.test(line)) { inBlock = false; continue; }
    const tok = staticBlockNamedArtifact(line);
    if (tok && !namedArtifacts.includes(tok)) namedArtifacts.push(tok);
  }
  return { staticPhaseRed, failedCheckers, namedArtifacts };
}

/** checker/文件的扩展名孪生集。`.sh` ↔ `.ts` ↔ `.js` 是【同一条判断对象的两种壳】（本仓库的 shell→TS
 *  改写程序把同一个 checker 从 `.sh` 换成 `.ts`）⇒ 判「点名的是不是本任务改的那个文件」时它们等价。 */
const STATIC_ARTIFACT_EXTS = [".ts", ".sh", ".mjs", ".cjs", ".js", ".tsx", ".jsx", ".mts", ".cts"];

/** 去扩展名的 basename（`a/b/foo-check.ts` ⇒ `foo-check`）。 */
function artifactStem(p: string): string {
  const base = path.posix.basename(normalizeRel(p));
  const ext = path.posix.extname(base).toLowerCase();
  return STATIC_ARTIFACT_EXTS.includes(ext) ? base.slice(0, -ext.length) : base;
}

/** 同目录同 stem 的其它扩展名形态（`x.sh` ↔ `x.ts`）。 */
function artifactExtVariants(p: string): string[] {
  const rel = normalizeRel(p);
  const dir = path.posix.dirname(rel);
  const stem = artifactStem(rel);
  return STATIC_ARTIFACT_EXTS.map((e) => (dir === "." ? `${stem}${e}` : `${dir}/${stem}${e}`));
}

/** 一个被指名的 artifact 是否落在本任务 delta 内（AC2/AC3 的判定核）。
 *  ⛔ **不猜目录前缀**：`checker-mutation-check.ts` 出在日志里只有 basename，把 `plugin/scripts/` 当成
 *  前缀补上去正是 `gap-suite-failure-attribution-third-party-layout` 那个缺陷的成因（按本仓库布局写死
 *  判据）。改为**按名字判**，由 delta 侧提供目录：
 *    ① token 自带路径分隔符 ⇒ 整条路径相等，或同目录同 stem 的扩展名孪生（`.sh`↔`.ts`）。
 *    ② token 是裸名 ⇒ delta 里任一文件的 basename 相等，或同 stem（覆盖 `STATIC_CHECK_FAILED` 点名的
 *       checker 名——那是 checker 文件的 stem，不带扩展名）。 */
export function namedArtifactHitsDelta(artifact: string, deltaPaths: string[]): boolean {
  const art = normalizeRel(String(artifact ?? "").trim());
  if (!art) return false;
  const deltas = deltaPaths.map((d) => normalizeRel(String(d ?? ""))).filter(Boolean);
  const artStem = artifactStem(art);
  if (art.includes("/")) {
    const variants = artifactExtVariants(art);
    return deltas.some((d) => d === art || variants.includes(d));
  }
  return deltas.some((d) => path.posix.basename(d) === art || artifactStem(d) === artStem);
}

/** 读任务 `## Touches`（repo-relative 路径列表，normalizeRel）。任务文件缺失 / 无 Touches 段 ⇒ null
 *  （读不懂 ≠ 空 Touches——硬规则 3b；「查过且为空」与「没查成」分开）。 */
export function taskTouches(root: string, task: string): string[] | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, "tasks", `${task}.md`), "utf8");
  } catch {
    return null;
  }
  const sec = extractSection(text, "Touches");
  if (!sec) return null;
  return parseTouchEntriesWithTags(sec)
    .map((e) => e.path)
    .filter(Boolean)
    .map((p) => normalizeRel(String(p)));
}

/** 读任务分支的实际 diff（`git diff --name-only HEAD...task/<id>`——三点差 = 该分支【自己】相对 merge-base
 *  的净变更，⛔ 不含 develop 侧推进）。git 失败 / 分支不存在 ⇒ null（读不懂 ≠ 空 diff）。 */
export function taskDeltaFiles(root: string, task: string): string[] | null {
  // ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): these
  // paths are unioned with the task's `## Touches` and judged for overlap; a C-quoted non-ASCII path
  // would never match its Touches entry, so a real out-of-Touches write could read as clean.
  const r = spawnSync("git", ["-C", root, "-c", "core.quotepath=false", "diff", "--name-only", `HEAD...task/${task}`], { encoding: "utf8" });
  if (r.status !== 0 || r.error) return null;
  return String(r.stdout ?? "").split("\n").map((s) => s.trim()).filter(Boolean).map(normalizeRel);
}

/** 信号1 的 delta 并集：Touches（必需，读不懂 ⇒ null ⇒ unknown）+ 实际 diff（best-effort，git 失败只用
 *  Touches——单测 makeRoot 非 git 根也照常判定）。 */
export function computeDeltaPaths(root: string, task: string): string[] | null {
  const touches = taskTouches(root, task);
  if (touches === null) return null;
  const diff = taskDeltaFiles(root, task);
  const set = new Set(touches);
  for (const p of diff ?? []) set.add(p);
  return [...set];
}

/** 解析一个测试文件的【直接 import】为 repo-relative 源文件路径（一跳）。只解析相对说明符
 *  （`./x` / `../x`）；裸说明符（node_modules / `node:` / 绝对）跳过。读文件失败 ⇒ null（读不懂 ≠ 空 import）。 */
export function directImportRels(root: string, testFileRel: string): string[] | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, testFileRel), "utf8");
  } catch {
    return null;
  }
  const dir = path.posix.dirname(normalizeRel(testFileRel));
  const rels = new Set<string>();
  // `import … from "spec"` / `import "spec"` / `export … from "spec"`——相对说明符才是一跳源文件。
  const re = /(?:^|\n)[ \t]*(?:import|export)[ \t]+(?:[^'"`\n]*?[ \t]+from[ \t]+)?["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const spec = m[1];
    if (!spec.startsWith(".")) continue;
    const resolved = normalizeRel(path.posix.join(dir, spec));
    if (resolved) rels.add(resolved);
  }
  return [...rels];
}

/** 一条 import 是否命中 delta 任一文件：精确相等；无扩展名补 `.ts/.mjs/.js/.tsx/.jsx`；`.js(.x)` 补
 *  `.ts(.x)` 变体（TS-ESM 里 `from "./x.js"` 映射到 `x.ts`）。 */
function importHitsDelta(importRel: string, deltaSet: Set<string>): boolean {
  const base = normalizeRel(importRel);
  const ext = path.posix.extname(base);
  const candidates = [base];
  if (!ext) {
    for (const e of [".ts", ".mjs", ".js", ".tsx", ".jsx"]) candidates.push(base + e);
  } else if (ext === ".js" || ext === ".jsx") {
    candidates.push(base.slice(0, -ext.length) + (ext === ".js" ? ".ts" : ".tsx"));
  }
  return candidates.some((c) => deltaSet.has(c));
}

/** 信号1 纯判定：失败测试文件是否在本任务 delta 里；不在，再查一跳导入是否与本任务改动文件相交。
 *  delta 读不懂 ⇒ unknown；测试文件读不懂（import 解析失败）且不在 delta ⇒ unknown（⛔ 与「无关」同形）。 */
export function classifyDeltaRelatedness(
  failingTestRel: string | null,
  deltaPaths: string[] | null,
  importRels: string[] | null,
): { verdict: RelatednessVerdict; reason: string } {
  if (deltaPaths === null) {
    return { verdict: "unknown", reason: "unable to determine this task's Touches/diff (delta unreadable)" };
  }
  const rel = failingTestRel ? normalizeRel(String(failingTestRel)) : null;
  if (!rel) {
    return { verdict: "unknown", reason: "no failing test file resolved" };
  }
  const deltaSet = new Set(deltaPaths.map(normalizeRel));
  if (deltaSet.has(rel)) {
    return { verdict: "related", reason: "the failing test file itself is in this task's Touches/diff" };
  }
  if (importRels === null) {
    return { verdict: "unknown", reason: "unable to read the failing test's direct imports (one-hop check unavailable)" };
  }
  if (importRels.some((imp) => importHitsDelta(imp, deltaSet))) {
    return { verdict: "related", reason: "the failing test directly imports a file this task's delta touches (one-hop)" };
  }
  return { verdict: "unrelated", reason: "the failing test file is not in this task's Touches/diff, and its direct imports do not intersect this task's delta (one-hop check)" };
}

/** 信号2 纯判定：失败测试文件是否 `@load-sensitive` 标注（复用 known-load-sensitive.ts 的注解解析）。
 *  读文件失败 ⇒ unknown（⛔ 与「未标注」同形）。 */
export function classifyLoadSensitive(root: string, failingTestRel: string): RelatednessVerdict {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, failingTestRel), "utf8");
  } catch {
    return "unknown";
  }
  return parseLoadSensitiveAnnotation(text) !== null ? "load-sensitive" : "not-annotated";
}

/** 对一个失败测试文件产出两条信号（delta 相关性 + load-sensitive 注册表命中）。 */
export function relatednessSignalsFor(root: string, task: string, failingTestRels: string[]): RelatednessSignal[] {
  const delta = computeDeltaPaths(root, task);
  const signals: RelatednessSignal[] = [];
  for (const rel of failingTestRels) {
    const d = classifyDeltaRelatedness(rel, delta, delta === null ? null : directImportRels(root, rel));
    signals.push({ signal: "delta-relatedness", failingTest: rel, verdict: d.verdict, reason: d.reason });
    const l = classifyLoadSensitive(root, rel);
    signals.push({
      signal: "load-sensitive",
      failingTest: rel,
      verdict: l,
      reason: l === "load-sensitive" ? "declared @load-sensitive" : l === "not-annotated" ? "no @load-sensitive declaration" : "unable to read the test file",
    });
  }
  return signals;
}

/** 把信号列表拼成续做提示文本。措辞明确「这不是结论，是提示，请重跑验证」，⛔ 不含「跳过/无需检查」等
 *  可被误读为自动放行的措辞（AC4）。
 *
 *  gap-prompt-string-assert-seven-rules-disposition：
 *  · `formatRelatednessNote-1` = **remove**（并入 `-2`）。原来表头写 `(mechanical, not a verdict — verify
 *    before acting)`，与表尾那句是**同一条规则**（「把这块标成非结论」）在两处复述——不是两条可各自违反
 *    的规则。合并后只由表尾承载，表头只留 `(mechanical)`。
 *  · `formatRelatednessNote-2` = **keep**：措辞给的是**给 agent 的解读约束**，机器判不了 agent 怎么读。
 *    它**不是自动放行的依据**这一点由代码保证且可判：豁免判定 `judgeRetryExemption` 只读 delta 相关性 +
 *    断言签名跨任务复发（耐久载体），⛔ 不读这段提示文本 ⇒ 一条 UNRELATED 提示本身永不免除重试计数
 *    （行为守卫见 `worker-driver.test.mjs` 的 `formatRelatednessNote-2` 组）。 */
export function formatRelatednessNote(signals: RelatednessSignal[]): string {
  if (signals.length === 0) return "";
  const lines = signals.map((s) => {
    if (s.signal === "delta-relatedness") {
      const v = s.verdict === "related" ? "RELATED" : s.verdict === "unrelated" ? "UNRELATED" : "UNKNOWN";
      return `  - ${s.failingTest}: delta-relatedness = ${v} (${s.reason})`;
    }
    const v = s.verdict === "load-sensitive" ? "registered @load-sensitive" : s.verdict === "not-annotated" ? "not @load-sensitive-annotated" : "UNKNOWN";
    return `  - ${s.failingTest}: load-sensitive registry = ${v}`;
  });
  return [
    "delta-relatedness check (mechanical):",
    ...lines,
    "This is a hint, not a conclusion: it does not prove the failure is unrelated to this task. Re-run the suite once to verify before assuming it is environmental; if it reproduces, treat it as a real finding regardless of this note.",
  ].join("\n");
}

/** 续做 prompt 的 delta-relatedness 提示（只在 suite 红时触发，放 continueSuiteLogNote 旁）。取最近一条
 *  带 suiteLog 的尝试，读其 suite 日志提取失败测试，对每个失败测试产出两条信号。无 suite 红 / 读不出
 *  失败测试 ⇒ 空串（不伪造——与 continueSuiteLogNote 同向）。 */
export function continueRelatednessNote(root: string, task: string, attempts: ExitedNotLandedAttempt[]): string {
  const signals = relatednessSignalsFromAttempts(root, task, attempts);
  return signals === null ? "" : formatRelatednessNote(signals);
}

/** 续做 prompt 的 delta-relatedness 信号的【唯一读取点】（两条渲染共用）：最近一条带 suiteLog 的尝试 →
 *  失败测试文件 → 两条信号。无 suite 红 / 读不出失败测试 ⇒ null（⛔ 不伪造「无信号」）。 */
function relatednessSignalsFromAttempts(root: string, task: string, attempts: ExitedNotLandedAttempt[]): RelatednessSignal[] | null {
  let suiteLogPath: string | null = null;
  for (let i = (attempts ?? []).length - 1; i >= 0; i -= 1) {
    if (attempts[i].suiteLog) { suiteLogPath = attempts[i].suiteLog; break; }
  }
  if (!suiteLogPath) return null;
  let logText: string;
  try {
    logText = fs.readFileSync(suiteLogPath, "utf8");
  } catch {
    return null;
  }
  const failing = failingTestFilesFromSuiteLog(logText, root);
  if (failing.length === 0) return null;
  return relatednessSignalsFor(root, task, failing);
}

/** 紧凑 relatedness 渲染（PROMPT-COMPACT）：信号【verdict】是证据，原始逐文件长判词是有界摘要——超量时
 *  截断并如实计数（`+N more`），⛔ 不静默丢弃、⛔ 不改判定。 */
function compactRelatednessNote(root: string, task: string, attempts: ExitedNotLandedAttempt[]): string {
  const signals = relatednessSignalsFromAttempts(root, task, attempts);
  if (signals === null) return "";
  const MAX_RELATEDNESS_FILES = 5;
  const byFile = new Map<string, RelatednessSignal[]>();
  for (const s of signals) {
    const key = s.failingTest ?? "(unknown)";
    const list = byFile.get(key) ?? [];
    list.push(s);
    byFile.set(key, list);
  }
  const entries = [...byFile.entries()];
  const shown = entries.slice(0, MAX_RELATEDNESS_FILES).map(([file, sigs]) => {
    const verdicts = sigs.map((s) => `${s.signal === "delta-relatedness" ? "delta" : "load"}=${s.verdict}`).join(",");
    return `${file} (${verdicts})`;
  });
  const more = entries.length > MAX_RELATEDNESS_FILES ? `; +${entries.length - MAX_RELATEDNESS_FILES} more failing file(s) — see the suite log` : "";
  return `mechanical hint, NOT a conclusion (re-run the suite and treat a reproduction as a real finding regardless): ${shown.join("; ")}${more}`;
}

// ── 重试上限豁免判定（gap-retry-cap-flip-conflates-own-defect-with-unrelated-flaky）─────────────────
// 根因：driver-filters.ts RETRY_CAP_DEFAULT=3 的 markNeedsHuman 机械翻转不看 suite red 命中的失败测试
// 文件是否落在该任务 `## Touches` 声明范围内——任务自身改动引入的真缺陷、与任务无关的既有测试基础设施
// flaky，消耗同一份 3 次重试预算（48h 复盘：26 次 needs-human 里 ~8-9 次真实断言是同一条 probe 饿死，
// 与各自任务改动无关）。本段补一条【纯结构性判定、不调 LLM】的归因，在 onWorkerFinished 决定「本次
// exited-not-landed 是否计入该任务自身重试计数」：
//   ① 失败测试文件集合（suite log 提取）与该任务 Touches/diff 做交集——任一命中 ⇒ 任务自身缺陷，照常计数。
//   ② 断言签名（suite log 的 `AssertionError …: msg` 归一化）跨任务复发——近期窗口内 ≥2 个不同任务命中
//     同一签名 ⇒ 已知反复出现的既有 flaky。
//   ③ ①全无关 ∧ ②复发 ⇒ 本次不计入重试计数（继续重派，⛔ 不是无条件豁免）；否则照常计数。
// 三态可区分（硬规则 3b/AC5）：unrelated-flaky-exempt / own-defect-counted / insufficient-data-fallback
// ——「判不出」与「判为无关」绝不共用同一取值。⛔ 只减重试计数，不改 markNeedsHuman 的止损语义：任务
// 自身缺陷照旧在第 3 次翻转 needs-human（AC2 负控制）。

/** 重试豁免 verdict。own-defect-counted 与 insufficient-data-fallback 都【照常计数】，但后者表示
 *  「读不懂/数据不足」而非「判定为任务自身缺陷」——两态在记录里必须可区分（硬规则 3b）。
 *
 *  `static-phase-attributed`（gap-suite-red-attribution-blind-to-static-phase）：suite 死在【静态相位】、
 *  日志里没有失败测试行，但静态相位的失败信号（`STATIC_CHECK_FAILED` 点名的 checker / 失败块指名的
 *  文件）落在本任务 Touches/diff 内 ⇒ 这是一条**本任务可修的实现缺陷**，⛔ 不得再落
 *  `insufficient-data-fallback`（那会把可修缺陷报成「infra/contract suspected, not an implementable
 *  defect」并推向 needs-human）。与 own-defect-counted 分开取值：成因不同，记录里必须能区分。 */
export type RetryExemptionVerdict =
  | "unrelated-flaky-exempt"
  | "own-defect-counted"
  | "insufficient-data-fallback"
  | "static-phase-attributed"
  // gap-park-reason-mislabels-ac-precheck-as-suite-red：AC 未全勾短路（worker exit 0 但未 spawn 机械
  // fan-in）也产出一条【没有 mechanical_fan_in】的 outcome。旧实现让它与「fan-in 跑过但归因不出」同形
  // （都落 insufficient-data-fallback）⇒ 下游当成「suite 红但归因不出」⇒ 两轮即 stop-terminal，停派注记
  // 写「suite 红归因不出」，而真因是 AC 未勾选、没有 suite 跑过（硬规则 3b：读不懂/另一成因不得与已知
  // 成因共用取值）。⇒ 独立 verdict，走既有 count-and-retry 路径（⛔ 不进 stop-terminal）。
  | "ac-not-checked-shortcircuit"
  // gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable：suite 红，日志里归因不出任何
  // 失败测试文件（本相位的形态），但本轮 per-run cgroup 证据（suite-memory-evidence-<runId>.json）显示
  // `oom_kill>0` ⇒ 真因是 OOM（范围/环境），不是「基建/契约疑似」。⛔ 与 insufficient-data-fallback
  // 分开取值：后者会被下游 stop-terminal 判成「基建疑似」并停派，而这条有确凿读数（峰值/上限/相位）。
  | "suite-oom"
  // gap-suite-refusal-counts-as-retryable-red：suite 被资源闸**拒绝**（runner 写了 `SUITE-NOT-RUN
  // branch=<name>`，一条测试也没跑）⇒ 这是**基建事件**，不是任务缺陷。旧实现把它硬编码成
  // `outcome:"red"`（failSuite）⇒ 落到 own-defect-counted ⇒ 计入重试预算 ⇒ 3 次后机械翻 needs-human
  // （实测：`gap-ci-runner-container-memory-cpu-swap-limits` 因此白等 306 分钟）。本臂**不计数、
  // 不翻 needs-human**；⛔ 分支名读不出时不得落到本取值（fail-closed，硬规则 3b）。
  | "infra-refused-exempt"
  // 2026-12-14 fan-in 失败风暴（P0-2）：suite 日志**一个字节都没有** ⇒ 这一轮没有任何测试输出，
  // 「跑没跑/被谁挡住」都不可判。旧实现落 insufficient-data-fallback ⇒ 与「跑过且归因不出」同形 ⇒
  // 消耗重试预算；两轮之后 stop-terminal，判词还写着「重试不可能改变结果」——依据是两份空日志的
  // SHA-256 相等（e3b0c442… 就是 SHA('')，零信息）。空日志是「未评估」，不是「已判定」。
  | "suite-never-ran-exempt"
  // 2026-12-14 fan-in 失败风暴（P1-5）：`step=validated-candidate-stale` = develop 在 suite 期间前进，
  // 旧验证作废、必须重建重跑。这是**并发调度竞态**（不是任务的实现缺陷）。旧实现落 own-defect-counted
  // ⇒ 3 轮上限 ⇒ 把 suite 绿了 3 次的任务（14040 passed / 0 failed）机械翻成 needs-human。
  | "infra-race-exempt";

/** 该 verdict 是否**不计入**任务自身的连续失败重试预算（单一真相源：`normalizeWorkerOutcome`
 *  与测试都读它，⛔ 不在调用点各写一份 verdict 比较）。
 *
 *  四臂都不计数、都不翻 needs-human，但成因不同：`unrelated-flaky-exempt` = 失败与本任务无关且跨任务
 *  复发；`infra-refused-exempt` = suite **根本没跑**（被资源闸拒绝，基建事件）；
 *  `suite-never-ran-exempt` = suite 日志为空（没有测试输出，未评估）；`infra-race-exempt` =
 *  develop 在验证窗口内前进（调度竞态，需要重建重跑而非修实现）。 */
export function retryExemptionDoesNotCount(verdict: RetryExemptionVerdict): boolean {
  return verdict === "unrelated-flaky-exempt"
    || verdict === "infra-refused-exempt"
    || verdict === "suite-never-ran-exempt"
    || verdict === "infra-race-exempt";
}

/** 一次 exited-not-landed 的重试豁免判定结果（可扩展输出，⛔ 不重写接线）。 */
export interface RetryExemptionJudgment {
  verdict: RetryExemptionVerdict;
  reason: string;
  /** 本次 suite red 的失败测试文件（repo-relative）。 */
  failingTestFiles: string[];
  /** 本次 suite log 提取的归一化断言签名。 */
  signatures: string[];
  /** 窗口内命中同一签名的【其它】不同任务 id（豁免时非空；非豁免 = []）。 */
  recurredTasks: string[];
  /** 本次 suite 日志里解析器识别出的失败行数 N。⛔ 与 failingTestFiles 分开记：`0 of N` 才是
   *  「日志里有 N 行失败、一行也没归因出」的证据；N=0 则说明日志里连失败行形态都没有。
   *  两者在旧实现里同形（都只说「提取不出」）⇒ 判词曾写成「没有 worker 能修的东西」（硬规则 3b）。 */
  suiteFailingLines?: number;
  /** 解析器读不懂的 token（伪阶段名 / 句子碎片，原样留证）。 */
  suiteUnclassified?: string[];
  /** 解析器识别出的伪阶段名 token（`lint` / `typecheck`——它们不是测试文件）。 */
  suitePseudoStages?: string[];
  /** 本次 suite 红是不是【静态相位】红（`STATIC_CHECK_FAILED` / `# suite red static-check`）。缺省
   *  undefined = 没走到该分支（⛔ 与 false 区分：false = 读过、不是静态相位）。 */
  staticPhaseRed?: boolean;
  /** 静态相位点名的 checker 名（`STATIC_CHECK_FAILED: <name>`）。 */
  staticPhaseCheckers?: string[];
  /** 静态相位失败块指名的 artifact token（原样留证）。 */
  staticPhaseNamedFiles?: string[];
}

/** 近期窗口缺省：48h（与提案 48h needs-human 复盘同窗）。非新设数值阈值——只是「近期」的操作化，与
 *  flaky 复发语义一致（两周前的 flaky 不算「已知反复出现」）；测试缝可覆盖。 */
export const RETRY_EXEMPTION_WINDOW_MS_DEFAULT = 48 * 3600 * 1000;


/** 从 suite 日志提取归一化断言签名（`AssertionError [ERR_ASSERTION]: msg` / `AssertionError: msg`）。
 *  归一化 = trim + 折叠内部空白 + **易变量折占位**（唯一正本点 `normalizeAssertionSignature`——所有
 *  消费者都经由本函数拿到**已归一化**的签名，⛔ 不存在第二份「哪些字符算易变量」的清单）。
 *  读不出 ⇒ []（不伪造），fail-closed 朝「不复返、照常计数」，硬规则 3b。 */
export function assertionSignaturesFromSuiteLog(logText: string): string[] {
  const out: string[] = [];
  for (const raw of String(logText ?? "").split("\n")) {
    const m = /AssertionError(?:\s*\[[^\]]*\])?:\s*(.+)$/.exec(raw);
    if (!m) continue;
    const sig = normalizeAssertionSignature(m[1]);
    // 退化签名（折叠后**除占位符外**一个字母都不剩，如 `1 !== 2` ⇒ `<n> !== <n>`）不当作身份：它在
    // 不同缺陷间恒等 ⇒ 留下它等于制造假豁免。⚠️ 判据必须先把占位符形态**泛型**剥掉再找字母——
    // `<n>` 自己含字母 `n`，不剥就会把退化签名误判成合格（本轮实测踩到过）。
    if (!sig || !/\p{L}/u.test(sig.replace(/<[a-z]+>/g, ""))) continue;
    if (!out.includes(sig)) out.push(sig);
  }
  return out;
}

// ── gap-fan-in-suite-red-no-in-round-rerun-of-red-files：只读仪器（按失败测试文件聚合）──────────────
// 用途：把「少数脆弱文件在数天内反复红、每次换一个受害任务」这个形态变成一份可排序的清单（redRounds
// 降序），据此决定该修哪个文件。⛔ 它是**只读观测面**，不参与任何控制流（不是判据输入、不拦截 fan-in）；
// 数据源是唯一的耐久台账 `.quay/worker-outcome.jsonl`（suite 尝试日志会在落地时被删，台账不会）。
//
// ⛔ 产品代码零项目知识：本仪器不分「已知脆弱族」——它只如实聚合台账里被点名过的文件（那条按族分名单
// 的路 2026-09-03 已被人裁定取消，被取消任务的 id 见本任务 ## Proposal 的 dedup-ref 段）。
// 三态（硬规则 3b）：`evaluated:true` 的文件进 rows；`evaluated:false` 的轮次单独计进
// `notEvaluatedRounds`（那是「suite 红但解析不出失败文件」，⛔ 不与 redRounds 混计）；`failedTestFiles`
// 为 null（suite 从未红 ⇒ 不适用）的记录两边都不进。台账缺失/坏行 ⇒ 跳过（⛔ 不伪造）。
/** 一条失败测试文件的跨任务聚合读数。 */
export interface RerunFlakeRow {
  file: string;
  /** 被点名为失败文件的轮次数。 */
  redRounds: number;
  /** 波及的不同任务（首次出现序）。 */
  tasks: string[];
  /** 首红 / 末红（台账记录的 ts；取字典序 min/max —— ISO-8601 ⇒ 与时间序一致）。 */
  firstRedTs: string;
  lastRedTs: string;
  /** 其中【本轮内重跑转绿】的轮次数——真正的 flake 证据（该文件在同一棵合并树上红转绿过）。 */
  rerunGreenRounds: number;
}

/** 按失败测试文件聚合 fan-in 的 suite 红记录（只读）。返回 rows 按 redRounds 降序（同数按文件名升序）。 */
export function aggregateRerunFlakes(root: string): {
  rows: RerunFlakeRow[];
  notEvaluatedRounds: number;
  scannedRounds: number;
} {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, WORKER_OUTCOME_REL), "utf8");
  } catch {
    return { rows: [], notEvaluatedRounds: 0, scannedRounds: 0 };
  }
  const acc = new Map<string, RerunFlakeRow>();
  let notEvaluatedRounds = 0;
  let scannedRounds = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec: { task?: unknown; ts?: unknown; mechanical_fan_in?: unknown };
    try {
      rec = JSON.parse(trimmed);
    } catch {
      continue; // 坏行 ⇒ 跳过（⛔ 不伪造成一条读数）
    }
    if (!rec || typeof rec !== "object") continue;
    const mfi = rec.mechanical_fan_in as { failedTestFiles?: unknown; rerun?: unknown } | undefined;
    if (!mfi || typeof mfi !== "object") continue;
    const ftf = mfi.failedTestFiles as { evaluated?: unknown; files?: unknown } | undefined;
    if (!ftf || typeof ftf !== "object") continue; // suite 从未红 ⇒ 不适用（⛔ 不进口径）
    scannedRounds += 1;
    const files = Array.isArray(ftf.files) ? ftf.files.filter((f): f is string => typeof f === "string" && f !== "") : [];
    if (ftf.evaluated !== true || files.length === 0) {
      notEvaluatedRounds += 1;
      continue;
    }
    const task = typeof rec.task === "string" ? rec.task : "";
    const ts = typeof rec.ts === "string" ? rec.ts : "";
    const rerunGreen = (mfi.rerun as { state?: unknown } | undefined)?.state === "rerun-green";
    for (const file of files) {
      const row = acc.get(file) ?? { file, redRounds: 0, tasks: [], firstRedTs: ts, lastRedTs: ts, rerunGreenRounds: 0 };
      row.redRounds += 1;
      if (task && !row.tasks.includes(task)) row.tasks.push(task);
      if (ts && (row.firstRedTs === "" || ts < row.firstRedTs)) row.firstRedTs = ts;
      if (ts && (row.lastRedTs === "" || ts > row.lastRedTs)) row.lastRedTs = ts;
      if (rerunGreen) row.rerunGreenRounds += 1;
      acc.set(file, row);
    }
  }
  const rows = [...acc.values()].sort((a, b) => b.redRounds - a.redRounds || a.file.localeCompare(b.file));
  return { rows, notEvaluatedRounds, scannedRounds };
}

// ── 语义兜底路径遥测：尝试台账（写侧）+ 只读报告（读侧）────────────────────────────────────────────
// gap-fan-in-execute-semantic-fallback-telemetry-blind 的落地。背景（任务体 ## Finding）：机械 fan-in
// 的结果落在 worker-outcome.jsonl 的 `mechanical_fan_in`；而【语义兜底路径】——机械失败后由
// `plugin/workflows/fan-in-execute.js` 接手——只在【落地成功】时经其 step 5.5b 往
// .quay/gate-events.jsonl 写一条 actor=quay-fan-in-workflow 的 `complete` 事件。此前两个缺口：
//   ① 【没有查询面】把这条既有信号读成「语义兜底跑过几次 / 结果如何」——答案在载体里，但没人问得出
//      （审计据此报「unknowable」，见任务体 ## Finding）；
//   ② 【跑了但没落地】的尝试（suite 红 / ff 失败 / 插件根非法）在【任何】载体上都不留痕。
// 本段补两件事：写侧（workflow 在开始/结束时各记一条到 fan-in-semantic-fallback.jsonl）+ 读侧
// （把新台账与既有 gate-events 信号 join 成单一读数）。
//
// ⛔ 本段【不】给 `MechanicalFanInResult.outcome` 加"语义"取值：那个类型描述的是【机械路径】的结果，
// 语义兜底不是机械结果的一个取值（硬规则 8：命名不复用；两条路径各有各的载体）。
//
// ⚠️ 本段【可执行位置】的字面量刻意不含被退役 workflow 的文件名：退役防回归检查器
// `fan-in-workflow-retirement-check.ts` 扫的是可执行载体【代码位置】的字面量，双副本删净后任何存活
// 引用都会 RED。actor 用 "quay-fan-in-workflow"（生产载体里的既有取值，机械路径是 "quay-driver"），
// 台账名用 fan-in-semantic-fallback——两者都不匹配该检查器的位置正则。

/** 语义兜底尝试台账（repo-relative；gitignored 运行时状态，worker-outcome.jsonl 同族）。 */
export const SEMANTIC_FALLBACK_LEDGER_REL = ".quay/fan-in-semantic-fallback.jsonl";

/** 语义兜底 workflow 写 `complete` GateEvent 时用的 actor（既有生产取值；机械路径是 "quay-driver"）。 */
export const SEMANTIC_FALLBACK_GATE_ACTOR = "quay-fan-in-workflow";

/** 一次尝试的两个时刻：start = 接管开始（有此条即「跑过」）；end = 有了结果。 */
export type SemanticFallbackPhase = "start" | "end";

/** 语义兜底的结局词表。⛔ 与 MechanicalFanInResult 的 `"landed" | "red"` 分开——那是机械路径的词表。 */
export type SemanticFallbackOutcome = "landed" | "red" | "aborted";

export interface SemanticFallbackRecord {
  ts: string;
  task: string;
  runId: string | null;
  phase: SemanticFallbackPhase;
  /** phase=end 时非 null；phase=start 时恒 null（「开始」没有结果可报）。 */
  outcome: SemanticFallbackOutcome | null;
  reason: string | null;
  actor: string;
}

/** 追加一条语义兜底尝试记录到 <root>/.quay/fan-in-semantic-fallback.jsonl（与 appendOutcomeToFile
 *  同款：mkdir + appendFileSync，⛔ 不重写整文件、不手搓 JSON 落盘）。 */
export function appendSemanticFallbackRecord(root: string, rec: SemanticFallbackRecord): string {
  const file = path.join(root, SEMANTIC_FALLBACK_LEDGER_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(rec) + "\n", "utf8");
  return file;
}

export interface SemanticFallbackLanding {
  task: string;
  ts: string;
  id: string | null;
}

export interface SemanticFallbackReport {
  /** false ⇒ 两个载体都读不到 ⇒ 真·unknowable（硬规则 3b：⛔ 不与「查过且为零」同形）。 */
  evaluated: boolean;
  ledgerPresent: boolean;
  gateEventsPresent: boolean;
  /** phase=start 条数 = 语义兜底接管次数。 */
  attempts: number;
  /** phase=end 条数 = 记了结果的次数。 */
  completions: number;
  /** distinct runId 数（runId 缺失的行各计一次，⛔ 不把若干缺 id 的行折成同一个）。 */
  runs: number;
  landings: number;
  reds: number;
  aborted: number;
  /** start 无配对 end 的条数——「跑过、结果未记」；⛔ 不等价于「未落地」（可能仍在飞）。 */
  unfinished: number;
  firstTs: string | null;
  lastTs: string | null;
  tasks: string[];
  /** 既有生产载体（.quay/gate-events.jsonl）里 actor=SEMANTIC_FALLBACK_GATE_ACTOR 的 complete 落地——
   *  这是**新台账建立之前**就已存在的真实证据面（backfill 的替代：读侧 join，⛔ 不伪造台账条目）。 */
  gateEventLandings: SemanticFallbackLanding[];
}

/** 只读：把语义兜底新台账 join 既有 gate-events 信号，回答「语义兜底跑过几次、结果如何」。
 *  ⛔ 不写任何文件、不参与控制流。 */
export function aggregateSemanticFallback(root: string): SemanticFallbackReport {
  const ledgerFile = path.join(root, SEMANTIC_FALLBACK_LEDGER_REL);
  const gateFile = path.join(root, ".quay", "gate-events.jsonl");
  const ledgerPresent = fs.existsSync(ledgerFile);
  const gateEventsPresent = fs.existsSync(gateFile);
  const report: SemanticFallbackReport = {
    evaluated: ledgerPresent || gateEventsPresent,
    ledgerPresent,
    gateEventsPresent,
    attempts: 0,
    completions: 0,
    runs: 0,
    landings: 0,
    reds: 0,
    aborted: 0,
    unfinished: 0,
    firstTs: null,
    lastTs: null,
    tasks: [],
    gateEventLandings: [],
  };

  if (ledgerPresent) {
    let text: string | null = null;
    try {
      text = fs.readFileSync(ledgerFile, "utf8");
    } catch {
      text = null; // 存在但读不动 ⇒ 该载体本轮不可判（⛔ 不折成 0 条）
    }
    if (text != null) {
      const started = new Set<string>();
      const ended = new Set<string>();
      let anonStart = 0;
      let anonEnd = 0;
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let rec: { ts?: unknown; task?: unknown; runId?: unknown; phase?: unknown; outcome?: unknown };
        try {
          rec = JSON.parse(trimmed);
        } catch {
          continue; // 坏行 ⇒ 跳过（⛔ 不伪造成一条读数）
        }
        if (!rec || typeof rec !== "object") continue;
        const phase = rec.phase;
        if (phase !== "start" && phase !== "end") continue; // 读不懂的行不进任何计数
        const ts = typeof rec.ts === "string" ? rec.ts : null;
        const task = typeof rec.task === "string" ? rec.task : null;
        const rid = typeof rec.runId === "string" && rec.runId !== "" ? rec.runId : null;
        if (ts) {
          if (report.firstTs === null || ts < report.firstTs) report.firstTs = ts;
          if (report.lastTs === null || ts > report.lastTs) report.lastTs = ts;
        }
        if (task && !report.tasks.includes(task)) report.tasks.push(task);
        if (phase === "start") {
          report.attempts += 1;
          if (rid) started.add(rid);
          else anonStart += 1;
        } else {
          report.completions += 1;
          if (rid) ended.add(rid);
          else anonEnd += 1;
          if (rec.outcome === "landed") report.landings += 1;
          else if (rec.outcome === "red") report.reds += 1;
          else if (rec.outcome === "aborted") report.aborted += 1;
        }
      }
      const paired = new Set<string>(started);
      for (const r of ended) paired.add(r);
      report.runs = paired.size + Math.max(anonStart, anonEnd);
      let unpaired = Math.max(0, anonStart - anonEnd);
      for (const r of started) if (!ended.has(r)) unpaired += 1;
      report.unfinished = unpaired;
    }
  }

  if (gateEventsPresent) {
    let text: string | null = null;
    try {
      text = fs.readFileSync(gateFile, "utf8");
    } catch {
      text = null;
    }
    if (text != null) {
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let rec: { gate?: unknown; actor?: unknown; item_id?: unknown; pipeline_id?: unknown; timestamp?: unknown; id?: unknown };
        try {
          rec = JSON.parse(trimmed);
        } catch {
          continue;
        }
        if (!rec || typeof rec !== "object") continue;
        if (rec.gate !== "complete" || rec.actor !== SEMANTIC_FALLBACK_GATE_ACTOR) continue;
        const task = typeof rec.item_id === "string" ? rec.item_id : typeof rec.pipeline_id === "string" ? rec.pipeline_id : "";
        report.gateEventLandings.push({
          task,
          ts: typeof rec.timestamp === "string" ? rec.timestamp : "",
          id: typeof rec.id === "string" ? rec.id : null,
        });
      }
    }
  }

  return report;
}

/** 窗口内全部 suite-red exited-not-landed 尝试（跨任务，⛔ 非 per-task）。读 WORKER_OUTCOME_REL 一次，
 *  对每条 final_state=exited-not-landed ∧ mechanical_fan_in.step=suite ∧ ts 落在 [nowMs-windowMs, nowMs]
 *  的记录，投影出 (taskId, ts, suiteLog 绝对路径, 写入时留存的签名)。读失败 / 无记录 ⇒ []（读不懂 ≠
 *  无失败——空清单与「无记录」同形，豁免判定据此保守回退，⛔ 不伪造成「无复发」）。
 *
 *  `suiteSignatures` / `suiteSignaturesRecorded` 是**耐久证据面**（gap-unrelated-suite-red-exemption-
 *  unreachable）：签名由 `withRecordedSuiteSignatures` 在**写这条记录的那一刻**从 suite 日志抽出并落盘，
 *  复发判定此后只消费这里，⛔ 不再事后 `readFileSync(mfi.suiteLog)`——那些日志在任务落地时会被
 *  `pruneTaskSuiteLogs` 删掉（`worker-fan-in.ts:1628`），事后读它等于让判词取决于无关第三方任务的存活。
 *  三态可区分（硬规则 3b）：
 *    - `suiteSignaturesRecorded=true`  ∧ 数组（可能是 `[]`）⇒ 读了、这是当时的签名全集
 *    - `suiteSignaturesRecorded=false` ∧ `null` ⇒ 这条记录**没留下**证据（旧记录无该字段 / 写入时日志读不出）
 *    - 两者对复发判定同义（不贡献证据），但记录面可区分「查过没有」与「没查成」。
 *
 *  `suiteFailingFiles` / `suiteFailingFilesRecorded` 是同款的【文件级】证据面（gap-stop-terminal-reason-
 *  hardcodes-attributed-none-to-a-file）：取 fan-in 在写记录那一刻落下的 `mechanical_fan_in.failedTestFiles`
 *  （`evaluated===true` 的 `files`）。签名取不到时（整文件死掉的红——日志里没有 `AssertionError` 行）
 *  复发判定回退到【失败文件】为身份，消费这里；⛔ 同样不事后读日志。 */
export interface SuiteRedAttempt {
  taskId: string;
  ts: string;
  suiteLog: string | null;
  suiteSignatures: string[] | null;
  suiteSignaturesRecorded: boolean;
  /** 该轮记录的失败测试文件；`null` = 没留下文件清单（旧记录 / 未评估）。 */
  suiteFailingFiles: string[] | null;
  suiteFailingFilesRecorded: boolean;
}

export function suiteRedAttemptsInWindow(
  root: string,
  windowMs: number,
  nowMs: number = Date.now(),
): SuiteRedAttempt[] {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, WORKER_OUTCOME_REL), "utf8");
  } catch {
    return [];
  }
  const floor = nowMs - windowMs;
  const out: SuiteRedAttempt[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec: { task?: unknown; final_state?: unknown; ts?: unknown; mechanical_fan_in?: unknown };
    try {
      rec = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (rec.final_state !== "exited-not-landed") continue;
    if (typeof rec.ts !== "string" || typeof rec.task !== "string") continue;
    const tsMs = Date.parse(rec.ts);
    if (!Number.isFinite(tsMs) || tsMs < floor || tsMs > nowMs) continue;
    const mfi = rec.mechanical_fan_in as { step?: unknown; suiteLog?: unknown } | undefined;
    if (!mfi || mfi.step !== "suite") continue;
    const suiteLog = typeof mfi.suiteLog === "string" && mfi.suiteLog
      ? path.join(root, ".quay", mfi.suiteLog)
      : null;
    // 写入时留存的签名（⛔ 不在此处读日志——那正是本任务修掉的缺陷）。非数组（含 `null` = 写入时读
    // 不出、或字段缺失 = 旧记录）⇒ 不贡献证据，且 `suiteSignaturesRecorded=false` 如实标出。
    const rawSigs = (mfi as { suiteSignatures?: unknown }).suiteSignatures;
    const suiteSignatures = Array.isArray(rawSigs)
      ? rawSigs.filter((s): s is string => typeof s === "string")
      : null;
    // 文件级证据面：只有 `failedTestFiles.evaluated === true` 的 `files` 才贡献证据（`evaluated:false`
    // 是「读了但没有」——它不贡献复发证据，且与「没留下清单」在【记录面】同义，故都不进 `suiteFailingFiles`）。
    const rawFtf = (mfi as { failedTestFiles?: unknown }).failedTestFiles;
    const ftf = (rawFtf && typeof rawFtf === "object")
      ? (rawFtf as { evaluated?: unknown; files?: unknown })
      : undefined;
    const rawFiles = ftf && ftf.evaluated === true ? ftf.files : undefined;
    const suiteFailingFiles = Array.isArray(rawFiles)
      ? rawFiles.filter((f): f is string => typeof f === "string" && f !== "")
      : null;
    out.push({
      taskId: rec.task,
      ts: rec.ts,
      suiteLog,
      suiteSignatures,
      suiteSignaturesRecorded: Array.isArray(rawSigs),
      suiteFailingFiles,
      suiteFailingFilesRecorded: Array.isArray(rawFiles),
    });
  }
  return out;
}

/** 签名跨任务复发：窗口内命中 `signatures` 任一签名的【其它】不同任务 id 并集（⛔ 不含当前任务自身——
 *  「≥2 个不同任务命中同一签名」= 当前任务 + ≥1 其它任务）。
 *
 *  ⛔ **不读任何日志**（gap-unrelated-suite-red-exemption-unreachable 的修法核心）：证据只取
 *  `suiteRedAttemptsInWindow` 投影出的**记录内留存签名**。旧实现在这里 `fs.readFileSync(a.suiteLog)`，
 *  而那些日志在任务落地时被 `pruneTaskSuiteLogs` 删掉 ⇒ 同一个任务、同一份 suite 日志，判词取决于
 *  **无关第三方任务**是否恰好已落地（实测两读：日志在 ⇒ unrelated-flaky-exempt；日志没了 ⇒
 *  own-defect-counted）。记录是 append-only、不轮转的 ⇒ 判定从此只依赖耐久载体，同一输入恒同判词。
 *
 *  计数随结果一并返回，供判词如实报出**证据基础**（硬规则 3b：`own-defect-counted` 有两种成因——
 *  「查过、确实没复发」与「窗口里根本没有带签名的记录可查」，必须在读数上可区分，⛔ 不得同形）。
 *  两者对**动作**同义（fail-closed 照常计数），故不新设 verdict。 */
function recurringSignatureTasks(
  root: string,
  signatures: string[],
  currentTaskId: string,
  windowMs: number,
  nowMs: number,
): { tasks: string[]; otherAttempts: number; evaluated: number } {
  const sigTasks = new Map<string, Set<string>>();
  let otherAttempts = 0;
  let evaluated = 0;
  for (const a of suiteRedAttemptsInWindow(root, windowMs, nowMs)) {
    if (a.taskId === currentTaskId) continue;
    otherAttempts += 1;
    // 没留下签名的记录（旧记录 / 写入时读不出）**不贡献证据**——⛔ 不回头读它的日志补齐。
    if (!a.suiteSignaturesRecorded || a.suiteSignatures === null) continue;
    evaluated += 1;
    for (const sig of a.suiteSignatures) {
      if (!signatures.includes(sig)) continue;
      if (!sigTasks.has(sig)) sigTasks.set(sig, new Set());
      sigTasks.get(sig)!.add(a.taskId);
    }
  }
  const tasks = new Set<string>();
  for (const sig of signatures) {
    const set = sigTasks.get(sig);
    if (set) for (const t of set) tasks.add(t);
  }
  return { tasks: [...tasks], otherAttempts, evaluated };
}

/** 文件级复发：窗口内被【其它】不同任务点名为失败文件的同一文件（签名取不到时的回退身份）。
 *
 *  WHY 需要这条回退（gap-stop-terminal-reason-hardcodes-attributed-none-to-a-file）：整文件死掉的红
 *  （spawn 失败 / ENOENT / OOM / 超时）日志里没有 `AssertionError` 行 ⇒ 断言签名恒取不到 ⇒ 签名复发闸
 *  对这类红**永远查不到证据**（实测：这类红两轮即 stop-terminal，判词还把「读到了文件」写成
 *  `attributed none to a file`）。但「同一份文件跨不同任务复发」本身就是外来 flake 的粗一级证据，且已在
 *  耐久载体里（`mechanical_fan_in.failedTestFiles`）——`aggregateRerunFlakes()` 早已在算它，只是它的
 *  自身注释写明「只读观测面，不参与任何控制流」。这里把它接进判定。
 *
 *  与 `recurringSignatureTasks` 同款：⛔ 不读任何日志（只消费记录内留存的文件清单）；计数随结果一并
 *  返回，供判词如实报出**证据基础**（「查过、确实没复发」与「窗口里根本没有可比的记录」不得同形）。 */
function recurringFailingFileTasks(
  root: string,
  files: string[],
  currentTaskId: string,
  windowMs: number,
  nowMs: number,
): { tasks: string[]; otherAttempts: number; evaluated: number } {
  const wanted = new Set(files.map((f) => normalizeRel(String(f))));
  const fileTasks = new Map<string, Set<string>>();
  let otherAttempts = 0;
  let evaluated = 0;
  for (const a of suiteRedAttemptsInWindow(root, windowMs, nowMs)) {
    if (a.taskId === currentTaskId) continue;
    otherAttempts += 1;
    // 没留下文件清单的记录（旧记录 / 未评估）**不贡献证据**——⛔ 不回头读它的日志补齐。
    if (!a.suiteFailingFilesRecorded || a.suiteFailingFiles === null) continue;
    evaluated += 1;
    for (const f of a.suiteFailingFiles) {
      const rel = normalizeRel(String(f));
      if (!wanted.has(rel)) continue;
      if (!fileTasks.has(rel)) fileTasks.set(rel, new Set());
      fileTasks.get(rel)!.add(a.taskId);
    }
  }
  const tasks = new Set<string>();
  for (const f of wanted) {
    const set = fileTasks.get(f);
    if (set) for (const t of set) tasks.add(t);
  }
  return { tasks: [...tasks], otherAttempts, evaluated };
}

/** 把本次 suite-red 的断言签名**随 outcome 记录一起留存**（gap-unrelated-suite-red-exemption-unreachable
 *  的写入侧半边；读取侧见 `suiteRedAttemptsInWindow` / `recurringSignatureTasks`）。
 *
 *  WHY 必须在**写入那一刻**抽出：日志是**易失**的（落地即被 `pruneTaskSuiteLogs` 删），记录是**耐久**的
 *  （append-only、不轮转）。把易失量在耐久载体里固化一次，是把「事后重读易失物」换成「读当时的读数」的
 *  唯一办法——⛔ 不是「多读一次日志」，而是**换证据来源**。
 *
 *  三态写入（硬规则 3b，⛔ 不与「读了但没有签名」同形）：
 *    - 非 suite-red（`step !== "suite"` / 无 `suiteLog`）⇒ **不加字段**（不适用，⛔ 不是「读了没有」）
 *    - 有 `suiteLog` 但读不出 ⇒ `suiteSignatures: null`（如实记「这次没留下」）
 *    - 读出 ⇒ `suiteSignatures: string[]`（可能是 `[]` = 读了、日志里确实没有断言签名）
 *  返回值是**新对象**（⛔ 不改调用方持有的 `mfi`——同一对象可能在别处还要用）。 */
export function withRecordedSuiteSignatures<T extends { step?: unknown; suiteLog?: unknown }>(
  root: string,
  mfi: T,
): T & { suiteSignatures?: string[] | null } {
  if (mfi.step !== "suite") return mfi;
  const basename = mfi.suiteLog;
  if (typeof basename !== "string" || !basename) return mfi;
  try {
    return { ...mfi, suiteSignatures: assertionSignaturesFromSuiteLog(fs.readFileSync(path.join(root, ".quay", basename), "utf8")) };
  } catch {
    return { ...mfi, suiteSignatures: null };
  }
}

/** 静态相位红的归因核（AC2/AC3）。检查两类被指名对象是否落在本任务 Touches/diff 内：
 *    ① `STATIC_CHECK_FAILED: <name>` 点名的 checker（按 stem 比 delta 的 basename）
 *    ② 失败块内指名的 artifact token（整条路径 / basename / 扩展名孪生）
 *  任一命中 ⇒ `static-phase-attributed`（本任务可修的实现缺陷，走既有重试上限路径，⛔ 不再被报成
 *  「infra/contract suspected, not an implementable defect」）。
 *  一个都不命中 ⇒ 仍回 insufficient-data-fallback（**走既有不相关路径**，AC3② 的负控制半边），但判词
 *  必须如实报出【静态相位读到了什么】——点名了哪些 checker/文件、且都不在本任务 delta 内。旧措辞
 *  （`0 of 0 failing lines`）在静态相位红上等于说「日志里什么都没有」，那是假话（硬规则 3b）。
 *  delta 读不懂（Touches 缺失/任务文件不在）⇒ 同样 fail-closed 回退，⛔ 不伪造成归因不上。 */
function judgeStaticPhaseAttribution(
  root: string,
  taskId: string,
  sp: StaticPhaseFailureParse,
  note: { staticPhaseRed: boolean; staticPhaseCheckers: string[]; staticPhaseNamedFiles: string[] },
): RetryExemptionJudgment {
  const base = { failingTestFiles: [] as string[], signatures: [] as string[], recurredTasks: [] as string[], ...note };
  const delta = computeDeltaPaths(root, taskId);
  if (delta === null) {
    return {
      verdict: "insufficient-data-fallback",
      reason: `static phase red but this task's Touches/diff is unreadable (cannot attribute)${staticPhaseDetail(sp)}`,
      ...base,
    };
  }
  const named: Array<{ token: string; origin: string }> = [
    ...sp.failedCheckers.map((c) => ({ token: c, origin: "STATIC_CHECK_FAILED" })),
    ...sp.namedArtifacts.map((t) => ({ token: t, origin: "failure-detail" })),
  ];
  const hit = named.find((n) => namedArtifactHitsDelta(n.token, delta));
  if (hit) {
    return {
      verdict: "static-phase-attributed",
      reason: `static phase red names ${hit.token} (${hit.origin}), which is in this task's Touches/diff (own defect)`,
      ...base,
    };
  }
  return {
    verdict: "insufficient-data-fallback",
    reason:
      `static phase red named ${named.length} artifact(s) and none is in this task's Touches/diff ` +
      `(no attribution to this task)${staticPhaseDetail(sp)}`,
    ...base,
  };
}

/** 静态相位判词的「读到了什么」半边：点名了哪些 checker / 哪些文件（截断到前 5 条，⛔ 与「什么都没读到」区分）。 */
function staticPhaseDetail(sp: StaticPhaseFailureParse): string {
  const parts: string[] = [];
  if (sp.failedCheckers.length) parts.push(`checkers: ${sp.failedCheckers.slice(0, 5).join(", ")}`);
  if (sp.namedArtifacts.length) parts.push(`named files: ${sp.namedArtifacts.slice(0, 5).join(", ")}`);
  return parts.length ? `; ${parts.join("; ")}` : "";
}

// ── gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable: per-run OOM evidence reader ────
// The runner lands `<root>/.quay/suite-memory-evidence-<runId>.json` (one file per runId). The mechanical
// fan-in suite-log basename embeds the SAME runId (`fan-in-suite-<task>~<runId>~<attempt>.log`, the `~`
// separator from worker-fan-in.ts) ⇒ this layer derives the runId from the outcome and reads THIS round's
// evidence (⛔ never the newest file — a concurrent suite's file must not be mis-attributed).

/** The per-suite runId embedded in the mechanical fan-in suite-log basename, or null when the shape is
 *  not the canonical `<stem>~<runId>~<attempt>.log` (缺值 ≠ 某个 runId, 硬规则 6). */
export function suiteRunIdFromOutcome(outcome: unknown): string | null {
  const mfi = (outcome && typeof outcome === "object")
    ? (outcome as { mechanical_fan_in?: unknown }).mechanical_fan_in
    : undefined;
  if (!mfi || typeof mfi !== "object") return null;
  const basename = (mfi as { suiteLog?: unknown }).suiteLog;
  if (typeof basename !== "string" || !basename) return null;
  const parts = basename.split("~");
  if (parts.length !== 3) return null;
  const runId = parts[1];
  return runId ? runId : null;
}

/** Read the per-run cgroup OOM evidence `<root>/.quay/suite-memory-evidence-<runId>.json`. Returns null
 *  when the runId is unknown, the file is absent, or it does not carry the ONE field the classification
 *  needs (`oomKill`) — 「读不到」 ≠ 「无 OOM」 (硬规则 3b/6; the caller falls through unchanged).
 *
 *  gap-suite-oom-events-local-vs-hierarchical — `oomKill` is the scope's OWN (`memory.events.local`)
 *  kill count, ⛔ not the hierarchical `memory.events` aggregate: a deliberate fixture OOM nested under
 *  the suite's cgroup lands in `oomKillDescendants` and must never classify the suite as `suite-oom`.
 *  A one-release COMPATIBLE read keeps working against an evidence file written before `localOomKill`
 *  existed (those carry only the old field, whose value was the only reading available then). */
export function readSuiteMemoryEvidence(root: string, runId: string | null): SuiteMemoryEvidence | null {
  if (!runId) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(root, ".quay", `suite-memory-evidence-${runId}.json`), "utf8"));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  // Prefer the EXPLICIT local reading; fall back to the legacy `oomKill` (the one-release compatible
  // read). Both being non-numeric ⇒ no own-kill reading ⇒ null (the caller must not treat it as 0).
  const ownKill = num(o.localOomKill) ?? num(o.oomKill);
  if (ownKill === null) return null;
  const source = o.localEventsSource;
  return {
    runId: typeof o.runId === "string" ? o.runId : runId,
    peakBytes: num(o.peakBytes),
    memoryMaxBytes: num(o.memoryMaxBytes),
    // 硬规则 6 / 3b (gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls):
    // an `oom` the record does not carry is UNKNOWN (`null`), never 0 — `0` is a measurement
    // (「no OOM event occurred」) and this reader did not make one.
    oom: num(o.oom),
    oomKill: ownKill,
    // The explicit split, carried through untouched: `localOomKill` equals `oomKill` here, and the
    // descendant share stays SEPARATE (report-only, ⛔ never merged into the classification trigger).
    localOomKill: ownKill,
    oomKillDescendants: num(o.oomKillDescendants),
    localEventsSource: source === "local" || source === "hierarchical-fallback" ? source : null,
    localEventsReason: typeof o.localEventsReason === "string" ? o.localEventsReason : null,
    phase: typeof o.phase === "string" ? o.phase : "",
    scopeUnit: typeof o.scopeUnit === "string" ? o.scopeUnit : null,
    samples: typeof o.samples === "number" && Number.isFinite(o.samples) ? o.samples : 0,
    capturedAt: typeof o.capturedAt === "string" ? o.capturedAt : "",
  };
}

/** A byte count as a human-readable MiB string (`null`/non-finite ⇒ "unknown", ⛔ never a fabricated 0). */
function formatEvidenceBytes(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "unknown";
  return `${(v / (1024 * 1024)).toFixed(1)} MiB`;
}

/** The `suite-oom` judgment reason — names the OOM count, the phase it happened in, and the peak vs the
 *  MemoryMax limit (the读数 the stop note must carry instead of 「基建/契约疑似」). The count is the
 *  scope's OWN kills; a descendant share, when the evidence recorded one, is named SEPARATELY
 *  (gap-suite-oom-events-local-vs-hierarchical: report-only, ⛔ never folded into the trigger). */
export function suiteOomReason(ev: SuiteMemoryEvidence): string {
  const limit = ev.memoryMaxBytes === null ? "unset" : formatEvidenceBytes(ev.memoryMaxBytes);
  const descendants =
    typeof ev.oomKillDescendants === "number" && Number.isFinite(ev.oomKillDescendants) && ev.oomKillDescendants > 0
      ? `; ${ev.oomKillDescendants} delegate descendant-cgroup OOM kill(s) recorded separately (⛔ not attributed to this scope)`
      : "";
  return (
    `suite red: the cgroup scope OOM-killed ${ev.oomKill} process(es) during phase '${ev.phase || "?"}' ` +
    `(peak ${formatEvidenceBytes(ev.peakBytes)} vs MemoryMax ${limit}; run ${ev.runId})${descendants} — ` +
    `memory/environment, not an implementable defect`
  );
}

/** 重试豁免判定（纯结构性、不调 LLM、不写盘）。对一次 exited-not-landed 判定「本次是否计入该任务自身
 *  重试计数」。⛔ 只判 suite-red（非 suite red = merge 冲突 / typecheck / scoped-gate / ac-gate 等，天然
 *  是任务自身缺陷候选，无「不相关 flaky」可豁免）。读不懂的每一步都回退 insufficient-data-fallback
 *  （照常计数），绝不与 unrelated-flaky-exempt 同形（硬规则 3b）。 */
export function judgeRetryExemption(
  root: string,
  taskId: string,
  outcome: unknown,
  opts: { windowMs?: number; nowMs?: number } = {},
): RetryExemptionJudgment {
  const windowMs = opts.windowMs ?? RETRY_EXEMPTION_WINDOW_MS_DEFAULT;
  const nowMs = opts.nowMs ?? Date.now();
  const mfi = (outcome && typeof outcome === "object")
    ? (outcome as { mechanical_fan_in?: unknown }).mechanical_fan_in
    : undefined;
  if (!mfi || typeof mfi !== "object") {
    // gap-park-reason-mislabels-ac-precheck-as-suite-red：outcome 没有 mechanical_fan_in 有两种成因——
    //   ① AC 未全勾短路（worker exit 0 但【未 spawn】fan-in）⇒ 真因是 AC 未勾选，与 suite 无关；
    //   ② 其它 pre-fan-in 情形 ⇒ 读不懂 / 没跑过 suite，「无法评估」。
    // 旧实现让两者同形（都落 insufficient-data-fallback）⇒ ① 被下游当成「suite 红但归因不出」，两轮即停派。
    // 判据两路（都指向同一成因，⛔ 不是关键词猜）：① outcome 上的结构化标记 `short_circuit`（新记录）；
    // ② `failure_reason` 含「AC 未全勾」（旧记录无标记字段——历史记录只留文本，仍须能正确分类）。
    const shortCircuit = (outcome && typeof outcome === "object")
      ? (outcome as { short_circuit?: unknown }).short_circuit
      : undefined;
    const failReason = (outcome && typeof outcome === "object")
      ? (outcome as { failure_reason?: unknown }).failure_reason
      : undefined;
    if (
      shortCircuit === "ac-not-checked" ||
      (typeof failReason === "string" && failReason.includes("AC 未全勾"))
    ) {
      return {
        verdict: "ac-not-checked-shortcircuit",
        reason:
          "AC 未全勾短路（worker 退出但未 spawn 机械 fan-in ⇒ 没有 suite 跑过）——真因是 AC 未勾选，" +
          "与 suite 无关；走既有重试上限路径计数重派",
        failingTestFiles: [], signatures: [], recurredTasks: [],
      };
    }
    // 「无法评估」的独立取值（硬规则 3b），判词如实：没有 mechanical_fan_in ⇒ 没有 suite 跑过。
    // ⛔ 措辞逐字不变——它是 AC7 生产载体谓词（`retry_exemptions[].reason` 为这一句）的匹配串，
    // 改字会让「谓词匹配 0 条」既可以表示「缺陷已修」也可以表示「字符串变了」（假测量）。
    return { verdict: "insufficient-data-fallback", reason: "no mechanical fan-in result on the outcome (cannot attribute)", failingTestFiles: [], signatures: [], recurredTasks: [] };
  }
  const step = (mfi as { step?: unknown }).step;
  // 2026-12-14 fan-in 失败风暴（P1-5）：validated-candidate-stale 是【调度竞态】的结构化读数——develop
  // 在 suite 验证窗口内前进了，旧验证属于另一棵树，必须从新 tip 重建并重跑。它与任务实现无关，也与
  // 「拿新会话去撞同一堵墙」无关（重跑是机制自己要求的）⇒ 独立取值、不消耗实现重试预算。
  // ⛔ 只认这个具名 step：其它非 suite 步（ac-gate / anti-drift / typecheck …）仍是任务自身缺陷。
  if (step === "validated-candidate-stale") {
    const summary = (mfi as { verdict?: { summary?: unknown } }).verdict?.summary;
    return {
      verdict: "infra-race-exempt",
      reason:
        "validated-candidate-stale: the merge target advanced inside the verification window, so the " +
        "old verification belongs to another tree and the candidate must be rebuilt and re-run — a " +
        "concurrency/scheduling race, not an implementation defect" +
        (typeof summary === "string" && summary ? ` (${summary.split("\n")[0].slice(0, 300)})` : "") +
        "; exempt from the retry budget (not counted, not parked)",
      failingTestFiles: [], signatures: [], recurredTasks: [],
    };
  }
  if (step !== "suite") {
    return { verdict: "own-defect-counted", reason: `failure is not a suite red (step=${typeof step === "string" ? step : "?"}) — not an unrelated-flaky candidate`, failingTestFiles: [], signatures: [], recurredTasks: [] };
  }
  // gap-suite-refusal-counts-as-retryable-red — 「suite 被拒绝、一条测试也没跑」是 fan-in 落下的
  // **结构化事实**（`mechanical_fan_in.refused`），优先于日志解析（拒绝轮的日志在落地清理后可能已被
  // prune；且它本来就没有失败签名可比）。三态（硬规则 3b）：
  //   ① 对象 + `branch` 是非空串 ⇒ infra-refused-exempt（基建事件：不计数、不翻 needs-human）；
  //   ② 拒绝记录存在但 branch/line 读不出 ⇒ **fail-closed** 按 own-defect-counted 记账——「读不懂」
  //      ⛔ 不得与「已豁免」同形；
  //   ③ 缺键 / null ⇒ 不是拒绝轮，继续既有日志解析（真红路径逐字不变）。
  const refusedRaw = (mfi as { refused?: unknown }).refused;
  if (refusedRaw !== undefined && refusedRaw !== null) {
    const branch = refusedRaw && typeof refusedRaw === "object" ? (refusedRaw as { branch?: unknown }).branch : undefined;
    const line = refusedRaw && typeof refusedRaw === "object" ? (refusedRaw as { line?: unknown }).line : undefined;
    if (typeof branch === "string" && branch !== "" && typeof line === "string" && line !== "") {
      return {
        verdict: "infra-refused-exempt",
        reason:
          `suite was NOT run (refused by branch=${branch}): ${line} — no test was executed by this round, ` +
          `so this is an infrastructure/environment event, not a task defect; exempt from the retry budget ` +
          `(not counted, not parked)`,
        failingTestFiles: [], signatures: [], recurredTasks: [],
      };
    }
    return {
      verdict: "own-defect-counted",
      reason:
        `the mechanical fan-in carries a refusal record whose branch/line cannot be parsed — fail-closed: ` +
        `counted as an own defect (an unreadable refusal must not be shaped like an exemption)`,
      failingTestFiles: [], signatures: [], recurredTasks: [],
    };
  }
  const suiteLogBasename = (mfi as { suiteLog?: unknown }).suiteLog;
  if (typeof suiteLogBasename !== "string" || !suiteLogBasename) {
    return { verdict: "insufficient-data-fallback", reason: "no suite log recorded on the mechanical fan-in result", failingTestFiles: [], signatures: [], recurredTasks: [] };
  }
  const suiteLogPath = path.join(root, ".quay", suiteLogBasename);
  let logText: string;
  try {
    logText = fs.readFileSync(suiteLogPath, "utf8");
  } catch {
    return { verdict: "insufficient-data-fallback", reason: `unable to read suite log ${suiteLogPath}`, failingTestFiles: [], signatures: [], recurredTasks: [] };
  }
  // 2026-12-14 fan-in 失败风暴（P0-2）：日志一个字节都没有 ⇒ 这一轮没有任何测试输出。它可能是排队
  // 饿死（worker-driver 的 suite 队列）、也可能是起跑前就死掉——两种成因都不可判，也都不是任务缺陷。
  // ⛔ 不得落进 insufficient-data-fallback（那是「跑了、但归因不出」的同形）：那条会被下游当成
  // 「重试撞同一堵墙」而停派，且两份空日志会互为「逐字节相同」的伪证据。
  if (logText.trim() === "") {
    return {
      verdict: "suite-never-ran-exempt",
      reason:
        `suite log ${suiteLogPath} is empty (0 bytes of suite output) — no test was executed by this ` +
        `round, so whether it never got the single-flight slot or died before any output is NOT ` +
        `evaluable; an unrun round is an infrastructure event, not a task defect (exempt from the ` +
        `retry budget; not counted, not parked)`,
      failingTestFiles: [], signatures: [], recurredTasks: [],
    };
  }
  const parsed = parseSuiteLogFailures(logText, root);
  const parseNote = {
    suiteFailingLines: parsed.failingLines,
    suiteUnclassified: parsed.unclassified,
    suitePseudoStages: parsed.pseudoStages,
  };
  const failingTestFiles = parsed.files;
  // 静态相位红：日志里【没有】失败测试行（`# tests 0`），真因在 STATIC_CHECK_FAILED / 失败块里。
  // ⇒ 走静态相位归因（旧实现对它恒返 insufficient-data-fallback，判词与真因完全不符）。
  const staticPhase = parseStaticCheckFailures(logText);
  const staticNote = {
    staticPhaseRed: staticPhase.staticPhaseRed,
    staticPhaseCheckers: staticPhase.failedCheckers,
    staticPhaseNamedFiles: staticPhase.namedArtifacts,
  };
  if (failingTestFiles.length === 0 && staticPhase.staticPhaseRed) {
    return judgeStaticPhaseAttribution(root, taskId, staticPhase, staticNote);
  }
  if (failingTestFiles.length === 0) {
    // gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable — BEFORE falling to the
    // 「无法归因」 fallback, consult THIS round's cgroup OOM evidence. A whole-suite TERM (the
    // phenomenon: one OOM-killed process stopped the scope) leaves NO failing test file, so the
    // parser computes 0 of N and the pre-change code called it 「infra/contract suspected」 and parked
    // the task. When the evidence says `oom_kill>0`, the cause is a MEASURED fact (peak vs limit,
    // phase) ⇒ classify `suite-oom` with those readings. ⛔ No evidence / oom_kill 0 ⇒ fall through
    // to the EXISTING branch unchanged (verbatim reason — the negative control).
    const memoryEvidence = readSuiteMemoryEvidence(root, suiteRunIdFromOutcome(outcome));
    if (memoryEvidence && memoryEvidence.oomKill > 0) {
      return {
        verdict: "suite-oom",
        reason: suiteOomReason(memoryEvidence),
        failingTestFiles: [],
        signatures: [],
        recurredTasks: [],
        ...parseNote,
      };
    }
    // ⛔ 判词不得写成肯定断言（旧措辞「没有 worker 能修的东西」——依据只是「解析器没读懂」，硬规则 3b）。
    // 只报可核的读数：解析器读到 N 行失败、0 行归因到文件。`0 of N` 与 `0 of 0` 是两种不同的实况。
    const detail = suiteTokenDetail(parsed.pseudoStages, parsed.unclassified);
    return {
      verdict: "insufficient-data-fallback",
      reason: `no failing test file extracted from the suite log (parser extracted 0 of ${parsed.failingLines} failing lines${detail})`,
      failingTestFiles: [],
      signatures: [],
      recurredTasks: [],
      ...parseNote,
    };
  }
  const signatures = assertionSignaturesFromSuiteLog(logText);
  // ① 失败测试文件与任务 Touches/diff 交集——任一命中 ⇒ 任务自身缺陷，照常计数（AC2 防滥用负控制）。
  // ⛔ 相关性闸排在【签名闸之前】（gap-stop-terminal-reason-hardcodes-attributed-none-to-a-file 的「顺序」
  // 半边）：整文件死掉的红（spawn 失败 / ENOENT / OOM / 超时）日志里没有 `AssertionError` 行 ⇒ 签名恒为空；
  // 旧实现在 `signatures.length === 0` 处【提前返回】⇒ 这类红的相关性从不被计算，恒落
  // insufficient-data-fallback（两轮即 stop-terminal），哪怕该文件明显不在本任务 delta 内。
  // 能算的先算：delta 读得出就读得出，⛔ 不因「取不到签名」而跳过它。
  const delta = computeDeltaPaths(root, taskId);
  if (delta === null) {
    return { verdict: "insufficient-data-fallback", reason: "unable to read this task's Touches/diff (delta unreadable)", failingTestFiles, signatures, recurredTasks: [], ...parseNote };
  }
  for (const rel of failingTestFiles) {
    const d = classifyDeltaRelatedness(rel, delta, directImportRels(root, rel));
    if (d.verdict === "related") {
      return { verdict: "own-defect-counted", reason: `failing test ${rel} is in this task's Touches/diff (own defect)`, failingTestFiles, signatures, recurredTasks: [] };
    }
    if (d.verdict === "unknown") {
      return { verdict: "insufficient-data-fallback", reason: `unable to determine relatedness of failing test ${rel}`, failingTestFiles, signatures, recurredTasks: [], ...parseNote };
    }
  }
  // ② 全部失败测试文件与本任务无关 ⇒ 查复发豁免。身份优先取断言签名（精确到缺陷）；签名取不到（整文件
  //    死掉的红）⇒ 回退到【失败文件】为复发身份（粗一级，但同一份耐久载体里已有，见 recurringFailingFileTasks）。
  if (signatures.length > 0) {
    const recurrence = recurringSignatureTasks(root, signatures, taskId, windowMs, nowMs);
    if (recurrence.tasks.length >= 1) {
      return { verdict: "unrelated-flaky-exempt", reason: `signature(s) ${signatures.join("; ")} recurred across ≥2 distinct tasks in window (other: ${recurrence.tasks.join(", ")})`, failingTestFiles, signatures, recurredTasks: recurrence.tasks };
    }
    // 判词的证据基础必须可区分两种成因（硬规则 3b）：①查过 N 条带签名的记录、确实没复发；②窗口里
    // 压根没有带签名的记录可查（旧记录 / 写入时读不出）。两者动作同义（照常计数），但读数不得同形。
    const evidence = recurrence.otherAttempts === 0
      ? "no other suite-red attempt in window to compare against"
      : recurrence.evaluated === 0
        ? `${recurrence.otherAttempts} other suite-red attempt(s) in window, none carried a recorded signature (legacy/pre-recording) — recurrence unevaluable, not evaluated-and-negative`
        : `${recurrence.otherAttempts} other suite-red attempt(s) in window, ${recurrence.evaluated} carried recorded signatures and none matched`;
    return { verdict: "own-defect-counted", reason: `failing tests unrelated to this task's delta, but the assertion signature did not recur across ≥2 distinct tasks in the window (fail-closed count; ${evidence})`, failingTestFiles, signatures, recurredTasks: [] };
  }
  const fileRecurrence = recurringFailingFileTasks(root, failingTestFiles, taskId, windowMs, nowMs);
  if (fileRecurrence.tasks.length >= 1) {
    return {
      verdict: "unrelated-flaky-exempt",
      reason:
        `this round's suite log carried no assertion signature, so recurrence used the failing-file identity: ` +
        `file(s) ${failingTestFiles.join(", ")} were attributed to this round but are outside this task's ` +
        `Touches/diff, and recurred across ≥2 distinct tasks in window (other: ${fileRecurrence.tasks.join(", ")})`,
      failingTestFiles,
      signatures,
      recurredTasks: fileRecurrence.tasks,
    };
  }
  const fileEvidence = fileRecurrence.otherAttempts === 0
    ? "no other suite-red attempt in window to compare against"
    : fileRecurrence.evaluated === 0
      ? `${fileRecurrence.otherAttempts} other suite-red attempt(s) in window, none carried a recorded failing-file list (legacy/pre-recording) — recurrence unevaluable, not evaluated-and-negative`
      : `${fileRecurrence.otherAttempts} other suite-red attempt(s) in window, ${fileRecurrence.evaluated} carried recorded failing-file lists and none named a file this round attributed`;
  // 文件级复发也查不到证据 ⇒ 仍 fail-closed 回 insufficient-data-fallback（动作语义逐字不变：照常计数 +
  // 有界重试 + 停派）。⛔ 但判词不得沿用旧措辞「no assertion signature extracted from the suite log」——
  // 那句话把本情形说成「连失败文件都没读到」，与 `failingTestFiles` 非空直接矛盾（正是本任务的缺陷：
  // 读到了却写成没读到）。判词必须同时报出【已算出的相关性】（文件不在本任务 delta 内）与【哪一步查不到】。
  return {
    verdict: "insufficient-data-fallback",
    reason:
      `failing file(s) ${failingTestFiles.join(", ")} are outside this task's Touches/diff, but no assertion ` +
      `signature was extracted from the suite log and the failing-file-identity recurrence fallback found no ` +
      `cross-task evidence (cannot attribute; fail-closed count; ${fileEvidence})`,
    failingTestFiles,
    signatures,
    recurredTasks: [],
  };
}

// ── gap-fan-in-suite-red-with-no-attributable-test-still-redispatches-worker ─────────────────────────
// 缺陷：`insufficient-data-fallback`（suite 红但归因不出任何失败测试文件）与「已归因的实现缺陷」
// 走【同一条】重派路径 ⇒ 每轮烧一个完整 claude 会话，而那份日志里没有 worker 能修的东西（真因是
// suite 调用契约/基建，不是被测代码）。实测（本仓库 worker-round.jsonl 全量 291 条判定）：
// insufficient-data-fallback 占 127 条（44%）——接近一半的 suite-red 重试走的是这条路径。
// 这与硬规则 3b 同源、方向相反：一个【读不懂】的状态（判不出归因）不得触发与「已读懂且判为
// 实现缺陷」相同的动作。driver 在【读数】上是诚实的，坏在【动作】没有跟着读数分叉。
// ⇒ 终态两条判据（都指向「停」，但取值可区分）：
//   ① 同一任务的连续两轮 suite 日志【内容哈希相同】⇒ 重试不可能改变结果（比任何启发式都硬）。
//   ② 其余「归因不出」情形允许【至多一次】重试；第二次仍归因不出 ⇒ 停（⛔ 不再撞到重试上限）。
// 停在【任务级 needs-human 终态】（⛔ 不是静默丢弃）：理由落 ## Needs-Human + round 记录（机械可读）。
// ⛔ 与既有 verdict 语义不冲突：预算照扣（照常计数，⛔ 不因判不出而放行），只是不再拿新会话撞墙。

/** 一次 exited-not-landed 的【后续动作】判定（AC3：读数 ⇒ 动作分叉，⛔ 两 verdict 不共用重派分支）。
 *  kind 是【可区分取值】而不是布尔：`count-and-retry`（走既有重试上限路径）与 `stop-terminal`
 *  （立即停 + 标 needs-human）在记录里可区分，且调用点按 kind 分叉走【不同】分支。 */
export type ExitedNotLandedDecision =
  | { kind: "count-and-retry"; verdict: RetryExemptionVerdict; reason: string; suiteLogHash: string | null }
  | { kind: "stop-terminal"; verdict: RetryExemptionVerdict; reason: string; suiteLogHash: string | null };

/** 从一条 outcome 记录投影 suite 日志 basename（mechanical_fan_in.suiteLog）。缺失 / 读不懂 ⇒ null
 *  （缺值 = 未查，硬规则 6——⛔ 不与「日志为空」同形）。 */
export function suiteLogBasenameFromOutcome(outcome: unknown): string | null {
  const mfi = (outcome && typeof outcome === "object")
    ? (outcome as { mechanical_fan_in?: unknown }).mechanical_fan_in
    : undefined;
  if (!mfi || typeof mfi !== "object") return null;
  const b = (mfi as { suiteLog?: unknown }).suiteLog;
  return typeof b === "string" && b ? b : null;
}

/** suite 日志【内容】的 sha256（十六进制）。读不出 ⇒ null（⛔ 不返回空串/零哈希——那会把「读不到」
 *  伪装成「与另一份读不到的相同」，硬规则 3b）。
 *
 *  ⛔ 空（或纯空白）日志 ⇒ null，不是 SHA-256("")。空日志没有任何测试输出：它既可能是排队饿死、
 *  也可能是起跑前就死掉——**没有内容可比**。返回 e3b0c442… 会让两份空日志互相扮演「逐字节相同的
 *  证据」，而 `decideExitedNotLandedAction` 据此写下「重试不可能改变结果」并永久停派（2026-12-14
 *  实测 3 个任务就是这样被停的，而它们一次 suite 都没跑过）。缺证据 ≠ 同证据（硬规则 3/6）。 */
export function suiteLogContentHash(root: string, suiteLogBasename: string | null): string | null {
  if (!suiteLogBasename) return null;
  try {
    const text = fs.readFileSync(path.join(root, ".quay", suiteLogBasename), "utf8");
    if (text.trim() === "") return null;
    return createHash("sha256").update(text).digest("hex");
  } catch {
    return null;
  }
}

/** 本任务在窗口内的历次 exited-not-landed 原始记录（含 mechanical_fan_in），供【重放历次判定】用——
 *  worker-outcome.jsonl 只记结构化失败步、⛔ 不记当轮 verdict ⇒ 复用同一 judgeRetryExemption 重算，
 *  ⛔ 不新造第二份分类器（硬规则 5b：同一判定只有一份实现）。窗口外的历史不入（48h 前的一次失败
 *  不该让今天的新失败直接停）。读不出文件 ⇒ []（保守回退「无历史」⇒ 至多一次重试，⛔ 不伪造历史）。 */
export function exitedNotLandedRecordsForTask(
  root: string,
  taskId: string,
  windowMs: number,
  nowMs: number,
): unknown[] {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, WORKER_OUTCOME_REL), "utf8");
  } catch {
    return [];
  }
  const floor = nowMs - windowMs;
  const out: unknown[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec: { task?: unknown; final_state?: unknown; ts?: unknown };
    try {
      rec = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (rec.task !== taskId || rec.final_state !== "exited-not-landed") continue;
    if (typeof rec.ts !== "string") continue;
    const tsMs = Date.parse(rec.ts);
    if (!Number.isFinite(tsMs) || tsMs < floor || tsMs > nowMs) continue;
    out.push(rec);
  }
  return out;
}

/** 本任务【当前尝试之前】的、且当时也归因不出的历次尝试（窗口内）。返回每条的 suite 日志内容哈希
 *  （读不出 ⇒ null）。当前尝试自身按 ts 严格小于排除——ts 不可解析 ⇒ 返回 []（⛔ 分不清先后时
 *  不把当前尝试算成自己的历史：那会让【第一次】失败就被判「重试无效」）。 */
function unattributablePriorAttempts(
  root: string,
  taskId: string,
  currentOutcome: unknown,
  windowMs: number,
  nowMs: number,
): Array<{ tsMs: number; hash: string | null }> {
  const currentTsRaw = currentOutcome && typeof currentOutcome === "object"
    ? (currentOutcome as { ts?: unknown }).ts
    : undefined;
  const currentTsMs = typeof currentTsRaw === "string" ? Date.parse(currentTsRaw) : NaN;
  if (!Number.isFinite(currentTsMs)) return [];
  const out: Array<{ tsMs: number; hash: string | null }> = [];
  for (const rec of exitedNotLandedRecordsForTask(root, taskId, windowMs, nowMs)) {
    const tsMs = Date.parse(String((rec as { ts?: unknown }).ts));
    if (!Number.isFinite(tsMs) || tsMs >= currentTsMs) continue;
    const prior = judgeRetryExemption(root, taskId, rec, { windowMs, nowMs });
    if (prior.verdict !== "insufficient-data-fallback") continue;
    out.push({ tsMs, hash: suiteLogContentHash(root, suiteLogBasenameFromOutcome(rec)) });
  }
  return out;
}

/** stop-terminal 判词的归因依据。⛔ 只说【判定器读到了什么】，不做「日志里没有 worker 能修的东西」这类
 *  肯定断言——那句话的依据只是「解析器没读懂」（硬规则 3b：读不懂 ⇒ 伪装成判定）。N 是解析器读到的失败
 *  行数：`0 of N`（N>0）说明日志里有失败行却一行也没归因出；`0 of 0` 说明连失败行形态都没有。
 *
 *  ⛔ 硬编码是 gap-stop-terminal-reason-hardcodes-attributed-none-to-a-file 的缺陷本体：旧实现把
 *  `attributed none to a file` 写死，从不读 `exemption.failingTestFiles` ⇒ 「判定器【读到了】失败文件」
 *  与「真的一行也没归因出」共用同一句、方向相反（实测 3 例：判词说「一个也没归因出来」，而同一轮
 *  `failingTestFiles` 非空）。本函数的输出必须由 `RetryExemptionJudgment` 的字段复算：读到文件 ⇒ 点名
 *  它们；确实没归因出 ⇒ 才允许说 `attributed none to a file`。 */
export function suiteAttributionEvidence(exemption: RetryExemptionJudgment): string {
  const n = exemption.suiteFailingLines;
  const files = exemption.failingTestFiles ?? [];
  const base = files.length > 0
    ? `parser attributed ${files.length} failing file(s) in this round: ${files.slice(0, 5).join(", ")}` +
      `${files.length > 5 ? ` (+${files.length - 5} more)` : ""}` +
      `${typeof n === "number" ? ` (of ${n} failing line(s) parsed)` : ""}`
    : typeof n === "number"
      ? `parser extracted 0 of ${n} failing lines and attributed none to a file`
      : "parser attributed no failing file (failure-line count unavailable on this judgment)";
  return `${base}${suiteTokenDetail(exemption.suitePseudoStages ?? [], exemption.suiteUnclassified ?? [])}`;
}

/** 从一条 outcome 记录投影 fan-in 的既存红 A/B 读数（`mechanical_fan_in.baselineEquivalence.verdict`）。
 *  缺键 / 读不懂 ⇒ null（**缺值 = 未查**，硬规则 6——⛔ 不与「A/B 判过且放行」同形）。 */
export function baselineEquivalenceFromOutcome(
  outcome: unknown,
): { kind: "exempt" | "hard-red" | "not-evaluated"; reason: string | null } | null {
  const mfi = (outcome && typeof outcome === "object")
    ? (outcome as { mechanical_fan_in?: unknown }).mechanical_fan_in
    : undefined;
  if (!mfi || typeof mfi !== "object") return null;
  const be = (mfi as { baselineEquivalence?: unknown }).baselineEquivalence;
  if (!be || typeof be !== "object") return null;
  const v = (be as { verdict?: unknown }).verdict;
  if (!v || typeof v !== "object") return null;
  const kind = (v as { kind?: unknown }).kind;
  if (kind !== "exempt" && kind !== "hard-red" && kind !== "not-evaluated") return null;
  const reason = (v as { reason?: unknown }).reason;
  return { kind, reason: typeof reason === "string" && reason !== "" ? reason : null };
}

/** stop-terminal 判词里对既存红 A/B 的如实交代（AC4 的第二半：判词不得在「解析器读到了失败文件」时
 *  说「归因不出」）。A/B 读数缺失 ⇒ 空串（⛔ 不凭空写「未评估」，那是把没查过的说成查过——硬规则 6）。 */
function baselineEquivalenceNote(be: { kind: "exempt" | "hard-red" | "not-evaluated"; reason: string | null } | null): string {
  if (be === null) return "";
  if (be.kind === "not-evaluated") return ` — baseline comparison not evaluated: ${be.reason ?? "(no reason recorded)"}`;
  if (be.kind === "hard-red") return ` — baseline comparison HARD RED (${be.reason ?? "hard-red"}): this round's red set is not a subset of the baseline's`;
  return ` — baseline comparison exempt (${be.reason ?? "exempt"})`;
}

/** 后续动作判定（纯结构性、不写盘、不调 LLM）。输入 = 本轮 judgeRetryExemption 的判定；输出 =
 *  「照常计数重派」还是「立即停 + 标 needs-human」。⛔ 不重写既有重试上限逻辑：`count-and-retry`
 *  的诊断与计数仍由 onWorkerFinished 的 advanceRetryCap 路径负责，本函数只回答【该不该再拿一个
 *  worker 会话去撞同一堵墙】。 */
export function decideExitedNotLandedAction(
  root: string,
  taskId: string,
  outcome: unknown,
  exemption: RetryExemptionJudgment,
  opts: { windowMs?: number; nowMs?: number } = {},
): ExitedNotLandedDecision {
  // gap-park-reason-mislabels-ac-precheck-as-suite-red：AC 未全勾短路是【读得懂】的独立成因（不是
  // 「归因不出」）⇒ 走既有 count-and-retry 路径，⛔ 不进 stop-terminal。旧实现把它当 insufficient-data-
  // fallback ⇒ 两轮即 stop-terminal ⇒ 停派注记写「suite 红归因不出」，与真因（AC 未勾选）完全不符。
  if (exemption.verdict === "ac-not-checked-shortcircuit") {
    return {
      kind: "count-and-retry",
      verdict: exemption.verdict,
      suiteLogHash: null,
      reason:
        `AC 未全勾短路（未 spawn 机械 fan-in ⇒ 没有 suite 跑过）——真因是 AC 未勾选，与 suite 无关；` +
        `交既有重试上限路径计数重派（⛔ 不在此停派）`,
    };
  }
  // gap-suite-refusal-counts-as-retryable-red — suite 被拒绝（没跑）⇒ 不是「拿新会话去撞同一堵墙」的
  // 场景，也不是任务缺陷：沿用既有 count-and-retry 通道，但豁免标记（retryExempt）让处理单元不声明
  // `retryAdvance` ⇒ 计数不 +1、不翻 needs-human。判词明说是基建事件（⛔ 「failure was attributed」）。
  if (exemption.verdict === "infra-refused-exempt") {
    return {
      kind: "count-and-retry",
      verdict: exemption.verdict,
      suiteLogHash: null,
      reason:
        `${exemption.reason} — the runner refused to start the suite (environment/load), so a later attempt ` +
        `can still succeed; not counted toward the retry budget`,
    };
  }
  // 2026-12-14 fan-in 失败风暴（P0-2 / P1-5）：这两个取值同样是**基建事件**——空日志说明这一轮没有任何
  // 测试输出（未评估），stale candidate 说明 develop 在验证窗口内前进（调度竞态）。两者都既不是实现
  // 缺陷，也不是「重试撞同一堵墙」⇒ 走 count-and-retry 但豁免计数（`retryExemptionDoesNotCount`）。
  // ⛔ 判词不得说「归因不出」，也不得说「重试不可能改变结果」——原因读得懂，且下一轮可以不同。
  if (exemption.verdict === "suite-never-ran-exempt" || exemption.verdict === "infra-race-exempt") {
    return {
      kind: "count-and-retry",
      verdict: exemption.verdict,
      suiteLogHash: null,
      reason:
        `${exemption.reason} — a later attempt can still succeed; not counted toward the retry budget ` +
        `and never parked as an implementation failure`,
    };
  }
  // 非「归因不出」的 verdict（已归因的实现缺陷 / 判为无关 flaky）⇒ 动作不变（既有路径，⛔ 本改动
  // 不掐死正常重试——AC2 的双向控制半边）。
  if (exemption.verdict !== "insufficient-data-fallback") {
    return {
      kind: "count-and-retry",
      verdict: exemption.verdict,
      // AC4（gap-suite-red-attribution-blind-to-static-phase）：判词必须带上【归因到什么】——静态相位红
      // 上旧的终局判词是「infra/contract suspected, not an implementable defect（日志里没有 worker 能修
      // 的东西）」，而真因恰恰是日志点名的、本任务 delta 内的文件（真话在日志里，判词在说反话）。
      reason:
        `failure was attributed (${exemption.verdict}) — the existing retry-cap path applies` +
        (exemption.verdict === "static-phase-attributed" ? `: ${exemption.reason}` : ""),
      suiteLogHash: null,
    };
  }
  const windowMs = opts.windowMs ?? RETRY_EXEMPTION_WINDOW_MS_DEFAULT;
  const nowMs = opts.nowMs ?? Date.now();
  // 有没有 suite 跑过——决定判词能不能说「suite 红」。判据取 `mechanical_fan_in.step === "suite"`（suite
  // 步【真跑过】），⛔ 不取「suiteLog basename 在不在」：后者在「suite 跑了但日志名缺失/读不到」时为假
  // （step=suite、suiteLog 缺失）——那仍是 suite 红，说「没跑过 suite」同样是假话。真判据是 mfi.step。
  const mfiStep = (outcome && typeof outcome === "object")
    ? ((outcome as { mechanical_fan_in?: { step?: unknown } }).mechanical_fan_in?.step)
    : undefined;
  const hasSuiteStep = mfiStep === "suite";
  // 解析器【读到了】的失败文件（判词的措辞必须由它复算，⛔ 不是写死的「一个也没归因出来」）。
  const attributed = exemption.failingTestFiles ?? [];
  const currentHash = suiteLogContentHash(root, suiteLogBasenameFromOutcome(outcome));
  const priors = unattributablePriorAttempts(root, taskId, outcome, windowMs, nowMs);
  // ① 相同日志内容 ⇒ 重试不可能改变结果（最硬的那条：内容相等是【可复现】的直接证据，不是启发式）。
  if (currentHash !== null && priors.some((p) => p.hash === currentHash)) {
    return {
      kind: "stop-terminal",
      verdict: exemption.verdict,
      suiteLogHash: currentHash,
      reason:
        `suite log content is byte-identical to a prior unattributable round for this task ` +
        `(sha256 ${currentHash.slice(0, 12)}…) — a retry provably cannot change the result`,
    };
  }
  // ② 归因不出的情形只给【至多一次】重试：第二次仍归因不出 ⇒ 停（⛔ 不再撞到 3 次重试上限，
  //    每多一次都是整整一个 claude 会话，而成功率为零）。
  if (priors.length >= 1) {
    const beNote = baselineEquivalenceNote(baselineEquivalenceFromOutcome(outcome));
    return {
      kind: "stop-terminal",
      verdict: exemption.verdict,
      suiteLogHash: currentHash,
      // point 2（gap-park-reason-mislabels-ac-precheck-as-suite-red）：没有 mechanical_fan_in ⇒ 根本没
      // 有 suite 跑过 ⇒ 判词不得出现「suite 红」字样（⛔ 不把没发生的相位写成成因）。
      //
      // gap-fan-in-baseline-comparison-blind-to-spec-reporter-misparks-develop-wide-red（Plan 第 3 条）：
      // 判词【不得】在解析器已归因到 ≥1 个失败文件时说「could not be attributed to any failing test
      // file」——那句话与紧随其后的 `suiteAttributionEvidence` 自相矛盾（实测：判词说「一个也没归因
      // 出来」，同一句括号里写着 `parser attributed 1 failing file(s)`）。归因【读到了什么】与
      // 【据此得出了什么结论】是两件事：读到了却没得出一致结论时，如实说「读到了、但没能判为既存红」。
      reason: hasSuiteStep
        ? (attributed.length > 0
          ? `suite red was attributed to ${attributed.length} failing file(s) (${attributed.slice(0, 5).join(", ")}` +
            `${attributed.length > 5 ? ` (+${attributed.length - 5} more)` : ""}) but could not be cleared as ` +
            `pre-existing red in ${priors.length + 1} consecutive rounds (bounded to at most one retry)` +
            `${beNote} — stopping instead of spending another worker session`
          : `suite red could not be attributed to any failing test file in ${priors.length + 1} consecutive ` +
            `rounds (bounded to at most one retry) — infra/contract suspected, not an implementable defect ` +
            `(${suiteAttributionEvidence(exemption)}); stopping instead of spending another worker session`)
        : `the exited-not-landed failure could not be attributed in ${priors.length + 1} consecutive rounds ` +
          `(bounded to at most one retry; no mechanical fan-in result on the outcome ⇒ no suite ran) — ` +
          `infra/contract suspected, not an implementable defect ` +
          `(${suiteAttributionEvidence(exemption)}); stopping instead of spending another worker session`,
    };
  }
  return {
    kind: "count-and-retry",
    verdict: exemption.verdict,
    suiteLogHash: currentHash,
    reason: hasSuiteStep
      ? "first unattributable suite red for this task — one bounded retry allowed (a transient cause is still possible)"
      : "first unattributable exited-not-landed failure for this task (no mechanical fan-in result ⇒ no suite ran) — one bounded retry allowed (a transient cause is still possible)",
  };
}

// `exitedNotLandedStopNote` 的形态已迁到 `worker-pool.ts`（AC-915：内置 stop-terminal 处理单元要用它，
// 而 worker-pool.ts ⛔ 不得 import 本文件）——顶部 re-export 旧名字，消费者 import 面逐字不变。

/** 续做 prompt（AC1/AC2）：复用已有 worktree（⛔ 不 create，create 撞已存在对象 fatal），并携带前一轮
 *  状态（分支提交 / AC 勾选 / 失败原因 / 前 N 次尝试清单 + suite 日志路径）供 worker 从保留 worktree
 *  继续。⛔ 不含 "create an isolated git worktree"（AC1 取假判据——旧 prompt 逐字说 create 是撞死根因）。
 *  gap-fan-in-continue-prompt-not-migrated-to-mechanical：续做同样用 driverFanInNote()（worker 实现后
 *  退出、driver 接手机械跑 fan-in），⛔ 不再写 fanInSignature（旧 workflow 兜底签名——worker 永不自己
 *  调 fan-in-execute workflow；语义兜底是 driver 按机械 red step 的决定，不再写进下一轮 worker 的 prompt）。 */
export function buildContinueWorkerPrompt(task: string, root: string, state: ContinueWorkerState): string {
  const wt = state.worktreePath ?? "(unknown path)";
  const commits = state.branchCommits == null ? "?" : String(state.branchCommits);
  const head = state.branchHeadSubject ? ` (head: "${state.branchHeadSubject}")` : "";
  const ac = state.acChecked == null || state.acTotal == null ? "?" : `${state.acChecked}/${state.acTotal}`;
  const reason = state.failureReason ?? "(unknown)";
  const attempts = state.attempts ?? [];
  return [
    `You are a per-task worker in the quay repo (SPEC-worker-driven-inner §5 阶段 2).`,
    `Task: ${task}. Repo root: ${root}.`,
    `CONTINUE (reuse, do NOT create): a worktree for ${task} already exists at ${wt} on branch task/${task}`,
    `from a prior exited-not-landed round — reuse it; do NOT run \`git worktree add\` (the path/branch already`,
    `exists). Prior round: ${commits} commits${head}; Acceptance Criteria checked ${ac}; exited-not-landed because: ${reason}.`,
    `${continueAttemptsNote(attempts)}`,
    `${continueSuiteLogNote(attempts)}`,
    `${continueRelatednessNote(root, task, attempts)}`,
    `${continueConflictResolutionNote(wt)}`,
    `${continueDarkAxisNote(state)}`,
    `${darkAxisRecordNote()}`,
    `Re-provision the existing worktree (idempotent): \`${dispatchSetupSignature(root, wt, resolveTaskMergeTarget(task, root))}\`.`,
    `Run the remaining chain in the existing worktree: (1) continue implementing per the task's`,
    `Proposal/Plan/AC/DoD (⛔ do not redo the ${commits} commits already on the branch); ${acCheckNote()}`,
    `${verifyLoopNote(task, root, wt)}`,
    `(1b) ${preMergeNote(task, root, wt)}`,
    `(1c) ${antiDriftPreExitNote(task, root, wt)}`,
    `${experimentResumeClause(root, task, state.worktreePath) ?? ""}`,
    `(2) ${driverFanInNote()}.`,
    `⚠️ CRITICAL: for CODE files, every Read/Edit/Write file_path MUST be the worktree absolute path ${wt} — never the main-checkout path \`${root}\`, never a relative path (file tools do NOT sense shell \`cd\`). ${bashWriteTargetGuardNote(root, `the absolute path of the existing worktree \`${wt}\``)} This rule does NOT cover the task file — it is edited only via \`task_write\`, never Read/Edit/Write.`,
    `You own this worktree fully; apart from the final merge do not touch develop.`,
  ].join(" ");
}

/** 派发前选 prompt：保留 worktree 在 ⇒ 续做 prompt，无 ⇒ 创建 prompt。单一决策点——显式批量派发
 *  （runTask）与常驻选择环（spawnSelected）都经 workerArgvForTask 走到这里。 */
export function workerPromptForTask(task: string, root: string): string {
  const state = continueStateForTask(root, task);
  if (workerPacketEnabled(task)) {
    const packet = buildWorkerPacket(task, root, { mode: state != null ? "retry" : "first" });
    const validation = validateWorkerPacket(packet);
    // fail-closed：证据不完整（missing）⇒ ⛔ 不得用「看起来更短」的 packet 顶替，回退逐字旧 prompt。
    if (validation.ok) return renderWorkerPacket(packet);
  }
  return state != null ? buildContinueWorkerPrompt(task, root, state) : buildWorkerPrompt(task, root);
}

/** workerPromptForTask 的异步版（常驻循环体用——⛔ 同步版经 continueStateForTask 走 spawnSync git 会冻住
 *  协调地板）。保留 worktree ⇒ 续做 prompt，无 ⇒ 创建 prompt。packet 分支同样 fail-closed 回退旧 prompt。 */
export async function workerPromptForTaskAsync(task: string, root: string): Promise<string> {
  const state = await continueStateForTaskAsync(root, task);
  if (workerPacketEnabled(task)) {
    const packet = await buildWorkerPacketAsync(task, root, { mode: state != null ? "retry" : "first" });
    const validation = validateWorkerPacket(packet);
    if (validation.ok) return renderWorkerPacket(packet);
  }
  return state != null ? buildContinueWorkerPrompt(task, root, state) : buildWorkerPrompt(task, root);
}

// ── PROMPT-COMPACT：确定性 worker packet（gap-prompt-compact-driver-retry-packet）─────────────────
//
// 缺陷：首轮/续做 prompt 把「任务契约 + 仓库事实 + 上一轮失败证据 + 安全边界」用长散文逐条复述（续做
// 实测 7.0k 字符），而真正可核的失败证据（任务体哈希、base/candidate SHA、失败命令/exit/日志引用、
// 剩余 AC）反而【不在】prompt 上 ⇒ worker 只能靠读日志猜；同一义务又被多段措辞重复表达。
// 本段把 prompt 改成【确定性 packet】：每个证据字段都有状态（present / not-applicable / missing），
// 安全边界逐条保留并机械校验，渲染成紧凑文本——⛔ 不删安全边界、Touches、完整验收与 fail-closed 说明。
//
// ⛔ 默认关闭：只有 `QUAY_WORKER_PROMPT_PACKET=compact`（全局）或
// `QUAY_WORKER_PROMPT_PACKET_TASKS=<id,id>`（逐任务）才走 packet 渲染；缺省 prompt 逐字不变
// （先量 + A/B 复现，统一 tasks/h 与 guardrail 门槛达标前不切换生产默认 —— 任务 AC5）。

export const WORKER_PACKET_SCHEMA = "quay.worker-packet/v1";

/** 证据字段三态（硬规则 3b）：`not-applicable` = 载体【如实记录】这一轮没有该证据（必须带具名理由）；
 *  `missing` = 该有而读不到 / 段缺失（fail-closed ⇒ packet 不得启用）。⛔ 两者不得共用同一取值。 */
export type PacketEvidenceState = "present" | "not-applicable" | "missing";

export interface PacketEvidenceField {
  state: PacketEvidenceState;
  value: string | null;
  note: string | null;
}

/** retry packet 的结构化失败证据（AC3：failed command / exit / log ref 100% 覆盖）。 */
export interface WorkerPacketFailureEvidence {
  step: string | null;
  command: PacketEvidenceField;
  exitCode: PacketEvidenceField;
  logRef: PacketEvidenceField;
  logSha256: PacketEvidenceField;
  /** 与 driver 判定【同一实现】（judgeRetryExemption）产出的分类；null = 无法判定。 */
  classification: string | null;
  /** 与 driver 判定【同一实现】（decideExitedNotLandedAction）产出的后续动作。 */
  nextAction: string | null;
  reason: string | null;
}

export interface WorkerPacket {
  schema: typeof WORKER_PACKET_SCHEMA;
  task: string;
  mode: "first" | "retry";
  root: string;
  worktree: string | null;
  mergeTarget: string;
  branchCommits: number | null;
  branchHeadSubject: string | null;
  taskBodySha256: PacketEvidenceField;
  baseSha: PacketEvidenceField;
  candidateSha: PacketEvidenceField;
  touches: PacketEvidenceField & { entries: string[] };
  remainingAc: PacketEvidenceField & { checked: number | null; total: number | null; items: string[]; ordinals: number[] };
  /** first ⇒ null（没有上一轮）；retry ⇒ 结构化失败证据。 */
  failure: WorkerPacketFailureEvidence | null;
  /** 前 N 次 exited-not-landed 尝试（retry 的证据；first 为空）。 */
  attempts: ExitedNotLandedAttempt[];
  /** 渲染时必须逐条出现的义务键（安全边界）——见 PACKET_SAFETY_BOUNDARY_MARKERS。 */
  safetyBoundaries: string[];
}

/** 安全边界标记：紧凑渲染后必须仍逐字出现的义务（⛔ 压缩 prompt 不得删安全边界，任务 AC/DoD）。
 *  它们是【渲染文本】上的子串判据，不是散文提醒——`packetSafetyBoundariesPresent` 机械取假。 */
export const PACKET_SAFETY_BOUNDARY_MARKERS = [
  "file tools do NOT sense shell", // 写入目标护栏（file tools）
  "THIS GUARD ALSO COVERS BASH", // 写入目标护栏（Bash / inline 脚本）
  "task_write", // 任务文件只能经 ABI 写
  "do NOT hand-edit", // AC 复选框不得手改
  "该轴仍暗", // ADR-007 暗轴声明形态
  "--verify-run", // 会话内验证入口
  "merge --no-edit develop", // pre-merge 必做且冲突必须消解
  "anti-drift-touches-check.ts", // anti-drift Touches 硬门
  "do NOT run the suite", // fan-in 由 driver 机械接手
  "do not touch develop", // worktree 所有权边界
] as const;

/** 渲染文本里安全边界是否全部在场（⛔ 返回枚举缺失项，不是裸布尔——硬规则 3）。 */
export function packetSafetyBoundariesPresent(text: string): { allPresent: boolean; missing: string[] } {
  const missing = PACKET_SAFETY_BOUNDARY_MARKERS.filter((m) => !text.includes(m));
  return { allPresent: missing.length === 0, missing };
}

function packetPresent(value: string): PacketEvidenceField {
  return { state: "present", value, note: null };
}
function packetNotApplicable(note: string): PacketEvidenceField {
  return { state: "not-applicable", value: null, note };
}
function packetMissing(note: string): PacketEvidenceField {
  return { state: "missing", value: null, note };
}

/** 文件内容的 sha256（读不出 ⇒ null；⛔ 不返回空串/零哈希——那会把「读不到」伪装成「读到了」）。 */
function fileSha256(file: string): string | null {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

/** 任务体（frontmatter 之后的正文）的 sha256——契约的身份指纹，状态翻转（frontmatter）不改变它。 */
function readTaskBodyForPacket(
  root: string,
  task: string,
): { ok: boolean; sha256: string | null; reason: string | null } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, "tasks", `${task}.md`), "utf8");
  } catch (e) {
    return { ok: false, sha256: null, reason: `task file tasks/${task}.md is not readable (${(e as Error).message})` };
  }
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  const body = fm ? text.slice(fm[0].length) : text;
  return { ok: true, sha256: createHash("sha256").update(body, "utf8").digest("hex"), reason: null };
}

/** 任务声明的 `## Touches`（唯一解析器：touches-parser.ts）。段缺失 / 空 ⇒ missing（fan-in 会拒落地）。 */
function readDeclaredTouches(root: string, task: string): PacketEvidenceField & { entries: string[] } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, "tasks", `${task}.md`), "utf8");
  } catch (e) {
    return { ...packetMissing(`task file tasks/${task}.md is not readable (${(e as Error).message})`), entries: [] };
  }
  const { hasSection, section } = extractTouchesSection(text);
  if (!hasSection) {
    return {
      ...packetMissing("task body has no `## Touches` section — fan-in cannot judge the change set"),
      entries: [],
    };
  }
  const entries = parseTouchEntries(section);
  if (entries.length === 0) {
    return {
      ...packetMissing("`## Touches` section declares no file — fan-in refuses any changed file"),
      entries: [],
    };
  }
  return { state: "present", value: entries.join(", "), note: null, entries };
}

/** `git rev-parse --verify --quiet <ref>`（同步；读不出 ⇒ null）。 */
function gitRevParseSync(root: string, ref: string): string | null {
  const r = spawnSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", ref], { encoding: "utf8" });
  if (r.status !== 0 || r.error) return null;
  const out = String(r.stdout ?? "").trim();
  return out === "" ? null : out;
}

/** 同 gitRevParseSync 的异步版（常驻循环体用——⛔ spawnSync git 会冻住协调地板）。 */
async function gitRevParseAsync(root: string, ref: string): Promise<string | null> {
  const r = await runAsync(["git", "-C", root, "rev-parse", "--verify", "--quiet", ref], { timeoutMs: 5_000 });
  if (r.error || r.status !== 0) return null;
  const out = r.stdout.trim();
  return out === "" ? null : out;
}

/** 该任务【最后一条】exited-not-landed 原始记录（PROMPT-COMPACT 的分类证据源）。`exitedNotLandedAttempts`
 *  的投影是有损的（丢 short_circuit / mechanical_fan_in.verdict）⇒ 这里读原始记录；⛔ 生产判定仍走
 *  judgeRetryExemption（本函数只提供输入，不复制判定）。 */
function readPacketOutcomeRecord(
  root: string,
  taskId: string,
): { readable: boolean; record: Record<string, unknown> | null; reason: string | null } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, WORKER_OUTCOME_REL), "utf8");
  } catch (e) {
    return { readable: false, record: null, reason: `worker-outcome carrier ${WORKER_OUTCOME_REL} is not readable (${(e as Error).message})` };
  }
  let last: Record<string, unknown> | null = null;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec: unknown;
    try {
      rec = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!rec || typeof rec !== "object") continue;
    const r = rec as Record<string, unknown>;
    if (r.task !== taskId || r.final_state !== "exited-not-landed") continue;
    last = r;
  }
  return { readable: true, record: last, reason: null };
}

/** 紧凑渲染里前 N 次尝试的清单（逐字复用旧清单的读数形态：ts 截到秒、剥掉 reason 的 `step=` 前缀）。
 *  reason 是【有界摘要】：超长 reason 截断并指向耐久载体（worker-outcome.jsonl）——⛔ 不是丢弃，
 *  调用方仍可从正本读到全文（packet 对象里的 attempts 逐字未改）。 */
function compactAttemptsNote(attempts: ExitedNotLandedAttempt[]): string {
  const MAX_REASON_CHARS = 200;
  return attempts
    .slice(-CONTINUE_ATTEMPT_LIST_MAX)
    .map((a) => {
      const ts = a.ts ? a.ts.slice(0, 19) : "unknown-ts";
      const step = a.step ?? "unknown-step";
      const raw = a.reason ?? "(unknown)";
      const stripped = raw.startsWith(`step=${step}: `) ? raw.slice(`step=${step}: `.length) : raw;
      const reason =
        stripped.length > MAX_REASON_CHARS
          ? `${stripped.slice(0, MAX_REASON_CHARS)}… (truncated; full reason in ${WORKER_OUTCOME_REL})`
          : stripped;
      return `[${ts}] step=${step}: ${reason}`;
    })
    .join(" | ");
}

/** 紧凑冲突消解协议（规则编号与 continueConflictResolutionNote 同源；⛔ 规则 (3)(4) 已退役，不复用编号）。 */
function compactConflictNote(worktree: string): string {
  const argv = kernelSiblingArgv("conflict-resolution-rules.ts", [RESOLVE_ALL_FLAG, worktree]);
  const mechanical =
    argv === null
      ? `(1) the mechanical resolver (conflict-resolution-rules.ts ${RESOLVE_ALL_FLAG}) is NOT resolvable here — resolve by hand;`
      : `(1) run the mechanical resolver first — ONE command: \`${argv.join(" ")}\` — handle ONLY what it prints MANUAL;`;
  return [
    `if unmerged paths (UU) remain or \`git merge develop\` reports CONFLICT, resolve them BEFORE continuing; ⛔ never exit with unmerged paths;`,
    mechanical,
    `(2) code: semantic union;`,
    `(2b) task files: per-hunk union — keep develop's edits AND your \`- [x]\` ticks; ⛔ never write \`status:\` frontmatter (take develop's value);`,
    `(5) modify/delete: judge WHICH side deleted, absorb develop's version then \`git rm\`, never silently restore;`,
    `(6) \`git add\` + \`git commit --no-edit\`.`,
    `FF not fast-forward: merge develop again, commit, re-exit — ⛔ do NOT re-implement.`,
  ].join(" ");
}

/** 渲染 packet 为紧凑 prompt。⛔ 缺字段时不得抛异常（负控要能构造「字段被删」的 packet 并让校验拒绝）。
 *  排版纪律：`WT` 是 worktree 占位的【唯一】缩写（一条 DEFINITION 行定义它，后续全用 `WT`）——旧 prompt
 *  把 46 字符的占位短语重复 ~7 次；这里每次重复都是被计费的上下文。⛔ 紧凑不删义务：每条安全边界仍逐字
 *  出现在 `PACKET_SAFETY_BOUNDARY_MARKERS` 的标记里，由 `packetSafetyBoundariesPresent` 机械取假。 */
export function renderWorkerPacket(p: WorkerPacket): string {
  const wt = p.worktree ?? "<the worktree path you created in step 1>";
  const ev = (f?: PacketEvidenceField): string => {
    if (!f || typeof f !== "object" || !f.state) return "absent";
    if (f.state === "present") return String(f.value);
    return `${f.state}${f.note ? `(${f.note})` : ""}`;
  };
  // 渲染面只带 12 位摘要前缀（packet 对象与 artifact 保留完整 64 位值——证据覆盖率是【对象】的判据，
  // ⛔ 不是让每轮 prompt 都重复 192 字符的十六进制）。
  const shortSha = (f?: PacketEvidenceField): string => {
    const s = ev(f);
    return /^[0-9a-f]{12,}$/.test(s) ? `${s.slice(0, 12)}…` : s;
  };
  const ac = p.remainingAc ?? { checked: null, total: null, items: [] as string[], ordinals: [] as number[] };
  const remainingAcRendered = `ac=${ac.checked ?? "?"}/${ac.total ?? "?"}${
    ac.ordinals && ac.ordinals.length ? ` remaining=[${ac.ordinals.map((o) => `#${o}`).join(",")}] (full text in the task body)` : ""
  }`;
  const mergeTarget = p.mergeTarget ?? "develop";
  const scoped = resolveScopedGateCommand(p.task, p.root, wt);
  const scopedClause =
    scoped.kind === "run"
      ? `run the SAME scoped gate fan-in runs: \`${scoped.argv.join(" ")}\`; green ⇒ record the cache \`${scopedGateCacheWriteSignature(p.task, p.root, wt)}\`; commit and exit;`
      : scoped.kind === "skip"
        ? `no scoped gate is declared (${scoped.reason}); commit and exit;`
        : `NOTE the scoped gate cannot run — ${scoped.reason}; fan-in fails closed on an unreadable declaration — fix \`loop.scoped_command\` (or remove it);`;
  const antiDriftArgv = kernelSiblingArgv("anti-drift-touches-check.ts");
  const antiDriftClause =
    antiDriftArgv === null
      ? `run the SAME anti-drift Touches HARD pre-merge gate fan-in runs — it is NOT resolvable here (no anti-drift-touches-check.ts sibling nor dist) and fan-in fails closed ⇒ make sure EVERY changed file is declared in \`## Touches\`;`
      : `run the SAME anti-drift Touches hard pre-merge gate fan-in runs: \`${antiDriftArgv.join(" ")} --task ${p.task} --worktree WT --merge-target ${resolveTaskMergeTarget(p.task, p.root)}\` — exit 1 names every file outside \`## Touches\`; fix in-session via \`task_write\` or revert;`;
  // gap-worker-premerge-dead-set-check：本 compact 渲染面【未加】dead-set 裸文件名步——它的大小判据
  // （≥25% token 降幅）钉在 plugin/test/worker-driver-retry-classification.test.mjs，那个夹具不在该
  // 任务的 Touches 里；packet 模式又是 opt-in（缺省关闭）。该形态的兜底由 fan-in 的 dead-set-check
  // step 承担（不依赖 prompt，秒级 red）。若将来让本渲染面也露出它，须连同该判据一起改。
  const acClause = `verify every AC and record it ONLY via the ABI — \`task_check\` then \`task_write\` the \`## Acceptance Criteria\` with \`- [x]\`; ⛔ do NOT hand-edit the \`- [ ]\`/\`- [x]\` checkboxes — \`task_write\` commits \`tasks/<id>.md\` branch-aware and ac-precheck burns the run on an unchecked AC;`;
  const darkAxisClause = `ADR-007 dark axis — \`task_write\` a LINE-START numeric L_D/L_G reading (e.g. \`- L_G archguard: cycles=0\`) or \`该轴仍暗,理由:<one-line reason>\`; prose does NOT discharge it;`;
  const lines: string[] = [];
  lines.push(`Per-task worker — SPEC-worker-driven-inner §5 阶段 2.`);
  lines.push(`PACKET v1 task=${p.task} mode=${p.mode} root=${p.root} mergeTarget=${mergeTarget} WT=${wt}`);
  const evidence = [
    `bodySha256=${shortSha(p.taskBodySha256)}`,
    `baseSha=${shortSha(p.baseSha)}`,
    `candSha=${shortSha(p.candidateSha)}`,
    remainingAcRendered,
  ];
  if (p.mode === "retry") {
    evidence.push(
      `cmd=${ev(p.failure?.command)}`,
      `exit=${ev(p.failure?.exitCode)}`,
      `logRef=${ev(p.failure?.logRef)}`,
      `logSha=${shortSha(p.failure?.logSha256)}`,
      `class=${p.failure?.classification ?? "unknown"}`,
      `next=${p.failure?.nextAction ?? "unknown"}`,
    );
  }
  lines.push(`EVIDENCE ${evidence.join(" ")}`);
  // Touches 的【完整清单】留在 packet 对象与 artifact 里（覆盖率判据读对象）；渲染面只带条数 + 正本指针——
  // 声明 40 个文件的任务把整份清单抄进每轮 prompt 要付 3.3k 字符，而 worker 本来就要读任务体，且 anti-drift
  // 硬门机械执行同一组文件（⛔ 不是靠 prompt 里的清单执行）。任务体身份由 taskBodySha256 钉住。
  lines.push(`TOUCHES: ${(p.touches?.entries ?? []).length} declared in \`tasks/${p.task}.md\` \`## Touches\` — fan-in REFUSES any other changed file.`);
  if (p.mode === "first") {
    lines.push(`(1) create the worktree${mergeTarget !== "develop" ? ` rooted at ${mergeTarget} (\`git worktree add -b task/${p.task} WT ${mergeTarget}\`)` : ""}, provision it: \`${dispatchSetupSignature(p.root, wt, mergeTarget)}\` (node_modules + config via worktree-include);`);
    lines.push(`(2) implement per Proposal/Plan/AC/DoD, commit on branch task/${p.task}; ${acClause}`);
    lines.push(`(2a) ${darkAxisClause}`);
  } else {
    lines.push(`CONTINUE (reuse, ⛔ do NOT run \`git worktree add\` — path/branch already exist): WT is on task/${p.task}; prior round: ${p.branchCommits ?? "?"} commits${p.branchHeadSubject ? ` (head: "${p.branchHeadSubject}")` : ""}, exited-not-landed because: ${p.failure?.reason ?? "(unknown)"}; re-provision (idempotent): \`${dispatchSetupSignature(p.root, wt, mergeTarget)}\`;`);
    if (p.attempts.length) lines.push(`PRIOR (latest last, up to ${CONTINUE_ATTEMPT_LIST_MAX}): ${compactAttemptsNote(p.attempts)}.`);
    const suiteLog = [...p.attempts].reverse().find((a) => a.suiteLog)?.suiteLog;
    if (suiteLog) lines.push(`SUITE LOG: ${suiteLog} — read before re-implementing.`);
    const relatedness = compactRelatednessNote(p.root, p.task, p.attempts);
    if (relatedness) lines.push(`RELATEDNESS: ${relatedness}`);
    lines.push(`CONFLICT RESOLUTION — ${compactConflictNote(wt)}`);
    lines.push(`(1) continue per Proposal/Plan/AC/DoD (⛔ do not redo the ${p.branchCommits ?? "?"} commits already on the branch); ${acClause}`);
    lines.push(`(1a) ${darkAxisClause}${continueDarkAxisNote({ failureReason: p.failure?.reason ?? null }) ? ` note: ${continueDarkAxisNote({ failureReason: p.failure?.reason ?? null })}` : ""}`);
  }
  lines.push(`ITERATIVE VERIFY: \`${workerDriverSelfInvocation()} --verify-run --task ${p.task} --worktree WT --root ${p.root}\`; \`--verify-rerun\` same args (must-fix only);`);
  lines.push(`(2b) pre-merge: \`git -C WT merge --no-edit develop\` (resolve conflicts with Edit, ⛔ never skip); ${scopedClause}`);
  lines.push(`(2c) ${antiDriftClause}`);
  const experiment = experimentResumeClause(p.root, p.task, p.worktree);
  if (experiment) lines.push(experiment);
  lines.push(`(3) exit — the worker-driver takes over WT and mechanically runs fan-in.`);
  lines.push(
    `⚠️ every Read/Edit/Write file_path MUST be WT absolute — ⛔ never \`${p.root}\`, never relative (file tools do NOT sense shell \`cd\`). ⛔ THIS GUARD ALSO COVERS BASH: Bash/scripts/inline \`node -e\`/\`python -c\` writing a file must target WT, never \`${p.root}\`. The task file is edited ONLY via \`task_write\`. Own WT; apart from the driver's final merge, do not touch develop. You do NOT run the suite and do NOT call the fan-in workflow.`,
  );
  return lines.join("\n");
}

/** 必需证据字段（AC3）：task body hash、base/candidate SHA、failed command/exit/log ref、remaining AC。
 *  `touches` 是安全边界（四项负控之一），单独要求。 */
export const PACKET_REQUIRED_EVIDENCE = [
  "taskBodySha256",
  "baseSha",
  "candidateSha",
  "failedCommand",
  "exitCode",
  "logRef",
  "remainingAc",
] as const;

export interface PacketCoverageRow {
  field: string;
  state: PacketEvidenceState | "absent";
  note: string | null;
}

export interface PacketValidation {
  ok: boolean;
  /** 枚举缺失项（⛔ 不是裸布尔——硬规则 3：一个只有 true/false 的判据说不出「缺了什么」）。 */
  missing: string[];
  /** 逐字段覆盖矩阵（present / not-applicable / missing / absent）——artifact 的 100% 判据读它。 */
  coverage: PacketCoverageRow[];
}

/** 校验 packet 的证据完整性与安全边界（AC1 四项缺字段负控 / AC3 覆盖率 100% 的机械判据）。
 *  `missing` 非空 ⇒ ⛔ packet 不得启用（生产路径 fail-closed 回退逐字旧 prompt）。 */
export function validateWorkerPacket(packet: WorkerPacket): PacketValidation {
  const coverage: PacketCoverageRow[] = [];
  const missing: string[] = [];
  const add = (field: string, f: PacketEvidenceField | undefined): void => {
    if (!f || typeof f !== "object" || typeof f.state !== "string") {
      missing.push(field);
      coverage.push({ field, state: "absent", note: null });
      return;
    }
    // not-applicable 必须带具名理由（⛔ 裸 "n/a" 与「没查」同形，硬规则 3b/6）。
    if (f.state === "missing" || (f.state === "not-applicable" && !f.note)) missing.push(field);
    coverage.push({ field, state: f.state, note: f.note });
  };
  add("taskBodySha256", packet?.taskBodySha256);
  add("baseSha", packet?.baseSha);
  add("candidateSha", packet?.candidateSha);
  add("remainingAc", packet?.remainingAc);
  add("touches", packet?.touches);
  if (packet?.mode === "retry") {
    add("failedCommand", packet.failure?.command);
    add("exitCode", packet.failure?.exitCode);
    add("logRef", packet.failure?.logRef);
  } else {
    for (const field of ["failedCommand", "exitCode", "logRef"]) {
      coverage.push({ field, state: "not-applicable", note: "first round: no prior round" });
    }
  }
  const boundaries = packetSafetyBoundariesPresent(renderWorkerPacket(packet));
  for (const key of boundaries.missing) missing.push(`boundary:${key}`);
  return { ok: missing.length === 0, missing, coverage };
}

/** packet 启用开关（⛔ 缺省关闭 ⇒ 生产 prompt 逐字不变）。全局 `QUAY_WORKER_PROMPT_PACKET=compact`，
 *  或逐任务 `QUAY_WORKER_PROMPT_PACKET_TASKS=<id,id>`（A/B 只需给一个任务开）。 */
export function workerPacketEnabled(task: string): boolean {
  if (process.env.QUAY_WORKER_PROMPT_PACKET === "compact") return true;
  const tasks = process.env.QUAY_WORKER_PROMPT_PACKET_TASKS;
  if (!tasks) return false;
  return tasks.split(",").map((s) => s.trim()).filter(Boolean).includes(task);
}

/** retry packet 的结构化失败证据（AC3）。所有读数来自生产载体：worker-outcome.jsonl 的原始记录
 *  （step / mechanical_fan_in.verdict.exitCode / logFile / suiteLog / fanInLog）+ 失败命令的确定性派生
 *  （suite / scoped-gate 两步由 fan-in 自己的 argv 构造函数给出）。 */
function buildFailureEvidence(
  root: string,
  task: string,
  state: ContinueWorkerState,
  nowMs: number,
): WorkerPacketFailureEvidence {
  const read = readPacketOutcomeRecord(root, task);
  const record = read.record;
  const mfi = (record?.mechanical_fan_in ?? null) as
    | { step?: unknown; outcome?: unknown; verdict?: unknown; suiteLog?: unknown; fanInLog?: unknown }
    | null;
  const verdict = (mfi?.verdict ?? null) as { exitCode?: unknown; logFile?: unknown } | null;
  const step = typeof mfi?.step === "string" && mfi.step ? mfi.step : null;

  // ── log ref（真实日志路径；basename 记录还原成绝对路径，与 driver 的读法同形）──
  let logRef: string | null = null;
  if (typeof verdict?.logFile === "string" && verdict.logFile) {
    logRef = path.isAbsolute(verdict.logFile) ? verdict.logFile : path.join(root, ".quay", verdict.logFile);
  }
  if (logRef === null && typeof mfi?.suiteLog === "string" && mfi.suiteLog) logRef = path.join(root, ".quay", mfi.suiteLog);
  if (logRef === null && typeof mfi?.fanInLog === "string" && mfi.fanInLog) logRef = path.join(root, ".quay", mfi.fanInLog);
  let logRefField: PacketEvidenceField;
  let logShaField: PacketEvidenceField;
  if (!read.readable) {
    logRefField = packetMissing(read.reason ?? "worker-outcome carrier is not readable");
    logShaField = packetMissing(read.reason ?? "worker-outcome carrier is not readable");
  } else if (logRef === null) {
    logRefField = packetNotApplicable(`no log recorded (step=${step ?? "unknown"})`);
    logShaField = packetNotApplicable("no log ref");
  } else {
    // AC3 的字段是 log **ref**（路径），不是日志内容：引用照带；内容哈希读不到时如实 n/a（日志已被
    // fan-in 清理是常态，⛔ 不因此丢掉可复核的引用本身，也不伪造哈希）。
    logRefField = packetPresent(logRef);
    const sha = fileSha256(logRef);
    logShaField = sha === null ? packetNotApplicable("log pruned") : packetPresent(sha);
  }

  // ── exit code（per-step；记录里没有 ⇒ 如实 n/a，⛔ 不补零）──
  const exitCodeField =
    typeof verdict?.exitCode === "number" && Number.isFinite(verdict.exitCode)
      ? packetPresent(String(verdict.exitCode))
      : packetNotApplicable(`no per-step exit code recorded (step=${step ?? "unknown"})`);

  // ── failed command（确定性派生；⛔ 不写第二份 argv 字面量）──
  const worktreeForCommand = state.worktreePath ?? root;
  let commandField: PacketEvidenceField;
  if (step === "suite") {
    const argv = defaultMechanicalSuiteCommand({
      task,
      worktree: worktreeForCommand,
      root,
      suiteLogFile: logRefField.state === "present" && logRefField.value ? logRefField.value : "",
      runId: typeof record?.run_id === "string" ? record.run_id : "",
    });
    commandField = argv.length ? packetPresent(argv.join(" ")) : packetNotApplicable("suite command not resolvable");
  } else if (step === "scoped-gate") {
    const argv = scopedGateCommandFor(task, worktreeForCommand);
    commandField = argv ? packetPresent(argv.join(" ")) : packetNotApplicable("scoped-gate command not declared");
  } else {
    commandField = packetNotApplicable(`step ${step ?? "unknown"} records no command`);
  }

  // ── classification / next action（⛔ 与 driver 判定同一实现，不在这里复制判词）──
  let classification: string | null = null;
  let nextAction: string | null = null;
  let reason: string | null = state.failureReason;
  if (record !== null) {
    const judgment = judgeRetryExemption(root, task, record, { nowMs });
    classification = judgment.verdict;
    reason = reason ?? judgment.reason;
    nextAction = decideExitedNotLandedAction(root, task, record, judgment, { nowMs }).kind;
  }

  return { step, command: commandField, exitCode: exitCodeField, logRef: logRefField, logSha256: logShaField, classification, nextAction, reason };
}

/** 组装 packet（sync/async 共用的单一装配点——⛔ 不各写一份字段列表）。 */
function assembleWorkerPacket(
  task: string,
  root: string,
  mode: "first" | "retry",
  shas: { baseSha: string | null; candidateSha: string | null },
  state: ContinueWorkerState | null,
  mergeTarget: string,
  nowMs: number,
): WorkerPacket {
  const body = readTaskBodyForPacket(root, task);
  const ac = readRemainingAcItems(root, task);
  const touches = readDeclaredTouches(root, task);
  const baseShaField = shas.baseSha ? packetPresent(shas.baseSha) : packetMissing(`cannot resolve ${mergeTarget} (git rev-parse failed)`);
  // candidate SHA：分支不存在是【载体如实记录】的状态（first 轮还没有分支；retry 轮的保留分支可能已被清理），
  // 带具名理由记 not-applicable —— ⛔ 与「该读而读不到」（missing）同形（硬规则 3b/6）。
  const candidateShaField = shas.candidateSha
    ? packetPresent(shas.candidateSha)
    : packetNotApplicable(
        mode === "retry"
          ? `task branch task/${task} no longer exists (deleted after the prior round) — re-provisioning recreates it`
          : `no task branch exists yet for ${task} (first round)`,
      );
  const remainingAcField: WorkerPacket["remainingAc"] = ac.sectionFound
    ? { state: "present", value: `${ac.checked}/${ac.total}`, note: null, checked: ac.checked, total: ac.total, items: ac.items, ordinals: ac.ordinals }
    : {
        ...packetMissing("task body has no recognizable `## Acceptance Criteria`/`## AC` section — acceptance cannot be evaluated"),
        checked: null,
        total: null,
        items: [] as string[],
        ordinals: [] as number[],
      };
  return {
    schema: WORKER_PACKET_SCHEMA,
    task,
    mode,
    root,
    worktree: state?.worktreePath ?? null,
    mergeTarget,
    branchCommits: state?.branchCommits ?? null,
    branchHeadSubject: state?.branchHeadSubject ?? null,
    taskBodySha256: body.sha256 ? packetPresent(body.sha256) : packetMissing(body.reason ?? "task body is not readable"),
    baseSha: baseShaField,
    candidateSha: candidateShaField,
    touches,
    remainingAc: remainingAcField,
    failure: mode === "retry" && state ? buildFailureEvidence(root, task, state, nowMs) : null,
    attempts: state?.attempts ?? [],
    safetyBoundaries: [...PACKET_SAFETY_BOUNDARY_MARKERS],
  };
}

/** 构造 packet（同步；显式批量派发用）。 */
export function buildWorkerPacket(
  task: string,
  root: string,
  opts: { mode?: "first" | "retry"; nowMs?: number } = {},
): WorkerPacket {
  const mode = opts.mode ?? "first";
  const nowMs = opts.nowMs ?? Date.now();
  const mergeTarget = resolveTaskMergeTarget(task, root);
  const state = mode === "retry" ? continueStateForTaskUnchecked(root, task) : null;
  return assembleWorkerPacket(
    task,
    root,
    mode,
    { baseSha: gitRevParseSync(root, mergeTarget), candidateSha: gitRevParseSync(root, `task/${task}`) },
    state,
    mergeTarget,
    nowMs,
  );
}

/** 构造 packet 的异步版（常驻循环体用——⛔ spawnSync git 会冻住协调地板）。 */
export async function buildWorkerPacketAsync(
  task: string,
  root: string,
  opts: { mode?: "first" | "retry"; nowMs?: number } = {},
): Promise<WorkerPacket> {
  const mode = opts.mode ?? "first";
  const nowMs = opts.nowMs ?? Date.now();
  const mergeTarget = resolveTaskMergeTarget(task, root);
  const state = mode === "retry" ? await continueStateForTaskUncheckedAsync(root, task) : null;
  return assembleWorkerPacket(
    task,
    root,
    mode,
    { baseSha: await gitRevParseAsync(root, mergeTarget), candidateSha: await gitRevParseAsync(root, `task/${task}`) },
    state,
    mergeTarget,
    nowMs,
  );
}

// ── A/B replay：真实载体上的 token / 证据保留 / 判定一致性（PROMPT-COMPACT 的测量面）───────────────
//
// 观测口径（⛔ 不是自证）：
//   · token 估计器 = `ceil(utf8Bytes / 4)`（本仓库无 tokenizer 依赖；artifact 同时记录字符数，读数可复核）。
//   · 样本 = 生产载体上的【真实】任务（`.quay/worker-outcome.jsonl` 的 exited-not-landed 记录 + 对应
//     `tasks/<id>.md`），first 样本 = 无失败记录的真实任务。⛔ 不用手写 fixture 充当读数（硬规则 4 推论三）。
//   · 一致性 = packet 的 classification/nextAction 与【独立重算】的 judgeRetryExemption /
//     decideExitedNotLandedAction 逐字相同；同时每个证据字段都从载体重算（哈希 / 日志内容 / AC / SHA）——
//     packet 丢证据或改写证据会让它取假。

/** 一个样本的 A/B 读数。 */
export interface PromptCompactionSample {
  kind: "first" | "retry";
  task: string;
  oldChars: number;
  newChars: number;
  oldTokens: number;
  newTokens: number;
  tokenReductionPct: number;
  coverage: { covered: number; total: number; missing: string[] };
  safetyBoundariesPresent: boolean;
  safetyBoundariesMissing: string[];
  /** 证据是否从载体独立重算一致（哈希 / 日志内容 / AC / SHA）。 */
  evidenceVerified: boolean;
  evidenceProblems: string[];
  classification: string | null;
  nextAction: string | null;
  classificationConsistent: boolean;
  nextActionConsistent: boolean;
}

export interface PromptCompactionReplay {
  schema: "quay.prompt-compact-replay/v1";
  generatedAt: string;
  tokenEstimator: string;
  inputs: {
    root: string;
    outcomesSha256: string | null;
    outcomesRecords: number;
    taskFiles: number;
    firstSamples: number;
    retrySamples: number;
    nowMs: number;
  };
  thresholds: { minSamples: number; minRetries: number; minReductionPct: number };
  summary: {
    samples: { total: number; first: number; retry: number };
    tokens: {
      oldP50: number | null;
      newP50: number | null;
      oldP95: number | null;
      newP95: number | null;
      p50ReductionPct: number | null;
      p95ReductionPct: number | null;
    };
    coveragePct: number | null;
    safetyBoundariesComplete: boolean;
    classificationConsistencyPct: number | null;
    nextActionConsistencyPct: number | null;
    evidenceVerifiedPct: number | null;
    decision: "maintain" | "enable-candidate";
    reasons: string[];
  };
  samples: PromptCompactionSample[];
}

/** token 估计器（确定性、可复核）：`ceil(utf8Bytes / 4)`。 */
export function estimatePromptTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

function pctDrop(oldValue: number | null, newValue: number | null): number | null {
  if (oldValue === null || newValue === null || oldValue === 0) return null;
  return Number((((oldValue - newValue) / oldValue) * 100).toFixed(2));
}

/** 决策（AC5）：样本不足 ⇒ maintain；token 降幅 <25% ⇒ maintain；证据覆盖/安全边界/一致性任一不达
 *  100% ⇒ maintain（不启用）；即使逐 prompt 门槛全过，统一 tasks/h + guardrail 的【生产 A/B】未测 ⇒
 *  仍 maintain（⛔ 不以一次 replay 切换生产默认）。 */
export function decidePromptCompaction(
  summary: Pick<PromptCompactionReplay["summary"], "samples" | "tokens" | "coveragePct" | "safetyBoundariesComplete" | "classificationConsistencyPct" | "nextActionConsistencyPct">,
  opts: { minSamples: number; minRetries: number; minReductionPct: number; productionAbPassed: boolean },
): { decision: "maintain" | "enable-candidate"; reasons: string[] } {
  const reasons: string[] = [];
  if (summary.samples.total < opts.minSamples) reasons.push(`real samples ${summary.samples.total} < ${opts.minSamples}`);
  if (summary.samples.retry < opts.minRetries) reasons.push(`real retry samples ${summary.samples.retry} < ${opts.minRetries}`);
  if ((summary.tokens.p50ReductionPct ?? 0) < opts.minReductionPct) reasons.push(`P50 token drop ${summary.tokens.p50ReductionPct ?? "n/a"}% < ${opts.minReductionPct}%`);
  if ((summary.tokens.p95ReductionPct ?? 0) < opts.minReductionPct) reasons.push(`P95 token drop ${summary.tokens.p95ReductionPct ?? "n/a"}% < ${opts.minReductionPct}%`);
  if (summary.coveragePct !== 100) reasons.push(`evidence coverage ${summary.coveragePct ?? "n/a"}% < 100%`);
  if (!summary.safetyBoundariesComplete) reasons.push("a safety boundary is missing from the compact rendering");
  if (summary.classificationConsistencyPct !== 100) reasons.push(`retry classification consistency ${summary.classificationConsistencyPct ?? "n/a"}% < 100%`);
  if (summary.nextActionConsistencyPct !== 100) reasons.push(`next-action consistency ${summary.nextActionConsistencyPct ?? "n/a"}% < 100%`);
  if (reasons.length > 0) return { decision: "maintain", reasons };
  if (!opts.productionAbPassed) {
    reasons.push("per-prompt gates pass, but the unified tasks/h + first-landing/rework/regression/human-intervention A/B has no production reading yet — production default stays OFF (AC5)");
    return { decision: "maintain", reasons };
  }
  reasons.push("per-prompt gates and the unified production A/B both pass");
  return { decision: "enable-candidate", reasons };
}

/** 真实载体上的 A/B replay（CLI：`--prompt-compact-replay --out <path>`）。只读载体，写一个 artifact。 */
export function replayPromptCompaction(opts: {
  root: string;
  firstLimit?: number;
  retryLimit?: number;
  nowMs?: number;
  productionAbPassed?: boolean;
}): PromptCompactionReplay {
  const root = path.resolve(opts.root);
  const firstLimit = opts.firstLimit ?? 40;
  const retryLimit = opts.retryLimit ?? 40;
  const nowMs = opts.nowMs ?? Date.now();
  const outcomesPath = path.join(root, WORKER_OUTCOME_REL);
  const outcomesSha = fileSha256(outcomesPath);

  // ── 真实 retry 样本：每个任务取【最后一条】exited-not-landed 记录 ──
  const records: Array<{ task: string; record: Record<string, unknown>; ts: string }> = [];
  let outcomesRecords = 0;
  try {
    for (const line of fs.readFileSync(outcomesPath, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      outcomesRecords += 1;
      let rec: unknown;
      try {
        rec = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (!rec || typeof rec !== "object") continue;
      const r = rec as Record<string, unknown>;
      if (r.final_state !== "exited-not-landed" || typeof r.task !== "string") continue;
      records.push({ task: r.task, record: r, ts: typeof r.ts === "string" ? r.ts : "" });
    }
  } catch {
    // 载体不可读 ⇒ 0 个 retry 样本（决策因此 maintain；⛔ 不补零成「无失败」）。
  }
  const byTask = new Map<string, { record: Record<string, unknown>; ts: string }>();
  for (const r of records) byTask.set(r.task, { record: r.record, ts: r.ts });
  const retryTasks = fs.existsSync(path.join(root, "tasks"))
    ? [...byTask.entries()]
        .filter(([task]) => fs.existsSync(path.join(root, "tasks", `${task}.md`)))
        .sort((a, b) => (a[1].ts < b[1].ts ? 1 : a[1].ts > b[1].ts ? -1 : a[0].localeCompare(b[0])))
        .slice(0, retryLimit)
        .map(([task]) => task)
    : [];

  // ── 真实 first 样本：没有失败记录的真实任务文件 ──
  const taskFiles = fs.existsSync(path.join(root, "tasks"))
    ? fs.readdirSync(path.join(root, "tasks")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3))
    : [];
  const firstTasks = taskFiles
    .filter((t) => !byTask.has(t))
    .slice()
    .sort((a, b) => {
      const ma = fs.statSync(path.join(root, "tasks", `${a}.md`)).mtimeMs;
      const mb = fs.statSync(path.join(root, "tasks", `${b}.md`)).mtimeMs;
      return mb - ma || a.localeCompare(b);
    })
    .slice(0, firstLimit);

  const samples: PromptCompactionSample[] = [];

  const measure = (
    kind: "first" | "retry",
    task: string,
    oldPrompt: string,
    packet: WorkerPacket,
  ): void => {
    const newPrompt = renderWorkerPacket(packet);
    const validation = validateWorkerPacket(packet);
    const boundary = packetSafetyBoundariesPresent(newPrompt);
    const evidenceProblems: string[] = [];
    // 证据独立重算：packet 的每个 present 证据都必须从载体重新读得到相同值。
    const bodyRead = readTaskBodyForPacket(root, task);
    if (packet.taskBodySha256.state === "present" && packet.taskBodySha256.value !== bodyRead.sha256) {
      evidenceProblems.push("taskBodySha256 does not match the task file on disk");
    }
    if (packet.baseSha.state === "present" && packet.baseSha.value !== gitRevParseSync(root, packet.mergeTarget)) {
      evidenceProblems.push("baseSha does not match the merge target on disk");
    }
    if (packet.candidateSha.state === "present" && packet.candidateSha.value !== gitRevParseSync(root, `task/${task}`)) {
      evidenceProblems.push("candidateSha does not match the task branch on disk");
    }
    const acRead = readRemainingAcItems(root, task);
    if (packet.remainingAc.state === "present" && (packet.remainingAc.checked !== acRead.checked || packet.remainingAc.total !== acRead.total)) {
      evidenceProblems.push("remainingAc does not match the task file on disk");
    }
    if (packet.failure && packet.failure.logRef.state === "present" && packet.failure.logRef.value) {
      if (packet.failure.logSha256.value !== fileSha256(packet.failure.logRef.value)) {
        evidenceProblems.push("logSha256 does not match the referenced log file");
      }
    }
    // 判定一致性：独立重算 judgeRetryExemption / decideExitedNotLandedAction。
    let classification: string | null = null;
    let nextAction: string | null = null;
    let classificationConsistent = true;
    let nextActionConsistent = true;
    if (kind === "retry") {
      const record = byTask.get(task)?.record ?? null;
      if (record !== null) {
        const judgment = judgeRetryExemption(root, task, record, { nowMs });
        const action = decideExitedNotLandedAction(root, task, record, judgment, { nowMs });
        classification = judgment.verdict;
        nextAction = action.kind;
        classificationConsistent = packet.failure?.classification === classification;
        nextActionConsistent = packet.failure?.nextAction === nextAction;
      }
    }
    const oldTokens = estimatePromptTokens(oldPrompt);
    const newTokens = estimatePromptTokens(newPrompt);
    const covered = validation.coverage.filter((r) => r.state === "present" || r.state === "not-applicable").length;
    samples.push({
      kind,
      task,
      oldChars: oldPrompt.length,
      newChars: newPrompt.length,
      oldTokens,
      newTokens,
      tokenReductionPct: pctDrop(oldTokens, newTokens) ?? 0,
      coverage: { covered, total: validation.coverage.length, missing: validation.missing },
      safetyBoundariesPresent: boundary.allPresent,
      safetyBoundariesMissing: boundary.missing,
      evidenceVerified: evidenceProblems.length === 0,
      evidenceProblems,
      classification,
      nextAction,
      classificationConsistent,
      nextActionConsistent,
    });
  };

  for (const task of retryTasks) {
    const state = continueStateForTaskUnchecked(root, task);
    const oldPrompt = buildContinueWorkerPrompt(task, root, state);
    measure("retry", task, oldPrompt, buildWorkerPacket(task, root, { mode: "retry", nowMs }));
  }
  for (const task of firstTasks) {
    const oldPrompt = buildWorkerPrompt(task, root);
    measure("first", task, oldPrompt, buildWorkerPacket(task, root, { mode: "first", nowMs }));
  }

  const oldTokens = samples.map((s) => s.oldTokens);
  const newTokens = samples.map((s) => s.newTokens);
  const oldP50 = quantile(oldTokens, 0.5);
  const newP50 = quantile(newTokens, 0.5);
  const oldP95 = quantile(oldTokens, 0.95);
  const newP95 = quantile(newTokens, 0.95);
  const coveragePct = samples.length
    ? Number(((samples.filter((s) => s.coverage.missing.length === 0).length / samples.length) * 100).toFixed(2))
    : null;
  const classificationConsistencyPct = samples.length
    ? Number(((samples.filter((s) => s.classificationConsistent).length / samples.length) * 100).toFixed(2))
    : null;
  const nextActionConsistencyPct = samples.length
    ? Number(((samples.filter((s) => s.nextActionConsistent).length / samples.length) * 100).toFixed(2))
    : null;
  const evidenceVerifiedPct = samples.length
    ? Number(((samples.filter((s) => s.evidenceVerified).length / samples.length) * 100).toFixed(2))
    : null;
  const thresholds = { minSamples: 30, minRetries: 10, minReductionPct: 25 };
  const summaryBase = {
    samples: {
      total: samples.length,
      first: samples.filter((s) => s.kind === "first").length,
      retry: samples.filter((s) => s.kind === "retry").length,
    },
    tokens: {
      oldP50,
      newP50,
      oldP95,
      newP95,
      p50ReductionPct: pctDrop(oldP50, newP50),
      p95ReductionPct: pctDrop(oldP95, newP95),
    },
    coveragePct,
    safetyBoundariesComplete: samples.every((s) => s.safetyBoundariesPresent),
    classificationConsistencyPct,
    nextActionConsistencyPct,
    evidenceVerifiedPct,
  };
  const decision = decidePromptCompaction(summaryBase, {
    ...thresholds,
    productionAbPassed: opts.productionAbPassed ?? false,
  });
  return {
    schema: "quay.prompt-compact-replay/v1",
    generatedAt: new Date(nowMs).toISOString(),
    tokenEstimator: "ceil(utf8Bytes / 4) — deterministic approximation; char counts are recorded alongside",
    inputs: {
      root,
      outcomesSha256: outcomesSha,
      outcomesRecords,
      taskFiles: taskFiles.length,
      firstSamples: firstTasks.length,
      retrySamples: retryTasks.length,
      nowMs,
    },
    thresholds,
    summary: { ...summaryBase, decision: decision.decision, reasons: decision.reasons },
    samples,
  };
}


/** workerArgvForTask 的异步版（常驻循环体用）：覆盖语义同同步版（exact > prefix > 缺省 launchArgv），
 *  prompt 经 workerPromptForTaskAsync 取（⛔ 同步版走 continueStateForTask 的 spawnSync git）。 */
export async function workerArgvForTaskAsync(task: string, root: string, opts: WorkerCmdOptions = { prefix: null, exact: null }): Promise<string[]> {
  return (await workerArgvForTaskWithSourceAsync(task, root, opts)).argv;
}

/** 同 `workerArgvForTaskAsync`，但同时给出 **argv 由哪一层产生**（AC4 的「CLI 参数层」覆盖来源）。
 *  ⛔ 覆盖分支只有这一份实现（上面的 `workerArgvForTaskAsync` 转调本函数）——两处各写一遍的话，
 *  「exact 覆盖却仍被标成 launchArgv」这种 provenance 撒谎就不会被任何测试取假。 */
export async function workerArgvForTaskWithSourceAsync(
  task: string,
  root: string,
  opts: WorkerCmdOptions = { prefix: null, exact: null },
): Promise<{ argv: string[]; source: ArgvSource }> {
  return workerArgvFromPrompt(await workerPromptForTaskAsync(task, root), root, opts);
}

/** 常见信号的 shell 惯例退出码（128+signum）；未知信号给 0（被杀本身已是非零）。 */
export function signalExitCode(signal: string): number {
  const map: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15 };
  return map[signal] ?? 0;
}

/**
 * 并发上限（AC116 阶段 2 ①）：显式 N 优先 → 声明式配置 cap（driver-config 单一真相源，AC155——
 * ⛔ 不再读 QUAY_MAX_TASK_SUBAGENTS env）→ 任务数（无字面量，不依赖宿主规格）。驱动数自己的
 * 子进程，达 cap 则等一个结束再起下一个。`configCap` = 调用方经 driverCap(root,"worker") 现读的
 * drivers.yml cap（纯函数，不自己碰 fs/env）。
 */
export function resolveConcurrency(
  explicit: number | undefined,
  taskCount: number,
  configCap?: number,
): number {
  if (explicit != null && Number.isInteger(explicit) && explicit >= 1) return explicit;
  if (configCap != null && Number.isInteger(configCap) && configCap >= 1) return configCap;
  return Math.max(1, taskCount);
}

/** 解析 --timeout <ms>（毫秒）。缺省/非法 → 0 = 无超时（SPEC §4④ 先无阈值）。 */
export function parseTimeoutMs(raw: string | undefined): number {
  if (raw == null) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 解析 --interval <ms>（常驻循环无在飞 worker 且瞬时 WAIT 时的轮询间隔）。缺省 = drivers.yml 的
 *  interval_ms（root 缺省时回退 RESIDENT_INTERVAL_MS_DEFAULT 常量）；非法（非有限 / 负数）⇒ 缺省
 *  （⛔ 不因 flag 拼写炸常驻循环）。 */
export function parseIntervalMs(raw: string | undefined, root?: string): number {
  const def = root ? loadDriverConfig(root).worker.intervalMs : RESIDENT_INTERVAL_MS_DEFAULT;
  if (raw == null) return def;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : def;
}

/** 解析 `--dispatch-wake-mode <polling|event>`（gap-event-dispatch-wakeup-fallback）。缺省/非法 ⇒
 *  `polling` —— **生产默认必须是 polling**（只在统一 tasks/h +10%/95% CI 与四项 guardrail 通过后才可
 *  切换；当前 72h 读数是 MAINTAIN）。⛔ 不因 flag 拼写改变生产默认。 */
export function parseDispatchWakeMode(raw: string | undefined): "polling" | "event" {
  return raw === "event" ? "event" : "polling";
}

/** 解析 `--dispatch-wake-debounce-ms <ms>`；缺省/非法 ⇒ 250（WAKE_EVENT_COALESCE_MS_DEFAULT）。 */
export function parseDispatchWakeDebounceMs(raw: string | undefined): number {
  if (raw == null) return WAKE_EVENT_COALESCE_MS_DEFAULT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : WAKE_EVENT_COALESCE_MS_DEFAULT;
}

/** 解析 --reconcile-interval <s>（秒，协调地板周期）。缺省 = drivers.yml 的 reconcile_interval_secs
 *  （root 缺省时回退 RECONCILE_INTERVAL_SECS_DEFAULT 常量，保守）；非法（非有限 / 负数）⇒ 缺省
 *  （⛔ 不因 flag 拼写炸常驻循环）。返回毫秒（内部统一用 ms）。 */
export function parseReconcileIntervalSecs(raw: string | undefined, root?: string): number {
  const def = root ? loadDriverConfig(root).worker.reconcileIntervalSecs : RECONCILE_INTERVAL_SECS_DEFAULT;
  if (raw == null) return def * 1000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) * 1000 : def * 1000;
}

/** 解析 --max-retries <n>（重试上限，gap-worker-driver-retry-cap-not-wired）。缺省 RETRY_CAP_DEFAULT
 *  （与 promotion 的 --max-fix-retries 同值单一真相源）；非法（非正整数）⇒ 缺省（⛔ 不因 flag 拼写
 *  炸常驻循环——与本文件其它 parse* 助手的 fail-to-default 约定一致）。 */
export function parseMaxRetries(raw: string | undefined): number {
  if (raw == null) return RETRY_CAP_DEFAULT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : RETRY_CAP_DEFAULT;
}

/** environment-fatal 的 halted_by 取值（控制态里的停机主体，人/`quay driver start` 拒绝时读它）。 */
export const ENVIRONMENT_FATAL_HALTED_BY = "worker-driver:environment-fatal";

// `environmentFatalHaltReason` 的形态已迁到 `worker-pool.ts`（AC-915：内置 environment-fatal 处理单元的
// `plan()` 要用它）——顶部 re-export 旧名字，消费者 import 面逐字不变。`haltForEnvironmentFatal`（写控制态）
// 留在本文件：那是磁盘动作，pool 只声明 `halt` 转移。

/** environment-fatal ⇒ driver 自己 halt（写 `.quay/worker-control.json` halted:true + 原因与签名原文）。
 *  语义与 `quay driver drain` 同一条路（applyHalt ⇒ 派发环 spawn 前读到 halted ⇒ 停【新】派发，
 *  ⛔ 不杀在飞 worker）。⛔ 不翻转任何任务状态——那是「任务级缺陷」的动作，本条正是要把它与环境故障
 *  分开；⛔ 也不计入快速死亡计数（调用方在 recordQuickDeathBackoff 的 environment-fatal 分支里不碰
 *  counts）。`halt_reason` 是控制态的附加字段（kernel 的 ControlState 只认 halted/halted_by/halted_at，
 *  未知键在读回时被 mergeControlState 丢弃）——它落盘供人读，⛔ 不参与任何判定。 */
export function haltForEnvironmentFatal(root: string, reason: string, nowIso = new Date().toISOString()): string {
  const { state } = readControlState(root, process.env, CONTROL_STATE_REL);
  const next: ControlState & { halt_reason: string } = {
    ...applyHalt(state, ENVIRONMENT_FATAL_HALTED_BY, true, nowIso),
    halt_reason: reason,
  };
  return writeControlState(root, next, CONTROL_STATE_REL);
}

/** 解析 --quick-death-ms <ms>（快速死亡墙钟阈值）。缺省/非法 ⇒ 缺省（fail-to-default 约定）。 */
export function parseQuickDeathMs(raw: string | undefined): number {
  if (raw == null) return QUICK_DEATH_BACKOFF_DEFAULT.quickDeathMs;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : QUICK_DEATH_BACKOFF_DEFAULT.quickDeathMs;
}

/** 解析 --backoff-base-ms <ms>（指数退避底数）。缺省/非法 ⇒ 缺省（fail-to-default 约定）。 */
export function parseBackoffBaseMs(raw: string | undefined): number {
  if (raw == null) return QUICK_DEATH_BACKOFF_DEFAULT.baseBackoffMs;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : QUICK_DEATH_BACKOFF_DEFAULT.baseBackoffMs;
}

/** 解析 --backoff-max-ms <ms>（指数退避封顶）。缺省/非法 ⇒ 缺省（fail-to-default 约定）。 */
export function parseBackoffMaxMs(raw: string | undefined): number {
  if (raw == null) return QUICK_DEATH_BACKOFF_DEFAULT.maxBackoffMs;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : QUICK_DEATH_BACKOFF_DEFAULT.maxBackoffMs;
}

/** 解析 --backoff-threshold <n>（连续快速死亡 M 次才开始退避）。缺省/非法 ⇒ 缺省（fail-to-default）。 */
export function parseBackoffThreshold(raw: string | undefined): number {
  if (raw == null) return QUICK_DEATH_BACKOFF_DEFAULT.backoffThreshold;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : QUICK_DEATH_BACKOFF_DEFAULT.backoffThreshold;
}

/** 一次「主检出脏状态观察 + stash 决策」的结果（gap-worker-driver-stashifdirty-stashes-others-
 *  uncommitted AC1：stashed 恒 false——驱动【不】stash 共享主检出；files 列出观察到的脏文件供观测，
 *  与「检出干净」的 files=[] 区分）。⛔ 绝不 discard。 */
export interface StashResult {
  stashed: boolean;
  files: string[];
  error: string | null;
}

/**
 * 主检出脏状态归属检查（gap-worker-driver-stashifdirty-stashes-others-uncommitted AC1）：驱动【不】
 * stash 主检出的任何未提交改动。归属判据是结构性的、非逐路径猜：驱动自己的写入全在 .quay/
 * （gitignored）⇒ 主检出上【可被 `git stash --include-untracked` 卷走的】脏改动（tracked 未提交 +
 * untracked 非忽略）一律属 manager/outer，stash 它们 = 卷走他人工作（本缺陷）。故本函数只观察、
 * 恒不 stash（stashed=false），files 仍列出脏文件（供 --json 观测：驱动看见了脏、但正确地不碰）。
 * ff 前的干净判据由 ff-merge.ts 模块自持（含 promotion status-flip 自动收敛），非驱动代劳。
 * 非 git 仓库 ⇒ no-op（阶段 1 测试的临时目录不是仓库）。⛔ 不 discard（不做 checkout -- . /
 * reset --hard / clean）。
 */
export function stashIfDirty(root: string): StashResult {
  const inRepo = spawnSync("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" });
  if (inRepo.status !== 0) return { stashed: false, files: [], error: null };
  const before = spawnSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" });
  if (before.status !== 0) return { stashed: false, files: [], error: (before.stderr || "").trim() || "git status failed" };
  const files = String(before.stdout ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  // 有脏改动也【不】stash——它们不属于驱动。stashed 恒 false；files 供观测（⛔ 不碰这些文件）。
  return { stashed: false, files, error: null };
}

/** 因 halt 未派发的任务也落一条 outcome（final_state=not-dispatched，⛔ 不静默丢任务）。 */
export function computeHaltedOutcome({
  task,
  selectorReason,
  runId,
  nowMs,
  inFlightCount = 0,
}: {
  task: string;
  selectorReason: string;
  runId: string;
  nowMs: number;
  inFlightCount?: number;
}): ReturnType<typeof computeOutcome> {
  const iso = new Date(nowMs).toISOString();
  return {
    ts: iso,
    task,
    selector_reason: selectorReason,
    exit_code: null,
    signal: null,
    wall_clock_ms: 0,
    final_state: "not-dispatched",
    failure_reason: "dispatch halted (MCP halt) — no worker spawned; in-flight workers untouched",
    started_at: iso,
    ended_at: iso,
    worker_pid: null,
    run_id: runId,
    in_flight_count: inFlightCount,
    timed_out: false,
    session_id: null, // 未 spawn ⇒ 无 transcript 会话（诚实 null，⛔ 不伪造成「有会话」）
  };
}

/** 纯函数：解析多任务输入 → { tasks, selectorReason, runPrefix, workerCmdOpts } 或 { error }。 */
export function resolveRun({
  tasks,
  reason,
  workerCmd,
  workerCmdExact,
  root,
  runId,
  nowMs,
}: {
  tasks: string[];
  reason: string | undefined;
  workerCmd: string | undefined;
  workerCmdExact: string | undefined;
  root: string;
  runId: string | undefined;
  nowMs: number;
}) {
  const taskIds = (tasks ?? []).map((t) => t.trim()).filter(Boolean);
  if (taskIds.length === 0) {
    return { error: "no --task given in explicit mode (pass --task <id> [--task <id> …]; omit --task to run the resident selection loop)" };
  }
  const selectorReason = (reason && reason.trim()) || "explicit --task selection";
  const prefix = workerCmd != null ? workerCmd.trim() : null;      // --worker-cmd（前缀，prompt 追加）
  const exact = workerCmdExact != null ? workerCmdExact.trim() : null; // --worker-cmd-exact（整体替换，测试专用）
  if ((prefix !== null && splitArgs(prefix).length === 0) || (exact !== null && splitArgs(exact).length === 0)) {
    return { error: "empty worker command" };
  }
  return { taskIds, selectorReason, runPrefix: runId || `fm-${nowMs}`, workerCmdOpts: { prefix, exact } };
}

// ── worker 单例运行（含超时） ─────────────────────────────────────────────────────────────────────

export interface WorkerRunResult {
  taskId: string;
  outcome: ReturnType<typeof computeOutcome>;
  exitCode: number;
  /** 快速死亡判定（由常驻环注入的回调产出，见 QuickDeathJudge）。⛔ 缺键 = 没注入回调（批量路径 /
   *  孤儿 adopt 路径）≠「判过且无结论」——前者由调用方自行记录，后者是 cause: null。 */
  quickDeath?: ReturnType<typeof recordQuickDeathBackoff>;
}

/** 快速死亡判定回调（常驻环注入 runOneWorker）：**判定必须在写载体【之前】发生**——否则一条真正触发
 *  environment-fatal 的记录，其载体的 `quick_death_cause` 会按【逐记录的无状态重算】写成 ordinary，
 *  于是「driver 因它而停」与「载体说它是普通死亡」并存，读载体的人看不到真因（正是本任务要修的那类
 *  「载体里出现 0 次」的证据缺口）。回调同时承担状态记账（计数/退避/签名观测），⛔ 调用方不得再记一次。 */
export type QuickDeathJudge = (
  outcome: ReturnType<typeof computeOutcome>,
  stderrTail: string | null,
) => ReturnType<typeof recordQuickDeathBackoff> | null;

/** 原子追加 worker pid 到 pid-file（观测抓手）：读-改-写 tmp 再 rename，外部读者绝不读到半截/空文件。
 *  非原子的 appendFileSync 会在 open(O_CREAT) 与 write 之间暴露【空文件窗口】——全量 suite 高并发下
 *  外部轮询（worker-driver.test.mjs halt-mid 用例）读到 existsSync=true 但内容为空 ⇒ Number("")=0
 *  误判「未写 pid」假红（gap-ac140 回归）。本进程内全同步调用 ⇒ 无并发交错，rename 保证原子可见。 */
function appendWorkerPid(pidFile: string, workerPid: number): void {
  try {
    const file = path.resolve(pidFile);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    fs.writeFileSync(tmp, existing + `${workerPid}\n`, "utf8");
    fs.renameSync(tmp, file);
  } catch {
    /* pid-file 是观测抓手，写失败不改变主流程 */
  }
}

// ── dispatch 持久记录：实现 + 契约已抽到 driver-shared.ts ─────────────────────────────────────────
//
// WHY 抽走（gap-worker-dispatch-carrier-owner-and-contract-unregistered）：duration-report 必须用【同一份】
// classifyOrphanDispatch 判「在飞 / 残留」，而 `worker-driver → relaxed-dispatch-ledger → duration-report`
// 已是一条值边 ⇒ duration-report 反向 import 本文件会成值环。载体的类型 / 读写 / 只读三态判定
// （live / residue / not-evaluated）与 worker 进程身份判定现住 driver-shared.ts，本文件 re-export 保持
// 旧 import 面（worker-driver.test.mjs 等逐字不变）。
// 契约正文（写入时机 / 原子性 / 版本标记 / 三态语义 / 不含 phase 的边界）→ docs/references/worker-dispatch-carrier.md。

/** reconcile 该处理的孤儿 dispatch 清单：store 里、但不在本驱动内存 running 的条目。⛔ 记录缺失（driver
 *  从未见过，如手工起的 worker）⇒ 不在 store ⇒ 天然跳过、不越权接管；running 中的本驱动在飞 dispatch ⇒
 *  由 runOneWorker 管理（spawn 写、终态清），⛔ 不重复 adopt/finalize。纯函数，可单测。 */
export function orphanDispatchCandidates(
  store: Record<string, DispatchRecord>,
  runningTasks: string[],
): Array<{ taskId: string; record: DispatchRecord }> {
  const out: Array<{ taskId: string; record: DispatchRecord }> = [];
  for (const [taskId, record] of Object.entries(store)) {
    if (runningTasks.includes(taskId)) continue;
    out.push({ taskId, record });
  }
  return out;
}

/** 孤儿 finalize 终态 outcome（pid 已死 / 被复用 / 无法判定 / 仍在飞）。final_state=failed（非 completed），
 *  failure_reason 点名「driver 重启期间孤儿化、reconcile 发现已退出」——与存活 driver 亲眼观察到的异常死亡
 *  （"worker exited with code N" / "worker killed by SIGx"）在 reason 上可区分（AC2）。exit_code 诚实
 *  记 null（读不懂，⛔ 不伪造）。
 *
 *  🔴 2026-09-13 修复（gap-reconcile-finalizes-live-worker-as-exited-and-double-dispatches-same-task）：
 *  本函数此前**无条件**写「already exited」——那是一句【断言】，不是【测量】（硬规则 4：结构上不可能取假
 *  的量不是测量）。实测代价：quay-fleet 上它把仍在飞（/proc 可读、etime 163s、CPU 23s）的 pid 3653433
 *  写成「already exited」，随后同任务被派了第二个 worker，两个 worker 共用一份 git 检出。现在先实测
 *  /proc（probePidLiveness），三个取值产出三条**互不同形**的 reason，并把取值落进
 *  `orphan_pid_liveness` 字段（机器可读；⛔ 不让下游去正则抠中文/英文措辞）。
 *   - "exited" ：pid 确已不在 ⇒ 保留原措辞（下游/既有断言按它判读，⛔ 不改）。
 *   - "alive"  ：pid 仍在 ⇒ ⛔ 不得声称已退出；这是「finalize 本不该发生」的自证（应改走 adopt）。
 *   - "unknown"：/proc 读不到 ⇒ ⛔ 不得与上两者任一同形，明写「未测量」。
 *  另：「存活但已不是本任务的 worker」（pid 复用）仍归 "alive" 的措辞面——它确实活着，只是不是我们的；
 *  出于 AC1 的双向对照要求，任何 alive 取值都不得含 "already exited"。 */
export type OrphanPidLiveness = PidLiveness;

export function computeOrphanFinalizedOutcome(opts: {
  task: string;
  selectorReason: string;
  runId: string;
  workerPid: number;
  startedAtMs: number;
  endedAtMs: number;
  /** /proc 存活探测的测试缝（缺省 /proc）。 */
  procDir?: string;
}): ReturnType<typeof computeOutcome> & { orphan_pid_liveness: OrphanPidLiveness } {
  const liveness = probePidLiveness(opts.workerPid, opts.procDir ?? "/proc");
  const failureReason =
    liveness === "exited"
      ? `orphaned worker finalized by reconcile: driver restarted mid-flight and worker pid ${opts.workerPid} already exited (or was recycled) before a new instance could adopt it`
      : liveness === "alive"
        ? `orphaned worker finalized by reconcile: driver restarted mid-flight and worker pid ${opts.workerPid} was STILL ALIVE at the reconcile probe — its death was NOT measured; a live worker must be adopted, not finalized`
        : `orphaned worker finalized by reconcile: driver restarted mid-flight and worker pid ${opts.workerPid} liveness UNKNOWN — /proc was not readable, so its death was NOT measured and is NOT claimed`;
  return {
    ts: new Date(opts.endedAtMs).toISOString(),
    task: opts.task,
    selector_reason: opts.selectorReason,
    exit_code: null,
    signal: null,
    wall_clock_ms: opts.endedAtMs - opts.startedAtMs,
    final_state: "failed",
    failure_reason: failureReason,
    started_at: new Date(opts.startedAtMs).toISOString(),
    ended_at: new Date(opts.endedAtMs).toISOString(),
    worker_pid: opts.workerPid,
    run_id: opts.runId,
    in_flight_count: 0,
    timed_out: false,
    session_id: null,
    orphan_pid_liveness: liveness,
  };
}

/** adopt 后 worker 退出（含超时）的终态 outcome。⛔ 不直调 computeOutcome：adopted 孤儿非本驱动子进程、
 *  exit code 不可观测，computeOutcome 的 `exitCode !== 0` 分支会对 null 误判 "exited with code null"。
 *  三态：timed-out（沿用原始截止时刻到期 SIGTERM）/ completed（落地判定 verified）/ exited-not-landed
 *  （未落地，worktree 保留供续做）。exit_code 诚实记 null。
 *
 *  ⚠️ 生产路径现只以 `timedOut:true` 调用（自然退出改走 resumeExitedOrphanFanIn 的退出后流水线——
 *  gap-adopted-live-orphan-exits-without-fan-in…）。`timedOut:false` 的两条分支保留为【修前那条
 *  "只读 task status" 终态】的可读参照：它是「被接管的 worker 结构上永远落不了地」的成因，负控制夹具
 *  直接以同一状态调用本函数即复现（⛔ 不删——否则修前形态只剩文字描述，没有可跑的对照）。 */
export function computeAdoptedOutcome(opts: {
  task: string;
  selectorReason: string;
  runId: string;
  workerPid: number;
  startedAtMs: number;
  endedAtMs: number;
  inFlightCount: number;
  timedOut: boolean;
  landing: DriverResult<LandingEvidence>;
}): ReturnType<typeof computeOutcome> {
  let finalState: string;
  let failureReason: string | null;
  if (opts.timedOut) {
    finalState = "timed-out";
    failureReason = `worker timed out and was SIGTERM'd (worktree preserved)`;
  } else if (opts.landing.state === "verified") {
    finalState = "completed";
    failureReason = null;
  } else {
    finalState = "exited-not-landed";
    failureReason = `adopted orphan worker exited (exit code unobservable) — ${opts.landing.reason ?? "task did not land"}`;
  }
  return {
    ts: new Date(opts.endedAtMs).toISOString(),
    task: opts.task,
    selector_reason: opts.selectorReason,
    exit_code: null,
    signal: null,
    wall_clock_ms: opts.endedAtMs - opts.startedAtMs,
    final_state: finalState,
    failure_reason: failureReason,
    started_at: new Date(opts.startedAtMs).toISOString(),
    ended_at: new Date(opts.endedAtMs).toISOString(),
    worker_pid: opts.workerPid,
    run_id: opts.runId,
    in_flight_count: opts.inFlightCount,
    timed_out: opts.timedOut,
    session_id: null,
  };
}

/** 孤儿 finalize（pid 已死 / 被复用 / 无法判定）：立刻补一条可区分的非 completed 终态 + 复用
 *  no-record-on-abnormal-death 的 orphan worktree 清理（cleanupOrphanWorktree）+ 清 dispatch 记录。同步、
 *  幂等。返回 outcome 供观测（resident loop 打 json 事件）。
 *
 *  🛑 存活闸（Plan 第 4 步「判为仍存活时不得 finalize」）：只要 /proc 实测该 pid **仍存活**就拒绝，
 *  ⛔ 不写假终态、⛔ 不清 worktree、⛔ 不清 dispatch 记录——原样留着让下一轮 adopt。
 *  ⚠️ 判据刻意是【与 worker 名无关的】probePidLiveness，不是 classifyOrphanDispatch：
 *  classifyOrphanDispatch 要先知道「本 workspace 的 worker 叫什么」，而名字解析失败正是本缺陷在第三方
 * 项目的成因（quay-fleet 改名 ⇒ 恒判 finalize）。用一个需要名字的判据去兜「名字可能解析错」的底，
 *  是空的——所以这里用名字无关的直接量（/proc 存在性），它不依赖任何配置即可取假。
 *  代价（已知并接受）：pid 被复用成一个长命进程时，这条记录会一直留着不 finalize（不破坏任何东西，
 *  只是残留）；等到该 pid 消失即自愈。取舍方向是「宁可留残留，⛔ 不判死活 worker」——反向的代价是
 *  删掉在飞 worker 正在写的 worktree + 清掉记录 ⇒ 同任务双派（正是本缺陷）。 */
export function finalizeOrphanDispatch(opts: {
  root: string;
  outcomeFile: string;
  record: DispatchRecord;
  /** 测试缝（缺省 /proc）。 */
  procDir?: string;
  /** 本 workspace 的 worker `-n` 名（缺省解析自 root 的 .quay/profiles.yml）。 */
  workerName?: string;
}): { outcome: ReturnType<typeof computeOutcome> & { orphan_pid_liveness: OrphanPidLiveness }; cleanup: OrphanCleanupResult | null; refusedLiveWorker: boolean } {
  const { root, outcomeFile, record } = opts;
  const procDir = opts.procDir ?? "/proc";
  const workerName = opts.workerName ?? resolveWorkerProcessName(root);
  const base = computeOrphanFinalizedOutcome({
    task: record.taskId,
    selectorReason: record.selectorReason,
    runId: record.runId,
    workerPid: record.workerPid,
    startedAtMs: record.startedAtMs,
    endedAtMs: Date.now(),
    procDir,
  });
  if (base.orphan_pid_liveness === "alive") {
    // 活着 ⇒ 不 finalize。⛔ 不 appendOutcome（那是假记录）/ 不清 worktree / 不清记录。
    return { outcome: base, cleanup: null, refusedLiveWorker: true };
  }
  // "unknown"（/proc 读不到）：留一条**不声称死亡**的记录释放掉 in-flight 影子（⛔ 不黑洞），
  // 但⛔ 不动 worktree——读不到进程表时无法证明没人在里面写（清理闸同样读不到，会误清）。
  const cleanup = base.orphan_pid_liveness === "unknown"
    ? null
    : cleanupOrphanWorktree(root, record.taskId, null, { finalState: "failed", exitCode: null }, workerName);
  const outcome = cleanup
    ? {
        ...base,
        worktree_cleaned: cleanup.removed,
        worktree_cleanup_error: cleanup.error,
        worktree_cleanup_skipped_live: cleanup.skippedLiveWorker,
        worktree_cleanup_has_commits: cleanup.hasCommits,
        worktree_cleanup_preserved_commits: cleanup.preservedForCommits,
        worktree_cleanup_sigterm_external: cleanup.sigtermExternal,
      }
    : base;
  // AC4：本函数【直接】落盘并返回 outcome —— 调用方（reconcile）只拿它发 json 事件，⛔ 不入 onWorkerFinished
  // 的 results ⇒ 这条 `failed: orphaned` 结构性不进重试上限计数（基建事件，不是任务质量信号）。
  // 【有产出】的死孤儿不走本函数（走 resumeExitedOrphanFanIn，其 outcome 经 onWorkerFinished 照常记账）。
  appendOutcomeToFile(outcomeFile, outcome);
  removeDispatchRecord(dispatchStoreFile(root), record.taskId);
  return { outcome, cleanup, refusedLiveWorker: false };
}

// ── 已落地孤儿的第三态：`already-landed` ⇒ 写 completed / already-merged，⛔ 不写 failed:orphaned ─────
// 事故（2026-12-13T13:51:14Z 落地、13:51:37Z anchor 自刷新打断 driver、13:54:13Z 新 driver 的 reconcile
// 把【已 ff 进 develop】的孤儿记成 `failed: orphaned` 并删掉 worktree+分支）：判据只看「分支相对 develop
// 还有提交吗」，而落地之后那个量**结构上**是空的 ⇒ 「没有产出」与「产物已在合并目标上」同形。
// 第三态把后者单列：它既不该跑 fan-in（没有要落地的东西），也不该记失败或清掉足迹当失败处理。
//
// 载体形状：`final_state:"completed"`（词表内取值，落盘闸照常校验）+ `landed_reason:"already-merged"`
// （**为什么**被记成完成——读者不必靠「有没有 mechanical_fan_in」去猜）+ `orphan_pid_liveness`（沿用
// 直接量：这条记录的依据是 /proc 实测到的 exited）+ `merge_target`（落在哪条分支上，可复核）。
// `exit_code` 诚实记 null（worker 退出码从未被观测，硬规则 3b），`mechanical_fan_in` 结构性缺席
// （本路径没跑 fan-in——⛔ 不伪造一份）。 */
export function computeOrphanAlreadyLandedOutcome(opts: {
  task: string;
  selectorReason: string;
  runId: string;
  workerPid: number;
  startedAtMs: number;
  endedAtMs: number;
  mergeTarget: string;
  /** /proc 存活探测的测试缝（缺省 /proc）。 */
  procDir?: string;
}): ReturnType<typeof computeOutcome> & {
  orphan_pid_liveness: OrphanPidLiveness;
  landed_reason: "already-merged";
  merge_target: string;
} {
  return {
    ts: new Date(opts.endedAtMs).toISOString(),
    task: opts.task,
    selector_reason: opts.selectorReason,
    exit_code: null,
    signal: null,
    wall_clock_ms: opts.endedAtMs - opts.startedAtMs,
    final_state: "completed",
    failure_reason: null,
    started_at: new Date(opts.startedAtMs).toISOString(),
    ended_at: new Date(opts.endedAtMs).toISOString(),
    worker_pid: opts.workerPid,
    run_id: opts.runId,
    in_flight_count: 0,
    timed_out: false,
    session_id: null,
    terminal: true,
    dispatched_at: new Date(opts.startedAtMs).toISOString(),
    orphan_pid_liveness: probePidLiveness(opts.workerPid, opts.procDir ?? "/proc"),
    landed_reason: "already-merged",
    merge_target: opts.mergeTarget,
  };
}

/** 已落地死孤儿的载体形状：completed 词表取值 + 为什么（landed_reason）+ 直接量（orphan_pid_liveness）
 *  + 落在哪条分支（merge_target）+ 清理读数（与 finalizeOrphanDispatch 的 worktree_cleanup_* 同款）。 */
export type AlreadyLandedOrphanOutcome = ReturnType<typeof computeOrphanAlreadyLandedOutcome> & {
  worktree_cleaned: boolean;
  worktree_cleanup_error: string | null;
  worktree_cleanup_skipped_live: boolean;
  worktree_cleanup_has_commits: boolean | null;
  worktree_cleanup_preserved_commits: boolean;
  worktree_cleanup_sigterm_external: boolean;
};

/** 已落地死孤儿的收尾：写 `completed`/`already-merged` 终态 + 清掉孤儿 worktree（有提交的仍按
 *  cleanupOrphanWorktree 的原有判据保留）+ 清 dispatch 记录。同步、幂等。
 *
 *  🛑 存活闸与 finalizeOrphanDispatch 逐字同源：`/proc` 实测**不是** exited ⇒ 拒绝（不写终态、不清
 *  worktree、不清记录）。分类器已经把 alive/unknown 挡在外面，这里再拦一次是【fail-closed 的第二道】——
 *  本函数是导出面，直接调用者绕得开分类器。 */
export function finalizeAlreadyLandedOrphan(opts: {
  root: string;
  outcomeFile: string;
  record: DispatchRecord;
  mergeTarget: string;
  /** 测试缝（缺省 /proc）。 */
  procDir?: string;
  /** 测试缝（缺省真实 /proc 枚举）。 */
  workerCmdlines?: string[] | null;
  /** 本 workspace 的 worker `-n` 名（缺省解析自 root 的 .quay/profiles.yml）。 */
  workerName?: string;
}): {
  /** 拒绝路径（未实测到 exited）没有清理读数 ⇒ 两种形状由 union 诚实分开，⛔ 不伪造 worktree_cleaned。 */
  outcome: AlreadyLandedOrphanOutcome | ReturnType<typeof computeOrphanAlreadyLandedOutcome>;
  cleanup: OrphanCleanupResult | null;
  refusedLiveWorker: boolean;
} {
  const { root, outcomeFile, record, mergeTarget } = opts;
  const workerName = opts.workerName ?? resolveWorkerProcessName(root);
  const base = computeOrphanAlreadyLandedOutcome({
    task: record.taskId,
    selectorReason: record.selectorReason,
    runId: record.runId,
    workerPid: record.workerPid,
    startedAtMs: record.startedAtMs,
    endedAtMs: Date.now(),
    mergeTarget,
    ...(opts.procDir ? { procDir: opts.procDir } : {}),
  });
  if (base.orphan_pid_liveness !== "exited") {
    // 未实测到「已退出」⇒ 不 finalize（同 finalizeOrphanDispatch 的存活闸）。
    return { outcome: base, cleanup: null, refusedLiveWorker: true };
  }
  const cleanup = cleanupOrphanWorktree(
    root,
    record.taskId,
    opts.workerCmdlines ?? null,
    { finalState: "completed", exitCode: 0 },
    workerName,
  );
  const outcome = {
    ...base,
    worktree_cleaned: cleanup.removed,
    worktree_cleanup_error: cleanup.error,
    worktree_cleanup_skipped_live: cleanup.skippedLiveWorker,
    worktree_cleanup_has_commits: cleanup.hasCommits,
    worktree_cleanup_preserved_commits: cleanup.preservedForCommits,
    worktree_cleanup_sigterm_external: cleanup.sigtermExternal,
  };
  // 与 finalizeOrphanDispatch 同一条纪律：本函数【直接】落盘，调用方只拿它发 json 事件，⛔ 不入
  // onWorkerFinished 的 results ⇒ 这条基建收尾结构性不进重试上限计数（"completed" 本也不在计数词表内）。
  appendOutcomeToFile(outcomeFile, outcome);
  removeDispatchRecord(dispatchStoreFile(root), record.taskId);
  return { outcome, cleanup, refusedLiveWorker: false };
}

// ── 死孤儿「有产出」⇒ 接管跑机械 fan-in（gap-reconcile-books-exited-orphan-with-commits-as-failed-
//    instead-of-adopting-its-fan-in）────────────────────────────────────────────────────────────────
// 缺陷（实测 2026-10-14，人授权 r5 anchor 接管间隙；81 次里 66 次 worktree 有提交）：一个 worker 在
// 【driver 重启 / anchor 接管的间隙内】退出，其 worktree 已有提交。旧 reconcile 只按「pid 已死」判
// finalize ⇒ 记 `failed: orphaned`、不跑机械 fan-in ⇒ 工作没丢（提交被保留、任务仍 ready），但
// ①结果被记成失败、不采纳；②任务白烧一整个 worker 会话重做 landing；③那条 failed 混进重试上限读的
// 连续未落地史。修法：已死 ∧ worktree 有产出 ⇒ 跑【与正常退出 worker 相同的】机械 fan-in——fan-in 本
// 就从 worktree 自身状态判落地（AC precheck / anti-drift / suite / ff），⛔ 不需要死进程的退出码。

/** 死孤儿的三态归宿（纯函数、可取假）：`"resume-fan-in"` / `"already-landed"` / `"finalize"`。
 *
 *  为什么必须是三态而不是布尔（硬规则 3）：旧判定只问「分支相对 develop 有提交吗」，而 2026-12-13T13:51Z
 *  的事故里【代码已经 ff 进 develop】，于是 `git log develop..task/<id>` 为空 ⇒ 布尔返回 false ⇒ 走
 *  finalize ⇒ 写 `failed: orphaned` 并 `cleanupOrphanWorktree` 删掉一个【已落地】的 worktree+分支。
 *  「没有产出」与「产物已经在合并目标上了」在这个量上同形；把后者单列成第三态是唯一能区分它们的形态。
 *
 *  判据顺序（每条都是直接量、都能取假）：
 *   ① `/proc` 实测 liveness ≠ "exited" ⇒ `finalize`（存活闸不动：alive / unknown 都不判死）。
 *   ② 合并目标 ref 上该任务 `status === "done"` ∧ 分支侧证明代码已在那里 ⇒ `already-landed`：
 *      - `task/<id>` 分支**缺失**（落地后 fan-in 删掉了它）⇒ 满足；
 *      - 分支 tip 存在且 `isShaAncestorOfBranch(tip, mergeTarget) === true` ⇒ 满足；
 *      - tip **读不懂**（git 失败）⇒ ⛔ 不满足（读不懂 ≠ 已落地，硬规则 3b）。
 *   ③ worktree 目录仍在 ∧ `taskBranchHasCommits === true` ⇒ `resume-fan-in`（原有行为逐字不变）。
 *   ④ 其余 ⇒ `finalize`（零提交 / 读不懂 / 无 worktree 三类都逐字保持 today 的行为）。
 *
 *  `mergeTarget` 用 `resolveTaskMergeTarget`（与 fan-in 的合并目标同一解析）——goal 分支落地的任务
 *  在 develop 上没有落地提交，拿 develop 判祖先会恒假。
 *
 *  ⛔ 没有 `shouldResumeExitedOrphan` 的兼容包装：布尔出口正是本缺陷的成因，保留它等于把
 *  「已落地」重新折叠回「没有产出」。 */
export type ExitedOrphanClass = "resume-fan-in" | "already-landed" | "finalize";

export function classifyExitedOrphan(opts: {
  root: string;
  taskId: string;
  record: DispatchRecord;
  /** /proc 存活探测的测试缝（缺省 /proc）。 */
  procDir?: string;
  /** 测试缝：合并目标解析（缺省 resolveTaskMergeTarget）。 */
  resolveMergeTarget?: (taskId: string, root: string) => string;
  /** 测试缝：ref 上的任务状态读法（缺省 task-schema 的 readTaskStatusAtRef）。 */
  statusAtRef?: (root: string, ref: string, taskId: string) => string | null;
  /** 测试缝：task 分支 tip 读数（缺省 readTaskBranchTip）。 */
  readBranchTip?: (root: string, taskId: string) => TaskBranchTipReading;
  /** 测试缝：祖先判定（缺省 isShaAncestorOfBranch）。 */
  isAncestor?: (root: string, sha: string, branch: string) => boolean | null;
}): ExitedOrphanClass {
  if (probePidLiveness(opts.record.workerPid, opts.procDir ?? "/proc") !== "exited") return "finalize";
  const resolveMergeTarget = opts.resolveMergeTarget ?? resolveTaskMergeTarget;
  const statusAtRef = opts.statusAtRef ?? readTaskStatusAtRef;
  const readBranchTip = opts.readBranchTip ?? readTaskBranchTip;
  const isAncestor = opts.isAncestor ?? isShaAncestorOfBranch;

  // ② 先判「已落地」：落在合并目标上、且分支侧证据一致（缺席或已是其祖先）。
  const mergeTarget = resolveMergeTarget(opts.taskId, opts.root);
  if (statusAtRef(opts.root, mergeTarget, opts.taskId) === "done") {
    const tip = readBranchTip(opts.root, opts.taskId);
    if (tip.state === "absent") return "already-landed";
    if (tip.state === "present" && isAncestor(opts.root, tip.sha, mergeTarget) === true) return "already-landed";
    // present 但非祖先 ⇒ 又有了新提交 / 合并目标没跟上 ⇒ 继续走下面；unreadable ⇒ 继续走下面。
  }

  // ③ 原有接管判据（三条直接量，缺一不可）。
  const paths = worktreePathsForTask(opts.root, opts.taskId);
  if (paths.length > 0 && paths[0] && taskBranchHasCommits(opts.root, opts.taskId) === true) return "resume-fan-in";

  // ④ 回落（逐字保持 today 的行为）。
  return "finalize";
}

/** 机械 fan-in 运行器的注入面（测试缝）。生产缺省 = spawnMechanicalFanIn（每任务 fresh 进程加载
 *  主检出 worker-driver.ts --mechanical-fan-in，与 finishAsync 同一入口、同一版本锚）。夹具据此
 *  替身化「一条真跑 suite 的 fan-in」（本仓库 suite 分钟级，单测不跑），生产路径永远走真入口。 */
export type MechanicalFanInRunner = (opts: {
  task: string;
  worktree: string;
  root: string;
  runId: string;
  mergeTarget: string;
}) => Promise<MechanicalFanInResult>;

/** resumed-after-exit 孤儿经机械 fan-in 的终态 outcome。
 *  ⛔ 不直调 computeOutcome：本路径的 worker 非本驱动子进程、**退出码从未被观测**（硬规则 3b），
 *  computeOutcome 的 `exitCode !== 0` 分支会对 null 误判 "worker exited with code null"——与
 *  computeAdoptedOutcome 同一个成因。终态词表与 finish() 的 exit-0 分支同形（verified ⇒ completed；
 *  其余 ⇒ exited-not-landed），但带 `adopted_after_exit: true` 标记，使「worker 自己的退出状态从未被
 *  观测」在载体里始终可见（⛔ 不伪装成一次正常的 exit 0）。exit_code 诚实记 null（读不懂，⛔ 不伪造）。
 *  ⏱ 三个终点字段（ts / ended_at / wall_clock_ms）取【fan-in 返回之后】的时刻（AC4），并由
 *  `fanin_ended_at` 单列 fan-in 自己的结束时刻——修前入口处取时刻，整段 fan-in 落在字段之外。 */
export function computeResumedAfterExitOutcome(opts: {
  task: string;
  selectorReason: string;
  runId: string;
  workerPid: number;
  startedAtMs: number;
  /** 本尝试的**终点**：调用方在【机械 fan-in 返回之后】才取（见 resumeExitedOrphanFanIn 的注释），
   *  于是 ts/ended_at/wall_clock_ms 覆盖整段 fan-in —— 与 `ended_at` 的既有语义一致。 */
  endedAtMs: number;
  /** 机械 fan-in 进程结束时刻；null = 本次没跑 fan-in（短路 / 无 worktree ⇒ 不适用，⛔ 不是未评估）。 */
  faninEndedAtMs: number | null;
  inFlightCount: number;
  landing: DriverResult<LandingEvidence>;
  /** AC 未全勾短路成因（== acShortCircuitVerdict 的 reason）；null = 未短路（fan-in 真跑过 / 无 worktree）。 */
  shortCircuitReason: string | null;
  /** 本次接管真跑过的机械 fan-in 结果（无 worktree / AC 短路 ⇒ null/缺省）。
   *  ⛔ 不是新字段：只用于让 `failure_reason` 经【既有单一实现】`formatExitedNotLandedReason` 带上
   *  `step=<step>: <reason>`（suite 红 / ff 非快进 / merge conflict 的真因），否则这条记录的人读面
   *  （`## Blocker` 投影 / `exitedNotLandedStopNote` / 看板 / 续做 prompt）只剩通用串。
   *  缺省/null ⇒ 回退分支逐字不变（见 AC2）。 */
  fanIn?: MechanicalFanInResult | null;
}): ReturnType<typeof computeOutcome> & { adopted_after_exit: true } {
  let finalState: string;
  let failureReason: string | null;
  if (opts.shortCircuitReason != null) {
    // AC 未全勾：fan-in 连进程都没起（与正常 worker 的 AC 短路逐字同归宿），原因保留短路真因，
    // ⛔ 不写成「orphaned」——AC2 要的正是「按它自己的正常理由拒绝」。
    finalState = "exited-not-landed";
    failureReason = opts.shortCircuitReason;
  } else if (opts.landing.state === "verified") {
    finalState = "completed";
    failureReason = null;
  } else {
    finalState = "exited-not-landed";
    // 「为什么没落地」（suite 红 / ff 非快进 / merge conflict）必须进人读面：经【既有单一实现】
    // formatExitedNotLandedReason 拼 step=<step>: <reason>；fanIn 缺失 ⇒ 原样回退第二个实参
    // （与修前逐字节相同，⛔ 不重写回退分支）。
    failureReason = `${ORPHAN_RESUMED_REASON_PREFIX}${
      formatExitedNotLandedReason(opts.landing.reason ?? "task did not land", opts.fanIn)
    }`;
  }
  return {
    ts: new Date(opts.endedAtMs).toISOString(),
    task: opts.task,
    selector_reason: opts.selectorReason,
    exit_code: null,
    signal: null,
    wall_clock_ms: opts.endedAtMs - opts.startedAtMs,
    final_state: finalState,
    failure_reason: failureReason,
    started_at: new Date(opts.startedAtMs).toISOString(),
    ended_at: new Date(opts.endedAtMs).toISOString(),
    worker_pid: opts.workerPid,
    run_id: opts.runId,
    in_flight_count: opts.inFlightCount,
    timed_out: false,
    session_id: null,
    adopted_after_exit: true,
    // 分阶段时间戳（与 computeOutcome 同款命名/纪律）：`dispatched_at` 是 `started_at` 的**正名**（同一
    // 读数，⛔ 不另算一次 Date.now()）；`fanin_ended_at` = 机械 fan-in 结束的真时刻，没跑 fan-in ⇒ null。
    terminal: true,
    dispatched_at: new Date(opts.startedAtMs).toISOString(),
    fanin_ended_at: opts.faninEndedAtMs != null ? new Date(opts.faninEndedAtMs).toISOString() : null,
    ...(opts.shortCircuitReason != null ? { short_circuit: "ac-not-checked" } : {}),
  };
}

/** 接管一个【pid 实测已退出、worktree 有产出】的孤儿：跑与【正常退出 worker】相同的机械 fan-in，
 *  把结果采纳为终态（completed / exited-not-landed），⛔ 不再记 `failed: orphaned`。
 *
 *  与 finishAsync 同序：先 AC 短路闸（未全勾 ⇒ 不 spawn fan-in，省整条链 + 锁排队），否则 spawn
 *  每任务 fresh 机械 fan-in 进程（runMechanicalFanIn 从 worktree 加载，执行器锚在主检出同版）。
 *  落地判定同 finish()：fan-in landed ⇒ 从 ff 结果派生（读 git <mergeTarget> 状态）；未跑 / red ⇒
 *  status-based。终态写进 worker-outcome.jsonl（唯一落盘点）+ 清 dispatch 记录 + 把「为什么没落地」
 *  投影到任务记录（与 finish() 同通道）。
 *  返回 WorkerRunResult（调用方纳入 running，退出后照常走 onWorkerFinished 的重试/退避记账——见
 *  reconcile 接线处对 AC4 的处置说明）。 */
export async function resumeExitedOrphanFanIn(opts: {
  rootDir: string;
  outcomeFile: string;
  record: DispatchRecord;
  inFlightCount?: number;
  /** 测试缝：替身化真 fan-in（缺省 spawnMechanicalFanIn）。 */
  fanInRunner?: MechanicalFanInRunner;
}): Promise<WorkerRunResult> {
  const { rootDir, outcomeFile, record, inFlightCount = 1 } = opts;
  const taskId = record.taskId;
  const runId = record.runId;
  // ⛔ 终点在【fan-in 返回之后】才取（gap-orphan-already-landed-third-state-and-outcome-timestamps AC4）：
  //   修前 `Date.now()` 在入口，而 fan-in 在其后跑（实测锁获取比 `ts` 晚 16 分钟）⇒ `ts`/`ended_at`/
  //   `wall_clock_ms` 全部【不含】fan-in，与 `ended_at` 的注释语义相反。`fanin_ended_at` 只在真跑过
  //   fan-in 时发射；短路（AC 未全勾）/ 无 worktree 两个路径结构上没有 fan-in ⇒ null（不适用，⛔ 不是
  //   「fan-in 在入口那一刻结束」）。
  const paths = worktreePathsForTask(rootDir, taskId);
  let mechResult: MechanicalFanInResult | null = null;
  let shortCircuitReason: string | null = null;
  /** 轮内重试读数：只在真重试过时非 null（缺键 = 不适用，硬规则 6：⛔ 不用 0 冒充「没重试」）。 */
  let inRoundFanIn: InRoundFanInRetryReading | null = null;
  if (paths.length > 0 && paths[0]) {
    const sc = acShortCircuitVerdict(paths[0], taskId);
    if (sc.shortCircuit) {
      shortCircuitReason = sc.reason;
    } else {
      const runner = opts.fanInRunner ?? spawnMechanicalFanIn;
      // 合批队列必须在机械 fan-in 之前 flush：ff-merge 的前置是主检出干净树，而合批把派生注记的
      // 提交推迟到轮末 ⇒ 未 flush 的 `tasks/*.md` 会让 ff 以「工作树脏」失败（memory
      // uncommitted-promotion-blocks-fan-in-clean-tree）。
      // ⚠️ 轮内重试的每一次尝试**都要**重新 flush（重跑会让新的记账提交排队）。
      const run = await runFanInWithInRoundRetry({
        runner,
        task: taskId,
        worktree: paths[0],
        root: rootDir,
        runId,
        mergeTarget: resolveTaskMergeTarget(taskId, rootDir),
        onAttempt: () => flushBookkeepingCommits(rootDir),
      });
      mechResult = run.result;
      if (run.attempts > 1) inRoundFanIn = { attempts: run.attempts, retried_classes: run.retriedClasses, terminal_class: run.terminalRedClass };
    }
  }
  const endedAtMs = Date.now();
  const landedSha = mechResult !== null && isLandedFanInOutcome(mechResult.outcome) ? mechResult.landedSha : null;
  const mergeTargetBranch = landedSha != null ? resolveTaskMergeTarget(taskId, rootDir) : "develop";
  const landing = computeLandingState(rootDir, taskId, landedSha, mergeTargetBranch);
  const lockMetrics = readLockMetricsForRun(rootDir, runId, taskId);
  const base = computeResumedAfterExitOutcome({
    task: taskId,
    selectorReason: record.selectorReason,
    runId,
    workerPid: record.workerPid,
    startedAtMs: record.startedAtMs,
    endedAtMs,
    faninEndedAtMs: mechResult ? endedAtMs : null,
    inFlightCount,
    landing,
    shortCircuitReason,
    // 归因透传：失败时 reason 要带 fan-in 的真失败步（step=<step>: <reason>），⛔ 不是只写通用串。
    fanIn: mechResult,
  });
  // 机械 fan-in 结果落进载体（与 finish() 同一字段 mechanical_fan_in），⛔ 只在真跑过时非 null——
  // 短路（AC 未全勾）与无 worktree 两条路径结构上没有 fan-in 结果。
  const outcome = mechResult
    ? { ...base, mechanical_fan_in: withRecordedSuiteSignatures(rootDir, mechResult), ...(inRoundFanIn ? { fan_in_retry: inRoundFanIn } : {}) }
    : base;
  // exited-not-landed ⇒ 把「为什么没落地」投影到任务记录（与 finish() 同通道，看板可见）；失败不致命
  // （记录卡住不该搞死整轮），但结果落 stderr（⛔ 不静默）。completed ⇒ 清除（projectBlocker 自带该语义）。
  // 【顺序变更是有意的】投影先算、再连同 `blocker_note` 一起写进本轮载体：AC5 要的是**载体上的具名
  // 三态读数**（`statusPreserved`），stdout 的 worker-done 事件不是持久载体（硬规则 4 推论三）。
  // 投影抛错时 catch 兜住，载体照写（⛔ 不因簿记失败丢一条 round 记录）。
  let blockerNote: BlockerNoteResult | null = null;
  try {
    blockerNote = projectBlockerToTaskRecord(
      rootDir,
      taskId,
      outcome.final_state,
      formatExitedNotLandedReason(outcome.failure_reason, (outcome as { mechanical_fan_in?: unknown }).mechanical_fan_in),
      { ts: outcome.ts, runId, sessionId: null },
      // 派生注记的提交进本轮合批队列（轮末 flush）；写盘仍立即 ⇒ 看板可见性不变。
      { deferCommit: true, mergeTarget: resolveTaskMergeTarget(taskId, rootDir) },
    );
  } catch (e) {
    blockerNote = null;
    process.stderr.write(`worker-driver: blocker-note projection failed for ${taskId}: ${(e as Error)?.message ?? String(e)}\n`);
  }
  appendOutcomeToFile(outcomeFile, blockerNote === null ? outcome : { ...outcome, blocker_note: blockerNote });
  removeDispatchRecord(dispatchStoreFile(rootDir), taskId);
  const exitCode = outcome.final_state === "completed" ? 0 : EXITED_NOT_LANDED_EXIT;
  return { taskId, outcome, exitCode };
}

/** adopt 一个孤儿 worker（pid 存活且 cmdline 吻合）：纳入超时监管——轮询 pid 存活性（代替 child_process
 *  close 事件，非本驱动子进程无 close），沿用记录里的 timeoutDeadlineMs（⛔ 不重置，防「每次重启续命」
 *  无限占位），到期 SIGTERM（grace 后 SIGKILL 兜底）。
 *
 *  ⛔ 【退出（非超时）⇒ 先跑机械 fan-in 再记终态】：与【正常退出的 worker】同一条退出后流水线（AC 短路闸
 *  → spawnMechanicalFanIn → computeLandingState），复用 resumeExitedOrphanFanIn（⛔ 不写第三份）。
 *  修前只读一次 task status 就记 `exited-not-landed`「adopted orphan worker exited」——而那个 status 没有
 *  任何机件会推进它 ⇒ 被接管的 worker 结构上【永远落不了地】（实测 153 次；anchor 自刷新/接管必然触发）。
 *  见 gap-adopted-live-orphan-exits-without-fan-in-so-adopted-work-never-lands。
 *  超时分支（timed-out + worktree_preserved）逐字不变。
 *  返回 Promise<WorkerRunResult>（调用方纳入 running，退出后照常走重试/退避记账）。 */
export function adoptOrphanWorker(opts: {
  taskId: string;
  rootDir: string;
  outcomeFile: string;
  record: DispatchRecord;
  inFlightCount?: number;
  procDir?: string;
  /** 轮询间隔（测试缝）。 */
  pollMs?: number;
  /** SIGTERM → SIGKILL 升级 grace（测试缝）。 */
  sigkillGraceMs?: number;
  /** 测试缝：替身化【退出后流水线】里的真机械 fan-in（缺省 spawnMechanicalFanIn）。透传给
   *  resumeExitedOrphanFanIn（本仓库 suite 分钟级，单测不跑真 fan-in）。 */
  fanInRunner?: MechanicalFanInRunner;
  /** 停机脱钩信号（常驻环注入）：同 runOneWorker——脱钩后本循环不再收尾这个被接管的 worker。 */
  detachSignal?: WorkerDetachSignal;
}): Promise<WorkerRunResult> {
  const {
    taskId, rootDir, outcomeFile, record, procDir = "/proc",
    inFlightCount = 1, pollMs = 100, sigkillGraceMs = 5000,
  } = opts;
  const isDetached = (): boolean => opts.detachSignal?.detached === true;
  return new Promise((resolve) => {
    let timedOut = false;
    let sigtermSentAt: number | null = null;
    let sigkillSent = false;
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    // 【退出（非超时）⇒ 采纳】跑与【正常退出 worker】相同的退出后流水线（AC 短路闸 → 机械 fan-in →
    // computeLandingState），而不是只读一次 task status 就记 exited-not-landed（修前行为：被接管的 worker
    // 结构上永远落不了地）。复用 resumeExitedOrphanFanIn —— 它已含该流水线 + 落盘 + blocker 投影，且
    // 【在机械 fan-in 的 outcome 写完之后】才清 dispatch 记录（AC3：接管全程单次 fan-in、不双派）。
    // exit_code 诚实记 null + adopted_after_exit:true（worker 退出码从未被观测，硬规则 3b）。
    const finishAdopted = (): Promise<void> =>
      resumeExitedOrphanFanIn({
        rootDir, outcomeFile, record, inFlightCount,
        ...(opts.fanInRunner ? { fanInRunner: opts.fanInRunner } : {}),
      }).then((r) => { resolve(r); });

    // 【超时 ⇒ 逐字保持原行为】SIGTERM/SIGKILL 后算 timed-out 终态 + 保留 worktree；⛔ 不跑 fan-in
    // （一个被强杀的 worker 没有「跑完」的产出可采纳）。
    const finishTimedOut = (): void => {
      const endedAtMs = Date.now();
      const landing = computeLandingState(rootDir, taskId, null);
      const lock = readLockMetricsForRun(rootDir, record.runId, taskId);
      const base = computeAdoptedOutcome({
        task: taskId,
        selectorReason: record.selectorReason,
        runId: record.runId,
        workerPid: record.workerPid,
        startedAtMs: record.startedAtMs,
        endedAtMs,
        inFlightCount,
        timedOut,
        landing,
      });
      const outcome = {
        ...(base.final_state === "timed-out" ? { ...base, worktree_preserved: true } : base),
        ...(lock.lockWaitMs !== null && lock.lockWaitMs !== undefined ? { lock_wait_ms: lock.lockWaitMs } : {}),
        ...(lock.lockHoldMs !== null && lock.lockHoldMs !== undefined ? { lock_hold_ms: lock.lockHoldMs } : {}),
      };
      appendOutcomeToFile(outcomeFile, outcome);
      removeDispatchRecord(dispatchStoreFile(rootDir), taskId);
      let exitCode = 0;
      if (outcome.final_state === "timed-out") exitCode = 128 + signalExitCode("SIGTERM");
      else if (outcome.final_state === "exited-not-landed") exitCode = EXITED_NOT_LANDED_EXIT;
      resolve({ taskId, outcome, exitCode });
    };

    const finish = (): void => {
      if (finished) return;
      // 已脱钩 ⇒ 接管方（本循环）不再收尾：不写 outcome、不删派发记录（下一个循环照常 adopt 它）。
      if (isDetached()) return;
      finished = true;
      if (timer) clearTimeout(timer);
      // 跨进收尾流水线 ⇒ 此后再不可脱钩（同 runOneWorker.finishAsync 的理由：双 fan-in 防护）。
      if (opts.detachSignal) opts.detachSignal.pipelineStarted = true;
      // 超时 ⇒ 原路径；自然退出 ⇒ 采纳（fan-in 接管）。两分支【互斥】且都不再走「只读 status」的旧路。
      if (!timedOut) { void finishAdopted(); return; }
      finishTimedOut();
    };

    const tick = (): void => {
      if (finished) return;
      // 已脱钩 ⇒ ⛔ 停止轮询，尤其**不**按原始 deadline 杀这个 worker（超时监管随脱钩交给新循环）。
      if (isDetached()) return;
      const now = Date.now();
      // 原始超时截止到期（adopt 前已过期 / 轮询中到期）⇒ SIGTERM 一次（沿用原始截止，⛔ 不重置）。
      if (!timedOut && record.timeoutDeadlineMs > 0 && now >= record.timeoutDeadlineMs) {
        timedOut = true;
        sigtermSentAt = now;
        try { process.kill(record.workerPid, "SIGTERM"); } catch { /* already gone */ }
      }
      // SIGTERM 后 grace 内仍存活 ⇒ SIGKILL 兜底（⛔ 无限占位）。
      if (timedOut && sigtermSentAt !== null && !sigkillSent && now - sigtermSentAt >= sigkillGraceMs) {
        sigkillSent = true;
        try { process.kill(record.workerPid, "SIGKILL"); } catch { /* already gone */ }
      }
      // pid 已死（/proc 读不到或空 cmdline 僵尸）⇒ 算终态。
      if (!readPidCmdline(record.workerPid, procDir)) {
        finish();
        return;
      }
      timer = setTimeout(tick, pollMs);
    };
    tick();
  });
}

/**
 * 生成一个 transcript session id（UUID v4）。gap-worker-task-transcript-access-webui AC1：每次派发
 * （每尝试非每任务）生成【新】UUID——同任务重派 N 次有 N 个不同 session_id ⇒ 每次尝试的 transcript
 * 可逐次访问。独立成函数供测试直接调用（⛔ 不内联 randomUUID 让「每次新」无处可验）。
 */
export function newSessionId(): string {
  return randomUUID();
}

// ── AC 未全勾短路（gap-worker-ac-check-shortcircuit）────────────────────────────────────────────
// worker exit 0 后、finishAsync spawn 机械 fan-in 前，查 worktree 任务体 AC/DoD 是否全勾（develop ref
// ∪ worktree 副本并集，AC-218；用 flip 闸
// 同源谓词 flipAcGateVerdict——⛔ 不新造计数函数，与机械 fan-in step 6.5 ac-precheck / step 8 ac-gate
// 同一判定）。未全勾 ⇒ 短路：不 spawn fan-in（省整条 fan-in + 锁排队），直接 exited-not-landed +
// 原因「AC 未全勾」。三态（硬规则 3b：判定词表含「未评估」）：
//   shortCircuit:false  AC 全勾（或 total=0 落地即收尾 / 剩余全（待外部））——照常 spawn fan-in
//   shortCircuit:true   AC 未全勾（含非待外部剩余项 / 段缺失 fail-closed 无法评估）——不 spawn
// 与 gap-worker-dispatch-prompt-ac-check-instruction 互补：A 打根因（prompt 教勾），B 兜底（任何残留
// 漏勾早发现、低代价——不烧整条 fan-in + 锁排队）。
export function acShortCircuitVerdict(worktree: string, taskId: string): { shortCircuit: boolean; reason: string | null } {
  // AC-218 / gap-store-commit-propagation-field-aware: judge the UNION of the develop ref and the
  // worktree working-tree copy. With field-aware commitTaskWrite, a pure-AC write on a non-task/*
  // branch no longer ff's to develop, and a task/* worktree write lands on the task branch — so the
  // AC ticks can legitimately live in EITHER place while the other is stale (the 2026-09-07 incident:
  // ABI 勾满 8 条 AC 落 develop，worktree 副本仍 0/8 ⇒ 误判 exited-not-landed 烧 45 分钟)。All-checked
  // in EITHER ⇒ no short-circuit; fail-closed only when BOTH are absent/unreadable or neither is
  // all-checked (无法评估 ≠ 合格, 硬规则 3b — a single-source read can no longer see a just-ticked
  // task as "0/N").
  let worktreeBody: string | null = null;
  let developBody: string | null = null;
  try {
    worktreeBody = fs.readFileSync(path.join(worktree, "tasks", `${taskId}.md`), "utf8");
  } catch {
    /* absent/unreadable — still try develop below (缺值 = 未查, not yet a verdict) */
  }
  try {
    const r = spawnSync("git", ["-C", worktree, "show", `develop:tasks/${taskId}.md`], { encoding: "utf8" });
    if (r.status === 0 && !r.error) developBody = String(r.stdout ?? "");
  } catch {
    /* no develop copy / not a git work tree — the worktree-only read below still applies */
  }

  // Union verdict: all-checked in either source wins (no short-circuit).
  const wtV = worktreeBody !== null ? flipAcGateVerdict(worktreeBody) : null;
  const devV = developBody !== null ? flipAcGateVerdict(developBody) : null;
  if ((wtV !== null && wtV.ok) || (devV !== null && devV.ok)) {
    return { shortCircuit: false, reason: null };
  }

  // Neither all-checked — report against the worktree copy when readable (richer reason), else
  // fail-closed (任务体读不懂 ⇒ 短路).
  if (wtV !== null) {
    return {
      shortCircuit: true,
      reason:
        wtV.status === "not-evaluated"
          ? "AC 未全勾（AC/DoD 段缺失或无法识别，无法评估 ≠ 合格）——续做需补齐并勾选 AC"
          : `AC 未全勾（checked ${wtV.checked}/${wtV.total}，剩余未勾 ${wtV.unchecked}）——续做只需验证并勾选 AC`,
    };
  }
  return { shortCircuit: true, reason: `AC 未全勾（任务体读不懂：tasks/${taskId}.md 缺失或不可读）——续做需补齐并勾选 AC` };
}

/** 停机脱钩信号（gap-worker-kind-stop-waits-for-all-in-flight-workers-instead-of-detaching-for-
 *  adoption）：kind 停机时，本循环把在飞 worker【脱钩】留给下一个循环，而不是等它跑完。
 *
 *  WHY（实测 2026-10-14 08:06Z，r6 dist 内核，两个 worker 在飞）：`restart --kind worker` 等了
 *  60289ms 后 `stop-failed` → `restart-aborted`。成因是派发环**只在 `running.length === 0` 时退出**
 *  （见环尾那两支），而 worker 会话是分钟~小时级的 ⇒ 「有在飞就重启不了」，在繁忙主机上几乎恒真。
 *
 *  为什么脱钩不丢工作：worker 会话是**独立 OS 进程**（SPEC §6.9 不变式 3），派发记录已落盘；下一个
 *  循环的 reconcile 会 adopt 存活的孤儿、并在它退出后跑机械 fan-in（两条都已落地），整机 SIGTERM
 *  接管走的正是这条路。**唯一**不能脱钩的时刻是收尾流水线（机械 fan-in）已经开跑——那时产出只能由
 *  跑它的循环收尾，否则下一个循环会把这同一个 dispatch 当孤儿再跑一次 fan-in（双 fan-in）。
 *
 *  `pipelineStarted` 由 worker 侧在**跨进流水线的同一同步步**里置位（`finishAsync` / adopt 的
 *  `finish()` 顶部），`detached` 由循环侧经 `makeDetachFn` 置位；二者都是同步读写的同一份状态。
 *  ⛔ 缺省（两个字段都 falsy）= 「可脱钩」。 */
export interface WorkerDetachSignal {
  /** 已脱钩：本循环对该 worker 的全部收尾路径失效（不写 outcome / 不跑 fan-in / 不删派发记录 / 不杀）。 */
  detached?: boolean;
  /** 收尾流水线已开跑（机械 fan-in / 终态写盘）⇒ 不可再脱钩。 */
  pipelineStarted?: boolean;
  /** 脱钩时跑的**一次性清理**（worker 侧注册，`makeDetachFn` 调用）。存在的理由：脱钩后旧循环虽然
   *  不再管这个 worker，但它挂在本进程事件循环上的 handle 仍会把进程钉住——而「循环已停」这个判据
   *  读的正是进程退出（legacy）或 pid 文件摘除（anchor）。见 runOneWorker 里那条注册。 */
  onDetach?: Array<() => void>;
}

/** 由 worker 侧共享的脱钩信号造出 `RunningWorker.detach`（**单一实现**，⛔ 三个创建点不各写一遍）。
 *  返回 `true` = 已脱钩（留给下一个循环）；`false` = 不可脱钩（收尾流水线已在跑，退环要等它收尾）。
 *  ⚠️ 判定与置位之间**没有 await**（`pipelineStarted` 由 worker 侧在跨进流水线的同一同步步里置位）
 *  ⇒ 「fan-in 已开跑却仍被判可脱钩」在时序上不存在（JS 单线程）。 */
export function makeDetachFn(sig: WorkerDetachSignal): () => boolean {
  return () => {
    if (sig.pipelineStarted) return false;
    sig.detached = true;
    for (const fn of sig.onDetach ?? []) {
      try { fn(); } catch { /* 清理失败 ⛔ 不能让脱钩本身失败（脱钩的语义由 detached 承载） */ }
    }
    return true;
  };
}

/**
 * 派发时抓一次 slice baseline（gap-slice-before-after-readings-at-dispatch-and-fanin）。
 *
 * WHY fire-and-forget：baseline 要跑一次 `archguard analyze`（实测 ~6-10s）。若同步等它，驱动器的
 * 派发节拍（并发 N + 协调地板）会为一条**观测**停住——观测不该付阻塞前置（硬规则 12）。head 显式
 * 传给子进程（fork point = 任务 mergeTarget 的当前 tip），所以子进程晚几秒跑也不影响读数是「派发那
 * 一刻」的；`--tree` 缺省 root，若 root HEAD 已不在该 tip，脚本自己造临时 worktree 回放。
 *
 * FAIL-OPEN（⛔ 不阻塞派发）：脚本不存在 / git 读不到 / spawn 失败都只返回。readings 的失败由脚本
 * 自己写成 `evaluated:false` 记录（若连脚本都没起来，则本轮没有记录——这与「有基线」不同形，
 * fan-in 的 post 会以 `baseline-missing` 明说，见 worker-fan-in.runSlicePostReading）。
 *
 * 只有声明了 `loop.design_evolution_readings` 的工作区才 spawn：没有 subsystem 声明时脚本只能报
 * 「no scope」，而每次派发都起一个 node 进程去报这句话纯属噪声（也避免 fan-in/suite 的夹具被拖慢）。
 */
function queueSliceBaseline(taskId: string, rootDir: string): void {
  if (process.env.QUAY_SLICE_READINGS === "0") return;
  try {
    const configFile = path.join(rootDir, ".quay", "config.yml");
    let configText: string;
    try {
      configText = fs.readFileSync(configFile, "utf8");
    } catch {
      return;
    }
    if (!configText.includes("design_evolution_readings")) return;
    // The fork point the worker's worktree will start at (goal branch or develop).
    const mergeTarget = resolveTaskMergeTarget(taskId, rootDir);
    const tip = spawnSync("git", ["-C", rootDir, "rev-parse", "--verify", "--quiet", `${mergeTarget}^{commit}`], {
      encoding: "utf8",
    });
    const headSha = (tip.stdout ?? "").trim();
    if (tip.status !== 0 || headSha === "") return;
    const argv = kernelSiblingArgv("slice-readings.ts", ["--baseline", "--task-id", taskId, "--root", rootDir, "--head", headSha]);
    if (argv === null) return;
    const [cmd, ...cmdArgs] = argv;
    const child = spawn(cmd, cmdArgs, { cwd: rootDir, stdio: "ignore", detached: true });
    // ⛔ detached + unref: the driver may exit (one-shot --task mode) before the analyze finishes;
    // the reading must survive it (it carries its own explicit head).
    child.on("error", () => {
      /* fail-open: an unobservable baseline is a missing baseline, not a failed dispatch */
    });
    child.unref();
  } catch {
    /* fail-open — see the doc comment */
  }
}

// ── worker stderr 的落点（gap-anchor-refresh-loses-inflight-worker-round）───────────────────────────
//
// 缺陷：旧装配把 worker 的 stderr 接到一条**由 driver 进程持有的管道**（`stdio:["inherit","inherit",
// "pipe"]` + 本进程转发）。AC-184 自刷新 / kind 停机让 driver 进程退出 ⇒ 管道读端关闭 ⇒ worker 下一次
// 写 stderr 即 EPIPE ⇒ 一个跑了几十分钟的 worker 在实现中途死掉；下一个循环只能把它记成孤儿
// （`orphaned worker finalized by reconcile` / 再派一轮）⇒ 该 task 失去「首轮落地」身份。
//
// 修法：stderr 的 fd 指向 `.quay/worker-stderr-<task>-<runId>.log` 这只**常规文件**。文件不随 driver
// 进程生死而失效 ⇒ worker 的写永不 EPIPE，下一个循环也能按同一 path（taskId + runId 都来自派发记录）
// 继续 tail。人的可观测性由 driver 侧的小尾巴转发器保持（见 runOneWorker 的 tailer）。
//
// ⛔ 唯一来源：spawn 选项只在 `workerSpawnOptions` 一处构造；生产与测试共用（AC1 的判据要求测试
// 复用的是**生产的**那一份，⛔ 不是测试里手抄的 `stdio` 数组）。

/** stderr 转发轮询周期（ms）。这是**观测节拍**，⛔ 不是任何等待/超时的上界。 */
export const WORKER_STDERR_TAIL_POLL_MS = 200;

/** worker stderr 落点的**文件名**规则：`.quay/worker-stderr-<task>-<runId>.log`。runId 来自派发记录 ⇒
 *  下一个循环不需要任何额外字段就能算出同一个 path（它就是「可 tail 的常规文件」这一判据的载体）。 */
export function workerStderrLogFileName(task: string, runId: string): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9_.-]/g, "_");
  return `worker-stderr-${safe(task)}-${safe(runId)}.log`;
}

/** worker stderr 日志的绝对路径（与 {@link workerStderrLogFileName} 同一规则）。 */
export function workerStderrLogFile(rootDir: string, task: string, runId: string): string {
  return path.join(rootDir, ".quay", workerStderrLogFileName(task, runId));
}

/** 生产 worker 的 stdio 三元组。stderr = **已打开的常规文件 fd**（⛔ 管道）。 */
export function workerSpawnStdio(stderrFd: number): Array<"inherit" | number> {
  return ["inherit", "inherit", stderrFd];
}

/** 生产 worker 的 spawn 选项（唯一来源；runOneWorker 与测试共用）。 */
export function workerSpawnOptions(opts: { cwd: string; stderrFd: number }): {
  cwd: string;
  stdio: Array<"inherit" | number>;
  detached: false;
} {
  return { cwd: opts.cwd, stdio: workerSpawnStdio(opts.stderrFd), detached: false };
}

/**
 * spawn 一个 worker 并等待其终态（含超时 SIGTERM）。超时 ⇒ kill("SIGTERM")，close 事件带 signal=SIGTERM，
 * timedOut 标记落 outcome final_state=timed-out（worktree_preserved=true，⛔ 不清理——SPEC §1 设计点3
 * 超时保留 worktree）。其它异常死亡终态（failed/killed——worker 没跑完、无完成实现）清理 orphan
 * worktree（gap-worker-driver-no-record-on-abnormal-death AC2）；⛔ exited-not-landed（exit 0 但没落地，
 * 含 needs-human 闸拒绝）保留分支/worktree 供续做（gap-worker-needs-human-destroys-branch-worktree AC1）。
 *
 * gap-worker-task-transcript-access-webui AC1：每次尝试生成新 session_id 并落盘 outcome；spawn 时把
 * `--session-id <uuid>` 追加进 argv（launchArgv 已直接出 argv，--session-id 作为末参数追加给 claude
 * ⇒ transcript 落 `~/.claude/projects/<slug>/<uuid>.jsonl`）。⛔ `--worker-cmd-exact` 测试缝（`node -e …`/`sleep` 等
 * 假命令）不追加（假命令不接受该 flag，追加会误杀全部既有测试）——但 session_id 仍生成并落盘
 * （AC1 的「每行有 session_id」对测试缝同样成立，只是不进 argv）。
 *
 * ⚠️ `detachSignal`（gap-worker-kind-stop-waits-for-all-in-flight-workers-instead-of-detaching-for-
 * adoption）：kind 停机把在飞 worker 交给下一个循环时由 `RunningWorker.detach` 置位。见
 * `WorkerDetachSignal` 的 WHY——置位后本函数对该 worker 的**全部**收尾路径失效。
 */
export function runOneWorker({
  taskId,
  selectorReason,
  runId,
  workerArgv,
  rootDir,
  outcomeFile,
  timeoutMs,
  inFlightCount,
  json,
  pidFile,
  sessionId = newSessionId(),
  injectSessionId = true,
  judgeQuickDeath,
  detachSignal,
  role = "task-worker",
  argvSource = "launchArgv",
  onSpawned,
  onWorkerExited,
  fanInRunner = null,
}: {
  taskId: string;
  selectorReason: string;
  runId: string;
  workerArgv: string[];
  rootDir: string;
  outcomeFile: string;
  timeoutMs: number;
  inFlightCount: number;
  json: boolean;
  pidFile?: string;
  sessionId?: string;
  injectSessionId?: boolean;
  /** 本次 spawn 的语义 kind（AC4 provenance 的 `role`）。缺省 task-worker（既有调用点不变）。 */
  role?: string;
  /** workerArgv 的产生层（配置层 vs CLI 参数层；AC4 provenance 的 `argv_source`）。 */
  argvSource?: ArgvSource;
  /** 快速死亡判定回调（常驻环注入；批量路径不注入）。见 QuickDeathJudge 的头注释——判定必须在
   *  载体落盘【之前】发生，否则跨任务关联命中的那条记录会在载体里写成 ordinary。 */
  judgeQuickDeath?: QuickDeathJudge;
  /** 停机脱钩信号（常驻环注入；批量路径不注入——那条路没有 kind 停机语义）。 */
  detachSignal?: WorkerDetachSignal;
  /** live-state 事件钩子（常驻环注入；批量路径不注入——那条路没有常驻在飞集可投影）。
   *  ① spawn 返回后（pid 已知或 null）；② 子进程 close 事件里（`workerExitedAtMs` 同一处直接量，
   *  ⛔ 不在 fan-in 之后补）。两者都在**同一个** runOneWorker 生命周期里，不另起观察路径。 */
  onSpawned?: (workerPid: number | null) => void;
  onWorkerExited?: (info: { code: number | null; signal: string | null; spawnError: string | null }) => void;
  /** 测试缝：替身化收尾流水线里的真机械 fan-in（缺省 spawnMechanicalFanIn）。它的存在只为让
   *  「轮内重试 ⇒ 同一轮落地」这一条能在单测里真跑（本仓库 fan-in 要跑分钟级 suite）；生产缺省
   *  ⛔ 不变。与 `resumeExitedOrphanFanIn` 的同名缝同一语义。 */
  fanInRunner?: MechanicalFanInRunner | null;
}): Promise<WorkerRunResult> {
  // Dispatch-time slice baseline (fire-and-forget; fail-open — see queueSliceBaseline).
  if (role === "task-worker") queueSliceBaseline(taskId, rootDir);
  const argv = injectSessionId ? [...workerArgv, "--session-id", sessionId] : workerArgv;
  const isDetached = (): boolean => detachSignal?.detached === true;
  return new Promise((resolve) => {
    const [cmd, ...cmdArgs] = argv;
    const startedAtMs = Date.now();
    // worker 进程退出时刻（gap-attempt-...-lock-wait-field-broken）：`ended_at` 含整段 fan-in，故
    // 「实现完成」这一相位必须**在 close 事件里当场读**，⛔ 不能在 finish() 里用 endedAtMs 反推。
    // null = 未观测（adopt 的孤儿路径不走这里）——未评估，⛔ 不是「= ended_at」。
    let workerExitedAtMs: number | null = null;
    // fan-in 相位直接量（在 finishAsync 里赋值、被 finish() 读 ⇒ 必须声明在两者共同的 **runOneWorker**
    // 作用域）。`null` = 本次尝试没跑机械 fan-in（AC 短路 / exit≠0 / 无 worktree）——**不适用**，由
    // `mechanical_fan_in` 的有无分开，⛔ 不与「跑了但读不到」同形。
    let faninEndedAtMs: number | null = null;
    // 轮内重试读数（gap-goal918-firstlanding-...）：只在**真重试过**时非 null ⇒ 缺键 = 不适用
    // （硬规则 6：⛔ 不用 0/空对象冒充「没重试」；与「重试了但一次就成」也不同形）。
    let inRoundFanIn: InRoundFanInRetryReading | null = null;
    let child: ReturnType<typeof spawn> | null = null;
    let spawnError: string | null = null;
    // worker stderr 尾部捕获（gap-worker-quick-death-environment-fatal-halts-driver）：旧实现
    // stdio:"inherit" 让 worker 的 stderr 直接继承 driver 的 fd ⇒ 一个字节都不进判定面（生产实例里
    // 明明打了 `model_not_found`，`.quay/worker-outcome.jsonl` 里出现 0 次）。
    //
    // ⚠️ 现在改为**常规文件**（gap-anchor-refresh-loses-inflight-worker-round）：stderr 的 fd 指向
    // `.quay/worker-stderr-<task>-<runId>.log`，⛔ 不再是一条挂在本进程上的管道——旧管道的读端随 driver
    // 进程退出而关闭，worker 下一次写 stderr 即 EPIPE 而死（AC-184 刷新吃掉整轮的直接成因）。
    // 人读面不变：本进程用下面的 tailer 把新增字节照常转发到 driver 的 stderr；判定面（尾部 N KB）
    // 在 finish 时从同一个文件读。
    // ⛔ stdin/stdout 仍是 inherit（不改 worker 的 stdout 契约，也不缓冲它的输出）。
    const stderrLogFile = workerStderrLogFile(rootDir, taskId, runId);
    let stderrTail = "";
    let stderrReadPos = 0;
    let stderrTailer: ReturnType<typeof setInterval> | null = null;
    /** 把文件里【本次尝试之后】新增的字节转发到 driver stderr 并累积判定面尾部。
     *  位置从 spawn 时刻的文件长度起算（同一 task 的上一轮内容不再重放）。 */
    const drainWorkerStderr = (): void => {
      try {
        const fd = fs.openSync(stderrLogFile, "r");
        try {
          const size = fs.fstatSync(fd).size;
          if (size <= stderrReadPos) return;
          const len = Math.min(size - stderrReadPos, 256 * 1024);
          const buf = Buffer.alloc(len);
          const read = fs.readSync(fd, buf, 0, len, stderrReadPos);
          stderrReadPos += read;
          const s = buf.toString("utf8", 0, read);
          try {
            process.stderr.write(s); // 照常转发——⛔ 不因新增判定面而吞掉人的可观测性
          } catch { /* 转发失败（下游关闭）不影响判定面 */ }
          stderrTail = (stderrTail + s).slice(-WORKER_STDERR_TAIL_MAX_BYTES);
        } finally {
          fs.closeSync(fd);
        }
      } catch { /* 文件尚未建立 / 读取竞态：下一拍再试，⛔ 不清空已捕获的尾部 */ }
    };
    let stderrFd: number | null = null;
    try {
      fs.mkdirSync(path.dirname(stderrLogFile), { recursive: true });
      // `"w"`：每次**新派发**替换上一次尝试的日志（上一轮的尾部已随它的 outcome 落进
      // `worker_stderr_tail`）⇒ 同一 task 多次重试不会把文件无限堆长。adopt 路径不 spawn ⇒ 不截断。
      stderrFd = fs.openSync(stderrLogFile, "w");
      // 只转发【本次尝试】的字节：起点 = spawn 前的文件长度（`"w"` 下为 0，保留读取以防实现改动）。
      try { stderrReadPos = fs.fstatSync(stderrFd).size; } catch { stderrReadPos = 0; }
      child = spawn(cmd, cmdArgs, workerSpawnOptions({ cwd: rootDir, stderrFd }));
    } catch (e) {
      spawnError = e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
    } finally {
      // child 拿到的是 dup 的 fd；父进程这份立即关掉（⛔ 不让它钉住事件循环，也⛔ 不泄漏）。
      if (stderrFd !== null) { try { fs.closeSync(stderrFd); } catch { /* already closed */ } }
    }
    // tailer 只作人读面转发；`unref()` ⇒ 它不会把 driver 进程钉住（脱钩/退环不受影响）。
    stderrTailer = setInterval(drainWorkerStderr, WORKER_STDERR_TAIL_POLL_MS);
    (stderrTailer as { unref?: () => void }).unref?.();
    const workerPid = child && child.pid ? child.pid : null;
    // ① live-state：spawn 已返回（pid 已知或 null）。常驻环在这里记 implementing；批量路径不注入。
    // ⛔ 叫 onSpawned 而不是 onSpawnStart：此刻 `spawn()` 已返回，但子进程**尚未被确认活着**——
    // 紧随其后的 'error'/'close' 会把它收成终态（两条都是事件，不靠轮询）。
    onSpawned?.(workerPid);
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let finished = false;

    const finish = (code: number | null, signal: string | null, spawnErr: string | null, mechResult: MechanicalFanInResult | null = null, shortCircuitReason: string | null = null) => {
      if (finished) return;
      // 已脱钩（kind 停机把本 worker 交给了下一个循环）⇒ 本循环对它**一行都不做**：不写 outcome、
      // 不跑机械 fan-in、不删派发记录、不投影 blocker。它的归宿改由 adopt 它的新循环承当
      // （gap-worker-kind-stop-waits-for-all-in-flight-workers-instead-of-detaching-for-adoption）。
      // ⛔ 这一句必须与 finishAsync 顶部那句【同时】存在：fan-in 在 finish 之前跑，只挡住 finish 会让
      // 机械 fan-in 白跑一趟、产出被丢弃而派发记录仍被删 ⇒ 下一个循环无从 adopt。
      if (isDetached()) return;
      finished = true;
      if (timer) clearTimeout(timer);
      // 最后一拍：child 已 close ⇒ 文件里的字节是完整的（尾行也必须进判定面/载体）。
      drainWorkerStderr();
      if (stderrTailer) { clearInterval(stderrTailer); stderrTailer = null; }
      const endedAtMs = Date.now();
      // gap-worker-driver-fake-completion-exit-0：写终态前读一次任务侧直接量。机械 fan-in 落地后
      // （mechResult.outcome=landed）落地判定从 ff 结果（landedSha）派生，⛔ 不读主检出 stale status
      // （D5：主检出停 doc-only 工作分支 ⇒ readTaskStatus 是滞后视图 ⇒ 假 exited-not-landed）；未跑机械
      // fan-in / red 时仍走 status-based 判定。spawn-failed/killed/timed-out/failed 分支在 computeOutcome
      // 里优先于 landed，但统一读一次无害（廉价 fs/git 调用）。
      // gap-goal-branch-landing-judged-against-develop-not-merge-target：落地判定的基准分支 = 本任务
      // 的合并目标（resolveTaskMergeTarget，与 fan-in 接线同一解析函数，⛔ 不另写一份分支解析）。落
      // goal/<id> 的任务其落地提交按设计不在 develop 上，拿 develop 判祖先 ⇒ 成功落地被记 exited-not-landed
      // （SPEC-goal-branch §4.3 接线改了 fan-in 落点却没同步改这条判定）。landedSha 为 null（未跑机械
      // fan-in / red / AC 短路）时基准分支不被读到 ⇒ 逐字沿用 develop 缺省，行为不变。
      const landedSha = mechResult !== null && isLandedFanInOutcome(mechResult.outcome) ? mechResult.landedSha : null;
      const mergeTargetBranch = landedSha != null ? resolveTaskMergeTarget(taskId, rootDir) : "develop";
      const landing = computeLandingState(rootDir, taskId, landedSha, mergeTargetBranch);
      // gap-suite-lock-starvation-long-validation-hold AC2 — read the suite's flock metrics from the
      // verification-round ledger (matched by this worker's runId) so worker-outcome.jsonl can
      // distinguish「长时间持锁」from「worker 慢」. Absent (null) on doc-only / scoped / no-record runs.
      const lockMetrics = readLockMetricsForRun(rootDir, runId, taskId);
      // 分阶段时间戳：按**本次尝试的窗口** [startedAtMs, endedAtMs] 从过程日志里取，归属键 = 尝试
      // （⛔ 不再是 (task, runId)——常驻 anchor 的 runId 是进程级常量，旧口径会跨轮取错）。
      const phases = readAttemptPhaseTimestamps(rootDir, taskId, runId, startedAtMs, endedAtMs);
      const outcome = computeOutcome({
        task: taskId, selectorReason, exitCode: code, signal,
        startedAtMs, endedAtMs, workerPid, runId,
        workerExitedAtMs, faninEndedAtMs, phases,
        spawnError: spawnErr, inFlightCount, timedOut,
        // AC153：DriverResult → computeOutcome 的 landed 三态。verified ⇒ landed=true；failed ⇒
        // landed=false + 证伪 reason；not-evaluated ⇒ landed=null（读不懂，computeOutcome 的 landed
        // 缺省分支即「未评估」措辞，⛔ 与「证伪」区分）。
        // gap-worker-ac-check-shortcircuit：AC 未全勾短路（未 spawn fan-in）⇒ 强制 landed=false +
        // 原因含「AC 未全勾」。⛔ 走 computeLandingState 会读主检出 status=ready 报「task status=ready
        // (not done)」——丢失「AC 未全勾」这个真因，续做 prompt 看不到该勾选什么。
        landed: shortCircuitReason != null ? false : landing.state === "verified" ? true : landing.state === "failed" ? false : null,
        landReason: shortCircuitReason != null ? shortCircuitReason : landing.state === "verified" ? null : landing.reason,
        // gap-park-reason-mislabels-ac-precheck-as-suite-red：短路成因【结构化】落进载体（⛔ 不再只能从
        // failure_reason 文本猜）——它是 judgeRetryExemption 区分「AC 短路」与「fan-in 跑过但归因不出」
        // 的判据（两者都无 mechanical_fan_in，旧实现同形）。未短路 ⇒ null ⇒ 缺键。
        shortCircuit: shortCircuitReason != null ? "ac-not-checked" : null,
        sessionId,
        lockWaitMs: lockMetrics.lockWaitMs,
        lockHoldMs: lockMetrics.lockHoldMs,
        // 快速死亡成因的第二个判定面 + 生产载体字段（gap-worker-quick-death-environment-fatal-halts-driver）。
        stderrTail,
      });
      // 派发配置 provenance（AC4）：声明值 / 覆盖来源 / **实际** argv / transcript 读出的真实 model。
      // ⚠️ 在 `finish()` 时算，⛔ 不在 spawn 前——`model_real` 只有 worker 退出、transcript 落盘后才读得到。
      // 解析失败（profiles.yml 缺失/非法）⇒ 记 `provenance_error`，⛔ 不让一条取证字段把收尾路径炸掉
      // （硬规则 3b：读不懂要与「读到了」可分——空着 vs 报错是两种形态）。
      const provenance = ((): { provenance?: DispatchProvenance; provenance_error?: string } => {
        try {
          return { provenance: dispatchProvenance(role, rootDir, argv, { argvSource, sessionId }) };
        } catch (e) {
          return { provenance_error: e instanceof Error ? e.message : String(e) };
        }
      })();
      Object.assign(outcome, provenance);
      // 轮内重试读数（gap-goal918-firstlanding-...）：只有真重试过才落键——读者据此区分
      // 「本轮的 fan-in 红是重试后仍红」与「一次就红」（两者的 failure_reason 逐字相同）。
      if (inRoundFanIn) (outcome as unknown as Record<string, unknown>).fan_in_retry = inRoundFanIn;
      // 快速死亡【判定】先于载体落盘：判定可能依赖【跨任务】状态（同一签名窗口内 ≥2 个不同任务 ⇒
      // environment-fatal），逐记录的无状态重算看不到它。就地用判定结果校准载体的 quick_death_cause，
      // ⛔ 否则会出现「driver 因这条记录而停」而「载体说它是 ordinary」的错报。
      let quickDeath: ReturnType<typeof recordQuickDeathBackoff> | null = null;
      if (judgeQuickDeath != null) {
        quickDeath = judgeQuickDeath(outcome, stderrTail.length > 0 ? stderrTail : null);
        if (quickDeath != null && quickDeath.cause != null) {
          (outcome as unknown as Record<string, unknown>).quick_death_cause = quickDeath.cause;
        }
      }
      // gap-worker-driver-no-record-on-abnormal-death（AC2，能取假）：worker 异常死亡（failed/killed——
      // worker 没跑完、无完成实现）后，orphan worktree 永久残留会挡 driver 下轮对同一 task 的
      // `git worktree add`。写终态的同时清理（⛔ completed/spawn-failed/not-dispatched 无 worktree 可清；
      // spawn-failed 连 worker 都没起，not-dispatched 连派发都没派）。⛔ exited-not-landed 同样不清理
      // ——那是 exit 0 跑到 fan-in 底但没落地（needs-human 闸拒绝 = 套件绿 + 实现完成，工作有效），
      // 分支/worktree 保留供续做，销毁会让完成实现永久丢失（gap-worker-needs-human-destroys-branch-
      // worktree AC1）。⛔ timed-out 是唯一例外（gap-worker-print-bg-wait-ceiling-600s AC3）：超时
      // 【保留 worktree】（SPEC §1 设计点3「超时即杀 worker 会话，但保留 worktree」），不清理——落
      // worktree_preserved=true。清理结果落进 outcome（worktree_cleaned / worktree_cleanup_error）供观测。
      const shouldCleanup =
        outcome.final_state !== "completed" &&
        outcome.final_state !== "exited-not-landed" &&
        outcome.final_state !== "spawn-failed" &&
        outcome.final_state !== "not-dispatched" &&
        outcome.final_state !== "timed-out";
      const cleanup = shouldCleanup
        ? cleanupOrphanWorktree(rootDir, taskId, null, { finalState: outcome.final_state, exitCode: outcome.exit_code })
        : null;
      // 机械 fan-in 结果落进 outcome（gap-fan-in-driver-mechanical-orchestration）：driver 接手 worktree
      // 跑机械 fan-in 的观测面（锁持有时长 / suite outcome / 落地 sha），⛔ 只在真跑过时非 null。
      // 签名在**这一刻**从 suite 日志抽出并随记录落盘（gap-unrelated-suite-red-exemption-unreachable）：
      // 此后复发判定只读记录、⛔ 不再事后读日志——日志在任务落地时会被 `pruneTaskSuiteLogs` 删掉，事后
      // 读它会让判词取决于无关第三方任务的存亡。⚠️ 这是**唯一**产出 suite-red 记录的路径（全仓
      // `mechanical_fan_in` 只在此处写），故在此富化即覆盖全部生产写入面。
      const baseOutcome = mechResult
        ? { ...outcome, mechanical_fan_in: withRecordedSuiteSignatures(rootDir, mechResult) }
        : outcome;
      const finalOutcome = cleanup
        ? {
            ...baseOutcome,
            worktree_cleaned: cleanup.removed,
            worktree_cleanup_error: cleanup.error,
            worktree_cleanup_skipped_live: cleanup.skippedLiveWorker,
            worktree_cleanup_has_commits: cleanup.hasCommits,
            worktree_cleanup_preserved_commits: cleanup.preservedForCommits,
            worktree_cleanup_sigterm_external: cleanup.sigtermExternal,
          }
        : baseOutcome.final_state === "timed-out"
          ? { ...baseOutcome, worktree_preserved: true }
          : baseOutcome;
      // gap-worker-blocker-reason-invisible-on-the-board（AC4 的落点）：worker 一退出就把「为什么没落地」
      // 投影到【任务记录】（看板读的载体）——worker-outcome.jsonl 是 gitignored 运行态，干净 checkout 里
      // 没有、看板也读不到 ⇒ 「任务为何卡住」不可见。这里跑在 worker 已退出之后（⛔ 不与在飞 worker 的
      // task_write 抢同一个任务文件），落点与 markNeedsHuman 同族（写盘即提交 + 双向同步）。投影失败
      // ⛔ 不致命（记录卡住不该搞死整轮），但**不静默**：结果落 worker-done 事件的 blockerNote 字段。
      // 【顺序变更是有意的】投影先算、再连同 `blocker_note` 一起写进本轮载体：AC5 的具名三态读数
      // （`statusPreserved`）必须落在**持久载体**上，stdout 事件不是载体（硬规则 4 推论三）。
      let blockerNote: BlockerNoteResult | null = null;
      try {
        blockerNote = projectBlockerToTaskRecord(
          rootDir,
          taskId,
          finalOutcome.final_state,
          formatExitedNotLandedReason(finalOutcome.failure_reason, (finalOutcome as { mechanical_fan_in?: unknown }).mechanical_fan_in),
          { ts: finalOutcome.ts, runId: finalOutcome.run_id, sessionId: finalOutcome.session_id },
          // 派生注记的提交进本轮合批队列（轮末 flush）；写盘仍立即 ⇒ 看板可见性不变。
          { deferCommit: true, mergeTarget: resolveTaskMergeTarget(taskId, rootDir) },
        );
      } catch (e) {
        blockerNote = null;
        process.stderr.write(`worker-driver: blocker-note projection failed for ${taskId}: ${(e as Error)?.message ?? String(e)}\n`);
      }
      appendOutcomeToFile(outcomeFile, blockerNote === null ? finalOutcome : { ...finalOutcome, blocker_note: blockerNote });
      // 终态已算 ⇒ dispatch 已了结，清持久记录（gap-worker-driver-restart-orphan-no-outcome-no-timeout）。
      // 记录本不存在（spawn-failed / not-dispatched 未写）时 removeDispatchRecord 是 no-op。
      removeDispatchRecord(dispatchStoreFile(rootDir), taskId);
      if (json) process.stdout.write(`${JSON.stringify({ event: "worker-done", task: taskId, blockerNote, ...finalOutcome })}\n`);
      let exitCode: number;
      if (finalOutcome.final_state === "completed") exitCode = 0;
      else if (finalOutcome.final_state === "timed-out") exitCode = 128 + signalExitCode(signal ?? "SIGTERM");
      else if (finalOutcome.final_state === "killed") exitCode = 128 + (signal ? signalExitCode(signal) : 0);
      else if (finalOutcome.final_state === "spawn-failed") exitCode = 2;
      else if (finalOutcome.final_state === "exited-not-landed") exitCode = EXITED_NOT_LANDED_EXIT;
      else exitCode = code ?? 2;
      resolve({ taskId, outcome: finalOutcome, exitCode, ...(quickDeath != null ? { quickDeath } : {}) });
    };

    // 机械 fan-in 接线（gap-fan-in-driver-mechanical-orchestration）：worker 只实现（prompt 要求实现后
    // 退出，⛔ 不自己跑 suite/ff），driver 在 worker exit 0 且 worktree 存在时【接手 worktree 跑机械
    // fan-in】——happy-path 机械跑通（锁/merge/delta/typecheck/scoped门/suite/ff）；失败（red）回退旧
    // workflow 子代理兜底（本函数不调 LLM，失败即按 exited-not-landed 保留 worktree 供续做/回退）。
    // 计算 landing 前先跑机械 fan-in ⇒ 成功则 landing=completed（status=done ∧ 无残留 worktree）。
    const finishAsync = async (code: number | null, signal: string | null, spawnErr: string | null): Promise<void> => {
      if (finished) return;
      // 已脱钩 ⇒ 退出流水线**一步都不进**（⛔ 尤其不 spawn 机械 fan-in）。
      if (isDetached()) return;
      // 一步跨进收尾流水线 ⇒ 此后再不可脱钩：fan-in 一旦开跑，它的产出只能由本循环收尾，
      // 中途脱钩会让下一个循环把同一个 dispatch 当孤儿**再跑一次 fan-in**（双 fan-in）。
      // ⛔ 本行与 `detach()` 里的 `pipelineStarted` 读是同一份同步状态，二者之间没有 await
      // （JS 单线程）⇒ 「fan-in 已开跑却仍被脱钩」这一步在时序上不存在。
      if (detachSignal) detachSignal.pipelineStarted = true;
      let mechResult: MechanicalFanInResult | null = null;
      let shortCircuitReason: string | null = null;
      if (code === 0 && !spawnErr) {
        const paths = worktreePathsForTask(rootDir, taskId);
        if (paths.length > 0 && paths[0]) {
          // gap-worker-ac-check-shortcircuit：spawn 机械 fan-in【前】先查 worktree 任务体 AC/DoD 全勾
          // ——未全勾（含段缺失 fail-closed）⇒ 不 spawn fan-in（省整条 fan-in + 锁排队），直接
          // exited-not-landed + 原因「AC 未全勾」。与 step 6.5 ac-precheck 互补：那是 suite 前（已烧了
          // merge/delta/typecheck/scoped），这是 fan-in 进程都不起（连锁都不排）。
          const sc = acShortCircuitVerdict(paths[0], taskId);
          if (sc.shortCircuit) {
            shortCircuitReason = sc.reason;
          } else {
            const startMechMs = Date.now();
            // 每任务新进程（gap-fan-in-token-gate-version-mismatch-self-lock）：机械 fan-in 不再在本守护
            // 进程 in-process 跑（守护是主检出旧代码、但 fan-in 编排脚本从 worktree 加载 ⇒ 版本错位），
            // 改为 spawn 一个 fresh node 进程加载【主检出】的 worker-driver.ts --mechanical-fan-in——
            // 执行器（entry）跟 driver 同版（⛔ 不用 worktree 的：stale worktree 缺新 argv ⇒ unknown
            // argument ⇒ parse-mechanical-fan-in red，gap-fan-in-spawn-stale-worktree-executor-missing-argv）；
            // 锁半（acquireFanInLock）与编排半（ff-merge.ts 模块）同源（都在 worktree），改了
            // worker-driver.ts 的任务 fan-in 不再用旧锁/旧编排。⛔ 不是 token 闸一例，是「fan-in 脚本从
            // worktree 加载、发起者从主检出旧进程运行」的架构错位整个类。
            //
            // SPEC-goal-branch §4.3：落地目标由【同一解析函数】给出——branch-mode goal 的任务 fan-in
            // 到 `goal/<id>`（并在 fan-in 内追平 develop），非 goal 任务仍落 develop（opt-in 缺省）。
            // 合批队列必须在机械 fan-in 之前 flush（ff-merge 的前置是主检出干净树）——同上。
            //
            // gap-goal918-firstlanding-guardrail-exited-not-landed-rounds（AC3 的断点）：这里此前是
            // **一次** fan-in 调用，失败即整轮记 exited-not-landed、任务等下一次派发（新一轮 worker
            // 会话）才落地 ⇒ 该任务永远失去「首轮落地」身份。对**合并目标在长 suite 窗口里前进**那
            // 两类红（validated-candidate-stale / ff 非快进），fan-in 自己的结论就写着「重跑」（step 1
            // 会重新 merge 新 tip），它们是轮内可自愈的；其余红（suite / anti-drift / delta / merge
            // 冲突）逐字不变。⛔ 不是新判定点：走的是既有 spawnMechanicalFanIn 同一入口。
            const run = await runFanInWithInRoundRetry({
              runner: fanInRunner ?? spawnMechanicalFanIn,
              task: taskId, worktree: paths[0], root: rootDir, runId,
              mergeTarget: resolveTaskMergeTarget(taskId, rootDir),
              onAttempt: (attempt) => {
                flushBookkeepingCommits(rootDir);
                if (attempt > 1 && json) {
                  process.stdout.write(
                    `${JSON.stringify({ event: "mechanical-fan-in-retry", task: taskId, attempt })}\n`,
                  );
                }
              },
            });
            mechResult = run.result;
            if (run.attempts > 1) inRoundFanIn = { attempts: run.attempts, retried_classes: run.retriedClasses, terminal_class: run.terminalRedClass };
            // fan-in 结束时刻（相位直接量）：此刻 fan-in 子进程已 exit、结果已解析回来。⛔ 与
            // `worker_exited_at` 是两个不同的相位——这正是本任务要把它们分开的那一对。
            faninEndedAtMs = Date.now();
            if (json) {
              process.stdout.write(
                `${JSON.stringify({ event: "mechanical-fan-in", task: taskId, wall_clock_ms: Date.now() - startMechMs, attempts: run.attempts, ...mechResult })}\n`,
              );
            }
          }
          // D5：落地判定改从 ff 结果（mechResult.landedSha）派生 ⇒ 不再需要 syncDocBranchToDevelop
          // 把 develop merge 进 doc-only 工作分支（那是一个 best-effort + 静默 catch 的补丁，冲突即假
          // exited-not-landed）——该补丁随 D5 退役，finish() 里 computeLandingState 直接读 landedSha。
        }
      }
      finish(code, signal, spawnErr, mechResult, shortCircuitReason);
    };

    // spawn 同步抛错（罕见，如非法 options）：无 ChildProcess ⇒ 直接终态。
    if (!child) {
      finish(null, null, spawnError || "spawn failed");
      return;
    }

    // ⛔ ENOENT 等 spawn 失败：spawn 返回 ChildProcess 但 child.pid === undefined，'error' 事件
    // 异步发出（若无监听器会变成未捕获异常把驱动打成 exit 1）。因此【无条件】先挂 'error' 监听，
    // 再由随后的 'close'（code=-2/signal 空）走 spawn-failed 终态。spawn 成功时才报 worker-spawned。
    child.on("error", (err) => {
      spawnError = String(err && err.message ? err.message : err);
    });
    child.on("close", (code, s) => {
      // 相位直接量：这一句是「worker 什么时候退出的」在整条流水线里的**唯一**取数点
      // （`child.on("close")` 的子进程退出时刻，由内核投递）。⛔ 不要在 finish() 里再补一次
      // Date.now()——那时 fan-in 已经跑完，读到的会是 fan-in 结束时刻（正是本任务要分开的两个相位）。
      if (workerExitedAtMs === null) workerExitedAtMs = Date.now();
      // ② live-state：child exit 是 driver 确实知道的第二个相位边界（implementing → fan-in /
      // awaiting-land）。与上面的 `workerExitedAtMs` 同一处取值——⛔ 不在 finish() 里再补一次
      // （那时可能是 fan-in 结束时刻）。已脱钩 ⇒ 本循环不再报告它（下一个循环的 reconcile 接管）。
      if (!isDetached()) {
        onWorkerExited?.({ code, signal: s ?? null, spawnError });
      }
      void finishAsync(code, s ?? null, spawnError);
    });

    if (child.pid && json) {
      process.stdout.write(
        `${JSON.stringify({ event: "worker-spawned", task: taskId, worker_pid: workerPid, in_flight_count: inFlightCount, run_id: runId })}\n`,
      );
    }
    if (pidFile && workerPid) {
      appendWorkerPid(pidFile, workerPid);
    }
    // gap-worker-driver-restart-orphan-no-outcome-no-timeout：spawn 后立刻把 dispatch 元数据持久化
    // （driver 重启死掉后内存 running 整体丢失，这份影子供下一个实例 adopt/finalize）。⛔ workerPid
    // 为 null（spawn 失败）不写——没有可被孤儿的进程。finish() 里清对应条目。
    if (workerPid) {
      upsertDispatchRecord(dispatchStoreFile(rootDir), {
        taskId,
        runId,
        workerPid,
        selectorReason,
        startedAtMs,
        timeoutDeadlineMs: timeoutMs > 0 ? startedAtMs + timeoutMs : 0,
        cmdlineFingerprint: argv.join(" "),
      });
    }

    // 脱钩的**清理半边**（见 `WorkerDetachSignal.onDetach`）：脱钩后这个 worker 仍然活着，但它挂在本
    // 进程事件循环上的 handle 会把循环钉住（「循环已停」的判据读的正是进程退出 / pid 文件摘除）⇒
    // 必须清掉。stderr 现在是常规文件（gap-anchor-refresh-loses-inflight-worker-round）⇒ 清理项从
    // 「销毁/解引用管道」变成「停掉转发 tailer」：文件本身与 worker 的 fd 都不属于本进程，脱钩后
    // worker 照常写、下一个循环也能按同一 path tail。⛔ child 本身仍要 unref。
    if (detachSignal) {
      (detachSignal.onDetach ??= []).push(() => {
        if (stderrTailer) { clearInterval(stderrTailer); stderrTailer = null; }
        try { child?.unref(); } catch { /* 已退出 */ }
      });
    }

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        // 已脱钩 ⇒ ⛔ 不杀：超时监管随脱钩一并移交给 adopt 它的新循环（它沿用同一份
        // `timeoutDeadlineMs`，到期自己 SIGTERM ⇒ 语义不变，只是执行者换成活着的那一个循环）。
        if (isDetached()) return;
        timedOut = true;
        // 超时 ⇒ SIGTERM worker（保留 worktree）。close 事件随后触发并带走 signal=SIGTERM。
        try { child!.kill("SIGTERM"); } catch { /* 已退出 */ }
      }, timeoutMs);
    }
  });
}

// ── 阶段 4（AC129）常驻驱动 + 自主选任务：选择环 / selector worker / 判停 ───────────────────────────

// shuffle / defaultReadyPoolArgv / readyPoolCheck / defaultSelectorArgv / parseSelectorOutput /
// runSelectorWorker 已上收 driver-runtime.ts（Layer 1a · source/select）——派发环经 import 消费，
// ⛔ 不在此保留平行实现（AC151）。Touches 互斥过滤经 driver-filters.ts 的 touchesDisjoint 谓词。

/** 常驻循环里一条在飞 worker 的追踪态（done 由 `.then` 置位，reap 据此移除）。 */
interface RunningWorker {
  task: string;
  done: boolean;
  /** 派发时刻（epoch ms）——round 载体 in_flight_task_starts 的数据源（gap-live-fan-in-window-
   *  elapsed-zero：Live 页 fan-in 窗口 elapsed 需真起点，driver 派发时已知）。 */
  startedAtMs: number;
  /** 该次尝试的 runId（live-state 快照字段；与 outcome/round 载体同源，⛔ 不另编一个）。 */
  runId: string;
  /** worker 子进程 pid（spawn 回调写入；spawn 失败 / 冷启动接管时为 null）。 */
  workerPid: number | null;
  /** driver 侧观测到的执行相位——**只用于 live-state 投影**，⛔ 不参与任何派发/判停判定。
   *  spawn ⇒ implementing；child exit ⇒ fan-in（进入落地流水线）或 awaiting-land（不跑 fan-in）。 */
  phase: WorkerLivePhase;
  promise: Promise<WorkerRunResult>;
  /** 停机脱钩（gap-worker-kind-stop-waits-for-all-in-flight-workers-instead-of-detaching-for-
   *  adoption）：kind 停机时把本 worker 留给下一个循环。返回 `true` = 已脱钩；`false` = **不可脱钩**
   *  （收尾流水线已在跑，见 `WorkerDetachSignal.pipelineStarted`）——那种条目必须等它自己收尾完，
   *  ⛔ 不能退环（退环会让它的产出无人认领、派发记录留着 ⇒ 下一个循环再跑一次 fan-in）。
   *  三个创建点（spawnSelected / adopt / resume-fan-in）各经 `makeDetachFn` 或恒 `false` 给出。 */
  detach: () => boolean;
}

/** 常驻循环的选项（`main` 无 --task 分支装配后传入）。 */
export interface ResidentOptions {
  rootDir: string;
  cap: number;
  timeoutMs: number;
  workerCmdOpts: WorkerCmdOptions;
  selectorArgv: string[] | null;
  readyPoolArgv: string[] | null;
  resourceGateArgv: string[] | null;
  outcomeFile: string;
  runId: string | undefined;
  runPrefix: string;
  json: boolean;
  pidFile?: string;
  /** liveness 检查命令覆盖（测试缝）；null = 用 defaultLivenessCheckArgv(rootDir, "worker")。 */
  livenessCmd: string[] | null;
  /** 无在飞 worker 且瞬时 WAIT 时的轮询间隔（ms）；缺省 RESIDENT_INTERVAL_MS_DEFAULT。测试缝传小值。
   *  ⚠️ gap-event-dispatch-wakeup-fallback：本值**仍是**丢事件/重启时的 fallback 上界——event 模式也
   *  ⛔ 不得延长或移除它（AC3）。 */
  intervalMs: number;
  /** dispatch wake 模式（gap-event-dispatch-wakeup-fallback）。缺省 `polling`（生产默认）：无在飞时的等待
   *  就是原样 `sleep(intervalMs)`。`event` = 状态变化唤醒、轮询保留为 fallback。⚠️ 生产默认只在
   *  docs/analysis/event-dispatch-replay.json 的统一 tasks/h +10%/95% CI 与四项 guardrail 通过后才可切换；
   *  当前读数 `proceedToEventDispatch:false` ⇒ 默认保持 polling。 */
  dispatchWakeMode?: "polling" | "event";
  /** 事件去抖静默窗（ms，缺省 250）；仅 event 模式生效。测试缝传小值。 */
  dispatchWakeDebounceMs?: number;
  /** 协调地板（gap-worker-driver-reconcile-interval）：至少每 reconcileMs 协调一次，哪怕所有边沿事件
   *  （worker 退出）都丢了 ⇒ 降级「慢但正确」而非「静默停摆」。缺省 RECONCILE_INTERVAL_SECS_DEFAULT*1000。 */
  reconcileMs: number;
  /** 重试上限（gap-worker-driver-retry-cap-not-wired）：同一任务连续 N 次 exited-not-landed 未落地 ⇒
   *  标 needs-human 并停止重派。缺省 RETRY_CAP_DEFAULT（与 promotion 的 --max-fix-retries 同值）。 */
  maxRetries: number;
  /** 快速死亡退避配置（gap-worker-driver-selector-api-error-no-backoff）：quickDeathMs / backoffThreshold /
   *  baseBackoffMs / maxBackoffMs。退避上限（markNeedsHuman 阈值）复用上面的 maxRetries。 */
  backoffCfg: QuickDeathBackoffConfig;
  /** push 滞后检查的被推分支（gap-fan-in-push-silently-fails-no-detection）：缺省 = 机械 fan-in 的
   *  merge target（develop）。⛔ 不硬编码在检查器里——第三方项目的基线分支不叫 develop。 */
  pushBranch?: string;
  /** push 滞后检查的远端名；缺省 origin。 */
  pushRemote?: string;
}

/**
 * 常驻选择环（AC1 常驻 + AC2 自主选任务 + AC3 判停）。
 *   循环：reap 已完成的 worker → 池非空且未达 cap 且未判停 ⇒ 走选择环（ready-pool-check → 减在飞集 →
 *   打散 → selector worker）→ spawn → 等一个结束 → 再 reap。判停分两态
 *   （gap-worker-driver-stopreason-latch-permanent-stop，⛔ stopReason 一旦赋值永不复位 = 瞬时拒被永久 latch）：
 *     - 终态（mcp-halt，人 halt 且明示终止）⇒ latch stopReason：停止起新 worker，在飞全部跑完才退出；
 *     - 瞬时 WAIT（resource-gate-wait / pool-empty / Touches-deps 过滤）⇒ ⛔ 不 latch：本轮不派、
 *       下一轮重读 stopCondition；无在飞 worker 时等 intervalMs 重读，⛔ 不退出（退出 = 把恢复外包给
 *       supervisor 重启）。退出码 = 首个非零 worker 码（仅在终态 latch 后返回）。
 *
 * 拆分状态（god-module finding `god-module-worker-driver`，runId architecture-analysis-1793622670475）：
 *   机械 fan-in 半边【已拆】→ worker-fan-in.ts（gap-arch-worker-fan-in-extract-from-worker-driver，done）。
 *   常驻环半边由 gap-worker-driver-resident-loop-decomposition-discovery（done）做了四关注点切分
 *   （①状态机 ②派发决策 ③派发执行 ④落账）与执行顺序 ④→①（②③ 是控制脊、⛔ 不做第一刀），但其 DoD
 *   明确「不实现拆分、不开 goal」⇒ 分析→执行交接从未发生、无后续执行任务，故 finding 复发。
 *   下一执行增量 = ④ 落账（writeRound/writeErrorRound → worker-round-ledger.ts），再 ① 状态机。
 */
export async function runResidentLoop(opts: ResidentOptions): Promise<number> {
  const { rootDir, cap, timeoutMs, workerCmdOpts, selectorArgv, readyPoolArgv, resourceGateArgv, outcomeFile, runId, runPrefix, json, pidFile, livenessCmd, intervalMs, reconcileMs, maxRetries, backoffCfg } = opts;
  // dispatch wake（gap-event-dispatch-wakeup-fallback）：缺省 polling = 与改动前逐字相同的行为。
  const dispatchWakeMode: "polling" | "event" = opts.dispatchWakeMode ?? "polling";
  // push 滞后检查的被推分支/远端（gap-fan-in-push-silently-fails-no-detection）：缺省 = 机械 fan-in 的
  // merge target（develop）/ origin —— 该分支正是本驱动 ff 落地的那条线，也是「领先 orgin 就该推」的对象。
  const pushBranch = opts.pushBranch ?? "develop";
  const pushRemote = opts.pushRemote ?? "origin";

  // 主检出脏状态观察（阶段 2 ③，gap-worker-driver-stashifdirty-stashes-others-uncommitted）：⛔ 不 stash
  // 共享主检出（脏改动属他人）。stash 事件仍发射供观测（stashed=false + files 列出脏文件）。非 git no-op。
  const stash = stashIfDirty(rootDir);
  if (json) {
    process.stdout.write(`${JSON.stringify({ event: "stash", stashed: stash.stashed, files: stash.files, error: stash.error })}\n`);
  }

  // 启动时的【滞留簿记回收】（gap-meta-flushbookkeepingcommits）：上一个驱动进程可能在「派生注记
  // 已写盘、提交还留在合批队列」之间死掉。队列现在落盘（`.quay/bookkeeping-queue.jsonl`）⇒ 本进程
  // 第一轮之前就能把它清掉——⛔ 不让一段滞留的 `tasks/*.md` 脏改动先挡掉一次 doc→develop
  // （`take-develop` 的脏树守卫在轮内，见 driver-filters 的 discardedCommitsAreDisposable）。
  // 位置在这里是**事件**而非时间阈值（硬规则 4 推论二）：驱动启动时结构上没有任何本进程的在飞
  // worker，正是合批 flush 允许的那个「无在飞」条件。失败不致命（记录卡住不该搞死启动），但不静默。
  try {
    const recovered = flushBookkeepingCommits(rootDir);
    if (!recovered.committed && recovered.files.length > 0) {
      process.stderr.write(`worker-driver: startup bookkeeping recovery failed for [${recovered.files.join(", ")}] — still queued\n`);
    }
    if (json && recovered.files.length > 0) {
      process.stdout.write(`${JSON.stringify({ event: "bookkeeping-recovered", committed: recovered.committed, files: recovered.files })}\n`);
    }
  } catch (e) {
    process.stderr.write(`worker-driver: startup bookkeeping recovery threw: ${(e as Error)?.message ?? String(e)}\n`);
  }

  const running: RunningWorker[] = [];
  const results: WorkerRunResult[] = [];
  let stopReason: string | null = null;

  // 重试上限（gap-worker-driver-retry-cap-not-wired）：worker 派发的任务可无限次 exited-not-landed 重派
  // ⇒ 补 retryExhausted 集合填充（同 promotion 的 RetryState 形态，单一真相源 = driver-filters.ts 的
  // advanceRetryCap / markNeedsHuman）。每 worker 结束若 exited-not-landed ⇒ 连续失败计数 + 达上限标
  // needs-human（ready→needs-human），needsHuman 集合同进 retryCapNotExhausted / notNeedsHuman 过滤 ⇒
  // 不再无限重派。跨轮存活于常驻循环内（⛔ 不落盘，与 promotion 的 RetryState 同寿命）。
  // AC-914（GOAL-909）：状态与转移已收进 `worker-pool.ts` 的 `class WorkerPool`（`#retryState` /
  // `#backoffState` 私有字段）——本环只持有一个 `workerPool` 实例，⛔ 不再有闭包局部的 retry/backoff 状态。
  const workerPool = new WorkerPool();
  // gap-mark-needs-human-commit-after-write：markNeedsHuman 翻转结果（含 committed）经 writeRound 落进
  // 每轮 round 记录（生产载体——生产 driver argv 无 --json ⇒ json 事件不可观测，同 cold-start-inflight）。
  // splice(0) 快照并清空 ⇒ 每轮只报【本轮新】的翻转，⛔ 不累积跨轮。
  const needsHumanResults: Array<{ id: string; ok: boolean; committed: boolean; reason: string }> = [];
  // 重试上限豁免判定（gap-retry-cap-flip-conflates-own-defect-with-unrelated-flaky）：每轮【新】的三态
  // 判定结果（splice(0) 快照清空，⛔ 不跨轮累积）。生产载体 = round 记录（生产 driver argv 无 --json ⇒
  // json 事件不可观测，同 markNeedsHuman 的 needsHumanResults）。三态在 round 记录里可区分（AC5）。
  const retryExemptions: NonNullable<Parameters<typeof computeWorkerRoundRecord>[0]["retryExemptions"]> = [];
  // 归因不出的后续动作判定（gap-fan-in-suite-red-with-no-attributable-test-still-redispatches-worker）：
  // 每轮【新】的判定结果（splice(0) 快照清空，⛔ 不跨轮累积）。kind ∈ count-and-retry / stop-terminal
  // 在 round 记录里可区分（AC3 生产载体）。
  const exitedNotLandedStops: Array<{ task: string; kind: string; verdict: string; reason: string; suiteLogHash: string | null }> = [];

  // 快速死亡退避（gap-worker-driver-selector-api-error-no-backoff）：worker <quickDeathMs 快速死亡连续
  // ≥backoffThreshold 次 ⇒ 对该 task 设 backoffUntil（指数退避，⛔ 不立即重派）；退避到上限（maxRetries）
  // ⇒ markNeedsHuman（复用现有重试上限机制，⛔ 不无限退避）。状态按 task 记（⛔ 不全局——一个任务退避
  // 不拖垮别的任务，AC2）。跨轮存活于常驻循环内（⛔ 不落盘，与 retryState 同寿命）。
  // AC-914：状态容器（counts / transientCounts / backoffUntil / signatureSeen）由上面 `pool` 的
  // `#backoffState` 私有持有——本环 ⛔ 不再声明任何退避状态局部变量。

  // gap-worker-driver-cold-start-inflight-refresh：冷启动在飞排除集【每趟 pass 现观测】（SPEC §5.2
  // actual=observe()），不再是循环外一次性 const 快照——原 gap-worker-driver-cold-start-inflight-blind
  // 只修了「冷启动 ⇒ 不重复派发」一个方向（快照冻结 ⇒ 冷启动 worker 结束后其 task 仍永久假在飞、
  // 本驱动余生不可派，硬规则 5b 只修被报出来的那一个方向）。restart / supervisor 崩溃自动 respawn
  // 后，新驱动的 running 是纯内存数组、从空集起，不认得重启前就存活的 worker；枚举真实存活的 task
  // worktree + 交叉核对存活 quay-task-worker 进程，把「worktree 在 ∧ 存活 worker 在」的 task 纳入
  // 排除集（⛔ 重复派发撞同一 worktree，被杀后还会误删原 worker 仍在用的共享 worktree）。每轮重扫 ⇒
  // worker 退出 / worktree 消失任一发生，task 即离开排除集、重新可派（AC2 承重条）。观测结果落
  // round 记录（生产可见载体——生产 driver argv 无 --json，原「cold-start-inflight」诊断从不发射，
  // 硬规则 6 来源不完备）。这些 task 不占内存 running（无 promise 可 await），但作为「已在飞」参与
  // ready-pool 减项 / active 过滤 / Touches 互斥，⛔ 不阻塞其它 task 的派发。
  let coldInflight = new Set<string>();
  // 本轮 push 滞后检查读数（gap-fan-in-push-silently-fails-no-detection AC7）。⚠️ 声明在 while 之外
  // （与 coldInflight 同族）⇒ writeRound / writeErrorRound 直接从闭包读它，两处调用的签名逐字不变；
  // 每轮开头显式复位 ⇒ ⛔ 上一轮的读数不会漏进本轮（尤其不会把「上一轮跑过」伪装成本轮跑过，硬规则 3b）。
  let pushLagReading: PushLagRoundRecord | null = null;
  // 本轮 release 分支 janitor 读数（gap-ac271-finish-step-needs-self-acting-carrier）。声明位置与上面
  // pushLagReading 同族（while 之外 + 每轮开头复位）：writeRound / writeErrorRound 直接从闭包读它，
  // 且错误轮（janitor 步【之后】才抛错）也能带上「本轮真跑过」的读数（⛔ 不抹成 null = 不让「跑过」
  // 与「没跑」在错误轮上不可区分，硬规则 3b）。⛔ 缺省 null = 没跑该步 ≠ evaluated:true+branchCount:0。
  let releaseBranchJanitorResult: JanitorResult | null = null;
  // 本轮 apply-filters 步的归因条目（GOAL-037 / AC-362）。声明位置与 pushLagReading 同族（while 之外 +
  // 每轮开头复位）⇒ writeRound / writeErrorRound 直接从闭包读它，两处调用的签名逐字不变。三态可分
  // （硬规则 3b）：null = 本轮【没跑】该步；[] = 跑过且无候选被滤；非空 = 逐条归因。同一轮多次进选择环
  // ⇒ 逐次追加（⛔ 不跨轮——轮首复位，上一轮的条目不漏进本轮记录）。
  let filterTrace: FilterTraceEntry[] | null = null;
  // 本轮轮末自动收紧读数（GOAL-037 / AC-367）。声明位置与 pushLagReading 同族（while 之外 + 每轮
  // 开头复位）⇒ writeRound / writeErrorRound 直接从闭包读它，两处调用的签名逐字不变。三态可分
  // （硬规则 3b）：null = 本轮【没跑】该步（放宽没启用 / 在该步之前抛错）；对象 = 跑过，带 verdict
  // 与读数。⛔ null 与「跑过且未超阈值」不得同形——那正是 AC-367 要区分的那两件事。
  let autoTightenReading: AutoTightenRoundRecord | null = null;
  // 本轮 goal 分支读数（SPEC-goal-branch-2026-10-03 §4.3/§4.9）：① 每个在飞任务解析出的落地目标
  // （task id → "develop" / "goal/<id>"，回答裁定②的「无法区分」）；② 无 goal_ac 且 Touches 与
  // branch-mode goal 在飞任务重叠的未标注读数（裁定⑧⑰：只报告不阻塞）。声明位置与 pushLagReading 同族
  // （while 之外 + 每轮开头复位）⇒ writeRound / writeErrorRound 从闭包读，两处签名逐字不变；
  // ⛔ 缺省 null = 没跑该步 ≠ {} / []（跑过且为空）——硬规则 3b。
  let goalBranchTargets: Record<string, string> | null = null;
  let goalBranchOverlaps: GoalBranchUntaggedOverlap[] | null = null;
  // 本轮「在飞集里每个任务的归宿」（gap-meta-computeworkerroundaction）。声明位置与上面几条同族
  // （while 之外 + 每轮开头复位）⇒ writeRound / writeErrorRound 从闭包读，两处签名逐字不变。
  // 三态（⛔ 缺省 null = 没跑该步 ≠ [] = 跑过且在飞集为空——硬规则 3b）。
  let inFlightDispositions: InFlightTaskDisposition[] | null = null;
  const inFlightTasks = (): string[] => running.map((r) => r.task).concat([...coldInflight]);
  // 现读在飞集的归宿（在飞任务少 ⇒ 每轮现读代价小）。这条读数回答的正是「池里有货 + 有任务被占住，
  // 为什么它这一轮没被派」——此前该问题在 round 载体上**没有任何字段**可答（filter_trace 盖不到：
  // 在飞集是在 ready-pool 之前减掉的，被占住的任务根本不会成为候选）。
  const computeInFlightDispositionReading = (): void => {
    inFlightDispositions = computeInFlightTaskDispositions(inFlightTasks(), (id) => readInFlightStoreFacts(rootDir, id));
  };
  // 装配本轮的 goal 分支读数（在飞任务少 ⇒ 每轮现读代价小）。读不懂的下游一律按「未查」处理
  // （resolveTaskMergeTarget 内部 fail-safe 落 develop；Touches 读不到即跳过，⛔ 不报成「无重叠」）。
  const computeGoalBranchReading = (): void => {
    try {
      const ids = inFlightTasks();
      const targets: Record<string, string> = {};
      for (const id of ids) targets[id] = resolveTaskMergeTarget(id, rootDir);
      goalBranchTargets = targets;
      const overlaps: GoalBranchUntaggedOverlap[] = [];
      for (const id of ids) overlaps.push(...findGoalBranchUntaggedOverlap(rootDir, id, ids));
      goalBranchOverlaps = overlaps;
    } catch {
      // 读不懂 ⇒ 保持 null（未查），⛔ 不伪装成「跑过且为空」。
      goalBranchTargets = null;
      goalBranchOverlaps = null;
    }
  };
  // gap-live-fan-in-window-elapsed-zero：每任务派发时刻（task id → ISO 起始）。只覆盖内存 running
  // （driver 派发时已知 startedAtMs）；冷启动在飞 task 无起点 ⇒ 不入图（readLive 对缺起点回退 nowMs，
  // 诚实「刚起步」而非伪造长时长）。
  const inFlightTaskStarts = (): Record<string, string> => {
    const map: Record<string, string> = {};
    for (const r of running) map[r.task] = new Date(r.startedAtMs).toISOString();
    return map;
  };

  // `.quay/live-state.json` 的唯一写入器 + 四个事件调用点（gap-live-state-small-carrier-…）：
  //   ① spawnSelected（spawn 成功）② runOneWorker 的 child close（exit）③ onWorkerFinished（terminal）
  //   ④ writeRound（每轮心跳）。⛔ 投影只用于写快照，不参与任何派发/判停判定。
  const liveState = new LiveStateProjection(rootDir);
  /**
   * 本刻的**权威在飞集**（常驻环自己的 `running` + 冷启动观测到的存活 worker），投影成快照条目。
   * ⛔ 这是唯一一处把 driver 状态翻译成 live-state 条目的代码（四个调用点共用）——不各写一份。
   */
  const liveStateInputs = (): LiveStateInput[] => {
    const out: LiveStateInput[] = running
      .filter((r) => !r.done) // 终态已算完的条目在下一次 reap 前仍在 running 里，⛔ 不得回报为在飞
      .map((r) => ({
        taskId: r.task,
        runId: r.runId,
        phase: r.phase,
        startedAtMs: r.startedAtMs,
        workerPid: r.workerPid,
      }));
    const seen = new Set(out.map((e) => e.taskId));
    if (coldInflight.size > 0) {
      // 冷启动在飞（上一个 driver 留下、本进程没有 promise 的存活 worker）也属于本工作区的在飞集。
      // dispatch 载体给出真实 runId / 起点 / pid；**无记录**（手工起的 worker）⇒ 起点取本刻（readLive
      // 对缺起点同样回退 nowMs：诚实「刚起步」，⛔ 不伪造一段长 elapsed）。
      let store: Record<string, DispatchRecord> = {};
      try { store = readDispatchStore(dispatchStoreFile(rootDir)); } catch { store = {}; }
      const nowMs = Date.now();
      for (const id of coldInflight) {
        if (seen.has(id)) continue;
        const rec = store[id];
        out.push({
          taskId: id,
          runId: rec?.runId ?? `worker-${id}`,
          phase: "implementing",
          startedAtMs: typeof rec?.startedAtMs === "number" ? rec.startedAtMs : nowMs,
          workerPid: typeof rec?.workerPid === "number" ? rec.workerPid : null,
        });
      }
    }
    return out;
  };

  // round 心跳（AC138-3）：worker-outcome 只在任务真完成时写，池空时 outcome 停更会被 supervisor
  // status 的 last_record_ts（读全载体 max）误读为「死亡」；round 每轮循环无条件写一条作 liveness 直接量。
  const roundFile = path.join(rootDir, WORKER_ROUND_REL);
  /** dispatch wake 的本轮读数（gap-event-dispatch-wakeup-fallback）。polling ⇒ null（三态，⛔ 不用全 0
   *  伪装成「跑了但没事件」）。同时推进消费游标到**已 drain** 的位置（⛔ 不推进到「已 ingest」——
   *  崩溃在 ingest 与派发之间时必须重放，否则丢一次唤醒）。 */
  const dispatchWakeReading = (): DispatchWakeRoundRecord | null => {
    if (dispatchWakeMode !== "event") return null;
    const reading: DispatchWakeRoundRecord = {
      mode: "event",
      // 现读（⛔ 不用启动时的一次性快照：watch 后来失败必须如实变成 unavailable，否则「没在看」与
      // 「看了没事件」在 round 载体上同形）。
      observer: wakeObserver ? wakeObserver.reading() : wakeObserverReading,
      ingested_total: wakeReadings.ingested,
      duplicates_total: wakeReadings.duplicates,
      classes_total: { ...wakeReadings.classes },
      wake_count_total: wakeReadings.wakeCount,
      fallback_count_total: wakeReadings.fallbackCount,
      replayed_events: wakeReadings.replayed,
      latencies_ms: wakeReadings.latenciesMs.splice(0),
      last_drain: wakeReadings.lastDrain,
      cursor_consumed: wakeReadings.consumedLine,
    };
    writeDispatchWakeCursor(rootDir, { consumed: wakeReadings.consumedLine });
    return reading;
  };
  const writeRound = (round: number, inFlight: number, pool: number | null, reason: string | null, terminal: boolean, spawned: number, liveness: LivenessResult | null, reconciled: string[], supersededReclaim: ReclaimSupersededResult | null, detached: { detached: string[]; undetachable: string[] } = { detached: [], undetachable: [] }): void => {
    computeGoalBranchReading(); // SPEC-goal-branch §4.3/§4.9：写记录前现读本轮在飞任务的落地目标与未标注重叠
    // gap-meta-computeworkerroundaction：写记录前现读在飞任务的归宿（⛔ 不省略——「被占住不派」与
    // 「池里没活」必须在载体上不同形）。
    computeInFlightDispositionReading();
    const record = computeWorkerRoundRecord({
      round,
      runId: runId ?? runPrefix,
      pid: process.pid,
      at: new Date().toISOString(),
      action: computeWorkerRoundAction({ reason, terminal, spawned, pool }),
      inFlight,
      pool,
      stopReason: reason,
      terminal,
      liveness,
      coldStartInflight: [...coldInflight].sort(),
      // gap-live-mechanical-fan-in-inflight-invisible：round 带上具体 task id（含机械 fan-in 窗口——
      // worker 已 exit、无 outcome、无 workflow-events，Live 页据此仍可见该任务）。
      inFlightTasks: inFlightTasks(),
      // gap-live-fan-in-window-elapsed-zero：round 同带每任务派发时刻（真起点），readLive 据此算
      // elapsed 而非恒回退 nowMs。
      inFlightTaskStarts: inFlightTaskStarts(),
      // gap-meta-computeworkerroundaction（闭包读，见 inFlightDispositions 的声明注释）：本轮在飞集里
      // 每个任务的归宿。「跑过且无在飞」= []，⛔ 与「没跑该步」（null）不同形。
      inFlightTaskDispositions: inFlightDispositions,
      needsHuman: needsHumanResults.splice(0),
      // gap-retrystate-needshuman-no-reconcile-with-disk-ready：本轮内存 needsHuman 与磁盘 status
      // 对账清除的 id（人翻回 ready ⇒ 下一轮重新可派），进 round 记录作生产可观测载体。
      reconciledNeedsHuman: reconciled,
      // gap-retry-cap-flip-conflates-own-defect-with-unrelated-flaky：本轮重试豁免三态判定（splice(0)
      // 快照清空，⛔ 不跨轮累积）。三态在 round 记录里可区分（AC5 生产载体）。
      retryExemptions: retryExemptions.splice(0),
      // gap-fan-in-suite-red-with-no-attributable-test-still-redispatches-worker：本轮「归因不出」的
      // 后续动作判定（splice(0) 快照清空）。kind 可区分（count-and-retry / stop-terminal）。
      exitedNotLandedStops: exitedNotLandedStops.splice(0),
      // gap-superseded-task-residual-worktree-never-reclaimed AC7：本轮 superseded worktree 回收结果
      // （候选数 0 也记 0，⛔ 不省略——「跑过且无候选」与「没跑」可区分）。
      supersededReclaim,
      // gap-ac271-finish-step-needs-self-acting-carrier：本轮 janitor 读数（同上，枚举为空也记）。
      releaseBranchJanitor: releaseBranchJanitorResult,
      // gap-fan-in-push-silently-fails-no-detection AC7（闭包读，见 pushLagReading 的声明注释）。
      pushLag: pushLagReading,
      // SPEC-goal-branch §4.3/§4.9（闭包读，见 goalBranchTargets 的声明注释）。
      mergeTargets: goalBranchTargets ?? {},
      goalBranchUntaggedOverlaps: goalBranchOverlaps,
      // GOAL-037（AC-362）（闭包读，见 filterTrace 的声明注释）：本轮 filtered-empty 的归因读数。
      filterTrace,
      // GOAL-037（AC-367）（闭包读，见 autoTightenReading 的声明注释）：本轮自动收紧读数。
      //   本步在 writeRound **之前**跑（step="auto-tighten"）⇒ 走到这里的轮它已定值。
      autoTighten: autoTightenReading,
      // gap-worker-kind-stop-waits-for-all-in-flight-workers-instead-of-detaching-for-adoption：
      // kind 停机轮里【脱钩交给下一个循环】与【不可脱钩（收尾流水线在跑）】的在飞 task。
      detachedWorkers: detached.detached,
      undetachableWorkers: detached.undetachable,
      // gap-event-dispatch-wakeup-fallback：本轮 wake/fallback/时延读数（polling ⇒ null）。
      dispatchWake: dispatchWakeReading(),
    });
    try { appendHeartbeatLine(roundFile, record); } catch { /* 记录写失败不致命（运行时日志，⛔ 不因日志炸循环） */ }
    // ④ live-state 心跳（每轮无条件一次）：保底新鲜度 —— 三个边沿事件之外，读者最多看到一个 round
    // 周期前的快照（≥ 边沿驱动的部分不会陈旧；此处的频率只需低于读侧的 stale 阈值）。
    liveState.heartbeat(liveStateInputs());
    if (json) process.stdout.write(`${JSON.stringify({ event: "round", ...record })}\n`);
  };

  /** 错误边界（gap-worker-driver-resident-loop-intermittent-hang）：循环体抛错时写一条 action=error 的
   *  round 记录——与正常 round 同载体（worker-round.jsonl）⇒ supervisor status 的 last_record_ts 不会因
   *  一轮抛错而判「死亡」（AC3：生产 round 无停写窗口），且 error/error_step/stop_reason 指到具体步骤
   *  （AC1 定位）。⛔ 写失败不致命（运行时日志）。 */
  const writeErrorRound = (round: number, step: string, message: string, stack: string, liveness: LivenessResult | null, pool: number | null, inFlight: number): void => {
    computeGoalBranchReading(); // 同 writeRound：错误轮也带本轮 goal 读数（⛔ 不因 error 抹成 null）
    const record = computeWorkerRoundRecord({
      round,
      runId: runId ?? runPrefix,
      pid: process.pid,
      at: new Date().toISOString(),
      action: "error",
      inFlight,
      pool,
      stopReason: `error (step=${step}): ${message}`,
      terminal: false,
      error: message,
      errorStep: step,
      liveness,
      coldStartInflight: [...coldInflight].sort(),
      inFlightTasks: inFlightTasks(),
      inFlightTaskStarts: inFlightTaskStarts(),
      // gap-meta-computeworkerroundaction：同款——已跑过该步（闭包非 null）则带上；在 cold-start
      // 观测之前就抛错 ⇒ 闭包仍为 null（本轮真没跑该步，⛔ 不抹成 []）。
      inFlightTaskDispositions: inFlightDispositions,
      needsHuman: [],
      reconciledNeedsHuman: [],
      retryExemptions: [],
      exitedNotLandedStops: [],
      // 抛错发生在 push-lag 步【之后】时，本轮确实跑过该步 ⇒ 把它带上（⛔ 不因「本轮以 error 收尾」
      // 就抹成 null——那会让「跑过且无滞后」与「没跑」在错误轮上不可区分，硬规则 3b）。
      pushLag: pushLagReading,
      // gap-ac271-finish-step-needs-self-acting-carrier：同款——janitor 步【之后】才抛错时，本轮
      // 确实跑过它 ⇒ 带上读数（⛔ 不抹成 null）。
      releaseBranchJanitor: releaseBranchJanitorResult,
      // SPEC-goal-branch §4.3/§4.9：同款——已跑过该步（闭包非 null）则带上，⛔ 不因 error 抹成 null。
      mergeTargets: goalBranchTargets ?? {},
      goalBranchUntaggedOverlaps: goalBranchOverlaps,
      // GOAL-037（AC-362）：同款——归因步【之后】才抛错时本轮确实跑过它 ⇒ 带上读数（⛔ 不抹成 null，
      // 否则「跑过且无候选被滤」与「没跑」在错误轮上不可区分，硬规则 3b）。在 apply-filters 之前抛错
      // ⇒ 闭包仍为 null（本轮真没跑该步）。
      filterTrace,
      // GOAL-037（AC-367）：同款——自动收紧步【之后】才抛错时本轮确实跑过它 ⇒ 带上读数。在该步之前
      // 抛错 ⇒ 闭包仍为 null（⛔ 两者不得同形）。
      autoTighten: autoTightenReading,
      // gap-event-dispatch-wakeup-fallback：错误轮同样带上本轮 wake 读数（⛔ 不因 error 抹成 null，
      // 否则「event 面在跑」与「polling」在错误轮上不可区分）。
      dispatchWake: dispatchWakeReading(),
    });
    try { appendHeartbeatLine(roundFile, record); } catch { /* 记录写失败不致命（运行时日志，⛔ 不因日志炸循环） */ }
    if (json) process.stdout.write(`${JSON.stringify({ event: "round", ...record })}\n`);
    // stack 单独落一条 stderr——stdout 是 JSON 事件通道，⛔ 不把多行 stack 塞进单行 JSON（会破坏解析）。
    if (stack) process.stderr.write(`worker-driver resident-loop error (round=${round} step=${step}): ${message}\n${stack}\n`);
  };

  /** 判停（AC3）：起新 worker 前逐轮读。halt 优先（终态，latch）；其次 resource-gate WAIT（瞬时，
   *  ⛔ 不 latch——gap-worker-driver-stopreason-latch-permanent-stop：WAIT 名字含 WAIT，负载高恰因在飞
   *  worker 在跑、worker 结束负载降但闸再没被读 = 自我锁死反馈环）。瞬时 WAIT 只让本轮不派、
   *  下一轮重读 stopCondition。⛔ AC151：判停经 Layer 0 的 makeStopCondition 消费（halt ∧ resourceGate
   *  单一实现），不各写一遍。 */
  const stopCondition = makeStopCondition(rootDir, "worker", resourceGateArgv);
  // AC-255（SPEC §7 阶段 C）：停机登记。anchor 请求停本 kind 时，本循环**与 mcp-halt 走同一条路**：
  // 不再起新 worker（下面的 dispatch-loop 条件），在飞全部跑完后 break（`running.length === 0` 那一支）
  // ⇒ ⛔ 不杀在飞子进程（§6.9 不变式 3，与旧 `quay driver stop` 的语义逐字相同）。
  registerKindStop("worker");

  // gap-per-kind-stop-is-in-memory-and-never-crosses-dist-bundles：进程内登记（`registerKindStop` 的
  // KIND_STOP 表）只在「anchor 与 worker 共享同一模块实例」时成立；shipped 产物里二者各是一份 esbuild
  // bundle、各自内联 driver-runtime ⇒ `kindStopRequested("worker")` 读的是本 bundle 自己那份表，
  // anchor 的请求**从未到达**（实测 2026-10-13：`stop --kind worker` 60s 超时后循环仍续跑 ~90+ 分钟）。
  // ⇒ 停机判据补上**盘上**那一条（`.quay/anchor-kind-stops.json`；见 `kindStopProbe` 的 WHY）。
  const workerStopProbe = kindStopProbe(rootDir, "worker");
  let workerStopProbeNoted = false;
  /** worker 的停机判据 = 进程内登记 ∨ 盘上停机记录。`not-evaluated` ⇒ ⛔ **不停**（fail-open：读不懂
   *  停机记录时停掉一个没人要求停的循环比漏一次停机更贵），但如实留痕一次（硬规则 3b）。 */
  const workerStopRequested = (): boolean => {
    if (kindStopRequested("worker")) return true;
    const reading = workerStopProbe.read();
    if (reading === "stopped") return true;
    if (reading === "not-evaluated" && !workerStopProbeNoted) {
      workerStopProbeNoted = true;
      process.stderr.write(`worker-driver: ${workerStopProbe.note}\n`);
    }
    return false;
  };

  /** 快速死亡判定闭包（注入 runOneWorker）：**唯一记账点**（计数 / 退避 / 跨任务签名观测），且必须在
   *  载体落盘【之前】跑到——跨任务关联（同一签名 + 不同任务 + 窗口内 ⇒ environment-fatal）依赖状态，
   *  逐记录的无状态重算看不到它。见 QuickDeathJudge 的头注释。 */
  const judgeQuickDeathFor = (taskId: string): QuickDeathJudge => (outcome, stderrTail) =>
    workerPool.recordQuickDeath(
      taskId, outcome.final_state, outcome.wall_clock_ms, Date.now(), maxRetries, backoffCfg,
      undefined, // 自有子进程（非孤儿 adopt）：无 /proc 存活实测取值
      (outcome as { selector_reason?: string | null }).selector_reason ?? null,
      stderrTail,
    );

  /** worker 终态记账（spawnSelected 与 adoptOrphanWorker 共用，⛔ 不各写一遍）：结果入 results + 重试上限
   *  （exited-not-landed 达上限标 needs-human）+ 快速死亡退避。spawnSelected 与 adopt 的 worker 退出后
   *  走同一归宿。
   *
   *  AC4（gap-reconcile-books-exited-orphan-with-commits-as-failed-instead-of-adopting-its-fan-in）——
   *  死孤儿的重试上限处置【已裁定】，两条路径据此分叉：
   *   · 【有产出】死孤儿 ⇒ resumeExitedOrphanFanIn 真跑了机械 fan-in ⇒ 结果【与正常 worker 同一归宿】：
   *     landed ⇒ completed（不计数，已落地）；fan-in 拒绝 ⇒ exited-not-landed（照常计数，含既有豁免：
   *     ff-not-fast-forward / unrelated-flaky / AC 短路动作分叉）。理由：它现在是一条【被测量的落地尝试】，
   *     是任务质量信号，理应按任务质量规则记账。
   *   · 【无产出】死孤儿 ⇒ 保持今天的行为：finalizeOrphanDispatch 直接 appendOutcomeToFile 写
   *     `failed: orphaned`，⛔ 返回值不入 results / 不进本函数 ⇒ 结构性不烧重试预算。理由：它是
   *     【基建事件】（driver 重启夹住了 worker 的退出、worker 尚无任何产出），不是任务质量信号——把它
   *     计入连续未落地会因基建原因把任务 park。 */
  /** 一次 worker 终态的【归一化】（AC-915 / GOAL-909）：把 outcome + 判定结果翻译成
   *  `WorkerOutcomeEvent`，并把既有观测面（`retry_exemptions` / `exited_not_landed_stops` / json 事件）
   *  照原样落下。⛔ 这里【不】决定「应用什么转移」——那是注册在 WorkerPool 上的处理单元的事；
   *  本函数只做读盘/判定与归一化（事件构造 ≠ 状态转移）。 */
  const normalizeWorkerOutcome = (r: WorkerRunResult): WorkerOutcomeEvent => {
    // 快速死亡判定已由 runOneWorker 在【写载体之前】做好（judgeQuickDeath 注入，见 QuickDeathJudge）
    // ——这里直接消费它的结论，⛔ 不再重算（重算会二次记账，且与载体写下的那一份可能不一致）。
    // 孤儿 adopt 路径的 outcome 不是 runOneWorker 产的（无该字段）⇒ 回落到原地的记录调用。
    const quickDeath: QuickDeathRecord = r.quickDeath ?? workerPool.recordQuickDeath(
      r.taskId, r.outcome.final_state, r.outcome.wall_clock_ms, Date.now(), maxRetries, backoffCfg,
      (r.outcome as { orphan_pid_liveness?: OrphanPidLiveness | null }).orphan_pid_liveness ?? undefined,
      (r.outcome as { selector_reason?: string | null }).selector_reason ?? null,
      // 第二个判定面：worker stderr 的末尾捕获（runOneWorker 边转发边留的尾部窗口）。
      (r.outcome as { worker_stderr_tail?: string | null }).worker_stderr_tail ?? null,
    );

    let exitedNotLanded: ExitedNotLandedOutcome | null = null;
    // 重试上限（gap-worker-driver-retry-cap-not-wired）：worker 结束若 exited-not-landed ⇒ 连续失败
    // 计数 + 达上限标 needs-human（ready→needs-human）。needsHuman 集合进 retryCapNotExhausted 过滤 ⇒
    // 下一轮不再重派（与 markNeedsHuman 的 status 翻转双保险——即使磁盘写失败，内存过滤也挡重派）。
    if (r.outcome.final_state === "exited-not-landed") {
      if (isFfNotFastForwardFailure(r.outcome)) {
        // ff-not-fast-forward（分支滞后，非代码缺陷）不计重试上限——continue-cycle 识别为 transient
        // 续做态，继续 CONTINUE 重派（merge develop 再 ff 自愈），⛔ 不把 3 次 branch-lag 误判成真缺陷
        // 标 needs-human（那会静置 RECOMMENDED 不派，需人手动救回）。真缺陷（suite red / merge-develop
        // 冲突 / anti-drift 违反 / ff 步的其它失败）仍照常计数达上限标 needs-human。
        // ⛔ `evaluated:false` 与「评估了、结论是某个种类」不同形（硬规则 3b）。
        exitedNotLanded = {
          evaluated: false, decisionKind: null, decisionReason: null, failingTestFiles: [],
          deadlock: null, retryExempt: false, exemptionVerdict: null, exemptionReason: null,
        };
      } else {
        // 重试上限豁免（gap-retry-cap-flip-conflates-own-defect-with-unrelated-flaky）：suite red 的失败
        // 测试文件与任务 Touches/diff 无关 ∧ 断言签名跨任务复发（≥2 不同任务）⇒ 不计入该任务自身重试
        // 计数（继续重派，⛔ 不是无条件豁免）。三态判定结果经 writeRound 落 round 记录（AC5 生产载体），
        // json 事件供测试/手动观测。判不出 ⇒ insufficient-data-fallback，照常计数（fail-closed）。
        const exemption = judgeRetryExemption(rootDir, r.taskId, r.outcome);
        retryExemptions.push({
          task: r.taskId, verdict: exemption.verdict, reason: exemption.reason,
          failingTestFiles: exemption.failingTestFiles, recurredTasks: exemption.recurredTasks,
          // 静态相位红 × 已归因 的【生产读数面】（gap-suite-red-attribution-blind-to-static-phase AC5）：
          // 点名的 checker / 文件一并入 round 记录，⛔ 不让「读到什么」只活在本轮内存里。
          staticPhaseRed: exemption.staticPhaseRed,
          staticPhaseCheckers: exemption.staticPhaseCheckers,
          staticPhaseNamedFiles: exemption.staticPhaseNamedFiles,
        });
        if (json) process.stdout.write(`${JSON.stringify({ event: "retry-exemption", task: r.taskId, ...exemption })}\n`);
        // 动作跟着读数分叉（gap-fan-in-suite-red-with-no-attributable-test-still-redispatches-worker）：
        // 同一条 verdict 下，后续动作【不】与「已归因的实现缺陷」共用重派分支。判为「归因不出」且
        // 已用尽至多一次重试（或与上一轮日志内容逐字节相同）⇒ 停，标 needs-human 终态，
        // ⛔ 不再拿一个新 claude 会话去撞同一堵墙（每轮成功率零：日志里没有可修对象）。
        const decision = decideExitedNotLandedAction(rootDir, r.taskId, r.outcome, exemption);
        exitedNotLandedStops.push({ task: r.taskId, kind: decision.kind, verdict: decision.verdict, reason: decision.reason, suiteLogHash: decision.suiteLogHash });
        if (json) process.stdout.write(`${JSON.stringify({ event: "exited-not-landed-action", task: r.taskId, ...decision })}\n`);
        // gap-fanin-suite-gate-no-baseline-equivalent-exception AC4 —— 电路断路器。既有路径对「归因不出」
        // 有「至多一次重试 + 停派」，对 `unrelated-flaky-exempt`（跨任务签名复发）更是**从不**计数 ⇒ 一条
        // 三方循环死锁可以无限重派下去，而每一轮都只是换个任务去撞同一堵墙。这里在【同一份耐久载体】
        // （.quay/baseline-red-rounds.jsonl，fan-in 写）上判定：同一任务连续 `maxRetries` 轮撞**同一签名**
        // ⇒ 主动停派 + 落一段可读的「循环死锁」诊断（点名同签名的其它任务 + 建议落地顺序）。
        // ⛔ 它只回答「该不该再拿一个新会话去撞同一堵墙」：判定住在 worker-fan-in.ts（签名定义处），本处
        // 只消费；`count-and-retry` 的诊断与计数仍由既有 advanceRetryCap 路径负责。
        const deadlock = decision.kind === "count-and-retry"
          ? baselineRedDeadlockReading(rootDir, r.taskId, maxRetries)
          : null;
        let deadlockReading: ExitedNotLandedOutcome["deadlock"] = null;
        if (deadlock != null && deadlock.kind === "stop-terminal") {
          exitedNotLandedStops.push({ task: r.taskId, kind: "stop-terminal", verdict: exemption.verdict, reason: deadlock.diagnostic, suiteLogHash: null });
          if (json) process.stdout.write(`${JSON.stringify({ event: "baseline-red-deadlock", task: r.taskId, ...deadlock })}\n`);
          deadlockReading = { kind: "stop-terminal", consecutive: deadlock.consecutive, diagnostic: deadlock.diagnostic };
        } else if (deadlock != null && deadlock.kind === "re-anchor") {
          // gap-baseline-red-breaker-cannot-distinguish-reanchor：陈旧红集**不是**死锁（判定时刻新鲜重测
          // 已有 red point exit 0）。⛔ 显式分支，不靠「没匹配上 stop-terminal ⇒ 静默落回可重派」：
          // 判词进 `exited_not_landed_stops` + json 事件留痕，`deadlock` 读数是 `continue`（⇒ 走既有
          // count-and-retry 重派路径，⛔ 不 park），诊断原文一并带下去。
          exitedNotLandedStops.push({ task: r.taskId, kind: "re-anchor", verdict: exemption.verdict, reason: deadlock.diagnostic, suiteLogHash: null });
          if (json) process.stdout.write(`${JSON.stringify({ event: "baseline-red-reanchor", task: r.taskId, ...deadlock })}\n`);
          deadlockReading = { kind: "continue", consecutive: deadlock.consecutive, diagnostic: deadlock.diagnostic };
        }
        exitedNotLanded = {
          evaluated: true,
          decisionKind: decision.kind,
          decisionReason: decision.reason,
          failingTestFiles: exemption.failingTestFiles ?? [],
          deadlock: deadlockReading,
          retryExempt: retryExemptionDoesNotCount(exemption.verdict),
          exemptionVerdict: exemption.verdict,
          exemptionReason: exemption.reason ?? null,
        };
      }
    }

    return {
      taskId: r.taskId,
      finalState: r.outcome.final_state,
      exitedNotLanded,
      quickDeath,
      maxRetries,
      quickDeathMs: backoffCfg.quickDeathMs,
    };
  };

  /** worker 终态记账（spawnSelected 与 adoptOrphanWorker 共用，⛔ 不各写一遍）：结果入 results，然后
   *  **只做一件事**——把归一化结局交给 `WorkerPool` 的注册表（AC-915 / GOAL-909）：每个命中单元声明
   *  自己的转移，`applyTransition` 统一落到私有状态。⛔ 本函数体内不再按结局种类分支（新增结局 / 决策
   *  种类 = 从外部注册一个处理单元，不改本文件）。
   *
   *  AC4（gap-reconcile-books-exited-orphan-with-commits-as-failed-instead-of-adopting-its-fan-in）——
   *  死孤儿的重试上限处置【已裁定】，两条路径据此分叉：
   *   · 【有产出】死孤儿 ⇒ resumeExitedOrphanFanIn 真跑了机械 fan-in ⇒ 结果【与正常 worker 同一归宿】：
   *     landed ⇒ completed（不计数，已落地）；fan-in 拒绝 ⇒ exited-not-landed（照常计数，含既有豁免：
   *     ff-not-fast-forward / unrelated-flaky / AC 短路动作分叉）。理由：它现在是一条【被测量的落地尝试】，
   *     是任务质量信号，理应按任务质量规则记账。
   *   · 【无产出】死孤儿 ⇒ 保持今天的行为：finalizeOrphanDispatch 直接 appendOutcomeToFile 写
   *     `failed: orphaned`，⛔ 返回值不入 results / 不进本函数 ⇒ 结构性不烧重试预算。理由：它是
   *     【基建事件】（driver 重启夹住了 worker 的退出、worker 尚无任何产出），不是任务质量信号——把它
   *     计入连续未落地会因基建原因把任务 park。 */
  const onWorkerFinished = (rw: RunningWorker, r: WorkerRunResult): WorkerRunResult => {
    rw.done = true;
    // dispatch wake 的会话侧两事件（gap-event-dispatch-wakeup-fallback）：worker 终态 = 槽释放 ∧ 它的
    // Touches 阻塞释放。⛔ 不直接 spawn：这里只是把「状态变了」写进 carrier 并尝试唤醒当前那一觉，
    // 醒来后仍走同一条权威派发路径。
    if (dispatchWakeMode === "event") {
      ingestWakeEvents(appendDispatchWakeEvents(rootDir, [
        { class: "slot-release", task: rw.task, detail: `worker terminal (exit=${r.exitCode ?? "null"})` },
        { class: "touches-release", task: rw.task, detail: `Touches of ${rw.task} released at worker terminal` },
      ]));
    }
    // ③ live-state：终态计算完成 ⇒ 该条目离开在飞快照（已落地 / 已判非在飞）。放在 done 之后：
    // 即使投影的 heartbeat 恰在此刻跑，`liveStateInputs` 也已把它滤掉（同一份 `done` 标志）。
    liveState.terminal(rw.task);
    results.push(r);
    const event = normalizeWorkerOutcome(r);
    const reports = workerPool.dispatchOutcome(event, { root: rootDir });
    let halted = false;
    for (const report of reports) {
      // needs-human 落地的返回【永不丢弃】（旧 quick-death 调用点丢弃返回值 ⇒ 该转移在
      // needsHumanResults / json 事件里结构上不可见，正是硬规则 9「可见性 ≠ 执行」的实例）。
      for (const nh of report.needsHumanResults) {
        needsHumanResults.push(nh);
        if (json) process.stdout.write(`${JSON.stringify({ event: "needs-human", ...nh })}\n`);
      }
      if (report.transition.halt != null) {
        halted = true;
        // 环境级故障（gap-worker-quick-death-environment-fatal-halts-driver）：停机动作是调用方的
        // 【磁盘】动作（写 `.quay/worker-control.json`），pool 只声明 halt 转移。
        const controlFile = haltForEnvironmentFatal(rootDir, report.transition.halt.reason);
        if (json) {
          process.stdout.write(
            `${JSON.stringify({ event: "environment-fatal-halt", task: r.taskId, signature: event.quickDeath?.signature ?? null, quick_death_ms: r.outcome.wall_clock_ms, control_file: controlFile, reason: report.transition.halt.reason })}\n`,
          );
        }
      }
    }
    if (event.quickDeath?.quickDeath && json && !halted) {
      process.stdout.write(
        `${JSON.stringify({ event: "worker-backoff", task: r.taskId, cause: event.quickDeath.cause, consecutive_quick_deaths: workerPool.consecutiveQuickDeaths(r.taskId), consecutive_transient_deaths: workerPool.consecutiveTransientDeaths(r.taskId), backed_off: event.quickDeath.backedOff, backoff_until: event.quickDeath.backoffUntil, needs_human: event.quickDeath.newlyNeedsHuman, wall_clock_ms: r.outcome.wall_clock_ms })}\n`,
      );
    }
    return r;
  };

  /** spawn 一个选中的 worker，并把 selector 的真实理由带进 outcome（AC2）。 */
  const spawnSelected = async (sel: { task: string; reason: string }): Promise<void> => {
    const runIdForTask = runId ?? `${runPrefix}-${sel.task}`;
    // 异步版（gap-worker-driver-async-selector-readypool AC1）：worker argv 经 workerArgvForTaskAsync 取——
    // 同步 workerArgvForTask 走 continueStateForTask 的 spawnSync git 会冻住协调地板。
    const { argv: workerArgv, source: argvSource } = await workerArgvForTaskWithSourceAsync(sel.task, rootDir, workerCmdOpts);
    const rw = {} as RunningWorker;
    rw.task = sel.task;
    rw.done = false;
    // gap-live-fan-in-window-elapsed-zero：派发时刻（driver 决定 spawn 该 task 的此刻）——round 载体
    // in_flight_task_starts 的真起点，readLive 据此算 fan-in 窗口 elapsed（⛔ 恒 nowMs 的旧行为）。
    rw.startedAtMs = Date.now();
    rw.runId = runIdForTask;
    rw.workerPid = null; // spawn 回调在 runOneWorker 的同步段里填（此处已 push 之前的占位）
    rw.phase = "implementing";
    // 停机脱钩信号（gap-worker-kind-stop-…）：worker 侧与循环侧共享同一份对象——循环置 `detached`，
    // worker 侧在跨进收尾流水线时置 `pipelineStarted`。
    const detachSignal: WorkerDetachSignal = {};
    rw.detach = makeDetachFn(detachSignal);
    rw.promise = runOneWorker({
      taskId: sel.task,
      selectorReason: sel.reason,
      runId: runIdForTask,
      workerArgv,
      rootDir,
      outcomeFile,
      timeoutMs,
      inFlightCount: running.length + 1,
      json,
      pidFile,
      injectSessionId: workerCmdOpts.exact == null,
      argvSource,
      // 判定注入：写载体之前跑（见 QuickDeathJudge），onWorkerFinished 消费结论、⛔ 不再重算。
      judgeQuickDeath: judgeQuickDeathFor(sel.task),
      detachSignal,
      // ① spawn 成功（pid 已知或 null）。runOneWorker 的同步段在返回 Promise 前就会调用它 ⇒ 本行
      // 之后的 `running.push` 之前 rw.workerPid 已定值；真正的写盘放在 push 之后（见下）。
      onSpawned: (pid) => { rw.workerPid = pid; },
      // ② child exit：进入落地流水线的记 fan-in；否则（非零退出 / spawn 失败）记 awaiting-land
      // ——实现已结束、判词尚未算出。⛔ 此处不预测 AC 短路（那是 finishAsync 内的判据），
      // 「进入落地流水线」本身就是 driver 在 exit 这一刻确实知道的相位。
      onWorkerExited: ({ code, spawnError }) => {
        const phase: "fan-in" | "awaiting-land" = code === 0 && spawnError === null ? "fan-in" : "awaiting-land";
        rw.phase = phase;
        liveState.exit(rw.task, phase);
      },
    }).then((r) => onWorkerFinished(rw, r));
    running.push(rw);
    // ① 的落盘点：push 之后写一次（此刻在飞集已包含本条目）⇒ 读者在 spawn 事件后立刻可读到它。
    liveState.spawn({
      taskId: rw.task,
      runId: rw.runId,
      phase: "implementing",
      startedAtMs: rw.startedAtMs,
      workerPid: rw.workerPid,
    });
    if (json) {
      process.stdout.write(
        `${JSON.stringify({ event: "selector-picked", task: sel.task, selector_reason: sel.reason, in_flight_count: running.length, run_id: runIdForTask })}\n`,
      );
    }
  };

  // 无在飞 worker 且瞬时 WAIT 时的轮询（gap-worker-driver-stopreason-latch-permanent-stop）：等
  // intervalMs 后重读闸/池，⛔ 不退出（退出 = 把恢复外包给 supervisor 重启，正是 1h48m 停摆的根）。
  // plain setTimeout——驱动不注册 SIGTERM 处理器（默认终止），supervisor 的 stop 仍能即时杀掉驱动。
  // ⚠️ gap-per-kind-stop-…：**分片**轮询而非一觉睡满——每 WORKER_STOP_POLL_MS 读一次盘上停机记录，
  // 读到即提前结束这一觉 ⇒ 停机被察觉的延迟 ≤ 一个 reconcile 周期，与 intervalMs 长短无关。
  // ⛔ 它只让**睡眠**提前结束，⛔ 不杀在飞（收尾仍由上面 `running.length === 0` 那一支决定）。
  const sleep = async (ms: number): Promise<void> => {
    const deadline = Date.now() + Math.max(0, ms);
    while (!workerStopRequested()) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return;
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(WORKER_STOP_POLL_MS, remaining)));
    }
  };

  // ── dispatch wake（gap-event-dispatch-wakeup-fallback）───────────────────────────────────────────
  // 语义（逐条对应任务 AC）：
  //   · 只有 `dispatchWakeMode === "event"` 才装事件面；`polling` 下 `wakeSleep` 就是上面的 `sleep`
  //     ——生产默认行为与改动前逐字相同（AC5 的「否则默认 polling」）。
  //   · 唤醒只让 `running.length === 0` 的那一觉提前结束，醒来后走**同一条** dispatch-loop
  //     （ready-pool → applyTaskFilters → selector → spawn）。⛔ 不写第二条派发路径、⛔ 不直接 spawn。
  //   · **fallback 就是 intervalMs（缺省 50s）**：`wakeSleep` 的 deadline 恒为 intervalMs，事件只可能让它
  //     提前返回，⛔ 不可能延长（AC3「fallback 不得被移除或延长」在结构上成立）。
  //   · 重启 replay：环启动时把 cursor 之后的事件灌进队列 ⇒ 下一觉立刻 due（丢事件/重启不丢唤醒）。
  //   · 读数（每轮写进 round 记录 `dispatch_wake`）：ingested / duplicates / classes / wake_count /
  //     fallback_count / latencies_ms / observer 三态 / cursor。生产 driver argv 无 --json ⇒ round 记录是
  //     这一机制唯一的可观测载体。
  const wakeQueue = new DispatchWakeQueue({ coalesceMs: opts.dispatchWakeDebounceMs ?? WAKE_EVENT_COALESCE_MS_DEFAULT });
  const wakeReadings = {
    ingested: 0,
    duplicates: 0,
    classes: Object.fromEntries(DISPATCH_WAKE_CLASSES.map((c) => [c, 0])) as Record<DispatchWakeClass, number>,
    wakeCount: 0,
    fallbackCount: 0,
    /** **本轮**事件 → 派发成功的时延（ms）。派发时取走、写进本轮 round 后清空。 */
    latenciesMs: [] as number[],
    replayed: 0,
    lastDrain: null as null | { events: number; tasks: string[]; cursor: number },
    /** 已 wake、但尚未走到派发的事件（多次 wake 合并到同一轮也逐条计时）。 */
    drainedEvents: [] as DispatchWakeEvent[],
    /** 已 drain（= 已在本轮权威路径上被重新求值）的最大 carrier 行号——游标只前进到这里。 */
    consumedLine: 0,
  };
  let wakeResolver: (() => void) | null = null;
  /** 在当前这一觉上登记唤醒；返回 true = 确实打断了在飞等待。 */
  const notifyWake = (): boolean => {
    if (!wakeResolver) return false;
    const r = wakeResolver;
    wakeResolver = null;
    r();
    return true;
  };
  const ingestWakeEvents = (events: readonly DispatchWakeEvent[], nowMs: number = Date.now()): void => {
    const r = wakeQueue.ingest(events, nowMs);
    wakeReadings.duplicates += r.duplicates.length;
    for (const e of r.accepted) {
      wakeReadings.ingested += 1;
      wakeReadings.classes[e.class] += 1;
    }
    if (r.accepted.length > 0) notifyWake();
  };
  let wakeObserver: DispatchWakeObserver | null = null;
  let wakeObserverReading: DispatchWakeObserverReading | null = null;
  if (dispatchWakeMode === "event") {
    // 重启 replay（先于 observer：replay 的是**上次进程**看到的状态变化，既存状态不会被 observer 二次
    // 发射——observer 的 seed 是静默的）。
    const replayed = replayDispatchWakeEvents(rootDir);
    wakeReadings.replayed = replayed.length;
    if (replayed.length > 0) ingestWakeEvents(replayed);
    wakeObserver = new DispatchWakeObserver(rootDir, {
      onEmit: (inputs) => {
        const written = appendDispatchWakeEvents(rootDir, inputs);
        if (json) process.stdout.write(`${JSON.stringify({ event: "dispatch-wake-emit", count: written.length, classes: inputs.map((i) => i.class) })}\n`);
        ingestWakeEvents(written);
      },
    });
    wakeObserverReading = wakeObserver.start();
    if (json) process.stdout.write(`${JSON.stringify({ event: "dispatch-wake-observer", ...wakeObserverReading })}\n`);
  }
  /** event 模式下的「这一觉」：到点（fallback）/ 去抖后的事件 due / 停机，三者取先到者。
   *  返回 `event` 时把 pending 事件 drain 进 `wakeReadings.drainedEvents`（派发成功时才算时延）；
   *  返回 `fallback` = 这一觉睡满了 intervalMs（丢事件 / 无事件的轮询兜底）。 */
  const wakeSleep = async (ms: number): Promise<"event" | "fallback" | "stop"> => {
    if (dispatchWakeMode !== "event") { await sleep(ms); return "fallback"; }
    const deadline = Date.now() + Math.max(0, ms);
    while (!workerStopRequested()) {
      const now = Date.now();
      if (wakeQueue.isDue(now)) {
        const drained = wakeQueue.drain();
        wakeReadings.wakeCount += 1;
        wakeReadings.drainedEvents.push(...drained.events);
        for (const e of drained.events) wakeReadings.consumedLine = Math.max(wakeReadings.consumedLine, e.line);
        wakeReadings.lastDrain = { events: drained.events.length, tasks: drained.tasks, cursor: wakeReadings.consumedLine };
        return "event";
      }
      const remaining = deadline - now;
      if (remaining <= 0) {
        // 走到 deadline 仍无 due 事件 ⇒ 这一次是轮询兜底（AC3：丢事件/无事件都必须靠它派发）。
        wakeReadings.fallbackCount += 1;
        return "fallback";
      }
      const dueAt = wakeQueue.nextDueAt(now);
      const sliceMs = Math.min(WORKER_STOP_POLL_MS, remaining, dueAt !== null ? Math.max(1, dueAt - now) : remaining);
      const woke = await new Promise<boolean>((resolve) => {
        let settled = false;
        const wakeThis = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(true);
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          if (wakeResolver === wakeThis) wakeResolver = null;
          resolve(false);
        }, sliceMs);
        wakeResolver = wakeThis;
      });
      if (!woke) continue; // 分片到点：回到循环顶部重判 due / deadline / 停机
    }
    return "stop";
  };

  // 地板 race：等【任一 worker 退出】或【地板到期】取先到者。⛔ 地板定时器必须在 race 结束时清除
  // （gap-worker-driver-reconcile-interval AC 前置）：worker 先退出时，未触发的 setTimeout 仍挂起会让
  // 驱动进程在循环 break 后多活 reconcileMs 秒（默认 300s）——halt 后 driver 不退出 = 静默停摆的镜像。
  const raceWithFloor = (runningWorkers: RunningWorker[], floorMs: number, extra: Promise<unknown>[] = []): Promise<unknown> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const floor = new Promise<void>((resolve) => { timer = setTimeout(resolve, floorMs); });
    return Promise.race([...runningWorkers.map((r) => r.promise), ...extra, floor]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  };

  /** 停机唤醒（gap-worker-kind-stop-…）：`workerStopRequested()` 为真即立刻 resolve。与 `sleep` 同源
   *  （分片轮询，`WORKER_STOP_POLL_MS`），但**不阻塞**——它只与「等 worker 退出 / 地板到期」一起 race，
   *  让停机请求能打断在飞等待。⛔ 缺它的话，停机请求要等满地板（`reconcileMs` 缺省 300s，≫ 60000ms
   *  停机窗）才被看见——那正是本任务修的那个 `stop-failed` 的另一个成因面。
   *  ⚠️ 调用方**必须** `dispose()`（clearInterval）：挂着的 interval 会让驱动进程在循环 break 后仍不退出，
   *  与 `raceWithFloor` 的定时器同一条纪律。 */
  const stopWake = (): { promise: Promise<void>; dispose: () => void } => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let resolveOnce: (() => void) | null = null;
    const promise = new Promise<void>((resolve) => { resolveOnce = resolve; });
    timer = setInterval(() => {
      if (!workerStopRequested()) return;
      if (timer) { clearInterval(timer); timer = null; }
      resolveOnce?.();
    }, WORKER_STOP_POLL_MS);
    return { promise, dispose: () => { if (timer) { clearInterval(timer); timer = null; } } };
  };

  // gap-worker-driver-restart-orphan-no-outcome-no-timeout：reconcile 步处理 dispatch 持久记录里、但不在
  // 内存 running 的条目（旧 driver 死时遗留的在飞 dispatch）。逐条按 pid 存活性 + cmdline 复核分流：
  //   - pid 存活且仍是本任务的 worker ⇒ adopt 纳入 running（轮询 + 沿用原始 timeoutDeadlineMs，⛔ 不
  //     重置——防「每次重启续命」无限占位）；adopt 后从 coldInflight 剔除（⛔ 双计在飞）。
  //   - pid 已死 / 被复用 ⇒ finalizeOrphanDispatch 立刻补终态 + 清 orphan worktree + 清记录。
  //   - 记录缺失（driver 从未见过，如手工起的 worker）⇒ 不越权接管，维持现状（只靠 coldInflight 排除）。
  // ⚠️ 本 workspace 的 worker 名从 root 的 .quay/profiles.yml 解析（⛔ 不用写死的 `quay-task-worker`）：
  // 第三方项目改名后，写死名会让这两条分支都判错——finalize 假记录 + coldInflight 漏排除 ⇒ 同任务双派。
  const reconcileOrphanDispatches = (): void => {
    const store = readDispatchStore(dispatchStoreFile(rootDir));
    const workerName = resolveWorkerProcessName(rootDir);
    for (const { taskId, record } of orphanDispatchCandidates(store, running.map((r) => r.task))) {
      const cls = classifyOrphanDispatch(record, "/proc", workerName);
      if (cls === "finalize") {
        // 死孤儿的归宿由 classifyExitedOrphan 的三态决定（⛔ 旧的布尔判据已删——它把「已落地」折叠成
        // 「没有产出」，2026-12-13T13:54Z 因此把一个已 ff 进 develop 的孤儿记成 failed:orphaned 并删掉
        // 它的 worktree+分支）。顺序：already-landed（无事可做，只补一条诚实终态）> resume-fan-in
        // （有产出未落地 ⇒ 跑与正常退出 worker 相同的机械 fan-in，结果经 onWorkerFinished 记账）>
        // finalize（原行为逐字不变）。
        const orphanClass = classifyExitedOrphan({ root: rootDir, taskId, record });
        if (orphanClass === "already-landed") {
          const mergeTarget = resolveTaskMergeTarget(taskId, rootDir);
          const res = finalizeAlreadyLandedOrphan({ root: rootDir, outcomeFile, record, mergeTarget, workerName });
          if (res.refusedLiveWorker) {
            // 存活闸兜底（同 finalize 分支）：分类器已挡，这里防「导出面被直接调用」的路径。
            if (json) process.stdout.write(`${JSON.stringify({ event: "orphan-finalize-refused-live", task: taskId, worker_pid: record.workerPid })}\n`);
            continue;
          }
          coldInflight.delete(taskId);
          if (json) process.stdout.write(`${JSON.stringify({ event: "orphan-already-landed", task: taskId, ...res.outcome })}\n`);
          continue;
        }
        if (orphanClass === "resume-fan-in") {
          const rw = {} as RunningWorker;
          rw.task = taskId;
          rw.done = false;
          rw.startedAtMs = record.startedAtMs; // 原始派发时刻（⛔ 不是接管时刻——fan-in 窗口 elapsed 真起点）
          rw.runId = record.runId;
          rw.workerPid = record.workerPid;
          rw.phase = "fan-in"; // worker 已退出、本循环正在接管它的机械 fan-in（driver 确实知道的相位）
          // ⛔ 不可脱钩，恒 `false`：这条分支一进来就【同步开跑】了退出后流水线（机械 fan-in），
          // 它的产出只能由本循环收尾（中途退环 ⇒ 下一个循环把同一 dispatch 当孤儿再跑一次 fan-in）。
          rw.detach = () => false;
          rw.promise = resumeExitedOrphanFanIn({
            rootDir, outcomeFile, record, inFlightCount: running.length + 1,
          }).then((r) => onWorkerFinished(rw, r));
          running.push(rw);
          coldInflight.delete(taskId);
          if (json) process.stdout.write(`${JSON.stringify({ event: "orphan-resumed-after-exit", task: taskId, worker_pid: record.workerPid, run_id: record.runId })}\n`);
          continue;
        }
        const res = finalizeOrphanDispatch({ root: rootDir, outcomeFile, record, workerName });
        if (res.refusedLiveWorker) {
          // 存活闸兜底（⛔ workerName 解析失败时这里仍拦住——闸用名字无关的 /proc 存在性）：pid 仍存活
          // ⇒ 不判死、不写终态、不清 worktree/记录；下一轮照常重试（进程真退出后即自愈）。
          if (json) process.stdout.write(`${JSON.stringify({ event: "orphan-finalize-refused-live", task: taskId, worker_pid: record.workerPid })}\n`);
          continue;
        }
        coldInflight.delete(taskId);
        if (json) process.stdout.write(`${JSON.stringify({ event: "orphan-finalized", task: taskId, ...res.outcome })}\n`);
      } else {
        const rw = {} as RunningWorker;
        rw.task = taskId;
        rw.done = false;
        rw.startedAtMs = record.startedAtMs; // 原始派发时刻（⛔ 不是 adopt 时刻——fan-in 窗口 elapsed 真起点）
        rw.runId = record.runId;
        rw.workerPid = record.workerPid;
        rw.phase = "implementing"; // 进程仍存活（classifyOrphanDispatch 的 adopt 分支）⇒ 在实现中
        // 停机脱钩（同 spawnSelected）：被接管的 worker 只要还没进退出流水线，就可以再一次被下一个
        // 循环接管（链式停机/重启不会把它的归宿弄丢）。
        const detachSignal: WorkerDetachSignal = {};
        rw.detach = makeDetachFn(detachSignal);
        rw.promise = adoptOrphanWorker({
          taskId, rootDir, outcomeFile, record, inFlightCount: running.length + 1, detachSignal,
        }).then((r) => onWorkerFinished(rw, r));
        running.push(rw);
        coldInflight.delete(taskId);
        if (json) process.stdout.write(`${JSON.stringify({ event: "orphan-adopted", task: taskId, worker_pid: record.workerPid, run_id: record.runId })}\n`);
      }
    }
  };

  let round = 0;
  while (true) {
    round += 1;
    const passStartMs = Date.now();

    // 驻留环错误边界（gap-worker-driver-resident-loop-intermittent-hang）：循环体任何一步抛错（瞬时 fs/
    // git/spawn 异常，负载下偶发）此前会变成未处理 rejection ⇒ 驱动静默死掉——.quay/ 只剩 liveness log、
    // round/outcome 停写，与「一切正常」同形（硬规则 3b/4b）。现每步记 step + try/catch：抛错 ⇒ 写一条
    // action=error 的 round 记录（error_step + stop_reason 指到具体步骤，AC1 定位）+ resident-error 事件，
    // 然后 sleep intervalMs 继续下一轮（瞬时错误自愈，⛔ 不再静默停摆——AC3 生产 round 无停写窗口）。
    // 变量先于 try 声明 ⇒ catch 内可见，error round 可带上已读到的 liveness/pool 读数。
    let liveness: LivenessResult | null = null;
    let reconciled: string[] = [];
    let supersededReclaimResult: ReclaimSupersededResult | null = null;
    pushLagReading = null; // 每轮复位（见上面的声明注释）
    releaseBranchJanitorResult = null; // 每轮复位（同上：⛔ 上一轮的读数不漏进本轮）
    goalBranchTargets = null; // 每轮复位（同上：⛔ 上一轮的 goal 读数不漏进本轮）
    goalBranchOverlaps = null;
    filterTrace = null; // 每轮复位（同上：⛔ 上一轮的归因条目不漏进本轮——「没跑该步 ⇒ null」据此成立）
    autoTightenReading = null; // 每轮复位（同上：⛔ 上一轮的收紧读数不漏进本轮——「没跑该步 ⇒ null」据此成立）
    inFlightDispositions = null; // 每轮复位（同上：⛔ 上一轮的归宿不漏进本轮——「没跑该步 ⇒ null」据此成立）
    let poolSeen: number | null = null;
    let waitReason: string | null = null;
    let spawnedThisRound = 0; // gap-worker-round-action-field-conflates-dispatch-and-wait：本轮实际 spawn 计数
    let step = "start";
    try {
      // 冷启动在飞【现观测】（每趟 pass，SPEC §5.2 actual=observe()）：worker 退出 / worktree 消失任一
      // 发生 ⇒ task 即离开排除集、下一轮重新可派（⛔ 循环外一次性 const 快照 = 假在飞不可派，已修）。
      // 每轮重扫 task worktree + /proc 存活 worker 交叉核对；该结果同时写进本轮 round 记录（生产载体）。
      // 异步版（gap-worker-driver-async-selector-readypool）：git worktree list 不再 spawnSync 阻塞地板。
      step = "cold-start-inflight";
      // workerName 解析自 .quay/profiles.yml（每趟一次，⛔ 不用写死的 `quay-task-worker`——第三方项目
      // 改名后写死名会让本排除集恒为空 ⇒ 同任务双派，与 reconcile 的假 finalize 同源）。
      coldInflight = await enumerateColdStartInflightAsync(rootDir);
      if (json && coldInflight.size > 0) {
        process.stdout.write(
          `${JSON.stringify({ event: "cold-start-inflight", tasks: [...coldInflight].sort() })}\n`,
        );
      }

      // liveness 检查（gap-resident-driver-stable-carrier-liveness Finding 的接线）：每轮顺手调一次
      // launch 脚本的 liveness 子命令。supervisor 死后 driver 成孤儿仍在跑 ⇒ 下一轮即检出 supervisor_dead
      // 并让子命令写 DEATH 告警（⛔ 载体停更 ≠ 一切正常）。checked=false（脚本缺失/失败）≠ 健康（硬规则 3b）。
      step = "liveness";
      liveness = await runLivenessCheckAsync(rootDir, "worker", livenessCmd);

      // 1. reap 已完成的 worker（减在飞集）。
      step = "reap";
      for (let i = running.length - 1; i >= 0; i--) {
        if (running[i].done) running.splice(i, 1);
      }

      // 1b. 对账（gap-retrystate-needshuman-no-reconcile-with-disk-ready）：内存 needsHuman 集合随磁盘
      //   status 翻转对账——人把已标 needs-human 的任务翻回 ready/todo 后，磁盘 status 离开 needs-human
      //   ⇒ 本轮从内存集合清除、下一轮重新可派（⛔ 不重启——重启 = 把恢复外包给 supervisor 才得以恢复，
      //   正是本缺陷的根）。读不懂（status null）⇒ 保留（fail-closed，缺值 = 未查）。每轮（含池空/判停轮）
      //   都对账一次 ⇒ 人翻回后不依赖任何边沿事件即被下一轮拾起。清除结果进本轮 round 记录。
      step = "reconcile";
      reconciled = workerPool.reconcileNeedsHumanWithDisk(rootDir);
      // 孤儿 dispatch adopt/finalize（gap-worker-driver-restart-orphan-no-outcome-no-timeout）：driver 重启
      // 遗留的在飞 worker 有据可查、有归宿可判，⛔ 不再「排除集之外一片黑箱、只能等它自己消失」。
      reconcileOrphanDispatches();
      // superseded worktree 回收（gap-superseded-task-residual-worktree-never-reclaimed）：任务生命周期
      // 终止（supersede）后的残留 worktree 单调累积、无路径释放——每轮枚举 task worktree、仅 superseded
      // 且双闸通过者回收（先 reaper 再 `git worktree remove`，分支保留）。结果进本轮 round 记录（AC7）。
      step = "reclaim-superseded";
      supersededReclaimResult = await reclaimSupersededWorktrees(rootDir, {});
      if (json && supersededReclaimResult.candidateCount > 0) {
        process.stdout.write(
          `${JSON.stringify({ event: "superseded-reclaim", candidate_count: supersededReclaimResult.candidateCount, reclaimed: supersededReclaimResult.reclaimed, skipped: supersededReclaimResult.skipped })}\n`,
        );
      }

      // 1b'. release 分支 janitor（gap-ac271-finish-step-needs-self-acting-carrier）——与上一步同族的
      //   机械家务：AC-271 的唯一可达合规形态是【删除】，而删除此前只靠人记得（实测 3 次残留/零痕迹消失）。
      //   每轮走 AC-271 同一份枚举，把「切版忘了删」在一个 tick 内收尾，⛔ 不需要任何人记得。
      //   ⛔ 本步**只**挂在这里：不进 goal gate / goal-driver 的判定路径——判定者不得成为被判定状态的
      //   修复者，否则判据变自证（硬规则 4）。无许可的红分支【留在原地】（那是判据必须继续抓到的
      //   「会丢工作」形态，⛔ janitor 不得代判为绿）。
      //   ⛔ 本步失败绝不能让整轮抛错（git 读失败 = 下一轮重试，不是错误轮）；异常就地吞成
      //   instrument-failure 读数，仍进 round 记录（可区分于「没跑」）。
      step = "release-branch-janitor";
      try {
        releaseBranchJanitorResult = runReleaseBranchJanitor(rootDir, {});
      } catch (e: any) {
        releaseBranchJanitorResult = {
          evaluated: false,
          verdict: "instrument-failure",
          exit: 2,
          cause: `CAUSE=release-branch-janitor-threw — the janitor step threw: ${e?.message ?? String(e)}`,
          branchCount: 0,
          decisions: [],
          redBranches: [],
          carrierCalls: [],
        };
      }
      if (json && (releaseBranchJanitorResult.redBranches.length > 0 || !releaseBranchJanitorResult.evaluated)) {
        process.stdout.write(
          `${JSON.stringify({ event: "release-branch-janitor", verdict: releaseBranchJanitorResult.verdict, branch_count: releaseBranchJanitorResult.branchCount, red_branches: releaseBranchJanitorResult.redBranches, cause: releaseBranchJanitorResult.cause })}\n`,
        );
      }

      // 1c. push 滞后检查（gap-fan-in-push-silently-fails-no-detection AC7 的挂点）。
      //   **这一条修的是事故本身**：`runMechanicalFanIn` 全段零 push（只有 ff-merge 的本地
      //   `git push . task/X:develop`），于是「任务 done」与「代码到达 origin/develop」脱钩——实测
      //   两次（2026-09-16 / 09-17），两次都靠人/别的 Monitor 偶然发现。
      //   ⛔ 不新造循环/驱动 kind：唯一真会做 fan-in 的常驻进程就是本循环，所以挂在这里（与上一步
      //   reclaim-superseded 同族：都是「每轮顺手做的机械家务」）。
      //   读数是【每轮必记】的（pushLagReading 进 round，见 AC7——生产 driver argv 无 --json，
      //   round 记录是它唯一的可观测载体）；检测器自己只在【有信号】时写 .quay/fan-in-push-lag.jsonl。
      //   ⛔ 本步失败绝不能让整轮抛错（net 抖动/凭据问题 ⇒ 下一轮重试，不是错误轮）。
      step = "push-lag";
      pushLagReading = runPushLagPass(rootDir, pushBranch, pushRemote, reconcileMs);
      if (json && pushLagReading && pushLagReading.verdict !== "in-sync") {
        process.stdout.write(`${JSON.stringify({ event: "push-lag", ...pushLagReading })}\n`);
      }

      // 1d. goal→develop 最终 fan-in（SPEC-goal-branch-2026-10-03 §4.7，裁定⑭⑳）：人在终端跑
      //   `quay goal merge` 只【记录请求】；真正把 goal/<id> --no-ff 并入 develop、验证、ff、删分支的是
      //   本驱动（task 落地机制的所有者，DIR-131）。每轮从 ledger 重派生「待执行」（⛔ 不存状态）：
      //   有请求 ∧ 分支存在 ∧ 非 develop 祖先 ∧ tip 前进过（tip 不变不重跑，裁定⑳）。执行本身持
      //   goal 锁 + develop 锁（固定顺序）并跑全量 suite——代价高，但只在有请求时发生。
      //   ⛔ 本步失败绝不能让整轮抛错（下一轮重派生重试，不是错误轮）；读数进 round（唯一观测载体）。
      step = "goal-merge";
      try {
        const pending = pendingGoalMerges(rootDir);
        for (const p of pending) {
          // runId / scriptsDir 缺省由执行侧解析（⛔ 不把驻留环的变量名假设带进去）。
          const r = await runGoalMergeFanIn({ root: rootDir, goalId: p.goalId, request: p.request });
          if (json) process.stdout.write(`${JSON.stringify({ event: "goal-merge", goalId: p.goalId, outcome: r.outcome, step: r.step, reason: r.reason, landedSha: r.landedSha })}\n`);
        }
      } catch (e: any) {
        // 执行侧已自行 try/catch 并落事件；此处只兜「派生/装配」的意外抛错（⛔ 不成错误轮，下一轮重试）。
        if (json) process.stdout.write(`${JSON.stringify({ event: "goal-merge-instrument-failure", cause: `CAUSE=goal-merge-step-threw — ${e?.message ?? String(e)}` })}\n`);
      }

      // 1e. goal 并入红的 gap 立案（SPEC §4.7 裁定⑫）：对「最近一次执行红 ∧ 分支仍在 ∧ 非 develop
      //   祖先」的 goal 立【一条】去重 gap 任务（kind: goal-branch-unmerged + GOAL id，goal_ac 指向
      //   该 goal 的某个 AC）。tip 冻结不重跑的正是这条形态——上一轮红的 goal 在本轮立案，下一轮
      //   去重命中不重立。⛔ 本步失败绝不能让整轮抛错（下一轮重读 ledger 重试）。
      step = "goal-merge-gap-filing";
      try {
        const filings = await fileGoalBranchUnmergedGaps(rootDir);
        if (json && filings.length > 0) {
          for (const f of filings) {
            process.stdout.write(`${JSON.stringify({ event: "goal-merge-gap-filing", ...f })}\n`);
          }
        }
      } catch (e: any) {
        if (json) process.stdout.write(`${JSON.stringify({ event: "goal-merge-gap-filing-instrument-failure", cause: `CAUSE=goal-merge-gap-filing-threw — ${e?.message ?? String(e)}` })}\n`);
      }

      // 2. 池非空且未达 cap 且未判停 ⇒ 走选择环起下一个。
      //    ⛔ stopReason 是【终态 latch】（仅 mcp-halt）；瞬时闸拒绝只记本轮 waitReason，下一轮重读
      //    stopCondition（gap-worker-driver-stopreason-latch-permanent-stop：stopReason 一旦赋值永不复位 ⇒
      //    瞬时拒被永久 latch ⇒ 1h48m 零派发）。
      step = "dispatch-loop";
      while (running.length < cap && !stopReason && !workerStopRequested()) {
        const sc = stopCondition();
        if (sc.stop) {
          if (sc.terminal) stopReason = sc.reason;
          else waitReason = sc.reason;
          break;
        }
        step = "ready-pool";
        // GOAL-036：本轮 {inFlight, retryExhausted} 只算【一次】，两个消费者（下面的 ready-pool 与
        // apply-filters 步）读同一份轮起点快照——⛔ 不再各自独立重算（两处重算之间夹着 await 的
        // readyPoolCheck 子进程调用，期间 running/coldInflight 变动会让两次读数不一致）。
        const exclusion = workerPool.dispatchExclusion(running, coldInflight);
        const pool = await readyPoolCheck(rootDir, readyPoolArgv, exclusion.inFlight, cap);
        poolSeen = pool.pool;
        const shuffled = shuffle(pool.ready);
        // AC152：派发前过滤消费 driver-filters.ts 的【可组合谓词列表】（notInFlight / depsSatisfied /
        // touchesDisjoint / retryCapNotExhausted / notNeedsHuman，⛔ 不各写一遍）。冷启动在飞 task 一并参与
        // （它们的 Touches 是真实冲突面）。原「active 过滤 + filterTouchesDisjoint + depsReadyForDispatch」
        // 三个散点已收进 applyTaskFilters 一次判完。
        // 重试上限（gap-worker-driver-retry-cap-not-wired）：retryExhausted = 本循环已标 needs-human 的
        // 任务集合（exited-not-landed 达上限派生）——retryCapNotExhausted 谓词据此滤掉不再重派。
        // gap-retrystate-needshuman-no-reconcile-with-disk-ready（AC2）：分两步过滤，把「候选被谓词滤空」
        // 与「真快速死亡退避」区分成两个独立 stop_reason 字面量——⛔ 共用 backoff 字面量会把「3 任务全进
        // needsHuman 集、无一次 <60s 快速死亡」误报成退避（硬规则 3b 同形：成因错归则下游改错）。
        step = "apply-filters";
        // GOAL-037（AC-362）：归因走【新增的第 4 个可选参数】，⛔ 判定输入（候选列表 / ctx / names）
        // 逐字不变——本步的返回集合与顺序因此逐个不变（AC9 特征化）。
        const filterSink: FilterTraceEntry[] = [];
        // GOAL-037（AC-366）：live 判据的**名额**与**不连锁**两条读数源 = AC-363 的放宽账本。
        // 「每轮一次」读它（⛔ 不逐候选重读盘），经 ctx 带入谓词——⛔ 谓词自己不 I/O，且 driver-filters
        // 也**不能** import 账本模块（值环，见 recordRelaxedDispatch 的注释）。
        // `present:false`（账本不存在）⇒ `records:[]` ⇒ 空集：对计数与「没有任务是被放宽派发的」同值。
        const relaxLedger = readRelaxedDispatchLedger(rootDir);
        // GOAL-037（AC-367）：自动收紧闸 —— 控制态 `relax_halted` **每轮一次**读出后经 ctx 带入谓词
        // （⛔ 不逐候选重读盘）。载体读失败/解析失败时 `readControlState` 给 `relax_halted:true`
        // ⇒ live 下阻塞（宁可不放宽）。
        const relaxHalted = readControlState(rootDir).state.relax_halted;
        const afterTaskFilters = applyTaskFilters(
          shuffled,
          makeFilterContext(rootDir, {
            inFlight: exclusion.inFlight,
            retryExhausted: exclusion.retryExhausted,
            relaxedTaskIds: relaxLedger.records.map((r) => r.task),
            relaxedLedgerMalformed: relaxLedger.malformed.length,
            relaxHalted,
            // gap-ff-retry-touches-state-relaxation：touches 谓词的 ff-retry 资格要核**该任务的实际
            // merge target**（goal 分支任务的落点不是 develop）。解析经 `resolveTaskMergeTarget` ——
            // goal 分支 mergeTarget 的单一解析函数（⛔ driver-filters 不去重写那条 goal 解析链）。
            // `null`（读不出）由谓词 fail-closed 处理：资格不成立 ⇒ 保持阻塞。
            mergeTargetFor: (id) => resolveTaskMergeTarget(id, rootDir),
          }),
          undefined,
          (e) => filterSink.push(e),
        );
        // 跑过该步 ⇒ 至少是 []（⛔ 不是 null——「跑过且无候选被滤」与「没跑该步」必须可分，硬规则 3b）。
        // 同一轮多次进选择环 ⇒ 追加；轮首已复位置 null ⇒ ⛔ 不跨轮累积。
        if (filterTrace === null) filterTrace = filterSink;
        else filterTrace.push(...filterSink);
        const candidates = afterTaskFilters
          // 快速死亡退避（gap-worker-driver-selector-api-error-no-backoff，AC2）：退避中的 task（backoffUntil
          // 未到）本轮不派——⛔ 只滤掉退避的 task，不滤掉别的候选（退避按 task 记，不全局）。now 每候选
          // 取一次现时刻（⛔ 循环外一次 now 快照会把「退避刚到期」的 task 误滤一整轮）。
          .filter((id) => !workerPool.isBackedOff(id, Date.now()));
        if (candidates.length === 0) {
          // 真池空（ready 减在飞后无候选）⇒ 瞬时 WAIT：记 pool-empty，下一轮重读（⛔ 不再 latch）。
          //   池非空但全与在飞 Touches/deps 重叠 ⇒ 同为瞬时 WAIT：不设 stopReason（在飞 worker 结束释放
          //   Touches 或依赖由别的任务落地后重进选择环重新 filter）。两者都不退出——等 intervalMs 重读。
          if (shuffled.length === 0) waitReason = "pool-empty (no dispatchable candidate in the ready pool)";
          else if (afterTaskFilters.length === 0) waitReason = "filtered-empty (all dispatchable candidates filtered by predicates)";
          else waitReason = "backoff (all dispatchable candidates are in quick-death backoff)";
          break;
        }
        step = "selector";
        const selectorFailure: SelectorFailClosedDetail = { detail: null, cause: null };
        const sel = await runSelectorWorker(candidates, selectorArgv, rootDir, selectorFailure);
        if (!sel) {
          // 候选非空但 selector 交不出选择 ⇒ **不派发**，且两种成因必须**不同形**落进轮记录（硬规则 3b）：
          //   ① no-valid-pick：exit 0，模型跑完了，但没有任何一行按 `<task-id> <reason>` 契约命中候选；
          //   ② infra-failure：子进程没起/异常结束（spawn/超时 ⇒ exit null；launcher-not-found / 认证失败 /
          //      限流 ⇒ 非零 exit）。
          //   ⛔ 两者都不得退化成「派 candidates[0]」——候选集是**打散后**的，它在语义上与模型的选择无关，
          //   派它等于把一个**任意**任务记上一整轮真实 worker 开销（cpd-3599515-…-fn2xur c3：Quay 自己的
          //   `.quay/worker-outcome.jsonl` 实测 exit-0 兜底 48 条 / 44 个不同任务、中位 25.3 分钟；
          //   cpd-771863-…-rk5czv c1 null exit / cpd-2651095-…-31wtmx c1 exit 127 是更早的历史兜底）。
          //   与「pool-empty」不同形（硬规则 3b）：selector 判不出选择绝不当空池报告；退出码 / stdout 首行 /
          //   stderr 原文由 failure 出参落进轮记录（⛔ 不让「不派发」退化成零诊断）。
          const detailPart = selectorFailure.detail ? `: ${selectorFailure.detail}` : "";
          if (selectorFailure.cause === "no-valid-pick") {
            waitReason = `selector-no-valid-pick (selector worker exited 0 but emitted no line beginning with a candidate id${detailPart}) — no dispatch this round`;
          } else if (selectorFailure.cause === "infra-failure") {
            waitReason = `selector-infra-failure (selector worker spawn/timeout/non-zero exit${detailPart}) — no dispatch this round`;
          } else {
            // 不可达（runSelectorWorker 对非空候选只在上两态返回 null）；仍显式分形，⛔ 不冒充 infra。
            waitReason = `selector-fail-closed (selector worker produced no pick; cause not recorded) — no dispatch this round`;
          }
          break;
        }
        step = "spawn-worker";
        // GOAL-037（AC-366）：该候选本轮**是否被放宽放行**（live 的等待路径）⇒ 按 AC-363 的五键落一行
        // 账本。读数取自**【本轮】的 trace 条目**（判据自己产出的那一条），⛔ 不在这里重算重叠/等待。
        // off / shadow / `shared_files` 短路下该条目不存在（`relaxed` 恒 false）⇒ **零写入**
        // （AC-365 的「影子期不写账本」继续成立）。
        const relaxEntry = relaxedDispatchEntry(filterSink, sel.task);
        if (relaxEntry !== null) {
          const appended = recordRelaxedDispatch(rootDir, relaxEntry, { nowMs: Date.now() });
          // 拒写（AC-363 的 fail-closed）⛔ 不让一次已经判定放行的派发失败，但**绝不静默** —— 否则
          // 「账本写不进去」与「本来就没放宽」同形（硬规则 3b）。
          if (!appended.ok) {
            process.stderr.write(`worker-driver: relaxed-dispatch ledger refused the write — ${appended.reason} (task=${sel.task})\n`);
          }
        }
        await spawnSelected(sel);
        // dispatch wake 读数（AC2：事件 → 派发成功的时延）。只有**真派发**的轮才有意义（wake 后池被
        // 过滤空 ⇒ 没有 dispatch，不记时延）。逐事件记 event.ts → 本次 spawn 的墙钟差。
        if (dispatchWakeMode === "event" && wakeReadings.drainedEvents.length > 0) {
          const now = Date.now();
          for (const e of wakeReadings.drainedEvents) {
            const t = Date.parse(e.ts);
            if (Number.isFinite(t)) wakeReadings.latenciesMs.push(Math.max(0, now - t));
          }
          wakeReadings.drainedEvents = [];
        }
        spawnedThisRound += 1; // spawnSelected 成功返回即本轮实际 spawn 了一个 worker（⛔ 抛错则走 error 轮）
      }

      // 2'. kind 停机（`stop --kind worker` / `restart --kind worker`）⇒ 在飞 worker **脱钩**留在原地
      //     （见 `WorkerDetachSignal`），本循环立刻退环、把控制权交回 anchor。
      //     WHY：anchor 的停机等待窗只有 60000ms，而 `running.length === 0` 那一支要等**每个**在飞
      //     worker 会话跑完（分钟~小时级）⇒ 有在飞就**必然** `stop-failed`/`restart-aborted`（实测
      //     2026-10-14 08:06Z：2 个在飞，60289ms 后 stop-failed）。脱钩不丢工作：worker 是独立 OS 进程、
      //     派发记录已落盘，下一个循环的 reconcile 会 adopt 它并在它退出后跑机械 fan-in。
      //     ⛔ 例外是本轮不能退的那一支：收尾流水线（机械 fan-in）**已经在跑**的条目（`detach()`
      //     返回 false）——它的产出只能由跑它的循环收尾，退环会让下一个循环把同一 dispatch 当孤儿
      //     再跑一次 fan-in。那种轮次只等这些条目收尾（下面 wait-in-flight 的停机分支）。
      step = "kind-stop";
      const stopRequestedNow = workerStopRequested();
      const detachedTasks: string[] = [];
      const undetachableRws: RunningWorker[] = [];
      if (stopRequestedNow) {
        for (const rw of running) {
          if (rw.detach()) detachedTasks.push(rw.task);
          else undetachableRws.push(rw);
        }
      }

      // AC138-3 无条件心跳：每轮循环写一条（⛔ 池空/判停轮也写——outcome 在这些轮不写）。
      //   action 四态（gap-worker-round-action-field-conflates-dispatch-and-wait）：终态 halt 写 stop
      //   （terminal=true）；瞬时等待写 wait（terminal=false）；本轮实际 spawn 写 dispatch；其余（cap
      //   已满空转 / kind 停机无在飞）写 idle。⛔ 不再把 stop 与 wait 压成一个 stop、也不把 cap 满当 dispatch。
      // GOAL-037（AC-367）：轮末的**自动收紧**一步——判「放宽比不放宽多花太多」并把收紧落进既有
      //   控制态载体。放在 writeRound **之前**：本步的读数要进本轮记录（它是本轮发生的第 N 件事，
      //   ⛔ 不推到下一轮——下一轮可能因停机而永不发生，那会让「已收紧但无人知道」成立）。
      //   `runAutoTightenPass` 自己判「跑不跑」（放宽未启用 ⇒ 返回 null = 本轮没跑该步）。
      step = "auto-tighten";
      autoTightenReading = runAutoTightenPass(rootDir, Date.now());
      // 簿记合批复位的 flush 点（gap-develop-bookkeeping-churn-inflates-fan-in-base-advances）：
      // 派生注记（`## Blocker` / 清除）已写盘、提交还留在队列里 ⇒ 这里合成【一条】commit 并推 develop。
      // **触发面是事件，不是时间阈值**（硬规则 4 推论二 ⛔ 不自造常数）：
      //   ① 本轮无在飞（纯空闲轮 —— 没有 fan-in 将至，也没有在飞 worker 会马上结束）；
      //   ② 每次机械 fan-in 之前（ff-merge 的干净树前置，见 spawn 点）；
      //   ③ 抛错轮 / 驱动退出（见 catch 与环尾）。
      // 有在飞时不 flush 是本机制的全部收益来源：注解事件与「轮」同粒度（都在 worker 退出处），
      // 逐轮 flush 只能合并同一批退出；把 flush 推到【下一次 fan-in 开始】才是「一个 suite 周期内
      // 只推一次 base」——而在飞 worker 的存在保证下一次 fan-in 很快到来（它自己的结束流水线）。
      // ⛔ 状态跳变（needs-human / done / 晋升）不经过本队列，仍写盘即提交：权威语义不变。
      step = "flush-bookkeeping";
      if (running.length === 0) {
        const flushed = flushBookkeepingCommits(rootDir);
        if (!flushed.committed && flushed.files.length > 0) {
          process.stderr.write(`worker-driver: bookkeeping batch commit failed for [${flushed.files.join(", ")}] — ${pendingBookkeepingFiles(rootDir).length} path(s) still queued\n`);
        }
      }
      step = "write-round";
      writeRound(round, running.length, poolSeen, stopReason ?? waitReason, stopReason !== null, spawnedThisRound, liveness, reconciled, supersededReclaimResult, { detached: detachedTasks, undetachable: undetachableRws.map((rw) => rw.task) });

      // 3. kind 停机请求已到 ∧ 没有「收尾流水线已在跑」的在飞 ⇒ 立刻退环，⛔ 不等在飞跑完。
      //    （生产 driver argv 无 --json ⇒ 退环这件事的可观测载体是 round 记录的 detached_workers
      //     与 anchor.log 的 `loop returned`，不是下面这条 json 事件。）
      if (stopRequestedNow && undetachableRws.length === 0) {
        if (json) {
          process.stdout.write(
            `${JSON.stringify({ event: "worker-loop-detached", round, tasks: detachedTasks })}\n`,
          );
        }
        break;
      }

      // 3'. 无在飞 ⇒ 终态 halt（stopReason latch）才退出；瞬时 WAIT（池可能再补 / 闸可能已放行）⇒
      //    等 intervalMs 重读，⛔ 不退出（gap-worker-driver-stopreason-latch-permanent-stop AC3）。
      //    ⚠️ kind 停机在上一支已处理，此处**只**剩 stopReason（halt）——⛔ 不再重复判 workerStopRequested()
      //    （重复判会让「已停机 ∧ 无在飞」这条轮次多写一条无意义的 stop round）。
      if (running.length === 0) {
        if (stopReason) break;
        // dispatch wake（gap-event-dispatch-wakeup-fallback）：polling 模式 = 原样 sleep；event 模式 =
        // 事件去抖唤醒，deadline 仍是 intervalMs（fallback 不延长）。醒后 continue 回同一条权威派发路径。
        step = "sleep";
        await wakeSleep(intervalMs);
        continue;
      }

      // 4. 等在飞 worker 结束（至少一个），再回环 reap + 补位。⛔ 从不主动杀在飞。
      //    协调地板（gap-worker-driver-reconcile-interval，SPEC §5.5）：至少每 reconcileMs 协调一次——
      //    边沿事件（worker 退出）全丢也降级「慢但正确」而非「静默停摆」。复用 routine-scheduler.isDue
      //    的 interval 判定（⛔ 不新造定时器/判定）：isDue 的 interval 单位是分钟 ⇒ minutes = reconcileMs/60000。
      step = "wait-in-flight";
      // 停机已请求（但还有不可脱钩的条目在收尾）⇒ **只**等它们：脱钩的那些 promise 永不 resolve
      // （本循环已放弃它们的收尾），而停机信号本身在这里 race 会让循环空转。
      if (stopRequestedNow) {
        if (undetachableRws.length > 0) await Promise.all(undetachableRws.map((rw) => rw.promise));
        continue;
      }
      // 停机唤醒与本步的等待一起 race ⇒ 停机请求到达即结束等待（⛔ 不等满地板也不等在飞退出）。
      const stopNow = stopWake();
      try {
        if (reconcileMs > 0) {
          const nowMs = Date.now();
          const floorElapsed = isDue({ kind: "interval", minutes: reconcileMs / 60_000 }, { now: nowMs, lastRun: passStartMs });
          const floorMs = floorElapsed ? 0 : Math.max(0, passStartMs + reconcileMs - nowMs);
          // ⛔ 地板定时器必须在 race 结束时 clearTimeout：worker 先退出时，未触发的 setTimeout 仍挂起会让
          // 驱动进程在循环 break 后多活 reconcileMs 秒（默认 300s）——halt 后 driver 不退出、测试/生产停摆。
          await raceWithFloor(running, floorMs, [stopNow.promise]);
        } else {
          await Promise.race([...running.map((r) => r.promise), stopNow.promise]);
        }
      } finally {
        stopNow.dispose();
      }
    } catch (err) {
      // 错误边界：写 error round + resident-error 事件，sleep 后继续（⛔ 不静默死、不 hot-loop 烧 CPU）。
      const message = err && typeof err === "object" && "message" in err ? String((err as Error).message) : String(err);
      const stack = err && typeof err === "object" && "stack" in err ? String((err as Error).stack) : "";
      // 抛错轮同样先 flush 合批队列：⛔ 不把未提交的 `tasks/*.md` 带进下一轮（脏树挡 fan-in ff）。
      try { flushBookkeepingCommits(rootDir); } catch { /* 已由下一轮的轮末 flush 兜底 */ }
      writeErrorRound(round, step, message, stack, liveness, poolSeen, running.length);
      if (json) {
        process.stdout.write(
          `${JSON.stringify({ event: "resident-error", round, step, error: message })}\n`,
        );
      }
      await sleep(intervalMs);
    }
  }

  // 环退出前的最后一次 flush：⛔ 不把未提交的派生注记留到驱动进程结束之后（脏树挡下一次
  // fan-in 的 ff；且「写盘了但没人提交」与「没写过」在 git 上不可区分）。
  try { flushBookkeepingCommits(rootDir); } catch { /* 已尽最大努力：失败如实留在队列里，下一次驱动启动的轮末兜底 */ }

  if (json && stopReason) {
    process.stdout.write(`${JSON.stringify({ event: "resident-stop", reason: stopReason })}\n`);
  }
  // dispatch wake：环退出 ⇒ 关掉 fs.watch（⛔ 不让 watcher 挂着拖住进程退出——与 raceWithFloor 的
  // 定时器同一条纪律）。
  wakeObserver?.stop();
  const bad = results.find((r) => r && r.exitCode !== 0);
  return bad ? bad.exitCode : 0;
}

// ── worker 会话内验证入口（gap-worker-verify-condenser）────────────────────────────────────────────
// 病根：worker 每轮验证都要**自己跑 scoped 门并读原始日志找失败文件**，且对既存红（baseline-red）与本轮
// 回归不加区分。fan-in 侧已有全部机械件（readFailedTestFiles / parseFailureSignatures /
// compareFailureSignatures / resolveRerunCommand / scopedGateCommandFor），worker 侧一个没用上。
// 本段把它们暴露成 `--verify-run` / `--verify-rerun` 两个入口：第一次跑逐字相同的 scoped 门并把日志压成
// 紧凑失败表 + baseline A/B 分类（baseline-red / must-fix）；后续只重跑 must-fix 文件。⛔ 不砍验证面：
// 退出前完整 scoped 门仍是硬路径（preMergeNote 不变）；读不懂 ⇒ not-evaluated 且全部失败保守记 must-fix。

/** 一条紧凑失败行（file = repo-relative 失败测试文件；test = spec reporter 才有的测试名；cause = 断言/错误码文本）。 */
export interface VerifyFailureRow {
  file: string;
  test: string | null;
  cause: string;
}

/** `--verify-run` 红轮的分类结果（三态可分的 per-file 判词 + 保守回退）。 */
export interface VerifyFailureClassification {
  /** 失败文件解析（三态，来自 readFailedTestFiles）。 */
  failed: FailedTestFilesReading;
  /** 基线是否可用（false ⇒ baselineSignatures 为 null，全部失败保守记 must-fix）。 */
  baselineAvailable: boolean;
  /** 任务侧失败签名解析（三态）。 */
  taskSignatures: FailureSignatureParse;
  /** 基线侧失败签名解析（三态）；null = 基线不可用。 */
  baselineSignatures: FailureSignatureParse | null;
  /** must-fix 文件（去重排序）：本轮引入 / 断言文本变化，不在基线红集合里。 */
  mustFix: string[];
  /** baseline-red 文件（去重排序）：逐字也在 develop 基线红集合里。 */
  baselineRed: string[];
  /** gap-ac8-production-surface-billed-per-task — 全局生产面读数（注册表见 runner-red-parse.ts）：
   *  本任务 delta 不触碰其输入面的失败文件。⛔ 不进 mustFix、不参与 verdict。 */
  globalSurface: string[];
  /** 聚合分类：任一 must-fix ⇒ must-fix；只有全局生产面读数 ⇒ global-surface；其余红全 baseline-red ⇒
   *  baseline-red；读不懂 ⇒ not-evaluated。 */
  classification: "baseline-red" | "global-surface" | "must-fix" | "not-evaluated";
  /** classification === "not-evaluated" 时的成因 token（非空）；其余为 null。 */
  reason: string | null;
}

/** 红轮失败文件 → baseline-red / must-fix 分类（纯函数；⛔ 无 I/O，夹具直接测）。baselineSignatures = null
 *  表示基线树不可用 ⇒ 保守地把全部失败当 must-fix 且 classification=not-evaluated（⛔ 不静默判绿）。
 *  baselineSignatures = {evaluated:true, signatures:[]} 表示基线对这批文件全绿 ⇒ 任务侧失败全是 must-fix。 */
export function classifyVerifyFailures(
  failed: FailedTestFilesReading,
  taskSignatures: FailureSignatureParse,
  baselineSignatures: FailureSignatureParse | null,
  /** gap-ac8-production-surface-billed-per-task — 本任务 delta（repo-relative 路径）。缺省/`null` =
   *  delta 读不出来 ⇒ ⛔ 不做任何 global 归类（全部按任务可归因，fail-closed）。 */
  deltaPaths: readonly string[] | null = null,
): VerifyFailureClassification {
  if (!failed.evaluated) {
    return {
      failed, baselineAvailable: false, taskSignatures, baselineSignatures,
      mustFix: [], baselineRed: [], globalSurface: [], classification: "not-evaluated", reason: failed.reason,
    };
  }
  if (baselineSignatures === null) {
    return {
      failed, baselineAvailable: false, taskSignatures, baselineSignatures,
      mustFix: [...failed.files].sort(), baselineRed: [], globalSurface: [],
      classification: "not-evaluated", reason: "baseline-tree-unavailable",
    };
  }
  if (!taskSignatures.evaluated || !baselineSignatures.evaluated) {
    return {
      failed, baselineAvailable: true, taskSignatures, baselineSignatures,
      mustFix: [...failed.files].sort(), baselineRed: [], globalSurface: [], classification: "not-evaluated",
      reason: !taskSignatures.evaluated ? `task-signatures: ${taskSignatures.reason}` : `baseline-signatures: ${baselineSignatures.reason}`,
    };
  }
  // gap-ac8-production-surface-billed-per-task — 先把注册为全局生产面的失败点分离出去（本任务 delta
  // 不触碰其输入面时）；⛔ 它们不进 mustFix、也不进 verdict 的 added/changed。delta 读不出（null）⇒
  // 不分离，行为逐字等于改动前。
  const split = splitAttributableFailures(taskSignatures.signatures, deltaPaths);
  const globalSurface = [...new Set(split.global.map((s) => s.file))].sort();
  const globalSet = new Set(globalSurface);
  const verdict = compareFailureSignatures(split.attributable, baselineSignatures.signatures);
  if (verdict.kind === "not-evaluated") {
    return {
      failed, baselineAvailable: true, taskSignatures, baselineSignatures,
      mustFix: [...failed.files].sort(), baselineRed: [], globalSurface, classification: "not-evaluated", reason: verdict.reason,
    };
  }
  if (verdict.kind === "exempt") {
    const baselineRed = failed.files.filter((f) => !globalSet.has(f)).sort();
    // 只有全局生产面读数、且这些文件在基线上还逐字红 ⇒ baseline-red（仍然是既有红，分类不变）；
    // 基线上这些文件其实绿（本任务树之外的环境红）⇒ 独立取值 global-surface，⛔ 不伪装成 must-fix。
    const classification = baselineRed.length === 0 && globalSurface.length > 0 ? "global-surface" : "baseline-red";
    return {
      failed, baselineAvailable: true, taskSignatures, baselineSignatures,
      mustFix: [], baselineRed, globalSurface, classification, reason: null,
    };
  }
  const mustFixSet = new Set<string>();
  for (const a of verdict.added) mustFixSet.add(a.file);
  for (const c of verdict.changed) mustFixSet.add(c.file);
  const mustFix = [...mustFixSet].sort();
  const baselineRed = failed.files.filter((f) => !mustFixSet.has(f) && !globalSet.has(f)).sort();
  return {
    failed, baselineAvailable: true, taskSignatures, baselineSignatures,
    mustFix, baselineRed, globalSurface, classification: "must-fix", reason: null,
  };
}

/** 签名集合 → 紧凑失败表（file / test / cause）。 */
function failureRowsFromSigs(sigs: FailureSignature[]): VerifyFailureRow[] {
  return sigs.map((s) => ({ file: s.file, test: s.name ?? null, cause: s.text }));
}

/** `--verify-run` 的读数（落进 stdout 单行 JSON）。 */
export interface VerifyRunReading {
  task: string;
  worktree: string;
  /** 实际执行的 scoped 门 argv（= scopedGateCommandFor(task, worktree)，AC2）；null = 命令无法解析。 */
  argv: string[] | null;
  /** argv 为 null 时的成因（skip / fail）。 */
  argvReason: string | null;
  exitCode: number | null;
  wallMs: number;
  classification: "green" | VerifyFailureClassification["classification"];
  mustFix: string[];
  baselineRed: string[];
  /** gap-ac8-production-surface-billed-per-task — 全局生产面读数的失败文件（⛔ 不需要本任务修，⛔ 不计入
   *  mustFix）。`[]` = 没有 / delta 读不出（此时不归类，全部按任务可归因）。 */
  globalSurface: string[];
  baselineAvailable: boolean;
  failures: VerifyFailureRow[];
  reason: string | null;
  /** 基线树 dist 的出处（AC3：与 fan-in 侧**同一套词表**，见 `PrebuiltDistSource`）；
   *  null = 本次没做基线 A/B（绿轮 / argv 无法解析）。 */
  prebuiltSource: PrebuiltDistSource | null;
  /** 基线树本次【真 build】的实测墙钟；`null` = 缓存命中 / 不适用 / 没做 A/B（⛔ 不是 0）。 */
  build_dist_ms: number | null;
  /** 写下的 verify-state 文件（供 --verify-rerun 读）；未写 ⇒ null。 */
  stateFile: string | null;
}

/**
 * gap-ac8-production-surface-billed-per-task — the task worktree's OWN committed delta (repo-relative
 * paths), read the same way fan-in reads it: `git diff --name-only $(git merge-base develop HEAD) HEAD`.
 * Uncommitted working-tree edits are deliberately NOT part of the delta (they are environment state, not
 * the task's change). ANY read failure ⇒ `null` (the caller must then skip global reclassification —
 * ⛔ "unknown delta" never buys an exemption, 硬规则 3b).
 */
export function readTaskDeltaPaths(worktree: string): string[] | null {
  try {
    const base = spawnSync("git", ["-C", worktree, "merge-base", "develop", "HEAD"], { encoding: "utf8" });
    if (base.status !== 0) return null;
    const sha = (base.stdout ?? "").trim();
    if (sha === "") return null;
    const d = spawnSync("git", ["-C", worktree, "-c", "core.quotepath=false", "diff", "--name-only", sha, "HEAD"], { encoding: "utf8" });
    if (d.status !== 0) return null;
    return (d.stdout ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  } catch {
    return null;
  }
}

/** verify-run 状态文件的路径（worktree 内 gitignored .quay/，⛔ 不进分支）。 */
function verifyStateFile(worktree: string, task: string): string {
  return path.join(worktree, ".quay", `verify-state-${task}.json`);
}

/** 基线重跑超时（与本仓库 rerun_command 的实测量级对齐：1 文件 ~32s + 静态检查 ~25s）。 */
export const VERIFY_BASELINE_RERUN_TIMEOUT_MS = 300_000;

/** 在 develop 基线树上重跑同一批失败文件（机械 A/B 的 worker 侧复用）。⛔ 任何一步读不懂 ⇒
 *  signatures=null + reason（保守记 not-evaluated，绝不伪造「基线也红/基线绿」）。exit 0 且无失败行 ⇒
 *  {evaluated:true, signatures:[]}（基线对这批文件全绿，与「读不懂」可区分）。 */
async function runVerifyBaseline(
  task: string,
  worktree: string,
  root: string,
  files: string[],
): Promise<{
  signatures: FailureSignatureParse | null;
  reason: string | null;
  baselineRoot: string | null;
  prebuiltSource: PrebuiltDistSource | null;
  buildDistMs: number | null;
}> {
  const baseDir = path.join(path.dirname(worktree), `.verify-baseline-${task}-${process.pid}-${Date.now()}`);
  let cleaned = false;
  // 基线重跑期间的出处 = 基线树自己的；退出时还原调用方的值（与 fan-in 基线路径同一手法）。
  const prevPrebuiltSourceEnv = process.env.QUAY_PREBUILT_DIST_SOURCE;
  const cleanup = async (): Promise<void> => {
    if (cleaned) return;
    cleaned = true;
    if (prevPrebuiltSourceEnv === undefined) delete process.env.QUAY_PREBUILT_DIST_SOURCE;
    else process.env.QUAY_PREBUILT_DIST_SOURCE = prevPrebuiltSourceEnv;
    try { fs.rmSync(baseDir, { recursive: true, force: true }); } catch { /* best-effort */ }
    await mechSh(["git", "-C", worktree, "worktree", "prune"], 60_000).catch(() => undefined);
  };
  try {
    const add = await mechSh(["git", "-C", worktree, "worktree", "add", "--detach", baseDir, "develop"], 120_000);
    if (!add.ok) {
      return {
        signatures: null,
        reason: `baseline-worktree-add-failed: ${(add.stderr || add.stdout || "").trim() || `exit ${add.status}`}`,
        baselineRoot: null, prebuiltSource: null, buildDistMs: null,
      };
    }
    // 基线树要能跑 rerun_command（本仓库 = bash <base>/scripts/test.sh）⇒ node_modules + config.yml。
    const provisionScript = resolveKernelShellSibling("dispatch-worktree-setup.sh");
    if (provisionScript !== null) {
      await mechSh(["bash", provisionScript, baseDir, "--root", root], 300_000);
    }
    // ── 基线树的预构建 dist（gap-verify-run-baseline-worktree-lacks-dist）────────────────────────
    // 病：`dispatch-worktree-setup.sh` 头注释明写 **"No dist build"**——它只复制 `.quay/config.yml` 与
    // 已存在的 `plugin/vendor/*/dist`，不建 `packages/*/dist`。于是基线 `scripts/test.sh` 以
    // `PREBUILT_DIST_MISSING` + `# tests 0` + exit 3 结束（本仓库 `scripts/test.sh` 只消费预构建产物），
    // 一条失败签名行都没有 ⇒ `parseFailureSignatures` 读不懂 ⇒ `signatures:null` ⇒ 既存红在 verify 侧
    // **恒为 not-evaluated**（与 fan-in 基线侧同形，那半边已由
    // gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist 修复）。
    // 修法：与任务侧 / fan-in 基线侧**同一入口** `ensurePrebuiltDist`（同一套 build 命令 + 按
    // `HEAD^{tree}` 键控的预构建复用）⇒ 基线树也有一份真 dist，且同一 develop tree 不重复构建。
    // ⛔ 构建失败 = fail-closed：`signatures:null` + reason **点名构建失败**，⛔ 绝不退化成「基线干净」
    //    （硬规则 3b：读不懂的输入不得返回与「合格」同形的值）。
    // ⛔ 放在 provisioning 之后、`resolveRerunCommand` 之前：build 需要 provisioning 建的 node_modules，
    //    而重跑需要 build 产物。
    const prebuilt = await ensurePrebuiltDist({ worktree: baseDir, root });
    if (!prebuilt.ok) {
      return {
        signatures: null,
        reason: `baseline-prebuild-failed: ${prebuilt.reason ?? `build exit ${prebuilt.last?.status ?? "unknown"}`}`,
        baselineRoot: baseDir,
        prebuiltSource: prebuilt.source,
        buildDistMs: prebuilt.buildDistMs,
      };
    }
    if (prebuilt.source !== "not-applicable") process.env.QUAY_PREBUILT_DIST_SOURCE = prebuilt.source;
    const resolved = resolveRerunCommand(worktree, baseDir, files);
    if (resolved.kind !== "run") {
      return {
        signatures: null, reason: resolved.reason, baselineRoot: baseDir,
        prebuiltSource: prebuilt.source, buildDistMs: prebuilt.buildDistMs,
      };
    }
    const rr = await mechSh(resolved.argv, VERIFY_BASELINE_RERUN_TIMEOUT_MS);
    const text = combinedOutput(rr.stdout, rr.stderr);
    const parsed = parseFailureSignatures(text, baseDir);
    // 基线重跑不是红 suite：exit 0 + 一条失败行都没有 ⇒ 评估过、零红（⛔ 不与「读不懂」同形）。
    const signatures: FailureSignatureParse = parsed.evaluated
      ? parsed
      : (rr.status === 0 && parsed.reason === "no-failure-signature-lines"
          ? { evaluated: true, signatures: [] }
          : parsed);
    return {
      signatures, reason: null, baselineRoot: baseDir,
      prebuiltSource: prebuilt.source, buildDistMs: prebuilt.buildDistMs,
    };
  } catch (e) {
    return {
      signatures: null, reason: `baseline-A-B-error: ${(e as Error)?.message ?? String(e)}`,
      baselineRoot: null, prebuiltSource: null, buildDistMs: null,
    };
  } finally {
    await cleanup();
  }
}

/** `--verify-run` 的执行体（scoped 门 → 红则 baseline A/B 分类 → 写 verify-state）。 */
export async function runVerify(opts: {
  task: string;
  worktree: string;
  root: string;
  timeoutMs?: number;
  runBaseline?: boolean;
}): Promise<VerifyRunReading> {
  const { task, worktree, root } = opts;
  // 完整 scoped 门（本仓库形态 = scripts/test.sh --for-task）实测量级 ~110s，⛔ 120s 会贴线误杀。
  const timeoutMs = opts.timeoutMs ?? VERIFY_BASELINE_RERUN_TIMEOUT_MS;
  const t0 = Date.now();
  const argv = scopedGateCommandFor(task, worktree);
  if (argv === null) {
    const r = resolveScopedGateCommand(task, worktree, worktree);
    return {
      task, worktree, argv: null, argvReason: r.kind === "fail" ? r.reason : r.reason, exitCode: null,
      wallMs: 0, classification: "not-evaluated", mustFix: [], baselineRed: [], globalSurface: [], baselineAvailable: false,
      failures: [], reason: r.kind === "fail" ? r.reason : r.reason,
      prebuiltSource: null, build_dist_ms: null, stateFile: null,
    };
  }
  const run = await mechSh(argv, timeoutMs);
  const wallMs = Date.now() - t0;
  const output = combinedOutput(run.stdout, run.stderr);
  if (run.status === 0) {
    return {
      task, worktree, argv, argvReason: null, exitCode: 0, wallMs, classification: "green",
      mustFix: [], baselineRed: [], globalSurface: [], baselineAvailable: true, failures: [], reason: null,
      prebuiltSource: null, build_dist_ms: null, stateFile: null,
    };
  }
  const failed = readFailedTestFiles(output, worktree);
  const taskSignatures = parseFailureSignatures(output, worktree);
  const baseline = opts.runBaseline === false
    ? { signatures: null, reason: "baseline-disabled", baselineRoot: null, prebuiltSource: null, buildDistMs: null }
    : (failed.evaluated
        ? await runVerifyBaseline(task, worktree, root, failed.files)
        : { signatures: null, reason: failed.reason, baselineRoot: null, prebuiltSource: null, buildDistMs: null });
  // gap-ac8-production-surface-billed-per-task — the task's OWN delta (committed diff vs. the develop
  // merge-base) decides whether a registered global reading is billable to this task. Unreadable ⇒ null ⇒
  // no reclassification (fail-closed; behaviour identical to before this mechanism).
  const deltaPaths = readTaskDeltaPaths(worktree);
  const classification = classifyVerifyFailures(failed, taskSignatures, baseline.signatures, deltaPaths);
  // AC1：基线不可用的成因必须可读——构建失败要与「读不懂/没跑」可区分（⛔ 不与基线干净同形）。
  const reason = classification.reason === "baseline-tree-unavailable" && baseline.reason !== null
    ? `baseline-tree-unavailable: ${baseline.reason}`
    : classification.reason;
  const failures = classification.taskSignatures.evaluated
    ? failureRowsFromSigs(classification.taskSignatures.signatures)
    : failed.evaluated ? failed.files.map((f) => ({ file: f, test: null, cause: "" })) : [];
  let stateFile: string | null = null;
  try {
    const file = verifyStateFile(worktree, task);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({
      task, mustFix: classification.mustFix, baselineRed: classification.baselineRed,
      globalSurface: classification.globalSurface,
      classification: classification.classification,
      // AC3：与 fan-in 侧共享同一对词表（prebuiltSource / build_dist_ms）——同一 develop tree 的
      // 第二次 A/B 命中的是 tree-cache，故 build_dist_ms 为 null（没测就是不适用，⛔ 不是 0）。
      prebuiltSource: baseline.prebuiltSource, build_dist_ms: baseline.buildDistMs,
      writtenAt: new Date().toISOString(),
    })}\n`, "utf8");
    stateFile = file;
  } catch { /* best-effort：写失败不改变读数 */ }
  return {
    task, worktree, argv, argvReason: null, exitCode: run.status, wallMs,
    classification: classification.classification, mustFix: classification.mustFix,
    baselineRed: classification.baselineRed, globalSurface: classification.globalSurface,
    baselineAvailable: classification.baselineAvailable,
    failures, reason, prebuiltSource: baseline.prebuiltSource, build_dist_ms: baseline.buildDistMs,
    stateFile,
  };
}

/** `--verify-rerun` 的读数。 */
export interface VerifyRerunReading {
  task: string;
  worktree: string;
  state: "rerun-done" | "nothing-to-rerun" | "not-evaluated";
  argv: string[] | null;
  files: string[];
  exitCode: number | null;
  wallMs: number;
  reason: string | null;
  fellBackToScopedGate: boolean;
  output: string;
}

/** `--verify-rerun` 无法按文件重跑时的保守回退：跑完整 scoped 门（⛔ 不跳过验证）。 */
async function verifyScopedFallback(
  task: string,
  worktree: string,
  reason: string,
): Promise<VerifyRerunReading> {
  const t0 = Date.now();
  const argv = scopedGateCommandFor(task, worktree);
  if (argv === null) {
    return { task, worktree, state: "not-evaluated", argv: null, files: [], exitCode: null, wallMs: 0, reason, fellBackToScopedGate: true, output: "" };
  }
  const run = await mechSh(argv, VERIFY_BASELINE_RERUN_TIMEOUT_MS);
  return {
    task, worktree, state: "not-evaluated", argv, files: [], exitCode: run.status,
    wallMs: Date.now() - t0, reason, fellBackToScopedGate: true, output: combinedOutput(run.stdout, run.stderr),
  };
}

/** `--verify-rerun` 的执行体：只重跑 verify-run 落下的 must-fix 文件（`{files}` 整元素 splice）。 */
export async function runVerifyRerun(opts: {
  task: string;
  worktree: string;
  root?: string;
  timeoutMs?: number;
}): Promise<VerifyRerunReading> {
  const { task, worktree } = opts;
  const timeoutMs = opts.timeoutMs ?? VERIFY_BASELINE_RERUN_TIMEOUT_MS;
  const t0 = Date.now();
  let mustFix: string[] | null = null;
  let stateReason: string | null = null;
  try {
    const raw = JSON.parse(fs.readFileSync(verifyStateFile(worktree, task), "utf8")) as { task?: unknown; mustFix?: unknown };
    if (raw.task === task && Array.isArray(raw.mustFix) && raw.mustFix.every((f) => typeof f === "string")) {
      mustFix = raw.mustFix;
    } else {
      stateReason = "verify-state-unreadable";
    }
  } catch {
    stateReason = "verify-state-missing";
  }
  if (mustFix === null) {
    return await verifyScopedFallback(task, worktree, stateReason ?? "verify-state-unreadable");
  }
  if (mustFix.length === 0) {
    return { task, worktree, state: "nothing-to-rerun", argv: null, files: [], exitCode: 0, wallMs: Date.now() - t0, reason: null, fellBackToScopedGate: false, output: "" };
  }
  const resolved = resolveRerunCommand(worktree, worktree, mustFix);
  if (resolved.kind !== "run") {
    return await verifyScopedFallback(task, worktree, resolved.reason);
  }
  const run = await mechSh(resolved.argv, timeoutMs);
  return {
    task, worktree, state: "rerun-done", argv: resolved.argv, files: mustFix,
    exitCode: run.status, wallMs: Date.now() - t0, reason: null, fellBackToScopedGate: false,
    output: combinedOutput(run.stdout, run.stderr),
  };
}

// ── CLI 主流程 ─────────────────────────────────────────────────────────────────────────────────────

export async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2);
  let root: string | undefined;
  const tasks: string[] = [];
  let reason: string | undefined;
  let workerCmd: string | undefined;
  let workerCmdExact: string | undefined;
  let selectorCmd: string | undefined;
  let readyPoolCmd: string | undefined;
  let resourceGateCmd: string | undefined;
  let livenessCmd: string | undefined;
  let concurrency: number | undefined;
  let timeoutRaw: string | undefined;
  let intervalRaw: string | undefined;
  let dispatchWakeModeRaw: string | undefined;
  let dispatchWakeDebounceRaw: string | undefined;
  let reconcileRaw: string | undefined;
  let maxRetriesRaw: string | undefined;
  let quickDeathMsRaw: string | undefined;
  let backoffBaseMsRaw: string | undefined;
  let backoffMaxMsRaw: string | undefined;
  let backoffThresholdRaw: string | undefined;
  let pidFile: string | undefined;
  let outcomePath: string | undefined;
  let runId: string | undefined;
  let json = false;
  let mechanicalFanIn = false;
  let mechWorktree: string | undefined;
  let mechMergeTarget: string | undefined;
  let writeScopedGateCacheFlag = false;
  let scopedGateCacheDevelopSha: string | undefined;
  let appendCompleteGateEventFlag = false;
  let appendCompleteActor: string | undefined;
  let fanInFlakeReport = false;
  let developRedReadingFlag = false;
  let recordSemanticFallbackFlag = false;
  let semanticFallbackPhase: string | undefined;
  let semanticFallbackOutcome: string | undefined;
  let semanticFallbackReportFlag = false;
  let verifyRunFlag = false;
  let verifyRerunFlag = false;
  let promptCompactReplayFlag = false;
  let promptCompactOut: string | undefined;
  let promptCompactFirstSamples: number | undefined;
  let promptCompactRetrySamples: number | undefined;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--root") root = args[++i];
    else if (a === "--task") tasks.push(args[++i]);
    else if (a === "--reason") reason = args[++i];
    else if (a === "--worker-cmd") workerCmd = args[++i];
    else if (a === "--worker-cmd-exact") workerCmdExact = args[++i];
    else if (a === "--selector-cmd") selectorCmd = args[++i];
    else if (a === "--ready-pool-cmd") readyPoolCmd = args[++i];
    else if (a === "--resource-gate-cmd") resourceGateCmd = args[++i];
    else if (a === "--liveness-cmd") livenessCmd = args[++i];
    else if (a === "--concurrency") concurrency = Number(args[++i]);
    else if (a === "--timeout") timeoutRaw = args[++i];
    else if (a === "--interval") intervalRaw = args[++i];
    else if (a === "--dispatch-wake-mode") dispatchWakeModeRaw = args[++i];
    else if (a === "--dispatch-wake-debounce-ms") dispatchWakeDebounceRaw = args[++i];
    else if (a === "--reconcile-interval") reconcileRaw = args[++i];
    else if (a === "--max-retries") maxRetriesRaw = args[++i];
    else if (a === "--quick-death-ms") quickDeathMsRaw = args[++i];
    else if (a === "--backoff-base-ms") backoffBaseMsRaw = args[++i];
    else if (a === "--backoff-max-ms") backoffMaxMsRaw = args[++i];
    else if (a === "--backoff-threshold") backoffThresholdRaw = args[++i];
    else if (a === "--pid-file") pidFile = args[++i];
    else if (a === "--outcome") outcomePath = args[++i];
    else if (a === "--run-id") runId = args[++i];
    else if (a === "--json") json = true;
    else if (a === "--mechanical-fan-in") mechanicalFanIn = true;
    else if (a === "--worktree") mechWorktree = args[++i];
    else if (a === "--merge-target") mechMergeTarget = args[++i];
    else if (a === "--write-scoped-gate-cache") writeScopedGateCacheFlag = true;
    else if (a === "--develop-sha") scopedGateCacheDevelopSha = args[++i];
    else if (a === "--append-complete-gate-event") appendCompleteGateEventFlag = true;
    else if (a === "--actor") appendCompleteActor = args[++i];
    else if (a === "--fan-in-flake-report") fanInFlakeReport = true;
    else if (a === "--develop-red-reading") developRedReadingFlag = true;
    else if (a === "--record-semantic-fallback") recordSemanticFallbackFlag = true;
    else if (a === "--phase") semanticFallbackPhase = args[++i];
    else if (a === "--fallback-outcome") semanticFallbackOutcome = args[++i];
    else if (a === "--semantic-fallback-report") semanticFallbackReportFlag = true;
    else if (a === "--verify-run") verifyRunFlag = true;
    else if (a === "--verify-rerun") verifyRerunFlag = true;
    // PROMPT-COMPACT A/B replay（只读生产载体，写一个 artifact；⛔ 不参与任何派发控制流）。
    else if (a === "--prompt-compact-replay") promptCompactReplayFlag = true;
    else if (a === "--out") promptCompactOut = args[++i];
    else if (a === "--first-samples") promptCompactFirstSamples = Number(args[++i]);
    else if (a === "--retry-samples") promptCompactRetrySamples = Number(args[++i]);
    else if (a === "--help" || a === "-h") {
      console.log(
        "worker-driver — SPEC §5 阶段 2+3+4：spawn 多 worker（并发 N + 超时 SIGTERM + ⛔ 不 stash 主检出 + MCP 控制面 + 常驻选择环）\n" +
          "  --task <id> [--task <id> …] [--reason \"<一句为什么选它>\"] [--concurrency <N>] [--timeout <ms>]\n" +
          "  [--root <repo>] [--worker-cmd \"<前缀>\"] [--worker-cmd-exact \"<argv>\"] [--pid-file <p>] [--outcome <p>] [--run-id <id>] [--json]\n" +
          "  ⛔ 无 --task ⇒ 常驻选择环（不再报错退出）\n" +
          "  [--selector-cmd \"<argv>\"] [--ready-pool-cmd \"<argv>\"] [--resource-gate-cmd \"<argv>\"] [--liveness-cmd \"<argv>\"]\n" +
          "  [--interval <ms>]   无在飞 worker 且瞬时 WAIT 时的轮询间隔（缺省 30000；测试缝传小值）\n" +
          "  [--dispatch-wake-mode <polling|event>]  dispatch wake（缺省 polling = 生产默认；event = 状态变化唤醒，--interval 仍是有界 fallback）\n" +
          "  [--dispatch-wake-debounce-ms <ms>]  event 模式的 burst 去抖静默窗（缺省 250）\n" +
          "  [--reconcile-interval <s>]  协调地板：至少每 N 秒协调一次，边沿事件全丢也降级「慢但正确」而非静默停摆（缺省 300；0 = 无地板）\n" +
          "  [--max-retries <n>]  重试上限：同一任务连续 N 次 exited-not-landed 未落地 ⇒ 标 needs-human 并停止重派（缺省 3，同 promotion --max-fix-retries）\n" +
          "  [--quick-death-ms <ms>]  快速死亡判据：worker 墙钟 < 此值视为快速死亡（缺省 60000）\n" +
          "  [--backoff-threshold <n>]  连续快速死亡 ≥ 此次数才开始退避（缺省 1）\n" +
          "  [--backoff-base-ms <ms>]  第一次退避等待 ms（指数底数，缺省 30000）\n" +
          "  [--backoff-max-ms <ms>]  退避等待上限 ms（指数增长封顶，缺省 300000）\n" +
          "  --mechanical-fan-in --task <id> --worktree <path>  每任务新进程入口：加载当前代码跑机械 fan-in，stdout 单行 JSON result（exit 0=landed / 2=red）\n" +
          "  --write-scoped-gate-cache --task <id> --develop-sha <sha>  写 scoped-gate 缓存（worker 退出前跑绿后调用；stdout 单行 JSON）\n" +
          "  --verify-run --task <id> --worktree <path> [--root <repo>]  跑逐字相同的 scoped 门并把日志压成紧凑失败表 + baseline A/B 分类（baseline-red / must-fix）；stdout 单行 JSON（exit 0=已读数 / 2=缺参）\n" +
          "  --verify-rerun --task <id> --worktree <path>  只重跑 verify-run 落下的 must-fix 文件（`{files}` 整元素 splice）；must-fix 为空 ⇒ nothing-to-rerun；rerun_command 未声明 ⇒ not-evaluated 并退回完整 scoped 门；stdout 单行 JSON\n" +
          "  --prompt-compact-replay [--root <repo>] [--out <path>] [--first-samples <n>] [--retry-samples <n>]  只读：真实任务/失败记录上 A/B 复现 compact packet 的 token、证据覆盖与判定一致性；--out 写 artifact（缺省 stdout JSON）\n" +
          "  --append-complete-gate-event --task <id> [--actor <a>]  写 `complete` pass GateEvent 到 <root>/.quay/gate-events.jsonl（语义 fan-in workflow 的 flip 落地补写；exit 0=已写 / 2=缺参）\n" +
          "  --fan-in-flake-report [--root <repo>] [--json]  只读：按失败测试文件聚合 .quay/worker-outcome.jsonl 里的 suite 红轮次（redRounds / tasks / 首红→末红 / rerunGreenRounds），stdout 单行 JSON\n" +
          "  --develop-red-reading [--root <repo>] [--json]  只读：从真实载体 .quay/develop-red-set.json 打印派生读数（consecutiveNonClean / nonCleanSince / 距今年龄 / 阈值 / 是否越线 / 最近动作），stdout 单行 JSON\n" +
          "  --record-semantic-fallback --task <id> --phase <start|end> [--fallback-outcome <landed|red|aborted>] [--run-id <id>] [--reason <s>]  写一条语义兜底尝试到 <root>/.quay/fan-in-semantic-fallback.jsonl（--phase end 必须带 --fallback-outcome；exit 0=已写 / 2=缺参或词表外取值）\n" +
          "  --semantic-fallback-report [--root <repo>]  只读：回答「语义兜底跑过几次、结果如何」——join 新台账 + 既有 .quay/gate-events.jsonl 的 actor=quay-fan-in-workflow complete 落地，stdout 单行 JSON\n" +
          "  ⛔ 无 --serve：MCP 控制面（halt / setPreference / forceDispatch）已上收进 Layer 0——由每个 kind 的\n" +
          "     supervisor（driver-runtime.ts runSupervisor）起，逐 kind 写 <prefix>-control-plane.json 回读面",
      );
      return 0;
    } else {
      console.error(`worker-driver: unknown argument: ${a}`);
      return 2;
    }
  }

  const rootDir = root ? path.resolve(root) : path.resolve(process.cwd());

  // --mechanical-fan-in：fresh 进程入口（每任务新进程执行，gap-fan-in-token-gate-version-mismatch-
  // self-lock AC1）。守护 spawn 本入口（entry = 主检出 worker-driver.ts，⛔ 非 worktree——stale worktree
  // 缺新 argv ⇒ unknown argument，gap-fan-in-spawn-stale-worktree-executor-missing-argv），跑机械 fan-in、
  // 把 result 以单行 JSON 打回 stdout（spawnMechanicalFanIn 解析），exit 0 = 已落地（`landed` /
  // `landed-already`，见 isLandedFanInOutcome）/ 2 = red。⛔ 不是
  // 派发路径：不 stash、不读 selector、不写 outcome（结果由 spawn 方入账）。
  if (mechanicalFanIn) {
    const task = tasks[0];
    if (!task || !mechWorktree) {
      console.error("worker-driver: --mechanical-fan-in requires --task <id> and --worktree <path>");
      return 2;
    }
    const result = await runMechanicalFanIn({
      task,
      worktree: mechWorktree,
      root: rootDir,
      runId: runId ?? `fm-${task}-${Date.now()}`,
      mergeTarget: mechMergeTarget,
    });
    // 当前 develop 红签名集的**唯一写侧**（AC4）：fan-in 只观测（`developRedObservation` 随结果回传），
    // 落盘在这里。⛔ 不阻塞落地、⛔ 不改 exit code（观测写失败 ⇒ stderr 一行，结果判定逐字不变）；
    // stderr 不污染 stdout 的单行 JSON 契约（spawn 方取 stdout 最后一条非空行）。
    const redSet = applyDevelopRedObservation({
      root: rootDir,
      worktree: mechWorktree,
      observation: result.baselineEquivalence?.developRedObservation ?? null,
      // 绿轮**没有观测源**（suite 绿 ⇒ 从不进 baseline-red A/B）：旧实现整轮不写 ⇒ 载体停在上一个红轮，
      // 而「没测量」与「测了还是那批红」在载体上同形（`gap-develop-red-set-carrier-stale-on-green-round`
      // 的实测：连续 3 个成功轮后 carrier 仍是 15:32 的红态）。⇒ 有观测走观测；没观测但**这一轮确实是
      // 绿轮** ⇒ 显式的 `not-evaluated` 第三态（⛔ 不伪造 clean，⛔ 不清空 reds）。
      greenRound: greenRoundWithoutDevelopObservation(result, task),
      // AC2：阈值动作的**生产启用点** —— 只有 driver 的机械 fan-in 入口打开它。越过声明阈值时
      // 经 Provider ABI 立一条 `priority:p1` 基线修复任务；同一连续段只立一次（载体去重）。
      // AC4（本任务）：kernelPluginRoot 由**本 kernel 自己的安装位置**解析（第三方宿主没有 `packages/`
      // ⇒ 出厂布局的 vendored bundle 才是可解析的那一支）。⛔ 调用方不手工传 CLI 路径。
      priority: { enabled: true, kernelPluginRoot: resolveKernelPluginRoot() },
    });
    if (!redSet.written && redSet.reason !== "no-observation") {
      process.stderr.write(`worker-driver: develop-red-set not written: ${redSet.reason}\n`);
    }
    // 具名事件（AC2/AC3）：动作发生/跳过都打一行到 stderr（stdout 的单行 JSON 契约不动）。
    if (redSet.prioritySignal !== null && redSet.prioritySignal.crossed) {
      const sig = redSet.prioritySignal;
      const r = redSet.reading;
      process.stderr.write(
        `worker-driver: develop-red-priority crossed (consecutiveNonClean=${r?.consecutiveNonClean ?? "?"},` +
          `ageMinutes=${r?.ageMinutes ?? "?"}; threshold N=${sig.threshold.consecutiveNonClean} T=${sig.threshold.ageMinutes};` +
          `triggeredBy=${sig.triggeredBy.join(",")}) action=${sig.action}${sig.taskId === null ? "" : ` task=${sig.taskId}`}\n`,
      );
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
    // 出口码按「是否已落地」——`landed-already` 同样 exit 0（任务确实已在 mergeTarget 上，⛔ 不把它
    // 记成失败；但 stdout 的 JSON 里写下的仍是原始取值 `landed-already`，⛔ 不被本处折叠）。
    return isLandedFanInOutcome(result.outcome) ? 0 : 2;
  }

  // --fan-in-flake-report：只读仪器（gap-fan-in-suite-red-no-in-round-rerun-of-red-files 的 Proposal §4）。
  // ⛔ 不参与任何控制流、不写任何文件——只回答「哪些失败测试文件在反复红、波及几个任务、有没有在同一棵树
  // 上红转绿过」。stdout 单行 JSON（同本文件其它 --flag 入口的形态）。
  if (fanInFlakeReport) {
    process.stdout.write(`${JSON.stringify(aggregateRerunFlakes(rootDir))}\n`);
    return 0;
  }

  // --develop-red-reading：AC1 的**可运行命令** —— 从真实载体 `.quay/develop-red-set.json` 打印派生读数与距今年龄
  // （`liveAgeMinutes` 是「距今多少分钟」的直接量，不是快照自述的时间戳；
  // 连续非 clean 轮数 / 起点 / 以现在为基准的年龄 / 阈值 / 是否越线 / 最近动作）。⛔ 只读：不创建、不
  // 改写、不 touch 载体（与 fleet 只读不变式同一条）。stdout 单行 JSON（同本文件其它 --flag 入口）。
  // 载体缺失 / 读不懂 ⇒ exit 0 + `evaluated:false`：缺文件是合法的首轮状态，「读不出」不是「干净」。
  if (developRedReadingFlag) {
    const report = developRedReadingReport(readDevelopRedSet(rootDir), new Date());
    process.stdout.write(`${JSON.stringify(report)}\n`);
    return 0;
  }

  // --record-semantic-fallback：语义兜底 workflow 的【写侧】（gap-fan-in-execute-semantic-fallback-
  // telemetry-blind）。与 --append-complete-gate-event 同款语义：best-effort 落台账，stdout 单行 JSON，
  // exit 0 = 已写 / 2 = 缺参或词表外取值（fail-closed，⛔ 不静默写一条读不懂的记录）。⛔ 调它的人不因
  // 写失败而中断 fan-in（硬规则 12：不为观测新增阻塞前置）。
  if (recordSemanticFallbackFlag) {
    const task = tasks[0];
    if (!task) {
      console.error("worker-driver: --record-semantic-fallback requires --task <id>");
      return 2;
    }
    if (semanticFallbackPhase !== "start" && semanticFallbackPhase !== "end") {
      console.error("worker-driver: --record-semantic-fallback requires --phase <start|end>");
      return 2;
    }
    if (semanticFallbackPhase === "start" && semanticFallbackOutcome !== undefined) {
      console.error("worker-driver: --phase start takes no --fallback-outcome (a start has no result)");
      return 2;
    }
    if (
      semanticFallbackPhase === "end" &&
      semanticFallbackOutcome !== "landed" &&
      semanticFallbackOutcome !== "red" &&
      semanticFallbackOutcome !== "aborted"
    ) {
      console.error("worker-driver: --phase end requires --fallback-outcome <landed|red|aborted>");
      return 2;
    }
    const rec: SemanticFallbackRecord = {
      ts: new Date().toISOString(),
      task,
      runId: runId ?? null,
      phase: semanticFallbackPhase,
      outcome: semanticFallbackPhase === "end" ? (semanticFallbackOutcome as SemanticFallbackOutcome) : null,
      reason: reason ?? null,
      actor: SEMANTIC_FALLBACK_GATE_ACTOR,
    };
    const file = appendSemanticFallbackRecord(rootDir, rec);
    process.stdout.write(`${JSON.stringify({ event: "semantic-fallback-recorded", file, ...rec })}\n`);
    return 0;
  }

  // --semantic-fallback-report：只读仪器（AC2 的查询面）。回答「语义兜底跑过几次、结果如何」——
  // join 新台账（尝试）+ 既有 .quay/gate-events.jsonl 的 actor=quay-fan-in-workflow complete 事件
  // （新台账建立【之前】的真实落地）。⛔ 不参与控制流、不写文件。stdout 单行 JSON。
  if (semanticFallbackReportFlag) {
    process.stdout.write(`${JSON.stringify(aggregateSemanticFallback(rootDir))}\n`);
    return 0;
  }

  // --write-scoped-gate-cache：worker 退出前跑绿 scoped 门后，机械写 (task, developSha, pass) 到
  // <root>/.quay/scoped-gate-cache.json（gap-worker-premerge-scoped-gate-cache 阶段 a 的机械写侧——
  // ⛔ 不靠 agent 手写 JSON）。stdout 单行 JSON，exit 0 = 已写 / 2 = 缺参（fail-closed）。
  if (writeScopedGateCacheFlag) {
    const task = tasks[0];
    if (!task || !scopedGateCacheDevelopSha) {
      console.error("worker-driver: --write-scoped-gate-cache requires --task <id> and --develop-sha <sha>");
      return 2;
    }
    const cacheFile = path.join(rootDir, ".quay", "scoped-gate-cache.json");
    writeScopedGateCache(cacheFile, scopedGateKey(task, scopedGateCacheDevelopSha));
    process.stdout.write(`${JSON.stringify({ event: "scoped-gate-cache-written", task, developSha: scopedGateCacheDevelopSha, cacheFile })}\n`);
    return 0;
  }

  // --prompt-compact-replay：PROMPT-COMPACT 的 A/B replay（只读生产载体 → 一个 artifact）。⛔ 不参与任何
  // 派发控制流、不写任何运行态；`--out` 缺省把 artifact 打到 stdout。exit 0 = 已读数。
  if (promptCompactReplayFlag) {
    const report = replayPromptCompaction({
      root: rootDir,
      firstLimit: Number.isFinite(promptCompactFirstSamples) ? promptCompactFirstSamples : undefined,
      retryLimit: Number.isFinite(promptCompactRetrySamples) ? promptCompactRetrySamples : undefined,
    });
    const json = JSON.stringify(report, null, 2) + "\n";
    if (promptCompactOut) {
      const outPath = path.resolve(promptCompactOut);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, json, "utf8");
      process.stdout.write(
        `${JSON.stringify({ event: "prompt-compact-replay", out: outPath, ...report.summary })}\n`,
      );
    } else {
      process.stdout.write(json);
    }
    return 0;
  }

  // --verify-run：worker 会话内验证入口（gap-worker-verify-condenser）。跑逐字相同的 scoped 门（argv =
  // scopedGateCommandFor）→ 绿则 green；红则解析失败文件、起 develop 基线树做 A/B 分类 → 写 verify-state
  // 供 --verify-rerun 读。stdout 单行 JSON；exit 0 = 已读数 / 2 = 缺参（fail-closed）。
  if (verifyRunFlag) {
    const task = tasks[0];
    if (!task || !mechWorktree) {
      console.error("worker-driver: --verify-run requires --task <id> and --worktree <path>");
      return 2;
    }
    const reading = await runVerify({ task, worktree: mechWorktree, root: rootDir });
    process.stdout.write(`${JSON.stringify({ event: "verify-run", ...reading })}\n`);
    return 0;
  }

  // --verify-rerun：只重跑 verify-run 落下的 must-fix 文件（`{files}` 整元素 splice）。must-fix 为空 ⇒
  // nothing-to-rerun；rerun_command 未声明 / 状态缺失 ⇒ not-evaluated 并退回完整 scoped 门（⛔ 不跳过验证）。
  // stdout 单行 JSON；exit 0 = 已读数 / 2 = 缺参（fail-closed）。
  if (verifyRerunFlag) {
    const task = tasks[0];
    if (!task || !mechWorktree) {
      console.error("worker-driver: --verify-rerun requires --task <id> and --worktree <path>");
      return 2;
    }
    const reading = await runVerifyRerun({ task, worktree: mechWorktree, root: rootDir });
    process.stdout.write(`${JSON.stringify({ event: "verify-rerun", ...reading })}\n`);
    return 0;
  }

  // --append-complete-gate-event：把 `complete` pass GateEvent 写进 <root>/.quay/gate-events.jsonl。
  // gap-complete-gateevent-coverage-has-a-residual-gap 的第二条落地路径（`plugin/workflows/
  // fan-in-execute.js` 的 flip 块，commit `tasks: 翻 <id> done（AC78 fan-in-execute workflow）`）此前
  // 直接 `sed -i` 翻 status 并 commit，⛔ 全文零 GateEvent ⇒ 该路径的每一次落地在生产载体上都不留痕
  // （09-04~09-14 实测：该路径 2/2 落地零事件，而机械 fan-in 路径 386/388 有事件）。本 verb 让该
  // workflow 用【同一个】appendCompleteGateEvent（gate-event-store 的 appendGateEvent，⛔ 不手搓 JSON），
  // 与 `--mechanical-fan-in` 的 9.4b 写侧同源。stdout 单行 JSON；exit 0 = 已写 / 2 = 缺参（fail-closed）。
  if (appendCompleteGateEventFlag) {
    const task = tasks[0];
    if (!task) {
      console.error("worker-driver: --append-complete-gate-event requires --task <id>");
      return 2;
    }
    const r = await appendCompleteGateEvent(rootDir, task, appendCompleteActor ?? "quay-fan-in-workflow");
    process.stdout.write(`${JSON.stringify({ event: "complete-gate-event-appended", task, ok: r.ok, reason: r.reason })}\n`);
    return r.ok ? 0 : 2;
  }

  // ⛔ 本文件【不再】自带 serveControlPlane 调用点（GOAL-017/AC-252，SPEC §7 阶段 A1）：控制面已上收进
  // Layer 0——每个 kind 的 supervisor（driver-runtime.ts runSupervisor）起一个，六个 kind 全部从共享骨架
  // 获得入站控制面（⛔ 不是六个 kind 各自直调）。旧 `--serve` flag 一并删除，⛔ 不留「解析了但没人消费」
  // 的死 flag（硬规则 3b）；控制面入口在 Layer 0，不在本 kind 的 argv 面。

  const outcomeFile = outcomePath ? path.resolve(outcomePath) : path.join(rootDir, WORKER_OUTCOME_REL);
  const timeoutMs = parseTimeoutMs(timeoutRaw);
  const intervalMs = parseIntervalMs(intervalRaw, rootDir);
  const reconcileMs = parseReconcileIntervalSecs(reconcileRaw, rootDir);
  const maxRetries = parseMaxRetries(maxRetriesRaw);
  // 快速死亡退避配置（gap-worker-driver-selector-api-error-no-backoff）：四个机制旋钮经 --quick-death-ms /
  // --backoff-base-ms / --backoff-max-ms / --backoff-threshold 覆盖；退避上限复用 maxRetries。
  const backoffCfg: QuickDeathBackoffConfig = {
    quickDeathMs: parseQuickDeathMs(quickDeathMsRaw),
    backoffThreshold: parseBackoffThreshold(backoffThresholdRaw),
    baseBackoffMs: parseBackoffBaseMs(backoffBaseMsRaw),
    maxBackoffMs: parseBackoffMaxMs(backoffMaxMsRaw),
  };

  // 阶段 4（AC129）：无 --task ⇒ 常驻选择环（不再报错退出）。--task 显式批量派发路径不变。
  if (tasks.length === 0) {
    const cap = resolveConcurrency(concurrency, 0, driverCap(rootDir, "worker"));
    return runResidentLoop({
      rootDir,
      cap,
      timeoutMs,
      workerCmdOpts: { prefix: workerCmd ?? null, exact: workerCmdExact ?? null },
      selectorArgv: selectorCmd ? splitArgs(selectorCmd) : null,
      readyPoolArgv: readyPoolCmd ? splitArgs(readyPoolCmd) : null,
      resourceGateArgv: resourceGateCmd ? splitArgs(resourceGateCmd) : null,
      outcomeFile,
      runId,
      runPrefix: runId || `fm-${Date.now()}`,
      json,
      pidFile,
      livenessCmd: livenessCmd ? splitArgs(livenessCmd) : null,
      intervalMs,
      reconcileMs,
      maxRetries,
      backoffCfg,
      // 缺省 polling（生产默认）——见 docs/analysis/event-dispatch-replay.json 的 switch 读数。
      dispatchWakeMode: parseDispatchWakeMode(dispatchWakeModeRaw),
      dispatchWakeDebounceMs: parseDispatchWakeDebounceMs(dispatchWakeDebounceRaw),
    });
  }

  const resolved = resolveRun({ tasks, reason, workerCmd, workerCmdExact, root: rootDir, runId, nowMs: Date.now() });
  if (resolved.error) {
    console.error(`worker-driver: ${resolved.error}`);
    return 2;
  }
  const { taskIds, selectorReason, runPrefix, workerCmdOpts } = resolved;
  const cap = resolveConcurrency(concurrency, taskIds.length, driverCap(rootDir, "worker"));

  // 主检出脏状态观察（阶段 2 ③，gap-worker-driver-stashifdirty-stashes-others-uncommitted）：⛔ 不 stash
  // 共享主检出（脏改动属他人）。stash 事件仍发射供观测（stashed=false + files 列出脏文件）。非 git no-op。
  const stash = stashIfDirty(rootDir);
  if (json) {
    process.stdout.write(
      `${JSON.stringify({ event: "stash", stashed: stash.stashed, files: stash.files, error: stash.error })}\n`,
    );
  }

  // 并发调度（阶段 2 ①）：最多 cap 个同时存活。经典 worker-pool——cap 个 dispatcher，每个从共享
  // 游标拉下一个任务跑，一个结束立即补下一个；在飞 = 当前活子进程数（runTask 里直接量增减）。
  const results: WorkerRunResult[] = new Array(taskIds.length);
  let next = 0;
  let inFlight = 0;

  const runTask = async (idx: number): Promise<void> => {
    const taskId = taskIds[idx];
    const runIdForTask = runId ?? `${runPrefix}-${taskId}`;
    // 阶段 3 halt 闸（AC1）：spawn 前逐任务读控制态；halted ⇒ 记 not-dispatched 并跳过，
    // ⛔ 不杀在飞（已 spawn 的 worker 完全不受影响——闸只在【新】spawn 前生效）。
    if (isHalted(rootDir)) {
      const haltedOutcome = computeHaltedOutcome({
        task: taskId, selectorReason, runId: runIdForTask, nowMs: Date.now(), inFlightCount: inFlight,
      });
      appendOutcomeToFile(outcomeFile, haltedOutcome);
      if (json) process.stdout.write(`${JSON.stringify({ event: "worker-skipped", task: taskId, ...haltedOutcome })}\n`);
      results[idx] = { taskId, outcome: haltedOutcome, exitCode: 0 };
      return;
    }
    inFlight += 1;
    const { argv, source: argvSource } = workerArgvForTaskWithSource(taskId, rootDir, workerCmdOpts);
    const r = await runOneWorker({
      taskId, selectorReason, runId: runIdForTask, workerArgv: argv, rootDir, outcomeFile,
      timeoutMs, inFlightCount: inFlight, json, pidFile,
      injectSessionId: workerCmdOpts.exact == null,
      argvSource,
    });
    inFlight -= 1;
    results[idx] = r;
  };

  const dispatchers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(cap, taskIds.length); i++) {
    dispatchers.push((async () => {
      while (true) {
        const idx = next;
        if (idx >= taskIds.length) return;
        next += 1;
        await runTask(idx);
      }
    })());
  }
  await Promise.all(dispatchers);

  // 退出码 = 首个非零 worker 退出码（按任务顺序）；全部 completed ⇒ 0。
  const bad = results.find((r) => r && r.exitCode !== 0);
  return bad ? bad.exitCode : 0;
}

// Direct entry guard (gate-script-base convention)：仅当本文件是入口时跑 main()。
if (isDirectEntry(import.meta, undefined, "worker-driver")) {
  main(process.argv).then((code) => {
    process.exitCode = code;
  });
}

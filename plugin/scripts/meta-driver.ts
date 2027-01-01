#!/usr/bin/env node
// @instrument "Are the active goals' declared criteria actually passing — and when a criterion's real
//   verdict disagrees with the record, does anything notice and propose a correction?"
//
// meta-driver.ts — 机制演进的观测/提案例程（SPEC-capability-planes §12.2 提名管线的第一片实现）。
//
// PROBLEM（实测，2026-09-06）：`goal-store.ts gate <id>` 已经实现了「跑 criterion → 写 GateEvent →
// 把 evidence{at,verdict,reading} 回写记录」的完整机械半，而 `.quay/gate-events.jsonl` 里
// `"gate":"goal"` 事件数 = **0**——它从未被调用过一次。于是 goal store 建立当天即漂移：AC-170 /
// AC-173 的 criterion 实跑是 PASS，记录却仍是 active 未翻转。**缺的不是机制，是轮子**（同
// memory define-correct-mechanism-not-patch：正解入口已存在且零调用者 ⇒ 接线，不是再造一个）。
//
// 同期实测的第二个量：人在 3 天内手写 ScheduleWakeup 自循环做同类监测 **37 轮**（fan-in 收敛 24 +
// 「推进 GOAL-001」11 + 单任务盯梢 2，间隔 ~20min），prompt 正文里逐字抄着「每轮机械读取…」——
// 即本文件要取代的那个「自带私有常驻 + 私有状态」的手工机制（SPEC §8「取代」类判准逐字命中）。
//
// 形态（ADR-033 的分工，与 pool-quality-judge 同构）：
//   机械半（本文件，零 LLM）：枚举 active goal 的 AC → 逐条真跑 `goal-store.ts gate <id>` →
//                              机械算出 divergence 三类 → 出读数。
//   语义半（plugin/probes/meta-driver.md，短命 claude -p）：只对读数做「这意味着什么/该提什么案」，
//                              ⛔ 不自己采证、⛔ 不执行、⛔ 不翻状态。
//
// 抗漂移靠结构而非提示词：①每轮全新短命上下文；②读数由脚本预算好，LLM 不自采证；③输出是约定
// JSON，解析不了 ⇒ not-evaluated（⛔ 绝不静默当合格，硬规则 3b）；④行为规格是版本化的 probe 文件；
// ⑤每轮追加 Fact 到载体 ⇒ 它的沉默可被检测。
//
// 自动/提案的界线**按动作类别与可逆性划，不按自评信心**（自评信心结构上不可取假，硬规则 4）：
//   自动：跑 criterion、写 evidence/GateEvent（`goal-store gate` 自带）、写读数与 Fact、写 draft 提案
//         （draft 记录构造上惰性——写下它不会让任何事发生，安全性来自构造而非纪律）。
//   ⛔ 提案（要人确认）：激活 goal（draft→active，SPEC-goal-mechanism 裁定 3 保留给人）、翻任何状态、
//         新建/退役/合并机制、改闸的判据、改它自己的 probe 规格。
//
// 节制复用既有机件，不另造：`routine-file-gate.ts` 的三闸（quality 证据正则 / dedup findingKey /
// rate K=3）——它此前零调用者，本文件是它的第一个消费者。
//
// Usage:
//   node --experimental-strip-types plugin/scripts/meta-driver.ts [--root <dir>] [--once]
//        [--no-llm] [--focus "<steer>"] [--k N] [--json]
// Exit: 0 = 轮跑完（含 not-evaluated）; 1 = 轮失败（failed fact）; 2 = usage。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
// `.quay/config.yml` 的读取复用既有依赖（同 goal-store.ts / goal-driver.ts 的 `yaml`，⛔ 不手搓 parser）。
import { parse as YAML } from "yaml";
import { launchArgv, runAsync, isRunAsyncAborted, ts, aliveness, carrierStats, KNOWN_KINDS, resolveQuayCodeRoot, resolveKernelPluginRoot, goalDriverChildTimeoutMs, GOAL_STORE_SIGTERM_GRACE_MS, STOPPED_MID_ROUND, readReportRepairReading, type Fact, type RoutineSpec, type RoutineRunContext, type ReportRepairMetaReading } from "./driver-runtime.ts";
// 轮终态读数（gap-meta-lastroundoutcome）：分类谓词 + 尾部窗口读取的唯一实现在 Layer 0 载体读数里，
// ⛔ 不在这里再写一份「什么是失败轮」（硬规则 5b）。直接 import 该模块（它只依赖 driver-kinds 数据表，
// 不 import driver-runtime ⇒ 不构成环）。
import { driverRoundTerminalReading, readTailRecords, TAIL_WINDOW_BYTES, TAIL_WINDOW_MAX_BYTES, type RoundOutcome } from "./driver-carrier-readings.ts";
// 【AC 记录权威面】`goal/<goal>` 上是否有比 landed 更新、尚未并入的 AC 记录（task
// gap-meta-filegoalbranchunmergedtask）。⛔ 本文件不得 import goal-driver.ts：goal-driver 顶部
// import 本文件的 goalStoreArgv / gateCriterion ⇒ 那条反向边成环。读数住在叶子模块，两侧共用一份实现
// （硬规则 5b：不在这里重写一份「哪一边更新」的比较）。
import { acRecordAuthority, readGoalBranchAcRecordIndex, acRecordStateFields, type GoalBranchRecordIndex } from "./goal-record-authority.ts";
// quay CLI 入口解析的单一入口（`resolveCliInvocation`）——goal 动词现在经 quay CLI 跑（见
// goalStoreArgv 的注释），布局知识留在那一个函数里，⛔ 不在本文件第二次拼 `packages/quay/…`。
import { resolveCliInvocation } from "./start-drivers.ts";
import { runResidentQualityGateLoop, computeRoundRecord, ROUTINE_WATCHDOG_MS_DEFAULT } from "./quality-gate-driver.ts";
import { readProbeSpec } from "./read-probe-spec.ts";
import { gateFinding, findingKey, DEFAULT_RATE, countRecentFilings, routineQuotaDecision, BoardKeys, type BoardKeyOwner } from "./routine-file-gate.ts";
// 载体相对路径的单一真相源（⛔ 不在此处硬写字面量「.quay/routine-findings.jsonl」——那会制造第二份
// 定义，本文件读的全局窗口合计必须与 probe-routine.ts 写的是同一个文件；硬规则 5b）。
import { ROUTINE_FINDINGS_REL } from "./probe-routine.ts";
// 停放读数（gap-meta-scanparkingboard）：`.quay/needs-human-parking-recheck.json` 的**第一个消费者**。
// 生产方是 promotion-driver（每轮 `scanParkingBoard` → `writeParkingReading`），而本文件的
// collectReadings 从不读它 ⇒ 「解停条件已成立而任务仍 PARKED」这个读数没有消费者：任务被派发池
// 排除（永不翻 done）、依赖它的 todo 被 judgeDeps 无限期饿死（GOAL-914 的 AC-939 链就是这么卡住的）。
// ⛔ 不在这里重写探测器、也不重拼载体路径：路径与扫描回退都取自同一个模块（硬规则 5b）。
import {
  PARKING_READING_REL,
  scanParkingBoard,
  type ParkedUnparkEntry,
  type ParkedUnparkState,
  type ParkingRecheck,
  type ParkingState,
} from "./needs-human-parking-recheck.ts";
import { isDirectEntry } from "./gate-script-base.ts";
// 停机请求者的取值规则（单一实现，goal 环的 `value.stop.by` 用同一份）：见 `driver-shared.ts`。
import { stopReasonBy } from "./driver-shared.ts";
// 状态载体的原子写只有一份实现（kernel `writeJsonAtomic`，tmp + renameSync）。本文件的 `writeState`
// 曾是**裸 writeFileSync**（O_TRUNC 后写 ⇒ 并发读者可观测到零长度/半写，与「文件不存在」同形），
// 而 red-window-triage / runner-state-write 的同类 helper 早已委托 kernel —— 一处行为三个实现
// （.quay/routine-findings.jsonl finding `write-state-atomic-split`，routine semantic-dedup-scan，2026-10-25）。
import { writeJsonAtomic } from "./write-json-atomic.ts";
// ⛔ 必须 import，不能只靠下面的 re-export：`export { x } from "..."` 只绑定导出表、不在本模块作用域
// 绑定 x，本文件内裸调用会 ReferenceError（gap-meta-driver-snapshot-tracked-changes-reference-error）。
import { snapshotTrackedChanges, attributeProbeWriteViolations } from "./probe-write-guard.ts";
// AC155（gap-drivers-yml-interval-not-honored-for-routine-kinds）：轮询间隔的单一真相源——
// drivers.yml 经 driver-config 加载，⛔ 不在本文件另写一份字面量（goal/quality/outer 同款接法）。
// routineGlobalCeiling 同属该配置面：driveItems 的真实全局天花板从这里读（本任务新增）。
// routineWindowMs 亦同（gap-routine-quota-window-ms-parsed-but-inert）：rate 窗口从 drivers.yml
// `routine_quota.window_ms` 读，⛔ 不再引用孤儿常量 FILING_WINDOW_MS（它曾让 window_ms 改了没用）。
// DRIVERS_CONFIG_REL 亦同源：`listGoalRecords` 的 wall-clock 上限按 drivers.yml
// `kinds.goal.list_timeout_ms` 派生（gap-goal-driver-filing-ledger 的读面半边），读的必须是
// `loadDriverConfig` 的同一个文件——⛔ 此处不另拼一份 `plugin/scripts/drivers.yml` 字面量（硬规则 5b）。
import { defaultDriverConfig, loadDriverConfig, routineGlobalCeiling, routineWindowMs, DRIVERS_CONFIG_REL } from "./driver-config.ts";
// stripEvidenceTimestamp 的单一真相源在 Core（goal-store）——本文件与 goal-store 的提交决策
// 必须用同一判据「什么算实质变化」（gap-goal-gate-timestamp-commit-flood），⛔ 不各写一份。
// meta 记录是第五种 store kind（gap-meta-records-should-be-a-first-class-store-kind-not-a-task-label）：
// 寄给 meta-driver 的消息是 META 记录（不是 task 标签），答复内嵌在同一条记录上。
//
// ⚠️ 两个核心符号都经 Layer 0（driver-runtime 的 Core 导入面）取，⛔ 不在此处直接写 Core 源码树的
// import 字面量：「Core 的源码树在哪」是布局知识，唯一落点是 Layer 0（AC-262 判据按源文本扫本文件，
// 正是要求这一点；它仍会被 coreSrcAliasPlugin 内联进 dist bundle ⇒ 出厂形态保持自包含）。
import { stripEvidenceTimestamp, createMetaStore } from "./driver-runtime.ts";
// 覆盖段抽取的单一真相源在 dispatch-preference-check.ts——本文件读 meta-driver-focus.md 的覆盖段
// 必须用同一段标题（OVERRIDE_SECTION）与同一抽取逻辑（extractSectionContent），⛔ 不各写一份
// （硬规则 5b：同一原则在第二个载体上的适用点必须复用同一判据，否则标题漂移会让检查器与本文件各说各话）。
import { extractSectionContent, OVERRIDE_SECTION } from "./dispatch-preference-check.ts";
// 正则转义的单一真相源（同 24 个 plugin/scripts 消费者）——下面的 nextSequenceId 由字面前缀拼正则，
// ⛔ 不在此处内联第二份 escaper（那正是本任务要消掉的重复的同类）。
import { escapeRegExp } from "./regex-escape.ts";
// path 规范化（realpath 优先、失败回落 path.resolve）的单一实现 —— ⛔ 不在此处内联第二份
// （tasks/gap-routine-semantic-dedup-scan-normalize-path-triple）。
import { realpathOrResolve } from "./fs-path.ts";
// 逐行流式读取的单一实现 —— `readRoundCarrier` 用它读 2.2 GB 的轮载体（整文件 readFileSync 会在
// V8 最大字符串长度 0x1fffffe8 处抛 ERR_STRING_TOO_LONG）。⛔ 不在本文件再写一份逐行读取器
// （gap-meta-readmetacarrier DoD：不新建并行机制；`streamLines` 来自
// gap-prod-data-audit-whole-file-read-crashes-on-carrier-over-v8-string-limit 已落地的机制）。
import { streamLines } from "./prod-data-audit.ts";
// tasks/*.md 的 frontmatter 解析与 `goal_ac` 投影的单一真相源 —— ⛔ 不在本文件再写一份正则/解析
// （本文件此前的手写 `status:` 正则只服务 findOwningTasks；goal_ac 是【顶层标量】，由 canonical
//  parser 读，缺值/空值 ⇒ null 的语义由 task-schema 定义，硬规则 5b）。
import { parseFrontmatterCompletely, frontmatterGoalAc, frontmatterDependsOn, readTaskStatusAtRef } from "./task-schema.ts";
// 依赖判定的【单一核】（gap-meta-goalactasks）：`judgeDeps` 是 done/superseded/blocking 三值判定的
// 唯一实现（ready-pool-check depsReadinessFor、slot-refill、portfolio-choice、本文件共用）。
// ⛔ 本文件不再写一份「逐个 dep 查 status !== done」的循环——那正是本任务要消除的第二种判定。
import { judgeDeps, scanOngoingTakeDevelopRefusal } from "./driver-filters.ts";
// 停放判定（`**PARKED**` 行首标记）的【单一实现】——`isParked` 就是派发池排除用的那一个判官
// （`ready-pool-check.ts`，含 code-span/fence 掩码：引用标记 ≠ 打上标记）。
// ⛔ 本文件不再写第二份 `**PARKED**` 正则：`collectGoalAcTasks` 报出的「还有人在办吗」必须与
// 派发池的回答同源，否则同一个载体在两处会得到相反结论（gap-meta-handlerkindfor）。
// 该模块已在本文件的 transitive import 图里（本文件 import 的 `needs-human-parking-recheck.ts`
// 自己 import 它）⇒ 不引入新的模块边、也没有新环。
import { isParked } from "./ready-pool-check.ts";
// 中位数与最近秩分位数的【单一实现】—— ⛔ 不在此处内联第二份。两份 SSOT 检查器按【声明位置】
// 判定（`plugin/test/median-ssot.test.mjs` ②、`plugin/test/dist-stats-ssot.test.mjs` ⑧b）：本文件
// 曾为 finding 重放各写了一份局部的 median 与 p95 索引算术，两者都让 SSOT 判据变红。
// ⚠️ 这条注释也不能写出那份索引字面量——检查器是文本扫描，散文同样命中（硬规则 2 的反面镜像）。
import { median } from "./median.ts";
import { nearestRankIndex } from "./dist-stats.ts";
// `createHash("sha256").update(...).digest("hex")` 的单一实现（finding `B1`：七份同体包装）——
// ⛔ 本任务不再加第八份，finding 身份散列直接用叶子。
import { sha256OfString } from "./sha256.ts";

// ── 机械半的分簇兄弟模块（2026-12-18 从本文件逐字切出；本文件只再导出，公开面逐键不变）──────────
// 切出的是**依赖闭包自足**的簇（tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines 的处置）。这里 import 的是
// 本文件**自己还要用**的那些名字；只作类型的必须带 type 前缀——--experimental-strip-types 只按语法
// 删类型，写成值导入会让运行期去链接一个不存在的导出。
import {
  ROUND_CARRIER_REL, computeDivergenceRecurrence, divergenceKey, extractJudgeRounds,
  readMetaCarrier, readRoundCarrier,
} from "./meta-round-carrier.ts";
import { GOAL_ROUND_CARRIER_REL, deriveGoalCarrierSignals } from "./meta-timeseries-signals.ts";
import {
  collectParkingReadings, readingsDigestPartsForParking, type ParkingRoundReading,
} from "./meta-parking-readings.ts";
import {
  collectDriverReadings, collectInertCheckers, collectSyncHealth,
  type DriverReading, type InertCheckersReading, type OngoingTakeDevelopRefusalReading, type SyncHealth,
} from "./meta-mechanism-eco-readings.ts";
import {
  deriveGoalOutcomeDisposition, draftGoalPendingAdjudications, extractRoutedDispositionDecisions,
  readingsDigestPartsForGoalOutcomeDisposition,
  type GoalOutcomeDispositionMetaReading, type PendingAdjudication,
} from "./meta-goal-outcome-disposition.ts";


/** 机械 spawn 的超时（跑一条 criterion）。⛔ LLM 派发不设有限超时——成本结构未测出前不设阈值
 *  （硬规则 4 推论一；同 quality-gate-driver 的 judgeTimeoutMs=Infinity 裁定）。 */
export const CRITERION_TIMEOUT_MS = 120_000;

/** 人工转向通道文件（orchestration/meta-driver-focus.md）——常驻 meta-driver 每轮读其覆盖段。
 *  与 orchestration/dispatch-preference.md 同源：git 可见、每轮读（非启动时读）、三段式、
 *  由 dispatch-preference-check.ts --file 强制结构（tasks/gap-meta-driver-no-steering-channel-focus-unreachable）。 */
export const META_FOCUS_FILE_REL = "orchestration/meta-driver-focus.md";

/** 读人工转向通道的覆盖段内容（每轮调用，⛔ 非启动时读一次——改文件即刻生效，无需重启常驻驱动）。
 *  文件缺失 / 覆盖段解析不出 / 内容空 ⇒ null（= 人没给方向）。返回覆盖段全文（trim 后）。
 *  ⛔ 覆盖段内容可能是「暂无方向」的注记——它是【人编辑才变】的量，进摘要（readingsDigest）正是
 *  它该有的行为（变了 ⇒ 判读一次），与 staleSecs/记录数那些【每轮都变】的量相反（后者进摘要会让
 *  变化检测闸恒为真）。 */
export function readFocusFile(root: string): string | null {
  try {
    const text = fs.readFileSync(path.join(root, META_FOCUS_FILE_REL), "utf8");
    const section = extractSectionContent(text, OVERRIDE_SECTION);
    if (!section) return null;
    const content = section.content.trim();
    return content.length > 0 ? content : null;
  } catch {
    // 文件不存在 / 读不到 ⇒ 无方向。⛔ 不抛——缺文件就是「人没给方向」，不是致命错误。
    return null;
  }
}

/** 一条 AC 的本轮读数。verdict 来自真跑，不是记录自述。 */
export interface CriterionReading {
  id: string;
  title: string | null;
  goal: string | null;
  status: string;
  criterion: string | null;
  verdict: "pass" | "fail" | "not-evaluated";
  reason: string;
  /** WHY a `not-evaluated` is not-evaluated — mirroring goal-driver.ts's gateCriterion so the two
   *  driver readouts name the same causes: "spawn" (the child was killed / could not start — the
   *  75 000ms outer bound lands here), "usage" (exit 2), "unreadable" (non-JSON stdout), or the
   *  goal-store's OWN cause (e.g. "timeout", "capability", "declared"). `null` when the verdict is
   *  definitive (pass/fail) or the store did not name a cause.
   *  (tasks/gap-meta-goaldriverchildtimeoutms — without this, "not-evaluated" was a dead end: the
   *  2026-10-21 autoDrive task could only say "not-evaluated" and invented the rest. A reading that
   *  cannot say WHY it is not measurable cannot be routed OR refuted.) */
  cause: string | null;
  /** 本 AC 声明自己取代哪些旧 AC（store 的 `supersedes` 投影）。⛔ 这是【声明】不是【处置】——
   *  本 driver 写的是 draft 提案，而 goal-store 的处置分支只在**声明记录已生效**
   *  （`active`/`achieved`）时触发（gap-goal-supersede-mirror-and-gate-population），draft 不触发
   *  ⇒ 本 driver 的写入不会翻转任何 AC 的 status。淘汰旧 AC 仍是人/晋升动作的结果。
   *  `collectReadings` 总是填它；undefined = 【调用方没提供关系数据】，⛔ 不等于「没有关系」
   *  （硬规则 3b：读不懂不得与「合格」同形——所以这里不用 `[]` 冒充「已查且为空」）。 */
  supersedes?: string[];
  /** 谁声明取代本 AC（store 的 `superseded-by` 投影）。⚠️ 实测存在【单向漂移】：AC-938 写了
   *  `supersedes: ["AC-934"]` 而 AC-934 的 `supersededBy` 为空——所以第五类判定取两向【并集】，
   *  并在 reason 里带 `direction:one-way` 让漂移本身可见（⛔ 不静默当成「没有关系」）。 */
  supersededBy?: string[];
  /** 【AC 记录权威面】`goal/<goal>` 上是否存在比 landed 更新、且尚未并入的记录（形如一条已修好的
   *  criterion）。字段形状由 `goal-record-authority.ts` 的 `acRecordStateFields` 单一给出（与
   *  goal-driver 的 criteria 读数同一份实现，⛔ 不各写一份）。
   *
   *  为什么 meta-driver 也需要它（task gap-meta-filegoalbranchunmergedtask）：本 driver 自己重跑
   *  每条判据，而判据的文本是 **landed** 的那一份 ⇒ 一条「分支上已修好、landed 仍是坏的」AC 在本
   *  读数里只表现为「判据跑不动」，语义半每轮据此重新推导出同一句「重写记录」；而真正的阻塞动作是
   *  **把那条分支并入**。缺键 = landed 与分支一致（或无分支面），⛔ 与 `not-evaluated`（读不出）不同形。 */
  recordState?: "record-behind-branch" | "not-evaluated";
  /** `recordState === "not-evaluated"` 时的成因（枚举，⛔ 不折成布尔）。 */
  recordStateCause?: string;
  /** `recordState === "record-behind-branch"` 时的直接读数：分支名、文件、两侧 blob 与最后改动时刻。 */
  recordBehindBranch?: {
    branch: string | null;
    file: string | null;
    landedBlob?: string;
    branchBlob?: string;
    landedChangedAtMs?: number;
    branchChangedAtMs?: number;
  };
}

/** 机械算出的六类偏离（criterion 的真值 vs 记录的自述，外加一条：已承诺而判据不过）。
 *  ⛔ `not-evaluated` is its OWN kind, never folded into pass/fail (hard rule 3b: "could not
 *  measure" and "is false" are different values). It exists so a standing unmeasured AC is
 *  ESCALATED instead of being silently absent from every divergence list
 *  (tasks/gap-meta-goaldriverchildtimeoutms: the 2026-10-21T04:08:39Z meta reading was
 *  `not-evaluated` and produced NO divergence — no handler was ever told it could not be measured). */
export type DivergenceKind =
  | "pass-but-unflipped"
  | "achieved-but-failing"
  | "no-criterion"
  | "not-evaluated"
  /** 第五类（tasks/gap-ac940-exit-condition-contradiction）：一条已 `achieved` 的 AC，被【它自己声明的
   *  替代者】反证——替代者存在且尚未 `achieved`。前四类逐条只看【单条】AC 的 status×verdict，
   *  结构上表达不了「跨 AC」的矛盾，于是 AC-934（achieved）∧ AC-938（active，声明取代它）这个组合
   *  在每轮 `readings.divergences` 里都是隐形的（实测：2026-11-06 判据 exit 1，divergences 为空）。
   *
   *  ⚠️ 误报纪律（⛔ 别把这条变成每轮都在的噪声）：`supersedes` 关系本身【不等于】矛盾——
   *  「替代者尚未达成」在一个正常重构窗口里同样成立。本类只声明【读数】（谁声明取代谁、双方此刻
   *  各自的状态），是否良性由语义半判定。确定性逃逸口有两条：让替代者达成，或把旧 AC 退役成
   *  `superseded`（那时它已不在承诺态，本类只对 `achieved` 触发）。 */
  | "achieved-but-superseder-unmet"
  /** 第六类（tasks/gap-meta-active-but-failing）：一条已承诺（`active`）的 AC，其判据【此刻为假】。
   *
   *  缺陷原样：本函数的每个分支都是「某一对 status×verdict」，而 `active` ∧ `fail` 这一对——
   *  即一个【尚未兑现的承诺，且兑现它的判据此刻不过】——恰好落在所有分支之外：承诺态过滤放它进来、
   *  `pass` 分支与 `achieved` 分支都只匹配各自的 status、`not-evaluated` 又不适用 ⇒ 静默穿透，
   *  `divergences` 里什么都不留。实测 2026-11-08T10:45:02Z：AC-936（唯一活跃 goal 里唯一未达成的
   *  AC）已在 `timeSeries` 上连续 290 轮 `fail`（crossed:true），而当轮 `divergences` 是 `[]`。
   *
   *  ⛔ 不并进 `achieved-but-failing`：那边的记录在【自述已兑现】，与判据矛盾；这边记录没撒谎
   *  （active 而判据不过本来就是一回事），所以它不是「不一致」，是【承诺未兑现】。给它独立 kind
   *  的用处正在于可路由：`handler` 那一维只按 kind 查表，没有 kind 就没有处理者三态。
   *  ⛔ 也不是 `not-evaluated`：那条是「没测成」（仪器读数），这条是「测了、结果是否」——
   *  硬规则 3b：两者不同形，混用会把「量出来了、没兑现」伪装成「量不出来」。 */
  | "active-but-failing";

/** 处理者的三态 + 「读不出」+「停在人手上」。⛔ 读不懂 ≠ 不存在 ≠ 停在人手上：三者处置相反
 *  （硬规则 3b）。「不存在」是【确实没有处理者】（escalate），「读不出」是【读了但没读到】
 *  （不得 escalate），「停在人手上」是【处理者是人、对象是一条具名的 needs-human 载体】
 *  （不得报成「没人管」，也不得重复立一条同样的任务）。
 *  `parked` 的第二个来源（gap-meta-handlerdependencyblock）：载体**自己声明的依赖未满足** ⇒ 它今天
 *  不在派发池里，处理者动不了它，而对象（载体）与卡因（前置 id）都具名。两种来源都读成 `parked`，
 *  由 `carrier` 的字段区分（`status`+`blockingDeps` vs 只有 `status: needs-human`）——⛔ 不新增第四个
 *  状态值：probe 的处置（「点名对象、别重复立案、别当瞬态窗口沉默」）对两者相同。 */
export type DivergenceHandlerState = "healthy" | "stalled" | "absent" | "unreadable" | "parked";

/** 一条偏离的处理者信息（机械可算，由 drivers 读数派生，⛔ 非语义判断）。
 *  kind = 处理者标识（driver kind，或 "none"）；state = 三态 + unreadable + parked。
 *  `taskId`：当处理者是 worker 流水线、且**由 `goal_ac` 链接**证实（不是猜）时，带上那条在办任务
 *  ——stalled 时 probe 需要点名的是它（⛔ 不是「AC 没人管」这种无对象结论）。
 *  `carrier`：处理者是人时点名**对象**——`goal_ac` 载体停在 `needs-human` ⇒ 那条任务
 *  （gap-meta-handlerstatefor）；目标级待裁定 ⇒ 那条 draft GOAL（gap-meta-handlerkindfor-2）。
 *  ⛔ 不写 `taskId`：那是 worker 流水线的对象，写成它会把「人在等裁定」说成「worker 在办」
 *  （硬规则 3b 的同一类误读，换了个方向）。 */
export interface DivergenceHandler {
  kind: string;
  state: DivergenceHandlerState;
  taskId?: string;
  carrier?: DivergenceHandlerCarrier;
}

/** 把一条 AC 停在非在办状态的**那条载体**，由机械读数派生（⛔ 不是语义判断）。三种形态各带自有
 *  字段（同一 `carrier` 字段、三个来源；⛔ 不造第二个顶层字段，probe 只需看「carrier 点名了什么」）：
 *  · `{taskId, status}`——`goal_ac` 链接的载体停在 `status: needs-human`（gap-meta-handlerstatefor）；
 *    对象是那条任务，status 是它的状态。
 *  · `{draftGoalId, subjectGoal}`——本轮 store 里有 `status: draft` 的 GOAL 正由人裁定**这个 goal**
 *    （`subjectGoal` = 被裁的 goal，`draftGoalId` = 那条 draft；gap-meta-handlerkindfor-2）；对象是
 *    那条 draft GOAL。两条都只认**记录下来的字段**，⛔ 不从标题/散文抽 id。
 *  · `{taskId, status, blockingDeps}`——载体自己在 `todo`/`ready`、未被 body-PARKED，但**它声明的
 *    依赖里有未满足的**（`blockingDeps` 非空，取准入判官的同一份三值判定）⇒ 今天不可派发
 *    （gap-meta-handlerdependencyblock）。第三个字段非空即此形态 ⇒ 它同时回答了「卡在哪」：
 *    ⛔ 不再允许 probe 写「无法判断为何没被选中」。 */
export interface DivergenceHandlerCarrier {
  /** needs-human 任务载体的 id（与 `status` 同现）。 */
  taskId?: string;
  /** 该任务的 status（`needs-human`，或依赖未满足时的 `todo`/`ready`；原样带出，⛔ 不在这里二次判定）。 */
  status?: string;
  /** 目标级待裁定的 draft GOAL id（与 `subjectGoal` 同现）。 */
  draftGoalId?: string;
  /** 那条 draft GOAL 要裁的 goal（本 AC 的所属 goal）——两侧都是具名对象，probe 可直接点名。 */
  subjectGoal?: string;
  /** 该载体**自己声明的** `depends_on` 里仍未满足、因而把它挡在派发池外的 id 集
   *  （`GoalAcTaskLink.blockingDeps` 的原样投影，⛔ 不在这里重新判依赖）。非空 ⇒ 本 carrier 是
   *  「依赖未满足」形态；缺失/空 ⇒ 不是这个来源（needs-human 形态没有它）。
   *  ⚠️ 它名的是**前置**，不是「处理者是人」：一条等的只是另一个普通任务落地的载体也有它——
   *  所以 probe 读 `parked` 时按 `blockingDeps` 里那几条去说，⛔ 别一律说成「等人裁定」。 */
  blockingDeps?: string[];
}

export interface Divergence {
  id: string;
  kind: DivergenceKind;
  status: string;
  verdict: string;
  reason: string;
  /** 【处理者】谁该消解这条偏离、它此刻在什么状态。由 drivers 读数机械派生（⛔ 不是布尔、
   *  不是总数）：kind = 处理者标识；state = healthy/stalled/absent/unreadable。这是正确的分类轴——
   *  同一条 pass-but-unflipped 在 goal-driver 活着时是正常时延窗口，在它停摆时是唯一值得报的事
   *  （且该报的对象不是 AC 而是 goal-driver）。 */
  handler?: DivergenceHandler;
  /** 【重复计数】已连续多少轮产生同一 (id, kind) 的建议——从它自己的载体
   *  `.quay/meta-driver-round.jsonl` 机械算出，⛔ 不进 readingsDigest：它每轮都可能 +1，
   *  进了会让摘要恒不相等、变化检测闸失效（硬规则 4 推论一，同 staleSecs/记录数的道理）。
   *  0 = 本轮首次，或载体里无此键（无历史）。这是【算术】不是判断——判断留给语义半。
   *  `null` = **未评估**（载体读不懂，见 recurrenceEvaluated）——⛔ 与 0（本轮首次）同形。 */
  repeatCount?: number | null;
  /** 上次同一 (id, kind) 建议的 recommendation 原文（无历史 ⇒ null）。逐条带原文，
   *  ⛔ 不只给一个总数（SPEC §5.3：不枚举对象、零指引价值）。 */
  lastRecommendation?: string | null;
  /** 重复计数这一维**是否被评估过**（硬规则 3b）：false ⇔ 载体读不懂 ⇒ repeatCount=null。
   *  ⛔ 不是布尔化的「有/没有历史」——那是 repeatCount=0 的语义，两者必须分开。 */
  recurrenceEvaluated?: boolean;
  /** 未评估时的成因（载体读失败的错误码，如 `line-too-long` / `EACCES`）。
   *  只在 recurrenceEvaluated=false 时出现；缺 ⇒ 不臆造一个（硬规则 6）。 */
  recurrenceCause?: string;
  /** 【已存在的修复在哪一面】`goal/<goal>` 上有比 landed 更新、且尚未并入的 AC 记录 ⇒ `record-behind-branch`
   *  + 分支名/文件/两侧时刻（直接读数，经 `acRecordStateFields` 单一给出）。`not-evaluated` = 那次比较
   *  读不出（成因在 `recordStateCause`）。缺键 = landed 与分支一致 / 无分支面。
   *
   *  这条字段的用处正是把「该重写记录」换成「该把分支并入」：没有它，一条 landed 记录坏、分支上已
   *  修好的 AC，在 divergences 上与一条**从未被修过**的 AC 同形，语义半只能反复开出同一张「重写记录」
   *  的方子（task gap-meta-filegoalbranchunmergedtask 的生产读数：AC-1116 连续 11 轮）。 */
  recordState?: "record-behind-branch" | "not-evaluated";
  recordStateCause?: string;
  recordBehindBranch?: {
    branch: string | null;
    file: string | null;
    landedBlob?: string;
    branchBlob?: string;
    landedChangedAtMs?: number;
    branchChangedAtMs?: number;
  };
}



/** 一轮的完整读数（喂给语义半的输入，也是载体里那条记录的值面）。 */
export interface MetaRoundReadings {
  goals: Array<{ id: string; title: string | null; status: string }>;
  /** 【裁定等待读数】`status: draft` 的 GOAL 人群 + 每条的等待时长（gap-meta-collectreadings）。
   *
   *  为什么 `goals` 不够：上面那支只投影 `status === "active"`，而决策通道写下的**升级目标本身**
   *  就是 draft GOAL（`routeDecisions` 出生即 draft，人裁定才 active）⇒ 此前「本轮提出过一次升级」
   *  这件事对它自己完全不可见：同一轮只能再产一次同样的建议（实测连续 22 轮），也**无法**区分
   *  「升级已提出、正在等人」与「从未升级过」——两件事在旧读数上同形（硬规则 3b）。
   *
   *  ⛔ 每行的 `ageDays` **不进** `readingsDigest`（见 `readingsDigestPartsForDraftGoals`）：它每天
   *  都在变，进摘要会让变化检测闸恒不相等；进摘要的只有 **id 集**（升级出现/消失才是结论变更）。
   *  age 仍然落在读数与轮记录里 ⇒ 「等了多久」是可读的，只是不拿它当唤醒信号。 */
  draftGoals: DraftGoalReading[];
  criteria: CriterionReading[];
  divergences: Divergence[];
  /** 机制生态：每个 driver kind 在不在跑、载体多久没动。 */
  drivers: DriverReading[];
  /** 【AC→任务链接】`tasks/*.md` 的顶层 `goal_ac` + 任务 status（gap-meta-attachdivergencehandlers）。
   *  用途：给 `active-but-failing` 偏离判定「处理者是否真的存在」——此前的 "none" 建立在
   *  「readings 不带 AC→task 链接」这个**已失效**的前提上（goal_ac 字段已落地）。三态见
   *  `GoalAcTasksReading`：⛔ `evaluated:false`（读不出）不得与「查过、没有链接」同形（硬规则 3b），
   *  它会让 active-but-failing 的 handler.state 取独立值 `unreadable` 而不是 `absent`。 */
  goalAcTasks: GoalAcTasksReading;
  /** author↔develop 同步的成败计数（该机制自己的产物）。 */
  syncHealth: SyncHealth;
  /** 【寄给 meta-driver 的消息】——`meta/META-NNN.md` 的 `proposed` 记录（第五种 store kind，
   *  与 task/adr/goal/document 同级）。正文【完整】进读数（专用 schema 自己定义送达面，⛔ 不存在
   *  「只传标题」的截断——这正是被取代的 gap-meta-addressedtasks-input-truncates-* 缺陷）。
   *  只收 `proposed`：答复内嵌在同一条记录上、翻 `answered` 后即离开读数。 */
  metaRecords: MetaMessage[];
  /** gap-not-evaluated-checkers-never-persisted — the suite's INERT checkers (which run_static_checks
   *   checker "读不懂输入" this round, i.e. exited 3 = NOT-EVALUATED), enumerated by NAME (⛔ 不是计数 —
   *   SPEC §5.3: a bare scalar gates nothing; enumerate the names so the semantic half can name which
   *   guard went inert). Read from full-suite-state.json's `notEvaluatedCheckers`. 三态见
   *   `InertCheckersReading`：⛔ 「维度缺失（未测量）」不再伪装成「空数组（查过、一个都没有）」。 */
  inertCheckers: InertCheckersReading;
  focus: string | null;
  /** 【时序派生层】跨轮派生量（streak）——⛔ 快照量里都不存在「连续 N 轮空转」这个信息
   *  （gap-meta-readings-no-timeseries-derivation）。count 每轮变 ⇒ ⛔ 不进 digest（进了会让摘要
   *  恒不相等、变化检测闸失效，硬规则 4 推论一）；只有 crossed 位进（见 readingsDigest），
   *  与 drivers 只取 running 位、divergences 不取 repeatCount 同一条纪律。 */
  timeSeries: TimeSeriesSignal[];
  /** 【第七类读数】动作记录（会话语料）失败聚合——本文件里**唯一不读状态载体**的一类
   *  （GOAL-014 选项①）。三态见 `ActionFailureReading`；digest 只取越阈项的签名与三态 token。 */
  actionRecordFailures: ActionFailureReading;
  /** 【停放读数】两个「已停放但可能该解停」的人群——body-PARKED 的宣告式 unpark 检查是否已通过，
   *  以及 needs-human 的停放理由是否已失效（gap-meta-scanparkingboard）。
   *  来源是 promotion-driver 每轮落盘的 `.quay/needs-human-parking-recheck.json`：⛔ 不复跑第二套
   *  判据（消费者，不是并列生产者）。两臂各自三态；`evaluated:false` 时 `counts` 为 null（⛔ 全 0 ——
   *  「查过且一个都没有」与「没查成」不同形，硬规则 3b/6）。 */
  parking: ParkingRoundReading;
  /** 【目标级处置读数】把 goal driver 每轮写进 `.quay/goal-round.jsonl`
   *  （`goal-ring.value.goalOutcomeDisposition`）的那条**目标级结论处置**读进 meta 层，并用**本轮
   *  store 的状态**重新核准它的收件人（gap-meta-readgoaloutcomedisposition）。
   *
   *  WHY：goal driver 已经算出 `escalate-needs-human`（「再测同一张载体不会把负结论变成正结论，
   *  下一步归人」）并把处置写进轮记录；但 `collectReadings` 从不读它 ⇒ 那条升级在 meta 层没有任何
   *  消费者，语义半（唯一能提案/升级的层）永远看不到它，于是同一批 AC 以不变的 status 连续多轮重复
   *  （实测 `divergences[0].repeatCount = 7`）。⚠️ 这不是「再造一套判据」：action / verdict / 升级
   *  理由 / 窗口全部**原样**取自生产中已存在的那条轮记录；本层只补两件载体结构上给不出的事——
   *  ①本轮 store 里该 goal 的 status（载体记录的只是**写它那一刻**的快照）；
   *  ②一条会进 digest 的读数（否则语义半永不被唤醒，等于没接）。
   *  三态：`evaluated:false` ⇒ `cause` 具名（载体读不懂 / 没有轮记录 / 生产者自己 not-evaluated /
   *  取值不在闭集），⛔ 不与「查过且无需动作」同形（硬规则 3b）。 */
  goalOutcomeDisposition: GoalOutcomeDispositionMetaReading;
  /** 【失败 run 的修复交接读数】(task gap-report-failed-run-obligation-repair-handoff)。
   *
   *  WHY：一个 report run 终止在 `phase:"failed"` 之后，它留下的**义务**、修它的**归属**、以及
   *  「同一份原回复在修好的编解码器下读出什么」此前只活在交互会话里 —— 生产载体上没有任何一条
   *  记录能把它们接起来，于是「没人接过这件事」与「这件事不需要人接」在读数上同形（硬规则 3b）。
   *  本字段把 `scripts/analysis/report-failed-run-repair-handoff.mjs` 产出的**投影**读进本轮：
   *  ⛔ 本层不复算判据、不重解回复、不发模型调用（消费者，不是并列生产者；生产者是那个脚本，
   *  它是唯一能 import Core 编解码器的地方）。
   *  三态：`evaluated:false` ⇒ `cause` 具名（载体缺失 / 读不懂 / 不是本实现的投影 / 状态不在闭集），
   *  ⛔ 不与「读到了、且无需动作」同形。
   *  ⚠️ digest 只取 (state, nextAction, runId, rejudgeOutcome) 四项：`readingAt` 每轮都变，进摘要会让
   *  变化检测闸恒不相等（硬规则 4 推论一）；而这四项正是「结论变了没有」的取值面。 */
  reportRepair: ReportRepairMetaReading;
}

// ── 机械半 ────────────────────────────────────────────────────────────────────────────────────────

/** goal 动词的 argv（单一构造点——所有 goal 读写都经这里，⛔ 不在别处拼路径）。
 *  `scriptRoot` 是 quay 代码根（`resolveQuayCodeRoot()` 的取值，测试缝可显式传），`dataRoot` 定位
 *  `goals/` 与 `.quay/gate-events.jsonl`；生产上两者相同。
 *  **总是显式传 `--root`**：store 的缺省是从 cwd 向上找根，driver 从别的 cwd 跑时会找错
 *  （隐式 cwd 依赖，硬规则 4b：别让判定量经过一层未经验证的中间推导）。
 *
 *  gap-ac262-goal-meta-driver-spawn-core-src-absent-from-plugin-cache —— 这里曾返回
 *  `["node","--no-warnings","--experimental-strip-types", <codeRoot>/…/goal-store.ts, …]`：
 *  一个**进程边界产物**，而那个文件在出厂布局里【不存在】（npm-pack / plugin marketplace cache /
 *  第三方 vendored 副本）。goal-store 的【库】确实在——`coreSrcAliasPlugin` 已把它内联进
 *  `scripts/dist/goal-driver.js`——但它的 CLI 入口不可达：goal-store 的 `isMain` 判的是
 *  `process.argv[1].endsWith("goal-store.ts")`，在 bundle 里恒 false（注释明说这是刻意设计）。
 *  **缺的不是代码，是调用方式。** ⇒ 改为调 **quay CLI 的 `goal` 动词**
 *  （`quay goal list|gate|check|batch|write …`，实现在 Core 的 cli/goal.ts，v1 把 argv
 *  原样交给 goal-store 自己的 dispatch ⇒ 旗标文法与退出码单一实现）。
 *
 *  ⛔ 源检出那支【不自己拼】quay CLI 的路径：布局知识（源检出 ⇒ `packages/quay/bin/quay.ts`）的唯一
 *  入口是 `start-drivers.ts` 的 `resolveCliInvocation` —— 它正是「quay CLI 在哪」这个问题的既有实现。
 *  在这里再拼一份就是第二处布局知识（硬规则 5b）。出厂那支只有一条路径可拼（vendored bundle 相对
 *  本 kernel 的 plugin root，同 `start-drivers.ts` 的 vendor 支路），且**显式不走 PATH**（见下）。
 *
 *  ⚠️ 解析不出时【返回一个不存在的路径而不是抛】：本函数的契约是「给出一组 argv，跑不动由调用方按
 *  『读不懂』处理」（硬规则 3b：读不到输入 ⇒ not-evaluated，⛔ 不与合格同形）——把它升级成异常
 *  会让所有 `scriptRoot 不存在 ⇒ unreadable` 的负控制（goal-driver 分片的 AC-242 successor /
 *  冻结population 两例）从「读不懂」变成「崩溃」，即**改掉了调用方的语义**而不是修了路径解析。
 *  ⛔ 同理【不回退 PATH 上的 `quay`】——那会让「解析不出」静默变成「跑了一个别处的 quay」。 */
export function goalStoreArgv(scriptRoot: string | null, sub: string[], dataRoot: string = scriptRoot ?? ""): string[] {
  const entry = resolveGoalCliEntry(scriptRoot);
  // `--store` = 「按 goal-store 方言跑」（见 cli/goal.ts 的 STORE_DIALECT_FLAG）。⛔ 对 driver 不是可选
  // 优化：ABI 路线要求 `--root` 底下一份 `.quay/config.yml`（workspace），而本 driver 的每轮读数跑的正是
  // 【没有 config 的裸目录】这一形（测试夹具；第三方项目 quay-init 之前的 root）——不选方言就会退化成
  // "no .quay/config.yml found"，即把「布局不同」伪装成「机制没跑」。
  return [process.execPath, "--no-warnings", ...entry, "goal", ...sub, "--store", "--root", dataRoot];
}

/** quay CLI 入口的解析（`goalStoreArgv` 的唯一路径来源）。返回可直接 spawn 的 argv 片段
 *  （`[--experimental-strip-types, <src>]` 或 `[<vendor bundle>]`）。
 *
 *  两种输入：
 *    `scriptRoot !== null` —— 显式代码根（生产传 `resolveQuayCodeRoot()`；测试缝传夹具根）。
 *        用它解析 ⇒ 解析不出时**不做任何回退**，返回一个不存在的路径：负控制（夹具根不存在 ⇒
 *        `readFrozenFailing` 记 `unreadable`）钉的正是这条契约。
 *    `scriptRoot === null` —— 出厂布局（没有 quay 源码树）。此时唯一的可运行形态是本 kernel 自己
 *        plugin root 下的 vendored bundle。
 *  ⛔ 本函数【不接受】`resolveCliInvocation` 的最后一条支路（PATH 上的 `quay`）：
 *  它把「解析不出」伪装成「跑了一个别处的 quay」（硬规则 3b）。 */
function resolveGoalCliEntry(scriptRoot: string | null): string[] {
  if (scriptRoot !== null) {
    const inv = resolveCliInvocation(scriptRoot, undefined, { pluginRoot: null });
    if (inv !== null) return inv.args;
    return [path.join(scriptRoot, GOAL_CLI_UNRESOLVED_BASENAME)];
  }
  // 出厂布局：`resolveQuayCodeRoot()` 为 null ⇔ 本 kernel 不在源检出里（源检出恒非 null）
  // ⇒ 可运行形态只能是本 kernel 自己 plugin root 下的 vendored bundle。
  // ⛔ 不在这里走 `resolveCliInvocation` 的 PATH 支路（那会跑一个别处的 quay）；bundle 缺失时
  // 照原样给出该路径，由 spawn 的 ENOENT 如实报出。
  return [path.join(resolveKernelPluginRoot(), "vendor", "quay", "dist", "quay.js")];
}

/** quay CLI 入口的 basename，当**解析不出**时作为「不存在的路径」的末段（见 `resolveGoalCliEntry`）。
 *  用一个自述性的名字，使 ENOENT 的 stderr 里能读出「解析失败」而不是一个像拼错的普通路径。 */
const GOAL_CLI_UNRESOLVED_BASENAME = "quay-cli-unresolved";

/** quay CLI 入口此刻【是否解析得出】——给 `runGoalRound` 的 fail-closed 诊断用（硬规则 3b：
 *  「安装布局不对」要与「模块找不到」可分）。⛔ 源检出那支不做存在性探测：解析规则本身就是判据，
 *  实际能不能跑由 spawn 结果如实报出；出厂那支必须探测（那一个路径可能是空的，而「解析出一个
 *  不存在的路径」正是本函数要与之区分的东西）。 */
export function goalCliResolvable(scriptRoot: string | null): boolean {
  if (scriptRoot !== null) {
    return resolveCliInvocation(scriptRoot, undefined, { pluginRoot: null }) !== null;
  }
  return fs.existsSync(path.join(resolveKernelPluginRoot(), "vendor", "quay", "dist", "quay.js"));
}

/** `goal list` 的 wall-clock 上限缺省（毫秒）。⛔ 不是「随便拍的数」：正源是 drivers.yml
 *  `kinds.goal.list_timeout_ms`，本常量只在配置缺席时兜底。旧实现写死 `CRITERION_TIMEOUT_MS`
 *  （120s）——那是一个**机械 spawn**（跑一条 criterion）的上限，被借给了「读整个 goal store」，
 *  于是一次高负载 / 接管窗口下的长读被记成 store 读失败（`goal-ring state=failed`），
 *  与「store 真的坏了」同形（硬规则 3b）。 */
export const GOAL_LIST_TIMEOUT_MS_DEFAULT = 180_000;

/** `goal list` 超时的三态读数（硬规则 3b：**「用了配置值」「用了缺省」「配置值非法」三者不同形**）。
 *  `detail` 非 null 只在 source==="default" 且**配置里有值但被拒**时——「没配」与「配了但读不懂」
 *  在 `source` 上同形（都是 default），靠 `detail` 区分，⛔ 不把两者折叠成一句「用了缺省」。 */
export interface GoalListTimeoutReading {
  timeoutMs: number;
  source: "explicit" | "config" | "default";
  /** config 值存在但非法时记录原值与拒绝理由（非法值回落缺省，⛔ 静默）。 */
  detail: string | null;
}

/** `goal list` 的 wall-clock 上限：显式覆盖 → drivers.yml `kinds.goal.list_timeout_ms` → 缺省
 *  `GOAL_LIST_TIMEOUT_MS_DEFAULT`。非法值（非正有限数）回落缺省并在 `detail` 记下原值。
 *
 *  基准是 **dataRoot**（workspace root）——与被驱动项目自己的声明同族（同 goalSpawnCap 的论证：
 *  goal 的 spawn 上限/超时是【被驱动项目】的声明，不是本 kernel 安装位置的）。 */
export function goalListTimeoutReading(dataRoot: string, explicit?: number): GoalListTimeoutReading {
  if (explicit != null && Number.isFinite(explicit) && explicit > 0) {
    return { timeoutMs: explicit, source: "explicit", detail: null };
  }
  let raw: unknown;
  let present = false;
  try {
    const text = fs.readFileSync(path.join(dataRoot, DRIVERS_CONFIG_REL), "utf8");
    const parsed = YAML(text) as { kinds?: { goal?: { list_timeout_ms?: unknown } } } | null;
    raw = parsed?.kinds?.goal?.list_timeout_ms;
    present = raw !== undefined && raw !== null;
  } catch {
    // drivers.yml 缺失 / 不可解析 ⇒ 缺省（同 loadDriverConfig 的 fail-open）。
    return { timeoutMs: GOAL_LIST_TIMEOUT_MS_DEFAULT, source: "default", detail: null };
  }
  if (!present) return { timeoutMs: GOAL_LIST_TIMEOUT_MS_DEFAULT, source: "default", detail: null };
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return { timeoutMs: raw, source: "config", detail: null };
  }
  return {
    timeoutMs: GOAL_LIST_TIMEOUT_MS_DEFAULT,
    source: "default",
    detail: `kinds.goal.list_timeout_ms=${JSON.stringify(raw)} 不是正有限数 ⇒ 回落缺省 ${GOAL_LIST_TIMEOUT_MS_DEFAULT}ms`,
  };
}

/** `goal list` 的 argv（单一构造点，⛔ 调用方各自拼一份）。`noEvidence` = 走 `--no-evidence`
 *  的**无台账投影**：`evidence` 由 `.quay/gate-events.jsonl` 派生，实测 14.4s（206MB 载体），
 *  而 pass 1 不消费它（唯一消费者 `ledgerTailVerdict` 在 pass 2）。 */
export function goalListArgv(
  scriptRoot: string | null,
  dataRoot: string = scriptRoot ?? "",
  opts: { noEvidence?: boolean } = {},
): string[] {
  return goalStoreArgv(scriptRoot, opts.noEvidence === true ? ["list", "--no-evidence"] : ["list"], dataRoot);
}

/** 读全部 goal 记录。解析不了 ⇒ 抛（fail-closed：读不到输入不得继续，⛔ 不返回空数组冒充"没有"）。
 *
 *  `scriptRoot` = 代码根（定位 goal-store 入口），`dataRoot` = goals/ 所在根。缺省 `dataRoot` 就是
 *  `scriptRoot`（与 `goalStoreArgv` 同一缺省），故本模块的既有调用点 `listGoalRecords(root)` 行为不变；
 *  goal-driver 的【测试缝】需要把两者分开时才显式传第二个参数。
 *  **单一实现**（routine semantic-dedup-scan finding `list-goal-records-duplicated`，runId
 *  `semantic-dedup-scan-1793162251891`）：goal-driver 从这里 import 并 re-export，⛔ 不再各带一份
 *  byte-identical 副本。
 *
 *  `opts.noEvidence`：跳过 evidence 派生（pass 1 用，见 `goalListArgv`）。
 *  `opts.timeoutMs`：显式覆盖 wall-clock 上限（测试缝）；缺省按 `goalListTimeoutReading(dataRoot)`。 */
export async function listGoalRecords(
  scriptRoot: string | null,
  dataRoot: string = scriptRoot ?? "",
  opts: { noEvidence?: boolean; timeoutMs?: number } = {},
): Promise<Array<Record<string, unknown>>> {
  const timeoutMs = goalListTimeoutReading(dataRoot, opts.timeoutMs).timeoutMs;
  const r = await runAsync(goalListArgv(scriptRoot, dataRoot, opts), { timeoutMs, collectStderr: true });
  if (r.error || r.status !== 0) {
    throw new Error(`goal-store list failed (exit ${r.status}): ${(r.stderr || "").trim().slice(0, 300)}`);
  }
  const parsed = JSON.parse(String(r.stdout ?? "").trim());
  if (!Array.isArray(parsed)) throw new Error("goal-store list did not return an array");
  return parsed as Array<Record<string, unknown>>;
}

/** 跑一条 AC 的 criterion。⚠️ 副作用是设计如此：`goal-store gate` 自己把 GateEvent 追加进
 *  `.quay/gate-events.jsonl`（evidence 是账本派生的，⛔ 不回写进 goals/*.md——
 *  gap-goal-evidence-cache-should-not-enter-git）。这正是「自动档」允许的那类动作
 *  （观测性、可逆、不改变系统行为）。
 *
 *  `scriptRoot` = 代码根（定位 goal-store 入口），`dataRoot` = goals/ 所在根。缺省 `dataRoot`
 *  就是 `scriptRoot`（与 `goalStoreArgv` 同一缺省），故本模块的既有调用点行为不变；
 *  goal-driver 的【测试缝】需要把两者分开时才显式传第三个参数。
 *  **单一实现**（routine semantic-dedup-scan finding `gate-criterion-driver-twin`，runId
 *  `semantic-dedup-scan-1796485979137`）：goal-driver 从这里 import 并 re-export，⛔ 不再各带一份
 *  byte-identical 副本（同族先例：`listGoalRecords`，finding `list-goal-records-duplicated`）。
 *
 *  `opts.signal`（缺省 `undefined` ⇒ 行为逐字不变）：常驻 meta 轮的**协作式停机**。这是一条
 *  criterion 子进程（`goal gate`）的**唯一**取消通道——`runAsync` 的取消支 SIGKILL 在飞子进程，
 *  否则「停机落在 criteria 相位」只能等那条 criterion 自己跑完，而调用方 5s 宽限必然先到期 ⇒
 *  整轮被放弃（gap-meta-stoppedmetafact）。取消支与普通 spawn 错误**分形**（硬规则 3b）：
 *  `cause:"aborted"` = 杀掉了一条在跑的 criterion；`cause:"aborted-before-spawn"` = 停机先到、
 *  这条 criterion 根本没发起（`pid:null`）——后者 ⛔ 不得记成「有子进程被杀」。 */
export async function gateCriterion(
  scriptRoot: string | null,
  id: string,
  dataRoot: string | null = null,
  opts: { recordTimeoutMs?: unknown; signal?: AbortSignal } = {},
): Promise<{ verdict: "pass" | "fail" | "not-evaluated"; reason: string; cause: string | null }> {
  // The OUTER bound is DERIVED from the child's own inner deadline (its record's `timeoutMs` >
  // env > default), ⛔ never the mechanical `CRITERION_TIMEOUT_MS`: a record declaring a deadline
  // ≥ that literal would be pre-empted by the driver's SIGKILL before `goal gate` could reach its own
  // verdict (gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks).
  const r = await runAsync(goalStoreArgv(scriptRoot, ["gate", id], dataRoot ?? scriptRoot ?? ""), {
    timeoutMs: goalDriverChildTimeoutMs(opts.recordTimeoutMs, "gate"),
    collectStderr: true,
    killGraceMs: GOAL_STORE_SIGTERM_GRACE_MS,
    signal: opts.signal,
  });
  if (isRunAsyncAborted(r.error)) {
    return {
      verdict: "not-evaluated",
      reason: r.pid === null
        ? "gate not spawned: the caller's stop signal had already fired"
        : `gate SIGKILLed by the caller's stop signal (pid=${r.pid})`,
      cause: r.pid === null ? "aborted-before-spawn" : "aborted",
    };
  }
  if (r.error) return { verdict: "not-evaluated", reason: `gate spawn error: ${r.error.message}`, cause: "spawn" };
  // exit 0 = pass, 1 = fail（含空 criterion 的 fail-closed）, 2 = 用法/记录不存在 ⇒ 无法评估。
  if (r.status === 2) return { verdict: "not-evaluated", reason: `gate usage error: ${(r.stderr || "").trim().slice(0, 200)}`, cause: "usage" };
  try {
    const out = JSON.parse(String(r.stdout ?? "").trim());
    const v = out.verdict === "pass" ? "pass" : out.verdict === "fail" ? "fail" : "not-evaluated";
    return {
      verdict: v,
      reason: String(out.reason ?? "").slice(0, 500),
      // The store names its OWN cause ("timeout"/"capability"/"declared"/…); pass it through rather
      // than collapsing every not-evaluated into one opaque value.
      cause: typeof out.cause === "string" ? out.cause : null,
    };
  } catch {
    // 读不懂输出 ≠ 合格（硬规则 3b）——给它一个独立取值，不与 pass/fail 共用。
    return { verdict: "not-evaluated", reason: `unparseable gate output (exit ${r.status})`, cause: "unreadable" };
  }
}

/** 机械算 divergence。⛔ 只由 verdict 与 status 决定，无语义判断。 */
export function computeDivergences(readings: CriterionReading[]): Divergence[] {
  const out: Divergence[] = [];
  for (const c of readings) {
    // 【记录权威面】整条 divergence 的每个 kind 都带上它：一条 landed 判据跑不动、而 `goal/<goal>` 上
    // 已有更新记录的 AC，与一条从未被修过的 AC 在此前是同形的（task
    // gap-meta-filegoalbranchunmergedtask）。缺键 = landed 与分支一致 / 无分支面（⛔ 不伪造空对象）。
    const record = {
      ...(c.recordState !== undefined ? { recordState: c.recordState } : {}),
      ...(c.recordStateCause !== undefined ? { recordStateCause: c.recordStateCause } : {}),
      ...(c.recordBehindBranch !== undefined ? { recordBehindBranch: c.recordBehindBranch } : {}),
    };
    const base = { id: c.id, status: c.status, verdict: c.verdict, reason: c.reason, ...record };
    // 只有【承诺态】才可能构成偏离。承诺态 = active（已许诺、待兑现）∪ achieved（已宣称兑现）。
    // 其余三态都不是承诺，判据过不过都不构成偏离：
    //   draft      —— 尚未被人激活的【提案】。（实测：AC-180 是 meta-driver 自己提的 draft，
    //                 却被报成 pass-but-unflipped——把「提案」当成「未兑现的承诺」是错的，
    //                 且会让偏离数随提案数虚增。）
    //   retired    —— 已撤回。⚠️ 实测 2026-09-06：把 AC-181（活性监控项误写成目标判据）退役后，
    //                 它的判据仍 pass 而 status≠achieved ⇒ 立刻被报成 pass-but-unflipped，
    //                 制造出一条【每轮都在、永远无法消解】的假偏离——退役的东西没有「该翻 achieved」可言。
    //   superseded —— 已被后继取代，同理。
    // ⊢ 判据写成「不在承诺态集合里就跳过」而非「逐个排除已知的坏值」：新增一个状态时默认安全
    //   （不被误报），⛔ 不是默认危险。
    if (c.status !== "active" && c.status !== "achieved") continue;
    if (!c.criterion || c.criterion.trim() === "") { out.push({ ...base, kind: "no-criterion" }); continue; }
    if (c.verdict === "pass" && c.status !== "achieved") { out.push({ ...base, kind: "pass-but-unflipped" }); continue; }
    if (c.verdict === "fail" && c.status === "achieved") { out.push({ ...base, kind: "achieved-but-failing" }); continue; }
    // A COMMITTED (`active`) AC whose criterion FAILS is the most common way a goal sits still — and
    // before this branch it produced NOTHING: the commitment filter let it through, both verdict
    // branches keyed on the other status, and `not-evaluated` did not apply ⇒ a silent fall-through.
    // Measured 2026-11-08T10:45:02Z: AC-936 (the only unachieved AC of the only active goal) had held
    // `fail` for 290 consecutive `timeSeries` rounds (crossed:true) and `divergences` was `[]`.
    // ⛔ Its OWN kind, not `achieved-but-failing`/`not-evaluated`: the record is consistent here (an
    // active AC whose criterion fails is not a lie) and the criterion WAS measured — the finding is
    // an unmet commitment, and a kind of its own is what gives it a `handler` (hard rule 3b).
    if (c.verdict === "fail" && c.status === "active") { out.push({ ...base, kind: "active-but-failing" }); continue; }
    // A committed AC whose criterion could NOT BE RUN this round is a divergence in its own right:
    // "we promised to measure this and we did not". Before this branch, `not-evaluated` fell through
    // every case and produced NOTHING — a standing unmeasured AC was indistinguishable from a healthy
    // one on the divergence list (tasks/gap-meta-goaldriverchildtimeoutms: the 04:08:39Z reading).
    // ⛔ Not `achieved-but-failing`/`pass-but-unflipped`: the verdict is neither (hard rule 3b).
    if (c.verdict === "not-evaluated") { out.push({ ...base, kind: "not-evaluated" }); continue; }
  }
  // 第二遍：跨 AC 判定（第五类）。⛔ 放在第一遍之后、且【不触碰】上面任何分支的判定与顺序——
  // 既有四类在同样的输入下必须逐条逐字段不变（四条旧测试一条都不改）。
  out.push(...computeSupersederDivergences(readings));
  return out;
}

// ── 第五类：被自己声明的替代者反证（tasks/gap-ac940-exit-condition-contradiction）─────────────────
// 一条 supersede 关系 = 【new 声明自己取代 old】。两个方向都可能写下这条声明（new 的 `supersedes`
// 与 old 的 `superseded-by`），而实测存在单向漂移 ⇒ 取两向【并集】，并把 `twoWay=false` 记进
// reason 让漂移可见（硬规则 5/3b：读不全不得与「没有关系」同形）。
export interface SupersedeRelation {
  oldId: string;
  newId: string;
  /** 两向声明都写了 ⇒ true；只有一侧写了（漂移）⇒ false。 */
  twoWay: boolean;
}

function idList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter((s) => s !== "");
}

/** 从整批读数机械算出 supersede 关系集（两向并集，去重）。⛔ 纯算术，无语义判断。
 *  只在【两端都在本批读数里且同 goal】时成立：看不见的一端其 status 不可知，⛔ 不臆造
 *  「它没达成」（硬规则 3b），也不臆造「关系不存在」——它只是不参与本类判定。 */
export function supersedeRelations(readings: CriterionReading[]): SupersedeRelation[] {
  const byId = new Map(readings.map((r) => [r.id, r]));
  // key = `${oldId}\u0000${newId}`；两个布尔位分别记录哪一侧写了声明。
  const pairs = new Map<string, { oldId: string; newId: string; viaSupersedes: boolean; viaSupersededBy: boolean }>();
  const touch = (oldId: string, newId: string, side: "supersedes" | "supersededBy") => {
    const key = `${oldId}\u0000${newId}`;
    const row = pairs.get(key) ?? { oldId, newId, viaSupersedes: false, viaSupersededBy: false };
    if (side === "supersedes") row.viaSupersedes = true;
    else row.viaSupersededBy = true;
    pairs.set(key, row);
  };
  for (const r of readings) {
    // r 的 `supersedes` 列的是【被它取代的旧 id】⇒ old → new = (oldId, r.id)。
    for (const oldId of idList(r.supersedes)) if (oldId !== r.id) touch(oldId, r.id, "supersedes");
    // r 的 `supersededBy` 列的是【取代它的新 id】⇒ old = r.id, new = 每个 newId。
    for (const newId of idList(r.supersededBy)) if (newId !== r.id) touch(r.id, newId, "supersededBy");
  }
  const out: SupersedeRelation[] = [];
  for (const row of pairs.values()) {
    const oldRec = byId.get(row.oldId);
    const newRec = byId.get(row.newId);
    // 看不见的一端 / 跨 goal 的关系 ⇒ 本类不判定（不是「无矛盾」，是「不可判」）。
    if (!oldRec || !newRec) continue;
    if (oldRec.goal == null || oldRec.goal !== newRec.goal) continue;
    out.push({ oldId: row.oldId, newId: row.newId, twoWay: row.viaSupersedes && row.viaSupersededBy });
  }
  // 稳定顺序：先按旧 AC，再按新 AC —— 同一批输入必须产出同一顺序（载体/摘要可比）。
  return out.sort((a, b) => (a.oldId === b.oldId ? a.newId.localeCompare(b.newId) : a.oldId.localeCompare(b.oldId)));
}

/** 第五类的判定（纯函数）。判定写全：
 *  X.status === "achieved" ∧ ∃Y≠X 同 goal：Y 声明取代 X ∧ Y.status !== "achieved"
 *  ⇒ 一条 divergence（id = X.id，reason 逐条枚举 Y 的 id 与 status）。 */
function computeSupersederDivergences(readings: CriterionReading[]): Divergence[] {
  const byId = new Map(readings.map((r) => [r.id, r]));
  const unmet = new Map<string, Array<{ rel: SupersedeRelation; status: string; verdict: string }>>();
  for (const rel of supersedeRelations(readings)) {
    const oldRec = byId.get(rel.oldId)!;
    const newRec = byId.get(rel.newId)!;
    if (oldRec.status !== "achieved") continue; // 旧 AC 只在【已宣称兑现】时才会被反证
    if (newRec.status === "achieved") continue; // 替代者已达成 ⇒ 矛盾消解（确定性逃逸口之一）
    const list = unmet.get(rel.oldId) ?? [];
    list.push({ rel, status: newRec.status, verdict: newRec.verdict });
    unmet.set(rel.oldId, list);
  }
  const out: Divergence[] = [];
  for (const [oldId, list] of [...unmet.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const oldRec = byId.get(oldId)!;
    const superseders = list
      .map((x) => `${x.rel.newId} (status=${x.status}, verdict=${x.verdict})`)
      .join(", ");
    // 漂移本身就是读数：任一关系只有一侧写了声明 ⇒ one-way。⛔ 不把它折成「无事发生」。
    const direction = list.every((x) => x.rel.twoWay) ? "two-way" : "one-way";
    out.push({
      id: oldRec.id,
      kind: "achieved-but-superseder-unmet",
      status: oldRec.status,
      verdict: oldRec.verdict,
      reason: `${oldRec.id} is achieved but its declared superseder is not: ${superseders}; direction:${direction}`,
    });
  }
  return out;
}

// ── AC→任务链接（`goal_ac`）读数（gap-meta-attachdivergencehandlers）──────────────────────────────
// 缺陷原样：`DIVERGENCE_HANDLER_KIND["active-but-failing"] = "none"` 的**书面前提**是
// 「`readings` 不带 AC→task 链接」——而顶层 `goal_ac:` 字段已经落地
// （gap-goal-ac-task-linkage-top-level-field, done），meta-driver 却从未收集它 ⇒ 一条 ready、
// 依赖已满足、带 `goal_ac: <AC>` 的任务正在 worker 流水线里跑，而该 AC 的偏离仍报
// `handler: {kind:"none", state:"absent"}`（=「没人管」）——与真正无人认领的 AC 同形（硬规则 3b）。
// ⛔ 修法不是替语义半下结论（那仍归 probe），而是把这个机械可算的链接读数交给路由层：
// 有在办链接任务 ⇒ 处理者是 worker 流水线；没有/链接任务已 done ⇒ 保持 none。

/** 一条 AC→任务链接：`tasks/<taskId>.md` 的顶层 `goal_ac` 指向 `ac`。 */
export interface GoalAcTaskLink {
  ac: string;
  taskId: string;
  status: string;
  /** 该任务**自己声明的 `depends_on`** 里仍阻塞的 id 集（`judgeDeps` 的 `blockingDeps`：
   *  非 done / 非 superseded 的都算阻塞，含读不出 ⇒ fail-closed）。空数组 = 未被依赖阻塞。
   *  ⛔ 它**不是**「读不懂」的承载者——整份读数读不懂走 `evaluated:false`（见 GoalAcTasksReading）；
   *  也⛔ 不含 parent 边（本字段按契约只答「它自己声明的依赖里哪些还没满足」）。
   *  消费方（gap-meta-handlerdependencyblock）：`handlerKindFor` 的 `live` 谓词要求它**为空**——
   *  非空 = 该载体被准入判官挡在待派池外 = 今天不可派发 ⇒ 不得报 `worker/healthy`（那会被
   *  probe 规格当瞬态窗口沉默），而报 `parked` + 具名 carrier（见 `DivergenceHandlerCarrier`）。 */
  blockingDeps: string[];
  /** 任务体是否带**行首 `**PARKED**` 标记**（由 `ready-pool-check.isParked` 判定：行锚定 +
   *  code-span/fence 掩码 ⇒ 正文里「引用」该标记不算「打上」它）。
   *  为什么不看 `status` 就够：停放不改 frontmatter 的 `status`（仍是 `todo`/`ready`），它只把载体
   *  排除出派发池 ⇒ 只读 status 的读者会把一条永不派发的载体读成「在办的 worker」
   *  （gap-meta-handlerkindfor：AC-972 的真实偏离被当作瞬态窗口压掉）。
   *  ⚠️ 必填：本字段由 `collectGoalAcTasks` 在同一遍读文件时算出（任务体与 frontmatter 同源读取）；
   *  读不出任务体时整份读数已是 `evaluated:false`（见上），故 `evaluated:true` 里它一定被测量过。
   *  手工构造链接的旧调用方省略它 ⇒ 按「未标记」处理（`handlerKindFor` 用 `=== true` 判定），
   *  与加入本字段前的行为一致。 */
  parked: boolean;
}

/** 任务链接读数的**三态**（硬规则 3b）。⛔「没读成」与「查过、没有链接」不得同形：
 *  `evaluated:false` ⇒ `links` 为 null 且给出 `cause`；只有 `evaluated:true` 才允许读成「没有」。 */
export type GoalAcTasksReading =
  | { evaluated: true; links: GoalAcTaskLink[] }
  | { evaluated: false; links: null; cause: string };

/** 让「这条 AC 正被一条任务处理」成立的任务状态——即 task schema 的流动区间：
 *  `todo`（已立案、待派发）/ `ready`（已可派发）。`done`/`superseded` 是结束态；`needs-human`
 *  是**停放**：它的处理者是人，不是 worker 流水线，故不构成「在办」（⛔ 也不得读成「没人管」）。
 *  ⚠️ status 只是**必要条件**，不是充分条件：body 带 `**PARKED**` 的载体仍是 `todo`/`ready`
 *  （停放不改 frontmatter），却已被派发池排除 ⇒ 是否「在办」由 `handlerKindFor` 同时读
 *  `GoalAcTaskLink.parked` 判定（gap-meta-handlerkindfor）。
 *  ⚠️ 还有**第三个**必要条件：`GoalAcTaskLink.blockingDeps` 必须为空——准入判官同样因「依赖未满足」
 *  把载体挡在待派池外，只读 status 会把它读成「正在被落地的在办任务」（gap-meta-handlerdependencyblock：
 *  AC-1113 / AC-1121 的载体 status 都是 `todo`、`depends_on` 里都有 needs-human 前置 ⇒ 读出
 *  `worker/healthy` ⇒ 偏离被当瞬态窗口沉默）。 */
export const GOAL_AC_LIVE_TASK_STATUSES: readonly string[] = ["todo", "ready"];

/** 「这条 AC 停在人手上」的载体状态（gap-meta-handlerstatefor）：`needs-human` 是 task schema 里
 *  把工作**交给人**的那个终态 —— 它不是「在办」（处理者不是 worker 流水线），但也⛔ 不是
 *  「没人管」（处理者是人，对象就是这条具名任务）。两者处置相反 ⇒ 必须在读数里分开取值。 */
export const GOAL_AC_HUMAN_HELD_TASK_STATUS = "needs-human";

/** 从 `tasks/*.md` 机械收集 AC→任务链接（顶层 `goal_ac`）+ 任务 status + **依赖阻塞读数**。
 *  解析走 task-schema 的 canonical parser（⛔ 本文件不写第二份 frontmatter 正则）。
 *  ⛔ 单个文件读不出/解析不了 ⇒ **整份读数标 evaluated:false**（部分缺席会把链接藏起来，
 *  而「藏起来的链接」与「没有链接」在 handler 上同形——正是本任务要消除的形态）。
 *
 *  `blockingDeps` 的修法（gap-meta-goalactasks）：**把已经存在的准入判官接进读数**，⛔ 不新建机制。
 *  依赖判定复用 driver-filters.ts 的 `judgeDeps`（三值核，done/superseded/blocking 单一实现），
 *  依赖解析复用 task-schema.ts 的 `frontmatterDependsOn`（`readDependsOn` 的同一投影，不重新 parse）；
 *  依赖状态读源与 ready-pool-check `depsReadinessFor` 一致：**canonical develop ref 优先**
 *  （`readTaskStatusAtRef`，硬规则 4b——盘上主检出是陈旧代理量），ref 读不可用（非 git root /
 *  依赖不在 ref）退回本轮扫描到的盘上 status（null ⇒ fail-closed 阻塞）。
 *  缺陷原样：`collectGoalAcTasks` 已解析了每个任务的完整 frontmatter，却只吐 {ac,taskId,status}，
 *  准入判官算出的「未满足 depends_on」判定从不进读数 ⇒ 挂在 goal 上的载体可以永远停在 todo、
 *  而 probe 只能写「无法判断晋升为何没选中它」（连续 12 轮）。
 *
 *  `parked` 的修法（gap-meta-handlerkindfor）：**把派发池的停放判官接进读数**，⛔ 不新建机制。
 *  读任务的**正文**（与 frontmatter 同一遍读文件，⛔ 不另开一次 IO、不写第二份 `**PARKED**` 正则），
 *  交给 `ready-pool-check.isParked`——也正是把该载体排除出待派池的那个判定 ⇒ 两处对同一载体的
 *  回答同源（停车不改 `status`，只读 status 的读者会把它读成在办的 worker）。 */
export function collectGoalAcTasks(root: string): GoalAcTasksReading {
  const dir = path.join(root, "tasks");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  } catch (e) {
    return { evaluated: false, links: null, cause: `tasks-dir-unreadable:${(e as NodeJS.ErrnoException)?.code ?? "unknown"}` };
  }
  // 两遍：先解析出【整库】 status（依赖可能在按字母序排在本任务之后——一遍内读 Map 会让判定
  // 取决于文件顺序，同一批盘上任务就产出不了同一读数，硬规则 4），再算每条链接的阻塞集。
  let unreadable = 0;
  const parsed: Array<{ taskId: string; fm: Record<string, unknown>; parked: boolean }> = [];
  const statusById = new Map<string, string>();
  for (const f of files) {
    let text: string;
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { unreadable += 1; continue; }
    // frontmatter 块：`---\n…\n---`；没有闭合分隔符 ⇒ 没有 frontmatter（不是读不出）。
    const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
    const fmRaw = end > 0 ? text.slice(3, end) : "";
    // 任务体（frontmatter 之后）= 停放判官的输入，与 `parseTask` 的 body 同一投影。
    // 停放标记只活在正文里，而 frontmatter 的 status 不变 ⇒ 必须读体，⛔ 不能只读 status。
    const body = end > 0 ? text.slice(end + 4) : text;
    let fm: Record<string, unknown>;
    try { fm = parseFrontmatterCompletely(fmRaw) as Record<string, unknown>; } catch { unreadable += 1; continue; }
    const taskId = f.replace(/\.md$/, "");
    const status = typeof fm.status === "string" && fm.status.trim() !== "" ? fm.status.trim() : "unknown";
    statusById.set(taskId, status);
    // 复用派发池的判官（`isParked`）：同一个载体在「能不能派」与「还有没有人在办」两处必须同源。
    parsed.push({ taskId, fm, parked: isParked({ body }) });
  }
  if (unreadable > 0) {
    return { evaluated: false, links: null, cause: `task-files-unreadable:${unreadable}` };
  }
  // 依赖状态读源（与 depsReadinessFor 同一判定顺序）：develop ref 优先，退回本轮盘上快照，否则 null
  // （null ⇒ judgeDeps 判 blocking，fail-closed）。同一 dep 只读一次（175 条依赖边里有大量共享）。
  const depStatusCache = new Map<string, string | null>();
  const statusOfDep = (depId: string): string | null => {
    if (depStatusCache.has(depId)) return depStatusCache.get(depId)!;
    const s = readTaskStatusAtRef(root, "develop", depId) ?? statusById.get(depId) ?? null;
    depStatusCache.set(depId, s);
    return s;
  };
  const links: GoalAcTaskLink[] = [];
  for (const { taskId, fm, parked } of parsed) {
    const ac = frontmatterGoalAc(fm);
    if (ac === null) continue; // 该任务不声明 AC 链接 —— 缺值（⛔ 不是空字符串）
    links.push({
      ac,
      taskId,
      status: statusById.get(taskId)!,
      blockingDeps: judgeDeps(frontmatterDependsOn(fm), statusOfDep).blockingDeps,
      parked,
    });
  }
  // 稳定顺序（同一批盘上任务必须产出同一读数载体；载体/摘要可比，硬规则 4）。
  links.sort((a, b) => (a.ac === b.ac ? a.taskId.localeCompare(b.taskId) : a.ac.localeCompare(b.ac)));
  return { evaluated: true, links };
}

// ── 处理者路由（gap-meta-divergences-not-routed-by-handler-existence）────────────────────────────
// computeDivergences 按「AC 的 status × verdict」分类，各类 kind 逐字段同形——而它们的处理者
// 存在性截然不同（pass-but-unflipped → goal-driver 全自动翻；no-criterion → task→worker 但需显式触发；
// achieved-but-failing → 无）。同形导致 259 次把「goal-driver 没在跑」报成 259 条 AC 症状，病因
// （drivers.goal 没在跑）就在同一份读数里却一次也没被报出（硬规则 4b：AC 未翻是代理量，driver 活性
// 是直接量）。修法不是替 LLM 下「goal-driver 停了」的结论（SPEC §5.3 语义解读归 probe），而是给每条
// 偏离附一个【机械可算的处理者三态】，让 probe 按它路由。

/** 每条偏离 kind 的处理者 driver kind（⛔ "none" = 无处理者；这里是**静态默认值**）。
 *  pass-but-unflipped → goal-driver 全自动翻 achieved（⚠️ 载体读数证明它**结构上翻不了**时——
 *  无在办/已 done 载体、只有 `needs-human` 载体——`handlerKindFor` 升级为 `state:"parked"` +
 *  具名 `carrier`，见 gap-meta-accarrierreading）；no-criterion → task→worker 流水线（需显式触发：
 *  要有人立一条补判据的任务）；achieved-but-failing → 无（见 gap-goal-achieved-but-failing-no-handler）。 */
export const DIVERGENCE_HANDLER_KIND: Record<DivergenceKind, string> = {
  "pass-but-unflipped": "goal",
  "no-criterion": "worker",
  // ⛔ "none" is the STATIC DEFAULT, not the final word: this kind (and the other two static-none
  // kinds below) has no MECHANISM that re-gates it away, but a live `goal_ac: <this AC>` carrier
  // (status `todo`/`ready`, not body-PARKED) IS a handler — the task→worker pipeline that lands the
  // work making the criterion pass. 2026-12-28 (gap-meta-parkedapplies): `handlerKindFor` had only
  // read the link reading for `active-but-failing`, so an achieved-but-failing AC with three live
  // carriers sat at `handler.state: absent` ("nobody owns this") — the same shape as an genuinely
  // orphaned AC, which invites duplicate repair filings and hides real ownership. The per-divergence
  // routing now upgrades ALL static-none kinds to `worker` + `taskId` when that reading proves it;
  // keep this default at "none": assuming ownership without a link is the "could not tell → it
  // exists" failure (hard rule 3b).
  "achieved-but-failing": "none",
  // ⛔ "none" on purpose: re-running an unmeasurable criterion is what the goal-driver already does
  // every round — that is the FAILING instrument, not a handler for it. No driver kind resolves
  // "this criterion could not be run"; a person must raise the deadline or repair the criterion.
  // Mapping it to "goal" would report handler.state=healthy and the probe spec would suppress it
  // as a transient window — exactly the silence this task removes.
  "not-evaluated": "none",
  // ⛔ "none" on purpose, and the reason is NOT "nobody cares": the two deterministic escapes are
  // (a) LAND the superseder so it reaches `achieved` — that is worker/fan-in work on the superseder's
  //     own task, not a goal-driver round; and (b) a PERSON retires the old AC (`superseded`), which
  //     takes it out of the committed set. Mapping this kind to "goal" would claim that re-running
  //     the goal-driver resolves it — it cannot: the goal-driver only re-gates criteria and flips an
  //     AC whose criterion passes; it never lands code. It would also make handler.state=healthy
  //     suppress the reading as a transient window, which is exactly the invisibility this kind
  //     exists to remove (same reasoning as `not-evaluated` above).
  "achieved-but-superseder-unmet": "none",
  // ⛔ "none" on purpose, and NOT because "nobody cares": an active AC whose criterion fails is a
  // commitment waiting for LANDED WORK, and no driver round lands work.
  //   · "goal" would be the 290-round silence again: the goal-driver re-gates the criterion every
  //     round and flips it only when it PASSES — a failing criterion is by definition not flipped by
  //     it — so `handler.state` would read `healthy` and the probe spec suppresses healthy handlers
  //     as a transient window. That is exactly the invisibility this kind exists to remove.
  //   · "worker" would claim a handler this reading CANNOT verify: the worker/fan-in pipeline lands
  //     work only for an AC that already has a TASK, and when this map was written `readings` carried
  //     no AC→task link — so asserting it exists would turn "I could not tell" into "it exists"
  //     (hard rule 3b). The deterministic escapes are (a) land the work that makes the criterion
  //     pass (then the goal-driver flips it), or (b) a PERSON re-scopes / retires the AC. Neither is
  //     one driver round, so `none` + `handler.state: absent` is the honest routing: escalate it.
  //
  //   ⚠️ 2026-12-10 (gap-meta-attachdivergencehandlers): "worker" is no longer unverifiable — the
  //   top-level `goal_ac:` link landed and `collectGoalAcTasks` reads it. This entry is now the
  //   STATIC DEFAULT (used when the link reading is unavailable / the caller supplied none); the
  //   per-divergence routing in `attachDivergenceHandlers` upgrades it to "worker" only when a task
  //   with `goal_ac: <this AC>` is actually in a live status. ⛔ Keep this default at "none":
  //   assuming worker ownership without a link is exactly the "could not tell → it exists" failure.
  //   ⚠️ 2026-12-21 (gap-meta-handlerstatefor): a link whose carrier is `needs-human` is neither
  //   "worker" (it will not be dispatched) nor "absent" (a person IS on it) ⇒ that case is routed to
  //   `state: "parked"` + `handler.carrier` by `handlerKindFor`. The default here stays "none".
  "active-but-failing": "none",
};

/** 由 drivers 读数派生一条偏离的处理者三态。纯函数、可枚举（⛔ 不是布尔/总数）：
 *  处理者 kind 在读数里且 running ⇒ healthy；在读数里但不跑 ⇒ stalled；不在读数里 ⇒ absent；
 *  读数整体缺失或该 kind 的 aliveness 读不出 ⇒ unreadable（⛔ 与 absent 不同取值，硬规则 3b）。 */
export function handlerStateFor(handlerKind: string, drivers: DriverReading[] | null | undefined): DivergenceHandlerState {
  if (handlerKind === "none") return "absent"; // 结构性：无处理者 ⇒ 不存在（⛔ 不是读不出）
  if (drivers == null) return "unreadable"; // 读数整体缺失 ⇒ 读不出（⛔ 不冒充 absent）
  const row = drivers.find((d) => d.kind === handlerKind);
  if (!row) return "absent"; // 读数里没有这个 driver kind ⇒ 不存在
  if (row.running === null) return "unreadable"; // 该 kind 的 aliveness 读不出
  if (row.running) return "healthy";
  return "stalled"; // 存在但不跑（含陈旧载体：进程死 ⇒ 停摆）
}

/** 处理者标识：静态映射 + **两类**由 `goal_ac` 链接读数支撑的动态判定 + 一类把
 *  `absent` 升级为具名停放的判定。
 *  ⛔ 静态 `worker`/`goal`（`no-criterion` / `pass-but-unflipped`）不参与 needs-human 升级；
 *  静态 `none` 的三个 kind（`not-evaluated` / `achieved-but-failing` /
 *  `achieved-but-superseder-unmet`）参与（gap-meta-humanheld，见下）：
 *  · `active-but-failing`：有 `goal_ac: <本 AC>` 且在办（todo/ready）的任务 ⇒ 处理者是 worker
 *    流水线，并带上是哪条任务（stalled 时 probe 才有对象可点名）；否则保持静态 "none"。
 *  · `pass-but-unflipped`：有在办载体、或已有 `done` 载体 ⇒ 维持静态 "goal"（`acCarrierGate`
 *    下一轮会给 `backed` 并翻 achieved，是真正的时延窗口）；**无在办/已 done 载体、只有
 *    `needs-human` 载体** ⇒ 返回 `carrier`（gap-meta-accarrierreading）：`acCarrierGate` 只对
 *    `backed`/`unlinked` 放行 I2 翻转，需人裁定的载体是 `not-done` ⇒ 结构上永不翻，静态
 *    `goal/healthy` 会让 probe 规格把这条偏离当瞬态窗口沉默掉（AC-1049：判据连过 19 轮、
 *    记录仍 active）。⛔ 修法不新建机制——复用 `active-but-failing` 已落地的同一份链接裁定。
 *  **「在办」= status 在流动区间 ∧ 载体未被 body `**PARKED**` 标记 ∧ 载体自己声明的依赖已满足**
 *  （gap-meta-handlerkindfor / gap-meta-handlerdependencyblock）：
 *  停放不改 frontmatter 的 status，但该载体已被派发池排除（`ready-pool-check.isParked`），
 *  它不是一条会落地的在办任务 ⇒ 报 `worker/healthy` 会把「没人会来落地」伪装成瞬态窗口。
 *  同理，`blockingDeps` 非空 ⇒ 准入判官不把它放进待派池 ⇒ 它今天也不会落地；把它读成在办同样
 *  是假象（gap-meta-handlerdependencyblock：AC-1113 / AC-1121 的载体 status `todo`、前置未满足，
 *  却读出 `worker/healthy` ⇒ probe 规格当瞬态窗口沉默）。这种载体⛔ 不落回 `none/absent`
 *  （「没人管」会诱发重复立案）：返回 `carrier: {taskId, status, blockingDeps}`（调用方落 `parked`），
 *  对象与卡因都具名。⛔ `blockingDeps` 缺失（旧调用方手工构造链接）⇒ 按「未提供」处理，行为不变。
 *  **第三个取值 `carrier`**（gap-meta-handlerstatefor）：链接载体的 status 是 `needs-human` ⇒
 *  处理者是人、对象是那条具名任务 ⇒ 返回 `carrier`（⛔ 既不落成 `none/absent`=「没人管」，
 *  也不升级成 `worker`=「在办」——两者都是把「人还没裁定」读成别的处置）。
 *  `goalAcTasks === null` ⇒ 链接读数**读不懂**：调用方必须走 `unreadable`，⛔ 不得落成 absent。
 *
 *  **静态 `none` 的 kind 也读这条 `needs-human` 链接**（gap-meta-humanheld）。静态 `none` 那句话
 *  说的是「没有机制会来消解它」，⛔ **不是**「没有人持有它」——两者此前同形：AC-1070 本轮报
 *  `handler {kind:"none", state:"absent"}`（=「没人管」），而同一轮 `goalAcTasks` 里就有一条
 *  `{ac:AC-1070, taskId:gap-ac1070-five-arm-round-never-declared, status:needs-human}` ⇒ probe
 *  只能每轮重述「立一条任务」，而人已经持有它（重复立案的诱因）。⇒ 有具名 `needs-human` 载体时返回
 *  `carrier`（调用方落 `parked`），对象是那条任务。⛔ 升级必须由一个**读到的正向事实**支撑：无该
 *  链接 ⇒ 仍落回静态 `none/absent`（「一律 parked」会把 `absent` 变成不可达取值）。静态 `worker`/
 *  `goal`（`no-criterion` / `pass-but-unflipped`）不参与：前者要的是显式立任务，后者由上两段处理。
 *
 *  **静态 `none` 的 kind 也读同一条 `live` 链接**（gap-meta-parkedapplies）。静态映射说「没有机制
 *  会来消解它」，⛔ 不是「没有人在办」：一条 status ∈ `todo`/`ready` 且未被 body-PARKED 的
 *  `goal_ac` 载体就在 worker 流水线里，正是 `active-but-failing` 已在用的那个 `live` 谓词 ⇒
 *  返回 `{kind:"worker", taskId}`（调用方按 worker 活性落 healthy/stalled，taskId 点名对象）。
 *  ⛔ 仍然是**升级**而非保底：无链接 / 只有 `done`/`superseded` 载体 / 只有 body-PARKED 载体 ⇒
 *  落回静态 `none/absent`（`absent` 必须仍可达，否则「没人管」这件事再也报不出来）。
 *
 *  **第三维：目标级待裁定**（gap-meta-handlerkindfor-2）。`goal_ac` 链接只回答「有没有一条**任务**
 *  在办」，而同一份读数里还可能有**目标级**的待裁事实：一条 `status: draft` 的 GOAL 正由人裁定
 *  **这个 AC 的 goal**（`draftGoalPendingAdjudications` 在 goal 维上读到它；采集处已按 `criteria`
 *  的 AC→goal 对应把「命中本 AC」的那条交进来，见 `AcPendingAdjudication`）。此前 handler 只读链接
 *  ⇒ 那件事在 handler 上不可见，该 AC 报 `none/absent`（=「没人管」）而人其实正在决定，probe 每轮
 *  重提同一建议（AC-968：149 轮）。⇒ 静态 `none` 的 kind 若命中该 AC 的待裁项，返回
 *  `carrier: {draftGoalId, subjectGoal}`（调用方落 `parked`）。
 *  ⛔ 只改**静态 none** 的 kind：`no-criterion`（worker）需要一次显式立任务，裁定不替代那次触发；
 *  `pass-but-unflipped`（goal）的判据既然 pass，goal-driver 下一轮就会翻它（真正的时延窗口）。
 *  ⚠️ 本维只能把 `absent` **升级**为 `parked`（一个已读到的正向事实）；它不从「没命中」反推
 *  「这个 goal 没有待裁」——决策通道读不懂这件事由 `pendingAdjudicationCause` /
 *  `recurrenceEvaluated` 承载，⛔ 不在这里冒充 absent 或 unreadable。
 *  `pendingAdjudications === undefined`（旧调用方未提供该维）⇒ 行为逐字不变。 */

/** 一条**按 AC 归约**的目标级待裁读数：`divergences` 只带 AC id，AC→goal 的对应在本轮
 *  `criteria` 里 ⇒ 由采集处（`collectReadings`）一次性对上，路由层只按 `ac` 具名匹配
 *  （⛔ 不在这里重新猜 goal，也不给 `Divergence` 加一个只服务本判定的字段）。 */
export interface AcPendingAdjudication {
  /** 命中的 AC（= 那条 draft GOAL 要裁的 goal 下的一条 AC）。 */
  ac: string;
  /** 那条 draft GOAL 的 id（人正在裁定它的去留/重定范围）。 */
  draftGoalId: string;
  /** 它要裁的 goal（由采集处的 AC→goal 对应确定）。 */
  subjectGoal: string;
}

export function handlerKindFor(
  d: Divergence,
  goalAcTasks: GoalAcTaskLink[] | null | undefined,
  pendingAdjudications?: readonly AcPendingAdjudication[],
): { kind: string; taskId: string | null; carrier?: DivergenceHandlerCarrier } {
  const staticKind = DIVERGENCE_HANDLER_KIND[d.kind];
  // 目标级待裁：按 **AC id** 具名匹配（AC→goal 的对上已在采集处完成，⛔ 不按「有这个 AC 就算」
  // 或标题/散文）。只有「静态 none」的 kind 与 `active-but-failing` 适用——`no-criterion`（worker）
  // 与 `pass-but-unflipped`（goal）另有机制（见上），裁定不替代它们（⛔ 不在这里一并 parked）。
  const parkedApplies = staticKind === "none" || d.kind === "active-but-failing";
  const acAdjudication = parkedApplies ? pendingAdjudications?.find((p) => p.ac === d.id) ?? null : null;
  const parkedOnGoal = acAdjudication
    ? {
      kind: "none",
      taskId: null,
      carrier: { draftGoalId: acAdjudication.draftGoalId, subjectGoal: acAdjudication.subjectGoal },
    }
    : null;
  const staticRoute = { kind: staticKind, taskId: null };
  if (!Array.isArray(goalAcTasks)) return parkedOnGoal ?? staticRoute;
  const onAc = goalAcTasks.filter((l) => l && l.ac === d.id);
  // 「在办」的第三个必要条件（gap-meta-handlerdependencyblock）：该载体**自己声明的依赖已满足**。
  // `status ∈ todo/ready` ∧ 未被 body-PARKED 只说明「它在流动区间且没被人按停」，⛔ 不说明「它可派发」：
  // 准入判官（`ready-pool-check.depsReadinessFor` / `driver-filters.judgeDeps`）还会因
  // `blockingDeps` 非空把它排除出待派池 ⇒ 一条依赖未满足的载体**正在等前置落地**，worker 流水线
  // 今天不会碰它。把它读成 `worker/healthy`，probe 规格就把这条偏离当「瞬态窗口 ⇒ 沉默」，
  // 于是「卡在未满足前置上的 AC」永远不报（本轮 AC-1113 的载体 status:todo，depends_on 里
  // gap-domain-history-real-project-evaluation 是 needs-human；AC-1121 的载体同样卡在
  // gap-progress-path-independent-evaluation 上 ⇒ 两条都读出 worker/healthy）。
  // ⛔ 修法不新建判定：`blockingDeps` 已由 `collectGoalAcTasks` 用同一份准入判官算出
  // （gap-meta-goalactasks），这里只是让 `live` 把它读进去（硬规则 5b：同一原则的其它适用点）。
  // `undefined`（旧调用方手工构造链接、未提供该维）⇒ 按「未提供」处理，行为与加入前一致。
  const depsSatisfied = (l: GoalAcTaskLink): boolean => !Array.isArray(l.blockingDeps) || l.blockingDeps.length === 0;
  const live = onAc.find(
    (l) => GOAL_AC_LIVE_TASK_STATUSES.includes(l.status) && l.parked !== true && depsSatisfied(l),
  );
  // 流动区间内、未被停放、**但依赖未满足** ⇒ 当前不可派发，却有一个具名对象 + 具名前因。
  // ⛔ 不得落回 `none/absent`（「没人管」）：这正是本文件反复要消除的那类误读——对象存在、
  // 卡因可枚举，只是处理者今天动不了它。⇒ 复用已有的停放载体通道（`carrier` ⇒ `state:"parked"`），
  // 并**具名点名未满足的前置**，让 probe 能说「等哪几条」，⛔ 不必再写「无法判断为何没被选中」。
  const depsBlocked = onAc.find(
    (l) => GOAL_AC_LIVE_TASK_STATUSES.includes(l.status) && l.parked !== true && !depsSatisfied(l),
  );
  const parkedOnDeps = depsBlocked
    ? {
      kind: "none",
      taskId: null,
      carrier: {
        taskId: depsBlocked.taskId,
        status: depsBlocked.status,
        // 原样带出（⛔ 不在这里重新判依赖）：它是准入判官算出的那一份，不是第二份谓词。
        blockingDeps: [...depsBlocked.blockingDeps],
      },
    }
    : null;
  // 载体停在 `needs-human` ⇒ 处理者是人，对象是这条具名任务（gap-meta-handlerstatefor）。
  // ⛔ 不得落回 `none/absent`：那段读数是「确实没人管」⇒ probe 只能每轮重述「由人裁定」而说不出
  // 对象是谁（AC-1004 已 44 轮、AC-1020 已 38 轮）——与本任务同一份读数里就有的载体同形被抹掉。
  // ⛔ 也不得升级成 `worker`：needs-human 的载体不派发，说成 worker 会把「人还没裁定」伪装成在办。
  const humanHeld = onAc.find((l) => l.status === GOAL_AC_HUMAN_HELD_TASK_STATUS);
  const parkedOnHuman = humanHeld
    ? { kind: "none", taskId: null, carrier: { taskId: humanHeld.taskId, status: humanHeld.status } }
    : null;
  if (d.kind === "active-but-failing") {
    if (live) return { kind: "worker", taskId: live.taskId };
    // 顺序：在办任务（正在落地的机制）> 具名 needs-human 任务（人已持有它）> 依赖未满足的具名载体
    // （对象与卡因都具名，只是今天不可派发）> 目标级待裁。
    return parkedOnHuman ?? parkedOnDeps ?? parkedOnGoal ?? { kind: "none", taskId: null };
  }
  if (d.kind === "pass-but-unflipped") {
    // 已有 `done` 载体 ⇒ `acCarrierGate` 给 `backed`，goal-driver 下一轮就翻 active→achieved：
    // 这是真正的时延窗口，静态 `goal`（healthy）是对的。
    if (onAc.some((l) => l.status === "done")) return { kind: staticKind, taskId: null };
    // 有在办载体 ⇒ 该任务落地（done）后闸才变 backed，同样是正常窗口。
    if (live) return { kind: staticKind, taskId: null };
    // 只有 `needs-human` 载体、或只有**依赖未满足**的载体 ⇒ 闸值 `not-done`（这两种载体都不派发、
    // 也不会自己 done）⇒ goal-driver 的 I2 分支结构上永不翻它。静态 `goal` + goal-driver 在跑
    // = healthy，而 probe 规格把 healthy 当「瞬态窗口 ⇒ 沉默」⇒ 这条永不消解的偏离每轮被抑制
    // （AC-1049：判据连过 19 轮、记录仍 active）。⇒ 复用 active-but-failing 的 parked 裁定。
    // gap-meta-handlerdependencyblock：依赖未满足的载体是同一形态的另一个来源（taskId 具名 + 前置具名）。
    return parkedOnHuman ?? parkedOnDeps ?? { kind: staticKind, taskId: null };
  }
  // 其余 kind 的处理者身份是静态的。静态 `none` 的那些（achieved-but-failing / not-evaluated /
  // achieved-but-superseder-unmet）：静态映射那句「没有机制会来消解」说的是**机制**，⛔ 不是
  // 「没有人在办」——而这里此前只读 `needs-human` / 目标级待裁两维，**已读到的在办链接却不看** ⇒
  // 一条 `ready`（或 `todo`）、带 `goal_ac: <本 AC>`、未被 body `**PARKED**` 的载体正在 worker
  // 流水线里跑，该 AC 仍报 `none/absent`（=「没人管」），与真正无人认领的 AC 同形（硬规则 3b）
  // ⇒ 诱发重复立案、抹掉真实 owner（gap-meta-parkedapplies：AC-1090/1091/1092 本轮即此形态）。
  // 修法是复用 `active-but-failing` 的同一份链接裁定（同一个 `live` 谓词：status ∈ todo/ready ∧
  // 未被 body-PARKED），⛔ 不新建机制、⛔ 不加第二份谓词。
  if (staticKind !== "none") return { kind: staticKind, taskId: null };
  // 顺序与 `active-but-failing` 一致：在办载体（正在落地的机制）> 具名 needs-human 任务
  // （人已持有它）> 依赖未满足的具名载体（对象与卡因都具名，今天不可派发）> 目标级待裁。
  // 都没有才落回静态 none/absent（「升级」必须由一个读到的正向事实支撑，⛔ 不得把所有静态 none
  // 一律报成有主）。
  if (live) return { kind: "worker", taskId: live.taskId };
  return parkedOnHuman ?? parkedOnDeps ?? parkedOnGoal ?? { kind: staticKind, taskId: null };
}

/** 把 goal 维的待裁读数归约到 AC 维（`divergences` 按 AC 派生，`handlerKindFor` 只认 AC id）：
 *  AC→goal 的对应取自**同一轮** `criteria`（⛔ 不重读 store、不从标题/散文猜 id）。
 *  没有命中任何待裁项的 AC 不出现（不是空占位）；`goal` 读不出的 AC 不参与（目标级事实适用不到它）。 */
function pendingAdjudicationsForCriteria(
  criteria: ReadonlyArray<{ id: string; goal: string | null }>,
  pending: readonly PendingAdjudication[],
): AcPendingAdjudication[] {
  if (pending.length === 0) return [];
  const byGoal = new Map(pending.map((p) => [p.subjectGoal, p]));
  const out: AcPendingAdjudication[] = [];
  for (const c of criteria) {
    const p = c.goal == null ? undefined : byGoal.get(c.goal);
    if (p === undefined) continue;
    out.push({ ac: c.id, draftGoalId: p.draftGoalId, subjectGoal: p.subjectGoal });
  }
  return out;
}

/** 给每条偏离附上机械可算的处理者信息 handler = {kind, state, [taskId], [carrier]}（纯函数，不改输入）。
 *  第三参数是 AC→任务链接读数（`collectGoalAcTasks` 的结果）：
 *   · 数组（可空）= 已读全 ⇒ 按链接升级 `active-but-failing`（在办 ⇒ worker）、
 *     `pass-but-unflipped`（无在办/已 done 载体、只有 needs-human 载体 ⇒ `state:"parked"` +
 *     具名 `carrier`；有在办或已有 done 载体 ⇒ 静态 goal），以及静态 `none` 的三个 kind
 *     （`not-evaluated` / `achieved-but-failing` / `achieved-but-superseder-unmet`：有在办且
 *     **依赖已满足**且未 body-PARKED 的载体 ⇒ `worker` + `taskId`（同 `active-but-failing` 的
 *     `live` 判定，gap-meta-parkedapplies）；否则有具名 needs-human 载体 ⇒ `parked` + 该 `carrier`；
 *     **否则有依赖未满足的载体 ⇒ `parked` + `carrier:{taskId, status, blockingDeps}`**
 *     （gap-meta-handlerdependencyblock——它今天不可派发，报 `worker/healthy` 会被当瞬态窗口沉默，
 *     报 `absent` 又会把具名对象说成「没人管」）；都没有 ⇒ `absent`——gap-meta-humanheld）的处理者；
 *   · `null` = 读不懂 ⇒ `active-but-failing` 的 handler.state 是独立取值 `unreadable`（硬规则 3b：
 *     ⛔ 不冒充 absent =「确实没人管」——也⛔ 不冒充 parked =「停在人手上」）。`pass-but-unflipped`
 *     保持静态 goal：**读不懂≠停在人手上**（硬规则 3b），而「链接读数读不出」这件事由
 *     `readings.goalAcTasks.evaluated:false` 自己承载，⛔ 不拿它冒充一条具名 carrier；
 *   · `undefined` = 调用方未提供该维度（旧签名 / 不判链接的调用点）⇒ 静态映射，行为不变。
 *  第四参数是**按 AC 归约**的目标级待裁读数（gap-meta-handlerkindfor-2，见 `handlerKindFor` 与
 *  `AcPendingAdjudication`）：命中本 AC ⇒ `state:"parked"` + `carrier:{draftGoalId, subjectGoal}`
 *  （静态-none 的 kind 与 `active-but-failing` 都适用；更具体的在办任务 / needs-human 任务优先）。
 *  `undefined` 或空表 ⇒ 不参与，行为逐字不变。 */
export function attachDivergenceHandlers(
  divergences: Divergence[],
  drivers: DriverReading[] | null | undefined,
  goalAcTasks?: GoalAcTaskLink[] | null,
  pendingAdjudications?: readonly AcPendingAdjudication[],
): Divergence[] {
  return divergences.map((d) => {
    if (d.kind === "active-but-failing" && goalAcTasks === null) {
      return { ...d, handler: { kind: "none", state: "unreadable" as const } };
    }
    const { kind, taskId, carrier } = handlerKindFor(d, goalAcTasks, pendingAdjudications);
    // `parked` 不是 driver 活性的读数（处理者是人）⇒ ⛔ 不经过 handlerStateFor：那条函数回答
    // 「这个 driver kind 在不在跑」，对「人在等裁定」只能答 absent，正是本任务要消除的误读。
    const handler: DivergenceHandler = carrier
      ? { kind, state: "parked", carrier }
      : { kind, state: handlerStateFor(kind, drivers) };
    if (taskId !== null) handler.taskId = taskId;
    return { ...d, handler };
  });
}

// ── 重复计数（从自己的载体机械算出） ✦ 已整体迁出 → ./meta-round-carrier.ts────────────────────────────────────────────
// 载体路径 + 三态读取 + 重复算术是一个闭包 ⇒ 本文件只做再导出（公开面逐键不变），实现在 ./meta-round-carrier.ts。
export {
  ROUND_CARRIER_REL,
  computeDivergenceRecurrence,
  divergenceKey,
  extractJudgeRounds,
  readMetaCarrier,
  readRoundCarrier,
} from "./meta-round-carrier.ts";
export type { DivergenceRecurrence, RoundCarrierRead } from "./meta-round-carrier.ts";

// ── 时序派生层（gap-meta-readings-no-timeseries-derivation） ✦ 已整体迁出 → ./meta-timeseries-signals.ts──────
// 纯函数、零 in-file 依赖 ⇒ 本文件只做再导出（公开面逐键不变），实现在 ./meta-timeseries-signals.ts。
export {
  GOAL_ROUND_CARRIER_REL,
  SPAWN_ZERO_OUTPUT_THRESHOLD,
  VERDICT_UNCHANGED_THRESHOLD,
  absentStreak,
  deriveGoalCarrierSignals,
  goalRingRoundAborted,
  goalRingValue,
  unchangedStreak,
} from "./meta-timeseries-signals.ts";
export type { StreakMode, StreakResult, TimeSeriesSignal } from "./meta-timeseries-signals.ts";

// ── 第七类读数：动作记录失败聚合（GOAL-014 选项①，gap-meta-driver-action-record-failure-aggregation-reading）──
// 缺口（GOAL-014 实证 2026-09-10）：6 个互不相同的会话各自撞同一错误（`Unknown skill` 类）
// 合计 12+ 次、各自现场回退，**没有任何机件把这 12 次汇总成一个信号**。前六类读数（criteria/
// drivers/syncHealth/metaRecords/inertCheckers/focus）**全部读状态载体**；本类是第一类读
// **动作记录**（会话语料）的读数。⛔ inertCheckers 管的是方向相反的东西（从不报红的惰性守卫）。
//
// 成本结构（2026-09-12 本机实测，写进本任务体作为阈值定值依据）：
//   · 语料规模：`get_session_directory` = 5513 文件 / 3.93 GB（quay 项目，顶层 + subagent）。
//   · 单次全量扫描 `query_session_signals type=errors` 实测 **≥15 分钟**（见任务体实测读数）。
//   · ⚠️ `since` **不降低扫描成本**：meta-cc 的时间过滤在【全量载入之后】逐条判定
//     （internal/mcp/executor/provider_query.go:`runProviderJQ`/`inTimeRange`），不是文件级预过滤
//     ⇒ GOAL-014 成本约束里「读语料必须增量（since = 上轮时刻）」在机制上落不了地。
//     **本读数的成本控制只能靠【缓存 + TTL】**，⛔ 不是靠缩小窗口。首版即按此实现。
//
// 形态（三条硬纪律）：
//   ① 三态互不同形（硬规则 3b）：`crossed`（有越阈项）/ `none`（无越阈项）/ `not-evaluated`
//      （语料读不到、或阈值未配置）。`aggregates` 为 **null ⇔ not-evaluated**——⛔ 绝不与
//      `[]`（**查过**、本轮无命中）共用取值：前者是「没查成」，后者是「查成了、没有」。
//   ② digest 只取【越阈项的签名】与三态 token，⛔ **原始计数一律不进**——计数每轮都可能变，
//      进了摘要会让变化检测闸恒为真、每轮烧 LLM（硬规则 4 推论一；同 staleSecs/repeatCount 的纪律）。
//   ③ 阈值 ⛔ **不写字面量**（硬规则 4 推论二）：从 `.quay/config.yml` 的 `action_record_failures:`
//      段读；未配置 ⇒ 走 `not-evaluated` + 独立 reason，**不设「恰好合理」的默认值**。

/** 动作记录扫描结果的载体（gitignored 运行时状态，与轮载体分开——它是【缓存】不是【记录】）。 */
export const ACTION_RECORD_SCAN_REL = path.join(".quay", "action-record-scan.json");

/** 一条动作记录失败（= meta-cc `query_session_signals type=errors` 结果里的一条记录；
 *  其**实际交付形态**是投影后的 `{category, error_text, session_id, timestamp, tool_name}`，
 *  ⛔ 不是原始 transcript 的 `message.content[].is_error` —— 见 `errorTextsFromRecord`）。
 *  `signature` 是归一化后的错误签名（同一错误的多次出现归到同一个键）；`sessionId` 是
 *  【跨会话】这个维度的承载——聚合要数的是「命中几个不同会话」，⛔ 不是「总共几条」。 */
export interface ActionFailureRecord {
  sessionId: string;
  signature: string;
  /** 原始错误文本的截断样例（给人看「这是什么错」；⛔ 不进 digest）。 */
  example: string;
  ts: string | null;
}

/** 一个聚合项 = 一个错误签名 × 其跨会话命中面。⛔ 不是布尔。 */
export interface ActionFailureAggregate {
  signature: string;
  /** 命中会话数（去重后的 sessionId 个数）。 */
  sessions: number;
  /** 总次数（含同一会话内重复）。 */
  count: number;
  /** 是否越过本轮阈值（阈值由调用侧给定，⛔ 本函数内无字面量）。
   *  `null` = 阈值**尚未配置** ⇒ 不给越阈判定（⛔ 不与 `false`「查过、未越阈」同形，硬规则 3b）。 */
  crossed: boolean | null;
  /** 一条原始错误样例（截断）——SPEC §5.3：枚举对象、给指引，⛔ 不只给一个标量。 */
  example: string;
}

/** 第七类读数。状态见文件段注释①。
 *  ⚠️ `unthresholded` 是 AC3 三态之外的第四态，**必须存在**：本任务明令「⛔ 不定阈值数值——
 *  实测出的扫描耗时与命中率写进任务体后阈值才有依据」。若没有这一态，唯一的选择就是要么
 *  凭空定一个数（违反硬规则 4 推论一/二），要么把真实扫到的清单丢掉（AC7 落空）。
 *  ⇒ 把【扫描】（成本旋钮）与【越阈判定】（判断旋钮）**解耦**：扫描照跑、清单照出，
 *  只是 `crossed` 为 null——「我看见了什么」与「我判它越没越阈」是两件事。 */
export interface ActionFailureReading {
  state: "crossed" | "none" | "unthresholded" | "not-evaluated";
  /** null ⇔ not-evaluated（⛔ 与「查过、无命中」的 [] 不同形）。 */
  aggregates: ActionFailureAggregate[] | null;
  /** not-evaluated 的成因（语料读不到 / 阈值未配置 / 扫描失败）——同一 state 下成因可区分。 */
  reason: string | null;
  scannedAt: string | null;
  scanMs: number | null;
  since: string | null;
  recordsScanned: number | null;
  /** 本轮生效的阈值；null = 未配置（不与任何数值同形）。 */
  thresholdSessions: number | null;
}

/** 轮记录里 `actionRecordFailures` 的投影——**产出侧去重**（gap-meta-actionrecordfailures-aggregates-
 *  embedded-every-round）。缺陷原样：每轮把整份 `aggregates` 原样塞进 `.quay/meta-driver-round.jsonl`
 *  （生产实测单条 **1,258,751 B / 2,617 项**，带该字段的 2,289 条记录占轮载体 99.7% 的字节），
 *  而扫描结果早已缓存（同一份数组 sha256 前缀逐轮相同）⇒ 同一份 1.26 MB 被逐轮重写。
 *  ⇒ 轮记录只写**摘要**；全量清单的单一真源是缓存载体 `.quay/action-record-scan.json`，
 *  由 `readActionFailureAggregates()`（**唯一读取器**，委托既有聚合实现）取回。
 *
 *  ⛔ 三态不被压平（硬规则 3b）：`aggregateCount` / `crossedCount` / `aggregateDigest` 在
 *  not-evaluated 时均为 `null`（⛔ 不与 0 / 空哈希同形）；未配阈值的 `unthresholded` 下
 *  `crossedCount` 也是 `null`（那不是一个可取假的判定）。`state` 与 `reason` 原样保留，
 *  四态在摘要上仍可区分。 */
export interface ActionFailureRoundProjection {
  state: ActionFailureReading["state"];
  reason: string | null;
  scannedAt: string | null;
  thresholdSessions: number | null;
  recordsScanned: number | null;
  /** 清单条数；null ⇔ not-evaluated（⛔ 不与「查过、零条」同形）。 */
  aggregateCount: number | null;
  /** 越阈条数；null ⇔ not-evaluated **或** 未配置阈值（`unthresholded` 下 crossed 恒为 null）。
   *  ⛔ 不报 0——0 是「查过、没有越阈项」这个**可取假**的读数。 */
  crossedCount: number | null;
  /** 全量清单的内容哈希（确定性序列化，见 `aggregateActionFailures` 的排序纪律）；null ⇔ not-evaluated。
   *  消费者可用它核对缓存载体是否仍是本轮看到的那一份（载体被重扫后哈希会变）。 */
  aggregateDigest: string | null;
  /** 全量清单的单一真源：缓存载体（相对 workspace root 的路径），经 `readActionFailureAggregates()`
   *  取回完整 `aggregates`。⛔ 不做「引用某条历史轮记录」——那条记录会被 retention 归档。 */
  aggregatesRef: string;
}

/** 全量清单的**内容哈希**。确定性的前提是 `aggregateActionFailures` 的排序确定性
 *  （同语料 ⇒ 同清单 ⇒ 同哈希）。`aggregates === null`（未评估）⇒ `null`，⛔ 不退化成空数组的哈希。 */
export function actionFailureAggregateDigest(aggregates: ActionFailureAggregate[] | null): string | null {
  if (!Array.isArray(aggregates)) return null;
  return createHash("sha256").update(JSON.stringify(aggregates)).digest("hex").slice(0, 16);
}

/** 第七类读数 → 轮记录投影（见 `ActionFailureRoundProjection`）。纯函数：不读盘、不改入参。 */
export function projectActionFailureReading(r: ActionFailureReading): ActionFailureRoundProjection {
  const aggregates = Array.isArray(r?.aggregates) ? r.aggregates : null;
  const crossed = aggregates === null ? null : aggregates.filter((a) => a.crossed === true).length;
  return {
    state: r.state,
    reason: r.reason ?? null,
    scannedAt: r.scannedAt ?? null,
    thresholdSessions: r.thresholdSessions ?? null,
    recordsScanned: r.recordsScanned ?? null,
    aggregateCount: aggregates === null ? null : aggregates.length,
    crossedCount: aggregates === null || r.state === "unthresholded" ? null : crossed,
    aggregateDigest: actionFailureAggregateDigest(aggregates),
    aggregatesRef: ACTION_RECORD_SCAN_REL,
  };
}

/** 全量清单的**唯一读取器**：轮记录只带摘要（见 `ActionFailureRoundProjection`）时，消费方经本函数
 *  取回完整 `aggregates`。委托 `collectActionRecordFailures`——⛔ 不另写一份「读载体 + 聚合」逻辑：
 *  那会在下一次改聚合规则时与产出侧静默分叉（硬规则 5b 的形态）。
 *  `allowScan:false`：读轮记录 ⛔ 不得触发 ≥15 分钟的真语料扫描（那是运维动作，
 *  `--scan-action-records` 是它的入口）；载体缺失/读不懂时如实返回 not-evaluated。 */
export async function readActionFailureAggregates(
  root: string,
  opts: { now?: number; cfg?: ActionRecordConfig } = {},
): Promise<ActionFailureReading> {
  return collectActionRecordFailures(root, { now: opts.now, cfg: opts.cfg, allowScan: false });
}

/** `.quay/config.yml` 的 `action_record_failures:` 段。全部可缺省（⛔ 无字面量默认值，
 *  硬规则 4 推论二）：缺 ⇒ null，调用侧据此走 not-evaluated 而不是拿一个「恰好合理」的数。 */
export interface ActionRecordConfig {
  minSessions: number | null;
  windowMs: number | null;
  scanTtlMs: number | null;
  scanTimeoutMs: number | null;
}

/** 解析时长字面量（`30m`/`12h`/`7d`/裸数字=毫秒）。⛔ 只解析，不给默认值。 */
export function parseDurationMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/i);
    if (m) {
      const mult = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2].toLowerCase() as "ms" | "s" | "m" | "h" | "d"];
      return Number(m[1]) * mult;
    }
  }
  return null;
}

/** 读 `.quay/config.yml` 的 `action_record_failures:` 段。读不到 / 段缺失 / 键缺失 ⇒ 对应字段 null
 *  （⛔ 不抛、⛔ 不回退到任何数值默认——见硬规则 4 推论二）。 */
export function readActionRecordConfig(root: string): ActionRecordConfig {
  const out: ActionRecordConfig = { minSessions: null, windowMs: null, scanTtlMs: null, scanTimeoutMs: null };
  let parsed: unknown;
  try {
    parsed = YAML(fs.readFileSync(path.join(root, ".quay", "config.yml"), "utf8"));
  } catch { return out; }
  const sec = parsed && typeof parsed === "object"
    ? (parsed as Record<string, unknown>).action_record_failures
    : undefined;
  if (!sec || typeof sec !== "object") return out;
  const s = sec as Record<string, unknown>;
  const ms = s.min_sessions;
  if (typeof ms === "number" && Number.isInteger(ms) && ms >= 1) out.minSessions = ms;
  out.windowMs = parseDurationMs(s.window);
  out.scanTtlMs = parseDurationMs(s.scan_ttl);
  out.scanTimeoutMs = parseDurationMs(s.scan_timeout);
  return out;
}

/** 归一化错误签名：把每次出现都不同、但**不改变错误身份**的部分抹掉
 *  （commit sha / uuid / 数字 / 路径 / 引号内的一次性内容），保留错误本身的措辞。
 *  ⛔ 这一步是「同错误」可聚合的前提——不归一化则每次报错都是新签名，清单恒为全 1。 */
export function errorSignature(text: string): string {
  let s = String(text ?? "");
  s = s.replace(/\s+/g, " ").trim();
  // commit sha / uuid 片段（先于纯数字，长跑优先）。要求命中里【含数字】——否则英文里
  // 恰好由 a–f 组成的普通词（`defaced`/`acceded`）会被当成 sha 抹掉，把不同错误并成一个签名。
  s = s.replace(/\b[0-9a-f]{7,40}\b/gi, (m) => (/\d/.test(m) ? "<hex>" : m));
  // 退出码是失败的【类别】，不是一次性取值：137(SIGKILL/OOM 形) / 124(timeout) / 1|2(普通失败)
  // 是不同失败类别，抹成 <n> 会把它们并成一个签名（实测 2026-10-11：`Exit code <n>` 一组 160 条，
  // 覆盖 144/1/123/2/255/137/5/124/7 九个码）。开头的 `Exit code N` 逐字摘出，其余照常归一化。
  const exitCode = s.match(/^Exit code (\d+)/);
  if (exitCode) s = "\u0001" + s.slice(exitCode[0].length); // 占位符不含数字 ⇒ 下面规则命中不到
  s = s.replace(/\d+/g, "<n>");                       // 行号 / 计数 / 时间戳数字
  s = s.replace(/(?:\/[\w.@+-]+){2,}/g, "<path>");    // 路径
  s = s.replace(/["'`][^"'`]{24,}["'`]/g, "<quoted>"); // 一次性长引文
  if (exitCode) s = exitCode[0] + s.slice(1);         // 原样接回退出码 token
  return s.slice(0, 200);
}

/** 产出扫描载体的**抽取器身份**：抽取+归一化管线（记录解包 → 逐条错误正文 → 签名归一化）源码
 *  的指纹。⚠️ 用源码指纹而**不是**手写版本号——手写号改了代码却忘记 bump 时，被取代的实现写的
 *  旧载体仍会被当作新鲜读数服务出去，而那正是本任务的缺陷（2026-11-06：`error_text` 支路修好前
 *  写下的零记录载体，18.8 h 后被当成「查过、干净」）。源码指纹自动跟随实现：管线任一环变了 ⇒
 *  指纹变 ⇒ 旧载体不再被采信（保守方向只是一次多余重扫，⛔ 不会静默放行）。
 *  `Function.prototype.toString()` 在同一构建里稳定（同一源码 ⇒ 同一指纹）。 */
export const ACTION_RECORD_EXTRACTOR_ID: string = createHash("sha256")
  .update([extractActionFailureRecords, mcpResultRecords, errorTextsFromRecord, flattenContentText, errorSignature]
    .map((f) => f.toString()).join("\n"))
  .digest("hex")
  .slice(0, 16);

/** 从 meta-cc `query_session_signals type=errors` 的查询结果里抽动作记录。
 *  ⛔ **返回 null 与返回 [] 不同义**（硬规则 3b）：null = 这坨结果我**读不懂**（形状不认识 /
 *  没有可解析的载荷），[] = 读懂了、里面**没有**错误记录。⚠️ 调用侧（`aggregateActionFailures`）
 *  对 [] 仍走 not-evaluated：见那里的注释——「读到零条」与「查过、干净」不可分。 */
export function extractActionFailureRecords(queryResult: unknown): ActionFailureRecord[] | null {
  const records = mcpResultRecords(queryResult);
  if (records === null) return null;
  const out: ActionFailureRecord[] = [];
  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    const r = rec as Record<string, unknown>;
    const sessionId = String(r.sessionId ?? r.session_id ?? r.threadId ?? "");
    const ts = typeof r.timestamp === "string" ? r.timestamp : null;
    // 归一化后的记录形态各版本可能不同 ⇒ 逐条【枚举】候选承载点，⛔ 不赌单一键名。
    for (const err of errorTextsFromRecord(r)) {
      if (!sessionId) continue;
      out.push({ sessionId, signature: errorSignature(err), example: err.replace(/\s+/g, " ").trim().slice(0, 300), ts });
    }
  }
  return out;
}

/** 「读不懂」时的形状提示：把信封的顶层键与 mode 打出来，⛔ 不打印内容（可能很大 / 含隐私）。
 *  用途是把「解析器少了一支」与「语料真的读不到」在**故障信息里**就分开——两者的处置完全不同。 */
export function describeResultShape(queryResult: unknown): string {
  try {
    const content = (queryResult as Record<string, unknown>)?.content;
    if (!Array.isArray(content)) return "no content[]";
    const t = (content[0] as Record<string, unknown>)?.text;
    if (typeof t !== "string") return "content[0].text not a string";
    const j = JSON.parse(t) as Record<string, unknown>;
    if (Array.isArray(j)) return `payload=array(len=${j.length})`;
    return `payload keys=${Object.keys(j).join(",")} mode=${String(j.mode)}`;
  } catch (e) {
    return `shape probe failed: ${(e as Error).message}`;
  }
}

/** 从一条会话记录里枚举全部错误文本。**枚举**候选承载点，⛔ 不赌单一键名/单一形态：
 *   ① meta-cc `query_session_signals type=errors` 的**实际交付形态**（2026-11-06 对活语料实测，
 *      逐字取自 `meta-cc` 的返回）：
 *        `{category, error_text, session_id, timestamp, tool_name}`
 *      —— `error_text` 才是本条记录的错误正文；**没有** `message.content[].is_error`。
 *      ⛔ 漏掉这一支 = 逐条静默跳过 ⇒ 整类读数恒报 `none` 且与「查过、没有重复失败」同形
 *      （硬规则 3b 的镜像：读到了语料、一个字段都没认出、报「检查通过」）。
 *   ② 原始 transcript 形态：`message.content[]` 里 `is_error:true` 的 tool_result（本函数首版的
 *      唯一一支；仍是 meta-cc 某些视图/版本可能交付的形状，保留）。
 *   ③ 规范化 provider 形态：字符串 `error` / `error_message`。
 *  读不出任何结构 ⇒ []（本条记录没贡献），⛔ 不抛。 */
function errorTextsFromRecord(rec: Record<string, unknown>): string[] {
  const out: string[] = [];
  // ② 原始 transcript 形态
  const msg = rec.message;
  const content = msg && typeof msg === "object" ? (msg as Record<string, unknown>).content : undefined;
  if (Array.isArray(content)) {
    for (const c of content) {
      if (!c || typeof c !== "object") continue;
      const cc = c as Record<string, unknown>;
      if (cc.is_error !== true) continue;
      const text = flattenContentText(cc.content);
      if (text.trim()) out.push(text);
    }
  }
  if (out.length > 0) return out;
  // ①/③ 投影形态 / 规范化形态——逐条枚举候选键名（⛔ 不赌单一键名）。
  for (const k of ["error_text", "errorText", "error", "error_message", "errorMessage"]) {
    const v = rec[k];
    if (typeof v === "string" && v.trim()) { out.push(v); break; }
  }
  return out;
}

/** `content` 可能是字符串，或 `[{type:"text",text}]` 数组。压平成一段文本。 */
function flattenContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((x) => (x && typeof x === "object" ? String((x as Record<string, unknown>).text ?? "") : String(x ?? "")))
      .join(" ");
  }
  if (content && typeof content === "object") return String((content as Record<string, unknown>).text ?? "");
  return "";
}

/** 从 MCP `tools/call` 的 result 信封里取出【记录数组】。⛔ 取不出 ⇒ null（读不懂，不是「没有」）。
 *  meta-cc 的 `content[0].text` 是一段 JSON 字符串；不同工具分别返回数组或 `{records:[…]}` 形对象。 */
function mcpResultRecords(queryResult: unknown): Array<Record<string, unknown>> | null {
  let payload = queryResult;
  // content[0].text → JSON 字符串
  const content = payload && typeof payload === "object" ? (payload as Record<string, unknown>).content : undefined;
  if (Array.isArray(content)) {
    const texts = content
      .map((c) => (c && typeof c === "object" ? (c as Record<string, unknown>).text : undefined))
      .filter((t): t is string => typeof t === "string");
    if (texts.length > 0) {
      try { payload = JSON.parse(texts.join("")); } catch { return null; }
    }
  }
  // 信封可能再包一层 structuredContent（⛔ 不赌单一形态）。
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const sc = (payload as Record<string, unknown>).structuredContent;
    if (sc !== undefined) payload = sc;
  }
  if (Array.isArray(payload)) return payload as Array<Record<string, unknown>>;
  if (payload && typeof payload === "object") {
    const o = payload as Record<string, unknown>;
    // meta-cc 的 hybrid output（internal/mcp/response/adapter.go）：结果大到超过阈值时走
    // `file_ref` 模式——信封里给 `file_ref.path`，**记录本体在那个 JSONL 临时文件里**。
    // ⚠️ 实测（2026-09-12）：不处理这一支时，全量扫描（>inline 阈值）永远解析不出来，
    // 本读数会恒报 corpus-unreadable——而它看起来像「语料读不到」，不像「解析器少了一支」。
    // 读它 = 读 meta-cc 自己的交付形态（⛔ 不是手搓语料解析）。
    const fr = o.file_ref;
    if (fr && typeof fr === "object") {
      const p = (fr as Record<string, unknown>).path;
      if (typeof p !== "string" || !p) return null;
      let text: string;
      try { text = fs.readFileSync(p, "utf8"); } catch { return null; }
      const rows: Array<Record<string, unknown>> = [];
      for (const line of text.split("\n")) {
        const t = line.trim();
        if (!t) continue;
        try { rows.push(JSON.parse(t) as Record<string, unknown>); } catch { return null; }
      }
      return rows;
    }
    for (const k of ["records", "results", "data", "items"]) {
      const v = o[k];
      if (Array.isArray(v)) return v as Array<Record<string, unknown>>;
    }
  }
  return null;
}

/** 纯聚合：动作记录 → 按「同错误 × 跨会话」聚合的清单。⛔ 排序确定性（digest 稳定性靠它：
 *  同一份语料 ⇒ 同一份清单 ⇒ 同一份签名序列）。`records === null`（读不懂）⇒ not-evaluated。
 *
 *  ⚠️ **零记录同样 ⇒ not-evaluated**（硬规则 3b，2026-11-06 实证）：`[]` 与「查过、干净」同形，
 *  但产生 `[]` 的成因至少两种——语料真的没有错误，**或者**抽取器一条都没认出（那一版只认
 *  `message.content[].is_error`，而 meta-cc 实际交付的是投影形态 `error_text` ⇒ 逐条静默跳过）。
 *  两者在读数上不可分，所以「零记录」不是一个可取假的测量，不能报成合格侧。它有自己的
 *  reason（`empty-corpus:`），与「读不懂」（`corpus-unreadable:`）同 state 但成因可区分。 */
export function aggregateActionFailures(
  records: ActionFailureRecord[] | null,
  opts: { minSessions: number | null; scannedAt?: string | null; scanMs?: number | null; since?: string | null; reason?: string | null },
): ActionFailureReading {
  const meta = {
    scannedAt: opts.scannedAt ?? null,
    scanMs: opts.scanMs ?? null,
    since: opts.since ?? null,
    thresholdSessions: opts.minSessions,
  };
  if (records === null) {
    return { state: "not-evaluated", aggregates: null, reason: opts.reason ?? "corpus-unreadable", ...meta, thresholdSessions: null };
  }
  if (records.length === 0) {
    // ⛔ 不并入下面的 none 分支：零记录不是「查过、干净」的证据（见函数注释）。
    return {
      state: "not-evaluated", aggregates: null,
      reason: opts.reason ?? "empty-corpus: scan yielded 0 records — indistinguishable from an extractor that recognized nothing",
      ...meta, recordsScanned: 0,
    };
  }
  const bySig = new Map<string, { sessions: Set<string>; count: number; example: string }>();
  for (const r of records) {
    if (!r.signature) continue;
    let e = bySig.get(r.signature);
    if (!e) { e = { sessions: new Set<string>(), count: 0, example: r.example }; bySig.set(r.signature, e); }
    e.sessions.add(r.sessionId);
    e.count++;
  }
  const min = opts.minSessions;
  const aggregates: ActionFailureAggregate[] = [...bySig.entries()]
    .map(([signature, e]) => ({
      signature, sessions: e.sessions.size, count: e.count,
      crossed: min === null ? null : e.sessions.size >= min, example: e.example,
    }))
    // 确定性排序：越阈的在前，再按 会话数 desc / 次数 desc / 签名 asc——⛔ 不依赖 Map 插入序
    // （digest 的稳定性靠它：同一份语料必须给出同一个签名序列）。
    .sort((a, b) => (Number(b.crossed ?? false) - Number(a.crossed ?? false)) || (b.sessions - a.sessions) || (b.count - a.count) || (a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0));
  const state: ActionFailureReading["state"] = min === null
    ? "unthresholded"
    : aggregates.some((a) => a.crossed) ? "crossed" : "none";
  return { state, aggregates, reason: opts.reason ?? null, ...meta, recordsScanned: records.length };
}

/** meta-cc MCP 可执行文件的定位（单一真相源）。优先级：`QUAY_META_CC_MCP` 显式覆盖 →
 *  `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/bin/meta-cc-mcp`（取最高版本）→
 *  `~/.local/share/meta-cc/bin/meta-cc-mcp`（meta-cc 当前安装落点）→
 *  `~/.local/bin/meta-cc-mcp`（meta-cc 旧 `make install` 落点）。
 *  ⛔ 找不到 ⇒ null（调用侧转 not-evaluated，⛔ 不是「没有重复失败」）。 */
export function locateMetaCcMcp(env: Record<string, string | undefined> = process.env, home: string = os.homedir()): string | null {
  const explicit = env.QUAY_META_CC_MCP;
  if (explicit && fs.existsSync(explicit)) return explicit;
  const found: string[] = [];
  const cacheRoot = path.join(home, ".claude", "plugins", "cache");
  try {
    for (const mk of fs.readdirSync(cacheRoot)) {
      for (const pl of fs.readdirSync(path.join(cacheRoot, mk))) {
        const plDir = path.join(cacheRoot, mk, pl);
        let versions: string[];
        try { versions = fs.readdirSync(plDir); } catch { continue; }
        for (const v of versions) {
          const bin = path.join(plDir, v, "bin", "meta-cc-mcp");
          if (pl.startsWith("meta-cc") && fs.existsSync(bin)) found.push(bin);
        }
      }
    }
  } catch { /* 无 cache 目录 ⇒ 继续走下一个候选 */ }
  const share = path.join(home, ".local", "share", "meta-cc", "bin", "meta-cc-mcp");
  if (fs.existsSync(share)) found.push(share);
  const local = path.join(home, ".local", "bin", "meta-cc-mcp");
  if (fs.existsSync(local)) found.push(local);
  if (found.length === 0) return null;
  // 版本比较按【路径里的数字段】降序，取最高——⛔ 不按字典序（"3.10" < "3.9" 会选错）。
  return found.sort((a, b) => versionKey(b) - versionKey(a))[0];
}

function versionKey(p: string): number {
  const m = p.match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? Number(m[1]) * 1e6 + Number(m[2]) * 1e3 + Number(m[3]) : 0;
}

/** 经 MCP stdio 调 meta-cc 的一个工具，返回 `result` 信封（⛔ 不是 tools/list 那种协议层东西）。
 *  失败/超时/协议错 ⇒ `{ok:false, reason}`——**独立取值**，⛔ 不返回 null 冒充空结果（硬规则 3b）。
 *  `timeoutMs: null` = 不设超时（⛔ 不写有限默认值：成本结构未实测前不设阈值，硬规则 4 推论一）。 */
export async function callMetaCcTool(opts: {
  binary: string; tool: string; args: Record<string, unknown>; cwd: string; timeoutMs: number | null;
}): Promise<{ ok: true; result: unknown } | { ok: false; reason: string }> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(opts.binary, [], { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      resolve({ ok: false, reason: `spawn failed: ${(e as Error).message}` });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (r: { ok: true; result: unknown } | { ok: false; reason: string }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
      resolve(r);
    };
    if (opts.timeoutMs !== null && Number.isFinite(opts.timeoutMs)) {
      timer = setTimeout(() => finish({ ok: false, reason: `scan timeout after ${opts.timeoutMs}ms (SIGKILL)` }), opts.timeoutMs);
    }
    child.on("error", (e) => finish({ ok: false, reason: `spawn error: ${e.message}` }));
    child.on("close", () => finish({ ok: false, reason: `server exited before responding (stderr: ${stderr.trim().slice(0, 200)})` }));
    child.stdout?.on("data", (d) => {
      stdout += String(d);
      // meta-cc 的日志也走 stdout ⇒ 逐行找【带我们 id 的那一行】，⛔ 不解析整屏。
      for (const line of stdout.split("\n")) {
        const t = line.trim();
        if (!t.startsWith("{")) continue;
        let j: unknown;
        try { j = JSON.parse(t); } catch { continue; }
        const o = j as Record<string, unknown>;
        if (o.id !== 2) continue;
        if (o.error) { finish({ ok: false, reason: `tool error: ${JSON.stringify(o.error).slice(0, 300)}` }); return; }
        finish({ ok: true, result: o.result });
        return;
      }
    });
    child.stderr?.on("data", (d) => { stderr += String(d); });
    const write = (o: unknown) => { try { child.stdin?.write(JSON.stringify(o) + "\n"); } catch { /* 写失败由 close/timeout 兜底 */ } };
    write({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "quay-meta-driver", version: "1" } } });
    write({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: opts.tool, arguments: opts.args } });
  });
}

/** 扫描结果载体：`{scannedAt, scanMs, since, extractor, records}`。读不到 / 解析不了 ⇒ null
 *  （⛔ 不是「空语料」）。`extractor` 是**产出该载体的抽取器身份**（见 `ACTION_RECORD_EXTRACTOR_ID`）；
 *  早期载体没有这个键 ⇒ `null`（⛔ 不补一个当前值——那会把「不知谁写的」伪装成「我写的」）。 */
export interface ActionRecordScan {
  scannedAt: string;
  scanMs: number | null;
  since: string | null;
  extractor: string | null;
  records: ActionFailureRecord[];
}

export function readActionRecordScan(root: string): ActionRecordScan | null {
  let j: unknown;
  try { j = JSON.parse(fs.readFileSync(path.join(root, ACTION_RECORD_SCAN_REL), "utf8")); } catch { return null; }
  if (!j || typeof j !== "object") return null;
  const o = j as Record<string, unknown>;
  if (typeof o.scannedAt !== "string" || !Array.isArray(o.records)) return null;
  const records: ActionFailureRecord[] = [];
  for (const r of o.records) {
    if (!r || typeof r !== "object") continue;
    const rr = r as Record<string, unknown>;
    if (typeof rr.sessionId !== "string" || typeof rr.signature !== "string") continue;
    records.push({ sessionId: rr.sessionId, signature: rr.signature, example: String(rr.example ?? ""), ts: typeof rr.ts === "string" ? rr.ts : null });
  }
  return {
    scannedAt: o.scannedAt, scanMs: typeof o.scanMs === "number" ? o.scanMs : null,
    since: typeof o.since === "string" ? o.since : null,
    extractor: typeof o.extractor === "string" ? o.extractor : null,
    records,
  };
}

/** 跑一次真实语料扫描并落载体。返回扫描结果或失败原因（⛔ 失败不写半成品载体）。 */
export async function scanActionRecords(
  root: string,
  cfg: ActionRecordConfig,
  opts: { now?: number; binary?: string | null } = {},
): Promise<{ ok: true; scan: ActionRecordScan } | { ok: false; reason: string }> {
  const binary = opts.binary === undefined ? locateMetaCcMcp() : opts.binary;
  if (!binary) return { ok: false, reason: "meta-cc-mcp not found (set QUAY_META_CC_MCP or install meta-cc)" };
  const nowMs = opts.now ?? Date.now();
  const since = cfg.windowMs === null ? null : new Date(nowMs - cfg.windowMs).toISOString();
  const args: Record<string, unknown> = { type: "errors", working_dir: root };
  if (since) args.since = since;
  const t0 = Date.now();
  const r = await callMetaCcTool({ binary, tool: "query_session_signals", args, cwd: root, timeoutMs: cfg.scanTimeoutMs });
  const scanMs = Date.now() - t0;
  if (!r.ok) return { ok: false, reason: r.reason };
  const records = extractActionFailureRecords(r.result);
  if (records === null) return { ok: false, reason: `corpus-unreadable: meta-cc result shape unrecognized (${describeResultShape(r.result)})` };
  const scannedAt = new Date(nowMs).toISOString();
  // ⚠️ `extractor` 必须随载体落盘：没有它，读侧只能靠 `scannedAt` 判新鲜（TTL 内一律采信），
  // 于是一个**被取代的实现**写下的载体在 TTL 内与本次实现写下的载体同形——正是本任务的缺陷。
  const scan: ActionRecordScan = { scannedAt, scanMs, since, extractor: ACTION_RECORD_EXTRACTOR_ID, records };
  try {
    // 同一族载体的写侧也是原子的（硬规则 5b：`writeState` 之外，本文件还有这一处裸写；它同样是
    // 一个被并发读的 JSON 缓存载体，裸写会让读侧看到半写 ⇒ 当作「无缓存」再扫一次）。
    writeJsonAtomic(path.join(root, ACTION_RECORD_SCAN_REL), scan);
  } catch (e) {
    return { ok: false, reason: `scan carrier write failed: ${(e as Error).message}` };
  }
  return { ok: true, scan };
}

/** 采第七类读数。成本控制【只靠缓存 + TTL】（见文件段注释：`since` 不降低成本）：
 *  载体新鲜（< `scan_ttl` **且**由本实现的抽取器产出）⇒ 直接聚合；过期/缺失/旧抽取器产出
 *  且 `scan_ttl` 已配置 ⇒ 真扫一次再聚合。
 *  `scan_ttl` **未配置 ⇒ 从不自动扫**（⛔ 不写字面量默认 TTL）——此时有载体就用载体、
 *  没载体就 not-evaluated。这让「自动扫描」是一个**显式的运维选择**，而不是一个隐式开销。 */
export async function collectActionRecordFailures(
  root: string,
  opts: { now?: number; cfg?: ActionRecordConfig; binary?: string | null; allowScan?: boolean } = {},
): Promise<ActionFailureReading> {
  const cfg = opts.cfg ?? readActionRecordConfig(root);
  const nowMs = opts.now ?? Date.now();
  let scan = readActionRecordScan(root);
  // 「新鲜」= 两条判据同时成立：①年龄在 TTL 内；②载体由**本实现**的抽取器产出。
  // ⛔ 只看 ①：一个被取代实现写的载体在 TTL 内与本次实现写的载体同形（硬规则 3b）——
  // 2026-11-06 的现场正是这样：零记录载体出自修好 `error_text` 之前的实现，18.8 h 后被当作新鲜读数。
  const currentExtractor = (s: ActionRecordScan | null): boolean => s !== null && s.extractor === ACTION_RECORD_EXTRACTOR_ID;
  const fresh = scan !== null && cfg.scanTtlMs !== null
    && (nowMs - Date.parse(scan.scannedAt)) < cfg.scanTtlMs
    && currentExtractor(scan);
  const allowScan = opts.allowScan !== false;
  let staleReason: string | null = null;
  if (!fresh && allowScan && cfg.scanTtlMs !== null) {
    const r = await scanActionRecords(root, cfg, { now: nowMs, binary: opts.binary });
    if (r.ok) scan = r.scan;
    else if (scan === null) {
      return {
        state: "not-evaluated", aggregates: null, reason: `scan-failed: ${r.reason}`,
        scannedAt: null, scanMs: null, since: null, recordsScanned: null, thresholdSessions: null,
      };
    } else {
      // 扫描失败但有旧载体 ⇒ 落到下面用旧载体（值仍来自**真实**扫描，只是旧），但【必须】在
      // reason 上命名这次扫描失败——⛔ 不再静默回退：stale-served 与 fresh 读数同形（硬规则 3b），
      // 正是本任务的缺陷。`scannedAt` 会暴露年龄，但 digest 只取 crossed 签名、对年龄盲视。
      staleReason = `scan-failed: ${r.reason} (served stale carrier scannedAt=${scan.scannedAt})`;
    }
  }
  if (scan === null) {
    return {
      state: "not-evaluated", aggregates: null, reason: "corpus-unreadable: no scan carrier present",
      scannedAt: null, scanMs: null, since: null, recordsScanned: null, thresholdSessions: null,
    };
  }
  if (!currentExtractor(scan)) {
    // 载体是本实现**产不出**的（旧抽取器写的，或早期无戳载体）⇒ ⛔ 绝不当读数服务出去。
    // 这不是「读不到语料」而是「这份语料不是我认得的抽取器读出来的」——独立 reason，
    // 处置不同：前者修 meta-cc 连接，后者重扫一次即可。`scan_ttl` 未配置时也会走到这里
    // （那时从不自动扫 ⇒ 只能报未评估，等运维跑 `--scan-action-records`）。
    return {
      state: "not-evaluated", aggregates: null,
      reason: `superseded-extractor: carrier extractor=${scan.extractor ?? "<unstamped>"} != current ${ACTION_RECORD_EXTRACTOR_ID}`
        + ` (scannedAt=${scan.scannedAt})` + (staleReason ? `; ${staleReason}` : ""),
      scannedAt: scan.scannedAt, scanMs: scan.scanMs, since: scan.since,
      recordsScanned: scan.records.length, thresholdSessions: cfg.minSessions,
    };
  }
  // ⛔ `minSessions` 可以是 null（阈值尚未由人定值）——这时**照出清单**、只是不给越阈判定
  // （见 `ActionFailureReading` 的 `unthresholded` 注释）：扫描是成本旋钮、越阈是判断旋钮，
  // 两者解耦。否则「不定阈值」就等于「不看语料」，AC7 会落空。
  return aggregateActionFailures(scan.records, {
    minSessions: cfg.minSessions, scannedAt: scan.scannedAt, scanMs: scan.scanMs, since: scan.since,
    reason: staleReason,
  });
}

// ── 裁定等待读数（gap-meta-collectreadings）───────────────────────────────────────────────────────
//
// 决策通道（`routeDecisions`）的升级目标**本身**就是一条 `status: draft` 的 GOAL 记录，而 collectReadings
// 上面的 `goals` 只投影 `status === "active"` ⇒ 它自己写下的升级记录此后每轮都不可见。可观测后果是
// 实测的 22 轮逐字相同的建议：机制能重复提意见，却不能报出「这件事已经挂在我面前 N 天了」。
//
// ⛔ 不新增第二个 store 读：draft 人群从**同一次** `listGoalRecords` 的记录里筛（硬规则 5b 的反面：
//   同一个量两处各读一次，反而会拼出一个不存在的状态组合）。
// ⛔ 不用 `updatedAt`（= 文件 mtime）当 age：本仓库的 goal store 自己写着「mtime 是被测对象产出的量，
//   不是测量」（goal-store.ts I3 / 硬规则 4b），且实测一次 checkout 会把 53 个 goals/*.md 的 mtime
//   全部重置成同一秒 ⇒ 「等了 20 天」会读成 0。age 取自**外部可核**的量：该记录**首次进入 git** 的
//   提交时刻（`--diff-filter=A`，同 `defect-latency-pair.buildFilingIndex` 的手法）。

/** `ageDays` 的取值依据。⛔ 三态，不是布尔：让「量自立案提交」「量自文件 mtime（弱基准）」
 *  「量不出」在读数上可区分（硬规则 3b）——否则一个 0 天既可能是「刚刚升级」，也可能是
 *  「新 checkout 把 mtime 归零」，而这两件事的处置完全相反。 */
export type DraftGoalAgeBasis = "git-first-add" | "file-mtime" | "unmeasured";

/** 一条 draft GOAL 的裁定等待读数。 */
export interface DraftGoalReading {
  id: string;
  title: string | null;
  /** 恒为 `"draft"`：本维度的取值范围就是这一个（仍显式带着，让每行自解释、⛔ 不靠数组名推断）。 */
  status: "draft";
  /** 该 draft 已等待裁定的天数。`ageBasis === "unmeasured"` ⇒ `null`（⛔ 不报 0：那是「刚刚升级」的取值，
   *  与「没量成」同形正是硬规则 3b 禁的伪装）。时钟回拨（提交时刻晚于本机 now）按 0 截断。 */
  ageDays: number | null;
  ageBasis: DraftGoalAgeBasis;
}

const DAY_MS = 86_400_000;

/** draft GOAL 的记录投影（排序保证确定性）。谓词与 `goals` 那支同形：`id` 前缀 + 状态**按字符串**比较
 *  ——⛔ 不用 `===` 直接比原值，`status` 不是字符串时两种写法会给出不同人群。 */
export function selectDraftGoals(records: Array<Record<string, unknown>>): Array<{ id: string; title: string | null }> {
  return records
    .filter((r) => String(r.id ?? "").startsWith("GOAL-") && String(r.status ?? "") === "draft")
    .map((r) => ({ id: String(r.id), title: r.title == null ? null : String(r.title) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** `goals/*.md` 每一份的**首次加入**提交时刻（epoch 秒）。读不出 ⇒ `null`（未评估），
 *  ⛔ 不返回空表——空表与「一个 draft 都没有历史」同形，正是本读数要消除的那种伪装。
 *  一次 `git log` 取全量（实测 0.18s / 807 行），⛔ 不按 draft 逐条 spawn。 */
export function readGoalFirstAddSecs(root: string): Map<string, number> | null {
  const r = spawnSync(
    // `core.quotePath=false`：非 ASCII 文件名（本仓库 goals/ 全中文 slug）默认会被 git 加引号并转义，
    // 那样 `goals/<id>` 前缀就取不出来。
    "git", ["-C", root, "-c", "core.quotePath=false", "log", "--diff-filter=A", "--format=%ct", "--name-only", "--", "goals/"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] },
  );
  if (r.error || r.status !== 0 || typeof r.stdout !== "string") return null;
  const map = new Map<string, number>();
  let secs: number | null = null;
  for (const raw of r.stdout.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    if (/^\d+$/.test(line)) { secs = Number(line); continue; }
    if (secs === null) continue;
    const m = /^goals\/(GOAL-\d+)(?:-|\.md$)/.exec(line);
    if (!m) continue;
    // git log 默认**倒序**（新→旧）⇒ 后出现的才是更早的那次「首次加入」。
    map.set(m[1], secs);
  }
  return map;
}

/** 一个 GOAL 记录文件在**工作树**里的 mtime（毫秒）。读不到 ⇒ `null`。
 *  命名规则与 store 一致（`fileNameForId`：`<id>.md` 或 `<id>-*.md`）。 */
export function goalFileMtimeMs(root: string, id: string): number | null {
  const dir = path.join(root, "goals");
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return null; }
  const name = names.find((f) => f.endsWith(".md") && (f === `${id}.md` || f.startsWith(`${id}-`)));
  if (name === undefined) return null;
  try { return fs.statSync(path.join(dir, name)).mtimeMs; } catch { return null; }
}

function ageDaysFrom(nowMs: number, atMs: number | null): number | null {
  if (atMs === null || !Number.isFinite(atMs)) return null;
  return Math.max(0, (nowMs - atMs) / DAY_MS);
}

/** 把 draft 人群 + 各自的时间证据拼成读数。可分两步测（人群 = `selectDraftGoals`，年龄 = 这里），
 *  `firstAddSecs`/`mtimeMsOf` 显式注入 ⇒ 单测不需要真 git、也不需要真 clock。 */
export function deriveDraftGoals(
  records: Array<Record<string, unknown>>,
  opts: { root: string; nowMs: number; firstAddSecs: Map<string, number> | null; mtimeMsOf?: (id: string) => number | null },
): DraftGoalReading[] {
  const mtimeOf = opts.mtimeMsOf ?? ((id: string) => goalFileMtimeMs(opts.root, id));
  return selectDraftGoals(records).map((g) => {
    const fromGit = opts.firstAddSecs instanceof Map ? opts.firstAddSecs.get(g.id) : undefined;
    if (typeof fromGit === "number" && Number.isFinite(fromGit)) {
      return { ...g, status: "draft" as const, ageDays: ageDaysFrom(opts.nowMs, fromGit * 1000), ageBasis: "git-first-add" as const };
    }
    // 退到 mtime 只发生在「git 答不出这一条」（未入库/仓库不可读）。它是**弱基准**：checkout 会重置它，
    // 所以 ageBasis 必须与 git 支路区分开，⛔ 不许把「mtime 归零」读成「刚刚升级」。
    const mt = mtimeOf(g.id);
    const age = ageDaysFrom(opts.nowMs, mt);
    return { ...g, status: "draft" as const, ageDays: age, ageBasis: age === null ? ("unmeasured" as const) : ("file-mtime" as const) };
  });
}

/** 采读数途中观测到停机时交给 `runMetaRoundInner` 的**结构化中止**（唯一判定入口 `isReadingsStopped`）。
 *
 *  WHY 一条错误而不是「返回一份半成品 readings」：停机之后**尾部读数不再采**（drivers / syncHealth /
 *  第七类语料的 `collectActionRecordFailures` 实测可阻塞 ≥15 分钟）——否则「criteria 相位停机」照样
 *  让整轮落不了盘，只是把等待搬到了下一段。用一条错误把**已付成本的读数**（`paid`）随中止一起带出，
 *  调用方只把 `paid` 写进它自己的 `not-evaluated` fact；⛔ 不伪造未采的读数（硬规则 3b：没查 ≠ 合格）。
 *
 *  `criterion` / `criterionAborted` 成对出现，两种事实不同形：`true` = 某条 criterion 子进程在飞时
 *  被取消支 SIGKILL；`false` = 停在两条之间、下一条**根本没发起**（⛔ 不许都记成「有子进程被杀」）。 */
export const READINGS_STOPPED_ERROR_NAME = "MetaReadingsStoppedBySignal";
export interface MetaReadingsStopped {
  phase: "during-criteria";
  /** 停机时在飞（`criterionAborted:true`）或下一条本要发起（`false`）的 AC id。 */
  criterion: string;
  criterionAborted: boolean;
  deferred: string[];
  /** 已付成本的读数（⛔ 停机不抹掉）。 */
  paid: Record<string, unknown>;
}
export function isReadingsStopped(e: unknown): e is Error & MetaReadingsStopped {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === READINGS_STOPPED_ERROR_NAME;
}
function readingsStopped(args: MetaReadingsStopped): Error & MetaReadingsStopped {
  const e = new Error(
    `readings stopped during the criteria phase at ${args.criterion} ` +
      `(${args.criterionAborted ? "in-flight gate child SIGKILLed" : "next criterion not started"})`,
  ) as Error & MetaReadingsStopped;
  e.name = READINGS_STOPPED_ERROR_NAME;
  Object.assign(e, args);
  return e;
}

/** 给本轮每条 criterion 读数挂上【AC 记录权威面】（`recordState` / `recordBehindBranch`）。
 *
 *  为什么要挂（task gap-meta-filegoalbranchunmergedtask）：判据的**文本**永远是 landed 的那一份，
 *  所以「分支上已修好、landed 仍是坏的」这条 AC 在 divergences 上与「从未被修过」的 AC 同形 ⇒
 *  语义半只能重复开出「重写记录」的方子，而实际阻塞动作是把 `goal/<goal>` 并入。本函数把那次
 *  比较的结果挂到读数上，使两个形态可区分。
 *
 *  成本与范围：每个 goal 只做**一次** `git ls-tree` 列举（`readGoalBranchAcRecordIndex`，⛔ 不逐条 AC
 *  重复）；无分支面的 goal 直接跳过；两侧字节一致的 AC 只花两次 git 调用就返回。⛔ 不改 verdict、
 *  ⛔ 不执行分支文本（权威面裁定：landed 仍是唯一权威，分支只用于判断「landed 是否落后」）。
 *  读不出 ⇒ 挂 `recordState:"not-evaluated"` + 成因，⛔ 不与「一致」同形（硬规则 3b）。 */
export function attachAcRecordAuthority(root: string, criteria: CriterionReading[]): void {
  const indexes = new Map<string, GoalBranchRecordIndex>();
  for (const c of criteria) {
    const goal = c.goal;
    if (typeof goal !== "string" || !goal.startsWith("GOAL-")) continue;
    let index = indexes.get(goal);
    if (index === undefined) {
      index = readGoalBranchAcRecordIndex(root, goal);
      indexes.set(goal, index);
    }
    // 无分支面（非 branch-mode / 分支已并入删除）⇒ landed 就是唯一面，没有「更新的未并入记录」可比。
    if (index.state === "branch-absent") continue;
    Object.assign(c, acRecordStateFields(acRecordAuthority(root, goal, c.id, index)));
  }
}

/** 采本轮读数：active goal → 其下全部 AC → 逐条真跑 criterion → 算 divergence。
 *  `cliFocus` 是 CLI `--focus`（一次性人工干跑）的显式方向，优先级高于文件；两者都缺时
 *  `readings.focus` = 每轮现读的 orchestration/meta-driver-focus.md 覆盖段内容（常驻场景的人给方向通道）。
 *
 *  `opts.signal`（缺省 `undefined` ⇒ 行为逐字不变）：常驻轮的**协作式停机**。criteria 相位是本轮
 *  最长的机械段（~80 条 AC 串行）⇒ 停机落在其中时必须（a）把在飞的那条 criterion 子进程 SIGKILL、
 *  （b）立刻中止并交回已付读数，⛔ 不是等整段跑完（gap-meta-stoppedmetafact）。 */
export async function collectReadings(
  root: string,
  cliFocus: string | null,
  opts: { signal?: AbortSignal } = {},
): Promise<MetaRoundReadings> {
  const signal = opts.signal;
  const all = await listGoalRecords(root);
  const goals = all
    .filter((r) => String(r.id ?? "").startsWith("GOAL-") && r.status === "active")
    .map((r) => ({ id: String(r.id), title: r.title == null ? null : String(r.title), status: String(r.status) }));
  // 裁定等待人群与上面同一批记录（⛔ 第二次 store 读，见本段头注释）。
  const draftGoals = deriveDraftGoals(all, { root, nowMs: Date.now(), firstAddSecs: readGoalFirstAddSecs(root) });
  const goalIds = new Set(goals.map((g) => g.id));
  const acs = all.filter((r) => String(r.id ?? "").startsWith("AC-") && goalIds.has(String(r.goal ?? "")));

  // supersede 关系从【同一批】`all` 记录里取——⛔ 不新增第二次 store 读（那是白花一次读面成本，
  // 且两次读可能落在不同时刻、拼出一个不存在的状态组合）。两向都取：实测存在单向漂移
  // （AC-938.supersedes=[AC-934] 而 AC-934.supersededBy=[]），由 `supersedeRelations` 取并集
  // 并在 reason 里标 direction:one-way。
  const idArray = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((x) => String(x).trim()).filter((s) => s !== "") : [];
  const criteria: CriterionReading[] = [];
  /** 停机中止：带上**到这里为止已付成本**的读数抛出去（⛔ 不伪造尾部未采的维）。 */
  const stopDuringCriteria = (criterion: string, criterionAborted: boolean): never => {
    throw readingsStopped({
      phase: "during-criteria",
      criterion,
      criterionAborted,
      deferred: ["criteria-rest", "semantic-probe", "filing", "decisions"],
      paid: {
        goalCount: goals.length,
        criterionCount: acs.length,
        criteriaRead: criteria.length,
        goals,
        draftGoals,
        criteria,
      },
    });
  };
  for (const ac of acs) {
    const id = String(ac.id);
    // 可中断边界（每条 criterion 之间）：已经停机 ⇒ 下一条 ⛔ 不发起（它是一条子进程，不值得为
    // 一条已经没人要的轮付这笔成本）。
    if (signal?.aborted === true) stopDuringCriteria(id, false);
    const criterion = ac.criterion == null ? null : String(ac.criterion);
    const { verdict, reason, cause } = await gateCriterion(root, id, null, { recordTimeoutMs: ac.timeoutMs, signal });
    // 在飞时被杀 ⇒ "aborted"；停机先到、child 没 spawn ⇒ "aborted-before-spawn"（两者不同形）。
    if (cause === "aborted" || cause === "aborted-before-spawn") stopDuringCriteria(id, cause === "aborted");
    criteria.push({
      id,
      title: ac.title == null ? null : String(ac.title),
      goal: ac.goal == null ? null : String(ac.goal),
      status: String(ac.status ?? ""),
      criterion,
      verdict,
      reason,
      cause,
      // store 的投影字段：`supersedes` = 本 AC 取代谁，`supersededBy` = 谁取代本 AC。
      // ⛔ 原样传两向，判定侧取并集——不在这里「归一化」成一个方向（那会把漂移抹掉）。
      supersedes: idArray(ac.supersedes),
      supersededBy: idArray(ac.supersededBy),
    });
  }
  // 【记录权威面】每条判据的文本来自 landed（本 driver 跑的也是它），而修好的那一份可能还停在
  // `goal/<goal>` 上。挂上这条读数，语义半才分得清「从未修过」与「修好了但没并入」——后者要的是
  // 并入分支，不是再写一遍记录（task gap-meta-filegoalbranchunmergedtask）。⛔ 纯读：不执行分支文本、
  // 不改任何 verdict（权威面裁定，见 goal-record-authority.ts 头注释）。
  attachAcRecordAuthority(root, criteria);
  const drivers = collectDriverReadings(root);
  // AC→任务链接：active-but-failing 的处理者判定此前建立在「readings 不带链接」这个已失效的
  // 前提上（goal_ac 顶层字段已落地）⇒ 这里把它读进本轮读数。⛔ 读不出 ⇒ null（不是 []），
  // 让 attachDivergenceHandlers 给出 handler.state=unreadable，而不是「没人管」（硬规则 3b）。
  const goalAcTasks = collectGoalAcTasks(root);
  // 重复计数与「已路由的处置决策」共用**同一次** meta 轮载体读（⛔ 第二次读会让两段读数落在不同
  // 时刻、拼出一个不存在的状态组合）——故在附 handler 之前读，目标级待裁要用其中的路由决策。
  // 载体读不懂（`ok:false`）⇒ repeatCount/recurrenceEvaluated 出**独立取值**（null/false），
  // ⛔ 不报 0——0 是「本轮首次」这个可取假的读数，与「没读成」同形正是本任务要消除的缺陷（硬规则 3b）。
  const metaCarrier = readMetaCarrier(root);
  const routedDispositionDecisions = metaCarrier.ok
    ? extractRoutedDispositionDecisions(metaCarrier.records)
    : null;
  // 目标级待裁（gap-meta-handlerkindfor-2）：handler 是**按 AC** 派生的，而「有人正裁定哪个 goal」
  // 是**按 goal** 声明的，且 `goalOutcomeDisposition.pendingAdjudication` 只描述载体最新处置的**那一个**
  // goal ⇒ 这里用**同一批** store 记录 + 同一次载体读，把每个被裁 goal 的待裁指针交出来，再按本轮
  // `criteria` 的 AC→goal 对应归约到 AC 维（路由层只认 AC id）。
  // ⛔ 不重读 store / 不重写判定：每个候选都交给 `derivePendingAdjudication`（规则只此一份）。
  const pendingAdjudications = draftGoalPendingAdjudications(all, routedDispositionDecisions);
  const pendingAdjudicationsByAc = pendingAdjudicationsForCriteria(criteria, pendingAdjudications);
  // 处理者路由：先附 handler 三态（由 drivers + goal_ac 链接读数 + 目标级待裁派生），再算重复计数。
  // ⛔ 顺序无关紧要，但 handler 必须在每条偏离上非空——它是 probe 决定「报不报、报谁」的分类轴。
  const divergences = attachDivergenceHandlers(
    computeDivergences(criteria),
    drivers,
    goalAcTasks.evaluated ? goalAcTasks.links : null,
    pendingAdjudicationsByAc,
  );
  // 重复计数：从自己的载体机械算出（⛔ 不进摘要，见 readingsDigest），逐条附到 divergence 上。
  const recurrence = metaCarrier.ok
    ? computeDivergenceRecurrence(extractJudgeRounds(metaCarrier.records), divergences)
    : null;
  for (const d of divergences) {
    const r = recurrence?.get(divergenceKey(d.id, d.kind)) ?? null;
    d.repeatCount = recurrence === null ? null : (r?.repeatCount ?? 0);
    d.lastRecommendation = recurrence === null ? null : (r?.lastRecommendation ?? null);
    d.recurrenceEvaluated = recurrence !== null;
    if (recurrence === null) d.recurrenceCause = metaCarrier.ok ? "unknown" : metaCarrier.code;
  }
  // CLI --focus（一次性）优先；否则每轮现读文件覆盖段（常驻的人给方向通道）。两者都缺 ⇒ null。
  const focus = cliFocus ?? readFocusFile(root);
  // 时序派生层：读 goal-round 载体一次，对当前 criteria 里每个 AC 派生存续信号（⛔ 只读一次载体，
  // 每个 AC 重读一遍会线性放大 IO）。载体读不到 ⇒ 每条信号 evaluated:false（⛔ 不冒充「streak=0」）。
  // 载体读不懂（ok:false）⇒ 空记录集 ⇒ 每条信号 evaluated:false（⛔ 不与「streak=0」同形）；
  // 与「文件不存在（真的没有历史）」在这一层同处置是安全的：两者都不得冒充「测得零」。
  const goalCarrier = readRoundCarrier(root, GOAL_ROUND_CARRIER_REL);
  const timeSeries = deriveGoalCarrierSignals(goalCarrier.ok ? goalCarrier.records : [], criteria.map((c) => c.id));
  // 目标级处置（gap-meta-readgoaloutcomedisposition）：**同一份**载体读数（⛔ 第二次读会让两段读数
  // 落在不同时刻、拼出一个不存在的状态组合）。`all` 是上面那次 store 读的结果——收件人核准用**本轮**
  // 的 status，而不是载体里那条写于过去某一刻的快照。
  // 已路由的处置决策：复用上面（附 handler 之前）从**同一次** meta 轮载体读里抽出的结果，
  // ⛔ 不第二次读载体、也不第二次抽取。
  const goalOutcomeDisposition = deriveGoalOutcomeDisposition(goalCarrier, all, routedDispositionDecisions);
  // 第七类读数：动作记录失败聚合。⚠️ 这是本函数里**唯一可能长时间阻塞**的一步（真扫语料
  // 实测 ≥15 分钟）——所以它自己带 TTL 缓存，且 `scan_ttl` 未配置时从不自动扫（见该函数注释）。
  const actionRecordFailures = await collectActionRecordFailures(root);
  return {
    goals, draftGoals, criteria, divergences, drivers,
    // AC→任务链接读数（gap-meta-attachdivergencehandlers）：与 handler 判定同源，一并进读数让
    // probe 能点名「这条 AC 由哪条在办任务处理」。三态，见 GoalAcTasksReading。
    goalAcTasks,
    syncHealth: collectSyncHealth(root),
    metaRecords: collectMetaRecords(root),
    inertCheckers: collectInertCheckers(root),
    focus,
    timeSeries,
    actionRecordFailures,
    // 停放读数（gap-meta-scanparkingboard）：promotion-driver 每轮落盘的载体 → 本层每轮消费。
    // ⛔ 默认允许回退现扫（载体缺失时），因为「没读成」必须与「没有一条该解停」可区分（硬规则 3b）。
    parking: collectParkingReadings(root),
    // 目标级处置（gap-meta-readgoaloutcomedisposition）：goal driver 的 ⑤c 写下的处置 → 本层每轮消费。
    // 与 `timeSeries` 共用同一次 goal-round 载体读（见上）。
    goalOutcomeDisposition,
    // 失败 run 的修复交接（gap-report-failed-run-obligation-repair-handoff）：生产者脚本落盘的投影
    // → 本层每轮消费。⛔ 不复算判据（本层 import 不到 Core 的编解码器，也不该 import：那会把
    // plugin/scripts 绑死在源码树上）。
    reportRepair: collectReportRepairReading(root),
  };
}

// ── 提案的闸与落地 ────────────────────────────────────────────────────────────────────────────────

/** 一条提案（语义半的产出形状，与 probe 规格里的 JSON 契约一一对应）。 */
export interface Proposal {
  goal: string;
  title: string;
  criterion: string;
  expect: string;
  origin: string;
  /** 可选：本条提案意图取代的旧 AC id。**这是一条声明，不是一次处置**——它只记录「新提案 X
   *  与旧 AC Y 的替代关系」，让这层关联第一次有了载体（此前只存在于人的脑子里：决策通道的
   *  prompt 要人自己去跑 supersede，中间不留任何记录）。
   *
   *  ⛔ 边界（gap-meta-driver-proposal-lacks-supersedes-field 的 DoD）：写入它**不会**翻转旧 AC 的
   *  status。这条边界今天仍成立，但理由换了载体：goal-store 的处置分支不再以 `isGoalRecord` 为闸
   *  （criterion 也有处置路径，gap-goal-supersede-mirror-and-gate-population），而以**声明记录已生效**
   *  （`active`/`achieved`）为闸——本 driver 只写 draft 提案，故旧 AC 的状态在任何路径上都不动。
   *  淘汰旧 AC 仍然是人的动作（或晋升把它变成生效记录之后的结果）。 */
  supersedes?: string;
}

/** 把提案渲染成 `routine-file-gate` 认识的候选文本（**同一个函数也用来给既有记录算 key**，
 *  这样两边的 key 可比——⛔ 不要为既有记录另写一套 key 算法）。 */
export function proposalCandidateText(p: { title?: string; criterion?: string | null; origin?: string | null }): string {
  return `## Finding\n${p.title ?? ""}\n\n${p.origin ?? ""}\n\n${p.criterion ?? ""}\n`;
}

/** 把 **goal/AC 记录自己的 `status`** 映射进**看板的任务状态词汇**，好让同一个 `dedupReading`
 *  判定可以直接套用（⛔ 不另写一套 dedup——本任务的 Plan 明确要求复用 probe 路径的形状）。
 *
 *  ⚠️ 缺陷原样（本任务 Proposal ③）：`existingProposalKeys` 此前把**每一条** `AC-*` 记录的 key
 *  都塞进集合而**完全不看 status**，于是被 `superseded`/`achieved` 的旧 AC 永久压制同名提案——
 *  这正是 probe 路径已由 `dedupReading` 的 `done-only` 态修掉的同一个「done key 永久压制」形状，
 *  只是提案路径漏了。此外那个裸 `Set` 被 `dedupReading` 判成 `unknown`，拒绝理由读作
 *  「bare Set … NOT EVALUATED」——那**不实**：它明明被评估过，只是没带拥有者状态。
 *
 *  三态映射（硬规则 3b：第三态是 `null`，⛔ 不与任一已知态同形）：
 *    · 未决（`draft` / `active` / `needs-human`）→ `"ready"`（→ `live` ⇒ 拦：AC(c) 的
 *      「active-goal draft AC 仍拒」）；
 *    · 已了结（`achieved` / `superseded` / `retired`）→ `"done"`（→ `done-only` ⇒ 不拦：AC(c)
 *      的 superseded 被接受；`retired`「已撤回」同为了结态，一并算闭——硬规则 5b 的兄弟实例）；
 *    · 其它 / 缺失 → `null`（拥有者状态读不出 ⇒ `unknown` ⇒ fail-closed，⛔ 冒充不了 `done-only`）。 */
export function proposalBoardStatus(status: unknown): string | null {
  const s = status == null ? "" : String(status).trim().toLowerCase();
  if (s === "draft" || s === "active" || s === "needs-human") return "ready";
  if (s === "achieved" || s === "superseded" || s === "retired") return "done";
  return null;
}

/** 既有 AC 记录的 key 集（用于 dedup）。用与候选相同的渲染 + findingKey。
 *
 *  ⚠️ 返回类型是 `BoardKeys`（`Set<string>` 的子类，带每个 key 的**拥有者状态**）——所以
 *  `dedupReading` 能像 probe 路径那样按 status 分类，而不是把裸 Set 一律判成 `unknown`。
 *  所有既有读法（`.size` / `[...keys]` / `.has` / `.add`）逐字不变。 */
export function existingProposalKeys(records: Array<Record<string, unknown>>): BoardKeys {
  const owners = new Map<string, BoardKeyOwner[]>();
  for (const r of records) {
    if (!String(r.id ?? "").startsWith("AC-")) continue;
    const k = findingKey(proposalCandidateText({
      title: r.title == null ? "" : String(r.title),
      criterion: r.criterion == null ? "" : String(r.criterion),
      origin: r.origin == null ? "" : String(r.origin),
    }));
    if (!k) continue;
    const owner: BoardKeyOwner = { file: `${String(r.id)}.md`, status: proposalBoardStatus(r.status) };
    const list = owners.get(k);
    if (list) list.push(owner); else owners.set(k, [owner]);
  }
  return new BoardKeys(owners);
}

/** 下一个可用的顺序编号：扫 `${prefix}-<≥digits 位数字>`，取 max+1，按 digits 左补零。
 *  ⛔ 不复用已存在的编号（硬规则 8：编号不得复用）。
 *  为什么是一个函数而不是两套：AC 与 GOAL 的**唯一**差别就是前缀字面量与位数，两份各自演化的
 *  扫描循环是对同一规则的第二个定义（硬规则 5b）——archguard dup 6e19b6d306d82356 记的就是它。 */
export function nextSequenceId(records: Array<Record<string, unknown>>, prefix: string, digits = 3): string {
  const re = new RegExp(`^${escapeRegExp(prefix)}-(\\d{${digits},})$`);
  let max = 0;
  for (const r of records) {
    const m = String(r.id ?? "").match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(digits, "0")}`;
}

/** 下一个可用 AC id（薄包装：nextSequenceId 是唯一定义）。⛔ 不复用已存在的编号（硬规则 8：编号不得复用）。 */
export function nextAcId(records: Array<Record<string, unknown>>): string {
  return nextSequenceId(records, "AC");
}

/** 写一条 draft 提案。⛔ 永不传 --status：goal-store 的 write 缺省即 draft（构造上惰性）。 */
export async function writeDraftProposal(root: string, id: string, p: Proposal, dataRoot: string = root): Promise<{ ok: boolean; reason: string }> {
  const argv = goalStoreArgv(root, [
    "write", id,
    "--goal", p.goal,
    "--title", p.title,
    "--criterion", p.criterion,
    "--expect", p.expect,
    "--origin", p.origin,
    // `supersedes` 非空时才追加 ⇒ 未声明的提案 argv 与改动前逐字一致（零变化路径不只是解析层的
    // 契约，argv 层同样成立——否则 AC1 的「逐字一致」会因为多一个 flag 而只对了一半）。
    ...(p.supersedes && p.supersedes.trim() !== "" ? ["--supersedes", p.supersedes.trim()] : []),
  ], dataRoot);
  const r = await runAsync(argv, { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });
  if (r.error) return { ok: false, reason: `write spawn error: ${r.error.message}` };
  if (r.status !== 0) return { ok: false, reason: `write exit ${r.status}: ${(r.stderr || "").trim().slice(0, 200)}` };
  // 写盘即提交：goal-store 的 write 自己写盘后立即提交（gap-meta-commitgoalfile），未跟踪
  // goals/*.md 不再阻塞 develop→doc 的 ff-only 同步——⛔ 这里不再二次提交（不新建并行机制）。
  return { ok: true, reason: "written as draft" };
}

/** 过闸 + 落地提案。返回每条的处置（accepted / 被哪一闸挡下），**逐条留痕**——⛔ 不只报总数
 *  （硬规则 3：枚举不布尔）。 */
export async function fileProposals(
  root: string,
  proposals: Proposal[],
  records: Array<Record<string, unknown>>,
  opts: { k: number; activeGoalIds: Set<string>; dryRun: boolean; dataRoot?: string },
): Promise<Array<{ proposal: Proposal; id: string | null; accepted: boolean; reason: string }>> {
  const results: Array<{ proposal: Proposal; id: string | null; accepted: boolean; reason: string }> = [];
  const keys = existingProposalKeys(records);
  const known = [...records];
  let acceptedThisRound = 0;

  for (const p of proposals) {
    if (!opts.activeGoalIds.has(p.goal)) {
      results.push({ proposal: p, id: null, accepted: false, reason: `invalid goal id ${JSON.stringify(p.goal)} (not an active goal)` });
      continue;
    }
    const candidate = proposalCandidateText(p);
    const g = gateFinding(candidate, { existingKeys: keys, recentCount: acceptedThisRound, K: opts.k });
    if (!g.accept) { results.push({ proposal: p, id: null, accepted: false, reason: g.reason }); continue; }
    const id = nextAcId(known);
    if (opts.dryRun) {
      results.push({ proposal: p, id, accepted: true, reason: "dry-run: would write as draft" });
    } else {
      const w = await writeDraftProposal(root, id, p, opts.dataRoot ?? root);
      if (!w.ok) { results.push({ proposal: p, id, accepted: false, reason: w.reason }); continue; }
      results.push({ proposal: p, id, accepted: true, reason: w.reason });
    }
    keys.add(findingKey(candidate));
    known.push({ id, goal: p.goal, title: p.title, criterion: p.criterion, origin: p.origin });
    acceptedThisRound++;
  }
  return results;
}

// ── 轮末结算 evidence 写入（⛔ 不把共享检出留在脏状态）────────────────────────────────────────────
// 实测代价：一轮机械半把 23 个 tracked 的 goals/*.md 写脏，而其中【25 行改动全部只是 evidence.at
// 时间戳】——零信息。常驻后这会让主检出永久脏 ⇒ syncDevelopToDoc 的 --ff-only 失败 ⇒ 正好加剧
// 它本要观测的那个同步失败率。**一个观测机制不得因为观测而破坏被观测的系统。**
//
// 结算规则：只有时间戳变了 ⇒ 还原（无信息）；verdict/reading 真变了 ⇒ 保留并报出（有信息，
// 由调用侧决定提交）。⛔ 只还原「除 at 行外与 HEAD 逐字相同」的文件——若有人另外改过该文件，
// 比较必然不等，于是原样不动（不会毁掉别人在编辑的改动）。

/** 去掉 evidence 的 at 行后的内容（比较用；at 每轮必变且不携带信息）。
 *  单一真相源已迁到 Core 的 goal-store.ts（上方 import）——re-export 供 settleEvidenceWrites
 *  与 meta-driver.test.mjs 继续用同一判据，⛔ 不在此处另写一份。 */
export { stripEvidenceTimestamp };

export interface EvidenceSettlement { restored: string[]; kept: string[]; skipped: string[] }

/** 轮末结算。返回逐条处置（⛔ 不只报总数，硬规则 3 枚举不布尔）。 */
export function settleEvidenceWrites(root: string, goalsRel = "goals"): EvidenceSettlement {
  const out: EvidenceSettlement = { restored: [], kept: [], skipped: [] };
  const vcs = (args: string[]) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  let dirty: string[];
  try {
    const r = vcs(["status", "--porcelain", "--", goalsRel]);
    if (r.status !== 0) return out;
    dirty = String(r.stdout ?? "").split("\n")
      .map((l) => l.trim()).filter((l) => l.startsWith("M "))
      .map((l) => l.slice(2).trim());
  } catch { return out; }

  for (const rel of dirty) {
    let head: string, work: string;
    try {
      const h = vcs(["show", `HEAD:${rel}`]);
      if (h.status !== 0) { out.skipped.push(rel); continue; }
      head = String(h.stdout ?? "");
      work = fs.readFileSync(path.join(root, rel), "utf8");
    } catch { out.skipped.push(rel); continue; }

    if (stripEvidenceTimestamp(head) === stripEvidenceTimestamp(work)) {
      const c = vcs(["checkout", "--", rel]);
      if (c.status === 0) out.restored.push(rel); else out.skipped.push(rel);
    } else {
      out.kept.push(rel); // verdict/reading 真变了 ⇒ 有信息，保留
    }
  }
  return out;
}

// ── 机制生态读数（driver 是否在跑 / 同步是否在成功） ✦ 已整体迁出 → ./meta-mechanism-eco-readings.ts──────────────────────
// 闭包只差 InertCheckersReading（随读者一起搬） ⇒ 本文件只做再导出（公开面逐键不变），实现在 ./meta-mechanism-eco-readings.ts。
export {
  collectDriverReadings,
  collectInertCheckers,
  collectSyncHealth,
} from "./meta-mechanism-eco-readings.ts";
export type { DriverReading, InertCheckersReading, OngoingTakeDevelopRefusalReading, SyncHealth } from "./meta-mechanism-eco-readings.ts";

// ── 停放读数（gap-meta-scanparkingboard） ✦ 已整体迁出 → ./meta-parking-readings.ts──────────────────────────
// 只依赖外部模块 ⇒ 本文件只做再导出（公开面逐键不变），实现在 ./meta-parking-readings.ts。
export {
  collectParkingReadings,
  readingsDigestPartsForParking,
} from "./meta-parking-readings.ts";
export type { NeedsHumanParkingArm, ParkedUnparkArm, ParkingArmBase, ParkingRoundReading } from "./meta-parking-readings.ts";

// ── 目标级处置（gap-meta-readgoaloutcomedisposition） ✦ 已整体迁出 → ./meta-goal-outcome-disposition.ts───────
// 两个跨簇依赖已在同轮搬成兄弟模块 ⇒ 本文件只做再导出（公开面逐键不变），实现在 ./meta-goal-outcome-disposition.ts。
export {
  META_GOAL_OUTCOME_ACTIONS,
  deriveGoalOutcomeDisposition,
  derivePendingAdjudication,
  draftGoalPendingAdjudications,
  extractRoutedDispositionDecisions,
  readingsDigestPartsForGoalOutcomeDisposition,
} from "./meta-goal-outcome-disposition.ts";
export type { GoalOutcomeDispositionMetaReading, GoalOutcomeMetaEscalation, MetaGoalOutcomeAction, PendingAdjudication, RoutedDispositionDecision } from "./meta-goal-outcome-disposition.ts";

// ── 读数声明覆盖（gap-meta-readingsdigestpartsforparking） ✦ 已整体迁出 → ./meta-readings-declaration.ts───────
// 零 import、零 in-file 依赖 ⇒ 本文件只做再导出（公开面逐键不变），实现在 ./meta-readings-declaration.ts。
export {
  META_ROUND_READINGS_INTERFACE,
  declarationDensity,
  probeKeyBlock,
  readingsTopLevelKeys,
  undeclaredReadingsKeys,
} from "./meta-readings-declaration.ts";

// ── 变化检测（语义半的触发闸）────────────────────────────────────────────────────────────────────

/** 语义半的触发状态（gitignored 运行时状态，与轮载体分开——它是【状态】不是【记录】）。 */
export const STATE_REL = path.join(".quay", "meta-driver-state.json");

/** 裁定等待读数对摘要的贡献：**只取 draft 人群的 id 集**。
 *  ⛔ `ageDays` 不进（同 staleSecs/repeatCount 的纪律，硬规则 4 推论一）：它每天都在变，进摘要会让
 *  变化检测闸**恒不相等** ⇒ 语义半每轮都被唤醒，闸失效且成本失控。id 集进摘要的理由相反——一条 draft
 *  的出现/消失（升级提出 / 已裁定）是真正的结论变更，语义半必须被唤醒。
 *  三态各一个独立 token（⛔ 「字段不在」不得与「查过、一条 draft 都没有」同形，硬规则 3b）：
 *  `draft:none` = 查过且空；`draft:not-evaluated` = 这一维absent，读不出；`draft:<id>` = 逐条点名。
 *  GOAL id 的取值域是 `GOAL-\d+`，结构上撞不上前两个 token（硬规则 8）。 */
export function readingsDigestPartsForDraftGoals(rows: DraftGoalReading[] | null | undefined): string[] {
  if (!Array.isArray(rows)) return ["draft:not-evaluated"];
  if (rows.length === 0) return ["draft:none"];
  return rows.map((r) => `draft:${r.id}`).sort();
}

/** 第七类读数对摘要的贡献：三态各一个**独立 token**，越阈项按签名逐条进（排序保证确定性）。
 *  ⛔ 计数与时间一律不进。`crossed` 与非 crossed 项的区别正是「会改变判读结论」的那个位。 */
export function readingsDigestPartsForActionFailures(r: ActionFailureReading): string[] {
  // 结构性缺失（字段不在）⇒ 与「未评估」同 token。⛔ 绝不落到 "none"——把「没读到这一维」
  // 当成「查过、无越阈项」正是硬规则 3b 禁的那种伪装（合格侧的伪装）。
  if (!r || typeof r !== "object") return ["actfail-state:u"];
  if (r.state === "not-evaluated") return ["actfail-state:u"];
  if (r.state === "unthresholded") return ["actfail-state:unt"];
  if (r.state === "none") return ["actfail-state:none"];
  const crossed = (r.aggregates ?? []).filter((a) => a.crossed).map((a) => a.signature).sort();
  // 构造上 crossed 非空（state==="crossed" 的定义）；仍加一个兜底 token，⛔ 不让「空数组」
  // 与 "none" 同形（硬规则 3b：读不懂/构造意外不得伪装成合格）。
  return crossed.length > 0 ? crossed.map((s) => `actfail-x:${s}`) : ["actfail-state:crossed-empty"];
}

/** 仍在持续的 take-develop 拒绝对摘要的贡献（gap-meta-collectsynchealth-2）。
 *
 *  **为什么必须进摘要**：读数不进摘要 ⇒ 摘要不变 ⇒ 变化检测闸判「没变」⇒ 语义半不被唤醒 ⇒ 这一维
 *  等于不存在（本仓库的「有输入无输出」形态）。而这一维**恰恰**是「阻塞开始了」的唯一可唤醒信号：
 *  拒绝事件被消抖成一条后滚出计数窗口，`lastEvent` / `lastDocToDevelop` 两格在阻塞持续期间都不变
 *  （生产实测：`lastDocToDevelop="ok"` 而阻塞还在）。
 *
 *  ⛔ 只取两格：三态 `state` + 成因 `reason`（成因决定人该清什么，见 probe 的处置口径）。**不取**
 *  `ts` / `offendingPaths` / 任何计数：时间与「脏文件清单」每个 tick 都可能变，进了摘要会让变化检测
 *  恒为真、闸失效（硬规则 4 推论一，同 staleSecs 的纪律）；它们逐条留在 readings 里，语义半照样读得到。
 *  而 `state`/`reason` 只在**阻塞开始、清除、成因变更**三个时点翻转 ⇒ 每个时点最多唤醒一次，天然消抖。
 *
 *  ⛔ 结构性缺失（旧读数对象 / 字段不在）⇒ 与「未评估」同 token，绝不落 `none`——把「没读到这一维」
 *  当成「没有在持续的拒绝」正是硬规则 3b 禁的那种伪装。 */
export function readingsDigestPartForOngoingTakeDevelopRefusal(
  r: OngoingTakeDevelopRefusalReading | undefined | null,
): string {
  if (!r || typeof r !== "object") return "sync-refusal:unknown:-";
  const state =
    r.state === "none" || r.state === "ongoing" || r.state === "unknown" ? r.state : "unknown";
  // `ongoing` 却没有成因 ⇒ 构造异常，给一个与「无成因可言」(`-`) 不同的独立取值（硬规则 3b/8）。
  const reason = state === "ongoing" ? (r.cause?.reason ?? "cause-missing") : "-";
  return `sync-refusal:${state}:${reason}`;
}

/** `lastDocToDevelop` 在摘要里的投影（gap-meta-skipped-nothing-to-propagate）。
 *
 *  摘要这一格问的是**「最近是否在失败」**（不是逐字回放读数的词表）：
 *   - `"refused"` 原样保留 ⇒ 阻塞开始/清除时摘要各变一次、阻塞持续期间不变；
 *   - `"ok"` 与 `"skipped"` **同投 healthy token `"ok"`**。`"skipped"` 是写侧的零晋升短路
 *     （`skipped-nothing-to-propagate`：调用方已测出 doc 分支没有 develop 缺的提交 ⇒ 推过去只可能
 *     失败，故**故意没跑**那一半）——它不是失败。若给 `"skipped"` 单列 token，ok↔skipped 的交替
 *     （生产载体：4910 条 "true" / 25 条短路）仅因「这一轮有没有东西可推」就改变摘要 ⇒ 语义半被
 *     无谓唤醒（硬规则 4 推论一：每轮都可能变的量不进摘要）。**读数本身仍区分两者**：摘要只是唤醒闸，
 *     语义半被唤醒后照旧读得到 `lastDocToDevelop==="skipped"`；
 *   - 结构缺失 / 其它任何取值 ⇒ `"unknown"`（⛔ 不与 healthy 同形，硬规则 3b）。 */
export function docToDevelopDigestToken(v: SyncHealth["lastDocToDevelop"] | undefined | null): string {
  if (v === "refused") return "refused";
  if (v === "ok" || v === "skipped") return "ok";
  return "unknown";
}

/** 读数的稳定摘要：只含【会改变判读结论】的量（每条 AC 的 verdict/status + 偏离类别），
 *  ⛔ 不含时间戳/reason 文本（那些每轮都变，会让摘要恒不相等 ⇒ 变化检测恒为真 ⇒ 闸失效）。 */
export function readingsDigest(readings: MetaRoundReadings): string {
  const parts = [
    // `cause` is included: WHICH not-evaluated it is (spawn/usage/timeout/capability/…) changes the
    // disposition (raise the deadline vs repair the invocation vs declare the capability), and it is
    // stable per round — so it belongs in the "did the conclusion change" digest. `-` for a
    // definitive verdict / an unnamed cause. `recordState` is the same kind of token (task
    // gap-meta-filegoalbranchunmergedtask): "the repair already sits on an unmerged goal branch" is a
    // different conclusion from "no repair exists", it flips only when a newer record appears on the
    // branch or the branch lands (⛔ not every round), and without it the semantic half is never woken
    // to read the difference.
    ...readings.criteria.map((c) => `${c.id}:${c.status}:${c.verdict}:${c.cause ?? "-"}:${c.recordState ?? "-"}`).sort(),
    // 偏离带处理者三态（handler.state）进摘要——三态变了结论就变（如 goal-driver 由跑变停）。
    // ⛔ 不取 handler 的秒数（staleSecs）与 repeatCount/lastRecommendation：那些每轮都变。
    // 重复计数这一维**是否被评估过**进摘要（`u`/`e`，硬规则 3b）：载体从「读得出」变「读不出」时
    // repeatCount 由真值变 null，那是一次结论变更，不写进摘要语义半就不会被唤醒去读它
    // （gap-meta-readmetacarrier）。它不每轮变（只在载体的可读性翻转时变）⇒ 不违反「计数/时间不进摘要」。
    ...readings.divergences.map((d) => `${d.id}:${d.kind}:${d.handler?.state ?? "no-handler"}:${d.recurrenceEvaluated === false ? "u" : "e"}`).sort(),
    // 裁定等待人群（gap-meta-collectreadings）：**只取 id 集**，⛔ ageDays 不进（它每天都在变，
    // 进了摘要会让变化检测恒不相等——见 `readingsDigestPartsForDraftGoals`）。
    ...readingsDigestPartsForDraftGoals(readings.draftGoals),
    // driver 只取【在跑与否】这个会改变结论的位；⛔ 不取 staleSecs/记录数——它们每轮都变，
    // 取了会让摘要恒不相等、变化检测闸失效（同 reason 文本的道理）。running=null（读不出）
    // 单独一个 token "u"，⛔ 不与 false（停摆）同形（硬规则 3b）。
    // `carrierUnreadable` 同理进摘要（它不每轮变）：载体从「读得出」变「读不出」时，结论必须被重判——
    // 只报 carrierRecords 的话这个变化在摘要里不可见（gap-meta-collectdriverreadings）。
    // 三态各自独立：null（观测没跑成）⇒ "u"；[]（全读完）⇒ "none"；否则逐名。
    ...readings.drivers.map((d) => {
      const run = d.running === null ? "u" : d.running ? 1 : 0;
      const unread = !Array.isArray(d.carrierUnreadable) ? "u" : d.carrierUnreadable.join(",") || "none";
      // 轮终态（gap-meta-lastroundoutcome）：**必须进**——「这一 kind 的轮被看门狗放弃」是一次结论
      // 变更，不进摘要语义半就不会被唤醒去读它（同 carrierUnreadable 的道理）。null（未评估）用独立
      // token "u"，⛔ 不与 verified（跑完）同形（硬规则 3b）。
      // ⛔ `consecutiveFailedRounds` **不进**：它每失败一轮就 +1，进了会让摘要恒不相等、变化检测闸
      // 失效（硬规则 4 推论一；同 staleSecs/记录数/repeatCount 的纪律）。终态 token 只在
      // verified↔failed/aborted/stopped-mid-round/not-evaluated 翻转时变 ⇒ 天然消抖。
      const outcome = d.lastRoundOutcome ?? "u";
      // 进程在跑旧代码（gap-meta-scriptstale）：**必须进**——「这个 kind 的承载进程还跑着启动那一刻的旧
      // 代码」是一次结论变更（那期间的轮产出全按旧逻辑判定），不进摘要语义半就永远不会被唤醒去读它，
      // 读数等于只写给人看（硬规则 9：可见性 ≠ 执行）。
      // ⛔ 只取三态 token，⛔ 不取 `scriptStaleScript`/`scriptStaleProcessStartedAt`（mtime/启动时刻是
      // 常量，但路径随时钟无关地随部署变化，且这两个量对结论没有增量——要让摘要只在**翻转**时变）。
      const script = d.scriptStale === true ? "stale" : d.scriptStale === false ? "fresh" : "u";
      return `drv:${d.kind}:${run}:${unread}:${outcome}:${script}`;
    }).sort(),
    // 同步只取【最近是否在失败】这个位，⛔ 不取计数。
    // gap-meta-synchealth-doc-to-develop-outcome-invisible：仅取 lastEvent 时，「doc→develop 被拒」
    // 与「健康」同形（拒绝态藏在 bidirectional 事件的字段里）⇒ 摘要不变 ⇒ 语义半永不被唤醒。
    // 补 `lastDocToDevelop`（ok/skipped/refused/unknown；四态里 skipped 与 ok 同投 healthy）：
    // 阻塞**开始**与**结束**时摘要各变一次、阻塞持续期间不变 ⇒ 语义半至多各判读一次，天然消抖。
    // ⛔ 不引入计数/时间阈值（硬规则 4 推论一：成本结构未实测前不设阈值）。
    // 字段结构性缺失 ⇒ "unknown"（不与 "ok" 同形，硬规则 3b）。
    // gap-meta-skipped-nothing-to-propagate：最后一格不再直接回放读数词表——`"skipped"`（写侧
    // 零晋升短路，⛔ 非失败）与 `"ok"` 同投 healthy token，见 `docToDevelopDigestToken`。
    `sync:${readings.syncHealth.lastEvent ?? "none"}:${docToDevelopDigestToken(readings.syncHealth.lastDocToDevelop)}`,
    // gap-meta-collectsynchealth-2：上面两格在「take-develop 一直被拒绝」时**都不变**（拒绝事件被
    // 消抖成一条后滚出窗口，lastEvent 是其后那些 begin/conflict，lastDocToDevelop 仍读到最后一次
    // 双向汇总的 "ok"）⇒ 摘要看起来健康 ⇒ 语义半永不被唤醒。持续态单列一个 token（成因见函数注释）。
    readingsDigestPartForOngoingTakeDevelopRefusal(readings.syncHealth?.ongoingTakeDevelopRefusal),    // 寄给它的消息：id + status 都进摘要。**必须进**——否则人新发一条 META 记录不会改变摘要，
    // 变化检测闸会把那一轮判为"读数没变"而跳过语义半 ⇒ 这个入口在定时轮里等于不存在。
    ...readings.metaRecords.map((m) => `meta:${m.id}:${m.status}`).sort(),
    // gap-not-evaluated-checkers-never-persisted — 惰性守卫的名字必须进摘要（⛔ 只进计数会让新出现的
    // 惰性守卫不改变摘要 ⇒ 语义半永不被唤醒；逐名进，某个 guard 从在→不在/不在→在都改变摘要）。
    // gap-meta-extractnotevaluatedchecker — **未测量**用独立 token（⛔ 不与「空数组=查过零个」同形）：
    // 否则从「未测量」变成「测得零个」这种结论变更在摘要里不可见，语义半不会被唤醒去读它。
    // gap-meta-inertcheckersreading — 未测量里还要**带上成因**：不带的话「suite 在飞」→「终态缺维度
    // （镜像回归）」这次**归因变更**在摘要里不可见 ⇒ 语义半不被唤醒 ⇒ 本任务的区分等于没做。成因不是
    // 每轮变的量（它只在 suite running↔终态、或载体损坏时变）⇒ 不违反「计数/时间不得进摘要」的纪律。
    // 缺 cause 用独立取值 "unknown"（⛔ 不与任何一个真实成因同形，硬规则 3b/8）。
    ...(readings.inertCheckers.evaluated
      ? readings.inertCheckers.names.map((n) => `inert:${n}`)
      : [`inert:not-evaluated:${readings.inertCheckers.cause ?? "unknown"}`]).sort(),
    // 时序派生信号：只进「是否越阈」的位（⛔ 不进 count——count 每轮 +1，进了摘要恒变、闸失效；
    //  同 drivers 只取 running 位、divergences 不取 repeatCount 的纪律）。evaluated=false 单列 token
    //  "u"（⛔ 不与 crossed=false 同形，硬规则 3b）。⛔ `skippedAbortedRounds` 与 `value` 同理不进：
    //  每出现一个中止轮前者就 +1（进了摘要恒变），后者只在 streak 变时变、而那一刻 crossed/count 已变。
    ...readings.timeSeries.map((s) => `sig:${s.key}:${s.evaluated ? (s.crossed ? 1 : 0) : "u"}`).sort(),
    // 人工转向（覆盖段内容）：人编辑才变，进摘要 ⇒ 变了判读一次、不变不判读（「变了」而非「非空」）。
    // ⛔ 它恰是【人编辑才变】的量（与 staleSecs/记录数相反——那些每轮都变，进摘要会让变化检测恒为真）。
    `focus:${readings.focus ?? "none"}`,
    // 第七类读数（动作记录失败聚合）：⛔ **只有越阈项的签名**与三态 token 进摘要。原始计数
    // （sessions/count/recordsScanned/scannedAt）⛔ 一律不进——那些每轮都可能变，进了会让摘要
    // 恒不相等、变化检测闸失效（硬规则 4 推论一；同 staleSecs/repeatCount 的纪律）。
    // 三态 token 用独立前缀（`actfail-state:` / `actfail-x:`），⛔ 不让一个签名的字面值
    // 与状态 token 撞形（硬规则 8：编号/命名不得复用——缺席被伪装成在场）。
    ...readingsDigestPartsForActionFailures(readings.actionRecordFailures),
    // 停放读数（gap-meta-scanparkingboard）：⛔ 只取「哪几条被点名要人处置」与两臂的未评估位。
    // **必须进**：不进的话「解停条件已成立」这件事不改变摘要 ⇒ 语义半不被唤醒 ⇒ 本任务只是把数字
    // 塞进 JSON，读数仍然到不了能处置它的层（这正是缺陷本身）。计数/年龄不进（见该函数注释）。
    ...readingsDigestPartsForParking(readings.parking),
    // 目标级处置（gap-meta-readgoaloutcomedisposition）：**必须进**——一条 `escalate-needs-human`
    // 出现/消失/被处置（`disposed-since`）都是结论变更；不进摘要 ⇒ 摘要不变 ⇒ 语义半不被唤醒 ⇒
    // 那条升级仍然到不了人（本任务要消灭的正是这个形态）。只取动作与被点名的 goal id，见该函数注释。
    ...readingsDigestPartsForGoalOutcomeDisposition(readings.goalOutcomeDisposition),
    // 失败 run 的修复交接（gap-report-failed-run-obligation-repair-handoff）：**必须进**——「交接
    // 状态变了」（owner 解析了 / 修复落地了 / 重判从 not-run 变成 accepted）正是结论变更；不进摘要
    // ⇒ 摘要不变 ⇒ 语义半不被唤醒 ⇒ 那条交接仍然到不了能处置它的层（同 parking/disposition 的教训）。
    // 只取四项取值面，⛔ 不取 `readingAt`（它每轮都变，见该字段注释）。
    ...readingsDigestPartsForReportRepair(readings.reportRepair),
  ];
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);
}

/** THE COLLECTOR this layer calls. It is deliberately a THIN read (the fs work lives in
 *  `driver-runtime.ts#readReportRepairReading`, the shared driver import surface): ⛔ meta must not
 *  re-run the codec, re-parse the raw reply or re-derive the scope — the producer
 *  (`scripts/analysis/report-failed-run-repair-handoff.mjs`) owns that judgement, and this layer owns
 *  「did anybody read it」. The name exists so the ONE call site is greppable and the contract
 *  (consumer, never a second producer) is stated where somebody would change it. */
export function collectReportRepairReading(root: string): ReportRepairMetaReading {
  return readReportRepairReading(root);
}

/** The digest contribution of the failed-run repair handoff.
 *
 *  ⛔ ONLY the four fields that answer 「has the conclusion changed?」: `evaluated`, `state`,
 *  `nextAction` and `rejudgeOutcome`. `readingAt` moves on EVERY producer run, so putting it in the
 *  digest would make the change-detection gate permanently unequal — the same trap
 *  `readingsDigestPartsForDraftGoals` names for `ageDays` (硬规则 4 推论一).
 *  ⚠️ `evaluated:false` contributes its OWN token (with the cause), ⛔ never an empty string: an
 *  unread carrier and 「read: nothing to do」 must not digest identically. */
export function readingsDigestPartsForReportRepair(reading: ReportRepairMetaReading | null | undefined): string[] {
  // ⛔ NOTHING is contributed while the reading could not be taken. The digest is the CHANGE-DETECTION
  // gate, and 「the producer has not written a projection」 is not a conclusion change — it is the
  // steady state of every workspace that never wired one. Contributing a token for it would wake the
  // semantic half on a workspace that has nothing to say, and (worse) would make the token set depend
  // on whether the carrier happens to exist rather than on what it says.
  // ⚠️ Absence is STILL falsifiable where it matters: the projection can only become readable by the
  // producer running, which adds these tokens ⇒ the first real reading always changes the digest. And
  // a reading that STOPS being readable after having been readable removes its tokens, which also
  // changes it. The full reading (including `cause`) is in the round record either way.
  if (!reading || reading.evaluated !== true) return [];
  return [
    `reportRepair:evaluated:${reading.state}`,
    `reportRepair:next:${reading.nextAction ?? "none"}`,
    `reportRepair:rejudge:${reading.rejudgeOutcome ?? "none"}`,
    `reportRepair:run:${reading.runId ?? "none"}`,
  ];
}

export interface MetaState { digest: string | null; lastJudgedAt: string | null }

export function readState(root: string): MetaState {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, STATE_REL), "utf8"));
    return { digest: typeof j.digest === "string" ? j.digest : null, lastJudgedAt: typeof j.lastJudgedAt === "string" ? j.lastJudgedAt : null };
  } catch {
    // 读不到 ⇒ never-judged（⛔ 不当作"没变化"——那会让首轮静默跳过语义半）。
    return { digest: null, lastJudgedAt: null };
  }
}

export function writeState(root: string, s: MetaState): void {
  try {
    // 原子写（委托 kernel 唯一实现）：本处曾是裸 `fs.writeFileSync` ⇒ 并发读者可看到半写/零长度的
    // `.quay/meta-driver-state.json`，解析失败退化为 never-judged ⇒ **多判一次**（成本事故，且与
    // 「读到旧值」同形，硬规则 3b）。字段集与语义逐字未动，只换写入方式。
    writeJsonAtomic(path.join(root, STATE_REL), s);
  } catch { /* 状态写失败不致命；下一轮退化为 never-judged ⇒ 多判一次，不会漏判 */ }
}

/** 语义半是否该跑。**事件触发 + 定时器地板**（08-23 SPEC §5 已裁定的模型的机械形态）：
 *  读数变了 ⇒ 跑；人给了 `--focus`（CLI，一次性）⇒ 跑；距上次判读超过地板 ⇒ 跑。
 *  ⛔ `args.focus` 是 **CLI `--focus`（一次性人工干跑）**，不是文件覆盖段——文件覆盖段已经进
 *  `digest`（readingsDigest），走「读数变了 ⇒ 跑」这一支：内容变了判读一次，不变不判读。
 *  若把文件覆盖段也塞进 `args.focus`，就会退化成「非空就每轮强制判读」——这正是本任务要消灭的
 *  成本事故（tasks/gap-meta-driver-no-steering-channel-focus-unreachable）。
 *  ⊢ 地板是**安全网不是调优参数**：它防的是「摘要因故恒不变 ⇒ 永不再判读」这一失效模式，
 *    故取一个粗值（缺省 24h）并显式可配，⛔ 不是按成本/收益调出来的阈值（硬规则 4 推论一）。 */
export function shouldJudge(
  args: { digest: string; state: MetaState; focus: string | null; now: number; floorMs: number },
): { judge: boolean; reason: string } {
  if (args.focus) return { judge: true, reason: "focus given by human" };
  if (args.state.digest === null) return { judge: true, reason: "never judged" };
  if (args.state.digest !== args.digest) return { judge: true, reason: "readings changed" };
  const last = args.state.lastJudgedAt ? Date.parse(args.state.lastJudgedAt) : NaN;
  if (!Number.isFinite(last)) return { judge: true, reason: "last-judged timestamp unreadable" };
  if (args.now - last >= args.floorMs) return { judge: true, reason: `floor reached (${Math.round((args.now - last) / 60000)}m since last judge)` };
  return { judge: false, reason: `unchanged since ${args.state.lastJudgedAt}` };
}

/** 语义半地板的缺省值（24h）——粗安全网，见 shouldJudge 的说明。 */
export const JUDGE_FLOOR_MS_DEFAULT = 24 * 60 * 60 * 1000;

// ── 自动驱动通道（把已被读数证实的机制缺陷推进既有任务流水线）────────────────────────────────────
// 人 2026-09-06 裁定：像「同步 69% 失败」「变化检测该不该上升为平台能力」这类问题应当【自动驱动】，
// 不必每次等人确认。自动驱动 = 立一条任务，交给既有的 promotion→worker→fan-in 流水线执行——
// ⛔ 不新建执行机制（那才是膨胀）。
//
// 三条与「提案」通道不同的、更严的机械前置（⛔ 通道选择不由 LLM 自评信心决定，硬规则 4）：
//  ① evidenceKey 必须在【本轮读数】里解析得出——杜绝凭空造证据；解析不出即拒。
//  ② mechanismKeyword 必须在既有任务里搜不到——搜到即拒并报出命中，因为「已有任务在管」与
//     「无人管」修法完全不同（memory dedup-tasks-by-mechanism-not-symptom 的机械化）。
//  ③ 每轮至多 1 条（比提案的 K=3 更严）——立案会被自动晋升并派发，代价比 draft 高得多。

export interface AutoDriveItem {
  title: string;
  problem: string;
  evidenceKey: string;
  mechanismKeyword: string;
  criterion: string;
  expect: string;
  /** 要改的文件（仓库相对路径，逗号分隔）。**必填**——Touches 是 anti-drift 的授权面，
   *  ⛔ 不能硬编码：实测 gap-meta-syncdeveloptodoc 因模板把 Touches 写死成 meta-driver.ts，
   *  而真正要修的是 driver-filters.ts ⇒ worker 结构上改不了对的文件 ⇒ 连撞 3 次重试上限进
   *  needs-human。立案时就把授权面写错，等于立了一条不可能完成的任务。 */
  touches: string;
}

/** 读数里【按业务键索引的数组】——点号路径不能索引数组下标，所以这些必须显式按键查。
 *
 *  ⚠️ 生产首轮（mt-prod-1788703469, 2026-09-06）实测：本表原先【只有 drivers】，
 *  于是同一轮里 autoDrive 引 `criteria.AC-180.verdict`、decision 引 `criteria.AC-143.status`
 *  ——两条都是【真实存在】的读数——却双双被判「解析不出」而拒绝，该轮 1 提 0 立 / 1 提 0 路由。
 *  ⇒ 机制最主要的证据类型（24 条 criteria vs 6 个 driver）在结构上无法被引用，
 *  两条最有价值的输出通道被自己的闸堵死。**这不是 probe 写错，是闸缺表。**
 *
 *  ⊢ 硬规则 5b（在某处修好 X ≠ X 只在那一处）：写这个函数时已经知道「数组要按键索引」并
 *  为 drivers 做了特例，却漏了同一个对象里的其余三个同形数组。补齐时逐个列出，不只补被报出来的那个。 */
export const ID_KEYED_READING_ARRAYS: Record<string, string> = {
  drivers: "kind",
  criteria: "id",
  divergences: "id",
  goals: "id",
  metaRecords: "id",
};

/** 读数里【按 AC id 索引】的数组：`<数组名>.<AC-id>[.<字段>]` 的 `<AC-id>` 就是一条 AC 本身。
 *  ⛔ 只列这两个：其它 id-keyed 数组（drivers/goals/metaRecords）的第二段是 driver kind / GOAL id /
 *  记录 id，即便某段字面量形如 `AC-7`，它也不是「这条 AC」——把它写进 `goal_ac` 会把任务挂到
 *  别人的 AC 上（比不写更坏：读数里出现一个有主的假链接）。 */
export const AC_KEYED_READING_ARRAYS: readonly string[] = ["criteria", "divergences"];

/** evidenceKey ⇒ 它点名的 AC id（`divergences.AC-964.handler` ⇒ `AC-964`；`criteria.AC-180.verdict`
 *  ⇒ `AC-180`）。**三态**（硬规则 3b）：返回 AC id = 该 evidenceKey 确实点名一条 AC；
 *  `null` = 未点名 AC（`drivers.goal.running` / `syncHealth.notFf` / `goals.GOAL-002.status` …）
 *  ⇒ 调用方**不写** `goal_ac`，⛔ 不臆造一个。
 *
 *  **三种点名方式**（都要认，否则闸准入的写法与投影给出的链接对不上）：① 字面 AC id
 *  （`divergences.AC-964.handler`）；② 位置型（`criteria[23].verdict`，AC 从本轮读数取）；
 *  ③ 裸数组名（`divergences`，AC 从**条目标题**取，且必须唯一——gap-meta-goalacfromevidencekey-2）。
 *
 *  为什么这个投影要存在（gap-meta-createautodrivetask）：下一轮的处理者读数
 *  `collectGoalAcTasks` 只读 `tasks/*.md` 的**顶层 `goal_ac`**。meta-driver 为自己立的修复任务
 *  若不写它，同一份读数里就查不到「已有在办 owner」——一条 ready 的修复任务在跑，而该 AC 的偏离
 *  仍报 `handler: {kind:"none", state:"absent"}`（=「没人管」）⇒ 重复报告 / 重复立案无法收敛。
 *  修法是把机械可算的链接写进去，⛔ 不是替语义半下结论。 */
/** 把 evidenceKey 切成路径段。**三种等价写法都必须认**（gap-meta-resolveevidence）：
 *  `divergences.AC-973.repeatCount`（业务键）/ `divergences.0.repeatCount`（点号数字下标）/
 *  `divergences[0].repeatCount`（方括号下标，方括号里也可带引号）。
 *
 *  为什么这是闸的**准入面**而不是便利函数：语义半自然会写出后两种形态，而旧实现只认点号业务键
 *  ⇒ 一条**正确且可执行**的 autoDrive 会被闸以「证据解析不出」静默拒掉（AC-973 的 guardrails 臂
 *  修法就是这样丢的），且拒绝理由只落在**下一轮全新上下文读不到的**轮载体里 ⇒ 同一语法错误无限重复。
 *  「闸允许什么」必须与「人自然写什么」同形（硬规则 3b 的反向：读得懂就必须读）。
 *
 *  三态（硬规则 3b）：方括号未闭合 / 空下标 ⇒ **空数组 = 读不懂**，由调用侧照常判「解析不出」，
 *  ⛔ 不与「解析得出」共用取值。 */
export function evidenceKeySegments(evidenceKey: string): string[] {
  const text = String(evidenceKey ?? "");
  const parts: string[] = [];
  let buf = "";
  const flush = () => { if (buf !== "") { parts.push(buf); buf = ""; } };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ".") { flush(); continue; }
    if (ch === "[") {
      flush();
      const close = text.indexOf("]", i + 1);
      if (close < 0) return []; // 未闭合 ⇒ 读不懂
      let inner = text.slice(i + 1, close).trim();
      if (inner.length >= 2 && (inner[0] === '"' || inner[0] === "'") && inner[inner.length - 1] === inner[0]) {
        inner = inner.slice(1, -1);
      }
      if (inner === "") return []; // 空下标 ⇒ 读不懂
      parts.push(inner);
      i = close;
      continue;
    }
    buf += ch;
  }
  flush();
  return parts;
}

/** 非负十进制整数字面量（`0` / `7`；⛔ `-1` / `01` / `1.5` 不是下标）。 */
const ARRAY_INDEX_SEGMENT = /^(?:0|[1-9]\d*)$/;

/** 一条 AC id 的字面形态。⚠️ 单列常量（⛔ 不在两处各写一份正则）：`goalAcFromEvidenceKey` 既要用它
 *  判 key 的第二段，也要用它判**位置型 key 解析出的那一行**的 id——两处必须同形。
 *  `AC_ID_PATTERN_SOURCE` 是同一形态的**非锚定**来源：裸数组名那条路径要从**条目标题**里扫出 AC id
 *  （标题是一句话，锚定版扫不出），但两者必须同形——⛔ 各写一份正则就会漂移。 */
const AC_ID_PATTERN_SOURCE = "AC-\\d+";
const AC_ID_SEGMENT = new RegExp(`^${AC_ID_PATTERN_SOURCE}$`);

/** 自由文本里出现的**不同** AC id（去重，保持出现顺序）。 */
function distinctAcIdsInText(text: string | null | undefined): string[] {
  return [...new Set(String(text ?? "").match(new RegExp(`\\b${AC_ID_PATTERN_SOURCE}\\b`, "g")) || [])];
}

/** 在 id-keyed 数组里按**业务键**取一条；业务键不命中时，若该段是**数字下标**则按**位置**取。
 *  业务键优先：既有语义不变（`drivers.goal.running` 仍按 `kind` 索引），数字下标只是补上
 *  「语义半自然写的第 0 条」这种寻址。越界 ⇒ undefined（⛔ 不把「越界」伪装成「有证据」）。 */
function findIdKeyed(
  arr: readonly unknown[],
  idField: string,
  segment: string,
): Record<string, unknown> | undefined {
  const byKey = arr.find((x) => String((x as Record<string, unknown> | null)?.[idField]) === segment) as
    | Record<string, unknown>
    | undefined;
  if (byKey) return byKey;
  if (!ARRAY_INDEX_SEGMENT.test(segment)) return undefined;
  const byIndex = arr[Number(segment)] as Record<string, unknown> | undefined;
  return byIndex ?? undefined;
}

export function goalAcFromEvidenceKey(
  evidenceKey: string,
  readings?: MetaRoundReadings | null,
  title?: string | null,
): string | null {
  const parts = evidenceKeySegments(evidenceKey);
  if (parts.length === 0) return null;
  if (!AC_KEYED_READING_ARRAYS.includes(parts[0])) return null;
  // 裸数组名（`divergences` / `criteria`）：key 只引用**整个数组**，它自己不点名任何一条 AC。
  // 证据闸承认这种写法（`resolveEvidence` 返回数组本身，见 gap-meta-goalacfromevidencekey-2 的
  // Finding），但 AC id 只能从**条目标题**里取——这正是本缺陷的修法。⚠️ 标题必须**唯一**点名一条
  // AC：0 条（没写）或 ≥2 条不同 id（标题里写了别人的 AC）⇒ null，⛔ 不猜（猜错就是把任务挂到
  // 别人的 AC 上，比不写更坏）。
  if (parts.length === 1) {
    const ids = distinctAcIdsInText(title);
    return ids.length === 1 ? ids[0] : null;
  }
  const segment = parts[1];
  // 字面 AC id：key 自己就点名了这条 AC（`divergences.AC-964.handler` / `criteria.AC-180`）。
  if (AC_ID_SEGMENT.test(segment)) return segment;
  // 位置型寻址（`criteria[23].verdict` / `divergences.0.handler`）：key 只给出**位置**，AC id 只能
  // 从本轮读数里取——这就是本缺陷（gap-meta-goalacfromevidencekey）。证据闸
  // `resolveEvidence`/`findIdKeyed` **已经**承认这种写法并据此准入，本投影若仍只认字面
  // `AC-<n>`，同一条 autoDrive 就出现「闸说这是证据、链接却为空」的裂缝：下一轮
  // `collectGoalAcTasks` 读不到行 ⇒ handler 报 `absent` ⇒ 重复立案。
  // ⛔ 必须复用**同一个解析函数**（业务键优先、数字下标兜底），否则「闸准入的那一行」与
  // 「派生 AC 的那一行」可能不是同一行（硬规则 3b）。
  if (!ARRAY_INDEX_SEGMENT.test(segment)) return null;
  if (readings == null) return null; // 没有读数 ⇒ 解析不出位置 ⇒ 未点名（⛔ 不臆造）
  const idField = ID_KEYED_READING_ARRAYS[parts[0]];
  // AC-keyed 数组却不在 ID-keyed 表里 ⇒ 这里读不懂它按哪个字段索引 ⇒ 未点名（⛔ 不拿
  // `undefined` 当业务键去比对，那会把每一行都读成命中）。今天两者是子集关系，这条只是稳住
  // 未来新增数组时的三态（硬规则 3b）。
  if (!idField) return null;
  const arr = (readings as unknown as Record<string, unknown>)[parts[0]];
  if (!Array.isArray(arr)) return null; // 该数组不在读数里 ⇒ 未点名
  const row = findIdKeyed(arr, idField, segment);
  if (row === undefined) return null; // 越界 ⇒ 未点名（⛔ 不把「越界」当「有 AC」）
  const id = row[idField];
  return typeof id === "string" && AC_ID_SEGMENT.test(id) ? id : null;
}

/** 按路径在本轮读数里解析证据。`<数组名>.<业务键|下标>[.<字段>…]` 按 ID_KEYED_READING_ARRAYS 查
 *  （业务键优先，数字下标兜底；方括号写法与点号等价，见 `evidenceKeySegments`）。
 *  解析不出 ⇒ undefined（调用侧据此拒绝——⛔ 不允许「引用了一个不存在的读数」的自动驱动）。 */
export function resolveEvidence(readings: MetaRoundReadings, key: string): unknown {
  const parts = evidenceKeySegments(key);
  if (parts.length === 0) return undefined;
  const idField = ID_KEYED_READING_ARRAYS[parts[0]];
  if (idField && parts.length >= 2) {
    const arr = (readings as unknown as Record<string, unknown>)[parts[0]];
    if (!Array.isArray(arr)) return undefined;
    let cur: unknown = findIdKeyed(arr, idField, parts[1]);
    if (cur === undefined) return undefined;
    // 余下各段与通用分支同语义地逐段下钻（⛔ 不做「只取第 3 段、第 4 段起静默丢弃」的特化）
    for (const p of parts.slice(2)) {
      if (cur === null || typeof cur !== "object") return undefined;
      cur = (cur as Record<string, unknown>)[p];
      if (cur === undefined) return undefined;
    }
    return cur;
  }
  let cur: unknown = readings as unknown;
  for (const p of parts) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
    if (cur === undefined) return undefined;
  }
  return cur;
}

/** 证据闸对一条 evidenceKey 的**三态**读数（硬规则 3/3b：三种结局三个取值，⛔ 不得同形）。
 *
 *  ⚠️ 缺陷原样（本任务 Proposal ②）：`driveItems`/`fileDecisions` 此前只拒 `undefined`，于是一个
 *  **值本身是 `null`** 的读数（含义「没读出来」，例如某个 driver 的 `running: null`）像证据一样
 *  过了闸。`undefined`（路径解析不出）与 `null`（解析得出、但该读数「无法读取」）是**两件事**，
 *  同用一个返回值就把「读不懂」伪装成了「有证据」（硬规则 3b）。
 *
 *  ⛔ `0` / `false` / `""` 是**合法读数**，照样准入——本函数只把 `null` 单列，⛔ 不波及它们。 */
export type EvidenceGateReading =
  | { state: "admitted"; value: unknown }
  | { state: "missing"; reason: string }
  | { state: "unreadable"; reason: string };

export function readEvidenceForGate(readings: MetaRoundReadings, key: string): EvidenceGateReading {
  const v = resolveEvidence(readings, key);
  if (v === undefined) {
    return { state: "missing", reason: `evidenceKey ${JSON.stringify(key)} 在本轮读数里解析不出 ⇒ 拒（⛔ 不接受凭空证据）` };
  }
  if (v === null) {
    return { state: "unreadable", reason: `evidenceKey ${JSON.stringify(key)} 解析得到 null——该读数「没读出来」（例如 driver 的 running: null）⇒ 拒（⛔ 读不出 ≠ 有证据；这与「键不在读数里」是两回事）` };
  }
  return { state: "admitted", value: v };
}

/** 既有任务里是否已有人在管这个机制（按机制词搜，⛔ 不按症状词——memory 记的那次真实漏抓）。
 *  **带上状态**：只报文件名不足以判断——「有人正在做」与「有人说做完了但问题还在」需要相反的处置，
 *  而后者（done 却问题依旧）恰恰是最该被驱动的信号，不是拦截的理由。 */
export interface OwningTask { file: string; status: string }
export function findOwningTasks(root: string, keyword: string, cap = 5): OwningTask[] {
  const kw = String(keyword ?? "").trim().toLowerCase();
  if (kw.length < 4) return []; // 太短的词会命中一切，等于没搜
  const dir = path.join(root, "tasks");
  let files: string[];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")); } catch { return []; }
  // ⚠️ 缺陷原样（本任务 Proposal ①）：扫描曾在 `hits.length >= cap` 处**提前 break**——而 cap 在
  // 【状态过滤之前】生效。板上 2622/2698 任务是 done ⇒ 一个常见机制词的前 5 个命中可能全是 done，
  // 板上的第 6 个（真正在办的）owner 结构上永远看不见 ⇒ 条目被当重复挡下，闸却报「没有在办的 owner」。
  // 这正是硬规则 3b：闸读不到 ⇒ 报了一个与「查过且没有」同形的答案。
  // ⇒ 现在扫全板，cap 只作用在【报告面】——且**按类别分别截断**：未决 owner 先入列，done/closed
  //   的是「假完成证据」（会进任务体），不因截断把 live owner 挤出可见集。
  const hits: OwningTask[] = [];
  for (const f of files) {
    try {
      const text = fs.readFileSync(path.join(dir, f), "utf8");
      if (!text.toLowerCase().includes(kw)) continue;
      // status 取 frontmatter 首个 `status:`（⛔ 不 grep 全文——正文里提到 status 的行会误命中）。
      const fm = text.startsWith("---") ? text.slice(3, text.indexOf("\n---", 3)) : "";
      const m = fm.match(/^status:\s*(\S+)\s*$/m);
      hits.push({ file: f, status: m ? m[1] : "unknown" });
    } catch { /* 读不了就跳过这一个 */ }
  }
  const live = hits.filter((o) => o.status !== "done" && o.status !== "superseded");
  const closed = hits.filter((o) => o.status === "done" || o.status === "superseded");
  return [...live.slice(0, cap), ...closed.slice(0, cap)];
}

/** 只有【未完成】的任务才构成「已有人在管」的拦截理由。done/superseded 的命中不拦——
 *  问题仍在而任务已 done，说明那是个假完成，应当被驱动而不是被它挡住。 */
export function blockingOwners(owners: OwningTask[]): OwningTask[] {
  return owners.filter((o) => o.status !== "done" && o.status !== "superseded");
}

/** 读 tasks/<id>.md 的 status；文件不存在 ⇒ null。⛔ 区分「不存在」（null）与「存在但读不出
 *  状态」（"unknown"）——硬规则 6：读不出 ≠ 已完成，unknown 走「拒」分支，⛔ 不当作可覆盖。 */
export function taskFileStatus(root: string, id: string): string | null {
  const f = path.join(root, "tasks", `${id}.md`);
  if (!fs.existsSync(f)) return null;
  try {
    const text = fs.readFileSync(f, "utf8");
    const fm = text.startsWith("---") ? text.slice(3, text.indexOf("\n---", 3)) : "";
    const m = fm.match(/^status:\s*(\S+)\s*$/m);
    return m ? m[1] : "unknown";
  } catch { return "unknown"; }
}

/** 派生 id 已存在时，找第一个不撞的区分后缀（-2、-3…）。⛔ 确定性幂等：同一任务集下返回同一后缀。 */
export function nextCollisionId(root: string, baseId: string): string {
  let n = 2;
  let file = `${baseId}-${n}.md`;
  while (fs.existsSync(path.join(root, "tasks", file))) {
    n++;
    file = `${baseId}-${n}.md`;
  }
  return `${baseId}-${n}`;
}

/** 一条寄给 meta-driver 的消息（`meta/META-NNN.md` 的 proposed 记录，第五种 store kind）。
 *  与 task/adr/goal/document 同级：专用 schema 自己定义送达面——正文【完整】进读数（body），
 *  ⛔ 不存在「只传 title 的截断」。答复（reply）内嵌在同一条记录上，翻 answered 后离开读数。 */
export interface MetaMessage {
  id: string;
  title: string | null;
  status: string;
  handler: string | null;
  reply: string | null;
  body: string;
}

/** probe 输出里对一条 meta 记录的判定输入（语义半的原始产出，机械半随后与 metaRecords 对齐）。 */
export interface MetaRecordOpinionInput {
  metaId: string;
  hasOpinion: boolean;
  note?: string | null;
}

/** 逐条三态：有意见 / 无意见 / 未评估。⛔ 「无意见」与「没读到这条记录」不得共用取值（硬规则 3b）：
 *  probe 显式给出 `hasOpinion:false` 才是「无意见」（看过且无话可说，是真测量）；
 *  probe 完全没提到该记录（或该条形状读不懂）⇒「未评估」——读不懂 ≠ 合格，也不等于「看过且无话可说」。
 *  ⛔ 不是总数、不是布尔：对【每一条】 meta 记录落一个 metaId + 三态（SPEC §5.3 枚举不布尔）。 */
export type MetaRecordOpinion = "has-opinion" | "no-opinion" | "not-evaluated";

export interface MetaRecordJudgment {
  metaId: string;
  opinion: MetaRecordOpinion;
  note: string | null;
}

/** 读【寄给 meta-driver 的消息】——`meta/` 目录里 `status: proposed` 的记录（经 meta-store，⛔ 不手搓
 *  解析 frontmatter）。这是「裸缺陷/要求」的入口：人（或任何一层）用 `quay meta write` 立一条 META
 *  记录，它下一轮就进读数。⛔ 不再用 `label:meta-driver` 的 task——那个标签双义（主题 vs 路由）、双
 *  消费者（worker 实现 + meta-driver 评论），正是被取代的 gap-addressedtasks-conflates-* 缺陷。 */
export function collectMetaRecords(root: string): MetaMessage[] {
  let records: Array<Record<string, unknown>>;
  try {
    records = createMetaStore(path.join(root, "meta")).list({ status: "proposed" });
  } catch { return []; }
  return records.map((m) => ({
    id: String(m.id),
    title: m.title == null ? null : String(m.title),
    status: String(m.status),
    handler: m.handler == null ? null : String(m.handler),
    reply: m.reply == null ? null : String(m.reply),
    body: m.body == null ? "" : String(m.body),
  }));
}

/** 把 probe 的逐条判定与 metaRecords 对齐：对【每一条】 meta 记录落一个三态判定。
 *  ⛔ 判定条数必须 == metaRecords 条数（probe 少答一条 ⇒ 那条落「未评估」，不被静默丢弃——
 *  SPEC §5.3 不枚举对象则零指引价值；负控制见单测）。
 *  对齐规则：
 *    - probe 显式给出 `hasOpinion:true` ⇒ 「有意见」；`hasOpinion:false` ⇒ 「无意见」（真测量）；
 *    - probe 没提到该 metaId，或该条形状读不懂（metaId 空 / hasOpinion 非布尔）⇒ 「未评估」；
 *    - probe 多答了不在 metaRecords 里的 metaId ⇒ 丢弃（判定只覆盖真实输入的消息集，⛔ 不跟着
 *      probe 的幻觉扩出一个不存在的对象）；同一 metaId 出现多条 ⇒ 取第一条（不猜测、不合并）。
 *  ⛔ 纯判定，零副作用：不写 meta 文件——答复的写盘在调用侧（writeMetaReplies），本函数只对齐。 */
export function resolveMetaRecordOpinions(
  metaRecords: MetaMessage[],
  opinions: MetaRecordOpinionInput[],
): MetaRecordJudgment[] {
  const byId = new Map<string, { opinion: "has-opinion" | "no-opinion"; note: string | null }>();
  for (const o of opinions) {
    const id = String(o?.metaId ?? "").trim();
    if (!id || byId.has(id)) continue;
    // 形状读不懂 ⇒ 不登记 ⇒ 落到「未评估」（⛔ 不得当成「无意见」，硬规则 3b）。
    if (typeof o?.hasOpinion !== "boolean") continue;
    byId.set(id, {
      opinion: o.hasOpinion ? "has-opinion" : "no-opinion",
      note: typeof o.note === "string" && o.note.trim() ? o.note.trim() : null,
    });
  }
  return metaRecords.map((m) => {
    const hit = byId.get(m.id);
    return hit
      ? { metaId: m.id, opinion: hit.opinion, note: hit.note }
      : { metaId: m.id, opinion: "not-evaluated" as const, note: null };
  });
}

/** 一条判定的答复文本（纯函数）。⛔ 「未评估」⇒ null（不答复，留 proposed 下一轮再呈现）；
 *  「有意见」⇒ note（空则回退一个显式标记）；「无意见」⇒ 一个确定性标记——两者都必须【答复】
 *  （翻 answered），否则发件人无法区分「被看过但无话」与「根本没被读」。 */
export function metaReplyText(judgment: MetaRecordJudgment): string | null {
  if (judgment.opinion === "not-evaluated") return null;
  if (judgment.opinion === "has-opinion") {
    return judgment.note ?? "(meta-driver 有意见，未附注)";
  }
  return "(meta-driver 无意见)";
}

/** 把逐条判定写回 meta 记录：答复内嵌在同一条记录上（问与答同一对象）、翻 answered。
 *  写盘即提交由 meta-store 的 commit-after-write 负责——内容不变 ⇒ 不提交（AC6 提交洪水闸），
 *  内容变 ⇒ 恰 1 次提交。逐条留痕（⛔ 不只报总数，硬规则 3）。 */
export function writeMetaReplies(
  root: string,
  judgments: MetaRecordJudgment[],
): Array<{ metaId: string; reply: string | null; ok: boolean; reason: string }> {
  const store = createMetaStore(path.join(root, "meta"));
  const out: Array<{ metaId: string; reply: string | null; ok: boolean; reason: string }> = [];
  for (const j of judgments) {
    const reply = metaReplyText(j);
    if (reply === null) {
      out.push({ metaId: j.metaId, reply: null, ok: false, reason: "not-evaluated ⇒ 不答复（留 proposed）" });
      continue;
    }
    try {
      store.write(j.metaId, { status: "answered", reply });
      out.push({ metaId: j.metaId, reply, ok: true, reason: "answered" });
    } catch (e) {
      out.push({ metaId: j.metaId, reply, ok: false, reason: (e as Error).message });
    }
  }
  return out;
}

/** 逗号分隔的仓库相对路径里，【真实存在】的那些。用于「拿得出真出处」这类闸——
 *  ⛔ 存在性是关键：一个逃避责任的升级拿不出真实存在的文件路径，而一个真冲突拿得出。 */
export function existingPaths(root: string, csv: string): string[] {
  return String(csv ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    .filter((rel) => { try { return fs.existsSync(path.join(root, rel)); } catch { return false; } });
}

/** 任务体（四件套）。⛔ 机械渲染自结构化输出——不给 LLM 写文件的权力。 */
export function renderAutoDriveBody(item: AutoDriveItem, evidence: unknown, at: string, staleOwners: string[] = [], taskId?: string): string {
  return [
    "## Finding",
    `${item.problem}`,
    "",
    `本轮读数（${item.evidenceKey}）= \`${JSON.stringify(evidence)}\`，采于 ${at}，由 meta-driver 机械采集。`,
    staleOwners.length > 0
      ? `⚠️ 机制词 \`${item.mechanismKeyword}\` 命中【已完成】任务：${staleOwners.join("、")}——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。`
      : `涉及机制关键词：\`${item.mechanismKeyword}\`（立案前已搜既有任务，无人认领）。`,
    "",
    "## AC（draft）",
    `- [ ] \`${item.criterion}\` ⇒ ${item.expect}`,
    "",
    "## DoD（draft）",
    "- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）",
    "- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制",
    "",
    "## Touches",
    // 机制所在文件（由语义半读码指明）+ 任务体自身（立案纪律要求 self-touch）。
    // self-touch 机械补齐（立案纪律要求任务体自身在 Touches 里）——⛔ 不指望 LLM 记得。
    ...[...new Set([
      ...item.touches.split(",").map((t) => t.trim()).filter(Boolean),
      ...(taskId ? [`tasks/${taskId}.md`] : []),
    ])].map((t) => `- \`${t}\``),
  ].join("\n");
}

/** 立一条任务（复用 quay-native 的 task create CLI，⛔ 不手搓 markdown 落盘）。
 *  **单一构造点**：autoDrive 与 needs-human-task 两条落地路径共用它，⛔ 不各拼一份 argv。
 *
 *  `goalAc`：顶层 `goal_ac`（task→AC 上移背书）。⛔ 缺值/空串 ⇒ **不传该旗标**——写一个空串会被
 *  下一轮 `collectGoalAcTasks` 读成一条指向 `""` 的链接（与「该任务不声明链接」不同形，硬规则 3b）。
 *  ⛔ 调用方只传【真点名了一条 AC】的值（`goalAcFromEvidenceKey`），不臆造。 */
export async function createTask(
  root: string, id: string, title: string, labels: string[], body: string, status?: string,
  goalAc?: string | null,
): Promise<{ ok: boolean; reason: string }> {
  const argv = [
    "node", "--no-warnings", "--experimental-strip-types",
    path.join(root, "packages", "quay-native", "bin", "quay-native.ts"),
    "task", "create", id,
    "--title", title,
    "--labels", labels.join(","),
    ...(status ? ["--status", status] : []),
    ...(goalAc ? ["--goal-ac", goalAc] : []),
    "--body", body,
  ];
  const r = await runAsync(argv, { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });
  if (r.error) return { ok: false, reason: `task create spawn error: ${r.error.message}` };
  if (r.status !== 0) return { ok: false, reason: `task create exit ${r.status}: ${(r.stderr || "").trim().slice(0, 200)}` };
  return { ok: true, reason: `filed as ${id}` };
}

/** autoDrive 的落地（保持既有标签集不变）。
 *  **写入顶层 `goal_ac`**：evidenceKey 点名的是一条 AC ⇒ 把它写进任务 frontmatter，让下一轮
 *  `collectGoalAcTasks` 能认出「这条 AC 已有在办 owner」；未点名 AC ⇒ 不写（见
 *  `goalAcFromEvidenceKey` 的三态）。⛔ 这是本缺陷（gap-meta-createautodrivetask）的修法本体：
 *  只传 --title/--labels/--body 的立案在下一轮读数里**结构上不可见**。
 *
 *  `readings`：**位置型 evidenceKey（`criteria[23].verdict`）的 AC id 只能从本轮读数取**——同一份
 *  读数既喂证据闸也喂这个投影（gap-meta-goalacfromevidencekey），⛔ 不让两条路径各解析一次。
 *  `item.title` 同理**也是**一份读数来源：**裸数组名**（`divergences`）的 key 不点名 AC，唯一的
 *  点名处在条目标题（gap-meta-goalacfromevidencekey-2）——所以标题一并传给投影，⛔ 不在调用方
 *  另写一份「标题里找 AC」的解析（那会与投影各判一次，两条路径可能给出不同答案）。 */
export async function createAutoDriveTask(
  root: string, id: string, item: AutoDriveItem, body: string,
  readings?: MetaRoundReadings | null,
): Promise<{ ok: boolean; reason: string }> {
  return createTask(
    root, id, item.title, ["meta-driver", "driver-candidate"], body,
    undefined, goalAcFromEvidenceKey(item.evidenceKey, readings, item.title),
  );
}

export interface AutoDriveResult { item: AutoDriveItem; id: string | null; accepted: boolean; reason: string }

/** 自动驱动的闸 + 落地。逐条留痕（⛔ 不只报总数）。 */
export async function driveItems(
  root: string, items: AutoDriveItem[], readings: MetaRoundReadings,
  opts: { cap: number; dryRun: boolean; at: string },
): Promise<AutoDriveResult[]> {
  const out: AutoDriveResult[] = [];
  let filed = 0;
  // 全局窗口合计（本任务新增）：**与 probe-routine.ts 的 ① 同一次读法**——从同一载体
  // `.quay/routine-findings.jsonl` 读跨 routine 的尾窗合计（⛔ 不用本轮的局部计数冒充当全局）。
  // 读不到载体 ⇒ `countRecentFilings` 返回 0（与「窗口内确实 0 条」同值——两者都只让闸更松，不回退）。
  const carrierPath = path.join(root, ROUTINE_FINDINGS_REL);
  const nowMs = Date.now();
  // 窗口从 drivers.yml `routine_quota.window_ms` 读（⛔ 不是常量 FILING_WINDOW_MS）——与 probe-routine.ts
  // 的 ① 同源同值，否则两条立案路径会对同一个载体用两个不同的尾窗。
  const globalBase = countRecentFilings(carrierPath, nowMs, routineWindowMs(root), null);
  const globalCeiling = routineGlobalCeiling(root);
  for (const item of items) {
    if (filed >= opts.cap) {
      out.push({ item, id: null, accepted: false, reason: `rate: 本轮已自动驱动 ${filed} 条，上限 ${opts.cap}` });
      continue;
    }
    const evg = readEvidenceForGate(readings, item.evidenceKey);
    if (evg.state !== "admitted") {
      out.push({ item, id: null, accepted: false, reason: evg.reason });
      continue;
    }
    const ev = evg.value;
    const owners = findOwningTasks(root, item.mechanismKeyword);
    const blocking = blockingOwners(owners);
    if (blocking.length > 0) {
      out.push({ item, id: null, accepted: false, reason: `未完成的既有任务已在管（机制词 ${item.mechanismKeyword}）：${blocking.map((o) => `${o.file}[${o.status}]`).join(", ")}` });
      continue;
    }
    // done/superseded 的命中不拦，但要带进任务体——「已 done 却问题依旧」是立案的核心证据。
    const staleOwners = owners.map((o) => `${o.file}[${o.status}]`);
    // 准入判据由**独立纯 Policy 函数**执行（与 probe-routine.ts 收敛到同一个 routineQuotaDecision）。
    // ⚠️ 语义差异（本任务 Plan ②要求写明，⛔ 不假装两条链同构）：这里的 `perRoutine: filed` 是
    // **本轮函数内局部计数**（不是跨轮读载体），而 probe-routine.ts 的 `perRoutine` 是**跨轮载体尾窗
    // 读数**——两者都叫 recentCount，量的来源不同。`global` 则与 ① 一致：载体尾窗合计（跨 routine）
    // + 本轮已驱动数（meta 自身不写该载体 ⇒ 只有本地 +filed 才把本轮计入全局，与 ① 的
    // +acceptedThisRound 形状一致）。结果交给 gateFinding 以保持 quality → dedup → rate/global-rate 的闸序。
    const quota = routineQuotaDecision(
      { perRoutine: filed, global: globalBase + filed },
      { k: opts.cap, globalCeiling },
    );
    const gate = gateFinding(proposalCandidateText({ title: item.title, criterion: item.criterion, origin: item.problem }), { existingKeys: [], quota });
    if (!gate.accept) { out.push({ item, id: null, accepted: false, reason: gate.reason }); continue; }

    const baseId = `gap-meta-${item.mechanismKeyword.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}`;
    // ⛔ 派生 id 是 mechanismKeyword 的确定性 slug、不带唯一化 ⇒ 可能撞上既有任务。撞 done/superseded
    // ⇒ 问题仍在而任务已 done（假完成）⇒ refile 为新任务（加区分后缀，⛔ 不覆盖既有任务体）；
    // 撞未完成/读不出状态 ⇒ 拒（占着 id，覆盖 = 静默吞掉在办任务）。三态必须可区分（硬规则 3b）：
    // `filed as <新 id>` / `rejected: …` / `refiled as <新 id>（既有 <旧 id> 已 done）`。
    const existingStatus = taskFileStatus(root, baseId);
    let id = baseId;
    let refiledFrom: string | null = null;
    if (existingStatus !== null) {
      if (existingStatus === "done" || existingStatus === "superseded") {
        id = nextCollisionId(root, baseId);
        refiledFrom = baseId;
        // 撞上的 done 任务进任务体证据（⛔ 即使 findOwningTasks 因关键词不在其体内而没抓到它）。
        // 格式与 findOwningTasks 的 `${o.file}[${o.status}]` 一致（裸文件名，无 tasks/ 前缀），⛔ 不重复列。
        const collisionOwner = `${baseId}.md[${existingStatus}]`;
        if (!staleOwners.includes(collisionOwner)) staleOwners.push(collisionOwner);
      } else {
        out.push({ item, id: null, accepted: false, reason: `rejected: 既有任务 ${baseId}.md[${existingStatus}] 占着派生 id（未完成）⇒ 不覆盖` });
        continue;
      }
    }
    if (opts.dryRun) {
      out.push({ item, id, accepted: true, reason: refiledFrom ? `dry-run: would refile as ${id}（既有 ${refiledFrom} 已 done）` : "dry-run: would file" });
    } else {
      const c = await createAutoDriveTask(root, id, item, renderAutoDriveBody(item, ev, opts.at, staleOwners, id), readings);
      const reason = c.ok && refiledFrom ? `refiled as ${id}（既有 ${refiledFrom} 已 done）` : c.reason;
      out.push({ item, id, accepted: c.ok, reason });
      if (!c.ok) continue;
    }
    filed++;
  }
  return out;
}

// ── probe 写入守卫（把 FILE-ONLY 从散文变成机制）──────────────────────────────────────────────────
// 实测 2026-09-06：launch.settings.json 是 `defaultMode: bypassPermissions` ⇒ 派出去的 claude -p
// **本来就有全部工具权限**，包括 Write/Edit/Bash。「⛔ 不执行、⛔ 不翻状态」这些话此前**只存在于
// probe 规格的散文里，没有任何机制强制**（硬规则 9：守与不守在记录上无法区分）。
// 人 2026-09-06 裁定给它读代码的能力 ⇒ 读的授权扩大，写的风险随之上升 ⇒ 必须把守卫做成机制。
//
// 契约：**语义半在其运行期间不得改动任何 tracked 文件**——它的产出是 JSON，一切落盘都由本文件
// 在其之后机械执行。故「spawn 期间出现的新改动」= 违约。
// ⛔ 不自动还原：共享检出里同时有别的 driver 在写，还原会毁掉它们的工作。改为**检出即拒**——
// 违约轮 fail-closed，不落任何提案/决策/任务（一个越权的 probe，其输出不可信）。
//
// 2026-09-13 迁移：实现搬到 `probe-write-guard.ts`（第二个消费者 probe-routine.ts 由 quality
// driver 承载 ⇒ 留在这里会形成 quality-gate-driver → probe-routine → meta-driver → quality-gate-driver
// 的 import 环）。此处 re-export 保持所有既有调用点/测试的 import 路径不变，实现仍只有一份。
export { snapshotTrackedChanges, probeWriteViolations } from "./probe-write-guard.ts";

// ── 决策通道（方向问题也必须【被路由】，⛔ 不许停在一个死胡同字段里）──────────────────────────────
// 人 2026-09-06 裁定：这些问题都在自举的 quay 应自行处理的范围内——meta-driver 可以不自己解决，
// 但**要么找到既有机制去解决，要么创建该机制**。
//
// 而 v0 的 humanAttention 是一个【死胡同】：只打印到 stdout + 一个 gitignored 的 jsonl，没有任何
// 人会看到，也没有关闭路径。那正是本文件自己诊断过的 escalations.md 死法（12 条未答、死 10 天）。
// ⇒ 改为路由到既有机制：一个方向问题 = 一条 **draft GOAL 记录**（kind 由 id 前缀派生、status 缺省
// draft、GOAL- 记录不需要 criterion），它落在 /goal?status=draft 的「N 条待人裁定」面上，
// **激活它就是裁定本身**（SPEC-goal-mechanism 裁定 3：draft→active 保留给人）。
// ⛔ 不新建第七个登记面——用的是已经在跑的 goal store 和刚接好的那个可见面。

/** 载体：⛔ 「需要人裁决」不等于「是 GOAL 尺寸」。此前两者被混为一谈——本轮实测那条决策
 *  （SPEC-0809 §3 与 AC-180 冲突）是【政策冲突】而非「我们要什么」，却因 draft→active 恰好是
 *  人裁决界面而被写成 draft GOAL。载体现在按事情的性质选，不按通道选。 */
export type DecisionCarrier = "goal" | "needs-human-task";

export interface DecisionItem {
  title: string;
  question: string;
  options: string;
  evidenceKey: string;
  origin: string;
  /** 载体。缺省 `goal`（向后兼容），但两种载体各有自己的机械闸，缺字段即被该闸拒（fail-closed）。 */
  carrier?: DecisionCarrier;
  /** carrier=goal 必填：作用域（仓库相对路径，逗号分隔）。**必须 ≥3 条真实存在**——
   *  一个只要改一两个文件就能满足的东西，结构上不是 GOAL（颗粒度闸，与 mechanismKeyword 拒症状词同构）。 */
  scope?: string;
  /** carrier=needs-human-task 必填：**互相矛盾的既有立场，逐字引用**。≥2 条，且每条的 `quote`
   *  必须**在 `source` 文件里逐字存在**（fs 校验）。
   *  ⛔ 这是防逃逸的核心，且是【语义】闸不是频率闸：它直接检验 a/b/c 判据的 (b) 步——
   *  「阻碍是不是一个【已经写下】的偏好」。能引出两条互相矛盾的原文 ⇒ 确实需要人在两个既有立场间裁决；
   *  只引得出一条 ⇒ 那条就是答案，应当直接适用（走 autoDrive）；一条都引不出 ⇒ 那是「我不确定」，不是「须人裁决」。
   *  逐字校验让伪造变得昂贵：编不出一段恰好存在于某个真实文件里的话。 */
  conflict?: Array<{ source: string; quote: string }>;
  /** carrier=needs-human-task 必填：机器若自行选错，什么会变得难以撤销。
   *  ⛔ 语义核心之二：一个【容易撤销】的选择不该占用人的注意力——自己选、记录下来即可。
   *  只有代价不可逆时，「交给人」才是负责任而不是逃避。 */
  irreversible?: string;
  /** carrier=needs-human-task 必填：授权面（同 autoDrive 的 Touches）。 */
  touches?: string;
  /** **仅当这条决策是从 `goalOutcomeDisposition` 读数路由出去时**填：被裁的那个 goal id
   *  （`goalOutcomeDisposition.goal`，原样）。
   *
   *  这是决策通道对「我这条 draft GOAL 裁的是哪个 goal」的**结构化回链**（gap-meta-pendingadjudication）。
   *  此前 draft GOAL 的记录里没有任何字段能回指被裁的 goal，读数据此只能每轮把同一条升级重提一次
   *  （实测 repeatCount 43 而 status 未变）。本字段被原样落进轮载体
   *  （`.quay/meta-driver-round.jsonl` 的 `value.decisions[].item`），下一轮的处置读数据此报出
   *  `pendingAdjudication`。⛔ 不从标题/散文里抽 id：换个措辞就不是同一次裁定。
   *  非本读数路由的决策**不要**填它（填错会让一条无关注释掉处置升级的待裁面）。 */
  subjectGoal?: string;
}

/** 下一个可用 GOAL id（薄包装：nextSequenceId 是唯一定义）。⛔ 不复用编号（硬规则 8）。 */
export function nextGoalId(records: Array<Record<string, unknown>>): string {
  return nextSequenceId(records, "GOAL");
}

/** 决策的 origin 正文：问题 + 选项 + 读数出处。`origin` 是 goal-store 的必填 fail-closed 字段，
 *  也是 /goal 列表里可见的一列 ⇒ 内容放这里，人在待裁定面上就能直接读到要裁什么。 */
export function renderDecisionOrigin(item: DecisionItem, evidence: unknown, at: string): string {
  return [
    `【要裁定什么】${item.question}`,
    `【选项与代价】${item.options}`,
    `【实测依据】${item.evidenceKey} = ${JSON.stringify(evidence)}（meta-driver 机械采集于 ${at}）`,
    `【为什么不能机械决定】${item.origin}`,
    `【怎么关闭】认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标 superseded。`,
  ].join("\n");
}

/** 决策的 body 正文：GOAL 契约要求的三段（背景 / 范围与非目标 / 退出条件）。
 *  ⛔ 与 renderDecisionOrigin 分工：origin = 出处引用（要裁什么/选项/实测依据/为何不能机械决定/怎么关闭，
 *  待裁定面上可见的一列）；body = 实质（goal 的 substance，goal-store 对 goal kind 的 create 要求
 *  ≥ MIN_GOAL_BODY_CHARS 非空白）。两者分离，⛔ 不是把 origin 复制进 body（store 契约明文拒绝
 *  「互为副本」的形态——origin 只是 provenance citation，不是 body）。 */
export function renderDecisionBody(item: DecisionItem): string {
  const scope = String(item.scope ?? "").trim();
  return [
    "## 背景",
    `待裁定的方向问题：${item.question}`,
    `为何机器不能自决：${item.origin}`,
    "",
    "## 范围与非目标",
    `作用域：${scope || "（未声明）"}`,
    `选项与代价：${item.options}`,
    "非目标：本记录只承载「要人作何选择」，不预先承诺任一选项的落地——选定后的落地作为后续工作另立案。",
    "",
    "## 退出条件",
    "认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标 superseded。",
  ].join("\n");
}

/** carrier=goal 决策的 write argv（单一构造点——单测据此直接断言 argv 含 `--body` 且其值 ≥40，
 *  ⛔ 不靠读落盘文件反推）。body = renderDecisionBody 的三段正文，origin = renderDecisionOrigin 的出处引用。
 *  `dataRoot` 缺省 = scriptRoot（生产同源）；测试传临时目录隔离落盘（同 fileProposals 的 dataRoot 手法）。
 *
 *  `--subject-goal`（gap-meta-derivependingadjudication）：把决策回链**落到 GOAL 记录自己身上**
 *  （frontmatter `subjectGoal`）。此前回链只存在于 `.quay/meta-driver-round.jsonl` 的 `value.decisions[]`
 *  里，而那是个**会轮转**的载体——实测保留窗口起点 2026-12-19T12:09Z，而 GOAL-919（12-13 立案）与
 *  GOAL-922（12-19T11:31Z 立案）都在窗口之前 ⇒ 下一轮读不到任何 routing 轮 ⇒ `pendingAdjudication:null`
 *  ⇒ 同一条 AC-968 建议被连续重提 107 轮。回链一旦只住在可轮转载体里，「已立案」与「从未立案」就会在
 *  某个时刻之后**永久同形**（硬规则 3b）。⛔ 字段值仍由读数结构性决定（`fileDecisions` 已先跑
 *  `backfillDecisionSubjectGoal`），⛔ 不从标题/散文里抽；不是 GOAL-id 字面形状就不传（fail-closed：
 *  让 store 的字段校验去拒，⛔ 不把一个读不懂的值凑成看起来合格的回链）。 */
export function decisionGoalWriteArgv(
  scriptRoot: string, id: string, item: DecisionItem, origin: string, body: string, dataRoot: string = scriptRoot,
): string[] {
  const sub = ["write", id, "--title", item.title, "--origin", origin, "--body", body];
  const subjectGoal = typeof item.subjectGoal === "string" ? item.subjectGoal.trim() : "";
  if (GOAL_ID_LITERAL_RE.test(subjectGoal)) sub.push("--subject-goal", subjectGoal);
  return goalStoreArgv(scriptRoot, sub, dataRoot);
}

/** 决策 AC 的判据：退出条件 = 该决策已被裁定，即 GOAL 离开 `draft`（active = 认可某选项；
 *  superseded = 否决）。⛔ 不是恒真式：draft 期间判据为假，且**在同一行写出成因**（写面的 attribution
 *  闸要求失败可归因——裸 `exit 1` 会被 `goal-store write` 直接拒掉，这正是本仓库 2026-09-11 那条实测）。
 *  ⛔ 构造自 `goalStoreArgv`（单一来源）：入口/方言/--root 与写路径同源 ⇒ 不会分叉成两份入口解析。
 *  ⚠️ 这条判据由【人裁定】这一动作使其为真，⛔ 不是机器能替人做的判断——它只把「裁没裁」变成可判定的。 */
export function decisionAcCriterion(scriptRoot: string | null, goalId: string, dataRoot: string): string {
  const cli = goalStoreArgv(scriptRoot, ["get", goalId], dataRoot).map(shellQuoteArg).join(" ");
  const cause = `'${goalId} 仍未裁定（draft）—— 认可某选项 ⇒ goal write ${goalId} --status active；否决 ⇒ --status superseded'`;
  return `${cli} | grep -Eq '"status": "(active|superseded)"' || { echo ${cause} >&2; exit 1; }`;
}

/** 供判据字符串用的最小 shell 引用（判据是**文本**，将来由 shell 跑；⛔ 不是本进程的 argv）。 */
function shellQuoteArg(a: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`;
}

/** 决策 AC 的 write argv——**必须先于** decisionGoalWriteArgv 执行（AC-first）。 */
export function decisionAcWriteArgv(
  scriptRoot: string | null, acId: string, goalId: string, item: DecisionItem, origin: string,
  dataRoot: string = scriptRoot ?? "",
): string[] {
  return goalStoreArgv(scriptRoot, [
    "write", acId,
    "--title", `${item.title} — 退出条件`,
    "--status", "draft",
    "--goal", goalId,
    "--criterion", decisionAcCriterion(scriptRoot, goalId, dataRoot),
    "--expect", `该决策已被裁定：${goalId} 离开 draft（active = 认可某选项；superseded = 否决）。draft 期间判据为假并写出成因。`,
    "--origin", origin,
  ], dataRoot);
}

/** 决策自己的质量判据。⛔ 不复用 gateFinding 的 quality 闸——那个 EVIDENCE 正则是为【缺陷发现】
 *  调的（要求正文含文件路径/sha/`exit N` 这类代码形 token），而一个架构方向问题合理地可以不含
 *  这种 token。实测误杀：「变化检测是否上升为平台能力」被拒，理由 "no actionable ## Finding with
 *  reproduction evidence" ⇒ 判据用错了对象。
 *  决策的质量在于【是不是一个真的选择】：有问题、有 ≥2 个带代价的选项、说得出机器为何不能定。
 *  经验依据由 evidenceKey 单独强制（那才是"有实测支撑"的闸），此处不重复要求代码形 token。 */
export function decisionQuality(item: DecisionItem): { ok: boolean; reason: string } {
  if (item.question.trim().length < 20) return { ok: false, reason: "quality: question 过短，说不清要裁什么" };
  if (item.origin.trim().length < 20) return { ok: false, reason: "quality: origin 未说明机器为何不能自决" };
  // ≥2 个选项：按常见枚举符切分，每段需有实质长度。「一个选项的决策不是决策」（probe 规格原话）。
  const segs = item.options.split(/[;；]|[①②③④⑤]|\([a-d]\)|\b[1-4][.)]/u)
    .map((x) => x.trim()).filter((x) => x.length >= 10);
  if (segs.length < 2) return { ok: false, reason: `quality: 只解析出 ${segs.length} 个实质选项——一个选项的决策不是决策` };
  return { ok: true, reason: `accepted: ${segs.length} 个选项，问题与不可自决理由齐备` };
}

/** GOAL 的颗粒度下限：作用域须有 ≥3 条真实存在的路径。改一两个文件就能满足的不是 GOAL。 */
export const GOAL_MIN_SCOPE_ENTRIES = 3;
/** needs-human-task 的冲突下限：≥2 条【逐字可核】的既有立场。 */
export const HUMAN_CALL_MIN_SOURCES = 2;
/** 逐字引用的最短长度，**按 UTF-8 字节**算。太短的片段在任何文件里都能命中，等于没校验。
 *
 *  ⚠️ 为什么是字节不是字符：按字符数标定的阈值是拿 ASCII 校准的，会低估 CJK 的信息密度——
 *  `不存在无判据的活跃验收` 只有 11 个字符却已经相当具体，用 `<12 字符` 判会把它当成"太短"拒掉。
 *  这与本仓库 `cand-cjk-proposal-slot-word-boundary` 踩过的 `\b` 词边界是同一类缺陷：
 *  **一个为 ASCII 调好的判据，遇到 CJK 静默失效。** 24 字节 ≈ ASCII 4 个词 ≈ CJK 8 字，两侧都足够具体。 */
export const HUMAN_CALL_MIN_QUOTE_BYTES = 24;

/** 逐字核对：`quote` 是否**真的**出现在 `source` 文件里。
 *  读不到文件 ⇒ false（fail-closed，⛔ 读不出不得与「核对通过」同形，硬规则 3b）。 */
export function quoteIsVerbatim(root: string, source: string, quote: string): boolean {
  const q = String(quote ?? "").trim();
  if (Buffer.byteLength(q, "utf8") < HUMAN_CALL_MIN_QUOTE_BYTES) return false;
  try {
    return fs.readFileSync(path.join(root, String(source ?? "")), "utf8").includes(q);
  } catch { return false; }
}
/** needs-human-task 的标签（背压闸按它数未关闭条数）。 */
export const HUMAN_CALL_LABEL = "meta-human-call";

// ── 人工裁定的身份判重（gap-meta-carriergate，2026-12-06）────────────────────────────────────
//
// 缺陷：`carrierGate` 只判「这条裁定够不够格」，`fileDecisions` 的 needs-human 分支随后直接
// `renderHumanCallBody` + `createTask`，**没有任何身份判重**；task id 由 title slug 派生 ⇒ 同一
// 裁定换个措辞就是另一个 id。实测同一 AC-936 的人工裁定被逐字重述后立成三条 open 任务
// （gap-meta-call-ac-936-goal-914 / …-needs-a-human-run-goal-request-in / …-goal-914-103），
// 三条的两段 conflict 引用逐字相同，只有 title/evidenceKey 深浅不同。
//
// 身份 = `conflict` 的 (source, quote) 集合 —— **一次裁定就是「在这两段既有立场之间裁决」**。
//   ⛔ 不含 title/question/options：那些是措辞，措辞变了就重复立案正是本缺陷本身。
//   ⛔ 不含 evidenceKey：它是读数指针，深浅会变（实测 `criteria` 与 `criteria.AC-936.verdict`
//      指向同一次裁定），把它算进身份会把同一次裁定拆成两条。
//   ⛔ 不是配额/背压（人 2026-09-06 已否决数量控制）：真正不同的裁定（另一对既有立场）照常立案。
//
// 身份取值三态（硬规则 3b）：`null` = 结构上不是一次裁定（<2 段立场，carrierGate 已拒）；
// 非空 = 可比较的身份。板读不了时 `scanOpenHumanCalls` 返回 `evaluated:false`，与「扫过且一条
// 都没有」不同值 —— 调用侧据此**不做判重**（fail-open 方向：仪器故障不得变成拦住全部人工裁定的策略；
// 代价回到修复前的「可能重复」，⛔ 不是新增失败）。

/** 身份串里 (source, quote) 内的分隔符与 pair 之间的分隔符——用不可打印分隔，免得拼接歧义。 */
const HUMAN_CALL_PAIR_SEP = "\u0000";
const HUMAN_CALL_IDENTITY_SEP = "\u0001";

/** 一次人工裁定的身份：`conflict` 的 (source, quote) 集合（trim、去重、排序，顺序无关）。
 *  <2 段有效立场 ⇒ null（没有可比较的身份，⛔ 不返回空串冒充「查过且不同」）。 */
export function humanCallIdentity(item: { conflict?: Array<{ source?: string; quote?: string }> }): string | null {
  const pairs = (Array.isArray(item?.conflict) ? item.conflict : [])
    .map((c) => ({ source: String(c?.source ?? "").trim(), quote: String(c?.quote ?? "").trim() }))
    .filter((c) => c.source !== "" && c.quote !== "")
    .map((c) => `${c.source}${HUMAN_CALL_PAIR_SEP}${c.quote}`);
  const uniq = [...new Set(pairs)].sort();
  if (uniq.length < HUMAN_CALL_MIN_SOURCES) return null;
  return uniq.join(HUMAN_CALL_IDENTITY_SEP);
}

/** 从既有任务体里抽回身份：`renderHumanCallBody` 渲染的逐字引用行形如
 *  ``- `<source>`：「<quote>」``（标题/自证段的行不带「」）。与 `renderHumanCallBody` 是同一对
 *  写/读半边 ⇒ ⛔ 不另立标记格式；三个月前立的旧任务也能被读回（判重不需要它们被重写）。 */
export function humanCallIdentityFromBody(body: string): string | null {
  const pairs: Array<{ source: string; quote: string }> = [];
  for (const line of String(body ?? "").split("\n")) {
    const m = line.match(/^- `([^`]+)`：「(.*)」\s*$/);
    if (m) pairs.push({ source: m[1].trim(), quote: m[2].trim() });
  }
  return humanCallIdentity({ conflict: pairs });
}

/** 板上一份仍未关闭的人工裁定。 */
export interface OpenHumanCall { id: string; identity: string }

/** 扫描 tasks/ 下所有**未关闭**的 `meta-human-call` 任务并抽回各自身份。
 *  `evaluated:false` = tasks 目录读不了（与「扫过、一条都没有」不同值，硬规则 3b）。
 *  status 读不出（缺 frontmatter 的畸形任务）按【未关闭】计：把读不懂当成已关闭，恰好会让
 *  重复立案静默通过。 */
export function scanOpenHumanCalls(root: string): { evaluated: boolean; calls: OpenHumanCall[] } {
  const dir = path.join(root, "tasks");
  let files: string[];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")); }
  catch { return { evaluated: false, calls: [] }; }
  const calls: OpenHumanCall[] = [];
  for (const f of files) {
    let text: string;
    try { text = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
    // status/labels 只从 frontmatter 取（正文里提到它们不算，硬规则 2）。
    const fmEnd = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
    const fm = fmEnd >= 0 ? text.slice(3, fmEnd) : "";
    if (!new RegExp(`^\\s*-\\s*${escapeRegExp(HUMAN_CALL_LABEL)}\\s*$`, "m").test(fm)) continue;
    const status = fm.match(/^status:\s*(\S+)\s*$/m)?.[1] ?? "unknown";
    if (status === "done" || status === "superseded") continue;
    const identity = humanCallIdentityFromBody(text);
    if (identity) calls.push({ id: f.replace(/\.md$/, ""), identity });
  }
  return { evaluated: true, calls };
}

/** 载体闸：按事情的性质选载体，并对各自的滥用形态设机械下限。
 *
 *  人 2026-09-06 授权 needs-human-task，附加要求「极为谨慎地使用，以防其成为又一种逃避责任的出口」。
 *  ⊢ 按硬规则 9，「谨慎」写成劝告等于没写（守与不守在记录上无法区分）⇒ 必须机械化。三道闸：
 *    ① 真出处：`sources` 里【真实存在】的路径 ≥2 —— 一个真冲突拿得出两个互相矛盾的既有出处，
 *      一句「我不确定」拿不出。存在性由 fs 校验，⛔ 不是长度或关键词。
 *    ② 授权面：必须给 touches —— 说不出该改哪里，就不是「一件卡住的工作」，那是没想清楚。
 *    ③ 背压（在调用侧）：已有未关闭的 meta-human-call ⇒ 拒。**这个出口一次只允许开一条**，
 *      用过就关上，直到人把它关掉 —— 逃避一次的代价是失去再逃避的能力。 */
export function carrierGate(root: string, item: DecisionItem): { ok: boolean; carrier: DecisionCarrier; reason: string } {
  const carrier: DecisionCarrier = item.carrier === "needs-human-task" ? "needs-human-task" : "goal";
  if (carrier === "goal") {
    const hits = existingPaths(root, item.scope ?? "");
    if (hits.length < GOAL_MIN_SCOPE_ENTRIES) {
      return {
        ok: false, carrier,
        reason: `granularity: scope 只解析出 ${hits.length} 条真实路径（需 ≥${GOAL_MIN_SCOPE_ENTRIES}）——改一两个文件就能满足的东西不是 GOAL，请改用 autoDrive 或 needs-human-task`,
      };
    }
    return { ok: true, carrier, reason: `goal: scope ${hits.length} 条真实路径` };
  }
  // 语义闸①：互相矛盾的既有立场，逐字可核。⛔ 不是「引用了几个文件」，是「引的话真的在那个文件里」。
  const conflict = Array.isArray(item.conflict) ? item.conflict : [];
  const verified = conflict.filter((c) => c && quoteIsVerbatim(root, c.source, c.quote));
  if (verified.length < HUMAN_CALL_MIN_SOURCES) {
    const bad = conflict.filter((c) => !verified.includes(c)).map((c) => c?.source ?? "<无 source>");
    return {
      ok: false, carrier,
      reason: `escape-guard: 只核实了 ${verified.length}/${conflict.length} 条逐字冲突引用（需 ≥${HUMAN_CALL_MIN_SOURCES}）`
        + (bad.length ? `；核不上的：${bad.join("、")}` : "")
        + `。⊢ 引不出两条互相矛盾的原文 ⇒ 这不是「两个既有立场要人裁决」：只引得出一条 ⇒ 那条就是答案，直接适用（autoDrive）；一条都引不出 ⇒ 是「我不确定」，不是「须人裁决」`,
    };
  }
  // 语义闸②：不可逆性。容易撤销的选择不该占用人的注意力——自己选、记录即可。
  if (String(item.irreversible ?? "").trim().length < 20) {
    return {
      ok: false, carrier,
      reason: "escape-guard: 未说明「机器若自行选错，什么会变得难以撤销」——一个容易撤销的选择应当自己做并记录，交给人才是逃避",
    };
  }
  if (!String(item.touches ?? "").trim()) {
    return { ok: false, carrier, reason: "escape-guard: needs-human-task 必须给 touches（授权面）——说不出该改哪里的，不是一件卡住的工作" };
  }
  return { ok: true, carrier, reason: `needs-human-task: ${verified.length} 条逐字可核的冲突引用 + 不可逆性说明 + 授权面齐备` };
}

/** needs-human-task 的任务体。⛔ 机械渲染自结构化输出——不给 LLM 写文件的权力（同 autoDrive）。
 *
 *  ── 线首 `**PARKED` 标记是本函数的契约（gap-meta-renderhumancallbody，2026-11-07）───────────
 *  裁定任务的 AC 只能由人勾——worker 结构上做不到——而 `ready-pool-check.isParked` 是派发池
 *  **唯一**的排除半边。缺这一行，任务就走 needs-human →（停放被判失效，退回）todo → ready →
 *  worker → exited-not-landed → ready 的循环：实测 victim `gap-meta-call-ac-936-goal-914-103`
 *  2026-11-07 在 needs-human 停 31 分钟 → todo → 29 秒后 ready → 派给 worker，AC 4 条一条未勾；
 *  而 worker kind 无重试上限 ⇒ 每轮重派，两条 meta-human-call 立案都没让裁定到达人。
 *  这里用的是**既有**标记机制（与 SUPERSEDED/RETREATED 同为位置判定），⛔ 不新建并行机制。
 *
 *  只给标记是「停放的隐形半边」：`needs-human-parking-recheck` 的 ARM 2 每轮复跑任务体里声明的
 *  unpark 检查，所以本函数同时给出**可跑**的只读检查，形状对准 `readUnparkDeclaration` 的读取面
 *  （行首标签 + 块内第一个行内代码段 = 命令 + `输出 \`X\`` = 期望 token）：人在本任务体的
 *  `## 人的裁定` 段写下选择，命令即输出 `ruled`——一条能取假、也能翻绿的读数。
 *
 *  ── 线首标记**不是**停放记录（gap-meta-renderhumancallbody-2，2027-01-01）───────────────────
 *  标记回答「要不要派发」，记录回答「为什么停在这里、该由谁重判」——**前者不是后者的证据**。此前本函数
 *  只写标记、不写任何注册的 `阻碍原因` 记录，于是 `needs-human-parking-recheck.readParkingRecord`
 *  在它的注册形状里一条都找不到 ⇒ **本层自己立的每一条人工裁定**都读成 `not-evaluated`
 *  （实测 2027-01-01T08:20:54Z，`parking.needsHuman.counts`: `not-evaluated: 8`，其中 4 条
 *  `gap-meta-call-*`），「这次裁定是否已过期」对**恰恰是本层产出**的那批是未被测量的量。
 *  ⇒ 这里补一段 `## Needs-Human` + `阻碍原因：`，用的是读取器**已注册**的形状（`PARKING_RECORD_SOURCES`
 *  的第一条），⛔ 不新建词汇、⛔ 不改读取器的 `## Needs-Human` 判据。
 *
 *  ⛔ 理由文本**不得包含任何已注册判据的 token**（`AC 未全勾` / `unsatisfiableUnannotatedAc=[`）：
 *  含了就会被 `recheckOne` 当成「记录下来的判据」去复跑当前任务体，而一次人工裁定**没有可复跑的机械
 *  判据**——那会把每一条人工裁定都报成「停放理由已过期」。正确读数是 `no-registered-judge`
 *  （该读取器自己的注释：「includes every HUMAN park: a human decision has no mechanical judge to
 *  re-run, which is a reading, not a failure to read」）。 */
export const HUMAN_CALL_PARK_REASON =
  "等人工裁定——本任务由 meta-driver 机械立案，裁定权在人，没有可重跑的机械判据（要裁的是什么、有哪些选项见 ## Finding）";
export function renderHumanCallBody(item: DecisionItem, evidence: unknown, at: string, taskId?: string): string {
  // 标记里只留到「天」：`at` 是 ISO 时刻，秒级时间对读它的人没有增益。
  const day = String(at ?? "").slice(0, 10);
  // 无 taskId 时（非生产路径）不渲染路径命令：一条指向 `tasks/undefined.md` 的检查会恒红，
  // 那会把「没渲染」伪装成「人还没裁定」（硬规则 3b）⇒ 退回散文条件 ⇒ 读作 `no-unpark-check`。
  const selfFile = taskId ? `tasks/${taskId}.md` : null;
  return [
    `**PARKED**（${day || "日期未知"}，meta-driver 机械立案；等人工裁定，见 ## Finding）`
      + "：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。"
      + "本任务的 AC 只能由人勾（worker 结构上做不到），放进派发池只会每轮空烧一个 worker 会话。"
      + "⛔ 本标记不表示任何人已作出裁定。",
    "",
    // 停放 RECORD（不是标记）：`## Needs-Human` + `阻碍原因：` 是读取器已注册的读取面。
    "## Needs-Human",
    `- 阻碍原因：${HUMAN_CALL_PARK_REASON}`,
    "",
    "## Unpark",
    selfFile
      ? `- **unpark 检查（只读、可直接跑）**：\`grep -q '^## 人的裁定' ${selfFile} && echo ruled\` —— 输出 \`ruled\` 即表示裁定已写进本任务体的 \`## 人的裁定\` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。`
      : "- **unpark 检查**：渲染时没有 taskId ⇒ 无法指向本任务自己的文件，故不提供可跑命令（人裁定后直接删掉上面的 PARKED 行）。",
    "",
    "## Finding",
    `${item.question}`,
    "",
    `**要人裁决的是什么**：${item.title}`,
    `**选项与代价**：${item.options}`,
    `**为什么机器不能自决**：${item.origin}`,
    `**若机器自行选错，什么难以撤销**：${item.irreversible ?? ""}`,
    `**实测依据**：\`${item.evidenceKey}\` = ${JSON.stringify(evidence)}（meta-driver 机械采集于 ${at}）`,
    "",
    "**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：",
    ...(item.conflict ?? []).map((c) => `- \`${c.source}\`：「${c.quote}」`),
    "",
    "## AC（draft）",
    "- [ ] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段",
    "- [ ] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）",
    "",
    "## DoD（draft）",
    "- [ ] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中",
    "- [ ] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突",
    "",
    "## Touches",
    ...[...new Set([
      ...String(item.touches ?? "").split(",").map((t) => t.trim()).filter(Boolean),
      ...(taskId ? [`tasks/${taskId}.md`] : []),
    ])].map((t) => `- \`${t}\``),
  ].join("\n");
}

export interface DecisionResult { item: DecisionItem; id: string | null; accepted: boolean; reason: string }

/** 证据键落在目标级处置读数上的前缀（与 `extractRoutedDispositionDecisions` 的 `startsWith` 同一身份；
 *  ⛔ 两边都改才算改——本文件只做「从本读数路由出去」的前缀判定，抽取器仍是回链的唯一消费者）。 */
const GOAL_OUTCOME_DISPOSITION_EVIDENCE_PREFIX = "goalOutcomeDisposition";

/** GOAL id 的**字面**形状（⛔ 散文/空白不参与回链，与 `meta-goal-outcome-disposition.ts` 的 `isGoalId` 同义）。
 *  这里单独写一份是刻意的：它是本文件**写入侧**的门，读取侧那道门必须独立成立（否则一个放宽就两边同假）。 */
const GOAL_ID_LITERAL_RE = /^GOAL-[0-9]+$/;

/** 决策回链（`subjectGoal`）在【结构上】由读数决定：一条从 `goalOutcomeDisposition` 读数路由出去的决策，
 *  它裁的就是该读数的 `goal`（那条读数按构造只讲一个目标）。
 *
 *  THE DEFECT THIS CLOSES (gap-meta-extractrouteddispositiondecisions)：模型这一轮没给 subjectGoal 时，
 *  旧代码原样把 item 落进轮载体 ⇒ 载体里没有回链 ⇒ `extractRoutedDispositionDecisions` 的
 *  `if (!isGoalId(it.subjectGoal)) continue` 静默跳过它 ⇒ 下一轮 `pendingAdjudication` 读成 null ⇒
 *  「已立案」与「从未立案」**同形**，抑制不生效，同一裁定一轮轮被重新提出（实读四条 divergence
 *  repeatCount 38–47）。⇒ 回链不许是模型可选字段：在落载体【之前】从本轮读数回填，使它在结构上不可省。
 *
 *  ⛔ 只在 evidenceKey 落在本读数上时回填——别的读数没有「被裁的 goal」这个概念，乱填会让一条无关
 *  注释掉处置升级的待裁面（见 `DecisionItem.subjectGoal` 的约束）。⛔ 不从标题/散文里抽 id：那是把
 *  「换个措辞重述」当成新案，正是本任务要消灭的重复；回填的是**记录下来的读数**。
 *  ⛔ 已给出且形状合格的 subjectGoal 不被覆盖；读数的 goal 不是 GOAL-id 字面形状时**不补**
 *  （⛔ 不把读不懂的输入凑成看起来合格的输出 —— 硬规则 3b）。 */
export function backfillDecisionSubjectGoal(item: DecisionItem, readings: MetaRoundReadings): DecisionItem {
  if (!String(item.evidenceKey ?? "").startsWith(GOAL_OUTCOME_DISPOSITION_EVIDENCE_PREFIX)) return item;
  if (typeof item.subjectGoal === "string" && GOAL_ID_LITERAL_RE.test(item.subjectGoal)) return item;
  const raw = readings.goalOutcomeDisposition?.goal;
  const goal = typeof raw === "string" ? raw.trim() : "";
  if (!GOAL_ID_LITERAL_RE.test(goal)) return item;
  return { ...item, subjectGoal: goal };
}

/** 决策的闸 + 落地。与自动驱动同源的证据纪律：evidenceKey 必须在本轮读数里解析得出。 */
export async function fileDecisions(
  root: string, items: DecisionItem[], readings: MetaRoundReadings,
  records: Array<Record<string, unknown>>,
  opts: { cap: number; dryRun: boolean; at: string; dataRoot?: string },
): Promise<DecisionResult[]> {
  const out: DecisionResult[] = [];
  const keys = new Set<string>();
  for (const r of records) {
    const k = findingKey(proposalCandidateText({ title: String(r.title ?? ""), origin: String(r.origin ?? ""), criterion: "" }));
    if (k) keys.add(k);
  }
  const known = [...records];
  // 板上 open 人工裁定的身份（惰性、每轮一次）：needs-human 分支据此判重。⛔ 不按 title/id 判——
  // id 是 title slug，换个措辞就是新 id，那正是缺陷（见 humanCallIdentity 处注释）。
  let openHumanCalls: ReturnType<typeof scanOpenHumanCalls> | null = null;
  let filed = 0;
  for (const routedItem of items) {
    // 回链先于一切判定：载体里的 item 必须自带 subjectGoal（见 backfillDecisionSubjectGoal）。
    // ⛔ 这不是「补个默认值让闸好过」：subjectGoal 由本轮读数在结构上决定，缺它 = 下一轮读不到「已立案」。
    const item = backfillDecisionSubjectGoal(routedItem, readings);
    if (filed >= opts.cap) {
      out.push({ item, id: null, accepted: false, reason: `rate: 本轮已路由 ${filed} 条决策，上限 ${opts.cap}` });
      continue;
    }
    const evg = readEvidenceForGate(readings, item.evidenceKey);
    if (evg.state !== "admitted") {
      out.push({ item, id: null, accepted: false, reason: evg.reason });
      continue;
    }
    const ev = evg.value;
    const q = decisionQuality(item);
    if (!q.ok) { out.push({ item, id: null, accepted: false, reason: q.reason }); continue; }

    const cg = carrierGate(root, item);
    if (!cg.ok) { out.push({ item, id: null, accepted: false, reason: cg.reason }); continue; }

    if (cg.carrier === "needs-human-task") {
      // ⛔ 这里【没有】数量背压。人 2026-09-06 否掉了「一次只允许开一条」：那是频率控制冒充语义控制，
      // 且方向反了——第一条无论多烂都放行，之后再真实的冲突都被挡，过滤依赖到达顺序而非质量，
      // 还会制造「名额被占用所以不报真问题」的反向激励。防滥用全部落在 carrierGate 的语义闸上。
      // 未关闭的 human-call 是【信息】不是【配额】——它的判重由语义半读码自行完成（⛔ 不再经
      // `label:meta-driver` 标签回流成读数，那个标签双义的通道已被 META 记录取代）。
      const taskId = `gap-meta-call-${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}`;
      // ── 身份判重（gap-meta-carriergate）：同一 (goal,AC)+证据的裁定只许有一条 open 任务。 ──
      // 判据是 conflict 的逐字引用集（见 humanCallIdentity），⛔ 不是 title/id 相似度、更不是配额：
      // 真正不同的裁定（另一对既有立场）照常立案。dry-run 也走这条 —— 拒绝/放行的判定与真落地同源。
      openHumanCalls ??= scanOpenHumanCalls(root);
      const identity = humanCallIdentity(item);
      const duplicate = identity && openHumanCalls.evaluated
        ? openHumanCalls.calls.find((c) => c.identity === identity)
        : undefined;
      if (duplicate) {
        out.push({
          item, id: null, accepted: false,
          reason: `dedup: 同一 (goal,AC)+证据的人工裁定已有 open 任务 ${duplicate.id}`
            + `（身份 = 同一对互相矛盾的既有立场，逐字引用集相同）——⛔ 不重复立案；换个措辞重述同一裁定不算新裁定`,
        });
        continue;
      }
      if (opts.dryRun) {
        out.push({ item, id: taskId, accepted: true, reason: `dry-run: would file as needs-human task ${taskId}` });
      } else {
        const body = renderHumanCallBody(item, ev, opts.at, taskId);
        // ⛔ 这条**有意不传 goal_ac**（硬规则 5b 的显式裁决，不是漏改）：它落的是 needs-human
        // 停放态，而 `collectGoalAcTasks` 的「在办」只认 todo/ready ⇒ 写上也不会改变处理者读数；
        // 且该任务的 owner 是人，不是 worker 流水线——声明一条 AC 链接会把「谁该处理这条 AC」
        // 说成 worker，正是 `handlerKindFor` 用状态白名单防的那种误读。
        const r = await createTask(root, taskId, item.title, [HUMAN_CALL_LABEL, "meta-driver"], body, "needs-human");
        if (!r.ok) { out.push({ item, id: taskId, accepted: false, reason: r.reason }); continue; }
        out.push({ item, id: taskId, accepted: true, reason: `routed as needs-human task ${taskId}（占用唯一名额，关闭后才可再升级）` });
      }
      // 本轮刚立的那条也进判重集：同一份 LLM 输出里换个措辞重述两次，不该在【同一轮】里立成两条
      // （扫描快照早于本次立案，⛔ 不补这一行就会漏掉同轮重复）。
      if (identity) openHumanCalls.calls.push({ id: taskId, identity });
      filed++;
      continue;
    }

    const origin = renderDecisionOrigin(item, ev, opts.at);
    const candidate = proposalCandidateText({ title: item.title, origin, criterion: "" });
    const key = findingKey(candidate);
    if (keys.has(key)) {
      out.push({ item, id: null, accepted: false, reason: "dedup: 已有等价的待裁定记录" });
      continue;
    }

    const id = nextGoalId(known);
    const acId = nextAcId(known);
    if (opts.dryRun) {
      out.push({ item, id, accepted: true, reason: `dry-run: would file AC ${acId} (the decision's exit condition), then draft GOAL ${id}` });
    } else {
      // ⚠️ AC-FIRST（2026-09-17, gap-goal-born-draft-zero-ac-escapes-standing-invariant）：决策 GOAL
      // 按设计出生即 `draft`（待裁定面 /goal?status=draft 就是读它的地方），而写面现在拒绝「出生即
      // draft/active 而名下零 AC」——那正是不变式 AC-217 自己的作用域 {draft, active}。旧写法只写 GOAL
      // ⇒ 落进被禁态、且从此**每次决策路由都 exit 2**（本文件此前从未被该闸覆盖过：它写的是 GOAL，
      // 而旧谓词只管 active 那一半）。决策的退出条件（人裁定）因此作为一条真 AC 先落盘。
      // ⛔ 不是新机制：仍是「先 AC 后 GOAL」这一个写序，与 CLI 和 e2e 走的是同一条。
      const body = renderDecisionBody(item);
      const acArgv = decisionAcWriteArgv(root, acId, id, item, origin, opts.dataRoot ?? root);
      const acRes = await runAsync(acArgv, { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });
      if (acRes.error || acRes.status !== 0) {
        out.push({ item, id, accepted: false, reason: `decision AC write failed (exit ${acRes.status}): ${(acRes.stderr || "").trim().slice(0, 200)}` });
        continue;
      }
      const argv = decisionGoalWriteArgv(root, id, item, origin, body, opts.dataRoot ?? root);
      const r = await runAsync(argv, { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });
      if (r.error || r.status !== 0) {
        out.push({ item, id, accepted: false, reason: `goal write failed (exit ${r.status}): ${(r.stderr || "").trim().slice(0, 200)}` });
        continue;
      }
      // 写盘即提交：goal-store 的 write 自己写盘后立即提交（gap-meta-commitgoalfile）——
      // ⛔ 这里不再二次提交（不新建并行机制）。
      out.push({ item, id, accepted: true, reason: `routed as draft ${id}（可在 /goal?status=draft 看到；退出条件已作为 draft AC ${acId} 先落）` });
    }
    keys.add(findingKey(candidate));
    known.push({ id, title: item.title, origin });
    known.push({ id: acId, title: `${item.title} — 退出条件`, origin, goal: id });
    filed++;
  }
  return out;
}

// ── finding fingerprint：内容/机制/证据身份的稳定身份 + 跨轮增量扫描 ─────────────────────────────
//
// PROBLEM（量自真实语料 `.quay/meta-driver-round.jsonl`，落地本节时 6792 行轮记录里 354 条 meta 轮、
//   359 条 finding：335 条 interpretation + 24 条 autoDrive）：
//   语义半每轮把同一批偏离重新讲一遍。实测 335 条 interpretation 只落在 **35 个 (AC id, 判定类) 主体**
//   上；24 条 autoDrive 落在 22 个机制词上。也就是说 **83.6% 的 finding 实例是重复主体**——它们每轮
//   都被重新过闸/重新立案，而其中绝大多数只是「证据数字动了」（30.3 天 → 31.2 天、第 12 轮 → 第 13 轮）。
//   两个都错的极端：(a) 只按 (id, kind) 判重 ⇒ 证据真变了也被吞掉（「把新事实去重掉」）；
//   (b) 只按正文哈希判重 ⇒ 335/335 全不重复（正文每轮都被重写，实测：把数字/日期/轮号掩码之后
//   仍然 335 条互不相同）⇒ 等于没做。故身份必须拆成两半：
//     · **fingerprint** = kind + 主体（AC id|判定类 / mechanismKeyword|标题）——跨轮不变的那一半；
//     · **revision**   = 材料证据（divergence 的 status/verdict/kind/handler/reason，规范化后；或
//                        autoDrive/decision 的 evidenceKey 解析值）——变了就是新事实，必须处理。
//   同 fingerprint + 同 revision ⇒ 同一轮已有结果，⛔ 不重跑立案链；同 fingerprint + 新 revision ⇒
//   `evidence-change`，必须重跑（⛔ 不因「主体见过」吞掉新证据）。
//
// 这条与 `humanCallIdentity`（gap-meta-carriergate）分工不同、⛔ 不互相替代：
//   那个判的是「一次人工裁定」的身份（逐字引用集），只在 needs-human 分支用；本节的 fingerprint 判的
//   是**所有 finding 的跨轮增量**（interpretation/proposal/autoDrive/decision 四类）。
//
// 规范化规则（= FINDING_FP_VERSION 的语义，改动必须 +1）：只掩掉**非语义噪声**——
//   时间戳/日期、轮号（`round 5`）、序数（`13th`）、带单位的计数（`30.3 days` / `26 rounds` / `1.2 MB`）、
//   千分位数字、长十六进制串；⛔ **不掩裸整数**（`exit 1` 与 `exit 3` 是材料差异），也⛔ 不掩
//   `AC-935` 这类 id（lookbehind 排除 `-` 前缀）。正文改用规范化后的**证据**做 revision，而不是拿
//   整段散文当身份：实测语义半每轮都把同一发现换一种讲法重写，散文做身份会得到 0 去重。

/** fingerprint 规则版本。**规范化规则一改就必须 +1**：版本不等 ⇒ 显式 rebase（全量重扫并留痕），
 *  ⛔ 不得静默沿用旧版本的 fingerprint——那等于把两套规则混成同一个身份（本任务 AC3 的一半）。 */
export const FINDING_FP_VERSION = 1;

/** 短 fingerprint 的十六进制长度（可读性用）。**碰撞检测永远用完整 digest**，见 scanFindingsIncremental：
 *  两个不同 digest 撞同一个短 fp ⇒ `collision`：两项都保留、都处理，并显式报告（⛔ 不静默合并）。 */
export const FINDING_FP_LENGTH = 16;

/** watermark 载体（.quay 下、gitignored 运行时状态；`writeJsonAtomic` 原子覆写）。 */
export const META_FINDING_WATERMARK_REL = path.join(".quay", "meta-finding-watermark.json");
export const FINDING_WATERMARK_FORMAT = "meta-finding-watermark/v1";
/** 条目上限：超出按 lastSeenRound 淘汰最旧的。淘汰只会让未来一轮**多算**（安全方向），⛔ 不会少算。 */
export const FINDING_WATERMARK_MAX_ENTRIES = 5000;
/** 每条保留的 revision 历史上限（只用于判重与审计，⛔ 不是 finding 的完整档案）。 */
export const FINDING_REVISION_HISTORY = 8;

export type MetaFindingKind = "interpretation" | "proposal" | "auto-drive" | "decision";

/** 一条 finding 的**身份输入**（不是 finding 本身：正文只是证据的一部分）。 */
export interface MetaFinding {
  kind: MetaFindingKind;
  /** probe 输出里同 kind 的下标——调用侧据此把判定过滤回原数组。 */
  index: number;
  /** 稳定主体：`<AC id>|<判定类>` / `<机制词>|<标题>` / `<carrier>|<标题>`。⛔ 不含时间戳/轮号/序号。 */
  subject: string;
  /** 材料证据（已规范化；见 canonicalEvidenceValue）。变了 ⇒ 新 revision。 */
  evidence: unknown;
  /** 仅 autoDrive 有：机制词（重放时用它做真实的 `findOwningTasks` 工具面工作）。 */
  mechanismKeyword?: string;
}

/** 证据里**结构性噪声**的键：时间戳、时长、重复计数。它们每轮都变且不携带新事实
 *  （`repeatCount` 正是「重复了几次」这个计数器本身）。⛔ 不把 verdict/status/reason 这类键放进来。 */
export const VOLATILE_EVIDENCE_KEYS: ReadonlySet<string> = new Set([
  "at", "ts", "timestamp", "updatedAt", "lastUpdated", "ageMs", "ageDays", "minutesSinceLastRun",
  "durationMs", "repeatCount", "generatedAt", "scannedAt",
]);

/** 规范化一段 finding 文本：掩掉非语义噪声，保留可判材料差异的部分（规则见本节抬头）。 */
export function normalizeFindingText(value: unknown): string {
  let t = stripEvidenceTimestamp(String(value ?? ""));
  t = t.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, "<ts>");
  t = t.replace(/\d{4}-\d{2}-\d{2}/g, "<date>");
  t = t.replace(/\b[0-9a-f]{7,64}\b/g, "<hex>");
  t = t.replace(/\bround\s+\d+\b/gi, "round <n>");
  // 带单位的计数/时长（30.3 days / 26 rounds / 1.2 MB / 50%）。lookbehind 排除 `-`：`AC-935` 不受影响。
  t = t.replace(/(?<![\w.\-])\d+(?:\.\d+)?\s*(days?|hours?|minutes?|min|seconds?|secs?|ms|rounds?|times?|th|st|nd|rd|B|KB|MB|GB|%)(?![\w])/gi, "<n>$1");
  // 千分位数字（1,258,751）。
  t = t.replace(/(?<![\w.\-])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\w])/g, "<n>");
  return t.replace(/\s+/g, " ").trim();
}

/** 证据值的规范化：字符串走 normalizeFindingText，对象按键排序（序列化稳定），
 *  噪声键按 VOLATILE_EVIDENCE_KEYS 剔除。深度上限防环。 */
export function canonicalEvidenceValue(value: unknown, depth: number = 0): unknown {
  if (depth > 8) return "<deep>";
  if (typeof value === "string") return normalizeFindingText(value);
  if (Array.isArray(value)) return value.map((x) => canonicalEvidenceValue(x, depth + 1));
  if (value && typeof value === "object") {
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(src).sort()) {
      if (VOLATILE_EVIDENCE_KEYS.has(k)) continue;
      out[k] = canonicalEvidenceValue(src[k], depth + 1);
    }
    return out;
  }
  return value;
}

export interface FindingIdentity {
  /** 短 fp（报告/载体用）。 */
  fp: string;
  /** 完整内容 digest（碰撞检测用；⛔ 永不截断）。 */
  digest: string;
  /** 材料证据 revision。 */
  revision: string;
}

/** 一条 finding 的身份。`fpLength` 只在测试/重放里收窄（碰撞臂需要一个能构造出碰撞的长度）。
 *  证据在本函数里**再规范化一次**（幂等）：调用方直接构造 MetaFinding 时也不会把数字噪声带进 revision。 */
export function findingFingerprint(f: MetaFinding, fpLength: number = FINDING_FP_LENGTH): FindingIdentity {
  const digest = sha256OfString(`${f.kind}|${f.subject}`);
  const revision = sha256OfString(JSON.stringify(canonicalEvidenceValue(f.evidence) ?? null));
  return { fp: digest.slice(0, Math.max(1, fpLength)), digest, revision };
}

/** 从一轮 probe 输出抽 finding（四类）。**证据来源写死在同一处**：interpretation 的证据是读数里同 id
 *  的 divergence 记录（不是它自己的散文——散文每轮都被重写），autoDrive/decision 的证据是
 *  evidenceKey 在本轮读数里解析出来的值。⛔ 不在别处再抽一遍（硬规则 5b）。 */
export function findingsFromProbeOutput(
  parsed: { divergences: unknown[]; proposals: Proposal[]; autoDrive: AutoDriveItem[]; decisions: DecisionItem[] },
  readings: MetaRoundReadings,
): MetaFinding[] {
  const out: MetaFinding[] = [];
  const liveDivergences = new Map<string, Record<string, unknown>>();
  for (const d of readings.divergences ?? []) {
    if (!d || typeof d !== "object") continue;
    const id = String((d as unknown as Record<string, unknown>).id ?? "").trim();
    if (id) liveDivergences.set(id, d as unknown as Record<string, unknown>);
  }
  parsed.divergences.forEach((raw, index) => {
    const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const id = String(r.id ?? "").trim();
    const verdictKind = String(r.kind ?? "").trim();
    const live = id ? liveDivergences.get(id) : undefined;
    out.push({
      kind: "interpretation",
      index,
      subject: id ? `${id}|${verdictKind || "unknown"}` : `text|${normalizeFindingText(r.interpretation)}`,
      // 读数里有同 id 的 divergence ⇒ 证据就是它（材料字段）；没有 ⇒ 退回本条散文（保守：散文变了就算新）。
      evidence: live
        ? canonicalEvidenceValue({
          status: live.status, verdict: live.verdict, kind: live.kind, handler: live.handler ?? null, reason: live.reason,
          // 【修复在哪一面】必须进 evidence（task gap-meta-filegoalbranchunmergedtask）：一条 landed
          // 判据跑不动、而 `goal/<goal>` 上已有更新记录的 AC，与一条从未被修过的 AC 在「同一条建议
          // 是否重复」上此前逐字相同 ⇒ 语义半只会重发同一句「重写记录」。带上这两个字段后，分支上
          // 出现一条更新的记录会改变 finding 的 revision，判读被重新唤醒，且看到的证据里就有分支名。
          recordState: live.recordState ?? null,
          recordBehindBranch: live.recordBehindBranch ?? null,
        })
        : canonicalEvidenceValue({ interpretation: r.interpretation, recommendation: r.recommendation }),
    });
  });
  parsed.proposals.forEach((p, index) => {
    out.push({
      kind: "proposal",
      index,
      subject: `${normalizeFindingText(p.goal)}|${normalizeFindingText(p.title)}`,
      evidence: canonicalEvidenceValue({ criterion: p.criterion, expect: p.expect, origin: p.origin, supersedes: p.supersedes ?? null }),
    });
  });
  parsed.autoDrive.forEach((a, index) => {
    const evg = readEvidenceForGate(readings, a.evidenceKey);
    out.push({
      kind: "auto-drive",
      index,
      subject: `${normalizeFindingText(a.mechanismKeyword)}|${normalizeFindingText(a.title)}`,
      evidence: canonicalEvidenceValue({
        problem: a.problem, expect: a.expect, touches: a.touches,
        evidenceKey: a.evidenceKey,
        evidence: evg.state === "admitted" ? evg.value : { state: evg.state },
      }),
      mechanismKeyword: a.mechanismKeyword,
    });
  });
  parsed.decisions.forEach((d, index) => {
    const evg = readEvidenceForGate(readings, d.evidenceKey);
    out.push({
      kind: "decision",
      index,
      subject: `${d.carrier ?? "goal"}|${normalizeFindingText(d.title)}`,
      evidence: canonicalEvidenceValue({
        question: d.question, options: d.options, origin: d.origin, scope: d.scope ?? null,
        irreversible: d.irreversible ?? null, touches: d.touches ?? null,
        // 逐字引用是**身份**（humanCallIdentity 的同一条判据），规范化后排序：顺序无关、措辞敏感。
        conflict: [...(d.conflict ?? [])].map((c) => `${c.source}\u0000${c.quote}`).sort(),
        evidenceKey: d.evidenceKey,
        evidence: evg.state === "admitted" ? evg.value : { state: evg.state },
      }),
    });
  });
  return out;
}

/** 一条 finding 处理完之后**发生了什么**。判重只看它：没产出结果的重复项可以少执行，
 *  但「上次被拒」是否可沿用取决于拒绝是不是**内容确定**的（见 findingOutcomeSkippable）。 */
export interface FindingRecordedOutcome {
  status: "recorded" | "filed" | "refused";
  /** filed 时的落点 id（task 或 goal）。 */
  id: string | null;
  /** filed 时落在哪个 store（用于 `findingTargetStillOpen` 的存在性复核）。 */
  carrier: "task" | "goal" | null;
  /** refused 的原因类别。 */
  reasonClass: string | null;
}

export interface FindingWatermarkEntry {
  fp: string;
  digest: string;
  /** 主体（报告/碰撞清单用；⛔ 不参与判重）。 */
  subject: string;
  /** 见过的 revision（最近 FINDING_REVISION_HISTORY 个）。 */
  revisions: string[];
  firstSeenRound: number | null;
  lastSeenRound: number | null;
  seen: number;
  outcome: FindingRecordedOutcome | null;
}

export type FindingWatermarkRead =
  | { state: "ok"; fpVersion: number; entries: Record<string, FindingWatermarkEntry> }
  | { state: "missing"; reason: string }
  | { state: "corrupt"; reason: string };

export interface FindingWatermarkState {
  format: typeof FINDING_WATERMARK_FORMAT;
  fpVersion: number;
  updatedAt: string;
  round: number | null;
  rebase: { from: number | null; to: number; reason: string; at: string } | null;
  entries: Record<string, FindingWatermarkEntry>;
}

function isRecordedOutcome(raw: unknown): raw is FindingRecordedOutcome {
  if (!raw || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  return (o.status === "recorded" || o.status === "filed" || o.status === "refused")
    && (o.id === null || typeof o.id === "string")
    && (o.carrier === null || o.carrier === "task" || o.carrier === "goal")
    && (o.reasonClass === null || typeof o.reasonClass === "string");
}

function parseWatermarkEntry(raw: unknown): FindingWatermarkEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.fp !== "string" || !r.fp) return null;
  if (typeof r.digest !== "string" || !r.digest) return null;
  if (typeof r.subject !== "string") return null;
  if (!Array.isArray(r.revisions) || r.revisions.some((x) => typeof x !== "string")) return null;
  if (typeof r.seen !== "number" || !Number.isFinite(r.seen)) return null;
  if (r.outcome !== null && !isRecordedOutcome(r.outcome)) return null;
  return {
    fp: r.fp,
    digest: r.digest,
    subject: r.subject,
    revisions: r.revisions as string[],
    firstSeenRound: typeof r.firstSeenRound === "number" ? r.firstSeenRound : null,
    lastSeenRound: typeof r.lastSeenRound === "number" ? r.lastSeenRound : null,
    seen: r.seen,
    outcome: (r.outcome as FindingRecordedOutcome | null) ?? null,
  };
}

/** 读 watermark。**三态**（硬规则 3b/6）：missing（载体不存在）/ corrupt（存在但读不懂）/ ok。
 *  ⛔ 损坏永不抛、也永不与「没有历史」同形——两者都退回全量扫描，但扫描读数里会分别点名 `rebase.reason`。 */
export function readFindingWatermark(root: string, rel: string = META_FINDING_WATERMARK_REL): FindingWatermarkRead {
  const file = path.join(root, rel);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "missing", reason: `${rel} 不存在（首次启用/被清理）` };
    return { state: "corrupt", reason: `${rel} 读不出（${code ?? (e as Error).message}）` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "corrupt", reason: `${rel} 不是合法 JSON（${(e as Error).message}）` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { state: "corrupt", reason: `${rel} 顶层不是对象` };
  }
  const o = parsed as Record<string, unknown>;
  if (o.format !== FINDING_WATERMARK_FORMAT) {
    return { state: "corrupt", reason: `${rel} format=${JSON.stringify(o.format)} != ${FINDING_WATERMARK_FORMAT}` };
  }
  if (typeof o.fpVersion !== "number" || !Number.isInteger(o.fpVersion)) {
    return { state: "corrupt", reason: `${rel} fpVersion 不是整数（${JSON.stringify(o.fpVersion)}）` };
  }
  if (!o.entries || typeof o.entries !== "object" || Array.isArray(o.entries)) {
    return { state: "corrupt", reason: `${rel} entries 不是对象` };
  }
  const entries: Record<string, FindingWatermarkEntry> = {};
  for (const [fp, rawEntry] of Object.entries(o.entries as Record<string, unknown>)) {
    const entry = parseWatermarkEntry(rawEntry);
    if (!entry) return { state: "corrupt", reason: `${rel} 条目 ${fp} 形状不合格` };
    entries[fp] = entry;
  }
  return { state: "ok", fpVersion: o.fpVersion, entries };
}

/** 原子写 watermark（`writeJsonAtomic`，与其它状态载体同一实现）。条目按 **digest** 键（碰撞时
 *  两个主体各占一条、互不覆盖），按 lastSeenRound 有界淘汰。 */
export function writeFindingWatermark(
  root: string, state: FindingWatermarkState, rel: string = META_FINDING_WATERMARK_REL,
): { ok: boolean; reason: string } {
  const all = Object.values(state.entries);
  const kept: Record<string, FindingWatermarkEntry> = {};
  if (all.length > FINDING_WATERMARK_MAX_ENTRIES) {
    all.sort((a, b) => (b.lastSeenRound ?? -1) - (a.lastSeenRound ?? -1));
    for (const e of all.slice(0, FINDING_WATERMARK_MAX_ENTRIES)) kept[e.digest] = e;
  } else {
    for (const e of all) kept[e.digest] = e;
  }
  try {
    writeJsonAtomic(path.join(root, rel), { ...state, entries: kept });
    return { ok: true, reason: `wrote ${Object.keys(kept).length} entries (fpVersion ${state.fpVersion})` };
  } catch (e) {
    // 写失败不致命（下一轮退回全量扫描——安全方向），但必须如实报告，⛔ 不静默。
    return { ok: false, reason: `watermark write failed: ${(e as Error).message}` };
  }
}

/** 拒绝原因 → 类别（判重只对**内容确定**的类别沿用，见 findingOutcomeSkippable）。 */
export function classifyFindingRefusal(reason: string): string {
  const r = String(reason ?? "");
  if (/^rate:/.test(r)) return "rate";
  if (/^dedup:/.test(r)) return "dedup";
  if (/^quality:/.test(r)) return "quality";
  if (/evidenceKey|证据闸/.test(r)) return "evidence";
  if (/既有任务|未完成的既有任务/.test(r)) return "owner";
  if (/^dry-run:/.test(r)) return "dry-run";
  if (/^rejected:/.test(r)) return "rejected";
  return "other";
}

/** 哪些「上次的结局」可以安全沿用。⛔ 这是等价性（本任务 AC2）的承重点：
 *  · `recorded`（interpretation，没有立案副作用）⇒ 可跳过；
 *  · `filed` ⇒ 可跳过，但生产侧还要 `findingTargetStillOpen` 复核落点是否仍开着
 *    （driveItems 对 done 任务是 **refile**——「已 done 却问题依旧」是立案的核心证据，跳过它会丢结果）；
 *  · `refused` 只有**内容确定**的类别（quality/evidence）可跳过；rate（本轮配额）、dedup/owner
 *    （板面会变）都不可跳过——它们下一轮可能翻成「应立案」。 */
export const FINDING_SAFE_REFUSALS: ReadonlySet<string> = new Set(["quality", "evidence"]);

export function findingOutcomeSkippable(outcome: FindingRecordedOutcome | null): { skippable: boolean; reason: string } {
  if (!outcome) return { skippable: false, reason: "没有可沿用的上次结局 ⇒ 重算" };
  if (outcome.status === "recorded") return { skippable: true, reason: "上次已记录（无立案副作用可重做）" };
  if (outcome.status === "filed") return { skippable: true, reason: `上次已落为 ${outcome.carrier ?? "?"}:${outcome.id ?? "?"}` };
  if (outcome.status === "refused" && outcome.reasonClass && FINDING_SAFE_REFUSALS.has(outcome.reasonClass)) {
    return { skippable: true, reason: `上次被内容确定的闸拒绝（${outcome.reasonClass}）` };
  }
  return { skippable: false, reason: `上次结局不可沿用（${outcome.status}:${outcome.reasonClass ?? "-"}）⇒ 重算` };
}

/** 落点是否仍「开着」。读不出/找不到 ⇒ **重算**（安全方向：多做一次，⛔ 不少做一次结果）。 */
export function findingTargetStillOpen(root: string, outcome: FindingRecordedOutcome | null): boolean {
  if (!outcome || outcome.status !== "filed" || !outcome.id) return true;
  const rel = path.join(outcome.carrier === "goal" ? "goals" : "tasks", `${outcome.id}.md`);
  let text: string;
  try { text = fs.readFileSync(path.join(root, rel), "utf8"); } catch { return false; }
  const m = /^status:\s*(\S+)\s*$/m.exec(text);
  if (!m) return false;
  return !FINDING_TARGET_CLOSED.has(m[1].replace(/["']/g, ""));
}

/** 关闭态（与 ready-pool-check / driveItems 的 done|superseded 语义同向；这里把 goal 的终态也算进来）。 */
export const FINDING_TARGET_CLOSED: ReadonlySet<string> = new Set(["done", "superseded", "closed", "archived", "achieved", "abandoned"]);

export type FindingOutcome = "new" | "duplicate" | "evidence-change" | "rule-version-rebase" | "collision" | "reopen";

export interface FindingScanEntry {
  finding: MetaFinding;
  identity: FindingIdentity;
  outcome: FindingOutcome;
  prior: FindingWatermarkEntry | null;
  reason: string;
}

export interface FindingScan {
  fpVersion: number;
  /** 读 watermark 的三态（⛔ 不折叠成布尔）。 */
  watermark: "ok" | "missing" | "corrupt";
  rebase: { from: number | null; to: number; reason: string } | null;
  entries: FindingScanEntry[];
  counts: Record<FindingOutcome, number>;
  /** 短 fp 上的碰撞（两项都保留并处理）。 */
  collisions: Array<{ fp: string; subjects: string[]; digests: string[] }>;
  /** 扫描后的条目状态（新/变项 outcome 先置 null，由 finalizeFindingWatermark 按真实结局填）。 */
  nextEntries: Record<string, FindingWatermarkEntry>;
}

/** 增量扫描：逐条判 `new` / `duplicate` / `evidence-change` / `rule-version-rebase` / `collision` / `reopen`。
 *  ⛔ 不做任何落盘（纯判定 + 可选的落点存在性复核），落盘由调用方在立案之后经 finalize 完成。 */
export function scanFindingsIncremental(
  findings: MetaFinding[],
  prev: FindingWatermarkRead,
  opts: { root?: string | null; round?: number | null; fpVersion?: number; fpLength?: number } = {},
): FindingScan {
  const fpVersion = opts.fpVersion ?? FINDING_FP_VERSION;
  const fpLength = opts.fpLength ?? FINDING_FP_LENGTH;
  const round = opts.round ?? null;
  const counts: Record<FindingOutcome, number> = {
    new: 0, duplicate: 0, "evidence-change": 0, "rule-version-rebase": 0, collision: 0, reopen: 0,
  };
  // rebase：missing/corrupt 都退回全量扫描，但**分别点名**原因（AC3）。版本不同 ⇒ 显式 rebase（不得静默沿用）。
  let rebase: FindingScan["rebase"] = null;
  let nextEntries: Record<string, FindingWatermarkEntry> = {};
  let watermark: FindingScan["watermark"] = prev.state;
  if (prev.state === "ok") {
    if (prev.fpVersion !== fpVersion) {
      rebase = { from: prev.fpVersion, to: fpVersion, reason: "fingerprint-version-changed" };
      // 版本变化：**保留「见过哪些主体」这件事**（fp/digest 与版本无关），但把结局与 revision 清空——
      // 旧结局是旧规则下的产物，按安全方向一律重算（⛔ 不静默沿用）。
      for (const [digest, e] of Object.entries(prev.entries)) {
        nextEntries[digest] = { ...e, revisions: [], outcome: null };
      }
    } else {
      // 深拷贝：本函数不改入参（调用方可能还要读旧状态）。
      for (const [fp, e] of Object.entries(prev.entries)) nextEntries[fp] = { ...e, revisions: [...e.revisions] };
    }
  } else {
    rebase = {
      from: null, to: fpVersion,
      reason: prev.state === "corrupt" ? `watermark-corrupt: ${prev.reason}` : `watermark-missing: ${prev.reason}`,
    };
    nextEntries = {};
  }
  const collisions = new Map<string, { fp: string; subjects: string[]; digests: string[] }>();
  const entries: FindingScanEntry[] = [];
  // 短 fp → 已占该 fp 的完整 digest 集（碰撞检测；条目本体按 **digest** 存，两项都留得住）。
  const fpOwners = new Map<string, Set<string>>();
  for (const e of Object.values(nextEntries)) {
    const set = fpOwners.get(e.fp) ?? new Set<string>();
    set.add(e.digest);
    fpOwners.set(e.fp, set);
  }
  for (const finding of findings) {
    const identity = findingFingerprint(finding, fpLength);
    const prior = nextEntries[identity.digest] ?? null;
    let outcome: FindingOutcome;
    let reason: string;
    const sameFp = fpOwners.get(identity.fp) ?? null;
    if (rebase) {
      outcome = prior ? "rule-version-rebase" : "new";
      reason = `rebase(${rebase.reason}) ⇒ 全量重扫${prior ? "（主体见过，但旧 fingerprint 是旧规则的产物，⛔ 不沿用）" : ""}`;
    } else if (!prior && sameFp !== null && !sameFp.has(identity.digest)) {
      // 短 fp 已被另一个主体占用且完整 digest 不同 ⇒ 碰撞：**两项都保留**（各按 digest 独立成条），
      // 并显式报告。⛔ 不把后者当重复吞掉——那会把一个真实主体静默改名成另一个的身份。
      outcome = "collision";
      reason = `短 fp 碰撞：${identity.fp} 已被 ${[...sameFp].map((d) => d.slice(0, 12)).join(",")} 占用，本条 digest=${identity.digest.slice(0, 12)}… ⇒ 两项都保留并处理`;
      const c = collisions.get(identity.fp) ?? { fp: identity.fp, subjects: [], digests: [] };
      for (const d of sameFp) {
        if (!c.digests.includes(d)) c.digests.push(d);
        const owner = Object.values(nextEntries).find((e) => e.digest === d);
        if (owner && !c.subjects.includes(owner.subject)) c.subjects.push(owner.subject);
      }
      if (!c.subjects.includes(finding.subject)) c.subjects.push(finding.subject);
      if (!c.digests.includes(identity.digest)) c.digests.push(identity.digest);
      collisions.set(identity.fp, c);
    } else if (!prior) {
      outcome = "new";
      reason = "首个 fingerprint";
    } else if (!prior.revisions.includes(identity.revision)) {
      outcome = "evidence-change";
      reason = `同一主体（${finding.subject}）证据变了 ⇒ 新 revision（${identity.revision.slice(0, 12)}…）`;
    } else {
      const skip = findingOutcomeSkippable(prior.outcome);
      if (skip.skippable && opts.root && prior.outcome?.status === "filed" && !findingTargetStillOpen(opts.root, prior.outcome)) {
        outcome = "reopen";
        reason = `上次落点 ${prior.outcome.carrier ?? "?"}:${prior.outcome.id ?? "?"} 已关闭/读不出 ⇒ 重算（「已 done 却问题依旧」本身是立案证据）`;
      } else if (skip.skippable) {
        outcome = "duplicate";
        reason = `同 fingerprint + 同 revision，${skip.reason} ⇒ 不重跑`;
      } else {
        outcome = "reopen";
        reason = skip.reason;
      }
    }
    counts[outcome]++;
    // 维护扫描内状态（**按 digest 键**：碰撞时两个主体各有一条，互不覆盖）。
    const entry: FindingWatermarkEntry = prior
      ? {
          ...prior,
          fp: identity.fp,
          digest: identity.digest,
          subject: finding.subject,
          revisions: prior.revisions.includes(identity.revision)
            ? prior.revisions
            : [...prior.revisions, identity.revision].slice(-FINDING_REVISION_HISTORY),
          seen: prior.seen + 1,
          lastSeenRound: round,
        }
      : {
          fp: identity.fp,
          digest: identity.digest,
          subject: finding.subject,
          revisions: [identity.revision],
          firstSeenRound: round,
          lastSeenRound: round,
          seen: 1,
          outcome: null,
        };
    // 新算出的结局在 finalize 之前是未知的：任何「这次真的处理了」的条目 outcome 置 null。
    if (outcome !== "duplicate") entry.outcome = null;
    nextEntries[identity.digest] = entry;
    const owners = fpOwners.get(identity.fp) ?? new Set<string>();
    owners.add(identity.digest);
    fpOwners.set(identity.fp, owners);
    entries.push({ finding, identity, outcome, prior, reason });
  }
  // 碰撞的报告面**独立于本轮结局**：全量重扫（missing/corrupt/version rebase）时两条都是 `new`，
  // 但短 fp 相撞这件事仍必须被看见（AC3：保留两项 ∧ 报告 collision）。按最终条目重新分组，
  // 覆盖「两条同一轮到达」与「后到者撞已有条目」两种路径。
  for (const entry of Object.values(nextEntries)) {
    const owners = fpOwners.get(entry.fp) ?? new Set<string>();
    owners.add(entry.digest);
    fpOwners.set(entry.fp, owners);
  }
  for (const [fp, digests] of fpOwners) {
    if (digests.size < 2) continue;
    const c = collisions.get(fp) ?? { fp, subjects: [], digests: [] };
    for (const d of digests) if (!c.digests.includes(d)) c.digests.push(d);
    for (const entry of Object.values(nextEntries)) {
      if (entry.fp === fp && !c.subjects.includes(entry.subject)) c.subjects.push(entry.subject);
    }
    collisions.set(fp, c);
  }
  return {
    fpVersion, watermark, rebase, entries, counts,
    collisions: [...collisions.values()],
    nextEntries,
  };
}

/** 把真实结局写回扫描状态，产出可落盘的 watermark。`disposition` 按 `kind#index` 取该条 finding 的结局。 */
export function finalizeFindingWatermark(
  scan: FindingScan,
  disposition: (entry: FindingScanEntry) => FindingRecordedOutcome,
  opts: { round?: number | null; at: string },
): FindingWatermarkState {
  for (const e of scan.entries) {
    // duplicate：沿用上次结局，⛔ 不被本次覆盖（本次根本没执行）。
    if (e.outcome === "duplicate") continue;
    // 条目按 digest 存 ⇒ 碰撞的两个主体各有自己的条目，各自写回自己的结局。
    const target = scan.nextEntries[e.identity.digest];
    if (!target) continue;
    target.outcome = disposition(e);
  }
  return {
    format: FINDING_WATERMARK_FORMAT,
    fpVersion: scan.fpVersion,
    updatedAt: opts.at,
    round: opts.round ?? null,
    rebase: scan.rebase ? { ...scan.rebase, at: opts.at } : null,
    entries: scan.nextEntries,
  };
}

/** 把增量判定的结果过滤回 probe 输出（只丢 `duplicate`，其余都保留）。`kept` 记录每个 kind 保留的
 *  原下标，调用侧据此把立案结果对回 finding。 */
export function filterByFindingScan(
  parsed: { divergences: unknown[]; proposals: Proposal[]; autoDrive: AutoDriveItem[]; decisions: DecisionItem[] },
  scan: FindingScan,
): {
  parsed: { divergences: unknown[]; proposals: Proposal[]; autoDrive: AutoDriveItem[]; decisions: DecisionItem[] };
  kept: Record<MetaFindingKind, number[]>;
  skipped: FindingScanEntry[];
} {
  const kept: Record<MetaFindingKind, number[]> = { interpretation: [], proposal: [], "auto-drive": [], decision: [] };
  const skipped: FindingScanEntry[] = [];
  for (const e of scan.entries) {
    if (e.outcome === "duplicate") skipped.push(e);
    else kept[e.finding.kind].push(e.finding.index);
  }
  const pick = <T>(arr: T[], idx: number[]): T[] => idx.map((i) => arr[i]).filter((x) => x !== undefined);
  return {
    parsed: {
      divergences: pick(parsed.divergences, kept.interpretation),
      proposals: pick(parsed.proposals, kept.proposal),
      autoDrive: pick(parsed.autoDrive, kept["auto-drive"]),
      decisions: pick(parsed.decisions, kept.decision),
    },
    kept,
    skipped,
  };
}

/** 增量读数的落点（进轮记录 fact.value）。⛔ 停用一个布尔：每一类结局都有计数、跳过项逐条枚举
 *  （硬规则 3「枚举，不布尔」），watermark 三态与 rebase 原因都在。 */
export interface IncrementalFindingReading {
  enabled: boolean;
  fpVersion: number;
  watermark: "ok" | "missing" | "corrupt" | "disabled";
  rebase: { from: number | null; to: number; reason: string; at?: string } | null;
  counts: Record<FindingOutcome, number>;
  total: number;
  processed: number;
  reduction: number | null;
  collisions: Array<{ fp: string; subjects: string[]; digests: string[] }>;
  skipped: Array<{ kind: MetaFindingKind; subject: string; fp: string; reason: string }>;
  disabledReason?: string;
  /** watermark 落盘结果（只在启用的非 dry-run 轮出现；⛔ 不把写失败静默掉）。 */
  watermarkWrite?: { ok: boolean; reason: string };
}

export function incrementalFindingReading(scan: FindingScan, enabled: boolean): IncrementalFindingReading {
  const total = scan.entries.length;
  const processed = total - scan.counts.duplicate;
  return {
    enabled,
    fpVersion: scan.fpVersion,
    watermark: enabled ? scan.watermark : "disabled",
    rebase: scan.rebase,
    counts: scan.counts,
    total,
    processed,
    reduction: total === 0 ? null : Number((1 - processed / total).toFixed(4)),
    collisions: scan.collisions,
    skipped: scan.entries
      .filter((e) => e.outcome === "duplicate")
      .map((e) => ({ kind: e.finding.kind, subject: e.finding.subject, fp: e.identity.fp, reason: e.reason })),
  };
}

// ── 冻结语料重放：full vs incremental 的等价性与成本（AC2/AC4/DoD）──────────────────────────────
//
// 语料 = 真实 `.quay/meta-driver-round.jsonl` 里的 meta 轮（每行 facts[] 里 name=="meta-driver" 的那条）。
// ⛔ 不另造语料、⛔ 不用 fixture 冒充生产读数（硬规则 4 推论三）：fixture 只覆盖 collision/损坏这类
//   「生产里不该出现、但必须证明行为正确」的臂，见 test 文件。

export interface FindingCorpusRound {
  round: number | null;
  ts: string | null;
  findings: MetaFinding[];
  /** 语料自己记录的处理结局（interpretation = recorded；autoDrive = filed/refused；缺失 = null 未知）。 */
  recorded: Array<FindingRecordedOutcome | null>;
}

export interface FindingCorpusRead {
  rounds: FindingCorpusRound[];
  /** 总行数（含非 meta 轮）与元数据缺失行数——「读了多少行」必须可核。 */
  lines: number;
  skippedLines: number;
  error: string | null;
}

/** 读冻结语料。逐行流式（轮载体可达 GB 级；`streamLines` 是既有实现，⛔ 不写第二份逐行读取器）。 */
export function readFindingCorpus(carrierPath: string): FindingCorpusRead {
  const rounds: FindingCorpusRound[] = [];
  let lines = 0;
  let skippedLines = 0;
  if (!fs.existsSync(carrierPath)) return { rounds, lines, skippedLines, error: `no corpus at ${carrierPath}` };
  try {
    streamLines(carrierPath, (line: string | null) => {
      lines++;
      if (line === null || !line.trim()) { skippedLines++; return; }
      let rec: unknown;
      try { rec = JSON.parse(line); } catch { skippedLines++; return; }
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) { skippedLines++; return; }
      const r = rec as Record<string, unknown>;
      const facts = Array.isArray(r.facts) ? r.facts : [];
      const fact = facts.find((f) => f && typeof f === "object" && (f as Record<string, unknown>).name === "meta-driver");
      if (!fact) return;
      const value = ((fact as Record<string, unknown>).value ?? {}) as Record<string, unknown>;
      const divergences = Array.isArray(value.interpretations) ? value.interpretations : [];
      const autoDrive = Array.isArray(value.autoDrive) ? value.autoDrive : [];
      const proposals = Array.isArray(value.proposals) ? value.proposals : [];
      const decisions = Array.isArray(value.decisions) ? value.decisions : [];
      if (divergences.length + autoDrive.length + proposals.length + decisions.length === 0) return;
      // 读数面重建：interpretation 的证据来自 divergences；autoDrive/decision 的 evidenceKey 从 base 解析。
      const readingsLike = { ...value, divergences: Array.isArray(value.divergences) ? value.divergences : [] } as unknown as MetaRoundReadings;
      const parsedLike = {
        divergences,
        proposals: proposals as unknown as Proposal[],
        autoDrive: autoDrive.map((a) => (a as Record<string, unknown>).item as AutoDriveItem).filter(Boolean),
        decisions: decisions.map((d) => (d as Record<string, unknown>).item as DecisionItem).filter(Boolean),
      };
      const findings = findingsFromProbeOutput(parsedLike, readingsLike);
      const recorded: Array<FindingRecordedOutcome | null> = findings.map((f) => {
        if (f.kind === "interpretation") return { status: "recorded", id: null, carrier: null, reasonClass: null };
        if (f.kind === "auto-drive") {
          const res = autoDrive[f.index] as Record<string, unknown> | undefined;
          if (!res) return null;
          const accepted = res.accepted === true;
          const reason = String(res.reason ?? "");
          return accepted
            ? { status: "filed", id: typeof res.id === "string" ? res.id : null, carrier: "task", reasonClass: null }
            : { status: "refused", id: null, carrier: null, reasonClass: classifyFindingRefusal(reason) };
        }
        return null; // proposal/decision：本语料未逐条记录结局（⛔ 不猜）
      });
      rounds.push({
        round: typeof r.round === "number" ? r.round : null,
        ts: typeof r.ts === "string" ? r.ts : null,
        findings,
        recorded,
      });
    });
  } catch (e) {
    return { rounds, lines, skippedLines, error: `corpus read failed: ${(e as Error).message}` };
  }
  return { rounds, lines, skippedLines, error: null };
}

export interface FindingReplayOptions {
  fpVersion?: number;
  fpLength?: number;
  /** 真实工具面工作（autoDrive ⇒ `findOwningTasks`）。缺省 no-op（纯身份重放）。 */
  work?: (f: MetaFinding) => void;
  /** 门槛（本任务 AC4 的判据；缺省用任务正文里的 ≥50% / ≥30%）。 */
  thresholds?: { executionReduction: number; wallReduction: number };
}

export interface FindingReplayResult {
  fpVersion: number;
  corpus: { rounds: number; findings: number; instancesByKind: Record<string, number> };
  full: { executions: number; roundsWithExecution: number; wallMsTotal: number; wallMsPerRound: number[]; p95WallMs: number | null };
  incremental: {
    executions: number; roundsWithExecution: number; wallMsTotal: number; wallMsPerRound: number[]; p95WallMs: number | null;
    counts: Record<FindingOutcome, number>;
  };
  reductions: { executions: number | null; semanticRounds: number | null; wallP95: number | null; wallTotal: number | null; wallMedian: number | null };
  equivalence: {
    equal: boolean;
    mismatches: Array<{ round: number | null; kind: MetaFindingKind; subject: string; full: string; incremental: string }>;
    unionFindings: number;
  };
  thresholds: { executionReduction: number; wallReduction: number };
  verdict: "adopt" | "maintain";
  maintainReasons: string[];
}

/** 轮时延的 p95 = 最近秩（`ceil(p·n) − 1`），索引约定来自 `dist-stats.ts` 的单一实现。
 *  空样本 ⇒ `null`（未测），⛔ 不是 0（硬规则 6/3b）。 */
function p95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[nearestRankIndex(sorted.length, 0.95)];
}

function outcomeLabel(o: FindingRecordedOutcome | null): string {
  if (!o) return "unknown";
  return `${o.status}${o.id ? `:${o.id}` : ""}${o.reasonClass ? `:${o.reasonClass}` : ""}`;
}

/** 冻结语料上的 full vs incremental 重放。两种模式都**真实计算身份**、都跑 `work`；
 *  差别只在「重复项要不要再执行一次」。等价性按**每条实例的最终结局**比对（full = 语料记录；
 *  incremental = 本次执行或沿用上次同类身份实例的结局），⛔ 不是只比集合大小。 */
export function replayIncrementalFindings(rounds: FindingCorpusRound[], opts: FindingReplayOptions = {}): FindingReplayResult {
  const fpVersion = opts.fpVersion ?? FINDING_FP_VERSION;
  const fpLength = opts.fpLength ?? FINDING_FP_LENGTH;
  const work = opts.work ?? (() => {});
  const thresholds = opts.thresholds ?? { executionReduction: 0.5, wallReduction: 0.3 };
  const instancesByKind: Record<string, number> = { interpretation: 0, proposal: 0, "auto-drive": 0, decision: 0 };
  let fullExecutions = 0;
  let fullRounds = 0;
  let fullWallTotal = 0;
  const fullPerRound: number[] = [];
  let incExecutions = 0;
  let incRounds = 0;
  let incWallTotal = 0;
  const incPerRound: number[] = [];
  const counts: Record<FindingOutcome, number> = {
    new: 0, duplicate: 0, "evidence-change": 0, "rule-version-rebase": 0, collision: 0, reopen: 0,
  };
  const mismatches: FindingReplayResult["equivalence"]["mismatches"] = [];
  const union = new Set<string>();
  // incremental 的 watermark 从 missing 起步（= 真实首次启用形态 ⇒ 第一轮全量 + 显式 rebase）。
  let watermark: FindingWatermarkRead = { state: "missing", reason: "replay start" };

  const now = () => Number(process.hrtime.bigint() / 1000n) / 1000;
  for (const round of rounds) {
    // ── full：每条都执行（真实语料的生产行为）──
    let fullWall = 0;
    for (const f of round.findings) {
      instancesByKind[f.kind] = (instancesByKind[f.kind] ?? 0) + 1;
      union.add(findingFingerprint(f, fpLength).fp);
      const t0 = now();
      findingFingerprint(f, fpLength);
      work(f);
      fullWall += now() - t0;
      fullExecutions++;
    }
    if (round.findings.length > 0) { fullRounds++; fullPerRound.push(fullWall); fullWallTotal += fullWall; }
    // ── incremental：只执行非 duplicate 项 ──
    const scan = scanFindingsIncremental(round.findings, watermark, { round: round.round, fpVersion, fpLength });
    for (const k of Object.keys(counts) as FindingOutcome[]) counts[k] += scan.counts[k];
    let incWall = 0;
    let executedThisRound = 0;
    const resolved = new Map<string, FindingRecordedOutcome | null>();
    // 先按扫描顺序解析：执行项用本次语料记录的结局；重复项沿用**首个同类身份**的结局。
    for (const e of scan.entries) {
      const key = `${e.identity.fp}|${e.identity.revision}`;
      const recorded = round.recorded[e.finding.index] ?? null;
      if (e.outcome === "duplicate") {
        if (!resolved.has(key)) {
          // 沿用的就是扫描状态里记下的结局（本语料里：上次执行时记录的）。
          resolved.set(key, e.prior?.outcome ?? null);
        }
      } else {
        const t0 = now();
        findingFingerprint(e.finding, fpLength);
        work(e.finding);
        incWall += now() - t0;
        incExecutions++;
        executedThisRound++;
        resolved.set(key, recorded);
      }
    }
    if (executedThisRound > 0) { incRounds++; }
    // 每轮数组**包含零执行轮**（=0ms）：这正是机制省下来的那一轮，⛔ 不把它从分母里剔掉。
    incPerRound.push(incWall);
    incWallTotal += incWall;
    // 等价性：每条实例的最终结局必须一致（full = 语料记录；incremental = 执行结果或沿用项）。
    for (const e of scan.entries) {
      const key = `${e.identity.fp}|${e.identity.revision}`;
      const fullOutcome = round.recorded[e.finding.index] ?? null;
      const incOutcome = resolved.get(key) ?? null;
      if (outcomeLabel(fullOutcome) !== outcomeLabel(incOutcome)) {
        mismatches.push({
          round: round.round, kind: e.finding.kind, subject: e.finding.subject,
          full: outcomeLabel(fullOutcome), incremental: outcomeLabel(incOutcome),
        });
      }
    }
    // 推进 watermark：本轮的真实结局写回（重复项沿用旧结局，⛔ 不被覆盖）。
    const next = finalizeFindingWatermark(scan, (e) => {
      const recorded = round.recorded[e.finding.index] ?? null;
      return recorded ?? { status: "recorded", id: null, carrier: null, reasonClass: null };
    }, { round: round.round, at: round.ts ?? "" });
    watermark = { state: "ok", fpVersion: next.fpVersion, entries: next.entries };
  }

  const fullP95 = p95(fullPerRound);
  const incP95 = p95(incPerRound);
  const fullMedian = median(fullPerRound);
  const incMedian = median(incPerRound);
  const executionReduction = fullExecutions === 0 ? null : Number((1 - incExecutions / fullExecutions).toFixed(4));
  const semanticReduction = fullRounds === 0 ? null : Number((1 - incRounds / fullRounds).toFixed(4));
  const wallReduction = fullP95 === null || incP95 === null || fullP95 === 0 ? null : Number((1 - incP95 / fullP95).toFixed(4));
  const wallTotalReduction = fullWallTotal === 0 ? null : Number((1 - incWallTotal / fullWallTotal).toFixed(4));
  const wallMedianReduction = fullMedian === null || incMedian === null || fullMedian === 0 ? null : Number((1 - incMedian / fullMedian).toFixed(4));
  const maintainReasons: string[] = [];
  if (executionReduction === null || executionReduction < thresholds.executionReduction) {
    maintainReasons.push(`repeated finding executions 降幅 ${executionReduction === null ? "未测量" : `${(executionReduction * 100).toFixed(1)}%`} < ${(thresholds.executionReduction * 100).toFixed(0)}%`);
  }
  if (wallReduction === null || wallReduction < thresholds.wallReduction) {
    maintainReasons.push(`每轮工具面 wall P95 降幅 ${wallReduction === null ? "未测量" : `${(wallReduction * 100).toFixed(1)}%`} < ${(thresholds.wallReduction * 100).toFixed(0)}%`);
  }
  if (mismatches.length > 0) maintainReasons.push(`full vs incremental 结局不等价：${mismatches.length} 条实例`);
  return {
    fpVersion,
    corpus: { rounds: rounds.length, findings: fullExecutions, instancesByKind },
    full: { executions: fullExecutions, roundsWithExecution: fullRounds, wallMsTotal: Number(fullWallTotal.toFixed(3)), wallMsPerRound: fullPerRound.map((x) => Number(x.toFixed(3))), p95WallMs: fullP95 === null ? null : Number(fullP95.toFixed(3)) },
    incremental: { executions: incExecutions, roundsWithExecution: incRounds, wallMsTotal: Number(incWallTotal.toFixed(3)), wallMsPerRound: incPerRound.map((x) => Number(x.toFixed(3))), p95WallMs: incP95 === null ? null : Number(incP95.toFixed(3)), counts },
    reductions: { executions: executionReduction, semanticRounds: semanticReduction, wallP95: wallReduction, wallTotal: wallTotalReduction, wallMedian: wallMedianReduction },
    equivalence: { equal: mismatches.length === 0, mismatches: mismatches.slice(0, 50), unionFindings: union.size },
    thresholds,
    verdict: maintainReasons.length === 0 ? "adopt" : "maintain",
    maintainReasons,
  };
}

/** 三轮演示（本任务 DoD）：full → incremental → evidence-change，**载体真落盘再读回**。
 *  它不用内存里的对象硬撑「机制被消费」——每轮之间经 `writeFindingWatermark`/`readFindingWatermark`
 *  走同一条生产读写路径，最后报告载体字节数与每轮的执行清单。 */
export interface ThreeRoundDemoRound {
  corpusRound: number | null;
  ts: string | null;
  counts: Record<FindingOutcome, number>;
  executed: Array<{ kind: MetaFindingKind; subject: string; revision: string }>;
  watermarkEntries: number;
  watermarkBytes: number | null;
}

export interface ThreeRoundDemo {
  window: { corpusRounds: Array<number | null>; evidenceChangeReal: boolean; injected: boolean; note: string };
  rounds: ThreeRoundDemoRound[];
  equivalence: { equal: boolean; mismatches: Array<{ round: number | null; subject: string; full: string; incremental: string }>; unionFindings: number };
  consumed: { watermarkReads: number; watermarkWrites: number; carrierWritten: boolean };
}

/** 找一段三轮窗口，要求第三轮**真的**出现「重复 + 证据变化」（同主体新 revision）。
 *  找不到 ⇒ 退回「第三轮证据变化最多」的窗口；仍然为 0 ⇒ 注入一次证据变化，并在 `injected` 里
 *  明说（⛔ 不把注入的轮伪装成真实读数）。 */
export function replayThreeRoundDemo(rounds: FindingCorpusRound[], opts: { fpVersion?: number; fpLength?: number } = {}): ThreeRoundDemo | null {
  if (rounds.length < 3) return null;
  const fpVersion = opts.fpVersion ?? FINDING_FP_VERSION;
  const fpLength = opts.fpLength ?? FINDING_FP_LENGTH;
  const simulate = (window: FindingCorpusRound[], injectEvidenceChangeOnLast: boolean) => {
    let watermark: FindingWatermarkRead = { state: "missing", reason: "三轮回放起点" };
    const perRound: ThreeRoundDemoRound[] = [];
    const executedUnion = new Set<string>();
    const incOutcomeByInstance: string[] = [];
    const allFindings = window.flatMap((r) => r.findings);
    for (let i = 0; i < window.length; i++) {
      const round = window[i];
      let findings = round.findings;
      let recorded = round.recorded;
      if (injectEvidenceChangeOnLast && i === window.length - 1 && findings.length > 0) {
        // 注入：把第一条 finding 的证据改一个字节 ⇒ 同主体、新 revision。真实语料里找不到证据变化
        // 窗口时才走这里，且 `injected:true` 会写进产物。
        const f = findings[0];
        findings = [{ ...f, evidence: { ...(f.evidence as Record<string, unknown> ?? {}), __injectedEvidenceChange: true } }, ...findings.slice(1)];
        recorded = recorded.slice();
      }
      const scan = scanFindingsIncremental(findings, watermark, { round: round.round, fpVersion, fpLength });
      const executed = scan.entries.filter((e) => e.outcome !== "duplicate")
        .map((e) => ({ kind: e.finding.kind, subject: e.finding.subject, revision: e.identity.revision.slice(0, 12) }));
      for (const x of executed) executedUnion.add(`${x.kind}|${x.subject}|${x.revision}`);
      for (const e of scan.entries) incOutcomeByInstance.push(outcomeLabel(recorded[e.finding.index] ?? null));
      const next = finalizeFindingWatermark(scan, (e) => recorded[e.finding.index] ?? { status: "recorded", id: null, carrier: null, reasonClass: null }, { round: round.round, at: round.ts ?? "" });
      watermark = { state: "ok", fpVersion: next.fpVersion, entries: next.entries };
      // 载体真落盘再读回（同一读写路径；tmp 目录隔离，⛔ 不碰生产 .quay）。
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meta-incr-three-round-"));
      try {
        const w = writeFindingWatermark(dir, next);
        const back = readFindingWatermark(dir);
        if (!w.ok || back.state !== "ok") {
          return { ok: false as const, reason: `载体往返失败：write=${w.reason} read=${back.state}` };
        }
        perRound.push({
          corpusRound: round.round, ts: round.ts,
          counts: scan.counts, executed,
          watermarkEntries: Object.keys(back.entries).length,
          watermarkBytes: fs.statSync(path.join(dir, META_FINDING_WATERMARK_REL)).size,
        });
      } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best-effort */ }
      }
    }
    // 等价性：逐条实例的结局（full = 语料记录；incremental = 上面扫描产生的结局沿用）必须一致。
    const mismatches: ThreeRoundDemo["equivalence"]["mismatches"] = [];
    let k = 0;
    for (const round of window) {
      for (const f of round.findings) {
        const full = outcomeLabel(round.recorded[f.index] ?? null);
        const inc = incOutcomeByInstance[k++] ?? "unknown";
        if (full !== inc) mismatches.push({ round: round.round, subject: f.subject, full, incremental: inc });
      }
    }
    return { ok: true as const, perRound, executedUnion, mismatches };
  };

  // 先找真实窗口：第三轮同时出现 duplicate 与 evidence-change。
  for (let i = 0; i + 3 <= rounds.length; i++) {
    const window = rounds.slice(i, i + 3);
    const last = simulate(window, false);
    if (!last.ok) continue;
    const c = last.perRound[2].counts;
    if (c["evidence-change"] > 0 && c.duplicate > 0) {
      return finalizeDemo(window, last, { evidenceChangeReal: true, injected: false, note: "真实窗口：第三轮同时含重复项与真实证据变化" }, last.executedUnion.size);
    }
  }
  // 退回：第三轮 evidence-change 最多的窗口；若仍为 0 就注入（并明说）。
  let best: { i: number; sim: ReturnType<typeof simulate> } | null = null;
  for (let i = 0; i + 3 <= rounds.length; i++) {
    const sim = simulate(rounds.slice(i, i + 3), false);
    if (!sim.ok) continue;
    const score = sim.perRound[2].counts["evidence-change"] * 1000 + sim.perRound[2].counts.duplicate;
    if (!best || score > (best.sim.ok ? best.sim.perRound[2].counts["evidence-change"] * 1000 + best.sim.perRound[2].counts.duplicate : -1)) best = { i, sim };
  }
  if (best && best.sim.ok) {
    const c = best.sim.perRound[2].counts;
    if (c["evidence-change"] > 0) {
      return finalizeDemo(rounds.slice(best.i, best.i + 3), best.sim, { evidenceChangeReal: true, injected: false, note: "真实窗口（第三轮有证据变化，但未必同时含重复项）" }, best.sim.executedUnion.size);
    }
    // 注入一轮证据变化：仍走同一条扫描/落盘路径。
    const window = rounds.slice(best.i, best.i + 3);
    const injected = simulate(window, true);
    if (injected.ok) {
      return finalizeDemo(window, injected, { evidenceChangeReal: false, injected: true, note: "真实语料里没有「同主体证据变化」的连续三轮窗口 ⇒ 第三轮注入一次证据变化（其余两轮为真实语料）" }, injected.executedUnion.size);
    }
  }
  return null;
}

function finalizeDemo(
  window: FindingCorpusRound[],
  sim: { ok: true; perRound: ThreeRoundDemoRound[]; executedUnion: Set<string>; mismatches: ThreeRoundDemo["equivalence"]["mismatches"] },
  marker: { evidenceChangeReal: boolean; injected: boolean; note: string },
  unionSize: number,
): ThreeRoundDemo {
  return {
    window: { corpusRounds: window.map((r) => r.round), ...marker },
    rounds: sim.perRound,
    equivalence: { equal: sim.mismatches.length === 0, mismatches: sim.mismatches.slice(0, 20), unionFindings: unionSize },
    consumed: { watermarkReads: window.length, watermarkWrites: window.length, carrierWritten: true },
  };
}

// ── 语义半 ────────────────────────────────────────────────────────────────────────────────────────

/** 语义半读数的**单文件**落盘相对路径（.quay 下、gitignored；每轮原子覆写）。
 *  ⚠️ 这个文件**不是** probe 的取数路径（gap-meta-buildprobeprompt）：生产实测 753,799 B，超过
 *  Read 工具 262,144 B 的单文件上限 ⇒ 「Read that file」这条唯一被点名的取数方式，恰好在需要数字
 *  的那一轮机械不可读。它保留给**不吃 Read 上限**的消费者（jq / node / 人用 cat 看全量）；probe
 *  走下面按预算切片的 parts 载体（两者在同一次构造里写出，是同一份 readings）。 */
export const META_DRIVER_READINGS_REL = path.join(".quay", "meta-driver-readings.json");

/** 切片载体目录（.quay 下、gitignored；每轮**整目录重建**，⛔ 不累积——残留的 part-NNN 是纯误读源）。 */
export const META_DRIVER_READINGS_PARTS_REL = path.join(".quay", "meta-driver-readings.parts");
/** 切片清单（小文件）：probe 先读它，再由它点名本轮每个 part 与各自的字节数。 */
export const META_DRIVER_READINGS_MANIFEST_REL = path.join(META_DRIVER_READINGS_PARTS_REL, "manifest.json");

/** Read 工具的单文件上限——判据、probe 规格、切片预算引用**同一个数**（⛔ 不在别处再写一遍字面量）。 */
export const READ_TOOL_MAX_BYTES = 256 * 1024;
/** 单个 part 文件的字节预算 = 上限的一半：中文 reason 的 UTF-8 字节数可达 JS 字符数的 3 倍，
 *  按 `Buffer.byteLength` 实测（⛔ 不按字符数估），留 2× 余量给 envelope 与多字节文本。 */
export const READINGS_PART_BUDGET_BYTES = READ_TOOL_MAX_BYTES / 2;

/** 一条切片：readings 的一个**可独立读出**的部分。重建规则 =「同一 `path` 的切片按 `range` 升序拼接」。
 *  · `range: null`（kind `value`）⇒ `value` 就是该 path 处的完整值；
 *  · kind `array` ⇒ `value` 是该 path 处数组的 `[range[0], range[1])` 项；
 *  · kind `string` ⇒ `value` 是该 path 处字符串的 `[range[0], range[1])` 字符（超长字符串在数组/对象
 *    层切不开，只能按字符切；否则一个超预算的字符串就会让整个 part 超过 Read 上限——硬规则 3b：
 *    ⛔ 不允许「切不动」伪装成「切好了」）。 */
export interface ReadingsShard {
  path: string;
  kind: "value" | "array" | "string";
  range: [number, number] | null;
  total: number | null;
  value: unknown;
}

/** 一个 part 文件的**值**（由 `writeJsonAtomic` 原子写出）。`note` 让每个文件自解释，probe 即使
 *  只读了某一片也能正确理解它是不是完整值。 */
export interface ReadingsPart {
  part: number;
  of: number;
  note: string;
  shards: ReadingsShard[];
}

/** 切片清单：probe 用它判断「我要的那个 path 在哪一个 part 里」，避免把所有片都读进上下文。 */
export interface ReadingsPartsManifest {
  format: "meta-driver-readings-shards/v1";
  readToolMaxBytes: number;
  partBudgetBytes: number;
  /** 完整 readings 单文件的字节数（= `.quay/meta-driver-readings.json` 的大小，供人对照）。 */
  totalBytes: number;
  partCount: number;
  parts: Array<{ file: string; bytes: number; carries: string[] }>;
  reconstruct: string;
}

const PART_NOTE = "Rebuild each \"path\": kind \"array\" shards place their items starting at \"range[0]\" (identical to concatenation when the ranges are contiguous; a gap means those items were sharded individually under their own \"path[i]…\" entries); kind \"string\" shards join their substrings in \"range\" order; \"range\": null (kind \"value\") is already the complete value.";

/** `JSON.stringify` 的**字节**长度（UTF-8）。⛔ 不用 `String.length`：`Read` 上限按字节算，
 *  中文 reason 一字 3 B，用字符数会把超限文件判成合格（硬规则 3b）。 */
function jsonByteLen(v: unknown): number {
  const s = JSON.stringify(v);
  return Buffer.byteLength(s === undefined ? "null" : s, "utf8");
}

/** 切片值时用的**值**预算。它按 compact JSON 度量，而落盘是 pretty-printed（缩进会把每个数组项/
 *  对象键摊到单独一行，实测可涨到 2-4 倍）⇒ 取 part 预算的 1/4，让「一条切片装进一个 part」有
 *  足够余量；真正的**硬保证**由 `packReadingsParts` 的实测把守（见那里的兜底）。 */
const READINGS_SHARD_VALUE_BUDGET = READINGS_PART_BUDGET_BYTES / 4;

/** 把一个值在**指定 path 上**递归切成放得进 `valueBudget` 的切片（数组切项、对象切键、字符串切字符）。
 *  `path` 参数是给「超限切片再切细」用的：再切出来的切片必须落在同一个 path 坐标里。 */
function shardValueAt(p: string, value: unknown, valueBudget: number, out: ReadingsShard[]): void {
  if (jsonByteLen(value) <= valueBudget) {
    out.push({ path: p, kind: "value", range: null, total: null, value });
    return;
  }
  if (Array.isArray(value)) {
    const sizes = value.map((v) => jsonByteLen(v));
    let i = 0;
    while (i < value.length) {
      // 单项本身就超预算 ⇒ 下沉到该项内部再切（path 变成 `path[i]`，⛔ 不吐一个超限的切片）。
      if (sizes[i] + 2 > valueBudget) { shardValueAt(`${p}[${i}]`, value[i], valueBudget, out); i += 1; continue; }
      let j = i;
      let sum = 2; // `[` + `]`
      while (j < value.length && sum + sizes[j] + (j > i ? 1 : 0) <= valueBudget) {
        sum += sizes[j] + (j > i ? 1 : 0);
        j += 1;
      }
      out.push({ path: p, kind: "array", range: [i, j], total: value.length, value: value.slice(i, j) });
      i = j;
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) shardValueAt(p === "" ? k : `${p}.${k}`, v, valueBudget, out);
    return;
  }
  if (typeof value === "string") {
    let start = 0;
    while (start < value.length) {
      let len = Math.min(value.length - start, Math.max(1, valueBudget - p.length - 64));
      for (;;) {
        const cand: ReadingsShard = {
          path: p, kind: "string", range: [start, start + len], total: value.length, value: value.slice(start, start + len),
        };
        // 转义序列（引号/反斜杠/控制字符）会让 JSON 文本比原字符更长 ⇒ 实测后收缩。
        if (jsonByteLen(cand) <= valueBudget || len <= 1) { out.push(cand); break; }
        len = Math.max(1, Math.floor(len / 2));
      }
      start += len;
    }
    return;
  }
  // number / boolean / null 不可能超预算；走到这里说明与实测不一致 ⇒ 原样输出（不静默丢值）。
  out.push({ path: p, kind: "value", range: null, total: null, value });
}

/** 把 readings 切成**每条都放得进一个 part** 的切片列表。纯函数——落盘与重建由调用方/测试各自做，
 *  因此可以在不写盘的情况下断言切片性质。 */
export function shardReadings(readings: unknown, valueBudget: number = READINGS_SHARD_VALUE_BUDGET): ReadingsShard[] {
  const out: ReadingsShard[] = [];
  shardValueAt("", readings, valueBudget, out);
  return out;
}

/** part 文件的值（`pack` 与 `write` 共用**同一个构造函数**——两处各拼一份就会出现"量的是 A、
 *  写的是 B"的预算缺口）。 */
function partValue(shards: ReadingsShard[], part = 999, of = 999): ReadingsPart {
  return { part, of, note: PART_NOTE, shards };
}

/** part 文件的**实际字节数**（与 `writeJsonAtomic` 写出的字节逐字节一致：2 空格缩进 + 结尾换行）。 */
function partBytes(shards: ReadingsShard[], part = 999, of = 999): number {
  return Buffer.byteLength(JSON.stringify(partValue(shards, part, of), null, 2) + "\n", "utf8");
}

/** 把一条**单独装就超预算**的切片再切细，并把切出来的坐标抬回原数组/原字符串。
 *  ⛔ 不抬坐标就会出现「切片内第 5 项」被当成「原数组第 5 项」的静默错位。 */
function reshardTighter(s: ReadingsShard, budget: number): ReadingsShard[] {
  const out: ReadingsShard[] = [];
  shardValueAt(s.path, s.value, Math.max(256, Math.floor((budget - 1024) / 4)), out);
  if (s.range === null) return out;
  const base = s.range[0];
  // ⛔ 不本地重写转义体：单一实现在 kernel 叶（`packages/quay/src/kernel/regex-escape.ts`），
  // 本文件经 plugin 侧入口 `./regex-escape.ts` 取同一个函数对象（`kernel-regex-escape.test.mjs` ①/④）。
  const itemIdx = new RegExp(`^${escapeRegExp(s.path)}\\[(\\d+)\\]`);
  return out.map((n) => {
    const next: ReadingsShard = { ...n };
    if (next.kind === "value" && next.range === null) {
      // 再切后整体已放得下 ⇒ 它语义上仍是原切片的那个区间，⛔ 不能变成「完整值」。
      next.kind = Array.isArray(s.value) ? "array" : "string";
      next.range = [s.range![0], s.range![1]];
    } else if (next.range) {
      next.range = [next.range[0] + base, next.range[1] + base];
    }
    if (next.kind !== "value") next.total = s.total;
    // 切片内部下沉产生的 `path[localIdx]` ⇒ 换成原数组的下标。
    next.path = next.path.replace(itemIdx, (_m, idx: string) => `${s.path}[${Number(idx) + base}]`);
    return next;
  });
}

/** 把切片装进 ≤ `budget` 字节的文件。返回每个文件的切片组。
 *  **硬保证**：每个返回的组序列化后 < `budget`（Read 上限的一半）。做法是**实测**每个候选组的
 *  实际字节数（pretty-printed 后量，⛔ 不用 compact 估算——缩进会把估算值撑破），超了就收口；
 *  单条切片自己也超限时再切细重排，直到全部装得下。 */
export function packReadingsParts(shards: ReadingsShard[], budget: number = READINGS_PART_BUDGET_BYTES): ReadingsShard[][] {
  const packOnce = (list: ReadingsShard[]): ReadingsShard[][] => {
    const groups: ReadingsShard[][] = [];
    let cur: ReadingsShard[] = [];
    for (const s of list) {
      cur.push(s);
      if (cur.length > 1 && partBytes(cur) > budget) { cur.pop(); groups.push(cur); cur = [s]; }
    }
    if (cur.length > 0) groups.push(cur);
    return groups;
  };
  let list = shards;
  // 有界收敛：每轮把「单条就超限」的切片再切细；切细只会让切片更短，故必然终止（最多几轮）。
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const groups = packOnce(list);
    const bad = groups.find((g) => g.length === 1 && partBytes(g) > budget);
    if (!bad) return groups;
    const target = bad[0];
    list = list.flatMap((s) => (s === target ? reshardTighter(s, budget) : [s]));
  }
  return packOnce(list);
}

/** 切片在清单里的可读标签：`criteria[0..199]` / `actionRecordFailures.aggregates[0..99]` / `drivers`。 */
function shardLabel(s: ReadingsShard): string {
  return s.range ? `${s.path}[${s.range[0]}..${s.range[1] - 1}]` : s.path;
}

/** 落盘切片载体：整目录重建 + manifest。返回清单（prompt 只从它取文件路径，⛔ 不自己拼文件名）。 */
export function writeReadingsParts(root: string, readings: MetaRoundReadings): ReadingsPartsManifest {
  const dir = path.join(root, META_DRIVER_READINGS_PARTS_REL);
  const groups = packReadingsParts(shardReadings(readings));
  // 上一轮的目录可能切出更多文件：整目录删掉重建，否则残留的 part-NNN 会让按 manifest 读的 probe
  // 读到过期切片（硬规则 3b：读到的必须是本轮读数）。
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const parts = groups.map((group, i) => {
    const file = path.join(dir, `part-${String(i).padStart(3, "0")}.json`);
    const value: ReadingsPart = { part: i + 1, of: groups.length, note: PART_NOTE, shards: group };
    const bytes = Buffer.byteLength(JSON.stringify(value, null, 2) + "\n", "utf8");
    // 硬保证的最后一关：⛔ 绝不写出一个超 Read 上限却被 prompt 点名的文件（那正是本任务要消灭的
    // 形态）。切细后仍超限 ⇒ 抛给调用方，由它走「明说未切片」的诚实路径（硬规则 3b）。
    if (bytes > READINGS_PART_BUDGET_BYTES) throw new Error(`readings part ${i + 1} is ${bytes} B, over the ${READINGS_PART_BUDGET_BYTES} B budget`);
    writeJsonAtomic(file, value);
    return {
      file,
      bytes,
      carries: [...new Set(group.map(shardLabel))],
    };
  });
  const manifest: ReadingsPartsManifest = {
    format: "meta-driver-readings-shards/v1",
    readToolMaxBytes: READ_TOOL_MAX_BYTES,
    partBudgetBytes: READINGS_PART_BUDGET_BYTES,
    totalBytes: Buffer.byteLength(JSON.stringify(readings, null, 2) + "\n", "utf8"),
    partCount: parts.length,
    parts,
    reconstruct: "Read the part file(s) whose \"carries\" lists the path you need, then rebuild that path: kind \"array\" shards place their items starting at \"range[0]\" (concatenation is what you get when the ranges are contiguous — a gap means those items were sharded individually under their own \"path[i]…\" entries), kind \"string\" shards join their substrings in \"range\" order, \"range\": null (kind \"value\") is already the complete value. \"range\" is an item range for arrays and a CHARACTER range for strings. Nested paths use \".\" between object keys and \"[i]\" for an item position.",
  };
  writeJsonAtomic(path.join(root, META_DRIVER_READINGS_MANIFEST_REL), manifest);
  return manifest;
}

/** 组装 probe prompt 的**单一构造点**（复刻 launchArgv 的 AC140 纪律：一次性入口与常驻入口
 *  共用同一个组装函数，⛔ 不各拼一份）。
 *  ⛔ 不把 `JSON.stringify(readings)` 整段内联进 prompt：readings 实测可达 >1MB，作为每轮全新
 *  fresh input 按 1× 计费是纯浪费（gap-meta-driver-probe-readings-inline-over-1mb）。改为落盘 +
 *  prompt 只带**路径**与**稳定摘要**（readingsDigest）。
 *  ⛔ 也⛔ 不点名那个单文件：它实测 753,799 B > Read 的 262,144 B 上限 ⇒ 「按需 Read 那个文件」
 *  在需要数字的轮次必然失败（gap-meta-buildprobeprompt）。prompt 点名的是**切片**：先 manifest
 *  （小），再按需读其中某一片——每一片都 < 预算，合起来仍是完整 readings。
 *  probe 规格已授予 Read 权限；FILE-ONLY 守卫只拦 tracked 文件改动（落盘在 .quay 下、gitignored
 *  ⇒ 不触发违约）。 */
export function buildProbePrompt(
  objective: string,
  readings: MetaRoundReadings,
  opts: { root?: string; readingsPath?: string } = {},
): string {
  const readingsPath = opts.readingsPath ?? (opts.root ? path.join(opts.root, META_DRIVER_READINGS_REL) : null);
  // 切片优先：这是 probe 唯一读得到的形态。落盘失败 ⇒ 退回单文件路径并**明说**它可能超 Read 上限
  // （硬规则 3b：⛔ 不让「没切成」与「切成了」同形，也⛔ 不内联兜底）。
  let manifestPath: string | null = null;
  let partFiles: string[] = [];
  if (opts.root) {
    try {
      const manifest = writeReadingsParts(opts.root, readings);
      manifestPath = path.join(opts.root, META_DRIVER_READINGS_MANIFEST_REL);
      partFiles = manifest.parts.map((p) => p.file);
    } catch {
      manifestPath = null;
      partFiles = [];
    }
  }
  let singleFile: string | null = null;
  if (readingsPath) {
    try {
      writeJsonAtomic(readingsPath, readings);
      singleFile = readingsPath;
    } catch {
      // 吞掉：语义半仍可跑（读不到文件会 not-evaluated），但绝不退化成整段内联。
    }
  }
  const digest = readingsDigest(readings);
  const lines = [
    objective.trim(),
    "",
    "READINGS (mechanically collected this round — arithmetic, not a verdict):",
  ];
  if (manifestPath !== null) {
    lines.push(`readings manifest: ${manifestPath}`);
    lines.push("readings part files (the FULL readings JSON, split so every file stays under the Read tool's 256KB cap — read the manifest first, then only the parts carrying the paths you need):");
    lines.push(...partFiles);
    lines.push(`readings digest: ${digest}`);
    lines.push("The full readings JSON is on disk in the part files listed above; the manifest maps every path to the part that carries it. Read the manifest, then Read the part(s) you need when you need a specific number. The readings remain the ONLY measurements — never replace one with a count you derived yourself.");
  } else if (singleFile !== null) {
    lines.push(`readings file: ${singleFile}`);
    lines.push(`readings digest: ${digest}`);
    lines.push("⚠️ The sharded carriers could NOT be written this round, so the full readings are only in the single file above — it may exceed the Read tool's 256KB cap. If Read refuses it, treat that dimension as unreadable (not-evaluated); ⛔ do NOT fabricate a reading. The readings remain the ONLY measurements.");
  } else {
    lines.push("readings manifest: (not persisted this round)");
    lines.push(`readings digest: ${digest}`);
    lines.push("⚠️ The readings could not be persisted this round: treat every dimension as unreadable (not-evaluated), ⛔ do NOT fabricate a reading.");
  }
  return lines.join("\n");
}

/** 解析语义半的输出。读不懂 ⇒ null（调用侧转 not-evaluated / failed，⛔ 不当空结果放行）。 */
export function parseProbeOutput(stdout: string): {
  divergences: unknown[];
  proposals: Proposal[];
  autoDrive: AutoDriveItem[];
  decisions: DecisionItem[];
  /** probe 对每条 meta 记录的逐条判定（随后由 resolveMetaRecordOpinions 与真实 meta 记录集对齐）。 */
  metaRecordOpinions: MetaRecordOpinionInput[];
} | null {
  const text = String(stdout ?? "").trim();
  if (!text) return null;
  // 容忍 LLM 在 JSON 前后带少量散文：取第一个 { 到最后一个 }。
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(text.slice(s, e + 1)); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  const proposals: Proposal[] = Array.isArray(o.proposals)
    ? (o.proposals as unknown[]).flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const p = raw as Record<string, unknown>;
        const need = ["goal", "title", "criterion", "expect", "origin"] as const;
        if (need.some((k) => typeof p[k] !== "string" || String(p[k]).trim() === "")) return [];
        // `supersedes` 是**可选**字段：LLM 不给它时返回的对象里【不出现这个键】——⛔ 不写成
        // `supersedes: undefined`，那会让对象多出一个键、破坏「缺省路径与改动前逐字一致」。
        // 给了但纯净（空白）也不认：空白不是 id，⛔ 不把它凑成一条「看起来合格」的声明（硬规则 3b）。
        const supersedes = typeof p.supersedes === "string" ? p.supersedes.trim() : "";
        return [{
          goal: String(p.goal).trim(), title: String(p.title).trim(), criterion: String(p.criterion).trim(),
          expect: String(p.expect).trim(), origin: String(p.origin).trim(),
          ...(supersedes !== "" ? { supersedes } : {}),
        }];
      })
    : [];
  const autoDrive: AutoDriveItem[] = Array.isArray(o.autoDrive)
    ? (o.autoDrive as unknown[]).flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const a = raw as Record<string, unknown>;
        const need = ["title", "problem", "evidenceKey", "mechanismKeyword", "criterion", "expect", "touches"] as const;
        if (need.some((k) => typeof a[k] !== "string" || String(a[k]).trim() === "")) return [];
        return [{
          title: String(a.title).trim(), problem: String(a.problem).trim(),
          evidenceKey: String(a.evidenceKey).trim(), mechanismKeyword: String(a.mechanismKeyword).trim(),
          criterion: String(a.criterion).trim(), expect: String(a.expect).trim(),
          touches: String(a.touches).trim(),
        }];
      })
    : [];
  const decisions: DecisionItem[] = Array.isArray(o.decisions)
    ? (o.decisions as unknown[]).flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const d = raw as Record<string, unknown>;
        const need = ["title", "question", "options", "evidenceKey", "origin"] as const;
        if (need.some((k) => typeof d[k] !== "string" || String(d[k]).trim() === "")) return [];
        // carrier 只认两个字面量；⛔ 无法识别的取值不静默当成 goal，而是原样带下去让 carrierGate
        // 走 goal 分支的颗粒度闸——不认识的输入不得与合格输入同形（硬规则 3b）。
        const carrier = d.carrier === "needs-human-task" ? "needs-human-task" as const
          : d.carrier === "goal" ? "goal" as const : undefined;
        return [{
          title: String(d.title).trim(), question: String(d.question).trim(),
          options: String(d.options).trim(), evidenceKey: String(d.evidenceKey).trim(),
          origin: String(d.origin).trim(),
          ...(carrier ? { carrier } : {}),
          ...(typeof d.scope === "string" ? { scope: d.scope.trim() } : {}),
          ...(typeof d.irreversible === "string" ? { irreversible: d.irreversible.trim() } : {}),
          ...(typeof d.touches === "string" ? { touches: d.touches.trim() } : {}),
          // subjectGoal：**只收 GOAL-id 字面形状**。散文/空白不是「被裁的 goal」，⛔ 不补默认值、
          // 不把它凑成一条看起来合格的回链（硬规则 3b）——判重面据此匹配，读不懂即不参与。
          ...(typeof d.subjectGoal === "string" && /^GOAL-[0-9]+$/.test(d.subjectGoal.trim())
            ? { subjectGoal: d.subjectGoal.trim() }
            : {}),
          // conflict：只收 {source,quote} 两个字段都是非空字符串的条目。形状不对的条目直接丢弃，
          // ⛔ 不补默认值——一个形状不对的引用不得被凑成"看起来合格"（硬规则 3b）。
          ...(Array.isArray(d.conflict)
            ? {
                conflict: (d.conflict as unknown[]).flatMap((c) => {
                  if (!c || typeof c !== "object") return [];
                  const e = c as Record<string, unknown>;
                  if (typeof e.source !== "string" || typeof e.quote !== "string") return [];
                  const source = e.source.trim(); const quote = e.quote.trim();
                  return source && quote ? [{ source, quote }] : [];
                }),
              }
            : {}),
        }];
      })
    : [];
  // 逐条三态判定（measurement 通道——答复写回由调用侧 writeMetaReplies 落地，⛔ 本函数只解析）。
  // 形状闸：metaId 非空字符串 + hasOpinion 布尔，缺一即丢 ⇒ 落到「未评估」（⛔ 不补默认值、
  // 不凑成「看起来合格」，硬规则 3b）。
  const metaRecordOpinions: MetaRecordOpinionInput[] = Array.isArray(o.metaRecordOpinions)
    ? (o.metaRecordOpinions as unknown[]).flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const a = raw as Record<string, unknown>;
        if (typeof a.metaId !== "string" || String(a.metaId).trim() === "") return [];
        if (typeof a.hasOpinion !== "boolean") return [];
        return [{
          metaId: String(a.metaId).trim(),
          hasOpinion: a.hasOpinion,
          note: typeof a.note === "string" ? a.note : null,
        }];
      })
    : [];
  return {
    divergences: Array.isArray(o.divergences) ? (o.divergences as unknown[]) : [],
    proposals,
    autoDrive,
    decisions,
    metaRecordOpinions,
  };
}

// ── 一轮 ──────────────────────────────────────────────────────────────────────────────────────────

export interface MetaRoundOptions {
  root: string;
  focus: string | null;
  noLlm: boolean;
  k: number;
  dryRun: boolean;
  /** 语义半的定时器地板（缺省 JUDGE_FLOOR_MS_DEFAULT）——安全网，非调优阈值。 */
  judgeFloorMs?: number;
  /** 测试缝：注入语义半的 argv（缺省经 launchArgv 派 claude -p）。 */
  probeArgv?: (prompt: string) => string[];
  /** 测试缝：probe 规格目录（缺省 <root>/plugin）。 */
  pluginRoot?: string;
  /** 增量 finding 扫描（gap-meta-incremental-finding-fingerprint）。
   *  **缺省 false**：本任务的 AC5 要求「启用时 tasks/h 与四 guardrail 全部通过」，那需要一个生产窗口；
   *  在窗口读数到手之前切换生产默认就是跳过自己的判据 ⇒ 机制先落地、由该旗标显式打开。 */
  incrementalFindings?: boolean;
  /** 常驻循环的**协作式取消信号**（`RoutineRunContext.signal`，契约见 `driver-runtime.ts`）。
   *
   *  WHY（gap-meta-metaroundoptions）：本函数此前**从不接收**它——`metaDriverRoutines` 的 `run`
   *  声明为无参，于是 `runResidentQualityGateLoop` 传进来的 `signal` 根本到不了这一轮。停机只能由
   *  调用方在 `stopGraceMs`（缺省 5s）之后**放弃整轮**，写一条 `{stopped_mid_round:true, observed:false}`
   *  的存根；而本轮的语义半实测 134–175s、最长 >900s ⇒ 落在语义半的停机**必然**丢整轮
   *  （生产读数 `drivers.meta.lastRoundOutcome="stopped-mid-round"`，2026-12-23T21:24:42Z）。
   *
   *  接上之后：一旦观测到停机，本轮在**下一个可中断边界**早退（⛔ 不发起新工作，在飞的探针被
   *  `runAsync` 的取消支立刻 SIGKILL），并交出一条**自己的** `not-evaluated` fact（reason 含共享取词
   *  `STOPPED_MID_ROUND`，`value.stop` 点名截断面与被推迟的阶段）。⇒ 调用方**没有**放弃这一轮，
   *  轮记录因此是**完成的**一条（`stopped_mid_round:false`），机械半已付出的读数不丢。
   *
   *  ⚠️ `gap-meta-stoppedmetafact`：上面这条早退此前**只在相位边界**成立——criteria 相位（~80 条 AC
   *  串行，机械半里最长的一段）内部的 criterion 子进程够不到 `signal` ⇒ 停机落在其中时整轮仍被放弃。
   *  现在 `signal` 经 `collectReadings` 穿透到每条 `gateCriterion`（在飞子进程 SIGKILL、已付读数随
   *  `during-criteria` 截断面带回）。
   *
   *  ⛔ 缺省 `undefined` ⇒ 行为与从前逐字相同（手动单发 / `--once` / 非循环调用方都不传它）。 */
  signal?: AbortSignal;
}

/** 一轮的结果 = **一条 Fact**。⛔ 不再另出一个 record 形状：一次性路径与常驻循环若各写各的
 *  形状到同一个载体，读者就要在一个文件里分辨两套 schema（本仓库已在 verification-round 上
 *  付过这个代价）。统一信封 = computeRoundRecord({facts:[fact]})，明细全在 fact.value 里。 */
export interface MetaRoundResult {
  fact: Fact<Record<string, unknown>>;
}

/** 本轮被停机信号截断时的**结构段**（`fact.value.stop`）：点名停在哪、哪些阶段没跑。
 *  ⛔ 不是「半轮读数」的另一种说法——它是一个**完成的**轮里的一段（见 `stoppedMetaFact`）。 */
export interface MetaRoundStop {
  at: string;
  /** 观测到停机的**第一个**可中断边界（`before-readings` / `during-criteria` / `before-probe` /
   *  `during-probe` / `before-filing`）。 */
  phase: string;
  /** 因此**没有发起**的后续阶段（枚举取值，不是散文）。 */
  deferred: string[];
  /** 停机时是否有语义探针在飞（`true` ⇒ 它被取消支 SIGKILL，其输出与 FILE-ONLY 守卫都未取得读数）。 */
  probeAborted: boolean;
  /** 只在 `phase:"during-criteria"` 出现：停机时在飞的那条 criterion 子进程是否真的被取消支 SIGKILL。
   *  ⛔ `false` ≠ 「没有停机」——它表示停机先到、那条 criterion **根本没发起**（硬规则 3b）。 */
  criterionAborted?: boolean;
  /** 与 `criterionAborted` 成对出现：在飞 / 被跳过的那条 AC id。 */
  criterion?: string;
  /** **谁**请求的停机（`AbortSignal.reason` 里点名的那个来源，逐字；见 `stopReasonBy`）。
   *
   *  WHY 要有它：这一位缺席时，「anchor 经 `quay driver stop` 停的」「进程信号停的」「看门狗超时
   *  停的」在本轮的记录上**逐字同形**——只能读成「被停了」。连续几次推迟因此不可归因（硬规则 3b：
   *  一个词表里没有「谁要求的」这一态的判定，就只能把四种成因折成一种）。
   *
   *  ⛔ **键缺席 = 这次停机没有点名任何来源**，不是「来源未知所以填个 unknown」：匿名 `abort()`
   *  在 Node 里会合成一条 `DOMException{name:"AbortError"}`，把它写成 `by` 等于**发明**一个来源
   *  （`AbortError` 的语义恰恰是「调用方没给理由」）。⛔ 也不要把它读成「没人请求停机」——那由
   *  本段**是否存在**表达。 */
  by?: string;
}

// `stopReasonBy` 已迁到 `driver-shared.ts`（gap-meta-stopreading）：goal-driver 的 `value.stop.by`
// 要的是**同一份**取值规则——两处各写一份，下一步就会有一边的词表先漂（硬规则 5b）。本文件只 import。

/** 停机截断时交给常驻循环的那条 **`meta-driver` fact**。
 *
 *  ⛔ 它是 `not-evaluated`（硬规则 3b：半轮 ⛔ 不得记成 `verified`），并且 reason **含**共享取词
 *  `STOPPED_MID_ROUND`（`stopped-mid-round: …`，契约要求消费方按该串识别「被停机截断」）。
 *
 *  ⚠️ WHY reason **不以**该取词**开头**（这一条极易被「顺手规整」改坏）：轮循环的判据
 *  ②（`quality-gate-driver.ts` 的 `runRoutineWithWatchdog` 消费点）以 `reason.startsWith(STOPPED_MID_ROUND)`
 *  认定「例程自己交出的半轮读数」⇒ 置**记录级** `stopped_mid_round:true`。而记录级那一位的语义是
 *  「这一轮**没跑完**（读数丢失）」。本轮不是那种情形：它**自己收尾**并交出了已完成阶段的全部读数
 *  ⇒ 记录必须读作**完成的**轮（`stopped_mid_round:false`），截断面由 `value.stop` 逐项点名（与
 *  goal-driver 的 `value.stop` 同一口径）。取词放在句中：两个消费者各按自己的谓词都判得对。
 *  ⛔ 不要把这里的措辞当成风格问题去「修」；改动两边任何一个谓词都要同时改这里。 */
function stoppedMetaFact(args: {
  phase: string;
  deferred: string[];
  probeAborted: boolean;
  at: string;
  /** 截断前**已经**付过成本的读数（机械半的 base + digest，或 criteria 相位已跑完的那几条）；⛔ 停机
   *  不抹掉已花掉的读数。 */
  value?: Record<string, unknown>;
  /** 仅 `phase:"during-criteria"`：见 `MetaRoundStop.criterionAborted` / `.criterion`。 */
  criterionAborted?: boolean;
  criterion?: string;
  /** 停机请求者；`undefined` ⇒ `MetaRoundStop.by` 这个键**不出现**（⛔ 不写 null，⛔ 不写 unknown）。 */
  by?: string;
}): Fact<Record<string, unknown>> {
  const deferred = args.deferred.length > 0 ? `; deferred: ${args.deferred.join(", ")}` : "";
  const criteriaStop = args.criterion === undefined
    ? {}
    : { criterion: args.criterion, criterionAborted: args.criterionAborted === true };
  // 键的**存在性**承载「这次停机有没有点名来源」——⛔ 不写成 `by: undefined`（JSON 里它会消失，
  // 但在内存读数里它又是一个存在的键；两种载体不该对同一件事给出两种形状）。
  const byWho = args.by === undefined ? {} : { by: args.by };
  return {
    name: "meta-driver",
    value: {
      ...(args.value ?? {}),
      semantic: "stopped",
      stop: {
        at: args.at, phase: args.phase, deferred: args.deferred, probeAborted: args.probeAborted,
        ...criteriaStop,
        ...byWho,
      } satisfies MetaRoundStop,
    },
    state: "not-evaluated",
    reason: `round completed with phases deferred — ${STOPPED_MID_ROUND}: ${args.phase}${deferred}`,
  };
}

/** 跑一轮：读数（机械，总是跑）→ 语义判读（可关）→ 提案过闸落地 → 出 Fact + 载体记录。 */
/** 跑一轮，并把【本轮耗时】盖进 fact.value。
 *  ⛔ 语义半没有有限超时（沿用 quality-gate-driver 的裁定——一个拍脑袋的 180s 曾造成真实缺陷
 *  gap-quality-gate-driver-pool-judge-spawn-timeout）。既然不设阈值，就必须让代价【可观测】，
 *  否则「这一轮跑了多久」永远无从谈起。实测已见 134s / 175s / >900s（第三次被外部 timeout 900
 *  杀掉）⇒ 分布重尾；常驻化前先靠这组读数说话，⛔ 不凭空定超时。 */
export async function runMetaRound(opts: MetaRoundOptions): Promise<MetaRoundResult> {
  const startedMs = Date.now();
  const r = await runMetaRoundInner(opts);
  const value = (r.fact.value ?? {}) as Record<string, unknown>;
  return { fact: { ...r.fact, value: { ...value, durationMs: Date.now() - startedMs } } };
}

async function runMetaRoundInner(opts: MetaRoundOptions): Promise<MetaRoundResult> {
  const { root, focus, noLlm, k, dryRun } = opts;
  const at = ts();
  // ── 轮内协作式停机（gap-meta-metaroundoptions / gap-meta-stoppedmetafact）─────────────────────
  // `signal` 只在**常驻循环**调用本函数时才有值（`metaDriverRoutines` 转交 `RoutineRunContext.signal`）。
  // 语义与 `driver-runtime.ts` 的 `RoutineRunContext.signal` 契约同一份口径：在**可中断边界**
  // （轮开头 / criteria 相位内每条 criterion 之间及其在飞子进程 / 机械半之后 / 语义探针的取消 /
  // 落盘之前）观察它；观测到就 ⛔ 不再发起新工作，本轮**照常交出一条自己的 fact**
  // （`not-evaluated` + `STOPPED_MID_ROUND` + `value.stop`），⛔ 不是被调用方放弃的存根。
  const signal = opts.signal;
  const stopRequested = (): boolean => signal?.aborted === true;
  /** 边界①：轮一开始就已知停机 ⇒ 机械半也不发起（它是 24 条 criterion 子进程，⛔ 不值得为一条
   *  已经没人要的轮付这笔成本）。 */
  if (stopRequested()) {
    return { fact: stoppedMetaFact({ at, phase: "before-readings", deferred: ["readings", "semantic", "filing"], probeAborted: false, by: stopReasonBy(signal) }) };
  }
  let readings: MetaRoundReadings;
  try {
    // criteria 相位是本轮最长的机械段（~80 条 AC 串行）⇒ `signal` **必须**进去：它是在飞那条
    // criterion 子进程的唯一取消通道（`gateCriterion` → `runAsync(signal)` 的取消支 SIGKILL）。
    // ⛔ 不传的形态下，停机落在这一段只能等它跑完，调用方 5s 宽限必然先到期 ⇒ 整轮 abandoned。
    readings = await collectReadings(root, focus, { signal });
  } catch (e) {
    if (isReadingsStopped(e)) {
      // 采读数途中**观测到停机**（不是失败）：交出本轮自己的 not-evaluated fact，带上已付成本的读数。
      try { settleEvidenceWrites(root); } catch { /* 结算失败不致命 */ }
      return {
        fact: stoppedMetaFact({
          at, phase: e.phase, deferred: e.deferred, probeAborted: false,
          criterion: e.criterion, criterionAborted: e.criterionAborted,
          value: e.paid, by: stopReasonBy(signal),
        }),
      };
    }
    const reason = `readings failed: ${(e as Error).message}`;
    // 采读数途中失败也要结算——⛔ 不能因为异常路径就把共享检出留在脏状态。
    try { settleEvidenceWrites(root); } catch { /* 结算失败不致命 */ }
    return {
      fact: { name: "meta-driver", value: { phase: "readings" }, state: "failed", reason },
    };
  }

  // 读数已采完（criterion 全跑过），立刻结算 evidence 写入：只有时间戳变的还原，真变的保留。
  // ⛔ 放在这里而不是函数末尾：语义半可能很慢（实测 134–175s），那段时间不该让共享检出脏着。
  const settlement = settleEvidenceWrites(root);

  const base = {
    goalCount: readings.goals.length,
    criterionCount: readings.criteria.length,
    divergenceCount: readings.divergences.length,
    divergences: readings.divergences,
    // 裁定等待读数也进轮记录（gap-meta-collectreadings）：⛔ 只在 collectReadings 里返回而不落记录，
    // 「这个入口有没有被消费」在生产载体上就不可见（同 metaRecords / parking 那条实测教训）。
    // ageDays 进记录、⛔ 不进 digest（digest 只取 id 集，见 readingsDigestPartsForDraftGoals）——
    // 于是「等了多久」可读，但不会成为每轮唤醒语义半的噪声。
    draftGoals: readings.draftGoals,
    // 生态读数进 fact.value：--no-llm 是零成本观测路径，它必须能看见这些
    // （否则"driver 停摆/同步在失败"只能靠烧 LLM 才看得到）。
    drivers: readings.drivers,
    syncHealth: readings.syncHealth,
    // 寄给它的消息也必须进记录：否则「这个入口有没有被消费」在生产载体上不可见。
    // （实测 2026-09-06：加了 addressedTasks 读数却漏了记录处，把「字段缺失」误读成「命中 0 条」。）
    metaRecords: readings.metaRecords,
    // 时序派生信号也进记录（DoD1：生产载体上可见——⛔ 不以单测绿充当完成）。count 进记录但⛔ 不进
    // digest（digest 只取 crossed 位），故「count 递增、未越阈」的轮摘要不变、不烧 LLM。
    timeSeries: readings.timeSeries,
    // 第七类读数也进记录：⛔ 只写**摘要投影**，不再逐轮内嵌整份 aggregates
    // （gap-meta-actionrecordfailures-aggregates-embedded-every-round：生产实测 1,258,751 B/轮、
    // 占轮载体 99.7% 的字节，而 digest 只取越阈签名、切片另有 paths ⇒ 没有任何消费者需要它逐轮重写）。
    // 全量清单的单一真源是 `.quay/action-record-scan.json`，经 `readActionFailureAggregates()` 取回。
    actionRecordFailures: projectActionFailureReading(readings.actionRecordFailures),
    // 停放读数也进轮记录（gap-meta-scanparkingboard）：⛔ 只在 collectReadings 里返回而不落记录，
    // 「这个入口有没有被消费」在生产载体上就不可见（同 metaRecords 那条实测教训）。计数进记录、
    // ⛔ 不进 digest（digest 只取点名清单与未评估位，见 readingsDigestPartsForParking）。
    parking: readings.parking,
    // 目标级处置也进轮记录（gap-meta-readgoaloutcomedisposition）：⛔ 只在 collectReadings 里返回而不
    // 落记录，「本层到底有没有读到那条升级」在生产载体上就不可见（同 metaRecords / parking 的教训）。
    // 全字段进记录（它很小），digest 只取动作与 goal id（见 readingsDigestPartsForGoalOutcomeDisposition）。
    goalOutcomeDisposition: readings.goalOutcomeDisposition,
    // 失败 run 的修复交接也进轮记录（gap-report-failed-run-obligation-repair-handoff）：⛔ 只在
    // collectReadings 里返回而不落记录，「这个读数到底有没有被消费」在生产载体上就不可见（同
    // metaRecords / parking / goalOutcomeDisposition 那三条实测教训）。全字段进记录（它很小），
    // digest 只取四项结论面（见 readingsDigestPartsForReportRepair）。
    reportRepair: readings.reportRepair,
    // 结算处置进读数：evidenceKept 非空 = 本轮真有 verdict 变化（有信息，待提交）；
    // 全 restored = 本轮只是刷新了时间戳（无信息）。这让「观测的副作用」自身可观测。
    evidenceRestored: settlement.restored.length,
    evidenceKept: settlement.kept,
    evidenceSkipped: settlement.skipped,
    // 记录里写【本轮实际生效的】focus（文件覆盖段，或 CLI --focus 覆盖它时是 CLI 值），
    // ⛔ 不是 destructured 的 CLI focus（常驻场景恒 null，会让「人编辑了覆盖段」在载体上不可见）。
    focus: readings.focus,
  };

  // 摘要在机械半就算出来并输出：它是触发闸的输入，必须能被【不花 LLM 的一次调用】观测到
  // （否则"摘要在真实数据上是否稳定"这个最容易坏的性质只能靠烧 LLM 来验）。
  const digest = readingsDigest(readings);

  // 边界②：机械半已跑完、语义半还没发起 ⇒ 这是**最值钱**的那个边界。停机时语义半（唯一会 spawn
  // LLM、且实测 134–900s 的那一段）⛔ 不发起，但机械半的读数照进这条 fact（已付的成本不丢）。
  if (stopRequested()) {
    return {
      fact: stoppedMetaFact({
        at, phase: "before-probe", probeAborted: false,
        deferred: ["semantic-probe", "filing", "decisions"],
        value: { ...base, digest }, by: stopReasonBy(signal),
      }),
    };
  }

  if (noLlm) {
    return {
      fact: { name: "meta-driver", value: { ...base, semantic: "mechanical-only", digest, readings: readings.criteria }, state: "verified", reason: `mechanical-only (${readings.divergences.length} divergences, digest ${digest})` },
    };
  }

  // 事件触发闸：读数没变且没到地板 ⇒ 不派语义半（同一输入重复派 LLM 是纯烧钱；实测两轮
  // 生产读数完全相同）。⛔ 「跳过」有独立取值，不与「判读过」同形（硬规则 3b）。
  const state = readState(root);
  const gate = shouldJudge({ digest, state, focus, now: Date.now(), floorMs: opts.judgeFloorMs ?? JUDGE_FLOOR_MS_DEFAULT });
  if (!gate.judge) {
    return {
      fact: { name: "meta-driver", value: { ...base, semantic: "skipped-unchanged", digest, skipReason: gate.reason }, state: "verified", reason: `semantic half skipped: ${gate.reason}` },
    };
  }

  let objective: string;
  try {
    objective = readProbeSpec("meta-driver", opts.pluginRoot ?? path.join(root, "plugin")).objective;
  } catch (e) {
    const reason = `probe spec unavailable: ${(e as Error).message}`;
    return {
      fact: { name: "meta-driver", value: { ...base, digest }, state: "not-evaluated", reason },
    };
  }

  const prompt = buildProbePrompt(objective, readings, { root });
  // ⛔ prompt 走 **stdin** 而不是 argv：本轮的 readings JSON 实测可达 >1 MB，作为单个 argv 元素
  //    必然撞 Linux `MAX_ARG_STRLEN`（128 KiB）⇒ `spawn E2BIG`，语义半每轮必死
  //    （gap-launchargv-prompt-in-argv-exceeds-max-arg-strlen）。promptViaStdin 只影响本条路径，
  //    其它调用点的 argv 逐字不变。probeArgv 测试缝存在时不改（它自带完整 argv 语义）。
  const argv = opts.probeArgv ? opts.probeArgv(prompt) : launchArgv("meta-driver", prompt, root, { promptViaStdin: true });
  const promptViaStdin = !opts.probeArgv;
  // FILE-ONLY 守卫的前照：spawn 期间 tracked 文件不得被改动（见 probeWriteViolations 上方说明）。
  const beforeChanges = snapshotTrackedChanges(root);
  // ⛔ 语义半不设有限超时：成本结构未实测前不设阈值（硬规则 4 推论一）。v0 是手工触发，
  //    外部 ctrl-c 是兜底；固化成常驻例程前必须先拿到实测耗时再定这个数。
  //
  // 边界③（gap-meta-metaroundoptions）：探针**在飞**时停机 ⇒ `runAsync` 的取消支立刻 SIGKILL 并
  //  settle 一个 `RUN_ASYNC_ABORT_ERROR_NAME` 错误。这是本任务的核心一段：不接这一条，停机就只能
  //  等这段（实测 134–900s）自己跑完，调用方的 5s 宽限必然先到期 ⇒ 整轮被放弃。
  const r = await runAsync(argv, {
    timeoutMs: Infinity, collectStderr: true, stdinData: promptViaStdin ? prompt : undefined, signal,
  });
  if (isRunAsyncAborted(r.error)) {
    // ⛔ 探针输出**不存在**、FILE-ONLY 守卫的"后照"也**没取** ⇒ 这条 fact 对两者都不下任何判断
    // （硬规则 3b：没查 ≠ 合格；`probeAborted:true` 就是那个独立取值）。
    return {
      fact: stoppedMetaFact({
        at, phase: "during-probe", probeAborted: true,
        deferred: ["probe-output", "probe-write-guard", "filing", "decisions"],
        value: { ...base, digest }, by: stopReasonBy(signal),
      }),
    };
  }
  if (r.error) {
    const reason = `probe spawn error: ${r.error.message}`;
    return { fact: { name: "meta-driver", value: { ...base, digest }, state: "not-evaluated", reason } };
  }
  // FILE-ONLY 守卫的后照 + 归因（gap-meta-probe-write-guard）：只有**未被其它写面解释**的新增改动
  // 才归咎于探针；落在 ABI/.quay 载体里的并发写入（常驻 driver 翻状态、routine 落 findings）留痕、
  // ⛔ 不再 void 整轮（实测 5 次误杀，最常见的违约"文件"就是别的机制刚写的任务）。
  const attribution = attributeProbeWriteViolations(beforeChanges, snapshotTrackedChanges(root));
  if (attribution === null) {
    // 硬规则 3b：读不出 ≠ 没违约。旧写法在这里继续解析探针输出，等于把「无法评估」当成「合格」。
    const reason = "probe write guard could not read the tree (git unavailable) — probe output NOT trusted, nothing recorded";
    return { fact: { name: "meta-driver", value: { ...base, digest }, state: "not-evaluated", reason } };
  }
  if (attribution.violations.length > 0) {
    const reason = `probe 违约：spawn 期间改动了 ${attribution.violations.length} 个 tracked 文件（${attribution.violations.slice(0, 5).join(", ")}）⇒ 本轮不落任何提案/决策/任务`;
    return { fact: { name: "meta-driver", value: { ...base, digest, probeWroteFiles: attribution.violations }, state: "failed", reason } };
  }

  const parsed = parseProbeOutput(r.stdout);
  if (!parsed) {
    const reason = `unparseable probe output (exit ${r.status})`;
    return { fact: { name: "meta-driver", value: { ...base, digest }, state: "failed", reason } };
  }

  // 边界④：探针已返回、**还没落任何盘** ⇒ 停机时 ⛔ 不开始立案/决策/答复写回（那三类都是写面）。
  // 已到手的读数（机械半 + 探针已解析的输出）照报，只是本轮不让它们产生副作用。
  if (stopRequested()) {
    return {
      fact: stoppedMetaFact({
        at, phase: "before-filing", probeAborted: false,
        deferred: ["filing", "decisions", "meta-replies"],
        value: { ...base, digest, probe: "parsed" }, by: stopReasonBy(signal),
      }),
    };
  }

  // ── 增量 finding 扫描（gap-meta-incremental-finding-fingerprint）──────────────────────────────
  // 只对**同 fingerprint + 同 revision** 的重复项少执行一次；`evidence-change` / `reopen` /
  // `collision` / `rule-version-rebase` 一律照常走完整的立案链（⛔ 不因「主体见过」吞新事实）。
  // 缺省关闭（见 MetaRoundOptions.incrementalFindings 的理由）；关闭时读数里仍落 `enabled:false` 的独立
  // 取值，⛔ 不与「扫过、零重复」同形（硬规则 3b）。
  const incrementalFindings = opts.incrementalFindings === true;
  const findings = incrementalFindings ? findingsFromProbeOutput(parsed, readings) : [];
  const scan = incrementalFindings
    ? scanFindingsIncremental(findings, readFindingWatermark(root), { root, round: null })
    : null;
  const filtered = scan ? filterByFindingScan(parsed, scan) : null;
  const effective = filtered ? filtered.parsed : parsed;
  const incrementalReading = scan
    ? incrementalFindingReading(scan, true)
    : { ...incrementalFindingReading({ fpVersion: FINDING_FP_VERSION, watermark: "missing", rebase: null, entries: [], counts: { new: 0, duplicate: 0, "evidence-change": 0, "rule-version-rebase": 0, collision: 0, reopen: 0 }, collisions: [], nextEntries: {} }, false), disabledReason: "flag off: production default stays off until AC5's tasks/h window passes" };

  // 逐条三态判定：probe 的 metaRecordOpinions 与真实 meta 记录对齐（⛔ 只有语义半真跑了才有）。
  const metaRecordOpinions = resolveMetaRecordOpinions(readings.metaRecords, parsed.metaRecordOpinions);
  // 答复写回：内嵌在同一条 meta 记录上（问与答同一对象）、翻 answered。⛔ 只在非 dry-run 写
  // （dry-run 不许落盘——与提案/决策/autoDrive 的 dry-run 语义一致）。
  const metaReplies = dryRun ? [] : writeMetaReplies(root, metaRecordOpinions);

  const records = await listGoalRecords(root);
  const activeGoalIds = new Set(readings.goals.map((g) => g.id));
  const filed = await fileProposals(root, effective.proposals, records, { k, activeGoalIds, dryRun });
  const acceptedIds = filed.filter((f) => f.accepted).map((f) => f.id);
  // 自动驱动：每轮至多 1 条（⛔ 比提案更严——立案会被自动晋升并派发）。
  // concurrency-default-fallback: 每轮 auto-drive 至多 1 条是语义上限（轮内立案密度控制），非机器规格依赖。
  const driven = await driveItems(root, effective.autoDrive, readings, { cap: 1, dryRun, at });
  const drivenIds = driven.filter((d) => d.accepted).map((d) => d.id);
  // 决策也必须被【路由】到 draft GOAL（⛔ 不许停在一个只打印的字段里）。
  // concurrency-default-fallback: 每轮 decisions 至多 2 条是语义上限（轮内决策密度控制），非机器规格依赖。
  const decided = await fileDecisions(root, effective.decisions, readings, records, { cap: 2, dryRun, at });
  const decidedIds = decided.filter((d) => d.accepted).map((d) => d.id);
  // 增量 watermark 的推进：**在立案之后**按真实结局写回（filed 记 id、refused 记类别）。
  // ⛔ dry-run 不写（不推进变化检测状态，与 state 的 dry-run 语义一致）。
  if (scan && filtered && !dryRun) {
    const dispositionByKey = new Map<string, FindingRecordedOutcome>();
    const put = (kind: MetaFindingKind, indices: number[], results: Array<{ accepted: boolean; id: string | null; reason: string }>, carrier: "task" | "goal") => {
      filtered.kept[kind].forEach((originalIndex, j) => {
        const res = results[j];
        if (!res) return;
        dispositionByKey.set(`${kind}#${originalIndex}`, res.accepted
          ? { status: "filed", id: res.id, carrier, reasonClass: null }
          : { status: "refused", id: null, carrier: null, reasonClass: classifyFindingRefusal(res.reason) });
      });
    };
    put("proposal", filtered.kept.proposal, filed, "goal");
    put("auto-drive", filtered.kept["auto-drive"], driven, "task");
    put("decision", filtered.kept.decision, decided, "goal");
    const nextState = finalizeFindingWatermark(scan, (e) =>
      dispositionByKey.get(`${e.finding.kind}#${e.finding.index}`)
      ?? { status: "recorded", id: null, carrier: null, reasonClass: null },
    { round: null, at });
    const wrote = writeFindingWatermark(root, nextState);
    incrementalReading.watermarkWrite = wrote;
  }
  // 判读成功才推进状态：失败/解析不了的轮不写 state ⇒ 下一轮仍判为「该判读」，⛔ 不会因
  // 一次失败就把这批读数当成"已判过"而永久跳过。
  if (!dryRun) writeState(root, { digest, lastJudgedAt: new Date().toISOString() });

  const value = {
    ...base,
    // 逐条三态判定：对每一条 meta 记录落 metaId + 三态。⛔ 不进 base——它由 probe 输出派生，
    // 只有语义半真跑了才有（进 base 会让 no-llm/skipped 路径也带一个恒空字段，与「未评估」混同）；
    // ⛔ 不进 readingsDigest——判定每轮可变，进摘要会让变化检测闸恒为真（AC 判据）。
    metaRecordOpinions,
    // probe 原始产出条数（对齐前的裸计数）——「入口有没有被消费」在载体上可观测，⛔ 不是对齐后的条数。
    metaRecordOpinionsOffered: parsed.metaRecordOpinions.length,
    // 答复写回的结果（逐条留痕，⛔ 不只报总数）：哪些消息被答复、答复文本、写回是否成功。
    metaReplies,
    // ⚠️ 此前这里只写【条数】，20 条解读本身全部丢弃。实测 2026-09-06：5 个判决轮共产出
    // 100 条解读，无一落痕——它们烧了 LLM 时间却不留任何痕迹，比"只被打印"更彻底
    // （probe 规格自己写着：只被打印的观察与从未做过的观察不可区分；只留计数连打印都没有）。
    // 后果具体可见：7 条 pass-but-unflipped（AC-170..176，判据实跑 pass 而记录未翻 achieved）
    // 被连续报了 26 轮无人处理——因为"该翻哪一条、为什么"这句话每轮都被扔掉了。
    // ⊢ 同一形状在本文件出现过第二次（evidenceRestored 只留数字而 kept/skipped 留清单）：
    //   占主导的那一桶反而不可枚举。硬规则 3「枚举，不布尔」的计数版变体。
    interpretations: effective.divergences,
    interpretationCount: effective.divergences.length,
    proposalsOffered: effective.proposals.length,
    proposalsAccepted: acceptedIds.length,
    acceptedIds,
    autoDriveOffered: effective.autoDrive.length,
    autoDriveFiled: drivenIds,
    autoDrive: driven,
    decisionsOffered: effective.decisions.length,
    decisionsRouted: decidedIds,
    decisions: decided,
    // 增量 finding 扫描读数（gap-meta-incremental-finding-fingerprint）：关闭时也落一条
    // `enabled:false`（⛔ 不与「扫过、零重复」同形），启用时逐条枚举被跳过的重复项。
    incrementalFindings: incrementalReading,
    // 归因留痕：spawn 期间被其它写面（ABI/常驻 driver/routine）写过的 tracked 载体。空数组 =
    // 查过且没有；字段缺席 = 守卫没跑到（no-llm/skip 路径）。⛔ 不静默吞掉，否则「本轮有别的
    // 机制在写任务」在载体上就不可见（硬规则 3b）。
    probeWritesAttributedToOtherMechanisms: attribution.externallyWritten,
  };
  return {
    fact: { name: "meta-driver", value, state: "verified", reason: `${readings.divergences.length} divergences, ${acceptedIds.length}/${effective.proposals.length} proposals, ${drivenIds.length}/${effective.autoDrive.length} auto-driven, ${decidedIds.length}/${effective.decisions.length} decisions routed${scan ? `, incremental ${incrementalReading.processed}/${incrementalReading.total} processed` : ""}` },
  };
}

/** 追加一条轮记录（载体写失败不致命——⛔ 不因日志炸轮）。 */
export function appendRoundSafe(root: string, record: Record<string, unknown>): void {
  try {
    const file = path.join(root, ROUND_CARRIER_REL);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
  } catch { /* 载体写失败不致命 */ }
}

// ── 常驻形态（例程） ──────────────────────────────────────────────────────────────────────────────

/** 控制态文件（与 quality 分开——⛔ 共用会让一个 kind 的 halt 误停另一个）。 */
export const META_CONTROL_STATE_REL = path.join(".quay", "meta-control.json");

// ── 轮的工时界：从【声明预算 + 实测轮成本】派生（⛔ 不用扁平 30min 字面量）──────────────────────
//
// 缺陷（立案读数 2026-12-27T12:12:41Z：`drivers.meta.consecutiveFailedRounds=4`、
// `lastRoundOutcome=stopped-mid-round`）：`main()` 装配常驻循环时**不传** `routineWatchdogMs` ⇒ 通用
// 循环回落 `ROUTINE_WATCHDOG_MS_DEFAULT`（30min）⇒ 本 driver 的机械相位（**串行**跑全部 active GOAL
// 名下的 criterion，实测 `criterionCount=97`）远超 30min ⇒ 每一轮都在跑到一半时被调用方放弃，整轮读数
// 被一条 `observed:false` 的存根取代 ⇒ 这一层每轮产出的 divergence / 提案 / 决策**全部丢失**
// （轮载体里 `watchdogs[0].source` 恒为 `default`，即这个界从来没有为 meta kind 推导过）。
// 同族已修：goal 环（tasks/gap-goal-ring-round-never-completes-under-flat-watchdog，硬规则 5b）。
//
// 修法 = **与 goal 环同一条原则**（⛔ 不新建并行机制）：看门狗从「本轮合法工时的上界」派生，每轮重算
// （`metaLoopWatchdogOption` 是**函数**形态，与 `goalLoopWatchdogOption` 同形）。两个输入都不是拍脑袋
// 的数值：
//  ① **声明预算** = 本轮要跑的判据条数 × 单条判据的派生期限。期限取 `goalDriverChildTimeoutMs(…,
//     "gate")`——那正是这条 criterion 子进程**自己的** deadline 派生式（内层声明期限 + spawn 宽限），
//     ⛔ 不是本函数新写的字面量。机械相位**串行**跑判据，所以「每段各自有界」之和就是这一段工时的上界
//     —— 且构造上成立：子进程到自己的 deadline 就被 SIGKILL。
//     判据条数取**载体里实测到的最新一条**轮记录的 `criterionCount`（那是本轮真实跑过的条数的直接读数）。
//  ② **已完成的轮的实测墙钟**（`value.durationMs`）的最大值：它覆盖机械相位**之外**的部分（store 读面、
//     语义半的 LLM spawn——那一段刻意不设有限超时，见 `runMetaRoundInner` 的注释），那些部分没有声明期限。
//  界 = max(安全缺省, ①, ②)。
//
// ⚠️ 为什么②不能单独用（硬规则 4 / 4b：被测对象自己产生的量）：实测值被**当时的界截断**——一轮超过
// 30min 就被杀 ⇒ 观测到的最大值永远 ≤ 当时的界。生产读数实测印证（2026-12-27，249 条带 `durationMs`
// 的轮）：最大值 1,785,000ms < 1,800,000ms ⇒ 只用②会派生出一个把 30min 固定死的自证界，缺陷原样保留。
// ①是**未被截断**的那一项（期限来自记录/缺省，不来自轮的行为）⇒ 必须由它把界抬过截断点。
//
// ③ **撞界轮的实测墙钟**（`boundHitCostMs`，gap-meta-resolveroutinewatchdog）：**被放弃的那一轮现在也会
// 落下它自己的成本**（`quality-gate-driver.ts` 的 `runRoutineWithWatchdog` 用 `startedAtMs` 计时；此前存根
// 的 `value` 是 `null` ⇒ 载体上只有「界是多少」，没有「这一轮被它杀了多久」，即「记录界、丢掉成本」）。
// 三个后果，缺一条这条读数就只是摆设：
//  · 运维面：「轮被杀了多久」当场可查，而不是要把界当成成本的代理量（硬规则 4b）；
//  · 校准面：界的输入里从此有一项来自**这个 kind 自己被杀过的轮**，不再只有「未被截断的声明期限」；
//  · 救援面：撞界轮的读数 ≈ 旧界 ⇒ 若下一轮仍取 `max(…, 旧界)` 就构成**不动点**（永远杀在同一处）。
//    故这一项按倍数抬（`BOUND_HIT_ESCALATION_FACTOR`）：每撞一次界，下一轮的界至少翻倍 ⇒ 一个合法但
//    更慢的轮在对数轮数内被容纳，此后界由**跑完的**轮的成本决定（那些读数是未截断的）。
//
// ⛔ 这不是「把 30min 调大」：界随输入的判据集合逐轮变化（判据增减 ⇒ 界变），且缺省仍是**下界**
// （空载体 / 快载体 ⇒ 界 = 缺省，⛔ 不会缩到缺省以下——那会把「跑得快」当成「不需要 liveness 界」）。
// ⚠️ 代价明写：判据多的 workspace 上界会很大（97 条 ⇒ ~3.6h），即**真挂死**的轮的发现时延随之变长。
// 这是「合法慢轮必须跑得完」的另一面；协作式停机不受影响（`RoutineRunContext.signal` 在阶段边界生效），
// 人工停轮不必等这个界。

/** 从轮载体**尾部**取派生看门狗要的三个量（⛔ 不整文件读：生产载体实测 10.9MB 且只增不减）。
 *
 *  三个量 = 跑完的轮的实测成本 / 撞界轮的实测成本 / 最新实测判据条数——「两个量都取到」的停止条件
 *  仍是「跑完的成本 + 判据条数」（撞界读数缺席是**合法**的一支：它只说明还没有轮撞过界）。
 *
 *  窗口从 `TAIL_WINDOW_BYTES` 起按块翻倍（复用 `readTailRecords` 这个既有原语，⛔ 不另写读取器），
 *  直到「两个量都取到」/ 读到文件头 / 到 `TAIL_WINDOW_MAX_BYTES`——于是取样量由窗口决定，而不是由
 *  某个「看最近 N 轮」的字面量决定（硬规则 4 推论二：不设与宿主/规模相关的手工阈值）。
 *
 *  三态（硬规则 3b）：「载体不存在」= 还没有实测（**合法**的一支，`state:"read"` + 空读数）；
 *  「载体存在但读不出」= `state:"unreadable"`（调用方据此回落安全缺省并落痕，⛔ 不编一个界）。 */
export function measureMetaRoundCosts(root: string, opts: { carrierRel?: string } = {}): {
  state: "read" | "unreadable";
  reason?: string;
  /** 已写下的轮里实测到的整轮墙钟（ms，载体顺序；**跑完的**轮才有这个读数）。 */
  measuredCostsMs: number[];
  /** **最近一次跑完的轮之后**被调用方看门狗**杀掉**的那几轮的整轮墙钟（ms）。⚠️ 这些读数**等于当时的界**
   *  （轮跑到界才被杀）⇒ 它们不是「这一轮正常的成本」，而是「当时的界太小」的证据。撞界之后一旦有轮跑完，
   *  这一段就清零（界此后由**跑完的**轮的成本决定，⛔ 永久棘轮）。载体上没有这一类记录 ⇒ `[]`。 */
  boundHitCostsMs: number[];
  /** 最新一条带 `criterionCount` 的轮记录里的条数（= 机械相位要串行跑的判据数）；null = 载体里没有。 */
  criterionCount: number | null;
} {
  const file = path.join(root, opts.carrierRel ?? ROUND_CARRIER_REL);
  const empty = { measuredCostsMs: [] as number[], boundHitCostsMs: [] as number[], criterionCount: null };
  try {
    fs.statSync(file);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    // 不存在 = 还没有实测（⛔ 不是读失败）；其余 stat 错误 = 读不懂。
    if (code === "ENOENT" || code === "ENOTDIR") return { state: "read", ...empty };
    return { state: "unreadable", reason: typeof code === "string" ? code : "stat-error", ...empty };
  }
  let windowMs = TAIL_WINDOW_BYTES;
  for (;;) {
    const r = readTailRecords(file, windowMs);
    if (r.state !== "read") return { state: "unreadable", reason: r.reason ?? "unreadable", ...empty };
    const measuredCostsMs: number[] = [];
    const boundHitCostsMs: number[] = [];
    const costs: Array<{ durationMs: number; boundHit: boolean }> = [];
    for (const row of r.records) {
      const c = roundCostOf(row.rec);
      if (c !== null) costs.push(c);
    }
    // ⚠️ 撞界读数只取**最近一次跑完的轮之后**那一段（「当前撞界streak」），⛔ 不取全部历史撞界读数的最大值。
    // 取全部历史最大值是一个**永久棘轮**：一次撞界之后，即使此后每一轮都跑完，界也永远 ≥ 2×那次撞界成本
    // ⇒ 「界远大于它此刻界定的成本」这一形态会永久留在轮记录上，而那正是本任务的判据要抓的形态
    // （`bound <= 4×cost`），也与本文件上面写的「撞界 ⇒ 翻倍 ⇒ 某一轮跑完 ⇒ 此后界由**跑完的**轮的成本决定」
    // 相矛盾。跑完一轮 ⇒ streak 清零 ⇒ 界回到由未截断的完成成本决定（硬规则 3b：两种读数语义不同，
    // ⛔ 不混进同一个最大值）。
    const lastCompletedIdx = costs.reduce((acc, c, i) => (c.boundHit ? acc : i), -1);
    for (const c of costs) if (!c.boundHit) measuredCostsMs.push(c.durationMs);
    for (const c of costs.slice(lastCompletedIdx + 1)) if (c.boundHit) boundHitCostsMs.push(c.durationMs);
    let criterionCount: number | null = null;
    for (let i = r.records.length - 1; i >= 0 && criterionCount === null; i--) {
      criterionCount = criterionCountOf(r.records[i].rec);
    }
    if (r.complete || windowMs >= TAIL_WINDOW_MAX_BYTES || (measuredCostsMs.length > 0 && criterionCount !== null)) {
      return { state: "read", measuredCostsMs, boundHitCostsMs, criterionCount };
    }
    windowMs = Math.min(windowMs * 2, TAIL_WINDOW_MAX_BYTES);
  }
}

/** 一条轮记录的**成本读数**：`facts[].value.durationMs`（跑完的轮由 `runMetaRound` 盖入；被调用方放弃的
 *  轮由 `runRoutineWithWatchdog` 的放弃存根盖入 —— 见 `quality-gate-driver.ts` 的 `startedAtMs`）。
 *
 *  `boundHit` 是**判别式**（⛔ 不嗅 reason 文本，硬规则 2）：`value.observed === false` 或
 *  `value.abandoned === true` 或 `value.stopped_mid_round === true` ⇒ 这一轮**没跑完**，它的
 *  `durationMs` 因此是「跑到界/停机才停下的墙钟」，而不是「这一轮本来要多久」。
 *  ⛔ 读不出 ⇒ null（「这一轮没有这个读数」与「这一轮耗时 0」不同形）。 */
function roundCostOf(rec: Record<string, unknown>): { durationMs: number; boundHit: boolean } | null {
  const facts = rec.facts;
  if (!Array.isArray(facts)) return null;
  for (const f of facts) {
    if (f === null || typeof f !== "object") continue;
    const v = (f as Record<string, unknown>).value;
    if (v === null || typeof v !== "object" || Array.isArray(v)) continue;
    const d = (v as Record<string, unknown>).durationMs;
    if (!(typeof d === "number" && Number.isFinite(d) && d > 0)) continue;
    const o = v as Record<string, unknown>;
    const boundHit = o.observed === false || o.abandoned === true || o.stopped_mid_round === true;
    return { durationMs: d, boundHit };
  }
  return null;
}

/** 一条轮记录里实测到的判据条数（`facts[].value.criterionCount`）。⛔ 读不出 ⇒ null。 */
function criterionCountOf(rec: Record<string, unknown>): number | null {
  const facts = rec.facts;
  if (!Array.isArray(facts)) return null;
  for (const f of facts) {
    if (f === null || typeof f !== "object") continue;
    const v = (f as Record<string, unknown>).value;
    if (v === null || typeof v !== "object" || Array.isArray(v)) continue;
    const c = (v as Record<string, unknown>).criterionCount;
    if (typeof c === "number" && Number.isInteger(c) && c >= 0) return c;
  }
  return null;
}

/** 派生结果的**逐项读数**（不只是那个数）：`watchdogMs` 取了哪一项，必须当场可查——否则
 *  「界被某个意外输入抬高」与「界本来就这么大」在轮记录上同形（硬规则 3b）。 */
export interface MetaRoundBudget {
  /** 本轮生效的界（= max(下面各项)）。 */
  watchdogMs: number;
  /** 安全缺省（下界）。 */
  defaultMs: number;
  /** 最新实测的判据条数；null = 载体里没有这个读数（⇒ 声明预算这一项取 0）。 */
  criterionCount: number | null;
  /** 单条判据的派生期限（`goalDriverChildTimeoutMs(…, "gate")`，测试缝可覆盖）。 */
  perCriterionMs: number;
  /** 声明预算 = criterionCount × perCriterionMs。 */
  declaredCriteriaBudgetMs: number;
  /** **跑完的**轮的实测墙钟最大值（没有实测 ⇒ 0）。 */
  measuredRoundCostMs: number;
  /** 撞界轮（被调用方放弃的轮）的实测墙钟最大值（没有 ⇒ 0）。⚠️ 它**等于当时的界**，是「界太小」的证据。 */
  boundHitCostMs: number;
  /** 撞界证据的升界项 = `BOUND_HIT_ESCALATION_FACTOR × boundHitCostMs`。 */
  escalatedBoundHitMs: number;
}

/** 撞界一轮后，下一轮的界至少抬到「它死时那一点工时」的几倍。
 *
 *  WHY 是**倍数**而不是把撞界成本直接当界：撞界轮的 `durationMs` ≈ 旧界本身 ⇒ 若下一轮仍取
 *  `max(…, 旧界)`，界就落在一个**不动点**上（下一轮还在同一个位置被杀，永远不前进，且每一轮都白烧
 *  一个界的时间）。倍数让「一个合法但更慢的轮」在对数轮数内被容纳：撞界 ⇒ 界翻倍 ⇒ … ⇒ 某一轮跑完，
 *  此后界由**跑完的**轮的成本决定（那些轮没有截断）。
 *
 *  ⚠️ 「此后由跑完的轮决定」是**代码行为**，不是一句注释：撞界读数只取最近一次跑完的轮之后那一段
 *  （`measureMetaRoundCosts` 的 streak 语义），跑完一轮即清零。⛔ 若改成「全部历史撞界成本取最大值」，
 *  界就成了永久棘轮——一次撞界之后界永远 ≥ 2×那次成本，收敛性说明不再成立，且「界远大于它此刻界定的
 *  成本」会永久留在轮记录上。
 *
 *  ⛔ 这不是一个调优阈值：它只是「每一轮撞界后界至少翻倍」这条**收敛性**要求的最小整数；换成 3 只是
 *  更快收敛但更长的死轮发现时延，取 2 是两者之间不坏的选择。 */
export const BOUND_HIT_ESCALATION_FACTOR = 2;

/** **纯函数**：由「本轮声明预算 + 已完成轮的实测成本 + 撞界轮的实测成本」导出本轮的看门狗界。
 *  ⛔ 无 I/O、无环境读取（除了 `perCriterionMs` 缺省时那条既有派生式），故判据可以在毫秒级把每一臂
 *  都摆出来。 */
export function deriveMetaRoundBudget(input: {
  measuredCostsMs?: ReadonlyArray<unknown>;
  /** 撞界轮（被调用方放弃）的实测墙钟——见 `MetaRoundBudget.boundHitCostMs`。 */
  boundHitCostsMs?: ReadonlyArray<unknown>;
  criterionCount?: unknown;
  /** 测试缝：覆盖单条判据的期限（缺省 = `goalDriverChildTimeoutMs(undefined, "gate")`）。 */
  perCriterionMs?: number;
  /** 测试缝：覆盖安全缺省（缺省 = `ROUTINE_WATCHDOG_MS_DEFAULT`）。 */
  defaultMs?: number;
} = {}): MetaRoundBudget {
  const pos = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
  const defaultMs = pos(input.defaultMs) ? input.defaultMs : ROUTINE_WATCHDOG_MS_DEFAULT;
  const perCriterionMs = pos(input.perCriterionMs) ? input.perCriterionMs : goalDriverChildTimeoutMs(undefined, "gate");
  const criterionCount = typeof input.criterionCount === "number" && Number.isInteger(input.criterionCount) && input.criterionCount >= 0
    ? input.criterionCount
    : null;
  const declaredCriteriaBudgetMs = criterionCount === null ? 0 : criterionCount * perCriterionMs;
  const measuredRoundCostMs = Math.max(0, ...(input.measuredCostsMs ?? []).filter(pos));
  const boundHitCostMs = Math.max(0, ...(input.boundHitCostsMs ?? []).filter(pos));
  const escalatedBoundHitMs = boundHitCostMs * BOUND_HIT_ESCALATION_FACTOR;
  return {
    watchdogMs: Math.round(Math.max(defaultMs, declaredCriteriaBudgetMs, measuredRoundCostMs, escalatedBoundHitMs)),
    defaultMs,
    criterionCount,
    perCriterionMs,
    declaredCriteriaBudgetMs,
    measuredRoundCostMs,
    boundHitCostMs,
    escalatedBoundHitMs,
  };
}

/** 生产派生：**每轮**现算一次界（⛔ 启动时算一次——判据集合会变，见 `deriveMetaRoundBudget`）。
 *  载体**读不懂** ⇒ `null`：交给通用循环回落安全缺省并在轮记录里落 `source:"default"` 的痕
 *  （「派生不出」与「派生出一个界」不同形，硬规则 3b）。 */
export function metaRoundWatchdogMs(root: string, opts: { carrierRel?: string } = {}): number | null {
  const measured = measureMetaRoundCosts(root, opts);
  if (measured.state !== "read") return null;
  return deriveMetaRoundBudget(measured).watchdogMs;
}

/** `main()` 交给通用常驻循环的 `routineWatchdogMs` —— **函数**形态（每轮重新求值）。
 *  形参 `routine` 本轮不用：本 driver 只有一条例程，而派生读的是「本轮要跑的判据集合」；保留形参是为了
 *  满足循环的 `(routine) => …` 契约（与 `goalLoopWatchdogOption` 同形）。 */
export function metaLoopWatchdogOption(
  root: string,
  opts: { carrierRel?: string } = {},
): (routine: RoutineSpec) => number | null {
  return () => metaRoundWatchdogMs(root, opts);
}

/** 本 driver 的例程集：**只此一条**。复用 quality-gate-driver 里那个【已经通用的】例程型常驻
 *  循环（收 RoutineSpec[]、评估 due、汇 Facts、写轮记录），⛔ 不再抄一份 95 行样板——
 *  SPEC §4 正是要消灭那种逐 kind 重复。 */
export function metaDriverRoutines(root: string, opts: {
  reviewIntervalMinutes: number;
  k: number;
  judgeFloorMs: number;
  focus?: string | null;
  incrementalFindings?: boolean;
  /** 测试缝：透传给本轮语义半的 argv 构造（`MetaRoundOptions.probeArgv`）。常驻生产不传 ⇒
   *  缺省经 `launchArgv` 派 claude -p，与此前逐字相同。 */
  probeArgv?: (prompt: string) => string[];
  /** 测试缝：probe 规格目录（`MetaRoundOptions.pluginRoot`，缺省 `<root>/plugin`）。 */
  pluginRoot?: string;
}): RoutineSpec[] {
  return [{
    name: "meta-review",
    schedule: { kind: "interval", minutes: opts.reviewIntervalMinutes },
    // ⚠️ `ctx` **必须**收下并转交（gap-meta-metaroundoptions）：此前这里声明为无参，于是
    // `runResidentQualityGateLoop` 传进来的 `RoutineRunContext.signal` 根本到不了 `runMetaRound`
    // ⇒ 一次自刷新/停机的请求只能由调用方在 `stopGraceMs` 之后**放弃整轮**（生产实测
    // `drivers.meta.lastRoundOutcome="stopped-mid-round"`、`value.observed:false`）。转交之后本轮在
    // 可中断边界自己收尾，交出一条**完成的**轮（`stopped_mid_round:false`，截断面见 `value.stop`）。
    run: async (ctx?: RoutineRunContext) => {
      // 常驻轮永不 dry-run：提案要真落盘（落盘即 draft，构造上惰性）。
      const { fact } = await runMetaRound({
        root, focus: opts.focus ?? null, noLlm: false, k: opts.k, dryRun: false, judgeFloorMs: opts.judgeFloorMs,
        incrementalFindings: opts.incrementalFindings === true,
        signal: ctx?.signal,
        ...(opts.probeArgv ? { probeArgv: opts.probeArgv } : {}),
        ...(opts.pluginRoot ? { pluginRoot: opts.pluginRoot } : {}),
      });
      return [fact];
    },
  }];
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────────────

const HELP = [
  "meta-driver.ts — 机制演进的观测/提案例程（机械读数 + 语义判读 + draft 提案）",
  "",
  "Usage: node --experimental-strip-types plugin/scripts/meta-driver.ts [options]",
  "  --root <dir>      仓库根（缺省 cwd）",
  "  --once            跑一轮后退出（手工检视用；⛔ 缺省是【常驻】，与 quality 等例程型 kind 一致）",
  "  --no-llm          只跑机械半（读数 + divergence），不派语义 probe",
  "  --focus \"<text>\"  一次性人工干跑（--once）时的显式方向，进 prompt；⛔ 常驻驱动收不到这个参数",
  "                    ——常驻的人给方向通道是 orchestration/meta-driver-focus.md 覆盖段（每轮现读）",
  "  --k <N>           本轮提案上限（缺省 " + DEFAULT_RATE + "，routine-file-gate 的 rate 闸）",
  "  --dry-run         提案过闸但不写盘（也不推进变化检测状态）",
  "  --judge-floor <m> 语义半的定时器地板（分钟，缺省 1440=24h）——安全网非调优阈值：",
  "                    读数变了/给了 --focus 就会判读；地板只防「摘要恒不变 ⇒ 永不再判」",
  "  --json            输出 JSON（缺省人读摘要）",
  "  --incremental-findings",
  "                    启用 finding fingerprint 的跨轮增量扫描（缺省关：AC5 的 tasks/h 窗口尚未跑过）。",
  "                    只跳过「同 fingerprint + 同 revision 且上次结局可沿用」的重复项；证据变化照常处理。",
  "  --replay-findings <round-carrier>",
  "                    只重放冻结语料的 full vs incremental（不跑轮）：打印/写出等价性与成本读数。",
  "                    语料 = `.quay/meta-driver-round.jsonl`（真实 meta 轮），⚠️ 读它、⛔ 不写它。",
  "  --out <file>      与 --replay-findings 连用：把重放 JSON 写到该路径（缺省 stdout）。",
  "  --scan-action-records",
  "                    只跑第七类读数的【语料扫描】并落缓存载体，不跑整轮（运维/定时刷新入口）。",
  "                    ⚠️ 实测 ≥15 分钟（quay 语料 5513 文件 / 3.93 GB）；这是唯一会真扫语料的入口，",
  "                    轮内自动扫描由 .quay/config.yml 的 action_record_failures.scan_ttl 决定。",
  "  --report-repair-round",
  "                    只消费【失败 run 的修复交接】读数并落一条轮记录，不跑整轮（有界、零模型）。",
  "                    读的是 scripts/analysis/report-failed-run-repair-handoff.mjs 落盘的投影；",
  "                    ⛔ 本层不复算判据。轮记录的事实带 value.scope=\"report-repair-only\"，",
  "                    ⛔ 不得被读成一轮完整读数（硬规则 3b）。",
  "",
  "常驻（例程型，复用通用循环）:",
  "  --resident            常驻跑（**已是缺省**，保留仅为显式表达；一次性用 --once）",
  "  --interval <ms>       循环滴答间隔（缺省 " + defaultDriverConfig().meta.intervalMs + "，来自 drivers.yml meta.interval_ms）",
  "  --review-interval <m> meta 复核的例程间隔（分钟，缺省 20）",
  "  --run-id <id> / --pid-file <p> / --max-rounds <n>",
  "",
  "Exit: 0 = 轮跑完（含 not-evaluated）; 1 = 轮失败; 2 = usage",
].join("\n");

export async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2);
  let root = process.cwd();
  let focus: string | null = null;
  let noLlm = false;
  let dryRun = false;
  let json = false;
  let k = DEFAULT_RATE;
  let judgeFloorMs = JUDGE_FLOOR_MS_DEFAULT;
  let once = false;
  // ⛔ 不写字面量缺省（硬规则 4 推论二）：缺省在本函数尾部经 loadDriverConfig 现读 drivers.yml，
  // 与 goal/quality 同款——本字段此前是硬编码 30_000，drivers.yml 的 meta.interval_ms 零消费者。
  let intervalRaw: string | undefined;
  let reviewIntervalMinutes = 20;
  let runId = `meta-${Date.now()}`;
  let pidFile: string | undefined;
  let maxRounds: number | null = null;
  let scanActionRecordsOnly = false;
  let incrementalFindings = false;
  let replayFindings: string | null = null;
  let outPath: string | null = null;
  let reportRepairRound = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--root") { root = args[++i]; }
    else if (a === "--focus") { focus = args[++i] ?? null; }
    else if (a === "--k") { k = Number(args[++i]); }
    else if (a === "--judge-floor") { judgeFloorMs = Number(args[++i]) * 60_000; }
    else if (a === "--no-llm") { noLlm = true; }
    else if (a === "--dry-run") { dryRun = true; }
    else if (a === "--json") { json = true; }
    else if (a === "--once") { once = true; }
    else if (a === "--resident") { /* 常驻已是缺省（见下），保留旗标以便显式表达与向后兼容 */ }
    else if (a === "--interval") { intervalRaw = args[++i]; }
    else if (a === "--review-interval") { reviewIntervalMinutes = Number(args[++i]); }
    else if (a === "--run-id") { runId = args[++i]; }
    else if (a === "--pid-file") { pidFile = args[++i]; }
    else if (a === "--max-rounds") { maxRounds = Number(args[++i]); }
    else if (a === "--scan-action-records") { scanActionRecordsOnly = true; }
    else if (a === "--incremental-findings") { incrementalFindings = true; }
    else if (a === "--replay-findings") { replayFindings = args[++i] ?? null; }
    else if (a === "--out") { outPath = args[++i] ?? null; }
    else if (a === "--report-repair-round") { reportRepairRound = true; }
    else if (a === "--help" || a === "-h") { process.stdout.write(HELP + "\n"); return 0; }
    else { process.stderr.write(`meta-driver: unknown argument: ${a}\n${HELP}\n`); return 2; }
  }
  if (!Number.isFinite(k) || k < 1) { process.stderr.write("meta-driver: --k must be a positive number\n"); return 2; }
  if (!Number.isFinite(judgeFloorMs) || judgeFloorMs < 0) { process.stderr.write("meta-driver: --judge-floor must be a non-negative number of minutes\n"); return 2; }
  // 循环滴答间隔：显式 --interval 优先，否则现读 drivers.yml meta.interval_ms（AC155 单一真相源；
  // 与 goal-driver / quality-gate-driver 的解析形状逐字对齐）。
  const intervalMs = intervalRaw !== undefined && /^\d+$/.test(intervalRaw)
    ? Number(intervalRaw)
    : loadDriverConfig(root).meta.intervalMs;

  // 第七类读数的【语料扫描】单独入口：成本 ≥15 分钟，⛔ 不该藏在整轮里被隐式触发。
  // 这是运维/定时的刷新路径；轮内自动扫描另由 config 的 scan_ttl 决定（见 collectActionRecordFailures）。
  if (scanActionRecordsOnly) {
    const cfg = readActionRecordConfig(root);
    const binary = locateMetaCcMcp();
    if (!binary) { process.stderr.write("meta-driver: meta-cc-mcp not found (set QUAY_META_CC_MCP)\n"); return 1; }
    process.stderr.write(`meta-driver: scanning action records via ${binary} (root=${root}, window=${cfg.windowMs ?? "all"}ms)…\n`);
    const r = await scanActionRecords(root, cfg, { binary });
    if (!r.ok) { process.stderr.write(`meta-driver: action-record scan failed: ${r.reason}\n`); return 1; }
    // 扫描面照出清单（成本旋钮）；`min_sessions` 未配置时 `crossed` 全为 null、state=unthresholded
    // （判断旋钮）——⛔ 不在这里替人定一个数（硬规则 4 推论一/二）。
    const agg = aggregateActionFailures(r.scan.records, { minSessions: cfg.minSessions, scannedAt: r.scan.scannedAt, scanMs: r.scan.scanMs, since: r.scan.since });
    process.stdout.write(JSON.stringify({
      ok: true, carrier: ACTION_RECORD_SCAN_REL, scannedAt: r.scan.scannedAt, scanMs: r.scan.scanMs,
      since: r.scan.since, extractor: r.scan.extractor, records: r.scan.records.length,
      state: agg.state, thresholdSessions: agg.thresholdSessions,
      aggregates: agg.aggregates,
    }, null, 2) + "\n");
    return 0;
  }

  // 冻结语料重放（gap-meta-incremental-finding-fingerprint）：只读语料、只算身份与等价性，
  // ⛔ 不跑轮、⛔ 不写任何 .quay 状态（唯一写面是 --out 指定的产物文件）。
  if (replayFindings !== null) {
    const corpusPath = path.resolve(root, replayFindings);
    const corpus = readFindingCorpus(corpusPath);
    if (corpus.error) { process.stderr.write(`meta-driver: ${corpus.error}\n`); return 1; }
    const result = replayIncrementalFindings(corpus.rounds, {
      // 真实工具面工作：autoDrive 项在**真实任务板**上做一次 `findOwningTasks`（立案链的 fs 面）。
      work: (f) => { if (f.kind === "auto-drive" && f.mechanismKeyword) findOwningTasks(root, f.mechanismKeyword); },
    });
    const threeRound = replayThreeRoundDemo(corpus.rounds);
    let sha256 = "";
    try { sha256 = createHash("sha256").update(fs.readFileSync(corpusPath)).digest("hex"); } catch { /* 读不出就不写散列值 */ }
    const artifact = {
      format: "meta-incremental-replay/v1",
      generatedAt: new Date().toISOString(),
      corpus: { path: corpusPath, sha256, bytes: fs.statSync(corpusPath).size, lines: corpus.lines, skippedLines: corpus.skippedLines, rounds: corpus.rounds.length },
      ...result,
      threeRound,
      measurementLimits: [
        "model/time 不计入 wall：语义半的 claude -p 耗时无法从冻结语料重放（语料只记录 durationMs 整轮，不含每 call 拆分），故本轮 wall 只计**可重放的 finding 侧工具面工作**（身份规范化 + autoDrive 的真实 findOwningTasks 读板）；⛔ 不把模型时间估进读数（硬规则 4 推论四）。",
        "本语料里 proposal/decision 两类 finding 数为 0：它们的判重臂由 plugin/test/meta-driver-human-call-dedup.test.mjs 的夹具覆盖，真实语料等价性只覆盖 interpretation + autoDrive。",
        "三轮演示的 91/21/40 是语料里【相邻的三条 meta 轮记录】（轮号是 driver 进程内计数器，跨进程重启会重置，故轮号不连续）；第三轮的证据变化是语料真实发生的，不是注入。",
      ],
      /** wall P95 为什么不降（本期语料的实测形态，供人读结论用；⛔ 不是替判据开脱）：
       *  唯一带重工具面成本的 finding 是 24 条 autoDrive（`findOwningTasks` 读全板 ≈166ms），而它们
       *  22/24 各不相同 ⇒ 增量机制不动这条尾巴；重复的 278 条全是 interpretation，其成本在模型侧。
       *  P95 是尾统计量，对「减少重复次数」的机制不敏感 ⇒ 本任务 AC4 的 wall 子句未达标。 */
      wallP95Note: "tail = unique heavy autoDrive findings; duplicates are model-side interpretations ⇒ a P95 tail statistic cannot show a count-reduction mechanism's effect on this corpus",
    };
    const text = JSON.stringify(artifact, null, 2) + "\n";
    if (outPath !== null) {
      fs.mkdirSync(path.dirname(path.resolve(root, outPath)), { recursive: true });
      fs.writeFileSync(path.resolve(root, outPath), text, "utf8");
      process.stdout.write(`meta-driver: replay written to ${outPath} (verdict=${result.verdict}, corpus rounds=${corpus.rounds.length}, findings=${result.corpus.findings})\n`);
    } else {
      process.stdout.write(text);
    }
    return 0;
  }

  // 常驻是【缺省】，与兄弟例程型 kind 对齐（quality-gate-driver.ts main() 也是无条件进常驻循环）。
  //
  // ⚠️ 生产实测（2026-09-06）：此前缺省是一次性、常驻要 `--resident`，而 `driverArgvForKind`
  // （driver-runtime.ts:365-377）拼的 argv 只有 --root/cap/--interval/--pid-file/--run-id，
  // **不传 --resident** ⇒ `quay driver start --kind meta` 起的是一次性模式 ⇒ 跑一轮 exit 0 ⇒
  // supervisor 5 秒后重启 ⇒ 20 分钟的复核间隔完全失效，退化成 ~38 秒的忙循环：
  // 35 分钟内 23 轮 × 24 条 criterion ≈ 550 次子进程调用，而设计意图是约 2 轮。
  // （lastRun 是进程内存态，每次重启都 never-ran ⇒ 必然立刻 due，间隔无从生效。）
  // ⊢ 这是 SPEC §7「半登记」损害的第三例（quality 补接线、suite 半登记、本次 meta）。
  // ⊢ 修法是【跟随兄弟实现】而非给 driverArgvForKind 再加一个 per-kind 旗标——后者正是 §7 在说的那种成本。
  // 手工一次性检视仍可用 `--once`；`--json`/`--dry-run` 隐含一次性（一次性的输出形态，⛔ 不该进无限循环）。
  // ── 有界的 reportRepair 轮（gap-report-failed-run-obligation-repair-handoff）─────────────────
  //
  // WHY a separate, narrow entry rather than 「just run a full round」: a full meta round serially gates
  // every active goal's criterion (production reading: ~97 subprocesses, tens of minutes). To prove
  // that THIS reading is actually consumed by THIS layer, a bounded, zero-model consumption is what
  // the task needs — not another 97-gate round. ⛔ It is NOT a second driver: it runs ONE collector
  // (`collectReportRepairReading`), packs the SAME `computeRoundRecord` envelope, and appends to the
  // SAME round carrier, so a reader sees one schema on one file.
  //
  // ⛔ `value.scope` is what keeps a bounded round from being read as a full one (硬规则 3b): a
  // partial round that looked like a full round would report 「0 divergences」 for work it never did.
  if (reportRepairRound) {
    const reading = collectReportRepairReading(root);
    const fact: Fact<Record<string, unknown>> = {
      name: "meta-driver",
      state: reading.evaluated ? "verified" : "not-evaluated",
      reason: reading.evaluated
        ? `reportRepair: ${String(reading.state)} → ${String(reading.nextAction)} (run ${String(reading.runId)})`
        : `reportRepair NOT-EVALUATED: ${String(reading.cause)}`,
      value: { scope: "report-repair-only", reportRepair: reading },
    };
    const record = computeRoundRecord({ round: 0, runId, pid: process.pid, at: new Date().toISOString(), facts: [fact] });
    appendRoundSafe(root, record);
    if (json) process.stdout.write(JSON.stringify(record, null, 2) + "\n");
    else process.stdout.write(`meta-driver [${fact.state}] ${fact.reason}\n`);
    // exit 0 for BOTH readings: `not-evaluated` is an honest reading of a missing carrier, not a
    // failed round. ⛔ It must not be exit 0 AND silent — the fact above carries the named cause.
    return 0;
  }

  const oneShot = once || json || dryRun;
  if (!oneShot) {
    // 常驻：复用通用例程型循环，配自己的控制面与载体（⛔ 不与 quality 共用控制面）。
    return await runResidentQualityGateLoop({
      root, intervalMs, once: false, maxRounds,
      roundLogFile: path.join(root, ROUND_CARRIER_REL),
      runId, json, pidFile,
      kind: "meta",
      controlStateRel: META_CONTROL_STATE_REL,
      routines: metaDriverRoutines(root, { reviewIntervalMinutes, k, judgeFloorMs, focus, incrementalFindings }),
      // 看门狗 = **函数**：每轮按「本轮声明预算 + 已完成轮的实测墙钟」派生（⛔ 不传扁平 30min 字面量，
      // 见 `deriveMetaRoundBudget` 的头注释；此前这里缺这一行 ⇒ 机械相位串行跑 97 条 criterion 的轮
      // 每轮都被 30min 的扁平界放弃、整轮 fact 丢失）。
      routineWatchdogMs: metaLoopWatchdogOption(root),
    });
  }

  const { fact } = await runMetaRound({ root, focus, noLlm, k, dryRun, judgeFloorMs, incrementalFindings });
  // ⛔ dry-run 也要留痕：「跑了一轮、什么都没提」正是最该被记录的情形——不记则「跑过」与
  // 「没跑过」在载体上同形，本例程的沉默就不可被检测（硬规则 9）。dryRun 进记录，不进条件。
  // 信封与常驻轮【完全相同】（computeRoundRecord），避免同一载体两套 schema。
  const record = {
    ...computeRoundRecord({ round: 0, runId, pid: process.pid, at: new Date().toISOString(), facts: [fact] }),
    dryRun,
  };
  appendRoundSafe(root, record);

  if (json) {
    // 输出【与载体逐字同一个对象】——⛔ 不另拼一份，否则 stdout 与载体会各说各话。
    process.stdout.write(JSON.stringify(record, null, 2) + "\n");
  } else {
    const v = (fact.value ?? {}) as Record<string, unknown>;
    process.stdout.write(`meta-driver [${fact.state}] ${fact.reason}\n`);
    if (Array.isArray(v.divergences)) {
      for (const d of v.divergences as Divergence[]) {
        process.stdout.write(`  divergence ${d.kind}: ${d.id} (status=${d.status}, verdict=${d.verdict})\n`);
      }
    }
    if (Array.isArray(v.acceptedIds) && (v.acceptedIds as string[]).length > 0) {
      process.stdout.write(`  filed as draft: ${(v.acceptedIds as string[]).join(", ")}\n`);
    }
    for (const d of (v.decisions as DecisionResult[] | undefined) ?? []) {
      process.stdout.write(`  decision ${d.accepted ? d.id : "REJECTED"}: ${d.item.title} — ${d.reason}\n`);
      // ⛔ 被拒的决策不得静默消失：轮记录写在 gitignored 的载体里，若只落那儿，一个被闸误杀的
      // 方向问题就again 无人知晓（正是本通道要消灭的死胡同，只是下沉了一层）。此处显式提示
      // 它需要人看一眼——闸可能是错的（实测已发生过一次：质量判据用错了对象）。
      if (!d.accepted) {
        process.stdout.write(`      ⚠️ 该决策未被路由，问题本身仍未解决——若闸判错，修闸而不是重提\n`);
      }
    }
  }
  return fact.state === "failed" ? 1 : 0;
}

// ⛔ argv1 必须留 undefined（让它读 process.argv[1]）：传本模块自身路径会使 basename 恒等于
// expectedBase ⇒ 恒为真 ⇒ 被 import 时就跑一整轮（实测：单测 import 即真调 goal-store 并派 LLM）。
if (isDirectEntry(import.meta, undefined, "meta-driver")) {
  main(process.argv).then((c) => { process.exitCode = c; });
}

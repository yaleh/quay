// worker-fan-in.ts — 机械 fan-in 子系统（从 worker-driver.ts 抽出）。
//
// 出处：tasks/gap-arch-worker-fan-in-extract-from-worker-driver，依据
// docs/analysis/worker-driver-decomposition-investigation.md §AC4 第一期（「只拆到 R15 为止」）。
//
// 职责：driver 接手 worker 的 worktree，机械跑 fan-in 的机械部分——锁 / merge develop / delta 判定 /
// ts-typecheck / scoped 门 / 全量 suite / ff merge。happy-path 由 driver 机械驱动（人 2026-08-27 裁定①），
// 失败回退旧 fan-in-execute workflow 子代理兜底（语义兜底）。⛔ 本模块不做任何 LLM 判断、⛔ 不 spawn worker。
//
// 抽出的边界 = 区域本体 + 随区域一并迁入的三类符号（它们的唯一或主要消费者在区域内，若留在
// worker-driver.ts 则本模块必须反指它 ⇒ 值环；任务 AC4 明禁）：
//   ① 区域本体 —— 锁事件 / 步骤 trace / suite 日志与 runId / scoped-gate 缓存 / runMechanicalFanIn /
//      spawnMechanicalFanIn / mirrorMechanicalFanInSuiteState；
//   ② scoped 门 + doc-check 命令解析（resolveScopedGateCommand / scopedGateCommandFor /
//      resolveDocCheckCommand / docCheckCommandFor / readLoopFanInContract 及私有 shq /
//      readLoopSection / readLoopTestCommand / readLoopTestOutput）——
//      「本项目声明了什么能力」的单一真相源，fan-in 执行侧与 worker prompt 侧共用
//      （gap-driver-fanin-hardcoded-test-sh-third-party / gap-worker-premerge-scoped-gate-cache）；
//      ⛔ 判据是 `.quay/config.yml` 的显式声明，**不是任何文件是否存在**
//      （gap-repo-shape-inferred-from-test-sh-existence / GOAL-027 / AC-316）；
//   ③ kernel sibling 运行 argv 前缀（kernelSiblingArgv）与 worker 侧 scoped-gate 缓存写入签名
//      （scopedGateCacheWriteSignature，派生自 workerDriverSelfArgv）—— 机械 fan-in 的 suite / spawn 与
//      缓存写入两条路径共用同一入口（AC152 同族：⛔ 不各写一份 .ts/.js 回退）；
//   ④ ff-merge Core 模块加载（loadFfMergeModule）与仪器可用性摘要（instrumentSummary）—— 区域独占
//      （唯一消费者是 fan-in 的 step 6.9 仪器探针与 step 9 ff）。
//
// 反向依赖为零：本模块 ⛔ 不 import worker-driver.ts（否则即值环，任务 AC4）。worker-driver.ts 对本模块的
// 导出改 re-export，保持既有 test 文件的 import 面逐字不变（任务 AC2）；其中 worker-driver.ts 仍需【直接
// 调用】的少数符号（computeLandingState 之外的 runMechanicalFanIn / spawnMechanicalFanIn /
// scopedGateCacheWriteSignature / resolveScopedGateCommand / appendCompleteGateEvent / scopedGateKey /
// writeScopedGateCache / MechanicalFanInResult）另经普通 import 取——`export { … } from` 不建立本地绑定。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";
import {
  runAsync,
  resolveKernelSibling,
  resolveKernelScriptsDir,
  resolveKernelPluginRoot,
  resolveKernelShellSibling,
  resolveQuaySrcModule,
  ensureWorktreeNodeModules,
  snapshotQuayDirInto,
} from "./driver-runtime.ts";
import { spawnSuiteAndWait, acquireSuiteAdmissionPermit, type SuiteOutcome, type SuiteRunResult, type SuiteAdmissionPermit } from "./suite-driver.ts";
// gap-fan-in-failure-signature-empty-marker-absorbs-tap — the ONE failure-text normalizer, shared with
// the emitter (measure-suite-reporter.mjs). ⛔ 不在此处写第二份：marker 分支与 TAP 分支曾经各有一套
// （marker 剥前缀、TAP 留全文）⇒ 同一断言在两条解析路径上永不逐字相等，一个 develop 自带的红点被判成
// `changed-assertion`（生产：claudecodeui 2026-12-14 连续 6 轮）。同源归一化是这条缺陷的修法本体。
import { normalizeFailureText } from "./measure-suite-reporter.mjs";
import { suiteLockBase } from "./suite-lock-slots.ts";
// SPEC-goal-branch-2026-10-03 §4.6：goal 分支有【自己的】fan-in 锁（裁定⑥），锁文件名是派生量——
// `goal/<GOAL-NNN>` → `fan-in.goal-<GOAL>.lock`。goalIdFromBranchToken 是「该 token 是不是 goal 分支、
// 叫什么 GOAL」的单一实现（与 §4.8 身份检查同源，⛔ 不写第二份正则）。budget-model.ts 是 leaf（只
// import node 内建），无反向边。
import { goalIdFromBranchToken, goalBranchName, goalBranchRefExists } from "../../packages/quay/src/core/branch-model.ts";
// SPEC-goal-branch-2026-10-03 §4.7 (裁定⑫⑲⑳): the goal→develop merge executor is the worker-driver
// (DIR-131). The REQUEST/RESULT event shapes + the derived-pending reader live in Core (ONE definition,
// shared with `quay goal merge` and the tests); ⛔ this module never re-declares them.
import {
  GOAL_MERGE_RESULT_GATE,
  readGoalAcs,
  stalledGoalMerges,
  type GoalMergeRequest,
  type GoalMergeResult,
  type GoalMergeRetryState,
  type StalledGoalMerge,
} from "../../packages/quay/src/goal-merge.ts";
// `goals/*.md` 冲突的权威读数（landed 权威 + record-behind-branch）住在 goal-record-authority.ts ——
// goal-driver / meta-driver 与本文件的并入处置**共用同一实现**（⛔ 不在这里重写一份两侧比对）。
import {
  resolveGoalRecordConflictByDevelopAuthority,
  type GoalRecordConflictResolution,
} from "./goal-record-authority.ts";
// gate-script-base 是叶子（只 import node 内建）——⛔ 不成环。normalizeRel 供本文件的 suite 日志
// 失败行解析（自 worker-driver.ts 迁入，见该簇的注释）。
import { normalizeRel } from "./gate-script-base.ts";
// 第三方宿主的 task store CLI 解析（本任务的修法本体）：`resolveTaskCliEntry` 是**唯一**布局解析器
// （source checkout 的 `packages/quay-native/...` → kernel 旁的 `vendor/quay-native/dist/...`）。
// ⛔ 本文件不得再内联那份 repo 相对路径 —— 消费方工作区没有 `packages/` 树时它每次 spawn 都是
// MODULE_NOT_FOUND，而 `filing-failed` 不是终止条件 ⇒ 每轮重试、永远立不出（gap-develop-red-priority-
// filer-cli-unresolvable-in-consumer-host 的生产读数）。
import { resolveTaskCliEntry, taskCliCandidates } from "./routine-file-gate.ts";
import { splitAttributableFailures, type GlobalSurfaceTestDeclaration } from "./runner-red-parse.ts";
import { computeDocCheckFaceKey, readDocCheckCache, writeDocCheckCache, readGreenCache, writeGreenCache } from "./doc-check-cache.ts";
import type { GreenCacheEntry } from "./doc-check-cache.ts";
import { buildMirrorState, writeMirrorState, shouldSkipMirrorWrite, readCurrentState } from "./mirror-full-suite-state.ts";
import { defaultLaneCount, readLoadAvg, passedFileSet, extractNotEvaluatedChecker, extractFailClosedChecker, provisionSuiteHome, suiteHomeEnv, resolveSuiteHomePolicy, formatSuiteHomePolicyLine } from "./full-suite-runner.ts";
import type { NotEvaluatedChecker } from "./full-suite-runner-types.ts";
import { SUITE_LOG_NOT_RUN_PREFIX, SUITE_LOG_RUN_START_PREFIX, SUITE_LOG_INCOMPLETE_PREFIX, SUITE_LOG_PLAN_PREFIX } from "./full-suite-runner.ts";
import { buildPreVerifiedRoundRecord, appendPreVerifiedRound } from "./pre-verified-round-record.ts";
import { splitTaskFile, statusFromFrontmatter, patchStatusField, commitTaskFile } from "./task-ops.ts";
// 预构建 dist 清单里每个文件的散列 —— 单一实现在 `./sha256.ts`（例程 `semantic-dedup-scan` finding
// `sha256file-inline-x3`，runId `semantic-dedup-scan-1798717507069`：本文件曾自内联
// `createHash('sha256').update(fs.readFileSync(f)).digest('hex')`）。
import { sha256File } from "./sha256.ts";
// gap-fanin-validated-candidate-outside-global-lock: the LOCK-OUTSIDE verification record. The
// pre-landing gates + suite run against a candidate built from an explicitly recorded base SHA; the
// record is what the lock-inside CAS (ff-merge.ts) authorizes a landing from. ⛔ The ledger read side
// lives in ff-merge.ts — this module only WRITES its own candidate's record.
import { candidateLedgerPath, candidateRetryAfterInvalidation, readCandidateLedger, recordValidatedCandidate } from "../../packages/quay/src/fan-in/validated-candidate.ts";
// ADR-007's PER-MILESTONE predicate at the mechanical flip (gap-mechanical-fan-in-flip-bypasses-
// adr007-dark-axis-predicate) is now a REGISTERED pre-flip hook — see `./worker-fan-in-hooks.ts`.
// ⛔ Still NOT a second implementation: `classifyDarkAxisRecord` is Core's single judgment and
// `taskBodyOf` is the CLI's single frontmatter stripper, both reached by the hooks module from the
// very file the standalone CLI lives in, so the two faces cannot drift. The workspace switch
// `workspaceEnforcesDarkAxis` (lifecycle.ts) moved with it (same `gates.adr` declaration).
// The extension point itself: `import * as fanInHooks` — the namespace form is deliberate, so this
// file contains exactly ONE textual occurrence of the runner's name (the call site, AC4), not two
// (an import plus a call). Adding the next cross-cutting step touches NO line of this file.
import * as fanInHooks from "./worker-fan-in-hooks.ts";
// gap-task-status-events-contract-v1: the fan-in's FOUR status writes (ready→done, the done→ready
// "未落地" reset, the re-flip after it, and the goal-branch doc-face done) now emit the kernel's v1
// transition event. Before this task the fan-in wrote ZERO events — the largest measured coverage
// hole (139 ready→done transitions in the reading window, 0 events). ⛔ The writer is imported, never
// re-implemented here.
import { appendTaskStatusEvent, edgeKindFor, gitBlobSha } from "../../packages/quay/src/domain/task-transition.ts";
import { fetchTaskStatusAtRef } from "./task-schema.ts";
// worktree 销毁的唯一出口（unlock → remove → branch -D，三态可区分）：harness 锁定的 worktree 上单
// `--force` 必 exit 128，曾把已落地的轮次记成 exited-not-landed
// （gap-fan-in-cleanup-locked-worktree-falsifies-landed-round）。⛔ 不再在本文件手拼 worktree remove。
import { disposeWorktreeAsync } from "./worktree-disposal.ts";
// B2 (SPEC-goal-branch-2026-10-03 §5): the doc-face write path — main-checkout commit +
// propagateDocBranchToDevelop (ff-only + semantic fallback). Importing it (⛔ not re-implementing
// the push/semantic-fallback machinery) is safe for the import-graph ratchet: driver-filters.ts
// does not reach back to this module, so this is not an SCC edge.
import { propagateDocBranchToDevelop } from "./driver-filters.ts";
// ⛔ `import type`（编译期擦除）——运行期符号仍经 loadFfMergeModule 的动态 import 取（见其注释）；若改成
// 值 import，Core 源码树字面量就会以【静态边】进入本 kernel 的 bundle，而它必须仍由 coreSrcAliasPlugin
// 按同一处 specifier 内联。
import type { InstrumentProbe } from "../../packages/quay/src/fan-in/ff-merge.ts";

/** 单引号 shell 转义（第三方 test_command 需 `cd <worktree> && <test_command>` 在工作树内跑——worktree
 *  路径可能含空格/特殊字符，⛔ 不裸拼）。 */
function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** 读 <dir>/.quay/config.yml 的 `loop:` 映射（缺失/不可解析/非对象 ⇒ null）。本文件三个 loop 读面
 *  （test_command / test_output / fan-in 契约）共用这一处 YAML 读法，⛔ 不各写一份解析。⛔ 不依赖
 *  packages/quay/src/config.ts（第三方安装物可能无 packages/ 树）——直接 YAML 读，与 driver-config.ts
 *  同法。 */
function readLoopSection(dir: string): Record<string, unknown> | null {
  const file = path.join(dir, ".quay", "config.yml");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch {
    return null;
  }
  const loop = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).loop : undefined;
  return loop && typeof loop === "object" && !Array.isArray(loop) ? (loop as Record<string, unknown>) : null;
}

/** 读 <dir>/.quay/config.yml 的 loop.test_command（项目 quay-init --loop 写入的全量测试命令，如
 *  `node --test`）。缺失/不可解析/非字符串 ⇒ null。 */
function readLoopTestCommand(dir: string): string | null {
  const cmd = readLoopSection(dir)?.test_command;
  return typeof cmd === "string" && cmd.trim() ? cmd.trim() : null;
}

/** gap-verification-round-bound-to-quay-shaped-suite-entry AC5 — 读 <dir>/.quay/config.yml 的
 *  `loop.test_output`：目标项目【自己声明】的测试输出约定（{字段: 正则，恰好一个捕获组}，字段 ∈
 *  pass/fail/cancelled/tests）。quay 依声明从 suite 日志解析计数并落台账，⛔ 不把输出格式写死成 quay
 *  自己的 node:test/measure-reporter 形状（人 2026-09-12 裁定：「只让入口可配而输出解析仍写死，是换了
 *  一个位置的同一个病」）。
 *
 *  读面只做形状校验（值为非空字符串的已知字段；未知字段/非法类型丢弃）——正则能否编译/匹配由 writer
 *  侧 fail-closed 处理（不匹配 ⇒ 该字段缺席，⛔ 不伪造 0）。无有效声明 ⇒ null（调用方退回内建解析，
 *  本仓库形态零回归）。与 readLoopTestCommand 同一 YAML 读法（⛔ 不依赖 packages/quay/src/config.ts）。 */
export function readLoopTestOutput(dir: string): Record<string, string> | null {
  const decl = readLoopSection(dir)?.test_output;
  if (!decl || typeof decl !== "object" || Array.isArray(decl)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(decl as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim() !== "") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** 一个能力的声明状态——**三态可分**（硬规则 3b）：declared（读到有效值）/ absent（未声明）/
 *  invalid（声明了但读不懂，原文留在 raw 里供点名）。⛔ invalid 不得与 absent 同形：那会把「用户想跑
 *  但配置写错」静默降级成「这个项目没有该能力」——正是本缺陷的形态。 */
export type CapabilityDecl<T> =
  | { state: "declared"; value: T }
  | { state: "absent" }
  | { state: "invalid"; raw: string };

/** `.quay/config.yml` `loop:` 下**显式声明**的 fan-in 契约（GOAL-027 / AC-316 的读面）。
 *
 *  本模块此前按「worktree 里有没有 `scripts/test.sh`」推断「这是不是本仓库形态」——第三方项目只要按
 *  `loop.test_command` 的约定交付了自己的 `scripts/test.sh`，就被整体当成 quay 仓库，随后 scoped 门 /
 *  doc-check / suite 调度逐项对不上，而每一处对不上都表现为「读不出东西」而不是报错（硬规则 3b）。
 *  现在：**声明了 ⇒ 用；没声明 ⇒ 独立的「未提供」取值**；声明了但读不懂 ⇒ 第三态，fail-closed。
 *  ⛔ 判据不再是任何文件是否存在。 */
export interface LoopFanInContract {
  /** `suite_runner`: `quay-buckets`（经 full-suite-runner.ts 跑 bucket 协议）| `delegated`（用本项目自己的
   *  `loop.test_command` 跑全量）。未声明 ⇒ delegated 当且仅当 testCommand 有声明，否则无测试能力
   *  fail-closed。 */
  suiteRunner: CapabilityDecl<"quay-buckets" | "delegated">;
  /** `scoped_command`: scoped 门的 argv 模板（`{worktree}` / `{task}` 占位符）。未声明 ⇒ 该能力「未提供」。 */
  scopedCommand: CapabilityDecl<string[]>;
  /** `doc_check_command`: doc-check 的 argv 模板（`{worktree}` 占位符）。未声明 ⇒ 同上。 */
  docCheckCommand: CapabilityDecl<string[]>;
  /** `rerun_command`: **本轮重跑失败文件**的 argv 模板（`{worktree}` 占位符 + `{files}` 整元素占位符——
   *  该元素被失败文件列表**逐个替换**）。**项目声明**，产品代码不含任何项目知识（⛔ 不引入「按已知脆弱
   *  族分名单」的概念：那条路已于 2026-09-03 被人裁定取消）。未声明 ⇒ 该能力「未提供」（独立取值
   *  `no-rerun-command-declared`，重跑结果取 `rerun-not-evaluated`，⛔ 不与「重跑跑了且红」同形）。 */
  rerunCommand: CapabilityDecl<string[]>;
  /** `loop.test_command`：本项目声明的全量测试命令。未声明 ⇒ null。 */
  testCommand: string | null;
}

/** 读一个 argv 模板声明（逐元素非空字符串的**非空**列表 ⇒ declared；键缺席 / YAML null ⇒ absent；
 *  其它任何形状（字符串、空列表、数字元素…）⇒ invalid + 原文）。 */
function readArgvTemplate(loop: Record<string, unknown>, key: string): CapabilityDecl<string[]> {
  const raw = loop[key];
  if (raw === undefined || raw === null) return { state: "absent" };
  if (Array.isArray(raw) && raw.length > 0 && raw.every((a) => typeof a === "string" && a !== "")) {
    return { state: "declared", value: raw as string[] };
  }
  return { state: "invalid", raw: JSON.stringify(raw) };
}

/** 读 <dir>/.quay/config.yml `loop:` 里声明的 fan-in 契约。⛔ 本函数的判据【只有声明本身】——
 *  任何文件（`scripts/test.sh`、`plugin/`…）是否存在都不参与（本缺陷的根因）。 */
export function readLoopFanInContract(dir: string): LoopFanInContract {
  const loop = readLoopSection(dir) ?? {};
  const sr = loop["suite_runner"];
  let suiteRunner: CapabilityDecl<"quay-buckets" | "delegated">;
  if (sr === undefined || sr === null) suiteRunner = { state: "absent" };
  else if (sr === "quay-buckets" || sr === "delegated") suiteRunner = { state: "declared", value: sr };
  else suiteRunner = { state: "invalid", raw: JSON.stringify(sr) };
  return {
    suiteRunner,
    scopedCommand: readArgvTemplate(loop, "scoped_command"),
    docCheckCommand: readArgvTemplate(loop, "doc_check_command"),
    rerunCommand: readArgvTemplate(loop, "rerun_command"),
    testCommand: readLoopTestCommand(dir),
  };
}

/** argv 模板的占位符替换：`{worktree}` → argvDir、`{task}` → task。⛔ 逐元素整串替换——模板值是
 *  【argv 元素】，不经 shell 求值（占位符是路径，可能含空格/特殊字符，替换后仍是一个 argv 元素）。 */
function applyTemplate(argv: string[], vars: { worktree: string; task: string }): string[] {
  return argv.map((a) => a.split("{worktree}").join(vars.worktree).split("{task}").join(vars.task));
}

/** scoped-gate 命令的解析结果（gap-driver-fanin-hardcoded-test-sh-third-party）：
 *  - run   argv  — `loop.scoped_command` 声明的 argv 模板（占位符已替换）。本仓库声明的是
 *                 `bash {worktree}/scripts/test.sh --for-task {task} --allow-thin`（与迁移前逐字一致）。
 *  - skip        — 未声明 ⇒ 该项目没有 scoped 能力，fan-in 跳过 scoped 门直接进全量 suite 步骤
 *                 （可区分取值 no-scoped-command-declared，⛔ 不与「scoped 门跑了且失败」同形）。
 *  - fail        — 声明了但读不懂 ⇒ **fail-closed**（⛔ 不得静默当成 skip：那是 fail-open，硬规则 3b）。
 *  argvDir 用于替换 `{worktree}`、capabilityDir 用于读声明（execution 侧二者都 = worktree；prompt 侧
 *  capabilityDir = root、argvDir = 占位符 worktree 路径——同一 repo 二者同形，因 .quay/config.yml 随
 *  worktree 铺出）。 */
export type ScopedGateResolution =
  | { kind: "run"; argv: string[] }
  | { kind: "skip"; reason: string }
  | { kind: "fail"; reason: string };

/** 解析 scoped-gate 命令（单一真相源，fan-in 执行侧与 worker prompt 侧共用——⛔ 两处不得出现两套
 *  标准）。 */
export function resolveScopedGateCommand(task: string, capabilityDir: string, argvDir: string): ScopedGateResolution {
  const decl = readLoopFanInContract(capabilityDir).scopedCommand;
  if (decl.state === "declared") {
    return { kind: "run", argv: applyTemplate(decl.value, { worktree: argvDir, task }) };
  }
  if (decl.state === "invalid") {
    return {
      kind: "fail",
      reason: `scoped-command-declaration-unreadable: loop.scoped_command = ${decl.raw}（须是非空字符串列表；⛔ 不静默跳过该门）`,
    };
  }
  return { kind: "skip", reason: "no-scoped-command-declared" };
}

/** 机械 fan-in 的 scoped 门缺省命令（gap-worker-premerge-scoped-gate-cache 抽成单一真相源）：
 *  `loop.scoped_command` 声明的 argv；未声明 ⇒ null（fan-in 跳过 scoped 门）。⛔ 不再是按
 *  `<worktree>/scripts/test.sh` 是否存在推断（本缺陷）；声明读不懂 ⇒ 也返回 null，由
 *  `resolveScopedGateCommand`（fan-in 与 worker prompt 实际用的三态入口）报 fail。 */
export function scopedGateCommandFor(task: string, worktree: string): string[] | null {
  const r = resolveScopedGateCommand(task, worktree, worktree);
  return r.kind === "run" ? r.argv : null;
}

/** doc-check 命名的三态解析（fan-in 的 doc-check 步用这个，⛔ 不是 `docCheckCommandFor`——后者是面向
 *  「命令构造」的简化读面，把 invalid 与 absent 都折成 null）。 */
export function resolveDocCheckCommand(capabilityDir: string, argvDir: string): ScopedGateResolution {
  const decl = readLoopFanInContract(capabilityDir).docCheckCommand;
  if (decl.state === "declared") {
    return { kind: "run", argv: applyTemplate(decl.value, { worktree: argvDir, task: "" }) };
  }
  if (decl.state === "invalid") {
    return {
      kind: "fail",
      reason: `doc-check-command-declaration-unreadable: loop.doc_check_command = ${decl.raw}（须是非空字符串列表；⛔ 不静默跳过 doc-check）`,
    };
  }
  return { kind: "skip", reason: "no-doc-check-command-declared" };
}

/** 机械 fan-in 的 doc-check 缺省命令（gap-driver-fanin-hardcoded-test-sh-third-party）：`loop.doc_check_command`
 *  声明的 argv（占位符已替换）；未声明 **或读不懂** ⇒ null。⛔ 按文件是否存在推断（本缺陷）已删除。
 *  ⚠️ 三态判定（invalid ≠ absent）由 `resolveDocCheckCommand` 提供，fan-in 用后者。 */
export function docCheckCommandFor(worktree: string): string[] | null {
  const r = resolveDocCheckCommand(worktree, worktree);
  return r.kind === "run" ? r.argv : null;
}

/** argv 模板的**文件列表**占位符替换：与 applyTemplate 同法（逐元素整串替换，⛔ 不经 shell 求值），
 *  但 `{files}` 是**整元素**占位符——那个 argv 元素被失败文件列表**逐个替换**（splice），而不是拼成
 *  一个字符串（argv 元素即一个路径；拼串会把路径切碎——那是注入面）。⛔ 嵌在字符串里的 `{files}`
 *  （如 `--files={files}`）**不**展开：形状歧义会被静默当成字面量，故本模板不定义该形态。其余元素
 *  走 `{worktree}` 替换。 */
function applyFileTemplate(argv: string[], vars: { worktree: string; files: string[] }): string[] {
  const out: string[] = [];
  for (const a of argv) {
    if (a === "{files}") out.push(...vars.files);
    else out.push(a.split("{worktree}").join(vars.worktree));
  }
  return out;
}

/** 本轮重跑命令的解析（gap-fan-in-suite-red-no-in-round-rerun-of-red-files）。⛔ 与 `ScopedGateResolution`
 *  分开：重跑**没有** fail-closed 的门语义——`not-evaluated` 是【如实】的取值（「这个项目没声明怎么按
 *  文件重跑」不是错误），调用方据此写 `rerun-not-evaluated` 并要求【suite 仍红】（⛔ 不放行）。
 *  `invalid`（声明了但读不懂）与 `absent` 在这里都落 not-evaluated，但 reason token 不同——硬规则 3b：
 *  两者的成因必须在记录上可分。 */
export function resolveRerunCommand(
  capabilityDir: string,
  argvDir: string,
  files: string[],
): { kind: "run"; argv: string[] } | { kind: "not-evaluated"; reason: string } {
  const decl = readLoopFanInContract(capabilityDir).rerunCommand;
  if (decl.state === "declared") return { kind: "run", argv: applyFileTemplate(decl.value, { worktree: argvDir, files }) };
  if (decl.state === "invalid") {
    return {
      kind: "not-evaluated",
      reason: `rerun-command-declaration-unreadable: loop.rerun_command = ${decl.raw}（须是非空字符串列表；⛔ 不静默当成「没声明」）`,
    };
  }
  return { kind: "not-evaluated", reason: "no-rerun-command-declared" };
}

/** fan-in 的 delta 判定「没判出来」哨兵：分类器非零退出（它没能给出结论）⇒ 本轮 fail-closed 跑全量
 *  suite（硬规则 3b：判不出 ≠ 不需要）。⛔ 它不是「delta 是 code」的同义词——两者的后果相同（都跑
 *  suite），但只有前者是【判决】；日志的 reason 必须能把二者分开。 */
export const CLASSIFY_FAILED = "__CLASSIFY_FAILED__";

/** 把一次 `--classify-delta` 调用映射成 fan-in 的三态 code_delta 取值（【单一定义点】——step 4 与
 *  其 4b「develop 前进面复用」判定共用，⛔ 两处不得各写一份三元式，硬规则 5b）：
 *    ""                分类器给出了结论，且 delta 全落 doc/inert 面 ⇒ 跳过全量 suite；
 *    "<path>…"         分类器给出了结论，且有 code 面 ⇒ 跑全量 suite；
 *    CLASSIFY_FAILED   分类器【没给出结论】（非零退出）⇒ 跑全量 suite（fail-closed）。
 *  第三方 worktree 过去必然落到第三者（分类器 `--root <worktree>` 找不到 quay 的检查注册表 ⇒ exit 2，
 *  生产读数：claudecodeui 177 次 delta 判定中 11 次）——分类器现在自带「声明的 loop.doc_surfaces →
 *  保守缺省」兜底，第三方也走前两者（gap-fan-in-delta-classify-declared-doc-surfaces）。 */
export function classifyDeltaOutcome(ok: boolean, stdout: string): string {
  return ok ? String(stdout ?? "").trim() : CLASSIFY_FAILED;
}

/** 解析本 kernel 的一个 shell sibling（.sh）—— 实现已上收 `driver-runtime.resolveKernelShellSibling`
 *  （单一入口，⛔ 不各写一份 basename==="dist" 上跳逻辑）。本文件经 import 消费，⛔ 不再本地复制一份。
 *  gap-promotion-driver-ready-pool-check-path-third-party：第三方项目无 plugin/scripts/，.sh 以 loose
 *  形态随包住在 scripts/ 而非 dist/。缺 ⇒ null（调用方 fail-closed）。 */

/** 解析一个 kernel sibling 脚本到运行 argv 前缀（不含 "node" 可执行名）：原始 .ts ⇒
 *  ["--experimental-strip-types", <path>]；bundled dist/*.js ⇒ [<path>]（不带 flag）。两者都不在 ⇒
 *  ["--experimental-strip-types", <resolveKernelScriptsDir()>/<name>]（spawn 时 fail-closed）。
 *  resolveKernelSibling 单一真相源（⛔ 各 spawn 点不再各自重写 .ts/.js 回退——同
 *  defaultPromotionCheckArgv 手法）。 */
function kernelSiblingArgv(name: string): string[] {
  const sibling = resolveKernelSibling(name);
  return sibling
    ? (sibling.stripTypes ? ["--experimental-strip-types", sibling.path] : [sibling.path])
    : ["--experimental-strip-types", path.join(resolveKernelScriptsDir(), name)];
}

/** worker-driver 自入口的 spawn 前缀（"node" + kernelSiblingArgv("worker-driver.ts")）。锚在本 kernel
 *  安装位置（⛔ 非 root）：原始 .ts（dev tree，带 flag）或 bundled dist/worker-driver.js（installed，
 *  不带 flag）。两者都不在 ⇒ 回退 kernelScriptsDir 下的 .ts（运行期 fail-closed）。 */
function workerDriverSelfArgv(): string[] {
  return ["node", ...kernelSiblingArgv("worker-driver.ts")];
}

/** The two ff-merge.ts (Core `packages/quay/src/fan-in/ff-merge.ts`) symbols this kernel consumes:
 *  the 持锁段 ff itself, and the instrument probe (gap-fan-in-instrument-availability-self-check).
 *  ⛔ Declared structurally rather than `import type`d so the ONE runtime specifier below stays the
 *  only place the Core source-tree layout is named — and so the two consumers cannot end up loaded
 *  from different module instances. */
interface FfMergeModule {
  ffMerge: (o: {
    task: string; root: string; mergeTarget: string; runId: string; attemptKey: string;
    worktree: string; suiteCapture: string; suiteState: string; lockWaitSecs: number;
    token: string; scriptsDir: string;
  }) => Promise<{ code: number; stdout: string; stderr: string; landedSha: string | null }>;
  probeInstruments: (root: string, scriptsDir?: string | null) => InstrumentProbe;
}

/** Load the ff-merge Core module — ONE resolution shared by BOTH its consumers (the step-9 ff and the
 *  pre-suite instrument probe). ⛔ A second copy of this specifier would let the `opts.ffMergeModule`
 *  test seam be honoured by one consumer and silently ignored by the other (the probe would then read
 *  the repo's real module while the ff read the fixture's) — hard rule 5b shape, same file, same class.
 *
 *  gap-resolve-kernel-src-module-strip-types-node-modules: production goes through the static-literal
 *  dynamic import (source-tree-relative resolution; the SHIPPED bundle inlines it via
 *  coreSrcAliasPlugin); the `opts.ffMergeModule` seam is kept for hermetic test repos whose worktree
 *  carries no `packages/quay/src`. */
async function loadFfMergeModule(override?: string): Promise<FfMergeModule> {
  const mod = override
    ? await import(/* @vite-ignore */ pathToFileURL(override).href)
    : await import("../../packages/quay/src/fan-in/ff-merge.ts");
  return mod as unknown as FfMergeModule;
}

/** Both instruments reduced to one readable line for a trace `reason` (⛔ every value here is the
 *  reading's own — no re-classification: `evaluated=false` prints as NOT-evaluated, never as ok). */
function instrumentSummary(p: InstrumentProbe): string {
  const one = (k: string, r: { evaluated: boolean; detail: string }): string =>
    `${k}=${r.evaluated ? "available" : "NOT-evaluated"}(${r.detail})`;
  return `${one("classifier", p.classifier)}; ${one("reaper", p.reaper)}`;
}

/** worker-driver 自入口的可执行前缀（"node" + 本 kernel 安装位置的 worker-driver 解析）——单一真相源：
 *  worker 侧 `--verify-run` / `--verify-rerun` 的 prompt 子句（gap-worker-verify-condenser）与下面的
 *  scoped-gate-cache 签名共用同一个入口，⛔ 两处各写一份 `node …worker-driver.ts` 会漂移（一条改成
 *  `--no-warnings` 或改成 dist/*.js，另一条不跟进 ⇒ prompt 里出现两个不一致的入口）。 */
export function workerDriverSelfInvocation(): string {
  return workerDriverSelfArgv().join(" ");
}

/** worker 侧 scoped-gate 缓存写入 CLI 签名（gap-worker-premerge-scoped-gate-cache 阶段 a）：worker 在
 *  退出前跑绿 scoped 门后，用这条命令机械写入 (task, developSha, pass) 缓存（⛔ 不靠 agent 手写 JSON）。
 *  developSha 用 `git -C <worktree> rev-parse develop`（worker 已 merge develop ⇒ develop 即其验证过的 tip）。
 *  入口经 workerDriverSelfArgv 锚在本 kernel 安装位置（⛔ 非 root/plugin/scripts/worker-driver.ts）。
 *  ⛔ 经 export 暴露给 worker-driver.ts 的 preMergeNote（它的唯一区域外消费者）——但【不】在
 *  worker-driver.ts 的 re-export 面上（消费方是 prompt 构建，不是旧 import 面的测试），故 AC2 的导出面
 *  逐字不变仍成立。 */
export function scopedGateCacheWriteSignature(task: string, root: string, worktree: string): string {
  return `${workerDriverSelfInvocation()} --write-scoped-gate-cache --task ${task} --develop-sha "$(git -C ${worktree} rev-parse develop)" --root ${root}`;
}

// ── 机械 fan-in（gap-fan-in-driver-mechanical-orchestration / SPEC 2026-08-27）────────────────────
// 取消 fan-in-execute.js workflow 子代理串行跑机械步骤（每条命令间 ~3-5min 模型延迟把 ~10min 机械活
// 撑到 ~30min + 30min watchdog 强制释放），改由 driver 机械驱动 fan-in 的机械部分
// （锁/merge/delta/typecheck/scoped门/suite/ff）。happy-path 先做（人 2026-08-27 裁定①）：driver 跑通
// 「无失败 fan-in」，失败回退旧 workflow 子代理兜底。四判据：
//   AC1 锁时长塌缩——driver 持锁整段 merge→suite→ff，机械时长（非 30min 模型恒值）；
//   AC2 锁罩住 suite——release 不早于 suite 结束（driver 在 spawnSuiteAndWait 返回后才 release）；
//   AC3 无 detach——suite 是 driver 子进程（spawn+wait，ppid 指向 driver，⛔ setsid+&+disown 孤儿）；
//   AC4 ff-race 归零——锁罩住 merge→suite→ff 整段 ⇒ develop 在持锁期间不前进。

/** 一次机械 fan-in 的选项（suite 命令/锁路径/日志/静默阈值是测试缝）。 */
export interface MechanicalFanInOptions {
  task: string;
  worktree: string;
  root: string;
  runId: string;
  /** per-suite runId 覆盖（测试缝）。缺省 = newMechanicalSuiteRunId(task)（`mfi-<task>-<epoch-ms>-<rand>`，
   *  每次 fan-in 唯一）。它是【suite 身份】——传给 runner --run-id 并贯穿 full-suite-state /
   *  suite-load-<runId>.jsonl / verification-round 记录，⛔ 不是 runId（那个是 fan-in 过程身份，锁/日志/ff
   *  用它）。gap-mechanical-fan-in-per-suite-runid-unified。 */
  perSuiteRunId?: string;
  mergeTarget?: string;
  /** suite 命令（测试缝）；缺省 = defaultMechanicalSuiteCommand（本仓库 node full-suite-runner.ts
   *  --buckets <task> --root <worktree> --state-dir <root>/.quay --runner inner --log-file
   *  <suiteLogFile>；第三方项目无 scripts/test.sh ⇒ bash -c "cd <worktree> && <loop.test_command>"）。
   *  gap-fan-in-red-bucket-run-not-recorded：机械路径不再跑平行 `bash scripts/test.sh --buckets`
   *  （绕开 verification-round 唯一 writer），改走正确的 runner——green+red 桶轮次都入
   *  verification-round.jsonl（state=red 记录可见）。 */
  suiteCommand?: string[];
  /** suite 单飞槽 base（测试缝）；缺省 = suiteLockBase(root)。 */
  slotBase?: string;
  /** suite-slot-lib.sh 路径（测试缝）；缺省 = <root>/plugin/scripts/suite-slot-lib.sh。 */
  slotLib?: string;
  /** 静默看门狗阈值（测试缝）。 */
  silenceMs?: number;
  /** suite 日志（静默看门狗盯的）；缺省 .quay/fan-in-suite-<task>~<runId>~<attempt>.log（durable，⛔ 不再
   *  /tmp；attempt 唯一后缀 ⇒ 同一 runId 内多次 suite 互不覆盖，gap-fan-in-suite-log-same-runid-overwrite）。 */
  suiteLogFile?: string | null;
  /** suite capture（ff 闸读的证书）；缺省 /tmp/fan-in-suite-<task>.env。 */
  suiteCapture?: string;
  /** 强制跑 suite（跳过 doc-only 判定；测试缝）。 */
  forceSuite?: boolean;
  /** scoped 门命令（测试缝）；缺省 = scopedGateCommandFor(task, worktree)（本仓库 test.sh --for-task；
   *  第三方退化为 loop.test_command；两者皆无 ⇒ null 跳过 scoped 门）。 */
  scopedGateCommand?: string[];
  /** doc 检查命令（测试缝）；缺省 = docCheckCommandFor(worktree)（本仓库 test.sh --static-checks-doc；
   *  第三方无该文件 ⇒ null 跳过 doc-check）。 */
  docCheckCommand?: string[];
  /** doc-check 缓存文件（测试缝）；缺省 = <root>/.quay/doc-check-cache.json（gitignored 运行时缓存，
   *  gap-fan-in-doc-check-cache）。doc 面未变时命中缓存跳过 doc-check（~0s），变化失效重跑。 */
  docCheckCacheFile?: string;
  /** scoped-gate 缓存文件（测试缝）；缺省 = <root>/.quay/scoped-gate-cache.json（运行时缓存，
   *  gap-worker-premerge-scoped-gate-cache）。worker 退出前写 (task, developSha, pass)；锁内 merge 到的
   *  develop tip 与之一致时跳过 scoped-gate（可证明冗余），否则照跑（fail-closed）。 */
  scopedGateCacheFile?: string;
  /** fan-in 编排脚本目录（测试缝）；缺省 = <worktree>/plugin/scripts（自举：本分支的编排脚本自验）。 */
  scriptsDir?: string;
  /** dead-set 裸文件名自检命令（测试缝，gap-worker-premerge-dead-set-check）；缺省 =
   *  gateArgv("registry-bare-filename-scan.ts")。给了它 ⇒ 无条件跑（⛔ 不再按 worktree 是否 quay 形态
   *  跳过：显式给了命令就是「该判」的声明）。 */
  deadSetCheckCommand?: string[];
  /** ff-merge TS 模块路径（测试缝，hermetic 仓库 worktree 无 packages/quay/src ⇒ 测试显式传 FF_MERGE_MODULE）；
   *  生产不传 ⇒ 走静态字面量动态 import "packages/quay/src/fan-in/ff-merge.ts"（源树相对解析；shipped
   *  bundle 由 coreSrcAliasPlugin 内联——gap-resolve-kernel-src-module-strip-types-node-modules）。 */
  ffMergeModule?: string;
  /** 权威 suite 状态载体 full-suite-state.json 的路径（D7 测试缝）；缺省 = <root>/.quay/full-suite-state.json。 */
  suiteStateFile?: string;
  /** 本轮重跑命令（测试缝）；缺省 = resolveRerunCommand(worktree, worktree, <失败文件>)（读
   *  `<worktree>/.quay/config.yml` 的 `loop.rerun_command`，`{files}` 整元素被文件列表 splice）。 */
  rerunCommand?: string[];
  /** **基线侧**重跑命令（测试缝）；缺省 = `rerunCommand`（生产上两者同源，都是那条声明的
   *  `loop.rerun_command`）。存在的理由：`gap-develop-red-set-writer` 的「基线全绿 ⇒ 评估过、零红」
   *  这条读数只有在「本轮重跑仍红、基线重跑全绿」时才产生——生产上这两个读数由同一命令给出时不可
   *  同轮出现，⛔ 没有这个缝就没有任何真跑过它的测试（硬规则 4 推论三：夹具能产出 ≠ 机制会产出）。 */
  baselineRerunCommand?: string[];
  /** 重跑子进程的墙钟上限（测试缝）；缺省 RERUN_TIMEOUT_MS。⛔ 被中止 ⇒ rerun-not-evaluated（不放行）。 */
  rerunTimeoutMs?: number;
  /** 既存红 A/B 的基线树临时 worktree 路径（测试缝）；缺省 = `<dirname(worktree)>/.baseline-red-<task>-<runId>`。 */
  baselineWorktree?: string;
  /** 基线树 provisioning 命令（测试缝）。`undefined` ⇒ 缺省（`bash <kernel>/dispatch-worktree-setup.sh <baselineDir> --root <root>`）；
   *  `null` ⇒ **跳过**（hermetic 夹具的基线树自带 `scripts/test.sh`，不需 node_modules symlink/config 拷贝）；
   *  显式数组 ⇒ 用它。⛔ best-effort：provisioning 失败不致命（随后的重跑跑不起来 ⇒ 未评估 ⇒ 维持硬红）。 */
  baselineProvisionCommand?: string[] | null;
  /** dark-axis 步读的任务文件（测试缝）；缺省 = `<worktree>/tasks/<task>.md`。
   *  只为让 hermetic 夹具能到达 NOT-EVALUATED 分支（AC2）：该分支要求「文件读不出来」而 ac-gate
   *  仍能过——同一文件同时满足两者在生产上不成立，故须显式指向。⛔ 生产不传。 */
  darkAxisTaskFile?: string;
}

/** 机械 fan-in 单步失败的【结构化 verdict】（D6）：⛔ 不再是 `(stderr||stdout).trim()` 裸流。
 *  step = 失败步骤、verdict = 该步判定（恒 "failed"，与 outcome=red 同向）、exitCode = 子进程退出码、
 *  summary = 去噪后的可读失败摘要（能定位「哪个测试失败」）、logFile = 裸流 dump 路径（记录留指针，
 *  ⛔ 不把裸流塞进 reason）。logFile=null 仅当该步无裸流（如 flip-done 的 reason 已结构化）。 */
export interface MechanicalFanInStepVerdict {
  step: string;
  verdict: "failed";
  exitCode: number | null;
  summary: string;
  logFile: string | null;
}

/** 本轮重跑的三态结果（gap-fan-in-suite-red-no-in-round-rerun-of-red-files，硬规则 3b）。
 *  ⛔ 三态不得压平：`rerun-green`（点名文件全绿 ⇒ 按绿继续落地）/ `rerun-red`（仍红 ⇒ 维持 red）/
 *  `rerun-not-evaluated`（没有可用的重跑命令 / 解析不出文件 / 重跑自身被 watchdog 中止）。 */
export type RerunState = "rerun-green" | "rerun-red" | "rerun-not-evaluated";

/** 本轮重跑的读数（落进 mechanical_fan_in.rerun）。 */
export interface RerunReading {
  state: RerunState;
  /** `rerun-not-evaluated` 的成因 token（该态时非空；green/red 时 null）。⛔ 不与「跑了且绿/红」同形。 */
  reason: string | null;
  /** 本次重跑点名的失败文件（green/red 时非空；not-evaluated 时为空）。 */
  files: string[];
  /** 重跑子进程退出码（被 watchdog 中止 / 未跑 ⇒ null）。 */
  exitCode: number | null;
  /** 重跑结束 epoch（秒）；未跑 ⇒ null。 */
  finishedEpoch: number | null;
  /** 重跑输出的落盘文件名（`.quay/` 下的 basename；未跑/写失败 ⇒ null）。 */
  log: string | null;
}

/** 机械 fan-in 的结局词表（三态，⛔ 不压平——硬规则 3b）。
 *
 *  · `landed` —— **本次** fan-in 自己完成了 flip + ff（旧路径，逐字不变）；
 *  · `landed-already` —— 持锁后复核发现 worktree 已不在、且 `<mergeTarget>` 上该任务 status=done：
 *    **同一个任务的另一次 fan-in 已经把这件事做完了**（赢家在锁等待期间 flip/ff/cleanup）。本进程
 *    什么都没落地，只是复核出「已落地」——⛔ 不折叠成 `landed`（那会让「谁落的」与「落了没」同形）；
 *    `landedSha` = 复核时刻的 `<mergeTarget>` tip（落地提交必在其祖先里）；
 *  · `red` —— 机械步失败（`step` / `verdict` 点名失败步）；
 *  · `worktree-absent` 是 `red` 下的一个**具名 step**（不是 outcome 取值）：worktree 已不在而任务在
 *    `<mergeTarget>` 上**不是** done（或状态读不出）⇒ 没落地、也没法验证 ⇒ 红步，reason 点名路径与
 *    状态。⛔ 它与 `landed-already` 互斥（判据见 runMechanicalFanIn 的 2a 复核）。
 *
 *  「是否已落地」的消费者一律走 {@link isLandedFanInOutcome}，⛔ 不再各写一份 `=== "landed"`。 */
export type MechanicalFanInOutcome = "landed" | "landed-already" | "red";

/** `outcome` 是否表示「任务已在 mergeTarget 上落地」（`landed` 与 `landed-already` 都是）。
 *  ⛔ 这不是把两者折叠成同义词——取值本身仍然可区分；本谓词只回答调用方的**布尔问题**
 *  （落地判定 / 出口码），而载体上写下的永远是原始取值。 */
export function isLandedFanInOutcome(outcome: unknown): boolean {
  return outcome === "landed" || outcome === "landed-already";
}

/** 机械 fan-in 的结果。not-evaluated 由调用方按「未落地」处理（硬规则 3b）。
 *  单步失败的富结构在 `verdict`（step/reason 是其投影，保持旧读面）。 */
export interface MechanicalFanInResult {
  outcome: MechanicalFanInOutcome;
  /** 结构化 per-step verdict（outcome=red 时非 null；landed 时 null）。 */
  verdict: MechanicalFanInStepVerdict | null;
  /** 失败步骤名（= verdict.step；outcome=red 时非空，landed 时 null）。 */
  step: string | null;
  /** 失败原因（= verdict.summary，去噪后的摘要；outcome=red 时非空）。 */
  reason: string | null;
  /** fan-in 锁持有时长（release epoch - acquire epoch，秒；读自 fan-in-lock-events）。 */
  lockHoldSecs: number | null;
  /** 锁 acquire / release 的 epoch（秒）——AC2 判据（release ≥ suite 结束）的输入。 */
  lockAcquireEpoch: number | null;
  lockReleaseEpoch: number | null;
  /** suite 结束时刻（epoch 秒，仅真跑 suite 时非 null）。 */
  suiteFinishedEpoch: number | null;
  /** suite 三态 outcome（真跑时非 null）。 */
  suiteOutcome: SuiteOutcome | null;
  /** gap-suite-refusal-counts-as-retryable-red — 拒绝轮的结构化读数，与 `suiteOutcome` 并列。
   *  **对象** = runner 的 `SUITE-NOT-RUN` 标记行（本轮**一条测试也没跑**）；
   *  **null** = suite 真跑过（不适用）；**缺键** = 不是 suite 步的失败（不适用）。
   *  `branch: null` 是第三态：拒绝行**存在**但分支名读不出 ⇒ 下游必须 fail-closed（⛔ 不得与
   *  「已豁免」同形，硬规则 3b）——判定方 `judgeRetryExemption` 据此仍按 own-defect-counted 记账。 */
  refused?: { branch: string | null; line: string } | null;
  /** suite 子进程 pid（AC3 判据输入——ppid 指向 driver）。 */
  suitePid: number | null;
  /** 落地 sha（develop 被 ff 到的 tip；landed 时非 null）。 */
  landedSha: string | null;
  /** fan-in 过程日志文件名（`.quay/fan-in-<task>-<runId>.log` 的 basename——web 链接据此构造，
   *  ⛔ 不重算 sanitize，单一真相源）。red/landed 两态都非 null。 */
  fanInLog: string | null;
  /** suite 日志文件名（`.quay/fan-in-suite-<task>~<runId>~<attempt>.log` 的 basename——web 链接 / 续做
   *  prompt / needs-human 注记据此构造绝对路径，⛔ 不靠命名约定猜）。red ∧ step=suite 时非 null（suite
   *  真因落该文件——183KB 真因只能靠命名约定猜的病根）；其它步骤 / landed 时 null。 */
  suiteLog: string | null;
  /** 仪器可用性读数（gap-fan-in-instrument-availability-self-check）：本次 fan-in 进 suite 之前探到的
   *  分类器 / reaper 读数，**只记录、不拦截**（⛔ 不参与任何控制流，见 ff-merge.ts probeInstruments 上方
   *  的裁定与理由）。`null` = 本次 fan-in 在探针之前就失败了（**未评估**，⛔ 与「探过且可用」不同形——
   *  硬规则 3b）；对象内部各自的 `evaluated:false` 才是「探过、判不出」。 */
  instruments?: InstrumentProbe | null;
  /** 受测的**合并树** SHA（worktree 在 merge 之后的 HEAD；suite 跑过时非 null）。取证缺口
   *  （gap-fan-in-suite-red-no-in-round-rerun-of-red-files）：旧 outcome 不记它，任务分支落地即删 ⇒
   *  「同一棵树上红转绿」事后无法证明。 */
  mergeTreeSha: string | null;
  /** 受测当时的 **develop SHA**（mergeTarget tip，ff 之前）——与 mergeTreeSha 配对，说明这棵树是
   *  对哪个基线跑的。取不到 ⇒ null（⛔ 不伪造成 mergeTreeSha 的别名）。 */
  developSha: string | null;
  /** suite 日志点名的失败测试文件读数；`null` = suite 从未红（**不适用**，⛔ 不是「未评估」——
   *  未评估在 `evaluated:false` 上）。 */
  failedTestFiles: FailedTestFilesReading | null;
  /** gap-fan-in-static-check-failure-names-not-propagated — 静态门 fail-closed 的【具名】读数：失败
   *  checker 的名字与退出码（`STATIC_CHECK_FAILED: <name> exit=<rc>` 的投影）。**缺键** = 本轮的 suite
   *  红不是静态门红（不适用，硬规则 6：⛔ 不用空数组冒充「查过、没有」）。它与 `failedTestFiles` 同层
   *  ——两者是 suite 红的两条互斥来路（测试相位 / 静态相位）。 */
  failedCheckers?: FailedStaticChecker[];
  /** 本轮内重跑读数；`null` = suite 从未红（不适用）。suite 红 ⇒ 恒非 null（三态必有其一）。 */
  rerun: RerunReading | null;
  /** 既存红等价 A/B 读数（gap-fanin-suite-gate-no-baseline-equivalent-exception）。`null` = 本轮没有
   *  进 A/B（suite 绿 / 重跑转绿 / 在 A/B 之前就返回了）——**不适用**，⛔ 不是「未评估」（未评估在
   *  `verdict.kind === "not-evaluated"` 上）。 */
  baselineEquivalence?: BaselineEquivalenceReading | null;
}

/** 基线树的预构建读数（`gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist` AC3）。
 *  基线树也是 `scripts/test.sh` 的一条消费面：它同样只消费预构建 dist（`PREBUILT_DIST_MISSING` ⇒
 *  exit 3），所以「这一轮基线树拿到 dist 了吗、代价多少」必须是一条**读数**，不是隐含行为。
 *  ⛔ 两字段含义不同、⛔ 不合并：`prebuiltSource` 说【怎么拿到的】，`buildDistMs` 说【真构建的墙钟】。 */
export interface BaselinePrebuildReading {
  /** 真 build 的实测墙钟毫秒；`null` = 本次**没构建**（tree 缓存复用 / 该项目不适用），⛔ 不是 0。 */
  buildDistMs: number | null;
  /** 与任务侧 / `scripts/test.sh` preflight **同一套**词表（⛔ 不另造一个名字）。 */
  prebuiltSource: PrebuiltDistSource;
  /** 按 `HEAD^{tree}` 命中已有预构建（同一 tree 不重复构建）——`prebuiltSource === "tree-cache"` 的
   *  布尔投影，给「同一 tree 不重复构建」这条 AC 一个可直接 grep 的读法。 */
  treeKeyedReuse: boolean;
}

/** 既存红 A/B 的读数（落进 `mechanical_fan_in.baselineEquivalence`）。 */
export interface BaselineEquivalenceReading {
  /** 等价判定（三态）。 */
  verdict: BaselineEquivalenceVerdict;
  /** 基线树（detached worktree @ mergeTarget）路径；未起 / 已清理 ⇒ null。 */
  baselineWorktree: string | null;
  /** 基线重跑输出落盘 basename（`.quay/` 下）；未跑 / 写失败 ⇒ null。 */
  log: string | null;
  /** 本轮在 develop 基线树上得到的**读数**（`gap-develop-red-set-writer` 的输入；⛔ 本文件不落盘，
   *  由 driver 的 `--mechanical-fan-in` 入口消费）。
   *  **三态**（`gap-develop-red-set-empty-conflates-clean-with-not-evaluated`）：
   *    · `{state:"evaluated", …}` —— 一次**完整**的基线评估，`points` / `evaluatedFiles` 有效；
   *    · `{state:"not-evaluated", reasonKind, reason}` —— 进了 A/B 但**没读成**（OOM / 不完整 /
   *      watchdog / 声明缺失 …），成因闭集在 `reasonKind`；⛔ 它**没有** `points` 字段，所以在**类型上**
   *      就不可能被读成「develop 上没有红」；
   *    · `null` —— 这一轮**根本没进 A/B**（不适用）。⛔ 与 `not-evaluated` 不同形。
   *  ⚠️ 旧实现把后两者都压成 `null` ⇒ 载体这一轮不动 ⇒ 旧的 `reds: []` 继续说「develop 干净」。 */
  developRedObservation?: DevelopRedReading | null;
  /** 基线树的预构建读数（AC3）。`null` = 这一轮**没走到**预构建（没起基线树 / 在预构建之前就返回），
   *  ⛔ 与「构建过」不同形（硬规则 3b）。 */
  prebuild?: BaselinePrebuildReading | null;
  /** gap-ac8-production-surface-billed-per-task — 被归类为**全局生产面读数**（不是本任务可归因红）的失败签名。
   *  `null` = 本任务 delta 读不出来 / 这一轮没走到 A/B（⛔ 与「评估过、零全局红」不同形：后者是 `[]`）。
   *  它们**不参与** verdict（`signature` / `added` 只由 attributable 集合产生）。 */
  globalSurface?: FailureSignature[] | null;
  /** 与 `globalSurface` 同序的注册表声明（trace/诊断用，⛔ 不参与判定）。 */
  globalSurfaceDeclarations?: GlobalSurfaceTestDeclaration[] | null;
}

/** runAsync 的结果收窄为「成/败 + 输出」，机械 fan-in 各步骤的共用判定（⛔ 不各写一遍 status!==0）。 */
interface MechShResult {
  ok: boolean;
  status: number | null;
  stdout: string;
  stderr: string;
  error: Error | null;
}

/** 机械 fan-in 步骤的进程组 spawn（gap-fan-in-subprocess-hang-timeout-recovery AC2/AC4）：detached:true
 *  （子进程成进程组组长）+ timeout 到期 SIGKILL 整组。⛔ runAsync 的 timeout 只 SIGKILL 直接子进程——
 *  孙进程（继承 stdout/stderr 管道 + 可能继承 flock FD）持管道写端存活 ⇒ close 永不触发、锁泄漏；
 *  本函数组 kill 整棵进程树，且显式 resolve 不依赖 close 事件（孙进程持管道不阻塞返回，硬规则 4b）。
 *  永不 throw；恒捕获 stdout+stderr（combinedOutput 需两流合并去噪，⛔ 不丢任一流的失败签名）。 */
export async function mechSh(argv: string[], timeoutMs = 120_000, env?: Record<string, string>): Promise<MechShResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      // `env` = 覆写几个键，其余**继承**（⛔ 不是替换整个环境：重跑仍需 PATH/HOME 之外的注入）。
      child = spawn(argv[0], argv.slice(1), {
        stdio: ["ignore", "pipe", "pipe"], detached: true,
        ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
      });
    } catch (e) {
      resolve({ ok: false, status: null, stdout: "", stderr: "", error: e as Error });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (status: number | null, error: Error | null): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ ok: status === 0, status, stdout, stderr, error });
    };
    if (Number.isFinite(timeoutMs)) {
      timer = setTimeout(() => {
        // ⛔ 组 kill（-pid）：只 child.kill 会留孙进程持管道/锁。detached:true ⇒ 子进程是组长 ⇒ -pid 命中整组。
        try {
          if (child.pid) process.kill(-child.pid, "SIGKILL");
        } catch {
          try { child.kill("SIGKILL"); } catch { /* already gone */ }
        }
        // 显式 resolve（⛔ 不依赖 close——孙进程持管道时 close 可能永不触发）。
        finish(null, new Error(`spawn timeout after ${timeoutMs}ms (SIGKILL process group): ${argv[0]}`));
      }, timeoutMs);
    }
    child.stdout?.on("data", (d) => { stdout += d; });
    child.stderr?.on("data", (d) => { stderr += d; });
    child.on("error", (e) => finish(null, e));
    child.on("close", (code) => finish(code, null));
  });
}

/** 机械 fan-in 步骤 trace 载体（.quay/fan-in-step-trace.jsonl，gitignored 运行时诊断日志——AC1：
 *  每步 begin/end 各一条；begin 无 end ⇒ 该步挂起/未返回，据 epoch 定位）。best-effort：写失败不致命
 *  （诊断载体失败 ≠ fan-in 失败，硬规则 3b 的镜像半边）。
 *
 *  ── 时长通道（gap-fan-in-step-trace-suite-steps-write-end-without-begin AC2）──────────────────
 *  **每条 `step-end` 自带 `durationMs`（该步真实墙钟毫秒）——读时长⛔不要用 begin/end 配对。**
 *  两个理由，都不是风格问题：
 *  1) **4 个 suite 决策步只有 end 没有 begin**（见 traceSuiteEvent）：ac-precheck / suite-start /
 *     suite-end / suite-skip 是【单发决策事件】而非区间——它们没有可配对的 begin，任何配对读法
 *     对它们恒返回「无数据」，而「无数据」与「这一步不存在」同形（硬规则 3b）。实测一位分析者
 *     正是用配对读法得出「suite 结构上不在这个载体里」的错误结论（该结论已收回，见
 *     docs/analysis/suite-got-5x-faster-and-throughput-did-not-follow.md §5 错误一）。
 *  2) 配对读法**对它覆盖的那 8 步也不可靠**：跨天/跨轮的陈旧 begin 会与新的 end 配错。自带时长
 *     没有这个失败模式。
 *  ⛔ 因此：**不要**给这 4 个决策事件补一个「紧挨着 end 写的 begin」来把孤儿率刷到 0 —— 一个
 *  写下去就立刻被配掉的 begin 结构上不可能与 end 分离（硬规则 4：恒等式不是测量），那是给指标
 *  看的样子，不是仪器。 */
export function appendFanInStepTrace(
  root: string,
  task: string,
  runId: string,
  step: string,
  phase: "begin" | "end",
  extra: Record<string, unknown> = {},
): void {
  try {
    const file = path.join(root, ".quay", "fan-in-step-trace.jsonl");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(
      file,
      JSON.stringify({
        event: `step-${phase}`,
        step,
        task,
        runId,
        ts: new Date().toISOString(),
        epoch: Math.floor(Date.now() / 1000),
        ...extra,
      }) + "\n",
      "utf8",
    );
  } catch {
    // best-effort：trace 写失败 ≠ fan-in 失败。
  }
}

/** 合并 stdout+stderr 为单一流（⛔ 不丢弃任一流、⛔ 不 stderr 优先——未知失败签名可能在任一流，
 *  硬规则 3b/4b/9 同族：stderr 恒非空恒良性时，只取 stderr 会把 stdout 的真失败签名丢掉）。
 *  两流皆空/全空白 ⇒ 空串（调用方回退 `exit <code>`）。单一机件，fail() 与 flip 共用。 */
export function combinedOutput(stdout: string, stderr: string): string {
  return [stdout, stderr].filter((s) => s && s.trim() !== "").join("\n");
}

/** 无害噪声行（MODULE_TYPELESS 等）——⛔ 污染失败摘要/判词。extractFailureSummary 与
 *  extractFirstFailureLine 共用（⛔ 两处各写一份正则 = 漂移，硬规则 5b）。 */
function isNoiseLine(l: string): boolean {
  const t = l.trim();
  return (
    l.includes("MODULE_TYPELESS_PACKAGE_JSON") ||
    l.includes("Reparsing as ES module") ||
    l.includes("This incurs a performance overhead") ||
    l.includes("To eliminate this warning") ||
    l.includes('add "type": "module"') ||
    l.includes("--trace-warnings") ||
    // gap-fan-in-suite-red-reason-carries-split-or-commit-title：suite 静态检查阶段的「== … ==」分节
    // 标题行（runner-static-gate.ts 的 echo）与 node:test 的「✔ 通过测试」行都不是失败信号——但标题含
    // 「continuously-checked」（\bchecked\b）/「to-fail」（\bFAIL\b）、通过测试名含「AssertionError」/
    // 「Could not resolve」等词，会撞 isFailureSignalLine 的松散正则 ⇒ 把标题/通过测试当失败摘要（归因
    // 错位到 split-or-commit 标题）。⛔ 两者都整体当噪声（不进 meaningful 回退、不进 signals）。
    /^== .* ==$/.test(t) ||
    /^\s*✔/.test(l) ||
    // gap-fan-in-suite-refusal-reports-as-suite-red：runner 的【溯源标记】不是一条测试失败——它是
    // 「本轮跑没跑」的结构性事实（AC3）。⛔ 不得被 extractFirstFailureLine 当失败摘要（那会让一条
    // SUITE-RUN-START 变成 reason），refused 轮由 extractSuiteNotRunLine 显式取证。
    l.includes(SUITE_LOG_NOT_RUN_PREFIX) ||
    l.includes(SUITE_LOG_RUN_START_PREFIX) ||
    // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files — 同一族的第三
    // 个标记：SUITE-INCOMPLETE / SUITE-PLAN 也是**溯源标记**（「本轮跑全没有 / OOM 杀过几次」），⛔ 不是
    // 一条测试失败。漏掉这一条，`planned=0 missing=0` 会被 extractFirstFailureLine 当成失败摘要。
    l.includes(SUITE_LOG_INCOMPLETE_PREFIX) ||
    l.includes(SUITE_LOG_PLAN_PREFIX)
  );
}

/** AC2 — 从 suite log 里取【第一条】「本轮没跑（拒绝）」标记行（runner 写、本层读，前缀同源）。
 *  ⛔ 与 extractFirstFailureLine 分开：拒绝【不是】一次测试失败，两者混用会把「没跑」记成「跑了且失败」
 *  （正是本条要修的病）。无标记 ⇒ null（调用方保持原有真失败摘要路径，⛔ 不伪造）。 */
export function extractSuiteNotRunLine(combined: string): string | null {
  const hit = String(combined ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith(SUITE_LOG_NOT_RUN_PREFIX));
  return hit ?? null;
}

/** gap-meta-classifyrecoveryround — 上面那条标记行的**结构化**读数：`branch` 是生产者给的稳定机器名
 *  （`resource-gate-wait` / `single-flight-refusal` / `crash` / …），判定方据此指名「被哪条闸拒的」。
 *
 *  三态（硬规则 3b/6）：**没有标记行** ⇒ `null`（⛔ 不伪造「跑过/没跑过」）；有行但字段读不出 ⇒ 该字段
 *  `null`（⛔ 不猜、不把「读不出」压成某个具体分支名）。 */
export interface SuiteNotRunReading {
  /** 原始标记行（生产者已压平并截断到 300 字，可直接当证据串）。 */
  line: string;
  /** 稳定分支名；读不出 ⇒ null。 */
  branch: string | null;
  /** 生产者压平后的原因文本；读不出 ⇒ null。 */
  reason: string | null;
}

export function extractSuiteNotRunMarker(combined: string): SuiteNotRunReading | null {
  const line = extractSuiteNotRunLine(combined);
  if (line === null) return null;
  const branch = /(?:^|\s)branch=(\S+)/.exec(line)?.[1] ?? null;
  // `reason=` 是 `JSON.stringify` 的产物（full-suite-runner.ts `recordSuiteNotRun`）：值里合法地含空格、
  // 破折号与中文标点 ⇒ ⛔ 不能用 `(\S+)` 切（那会把原因截成第一个词）。按 JSON 字符串整体取，解析失败
  // 时退回原始捕获（⛔ 不丢弃证据）。
  const reasonRaw = /(?:^|\s)reason=("(?:[^"\\]|\\.)*")/.exec(line)?.[1] ?? null;
  let reason: string | null = null;
  if (reasonRaw !== null) {
    try {
      const v: unknown = JSON.parse(reasonRaw);
      reason = typeof v === "string" ? v : String(v);
    } catch {
      reason = reasonRaw;
    }
  }
  return { line, branch, reason };
}

/**
 * gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC2/AC3/AC8 — 读
 * runner 写的**完整性 / OOM 标记行**（前缀与 full-suite-runner.ts 同源，⛔ 不各写一份前缀 = 漂移）。
 *
 * 病（实测轮 2660）：全量套件被 OOM 杀掉主阶段的一大半（579 个计划文件里 514 个一行没产出），runner
 * 仍写 green，fan-in 照常 `suite-end exit 0` → flip-done → ff 落地。判词只数 TAP 输出 ⇒「跑不成」与
 * 「跑过且全绿」同形（硬规则 3b）。本函数把「本轮**没跑全**」变成日志里的结构化事实。
 *
 * 三态（硬规则 3b）：**读到标记** ⇒ 返回读数；**没读到** ⇒ null（调用方保持既有真失败摘要路径，
 * ⛔ 不伪造）。`oomKill` 沿用 runner 的三态（`"unknown"` = telemetry 读不到，⛔ 不是 0）。
 */
export interface SuiteIncompleteReading {
  reason: "incomplete" | "oom-killed";
  planned: number | null;
  terminal: number;
  missing: number;
  /** The runner's LOCAL OOM-kill count (`memory.events.local` = the scope's OWN kills), ⛔ not the
   *  hierarchical aggregate: gap-suite-oom-events-local-vs-hierarchical — a fixture's deliberate OOM
   *  nested under the suite cgroup is recorded separately (`oomKillDescendants=` on the SUITE-PLAN
   *  line) and `oom-killed` is emitted ONLY when this local count rose. `"unknown"` = telemetry 读不到，
   *  ⛔ 不是 0. */
  oomKill: number | "unknown";
  files: string[];
}

export function extractSuiteIncompleteMarker(combined: string): SuiteIncompleteReading | null {
  const line = String(combined ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith(SUITE_LOG_INCOMPLETE_PREFIX));
  if (!line) return null;
  const field = (k: string): string | null => {
    const m = new RegExp(`(?:^|\\s)${k}=(\\S*)`).exec(line);
    return m ? m[1] : null;
  };
  const num = (k: string): number | null => {
    const v = field(k);
    return v !== null && /^\d+$/.test(v) ? Number(v) : null;
  };
  const reasonRaw = field("reason");
  const oomRaw = field("oomKill");
  const files = (field("files") ?? "")
    .split(",")
    .map((f) => f.trim())
    .filter((f) => f && !f.startsWith("..."));
  return {
    reason: reasonRaw === "oom-killed" ? "oom-killed" : "incomplete",
    planned: num("planned"),
    terminal: num("terminal") ?? 0,
    missing: num("missing") ?? 0,
    oomKill: oomRaw !== null && /^\d+$/.test(oomRaw) ? Number(oomRaw) : "unknown",
    files,
  };
}

/**
 * gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC10/AC11 — 读 runner
 * 恒写的 `SUITE-PLAN` 行（绿轮也写）：本轮的**完整性读数**与**本轮的并发档位**。恢复轮（AC10）要用原轮
 * 的 `laneCount` 决定「下一档更低的值」；恢复轮自己也写这一行 ⇒ AC11 的「用它自己的 planned/terminal/
 * oomKill 计数、⛔ 不是原轮的」有唯一来源。
 *
 * 三态（硬规则 3b/6）：**读到行** ⇒ 返回读数；**没读到** ⇒ null（⛔ 不是 `planned=0` ——「没写」与
 * 「写了 0」不得压平）。单个字段读不出 / 格式不认识 ⇒ 该字段 null（⛔ 不猜）。
 */
export interface SuitePlanReading {
  planned: number | null;
  terminal: number | null;
  missing: number | null;
  completeness: string | null;
  oomKill: number | "unknown" | null;
  laneCount: number | null;
}

export function extractSuitePlanMarker(combined: string): SuitePlanReading | null {
  const line = String(combined ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith(SUITE_LOG_PLAN_PREFIX));
  if (!line) return null;
  const field = (k: string): string | null => {
    const m = new RegExp(`(?:^|\\s)${k}=(\\S*)`).exec(line);
    return m ? m[1] : null;
  };
  const num = (k: string): number | null => {
    const v = field(k);
    return v !== null && /^\d+$/.test(v) ? Number(v) : null;
  };
  const oomRaw = field("oomKill");
  return {
    planned: num("planned"),
    terminal: num("terminal"),
    missing: num("missing"),
    completeness: field("completeness"),
    oomKill: oomRaw !== null && /^\d+$/.test(oomRaw) ? Number(oomRaw) : oomRaw === "unknown" ? "unknown" : null,
    laneCount: num("laneCount"),
  };
}

/**
 * AC11/AC12 — 一次**恢复轮**的可分读数。关键在**形状**：只有 `complete-red` 携带 `failures`（唯一能被喂
 * 给签名比较器的形状）；`incomplete`（被 OOM 杀 / 有文件没产出终态）**根本没有这个字段**。⇒ 一条
 * OOM / `unknown` / missing-file 记录**结构上**进不了 `runBaselineEquivalence` 的比较器 —— AC12 的
 * 「enforced by type/shape, ⛔ not by convention」在这里是一条**类型声明**，而不是一句约定。
 */
export type RecoveryRoundReading =
  | { kind: "certified"; run: SuiteRunResult; plan: SuitePlanReading | null; concurrency: number }
  | { kind: "incomplete"; run: SuiteRunResult; marker: SuiteIncompleteReading; plan: SuitePlanReading | null; concurrency: number }
  /**
   * gap-meta-classifyrecoveryround — 本档**根本没跑**（runner 的一条「未跑就返回」分支写了 SUITE-NOT-RUN）。
   * ⛔ 不是红（没有失败签名可比，喂给 A/B 会把一次过载拒绝指成受害任务的代码缺陷），
   * ⛔ 不是绿（一个测试也没执行），⛔ 也不是 `no-conclusion`（那说的是「跑起来了但读不出结论」——
   * 把「明知没跑」混进「读不懂」正是硬规则 3b 要禁止的平均化）。**没有 `plan` 字段**：没跑的轮次
   * 结构上不会写出 SUITE-PLAN（runner 在写它之前就返回了），给它一个恒 null 的字段只会造出假读数。
   */
  | { kind: "not-run"; run: SuiteRunResult; refusal: SuiteNotRunReading; concurrency: number }
  /**
   * gap-suite-incomplete-zero-terminal-not-recovery — 标记行说「本轮**一个文件都没有终态**」
   * （`terminal === 0`）。⛔ 与 `incomplete`（跑了 90%、被 OOM 杀掉 10%）**不是同一件事**：后者降并发
   * 可能救回来，前者说明 suite **根本没跑起来**（静态门中止 / 计划清单为空），降并发结构上不可能改变
   * 它。把两者压成一句 `incomplete` 正是硬规则 3b 的形态——两种成因共用一个输出词，于是恢复梯白跑
   * 1–4 档（生产读数：`.quay/fan-in-step-trace.jsonl` 里 `1081/1081`，`suite-recovery` 白跑一档后才
   * `suite-recovery-blocked` 承认「降并发不可能改变」）。
   *
   * ⛔ 不携带 `failures`（没有失败签名可比），也⛔ 不携带 `certified` 的语义（一个测试也没执行）。
   */
  | { kind: "never-started"; run: SuiteRunResult; marker: SuiteIncompleteReading; plan: SuitePlanReading | null; concurrency: number }
  | { kind: "complete-red"; run: SuiteRunResult; plan: SuitePlanReading | null; failures: FailedTestFilesReading; concurrency: number }
  | { kind: "no-conclusion"; run: SuiteRunResult; reason: string; concurrency: number };

/** 把一轮恢复的结果判成上面**六分**形态。判据只看两处：run 的进程级三态位，与日志里的**结构化标记**。
 *  ⚠️ 判「没结论」**不是** `outcome !== "done"`：非零退出码是一轮**有**结论的真红，把它当「没结论」会把
 *  每一次真红都退化成「再降一档」，永远走不到 AC12 的 A/B（硬规则 3b 的镜像）。 */
export function classifyRecoveryRound(
  run: SuiteRunResult,
  logText: string,
  concurrency: number,
  root?: string | null,
): RecoveryRoundReading {
  if (run.hungByWatchdog || run.spawnFailed === true || String(logText ?? "") === "") {
    return {
      kind: "no-conclusion", run, concurrency,
      reason: run.hungByWatchdog ? "watchdog-killed" : run.spawnFailed === true ? "spawn-failed" : "log-unreadable",
    };
  }
  // ── 先判「跑没跑」，再判「为什么红」（与主路径 `extractSuiteNotRunLine` 的那条顺序同源）─────────────
  // 生产实测（2026-11-06，gap-goal-driver-filing-ledger 的 recovery-16）：333 字节日志整份只有一行
  // `SUITE-NOT-RUN branch=resource-gate-wait`，进程 3.4 秒后以 1 退出。旧分类器只看 watchdog/spawnFailed/
  // 空日志三态 ⇒ 落进 `complete-red` ⇒ 被喂进 A/B ⇒ 判词 `baseline-equivalence not evaluable — needs a
  // code fix`，把一次**过载拒绝**指到受害任务自己的代码上。反向同样坏：任何以 0 退出的拒绝分支都会被
  // 判成 `certified`（没跑当绿 —— 硬规则 3b 更坏的那一半）。
  // ⛔ 本判据**不看退出码**：拒绝分支今天恒返回 1，但「跑没跑」由标记行给出，不由退出码推断。
  const refusal = extractSuiteNotRunMarker(logText);
  if (refusal !== null) return { kind: "not-run", run, refusal, concurrency };
  const plan = extractSuitePlanMarker(logText);
  const marker = extractSuiteIncompleteMarker(logText);
  if (marker !== null) {
    // gap-suite-incomplete-zero-terminal-not-recovery — `terminal === 0` 是**独立取值**，⛔ 不与
    // 「跑了一部分」共用 `incomplete`（硬规则 3b）。恢复梯的语义是「降并发再跑一遍」；一个文件都没
    // 产出终态的轮次说明 suite 没跑起来（静态门中止 / 计划清单为空），降并发结构上不可能改变它 ⇒ 把
    // 它判成 `never-started`，让主路径跳过恢复梯、按确定性成因直接返回。
    // ⛔ 不吞真恢复（负控制）：`terminal > 0 && missing > 0` 仍走 `incomplete` 并照常跑梯。
    if (marker.terminal === 0) return { kind: "never-started", run, marker, plan, concurrency };
    return { kind: "incomplete", run, marker, plan, concurrency };
  }
  if (run.exitCode === 0) return { kind: "certified", run, plan, concurrency };
  return { kind: "complete-red", run, plan, failures: readFailedTestFiles(logText, root ?? null), concurrency };
}

/** AC10/AC13 — 恢复轮**声明式**的并发降档梯。降序；**最后一个是地板**（AC13 的「floor concurrency N」
 *  就是它）。⛔ 声明式而非开放式：序列被这张表**有界**（AC13 的「不得无限重复同一组参数」）。
 *
 *  地板必须是**能装进声明 memory_max 的档**，否则阶梯在溢出点就停了、所有档位同形
 *  （gap-suite-oom-lane-scaled-ladder-floor-32-no-lower-rung）。32 曾经是地板，但实测在声明 32G 下
 *  仍打满并溢出 —— 32 车道轮的 cgroup 读数 `peakBytes=34359820288` vs `memoryMaxBytes=34359738368`
 *  （`oomKill=1`，`.quay/suite-memory-evidence-mfi-…-1792782862395-781417.json`），后代的真实成本约
 *  `descendantMax=204 / descendantRssAtMaxBytes=30224683008` ≈ 1 GB/车道，而 `perFileHighWaterBytes`
 *  （≈150 MB）低估约 7×。⇒ 地板降到 16：同一棵树上把 workspace 的 serial/lowconc 夹子压到 16 后
 *  一轮实测 cgroup `memory.peak` ≈ 3.3 GB（`.quay/verif16-1792798366.log` 的 scheduler 头
 *  `serial≤16 lowconc≤16`）⇒ 余量充足。⛔ `memory_max` 逐字不动（人 2026-10-15 裁定 32G）。 */
export const SUITE_RECOVERY_CONCURRENCY_LADDER: readonly number[] = [64, 48, 32, 16];

/** AC13 — 梯子的地板档（最后一项）。 */
export function suiteRecoveryFloor(): number {
  return SUITE_RECOVERY_CONCURRENCY_LADDER[SUITE_RECOVERY_CONCURRENCY_LADDER.length - 1];
}

/**
 * AC10 — 恢复轮的**并发序列**：梯子上**严格低于**原轮并发的每一档，降序（「下一档更低的值」排最前）。
 *
 * 三态（硬规则 3b/6）：`original === null`（读不到原轮并发）⇒ **整条梯子**，⛔ 不是空序列 —— 空序列会被
 * 读成「已经在最低档下面、没什么可做的」，把「读不懂」伪装成「无需恢复」（零信息读数）。反之，原轮
 * 并发读到了且已 ≤ 地板 ⇒ 序列确实为空（那是**真实**的「没有更低的档」）。
 */
export function recoveryConcurrencySteps(original: number | null): number[] {
  if (original === null) return [...SUITE_RECOVERY_CONCURRENCY_LADDER];
  return SUITE_RECOVERY_CONCURRENCY_LADDER.filter((v) => v < original);
}

/**
 * 把 argv 里的 `--log-file <path>` 改成**恰好一份**、指向 `logFile`。
 *
 * ⛔ 必须是**替换**而不是追加：runner 读旗标用 `flagValue`（gate-script-base.ts），而它的实现是
 * `argv.indexOf(name)` ⇒ **取第一份**。追加一份新的 `--log-file` 会让 runner 继续用旧的那份，把本函数
 * 想修的东西原样保留（静默）。
 *
 * ⛔ 单 token 的 `--log-file=<path>` 形态**必须整条丢掉、改以空格形态追加**，⛔ 不能就地改写成
 * `--log-file=<logFile>`：`flagValue` 按**精确串相等**查（`indexOf("--log-file")`），它认不出 `=` 形态
 * ⇒ runner 会退回自己的缺省路径 `<state-dir>/full-suite.log`，而调用方仍读本档那份 —— 那正是本任务要
 * 消灭的「写一处、读另一处」，只是换了个马甲（静默）。丢掉之后 `placed` 保持 false，由末尾统一追加。
 */
function retargetLogFile(base: string[], logFile: string): string[] {
  const out: string[] = [];
  let placed = false;
  for (let i = 0; i < base.length; i++) {
    const a = base[i];
    if (a === "--log-file") {
      if (!placed) { out.push("--log-file", logFile); placed = true; }
      i += 1; // 丢掉它原来指的那个值（本轮不再经过它）
      continue;
    }
    if (a.startsWith("--log-file=")) continue; // 认不出的形态 ⇒ 丢（见上）
    out.push(a);
  }
  if (!placed) out.push("--log-file", logFile);
  return out;
}

// ── 静态门 fail-closed 的【具名】读数（gap-fan-in-static-check-failure-names-not-propagated）────────
//
// 病（2026-12-10 14:19–14:40 两个任务各中一次，逐字读数见任务体）：静态门 fail-closed 时，失败的
// checker 名只存在于 suite 日志里（`STATIC_CHECK_FAILED: <checker> exit=<rc>`），**不进** fan-in 的
// `suite-end` / `suite-incomplete` 步记录，也不进 `## Blocker`。后果可核：Blocker 与下一次派发 prompt
// 把 unlanded 原因写成「incomplete suite … recovery exhausted at floor concurrency 16 … needs a
// code/config fix, see plugin/scripts/full-suite-runner.ts」——把 worker 引向**并发调参**，而真因是
// 三条确定性的静态检查（降并发结构上不可能改变它们）。
//
// ⛔ 单一来源（硬规则 5b 的镜像：修一个别漏一簇，但也不许再造第三份拷贝）：机器行的解析复用
// `full-suite-runner.ts` 的 `extractFailClosedChecker`（`pre-verified-round-record.ts` 与
// `worker-driver.ts` 的既有读法同源同形），本模块只做**透传**——把它算出的 `{name, exitCode}` 收成
// 一个可供 trace / reason / Blocker 共用的读数。

/** 一条 fail-closed 静态检查器的读数（机械行 `STATIC_CHECK_FAILED: <name> exit=<rc>` 的投影）。 */
export interface FailedStaticChecker {
  name: string;
  exitCode: number;
}

/** 静态门 fail-closed 的具名读数。
 *
 *  三态（硬规则 3b/6，⛔ 不得压平）：
 *    · `red=true`  ∧ `failedCheckers` 非空 —— 静态相位红，**有名有码**；
 *    · `red=true`  ∧ `failedCheckers` 为空 —— 静态相位红了（收尾行 `# suite red static-check` 在），
 *      但一个名字都读不出。**独立取值**：⛔ 不得与「不是静态门红」同形（那会把「读不懂」伪装成
 *      「普通测试红」），也⛔ 不得伪造成一个空名字清单。
 *    · `red=false` —— 不是静态门红（普通测试红 / 绿轮）。
 */
export interface StaticGateFailureReading {
  red: boolean;
  failedCheckers: FailedStaticChecker[];
  /** 本轮执行的测试数（日志尾的 `# tests <N>`）。读不出 ⇒ `null`（⛔ 不是 0——缺值 = 未查）。 */
  tests: number | null;
}

/** 静态相位红的 suite 收尾行（`scripts/test.sh` 打的字面量；与机器行互补——任一在 ⇒ 这是静态相位红）。 */
const STATIC_GATE_RED_END_RE = /^#\s*suite red static-check\s*$/;
/** 日志尾的测试计数行（`# tests <N>`；静态门中止 ⇒ 0）。 */
const SUITE_TESTS_LINE_RE = /^#\s*tests\s+(\d+)\s*$/;

/** suite 日志 → 静态门 fail-closed 的具名读数。 */
export function readStaticGateFailure(combined: string): StaticGateFailureReading {
  const failedCheckers: FailedStaticChecker[] = [];
  let red = false;
  let tests: number | null = null;
  for (const raw of String(combined ?? "").split("\n")) {
    const line = raw.replace(/\r$/, "").trim();
    if (line === "") continue;
    const checker = extractFailClosedChecker(line);
    if (checker !== null) {
      red = true;
      if (!failedCheckers.some((c) => c.name === checker.name && c.exitCode === checker.exitCode)) {
        failedCheckers.push({ name: checker.name, exitCode: checker.exitCode });
      }
      continue;
    }
    if (STATIC_GATE_RED_END_RE.test(line)) { red = true; continue; }
    if (tests === null) {
      const m = SUITE_TESTS_LINE_RE.exec(line);
      if (m) tests = Number(m[1]);
    }
  }
  return { red, failedCheckers, tests };
}

/** 静态门红的**判词**（`suite-end` / `suite-incomplete` / 恢复梯 / `## Blocker` 共用一份措辞——
 *  ⛔ 不在四个写点各拼一份 = 漂移）。名字为空时**如实**说「读不出名字」，⛔ 不拼出一个空清单。
 *  带 `static-check` token（AC3 的「专门 reason token」）与 `N tests executed`（AC3 的「0 tests
 *  executed」独立取值）。 */
export function staticGateReason(r: StaticGateFailureReading): string {
  const names = r.failedCheckers.map((c) => `${c.name}(exit=${c.exitCode})`).join(", ");
  const executed = r.tests === null ? "test count unreadable" : `${r.tests} tests executed`;
  return names === ""
    ? `static-check red — the static gate failed closed (${executed}) but the log names no checker`
    : `static-check red — failed checkers: ${names} (${executed})`;
}

/** 静态门红时的「具名下一步」。⛔ 不得回落到「floor concurrency」那类并发调参误指（AC2/AC4）：
 *  真因是**确定性**的静态检查器，降并发结构上不可能改变它；下一步只能是「修被点名的 checker」。 */
export function staticGateNextStep(r: StaticGateFailureReading, suiteLogPath: string): string {
  const names = r.failedCheckers.map((c) => `${c.name}(exit=${c.exitCode})`).join(", ");
  return (
    (names === "" ? "static gate failed closed and the log names no checker" : `static gate failed closed on ${names}`) +
    ` — a deterministic static-check failure, so lowering the suite concurrency cannot change it; ` +
    `fix the named checker(s), true-cause suite log: ${suiteLogPath}`
  );
}

/**
 * AC10 — 恢复轮的 argv：**同一条 suite 命令** + 把本轮的并发旋钮调到更低，**并把本轮的结构化日志
 * 重定向到本档自己的 `--log-file`**。
 *
 * 本仓库形态（`full-suite-runner.ts --buckets …`）用 **`--lane-count <n>`** —— runner 的既有并发旋钮；
 * runner 的 REPLACE splice（runner-concurrency.ts `spliceConcurrency`）把同一个值作为
 * **`--test-concurrency=<n>`** 交给真正的 suite 入口 `bash scripts/test.sh`。⇒ ⛔ 不新造机制、⛔ 不另加
 * 一层包装；「真正的 suite 入口收到 `--test-concurrency=<n>`」是 runner 既有行为的投影。
 *
 * ⛔ `recLogFile` 是**必需**参数，不是可选的「顺手带上」——这正是
 * gap-suite-recovery-ladder-log-wiring-reads-wrong-file-always-log-unreadable 的成因：恢复轮的 argv 由
 * 本函数给出，而**读**那一档日志的是调用方（`spawnSuiteAndWait` 的 `logFile` + `classifyRecoveryRound`），
 * 两者被当成同一件事，实际不是——runner 把 `SUITE-PLAN`/`SUITE-INCOMPLETE`/`__PERFILE__` **写进它自己
 * argv 里的 `--log-file`**（`fs.appendFileSync(logFile, …)`），且**不写 stdout**；而 `spawnSuiteAndWait`
 * 只把 `child.stdout` tee 进它拿到的那份 `logFile`。⇒ argv 不重定向时 runner 的字全落在**原轮**那份日志上
 * （还被每一档依次以 `flags:"w"` 截断），调用方读到的那份恒为 0 字节 ⇒ 每一档恒
 * `no-conclusion(log-unreadable)`，即便该档其实完整、零 OOM。**重定向使「runner 写的那份」与「调用方读
 * 的那份」结构上成为同一个路径** —— 本参数就是这条结构不变式的载体。
 *
 * 非本仓库形态（命令里没有 runner）⇒ **null**：那种轮次结构上不会写 SUITE-INCOMPLETE 标记（标记只有
 * full-suite-runner 写），且没有已知的并发旋钮 ⇒ 调用方记一个**独立的**下一档 token，⛔ 不伪造「已降档」
 * （硬规则 3b：降不了档必须与降了档可区分）。
 */
export function recoverySuiteCommand(base: string[], n: number, recLogFile: string): string[] | null {
  // 两种交付形态都认（gap-suite-recovery-lane-js-dist-detection）：源检出里 argv 是
  // `plugin/scripts/full-suite-runner.ts`，而**出厂安装**里 `resolveKernelSibling` 把它解析成
  // `scripts/dist/full-suite-runner.js`（`driver-runtime.ts:226-237`；源树不存在 ⇒ dist 回退）。
  // 旧谓词只认 `.ts$` ⇒ 安装形态下恒 `null` ⇒ 每个 hang/incomplete/OOM 轮直接记
  // `suite-recovery-unsupported`，一次恢复轮也不跑（claudecodeui 实测 3 轮，最近 2026-12-11T02:48Z）。
  // ⛔ 不放松「非 runner ⇒ null」：`delegated` / `loop.test_command` 仍无已知并发旋钮，必须可区分地返回
  // null（硬规则 3b）。⛔ 仍按 basename 锚定（`xfull-suite-runner.js` / `full-suite-runner.ts.bak` 不命中）。
  const isRunner = base.some((a) => /(^|[\\/])full-suite-runner\.(ts|js)$/.test(a));
  if (!isRunner) return null;
  // 空路径 = 接线错误（会让本轮回到「runner 写一处、调用方读另一处」的原始缺陷）。抛，⛔ 不静默产出一条
  // 指向错文件的 argv（硬规则 3b：读不懂/不成立必须与「合格」可区分）。唯一调用点传的是 `path.join(...)`。
  if (typeof recLogFile !== "string" || recLogFile.trim() === "") {
    throw new Error("recoverySuiteCommand: recLogFile is required (an empty path would re-point the round at a log nobody reads)");
  }
  return [...retargetLogFile(base, recLogFile), "--lane-count", String(n)];
}

/** 失败信号行（node:test 的 not ok / ✖ / # fail、断言 expected/actual、anti-drift HARD FAIL、esbuild 的
 *  Could not resolve / [ERROR] 构建失败、ac-gate/anti-drift 的 checked/violation 判词）。extractFailureSummary
 *  与 extractFirstFailureLine 共用（⛔ 不复制正则）。 */
function isFailureSignalLine(l: string): boolean {
  return /^\s*not ok\b|^\s*✖|\bFAIL\b|# fail\b|HARD FAIL|AssertionError|\bexpected:|\bactual:|\bfail \d+\b|\bexit=\d+|Could not resolve|\[ERROR\]|\bchecked\b|\bviolation\b/i.test(l);
}

/** D6：从某步的 stdout+stderr 合并流里提取【可读失败摘要】——⛔ 裸流（MODULE_TYPELESS 噪声占满、
 *  ⛔ 丢真正测试结果）。去噪 + 保留失败信号行（node:test 的 not ok / ✖ / # fail、断言 expected/actual、
 *  anti-drift HARD FAIL、esbuild 的 Could not resolve / [ERROR] 构建失败），有界（最后 N 行 + 4000 字符）。
 *  裸流本身落进 logFile（fail dump），记录里留指针。提取不出任何行 ⇒ 空串（调用方回退 `exit <code>`）。
 *  gap-scoped-gate-reason-stderr-drops-stdout：scoped 门红时 stdout 的真失败（esbuild 构建崩 = Could not
 *  resolve）必须进 reason——⛔ stderr 良性 preamble 优先 || 短路丢弃 stdout（硬规则 3b/4b/9 同族）。
 *  esbuild 失败行加入 isSignal：即使与 TAP not ok 并存，构建失败签名也不再被 slice(-60) 尾截掉。
 *  gap-step-trace-reason-captures-gate-stdout：ac-gate/anti-drift 的 stdout 判词（checked X/Y / violation）
 *  加入 isSignal——⛔ ac-gate 的 FAIL 行与「checked X/Y」并存时后者被 signals-first 丢弃，真判词不进 reason。 */
export function extractFailureSummary(combined: string): string {
  const meaningful = combined.split("\n").filter((l) => l.trim() !== "" && !isNoiseLine(l));
  const signals = meaningful.filter(isFailureSignalLine);
  const chosen = signals.length > 0 ? signals : meaningful;
  return chosen.slice(-60).join("\n").trim().slice(0, 4000);
}

/** 从合并流里取【第一条】真实失败信号行（同 extractFailureSummary 的 isNoiseLine/isFailureSignalLine，
 *  ⛔ 不复制正则）。suite 红 needs-human 用：把 suite 日志摘要出「第一条真实断言/报错行」塞进
 *  mechanical_fan_in.reason——⛔ extractFailureSummary 的 tail-60 多行 blob 塞进单行 markdown bullet 会断行，
 *  且它无信号时回退 meaningful 会违反「无匹配行 ⇒ 回退通用文案」（硬规则 3b 三态可分）。
 *  无信号 ⇒ 空串（调用方回退 `suite <outcome>` 通用文案，⛔ 不伪造/截断出误导内容）。 */
export function extractFirstFailureLine(combined: string): string {
  const lines = String(combined ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !isNoiseLine(l));
  // 真实失败优先序（gap-fan-in-suite-red-reason-carries-split-or-commit-title）：真实断言原文
  // （AssertionError）→ 失败文件（__PERFILE__ passed=false）→ 测试级失败（✖ / not ok / # fail N>0）
  // → 松散静态检查信号（HARD FAIL / Could not resolve / checked / violation）。
  // 旧实现取【文档序第一条】松散信号，而 suite 静态检查阶段的良性判词（0 violation(s) / checked 566 /
  // PASS）排在真实失败之前、且全中松散正则 ⇒ reason 恒为「split-or-commit 标题」而非真实失败（归因
  // 错位）。改成确定性失败优先，仍保留松散信号作【静态检查真失败】（无测试失败时）的回退。
  const definitive = [
    /AssertionError/i,
    // 位置判据（同 `parseSuiteLogFailures`，单一正本 `SIG_PERFILE_RE`）：⛔ 关键词形状会把一条 ✔ 通过的
    // 测试（其显示名引用了这个形状）当成「真实失败行」塞进 needs-human 的 reason。
    SIG_PERFILE_RE,
    /^\s*✖|^\s*not ok\b|# fail\s+[1-9]\d*\b/i,
  ];
  for (const re of definitive) {
    const hit = lines.find((l) => re.test(l));
    if (hit) return hit;
  }
  return lines.find(isFailureSignalLine) ?? "";
}

// ── suite 失败行解析（gap-suite-failure-attribution-third-party-layout；本簇自 worker-driver.ts 迁入）──
// 【为什么住在这里】机械 fan-in 的「suite 红后本轮内重跑【日志点名的】失败文件」需要这份读数，而本模块
// ⛔ 不能 import worker-driver.ts（本模块被它值 import ⇒ 成值环，import-graph-check 的 valueSccs 基线为
// 0）。单一真相源 ⇒ 实现落在【被依赖的下层】本文件，worker-driver.ts 反向 import 并 re-export 给既有
// 消费者（judgeRetryExemption / stop-terminal 判词 / 既有测试），⛔ 不复制第二份解析器。
//
// 上游缺陷（原文）：本解析曾把【本仓库的测试布局】写死进判据——前缀只认 `(packages|plugin|experiments)/`、
// 后缀只认 `.test.mjs`。第三方项目（`server/**/*.test.ts`、`src/**/*.test.tsx`）匹配恒为 0 ⇒ 返回
// `[]` ⇒ judgeRetryExemption 判 insufficient-data-fallback ⇒ park 时的判词写成「the suite log names
// nothing a worker could fix」——**一个肯定断言，而它的依据只是「解析器没读懂」**（硬规则 3b 的镜像：
// 读不懂 ⇒ 伪装成判定）。生产读数（claudecodeui `.quay/worker-round.jsonl`，2026-09-20→09-23）：51 次
// retry_exemptions 中 failingTestFiles 非空 **0 次**，波及 29 个任务；其中一例真凶是一条可一行修的
// barrel 导入 lint 错误（`not ok - lint: server/…/model-context-window.test.ts:10:49: …`）。
//
// 修法：⛔ 不再按路径前缀/后缀白名单判定，改为**按 token 的形态**分三类（硬规则 3b 要求「读不懂」有
// 独立取值，⛔ 不与「合格」同形）：
//   - 带路径分隔符的 token ⇒ 真实文件位置（`server/x/y.test.ts`、worktree 绝对路径形态都算）
//   - 无路径且无扩展名的 token ⇒ **伪阶段名**（`lint` / `typecheck`——runner 的 per-file 记录里它们
//     占同一字段位，但它们不是文件；旧实现会把 `lint` 当测试文件）
//   - 其余（含句子碎片、无路径又非测试后缀的 token）⇒ **无法识别**，原样留证，⛔ 不混进 files
/** suite 日志失败行的解析结果。三态可区分（硬规则 3b）。 */
export interface SuiteLogFailureParse {
  /** 归因到的失败文件（repo-relative；worktree 绝对路径形态按 root 归一）。 */
  files: string[];
  /** 解析器识别出的失败行数 N（`__PERFILE__ … passed=false` 与 `not ok - …` 两类之和）——
   *  唯一能区分「日志里没有失败行」与「有失败行但解析器读不懂」的量（⛔ 旧实现两者同形）。 */
  failingLines: number;
  /** 识别为伪阶段名的 token（`lint` / `typecheck` 等）——⛔ 不是测试文件。 */
  pseudoStages: string[];
  /** 既非真实文件也非伪阶段名 ⇒ 读不懂的 token（原样留证）。 */
  unclassified: string[];
}

/** 测试文件后缀（node:test 的 `*.test.*` 与 jest/vitest 的 `*.spec.*`；本仓库自身用 .test.mjs）。 */
const SUITE_TEST_FILE_RE = /\.(?:test|spec)\.(?:mjs|cjs|js|ts|tsx|jsx|mts|cts)$/i;
/** 路径 token 的合法字符集——挡掉 `boundaries(dependencies):` 这类句子碎片混进文件名（那是"读不懂"）。 */
const SUITE_PATH_TOKEN_RE = /^[\w./@~+-]+$/;

/** 单个 token 的形态分类。⛔ 不查 worktree 是否存在：第三方日志里的失败文件常常不在本 worktree
 *  （其它模块/并行分支），存在性检查会把真实文件误判成读不懂（且 AC 用例的假 root 里文件不存在）。 */
function classifySuiteToken(token: string): "file" | "pseudo-stage" | "unclassified" {
  const t = String(token ?? "").trim().replace(/[,;]+$/, "");
  if (!t) return "unclassified";
  if (!SUITE_PATH_TOKEN_RE.test(t)) return "unclassified";
  if (t.includes("/")) return "file";
  if (!t.includes(".")) return "pseudo-stage";
  return SUITE_TEST_FILE_RE.test(t) ? "file" : "unclassified";
}

/** token → repo-relative；定位不出 ⇒ null（**读不懂的独立取值**，硬规则 3b）。
 *  绝对路径的 repo 根【只能】由 root 给出（生产里 `measure-suite-reporter` 发的是 full-path，而 suite
 *  在任务 worktree 里跑、调用方拿的是主检出 root）：先按 root 前缀剥离，不在 root 下则取「在 root 下
 *  真实存在」的最长后缀——存在性是判据。⛔ 不按 `packages|plugin|experiments` 关键词猜前缀（那正是本
 *  缺陷的成因）；⛔ 也不在无 root 时把绝对路径削成「看着像 repo-relative」的假路径——它会被当成已归因，
 *  直接污染 AC-317 的读数（假在产物字段上 ⇒ 比读不懂更坏）。 */
function toRepoRelToken(token: string, root: string | null): string | null {
  const raw = String(token ?? "").replace(/\\/g, "/").trim();
  if (!raw.startsWith("/")) return normalizeRel(raw) || null;
  const rootAbs = root ? `/${normalizeRel(root)}` : "";
  if (!rootAbs || rootAbs === "/") return null;
  if (raw === rootAbs || raw.startsWith(`${rootAbs}/`)) return normalizeRel(raw.slice(rootAbs.length)) || null;
  const parts = raw.split("/").filter(Boolean);
  for (let i = 1; i < parts.length; i += 1) {
    const cand = parts.slice(i).join("/");
    try {
      if (fs.statSync(path.join(rootAbs, cand)).isFile()) return cand;
    } catch { /* 该后缀不存在，继续缩短 */ }
  }
  return null;
}

/** 【位置判据·单一正本】一条**真实的** per-file 失败记录：行首 `__PERFILE__` + duration + 文件 token +
 *  `passed=false`。**两个消费者共用这一条**（本文件里没有第二份）：
 *    · `parseSuiteLogFailures` —— 本轮重跑的失败**文件**归因（capture = 文件 token）；
 *    · `parseFailureSignatures` —— 基线 A/B 的失败**签名**（capture 同上 + 有界前瞻取断言文本）。
 *  ⛔ **不是关键词判据**（硬规则 2）：`line.includes("passed=false")` 会把一条 **✔ 通过的**测试当成失败行
 *  —— 本仓 `worker-fan-in-spec-attribution.test.mjs` 的 AC1② 用例显示名里逐字引用了
 *  ``__PERFILE__ … lint passed=false``，于是 2026-12-14T18:39Z / 19:40Z 两轮生产 suite 日志被读成
 *  「1 条失败行、0 个可归因文件」(`failing-lines-unattributable-to-files`) ⇒ develop 基线求值
 *  `not-evaluated`（`.quay/fan-in-suite-gap-routine-semantic-dedup-scan-…~wk-prod-anchor~1797273037844-69c660.log:5165`）。
 *  同一缺陷家族已在 `runner-red-parse.ts` 的 `^__PERFILE__ … passed=false` 修过
 *  (`gap-runner-perfile-pattern-unnchored-self-match-phantom-red`，与 `^✖` 的 c83ce4be 同族)——
 *  这里补的是**遗漏的兄弟调用点**（硬规则 5b）。 */
const SIG_PERFILE_RE = /^__PERFILE__\s+duration_ms=[0-9.]+\s+(\S+)\s+passed=false\b/;

/** `not ok - <rest>` 的 <rest>（兼容 TAP 的 `not ok 1 - name` 编号形态）。无该形态 / 空 ⇒ null。
 *  ⛔ 这一个正则就是「什么算 not ok 行」的唯一定义：下面的 head / 指名文件两个读者共用它。 */
function suiteNotOkRest(line: string): string | null {
  const m = /^not ok\b(?:\s+\d+)?\s*-\s*(.*)$/i.exec(line);
  if (!m) return null;
  return m[1].trim() || null;
}

/** `<rest>` 里 `:` 之前的头部 token（`lint` / `server/a/b.test.ts`）；空 ⇒ ""（调用方按 unclassified 处置）。 */
function suiteNotOkHead(rest: string): string {
  const ci = rest.indexOf(":");
  return (ci < 0 ? rest : rest.slice(0, ci)).trim();
}

/** 伪阶段名后指名的真实文件：`lint: <rel>:<line>:<col>: <msg>` ⇒ `<rel>`。
 *  只在确实像路径/测试文件时返回（⛔ 不把 `not ok - lint: 5 problems` 的 `5` 当文件）。 */
function suiteFileNamedAfterStage(rest: string): string | null {
  const ci = rest.indexOf(":");
  if (ci < 0) return null;
  const chunk = (rest.slice(ci + 1).trim().split(/\s+/)[0] ?? "").replace(/(?::\d+){1,2}:?$/, "").replace(/:$/, "");
  if (!chunk) return null;
  if (!chunk.includes("/") && !SUITE_TEST_FILE_RE.test(chunk)) return null;
  return chunk;
}

/** suite 日志 → 失败行解析（三态）。N = 失败行数（`__PERFILE__ … passed=false` + `not ok - …`）。
 *  ⛔ N 与 files 分开返回：调用方据此把「日志里没有失败行」与「有 N 行但一行也归因不出」写成不同的判词
 *  （旧实现两者都只说「提取不出」，与「真的没有可修对象」同形）。 */
export function parseSuiteLogFailures(logText: string, root?: string | null): SuiteLogFailureParse {
  const files: string[] = [];
  const pseudoStages: string[] = [];
  const unclassified: string[] = [];
  let failingLines = 0;
  const notePseudo = (t: string): void => { if (t && !pseudoStages.includes(t)) pseudoStages.push(t); };
  const noteUnclassified = (t: string): void => { if (t && !unclassified.includes(t)) unclassified.push(t); };
  const addFile = (token: string): void => {
    // 定位不出 repo-relative（如无 root 的绝对路径）⇒ 归入「读不懂」，⛔ 不冒充已归因（硬规则 3b）。
    const rel = toRepoRelToken(token, root ?? null);
    if (!rel) { noteUnclassified(token); return; }
    if (!files.includes(rel)) files.push(rel);
  };

  const lines = String(logText ?? "").split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    // 【位置判据】只有行首就是 `__PERFILE__ … passed=false` 的记录行才是失败行（见 SIG_PERFILE_RE）。
    // ⛔ 旧实现用 `line.includes("passed=false")`：一条通过的测试只要**显示名**里引用了这个形状就会被
    // 读成失败行 ⇒ failingLines>0 / files=[] ⇒ 调用方把它写成「有失败行但归因不出」。
    const pf = SIG_PERFILE_RE.exec(line);
    if (pf) {
      failingLines += 1;
      const token = pf[1];
      const cls = classifySuiteToken(token);
      if (cls === "file") addFile(token);
      else if (cls === "pseudo-stage") notePseudo(token);
      else noteUnclassified(token);
      continue;
    }
    // node spec reporter 失败块（`test at <file>:<line>:<col>` + 紧随的 `✖ <name> (<ms>)`）：身份源 =
    // `test at` 的 <file>；配对的 `✖` 是「这是一个失败点」的判据（⛔ 没有配对 ⇒ 不归因、不计数）。
    const at = SIG_TEST_AT_RE.exec(line);
    if (at) {
      if (specFailurePair(lines, i) === null) continue;
      failingLines += 1;
      addFile(at[1]);
      continue;
    }
    const rest = suiteNotOkRest(line);
    if (rest === null) continue;
    failingLines += 1;
    const head = suiteNotOkHead(rest);
    const cls = classifySuiteToken(head);
    if (cls === "file") { addFile(head); continue; }
    if (cls === "pseudo-stage") notePseudo(head);
    else noteUnclassified(head);
    // `not ok - <stage>: <rel>:<line>:<col>` 行把阶段失败【指名】到了真实文件上 ⇒ 归因到它。
    const named = suiteFileNamedAfterStage(rest);
    if (named !== null) {
      if (classifySuiteToken(named) === "file") addFile(named);
      else noteUnclassified(named);
    }
  }
  return { files, failingLines, pseudoStages, unclassified };
}

/** 从 suite 日志文本提取失败测试文件（repo-relative）。见 parseSuiteLogFailures。
 *  读不出 ⇒ []（不伪造；空列表与「读懂了但无失败」同形，调用方据 continueSuiteLogNote 的有无判定
 *  是否 suite 红，或据 parseSuiteLogFailures().failingLines 把两者分开）。 */
export function failingTestFilesFromSuiteLog(logText: string, root?: string | null): string[] {
  return parseSuiteLogFailures(logText, root).files;
}

// ── gap-fan-in-suite-red-no-in-round-rerun-of-red-files：本轮重跑要的【三态读数】──────────────────
// 重跑只在「日志点名了 ≥1 个失败测试文件」时才有对象。`failingTestFilesFromSuiteLog` 返回的 `[]` 把
// 两种完全不同的情形压成同一个值——「读懂了，日志里没有失败行」与「有失败行但一个也归因不出」/「日志
// 读不出」（硬规则 3b 的镜像：读不懂 ⇒ 伪装成「没有可重跑的对象」）。故这里另给一个三态读面：
//   evaluated:true  ⇒ files 非空（≥1 个点名文件）——重跑有对象；
//   evaluated:false ⇒ **未评估**（成因 token 在 reason 里）——重跑结果必须取 rerun-not-evaluated。
export type FailedTestFilesReading =
  | { evaluated: true; files: string[] }
  | { evaluated: false; reason: string };

/** suite 日志 → 失败测试文件清单三态读数（重跑的唯一输入）。⛔ 空清单不是「没有失败文件」，是
 *  **未评估**——`reason` 区分成因，⛔ 不与 evaluated:true 共用取值。 */
export function readFailedTestFiles(logText: string, root?: string | null): FailedTestFilesReading {
  if (String(logText ?? "").trim() === "") return { evaluated: false, reason: "suite-log-unreadable" };
  const parsed = parseSuiteLogFailures(logText, root);
  if (parsed.files.length > 0) return { evaluated: true, files: parsed.files };
  return {
    evaluated: false,
    reason: parsed.failingLines === 0 ? "no-failing-lines-in-suite-log" : "failing-lines-unattributable-to-files",
  };
}

// ── 既存红等价豁免（gap-fanin-suite-gate-no-baseline-equivalent-exception）───────────────────────────
//
// 病根（quay-fleet 三任务循环死锁，2026-10-12 登记）：fan-in 的 suite 步只有两种结局——全绿 / 红。
// 没有第三档「这个红点集合与 develop 基线逐字相同 ⇒ 既存红、不是本次引入、允许继续」。三个任务各自
// 完整修好三个既存红之一、各自独立验证零回归，却都因为另外两个红仍在而全量退出码非 0 ⇒ 互为落地门槛：
// 谁先合都被另外两个挡住（把多个任务的分支合进同一工作树去「一次做完」会被 anti-drift 判成
// out-of-declared，且把未验收的工作不透明地送进 develop）。
//
// 本机制（只加一档出口，不改任何既存判据）：suite 红时，起一棵 **detached worktree @ mergeTarget**，
// 对它重跑**同一批失败测试文件**（既有 `loop.rerun_command` 模板，`{worktree}` 换成基线树），把两边
// 的【失败签名集合】逐字比对：
//   task 红点集合 ⊆ baseline 红点集合（逐字）  ⇒ 既存红等价 ⇒ 放行（继续 typecheck/ff 等后续步骤）；
//   任何 task 独有 / 断言文本变化的红点          ⇒ 硬红（⛔ 不打折：对【新增】红的容忍度一字不改）。
//
// ⛔ 硬边界（三点都与 Proposal 的「明确非目标」一致）：
//   ① 「不变差」不是「打折」——豁免只允许本次 fan-in 在既存红集合不变的前提下继续推进；它不清空、
//      不减少对新增红的任何容忍度。
//   ② 读不懂 / A/B 自身失败 / 基线跑不起来 ⇒ **not-evaluated**，维持改动前的硬红（fail-closed）。
//      ⇒ 本机制最坏情况逐字等于改动前的行为，不存在「误放行」通道。
//   ③ ⛔ 不复用 `isOuterVerificationItem` / `isBodyLanded`（那是 AC-completion 语义的出口）——本档是
//      suite-gate 本身的出口，两者必须分开，读 `isOuterVerificationItem` 的下游逻辑不得读到它。

/** 一条失败签名：`file`（失败测试文件的 repo-relative 身份）+ `text`（该红点**逐字**的断言文本）。
 *  ⛔ 两棵树（task 合并树 / develop 基线树）都用本解析器 ⇒ 「逐字相同」是可判定的：绝对路径按各自
 *  root 归一成 repo-relative，断言文本原样（⛔ 不折易变量——Proposal 的判据就是「逐字」；折了会把
 *  「文本变了」这一负控情形并回「同一个」，正是 AC3 要拦的）。 */
export interface FailureSignature {
  file: string;
  text: string;
  /** 该红点的**测试名**——只有 spec reporter 形态（`test at <file>:N:C` + `✖ <name> (<ms>)`）才有：
   *  那对行里测试名是**结构化**给出的。⛔ 其它两种形态（`__PERFILE__` 文件级标记 / TAP `not ok`）读不到
   *  测试名 ⇒ 缺键（undefined），**不拿断言正文冒充**（断言正文里的数字会动，见 `developRedKey` 的注释）。
   *  ⛔ 它**不参与** `signatureKey` / `compareFailureSignatures`（A/B 的判据仍是逐字 file+text）——
   *  本字段只为「当前 develop 红签名集」提供稳定的 key 身份。 */
  name?: string;
}

/** 失败签名解析三态（硬规则 3b）：`evaluated:false` = 未评估，成因在 reason 里，⛔ 不与「评估过且
 *  没有失败签名」同形（后者是 evaluated:true + 空数组，只在语义上不可能于红 suite 出现）。 */
export type FailureSignatureParse =
  | { evaluated: true; signatures: FailureSignature[] }
  | { evaluated: false; reason: string };

// `SIG_PERFILE_RE` 定义在【重跑失败文件归因】段（单一正本；本段与 `extractFirstFailureLine` 都是它的
// 读者，⛔ 不在此另写一份）。
/** 失败 sidecar（gap-fan-in-failure-signature-empty-marker-absorbs-tap）：`__PERFILE_FAILURE__ <path>
 *  failure=<token>`，由 reporter / scheduler 的**两个发射点**同源写出（见 measure-suite-reporter.mjs
 *  的 `perFileFailureLine`）。⛔ 它不是 `__PERFILE__ ` 前缀（差一个空格）⇒ 既有按
 *  `^__PERFILE__ duration_ms=` / `startsWith("__PERFILE__ ")` 的扫描器一律不命中它。 */
const SIG_PERFILE_FAILURE_RE = /^__PERFILE_FAILURE__\s+(\S+)\s+failure=(.*)$/;
const SIG_NOT_OK_RE = /^not ok\b(?:\s+\d+)?\s*-\s*(.*)$/i;
const SIG_ASSERTION_RE = /AssertionError(?:\s*\[[^\]]*\])?:\s*(.+)$/;
/** 断言文本的有界前瞻行数（`__PERFILE__ passed=false` 之后紧跟 TAP 明细块）。 */
const SIG_ASSERTION_LOOKAHEAD = 8;
// ── node spec reporter（本仓库 `scripts/test.sh` 的真实输出形态，⛔ 不是 TAP）────────────────────────
// gap-fan-in-baseline-comparison-blind-to-spec-reporter-misparks-develop-wide-red：真实 suite 日志里
// `^not ok` 一行也没有（2026-10-13 生产读数：0 条），失败以 `✖ <test name> (<ms>)` 出现在
// `✖ failing tests:` 块下，身份由 `test at <file>:<line>:<col>` 给出 ⇒ 旧解析器恒 `no-failure-signature-lines`
// （基线侧）⇒ A/B `not-evaluated` ⇒ 一份 develop 本来就红的日志被当成归因不出的基建之谜，健康的任务被停派。
const SIG_TEST_AT_RE = /^test at\s+(\S+?):(\d+):(\d+)\s*$/;
/** `✖ <test name> (<ms>)` —— 只认【紧跟在 `test at` 之后】的那一条：日志里 `✖ failing tests:`（块头）与
 *  文件级汇总里的独立 `✖` 行都没有 `test at` 配对，把它们当失败点会凭空造出签名。 */
const SIG_SPEC_FAIL_RE = /^✖\s+(.+)$/u;
/** 测试名尾部的 ` (<ms>)` —— **必须剥掉**：它是耗时，同一红点在两棵树上不同（实测 15439.958259ms vs
 *  12802.349732ms）⇒ 不剥会把「同一个红点」判成 `changed-assertion`（假红）。 */
const SIG_SPEC_DURATION_RE = /\s+\([0-9]+(?:\.[0-9]+)?ms\)$/;
/** 错误码行（`code: 'ERR_STRING_TOO_LONG'`）——**稳定**的失败成因 token，作为 detail 并入签名文本
 *  （⛔ 不取 `Error: …` 消息行 / 栈帧：那两者含路径与易变量，取了会让两棵树对不上）。 */
const SIG_SPEC_CODE_RE = /^\s*code:\s*['"]([^'"]+)['"]\s*$/;
/** 从 `test at` 行起、找配对的 `✖` 行与错误码行的有界前瞻（一个 spec 失败块的长度量级）。 */
const SIG_SPEC_LOOKAHEAD = 40;

/** 从 `test at` 行（`lines[i]`）起，找配对的 `✖ <name> (<ms>)`（有界前瞻）；找不到 ⇒ null（⛔ 不伪造）。
 *  错误码行（`code: 'ERR_…'`）作为 detail 一并返回。⛔ 本函数是 spec 配对解析的唯一正本——两个消费者
 *  `parseFailureSignatures`（基线 A/B 失败签名）与 `parseSuiteLogFailures`（本轮重跑失败文件归因）共用它，
 *  ⛔ 不写第二份正则（gap-fanin-rerun-attribution-blind-to-spec-reporter：这是它的第 2 个消费者）。 */
function specFailurePair(lines: string[], i: number): { name: string; code: string } | null {
  let name: string | null = null;
  let codeLine = -1;
  const end = Math.min(lines.length, i + 1 + SIG_SPEC_LOOKAHEAD);
  for (let j = i + 1; j < end; j += 1) {
    const l = lines[j].trim();
    if (l === "") continue;
    if (SIG_TEST_AT_RE.test(l)) break; // 下一个失败块开始 ⇒ 本块结束（⛔ 不越界取名）
    if (name === null) {
      const m = SIG_SPEC_FAIL_RE.exec(l);
      if (!m) break;
      name = m[1].trim().replace(SIG_SPEC_DURATION_RE, "").trim();
      continue;
    }
    if (SIG_SPEC_CODE_RE.test(l)) { codeLine = j; break; }
  }
  if (name === null || name === "") return null; // 没有配对的 `✖` 行 ⇒ 不是 spec 失败块
  const code = codeLine < 0 ? "" : (SIG_SPEC_CODE_RE.exec(lines[codeLine].trim())?.[1] ?? "");
  return { name, code };
}

/** 绝对路径 → repo-relative；不在 root 下 / 无 root ⇒ null（**读不懂的独立取值**，⛔ 不削成「看着像
 *  repo-relative」的假路径——那会把两棵树上不同的文件判成同一个）。相对路径原样归一。 */
function signatureRelPath(token: string, root: string | null): string | null {
  const raw = String(token ?? "").replace(/\\/g, "/").trim();
  if (!raw) return null;
  if (!raw.startsWith("/")) return normalizeRel(raw) || null;
  const rootAbs = root ? `/${normalizeRel(root)}` : "";
  if (!rootAbs || rootAbs === "/") return null;
  if (raw === rootAbs) return null;
  if (raw.startsWith(`${rootAbs}/`)) return normalizeRel(raw.slice(rootAbs.length)) || null;
  return null;
}

/** suite 日志 → 失败签名集合（三态）。识别三类失败行（本仓库与第三方 TAP 的共同形态）：
 *  ① `__PERFILE__ duration_ms=… <path> passed=false` —— 文件级失败标记；断言文本取紧随其后的第一条
 *     `AssertionError: …`（有界前瞻），读不到 ⇒ ""（⛔ 不伪造文本）。
 *  ② `^not ok [N] - <head>: <detail>` —— TAP 行；`<head>` 是测试/文件身份，`<detail>` 是断言文本。
 *  ③ node **spec reporter**：`test at <file>:<line>:<col>` + 紧随其后的 `✖ <test name> (<ms>)`，
 *     块内的 `code: 'ERR_…'` 作为 detail（gap-fan-in-baseline-comparison-blind-to-spec-reporter-…
 *     ——真实 suite 日志一个 `^not ok` 都没有，只认 TAP 等于对生产日志全盲）。
 *  ④ `__PERFILE_FAILURE__ <path> failure=<token>` —— 失败 sidecar（gap-fan-in-failure-signature-empty-
 *     marker-absorbs-tap）：失败文本由**发射点结构化写出**，解析器**优先**读它；没有它时 ①②③ 的日志
 *     文本解析才是来源（fallback）。「读不懂断言」因此不再与「断言变了」同形（硬规则 3b）。
 *  ③④ 都按 `root` 归一文件身份。一条签名也没解析出、但**确实见到了**失败行 ⇒ `evaluated:false`
 *  （成因 `failure-lines-without-resolvable-identity`，⛔ 不与「日志里没有失败行」同形）。
 *
 *  **文本归一（AC3）**：①②两条解析路径曾经各自为政（① 用正则**剥掉** `AssertionError [ERR_ASSERTION]: `
 *  前缀、② 把整段原文当 text）⇒ 同一断言在两条路径上**永不逐字相等**。现在两条都过同一个
 *  `normalizeFailureText`（与发射点共享），所以同一红点在「marker 窗口内命中」与「TAP 行」两种记录形态下
 *  产出**逐字相同**的 text。
 *
 *  **粒度归并**：`__PERFILE__` 是**文件级**标记（它不带测试身份，读不到断言文本时 `text` 为空串）；当一个
 *  文件在同一份日志里另有 ≥1 条**日志文本**测试级签名（spec 或 TAP）时，该文件级标记被**吸收**（丢弃）
 *  ——否则「任务侧整份 suite 日志带 `__PERFILE__`、基线侧重跑日志不带」这一纯粹的**记录粒度差**会被读成
 *  `task-introduced-red`（同一红点集合，一侧多一条无名空签名 ⇒ 假红、假阻塞）。
 *  ⛔ 吸收面必须同时覆盖 spec 与 TAP：只认 spec 时，TAP 形态日志里的空 marker 会存活，同一红点被读成
 *  `changed-assertion`（本任务的生产读数就是这么来的：claudecodeui 2026-12-14 连续 6 轮）。
 *  ⛔ 而**没有**任何文本签名时，空 marker 必须**保留**——它是该红点唯一的身份，删掉等于把真红读成绿
 *  （见 AC2 负控）。token 来源的标记不被吸收：它不是「读不懂断言」的产物。 */
export function parseFailureSignatures(logText: string, root?: string | null): FailureSignatureParse {
  const text = String(logText ?? "");
  if (text.trim() === "") return { evaluated: false, reason: "empty-suite-log" };
  const lines = text.split("\n");
  // 行序去重累加器：`fromMarker` = 这条签名来自 `__PERFILE__`（文件级标记）或其失败 sidecar；
  // `fromText` = 它由**日志文本**解析出的测试级形态（spec 或 TAP）；`fromToken` = 文件级标记的文本来自
  // 发射点结构化写出的 token。`fromToken` ⇒ 不被吸收（它有一条货真价实的文本身份）。
  const byKey = new Map<string, { sig: FailureSignature; fromMarker: boolean; fromText: boolean; fromToken: boolean }>();
  const order: string[] = [];
  const unresolvable: string[] = [];
  const push = (file: string, sig: string, origin: "marker" | "tap" | "spec" | "token", name?: string): void => {
    const f = file.trim();
    if (!f) return;
    const k = `${f}\u0000${sig}`;
    let e = byKey.get(k);
    if (e === undefined) {
      // `name` 只在 spec 形态给出（见 FailureSignature.name）；缺键 ⇒ ⛔ 不写 `name: undefined`，
      // 否则 `deepEqual` 与 JSON 往返都会把它与「显式空名」混同。
      e = { sig: name === undefined ? { file: f, text: sig } : { file: f, text: sig, name }, fromMarker: false, fromText: false, fromToken: false };
      byKey.set(k, e);
      order.push(k);
    }
    if (origin === "marker" || origin === "token") e.fromMarker = true;
    if (origin === "token") e.fromToken = true;
    if (origin === "tap" || origin === "spec") e.fromText = true;
  };
  // ⛔ 身份定位不出的失败行**不得**用原样 token 兜底（那会把「两棵树上各自不同的绝对路径」判成两个身份，
  // 或者反过来把同一个绝对路径判成「同一个」）——硬规则 3b：读不懂 = 未评估，⛔ 不落成一个签名。
  const noteUnresolvable = (token: string): void => { if (token && !unresolvable.includes(token)) unresolvable.push(token); };
  // ── 第一遍：收集失败 sidecar 的 token（解析器**优先**读它）──────────────────────────────────────
  // `__PERFILE_FAILURE__ <path> failure=<token>`：失败文本由发射点**结构化**给出 ⇒ 不再依赖「断言文本
  // 是否恰好落在 marker 后 8 行内」。⛔ 没有 token 时本表为空，下面的日志文本解析是唯一来源（fallback）。
  const tokens = new Map<string, string>();
  for (const rawLine of lines) {
    const m = SIG_PERFILE_FAILURE_RE.exec(rawLine.trim());
    if (!m) continue;
    const token = normalizeFailureText(m[2]);
    if (token === "") continue; // 发射点绝不写空 token；这里只是防御（空值 = 没写）
    const rel = signatureRelPath(m[1], root ?? null);
    if (rel === null) { noteUnresolvable(m[1]); continue; }
    if (!tokens.has(rel)) tokens.set(rel, token);
  }
  let sawFailureLine = tokens.size > 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    const pf = SIG_PERFILE_RE.exec(line);
    if (pf) {
      sawFailureLine = true;
      const rel = signatureRelPath(pf[1], root ?? null);
      if (rel === null) { noteUnresolvable(pf[1]); continue; }
      const token = tokens.get(rel);
      let sig = token ?? "";
      if (sig === "") {
        for (let j = i + 1; j < Math.min(lines.length, i + 1 + SIG_ASSERTION_LOOKAHEAD); j += 1) {
          const m = SIG_ASSERTION_RE.exec(lines[j].trim());
          if (m) { sig = normalizeFailureText(m[1]); break; }
        }
      }
      push(rel, sig, token !== undefined ? "token" : "marker");
      continue;
    }
    const no = SIG_NOT_OK_RE.exec(line);
    if (no) {
      sawFailureLine = true;
      const rest = no[1].trim();
      const ci = rest.indexOf(":");
      const head = (ci < 0 ? rest : rest.slice(0, ci)).trim();
      const detail = (ci < 0 ? "" : rest.slice(ci + 1)).trim();
      const rel = signatureRelPath(head, root ?? null);
      if (rel === null) { noteUnresolvable(head); continue; }
      // 与 marker 路径共用同一个归一化（AC3：同一断言两条路径逐字相同）。
      push(rel, normalizeFailureText(detail), "tap");
      continue;
    }
    const at = SIG_TEST_AT_RE.exec(line);
    if (at) {
      // `:line:col` 只作定位信息，⛔ 不入身份——行号在两条分支之间必然漂移（Plan 第 1 条）。
      sawFailureLine = true;
      const rel = signatureRelPath(at[1], root ?? null);
      if (rel === null) { noteUnresolvable(at[1]); continue; }
      const pair = specFailurePair(lines, i);
      if (pair === null) continue; // 没有配对的 `✖` 行 ⇒ 不是 spec 失败块（⛔ 不落签名）
      push(rel, pair.code === "" ? pair.name : `${pair.name} [code: ${pair.code}]`, "spec", pair.name);
      continue;
    }
  }
  // 有失败行但**任何一条**身份定位不出 ⇒ 整个解析未评估（fail-closed：部分解析出的集合与另一棵树的
  // 集合比较会漏掉那些定位不出的红点 ⇒ 假豁免）。⛔ 不与「日志里没有失败行」同形（reason 不同）。
  if (unresolvable.length > 0) {
    return {
      evaluated: false,
      reason: `failure-line identity unresolvable for ${unresolvable.length} token(s): ${unresolvable.slice(0, 3).join(", ")}${unresolvable.length > 3 ? " …" : ""}`,
    };
  }
  const entries = order.map((k) => byKey.get(k)!);
  // 文件级标记的吸收（见函数头注释）：该文件另有**日志文本**测试级签名（spec **或 TAP**）⇒ 丢弃那条
  // 没有自己文本身份的 `__PERFILE__`。⛔ 吸收面同时覆盖 spec 与 TAP —— 只认 spec 时 TAP 形态日志里的空
  // marker 会存活（本任务的生产读数）。⛔ token 来源的条目不吸收：那是发射点结构化给出的文本，不是
  // 「读不懂断言」的产物；把它当空值丢掉等于把这条修法关掉（硬规则 3b）。
  const textFiles = new Set(entries.filter((e) => e.fromText).map((e) => e.sig.file));
  const signatures = entries
    .filter((e) => !(e.fromMarker && !e.fromToken && !e.fromText && textFiles.has(e.sig.file)))
    .map((e) => e.sig);
  if (signatures.length > 0) return { evaluated: true, signatures };
  return {
    evaluated: false,
    reason: sawFailureLine ? "failure-lines-without-resolvable-identity" : "no-failure-signature-lines",
  };
}

/** 一条「同 id 但断言文本变了」的红点（AC3 的负控证据面，⛔ 不与「新增 id」同形）。 */
export interface ChangedSignature {
  file: string;
  baselineText: string;
  taskText: string;
}

/** 等价判定（纯函数）。三态取值互不同形（硬规则 3b）：
 *  - `exempt`        —— task 红点集合 ⊆ baseline 红点集合（逐字）⇒ 既存红等价，放行继续；
 *  - `hard-red`      —— 有 task 独有红点（`task-introduced-red`）或同 id 断言文本变化
 *                       （`changed-assertion`）⇒ 拦截；
 *  - `not-evaluated` —— 输入不完整（成因在 reason 里）⇒ 调用方维持改动前的硬红。
 *  ⛔ baseline 比 task **多**不算差（本任务修掉的红点下一轮就不在 task 集合里了）——只拦「变差」方向。
 *
 *  `uncompared` = **文本不可比**的红点（⛔ 不是「比较过且相等」）：两臂的失败记录粒度不同——task 臂的
 *  日志来自 full-suite reporter（`__PERFILE_FAILURE__ <path> failure=<token>`，**文件级**、带断言文本），
 *  baseline 臂是窄重跑（`loop.rerun_command` = `scripts/test.sh <file…>`，不带 sidecar，只有 spec 的
 *  `test at` + `✖ <name>`，**测试级**、只有测试名）。两条签名指向**同一个**红点，但基线侧结构上不提供
 *  断言文本 ⇒ 拿 token 文本去比基线**永远**不等（gap-routine-semantic-dedup-scan-judge-facade-pair 的
 *  生产读数：2 个 develop 自带红、task 臂 4 条签名 / 基线臂 2 条 ⇒ 恒 `changed-assertion`）。
 *  把它们记进 `uncompared` 而不是折进「相等」：判词里必须看得见「这部分没比文本」（硬规则 3b）。 */
export type BaselineEquivalenceVerdict =
  | { kind: "exempt"; unchanged: number; uncompared: FailureSignature[]; signature: string }
  | { kind: "hard-red"; reason: "task-introduced-red" | "changed-assertion"; added: FailureSignature[]; changed: ChangedSignature[]; uncompared: FailureSignature[]; signature: string }
  | { kind: "not-evaluated"; reason: string };

function signatureKey(s: FailureSignature): string {
  return `${s.file}\u0000${s.text}`;
}

/** 失败签名集合的**规范串**（排序后拼接）——电路断路器用它做「同一个签名」的身份。 */
export function failureSignatureSetKey(sigs: FailureSignature[]): string {
  return sigs.map(signatureKey).sort().join("\n");
}

/** 比较 task 树与 baseline 树的失败签名集合（见 BaselineEquivalenceVerdict）。 */
export function compareFailureSignatures(
  task: FailureSignature[],
  baseline: FailureSignature[],
): BaselineEquivalenceVerdict {
  const baseKeys = new Set(baseline.map(signatureKey));
  const baseById = new Map<string, string[]>();
  for (const b of baseline) {
    const l = baseById.get(b.file);
    if (l === undefined) baseById.set(b.file, [b.text]);
    else l.push(b.text);
  }
  // 基线侧**文件级**签名（无 `name`）的存在性——只有它在，才谈得上「同一粒度比文本」。
  const baseHasFileLevel = new Set<string>();
  for (const b of baseline) if (b.name === undefined) baseHasFileLevel.add(b.file);
  // task 侧每个文件的**测试级**签名及其逐字命中数：粒度差的吸收只在这个文件的所有测试级签名都
  // 逐字相等时成立（否则「测试级已经证明变差」，那条文件级签名不得替它开脱）。
  const taskNamed = new Map<string, { total: number; matched: number }>();
  for (const t of task) {
    if (t.name === undefined) continue;
    const g = taskNamed.get(t.file) ?? { total: 0, matched: 0 };
    g.total += 1;
    if (baseKeys.has(signatureKey(t))) g.matched += 1;
    taskNamed.set(t.file, g);
  }
  const added: FailureSignature[] = [];
  const changed: ChangedSignature[] = [];
  const uncompared: FailureSignature[] = [];
  for (const t of task) {
    if (baseKeys.has(signatureKey(t))) continue;
    const baseTexts = baseById.get(t.file);
    // ── 粒度差（⛔ 不是「断言变了」）────────────────────────────────────────────────────────────
    // 这一条签名是**文件级**（`__PERFILE_FAILURE__` token / 空 marker，没有 `name`），而基线侧对同一
    // 文件**一条文件级签名也没有**（窄重跑不带 sidecar）⇒ 基线结构上不提供可比文本。此时若该文件的
    // **测试级**签名在两侧已逐字相等（`matched === total > 0`），这个红点在两边都能提供的最细粒度上
    // 是同一个点 ⇒ 记 `uncompared`（文本没比），⛔ 不记 `changed`（断言变了）也⛔ 不记 `added`（新红）。
    // 三条负控保证它不放宽闸：基线也带文件级签名却文本不同 ⇒ 仍 `changed-assertion`；task 侧该文件
    // 没有任何测试级签名 ⇒ 无从证明同一点 ⇒ 仍 `added`；task 的测试级签名本身就没对上 ⇒ 仍 `changed`。
    if (t.name === undefined && baseTexts !== undefined && !baseHasFileLevel.has(t.file)) {
      const g = taskNamed.get(t.file);
      if (g !== undefined && g.total > 0 && g.matched === g.total) {
        uncompared.push(t);
        continue;
      }
    }
    if (baseTexts !== undefined && !baseTexts.includes(t.text)) {
      changed.push({ file: t.file, baselineText: baseTexts.join(" | "), taskText: t.text });
    } else {
      added.push(t);
    }
  }
  const signature = failureSignatureSetKey(task);
  if (changed.length > 0) return { kind: "hard-red", reason: "changed-assertion", added, changed, uncompared, signature };
  if (added.length > 0) return { kind: "hard-red", reason: "task-introduced-red", added, changed, uncompared, signature };
  return { kind: "exempt", unchanged: task.length - uncompared.length, uncompared, signature };
}

// ── 电路断路器（AC4）：同一任务连续 N 轮撞【同一签名】⇒ 停止自动重派 + 可读的循环死锁诊断 ────────────

/** 一轮「被既存红集合挡住」的读数（耐久载体 `.quay/baseline-red-rounds.jsonl` 的一行）。 */
export interface BaselineRedRound {
  task: string;
  /** 该轮 task 树失败签名集合的规范串（`failureSignatureSetKey`）。 */
  signature: string;
  ts: number;
  /** 被挡住的失败测试文件（诊断里点名）。 */
  blocked: string[];
}

export const BASELINE_RED_ROUNDS_REL = ".quay/baseline-red-rounds.jsonl";

/** 判定时刻对一个 red point 的**新鲜**重测读数。
 *
 *  ⛔ 为什么必须新鲜测、不能从 `BaselineRedRound` / suite 结果里取：那两者记录的是**产生红的那一轮**，
 *  那一刻 checker 按定义就非 0 ⇒ 把它存下来再读出来对「现在是不是还红」零信息（硬规则 4：一个结构上
 *  不可能取假的量不是测量）。
 *  `exit === null` 是独立的第三态（超时 / 项目没声明 rerun 命令 / 命令读不懂 / 进程起不来）——⛔ 与
 *  「仍然红」（非 0）和「已不再红」（0）都不同形（硬规则 3b）。 */
export interface CheckerProbe {
  /** 被探测的 red point（诊断里点名用的同一串，通常是失败测试文件的 repo-relative 路径）。 */
  point: string;
  /** checker 自己的 exit；`null` = 没测成（未评估）。 */
  exit: number | null;
}

export type CircuitBreakerVerdict =
  | { kind: "continue"; consecutive: number }
  | {
      kind: "stop-terminal";
      consecutive: number;
      signature: string;
      peers: string[];
      /** 判据基础（⛔ 不是靠 diagnostic 文本判）：`confirmed-deadlock` = 每个被挡 point 此刻仍然红；
       *  `not-evaluated` = 没测成 ⇒ 停派，但**不得**声称死锁（硬规则 3b）。 */
      basis: "confirmed-deadlock" | "not-evaluated";
      probes: CheckerProbe[];
      diagnostic: string;
    }
  | {
      kind: "re-anchor";
      consecutive: number;
      signature: string;
      /** 此刻 `exit === 0` 的 red point：**已不再红** ⇒ 记录的红集陈旧 ⇒ 欠 re-anchor，不是死锁。 */
      stalePoints: string[];
      probes: CheckerProbe[];
      diagnostic: string;
    };

/** 读耐久载体（坏行跳过；文件缺失 ⇒ []——⛔ 不伪造历史）。 */
export function readBaselineRedRounds(root: string): BaselineRedRound[] {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, BASELINE_RED_ROUNDS_REL), "utf8");
  } catch {
    return [];
  }
  const out: BaselineRedRound[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      const rec = JSON.parse(t) as Partial<BaselineRedRound>;
      if (typeof rec.task !== "string" || typeof rec.signature !== "string" || typeof rec.ts !== "number") continue;
      out.push({ task: rec.task, signature: rec.signature, ts: rec.ts, blocked: Array.isArray(rec.blocked) ? rec.blocked.filter((b): b is string => typeof b === "string") : [] });
    } catch { /* 坏行跳过 */ }
  }
  return out;
}

/** 追加一条读数（best-effort；⛔ 不参与控制流——写失败不改变本轮的 suite 判定）。 */
export function appendBaselineRedRound(root: string, round: BaselineRedRound): void {
  try {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.appendFileSync(path.join(root, BASELINE_RED_ROUNDS_REL), `${JSON.stringify(round)}\n`, "utf8");
  } catch { /* best-effort */ }
}

/** 同一签名连续轮数（含本轮）+ 这些轮共同挡住的 red point 集合。
 *  **单一定义点**：纯函数（写进诊断）与测量侧（决定探测哪几个 point）都从这里取——两处各算一份会让
 *  「诊断点名的」与「实际探测的」不是同一批（硬规则 5b）。 */
export function baselineRedStreak(
  prior: BaselineRedRound[],
  current: BaselineRedRound,
): { consecutive: number; blocked: string[] } {
  const same = prior
    .filter((r) => r.task === current.task && r.ts <= current.ts)
    .sort((a, b) => a.ts - b.ts);
  let consecutive = 1;
  for (let i = same.length - 1; i >= 0; i -= 1) {
    if (same[i].signature !== current.signature) break;
    consecutive += 1;
  }
  // ⛔ 不能写 `same.slice(-(consecutive - 1))`：`consecutive === 1` 时 `slice(-0)` 返回**整个**数组。
  const streak = same.slice(Math.max(0, same.length - (consecutive - 1)));
  const blocked = [...new Set([...current.blocked, ...streak.flatMap((r) => r.blocked)])].sort();
  return { consecutive, blocked };
}

/** 电路断路器判定（纯函数，⛔ 不读盘、不 spawn）：同一任务**连续** `cap` 轮（含本轮）撞同一签名 ⇒
 *  stop-terminal 或 re-anchor。
 *  `cap` 建议与 `RETRY_CAP_DEFAULT` 对齐（调用方传 `maxRetries`）。`allRounds` 供诊断点名**同签名的
 *  其它任务**（三方死锁的「哪几个任务」半边）——缺省只报本任务。⛔ 只判「签名不变」；签名一变即重置
 *  连续计数（那说明是另一堵墙，交给既有重试上限路径）。
 *
 *  `checkerProbes` = 调用方在**判定时刻新鲜测**出来的逐 point exit（见 `CheckerProbe`）。三态聚合，
 *  **优先级不可调换**（`0` 压过 `null`；空数组按 `null` 处理，⛔ 不回落成「确认死锁」）：
 *    ① 任一 `exit === 0` ⇒ `re-anchor`（记录的红集已陈旧，死锁不成立，重锚是安全动作）；
 *    ② 否则 probes 为空 / 任一 `exit === null` ⇒ `stop-terminal` + `basis:"not-evaluated"`（⛔ 无死锁判词）；
 *    ③ 否则（全部非 0 且至少一条）⇒ `stop-terminal` + `basis:"confirmed-deadlock"` + 死锁诊断。 */
export function decideBaselineRedCircuitBreaker(
  prior: BaselineRedRound[],
  current: BaselineRedRound,
  cap: number,
  allRounds: BaselineRedRound[] = [],
  checkerProbes: CheckerProbe[] = [],
): CircuitBreakerVerdict {
  const { consecutive, blocked } = baselineRedStreak(prior, current);
  if (!(cap >= 1) || consecutive < cap) return { kind: "continue", consecutive };
  const peers = [...new Set(
    allRounds
      .filter((r) => r.task !== current.task && r.signature === current.signature)
      .map((r) => r.task),
  )].sort();
  const probeText = checkerProbes.length === 0
    ? "(没有可探测的 red point)"
    : checkerProbes.map((p) => `${p.point}=${p.exit === null ? "未评估" : `exit ${p.exit}`}`).join(", ");
  // ① 陈旧已被证实 ⇒ 重锚（⛔ 优先级最高：0 压过 null）。
  const stalePoints = [...new Set(checkerProbes.filter((p) => p.exit === 0).map((p) => p.point))].sort();
  if (stalePoints.length > 0) {
    const diagnostic = [
      `欠 re-anchor，不是死锁: task ${current.task} 连续 ${consecutive} 轮撞同一签名，但判定时刻新鲜重测发现已有点不再红`,
      `(checker exit 0 ⇒ 记录的红集陈旧，死锁不成立). Probed at decision time: ${probeText}.`,
      `Stale red points (此刻已不再红): ${stalePoints.join(", ")}.`,
      `Suggested resolution: 重锚这条任务的既存红基线/台账后重派（⛔ 不按死锁排序人工裁决落地顺序）；红集刷新后若仍同签名受阻，下一轮才会落到确认死锁判词。`,
      `⛔ The gates were NOT relaxed: every new/changed red point still hard-fails this task (baseline-equivalence exemption never covers a red the task introduced).`,
    ].join(" ");
    return { kind: "re-anchor", consecutive, signature: current.signature, stalePoints, probes: checkerProbes, diagnostic };
  }
  // ② 没测成 ≠ 确认死锁（硬规则 3b）：停派，但诊断里必须留「未评估」，⛔ 不得写死锁判词。
  if (checkerProbes.length === 0 || checkerProbes.some((p) => p.exit === null)) {
    const missing = checkerProbes.filter((p) => p.exit === null).map((p) => p.point).sort();
    const diagnostic = [
      `未评估（not evaluated）: task ${current.task} 连续 ${consecutive} 轮撞同一签名，但「这些 red point 此刻是否仍然红」没测成`,
      `⇒ ⛔ 不判定为死锁。Probed at decision time: ${probeText}.`,
      checkerProbes.length === 0
        ? `没有可探测的 red point（记录里没有归因到任何文件）——停派，但没有「仍然红」的读数。`
        : `无法获得读数的 red point: ${missing.join(", ")}（超时 / 项目未声明 rerun 命令 / 命令读不懂 / 进程起不来）。`,
      `Suggested resolution: 先把逐 point 的 checker 跑成可读（声明 loop.rerun_command 或人工确认这些红点是否还在），再决定是重锚还是排序裁决。`,
      `⛔ The gates were NOT relaxed: every new/changed red point still hard-fails this task (baseline-equivalence exemption never covers a red the task introduced).`,
    ].join(" ");
    return { kind: "stop-terminal", consecutive, signature: current.signature, peers, basis: "not-evaluated", probes: checkerProbes, diagnostic };
  }
  // ③ 全部非 0 且至少一条 ⇒ 死锁（原有的判词与诊断，逐字保留）。
  const diagnostic = [
    `LOOP DEADLOCK: task ${current.task} has been blocked by the SAME pre-existing red set for ${consecutive} consecutive fan-in rounds`,
    `(signature unchanged across rounds). Blocked red points: ${blocked.length > 0 ? blocked.join(", ") : "(none attributed)"}.`,
    peers.length > 0
      ? `Other tasks blocked by the identical red set: ${peers.join(", ")} — each of these tasks fixes a red point OUTSIDE the blocked set, so they are mutually landing gates (none can produce a green full suite while the others' reds remain).`
      : `No other task in the carrier shares this signature yet — if more arrive, they are mutually landing gates.`,
    `Suggested resolution: land ANY ONE of them first (each one's own fix is outside the blocked set, so the red set does not grow); the others' blocked sets then shrink by that red point and they land in turn. If a landing still makes it worse, a human must decide the order.`,
    `⛔ The gates were NOT relaxed: every new/changed red point still hard-fails this task (baseline-equivalence exemption never covers a red the task introduced).`,
  ].join(" ");
  return { kind: "stop-terminal", consecutive, signature: current.signature, peers, basis: "confirmed-deadlock", probes: checkerProbes, diagnostic };
}

// ── 判定时刻的新鲜测量（I/O 侧；纯函数 `decideBaselineRedCircuitBreaker` ⛔ 不读盘、不 spawn）──────

/** 逐 point 的墙钟上限。依据：checker = 项目自己声明的 `loop.rerun_command`（本仓库是
 *  `bash {worktree}/scripts/test.sh {files}`），该入口带 ~25s 固定静态检查开销、单文件实测 32s
 *  （2026-10-11 读数，见 `.quay/config.yml` 的 rerun_command 注释）⇒ 90s ≈ 2.8× 余量；再小就等于
 *  把「慢机」记成「未评估」。 */
export const CHECKER_PROBE_TIMEOUT_MS = 90_000;

/** 一次判定最多**同步**探测几个 point。超出的保持 `exit: null`（未评估），⛔ 不截断成「仍然红」。 */
export const CHECKER_PROBE_MAX_POINTS = 3;

/** 一次判定的总预算（所有点合计）。断路器跑在 driver 的 worker 终态记账路径上且是同步的 ⇒ 必须有
 *  上界：`MAX_POINTS × TIMEOUT` 的理论上限 270s 被它压到 180s，超预算的剩余点直接 `null`（未评估）。
 *  ⛔ 判据宁可「未评估」也不让断路器自己变成卡死点。 */
export const CHECKER_PROBE_TOTAL_BUDGET_MS = 180_000;

/** 测量侧的测试缝（生产上全部缺省）。 */
export interface BaselineRedProbeOptions {
  /** 逐点 checker 的 argv 模板（`{worktree}` / `{files}` 占位符，与 `loop.rerun_command` 同形）。
   *  缺省 ⇒ 用本工作区 `.quay/config.yml` 声明的 `loop.rerun_command`。 */
  probeCommand?: string[];
  probeTimeoutMs?: number;
  probeBudgetMs?: number;
  maxProbePoints?: number;
}

/** 同步跑一次 checker，返回**它自己的** exit；`null` = 没测成。
 *  ⛔ 永不抛（spawn 失败 / 墙钟超时 / 被信号杀死 ⇒ `null`）：测量失败不得把异常抛进 driver 的终态
 *  记账路径，也不得伪装成「仍然红」（非 0）或「已不红」（0）。 */
function runCheckerProbe(argv: string[], timeoutMs: number): number | null {
  let r: ReturnType<typeof spawnSync>;
  try {
    r = spawnSync(argv[0], argv.slice(1), {
      // stdio 全忽略：没有管道就不会出现「孙进程持管道 ⇒ 返回被拖住」的失败模式（只关心 exit）。
      stdio: ["ignore", "ignore", "ignore"],
      timeout: timeoutMs,
      killSignal: "SIGKILL",
      // detached ⇒ 子进程自成进程组。spawnSync 的超时只杀**直接**子进程，孙进程会存活继续跑
      // ⇒ 下面按组补一刀（与 mechSh 的组 kill 同因）。
      detached: true,
    });
  } catch {
    return null;
  }
  if (r.error != null || r.status === null) {
    try { if (typeof r.pid === "number" && r.pid > 0) process.kill(-r.pid, "SIGKILL"); } catch { /* 已退出 */ }
    return null;
  }
  return r.status;
}

/** 对一批 red point 逐个**新鲜测量**（判定时刻跑；⛔ 不从 `BaselineRedRound` 取历史 exit —— 见
 *  `CheckerProbe` 头注释）。三重上界：点数额、总预算、逐点墙钟。
 *  未声明/读不懂 rerun 命令的 point ⇒ `exit: null`（未评估），⛔ 不伪造一个「仍然红」。 */
export function probeBlockedRedPoints(
  root: string,
  points: string[],
  opts: BaselineRedProbeOptions = {},
): CheckerProbe[] {
  const perPoint = opts.probeTimeoutMs ?? CHECKER_PROBE_TIMEOUT_MS;
  const maxPoints = Math.max(0, opts.maxProbePoints ?? CHECKER_PROBE_MAX_POINTS);
  const deadline = Date.now() + Math.max(0, opts.probeBudgetMs ?? CHECKER_PROBE_TOTAL_BUDGET_MS);
  const out: CheckerProbe[] = [];
  for (const point of points) {
    if (out.length >= maxPoints) { out.push({ point, exit: null }); continue; }
    const remaining = deadline - Date.now();
    if (!(remaining > 0)) { out.push({ point, exit: null }); continue; }
    let argv: string[] | null;
    if (opts.probeCommand !== undefined) {
      argv = applyFileTemplate(opts.probeCommand, { worktree: root, files: [point] });
    } else {
      const resolved = resolveRerunCommand(root, root, [point]);
      argv = resolved.kind === "run" ? resolved.argv : null;
    }
    if (argv === null || argv.length === 0) { out.push({ point, exit: null }); continue; }
    out.push({ point, exit: runCheckerProbe(argv, Math.min(perPoint, remaining)) });
  }
  return out;
}

/** 驱动侧入口：本任务当前的「既存红死锁」读数（供 worker-driver 决定是否停派）。
 *  无记录 / 未达上限 ⇒ `{ kind:"continue", consecutive }`。
 *  **达上限时才测量**（测量有代价）：先判连续轮数，够 cap 才逐 red point 新鲜重测，再把读数交给
 *  纯函数聚合。 */
export function baselineRedDeadlockReading(
  root: string,
  taskId: string,
  cap: number,
  nowMs: number = Date.now(),
  probeOpts: BaselineRedProbeOptions = {},
): CircuitBreakerVerdict {
  const all = readBaselineRedRounds(root);
  const rounds = all.filter((r) => r.task === taskId);
  if (rounds.length === 0) return { kind: "continue", consecutive: 0 };
  const current = rounds.reduce((a, b) => (b.ts >= a.ts ? b : a));
  // ⛔ `prior` 必须排除本轮自身：把它也当 prior 会让连续计数多算一轮（2 轮就撞 cap 3），诊断里的
  // 「连续 N 轮」同样虚报——一个只说「连撞 3 轮」却只发生过 2 轮的判词，读者无法与真死锁区分。
  const prior = rounds.filter((r) => r !== current);
  const streak = baselineRedStreak(prior, current);
  if (!(cap >= 1) || streak.consecutive < cap) return { kind: "continue", consecutive: streak.consecutive };
  const probes = probeBlockedRedPoints(root, streak.blocked, probeOpts);
  return decideBaselineRedCircuitBreaker(prior, current, cap, all.filter((r) => r.task !== taskId), probes);
}

// ── 当前 develop 红签名集（`.quay/develop-red-set.json`）——「某个红**消失**了」的机械信号 ────────────
//
// 缺陷（gap-develop-red-set-writer）：上一节的 `.quay/baseline-red-rounds.jsonl` 是 **append-only**、
// 按 task 记「见到红」的台账 ⇒ 它**没有「红消失」事件**，读不出「当前 develop 上哪些红还在」。而 cockpit
// 救援类的第一个自动候选要的正是「develop 上对应红签名已消失」这个**机械**信号（LLM 判「阻塞已修」的
// AUC 0.557、无零误挂阈值 ⇒ 不能靠语义判），所以另立一份**可增可减**的快照载体。
//
// 分工（本任务 AC4「写者只有 driver 进程」）——**观测在本文件，落盘在 `worker-driver.ts`**：
//   · 本文件只产出 `DevelopRedObservation`（纯数据，随 fan-in 结果回传，⛔ 不写任何文件）；
//   · 唯一的写调用点在 `worker-driver.ts` 的 `--mechanical-fan-in` 入口（driver spawn 的那个 fan-in
//     进程）⇒「fleet 只读、写者只有 driver」是结构性的，不是注释里的约定；`plugin/test/
//     develop-red-set.test.mjs` 的 AC4 用例按调用点数与只读不写两条判据守着它。
//
// ⛔ 载体位置不可另造：就在 `.quay/` 下（与 baseline-red-rounds / full-suite-state 同族），
//    ⛔ 不在 `.quay/` 之外复制一份。

/** 当前 develop 红签名集的载体（workspace 根相对路径）。 */
export const DEVELOP_RED_SET_REL = ".quay/develop-red-set.json";

/** 载体里的一条红签名。`key` 是**身份**，`lastSignature` 只是参考。 */
export interface DevelopRedEntry {
  /** `<test file>::<test name>`（见 `developRedKey`）。 */
  key: string;
  /** 该 key 归属的测试文件（repo-relative；数组是为了让「一个 key 被多个文件共享」时仍可判移除）。 */
  files: string[];
  /** 首次被观测为红（ISO）。 */
  firstSeenAt: string;
  /** 最近一次被观测为红（ISO）。 */
  lastSeenAt: string;
  /** 观测到它时被挡住的 fan-in 任务（去重排序）。 */
  blockedTasks: string[];
  /** 原始签名文本（含断言正文 / 错误码）——**仅供人读**，⛔ 不参与身份。 */
  lastSignature: string;
}

/** 基线评估态（`gap-develop-red-set-empty-conflates-clean-with-not-evaluated`）。
 *
 *  病：旧载体只有 `{develop, evaluatedAt, reds}` ⇒ **`reds: []` 同时**表示「基线跑过且全绿」与
 *  「基线压根没评估成 / 被 OOM 杀 / 被 watchdog 杀」。fleet 与转发层按 `reds: []` 分叉 ⇒ 一个没评估成
 *  的窗口读成「develop 干净的」⇒ 硬规则 3b 的原型（两种不同的世界共用一个取值）。
 *
 *  ⇒ 三值显式落盘，**三者互不相等**：
 *    · `clean`         —— 一次**完整**的基线评估跑过，develop 上零红；
 *    · `reds`          —— 一次**完整**的基线评估跑过，develop 上有红（`reds` 非空）；
 *    · `not-evaluated` —— 这次没拿到可用读数（OOM / 不完整 / watchdog / 声明缺失 …），成因在
 *                        `reasonKind` + `reason` 里；`reds` 是**上一次已知**的红集，⛔ 不是「现在没有红」。
 *  ⛔ 三者不得互相折叠：`not-evaluated` 既不是「本任务引入了红」，也不是「基线是干净的」。 */
export type DevelopRedState = "clean" | "reds" | "not-evaluated";

/** `not-evaluated` 的**成因 token**（闭集；AC3：三类主因必须可区分，⛔ 不是共用一个 null）。
 *  `oom-killed` / `incomplete` / `watchdog-killed` 是 AC3 点名的三类；其余是同一族的其它未评估成因
 *  （⛔ 不与「跑了且红」同形，也⛔ 不与「跑了且绿」同形）。 */
export type DevelopRedReasonKind =
  | "oom-killed"
  | "incomplete"
  | "watchdog-killed"
  | "spawn-failed"
  | "baseline-worktree-add-failed"
  | "baseline-prebuild-failed"
  | "no-baseline-rerun-command"
  | "task-side-signatures-unevaluable"
  /** 任务侧 suite 日志读得懂、但它**一条失败测试行都没有** ⇒ 这一轮的红不是测试级失败
   *  （静态相位红 / 被判 void 的轮次 / 退出码红），基线树上没有可重跑的对象 ⇒ **develop 没有被观测**。
   *  ⛔ 与 `task-side-signatures-unevaluable`（有失败行却归因不出 / 日志读不出）**不同形**：那一条是
   *  「输入读不懂」，这一条是「输入读懂了、里面没有失败」——两者的处置不同（见
   *  `markDevelopRedNotEvaluated`：本条不推进连续非 clean 计数）。 */
  | "no-task-side-failures"
  | "baseline-side-signatures-unevaluable"
  | "missing-develop-sha"
  | "baseline-ab-error"
  | "legacy-carrier-no-state"
  /** `gap-develop-red-set-honest-not-evaluated-on-green-round` —— 绿轮**没有**观测源：
   *  suite 真跑过且终态绿 ⇒ 本轮**从不进** A/B ⇒ 载体这一轮没有被重新测量。
   *  ⛔ 与「进了 A/B 但没读成」（上面那一族）不同形：这里的成因是**没有发生测量**，不是测量失败。 */
  | "no-observation-on-green-round";

/** 载体的完整形状（fleet 侧按此反序列化）。
 *  ⚠️ `state` / `reasonKind` / `reason` 是**新增**字段：旧读者忽略它们 ⇒ 仍会把 `not-evaluated`
 *  读成 `reds: []`（本仓外的 fleet 消费面需要它自己的任务跟进，见本任务 Evidence）。 */
export interface DevelopRedSet {
  /** 这份快照描述的 develop SHA（基线重跑实际跑的那棵树）。 */
  develop: string;
  /** 基线树起自哪个 ref（`develop` / `goal/<id>` / …）。
   *
   *  ⛔ `develop` 是一个 SHA，**说不出它是不是 develop 这条线**；本字段补的就是这一维。缺字段（旧载体）
   *  = 出处未知，⛔ 不得读成 "develop"（硬规则 6：缺值 = 未查）。
   *  WHY 需要它：一条红只在「观测它的树是 develop 的后代」时才可被移除（`developAdvanced`）。若观测
   *  发生在**另一条线**（goal 分支）上，那个 SHA 永远不是 develop 的祖先 ⇒ 那条红**结构上不可删除**
   *  ⇒ 年龄无限增长 ⇒ 立出没有红可修的任务。本字段让 driver 能把「回卷（仍是 develop 这条线，
   *  ⛔ 不删）」与「外线（从来不是 develop，可以按重跑证据删除）」分开
   *  （见 `maintainDevelopRedSet` 的 `foreignBase`）。 */
  baseRef: string | null;
  /** 观测时刻（ISO）。 */
  evaluatedAt: string;
  /** 基线评估态（见 `DevelopRedState`）。⛔ 缺这个字段的旧载体**不得**被读成 `clean`。 */
  state: DevelopRedState;
  /** 成因 token；⛔ 当且仅当 `state === "not-evaluated"` 时非 null（另外两态恒 `null`）。 */
  reasonKind: DevelopRedReasonKind | null;
  /** 成因的**逐字**说明（含计数/细节），落盘可读；⛔ 当且仅当 `state === "not-evaluated"` 时非空。 */
  reason: string | null;
  reds: DevelopRedEntry[];
  /** 派生读数（`gap-develop-red-set-no-priority-signal` AC1）：每次求值都落一份。
   *  ⛔ `null` 只表示「这份载体没有读数」（旧载体 / 读数被刻意关掉的变异臂）——它与 `clean` 的
   *  「读数 = 0」不是一回事（硬规则 3b / 6）。 */
  reading: DevelopRedSetReading | null;
  /** 阈值动作记录（AC2/AC3）：`crossed` 是读数驱动出的判定，`action` 是 driver **实际做了什么**。
   *  ⛔ `crossed:false` 时 `action` 恒 `none`、`taskId` 恒 `null`（自洽，⛔ 不出现「没越线却立了案」）。 */
  prioritySignal: DevelopRedPrioritySignalRecord | null;
}

/** develop 基线的**连续非 clean 读数**（AC1）。
 *
 *  病（本任务的 Finding）：载体有三态，但没有任何东西把「develop 自己连续多轮非 clean」变成可读的量
 *  ⇒ 4 小时窗口里 17/18 轮 suite 红、14 次 baseline-red-exempt 照常落地，**没有优先修信号**。
 *
 *  ⛔ 三态下都可区分（AC1 的判据）：
 *    · `clean`         ⇒ `consecutiveNonClean = 0` ∧ `nonCleanSince = null` ∧ `ageMinutes = null`；
 *    · `reds`          ⇒ `consecutiveNonClean ≥ 1` ∧ `nonCleanSince ≠ null` ∧ `state = "reds"`；
 *    · `not-evaluated` ⇒ `consecutiveNonClean ≥ 1` ∧ `nonCleanSince ≠ null` ∧ `state = "not-evaluated"`。
 *  ⇒ 「连续非 clean」按字面计（`state !== "clean"`）：一次读不懂的评估**不把读数归零**（那正是前一个
 *  任务消灭的折叠），但它与 `reds` 仍由 `state` 分开。
 *
 *  ⚠️ 唯一的**计数例外**（`no-task-side-failures`，2026-12-14 补）：那一轮 develop 基线树上一个文件都
 *  没跑过（任务侧日志里没有失败测试行）⇒ 它不是「develop 又红了一轮」，计数**原样沿用**
 *  （`carryDevelopRedReading`）。`state` 仍是 `not-evaluated`——「没观测」与「干净」不被折叠，归零只能由
 *  一次 `clean` 求值做。
 *
 *  ⛔ 旧载体没有这份读数 ⇒ 连续计数**从 1 起算**，⛔ 不伪造「已经连续 N 轮」（硬规则 6：缺值 = 未查）。 */
export interface DevelopRedSetReading {
  /** `state !== "clean"` 的连续求值次数；一次 `clean` 归零。 */
  consecutiveNonClean: number;
  /** 当前非 clean 连续段的第一次求值时刻（ISO）；`consecutiveNonClean === 0` 时恒 `null`。 */
  nonCleanSince: string | null;
  /** `nonCleanSince` → 本次 `evaluatedAt` 的整分钟数；`clean` / 时间戳读不懂 ⇒ `null`（⛔ 不伪造 0）。 */
  ageMinutes: number | null;
  /** 本次求值的载体态（三值）——读数自身携带它，消费方不必回头读 `state` 才能区分三态。 */
  state: DevelopRedState;
}

/** 阈值（AC2 的「声明阈值」）。⛔ 数值有理由，不是随手取的：
 *  · `consecutiveNonClean = 3` —— 本轮窗口里同一段 red 连续被 ≥3 次完整 fan-in 观测到，就足以把
 *    「这是基线自己的红」与「一次偶发」分开（baseline-red-exempt 本身是逐字相等判据，偶发红不会连续
 *    三份基线重跑给出同一 key 集）；
 *  · `ageMinutes = 60` —— 与 suite 轮次节奏同阶（实测单轮数十分钟）：红超过 1 小时仍未修，就已远超
 *    一次「等下一轮自然转绿」的期待，但远小于本 Finding 里实际发生的 4 小时。 */
export const DEVELOP_RED_PRIORITY_THRESHOLDS: DevelopRedPriorityThresholds = {
  consecutiveNonClean: 3,
  ageMinutes: 60,
};

export interface DevelopRedPriorityThresholds {
  consecutiveNonClean: number;
  ageMinutes: number;
}

/** 阈值动作的词表（闭集；⛔ 不用 `null`/`false` 兼表两件事 —— 硬规则 3b）。
 *  · `none`           —— 读数没越线（或没有读数）⇒ 什么都不做（AC2 的下臂）；
 *  · `filed`          —— 本轮真的经 Provider ABI 立了一条 `priority:p1` 基线修复任务；
 *  · `already-filed`  —— 本连续段已经立过（载体里 `taskId` 仍在），⛔ 不重复立案；
 *  · `filing-failed`  —— 尝试立案但失败，`reason` 是逐字失败原因（读不懂 ≠ 已处理）；
 *  · `already-attempted` —— 本连续段此前已尝试过，且失败原因是**解析不出 task store CLI**
 *    （`cli-not-resolvable`）。它与 `filing-failed` 的区别是**世界不同**：后者是「这一次失败、下次
 *    可能成」，前者是「同一段里重试同一份解析只会原样重现」⇒ 本段不再 spawn（`taskId` 仍 null，
 *    `reason` 保留逐字原因，⛔ 不伪装成 `filed`/`already-filed`）。 */
export type DevelopRedPriorityAction = "none" | "filed" | "already-filed" | "filing-failed" | "already-attempted";

/** 阈值判定**被抑制**的成因（闭集；⛔ 与「低于阈值」不同形 —— 硬规则 3b）。
 *
 *  目前唯一取值 `no-observation-on-green-round`：绿轮（suite 真跑过、终态绿）既**没有**观测 develop，
 *  也**没有任何已知红点** ⇒ 「develop 红太久、该优先修」这条判定的**对象不存在**。此时按年龄越线只会
 *  立出一条没有红文件可修的假任务（2026-12-15T08:22Z 生产：绿轮从 clean 起算把连续段写成 1，
 *  84 分钟后 `ageMinutes >= 60` 越线，立了 `gap-develop-baseline-fix-20261215t0822z`，而载体 `reds: []`）。
 *  ⛔ 不折成 `crossed:false` 的「低于阈值」臂：后者只需再等一轮，前者说明这条轴这一轮**根本没有输入**，
 *  两者的处置不同（硬规则 3b：两种世界不得共用同一个取值）。
 *  ⛔ 只抑制「绿轮 + 零已知红」这一格：`oom-killed` / `incomplete` / `task-side-signatures-unevaluable`
 *  等轮次里 suite 确实红了（只是没读成），那条「修基线/修评估」的升级信号仍然有效。 */
export type DevelopRedPrioritySuppression = "no-observation-on-green-round";

/** 载体里的**具名动作记录**（AC2/AC3）：判定 + 动作 + 身份，一次求值一条，落在同一个载体里
 *  （⛔ 不另造第二个红集载体 —— 本任务约束）。 */
export interface DevelopRedPrioritySignalRecord {
  threshold: DevelopRedPriorityThresholds;
  crossed: boolean;
  triggeredBy: Array<"consecutiveNonClean" | "ageMinutes">;
  /** 判定被抑制的成因；`null` ⇒ 判定照常按阈值算。⛔ 抑制不是「没越线」的同义词（见类型注释）。 */
  suppressed: DevelopRedPrioritySuppression | null;
  /** 作出该判定的求值时刻（ISO）。 */
  at: string;
  action: DevelopRedPriorityAction;
  /** 立出的任务 id（`filed` / `already-filed` 时非空；其余恒 `null`）。 */
  taskId: string | null;
  /** `filing-failed` / `already-attempted` 的逐字原因；其余恒 `null`。 */
  reason: string | null;
  /** 动作尝试的时刻（ISO）；`action === "none"` 时恒 `null`。 */
  actedAt: string | null;
}

/** 一条**观测到的**红点（`FailureSignature` 的投影）：身份三件套。 */
export interface DevelopRedPoint {
  key: string;
  file: string;
  signature: string;
}

/** 一轮**评估成功**的观测（fan-in 的 baseline-red A/B 侧产出的**纯数据**；⛔ 本文件不落盘）。
 *  ⛔ `state` 是判别键：`not-evaluated` 的观测是另一种形状（见 `DevelopRedNotEvaluated`），
 *  它**没有** `points` / `evaluatedFiles` —— 「没评估成」在**类型上**就拿不到「零红」这个读数。 */
export interface DevelopRedObservation {
  state: "evaluated";
  /** 基线重跑所在的 develop SHA（⛔ 空串/缺字段 = 这一轮没有可用观测）。 */
  develop: string;
  /** 基线树是从**哪个 ref** 起出来的（= 本轮的 `mergeTarget`）。
   *
   *  病（`gap-develop-baseline-fix-20261229t2303z` 的实测）：A/B 的基线树 `git worktree add --detach
   *  <dir> mergeTarget`，而 goal 任务的 `mergeTarget` 是 `goal/<GOAL-ID>`（`resolveTaskMergeTarget`）。
   *  旧写法把那次 `HEAD` 无条件当成「develop」写进本载体 ⇒ 2026-12-29T22:54Z/23:43Z 两轮
   *  `gap-ac1064-…` 的 goal-分支观测（`aff833b…`，goal 分支上 `goal-store-types.ts` = 454 行）被记成
   *  develop 红，而 `aff833b…` 根本不在 develop 的祖先链上 ⇒ 移除判据 `developAdvanced` **永远**为假
   *  ⇒ 那条红不可删除、年龄无限增长 ⇒ 阈值 60 分钟越线，立出一条没有红可修的任务。
   *  ⛔ 缺字段（旧数据）= 出处未知，不得读成 "develop"。 */
  baseRef?: string | null;
  evaluatedAt: string;
  /** 做这次观测的 fan-in 任务（进 `blockedTasks`）。 */
  task: string;
  /** 在 develop 基线树上观测到的红点。 */
  points: DevelopRedPoint[];
  /** 本轮**真的在 develop 基线树上跑过**的测试文件（= 重跑目标清单）。
   *  ⛔ 移除判据只认这个集合：一个文件没跑过，它的 key 就**没有**被评估过（硬规则 3b）。 */
  evaluatedFiles: string[];
}

/** 一轮**没评估成**的观测（同一个 A/B 侧产出，形状**故意不同**）。
 *  这是本任务的核心半边：认不出「没评估成」的调用方只能把它写成 `reds: []`。 */
export interface DevelopRedNotEvaluated {
  state: "not-evaluated";
  /** 做这次观测的 fan-in 任务。 */
  task: string;
  /** 这次**尝试**的时刻（ISO）——⛔ 不是「上次成功评估的时刻」。 */
  evaluatedAt: string;
  /** 成因闭集 token（三类主因 `oom-killed` / `incomplete` / `watchdog-killed` 互不相等）。 */
  reasonKind: DevelopRedReasonKind;
  /** 成因的逐字说明（含计数/细节），非空。 */
  reason: string;
  /** 若这一轮其实知道基线树在哪个 SHA 上，就带上（不知道 ⇒ 省略；⛔ 不伪造）。 */
  develop?: string;
}

/** A/B 侧回传给 driver 的两种「非 null」读数。`null`（调用方表达）= 这一轮**没进 A/B**（不适用），
 *  ⛔ 与 `not-evaluated`（进了、但没读成）不同形。 */
export type DevelopRedReading = DevelopRedObservation | DevelopRedNotEvaluated;

/** 签名文本落盘的长度上限——载体是给人/机器读的参考面，⛔ 不让一条巨大的断言正文把文件撑爆。 */
const DEVELOP_RED_SIGNATURE_MAX = 400;

/** 红点的**身份**：`<test file>::<test name>`。
 *  ⛔ 断言正文**不进**身份——数字一动（ratchet `1642→1688` → `1642→1690`）仍是同一个红点；把正文算进
 *  key 会让「还在红」被读成「旧的消失了 + 来了一个新的」⇒ 假重派（本任务 Plan 第 2 条）。
 *  spec 形态读不到测试名时（`name` 缺键）退化为**文件级**身份 `<file>::`——它仍不含断言正文，
 *  且文件级红本身就是「这个文件在 develop 上是红的」这一可判事实。 */
export function developRedKey(sig: FailureSignature): string {
  return `${sig.file}::${sig.name ?? ""}`;
}

/** 失败签名集合 → 观测点集合（去重 by key：同一 key 的多条签名只保留第一条的签名文本作参考）。 */
export function developRedPoints(sigs: FailureSignature[]): DevelopRedPoint[] {
  const byKey = new Map<string, DevelopRedPoint>();
  for (const s of sigs) {
    const key = developRedKey(s);
    if (byKey.has(key)) continue;
    byKey.set(key, { key, file: s.file, signature: s.text.slice(0, DEVELOP_RED_SIGNATURE_MAX) });
  }
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** 载体读取三态（硬规则 3b）：文件缺失 / 读不懂 / 行坏 ⇒ `evaluated:false`，⛔ 不与「空红集」同形
 *  （后者是 `evaluated:true` + `reds: []`，含义是「develop 上没有红」）。 */
export type DevelopRedSetRead =
  | { evaluated: true; set: DevelopRedSet }
  | { evaluated: false; reason: string };

/** 成因 token 的闭集（读侧校验用）。⛔ 不在这里就「猜一个」：不认识 ⇒ 读不懂（硬规则 3b）。 */
const DEVELOP_RED_REASON_KINDS: ReadonlySet<string> = new Set<DevelopRedReasonKind>([
  "oom-killed", "incomplete", "watchdog-killed", "spawn-failed", "baseline-worktree-add-failed",
  "baseline-prebuild-failed",
  "no-baseline-rerun-command", "task-side-signatures-unevaluable", "no-task-side-failures",
  "baseline-side-signatures-unevaluable",
  "missing-develop-sha", "baseline-ab-error", "legacy-carrier-no-state",
  "no-observation-on-green-round",
]);

/** 读载体（fleet 侧只读入口，本文件里**唯一**碰这个载体的读函数）。
 *
 *  ⚠️ 返回值里的 `evaluated` 描述的是**这个文件能否解析**（文件缺失 / 坏 JSON / 坏行），
 *  ⛔ **不是**「基线评估成功与否」——后者是 `set.state`，两者是不同的量（本任务的 DoD 红线②）。
 *
 *  旧载体（没有 `state` 字段）⇒ `state: "not-evaluated"` + `reasonKind: "legacy-carrier-no-state"`：
 *  一份说不出自己评估态的载体**不可能**被读成 `clean`（硬规则 6：缺值 = 未查）。
 *
 *  ⛔ 纯读：不创建、不改写、不 touch 文件——「fleet 只读」这条不变式的可测半边就是这个函数的行为。 */
export function readDevelopRedSet(root: string): DevelopRedSetRead {
  let text: string;
  try {
    text = fs.readFileSync(path.join(root, DEVELOP_RED_SET_REL), "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    return { evaluated: false, reason: code === "ENOENT" ? "missing-file" : `read-failed: ${code ?? String(e)}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { evaluated: false, reason: "unparsable-json" };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { evaluated: false, reason: "not-an-object" };
  const obj = raw as Record<string, unknown>;
  if (typeof obj.develop !== "string" || obj.develop.trim() === "") return { evaluated: false, reason: "missing-develop" };
  if (typeof obj.evaluatedAt !== "string" || obj.evaluatedAt.trim() === "") return { evaluated: false, reason: "missing-evaluatedAt" };
  if (!Array.isArray(obj.reds)) return { evaluated: false, reason: "missing-reds" };
  // ── 基线树的出处（`baseRef`）——**可选**字段：旧载体没有它 ⇒ `null`（= 出处未知，⛔ 不猜成 develop）──
  let baseRef: string | null = null;
  if (obj.baseRef !== undefined && obj.baseRef !== null) {
    if (typeof obj.baseRef !== "string" || obj.baseRef.trim() === "") {
      return { evaluated: false, reason: "bad-baseRef" };
    }
    baseRef = obj.baseRef;
  }
  // ── 评估态（本任务新增）──────────────────────────────────────────────────────────────────────
  // ⛔ 缺 `state` 的旧载体**不得**默认成 `clean`（那正是本任务要消灭的折叠）；它落进 `not-evaluated`，
  //    成因 token 自成一类 `legacy-carrier-no-state`，与三类主因互不相等。
  let state: DevelopRedState;
  let reasonKind: DevelopRedReasonKind | null;
  let reason: string | null;
  if (obj.state === undefined) {
    state = "not-evaluated";
    reasonKind = "legacy-carrier-no-state";
    reason = "carrier has no `state` field: this snapshot cannot distinguish 'evaluated and clean' from 'not evaluated'";
  } else {
    if (obj.state !== "clean" && obj.state !== "reds" && obj.state !== "not-evaluated") {
      return { evaluated: false, reason: `bad-state: ${JSON.stringify(obj.state)}` };
    }
    state = obj.state;
    if (state === "not-evaluated") {
      if (typeof obj.reasonKind !== "string" || !DEVELOP_RED_REASON_KINDS.has(obj.reasonKind)) {
        return { evaluated: false, reason: "not-evaluated-without-reasonKind" };
      }
      if (typeof obj.reason !== "string" || obj.reason.trim() === "") {
        return { evaluated: false, reason: "not-evaluated-without-reason" };
      }
      reasonKind = obj.reasonKind as DevelopRedReasonKind;
      reason = obj.reason;
    } else {
      // 另两态的 `reason*` 必须是 null（⛔ 不允许「clean 但带着一个 reason」这种可两边读的形状）。
      if (obj.reasonKind != null || obj.reason != null) {
        return { evaluated: false, reason: `reason-on-${state}` };
      }
      reasonKind = null;
      reason = null;
    }
  }
  const reds: DevelopRedEntry[] = [];
  for (let i = 0; i < obj.reds.length; i += 1) {
    const e = obj.reds[i] as Record<string, unknown> | null;
    if (e === null || typeof e !== "object" || Array.isArray(e)) return { evaluated: false, reason: `malformed-entry[${i}]` };
    if (typeof e.key !== "string" || e.key.trim() === "") return { evaluated: false, reason: `malformed-entry[${i}]:key` };
    if (!Array.isArray(e.files) || !e.files.every((f) => typeof f === "string")) return { evaluated: false, reason: `malformed-entry[${i}]:files` };
    if (typeof e.firstSeenAt !== "string") return { evaluated: false, reason: `malformed-entry[${i}]:firstSeenAt` };
    if (typeof e.lastSeenAt !== "string") return { evaluated: false, reason: `malformed-entry[${i}]:lastSeenAt` };
    if (!Array.isArray(e.blockedTasks) || !e.blockedTasks.every((b) => typeof b === "string")) return { evaluated: false, reason: `malformed-entry[${i}]:blockedTasks` };
    if (typeof e.lastSignature !== "string") return { evaluated: false, reason: `malformed-entry[${i}]:lastSignature` };
    reds.push({
      key: e.key, files: [...e.files], firstSeenAt: e.firstSeenAt, lastSeenAt: e.lastSeenAt,
      blockedTasks: [...e.blockedTasks], lastSignature: e.lastSignature,
    });
  }
  // `state` 与 `reds` 必须自洽：`clean` ⇔ 零红、`reds` ⇔ 非空。⛔ 不自洽 ⇒ 读不懂（否则「state 说 clean
  // 但 reds 非空」这种载体在两个读者眼里会得到相反的结论）。
  if (state === "clean" && reds.length !== 0) return { evaluated: false, reason: "state-clean-with-reds" };
  if (state === "reds" && reds.length === 0) return { evaluated: false, reason: "state-reds-without-reds" };
  // ── 派生读数 + 阈值动作记录（`gap-develop-red-set-no-priority-signal`）──────────────────────────
  // 两者都是**可选**字段：旧载体（本任务落地之前写的）没有它们 ⇒ `null` ——
  // 但 `null` 与「clean 的 reading=0」不是一回事（硬规则 3b/6）。带字段时逐字段校验；读不懂 ⇒
  // `evaluated:false`（⛔ 不让半个读数冒充完整读数）。
  let reading: DevelopRedSetReading | null = null;
  if (obj.reading !== undefined && obj.reading !== null) {
    const r = obj.reading as Record<string, unknown>;
    if (typeof r !== "object" || Array.isArray(r)) return { evaluated: false, reason: "bad-reading" };
    if (typeof r.consecutiveNonClean !== "number" || !Number.isFinite(r.consecutiveNonClean) || r.consecutiveNonClean < 0) {
      return { evaluated: false, reason: "bad-reading:consecutiveNonClean" };
    }
    if (r.state !== "clean" && r.state !== "reds" && r.state !== "not-evaluated") {
      return { evaluated: false, reason: `bad-reading:state ${JSON.stringify(r.state)}` };
    }
    if (r.state !== state) return { evaluated: false, reason: "reading-state-mismatch" };
    const sinceOk = typeof r.nonCleanSince === "string" && r.nonCleanSince.trim() !== "";
    const ageOk = typeof r.ageMinutes === "number" && Number.isFinite(r.ageMinutes);
    if (r.state === "clean") {
      // clean ⇔ 计数 0 ∧ 起点 null ∧ 年龄 null；⛔ 一个「clean 但带着连续段」的读数是可两边读的。
      if (r.consecutiveNonClean !== 0 || r.nonCleanSince !== null || r.ageMinutes !== null) {
        return { evaluated: false, reason: "bad-reading:clean-with-streak" };
      }
    } else if (r.consecutiveNonClean < 1 || !sinceOk) {
      return { evaluated: false, reason: "bad-reading:non-clean-without-streak" };
    }
    if (r.state !== "clean" && r.ageMinutes !== null && !ageOk) return { evaluated: false, reason: "bad-reading:ageMinutes" };
    reading = {
      consecutiveNonClean: r.consecutiveNonClean,
      nonCleanSince: (r.nonCleanSince as string | null) ?? null,
      ageMinutes: (r.ageMinutes as number | null) ?? null,
      state: r.state,
    };
  }
  let prioritySignal: DevelopRedPrioritySignalRecord | null = null;
  if (obj.prioritySignal !== undefined && obj.prioritySignal !== null) {
    const p = obj.prioritySignal as Record<string, unknown>;
    if (typeof p !== "object" || Array.isArray(p)) return { evaluated: false, reason: "bad-prioritySignal" };
    const th = p.threshold as Record<string, unknown> | null;
    if (th === null || typeof th !== "object" || Array.isArray(th)
      || typeof th.consecutiveNonClean !== "number" || !Number.isFinite(th.consecutiveNonClean)
      || typeof th.ageMinutes !== "number" || !Number.isFinite(th.ageMinutes)) {
      return { evaluated: false, reason: "bad-prioritySignal:threshold" };
    }
    if (typeof p.crossed !== "boolean") return { evaluated: false, reason: "bad-prioritySignal:crossed" };
    if (!Array.isArray(p.triggeredBy) || !p.triggeredBy.every((t) => t === "consecutiveNonClean" || t === "ageMinutes")) {
      return { evaluated: false, reason: "bad-prioritySignal:triggeredBy" };
    }
    // `suppressed` 是**新增可选字段**：旧载体没有 ⇒ `null`（⛔ 不把「没有这个概念」读成「被抑制」）。
    // 有值时必须是闭集 token（⛔ 不认识 ⇒ 读不懂，硬规则 3b：不猜一个）。
    const suppressions: ReadonlySet<string> = new Set(["no-observation-on-green-round"]);
    if (p.suppressed !== undefined && p.suppressed !== null
      && (typeof p.suppressed !== "string" || !suppressions.has(p.suppressed))) {
      return { evaluated: false, reason: "bad-prioritySignal:suppressed" };
    }
    if (typeof p.at !== "string" || p.at.trim() === "") return { evaluated: false, reason: "bad-prioritySignal:at" };
    const actions: ReadonlySet<string> = new Set(["none", "filed", "already-filed", "filing-failed", "already-attempted"]);
    if (typeof p.action !== "string" || !actions.has(p.action)) return { evaluated: false, reason: "bad-prioritySignal:action" };
    if (p.taskId !== null && typeof p.taskId !== "string") return { evaluated: false, reason: "bad-prioritySignal:taskId" };
    if (p.reason !== null && typeof p.reason !== "string") return { evaluated: false, reason: "bad-prioritySignal:reason" };
    if (p.actedAt !== null && typeof p.actedAt !== "string") return { evaluated: false, reason: "bad-prioritySignal:actedAt" };
    // 自洽：没越线的记录不得带动作/身份；立案类动作必须带 taskId；失败/已尝试类必须带 reason。
    if (p.crossed === false && (p.action !== "none" || p.taskId !== null)) {
      return { evaluated: false, reason: "bad-prioritySignal:action-on-not-crossed" };
    }
    // 自洽：被抑制的判定**不得**越线 / 带动作 / 带身份（抑制的定义就是「这条轴没有输入」）。
    if (p.suppressed !== undefined && p.suppressed !== null
      && (p.crossed !== false || p.action !== "none" || p.taskId !== null)) {
      return { evaluated: false, reason: "bad-prioritySignal:suppressed-with-action" };
    }
    if ((p.action === "filed" || p.action === "already-filed") && typeof p.taskId !== "string") {
      return { evaluated: false, reason: "bad-prioritySignal:filed-without-taskId" };
    }
    if (p.action === "already-attempted" && p.taskId !== null) {
      return { evaluated: false, reason: "bad-prioritySignal:already-attempted-with-taskId" };
    }
    if ((p.action === "filing-failed" || p.action === "already-attempted")
      && (typeof p.reason !== "string" || p.reason.trim() === "")) {
      return { evaluated: false, reason: `bad-prioritySignal:${p.action}-without-reason` };
    }
    prioritySignal = {
      threshold: { consecutiveNonClean: th.consecutiveNonClean, ageMinutes: th.ageMinutes },
      crossed: p.crossed,
      triggeredBy: [...(p.triggeredBy as Array<"consecutiveNonClean" | "ageMinutes">)],
      suppressed: (p.suppressed as DevelopRedPrioritySuppression | null | undefined) ?? null,
      at: p.at,
      action: p.action as DevelopRedPriorityAction,
      taskId: (p.taskId as string | null) ?? null,
      reason: (p.reason as string | null) ?? null,
      actedAt: (p.actedAt as string | null) ?? null,
    };
  }
  return {
    evaluated: true,
    set: { develop: obj.develop, baseRef, evaluatedAt: obj.evaluatedAt, state, reasonKind, reason, reds, reading, prioritySignal },
  };
}

/** 载体对**消费侧**的投影（AC2）：三个取值互不相等，消费方必须**分别**处理。
 *
 *  ⛔ 两个方向都必须被挡住（只挡一个是本任务要防的两次相反误判）：
 *    ① `not-evaluated` **不得**被消费成「本任务引入了红」（不得凭它落到 task-introduced-red 一类判词）；
 *    ② `not-evaluated` **不得**被消费成「基线是干净的、可以豁免」（不得因 `reds: []` 把任务侧红判成基线子集）。
 *  也就是说：载体态**本身不构成任何 verdict 的输入**——verdict 只能由本轮在 develop 基线树上的**新读数**
 *  决定；本投影唯一的用途是「要不要把已记录的红文件再问一遍」以及审计。 */
export type DevelopRedSetView =
  | { kind: "clean"; set: DevelopRedSet }
  | { kind: "reds"; set: DevelopRedSet }
  | { kind: "not-evaluated"; reason: string; reasonKind: DevelopRedReasonKind | null; set: DevelopRedSet | null }
  /** 载体缺失 / 读不懂：同样是「没有可用读数」，⛔ 不与 `clean` 同形。 */
  | { kind: "unreadable"; reason: string; set: null };

export function developRedSetView(read: DevelopRedSetRead): DevelopRedSetView {
  if (!read.evaluated) {
    // 文件缺失是合法的首轮状态，但**仍不是**「clean」：没有读数就是没有读数。
    return { kind: "unreadable", reason: read.reason, set: null };
  }
  const set = read.set;
  if (set.state === "not-evaluated") {
    return { kind: "not-evaluated", reason: set.reason ?? "unspecified", reasonKind: set.reasonKind, set };
  }
  return set.state === "reds" ? { kind: "reds", set } : { kind: "clean", set };
}

// ── 派生读数 + 阈值动作（`gap-develop-red-set-no-priority-signal`）───────────────────────────────
//
// 病（Finding）：机制本身是对的（baseline-red-exempt 逐字相等、新红仍硬红），但**没有任何读数**把
// 「develop 自己连续几轮非 clean」变成可判的量 ⇒ 4 小时里 17/18 轮 suite 红、14 次照常落地，基线修复
// 任务是在 ~3h50m 后由人立案的。本段给出：
//   · `advanceDevelopRedReading` —— **每个**求值都产出一份派生读数（纯函数，时钟 = 观测自带的
//     `evaluatedAt`，⛔ 不读墙钟 ⇒ 两个方向可用同一 fixture 时钟实测）；
//   · `developRedPrioritySignal` —— 读数 vs 声明阈值的**判定**（纯函数）；
//   · 立案 spec / filer —— driver 越过阈值时经 Provider ABI 立一条 `priority:p1` 基线修复任务。
// ⛔ 不改 baseline-red-exempt 的豁免判据、不复活 `.halt`、不另造第二个红集载体（本任务约束）。

/** 分钟差（`from` → `to`，整分钟向下取整）。任一不可解析 / 反向（时钟回卷）⇒ `null`
 *  —— ⛔ 不把「读不懂」写成 0（硬规则 3b：0 是一个真实的年龄）。 */
export function minutesBetween(from: string, to: string): number | null {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (b < a) return null;
  return Math.floor((b - a) / 60_000);
}

/** 本次求值的派生读数（纯）。⛔ 三条不能取假的性质：
 *  ① `clean` ⇒ 计数 0、起点 null、年龄 null（一次干净求值把连续段归零 —— AC4）；
 *  ② 非 clean 且上一份读数也在非 clean 连续段里 ⇒ 计数 +1、**起点沿用**（⛔ 每轮重置会让「红了多久」
 *     不可读）；
 *  ③ 上一份**没有**读数（旧载体 / 读数被关掉）⇒ 从 1 起算、起点 = 本轮时刻 —— ⛔ 不伪造历史（硬规则 6）。 */
export function advanceDevelopRedReading(
  prev: DevelopRedSetReading | null | undefined,
  evaluatedAt: string,
  state: DevelopRedState,
): DevelopRedSetReading {
  if (state === "clean") {
    return { consecutiveNonClean: 0, nonCleanSince: null, ageMinutes: null, state: "clean" };
  }
  const prevLive = prev !== null && prev !== undefined && Number.isFinite(prev.consecutiveNonClean) && prev.consecutiveNonClean > 0;
  const consecutiveNonClean = (prevLive ? prev!.consecutiveNonClean : 0) + 1;
  const nonCleanSince =
    prevLive && typeof prev!.nonCleanSince === "string" && prev!.nonCleanSince.trim() !== ""
      ? prev!.nonCleanSince
      : evaluatedAt;
  return { consecutiveNonClean, nonCleanSince, ageMinutes: minutesBetween(nonCleanSince, evaluatedAt), state };
}

/** 一次**没有观测 develop** 的求值的派生读数（纯）：连续段**原样沿用**，年龄照实增长。
 *
 *  与 `advanceDevelopRedReading` 的差别只在一处：计数**不 +1**。理由（硬规则 4b）：`no-task-side-failures`
 *  的轮次里 develop 基线树上一个文件都没跑过 —— 那个数不是「develop 又红了一轮」的读数，把它 +1 等于
 *  拿**任务树**的红去推 **develop** 的连续段（2026-12-14 生产：2 轮这样的求值把年龄推过 60min、立了一条
 *  假的基线修复任务，而 18:13Z 的真实求值 develop 是 clean）。
 *  ⛔ 不归零（归零只能由一次 `clean` 求值做 —— 硬规则 3b：没观测 ≠ 干净）；⛔ 上一份没有读数时不伪造
 *  历史（从当前时刻起算，与 `advanceDevelopRedReading` 的 ③ 同款，硬规则 6）。 */
export function carryDevelopRedReading(
  prev: DevelopRedSetReading | null | undefined,
  evaluatedAt: string,
): DevelopRedSetReading {
  const prevLive = prev !== null && prev !== undefined && Number.isFinite(prev.consecutiveNonClean) && prev.consecutiveNonClean > 0;
  const consecutiveNonClean = prevLive ? prev!.consecutiveNonClean : 1;
  const nonCleanSince =
    prevLive && typeof prev!.nonCleanSince === "string" && prev!.nonCleanSince.trim() !== ""
      ? prev!.nonCleanSince
      : evaluatedAt;
  return {
    consecutiveNonClean,
    nonCleanSince,
    // 年龄照实增长：这批「未被重新证实」的读数从 `nonCleanSince` 起就没被重新测量过。
    ageMinutes: minutesBetween(nonCleanSince, evaluatedAt),
    state: "not-evaluated",
  };
}

/** 阈值判定所需的**载体事实**（⛔ 不从 `DevelopRedSetReading` 里猜：那个形状没有这两项）。
 *  两者都**不是**读数本身，而是「这条判定有没有对象」的输入。 */
export interface DevelopRedPriorityFacts {
  /** 载体里已知的红点条数（`set.reds.length`）—— 立案的**对象**是否存在。 */
  knownReds: number;
  /** 本轮非 clean 的成因（`set.reasonKind`）；`clean` / `reds` 轮为 `null`。 */
  reasonKind: DevelopRedReasonKind | null;
}

/** 读数 → 阈值判定（纯）。⛔ 两个方向都从**同一份读数**算：`crossed` 只能由
 *  `consecutiveNonClean >= N` 或 `ageMinutes >= T` 之一为真（AC2）；没有读数 ⇒ 恒 `false`
 *  （没有读数不是越线，⛔ 也不是「安全」—— 后者由 `reading === null` 单独可辨）。
 *
 *  ⛔ `facts` 是**必填**（缺值 = 未查，硬规则 6）：一个拿不到「有没有红点可修 / 这一轮是不是绿轮」的
 *  判定无法区分「develop 红太久」与「没人观测 develop 且无红可修」，那正是本函数要防的误立案。 */
export function developRedPrioritySignal(
  reading: DevelopRedSetReading | null,
  evaluatedAt: string,
  facts: DevelopRedPriorityFacts,
  thresholds: DevelopRedPriorityThresholds = DEVELOP_RED_PRIORITY_THRESHOLDS,
): DevelopRedPrioritySignalRecord {
  const threshold: DevelopRedPriorityThresholds = {
    consecutiveNonClean: thresholds.consecutiveNonClean,
    ageMinutes: thresholds.ageMinutes,
  };
  // 抑制：绿轮 + 零已知红 ⇒ 这条判定没有对象（见 `DevelopRedPrioritySuppression` 的 typedoc）。
  const suppressed: DevelopRedPrioritySuppression | null =
    facts.reasonKind === "no-observation-on-green-round" && facts.knownReds === 0
      ? "no-observation-on-green-round"
      : null;
  const triggeredBy: Array<"consecutiveNonClean" | "ageMinutes"> = [];
  if (reading !== null && suppressed === null) {
    if (reading.consecutiveNonClean >= threshold.consecutiveNonClean) triggeredBy.push("consecutiveNonClean");
    if (reading.ageMinutes !== null && reading.ageMinutes >= threshold.ageMinutes) triggeredBy.push("ageMinutes");
  }
  return {
    threshold,
    crossed: triggeredBy.length > 0,
    triggeredBy,
    suppressed,
    at: evaluatedAt,
    action: "none",
    taskId: null,
    reason: null,
    actedAt: null,
  };
}

/** 立案身份（**每个连续段一个 id**）。用连续段起点的 UTC 分钟作后缀：同一段内幂等（不重复立案），
 *  下一段必然拿到新 id（⛔ 复用 id 会把缺席伪装成在场 —— 硬规则 8）。 */
export function developRedPriorityTaskId(reading: DevelopRedSetReading): string {
  const since = reading.nonCleanSince ?? "";
  const m = since.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  // `20261211t0728z` — 分钟精度足够（两个连续段在同一分钟内开始是不可能的：一段结束需要一次 clean 求值）。
  const stamp = m !== null ? `${m[1]}${m[2]}${m[3]}t${m[4]}${m[5]}z` : since.replace(/[^0-9A-Za-z]/g, "").slice(0, 13);
  return `gap-develop-baseline-fix-${stamp === "" ? "unknown" : stamp}`;
}

export interface DevelopRedPriorityTaskSpec {
  taskId: string;
  title: string;
  labels: string[];
  extra: Record<string, unknown>;
  body: string;
}

/** 立案体（finding shape：`## Finding` + `## AC（draft）` + `## DoD（draft）`，与
 *  `renderGoalBranchUnmergedBody` 同形 —— 共用同一个 shape 判据）。 */
export function renderDevelopRedPriorityBody(
  set: DevelopRedSet,
  reading: DevelopRedSetReading,
  signal: DevelopRedPrioritySignalRecord,
  taskId: string,
): string {
  const stateLine = reading.state === "not-evaluated"
    ? `state=not-evaluated (${set.reasonKind ?? "unknown"}: ${set.reason ?? ""})`
    : "state=reds";
  const redLines = set.reds.length === 0
    ? ["- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)"]
    : set.reds.map((e) => `- \`${e.key}\` (files: ${e.files.join(", ") || "—"}; firstSeen ${e.firstSeenAt})`);
  return [
    "## Finding",
    `develop 基线已经连续 **${reading.consecutiveNonClean}** 次求值非 clean` +
      `（起点 \`${reading.nonCleanSince}\`，年龄 ${reading.ageMinutes ?? "unreadable"} 分钟；${stateLine}）。`,
    `阈值 \`consecutiveNonClean >= ${signal.threshold.consecutiveNonClean}\` 或 \`ageMinutes >= ${signal.threshold.ageMinutes}\` 已越线（命中：${signal.triggeredBy.join(", ") || "none"}）。`,
    `这份记录由 \`worker-driver.ts --mechanical-fan-in\` 在写入 \`.quay/develop-red-set.json\` 时机械产生 —— ` +
      "同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号" +
      "（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。",
    "",
    `当前记录的 develop 红文件（develop=${set.develop}，evaluatedAt=${set.evaluatedAt}）：`,
    ...redLines,
    "",
    "## Requested action",
    "修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身" +
      "（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成" +
      "`state: \"clean\"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。",
    "⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。",
    "",
    "## Touches",
    `- tasks/${taskId}.md`,
    ...(set.reds.length > 0
      ? [...new Set(set.reds.flatMap((e) => e.files))].sort().map((f) => `- ${f}`)
      : []),
    "",
    // ⛔ THE ANNOTATION IS NOT WRAPPED IN BACKTICKS — it is a POSITION judgment, not prose.
    // `（待外部）`/`（待本任务）` are read by `ready-pool-check.ts`'s `isExternalVerificationItem`
    // (`/（待外部）\s*[。.]*\s*$/`) — the marker must be the item's LAST text. The shipped template
    // wrote them as `` `（待外部）` ``, so the item ended on a BACKTICK, the classifier answered
    // "unannotated", the fail-closed default read it as `（待本任务）` and `fan-in-ac-completion-gate`
    // refused the flip: every mechanically filed baseline-fix task arrived un-landable and cost a
    // worker round rewriting its own AC text (production instance: the very task filed at
    // 2026-12-15T13:19Z — `checked 1/3, 剩余未勾 2 含非待外部项` on its own two `（待外部）` items).
    // The declaration is the marker's POSITION; styling it as code destroys it.
    "## AC（draft）",
    "- [ ] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）",
    "- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: \"clean\"` 且 `consecutiveNonClean: 0`（待外部）",
    "",
    "## DoD（draft）",
    "- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）",
    "",
  ].join("\n");
}

/** 读数 + 判定 → 立案 spec（纯）。⛔ `priority:p1` 是**已有机制读者**的标签（ready-pool-check 的
 *  promotion sort 读 `priorityLevel`），不是新造的优先级通道。 */
export function developRedPriorityTaskSpec(
  set: DevelopRedSet,
  reading: DevelopRedSetReading,
  signal: DevelopRedPrioritySignalRecord,
): DevelopRedPriorityTaskSpec {
  const taskId = developRedPriorityTaskId(reading);
  return {
    taskId,
    title: `develop 基线连续 ${reading.consecutiveNonClean} 次非 clean（${reading.ageMinutes ?? "?"} 分钟，${reading.state}）—— 修基线，别让 baseline-red-exempt 继续照常落地`,
    labels: ["gap", "priority:p1"],
    extra: {
      kind: "develop-red-priority",
      develop: set.develop,
      nonCleanSince: reading.nonCleanSince,
      consecutiveNonClean: reading.consecutiveNonClean,
      ageMinutes: reading.ageMinutes,
      state: reading.state,
    },
    body: renderDevelopRedPriorityBody(set, reading, signal, taskId),
  };
}

/** `filing-failed` 原因里的固定 token：**task store CLI 解析不出**（不是「立案被拒」）。
 *  它同时是「本连续段不再重试」的判据（`existingDevelopRedPriorityAttempt`）——一个 MODULE_NOT_FOUND
 *  会被每轮 fan-in 原样重现，重试它只是在烧轮次，不是在做工作。 */
export const DEVELOP_RED_CLI_NOT_RESOLVABLE = "cli-not-resolvable";

/** 经 Provider ABI 立案（`quay-native task edit` 对未知 id 是 upsert —— 与 goal 立案同一手法）。
 *  ⛔ 永不抛：spawn 失败返回 `{ ok:false, reason }`，由调用方落 `filing-failed`（读不懂 ≠ 已处理）。
 *
 *  第三方宿主的拓扑：`opts.kernelPluginRoot` 缺省 = 本 kernel 的安装根（`resolveKernelPluginRoot()`），
 *  于是出厂布局能找到 `<kernel>/vendor/quay-native/dist/quay-native.js`；显式 `null` = 「没有 kernel
 *  根」（hermetic 负控）。⛔ 两个布局都解析不出时**不 spawn**，reason 里带 `cli-not-resolvable` 与
 *  尝试过的路径（独立取值，⛔ 不伪造 filed）。 */
export function fileDevelopRedPriorityTask(
  root: string,
  spec: DevelopRedPriorityTaskSpec,
  opts: { quayNativeCli?: string; kernelPluginRoot?: string | null } = {},
): { ok: boolean; taskId: string; reason: string } {
  let entry: string[] | null;
  if (opts.quayNativeCli) {
    entry = ["--no-warnings", "--experimental-strip-types", opts.quayNativeCli];
  } else {
    const kernelPluginRoot = opts.kernelPluginRoot === undefined ? resolveKernelPluginRoot() : opts.kernelPluginRoot;
    entry = resolveTaskCliEntry(root, kernelPluginRoot);
    if (entry === null) {
      const tried = taskCliCandidates(root, kernelPluginRoot)
        .map((c) => `${c.file} (${fs.existsSync(c.file) ? "exists" : "missing"}, ${c.layout})`);
      return {
        ok: false,
        taskId: spec.taskId,
        reason: `${DEVELOP_RED_CLI_NOT_RESOLVABLE}: tried ${tried.join("; ")}`,
      };
    }
  }
  const argv = [
    "node", ...entry,
    "task", "edit", spec.taskId,
    "--title", spec.title,
    "--labels", spec.labels.join(","),
    "--extra", JSON.stringify(spec.extra),
    "--body", spec.body,
  ];
  let r: ReturnType<typeof spawnSync>;
  try {
    r = spawnSync(argv[0], argv.slice(1), {
      cwd: root,
      env: { ...process.env, QUAY_NATIVE_TASKS_DIR: path.join(root, "tasks") },
      encoding: "utf8",
    });
  } catch (e) {
    return { ok: false, taskId: spec.taskId, reason: `spawn threw: ${(e as Error)?.message ?? String(e)}` };
  }
  if ((r.status ?? 1) !== 0) {
    const detail = ((r.stderr ?? "").trim() || (r.stdout ?? "").trim()).slice(0, 400);
    return { ok: false, taskId: spec.taskId, reason: `task edit exit ${r.status}: ${detail}` };
  }
  return { ok: true, taskId: spec.taskId, reason: `filed as ${spec.taskId}` };
}

/** 本连续段是否已经立过案（AC2 去重）：载体上一轮的 `taskId` 在**同一个连续段**里 ⇒ `already-filed`。
 *  ⛔ 只在 `nonCleanSince` 相同的段内去重 —— 连续段变了就是另一件事，必须重新立案。 */
export function existingDevelopRedPriorityFiling(
  prev: DevelopRedSet | null,
  reading: DevelopRedSetReading,
): string | null {
  const rec = prev?.prioritySignal ?? null;
  if (rec === null || rec.taskId === null) return null;
  if (rec.action !== "filed" && rec.action !== "already-filed") return null;
  const prevSince = prev?.reading?.nonCleanSince ?? null;
  if (prevSince === null || prevSince !== reading.nonCleanSince) return null;
  // ⛔ 不直接读 `tasks/<id>.md`（task-file-bypass 红线）：载体自己的动作记录**就是**这一段的去重状态
  // —— 连续段相同 ⇒ 同一件事，⛔ 不再立第二条案。若那条任务后来被人删了/关了，代价只是这一段不再重复
  // 提醒（可见于载体的 `already-filed`），而不是绕过 ABI 去探测文件。
  return rec.taskId;
}

/** 本连续段是否已经**尝试过且解析不出 CLI**（AC2 的终止条件）：同段内 ⇒ `already-attempted`，⛔ 不再
 *  spawn。为什么需要它（本任务的 Finding）：`filing-failed` 此前**不是**终止条件，而第三方宿主里那份
 *  repo 相对路径每轮都以 MODULE_NOT_FOUND 失败 ⇒ 每轮重试、永远立不出（载体读数 `action:"filing-failed"`,
 *  `taskId:null` 连续出现，`tasks/` 下零命中）。
 *
 *  ⛔ 只把**解析不出**这一类失败当作段内终止：`task edit exit 1` 一类瞬时失败**必须**继续重试
 *  （`gap-...-filing-failed-retries` 的既有语义：读不懂 ≠ 已处理）。判据是 reason 的固定 token，不是
 *  任何字符串包含 —— token 由 `fileDevelopRedPriorityTask` 自己产出（单一写者）。
 *  ⛔ 同一连续段只在 `nonCleanSince` 相同时成立（与 `existingDevelopRedPriorityFiling` 同一去重轴）。 */
export function existingDevelopRedPriorityAttempt(
  prev: DevelopRedSet | null,
  reading: DevelopRedSetReading,
): { reason: string } | null {
  const rec = prev?.prioritySignal ?? null;
  if (rec === null) return null;
  if (rec.action !== "filing-failed" && rec.action !== "already-attempted") return null;
  if (typeof rec.reason !== "string" || !rec.reason.startsWith(`${DEVELOP_RED_CLI_NOT_RESOLVABLE}:`)) return null;
  const prevSince = prev?.reading?.nonCleanSince ?? null;
  if (prevSince === null || prevSince !== reading.nonCleanSince) return null;
  return { reason: rec.reason };
}

// ── 可运行读数命令的投影（AC1「一条可运行命令从真实载体打印它」）──────────────────────────────────

export interface DevelopRedReadingReport {
  carrier: string;
  /** 载体能否读出（⛔ 与「基线是否评估成」是两个轴 —— 与 `DevelopRedSetRead.evaluated` 同义）。 */
  evaluated: boolean;
  /** 载体读不懂的原因（`evaluated:false` 时非空）。 */
  reason: string | null;
  develop: string | null;
  evaluatedAt: string | null;
  state: DevelopRedState | "unreadable";
  /** 载体里记下的**红点条数**（`gap-develop-red-set-honest-not-evaluated-on-green-round` AC2）。
   *  ⛔ 它与 `state` 是**两个**量：`not-evaluated` + `reds: 2` 读作「2 条红是**上次已知**的、这一轮
   *  没有重新测量」，`reds` + `reds: 2` 读作「这一轮测过、这 2 条还在红」。只报后者的读者会把一个
   *  过期的读数当成当前状态（硬规则 3b）。载体读不出 ⇒ `null`（⛔ 不写 0）。 */
  reds: number | null;
  /** `not-evaluated` 的成因 token（⛔ 与「红」不同形；另两态/读不出 ⇒ `null`）。 */
  reasonKind: DevelopRedReasonKind | null;
  /** `not-evaluated` 的成因说明；另两态/读不出 ⇒ `null`。 */
  notEvaluatedReason: string | null;
  /** 载体里落下的读数（AC1）；旧载体没有 ⇒ `null`。 */
  reading: DevelopRedSetReading | null;
  /** 读数是否由旧载体的红 `firstSeenAt` **推导**而来（⛔ 不是新写者落下的；`consecutiveNonClean` 未知）。 */
  derived: boolean;
  /** 以**现在**为基准的年龄（分钟）；推导臂与落盘读数都算 —— 读不懂 ⇒ `null`。 */
  liveAgeMinutes: number | null;
  threshold: DevelopRedPriorityThresholds;
  crossed: boolean;
  triggeredBy: Array<"consecutiveNonClean" | "ageMinutes">;
  /** 判定被抑制的成因（绿轮 + 零已知红 ⇒ 这条轴没有输入）；没有抑制 / 读不出 ⇒ `null`。
   *  ⛔ 与 `crossed:false` 的「低于阈值」不同形（硬规则 3b）。 */
  suppressed: DevelopRedPrioritySuppression | null;
  /** 载体里记下的动作（最近一轮）；旧载体 ⇒ `null`。 */
  action: DevelopRedPrioritySignalRecord | null;
}

/** 载体 → 可打印读数（纯）。⛔ 旧载体（没有 `reading`）时**从真实红集的 `firstSeenAt` 推导**一个
 *  年龄并标 `derived:true`，但 `reading` 保持 `null`（连续轮数未知）—— 这是「读数可读」与「计数已知」
 *  两个不同的量（硬规则 3b/6：⛔ 不把未知的连续计数伪造成 0 或 1）。 */
export function developRedReadingReport(read: DevelopRedSetRead, now: Date): DevelopRedReadingReport {
  if (!read.evaluated) {
    return {
      carrier: DEVELOP_RED_SET_REL, evaluated: false, reason: read.reason, develop: null, evaluatedAt: null,
      state: "unreadable", reds: null, reasonKind: null, notEvaluatedReason: null,
      reading: null, derived: false, liveAgeMinutes: null,
      threshold: { ...DEVELOP_RED_PRIORITY_THRESHOLDS }, crossed: false, triggeredBy: [], suppressed: null, action: null,
    };
  }
  const set = read.set;
  let reading = set.reading;
  let derived = false;
  if (reading === null && set.reds.length > 0) {
    // ⛔ 旧载体没有「连续几轮」这个量：只从真实红集的 `firstSeenAt` 推导**年龄**，并把 `derived` 标成
    //    true；`reading` 保持 `null`（⛔ 不用 0 伪造「clean」、也不用 1 伪造「连续 1 轮」——硬规则 6）。
    //    `not-evaluated` 沿用的上一份已知红集同样适用：那批红存在了多久**是**一个可推导的真实年龄，
    //    而「连续几轮没评估成」仍由 `state` 与 `reading:null` 分开表达。
    const firsts = set.reds.map((e) => e.firstSeenAt).filter((s) => Number.isFinite(Date.parse(s)));
    const nonCleanSince = firsts.sort()[0] ?? null;
    if (nonCleanSince !== null) {
      return {
        carrier: DEVELOP_RED_SET_REL, evaluated: true, reason: null, develop: set.develop, evaluatedAt: set.evaluatedAt,
        state: set.state, reds: set.reds.length, reasonKind: set.reasonKind, notEvaluatedReason: set.reason,
        reading: null, derived: true,
        liveAgeMinutes: minutesBetween(nonCleanSince, now.toISOString()),
        threshold: { ...DEVELOP_RED_PRIORITY_THRESHOLDS }, crossed: false, triggeredBy: [], suppressed: null,
        action: set.prioritySignal,
      };
    }
  }
  const liveAgeMinutes = reading !== null && reading.nonCleanSince !== null
    ? minutesBetween(reading.nonCleanSince, now.toISOString())
    : null;
  const decision = developRedPrioritySignal(reading, set.evaluatedAt, {
    knownReds: set.reds.length, reasonKind: set.reasonKind,
  });
  return {
    carrier: DEVELOP_RED_SET_REL, evaluated: true, reason: null, develop: set.develop, evaluatedAt: set.evaluatedAt,
    state: set.state, reds: set.reds.length, reasonKind: set.reasonKind, notEvaluatedReason: set.reason,
    reading, derived, liveAgeMinutes,
    threshold: decision.threshold, crossed: decision.crossed, triggeredBy: decision.triggeredBy,
    suppressed: decision.suppressed,
    action: set.prioritySignal,
  };
}

/** 观测 → 下一份快照（**纯函数**，⛔ 不碰磁盘——AC3/AC5 的判据都在这上面可判）。
 *
 *  · **upsert**（Plan 第 3 条前半）：本轮观测到的每个 key ⇒ 更新 `lastSeenAt` / `blockedTasks` /
 *    `lastSignature`；`firstSeenAt` 只有**首次**出现时才设（⛔ 每轮重置会让「这红存在了多久」不可读）。
 *  · **移除**（Plan 第 3 条后半，= 「红消失」的机械信号）：一个旧 key 被移除，必须**同时**满足
 *    ① 它的**每个**文件本轮都在基线树上真的跑过（`evaluatedFiles`）——没跑过 ⇒ 未评估 ⇒ 保留；
 *    ② 本轮没有观测到它（即它在那次重跑里通过了）；
 *    ③ **基线可比较**（两条**互斥**来路，见 `opts`）：
 *       · `developAdvanced` —— 当前 develop 是旧快照记录的 develop 的后代 ⇒ 正常比较；
 *       · `foreignBase` —— 旧快照的基线**不是 develop 这条线**（`baseRef` 不是 "develop"，含「旧载体没有
 *         出处」）。此时 `developAdvanced` **结构上永远为假**（那条 SHA 不是 develop 的祖先），旧实现于是
 *         让那条红**不可删除**：`gap-develop-baseline-fix-20261229t2303z` 的实测就是 goal 分支
 *         （`aff833b…`）上的一轮 A/B 被记成 develop 红，此后每一轮都无法移除它，年龄跨过 60 分钟后立了
 *         一条没有红可修的任务。外线快照里的红从来就不是「develop 红」，重跑证据（①②）已经说明它
 *         在这一版 develop 上不红 ⇒ 删。
 *       ⛔ 两条都不满足（回卷 / 基线换了但仍是 develop 这条线）⇒ 保留：那时「在旧树上通过」说明不了
 *       「在较新的 develop 上消失了」。
 *  · **身份稳定**（AC5）：同一 `key` 的 `lastSignature` 文本变化（ratchet 数字变）只更新参考字段，
 *    ⛔ 不产生新 key、⛔ 不改 `firstSeenAt`。 */
export function maintainDevelopRedSet(
  prev: DevelopRedSet | null,
  obs: DevelopRedObservation,
  opts: { developAdvanced: boolean; foreignBase?: boolean },
): DevelopRedSet {
  const byKey = new Map<string, DevelopRedEntry>();
  for (const e of prev?.reds ?? []) {
    byKey.set(e.key, { ...e, files: [...e.files], blockedTasks: [...e.blockedTasks] });
  }
  const observed = new Set<string>();
  for (const p of obs.points) {
    observed.add(p.key);
    const cur = byKey.get(p.key);
    if (cur === undefined) {
      byKey.set(p.key, {
        key: p.key, files: [p.file], firstSeenAt: obs.evaluatedAt, lastSeenAt: obs.evaluatedAt,
        blockedTasks: [obs.task], lastSignature: p.signature,
      });
      continue;
    }
    byKey.set(p.key, {
      key: p.key,
      files: [...new Set([...cur.files, p.file])].sort(),
      firstSeenAt: cur.firstSeenAt,
      lastSeenAt: obs.evaluatedAt,
      blockedTasks: [...new Set([...cur.blockedTasks, obs.task])].sort(),
      lastSignature: p.signature,
    });
  }
  const evaluated = new Set(obs.evaluatedFiles);
  const comparable = opts.developAdvanced || opts.foreignBase === true;
  for (const [key, entry] of [...byKey]) {
    if (observed.has(key)) continue;
    const ranThisRound = entry.files.length > 0 && entry.files.every((f) => evaluated.has(f));
    if (ranThisRound && comparable) byKey.delete(key);
  }
  const nextReds = [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const nextState: DevelopRedState = nextReds.length === 0 ? "clean" : "reds";
  // 派生读数（AC1）：每次求值都算一份；时钟 = 观测自带的 `evaluatedAt`（⛔ 不读墙钟 ⇒ 可用 fixture 时钟）。
  const derivedReading = advanceDevelopRedReading(prev?.reading ?? null, obs.evaluatedAt, nextState);
  return {
    develop: obs.develop,
    // 出处随快照一起落盘：下一轮据此判断「这条红是不是 develop 这条线上的」（见 `foreignBase`）。
    baseRef: obs.baseRef ?? null,
    evaluatedAt: obs.evaluatedAt,
    // 一次**完整**的评估 ⇒ 评估态由红集本身决定，⛔ 不再借用 `reds: []` 表达两件事。
    state: nextState,
    reasonKind: null,
    reason: null,
    reds: nextReds,
    reading: derivedReading,
    // 判定在纯函数里就落（无动作）：`applyDevelopRedObservation` 只会在**越过阈值且 driver 启用动作**时
    // 改写 `action` —— 于是「纯维护 + 无动作」与「driver 未启用动作」得到同一份记录（AC1 的逐字断言）。
    prioritySignal: developRedPrioritySignal(derivedReading, obs.evaluatedAt, {
      knownReds: nextReds.length, reasonKind: null,
    }),
  };
}

/** 一次**没评估成**的基线评估 → 下一份快照（**纯函数**，⛔ 不碰磁盘）。
 *
 *  ⛔ 三条不变量（AC1 / DoD 红线）：
 *    ① 写出的是 `state: "not-evaluated"` + 非空 `reason`——⛔ 不折成 `reds: []`（那是 `clean` 的形状）；
 *    ② `reds` **原样沿用**上一份已知红集（⛔ 不 upsert、⛔ 不 remove）——「某个红消失了」这条机械信号
 *       的输入不能被一次没评估成的轮次清空，也⛔ 不能凭空长出新红；
 *    ③ 成因 `reasonKind` 是闭集 token，`reason` 是逐字说明（OOM / 不完整 / watchdog 三者互不相等）。
 *  `prev` 为 null（首轮就没评估成）⇒ `reds: []` 但 `state` 仍是 `not-evaluated`
 *  ——这正是本任务的存在理由：**同一份空数组，两种世界**。 */
export function markDevelopRedNotEvaluated(
  prev: DevelopRedSet | null,
  reading: DevelopRedNotEvaluated,
): DevelopRedSet {
  // ── 两轴分开：`not-evaluated` 说「这一轮有没有测成」，连续计数说「develop 被观测到非 clean 的连续段」──
  //  · 一般情形（OOM / 不完整 / watchdog / 基线树起不来 / 任务侧有失败行却归因不出 / …）：这**是**一次
  //    对 develop 的求值尝试，只是没读成 ⇒ 连续段 +1（旧行为，逐字不变）。
  //  · `no-task-side-failures`（本任务补的一支）：任务侧日志读得懂、但**一条失败测试行都没有** ⇒ 基线树上
  //    一个文件都没跑过 ⇒ 这一轮**没有观测 develop**。硬规则 4b：那一轮唯一的直接量是「任务树红了」，
  //    拿它给 develop 的连续段 +1 会把一个没人观测 develop 的信号推过阈值 —— 2026-12-14T18:39Z / 19:40Z
  //    两轮实测就是这样立了一条假的基线修复任务（期间 18:13Z 的真实求值 develop 是 clean）。
  //    ⇒ 连续段**原样沿用**（⛔ 不递增、⛔ 也不归零——归零只能由一次 clean 求值做，硬规则 3b）。
  const derivedReading = reading.reasonKind === "no-task-side-failures"
    ? carryDevelopRedReading(prev?.reading ?? null, reading.evaluatedAt)
    : advanceDevelopRedReading(prev?.reading ?? null, reading.evaluatedAt, "not-evaluated");
  return {
    // ⛔ 不伪造 SHA：本轮确实知道基线树在哪 ⇒ 用它；否则沿用上一份（没有上一份 ⇒ 空串由调用方拒绝写）。
    develop: reading.develop ?? prev?.develop ?? "",
    // 出处同理：这一轮没有产出新的出处（没评估成），沿用上一份，⛔ 不伪造 "develop"。
    baseRef: prev?.baseRef ?? null,
    evaluatedAt: reading.evaluatedAt,
    state: "not-evaluated",
    reasonKind: reading.reasonKind,
    reason: reading.reason,
    reds: (prev?.reds ?? []).map((e) => ({ ...e, files: [...e.files], blockedTasks: [...e.blockedTasks] })),
    // 派生读数（AC1）：`not-evaluated` **不把连续段归零**（一次读不懂的评估不是一次 clean 求值），
    // 但它与 `reds` 由读数自带的 `state` 分开 —— 三态在读数层仍可区分。
    reading: derivedReading,
    prioritySignal: developRedPrioritySignal(derivedReading, reading.evaluatedAt, {
      // `reds` 原样沿用（不 upsert/remove）⇒ 「有没有可修的红」取上一份已知红集。
      knownReds: (prev?.reds ?? []).length,
      reasonKind: reading.reasonKind,
    }),
  };
}

/** 一次**绿轮**（suite 真跑过、终态绿）——它**没有** develop 观测源（suite 绿 ⇒ 从不进 baseline-red A/B）。
 *
 *  病（`gap-develop-red-set-carrier-stale-on-green-round` 的实测）：旧实现在 `observation === null` 时
 *  **整轮不写**，于是「这一轮没测量」与「这一轮测了、还是那批红」在载体上**同形**——载体可以连续几天
 *  停在某个红轮的 `state:"reds"` / `consecutiveNonClean:N` 上，而中间所有成功轮都不留任何痕迹。
 *  ⛔ 硬规则 3b：`not-evaluated` 是「未测量」，`reds` 是「测过且红」，`clean` 是「测过且绿」——三者
 *  必须各有取值，绿轮不得借用其中任何一个来代替，更⛔ 不得伪造 `clean`（任务树绿 ≠ develop 绿，
 *  硬规则 4b：任务树含本任务自己的改动）。 */
export interface DevelopRedGreenRoundNoObservation {
  /** 做这次 fan-in 的任务。 */
  task: string;
  /** 这一轮的（观测）时刻（ISO）——⛔ 不是「上次成功评估的时刻」。 */
  evaluatedAt: string;
  /** 本轮已知的基线 SHA（mergeTarget tip）；不知道 ⇒ 省略（⛔ 不伪造，沿用上一份由纯函数做）。 */
  develop?: string;
}

/** 绿轮 → 下一份快照（**纯函数**，⛔ 不碰磁盘）。三条不变量：
 *  ① `state: "not-evaluated"` + `reasonKind/reason = "no-observation-on-green-round"`——
 *     ⛔ 不折成 `clean`（那把一个没收到的观测说成「develop 干净」）；
 *  ② `reds` **原样沿用**上一份已知红集——⛔ 不清空（清空 = 伪造 clean），⛔ 也不 upsert/remove
 *     （这一轮没有在 develop 基线树上跑过任何文件 ⇒ 没有任何一条红「消失」可被证实）；
 *  ③ 连续计数**原样沿用**（⛔ 不归零、⛔ 也不递增）：`consecutiveNonClean` 计的是**连续红轮/未评估轮**
 *     这条轴的观测，绿轮**不是**这条轴上的观测（任务裁定的逐字要求：「绿轮不因绿轮归零——它计的是
 *     连续红轮，绿轮不是它的观测」）。递增会让一次成功轮把一个「没测过」的信号往越线上推，从而
 *     在没人观测 develop 的时候自动立案。
 *  `prev` 为 null（载体缺失/首轮）⇒ `reds: []`、计数从 1 起算 —— 与 `markDevelopRedNotEvaluated` 同款
 *  的「⛔ 不伪造历史」取值（硬规则 6：缺值 = 未查）。 */
export function markDevelopRedGreenRoundNoObservation(
  prev: DevelopRedSet | null,
  input: DevelopRedGreenRoundNoObservation,
): DevelopRedSet {
  const prevReading = prev?.reading ?? null;
  const prevLive = prevReading !== null && Number.isFinite(prevReading.consecutiveNonClean) && prevReading.consecutiveNonClean > 0;
  const consecutiveNonClean = prevLive ? prevReading!.consecutiveNonClean : 1;
  const nonCleanSince =
    prevLive && typeof prevReading!.nonCleanSince === "string" && prevReading!.nonCleanSince.trim() !== ""
      ? prevReading!.nonCleanSince
      : input.evaluatedAt;
  const carriedReading: DevelopRedSetReading = {
    consecutiveNonClean,
    nonCleanSince,
    // 年龄**照实增长**：这批红从 `nonCleanSince` 起就一直没被重新测量，年龄是「未证实」的时长。
    ageMinutes: minutesBetween(nonCleanSince, input.evaluatedAt),
    state: "not-evaluated",
  };
  return {
    // ⛔ 不伪造 SHA：本轮确实知道基线在哪个 SHA 上 ⇒ 用它；否则沿用上一份（没有上一份 ⇒ 空串由调用方拒绝写）。
    develop: input.develop ?? prev?.develop ?? "",
    // 出处同理：绿轮没有观测源 ⇒ 这一轮没有新的出处，沿用上一份，⛔ 不伪造 "develop"。
    baseRef: prev?.baseRef ?? null,
    evaluatedAt: input.evaluatedAt,
    state: "not-evaluated",
    reasonKind: "no-observation-on-green-round",
    // 逐字 token（与 `reasonKind` 同值）：任务 AC1 点名的就是这个取值；成因的完整说明在 typedoc 与
    // `reasonKind` 的闭集注释里，⛔ 不在这里自由发挥（否则读面要按字符串猜）。
    reason: "no-observation-on-green-round",
    reds: (prev?.reds ?? []).map((e) => ({ ...e, files: [...e.files], blockedTasks: [...e.blockedTasks] })),
    reading: carriedReading,
    // 判定照落（⛔ 无动作）——与 `markDevelopRedNotEvaluated` 同款：动作只由 driver 的决定改写。
    // ⛔ 绿轮 + 零已知红 ⇒ 判定**被抑制**（`suppressed`），不越线、不立案：这一轮 suite 是绿的，
    // 「develop 红太久」既没有观测也没有对象（2026-12-15T08:22Z 生产误立案的成因）。
    prioritySignal: developRedPrioritySignal(carriedReading, input.evaluatedAt, {
      knownReds: (prev?.reds ?? []).length,
      reasonKind: "no-observation-on-green-round",
    }),
  };
}

/** 落盘（原子写：tmp + rename ⇒ 读者永远看不到半个 JSON；与 `.quay/live-state.json` 同款）。
 *  ⛔ **唯一调用点是 `worker-driver.ts` 的 `--mechanical-fan-in` 入口**（AC4）——fleet 侧只读。
 *  返回可判的成败（硬规则 3b：写失败不得伪装成成功），但调用方按「观测不阻塞落地」处理。 */
export function writeDevelopRedSet(root: string, set: DevelopRedSet): { written: boolean; path: string; reason: string | null } {
  const file = path.join(root, DEVELOP_RED_SET_REL);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(set, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, file);
    return { written: true, path: file, reason: null };
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best-effort */ }
    return { written: false, path: file, reason: (e as Error)?.message ?? String(e) };
  }
}

/** 读 fan-in 锁事件里本任务+runId 的持有时长（AC1/AC2 判据输入，纯文件读）。`lock` = 本次 acquire
 *  的锁域标签（锁文件 basename，SPEC-goal-branch §4.6），使「这次落地用了哪把锁」事后可核；缺字段
 *  （老事件）⇒ null（⛔ 不伪造成 fan-in.lock——硬规则 3b）。 */
export function readFanInLockHold(
  root: string,
  task: string,
  runId: string,
): { lockHoldSecs: number | null; lockAcquireEpoch: number | null; lockReleaseEpoch: number | null; lock: string | null } {
  const file = path.join(root, ".quay", "fan-in-lock-events.jsonl");
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { lockHoldSecs: null, lockAcquireEpoch: null, lockReleaseEpoch: null, lock: null };
  }
  let acquire: number | null = null;
  let release: number | null = null;
  let lock: string | null = null;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    let rec: { event?: unknown; taskId?: unknown; runId?: unknown; epoch?: unknown; lock?: unknown };
    try {
      rec = JSON.parse(t);
    } catch {
      continue;
    }
    if (rec.taskId !== task) continue;
    if (rec.runId !== runId) continue;
    if (typeof rec.epoch !== "number") continue;
    if (rec.event === "acquire") {
      acquire = rec.epoch;
      if (typeof rec.lock === "string") lock = rec.lock;
    } else if (rec.event === "release") release = rec.epoch;
  }
  const lockHoldSecs = acquire !== null && release !== null ? Math.max(0, release - acquire) : null;
  return { lockHoldSecs, lockAcquireEpoch: acquire, lockReleaseEpoch: release, lock };
}

// ── fan-in 锁：driver 自身经非分离直接子进程持锁（ADR-034）────────────────────────────
// 废除 gap-fan-in-workflow-lock-and-S1 的「分离 holder + flag 文件释放」协议（fan-in-ff-merge.sh
// --acquire/--release-fan-in-lock 里 `setsid bash … & disown` 的持锁进程 + `while [ -e flag ]` 死
// 循环 + 外部删 flag 释放）。该协议让持锁进程活得过它的 caller：caller 在 ff 后删 flag 前被杀 ⇒
// holder 孤儿化（PPID=1）+ 活着 ⇒ 死循环 ⇒ 锁持 23 分钟阻塞全仓 fan-in（gap-full-suite-lock-hold-
// watchdog-threshold-shorter-than-fan-in 末次实证）。ADR-034 裁定：锁的生死 = 工作的进程生死——锁由
// driver（受监督、可重启的常驻进程）经【非分离直接子进程】持有，释放只靠「持锁进程退出 → 内核自动关
// fd → flock 释放」一种机制，⛔ 不设任何时间阈值、⛔ 不依赖第三方外部信号（无 hold-max/TTL/stale）。
//
// 实现：driver spawn 一个【非 detached、非 disown】的 bash 子进程（holder）做 flock，然后阻塞在
// stdin 读上。driver 持有该子进程 stdin 管道的写端：driver 死（任何原因，含 SIGKILL）⇒ 内核关写端 ⇒
// holder 的 stdin 读到 EOF ⇒ 写 release 事件 + flock -u + 退出 ⇒ flock 自动释放。正常 release = driver
// 关 stdin 写端（同一路径）。锁文件/事件文件 = fan-in.lock /
// .quay/fan-in-lock-events.jsonl，fan-in-ff-protocol-check 判据4 与 readFanInLockHold
// 继续读同一载体。

/** fan-in 锁文件路径（git common dir 下，与 suite 锁同目录不同文件）。
 *  解析 git-common-dir（⛔ 不读 FULL_SUITE_LOCK_FILE env——那是 suite 锁的 seam，不属于 fan-in 锁）。 */
export function fanInLockFileNamed(root: string, name: string): string {
  const r = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" });
  const commonDir = r.status === 0 && !r.error ? (r.stdout ?? "").trim() : "";
  return path.join(path.resolve(root, commonDir || ".git"), name);
}

/** develop 落地的 fan-in 锁文件（`fan-in.lock`）——今天的唯一锁域，逐字不变。 */
export function fanInLockFile(root: string): string {
  return fanInLockFileNamed(root, "fan-in.lock");
}

/** SPEC-goal-branch-2026-10-03 §4.6（裁定⑥）：每个 goal 分支有【自己】的 fan-in 锁
 *  `<git-common-dir>/fan-in.goal-<GOAL-NNN>.lock`，使一个方向的落地不阻塞别的方向的落地。develop
 *  目标 ⇒ 仍取 `fan-in.lock`（⛔ 逐字不变）。锁域由【派生】的 mergeTarget 决定，⛔ 不新增 stored flag。 */
export function fanInLockFileForMergeTarget(root: string, mergeTarget: string): string {
  const goalId = goalIdFromBranchToken(mergeTarget);
  return goalId === null ? fanInLockFile(root) : fanInLockFileNamed(root, `fan-in.goal-${goalId}.lock`);
}

/** 持锁 holder 的 bash 脚本（非分离直接子进程；`cat >/dev/null` 阻塞在 stdin，driver 死 ⇒ EOF ⇒ 释放）。
 *  参数：$1=锁文件 $2=taskId $3=runIdJson（已编码 `"r"` 或 `null`）$4=agentIdJson $5=事件文件
 *  $6=锁域标签（锁文件 basename，供 readFanInLockHold/事后核对「用了哪把锁」——§4.6 的 `lock` 字段）。 */
const FAN_IN_LOCK_HOLDER = `exec {fd}>"$1" || exit 2
flock -x "$fd" || exit 2
_emit() {
  printf '{"event":"%s","ts":"%s","epoch":%s,"taskId":"%s","pid":%s,"runId":%s,"agentId":%s,"lock":"%s"}\\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(date +%s)" "$2" "$$" "$3" "$4" "$5"
}
_emit acquire "$2" "$3" "$4" "$6" >> "$5"
_emit acquire "$2" "$3" "$4" "$6"
cat >/dev/null
_emit release "$2" "$3" "$4" "$6" >> "$5"
flock -u "$fd" 2>/dev/null || true
exit 0`;

/** 一次 fan-in 锁的持有句柄（driver 侧）：release() 关 stdin 写端 ⇒ holder 写 release 事件 +
 *  flock -u 退出；driver 死（SIGKILL）⇒ 内核关 stdin 写端 ⇒ 同一释放路径（无孤儿、无残留锁）。 */
export interface FanInLockHandle {
  holderPid: number | null;
  release: () => Promise<void>;
}

/** 经非分离直接子进程 acquire fan-in 锁（ADR-034）。resolve = holder 已 flock 并写出 acquire
 *  事件（stdout 出现该行）；reject = holder 在 acquire 前死（flock 错误 / spawn 失败）。unbounded——排队
 *  等待正是这把正确性锁存在的意义（⛔ 无超时，与旧 --acquire-fan-in-lock 的 `flock -x` 无界语义一致）。 */
export function acquireFanInLock(opts: {
  root: string;
  task: string;
  runId: string;
  agentId?: string | null;
  lockFile?: string;
  eventsFile?: string;
}): Promise<FanInLockHandle> {
  const lockFile = opts.lockFile ?? fanInLockFile(opts.root);
  const eventsFile = opts.eventsFile ?? path.join(opts.root, ".quay", "fan-in-lock-events.jsonl");
  const runIdJson = opts.runId ? JSON.stringify(opts.runId) : "null";
  const agentIdJson = opts.agentId ? JSON.stringify(opts.agentId) : "null";
  // §4.6：把锁域标签（锁文件 basename）写进事件——事后可核「这次落地用了哪把锁」（goal 锁 vs develop 锁）。
  const lockLabel = path.basename(lockFile);
  fs.mkdirSync(path.dirname(eventsFile), { recursive: true });

  const child = spawn(
    "bash",
    ["-c", FAN_IN_LOCK_HOLDER, "fan-in-lock-holder", lockFile, opts.task, runIdJson, agentIdJson, eventsFile, lockLabel],
    { stdio: ["pipe", "pipe", "pipe"] },
  );

  let released = false;
  const release = (): Promise<void> => {
    if (released) return Promise.resolve();
    released = true;
    child.stdin?.end();
    if (child.exitCode !== null) return Promise.resolve();
    return new Promise<void>((res) => child.once("close", () => res()));
  };

  return new Promise((resolve, reject) => {
    let settled = false;
    let stdoutBuf = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8");
      if (!settled && stdoutBuf.includes('"event":"acquire"')) {
        settled = true;
        resolve({ holderPid: child.pid ?? null, release });
      }
    });
    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`fan-in lock holder exited before acquiring (code ${code})`));
      }
    });
    child.on("error", (e) => {
      if (!settled) {
        settled = true;
        reject(new Error(`fan-in lock holder spawn error: ${(e as Error).message}`));
      }
    });
  });
}

/** 写 suite capture（ff 闸 ff-merge.ts 模块的证书——读 suite_exit + suite_head 判「本任务 suite 已
 *  绿且 suite_head 是待 ff tip 的祖先」）。fail-open（gap-write-suite-capture-non-blocking AC1）：
 *  capture 是 suite 结果的派生观测载体，写失败（磁盘/权限）只 WARN 到 stderr、⛔ 不抛——ff 闸在 capture
 *  缺失/不可读时回退读权威源 full-suite-state.json（同一轮 mirrorMechanicalFanInSuiteState 已写
 *  state=green + commit=suite_head + taskId），观测写失败不得弄死一个真实绿 suite 的落地
 *  （人 2026-08-30 裁定「观测不得阻塞主执行」）。 */
function writeSuiteCapture(captureFile: string, fields: Record<string, string>): void {
  try {
    const lines = Object.entries(fields).map(([k, v]) => `${k}=${v}`);
    fs.mkdirSync(path.dirname(captureFile), { recursive: true });
    fs.writeFileSync(captureFile, lines.join("\n") + "\n", "utf8");
  } catch (e) {
    console.error(`worker-driver: writeSuiteCapture failed (fail-open — fan-in continues, ff gate falls back to the authoritative source): ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 取本任务上一轮 green bucket suite 的 verified commit（suite_head）——权威源 full-suite-state.json 的
 *  mirror 记录（mirrorMechanicalFanInSuiteState 写 state=green + commit=suite_head + taskId；与 ff 闸
 *  readGreenMirrorCommit 同形同一份 shape，⛔ 不另造字段）。⛔ 该 commit 是【历史指针】非实时态：读回后
 *  由调用方用 `git merge-base --is-ancestor` 对工作树 HEAD 做祖先校验（距今一致性），不据此断当前在跑。
 *  取不到 / 非本任务 / 非 green / commit 非法（非 40-hex）⇒ null（缺值 = 未查，⛔ 不是「可复用」——
 *  硬规则 3b：读不懂 ≠ 上一轮绿）。gap-fan-in-continue-doc-only-advance-reuse-suite AC4 输入。 */
export function readPreviousGreenSuiteCommit(stateFile: string, task: string): string | null {
  let text = "";
  try {
    text = fs.readFileSync(stateFile, "utf8");
  } catch {
    return null;
  }
  let rec: Record<string, unknown>;
  try {
    rec = JSON.parse(text);
  } catch {
    return null;
  }
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return null;
  if (rec.state !== "green") return null;
  if (rec.taskId !== task) return null;
  const commit = rec.commit;
  if (typeof commit !== "string") return null;
  const sha = commit.trim();
  return /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
}

// readTaskStatusAtRef (async) — SINGLE-SOURCE in task-schema.ts as `fetchTaskStatusAtRef`
// (gap-task-status-parsing-reimplemented-13-sites); imported above. The resident loop must stay async
// (AC4 — never block on execFileSync).

/** 写 worktree 任务文件 + 提交（flip / reset 共用的机械步：写盘 → add → commit --no-verify）。
 *  返回 `commit`（本次提交的 sha，`git rev-parse HEAD` 读回；读不回 ⇒ null）与 `at`（写盘时刻 = 该
 *  status 变更发生的时刻）——二者是 v1 事件 `evidence.commit` / `at` 的直接来源
 *  （gap-task-status-events-contract-v1：事件在提交【之后】追加，故 sha 可在追加前取到）。 */
async function commitTaskStatusChange(
  worktree: string,
  task: string,
  file: string,
  nextText: string,
  message: string,
): Promise<{ ok: boolean; reason: string | null; commit: string | null; at: string }> {
  fs.writeFileSync(file, nextText, "utf8");
  const at = new Date().toISOString();
  const failed = (reason: string) => ({ ok: false, reason, commit: null, at });
  let a = await mechSh(["git", "-C", worktree, "add", `tasks/${task}.md`]);
  if (!a.ok) return failed(`git add failed: ${combinedOutput(a.stdout, a.stderr) || `exit ${a.status}`}`);
  a = await mechSh(["git", "-C", worktree, "commit", "-q", "--no-verify", "-m", message, "--", `tasks/${task}.md`]);
  if (!a.ok) return failed(`git commit failed: ${combinedOutput(a.stdout, a.stderr) || `exit ${a.status}`}`);
  const rev = await mechSh(["git", "-C", worktree, "rev-parse", "HEAD"]);
  const sha = rev.ok ? rev.stdout.trim() : "";
  return { ok: true, reason: null, commit: /^[0-9a-f]{40,64}$/i.test(sha) ? sha : null, at };
}

/** The fan-in's v1 transition-event emit (ONE shape for all four sites). Called AFTER the commit —
 *  never before (硬规则 7): the event traces a status write that is already durable, and names the
 *  commit that carries it. A failed append never fails the flip (the kernel counts + logs it and the
 *  reconcile script closes the gap) but IS returned so the caller's step trace can show it. */
function emitFanInTransitionEvent(
  ctx: { root: string; cause?: { runId?: string } },
  task: string,
  from: string,
  to: string,
  at: string,
  written: string,
  commit: string | null,
  writerId: string,
): void {
  appendTaskStatusEvent(ctx.root, {
    taskId: task,
    from,
    to,
    kind: edgeKindFor(from, to, { allowLegacy: true }),
    actor: { kind: "fan-in", id: writerId },
    at,
    ...(ctx.cause && Object.keys(ctx.cause).length > 0 ? { cause: ctx.cause } : {}),
    evidence: {
      commit,
      statusBlobSha: gitBlobSha(written),
      ...(commit === null ? { commitAbsentReason: "git rev-parse HEAD returned no sha after the commit" } : {}),
    },
  });
}

/** 读 worktree 的任务文件并翻 status ready→done（fail-closed：status 经 task-ops.ts 单一 parser 读出，
 *  非 ready/done 即拒；gap-task-ops-consolidate-driver-frontmatter-writers）。
 *  gap-fan-in-flip-done-already-done-not-landed：「先 flip 后 ff」（人 2026-08-14 裁定）留下的
 *  「done 但未落地」不一致中间态（worktree 已翻 done、develop 未含落地提交）在重跑时收敛——读到
 *  `status: done` 先判真落地：
 *    - 已真落地（mergeTarget 的 tasks/<task>.md status=done）⇒ skip（不重翻、不写事件，返回 ok）；
 *    - 未真落地（mergeTarget 仍是 ready / 读不到）⇒ **一次落地只写一条 `ready→done`**（见下条）。
 *  正常 `status: ready` 的 flip 行为不变（AC4）。判落地用「mergeTarget 的任务文件 status」直接量
 *  （⛔ 不各写一遍 computeLandingState 的 landing 判定——本函数只判 flip 侧的一致性）。
 *
 *  gap-goal918-flipreset-emits-done-ready-per-landing（2026-12-15）：收敛**不再 reset 回 ready 再翻**。
 *  旧写法为一次落地写了两条 v1 事件（`done→ready` + `ready→done`），而那条 `done→ready` 是**分支内
 *  簿记**——它从未在 mergeTarget 上成立过（mergeTarget 全程是 ready），却因为与下一条 `ready→done` 只差
 *  约 70ms、落在 `.quay/task-status-events.jsonl` 里，被 AC-973 的 `regressionPerLandedTask`
 *  （定义逐字是 "the share rolled back after landing"）计成「落地后回滚」：窗口内该护栏分子 15/16 由它
 *  贡献、事件率 0.467/h，是四条护栏里唯一仍在增长的一条（另三条分子已冻结）。
 *  现在的语义：**任务文件停在 done 上，落地本身（ff）把它带到 mergeTarget** —— 对同一任务只 emit 一条
 *  `ready→done`。
 *    - `evidence.commit` 必须是**真的携带这份 done blob** 的提交：HEAD 的 `tasks/<task>.md` blob 与
 *      landing 内容逐字相同时复用 HEAD（tip 不变 ⇒ 8.9 记的 candidateSha 仍是刚被验过的那棵树）；
 *      不同（工作树脏 / 从未提交）⇒ 照常提交一次（那是**真实**的 status 写入，仍 emit）。
 *      ⛔ 不造空提交：`git commit --allow-empty` 的 message 会声称一次 git 历史里看不见的翻转。
 *    - `at` = 本次 fan-in 落地的时刻（这次把 done 带到 mergeTarget 的时刻），⛔ 不是复用提交的提交时刻。
 *
 *  gap-task-status-events-contract-v1：每次**真实**写入的 status 变更 emit 一行 v1 转移事件（复用的
 *  分支没有新写入，emit 的是这次落地的 `ready→done`；⛔ 不存在「有变更但不 emit」的静默抑制——旧 reset
 *  提交被整条删除，不是被静音）。`ctx.root` 是工作区根（事件载体 `.quay/task-status-events.jsonl`
 *  所在），`ctx.cause.runId` 是本轮 fan-in 的过程 id。⛔ 事件 emit 失败不改判 ok（内核 fail-open +
 *  计数 + stderr；缺口归 reconcile）。 */
async function flipTaskDone(
  worktree: string,
  task: string,
  mergeTarget: string,
  ctx: { root: string; cause?: { runId?: string } },
): Promise<{ ok: boolean; reason: string | null }> {
  const file = path.join(worktree, "tasks", `${task}.md`);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { ok: false, reason: `read task file failed: ${(e as Error).message}` };
  }
  // gap-task-ops-consolidate-driver-frontmatter-writers：status 读/写经 task-ops.ts（splitTaskFile /
  // statusFromFrontmatter / patchStatusField，单一 parser，⛔ 不再手搓 status 行正则 / 精确行计数）。
  const split = splitTaskFile(text);
  if (!split) return { ok: false, reason: "task file has no frontmatter" };
  const from = statusFromFrontmatter(split.frontmatterRaw);
  const rebuild = (fm: string): string => `${split.open}${fm}${split.close}${split.body}`;
  const flipMessage = `tasks: 翻 ${task} done（driver 机械 fan-in）`;
  if (from === "ready") {
    const flipped = patchStatusField(split.frontmatterRaw, "done");
    if (!flipped.ok) return { ok: false, reason: `flip failed: ${flipped.reason}` };
    const nextText = rebuild(flipped.fm);
    const res = await commitTaskStatusChange(worktree, task, file, nextText, flipMessage);
    if (res.ok) emitFanInTransitionEvent(ctx, task, "ready", "done", res.at, nextText, res.commit, "worker-fan-in flipTaskDone");
    return res;
  }
  if (from === "done") {
    // done 已存在：判真落地（mergeTarget 的任务文件是否已 done）。已落地 ⇒ skip（无写入 ⇒ 无事件）；
    // 未落地 ⇒ 收敛，且【只】emit 一条 ready→done（gap-goal918-flipreset-emits-done-ready-per-landing）。
    const landed = await fetchTaskStatusAtRef(worktree, mergeTarget, task);
    if (landed === "done") return { ok: true, reason: null };
    const flipped = patchStatusField(split.frontmatterRaw, "done");
    if (!flipped.ok) return { ok: false, reason: `flip failed: ${flipped.reason}` };
    const landText = rebuild(flipped.fm);
    // 该提交必须真的携带这份 done blob，否则 evidence.statusBlobSha 与 `commit:tasks/<task>.md` 不是
    // 同一个 blob（读者无从核验）。HEAD 已逐字携带 ⇒ 复用（tip 不变）；否则提交一次真实的写入。
    const tipBlob = await mechSh(["git", "-C", worktree, "rev-parse", "--verify", `HEAD:tasks/${task}.md`], 30_000);
    const tipSha = tipBlob.ok ? tipBlob.stdout.trim() : "";
    if (tipSha === gitBlobSha(landText)) {
      const head = await mechSh(["git", "-C", worktree, "rev-parse", "HEAD"], 30_000);
      const headSha = head.ok ? head.stdout.trim() : "";
      emitFanInTransitionEvent(
        ctx, task, "ready", "done", new Date().toISOString(), landText,
        /^[0-9a-f]{40,64}$/i.test(headSha) ? headSha : null, "worker-fan-in flipTaskDone",
      );
      return { ok: true, reason: null };
    }
    const res = await commitTaskStatusChange(worktree, task, file, landText, flipMessage);
    if (res.ok) emitFanInTransitionEvent(ctx, task, "ready", "done", res.at, landText, res.commit, "worker-fan-in flipTaskDone");
    return res;
  }
  return { ok: false, reason: `expected status 'ready' or 'done', got ${from === null ? "none" : JSON.stringify(from)}` };
}

/**
 * B2 状态双写（SPEC-goal-branch-2026-10-03 §5，裁定⑪）：`done` 的语义是「已落到它的 mergeTarget」。
 *  mergeTarget 是一条 goal 分支时，代码照常 ff 到 `goal/<id>`（上一步），但合并【目标】不在 develop——而
 *  【派发/晋升读的是主检出盘上的 tasks/*.md，主检出跟随 develop】（CLAUDE.md 硬规则 11b）。若不把同一个
 *  done 翻转也写到 develop，worktree 回收后 develop 上仍是 ready ⇒ 任务被【反复派发】（本 gap 的缺陷）。
 *
 *  写路径 = 现有文档面写路径（⛔ 不自造）：主检出（root）上把 tasks/<task>.md 翻成 done 并 pathspec 限定
 *  提交（commitTaskFile，⛔ 不裸 commit 扫共享 index）→ propagateDocBranchToDevelop（ff-only + 语义兜底，
 *  把 doc 分支推到 develop）。主检出已是 done（上一轮部分成功的残留）⇒ 不重复提交，仅再同步一次。
 *
 *  ⛔ 只在 `mergeTarget !== "develop"` 时调用（develop 目标路径逐字不变，AC1）：develop 目标下 done 随
 *  ff 直接落到 develop，不需要也不得产生额外的文档面提交。
 *
 *  拒绝取值（硬规则 3b/6）：主检出任务文件读不到 / 无 frontmatter / 状态非 ready|done / 提交失败 /
 *  propagate 返回 false ⇒ {ok:false, reason}（⛔ 不与「已同步」同形）。
 */
async function syncDoneToDocFace(root: string, task: string): Promise<{ ok: boolean; reason: string | null }> {
  const rel = `tasks/${task}.md`;
  const file = path.join(root, rel);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { ok: false, reason: `doc-face task file unreadable: ${(e as Error).message}` };
  }
  const split = splitTaskFile(text);
  if (!split) return { ok: false, reason: "doc-face task file has no frontmatter" };
  const from = statusFromFrontmatter(split.frontmatterRaw);
  if (from !== "ready" && from !== "done") {
    return { ok: false, reason: `doc-face status expected 'ready'/'done', got ${from === null ? "none" : JSON.stringify(from)}` };
  }
  if (from === "ready") {
    const flipped = patchStatusField(split.frontmatterRaw, "done");
    if (!flipped.ok) return { ok: false, reason: `doc-face flip failed: ${flipped.reason}` };
    const nextText = `${split.open}${flipped.fm}${split.close}${split.body}`;
    fs.writeFileSync(file, nextText, "utf8");
    const at = new Date().toISOString();
    if (!commitTaskFile(root, rel, `tasks: 翻 ${task} done（goal 分支落地，状态双写 develop）`)) {
      return { ok: false, reason: "doc-face commit failed" };
    }
    // gap-task-status-events-contract-v1: the doc-face done is a REAL status change in its own right
    // (this is the one that reaches develop when the merge target is a goal branch) ⇒ one v1 event,
    // appended after its commit. The worktree-side flip above emits its own event for its own commit;
    // only one of the two ever reaches a given ref, so a ref-scoped reconcile counts one, not two.
    const rev = await mechSh(["git", "-C", root, "rev-parse", "HEAD"]);
    const sha = rev.ok ? rev.stdout.trim() : "";
    emitFanInTransitionEvent({ root }, task, "ready", "done", at, nextText, /^[0-9a-f]{40,64}$/i.test(sha) ? sha : null, "worker-fan-in syncDoneToDocFace");
  }
  if (!propagateDocBranchToDevelop(root)) {
    return { ok: false, reason: "propagateDocBranchToDevelop failed (doc→develop ff-only ∧ semantic fallback both failed)" };
  }
  return { ok: true, reason: null };
}

/** 解析 `packages/quay/src/` 子树下一模块（shipped 感知，⛔ 硬编码 packages/quay/src 布局锚点）：
 *  源树上下文（base 是 quay 源树，含 packages/quay/src/<rel>）⇒ base/packages/quay/src/<rel>；
 *  shipped 上下文（npm 包把 packages/quay/ 打平到包根、base 无 packages/）⇒ <包根>/src/<rel>。
 *  包根 = resolveKernelPluginRoot() 的父目录（源树 = <repo>/plugin 的父 <repo>；shipped = <pkg>/plugin
 *  的父 <pkg>——实测 /tmp/ac207-prefix/lib/node_modules/quay/ 下 src/ 与 plugin/ 平级）。存在性判定
 *  （fs.existsSync）先试源树形、再退 shipped 形；两形互斥（同一 base 不会同时命中两种布局）。两形皆无
 *  时返回 shipped 形路径，import 的 MODULE_NOT_FOUND 由调用方 best-effort 捕获（与现状一致，不在此抛）。
 *  gap-fanin-gate-event-store-path-shipped-unsafe：appendCompleteGateEvent 与 ffMergeModule 两处
 *  packages/quay/src 锚点原为仓库布局硬编码，shipped npm 包（打平布局）下 MODULE_NOT_FOUND 被静默吞。
 *  ⚠️ gap-resolve-kernel-src-module-strip-types-node-modules：上述两调用点已改静态字面量动态 import
 *  （shipped bundle 由 coreSrcAliasPlugin 内联，消除 node_modules 下 .ts 的 runtime import）。本函数
 *  保留为布局解析单一真相源 + 测试锚点（AC4「双向不变」）；生产已无调用点。
 */
export function resolveKernelSrcModule(base: string, rel: string): string {
  // 布局判定已上收 driver-runtime.resolveQuaySrcModule（单一入口，⛔ 不再就地拼 `packages/quay/src`）：
  // 源树形（base 是 quay 源树 ⇒ 命中）与 shipped 打平形都在那一个入口里；两形皆无 ⇒ 旧契约的
  // shipped 形路径（以 **kernel 包根**为基准退回，⛔ 不是 base——base 是消费方/第三方 worktree，
  // 它没有 <base>/src），由调用方的 best-effort catch 兜。本函数已无生产调用点，仅测试锚点。
  return resolveQuaySrcModule(rel, base)
    ?? path.join(path.dirname(resolveKernelPluginRoot()), "src", rel);
}

/** gap-mechanical-fan-in-writes-no-complete-gateevent — 机械 fan-in 翻 done 后经既有 gate-event-store
 *  写 `complete` pass GateEvent（恢复 gap-loop-completion-path-produces-zero-gateevents AC2 在新路径上
 *  成立；⛔ 不手搓 append）。事件写到 <root>/.quay/gate-events.jsonl——与 CLI/loop 同一载体，
 *  stale-ready-audit.ts 的 bypassComplete 判据据此不再把机械 fan-in 的 done 误报为「绕过 QENG」。
 *  actor 缺省 "quay-driver"（区别于 CLI "quay-cli" / loop "outer"）。Package import 走动态
 *  pathToFileURL（同 loop-complete-task.ts：esbuild bundle 不解析 ../../packages/...）。best-effort：
 *  写失败返回 { ok:false }，不抛——fan-in 已 landed，观测写不得阻塞主执行（同 writeSuiteCapture）。 */
export async function appendCompleteGateEvent(
  root: string,
  task: string,
  actor = "quay-driver",
): Promise<{ ok: boolean; reason: string | null }> {
  try {
    // gap-resolve-kernel-src-module-strip-types-node-modules: shipped npm 包把 packages/quay/ 打平到
    // 包根，resolveKernelSrcModule 会解析到 <包根>/src/gate/gate-event-store.ts（node_modules 下的 .ts）
    // ⇒ Node ≥23.7 拒剥 ⇒ ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING。改静态字面量动态 import（同
    // send-to-session.ts 的 gap-ac205 手法）：源树相对路径直接解析；shipped bundle 由 build-plugin-dist.mjs
    // 的 coreSrcAliasPlugin 重指并 INLINE（bundle:true），无 runtime 落 node_modules .ts 的 import。
    // ⛔ 不用 pathToFileURL(计算路径)——esbuild 无法内联计算 specifier，shipped 下必挂。
    const { appendGateEvent } = await import(
      "../../packages/quay/src/gate/gate-event-store.ts"
    ) as { appendGateEvent: (logPath: string, event: unknown) => void };
    appendGateEvent(path.join(root, ".quay", "gate-events.jsonl"), {
      id: randomUUID(),
      item_id: task,
      pipeline_id: task,
      gate: "complete",
      actor,
      verdict: "pass",
      timestamp: new Date().toISOString(),
      payload: { from: "ready", to: "done" },
    });
    return { ok: true, reason: null };
  } catch (e) {
    return { ok: false, reason: (e as Error)?.message ?? String(e) };
  }
}

// ── ADR-007 per-milestone predicate on the MECHANICAL flip
//    (gap-mechanical-fan-in-flip-bypasses-adr007-dark-axis-predicate) ────────────────────────────
//
// ⚠️ THE IMPLEMENTATION MOVED (gap-worker-fan-in-cross-cutting-hooks-not-covered-by-extension-point).
// The step itself is unchanged; it is now a REGISTERED pre-flip hook in `worker-fan-in-hooks.ts`.
// It was moved because it is exactly the shape this task is about: measured over the
// `worker-post-909` window (`024f9d7f2..HEAD`), this step plus the slice-readings post reading were
// the two cross-cutting additions that had to be written straight into THIS file (288 of 307 new
// lines landed in the centre files = 93.8%). Keeping it here would have left the very counterexample
// the task cites standing. The three exports below stay on THIS module's import face only as
// re-exports so the existing test import (`worker-fan-in.test.mjs`) is byte-for-byte unchanged.
export {
  darkAxisVerdictForTaskFile,
  darkAxisTaskFileFor,
  appendDarkAxisGateEvent,
} from "./worker-fan-in-hooks.ts";

/** gap-mechanical-fan-in-per-suite-runid-unified — 生成一次机械 fan-in 的 per-suite runId
 *  （`mfi-<task>-<epoch-ms>-<rand>`）。⛔ 不用共享的 wk-prod（那是 driver 轮次号，一 driver 轮次内多个
 *  suite 共用，不能当 suite 身份）；也⛔ 不把 runId（fan-in 过程身份，锁/日志/ff 用它）当 suite 身份——
 *  suite 身份必须每次 fan-in 唯一（epoch-ms + rand 双重唯一）——AC2「同一 driver 轮次两个不同任务的
 *  per-suite runId 不同」。独立成函数供测试直接调用（⛔ 不内联 randomUUID 让「每次新」无处可验）。 */
export function newMechanicalSuiteRunId(task: string): string {
  return `mfi-${task}-${Date.now()}-${randomUUID().slice(0, 6)}`;
}

/** gap-fan-in-red-bucket-run-not-recorded — 机械 fan-in 的 suite 步缺省命令：经 full-suite-runner.ts
 *  --buckets 跑（正确的 runner，green+red 桶轮次都在 suite 退出时入 verification-round.jsonl），⛔ 不是
 *  平行 `bash scripts/test.sh --buckets`（绕开唯一 writer，红桶轮次零记录——硬规则 3b「没跑过」与
 *  「跑了但红」同形）。--root <worktree> 是受测检出（test.sh 在 worktree 内跑）；--state-dir <root>/.quay
 *  把 state/verification-round/measure-history/suite-load 落进共享主检出（/tests 的读取处）；--runner inner
 *  显式标注层身份；--log-file <suiteLogFile> 让 runner 把 suite 流 tee 进 fan-in 的 /tmp 日志
 *  （spawnSuiteAndWait 的静默看门狗盯其 mtime——runner 不写 stdout，须经此缝让看门狗看到进度）。
 *  --run-id <runId> 把 per-suite 身份传给 runner（gap-mechanical-fan-in-per-suite-runid-unified：
 *  runner 用它当 runId，贯穿 full-suite-state / generation guard / suite-load-<runId>.jsonl / 记录，
 *  使 /tests 按记录 runId 查得到负载曲线）。
 *  runner 路径经 kernelSiblingArgv 锚在本 kernel 安装位置（⛔ 非 opts.worktree ——
 *  gap-plugin-root-resolution-remaining-callsites-round2：第三方项目无 plugin/scripts/，锚在 worktree
 *  会 Cannot find module ⇒ 挡住任务落地）。
 *  抽成纯函数便于 worker-driver.test.mjs 断言缺省命令是 runner 而非 test.sh harness（AC2）。 */
/** 机械 fan-in suite 步的解析结果（硬规则 3b）。两种产物都是【一条 argv】，调用方从 argv 本身分不清
 *  「真会跑 suite」与「本项目没有测试能力（fail-closed exit 2）」——所以这里把成因一并交出来：
 *  `capabilityMissing` 非 null ⇒ `argv` 是 {@link suiteCapabilityFailClosed} 的产物。goal 并入据此给
 *  该步一个**独立 step 取值**（`suite-capability`），⛔ 不与「suite 跑了且失败」同形（读事件的人不会
 *  把一个项目配置问题当成代码问题去查）。 */
export interface MechanicalSuiteResolution {
  argv: string[];
  capabilityMissing: string | null;
}

/** `defaultMechanicalSuiteCommand` 的三态版（argv + 成因）。⛔ 判据只有一处：本函数是 suite 能力解析的
 *  单一实现，`defaultMechanicalSuiteCommand` 只是它的 argv 投影（5b：同一个判类不得写两份）。 */
export function resolveMechanicalSuiteCommand(opts: {
  task: string;
  worktree: string;
  root: string;
  suiteLogFile: string;
  runId: string;
}): MechanicalSuiteResolution {
  // 本仓库（scripts/test.sh 存在）⇒ full-suite-runner（本仓库 bucket 化测试基建，行为与修改前逐字
  // 一致）；第三方项目无该文件 ⇒ 直接委托 loop.test_command（全量）——⛔ 不调用 full-suite-runner
  // （其内部锚点假设本仓库结构，gap-driver-fanin-hardcoded-test-sh-third-party 范围扩展：修 5 处
  // __dirname 是治标，第三方本就不该走这条路径）。
  const contract = readLoopFanInContract(opts.worktree);
  const sr = contract.suiteRunner;
  if (sr.state === "invalid") {
    // 声明了但读不懂 ⇒ fail-closed，⛔ 不静默当成 delegated（那是把「配置写错」伪装成「跑过了」）。
    const cause = `suite-runner-declaration-unreadable: loop.suite_runner = ${sr.raw}（有效值：quay-buckets | delegated）`;
    return { argv: suiteCapabilityFailClosed(cause), capabilityMissing: cause };
  }
  if (sr.state === "declared" && sr.value === "quay-buckets") {
    return {
      argv: [
        "node", "--no-warnings", ...kernelSiblingArgv("full-suite-runner.ts"),
        "--buckets", opts.task,
        "--root", opts.worktree,
        "--state-dir", path.join(opts.root, ".quay"),
        "--runner", "inner",
        "--log-file", opts.suiteLogFile,
        "--run-id", opts.runId,
      ],
      capabilityMissing: null,
    };
  }
  // declared "delegated" 或未声明 ⇒ 用本项目自己声明的全量命令（loop.test_command）。该项目自己的
  // test_command（如 `node --test`）依赖 cwd 定位测试树 ⇒ 显式 cd 进 worktree 再跑
  // （spawnSuiteAndWait spawn 不设 cwd）。
  const testCommand = contract.testCommand;
  if (testCommand !== null) {
    return { argv: ["bash", "-c", `cd ${shq(opts.worktree)} && ${testCommand}`], capabilityMissing: null };
  }
  // 无全量测试能力（quay-init 对第三方已 fail-closed 缺 test_command，此分支仅防半初始化工作区）。
  // fail-closed 且可区分（⛔ 不与「suite 跑了且失败」同形）。⛔ 不再以「命令不存在」的 exit code 127
  // 形态出现——「能力不存在」须可区分于「命令不存在」（GOAL-012 退出条件②；
  // gap-ac227-third-party-capability-degradation）。
  const cause = sr.state === "declared"
    ? "no-suite-tooling: loop.suite_runner=delegated 但未声明 loop.test_command（无测试能力）"
    : "no-suite-tooling: 未声明 loop.suite_runner 且未声明 loop.test_command（无测试能力）";
  return { argv: suiteCapabilityFailClosed(cause), capabilityMissing: cause };
}

/** suite 步缺省命令（argv 投影，既有调用方与测试的 import 面逐字不变）。 */
export function defaultMechanicalSuiteCommand(opts: {
  task: string;
  worktree: string;
  root: string;
  suiteLogFile: string;
  runId: string;
}): string[] {
  return resolveMechanicalSuiteCommand(opts).argv;
}

/** 无测试能力的 fail-closed argv（exit 2 + 具名 cause；⛔ 不是 exit 127 的「命令不存在」形态）。 */
function suiteCapabilityFailClosed(cause: string): string[] {
  return ["bash", "-c", `echo ${shq(cause)} >&2; exit 2`];
}

/** gap-verification-round-bound-to-quay-shaped-suite-entry — 本 fan-in 的 suite 是否【不经
 *  full-suite-runner.ts】：只有声明 `suite_runner: quay-buckets` 才经该 runner；其余（delegated 或未
 *  声明）用它自己的 loop.test_command 跑全量 ⇒ runner 这条 verification-round 唯一 writer 不在路径上
 *  ⇒ 台账行须由本层补写（appendDelegatedSuiteRound）。
 *
 *  ⛔ 判据与 defaultMechanicalSuiteCommand / resolveScopedGateCommand 的分支【同源】（同一份声明），
 *  不新造第三种「算不算 quay 形态」的判法——三处一旦各判各的，「suite 跑在谁手里」与「谁负责入账」
 *  就会分叉（硬规则 5b：修一个别漏一簇）。
 *  未声明 test_command ⇒ false：那种工作区根本没有 suite 可跑（命令是 fail-closed exit 2 的「无测试
 *  能力」），没有「一轮 suite」可入账。 */
export function suiteRunsOutsideRunner(dir: string): boolean {
  const contract = readLoopFanInContract(dir);
  const viaBucketsRunner =
    contract.suiteRunner.state === "declared" && contract.suiteRunner.value === "quay-buckets";
  return !viaBucketsRunner && contract.testCommand !== null;
}

/** gap-verification-round-bound-to-quay-shaped-suite-entry — 第三方 fan-in 的 verification-round 入账：
 *  suite 的执行入口是项目自己的（loop.test_command），但【台账写入与「suite 由谁跑」解耦】——本函数把
 *  这一轮追加进 <root>/.quay/verification-round.jsonl（/tests 卡片读的正是这条载体）。
 *
 *  ⛔ 复用既有 shared writer（buildPreVerifiedRoundRecord + appendPreVerifiedRound）：runId/taskId/
 *  startedAt/durationMs/commit 全取本轮 fan-in 的真实读数；state 由调用方按 suite 结果给（绿/红都入账，
 *  与 full-suite-runner 的「红绿皆入账」契约一致——否则「跑了且红」与「没跑过」同形，硬规则 3b）。
 *  preverified=false（suite 确在本轮 fan-in 内真跑了，⛔ 非复用 capture）。
 *
 *  cpu_time_s 显式 null + cpu_source='not-wired'：第三方路径没有 cgroup scope / gnu-time 包裹 ⇒ 未测得，
 *  ⛔ 不写 0（0 会把「没测」伪装成「测得约 0」，硬规则 4）。laneCount 取 defaultLaneCount()——与同一轮
 *  mirrorMechanicalFanInSuiteState 写进 full-suite-state.json 的值同源，两个载体对同一轮不各说各话。
 *
 *  best-effort（观测写不得阻塞主执行，同 writeSuiteCapture / mirrorMechanicalFanInSuiteState）：失败返回
 *  {ok:false, reason}，由调用方 trace 进 .quay/fan-in-step-trace.jsonl —— 失败可见，但不伪装成通过
 *  （硬规则 3b：观测写失败的取值必须与「写成功」可区分）。 */
export function appendDelegatedSuiteRound(o: {
  task: string;
  runId: string;
  root: string;
  commit: string;
  startedAt: string;
  durationMs: number;
  state: "green" | "red";
  suiteLog: string;
  /** 受测 checkout（读它的 .quay/config.yml 的 loop.test_output —— AC5：项目声明的输出约定）。 */
  worktree: string;
  /**
   * gap-watchdog-killed-round-writes-no-verification-round-record — 这一轮【没有任何结论】时给一个
   * 机器 token（今天的取值：`watchdog-killed`）。与 `state` 一起传时产出 NOT-EVALUATED 形状
   * （state=red + evaluated=false + reason=<token>，⛔ 无 failures[]）。省略 = 既有行为逐字不变。
   * ⛔ 该形状与绿轮/红轮都可区分（evaluated:false vs true），这正是硬规则 3b 要的「独立取值」。
   */
  notEvaluated?: string;
}): { ok: boolean; reason: string | null; applied: Record<string, number> | null } {
  try {
    // AC5 — 项目自己声明的输出约定（缺声明 ⇒ null ⇒ writer 走内建解析，零回归）。
    const testOutput = readLoopTestOutput(o.worktree);
    const built = buildPreVerifiedRoundRecord({
      taskId: o.task,
      runId: o.runId,
      startedAt: o.startedAt,
      durationMs: o.durationMs,
      laneCount: defaultLaneCount(),
      load: readLoadAvg(),
      commit: o.commit,
      preverified: false,
      runner: "inner",
      state: o.state,
      // ⛔ 未传时显式 undefined（不是空串）——空串会落进 builder 的 token 校验分支并 fail-closed，
      // 把「评估过的一轮」误判成参数错（可区分取值不得被一个缺席参数伪造，硬规则 6）。
      notEvaluated: o.notEvaluated,
      suiteLog: o.suiteLog,
      // ⚠️ 字面量 "null"（字符串）而不是 JS null：writer 的「考虑过但取不到」哨兵是 CLI 形态的
      // `--cpu-time-s null`（builder 里 `raw === "null"` ⇒ 记录 cpu_time_s=null，硬规则 6/AC6），而 JS
      // null 会被 builder 的 `!= null` 判成「没传」⇒ 字段整个缺席（cpu_source 却写着 not-wired，两半不自洽）。
      cpuTimeS: "null",
      cpuSource: "not-wired",
      testOutput,
      root: o.root,
    }) as { record?: unknown; error?: string; appliedDeclared?: Record<string, number> | null };
    if (built.error) return { ok: false, reason: built.error, applied: null };
    appendPreVerifiedRound(path.join(o.root, ".quay", "verification-round.jsonl"), built.record);
    return { ok: true, reason: null, applied: built.appliedDeclared ?? null };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e), applied: null };
  }
}

/** fan-in 过程日志文件名（`.quay/fan-in-<task>-<runId>.log` 的 basename）。runId 唯一后缀 ⇒ 跨 relaunch
 *  不复用（同 gap-fan-in-suite-log-cross-relaunch-reuse 防护——旧轮内容不残留）；runId 先 sanitize 到
 *  `[A-Za-z0-9_.-]`（⛔ 不把未净化的 runId 当路径段）。 */
export function fanInLogFileName(task: string, runId: string): string {
  const runIdSafe = runId.replace(/[^A-Za-z0-9_.-]/g, "_");
  return `fan-in-${task}-${runIdSafe}.log`;
}

/** gap-fan-in-suite-log-same-runid-overwrite — suite 日志文件名的【任务边界】分隔符。⛔ 不能用 `-`：
 *  任务 id 本身 kebab-case（实测 DIR-035 / DIR-035-A、exp5-M-CRYST / exp5-M-CRYST-A2 等前缀碰撞 300+ 对），
 *  用 `-` 分隔 ⇒ 轮转按 `fan-in-suite-<task>-` 前缀匹配会把兄弟任务（`<task>-<suffix>`）的日志一并删掉
 *  （硬规则 5b：修一个别漏一簇）。`~` 不在 task/runId 的 sanitize 字符集 `[A-Za-z0-9_.-]` 内 ⇒ 它只能
 *  是分隔符本身，前缀 `fan-in-suite-<task>~` 对任意 task id 都无歧义。 */
const SUITE_LOG_DELIM = "~";

/** suite 日志文件名（`.quay/fan-in-suite-<task>~<runId>~<attempt>.log` 的 basename）。runId 唯一后缀 ⇒
 *  跨 relaunch 不复用（同 gap-fan-in-suite-log-cross-relaunch-reuse 防护——旧轮内容不残留）；attempt
 *  唯一后缀（epoch-ms + rand 双唯一）⇒ 同一 runId 内多次独立 suite 运行互不覆盖
 *  （gap-fan-in-suite-log-same-runid-overwrite AC1）。task/runId 都先 sanitize 到 `[A-Za-z0-9_.-]`
 *  （⛔ 不把未净化的 id 当路径段；也保证 `~` 分隔符在 id 内部永不出现 ⇒ 轮转前缀匹配无歧义）。 */
export function suiteLogFileName(task: string, runId: string, attempt: string): string {
  const taskSafe = task.replace(/[^A-Za-z0-9_.-]/g, "_");
  const runIdSafe = runId.replace(/[^A-Za-z0-9_.-]/g, "_");
  return `fan-in-suite-${taskSafe}${SUITE_LOG_DELIM}${runIdSafe}${SUITE_LOG_DELIM}${attempt}.log`;
}

/** 生成一次 suite 日志的 attempt 后缀（epoch-ms + rand 双唯一——同一 runId 内多次 suite 不覆盖）。
 *  独立成函数供测试直接调用（⛔ 不内联 randomUUID 让「每次新」无处可验；同 newMechanicalSuiteRunId 形态）。 */
export function newSuiteLogAttemptSuffix(): string {
  return `${Date.now()}-${randomUUID().slice(0, 6)}`;
}

/** 轮转：删除某任务名下全部历史 suite attempt 日志（landed 后调用——任务落地，红 attempt 日志不再
 *  需要回溯，⛔ 长期运行 .quay/ 无限堆积孤儿 fan-in-suite-*.log；gap-fan-in-suite-log-same-runid-
 *  overwrite AC3）。用 `<task>~` 前缀精确匹配（⛔ 裸 `<task>-` 会误删兄弟任务 `<task>-<suffix>` 的日志）。
 *  best-effort：删除失败不致命（landing 判定不依赖它）。返回删除的文件数（供 trace）。 */
export function pruneTaskSuiteLogs(root: string, task: string): number {
  const dir = path.join(root, ".quay");
  const taskSafe = task.replace(/[^A-Za-z0-9_.-]/g, "_");
  const prefix = `fan-in-suite-${taskSafe}${SUITE_LOG_DELIM}`;
  let removed = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(prefix) && name.endsWith(".log")) {
        try {
          fs.rmSync(path.join(dir, name), { force: true });
          removed += 1;
        } catch { /* best-effort — 单文件删除失败不阻断轮转 */ }
      }
    }
  } catch { /* best-effort — 目录缺失/不可读 ⇒ 无可轮转 */ }
  return removed;
}

/** 追加一行 fan-in 过程 trace（JSONL，一行一 JSON；首字段 ts）。写失败不致命（运行时日志，
 *  ⛔ 不因日志写失败炸 fan-in——trace 是观测面不是正确性闸）。 */
export function appendFanInTrace(file: string, entry: Record<string, unknown>): void {
  const rec = { ts: new Date().toISOString(), ...entry };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(rec) + "\n", "utf8");
  } catch { /* best-effort runtime log */ }
}

// ── Fan-in delta shadow evaluation (gap-fan-in-delta-shadow-evaluation) ──────────────────────────────
// The shadow record is a PURE OBSERVATION appended at the step-4 delta judgment: current verdict vs the
// ONE candidate rule (`--classify-delta --shadow`), plus the identity fields (task / runId /
// perSuiteRunId / baseline/candidate SHA / delta) the report needs to re-derive and JOIN the record to
// the full-verification result (AC2/AC4). It is written into the EXISTING shared carrier
// `.quay/fan-in-step-trace.jsonl` as a `delta-shadow` step-end event (the same carrier that already
// holds suite-skip / suite-end / scoped-gate) — ⛔ no NEW carrier, so the carrier-registry completeness
// gate and the gitignore ratchet are untouched. Writing is best-effort (appendFanInStepTrace swallows a
// write failure) — a shadow write failure must never change the fan-in's release decision (AC6).

/** Build ONE delta shadow record from the step-4 judgment inputs. Pure (no IO) — the caller already
 *  has the git SHAs and the shadow classify JSON. `currentCodeDelta` is the raw `--classify-delta`
 *  stdout ("" = doc-only, path list = code, CLASSIFY_FAILED = could not judge); `shadow` is the parsed
 *  `--classify-delta --shadow` JSON line (or null when the shadow classify itself failed). The returned
 *  object is spread into `appendFanInStepTrace(…, "delta-shadow", "end", …)` — task/runId/ts live on
 *  the carrier envelope, everything below is the shadow's own structured reading. */
export function buildDeltaShadowRecord(fields: {
  perSuiteRunId: string; mergeTarget: string;
  baselineSha: string; candidateSha: string; delta: string[];
  currentCodeDelta: string; needSuite: boolean; reuseSkip: boolean;
  shadow: Record<string, unknown> | null; shadowError: string | null;
}): Record<string, unknown> {
  const { perSuiteRunId, mergeTarget, baselineSha, candidateSha, delta, currentCodeDelta, needSuite, reuseSkip, shadow, shadowError } = fields;
  const classifyFailed = currentCodeDelta === CLASSIFY_FAILED;
  const currentCodePaths = classifyFailed ? [] : currentCodeDelta.split("\n").map((s) => s.trim()).filter(Boolean);
  const candidateCodePaths = (shadow && !shadow.classifyFailed && Array.isArray(shadow.candidateCodePaths))
    ? (shadow.candidateCodePaths as string[])
    : null;
  const candidateSkippable = (shadow && !shadow.classifyFailed && Array.isArray(shadow.candidateSkippable))
    ? (shadow.candidateSkippable as string[])
    : null;
  return {
    kind: "delta-shadow",
    ruleVersion: shadow && typeof shadow.ruleVersion === "string" ? shadow.ruleVersion : "unknown",
    ruleName: shadow && typeof shadow.ruleName === "string" ? shadow.ruleName : "unknown",
    perSuiteRunId,
    mergeTarget,
    baselineSha,
    candidateSha,
    delta,
    current: {
      classifyFailed,
      codePaths: currentCodePaths,
      needSuite,
      reuseSkip,
    },
    candidate: {
      classifyFailed: shadow ? (shadow.classifyFailed === true) : true,
      codePaths: candidateCodePaths,
      skippable: candidateSkippable,
    },
    divergence: shadow && typeof shadow.divergence === "string" ? shadow.divergence : "not-evaluated",
    shadowError,
  };
}

// ── scoped-gate cache（gap-worker-premerge-scoped-gate-cache）──────────────────────────────────────
// worker 退出前 agent-mediated pre-merge + scoped test 后，机械记录 (task, developSha, verdict=pass)
// 到 .quay/scoped-gate-cache.json（仿 .quay/doc-check-cache.json 的既有模式）。driver 锁内
// merge-develop 之后、scoped-gate 之前查这份缓存：当且仅当锁内合并到的 develop tip 与 worker 记录的
// developSha 完全一致才跳过 scoped-gate（可证明冗余——worker 已对着这个确切状态验证过绿）；develop
// 前进 / 缓存缺失 / 读不懂 ⇒ 照跑（fail-closed，与 docCheckLeg 的「面未变才命中、算不出就照跑」同一条
// 纪律）。只缓存绿、⛔ 键算不出 ⇒ 照跑。
// 读/写原语【只有一处实现】= doc-check-cache.ts 的 readGreenCache/writeGreenCache（下面的
// readScopedGateCache/writeScopedGateCache 是别名而非复制）——两面的缓存曾是逐字相同的两份函数体。

/** 缓存键 = `${task}\t${developSha}`（task id 不含 \t；developSha 是 develop tip 的完整 sha）。
 *  (task, developSha) 二元组唯一确定键——develop 前进一个提交即失配（未命中照跑）。 */
export function scopedGateKey(task: string, developSha: string): string {
  return `${task}\t${developSha}`;
}

/** 缓存条目形：最后一个 GREEN scoped-gate verdict，键 = scopedGateKey(task, developSha)。
 *  ⛔ 不是第二份声明——green-verdict 条目形只有一处定义：doc-check-cache.ts 的 GreenCacheEntry。 */
export type ScopedGateCacheEntry = GreenCacheEntry;

/** 读键为 `key` 的缓存绿 verdict。命中（key 完全一致 + ok:true）⇒ true；未命中/缺失/损坏/非绿 ⇒
 *  null（fail-closed——null 永不是命中）。实现 = doc-check-cache.ts 的共享 readGreenCache（别名，
 *  ⛔ 不复制函数体——本函数体曾与 readDocCheckCache 逐字相同，见 gap-routine-semantic-dedup-scan-
 *  doc-check-cache-vs-scoped-gate-cache）。 */
export const readScopedGateCache = readGreenCache;

/** 写 GREEN verdict（原子替换；只有绿才被缓存——worker 仅在 scoped 门跑绿后调用）。best-effort：
 *  写失败 ≠ fan-in 失败。实现 = doc-check-cache.ts 的共享 writeGreenCache（别名，⛔ 不复制函数体）。 */
export const writeScopedGateCache = writeGreenCache;

// ── scoped 门取值（三态；gap-scoped-gate-thin-selection-not-same-shape-as-green）─────────────────────
// 缺陷：scoped 命令【取零个测试文件】时退出 0，fan-in 把它记成与「真评了 ≥1 个文件且全绿」同形的
// ok:true ⇒ 硬规则 3b 的假绿。生产实例（claudecodeui `scripts/test.sh:114`）：交付物是 `scripts/*.sh`
// 的任务从 `## Touches` 抽到 0 个 `*.test.*` ⇒ 打印 `no scoped test files for <id> (thin)` 后 exit 0，
// fan-in 侧记成 ok:true；项目不得不自造 `scripts/suite-scope-check.sh` 自救。
//
// 修法 = 把契约写成【接口】（scoped 命令自己有「评没评」的知识，只有它能说）：
//   scoped 命令**没有可评对象**时，必须往 stdout 打一行 `SCOPED-THIN selected=<n>`（thin ⇒ n=0）
//   并仍以 exit 0 退出。fan-in 见到该标记 ⇒ 记 `not-evaluated`（⛔ 不记 green，也⛔ 不当失败——
//   全量 suite 照跑，那才是唯一真评过的东西）。⛔ 未打印标记的命令无法与 green 区分——这是契约的
//   代价，故接口必须写进 quay-init 的文档供第三方遵循（plugin/skills/init/SKILL.md）。
//
// 退出码语义不变（0=绿 / 非零=红）；标记只在 exit 0 时才被读（非零 ⇒ red，fail-closed——一个真失败的
// 命令就是真失败，⛔ 不让「它说自己没评」把红洗成 not-evaluated）。

/** scoped 命令的输出契约标记。判定按【位置】：行首（trim 后）命中才算，⛔ 不是「输出里任意位置出现
 *  该词」（硬规则 2：注释/字符串/日志正文里提到不算命中）。 */
export const SCOPED_THIN_MARKER = "SCOPED-THIN";

/** scoped 门的取值（三态，两两不同形，硬规则 3b）：green = 真评了且全绿；red = 真评了且有红；
 *  not-evaluated = **没评成**（thin / 该项目未声明该能力 / 声明不可读）。⛔ 第三态不得与「合格」
 *  共用取值——那正是本缺陷的形态。 */
export type ScopedGateVerdict = "green" | "red" | "not-evaluated";

/** 从 scoped 命令的输出（stdout+stderr 合并流）里读输出契约标记。无标记 ⇒ `{thin:false}`（调用方
 *  按「真评了」处理——契约面上无可区分信息，⛔ 不臆造）。有标记 ⇒ thin:true，并尽力取 `selected=<n>`
 *  （取不到 ⇒ null，⛔ 不伪造成 0——「没写计数」与「评了 0 个」不同形）。 */
export function parseScopedThin(output: string): { thin: boolean; selected: number | null; detail: string } {
  const line = String(output ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith(SCOPED_THIN_MARKER));
  if (line === undefined) return { thin: false, selected: null, detail: "" };
  const m = /(?:^|\s)selected=(\d+)(?:\s|$)/.exec(line);
  const selected = m ? Number(m[1]) : null;
  return { thin: true, selected, detail: selected === null ? line : `selected=${selected}` };
}

/** scoped 门三态取值的单一真相源（fan-in 执行侧的三个入口共用：未声明该能力 / 缓存命中 / 真跑）。
 *  ⛔ 取值与 reason 只在这里产生——判据与测试对着同一处，⛔ 不各写一套标准。
 *  - skip      ⇒ not-evaluated（reason = 该项目的可区分取值）
 *  - cache-hit ⇒ green（worker 已对着【同一 develop tip】跑绿，出处写在 reason 里；⛔ 不是「没评」）
 *  - run       ⇒ exit 非零 ⇒ red；exit 0 且有 thin 标记 ⇒ not-evaluated；否则 green
 *  只有 run 的 not-evaluated 带 `scoped-thin(...)` 出处（它是本任务新增的那一态）。 */
export function scopedGateVerdict(o:
  | { state: "skip"; skipReason: string }
  | { state: "cache-hit" }
  | { state: "run"; ok: boolean; output: string }): { verdict: ScopedGateVerdict; reason: string | null } {
  if (o.state === "skip") return { verdict: "not-evaluated", reason: o.skipReason };
  if (o.state === "cache-hit") return { verdict: "green", reason: "cache-hit(worker-premerge)" };
  if (!o.ok) return { verdict: "red", reason: null }; // 判词走既有失败摘要路径（⛔ 不在这里另造一套）
  const thin = parseScopedThin(o.output);
  if (thin.thin) return { verdict: "not-evaluated", reason: `scoped-thin(${thin.detail})` };
  return { verdict: "green", reason: null };
}

/** 本轮重跑子进程的墙钟上限（gap-fan-in-suite-red-no-in-round-rerun-of-red-files 的测试缝
 *  `opts.rerunTimeoutMs` 的缺省）。重跑只跑【日志点名的失败文件】（通常远小于全量 suite 的 9-11min），
 *  但给足余量：它不是正确性闸，长一点只花时间；⛔ 被中止 ⇒ `rerun-not-evaluated`（fail-closed，不放行）。 */
export const RERUN_TIMEOUT_MS = 300_000;

/** `baseline-red` 判成 `not-evaluated` 时，reason 里携带的基线重跑日志尾部上限（字符）。
 *  gap-baseline-red-unevaluable-reason-carries-rerun-status —— reason 会进 `.quay/fan-in-step-trace.jsonl`
 *  （持续增长），所以尾部必须**有界**；`400` 够放下「退出原因」那一两行，又让整条 reason 留在
 *  人类可读的尺度内（AC1 的 reason 总长上界 600）。⛔ 只在这一处定义（调用处不写字面量）。 */
export const BASELINE_UNEVALUABLE_TAIL_CHARS = 400;

/** 基线重跑日志的**有界尾部**：最后 5 个非空行、逐行 trim、以 ` | ` 连接，再按
 *  `BASELINE_UNEVALUABLE_TAIL_CHARS` 从左侧截断。
 *  WHY 是「最后几行」而不是整份日志：`PREBUILT_DIST_MISSING` / runner 的终止判词都写在尾部，
 *  而 reason 要进共享 step trace ⇒ 篇幅是硬约束。⛔ 空输入返回 `""`（调用方写成 `tail: ` 也是可读的
 *  「没有尾部」，不与「没跑」同形——后者由 `log=unwritten` 表达）。 */
export function baselineLogTail(text: string): string {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(-5);
  return lines.join(" | ").slice(-BASELINE_UNEVALUABLE_TAIL_CHARS);
}

// ── prebuilt dist（gap-worktree-prebuild-dist-contract）───────────────────────────────────────────
//
// 病根：`8b1cb76f4` 把 build 移出 `scripts/test.sh` 后，**机械 fan-in 没有任何 build 步**，而
// `packages/quay/test/helpers/cli-entry.mjs` 在 bundle 缺失/陈旧时**静默回退**到 `bin/quay.ts`
// ⇒ fan-in/worktree suite 跑在 .ts 源入口上（`QUAY_CLI.endsWith(".js")` 红，三个 fan-in 被卡）。
// 修法：fan-in 在 scoped 门与全量 suite **之前**，于**任务 worktree 内**跑一次真 build
// （Core + Native + `sync-vendor --sync-dist`），或复用一棵**按 tree SHA 键控**的预构建缓存；
// 两读数 `build_dist_ms` / `prebuiltSource` 落进 fan-in trace。
//
// `prebuiltSource` 的取值与 `scripts/test.sh` 的 preflight 词表**同一套**（硬规则 3b：不同事实
// ⛔ 不共用取值）：
//   fresh-build    本次 fan-in 真的跑了 build（build_dist_ms = 实测墙钟）
//   tree-cache     命中 (tree SHA) 预构建缓存，只做了拷贝（build_dist_ms = null：没测就是不适用）
//   not-applicable 第三方项目（无 quay build 入口）——⛔ 与「构建过」同形
//   build-failed   构建命令失败（build_dist_ms = 失败前实测墙钟）
//
// 缓存键 = `git rev-parse HEAD^{tree}`（build 产物是树 + 工具链的纯函数；单机单工具链下 tree SHA
// 是正确键）。命中前逐文件校验 size+sha256 ⇒ 半拷贝/被中断的缓存**读成 miss 并重建**，⛔ 不会
// 把残缺产物当新鲜 bundle 拷进 worktree（硬规则 3b 的镜像半边）。
const PREBUILT_DIST_DIRS = [
  "packages/quay/dist",
  "packages/quay-native/dist",
  "plugin/vendor/quay/dist",
  "plugin/vendor/quay-native/dist",
] as const;

/** 缓存保留的 tree 数（每棵 ~数 MB；只按 mtime 淘汰最旧的，⛔ 不设「无限制」字面值——见硬规则 4 推论二）。 */
const PREBUILT_DIST_CACHE_KEEP = 8;

/** `prebuiltSource` 的完整词表（导出给测试/读者的**唯一**取值来源）。 */
export type PrebuiltDistSource = "fresh-build" | "tree-cache" | "not-applicable" | "build-failed";

export interface PrebuiltDistReading {
  ok: boolean;
  source: PrebuiltDistSource;
  /** 真 build 的实测墙钟；`null` = 本次没有 build（缓存命中/不适用），⛔ 不是 0。 */
  buildDistMs: number | null;
  reason: string | null;
  /** 失败时的子进程结果（调用方据此走 `fail()` 的裸流摘要路径）。 */
  last: MechShResult | null;
}

interface PrebuiltDistManifest {
  treeSha: string;
  builtAt: string;
  files: Record<string, { size: number; sha256: string }>;
}

/** 列出 worktree 内四个 dist 目录下的全部文件（repo-relative），目录缺省 = 空。 */
function listPrebuiltDistFiles(worktree: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    const abs = path.join(worktree, rel);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return; // 目录不存在 —— 没有产物
    }
    for (const e of entries) {
      const childRel = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(childRel);
      else if (e.isFile()) out.push(childRel);
    }
  };
  for (const rel of PREBUILT_DIST_DIRS) walk(rel);
  return out.sort();
}

/** 写缓存：manifest 最后落盘（内容 = 每个产物的 size+sha256），半拷贝的缓存因此读不成 hit。 */
function writePrebuiltDistCache(cacheDir: string, worktree: string, treeSha: string): void {
  fs.rmSync(cacheDir, { recursive: true, force: true });
  const files: PrebuiltDistManifest["files"] = {};
  for (const rel of listPrebuiltDistFiles(worktree)) {
    fs.mkdirSync(path.dirname(path.join(cacheDir, rel)), { recursive: true });
    fs.copyFileSync(path.join(worktree, rel), path.join(cacheDir, rel));
    files[rel] = { size: fs.statSync(path.join(worktree, rel)).size, sha256: sha256File(path.join(worktree, rel)) };
  }
  const manifest: PrebuiltDistManifest = { treeSha, builtAt: new Date().toISOString(), files };
  fs.writeFileSync(path.join(cacheDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
}

/** 校验缓存：tree SHA 一致 ∧ 每个 manifest 文件都存在且 size+sha256 相符。任何读不懂 ⇒ false。 */
export function verifyPrebuiltDistCache(cacheDir: string, treeSha: string): boolean {
  let manifest: PrebuiltDistManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(cacheDir, "manifest.json"), "utf8")) as PrebuiltDistManifest;
  } catch {
    return false;
  }
  if (!manifest || manifest.treeSha !== treeSha || !manifest.files || typeof manifest.files !== "object") return false;
  const rels = Object.keys(manifest.files);
  if (rels.length === 0) return false;
  for (const rel of rels) {
    const full = path.join(cacheDir, rel);
    try {
      if (fs.statSync(full).size !== manifest.files[rel].size) return false;
      if (sha256File(full) !== manifest.files[rel].sha256) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** 把缓存中的产物原样铺回 worktree（先清空目标 dist 目录 ⇒ 不残留上一棵树的文件）。 */
function restorePrebuiltDistCache(cacheDir: string, worktree: string): void {
  const manifest = JSON.parse(fs.readFileSync(path.join(cacheDir, "manifest.json"), "utf8")) as PrebuiltDistManifest;
  for (const rel of PREBUILT_DIST_DIRS) {
    fs.rmSync(path.join(worktree, rel), { recursive: true, force: true });
  }
  for (const rel of Object.keys(manifest.files)) {
    const dest = path.join(worktree, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(cacheDir, rel), dest);
  }
}

/** 只保留最近 PREBUILT_DIST_CACHE_KEEP 棵树的缓存（best-effort；清理失败不改变 build 结论）。 */
function prunePrebuiltDistCache(cacheRoot: string, keep: string): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(cacheRoot, { withFileTypes: true });
  } catch {
    return;
  }
  const dirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => ({ full: path.join(cacheRoot, e.name), mtimeMs: (() => { try { return fs.statSync(path.join(cacheRoot, e.name)).mtimeMs; } catch { return 0; } })() }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const d of dirs.slice(PREBUILT_DIST_CACHE_KEEP)) {
    if (d.full === keep) continue;
    try { fs.rmSync(d.full, { recursive: true, force: true }); } catch { /* best-effort */ }
  }
}

/**
 * 保证 worktree 里有一份**新鲜的**预构建 dist（fan-in 的 scoped 门/全量 suite 之前唯一入口）。
 * 第三方项目（无 quay build 入口）⇒ `not-applicable` + ok（⛔ 不假装构建过）。
 *
 * ⛔ EVERY path here is PHYSICAL (`fs.realpath`), never the caller's spelling. WHY (measured
 * 2026-12-11): a build entry decides "was I RUN, or IMPORTED?" from `argv[1]`, and the entries that
 * predate `packages/quay/scripts/build-entry-guard.mjs` compare it by URL equality —
 * `path.resolve(argv[1]) === fileURLToPath(import.meta.url)` — which is FALSE whenever a path
 * component is a symlink, because the ESM loader realpaths `import.meta.url` (this host:
 * `/home/yale` → `/data/home/yale`). Such an entry then exits **0 having built nothing**, and the
 * failure surfaces two steps later as `sync-vendor.sh … requires a built Core bundle` (exit 2).
 * The BASELINE tree is always a fresh checkout of develop, so it carries whatever guard develop has
 * ⇒ spawning it by real path is what keeps the fan-in A/B working on a tree that does not yet have
 * the guard fix. Same principle as `isDirectEntry` (plugin/scripts/gate-script-base.ts): a guard
 * must not depend on how the caller spelled the path.
 */
export async function ensurePrebuiltDist(o: { worktree: string; root: string }): Promise<PrebuiltDistReading> {
  let worktree = o.worktree;
  try {
    worktree = fs.realpathSync(o.worktree);
  } catch { /* 算不出实路径 ⇒ 用原拼法（⛔ 不因此判失败：构建结果本身才是判据） */ }
  const buildScript = path.join(worktree, "packages/quay/scripts/build-dist.mjs");
  if (!fs.existsSync(buildScript)) {
    return { ok: true, source: "not-applicable", buildDistMs: null, reason: "no quay build entry in this worktree", last: null };
  }

  let treeSha = "";
  try {
    const head = await mechSh(["git", "-C", worktree, "rev-parse", "HEAD^{tree}"], 30_000);
    if (head.ok) treeSha = head.stdout.trim();
  } catch { /* 读不出 tree ⇒ 不缓存（照常构建，fail-open 到「构建」而不是「跳过」） */ }
  const cacheRoot = path.join(o.root, ".quay", "prebuilt-dist");
  const cacheDir = treeSha ? path.join(cacheRoot, treeSha) : null;

  if (cacheDir && verifyPrebuiltDistCache(cacheDir, treeSha)) {
    try {
      restorePrebuiltDistCache(cacheDir, worktree);
      return { ok: true, source: "tree-cache", buildDistMs: null, reason: null, last: null };
    } catch {
      // 拷贝失败 ⇒ 落到真 build（⛔ 不能把「拷贝失败 + 旧 dist」当命中）
    }
  }

  const buildT0 = Date.now();
  const commands: string[][] = [
    ["node", path.join(worktree, "packages/quay/scripts/build-dist.mjs")],
    ["node", path.join(worktree, "packages/quay-native/scripts/build-dist.mjs")],
    ["bash", path.join(worktree, "plugin/scripts/sync-vendor.sh"), "--sync-dist"],
  ];
  for (const argv of commands) {
    const r = await mechSh(argv, 600_000);
    if (!r.ok) {
      return {
        ok: false,
        source: "build-failed",
        buildDistMs: Date.now() - buildT0,
        reason: `prebuilt-dist build failed: ${argv.slice(0, 2).join(" ")} (exit ${r.status ?? "null"})`,
        last: r,
      };
    }
  }
  const buildDistMs = Date.now() - buildT0;
  if (cacheDir) {
    try {
      writePrebuiltDistCache(cacheDir, worktree, treeSha);
      prunePrebuiltDistCache(cacheRoot, cacheDir);
    } catch { /* 缓存是加速器，不是正确性：写失败只记录 fresh-build */ }
  }
  return { ok: true, source: "fresh-build", buildDistMs, reason: null, last: null };
}

/**
 * driver 机械跑通一次无失败 fan-in 的 happy path（锁/merge/delta/typecheck/scoped门/suite/ff）。
 * ⛔ 语义失败点（merge 冲突 / anti-drift HARD FAIL / typecheck 红 / suite 红 / ff 失败）一律返回
 * outcome=red + step，由调用方回退旧 workflow 子代理兜底（本函数不调 LLM、不做语义修复）。
 * 锁在任一退出路径都会 release（finally）——成功 release 于 ff 之后（AC2）；失败也 release（回退的
 * workflow 子代理会重新 acquire，幂等）。
 */
export async function runMechanicalFanIn(opts: MechanicalFanInOptions): Promise<MechanicalFanInResult> {
  const { task, worktree, root, runId } = opts;
  // gap-mechanical-fan-in-per-suite-runid-unified — the per-suite runId (suite 身份，非 runId 的过程身份)。
  // Generated ONCE per fan-in (each fan-in = one suite) so the runner's full-suite-state / suite-load-
  // <runId>.jsonl / verification-round record all carry the SAME key the /tests page joins on.
  const perSuiteRunId = opts.perSuiteRunId ?? newMechanicalSuiteRunId(task);
  const mergeTarget = opts.mergeTarget ?? "develop";
  const slotBase = opts.slotBase ?? suiteLockBase(root);
  // ⛔ 非 root/plugin/scripts/（第三方项目无 plugin/）——resolveKernelShellSibling 锚在本 kernel 安装
  // 位置；缺 ⇒ 回退 kernel plugin root 下的同路径（suite 取槽时 `source <缺失路径>` 报错 ⇒ fail-closed）。
  const slotLib = opts.slotLib ?? (resolveKernelShellSibling("suite-slot-lib.sh")
    ?? path.join(resolveKernelPluginRoot(), "scripts", "suite-slot-lib.sh"));
  const suiteCapture = opts.suiteCapture ?? `/tmp/fan-in-suite-${task}.env`;
  const runIdSafe = runId.replace(/[^A-Za-z0-9_.-]/g, "_");
  // 过程日志（A1，gitignored 运行时日志）：.quay/fan-in-<task>-<runId>.log，逐步骤 trace。
  const fanInLog = path.join(root, ".quay", `fan-in-${task}-${runIdSafe}.log`);
  // 套件日志（A2）：从 /tmp 迁到 .quay/（durable——/tmp 系统清理实证见 3389 个测试遗留目录）。文件名带
  // runId + attempt——⛔ 不再复用 /tmp/fan-in-suite-${task}.log（跨 relaunch 残留旧轮内容，
  // gap-fan-in-suite-log-cross-relaunch-reuse）；attempt 唯一后缀 ⇒ 同一 runId 内多次 suite 互不覆盖
  // （gap-fan-in-suite-log-same-runid-overwrite AC1）。
  const suiteLogFile =
    opts.suiteLogFile ?? path.join(root, ".quay", suiteLogFileName(task, runId, newSuiteLogAttemptSuffix()));
  const suiteStateFile = opts.suiteStateFile ?? path.join(root, ".quay", "full-suite-state.json");
  const scriptsDir = opts.scriptsDir ?? resolveKernelScriptsDir();
  // P2 (gap-execution-loop-productization-p2-p4): the ff 持锁段 is now a TS module (packages/quay/
  // fan-in/ff-merge.ts), IMPORTED — ⛔ no shell-out to the retired bash fan-in-ff-merge.sh.
  // gap-resolve-kernel-src-module-strip-types-node-modules: 生产走静态字面量动态 import（源树相对解析，
  // shipped bundle 由 coreSrcAliasPlugin 内联）；opts.ffMergeModule 测试缝保留（hermetic 仓库 worktree
  // 无 packages/quay/src ⇒ 由测试显式传 FF_MERGE_MODULE）。
  // 编排脚本（anti-drift/classify/typecheck/ac-gate）：opts.scriptsDir 覆盖（hermetic 测试缝，⛔ 生产不用）
  // ⇒ <scriptsDir>/<name>.ts 直拼（带 --experimental-strip-types）；缺省 ⇒ kernelSiblingArgv（第三方项目无
  // plugin/scripts/，.ts 已 bundle 成 dist/*.js，resolveKernelSibling 回退到 .js 且不带 flag——
  // gap-plugin-root-resolution-remaining-callsites-round2）。
  const gateArgv = (name: string): string[] =>
    opts.scriptsDir
      ? ["node", "--experimental-strip-types", path.join(opts.scriptsDir, name)]
      : ["node", ...kernelSiblingArgv(name)];
  const antiDrift = gateArgv("anti-drift-touches-check.ts");
  const classify = gateArgv("select-static-checks-for-touches.ts");
  const typecheck = gateArgv("fan-in-ts-typecheck-gate.ts");
  const acGate = gateArgv("fan-in-ac-completion-gate.ts");
  // gap-worker-premerge-dead-set-check：worker 退出前的同一 argv（prompt 的 deadSetStep 同源）。
  const deadSet = gateArgv("registry-bare-filename-scan.ts");

  // gap-mechanical-fan-in-red-lock-times-null：失败结果在【release 之后】才读锁时间（同成功路径
  // :3625 的时机）——⛔ 不能在 try 内 return 时就地读（release 事件尚未落盘 ⇒ lockHoldSecs 恒 null），
  // 也不能事后补读（后续重试会追加更新的 acquire/release ⇒ readFanInLockHold 取最后一组 ⇒ 张冠李戴）。
  // pendingRed = 已获锁失败结果的待填句柄：verdictOf/failSuite 构造时不带锁字段，finally release 后统一填。
  let pendingRed: MechanicalFanInResult | null = null;
  // 持锁后复核判出 `landed-already` 的结果句柄（gap-fan-in-lock-recheck-worktree-absent-already-landed）：
  // 它同样在【release 之后】才读得到本轮的锁区间（同 pendingRed 的理由），故与 pendingRed 并列而不是
  // 复用后者——后者是红路径的句柄，语义不同（⛔ 不把「已落地」塞进红路径的待填槽）。
  let pendingLandedAlready: MechanicalFanInResult | null = null;

  // 准入许可（gap-fan-in-admission-bounded-by-suite-slots）：许可数 = suite 槽数 S（同一 SSOT），在
  // candidate-base 之前取、ff 之后立即放（见 try 首段的 WHY）。释放必须【恰好一次】且在任何 return 路径
  // 上都发生（队列里的人靠它前进）——故走 releaseAdmission()，finally 兜底。
  let admission: SuiteAdmissionPermit | null = null;
  let admissionReleased = false;
  const releaseAdmission = async (): Promise<void> => {
    if (admission === null || admissionReleased) return;
    admissionReleased = true;
    const admRelT0 = Date.now();
    await admission.release();
    trace({ step: "release-suite-admission", exit: 0, wall_ms: Date.now() - admRelT0, ok: true });
  };

  // D6：单步失败产出结构化 verdict（⛔ 不再是 `(stderr||stdout).trim()` 裸流）。裸流 dump 进 logFile、
  // summary 去噪保留「哪个测试失败」，reason 是 summary 的投影（旧读面，⛔ 不含 MODULE_TYPELESS 噪声）。
  const verdictOf = (step: string, exitCode: number | null, summary: string, logFile: string | null): MechanicalFanInResult => {
    const r = {
      outcome: "red",
      verdict: { step, verdict: "failed", exitCode, summary, logFile },
      step, reason: summary,
      suiteFinishedEpoch: null, suiteOutcome: null, suitePid: null, landedSha: null,
      suiteLog: null,
      fanInLog: path.basename(fanInLog),
      // suite 红之外的失败步：重跑不适用（`null` = 不适用，⛔ 不是「未评估」）；受测树 SHA 见
      // mergeTreeSha/developSha（suite 跑过才有值）。
      mergeTreeSha, developSha, failedTestFiles, rerun,
    } as unknown as MechanicalFanInResult; // 锁字段在 finally release 后填（见 pendingRed）
    pendingRed = r;
    return r;
  };
  const stepLogFile = (step: string): string =>
    `/tmp/fan-in-step-${task}-${runId.replace(/[^A-Za-z0-9_.-]/g, "_")}-${step}.log`;
  // 有裸流的机械步：stdout+stderr 全量 dump 进 logFile，summary 从合并流提取（⛔ 只取 stderr 会丢
  // stdout 里真正的测试结果——D6 的病根）。dump 失败不致命（logFile=null，summary 仍可定位）。
  const fail = (step: string, a: MechShResult): MechanicalFanInResult => {
    const combined = combinedOutput(a.stdout, a.stderr);
    const summary = extractFailureSummary(combined) || `exit ${a.status}`;
    const logFile = stepLogFile(step);
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile, combined, "utf8");
    } catch {
      return verdictOf(step, a.status, summary, null);
    }
    return verdictOf(step, a.status, summary, logFile);
  };
  // 无裸流的机械步（reason 已结构化：flip-done / exception；acquire-fan-in-lock 走独立构造——结构性例外）。
  const failClean = (step: string, summary: string, exitCode: number | null = null): MechanicalFanInResult =>
    verdictOf(step, exitCode, summary, null);

  // 逐步骤 trace（A1，gap-mech-fan-in-log-webui-visible-clickable）：每步追加一行 {ts, step, exit,
  // wall_ms, ok} 到 .quay/fan-in-<task>-<runId>.log（web 可见的过程日志），失败步附 reason。
  const trace = (entry: Record<string, unknown>): void => appendFanInTrace(fanInLog, entry);
  // suite 决策事件的两路 trace（gap-fan-in-step-trace-suite-step-stopped-writing）：ac-precheck /
  // suite-start / suite-end / suite-skip 除写 per-run 过程日志（trace()，web 详情页 a5a301e03 的读者）
  // 外，还必须镜像到共享载体 .quay/fan-in-step-trace.jsonl（appendFanInStepTrace，跨任务/跨时间聚合
  // 监控的读者，如 gap-archguard-p5-instrument-decay-standing-guard）——两者服务不同读者，⛔ 互斥=分裂
  // （原 bug：只写 per-run 让共享读者永久看不到这批步骤）。phase 统一 "end"（单发事件，⛔ 用 "begin"
  // 会给挂起检测留下「begin 无 end」的假挂起）。与 trace() 一一对应 ⇒ 两载体 suite 条目数一致（AC3）。
  //
  // 时长（gap-fan-in-step-trace-suite-steps-write-end-without-begin AC2）：共享载体上这批事件
  // **自带 `durationMs`**（= per-run 的 `wall_ms`，同一读数），因此 suite 时长不必、也不能靠
  // begin/end 配对得到（它们本就没有 begin——AC1 的孤儿根因）。两个载体各自的时长效字段名不同是
  // 刻意的：per-run 的读者（web 详情页 / fan-in-execute 的 poll 证书）认 `wall_ms`，共享载体的
  // 聚合读者认 `durationMs`；⛔ 不互相复制一份（同载体两个同义字段 = 漂移源）。
  const traceSuiteEvent = (step: string, extra: Record<string, unknown>): void => {
    const { wall_ms, ...rest } = extra as Record<string, unknown> & { wall_ms?: number };
    // 缺 wall_ms 的调用点是编码错误，不是「时长 0」——不过滤成 0，留 null 让读者看得出「没测」
    // （硬规则 6/3b：缺值 = 未查，⛔ 不与「合格」共用取值）。
    appendFanInStepTrace(root, task, runId, step, "end", {
      ...rest,
      durationMs: typeof wall_ms === "number" ? wall_ms : null,
    });
    trace({ step, ...extra });
  };
  // mechSh 步的包层：跑 + 计时 + 两路 trace——① appendFanInStepTrace begin/end（挂起 = begin 无 end，
  // 据 epoch 定位挂起步；gap-fan-in-subprocess-hang-timeout-recovery AC1）；② A1 一行过程日志。
  // `durMs` 算【一次】，共享载体的 `durationMs` 与 per-run 的 `wall_ms` 用同一个读数——⛔ 不各算一次
  // （两次 Date.now() 会给出两个不一致的「同一步时长」）。
  // `endExtra`（gap-scoped-gate-thin-selection-not-same-shape-as-green）：本节新增于「跑完才有读数」的
  // 步（scoped 门的三态取值）——它必须与 `ok`/`durationMs` 写在【同一条】end 记录里。⛔ 事后补写第二条
  // end 记录不是替代（同一 step 两条 end，在【不用配对读法】的读者看来是多跑了一次），故做成 step() 的
  // 入参而不是第二步。缺省不影响任何既有调用点（无 endExtra ⇒ 记录逐字同前）。
  const step = async (
    name: string,
    argv: string[],
    timeoutMs = 120_000,
    endExtra?: (r: MechShResult) => Record<string, unknown>,
  ): Promise<MechShResult> => {
    const t0 = Date.now();
    appendFanInStepTrace(root, task, runId, name, "begin");
    const r = await mechSh(argv, timeoutMs);
    const durMs = Date.now() - t0;
    const extra = endExtra?.(r) ?? {};
    appendFanInStepTrace(root, task, runId, name, "end", { ok: r.ok, durationMs: durMs, ...extra });
    trace({
      step: name, exit: r.status, wall_ms: durMs, ok: r.ok, ...extra,
      ...(r.ok || extra.reason !== undefined ? {} : { reason: extractFailureSummary(combinedOutput(r.stdout, r.stderr)) || `exit ${r.status}` }),
    });
    return r;
  };

  // 1. 落地锁【不在这里取】（gap-fanin-validated-candidate-outside-global-lock）。
  //    旧顺序 = 先持全局 `fan-in.lock` 再 merge + 跑完全部 pre-landing 检查与全量 suite ⇒ 一把正确性锁
  //    被 ~20min 的验证占满，别的任务落地全部排队。锁真正保护的对象只有一个：**merge target 的 ref 从
  //    baseSha 前进到已验证 candidateSha** 这一个毫秒级动作。
  //    新协议：验证在锁外、针对【精确 candidate】跑完（baseSha 在 merge 前显式记录、candidateSha 在全部
  //    检查+suite+flip 之后显式记录，写进 `.quay/fan-in-validated-candidates.jsonl`），**然后**才取锁 +
  //    CAS 快进（step 9 前的 acquireLandingLock + ff-merge 的 validatedCandidate）。
  //    goal 目标（`mergeTarget !== "develop"`）保持旧顺序【逐字不变】——本任务只改 develop 目标路径。
  //
  //    ADR-034 语义不变：driver 自身经非分离直接子进程持锁（driver 死 ⇒ 内核关 stdin ⇒ 释放）；
  //    unbounded（无超时，排队等待正是正确性锁存在的意义）；⛔ 无 hold-max/TTL/stale。
  const validatedCandidateMode = mergeTarget === "develop";
  let fanInLock: FanInLockHandle | null = null;
  /** 取落地锁（develop 目标在 landing 段取、goal 目标在段首取）。失败返回形态逐字沿用旧路径。 */
  const acquireLandingLock = async (): Promise<MechanicalFanInResult | null> => {
    const acquireT0 = Date.now();
    try {
      // SPEC-goal-branch §4.6（裁定⑥）：锁域随 mergeTarget 派生——goal 分支落地持自己的
      // `fan-in.goal-<GOAL>.lock`，develop 落地持 `fan-in.lock`（逐字不变），使一个方向的落地不阻塞别的。
      fanInLock = await acquireFanInLock({ root, task, runId, lockFile: fanInLockFileForMergeTarget(root, mergeTarget) });
      trace({ step: "acquire-fan-in-lock", exit: 0, wall_ms: Date.now() - acquireT0, ok: true });
      return null;
    } catch (e) {
      trace({ step: "acquire-fan-in-lock", exit: 1, wall_ms: Date.now() - acquireT0, ok: false, reason: (e as Error)?.message ?? "acquire failed" });
      // 结构性例外（锁本身没拿到，无 acquire 事件可读）：锁字段显式 null。⛔ 不走 verdictOf 的 pendingRed
      // 填充路径——那条只对【已获锁之后】的失败有意义（gap-mechanical-fan-in-red-lock-times-null）。
      const reason = (e as Error)?.message ?? "acquire failed";
      return {
        outcome: "red",
        verdict: { step: "acquire-fan-in-lock", verdict: "failed", exitCode: null, summary: reason, logFile: null },
        step: "acquire-fan-in-lock", reason,
        lockHoldSecs: null, lockAcquireEpoch: null, lockReleaseEpoch: null,
        suiteFinishedEpoch: null, suiteOutcome: null, suitePid: null, landedSha: null,
        suiteLog: null,
        fanInLog: path.basename(fanInLog),
        mergeTreeSha: null, developSha: null, failedTestFiles: null, rerun: null,
      };
    }
  };
  const releaseLock = async (): Promise<void> => {
    if (fanInLock !== null) await fanInLock.release();
  };
  if (!validatedCandidateMode) {
    const acquireFailure = await acquireLandingLock();
    if (acquireFailure !== null) return acquireFailure;
  }
  // ── 重跑两臂必须与全量 suite 观测同一个 provider home ────────────────────────────────────────────
  //
  // 缺陷（2026-12-13 实测）。全量 suite 由 `full-suite-runner.ts` 起，子进程拿到一棵**隔离 HOME**
  // （`provisionSuiteHome` + `suiteHomeEnv`）；而本轮重跑与基线重跑都是这里直接 `mechSh` 起的
  // `bash <worktree>/scripts/test.sh <files>`，**继承 driver 的 HOME**（实测 fan-in 进程 HOME=/home/yale）。
  // 于是一条读 `$HOME/.local/share/quay/quay.js` 的测试（agy-stage1-adapter D1）在任务侧隔离 HOME 下
  // 判 NOT-EVALUATED、在基线侧重跑的环境 HOME 下判 PASS ⇒ A/B 把它读成 `task-introduced-red`，10 个
  // 任务被同一条**从未被引入**的红挡住（硬规则 4b：两臂环境不同 ⇒ 这不是测量）。
  //
  // 修法：本次 fan-in 起**一棵**隔离 home，重跑与基线重跑共用它 —— 两臂从此按同一套 provisioning 规则
  // 观测（同一 seed 集合、同一隔离）。⛔ 不替换整个环境，只覆写 `suiteHomeEnv` 的几个键。
  // ⛔ 读不懂（provisioning 失败）⇒ 抛给调用方落 `rerun-not-evaluated`，不得静默回落到环境 HOME。
  //
  // gap-suite-home-policy-worktree-scope：HOME 模式由**同一个 resolver**决定（runner 与这里共享
  // `resolveSuiteHomePolicy`，⛔ 不各写一份）。`inherit` 只在显式声明了本 workspace 的规则时生效
  // （精确 worktree 规则，或该 linked worktree 的 source workspace 规则）——**两臂必须与全量 suite
  // 观测同一个 home**，否则「任务臂隔离、基线臂继承」的错配会原样回来。
  // ── 重跑**不**重跑完整静态检查（gap-develop-baseline-fix-20261224t1338z）────────────────────────
  //
  // 症状（2026-12-24T17:00:44.621Z 的真实载体）：`.quay/develop-red-set.json` 写成
  // `state:"not-evaluated"` / `reasonKind:"watchdog-killed"` /
  // `"baseline rerun aborted (spawn timeout after 300000ms (SIGKILL process group): bash)"`，
  // 同一轮 fan-in 的 `rerun` 步（任务臂）也是 `rerun-aborted`（`durationMs=300141`）—— **两臂都被
  // 300s 看门狗组 kill**，A/B 从未比较出结论 ⇒ develop 基线连续 2 次 non-clean ⇒ 优先修任务。
  //
  // 成因（2026-12-25 本机同一棵 develop 树、load≈28 的实测，非推断）：重跑命令 = `loop.rerun_command`
  // = `bash <worktree>/scripts/test.sh {files}`，而该入口在**显式文件形态**下先跑**完整**的
  // `run_static_checks()`，再 `exec node --test`：
  //   · 整条重跑命令 **WALL=78.90 s**（`ℹ tests 12 pass 12 fail 0`；被点名的两个文件本身只有
  //     8.4s + 0.4s，其余全是固定开销）；
  //   · 其中完整静态检查层单独跑 **63.89 s**（`bash scripts/test.sh --static-checks`，82 条 checker）——
  //     即 ~81% 的重跑墙钟，且是 82 个 spawn 的**负载放大面**；
  //   · 同一条命令加本开关 ⇒ **WALL=51.45 s**（同为 12/12 绿），实测 **−27.45 s / −35%**。
  // 记录那一轮的机器 load 在 30–61 区间（`.quay/checker-cost.jsonl` 同窗口 load median 27.2 /
  // max 61.5）⇒ load≈28 下已占看门狗 1/4、被负载放大数倍后两臂双双越线（任务臂 300141ms、
  // 基线臂同样 300s 被组 kill）。剩下的 51.45s 主要仍是 `.quay` 快照刷新（≈40s，12247 files）——
  // 那是快照策略侧的独立缺陷（字节膨胀来自 `.quay/reports` 3.5GB），本任务不改它。
  //
  // 为什么跳过它是**语义正确**而不是放松门：静态检查**不是按文件**的判据——本轮该跑的完整集合已由
  // **scoped 门 + 全量 suite**（同一轮的 fan-in 前序步骤）跑过；重跑的唯一目的是把 `{files}` 的失败
  // 签名在任务树与 develop 树上各取一次做 A/B（`compareFailureSignatures`）。它既不会因跳过而漏判
  // （gate 仍由 scoped-gate / suite 承担），也不改变 A/B 的比较对象（两臂都只看测试失败签名）。
  // `QUAY_TEST_SKIP_STATIC_CHECKS=1` 是 `runner-static-gate.ts:188` 与 `scripts/test.sh` 早已尊重的
  // 既有取值（nested 0-match/smoke 调用与 `ruling-required-wiring.test.mjs` 的单文件跑法都用它），
  // ⛔ 此处不新造机制、⛔ 不改 `scripts/test.sh` 的默认行为（交互式 `test.sh <file>` 照旧跑闸）。
  //
  // ⛔ 两臂**同开**：`rerunEnv()` 就是两臂共用的那一份 env（下面两处 `mechSh` 都用它）——只给一侧加
  // 就等于「两臂环境不同 ⇒ 这不是测量」（硬规则 4b；同型教训见本函数上方 HOME 那段注释）。
  // ⛔ 不是把看门狗调大：被中止的重跑必须仍如实落 `not-evaluated`（硬规则 3b）——修的是被重跑的
  // **载荷**，不是判据的阈值（硬规则 4 推论二：不测成本就动字面量）。
  const RERUN_STATIC_CHECKS_SKIP: Readonly<Record<string, string>> = { QUAY_TEST_SKIP_STATIC_CHECKS: "1" };
  let rerunHome: { home: string | null; env: Record<string, string> } | null = null;
  const rerunEnv = (): Record<string, string> => {
    if (rerunHome !== null) return rerunHome.env;
    // full-suite-runner 以 `--root <worktree>` 起 suite ⇒ 这里是**同一个** root。
    const policy = resolveSuiteHomePolicy({ root: worktree });
    process.stderr.write(`fan-in: ${formatSuiteHomePolicyLine(policy)}\n`);
    if (policy.mode === "inherit") {
      // 显式 workspace 作用域 ⇒ 两臂都继承 operator HOME（与全量 suite 同形），⛔ 不建隔离 home。
      // 静态检查开关与 home 模式**正交**：两条分支都必须带上（见本节顶部）。
      rerunHome = { home: null, env: { ...RERUN_STATIC_CHECKS_SKIP } };
      return rerunHome.env;
    }
    const home = fs.mkdtempSync(path.join(os.tmpdir(), `quay-fanin-rerun-home-${runIdSafe}-`));
    provisionSuiteHome(home, process.env.HOME ?? null);
    rerunHome = { home, env: { ...suiteHomeEnv(home), ...RERUN_STATIC_CHECKS_SKIP } };
    return rerunHome.env;
  };
  const releaseRerunHome = (): void => {
    if (rerunHome === null || rerunHome.home === null) { rerunHome = null; return; }
    try { fs.rmSync(rerunHome.home, { recursive: true, force: true }); } catch { /* best-effort */ }
    rerunHome = null;
  };
  let a: MechShResult;

  let suiteOutcome: SuiteOutcome | null = null;
  let suiteFinishedEpoch: number | null = null;
  let suitePid: number | null = null;
  // gap-suite-refusal-counts-as-retryable-red — 拒绝轮的结构化读数（与 suiteOutcome 并列落进
  // mechanical_fan_in.refused）。`null` = 本轮不是拒绝轮（suite 真跑过 / 还没跑到 suite），⛔ 不从
  // reason 文本里二次解析：分支名只由 extractSuiteNotRunMarker 给出（单一解析器，硬规则 5b）。
  let refusedReading: { branch: string | null; line: string } | null = null;
  // 仪器可用性读数（gap-fan-in-instrument-availability-self-check），探针在 step 6.9 填。null = 本次 fan-in
  // 在探针之前就返回了（未评估；⛔ 与「探过且判不出」不同形）。
  let instruments: InstrumentProbe | null = null;

  // A（gap-worker-execution-history-index-not-reachable-from-task）：suite 红时 verdict.logFile 指向
  // .quay/fan-in-suite-*.log（真因文件，⛔ 不再 null——旧一路 logFile:null 让 183KB 真因只能靠命名约定
  // 猜）+ suiteLog 落 mechanical_fan_in（与 fanInLog 同形的 basename，web/续做/needs-human 据此构造绝对路径）。
  // 受测合并树 / develop 基线 SHA + suite 红的取证读数（gap-fan-in-suite-red-no-in-round-rerun-of-red-files）。
  // suite 还没跑 ⇒ null；suite 红 ⇒ 下面逐条填（⛔ 三态：`null` = 不适用，`evaluated:false` = 未评估）。
  let mergeTreeSha: string | null = null;
  let developSha: string | null = null;
  let failedTestFiles: FailedTestFilesReading | null = null;
  let rerun: RerunReading | null = null;
  // 静态门 fail-closed 的具名读数（gap-fan-in-static-check-failure-names-not-propagated）。`null` =
  // 本轮的 suite 红**不是**静态门红（不适用；⛔ 与「红了但读不出名字」不同形——那在
  // `failedCheckers: []` 上）。durable 载体是 `mechanical_fan_in.failedCheckers`，与 `failedTestFiles`
  // 同一层（`## Blocker` 与续做 prompt 的读者据此不必解析人读措辞）。
  let staticGateFailure: StaticGateFailureReading | null = null;
  // 既存红等价 A/B 读数（null = 本轮没进 A/B；见 BaselineEquivalenceReading 的注释——那是**不适用**）。
  let baselineEquivalence: BaselineEquivalenceReading | null = null;

  const failSuite = (summary: string, exitCode: number | null): MechanicalFanInResult => {
    const r = {
      outcome: "red",
      verdict: { step: "suite", verdict: "failed", exitCode, summary, logFile: suiteLogFile },
      step: "suite", reason: summary,
      suiteFinishedEpoch: null, suiteOutcome: null, suitePid: null, landedSha: null,
      // gap-suite-refusal-counts-as-retryable-red — 拒绝轮的结构化字段（null = suite 真跑过）。
      // ⛔ 与 outcome:"red" 并存不改进程/退出码语义：拒绝仍返回 red（调用方照旧不落地），
      // 只是把这个「没跑」的事实变成可机读的字段，供重试记账区分基建事件与任务缺陷。
      refused: refusedReading,
      suiteLog: path.basename(suiteLogFile),
      fanInLog: path.basename(fanInLog),
      mergeTreeSha, developSha, failedTestFiles, rerun,
      baselineEquivalence,
      // gap-fan-in-static-check-failure-names-not-propagated AC1 — 静态门红的具名读数进 durable 载体
      // （`mechanical_fan_in.failedCheckers`，与 `failedTestFiles` 同层）。缺键/ null = 不是静态门红
      // （不适用），⛔ 不用空数组冒充「查过、没有」。
      ...(staticGateFailure !== null ? { failedCheckers: staticGateFailure.failedCheckers } : {}),
    } as unknown as MechanicalFanInResult; // 锁字段在 finally release 后填（见 pendingRed）
    pendingRed = r;
    return r;
  };

  // ── 本轮内重跑（gap-fan-in-suite-red-no-in-round-rerun-of-red-files）──────────────────────────────
  // 病根：suite 步一旦红就直接 outcome:"red" 返回，本轮内没有任何重跑——任何再尝试都是一次【新的 worker
  // 派发】（续做 prompt + 重新 fan-in），而生产上的 suite 红多数不是该任务引入的。
  // 修法：suite 红且【日志点名了 ≥1 个失败测试文件】时，在【同一轮、同一把 fan-in 锁内、同一棵合并树上】
  // 只重跑这些文件；全绿 ⇒ 按绿继续落地（并记 rerun-green），仍有红 ⇒ 维持 red。
  // ⛔ 零项目知识：重跑对象只取自 suite 日志本身点名的文件；重跑命令由项目在 .quay/config.yml 的
  // `loop.rerun_command` 里【自己声明】——⛔ 产品代码不含任何「按已知脆弱族分名单」的概念（那条路
  // 2026-09-03 已被人裁定取消；被取消任务的 id 见本任务 ## Proposal 的 dedup-ref 段，⛔ 不在代码里
  // 复述那个 id：它的名字本身就带着该概念的英文 token，复述会让「产品代码零项目知识」这条判据
  // 变成一条按关键词 grep 就会被命中的假阳性）。
  // ⛔ 三态不得压平（硬规则 3b）：没有可用的重跑命令 / 解析不出文件 / 重跑自身被 watchdog 中止 ⇒
  // `rerun-not-evaluated`，行为与修改前逐字一致（仍 return failSuite，⛔ 不放行）。
  const runInRoundRerun = async (failed: FailedTestFilesReading): Promise<RerunReading> => {
    const t0 = Date.now();
    const notEvaluated = (reason: string): RerunReading => {
      traceSuiteEvent("rerun", { exit: 0, wall_ms: 0, ok: false, reason: `rerun-not-evaluated: ${reason}` });
      return { state: "rerun-not-evaluated", reason, files: [], exitCode: null, finishedEpoch: null, log: null };
    };
    if (!failed.evaluated) return notEvaluated(failed.reason);
    const resolved = opts.rerunCommand !== undefined
      ? { kind: "run" as const, argv: opts.rerunCommand }
      : resolveRerunCommand(worktree, worktree, failed.files);
    if (resolved.kind !== "run") return notEvaluated(resolved.reason);
    // 重跑日志与 suite attempt 日志同族（同前缀 `fan-in-suite-<task>~` ⇒ 落地时被 pruneTaskSuiteLogs
    // 一并轮转，⛔ 不新增一族无人清理的孤儿日志）。
    const logFile = path.join(root, ".quay", suiteLogFileName(task, runId, `rerun-${newSuiteLogAttemptSuffix()}`));
    // 与全量 suite 同一棵隔离 HOME（见 rerunEnv 的注释）。provisioning 失败 ⇒ 未评估，⛔ 不回落环境 HOME。
    let rerunChildEnv: Record<string, string>;
    try { rerunChildEnv = rerunEnv(); } catch (e) { return notEvaluated(`rerun-home-provisioning-failed: ${(e as Error)?.message ?? String(e)}`); }
    const r = await mechSh(resolved.argv, opts.rerunTimeoutMs ?? RERUN_TIMEOUT_MS, rerunChildEnv);
    const finishedEpoch = Math.floor(Date.now() / 1000);
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile, combinedOutput(r.stdout, r.stderr), "utf8");
    } catch { /* 日志 best-effort：写失败不改变三态判定（判定只看退出码） */ }
    // 三态判定：0 ⇒ 绿；非 0 ⇒ 红；status===null（mechSh 墙钟到点组 kill）⇒ **未评估**（⛔ 被中止的重跑
    // 不得当成「仍然红」也不得当成「转绿」——两者都是伪造结论）。
    const state: RerunState = r.status === 0 ? "rerun-green" : r.status === null ? "rerun-not-evaluated" : "rerun-red";
    const reason = state === "rerun-not-evaluated" ? "rerun-aborted" : null;
    traceSuiteEvent("rerun", {
      exit: r.status, wall_ms: Date.now() - t0, ok: state === "rerun-green",
      state, namedFiles: failed.files.length,
      // AC6 — 点名的文件本身也留痕（不只是计数）：attempt 日志会被落地清理轮转掉，共享 step trace
      // （`.quay/fan-in-step-trace.jsonl`）不会 ⇒ 「本轮重跑了哪些文件」必须落在后者上。
      files: failed.files.slice(0, 200),
      ...(reason === null ? {} : { reason }),
    });
    return { state, reason, files: failed.files, exitCode: r.status, finishedEpoch, log: path.basename(logFile) };
  };

  // ── 既存红等价 A/B（gap-fanin-suite-gate-no-baseline-equivalent-exception）─────────────────────────
  // 见文件顶部本节的长注释。**机器执行的 A/B，不是 prose 声明**：起一棵 detached worktree @ mergeTarget,
  // 对它重跑同一批失败文件，逐字比对失败签名集合。⛔ 任何一步读不懂 ⇒ not-evaluated（调用方维持硬红）。
  const runBaselineEquivalence = async (
    taskLogText: string,
    failed: FailedTestFilesReading,
    /** gap-ac8-production-surface-billed-per-task — 本任务的实际 delta（`git diff --name-only <merge-base> HEAD`）。
     *  `null` = 读不出 ⇒ ⛔ 不做任何 global 归类（全部仍按任务可归因，fail-closed）。 */
    taskDeltaPaths: readonly string[] | null,
  ): Promise<BaselineEquivalenceReading> => {
    const t0 = Date.now();
    // `scripts/test.sh` 的 preflight 把 `QUAY_PREBUILT_DIST_SOURCE` 原样打印成 provenance（唯一消费者是
    // `prebuilt-dist-preflight.sh:120` 的那行 echo）。step 5.7 曾为**任务树**设过它；基线树是另一棵树，
    // 沿用会让基线日志写出一条指向任务树的出处（归因错位）。⇒ 基线重跑期间临时改成基线自己的 source，
    // `finally` 里还原（⛔ 不留给 fan-in 后续步骤一个别棵树的出处）。
    const prevPrebuiltSourceEnv = process.env.QUAY_PREBUILT_DIST_SOURCE;
    // 基线树的预构建读数（AC3）。`null` = 还没走到那一步 / 这一轮没起基线树——⛔ 与「构建过」不同形。
    // WHY 它必须在 `traceVerdict` 之外先声明：三条 verdict 路径（exempt / hard-red / not-evaluated）
    // **每一条**都要带上这两读数，否则「构建代价可见」只在成功臂成立，而失败臂恰好是最需要读代价的那条。
    let prebuildReading: BaselinePrebuildReading | null = null;
    /** `baseline-red` trace 上恒带的三读数：`build_dist_ms` / `prebuiltSource`（AC3）+ 布尔投影
     *  `treeKeyedReuse`（「同一 tree 不重复构建」的可 grep 读法）。没走到预构建 ⇒ 三个都是 `null`
     *  （⛔ 不是 0 / false——缺值 = 未查，硬规则 6）。 */
    const prebuildTrace = (): Record<string, unknown> => ({
      build_dist_ms: prebuildReading === null ? null : prebuildReading.buildDistMs,
      prebuiltSource: prebuildReading === null ? null : prebuildReading.prebuiltSource,
      treeKeyedReuse: prebuildReading === null ? null : prebuildReading.treeKeyedReuse,
    });
    const traceVerdict = (verdict: BaselineEquivalenceVerdict, extra: Record<string, unknown> = {}): void => {
      traceSuiteEvent("baseline-red", {
        exit: 0, wall_ms: Date.now() - t0, ok: verdict.kind === "exempt",
        verdict: verdict.kind,
        ...prebuildTrace(),
        ...(verdict.kind === "hard-red" ? { hardReason: verdict.reason, added: verdict.added.length, changed: verdict.changed.length, uncomparedText: verdict.uncompared.length } : {}),
        // `exempt` 也要带这条读数：粒度差吸收掉的红点「文本没比」——⛔ 不让它与「逐字比过并相等」
        // 在 trace 上同形（硬规则 3b）。0 是**评估过**的零（基线侧带了文件级签名 ⇒ 全部比过文本）。
        ...(verdict.kind === "exempt" ? { uncomparedText: verdict.uncompared.length } : {}),
        ...(verdict.kind === "not-evaluated" ? { reason: verdict.reason } : {}),
        ...extra,
      });
    };
    // ⛔ **未评估 ⇒ 观测不是 null**（本任务的核心修正）：null 已被「这一轮根本没进 A/B（不适用）」
    // 占用，把「进了但没读成」也压成 null ⇒ 载体这一轮**不动**、旧的 `reds: []` 继续说「develop 干净」
    // —— 正是硬规则 3b 的那个折叠。现在每一次「没评估成」都带着成因 token 回传，由 driver 侧落盘。
    const notEvaluated = (
      reasonKind: DevelopRedReasonKind,
      reason: string,
      /** gap-baseline-red-unevaluable-reason-carries-rerun-status —— 「没评估成」时仍然**已知**的定位面：
       *  基线重跑日志 basename 与基线树路径。⛔ 缺省（其余 6 个调用点）⇒ `null`，与改动前逐字一致；
       *  给了就把它们带进读数，让「基线重跑为什么非零退出」在三处人读面上都点得到落点。 */
      obs?: { log?: string | null; worktree?: string | null },
    ): BaselineEquivalenceReading => {
      const v: BaselineEquivalenceVerdict = { kind: "not-evaluated", reason };
      traceVerdict(v, { reasonKind });
      return {
        verdict: v, baselineWorktree: obs?.worktree ?? null, log: obs?.log ?? null,
        developRedObservation: {
          state: "not-evaluated", task, evaluatedAt: new Date().toISOString(), reasonKind, reason,
        },
        prebuild: prebuildReading,
        // `null` = 没评估成 ⇒ 没做归类（⛔ 不与「评估过、零全局红 = []」同形，硬规则 3b）。
        globalSurface: null, globalSurfaceDeclarations: null,
      };
    };
    if (!failed.evaluated) {
      // ⛔ 两种**不同的世界**不得共用一个成因 token（硬规则 3b/5b）：
      //   ① `no-failing-lines-in-suite-log` —— 日志**读得懂**，里面一条失败测试行都没有（这一轮的 suite
      //      红不是测试级失败：静态相位红 / 被判 void 的轮次 / 退出码红）⇒ 基线树上**没有可重跑的对象**
      //      ⇒ develop 这一轮**没有被观测**。独立 token：载体按「本轮没观测 develop」落盘（见
      //      `markDevelopRedNotEvaluated` 的这一支：连续非 clean 计数**原样沿用**，⛔ 不递增）。
      //      生产读数：2026-12-14T18:39Z / 19:40Z 两轮这样被判 `failing-lines-unattributable-to-files`
      //      （false positive：`✔` 通过的测试显示名里带 `passed=false`）⇒ 连续段 2、年龄 61min ⇒ 立了一条
      //      假的基线修复任务；而 18:13Z 的**真实**求值 develop 是 `reds: 0`（clean）。
      //   ② 有失败行却归因不出 / 日志读不出 ⇒ **输入读不懂** ⇒ 仍是 `task-side-signatures-unevaluable`
      //      （fail-closed：这是「解析器/日志该修」的信号，⛔ 不折成「没观测」而静默消失）。
      if (failed.reason === "no-failing-lines-in-suite-log") {
        return notEvaluated("no-task-side-failures",
          "suite log names no failing test line — nothing to re-run on the baseline (this round's red is not a test-level failure)");
      }
      return notEvaluated("task-side-signatures-unevaluable", `no runnable failing-file set: ${failed.reason}`);
    }
    const taskParse = parseFailureSignatures(taskLogText, worktree);
    if (!taskParse.evaluated) {
      return notEvaluated("task-side-signatures-unevaluable", `task-side signatures unevaluable: ${taskParse.reason}`);
    }
    // gap-ac8-production-surface-billed-per-task — 全局生产面读数（注册表在 runner-red-parse.ts，
    // 唯一正本）在这里**先**从任务可归因红集里分离出去：本任务 delta 不触碰该读数的输入面（如 `goals/`）
    // ⇒ 它是基线性质，不是本任务引入的。⛔ verdict 只由 attributable 集合产生 ⇒ `signature`（写进
    // `.quay/baseline-red-rounds.jsonl` 的那份红集规范串）不再把该读数写成任务签名；`hard-red` 的
    // `added`/`changed` 也不会点名它。AC2 的反面：delta 一旦触碰输入面（如新增一条会误拒的 goal
    // criterion / 改判据实现），它仍留在 attributable 里 ⇒ 照常硬红。
    const split = splitAttributableFailures(taskParse.signatures, taskDeltaPaths);
    const baseDir = opts.baselineWorktree
      ?? path.join(path.dirname(worktree), `.baseline-red-${task}-${runIdSafe}`);
    let baselineLog: string | null = null;
    try {
      // 陈旧残留（上一轮被中断）⇒ 先清；git worktree add 对已存在路径报错。
      try { fs.rmSync(baseDir, { recursive: true, force: true }); } catch { /* best-effort */ }
      const add = await mechSh(["git", "-C", worktree, "worktree", "add", "--detach", baseDir, mergeTarget], 120_000);
      if (!add.ok) {
        return notEvaluated("baseline-worktree-add-failed",
          `baseline worktree add failed: ${(add.stderr || add.stdout || "").trim() || `exit ${add.status}`}`);
      }
      // 基线树要能跑 [rerun_command]（本仓库是 `bash {worktree}/scripts/test.sh`）⇒ node_modules + config.yml。
      // best-effort：失败只记 trace，随后重跑若跑不起来会落 not-evaluated（⛔ 不把 provisioning 失败当成
      // 「等价」）。`null` = 夹具明确声明不需要 provisioning。
      if (opts.baselineProvisionCommand !== null) {
        const provision = opts.baselineProvisionCommand
          ?? (() => {
            const sib = resolveKernelShellSibling("dispatch-worktree-setup.sh");
            return sib ? ["bash", sib, baseDir, "--root", root] : null;
          })();
        if (provision !== null) {
          const pv = await mechSh(provision, 300_000);
          if (!pv.ok) {
            trace({ step: "baseline-provision", exit: pv.status, wall_ms: 0, ok: false, reason: "best-effort (non-fatal)" });
          }
        }
      }
      // ── 基线树的预构建 dist（gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist）─────────────────
      // 病：`dispatch-worktree-setup.sh` 头注释明写 **"No dist build"**（它只复制 `.quay/config.yml` 与
      // 已存在的 `plugin/vendor/*/dist`），而任务侧在 step 5.7 有 `ensurePrebuiltDist` —— **基线侧没有
      // 对应调用**。于是基线 `scripts/test.sh` 以 `PREBUILT_DIST_MISSING` + `# tests 0` + exit 3 结束：
      // 一条失败签名行都没有，且 exit≠0 ⇒ 下面那条「exit 0 且无失败行 = 干净」不成立 ⇒
      // `notEvaluated("baseline-side-signatures-unevaluable")`。**既存红因此永远无法被豁免**：
      // 2026-12-10 12:27–14:18 的每一份 `fan-in-suite-*~baseline-*.log` 都这样结束（四个无关任务各被
      // 挡一轮），`.quay/develop-red-set.json` 停在 `state:"not-evaluated"`。
      // 修法：与任务侧**同一入口** `ensurePrebuiltDist`（同一套 build 命令 + 按 `HEAD^{tree}` 键控的
      // 预构建复用）⇒ 基线树也有一份真 dist，且同一 tree 不重复构建。
      // ⛔ 构建失败 = **fail-closed**：基线读不出来 ⇒ `not-evaluated` 且 reason 点名构建失败，
      //    ⛔ 绝不退化成 `exempt` / 「基线干净」（硬规则 3b：读不懂的输入不得返回与「合格」同形的值）。
      // ⛔ 放在重跑之前、provisioning 之后：build 需要 provisioning 建的 `node_modules`。
      const prebuiltT0 = Date.now();
      const prebuilt = await ensurePrebuiltDist({ worktree: baseDir, root });
      const prebuiltWallMs = Date.now() - prebuiltT0;
      prebuildReading = {
        buildDistMs: prebuilt.buildDistMs,
        prebuiltSource: prebuilt.source,
        treeKeyedReuse: prebuilt.source === "tree-cache",
      };
      trace({
        step: "baseline-prebuild", exit: prebuilt.ok ? 0 : 1, wall_ms: prebuiltWallMs, ok: prebuilt.ok,
        ...prebuildTrace(),
        ...(prebuilt.reason === null ? {} : { reason: prebuilt.reason }),
      });
      if (!prebuilt.ok) {
        return notEvaluated(
          "baseline-prebuild-failed",
          `baseline prebuild failed: ${prebuilt.reason ?? `build exit ${prebuilt.last?.status ?? "unknown"}`}`,
        );
      }
      // 基线重跑期间的出处 = 基线树自己的（见本节顶部 prevPrebuiltSourceEnv 的注释）。
      if (prebuilt.source !== "not-applicable") process.env.QUAY_PREBUILT_DIST_SOURCE = prebuilt.source;
      // 基线重跑的目标文件 = 本轮 task 侧失败文件 ∪ 载体里**已记录的 develop 红文件**。
      // WHY 并上后者（`gap-develop-red-set-writer` AC3 的**可达性**）：A/B 原本只重跑「task 树失败的
      // 文件」⇒「某个 develop 红被修好了」永远不在重跑清单里 ⇒ 载体只能增不能减，「红消失」这条机械
      // 信号只在夹具里可达（硬规则 4 推论三的反面）。并上载体自己点名的文件后，每一轮红 fan-in 都会
      // 重新问一遍「这些红还在不在」——代价被已记录红集的大小界定，且这些文件本来就在红着。
      // ⛔ 只在**红轮**可达：全绿轮根本进不到 A/B（那时没有 develop 侧读数，载体不动，见
      // `BaselineEquivalenceReading.developRedObservation` 的三态说明）。
      //
      // 消费侧（AC2）——载体态经 `developRedSetView` 分叉，⛔ 三个方向都不许塌成两个：
      //   · `clean`      ⇒ 没有已记录的红文件可并；
      //   · `reds`       ⇒ 并上它点名的文件（「红消失」信号的可达性）；
      //   · `not-evaluated` ⇒ **仍并上上一份已知红集**（它们可能还在红，⛔ 不能因为「这一轮没读成」
      //                     就把它们从重跑清单里删掉），但⛔ **不据此得出任何 verdict**——本轮的判定
      //                      只来自下面在 develop 树上**新跑**出来的签名（方向 ①② 都不给载体投票权）。
      //   · `unreadable` ⇒ 同上：没有读数 ≠ 干净的基线，也 ≠ 有红。
      const carrierView = developRedSetView(readDevelopRedSet(root));
      const recordedRedFiles = ((): string[] => {
        if (carrierView.set === null) return [];
        const files = [...new Set(carrierView.set.reds.flatMap((e) => e.files))];
        // ⛔ 只并上**基线树上仍然存在**的文件：已删除的文件会让重跑命令本身报错 ⇒ 一份说不出所以然的
        // 非零日志 ⇒ A/B 变 not-evaluated ⇒ 一条陈旧记录把本来可豁免的任务变成硬红（假阻塞）。文件没了
        // 就不是「还在红」，本轮的移除判据也认它（`evaluatedFiles` 里没有它 ⇒ 保留，等下一轮）。
        return files.filter((f) => {
          try { return fs.existsSync(path.join(baseDir, f)); } catch { return false; }
        });
      })();
      const rerunFiles = [...new Set([...failed.files, ...recordedRedFiles])].sort();
      const resolved = opts.baselineRerunCommand !== undefined
        ? { kind: "run" as const, argv: opts.baselineRerunCommand }
        : opts.rerunCommand !== undefined
          ? { kind: "run" as const, argv: opts.rerunCommand }
          : resolveRerunCommand(worktree, baseDir, rerunFiles);
      if (resolved.kind !== "run") {
        return notEvaluated("no-baseline-rerun-command", `no baseline rerun command: ${resolved.reason}`);
      }
      const logFile = path.join(root, ".quay", suiteLogFileName(task, runId, `baseline-${newSuiteLogAttemptSuffix()}`));
      // 基线臂与任务臂用同一棵隔离 HOME（见 rerunEnv）；provisioning 失败 ⇒ 抛给外层 ⇒ not-evaluated。
      const rr = await mechSh(resolved.argv, opts.rerunTimeoutMs ?? RERUN_TIMEOUT_MS, rerunEnv());
      // 与 runInRoundRerun 同族命名（落地时被 pruneTaskSuiteLogs 一并轮转，⛔ 不新增孤儿日志族）。
      try {
        fs.mkdirSync(path.dirname(logFile), { recursive: true });
        fs.writeFileSync(logFile, combinedOutput(rr.stdout, rr.stderr), "utf8");
        baselineLog = path.basename(logFile);
      } catch { /* 日志 best-effort */ }
      // status===null ⇒ mechSh 墙钟到点**组 kill**（或 spawn 失败）⇒ **未评估**（⛔ 被中止的基线重跑
      // 不得当成「基线无该红」）。两类成因分开记：看门狗中止 ≠ 进程起不来（AC3 的第三类）。
      if (rr.status === null) {
        const watchdog = /spawn timeout/i.test(String(rr.error?.message ?? ""));
        return notEvaluated(
          watchdog ? "watchdog-killed" : "spawn-failed",
          `${watchdog ? "watchdog-killed" : "spawn-failed"}: baseline rerun aborted (${rr.error?.message ?? "no exit status"})`,
        );
      }
      const baseCombined = combinedOutput(rr.stdout, rr.stderr);
      // ── 完整性 / OOM 标记（AC1 的 ①②，`gap-develop-red-set-empty-conflates-clean-with-not-evaluated`）──
      // 病：基线重跑被 OOM 杀 / 只跑了一部分时，runner 仍可能 exit 0 且**没有任何失败签名行** ⇒ 下面那条
      // 「exit 0 + 无失败行 = 评估过、零红」会把「没评估成」写成 `clean`。标记行是 runner 与 fan-in
      // **同源**（`SUITE_LOG_INCOMPLETE_PREFIX`）的结构化事实，⛔ 不是从措辞里猜。
      // 前缀与 full-suite-runner.ts 同源 ⇒ 第三方 `rerun_command` 走同一 runner 时同样生效。
      const baseIncomplete = extractSuiteIncompleteMarker(baseCombined);
      if (baseIncomplete !== null) {
        return notEvaluated(
          baseIncomplete.reason === "oom-killed" ? "oom-killed" : "incomplete",
          baseIncomplete.reason === "oom-killed"
            ? `oom-killed: baseline rerun lost ${baseIncomplete.missing} of ${baseIncomplete.planned ?? "unknown"} planned files (oomKill=${baseIncomplete.oomKill}, terminal=${baseIncomplete.terminal})`
            : `incomplete: baseline rerun is missing ${baseIncomplete.missing} of ${baseIncomplete.planned ?? "unknown"} planned files (terminal=${baseIncomplete.terminal}, oomKill=${baseIncomplete.oomKill})`,
        );
      }
      // 三态基线读数：**exit 0 + 一条失败行都没有**是一份独立的绿读数。`parseFailureSignatures` 对
      // 这种日志返回 evaluated:false（`no-failure-signature-lines`）——那是为【红】suite 语境写的：
      // 红 suite 解析不出签名就是读不懂。基线重跑不是红 suite，exit 0 说明这批文件在 develop 上全绿
      // ⇒ 评估过、零红（`gap-develop-red-set-writer` 的移除信号在「全都修好了」那一轮全靠这条）。
      // ⛔ 判据只看「**没有**失败行」：解析出签名 ⇒ 一律按签名走（⛔ 不让 exit code 推翻签名——
      // 第三方 `rerun_command` 完全可能是 `cat <log>` 这种退出码恒 0 的形态，那不代表 develop 绿）。
      // exit≠0 且没有任何可解析签名 ⇒ 照旧 not-evaluated（fail-closed，与改动前逐字一致）。
      const rawBaseParse = parseFailureSignatures(baseCombined, baseDir);
      const baseParse: FailureSignatureParse = rawBaseParse.evaluated
        ? rawBaseParse
        : (rr.status === 0 && rawBaseParse.reason === "no-failure-signature-lines"
            ? { evaluated: true, signatures: [] }
            : rawBaseParse);
      if (!baseParse.evaluated) {
        // gap-baseline-red-unevaluable-reason-carries-rerun-status —— 「基线重跑非零退出且无可解析失败行」
        // 的成因必须在 reason 里可读：退出码 / 日志落点 / 有界尾部。⛔ 只丰富同一 `reasonKind` 的可读面，
        // 词表不新增取值（三态不塌，verdict.kind 仍是 not-evaluated）。
        return notEvaluated(
          "baseline-side-signatures-unevaluable",
          `baseline-side signatures unevaluable: ${baseParse.reason} ` +
            `(rerun exit=${rr.status ?? "null"}; log=${baselineLog ?? "unwritten"}; tail: ${baselineLogTail(baseCombined)})`,
          { log: baselineLog, worktree: baseDir },
        );
      }
      const verdict = compareFailureSignatures(split.attributable, baseParse.signatures);
      traceVerdict(verdict, {
        baselineFiles: baseParse.signatures.length,
        taskFiles: split.attributable.length,
        // gap-ac8-production-surface-billed-per-task — 归类的可核对读数（不是 prose）：多少条红点被
        // 判为全局生产面、分别是哪条注册声明。`[]` = 评估过且零全局 ⇒ 与「delta 读不出 ⇒ 不归类」
        // （`globalSurface: null`）不同形。
        globalSurfaceRed: split.global.length,
        globalSurfaceTests: split.globalDeclarations.map((d) => d.id),
      });
      // develop 红签名集的**观测**（`gap-develop-red-set-writer`）：基线树此刻就检在 mergeTarget 上，
      // 所以它的 HEAD 就是「这次重跑实际跑的那个 develop」——⛔ 不拿 merge 之前的 developSha 近似
      // （develop 可能在本轮中途前进）。取不到 SHA ⇒ 观测是**未评估**（⛔ 不伪造一个 develop 值，
      // ⛔ 也不能压成 null——那会让载体保持旧的 `clean`）。
      const baseHead = await mechSh(["git", "-C", baseDir, "rev-parse", "HEAD"], 30_000);
      const baseHeadSha = baseHead.status === 0 ? baseHead.stdout.trim() : "";
      if (baseHeadSha === "") {
        return notEvaluated("missing-develop-sha", `baseline worktree HEAD unreadable: ${(baseHead.stderr || "").trim() || `exit ${baseHead.status}`}`);
      }
      const developRedObservation: DevelopRedObservation = {
        state: "evaluated",
        develop: baseHeadSha,
        // 出处 = 基线树**实际起自的那个 ref**（`git worktree add --detach <dir> mergeTarget`）。
        // ⛔ 不写成字面 "develop"：goal 任务的 mergeTarget 是 `goal/<id>`，那次观测与 develop 无关，
        // 把它的 SHA 当 develop 记下来会让这条红**不可移除**（见 `DevelopRedSet.baseRef`）。
        baseRef: mergeTarget,
        evaluatedAt: new Date().toISOString(),
        task,
        points: developRedPoints(baseParse.signatures),
        // 本轮在基线树上真的跑过的文件 = 上面 `resolved.argv` 实际拿到的重跑目标清单
        // （task 失败文件 ∪ 已记录 develop 红文件）——⛔ 不是整棵 develop 的套件（那是另一个量，
        // 本机制没有它的读数），也⛔ 不是只用 failed.files（那会让载体里自己点名的文件永远不被
        // 重新评估 ⇒ 只增不减）。
        evaluatedFiles: rerunFiles,
      };
      traceSuiteEvent("develop-red-set", {
        exit: 0, wall_ms: 0, ok: true,
        develop: developRedObservation.develop.slice(0, 12),
        baseRef: mergeTarget,
        reds: developRedObservation.points.length,
        evaluatedFiles: developRedObservation.evaluatedFiles.length,
      });
      return {
        verdict, baselineWorktree: baseDir, log: baselineLog, developRedObservation, prebuild: prebuildReading,
        globalSurface: split.global, globalSurfaceDeclarations: split.globalDeclarations,
      };
    } catch (e) {
      return notEvaluated("baseline-ab-error", `baseline A/B error: ${(e as Error)?.message ?? String(e)}`);
    } finally {
      // 基线树是临时的：无论成败都清掉（best-effort）。
      try { fs.rmSync(baseDir, { recursive: true, force: true }); } catch { /* best-effort */ }
      await mechSh(["git", "-C", worktree, "worktree", "prune"], 60_000).catch(() => undefined);
      // 还原 fan-in 层面的出处（step 5.7 为任务树设的那一个）——基线树已经清掉了，它的 source 不能留在
      // 进程环境里给后续步骤冒名。
      if (prevPrebuiltSourceEnv === undefined) delete process.env.QUAY_PREBUILT_DIST_SOURCE;
      else process.env.QUAY_PREBUILT_DIST_SOURCE = prevPrebuiltSourceEnv;
    }
  };

  try {
    // ── 2. 准入许可（gap-fan-in-admission-bounded-by-suite-slots）────────────────────────────────
    // 顺序是**本任务的要害**：许可必须在 candidate-base 与 merge-develop **之前**取得。旧顺序里这两步
    // 在排队【之前】跑，于是一个等了两轮 suite 的 fan-in（实测 10–25 分钟）落地时读到的 baseSha 已经旧了
    // 约 30 分钟 ⇒ `.quay/fan-in-validated-candidates.jsonl` 的 `base-advanced` 显著升高。
    //
    // 许可数 = suite 槽数 S，从同一 SSOT（suite-lock-slots.ts 的 suiteLockSlotCount）解析，⛔ 不新写
    // 并发常量（硬规则 4 推论二）。等待无界、复用 P0-1 的 `__SUITE_SLOT_WAIT__` 心跳（⛔ 不新增第二套
    // 超时）；slot-holder 的释放靠「holder 退出 ⇒ 内核关 fd」，与 ADR-034 的 fan-in 锁同契约。
    //
    // ⛔ 放在 2a 复核【之前】：复核的意义正是「排队期间 worktree 可能已被上一次 fan-in 清掉」——把复核
    // 排在许可之前会让它重新变成排队前的旧读数（本任务不制造同一个盲区）。许可只是毫秒级的本地读，
    // 复核仍紧跟其后。
    //
    // 先取许可再复核 ⇒ goal 目标（段首已持 fan-in 全局锁）与 develop 目标（锁外验证，4032 的协议）都
    // 不需要改动既有锁顺序：准入是【本地资源】的许可，⛔ 不是正确性锁，⛔ 不参与 fan-in 锁的持有区间。
    {
      const admissionT0 = Date.now();
      try {
        admission = await acquireSuiteAdmissionPermit({ slotBase });
        traceSuiteEvent("suite-admission", {
          exit: 0, wall_ms: Date.now() - admissionT0, ok: true,
          // 读数（AC2）：S 与它的来源、实际持有的槽、排队时长。⛔ 三者缺一：只有 S 的话读者无法区分
          // 「配了 1」与「没配」（硬规则 3b）。
          slots: admission.slotCount, source: admission.slotSource,
          slot: path.basename(admission.slotPath), waited_ms: admission.waitedMs,
        });
      } catch (e) {
        // 取不到许可 ⇒ 无法评估「是否已准入」（⛔ 不得读成已准入；硬规则 3b/6）。
        const reason = `cannot acquire a suite admission permit (slot base ${slotBase}): ${(e as Error)?.message ?? String(e)}`;
        appendFanInStepTrace(root, task, runId, "suite-admission", "end", { ok: false, durationMs: Date.now() - admissionT0, reason });
        trace({ step: "suite-admission", exit: 1, wall_ms: Date.now() - admissionT0, ok: false, reason });
        return failClean("suite-admission", reason);
      }
    }

    // ── 2a. 复核 worktree（gap-fan-in-lock-recheck-worktree-absent-already-landed）───────────────
    // 病（2026-12-13 实测两次）：acquire-fan-in-lock 与 merge-develop 之间没有复核。fan-in 锁是无超时的
    // 正确性锁（排队等待正是它存在的意义），实测等待可达 10–25 分钟——足以让**同一个任务的上一次
    // fan-in** 走完 flip/ff/cleanup 并把 worktree 删掉。排队者随后拿到锁，`git -C <已消失路径> merge`
    // exit 128（`fatal: cannot change to '…': No such file or directory`）⇒ 一次红色 step + 一次重复
    // suite 尝试 + 台账噪声（不是任务失败，但会误导 triage）。
    // 修法：**第一个**动作是复核（goal 目标：此刻锁已在手，读数稳定；develop 目标：锁尚未取——见 4029 的
    // 锁外验证协议——但准入许可【刚刚】到手，本进程与复核之间没有任何排队等待，那个窗口本身不存在了，
    // 复核仍是廉价且正确的前置断言，故逐字保留）。⚠️ 这条「没有排队等待」正是先取许可再复核的理由：
    // 把复核放在许可之前，它就会重新变成排队前的旧读数（见上一步）。
    //   · worktree 在位 ⇒ 走原路径，**逐字不变**（⛔ 不因「任务状态已 done」提前返回：worktree 还在时
    //     那棵树仍可能带着未验证的提交，提前返回会把「崩溃恢复」丢掉一次真验证）；
    //   · worktree 不在 ∧ `<mergeTarget>` 上该任务 status=done ⇒ `landed-already`（独立取值，⛔ 不
    //     折叠成 `landed`——本进程什么都没落地，只是复核出「赢家已落地」），带 landedSha = 复核时刻的
    //     mergeTarget tip；⛔ 不跑 suite、⛔ 不写红色 step；
    //   · worktree 不在 ∧ 其它/读不出 ⇒ 红步 `worktree-absent`（reason 点名 worktree 与 status；读不出
    //     写 not-evaluated——缺值 = 未查，硬规则 6：⛔ 不得据此判 landed-already）。
    // mergeTarget 由调用方经 resolveTaskMergeTarget 派生（落 goal 分支的任务同样走这里），⛔ 本处不硬编码。
    if (!fs.existsSync(worktree)) {
      const recheckT0 = Date.now();
      const statusAtTarget = await fetchTaskStatusAtRef(root, mergeTarget, task);
      if (statusAtTarget === "done") {
        const tip = await mechSh(["git", "-C", root, "rev-parse", mergeTarget], 30_000);
        const recheckLandedSha = tip.status === 0 ? (tip.stdout || "").trim() || null : null;
        trace({
          step: "worktree-recheck", exit: 0, wall_ms: Date.now() - recheckT0, ok: true,
          verdict: "landed-already", worktreePresent: false, statusAtTarget, mergeTarget,
          landedSha: recheckLandedSha,
        });
        const r: MechanicalFanInResult = {
          outcome: "landed-already",
          verdict: null, step: null, reason: null,
          // 锁区间在 finally release 之后填（见 pendingLandedAlready）——release 事件尚未落盘时读到的是
          // 上一组的区间（同 pendingRed 的理由）。
          lockHoldSecs: null, lockAcquireEpoch: null, lockReleaseEpoch: null,
          // ⛔ 本进程没跑 suite ⇒ 三个读数都是「不适用」（null），⛔ 不是「跑了但读不出」。
          suiteFinishedEpoch: null, suiteOutcome: null, suitePid: null,
          landedSha: recheckLandedSha,
          suiteLog: null,
          fanInLog: path.basename(fanInLog),
          instruments: null,
          mergeTreeSha: null, developSha: null, failedTestFiles: null, rerun: null,
          baselineEquivalence: null,
        };
        pendingLandedAlready = r;
        return r;
      }
      const statusReading = statusAtTarget ?? "not-evaluated";
      const reason = `worktree absent at fan-in start: ${worktree} (task status at ${mergeTarget}: ${statusReading})`;
      trace({
        step: "worktree-recheck", exit: 1, wall_ms: Date.now() - recheckT0, ok: false,
        verdict: "worktree-absent", worktreePresent: false, statusAtTarget: statusReading, mergeTarget,
        reason,
      });
      return failClean("worktree-absent", reason, null);
    }

    // 2. 【candidate 的 base SHA】= 此刻 merge target 的 tip —— 锁内 CAS 的期望值。
    //    ⛔ 必须在 merge 之前读。merge 之后（或更晚）再读，读到的是**落地时**的基线而不是**这棵树所基于**
    //    的基线 ⇒ CAS 恒真（硬规则 4：一个结构上不可能取假的量不是测量）。
    //    读不出 ⇒ fail-closed（缺值 = 未查，硬规则 6）：没有 base 就没有可判的 CAS。
    let candidateBaseSha: string | null = null;
    if (validatedCandidateMode) {
      const candidateBaseT0 = Date.now();
      const baseTip = await mechSh(["git", "-C", root, "rev-parse", mergeTarget], 30_000);
      candidateBaseSha = baseTip.ok ? ((baseTip.stdout || "").trim() || null) : null;
      if (candidateBaseSha === null) {
        return failClean(
          "candidate-base-unresolvable",
          `cannot read the ${mergeTarget} tip before building the candidate (git rev-parse ${mergeTarget}: ${(baseTip.stderr || "").trim() || `exit ${baseTip.status}`})`,
        );
      }
      // 与 ac-precheck / suite-start / suite-end 同族（单发决策事件）：除 per-run 过程日志外还镜像进共享
      // 载体 `.quay/fan-in-step-trace.jsonl`——准入的**负控制**（第 S+1 个的 candidate-base 晚于第 1 个的
      // suite-end）就是在这个跨任务载体上读出「排队期不再落在 candidate-base 之前」的
      //（gap-fan-in-admission-bounded-by-suite-slots AC1；⛔ 只写 per-run 会让该判据无从取证）。
      traceSuiteEvent("candidate-base", {
        exit: 0, wall_ms: Date.now() - candidateBaseT0, ok: true,
        baseSha: candidateBaseSha, mergeTarget,
      });
    }

    // 2. merge mergeTarget（冲突 ⇒ red → 语义会话兜底）。
    a = await step("merge-develop", ["git", "-C", worktree, "merge", "--no-edit", mergeTarget], 120_000);
    if (!a.ok) return fail("merge-develop", a);

    // 2b. 追平（catch-up）develop —— SPEC-goal-branch-2026-10-03 §4.4 裁定③，仅当 mergeTarget 不是
    //     develop 时进入。落回 `goal/<id>` 的任务，其 worktree 先合入 `goal/<id>`（上一步），再把
    //     `develop` 追平进来：追平后的这棵树恰是被【本任务自己的全量 suite】验证过、随后被 ff 到
    //     `goal/<id>` 的同一棵树——⛔ 没有一棵未经验证的中间树（SPEC §4.4 的落地理由）。
    //     `--no-edit` 是必须的：追平要留下可核对的 merge 提交（AC-322 的判据把「该次落地内合入
    //     develop 的 merge 提交时间」当作追平时刻）；develop 已在祖先里时 git 报 "Already up to
    //     date"、不产生提交，此时 develop tip 本就是落地提交的祖先，判据退化为「该次落地最早提交
    //     时间」——两条路径都使 develop 的当时 tip 成为落地提交的祖先。
    //     ⛔ `mergeTarget === "develop"` 路径【逐字不变】（AC1）：本分支不进入，行为与改动前等价。
    if (mergeTarget !== "develop") {
      a = await step("catch-up-develop", ["git", "-C", worktree, "merge", "--no-edit", "develop"], 120_000);
      if (!a.ok) return fail("catch-up-develop", a);
    }

    // 3. anti-drift Touches 核对（HARD FAIL ⇒ red）。
    a = await step("anti-drift", [...antiDrift, "--task", task, "--worktree", worktree, "--merge-target", mergeTarget], 120_000);
    if (!a.ok) return fail("anti-drift", a);

    // 3b. 死集裸文件名自检（gap-worker-premerge-dead-set-check）——不依赖 prompt 的机械兜底。
    //     事故形态（2026-12-13 `a219ccf90`）：worker 在测试里以字符串字面量 pin 了 `plugin/scripts` 的裸
    //     文件名，而该脚本在 `docs/analysis/dead-set-recomputed.json` 的死集里 ⇒ `--check` 只在 worker
    //     退出后的全量 suite 才红，任务记 exited-not-landed，重派一整次会话（`04c104e06` 才修）。
    //     `registry-bare-filename-scan --check` 是 whole-store 判据（runner-static-gate 的 change 档另有
    //     `--check-delta`，但 scoped 门只在它被选择器选中时才跑）；本步在 suite 之前跑同一 argv，
    //     ~1s 就能点名死集脚本。三态如实（硬规则 3b）：
    //       exit 0 ⇒ green；exit 1 ⇒ 秒级 red（stderr 点名）；
    //       exit 3 ⇒ not-evaluated（死集/配置载体缺失或解析不出）——记录可区分取值，⛔ 不拦、也⛔ 不与
    //                pass 同形（全量 suite 的同一 `--check` 会再判一次并落 STATIC_CHECK_NOT_EVALUATED）；
    //       非 quay 形态树（worktree 没有该扫描器的脚本体）⇒ not-applicable（该扫描面不存在）。
    {
      const dsT0 = Date.now();
      // 这里的拼接判的是【被判 worktree 自己】是不是 quay 形态树（第三方项目没有 plugin/scripts ⇒
      // not-applicable），⛔ 不是 kernel sibling 解析——kernel 侧已由上面的 `deadSet`（gateArgv →
      // kernelSiblingArgv → resolveKernelSibling）解析，本行只问「这棵树里有没有那个脚本体」。
      const dsScanner = path.join(worktree, "plugin", "scripts", "registry-bare-filename-scan.ts");  // kernel-sibling-dev-tree-only: dev-tree-only — 判被判 worktree 是否 quay 形态树（第三方项目无 plugin/scripts ⇒ not-applicable），非 kernel sibling 解析（kernel 侧由 deadSet 经 resolveKernelSibling 解析）。
      const dsExplicit = opts.deadSetCheckCommand !== undefined;
      if (!dsExplicit && !fs.existsSync(dsScanner)) {
        const reason = "no plugin/scripts/registry-bare-filename-scan.ts in the worktree — not a quay-shaped tree, nothing to judge";
        const durMs = Date.now() - dsT0;
        appendFanInStepTrace(root, task, runId, "dead-set-check", "end", { ok: true, verdict: "not-applicable", reason, durationMs: durMs });
        trace({ step: "dead-set-check", exit: 0, wall_ms: durMs, ok: true, verdict: "not-applicable", reason });
      } else {
        const ds = await step("dead-set-check", [...(opts.deadSetCheckCommand ?? deadSet), "--check", "--root", worktree], 120_000, (r) => ({
          verdict: r.ok ? "green" : r.status === 3 ? "not-evaluated" : "red",
        }));
        if (!ds.ok && ds.status !== 3) return fail("dead-set-check", ds);
      }
    }

    // 4. delta 断言面判定（doc-only 跳过 suite，code 跑 suite；判不出 fail-closed 跑 suite）。
    const deltaT0 = Date.now();
    const fork = await mechSh(["git", "-C", worktree, "merge-base", mergeTarget, "HEAD"], 30_000);
    // ⚠️ `-c core.quotepath=false`（gap-fan-in-suite-skip-quoted-nonascii-doc-path）：git 默认把非 ASCII
    //    路径 C-quote 成 `"meta/META-017-\350\257\267….md"`，该形态不再以 `meta/` 开头 ⇒ isDocPath 返回
    //    false ⇒ 整棵树被判 code ⇒ doc-only fan-in 永不进 skip 分支（生产实测 4 次全量 suite 白跑，其中
    //    一轮 OOM）。与本文件外其它同类调用点同款（硬规则 5b：缺陷成簇）。
    const deltaFiles = await mechSh(["git", "-C", worktree, "-c", "core.quotepath=false", "diff", "--name-only", (fork.stdout || "").trim(), "HEAD"], 30_000);
    const deltaList = (deltaFiles.stdout || "").split("\n").map((s) => s.trim()).filter(Boolean);
    let codeDelta = "";
    if (deltaList.length > 0) {
      const cd = await mechSh([...classify, "--classify-delta", "--root", worktree, ...deltaList], 120_000);
      codeDelta = classifyDeltaOutcome(cd.ok, cd.stdout || "");
    }
    // 4b. develop 前进面复用（gap-fan-in-continue-doc-only-advance-reuse-suite）：任务自身 delta 是 code
    // 时，若上一轮 green bucket suite（full-suite-state.json 的 mirror 记录，taskId=本任务）之后、
    // 当前 HEAD 只触及 doc/inert 面（develop 在长 suite 期间被 doc/inert 前进 ⇒ ff not-fast-forward ⇒
    // CONTINUE 重跑，重跑时任务 delta 仍是 code），则复用上一 green 判定、不重跑 suite。判不出
    // （无上一 green / 非祖先 / classify 失败）⇒ fail-closed 照常跑 suite（硬规则 3b）。
    //
    // ⛔ AC2 例外（gap-fanin-validated-candidate-outside-global-lock）：本任务是 **stale candidate 的重试**
    // 时不得复用。台账里本任务最后一条 candidate 事件是 `candidate-invalidated` ⇒ 上一次验证属于【另一棵树】，
    // 复用它的 green 就是 AC2 明令禁止的「旧验证结果复用为通过」⇒ 无条件重跑 suite（判据可取自假：去掉这段，
    // 一次 develop doc/inert 前进 + 本任务 code delta 就会让重试跳过 suite）。
    const staleRetryPending = validatedCandidateMode && (() => {
      const led = readCandidateLedger(candidateLedgerPath(root));
      return led.state === "ok" && candidateRetryAfterInvalidation(led.records, task);
    })();
    let reuseSkip = false;
    if (!staleRetryPending && codeDelta !== "" && codeDelta !== CLASSIFY_FAILED) {
      const prevCommit = readPreviousGreenSuiteCommit(suiteStateFile, task);
      if (prevCommit) {
        const anc = await mechSh(["git", "-C", worktree, "merge-base", "--is-ancestor", prevCommit, "HEAD"], 30_000);
        if (anc.ok) {
          // 同上一处：这条输出也直接喂 `--classify-delta`（reuse-advance 判定），C-quote 会把非 ASCII 的
          // doc/inert 前进面判成 code ⇒ 白白丢掉一次可复用的 green suite。
          const sincePrev = await mechSh(["git", "-C", worktree, "-c", "core.quotepath=false", "diff", "--name-only", prevCommit, "HEAD"], 30_000);
          const sinceList = (sincePrev.stdout || "").split("\n").map((s) => s.trim()).filter(Boolean);
          const adv = await mechSh([...classify, "--classify-delta", "--root", worktree, ...sinceList], 120_000);
          // 前进面全 doc/inert ⇒ 复用上一 green（同一映射：【没判出来】不构成复用理由）
          reuseSkip = classifyDeltaOutcome(adv.ok, adv.stdout || "") === "";
        }
      }
    }
    const needSuite = staleRetryPending || opts.forceSuite === true || codeDelta === CLASSIFY_FAILED || (codeDelta !== "" && !reuseSkip);
    trace({ step: "delta", exit: 0, wall_ms: Date.now() - deltaT0, ok: true, reason: needSuite ? (staleRetryPending ? "stale-candidate retry → run suite (previous verification NOT reusable)" : (codeDelta === CLASSIFY_FAILED ? "classify failed → run suite (fail-closed)" : `code delta (${codeDelta || "forced"}) → run suite`)) : (reuseSkip ? "code delta + doc/inert-only develop advance → reuse prev green (skip suite)" : "doc-only delta → skip suite") });

    // 4c. delta 影子评估（gap-fan-in-delta-shadow-evaluation）：现行放行不变（AC6），只记录「现行判定 vs
    //     候选规则判定」+ 身份/基准/候选 SHA + 分歧。影子 classify 失败 ⇒ shadow=null + shadowError，
    //     ⛔ 不改变 needSuite/codeDelta（影子失败不改变现行裁决）。记录写进共享载体 fan-in-step-trace.jsonl
    //     的 `delta-shadow` step-end（appendFanInStepTrace fail-open，同 suite-skip/suite-end）。
    const shadowT0 = Date.now();
    let shadowDecision: Record<string, unknown> | null = null;
    let shadowError: string | null = null;
    if (deltaList.length > 0) {
      const sh = await mechSh([...classify, "--classify-delta", "--shadow", "--root", worktree, ...deltaList], 120_000);
      if (sh.ok) {
        try {
          shadowDecision = JSON.parse((sh.stdout || "").trim()) as Record<string, unknown>;
        } catch {
          shadowError = `shadow classify unparseable output: ${(sh.stdout || "").trim().slice(0, 120)}`;
        }
      } else {
        shadowError = `shadow classify exited ${sh.status}: ${combinedOutput(sh.stdout, sh.stderr).slice(0, 120)}`;
      }
    }
    const candidateHead = await mechSh(["git", "-C", worktree, "rev-parse", "HEAD"], 30_000);
    appendFanInStepTrace(root, task, runId, "delta-shadow", "end", {
      ok: true,
      durationMs: Date.now() - shadowT0,
      ...buildDeltaShadowRecord({
        perSuiteRunId, mergeTarget,
        baselineSha: (fork.stdout || "").trim(),
        candidateSha: (candidateHead.stdout || "").trim(),
        delta: deltaList,
        currentCodeDelta: codeDelta,
        needSuite,
        reuseSkip,
        shadow: shadowDecision,
        shadowError,
      }),
    });
    trace({ step: "delta-shadow", exit: 0, wall_ms: Date.now() - shadowT0, ok: true, reason: shadowError ? `shadow not-evaluated: ${shadowError}` : (shadowDecision ? String(shadowDecision.divergence ?? "recorded") : "empty delta (no shadow record)") });

    // 5. ts-typecheck ∥ doc-check 并行（merge+anti-drift 后二者相互独立，可并行；doc-check 提前到
    //    scoped-gate 之前——廉价失败先于昂贵）。合并为一次 gate 判定：任一非零 ⇒ red → 语义会话兜底。
    //    失败报告顺序 typecheck 先于 doc-check（与串行序一致——AC3 判定一致性的读面）。
    // 三态解析（run / skip / fail）：声明了跑、未声明跳过（可区分取值）、声明了但读不懂 ⇒ fail-closed。
    const docRes: ScopedGateResolution =
      opts.docCheckCommand !== undefined
        ? { kind: "run", argv: opts.docCheckCommand }
        : resolveDocCheckCommand(worktree, worktree);
    // doc-check 缓存（gap-fan-in-doc-check-cache）：doc 面 = run_doc_checks 读的全部输入（@static-object
    // 判定对象 + plugin/scripts 检查器/仪器面 + scripts/test.sh + .gitignore + 全树文件结构）。面未变 ⇒
    // 命中上次绿 verdict（~0s，reason=cache-hit）；面变 ⇒ 失效重跑。⛔ 只缓存绿、⛔ 键算不出 ⇒ 照跑（fail-closed）。
    const docCacheFile = opts.docCheckCacheFile ?? path.join(root, ".quay", "doc-check-cache.json");
    const docCheckLeg = async (): Promise<MechShResult> => {
      const t0 = Date.now();
      // 未声明 doc_check_command ⇒ 跳过，可区分取值 no-doc-check-command-declared（⛔ 不与「doc 检查
      // 真的跑了且失败」同形，硬规则 3b）。声明了但读不懂 ⇒ fail-closed（⛔ 不静默降级成跳过）。
      if (docRes.kind === "fail") {
        return { ok: false, status: 2, stdout: "", stderr: docRes.reason, error: docRes.reason };
      }
      if (docRes.kind === "skip") {
        const reason = docRes.reason;
        const durMs = Date.now() - t0;
        appendFanInStepTrace(root, task, runId, "doc-check", "end", { ok: true, reason, durationMs: durMs });
        trace({ step: "doc-check", exit: 0, wall_ms: durMs, ok: true, reason });
        return { ok: true, status: 0, stdout: "", stderr: "", error: null };
      }
      const docCmd = docRes.argv;
      const docKey = computeDocCheckFaceKey(worktree);
      const cachedDocOk = docKey === null ? null : readDocCheckCache(docCacheFile, docKey);
      if (cachedDocOk === true) {
        trace({ step: "doc-check", exit: 0, wall_ms: Date.now() - t0, ok: true, reason: "cache-hit" });
        return { ok: true, status: 0, stdout: "", stderr: "", error: null };
      }
      const r = await step("doc-check", docCmd, 300_000);
      if (docKey !== null && r.ok) writeDocCheckCache(docCacheFile, docKey);
      return r;
    };
    const [tc, dc] = await Promise.all([
      step("typecheck", [...typecheck, "--task", task, "--worktree", worktree, "--merge-target", mergeTarget], 120_000),
      docCheckLeg(),
    ]);
    if (!tc.ok) return fail("typecheck", tc);
    if (!dc.ok) return fail("doc-check", dc);

    // 5.7 prebuilt dist（gap-worktree-prebuild-dist-contract）：scoped 门（= 本仓库的
    //     `bash <worktree>/scripts/test.sh --for-task …`）与全量 suite 都消费 `dist/*.js`，而
    //     `scripts/test.sh` **从不构建**（PREBUILT_DIST_MISSING/STALE ⇒ exit 3）。所以必须在二者之前，
    //     在【任务 worktree 内】真构建一次，或复用按 tree SHA 键控的预构建缓存；两读数
    //     `build_dist_ms` / `prebuiltSource` 落进 trace（共享载体 + per-run 过程日志各一条）。
    //     ⛔ 放在 typecheck/doc-check 之后：那两步读的是源树，构建只影响它们之后的消费面。
    const buildT0 = Date.now();
    const prebuilt = await ensurePrebuiltDist({ worktree, root });
    const buildStepMs = Date.now() - buildT0;
    appendFanInStepTrace(root, task, runId, "build-dist", "end", {
      ok: prebuilt.ok,
      durationMs: buildStepMs,
      build_dist_ms: prebuilt.buildDistMs,
      prebuiltSource: prebuilt.source,
      ...(prebuilt.reason === null ? {} : { reason: prebuilt.reason }),
    });
    trace({
      step: "build-dist", exit: prebuilt.ok ? 0 : 1, wall_ms: buildStepMs, ok: prebuilt.ok,
      build_dist_ms: prebuilt.buildDistMs, prebuiltSource: prebuilt.source,
      ...(prebuilt.reason === null ? {} : { reason: prebuilt.reason }),
    });
    if (!prebuilt.ok) return fail("build-dist", prebuilt.last ?? { ok: false, status: null, stdout: "", stderr: "", error: new Error(prebuilt.reason ?? "prebuilt-dist build failed") });
    // 同一套词表贯穿本次 fan-in 之后的一切子进程（scoped 门 / suite / 重跑）：test.sh 的 preflight
    // 把接收到的 `QUAY_PREBUILT_DIST_SOURCE` 原样打印，CI 与 fan-in 日志因此可用同一条 grep 读。
    if (prebuilt.source !== "not-applicable") process.env.QUAY_PREBUILT_DIST_SOURCE = prebuilt.source;

    // 5.5 archguard 结构闸【已从 fan-in gate 链移除】（gap-fan-in-remove-archguard-gate）：零发火、零指引、
    // 27s/次串行关键路径（周 1.33h），降级为【按需命令】（AC3/AC4）——需要结构信号时手动跑：
    //   node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <repo-root>
    // 产物 append 进 <repo-root>/.archguard/metrics-history.jsonl（按需产出，不进 fan-in 关键路径）。

    // 6. scoped 门（必须绿）。worker 已在退出前对着同一 develop tip 跑绿并写缓存（gap-worker-premerge-
    //    scoped-gate-cache）⇒ 锁内 merge 到的 develop tip 与 worker 记录的 developSha 完全一致时跳过
    //    （可证明冗余——worker 已对着这个确切状态验证过绿）；develop 前进 / 缓存缺失 / 读不懂 ⇒ 照跑
    //    （fail-closed，同 docCheckLeg 的「面未变才命中、算不出就照跑」纪律）。
    const scopedRes: ScopedGateResolution =
      opts.scopedGateCommand !== undefined
        ? { kind: "run", argv: opts.scopedGateCommand }
        : resolveScopedGateCommand(task, worktree, worktree);
    const scopedCacheFile = opts.scopedGateCacheFile ?? path.join(root, ".quay", "scoped-gate-cache.json");
    const scopedT0 = Date.now();
    // 每个分支都写三态取值 `verdict`（gap-scoped-gate-thin-selection-not-same-shape-as-green）：
    //   skip（该项目未声明该能力）⇒ not-evaluated，取值 = 声明解析给出的可区分取值
    //   cache-hit                   ⇒ green（worker 已对着同一 develop tip 评过绿，出处写 reason）
    //   run                          ⇒ red / not-evaluated(thin) / green
    // ⛔ `ok` 仍是【控制流】字段（该步该不该让 fan-in 失败），`verdict` 才是【取值】——⛔ 不把
    // 「没评成」写成 ok 的某种取值（那正是本缺陷：not-evaluated 与 green 共用 ok:true）。
    // 三态解析（run / skip / fail）：声明了跑、未声明跳过（可区分取值 no-scoped-command-declared，
    // ⛔ 不与「scoped 门跑了且失败」同形，硬规则 3b）、声明了但读不懂 ⇒ **fail-closed**
    // （⛔ 不静默跳过——那会让「配置写错」与「项目没有该能力」不可分）。
    if (scopedRes.kind === "fail") {
      return fail("scoped-gate", { ok: false, status: 2, stdout: "", stderr: scopedRes.reason, error: scopedRes.reason });
    }
    if (scopedRes.kind === "skip") {
      const v = scopedGateVerdict({ state: "skip", skipReason: scopedRes.reason });
      const durMs = Date.now() - scopedT0;
      appendFanInStepTrace(root, task, runId, "scoped-gate", "end", { ok: true, verdict: v.verdict, reason: v.reason, durationMs: durMs });
      trace({ step: "scoped-gate", exit: 0, wall_ms: durMs, ok: true, verdict: v.verdict, reason: v.reason });
    } else {
      const scopedCmd = scopedRes.argv;
      const scopedDevelopSha = (await mechSh(["git", "-C", worktree, "rev-parse", mergeTarget], 30_000)).stdout.trim();
      const scopedCacheHit = scopedDevelopSha !== "" && readScopedGateCache(scopedCacheFile, scopedGateKey(task, scopedDevelopSha)) === true;
      if (scopedCacheHit) {
        const v = scopedGateVerdict({ state: "cache-hit" });
        const durMs = Date.now() - scopedT0;
        appendFanInStepTrace(root, task, runId, "scoped-gate", "end", { ok: true, verdict: v.verdict, reason: v.reason, durationMs: durMs });
        trace({ step: "scoped-gate", exit: 0, wall_ms: durMs, ok: true, verdict: v.verdict, reason: v.reason });
      } else {
        a = await step("scoped-gate", scopedCmd, 600_000, (r) => {
          const v = scopedGateVerdict({ state: "run", ok: r.ok, output: combinedOutput(r.stdout, r.stderr) });
          return { verdict: v.verdict, ...(v.reason === null ? {} : { reason: v.reason }) };
        });
        if (!a.ok) return fail("scoped-gate", a);
      }
    }

    // 6.9 仪器可用性探针（gap-fan-in-instrument-availability-self-check）：把「这台安装里分类器 /
    //     reaper 是否可解析」在**进 suite 之前**变成读数，落进本次 outcome 的 mechanical_fan_in.instruments
    //     与过程日志的一行 trace。
    //     ⛔ 只记录、不拦截（人 2026-09-20 裁定）：下面这一段【不参与任何控制流】——不改 needSuite /
    //     scoped / 重试 / needs-human，探针失败也照常进 suite。理由（外部项目里 flip 提交已按身份判惰性、
    //     不需要分类器；无条件拦截会让没 registry 的项目里每个任务都死在 suite 之前）见 ff-merge.ts
    //     probeInstruments 上方注释。⛔ 也不要给它加 `return`——那是另一次裁定的事，须先有发生率读数。
    const probeT0 = Date.now();
    try {
      const ffMod = await loadFfMergeModule(opts.ffMergeModule);
      // 探的 root = worktree：fan-in 自己的 `--classify-delta --root <worktree>`（step 4）用的就是它，
      // 探别的 root 会报出调用点并不具备的能力。
      instruments = ffMod.probeInstruments(worktree, scriptsDir);
      trace({ step: "instrument-probe", exit: 0, wall_ms: Date.now() - probeT0, ok: true, reason: instrumentSummary(instruments) });
    } catch (e) {
      // 探针模块本身加载不了 ⇒ 两个仪器都判「未评估」（硬规则 3b：读不懂 ≠ 合格），⛔ 仍然不拦截。
      const why = `probe unavailable: ${(e as Error)?.message ?? String(e)}`;
      instruments = { classifier: { evaluated: false, detail: why }, reaper: { evaluated: false, detail: why } };
      trace({ step: "instrument-probe", exit: 1, wall_ms: Date.now() - probeT0, ok: false, reason: instrumentSummary(instruments) });
    }

    // 7. suite（driver 子进程 + 异步 poll，⛔ 不 detach——AC3）。suite_head 在 merge + 各闸之后取。
    const suiteHead = (await mechSh(["git", "-C", worktree, "rev-parse", "HEAD"], 30_000)).stdout.trim();
    // 取证（gap-fan-in-suite-red-no-in-round-rerun-of-red-files）：把【受测合并树 SHA】与【当时的
    // develop SHA】变成读数。旧 outcome 不记它们，而任务分支落地即删 ⇒ 「同一棵树上红转绿」事后无法
    // 证明（suite 尝试日志也被落地时的 pruneTaskSuiteLogs 删掉，幸存集被失败偏置）。两读都在 ff 之前
    // 取 ⇒ developSha 就是这棵树【当时对着哪个基线】跑的（⛔ 不是 ff 之后的新 tip）。
    mergeTreeSha = suiteHead || null;
    developSha = (await mechSh(["git", "-C", root, "rev-parse", mergeTarget], 30_000)).stdout.trim() || null;
    // gap-verification-round-bound-to-quay-shaped-suite-entry — 第三方路径（suite 由项目自己的
    // loop.test_command 跑，不经 full-suite-runner）的 verification-round 入账。绿/红共用这一处
    // （⛔ 不两条分支各写一份——那正是硬规则 5b 的成簇漏改形态）。声明了 suite_runner: quay-buckets ⇒
    // suiteRunsOutsideRunner=false 直接返回，runner 已写，行为逐字不变（AC2 负控制）。
    const recordDelegatedRound = (state: "green" | "red", startedAt: string, durationMs: number, o?: { force?: boolean; notEvaluated?: string }): void => {
      // gap-watchdog-killed-round-writes-no-verification-round-record — `force` 是「本轮的预定 writer 已
      // 经死了」这一事实的显式表达：suiteRunsOutsideRunner=false 时预定的 writer 是 full-suite-runner，而
      // 静默看门狗 SIGKILL 的是【整个进程组】——runner 与它的 suite 一起死，它【结构上】写不成
      // （这正是既有 `recordDelegatedRound` 提前返回没能覆盖本子类的根因）。此时活着的写者只剩 driver
      // 进程自己（spawnSuiteAndWait 的调用方），记录必须由它补写。⛔ 只在「runner 不可能再写」的
      // 情形下 force（调用点只有两个，且都在同一行：hungByWatchdog / spawnFailed——前者 runner 被
      // 整组杀掉、后者 runner 根本没被 spawn），否则就是同一轮双写、round 号虚增。
      if (!o?.force && !suiteRunsOutsideRunner(worktree)) return;
      const t0 = Date.now();
      const rd = appendDelegatedSuiteRound({
        task, runId: perSuiteRunId, root, commit: suiteHead,
        startedAt, durationMs, state, suiteLog: suiteLogFile, worktree,
        notEvaluated: o?.notEvaluated,
      });
      // AC5 的可见性：项目声明了输出约定时，把【实际应用到的派生字段】写进 trace —— 声明有效但一条都
      // 没匹配上（applied={}）必须与「没声明」（applied=null）在记录上可分（硬规则 3b）。
      let reason = "";
      if (!rd.ok) reason = rd.reason ?? "append failed";
      else if (rd.applied !== null) {
        reason = Object.keys(rd.applied).length > 0
          ? `test_output declared → ${Object.entries(rd.applied).map(([k, v]) => `${k}=${v}`).join(" ")}`
          : "test_output declared but nothing matched (no count fields derived)";
      }
      traceSuiteEvent("verification-round-record", {
        exit: rd.ok ? 0 : 1, wall_ms: Date.now() - t0, ok: rd.ok,
        ...(reason === "" ? {} : { reason }),
      });
    };
    if (needSuite) {
      // 6.5 AC 全勾 fail-fast 预检（suite 前——未全勾直接拒翻跳过 suite，省注定无效的 9-11min/cycle；
      // gap-fan-in-ac-precheck-before-suite）。⛔ 用同源 ac-gate 脚本 --json 读结构化 verdict
      // （checked/total）——不新造计数函数（countCompletionCheckboxes / isLandedCodeComplete 同源，与
      // flip 闸 fan-in-ac-completion-gate.ts 一致）。not-evaluated（段缺失）fail-closed 拒翻（硬规则 3b：
      // 无法评估 ≠ 合格）。⛔ 保留 step 8 的 ac-gate（flip 闸）——flip 前再判一次（幂等双保险）。
      const acPreT0 = Date.now();
      const acPre = await mechSh([...acGate, "--task", task, "--worktree", worktree, "--json"], 60_000);
      if (!acPre.ok) {
        let checkedTotal = "?/?";
        let status = "fail";
        try {
          const parsed = JSON.parse((acPre.stdout || "").trim());
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const c = typeof parsed.checked === "number" ? String(parsed.checked) : "?";
            const n = typeof parsed.total === "number" ? String(parsed.total) : "?";
            checkedTotal = `${c}/${n}`;
            if (typeof parsed.status === "string") status = parsed.status;
          }
        } catch { /* JSON 解析失败 ⇒ 保守 ?/?（仍拒翻，fail-closed） */ }
        const summary = status === "not-evaluated"
          ? `AC/DoD 段缺失或无法识别（${checkedTotal}）——suite 前 fail-fast 拒翻`
          : `AC 未全勾（${checkedTotal}）——suite 前 fail-fast 拒翻`;
        traceSuiteEvent("ac-precheck", { exit: acPre.status, wall_ms: Date.now() - acPreT0, ok: false, reason: summary });
        return failClean("ac-precheck", summary, acPre.status);
      }
      traceSuiteEvent("ac-precheck", { exit: 0, wall_ms: Date.now() - acPreT0, ok: true });

      traceSuiteEvent("suite-start", { exit: 0, wall_ms: 0, ok: true });
      const suiteCmd = opts.suiteCommand ?? defaultMechanicalSuiteCommand({ task, worktree, root, suiteLogFile, runId: perSuiteRunId });
      // ⚠️ `let`：AC10/AC11 的恢复重跑认证后，**被记录的轮次换成恢复轮**（它才是本轮真正给出结论的那次
      //    suite）——下游 capture / verification-round 镜像 / suiteOutcome·pid·epoch 一律指向它自己的读数。
      let sr: SuiteRunResult = await spawnSuiteAndWait({ slotBase, slotLib, suiteCommand: suiteCmd, logFile: suiteLogFile, silenceMs: opts.silenceMs });
      suiteOutcome = sr.outcome;
      suiteFinishedEpoch = Math.floor(new Date(sr.finishedAt).getTime() / 1000);
      suitePid = sr.pid;
      // gap-fan-in-suite-refusal-reports-as-suite-red AC2 — 【先判「跑没跑」再判「为什么红」】。
      // 生产者（full-suite-runner.ts）的每条「未跑就返回」分支都在 suite log 里留了一行
      // SUITE-NOT-RUN 标记（含分支名与原因）⇒ 被拒轮在【两处】都不得呈现为裸 `suite red`（Finding
      // 实证的形态正是 `suite-end` 的 `reason:"suite red"` 与 `mechanical_fan_in.reason` 的裸
      // 「suite red」，二者与「真跑且真红」措辞不可分 —— 硬规则 3b）。⛔ 顺序不可颠倒：拒绝行对
      // isFailureSignalLine 是噪声（它不是一条测试失败），只有下面的拒绝分支能认出它。
      let suiteLogText = "";
      // gap-meta-extractnotevaluatedchecker — 这份日志**无条件**读（绿轮也要）：惰性守卫
      // `STATIC_CHECK_NOT_EVALUATED:` 只存在于日志里，而本文件第 7.5 步的镜像写会覆盖 runner 自己写的
      // 终态 ⇒ 镜像必须自己测到这一维（否则载体被降级成缺维度，meta-driver 的读数恒为「未测量」）。
      // 三态：读不出/0 字节 ⇒ 未测量（⛔ 不用 `""` 冒充「读了、一个惰性守卫都没有」）。
      let suiteLogReadable = false;
      try {
        suiteLogText = fs.readFileSync(suiteLogFile, "utf8");
        suiteLogReadable = suiteLogText.length > 0;
      } catch { /* 日志缺失 ⇒ 未测量；下面 refusal/firstFailure 的既有回退逐字不变 */ }
      // 认证的恢复轮是**被记录的那一轮**（AC11）⇒ 惰性守卫也必须取它自己的日志，⛔ 不取原轮的。
      // `recordedSuiteLogText` 就是「被记录那一轮」的那份日志（镜像载体里这一维的唯一来源）：先取原轮的，
      // 恢复轮被认证时（下面的 `reading.kind === "certified"` 分支）整体替换成它自己的。
      // ⛔ 不用 `recoveredCertified` 在这里做判断——它声明在红分支内部，绿轮路径上不在作用域里
      // （2026-11-07 实测：ReferenceError 被 step 的 catch 吞成 `step=exception`，3 个 worker-fan-in 用例红）。
      let recordedSuiteLogText: string | null = suiteLogReadable ? suiteLogText : null;
      let refusalLine: string | null = null;
      if (sr.outcome !== "done") {
        refusalLine = extractSuiteNotRunLine(suiteLogText);
      }
      // gap-fan-in-static-check-failure-names-not-propagated — 静态门 fail-closed 的【具名】读数。
      // 它的三个消费面（`suite-end` / `suite-incomplete` / 恢复梯判词）必须写同一份措辞，⛔ 不各拼一份。
      // ⛔ 只在「真跑过一轮 suite 且它是红的」时才算：拒绝轮（没跑）由上面那条分支先返回。
      const staticGate = sr.outcome !== "done" && refusalLine === null
        ? readStaticGateFailure(suiteLogText)
        : { red: false, failedCheckers: [], tests: null } as StaticGateFailureReading;
      // durable 载体（`mechanical_fan_in.failedCheckers`）在**任何** failSuite 之前定下来（failSuite 读它）。
      staticGateFailure = staticGate.red ? staticGate : null;
      traceSuiteEvent("suite-end", {
        exit: sr.exitCode, wall_ms: sr.durationMs, ok: sr.outcome === "done",
        ...(sr.outcome === "done"
          ? {}
          : refusalLine !== null
            ? { reason: `suite not run (refused): ${refusalLine}`, refused: true }
            // AC3 的两半：静态门中止是**独立取值**（`staticCheck:true` + 专门 reason token + 名字 +
            // tests:0），⛔ 不与普通测试红同形——后者的 reason 逐字仍是 `suite red` 且**没有**
            // `failedCheckers` 键（缺键 = 不适用，硬规则 6；⛔ 不用空数组冒充「查过、没有」）。
            : staticGate.red
              ? {
                  reason: staticGateReason(staticGate),
                  staticCheck: true,
                  failedCheckers: staticGate.failedCheckers,
                  tests: staticGate.tests ?? 0,
                }
              : { reason: sr.error ?? `suite ${sr.outcome}` }),
      });
      if (sr.outcome !== "done") {
        // 红 suite 记录由 full-suite-runner.ts --buckets 在 suite 退出时写入（gap-fan-in-red-bucket-run-
        // not-recorded：runner 是 verification-round.jsonl 的唯一 writer，green+red 都入账，静态闸红亦由
        // runner 的 staticCheckDetected → gate=static-check 记录）。⛔ 不平行补写——runner 已记 + 再补写
        // = 同一红 suite 两条记录、round 号虚增（与「两套平行机制收敛为一」相悖）。
        // gap-needs-human-note-missing-real-error-line：suite 红 needs-human 的「失败步/判词」不再恒为
        // 「suite red」——把 suite 日志（stdout 落进 suiteLogFile）摘要出第一条真实断言/报错行塞进 reason。
        // 无信号 / 日志缺失 ⇒ 回退通用文案（硬规则 3b 三态可分，⛔ 不伪造/截断出误导内容）。
        if (refusalLine !== null) {
          // 拒绝轮【没有跑过测试】：不写第三方 path 的 red 轮次（那会记成「跑了且红」，正是本条要消灭的
          // 同形——全量套件从未执行，一条 SUITE-RED 也没有）。reason 指名「未运行（拒绝）+ 哪条分支」。
          // gap-suite-refusal-counts-as-retryable-red — 同时把同一条标记行落成结构化字段（分支名由
          // extractSuiteNotRunMarker 给出；读不出分支名 ⇒ branch:null，⛔ 不猜）。下游
          // judgeRetryExemption 据此**不把它计入任务重试预算**（基建事件 ≠ 任务缺陷）。
          const refusalMarker = extractSuiteNotRunMarker(suiteLogText);
          refusedReading = { branch: refusalMarker?.branch ?? null, line: refusalLine };
          return failSuite(`suite NOT run (refused) — ${refusalLine}`, sr.exitCode);
        }
        const firstFailure = extractFirstFailureLine(suiteLogText);
        // ── AC2/AC3/AC8：完整性 / OOM 标记（runner 写、本层读；前缀同源）【必须先于重跑通道】──────
        // 病（轮 2660 实测）：suite 只跑了 11% 的文件、被 OOM 杀掉 4 个进程，日志/状态却是 green，
        // fan-in 照常 `suite-end exit 0` → flip-done → ff。修法：runner 把「没跑全」写成结构化标记行，
        // 本层见到就**整条重跑/A-B 链都不进**——rerun-green 的语义是「日志点名的失败文件在隔离重跑下
        // 全绿」，而 incomplete 轮的问题恰恰是【有一些文件根本没有结论】：重跑既没有对象（日志没点名
        // 它们），也不能证明任何事（隔离重跑移除了造成 OOM 的并发本身，AC8 的判词）。reason 用**自己的
        // 成因 token**（`incomplete suite (N/M files)` / `oom-killed (n)`），⛔ 不是裸 `suite red`。
        // ⛔ 不补写 round 记录：quay 形态下 runner 是 verification-round 的唯一 writer，且它刚刚活着写下
        //    了这条标记（平行补写 = 同一轮两条记录、round 号虚增）。
        // AC10/AC11 — 恢复轮认证 ⇒ 本轮**不再走下面任何「原轮红」的出口**（无结论 / 本轮内重跑 / A/B /
        // 硬红）。那几档是给「原轮**给出了结论**且它是红的」用的；认证后 `sr` 已经换成**恢复轮**，再掉
        // 进去只会以 `suite done`/`suite red` 这类自相矛盾的判词收场（而且会把恢复轮当红驳回）。
        let recoveredCertified = false;
        const incompleteMarker = extractSuiteIncompleteMarker(suiteLogText);
        if (incompleteMarker !== null) {
          const oomNote =
            typeof incompleteMarker.oomKill === "number" && incompleteMarker.oomKill > 0
              ? ` oomKill=${incompleteMarker.oomKill}`
              : "";
          const reason =
            incompleteMarker.reason === "incomplete"
              ? `incomplete suite (${incompleteMarker.missing}/${incompleteMarker.planned ?? "?"} files)${oomNote}`
              : `oom-killed (${incompleteMarker.oomKill})`;
          traceSuiteEvent("suite-incomplete", {
            exit: sr.exitCode, wall_ms: 0, ok: false,
            // AC1/AC4 — 静态门红时 reason 必须**点名**失败的 checker（⛔ 只报「incomplete suite」与并发），
            // 且名字与退出码同时进结构化字段（读者不必解析措辞）。非静态门红的记录逐字不变。
            ...(staticGate.red ? { reason: `${reason} — ${staticGateReason(staticGate)}` } : { reason }),
            planned: incompleteMarker.planned, terminal: incompleteMarker.terminal,
            missing: incompleteMarker.missing, oomKill: incompleteMarker.oomKill,
            files: incompleteMarker.files.slice(0, 40),
            // AC3 — 「0 tests executed」的独立取值：0 个终态文件 + 名字 + 退出码同一条记录里。
            ...(staticGate.red
              ? {
                  staticCheck: true,
                  failedCheckers: staticGate.failedCheckers,
                  tests: staticGate.tests ?? 0,
                  terminalFiles: incompleteMarker.terminal,
                }
              : {}),
          });

          // ── gap-suite-incomplete-zero-terminal-not-recovery：**确定性成因不进恢复梯** ──────────────
          // 病（生产读数，2026-12-06→13，`.quay/fan-in-step-trace.jsonl` 逐字）：`terminal=0` 的轮次
          // （`reason:"incomplete suite (1081/1081 files)"`，一个文件都没终态 ⇒ suite 根本没跑起来）与
          // 「跑了 90%、被 OOM 杀掉 10%」共用同一句 `incomplete`，于是被判进按并发猜测的恢复梯 ⇒ 白跑
          // 1–4 档（实测：`suite-recovery` 跑了一档 ≈2 分钟后，`suite-recovery-blocked` 才承认
          // 「a deterministic static-check failure, so lowering the suite concurrency cannot change it」）。
          //
          // 两条确定性成因，同一条出口：
          //   ① `terminal === 0`（`never-started`）——降并发不可能让一个从未启动的 suite 启动；
          //   ② `staticGate.red`（P4）——静态检查器失败与并发无关（即使某些文件已产终态）。
          // ⛔ 不吞真恢复（负控制）：`terminal > 0 && missing > 0` 且静态门不红 ⇒ 照常进梯。
          const zeroTerminal = incompleteMarker.terminal === 0;
          if (zeroTerminal || staticGate.red) {
            const neverStarted = `suite never started (0/${incompleteMarker.planned ?? "?"} files)`;
            // 静态门红优先点名 checker（AC3）；`terminal>0` 时没有「never started」可言，只留静态判词。
            const causeReason = zeroTerminal
              ? staticGate.red ? `${neverStarted} — ${staticGateReason(staticGate)}` : neverStarted
              : staticGateReason(staticGate);
            const next = staticGate.red
              ? staticGateNextStep(staticGate, suiteLogFile)
              : `${neverStarted} — the round produced no terminal file at all, so this is a deterministic ` +
                `cause and lowering the suite concurrency cannot change it; needs a code/config fix, ` +
                `see plugin/scripts/full-suite-runner.ts`;
            // 结构化字段原样带上 runner 写进 marker 的 `planned` / `terminal` / `missing`（⛔ 不补写第二份
            // 读数、⛔ 不改 `SUITE_LOG_INCOMPLETE_PREFIX` 的格式）。
            traceSuiteEvent("suite-never-started", {
              exit: sr.exitCode, wall_ms: 0, ok: false,
              reason: causeReason,
              planned: incompleteMarker.planned, terminal: incompleteMarker.terminal,
              missing: incompleteMarker.missing, oomKill: incompleteMarker.oomKill,
              ...(staticGate.red
                ? {
                    staticCheck: true,
                    failedCheckers: staticGate.failedCheckers,
                    tests: staticGate.tests ?? 0,
                  }
                : {}),
            });
            return failSuite(`${causeReason} — ${next}`, sr.exitCode);
          }

          // ── AC10/AC11/AC12/AC13：完整的、更低并发的【恢复重跑】─────────────────────────────────
          // ⛔ 不是点名失败文件的重跑（那正是 AC3/AC8 禁止的洗白通道：隔离重跑移除了造成 OOM 的并发
          //    本身），⛔ 也不是基线 A/B（A/B 比对的是**真实失败签名**，而一条被杀死/从没跑过的文件根本
          //    没有签名——拿它当红点去比对，就是本任务要消灭的 3b 违规，只是上移了一层）。
          // 恢复轮跑的是【同一条 suite 命令】的**完整计划清单**，只是并发降到更低的一档；它用**自己的**
          // 读数独立定论（AC11），⛔ 不继承原轮的任何结论。
          const originalPlan = extractSuitePlanMarker(suiteLogText);
          const originalConcurrency = originalPlan?.laneCount ?? null;
          const steps = recoveryConcurrencySteps(originalConcurrency);
          // AC13(b) 的分母：原轮**跑过且通过**的文件（⛔ 原轮没产出终态行的文件不在集合里——它们是
          // 「缺值」，硬规则 6，⛔ 不得当作「通过」）。用 runner 的同一份 `__PERFILE__` 解析。
          const originalPassed = passedFileSet(suiteLogText.split("\n"), worktree);
          const origFailedReading = readFailedTestFiles(suiteLogText, worktree);
          const originalRedFiles = new Set(origFailedReading.evaluated ? origFailedReading.files : []);

          if (steps.length === 0) {
            // AC13(a) — 梯子上没有低于**原轮并发**的档：已经到/低于地板 ⇒ 阻塞 + 具名下一步，
            // ⛔ 绝不用同一组参数重试（这正是 AC13 要禁止的无限循环）。
            // AC2/AC4 — 真因是静态检查时，判词⛔ 不得只说「floor concurrency」（那会把 worker 引向并发
            // 调参）；点名失败的 checker 就是下一步。
            const next = staticGate.red
              ? staticGateNextStep(staticGate, suiteLogFile)
              : `recovery exhausted at floor concurrency ${suiteRecoveryFloor()} — the round's own concurrency ` +
                `(${originalConcurrency ?? "unknown"}) leaves no lower declared rung; needs a code/config fix, ` +
                `see plugin/scripts/full-suite-runner.ts`;
            traceSuiteEvent("suite-recovery-exhausted", {
              exit: 0, wall_ms: 0, ok: false, reason: next,
              originalConcurrency, ladder: [...SUITE_RECOVERY_CONCURRENCY_LADDER],
              ...(staticGate.red
                ? { staticCheck: true, failedCheckers: staticGate.failedCheckers, tests: staticGate.tests ?? 0 }
                : {}),
            });
            return failSuite(`${reason} — ${next}`, sr.exitCode);
          }

          let certifiedRun: SuiteRunResult | null = null;
          let certifiedPlan: SuitePlanReading | null = null;
          let exemptReading: BaselineEquivalenceReading | null = null;
          let blockedNextStep: string | null = null;
          /** 被认证那一档**自己的**日志文本。⛔ 不能直接用循环体内的 `recLog`——它声明在
           *  `for (const n of steps)` 块内，循环外引用会抛 ReferenceError（被 step 的 catch 吞成
           *  `step=exception reason=recLog is not defined`）。认证点只有两处（干净轮 / baseline-equivalent +
           *  Touches clean），都在循环体内、`recLog` 可见，所以在那里赋值、在这里声明。 */
          let certifiedRecoveryLogText: string | null = null;
          /** 最近一档**没跑**（被 runner 拒绝）的读数：整条梯子都没认证时，判词要指名「被哪条闸拒的」，
           *  ⛔ 不能回落成 `needs a code fix`（那正是本任务要消灭的误指，见 classifyRecoveryRound 注释）。 */
          let refusedSeen: { line: string; branch: string | null; concurrency: number } | null = null;
          for (const n of steps) {
            // 本档**自己的**日志路径：必须在本档 argv 之前定下来——它同时是 (a) runner argv 里
            // `--log-file` 的目标（结构化的 SUITE-PLAN/SUITE-INCOMPLETE/__PERFILE__ 落点）与 (b) 下面
            // `spawnSuiteAndWait` 的 stdout tee / 静默看门狗 mtime 的观察对象 / (c) `classifyRecoveryRound`
            // 的读取对象。三者是**同一个路径**是 AC2 的结构不变式（⛔ 不是「约定两份文件内容刚好一样」）。
            const recLogFile = path.join(root, ".quay", suiteLogFileName(task, runId, `recovery-${n}-${newSuiteLogAttemptSuffix()}`));
            const recArgv = recoverySuiteCommand(suiteCmd, n, recLogFile);
            if (recArgv === null) {
              // 这条 suite 命令没有已知的并发旋钮（而且结构上也写不出 SUITE-INCOMPLETE 标记）⇒ 记一个
              // **独立的**下一档 token，⛔ 不伪造「已降档」（硬规则 3b：降不了档必须与降了档可区分）。
              blockedNextStep =
                `recovery unsupported for this suite entry (no --lane-count control): ${suiteCmd[0] ?? "?"}; ` +
                `needs a code/config fix, see plugin/scripts/worker-fan-in.ts`;
              traceSuiteEvent("suite-recovery-unsupported", { exit: 0, wall_ms: 0, ok: false, reason: blockedNextStep, originalConcurrency });
              break;
            }
            const recT0 = Date.now();
            const rec = await spawnSuiteAndWait({ slotBase, slotLib, suiteCommand: recArgv, logFile: recLogFile, silenceMs: opts.silenceMs });
            // 读到的是**本档自己**那份（argv 的 `--log-file` 与这里的 `recLogFile` 是同一个路径）。⛔ 空/读不出
            // 仍然判「无结论」（硬规则 3b 的另一个方向：真正读不到绝不能被判成「读到了」）——修的是
            // 「明明写进了一份真实日志、却被读到另一份空文件」那一半，⛔ 不是把空文件当合格。
            let recLog = "";
            try { recLog = fs.readFileSync(recLogFile, "utf8"); } catch { /* 日志读不出 ⇒ 下面判「无结论」 */ }
            const recWall = Date.now() - recT0;
            // AC12 的**形状**闸：五分形态里只有 `complete-red` 带 `failures`；一条 OOM / missing 记录落进
            // `incomplete` 变体、一条「没跑」记录落进 `not-run` 变体，**结构上都没有签名字段**
            //（⛔ 不靠一句「约定」），所以下面那台比较器根本拿不到它们。
            const reading = classifyRecoveryRound(rec, recLog, n, worktree);

            if (reading.kind === "no-conclusion") {
              // 恢复轮**自己也没有结论**（看门狗 SIGKILL 整组 / 没起来 / 日志 0 字节）⇒ ⛔ 不认证
              //（硬规则 3b：读不懂 ≠ 合格）。仍在有界梯子内 ⇒ 降到下一档（AC13）。
              traceSuiteEvent("suite-recovery", {
                exit: reading.run.exitCode, wall_ms: recWall, ok: false, concurrency: n, outcome: reading.run.outcome,
                reason: `recovery round had no conclusion (${reading.reason}) — stepping down`,
              });
              continue;
            }
            if (reading.kind === "not-run") {
              // gap-meta-classifyrecoveryround — 本档被 runner 的一条「未跑就返回」分支拒绝（实测：
              // `resource-gate-wait`）⇒ **一个测试也没执行**。⛔ 不认证（没跑当绿）、⛔ 不进 A/B
              //（没有失败签名可比 —— 拿它比对就是把 3b 违规上移一层）。与主路径
              // `failSuite('suite NOT run (refused) …')` 同形：这是一个**重试即可**的阻塞，⛔ 不是代码缺陷。
              // 记下来，供「整条梯子都没认证」时的判词指名被哪条闸拒的（⛔ 不回落成「needs a code fix」）。
              refusedSeen = { line: reading.refusal.line, branch: reading.refusal.branch, concurrency: n };
              traceSuiteEvent("suite-recovery", {
                exit: reading.run.exitCode, wall_ms: recWall, ok: false, concurrency: n, outcome: reading.run.outcome,
                refused: true, branch: reading.refusal.branch, refusal: reading.refusal.line,
                reason:
                  `recovery round NOT run (refused: ${reading.refusal.branch ?? "unknown-branch"}) — ` +
                  `no test was executed by this round; stepping down`,
              });
              continue;
            }
            if (reading.kind === "incomplete") {
              // 降档后**还是**没跑全 / 又被 OOM 杀 ⇒ 继续降到下一档（AC11：要么继续降、要么耗尽边界）。
              // AC4 — 本轮**自己**的日志若也是静态门红，名字取它自己的；否则沿用原轮的读数（真因在原轮）。
              // ⛔ 两轮都读不出名字时如实说「读不出」，⛔ 不拼空清单（硬规则 3b/6）。
              const m = reading.marker;
              const recStatic = readStaticGateFailure(recLog);
              const gate = recStatic.red ? recStatic : staticGate;
              traceSuiteEvent("suite-recovery", {
                exit: reading.run.exitCode, wall_ms: recWall, ok: false, concurrency: n,
                reason: gate.red ? `${m.reason} — ${staticGateReason(gate)}` : m.reason,
                planned: m.planned, terminal: m.terminal,
                missing: m.missing, oomKill: m.oomKill, files: m.files.slice(0, 40),
                ...(gate.red
                  ? { staticCheck: true, failedCheckers: gate.failedCheckers, tests: gate.tests ?? 0 }
                  : {}),
              });
              continue;
            }
            if (reading.kind === "never-started") {
              // gap-suite-incomplete-zero-terminal-not-recovery — **这一档**自己一个终态文件都没有
              // （`terminal === 0`）⇒ 它没跑起来，⛔ 不认证、⛔ 不进 A/B（没有失败签名可比）。
              // ⛔ 与 `incomplete` 判词分开（硬规则 3b）：这里说「never started」，而非「又没跑全」。
              // 若这一档的真因是确定性静态门，则降并发结构上不可能改变它 ⇒ 直接具名阻塞，⛔ 不白跑后续档。
              const m = reading.marker;
              const recStatic = readStaticGateFailure(recLog);
              const nvReason = `suite never started (0/${m.planned ?? "?"} files)`;
              traceSuiteEvent("suite-recovery", {
                exit: reading.run.exitCode, wall_ms: recWall, ok: false, concurrency: n,
                neverStarted: true,
                reason: recStatic.red ? `${nvReason} — ${staticGateReason(recStatic)}` : `${nvReason} — stepping down`,
                planned: m.planned, terminal: m.terminal, missing: m.missing, oomKill: m.oomKill,
                ...(recStatic.red
                  ? { staticCheck: true, failedCheckers: recStatic.failedCheckers, tests: recStatic.tests ?? 0 }
                  : {}),
              });
              if (recStatic.red) {
                blockedNextStep = staticGateNextStep(recStatic, recLogFile);
                break;
              }
              continue;
            }
            if (reading.kind === "certified") {
              // AC11 — 干净的一轮：无 incomplete 标记（missing==0）、独立退出 0 ⇒ **认证**；记的是它
              // **自己的** planned/terminal/oomKill 读数（⛔ 不是原轮的）。
              certifiedRun = reading.run;
              certifiedPlan = reading.plan;
              certifiedRecoveryLogText = recLog.length > 0 ? recLog : null;
              traceSuiteEvent("suite-recovery-certified", {
                exit: 0, wall_ms: recWall, ok: true, concurrency: n,
                reason: `recovery round complete at concurrency ${n} (${steps.indexOf(n) + 1}/${steps.length}) — landing on ITS OWN verdict`,
                planned: reading.plan?.planned ?? null, terminal: reading.plan?.terminal ?? null,
                missing: reading.plan?.missing ?? null, oomKill: reading.plan?.oomKill ?? null,
                completeness: reading.plan?.completeness ?? null,
              });
              break;
            }
            // ── 恢复轮**完整跑完、但真红**（不是 OOM、不是 missing）⇒ AC13(b) / AC12 两条出口 ────────
            const recFailed = reading.failures;
            const recRedFiles = recFailed.evaluated ? recFailed.files : [];
            const newRegressions = recRedFiles.filter((f) => originalPassed.has(f) && !originalRedFiles.has(f));
            if (newRegressions.length > 0) {
              // AC13(b) — 一个**原轮跑过且通过**的文件在更低并发下变红：真正的回归信号。⛔ 不再继续降档
              //（继续降就是用换参数掩盖新失败）。阻塞 + 具名下一步。
              blockedNextStep =
                `new regression at lower concurrency: ${newRegressions.slice(0, 20).join(",")} ` +
                `(passed at the original concurrency ${originalConcurrency ?? "unknown"}, fails at ${n}) — needs a code fix`;
              traceSuiteEvent("suite-recovery-new-regression", {
                exit: rec.exitCode, wall_ms: recWall, ok: false, concurrency: n,
                reason: blockedNextStep, files: newRegressions.slice(0, 40),
              });
              break;
            }
            // AC12 — 完整跑完的真红：**只在这一条路径上**走上既存 baseline-equivalence（⛔ 只喂真实签名）。
            const be = await runBaselineEquivalence(recLog, recFailed, deltaList);
            if (be !== null && be.verdict.kind === "exempt") {
              // AC12 — 「与 develop 基线等价」**本身不足以上床**：候选自己声明的 Touches 相关测试也必须
              // 干净。用**既存的** scoped 门命令再取一次真实读数（⛔ 不靠「本步之前已经跑过一次」这句
              // prose——那是个未被检验的断言）。
              let touchesClean = false;
              let touchesDetail = "";
              if (scopedRes.kind === "run") {
                const sg = await mechSh(scopedRes.argv, 600_000);
                touchesClean = sg.ok;
                touchesDetail = `scoped gate (${scopedRes.argv.join(" ")}) exit ${sg.status}`;
              } else {
                touchesDetail = `scoped gate not evaluable here (${scopedRes.kind})`;
              }
              traceSuiteEvent("suite-recovery-baseline-exempt", {
                exit: 0, wall_ms: Date.now() - recT0, ok: touchesClean, concurrency: n,
                reason: touchesClean
                  ? `recovery red set is verbatim-equal to the ${mergeTarget} baseline red set (${be.verdict.unchanged} red point(s)) AND the candidate's own Touches-relevant tests are clean — landing (no gate relaxed)`
                  : `recovery red set is baseline-equivalent but the candidate's own Touches-relevant tests are NOT clean — blocked`,
                taskFiles: recRedFiles.length, baselineFiles: be.verdict.unchanged, touchesDetail,
              });
              if (touchesClean) {
                certifiedRun = reading.run;
                certifiedPlan = reading.plan;
                exemptReading = be;
                certifiedRecoveryLogText = recLog.length > 0 ? recLog : null;
              } else {
                blockedNextStep = `recovery baseline-equivalent but the candidate's own Touches-relevant tests are not clean (${touchesDetail}) — needs a code fix`;
              }
              break;
            }
            // A/B 判不出等价（硬红 / 未评估）⇒ 维持硬红（既有语义逐字不变，⛔ 不打折）。
            blockedNextStep =
              be !== null && be.verdict.kind === "hard-red"
                ? `recovery red set is NOT a subset of the ${mergeTarget} baseline red set: added=${be.verdict.added.map((a) => a.file).join(",") || "-"} changed=${be.verdict.changed.map((c) => c.file).join(",") || "-"} — needs a code fix`
                : `recovery baseline-equivalence not evaluable at concurrency ${n} — needs a code fix`;
            break;
          }

          if (certifiedRun === null) {
            // gap-suite-refusal-counts-as-retryable-red — 整条恢复梯一档都没认证、且判词落在「被拒绝
            // （没跑）」那一条臂时，把同一条标记行落成结构化 refused 字段（与主路径 :4838 同一形状）。
            // ⛔ 只在 staticGate/blockedNextStep 都不优先时填：有真结论的轮次不是拒绝轮，不得被豁免。
            if (!staticGate.red && blockedNextStep === null && refusedSeen !== null) {
              refusedReading = { branch: refusedSeen.branch, line: refusedSeen.line };
            }
            const detail =
              // AC2/AC4 — 静态门红是**确定性**真因：整条梯子都在同一个静态闸上中止，判词必须点名 checker，
              // ⛔ 不得回落成「recovery exhausted at floor concurrency …」这类把 worker 引向**并发调参**的
              // 误指（降并发结构上不可能改变一条确定性的静态检查）。名字优先于任何档位结论——那些结论
              // 都建立在「恢复轮真的跑过测试」之上，而静态门中止时一个测试也没执行。
              staticGate.red
                ? staticGateNextStep(staticGate, suiteLogFile)
                // ⚠️ 括号不可省：`a ?? b ? c : d` 解析成 `(a ?? b) ? c : d`（`??` 优先级高于 `?:`）——
                //    省掉这对括号会让「有 blockedNextStep（真结论）」的每一轮都去求值 `refusedSeen`，
                //    而它此时恒为 null ⇒ 整条 fan-in 抛 TypeError（2026-11-06 本任务当场撞到，4 个既有测试红）。
                : (blockedNextStep ??
                  // gap-meta-classifyrecoveryround — 整条梯子一档都没认证、而至少一档是**被拒绝（没跑）**：
                  // 判词必须说「没跑」+ 被哪条闸拒的，⛔ 不得说 `needs a code fix`（实测代价：一次
                  // `resource-gate-wait` 过载拒绝被写成「baseline-equivalence not evaluable — needs a code fix」，
                  // 指向受害任务自己的代码）。⛔ 也不是 `no-conclusion`/`log-unreadable`：日志**读到了**，
                  // 它明确写着「本轮没跑」（硬规则 3b：明知没跑 ≠ 读不懂）。
                  (refusedSeen !== null
                    ? `recovery round NOT run (refused at concurrency ${refusedSeen.concurrency}) — ${refusedSeen.line}; ` +
                      `⛔ no test was executed by this round, so this is NOT evidence of a code defect ` +
                      `(branch=${refusedSeen.branch ?? "unknown"}, re-tick when the runner accepts; ` +
                      `see plugin/scripts/full-suite-runner.ts)`
                    // ⛔ 措辞不得只说「仍然 incomplete/OOM」：走到这里的每一档可能是**没结论**（看门狗杀 / 没起来 /
                    //    日志读不出），那与「跑了且 incomplete」不是同一件事（硬规则 3b）。说**没产出完整判词**对
                    //    两种成因都成立，且仍指到地板与下一步。
                    : `recovery exhausted at floor concurrency ${suiteRecoveryFloor()} — no declared rung produced a complete verdict ` +
                      `(${steps.join(",")}); needs a code/config fix, see plugin/scripts/full-suite-runner.ts`));
            traceSuiteEvent("suite-recovery-blocked", {
              exit: 0, wall_ms: 0, ok: false, reason: detail,
              originalConcurrency, steps: [...steps],
              refused: refusedSeen !== null,
              refusal: refusedSeen?.line ?? null,
              // AC3/AC4 — 静态门红的独立取值（名字 + 退出码 + 0 个终态文件），⛔ 与「并发耗尽」同形。
              ...(staticGate.red
                ? {
                    staticCheck: true,
                    failedCheckers: staticGate.failedCheckers,
                    tests: staticGate.tests ?? 0,
                    terminalFiles: incompleteMarker.terminal,
                  }
                : {}),
            });
            return failSuite(`${reason} — ${detail}`, sr.exitCode);
          }
          // 认证 ⇒ **落到下面的绿块**：本轮终态是「可继续」，而**被记录的轮次是恢复轮**（AC11）——把下游
          // （capture / verification-round 镜像 / suiteOutcome·pid·epoch）都指向它**自己的**读数，⛔ 不是
          // 原轮的。`certifiedPlan` 是它自己的完整性读数（AC11 的 planned/terminal/oomKill）。
          sr = certifiedRun;
          suiteOutcome = certifiedRun.outcome;
          suiteFinishedEpoch = Math.floor(new Date(certifiedRun.finishedAt).getTime() / 1000);
          suitePid = certifiedRun.pid;
          if (exemptReading !== null) baselineEquivalence = exemptReading;
          recoveredCertified = true;
          // gap-meta-extractnotevaluatedchecker — 被记录的轮次是恢复轮 ⇒ 它的日志才是本轮惰性守卫的
          // 来源（原轮是 incomplete 的，它的 NOT-EVALUATED 行不代表最终给出的结论那把 suite）。
          // 认证档的日志读不出 ⇒ null（未测量），⛔ 不回落成原轮的日志（那是另一轮的读数）。
          recordedSuiteLogText = certifiedRecoveryLogText;
          traceSuiteEvent("suite-recovery-accepted", {
            exit: 0, wall_ms: 0, ok: true,
            concurrency: certifiedPlan?.laneCount ?? null,
            planned: certifiedPlan?.planned ?? null, terminal: certifiedPlan?.terminal ?? null,
            missing: certifiedPlan?.missing ?? null, oomKill: certifiedPlan?.oomKill ?? null,
            reason: `landing on the recovery round's own complete verdict (original round stayed ${incompleteMarker.reason})`,
          });
        }
        if (!recoveredCertified) {
        // ── 本轮**无结论**（看门狗 SIGKILL 整组 / suite 从未起来）⇒ ⛔ 不进重跑、⛔ 不进 A/B ──────
        // gap-watchdog-killed-round-writes-no-verification-round-record + 本任务 AC6：被静默看门狗杀死的
        // 一轮**没有任何结论**（实测 2026-10-14 08:43 那轮：suite 从未跑完，wall 1156s），而旧控制流把
        // 「重跑 3 个点名文件全绿」当成结论、直接落到绿块落地——把一个从未跑完的套件洗成 green，正是本条
        // 要消灭的同形。判据的一半是**顺序**：`inconclusive` 必须在重跑**之前**算出（旧代码在重跑之后的
        // else 里算，所以永远轮不到它生效）。它们同样不进 A/B（日志不是一轮完整 suite 的失败集合）。
        const inconclusive = sr.hungByWatchdog || sr.spawnFailed === true;
        if (inconclusive) {
          recordDelegatedRound("red", sr.startedAt, sr.durationMs,
            sr.hungByWatchdog ? { force: true, notEvaluated: "watchdog-killed" }
              : { force: true, notEvaluated: "spawn-failed" });
          return failSuite(firstFailure || `suite ${sr.outcome}${sr.error ? `: ${sr.error}` : ""}`, sr.exitCode);
        }
        // ── 本轮内重跑（gap-fan-in-suite-red-no-in-round-rerun-of-red-files）──────────────────────────
        // 【先解析「日志点名了哪些失败测试文件」，再决定有没有重跑对象】——三态读数（evaluated:false =
        // 未评估，⛔ 不是一个空清单）。重跑在【同一把 fan-in 锁内、同一棵合并树上】跑（仍在 try 内 ⇒
        // finally 的 release 在它之后，锁的 release epoch 必 ≥ 重跑结束时刻）。
        // rerun-green ⇒ **不 return**，落到下面的绿块（本轮终态是绿；⛔ 不双写 round——红色轮次记录在
        // 重跑绿的情形下【不写】，因为本轮没有红的结论，红的证据在 rerun.files / 重跑日志里）。
        // ⚠️ 落到绿块后 `recordDelegatedRound("green", …)` 仍以【原 suite 日志】为轮次日志（该调用点
        // 不在本任务的 ## Touches 内，⛔ 不改它的签名）：第三方项目的这一轮会从那份红日志里解析出
        // fail>0 的计数。已知且有意——轮次【状态】是对的（本轮终态确实是绿），而计数描述的是本轮真正
        // 跑过的那次 suite；重跑的分母写在 outcome 的 rerun 字段里，⛔ 不在这里另造一套。
        failedTestFiles = readFailedTestFiles(suiteLogText, worktree);
        rerun = await runInRoundRerun(failedTestFiles);
        if (rerun.state === "rerun-green") {
          traceSuiteEvent("suite-rerun-green", {
            exit: 0, wall_ms: 0, ok: true,
            reason: `in-round rerun green on ${rerun.files.length} named file(s) — landing as green`,
            // AC6 — **点名的文件**必须落在**落地清理后仍存活**的载体上（proposal 的实测：attempt 日志被
            // pruneTaskSuiteLogs 删掉，只有计数进了 step trace，具体 3 个文件名事后不可恢复）。共享
            // `.quay/fan-in-step-trace.jsonl` 不在轮转范围内（轮转只删 `fan-in-suite-*.log`）⇒ 名字随
            // 这条事件永久留痕。runInRoundRerun 的 "rerun" 事件同样带上（两处同源，⛔ 不只改一边）。
            files: rerun.files.slice(0, 200),
          });
        } else {
        // gap-fanin-suite-gate-no-baseline-equivalent-exception —— 既存红等价 A/B 是**第三档出口**：
        // suite 真跑过且真红、且本轮内重跑仍红时，与 develop 基线树逐字比对失败签名集合；等价 ⇒ 放行
        // （落到下面的绿块，继续 typecheck/ff），不等价/读不懂 ⇒ 维持硬红。
        // ⛔ 「本轮无结论」形态已在上面 return（看门狗 SIGKILL 整组 / suite 从未起来）——它们**不进 A/B**
        //    （日志不是一轮完整 suite 的失败集合，拿它当「签名集合」去比对是本机制自己的 3b 违规）。
        baselineEquivalence = await runBaselineEquivalence(suiteLogText, failedTestFiles, deltaList);
        if (baselineEquivalence !== null && baselineEquivalence.verdict.kind === "exempt") {
          // 粒度差吸收掉的点必须**出现在人读的判词里**（⛔ 不让「文本没比」与「逐字相等」同形，硬规则 3b）：
          // 基线臂是窄重跑、不带 `__PERFILE_FAILURE__` sidecar ⇒ 文件级红点只有 task 臂有文本。
          const uncompared = baselineEquivalence.verdict.uncompared.length;
          traceSuiteEvent("baseline-red-exempt", {
            exit: 0, wall_ms: 0, ok: true,
            uncomparedText: uncompared,
            reason: `task red set is a subset of the ${mergeTarget} baseline red set (${baselineEquivalence.verdict.unchanged} red point(s) compared verbatim`
              + (uncompared > 0
                ? ` + ${uncompared} file-level red point(s) whose text the baseline rerun does not carry — matched at the test level, text NOT compared)`
                : `)`)
              + ` — landing as green (no gate relaxed: a new/changed red would have hard-failed)`,
          });
          // 落到下面的绿块（同 rerun-green 的形状：本轮终态是「可继续」，⛔ 不双写红色轮次记录）。
        } else {
        // gap-verification-round-bound-to-quay-shaped-suite-entry：第三方路径的红轮同样入账
        // （「跑了且红」必须与「没跑过」可分，硬规则 3b；与 full-suite-runner 的红绿皆入账契约一致）。
        // gap-watchdog-killed-round-writes-no-verification-round-record — `hung`（看门狗 SIGKILL 整组）
        // 与 `red`（跑了且红）【不是同一件事】，入账形态也不同：被看门狗杀的这一轮没有任何结论 ⇒ 走
        // NOT-EVALUATED 形状（evaluated:false + reason=watchdog-killed），且必须 force 写——预定的 writer
        // （full-suite-runner）就在被杀的那个进程组里，它写不成。
        // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC6 — 那两个
        // 「本轮无结论」形态现已在**上游**（重跑之前）单独 return，⛔ 到不了这里。保留这里的无参调用即
        // 改动前对**余下**那类红轮（真跑过、真红、A/B 判不出等价）的行为：[force=false] 时 runner 活着
        // 且已入账 ⇒ recordDelegatedRound 对 quay 形态直接早返回（⛔ 不双写 round）。
        recordDelegatedRound("red", sr.startedAt, sr.durationMs);
        // 既存红死锁的耐久载体（电路断路器 AC4 的输入）：**只有**在 A/B 判出「task 独有/文本变化」这类
        // 真被挡住的轮次才记——放行轮次不记（它落地了，不存在死锁）。best-effort，⛔ 不影响本轮判定。
        if (baselineEquivalence !== null && baselineEquivalence.verdict.kind === "hard-red") {
          appendBaselineRedRound(root, {
            task, signature: baselineEquivalence.verdict.signature, ts: Date.now(),
            blocked: [...baselineEquivalence.verdict.added.map((a) => a.file), ...baselineEquivalence.verdict.changed.map((c) => c.file)],
          });
        }
        // ⛔ `not-evaluated` **不得**往 reason 里加任何注记——本机制的不变式是「A/B 读不懂 ⇒ 逐字等于
        // 改动前的行为」（见本文件上方 runBaselineEquivalence 的非目标与 `worker-fan-in-baseline-red.test.mjs`
        // 的 fail-closed 夹具），而 `reason` 正是「改动前的行为」里最可见的那一面：一旦给它加尾巴，
        // 一个「本轮没跑过 A/B」的轮次在 needs-human 注记里就与改动前不可分辨（反而制造了新的同形）。
        // A/B 的未评估成因**已**由两条结构化载体留痕（`traceSuiteEvent("baseline-red", {reason})` 与
        // `mechanical_fan_in.baselineEquivalence.verdict.reason`）⇒ 信息不丢，⛔ 不需要污染人读的 reason。
        // gap-needs-human-note-missing-real-error-line 的既有负控制（s10 AC2：零输出 ⇒ reason 逐字
        // `suite red`）正是这条的守卫，本注释是它第二次生效。
        const baselineNote = baselineEquivalence !== null && baselineEquivalence.verdict.kind === "hard-red"
          ? ` [baseline A/B: HARD RED (${baselineEquivalence.verdict.reason}) — the task's red set is NOT a subset of the ${mergeTarget} baseline red set: added=${baselineEquivalence.verdict.added.map((a) => a.file).join(",") || "-"} changed=${baselineEquivalence.verdict.changed.map((c) => c.file).join(",") || "-"}]`
          : "";
        // gap-fan-in-static-check-failure-names-not-propagated AC1/AC2 — 静态门红时**每一条**红出口的判词
        // 都要点名 checker（硬规则 5b：成簇的写点一起改，⛔ 只改 suite-end 那一个）。这条出口走到的
        // 情形是「runner 没写 SUITE-INCOMPLETE 标记的静态门红」——firstFailure 只会是 `# fail 10`
        // 这类计数行，名字不补就仍然丢失。⛔ 非静态门红时逐字不变（负控制：s10 的 `suite red`）。
        const staticNote = staticGate.red ? ` [${staticGateReason(staticGate)}]` : "";
        return failSuite((firstFailure || `suite ${sr.outcome}${sr.error ? `: ${sr.error}` : ""}`) + staticNote + baselineNote, sr.exitCode);
        }
        }
        } // if (!recoveredCertified)
      }
      // ⚠️ `suite_exit: "0"` 在这里的语义与 rerun-green 相同：「本轮已获准落地」，⛔ 不是「全量套件绿」。
      //   两处（rerun-green / baseline-red-exempt）都如此——本轮的**真读数**在 outcome 的 rerun /
      //   baselineEquivalence 字段里。既存红放行额外落一个可审计标记（ff 闸的读者据此可区分）。
      writeSuiteCapture(suiteCapture, {
        full_suite_ran: "true", skip_reason: "", suite_exit: "0",
        suite_head: suiteHead, start_iso: sr.startedAt, end_iso: sr.finishedAt,
        ...(baselineEquivalence !== null && baselineEquivalence.verdict.kind === "exempt" ? { baseline_red_exempt: "true" } : {}),
      });
      // gap-verification-round-bound-to-quay-shaped-suite-entry：第三方路径的绿轮入账（红轮在 suite
      // 退出分支，见 recordDelegatedRound 定义处的说明）。
      recordDelegatedRound("green", sr.startedAt, sr.durationMs);
      // D7：把本轮 bucket suite 状态镜像到权威载体 full-suite-state.json（scope=worktree + taskId 区分
      // bucket-run 与 full-run，⛔ 不伪造 full-green；finishedAt 与 mfi.suiteFinishedEpoch 同源 ⇒ 不陈旧）。
      // ⛔ runId 用 perSuiteRunId（非过程 runId）——runner 已用 perSuiteRunId 写 full-suite-state，镜像
      // 必须同键，否则 AC1「state/load/记录三者同键」被镜像最后一写破坏（gap-mechanical-fan-in-per-suite-runid-unified）。
      // gap-meta-extractnotevaluatedchecker — 镜像必须把**本任务**惰性守卫这一维一起写下去，否则
      // meta-driver 的 `collectInertCheckers` 在镜像载体上恒为「未测量」（旧行为：字段缺失 → `[]`）。
      // 来源 = 被记录那一轮的日志（认证的恢复轮已把它替换成自己的）；日志读不出 ⇒ 不传（未测量，⛔ 不写 `[]`）。
      const mirrorReading = mirrorMechanicalFanInSuiteState({
        task, runId: perSuiteRunId, commit: suiteHead,
        startedAt: sr.startedAt, finishedAt: sr.finishedAt, durationMs: sr.durationMs,
        stateFile: suiteStateFile,
        ...(recordedSuiteLogText === null ? {} : { notEvaluatedCheckers: parseNotEvaluatedCheckers(recordedSuiteLogText) }),
      });
      // gap-meta-parsenotevaluatedcheckers — 上面这次写是 `full-suite-state.json` 的**最后一写**
      // （runner 先写自己的终态，镜像随后覆盖），所以「载体最后一维（notEvaluatedCheckers）在不在、
      // 为什么不在」此前**在生产上没有任何读数**：mirror 是 `void` + 空 catch（best-effort，姿态本身是
      // 对的），而唯一能看见它的地方是一个**事后**的字节比对。实测代价：一个缺维度的载体与「镜像按
      // 设计拒绝了写入」在读者侧同形，meta-driver 只能报 `cause:"dimension-missing"`，追因要回放整轮
      // （2026-11-07 那次实际是 fan-in 执行体加载的是主检出旧代码，载体因此缺维度——这一条从载体本身
      // 结构上看不出来）。⇒ 把镜像的**决定**（而不是它的内容）作为一条单发决策事件落进 step-trace，
      // 与 ac-precheck / suite-start / suite-end / suite-skip 同族（无 begin 的 end 事件，见本文件
      // appendFanInStepTrace 的时长通道注释）。
      // ⛔ 只加读数、不改写与不写的判定：best-effort 姿态、`shouldSkipMirrorWrite` 与「不覆盖更完整载体」
      // 三条一条不动（把 fail-open 改成 fail-closed 会红掉真实绿的 suite，见 mirrorMechanicalFanInSuiteState
      // 上方五点）。
      // ⛔ `ok` 恒为 true：它表示「这一决策步跑完了」，⛔ 不表示「这一维测到了」——后者是 `dimension`
      // 这个独立取值（硬规则 3b：两个问题不得共用一个布尔）。
      traceSuiteEvent("suite-mirror", {
        exit: 0, wall_ms: 0, ok: true,
        ...(mirrorReading.written
          ? { written: true, dimension: mirrorReading.dimension }
          : { written: false, cause: mirrorReading.cause }),
        // 载体是否带上这一维 = 「本轮是否有一次可读的 suite 日志 + 一次真正落盘的镜像写」的合取。
        // 读者据此把 meta-driver 的 `dimension-missing` 直接归因到本轮（而不用回放整轮日志）。
        dimensionOnCarrier: mirrorReading.written && mirrorReading.dimension === "measured",
      });
    } else {
      writeSuiteCapture(suiteCapture, { full_suite_ran: "false", skip_reason: reuseSkip ? "develop-advance-doc-only-reuse" : "doc-only-delta", suite_exit: "0", suite_head: suiteHead });
      traceSuiteEvent("suite-skip", { exit: 0, wall_ms: 0, ok: true, reason: reuseSkip ? "develop-advance-doc-only-reuse" : "doc-only-delta" });
    }

    // 8. land 前 anti-drift 重跑 + AC 完成闸 + flip done（先 flip 后 ff，人 2026-08-14 裁定）。
    a = await step("anti-drift-land", [...antiDrift, "--task", task, "--worktree", worktree, "--merge-target", mergeTarget], 120_000);
    if (!a.ok) return fail("anti-drift-land", a);
    a = await step("ac-gate", [...acGate, "--task", task, "--worktree", worktree], 60_000);
    if (!a.ok) return fail("ac-gate", a);
    // 8.5 翻转前后的【横切钩子】——注册式，本文件只调一次 runner，⛔ 不点名任何钩子。
    //     (gap-worker-fan-in-cross-cutting-hooks-not-covered-by-extension-point)
    //     WHY：GOAL-909 的 `WorkerPool` 扩展点开的是「结局处理」这一轴；读数与暗轴谓词不是结局处理
    //     的变体，而是**跨在 flip 两侧的主干步骤**，所以它们此前只能被直接写进本文件——`worker-post-909`
    //     窗口里 93.8% 的新增行就是这么来的。现在阶段顺序本身是注册数据（`worker-fan-in-hooks.ts`
    //     的 `PHASE_ORDER` + 有序步骤表），本处唯一的职责是：**遍历 pre-flip → flip → post-flip**。
    //     内置两条：`dark-axis`（pre，拒翻）/ `slice-readings-post`（post，FAIL-OPEN 观测）。
    //     ⛔ 新增第三条横切步骤 = 在 hooks 模块里一次 register，**本文件零改动**。
    const hookRun = await fanInHooks.runFanInHooks(
      {
        root, task, worktree, mergeTarget, runId,
        darkAxisTaskFile: opts.darkAxisTaskFile,
        // 内核 sibling 解析仍只此一处（`kernelSiblingArgv` 单一真相源，⛔ 钩子模块不重写 .ts/.js 回退）。
        spawnNodeSibling: (name: string) => ["node", ...kernelSiblingArgv(name)],
        traceStep: (s: string, phase: "begin" | "end", extra?: Record<string, unknown>) =>
          appendFanInStepTrace(root, task, runId, s, phase, extra ?? {}),
        trace,
        traceSuiteEvent,
      },
      async () => {
        const flipT0 = Date.now();
        const flipped = await flipTaskDone(worktree, task, mergeTarget, { root, cause: { runId } });
        trace({ step: "flip-done", exit: flipped.ok ? 0 : 1, wall_ms: Date.now() - flipT0, ok: flipped.ok, ...(flipped.ok ? {} : { reason: flipped.reason ?? "flip failed" }) });
        return flipped;
      },
    );
    // 钩子拒绝 = 拒翻（step 名即钩子名，与迁移前 `failClean("dark-axis", …)` 逐字同形）。
    if (!hookRun.ok) return failClean(hookRun.step ?? "fan-in-hooks", hookRun.reason ?? "fan-in hook refused the flip");

    // 8.9 【candidate 的 candidateSha + 验证记录】——锁外验证段的收尾，落地段的起点。
    //    candidateSha = 全部 pre-landing 检查 + suite + flip 之后的 worktree tip ⇒ 这个 SHA 就是被验过的
    //    那棵树。⛔ 必须在 flip 之后读：flip 在 worktree 里产生一个提交，读在 flip 之前 = 记录的
    //    candidateSha 与真正被验的树不是同一棵（AC：最终落地树必须与通过检查的树完全相同）。
    //    记录写失败 ⇒ red（fail-closed）：锁内闸要读这条记录来授权落地，写不出就没有可授权的对象
    //    （硬规则 3b：缺记录 ⛔ 不得读成「已验证」）。
    let candidateSha: string | null = null;
    let candidateSuiteHead: string | null = null;
    if (validatedCandidateMode) {
      const candTip = await mechSh(["git", "-C", worktree, "rev-parse", "HEAD"], 30_000);
      candidateSha = candTip.ok ? ((candTip.stdout || "").trim() || null) : null;
      if (candidateSha === null) {
        return failClean(
          "candidate-sha-unresolvable",
          `cannot read the candidate tip in ${worktree} after verification (git rev-parse HEAD: ${(candTip.stderr || "").trim() || `exit ${candTip.status}`})`,
        );
      }
      candidateSuiteHead = suiteHead || null;
      const rec = recordValidatedCandidate(candidateLedgerPath(root), {
        task,
        mergeTarget,
        baseSha: candidateBaseSha as string,
        candidateSha,
        suiteHead: candidateSuiteHead,
        worktree,
        runId,
      });
      trace({
        step: "validated-candidate", exit: rec.ok ? 0 : 1, wall_ms: 0, ok: rec.ok,
        baseSha: candidateBaseSha, candidateSha, suiteHead: candidateSuiteHead,
        ...(rec.ok ? {} : { reason: `candidate ledger write failed: ${rec.reason}` }),
      });
      if (!rec.ok) {
        return failClean("validated-candidate-record", `cannot record the validated candidate (${rec.reason}) — the lock-inside gate authorizes a landing from that record, so nothing may land without it`);
      }
    }

    // 8.95 【取落地锁】——锁外验证已经跑完，锁只为下面的 CAS + ref 快进而取（毫秒级）。
    if (validatedCandidateMode) {
      const acquireFailure = await acquireLandingLock();
      if (acquireFailure !== null) return acquireFailure;
    }

    // 9. ff（fan-in/ff-merge.ts 读 suite capture 证书 + L1 token 闸；成功 fall through，失败 red）。
    //    P2：⛔ 不再 shell-out 到 bash fan-in-ff-merge.sh —— 持锁段业务已 TS 模块化被 import。
    //    develop 目标：带 validatedCandidate ⇒ 锁内先 CAS（merge target 是否仍在 baseSha），只 ff 到
    //    candidateSha 这个**已验证对象**；stale ⇒ code 4（候选人作废、须重建+重验，⛔ 不复用旧验证）。
    const ffT0 = Date.now();
    appendFanInStepTrace(root, task, runId, "ff", "begin");
    const ffToken = randomUUID();
    // ⛔ specifier / 测试缝解析收在 loadFfMergeModule 一处——它在 step 6.9 已被调过一次（探针），本步是
    // 同一模块的第二个消费者（那次调用结果不缓存：两次 import 同一 specifier 由 ESM 缓存去重）。
    const { ffMerge: ffMergeFn } = await loadFfMergeModule(opts.ffMergeModule);
    // attemptKey = perSuiteRunId (mfi-<task>-<epoch>-<rand>, generated once per fan-in): the per-dispatch
    // identity for the ff retry counter. ⛔ NOT runId (wk-prod-<epoch>) — that is the driver-process
    // lifetime id, constant across dispatches, which latches a task's retry budget across independent
    // dispatches (gap-ff-retry-counter-runid-no-longer-per-dispatch).
    const ff = await ffMergeFn({
      task, root, mergeTarget, runId, attemptKey: perSuiteRunId, worktree, suiteCapture, suiteState: suiteStateFile,
      lockWaitSecs: 30, token: ffToken, scriptsDir,
      ...(validatedCandidateMode && candidateSha !== null
        ? { validatedCandidate: { baseSha: candidateBaseSha as string, candidateSha } }
        : {}),
    });
    const ffDurMs = Date.now() - ffT0;
    appendFanInStepTrace(root, task, runId, "ff", "end", { ok: ff.code === 0, durationMs: ffDurMs });
    trace({ step: "ff", exit: ff.code, wall_ms: ffDurMs, ok: ff.code === 0, ...(ff.code === 0 ? {} : { reason: (ff.stderr || ff.stdout || "").trim() || `exit ${ff.code}` }) });
    // code 4 = STALE CANDIDATE（独立取值，⛔ 不折叠进 ff 的 code 1 重试）：旧 candidate 的验证结果属于
    // 另一棵树，⛔ 不得复用；重试 = 从新 tip 重建 candidate 并重跑全部受影响/全量验证（下一次 fan-in
    // 天然如此：它重新 merge 新 tip、重跑 suite、重新记录 base/candidate）。worktree + 分支 + 台账记录
    // 全部保留（AC4：唯一的重试证据不得被静默清理）。
    if (ff.code === 4) {
      return failClean(
        "validated-candidate-stale",
        `${(ff.stderr || ff.stdout || "").trim() || "validated candidate is stale"}\n` +
        `candidate ${candidateSha} was verified on base ${candidateBaseSha}; ${mergeTarget} advanced before the CAS. ` +
        "The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite " +
        "(the next fan-in does this); the previous verification is NOT reusable.",
      );
    }
    if (ff.code !== 0) return fail("ff", { ok: false, status: ff.code, stdout: ff.stdout, stderr: ff.stderr, error: null });

    // 8.99 【释放准入许可】——ff 已成功，验证段结束：许可只罩「candidate-base → merge → 各闸 → suite →
    //     flip → CAS/ff」，⛔ 不再延伸到 doc 面双写与 worktree 清理（那两步不读 merge target 的 tip，
    //     也不跑 suite；继续持有只会让下一个排队者白等）。失败路径由 finally 的 releaseAdmission() 兜底
    //     （⛔ 不靠「每条 return 都记得释放」——那正是队列永久卡死的成因）。
    await releaseAdmission();

    // 9.3 状态双写（B2，SPEC-goal-branch-2026-10-03 §5 裁定⑪）：`done` = 已落到它的 mergeTarget。
    //     mergeTarget 非 develop（goal 分支）时，done 只落在 goal/<id>；而派发/晋升读 develop 上的
    //     tasks/*.md ⇒ 不双写则 develop 仍 ready ⇒ worktree 回收后任务被反复派发。ff 成功后经现有文档面
    //     写路径（主检出提交 + propagateDocBranchToDevelop）把同一个 done 也写到 develop。
    //     ⛔ 失败即 red（fail-closed，硬规则 3b）：状态没双写进 develop 就不能声称本轮落地完成——
    //     worktree 保留，下一轮 flipTaskDone 见 mergeTarget 已 done 而 skip、ff 幂等，只重试本步。
    //     ⛔ mergeTarget === "develop" 时【逐字不变】：本分支不进入，develop 目标下不产生额外文档面提交。
    if (mergeTarget !== "develop") {
      const docT0 = Date.now();
      const docSync = await syncDoneToDocFace(root, task);
      trace({
        step: "doc-face-done-sync", exit: docSync.ok ? 0 : 1, wall_ms: Date.now() - docT0, ok: docSync.ok,
        ...(docSync.ok ? {} : { reason: docSync.reason ?? "doc-face done sync failed" }),
      });
      if (!docSync.ok) return failClean("doc-face-done-sync", docSync.reason ?? "doc-face done sync failed");
    }

    // 9.4b 写 complete pass GateEvent（gap-mechanical-fan-in-writes-no-complete-gateevent AC2）：机械
    // fan-in 此前绕过 gate 引擎（runMechanicalFanIn/flipTaskDone 全文零 GateEvent），.quay/gate-events.jsonl
    // 里 complete 单路缺席——stale-ready-audit 的 bypassComplete 每轮报 9 条真阳性被当噪声。现在经既有
    // gate-event-store 补写（与 CLI/loop 同一载体，⛔ 不手搓 append）。best-effort：写失败不致命。
    const gateEventT0 = Date.now();
    const gateEvent = await appendCompleteGateEvent(root, task);
    trace({
      step: "append-complete-gate-event", exit: gateEvent.ok ? 0 : 1, wall_ms: Date.now() - gateEventT0,
      ok: gateEvent.ok, ...(gateEvent.ok ? {} : { reason: gateEvent.reason ?? "write failed" }),
    });

    // 9.5 清理 worktree + 删 task 分支（ff 成功之后）。
    // ⚠️ 这一段**不是**落地判据：修前注释写着「landing 判定会据残留 worktree 诚实判未落地」，而
    // harness 锁定的 worktree 上单 `--force` 必 exit 128 ⇒ 已 ff 落地、已 flip done 的轮次被判未落地
    // （5/5 生产实测）。现在落地只看 `landedSha` 的祖先关系，清理经共享叶子（先 unlock 再 remove），
    // 失败只落在本步的 trace（带逐字 stderr）上
    // —— gap-fan-in-cleanup-locked-worktree-falsifies-landed-round。
    const cleanupT0 = Date.now();
    const disposal = await disposeWorktreeAsync({ root, path: worktree, branch: `task/${task}`, timeoutMs: 60_000 });
    const cleanupOk = disposal.removed === true && disposal.branchDeleted === true;
    const cleanupWhy = disposal.removeStderr ?? disposal.branchStderr ?? disposal.reason ?? null;
    // 轮转：landed ⇒ 清掉该任务名下全部历史 suite attempt 日志（⛔ 长期 .quay/ 无限堆积孤儿
    // fan-in-suite-*.log；gap-fan-in-suite-log-same-runid-overwrite AC3）。best-effort，非 landing 判据。
    const prunedSuiteLogs = pruneTaskSuiteLogs(root, task);
    trace({
      step: "cleanup", exit: cleanupOk ? 0 : 1, wall_ms: Date.now() - cleanupT0, ok: cleanupOk,
      ...(cleanupOk
        ? (prunedSuiteLogs > 0 ? { reason: `pruned ${prunedSuiteLogs} suite attempt log(s)` } : {})
        : { reason: cleanupWhy ?? "worktree remove / branch delete best-effort (non-fatal)" }),
    });
  } catch (e) {
    return failClean("exception", (e as Error)?.message ?? String(e));
  } finally {
    const relT0 = Date.now();
    // 重跑用的隔离 home 是本轮临时的：无论成败都清掉（见 rerunEnv）。
    releaseRerunHome();
    // 准入许可兜底释放（幂等：成功路径已在 ff 之后显式释放 ⇒ 这里什么都不做）。任何 return 路径都必须
    // 走到它，否则队列里的下一个 fan-in 永远等下去——「靠每条 return 记得释放」在新增分支时必然漏。
    await releaseAdmission();
    await releaseLock();
    // 已获锁的失败结果：release 事件刚落盘，此刻读锁时间 = 本次尝试自己的区间（⛔ 早读无 release、
    // 晚读会被后续重试的区间张冠李戴——gap-mechanical-fan-in-red-lock-times-null）。
    // ⛔ 本进程【没取过锁】（develop 目标在 landing 之前就失败 / 取锁失败）⇒ 锁字段保持 null：那时去读
    // 台账会读到同一 (task, runId) 的**别的尝试**的区间，正是上面那条「张冠李戴」的形态。
    if (pendingRed !== null) {
      if (fanInLock !== null) {
        const lock = readFanInLockHold(root, task, runId);
        pendingRed.lockHoldSecs = lock.lockHoldSecs;
        pendingRed.lockAcquireEpoch = lock.lockAcquireEpoch;
        pendingRed.lockReleaseEpoch = lock.lockReleaseEpoch;
      } else {
        // 显式 null 而不是「缺键」：两者在 JSON 里不同形（硬规则 6——缺值 = 未查，⛔ 不得让读者靠
        // `undefined` 去猜「没持有过锁」）。
        pendingRed.lockHoldSecs = null;
        pendingRed.lockAcquireEpoch = null;
        pendingRed.lockReleaseEpoch = null;
      }
      // 仪器读数与锁时长同一时机填：探针在 step 6.9 跑，此刻的 `instruments` 就是本次尝试自己的读数；
      // 探针之前失败 ⇒ 仍是 null（未评估，⛔ 不伪造成「探过」）。
      // （注意：develop 目标下 step 6.9 在【锁外】——探针不必、也不应该被锁区间涵盖，见 4029 的协议说明。）
      pendingRed.instruments = instruments;
    }
    // 持锁后复核判出的 `landed-already` 同理：release 之后填本轮的锁区间（⛔ 它不走红路径的槽）。
    if (pendingLandedAlready !== null && fanInLock !== null) {
      const lock = readFanInLockHold(root, task, runId);
      pendingLandedAlready.lockHoldSecs = lock.lockHoldSecs;
      pendingLandedAlready.lockAcquireEpoch = lock.lockAcquireEpoch;
      pendingLandedAlready.lockReleaseEpoch = lock.lockReleaseEpoch;
    }
    trace({ step: "release-fan-in-lock", exit: 0, wall_ms: Date.now() - relT0, ok: true });
  }

  // 成功路径（try 未 return）：release 之后读锁持有时长 + 落地 sha。
  const landedSha = (await mechSh(["git", "-C", root, "rev-parse", mergeTarget], 30_000)).stdout.trim();
  const lock = readFanInLockHold(root, task, runId);
  return {
    outcome: "landed", verdict: null, step: null, reason: null,
    ...lock, suiteFinishedEpoch, suiteOutcome, suitePid, landedSha,
    // rerun-green 落地时四个取证读数随成功结果一起写（AC：这些字段在 suite 红【与】rerun-green 落地
    // 两种情形下都写）；普通绿落地 ⇒ failedTestFiles/rerun 保持 null（不适用，⛔ 不是「未评估」）。
    mergeTreeSha, developSha, failedTestFiles, rerun,
    // 既存红等价放行（baseline-red-exempt）落地时也带上 A/B 读数；其余落地路径为 null（不适用）。
    baselineEquivalence,
    suiteLog: null,
    fanInLog: path.basename(fanInLog),
    instruments,
  };
}

/**
 * 每任务新进程执行（gap-fan-in-token-gate-version-mismatch-self-lock AC1）：机械 fan-in 不在守护进程
 * in-process 跑（守护是主检出旧代码、但 fan-in 编排脚本从 worktree 加载 ⇒ 版本错位），改为每任务 spawn
 * 一个 fresh node 进程加载 worker-driver.ts --mechanical-fan-in。执行器（entry）锚在本 kernel 安装位置
 * （kernelSiblingArgv("worker-driver.ts") = resolveKernelSibling，与 driver 同版）——⛔ 不用 worktree 的、
 * 也⛔ 不锚在 opts.root/plugin/scripts（gap-plugin-root-resolution-remaining-callsites-round2：第三方
 * 项目无 plugin/scripts/）。（gap-fan-in-spawn-stale-worktree-executor-missing-argv：stale worktree 缺
 * 新 argv 如 --mechanical-fan-in ⇒ fresh 进程报 unknown argument ⇒ 无 JSON 输出 ⇒ parse-mechanical-fan-in
 * red）。fan-in 编排器本就是基础设施，应跟 driver 同版；任务 delta（含对 worker-driver.ts 自身的改动）
 * 由 suite step（worktree test.sh）验证，不因执行器用 kernel 版而丢。锁半（acquireFanInLock，ADR-034）
 * 与编排半（ff-merge.ts 模块）仍在 worktree 同源。结果经 stdout 单行 JSON 回传（--mechanical-fan-in
 * 只打一行 result JSON）；spawn 失败/输出不可解析 fail-closed 为 red（硬规则 3b：读不懂 ≠ 合格）。
 */
export async function spawnMechanicalFanIn(opts: MechanicalFanInOptions): Promise<MechanicalFanInResult> {
  const entry = kernelSiblingArgv("worker-driver.ts");
  const argv = [
    process.execPath, ...entry,
    "--mechanical-fan-in",
    "--task", opts.task,
    "--worktree", opts.worktree,
    "--root", opts.root,
    "--run-id", opts.runId,
    "--json",
  ];
  if (opts.mergeTarget) argv.push("--merge-target", opts.mergeTarget);
  const r = await runAsync(argv, { timeoutMs: Infinity, collectStderr: true });
  // MechanicalFanInResult 自 D5/D6/D7 起带 verdict 字段（outcome=red 时非 null）——spawn 失败 / 输出
  // 不可解析的 red 也须构造结构化 verdict（⛔ 缺字段 ⇒ typecheck 红；硬规则 3b 读不懂 ≠ 合格）。
  const red = (step: string, reason: string, exitCode: number | null = null): MechanicalFanInResult => ({
    outcome: "red",
    verdict: { step, verdict: "failed", exitCode, summary: reason, logFile: null },
    step, reason,
    lockHoldSecs: null, lockAcquireEpoch: null, lockReleaseEpoch: null,
    suiteFinishedEpoch: null, suiteOutcome: null, suitePid: null, landedSha: null,
    suiteLog: null,
    // spawn 未起/输出不可解析 ⇒ 探针从未跑过（未评估，⛔ 不是「探过且判不出」）。
    instruments: null,
    // suite 从未跑过（连 fan-in 进程都没起）⇒ 重跑不适用（`null`，⛔ 不是「未评估」）。
    mergeTreeSha: null, developSha: null, failedTestFiles: null, rerun: null,
  });
  if (r.status === null) {
    return red("spawn-mechanical-fan-in", r.error?.message ?? `fresh mechanical fan-in process failed: ${r.stderr || "no output"}`);
  }
  const lastJson = (r.stdout || "").split("\n").map((s) => s.trim()).filter(Boolean).pop();
  if (lastJson) {
    try {
      const parsed = JSON.parse(lastJson);
      // 词表 = MechanicalFanInOutcome（三态）；⛔ 不放宽成「任意字符串」——读不懂的输出必须落进
      // red("parse-mechanical-fan-in")，⛔ 不与合格同形（硬规则 3b）。
      if (parsed && typeof parsed === "object"
        && (parsed.outcome === "landed" || parsed.outcome === "landed-already" || parsed.outcome === "red")) {
        return parsed as MechanicalFanInResult;
      }
    } catch { /* fall through to red */ }
  }
  return red("parse-mechanical-fan-in", `unparseable fresh mechanical fan-in output: ${(r.stderr || r.stdout || "").trim() || `exit ${r.status}`}`, r.status);
}

/** gap-meta-parsenotevaluatedcheckers — {@link mirrorMechanicalFanInSuiteState} 的**决定**，三态
 *  （硬规则 3b：输出词表里必须有独立取值，否则「写了」「按设计没写」「写挂了」同形）。
 *
 *  为什么把 `void` 改成返回值：本函数是 `full-suite-state.json` 的**最后一写**，而它的 fail-open 姿态
 *  （不阻塞主执行，人 2026-08-30 裁定）让「载体最后一维在不在」在生产上**没有任何读数**——读者侧只能
 *  看到 `cause:"dimension-missing"`，无法区分「本轮镜像按设计保留了更完整的载体」与「本轮镜像写了一个
 *  缺维度的载体」与「本轮根本没走到镜像」。返回值只喂 trace，⛔ 不参与任何落盘判定：写与不写的条件表
 *  在函数体里一字未改，best-effort 也不变（调用方忽略返回值仍然编译、仍然安全）。 */
export type MirrorWriteReading =
  /** 落盘了。`dimension`：这一维是否随本轮一起写下去（measured = 测得零或逐名；unmeasured = 日志读不出）。 */
  | { written: true; dimension: "measured" | "unmeasured" }
  /** 没落盘，且成因具名（⛔ 不是「没有」）。 */
  | { written: false; cause: "build-error" | "in-flight" | "kept-richer-carrier" | "exception" };

/** gap-meta-extractnotevaluatedchecker — 从**本轮** suite 日志里逐行解析惰性守卫
 *  （`STATIC_CHECK_NOT_EVALUATED: <name>`，checker-cost-lib exit 3）。⛔ 不另造正则：复用
 *  `full-suite-runner.ts` 的 `extractNotEvaluatedChecker`（它与 runner 终态写者同一个解析器 ⇒ 镜像
 *  载体与 runner 载体对同一轮不会各说各话，硬规则 5b）。
 *
 *  三态由**调用方**表达：日志读得出 ⇒ 传返回值（空数组 = 本轮确实没有惰性守卫）；读不出 ⇒ ⛔ 不调用
 *  （传 undefined），不要用 `[]` 冒充「测得零」。 */
export function parseNotEvaluatedCheckers(logText: string): NotEvaluatedChecker[] {
  const out: NotEvaluatedChecker[] = [];
  if (typeof logText !== "string" || logText === "") return out;
  for (const line of logText.split("\n")) {
    const ne = extractNotEvaluatedChecker(line);
    if (ne) out.push(ne);
  }
  return out;
}

/** D7：机械 fan-in 的 bucket suite 绿后，把本轮 suite 状态镜像到权威载体 full-suite-state.json。
 *  ⛔ 不伪造 full-green：scope=worktree + taskId + runner=inner 区分 bucket-run（本任务的 --buckets 子集）
 *  与 full-run（scope=main + runner=outer 无 taskId）——读面据此可分辨「退休已修 suite 绿」≠「全量 suite 绿」。
 *  finishedAt 与 mfi.suiteFinishedEpoch 同源（同一 sr.finishedAt 派生）⇒ 载体不再 28h 陈旧（D7 AC3）。
 *  laneCount 取 defaultLaneCount()（nproc-derived 单一真相源，⛔ 非字面量——bucket suite 跑的是
 *  test.sh AC5 派生的真实 lane 数，不是 1 条）。
 *  best-effort：写失败 / 状态在飞（shouldSkipMirrorWrite）不致命——mfi 仍是这次 fan-in 的权威记录。
 *
 *  ⚠️ 本函数的 fail-open 姿态（`void` 返回 + `if (built.error) return` + 空 `catch` ⇒ 外部【无法从返回值
 *  区分「写了」与「没写」】）**正是硬规则 3b 的形状**（读不懂 ⇒ 沉默 ⇒ 与合格同形）。该姿态在这里【成立】，
 *  但成立的理由不在这几行里 —— ⛔ 下一个读到它的人【不要】把它「修」成 fail-closed：那个「修复」会红掉
 *  真实绿的 suite。以下五点缺一不可，缺任一条本姿态就退化为一个恒绿伪装：
 *
 *   （1）**沉默是有意的**：`void` 返回是设计，不是疏漏 —— 观测写不得阻塞主执行（人 2026-08-30 裁定）。
 *       `writeSuiteCapture` 的 fail-open 是同一条裁定的另一实例（见其上方注释）。
 *   （2）**谁在兜底**：`packages/quay/src/fan-in/ff-merge.ts` 的 `readGreenMirrorCommit`（capture 缺失时
 *       `suiteCertGate` 回退读本镜像）。消费者【不是信任本镜像，而是校验它】—— 镜像是回退源，不是证书本身。
 *   （3）**它的三个条件（逐条）**：`state === "green"` ∧ `taskId` 与本任务相等 ∧ `commit` 匹配
 *       `/^[0-9a-f]{40}$/i`。三者任一不满足 ⇒ 返回 `""`（缺值）⇒ `suiteCertGate` 拿不到 `suite_head`
 *       ⇒ 返回 `{ ok: false }`（**fail-closed**）。且即便拿到 commit，还要过祖先校验
 *       `git merge-base --is-ancestor suiteHead suiteTip`（同在 `suiteCertGate` 内）—— 非祖先同样拒。
 *       ⇒ 陈旧的 / 别的任务的 / full-run（无 taskId）的绿镜像都【不】能冒充本任务的证书。
 *       ⛔ 条件表以 `readGreenMirrorCommit` 为准，此处不另造一套条件（单源）。
 *   （4）**同一纪律的第二实例**：`plugin/scripts/worker-driver.ts` 的 `readPreviousGreenSuiteCommit` ——
 *       与上条同形（读的是同一个权威载体的同一份 shape），且它已自述其第三态：「取不到 / 非本任务 /
 *       非 green / commit 非法（非 40-hex）⇒ `null`（缺值 = 未查，⛔ 不是「可复用」）」（硬规则 3b）。
 *       两个消费者的条件表是同一张 —— 此处【指向它】，不复制。
 *   （5）**可证伪的反例（硬规则 4 推论四）**：**若** `readGreenMirrorCommit` 只查 `state === "green"` 而
 *       【不查 `taskId`】，**则**上一个任务（或任一别的任务）留下的绿镜像会伪装成本任务的证书，ff 闸据此
 *       放行一个本任务【从未跑过】的 suite ⇒ 本函数的沉默就从「有下游垫背」退化为「恒绿伪装」。
 *       该反例的对照读数在 `plugin/test/fan-in-ff-merge.test.mjs`：同一 fixture 只改 `taskId`
 *       （别的任务 ⇒ exit 2；本任务 ⇒ ff 生效），两条读数相反 —— 这就是本姿态可检验性的来源。 */
export function mirrorMechanicalFanInSuiteState(opts: {
  task: string;
  runId: string;
  commit: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  stateFile: string;
  /** 本轮 suite 日志里的惰性守卫（`STATIC_CHECK_NOT_EVALUATED:`，由 `parseNotEvaluatedCheckers`
   *  从同一份日志解析）。**三态**（gap-meta-extractnotevaluatedchecker）：
   *    `[]`          — 日志读到了、本轮一个惰性守卫都没有（**测得零**）；
   *    `[{name,…}]`  — 逐名（测得非零）；
   *    `undefined`   — 日志读不出 ⇒ **未测量**，载体里该字段缺席（⛔ 不写 `[]` 冒充「测得零」）。
   *  ⛔ 缺省不是 `[]`：把「没测到」写成「测到零」正是本任务要消灭的同形。 */
  notEvaluatedCheckers?: NotEvaluatedChecker[];
}): MirrorWriteReading {
  try {
    const built = buildMirrorState({
      state: "green", startedAt: opts.startedAt, finishedAt: opts.finishedAt,
      durationMs: opts.durationMs, laneCount: defaultLaneCount(), commit: opts.commit,
      taskId: opts.task, runId: opts.runId, runner: "inner", scope: "worktree",
      ...(opts.notEvaluatedCheckers === undefined ? {} : { notEvaluatedCheckers: opts.notEvaluatedCheckers }),
    });
    if (built.error) return { written: false, cause: "build-error" };
    const current = readCurrentState(opts.stateFile);
    if (shouldSkipMirrorWrite(current)) return { written: false, cause: "in-flight" };
    // gap-meta-extractnotevaluatedchecker — 本轮**读不出**本任务的惰性守卫（未测量）而盘上载体
    // 已经带着这一维（runner 自己写的完整终态）⇒ 跳过这次覆盖。⛔ 不用一个缺维度的记录去顶掉
    // 一个维度完整的记录——那正是缺陷的另一半（「镜像把 runner 已经测过的完整载体覆盖成缺维度载体」）。
    if (opts.notEvaluatedCheckers === undefined &&
        current && Array.isArray((current as { notEvaluatedCheckers?: unknown }).notEvaluatedCheckers)) {
      return { written: false, cause: "kept-richer-carrier" };
    }
    writeMirrorState(opts.stateFile, built.state);
    return { written: true, dimension: opts.notEvaluatedCheckers === undefined ? "unmeasured" : "measured" };
  } catch {
    // best-effort：镜像写失败 ≠ fan-in 失败（mfi 仍是权威）。⛔ 但**不是沉默**：异常作为独立取值
    // 返回给调用方（trace 落痕），与「写了」「按设计没写」三者互不同形（硬规则 3b）。
    return { written: false, cause: "exception" };
  }
}

// ── goal→develop 最终 fan-in 的执行侧（SPEC-goal-branch-2026-10-03 §4.7，裁定⑭⑲⑳）────────────────
//
// 执行者是 worker-driver（task 落地机制的所有者，DIR-131）——⛔ 不是 goal-driver。人在终端里跑
// `quay goal merge` 只【记录请求】（Core `packages/quay/src/goal-merge.ts`）；本函数是每轮把仍
// 「待执行」的请求真正并入 develop 的那一半。
//
// 与 `runMechanicalFanIn` 的关系：**同一套机械（锁 → merge → 验证 → ff），源分支参数化**。
//   · 持锁顺序固定「goal 锁 → develop 锁」（§4.6，避免死锁）。
//   · 临时 worktree 检出 develop（detached），`git merge --no-ff goal/<id>` 造【一个】合并提交
//     （裁定⑲）——develop 本身仍只做 ff，故「develop 上每个提交都是被验证过的树」不变。
//   · 验证（typecheck / scoped 门 / 全量 suite）跑在临时 worktree 上；绿 ⇒ 用 ff-merge 的【源参数】
//     （gap-goal-branch-ff-merge-source-param 的 `sourceRef`）把 develop ff 到该合并提交，删 goal 分支。
//   · 红或冲突 ⇒ 不动任何 ref，释放锁，写 `goal-merge-result`（`tipSha` = **本次实际执行的**
//     `goal/<id>` tip，见函数内的 IDENTITY 段）；请求仍「待执行」——重试由 `pendingGoalMerges`（Core）
//     按「实际 tip + 失败签名」的连续计数派生（同签名、同一棵树连续达上限即停），⛔ 本函数不存状态。

/** goal→develop 并入写进共享步骤 trace 载体时的**判别键**取值（`kind` 字段，随每条 begin/end 落盘）。
 *
 *  为什么必须有它（本任务 gap-goal-merge-execution-writes-no-step-trace）：并入与任务 fan-in 共用同一份
 *  `.quay/fan-in-step-trace.jsonl`，而该载体的既有读者隐含假定「一条记录 = 一次 task fan-in 的一步」。
 *  `task` 字段放的是 GOAL id（⛔ 不是 task id）——以 `task` 为键聚合的读者若不看 `kind`，会把 goal 当成
 *  一个任务；`kind:"goal-merge"` 让这种聚合**可判别**（硬规则 3：枚举，不布尔）。
 *  ⛔ 不写成「goal 条目不进这个载体」——并入的步骤时长正是本任务要读的量，分开写 = 又造一个读者看不见的
 *  分载体（P5 writer-split 的字面实例）。 */
export const GOAL_MERGE_TRACE_KIND = "goal-merge";

/** 「这条冲突路径是一条 goal 记录吗」——并入能否机械处置的**唯一**判据（`goals/<file>.md`，一层、
 *  `.md` 结尾）。导出给用例：正臂（goal 记录）/ 负臂（`goals/` 下的子目录、非 md、代码路径）都要被
 *  直接测到，⛔ 只从并入的结局反推。 */
export function isGoalRecordConflictPath(relPath: string): boolean {
  if (!relPath.startsWith("goals/") || !relPath.endsWith(".md")) return false;
  const rest = relPath.slice("goals/".length);
  return rest.length > ".md".length && !rest.includes("/");
}

/** 写一条 `goal-merge-result` GateEvent（§4.7 裁定⑫：worker-driver 把结果写成 goal 侧可读的事件，
 *  由现有 gap-filing 立「有请求 ∧ 最近一次执行红」的 gap——⛔ 事件里不含任何 fan-in 载体路径，
 *  以过 `goal-driver-task-boundary-check.ts`）。与 appendCompleteGateEvent 同款动态 import（shipped
 *  bundle 由 coreSrcAliasPlugin 内联）。best-effort：写失败返回 {ok:false}，不抛。 */
export async function appendGoalMergeResultEvent(
  root: string,
  goalId: string,
  payload: Record<string, unknown>,
  actor = "quay-driver",
): Promise<{ ok: boolean; reason: string | null }> {
  try {
    const { appendGateEvent } = await import(
      "../../packages/quay/src/gate/gate-event-store.ts"
    ) as { appendGateEvent: (logPath: string, event: unknown) => void };
    appendGateEvent(path.join(root, ".quay", "gate-events.jsonl"), {
      id: randomUUID(),
      item_id: goalId,
      pipeline_id: goalId,
      gate: GOAL_MERGE_RESULT_GATE,
      actor,
      verdict: payload.outcome === "landed" ? "pass" : "fail",
      timestamp: new Date().toISOString(),
      payload,
    });
    return { ok: true, reason: null };
  } catch (e) {
    return { ok: false, reason: (e as Error)?.message ?? String(e) };
  }
}

// ── goal-branch-unmerged gap filing（SPEC §4.7 裁定⑫）────────────────────────────────────────────
//
// `runGoalMergeFanIn` 只写 `goal-merge-result` 红事件；这半边才消掉死锁：对每个「最近一次执行红 ∧
// 分支仍在 ∧ 非 develop 祖先」的 goal 立【一条】gap 任务，去重身份 = `kind: goal-branch-unmerged` +
// GOAL id。任务的 `goal_ac` 指向该 goal 的某个 AC ⇒ §4.3 把修复解析回 goal 分支；tip 前进后
// `pendingGoalMerges` 自动重试并入，并入成功后 `stalledGoalMerges` 不再报告该 goal，立案自然停止。
//
// ⛔ 选的是 SPEC §4.7 给的「worker-driver 侧立案」一臂（另一臂是写事件给 goal-driver 立案）——
// 不再为这条形态跨 goal-driver 的 task 边界。

/** gap 任务的去重 kind 字面量（单一真相源：写侧与查重侧同取本常量，⛔ 不在测试里重打一份）。 */
export const GOAL_UNMERGED_GAP_KIND = "goal-branch-unmerged";

export interface GoalBranchGapFilingResult {
  goalId: string;
  /** true = 本次调用【新立】了一条 gap 任务；false = 已有任务认领（去重命中）。 */
  filed: boolean;
  taskId: string | null;
  reason: string;
}

/** 读一个任务文件的 frontmatter（YAML）。读不到 / 无 fence / 解析失败 ⇒ null（缺值 = 未查，硬规则 6）。 */
function goalGapTaskFrontmatter(root: string, file: string): Record<string, unknown> | null {
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(root, "tasks", file), "utf8");
  } catch {
    return null;
  }
  const split = splitTaskFile(raw);
  if (!split) return null;
  try {
    return (parseYaml(split.frontmatterRaw) ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** gap 任务的「已退役」状态：这两态的任务已经不在任何人的待办里，**不构成一个活载体**。
 *
 *  ⛔ 去重判据必须是【活载体】而不是【文件存在】——gap-meta-findgoalbranchunmergedtask：
 *  立案的停止条件是**分支真的并入**（见上「并入成功后 `stalledGoalMerges` 不再报告该 goal」），
 *  不是「那条 gap 任务的 status 变成 done」。把 done 也算成「已立案」会让「done 但分支没并入」
 *  这个状态**永久堵死**该 goal 的再次立案：没有活载体，却每轮都答 `already filed as <done-task>`。
 *  `needs-human` **不在此列**：它是一个活载体（有人在等，问题的处置权在它手上）。 */
const GOAL_GAP_RETIRED_STATUSES: ReadonlySet<string> = new Set(["done", "superseded"]);

/** 该 goal 是否已有**活的**带 `kind: goal-branch-unmerged` 身份的任务。identity = kind + GOAL id；
 *  `goal_ac` 命中本 goal 的 AC 集也视为同一（兼容 `extra.goal` 缺失的旧立案）。
 *
 *  两条识别臂**都**过状态闸：只闸一条的话，另一条仍会把刚退役的任务认成活载体（本仓现成实例：
 *  `gap-goal-branch-unmerged-goal-927` 同时命中 extra.goal 与 goal_ac 两臂）。
 *  导出给用例直接正负两臂测（⛔ 不从立案结局反推）。 */
export function findGoalBranchUnmergedTask(root: string, goalId: string, acIds: string[]): string | null {
  let files: string[];
  try {
    files = fs.readdirSync(path.join(root, "tasks"));
  } catch {
    return null;
  }
  for (const f of files) {
    if (!f.endsWith(".md")) continue;
    const fm = goalGapTaskFrontmatter(root, f);
    if (!fm) continue;
    const extra = fm.extra && typeof fm.extra === "object" && !Array.isArray(fm.extra)
      ? (fm.extra as Record<string, unknown>)
      : {};
    if (extra.kind !== GOAL_UNMERGED_GAP_KIND) continue;
    const status = typeof fm.status === "string" ? fm.status : null;
    if (status !== null && GOAL_GAP_RETIRED_STATUSES.has(status)) continue;
    if (extra.goal === goalId) return typeof fm.id === "string" ? fm.id : f.replace(/\.md$/, "");
    const goalAc = typeof fm.goal_ac === "string" ? fm.goal_ac : null;
    if (goalAc !== null && acIds.includes(goalAc)) return typeof fm.id === "string" ? fm.id : f.replace(/\.md$/, "");
  }
  return null;
}

/** 新立案要用的任务 id：规范 id 若**已被占用**（典型是被一条已退役的旧 gap 占着），往后取第一个空闲的。
 *
 *  ⛔ 为什么必须换 id 而不是原地 upsert：`store.write` 是不带 status 的整任务替换，写一条 `done`
 *  任务只会把它的 body 换掉、status 仍是 `done` ⇒ 派发永远看不见这条「新载载体」，
 *  下一轮又判「没有活载体」再写一次 = 每轮静默重写一条无人会做的任务（与「没立案」同形）。
 *  取「文件 id 是否已被占用」而不是「是否同 kind」：任何占着这个 id 的任务都会让 upsert 打到它身上。
 *
 *  读法是**一次目录列举**（与 `findGoalBranchUnmergedTask` 同一个读法）：⛔ 不逐 id 拼 `tasks/<id>.md`
 *  去 existsSync —— 那是一次直取任务路径，会被 `task-file-bypass-check` 记成新旁路（Provider ABI 之外
 *  的 tasks/*.md 访问），实测 gate 就红在这里。 */
export function nextGoalGapTaskId(root: string, baseId: string): string {
  let names: Set<string>;
  try {
    names = new Set(fs.readdirSync(path.join(root, "tasks")));
  } catch {
    // 读不到任务目录 ⇒ 拿不到「谁占着这个 id」的读数，退回规范 id（立案自身会在写的那一步报失败）。
    return baseId;
  }
  if (!names.has(`${baseId}.md`)) return baseId;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${baseId}-r${n}`;
    if (!names.has(`${candidate}.md`)) return candidate;
  }
  return `${baseId}-${Date.now()}`;
}

/** 机械渲染 gap 任务体（⛔ 不把写文件的权力交给 LLM——这里是 worker-driver 的机械立案，不是语义 agent）。
 *
 *  The retry state is part of the Finding, not decoration: the SAME red means different things before
 *  and after the cap (gap-goal-merge-result-tip-identity-and-retry-cap). Before it, the worker-driver
 *  is still re-running the merge (a transient/fixing situation); after it, nothing will — only a
 *  human-facing change (advance the branch, or re-request) moves the goal. ⛔ 不把两种状态写成一句话。 */
function renderGoalBranchUnmergedBody(
  goalId: string,
  result: GoalMergeResult,
  tipSha: string,
  retry: GoalMergeRetryState,
): string {
  const step = result.step ?? "unknown";
  const reason = result.reason ?? "no reason recorded";
  const budget =
    `This exact failure signature has been attempted ${retry.attempts}/${retry.cap} time(s) at the current tip` +
    ` (\`${retry.signature || step}\`).`;
  const state = retry.capped
    ? `The retry budget is EXHAUSTED, so the worker-driver will not re-run this merge on its own.`
    : `The retry budget is NOT exhausted yet: if the tree is unchanged the worker-driver may re-run this merge (up to the cap), which is why this gap is filed early.`;
  return [
    "## Finding",
    `The branch-mode goal ${goalId} has a pending merge request into \`develop\`, and the worker-driver's latest execution went red at step \`${step}\`: ${reason}. The executed goal branch tip is \`${tipSha}\`. ${budget} ${state}`,
    "",
    "## Requested action",
    `Fix \`goal/${goalId}\` so the merge succeeds (resolve the conflict or make the verification pass) and advance the branch to a new tip — a moved tip resets the retry budget and the worker-driver auto-retries the pending merge (ruling ⑳). Alternatively, re-issue the merge request (\`quay goal merge ${goalId} --reason "retry after <what changed>"\`): a NEW request explicitly authorizes one more attempt at the same tree, which is the unfreeze path once the cap is reached. Both paths are valid; the goal is never permanently wedged.`,
    "",
    "## AC（draft）",
    `- [ ] \`goal/${goalId}\` advances to a new tip (or a new merge request is recorded) and the next worker-driver round auto-runs the merge; the \`goal-merge-result\` event for ${goalId} shows \`outcome=landed\`.`,
    "",
    "## DoD（draft）",
    "- [ ] The deadlock class is removed: the merge lands without a human hand-running the fan-in, and no further gap task for this goal is filed.",
    "",
  ].join("\n");
}

/** 经 Provider ABI CLI（quay-native task edit 的 upsert 语义）立/更新一条 gap 任务。单一 spawn：create
 *  面不暴露 `--extra`，`task edit` 对不存在的 id 是 upsert（store.write 的既有语义），故一并写入
 *  title/labels/goal_ac/extra/body。env 把 tasks dir 指到 `root`（⛔ 不依赖 spawn 进程的 cwd）。 */
function fileGoalBranchUnmergedTask(
  root: string,
  args: { taskId: string; goalId: string; acId: string | null; result: GoalMergeResult; tipSha: string; retry: GoalMergeRetryState; entry: string[] },
): { ok: boolean; reason: string } {
  const { taskId, goalId, acId, result, tipSha, retry, entry } = args;
  const argv = [
    "node", ...entry,
    "task", "edit", taskId,
    "--title", `goal-branch-unmerged ${goalId}: merge into develop went red — fix the goal branch so it auto-retries`,
    "--labels", `gap,${GOAL_UNMERGED_GAP_KIND}`,
    ...(acId ? ["--goal-ac", acId] : []),
    "--extra", JSON.stringify({ kind: GOAL_UNMERGED_GAP_KIND, goal: goalId }),
    "--body", renderGoalBranchUnmergedBody(goalId, result, tipSha, retry),
  ];
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: root,
    env: { ...process.env, QUAY_NATIVE_TASKS_DIR: path.join(root, "tasks") },
    encoding: "utf8",
  });
  if ((r.status ?? 1) !== 0) {
    const detail = ((r.stderr ?? "").trim() || (r.stdout ?? "").trim()).slice(0, 400);
    return { ok: false, reason: `task edit exit ${r.status}: ${detail}` };
  }
  return { ok: true, reason: `filed as ${taskId}` };
}

/** 对每条「最近一次执行红」的 goal 立 gap 任务（已存在则去重跳过）。⛔ 永不抛：spawn 失败落
 *  `{ filed:false, reason }`，由调用方落轮记录（读不懂 ≠ 已处理，硬规则 3b）。
 *
 *  CLI 解析与 develop-red 立案同源（`resolveTaskCliEntry`）：第三方宿主没有 `packages/` 时，缺省用
 *  本 kernel 旁的 vendored bundle；⛔ 不内联 repo 相对路径。 */
export async function fileGoalBranchUnmergedGaps(
  root: string,
  opts: { quayNativeCli?: string; kernelPluginRoot?: string | null; now?: () => Date } = {},
): Promise<GoalBranchGapFilingResult[]> {
  const stalled = stalledGoalMerges(root);
  const out: GoalBranchGapFilingResult[] = [];
  const kernelPluginRoot = opts.kernelPluginRoot === undefined ? resolveKernelPluginRoot() : opts.kernelPluginRoot;
  const entry: string[] | null = opts.quayNativeCli
    ? ["--no-warnings", "--experimental-strip-types", opts.quayNativeCli]
    : resolveTaskCliEntry(root, kernelPluginRoot);
  if (entry === null) {
    const tried = taskCliCandidates(root, kernelPluginRoot)
      .map((c) => `${c.file} (${fs.existsSync(c.file) ? "exists" : "missing"}, ${c.layout})`);
    const reason = `${DEVELOP_RED_CLI_NOT_RESOLVABLE}: tried ${tried.join("; ")}`;
    return stalled.map((s) => ({ goalId: s.goalId, filed: false, taskId: null, reason }));
  }
  for (const s of stalled) {
    const acIds = readGoalAcs(root, s.goalId).map((a) => a.id);
    const existing = findGoalBranchUnmergedTask(root, s.goalId, acIds);
    if (existing !== null) {
      out.push({ goalId: s.goalId, filed: false, taskId: existing, reason: `already filed as ${existing}` });
      continue;
    }
    const taskId = nextGoalGapTaskId(root, `gap-goal-branch-unmerged-${s.goalId.toLowerCase()}`);
    const res = fileGoalBranchUnmergedTask(root, {
      taskId, goalId: s.goalId, acId: acIds[0] ?? null, result: s.result, tipSha: s.tipSha, retry: s.retry, entry,
    });
    out.push({ goalId: s.goalId, filed: res.ok, taskId: res.ok ? taskId : null, reason: res.reason });
  }
  return out;
}

export interface GoalMergeFanInOptions {
  root: string;
  goalId: string;
  request: GoalMergeRequest;
  runId?: string;
  perSuiteRunId?: string;
  /** 注入可控 suite 结果（hermetic 测试缝；缺省 = 复用 defaultMechanicalSuiteCommand，与本仓 fan-in 同源）。 */
  suiteCommand?: string[];
  suiteLogFile?: string;
  suiteCapture?: string;
  suiteStateFile?: string;
  slotBase?: string;
  slotLib?: string;
  scriptsDir?: string;
  ffMergeModule?: string;
  /** 可选的额外验证步（生产接线；缺省**不执行 ⇒ 轨迹里无此步**——⛔ 不补一条 not-evaluated 的 end，
   *  理由见 runGoalMergeFanIn 内 traceStep 的注释：该载体每条 end 必须带布尔 ok / 数值 durationMs）。 */
  typecheckCommand?: string[] | null;
  antiDriftCommand?: string[] | null;
  now?: () => Date;
}

export interface GoalMergeFanInResult {
  outcome: "landed" | "red";
  step: string | null;
  reason: string | null;
  tipSha: string;
  landedSha: string | null;
  mergeCommitSha: string | null;
  requestEventId: string;
}

// ── gap-goal-merge-worktree-root-tmp-ephemeral：并入 worktree 的父根 ⛔ 不再落在 `os.tmpdir()` ─────────
//
// 那个 worktree 是 suite 的**唯一执行树**，而消费方项目按路径把临时根判成 ephemeral
// （claudecodeui `server/shared/utils/workspace.ts::classifyEphemeralProjectPath`：`os.tmpdir()` /
// `/tmp` / `/private/tmp` / `/var/tmp` / 任一带 `.baseline-` 前缀的段 ⇒ 非 null）。根在临时目录下时，
// 【任何把 cwd/HOME 当真实项目】的断言都会在并入 worktree 里再次变红（2026-12-18 GOAL-057：两条测试
// 只能各自钉死一个稳定根来绕过），且 `/tmp` 不一定活得过一次 20+ 分钟的并入。落在 `.quay/` 旁与既有
// 运行时载体同处——同一个可清理位置，不在任何临时根下。
//
// ⚠️ 这个目录是 `.quay/` 的**直接子目录**：`snapshotQuayDirInto` 会递归走 `.quay/`，所以它同时登记在
// `PREVIEW_SNAPSHOT_SKIP_DIRS`（packages/quay/src/goal-preview.ts）与 `REFRESH_SNAPSHOT_EXCLUDE`
// （plugin/scripts/refresh-worktree-quay.sh）里。否则快照会把一个**活的** worktree 拷进目标 `.quay`
// （目标就在被走的子树里 ⇒ 自我递归）。⛔ 三者是同一份布局知识，改这里必须同时改那两处。
/** 父根覆盖（绝对路径；相对路径按进程 cwd 解析）。 */
export const GOAL_MERGE_WORKTREE_ROOT_ENV = "QUAY_GOAL_MERGE_WORKTREE_ROOT";

/** 本次并入的父根：`QUAY_GOAL_MERGE_WORKTREE_ROOT` 非空 ⇒ 用它；否则 `<root>/.quay/goal-merge-worktrees`。 */
export function goalMergeWorktreeBase(root: string): string {
  const override = (process.env[GOAL_MERGE_WORKTREE_ROOT_ENV] ?? "").trim();
  return path.resolve(override !== "" ? override : path.join(root, ".quay", "goal-merge-worktrees"));
}

/** 收尾：删本函数为一次并入 mkdtemp 出来的父目录；父根空了就一并收掉（best-effort）。
 *
 *  安全判据（⛔ 不是「删 base 下的一切」）：parent 的 basename 以 `goal-merge-` 开头、它正是 `worktree`
 *  的 dirname、且它是 `base` 的**直接子目录**——三条全成立才删。取假时不得删除任何东西（夹具的
 *  `keep-me` 断言：不属于并入的目录必须原样还在）。父根只 rmdir 空目录：非空/并发/外部 override
 *  都失败即原样保留。 */
export function removeGoalMergeWorktreeParent(parent: string, worktree: string, base: string): void {
  const p = path.resolve(parent);
  const w = path.resolve(worktree);
  const b = path.resolve(base);
  const isOurs =
    path.basename(p).startsWith("goal-merge-") && path.dirname(w) === p && path.dirname(p) === b;
  if (!isOurs) return; // 判据取假 ⇒ 一个路径都不动（父根也不碰）
  try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best-effort */ }
  try { fs.rmdirSync(b); } catch { /* not empty / already gone — keep it */ }
}

/** 把仍「待执行」的一条 goal 合并请求机械执行一次。⛔ 不调 LLM、不做语义修复；失败即 red + 落事件。 */
export async function runGoalMergeFanIn(opts: GoalMergeFanInOptions): Promise<GoalMergeFanInResult> {
  const { root, goalId, request } = opts;
  const branch = goalBranchName(goalId);
  const runId = opts.runId ?? `gm-${goalId}-${Date.now()}`;
  const perSuiteRunId = opts.perSuiteRunId ?? newMechanicalSuiteRunId(goalId);
  // ── IDENTITY: the tip this attempt ACTUALLY executes ────────────────────────────────────────────
  // Resolved from `goal/<id>` at execution start; ⛔ NEVER from `request.tipSha`. The request's tip is
  // the tree the human previewed when they asked — request-side metadata. Recording it as the
  // result's tip made the ruling-⑳ guard (`pendingGoalMerges`: "same tip ⇒ same tree ⇒ do not retry")
  // compare the request's stale tip against the CURRENT tip: once a fix advanced the branch the two
  // could never be equal, so every round re-ran the same 20-minute suite and wrote the old request
  // tip back again (the unbounded-retry loop this task removes — `.quay/gate-events.jsonl` held 963
  // such records for one goal/request/tip).
  // An unresolvable branch records `""` (a distinguishable "could not read it"), ⛔ not the request's
  // guess: a stale identity is worse than none (硬规则 3b — the two must not share a shape).
  const tipSha = (await mechSh(["git", "-C", root, "rev-parse", branch], 30_000)).stdout.trim();
  const suiteCapture = opts.suiteCapture ?? path.join(root, ".quay", `goal-merge-suite-${goalId}.env`);
  const suiteStateFile = opts.suiteStateFile ?? path.join(root, ".quay", "full-suite-state.json");
  const suiteLogFile = opts.suiteLogFile ?? path.join(root, ".quay", `goal-merge-suite-${goalId}-${runId.replace(/[^A-Za-z0-9_.-]/g, "_")}.log`);
  const scriptsDir = opts.scriptsDir ?? resolveKernelScriptsDir();

  // ── 步骤轨迹（本任务 gap-goal-merge-execution-writes-no-step-trace）────────────────────────────────
  // 并入的每一步都经 appendFanInStepTrace 写一对 begin/end 到共享载体 `.quay/fan-in-step-trace.jsonl`
  // （与任务 fan-in 的 `step()`，约 :1755 起，同一载体、同一读法）；`step-end` 自带**数值型** `durationMs`，
  // 于是「这次并入慢在哪一步 / 红在哪一步」是直接量，⛔ 不必再从请求与结果两个事件的时间戳反推整段耗时。
  // 每条记录带 `kind: GOAL_MERGE_TRACE_KIND` 判别键，`task` 放 GOAL id（见该常量的注释：既有读者按
  // `task` 聚合时不得把 goal 当成任务）。
  // ⛔ 只给**实际执行**的步骤写 begin/end：未接线的可选步（anti-drift / typecheck 缺省）**不写任何条目**
  // ——本载体的每条 `step-end` 必须带布尔 `ok` 与数值 `durationMs`，补一条 `ok:null` 的「未评估」记录会让
  // 目标项目健康探针（goal-driver.ts 的 HEALTH_PROBE_SCRIPT：`ok` 非布尔 ⇒ 判 `trace-unparseable`）把
  // 「这一步没跑」读成「这个载体读不懂」（硬规则 3b 的反面：没跑的步 ≠ 坏记录）。
  // ⛔ `finally` 里的收尾（删临时 worktree + mkdtemp 父目录）**刻意不成一步**：它在 `red()` 之后、promise
  // settle 之前才跑，若也写 end，则「suite 红的并入」的**最后一条** `step-end` 会是收尾而不是红的那一步
  // （AC1 的判据正是「最后一条 step-end 是 suite 且 ok:false」）——红在哪一步会被收尾掩盖。收尾耗时并入
  // 整段墙钟即可，⛔ 不为它牺牲「末条 = 失败步」这条可读性。
  const traceStep = (step: string, phase: "begin" | "end", extra: Record<string, unknown> = {}): void =>
    appendFanInStepTrace(root, goalId, runId, step, phase, { kind: GOAL_MERGE_TRACE_KIND, ...extra });

  /** 跑一步 + 计时 + 一对 trace。`okOf` 由调用方给实际成败（⛔ 不从返回值自述推）；`extraOf` 只在
   *  【跑完才有读数】时用（如 suite 失败摘要）——它与 `ok`/`durationMs` 写在同一条 end 里，⛔ 不事后补
   *  第二条 end（同一 step 两条 end，在不做 begin/end 配对的读者看来是多跑了一次）。
   *  `okOf` 缺省 `() => true` 只对「唯一失败形态是抛异常」的步成立（如 acquireFanInLock）——那种步的
   *  异常由下面的 catch 写成 `ok:false` 的 end 再原样抛出，⛔ 不留「begin 无 end」的假挂起。 */
  const tracedStep = async <T>(
    name: string,
    run: () => Promise<T>,
    okOf: (v: T) => boolean = () => true,
    extraOf?: (v: T) => Record<string, unknown>,
  ): Promise<T> => {
    const t0 = Date.now();
    traceStep(name, "begin");
    let v: T;
    try {
      v = await run();
    } catch (e) {
      traceStep(name, "end", { ok: false, durationMs: Date.now() - t0, reason: (e as Error)?.message ?? String(e) });
      throw e;
    }
    traceStep(name, "end", { ok: okOf(v), durationMs: Date.now() - t0, ...(extraOf?.(v) ?? {}) });
    return v;
  };

  // `goals/*.md` 冲突的处置读数（本次尝试产出的那些；未发生冲突 ⇒ 空数组）。红/绿两条收尾路径都把它
  // 带进 `goal-merge-result` 台账——否则「冲突已按 develop 权威处置、但后面的 suite 红了」这次尝试的
  // 读数就只存在于 trace 里，而 AC 的读数面是台账（⛔ 两处各写一份）。
  let conflictResolutions: GoalRecordConflictResolution[] = [];
  const resolutionFields = (): Record<string, unknown> =>
    conflictResolutions.length === 0
      ? {}
      : { conflictResolutions, resolvedBy: "develop-authority" };

  const red = async (step: string | null, reason: string): Promise<GoalMergeFanInResult> => {
    await appendGoalMergeResultEvent(root, goalId, {
      outcome: "red", step, reason, tipSha, requestEventId: request.eventId, landedSha: null,
      ...resolutionFields(),
    });
    return { outcome: "red", step, reason, tipSha, landedSha: null, mergeCommitSha: null, requestEventId: request.eventId };
  };

  // 固定加锁顺序：goal 锁 → develop 锁（§4.6）。任一 acquire 失败 ⇒ red（⛔ 不动任何 ref）。
  let goalLock: FanInLockHandle | null = null;
  let developLock: FanInLockHandle | null = null;
  let tmpWorktree: string | null = null;
  // mkdtemp 建出来的是【父目录】，worktree 只是它的 `wt` 子目录（见下面建它的那行）。父目录要自己
  // 记着——`tmpWorktree` 指向子目录，清理子目录【不会】删掉父目录。⛔ 只记本函数 mkdtemp 出来的那个。
  let tmpWorktreeParent: string | null = null;
  // 本次使用的父根（默认 `<root>/.quay/goal-merge-worktrees`，可被 QUAY_GOAL_MERGE_WORKTREE_ROOT 覆盖）
  // ——记下来而不是收尾时重读 env：判定「要删的父目录确实是本函数建在【这个】根下的」需要同一个值。
  let tmpWorktreeBase: string | null = null;
  try {
    // 两个 acquire 各成一步：**等锁**往往是并入耗时的大头（unbounded 排队），单独成步才读得出它占了多久。
    try {
      goalLock = await tracedStep(
        "acquire-goal-lock",
        () => acquireFanInLock({ root, task: goalId, runId, lockFile: fanInLockFileForMergeTarget(root, branch) }),
      );
    } catch (e) {
      return red("acquire-goal-lock", (e as Error)?.message ?? String(e));
    }
    try {
      developLock = await tracedStep(
        "acquire-develop-lock",
        () => acquireFanInLock({ root, task: goalId, runId, lockFile: fanInLockFile(root) }),
      );
    } catch (e) {
      return red("acquire-develop-lock", (e as Error)?.message ?? String(e));
    }

    // develop 在锁内不会动——记下基线，ff 前复核（CAS 的另一半；⛔ 不假设）。
    const developRead = await tracedStep(
      "read-develop",
      () => mechSh(["git", "-C", root, "rev-parse", "develop"], 30_000),
      (r) => r.ok,
    );
    const developBase = developRead.stdout.trim();
    if (!developBase) return red("read-develop", "develop ref does not resolve");

    // 2. 临时 worktree 检出 develop（detached），造 --no-ff 合并提交（裁定⑲）。
    //    路径用 mkdtemp 的【子目录】——`git worktree add <dir>` 要求目标不存在（mkdtemp 自身建的空目录
    //    会让 git 报 "already exists"）。父根**不在 `os.tmpdir()` 下**：见 goalMergeWorktreeBase 的注释
    //    （临时根会把整棵并入工作树变成「ephemeral 项目」并污染所有路径分类断言）。
    tmpWorktreeBase = goalMergeWorktreeBase(root);
    fs.mkdirSync(tmpWorktreeBase, { recursive: true });
    tmpWorktreeParent = fs.mkdtempSync(path.join(tmpWorktreeBase, `goal-merge-${goalId}-`));
    tmpWorktree = path.join(tmpWorktreeParent, "wt");
    const add = await tracedStep(
      "worktree-add",
      () => mechSh(["git", "-C", root, "worktree", "add", "--detach", tmpWorktree as string, "develop"], 60_000),
      (r) => r.ok,
    );
    if (!add.ok) return red("worktree-add", (add.stderr || add.stdout || "git worktree add failed").trim());
    // 依赖装配（与判据/预览 worktree 同一实现）：裸 `git worktree add` 不带 gitignored 的
    // `node_modules`，而 `git merge --no-ff` 会触发 pre-merge-commit 钩子、suite 也会跑构建——
    // 没有依赖时钩子/构建会 ERR_MODULE_NOT_FOUND 把合并中止（GOAL-904 演练读到的那次）。
    // 主检出没有依赖时不建链（读数由 merge 结果本身如实反映），⛔ 不抛。
    ensureWorktreeNodeModules(root, tmpWorktree);
    const mergeMsg = `merge: ${branch} into develop (request ${request.eventId})`;
    // ── `goals/*.md` 冲突的机械处置（gap-goal-merge-record-conflict-reuse-authority）────────────────
    // 缺陷读数（2027-01-02）：本步在 `goals/*.md` 上反复撞**同一类**内容冲突（AC-1110 ×2、AC-1111 ×1），
    // 每次只能由人裁「取 develop 侧」⇒ 同一处循环、branch-mode goal 存活期内一直复发（develop 每几分钟
    // 落一个提交）。裁决早已存在（人 2026-12-26：**landed 权威**，分支上更新的记录是 `record-behind-
    // branch` 读数，不是验收文本）——本步只是把它机械化，⛔ 不新造策略层：
    //   · 只有【退出码 1 ∧ 索引里确有未合并路径 ∧ 未合并路径全是 goal 记录】才走处置；其余仍 red
    //     （代码/生成物冲突没有机械的权威面，⛔ 不在这里赌一个策略）；
    //   · 处置 = 取 ours（临时 worktree 检出的就是 develop）⇒ 落地后的树与 develop 该路径逐字相同；
    //   · 每条冲突同时产出 `record-behind-branch` 读数（`resolveGoalRecordConflictByDevelopAuthority`），
    //     写进 `goal-merge-result` 台账 ⇒ 分支侧被覆盖的改写**按名可取回**（读数带 branchBlob），且与
    //     「分支侧本来就没改」区分得开（两侧 blob 不同的直接量，⛔ 不看 state：landed 更晚时 state 也是
    //     `landed-authoritative`，那时分支侧改写同样被覆盖）。
    type MergeAttempt =
      | { ok: true; resolutions: GoalRecordConflictResolution[] }
      | { ok: false; step: "merge-failed" | "merge-conflict"; reason: string };
    const mergeAttempt = await tracedStep<MergeAttempt>(
      "merge",
      async (): Promise<MergeAttempt> => {
        const r = await mechSh(["git", "-C", tmpWorktree as string, "merge", "--no-ff", branch, "-m", mergeMsg], 120_000);
        if (r.ok) return { ok: true, resolutions: [] };
        // 失败分类（硬规则 3b）：`git merge` 非 0 有两种成因——内容冲突与基础设施失败（钩子崩了、spawn
        // 失败等），⛔ 不得同形。只有【退出码 1 ∧ 索引里确有未合并路径】才是内容冲突；其余写
        // `merge-failed`，`reason` 保留 git 原文（GOAL-904 演练里 pre-merge-commit 钩子
        // ERR_MODULE_NOT_FOUND 被误标成 merge-conflict，读 step 的人被引去找冲突）。
        const unmergedOut = await mechSh(["git", "-C", tmpWorktree as string, "diff", "--name-only", "--diff-filter=U"], 30_000);
        const unmerged = unmergedOut.stdout.trim();
        if (r.status !== 1 || unmerged === "") {
          return { ok: false, step: "merge-failed", reason: (r.stderr || r.stdout || "merge failed").trim() };
        }
        const paths = unmerged.split("\n").map((s) => s.trim()).filter(Boolean);
        const others = paths.filter((p) => !isGoalRecordConflictPath(p));
        if (others.length > 0) {
          // 枚举，不布尔：reason 点名**每一个**非 goal 记录的冲突路径，读的人不必回读 worktree。
          return {
            ok: false,
            step: "merge-conflict",
            reason: `unresolvable conflicts (not goal records): ${others.join(", ")}`,
          };
        }
        // 读数先读、动作后做：两侧只有一侧可读（rename / delete-modify 这类）时**不知道**被覆盖了什么，
        // 就不得装作处置过它（硬规则 3b）——具名拒绝，交给人的那一臂。
        const resolutions = paths.map((p) => resolveGoalRecordConflictByDevelopAuthority(root, goalId, p));
        const unreadable = resolutions.filter((x) => x.state === "not-evaluated");
        if (unreadable.length > 0) {
          return {
            ok: false,
            step: "merge-conflict",
            reason: `cannot read both faces for goal records: ${unreadable.map((x) => `${x.record} (${x.cause ?? "unknown"})`).join(", ")}`,
          };
        }
        const ours = await mechSh(["git", "-C", tmpWorktree as string, "checkout", "--ours", "--", ...paths], 60_000);
        if (!ours.ok) {
          return { ok: false, step: "merge-conflict", reason: `resolve goal records with --ours failed: ${(ours.stderr || ours.stdout).trim()}` };
        }
        const staged = await mechSh(["git", "-C", tmpWorktree as string, "add", "--", ...paths], 60_000);
        if (!staged.ok) {
          return { ok: false, step: "merge-conflict", reason: `staging resolved goal records failed: ${(staged.stderr || staged.stdout).trim()}` };
        }
        // `--no-verify`：合并提交之后 suite 会验证整棵树，而 pre-commit/commit-msg 钩子（本仓有
        // precommit-guard）在这个临时 worktree 里没有理由拦住并入——与 task 文件提交的既有约定一致。
        const committed = await mechSh(["git", "-C", tmpWorktree as string, "commit", "--no-verify", "--no-edit"], 120_000);
        if (!committed.ok) {
          return { ok: false, step: "merge-conflict", reason: `commit after resolving goal records failed: ${(committed.stderr || committed.stdout).trim()}` };
        }
        return { ok: true, resolutions };
      },
      (v) => v.ok,
      (v) => (v.ok
        ? (v.resolutions.length === 0 ? {} : { resolvedBy: "develop-authority", resolvedConflicts: v.resolutions.length })
        : { reason: v.reason }),
    );
    if (!mergeAttempt.ok) {
      await mechSh(["git", "-C", tmpWorktree as string, "merge", "--abort"], 30_000);
      return red(mergeAttempt.step, mergeAttempt.reason);
    }
    conflictResolutions = mergeAttempt.resolutions;
    const mergeCommitSha = (await mechSh(["git", "-C", tmpWorktree as string, "rev-parse", "HEAD"], 30_000)).stdout.trim();
    if (!mergeCommitSha) return red("merge-commit", "merge produced no commit sha");

    // 2b. `.quay/` 快照（gap-goal-merge-temp-worktree-lacks-quay-snapshot-no-suite-tooling）——
    //     裸 `git worktree add` 只带【已跟踪】的树；`.quay/config.yml` 若是 gitignored（quay 自己与
    //     cantus 都如此），临时 worktree 里就没有它。suite 步随后经
    //     `readLoopSection(<worktree>/.quay/config.yml)` 判「本项目声明了什么能力」，文件不存在 ⇒ 读成
    //     【未声明】⇒ `no-suite-tooling` fail-closed（cantus 2026-10-06 第一次 `quay goal merge
    //     GOAL-003` 就是这样红的，step=suite）。修法复用判据/预览 worktree 的同一实现
    //     （`snapshotQuayDirInto`），⛔ 不写第三份。
    //
    //     ⚠️ 时序（必须先想清楚）：快照必须在【合并提交造好之后】铺。早于 `git merge --no-ff` 会把快照
    //     写进工作树——已跟踪路径的本地改动会让 merge 因「本地改动会被覆盖」失败（quay 自己的仓库跟踪
    //     `.quay/` 下 101 个文件）。放在 merge 之后，合并提交是既成事实，天然不受快照影响。
    //     ⛔ 只铺【未被该合并提交跟踪】的条目：已跟踪条目已由 checkout 铺在 worktree 里，再覆盖一次会让
    //     受测树 ≠ 合并提交，并把已跟踪文件弄脏。`ls-files` 读的是索引（merge --no-ff 提交后索引 =
    //     合并提交的树），正是「哪些路径会被写脏」的判据。两种项目形态都覆盖：跟踪部分 `.quay/` 的
    //     （quay 自己）跳过那些、只补 gitignored 的 config.yml；完全不跟踪的（cantus）全铺。
    //     ⛔ 快照条目是未跟踪/被忽略的运行时文件，不得进任何提交——合并提交在其之前已造好、快照只写
    //     工作树，天然满足。`ok` 判据只认 `copied`：`source-absent`（主检出根本没有 `.quay/`）如实标红，
    //     ⛔ 不伪装成铺过（硬规则 3/3b）。
    const snapshot = await tracedStep(
      "quay-snapshot",
      async () => {
        const trackedOut = await mechSh(["git", "-C", tmpWorktree as string, "ls-files", "-z", "--", ".quay"], 30_000);
        const tracked = new Set(trackedOut.stdout.split("\0").filter(Boolean));
        return snapshotQuayDirInto(root, tmpWorktree as string, {
          skip: (rel) =>
            tracked.has(path.join(".quay", rel))
              ? "tracked by the merge commit — already checked out, not overwritten"
              : null,
        });
      },
      (r) => r.state === "copied",
      (r) => ({ state: r.state, copied: r.copied.length, excluded: r.excluded.length, failed: r.reasons.length }),
    );
    if (snapshot.state !== "copied") {
      return red("quay-snapshot", snapshot.reasons.join("; ") || `snapshot state ${snapshot.state}`);
    }

    // 3. 验证（typecheck / scoped 门 / 全量 suite）——全部跑在临时 worktree（受测树 = 合并提交）。
    if (opts.antiDriftCommand) {
      const a = await tracedStep("anti-drift", () => mechSh(opts.antiDriftCommand as string[], 120_000), (r) => r.ok);
      if (!a.ok) return red("anti-drift", (a.stderr || a.stdout || `exit ${a.status}`).trim());
    }
    if (opts.typecheckCommand) {
      const t = await tracedStep("typecheck", () => mechSh(opts.typecheckCommand as string[], 180_000), (r) => r.ok);
      if (!t.ok) return red("typecheck", (t.stderr || t.stdout || `exit ${t.status}`).trim());
    }
    // ── 2c. prebuilt dist（gap-goalmerge-suite-lacks-prebuilt-dist）───────────────────────────────
    //     `scripts/test.sh` **从不构建**：`dist/` 是 gitignored（`.gitignore:4`）⇒ 从 `develop` 新建的
    //     合并 worktree 天然没有 bundle，suite 在建 dist 之前就 `PREBUILT_DIST_MISSING`（exit 3）。
    //     任务路径 step 5.7（`:5306`）与基线 A/B 路径（`:4829`）都在**同一入口** `ensurePrebuiltDist`
    //     里铺过一次，**只有本路径漏了它** —— 实测后果：77 条 `goal-merge-result` 里 61 条红在 `suite`，
    //     最后一次 landed 是 2026-10-30（GOAL-912），即任何 branch-mode goal 都并不进来。
    //     ⛔ 放在 typecheck 之后、suite 之前：前两步读源树，本步只影响其后的消费面（与任务路径同序）。
    //     ⛔ 不在这里另写一套构建命令：`ensurePrebuiltDist` 是唯一实现（ADR-004），按 `HEAD^{tree}` 键控
    //     的 `.quay/prebuilt-dist` 缓存命中时零构建。
    const prebuilt = await tracedStep(
      "build-dist",
      () => ensurePrebuiltDist({ worktree: tmpWorktree as string, root }),
      (r) => r.ok,
      (r) => (r.ok ? {} : { reason: r.reason ?? "prebuilt-dist failed" }),
    );
    if (!prebuilt.ok) return red("build-dist", prebuilt.reason ?? "prebuilt-dist failed");
    const suiteResolution: MechanicalSuiteResolution = opts.suiteCommand
      ? { argv: opts.suiteCommand, capabilityMissing: null }
      : resolveMechanicalSuiteCommand({ task: goalId, worktree: tmpWorktree, root, suiteLogFile, runId: perSuiteRunId });
    // 「本项目没有测试能力」（未声明 suite_runner/test_command，或声明读不懂）走**独立 step 取值**
    // `suite-capability`（硬规则 3b）——读 goal-merge-result 的人不会把一个项目配置/环境问题当成
    // 「suite 跑了且失败」的代码问题去查。注入的 suiteCommand（测试缝）永远是 `suite`。
    const suiteStep = suiteResolution.capabilityMissing === null ? "suite" : "suite-capability";
    const suite = await tracedStep(
      suiteStep,
      () => mechSh(suiteResolution.argv, 30 * 60_000),
      (r) => r.ok,
      (r) => (r.ok ? {} : { reason: extractFailureSummary(combinedOutput(r.stdout, r.stderr)) || `exit ${r.status}` }),
    );
    if (!suite.ok) {
      const failReason = extractFailureSummary(combinedOutput(suite.stdout, suite.stderr)) || `exit ${suite.status}`;
      return red(suiteStep, suiteResolution.capabilityMissing ?? failReason);
    }

    // suite 绿：写证书（suite_head = 合并提交 = 待 ff tip ⇒ delta 空 ⇒ 证书闸放行，同 runMechanicalFanIn）。
    writeSuiteCapture(suiteCapture, { full_suite_ran: "true", suite_exit: "0", suite_head: mergeCommitSha });

    // 4. 绿 ⇒ ff-only develop 到该合并提交（ff-merge 的【源参数】），删 goal 分支。
    const ffMod = await loadFfMergeModule(opts.ffMergeModule);
    const ff = await tracedStep(
      "ff",
      () => ffMod.ffMerge({
        task: goalId, root, mergeTarget: "develop", sourceRef: mergeCommitSha,
        runId, attemptKey: perSuiteRunId, worktree: tmpWorktree as string, suiteCapture, suiteState: suiteStateFile,
        lockWaitSecs: 30, token: randomUUID(), scriptsDir,
      }),
      (r) => r.code === 0,
    );
    if (ff.code !== 0) return red("ff", (ff.stderr || ff.stdout || `exit ${ff.code}`).trim());
    const landedSha = ff.landedSha ?? (await mechSh(["git", "-C", root, "rev-parse", "develop"], 30_000)).stdout.trim();

    // 删 goal 分支（+ 判据 worktree，若存在）。best-effort：删不动 ⇒ 落痕但仍是 landed（判据是
    // 「Develop 上出现合并提交」，分支删除是收尾——残留分支不使已落地的合并消失）。
    const criterionWt = path.join(root, ".quay", `goal-criterion-${goalId}`);
    // 共享叶子（先 unlock 再 remove）：判据 worktree 可能不存在，`removed:true, absentAfterFailure:true`
    // 覆盖那条路径；结果在这里不参与判定（best-effort 收尾）。
    await disposeWorktreeAsync({ root, path: criterionWt, timeoutMs: 60_000 });
    const del = await tracedStep("branch-delete", () => mechSh(["git", "-C", root, "branch", "-D", branch], 60_000), (r) => r.ok);
    if (!del.ok) {
      await appendGoalMergeResultEvent(root, goalId, {
        outcome: "landed", step: "branch-delete", reason: (del.stderr || "branch -D failed").trim(),
        tipSha, requestEventId: request.eventId, landedSha, ...resolutionFields(),
      });
    }
    await appendGoalMergeResultEvent(root, goalId, {
      outcome: "landed", step: null, reason: null, tipSha, requestEventId: request.eventId, landedSha,
      ...resolutionFields(),
    });
    return { outcome: "landed", step: null, reason: null, tipSha, landedSha, mergeCommitSha, requestEventId: request.eventId };
  } catch (e) {
    return red("exception", (e as Error)?.message ?? String(e));
  } finally {
    if (tmpWorktree) {
      await disposeWorktreeAsync({ root, path: tmpWorktree, timeoutMs: 60_000 });
      try { fs.rmSync(tmpWorktree, { recursive: true, force: true }); } catch { /* best-effort */ }
    }
    // 上面那步只够得着 `wt` 子目录——再删 mkdtemp 出来的父目录，否则每次并入（成功或失败）都留一个空
    // 的 `goal-merge-GOAL-NNN-XXXXXX`；父根空了也一并收掉，让检出回到并入前的样子。
    // 删之前确认它【确实是本函数建的那个】（安全判据在 removeGoalMergeWorktreeParent 里：basename、
    // dirname 关系、且是本次父根的直接子目录）。⛔ 绝不删父根本身以外的路径、也不删任何不属于本次
    // mkdtemp 的目录 —— 这条判据取假（用例里的 `keep-me` 安全断言：不属于并入的目录必须原样还在）。
    if (tmpWorktreeParent !== null && tmpWorktree !== null && tmpWorktreeBase !== null) {
      removeGoalMergeWorktreeParent(tmpWorktreeParent, tmpWorktree, tmpWorktreeBase);
    }
    if (developLock) await developLock.release();
    if (goalLock) await goalLock.release();
  }
}

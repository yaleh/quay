// goal-frozen-failing.ts — goal 环的「已达成却失败」/ 冻结 population 读数（读侧 + 立案前复核 + 有界轮转）。
//
// MIGRATED OUT of goal-driver.ts (tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines):
// this cluster is 567 lines of readings (`checkAchievedFailing` / `readReverifyScope` /
// `composeAchievedFailingReading` / the frozen-failing readers / `recheckStandingFailing` /
// `sweepFrozenAcs`) whose only remaining contact with the entry file was three shared limits —
// so it is dependency-closed as a leaf sibling. goal-driver.ts re-exports every exported name
// below, so its public import surface (and the test harness that consumes it) is unchanged.
//
// ⛔ 全部判定语义逐字未改（纯搬移）：三态分离（achievedButFailing / achievedNotEvaluated）、
//   读不懂 ⇒ null 的 fail-closed、以及轮转是【动作】不是【判定】的边界都在搬来的注释里。

import fs from "node:fs";
import os from "node:os";
import { git as runGit } from "./git-runner.ts";
import { runAsync, goalDriverChildTimeoutMs, GOAL_ACCEPTANCE_ACTIVE_ENV } from "./driver-runtime.ts";
import { goalStoreArgv, gateCriterion } from "./meta-driver.ts";
import { CRITERION_TIMEOUT_MS, GIT_READ_TIMEOUT_MS } from "./goal-driver-limits.ts";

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

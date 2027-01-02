// worker-retry-exemption.ts — suite 红【归因】与重试豁免的单一真相源（从 worker-driver.ts 抽出，
// tasks/gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t，依据
// docs/analysis/worker-driver-decomposition-investigation.md §AC4 第二期 R7）。
//
// WHY 抽（可核，不是「看起来复杂」）：该簇在 worker-driver.ts 内是【依赖闭合】的——它不调用驱动的任何
// 编排/落盘函数（computeOutcome / runOneWorker / runMechanicalFanIn / appendOutcomeToFile 全都不在它的
// 引用集里），只读三类东西：① 任务的 `## Touches` 与分支 diff（task-schema / touches-parser）；
// ② suite 日志（worker-fan-in 的失败行解析器）；③ 耐久台账 `.quay/worker-outcome.jsonl`
// （driver-filters 的 WORKER_OUTCOME_REL）。⇒ 抽出去的是一条【单向边】，⛔ 不造值环
// （import-graph-check 的 valueSccs 棘轮基线 = 0；本模块 ⛔ 不 import worker-driver.ts）。
//
// 装的是什么（按调查文档的区域编号）：
//   · R7 relatedness —— 失败测试文件 vs 本任务 delta 的两条机械信号（related）。
//   · 静态相位归因 —— STATIC_CHECK_FAILED / 失败块 → 点名的 checker / artifact，判「是不是本任务可修」。
//   · 重试上限豁免 —— RetryExemptionVerdict 十态 + judgeRetryExemption（三态可区分，硬规则 3b）。
//   · 语义兜底台账 + per-run OOM 证据读取（judgeRetryExemption 的两条证据来源）。
// ⛔ 本模块【不】做判定之外的动作：不翻转状态、不写 worker-outcome.jsonl（只读）、不派发、不落地。
//
// 消费者：worker-driver.ts（import 后 re-export，既有 test 的 import 面逐字不变）+ 各 test 文件。
// 判据（本模块自己的可核性）：node --experimental-strip-types plugin/scripts/worker-retry-exemption.ts --help
// 不是入口；读法 = 被 worker-driver 的 judgeRetryExemption 调用链覆盖（plugin/test/worker-driver*.test.mjs）。

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
// 任务体读面（Touches / 段提取）——⛔ 不手搓正则，复用既有解析器的单一实现。
import { extractSection } from "./task-schema.ts";
import { parseTouchEntriesWithTags } from "./touches-parser.ts";
import { parseLoadSensitiveAnnotation } from "./known-load-sensitive.ts";
import { normalizeRel } from "./gate-script-base.ts";
// The ONE "finite number, else null" narrowing (kernel leaf, finding `number-narrower-fifteen-sites`).
// `num` is only the local reading name.
import { finiteNumberOrNull as num } from "../../packages/quay/src/kernel/finite-number.ts";
// suite 日志的失败行解析器（单一真相源在 worker-fan-in.ts，方向只能是 fan-in → 本模块，
// ⛔ 反向：worker-driver 已值 import worker-fan-in，反指会成值环）。
import {
  failingTestFilesFromSuiteLog,
  parseSuiteLogFailures,
  extractSuiteIncompleteMarker,
  extractSuitePlanMarker,
  type MechanicalFanInResult,
  type SuiteIncompleteReading,
  type SuitePlanReading,
} from "./worker-fan-in.ts";
// The ONE "first of N regexes wins, keep its capture group" two-probe helper (routine finding
// `duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`): `staticBlockNamedArtifact`
// below was one of the two carriers of that body. ⛔ Do not re-inline the probe loop here.
import { firstCaptured } from "./line-probe-lib.ts";
// 断言签名的归一化（唯一正本点 normalizeAssertionSignature 在 worker-pool.ts）。
import { normalizeAssertionSignature } from "./worker-pool.ts";
// 耐久台账路径 + 重试上限缺省 + 尝试记录类型（单一真相源 driver-filters.ts）。
// resolve 代际边界与 outcome 记账行也走同一个文件的读面（gap-suite-infra-abort-retry-budget）：
// ⛔ 本模块不另写第二份 `.quay/task-status-events.jsonl` / `worker-outcome.jsonl` 解析器（硬规则 1/5b）。
import {
  WORKER_OUTCOME_REL,
  RETRY_CAP_DEFAULT,
  readResolveGenerationBoundary,
  exitedNotLandedOutcomeRecords,
  type ExitedNotLandedAttempt,
  type ExitedNotLandedOutcomeRecord,
} from "./driver-filters.ts";
// per-run cgroup OOM 证据的形状（writer 在 full-suite-runner.ts，本模块只读）。
import type { SuiteMemoryEvidence } from "./full-suite-runner-types.ts";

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
export function suiteTokenDetail(pseudoStages: string[], unclassified: string[]): string {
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
  // Order is the rule: the `(dimension)` dash form is tried before the `VIOLATION:` form. The two
  // regexes stay HERE — they are this parser's knowledge of the checker output format, not the
  // helper's (see line-probe-lib.ts: the duplication was the control flow, never the patterns).
  return firstCaptured(line, [
    /^\s+-\s+(\S+)\s+\([a-z0-9_-]+\)\s*:/,
    /^\s*VIOLATION:\s*(\S+)\s*(?:—|-)\s*\S+\s*:/,
  ]);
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
export function compactRelatednessNote(root: string, task: string, attempts: ExitedNotLandedAttempt[]): string {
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
  | "infra-race-exempt"
  // gap-suite-infra-abort-retry-budget（AC1）：suite **没有跑完**——runner 自己写的完整性读数
  // （`SUITE-INCOMPLETE reason=… planned=… terminal=… missing=…` / `SUITE-PLAN … completeness=incomplete`）
  // 说「计划集里有文件没有终态记录」。这一轮的结论是**未评估**，⛔ 既不是绿、也⛔ 不是「某个测试文件
  // 断言失败」（解析器读到的零星 `__PERFILE__ passed=false` 只是证据，不是结论：没跑完的轮次里
  // 「谁红了」与「谁根本没跑」不可分）。⛔ 也不得直接进 infra 预算：缺文件本身不证明成因是基建
  // （AC2 负控制：watchdog 标记 / 裸信号 / 缺计划文件单独出现都不算）——只有独立佐证（本轮 per-run
  // cgroup OOM 证据 / 结构化拒绝 / 调度竞态读数）才升级为 `suite-oom` / `infra-refused-exempt` /
  // `infra-race-exempt` 这些**已确认基建**取值。
  | "suite-incomplete";

/** 该 verdict 是否**不计入**任务自身的连续失败重试预算（单一真相源：`normalizeWorkerOutcome`
 *  与测试都读它，⛔ 不在调用点各写一份 verdict 比较）。
 *
 *  五臂都不计数、都不翻 needs-human，但成因不同：`unrelated-flaky-exempt` = 失败与本任务无关且跨任务
 *  复发；`infra-refused-exempt` = suite **根本没跑**（被资源闸拒绝，基建事件）；
 *  `suite-never-ran-exempt` = suite 日志为空（没有测试输出，未评估）；`infra-race-exempt` =
 *  develop 在验证窗口内前进（调度竞态，需要重建重跑而非修实现）；`suite-oom` =
 *  **已确认**的 infra 事件（本轮 per-run cgroup 证据 `oom_kill>0`）。
 *
 *  ⚠️ `suite-oom` 进这一臂是 gap-suite-infra-abort-retry-budget AC3 的语义变更：它此前被当实现缺陷
 *  计数（3 次撞上限 ⇒ 把一次环境事件记成「任务修不好」）。已确认的基建失败⛔ 不消耗**实现**重试预算，
 *  改由本模块的**独立、有界、可重启重算**的 infra 预算管（`readInfraBudget`：一代内一次重试，第二次
 *  已确认基建失败即停派）；两者互不冲抵——「不计数」不代表「无限重派」。
 *
 *  ⛔ `suite-incomplete` 刻意**不在**这一臂：它是「未评估」而不是基建事件。它走既有的「归因不出」有界
 *  路径（至多一次重试后停），⛔ 不占用 infra 预算，也⛔ 不被当成绿。 */
export function retryExemptionDoesNotCount(verdict: RetryExemptionVerdict): boolean {
  return verdict === "unrelated-flaky-exempt"
    || verdict === "infra-refused-exempt"
    || verdict === "suite-never-ran-exempt"
    || verdict === "infra-race-exempt"
    || verdict === "suite-oom";
}

// ── 已确认的基建子类（AC2 / AC3：唯一允许进入 infra 预算的那一簇）───────────────────────────────────
//
// 判据是【独立佐证】，⛔ 不是日志里的任何单个标记：
//   · `oom`     —— 本轮 per-run cgroup 证据 `oom_kill>0`（内核计数器，与 suite 日志独立）；
//   · `refused` —— runner 的**结构化** `SUITE-NOT-RUN branch=<name>` 行（本轮明知没跑，且点得了名）；
//   · `race`    —— fan-in 的**结构化** `step=validated-candidate-stale`（develop 在验证窗口内前进）。
// ⛔ 单独不算的（AC2 负控制，逐条有测试）：`suite-watchdog` 伪阶段 token、裸外部信号标记、
// 缺计划文件（`SUITE-INCOMPLETE missing>0` 但没有 OOM 证据）、以及「解析器一条失败也没读到」。
//
// ⇒ 一个独立的**词表 + 函数**，⛔ 不让「哪些 verdict 算已确认基建」散落在调用点各写一份（硬规则 5b）。
export type InfraSubtype = "oom" | "refused" | "race";

/** 已确认基建子类；⛔ 非确认取值一律 null（「未评估」与「已确认为基建」绝不共用取值，硬规则 3b）。 */
export function confirmedInfraSubtype(verdict: RetryExemptionVerdict): InfraSubtype | null {
  if (verdict === "suite-oom") return "oom";
  if (verdict === "infra-refused-exempt") return "refused";
  if (verdict === "infra-race-exempt") return "race";
  return null;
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
  /** gap-suite-infra-abort-retry-budget（AC2）：**已确认**基建子类。null = 未确认为基建（含
   *  「不是基建」与「判不出」——两者的区分在 `verdict` 上，⛔ 不压进这一个字段）。
   *  唯一消费者是 `readInfraBudget` 的记账臂：⛔ 不得用它替代 verdict 比较。 */
  infraSubtype?: InfraSubtype | null;
  /** gap-suite-infra-abort-retry-budget（AC1）：suite 未跑完的**本次读数**（planned/terminal/missing +
   *  可得的 abort/OOM 证据）。缺省 = 本轮不是 incomplete 轮（⛔ 与「读了、没有」区分，硬规则 6）。 */
  suiteIncomplete?: SuiteIncompleteEvidence;
}

/** suite **没跑完**的一轮的可核读数（AC1 要求随 not-evaluated 记录一起留下）。
 *
 *  每一项都是**证据**，⛔ 没有一项单独构成基建归因（AC2 的负控制逐条钉住这一点）：
 *    · `planned/terminal/missing` —— runner 的计划集完整性三态（`SUITE-INCOMPLETE` 行 / 计划清单载体）；
 *    · `oomKill`                 —— runner 在本轮日志行里自报的 OOM 数（`unknown` = 没读到，⛔ 不是 0）；
 *    · `abortMarkers`            —— 日志里的中止标记（`suite-watchdog` 伪阶段 / 外部信号）原样留证；
 *    · `partialFailingFiles`     —— 解析器在**没跑完**的日志里读到的失败文件。它⛔ 不是结论：没跑完的
 *      轮次里「谁红了」与「谁根本没跑」不可分，所以 `verdict` 仍是 `suite-incomplete` 而不是
   *      `own-defect-counted`（AC1 的「⛔ 不得仅因解析器没读到失败文件就报成文件级断言失败」的镜像）。 */
export interface SuiteIncompleteEvidence {
  /** runner 自报的成因 token（`SUITE-INCOMPLETE reason=`）。缺行 ⇒ 由 `completeness` 推得，取 "incomplete"。 */
  reason: "incomplete" | "oom-killed";
  planned: number | null;
  terminal: number;
  missing: number;
  oomKill: number | "unknown";
  /** `SUITE-PLAN` 行的 completeness token（`incomplete` / `not-evaluated` / `complete`）；null = 没读到。 */
  completeness: string | null;
  /** 日志里读到的中止标记（原样 token，⛔ 不是归因）。 */
  abortMarkers: string[];
  /** `suite-watchdog` 伪阶段 token 是否出现（AC2 负控制：单独出现不构成基建）。 */
  watchdog: boolean;
  /** 日志里读到的外部信号名（如 `SIGTERM`）；null = 没读到。 */
  signal: string | null;
  /** 没跑完的日志里解析器读到的失败测试文件（证据，⛔ 不是结论）。 */
  partialFailingFiles: string[];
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

/** 日志里的中止标记（AC1 的「可得的 abort 证据」半边）。⛔ 全是**证据**，⛔ 没有一项单独构成基建归因
 *  （AC2 负控制：`suite-watchdog` 伪阶段 token 与裸外部信号都不允许进入已确认基建预算）。
 *  读法按位置：只看日志行里的这两个形态，⛔ 不按提示词/注释里的词猜（硬规则 2）。 */
function suiteAbortMarkers(logText: string): { markers: string[]; watchdog: boolean; signal: string | null } {
  const text = String(logText ?? "");
  const markers: string[] = [];
  const watchdog = /suite-watchdog/.test(text);
  if (watchdog) markers.push("suite-watchdog");
  const signal = /(SIG[A-Z]+)/.exec(text)?.[1] ?? null;
  if (signal !== null) markers.push(`signal=${signal}`);
  if (/terminated by an external signal/.test(text)) markers.push("external-signal");
  return { markers, watchdog, signal };
}

/** 组装 suite 未跑完的读数（AC1）。三态来源各自保留：`SUITE-INCOMPLETE`（只在没跑全/被 OOM 杀时写）与
 *  `SUITE-PLAN`（绿轮也写）由 runner 写、解析器与 fan-in 同源（`worker-fan-in.ts` 的 extract*，⛔ 本函数
 *  不另写一份正则）。两行都没读到 ⇒ `missing:0 / planned:null`（缺值 = 未查，⛔ 不伪造成 0 个缺文件）。 */
export function suiteIncompleteEvidence(
  logText: string,
  marker: SuiteIncompleteReading | null,
  plan: SuitePlanReading | null,
): SuiteIncompleteEvidence {
  const abort = suiteAbortMarkers(logText);
  const partial = failingTestFilesFromSuiteLog(logText);
  return {
    reason: marker?.reason ?? "incomplete",
    planned: marker?.planned ?? plan?.planned ?? null,
    terminal: marker?.terminal ?? plan?.terminal ?? 0,
    missing: marker?.missing ?? plan?.missing ?? 0,
    oomKill: marker?.oomKill ?? plan?.oomKill ?? "unknown",
    completeness: plan?.completeness ?? null,
    abortMarkers: abort.markers,
    watchdog: abort.watchdog,
    signal: abort.signal,
    partialFailingFiles: partial,
  };
}

/** 未跑完那一轮的人可读读数（判词用：只报可核的量，⛔ 不做「基建/契约疑似」这类无所指的断言）。 */
function suiteIncompleteDetail(ev: SuiteIncompleteEvidence): string {
  const planned = ev.planned === null ? "unknown" : String(ev.planned);
  const abort = ev.abortMarkers.length > 0 ? `; abort markers: ${ev.abortMarkers.join(", ")}` : "";
  return `planned=${planned} terminal=${ev.terminal} missing=${ev.missing} oomKill=${ev.oomKill}${abort}`;
}

/** 重试豁免判定（纯结构性、不调 LLM、不写盘）。⛔ 只判 suite-red（非 suite red = merge 冲突 / typecheck / scoped-gate / ac-gate 等，天然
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
      // AC2 正对照：结构化竞态读数是**已确认基建**的一个具名子类（独立于 suite 日志文本的 fan-in 读数）。
      infraSubtype: "race",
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
        // AC2 正对照：runner 的**结构化**拒绝行（点得了名的 branch）是已确认基建的一个具名子类。
        infraSubtype: "refused",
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
  // ── gap-suite-infra-abort-retry-budget（AC1/AC2）─────────────────────────────────────────────────
  // suite **没有跑完**（runner 自己的完整性读数：`SUITE-INCOMPLETE` 行，或恒写的 `SUITE-PLAN` 行里
  // `completeness=incomplete`）。这一轮的结论是「未评估」：缺计划文件的那部分**根本没有结论**，
  // 于是「谁红了」与「谁没跑」不可分 ⇒ ⛔ 不得报成绿、⛔ 也不得报成文件级断言失败（即使解析器在残缺
  // 日志里读到了零星 `__PERFILE__ passed=false`——它只作证据进 `suiteIncomplete.partialFailingFiles`）。
  // 判据顺序有意如此：完整性先于失败归因。反过来的旧行为会把一次「跑了 11% 就被杀」的轮次按那 11%
  // 里的红点记成任务实现缺陷（gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-
  // of-files 的镜像形态：那边是「没跑完却报绿」，这边是「没跑完却报红」）。
  const incompleteMarker = extractSuiteIncompleteMarker(logText);
  const planMarker = extractSuitePlanMarker(logText);
  if (incompleteMarker !== null || planMarker?.completeness === "incomplete") {
    const evidence = suiteIncompleteEvidence(logText, incompleteMarker, planMarker);
    // 独立佐证（AC2 正对照）：本轮 per-run cgroup 证据 `oom_kill>0` ⇒ 成因是**已确认**的 OOM
    // （内核计数器，与 suite 日志互相独立）⇒ 升级为 `suite-oom`（具名子类 `oom`，进 infra 预算）。
    const memoryEvidence = readSuiteMemoryEvidence(root, suiteRunIdFromOutcome(outcome));
    if (memoryEvidence && memoryEvidence.oomKill > 0) {
      return {
        verdict: "suite-oom",
        infraSubtype: "oom",
        reason:
          `${suiteOomReason(memoryEvidence)} — the suite did not complete either (${suiteIncompleteDetail(evidence)}), ` +
          `so its file-level results carry no correctness conclusion`,
        failingTestFiles: [],
        signatures: [],
        recurredTasks: [],
        ...parseNote,
        suiteIncomplete: evidence,
      };
    }
    // ⛔ 没有独立佐证 ⇒ `suite-incomplete`（未评估）：不进 infra 预算，也不按实现缺陷计数。
    // 缺文件 / watchdog 标记 / 裸信号**单独**都不构成基建归因（AC2 负控制逐条钉住）。
    return {
      verdict: "suite-incomplete",
      infraSubtype: null,
      reason:
        `the suite did not complete (${suiteIncompleteDetail(evidence)}; completeness=${evidence.completeness ?? "unreadable"}) ` +
        `— files without a terminal record carry NO verdict, so this round is not-evaluated: neither a green ` +
        `run nor a file-level assertion failure can be reported from it. Missing files, a suite-watchdog ` +
        `stage token or a bare external-signal marker are NOT proof of an infrastructure cause; without ` +
        `independent corroboration (this round's per-run cgroup OOM evidence, a structured refusal, or a ` +
        `structured scheduling-race step) this round does not enter the confirmed-infrastructure budget` +
        (evidence.partialFailingFiles.length > 0
          ? `; the parser did read ${evidence.partialFailingFiles.length} failing file(s) in the partial log ` +
            `(${evidence.partialFailingFiles.slice(0, 5).join(", ")}${evidence.partialFailingFiles.length > 5 ? ", …" : ""}) ` +
            `but they are EVIDENCE, not a conclusion`
          : ""),
      failingTestFiles: [],
      signatures: [],
      recurredTasks: [],
      ...parseNote,
      suiteIncomplete: evidence,
    };
  }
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
        // AC2 正对照：本轮 per-run cgroup 证据是**独立佐证** ⇒ 具名子类 `oom`，进 infra 预算。
        infraSubtype: "oom",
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

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════
// ── 独立的、任务级、有界、可重启重算的 infra 重试预算（gap-suite-infra-abort-retry-budget AC3-AC6）───
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════
//
// 病（本任务要修的那一格）：已确认的基建失败此前**要么**被当成实现缺陷计数（`suite-oom` 旧行为：3 次
// 撞实现重试上限 ⇒ 一次环境事件被记成「任务修不好」），**要么**被完全豁免且**无上界**（`unrelated-flaky`
// / `infra-*` 臂：`count-and-retry` + `retryExempt` ⇒ 没有任何处理单元命中 ⇒ 永远重派）。两条路都不
// 回答「基建其实一直没修好，还要不要继续烧整会话」。
//
// 本段给出第三个答案：**独立的 infra 预算**。
//   · 有界       —— `INFRA_RETRY_BUDGET_DEFAULT = 1`：同一代内第一次已确认基建失败允许重试；**第二次**
//                   即停派（AC3）。数值是「一次重试」，不是拍脑袋的阈值（硬规则 4 推论三）。
//   · 独立       —— ⛔ 不碰 `RetryState.counts`（实现重试计数）；两条预算互不冲抵：基建失败不消耗实现
//                   预算（AC3 前半），实现失败也不消耗基建预算。
//   · 可重启重算 —— 完全不落新账本：**每次从两份耐久载体重新推导**（`.quay/worker-outcome.jsonl` 的尝试
//                   记录 + `.quay/task-status-events.jsonl` 的 resolve 边界）⇒ driver 重启后读数不变（AC4），
//                   重复扫描不会重复计数（去重键见下，AC6）。⇒ 无需新的 attempt journal（DoD 的条件）
//                   ——现有载体足够；单次尝试的**代**由其自身 `started_at`（派发时写下）决定，
//                   ⛔ 不查 `.quay/worker-dispatch.json` 那份可变的当前派发投影（AC5 第二半）。
//   · 代际边界   —— 最近一条 `needs-human → ready` 的 `kind=resolve` 转移（AC4）。resolve 同时保留既有的
//                   实现计数清零语义（`reconcileNeedsHumanWithDisk`，driver-filters.ts，⛔ 本段不改它）。
//   · 内部恢复梯 —— 一轮 worker 尝试内部降并发重跑的档位**不产生**额外的 outcome 记录 ⇒ 天然算作**一次**
//                   尝试（AC3 后半）。本函数按 outcome 记录计数，结构上不可能把档位算成尝试。
//
// 硬规则 3b 的落地：`evaluated:false`（载体读不出 / 边界时刻读不出）是一个**与任何结论不同形**的取值
// ⇒ 下游⛔ 不得把它当成「预算用尽」去停派，⛔ 也不得当成「没有基建失败」去无限重派。

/** 同一代内允许的**已确认基建**重试次数（一次）。第二次已确认基建失败 ⇒ 停派。 */
export const INFRA_RETRY_BUDGET_DEFAULT = 1;

/** 一条计入/排除的尝试读数。 */
export interface InfraBudgetAttempt {
  runId: string | null;
  /** 尝试起点（严格比较键）。 */
  startedAt: string | null;
  ts: string | null;
  verdict: RetryExemptionVerdict;
  /** 已确认基建子类；null = 本轮不是已确认基建事件。 */
  subtype: InfraSubtype | null;
}

/** 代际边界（`resolve` 事件，或 genesis = 这个任务从来没有 resolve 事件）。 */
export interface InfraBudgetGeneration {
  kind: "resolve" | "genesis";
  /** 稳定身份串：`eventId:<id>` / `epoch:<carrierEpoch>#seq:<n>` / `order:<n>` / `genesis`。⛔ 不含
   *  重算会漂的量（时间戳只用于严格比较，不作为身份）。 */
  id: string;
  eventId: string | null;
  carrierEpoch: string | null;
  seq: number | null;
  order: number | null;
  /** 边界时刻（ISO）。`kind==="genesis"` ⇒ null（没有边界可比）。 */
  at: string | null;
}

/** 一次 infra 预算读数的完整输出（AC6：边界 / 计入排除计数 / verdict 类 / ambiguous / 剩余预算全在里面）。 */
export interface InfraBudgetReading {
  /** false = 无法安全地划代（载体读不出 / 边界缺 `at`）⇒ 下游必须按「未评估」处理。 */
  evaluated: boolean;
  reason: string | null;
  /** 本代的预算（缺省 1）。 */
  budget: number;
  /** `allow-retry` = 本代内还可以再试；`park` = 预算已用尽（第二次已确认基建失败）；`not-evaluated`。 */
  kind: "allow-retry" | "park" | "not-evaluated";
  generation: InfraBudgetGeneration;
  /** 本代（边界之后、起点严格大于边界）的尝试，按载体序。 */
  included: InfraBudgetAttempt[];
  includedCount: number;
  /** 其中「已确认基建」的条数。 */
  confirmedCount: number;
  /** 已确认基建的具名子类计数（`oom` / `refused` / `race`）。 */
  confirmedSubtypes: Record<string, number>;
  /** 本代全部 verdict 的计数（证明「计入的到底是什么」）。 */
  verdictCounts: Record<string, number>;
  /** 边界**之前**（上一代）的尝试条数。 */
  excludedPreReset: number;
  /** 其中已确认基建的条数（「重置之前确实有过基建失败」可读）。 */
  excludedPreResetConfirmed: number;
  /** 起点读不出 / 恰好落在边界上的尝试——⛔ 不被静默算进任何一代（AC5）。 */
  ambiguous: Array<{ runId: string | null; startedAt: string | null; ts: string | null; reason: string }>;
  /** 内容重复的行（同 `run_id|started_at|ts`）——重复扫描 / 载体被重复追加时只计一次（AC6）。 */
  duplicateRecords: number;
  /** 载体里读不懂的行数（原样计数，⛔ 静默丢弃）。 */
  corruptLines: number;
  /** 剩余预算（`budget - confirmedCount`，下限 0）；未评估 ⇒ null。 */
  remaining: number | null;
  /** 一句可读的证据摘要（park 注记直接用它；⛔ 不含无依据的定性断言）。 */
  summary: string;
}

/** 尝试的稳定身份（去重键）。两个都缺的记录仍能被去重（同一行重复出现 ⇒ 同键 ⇒ 只计一次）。 */
function attemptIdentity(runId: string | null, startedAt: string | null, ts: string | null): string {
  return `${runId ?? "-"}|${startedAt ?? "-"}|${ts ?? "-"}`;
}

/**
 * 推导该任务**当前代**的 infra 预算读数。纯读：⛔ 不写盘、⛔ 不建载体、⛔ 不碰运行时状态。
 *
 * @param opts.budget          本代预算（缺省 `INFRA_RETRY_BUDGET_DEFAULT`）。
 * @param opts.currentOutcome  本轮 outcome（可缺：它通常已在载体里，去重后只计一次；给它是为了**没落地
 *                             到载体**的单测/调用路径也能得到正确读数）。
 * @param opts.currentJudgment 本轮已算出的判定（给了就不重算——保证「驱动据此动作的那一个分类」与
 *                             「预算据此记账的那一个分类」是同一个，⛔ 不出现两份判定）。
 */
export function readInfraBudget(
  root: string,
  taskId: string,
  opts: { budget?: number; currentOutcome?: unknown; currentJudgment?: RetryExemptionJudgment } = {},
): InfraBudgetReading {
  const budget =
    typeof opts.budget === "number" && Number.isInteger(opts.budget) && opts.budget >= 0
      ? opts.budget
      : INFRA_RETRY_BUDGET_DEFAULT;
  const boundaryReading = readResolveGenerationBoundary(root, taskId);
  const carrier = exitedNotLandedOutcomeRecords(root, taskId);
  const boundary = boundaryReading.boundary;
  const generation: InfraBudgetGeneration = boundary
    ? {
      kind: "resolve",
      id:
        boundary.eventId !== null
          ? `eventId:${boundary.eventId}`
          : boundary.carrierEpoch !== null && boundary.seq !== null
            ? `epoch:${boundary.carrierEpoch}#seq:${boundary.seq}`
            : `order:${boundary.order}`,
      eventId: boundary.eventId,
      carrierEpoch: boundary.carrierEpoch,
      seq: boundary.seq,
      order: boundary.order,
      at: boundary.at,
    }
    : { kind: "genesis", id: "genesis", eventId: null, carrierEpoch: null, seq: null, order: null, at: null };

  const empty = (evaluated: boolean, reason: string | null, summary: string): InfraBudgetReading => ({
    evaluated,
    reason,
    budget,
    kind: evaluated ? "allow-retry" : "not-evaluated",
    generation,
    included: [],
    includedCount: 0,
    confirmedCount: 0,
    confirmedSubtypes: {},
    verdictCounts: {},
    excludedPreReset: 0,
    excludedPreResetConfirmed: 0,
    ambiguous: [],
    duplicateRecords: 0,
    corruptLines: carrier.corruptLines,
    remaining: evaluated ? budget : null,
    summary,
  });

  // ① 划定代际的前提：两份载体都读得出。读不出 ⇒ **未评估**（⛔ 不落 genesis 代去猜）。
  if (!boundaryReading.evaluated) {
    return empty(false, boundaryReading.reason, `infra budget not evaluated: ${boundaryReading.reason ?? "resolve boundary unreadable"}`);
  }
  if (!carrier.readable) {
    return empty(false, carrier.reason, `infra budget not evaluated: ${carrier.reason ?? "worker-outcome carrier unreadable"}`);
  }
  // 边界存在但时刻读不出 ⇒ 无法把尝试分到两侧 ⇒ 未评估（⛔ 把读不懂当「没有边界」）。
  let boundaryAtMs: number | null = null;
  if (boundary !== null) {
    const parsed = boundary.at === null ? NaN : Date.parse(boundary.at);
    if (!Number.isFinite(parsed)) {
      return empty(
        false,
        `resolve boundary (${generation.id}) carries no readable \`at\` timestamp`,
        `infra budget not evaluated: the latest resolve boundary ${generation.id} has no readable timestamp, so attempts cannot be placed on either side of it`,
      );
    }
    boundaryAtMs = parsed;
  }

  // ② 候选集：载体记录（载体序）+ 本轮 outcome（若不在载体里）。去重键 = run_id|started_at|ts。
  const candidates: Array<{ rec: ExitedNotLandedOutcomeRecord; isCurrent: boolean }> = [];
  const seen = new Set<string>();
  let duplicateRecords = 0;
  for (const rec of carrier.records) {
    const id = attemptIdentity(rec.runId, rec.startedAt, rec.ts);
    if (seen.has(id)) {
      duplicateRecords++;
      continue;
    }
    seen.add(id);
    candidates.push({ rec, isCurrent: false });
  }
  if (opts.currentOutcome && typeof opts.currentOutcome === "object") {
    const cur = opts.currentOutcome as { ts?: unknown; started_at?: unknown; dispatched_at?: unknown; run_id?: unknown };
    const startedAt =
      typeof cur.started_at === "string" && cur.started_at
        ? cur.started_at
        : typeof cur.dispatched_at === "string" && cur.dispatched_at
          ? cur.dispatched_at
          : null;
    const ts = typeof cur.ts === "string" ? cur.ts : null;
    const runId = typeof cur.run_id === "string" ? cur.run_id : null;
    const id = attemptIdentity(runId, startedAt, ts);
    if (!seen.has(id)) {
      seen.add(id);
      candidates.push({ rec: { raw: opts.currentOutcome, ts, startedAt, runId }, isCurrent: true });
    }
  }

  // ③ 逐条判代 + 判类。当前尝试用调用方**已算出**的判定（同一份分类器，同一个结果）。
  const included: InfraBudgetAttempt[] = [];
  const ambiguous: InfraBudgetReading["ambiguous"] = [];
  let excludedPreReset = 0;
  let excludedPreResetConfirmed = 0;
  const confirmedSubtypes: Record<string, number> = {};
  const verdictCounts: Record<string, number> = {};
  for (const { rec, isCurrent } of candidates) {
    const startMs = rec.startedAt === null ? NaN : Date.parse(rec.startedAt);
    if (!Number.isFinite(startMs)) {
      ambiguous.push({
        runId: rec.runId,
        startedAt: rec.startedAt,
        ts: rec.ts,
        reason: "attempt start timestamp missing or unparseable (started_at / dispatched_at)",
      });
      continue;
    }
    const judgment =
      isCurrent && opts.currentJudgment
        ? opts.currentJudgment
        : judgeRetryExemption(root, taskId, rec.raw);
    const subtype = confirmedInfraSubtype(judgment.verdict);
    if (boundaryAtMs !== null) {
      // 严格比较（AC5）：起点**等于**边界时刻的尝试既不属于上一代也不属于这一代 ⇒ ambiguous。
      if (startMs === boundaryAtMs) {
        ambiguous.push({
          runId: rec.runId,
          startedAt: rec.startedAt,
          ts: rec.ts,
          reason: "attempt started exactly at the resolve boundary (strict comparison cannot place it in either generation)",
        });
        continue;
      }
      if (startMs < boundaryAtMs) {
        excludedPreReset++;
        if (subtype !== null) excludedPreResetConfirmed++;
        continue;
      }
    }
    included.push({ runId: rec.runId, startedAt: rec.startedAt, ts: rec.ts, verdict: judgment.verdict, subtype });
    verdictCounts[judgment.verdict] = (verdictCounts[judgment.verdict] ?? 0) + 1;
    if (subtype !== null) confirmedSubtypes[subtype] = (confirmedSubtypes[subtype] ?? 0) + 1;
  }

  const confirmedCount = included.filter((a) => a.subtype !== null).length;
  const remaining = Math.max(0, budget - confirmedCount);
  const kind: InfraBudgetReading["kind"] = confirmedCount > budget ? "park" : "allow-retry";
  const genText =
    generation.kind === "resolve"
      ? `generation=${generation.id} (needs-human→ready resolve at ${generation.at}${generation.carrierEpoch !== null ? `, carrierEpoch=${generation.carrierEpoch}` : ""}${generation.seq !== null ? `, seq=${generation.seq}` : ""})`
      : "generation=genesis (this task has no needs-human→ready resolve event on the carrier)";
  const subText = Object.keys(confirmedSubtypes).length > 0
    ? ` [${Object.entries(confirmedSubtypes).map(([k, v]) => `${k}=${v}`).join(", ")}]`
    : "";
  const verdictText = Object.keys(verdictCounts).length > 0
    ? `; verdicts: ${Object.entries(verdictCounts).map(([k, v]) => `${k}=${v}`).join(", ")}`
    : "";
  const ambiguousText = ambiguous.length > 0 ? `; ambiguous=${ambiguous.length}` : "";
  const base =
    `infra budget: ${genText}; included=${included.length} attempt(s)${verdictText}; ` +
    `confirmed-infra=${confirmedCount}/${budget}${subText}; excluded-pre-reset=${excludedPreReset}` +
    `${excludedPreResetConfirmed > 0 ? ` (confirmed-infra=${excludedPreResetConfirmed})` : ""}` +
    `${ambiguousText}; duplicate-records=${duplicateRecords}; remaining=${remaining}`;
  const summary = kind === "park"
    ? `${base} — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; ` +
      `the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), ` +
      `and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget`
    : `${base} — one bounded retry is allowed inside this generation; confirmed infra failures do not consume the ordinary implementation retry budget`;
  return {
    evaluated: true,
    reason: null,
    budget,
    kind,
    generation,
    included,
    includedCount: included.length,
    confirmedCount,
    confirmedSubtypes,
    verdictCounts,
    excludedPreReset,
    excludedPreResetConfirmed,
    ambiguous,
    duplicateRecords,
    corruptLines: carrier.corruptLines,
    remaining,
    summary,
  };
}

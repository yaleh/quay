// goal-sufficiency-judge.ts — 第一层充分性判官（机械可证部分 + 语义半 + 确定性缓存）。
//
// MIGRATED OUT of goal-driver.ts (tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines):
// `goalSufficiencyVerdict` / `parseSemanticSufficiencyVerdict` / `buildSufficiencyPrompt` /
// `sufficiencyCacheKey` / the cache carrier / `semanticSufficiencyVerdict{,Detail}` are one cohesive
// cluster (同一条 prompt → 判定 → 缓存 → 三态 + 成因 的链). goal-driver.ts re-exports every name
// below, so its public import surface is unchanged.
//
// ⛔ 判定语义逐字未改（纯搬移）：not-evaluated 的三成因、not-evaluated 永不入缓存、
//    两次采样不一致不取多数票的守卫都在搬来的注释里。
//
// ⚠️ `parseSemanticSufficiencyVerdict` 随簇一起搬来（`sampleSemanticSufficiency` 在同一模块里调它）。
//    它的 ownership 回归 `packages/quay/test/verdict-parse-ownership.test.mjs` 的 GOAL_DRIVER 常量
//    因此改为指向本文件——该测试量的是「薄包装委托 parseBinaryVerdict」，不是某个路径。

import { createHash } from "node:crypto";
import { runAsync, launchArgv, parseBinaryVerdict } from "./driver-runtime.ts";
import { exitConditionsText, hasExitConditions, scopeSections } from "./goal-body-sections.ts";
import { readCacheMap, writeCacheMap } from "./goal-judge-cache.ts";
import { SUFFICIENCY_TIMEOUT_MS } from "./goal-driver-limits.ts";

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

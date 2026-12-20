// probe-routine.ts — the generic bridge that turns a DECLARED routine (`.quay/config.yml`
// `loop.routines:` entry with a `probe:`) into a live Layer-1b `RoutineSpec` that a resident driver
// actually runs. This is SPEC-capability-planes-and-mechanism-lifecycle §5.2's `llmProbeRoutine`
// (选定的落地项 1「probe 轨道机械化」), minus the invented `probe-driver` kind §5.1 ruled out.
//
// WHY THIS EXISTS（实测，SPEC §2.3）: the probe track was never mechanically wired. Its only caller
// was fast-mode-tick-core.md's A14 — a layer that has since been RETIRED — and its "last run"
// state was maintained by PROSE handed to an LLM (`run-routines.js:29` tells an agent to write the
// epoch-ms back into `.quay/routine-last-run.json`). Measured consequence: that file held ONE key
// with an mtime of 2026-08-12, i.e. the track had been dead for weeks with nothing able to say so
// (硬规则 9: 守与不守在记录上无法区分). Meanwhile `.quay/config.yml` still declared four routines
// whose triggers (`every(N)`) belong to the retired iteration counter ⇒ they could never fire.
//
// THE FIVE STEPS (SPEC §5.2's target shape — four parts already existed):
//   ① readProbeSpec(probe)            — existing (read-probe-spec.ts); unreadable ⇒ not-evaluated
//   ② spawn a fresh-context agent     — existing (launchArgv + runAsync)
//   ③ FILE-ONLY guard                 — existing (probe-write-guard.ts, shared with meta-driver)
//   ④ record structured findings      — THIS module: append to a queryable carrier
//   ⑤ Fact[]                          — existing (driver-runtime.ts Layer 1b)
//
// WHAT THIS MODULE ADDS ON TOP OF SPEC §5.2, and why:
//   - **Durable last-run** (`.quay/routine-last-run.json`). `runResidentQualityGateLoop`'s own
//     `lastRun` map is IN-MEMORY (quality-gate-driver.ts:1042) ⇒ every driver restart re-fires every
//     interval routine. For a cheap mechanical reading that is harmless; for a deep scan that spawns
//     LLM sub-agents on a ~2000-entity corpus it is a cost bug (the driver respawns whenever its
//     watched sources change). So the routine consults/updates a persisted window itself, and says
//     so in the Fact (never a silent skip).
//   - **Shard reporting**: the probe's output contract carries `shards`/`inventory`, and the carrier
//     records them, so "the deep mode ran (N shards)" is distinguishable from "one agent skimmed".
//
// ⛔ NOT a hot-path gate (the `gap-fan-in-remove-archguard-gate` lesson): nothing here is called by
// fan-in / scoped-gate / any per-task path. The ONLY caller is the quality driver's routine table.
//
// Usage (production): `probeRoutinesFromConfig(root, opts)` → RoutineSpec[] → the caller appends
// them to its Layer-1b routine table. Tests import the pure functions directly.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import YAML from "yaml";
import { intervalMinutesOf, parseTrigger } from "./routine-scheduler.ts";
import { readProbeSpec } from "./read-probe-spec.ts";
// ③c 前置：探针声明的 fallback 必须真的可运行。两个探针曾把 2026-09-07 归档的 `git-lens-*.ts`
// 当作 fallback 路径 ⇒ 无 archguard 的主机走到 ERR_MODULE_NOT_FOUND ⇒ 空 findings 被记成
// 「跑过、没发现问题」（硬规则 3b）。判定只此一份实现，本模块只调用它。
import { checkProbeFallbacks } from "./probe-fallback-path-check.ts";
import { launchArgv, resolveKernelPluginRoot, runAsync } from "./driver-runtime.ts";
import { attributeProbeWriteViolations, snapshotTrackedChanges } from "./probe-write-guard.ts";
// 载体批量追加的函数体是共享的，不在此重写（semantic-dedup-scan finding `jsonl-batch-appenders`，
// 硬规则 5b）。gate-script-base 只 import node 内建模块，⛔ 不会引入下面注释里那条环。
import { appendJsonlRecords } from "./gate-script-base.ts";
// 机械立案步（AC5/AC6）：三道闸与 finding→任务 的形状判据都复用 routine-file-gate.ts 的单一实现，
// ⛔ 不在这里另写一份质量/去重/限流判据。该模块只 import gate-script-base，无环
// （⛔ 不可改 import meta-driver.ts：quality-gate-driver → probe-routine → meta-driver → quality-gate-driver
//  正是 probe-write-guard 当初被拆出去要消掉的那个环）。
import {
  boardKeys,
  classifyExecutionProbeResult,
  countRecentFilings,
  escalationKey,
  escalationMarkerByKey,
  findingKey,
  foldProbeReportedValue,
  gateEscalation,
  gateFinding,
  hasRequestedAction,
  producerGate,
  readProducerMapping,
  recurrenceByKey,
  recurrenceOrder,
  remedyGatesProducer,
  REMEDY_AVAILABILITY_VALUES,
  renderRoutineTaskBody,
  resolveTaskCliEntry,
  routineFindingCandidateText,
  routineQuotaDecision,
  routineTaskId,
  routineConceptKey,
  collisionEscapeId,
  COLLISION_ESCAPE_MAX,
  repeatRejectionDecision,
  throttleRejectionStreakByKey,
} from "./routine-file-gate.ts";
import type { BoardKeys, DedupReading, ExecutionProbeDecl, RemedyAvailability, RepeatRejectionReading, ThrottleStreak } from "./routine-file-gate.ts";
// routine 配额配置面（gap-routine-quota-canonical-config-and-policy-gate 新增）：本例程的真实立案
// K / 全局天花板从 drivers.yml 的 `routine_quota` 段读出，⛔ 不再用 routine-file-gate 的孤儿字面量
// DEFAULT_RATE 兜底（gap-routine-quota-consumer-convergence 的 consumer convergence）。
// gap-routine-quota-window-ms-parsed-but-inert 再把【窗口】也收口进来：`window_ms` 此前解析出来却无人
// 消费（两个立案计数点各自引用常量 FILING_WINDOW_MS）⇒ 改 `window_ms` 静默无效。现在窗口同样从本面读。
import { DEFAULT_ROUTINE_QUOTA_WINDOW_MS, routineK, routineGlobalCeiling, routineWindowMs } from "./driver-config.ts";
import type { Fact, FactOutcome, RoutineSpec } from "./driver-runtime.ts";

/** 结构化 finding 的载体（追加式 JSONL）。登记在任务 ## Touches 里 ⇒ 是**可查的落地产物**，
 *  ⛔ 不是 gitignored 的运行时字节（`.gitignore` 未列它；同族先例 `.quay/it0-split-or-commit-…jsonl`）。 */
export const ROUTINE_FINDINGS_REL = path.posix.join(".quay", "routine-findings.jsonl");
/** 持久 last-run 表（`{ "<routine>": <epoch-ms> }`，merge 写回）。 */
export const ROUTINE_LAST_RUN_REL = path.posix.join(".quay", "routine-last-run.json");

/** 探针 spawn 的 role 名（`launchArgv(role, …)` → profiles.yml → launcher/model/-n）。
 *  ⚠️ 刻意复用既有 role，不新造 `probe-runner`：role 表由 quay-init 的 profiles 模板同步，
 *  而该模板的「覆盖全部 driver 请求的 role」检查正由 in-flight 任务
 *  `gap-quay-init-profiles-template-omits-every-role-the-drivers-request` 落地——此刻新增 role
 *  会在两个任务合流后让那条检查对**未在本任务 Touches 内的 quay-init.sh** 报红。
 *  `meta-driver` 的语义与其注释（「例程的语义半，短命 claude -p，每轮全新上下文」）正是本模块所做的事。 */
export const PROBE_ROLE_DEFAULT = "meta-driver";

/**
 * WHO DRIVES the probe track — carried on every emitted Fact so the runtime record names its own
 * owner instead of leaving a reader to infer it from the driver's source or from prose.
 *
 * ONE value, one place: this module is the probe track's only assembly point (`probeRoutinesFromConfig`
 * is called by exactly one production caller), so the owner is a property of THIS seam, not of each
 * declaration. `architecture-analysis` is the case that motivated it
 * (gap-architecture-analysis-effective-schedule-contract): the config declared `every(10)`, the driver
 * default-assembled `interval:1440m`, and NOTHING in the runtime record said which declaration had
 * actually been in force — so «declared but never due» and «driven daily» produced the same-shaped
 * readings (硬规则 3b/9).
 */
export const PROBE_TRACK_OWNER = "quality-gate-driver";

/** WHERE an assembled declaration came from — the two paths a routine can enter the driver's table by.
 *  They are different facts: `loop.routines` = the workspace declared it and the driver drove it;
 *  `default-assembly` = the workspace did NOT supply a drivable declaration and the driver's own
 *  default took over. Before this field existed, «the config's declaration was rejected and the
 *  default replaced it» was invisible in the runtime record. */
export type RoutineDeclarationSource = "loop.routines" | "default-assembly";

/** The trigger state of ONE probe fact — a STRUCTURED field, so a consumer never has to sniff the
 *  reason text (硬规则 2). Enumerated, never boolean:
 *    fired   — the routine was DUE and the probe was spawned (whatever the spawn produced);
 *    not-due — DUE evaluation said "not yet" (durable last-run window); ⛔ not a failure;
 *    blocked — it was due but did NOT spawn, for a named upstream reason (halt / instrument absent /
 *              unreadable spec / declared fallback not runnable / no argv). ⛔ not "not due" (the
 *              window is not what stopped it) and ⛔ not "ran".
 *  A routine that is not in the table at all emits no fact — «disabled» is the ABSENCE of a
 *  declaration, read by the schedule-conformance check, ⛔ never a value this module invents. */
export type ProbeTriggerState = "fired" | "not-due" | "blocked";

/** FILE-ONLY 违约扫描里**豁免**的路径前缀。旧 routines 契约（plugin/skills/routines/SKILL.md）
 *  就允许例程新增 tasksDir 文件；共享检出里 tasks/*.md 也正被别的 driver 持续改写
 *  ⇒ 不豁免它会让每一次真实运行都因**别人的**写入而违约（假阳性）。
 *  ⚠️ 2026-12-21（gap-meta-probe-write-guard）：这份 allowlist 是本文件的**旧补丁**——同一缺陷在
 *  meta-driver 上同样成立（`tasks/*.md` 之外还有 `.quay/` 载体）。单一真源已上移到
 *  `probe-write-guard.ts` 的 `EXTERNALLY_WRITTEN_PREFIXES`（tasks/goals/adr/meta/.quay），
 *  下面这段豁免逻辑已改由 `attributeProbeWriteViolations` 承担，⛔ 不再各带一份。 */

// ── 配置读取（kernel 侧；形状与 suite-params.ts 同族）────────────────────────────────────────────
// 为什么在这里读 YAML 而不是 import packages/quay/src/loop-params.ts：kernel（plugin/scripts）在
// 第三方工作区里与 packages/quay/src 不同源（可能只有 plugin/ 一份）——suite-params.ts 已为同族
// 需求立了这个先例。⚠️ 代价是「第二个读者」，故 trigger 文法复用 routine-scheduler.parseTrigger
// （唯一文法实现），且 plugin/test/probe-routine.test.mjs 用同一批 fixture 对 readLoopParams
// 做 no-drift 断言（形状分歧会被那条用例抓住）。

/** 一条声明式 routine（与 loop-params.ts 校验的名字段同名）。
 *
 *  `routine`（task gap-quay-task-semantic-maintenance-routine）：第三种动作形态——声明一条**内建的
 *  TS 例程**（名字指向本 kernel 已实现的一条 Layer-1b 例程），与 `probe:`（派 fresh-context agent）
 *  和 `dispatch:`（legacy 魔法串）并列。⛔ 本模块**不**解析内建例程的名字表（那是 quality driver 的
 *  装配点）：这里只负责把**声明**读直，含它自带的参数（`options`，闭集解析在例程自己那里，
 *  这样 kernel 读者不必知道 task-semantic 的每一个旋钮）。
 *  `options` 里**不含** name/trigger/probe/dispatch/routine 这些动作键——它们已有具名字段，
 *  留在 options 里会让同一个量出现两处（硬规则 5b）。 */
export interface RoutineDecl {
  name: string;
  trigger: string;
  probe: string | null;
  dispatch: string | null;
  /** 内建 TS 例程名（`routine: <name>`）；`null` = 本条不是内建例程声明。 */
  routine: string | null;
  /** 本条声明的其余键（内建例程自己的参数）。⛔ 不是「未识别键」垃圾桶：解析是例程侧的闭集。 */
  options: Record<string, unknown>;
}

/** 读 `.quay/config.yml` 的 `loop.routines:`。**无该节 ⇒ `[]`**（本节可选，同 suite-params 的契约）。
 *  YAML 坏 / 节形状坏 / 单条形状坏 ⇒ **fail-closed throw**（⛔ 不静默降级成「没有 routine」）。 */
export function readRoutinesConfig(workspaceRoot: string): RoutineDecl[] {
  const configPath = path.join(workspaceRoot, ".quay", "config.yml");
  if (!fs.existsSync(configPath)) return []; // 无统一 config ⇒ 本节不存在（branch-B 工作区不归本读者管）
  let parsed: unknown;
  try {
    parsed = YAML.parse(fs.readFileSync(configPath, "utf8"));
  } catch (e) {
    throw new Error(`FAIL-CLOSED: .quay/config.yml is malformed YAML — ${(e as Error).message}`);
  }
  const loop = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).loop : undefined;
  if (loop === undefined || loop === null) return [];
  if (typeof loop !== "object" || Array.isArray(loop)) {
    throw new Error(`FAIL-CLOSED: .quay/config.yml 'loop:' must be a mapping (got ${Array.isArray(loop) ? "array" : typeof loop})`);
  }
  const raw = (loop as Record<string, unknown>).routines;
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`FAIL-CLOSED: .quay/config.yml 'loop.routines:' must be an array (got ${typeof raw})`);
  }
  return raw.map((r, i) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) {
      throw new Error(`FAIL-CLOSED: .quay/config.yml loop.routines[${i}] must be a mapping`);
    }
    const rec = r as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    if (!name) throw new Error(`FAIL-CLOSED: .quay/config.yml loop.routines[${i}] needs a non-empty string 'name'`);
    if (typeof rec.trigger !== "string") {
      throw new Error(`FAIL-CLOSED: .quay/config.yml loop.routines[${i}] ('${name}') needs a string 'trigger'`);
    }
    // 文法单一实现：routine-scheduler.parseTrigger 对非法 trigger 抛错（fail-closed）。
    try { parseTrigger(rec.trigger); } catch (e) {
      throw new Error(`FAIL-CLOSED: .quay/config.yml loop.routines[${i}] ('${name}') — ${(e as Error).message}`);
    }
    const probe = typeof rec.probe === "string" && rec.probe.trim() ? rec.probe.trim() : null;
    const dispatch = typeof rec.dispatch === "string" && rec.dispatch.trim() ? rec.dispatch.trim() : null;
    const routine = typeof rec.routine === "string" && rec.routine.trim() ? rec.routine.trim() : null;
    if (!probe && !dispatch && !routine) {
      throw new Error(`FAIL-CLOSED: .quay/config.yml loop.routines[${i}] ('${name}') needs 'probe' (DIR-056), 'dispatch' (legacy), or 'routine' (built-in TS routine)`);
    }
    // 动作键之外的键 = 内建例程自己的参数（解析是例程侧的闭集，⛔ 不是「未识别键」垃圾桶）。
    const options: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rec)) {
      if (key === "name" || key === "trigger" || key === "probe" || key === "dispatch" || key === "routine") continue;
      options[key] = value;
    }
    return { name, trigger: rec.trigger.trim(), probe, dispatch, routine, options };
  });
}

/** 从声明里挑出**本机制能驱动**的（有 `probe:` 且 trigger 是两层模式的时间量 `interval:<N>m`）。
 *  其余逐条给出**可见的**跳过理由（⛔ 不静默丢；硬规则 3b）：
 *   - `every(N)` 依赖已退役的迭代计数（ADR-022）⇒ 两层模式下永不 due；
 *   - `on(<event>)` 需要事件生产者，当前无人发布这些事件名；
 *   - 只有 `dispatch:` 的旧形态归 legacy 派发器，不由本机制承接。 */
export function selectProbeRoutines(decls: readonly RoutineDecl[]): {
  probes: RoutineDecl[];
  skipped: { name: string; trigger: string; reason: string }[];
} {
  const probes: RoutineDecl[] = [];
  const skipped: { name: string; trigger: string; reason: string }[] = [];
  for (const d of decls) {
    const t = parseTrigger(d.trigger);
    // 内建 TS 例程声明（`routine:`）由它自己的装配点承接，⛔ 不是「本机制没看见」：给一条具名理由，
    // 让「probe 轨道跳过了它」与「没人声明过它」在读数上不同形（硬规则 3b）。
    if (d.routine) {
      skipped.push({ name: d.name, trigger: d.trigger, reason: `'routine: ${d.routine}' — a built-in TS routine is assembled by its own host (not by the probe track)` });
      continue;
    }
    if (!d.probe) {
      skipped.push({ name: d.name, trigger: d.trigger, reason: "no 'probe:' — legacy 'dispatch:' form is not hosted here" });
      continue;
    }
    if (t.kind !== "interval") {
      skipped.push({ name: d.name, trigger: d.trigger, reason: `trigger kind '${t.kind}' — only 'interval:<N>m' is a two-layer quantity the driver can evaluate` });
      continue;
    }
    probes.push(d);
  }
  return { probes, skipped };
}

// ── 探针输出的解析（结构化 finding 契约，见 plugin/probes/semantic-dedup-scan.md）─────────────────

/** 一条结构化 finding（AC2 ③：**具体文件路径 + 函数名 + 判定理由**，⛔ 不是一个绿/红布尔）。 */
export interface ProbeFinding {
  id: string | null;
  kind: string | null;
  symbols: string[];
  files: string[];
  verdict: string | null;
  rationale: string;
  suggestedAction: string | null;
  /** 探针点名的产出者/主体（探针契约可选带；`plugin/probes/freshness-refresh.md` 的 finding 带
   *  `producer`）。⛔ `null` = 没点名，与「点名了但没登记」不同形（硬规则 3b）。 */
  producer: string | null;
  /** 探针点名的**跟踪主体**（`GOAL-009-AC-NNN`）。与 `producer` 分开：一个产出者可拥有多个主体，
   *  而升级面的去重键是**主体**（「不重复立案同一主体」）。⛔ `null` = 探针没报，不是某个默认值。 */
  subject: string | null;
  /** 主体此刻的新鲜度余量（`K - d`），**探针契约里本来就有的字段**（`plugin/probes/freshness-refresh.md`
   *  的 finding 输出含 `margin`/`k`/`fraction`/`threshold`；本仓此前只解析 id/kind/symbols/…，把它**丢掉**了）。
   *  ⛔ `null` = 探针没报这个字段，与「报了 0」「报了负数」都不同形（硬规则 3b）：`repeatRejectionDecision`
   *  的第二个前提读的就是它，而 `null` 让那条判定落 `evaluated:false`，⛔ 不退化成「不越界」。 */
  margin: number | null;
}

export interface ParsedProbeOutput {
  findings: ProbeFinding[];
  /** 形状读不懂的 finding 条数（⛔ 与「没有 finding」不同形；硬规则 3b）。 */
  malformed: number;
  /** 探针自报的分片数（深模式 = 多个 fresh-context agent 各自核实一批；null = 未自报）。 */
  shards: number | null;
  /** 探针自报的全量实体清单规模（`{<surface>: <count>}`）。 */
  inventory: Record<string, number> | null;
  notes: string | null;
}

/** 字符串感知的「平衡花括号切片」扫描：返回文本里所有**顶层** `{…}` 片段（按出现顺序）。
 *  用于 agent 在 JSON 前后夹了散文、或一次打了多个对象的情形——只做**选取**（挑 agent 自己打出来的
 *  那一个），⛔ 不合成、不修补、不猜字段。 */
export function balancedObjectSlices(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (c === "\\") { esc = true; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === "{") { if (depth === 0) start = i; depth += 1; continue; }
    if (c === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) { out.push(text.slice(start, i + 1)); start = -1; }
      if (depth < 0) depth = 0;
    }
  }
  return out;
}

/** 从**任意**探针 stdout 里取出那一个 JSON 对象。读不出 ⇒ null（调用方记 failed，⛔ 不猜）。
 *  依次尝试：围栏块 → 整段 → 第一个 `{` 到最后一个 `}` → 每个顶层平衡 `{…}` 切片（按序）。
 *  多个候选都能解析时，**优先带 `findings` 键的那个**（探针契约的主字段），否则取第一个。 */
function extractJsonObject(stdout: string): unknown | null {
  const text = String(stdout ?? "").trim();
  if (!text) return null;
  const candidates: string[] = [];
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidates.push(fence[1].trim());
  candidates.push(text);
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  candidates.push(...balancedObjectSlices(text));
  const parsed: unknown[] = [];
  for (const c of candidates) {
    try {
      const j = JSON.parse(c);
      if (j && typeof j === "object" && !Array.isArray(j)) parsed.push(j);
      else if (Array.isArray(j)) parsed.push({ findings: j }); // 只给数组的探针也认（宽容但形状明确）
    } catch { /* 试下一个候选 */ }
  }
  if (parsed.length === 0) return null;
  return parsed.find((p) => Array.isArray((p as Record<string, unknown>).findings)) ?? parsed[0];
}

const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => String(x).trim()) : [];

/** 解析探针输出。整体读不出 ⇒ null；逐条 finding 读不懂 ⇒ 计入 `malformed`（⛔ 不静默丢）。 */
export function parseProbeFindings(stdout: string): ParsedProbeOutput | null {
  const obj = extractJsonObject(stdout) as Record<string, unknown> | null;
  if (!obj) return null;
  const rawFindings = Array.isArray(obj.findings) ? obj.findings : [];
  const findings: ProbeFinding[] = [];
  let malformed = 0;
  for (const raw of rawFindings) {
    const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null) as Record<string, unknown> | null;
    if (!r) { malformed += 1; continue; }
    const files = strArray(r.files);
    const symbols = strArray(r.symbols);
    const rationale = typeof r.rationale === "string" ? r.rationale.trim() : "";
    // AC2 ③ 的三要素缺一 ⇒ 不是一条可用的 finding（计入 malformed，⛔ 不伪装成通过）。
    if (files.length === 0 || symbols.length === 0 || rationale.length === 0) { malformed += 1; continue; }
    findings.push({
      id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : null,
      kind: typeof r.kind === "string" && r.kind.trim() ? r.kind.trim() : null,
      symbols,
      files,
      verdict: typeof r.verdict === "string" && r.verdict.trim() ? r.verdict.trim() : null,
      rationale,
      suggestedAction: typeof r.suggestedAction === "string" && r.suggestedAction.trim() ? r.suggestedAction.trim() : null,
      producer: typeof r.producer === "string" && r.producer.trim() ? r.producer.trim() : null,
      subject: typeof r.subject === "string" && r.subject.trim() ? r.subject.trim() : null,
      // ⛔ 非有限数 / 非数 ⇒ null（「没报」），⛔ 不 `Number(...)` 兜成 0：0 是一个**合法读数**
      //    （正好在窗口边界上），把它与「探针漏了这个字段」合并会让越界判定静默反转（硬规则 3b）。
      margin: typeof r.margin === "number" && Number.isFinite(r.margin) ? r.margin : null,
    });
  }
  const inv = obj.inventory && typeof obj.inventory === "object" && !Array.isArray(obj.inventory)
    ? Object.fromEntries(
      Object.entries(obj.inventory as Record<string, unknown>)
        .filter(([, v]) => typeof v === "number" && Number.isFinite(v)),
    ) as Record<string, number>
    : null;
  return {
    findings,
    malformed,
    shards: typeof obj.shards === "number" && Number.isFinite(obj.shards) ? obj.shards : null,
    inventory: inv && Object.keys(inv).length ? inv : null,
    notes: typeof obj.notes === "string" && obj.notes.trim() ? obj.notes.trim() : null,
  };
}

// ── 机械立案步（AC5/AC6 of gap-ac214-fifth-crossing-routine-detects-but-nothing-acts）────────────
//
// THE MISSING HALF. Everything above ends at "append the finding to the carrier". Measured: 61
// finding records / 57 distinct findingIds landed there and **zero** became tasks (`grep -rl <id>
// tasks/` matched only the routine's own task quoting its output). The carrier had no consumer, so
// "the routine is running and has findings" was shaped exactly like "the gap is being handled" —
// which is the whole defect. This step closes it: actionable findings are FILED (⛔ not executed).
//
// ⛔ FILE-ONLY. The closing action for a filed task (re-running a cross-machine producer, fixing a
// defect) belongs to the dispatch chain. A routine that executes is the rogue-probe failure mode the
// probe specs forbid in prose; here it is bounded by construction — this function can only create
// `tasks/<id>.md`.

export interface FilingDisposition {
  findingId: string | null;
  taskId: string | null;
  accepted: boolean;
  /** 哪一道处置判据给的结论——⛔ 不合并成布尔（硬规则 3）；`producer` 单独一类，因为它是探针
   *  自身完整性问题（点名一个不存在的产出者），与「有产出者但被质量/去重/限流挡下」不同形；
   *  `blocked-repeat` 同理单独一类——「同一主体在该读数不变时已升级过」与 rate 限流不同形。 */
  gate: "action" | "producer" | "quality-dedup-rate" | "blocked-repeat" | "collision" | "filed";
  reason: string;
  /** 本条落哪条通道。`false` = 派发链（⛔ 与修复前逐字节同形）；`true` = 人可见通道
   *  （`needs-human` 升级，携带逐字补救）。被拒时恒为 false。 */
  escalate: boolean;
  /** 走人可见通道时，是**哪一种**升级（⛔ 两种不同形，硬规则 3）：
   *  `blocked` = 补救在本机不可执行（`remedyGatesProducer`）；`repeat-rejection` = 补救可执行、但
   *  主体 margin 为负而被限流闸连续拒下（`repeatRejectionDecision`）。非升级时 `null`。 */
  escalationForm?: "blocked" | "repeat-rejection" | null;
  /** ④ 的 id 派生规则。`null`/缺省 = 基名本身就是空的（寻常路径，⛔ 不落痕）；`hash-suffix` =
   *  基名被占、追加了 sha1(findingKey) 前 8 位；`collision-escape` = **连哈希后缀也被占**，按轮次
   *  时间戳派生了一个不会覆盖既有文件的新 id。落进载体的 `filing-round.id_derivation`（可审计的痕）。 */
  idRule?: "hash-suffix" | "collision-escape" | null;
  /** `collision-escape` 时被让开的那个（已存在的）id。 */
  escapedFrom?: string | null;
  /** 「连续被拒 ⇒ 人可见通道」那一次判定的**读数**（`escalationForm === "repeat-rejection"` 时才有）：
   *  逐字来自判定本身，⛔ 调用方不重新推导（硬规则 5b —— 重新解析字符串是第二份真相源）。 */
  repeatReading?: { priorRounds: number; gates: string[]; currentReason: string; margin: number } | null;
  /** 本条与**板上去重空间**的关系（`routine-file-gate.ts` 的 `DedupReading`：`novel` /
   *  `done-only` / `live` / `unknown` + 该判定的逐字理由）。**枚举，⛔ 不布尔** —— 它让载体区分
   *  「板上根本没这个键」「只有已关闭任务供给」「被一条未关闭任务供给」「拥有者状态读不出」四种形态；
   *  这四种在修复前**共用同一个拒绝**（任何键都挡），于是「把真去重关掉」与「修好 done 键沉淀」
   *  在载体上同形。quality 闸先拒时没有做过去重判定 ⇒ `null`（⛔ 不是「novel」）。 */
  dedup: DedupReading | null;
}

export interface FilingOptions {
  routine: string;
  probe: string;
  runId: string;
  ts: string;
  /** 载体路径（绝对）——rate 窗口从它自己的 `filing-round` 记录里读，⛔ 不另立一个计数器文件。 */
  carrierPath: string;
  /** 载体相对 root 的路径（写进任务体的逐字来源行）。 */
  carrierRel: string;
  /** 任务板目录（绝对）——dedup 闸从这里读既有 finding key。 */
  tasksDir: string;
  /** 板上的既有 finding 键（测试缝可覆盖；缺省 `boardKeys(tasksDir)`）。
   *  ⚠️ 缺省的 `BoardKeys` 里每个键**带它的拥有者状态**（本条任务的落点）；测试缝传一个裸 `Set`
   *  ⇒ 判定读作 `unknown`（fail-closed = 修复前逐字节的行为，⛔ 不是「没有重复」）。 */
  boardKeys?: Set<string> | BoardKeys;
  nowMs: number;
  /** rate 闸的上限（本窗口内允许立案的条数）。生产路径由 `llmProbeRoutine` 以 `routineK(root, 例程名)`
   *  从 drivers.yml 的 `routine_quota` 段读出（⛔ 不再是孤儿字面量 DEFAULT_RATE）。
   *  ⚠️ 若把本值取成 ≥ `globalCeiling`，`routineQuotaDecision` 的 min 不变式仍成立（全局先判）。 */
  k: number;
  /** 全部 routine 合计的全局窗口上限。**缺省 `Infinity` = 未提供 ⇒ 全局分支恒不触发、逐字保留迁移期
   *  行为**（既有 `selectFilings` 调用方与单测都不传它 ⇒ 行为逐字节不变）。生产路径由 `llmProbeRoutine`
   *  以 `routineGlobalCeiling(root)` 从 drivers.yml 读出——这是本任务关掉的「K×R 无上限增长」缺口。 */
  globalCeiling?: number;
  /** rate 窗口（ms）——两个 `countRecentFilings` 读数（per-routine 与全局）共用这一个尾窗宽度。
   *  **缺省 `DEFAULT_ROUTINE_QUOTA_WINDOW_MS`（24h）= 迁移期行为逐字节不变**（既有 `selectFilings`
   *  调用方与单测都不传它）。生产路径由 `llmProbeRoutine` 以 `routineWindowMs(root)` 从 drivers.yml
   *  的 `routine_quota.window_ms` 读出——这是本任务关掉的「`window_ms` 解析出来却无人消费」缺口。 */
  windowMs?: number;
  /** 登记在册的产出者集合。**三值**（见 producerGate 注释）：`undefined` = 本例程未声明登记面 ⇒
   *  该闸不适用；`null` = 声明了但读不懂 ⇒ fail-closed；`Set` = 读到了，按成员判定。 */
  registeredProducers: Set<string> | null | undefined;
  /** 复现优先级读数的注入缝。**三值**（同 registeredProducers 的形状）：`undefined` = 从载体读
   *  （生产路径）；`null` = 明确「读不出」⇒ 退回探针顺序（⛔ 不退化成「都没复现过」）；`Map` = 用这个
   *  读数。缺省即生产行为，测试缝只为把同一个判定对着**受控语料**跑。 */
  recurrence?: Map<string, number> | null;
  /** 本轮的 remedy-availability 读数（机械执行探针 + 探针自报的折叠结果）。**缺省 `undefined`**
   *  = 未评估 ⇒ 逐字节退回修复前的行为（⛔ 不是「默认可执行」，也不是「默认被挡住」）。 */
  remedy?: RemedyAvailability;
  /** 声明了该读数的执行探针（用于判定 finding 点名的产出者是否被这一读数覆盖）。 */
  remedyProbe?: ExecutionProbeDecl | null;
  /** 板上【已升级为 needs-human】的主体键 → 立案文件名。缺省从 tasksDir 机械读（⛔ 不另立计数器）。 */
  escalatedKeys?: Map<string, string>;
  /** 限流闸连续拒绝读数的注入缝。**三值**（同 `recurrence`）：`undefined` = 从载体读（生产路径）；
   *  `null` = 明确「读不出」⇒ 「连续几轮」未知，⛔ 不退化成 0；`Map` = 用这个读数。 */
  rejectionStreak?: Map<string, ThrottleStreak> | null;
  /** 「连续被拒 ⇒ 人可见通道」判定的注入缝。缺省 `undefined` = 由 `repeatRejectionDecision` 用本轮
   *  的真实读数算（生产路径）。测试缝只为把同一个判定对着**受控语料**跑。 */
  repeatRejection?: RepeatRejectionReading;
}

/** 逐条处置 finding（⛔ 不只回一个布尔，硬规则 3）。**纯函数**：不写盘、不 spawn——落盘在调用方，
 *  于是同一个判定可以对着**生产载体**跑一次而不改变任何东西（AC5 的「生产载体真实读数」）。
 *
 *  ⚠️ **判定顺序 ≠ 输出顺序**（`gap-routine-semantic-dedup-scan-recurring-cluster-starvation`）：
 *  本轮预算（rate 闸）按**复现次数降序**发放 —— 高复现主语先花，探针发射顺序只在同分时才是次序
 *  （见 routine-file-gate.ts 的 recurrence 段，那里同时是这条改动的实测读数）。输出仍按**探针顺序**
 *  返回：载体里的 filing-round 记录要跨轮可比，⛔ 不因优先级改动而整体重排。 */
export function selectFilings(findings: readonly ProbeFinding[], o: FilingOptions): FilingDisposition[] {
  const keys = o.boardKeys ?? boardKeys(o.tasksDir);
  // ⓪ 优先级（只决定顺序，⛔ 不改变任何判据）：读不出载体 ⇒ 探针顺序，与修复前逐字节相同。
  const recurrence = o.recurrence === undefined ? recurrenceByKey(o.carrierPath) : o.recurrence;
  const order = recurrenceOrder(findings, recurrence);
  const byIndex = new Array<FilingDisposition | undefined>(findings.length);
  let acceptedThisRound = 0;
  let recentBase: number | null = null;
  // ⓪c 全局读数（本任务新增）：**跨 routine** 的窗口合计，从**同一载体**读（⛔ 不另立计数器文件、
  //     ⛔ 不用本轮的局部计数冒充当全局——那正是「K×R 无上限增长」缺口的形态）。与 `recentBase`
  //     同为惰性读：本轮的候选都被前几道闸拒光时一次盘都不碰。
  let globalBase: number | null = null;
  // ⓪d rate 窗口宽度：两个读数共用。缺省（调用方未提供）⇒ 24h，与旧常量 FILING_WINDOW_MS 逐字相等，
  //     既有调用方行为逐字节不变；生产路径由 `llmProbeRoutine` 以 `routineWindowMs(root)` 喂入配置值。
  const windowMs = o.windowMs ?? DEFAULT_ROUTINE_QUOTA_WINDOW_MS;
  // ⓪b 升级面（remedy availability = blocked 时才读；⛔ 读数不是 blocked 时一次盘都不碰）。
  let escalated: Map<string, string> | null = null;
  // ⓪e 限流闸的**连续拒绝**读数（`gap-ac214-eleventh-crossing-repeat-remedy-rejected-by-…`）：本轮的
  //     第二个 consumer 面。与 `recurrence` 同为惰性读——本轮一个候选都没走到限流闸时一次盘都不碰。
  //     三值：`Map` = 读到了；`null` = 读不出（「连续几轮」未知，⛔ 不退化成 0）。
  let streak: Map<string, ThrottleStreak> | null | undefined = o.rejectionStreak;
  for (const rank of order) {
    const f = findings[rank.index];
    const id = f.id;
    //  `dedup` 缺省 null = **本条的处置没有做过去重判定**（在它之前就由别的闸拒了）—— ⛔ 与
    //  「做了判定、结论是 novel」不同形（硬规则 3b）。
    const reject = (gate: FilingDisposition["gate"], reason: string, dedup: DedupReading | null = null): void => {
      byIndex[rank.index] = { findingId: id, taskId: null, accepted: false, gate, reason, escalate: false, dedup };
    };

    // ① 只立「要求了动作」的 finding。semantic-dedup-scan 的 `suggestedAction: "leave"` 判定是
    //    **测量**不是工作；把它们也立成任务会让这条轨道变成噪音，而噪音轨道会被关掉。
    if (!hasRequestedAction(f)) {
      reject("action", `action: finding declares no requested action (suggestedAction=${JSON.stringify(f.suggestedAction)}) ⇒ a measurement, not work`);
      continue;
    }
    // ② 产出者闸（AC5 红侧）：点名的产出者必须在登记面上。
    const pg = producerGate(f, o.registeredProducers);
    if (!pg.ok) { reject("producer", pg.reason); continue; }
    // ②b 升级面（本条要点）：本读数 = blocked 且该 finding 点名的产出者被这一读数覆盖
    //     ⇒ ⛔ 不得产出与「可在本处执行」同形的可派发任务；改走人可见通道，且同一主体
    //     在该读数不变时不重复升级。判据在 routine-file-gate.ts（单一实现，⛔ 不在此处重写）。
    const escalate = remedyGatesProducer(o.remedy, o.remedyProbe ?? null, f.producer);
    // ⚠️ 主体键**无条件**算（修复前只在 `escalate` 时算）：第 ③c 步的「连续被拒」面按**同一主体身份**
    //    读，与 blocked 面共用同一个键（见 escalationKey），⛔ 两套键会让「已升级」在两处各判一次。
    const escKey = escalationKey(f);
    if (escalate) {
      if (escalated === null) escalated = o.escalatedKeys ?? escalationMarkerByKey(o.tasksDir);
      const already = escKey ? escalated.get(escKey) : undefined;
      if (already) {
        reject("blocked-repeat", `blocked-repeat: ${escKey} is already escalated to the human-visible channel (tasks/${already}) and remedy availability is still 'blocked' (probe '${o.remedy?.probeId ?? "<none>"}') ⇒ not re-filing`);
        continue;
      }
    }
    // ③ 既有三道闸（质量 / 去重 / 限流）的候选文本 —— 三处判据（blocked 升级面、连续被拒面、寻常派发面）
    //    必须先渲染出**同一份**文本，否则它们会对同一条 finding 各判一次不同的键（硬规则 5b）。
    const candidate = routineFindingCandidateText(f);

    /** ③c 人可见通道的立案步 —— **单一实现**（`blocked` 升级面与「连续被拒」面共用；⛔ 不写第二份
     *  id 派生/去重/接受记录逻辑，硬规则 5b）。恒返回 `true`：它总要把这一条落成某个处置。 */
    const fileOnHumanChannel = (
      form: "blocked" | "repeat-rejection",
      ge: { accept: boolean; reason: string; dedup: DedupReading | null },
      reason: string,
      repeatReading?: { priorRounds: number; gates: string[]; currentReason: string; margin: number },
    ): boolean => {
      // 通道自身的闸（**先于**质量/去重）：**同一主体**在板上已有升级 ⇒ 不重复立案（按身份，⛔ 不按 rate）。
      if (escalated === null) escalated = o.escalatedKeys ?? escalationMarkerByKey(o.tasksDir);
      const already = escKey ? escalated.get(escKey) : undefined;
      if (already) {
        reject("blocked-repeat",
          `blocked-repeat: ${escKey} is already escalated to the human-visible channel (tasks/${already})${form === "blocked" ? ` and remedy availability is still 'blocked' (probe '${o.remedy?.probeId ?? "<none>"}')` : " and the throttle refusal is still repeating"} ⇒ not re-filing a second escalation`);
        return true;
      }
      // 质量 / 去重两道**照旧**（⛔ 人可见通道不是「绕过闸」的地方）。
      if (!ge.accept) { reject("quality-dedup-rate", ge.reason, ge.dedup); return true; }
      const d = deriveFilingTaskId(o, f, candidate);
      if (d.exhausted) {
        reject("collision", `collision: tasks/${d.escapedFrom}.md is taken, its hash suffix is taken, and every collision-escape candidate is taken (COLLISION_ESCAPE_MAX=${COLLISION_ESCAPE_MAX} exhausted) ⇒ no id can be derived without overwriting an existing task body`);
        return true;
      }
      keys.add(findingKey(candidate));
      // 同一轮内第二个同主体的 finding 也按「已升级」处理（板上还没有它 ⇒ 只靠 board 读挡不住）。
      if (escKey !== "") escalated.set(escKey, `${d.taskId}.md`);
      acceptedThisRound += 1;
      byIndex[rank.index] = {
        findingId: id, taskId: d.taskId, accepted: true, escalate: true, escalationForm: form,
        gate: "filed", reason, dedup: ge.dedup,
        ...(repeatReading ? { repeatReading } : {}),
        ...(d.rule ? { idRule: d.rule, escapedFrom: d.escapedFrom } : {}),
      };
      return true;
    };

    // ②b 后半：`blocked` 读数命中的 finding 走人可见通道（⛔ 不产出与「可在本处执行」同形的可派发任务）。
    if (escalate) {
      const ge = gateEscalation(candidate, { existingKeys: keys });
      fileOnHumanChannel("blocked", ge, `${ge.reason} · remedy availability 'blocked' ⇒ the requested action is not performable from this host`);
      continue;
    }

    // ③ 既有三道闸（质量 / 去重 / 限流）——⛔ 复用单一实现，不在这里另写一份判据。
    //    ⚠️ 升级形态走的是**人可见通道**，它不进食派发池 ⇒ 不受派发侧的 rate 窗口约束（它的闸是
    //    「同一主体在该读数不变时只升级一次」，见 gateEscalation 的注释）。质量/去重两道**照旧**。
    const g = (() => {
      // ⚠️ 传 `o.routine`：rate 预算按**本例程自己的**尾窗计（gap-routine-filing-rate-global-window-
      //    starves-freshness-refresh）。⛔ 不传 ⇒ 退回跨 routine 全局窗，正是本任务要关掉的形态。
      if (recentBase === null) recentBase = countRecentFilings(o.carrierPath, o.nowMs, windowMs, o.routine);
      // 全局窗口合计（⛔ 不传 routine ⇒ 跨 routine 汇总；同一次惰性读，与 per-routine 读数同源）。
      if (globalBase === null) globalBase = countRecentFilings(o.carrierPath, o.nowMs, windowMs, null);
      // 准入判据由**独立纯 Policy 函数**执行（人裁定②）：{perRoutine, global} 一并喂进去，天花板用
      // **配置读出的有限值**（缺省 Infinity ⇒ 旧调用方逐字不变）。本轮已接受的条数同时计入两个窗口
      // （本轮的 filing-round 记录要等本函数返回后才 append ⇒ 不 +acceptedThisRound 就漏算本轮）。
      const quota = routineQuotaDecision(
        { perRoutine: recentBase + acceptedThisRound, global: globalBase + acceptedThisRound },
        { k: o.k, globalCeiling: o.globalCeiling ?? Infinity },
      );
      // ⛔ quality → dedup → rate/global-rate 的顺序由 gateFinding 保持：把配额**结果**交给它，
      //    ⛔ 不在这里另排一次闸序（否则「重复」与「超额」会互换，见该函数注释）。
      return gateFinding(candidate, { existingKeys: keys, quota });
    })();

    /** 本主体的「限流闸连续拒绝」读数。**三值**：`number` = 已连续 N 轮；`null` = 读不出（⛔ 不是
     *  0，也不退化成「没越界」）。惰性读：一个候选都没走到限流闸时一次盘都不碰。 */
    const priorThrottleRounds = (): number | null => {
      if (o.rejectionStreak !== undefined) {
        return o.rejectionStreak === null ? null : (o.rejectionStreak.get(escKey)?.rounds ?? 0);
      }
      if (streak === undefined) streak = throttleRejectionStreakByKey(o.carrierPath, o.routine, o.nowMs, windowMs);
      return streak === null ? null : (streak.get(escKey)?.rounds ?? 0);
    };

    if (!g.accept) {
      // rate 拒绝把**复现读数**一并落痕：残余饥饿（复现很高却仍被限流）必须可审，⛔ 否则
      // 「限流正确」与「优先级没生效」在载体记录里同形（硬规则 3）。null = 没读到，写明。
      // ⚠️ `global-rate:`（全局天花板拒绝）同样标注：它也是「复现很高却被限流」的一种，且两种拒绝
      //    的前缀不同（rate: / global-rate:），读者仍可区分是哪一道闸给的（硬规则 3b）。
      const reason = g.reason.startsWith("rate:") || g.reason.startsWith("global-rate:")
        ? `${g.reason} (subject recurrence: ${rank.recurrence === null ? "unknown — carrier unreadable" : `${rank.recurrence} round(s)`})`
        : g.reason;
      // ③c 「策略拒绝 ≠ 静默」（`gap-ac214-eleventh-crossing-repeat-remedy-rejected-by-…`）：本条已经
      //     被同一道限流闸连续拒下、且主体 margin 为负、remedy 可执行 ⇒ 改走**人可见通道**（⛔ 不新造
      //     成因枚举、⛔ 不裁定限流策略本身 —— 人 2026-09-20 裁定）。判据在 routine-file-gate.ts。
      const prior = priorThrottleRounds();
      const rr = o.repeatRejection ?? repeatRejectionDecision({
        gate: "quality-dedup-rate", reason, priorRounds: prior,
        margin: f.margin, remedyStatus: o.remedy?.status ?? "not-declared",
      });
      if (rr.escalate) {
        const rawStreak = o.rejectionStreak !== undefined ? o.rejectionStreak : streak;
        fileOnHumanChannel("repeat-rejection", gateEscalation(candidate, { existingKeys: keys }), rr.reason, {
          priorRounds: prior ?? 0,
          gates: prior !== null && prior > 0 ? (rawStreak?.get(escKey)?.gates ?? []) : [],
          currentReason: reason,
          margin: f.margin as number,
        });
        continue;
      }
      // 落痕：`连续 ≥2 轮` 才追加限流轮次读数 —— ⛔ 首次拒绝与修复前逐字节相同（不制造载体里的普遍漂移），
      // 而**一旦达到会升级的量级**，载体上就能读出「这是第 N 次连续拒绝」，与「偶发一次」不同形（硬规则 3）。
      const streakNote = prior !== null && prior > 0 ? ` · throttle-rejection #${prior + 1} in a row (subject margin ${f.margin === null ? "unreported" : f.margin})` : "";
      reject("quality-dedup-rate", `${reason}${streakNote}`, g.dedup);
      continue;
    }

    // ④ id 派生 + 撞车处置：**单一实现** `deriveFilingTaskId`（三级：基名 → 哈希后缀 → 轮次逃逸），
    //    ⛔ 任何一级都只在**不存在**时才取用 ⇒ 绝不覆盖既有任务体。
    const d = deriveFilingTaskId(o, f, candidate);
    if (d.exhausted) {
      // 逃逸空间耗尽才走到这里。collision 同样在**限流轴**上（`isThrottleRejection`），所以「连续被拒」
      // 的消费者对它一样适用（⛔ 两条轴不各写一份判定）。
      const cr = `collision: tasks/${d.escapedFrom}.md is taken, its hash suffix is taken, and every collision-escape candidate is taken (COLLISION_ESCAPE_MAX=${COLLISION_ESCAPE_MAX} exhausted) ⇒ no id can be derived without overwriting an existing task body`;
      const prior = priorThrottleRounds();
      const rr = o.repeatRejection ?? repeatRejectionDecision({
        gate: "collision", reason: cr, priorRounds: prior,
        margin: f.margin, remedyStatus: o.remedy?.status ?? "not-declared",
      });
      if (rr.escalate) {
        const rawStreak = o.rejectionStreak !== undefined ? o.rejectionStreak : streak;
        fileOnHumanChannel("repeat-rejection", gateEscalation(candidate, { existingKeys: keys }), rr.reason, {
          priorRounds: prior ?? 0,
          gates: prior !== null && prior > 0 ? (rawStreak?.get(escKey)?.gates ?? []) : [],
          currentReason: cr,
          margin: f.margin as number,
        });
        continue;
      }
      reject("collision", cr);
      continue;
    }
    keys.add(findingKey(candidate));
    acceptedThisRound += 1;
    byIndex[rank.index] = {
      findingId: id, taskId: d.taskId, accepted: true, escalate: false, escalationForm: null,
      gate: "filed",
      reason: g.reason,
      ...(d.rule ? { idRule: d.rule, escapedFrom: d.escapedFrom } : {}),
      // 接受面的**去重读数**一并带出（理由里已有逐字事实，这里带上机读取值）：⛔ 在此之前，一条
      // 「板上只有 done ⇒ 照旧立案」的接受在载体上与「板上根本没这个键」同形，而接受的 reason
      // 从未落盘（`filed` 只记 task id）—— 正是本任务要关掉的「honest reading with no consumer」。
      dedup: g.dedup,
    };
  }
  // 每个候选恰有一条处置（⛔ 不返回带洞的数组：一条 undefined 会静默变成载体里的空洞）。
  for (let i = 0; i < findings.length; i++) {
    if (!byIndex[i]) throw new Error(`selectFilings: finding #${i} (${findings[i].id ?? "<no-id>"}) got no disposition — the priority order dropped it`);
  }
  return byIndex as FilingDisposition[];
}

/** ④ 的 id 派生 —— **单一实现**（`blocked` 升级面、`repeat-rejection` 升级面与寻常派发面共用；
 *  ⛔ 不各写一份，硬规则 5b）。三级，**每一级都只在名字不存在时才取用** ⇒ 「绝不覆盖既有任务体」
 *  在这一层就是字面事实，而不是一句承诺：
 *
 *    ① `routineTaskId(routine, findingId)`                     —— 寻常路径，⛔ 不动既有名字空间；
 *    ② `①-<sha1(findingKey)[0:8]>`                             —— 同名 slug 但不同 finding 时（既有行为）；
 *    ③ `collisionEscapeId(②, 轮次时刻, exists)`                —— **连 ② 也被占**时按轮次时间戳派生一个新
 *                                                                 id（`gap-ac214-eleventh-crossing-…`）。
 *
 *  `exhausted: true` = 连逃逸空间也用尽（`COLLISION_ESCAPE_MAX`）⇒ 调用方必须落 `collision` 拒绝，
 *  ⛔ 绝不退化成「随便取个名字写上去」。 */
function deriveFilingTaskId(
  o: FilingOptions, f: ProbeFinding, candidate: string,
): { taskId: string; rule: "hash-suffix" | "collision-escape" | null; escapedFrom: string | null; exhausted: boolean } {
  const exists = (id: string): boolean => fs.existsSync(path.join(o.tasksDir, `${id}.md`));
  const base = routineTaskId(o.routine, f.id);
  if (!exists(base)) return { taskId: base, rule: null, escapedFrom: null, exhausted: false };
  const hashed = `${base}-${createHash("sha1").update(findingKey(candidate)).digest("hex").slice(0, 8)}`;
  if (!exists(hashed)) return { taskId: hashed, rule: "hash-suffix", escapedFrom: null, exhausted: false };
  const escaped = collisionEscapeId(hashed, o.nowMs, exists);
  if (escaped) return { taskId: escaped, rule: "collision-escape", escapedFrom: hashed, exhausted: false };
  return { taskId: hashed, rule: null, escapedFrom: hashed, exhausted: true };
}

/** 一条执行探针的运行结果（`spawnSync` 的形状里只取判定要用的四个字段）。 */
export interface ExecutionProbeRun {
  status: number | null;
  error?: { message?: string } | null;
  stdout?: string | null;
  stderr?: string | null;
}

/** 生产实现：按 mapping 声明的 argv 跑**可达性探针**（⛔ 不是产出者；见 freshness-producers.json 的
 *  `execution_probe._comment`）。超时由声明里的 `timeout_ms` 给（⛔ 不在这里写死秒数——硬规则 4 推论二）。
 *  `spawnSync` 是**有意**的选择：本步在例程的 spawn 序列之外、要一个确定性的、有界的、可判定的读数，
 *  而异步 spawn 会让「读不出」与「还没跑完」在调用方同形（硬规则 3b）。 */
export function defaultRunExecutionProbe(decl: ExecutionProbeDecl): ExecutionProbeRun {
  const r = spawnSync(decl.command[0], decl.command.slice(1), {
    encoding: "utf8", timeout: decl.timeoutMs,
  });
  return {
    status: r.status,
    error: r.error ? { message: (r.error as Error).message } : null,
    stdout: r.stdout ?? null,
    stderr: r.stderr ?? null,
  };
}

/** 解析探针规格声明的 `producers_file` 到**磁盘上的那一份**。
 *
 *  解析顺序（⛔ ① 在前是有理由的，见下）：
 *    ① `<pluginRoot>/<basename(declared)>` —— 与**读该规格的那一份代码修订**同源的副本；
 *    ② `<root>/<declared>`               —— workspace 自己的副本（声明的路径写的是 root 相对）。
 *
 *  WHY ① 在前（2026-09-25 **实测**，本条任务 AC6 的第一次真实读数）：规格从**代码修订**读，而它
 *  指向的 mapping 从 **workspace** 读 ⇒ 一次代码修订切换（`--script-root` / 换 worktree）会加载
 *  **新规格 + 旧 mapping**，于是 remedy-availability 静默变成 `not-declared`、**声明没有消费者** ——
 *  正是本条要关掉的那个形态，只是又低了一层。同一个「源与跑的不是一份」的家族（第 6 次是
 *  源 vs 编译产物）。⛔ 这里仍然**不是**「谁新用谁」的猜测：只按固定顺序取第一份存在的文件。
 *
 *  ⚠️ 生产等价性（这是它能被安全引入的原因）：本仓库（源检出）里 `resolveProbeSpecRoot()` 解析为
 *  `<root>/plugin`（内核就住在那里），此时 ① 与 ② 是**同一个路径**（`declared` 就是
 *  `plugin/freshness-producers.json`）⇒ 本仓库的生产行为逐字节不变。
 *  ⚠️ 第三方宿主上两者**不同**：规格根是插件安装根（`<cache>/…`），workspace 可能既无
 *  vendored `plugin/`、也无 ② 声明的文件 ⇒ ① 不存在、② 也不存在 ⇒ 返回 ② 由调用方 fail-closed
 *  （与修复前同形，⛔ 不因根的改变而把「读不出来」变成「读到了别处的文件」）。
 *  ⚠️ 声明边界：一个同时拥有 vendored plugin 与自己的 `plugin/freshness-producers.json` 的
 *  workspace，会取到 plugin 那一份——本仓库不存在该形态（`plugin/` 就是本仓的插件目录），
 *  故作为**已声明的**边界记在此处，⛔ 不声称对所有布局都无影响。
 *  两份都不存在 ⇒ 返回 ②（= 修复前的路径）⇒ 读不出 ⇒ 调用方照旧 fail-closed。 */
export function resolveMappingPath(root: string, pluginRoot: string, declared: string): string {
  const workspacePath = path.resolve(root, declared);
  const pluginPath = path.resolve(pluginRoot, path.basename(declared));
  if (pluginPath !== workspacePath && fs.existsSync(pluginPath)) return pluginPath;
  return workspacePath;
}

/** 立一条任务：spawn workspace 自己的 task store CLI（⛔ 不手搓 markdown 落盘）。
 *
 *  ⚠️ `cwd` 必须显式设为 root，⛔ 不能靠继承（`runAsync` 不接受 cwd ⇒ 用的是**父进程的** cwd）。
 *  实测（2026-09-15，两次）：`quay-native task create` 在错误 cwd 下会把 `tasks/<id>.md` 写进
 *  `<cwd>/tasks`——一次造出 `/tmp/tasks/WRONGCWD-1.md`。这与 `tasks/EXIST.md` 那条残留同源
 *  （都是「写入落点由 cwd 决定，而调用方以为它由 root 决定」）。两道保险都用，因为二者的失效模式不同：
 *    ① `cwd: root` —— 让 CLI 从正确的工作区解析 `.quay/config.yml`（provider/tasks_dir 的正本）；
 *    ② `QUAY_NATIVE_TASKS_DIR` 绝对路径 —— 让**写入落点**与 `selectFilings` 做撞车检查时看的
 *      `tasksDir` 是**同一个目录**（检查与实际写盘不得各看一处）。实测该 env 在错误 cwd 下仍然生效。
 *  解析不出 CLI ⇒ 返回 `unresolved`（与「没有要立的」不同形，硬规则 3b）。 */
export function fileRoutineTask(
  root: string, kernelPluginRoot: string | null, taskId: string, title: string, body: string,
  labels: readonly string[], tasksDir: string, status: string | null = null, timeoutMs = 120_000,
): { ok: boolean; reason: string } {
  const entry = resolveTaskCliEntry(root, kernelPluginRoot);
  if (!entry) return { ok: false, reason: "task store CLI unresolved (no packages/quay-native and no vendored bundle) — nothing filed" };
  // `status` 只在**升级形态**（remedy-availability = blocked）传入，值为 `needs-human`：那是本项目
  // 现成的「人可见、不进派发候选」通道（⛔ 不新增成因枚举、⛔ 不新增再入队路径 —— 人 2026-09-20 裁定）。
  // 缺省 null ⇒ 不传 `--status`，由 store 的 default_task_status 决定，与修复前逐字节相同。
  const argv = [
    process.execPath, ...entry, "task", "create", taskId, "--title", title, "--labels", labels.join(","), "--body", body,
    ...(status ? ["--status", status] : []),
  ];
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: root,
    env: { ...process.env, QUAY_NATIVE_TASKS_DIR: path.resolve(tasksDir) },
    encoding: "utf8",
    timeout: timeoutMs,
  });
  if (r.error) return { ok: false, reason: `task create spawn error: ${(r.error as Error).message}` };
  if (r.status !== 0) return { ok: false, reason: `task create exit ${r.status}: ${String(r.stderr ?? "").trim().slice(0, 200)}` };
  // 写入必须真的发生在这个目录里（⛔ 不采信 CLI 的自报——EXIST 那次 CLI 也报了 ok 而文件落在别处）。
  if (!fs.existsSync(path.join(tasksDir, `${taskId}.md`))) {
    return { ok: false, reason: `task create reported ok but ${path.join(tasksDir, `${taskId}.md`)} does not exist ⇒ filing not trusted` };
  }
  return { ok: true, reason: `filed as ${taskId}` };
}

// ── 载体（追加式 JSONL）──────────────────────────────────────────────────────────────────────
/** 追加记录到载体；返回实际追加条数。目录自动创建。
 *  委托给 `gate-script-base.appendJsonlRecords`（semantic-dedup-scan finding `jsonl-batch-appenders`）；
 *  保留此名，因为本模块的调用点按这个名字读它。 */
export function appendRoutineFindings(findingsPath: string, records: readonly Record<string, unknown>[]): number {
  return appendJsonlRecords(findingsPath, records);
}

/** 例程提交身份 —— **常量，⛔ 不读宿主**（gap-commit-routine-write-no-git-identity-fallback）。
 *
 *  WHY 不读宿主：这一条与「别在本机等价于无限制」同族（硬规则 4 推论二）——「宿主已配好身份」是一个
 *  **依赖宿主的常量**，换台机器（GH runner/容器/新机器）就变成**没有身份**，而失败是静默能力缺失：
 *  函数照常返回、错误照常上报，只是 append 永远提交不了。要用「例程提交」这个能力，就在机制上带身份，
 *  不要依赖一个恰好成立的 ambient 配置。
 *
 *  ⛔ 不写 `--global`、也不改仓库/全局 config（那会永久污染宿主与共享检出，且改的是别人的东西）；
 *  身份只作用于本模块 spawn 的那一次 git 进程。 */
export const ROUTINE_COMMIT_IDENTITY = { name: "quay-routine", email: "routine@quay.local" } as const;

/** 一次【带例程身份】的 git 调用 —— `commitRoutineWrite` 的全部 git 动作都经它。
 *
 *  ⚠️ 为什么**两层都设**（`-c` 配置层 + `GIT_*` env 层），而不是只设一层 —— git 解析 ident 的顺序是
 *  **env → config → 自动探测**，且「存在但为空」的 env 变量**被当作取值**（git 判的是 NULL 不是长度）：
 *  - 只设 `-c` ⇒ 宿主若导出了**空的** `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME`，env 层先命中空值 ⇒
 *    `fatal: empty ident name (for <>) not allowed`（GH runner 的环境就带这两个空变量）；
 *  - 只设 env ⇒ 一旦将来有人 unwrap 这一层就退回原缺陷，而 `-c` 让「这次提交是谁」在 commit 那一行
 *    自己读得出来。
 *  ⇒ 两层同源（同一个常量），**改一处即可**；⛔ 不要「简化」掉任何一层。 */
function routineGit(root: string, args: string[]) {
  return spawnSync(
    "git",
    ["-C", root, "-c", `user.name=${ROUTINE_COMMIT_IDENTITY.name}`, "-c", `user.email=${ROUTINE_COMMIT_IDENTITY.email}`, ...args],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: ROUTINE_COMMIT_IDENTITY.name,
        GIT_AUTHOR_EMAIL: ROUTINE_COMMIT_IDENTITY.email,
        GIT_COMMITTER_NAME: ROUTINE_COMMIT_IDENTITY.name,
        GIT_COMMITTER_EMAIL: ROUTINE_COMMIT_IDENTITY.email,
      },
    },
  );
}

/** 写盘即提交 —— 例程对**它自己写下的产物**用同一个动作落库（AC7 的推广）。
 *
 *  两个消费者，同一条判据：① 载体 `.quay/routine-findings.jsonl` 的追加（它从不被提交 ⇒ 实测丢过
 *  25 条记录）；② 立案步新建的 `tasks/<id>.md`。
 *
 *  ⚠️ 对 ② 的诚实说明：**实测 `quay-native task create` 自己就会提交**（`tasks: <id> task_write by
 *  cli:<pid>`，本 worktree 与一个全新的临时仓库里都验过）⇒ 对任务文件本函数通常只是**空转**。它仍
 *  保留，因为「CLI 会提交」不是本模块能保证的事实（非 git 工作区里它做不到），而保留它的代价只是一次
 *  空转——**但空转必须与被拒绝区分开**（硬规则 3b）：这正是本函数要判「已提交」而不是「失败」的原因。
 *  第一版把「nothing to commit」当成失败上报 ⇒ 每一个成功立案都会附一条假 failure。**5b 的扫描结论
 *  因此是「否」**：任务文件这一侧不存在同形缺陷，声明修了它就是虚报。
 *
 *
 *  WHY: the carrier is git-TRACKED but its append was never committed ⇒ the working-tree copy was
 *  permanently dirty, and **any** tree-hygiene `git checkout`/`reset` on the shared checkout silently
 *  restored it to HEAD. Measured 2026-09-15: rounds 1–473 appended 25 records (3 scan-round + 22
 *  finding) between 02:17Z and 14:36Z; the file then held HEAD's 54 lines + only the last two rounds'
 *  10 ⇒ those 25 are gone, and with them the ability to re-examine why round 473 reported 6 findings
 *  where its neighbours reported 4. **The loss window was the interval between "the routine wrote it"
 *  and "somebody happened to commit it" — i.e. it was never bounded.** Closing it means the append and
 *  its commit are the same action, so HEAD and the work tree agree after every round and there is
 *  nothing left for a `checkout` to take back.
 *
 *  ⛔ NOT the gitignore route (the other option the task names): `git rm --cached` would put a
 *  DELETION of this file on develop, and the main checkout holds a locally-modified copy of it ⇒ the
 *  very next `--ff-only` sync would refuse ("local changes would be overwritten"), i.e. the fix for a
 *  silent-loss defect would break the sync path. Keeping it tracked and committing the append has no
 *  such edge and additionally preserves the record as the diff-able artifact it was designed to be.
 *
 *  Shape copied from Core's `commitStoreWrite` (the repo's ONE task-store commit primitive): pathspec-
 *  limited add+commit back-to-back (hard rule 11 — never leave the shared index staged), `--no-verify`
 *  (the pre-commit guard is for human/driver commits, not for an append that already happened on disk),
 *  and on failure `git reset -- <path>` to unstage while keeping the bytes. Returns a reason rather
 *  than throwing ⇒ the caller reports it in the Fact (⛔ never a silent "not committed").
 *
 *  ⛔ **身份必须自己带**（gap-commit-routine-write-no-git-identity-fallback）：本函数的每一个 git 调用
 *  都经 `routineGit` 注入 `ROUTINE_COMMIT_IDENTITY`，**不靠宿主 ambient 配置**。修前它裸跑 `git`，
 *  于是「能不能提交」取决于宿主是否恰好配过 user.name/user.email —— 在没有的宿主（GH runner、容器、
 *  刚装好的机器）上 `git commit` 报 `Author identity unknown`，append 永远提交不了 ⇒ 例程在这些环境里
 *  必然退化成「写了但被下一次 checkout 吃掉」，即本函数存在的理由整个失效（实测 CI run 35065126553）。 */
export function commitRoutineWrite(root: string, relPath: string, message: string): { ok: boolean; reason: string } {
  const git = (args: string[]) => routineGit(root, args);
  const inside = git(["rev-parse", "--is-inside-work-tree"]);
  if (inside.status !== 0 || String(inside.stdout ?? "").trim() !== "true") {
    return { ok: false, reason: "not a git work tree — append left uncommitted" };
  }
  if (git(["ls-files", "--error-unmatch", "--", relPath]).status !== 0) {
    return { ok: false, reason: `${relPath} is untracked — append left uncommitted` };
  }
  const added = git(["add", "--", relPath]);
  if (added.status !== 0) {
    return { ok: false, reason: `git add failed: ${String(added.stderr ?? "").trim().slice(0, 200)}` };
  }
  // 「已提交」与「提交失败」必须分开（硬规则 3b）。实测：`quay-native task create` 自己就提交了它写的
  // 任务文件 ⇒ 走到这里时往往已经是 HEAD 的内容，`git commit` 会以 exit 1 + "nothing to commit" 收场。
  // 把它当成失败上报，会让每一个**成功**的立案都附一条假 failure（第一版就是这样）。
  const staged = String(git(["diff", "--cached", "--name-only", "--", relPath]).stdout ?? "").trim();
  if (staged === "") {
    const head = git(["show", `HEAD:${relPath}`]);
    let work = null;
    try { work = fs.readFileSync(path.join(root, relPath), "utf8"); } catch { /* unreadable ⇒ 不作合格判定 */ }
    if (head.status === 0 && work !== null && String(head.stdout ?? "") === work) {
      return { ok: true, reason: "already committed (nothing to stage)" };
    }
    return { ok: false, reason: `${relPath} has no staged change but differs from HEAD ⇒ not trusting it as committed` };
  }
  const committed = git(["commit", "--no-verify", "-m", message, "--", relPath]);
  if (committed.status !== 0) {
    // hard rule 11：⛔ 绝不在共享索引上留一个已暂存未提交的状态去等窗口。
    git(["reset", "--", relPath]);
    return { ok: false, reason: `git commit failed (unstaged, bytes kept on disk): ${String(committed.stderr ?? "").trim().slice(0, 200)}` };
  }
  return { ok: true, reason: "committed" };
}

/** 持久 last-run 表（读不出/坏 JSON ⇒ `{}`：**从未运行 ⇒ due**，与 routine-scheduler.isDue 同契约）。 */
export function readLastRunMap(lastRunPath: string): Record<string, number> {
  try {
    const j = JSON.parse(fs.readFileSync(lastRunPath, "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, number>) : {};
  } catch { return {}; }
}

/** merge 写回一条 last-run（⛔ 不覆盖别的 routine 的键）。 */
export function writeLastRun(lastRunPath: string, name: string, ts: number): void {
  const map = readLastRunMap(lastRunPath);
  map[name] = ts;
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

// ── prompt 组装（唯一构造点，同 launchArgv 的 AC140 纪律）──────────────────────────────────────
/** 探针 prompt = `WORKSPACE:` 头（让 agent 能解析工作区相对路径）+ 探针规格的 objective + 机器可读
 *  输出契约 + READ-ONLY 边界。⛔ objective 逐字来自 `plugin/probes/<name>.md`，不在此处改写方法。 */
export function buildProbePrompt(objective: string, opts: { workspace: string; name: string }): string {
  return [
    `WORKSPACE: ${opts.workspace}`,
    `You are the fresh-context probe runner for the standing routine "${opts.name}" (probe spec: plugin/probes/${opts.name}.md, objective below).`,
    "⛔ READ-ONLY: do NOT modify, create, or delete any file in the workspace. Your entire product is the JSON object on stdout — every write to disk is performed mechanically by the routine afterwards.",
    "",
    String(objective ?? "").trim(),
    "",
    "OUTPUT CONTRACT (the routine parses your stdout mechanically — a boolean, a summary, or prose is NOT a usable answer):",
    'Reply with ONLY one JSON object: {"findings":[{"id":"<slug>","kind":"<kind>","symbols":["<fn>"],"files":["<path:line>"],"verdict":"<verdict>","rationale":"<one line>","suggestedAction":"<one line>"}],"shards":<int>,"inventory":{"<surface>":<int>},"notes":"<one line>"}',
    "Every finding MUST carry files (concrete paths), symbols (function/entity names) and a rationale — a finding missing any of the three is DROPPED by the parser and counted as malformed.",
    "If you found nothing, reply with an empty findings array (that is a real measurement, not a failure).",
  ].join("\n");
}

// ── 例程本体 ─────────────────────────────────────────────────────────────────────────────────

/** probe 规格的**解析根**（`<root>/probes/<name>.md`）。
 *
 *  = **本 kernel 的 plugin root**（`resolveKernelPluginRoot()`：插件缓存/源检出自身安装位置；
 *  `QUAY_PLUGIN_ROOT` 是 hermetic 测试缝）。WHY 不是 `<workspace>/plugin`：`quay-init` 之后的
 *  第三方宿主**没有** vendored `plugin/`，probe 规格随插件发布、住在插件根下；把解析根钉在项目根
 *  会让 `loop.routines:` 里声明的每一条 `probe:` 在运行期读不到规格（`PROBE-SPEC FAIL-CLOSED:
 *  probe spec not found at <workspace>/plugin/probes/<name>.md`），整条轨道静默不跑
 *  （gap-probe-routine-resolves-probe-spec-under-project-root-not-plugin-root）。
 *  与 `routine-scheduler.ts` 的 canonical 解析同根（`${CLAUDE_PLUGIN_ROOT}/probes/<name>.md`）：
 *  harness 命名的插件根正是 driver 内核的安装位置，故自解析与 env 命名在出厂布局下是同一个路径；
 *  ⛔ 不另造第二套根，这里只是把 `resolveKernelPluginRoot` 这一个既有实现取来用。
 *
 *  本仓库（源检出）上它也解析为 `<repo>/plugin`（内核就住在那里）⇒ 生产行为逐字不变。
 *  `override` 是调用方显式给出的根（测试/嵌入方），给出即胜出。 */
export function resolveProbeSpecRoot(override?: string | null): string {
  return typeof override === "string" && override.trim() !== "" ? override : resolveKernelPluginRoot();
}

export interface ProbeRoutineOptions {
  /** 工作区根 = 探针要分析/记录的仓库；也是 FILE-ONLY 快照与 `WORKSPACE:` 头的取值处。 */
  root: string;
  /** 探针规格所在 plugin 根（`<pluginRoot>/probes/<name>.md`）。缺省 = `resolveProbeSpecRoot()`
   *  （本 kernel 的 plugin root，⛔ 不是 `<root>/plugin`——见该函数的 WHY）。 */
  pluginRoot?: string;
  /** 单次 spawn 的 wall-clock 上限（ms）。**由调用方从 driver 的例程看门狗派生**（default
   *  `Math.max(60_000, routineWatchdogMs - 60_000)`）——⛔ 本模块不另立字面量（硬规则 4 推论二：
   *  写死一个「合理」的秒数，换台机器/换个负载就变成真限制，且静默）。 */
  probeTimeoutMs: number;
  /** spawn 用的 role（缺省 PROBE_ROLE_DEFAULT）。 */
  role?: string;
  /** 状态目录（缺省 `<root>/.quay`）：载体与 last-run 都落在这里。测试缝（⛔ 别让测试写进真工作区）。 */
  stateDir?: string;
  /** 载体路径覆盖（缺省 `<stateDir>/routine-findings.jsonl`）。 */
  findingsPath?: string;
  /** last-run 路径覆盖（缺省 `<stateDir>/routine-last-run.json`）。 */
  lastRunPath?: string;
  /** argv 构造缝（测试用假探针；缺省 `launchArgv(role, prompt, root)`）。 */
  probeArgv?: (prompt: string, decl: RoutineDecl) => string[];
  /** spawn 缝（缺省 runAsync）。 */
  spawnFn?: typeof runAsync;
  /** 时钟缝（缺省 Date.now）。 */
  now?: () => number;
  /** 任务板目录（缺省 `<root>/tasks`）——机械立案步的落点。 */
  tasksDir?: string;
  /** 本 kernel 的 plugin root（缺省从本文件位置推导）：出厂布局下 vendored task CLI 的锚点。 */
  kernelPluginRoot?: string | null;
  /** **立案开关缝（测试用）**：缺省 true。`false` ⇒ 立案步整段不出产任务，用于「关掉产出面 ⇒ 不产出」
   *  的反向对照（AC6）——⛔ 不是生产开关，生产恒为 true。 */
  filingEnabled?: boolean;
  /** 立案的 rate 上限**测试缝**。缺省 undefined ⇒ 生产路径用 `routineK(root, 例程名)`（drivers.yml
   *  的 `routine_quota` 段，⛔ 不是孤儿字面量）。⛔ 只有测试才传它来把同一个判定对着受控 K 跑。 */
  filingRate?: number;
  /** 任务写入缝（测试用；缺省 spawn workspace 自己的 task store CLI）。第四参 = 要落的 status
   *  （升级形态为 `needs-human`；缺省 null = 由 store 的 default_task_status 决定）。 */
  fileTaskFn?: (taskId: string, title: string, body: string, status?: string | null) => Promise<{ ok: boolean; reason: string }>;
  /** 执行探针的 spawn 缝（测试用；缺省 `defaultRunExecutionProbe` = 真跑 mapping 声明的 argv）。
   *  ⛔ 注入它是为了让**同一个判定**能对着受控读数跑；生产路径恒为默认值。 */
  runExecutionProbe?: (decl: ExecutionProbeDecl) => ExecutionProbeRun;
  /** 主仪器可用性**宿主前置**（可选；缺省 undefined = 不检查 ⇒ 老行为）。
   *  探针规格声明了 `instrument:`，但「本主机有没有这个仪器」是**宿主事实**，规格读不出 ⇒ 由调用方
   *  （quality-gate-driver）注入。返回 `unavailable` ⇒ 本轮记 `not-evaluated` 且**零 spawn**：
   *  ⛔ 不是 spawn 报错（那会把「本机没有仪器」伪装成「仪器运行失败」，硬规则 3b），
   *  ⛔ 也不伪装成「跑过了、没发现问题」。`unknown` = 本主机没有该仪器的可用性探针 ⇒ 不阻断。 */
  instrumentPreflight?: (instrument: string, decl: RoutineDecl) => { state: "available" | "unavailable" | "unknown"; detail: string };
  /** WHERE this declaration entered the driver's table (缺省 `loop.routines`，即配置声明的路径）。
   *  默认装配的调用点传 `default-assembly`。落进每条 Fact 的 `value.declarationSource`，
   *  于是「工作区声明被拒、默认装配接管」这件事在**运行记录**里可读，而不只在 stderr 里一闪。 */
  declarationSource?: RoutineDeclarationSource;
}

/** 把一条声明变成 Layer-1b 例程。`schedule` 用 routine-scheduler 的解析结果（**interval:<N>m 是
 *  唯一被本机制接受的形态**——两层模式没有迭代计数，见 parseTrigger 的注释）。 */
export function llmProbeRoutine(decl: RoutineDecl, opts: ProbeRoutineOptions): RoutineSpec {
  const trigger = parseTrigger(decl.trigger) as { kind: string; minutes?: number };
  const role = opts.role ?? PROBE_ROLE_DEFAULT;
  // 解析根在这里收敛一次（⛔ 不在每个使用点各 `?? …` 一份）：readProbeSpec 与 resolveMappingPath
  // 必须看**同一个** plugin 根，否则「规格从哪读」与「mapping 从哪读」会分叉。
  const pluginRoot = resolveProbeSpecRoot(opts.pluginRoot);
  const stateDir = opts.stateDir ?? path.join(opts.root, ".quay");
  const findingsPath = opts.findingsPath ?? path.join(stateDir, path.basename(ROUTINE_FINDINGS_REL));
  const lastRunPath = opts.lastRunPath ?? path.join(stateDir, path.basename(ROUTINE_LAST_RUN_REL));
  const spawnFn = opts.spawnFn ?? runAsync;
  const clock = opts.now ?? Date.now;

  return {
    name: decl.name,
    schedule: trigger,
    run: async (ctx): Promise<Fact<Record<string, unknown>>[]> => {
      const started = clock();
      // 每条 Fact 都带**这次的调度身份**：谁驱动（owner）、声明从哪来（declarationSource）、
      // 声明的节奏（trigger/intervalMinutes）、以及这次为什么跑/没跑（triggerState）。
      // 放在这里（⛔ 不是每个 return 各写一份）是因为漏写一条 return 就会让那条路径的读数和
      // 「没有这个字段」同形（硬规则 3b），而这是 9 条 return 路径的最短正确形态。
      const scheduleIdentity = {
        owner: PROBE_TRACK_OWNER,
        declarationSource: opts.declarationSource ?? "loop.routines",
        trigger: decl.trigger,
        intervalMinutes: intervalMinutesOf(trigger),
      } as const;
      // ⚠️ `outcome` 是**必填形参**（⛔ 不是可选的、也不是从 reason 推断的）：本模块每一条 return 都
      //    必须说出这一轮的结局，TypeScript 因此是一次编译期检查（硬规则 9：可见性≠执行 ⇒ 给它造
      //    产物）。词表与语义见 driver-runtime.ts 的 FACT_OUTCOMES —— 读写两侧共用同一份声明（硬规则 5b）。
      const fact = (state: Fact["state"], outcome: FactOutcome, value: Record<string, unknown>, reason: string): Fact<Record<string, unknown>>[] =>
        [{ name: decl.name, value: { ...scheduleIdentity, ...value, outcome }, state, reason }];

      // ① 持久窗口：driver 重启不重触发（loop 的 lastRun 是进程内存态；见本文件头注释）。
      if (trigger.kind === "interval" && typeof trigger.minutes === "number") {
        const last = Number(readLastRunMap(lastRunPath)[decl.name]);
        if (Number.isFinite(last) && last > 0 && started - last < trigger.minutes * 60_000) {
          const agoMin = Math.round((started - last) / 60_000);
          return fact("not-evaluated", "not-due", { fired: false, triggerState: "not-due", carrier: path.relative(opts.root, findingsPath) },
            `within durable last-run window (ran ${agoMin}m ago, interval ${trigger.minutes}m) — not re-fired`);
        }
      }

      // ② 探针规格 fail-closed（读不到 ⇒ 未评估，⛔ 不伪装成「没找到重复」）。
      let spec: Awaited<ReturnType<typeof readProbeSpec>>;
      try {
        spec = readProbeSpec(decl.probe as string, pluginRoot);
      } catch (e) {
        return fact("not-evaluated", "unknown", { fired: false, triggerState: "blocked", carrier: path.relative(opts.root, findingsPath) },
          `probe spec unreadable: ${(e as Error).message}`);
      }

      // ③ halt 是轮内的闸：只挡 spawn，不挡观测（gap-drain-on-routine-driver-empties-…）。
      if (ctx?.halted === true) {
        return fact("not-evaluated", "unknown", { fired: false, triggerState: "blocked", probe: decl.probe, carrier: path.relative(opts.root, findingsPath) },
          "halted: probe spawn suppressed (halt gates the spawn, not the routine track)");
      }

      // ③b 主仪器可用性前置（宿主事实，规格读不出）。不可用 ⇒ **零 spawn** 的 not-evaluated，
      //     理由里点名仪器、查过什么、以及规格声明的 fallback——「本机没有仪器」与「仪器跑挂了」
      //     在读数上必须不同形（硬规则 3b/9）。
      if (opts.instrumentPreflight) {
        const avail = opts.instrumentPreflight(spec.instrument, decl);
        if (avail.state === "unavailable") {
          return fact("not-evaluated", "unknown", {
            fired: false, triggerState: "blocked", probe: decl.probe, instrument: spec.instrument,
            fallback: spec.fallback, instrumentAvailable: false,
            carrier: path.relative(opts.root, findingsPath),
          }, `instrument '${spec.instrument}' unavailable on this host (${avail.detail}) — probe not spawned; fallback declared: '${spec.fallback}'`);
        }
      }

      // ③c 声明面一致性前置：FALLBACK 段里点名的每条路径必须存在且通过 fixture run（模块图能
      //     解析）。⛔ 这是与 ③b 不同的失败：③b 是「本机没有主仪器」，这里是「规格自己指向了
      //     不存在/跑不起来的路径」——两者都记 not-evaluated 且零 spawn，但理由必须不同形，
      //     否则「路径写错了」会伪装成「主机缺仪器」（硬规则 3b）。
      {
        const fb = checkProbeFallbacks(pluginRoot, { probe: decl.probe as string });
        if (!fb.evaluated) {
          return fact("not-evaluated", "unknown", {
            fired: false, triggerState: "blocked", probe: decl.probe, fallback: spec.fallback,
            carrier: path.relative(opts.root, findingsPath),
          }, `fallback preflight could not be evaluated: ${fb.reason} — probe not spawned`);
        }
        if (!fb.ok) {
          return fact("not-evaluated", "unknown", {
            fired: false, triggerState: "blocked", probe: decl.probe, fallback: spec.fallback,
            fallbackPathViolations: fb.violations.map((v) => ({ path: v.relPath, probe: v.probe, line: v.line, reason: v.reason })),
            carrier: path.relative(opts.root, findingsPath),
          }, `declared fallback is not runnable (${fb.violations.length} path(s)): ${fb.violations.map((v) => `${v.relPath}: ${v.reason}`).join("; ")} — probe not spawned`);
        }
      }

      // ④ spawn 一个全新上下文（每次都是新进程 ⇒ 抗漂移靠这个，不靠提示词）。
      const prompt = buildProbePrompt(spec.objective, { workspace: opts.root, name: decl.name });
      let argv: string[];
      try {
        argv = opts.probeArgv ? opts.probeArgv(prompt, decl) : launchArgv(role, prompt, opts.root);
      } catch (e) {
        return fact("failed", "failed", { fired: false, triggerState: "blocked", probe: decl.probe }, `probe argv unavailable (profiles?): ${(e as Error).message}`);
      }
      const before = snapshotTrackedChanges(opts.root);
      const r = await spawnFn(argv, { timeoutMs: opts.probeTimeoutMs, collectStderr: true });
      const durationMs = clock() - started;
      const base = { fired: true, triggerState: "fired" as const, probe: decl.probe, role, durationMs, exit: r.status, carrier: path.relative(opts.root, findingsPath) };
      if (r.error) {
        return fact("failed", "failed", base, `probe spawn error: ${r.error.message}`);
      }

      // ⑤ FILE-ONLY 守卫：探针运行期间不得改动 tracked 文件。归因见 probe-write-guard.ts 文件头：
      //    ABI/routine 载体（tasks/goals/adr/meta/.quay）上的并发写入不归咎于探针，但必须留痕；
      //    其余路径新增改动 = 违约（fail-closed）。
      const attribution = attributeProbeWriteViolations(
        before,
        snapshotTrackedChanges(opts.root),
      );
      if (attribution === null) {
        return fact("not-evaluated", "unknown", base, "FILE-ONLY guard could not read the tree (git unavailable) — probe output NOT trusted, nothing recorded");
      }
      if (attribution.violations.length > 0) {
        return fact("failed", "failed", { ...base, writeViolations: attribution.violations.slice(0, 10) },
          `probe violated FILE-ONLY: ${attribution.violations.length} tracked file(s) changed during the spawn (${attribution.violations.slice(0, 3).join(", ")}) ⇒ nothing recorded`);
      }

      // ⑥ 结构化产出 → 载体。读不懂 ⇒ failed（⛔ 不猜、不落半条）。
      const parsed = parseProbeFindings(r.stdout ?? "");
      if (!parsed) {
        // 诊断落盘：「读不懂」若不留原件，就只剩一句无法追查的话（硬规则 3b 的代价形态——
        // 第一次真跑 310s 的输出因此不可查）。原文写到 stateDir，路径进 Fact。
        const rawPath = path.join(stateDir, `routine-probe-failed-${started}.out`);
        let rawRel: string | null = null;
        try {
          fs.mkdirSync(path.dirname(rawPath), { recursive: true });
          fs.writeFileSync(rawPath, String(r.stdout ?? ""), "utf8");
          rawRel = path.relative(opts.root, rawPath);
        } catch { /* 诊断落盘失败不致命 */ }
        return fact("failed", "failed", { ...base, ...(rawRel ? { rawProbeOutput: rawRel } : {}) },
          `unparseable probe output (exit ${r.status})${rawRel ? ` — raw stdout saved to ${rawRel}` : ""} — expected one JSON object per the probe's output contract`);
      }
      const runId = `${decl.name}-${started}`;
      const tasksDir = opts.tasksDir ?? path.join(opts.root, "tasks");
      // ⑥b remedy availability —— 本条（gap-ac214-seventh-crossing-blocked-remedy-has-no-consumer）的
      //     要点：把「本机可执行的产出者 = 0」从一个**探针自发字段**（只活在 inventory/notes 散文里、
      //     零消费者）升成**规格声明的取值**，并在**立案链**里消费它。⛔ 这里是**机械**评估：与探针
      //     自报值分开记录、机械值优先（它可复现，而探针自报值是每轮重新释义的）。⛔ 不执行产出者 ——
      //     只跑 mapping 声明的**可达性探针**（一条 BatchMode ssh 的 trivial 远程命令）。
      const mappingRel = (spec.output_routing as Record<string, unknown> | undefined)?.producers_file;
      const mappingDeclared = typeof mappingRel === "string" && mappingRel.trim() !== "";
      // ⚠️ 三值，⛔ 不把「未声明」与「声明了但读不懂」合并（硬规则 3b；第一版合并过，被 (f) 的
      //    「no registry declared」用例抓住）：undefined = 未声明 ⇒ 闸不适用；null = 读不懂 ⇒ fail-closed。
      const mappingPath = mappingDeclared ? resolveMappingPath(opts.root, pluginRoot, String(mappingRel)) : null;
      const mapping = mappingPath
        ? readProducerMapping(mappingPath)
        : { producers: undefined as undefined, executionProbe: null as ExecutionProbeDecl | null, commands: new Map<string, string>() };
      const registeredProducers = mapping.producers;
      const executionProbe = mapping.executionProbe;
      const remedySpec = (spec.output_routing as Record<string, unknown> | undefined)?.remedy_availability;
      const remedySpecValues = remedySpec && typeof remedySpec === "object" && !Array.isArray(remedySpec)
        ? (Array.isArray((remedySpec as Record<string, unknown>).values)
          ? ((remedySpec as Record<string, unknown>).values as unknown[]).map((v) => String(v).trim()).filter(Boolean)
          : [])
        : [];
      const remedy = ((): RemedyAvailability => {
        if (!executionProbe) {
          return {
            status: "not-declared", evaluated: false, source: "none", probeId: null, probeReported: null,
            specValues: remedySpecValues, observed: null,
            reason: `${String(mappingRel ?? "<no mapping>")} declares no execution_probe ⇒ remedy availability not applicable to this routine (⛔ NOT the same as 'executable')`,
          };
        }
        const run = (opts.runExecutionProbe ?? defaultRunExecutionProbe)(executionProbe);
        const mechanical = classifyExecutionProbeResult(executionProbe, run);
        const obj = extractJsonObject(r.stdout ?? "") as Record<string, unknown> | null;
        const reportedKey = remedySpec && typeof remedySpec === "object" && !Array.isArray(remedySpec)
          && typeof (remedySpec as Record<string, unknown>).key === "string" && String((remedySpec as Record<string, unknown>).key).trim()
          ? String((remedySpec as Record<string, unknown>).key).trim()
          : "remedyAvailability";
        return foldProbeReportedValue(mechanical, obj ? obj[reportedKey] : null, remedySpecValues);
      })();
      const records: Record<string, unknown>[] = [{
        ts: new Date(started).toISOString(),
        kind: "scan-round",
        routine: decl.name,
        probe: decl.probe,
        role,
        runId,
        findings: parsed.findings.length,
        malformed: parsed.malformed,
        shards: parsed.shards,
        inventory: parsed.inventory,
        notes: parsed.notes,
        // ⛔ 顶层、独立取值（硬规则 3b）：⛔ 不与 inventory/notes 散文混写 —— 一个只活在散文里的
        //    读数没有消费者，正是本条要关掉的那个形态。词表由探针规格声明（`remedy_availability`）。
        remedy_availability: remedy,
        exit: r.status,
        durationMs,
      }, ...parsed.findings.map((f) => ({
        ts: new Date(started).toISOString(),
        kind: "finding",
        routine: decl.name,
        probe: decl.probe,
        runId,
        findingId: f.id,
        // THE STABLE IDENTITY ACROSS SCANS (task gap-routine-finding-task-effect-lineage): the probe
        // emits the SAME findingId for a re-discovery of a concept, so `routine|findingId` survives the
        // round boundary where `symbols` and `path:line` files do not. Written here — at the producer —
        // so the closed-loop report READS it instead of re-deriving a second answer (硬规则 5b).
        // ⛔ `null` when either half is absent, never a `<none>` placeholder (硬规则 3b).
        concept_key: routineConceptKey(decl.name, f.id),
        concept_key_reason: routineConceptKey(decl.name, f.id) === null
          ? "the-finding-carries-no-routine-or-no-findingId-to-key-on"
          : null,
        dupKind: f.kind,
        subject: f.subject,
        symbols: f.symbols,
        files: f.files,
        verdict: f.verdict,
        rationale: f.rationale,
        suggestedAction: f.suggestedAction,
        // 主体的新鲜度余量（探针契约里本来就声明、此前被解析器丢掉的那个字段）：落进载体，这样
        // `repeatRejectionDecision` 的第二个前提（margin < 0）在载体上是**可复核的输入**，而不是
        // 只活在当轮进程内存里（硬规则 3b：一个没有消费者的诚实读数与「没看过」同形）。
        margin: f.margin,
      }))];
      let recorded = 0;
      try {
        recorded = appendRoutineFindings(findingsPath, records);
      } catch (e) {
        return fact("failed", "failed", base, `carrier append failed: ${(e as Error).message}`);
      }

      // ⑦ 机械立案（AC5/AC6）：append 之后，把 actionable finding 经三道闸落成**新任务文件**。
      //    ⛔ FILE-ONLY —— 只立案，不执行（缺口重跑/修复仍归派发链）。见本文件头部与 selectFilings 注释。
      //    产出者登记面与执行探针都在 ⑥b 一次读完（⛔ 同一份文件不读第二遍）。
      if (mappingDeclared && registeredProducers === null) {
        // fail-closed：登记面声明了却读不懂 ⇒ 不立案（⛔ 不得把「读不懂」当成「没有未登记的」）。
        return fact("failed", "failed", { ...base, runId, recordsAppended: recorded, producerRegistry: String(mappingRel) },
          `producer registry declared but unreadable (${String(mappingRel)}) ⇒ no findings filed this round, carrier records kept`);
      }
      let dispositions: FilingDisposition[] = [];
      const filed: string[] = [];
      const escalated: string[] = [];
      const fileErrors: string[] = [];
      if (opts.filingEnabled !== false) {
        dispositions = selectFilings(parsed.findings, {
          routine: decl.name, probe: decl.probe as string, runId, ts: new Date(started).toISOString(),
          carrierPath: findingsPath, carrierRel: path.relative(opts.root, findingsPath),
          tasksDir, nowMs: started,
          // ⛔ 真实生产调用点：K 与全局天花板都从 drivers.yml 的 `routine_quota` 段读出（⛔ 不是孤儿
          //    字面量 DEFAULT_RATE）。`filingRate` 只是测试缝 —— 它一旦给出就覆盖配置读出的 K。
          k: opts.filingRate ?? routineK(opts.root, decl.name),
          globalCeiling: routineGlobalCeiling(opts.root),
          // rate 窗口同样从 drivers.yml 读出（⛔ 不是孤儿常量 FILING_WINDOW_MS）——见 routineWindowMs。
          windowMs: routineWindowMs(opts.root),
          registeredProducers,
          remedy, remedyProbe: executionProbe,
        });
        for (const d of dispositions) {
          if (!d.accepted || !d.taskId) continue;
          const f = parsed.findings.find((x) => x.id === d.findingId);
          if (!f) continue;
          // 单行标题：rationale 里的换行会让 `task create --title` 写出 YAML 折行块（实测），难看且易漂。
          // 升级形态在标题前加一个可见前缀，使板上「人可见通道」的立案与可派发立案在标题面即可区分；
          // ⛔ **两种升级各用各的前缀**——把它们都写成 `[remedy-blocked]` 会让板上「补救做不了」与
          // 「补救每次都被限流闸拒」这两种**成因相反**的升级在标题面同形（硬规则 3）。
          const prefix = d.escalationForm === "repeat-rejection" ? " [repeat-rejected] " : d.escalate ? " [remedy-blocked] " : ": ";
          const title = `${decl.name}${prefix}${String(f.rationale).replace(/\s+/g, " ").trim()}`.slice(0, 180);
          // ⚠️ `repeatRejectionDecision` 的输入（margin / 连续轮次 / 闸名）**逐字来自本轮的处置**
          //    （`d.repeatReading`，由那条判据产出），⛔ 不在这里重新解析 `d.reason` 或重新推导 ——
          //    重新解析字符串就是造第二份真相源（硬规则 5b）。
          const body = renderRoutineTaskBody({ ...f }, {
            routine: decl.name, probe: decl.probe as string, runId, carrier: path.relative(opts.root, findingsPath),
            ts: new Date(started).toISOString(), taskId: d.taskId,
          }, d.escalationForm === "repeat-rejection" && d.repeatReading ? {
            repeatRejection: d.repeatReading,
          } : d.escalate ? {
            blocked: {
              probeId: remedy.probeId,
              observed: remedy.observed,
              remedy: executionProbe?.remedy ?? null,
              // ⛔ 逐字来自 mapping 自己的 `producers[].command`（同一次读，`mapping.commands`）——
              //    升级体里 ⛔ 不重打一份命令，那会制造第二个真相源（硬规则 5b）。
              producerCommand: (f.producer ? mapping.commands.get(String(f.producer).trim()) : null) ?? null,
            },
          } : undefined);
          // 升级形态落 `needs-human`：本项目现成的「人可见、不进派发候选」通道。⛔ 不新增成因枚举、
          // ⛔ 不新增再入队路径（人 2026-09-20 裁定）；⛔ 也不给这个任务加任何成因类 frontmatter 字段。
          const escalateStatus = d.escalate ? "needs-human" : null;
          const w = opts.fileTaskFn
            ? await opts.fileTaskFn(d.taskId, title, body, escalateStatus)
            : fileRoutineTask(opts.root, opts.kernelPluginRoot ?? null, d.taskId, title, body, ["gap", "routine-filed", decl.name], tasksDir, escalateStatus);
          if (w.ok) {
            // 写盘即提交（与载体同一条判据）：⛔ 不留一个「已立案但没人提交」的任务文件。
            // ⚠️ 实测这里通常是**空转**——`quay-native task create` 自己就提交它写的文件（见
            //    commitRoutineWrite 的注释）。保留它是为了不依赖那个「CLI 会提交」的假设（非 git
            //    工作区里它做不到），而 commitRoutineWrite 已把「已提交」与「提交失败」分开。
            const taskRel = path.relative(opts.root, path.join(tasksDir, `${d.taskId}.md`));
            const tc = commitRoutineWrite(opts.root, taskRel, `routine(${decl.name}): file ${d.taskId} from finding ${d.findingId}`);
            filed.push(d.taskId);
            if (d.escalate) escalated.push(d.taskId);
            if (!tc.ok) fileErrors.push(`${d.taskId}: filed but not committed — ${tc.reason}`);
          } else {
            fileErrors.push(`${d.taskId}: ${w.reason}`);
          }
        }
      }
      // 立案轮次落痕（rate 窗口的唯一读数来源；⛔ 不另立计数器文件）。
      try {
        appendRoutineFindings(findingsPath, [{
          ts: new Date(started).toISOString(), kind: "filing-round", routine: decl.name, probe: decl.probe,
          runId, evaluated: opts.filingEnabled !== false,
          candidates: parsed.findings.length,
          filed,
          // 升级面单独一类（⛔ 不与 `filed` 合并）：这两条通道的产物**形状不同、消费者不同**，
          // 合并会让「本轮走了人可见通道」与「本轮照常派发」在载体里同形（硬规则 3）。
          escalated,
          // 升级的**形态**（⛔ 两种成因相反的升级不得同形，硬规则 3）：`blocked` = 补救在本机不可执行；
          // `repeat-rejection` = 补救可执行、却被限流闸连续拒下。这条是本任务新增的那一种。
          escalated_repeat_rejection: dispositions.filter((d) => d.escalationForm === "repeat-rejection" && d.accepted)
            .map((d) => ({ findingId: d.findingId, taskId: d.taskId, reason: d.reason })),
          remedy_availability: remedy.status,
          rejected: dispositions.filter((d) => !d.accepted).map((d) => ({ findingId: d.findingId, gate: d.gate, reason: d.reason })),
          // **id 派生的可审计痕**（`gap-ac214-eleventh-crossing-…` 的 Requested action §2）：只记非平凡
          // 的那几级（基名可用时不留痕，⛔ 不制造普遍漂移）。`collision-escape` 那一级是本任务新增的 ——
          // 它让「基名 + 哈希后缀都被占」不再等于「该主体被永久封印」，而新 id 与它的派生规则在这里可核。
          // ⛔ 只记**接受**的条目：被拒的候选没有产 id，把它的名字写进来会让痕指向一个不存在的文件。
          id_derivation: dispositions.filter((d) => d.accepted && d.idRule).map((d) => ({
            findingId: d.findingId, taskId: d.taskId, rule: d.idRule, escapedFrom: d.escapedFrom ?? null,
            note: d.idRule === "collision-escape"
              ? `base slug taken AND its sha1(findingKey)[0:8] suffix taken ⇒ the round's own UTC stamp was appended (⛔ existing task bodies are never overwritten; COLLISION_ESCAPE_MAX=${COLLISION_ESCAPE_MAX})`
              : "base slug taken ⇒ sha1(findingKey)[0:8] appended",
          })),
          // 去重读数的**独立落痕**（枚举，⛔ 不布尔）：本条任务之前，被接受的立案只留一个 task id，
          // 于是「板上只有 done / 拥有者状态读不出」这两条判据在载体上**没有消费者**（硬规则 3b 的
          // 形态：一个诚实的读数，若无消费者就与「没看过」同形）。这里按候选逐条记 `state` 与
          // `matchedKey`，接受的条目另带那条已经携带该事实的 reason（拒绝侧的 reason 已在 `rejected`）。
          dedup_state: dispositions.flatMap((d) => (d.dedup ? [{
            findingId: d.findingId, taskId: d.taskId, accepted: d.accepted,
            state: d.dedup.state, matchedKey: d.dedup.key || null,
            ...(d.accepted ? { reason: d.reason } : {}),
          }] : [])),
          errors: fileErrors,
        }]);
      } catch { /* 立案落痕失败不推翻本轮读数 */ }

      // ⑧ 追加即提交（AC7）：本轮的全部追加（scan-round + finding + filing-round）在**同一次动作**里
      //    落到 HEAD，于是「例程写了、还没人提交」这个丢失窗口长度归零。失败只报不抛（见其注释）。
      const carrierRel = path.relative(opts.root, findingsPath);
      const commit = commitRoutineWrite(opts.root, carrierRel, `routine(${decl.name}): findings round ${runId}`);

      // last-run 只在**真的产出了记录**之后写回：违约/失败轮不占窗口，下一轮仍会重试。
      try { writeLastRun(lastRunPath, decl.name, started); } catch { /* last-run 写失败 ⇒ 下轮重跑，不致命 */ }

      // 立案失败**不得与合格同形**（硬规则 3b）：本轮声明了立案面（filingEnabled !== false），却没有
      // 一条被接受的 finding 落成任务，且每次尝试都带回了理由 ⇒ 这一轮不能读作 verified。
      // ⚠️ 这与「探针没跑」不同：读数（findings / recordsAppended）是完整的，故 reason 逐条带出
      //    `fileErrors`，而不是复述成一次探针失败。曾经这里无条件返回 verified ⇒ 第三方宿主上永不立案，
      //    而每个 quality-round 都读作正常（gap-probe-routine-kernel-plugin-root-not-passed-…）。
      const filingFailed = filed.length === 0 && fileErrors.length > 0;

      // AC5 的红侧：探针点名了一个**未登记**的产出者 = 探针自身的完整性缺陷（它凭空造了一个主体）
      // ⇒ 本轮判 failed 并**逐条指名**（⛔ 不静默降级成一条普通 rejected 记录）。登记齐备 ⇒ verified。
      const producerRejects = dispositions.filter((d) => d.gate === "producer");
      if (producerRejects.length > 0) {
        return fact("failed", "failed", {
          ...base, runId, recordsAppended: recorded, findings: parsed.findings.length, malformed: parsed.malformed,
          filed, filingRejected: dispositions.length - filed.length, carrierCommit: commit.ok ? "committed" : commit.reason,
          unregisteredProducers: producerRejects.map((d) => ({ findingId: d.findingId, reason: d.reason })),
        }, `probe named ${producerRejects.length} UNREGISTERED producer(s) — nothing filed for them: ${producerRejects.map((d) => `${d.findingId ?? "<no-id>"} (${d.reason})`).join("; ")}`);
      }
      if (filingFailed) {
        return fact("failed", "failed", {
          ...base, runId, recordsAppended: recorded, findings: parsed.findings.length, malformed: parsed.malformed,
          filed, escalated, remedy_availability: remedy.status,
          carrierCommit: commit.ok ? "committed" : commit.reason,
          filingErrors: fileErrors,
        }, `deep scan recorded ${recorded} record(s) but FILING FAILED — 0 of the accepted finding(s) became a task: ${fileErrors.join("; ")}`);
      }
      // 成功的一轮按**产出条数**分成两个结局（⛔ 不是按 reason 的措辞，也⛔不是按 state：state 在
      // 「找到 0 条」与「找到 3 条」上同为 verified，而这两者在本契约里是不同的词）。
      return fact("verified", parsed.findings.length > 0 ? "ran-with-clusters" : "ran-empty", {
        ...base,
        runId,
        findings: parsed.findings.length,
        malformed: parsed.malformed,
        shards: parsed.shards,
        inventory: parsed.inventory,
        recordsAppended: recorded,
        filed,
        escalated,
        remedy_availability: remedy.status,
        remedy_source: remedy.source,
        filingRejected: dispositions.filter((d) => !d.accepted).length,
        carrierCommit: commit.ok ? "committed" : commit.reason,
      }, `deep scan ran: ${parsed.findings.length} structured finding(s), ${parsed.malformed} malformed, ${parsed.shards ?? "?"} shard(s), ${recorded} record(s) appended to ${path.relative(opts.root, findingsPath)}, ${filed.length} filed as task(s)${escalated.length ? `, ${escalated.length} of them via the HUMAN-VISIBLE channel (remedy availability: ${remedy.status})` : ""} — remedy availability: ${remedy.status} (${remedy.reason})`);
    },
  };
}

/** 生产入口：读配置 → 选可驱动的 → 造例程表。**永不抛**（一条可选的例程轨道不得拖垮宿主 driver
 *  的启动）；读不出配置时把理由经 `error` 交回调用方去**可见地**报告（⛔ 不静默变空转）。
 *
 *  `pluginRoot` = 本次装配实际使用的规格解析根（= 传入的 override，否则 `resolveProbeSpecRoot()`）：
 *  调用方把它打进日志，「这条轨道从哪个插件根读规格」就成为一个**可观测**的事实，而不是要在
 *  出事时反推的推断（硬规则 3b/9——读不出的原因与读得懂的结果必须不同形）。 */
export function probeRoutinesFromConfig(
  root: string,
  opts: Omit<ProbeRoutineOptions, "root">,
): { routines: RoutineSpec[]; skipped: { name: string; trigger: string; reason: string }[]; error: string | null; pluginRoot: string } {
  const pluginRoot = resolveProbeSpecRoot(opts.pluginRoot);
  let decls: RoutineDecl[];
  try {
    decls = readRoutinesConfig(root);
  } catch (e) {
    return { routines: [], skipped: [], error: (e as Error).message, pluginRoot };
  }
  const { probes, skipped } = selectProbeRoutines(decls);
  return {
    routines: probes.map((d) => llmProbeRoutine(d, { ...opts, root, pluginRoot, declarationSource: "loop.routines" })),
    skipped,
    error: null,
    pluginRoot,
  };
}

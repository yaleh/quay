// control-state.ts — the control-state carrier + the caller-identity gate: the ONE implementation
// of "halt / setPreference / forceDispatch" state and of "who is allowed to ask".
// (tasks/gap-arch-reverse-edges-zero; moved down from plugin/scripts/driver-shared.ts)
//
// WHY IT EXISTS (inherited verbatim from the file it came from — AC150-3): promotion-driver and
// worker-driver run on one machine, so their halt judgment must be the same implementation
// (function-level reuse, ⛔ not copy-paste). Single source of truth:
//   控制态文件 = <root>/.quay/<kind>-control.json（worker → worker-control.json；promotion →
//   promotion-control.json）。每个 kind 一个文件（halting worker 不影响 promotion，反之亦然），
//   ⛔ 但读/写/判停的逻辑只有本文件一份——文件路径是【参数】(rel)，不是第二份实现。
//   读失败 fail-closed（读失败/解析失败 ⇒ halted=true，硬规则 3b：读不懂 ≠ 合格）。
//   `.halt` 文件机制对【驱动】退役 —— 驱动不读 `.halt`（单一真相源 = 本控制态）。
//
// ── WHY THESE MOVED DOWN (kernel/, then the sibling domain/ package) AND WHY `serveControlPlane`
//    GOES WITH THEM ────────────────────────────────────────────────────────────────────────────────
// (2026-12-09: moved `kernel/` → `domain/` by task gap-routine-architecture-analysis-god-package-
// kernel-domain-vs-primitives-mix, which left `kernel/` primitives-only. The decision record below
// is unchanged by that second move — `domain/` is still below both layers, still imports only
// `domain/`, `kernel/` and node builtins, and still creates no `packages → plugin` reverse edge.)
// DECISION (§8-①b of SPEC-architecture-consolidation-ts-and-shell-2026-09-19, the SPEC's ONE
// unsettled fork — recorded here and in the commit message because it was left to the implementer
// on purpose). Options were "inject `serveControlPlane` into serve.ts" vs "move it down". Chosen:
// MOVE DOWN. Measurements behind the choice:
//   (1) INJECTION HAS NO INJECTOR. `startServer()`'s only caller in the whole repo is
//       `packages/quay/src/cli/serve.ts` — itself under `packages/**`, so it cannot supply a plugin
//       implementation any more than `serve.ts` can. Injection would therefore mean the MCP control
//       plane silently never starts in the product (GOAL-017/AC-251's whole point is that `quay
//       serve` hosts web+control under ONE pid), a behavioral regression no check in this repo
//       would catch.
//   (2) A RUNTIME-RESOLVED DEFAULT WOULD BREAK SELF-CONTAINMENT, which is what AC4 of this task
//       actually measures. Resolving `plugin/scripts/driver-shared.ts` by a computed path at
//       runtime (the `ff-merge.ts` spawn idiom) would leave the dist bundle depending on a `.ts`
//       file that only exists in a dev checkout — i.e. it would satisfy the import-graph checker
//       by construction while making the PRODUCT less standalone. The task explicitly warns
//       against trading "an edge the import graph can read" for "an edge that does not resolve in
//       the consumer".
//   (3) "DRAGGING DRIVER SEMANTICS INTO L0" IS FALSIFIED BY THE CLOSURE, MEASURED. `serveControlPlane`'s
//       transitive closure is {this file, ./control-plane-http.ts, ../kernel/write-json-atomic.ts} +
//       `node:fs` / `node:path` / `node:http` / `node:crypto`. It does NOT reach the driver runtime:
//       `resourceGateCheck`, `resolveResourceGateScript`, `spawnSync` and `fileURLToPath` all stay
//       behind in driver-shared.ts, untouched. What moves is the control-STATE + identity-gate +
//       MCP-hosting domain — which `packages/quay/src/serve/serve.ts` has hosted in-process since stage A2
//       (AC-251), i.e. it is by then a shared primitive, which is exactly L0's definition.
// The mechanism side keeps every import site: `plugin/scripts/driver-shared.ts` re-exports this
// module, so `driver-runtime.ts`, `worker-driver.ts`, `promotion-driver.ts` and the test harnesses
// are unchanged. That is a FORWARD edge (`plugin/` → `packages/`), the sanctioned direction.
//
// Domain boundary: nothing outside `domain/` and `kernel/` except bare specifiers (node:*). Checked
// by `packages/quay/test/domain-layer.test.mjs` (and, for the `kernel/` half, by
// `plugin/scripts/import-graph-check.ts`'s conditional fourth rule: `kernelChecked`).

import fs from "node:fs";
import path from "node:path";
// The INVOCATION is `kernel/git-runner.ts`'s (semantic-dedup-scan finding
// `git-spawn-helper-nine-files`, runId `semantic-dedup-scan-1797766620698`); what stays here is this
// module's fold — a non-zero status (or a process that never ran, `status: -1`) is a BLOCKED
// activation with git's own diagnostic, never a pass. The shared runner is a `kernel/` leaf rather
// than `core/git-runner.ts` because P2 of `packages/quay/test/domain-layer.test.mjs` forbids this
// directory from importing `../core/…` (domain sits below core).
import { git as runGit } from "../kernel/git-runner.ts";
import { realpathOrResolve } from "../kernel/fs-path.ts";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";

// ── 常量 ───────────────────────────────────────────────────────────────────────────────────────────

/** worker 控制态文件的仓库相对路径（gitignored 运行时状态，worker-outcome.jsonl 同族）。单一真相源。 */
export const CONTROL_STATE_REL = ".quay/worker-control.json";

/** promotion 控制态文件的仓库相对路径（AC150-2：promotion 可被运行期 halt；同族，独立文件——
 *  halting worker 不杀 promotion、反之亦然）。 */
export const PROMOTION_CONTROL_STATE_REL = ".quay/promotion-control.json";

/** known-callers 定义点（读 QUAY_CONTROL_CALLERS，逗号分隔；缺省 outer,manager）。 */
export const CONTROL_CALLERS_ENV = "QUAY_CONTROL_CALLERS";

/** 缺省 known-callers（SPEC §5 阶段 3：调用方是 outer 或 manager；身份可核 = 成员在此集合内）。 */
export const DEFAULT_CALLERS = ["outer", "manager"] as const;

/** 身份 header 的【小写】键（HTTP header 名大小写不敏感，Node 统一小写）。 */
export const CONTROL_HEADER = "mcp-caller-id";

/** 身份 header 的展示名（文档/错误消息用）。 */
export const CONTROL_HEADER_NAME = "Mcp-Caller-Id";

// ── 控制态（单一真相源）：控制态 + 身份 + halt 派发闸 ──────────────────────────────────────────────

/** 一条强制派发记录（forceDispatch 落盘，驻留驱动的 selector 环消费）。 */
export interface ForcedDispatch {
  task: string;
  reason: string | null;
  caller: string;
  at: string;
}

/** 控制态（单一真相源）。halted = 停止【新】派发（不杀在飞）；preference = selector 倾向存储。
 *
 *  `relax_halted`（GOAL-037 / AC-367）：**自动收紧闸** —— 为真时 touches 放宽谓词在 `mode: live`
 *  下也保持阻塞（「放宽比不放宽多花太多」被判定成立后把放宽收回来）。它**住在既有载体里**
 *  （`.quay/worker-control.json`），⛔ 不新造哨兵文件；也**不是**第二个 `halted`：
 *  `halted` 停【一切新派发】、由人经控制面发出；`relax_halted` 只停【放宽放行】、由轮末的自动收紧
 *  判定写入。两者互不代替（一个为真不得让另一个读成真）。
 *
 *  ⛔ 缺键读作 `false`（旧载体没有这个键——「没写过」不等于「写过 true」）；但**读不懂整份载体**
 *  （读失败/解析失败）⇒ 两个闸都取 `true`，因为自动收紧的方向是**宁可不放宽**（硬规则 3b）。 */
export interface ControlState {
  schemaVersion: 1;
  halted: boolean;
  halted_by: string | null;
  halted_at: string | null;
  preference: Record<string, string>;
  forced: ForcedDispatch[];
  relax_halted: boolean;
}

export function defaultControlState(): ControlState {
  return { schemaVersion: 1, halted: false, halted_by: null, halted_at: null, preference: {}, forced: [], relax_halted: false };
}

/** 把任意解析结果合并为 ControlState（缺失字段取缺省，不信任输入形状）。 */
export function mergeControlState(parsed: unknown): ControlState {
  const d = defaultControlState();
  if (!parsed || typeof parsed !== "object") return d;
  const p = parsed as Record<string, unknown>;
  return {
    schemaVersion: 1,
    halted: typeof p.halted === "boolean" ? p.halted : d.halted,
    halted_by: typeof p.halted_by === "string" ? p.halted_by : null,
    halted_at: typeof p.halted_at === "string" ? p.halted_at : null,
    preference:
      p.preference && typeof p.preference === "object" && !Array.isArray(p.preference)
        ? { ...(p.preference as Record<string, string>) }
        : {},
    forced: Array.isArray(p.forced)
      ? (p.forced as unknown[]).filter((f): f is ForcedDispatch => !!f && typeof f === "object")
      : [],
    // `relax_halted` 的缺省方向与上面几个字段**相反**，这是刻意的：本闸的作用是【停止放宽】，
    // 所以「没写过」（undefined）/「显式清空」（null）⇒ `false`（AC7 的「旧载体缺键 ≠ true」、
    // AC6 的人工清零），而**一个读不懂的值**（字符串 `"yes"` / 数字 / 对象）⇒ `true`
    // （宁可不放宽；把它读成 `false` 就是把「读不懂」伪装成「未收紧」，硬规则 3b）。
    relax_halted:
      typeof p.relax_halted === "boolean"
        ? p.relax_halted
        : p.relax_halted === undefined || p.relax_halted === null
          ? false
          : true,
  };
}

/** Shared activation guard result; not-applicable is distinct from pass/blocked. */
export interface FastActivationSafety {
  ok: boolean;
  state: "pass" | "not-applicable" | "blocked";
  reasons: string[];
}

/**
 * The one fast Git safety gate shared by every transition that activates a driver kind.
 * It checks only activation hazards: disposable linked worktree root, merge/conflicts, and tracked
 * modifications. Untracked evidence/runtime output and broader project-health dimensions are excluded.
 * A non-Git consumer workspace is explicitly not-applicable; once Git metadata is found, unreadable
 * Git state fails closed. This is not a project-health audit and must not run the full suite.
 */
export function checkFastActivationSafety(root: string): FastActivationSafety {
  let hasGitMetadata = false;
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) { hasGitMetadata = true; break; }
    const parent = path.dirname(dir);
    if (parent === dir) break;
  }
  if (!hasGitMetadata) {
    return { ok: true, state: "not-applicable", reasons: ["no Git metadata in workspace ancestry; Git safety checks do not apply"] };
  }
  const run = (args: string[]): { ok: true; stdout: string } | { ok: false; reason: string } => {
    // `timeout` / `maxBuffer` are this caller's own policy (a 5s liveness probe, 1 MiB of output);
    // a killed or un-spawnable git is `status: -1` (NOT-ASKED) and folds into the same BLOCKED arm
    // as a measured non-zero exit here, because for activation safety "could not look" is not a pass.
    const r = runGit(root, args, { timeout: 5_000, maxBuffer: 1024 * 1024 });
    if (r.status !== 0) {
      const detail = String(r.stderr ?? "").trim() || (r.status === -1 ? "git could not be invoked" : "");
      return { ok: false, reason: `git ${args.join(" ")} could not be evaluated: ${detail.slice(0, 240) || "no diagnostic"}` };
    }
    return { ok: true, stdout: String(r.stdout ?? "") };
  };
  const reasons: string[] = [];
  const top = run(["rev-parse", "--show-toplevel"]);
  const common = run(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!top.ok || !common.ok) {
    const reason = "reason" in top ? top.reason : "reason" in common ? common.reason : "Git root reading failed";
    return { ok: false, state: "blocked", reasons: [reason] };
  }
  const canonical = realpathOrResolve;
  const worktreeRoot = canonical("stdout" in top ? top.stdout.trim() : "");
  const commonDir = canonical("stdout" in common ? common.stdout.trim() : "");
  const primaryRoot = canonical(path.dirname(commonDir));
  if (worktreeRoot !== primaryRoot) {
    reasons.push(`resident drivers must be carried by the primary checkout (${primaryRoot}), not linked worktree ${worktreeRoot}`);
  }
  const gitDir = run(["rev-parse", "--absolute-git-dir"]);
  if ("reason" in gitDir) reasons.push(gitDir.reason);
  else if (fs.existsSync(path.join(gitDir.stdout.trim(), "MERGE_HEAD"))) reasons.push("merge is in progress (MERGE_HEAD exists)");
  const conflicts = run(["ls-files", "-u"]);
  if ("reason" in conflicts) reasons.push(conflicts.reason);
  else if (conflicts.stdout.trim()) reasons.push("unmerged index entries exist");
  const tracked = run(["status", "--porcelain=v1", "--untracked-files=no"]);
  if ("reason" in tracked) reasons.push(tracked.reason);
  else if (tracked.stdout.trim()) reasons.push("tracked files or index contain uncommitted changes");
  return reasons.length
    ? { ok: false, state: "blocked", reasons }
    : { ok: true, state: "pass", reasons: [] };
}

/**
 * 读控制态（单一真相源）。缺失 ⇒ 缺省（未 halt）；任何【读失败/解析失败】⇒ fail-closed（halted=true，
 * 硬规则 3b：读不懂 ≠ 合格，绝不伪装成「未 halt」）。返回 { state, parseError }。
 * `rel` = 控制态文件路径（缺省 worker 的 CONTROL_STATE_REL；promotion 传 PROMOTION_CONTROL_STATE_REL）。
 */
export function readControlState(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
  rel: string = CONTROL_STATE_REL,
): { state: ControlState; parseError: string | null } {
  const file = path.join(root, rel);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? (e as { code?: string }).code : undefined;
    if (code === "ENOENT") return { state: defaultControlState(), parseError: null };
    return { state: { ...defaultControlState(), halted: true, relax_halted: true }, parseError: `could not read control state at ${file}` };
  }
  try {
    return { state: mergeControlState(JSON.parse(text)), parseError: null };
  } catch {
    return { state: { ...defaultControlState(), halted: true, relax_halted: true }, parseError: `unparseable control state at ${file}` };
  }
}

/** 写控制态（原子：经 writeJsonAtomic 写 .tmp 再 rename，避免派发环读到半截）。返回落盘路径。 */
export function writeControlState(root: string, state: ControlState, rel: string = CONTROL_STATE_REL): string {
  const file = path.join(root, rel);
  writeJsonAtomic(file, state);
  return file;
}

/** halt 闸（AC1）：派发环在 spawn 前读它。halted=true ⇒ 停止【新】派发（不杀在飞）。fail-closed。 */
export function isHalted(root: string, env: NodeJS.ProcessEnv = process.env, rel: string = CONTROL_STATE_REL): boolean {
  return readControlState(root, env, rel).state.halted;
}

/** halt 操作（AC1 语义）：只翻 halted/halted_by/halted_at，不触碰任何在飞 worker。 */
export function applyHalt(
  state: ControlState,
  caller: string,
  halted = true,
  nowIso = new Date().toISOString(),
): ControlState {
  return { ...state, halted, halted_by: halted ? caller : null, halted_at: halted ? nowIso : null };
}

/** setPreference 操作：写 preference[k]=v（selector 的倾向存储）。 */
export function applyPreference(state: ControlState, key: string, value: string): ControlState {
  return { ...state, preference: { ...state.preference, [key]: value } };
}

/** 自动收紧闸操作（GOAL-037 / AC-367）：**只**翻 `relax_halted` 这一个键。
 *
 *  ⛔ 刻意不做 `{...state, ...}` 之外的任何事：`halted` / `halted_by` / `halted_at` / `preference` /
 *  `forced` 逐字保留 —— 自动收紧**不得**抹掉人工 halt，也不得清掉强制派发（AC7）。
 *  ⛔ 也刻意**没有**「未超阈值就自动放开」的分支：本闸是单向的（人经 AC6 的方式清零），
 *  否则单个好轮就能把收紧解除，而「放宽是一个单向棘轮」正是本缺口的一半。 */
export function applyRelaxHalt(state: ControlState, relaxHalted = true): ControlState {
  return { ...state, relax_halted: relaxHalted };
}

/** forceDispatch 操作：append 一条强制派发记录（驻留驱动的 selector 环消费）。 */
export function applyForceDispatch(
  state: ControlState,
  task: string,
  reason: string | null,
  caller: string,
  nowIso = new Date().toISOString(),
): ControlState {
  return { ...state, forced: [...state.forced, { task, reason, caller, at: nowIso }] };
}

// ── 身份（AC2/AC3）：显式传 + 可核 + 无身份拒 ───────────────────────────────────────────────────────

/** known-callers（可核 = 调用方必须在此集合内）。读 CONTROL_CALLERS_ENV，缺省 DEFAULT_CALLERS。 */
export function knownCallers(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const raw = env[CONTROL_CALLERS_ENV];
  const list = raw && raw.trim() ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [...DEFAULT_CALLERS];
  return new Set(list);
}

export type CallerResolution =
  | { ok: true; caller: string }
  | { ok: false; reason: string; code: "no-caller" | "unknown-caller" };

/**
 * 身份解析（AC2/AC3 核心）：tool 参数 `caller` 优先，其次 header `Mcp-Caller-Id`；两者皆缺 ⇒ 拒
 * （⛔ 不得按默认身份放行）；不在 knownCallers ⇒ 拒（unknown-caller）。Mcp-Session-Id 完全不参与。
 */
export function resolveCaller(opts: {
  toolArg?: string | null | undefined;
  header?: string | null | undefined;
  env?: NodeJS.ProcessEnv;
}): CallerResolution {
  const raw = (opts.toolArg ?? "").trim() || (opts.header ?? "").trim();
  if (!raw) {
    return {
      ok: false,
      code: "no-caller",
      reason: `no caller identity — pass the \`caller\` tool arg or the ${CONTROL_HEADER_NAME} header (⛔ no default identity)`,
    };
  }
  const callers = knownCallers(opts.env);
  if (!callers.has(raw)) {
    return {
      ok: false,
      code: "unknown-caller",
      reason: `unknown caller "${raw}" (known callers: ${[...callers].sort().join(", ")})`,
    };
  }
  return { ok: true, caller: raw };
}

/** 从 requestInfo.headers 取一个 header（兼容 string / string[] / Headers.get 三种形态）。 */
export function headerValue(
  headers: Record<string, string | string[] | undefined> | { get(name: string): string | null } | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  if (typeof (headers as { get?: (n: string) => string | null }).get === "function") {
    return (headers as { get(n: string): string | null }).get(name);
  }
  const v = (headers as Record<string, string | string[] | undefined>)[name];
  if (v == null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : String(v);
}

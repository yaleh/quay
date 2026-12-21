#!/usr/bin/env node
// import-graph-check.ts — 按【语句位置】解析 import/export 的模块依赖图检查器：三个结构量只降不升。
// (tasks/gap-arch-import-graph-check; 来源 orchestration/SPEC-architecture-consolidation-ts-and-shell-2026-09-19.md
//  §2 P1 / §5 Phase 0a —— 本检查器是那份 SPEC 的 Phase 0a 机械载体。)
//
// THE DEFECT THIS CLOSES（实测，非印象）:
//   archguard 把 plugin/scripts 当成单个 `(root)` 包 ⇒ `detect_cycles` 返回 `[]`；而对同一批文件自写的
//   import 图算出 3 个文件级环（1 值级 + 2 类型级）。⇒ archguard 的「0 环」只能读作「未评估」。
//   另有 packages/quay 与 quay-native 反向 import plugin/scripts 的 5 条边，没有任何检查在盯。
//   这三个量都会【回升】，所以必须是棘轮，不是一次性读数。
//
// THREE QUANTITIES（每个都是「会回升」的量 ⇒ shrink-only 棘轮）:
//   valueSccs    只用【值导入】边（`import x from` / `export … from` / 动态 `import()`；`import type`
//                与 `export type` 不算）构成的强连通分量，大小 ≥2。
//   typeSccs     把类型边也算进去才成立、但仅用值边【不】成立的 SCC（大小 ≥2）。判定：合并图上大小 ≥2
//                的 SCC 里，文件集合不等于任何 valueScc 的那些。
//   reverseEdges `packages/**` 下的文件 import `plugin/**` 或 `experiments/**` 的边 `{from,to,line}`。
//
// FOURTH RULE（kernel 边界，条件性）: 若 `packages/quay/src/kernel/` 存在，其下文件不得 import 该目录
//   之外【仓库内可解析】的模块（也不得 import `plugin/`、`experiments/`）。裸说明符（`node:fs`、npm 包）
//   不在此列 —— kernel 落点若连 node 内建都不能用就没有意义；本检查器量的是【层间越界】，不是依赖白名单。
//   目录不存在 ⇒ `kernelChecked:false` —— ⛔【不得】返回与「已检查且合格」同形的值（硬规则 3b）。
//
// FIFTH RULE（AC-911，2026-10-21；2026-12-05 起 11 条）: 已删除的 src 根转发 shim 不得复活 —— 文件重现（`git ls-files`）
//   或任一【真实】import/export 语句指向该路径都算。列表是静态字面量 ⇒ `retiredShimsChecked:true` 恒成立
//   （唯一例外是枚举本身失败，此时随 `evaluated:false` 一起上报，⛔ 不伪装成「零命中」）。
//
// SIXTH RULE（AC-913，2026-10-21）: provider 包（`packages/quay-*`，Core `packages/quay` 本体除外）不得
//   import Core 的 gate 层（`packages/quay/src/gate/**`）。provider 只依赖 ABI 表面 + 合法共享叶
//   （`kernel/*`、`core/*`）；gate/ 是 Core 的内部实现层，经它 import 等于把 provider 钉在 Core 的私有
//   结构上（AC-913 的实测缺陷：native `mcp-server.ts` 两条 gate/ 转发 shim import）。**relative 与 bare
//   都算**：相对说明符按 importer 归一，裸说明符经 Core `package.json` 的 `exports` 映射（外加
//   `quay/src/gate/…` 字面形态）——否则「改写成裸包名」就成了绕过口。
//   硬零（照 kernel 第四规则）：不进 baseline 计数键；`gateLayerChecked` 与「零违规」不共用输出值
//   （硬规则 3b：没有 provider 文件可查 / gate 目录不存在 ⇒ checked:false，⛔ 不得读作「查过且干净」）。
//
// 设计约束（每条都对应一次已发生的错误）:
//   · 按位置判定（硬规则 2）: 只认真实的 import/export 语句，注释/字符串里出现 `from "…plugin/…"` 不算。
//     复用仓库已有的 `buildNonCodeMask`（plugin/scripts 中 13 处依赖它），不新造掩码。
//   · 数据源 `git ls-files`，不用 `find` —— 一次 `find` 曾扫进 `.claude/worktrees/*`（4806 个副本）把计数
//     污染 10 倍以上。
//   · 符号链接按 realpath 去重: `experiments/quay-perpetual-stream/scripts/` 有 22 个指向 `plugin/scripts/`
//     的符号链接，同一文件只算一个节点。
//   · 读不懂输入要说出来（硬规则 3b）: `evaluated:true|false`；解析失败 / git 不可用 / 无文件 ⇒
//     `evaluated:false` + exit 2，**不得** exit 0。⚠️ 本文件因此【不使用仓库惯用的 exit 3 = NOT-EVALUATED】：
//     本任务的 CLI 契约把「用法/环境错误」与「读不懂」合并为 exit 2，理由是这条不变量的判据就是
//     「图能不能被读出来」——读不出来本身就是该不变量被违反，fail-closed。套件侧 run_checker 对 exit 2
//     与 exit 1 同样处理（RED），对 exit 3 才会吞成 0，因此这里不存在「静默变绿」的通道。
//   · 棘轮形态照 plugin/scripts/quay-init-closure-ratchet.ts：基线是数据文件 plugin/import-graph-baseline.json；
//     读数 > 基线 ⇒ exit 1；同时【工作树基线的值相对 git HEAD 基线只许降不许升】（防止「调高基线」绕过）。
//     bootstrap（HEAD 尚无该文件）以当前为基线并在输出里注明 headBaseline:"absent-bootstrap"。
//   · 节点集范围（2026-11-08，routine finding `mjs-primitives-outside-both-dependency-graphs`）: `.mjs` 也是节点。
//     原过滤器只收 `/\.(ts|mts|cts)$/`，而 4 个【运行时】原语就是 `.mjs`（`packages/quay/src/primitives/`
//     下 delivery-audit / pty-frame / session-liveness / session-schema），其中 session-liveness 还跨包边界被
//     `plugin/scripts/orphan-session-check.ts` import。把它们排除在外 ⇒ 三个量都是对一个【少了 4 个真实模块】
//     的图的断言（硬规则 5：来源不完备就不能证明缺席）。声明文件 `.d.ts/.d.mts/.d.cts` 仍排除（无运行时边）。
//     `.js` 仍是范围外，由 `notAnalyzed.js` 如实报数。
//
// CLI:
//   node --experimental-strip-types plugin/scripts/import-graph-check.ts [<root>] [--json] [--selftest]
//        [--baseline <file>]
// exit 0 = 全部不超基线 · 1 = 有超出（读数回升 / 基线被调高 / kernel 越界）· 2 = 用法/环境错误(含读不懂输入)

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildNonCodeMask } from "./checker-lib.ts";
// The `git show <ref>:<rel>` seam is git-runner.ts's `showFile` (semantic-dedup-scan finding
// `plugin-readheadbaseline-x4`): this file used to open its own `execFileSync("git", …)` here with
// the parent's stderr inherited, so the BOOTSTRAP state git reports as `fatal: path … does not
// exist in 'HEAD'` leaked into every reading. Only the import-graph baseline SCHEMA remains here.
import { headExists, showFile } from "./git-runner.ts";
import { helpExit, isDirectEntry, flagValue } from "./gate-script-base.ts";
// `lineAt` was this file's own copy of the 1-based newline counter — same body as eleven others
// (semantic-dedup-scan `lineof-lineat`); the family lives once in source-text-lib.ts under ONE name.
import { lineOf } from "./source-text-lib.ts";
import { baselinePath, checkBaselineShrinkOnly } from "./ratchet-baseline.ts";
// Its own private `defaultRoot()` — "up exactly two levels from the script dir" — was one of the
// THREE byte-identical bodies filed by the semantic-dedup-scan routine as
// `defaultroot-byte-identical-quad` (runId `semantic-dedup-scan-1792033478766`). `repoRoot` is the
// home that copy should have called (and it answers by root SHAPE, not by counting levels).
// ⛔ The retired literal is not re-written here: this file sits inside the scan surface of the
// ratchet that forbids it, and that checker's own header sets the not-in-prose convention.
import { repoRoot } from "./repo-root.ts";

// ── the three measured quantities + the conditional fourth rule ─────────────────────────────────────

export interface ImportEdge {
  from: string;
  to: string;
  line: number;
  kind: "value" | "type";
}

export interface Scc {
  files: string[];
}

export interface ReverseEdge {
  from: string;
  to: string;
  line: number;
}

export interface NotAnalyzed {
  /** `.js` is the ONE extension still outside the node set. `.mjs` used to be listed here too; it is
   *  now a node (see the candidate filter in `readImportGraph`) — a field counting zero-by-construction
   *  would be a reading that cannot take a false value (硬规则 4), so it is gone rather than pinned at 0. */
  js: number;
}

/** A retired src-root forwarding shim that came BACK — either the file itself or a live import of it. */
export interface RetiredShimHit {
  /** the retired repo-relative path (as listed in RETIRED_SRC_ROOT_SHIMS). */
  path: string;
  kind: "file" | "import";
  /** the importing file (kind:"import" only). */
  from?: string;
  /** the line of the import statement (kind:"import" only). */
  line?: number;
}

/** A provider-package file importing Core's gate layer (the SIXTH rule's hit). */
export interface GateLayerViolation {
  /** the importing provider file (repo-relative, canonicalised). */
  from: string;
  /** the gate module it names (repo-relative), whether or not the file still exists. */
  to: string;
  /** the raw module specifier as written — the form both relative and bare hits share. */
  spec: string;
  line: number;
}

export interface GraphReading {
  /** false ⇒ the graph could not be read (NOT-EVALUATED — never conflated with "0 cycles"). */
  evaluated: boolean;
  reason?: string;
  files: number;
  edges: number;
  valueEdges: number;
  typeEdges: number;
  valueSccs: Scc[];
  typeSccs: Scc[];
  reverseEdges: ReverseEdge[];
  kernelChecked: boolean;
  kernelViolations: ReverseEdge[];
  notAnalyzed: NotAnalyzed;
  /** tracked source paths that resolve to no readable target (dangling symlinks) — absent, not hidden. */
  dangling: string[];
  /** FIFTH QUANTITY — AC-911's resurrection ratchet. Empty is the healthy reading. */
  retiredShimHits: RetiredShimHit[];
  /** true unconditionally: the retired-path list is a static literal, so there is no "could not look"
   *  state for this check (硬规则 3b — the value is always evaluable, never silently conflated). */
  retiredShimsChecked: boolean;
  /** SIXTH QUANTITY — AC-913's provider→Core-gate ratchet. Empty is the healthy reading. */
  gateLayerViolations: GateLayerViolation[];
  /** true only when BOTH ends were present (at least one provider file AND Core's gate directory).
   *  ⛔ false means "nothing was judged", which is NOT the same value as "judged and clean" (硬规则 3b). */
  gateLayerChecked: boolean;
  /** why `gateLayerChecked` is false — an absent reason (null) exactly when the axis was evaluated. */
  gateLayerReason: string | null;
}

/** The committed baseline shape — exactly the three ratchet counters. */
export interface Baseline {
  valueSccs: number;
  typeSccs: number;
  reverseEdges: number;
}

export const BASELINE_FILE_REL = "plugin/import-graph-baseline.json";

/** The counted namespace's roots — the three layers whose import edges this checker owns. */
const PACKAGES_PREFIX = "packages/";
const REVERSE_TARGET_PREFIXES = ["plugin/", "experiments/"];

/** The conditional kernel boundary (SPEC §2 P1: 共享原语落点 `packages/quay/src/kernel/`). */
export const KERNEL_DIR_REL = "packages/quay/src/kernel";
const KERNEL_PREFIX = `${KERNEL_DIR_REL}/`;

/** SIXTH RULE (AC-913): Core's implementation-side gate layer, which providers must not reach into. */
export const CORE_GATE_DIR_REL = "packages/quay/src/gate";
const CORE_GATE_PREFIX = `${CORE_GATE_DIR_REL}/`;
/** A provider-package file — `packages/quay-<name>/…`. Core itself (`packages/quay/…`) never matches:
 *  the character after `quay` must be `-`, and a module inside Core's own directory has `/`. */
const PROVIDER_FILE_RE = /^packages\/quay-[^/]+\//;

/**
 * FIFTH QUANTITY — the retired src-root forwarding shims (AC-911, 2026-10-21; ELEVEN entries since
 * 2026-12-05 — `loaded-version.ts` is the THIRD forwarding face, see below).
 *
 * `tasks/gap-src-root-gate-cycle-break` sank ten modules into `core/` and left pure
 * `export * from "./core/<name>.ts"` forwarding files at the src root. That intermediate surface
 * made every module reachable by two graph paths; AC-911 deleted the ten files so exactly one path
 * remains (`core/<name>.ts`). This list is the ratchet that keeps them dead:
 *   · `kind:"file"`   — the path reappeared in `git ls-files` (someone re-created the shim);
 *   · `kind:"import"` — a REAL import/export statement (position, not keyword — see extractImports)
 *     normalises to one of these paths.
 * ⛔ Not a keyword grep: comments/strings that merely mention a retired path are not hits (硬规则 2).
 * `abi.ts` / `config.ts` are the two PERMANENT public ABI shims and are therefore NOT listed.
 *
 * ELEVENTH ENTRY (task gap-ac911-loaded-version-third-src-root-shim): `loaded-version.ts` is NOT one
 * of the ten. On 2026-10-21 it was still a REAL implementation at the src root, so AC-911 truthfully
 * read 2 then. Eight days later `d047b0156` (refactor(init): split init.ts into phase modules) sank
 * the body into `core/loaded-version.ts` and left a `FORWARDING re-export` header + one `export *`
 * line at the root — a THIRD forwarding face that no guard covered (the ten-entry list did not name
 * it, and AC-911 had left the re-verification domain once GOAL-907 was marked achieved). It was
 * deleted on 2026-12-05 and is pinned here so a re-creation reds like the other ten.
 */
export const RETIRED_SRC_ROOT_SHIMS: readonly string[] = [
  "packages/quay/src/adr-store.ts",
  "packages/quay/src/branch-model.ts",
  "packages/quay/src/contract-validator.ts",
  "packages/quay/src/criterion-fidelity.ts",
  "packages/quay/src/document-store.ts",
  "packages/quay/src/frontmatter-store-base.ts",
  "packages/quay/src/goal-store.ts",
  "packages/quay/src/loaded-version.ts",
  "packages/quay/src/plugin-root.ts",
  "packages/quay/src/store-commit.ts",
  "packages/quay/src/worktree-namespace.ts",
];

/** Extension-insensitive comparison key, so `./goal-store`, `./goal-store.js` and
 *  `./goal-store.ts` all normalise to the same retired path. */
function shimKey(rel: string): string {
  return rel.replace(/\.(ts|mts|cts|tsx|js|mjs|cjs)$/, "");
}

const RETIRED_SHIM_KEYS = new Map(RETIRED_SRC_ROOT_SHIMS.map((p) => [shimKey(p), p]));

/** Resolve a relative specifier from `fromRel` to a repo-relative POSIX path (no extension
 *  normalisation beyond `shimKey`). Returns null for bare/external specifiers. */
export function normalizeRelativeSpecifier(fromRel: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
}

// ── the SIXTH rule: provider packages → Core's gate layer (AC-913) ─────────────────────────────────

/** Is `rel` a module inside Core's gate layer? Extension-insensitive, so `./gate/x`,
 *  `./gate/x.js` and `./gate/x.ts` are the same module; the bare directory name counts too. */
function isGateModule(rel: string): boolean {
  const base = shimKey(rel);
  return base === CORE_GATE_DIR_REL || base.startsWith(CORE_GATE_PREFIX);
}

/** Flatten a `package.json` `exports` value (string / array / condition object) to its target list. */
function collectExportTargets(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectExportTargets(v, out);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) collectExportTargets(v, out);
  }
}

/** Resolve a bare subpath (`./adr-store`, `./gate/*`) against Core's exports map. Exact keys win;
 *  a `*` pattern is expanded so a future wildcard export cannot become a silent bypass. */
function exportTargetsFor(map: ReadonlyMap<string, string[]>, subpath: string): string[] {
  const exact = map.get(subpath);
  if (exact !== undefined) return exact;
  for (const [key, targets] of map) {
    const star = key.indexOf("*");
    if (star < 0) continue;
    const pre = key.slice(0, star);
    const post = key.slice(star + 1);
    if (!subpath.startsWith(pre) || !subpath.endsWith(post)) continue;
    const middle = subpath.slice(pre.length, subpath.length - post.length);
    return targets.map((t) => t.replace("*", middle));
  }
  return [];
}

/** Read Core's `package.json` `exports` map as repo-relative POSIX targets.
 *  A fixture tree without Core has no bare-specifier surface — an honest empty map, never a thrown
 *  read: the RELATIVE form is still judged, so the rule degrades to its narrower form in fixtures. */
export function readCoreExports(root: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let raw: { exports?: Record<string, unknown> };
  try {
    raw = JSON.parse(fs.readFileSync(path.join(root, "packages/quay/package.json"), "utf8")) as {
      exports?: Record<string, unknown>;
    };
  } catch {
    return out;
  }
  for (const [subpath, value] of Object.entries(raw.exports ?? {})) {
    const targets: string[] = [];
    collectExportTargets(value, targets);
    out.set(
      subpath,
      targets.map((t) => path.posix.normalize(path.posix.join("packages/quay", t))),
    );
  }
  return out;
}

/**
 * The Core gate module a specifier names, or null. BOTH specifier forms count (AC-913):
 *   · RELATIVE — normalised from the importer (`../../quay/src/gate/x.ts`), whether or not the target
 *     file still exists: naming the path is the dependency, and a dangling one is worse, not cleaner;
 *   · BARE — Core's `exports` map (`quay/<subpath>`, wildcards included) plus the literal
 *     `quay/src/gate/…` path, so renaming a relative import to the package form is not a bypass.
 */
export function gateLayerTargetOf(fromRel: string, spec: string, coreExports: ReadonlyMap<string, string[]>): string | null {
  if (spec.startsWith(".")) {
    const norm = normalizeRelativeSpecifier(fromRel, spec);
    return norm !== null && isGateModule(norm) ? norm : null;
  }
  if (spec === "quay" || spec.startsWith("quay/")) {
    // The literal package-path form: `quay/src/gate/x.ts` (any extension variant), which is what a
    // relative import looks like after someone "cleans it up" to the package name.
    const literal = spec === "quay" ? "packages/quay" : `packages/quay/${spec.slice("quay/".length)}`;
    if (isGateModule(literal)) return literal;
    const subpath = spec === "quay" ? "." : `./${spec.slice("quay/".length)}`;
    for (const target of exportTargetsFor(coreExports, subpath)) {
      if (isGateModule(target)) return target;
    }
  }
  return null;
}

// ── file selection (git ls-files, never find) ───────────────────────────────────────────────────────

/** Path segments that disqualify a tracked path from the graph's node set. Applied to repo-relative
 *  POSIX paths. `/dist/` and `/archive/` are EXCLUDED (generated / retired trees); `/test/` and
 *  `.test.` are EXCLUDED (the graph is over production modules — a test file importing a module is
 *  not a dependency edge of the module). `.claude/worktrees/` is EXCLUDED defensively: a `find` once
 *  scanned 4806 worktree copies and polluted the count 10×; `git ls-files` cannot reach them, but the
 *  exclusion is asserted by AC4 so the read is pinned by the more robust of the two sources. */
const EXCLUDED_SEGMENTS = ["node_modules", "dist", "archive", "test", "__tests__", "fixtures"];
const EXCLUDED_PREFIXES = [".claude/worktrees/"];

export function isExcludedPath(rel: string): boolean {
  if (EXCLUDED_PREFIXES.some((p) => rel.startsWith(p))) return true;
  if (rel.split("/").some((seg) => EXCLUDED_SEGMENTS.includes(seg))) return true;
  const base = rel.slice(rel.lastIndexOf("/") + 1);
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(base)) return true;
  // A declaration file carries no runtime edge. `.d.ts` was the only form excluded, while `.d.mts` /
  // `.d.cts` matched the node filter through their `mts`/`cts` tails and entered the graph as ordinary
  // modules — the same defect class as the `.mjs` blind spot this file now closes, one level down.
  if (/\.d\.(ts|mts|cts)$/.test(base)) return true;
  return false;
}

/** Run `git ls-files` in `root` for the three extensions this checker enumerates. Throws on failure
 *  (a caller turns that into evaluated:false — a checker that cannot enumerate its input is never
 *  conflated with "the graph is empty"). */
export function gitLsFiles(root: string): string[] {
  const out = execFileSync("git", ["-C", root, "ls-files", "-z", "--", "*.ts", "*.mts", "*.cts", "*.mjs", "*.js"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"], // stderr captured (a non-git root must not print git's fatal to the console)
  });
  return out.split("\0").filter((s) => s.length > 0);
}

// ── import extraction (BY STATEMENT POSITION — 硬规则 2) ──────────────────────────────────────────────

/** A candidate static `import … from "spec"` / `export … from "spec"` at a line boundary.
 *  `[^;\n]*?` bounds the statement to ONE line so an unterminated scan can never swallow the next
 *  statement (this repo is semicolon-less — an unbounded `[^;]*?` would merge two imports into one). */
const STATIC_FROM_RE = /(^|[\n;])([ \t]*)(import|export)\b([^;\n]*?)(from)[ \t]*["']([^"']+)["']/g;
/** The brace form, allowed to span lines (`import {\n a,\n b\n} from "spec"`). Bounded by `[^}]*`. */
const BRACE_FROM_RE = /(^|[\n;])([ \t]*)(import|export)[ \t]+((?:type[ \t]+)?\{[^}]*\})([ \t]*)(from)[ \t]*["']([^"']+)["']/g;
/** Side-effect import: `import "spec";` */
const BARE_IMPORT_RE = /(^|[\n;])([ \t]*)import[ \t]*["']([^"']+)["']/g;
/** Dynamic import: `await import("spec")` — any position; `import.meta` cannot match (no `(` + quote). */
const DYNAMIC_IMPORT_RE = /\bimport[ \t]*\([ \t]*["']([^"']+)["']/g;

export interface RawImport {
  spec: string;
  line: number;
  kind: "value" | "type";
}

/**
 * Extract the module specifiers a source file imports, BY POSITION: a candidate matches only when the
 * `import` / `export` KEYWORD sits at a code position (mask === 0). The specifier STRING is of course
 * inside the mask — that is why the check is anchored on the keyword's offset, never the match start
 * (a match starting on a preceding `\n` would otherwise let a `// import x from "y"` comment through:
 * the classic off-by-one that makes a comment satisfy a position judgment).
 */
export function extractImports(src: string): RawImport[] {
  const mask = buildNonCodeMask(src);
  const found = new Map<string, RawImport>(); // key `${line}\t${spec}` — dedupes the brace form's overlap
  /** `kwIdx` = the `import`/`export` token; `fromIdx` = the `from` token (or -1 when the form has no
   *  `from`). BOTH must sit at a code position. Requiring only the keyword is not enough: in
   *  `export const doc = 'import { b } from "./b.ts";'` the `export` IS code while the `from` is
   *  string content — anchoring on the keyword alone would read a module edge out of a string literal. */
  const add = (kwIdx: number, fromIdx: number, spec: string, kind: "value" | "type"): void => {
    if (kwIdx < 0 || kwIdx >= src.length || mask[kwIdx] !== 0) return;
    if (fromIdx >= 0 && (fromIdx >= src.length || mask[fromIdx] !== 0)) return;
    const line = lineOf(src, kwIdx);
    found.set(`${line}\t${spec}`, { spec, line, kind });
  };

  let m: RegExpExecArray | null;
  STATIC_FROM_RE.lastIndex = 0;
  while ((m = STATIC_FROM_RE.exec(src)) !== null) {
    const kwIdx = m.index + m[1].length + m[2].length;
    const fromIdx = kwIdx + m[3].length + m[4].length;
    // statement-level `type` keyword ⇒ a TYPE edge. Inline `{ type X }` is intentionally NOT counted
    // as type-only: with elision the statement may still emit a runtime import, and erring toward the
    // value edge is the conservative direction for a value-cycle ratchet.
    const kind: "value" | "type" = /^type[\s{]/.test(m[4].trimStart()) ? "type" : "value";
    add(kwIdx, fromIdx, m[6], kind);
  }
  BRACE_FROM_RE.lastIndex = 0;
  while ((m = BRACE_FROM_RE.exec(src)) !== null) {
    const kwIdx = m.index + m[1].length + m[2].length;
    const fromIdx = kwIdx + m[3].length + m[4].length + m[5].length;
    add(kwIdx, fromIdx, m[7], m[4].trimStart().startsWith("type") ? "type" : "value");
  }
  BARE_IMPORT_RE.lastIndex = 0;
  while ((m = BARE_IMPORT_RE.exec(src)) !== null) {
    add(m.index + m[1].length + m[2].length, -1, m[3], "value");
  }
  DYNAMIC_IMPORT_RE.lastIndex = 0;
  while ((m = DYNAMIC_IMPORT_RE.exec(src)) !== null) {
    add(m.index, -1, m[1], "value");
  }
  return [...found.values()];
}

/**
 * Resolve a specifier to a node id (repo-relative POSIX path) or null when it is external / unresolved.
 * Relative specifiers only — a bare specifier (`node:fs`, `yaml`, `#internal`) is out of scope. The
 * `.js` → `.ts` rewrite is the TypeScript-ESM convention; `index.ts` covers directory imports.
 */
export function resolveSpecifier(fromRel: string, spec: string, nodes: ReadonlySet<string>): string | null {
  if (!spec.startsWith(".")) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  const candidates: string[] = [];
  if (/\.(ts|mts|cts|tsx)$/.test(base)) {
    candidates.push(base);
  } else if (/\.js$/.test(base) || /\.mjs$/.test(base)) {
    candidates.push(base.replace(/\.m?js$/, ".ts"), base);
  } else if (/\.json$/.test(base)) {
    return null; // data import — not a module edge
  } else {
    candidates.push(`${base}.ts`, `${base}.mts`, `${base}.cts`, `${base}/index.ts`);
  }
  for (const c of candidates) if (nodes.has(c)) return c;
  return null;
}

// ── SCC (iterative Tarjan — no recursion depth limit on a large consumer repo) ──────────────────────

export function tarjanSccs(nodes: readonly string[], adj: ReadonlyMap<string, string[]>): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];
  let counter = 0;

  for (const start of nodes) {
    if (index.has(start)) continue;
    index.set(start, counter);
    low.set(start, counter);
    counter++;
    stack.push(start);
    onStack.add(start);
    const work: { v: string; i: number }[] = [{ v: start, i: 0 }];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const nbrs = adj.get(frame.v) ?? [];
      if (frame.i < nbrs.length) {
        const w = nbrs[frame.i++];
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter);
          counter++;
          stack.push(w);
          onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(frame.v, Math.min(low.get(frame.v)!, index.get(w)!));
        }
      } else {
        work.pop();
        if (work.length > 0) {
          const parent = work[work.length - 1].v;
          low.set(parent, Math.min(low.get(parent)!, low.get(frame.v)!));
        }
        if (low.get(frame.v) === index.get(frame.v)) {
          const comp: string[] = [];
          for (;;) {
            const w = stack.pop()!;
            onStack.delete(w);
            comp.push(w);
            if (w === frame.v) break;
          }
          comp.sort();
          sccs.push(comp);
        }
      }
    }
  }
  return sccs;
}

/** Build an adjacency map over `edges` restricted to `nodes` (edges outside the node set are dropped). */
function adjacency(edges: readonly ImportEdge[], nodes: readonly string[]): Map<string, string[]> {
  const nodeSet = new Set(nodes);
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n, []);
  for (const e of edges) {
    if (!nodeSet.has(e.from) || !nodeSet.has(e.to)) continue;
    adj.get(e.from)!.push(e.to);
  }
  return adj;
}

// ── the analysis ────────────────────────────────────────────────────────────────────────────────────

/**
 * Read the module dependency graph of `root` and compute the three quantities + the kernel boundary.
 *
 * Canonicalisation: every tracked path is mapped through `fs.realpathSync` and re-expressed relative to
 * `root`. Two tracked paths sharing one realpath (the 22 experiments/ symlinks → plugin/scripts) collapse
 * to ONE node whose id is the realpath's relative form; a relative import is then resolved from the
 * CANONICAL from-path, so a symlinked file's `./sibling.ts` resolves next to its real target, not next
 * to the symlink.
 */
export function readImportGraph(root: string): GraphReading {
  const empty: GraphReading = {
    evaluated: false,
    files: 0,
    edges: 0,
    valueEdges: 0,
    typeEdges: 0,
    valueSccs: [],
    typeSccs: [],
    reverseEdges: [],
    kernelChecked: false,
    kernelViolations: [],
    notAnalyzed: { js: 0 },
    dangling: [],
    retiredShimHits: [],
    retiredShimsChecked: false,
    gateLayerViolations: [],
    gateLayerChecked: false,
    gateLayerReason: "the import graph could not be read",
  };

  let tracked: string[];
  try {
    tracked = gitLsFiles(root);
  } catch (err) {
    // "I could not enumerate the tracked set" is NOT "no retired shim came back" (硬规则 3b) — the
    // carried `retiredShimsChecked:false` says so, and the caller maps `evaluated:false` to exit 2.
    return { ...empty, reason: `git ls-files failed in ${root}: ${(err as Error).message.split("\n")[0]}` };
  }

  // `kind:"file"` — a retired path back in the tracked set. Enumerated from `git ls-files` (the same
  // source the node set uses), so an untracked scratch file does not red the ratchet.
  const trackedSet = new Set(tracked);
  const retiredShimHits: RetiredShimHit[] = RETIRED_SRC_ROOT_SHIMS.filter((p) => trackedSet.has(p)).map((p) => ({
    path: p,
    kind: "file" as const,
  }));

  const notAnalyzed: NotAnalyzed = {
    js: tracked.filter((p) => p.endsWith(".js") && !isExcludedPath(p)).length,
  };

  // ── node set (canonical, realpath-deduped) ──
  // `.mjs` is IN the node set: 4 runtime primitives under `packages/quay/src/primitives/` are `.mjs`
  // and carry live import edges (`observation.ts` → session-liveness/session-schema, `serve-send.ts` →
  // delivery-audit, `orphan-session-check.ts` → session-liveness across the package boundary). Omitting
  // them made every reading below a claim over a graph that dropped 4 real modules (硬规则 5: an
  // incomplete source cannot prove absence). Declaration forms (`.d.ts/.d.mts/.d.cts`) are excluded by
  // `isExcludedPath`, as they carry no runtime edge.
  const candidates = tracked.filter((p) => /\.(ts|mts|cts|mjs)$/.test(p) && !isExcludedPath(p));
  const dangling: string[] = []; // tracked path with no readable target (a broken symlink — a real state)
  const repOf = new Map<string, string>(); // canonical node id → the tracked path that reads it
  const nodes = new Set<string>();
  for (const rel of candidates) {
    const abs = path.join(root, rel);
    let real: string;
    try {
      real = fs.realpathSync(abs);
    } catch {
      // A tracked path whose target does not exist (a dangling symlink — e.g. the retired git-lens
      // proxy symlinks) is NOT A NODE: it carries no module. It is LISTED (hard rule 3 — an absence
      // is an enumerated fact), never silently dropped and never fatal: it is the repo's own state,
      // not this checker's inability to read its input.
      dangling.push(rel);
      continue;
    }
    let canon = path.relative(root, real).split(path.sep).join("/");
    if (canon.startsWith("../")) canon = rel; // points outside the root — keep the tracked path
    if (!repOf.has(canon)) repOf.set(canon, rel);
    nodes.add(canon);
  }
  if (nodes.size === 0) {
    return {
      ...empty,
      evaluated: false,
      notAnalyzed,
      dangling,
      retiredShimHits,
      retiredShimsChecked: true,
      reason: `no analyzable TypeScript files under ${root}`,
    };
  }

  // ── edges ── (iterated over the CANONICAL node set, so a symlink's file is read once, as its target)
  const allEdges: ImportEdge[] = [];
  const parseFailures: string[] = [];
  // SIXTH QUANTITY: collect provider→Core-gate hits from the RAW import statements (not from
  // `allEdges`), because a bare package specifier resolves to no node and would otherwise vanish.
  const coreExports = readCoreExports(root);
  const gateLayerViolations: GateLayerViolation[] = [];
  for (const [canon, rel] of repOf) {
    let src: string;
    try {
      src = fs.readFileSync(path.join(root, rel), "utf8");
    } catch (err) {
      parseFailures.push(`${rel}: ${(err as Error).message.split("\n")[0]}`);
      continue;
    }
    for (const imp of extractImports(src)) {
      // SIXTH QUANTITY: a provider-package file naming Core's gate layer. Position judgment already
      // applied by `extractImports`; both relative and bare specifier forms are covered.
      if (PROVIDER_FILE_RE.test(canon)) {
        const target = gateLayerTargetOf(canon, imp.spec, coreExports);
        if (target !== null) gateLayerViolations.push({ from: canon, to: target, spec: imp.spec, line: imp.line });
      }
      // FIFTH QUANTITY: a real import/export statement pointing at a retired src-root shim. Position
      // judgment — `extractImports` already excludes comments/strings, and an unresolvable path (the
      // shim is gone) is exactly the reading this catches.
      const norm = normalizeRelativeSpecifier(canon, imp.spec);
      if (norm !== null) {
        const retiredPath = RETIRED_SHIM_KEYS.get(shimKey(norm));
        if (retiredPath !== undefined) {
          retiredShimHits.push({ path: retiredPath, kind: "import", from: canon, line: imp.line });
        }
      }
      const to = resolveSpecifier(canon, imp.spec, nodes);
      if (to === null) continue; // external / bare / unresolvable — not a node edge
      allEdges.push({ from: canon, to, line: imp.line, kind: imp.kind });
    }
  }
  if (parseFailures.length > 0) {
    return {
      ...empty,
      evaluated: false,
      notAnalyzed,
      dangling,
      retiredShimHits,
      retiredShimsChecked: true,
      reason: `could not read ${parseFailures.length} tracked source file(s): ${parseFailures.slice(0, 3).join("; ")}`,
    };
  }

  const nodeList = [...nodes].sort();
  const valueEdges = allEdges.filter((e) => e.kind === "value");
  const typeEdges = allEdges.filter((e) => e.kind === "type");

  const valueSccs: Scc[] = tarjanSccs(nodeList, adjacency(valueEdges, nodeList))
    .filter((c) => c.length >= 2)
    .map((files) => ({ files }));
  const combinedSccs = tarjanSccs(nodeList, adjacency(allEdges, nodeList)).filter((c) => c.length >= 2);
  const valueSccKeys = new Set(valueSccs.map((s) => s.files.join("\n")));
  // A combined SCC that IS a value SCC is a value cycle; one that is not (by exact file-set equality)
  // only closes once the type edges are added.
  const typeSccs: Scc[] = combinedSccs.filter((c) => !valueSccKeys.has(c.join("\n"))).map((files) => ({ files }));

  const reverseEdges: ReverseEdge[] = [];
  for (const e of allEdges) {
    if (!e.from.startsWith(PACKAGES_PREFIX)) continue;
    if (!REVERSE_TARGET_PREFIXES.some((p) => e.to.startsWith(p))) continue;
    reverseEdges.push({ from: e.from, to: e.to, line: e.line });
  }
  reverseEdges.sort((a, b) => (a.from === b.from ? a.to.localeCompare(b.to) || a.line - b.line : a.from.localeCompare(b.from)));

  const kernelExists = fs.existsSync(path.join(root, KERNEL_DIR_REL)) && fs.statSync(path.join(root, KERNEL_DIR_REL)).isDirectory();
  const kernelViolations: ReverseEdge[] = [];
  if (kernelExists) {
    for (const e of allEdges) {
      if (!e.from.startsWith(KERNEL_PREFIX)) continue;
      if (e.to.startsWith(KERNEL_PREFIX)) continue;
      kernelViolations.push({ from: e.from, to: e.to, line: e.line });
    }
    kernelViolations.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.line - b.line);
  }

  // SIXTH RULE coverage: the axis is EVALUATED only when both ends exist. A missing gate directory or
  // a tree with no provider package is "nothing judged" (checked:false), never "judged and clean".
  gateLayerViolations.sort((a, b) => a.from.localeCompare(b.from) || a.line - b.line || a.to.localeCompare(b.to));
  const providerFileCount = nodeList.filter((p) => PROVIDER_FILE_RE.test(p)).length;
  const coreGateExists =
    fs.existsSync(path.join(root, CORE_GATE_DIR_REL)) && fs.statSync(path.join(root, CORE_GATE_DIR_REL)).isDirectory();
  const gateLayerReason = !coreGateExists
    ? `${CORE_GATE_DIR_REL}/ absent`
    : providerFileCount === 0
      ? "no provider-package (packages/quay-*/) source files to judge"
      : null;

  return {
    evaluated: true,
    files: nodeList.length,
    edges: allEdges.length,
    valueEdges: valueEdges.length,
    typeEdges: typeEdges.length,
    valueSccs,
    typeSccs,
    reverseEdges,
    kernelChecked: kernelExists,
    kernelViolations,
    notAnalyzed,
    dangling,
    retiredShimHits,
    retiredShimsChecked: true,
    gateLayerViolations,
    gateLayerChecked: gateLayerReason === null,
    gateLayerReason,
  };
}

// ── the ratchet ─────────────────────────────────────────────────────────────────────────────────────

export function countsOf(r: Pick<GraphReading, "valueSccs" | "typeSccs" | "reverseEdges">): Baseline {
  return { valueSccs: r.valueSccs.length, typeSccs: r.typeSccs.length, reverseEdges: r.reverseEdges.length };
}

export interface RatchetVerdict {
  ok: boolean;
  /** per-axis: the reading exceeds the committed baseline. */
  over: (keyof Baseline)[];
  /** per-axis: the WORKING-TREE baseline was raised above the git-HEAD baseline (the bypass this guards). */
  baselineRaised: (keyof Baseline)[];
  headBaseline: Baseline | null;
  /** true when HEAD carries no baseline file — the bootstrap state, explicitly labelled, never silent. */
  bootstrap: boolean;
  kernelBlocked: boolean;
  /** AC-911's resurrection ratchet: true ⇒ a retired src-root shim is back (file or live import). */
  retiredShimsBlocked: boolean;
  /** AC-913's layer ratchet: true ⇒ a provider package imports Core's gate layer. */
  gateLayerBlocked: boolean;
}

/** This ratchet's axes — the part of the shared shrink-only judgment each consumer OWNS. Named
 *  explicitly (rather than derived from `Object.keys`) so the axis list is checkable on its own and
 *  cannot silently shrink when a baseline object is built partially. */
export const BASELINE_AXES = ["valueSccs", "typeSccs", "reverseEdges"] as const;

/** The gate judgment: the reading must not exceed the baseline, the baseline must not have been raised
 *  past HEAD, and the kernel boundary (when the directory exists) must hold. */
export function judge(
  reading: GraphReading,
  baseline: Baseline,
  worktreeBaseline: Baseline | null,
  headBaseline: Baseline | null,
): RatchetVerdict {
  const counts = countsOf(reading);
  const over = BASELINE_AXES.filter((k) => counts[k] > baseline[k]);
  const shrink = checkBaselineShrinkOnly(worktreeBaseline, headBaseline, BASELINE_AXES);
  const kernelBlocked = reading.kernelChecked && reading.kernelViolations.length > 0;
  const retiredShimsBlocked = reading.retiredShimHits.length > 0;
  // A collected hit is RED regardless of coverage: the provider file that produced it is itself
  // evidence the axis has an input.
  const gateLayerBlocked = reading.gateLayerViolations.length > 0;
  return {
    ok: over.length === 0 && shrink.raised.length === 0 && !kernelBlocked && !retiredShimsBlocked && !gateLayerBlocked,
    over,
    baselineRaised: shrink.raised,
    headBaseline,
    bootstrap: shrink.bootstrap,
    kernelBlocked,
    retiredShimsBlocked,
    gateLayerBlocked,
  };
}

export function readBaselineFile(abs: string): Baseline | null {
  try {
    const raw = JSON.parse(fs.readFileSync(abs, "utf8")) as Partial<Baseline>;
    if (typeof raw.valueSccs !== "number" || typeof raw.typeSccs !== "number" || typeof raw.reverseEdges !== "number") {
      return null;
    }
    return { valueSccs: raw.valueSccs, typeSccs: raw.typeSccs, reverseEdges: raw.reverseEdges };
  } catch {
    return null;
  }
}

/** Read the baseline that git HEAD carries. Returns null when HEAD has no such file (bootstrap) —
 *  the HEAD probe is `headExists` and the `<ref>:<path>` read is `showFile`, both from git-runner.ts,
 *  so the `git show HEAD:<rel>` + try/catch→null seam is declared once for all its readers. */
export function readHeadBaseline(root: string, relPath: string): Baseline | null {
  const out = showFile(root, "HEAD", relPath);
  if (out === null) return null;
  try {
    const raw = JSON.parse(out) as Partial<Baseline>;
    if (typeof raw.valueSccs !== "number" || typeof raw.typeSccs !== "number" || typeof raw.reverseEdges !== "number") return null;
    return { valueSccs: raw.valueSccs, typeSccs: raw.typeSccs, reverseEdges: raw.reverseEdges };
  } catch {
    return null;
  }
}

// ── self-test (the injected seams — AC1) ────────────────────────────────────────────────────────────

export interface SelftestCase {
  name: string;
  /** fixture files, repo-relative → content. */
  files: Record<string, string>;
  /** git-init the fixture (the git-dependent cases) — false exercises the not-git path. */
  git: boolean;
  baseline: Baseline;
  expect: {
    evaluated: boolean;
    valueSccs: number;
    typeSccs: number;
    reverseEdges: number;
    kernelChecked?: boolean;
    kernelViolations?: number;
    /** AC-911 ratchet: the expected number of retired-shim hits (file + live import). */
    retiredShimHits?: number;
    /** AC-913 ratchet: whether the provider→Core-gate axis had both ends present. */
    gateLayerChecked?: boolean;
    /** AC-913 ratchet: the expected number of provider→Core-gate edges. */
    gateLayerViolations?: number;
    /** the gate exit code this case must produce. */
    exit: number;
  };
  /** an expected-valueSCC membership assertion (the case is about WHICH files cycled). */
  valueSccContains?: string[];
  reverseEdgeFrom?: string[];
  reverseEdgeTo?: string[];
}

/** AC5's case, in TWO halves that must agree: the predicate (±1 on every axis) and the CODE the
 *  production `decide()` path emits for the same three states on a real committed fixture repo. */
export const BASELINE_RAISE_CASE = {
  name: "baseline-raised-above-head",
  head: { valueSccs: 1, typeSccs: 2, reverseEdges: 5 } as Baseline,
  equal: { valueSccs: 1, typeSccs: 2, reverseEdges: 5 } as Baseline,
  lowered: { valueSccs: 0, typeSccs: 2, reverseEdges: 5 } as Baseline,
  raised: { valueSccs: 2, typeSccs: 2, reverseEdges: 5 } as Baseline,
};

/** ±1 on every axis: equal ⇒ no raise, one lower ⇒ no raise, one higher ⇒ RAISE (exit 1's trigger). */
export function runBaselineRaiseCase(): { ok: boolean; detail: string } {
  const c = BASELINE_RAISE_CASE;
  const eq = checkBaselineShrinkOnly(c.equal, c.head, BASELINE_AXES);
  const lo = checkBaselineShrinkOnly(c.lowered, c.head, BASELINE_AXES);
  const hi = checkBaselineShrinkOnly(c.raised, c.head, BASELINE_AXES);
  const boot = checkBaselineShrinkOnly(c.raised, null, BASELINE_AXES);
  const predicateOk =
    eq.raised.length === 0 &&
    eq.bootstrap === false &&
    lo.raised.length === 0 &&
    hi.raised.length === 1 &&
    hi.raised[0] === "valueSccs" &&
    boot.bootstrap === true;

  // The end-to-end half: a real repo with the baseline COMMITTED at {1,2,5}, the graph reading 0/0/0
  // (so the ≤ check can never be what fires), then three working-tree mutations of that file. Only the
  // raised one may produce exit 1 — AC5 says 「⇒ exit 1」, and this asserts the number the production
  // path returns, not a re-derivation of it.
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "import-graph-raise-"));
  let codes: number[] = [];
  let e2eOk = false;
  let e2eDetail = "";
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "only.ts"), "export const only = 1;\n");
    const bAbs = baselinePath(dir, BASELINE_FILE_REL);
    fs.mkdirSync(path.dirname(bAbs), { recursive: true });
    fs.writeFileSync(bAbs, JSON.stringify(c.head, null, 2) + "\n");
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
    execFileSync("git", ["-c", "init.defaultBranch=main", "-c", "core.hooksPath=/dev/null", "init", "-q"], { cwd: dir, env, stdio: "pipe" });
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "add", "-A"], { cwd: dir, env, stdio: "pipe" });
    execFileSync(
      "git",
      ["-c", "core.hooksPath=/dev/null", "-c", "user.email=igc@example.invalid", "-c", "user.name=igc", "commit", "-q", "-m", "fixture: committed baseline"],
      { cwd: dir, env, stdio: "pipe" },
    );
    const write = (b: Baseline): void => fs.writeFileSync(bAbs, JSON.stringify(b, null, 2) + "\n");
    const codeFor = (b: Baseline): number => {
      write(b);
      return decide(dir).code;
    };
    codes = [codeFor(c.equal), codeFor(c.lowered), codeFor(c.raised)];
    const [eqCode, loCode, hiCode] = codes;
    const bootCode = decide(dir, path.join(dir, "no-such-baseline.json")).code; // no baseline ⇒ 2
    e2eOk = eqCode === 0 && loCode === 0 && hiCode === 1 && bootCode === 2;
    e2eDetail = `decide() on a committed fixture: equal⇒${eqCode} lowered⇒${loCode} raised(+1)⇒${hiCode} missing-baseline⇒${bootCode} (want 0/0/1/2)`;
  } catch (err) {
    e2eDetail = `INFRASTRUCTURE: ${(err as Error).message.split("\n")[0]}`;
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort cleanup */
    }
  }

  return {
    ok: predicateOk && e2eOk,
    detail:
      `predicate: equal⇒raised=[${eq.raised}] lowered⇒raised=[${lo.raised}] raised(+1 valueSccs)⇒raised=[${hi.raised}] head=absent⇒bootstrap=${boot.bootstrap}` +
      ` | ${e2eDetail}`,
  };
}

const F = (body: string): string => `${body}\n`;

export const SELFTEST_CASES: SelftestCase[] = [
  {
    name: "value-cycle-two-files (A↔B both VALUE imports ⇒ valueSccs 1 ⇒ over baseline 0 ⇒ FAIL)",
    git: true,
    files: {
      "src/a.ts": F(`import { b } from "./b.ts";\nexport const a = 1;`),
      "src/b.ts": F(`import { a } from "./a.ts";\nexport const b = 2;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 1, typeSccs: 0, reverseEdges: 0, exit: 1 },
    valueSccContains: ["src/a.ts", "src/b.ts"],
  },
  {
    name: "type-only-closure (A value-imports B, B `import type` back ⇒ PASS at valueSccs 0 ⇒ typeSccs +1)",
    git: true,
    files: {
      "src/a.ts": F(`import { b } from "./b.ts";\nexport const a = b;`),
      "src/b.ts": F(`import type { A } from "./a.ts";\nexport const b: A | null = null;`),
    },
    baseline: { valueSccs: 0, typeSccs: 1, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 1, reverseEdges: 0, exit: 0 },
  },
  {
    name: "reverse-edge (packages/x.ts → plugin/y.ts ⇒ reverseEdges 1 ⇒ FAIL at baseline 0)",
    git: true,
    files: {
      "packages/quay/src/x.ts": F(`import { y } from "../../../plugin/scripts/y.ts";\nexport const x = y;`),
      "plugin/scripts/y.ts": F(`export const y = 1;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 1, exit: 1 },
    reverseEdgeFrom: ["packages/quay/src/x.ts"],
    reverseEdgeTo: ["plugin/scripts/y.ts"],
  },
  {
    name: "comment-and-string-mentions-not-counted (only `// import …` and \"import …\" text ⇒ 0 edges)",
    git: true,
    files: {
      "src/a.ts": F(
        `// import { b } from "./b.ts";\nexport const doc = 'import { b } from "./b.ts";';\nexport const a = 1;`,
      ),
      "src/b.ts": F(`import { a } from "./a.ts";\nexport const b = a;`),
    },
    // If the comment/string WERE counted, a and b would form a value cycle ⇒ valueSccs 1 (> baseline 0)
    // and the gate would go RED. The case asserts GREEN and valueSccs === 0.
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 0, exit: 0 },
  },
  {
    name: "kernel-boundary-violation (kernel file imports outside kernel ⇒ FAIL, kernelChecked true)",
    git: true,
    files: {
      "packages/quay/src/kernel/k.ts": F(`import { outside } from "../outside.ts";\nexport const k = outside;`),
      "packages/quay/src/outside.ts": F(`export const outside = 1;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 0, kernelChecked: true, kernelViolations: 1, exit: 1 },
  },
  {
    name: "kernel-absent (no kernel dir ⇒ kernelChecked false, NOT conflated with 'checked and clean')",
    git: true,
    files: {
      "packages/quay/src/kernel-free.ts": F(`export const x = 1;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 0, kernelChecked: false, kernelViolations: 0, exit: 0 },
  },
  {
    // AC-911 (a): the RETIRED FILE comes back. ⛔ This is the direction a "nothing imports it anymore"
    // reading cannot see — the shim's own reappearance re-creates the second graph path.
    name: "retired-shim-file-reappears (packages/quay/src/goal-store.ts back in git ls-files ⇒ FAIL, named)",
    git: true,
    files: {
      "packages/quay/src/goal-store.ts": F(`export * from "./core/goal-store.ts";`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 0, retiredShimHits: 1, exit: 1 },
  },
  {
    // AC-911 (b): a LIVE import pointing at a deleted path — the file is gone but a consumer still
    // names it (ERR_MODULE_NOT_FOUND at run time, invisible to the three cycle quantities).
    name: "retired-shim-import (import from ./goal-store.ts ⇒ FAIL, named)",
    git: true,
    files: {
      "packages/quay/src/x.ts": F(`import { g } from "./goal-store.ts";\nexport const x = g;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 0, retiredShimHits: 1, exit: 1 },
  },
  {
    // AC-911 (c) — POSITION judgment: a comment that merely MENTIONS the retired path is not a hit.
    name: "retired-shim-comment-mention (a commented-out import is not a resurrection ⇒ PASS)",
    git: true,
    files: {
      "packages/quay/src/x.ts": F(`// import { g } from "./goal-store.ts";\nexport const x = 1;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: true, valueSccs: 0, typeSccs: 0, reverseEdges: 0, retiredShimHits: 0, exit: 0 },
  },
  {
    // AC-913 (a): a provider package reaching into Core's gate layer. The axis must be EVALUATED (both
    // ends present) and the hit must redden the gate — a ratchet that only ever reads 0 is not a check.
    name: "provider-imports-core-gate (packages/quay-native/src/x.ts → packages/quay/src/gate/y.ts ⇒ FAIL)",
    git: true,
    files: {
      "packages/quay-native/src/x.ts": F(`import { y } from "../../quay/src/gate/y.ts";\nexport const x = y;`),
      "packages/quay/src/gate/y.ts": F(`export const y = 1;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: {
      evaluated: true,
      valueSccs: 0,
      typeSccs: 0,
      reverseEdges: 0,
      gateLayerChecked: true,
      gateLayerViolations: 1,
      exit: 1,
    },
  },
  {
    // AC-913 (b) — the negative control: the SAME provider file importing Core's non-gate layer is
    // legitimate (core/ is the shared layer). The axis is still evaluated, with zero violations.
    name: "provider-imports-core-outside-gate (…/core/y.ts ⇒ gateLayerChecked true, 0 violations, PASS)",
    git: true,
    files: {
      "packages/quay-native/src/x.ts": F(`import { y } from "../../quay/src/core/y.ts";\nexport const x = y;`),
      "packages/quay/src/core/y.ts": F(`export const y = 1;`),
      "packages/quay/src/gate/z.ts": F(`export const z = 1;`),
    },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: {
      evaluated: true,
      valueSccs: 0,
      typeSccs: 0,
      reverseEdges: 0,
      gateLayerChecked: true,
      gateLayerViolations: 0,
      exit: 0,
    },
  },
  {
    name: "non-git-directory (cannot enumerate ⇒ evaluated false + exit 2, NEVER exit 0)",
    git: false,
    files: { "src/a.ts": F(`import { b } from "./b.ts";`) },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: false, valueSccs: 0, typeSccs: 0, reverseEdges: 0, exit: 2 },
  },
  {
    // A SECOND unreadable-input path, distinct from the one above: here git works and the enumeration
    // succeeds, but there is nothing to analyze. `git ls-files` failing and `git ls-files` returning
    // zero analyzable files are different code paths (throw vs `nodes.size === 0`), and both must land
    // on the SAME three-valued answer — a checker that answers "0 cycles" for "no input at all" is
    // exactly the archguard failure this whole task exists to close.
    name: "empty-repo (git works, zero analyzable TS ⇒ evaluated false + exit 2, NEVER '0 cycles')",
    git: true,
    files: { "README.md": F("# nothing to analyze here") },
    baseline: { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
    expect: { evaluated: false, valueSccs: 0, typeSccs: 0, reverseEdges: 0, exit: 2 },
  },
];

function buildFixture(dir: string, c: SelftestCase): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(c.files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  if (!c.git) return;
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  execFileSync("git", ["-c", "init.defaultBranch=main", "-c", "core.hooksPath=/dev/null", "init", "-q"], { cwd: dir, env, stdio: "pipe" });
  execFileSync("git", ["-c", "core.hooksPath=/dev/null", "add", "-A"], { cwd: dir, env, stdio: "pipe" });
}

/** Run one case end-to-end: fixture → readImportGraph → judge → compare every expected field. */
export function runSelftestCase(c: SelftestCase): { name: string; ok: boolean; detail: string; expected: string } {
  const expected =
    `evaluated=${c.expect.evaluated} valueSccs=${c.expect.valueSccs} typeSccs=${c.expect.typeSccs}` +
    ` reverseEdges=${c.expect.reverseEdges}` +
    (c.expect.kernelChecked === undefined ? "" : ` kernelChecked=${c.expect.kernelChecked}`) +
    (c.expect.kernelViolations === undefined ? "" : ` kernelViolations=${c.expect.kernelViolations}`) +
    (c.expect.retiredShimHits === undefined ? "" : ` retiredShimHits=${c.expect.retiredShimHits}`) +
    (c.expect.gateLayerChecked === undefined ? "" : ` gateLayerChecked=${c.expect.gateLayerChecked}`) +
    (c.expect.gateLayerViolations === undefined ? "" : ` gateLayerViolations=${c.expect.gateLayerViolations}`) +
    ` exit=${c.expect.exit}`;
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "import-graph-selftest-"));
  try {
    buildFixture(dir, c);
    const reading = readImportGraph(dir);
    const counts = countsOf(reading);
    const exit = reading.evaluated ? (judge(reading, c.baseline, c.baseline, null).ok ? 0 : 1) : 2;
    const problems: string[] = [];
    if (reading.evaluated !== c.expect.evaluated) problems.push(`evaluated=${reading.evaluated} want ${c.expect.evaluated}`);
    if (counts.valueSccs !== c.expect.valueSccs) problems.push(`valueSccs=${counts.valueSccs} want ${c.expect.valueSccs}`);
    if (counts.typeSccs !== c.expect.typeSccs) problems.push(`typeSccs=${counts.typeSccs} want ${c.expect.typeSccs}`);
    if (counts.reverseEdges !== c.expect.reverseEdges) problems.push(`reverseEdges=${counts.reverseEdges} want ${c.expect.reverseEdges}`);
    if (c.expect.kernelChecked !== undefined && reading.kernelChecked !== c.expect.kernelChecked) {
      problems.push(`kernelChecked=${reading.kernelChecked} want ${c.expect.kernelChecked}`);
    }
    if (c.expect.kernelViolations !== undefined && reading.kernelViolations.length !== c.expect.kernelViolations) {
      problems.push(`kernelViolations=${reading.kernelViolations.length} want ${c.expect.kernelViolations}`);
    }
    if (c.expect.retiredShimHits !== undefined && reading.retiredShimHits.length !== c.expect.retiredShimHits) {
      problems.push(`retiredShimHits=${reading.retiredShimHits.length} want ${c.expect.retiredShimHits}`);
    }
    if (c.expect.gateLayerChecked !== undefined && reading.gateLayerChecked !== c.expect.gateLayerChecked) {
      problems.push(`gateLayerChecked=${reading.gateLayerChecked} want ${c.expect.gateLayerChecked}`);
    }
    if (c.expect.gateLayerViolations !== undefined && reading.gateLayerViolations.length !== c.expect.gateLayerViolations) {
      problems.push(`gateLayerViolations=${reading.gateLayerViolations.length} want ${c.expect.gateLayerViolations}`);
    }
    // Every EVALUATED reading must have run the ratchet; an unevaluated one may honestly report
    // `false` (it could not enumerate) — the caller maps that to exit 2, never to "clean".
    if (reading.evaluated && !reading.retiredShimsChecked) {
      problems.push("retiredShimsChecked=false on an evaluated reading (the ratchet must always evaluate)");
    }
    if (exit !== c.expect.exit) problems.push(`exit=${exit} want ${c.expect.exit}`);
    if (c.valueSccContains) {
      const hit = reading.valueSccs.some((s) => c.valueSccContains!.every((f) => s.files.includes(f)));
      if (!hit) problems.push(`no valueScc contains [${c.valueSccContains.join(", ")}]`);
    }
    if (c.reverseEdgeFrom && !reading.reverseEdges.some((e) => c.reverseEdgeFrom!.includes(e.from))) {
      problems.push(`no reverseEdge.from in [${c.reverseEdgeFrom.join(", ")}]`);
    }
    if (c.reverseEdgeTo && !reading.reverseEdges.some((e) => c.reverseEdgeTo!.includes(e.to))) {
      problems.push(`no reverseEdge.to in [${c.reverseEdgeTo.join(", ")}]`);
    }
    return {
      name: c.name,
      ok: problems.length === 0,
      expected,
      detail:
        problems.length === 0
          ? `got evaluated=${reading.evaluated} valueSccs=${counts.valueSccs} typeSccs=${counts.typeSccs} reverseEdges=${counts.reverseEdges} kernelChecked=${reading.kernelChecked} kernelViolations=${reading.kernelViolations.length} gateLayerChecked=${reading.gateLayerChecked} gateLayerViolations=${reading.gateLayerViolations.length} exit=${exit}`
          : problems.join("; "),
    };
  } catch (err) {
    return { name: c.name, ok: false, expected, detail: `INFRASTRUCTURE: ${(err as Error).message.split("\n")[0]}` };
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort cleanup */
    }
  }
}

export interface SelftestResult {
  name: string;
  ok: boolean;
  detail: string;
  /** The verdict the case declares BEFORE it runs — printed next to the reading so the enumeration is
   *  an expectation-vs-reading table, not a list of names (AC1 asks for 「预期判定」, not labels). */
  expected: string;
}

export function runSelftest(): { ok: boolean; results: SelftestResult[] } {
  const results: SelftestResult[] = SELFTEST_CASES.map(runSelftestCase);
  const raise = runBaselineRaiseCase();
  results.push({
    name: "baseline-raised-above-head (AC5: raising ANY baseline axis past git HEAD ⇒ exit 1)",
    ok: raise.ok,
    expected:
      "predicate: equal⇒raised=[] · lowered⇒raised=[] · raised(+1 valueSccs)⇒raised=[valueSccs] · head absent⇒bootstrap=true" +
      " | decide() on a committed fixture: equal⇒0 · lowered⇒0 · raised⇒1 · missing baseline⇒2",
    detail: raise.detail,
  });
  return { ok: results.every((r) => r.ok), results };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────

const USAGE = `import-graph-check.ts — statement-position module dependency graph (value SCCs / type-only
SCCs / packages→plugin|experiments reverse edges / the conditional kernel boundary), shrink-only ratchet.

Usage:
  node --experimental-strip-types import-graph-check.ts [<root>] [--json] [--selftest] [--baseline <file>]

  <root>            repository root to analyze (default: this script's repo root).
  --json            machine-readable reading.
  --selftest        run the injected self-test cases (fixtures + the baseline-raise case) and exit.
  --baseline <f>    baseline file (default plugin/import-graph-baseline.json under <root>).

Exit: 0 = every quantity ≤ baseline, baseline not raised past HEAD, kernel boundary holds,
          no retired src-root shim resurrected, no provider → Core gate/ import
      1 = a quantity exceeded the baseline / the baseline was raised / a kernel violation /
          a retired src-root shim reappeared (as a file or as a live import) /
          a provider package imported Core's gate layer
      2 = usage or environment error, INCLUDING "the graph could not be read" (evaluated:false)`;

function reportReading(reading: GraphReading, v: RatchetVerdict | null, baseline: Baseline | null, asJson: boolean): void {
  if (asJson) {
    console.log(
      JSON.stringify(
        {
          evaluated: reading.evaluated,
          reason: reading.reason ?? null,
          files: reading.files,
          edges: reading.edges,
          valueEdges: reading.valueEdges,
          typeEdges: reading.typeEdges,
          valueSccs: reading.valueSccs,
          typeSccs: reading.typeSccs,
          reverseEdges: reading.reverseEdges,
          kernelChecked: reading.kernelChecked,
          kernelViolations: reading.kernelViolations,
          notAnalyzed: reading.notAnalyzed,
          dangling: reading.dangling,
          retiredShimHits: reading.retiredShimHits,
          retiredShimsChecked: reading.retiredShimsChecked,
          gateLayerViolations: reading.gateLayerViolations,
          gateLayerChecked: reading.gateLayerChecked,
          gateLayerReason: reading.gateLayerReason,
          baseline,
          verdict: v,
        },
        null,
        2,
      ),
    );
    return;
  }
  const counts = countsOf(reading);
  console.log(
    `import-graph-check: files=${reading.files} edges=${reading.edges} (value ${reading.valueEdges} / type ${reading.typeEdges})`,
  );
  console.log(`  valueSccs=${counts.valueSccs} typeSccs=${counts.typeSccs} reverseEdges=${counts.reverseEdges}`);
  for (const s of reading.valueSccs) console.log(`  value SCC: ${s.files.join(", ")}`);
  for (const s of reading.typeSccs) console.log(`  type-only SCC: ${s.files.join(", ")}`);
  for (const e of reading.reverseEdges) console.log(`  reverse edge: ${e.from}:${e.line} → ${e.to}`);
  console.log(
    `  kernelChecked=${reading.kernelChecked}` +
      (reading.kernelChecked ? ` (violations=${reading.kernelViolations.length})` : " (packages/quay/src/kernel/ absent — not conflated with 'checked and clean')"),
  );
  console.log(`  notAnalyzed (tracked non-test, outside the node set — .js only now that .mjs is a node): js=${reading.notAnalyzed.js}`);
  console.log(
    `  retiredShimsChecked=${reading.retiredShimsChecked} retiredShimHits=${reading.retiredShimHits.length}` +
      (reading.retiredShimHits.length > 0
        ? `: ${reading.retiredShimHits.map((h) => (h.kind === "file" ? `${h.path} (file)` : `${h.path} (import ${h.from}:${h.line})`)).join(", ")}`
        : ""),
  );
  console.log(
    `  gateLayerChecked=${reading.gateLayerChecked} gateLayerViolations=${reading.gateLayerViolations.length}` +
      (reading.gateLayerViolations.length > 0
        ? `: ${reading.gateLayerViolations.map((v) => `${v.from}:${v.line} → ${v.to} (via "${v.spec}")`).join(", ")}`
        : reading.gateLayerReason !== null
          ? ` (${reading.gateLayerReason} — not conflated with 'checked and clean')`
          : ""),
  );
  if (reading.dangling.length > 0) console.log(`  dangling (tracked, no readable target — not a node): ${reading.dangling.join(", ")}`);
  if (baseline) console.log(`  baseline: ${JSON.stringify(baseline)}`);
  if (v) {
    console.log(`  headBaseline: ${v.bootstrap ? "absent-bootstrap" : JSON.stringify(v.headBaseline)}`);
    if (v.over.length > 0) console.log(`  OVER baseline on: ${v.over.join(", ")}`);
    if (v.baselineRaised.length > 0) console.log(`  BASELINE RAISED past HEAD on: ${v.baselineRaised.join(", ")}`);
    if (v.kernelBlocked) console.log(`  KERNEL BOUNDARY VIOLATED by ${reading.kernelViolations.length} edge(s)`);
    if (v.retiredShimsBlocked) console.log(`  RETIRED SRC-ROOT SHIM RESURRECTED (${reading.retiredShimHits.length} hit(s))`);
    if (v.gateLayerBlocked) console.log(`  PROVIDER → CORE gate/ VIOLATED by ${reading.gateLayerViolations.length} edge(s)`);
  }
}

export interface Decision {
  reading: GraphReading;
  baseline: Baseline | null;
  verdict: RatchetVerdict | null;
  /** The exit code the CLI returns for this root — 0 PASS · 1 FAIL · 2 usage/env-or-unreadable. */
  code: number;
  /** the repo-relative baseline path used for the git-HEAD comparison ("" when outside the root). */
  relForHead: string;
}

/**
 * The ONE gate decision for a root — read the graph, read the baseline file, read the SAME file's
 * git-HEAD version, and map the verdict to an exit code. Exported and used by BOTH the CLI and
 * --selftest so the self-test can assert the CODE the production path emits rather than only the
 * predicate behind it (AC5 asks for 「⇒ exit 1」, and a case that re-implements the mapping would be
 * asserting its own arithmetic).
 */
export function decide(root: string, baselineAbs: string = baselinePath(root, BASELINE_FILE_REL)): Decision {
  const reading = readImportGraph(root);
  if (!reading.evaluated) return { reading, baseline: null, verdict: null, code: 2, relForHead: "" };
  const baseline = readBaselineFile(baselineAbs);
  if (baseline === null) return { reading, baseline: null, verdict: null, code: 2, relForHead: "" };
  // HEAD comparison only applies when the baseline lives inside the analyzed root's repo (a --baseline
  // override pointing at a temp file has no HEAD counterpart and is therefore a bootstrap reading).
  const relForHead = path.relative(root, baselineAbs).split(path.sep).join("/");
  const inRepo = !relForHead.startsWith("../") && !path.isAbsolute(relForHead);
  let headBaseline: Baseline | null = null;
  // Same fold as before, through the shared three-state HEAD probe instead of a private
  // `rev-parse --verify HEAD` throw: no HEAD (a fresh fixture repo) or "git could not be asked"
  // both leave the bootstrap reading (`headExists` keeps the two states distinct for callers that
  // need them; this one does not).
  if (inRepo && headExists(root) === true) headBaseline = readHeadBaseline(root, relForHead);
  const verdict = judge(reading, baseline, baseline, headBaseline);
  return { reading, baseline, verdict, code: verdict.ok ? 0 : 1, relForHead };
}

export function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) helpExit(USAGE);
  const asJson = args.includes("--json");

  if (args.includes("--selftest")) {
    const { ok, results } = runSelftest();
    if (asJson) {
      console.log(JSON.stringify({ selftest: results, ok }, null, 2));
    } else {
      console.log(`import-graph-check --selftest — ${results.length} injected case(s), each an expectation vs a real reading`);
      for (const r of results) {
        console.log(`  [${r.ok ? "ok" : "FAIL"}] ${r.name}`);
        console.log(`      expected: ${r.expected}`);
        console.log(`      ${r.ok ? "reading : " : "PROBLEM : "}${r.detail}`);
      }
    }
    if (!asJson) console.log(ok ? `PASS — all ${results.length} case(s) behaved` : "FAIL — see the cases above");
    return ok ? 0 : 1;
  }

  const positional = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--baseline"));
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(flagValue(args, "--root") ?? positional ?? repoRoot(here));
  const baselineAbs = path.resolve(flagValue(args, "--baseline") ?? baselinePath(root, BASELINE_FILE_REL));

  const { reading, baseline, verdict, code, relForHead } = decide(root, baselineAbs);
  if (!reading.evaluated) {
    reportReading(reading, null, null, asJson);
    process.stderr.write(`import-graph-check: NOT-EVALUATED — ${reading.reason ?? "the import graph could not be read"}\n`);
    return 2;
  }
  if (baseline === null || verdict === null) {
    reportReading(reading, null, null, asJson);
    process.stderr.write(
      `import-graph-check: NOT-EVALUATED — baseline file missing or malformed (${baselineAbs}); a checker that cannot read its baseline is never conflated with "≤ baseline"\n`,
    );
    return 2;
  }

  reportReading(reading, verdict, baseline, asJson);

  const counts = countsOf(reading);
  if (verdict.over.length > 0) {
    process.stderr.write(
      `import-graph-check: FAIL — ${verdict.over.map((k) => `${k} ${counts[k]} > baseline ${baseline[k]}`).join("; ")}\n`,
    );
    return 1;
  }
  if (verdict.baselineRaised.length > 0) {
    process.stderr.write(
      `import-graph-check: FAIL — the working-tree baseline was RAISED past git HEAD on ${verdict.baselineRaised.join(", ")} (a baseline may only shrink)\n`,
    );
    return 1;
  }
  if (verdict.kernelBlocked) {
    process.stderr.write(
      `import-graph-check: FAIL — ${reading.kernelViolations.length} import edge(s) leave ${KERNEL_DIR_REL}/ (first: ${reading.kernelViolations[0].from}:${reading.kernelViolations[0].line} → ${reading.kernelViolations[0].to})\n`,
    );
    return 1;
  }
  if (verdict.retiredShimsBlocked) {
    const named = reading.retiredShimHits
      .map((h) => (h.kind === "file" ? `${h.path} (file reappeared)` : `${h.path} (imported by ${h.from}:${h.line})`))
      .join("; ");
    process.stderr.write(`import-graph-check: FAIL — retired src-root shim resurrected: ${named}\n`);
    return 1;
  }
  if (verdict.gateLayerBlocked) {
    const named = reading.gateLayerViolations
      .map((v) => `${v.from}:${v.line} → ${v.to} ("${v.spec}")`)
      .join("; ");
    process.stderr.write(
      `import-graph-check: FAIL — provider package imports Core's gate layer (${reading.gateLayerViolations.length} edge(s)): ${named}\n`,
    );
    return 1;
  }
  // ⛔ In --json mode stdout carries the JSON OBJECT and nothing else: an appended human line makes the
  // whole stream unparseable (`--json | jq` and every machine consumer break), and the verdict is
  // already inside the JSON. The human PASS line is for the non-JSON reading only.
  if (!asJson) {
    const boot = verdict.bootstrap
      ? ` (headBaseline: absent-bootstrap — HEAD carries no ${relForHead}; this reading is the new baseline)`
      : ` (headBaseline ${JSON.stringify(verdict.headBaseline)})`;
    process.stdout.write(
      `PASS — valueSccs=${counts.valueSccs} ≤ ${baseline.valueSccs}, typeSccs=${counts.typeSccs} ≤ ${baseline.typeSccs}, reverseEdges=${counts.reverseEdges} ≤ ${baseline.reverseEdges}${boot}\n`,
    );
  }
  return code; // 0 — the three FAIL branches above already returned; `decide()` is the single mapping
}

if (isDirectEntry(import.meta, undefined, "import-graph-check")) {
  process.exit(main(process.argv));
}

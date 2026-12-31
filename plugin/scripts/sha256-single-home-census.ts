#!/usr/bin/env node
// @instrument "Is any pass-through `createHash('sha256').update(<the function's own argument>).digest('hex')`
//   wrapper still declared OUTSIDE the two declared sha256 leaves — and does the predicate really see one
//   when it is there (fixture negative control)?"
// sha256-single-home-census.ts — make `plugin/scripts/sha256.ts`'s "the ONE sha256 helper" claim MECHANICAL.
//
// THE FINDING (`.quay/routine-findings.jsonl`, routine `architecture-analysis`, runId
// `architecture-analysis-1798286092621`, ts 2026-12-26T11:54:52.621Z, concept
// `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`): the leaf declares itself the ONE
// sha256 helper pair and had 7 importers, yet FIVE live same-digest `sha256Hex` definitions remained
// outside it — `outer-cron-registry` (2026-08-17) and `codex-stage1-live-proof-audit` (2026-10-29)
// predate the leaf's 2026-11-01 consolidation, and `suite-scheduler` / `dispatch-gap-profile` /
// `execution-throughput-profile` landed after it. `detect_duplicates` structurally cannot see them:
// each body is ONE statement / far below the duplicate floor (measured on scope 4747cc54:
// scannedFunctions=12328, totalGroups=2, neither group a sha256 helper). So the leaf's single-home
// claim was enforced by NOTHING, and a same-digest copy can regrow today without a single red check.
//
// WHAT THIS FILE IS. A census, not a refactor: it enumerates every declaration under the two layers
// the leaves serve (`plugin/scripts/**`, `packages/*/src/**`) whose body is EXACTLY one
// `createHash('sha256').update(X[, 'utf8']).digest('hex')` return, and reports the ones where X is a
// pass-through of the declaration's own argument — i.e. a re-implementation of a leaf helper.
//
// WHY THE PREDICATE IS SHAPED THIS WAY (硬规则 4 推论三 / 硬规则 2):
//   · It is NAME-INDEPENDENT. The finding's own root cause is that a BY-NAME census ("how many
//     `sha256Hex` exports are there?") is blind to the same one-liner under another name —
//     `sha256String` / `sha256Text` / `sha256Of` in this very tree are that blind spot, measured.
//     A predicate that reads the BODY closes the rename hole; the name is only used for reporting.
//   · It is POSITION-BASED, not keyword-based: declarations are located on a comment/string/regex
//     masked copy (`buildNonCodeMask`), so a `function sha256Hex` inside a doc comment, a template
//     literal or a fixture string is NOT a declaration. The body is then read from the
//     comments-blanked copy (`codeOnlyText`), where string literals survive because the digest
//     arguments (`"sha256"`, `"hex"`, `"utf8"`) are part of what is being judged.
//   · It has a three-state reading (硬规则 3b): exit 0 = measured clean, exit 1 = offenders,
//     exit 3 = NOT EVALUATED (root absent / nothing scanned / a leaf missing / the predicate cannot
//     even see the leaves' own declarations). "Could not look" never comes back shaped like "clean".
//   · OUT-OF-POPULATION sha256 chains are PRINTED, not silently dropped: a wrapper that hashes a FILE
//     (`update(fs.readFileSync(p))`) or a composed key (`update(\`${a}\u0000${b}\`)`) is a different
//     responsibility from a pass-through of the argument — the leaf's `sha256File` now covers the file
//     form (finding `sha256file-inline-x3`, runId `semantic-dedup-scan-1798717507069`), but this
//     predicate judges pass-through wrappers only, and a key derivation has no leaf at all — so such a
//     chain is listed separately with its own arm rather than either polluting the offenders or
//     vanishing from the reading.
//
// SCOPE, stated rather than implied: `plugin/scripts/**` + `packages/*/src/**` — the two layers the
// two leaves live in and are importable from. Test trees, fixtures, `archive/`, `dist/` and
// `checker-mutation-cases/` are outside (fixtures legitimately carry the one-liner). Repo-root
// `scripts/**` and `experiments/**` analysis instruments are OUTSIDE the leaves' shipped claim; the
// census prints its scanned-file count so the surface it judged is readable from the output.
//
// REFRESH (the census is only as good as its predicate — keep the negative control honest):
//   node --no-warnings --experimental-strip-types plugin/scripts/sha256-single-home-census.ts --selftest
//
// Usage:
//   node --experimental-strip-types plugin/scripts/sha256-single-home-census.ts [--check] [--root <dir>]
//        [--json] [--selftest] [--help]
//   --check     (default) the gate: 0 clean / 1 offender / 3 not-evaluated.
//   --root      workspace root to census (default: this repo).
//   --json      emit the structured verdict instead of the human line.
//   --selftest  run the arm battery on temp fixtures: clean ⇒ 0, a PLANTED SIXTH COPY ⇒ 1 (named),
//               a file/composed chain ⇒ 0 with an out-of-population row. Exits 1 if any arm is wrong.
//   --help|-h   usage, exit 0, no side effect.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { repoRoot } from "./repo-root.ts";
import { isDirectEntry, parseArgs, emitVerdict, helpExit, reasonIsSubstantive } from "./gate-script-base.ts";
import { walkFiles } from "./fs-walk.ts";
import { codeOnlyText, lineOf } from "./source-text-lib.ts";
import { buildNonCodeMask } from "./checker-lib.ts";

const USAGE = `usage: sha256-single-home-census.ts [--check] [--root <dir>] [--json] [--selftest]
  --check     (default) exit 0 clean / 1 offender / 3 not-evaluated
  --root      workspace root to census (default: this repo)
  --json      emit the structured verdict
  --selftest  fixture arm battery (clean ⇒ 0, planted sixth copy ⇒ 1)
  --help|-h   this usage, exit 0, no side effect`;

/** The TWO declared homes. A same-body declaration inside either is the intended single source. */
export const LEAF_PATHS: readonly string[] = ["plugin/scripts/sha256.ts", "packages/quay/src/kernel/sha256.ts"];

/** The census surface: the plugin script leaf's own directory + the packages' production sources. */
export const CENSUS_ROOTS: readonly string[] = ["plugin/scripts", "packages"];

/** Directory names never descended into (fixtures carry the one-liner on purpose; dist is a bundle). */
export const SKIP_DIRS: ReadonlySet<string> = new Set([
  "node_modules", "dist", "dist-sea", "archive", "checker-mutation-cases", "vendor",
  "test", "tests", "__tests__", "fixtures",
]);

/** Only these are parsed. `.sh` is excluded by construction (this predicate is about TS/JS bodies). */
export const SOURCE_EXTS: ReadonlySet<string> = new Set([".ts", ".mts", ".mjs", ".js", ".cjs"]);

/**
 * The declared allowlist — EMPTY, and that emptiness is the finding's own AC ("census exit 0 with an
 * empty allowlist OR 5 reasoned entries"). Every remaining copy was CONVERTED to the leaf, so no
 * entry is needed. An entry must carry a substantive reason AND must still match a live offender
 * (a stale entry reds the census — the list can only shrink, so it can never become a permanent mute).
 */
export const DECLARED_ALLOWLIST: readonly { file: string; name: string; reason: string }[] = [];

export interface Hit {
  file: string;
  line: number;
  name: string;
}

export interface OutOfPopulationHit extends Hit {
  reason: string;
}

export interface CensusResult {
  root: string;
  evaluated: boolean;
  notEvaluatedReason: string | null;
  scope: string[];
  scannedFiles: number;
  unreadableFiles: string[];
  /** Declarations the predicate DOES see inside the two excluded leaves — the "predicate can take
   *  a true value" control. Empty ⇒ the predicate is blind and the census is NOT EVALUATED. */
  leafDeclarations: Hit[];
  offenders: Hit[];
  outOfPopulation: OutOfPopulationHit[];
  allowlist: { file: string; name: string; reason: string }[];
  staleAllowlist: { file: string; name: string; reason: string }[];
}

// ── declaration discovery (position-based) ──────────────────────────────────────────────────────

const FUNC_HEAD = /(?:^|[^A-Za-z0-9_$.])function\s+([A-Za-z_$][\w$]*)\s*\(/g;
const ARROW_HEAD = /(?:^|[^A-Za-z0-9_$.])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]*)?=\s*/g;

/** `s` with every masked position replaced by a space — same length, so offsets stay valid. */
function blank(src: string, mask: Uint8Array): string {
  const out: string[] = new Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = mask[i] === 1 ? " " : src[i];
  return out.join("");
}

/**
 * Index of the matching `closeCh` for the `openCh` at `open`, read on a mask-blanked text.
 * -1 when unbalanced. The single home for the depth-scan both delimiter kinds share.
 */
function matchDelimiter(code: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === openCh) depth++;
    else if (code[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Index of the `)` matching the `(` at `open`, read on a mask-blanked text. -1 when unbalanced. */
function matchParen(code: string, open: number): number {
  return matchDelimiter(code, open, "(", ")");
}

/** Index of the `}` matching the `{` at `open`, read on a mask-blanked text. -1 when unbalanced. */
function matchBrace(code: string, open: number): number {
  return matchDelimiter(code, open, "{", "}");
}

/** Split a comma-separated list at nesting depth 0, quote-aware (strings/parens/braces count as depth). */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

/** Parameter NAMES from a raw parameter-list slice (`s: string` ⇒ `s`; `...rest` ⇒ `rest`). */
export function paramNames(rawParams: string): string[] {
  return splitTopLevel(rawParams)
    .map((p) => p.replace(/^\.\.\./, ""))
    .map((p) => (p.match(/^([A-Za-z_$][\w$]*)/) || [])[1])
    .filter((n): n is string => Boolean(n));
}

function stripQuotes(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
}

export type BodyKind = "pass-through" | "composed";

export interface BodyVerdict {
  kind: BodyKind;
  /** The `update(...)` value expression, for reporting. */
  argument: string;
  /** Why a `composed` body is out of the population (one short clause). */
  reason: string;
}

/**
 * Classify a declaration body: is it EXACTLY one `createHash('sha256').update(X[, enc]).digest('hex')`
 * return, and is X a pass-through of the declaration's own parameter(s)?
 *
 * Returns `null` for any other body (including the leaves' dispatching `sha256Hex`, which branches on
 * the argument's type instead of re-implementing the digest). This is the ONE predicate the census
 * judges with, exported so its two-sidedness can be exercised on fixtures.
 */
export function classifyBody(rawBody: string, params: string[]): BodyVerdict | null {
  let body = rawBody.trim();
  // A block body is `{ … }`; an EXPRESSION body (arrow `=> createHash(…)`) has no braces and no
  // `return` — both forms are the same declaration for this census, so `return` is optional below.
  if (body.startsWith("{") && body.endsWith("}")) body = body.slice(1, -1);
  // Comments have already been blanked by the caller; string literals remain (they are the digest args).
  const stmt = body.trim().replace(/;+\s*$/, "");
  const expr = stmt.replace(/^return\s+/, "").trim();
  if (expr.length === 0) return null;
  if (expr.includes(";")) return null; // more than one statement

  // Optional crypto namespace prefix, then the sha256 constructor.
  const head = expr.replace(/^(?:[A-Za-z_$][\w$]*\.)?createHash\s*\(\s*/, "");
  if (head === expr) return null;
  const algo = head.match(/^(?:"sha256"|'sha256')\s*\)\s*\.\s*update\s*\(/);
  if (!algo) return null;
  const openParen = expr.indexOf("update") + "update".length;
  const updateOpen = expr.indexOf("(", openParen);
  const updateClose = matchParen(expr, updateOpen);
  if (updateClose < 0) return null;
  const rest = expr.slice(updateClose + 1).trim();
  const tail = rest.match(/^\.\s*digest\s*\(\s*(?:"hex"|'hex')\s*\)$/);
  if (!tail) return null;

  const args = splitTopLevel(expr.slice(updateOpen + 1, updateClose));
  if (args.length > 2) return { kind: "composed", argument: args.join(", "), reason: "multi-arg update()" };
  const value = args[0] ?? "";
  const enc = args[1] ? stripQuotes(args[1]) : null;
  if (enc !== null && enc !== "utf8") {
    return { kind: "composed", argument: value, reason: `encoding "${enc}" is not utf8 (a different digest)` };
  }
  const id = value.trim();
  if (params.includes(id)) return { kind: "pass-through", argument: id, reason: "hashes its own argument" };
  const bufFrom = id.match(/^Buffer\.from\s*\(\s*([A-Za-z_$][\w$]*)\s*(?:,\s*["']utf8["']\s*)?\)$/);
  if (bufFrom && params.includes(bufFrom[1])) {
    return { kind: "pass-through", argument: id, reason: "hashes its own argument" };
  }
  const reason = /readFileSync|readFile|createReadStream/.test(id)
    ? "hashes a FILE's contents — the leaf's sha256File covers this; out of population because this census judges pass-through wrappers"
    : /[`+[]/.test(id)
      ? "hashes a COMPOSED key, not the bare argument — a derivation, not a leaf wrapper"
      : "the hashed value is not the declaration's own argument";
  return { kind: "composed", argument: id, reason };
}

/** Every declaration in `src` whose body is a sha256 hex return (`function` decls and const arrows). */
export function scanSource(src: string): { name: string; line: number; verdict: BodyVerdict }[] {
  const nonCode = blank(src, buildNonCodeMask(src));
  const code = codeOnlyText(src);
  const found: { name: string; line: number; verdict: BodyVerdict }[] = [];
  const seen = new Set<number>();

  const consider = (name: string, startIdx: number, rawParams: string, bodyStart: number, bodyEnd: number): void => {
    if (bodyStart < 0 || bodyEnd < 0 || seen.has(startIdx)) return;
    const verdict = classifyBody(code.slice(bodyStart, bodyEnd + 1), paramNames(rawParams));
    if (!verdict) return;
    seen.add(startIdx);
    found.push({ name, line: lineOf(src, startIdx), verdict });
  };

  FUNC_HEAD.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = FUNC_HEAD.exec(nonCode))) {
    const name = m[1];
    const nameStart = m.index + m[0].indexOf("function");
    const open = m.index + m[0].length - 1;
    const close = matchParen(code, open);
    if (close < 0) continue;
    // Skip an optional return type to reach the body brace (types here are scalar; a `{` in a return
    // type would be read as the body — documented limitation, no such declaration exists today).
    const brace = code.indexOf("{", close);
    if (brace < 0) continue;
    const between = code.slice(close + 1, brace).trim();
    if (between.includes(";") || between.includes("=>")) continue;
    consider(name, nameStart, src.slice(open + 1, close), brace, matchBrace(code, brace));
  }

  ARROW_HEAD.lastIndex = 0;
  while ((m = ARROW_HEAD.exec(nonCode))) {
    const name = m[1];
    const start = m.index + m[0].search(/(?:const|let|var)/);
    let i = m.index + m[0].length;
    let rawParams = "";
    if (code[i] === "(") {
      const close = matchParen(code, i);
      if (close < 0) continue;
      rawParams = src.slice(i + 1, close);
      i = close + 1;
    } else {
      const id = code.slice(i).match(/^([A-Za-z_$][\w$]*)/);
      if (!id) continue;
      rawParams = id[1];
      i += id[0].length;
    }
    // Optional return-type annotation, then the arrow.
    const arrow = code.indexOf("=>", i);
    if (arrow < 0) continue;
    const typeSlice = code.slice(i, arrow);
    if (typeSlice.includes(";") || typeSlice.includes("=")) continue;
    let bodyStart = arrow + 2;
    while (bodyStart < code.length && /\s/.test(code[bodyStart])) bodyStart++;
    let bodyEnd: number;
    if (code[bodyStart] === "{") {
      bodyEnd = matchBrace(code, bodyStart);
    } else {
      // Expression body: ends at the `;` that closes the const declaration (depth 0, quote-aware).
      let depth = 0;
      let quote: string | null = null;
      bodyEnd = -1;
      for (let j = bodyStart; j < code.length; j++) {
        const c = code[j];
        if (quote) {
          if (c === "\\") j++;
          else if (c === quote) quote = null;
          continue;
        }
        if (c === '"' || c === "'" || c === "`") quote = c;
        else if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") depth--;
        else if (c === ";" && depth === 0) {
          bodyEnd = j - 1;
          break;
        }
      }
    }
    consider(name, start, rawParams, bodyStart, bodyEnd);
  }

  return found;
}

// ── the census ───────────────────────────────────────────────────────────────────────────────────

function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const isSource = (name: string, ext: string, entry: fs.Dirent | null): boolean =>
    entry !== null && entry.isFile() && SOURCE_EXTS.has(ext);
  const prune = (name: string, isDir: boolean): boolean => isDir && SKIP_DIRS.has(name);

  const scripts = path.join(root, "plugin", "scripts");
  if (fs.existsSync(scripts)) {
    for (const rel of walkFiles(scripts, { prune, include: isSource })) out.push(path.posix.join("plugin/scripts", rel));
  }
  const packagesDir = path.join(root, "packages");
  let pkgs: fs.Dirent[] = [];
  try {
    pkgs = fs.readdirSync(packagesDir, { withFileTypes: true });
  } catch {
    pkgs = [];
  }
  for (const pkg of pkgs) {
    if (!pkg.isDirectory()) continue;
    const srcDir = path.join(packagesDir, pkg.name, "src");
    if (!fs.existsSync(srcDir)) continue;
    for (const rel of walkFiles(srcDir, { prune, include: isSource })) {
      out.push(path.posix.join("packages", pkg.name, "src", rel));
    }
  }
  return [...new Set(out)].sort();
}

/** The census over `root`. Pure of process state: the test drives it directly, the CLI wraps it. */
export function census(root: string): CensusResult {
  const result: CensusResult = {
    root,
    evaluated: true,
    notEvaluatedReason: null,
    scope: [...CENSUS_ROOTS],
    scannedFiles: 0,
    unreadableFiles: [],
    leafDeclarations: [],
    offenders: [],
    outOfPopulation: [],
    allowlist: [...DECLARED_ALLOWLIST],
    staleAllowlist: [],
  };

  if (!fs.existsSync(root)) {
    result.evaluated = false;
    result.notEvaluatedReason = `root not found: ${root}`;
    return result;
  }

  const files = sourceFiles(root);
  result.scannedFiles = files.length;

  for (const rel of files) {
    let src: string;
    try {
      src = fs.readFileSync(path.join(root, rel), "utf8");
    } catch {
      result.unreadableFiles.push(rel);
      continue;
    }
    for (const decl of scanSource(src)) {
      const hit: Hit = { file: rel, line: decl.line, name: decl.name };
      if (LEAF_PATHS.includes(rel)) {
        if (decl.verdict.kind === "pass-through") result.leafDeclarations.push(hit);
        continue;
      }
      if (decl.verdict.kind === "composed") {
        result.outOfPopulation.push({ ...hit, reason: decl.verdict.reason });
        continue;
      }
      const allowed = DECLARED_ALLOWLIST.some((e) => e.file === rel && e.name === decl.name);
      if (allowed) continue;
      result.offenders.push(hit);
    }
  }

  // An allowlist entry that no longer names a live out-of-leaf declaration is stale: the list must
  // shrink when a copy is converted (otherwise it silently stops guarding anything).
  result.staleAllowlist = DECLARED_ALLOWLIST.filter(
    (e) => !result.offenders.some((o) => o.file === e.file && o.name === e.name) &&
      !result.outOfPopulation.some((o) => o.file === e.file && o.name === e.name),
  );

  if (files.length === 0) {
    result.evaluated = false;
    result.notEvaluatedReason = "the census surface resolved to ZERO source files (nothing was measured)";
  } else if (result.leafDeclarations.length === 0) {
    result.evaluated = false;
    result.notEvaluatedReason =
      "the predicate saw no sha256 declaration in either leaf — it cannot take a true value on this tree, so a green reading would be an echo";
  }
  return result;
}

/** The verdict for a census result: three states, never "clean" for "could not look". */
export function verdictOf(result: CensusResult): { status: "pass" | "fail" | "not-evaluated"; message: string } {
  if (!result.evaluated) {
    return {
      status: "not-evaluated",
      message: `NOT EVALUATED — ${result.notEvaluatedReason} (scannedFiles=${result.scannedFiles})`,
    };
  }
  const badReasons = result.allowlist.filter((e) => !reasonIsSubstantive(e.reason));
  if (result.staleAllowlist.length > 0 || badReasons.length > 0) {
    const parts: string[] = [];
    if (result.staleAllowlist.length > 0) {
      parts.push(
        `${result.staleAllowlist.length} STALE allowlist entr${result.staleAllowlist.length === 1 ? "y" : "ies"} (no longer a live declaration): ` +
          result.staleAllowlist.map((e) => `${e.file}#${e.name}`).join(", "),
      );
    }
    if (badReasons.length > 0) parts.push(`${badReasons.length} allowlist entry/entries lack a substantive reason`);
    return { status: "fail", message: parts.join("; ") };
  }
  if (result.offenders.length > 0) {
    return {
      status: "fail",
      message:
        `${result.offenders.length} sha256 hex wrapper(s) OUTSIDE the leaves ` +
        `(${LEAF_PATHS.join(", ")}) — import sha256OfString/sha256OfBuffer instead: ` +
        result.offenders.map((o) => `${o.file}:${o.line}#${o.name}`).join(", "),
    };
  }
  return {
    status: "pass",
    message:
      `0 sha256 hex wrappers outside the leaves across ${result.scannedFiles} source file(s); ` +
      `leaves carry ${result.leafDeclarations.length} declaration(s) (predicate live); ` +
      `${result.outOfPopulation.length} sha256 chain(s) out of population (file/composed hashing, listed)`,
  };
}

// ── selftest: the predicate's two-sidedness, on fixtures ────────────────────────────────────────

const FIXTURE_KERNEL_LEAF = `import { createHash } from "node:crypto";
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
`;
const FIXTURE_PLUGIN_LEAF = `import { createHash } from "node:crypto";
export function sha256OfString(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}
export function sha256OfBuffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}
`;
/** THE PLANTED SIXTH COPY — the arm that must red. */
const FIXTURE_PLANTED_COPY = `import { createHash } from "node:crypto";
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
`;
const FIXTURE_COMPOSED = `import { createHash } from "node:crypto";
import fs from "node:fs";
export function contentHash(fileAbs: string): string {
  return createHash("sha256").update(fs.readFileSync(fileAbs)).digest("hex");
}
export function keyOf(a: string): string {
  return createHash("sha256").update(\`key:\${a}\`).digest("hex");
}
`;
const FIXTURE_MENTIONS_ONLY = `// A doc comment that merely says: function sha256Hex(s) { return createHash("sha256")... }
export const NOTE = "function sha256Hex(s) { return createHash('sha256').update(s).digest('hex'); }";
export const KEEP = 1;
`;

function writeFixture(root: string, rel: string, text: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

/** Run the arm battery. Exported so the test can assert the arms themselves, not just the exit code. */
export function selftest(): { ok: boolean; arms: string[] } {
  const arms: string[] = [];
  let ok = true;
  const say = (name: string, pass: boolean, detail: string): void => {
    if (!pass) ok = false;
    arms.push(`${pass ? "PASS" : "FAIL"} ${name} — ${detail}`);
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sha256-census-"));
  try {
    const clean = path.join(tmp, "clean");
    writeFixture(clean, "plugin/scripts/sha256.ts", FIXTURE_PLUGIN_LEAF);
    writeFixture(clean, "packages/quay/src/kernel/sha256.ts", FIXTURE_KERNEL_LEAF);
    writeFixture(clean, "plugin/scripts/consumer.ts", `import { sha256OfString } from "./sha256.ts";\nexport const h = sha256OfString("x");\n`);
    writeFixture(clean, "plugin/scripts/mentions.ts", FIXTURE_MENTIONS_ONLY);
    const cleanResult = census(clean);
    const cleanVerdict = verdictOf(cleanResult);
    say(
      "clean-fixture",
      cleanVerdict.status === "pass" && cleanResult.scannedFiles === 4 && cleanResult.leafDeclarations.length === 3,
      `status=${cleanVerdict.status} scanned=${cleanResult.scannedFiles} leafDeclarations=${cleanResult.leafDeclarations.length} ` +
        `(a declaration mentioned in a comment/string must NOT count: offenders=${cleanResult.offenders.length})`,
    );

    const planted = path.join(tmp, "planted");
    writeFixture(planted, "plugin/scripts/sha256.ts", FIXTURE_PLUGIN_LEAF);
    writeFixture(planted, "packages/quay/src/kernel/sha256.ts", FIXTURE_KERNEL_LEAF);
    writeFixture(planted, "plugin/scripts/planted-sixth-copy.ts", FIXTURE_PLANTED_COPY);
    const plantedResult = census(planted);
    const plantedVerdict = verdictOf(plantedResult);
    const named = plantedResult.offenders.some((o) => o.file === "plugin/scripts/planted-sixth-copy.ts" && o.name === "sha256Hex");
    say(
      "planted-sixth-copy",
      plantedVerdict.status === "fail" && named && plantedResult.offenders.length === 1,
      `status=${plantedVerdict.status} offenders=${JSON.stringify(plantedResult.offenders)}`,
    );

    const composed = path.join(tmp, "composed");
    writeFixture(composed, "plugin/scripts/sha256.ts", FIXTURE_PLUGIN_LEAF);
    writeFixture(composed, "packages/quay/src/kernel/sha256.ts", FIXTURE_KERNEL_LEAF);
    writeFixture(composed, "plugin/scripts/composed.ts", FIXTURE_COMPOSED);
    const composedResult = census(composed);
    const composedVerdict = verdictOf(composedResult);
    say(
      "file-and-composed-out-of-population",
      composedVerdict.status === "pass" && composedResult.offenders.length === 0 &&
        composedResult.outOfPopulation.length === 2,
      `status=${composedVerdict.status} offenders=${composedResult.offenders.length} out=${JSON.stringify(composedResult.outOfPopulation.map((h) => h.name))}`,
    );

    const empty = path.join(tmp, "empty");
    fs.mkdirSync(empty, { recursive: true });
    const emptyVerdict = verdictOf(census(empty));
    say("empty-surface-not-evaluated", emptyVerdict.status === "not-evaluated", `status=${emptyVerdict.status}`);

    const leavesOnly = path.join(tmp, "leaves-missing");
    writeFixture(leavesOnly, "plugin/scripts/consumer.ts", `export const KEEP = 1;\n`);
    const blindVerdict = verdictOf(census(leavesOnly));
    say(
      "blind-predicate-not-evaluated",
      blindVerdict.status === "not-evaluated",
      `status=${blindVerdict.status} (no leaf declaration visible ⇒ a green reading would be an echo)`,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { ok, arms };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

function main(argv: string[]): number {
  const spec = {
    minArgs: 0,
    usage: "[--check] [--root <dir>] [--json] [--selftest]",
    unknown: "reject" as const,
    flags: {
      check: { type: "boolean" as const, description: "the gate (default)" },
      root: { type: "string" as const, description: "workspace root to census" },
      json: { type: "boolean" as const, description: "structured verdict" },
      selftest: { type: "boolean" as const, description: "fixture arm battery" },
    },
  };
  if (argv.includes("--help") || argv.includes("-h")) helpExit(USAGE);
  const parsed = parseArgs(["node", "sha256-single-home-census.ts", ...argv], spec);
  const json = parsed.flags.json === true;

  if (parsed.flags.selftest === true) {
    const { ok, arms } = selftest();
    const code = ok ? 0 : 1;
    if (json) {
      process.stdout.write(JSON.stringify({ status: ok ? "pass" : "fail", ok, arms }) + "\n");
    } else {
      for (const arm of arms) process.stdout.write(arm + "\n");
      process.stdout.write(`${ok ? "PASS" : "FAIL"}: selftest ${ok ? "— every arm behaves" : "— an arm is wrong"}\n`);
    }
    return code;
  }

  const root = typeof parsed.flags.root === "string" ? path.resolve(parsed.flags.root) : repoRoot();
  const result = census(root);
  const verdict = verdictOf(result);
  const detail = {
    root,
    scope: result.scope,
    scannedFiles: result.scannedFiles,
    leaves: [...LEAF_PATHS],
    leafDeclarations: result.leafDeclarations,
    offenders: result.offenders,
    outOfPopulation: result.outOfPopulation,
    allowlist: result.allowlist,
    staleAllowlist: result.staleAllowlist,
    unreadableFiles: result.unreadableFiles,
    notEvaluatedReason: result.notEvaluatedReason,
  };
  const code = emitVerdict(verdict, { json });
  if (!json) {
    if (result.offenders.length > 0) {
      process.stderr.write("offenders (each re-implements a leaf helper — import it instead):\n");
      for (const o of result.offenders) process.stderr.write(`  ${o.file}:${o.line}  ${o.name}\n`);
    }
    for (const o of result.outOfPopulation) {
      process.stdout.write(`out of population: ${o.file}:${o.line}  ${o.name} — ${o.reason}\n`);
    }
  }
  return code;
}

if (isDirectEntry(import.meta, undefined, "sha256-single-home-census")) process.exitCode = main(process.argv.slice(2));

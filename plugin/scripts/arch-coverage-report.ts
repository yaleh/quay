#!/usr/bin/env node
// arch-coverage-report.ts — 分析仪器覆盖面自报 / analyzer-coverage self-report.
// (tasks/gap-arch-coverage-self-report; orchestration/SPEC-architecture-consolidation-ts-and-shell-2026-09-19.md
//  §1.1 / §2 P6 / §5 Phase 0c)
//
// ── THE QUESTION THIS MAKES ASKABLE ───────────────────────────────────────────────────────────────
// For every language in this repo: WHO analyzed it, and HOW MUCH of it? Before this report the answer
// for most of the tree was unanswerable, and — worse — the unanswerable parts were indistinguishable
// from the clean parts:
//   • archguard's DEFAULT ("global") scope is whatever `.archguard/query/manifest.json` names as
//     `globalScopeKey`. Measured 2026-09-19 it is `packages/quay/src` (446 entities). `plugin/scripts`
//     (254 .ts, 2879 entities) and `experiments/…/scripts` (649 entities) live in SEPARATE scopes, so a
//     direct `archguard_summary` call does not see them at all — and prints nothing about not seeing them.
//   • `plugin/scripts` is modeled as a single `(root)` package, so `detect_cycles` returns `[]` on a tree
//     whose import graph has 3 SCCs. **The tool's output vocabulary has no "not evaluated" state** — so
//     "0 cycles" is read as "no cycles" (CLAUDE.md 硬规则 3b: a judge that cannot read its input must not
//     return a value shaped like the passing one).
//   • ~300 hand-written non-test `.mjs`/`.js` and 144 real `.sh` are not parsed by anything at all.
// This report exists so that "archguard reports 0 cycles" can no longer impersonate "there are no cycles".
//
// ── SIBLING, NOT DUPLICATE ────────────────────────────────────────────────────────────────────────
// `gap-archguard-scope-expand-provider-packages-experiments` (done) widened archguard's SCAN RANGE.
// This script does not repeat that: it reports the COVERAGE SURFACE — which languages/directories no
// scope reaches — and it changes nothing about archguard's configuration.
//
// ── REPORT ONLY, NEVER A GATE ─────────────────────────────────────────────────────────────────────
// exit 0 means "a report was produced", ⛔ NOT "everything is evaluated". This script is deliberately
// NOT wired into `runner-static-gate.ts`; a ratchet over it would be a different task. That is why its
// exit-code contract is its own (below) and does not reuse `gate-script-base`'s verdict→exit mapping
// (which maps not-evaluated→3; here "unevaluated input" is exit 2 per this task's output contract, and
// "report produced while some languages are unevaluated" is exit 0 by design).
//
// ── THREE DISTINGUISHABLE STATES (硬规则 3b) ───────────────────────────────────────────────────────
//   • `analyzed`        — the manifest exists AND the file's directory falls inside a registered scope.
//   • `NOT-EVALUATED`   — either (a) no manifest (`reason:"manifest-missing"`) or (b) no analyzer exists
//                         for that language at all (`reason:"no-analyzer"` for mjs/js/sh/py).
//   • `evaluated:false` — an input could not be READ (manifest present but unparseable, or git absent).
//                         This is NOT the same value as (a): a missing manifest is a reportable fact, an
//                         unreadable one means the report itself cannot be trusted. exit 2 for this one.
// The three never collapse into one another: (a) and (b) are per-row, (c) is top-level + non-zero exit.
//
// ── WHOLE-REPO SCOPES ARE REPORTED, NEVER CREDITED ────────────────────────────────────────────────
// A manifest scope whose sources are the repo ROOT contains every tracked path BY CONSTRUCTION, so
// "it covers everything" cannot be false and is therefore not a measurement (硬规则 4). Such a scope
// arises trivially — ANY `archguard_analyze` that omits `sources` plans a project-root scope and takes
// the manifest's `role:"primary"`; and once it holds that role a later sources-given analyze (the exact
// shape `archguard-runner.ts` runs every round) can never displace it, because such a run contributes a
// scope but no primary, after which the global is re-picked as the WIDEST parsed scope — which the root
// scope, holding every file, always wins (measured 2026-09-30 on the main checkout AND on a worktree
// copy; task gap-arch-coverage-primary-scope-usurped-by-root-analyze AC2). Crediting that scope made
// this report read clean on precisely the question it exists to answer. So: every whole-repo scope is
// LISTED (`ScopeRow.wholeRepo`), the declared global scope is CLASSIFIED (`globalScopeKind`, with a LOUD
// `globalScopeNote` when it degenerates), and coverage attribution uses only the rest. The declared
// scope's own readings (`globalScopeSources`, `globalScopeCoversTsFraction`) are kept LITERAL — the
// degeneracy is disambiguated by a new, distinguishable value, ⛔ never by silently reporting some other
// scope's number in its place (that substitution is itself the 硬规则 3b failure this report exists for).
//
// ── 口径 (the count caliber) ──────────────────────────────────────────────────────────────────────
// Data source is ALWAYS `git ls-files` — ⛔ never `find`. Measured: one `find` walked into
// `.claude/worktrees/*` and inflated the `.sh` count to 5213. The exclusion rules are declared ONCE in
// `EXCLUSION_RULES` below and echoed into every `--json` output so a reader can re-derive the number
// without reading this file. Note deliberately NO `/test/` rule — see `EXCLUSION_RULES.noteTestDirs`;
// the task's AC2 pins the caliber to its own independent command, which retains `test/`, `plugin/test/`
// and `packages/quay/test/`. Excluding them would drop 4 real `.sh` files and make this report disagree
// with the very command that verifies it.
//
// ── THE PRODUCTION TRIGGER + BASELINE (gap-arch-coverage-report-report-only-not-run-in-production) ─
// This script answered "who analyzed which language, and how much of it?" but NOTHING ran it: only
// its own test referenced it, so the reading existed only when a human remembered to ask. Two
// additions close that, WITHOUT turning the report into a gate (the task explicitly does not ratchet):
//   • `appendHistoryRecord` — every run can append ONE compact line to an append-only carrier
//     (`.quay/arch-coverage-history.jsonl`, gitignored). The line carries the per-language rows and
//     the uncovered-directory list, so "which directories no analyzer reaches" is a QUERYABLE history
//     rather than a value that exists only if someone re-runs the script.
//   • the quality-gate driver's routine track runs this script on an interval
//     (`loop.arch_coverage_report:` in `.quay/config.yml`) and appends one such line per round.
//     Report-only by construction: the routine's Fact state is never `failed` merely because some
//     languages are NOT-EVALUATED — that reading IS the report's content (硬规则 3b: "not evaluated"
//     must not share an output shape with "the check failed").
//
// Usage:
//   node --experimental-strip-types plugin/scripts/arch-coverage-report.ts [<root>] [--json]
//                                        [--archguard-manifest <path>] [--record-history]
//                                        [--history-path <p>] [--selftest]
//   <root>                    repo root to survey (default: repoRoot() upward walk from this file)
//   --archguard-manifest <p>  read the archguard scope manifest from <p> instead of
//                             <root>/.archguard/query/manifest.json. `.archguard/` is a GENERATED
//                             artifact (gitignored) and is therefore often absent from a task
//                             worktree while present in the main checkout — this flag is how a
//                             worktree reports the main checkout's real scope surface (AC3).
//   --record-history          append one baseline line to <root>/.quay/arch-coverage-history.jsonl
//   --history-path <p>        write that line to <p> instead (test / alternate-carrier seam)
//   --json                    emit the report as JSON (pretty-printed; still one parseable document)
//   --selftest                run the injected fixture cases, print one line per case, exit 0/1
//
// Exit codes: 0 = report produced (some languages may be unevaluated — that is the report's content);
//             1 = --selftest had a failing case;
//             2 = NOT EVALUATED (manifest unparseable, or git unavailable) — ⛔ never conflated with 0;
//             3 = usage error;
//             4 = the report WAS produced, but `--record-history` could not write the carrier (the
//                 reading exists on stdout; the baseline did not persist) — a distinct value so
//                 "recorded" and "not recorded" never share the success code (硬规则 3b).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { helpExit, isDirectEntry, createSelftest, readFileSafe } from "./gate-script-base.ts";
import { repoRoot as findRepoRoot, mainCheckoutRoot } from "./repo-root.ts";

// ── Exit codes (see the header contract) ────────────────────────────────────────────────────────────
export const EXIT_OK = 0;
export const EXIT_SELFTEST_FAILED = 1;
export const EXIT_NOT_EVALUATED = 2;
export const EXIT_USAGE = 3;
/** The report was produced, but the requested baseline write failed (see the header contract). */
export const EXIT_HISTORY_WRITE_FAILED = 4;

export const REPORT_GENERATED_AT_PLACEHOLDER = "<generated-at>";

/** The archguard scope manifest, at its single canonical location under a repo root. */
export const DEFAULT_MANIFEST_REL = path.join(".archguard", "query", "manifest.json");

/** The append-only coverage-history carrier: one compact JSON line per report run. Runtime state
 *  under `.quay/` (gitignored, declared in docs/carrier-registry.json). */
export const DEFAULT_HISTORY_REL = path.join(".quay", "arch-coverage-history.jsonl");

// ── Languages ───────────────────────────────────────────────────────────────────────────────────────
/** The language rows this report always emits — every one of them, even at 0 files (see AC1: a fixture
 *  with no `.sh` must yield a `sh` row with `trackedFiles:0`, NOT a missing row — an absent row and a
 *  zero row look the same to a reader who is counting rows, and that is the 硬规则 3b failure mode). */
export interface LanguageSpec {
  language: string;
  ext: string;
  /** null ⇒ no analyzer exists for this language today ⇒ every file is NOT-EVALUATED. */
  analyzer: string | null;
}

export const LANGUAGES: readonly LanguageSpec[] = [
  { language: "ts", ext: ".ts", analyzer: "archguard" },
  { language: "mjs", ext: ".mjs", analyzer: null },
  { language: "js", ext: ".js", analyzer: null },
  { language: "sh", ext: ".sh", analyzer: null },
  { language: "py", ext: ".py", analyzer: null },
];

// ── The count caliber, declared once ────────────────────────────────────────────────────────────────
export const EXCLUSION_RULES = {
  /** A file whose BASENAME contains this substring is a test file. */
  basenameContains: ".test.",
  /** A file having any of these as a whole path SEGMENT is excluded. Segment equality — not a
   *  substring test — is load-bearing: a substring test on `vendor` wrongly drops
   *  `plugin/scripts/sync-vendor.sh`, which is a real production script (measured: it is the one file
   *  that made a naive caliber read 139 instead of 144). */
  segments: ["node_modules", "dist", "vendor", "checker-mutation-cases"],
  /** Root-anchored only (mirrors the `grep -v '^archive/'` in the AC's own caliber command). */
  rootPrefixes: ["archive/"],
  /** ⛔ Deliberately NOT a rule. The task's Proposal prose lists `/test/` among the exclusions, but its
   *  AC2 pins `sh.trackedFiles` to the output of
   *  `git ls-files '*.sh' | grep -v 'checker-mutation-cases/' | grep -v '^archive/' | wc -l`,
   *  a caliber that RETAINS `test/`, `plugin/test/` and `packages/quay/test/`. Applied together they
   *  disagree by exactly 4 files. The runnable AC wins over the prose (and, independently, a coverage
   *  census should count hand-written test-dir sources rather than hide them). Recorded here so the
   *  divergence is a declared decision, not a silent discrepancy. */
  noteTestDirs: "not excluded — AC2's caliber retains test/ dirs (see this field's doc comment)",
} as const;

/** True iff `rel` (a repo-relative, `/`-separated path) is excluded from the language census. */
export function isExcluded(rel: string): boolean {
  const segs = rel.split("/");
  const base = segs[segs.length - 1] ?? "";
  if (base.includes(EXCLUSION_RULES.basenameContains)) return true;
  for (const s of segs) if ((EXCLUSION_RULES.segments as readonly string[]).includes(s)) return true;
  for (const p of EXCLUSION_RULES.rootPrefixes) if (rel.startsWith(p)) return true;
  return false;
}

// ── Input collection ────────────────────────────────────────────────────────────────────────────────
export interface TrackedFilesResult {
  ok: boolean;
  files: string[];
  error?: string;
}

/** List every git-tracked file under `root`, repo-relative, `/`-separated, sorted. ⛔ `git ls-files`,
 *  never `find` (a `find` once walked `.claude/worktrees/*` and reported 5213 `.sh` files). */
export function listTrackedFiles(root: string): TrackedFilesResult {
  try {
    const out = execFileSync("git", ["-C", root, "ls-files", "-z"], {
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const files = out
      .split("\0")
      .filter((s) => s !== "")
      .map((s) => s.split(path.sep).join("/"))
      .sort();
    return { ok: true, files };
  } catch (e: any) {
    return { ok: false, files: [], error: String(e?.stderr ?? e?.message ?? e) };
  }
}

/** The census: language → its tracked, non-excluded files (sorted). Every declared language appears,
 *  including at 0 files. */
export function censusFiles(tracked: readonly string[]): Map<string, string[]> {
  const kept = tracked.filter((f) => !isExcluded(f));
  const byLang = new Map<string, string[]>();
  for (const spec of LANGUAGES) byLang.set(spec.language, []);
  for (const f of kept) {
    const spec = LANGUAGES.find((s) => f.endsWith(s.ext));
    if (spec) byLang.get(spec.language)!.push(f);
  }
  return byLang;
}

// ── archguard manifest ──────────────────────────────────────────────────────────────────────────────
export interface RawScope {
  key: string;
  label?: string;
  sources: string[];
  entityCount: number;
}
export interface RawManifest {
  globalScopeKey: string | null;
  scopes: RawScope[];
}

export type ManifestParse =
  | { ok: true; manifest: RawManifest }
  | { ok: false; reason: string };

/** Parse a manifest's text. A parse failure, or a structurally unreadable manifest, is `ok:false` —
 *  never an empty-but-valid manifest (硬规则 3b: "cannot read it" must not look like "read it, found
 *  nothing"). */
export function parseManifestText(text: string): ManifestParse {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch (e: any) {
    return { ok: false, reason: `manifest is not valid JSON: ${e?.message ?? e}` };
  }
  if (raw === null || typeof raw !== "object" || !Array.isArray(raw.scopes)) {
    return { ok: false, reason: "manifest has no `scopes` array" };
  }
  const scopes: RawScope[] = [];
  for (const s of raw.scopes) {
    if (s === null || typeof s !== "object" || typeof s.key !== "string" || !Array.isArray(s.sources)) {
      return { ok: false, reason: `manifest scope entry is malformed (need string key + sources array)` };
    }
    scopes.push({
      key: s.key,
      label: typeof s.label === "string" ? s.label : undefined,
      sources: s.sources.filter((x: unknown) => typeof x === "string"),
      entityCount: typeof s.entityCount === "number" ? s.entityCount : 0,
    });
  }
  return {
    ok: true,
    manifest: { globalScopeKey: typeof raw.globalScopeKey === "string" ? raw.globalScopeKey : null, scopes },
  };
}

/**
 * Canonicalize a path for COMPARISON: resolve symlinks when the path exists, else fall back to
 * `path.resolve` (a source directory that has since been deleted must still compare, not throw).
 *
 * WHY THIS IS NEEDED (gap-suite-ambient-reds-block-all-code-landings, class 3): the same directory
 * is reachable by two spellings on this host — `/data/home/yale/work/quay` (the realpath) and
 * `/home/yale/work/quay` (a symlink created 2026-09-19). The generated `.archguard/query/manifest.json`
 * records `sources` in the SYMLINK spelling (the analyzer was invoked through it), while the report's
 * own root is the REALPATH spelling. `startsWith(base + sep)` then misses, and the two sides are
 * normalized by different rules — so the comparison silently stops measuring path identity and starts
 * measuring path SPELLING (硬规则 4b). Realpathing both sides before comparing makes the reading
 * invariant under the symlink, which is the property the caller actually wants.
 * ⛔ NOT fixed by deleting `.archguard/` and regenerating: the analyzer would write the symlink
 * spelling again (that is the path it is invoked through), so the defect would only move later.
 */
import { realpathOrResolve as canonicalPath } from "./fs-path.ts";
// 谓词与 `plugin/scripts/fs-path.ts` 的 `realpathOrResolve` 相同（realpath 优先，失败回落
// `path.resolve`）—— 本名保留给本文件的历史调用点，实现只有一份（硬规则 5b；旧版在这里内联了第三份
// try/realpathSync/catch/path.resolve，tasks/gap-routine-semantic-dedup-scan-normalize-path-triple）。
export { canonicalPath };

/**
 * Turn an absolute manifest source into a repo-relative `/`-separated path.
 *
 * WHY THIS IS NEEDED: `.archguard/` is generated at the MAIN CHECKOUT and its `sources` are absolute
 * paths under that checkout. This report is frequently run from a task worktree, whose root is a
 * different directory — a first fix would be to string-compare, which would then report "every .ts
 * file is uncovered" purely because the paths disagree. So a source is relativized against (a) the
 * report root, (b) the main checkout root, and only then (c) by longest-existing-suffix.
 *
 * Both sides go through `canonicalPath` first (class 3): without it, a manifest written through the
 * `/home/yale/...` symlink and a root resolved to `/data/home/yale/...` never match at (a)/(b), and
 * the answer is produced by the (c) suffix fallback alone — correct by luck rather than by rule.
 */
export function relativizeSource(source: string, root: string, mainRoot: string): string {
  const norm = canonicalPath(source);
  const bases = [root, mainRoot].filter((b) => typeof b === "string" && b !== "");
  for (const b of bases) {
    const base = canonicalPath(b);
    if (norm === base) return ""; // the source IS a root ⇒ covers everything under it
    if (norm.startsWith(base + path.sep)) return norm.slice(base.length + 1).split(path.sep).join("/");
  }
  // Fallback: the longest suffix of the source that actually exists under `root`.
  const segs = norm.split(path.sep).filter((s) => s !== "");
  for (let i = 0; i < segs.length; i++) {
    const cand = segs.slice(i).join("/");
    if (cand !== "" && fs.existsSync(path.join(root, cand))) return cand;
  }
  return norm.split(path.sep).join("/"); // unmatcheable — kept verbatim so it is visibly not a repo path
}

/** True iff a directory (repo-relative, "" = repo root) is inside a scope source. */
export function dirInsideSource(dir: string, source: string): boolean {
  if (source === "") return true;
  return dir === source || dir.startsWith(source + "/");
}

/** The directory of a repo-relative file path, or "" for a root-level file. */
export function dirOf(rel: string): string {
  const i = rel.lastIndexOf("/");
  return i === -1 ? "" : rel.slice(0, i);
}

/** The scope whose source is the LONGEST match for `dir` (most-specific wins), or null. */
export function mostSpecificScope(dir: string, scopes: Array<{ key: string; relSources: string[] }>): string | null {
  let best: string | null = null;
  let bestLen = -1;
  for (const s of scopes) {
    for (const src of s.relSources) {
      if (dirInsideSource(dir, src) && src.length > bestLen) {
        best = s.key;
        bestLen = src.length;
      }
    }
  }
  return best;
}

// ── Report shape ────────────────────────────────────────────────────────────────────────────────────
export interface LanguageRow {
  language: string;
  /** null ⇒ the file list could not be read (`git` unavailable), so this is NOT a count of zero —
   *  ⛔ `0` here would be the exact 硬规则 3b failure this report exists to kill: "no files of this
   *  language" is a reading, "could not count" is not. Both AC-pinned `trackedFiles` assertions
   *  (`sh` row present at 0 in a `.sh`-free fixture; `trackedFiles>0` on the real repo) are made in
   *  the evaluated case, where this is always a number. */
  trackedFiles: number | null;
  /** The scope key attributed to this language, or null when nothing analyzes it. */
  analyzedBy: string | null;
  status: "analyzed" | "NOT-EVALUATED";
  /** Present whenever there is something to say; the two AC-pinned values are `"manifest-missing"` and
   *  `"no-analyzer"`. */
  reason?: string;
  /** Fraction of this language's truncated files covered by a registered scope (ts only; null elsewhere
   *  or when not evaluable). */
  coverageFraction?: number | null;
  /** Every scope key covering ≥1 file of this language (ts only). */
  analyzedByScopeKeys?: string[];
}

export interface ScopeRow {
  key: string;
  label: string | null;
  /** Sources as repo-relative paths — AC3 pins this to `packages/quay/src` for the global scope. */
  sources: string[];
  /** The manifest's verbatim values, kept so nothing is lost by the relativization. */
  rawSources: string[];
  entityCount: number;
  /** Tracked non-test .ts files attributed to THIS scope (most-specific attribution).
   *  ⛔ Always 0 when `wholeRepo` is true: a whole-repo scope is never credited (see that field). */
  tsFiles: number;
  /** true ⇒ this scope's sources include `""`, the repo root, so it contains EVERY tracked path BY
   *  CONSTRUCTION. Such a scope cannot be falsified, so "it covers everything" carries no information
   *  (硬规则 4: a quantity that structurally cannot be false is not a measurement) — it is REPORTED
   *  (here + `globalScopeNote`) but EXCLUDED from the coverage attribution in `buildReport`. */
  wholeRepo: boolean;
}

/** The three states of the DECLARED global scope (硬规则 3b — they never collapse into one another). */
export type GlobalScopeKind = "narrow" | "whole-repo" | "unresolved";

export interface ArchguardSection {
  manifestFound: boolean;
  manifestPath: string;
  manifestParsed: boolean;
  globalScopeKey: string | null;
  globalScopeResolved: boolean;
  globalScopeSources: string[];
  /** covered-by-global-scope / all tracked non-test .ts — AC3 pins "< 1" as the finding. null when the
   *  manifest (or its global scope) is unavailable, ⛔ never 0 (0 would read as "the global scope
   *  covers nothing", which is a different and much stronger claim). */
  globalScopeCoversTsFraction: number | null;
  /** Classification of the DECLARED global scope. Consumers must branch on THIS, not on the length or
   *  contents of `globalScopeSources`:
   *   • `"narrow"`     — resolves to a scope narrower than the repo root: a real measurement surface.
   *   • `"whole-repo"` — resolves to a scope whose sources include the repo root. It covers the tree by
   *                      construction, so the AC3 finding cannot be measured against it (see the note).
   *   • `"unresolved"` — no manifest / unparseable / the key does not resolve to any scope.
   *  A manifest with no global scope at all is `"unresolved"` here, ⛔ never silently "narrow". */
  globalScopeKind: GlobalScopeKind;
  /** Non-null iff `globalScopeKind === "whole-repo"`. States IN WORDS that the declared global scope is
   *  the repository root, that it covers every tracked path by construction, and that it is therefore
   *  reported but not credited as coverage. The note is the point: substituting a reading from some
   *  other scope for the declared one *silently* would itself be the 硬规则 3b failure this whole report
   *  exists to kill, so the substitution is spelled out instead of performed. null in the other states. */
  globalScopeNote: string | null;
  scopes: ScopeRow[];
}

export interface Report {
  evaluated: boolean;
  generatedAt: string;
  root: string;
  runner: string;
  exclusionRules: typeof EXCLUSION_RULES;
  languages: LanguageRow[];
  archguard: ArchguardSection;
  /** Directories of tracked non-test .ts files that NO scope covers. See `uncoveredTsDirsEvaluated`. */
  uncoveredTsDirs: string[];
  /** false ⇒ `uncoveredTsDirs` is empty because nothing was evaluable, ⛔ NOT because nothing is
   *  uncovered (硬规则 3b — the two must not share one value). */
  uncoveredTsDirsEvaluated: boolean;
  /** All four are null when the file list could not be read (see `LanguageRow.trackedFiles`). */
  totals: {
    trackedFiles: number | null;
    countedFiles: number | null;
    analyzedFiles: number | null;
    notEvaluatedFiles: number | null;
  };
  /** Set only when `evaluated === false`. */
  error?: string;
  /** Set only when `evaluated === false`. */
  reason?: string;
}

export interface BuildInput {
  root: string;
  tracked: readonly string[];
  manifestFound: boolean;
  manifestPath: string;
  manifest: RawManifest | null;
  manifestError?: string;
  manifestParseFailed?: boolean;
  now?: string;
  gitError?: string;
}

/** The pure core: everything except reading git / the filesystem. Kept pure so the selftest can inject
 *  every state directly rather than through the filesystem. */
export function buildReport(input: BuildInput): Report {
  const root = path.resolve(input.root);
  const byLang = censusFiles(input.tracked);
  const tsFiles = byLang.get("ts") ?? [];

  // ── evaluated? Two independent ways to be unable to read an input. ──────────────────────────────
  const gitOk = input.gitError === undefined;
  const manifestReadable = !input.manifestParseFailed;
  const evaluated = gitOk && manifestReadable;

  // ── archguard scope surface ─────────────────────────────────────────────────────────────────────
  const emptyArchguard: ArchguardSection = {
    manifestFound: input.manifestFound,
    manifestPath: input.manifestPath,
    manifestParsed: false,
    globalScopeKey: null,
    globalScopeResolved: false,
    globalScopeSources: [],
    globalScopeCoversTsFraction: null,
    globalScopeKind: "unresolved",
    globalScopeNote: null,
    scopes: [],
  };
  let archguard = emptyArchguard;
  let uncoveredTsDirs: string[] = [];
  let uncoveredTsDirsEvaluated = false;

  if (input.manifest) {
    const mainRoot = safeMainCheckoutRoot(root);
    const scopes: ScopeRow[] = input.manifest.scopes.map((s) => {
      const sources = s.sources.map((src) => relativizeSource(src, root, mainRoot));
      return {
        key: s.key,
        label: s.label ?? null,
        sources,
        rawSources: [...s.sources],
        entityCount: s.entityCount,
        tsFiles: 0,
        // "" is the repo root: a scope anchored there contains every tracked path, so nothing can ever
        // be outside it. See the attribution comment below for why that must not be credited.
        wholeRepo: sources.includes(""),
      };
    });

    // ── Attribution runs over the NON-whole-repo scopes only ────────────────────────────────────────
    // WHY THIS EXCLUSION IS THE FIX (gap-arch-coverage-primary-scope-usurped-by-root-analyze):
    // `.archguard/query/manifest.json`'s `role:"primary"` is granted by whichever analyze runs WITHOUT
    // `sources` (it then plans a scope rooted at the project root and marks it primary). Once a root
    // scope holds that role, a later sources-given analyze — including the exact shape
    // `archguard-runner.ts` runs every round — can NEVER take it back: it contributes a scope but no
    // primary, and `selectGlobalScopeKey` then re-picks the widest parsed scope, which the root scope
    // (every file) always wins. Measured 2026-09-30 on both roots; see the task's AC2.
    // A whole-repo scope covers the tree BY CONSTRUCTION, so crediting it as coverage makes the
    // report's one substantive reading — "which tracked .ts directories does no scope reach?" —
    // structurally unable to be non-empty. That is the silent-clean the whole report exists to kill
    // (硬规则 4: a quantity that cannot be false is not a measurement; 硬规则 3b: it must not be spelled
    // like the passing value). So such a scope is reported (`wholeRepo:true` + `globalScopeNote`) and
    // NOT credited. It is a single rule applied in one place: attribution, per-scope `tsFiles`, the
    // per-language coverage fraction and the uncovered-dir list all read from `attributionScopes`.
    const attributionScopes = scopes.filter((s) => !s.wholeRepo);
    const scopeRefs = attributionScopes.map((s) => ({ key: s.key, relSources: s.sources }));

    // Per-file attribution: the most specific covering scope.
    const attribution = new Map<string, string | null>();
    for (const f of tsFiles) attribution.set(f, mostSpecificScope(dirOf(f), scopeRefs));
    for (const [f, key] of attribution) {
      if (key === null) continue;
      const row = scopes.find((s) => s.key === key);
      if (row) row.tsFiles++;
    }

    const globalKey = input.manifest.globalScopeKey;
    const globalScope = globalKey === null ? undefined : scopes.find((s) => s.key === globalKey);
    const globalScopeResolved = globalScope !== undefined;
    const globalScopeKind: GlobalScopeKind = !globalScope ? "unresolved" : globalScope.wholeRepo ? "whole-repo" : "narrow";
    // Kept LITERAL on purpose: this is what the declared global scope really covers. The degenerate
    // case is disambiguated by `globalScopeKind`/`globalScopeNote`, ⛔ not by silently reporting some
    // other scope's number here (that substitution is the thing 硬规则 3b forbids).
    const globalCovered = globalScope
      ? tsFiles.filter((f) => globalScope.sources.some((src) => dirInsideSource(dirOf(f), src))).length
      : 0;

    const uncovered = [...new Set(tsFiles.filter((f) => attribution.get(f) === null).map(dirOf))].sort();
    uncoveredTsDirs = uncovered;
    uncoveredTsDirsEvaluated = true;

    archguard = {
      manifestFound: true,
      manifestPath: input.manifestPath,
      manifestParsed: true,
      globalScopeKey: globalKey,
      globalScopeResolved,
      globalScopeSources: globalScope ? [...globalScope.sources] : [],
      globalScopeCoversTsFraction: globalScope ? (tsFiles.length === 0 ? 0 : globalCovered / tsFiles.length) : null,
      globalScopeKind,
      globalScopeNote:
        globalScopeKind === "whole-repo"
          ? `the manifest's global scope ${globalKey} is the REPOSITORY ROOT (relativized sources [""]) — it contains every tracked path BY CONSTRUCTION, so "covers everything" is a tautology rather than a coverage reading, and it is therefore reported here but NOT credited in the per-scope attribution`
          : null,
      scopes,
    };
  }

  // ── language rows ───────────────────────────────────────────────────────────────────────────────
  const countable = input.gitError === undefined;
  const languages: LanguageRow[] = LANGUAGES.map((spec) => {
    const files = byLang.get(spec.language) ?? [];
    if (!countable) {
      // No file list ⇒ no count and no analyzer attribution. A row is still emitted so the language
      // set is visible, but every value is null/unreadable rather than a zero that would read clean.
      return {
        language: spec.language,
        trackedFiles: null,
        analyzedBy: null,
        status: "NOT-EVALUATED" as const,
        reason: "git-unavailable",
        coverageFraction: null,
      };
    }
    if (spec.analyzer === null) {
      return {
        language: spec.language,
        trackedFiles: files.length,
        analyzedBy: null,
        status: "NOT-EVALUATED" as const,
        reason: "no-analyzer",
        coverageFraction: null,
      };
    }
    // spec.analyzer === "archguard" (the only analyzer today).
    if (!input.manifestFound) {
      return {
        language: spec.language,
        trackedFiles: files.length,
        analyzedBy: null,
        status: "NOT-EVALUATED" as const,
        reason: "manifest-missing",
        coverageFraction: null,
      };
    }
    if (input.manifestParseFailed) {
      return {
        language: spec.language,
        trackedFiles: files.length,
        analyzedBy: null,
        status: "NOT-EVALUATED" as const,
        reason: "manifest-unreadable",
        coverageFraction: null,
      };
    }
    // Attribution over the NON-whole-repo scopes — the same single rule as the archguard block above.
    const narrowRefs = archguard.scopes.filter((s) => !s.wholeRepo).map((s) => ({ key: s.key, relSources: s.sources }));
    const covered = files.filter((f) => (narrowRefs.length > 0 ? mostSpecificScope(dirOf(f), narrowRefs) : null) !== null).length;
    // The row's single attributed analyzer: the scope covering the most files of this language
    // (deterministic ties by key), falling back to the resolved global scope key when it covers ≥1 file.
    const counts = new Map<string, number>();
    for (const f of files) {
      const k = mostSpecificScope(dirOf(f), narrowRefs);
      if (k !== null) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const ranked = [...counts.entries()].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
    const globalCovers = archguard.globalScopeResolved
      ? files.filter((f) => archguard.globalScopeSources.some((src) => dirInsideSource(dirOf(f), src))).length
      : 0;
    const globalClause =
      archguard.globalScopeKind === "whole-repo"
        ? `; the declared GLOBAL scope ${archguard.globalScopeKey} is the repository root, so it covers every file BY CONSTRUCTION and is NOT credited as coverage`
        : archguard.globalScopeResolved
          ? `; the GLOBAL scope ${archguard.globalScopeKey} alone covers ${globalCovers}/${files.length}`
          : "";
    // ⛔ A whole-repo global scope is never named as this language's analyzer: that degenerate
    // attribution is exactly what this report exists to expose, so the row falls through to the
    // narrow-scope ranking instead of letting the root scope impersonate a real analysis.
    const analyzedBy =
      archguard.globalScopeResolved && archguard.globalScopeKind !== "whole-repo" && globalCovers > 0
        ? archguard.globalScopeKey
        : (ranked[0]?.[0] ?? null);
    const fraction = files.length === 0 ? 1 : covered / files.length;
    const reason =
      covered === files.length
        ? `fully-covered: all ${files.length} tracked non-test ${spec.language} file(s) fall inside a registered archguard scope` +
          (archguard.globalScopeResolved || archguard.globalScopeKind === "whole-repo"
            ? globalClause
            : "; the manifest declares no resolvable global scope")
        : `partial-coverage: ${covered}/${files.length} tracked non-test ${spec.language} file(s) (${(fraction * 100).toFixed(1)}%) fall inside any registered archguard scope` +
          globalClause +
          `; ${uncoveredTsDirs.length} director${uncoveredTsDirs.length === 1 ? "y" : "ies"} uncovered`;
    return {
      language: spec.language,
      trackedFiles: files.length,
      analyzedBy,
      status: "analyzed" as const,
      reason,
      coverageFraction: fraction,
      analyzedByScopeKeys: ranked.map(([k]) => k),
    };
  });

  const countedFiles = countable ? [...byLang.values()].reduce((a, b) => a + b.length, 0) : null;
  const analyzedFiles = countable
    ? languages.filter((l) => l.status === "analyzed").reduce((a, l) => a + (l.trackedFiles ?? 0), 0)
    : null;
  const notEvaluatedFiles = countable ? countedFiles! - analyzedFiles! : null;

  const report: Report = {
    evaluated,
    generatedAt: input.now ?? new Date().toISOString(),
    root,
    runner: "arch-coverage-report.ts",
    exclusionRules: EXCLUSION_RULES,
    languages,
    archguard,
    uncoveredTsDirs,
    uncoveredTsDirsEvaluated,
    totals: {
      trackedFiles: countable ? input.tracked.length : null,
      countedFiles,
      analyzedFiles,
      notEvaluatedFiles,
    },
  };
  if (!evaluated) {
    report.reason = input.gitError !== undefined ? "not-a-git-worktree" : "manifest-unreadable";
    report.error =
      input.gitError !== undefined
        ? `git ls-files failed in ${root}: ${input.gitError.trim().split("\n")[0] ?? ""}`
        : `archguard manifest at ${input.manifestPath} could not be parsed: ${input.manifestError ?? "unknown"}`;
  }
  return report;
}

/** mainCheckoutRoot never throws, but a broken `git` could still surprise us; a report must not die
 *  because an optional relativization aid failed. */
function safeMainCheckoutRoot(startDir: string): string {
  try {
    return mainCheckoutRoot(startDir);
  } catch {
    return "";
  }
}

// ── The impure driver ───────────────────────────────────────────────────────────────────────────────
export interface RunOptions {
  root: string;
  manifestPath?: string;
  now?: string;
}

export interface RunResult {
  report: Report;
  exitCode: number;
}

export function runReport(opts: RunOptions): RunResult {
  const root = path.resolve(opts.root);
  const manifestPath = opts.manifestPath ? path.resolve(opts.manifestPath) : path.join(root, DEFAULT_MANIFEST_REL);

  const listed = listTrackedFiles(root);
  const manifestFound = fs.existsSync(manifestPath);

  let manifest: RawManifest | null = null;
  let manifestError: string | undefined;
  let manifestParseFailed = false;
  if (manifestFound) {
    const parsed = parseManifestText(readFileSafe(manifestPath));
    if (parsed.ok) manifest = parsed.manifest;
    else {
      manifestParseFailed = true;
      manifestError = parsed.reason;
    }
  }

  const report = buildReport({
    root,
    tracked: listed.files,
    manifestFound,
    manifestPath,
    manifest,
    manifestError,
    manifestParseFailed,
    gitError: listed.ok ? undefined : (listed.error ?? "unknown git failure"),
    now: opts.now,
  });

  return { report, exitCode: report.evaluated ? EXIT_OK : EXIT_NOT_EVALUATED };
}

// ── Baseline carrier (history) ──────────────────────────────────────────────────────────────────────
/** One language's reading, flattened for the carrier. `trackedFiles: null` is PRESERVED (an
 *  unreadable count must not become 0 in the history either — 硬规则 3b). */
export interface CoverageHistoryLanguage {
  language: string;
  trackedFiles: number | null;
  status: LanguageRow["status"];
  analyzedBy: string | null;
  reason: string | null;
  coverageFraction: number | null;
}

/** The compact per-run baseline line. It answers, at a past point in time, the questions the report
 *  answers now: per-language coverage, which languages have NO analyzer at all, and which `.ts`
 *  directories no registered scope reaches. Every value is copied from the report — the builder adds
 *  NO new judgment (one interpretation of the readings stays the report's own). */
export interface CoverageHistoryRecord {
  ts: string;
  runner: string;
  root: string;
  evaluated: boolean;
  languages: CoverageHistoryLanguage[];
  /** Every language whose status is NOT-EVALUATED, whatever the reason. */
  notEvaluatedLanguages: string[];
  /** The subset with NO analyzer at all (`reason:"no-analyzer"` — mjs/js/sh/py today). AC2's
   *  "非零" reading is taken on THIS list, not on the aggregate: the aggregate is also non-zero when
   *  the manifest is merely missing, which would let a never-analyzed language hide behind a
   *  configuration problem. */
  noAnalyzerLanguages: string[];
  /** AC2 — the count a reader can threshold/query without re-deriving the array's length. */
  notEvaluatedLanguageCount: number;
  noAnalyzerLanguageCount: number;
  totals: Report["totals"];
  /** Directory-level reading: tracked non-test `.ts` directories that NO credited scope reaches. */
  uncoveredTsDirs: string[];
  uncoveredTsDirsEvaluated: boolean;
  globalScopeKey: string | null;
  globalScopeKind: GlobalScopeKind;
  /** Present only when `evaluated === false` (the report itself could not be trusted). */
  error?: string;
  reason?: string;
}

/** Pure projection of a report onto the carrier's line shape. */
export function buildHistoryRecord(report: Report, now?: string): CoverageHistoryRecord {
  const languages: CoverageHistoryLanguage[] = report.languages.map((l) => ({
    language: l.language,
    trackedFiles: l.trackedFiles,
    status: l.status,
    analyzedBy: l.analyzedBy,
    reason: l.reason ?? null,
    coverageFraction: l.coverageFraction ?? null,
  }));
  const notEvaluatedLanguages = languages.filter((l) => l.status === "NOT-EVALUATED").map((l) => l.language);
  const noAnalyzerLanguages = languages.filter((l) => l.reason === "no-analyzer").map((l) => l.language);
  const record: CoverageHistoryRecord = {
    ts: now ?? report.generatedAt,
    runner: report.runner,
    root: report.root,
    evaluated: report.evaluated,
    languages,
    notEvaluatedLanguages,
    noAnalyzerLanguages,
    notEvaluatedLanguageCount: notEvaluatedLanguages.length,
    noAnalyzerLanguageCount: noAnalyzerLanguages.length,
    totals: report.totals,
    uncoveredTsDirs: [...report.uncoveredTsDirs],
    uncoveredTsDirsEvaluated: report.uncoveredTsDirsEvaluated,
    globalScopeKey: report.archguard.globalScopeKey,
    globalScopeKind: report.archguard.globalScopeKind,
  };
  if (report.error !== undefined) record.error = report.error;
  if (report.reason !== undefined) record.reason = report.reason;
  return record;
}

export interface AppendHistoryResult {
  ok: boolean;
  path: string;
  error: string | null;
}

/** Append ONE baseline line to the history carrier. Creates `<root>/.quay/` if needed.
 *
 *  ⛔ Never silently swallows a write failure: the caller (the routine / the CLI) must be able to
 *  distinguish "a baseline was recorded" from "the report ran but nothing persisted" (硬规则 3b).
 *  `historyPath` is the test/alternate-carrier seam; the default is `<root>/.quay/…`.
 *  Appending is the only write this script performs — the report itself stays read-only. */
export function appendHistoryRecord(
  root: string,
  report: Report,
  opts: { historyPath?: string; now?: string } = {},
): AppendHistoryResult {
  const historyPath = opts.historyPath
    ? path.resolve(opts.historyPath)
    : path.join(path.resolve(root), DEFAULT_HISTORY_REL);
  try {
    fs.mkdirSync(path.dirname(historyPath), { recursive: true });
    fs.appendFileSync(historyPath, JSON.stringify(buildHistoryRecord(report, opts.now)) + "\n", "utf8");
    return { ok: true, path: historyPath, error: null };
  } catch (e: any) {
    return { ok: false, path: historyPath, error: String(e?.message ?? e) };
  }
}

// ── Human-readable rendering ────────────────────────────────────────────────────────────────────────
/** A relativized source list, with `""` (the repo root) spelled out — an empty cell would read as
 *  "no sources" rather than "the whole repository", and those are opposite claims. */
function renderSources(sources: readonly string[]): string {
  return sources.map((s) => (s === "" ? "(repo root)" : s)).join(", ");
}

export function renderHuman(report: Report): string {
  const lines: string[] = [];
  lines.push(`arch-coverage-report — ${report.root}`);
  lines.push(`evaluated: ${report.evaluated}${report.reason ? `  (reason: ${report.reason})` : ""}`);
  // ── The headline coverage reading, BEFORE the detail table ────────────────────────────────────
  // "How much is NOT evaluated" is the report's answer to the question it exists for, so it must be
  // readable without scanning five rows. The three quantities never collapse: language rows and the
  // uncovered-directory list carry their own "NOT EVALUATED" state when the input was unreadable.
  const notEval = report.languages.filter((l) => l.status === "NOT-EVALUATED");
  const noAnalyzer = report.languages.filter((l) => l.reason === "no-analyzer");
  lines.push(
    `NOT-EVALUATED: ${notEval.length}/${report.languages.length} language(s)` +
      (notEval.length > 0 ? ` [${notEval.map((l) => l.language).join(", ")}]` : "") +
      ` · no analyzer at all: ${noAnalyzer.length}` +
      (noAnalyzer.length > 0 ? ` [${noAnalyzer.map((l) => l.language).join(", ")}]` : "") +
      ` · uncovered .ts dirs: ${report.uncoveredTsDirsEvaluated ? report.uncoveredTsDirs.length : "NOT EVALUATED"}`,
  );
  lines.push("");
  lines.push("language   tracked  status         analyzedBy  reason");
  for (const l of report.languages) {
    lines.push(
      `${l.language.padEnd(10)} ${(l.trackedFiles === null ? "-" : String(l.trackedFiles)).padStart(7)}  ${l.status.padEnd(13)}  ${(l.analyzedBy ?? "-").padEnd(10)}  ${l.reason ?? ""}`,
    );
  }
  lines.push("");
  const a = report.archguard;
  lines.push(`archguard manifest: ${a.manifestFound ? a.manifestPath : "NOT FOUND"}`);
  lines.push(`  global scope key:  ${a.globalScopeKey ?? "-"}  resolved=${a.globalScopeResolved}  kind=${a.globalScopeKind}`);
  lines.push(`  global sources:    ${a.globalScopeSources.length > 0 ? renderSources(a.globalScopeSources) : "-"}`);
  lines.push(
    `  global covers ts:  ${a.globalScopeCoversTsFraction === null ? "not evaluable" : `${(a.globalScopeCoversTsFraction * 100).toFixed(1)}%`}`,
  );
  if (a.globalScopeNote !== null) lines.push(`  ⚠️  global scope note: ${a.globalScopeNote}`);
  lines.push(`  scopes (${a.scopes.length}):`);
  for (const s of a.scopes) {
    lines.push(
      `    ${s.key}  entities=${String(s.entityCount).padStart(6)}  tsFiles=${String(s.tsFiles).padStart(4)}  ${
        s.wholeRepo ? "[WHOLE-REPO — not credited] " : ""
      }${renderSources(s.sources)}`,
    );
  }
  lines.push("");
  lines.push(
    `uncovered .ts dirs (${report.uncoveredTsDirsEvaluated ? report.uncoveredTsDirs.length : "NOT EVALUATED"}): ${
      report.uncoveredTsDirsEvaluated ? (report.uncoveredTsDirs.length > 0 ? report.uncoveredTsDirs.join(", ") : "(none)") : "-"
    }`,
  );
  lines.push(
    `totals: tracked=${report.totals.trackedFiles} counted=${report.totals.countedFiles} analyzed=${report.totals.analyzedFiles} notEvaluated=${report.totals.notEvaluatedFiles}`,
  );
  if (!report.evaluated) lines.push(`ERROR: ${report.error}`);
  return lines.join("\n");
}

// ── selftest ────────────────────────────────────────────────────────────────────────────────────────
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "arch-coverage-report fixture",
  GIT_AUTHOR_EMAIL: "arch-coverage-report@example.invalid",
  GIT_COMMITTER_NAME: "arch-coverage-report fixture",
  GIT_COMMITTER_EMAIL: "arch-coverage-report@example.invalid",
};

function gitFixtureInit(dir: string): void {
  execFileSync("git", ["-C", dir, "init", "-q"], { env: GIT_ENV, stdio: "ignore" });
}
function gitFixtureCommitAll(dir: string): void {
  execFileSync("git", ["-C", dir, "add", "-A"], { env: GIT_ENV, stdio: "ignore" });
  execFileSync("git", ["-C", dir, "commit", "-q", "-m", "fixture"], { env: GIT_ENV, stdio: "ignore" });
}
function writeFixture(dir: string, rel: string, body = "// fixture\n"): void {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
}

/**
 * The injected-case harness for `--selftest`. Every case injects a state and asserts the DISTINGUISHING
 * value — most importantly that the "cannot judge" states never collapse into the "judged clean" one.
 * Returns true when every case passed.
 */
export function selftest(): boolean {
  const st = createSelftest({ flavor: "cases" });
  const check = st.check;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "arch-coverage-selftest-"));

  // ── Fixture A: a real git repo carrying ts in two dirs, an mjs, and NO .sh at all. ───────────────
  const repo = path.join(tmp, "repo");
  fs.mkdirSync(repo, { recursive: true });
  writeFixture(repo, "packages/quay/src/a.ts");
  writeFixture(repo, "packages/quay/src/b.ts");
  writeFixture(repo, "plugin/scripts/c.ts");
  writeFixture(repo, "src/x.mjs");
  writeFixture(repo, "README.md");
  gitFixtureInit(repo);
  gitFixtureCommitAll(repo);

  const partialManifest = JSON.stringify({
    version: "1.0",
    globalScopeKey: "SCOPE_GLOBAL",
    scopes: [
      { key: "SCOPE_GLOBAL", label: "src (typescript)", sources: [path.join(repo, "packages/quay/src")], entityCount: 2 },
    ],
  });
  const manifestPath = path.join(tmp, "manifest.json");
  const badManifestPath = path.join(tmp, "manifest-bad.json");

  // case 1 — manifest missing ⇒ the ts row is NOT-EVALUATED with reason manifest-missing, NOT analyzed.
  {
    const r = runReport({ root: repo, manifestPath, now: "T" });
    const ts = r.report.languages.find((l) => l.language === "ts")!;
    check(
      "manifest-missing-ts-is-not-evaluated",
      ts.status === "NOT-EVALUATED" && ts.reason === "manifest-missing" && ts.analyzedBy === null,
      `status=${ts.status} reason=${ts.reason} analyzedBy=${ts.analyzedBy}`,
    );
    check("manifest-missing-still-evaluated-and-exit-0", r.report.evaluated === true && r.exitCode === 0, `evaluated=${r.report.evaluated} exit=${r.exitCode}`);
  }

  // case 2 — a manifest whose only scope is packages/quay/src, while plugin/scripts/*.ts exists
  //          ⇒ uncoveredTsDirs names plugin/scripts.
  {
    fs.writeFileSync(manifestPath, partialManifest);
    const r = runReport({ root: repo, manifestPath, now: "T" });
    const ts = r.report.languages.find((l) => l.language === "ts")!;
    check(
      "scope-covers-only-quay-src-leaves-plugin-scripts-uncovered",
      r.report.uncoveredTsDirs.includes("plugin/scripts") && r.report.uncoveredTsDirsEvaluated === true,
      `uncoveredTsDirs=${JSON.stringify(r.report.uncoveredTsDirs)}`,
    );
    check(
      "partial-coverage-ts-row-analyzed-with-reason",
      ts.status === "analyzed" && ts.analyzedBy === "SCOPE_GLOBAL" && (ts.coverageFraction ?? 1) < 1 && /partial-coverage/.test(ts.reason ?? ""),
      `status=${ts.status} analyzedBy=${ts.analyzedBy} frac=${ts.coverageFraction}`,
    );
    check(
      "partial-coverage-drops-out-of-uncovered-when-scope-widened",
      (() => {
        // Widening to a BROADER BUT STILL NARROW scope is a real widening: `packages/` now covers
        // packages/quay/src, so that directory leaves the uncovered list (plugin/scripts remains).
        const wide = JSON.stringify({
          version: "1.0",
          globalScopeKey: "SCOPE_GLOBAL",
          scopes: [
            { key: "SCOPE_GLOBAL", label: "packages", sources: [path.join(repo, "packages")], entityCount: 2 },
          ],
        });
        const widePath = path.join(tmp, "manifest-wide.json");
        fs.writeFileSync(widePath, wide);
        const rr = runReport({ root: repo, manifestPath: widePath, now: "T" });
        return (
          rr.report.uncoveredTsDirsEvaluated === true &&
          !rr.report.uncoveredTsDirs.includes("packages/quay/src") &&
          rr.report.uncoveredTsDirs.includes("plugin/scripts")
        );
      })(),
      "widening to packages/ must drop packages/quay/src but keep plugin/scripts uncovered",
    );

    // case 2b — widening all the way to the REPO ROOT is NOT a widening (gap-arch-coverage-primary-
    //           scope-usurped-by-root-analyze). A scope anchored at the repo root contains every tracked
    //           path BY CONSTRUCTION, so "it covers everything" is a tautology (硬规则 4) rather than a
    //           reading — crediting it is how a stray no-sources `archguard_analyze` (which takes the
    //           manifest's `role:"primary"` and can never be displaced by a later sources-given one)
    //           silently turned this report's "nothing is uncovered" into the truth-shaped value the
    //           report exists to prevent. The scope must still be REPORTED (classified + noted), and it
    //           must not be credited: the uncovered list stays exactly as it was.
    {
      const whole = JSON.stringify({
        version: "1.0",
        globalScopeKey: "SCOPE_ROOT",
        scopes: [{ key: "SCOPE_ROOT", label: "all", sources: [repo], entityCount: 3 }],
      });
      const wholePath = path.join(tmp, "manifest-whole-repo.json");
      fs.writeFileSync(wholePath, whole);
      const r2 = runReport({ root: repo, manifestPath: wholePath, now: "T" });
      const a = r2.report.archguard;
      check(
        "whole-repo-global-scope-is-classified-not-silently-narrow",
        a.globalScopeKind === "whole-repo" && a.globalScopeResolved === true && a.globalScopeNote !== null,
        `kind=${a.globalScopeKind} resolved=${a.globalScopeResolved} note=${a.globalScopeNote === null ? "null" : "set"}`,
      );
      check(
        "whole-repo-scope-is-not-credited-as-coverage",
        r2.report.uncoveredTsDirsEvaluated === true &&
          r2.report.uncoveredTsDirs.length === 2 &&
          r2.report.uncoveredTsDirs.includes("packages/quay/src") &&
          r2.report.uncoveredTsDirs.includes("plugin/scripts") &&
          r2.report.archguard.scopes.every((s) => (s.wholeRepo ? s.tsFiles === 0 : true)),
        `uncoveredTsDirs=${JSON.stringify(r2.report.uncoveredTsDirs)} tsFiles=${JSON.stringify(r2.report.archguard.scopes.map((s) => [s.key, s.tsFiles, s.wholeRepo]))}`,
      );
    }
  }

  // case 3 — a repo with no .sh at all ⇒ the sh row is PRESENT with trackedFiles 0 (not absent).
  {
    const sh = (() => {
      const r = runReport({ root: repo, manifestPath, now: "T" });
      return r.report.languages.find((l) => l.language === "sh");
    })();
    check(
      "no-sh-files-yields-a-zero-row-not-a-missing-row",
      sh !== undefined && sh.trackedFiles === 0,
      `shRow=${JSON.stringify(sh)}`,
    );
  }

  // case 4 — an .mjs exists ⇒ its row is NOT-EVALUATED with reason no-analyzer, and trackedFiles > 0.
  {
    const r = runReport({ root: repo, manifestPath, now: "T" });
    const mjs = r.report.languages.find((l) => l.language === "mjs")!;
    check(
      "mjs-present-is-not-evaluated-no-analyzer",
      mjs.status === "NOT-EVALUATED" && mjs.reason === "no-analyzer" && mjs.trackedFiles > 0 && mjs.analyzedBy === null,
      `trackedFiles=${mjs.trackedFiles} status=${mjs.status} reason=${mjs.reason}`,
    );
  }

  // case 5 — a manifest that is BAD JSON ⇒ evaluated:false and exit 2 (NOT 0, NOT 3, NOT a silent 0-file
  //          reading of the scopes).
  {
    fs.writeFileSync(badManifestPath, "{ this is not json");
    const r = runReport({ root: repo, manifestPath: badManifestPath, now: "T" });
    const ts = r.report.languages.find((l) => l.language === "ts")!;
    check(
      "bad-json-manifest-is-not-evaluated-with-exit-2",
      r.report.evaluated === false && r.exitCode === 2 && r.report.reason === "manifest-unreadable",
      `evaluated=${r.report.evaluated} exit=${r.exitCode} reason=${r.report.reason}`,
    );
    check(
      "bad-json-manifest-does-not-look-like-an-empty-scope-list",
      ts.status === "NOT-EVALUATED" && ts.reason === "manifest-unreadable" && r.report.uncoveredTsDirsEvaluated === false,
      `tsReason=${ts.reason} uncoveredEvaluated=${r.report.uncoveredTsDirsEvaluated}`,
    );
  }

  // case 6 — a directory that is not a git worktree ⇒ exit 2.
  {
    const nonGit = path.join(tmp, "not-git");
    fs.mkdirSync(nonGit, { recursive: true });
    writeFixture(nonGit, "packages/quay/src/a.ts");
    const r = runReport({ root: nonGit, manifestPath, now: "T" });
    check(
      "non-git-directory-is-not-evaluated-with-exit-2",
      r.report.evaluated === false && r.exitCode === 2 && r.report.reason === "not-a-git-worktree",
      `evaluated=${r.report.evaluated} exit=${r.exitCode} reason=${r.report.reason}`,
    );
    // The rows must not read as "zero files of every language" — an uncountable row carries null.
    check(
      "non-git-directory-rows-are-null-not-zero",
      r.report.languages.length === LANGUAGES.length &&
        r.report.languages.every((l) => l.trackedFiles === null && l.status === "NOT-EVALUATED" && l.reason === "git-unavailable") &&
        r.report.totals.countedFiles === null,
      `rows=${JSON.stringify(r.report.languages.map((l) => [l.language, l.trackedFiles]))}`,
    );
  }

  // case 7 — the count caliber: an excluded-named path does not enter the census, and a
  //          segment-substring false positive (`sync-vendor.sh`) does NOT get excluded.
  {
    check(
      "exclusion-caliber-is-segment-based-not-substring",
      isExcluded("plugin/scripts/sync-vendor.sh") === false &&
        isExcluded("plugin/scripts/checker-mutation-cases/x.sh") === true &&
        isExcluded("a/b/node_modules/c.ts") === true &&
        isExcluded("packages/quay/src/a.test.ts") === true &&
        isExcluded("archive/old/plugin/scripts/y.sh") === true &&
        isExcluded("plugin/test/delivery.sh") === false &&
        isExcluded("test/e2e.sh") === false,
      "sync-vendor.sh must survive a `vendor` segment rule; test/ dirs are retained by the AC2 caliber",
    );
  }

  // case 8 — a source given as an ABSOLUTE path under a DIFFERENT root (the worktree case) is still
  //          relativized to a repo-relative path, so coverage is not falsely reported as zero.
  {
    check(
      "absolute-foreign-root-source-is-relativized",
      relativizeSource("/somewhere/else/packages/quay/src", repo, "/somewhere/else") === "packages/quay/src",
      `got=${relativizeSource("/somewhere/else/packages/quay/src", repo, "/somewhere/else")}`,
    );
    check(
      "relativized-source-is-a-repo-relative-path",
      (() => {
        const m = JSON.parse(partialManifest);
        const r = runReport({ root: repo, manifestPath, now: "T" });
        void m;
        return r.report.archguard.globalScopeSources.length === 1 && r.report.archguard.globalScopeSources[0] === "packages/quay/src";
      })(),
      JSON.stringify(runReport({ root: repo, manifestPath, now: "T" }).report.archguard.globalScopeSources),
    );
  }

  // case 9 — the global-scope fraction is a real reading: a partial global scope gives < 1, and an
  //          unresolvable globalScopeKey gives null (⛔ never 0, which would read as "covers nothing").
  {
    const r = runReport({ root: repo, manifestPath, now: "T" });
    const unresolved = (() => {
      const p = path.join(tmp, "manifest-no-global.json");
      fs.writeFileSync(p, JSON.stringify({ version: "1.0", globalScopeKey: "NOPE", scopes: [{ key: "K", sources: [repo], entityCount: 1 }] }));
      return runReport({ root: repo, manifestPath: p, now: "T" }).report.archguard;
    })();
    check(
      "global-scope-fraction-is-less-than-one-and-null-when-unresolvable",
      (r.report.archguard.globalScopeCoversTsFraction ?? 1) < 1 &&
        r.report.archguard.globalScopeResolved === true &&
        unresolved.globalScopeCoversTsFraction === null &&
        unresolved.globalScopeResolved === false,
      `partial=${r.report.archguard.globalScopeCoversTsFraction} unresolved=${unresolved.globalScopeCoversTsFraction}`,
    );
  }

  // case 10 — the report is REPORT-ONLY: an all-unevaluated-language report still exits 0.
  {
    const r = runReport({ root: repo, manifestPath, now: "T" });
    const anyNotEvaluated = r.report.languages.some((l) => l.status === "NOT-EVALUATED");
    check(
      "report-only-unevaluated-language-still-exits-0",
      anyNotEvaluated && r.exitCode === 0,
      `anyNotEvaluated=${anyNotEvaluated} exit=${r.exitCode}`,
    );
  }

  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch {
    /* fixture cleanup is best-effort */
  }
  return st.report();
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────
const USAGE = `arch-coverage-report.ts — who analyzed which language, and how much of it
usage: arch-coverage-report.ts [<root>] [--json] [--archguard-manifest <path>]
                               [--record-history] [--history-path <p>] [--selftest]
  exit 0 = report produced (⚠️ NOT "everything is evaluated" — read the rows)
  exit 1 = a --selftest case failed | 2 = NOT EVALUATED (manifest unparseable / git unavailable)
  exit 3 = usage | 4 = report produced but --record-history could not write the carrier`;

function main(): number {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) helpExit(USAGE);
  if (argv.includes("--selftest")) return selftest() ? EXIT_OK : EXIT_SELFTEST_FAILED;

  let root: string | undefined;
  let manifestPath: string | undefined;
  let historyPath: string | undefined;
  let recordHistory = false;
  const json = argv.includes("--json");
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--json") continue;
    if (a === "--record-history") {
      recordHistory = true;
      continue;
    }
    if (a === "--archguard-manifest") {
      manifestPath = argv[++i];
      if (manifestPath === undefined) {
        process.stderr.write("arch-coverage-report: --archguard-manifest requires a path\n");
        return EXIT_USAGE;
      }
      continue;
    }
    if (a === "--history-path") {
      historyPath = argv[++i];
      if (historyPath === undefined) {
        process.stderr.write("arch-coverage-report: --history-path requires a path\n");
        return EXIT_USAGE;
      }
      recordHistory = true;
      continue;
    }
    if (a.startsWith("--")) {
      process.stderr.write(`arch-coverage-report: unknown flag ${a}\n${USAGE}\n`);
      return EXIT_USAGE;
    }
    if (root !== undefined) {
      process.stderr.write(`arch-coverage-report: unexpected extra argument ${a}\n${USAGE}\n`);
      return EXIT_USAGE;
    }
    root = a;
  }

  const resolvedRoot = root ?? findRepoRoot();
  const { report, exitCode } = runReport({ root: resolvedRoot, manifestPath });
  process.stdout.write(json ? JSON.stringify(report, null, 2) + "\n" : renderHuman(report) + "\n");
  // The report's own exit code is decided FIRST (it describes the readings). A failed baseline write
  // is reported through its OWN code (4), never folded into 0 or 2 — see the header contract.
  if (recordHistory) {
    const appended = appendHistoryRecord(resolvedRoot, report, historyPath ? { historyPath } : {});
    if (!appended.ok) {
      process.stderr.write(`arch-coverage-report: history carrier not writable at ${appended.path} — ${appended.error}\n`);
      return EXIT_HISTORY_WRITE_FAILED;
    }
    process.stderr.write(`arch-coverage-report: baseline appended to ${appended.path}\n`);
  }
  return exitCode;
}

if (isDirectEntry(import.meta, process.argv[1], "arch-coverage-report")) {
  // ⛔ Same defect class as sh-census-check (gap-ac305-…-pipe-exit-truncation, 硬规则 5b): a piped
  // stdout is written asynchronously, so `process.exit(main())` drops everything past the first
  // completed write chunk (measured 2026-12-11: 11,064 B to a file vs 8,192 B through a pipe on the
  // real repo; 159,940 B vs 8,192 B on a 500-scope manifest fixture). `process.exitCode` lets the
  // event loop drain, and keeps the report's own codes verbatim (0 / 2 / 4 — see the header contract).
  process.exitCode = main();
}

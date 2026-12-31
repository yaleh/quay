// @test-group engine
// gate-script-base-adoption.test.mjs — the hand-rolled CLI token loops in plugin/scripts now route
// through gate-script-base.ts's `parseArgs`.
//
// HISTORY (two findings, one ratchet): a semantic-dedup-scan pass (runId
// `semantic-dedup-scan-1791908616513`, findingId `parse-args-adoption-split`) counted the family as
// eight adopters PLUS six hand-rolled loops owning four mutually incompatible error models; this file
// was written for those six. A LATER pass (runId `semantic-dedup-scan-1792752400273`, findingId
// `parseargs-seven-forked-loops`) measured SIXTEEN definitions delegating and SEVEN still hand-rolling
// — the residual set (`ac69-slot-queue-gap-check` / `defect-latency-pair` / `loadbearing-test-gate` /
// `outer-anchor-check` / `peer-identity-probe` / `slice-readings` / `suite-lpt-order`) — and that set
// is converged here. Measured on this tree after the migration: 22 module-level `parseArgs`
// declarations, 21 of them adapters that CALL the shared parser, 1 (gate-script-base.ts itself) the
// canonical export, 0 hand-rolled token loops.
//
// WHAT THIS FILE PINS — the ADOPTION, not the parser. The shared parser's own spec keys are pinned by
// gate-script-base.test.mjs / -arg-modes.test.mjs / -help-mode.test.mjs; each carrier's END-TO-END CLI
// behavior is pinned by its own test file, which this migration leaves passing unchanged. What no
// existing test can see is the property that CLOSES the findings: that no carrier keeps a private
// token loop. That is the reading here — and it is FAMILY-WIDE (`no module-level parseArgs outside the
// base may skip delegation`), so a NEW hand-rolled parser cannot be added without reddening it.
//
// A SECOND PROPERTY joined this ratchet (finding `parse-args-default-accept`, runId
// `semantic-dedup-scan-1796348300198`): every spec must DECLARE its unknown-arg mode. Six adapters
// omitted `unknown` and silently inherited `"accept"` — the mode where a typo'd `--flag VALUE` is
// stored as an undeclared flag AND eats VALUE — so the caller ran with a default it never chose.
// They now declare `unknown: "reject"`; the family-wide scan at the bottom keeps a new spec from
// re-inheriting the default.
//
// A THIRD PROPERTY (finding `literal-checker-main-pairs`, runId `semantic-dedup-scan-1796485979137`):
// the literal checkers' `main()` bodies were identical glue around a name/help/render triple, and
// that glue now lives in `runCheckerCli` / `runReportCli` (gate-script-base.ts). Their delegation is
// therefore ONE HOP (the template calls `baseParseArgs`, the carrier calls the template) — the
// `templated` arm below reads that form, instead of forcing the spec back into each file to satisfy a
// predicate about where a string sits. The property is unchanged: these modules parse through the
// shared parser, and none of them keeps a spec or a token loop of its own.
//
// A FOURTH PROPERTY (finding `routine-cli-main-triplicate`, runId
// `semantic-dedup-scan-1797766620698`): the three `*-routine.ts` round carriers shared a
// byte-identical `main()` — the `--root` / `--json` / `--no-run` spec, the cwd fallback, the
// assemble-then-section fallback, the JSON-vs-line output and the 0/1/3 exit map — and that glue now
// lives in `runRoutineRoundCli` (gate-script-base.ts). The family-wide scan at the bottom reds a
// FOURTH private `--no-run` spec, with the removed shape as its negative control.
//
// ⛔ WHY THE NEGATIVE HALF MATTERS (硬规则 2 / 3b): "the shared parser is called" is trivially true of
// a file that calls it AND still keeps its own loop for some flags — a reading that only ever says
// "delegated" is an echo, not a measurement. So the predicate is TWO-sided and BOTH directions are
// exercised on fixtures below: a source that hand-rolls a loop must read `handrolled: true`, and one
// that delegates must read `handrolled: false`. Neither arm is asserted only against the real files,
// because a predicate that cannot take a false value proves nothing about them.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Comment masking for the spec-key scan. `codeOnlyText` is length-preserving AND now
// line-preserving (maskComments never masks a line terminator), but the reported line is still read
// from the RAW `source` via `lineOf` — the checker must not depend on a mask's semantics to report a
// line number (gap-adoption-checker-named-spec-unevaluatable: before the fix the same hit was
// reported 13 lines early because block-comment newlines were blanked). The lossy
// `stripCommentsAndLiterals` is deliberately NOT used — it renumbers the source it judges.
import { codeOnlyText, lineOf } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(__dirname, "..", "scripts");
/** The repo root — the Core-side arm of the `parseCli` family lives under `packages/`, not `plugin/`. */
const REPO_ROOT = path.resolve(__dirname, "..", "..");

/** The canonical owner of the parser — the ONE file allowed to implement it. */
const BASE = "gate-script-base.ts";

/** Every module-level `parseArgs` that must delegate: the six from the first finding plus the seven
 *  residuals named by `parseargs-seven-forked-loops`. Kept as an explicit list (in addition to the
 *  family-wide scan below) so a carrier that LOSES its adapter is named by the failing test rather
 *  than only enumerated by a count. */
const CARRIERS = [
  // finding `parse-args-adoption-split` (runId semantic-dedup-scan-1791908616513)
  "accounting-emit.ts",
  "discovery-path-classify.ts",
  "guard-lineage-check.ts",
  "instrument-decay-check.ts",
  "outer-cron-registry.ts",
  "phase-declare.ts",
  // finding `parseargs-seven-forked-loops` (runId semantic-dedup-scan-1792752400273)
  "ac69-slot-queue-gap-check.ts",
  "defect-latency-pair.ts",
  "loadbearing-test-gate.ts",
  "outer-anchor-check.ts",
  "peer-identity-probe.ts",
  "slice-readings.ts",
  "suite-lpt-order.ts",
  // finding `check-main-root-json-argv-loop` (runId semantic-dedup-scan-1794036444725) — five checkers
  // that ALREADY imported this base kept a byte-identical private `--root` / `--root=` / `--json`
  // token loop (two of them widened with extra flags). Same property, same ratchet: a private loop
  // that reappears in any of them reds here without anyone remembering to look.
  "serve-binding-literal-check.ts",
  "worktree-namespace-literal-check.ts",
  "registry-path-literal-check.ts",
  "freshness-producer-coverage-check.ts",
  "probe-fallback-path-check.ts",
  // finding `literal-checker-main-pairs` (runId semantic-dedup-scan-1796485979137) — the two
  // three-state checkers whose `main()` used `flagValue`/`argv.includes` and now call the shared
  // template `runCheckerCli` instead (the three report-shaped members above call `runReportCli`).
  // Same property, one hop: they parse through gate-script-base.ts, with no spec of their own.
  "kernel-sibling-resolution-check.ts",
  "target-identity-literal-check.ts",
];

// A hand-rolled CLI parser is recognized STRUCTURALLY — by comparing a token against a `--`-prefixed
// FLAG literal (`a === "--json"` / `case "--root"` / `v.startsWith("--")`) — NOT by a function name
// or a loop spelling, both of which are trivia a legitimate refactor may change.
//
// The `startsWith` arm requires the literal to be EXACTLY `"--"`: a wider `startsWith("--` would also
// match a diff parser's `raw.startsWith("--- ")` / `startsWith("diff --git ")` (defect-latency-pair's
// `git show` reader), which has nothing to do with argv. That false positive was measured, not
// imagined — it is pinned as a negative control below.
const HANDROLLED_TOKEN_COMPARISON =
  /(?:(?:===|!==|==|!=)\s*\(?\s*["']--|case\s+["']--|startsWith\(\s*["']--["'])/;
/** Delegation to the ONE canonical parser: a CALL, not merely an import (`import` alone is inert). */
const DELEGATED_CALL = /\bbaseParseArgs\s*\(/;
/** Delegation THROUGH the shared CLI template (`runCheckerCli` / `runReportCli`, finding
 *  `literal-checker-main-pairs`): those callers no longer construct a spec themselves, so the parser
 *  call is one hop away — inside gate-script-base.ts, where the template lives. Same property
 *  ("this module parses through the shared parser"), one fewer copy of the spec. */
const TEMPLATE_CALL = /\brun(?:Checker|Report)Cli\s*\(/;
/** Delegation THROUGH the shared PROBE prelude (`parseProbeArgs`, task
 *  gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5): the five host probes keep their own
 *  flag tables but no longer hand-copy the help / usage-error / --timeout prelude, so their
 *  `parseArgs` parses through `probe-args-prelude.ts` → `gate-script-base.parseArgs`. Same property
 *  as TEMPLATE_CALL (one more hop), and NOT a relaxation: a module that writes its own prelude or
 *  token loop still carries neither call and still reds. */
const PRELUDE_CALL = /\bparseProbeArgs\s*\(/;
/** The module must take its parser from the shared base (the import SPECIFIER only — the binding list
 *  is left free so a rename inside the braces does not red this). */
const SHARED_IMPORT = /from\s*["']\.\/gate-script-base\.ts["']/;
/** A module-level parser declaration — `function parseArgs(...)` or `const parseArgs = (...)`. */
const PARSER_DECLARATION = /^(?:export\s+)?(?:function|const|let|var)\s+parseArgs\b/m;
/** The SAME predicate for the `parseCli` family (finding `parsecli-nine-divergent`): the nine
 *  carriers that hand-rolled a CLI scanner under that name. Kept as its own literal so a rename in
 *  one family cannot silently widen the other. */
const PARSE_CLI_DECLARATION = /^(?:export\s+)?(?:function|const|let|var)\s+parseCli\b/m;
/** The Core-side delegation arm: `parseFlags` (whose ONE definition is the zero-import kernel leaf
 *  `kernel/argv-flags.ts`, re-exported by `cli/flags.ts`) is the ONE argv parser of the layer BELOW
 *  the plugin, which a `packages/**` module must use instead of reaching into the plugin's
 *  (`packages/** → plugin/**` edges are ratcheted at zero by import-graph-check.ts). */
const CORE_PARSER_CALL = /\bparseFlags\s*\(/;

function readCarrier(name) {
  return fs.readFileSync(path.join(SCRIPTS, name), "utf8");
}

function reads(source) {
  return {
    handrolled: HANDROLLED_TOKEN_COMPARISON.test(source),
    delegated: DELEGATED_CALL.test(source),
    templated: TEMPLATE_CALL.test(source),
  };
}

/** The body slice a declaration's delegation must be visible in: from the declaration to the next
 *  module-level `function`/`export function` (or 120 lines, whichever is nearer). Cheap and
 *  deliberately generous — a false NEGATIVE here would hide a hand-rolled loop, so the window errs
 *  wide rather than narrow. */
function declarationBody(source) {
  return declarationBodyOf(source, "parseArgs");
}

/** `declarationBody` for ANY module-level declaration name — the `parseCli` family below needs the
 *  same window without adding a second implementation of it. */
function declarationBodyOf(source, name) {
  const m = new RegExp(`^(?:export\\s+)?(?:function|const|let|var)\\s+${name}\\b`, "m").exec(source);
  if (!m) return null;
  const start = m.index;
  const rest = source.slice(start);
  const next = /^((?:export\s+)?(?:function|class)\s+\w+)/m.exec(rest.slice(1));
  const end = next ? start + 1 + next.index : Math.min(source.length, start + 12000);
  return source.slice(start, end);
}

test("the predicate can take BOTH values — retired loop vs adopted adapter (硬规则 2 negative control)", () => {
  // Verbatim shape of what was removed (phase-declare's retired `parseArgs` error-model arm).
  const retired = `function parseArgs(argv) {
  const out = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = () => argv[++i];
    if (a === "--to") out.to = need();
    else if (a === "--json") out.json = true;
    else if (a === "--help" || a === "-h") out.error = "help";
    else return { ...out, error: \`unknown argument: \${a}\` };
  }
  return out;
}`;
  // What replaced it: the shared parser is CALLED and no token is compared here.
  const adopted = `function parseArgs(argv) {
  const parsed = baseParseArgs(["node", "phase-declare", ...argv], {
    minArgs: 0,
    usage: "--to <phase> --reason <sentence>",
    help: "return",
    errors: "return",
  });
  if (parsed.help) return { ...out, error: "help" };
  return out;
}`;
  // The one-hop form (finding `literal-checker-main-pairs`): the flag spec now lives inside the
  // shared template, so this module carries neither a spec nor a token comparison.
  const templated = `export function main(argv) {
  return runCheckerCli(argv, { name: "x-check", helpText: HELP, defaultRoot: ROOT, run: (root) => runCheck(root) });
}`;
  assert.deepEqual(
    reads(retired),
    { handrolled: true, delegated: false, templated: false },
    "the retired token loop must read as hand-rolled and NOT delegated",
  );
  assert.deepEqual(
    reads(adopted),
    { handrolled: false, delegated: true, templated: false },
    "the adapter must read as delegated and NOT hand-rolled",
  );
  assert.deepEqual(
    reads(templated),
    { handrolled: false, delegated: false, templated: true },
    "a template caller must read as templated — and as neither hand-rolled nor a direct parser call",
  );
  // The probe-prelude form (task gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5): the
  // five probes keep their own flag tables but delegate help / usage-error / --timeout to the shared
  // prelude, so the direct `baseParseArgs` call is one hop away.
  const preludeWrapped = `export function parseArgs(argv) {
  const { flags, timeoutSec } = parseProbeArgs(argv, { program: PROBE, usage: USAGE, usageText, flags: SPECS });
  return { json: flags.json === true, timeoutSec };
}`;
  assert.equal(PRELUDE_CALL.test(preludeWrapped), true, "a parseProbeArgs caller must read as delegating through the prelude");
  assert.equal(HANDROLLED_TOKEN_COMPARISON.test(preludeWrapped), false, "and must not read as a hand-rolled token loop");
  // PRELUDE_CALL must take BOTH values: the retired loop carries no prelude call, so it cannot be
  // waved through by the new arm.
  assert.equal(PRELUDE_CALL.test(retired), false, "a hand-rolled loop must not match the prelude arm");
});

test("the predicate ignores a DIFF parser's `startsWith(\"--- \")` — a flag-token literal, not file text (measured false positive)", () => {
  // defect-latency-pair.ts:206 reads `git show` output; `raw.startsWith("--- ")` is a unified-diff
  // header, not an argv token. The broader `startsWith(\"--` arm this predicate used to carry would
  // have called that file hand-rolled and forced either a false red or a silent exclusion.
  const diffReader = `function parsePatch(raw) {
  if (raw.startsWith("--- ") || raw.startsWith("diff --git ")) return null;
}`;
  const argvLoop = `function parseArgs(argv) {
  for (const a of argv) if (a.startsWith("--")) cur = a.slice(2);
}`;
  assert.equal(reads(diffReader).handrolled, false, "a diff header must NOT read as a hand-rolled argv loop");
  assert.equal(reads(argvLoop).handrolled, true, "an argv `--` prefix test MUST read as hand-rolled");
});

for (const carrier of CARRIERS) {
  test(`${carrier} — parses through gate-script-base.parseArgs, with no private token loop`, () => {
    const src = readCarrier(carrier);
    const r = reads(src);
    assert.match(src, SHARED_IMPORT, `${carrier} must import its parser from ./gate-script-base.ts`);
    assert.equal(
      r.delegated || r.templated,
      true,
      `${carrier} must CALL the shared parser — directly, or through runCheckerCli/runReportCli`,
    );
    assert.equal(
      r.handrolled,
      false,
      `${carrier} must not compare a token against a "--" literal — that is the hand-rolled loop the finding closed`,
    );
  });
}

// FAMILY-WIDE, not list-wide: the list above can only fail for files someone remembered to add. This
// scan reads the directory, so a NEW module-level `parseArgs` that bypasses the shared parser reds
// here without anyone updating a list — the property that actually closes a duplication finding.
test("no module-level parseArgs in plugin/scripts bypasses the shared parser (family-wide)", () => {
  const names = fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts")).sort();
  const offenders = [];
  for (const name of names) {
    if (name === BASE) continue;
    const src = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    const body = declarationBody(src);
    if (body === null) continue;
    if (!DELEGATED_CALL.test(body) && !PRELUDE_CALL.test(body)) offenders.push(name);
  }
  // The scan must be able to see the family at all — an empty directory or a broken regex would make
  // this assertion vacuously true (硬规则 4: a structurally-unfalsifiable reading is not a measurement).
  assert.ok(names.length > 100, `expected plugin/scripts to hold many sources, saw ${names.length}`);
  assert.deepEqual(offenders, [], `these modules declare parseArgs without calling the shared parser: ${offenders.join(", ")}`);
});

test("the family-wide scan's negative control — a synthetic bypassing module IS reported", () => {
  const source = `function parseArgs(argv) {
  const out = { json: false };
  for (let i = 0; i < argv.length; i++) if (argv[i] === "--json") out.json = true;
  return out;
}`;
  const body = declarationBody(source);
  assert.ok(body !== null, "the declaration must be found at all");
  assert.equal(DELEGATED_CALL.test(body), false, "a bypassing module must read as NOT delegating");
});

// ── the unknown-arg mode must be DECLARED, not inherited ──────────────────────────────────────────
// Finding `parse-args-default-accept` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1796348300198`, verdict `divergent-implementation`): six adapters OMITTED the
// `unknown` key and therefore inherited the base's `"accept"` default, where a typo'd
// `--flag VALUE` is stored as an undeclared flag AND consumes VALUE as its value
// (gate-script-base.ts:215-217) — the caller then silently used a default the user never chose
// (硬规则 3b). Each of the six now declares `unknown: "reject"`; this ratchet keeps a NEW spec from
// re-inheriting the default, which is the only thing that makes the finding non-recurring.
//
// The spec's answer is read from the SPEC OBJECT of each `baseParseArgs(...)` call, over code-only
// text — a comment that merely MENTIONS `unknown:` must not satisfy it (硬规则 2; pinned below).

/** The declared-key verdicts for every `baseParseArgs(...)` call in `source`.
 *  `"declared"`  — the spec object carries `unknown:` or `strict:` (an explicit choice).
 *  `"omitted"`   — the key is absent, so the base's `"accept"` default applies.
 *  `"unevaluatable"` — this test CANNOT read the key: the spec is not an object literal it can
 *  resolve statically (an imported binding, a conditional/constructed value, a top-level spread that
 *  may carry the key, an unterminated call). A distinct value rather than a pass (硬规则 3b:
 *  "cannot evaluate" must not look like "declared") — and, since the Finding, also not a red: a
 *  NAMED `const spec: CliSpec = {...}` IS resolved to its declared object literal below, so a
 *  perfectly legal `baseParseArgs(argv, spec)` no longer reads as an instrument failure.
 *
 *  `line` is the 1-based line of the CALL in the ORIGINAL `source` (`lineOf`), never a count over
 *  masked text. `spec` names which arm produced the verdict ("inline" / "named:<id>" / "unresolved")
 *  so a report that says `unevaluatable` says WHERE that judgment came from. */
function specVerdicts(source) {
  const code = codeOnlyText(source);
  const out = [];
  let i = -1;
  while ((i = code.indexOf("baseParseArgs(", i + 1)) >= 0) {
    const lineStart = code.lastIndexOf("\n", i) + 1;
    if (/^\s*import\b/.test(code.slice(lineStart, i))) continue; // the import specifier, not a call
    const open = code.indexOf("(", i + "baseParseArgs".length);
    const close = matchingBracket(code, open);
    const line = lineOf(source, i);
    if (close < 0) { out.push({ line, verdict: "unevaluatable", spec: "unresolved", reason: "unterminated call" }); continue; }
    // The spec is the SECOND (last) argument (`argv` / an array literal may precede it).
    const args = topLevelArgSpans(code, open, close);
    const [argStart, argEnd] = trimmedSpan(code, ...args[args.length - 1]);
    const argText = code.slice(argStart, argEnd);
    if (argText.startsWith("{")) {
      const end = matchingBracket(code, argStart);
      // A malformed literal is a "cannot read", not a pass — never slice past its opener.
      if (end < 0) { out.push({ line, verdict: "unevaluatable", spec: "inline", reason: "unbalanced object literal" }); continue; }
      out.push({ line, ...verdictOfSpecObject(code.slice(argStart, end + 1)), spec: "inline" });
      continue;
    }
    if (/^[A-Za-z_$][\w$]*$/.test(argText)) {
      const object = resolveNamedSpecObject(code, argText);
      if (object === null) {
        out.push({ line, verdict: "unevaluatable", spec: `named:${argText}`, reason: "no module-level object-literal declaration" });
        continue;
      }
      out.push({ line, ...verdictOfSpecObject(object), spec: `named:${argText}` });
      continue;
    }
    out.push({ line, verdict: "unevaluatable", spec: "unresolved", reason: `spec argument is not an identifier or object literal: ${argText.slice(0, 40)}` });
  }
  return out;
}

/** Index of the bracket that closes the one at `open` (`(`, `{` or `[`), or -1 when it never closes.
 *  Brackets inside masked (comment) text are spaces, so only real code counts. */
function matchingBracket(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "{" || c === "[") depth++;
    else if (c === ")" || c === "}" || c === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** `[start,end)` spans of the top-level arguments of the call whose `(` is at `open` and `)` at
 *  `close`. Splitting on depth-0 commas keeps `f(["a","b"], spec)` as TWO arguments. */
function topLevelArgSpans(code, open, close) {
  const spans = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open + 1; i < close; i++) {
    const c = code[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) { spans.push([start, i]); start = i + 1; }
  }
  spans.push([start, close]);
  return spans;
}

/** `[start,end)` with surrounding whitespace removed. */
function trimmedSpan(code, start, end) {
  while (start < end && /\s/.test(code[start])) start++;
  while (end > start && /\s/.test(code[end - 1])) end--;
  return [start, end];
}

/** The object literal a NAMED spec binding resolves to (`const spec: CliSpec = { ... }`), or null
 *  when no module-level `const|let|var <id> = {` exists (an imported binding, a call, a conditional —
 *  all genuinely unreadable here). `[^;{}]*` keeps the search from jumping over a statement boundary
 *  into an unrelated `{`. */
function resolveNamedSpecObject(code, name) {
  const escaped = name.replace(/[$]/g, "\\$");
  const decl = new RegExp(`(?:const|let|var)\\s+${escaped}\\b[^;{}]*=\\s*\\{`, "g");
  const hits = [...code.matchAll(decl)];
  // TWO declarations of the same name (two functions, two files' worth of code) make the binding
  // AMBIGUOUS: picking the first would be guessing which spec the call sees, and a guess that reads
  // `declared` is the false-green shape (硬规则 3b). "Cannot tell" stays `unevaluatable`.
  if (hits.length !== 1) return null;
  const brace = hits[0].index + hits[0][0].length - 1;
  const end = matchingBracket(code, brace);
  return end < 0 ? null : code.slice(brace, end + 1);
}

/** Verdict for ONE resolved spec object literal. An explicit `unknown:` / `strict:` key is a
 *  decision; with no such key, a TOP-LEVEL `...spread` can still carry it, so that is
 *  `unevaluatable` rather than `omitted` (硬规则 3b — "cannot tell" must not read as "absent"). */
function verdictOfSpecObject(object) {
  if (/\bunknown\s*:|\bstrict\s*:/.test(object)) return { verdict: "declared" };
  if (hasTopLevelSpread(object)) return { verdict: "unevaluatable", reason: "top-level spread may carry the key" };
  return { verdict: "omitted" };
}

/** Does the object literal carry a `...` at its OWN depth (not inside `flags: { ... }` etc.)? */
function hasTopLevelSpread(object) {
  let depth = 0;
  for (let i = 0; i < object.length; i++) {
    const c = object[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (c === "." && depth === 1 && object[i + 1] === "." && object[i + 2] === ".") return true;
  }
  return false;
}

test("every baseParseArgs spec in plugin/scripts DECLARES its unknown-arg mode (family-wide)", () => {
  const names = fs.readdirSync(SCRIPTS).filter((f) => /\.(ts|mjs|js)$/.test(f)).sort();
  const omissions = [];
  const unevaluatable = [];
  let calls = 0;
  for (const name of names) {
    const src = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    for (const { line, verdict } of specVerdicts(src)) {
      calls++;
      if (verdict === "omitted") omissions.push(`${name}:${line}`);
      if (verdict === "unevaluatable") unevaluatable.push(`${name}:${line}`);
    }
  }
  // Non-vacuity: a broken extractor that finds no calls must not turn this green (硬规则 4).
  assert.ok(calls >= 20, `expected plugin/scripts to hold many baseParseArgs calls, saw ${calls}`);
  assert.deepEqual(unevaluatable, [], `could not read the spec object of these calls: ${unevaluatable.join(", ")}`);
  assert.deepEqual(
    omissions,
    [],
    `these specs omit the unknown key and inherit the base's "accept" default (a typo'd --flag VALUE would eat VALUE): ${omissions.join(", ")}`,
  );
});

test("the spec-verdict predicate takes BOTH values — omitted vs declared, and a comment is not a declaration", () => {
  const omitted = `const p = baseParseArgs(argv, {
  minArgs: 0,
  usage: "u",
  help: "return",
  flags: { json: { type: "boolean" } },
});`;
  // The 硬规则 2 arm: the ONLY occurrence of the key is inside a comment, which cannot declare it.
  const commentedOnly = `const p = baseParseArgs(argv, {
  // unknown: "reject" belongs here
  minArgs: 0,
  usage: "u",
});`;
  const declared = `const p = baseParseArgs(argv, { minArgs: 0, usage: "u", unknown: "reject" });`;
  const strictForm = `const p = baseParseArgs(argv, { minArgs: 0, usage: "u", strict: true });`;
  // An argv ARRAY literal before the spec must not be mistaken for the spec object.
  const arrayFirst = `const p = baseParseArgs(["node", "s.ts", ...argv], {
  minArgs: 0,
  usage: "u",
});`;
  const verdictOf = (src) => specVerdicts(src).map((v) => v.verdict);
  assert.deepEqual(verdictOf(omitted), ["omitted"]);
  assert.deepEqual(verdictOf(commentedOnly), ["omitted"], "a comment mentioning the key is not a declaration");
  assert.deepEqual(verdictOf(declared), ["declared"]);
  assert.deepEqual(verdictOf(strictForm), ["declared"]);
  assert.deepEqual(verdictOf(arrayFirst), ["omitted"]);
});

// ── the NAMED-spec arm (gap-adoption-checker-named-spec-unevaluatable) ────────────────────────────
//
// Finding: `specVerdicts` read only an INLINE object literal, so the equally legal
// `const spec: CliSpec = { ... }; baseParseArgs(argv, spec)` returned `unevaluatable` — reported as
// `could not read the spec object`, which reads like an instrument failure rather than the (true)
// statement that the reader was too narrow. It reddened the carrier holding `oom-classify.ts`
// family-wide. `unevaluatable` stays a distinct third value; what changes is HOW MUCH is read
// statically before it is returned.

test("specVerdicts: four DISTINCT readings across the arms — inline / named / omitted / unreadable", () => {
  const inline = `const p = baseParseArgs(argv, { minArgs: 0, usage: "u", unknown: "reject" });`;
  // The real shape (plugin/scripts/oom-classify.ts:269-283): a typed named const, then the call.
  const named = `const spec: CliSpec = {
  minArgs: 0,
  usage: "u",
  // a comment INSIDE the literal is not code (硬规则 2)
  unknown: "reject",
};
function main(argv: string[]): number {
  const parsed = baseParseArgs(argv, spec);
}`;
  const namedOmitted = `const spec: CliSpec = { minArgs: 0, usage: "u" };
const p = baseParseArgs(argv, spec);`;
  // (d) statically unreadable — imported binding / conditional construction / spread.
  const imported = `import { SPEC } from "./cli-specs.ts";\nconst p = baseParseArgs(argv, SPEC);`;
  const conditional = `const spec = cond ? SPEC_A : SPEC_B;\nconst p = baseParseArgs(argv, spec);`;
  const spreadNamed = `const spec = { ...BASE_SPEC };\nconst p = baseParseArgs(argv, spec);`;
  const spreadInline = `const p = baseParseArgs(argv, { ...BASE_SPEC });`;
  // An AMBIGUOUS binding: two declarations of the same name. Reading either one would be a guess, and
  // a guess that answers "declared" is the false-green shape — so it is `unevaluatable`.
  const ambiguous = `const spec = { minArgs: 0, usage: "a", unknown: "reject" };\nfunction f() {\n  const spec = { minArgs: 0, usage: "b" };\n  return baseParseArgs(argv, spec);\n}`;
  const arms = [
    ["(a) inline + unknown", inline, "declared"],
    ["(b) named const + unknown", named, "declared"],
    ["(c) named const, no unknown", namedOmitted, "omitted"],
    ["(d1) imported binding", imported, "unevaluatable"],
    ["(d2) conditional construction", conditional, "unevaluatable"],
    ["(d3) named spread-only", spreadNamed, "unevaluatable"],
    ["(d4) inline spread-only", spreadInline, "unevaluatable"],
    ["(d5) ambiguously declared binding", ambiguous, "unevaluatable"],
  ];
  for (const [label, src, expected] of arms) {
    const got = specVerdicts(src);
    // Printed as an ENUMERATION, one line per arm (硬规则 3: the reading names each case).
    console.log(`  ${label} => ${got.map((v) => `${v.verdict}/${v.spec}`).join(",")}`);
    assert.deepEqual(got.map((v) => v.verdict), [expected], `${label} must read ${expected}`);
  }
  // The named arm resolves to a DIFFERENT object than the inline one, and the verdict names where it
  // came from — "declared" alone would not distinguish "read the literal" from "guessed".
  assert.equal(specVerdicts(named)[0].spec, "named:spec");
  assert.equal(specVerdicts(inline)[0].spec, "inline");
});

test("specVerdicts: a reported line is the REAL call line in the raw source — a block comment does not renumber it", () => {
  const src = `/* one\ntwo\nthree */\nfunction main(argv) {\n  const p = baseParseArgs(argv, { minArgs: 0, usage: "u", unknown: "reject" });\n}`;
  const [v] = specVerdicts(src);
  assert.equal(v.line, 5, "the call is on line 5 of the RAW source");
  assert.match(src.split("\n")[v.line - 1], /baseParseArgs\(/, "so line 5 must BE the call line");
  // Negative control: the pre-fix reading counted newlines over text whose block-comment newlines
  // were blanked — the same call was then reported one line early PER blanked newline (here 2).
  const preFixMasked = src.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[\s\S]/g, " "));
  assert.equal(
    preFixMasked.slice(0, preFixMasked.indexOf("baseParseArgs(")).split("\n").length,
    3,
    "negative control: blanking a block comment's newlines reports line 3 for a call on line 5",
  );
});

test("every reported line points AT a baseParseArgs( call in the raw plugin/scripts source (family-wide)", () => {
  const names = fs.readdirSync(SCRIPTS).filter((f) => /\.(ts|mjs|js)$/.test(f)).sort();
  const wrong = [];
  let checked = 0;
  for (const name of names) {
    const src = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    const srcLines = src.split("\n");
    for (const { line } of specVerdicts(src)) {
      checked++;
      const text = srcLines[line - 1] ?? "";
      if (!text.includes("baseParseArgs(")) wrong.push(`${name}:${line} => ${JSON.stringify(text.trim().slice(0, 60))}`);
    }
  }
  assert.ok(checked >= 20, `expected plugin/scripts to hold many baseParseArgs calls, saw ${checked}`);
  assert.deepEqual(wrong, [], `these reported lines do NOT point at a baseParseArgs( call in the raw source: ${wrong.join(" | ")}`);
});

// ── the routine-round CLI face (finding `routine-cli-main-triplicate`) ───────────────────────────
// A FOURTH property joined this ratchet: three `*-routine.ts` carriers (coldstart-carrier /
// ready-pool-apply-overhead-ab-refresh / report-refresh) each owned a byte-identical `main()` — the
// `--root` / `--json` / `--no-run` flag spec, the cwd fallback, the assemble-then-section fallback,
// the JSON-vs-line output and the 0/1/3 exit map. It now lives ONCE as `runRoutineRoundCli`
// (gate-script-base.ts). A FOURTH copy would re-inherit the drift the first three had already
// accumulated (ready-pool carried one extra config field and one extra Fact key), so it reds here
// without anyone updating a list — the same family-wide shape as the parseArgs ratchet above.
const ROUTINE_CLI_PRIVATE_SPEC = /"no-run"\s*:\s*\{\s*type\s*:\s*"boolean"/;
const ROUTINE_CLI_DELEGATED = /\brunRoutineRoundCli\s*\(/;

test("routine-round CLI: a private `--no-run` flag spec reds — the skeleton is the shared template (family-wide)", () => {
  const names = fs.readdirSync(SCRIPTS).filter((f) => /\.(ts|mjs|js)$/.test(f)).sort();
  // The BASE is the definition site: it declares the flag spec AND defines the runner, so it is the
  // one file the predicate must read as a declaration rather than a copy (the same carve-out the
  // parseArgs ratchet above makes for its canonical owner).
  const base = fs.readFileSync(path.join(SCRIPTS, BASE), "utf8");
  assert.equal(
    ROUTINE_CLI_PRIVATE_SPEC.test(base),
    true,
    "the shared template must declare the --no-run spec — an absent one would make this scan vacuous (硬规则 4)",
  );
  const offenders = [];
  for (const name of names) {
    if (name === BASE) continue;
    const src = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    if (!ROUTINE_CLI_PRIVATE_SPEC.test(src)) continue;
    if (!ROUTINE_CLI_DELEGATED.test(src)) offenders.push(name);
  }
  assert.ok(names.length > 100, `expected plugin/scripts to hold many sources, saw ${names.length}`);
  assert.deepEqual(offenders, [], `these modules keep a private routine-round CLI spec instead of calling runRoutineRoundCli: ${offenders.join(", ")}`);
  // Negative control — the REMOVED shape. A predicate that only ever reads the fixed tree would prove
  // nothing about it (硬规则 2), so the pre-extraction body is exercised here: it matches the private
  // spec and does NOT read as delegating.
  const preExtraction = `export async function main(argv) {
  const parsed = baseParseArgs(argv, {
    minArgs: 0,
    usage: "[--root <dir>] [--json] [--no-run]",
    flags: { root: { type: "string" }, json: { type: "boolean" }, "no-run": { type: "boolean" } },
    help: "return", errors: "return", unknown: "reject",
  });
}`;
  assert.equal(ROUTINE_CLI_PRIVATE_SPEC.test(preExtraction), true, "the private spec predicate must MATCH the removed shape");
  assert.equal(ROUTINE_CLI_DELEGATED.test(preExtraction), false, "the removed shape must read as NOT delegating");
});

// ── the `parseCli` family: nine flag scanners, ONE shared parser per layer ─────────────────────────
// Finding `parsecli-nine-divergent` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`, verdict `divergent-implementation`): nine modules carried a
// private `parseCli` each, split across FOUR error conventions (`{error}` / `null` / `{ok:false}` /
// throw), THREE help conventions (inline `process.exit(0)` / `help:true` / `null`) and TWO argv index
// bases (`i=0` over a pre-sliced argv vs `i=2` over the whole `process.argv`) — all of it re-deriving
// what the shared parser already offers (`errors:"return"`, `help:"return"`, `type:"string[]"`).
//
// WHAT IS PINNED — the same property as the `parseArgs` ratchet above, one family over: EVERY carrier
// names a flag TABLE and delegates the tokens to a shared parser, and NONE compares a token against a
// `--` literal. The two ARM FIELDS are different because the layers are:
//   · eight live in plugin/scripts ⇒ `./gate-script-base.ts parseArgs` (the spec-driven parser);
//   · one lives in Core (`packages/quay/src/semantic/graph/graph-projection.ts`) ⇒ `parseFlags`, whose
//     ONE definition now sits in the zero-import kernel leaf `packages/quay/src/kernel/argv-flags.ts`
//     (imported from there; `cli/flags.ts` re-exports the SAME function object). Core is the layer
//     BELOW the plugin: `plugin/scripts/import-graph-check.ts` ratchets `packages/** → plugin/**` edges
//     at ZERO, so reaching the plugin's parser from Core is exactly the reverse edge that check
//     forbids. ⛔ The Core import must stay pointed at the KERNEL leaf: routing it through
//     `cli/flags.ts` closes the `semantic/graph → cli → … → semantic/graph` directory cycle that
//     `packages/quay/test/directory-cycle.test.mjs` arm 1 reds on (its whitelist is paid at `[]`).
const PARSECLI_CARRIERS = [
  { file: "carrier-retention.ts", arm: "gate-script-base" },
  { file: "checker-mutation-check.ts", arm: "gate-script-base" },
  { file: "dev-stats-collect.ts", arm: "gate-script-base" },
  { file: "dispatch-gap-profile.ts", arm: "gate-script-base" },
  { file: "execution-throughput-profile.ts", arm: "gate-script-base" },
  { file: "fan-in-push-lag-check.ts", arm: "gate-script-base" },
  { file: "release-model-check.ts", arm: "gate-script-base" },
  { file: "suite-round-memory-projection-check.ts", arm: "gate-script-base" },
  { file: "packages/quay/src/semantic/graph/graph-projection.ts", arm: "core-flags" },
];

test("the parseCli predicate can take BOTH values — retired scanner vs adopted adapter (硬规则 2)", () => {
  // The shape the finding counted (dev-stats-collect's retired loop, verbatim in miniature).
  const retired = `function parseCli(argv: string[]): Cli {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") { process.stdout.write(USAGE); process.exit(0); }
    else if (a === "--json") json = true;
    else if (a === "--root") root = argv[++i] ?? "";
    else throw new Error(\`unknown argument: \${a}\`);
  }
  return { root, json };
}`;
  // What replaced it: a TABLE handed to the shared parser, and no token comparison left.
  const adopted = `function parseCli(argv: string[]): Cli {
  const parsed = baseParseArgs(["node", "x", ...argv], {
    minArgs: 0, usage: USAGE, help: "return", errors: "return", unknown: "reject",
    flags: { json: { type: "boolean" }, root: { type: "string" } },
  });
  return { root: parsed.flags.root, json: parsed.flags.json === true };
}`;
  assert.equal(HANDROLLED_TOKEN_COMPARISON.test(retired), true, "the retired loop must read as hand-rolled");
  assert.equal(DELEGATED_CALL.test(retired), false, "the retired loop must NOT read as delegating");
  assert.equal(HANDROLLED_TOKEN_COMPARISON.test(adopted), false, "the adapter must NOT read as hand-rolled");
  assert.equal(DELEGATED_CALL.test(adopted), true, "the adapter must read as delegating");
  // The same distinction must hold for the Core arm, which delegates to `parseFlags` instead.
  const coreAdopted = `function parseCli(argv) {
  const { flags, positional, unknownFlags } = parseFlags(argv, { allowedFlags: ALLOWED });
  if (unknownFlags.length) return { ok: false, reason: "unknown" };
  return { ok: true, options: flags };
}`;
  assert.equal(CORE_PARSER_CALL.test(coreAdopted), true, "the Core adapter must read as delegating to parseFlags");
  assert.equal(HANDROLLED_TOKEN_COMPARISON.test(coreAdopted), false, "and must not read as hand-rolled");
  assert.equal(CORE_PARSER_CALL.test(retired), false, "the retired loop must not match the Core arm either");
});

for (const { file, arm } of PARSECLI_CARRIERS) {
  test(`${file} — parses through the shared parser of its layer, with no private token loop`, () => {
    const abs = file.startsWith("packages/") ? path.join(REPO_ROOT, file) : path.join(SCRIPTS, file);
    const src = fs.readFileSync(abs, "utf8");
    const body = declarationBodyOf(src, "parseCli");
    assert.ok(body !== null, `${file} must still declare parseCli (an adapter, not a deletion)`);
    assert.equal(
      HANDROLLED_TOKEN_COMPARISON.test(src),
      false,
      `${file} must not compare a token against a "--" literal anywhere — that is the loop this finding closed`,
    );
    if (arm === "gate-script-base") {
      assert.match(src, SHARED_IMPORT, `${file} must import its parser from ./gate-script-base.ts`);
      assert.match(body, DELEGATED_CALL, `${file}'s parseCli must CALL the shared parser`);
    } else {
      assert.match(
        src,
        /from\s*["']\.\.\/\.\.\/kernel\/argv-flags\.ts["']/,
        `${file} must import parseFlags from the zero-import kernel leaf (the ONE parser home a Core module may import)`,
      );
      // The negative half (硬规则 2's other direction): `cli/flags.ts` re-exports the SAME function and
      // is the tempting import — and it is the one that closes a directory cycle under
      // `packages/quay/src` (`semantic/graph → cli → … → semantic/graph`), which
      // `packages/quay/test/directory-cycle.test.mjs` arm 1 reds on.
      assert.doesNotMatch(
        src,
        /from\s*["']\.\.\/\.\.\/cli\/flags\.ts["']/,
        `${file} must NOT import cli/flags.ts — that semantic/graph → cli edge re-closes a directory cycle`,
      );
      assert.match(body, CORE_PARSER_CALL, `${file}'s parseCli must CALL parseFlags`);
    }
  });
}

test("no module-level parseCli in plugin/scripts hand-rolls a token loop (family-wide)", () => {
  const names = fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts")).sort();
  const offenders = [];
  let seen = 0;
  for (const name of names) {
    const src = fs.readFileSync(path.join(SCRIPTS, name), "utf8");
    const body = declarationBodyOf(src, "parseCli");
    if (body === null) continue;
    seen++;
    if (!DELEGATED_CALL.test(body)) offenders.push(name);
  }
  // The scan must be able to SEE the family — a broken declaration regex would make this vacuous and
  // 「没扫到」 would wear the shape of 「都合格」 (硬规则 3b / 4).
  assert.ok(seen >= 8, `expected plugin/scripts to hold the parseCli adapters, saw ${seen}`);
  assert.deepEqual(offenders, [], `these modules declare parseCli without calling the shared parser: ${offenders.join(", ")}`);
  // Negative control: the removed shape, run through the SAME window helper.
  const retired = `function parseCli(argv) {
  for (const a of argv) if (a === "--json") json = true;
  return { json };
}`;
  assert.equal(declarationBodyOf(retired, "parseCli") !== null, true, "the declaration must be found at all");
  assert.equal(DELEGATED_CALL.test(declarationBodyOf(retired, "parseCli")), false, "a hand-rolled parseCli must read as NOT delegating");
});

// Exported so a task's acceptance run can call the predicate DIRECTLY (one arm per call), instead of
// re-implementing it or reading the assertion messages.
export { specVerdicts };

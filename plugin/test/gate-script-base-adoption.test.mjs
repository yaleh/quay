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
// Comment masking for the spec-key scan (length-preserving, so line numbers stay valid). The lossy
// `stripCommentsAndLiterals` is deliberately NOT used — it renumbers the source it judges.
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(__dirname, "..", "scripts");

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
/** The module must take its parser from the shared base (the import SPECIFIER only — the binding list
 *  is left free so a rename inside the braces does not red this). */
const SHARED_IMPORT = /from\s*["']\.\/gate-script-base\.ts["']/;
/** A module-level parser declaration — `function parseArgs(...)` or `const parseArgs = (...)`. */
const PARSER_DECLARATION = /^(?:export\s+)?(?:function|const|let|var)\s+parseArgs\b/m;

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
  const m = PARSER_DECLARATION.exec(source);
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
    if (!DELEGATED_CALL.test(body)) offenders.push(name);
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
 *  `"unevaluatable"` — the spec is not an inline object literal, so this test CANNOT read the key;
 *  a distinct value rather than a pass (硬规则 3b: "cannot evaluate" must not look like "declared"). */
function specVerdicts(source) {
  const code = codeOnlyText(source);
  const out = [];
  let i = -1;
  while ((i = code.indexOf("baseParseArgs(", i + 1)) >= 0) {
    const lineStart = code.lastIndexOf("\n", i) + 1;
    if (/^\s*import\b/.test(code.slice(lineStart, i))) continue; // the import specifier, not a call
    const open = code.indexOf("(", i + "baseParseArgs".length);
    let d = 0;
    let close = -1;
    for (let j = open; j < code.length; j++) {
      if (code[j] === "(") d++;
      else if (code[j] === ")" && --d === 0) { close = j; break; }
    }
    if (close < 0) { out.push({ line: code.slice(0, i).split("\n").length, verdict: "unevaluatable" }); continue; }
    // The spec is the first top-level `{...}` of the argument list (`argv` / an array literal may
    // precede it and carries no braces of its own).
    const call = code.slice(open + 1, close);
    let depth = 0;
    let objStart = -1;
    let spec = null;
    for (let k = 0; k < call.length; k++) {
      const c = call[k];
      if (c === "{" || c === "(" || c === "[") {
        if (depth === 0 && c === "{") objStart = k;
        depth++;
      } else if (c === "}" || c === ")" || c === "]") {
        depth--;
        if (depth === 0 && c === "}" && objStart >= 0) spec = call.slice(objStart, k + 1);
      }
    }
    const line = code.slice(0, i).split("\n").length;
    if (spec === null) out.push({ line, verdict: "unevaluatable" });
    else out.push({ line, verdict: /\bunknown\s*:|\bstrict\s*:/.test(spec) ? "declared" : "omitted" });
  }
  return out;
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

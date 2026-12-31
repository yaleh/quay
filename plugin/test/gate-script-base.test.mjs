// @test-group engine
// gate-script-base.test.mjs — the three-state verdict emission contract
// (plugin/scripts/gate-script-base.ts, tasks/gap-gate-script-base-behavior-contract-unusable).
//
// The base's behavior contract is the three-state verdict output layer: PASS (exit 0) / FAIL (exit 1)
// / NOT-EVALUATED (exit 3 — the harness-canonical third state, gap-not-evaluated-harness-third-state).
// emitPass/emitFail/emitNotEvaluated each take an optional structured `detail` that is merged into the
// `--json` output, so a checker expresses a violations list / structured verdict without hand-rolling
// JSON.stringify, and each RETURNS the exit code (the base owns the verdict→exit-code mapping).
//
// Run:
//   node --no-warnings --test --experimental-strip-types plugin/test/gate-script-base.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  emitPass,
  emitFail,
  emitNotEvaluated,
  emitVerdict,
  verdictExitCode,
  VERDICT_EXIT_CODE,
  flagValue,
  stringFlag,
  resolveRoot,
  pathFlag,
  parseJsonArg,
  createSelftest,
  createAssertionAccumulator,
  makeCliFail,
  readJsonLines,
  readJsonlLines,
  readJsonOrNull,
  appendJsonlLineStrict,
  appendJsonlRecords,
  git,
  deriveBaseCommit,
  codedError,
  serializeSortedJson,
  toEpochSeconds,
  sleep,
} from "../scripts/gate-script-base.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

/** plugin/scripts — derived from THIS file's location so the source-scan control below cannot drift. */
const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts");

/** The plugin/scripts TypeScript sources the two source-scan ratchets below read. */
function scriptTsFiles() {
  return fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".ts"));
}
function sourceOf(rel) {
  return fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8");
}

/** The Core package's `src` — derived the same way (repo root is two levels above plugin/scripts), so
 *  the cross-package ratchet below reads the file it NAMES rather than a hardcoded checkout path. */
const CORE_SRC_DIR = path.resolve(SCRIPTS_DIR, "../../packages/quay/src");

function captureStream(stream, fn) {
  const orig = process[stream].write;
  const chunks = [];
  process[stream].write = (chunk) => { chunks.push(chunk); return true; };
  try {
    return { value: fn(), out: () => chunks.join("") };
  } finally {
    process[stream].write = orig;
  }
}

/** Capture BOTH streams around fn — the selftest harness splits PASS (stdout) from FAIL (stderr). */
function captureBoth(fn) {
  const so = process.stdout.write;
  const se = process.stderr.write;
  const out = [];
  const err = [];
  process.stdout.write = (c) => { out.push(c); return true; };
  process.stderr.write = (c) => { err.push(c); return true; };
  try {
    return { value: fn(), out: () => out.join(""), err: () => err.join("") };
  } finally {
    process.stdout.write = so;
    process.stderr.write = se;
  }
}

// ── three-state human output + exit code ────────────────────────────────────────────────────────────

test("emitPass: human 'PASS: <message>' to stdout, returns 0", () => {
  const { value, out } = captureStream("stdout", () => emitPass("all checks green"));
  assert.equal(out().trim(), "PASS: all checks green");
  assert.equal(value, 0);
});

test("emitFail: human 'FAIL: <message>' to stdout, returns 1", () => {
  const { value, out } = captureStream("stdout", () => emitFail("test failed"));
  assert.equal(out().trim(), "FAIL: test failed");
  assert.equal(value, 1);
});

test("emitNotEvaluated: human 'NOT-EVALUATED: <message>', returns 3 (hard rule 3b third state)", () => {
  const { value, out } = captureStream("stdout", () => emitNotEvaluated("no input to evaluate"));
  assert.equal(out().trim(), "NOT-EVALUATED: no input to evaluate");
  assert.equal(value, 3);
});

test("VERDICT_EXIT_CODE maps pass→0, fail→1, not-evaluated→3", () => {
  assert.deepEqual({ ...VERDICT_EXIT_CODE }, { pass: 0, fail: 1, "not-evaluated": 3 });
  assert.equal(verdictExitCode("pass"), 0);
  assert.equal(verdictExitCode("fail"), 1);
  assert.equal(verdictExitCode("not-evaluated"), 3);
});

// ── --json structured verdict ──────────────────────────────────────────────────────────────────────

test("emitVerdict --json: { status, ok, message } + merged structured detail", () => {
  const { value, out } = captureStream("stdout", () =>
    emitVerdict({ status: "fail", message: "3 violations", detail: { violations: [{ id: "a" }, { id: "b" }], count: 3 } }, { json: true }),
  );
  const parsed = JSON.parse(out());
  assert.equal(parsed.status, "fail");
  assert.equal(parsed.ok, false);
  assert.equal(parsed.message, "3 violations");
  assert.deepEqual(parsed.violations, [{ id: "a" }, { id: "b" }]);
  assert.equal(parsed.count, 3);
  assert.equal(value, 1);
});

test("emitPass --json: ok derived from status=pass", () => {
  const { out } = captureStream("stdout", () => emitPass("ok", { checked: 4, total: 4 }, { json: true }));
  const parsed = JSON.parse(out());
  assert.equal(parsed.status, "pass");
  assert.equal(parsed.ok, true);
  assert.equal(parsed.checked, 4);
  assert.equal(parsed.total, 4);
});

test("emitNotEvaluated --json: ok=false AND status=not-evaluated (distinct from both pass and fail)", () => {
  const { out } = captureStream("stdout", () => emitNotEvaluated("unreadable", { reason: "ENOENT" }, { json: true }));
  const parsed = JSON.parse(out());
  assert.equal(parsed.status, "not-evaluated");
  assert.equal(parsed.ok, false);
  assert.equal(parsed.reason, "ENOENT");
});

test("emitVerdict --json: an array detail is serialized under `detail` (not spread)", () => {
  const { out } = captureStream("stdout", () => emitVerdict({ status: "fail", message: "bad", detail: ["a", "b"] }, { json: true }));
  const parsed = JSON.parse(out());
  assert.deepEqual(parsed.detail, ["a", "b"]);
});

test("emitVerdict: detail wins over no conflicting status/ok/message keys (base owns the vocabulary)", () => {
  // A caller-supplied `status`/`ok`/`message` in the detail must NOT override the base's verdict fields.
  const { out } = captureStream("stdout", () =>
    emitVerdict({ status: "pass", message: "good", detail: { status: "fail", ok: false, message: "spoofed" } }, { json: true }),
  );
  const parsed = JSON.parse(out());
  assert.equal(parsed.status, "pass");
  assert.equal(parsed.ok, true);
  assert.equal(parsed.message, "good");
});

test("emitVerdict: stream=stderr routes the verdict line to stderr", () => {
  const { out } = captureStream("stderr", () => emitFail("to stderr", undefined, { stream: "stderr" }));
  assert.equal(out().trim(), "FAIL: to stderr");
});

// ── flagValue ─────────────────────────────────────────────────────────────────────────────────────
// The ~54 hand-written copies this export replaced all shared ONE algorithm; this section pins the
// ONE input where they did not agree (an empty-string value) so the choice is a recorded decision
// rather than an accident of whichever copy was picked as the base.
//
// SECOND ROUND (finding `flagvalue-dup`, runId `semantic-dedup-scan-1798285183206`): two copies of a
// STRICTER body survived the first extraction, and THEIR reading — "a `--`-looking token after the
// flag is not a value" — is now the canonical one (see the guard test below). The first round's pins
// still hold unchanged; the guard adds one MORE input to the pinned set rather than moving an
// existing one.

test("flagValue: returns the token after the flag", () => {
  assert.equal(flagValue(["--task", "GAP-1", "--root", "/tmp"], "--task"), "GAP-1");
  assert.equal(flagValue(["--task", "GAP-1", "--root", "/tmp"], "--root"), "/tmp");
});

test("flagValue: absent flag ⇒ undefined", () => {
  assert.equal(flagValue(["--task", "GAP-1"], "--root"), undefined);
  assert.equal(flagValue([], "--root"), undefined);
});

test("flagValue: flag present but LAST (no token after it) ⇒ undefined", () => {
  // The bounds-checked copies (`i >= 0 && i + 1 < args.length`) and the unchecked ones agree here:
  // `argv[idx + 1]` past the end is `undefined` too.
  assert.equal(flagValue(["--task", "GAP-1", "--verbose"], "--verbose"), undefined);
});

test("flagValue: a flag-looking token used as ANOTHER flag's value is matched first (indexOf, preserved)", () => {
  // Every copy had this property, so the extraction keeps it: `indexOf` finds the FIRST occurrence
  // and does not know which token is a value. `--name` here is `--task`'s value, and is still read
  // back as `--name`'s own value. Recorded so a future "fix" is a deliberate behavior change, not a
  // silent one.
  assert.equal(flagValue(["--task", "--name", "x"], "--name"), "x");
  // ... but the SECOND-ROUND guard applies to the token AFTER the flag: `--task`'s "value" here is
  // `--name`, which is itself a flag, so `--task` reads as given-no-value. This is the same reading
  // the two merged copies had (semantics-neutral for them, a tightening for everyone else).
  assert.equal(flagValue(["--task", "--name", "x"], "--task"), undefined);
});

test("flagValue: a flag-LOOKING token is NOT a value (`--root --json` ⇒ undefined), controls kept", () => {
  // The second-round rule (finding `flagvalue-dup`). Pinned on BOTH sides: the strict inputs read as
  // absent, and the ordinary ones are untouched — otherwise the guard could be "passing" by refusing
  // every value.
  assert.equal(flagValue(["--root", "--json"], "--root"), undefined);
  assert.equal(flagValue(["--root", "--"], "--root"), undefined);
  assert.equal(flagValue(["--root", "--task", "GAP-1"], "--root"), undefined);
  // negative controls — real values still read, including the awkward ones the first round pinned:
  assert.equal(flagValue(["--root", "/tmp/x"], "--root"), "/tmp/x");
  assert.equal(flagValue(["--root", "", "--json"], "--root"), "");
  assert.equal(flagValue(["--root", "-x"], "--root"), "-x", "only the `--` prefix is a flag; a single dash is a value");
  // A value that GENUINELY starts with `--` is not expressible in the space form at all — parseArgs()'s
  // `--flag=value` spelling is the escape hatch, and this helper deliberately does not grow one.
  assert.equal(flagValue(["--root=--weird"], "--root"), undefined);
});

test("flagValue: does NOT accept the `--flag=value` spelling (the copies did not either)", () => {
  assert.equal(flagValue(["--task=GAP-1"], "--task"), undefined);
});

// ── flagValue: the single-definition ratchet ───────────────────────────────────────────────────────
// The finding that drove BOTH rounds was a dedup SCAN noticing the copies; nothing in the code kept
// them from coming back (the first round deleted ~54 copies and two of the strictest survived it).
// 硬规则 9: a rule that is only visible is not enforced — this makes the ONE definition a checkable
// product, the same ratchet stringFlag / readJsonlLines / appendJsonlRecords already carry.
const FLAGVALUE_DECL_RE = /\b(?:function|const|let|var)\s+flagValue\b/;
/** The strict second-round body. Known-true sample: gate-script-base.ts itself. */
const FLAGVALUE_STRICT_BODY_RE =
  /return\s+next\s*===\s*undefined\s*\|\|\s*next\.startsWith\(\s*["']--["']\s*\)\s*\?\s*undefined\s*:\s*next/;
/** The two carriers whose byte-identical private copies this finding merged away. */
const FLAGVALUE_FORMER_CARRIERS = ["coldstart-warmup-carrier.ts", "semantic-warmup-coordinator.ts"];

test("flagValue: defined exactly ONCE under plugin/scripts (gate-script-base.ts)", () => {
  // Predicate dry-run on a known-true sample first (硬规则 2): if the matcher stopped seeing the real
  // declaration, the empty `defs` below would read as "no duplicates" instead of "instrument broken".
  assert.match(codeOnlyText(sourceOf("gate-script-base.ts")), FLAGVALUE_DECL_RE, "the ratchet must MATCH the real declaration");
  assert.match(codeOnlyText(sourceOf("gate-script-base.ts")), FLAGVALUE_STRICT_BODY_RE, "and the real (strict) body");
  const defs = scriptTsFiles().filter((f) => FLAGVALUE_DECL_RE.test(codeOnlyText(sourceOf(f))));
  assert.deepEqual(defs, ["gate-script-base.ts"], `flagValue must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`);
});

test("flagValue: no former carrier declares it, and each IMPORTS it from the base (extracted ≠ deleted)", () => {
  const IMPORT_RE = /import\s*\{[^}]*\bflagValue\b[^}]*\}\s*from\s*["']\.\/gate-script-base\.ts["']/;
  for (const rel of FLAGVALUE_FORMER_CARRIERS) {
    const code = codeOnlyText(sourceOf(rel));
    assert.doesNotMatch(code, FLAGVALUE_DECL_RE, `${rel} still declares flagValue`);
    assert.equal(FLAGVALUE_STRICT_BODY_RE.test(code), false, `${rel} still carries the strict body inline`);
    // Deleting the private copy without importing the shared one would fail to link, but asserting the
    // import keeps the INTENT visible: "merged into the canonical", not "dropped on the floor".
    assert.match(sourceOf(rel), IMPORT_RE, `${rel} must import flagValue from gate-script-base.ts`);
  }
});

test("CONTROL: an empty-string value reads as `\"\"`, and is NOT indistinguishable from absent", () => {
  // The decision under test. The majority form returned `""`; the falsy form
  // (`idx !== -1 && argv[idx + 1] ? argv[idx + 1] : undefined`) returned `undefined`. We kept the
  // majority, because the falsy form makes a value the caller DID pass read as "not given", after
  // which `?? default` silently substitutes the default (硬规则 3b).
  assert.equal(flagValue(["--task", ""], "--task"), "");

  // The retired predicate, spelled out here so the two are provably NON-interchangeable on this
  // input — i.e. this test would fail if the extraction had silently picked the other copy as base.
  const retiredFalsyForm = (argv, name) => {
    const idx = argv.indexOf(name);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : undefined;
  };
  assert.equal(retiredFalsyForm(["--task", ""], "--task"), undefined);

  // ... and they AGREE everywhere else (empty argv / absent flag), so the divergence is exactly one
  // input wide and cannot be hiding a second one.
  for (const argv of [[], ["--task"], ["--task", "GAP-1"], ["--other", ""]]) {
    assert.equal(flagValue(argv, "--task"), retiredFalsyForm(argv, "--task"), `divergence beyond the empty-string input for ${JSON.stringify(argv)}`);
  }
});

// ── resolveRoot ─────────────────────────────────────────────────────────────────────────────────────
// The extraction under task gap-routine-semantic-dedup-scan-resolveroot (semantic-dedup-scan finding
// `resolveroot`, runId `semantic-dedup-scan-1790028867335`, verdict `real-duplication`): five checkers
// carried this byte-identical body. These tests pin the RESOLUTION RULE (not just "it compiles"),
// because the rule is what the five call sites inherited and must keep.
//
// SECOND ROUND (same task id, later finding): semantic-dedup-scan runId
// `semantic-dedup-scan-1792847536579`, findingId `root-resolveroot`, verdict
// `divergent-implementation` ("only fan-in-runid + inner-idle-log are genuinely foldable into a
// resolveRoot(rootArg, defaultRoot)"). The rule is shared; the DEFAULT is now the second parameter, so
// the two `--root else repo-root` callers converge here while keeping their own fallback.

test("resolveRoot: absent flag ⇒ cwd, absolute", () => {
  assert.equal(resolveRoot(undefined), path.resolve(process.cwd()));
  assert.ok(path.isAbsolute(resolveRoot(undefined)));
});

test("resolveRoot: a RELATIVE value resolves against cwd, NOT against this module's directory", () => {
  // The decision this export encodes. A checker invoked from anywhere with `--root .` must land on
  // the caller's cwd; if the helper had used its own module dir (the `repoRoot()` convention) the
  // five call sites would silently scan plugin/scripts instead of the tree the user named.
  const got = resolveRoot(".");
  assert.equal(got, path.resolve(process.cwd()));
  assert.notEqual(got, SCRIPTS_DIR);
  assert.equal(resolveRoot("sub/dir"), path.resolve(process.cwd(), "sub/dir"));
});

test("resolveRoot: an ABSOLUTE value is returned as-is", () => {
  assert.equal(resolveRoot("/tmp/some/root"), path.resolve("/tmp/some/root"));
});

test("resolveRoot: an EMPTY-STRING value resolves to cwd (the 3b hazard flagValue documents is inert here)", () => {
  // `flagValue(args, "--root")` returns `""` (not undefined) when invoked as `--root ""`. That value
  // reaches `rootArg ?? defaultRoot` unchanged — `??` falls back only on null/undefined — so the
  // resolution is `path.resolve("")`, which IS cwd. No silent-substitution defect, but recorded so it
  // is a known reading rather than an accident. This holds for EVERY caller, including the two that
  // pass a repo-root `defaultRoot`: an explicitly-passed empty value never reads as absent.
  assert.equal(resolveRoot(""), path.resolve(process.cwd()));
  assert.equal(resolveRoot("", "/tmp/some/default"), path.resolve(process.cwd()));
});

// ── resolveRoot(rootArg, defaultRoot): the second half of the extraction ────────────────────────────
// Two callers defaulted `--root` to the REPO ROOT instead of cwd (fan-in-runid-check, inner-idle-log)
// and each carried a private copy of the rule to do it. The rule — not the default — is the shared
// concept, so the default became a parameter.

test("resolveRoot: absent flag + defaultRoot ⇒ defaultRoot (absolute, untouched)", () => {
  assert.equal(resolveRoot(undefined, "/tmp/some/default"), path.resolve("/tmp/some/default"));
});

test("resolveRoot: a RELATIVE defaultRoot resolves against cwd like any relative path", () => {
  // The default is a path value, not a second convention: it goes through the same `path.resolve`.
  assert.equal(resolveRoot(undefined, "late/fallback"), path.resolve(process.cwd(), "late/fallback"));
});

test("resolveRoot: the flag WINS over defaultRoot — absolute and relative alike", () => {
  assert.equal(resolveRoot("/tmp/named", "/tmp/some/default"), path.resolve("/tmp/named"));
  assert.equal(resolveRoot("named", "/tmp/some/default"), path.resolve(process.cwd(), "named"));
});

test("resolveRoot: arity-1 (cwd default) is byte-equivalent to resolveRoot(x, process.cwd())", () => {
  // The five original callers were NOT migrated to the two-argument form; this pins that the new
  // parameter did not move their reading.
  for (const arg of [undefined, "", ".", "/tmp/some/root"]) {
    assert.equal(resolveRoot(arg), resolveRoot(arg, process.cwd()), `reading changed for ${JSON.stringify(arg)}`);
  }
});

test("resolveRoot: the extracted body lives in the base ONLY — no caller carries a private copy", () => {
  // The mechanical statement of the finding, kept as a regression guard: if a caller re-inlines the
  // body (or a further copy appears), this goes RED instead of quietly regrowing the duplication the
  // routine filed. The predicate is positional (the exact statement text), so a comment mentioning it
  // does not count.
  const BODY = "return path.resolve(rootArg ?? defaultRoot);";
  const callers = [
    "concurrency-literal-check.ts",
    "instrument-failure-check.ts",
    "landing-target-check.ts",
    "suite-slot-ssot-check.ts",
    "task-file-bypass-check.ts",
    // the two repo-root-default callers folded in by finding `root-resolveroot`
    "fan-in-runid-check.ts",
    "inner-idle-log.ts",
  ];

  const hits = (file) => fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() === BODY).length;

  for (const caller of callers) {
    assert.equal(hits(path.join(SCRIPTS_DIR, caller)), 0, `${caller} re-inlined the body instead of importing resolveRoot`);
  }
  assert.equal(hits(path.join(SCRIPTS_DIR, "gate-script-base.ts")), 1, "the base must hold the body exactly once");

  // ... and each caller must actually IMPORT the shared one (a caller that merely deleted the private
  // copy without importing would still pass the count above, so this half is not redundant).
  for (const caller of callers) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, caller), "utf8");
    assert.match(src, /import \{[^}]*\bresolveRoot\b[^}]*\} from "\.\/gate-script-base\.ts"/, `${caller} does not import resolveRoot from the base`);
  }
});

test("resolveRoot: the two repo-root callers carry no private copy of the OLD rule either", () => {
  // Positional, per caller: the exact statements the private copies used. A comment quoting them does
  // not match (the comparison is on trimmed full lines), and a future re-inline under another spelling
  // still trips the "private function named resolveRoot" check below.
  const RETIRED = {
    "fan-in-runid-check.ts": [
      "if (rootArg) return path.resolve(rootArg);",
      "return repoRoot(path.dirname(fileURLToPath(import.meta.url)));",
    ],
    "inner-idle-log.ts": [
      'const idx = argv.indexOf("--root");',
      "return idx !== -1 && argv[idx + 1] ? path.resolve(argv[idx + 1]) : REPO_ROOT;",
    ],
  };
  for (const [caller, lines] of Object.entries(RETIRED)) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, caller), "utf8").split("\n").map((l) => l.trim());
    for (const retired of lines) {
      assert.equal(src.filter((l) => l === retired).length, 0, `${caller} still carries the private root-rule statement: ${retired}`);
    }
    // ... and neither declares a local function named `resolveRoot` (name reuse would shadow the import
    // and make the two checks above pass while the shared rule is silently bypassed — 硬规则 8).
    assert.doesNotMatch(
      fs.readFileSync(path.join(SCRIPTS_DIR, caller), "utf8"),
      /^\s*(?:export\s+)?function\s+resolveRoot\b/m,
      `${caller} declares its own resolveRoot — it must import the shared one`,
    );
  }
});

// ── pathFlag ────────────────────────────────────────────────────────────────────────────────────────
// The extraction under task gap-routine-semantic-dedup-scan-root-pintmproot-argv-dup (semantic-dedup-scan
// finding `root-pintmproot-argv-dup`, runId `semantic-dedup-scan-1798544557602`, concept_key
// `semantic-dedup-scan|root-pintmproot-argv-dup`, verdict `real-duplication`, suggestedAction `extract`):
// `discovery-method-routine.ts` and `open-semantic-discovery-routine.ts` carried BYTE-IDENTICAL private
// argv IIFEs matching `--root` and `--pin-tmp` BY INDEX. The first six tests pin the READING RULE; the
// last four are the ratchet that makes the drift the finding names structurally impossible (a spelling
// learned by one copy and missed by the other).

test("pathFlag: an ABSOLUTE value is resolved to itself", () => {
  assert.equal(pathFlag(["--pin-tmp", "/tmp/some/tmp"], "--pin-tmp"), path.resolve("/tmp/some/tmp"));
  assert.ok(path.isAbsolute(pathFlag(["--pin-tmp", "/tmp/some/tmp"], "--pin-tmp")));
});

test("pathFlag: a RELATIVE value resolves against cwd, NOT against this module's directory", () => {
  // Same decision resolveRoot encodes: an invoked-from-anywhere checker lands on the directory the
  // user named. If the helper had used the module dir, callers would silently read plugin/scripts.
  const got = pathFlag(["--pin-tmp", "rel/tmp"], "--pin-tmp");
  assert.equal(got, path.resolve(process.cwd(), "rel/tmp"));
  assert.notEqual(got, path.join(SCRIPTS_DIR, "rel/tmp"));
});

test("pathFlag: an ABSENT flag is undefined — never cwd (the 3b half that resolveRoot does NOT cover)", () => {
  // The division of labour with resolveRoot, stated as a test: a caller that needs a default uses
  // resolveRoot; a caller for which "not given" is a distinct answer gets `undefined` here, so the
  // module's own fallback chain (env var, os.tmpdir()) answers instead of an invented path.
  assert.equal(pathFlag([], "--pin-tmp"), undefined);
  assert.equal(pathFlag(["--json"], "--pin-tmp"), undefined);
  assert.equal(pathFlag(["--pin-tmp"], "--pin-tmp"), undefined); // flag with no following token
});

test("pathFlag: a flag-LOOKING token is NOT read as the value", () => {
  // `--pin-tmp --json` answers undefined, where the retired IIFE answered `<cwd>/--json`. That is
  // flagValue's documented "a `--…` token is never a value" contract, not a new rule.
  assert.equal(pathFlag(["--pin-tmp", "--json"], "--pin-tmp"), undefined);
  assert.equal(pathFlag(["--pin-tmp", "--root", "/tmp/x"], "--pin-tmp"), undefined);
});

test("pathFlag: the `--flag=value` spelling is NOT accepted (flagValue's input language)", () => {
  // The finding's drift scenario is a future round teaching ONE copy the `=` spelling. If that lands it
  // must land in flagValue, where both routines see it at once — so this pins the current contract RED
  // on purpose: a caller needing `=` must go through parseArgs()'s spec-driven path instead.
  assert.equal(pathFlag(["--pin-tmp=/tmp/x"], "--pin-tmp"), undefined);
  assert.equal(pathFlag(["--pin-tmp="], "--pin-tmp"), undefined);
});

test("pathFlag: an explicitly-passed empty string resolves to cwd (recorded reading, not an accident)", () => {
  // The retired IIFE read `--pin-tmp ""` as ABSENT (falsy `argv[i + 1]`). pathFlag reads it as cwd,
  // because flagValue returns the passed "" and path.resolve("") is cwd — the same reading resolveRoot
  // documents for `--root ""`. Deliberate: the falsy form is exactly the "caller gave a value, module
  // read it as not given" shape this module retired.
  assert.equal(pathFlag(["--pin-tmp", ""], "--pin-tmp"), path.resolve(process.cwd()));
});

test("pathFlag: the definition lives in the base ONLY (硬规则 8 — no shadowing private copy)", () => {
  // Positional/comment-blanked: a comment mentioning the name does not count, and a private copy under
  // another spelling is caught by the arity check on the definition regex.
  const DECL_RE = /(?:export\s+)?function\s+pathFlag\s*\(/;
  const definers = scriptTsFiles().filter((f) => DECL_RE.test(codeOnlyText(sourceOf(f))));
  assert.deepEqual(definers, ["gate-script-base.ts"], `pathFlag must be DEFINED only in the base, found in: ${JSON.stringify(definers)}`);
  assert.equal(
    (codeOnlyText(sourceOf("gate-script-base.ts")).match(/export function pathFlag\s*\(/g) || []).length,
    1,
    "the base must export pathFlag exactly once",
  );
});

// The retired shapes, kept as data so both the negative ratchet and its known-true dry run read the
// SAME predicate (硬规则 2: a zero count means nothing until the predicate is shown to match a true one).
const INDEX_PARSE_RE = /argv\.indexOf\(\s*"--(?:root|pin-tmp)"\s*\)/;
const TWO_ROUTINES = ["discovery-method-routine.ts", "open-semantic-discovery-routine.ts"];
const RETIRED_IIFE_SAMPLES = [
  'const pinTmpRoot = (() => { const i = argv.indexOf("--pin-tmp"); return i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : undefined; })();',
  'const root = (() => { const i = argv.indexOf("--root"); return i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : process.cwd()); })();',
];

test("pathFlag: the index-parse predicate MATCHES the retired IIFE (known-true dry run, 硬规则 2)", () => {
  // The zero-count half of the ratchet below is only evidence if the predicate can be true. Both retired
  // shapes must trip it, and both flags must be covered.
  for (const sample of RETIRED_IIFE_SAMPLES) {
    assert.match(codeOnlyText(sample), INDEX_PARSE_RE, `predicate failed to match a known-true sample: ${sample}`);
  }
  assert.match(codeOnlyText('const i = argv.indexOf("--root");'), INDEX_PARSE_RE);
  assert.match(codeOnlyText('const i = argv.indexOf( "--pin-tmp" );'), INDEX_PARSE_RE);
  // ... and it does NOT fire on a DIFFERENT indexOf flag (the same files legitimately read --window).
  assert.doesNotMatch(codeOnlyText('const wIdx = argv.indexOf("--window");'), INDEX_PARSE_RE);
});

test("pathFlag: neither routine parses --root / --pin-tmp by index any more", () => {
  for (const rel of TWO_ROUTINES) {
    const code = codeOnlyText(sourceOf(rel));
    const hits = (code.match(INDEX_PARSE_RE) || []).length;
    assert.equal(hits, 0, `${rel} still matches a path flag by index — the drift surface the finding names`);
    // Deleting the private IIFE without importing the shared readers would still link-check, so this
    // half is not redundant — it distinguishes "extracted" from "deleted".
    assert.match(sourceOf(rel), /import \{[^}]*\bflagValue\b[^}]*\} from "\.\/gate-script-base\.ts"/, `${rel} must import flagValue`);
    assert.match(sourceOf(rel), /import \{[^}]*\bpathFlag\b[^}]*\} from "\.\/gate-script-base\.ts"/, `${rel} must import pathFlag`);
    assert.match(sourceOf(rel), /import \{[^}]*\bresolveRoot\b[^}]*\} from "\.\/gate-script-base\.ts"/, `${rel} must import resolveRoot`);
  }
});

test("pathFlag: both routines carry the SAME shared reading statements (drift ⇒ RED)", () => {
  // The finding's actual failure mode: one routine learns a new spelling and the other does not. Pinning
  // each file's two lines to the SAME text means any future edit to one of them turns this test red
  // before the pair can diverge in production.
  const SHARED_READS = [
    'const root = resolveRoot(flagValue(argv, "--root"));',
    'const pinTmpRoot = pathFlag(argv, "--pin-tmp");',
  ];
  const readings = TWO_ROUTINES.map((rel) => {
    const lines = sourceOf(rel).split("\n").map((l) => l.trim());
    return { rel, lines };
  });
  for (const { rel, lines } of readings) {
    for (const stmt of SHARED_READS) {
      assert.equal(lines.filter((l) => l === stmt).length, 1, `${rel} must carry exactly one copy of: ${stmt}`);
    }
  }
  // The statements are byte-identical across the pair — the whole point of "one shared reader".
  const perFile = readings.map(({ lines }) => SHARED_READS.filter((s) => lines.includes(s)).join("\n"));
  assert.equal(perFile[0], perFile[1], "the two routines' flag-reading statements have diverged");
  assert.equal(perFile[0], SHARED_READS.join("\n"), "a routine is missing one of the shared reading statements");
});

// ── parseJsonArg ────────────────────────────────────────────────────────────────────────────────────
// The extraction under task gap-routine-semantic-dedup-scan-near-25 (semantic-dedup-scan finding
// `near-25`, runId `semantic-dedup-scan-1791142275270`, verdict `real-duplication`, suggestedAction
// `extract`): five entry points carried the same quote-strip-then-JSON.parse body, differing only in
// HOW a parse failure surfaced. These pin the PARSE RULE and the ERROR CONTRACT each call site
// inherited (not just "it compiles"), plus the mechanical single-source ratchet.

test("parseJsonArg: strips ONE layer of matching single/double quotes, then parses", () => {
  assert.deepEqual(parseJsonArg("'{\"a\":1}'"), { a: 1 }); // single-quoted arg => {"a":1}
  assert.deepEqual(parseJsonArg('"[1,2]"'), [1, 2]);
});

test("parseJsonArg: bare JSON (no surrounding quotes) parses unchanged", () => {
  assert.deepEqual(parseJsonArg('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonArg("[1,2]"), [1, 2]);
  assert.equal(parseJsonArg("3"), 3);
});

test("parseJsonArg: a MISMATCHED quote pair is not stripped (only a matching pair is)", () => {
  // `'{...}"` has a single opening and a double closing quote — neither arm fires, so the raw text
  // reaches JSON.parse and fails. Recorded so the strip is a known rule, not "strips any quotes".
  assert.throws(() => parseJsonArg("'{\"a\":1}\""), /invalid JSON argument/);
});

test("parseJsonArg: invalid JSON throws — the DEFAULT is a plain Error naming the raw arg", () => {
  let err;
  try {
    parseJsonArg("{not valid json");
  } catch (e) {
    err = e;
  }
  assert.ok(err instanceof Error);
  assert.equal(err.constructor, Error, "no factory ⇒ the base must not invent a typed error");
  assert.equal(err.code, undefined, "the default carries no `.code` — that is the caller's to supply");
  assert.match(err.message, /invalid JSON argument: \{not valid json/);
});

test("parseJsonArg: a supplied factory receives ('invalid-json', message) — the typed contract run-identity/stage-receipt depend on", () => {
  // This is the whole point of the factory parameter: run-identity's CLI pins `code: "invalid-json"`
  // (plugin/test/run-identity.test.mjs), so the shared body must hand the code AND the message to the
  // caller's error constructor rather than hardcoding either.
  const seen = [];
  const factory = (code, message) => {
    seen.push(code);
    const e = new Error(message);
    e.code = code;
    return e;
  };
  let err;
  try {
    parseJsonArg("'<bad>'", factory);
  } catch (e) {
    err = e;
  }
  assert.deepEqual(seen, ["invalid-json"]);
  assert.equal(err.code, "invalid-json");
  assert.match(err.message, /invalid JSON argument: '<bad>'/, "the message names the ORIGINAL raw arg, quotes intact");
});

test("parseJsonArg: the shared body lives in the base ONLY — the five former carriers carry no private copy", () => {
  // The mechanical statement of the finding, kept as a regression guard: if a carrier re-inlines the
  // body (or a sixth appears), this goes RED instead of quietly regrowing the duplication the routine
  // filed. The predicate is POSITIONAL (the exact strip statement), so a comment mentioning it — or
  // inner-wakeup-heartbeat.ts's unrelated same-named export (no quote-strip) — does not count.
  const STRIP = `if (s.startsWith("'") && s.endsWith("'")) s = s.slice(1, -1);`;
  const carriers = [
    "run-identity.ts",
    "stage-receipt.ts",
    "workflow-journal.ts",
    "execution-policy.ts",
    "finding-backpropagate.ts",
  ];

  const hits = (file) => fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8").split("\n").filter((l) => l.trim() === STRIP).length;

  for (const carrier of carriers) {
    assert.equal(hits(carrier), 0, `${carrier} re-inlined the parse body instead of importing parseJsonArg`);
  }
  assert.equal(hits("gate-script-base.ts"), 1, "the base must hold the body exactly once");

  // ... and each carrier must actually IMPORT the shared one (a carrier that merely deleted the
  // private copy without importing would still pass the count above, so this half is not redundant).
  for (const carrier of carriers) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, carrier), "utf8");
    assert.match(src, /import \{[^}]*\bparseJsonArg\b[^}]*\} from "\.\/gate-script-base\.ts"/, `${carrier} does not import parseJsonArg from the base`);
  }
});

test("parseJsonArg: deleting the shared export makes a consumer import fail (the mechanism is real)", () => {
  withTempDir("parsejsonarg-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { parseJsonArg } from "./gate-script-base.ts";\nconsole.log(parseJsonArg);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function parseJsonArg() { return {}; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── createSelftest ──────────────────────────────────────────────────────────────────────────────────
// The harness that replaced the 24 hand-written per-gate copies
// (semantic-dedup-scan finding `check-harness-three-incompatible-shapes`). Every assertion below is a
// VERBATIM output contract, because those outputs are what the copies produced and at least one is
// asserted by another test in the suite — a "cleaner" re-wording here would silently change a gate's
// published output. `flavor` names the observed spellings; it is a census, not a preference knob.

test("createSelftest flavor=counters: pass is silent, fail prints to STDERR, summary to STDOUT", () => {
  const st = createSelftest({ flavor: "counters", label: "demo-check" });
  const good = captureBoth(() => st.check("a-ok", true, "detail-that-passes-is-not-printed"));
  assert.equal(good.out(), "", "counters: a passing case prints nothing");
  assert.equal(good.err(), "");
  const bad = captureBoth(() => st.check("b-bad", false, "why"));
  assert.equal(bad.out(), "", "counters: FAIL goes to stderr, not stdout");
  assert.equal(bad.err(), "FAIL: b-bad — why\n");
  assert.deepEqual([st.pass, st.fail], [1, 1]);
  const rep = captureBoth(() => st.report());
  assert.equal(rep.value, false, "verdict is fail===0");
  assert.equal(rep.out(), "\ndemo-check --selftest: 1 passed, 1 failed\n");
  assert.equal(rep.err(), "", "the summary is a stdout line even when the verdict is fail");
});

test("createSelftest flavor=counters: an OMITTED detail renders as a bare FAIL line (no ' — ' suffix)", () => {
  const st = createSelftest({ flavor: "counters", label: "demo-check" });
  const { err } = captureBoth(() => st.check("no-detail", false));
  assert.equal(err(), "FAIL: no-detail\n");
});

test("createSelftest flavor=cases: PASS on stdout, FAIL on stderr, '\\nSELFTEST: …' summary on stdout", () => {
  const st = createSelftest({ flavor: "cases" });
  const good = captureBoth(() => st.check("g", true, "because"));
  assert.equal(good.out(), "SELFTEST PASS: g — because\n");
  assert.equal(good.err(), "");
  const bad = captureBoth(() => st.check("f", false, "nope"));
  assert.equal(bad.out(), "", "cases: a failing case does not also print a PASS line");
  assert.equal(bad.err(), "SELFTEST FAIL: f — nope\n");
  assert.equal(st.allPassed, false);
  const rep = captureBoth(() => st.report());
  assert.equal(rep.value, false);
  assert.equal(rep.out(), "\nSELFTEST: SOME FIXTURES FAILED\n");
});

test("createSelftest flavor=cases: the all-pass summary spelling is 'all fixture cases PASS'", () => {
  const st = createSelftest({ flavor: "cases" });
  st.check("g", true, "");
  const rep = captureBoth(() => st.report());
  assert.equal(rep.value, true);
  assert.equal(rep.out(), "\nSELFTEST: all fixture cases PASS\n");
});

test("createSelftest flavor=cases-period: summary carries the period AND the fail sentence goes to STDERR", () => {
  // external-dogfooding-check.ts / drivable-workspace-check.ts spell it this way, and
  // plugin/test/external-dogfooding-check.test.mjs matches /SELFTEST: all fixture cases PASS\./ —
  // so the period is load-bearing, not cosmetic.
  const pass = createSelftest({ flavor: "cases-period" });
  pass.check("g", true, "");
  const p = captureBoth(() => pass.report());
  assert.equal(p.value, true);
  assert.equal(p.out(), "SELFTEST: all fixture cases PASS.\n");

  const fail = createSelftest({ flavor: "cases-period" });
  fail.check("f", false, "x");
  const f = captureBoth(() => fail.report());
  assert.equal(f.value, false);
  assert.equal(f.out(), "", "cases-period: the fail sentence is NOT on stdout");
  assert.equal(f.err(), "SELFTEST: one or more fixture cases FAILED.\n");
});

test("createSelftest collectFailures/dumpFailuresJson: {name,detail} accumulated and dumped only on fail", () => {
  const st = createSelftest({ flavor: "cases", collectFailures: true, dumpFailuresJson: true });
  st.check("ok", true, "");
  st.check("bad-1", false, "first");
  st.check("bad-2", false, "second");
  assert.deepEqual(st.failures, [{ name: "bad-1", detail: "first" }, { name: "bad-2", detail: "second" }]);
  const rep = captureBoth(() => st.report());
  assert.equal(rep.value, false);
  assert.equal(
    rep.out(),
    "\nSELFTEST: SOME FIXTURES FAILED\n" + JSON.stringify({ ok: false, failures: [{ name: "bad-1", detail: "first" }, { name: "bad-2", detail: "second" }] }) + "\n",
  );

  const clean = createSelftest({ flavor: "cases", collectFailures: true, dumpFailuresJson: true });
  clean.check("ok", true, "");
  const c = captureBoth(() => clean.report());
  assert.equal(c.value, true);
  assert.equal(c.out(), "\nSELFTEST: all fixture cases PASS\n", "no JSON line when everything passed");
  assert.deepEqual(clean.failures, []);
});

// CONTROL — the one input where the retired copies DISAGREED. Two of the three shapes rendered an
// omitted `detail` differently: "cases" printed the literal `undefined` (the interpolated value of a
// missing argument), "counters" printed no suffix at all. A harness that "tidied" this into one
// spelling would change the published output of whichever shape it did not come from, so the two are
// asserted to be provably NON-interchangeable on this input and identical everywhere else.
test("CONTROL: an omitted detail is NOT a shared spelling — 'cases' says undefined, 'counters' says nothing", () => {
  const cases = createSelftest({ flavor: "cases" });
  const c = captureBoth(() => cases.check("omitted", false));
  const counters = createSelftest({ flavor: "counters", label: "demo" });
  const k = captureBoth(() => counters.check("omitted", false));
  assert.equal(c.err(), "SELFTEST FAIL: omitted — undefined\n");
  assert.equal(k.err(), "FAIL: omitted\n");
  assert.notEqual(c.err(), k.err(), "the two shapes must stay distinguishable on an omitted detail");
  // …and on a PRESENT detail the same input produces each shape's own (also different) spelling —
  // the divergence is in the prefix, not in the detail handling alone.
  const c2 = createSelftest({ flavor: "cases" });
  const c2o = captureBoth(() => c2.check("present", false, "d"));
  const k2 = createSelftest({ flavor: "counters", label: "demo" });
  const k2o = captureBoth(() => k2.check("present", false, "d"));
  assert.equal(c2o.err(), "SELFTEST FAIL: present — d\n");
  assert.equal(k2o.err(), "FAIL: present — d\n");
});

test("createSelftest: the verdict is a function of the INPUT, not the harness (RED control)", () => {
  // A harness whose verdict is constant would be structurally incapable of taking a false value
  // (hard rule 4). Both directions are asserted on the SAME harness instance shape.
  const failing = createSelftest({ flavor: "cases" });
  failing.check("x", false, "");
  assert.equal(captureBoth(() => failing.report()).value, false);
  const passing = createSelftest({ flavor: "cases" });
  passing.check("x", true, "");
  assert.equal(captureBoth(() => passing.report()).value, true);
});

// ── readJsonLines ───────────────────────────────────────────────────────────────────────────────────
// The ledger reader extracted from SEVEN private copies, none imported (semantic-dedup-scan finding
// `readjsonlines-seven-defs-three-behaviors`, .quay/routine-findings.jsonl, runId
// `semantic-dedup-scan-1790118332027`, verdict `real-duplication`, requested action `extract`):
//   obligation-ledger.ts / obligation-ledger-check.ts / psi-failure-correlation-check.ts /
//   psi-window-join.ts / freshness-producer-coverage-check.ts / ready-pool-check.ts / trend-check.ts
// Same four-part shape as the resolveRoot guard above — single-source ratchet, negative control,
// semantics of the rule the call sites inherited, and a CONTROL pinning the ONE input where the
// retired copies disagreed.

/** The 7 modules that carried a private copy. The last two still NAME the symbol in their export
 *  surface (`export { readJsonLines }`) — a re-export, not a re-implementation; the ratchet below is
 *  what keeps that distinction honest. */
const READ_JSON_LINES_CONSUMERS = [
  "obligation-ledger.ts",
  "obligation-ledger-check.ts",
  "psi-failure-correlation-check.ts",
  "psi-window-join.ts",
  "freshness-producer-coverage-check.ts",
  "ready-pool-check.ts",
  "trend-check.ts",
];

function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ── single source (the ratchet — a redefinition turns this RED) ─────────────────────────────────────

test("readJsonLines: defined exactly ONCE under plugin/scripts (gate-script-base.ts)", () => {
  const defs = scriptTsFiles().filter((f) => /\bfunction readJsonLines\b/.test(sourceOf(f)));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `readJsonLines must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

// ── negative control ────────────────────────────────────────────────────────────────────────────────

test("readJsonLines: none of the 7 former carriers re-defines it, and each IMPORTS the shared one", () => {
  for (const f of READ_JSON_LINES_CONSUMERS) {
    assert.doesNotMatch(sourceOf(f), /\bfunction readJsonLines\b/, `${f} must not redefine readJsonLines`);
    // Deleting the private copy without importing the shared one would still pass the line above, so
    // this half is not redundant — it is the half that distinguishes "extracted" from "deleted".
    assert.match(
      sourceOf(f),
      /import \{[^}]*\breadJsonLines\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import readJsonLines from the base`,
    );
  }
});

test("readJsonLines: deleting the shared export makes a consumer import fail (the mechanism is real)", () => {
  // The "删了不红 ⇒ 假" control, same as gap-b3's: a consumer importing an ABSENT named export must
  // fail to link, and the SAME consumer must link once the export exists.
  withTempDir("readjsonlines-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { readJsonLines } from "./gate-script-base.ts";\nconsole.log(readJsonLines);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function readJsonLines() { return []; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── semantics: the rule the 7 call sites now share ──────────────────────────────────────────────────

test("readJsonLines: absent / unreadable file ⇒ [] (fail-open, never a throw)", () => {
  withTempDir("readjsonlines-absent-", (dir) => {
    assert.deepEqual(readJsonLines(path.join(dir, "does-not-exist.jsonl")), []);
    // A DIRECTORY reads as EISDIR — still [] and still no throw.
    assert.deepEqual(readJsonLines(dir), []);
  });
});

test("readJsonLines: objects are returned; blank lines, malformed lines and non-object lines are skipped", () => {
  withTempDir("readjsonlines-semantics-", (dir) => {
    const file = path.join(dir, "ledger.jsonl");
    fs.writeFileSync(
      file,
      [
        '{"a":1}',
        "",
        "   ",
        '{"b":2}',
        "{oops not json",
        "42",
        '"a bare string"',
        "null",
        "true",
        "[1,2]",
        '{"c":3}',
      ].join("\n") + "\n",
    );
    assert.deepEqual(readJsonLines(file), [{ a: 1 }, { b: 2 }, { c: 3 }]);
  });
});

test("readJsonLines: a CRLF carrier yields the same rows as an LF one", () => {
  withTempDir("readjsonlines-crlf-", (dir) => {
    const lf = path.join(dir, "lf.jsonl");
    const crlf = path.join(dir, "crlf.jsonl");
    fs.writeFileSync(lf, '{"a":1}\n{"b":2}\n');
    fs.writeFileSync(crlf, '{"a":1}\r\n{"b":2}\r\n');
    assert.deepEqual(readJsonLines(crlf), readJsonLines(lf));
    assert.deepEqual(readJsonLines(crlf), [{ a: 1 }, { b: 2 }]);
  });
});

// ── CONTROL: the ONE input where the retired copies disagreed ───────────────────────────────────────

test("CONTROL: a top-level non-object line is where the retired copies diverged — and they agree everywhere else", () => {
  // The three retired behaviors, spelled out verbatim (from the 7 copies, before extraction):
  //   A: split("\n")  + NO guard                                      (4 copies)
  //   B: split(/\r?\n/) + `v && typeof v === "object"` — a TRUTHY check, so it admits ARRAYS  (2 copies)
  //   C: split("\n")  + `typeof r === "object" && r !== null && !Array.isArray(r)`  (1 copy)
  const parseWith = (text, splitRe, guard) => {
    const out = [];
    for (const line of text.split(splitRe)) {
      if (!line.trim()) continue;
      try {
        const v = JSON.parse(line);
        if (guard(v)) out.push(v);
      } catch {
        /* skip */
      }
    }
    return out;
  };
  const variantA = (t) => parseWith(t, "\n", () => true);
  const variantB = (t) => parseWith(t, /\r?\n/, (v) => v && typeof v === "object");
  const variantC = (t) => parseWith(t, "\n", (v) => typeof v === "object" && v !== null && !Array.isArray(v));

  // The decision under test: the canonical reader keeps C's guard, so `null`/`42`/`"x"` — which A and
  // B returned under a `Record<string, unknown>[]` return type every caller then indexes fields off —
  // are no longer rows.
  const nonObjects = "null\n42\n\"x\"\n[1,2]\ntrue\n";
  assert.deepEqual(variantA(nonObjects), [null, 42, "x", [1, 2], true], "A kept every non-object");
  assert.deepEqual(variantB(nonObjects), [[1, 2]], "B's truthy check kept the ARRAY (typeof [] === 'object')");
  assert.deepEqual(readJsonLines(fileOf(nonObjects)), [], "the canonical reader keeps none of them");
  // ...so the three are provably NON-interchangeable on this input — this test would fail if the
  // extraction had silently picked either permissive copy as the base.
  assert.notDeepEqual(variantA(nonObjects), variantB(nonObjects));
  assert.notDeepEqual(variantB(nonObjects), variantC(nonObjects));

  // ...and they AGREE on every input a real ledger writer can produce (an object per line, or a
  // corrupt/blank line), so the divergence is exactly one input wide and cannot be hiding a second.
  for (const input of [
    "",
    "\n",
    '{"a":1}\n',
    '{"a":1}\n{"b":2}\n',
    '{"a":1}\n\n{"b":2}\n',
    '{"a":1}\n{oops\n{"b":2}\n',
    '{"a":1}\r\n{"b":2}\r\n',
    '{"perFile":[1,2],"state":"red"}\n',
  ]) {
    assert.deepEqual(variantA(input), variantC(input), `A vs C diverged on ${JSON.stringify(input)}`);
    assert.deepEqual(variantB(input), variantC(input), `B vs C diverged on ${JSON.stringify(input)}`);
    assert.deepEqual(readJsonLines(fileOf(input)), variantC(input), `canonical vs C diverged on ${JSON.stringify(input)}`);
  }
});

test("CONTROL: the CRLF axis does NOT change the row set — the finding's CRLF clause does not reproduce", () => {
  // The finding's text says "a CRLF ledger yields different rows per caller". READ + MEASURED
  // 2026-09-22: that clause does NOT reproduce. `JSON.parse` treats a trailing `\r` as JSON
  // whitespace (the grammar's ws includes CR), and the blank-line test is `.trim()`-based, so both
  // split strategies return the same rows for every CRLF input. The two calls below are the direct
  // measurement; the loop is the general statement.
  assert.deepEqual(JSON.parse('{"a":1}\r'), { a: 1 }, "a trailing CR is JSON whitespace, not a parse error");
  const crlf = '{"a":1}\r\n{"b":2}\r\n';
  assert.deepEqual(parseRowsWithSplit(crlf, "\n"), parseRowsWithSplit(crlf, /\r?\n/));
  for (const text of ["", "\n", "\r\n", '{"a":1}\r\n', '{"a":1}\r\n\r\n{"b":2}\r\n', '{"a":1}\r\r\n', "42\r\n"]) {
    assert.deepEqual(
      parseRowsWithSplit(text, "\n"),
      parseRowsWithSplit(text, /\r?\n/),
      `the two split strategies diverged on ${JSON.stringify(text)} — the finding's clause would then be real`,
    );
  }
  // The canonical reader still takes the WIDER split: harmless (proved by the loop above) and it makes
  // the CRLF tolerance explicit rather than an accident of JSON.parse's whitespace rule.
  assert.deepEqual(readJsonLines(fileOf(crlf)), [{ a: 1 }, { b: 2 }]);
});

// ── readJsonLines(file, accept) — the record-admission predicate ────────────────────────────────────
// semantic-dedup-scan finding `jsonl-reader-predicate-trio` (runId
// `semantic-dedup-scan-1797939510011`): the ONLY variable among three per-carrier readers was the
// admission predicate, so it is a parameter of this one reader. The two arms below pin both directions
// — default keeps every object (no accidental narrowing of the 7 existing callers ⇒ `R`) and a
// predicate genuinely filters (⇒ `¬R`, so the parameter is not a decorative no-op).

test("readJsonLines(file, accept): default predicate keeps every object row (caller-compat, no narrowing)", () => {
  const file = fileOf('{"a":1}\n{"b":2}\n42\n{oops\n');
  assert.deepEqual(readJsonLines(file), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(readJsonLines(file, () => true), [{ a: 1 }, { b: 2 }]);
});

test("readJsonLines(file, accept): the predicate is a REAL filter (negative control — dropping it changes the row set)", () => {
  const file = fileOf('{"kind":"keep","n":1}\n{"kind":"drop","n":2}\n{"n":3}\n');
  assert.deepEqual(
    readJsonLines(file, (r) => r.kind === "keep").map((r) => r.n),
    [1],
  );
  // Without the predicate the same carrier yields 3 rows — so the assertion above is not vacuous.
  assert.equal(readJsonLines(file).length, 3);
  // The always-on non-object guard runs BEFORE the predicate: a predicate that would accept a
  // primitive can never make one a row.
  const prim = fileOf("42\n");
  assert.deepEqual(readJsonLines(prim, () => true), []);
});


// The SAME routine run that filed the finding behind the block above also emitted
// `readjsonllines-load-bearing-unparseable-sentinel` (runId semantic-dedup-scan-1790118332027) for a
// DIFFERENT symbol — `readJsonlLines` (note the extra `l`) — and then
// `byte-identical-body` (runId semantic-dedup-scan-1790592211995, verdict `real-duplication`) for its
// TWO private copies, with requested action `extract the counting variant; do NOT point both at
// readJsonLines whose fail-open form loses the malformed row`.
//
// So the disposition is: EXTRACT the pair into this same base (dedup), while keeping it a SEPARATE
// reader from `readJsonLines` (do not fold). The divergence stays load-bearing on two axes — absent
// file ⇒ `null` not `[]`; corrupt line ⇒ a `{__unparseable:true}` placeholder ROW not a skip — and
// folding the pair in would make `rows.some(r => r.__unparseable)` permanently false and silently
// pass two checkers (硬规则 3b — a judge that cannot read its input must not return the value shaped
// like "qualified").
//
// This test is the mechanical form of that boundary: the extraction is pinned as single-source +
// imported, AND the fold is pinned as forbidden. A later dedup pass that folds the pair in goes RED
// here instead of quietly disarming two checkers.

/** The two modules that carried a byte-identical private copy of `readJsonlLines`. */
const SENTINEL_READERS = ["direct-to-develop-bypass-check.ts", "fan-in-ff-protocol-check.ts"];

test("readJsonlLines: defined exactly ONCE under plugin/scripts (gate-script-base.ts)", () => {
  const defs = scriptTsFiles().filter((f) => /\bfunction readJsonlLines\b/.test(sourceOf(f)));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `readJsonlLines must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("readJsonlLines: neither former carrier re-defines it, and each IMPORTS the shared one", () => {
  for (const f of SENTINEL_READERS) {
    const src = sourceOf(f);
    assert.doesNotMatch(src, /\bfunction readJsonlLines\b/, `${f} must not redefine readJsonlLines`);
    // Deleting the private copy without importing the shared one would still pass the line above, so
    // this half is not redundant — it is the half that distinguishes "extracted" from "deleted".
    assert.match(
      src,
      /import \{[^}]*\breadJsonlLines\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import readJsonlLines from the base`,
    );
    // ...and the fold is still forbidden: importing the LINE-DROPPING reader would disarm the
    // `__unparseable` branch its callers test for. (The name is a prefix of the other, so this regex
    // is what keeps the census exact.)
    assert.doesNotMatch(
      src,
      // `\b` after `readJsonLines` is what keeps this exact: it does NOT match the `readJsonlLines`
      // import the assertion above requires (`s`→`l` is not a word boundary).
      /import \{[^}]*\breadJsonLines\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} must NOT be folded onto the line-dropping reader — that would disarm its unparseable check`,
    );
    // The sentinel stays consumed at the call sites (the branch the fold would kill).
    assert.match(src, /__unparseable/, `${f} must keep the __unparseable branch its callers test for`);
  }
  // ...and the two symbols are genuinely different names, which is why the census has to be exact:
  assert.notEqual("readJsonlLines", "readJsonLines");
});

test("readJsonlLines: absent / unreadable-by-absence file ⇒ null (NOT [], the deliberate divergence)", () => {
  withTempDir("readjsonllines-absent-", (dir) => {
    // The whole point of the sibling: `null` says "no carrier", `[]` (what readJsonLines gives) says
    // "carrier present but empty". The two callers branch on exactly this.
    assert.equal(readJsonlLines(path.join(dir, "does-not-exist.jsonl")), null);
    assert.notDeepEqual(readJsonlLines(path.join(dir, "does-not-exist.jsonl")), readJsonLines(path.join(dir, "does-not-exist.jsonl")));
  });
});

test("readJsonlLines: a corrupt line ⇒ a {__unparseable:true} PLACEHOLDER ROW, so row↔line counts stay comparable", () => {
  withTempDir("readjsonllines-sentinel-", (dir) => {
    const file = path.join(dir, "lock-events.jsonl");
    const lines = [
      '{"event":"acquire"}',
      "",                       // blank — skipped, by design (not a line a writer produces)
      "{oops not json",         // corrupt — the sentinel
      '{"event":"release"}',
    ];
    fs.writeFileSync(file, lines.join("\n") + "\n");
    const rows = readJsonlLines(file);
    assert.deepEqual(rows, [{ event: "acquire" }, { __unparseable: true }, { event: "release" }]);
    assert.equal(rows.some((r) => r && r.__unparseable), true, "the branch the callers test for is live");
    // THE control for this reader's reason to exist: the shared line-dropping reader returns the SAME
    // two rows with NO sentinel ⇒ `rows.some(r => r.__unparseable)` is permanently false there. That
    // is the disarm the boundary above forbids, measured rather than asserted.
    assert.deepEqual(readJsonLines(file), [{ event: "acquire" }, { event: "release" }]);
    assert.equal(readJsonLines(file).some((r) => r && r.__unparseable), false, "…and the fold would kill the branch");
  });
});

/** The retired permissive parse (no guard) — the row set a split strategy alone produces. */
function parseRowsWithSplit(text, splitRe) {
  const out = [];
  for (const line of text.split(splitRe)) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* skip */
    }
  }
  return out;
}

/** Write `text` to a scratch ledger and hand back its path. ⛔ These dirs are NOT left behind: an
 *  un-removed temp dir per assertion is how /tmp accumulated thousands of stale fixture trees here. */
const SCRATCH_DIRS = [];
process.on("exit", () => {
  for (const d of SCRATCH_DIRS) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* best-effort at exit */
    }
  }
});
function fileOf(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "readjsonlines-fixture-"));
  SCRATCH_DIRS.push(dir);
  const file = path.join(dir, "ledger.jsonl");
  fs.writeFileSync(file, text);
  return file;
}

// ── readJsonOrNull — the whole-file parse-or-null reader, extracted ─────────────────────────────────
// semantic-dedup-scan finding `read-current-state-duplicate` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1791536153223`, kind `byte-identical-body`, verdict `real-duplication`,
// requested action `merge into one shared readJsonOrNull`) named TWO byte-identical private readers:
// mirror-full-suite-state.ts's `readCurrentState` and red-window-triage.ts's `readState`. Both now
// read through the base. `readCurrentState` stays EXPORTED (worker-fan-in.ts / worker-driver.ts / the
// mirror test import it by that name) but delegates; `readState` was private and is gone.
//
// architecture-analysis finding `dup-readjson-private-pair-host-doctor-host-parity` named two MORE
// private copies (`readJson` in host-doctor.ts and host-parity-check.ts, identical body, differing
// only in the parameter name); the same body was also still inlined in suite-state-trigger.ts. All
// three now read through the base, and the guard below is the CLASS predicate — it is driven by the
// carrier list, so a future copy is a one-line addition here, not a new test.

/** Every module that carried a byte-identical private copy of the parse-or-null reader. */
const PARSE_OR_NULL_CARRIERS = [
  "mirror-full-suite-state.ts",
  "red-window-triage.ts",
  "host-doctor.ts",
  "host-parity-check.ts",
  "suite-state-trigger.ts",
];

test("readJsonOrNull: defined exactly ONCE under plugin/scripts (gate-script-base.ts)", () => {
  const defs = scriptTsFiles().filter((f) => /\bfunction readJsonOrNull\b/.test(sourceOf(f)));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `readJsonOrNull must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("readJsonOrNull: no former carrier re-inlines the body, and each IMPORTS the shared one", () => {
  for (const f of PARSE_OR_NULL_CARRIERS) {
    const src = sourceOf(f);
    // The extracted BODY — not the symbol — is what must be gone: a carrier may keep its own name
    // as a delegating shim (mirror does), but re-typing `JSON.parse(fs.readFileSync(…))` is the drift.
    assert.doesNotMatch(
      src,
      /JSON\.parse\(fs\.readFileSync\(/,
      `${f} must not keep a private parse-or-null body (import readJsonOrNull instead)`,
    );
    // ⛔ The predicate above is NOT the whole class: the host-doctor/host-parity copies parsed a
    // `readText()` result, so `/JSON\.parse\(fs\.readFileSync\(/` never matched them even before they
    // were merged (verified on the pre-fix sources — hard rule 2's "dry-run on a known-true sample").
    // The named declaration is the other observable shape, and it is the one the finding named.
    // ⚠️ Limit, stated so a green run is not over-read (hard rule 3b): this is a name+shape predicate,
    // not a parser — a copy under some other name would pass both halves and must be caught by the
    // instrument (archguard), not by this guard.
    assert.doesNotMatch(
      src,
      /\bfunction\s+readJson\b/,
      `${f} declares a private readJson; import readJsonOrNull from the base instead`,
    );
    // Quote style is not the subject: the three architecture-analysis carriers import with single
    // quotes, the two semantic-dedup-scan ones with double. Pinning one style would have made this
    // half of the guard pass for the wrong reason (hard rule 2 — judge the import, not its spelling).
    assert.match(
      src,
      /import \{[^}]*\breadJsonOrNull\b[^}]*\} from ["']\.\/gate-script-base\.ts["']/,
      `${f} does not import readJsonOrNull from the base`,
    );
  }
  // The public name the two shipped consumers (worker-fan-in.ts / worker-driver.ts) import is kept.
  assert.match(
    sourceOf("mirror-full-suite-state.ts"),
    /export function readCurrentState\b/,
    "readCurrentState is still the exported name its callers import (a delegating shim, not a rename)",
  );
});

test("readJsonOrNull: a directory (EISDIR) is unreadable ⇒ null, not a throw (the contract the two callers branch on)", () => {
  withTempDir("readjsonornull-unreadable-", (dir) => {
    assert.equal(readJsonOrNull(dir), null);
  });
});

test("readJsonOrNull: parses a JSON document; absent / corrupt / empty ⇒ null", () => {
  withTempDir("readjsonornull-semantics-", (dir) => {
    const good = path.join(dir, "state.json");
    fs.writeFileSync(good, JSON.stringify({ state: "green", finishedAt: 42 }));
    assert.deepEqual(readJsonOrNull(good), { state: "green", finishedAt: 42 }, "a whole JSON document parses");

    // Absent, corrupt and empty all read as the SAME `null` — that is exactly the callers' contract
    // ("no usable state on disk ⇒ treat as absent and write fresh"), NOT a three-way distinction.
    assert.equal(readJsonOrNull(path.join(dir, "absent.json")), null, "absent file ⇒ null");
    const bad = path.join(dir, "bad.json");
    fs.writeFileSync(bad, "{not json");
    assert.equal(readJsonOrNull(bad), null, "corrupt JSON ⇒ null");
    const empty = path.join(dir, "empty.json");
    fs.writeFileSync(empty, "");
    assert.equal(readJsonOrNull(empty), null, "empty file ⇒ null (JSON.parse throws on '')");
  });
});

test("readJsonOrNull: deleting the shared export makes a consumer import fail (the mechanism is real)", () => {
  withTempDir("readjsonornull-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { readJsonOrNull } from "./gate-script-base.ts";\nconsole.log(readJsonOrNull);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function readJsonOrNull() { return null; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── git: the fail-closed runner is a single source (finding `git-helper-collector-gate`) ───────────
//
// The finding (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1790995446200`,
// verdict real-duplication, suggestedAction extract) named a byte-identical private
// `git(args, cwd): GitResult` in build-evidence-collector.ts / build-evidence-gate.ts. Both copies
// now import it from gate-script-base.ts (this file lives next to the `readJsonLines` /
// `readJsonlLines` single-source ratchets above — same shape).
//
// ⚠️ The pin keys on the CONTRACT, not the bare name `git`: other plugin/scripts files legitimately
// define a `git()` with a DIFFERENT signature/contract (release-branch-janitor.ts /
// release-reading-sandbox.ts take `(cwd, args)`, spawnSync, and return a status triple) — a
// name-based `function git(` scan would sweep them in and read a false two-definition red.
const FAIL_CLOSED_GIT_RE = /function git\(args: string\[\], cwd: string\): GitResult \{/;
const GIT_FORMER_CARRIERS = ["build-evidence-collector.ts", "build-evidence-gate.ts"];

test("git: the fail-closed (args, cwd) runner is defined exactly ONCE under plugin/scripts", () => {
  const defs = scriptTsFiles().filter((f) => FAIL_CLOSED_GIT_RE.test(sourceOf(f)));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `the fail-closed git runner must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("git: neither former carrier re-defines it, and each IMPORTS the shared one", () => {
  for (const f of GIT_FORMER_CARRIERS) {
    assert.doesNotMatch(sourceOf(f), FAIL_CLOSED_GIT_RE, `${f} must not redefine the fail-closed git runner`);
    // Deleting the private copy without importing the shared one would still pass the line above, so
    // this half is not redundant — it distinguishes "extracted" from "deleted" (same shape as the
    // readJsonLines negative control above).
    assert.match(
      sourceOf(f),
      /import \{[^}]*\bgit\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import git from the base`,
    );
  }
});

test("git: success / empty-diff / failure are three DISTINGUISHABLE outcomes (硬规则 3b)", () => {
  // success — a real repo resolves a 40-hex sha.
  const ok = git(["rev-parse", "HEAD"], SCRIPTS_DIR);
  assert.equal(ok.ok, true, `rev-parse must succeed: ${ok.error ?? ""}`);
  assert.match(ok.stdout, /^[0-9a-f]{40}$/);
  assert.equal(ok.error, undefined);
  // a legitimately EMPTY diff is NOT a failure — ok:true with empty stdout.
  const empty = git(["diff", "--numstat", "HEAD..HEAD"], SCRIPTS_DIR);
  assert.equal(empty.ok, true);
  assert.equal(empty.stdout, "");
  // a git command that CANNOT RUN is ok:false + error — distinguishable from the empty arm above.
  // If these two ever collapse to the same shape, the collector's fail-closed derivation is a lie.
  const bad = git(["rev-parse", "HEAD"], path.join(os.tmpdir(), "definitely-not-a-repo-xyz"));
  assert.equal(bad.ok, false);
  assert.equal(bad.stdout, "");
  assert.ok(bad.error, "a failed invocation must carry an error message");
});

test("git: deleting the shared export makes a consumer import fail (the mechanism is real)", () => {
  withTempDir("git-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { git } from "./gate-script-base.ts";\nconsole.log(git);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function git() { return {}; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── git: the THROWING `(args, cwd): string` form is gone (finding `ident-fcdeccc5d81b054c`) ─────────
//
// run-identity.ts / stage-receipt.ts each carried a byte-identical private
// `function git(args: string[], cwd: string): string` that THREW on failure (routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1791142275270`, verdict real-duplication,
// suggestedAction extract). Both now import the fail-closed `git` above, and their sibling
// `deriveWorkflowSourceCommit` (also byte-identical) collapsed into `gitLastCommitForPath`. The pin
// keys on the THROWING signature — a bare `function git(` scan would sweep in the legitimately
// different-contract `git()` definitions elsewhere under plugin/scripts (phase-declare.ts,
// dev-stats-collect.ts, …) and read a false red.
const THROWING_GIT_RE = /function git\(args: string\[\], cwd: string\): string \{/;
const GIT_THROWING_FORMER_CARRIERS = ["run-identity.ts", "stage-receipt.ts"];

test("git: the throwing (args, cwd): string form has NO remaining definition under plugin/scripts", () => {
  const defs = scriptTsFiles().filter((f) => THROWING_GIT_RE.test(sourceOf(f)));
  assert.deepEqual(defs, [], `no file may keep the throwing git form; found: ${defs.length ? defs.join(", ") : "none"}`);
});

test("git: both throwing-form former carriers now IMPORT the shared fail-closed runner", () => {
  for (const f of GIT_THROWING_FORMER_CARRIERS) {
    assert.doesNotMatch(sourceOf(f), THROWING_GIT_RE, `${f} must not redefine the throwing git form`);
    // Deleting the private copy without importing the shared one would still pass the line above, so
    // this half distinguishes "extracted" from "deleted" (same shape as the GitResult pair above).
    assert.match(
      sourceOf(f),
      /import \{[^}]*\bgit\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import git from the base`,
    );
  }
});

// ── deriveBaseCommit: the `rev-parse HEAD` answerer is a single source ──────────────────────────────
//
// run-identity.ts / stage-receipt.ts each carried a byte-identical EIGHT-LINE private
// `deriveBaseCommit(cwd)` — the same `git(["rev-parse","HEAD"], cwd)` call, the same
// `ok:false ⇒ throw` fold, the same `base-commit-unresolved` code — differing ONLY in the error
// constructor (`identityError` / `receiptError`) and the message noun (routine `semantic-dedup-scan`,
// finding `derivebasecommit-pair`, runId `semantic-dedup-scan-1797167444623`, verdict
// real-duplication, suggestedAction extract). The dedup seam is `makeError(code, message)`: the body
// lives once here, the caller keeps its OWN error type (identical shape to `parseJsonArg` above).
//
// The pin keys on the EXTRACTED signature — `function deriveBaseCommit(cwd: string): string` (the
// old private form) and `function deriveBaseCommit(cwd: string, makeError…` (a re-copied shared
// form) are both caught, so this cannot go vacuous by re-introducing either shape.
const DERIVE_BASE_COMMIT_RE = /function deriveBaseCommit\(cwd: string(?:, makeError: BaseCommitErrorFactory)?\): string \{/;
const DERIVE_BASE_COMMIT_FORMER_CARRIERS = ["run-identity.ts", "stage-receipt.ts"];

test("deriveBaseCommit: defined exactly ONCE under plugin/scripts (the shared factory seam)", () => {
  const defs = scriptTsFiles().filter((f) => DERIVE_BASE_COMMIT_RE.test(sourceOf(f)));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `deriveBaseCommit must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
  // The predicate is not vacuous: it MATCHES the pre-extraction private body (hard rule 2 — a ratchet
  // whose predicate cannot match the defect it retires is a green light that measures nothing).
  assert.match("function deriveBaseCommit(cwd: string): string {\n  return \"\";\n}", DERIVE_BASE_COMMIT_RE);
});

test("deriveBaseCommit: neither former carrier re-defines it, and each IMPORTS the shared one", () => {
  for (const f of DERIVE_BASE_COMMIT_FORMER_CARRIERS) {
    assert.doesNotMatch(sourceOf(f), DERIVE_BASE_COMMIT_RE, `${f} must not redefine deriveBaseCommit`);
    // Distinguishes "extracted" from "deleted": the private body is gone AND a call site survives
    // bound to the shared import.
    assert.match(
      sourceOf(f),
      /import \{[^}]*\bderiveBaseCommit\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import deriveBaseCommit from the base`,
    );
  }
});

test("deriveBaseCommit: resolves a real repo's HEAD — the trimmed 40-hex sha, same as git()", () => {
  const head = deriveBaseCommit(SCRIPTS_DIR, (code, message) => Object.assign(new Error(message), { code }));
  assert.match(head, /^[0-9a-f]{40}$/);
  assert.equal(head, git(["rev-parse", "HEAD"], SCRIPTS_DIR).stdout);
});

test("deriveBaseCommit: an unbindable cwd THROWS through the CALLER's factory, never returns \"\"", () => {
  // Hard rule 3b: "git could not answer" must not be shaped like a commit value. The factory identity
  // is what proves the seam is caller-owned — a base-internal `new Error` would fail the instanceof.
  class IdentityStyleError extends Error {}
  const makeError = (code, message) => Object.assign(new IdentityStyleError(message), { code });
  assert.throws(
    () => deriveBaseCommit(path.join(os.tmpdir(), "definitely-not-a-repo-derivebasecommit-xyz"), makeError),
    (err) => {
      assert.ok(err instanceof IdentityStyleError, "the thrown error must be the CALLER's type");
      assert.equal(err.code, "base-commit-unresolved");
      assert.match(err.message, /git rev-parse HEAD failed in /);
      return true;
    },
  );
});

test("deriveBaseCommit: deleting the shared export makes a consumer import fail (the mechanism is real)", () => {
  withTempDir("derivebasecommit-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { deriveBaseCommit } from "./gate-script-base.ts";\nconsole.log(deriveBaseCommit);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function deriveBaseCommit() { return \"\"; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── codedError: the structured-`.code` Error constructor is a single source ───────────────────────
//
// run-identity.ts / stage-receipt.ts each carried a byte-identical private
// `function <name>(code, message): Error & { code: string }` (`identityError` / `receiptError`) that
// built `new Error(message)` and attached `.code` (routine `semantic-dedup-scan`, finding
// `identityerror-receipterror`, runId `semantic-dedup-scan-1798285183206`, verdict real-duplication,
// suggestedAction merge). Both private copies are gone; the body lives ONCE in gate-script-base.ts and
// both modules import it — the same factory seam `parseJsonArg` / `deriveBaseCommit` above consume.
//
// The pin keys on the STRUCTURE (signature + three-statement body), not on either retired name:
// `plugin/scripts/workflow-journal.ts`'s `journalJsonError` is a deliberately different contract
// ((code, message) => new Error of `${code}: ${message}`, no `.code` property) and must NOT match.
const CODED_ERROR_STRIP_WS = (s) => s.replace(/\s+/g, "");
const CODED_ERROR_RE =
  /function\w+\(code:string,message:string\):Error&\{code:string\}\{const\w+=newError\(message\)asError&\{code:string\};\w+\.code=code;return\w+;\}/;
const CODED_ERROR_FORMER_CARRIERS = ["run-identity.ts", "stage-receipt.ts"];

/** The two pre-extraction private bodies, verbatim from `develop` at the commit before this finding
 *  was disposed. Known-true samples for the predicate — if it stops matching this idiom it goes RED
 *  here instead of silently passing (硬规则 4c: an always-true ratchet measures nothing). */
const CODED_ERROR_SAMPLES = [
  `function identityError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}`,
  `function receiptError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}`,
];

test("codedError: the predicate MATCHES the pre-extraction private bodies (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of CODED_ERROR_SAMPLES.entries()) {
    assert.match(
      CODED_ERROR_STRIP_WS(sample),
      CODED_ERROR_RE,
      `the scan would have MISSED pre-extraction carrier sample #${i + 1} — the ratchet is vacuous`,
    );
  }
  // Negative half: a neighbouring but DIFFERENT contract must not match, or the ratchet reds on
  // legitimate code and gets "fixed" by weakening it.
  assert.doesNotMatch(
    CODED_ERROR_STRIP_WS("const journalJsonError = (code: string, message: string) => new Error(`${code}: ${message}`);"),
    CODED_ERROR_RE,
    "a message-prefixing arrow with no `.code` property must not match",
  );
});

test("codedError: the structured-code Error constructor is defined exactly ONCE under plugin/scripts", () => {
  const defs = scriptTsFiles().filter((f) => CODED_ERROR_RE.test(CODED_ERROR_STRIP_WS(sourceOf(f))));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `the codedError body must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("codedError: neither former carrier re-defines the body, and each IMPORTS the shared one", () => {
  for (const f of CODED_ERROR_FORMER_CARRIERS) {
    assert.doesNotMatch(
      CODED_ERROR_STRIP_WS(sourceOf(f)),
      CODED_ERROR_RE,
      `${f} must not re-define the structured-code Error body`,
    );
    // Distinguishes "extracted" from "deleted": the private body is gone AND a bound import survives.
    assert.match(
      sourceOf(f),
      /import \{[^}]*\bcodedError\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import codedError from the base`,
    );
  }
});

test("codedError: returns an Error carrying the given code and message (same observable shape as the retired copies)", () => {
  const err = codedError("some-code", "some message");
  assert.ok(err instanceof Error, "must be a real Error");
  assert.equal(err.code, "some-code");
  assert.equal(err.message, "some message");
  // Differential oracle: the retired private body's observable shape.
  const legacy = new Error("some message");
  legacy.code = "some-code";
  assert.deepEqual(
    { name: err.name, message: err.message, code: err.code },
    { name: legacy.name, message: legacy.message, code: legacy.code },
  );
});

// ── serializeSortedJson: the canonical-JSON serializer is a single source ───────────────────────────
//
// The finding (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1791631645924`, verdict
// `real-duplication`, suggestedAction `extract`) named `serializeIdentity` (run-identity.ts) and
// `serializeReceipt` (stage-receipt.ts) as a character-identical body under two names. Both are now
// delegations, and the carrier sweep the repo's principle-5b requires turned up a THIRD copy inlined
// in execution-policy.ts's `bindPolicyHash` — so the ratchet below covers three former carriers, not
// the two the finding named.
//
// ⚠️ The pin keys on the STRUCTURE, not on any identifier — and that is not stylistic. The three
// carriers spelled the body with DIFFERENT names (`value` vs `v`, `sorted[key]` vs `sorted[k]`,
// `nk` vs `k`, and execution-policy's inner `for` had no braces). A first draft of this regex keyed
// on `v` + `sorted[key]` and matched gate-script-base.ts while matching NONE of the pre-extraction
// carriers — an always-true-in-the-wrong-direction ratchet, i.e. one that would not have caught the
// duplication it exists to prevent (硬规则 4c: 判据恒真但什么也没验到，与「验过了」同形). The
// `SORTED_COPY_SAMPLES` control below is what keeps that from recurring: the predicate is dry-run
// against the three ORIGINAL bodies on every run, so a regex that stops matching the real idiom goes
// RED here instead of silently passing.
//
// Files legitimately NOT matched, deliberately: build-evidence-manifest.ts's `manifestRefForReceipt`
// sorts top-level keys only (no nested level) and execution-policy.ts's own `serializePolicy` sorts
// RECURSIVELY. Those are different contracts, deliberately NOT folded — a recursive sort would
// re-hash every existing stage receipt's contentHash — so the idiom is matched, never the name.
const SORTED_COPY_STRIP_WS = (s) => s.replace(/\s+/g, "");
const SORTED_COPY_RE =
  /if\(\w+&&typeof\w+==="object"&&!Array\.isArray\(\w+\)\)\{const\w+:Record<string,unknown>=\{\};for\(const\w+ofObject\.keys\(\w+asRecord<string,unknown>\)\.sort\(\)\)\{?\w+\[\w+\]=\(\w+asRecord<string,unknown>\)\[\w+\];\}?\w+\[\w+\]=\w+;\}else\{\w+\[\w+\]=\w+;\}/;
const SORTED_JSON_FORMER_CARRIERS = ["run-identity.ts", "stage-receipt.ts", "execution-policy.ts"];

/** The three pre-extraction bodies, verbatim from `develop` at the commit before this finding was
 *  disposed (read with `git show develop:plugin/scripts/<f>`). Known-true samples for the predicate. */
const SORTED_COPY_SAMPLES = [
  `  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(identity).sort()) {
    const value = (identity as Record<string, unknown>)[key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested: Record<string, unknown> = {};
      for (const k of Object.keys(value as Record<string, unknown>).sort()) {
        nested[k] = (value as Record<string, unknown>)[k];
      }
      sorted[key] = nested;
    } else {
      sorted[key] = value;
    }
  }`,
  `    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(copy).sort()) {
      const v = copy[k];
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const nested: Record<string, unknown> = {};
        for (const nk of Object.keys(v as Record<string, unknown>).sort()) nested[nk] = (v as Record<string, unknown>)[nk];
        sorted[k] = nested;
      } else {
        sorted[k] = v;
      }
    }`,
];

test("serializeSortedJson: the predicate MATCHES the pre-extraction bodies (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of SORTED_COPY_SAMPLES.entries()) {
    assert.match(
      SORTED_COPY_STRIP_WS(sample),
      SORTED_COPY_RE,
      `the scan would have MISSED pre-extraction carrier sample #${i + 1} — the ratchet is vacuous`,
    );
  }
  // The negative half of the same dry run: the two deliberately-divergent neighbours must NOT match,
  // or the ratchet would red on legitimate code and get "fixed" by weakening it.
  const recursiveSort = `if (Array.isArray(v)) return v.map(sortValue);
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) o[k] = sortValue((v as Record<string, unknown>)[k]);
      return o;
    }`;
  assert.doesNotMatch(SORTED_COPY_STRIP_WS(recursiveSort), SORTED_COPY_RE, "the recursive variant must not match");
});

test("serializeSortedJson: the two-level sorted-copy body is defined exactly ONCE under plugin/scripts", () => {
  const defs = scriptTsFiles().filter((f) => SORTED_COPY_RE.test(SORTED_COPY_STRIP_WS(sourceOf(f))));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `the two-level sorted-copy body must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("serializeSortedJson: no former carrier re-inlines the body, and each IMPORTS the shared one", () => {
  for (const f of SORTED_JSON_FORMER_CARRIERS) {
    assert.doesNotMatch(
      SORTED_COPY_STRIP_WS(sourceOf(f)),
      SORTED_COPY_RE,
      `${f} must not re-inline the two-level sorted-copy body`,
    );
    // Same non-redundancy as the git pair above: deleting the inlined body without importing the
    // shared one would pass the line above while proving nothing.
    assert.match(
      sourceOf(f),
      /import \{[^}]*\bserializeSortedJson\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import serializeSortedJson from the base`,
    );
  }
});

// ── parseArgs: the four residual hand-rolled flag loops, converged (finding `parseargs-handrolled-residuals`)
//
// semantic-dedup-scan (runId `semantic-dedup-scan-1791631645924`, verdict divergent-implementation,
// suggestedAction `unify`) named four files that still hand-rolled a generic `--flag value` loop
// although THIS module owns a spec-driven one. Each was blocked on a spec key that did not exist
// yet — `type:"string[]"` (greedy / repeated), `unknown:"skip"`, `errors:"return"` — so the fold is
// Part A of gate-script-base.ts's parseArgs block plus Part B here. What this pin can and cannot see
// is stated rather than implied: it is a SOURCE scan, so it proves the loop idiom is gone and the
// shared import is present — NOT that the four commands behave identically (that is what their own
// suites and plugin/test/gate-script-base-arg-modes.test.mjs are for).

/** The four former carriers. Each still declares a local `parseArgs` — that is the ADAPTER, and it is
 *  supposed to stay (it maps raw flag strings onto the command's own typed shape); what must be gone
 *  is the loop inside it. */
const PARSE_ARGS_RESIDUAL_CARRIERS = [
  "obligation-ledger.ts",
  "checked-in-write-check.ts",
  "start-drivers.ts",
  "suite-scheduler.ts",
];

/** The hand-rolled loop idiom these four carried, in both index bases used (`0` when the caller had
 *  already sliced argv, `2` when it walked the whole thing). Keyed on the LOOP, not on the function
 *  name: a `function parseArgs` scan would sweep in the ~17 other private parsers this finding does
 *  NOT cover (they have their own input languages) and read a false red. */
const HANDROLLED_FLAG_LOOP_RE = /for \(let i = [02]; i < argv\.length; i\+\+\)/;

test("parseArgs: the four residual carriers keep NO hand-rolled flag loop", () => {
  for (const f of PARSE_ARGS_RESIDUAL_CARRIERS) {
    assert.doesNotMatch(
      sourceOf(f),
      HANDROLLED_FLAG_LOOP_RE,
      `${f} still hand-rolls a generic flag loop instead of calling the shared parser`,
    );
  }
});

/** The PRE-extraction body, copied verbatim from run-identity.ts / stage-receipt.ts at the commit
 *  before `semantic-dedup-scan-1791631645924` was disposed. Kept here as the differential oracle: the
 *  whole risk of an extraction is that it changes a byte, and this is the only thing in the repo that
 *  can still say what the old bytes were. */
function preExtractionSerialize(value) {
  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    const v = value[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const nested = {};
      for (const k of Object.keys(v).sort()) {
        nested[k] = v[k];
      }
      sorted[key] = nested;
    } else {
      sorted[key] = v;
    }
  }
  return JSON.stringify(sorted);
}

test("serializeSortedJson: byte-identical to the pre-extraction body on a battery of inputs", () => {
  const cases = [
    { b: 1, a: 2 },
    { z: { y: 1, x: 2 }, a: [{ b: 1, a: 2 }] }, // arrays keep ELEMENT order; objects inside keep theirs
    { nested: { second: { two: 1, one: 2 }, first: null } }, // two levels deep — NOT recursed
    { n: null, u: undefined, s: "x", arr: [], obj: {}, num: 0, bool: false },
    { materialInputHashes: { "b.ts": "h2", "a.ts": "h1" }, taskIds: ["t2", "t1"], attempt: 1 },
    {},
  ];
  for (const c of cases) {
    assert.equal(
      serializeSortedJson(c),
      preExtractionSerialize(c),
      `extraction changed the bytes for ${JSON.stringify(c)}`,
    );
  }
});

test("serializeSortedJson: key insertion order is invisible at both sorted levels, but NOT below them", () => {
  // Level 1 and level 2 are sorted (the property the three callers' hashes depend on).
  const a = serializeSortedJson({ z: 1, a: { q: 1, b: 2 } });
  const b = serializeSortedJson({ a: { b: 2, q: 1 }, z: 1 });
  assert.equal(a, b, "top-level AND one-level-nested key order must not reach the bytes");
  // Level 3 is deliberately NOT sorted — the drift-detecting half: if someone makes the shared helper
  // recursive, `deep` below stops mattering and this assertion goes red, forcing the change to be a
  // deliberate decision (it would re-hash every stage receipt's contentHash) rather than a silent one.
  assert.notEqual(
    serializeSortedJson({ a: { b: { y: 1, x: 2 } } }),
    serializeSortedJson({ a: { b: { x: 2, y: 1 } } }),
    "the shared helper is one level deep by contract; a recursive rewrite must be a conscious change",
  );
});

test("serializeSortedJson: every field survives (never lossy)", () => {
  const input = { b: 1, a: "x", c: null, d: [1, 2], e: { f: 3 } };
  const parsed = JSON.parse(serializeSortedJson(input));
  assert.deepEqual(Object.keys(parsed), ["a", "b", "c", "d", "e"]);
  assert.equal(parsed.d.length, 2, "array elements are data, not a set — order and length survive");
  assert.equal(parsed.e.f, 3);
});

test("serializeSortedJson: deleting the shared export makes a consumer import fail (the mechanism is real)", () => {
  withTempDir("serialize-sorted-json-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { serializeSortedJson } from "./gate-script-base.ts";\nconsole.log(serializeSortedJson({ b: 1, a: 2 }));\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function serializeSortedJson() { return '{}'; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});
test("parseArgs: each of the four now IMPORTS and CALLS the shared spec-driven parser", () => {
  for (const f of PARSE_ARGS_RESIDUAL_CARRIERS) {
    const src = sourceOf(f);
    assert.match(
      src,
      /import \{[^}]*\bparseArgs as baseParseArgs\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import parseArgs from the base`,
    );
    // Deleting the loop without calling the shared parser would still pass the scan above, so this
    // half is not redundant — it is the half that distinguishes "converged" from "deleted".
    assert.match(src, /\bbaseParseArgs\(/, `${f} imports the shared parser but never calls it`);
  }
});

test("parseArgs: deleting the shared export makes a carrier import fail (the mechanism is real)", () => {
  // The "删了不红 ⇒ 假" control, same shape as the readJsonLines pair above: a consumer importing an
  // ABSENT named export must fail to link, and the SAME consumer must link once it exists.
  withTempDir("parseargs-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { parseArgs as baseParseArgs } from "./gate-script-base.ts";\nconsole.log(baseParseArgs);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function parseArgs() { return { args: [], flags: {} }; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── appendJsonlRecords: the batch appender is a single source ──────────────────────────────────────
//
// semantic-dedup-scan finding `jsonl-batch-appenders` (`.quay/routine-findings.jsonl`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1792940684375`, kind `byte-identical-body`, verdict
// `real-duplication`, requested action `extract`) named FOUR batch appenders that were byte-identical
// modulo the parameter name, plus a fifth join-style near-variant, and pointed at
// `gate-script-base.appendJsonlLine` as the single-record sibling they sit beside. All five now
// delegate to `appendJsonlRecords`; each keeps its own exported name because sibling modules and
// tests import those names (`open-semantic-discovery-routine.ts` / `cross-project-dogfood-routine.ts`
// pull `appendCarrierRecords` + `appendLedgerRecords` out of discovery-method-routine.ts;
// plugin/test/resource-anomaly-detector.test.mjs calls `appendCarrierRecords` directly).
//
// ⚠️ The pin keys on the STRUCTURE (ensure-dir + one `appendFileSync` of a mapped JSONL batch + the
// empty-batch guard), never on the function name — the five copies used five different names. Both
// join spellings are accepted because they emit the SAME bytes for a non-empty batch:
//   `.map((r) => JSON.stringify(r) + "\n").join("")`   and   `.map((r) => JSON.stringify(r)).join("\n") + "\n"`
// The pre-extraction bodies are kept below as a known-true dry run: a predicate that stops matching
// the real idiom must go RED here rather than passing vacuously (硬规则 4c).
const BATCH_APPENDER_RE =
  /if\(records\.length===0\)return0;fs\.mkdirSync\(path\.dirname\(\w+\),\{recursive:true\}\);fs\.appendFileSync\(\w+,records\.map\(\(r\)=>JSON\.stringify\(r\)(?:\)\.join\("\\n"\)\+"\\n"|\+"\\n"\)\.join\(""\))/;

/** The five pre-extraction bodies, verbatim from `develop` at the commit before this finding was
 *  disposed (read with `git show develop:plugin/scripts/<f>`). Known-true samples for the predicate. */
const BATCH_APPENDER_SAMPLES = [
  `  if (records.length === 0) return 0;
  fs.mkdirSync(path.dirname(carrierPath), { recursive: true });
  fs.appendFileSync(carrierPath, records.map((r) => JSON.stringify(r) + "\\n").join(""), "utf8");`,
  `  if (records.length === 0) return 0;
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, records.map((r) => JSON.stringify(r) + "\\n").join(""), "utf8");`,
  `  if (records.length === 0) return 0;
  fs.mkdirSync(path.dirname(carrierPath), { recursive: true });
  fs.appendFileSync(carrierPath, records.map((r) => JSON.stringify(r)).join("\\n") + "\\n", "utf8");`,
];

/** The SINGLE-record sibling's body — it has no `records` batch and must NOT be swept in, or the
 *  ratchet would red on the very function these five now sit beside. */
const SINGLE_RECORD_SAMPLE = `  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(entry) + "\\n");
  } catch {}`;

/** The transform variant in design-evolution-readings.ts (`appendEvolutionFindings`): a DIFFERENT
 *  contract (maps through `evolutionFindingRecord`, catches to an `ok:false` result) — deliberately
 *  not folded, so it must not match either. */
const TRANSFORM_VARIANT_SAMPLE = `  fs.appendFileSync(file, findings.map((f) => JSON.stringify(evolutionFindingRecord(f, record.ts)) + "\\n").join(""));`;

const BATCH_APPENDER_STRIP_WS = (s) => s.replace(/\s+/g, "");

/** The four files that carried the five bodies (discovery-method-routine.ts carried TWO). */
const BATCH_APPENDER_FORMER_CARRIERS = [
  "arch-discovery-routine.ts",
  "discovery-method-routine.ts",
  "probe-routine.ts",
  "resource-anomaly-detector.ts",
];

/** 硬规则 5b's sweep (same carrier, same principle): ONE more byte-identical emission was inlined
 *  inside a larger function rather than standing alone as an appender — `recordNonBlockReport` in
 *  gate-event-coverage-check.ts. It had no `return count` contract, so the standalone-appender
 *  predicate above does not reach it; it is pinned by its own (now-removed) idiom. */
const INLINE_BATCH_IDIOM_FORMER_CARRIERS = ["gate-event-coverage-check.ts"];
const INLINE_BATCH_IDIOM_RE = /\.map\(\(e\)=>JSON\.stringify\(e\)\)\.join\("\\n"\)/;

/** An unmapped-appender neighbour that must stay untouched: design-evolution-readings.ts maps through
 *  a TRANSFORM (`evolutionFindingRecord`) and catches to an `ok:false` result — a different contract,
 *  so it deliberately keeps its own body rather than routing through the throw-on-failure helper. */
const TRANSFORM_CONTRACT_CARRIER = "design-evolution-readings.ts";

/** The public names each carrier must KEEP (they are imported by siblings / tests). */
const BATCH_APPENDER_KEPT_EXPORTS = {
  "arch-discovery-routine.ts": ["appendCarrierRecords"],
  "discovery-method-routine.ts": ["appendCarrierRecords", "appendLedgerRecords"],
  "probe-routine.ts": ["appendRoutineFindings"],
  "resource-anomaly-detector.ts": ["appendCarrierRecords"],
};

test("appendJsonlRecords: the predicate MATCHES every pre-extraction body (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of BATCH_APPENDER_SAMPLES.entries()) {
    assert.match(
      BATCH_APPENDER_STRIP_WS(sample),
      BATCH_APPENDER_RE,
      `the scan would have MISSED pre-extraction carrier sample #${i + 1} — the ratchet is vacuous`,
    );
  }
  // The negative half of the same dry run: neighbours with DIFFERENT contracts must not match, or the
  // ratchet would red on legitimate code and get "fixed" by weakening it.
  assert.doesNotMatch(BATCH_APPENDER_STRIP_WS(SINGLE_RECORD_SAMPLE), BATCH_APPENDER_RE, "appendJsonlLine (single record) must not match");
  assert.doesNotMatch(BATCH_APPENDER_STRIP_WS(TRANSFORM_VARIANT_SAMPLE), BATCH_APPENDER_RE, "the transform variant must not match");
});

test("appendJsonlRecords: the batch-appender body is defined exactly ONCE under plugin/scripts", () => {
  const defs = scriptTsFiles().filter((f) => BATCH_APPENDER_RE.test(BATCH_APPENDER_STRIP_WS(sourceOf(f))));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `the batch-appender body must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("appendJsonlRecords: no former carrier re-inlines the body, and each IMPORTS the shared one", () => {
  for (const f of BATCH_APPENDER_FORMER_CARRIERS) {
    const src = sourceOf(f);
    assert.doesNotMatch(
      BATCH_APPENDER_STRIP_WS(src),
      BATCH_APPENDER_RE,
      `${f} must not re-inline the batch-appender body (import appendJsonlRecords instead)`,
    );
    // Deleting the private body without importing the shared one would still pass the line above, so
    // this half is not redundant — it distinguishes "extracted" from "deleted".
    assert.match(
      src,
      /import \{[^}]*\bappendJsonlRecords\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import appendJsonlRecords from the base`,
    );
    for (const name of BATCH_APPENDER_KEPT_EXPORTS[f]) {
      assert.match(src, new RegExp(`export function ${name}\\b`), `${f} dropped its exported name ${name}, which siblings import`);
    }
  }
});

test("appendJsonlRecords: the sibling the sweep turned up (inline in a bigger function) is folded too", () => {
  for (const f of INLINE_BATCH_IDIOM_FORMER_CARRIERS) {
    const src = sourceOf(f);
    assert.doesNotMatch(BATCH_APPENDER_STRIP_WS(src), INLINE_BATCH_IDIOM_RE, `${f} must not re-inline the batch-emission idiom`);
    assert.match(
      src,
      /import \{[^}]*\bappendJsonlRecords\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import appendJsonlRecords from the base`,
    );
    assert.match(src, /\bappendJsonlRecords\(/, `${f} imports the shared appender but never calls it`);
  }
  // The deliberate non-fold, stated rather than implied: this one has a DIFFERENT contract (a
  // transform + error-as-value, never a throw), so it keeps its own body. If someone folds it later,
  // this assertion goes red and the change has to be a decision, not a silent drift.
  assert.match(
    sourceOf(TRANSFORM_CONTRACT_CARRIER),
    /findings\.map\(\(f\) => JSON\.stringify\(evolutionFindingRecord\(/,
    "design-evolution-readings.ts keeps its transform+error-as-value appender — folding it must be deliberate",
  );
});

test("appendJsonlRecords: N records land as ONE append, the parent dir is created, and the count is returned", () => {
  withTempDir("appendjsonlrecords-batch-", (dir) => {
    // A NESTED path whose directory does not exist — the ensure-dir half.
    const file = path.join(dir, "deep", "er", "carrier.jsonl");
    assert.equal(appendJsonlRecords(file, [{ a: 1 }, { b: "x" }]), 2, "returns the number written");
    assert.equal(fs.readFileSync(file, "utf8"), '{"a":1}\n{"b":"x"}\n', "one JSON object per line, trailing newline");

    // A second call APPENDS (never truncates), and its count is its own batch size.
    assert.equal(appendJsonlRecords(file, [{ c: true }]), 1);
    assert.equal(fs.readFileSync(file, "utf8").split("\n").filter(Boolean).length, 3, "the first batch survived");
  });
});

test("appendJsonlRecords: an empty batch writes nothing, creates no directory, and returns 0", () => {
  withTempDir("appendjsonlrecords-empty-", (dir) => {
    const file = path.join(dir, "never", "carrier.jsonl");
    assert.equal(appendJsonlRecords(file, []), 0);
    assert.equal(fs.existsSync(path.dirname(file)), false, "an empty batch must not create the parent directory");
    assert.equal(fs.existsSync(file), false, "an empty batch must not create the file");
  });
});

test("appendJsonlRecords: byte-identical to BOTH pre-extraction join styles on a battery of batches", () => {
  // The whole risk of an extraction is that it changes a byte; these are the two old spellings.
  const preExtractionBytes = (records, style) =>
    style === "join-empty"
      ? records.map((r) => JSON.stringify(r) + "\n").join("")
      : records.map((r) => JSON.stringify(r)).join("\n") + "\n";
  const cases = [
    [{ a: 1 }],
    [{ a: 1 }, { b: 2 }, { c: 3 }],
    [{ nested: { z: 1, a: 2 }, arr: [1, 2], n: null, u: undefined, s: "x" }],
    [{ s: "unicode ✓ 中文" }, { q: 'quote " and \\ backslash' }],
  ];
  withTempDir("appendjsonlrecords-oracle-", (dir) => {
    for (const [i, batch] of cases.entries()) {
      const file = path.join(dir, `case-${i}.jsonl`);
      appendJsonlRecords(file, batch);
      const got = fs.readFileSync(file, "utf8");
      assert.equal(got, preExtractionBytes(batch, "join-empty"), `case #${i} drifted from the join("") spelling`);
      assert.equal(got, preExtractionBytes(batch, "join-style"), `case #${i} drifted from the join("\\n")+"\\n" variant`);
    }
  });
});

test("appendJsonlRecords: deleting the shared export makes a carrier import fail (the mechanism is real)", () => {
  withTempDir("appendjsonlrecords-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { appendJsonlRecords } from "./gate-script-base.ts";\nconsole.log(appendJsonlRecords);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function appendJsonlRecords() { return 0; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

test("toEpochSeconds: shared ISO→epoch-seconds conversion, no private copy left (semantic-dedup-scan finding to-epoch-seconds-copied)", () => {
  // Behavior — byte-for-byte the conversion the two private copies performed (truncate, not round;
  // an unparseable instant is NaN, NOT swallowed into a fabricated epoch).
  assert.equal(toEpochSeconds("2026-08-18T04:45:36.519Z"), Math.floor(Date.parse("2026-08-18T04:45:36.519Z") / 1000));
  assert.equal(toEpochSeconds("1970-01-01T00:00:00.000Z"), 0);
  assert.equal(toEpochSeconds("1970-01-01T00:00:00.900Z"), 0, "sub-second precision is truncated, not rounded");
  assert.ok(Number.isNaN(toEpochSeconds("not-a-timestamp")), "unparseable ⇒ NaN (the pre-extraction behavior, kept)");

  // Dedup ratchet — the two files that carried byte-identical private copies define NONE any more and
  // import the shared one. Scoped to the cluster on purpose: accounting-emit.ts's richer
  // `toEpochSeconds(v): number | null` is a different resolver, not part of this duplication.
  const CLUSTER = ["full-suite-runner.ts", "mirror-full-suite-state.ts"];
  const IMPORT_RE = /import\s*\{[^}]*\btoEpochSeconds\b[^}]*\}\s*from\s*"\.\/gate-script-base\.ts"/;
  for (const rel of CLUSTER) {
    const src = sourceOf(rel);
    assert.doesNotMatch(src, /function\s+toEpochSeconds\s*\(/, `${rel} must not re-declare toEpochSeconds`);
    assert.match(src, IMPORT_RE, `${rel} must import toEpochSeconds from gate-script-base.ts`);
  }
  assert.match(sourceOf("gate-script-base.ts"), /export function toEpochSeconds\s*\(/, "the shared definition lives here");
});

// ── sleep: the ONE async sleep for plugin/scripts ───────────────────────────────────────────────────
//
// semantic-dedup-scan finding `sleep-duplicates-existing-export` (`.quay/routine-findings.jsonl`,
// routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1794036444725`, kind
// `byte-identical-body`, verdict `real-duplication`, requested action `merge`). THREE carriers each
// carried the same one-liner `new Promise(r => setTimeout(r, ms))` while `driver-runtime.ts` exported a
// FOURTH copy of the same body — i.e. they duplicated an existing export, not an absent one.
//
// Disposition: the base is the single definition. All three carriers already imported
// `gate-script-base`, and the base sits BELOW driver-runtime in the dependency graph (driver-runtime
// imports the base; the reverse never happens) — so making the tiny `suite-load-sampler.ts` import the
// 5k-line kernel would have inverted the layering. `driver-runtime.ts` now imports the base's function
// and RE-EXPORTS it, because `sleep` is part of that kernel's public surface; a re-export is pinned
// below to the SAME function object (a copy would be a different object).
//
// ── ROUND 2: the two residues the 5b sweep above RECORDED were re-filed and are now closed ──────────
//
// semantic-dedup-scan finding `sleep-duplicated-on-same-surface` (runId
// `semantic-dedup-scan-1798458080879`, 2026-12-28, `byte-identical-body`, verdict
// `real-duplication`, requested action `merge`) named exactly the two entries the note above left
// standing — `start-drivers.ts` and `packages/quay/src/cli/server.ts` — beside the base. The note
// ended with "⛔ If a later round rules those ARE the same concept, this list is where that sweep
// starts": it did, and they are. Both are folded below, so the plugin package now has ONE `sleep`.
//
//   • `start-drivers.ts` — IS the base's concept (the old note's "different parameter name" was a
//     byte-compare artifact, not a contract difference): it already imports from
//     `./gate-script-base.ts`, so the shared one is imported there, zero new files.
//   • `packages/quay/src/cli/server.ts` — the ONE residue the plugin-side export genuinely cannot
//     absorb: Core sits BELOW the plugin, so `import … from plugin/scripts` is a layering inversion.
//     The duplicate is removed at the other end instead — no body is declared at all; the file takes
//     the same kernel primitive that one-liner wrapped (`setTimeout` from `node:timers/promises`).
//
// 硬规则 5b re-sweep (this round, `plugin/scripts/*.ts` + `packages/*/src`): the remaining hits are
// recorded, NOT folded — each is a DIFFERENT symbol/contract, and folding them would be a
// behavioural change dressed as dedup:
//   • `full-suite-runner.ts` `leakSweepDelay` — a distinct named bounded-wait contract.
//   • `open-semantic-discovery-routine.ts` `opts.sleepFn ??` — an inline injectable fallback, no declaration.
//   • `task-semantic-lock.ts` / `effective-capacity-probe.ts` — same inline `opts.sleep ??` fallback shape.
//   • `packages/quay/src/report/report-model-call.ts` `sleepReal` — Core-side injectable default
//     (`options.sleep ?? sleepReal`) with its OWN symbol; a separate concept from this one and out of
//     this task's declared Touches. Named here so the next round starts from a reading, not a grep.
// The bare inline `await new Promise((r) => setTimeout(r, ms))` waits (driver-anchor, suite-state-
// trigger, worker-driver, …) are NOT declarations of a shared helper and are out of this concept.

/** The one-liner, whitespace-insensitive. Plain string compare beats a clever regex here: the copies
 *  differed only by the parameter name and the optional `Promise<void>` type argument. */
const SLEEP_ONELINERS = [
  "newPromise((r)=>setTimeout(r,ms))",
  "newPromise<void>((r)=>setTimeout(r,ms))",
  "newPromise((resolve)=>setTimeout(resolve,ms))",
  "newPromise<void>((resolve)=>setTimeout(resolve,ms))",
];
const SLEEP_NORMALIZE = (s) => s.replace(/\s+/g, "");
const carriesSleepOneLiner = (code) => SLEEP_ONELINERS.some((one) => SLEEP_NORMALIZE(code).includes(one));

/** `sleep` introduced as a binding (function/const/let/var). Position-based (硬规则 2): the argument is
 *  already comment-blanked by `codeOnlyText`, so the doc comments naming `sleep` do not count. */
const SLEEP_DECL_RE = /\b(?:function|const|let|var)\s+sleep\b/;

/** Pre-extraction bodies, verbatim from `develop` at the commit before this finding was disposed.
 *  Known-true samples: a predicate that stopped matching the real idiom must go RED here rather than
 *  passing vacuously (硬规则 4c). */
const SLEEP_PRE_EXTRACTION_SAMPLES = [
  "const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));",
  "const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));",
  "  return new Promise((r) => setTimeout(r, ms));",
  "const leakSweepDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));",
];
/** A neighbour with a DIFFERENT contract that must NOT match, or the ratchet would red on legitimate
 *  code and get "fixed" by weakening it. */
const NOT_A_SLEEP_SAMPLE = "const delay = setTimeout(() => resolve(), ms);";

/** Every `plugin/scripts` carrier either finding named (round 1's three + `driver-runtime.ts`, and
 *  round 2's `start-drivers.ts`). `cli/server.ts` is NOT here — it is a different package with a
 *  different disposition, pinned by its own test below. */
const SLEEP_FORMER_CARRIERS = [
  "discovery-method-routine.ts",
  "psi-failure-correlation-check.ts",
  "suite-load-sampler.ts",
  "driver-runtime.ts",
  "start-drivers.ts",
];

test("sleep: the body predicate MATCHES every pre-extraction copy (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of SLEEP_PRE_EXTRACTION_SAMPLES.entries()) {
    assert.ok(carriesSleepOneLiner(sample), `the scan would have MISSED pre-extraction sleep sample #${i + 1} — the ratchet is vacuous`);
  }
  assert.equal(carriesSleepOneLiner(NOT_A_SLEEP_SAMPLE), false, "a different delay idiom must not match");
});

test("sleep: resolves after the requested delay (Promise, never a throw)", async () => {
  const p = sleep(20);
  assert.equal(typeof p.then, "function");
  const started = Date.now();
  await p;
  // Lower bound only — an upper bound would be a load-sensitive assertion (this repo has been burned
  // by those: a green suite on an idle host is not evidence about a loaded one).
  assert.ok(Date.now() - started >= 10, "sleep returned before its delay");
});

test("sleep: no former carrier declares it, and each IMPORTS it from the base (extracted ≠ deleted)", () => {
  const IMPORT_RE = /import\s*\{[^}]*\bsleep\b[^}]*\}\s*from\s*"\.\/gate-script-base\.ts"/;
  for (const rel of SLEEP_FORMER_CARRIERS) {
    const code = codeOnlyText(sourceOf(rel));
    assert.equal(carriesSleepOneLiner(code), false, `${rel} still carries a copy of the sleep one-liner`);
    assert.doesNotMatch(code, SLEEP_DECL_RE, `${rel} still declares sleep`);
    // Deleting the private copy without importing the shared one would still link-check, so this half
    // is not redundant — it distinguishes "extracted" from "deleted". Match on the comment-blanked
    // text (硬规则 2): otherwise a doc comment spelling the import would satisfy the ratchet.
    assert.match(code, IMPORT_RE, `${rel} must import sleep from gate-script-base.ts`);
  }
  assert.match(
    codeOnlyText(sourceOf("gate-script-base.ts")),
    /export function sleep\s*\(/,
    "the shared definition lives in gate-script-base.ts",
  );
});

test("sleep: cli/server.ts declares none and takes the stdlib primitive (Core cannot import the plugin)", () => {
  // The disposition this pins, and WHY it is not "import the base like every other carrier": the
  // dependency runs plugin → Core, so `packages/quay` importing `plugin/scripts` would invert the
  // layering. The way to have no second body on that surface is to have no body at all.
  const code = codeOnlyText(fs.readFileSync(path.join(CORE_SRC_DIR, "cli/server.ts"), "utf8"));
  assert.equal(carriesSleepOneLiner(code), false, "cli/server.ts still carries a copy of the sleep one-liner");
  assert.doesNotMatch(code, SLEEP_DECL_RE, "cli/server.ts still declares sleep");
  assert.match(
    code,
    /import\s*\{\s*setTimeout\s+as\s+sleep\s*\}\s*from\s*"node:timers\/promises"/,
    "cli/server.ts must take `setTimeout as sleep` from node:timers/promises",
  );
  // The negative control for the predicate above: the import is a CODE fact, so its presence must be
  // what turns this green — a Core file that merely mentions the string in a comment must not pass.
  assert.equal(
    /import\s*\{\s*setTimeout\s+as\s+sleep\s*\}\s*from\s*"node:timers\/promises"/.test(
      codeOnlyText('// import { setTimeout as sleep } from "node:timers/promises";\nconst x = 1;'),
    ),
    false,
    "a commented-out import must NOT satisfy the pin (硬规则 2)",
  );
});

test("sleep: driver-runtime re-exports the SAME function object (a re-export, not a fourth copy)", async () => {
  const { sleep: kernelSleep } = await import("../scripts/driver-runtime.ts");
  assert.equal(kernelSleep, sleep, "driver-runtime.ts must re-export gate-script-base.sleep, not define its own");
});

// ── appendJsonlLineStrict: the FAIL-LOUD single-record appender is a single source ─────────────────
//
// semantic-dedup-scan finding `doc-develop-sync-vs-push-lag-event` (`.quay/routine-findings.jsonl`,
// routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1794036444725`, kind
// `byte-identical-body`, verdict `real-duplication`, requested action `extract`) named
// `driver-filters.writeDocDevelopSyncEvent` and `fan-in-push-lag-check.appendPushLagEvent` as
// byte-identical bodies differing ONLY in their REL path constant. Both now delegate to
// `appendJsonlLineStrict` and keep their historical exported names (their call sites and tests
// import those names; `escalateToSemanticSync` additionally depends on the writer THROWING).
//
// ⚠️ SCOPE — deliberately the CLUSTER, not the whole tree. The same scan round filed (and the rate
// gate rejected) `single-record-jsonl-appenders`, naming six MORE byte-identical appenders
// (`dispatch-record`, `driver-runtime`, `pool-quality-judge`, `semantic-face-dispatch-record`,
// `worker-driver`, `architecture-review-cluster`). Those are a DIFFERENT finding with their own
// disposition; folding them in here would silently widen this task past its Touches. The ratchet
// therefore pins the two carriers it actually extracted, exactly like the `toEpochSeconds` block.
const STRICT_SINGLE_APPENDER_RE =
  /fs\.mkdirSync\(path\.dirname\((\w+)\),\{recursive:true\}\);fs\.appendFileSync\(\1,JSON\.stringify\([^;]+?\)\+"\\n","utf8"\);return\1;/;
const STRIP_ALL_WS = (s) => s.replace(/\s+/g, "");

/** The two pre-extraction bodies, verbatim from `develop` at the commit before this finding was
 *  disposed. Known-true samples for the predicate (硬规则 4c: a ratchet whose predicate stopped
 *  matching the real idiom must go RED, not pass vacuously). */
const STRICT_SINGLE_APPENDER_SAMPLES = [
  `export function writeDocDevelopSyncEvent(root: string, record: Record<string, unknown>): string {
  const file = path.join(root, DOC_DEVELOP_SYNC_EVENT_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...record }) + "\\n", "utf8");
  return file;
}`,
  `export function appendPushLagEvent(root: string, record: Record<string, unknown>): string {
  const file = path.join(root, PUSH_LAG_EVENT_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...record }) + "\\n", "utf8");
  return file;
}`,
];

/** Neighbours with DIFFERENT contracts that must NOT match, or the ratchet reds on legitimate code
 *  and gets "fixed" by weakening it: the best-effort sibling (no `"utf8"`, swallows, returns void)
 *  and the batch appender (map/join, count return). */
const BEST_EFFORT_SINGLE_SAMPLE = `export function appendJsonlLine(file: string, entry: Record<string, unknown>): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(entry) + "\\n");
  } catch {
  }
}`;
const BATCH_SAMPLE_FOR_STRICT_PREDICATE = `  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, records.map((r) => JSON.stringify(r) + "\\n").join(""), "utf8");
  return records.length;`;

/** The two files the finding named (its "involved files"). */
const STRICT_SINGLE_FORMER_CARRIERS = ["driver-filters.ts", "fan-in-push-lag-check.ts"];

/** The public names each carrier must KEEP — sibling modules and tests import them by name. */
const STRICT_SINGLE_KEPT_EXPORTS = {
  "driver-filters.ts": "writeDocDevelopSyncEvent",
  "fan-in-push-lag-check.ts": "appendPushLagEvent",
};

test("appendJsonlLineStrict: the predicate MATCHES both pre-extraction bodies (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of STRICT_SINGLE_APPENDER_SAMPLES.entries()) {
    assert.match(
      STRIP_ALL_WS(sample),
      STRICT_SINGLE_APPENDER_RE,
      `the scan would have MISSED pre-extraction carrier sample #${i + 1} — the ratchet is vacuous`,
    );
  }
  assert.doesNotMatch(STRIP_ALL_WS(BEST_EFFORT_SINGLE_SAMPLE), STRICT_SINGLE_APPENDER_RE, "the best-effort sibling must not match");
  assert.doesNotMatch(STRIP_ALL_WS(BATCH_SAMPLE_FOR_STRICT_PREDICATE), STRICT_SINGLE_APPENDER_RE, "the batch appender must not match");
});

test("appendJsonlLineStrict: no former carrier re-inlines the body, and each IMPORTS the shared one", () => {
  for (const f of STRICT_SINGLE_FORMER_CARRIERS) {
    const src = sourceOf(f);
    assert.doesNotMatch(
      STRIP_ALL_WS(src),
      STRICT_SINGLE_APPENDER_RE,
      `${f} must not re-inline the fail-loud appender body (import appendJsonlLineStrict instead)`,
    );
    // Deleting the private body without importing the shared one would still pass the line above, so
    // this half is not redundant — it distinguishes "extracted" from "deleted".
    assert.match(
      src,
      /import \{[^}]*\bappendJsonlLineStrict\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import appendJsonlLineStrict from the base`,
    );
    assert.match(src, /\bappendJsonlLineStrict\(/, `${f} imports the shared appender but never calls it`);
    assert.match(
      src,
      new RegExp(`export function ${STRICT_SINGLE_KEPT_EXPORTS[f]}\\b`),
      `${f} dropped its exported name ${STRICT_SINGLE_KEPT_EXPORTS[f]}, which callers import`,
    );
  }
  assert.match(sourceOf("gate-script-base.ts"), /export function appendJsonlLineStrict\s*\(/, "the shared definition lives here");
});

test("appendJsonlLineStrict: byte-identical to the pre-extraction body on a battery of records", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "append-jsonl-strict-"));
  try {
    /** The pre-extraction body, kept verbatim as the oracle. */
    const oracle = (root, rel, record) => {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...record }) + "\n", "utf8");
      return file;
    };
    const records = [
      { event: "escalate" },
      { event: "aligned", ahead: 0, behind: 3 },
      { event: "x", ts: "2026-01-01T00:00:00.000Z" }, // a record-level ts still WINS over the stamp
      {},
    ];
    for (const [i, record] of records.entries()) {
      const dirA = path.join(tmp, `oracle-${i}`, "nested");
      const dirB = path.join(tmp, `shared-${i}`, "nested");
      const fileA = oracle(dirA, path.join("carrier.jsonl"), record);
      const fileB = appendJsonlLineStrict(path.join(dirB, "carrier.jsonl"), { ts: new Date().toISOString(), ...record });
      const strip = (l) => l.replace(/"ts":"[^"]+"/, '"ts":"<stamp>"');
      assert.equal(strip(fs.readFileSync(fileB, "utf8")), strip(fs.readFileSync(fileA, "utf8")), `record #${i} must be byte-identical`);
      assert.equal(fileB, path.join(dirB, "carrier.jsonl"), "returns the file it wrote to");
    }
    // One record = one appended line, and the parent directories were created.
    const multi = path.join(tmp, "multi", "deep", "carrier.jsonl");
    appendJsonlLineStrict(multi, { a: 1 });
    appendJsonlLineStrict(multi, { a: 2 });
    assert.equal(fs.readFileSync(multi, "utf8").trimEnd().split("\n").length, 2, "two calls ⇒ two JSONL lines");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("appendJsonlLineStrict: a write failure THROWS (⛔ unlike the best-effort sibling, which swallows)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "append-jsonl-strict-fail-"));
  try {
    // A regular FILE where the appender needs a parent DIRECTORY: mkdirSync throws ENOTDIR.
    const blocker = path.join(tmp, "blocker");
    fs.writeFileSync(blocker, "not a directory");
    assert.throws(
      () => appendJsonlLineStrict(path.join(blocker, "carrier.jsonl"), { event: "x" }),
      /EEXIST|ENOTDIR|already exists|not a directory/i,
      "the fail-loud contract is what escalateToSemanticSync turns into {ok:false, ledger:null}",
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── createAssertionAccumulator: the non-fail-fast `ok(cond, msg)` printer is a single source ────────
//
// semantic-dedup-scan finding `ok-assertion-accumulator` (`.quay/routine-findings.jsonl`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1794222946369`, kind `byte-identical-body`,
// verdict `real-duplication`, requested action `extract`) named two carriers that each declared a
// module-level `let failures = 0` plus a byte-identical `ok(cond, msg)` PASS/FAIL printer:
//   plugin/scripts/codex-stage1-live-proof-audit.ts:39
//   plugin/scripts/codex-stage1-live-proof-check.ts:38
// Both now delegate to `createAssertionAccumulator`. The finding's Effect Prediction is
// `concept_recurs_after_merge: false`, so the ratchet below is FAMILY-WIDE: a third private copy
// cannot reappear anywhere under plugin/scripts without reddening it.
//
// ⛔ The predicate is STRUCTURAL and POSITIONAL (硬规则 2): it matches the printer's BODY, not the
// name `ok` — a name test would (a) miss a copy renamed `assertOk` and (b) red on the unrelated
// `ok(payload)` MCP response helper. Comment/code-position is handled by codeOnlyText where a
// declaration is what matters; the body predicate below runs on the raw source because the emitted
// `PASS:`/`FAIL:` template literals ARE the idiom being detected.

/** The printer's body, whitespace-insensitive: `if (cond) console.log(`PASS: ${msg}`); else
 *  { failures++; console.error(`FAIL: ${msg}`); }`. */
const OK_ASSERTION_PRINTER_RE =
  /if\((\w+)\)console\.log\(`PASS:\$\{(\w+)\}`\);else\{(?:\w+\+\+|\w+\+=1);console\.error\(`FAIL:\$\{(\w+)\}`\);\}/;

/** Pre-extraction bodies, verbatim from `develop` at the commit before this finding was disposed.
 *  Known-true samples (硬规则 4c): a predicate that stopped matching the real idiom must go RED here
 *  rather than passing vacuously. */
const OK_ASSERTION_PRE_EXTRACTION_SAMPLES = [
  `let failures = 0;
function ok(cond: boolean, msg: string): void {
  if (cond) console.log(\`PASS: \${msg}\`);
  else {
    failures++;
    console.error(\`FAIL: \${msg}\`);
  }
}`,
  // The same body with `failures += 1` — accepted so a future re-copy spelled that way is caught too.
  `function ok(cond: boolean, msg: string): void {
  if (cond) console.log(\`PASS: \${msg}\`);
  else {
    failures += 1;
    console.error(\`FAIL: \${msg}\`);
  }
}`,
];

/** Neighbours with DIFFERENT contracts that must NOT match, or the ratchet reds on legitimate code
 *  and gets "fixed" by weakening it. */
const NOT_AN_OK_PRINTER_SAMPLES = [
  // createSelftest's "counters" flavor: FAIL-only (a passing case prints nothing), no PASS arm.
  `  if (condition) {
      pass++;
      return;
    }
    fail++;
    console.error(\`FAIL: \${name}\${detail ? \` — \${detail}\` : ""}\`);`,
  // makeCliFail: a usage/environment-error reporter, prefixes instead of PASS/FAIL, returns 2.
  `    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
    else console.error(\`\${prefix}: \${msg}\`);
    return 2;`,
  // control-plane-http.ts:84 — an MCP RESPONSE helper (builds an object, prints nothing).
  `  const ok = (payload: unknown) => ({
    content: [{ type: "text", text: JSON.stringify(payload) }],
  });`,
];

/** The two files the finding named (its "involved files"). */
const OK_ASSERTION_FORMER_CARRIERS = [
  "codex-stage1-live-proof-audit.ts",
  "codex-stage1-live-proof-check.ts",
];

const OK_STRIP_WS = (s) => s.replace(/\s+/g, "");

test("createAssertionAccumulator: the predicate MATCHES both pre-extraction bodies (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of OK_ASSERTION_PRE_EXTRACTION_SAMPLES.entries()) {
    assert.match(
      OK_STRIP_WS(sample),
      OK_ASSERTION_PRINTER_RE,
      `the scan would have MISSED pre-extraction printer sample #${i + 1} — the ratchet is vacuous`,
    );
  }
  for (const [i, sample] of NOT_AN_OK_PRINTER_SAMPLES.entries()) {
    assert.doesNotMatch(
      OK_STRIP_WS(sample),
      OK_ASSERTION_PRINTER_RE,
      `neighbour #${i + 1} has a DIFFERENT contract and must not match`,
    );
  }
});

test("createAssertionAccumulator: the ok(cond,msg) printer is declared NOWHERE under plugin/scripts", () => {
  const defs = scriptTsFiles().filter((f) => OK_ASSERTION_PRINTER_RE.test(OK_STRIP_WS(sourceOf(f))));
  assert.deepEqual(
    defs,
    [],
    `no module-level ok(cond,msg) PASS/FAIL printer may be declared (use createAssertionAccumulator); found in: ${defs.join(", ") || "none"}`,
  );
});

test("createAssertionAccumulator: no former carrier re-inlines the printer, and each IMPORTS and CALLS the shared one", () => {
  for (const f of OK_ASSERTION_FORMER_CARRIERS) {
    const src = sourceOf(f);
    assert.doesNotMatch(src, OK_ASSERTION_PRINTER_RE, `${f} must not re-inline the printer body`);
    assert.doesNotMatch(
      codeOnlyText(src),
      /^\s*let\s+failures\b/m,
      `${f} must not keep its own module-level failure tally`,
    );
    // Deleting the private copy without importing the shared one would still link-check, so this half
    // is not redundant — it distinguishes "extracted" from "deleted".
    assert.match(
      src,
      /import \{[^}]*\bcreateAssertionAccumulator\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${f} does not import createAssertionAccumulator from the base`,
    );
    assert.match(src, /\bcreateAssertionAccumulator\(\)/, `${f} imports the accumulator but never constructs one`);
    assert.match(
      src,
      /\bprocess\.exit\(report\(/,
      `${f} must hand the accumulator's exit code to process.exit (report() does not exit on its own)`,
    );
  }
  assert.match(
    codeOnlyText(sourceOf("gate-script-base.ts")),
    /export function createAssertionAccumulator\s*\(/,
    "the shared definition lives in gate-script-base.ts",
  );
});

test("createAssertionAccumulator: PASS lines go to stdout, FAIL lines to stderr, and report() returns the exit code", () => {
  // All-pass arm.
  const passing = createAssertionAccumulator();
  const green = captureBoth(() => {
    passing.ok(true, "alpha");
    passing.ok(true, "beta");
    return passing.report({ pass: "SUMMARY PASS", fail: (n) => `SUMMARY FAIL: ${n}` });
  });
  assert.equal(green.value, 0, "an all-passed run reports exit 0");
  assert.equal(passing.failures, 0);
  assert.equal(green.err(), "", "no assertion failed ⇒ nothing on stderr");
  assert.equal(
    green.out(),
    "PASS: alpha\nPASS: beta\n\nSUMMARY PASS\n",
    "PASS lines and the summary both go to stdout, separated by the blank line the carriers printed",
  );

  // Mixed arm — the tally, the stream split, and the count interpolated into the sentence.
  const mixed = createAssertionAccumulator();
  const red = captureBoth(() => {
    mixed.ok(true, "alpha");
    mixed.ok(false, "beta");
    mixed.ok(false, "gamma");
    return mixed.report({ pass: "SUMMARY PASS", fail: (n) => `SUMMARY FAIL: ${n} assertion(s)` });
  });
  assert.equal(red.value, 1, "any failure reports exit 1");
  assert.equal(mixed.failures, 2);
  assert.equal(red.out(), "PASS: alpha\n\n", "the pass line is stdout; the blank separator is stdout");
  assert.equal(
    red.err(),
    "FAIL: beta\nFAIL: gamma\nSUMMARY FAIL: 2 assertion(s)\n",
    "FAIL lines AND the fail summary go to stderr (failures must not pollute the pass stream)",
  );
});

test("createAssertionAccumulator: ok() never exits or throws, so every assertion in a run is evaluated", () => {
  const acc = createAssertionAccumulator();
  captureBoth(() => {
    // A fail-fast printer would stop the world here; this one must keep going and tally.
    acc.ok(false, "first failure");
    acc.ok(false, "second failure");
    acc.ok(true, "still evaluated");
  });
  assert.equal(acc.failures, 2, "both failures were counted — the run did not stop at the first");
});

test("createAssertionAccumulator: byte-identical to the pre-extraction printer on a battery of runs", () => {
  /** The pre-extraction implementation, kept verbatim as the oracle for BOTH streams and the exit
   *  path (the two carriers' summary block: blank line, then pass|fail sentence, then exit 1|0). */
  const oracle = (cases, summary) => {
    let failures = 0;
    const out = [];
    const err = [];
    const log = (...a) => out.push(a.join(" ") + "\n");
    const errlog = (...a) => err.push(a.join(" ") + "\n");
    for (const [cond, msg] of cases) {
      if (cond) log(`PASS: ${msg}`);
      else {
        failures++;
        errlog(`FAIL: ${msg}`);
      }
    }
    log("");
    if (failures > 0) {
      errlog(summary.fail(failures));
      return { code: 1, out: out.join(""), err: err.join("") };
    }
    log(summary.pass);
    return { code: 0, out: out.join(""), err: err.join("") };
  };
  const batteries = [
    [],
    [[true, "only one"]],
    [[false, "only a failure"]],
    // The exact verdict shapes the two carriers print, plus a msg containing spaces and punctuation.
    [[true, "label: task read back from the authoritative store (quay task view exit 0)"],
     [false, "label: edit actually changed content (before != after)"],
     [true, "casNegative: target content hash unchanged (before == after)"]],
  ];
  for (const [i, cases] of batteries.entries()) {
    const summary = { pass: `RUN ${i} PASS`, fail: (n) => `RUN ${i} FAIL: ${n}` };
    const want = oracle(cases, summary);
    const acc = createAssertionAccumulator();
    const got = captureBoth(() => {
      for (const [cond, msg] of cases) acc.ok(cond, msg);
      return acc.report(summary);
    });
    assert.equal(got.out(), want.out, `battery #${i}: stdout drifted from the pre-extraction printer`);
    assert.equal(got.err(), want.err, `battery #${i}: stderr drifted from the pre-extraction printer`);
    assert.equal(got.value, want.code, `battery #${i}: exit code drifted`);
  }
});

test("createAssertionAccumulator: deleting the shared export makes a carrier import fail (the mechanism is real)", () => {
  withTempDir("assertion-accumulator-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { createAssertionAccumulator } from "./gate-script-base.ts";\nconsole.log(createAssertionAccumulator);\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function createAssertionAccumulator() { return {}; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── stringFlag: the ONE flags-record narrow for plugin/scripts ──────────────────────────────────────
//
// semantic-dedup-scan finding `string-flag-x4` (`.quay/routine-findings.jsonl`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1797055050918`, concept_key
// `semantic-dedup-scan|string-flag-x4`, kind `byte-identical-body`, verdict `real-duplication`,
// requested action `export from gate-script-base.ts next to flagValue and call it from all four
// probes`). FOUR probes each declared a private arity-1 closure over their OWN `parsed.flags`:
//     const stringFlag = (name: string): string | undefined => {
//       const value = parsed.flags[name];
//       return typeof value === 'string' ? value : undefined;
//     };
// All four ALREADY imported `gate-script-base.ts`, so the shared home existed and the copies were
// pure maintainability debt — the same disposition flagValue / resolveRoot / parseJsonArg got.
//
// `flags` is the FIRST parameter (not closed over) so the token source stays visible at the call site:
// `stringFlag(parsed.flags, "timeout")` — flagValue's own stated contract, applied one stage later
// (flagValue reads RAW argv; stringFlag reads parseArgs()'s typed result).
//
// 硬规则 5b sweep — the same two-line body grepped across the tree (code positions only, 硬规则 2),
// AFTER the extraction:
//   • the exact narrowing body ⇒ 1 hit, `gate-script-base.ts`. The four carriers are gone.
//   • `parsed.flags[...]` under ANY narrower ⇒ 2 hits: the base, and `shell-exec-bench.ts:1129`'s
//     `str(name)` = `typeof v === "string" && v.length > 0 ? v : undefined`. That one deliberately
//     reads a passed-but-EMPTY `--root ""` as ABSENT so a later guard (line ~1151) turns it into a
//     usage error — folding it into `stringFlag` (which answers `""`) would silently disable that
//     guard. A DIFFERENT contract; recorded, NOT folded.
//   • the generic `typeof x === 'string' ? x : undefined` narrow ⇒ 10 hits; the other eight narrow a
//     value that did not come from a flags record.
//   • `packages/quay/src/cli/task-log.ts:505` — `stringFlag(v: unknown): string | null`: arity-1,
//     takes a VALUE not a flags record, answers `null`, and sits on the product side of the package
//     boundary (Core must not import plugin/scripts). A DIFFERENT contract; recorded, NOT folded.
// ⛔ If a later round rules any of those IS the same concept, this list is where that sweep starts.

/** The narrowing body, whitespace-insensitive. Position-based (硬规则 2): callers pass
 *  `codeOnlyText(...)`, so the doc comments naming `stringFlag` do not count. */
const STRINGFLAG_BODY_RE =
  /const\s+value\s*=\s*(?:[\w$]+\.)*flags\s*\[\s*name\s*\]\s*;?\s*return\s+typeof\s+value\s*===\s*['"]string['"]\s*\?\s*value\s*:\s*undefined/;

/** Introduced as a binding (function/const/let/var). */
const STRINGFLAG_DECL_RE = /\b(?:function|const|let|var)\s+stringFlag\b/;

/** Pre-extraction bodies, verbatim from `develop` at the commit before this finding was disposed.
 *  Known-true samples: a predicate that stopped matching the real idiom must go RED here rather than
 *  passing vacuously (硬规则 4c). The last one is the same body under a different binding name — the
 *  scanner's own `byte-identical-body` grouping, and a shape a future copy could reappear in. */
const STRINGFLAG_PRE_EXTRACTION_SAMPLES = [
  "const stringFlag = (name: string): string | undefined => {\n    const value = parsed.flags[name];\n    return typeof value === 'string' ? value : undefined;\n  };",
  "  const stringFlag = (name: string): string | undefined => {\n    const value = parsed.flags[name];\n    return typeof value === 'string' ? value : undefined;\n  };",
  "const narrow = (name) => {\n  const value = parsed.flags[name];\n  return typeof value === 'string' ? value : undefined;\n};",
];
/** Neighbours with DIFFERENT contracts that must NOT match, or the ratchet would red on legitimate
 *  code and get "fixed" by weakening it. */
const NOT_A_STRINGFLAG_SAMPLE = "function stringFlag(v: unknown): string | null {\n  return typeof v === 'string' ? v : null;\n}";

/** The four carriers the finding named, and the shared home. */
const STRINGFLAG_FORMER_CARRIERS = [
  "agy-compat-probe.ts",
  "agy-mcp-path-probe.ts",
  "codebuddy-compat-probe.ts",
  "codebuddy-mcp-path-probe.ts",
];

test("stringFlag: the body predicate MATCHES every pre-extraction copy (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of STRINGFLAG_PRE_EXTRACTION_SAMPLES.entries()) {
    assert.ok(
      STRINGFLAG_BODY_RE.test(codeOnlyText(sample)),
      `the scan would have MISSED pre-extraction stringFlag sample #${i + 1} — the ratchet is vacuous`,
    );
  }
  assert.equal(
    STRINGFLAG_BODY_RE.test(codeOnlyText(NOT_A_STRINGFLAG_SAMPLE)),
    false,
    "the arity-1 `(v: unknown) => string | null` neighbour must not match",
  );
});

test("stringFlag: narrows a string and answers undefined for absent / boolean flags (硬规则 3b)", () => {
  assert.equal(stringFlag({ task: "GAP-1" }, "task"), "GAP-1");
  assert.equal(stringFlag({}, "task"), undefined, "an ABSENT flag is undefined");
  assert.equal(stringFlag({ json: true }, "json"), undefined, "a boolean `true` is NOT coerced to a string");
  assert.equal(stringFlag({ json: false }, "json"), undefined, "a boolean `false` is NOT coerced either");
  // CONTROL: a value the user DID pass must not read as absent. `""` stays `""` — the exact 3b hazard
  // flagValue documents one layer down (its retired falsy form is what this must not re-introduce).
  assert.equal(stringFlag({ task: "" }, "task"), "");
  assert.notEqual(stringFlag({ task: "" }, "task"), undefined, "an explicitly-passed empty value is PRESENT");
  // ... which is exactly why `shell-exec-bench.ts`'s `str` (empty ⇒ absent, for its own later usage
  // guard) is NOT this function. Pin the divergence so a future "dedup" of the two cannot land green.
  const benchesStr = (flags, name) => {
    const v = flags[name];
    return typeof v === "string" && v.length > 0 ? v : undefined;
  };
  assert.equal(benchesStr({ task: "" }, "task"), undefined, "the bench form reads empty as absent");
  assert.notEqual(stringFlag({ task: "" }, "task"), benchesStr({ task: "" }, "task"));

  // Byte-equivalence with the RETIRED private closure the four probes carried, spelled out here. The
  // extraction is only a move if the two agree on everything the duplicated body could see: an absent
  // key, a string, an empty string, both booleans, and a non-string non-boolean (a runtime shape the
  // `Record<string, string | boolean>` type forbids but parseArgs never produces — so it must fall on
  // the SAME side in both spellings, not "well, it's typed").
  const retiredPrivateClosure = (flags, name) => {
    const value = flags[name];
    return typeof value === 'string' ? value : undefined;
  };
  const battery = [{}, { task: "GAP-1" }, { task: "" }, { json: true }, { json: false }, { n: 0 }];
  for (const flags of battery) {
    for (const name of ["task", "json", "n", "missing"]) {
      assert.equal(
        stringFlag(flags, name),
        retiredPrivateClosure(flags, name),
        `divergence from the retired copy for ${JSON.stringify(flags)} / ${name}`,
      );
    }
  }
});

test("stringFlag: defined exactly ONCE under plugin/scripts (gate-script-base.ts)", () => {
  const defs = scriptTsFiles().filter((f) => STRINGFLAG_DECL_RE.test(codeOnlyText(sourceOf(f))));
  assert.deepEqual(
    defs,
    ["gate-script-base.ts"],
    `stringFlag must have a single definition; found: ${defs.length ? defs.join(", ") : "none"}`,
  );
});

test("stringFlag: no former carrier declares it, and each IMPORTS it from the base (extracted ≠ deleted)", () => {
  // BOTH quote styles: these four probes spell their base import with SINGLE quotes, unlike the
  // double-quoted carriers the sibling ratchets above cover.
  const IMPORT_RE = /import\s*\{[^}]*\bstringFlag\b[^}]*\}\s*from\s*['"]\.\/gate-script-base\.ts['"]/;
  for (const rel of STRINGFLAG_FORMER_CARRIERS) {
    const code = codeOnlyText(sourceOf(rel));
    assert.doesNotMatch(code, STRINGFLAG_DECL_RE, `${rel} still declares stringFlag`);
    assert.equal(STRINGFLAG_BODY_RE.test(code), false, `${rel} still carries a copy of the narrowing body`);
    // Deleting the private copy without importing the shared one would still link-check, so this half
    // is not redundant — it distinguishes "extracted" from "deleted".
    assert.match(sourceOf(rel), IMPORT_RE, `${rel} must import stringFlag from gate-script-base.ts`);
  }
  assert.match(
    codeOnlyText(sourceOf("gate-script-base.ts")),
    /export function stringFlag\s*\(/,
    "the shared definition lives in gate-script-base.ts",
  );
});

test("stringFlag: deleting the shared export makes a carrier import fail (the mechanism is real)", () => {
  withTempDir("stringflag-negctl-", (dir) => {
    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export const OTHER = 1;\n");
    fs.writeFileSync(
      path.join(dir, "consumer.ts"),
      'import { stringFlag } from "./gate-script-base.ts";\nconsole.log(stringFlag({}, "x"));\n',
    );
    const missing = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(missing.status, 0, "a consumer importing an absent export must fail to link");

    fs.writeFileSync(path.join(dir, "gate-script-base.ts"), "export function stringFlag() { return undefined; }\n");
    const present = spawnSync("node", ["--experimental-strip-types", "consumer.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(present.status, 0, "the same consumer links once the export is present");
  });
});

// ── makeCliFail: the per-script `<prefix>: ${msg}` + process.exit closure is declared NOWHERE ─────
// Finding `fail-stderr-exit-x3` (routine `semantic-dedup-scan`, runId
// semantic-dedup-scan-1798717507069) named three scripts that each carried the same program-prefixed
// stderr message plus a `process.exit(code)` helper while gate-script-base.ts already exported
// makeCliFail. Binding them once is not enough — this ratchet makes a NEW copy red, so the family
// cannot quietly re-grow (hard rule 5b: the defect is a CLUSTER, not the one reported instance).
//
// BOUNDARY (stated, not hidden): the predicate reads one function's body between `function … {` and
// the next `}`, so a copy that wraps the write inside a nested block is NOT matched. That copy is
// still a different shape from the one this finding fixed; what this ratchet forbids is the flat
// clone that was actually duplicated here.
const FAIL_CLOSURE_SHAPE_RE =
  /function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*never)?\s*\{[^}]*(?:process\.stderr\.write|console\.error)\(\s*`([A-Za-z][\w.-]*): \$\{(\w+)\}\\n`\s*\)[^}]*process\.exit\(/;

/** The four closures the finding left behind, verbatim from git history before the extraction
 *  (archguard-runner.ts `fail`/`usage`, obligation-ledger.ts `fail`, resolve-quay-cli.ts `fail`).
 *  If the predicate stops matching these, the ratchet is vacuous and a real copy would pass unseen. */
const FAIL_CLOSURE_PRE_EXTRACTION_SAMPLES = [
  "function fail(msg: string): never {\n" +
    "  process.stderr.write(`archguard-runner: ${msg}\\n`);\n" +
    "  process.exit(1);\n" +
    "}",
  "function usage(msg: string): never {\n" +
    "  process.stderr.write(`archguard-runner: ${msg}\\n`);\n" +
    "  process.stderr.write(USAGE_TEXT);\n" +
    "  process.exit(2);\n" +
    "}",
  "function fail(msg: string): never {\n" +
    "  process.stderr.write(`obligation-ledger: ${msg}\\n`);\n" +
    "  process.exit(2);\n" +
    "}",
  "function fail(message: string, code: number): never {\n" +
    "  process.stderr.write(`resolve-quay-cli: ${message}\\n`);\n" +
    "  process.exit(code);\n" +
    "}",
];

/** Neighbours with a DIFFERENT contract that must NOT match, or the ratchet reds on legitimate code
 *  and gets "fixed" by weakening it. */
const NOT_A_FAIL_CLOSURE_SAMPLES = [
  // suite-evidence-report.ts `fail`: returns the code (never exits) and appends the USAGE text.
  "function fail(message: string): number {\n" +
    "  process.stderr.write(`suite-evidence-report: ${message}\\n${USAGE}\\n`);\n" +
    "  return 2;\n" +
    "}",
  // select-tests-for-touches.ts: a downgraded WARNING on stderr, no exit.
  "process.stderr.write(`warning: ${msg}\\n`);",
  // worker-driver.ts resident-loop log: message + stack, not a `<program>: ${msg}` failure line.
  "process.stderr.write(`worker-driver resident-loop error (round=${round} step=${step}): ${message}\\n${stack}\\n`);",
  // makeCliFail itself: the prefix is a PARAMETER, not a literal program name.
  "console.error(`${prefix}: ${msg}`);",
];

test("makeCliFail: the fail-closure predicate MATCHES every pre-extraction body (guards against a vacuous ratchet)", () => {
  for (const [i, sample] of FAIL_CLOSURE_PRE_EXTRACTION_SAMPLES.entries()) {
    assert.match(
      sample,
      FAIL_CLOSURE_SHAPE_RE,
      `the scan would have MISSED pre-extraction body #${i + 1} — the ratchet is vacuous`,
    );
  }
});

test("makeCliFail: neighbours with a DIFFERENT contract do not match the predicate", () => {
  for (const [i, sample] of NOT_A_FAIL_CLOSURE_SAMPLES.entries()) {
    assert.doesNotMatch(
      sample,
      FAIL_CLOSURE_SHAPE_RE,
      `neighbour #${i + 1} has a DIFFERENT contract and must not match`,
    );
  }
});

test("makeCliFail: no script under plugin/scripts declares its own <prefix>: ${msg} + exit closure", () => {
  const defs = scriptTsFiles().filter((f) => FAIL_CLOSURE_SHAPE_RE.test(sourceOf(f)));
  assert.deepEqual(
    defs,
    [],
    `no module-level \`<program>: \${msg}\` + process.exit closure may be declared (use makeCliFail); found in: ${defs.join(", ") || "none"}`,
  );
});

test("makeCliFail: the three finding carriers import and CALL the shared helper (extracted, not deleted)", () => {
  for (const rel of ["archguard-runner.ts", "obligation-ledger.ts", "resolve-quay-cli.ts"]) {
    assert.match(
      sourceOf(rel),
      /import \{[^}]*\bmakeCliFail\b[^}]*\} from "\.\/gate-script-base\.ts"/,
      `${rel} must import makeCliFail from gate-script-base.ts`,
    );
    assert.match(sourceOf(rel), /\bmakeCliFail\(/, `${rel} imports makeCliFail but never calls it`);
  }
  assert.match(
    codeOnlyText(sourceOf("gate-script-base.ts")),
    /export function makeCliFail\s*\(/,
    "the shared definition lives in gate-script-base.ts",
  );
});

test("makeCliFail: exitCode defaults to 2 and is returned verbatim otherwise", () => {
  const human = captureStream("stderr", () => makeCliFail("demo", false)("boom"));
  assert.equal(human.value, 2, "the default exit code stays 2 — the wave-1 callers `return fail(...)` it");
  assert.equal(human.out(), "demo: boom\n", "human mode prints `<prefix>: <msg>` to stderr");

  const failClosed = captureStream("stderr", () => makeCliFail("demo", false, 1)("nope"));
  assert.equal(failClosed.value, 1, "a caller that fails closed passes its own exit code");
  assert.equal(failClosed.out(), "demo: nope\n", "the prefix is preserved for any exit code");

  const json = captureStream("stdout", () => makeCliFail("demo", true, 64)("bad flag"));
  assert.equal(json.value, 64, "--json mode returns the requested code too");
  assert.deepEqual(
    JSON.parse(json.out()),
    { ok: false, error: "bad flag" },
    "--json mode prints the machine-readable failure on stdout",
  );
});

// @test-group engine
// not-evaluated-report.test.mjs — the ONE report-level NOT-EVALUATED envelope constructor, and the
// guard that keeps the nine hand-built copies from coming back
// (tasks/gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine; finding
// `not-evaluated-envelope-nine`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798803948836`).
//
// WHAT WAS WRONG (and what each arm below would have caught):
//   · seven scripts built `{evaluated:false, reason, …emptied skeleton}` by hand; no existing helper
//     could express it (driver-result.ts#notEvaluated is a VERDICT union — `{state:"not-evaluated",
//     reason}` — and a verdict cannot carry a body), so a ninth spelling was only a matter of time;
//   · the bone key drifted — six files call the cause `reason`, role-carrier-criterion-address-check.ts
//     called it `cause`, so a reader keyed on the shared key read `undefined` there and the
//     NOT-EVALUATED state degraded into "no reason given" (硬规则 3b);
//   · the null-vs-zero count policy was never declared anywhere: ready-pool-starvation.ts empties its
//     counts to `null`, sh-census-check.ts to 0 — both defensible, neither stated, so a reader could
//     not tell which convention a report's numbers followed.
//
// The arms: (1) the bone cannot be overwritten by a body; (2) an empty reason throws (an envelope
// with no cause is the defect itself); (3) an undeclared counts policy throws; (4) `emptiedCountsViolations`
// names the exact field that breaks a declared policy; (5) the POPULATION guard — the seven converted
// files import the constructor, build no envelope of their own, and never spell the drifted key.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  notEvaluatedReport,
  notEvaluatedEnvelope,
  emptiedCountsViolations,
  NOT_EVALUATED_REASON_KEY,
  NOT_EVALUATED_BONE_KEYS,
  DRIFTED_CAUSE_KEYS,
} from "../scripts/not-evaluated-report.ts";
// Position-based detection (硬规则 2): `buildNonCodeMask` masks comments, strings, TEMPLATE literals and
// regex literals — `codeOnlyText` (source-text-lib) masks comments only, which would let a mention
// inside a help-text template (`… 含 evaluated:false …`) or inside my own JSDoc count as code.
import { buildNonCodeMask } from "../scripts/checker-lib.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(HERE, "..", "scripts");

/** `src` with every non-code position blanked to a space — length- and line-preserving, so a hit's
 *  line number is still readable and a plain regex match is a position judgment. */
function codeOnly(src) {
  const mask = buildNonCodeMask(src);
  const out = [];
  for (let i = 0; i < src.length; i++) out.push(mask[i] === 1 ? " " : src[i]);
  return out.join("");
}

/** The finding's own population — the seven files that hand-built the envelope. Kept as an explicit
 *  LIST (not a glob) so adding a member is a deliberate act, and so the population is enumerable in
 *  review rather than implied. `maxOwnEnvelopes` is the MEASURED count of `evaluated: false` object
 *  literals that legitimately remain in that file after the conversion, each with its reason. */
const POPULATION = [
  // ready-pool-starvation.ts keeps ONE: the builder pre-fill at analyzeStarvation()'s `const report =`
  // — it is overwritten (`report.evaluated = true`) before every normal return, and EVERY early return
  // goes through notEvaluated(). It never escapes as an envelope; measured by reading every `return`
  // in that function (5 of them) against the single `report.evaluated = true`.
  { file: "ready-pool-starvation.ts", maxOwnEnvelopes: 1 },
  { file: "sh-census-check.ts", maxOwnEnvelopes: 0 },
  { file: "shipped-set-rules.ts", maxOwnEnvelopes: 0 },
  { file: "shipped-shell-reachability.ts", maxOwnEnvelopes: 0 },
  { file: "touches-relax-tighten.ts", maxOwnEnvelopes: 0 },
  { file: "routine-file-gate.ts", maxOwnEnvelopes: 0 },
  { file: "role-carrier-criterion-address-check.ts", maxOwnEnvelopes: 0 },
];

/** The declared policy per population file. Written out here so a policy CHANGE is visible in a diff
 *  instead of silently riding along inside a refactor. */
const DECLARED_POLICY = {
  "ready-pool-starvation.ts": "null",
  "sh-census-check.ts": "zero",
  "shipped-set-rules.ts": "zero",
  "shipped-shell-reachability.ts": "zero",
  "touches-relax-tighten.ts": "zero",
  "routine-file-gate.ts": "zero",
  "role-carrier-criterion-address-check.ts": "zero",
};

const readScript = (file) => fs.readFileSync(path.join(SCRIPTS, file), "utf8");

// ── ARM 1 — the bone is applied LAST, so a body cannot half-rebuild the envelope ─────────────────
test("the bone wins over the body: a body smuggling evaluated/reason cannot override it", () => {
  // A cast is the ONLY way past the type-level `?: never` guard, and this arm proves the RUNTIME
  // order holds even then — the guard is not merely a type-checker opinion.
  const smuggled = { evaluated: true, reason: "the body's own claim", verdict: "not-evaluated" };
  const report = notEvaluatedReport("the real cause", "zero", /** @type {any} */ (smuggled));
  assert.equal(report.evaluated, false, "the bone must be spread LAST — a body may never set evaluated");
  assert.equal(report.reason, "the real cause", "the bone's reason must survive a body that carries one");
  assert.equal(report.verdict, "not-evaluated", "the body's own fields are carried through unchanged");
  assert.equal(report.countsPolicy, "zero");
});

test("countsPolicy is a REQUIRED, NAMED field — the null-vs-zero policy is a reading, not a convention", () => {
  const r = notEvaluatedReport("unreadable store", "null", { scanned: null });
  assert.equal(r.countsPolicy, "null");
  const z = notEvaluatedReport("nothing scanned", "zero", { scanned: 0 });
  assert.equal(z.countsPolicy, "zero");
  // An undeclared/unknown policy is refused rather than defaulted: defaulting is exactly how the
  // second drift (no declaration anywhere) would come back.
  assert.throws(() => notEvaluatedReport("x", /** @type {any} */ (undefined), {}), /countsPolicy/);
  assert.throws(() => notEvaluatedReport("x", /** @type {any} */ ("none"), {}), /countsPolicy/);
});

// ── ARM 2 — an empty cause is the defect, not a short form of it ────────────────────────────────
test("an empty reason THROWS: NOT-EVALUATED without a cause is the failure shape itself", () => {
  for (const bad of ["", "   ", null, undefined, 42]) {
    assert.throws(
      () => notEvaluatedReport(/** @type {any} */ (bad), "zero", {}),
      /reason/,
      `reason ${JSON.stringify(bad)} must be refused — 缺值 ≠ 「已评估且无原因」`,
    );
    assert.throws(() => notEvaluatedEnvelope(/** @type {any} */ (bad)), /reason/);
  }
  assert.deepEqual(notEvaluatedEnvelope("a real cause"), { evaluated: false, reason: "a real cause" });
});

test("the canonical bone key is `reason`; the drifted `cause` spelling is not produced", () => {
  assert.equal(NOT_EVALUATED_REASON_KEY, "reason");
  assert.deepEqual([...NOT_EVALUATED_BONE_KEYS], ["evaluated", "reason", "countsPolicy"]);
  assert.deepEqual([...DRIFTED_CAUSE_KEYS], ["cause"]);
  const r = notEvaluatedReport("m", "zero", { violations: [] });
  assert.deepEqual(Object.keys(r).sort(), ["countsPolicy", "evaluated", "reason", "violations"]);
  assert.equal("cause" in r, false, "the envelope must never carry the drifted key");
});

// ── ARM 4 — the policy is CHECKABLE against the report it was declared for ─────────────────────
test("emptiedCountsViolations names the exact field that breaks a declared policy", () => {
  // "zero": every numeric leaf must be 0 — the survival of a nonzero count means the report is
  // carrying a REAL reading under `evaluated:false`, which is the contradiction this arm exists for.
  assert.deepEqual(
    emptiedCountsViolations({ evaluated: false, reason: "r", countsPolicy: "zero", totals: { files: 0, bytes: 0 } }, "zero"),
    [],
  );
  assert.deepEqual(
    emptiedCountsViolations({ evaluated: false, reason: "r", countsPolicy: "zero", totals: { files: 3 } }, "zero"),
    ["totals.files"],
    "a nonzero count under a zero-policy envelope is named, not merely flagged",
  );
  // "null": no numeric leaf may survive at all.
  assert.deepEqual(
    emptiedCountsViolations({ evaluated: false, reason: "r", countsPolicy: "null", scanned: null, reasons: null }, "null"),
    [],
  );
  assert.deepEqual(
    emptiedCountsViolations({ evaluated: false, reason: "r", countsPolicy: "null", scanned: 0 }, "null"),
    ["scanned"],
    "a 0 where the policy says null is drift in the OTHER direction and is named too",
  );
  // Exemptions are per-report inputs (a threshold actually read, a `top` argument), never results.
  assert.deepEqual(
    emptiedCountsViolations({ evaluated: false, reason: "r", countsPolicy: "zero", top: 10, readings: { fanIn: 4 } }, "zero", ["top", "readings"]),
    [],
  );
});

// ── ARM 5 — the POPULATION guard: the nine hand-built copies stay gone ─────────────────────────
/** True iff `spec` is imported by a REAL import statement. The specifier itself is a string literal
 *  (masked), so the judgment is made on the `from` keyword, which is code — a comment that merely
 *  mentions the module name does not satisfy this (硬规则 2). */
function hasCodeImport(src, spec) {
  const mask = buildNonCodeMask(src);
  for (const m of src.matchAll(/from\s*(["'])([^"']+)\1/g)) {
    if (mask[m.index] !== 0) continue;
    if (m[2] === spec) return true;
  }
  return false;
}

test("every population file builds its envelope through the ONE constructor", () => {
  const offenders = [];
  for (const { file } of POPULATION) {
    const src = readScript(file);
    const code = codeOnly(src); // a mention in prose/comment does not count (硬规则 2)
    if (!hasCodeImport(src, "./not-evaluated-report.ts")) {
      offenders.push(`${file}: does not import ./not-evaluated-report.ts`);
    }
    if (!/notEvaluatedReport\(|notEvaluatedEnvelope\(/.test(code)) {
      offenders.push(`${file}: calls neither notEvaluatedReport() nor notEvaluatedEnvelope()`);
    }
  }
  assert.deepEqual(offenders, [], `hand-built envelopes must route through the constructor:\n${offenders.join("\n")}`);
});

test("no population file builds MORE `evaluated: false` literals than its measured allowance", () => {
  // The allowance is per-file and MEASURED (see POPULATION's comment), never a blanket 0: a blanket
  // rule would be satisfied by renaming the field, which is not the property we want to hold.
  const offenders = [];
  for (const { file, maxOwnEnvelopes } of POPULATION) {
    const code = codeOnly(readScript(file));
    const n = (code.match(/evaluated:\s*false/g) ?? []).length;
    if (n > maxOwnEnvelopes) {
      offenders.push(`${file}: ${n} hand-built 'evaluated: false' literal(s), allowance ${maxOwnEnvelopes}`);
    }
  }
  assert.deepEqual(offenders, [], offenders.join("\n"));
});

test("no population file spells the drifted bone key `cause:`", () => {
  const offenders = [];
  for (const { file } of POPULATION) {
    const code = codeOnly(readScript(file));
    // `cause` as an OBJECT KEY (the bone position). `causes.push(…)`-style identifiers are not keys
    // and must not be flagged, so the pattern is anchored on the key-colon form.
    if (/(^|[\s{,])cause\s*:/m.test(code)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `these files re-introduced the drifted key 'cause:': ${offenders.join(", ")}`);
});

test("each population file DECLARES its null-vs-zero policy as a literal at the call site", () => {
  // The policy is a STRING literal, so it is masked in `code` — the call token is located at a code
  // position in the masked text, then the literal itself is read from the ORIGINAL source at that
  // offset. That keeps the judgment position-based without blinding it to the value being judged.
  const offenders = [];
  for (const { file } of POPULATION) {
    const src = readScript(file);
    const mask = buildNonCodeMask(src);
    const declared = [];
    for (const m of src.matchAll(/notEvaluatedReport\(/g)) {
      if (mask[m.index] !== 0) continue; // inside a comment/string ⇒ not a call site
      const tail = src.slice(m.index, m.index + 400).replace(/\s+/g, " ");
      const lit = tail.match(/^notEvaluatedReport\(\s*(?:"[^"]*"|[^,()]+?)\s*,\s*"([^"]*)"/);
      declared.push(lit ? lit[1] : null);
    }
    if (declared.length === 0) continue; // this file may legitimately use only the thin form
    for (const p of declared) {
      if (p === null) {
        offenders.push(`${file}: notEvaluatedReport() call site does not pass a literal policy`);
        continue;
      }
      if (p !== "null" && p !== "zero") offenders.push(`${file}: undeclared policy ${JSON.stringify(p)}`);
      if (p !== DECLARED_POLICY[file]) {
        offenders.push(`${file}: declares "${p}" but this test's DECLARED_POLICY says "${DECLARED_POLICY[file]}" — change BOTH, deliberately`);
      }
    }
  }
  assert.deepEqual(offenders, [], offenders.join("\n"));
});

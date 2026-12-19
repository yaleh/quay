// @test-group engine
// first-json-object-mirror.test.mjs — the declared MIRROR-PAIR pin for `firstJsonObject`
// (architecture-analysis finding `first-json-object-byte-identical-in-3-files`, routine
// `architecture-analysis`, runId `architecture-analysis-1797679467587`: THREE 24-line bodies whose
// normalized text hashed identically — packages/quay/src/semantic/task-semantic-service.ts,
// plugin/scripts/task-semantic-routine.ts, plugin/scripts/report-model-host.ts).
//
// The resolution is ONE ALGORITHM PER HOME, not one file:
//   · the two PLUGIN copies collapse to a single plugin home — report-model-host.ts — and
//     task-semantic-routine.ts imports it (硬规则 5b: a second copy drifts the first time the
//     string/escape scan is fixed);
//   · the CORE copy cannot import the plugin tree (plugin/scripts is laid into consumer
//     workspaces where packages/quay/src need not exist, so the pair can never share an import),
//     so it stays as a DECLARED `⛔ MIRROR` of the plugin home.
//
// What makes the mirror safe is this file: both homes are imported and pinned to agree on ONE
// fixture set. The NEGATIVE CONTROL is the half that keeps the pin from being vacuous — it runs a
// retired/plausible-divergent implementation (depth counting WITHOUT string/escape awareness, the
// obvious "simplification" someone would write) through the SAME agreement predicate and asserts
// the predicate goes RED. An agreement assertion over fixtures that exercise nothing would pass
// for any two copies; the control proves the predicate can tell them apart.
//
// Run: scripts/test.sh plugin/test/first-json-object-mirror.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// The plugin home (the one the routine now imports).
import { firstJsonObject as pluginCopy } from "../scripts/report-model-host.ts";
// The Core-layer declared mirror (cannot import the plugin tree — see the header).
import { firstJsonObject as coreCopy } from "../../packages/quay/src/semantic/task-semantic-service.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PLUGIN_HOME = path.join(REPO_ROOT, "plugin", "scripts", "report-model-host.ts");
const ROUTINE = path.join(REPO_ROOT, "plugin", "scripts", "task-semantic-routine.ts");
const CORE_MIRROR = path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "task-semantic-service.ts");

/** One fixture set for BOTH homes. Each arm names the property it holds the pair to, so a drift
 *  reports WHICH semantic was lost rather than "some strings differ". */
const FIXTURES = [
  { name: "bare object", input: '{"a":1}', expected: '{"a":1}' },
  { name: "prose around the object", input: 'Sure! Here it is:\n{"summary":"x"}\nDone.', expected: '{"summary":"x"}' },
  { name: "markdown fence", input: '```json\n{"a":1}\n```', expected: '{"a":1}' },
  { name: "nested objects", input: '{"a":{"b":2},"c":3}', expected: '{"a":{"b":2},"c":3}' },
  // The arm that separates depth counting from string awareness: a `}` INSIDE a JSON string must
  // not close the object.
  { name: "brace inside a string", input: '{"a":"}"}', expected: '{"a":"}"}' },
  { name: "escaped quote inside a string", input: '{"a":"say \\"hi\\""}', expected: '{"a":"say \\"hi\\""}' },
  { name: "two objects: the FIRST balanced one wins", input: '{"a":1} and {"b":2}', expected: '{"a":1}' },
  { name: "unterminated object", input: '{"a":1', expected: null },
  { name: "unterminated string", input: '{"a":"x}', expected: null },
  { name: "no brace at all", input: 'no json here', expected: null },
  { name: "empty text", input: "", expected: null },
  { name: "null text", input: null, expected: null },
];

/** The RETIRED/plausible-divergent implementation: brace-depth only, blind to strings and escapes.
 *  This is the copy the pin must be able to REFUSE — if the predicate cannot separate it from the
 *  homes, the agreement arm above proves nothing. */
function retiredDepthOnly(text) {
  const s = String(text ?? "");
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < s.length; i += 1) {
    if (s[i] === "{") depth += 1;
    else if (s[i] === "}") {
      depth -= 1;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

/** The one agreement predicate every arm goes through: the fixtures where `a` and `b` disagree. */
function disagreements(a, b) {
  return FIXTURES.filter((f) => a(f.input) !== b(f.input)).map((f) => f.name);
}

// ── the pin: the two HOMES must agree on every fixture ──────────────────────────────────────

test("mirror pin: the plugin home and the Core mirror agree on the fixture set", () => {
  assert.deepEqual(disagreements(pluginCopy, coreCopy), []);
});

test("the fixture set itself: both homes return the documented value (one by one)", () => {
  for (const f of FIXTURES) {
    assert.equal(pluginCopy(f.input), f.expected, `plugin home: ${f.name}`);
    assert.equal(coreCopy(f.input), f.expected, `Core mirror: ${f.name}`);
  }
});

// ── negative control: the same predicate must go RED on a divergent implementation ──────────

test("negative control: the retired depth-only implementation DISAGREES with the homes", () => {
  const vsPlugin = disagreements(retiredDepthOnly, pluginCopy);
  assert.ok(
    vsPlugin.length > 0,
    "the agreement predicate cannot tell the retired implementation apart — the pin would be vacuous",
  );
  // Name the semantic the control loses, so a future narrowing of the fixtures is visible.
  assert.ok(vsPlugin.includes("brace inside a string"), `expected the string-awareness arm to fail, got ${JSON.stringify(vsPlugin)}`);
  assert.ok(disagreements(retiredDepthOnly, coreCopy).length > 0, "the control must also disagree with the Core mirror");
});

// ── structural pins: the plugin pair stays collapsed, and both homes DECLARE the mirror ─────

test("structural: task-semantic-routine.ts imports the plugin home and defines no second copy", () => {
  const src = fs.readFileSync(ROUTINE, "utf8");
  assert.match(
    src,
    /import \{ firstJsonObject \} from "\.\/report-model-host\.ts";/,
    "task-semantic-routine.ts must import firstJsonObject from its plugin home",
  );
  // A definition would reintroduce the copy. (`function firstJsonObject(` never appears in the
  // import/re-export lines above, so this is not satisfied by them.)
  assert.doesNotMatch(src, /function firstJsonObject\s*\(/, "task-semantic-routine.ts must not define firstJsonObject again");
});

test("structural: both homes carry the declared MIRROR note pointing at each other", () => {
  const pluginSrc = fs.readFileSync(PLUGIN_HOME, "utf8");
  const coreSrc = fs.readFileSync(CORE_MIRROR, "utf8");
  assert.match(
    pluginSrc,
    /⛔ MIRROR: `packages\/quay\/src\/semantic\/task-semantic-service\.ts::firstJsonObject`/,
    "the plugin home must declare the Core mirror",
  );
  assert.match(
    coreSrc,
    /⛔ MIRROR: `plugin\/scripts\/report-model-host\.ts::firstJsonObject`/,
    "the Core copy must declare itself a mirror of the plugin home",
  );
  assert.ok(
    pluginSrc.includes("first-json-object-mirror.test.mjs") && coreSrc.includes("first-json-object-mirror.test.mjs"),
    "both notes must name the pin (this file), so a future editor knows where the agreement is enforced",
  );
});

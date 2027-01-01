// @test-group engine
// line-probe-lib.test.mjs — contract pin + POSITIONAL GUARD for the ONE "first of N regexes wins"
// line probe in plugin/scripts.
//
// Why this file exists: routine finding
// `duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact` (routine `architecture-analysis`,
// runId `architecture-analysis-1798815247515`, ArchGuard duplicate group ecc7ffbd7ed7df81) reported the
// body `const m = /re/.exec(line); if (m) return m[1];` written TWICE then `return null` in two
// carriers (plugin/scripts/oom-classify.ts#lineTs and
// plugin/scripts/worker-retry-exemption.ts#staticBlockNamedArtifact). Extracting it is only half the
// fix — an extracted function that nothing pins can be re-inlined or silently re-specified. So this
// file does two things:
//
//   1. CONTRACT — drive firstCaptured over the branches the two carriers actually have: first-pattern
//      wins, no-pattern-matches reads as null, a pattern that matches but captures nothing also reads
//      as null (⛔ not undefined, and ⛔ not ""), and a stateful /g/ literal cannot leak lastIndex
//      between calls. The last arm is the 硬规则 4b one: a reading that depends on call order is not a
//      reading, so the SAME input is asserted to read the same on call 1 and call 2.
//
//   2. GUARD — the two-consecutive-probes-then-`return null` shape has exactly ZERO carriers on the
//      probe's own surfaces, because every line-probe now goes through line-probe-lib.ts. The guard
//      carries its OWN positive control (it must fire on a known-true sample) and negative control (it
//      must NOT fire on a comment mentioning the shape, nor on the one-probe sibling `field()` that
//      this task deliberately left alone) — 硬规则 2/3b: a predicate that cannot be shown to fire is
//      not a measurement, and a zero count alone proves nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firstCaptured } from "../scripts/line-probe-lib.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");
const PACKAGES_DIR = path.join(REPO_ROOT, "packages");
const LIB_NAME = "line-probe-lib.ts";

// ── 1. contract ────────────────────────────────────────────────────────────────────────────────

test("contract: the FIRST matching pattern wins, regardless of specificity", () => {
  // Both patterns are anchored at the start and BOTH match this line, so order alone decides — the
  // broader `^(\d{4})` listed first must win over the narrower `^(\d{4}-\d{2})`, not the reverse.
  const line = "2026-12-11T12:21:17+0800";
  assert.equal(firstCaptured(line, [/^(\d{4})/, /^(\d{4}-\d{2})/]), "2026");
  // Reversed order ⇒ the other pattern's group. Same input, different declared order, different
  // reading: the helper does not silently prefer one.
  assert.equal(firstCaptured(line, [/^(\d{4}-\d{2})/, /^(\d{4})/]), "2026-12");
});

test("contract: no pattern matches ⇒ null (the third arm the carriers each spelled `return null`)", () => {
  assert.equal(firstCaptured("no stamp on this line", [/^(\d{4}-)/, /^([A-Z][a-z]{2}\s+)/]), null);
  assert.equal(firstCaptured("", [/^(\d{4}-)/]), null);
});

test("contract: a match that captures NOTHING reads as null, never undefined and never \"\"", () => {
  // `(\d+)?` did not participate; a bare group-less pattern captures nothing at all.
  assert.equal(firstCaptured("abc", [/(\d+)?/]), null, "an unmatched optional group is null, not undefined");
  assert.equal(firstCaptured("abc", [/abc/]), null, "a pattern with no group has no group 1");
  assert.equal(firstCaptured("", [/(b*)/]), "", "an empty PARTICIPATING group is the empty string — distinct from null");
});

test("contract: a stateful /g/ literal cannot leak lastIndex between calls (硬规则 4b)", () => {
  const stateful = [/^(\d{4})/g];
  const line = "2026-12-11T12:21:17+0800";
  assert.equal(firstCaptured(line, stateful), "2026", "call 1");
  assert.equal(firstCaptured(line, stateful), "2026", "call 2 — the same input must not read differently");
  assert.equal(firstCaptured(line, stateful), "2026", "call 3");
});

test("contract: the carriers' own regex pairs keep their observed behaviour through the helper", () => {
  // The two pairs are copied literal-for-literal from the call sites. This is the arm that fails if
  // someone "tidies" a pattern while moving it into the array.
  const stamps = [/^(\d{4}-\d{2}-\d{2}T[0-9:.+-]+)/, /^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/];
  assert.equal(firstCaptured("Dec 11 12:21:17 host kernel: invoked oom-killer", stamps), "Dec 11 12:21:17");
  assert.equal(firstCaptured("2026-12-11T12:21:17+0800 host kernel: oom-kill:", stamps), "2026-12-11T12:21:17+0800");
  assert.equal(firstCaptured("reboot: Restarting system", stamps), null);

  const artifact = [/^\s+-\s+(\S+)\s+\([a-z0-9_-]+\)\s*:/, /^\s*VIOLATION:\s*(\S+)\s*(?:—|-)\s*\S+\s*:/];
  assert.equal(firstCaptured("  - checker-mutation-check.ts (json): --json claimed but no JSON", artifact), "checker-mutation-check.ts");
  assert.equal(firstCaptured("  VIOLATION: foo-check.ts — code: something", artifact), "foo-check.ts");
  assert.equal(firstCaptured("      plain - not an artifact line", artifact), null);
});

// ── 2. positional guard: the two-probe body has exactly ZERO carriers ─────────────────────────

/** One probe of the duplicated body: `const <id> = /<re>/<flags>.exec(<id>); if (<id>) return <id>[1];`
 *  with the SAME identifier reused in all three positions (that reuse is what makes the two sites a
 *  Type-2 clone, and it is also what keeps this from matching unrelated `exec` call sites). The regex
 *  body admits escaped characters so a pattern carrying `\/` or `\.` is still one probe. */
const PROBE = /const\s+(\w+)\s*=\s*\/(?:[^\/\n\\]|\\.)+\/[a-z]*\s*\.exec\(\s*(\w+)\s*\)\s*;\s*\n\s*if\s*\(\s*\1\s*\)\s*return\s*\1\s*\[\s*1\s*\]\s*;/g;

/** Start offsets of the TWO-CONSECUTIVE-PROBES-then-`return null` shape ([] = not this body).
 *  "Consecutive" is asserted, not assumed: only WHITESPACE may sit between the two probes (comments
 *  are already masked away by codeOnlyText), so two probes separated by any other logic are NOT
 *  reported as this duplicate. */
function twoProbeHits(code) {
  const ms = [...code.matchAll(PROBE)];
  const hits = [];
  for (let i = 0; i + 1 < ms.length; i++) {
    const a = ms[i];
    const b = ms[i + 1];
    const between = code.slice(a.index + a[0].length, b.index);
    if (!/^\s*$/.test(between)) continue;
    const after = code.slice(b.index + b[0].length, b.index + b[0].length + 80);
    if (!/^\s*\n?\s*return\s+null\s*;/.test(after)) continue;
    hits.push(a.index);
  }
  return hits;
}

function walkSources(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") walkSources(p, out);
      continue;
    }
    if (!/\.(ts|mjs|js)$/.test(entry.name)) continue;
    if (/\.test\.(ts|mjs|js)$/.test(entry.name)) continue;
    out.push(p);
  }
  return out;
}

test("guard positive+negative control: the predicate fires on the body and NOT on a mention or a one-probe sibling", () => {
  // Positive: the pre-extraction body, verbatim in shape from both carriers.
  const real = codeOnlyText(
    "function lineTs(line: string): string | null {\n" +
      "  const iso = /^(\\d{4}-\\d{2}-\\d{2}T[0-9:.+-]+)/.exec(line);\n" +
      "  if (iso) return iso[1];\n" +
      "  const short = /^([A-Z][a-z]{2}\\s+\\d{1,2}\\s+\\d{2}:\\d{2}:\\d{2})/.exec(line);\n" +
      "  if (short) return short[1];\n" +
      "  return null;\n}",
  );
  assert.equal(twoProbeHits(real).length, 1, "the predicate must fire on a known-true sample");

  // Negative control A: a COMMENT describing the body must never satisfy it (硬规则 2 — position,
  // not keyword presence).
  const mentioned = codeOnlyText(
    "// the old body was `const m = /re/.exec(line); if (m) return m[1];` twice then `return null`.\n" +
      "export const unrelated = 1;\n",
  );
  assert.deepEqual(twoProbeHits(mentioned), [], "a comment must never satisfy the predicate");

  // Negative control B: the ONE-probe sibling this task deliberately left alone (oom-classify's
  // `field`). It is the closest look-alike in the same file and must stay unextracted.
  const oneProbe = codeOnlyText(
    "function field(line: string, key: string): string | null {\n" +
      "  const m = new RegExp(`(?:^|[,\\\\s])${key}=([^,\\\\s]*)`).exec(line);\n" +
      "  if (!m) return null;\n" +
      '  return m[1] === "" ? "" : m[1];\n}',
  );
  assert.deepEqual(twoProbeHits(oneProbe), [], "a one-probe shape is not this duplicate");

  // Negative control C: two probes SEPARATED by other logic are not the consecutive body.
  const separated = codeOnlyText(
    "function f(line: string): string | null {\n" +
      "  const a = /^(a+)/.exec(line);\n" +
      "  if (a) return a[1];\n" +
      "  doSomethingElse();\n" +
      "  const b = /^(b+)/.exec(line);\n" +
      "  if (b) return b[1];\n" +
      "  return null;\n}",
  );
  assert.deepEqual(twoProbeHits(separated), [], "an interleaved probe pair is not the duplicated body");
});

test("guard: both carriers import the shared helper (⛔ neither kept a private copy)", () => {
  for (const rel of ["plugin/scripts/oom-classify.ts", "plugin/scripts/worker-retry-exemption.ts"]) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.match(src, /from "\.\/line-probe-lib\.ts"/, `${rel} must import line-probe-lib.ts`);
  }
});

test("guard: the two-probe body has ZERO carriers on the probe's own surfaces", () => {
  const files = fs
    .readdirSync(SCRIPTS_DIR)
    .filter((n) => /\.(ts|mjs|js)$/.test(n))
    .map((n) => path.join(SCRIPTS_DIR, n));
  for (const pkg of fs.readdirSync(PACKAGES_DIR, { withFileTypes: true })) {
    if (!pkg.isDirectory()) continue;
    const src = path.join(PACKAGES_DIR, pkg.name, "src");
    if (fs.existsSync(src)) walkSources(src, files);
  }
  const carriers = [];
  for (const file of files) {
    const code = codeOnlyText(fs.readFileSync(file, "utf8"));
    if (twoProbeHits(code).length > 0) carriers.push(path.relative(REPO_ROOT, file));
  }
  assert.ok(files.length > 100, `the sweep must actually scan the surfaces (scanned ${files.length})`);
  assert.deepEqual(
    carriers,
    [],
    "the two-probe line body was re-inlined (architecture-analysis finding " +
      "`duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact` is back). Import " +
      `${LIB_NAME}'s firstCaptured and keep only the regexes at the call site.`,
  );
});

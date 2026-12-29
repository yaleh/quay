// @test-group product
// shipped-set.test.mjs — AC-334's standing criterion: the published plugin artifact carries NONE of
// the dev-only content the ONE exclusion declaration forbids, and says so from a REAL reading.
//
// (tasks/gap-ac334-shipped-set-test-deleted-by-build-retirement-rebuild-build-free; the criterion was
//  left without a carrier when the whole in-test build family was retired on 2026-12-06, three weeks
//  after it landed — GOAL-029 had already gone `achieved`, so nothing re-ran it.)
//
// THE SHAPE: this test needs no build, no `dist`, and no network. The forbidden-set half of the
// publish judgement depends only on the exclusion declaration, so it can be exercised as often as the
// suite runs:
//   1. ONE declaration — plugin/shipped-set-rules.txt is parsed by plugin/scripts/shipped-set-rules.ts,
//      and the SAME module's rsync-exclude printer must emit exactly those lines in order (the
//      assembly side and the judging side cannot drift — 硬规则 5b).
//   2. A real `rsync -a --exclude …` projects the repo's `plugin/` tree into the publish-shape input
//      tree, and the real reader `readShippedSet()` judges THAT tree: `forbidden` must be all zero.
//   3. Two RED controls make "clean" falsifiable rather than assumed: drop the `test/` exclusion (the
//      2026-10-07 bare-rsync defect reproduced) and the reading must name `test/`; drop a stray
//      `foo.test.mjs` into a clean projection and the reading must name `*.test.mjs`.
//   4. Zero rules is NOT-EVALUATED (硬规则 3b), never a clean reading.
//   5. The shrink-only ratchet is two-way on a fixture reading AND the on-disk baseline equals the
//      one git HEAD carries — a working-tree raise has to be a committed act.
//
// The artifact's OWN file/`.sh`-line totals are deliberately NOT gated here: they move with every
// regenerated bundle, so they belong to the release gate where a human is in the loop (see the ⛔
// section in plugin/scripts/shipped-set-rules.ts and the two-way release-gate test).
//
// Run: node --experimental-strip-types --test plugin/test/shipped-set.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";
import {
  BASELINE_AXES,
  RULES_FILE_REL,
  BASELINE_FILE_REL,
  parseRules,
  readShippedSet,
  readBaselineFile,
  readHeadBaseline,
} from "../scripts/shipped-set-rules.ts";
// The verdict is ratchet-baseline.ts's (semantic-dedup-scan `judge-facade-pair` deleted this
// module's one-line `judge` facade); shipped-set owns only its axis list.
import { judgeRatchet } from "../scripts/ratchet-baseline.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PLUGIN_SRC = path.join(REPO_ROOT, "plugin");
const RULES_SCRIPT = path.join(PLUGIN_SRC, "scripts", "shipped-set-rules.ts");
const RULES_FILE = path.join(REPO_ROOT, ...RULES_FILE_REL.split("/"));
const BASELINE_FILE = path.join(REPO_ROOT, ...BASELINE_FILE_REL.split("/"));

// Every projection lives under one temp root; `after()` removes the whole family.
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), "shipped-set-"));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

let seq = 0;

/** The SAME declaration the reader parses. */
function parsedRules() {
  return parseRules(fs.readFileSync(RULES_FILE, "utf8"));
}

/** Run the module's rsync-exclude printer — the assembly side's view of the rules. */
function printedExcludes() {
  let out;
  try {
    out = execFileSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", RULES_SCRIPT, "--print-rsync-excludes"],
      { encoding: "utf8" },
    );
  } catch (err) {
    assert.fail(
      `--print-rsync-excludes failed: status=${err.status} stderr=${String(err.stderr ?? "").slice(0, 200)}`,
    );
  }
  return out.split(/\r?\n/).filter((line) => line !== "");
}

/** A real `rsync -a --exclude …` projection of the repo's plugin tree. `skipRule` reproduces the
 *  regression shape by omitting ONE declaration line from the assembly side (the judge still sees
 *  the full list). */
function projectShipped(skipRule = null) {
  const dest = path.join(BASE, `projection-${seq++}`);
  fs.mkdirSync(dest, { recursive: true });
  const excludes = printedExcludes().filter((rule) => rule !== skipRule);
  const args = ["-a", ...excludes.map((rule) => `--exclude=${rule}`), `${PLUGIN_SRC}/`, `${dest}/`];
  const r = spawnSync("rsync", args, { encoding: "utf8" });
  assert.equal(r.error, undefined, `rsync could not be started: ${r.error?.message}`);
  assert.equal(r.status, 0, `rsync failed (status ${r.status}): ${String(r.stderr ?? "").slice(0, 200)}`);
  return dest;
}

// The clean projection is read by two tests (clean arm + zero-rules arm); build it once.
let cleanProjectionCache = null;
function cleanProjection() {
  if (cleanProjectionCache === null) cleanProjectionCache = projectShipped();
  return cleanProjectionCache;
}

test("shipped-set A: the exclusion printer and the parser read ONE declaration", () => {
  const parsed = parsedRules();
  const printed = printedExcludes();
  assert.ok(parsed.length >= 15, `the declaration must carry >= 15 rules, read ${parsed.length}`);
  assert.deepEqual(
    printed,
    parsed.map((rule) => rule.raw),
    "the printer's lines and the parser's rules must be identical AND in the same order (one declaration, two readers)",
  );
  console.log(`[shipped-set A] printed=${printed.length} parsed=${parsed.length} first=${printed[0]} last=${printed[printed.length - 1]}`);
});

test("shipped-set B: a real rsync projection of plugin/ is a clean shipped set", () => {
  const started = Date.now();
  const dir = cleanProjection();
  const reading = readShippedSet(dir, parsedRules());
  const wallMs = Date.now() - started;

  // The reading must be REAL: evaluated, non-empty, and internally consistent.
  assert.equal(reading.evaluated, true, `the projection reading must be evaluated: ${reading.reason ?? ""}`);
  assert.ok(reading.totals.files > 0, "an empty projection must never count as clean (the 硬规则 4c empty-arm trap)");
  assert.ok(reading.rulesInForce >= 15, `rulesInForce must be >= 15, got ${reading.rulesInForce}`);
  assert.equal(reading.violations.length, 0, `no rule-excluded path may be present: ${JSON.stringify(reading.violations.slice(0, 5))}`);
  assert.deepEqual(reading.forbidden, { files: 0, bytes: 0, shLines: 0 }, "the forbidden aggregate must be exactly zero");

  // Runtime content anchors: "clean" must not be true because the projection came out empty.
  const anchors = ["workflows", "skills", "bin/quay", "freshness-producers.json"];
  for (const rel of anchors) assert.ok(fs.existsSync(path.join(dir, ...rel.split("/"))), `the projection must carry runtime content: ${rel}`);
  const scriptEntries = fs.readdirSync(path.join(dir, "scripts"));
  assert.ok(
    scriptEntries.some((name) => /\.(ts|js)$/.test(name)),
    "the projection must carry at least one runtime script (.ts/.js)",
  );

  console.log(
    `[shipped-set B] totals {files:${reading.totals.files},bytes:${reading.totals.bytes},shLines:${reading.totals.shLines}} ` +
      `forbidden {files:${reading.forbidden.files},bytes:${reading.forbidden.bytes},shLines:${reading.forbidden.shLines}} ` +
      `rulesInForce ${reading.rulesInForce} violations ${reading.violations.length} wall ${wallMs}ms`,
  );
});

test("shipped-set C: zero rules is NOT-EVALUATED, never a clean reading", () => {
  const reading = readShippedSet(cleanProjection(), []);
  assert.equal(reading.evaluated, false, "with no rules nothing is forbidden, so a PASS from that state would be a false assurance (硬规则 3b)");
  assert.equal(typeof reading.reason, "string");
  assert.ok(reading.reason.length > 0, "NOT-EVALUATED must carry a reason");
  assert.equal(reading.rulesInForce, 0);
  console.log(`[shipped-set C] evaluated=${reading.evaluated} reason=${reading.reason.slice(0, 120)}`);
});

test("shipped-set D: RED control — dropping the test/ exclusion reddens, naming test/", () => {
  // Reproduce the 2026-10-07 defect shape: the assembly side forgets one exclusion.
  const dir = projectShipped("test/");
  const reading = readShippedSet(dir, parsedRules());

  assert.ok(reading.violations.length > 0, "dropping the test/ exclusion MUST redden");
  const shallowest = reading.violations[0];
  assert.equal(shallowest.path, "test", "the shallowest violation must name the test directory");
  assert.equal(shallowest.isDir, true);
  assert.equal(shallowest.rule, "test/", "the violation must name the rule that excludes it");
  assert.ok(reading.forbidden.files > 0, "the forbidden aggregate must count the files under the violated directory");

  console.log(
    `[shipped-set D] violations=${reading.violations.length} first={path:"${shallowest.path}",isDir:${shallowest.isDir},rule:"${shallowest.rule}"} ` +
      `forbidden {files:${reading.forbidden.files},bytes:${reading.forbidden.bytes},shLines:${reading.forbidden.shLines}}`,
  );
});

test("shipped-set E: RED control — a stray foo.test.mjs reddens, naming *.test.mjs", () => {
  const dir = projectShipped();
  fs.writeFileSync(path.join(dir, "foo.test.mjs"), "// a stray test file outside test/\n");
  const reading = readShippedSet(dir, parsedRules());

  assert.equal(reading.violations.length, 1, `exactly one stray file was added: ${JSON.stringify(reading.violations)}`);
  const only = reading.violations[0];
  assert.equal(only.path, "foo.test.mjs");
  assert.equal(only.isDir, false);
  assert.equal(only.rule, "*.test.mjs", "the by-name rule must be the one reported");
  assert.equal(reading.forbidden.files, 1);

  console.log(
    `[shipped-set E] violations=${reading.violations.length} first={path:"${only.path}",isDir:${only.isDir},rule:"${only.rule}"} ` +
      `forbidden {files:${reading.forbidden.files},bytes:${reading.forbidden.bytes},shLines:${reading.forbidden.shLines}}`,
  );
});

test("shipped-set F: the ratchet is shrink-only both ways and matches the committed baseline", () => {
  const onDisk = readBaselineFile(BASELINE_FILE);
  assert.ok(onDisk !== null, `the baseline file must be readable at ${BASELINE_FILE}`);
  const atHead = readHeadBaseline(REPO_ROOT, BASELINE_FILE_REL);
  assert.ok(atHead !== null, "git HEAD must carry the baseline — null is fail-closed here, NEVER read as 'equal'");
  assert.deepEqual(onDisk, atHead, "the working-tree baseline must equal the one git HEAD carries (a raise has to be a committed act)");

  // Two-way fixture: zeros are within the ceiling; one file over is not.
  const atCeiling = judgeRatchet({ files: 0, bytes: 0, shLines: 0 }, onDisk, onDisk, atHead, BASELINE_AXES);
  assert.deepEqual(atCeiling.over, [], "a zero reading is within the shrink-only ceiling");
  assert.deepEqual(atCeiling.baselineRaised, []);
  assert.equal(atCeiling.ok, true);

  const overFiles = judgeRatchet({ files: 1, bytes: 0, shLines: 0 }, onDisk, onDisk, atHead, BASELINE_AXES);
  assert.deepEqual(overFiles.over, ["files"], "one forbidden file is over the ceiling on the files axis");
  assert.equal(overFiles.ok, false);

  const raised = judgeRatchet({ files: 0, bytes: 0, shLines: 0 }, { files: 1, bytes: 0, shLines: 0 }, { files: 1, bytes: 0, shLines: 0 }, atHead, BASELINE_AXES);
  assert.deepEqual(raised.baselineRaised, ["files"], "a working-tree baseline above git HEAD's must be reported as raised");

  console.log(
    `[shipped-set F] baseline {files:${onDisk.files},bytes:${onDisk.bytes},shLines:${onDisk.shLines}} shipped ${JSON.stringify(onDisk.shipped)} ` +
      `atCeiling.over=${JSON.stringify(atCeiling.over)} overFiles.over=${JSON.stringify(overFiles.over)} raised=${JSON.stringify(raised.baselineRaised)}`,
  );
});

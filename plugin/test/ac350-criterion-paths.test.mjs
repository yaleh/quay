// @test-group engine
// ac350-criterion-paths.test.mjs — SUITE-side pin for the AC-350 criterion's consumer paths
// (tasks/gap-ac350-criterion-stale-serve-split-paths).
//
// THE DEFECT THIS PINS. AC-350's criterion names five consumer files and asserts each one imports the
// core module it converged on. When the serve/ split (e7e84366a / 199063c46) moved
// `src/serve-sessions.ts` → `src/serve/io/serve-sessions.ts` and `src/serve.ts` → `src/serve/serve.ts`,
// the guarantee stayed true but the criterion kept `fs.readFileSync`-ing the OLD paths ⇒ ENOENT on
// every goal-driver round (exit 1 with a Node stack, not a CAUSE line). The guarantee did not regress;
// the JUDGE went stale. This test is the next-move detector: it reads the path table out of the live
// criterion and fails if a named consumer file is not on disk.
//
// WHY THE PATHS ARE NOT COPIED HERE (hard rule: single source of truth). The criterion text in
// `goals/AC-350-*.md` is the ONLY place the five paths live. This file extracts them; a future
// legitimate move reds this test until the criterion is re-anchored — it can never drift silently.
//
// WHY THE EXTRACTION IS TESTED SEPARATELY (hard rules 3b / 4 corollary 3). An extractor that silently
// returns `[]` when the criterion's `need=` table changes shape would make every arm below vacuously
// green — "read nothing" and "everything resolved" must not share an output. The fixture arms feed the
// pure extractor + resolver deliberately broken criterion strings and require them to name the missing
// path, so both halves can take a false value.
//
// Run: node --test plugin/test/ac350-criterion-paths.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

const GOAL_ID = "AC-350";
const CORE_MODULES = ["driver-control.ts", "driver-vocab.ts"];

// ── carrier + criterion extraction ───────────────────────────────────────────────────────────────
/** The goal carrier must exist under exactly one name: 0 or >1 means the record was renamed/moved. */
export function findCriterionCarrier(root) {
  const goalsDir = path.join(root, "goals");
  const matches = fs
    .readdirSync(goalsDir)
    .filter((f) => f.startsWith(`${GOAL_ID}-`) && f.endsWith(".md"))
    .sort();
  assert.equal(
    matches.length,
    1,
    `expected exactly one goals/${GOAL_ID}-*.md carrier, found ${matches.length}: ${matches.join(", ")}`,
  );
  return path.join(goalsDir, matches[0]);
}

/** Pull the `criterion: |-` YAML block scalar body out of the carrier text (2-space indent). */
export function extractCriterionBlock(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith("criterion: |"));
  if (start < 0) return null;
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === "") {
      body.push("");
      continue;
    }
    if (!/^\s/.test(line)) break; // first column-0 key after the block scalar
    body.push(line.replace(/^ {2}/, ""));
  }
  while (body.length > 0 && body[body.length - 1] === "") body.pop();
  return body.join("\n");
}

/**
 * Extract the criterion's `const need=[[<file>,<import-regex>], …]` table as {file, core} pairs.
 * Returns `null` when the table is absent — a DISTINCT value from `[]` (absent table must not read as
 * "no consumers to check"), so the caller can fail closed instead of passing vacuously.
 */
export function extractNeedEntries(criterion) {
  if (typeof criterion !== "string") return null;
  const m = criterion.match(/const need=\[([\s\S]*?)\];\n/);
  if (!m) return null;
  const body = m[1];
  // Split on the start of a top-level tuple; the criterion keeps every entry on one line.
  const parts = body.split(/(?=\["[^"]+",)/).filter((s) => s.trim().startsWith('["'));
  const entries = [];
  for (const part of parts) {
    const pm = part.match(/^\["([^"]+)",/);
    if (!pm) continue;
    // The criterion spells the module inside a regex literal, so `.ts` is written `\.ts`. Undo that
    // escaping before looking the module name up — otherwise every entry reads as core-unknown.
    const unescaped = part.replace(/\\(.)/g, "$1");
    const core = CORE_MODULES.find((c) => unescaped.includes(c));
    entries.push({ file: pm[1], core: core ?? null });
  }
  return entries;
}

/** Drop comment-only lines, mirroring the criterion's own `live()` so a comment cannot satisfy a check. */
function live(text) {
  return text
    .split("\n")
    .filter((l) => {
      const s = l.trim();
      return !(s.startsWith("//") || s.startsWith("*") || s.startsWith("/*"));
    })
    .join("\n");
}

/**
 * Resolve the extracted table against `srcRoot`. Every entry that is missing on disk or does not import
 * its core module is returned with a CAUSE-shaped reason. An empty array means "all five resolved".
 */
export function findBrokenConsumers(entries, srcRoot) {
  if (entries === null) return [{ file: "<need-table>", reason: "need-table-absent" }];
  const broken = [];
  for (const entry of entries) {
    const p = path.join(srcRoot, entry.file);
    if (!fs.existsSync(p)) {
      broken.push({ file: entry.file, reason: "consumer-file-missing" });
      continue;
    }
    if (!entry.core) {
      broken.push({ file: entry.file, reason: "consumer-core-unknown" });
      continue;
    }
    const importRe = new RegExp(`\\bfrom\\s*["'][^"']*${entry.core.replace(/\./g, "\\.")}["']`);
    if (!importRe.test(live(fs.readFileSync(p, "utf8")))) {
      broken.push({ file: entry.file, reason: "consumer-not-converged" });
    }
  }
  return broken;
}

function storedCriterion() {
  const carrier = findCriterionCarrier(REPO_ROOT);
  const criterion = extractCriterionBlock(fs.readFileSync(carrier, "utf8"));
  assert.equal(typeof criterion, "string", `${path.basename(carrier)} has no criterion block scalar`);
  assert.notEqual(criterion.trim(), "", `${path.basename(carrier)} criterion block is empty`);
  return criterion;
}

// ── the live pin ─────────────────────────────────────────────────────────────────────────────────
test("AC-350 carrier is a single goals/AC-350-*.md file", () => {
  const carrier = findCriterionCarrier(REPO_ROOT);
  assert.equal(path.dirname(carrier), path.join(REPO_ROOT, "goals"));
});

test("AC-350 criterion names exactly five consumers, all on disk and converged", () => {
  const criterion = storedCriterion();
  const entries = extractNeedEntries(criterion);
  assert.ok(Array.isArray(entries), "the criterion's `const need=[…]` table was not found — extraction would be vacuous");
  assert.equal(entries.length, 5, `expected 5 consumer entries, got ${entries.length}: ${JSON.stringify(entries)}`);
  for (const entry of entries) {
    assert.ok(entry.core, `entry ${entry.file} does not name driver-control.ts / driver-vocab.ts`);
    assert.ok(
      entry.file.startsWith("serve/") || entry.file.startsWith("cli/"),
      `entry ${entry.file} is outside the serve/ and cli/ trees this pin knows how to resolve`,
    );
  }
  const broken = findBrokenConsumers(entries, path.join(REPO_ROOT, "packages/quay/src"));
  assert.deepEqual(broken, [], `stale consumer path(s): ${JSON.stringify(broken)}`);
});

// ── the extractor/resolver can take a false value (fixture arms) ─────────────────────────────────
const FIXTURE_NEED = (entries) => `set -u\nconst need=[${entries.join(",")}];\nconst other=1;\n`;

test("extractor reads the path table out of a fixture criterion", () => {
  const criterion = FIXTURE_NEED([
    `["serve/io/serve-sessions.ts",/from\\s*[\\x22\\x27]\\.\\.\\/\\.\\.\\/driver-control\\.ts[\\x22\\x27]/]`,
    `["cli/help.ts",/from\\s*[\\x22\\x27]\\.\\.\\/driver-vocab\\.ts[\\x22\\x27]/]`,
  ]);
  const entries = extractNeedEntries(criterion);
  assert.deepEqual(entries, [
    { file: "serve/io/serve-sessions.ts", core: "driver-control.ts" },
    { file: "cli/help.ts", core: "driver-vocab.ts" },
  ]);
});

test("a criterion with NO need table returns null, not an empty list", () => {
  assert.equal(extractNeedEntries("set -u\necho hi\n"), null);
  assert.deepEqual(findBrokenConsumers(null, REPO_ROOT), [{ file: "<need-table>", reason: "need-table-absent" }]);
});

test("resolver names a consumer path that does not exist (consumer-file-missing)", () => {
  const criterion = FIXTURE_NEED([
    `["serve/io/does-not-exist.ts",/from\\s*[\\x22\\x27]\\.\\.\\/\\.\\.\\/driver-control\\.ts[\\x22\\x27]/]`,
  ]);
  const broken = findBrokenConsumers(extractNeedEntries(criterion), path.join(REPO_ROOT, "packages/quay/src"));
  assert.deepEqual(broken, [{ file: "serve/io/does-not-exist.ts", reason: "consumer-file-missing" }]);
});

test("resolver names a consumer that does not import the core module (consumer-not-converged)", () => {
  // cli/help.ts is real and imports driver-vocab.ts, but this fixture demands driver-control.ts —
  // the resolver must report it rather than treat "a file exists" as "the guarantee holds".
  const criterion = FIXTURE_NEED([
    `["cli/help.ts",/from\\s*[\\x22\\x27]\\.\\.\\/driver-control\\.ts[\\x22\\x27]/]`,
  ]);
  assert.deepEqual(
    findBrokenConsumers(extractNeedEntries(criterion), path.join(REPO_ROOT, "packages/quay/src")),
    [{ file: "cli/help.ts", reason: "consumer-not-converged" }],
  );
});

test("resolver refuses an entry that names no known core module (consumer-core-unknown)", () => {
  const criterion = FIXTURE_NEED([
    `["cli/driver.ts",/from\\s*[\\x22\\x27]\\.\\.\\/nope-vocab\\.ts[\\x22\\x27]/]`,
  ]);
  // No known core module name appears in the entry ⇒ the resolver must not silently pass it.
  assert.deepEqual(
    findBrokenConsumers(extractNeedEntries(criterion), path.join(REPO_ROOT, "packages/quay/src")),
    [{ file: "cli/driver.ts", reason: "consumer-core-unknown" }],
  );
});

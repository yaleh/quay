// @test-group engine
// goal-carrier-demand.test.mjs — the contract for plugin/scripts/goal-carrier-demand.ts, the ONE
// 「does any TRACKED goal criterion read <carrier>?」 reader, plus the recurrence guard for the
// semantic-dedup-scan finding that made it necessary (`carrier-demand-reader-triplicate`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1797939510011`).
//
// WHAT THIS PINS, AND WHY EACH HALF IS SEPARATELY NECESSARY:
//   (a) THE CARRIER IS A PARAMETER, not a module-local constant: one workspace where a criterion
//       reads carrier A and nothing reads carrier B must ANSWER DIFFERENTLY for A and B. A reader
//       that kept a baked-in `CARRIER_REL` would pass every single-carrier test in the suite and
//       fail exactly here — which is the whole point of the extraction (three copies differed ONLY
//       in which path they compared against).
//   (b) 三态不同形（硬规则 3b）: `absent` (no goal layer / nothing names the carrier) and
//       `unreadable` (the question could not be answered) must be different values. ⛔ In
//       particular a `goals/` that EXISTS but cannot be read (here a regular FILE, so `readdirSync`
//       fails ENOTDIR on every platform and for every user) must not degrade to `absent` — that is
//       「I could not read it」 wearing the face of 「it says nobody needs it」.
//   (c) POSITION, NOT KEYWORD (硬规则 2): a record that merely MENTIONS the path in its body is not
//       a reader; only the `criterion` string counts.
//   (d) RECURRENCE GUARD — POSITION: the body's fingerprints live in EXACTLY ONE file across both
//       probe surfaces (`plugin/scripts` + `packages/*/src`). The finding was three byte-identical
//       copies; a fourth hand copy, or a revival of one of the three, makes the enumerated set grow
//       and reds this test. The predicate is exercised on fixtures in BOTH directions first, so a
//       green run is not an echo of a predicate that can only ever say 「clean」.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readGoalCarrierDemand } from "../scripts/goal-carrier-demand.ts";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────
// Every mkdtemp root is registered here and removed once at the end (the tmp-leak pairing rule: a
// mkdtemp whose cleanup is not captured at the call site is a leak).
const tmpRoots = [];
after(() => {
  for (const r of tmpRoots) {
    try {
      fs.rmSync(r, { recursive: true, force: true });
    } catch {
      /* best-effort: a cleanup failure must not turn a green run red */
    }
  }
});
function workspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "goal-carrier-demand-"));
  tmpRoots.push(root);
  return root;
}
function goalRecord(root, name, { criterion, body = "" }) {
  const dir = path.join(root, "goals");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, name),
    [
      "---",
      `id: ${name.replace(/\.md$/, "")}`,
      "status: active",
      "kind: criterion",
      "goal: GOAL-000",
      `criterion: ${JSON.stringify(criterion)}`,
      "---",
      "",
      body,
      "",
    ].join("\n"),
    "utf8",
  );
}

const CARRIER_A = ".quay/carrier-a.json";
const CARRIER_B = ".quay/carrier-b.json";

// ── (a) the carrier path is the PARAMETER, and present/absent are decided by the criterion ──────

test("present — a criterion reading carrier A is a reader of A and NOT of B (the path is a parameter)", () => {
  const root = workspace();
  goalRecord(root, "AC-1-a.md", { criterion: `node -e "JSON.parse(require('fs').readFileSync('${CARRIER_A}'))"` });

  const a = readGoalCarrierDemand(root, CARRIER_A);
  assert.equal(a.state, "present", `the criterion names A ⇒ present, got ${JSON.stringify(a)}`);
  assert.deepEqual(a.files, ["AC-1-a.md"]);
  assert.equal(a.reason, null);

  const b = readGoalCarrierDemand(root, CARRIER_B);
  assert.equal(b.state, "absent", `nothing names B ⇒ absent, got ${JSON.stringify(b)}`);
  assert.deepEqual(b.files, []);
  assert.match(b.reason, /^no goals\/\*\.md criterion reads /);
});

test("absent — no goal layer at all (ENOENT is a legal answer, not an error)", () => {
  const root = workspace();
  const read = readGoalCarrierDemand(root, CARRIER_A);
  assert.equal(read.state, "absent");
  assert.deepEqual(read.files, []);
  assert.match(read.reason, /no goals\/ directory/);
});

test("absent — an empty goals/ has no criterion to make a carrier stale", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  assert.equal(readGoalCarrierDemand(root, CARRIER_A).state, "absent");
});

test("position, not keyword — a prose MENTION in the body is not a reader", () => {
  const root = workspace();
  goalRecord(root, "AC-2-prose.md", { criterion: "node -e \"process.exit(0)\"", body: `See ${CARRIER_A} for context.` });
  const read = readGoalCarrierDemand(root, CARRIER_A);
  assert.equal(read.state, "absent", `a body mention is not a criterion (硬规则 2), got ${JSON.stringify(read)}`);
  assert.deepEqual(read.files, []);
});

test("position, not keyword — a record without frontmatter is not a reader", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.writeFileSync(path.join(root, "goals", "notes.md"), `read ${CARRIER_A} by hand\n`, "utf8");
  assert.equal(readGoalCarrierDemand(root, CARRIER_A).state, "absent");
});

// ── (b) unreadable is its OWN value, never folded into absent ───────────────────────────────────

test("unreadable — a goals/ that exists but cannot be read does NOT read as 「nobody needs it」", () => {
  const root = workspace();
  // A regular FILE named `goals` ⇒ readdirSync fails ENOTDIR (not ENOENT) for every user/platform.
  fs.writeFileSync(path.join(root, "goals"), "not a directory\n", "utf8");
  const read = readGoalCarrierDemand(root, CARRIER_A);
  assert.equal(read.state, "unreadable", `ENOTDIR is not ENOENT (硬规则 3b), got ${JSON.stringify(read)}`);
  assert.match(read.reason, /goals\/ could not be read/);
});

test("unreadable — an unparseable frontmatter NAMING the carrier is not an absent one", () => {
  const root = workspace();
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.writeFileSync(path.join(root, "goals", "AC-3-broken.md"), `---\nid: AC-3\ncriterion: [unterminated ${CARRIER_A}\n---\n`, "utf8");
  const read = readGoalCarrierDemand(root, CARRIER_A);
  assert.equal(read.state, "unreadable", `a broken declaration is not 「no declaration」, got ${JSON.stringify(read)}`);
  assert.match(read.reason, /frontmatter is unparseable/);
});

// ── (d) POSITION: the body lives in EXACTLY ONE file on both probe surfaces ─────────────────────
//
// 按位置判定（硬规则 2）：读的是源码文本里的那一行，命中的**文件集合**必须精确相等——新增一份
// 手抄体（或复原被合并的三份之一）会让集合变大而红，而不是被"存在性检查"吞掉。
const FINGERPRINTS = {
  "no-criterion-reads": "no goals/*.md criterion reads ",
  "no-md-records": "goals/ holds no .md records",
};
const EXPECTED_PLUGIN_FILES = ["goal-carrier-demand.ts"];

function scriptSources() {
  return fs
    .readdirSync(SCRIPTS_DIR)
    .filter((n) => n.endsWith(".ts"))
    .sort();
}
function walkSources(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== "dist") walkSources(p, out);
    } else if (/\.(?:ts|mjs|js)$/.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}
/** The probe's SECOND surface — every `src` tree under `packages/<pkg>/` — the product code
 *  (⛔ excluded from the scan by construction only if the directory does not exist; a missing
 *  packages/ tree is an empty set). */
function packageSources() {
  const out = [];
  const pkgsDir = path.join(REPO_ROOT, "packages");
  let pkgs;
  try {
    pkgs = fs.readdirSync(pkgsDir);
  } catch {
    return out;
  }
  for (const pkg of pkgs) walkSources(path.join(pkgsDir, pkg, "src"), out);
  return out;
}

test("position — the fingerprints live in exactly one plugin/scripts file and in NO packages/*/src file", () => {
  const pluginFiles = scriptSources();
  // Non-vacuity (硬规则 2's zero-count half): the enumeration must see the real corpus.
  assert.ok(pluginFiles.length > 100, `the plugin/scripts enumeration looks empty (${pluginFiles.length})`);

  for (const [label, fingerprint] of Object.entries(FINGERPRINTS)) {
    const hits = pluginFiles.filter((n) => fs.readFileSync(path.join(SCRIPTS_DIR, n), "utf8").includes(fingerprint));
    assert.deepEqual(
      hits,
      EXPECTED_PLUGIN_FILES,
      `a NEW copy of the carrier-demand judgement appeared in plugin/scripts (or the single home left) ` +
        `for \`${label}\`: ${hits.join(", ")} — call readGoalCarrierDemand(root, carrierRel) from ` +
        `goal-carrier-demand.ts instead of copying the three-state body`,
    );

    const pkgHits = packageSources()
      .filter((p) => fs.readFileSync(p, "utf8").includes(fingerprint))
      .map((p) => path.relative(REPO_ROOT, p))
      .sort();
    assert.deepEqual(pkgHits, [], `a copy of the carrier-demand judgement appeared on the product surface for \`${label}\`: ${pkgHits.join(", ")}`);
  }
});

test("position — the fingerprint predicate takes BOTH values (a green-only predicate proves nothing)", () => {
  const retiredBody = [
    "export function readCarrierDemand(root: string): CarrierDemandRead {",
    '  const goalsDir = path.join(root, "goals");',
    "  // … the three-state body …",
    '  if (names.length === 0) return { state: "absent", files: [], reason: "goals/ holds no .md records" };',
    "  if (hits.length === 0) return { state: \"absent\", files: [], reason: `no goals/*.md criterion reads ${CARRIER_REL}` };",
    "}",
  ].join("\n");
  const delegatingBody = [
    "export function readCarrierDemand(root: string): CarrierDemandRead {",
    "  return readGoalCarrierDemand(root, CARRIER_REL);",
    "}",
  ].join("\n");

  for (const fingerprint of Object.values(FINGERPRINTS)) {
    assert.ok(retiredBody.includes(fingerprint), "a private copy of the retired body MUST read as a hit");
    assert.ok(!delegatingBody.includes(fingerprint), "a delegation MUST NOT read as a hit");
  }
  // …and the predicate is not vacuous against the real leaf either.
  const home = fs.readFileSync(path.join(SCRIPTS_DIR, EXPECTED_PLUGIN_FILES[0]), "utf8");
  for (const fingerprint of Object.values(FINGERPRINTS)) assert.ok(home.includes(fingerprint));
});

// @test-group engine
// goal-exit-closure.test.mjs — the ARM SET for `scripts/analysis/goal-exit-closure.mjs`
// (task gap-goal933-exit-closure-guard-counts-itself).
//
// ── WHAT THIS PINS, AND WHY EACH ARM EXISTS ─────────────────────────────────────────────────────
// The meter replaces the inline `node -e` predicate on AC-1122, whose measured defect was that it
// counted ITS OWN ROW into the live set. That is 硬规则 4's shape — a quantity that is
// structurally unable to be false — and it is invisible to any single green run: the old criterion
// printed `{"acs":6,"judgeable":["AC-1122"]}` and exited 0 on a fixture where the other five
// GOAL-933 ACs were all `draft` and no carrier resolved at all. So the arms below are FIXTURE arms:
// every one of them builds a store whose correct verdict is known by construction, and each targets
// one of the four ways the verdict can be wrong.
//
//   arm 1  positive reading          — a live AC with a real carrier ⇒ exit 0, and the guard AC is
//                                      reported in `excluded` instead of being counted among it.
//   arm 2  SELF-COUNTING (the defect) — five draft ACs whose carriers are absent + the guard record
//                                      naming this meter, and NO `--exclude` flag: the meter must
//                                      still exit 1. This is the arm the old criterion cannot pass
//                                      without being handed its own id.
//   arm 3  terminal statuses          — `retired` / `superseded` / `needs-human` are NOT exit
//                                      conditions; each must be named by value (`not-live:<id>:<st>`),
//                                      because "not draft" is not the same question as "live".
//   arm 4  carrier arms               — a 0-byte file is not a carrier (`empty-carrier:`); the SAME
//                                      fixture with a non-empty file is (positive control — the arm
//                                      can take both values).
//   arm 5  folded criterion           — a `criterion:` whose carrier appears ONLY on a continuation
//                                      line must be read from the store value, not from line 1. The
//                                      arm first PROVES the fixture is folded (a line-1 regex must
//                                      miss the carrier), so 「未点名载体」 can never be silently
//                                      counted as a pass.
//   arm 6  not-evaluated              — non-git cwd / no `goals/` / no such goal / zero ACs / all
//                                      excluded / unknown `--exclude`: six DISTINCT codes, all exit
//                                      3, and never the same word as exit 0 or exit 1.
//   arm 7  data root is git-derived   — a store in a TEMP GIT REPO, read from a SUBDIRECTORY, must
//                                      resolve to the repo root (the old predicate's verdict followed
//                                      the shell's cwd).
//   arm 8  read-only                  — two runs in a temp repo leave `git status --porcelain`
//                                      byte-identical (the meter may not write, flip a status, or
//                                      leave an artifact behind).
//   arm 9  store-value equivalence    — the YAML frontmatter parse this meter relies on reproduces
//                                      the Provider's own `criterion` value for the real AC records
//                                      it is pointed at (a prefix-taking parser would differ at once,
//                                      since most criteria are folded).
//
// Run: node --test plugin/test/goal-exit-closure.test.mjs
//      (or through the single entrypoint: bash scripts/test.sh plugin/test/goal-exit-closure.test.mjs)

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const METER = path.join(REPO_ROOT, "scripts", "analysis", "goal-exit-closure.mjs");

// Imported through the real path so the arms below test the SAME module the CLI runs.
const meterModule = await import(METER);

// ── fixture plumbing ────────────────────────────────────────────────────────────────────────────
/** A throwaway store directory. Callers must `cleanup()`; `t.after` is used everywhere below. */
function tempStore(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gec-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "goals"), { recursive: true });
  return dir;
}

/** Write one store record. The body is frontmatter ONLY — the meter reads nothing else. */
function writeRecord(root, record) {
  const fm = {
    id: record.id,
    title: record.title ?? `fixture record ${record.id}`,
    status: record.status,
    kind: record.kind ?? "criterion",
    ...(record.goal === undefined ? {} : { goal: record.goal }),
    ...(record.criterion === undefined ? {} : { criterion: record.criterion }),
  };
  const file = path.join(root, "goals", `${record.id}.md`);
  fs.writeFileSync(file, `---\n${stringifyYaml(fm)}---\n`, "utf8");
  return file;
}

/** A goal record, so the meter can tell "goal with dark ACs" from "no such goal". */
function writeGoal(root, id, status = "active") {
  return writeRecord(root, { id, status, kind: "goal", title: `fixture goal ${id}` });
}

/** Put a carrier file of `bytes` bytes under `root` and return its repo-relative path. */
function writeCarrier(root, rel, bytes = 16) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, "x".repeat(bytes), "utf8");
  return rel;
}

/** Run the CLI. Returns `{ code, stdout, stderr, json }`; `json` is null when stdout is not JSON. */
function runMeter(args, opts = {}) {
  const r = spawnSync(process.execPath, [METER, ...args], { encoding: "utf8", cwd: opts.cwd ?? REPO_ROOT });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = null;
  }
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

/** Run the PURE judgement (no CLI, no exit) — used where the arm is about the predicate itself. */
function judge(args) {
  return meterModule.readExitClosure(args);
}

// ── arm 1: positive reading ────────────────────────────────────────────────────────────────────
test("arm 1 — live AC with a real carrier ⇒ exit 0; the guard AC is EXCLUDED, not counted", (t) => {
  const root = tempStore(t);
  writeGoal(root, "GOAL-FIX");
  const carrier = writeCarrier(root, "experiments/fix/check.mjs");
  writeRecord(root, { id: "AC-2001", goal: "GOAL-FIX", status: "active", criterion: `node ${carrier} --claim corpus` });
  writeRecord(root, { id: "AC-2002", goal: "GOAL-FIX", status: "achieved", criterion: "node -e 'process.exit(0)'" });
  // The guard names THIS meter — it is running the measurement and must not be part of it.
  writeRecord(root, {
    id: "AC-2099",
    goal: "GOAL-FIX",
    status: "active",
    criterion: `node scripts/analysis/goal-exit-closure.mjs --goal GOAL-FIX --exclude AC-2099`,
  });

  const r = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
  assert.equal(r.code, 0, `expected exit 0, got ${r.code}: ${r.stderr}`);
  assert.equal(r.json.verdict, "live");
  assert.deepEqual(r.json.judgeable, ["AC-2001", "AC-2002"]);
  assert.deepEqual(r.json.excluded, ["AC-2099"], "the guard AC is reported by name, never dropped");
  assert.equal(r.json.acs, 3, "acs counts the excluded record too");
});

// ── arm 2: the SELF-COUNTING defect itself ────────────────────────────────────────────────────
test("arm 2 — dark exit set + guard naming this meter, NO --exclude ⇒ exit 1 naming all five", (t) => {
  const root = tempStore(t);
  writeGoal(root, "GOAL-FIX");
  const carrier = "experiments/progress-path-repair/check.mjs"; // deliberately NOT created
  const ids = ["AC-1117", "AC-1118", "AC-1119", "AC-1120", "AC-1121"];
  for (const [i, id] of ids.entries()) {
    writeRecord(root, { id, goal: "GOAL-FIX", status: "draft", criterion: `node ${carrier} --claim arm${i}` });
  }
  writeRecord(root, {
    id: "AC-1122",
    goal: "GOAL-FIX",
    status: "active",
    criterion: `node scripts/analysis/goal-exit-closure.mjs --goal GOAL-FIX --exclude AC-1122`,
  });

  // ⛔ No --exclude here on purpose: the old criterion needed to be TOLD to skip itself, and a
  // caller that forgets re-creates the defect. This meter must exclude itself structurally.
  const r = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
  assert.equal(r.code, 1, `the dark set must read UNMET even with the guard at status=active; got ${r.code}: ${r.stdout}`);
  assert.equal(r.json.verdict, "unmet");
  assert.deepEqual(r.json.judgeable, [], "nothing is live, and the guard may not supply the one live row");
  assert.deepEqual(r.json.excluded, ["AC-1122"]);
  for (const id of ids) {
    assert.match(r.stderr, new RegExp(`not-live:${id}:draft`), `${id} must be named with the status it carried`);
    assert.match(r.stderr, new RegExp(`absent-carrier:${id}:`), `${id} must be named with the carrier that did not resolve`);
  }
  assert.match(r.stderr, /^UNMET: GOAL-FIX has no live exit condition/);
});

// ── arm 3: terminal statuses are NOT live ─────────────────────────────────────────────────────
for (const status of ["retired", "superseded", "needs-human"]) {
  test(`arm 3 — status \`${status}\` is named, not counted live`, (t) => {
    const root = tempStore(t);
    writeGoal(root, "GOAL-FIX");
    const carrier = writeCarrier(root, "experiments/fix/check.mjs"); // present AND non-empty
    writeRecord(root, { id: "AC-3001", goal: "GOAL-FIX", status, criterion: `node ${carrier} --claim` });

    const r = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
    assert.equal(r.code, 1, `\`${status}\` is a terminal state, not an exit condition; got exit ${r.code}`);
    assert.deepEqual(r.json.judgeable, []);
    assert.match(r.stderr, new RegExp(`not-live:AC-3001:${status}`));
    // The carrier resolved; the ONLY reason is the status — so the arm is about the status, not luck.
    assert.doesNotMatch(r.stderr, /absent-carrier:/);
  });
}

// ── arm 4: carrier arms (both directions) ────────────────────────────────────────────────────
test("arm 4 — a 0-byte carrier is EMPTY, and the same fixture with bytes is live", (t) => {
  const root = tempStore(t);
  writeGoal(root, "GOAL-FIX");
  const rel = "experiments/fix/check.mjs";
  writeCarrier(root, rel, 0); // exists, but says nothing
  writeRecord(root, { id: "AC-4001", goal: "GOAL-FIX", status: "active", criterion: `node ${rel} --claim` });

  const empty = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
  assert.equal(empty.code, 1, "existence alone must not satisfy the carrier arm");
  assert.match(empty.stderr, new RegExp(`empty-carrier:AC-4001:${rel.replace(/\./g, "\\.")}`));
  assert.doesNotMatch(empty.stderr, /absent-carrier:/, "the file DOES exist — the reason must say empty, not absent");

  // positive control: the very same fixture, one byte of content
  fs.writeFileSync(path.join(root, rel), "x", "utf8");
  const filled = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
  assert.equal(filled.code, 0, `a non-empty carrier must read live; got ${filled.code}: ${filled.stderr}`);
  assert.deepEqual(filled.json.judgeable, ["AC-4001"]);
});

// ── arm 5: the criterion is read from the STORE VALUE, not line 1 ─────────────────────────────
test("arm 5 — a folded criterion whose carrier sits on a continuation line still names the carrier", (t) => {
  const root = tempStore(t);
  writeGoal(root, "GOAL-FIX");
  // The filler pushes the carrier token past the YAML line width, so the store folds it onto a
  // continuation line — exactly the shape of 379 of the 442 real AC criteria.
  const carrier = "experiments/fix/folded-only-carrier.mjs"; // deliberately NOT created
  const filler = "lorem ipsum dolor sit amet ".repeat(4);
  writeRecord(root, { id: "AC-5001", goal: "GOAL-FIX", status: "active", criterion: `node ${filler}${carrier} --claim` });

  // PROVE the fixture is folded before asserting on the meter: a line-1 regex (what the replaced
  // predicate used) must NOT see the carrier. Without this, a green below could mean "nothing was
  // named" rather than "the folded name was read" (硬规则 3b / 4 corollary 3).
  const raw = fs.readFileSync(path.join(root, "goals", "AC-5001.md"), "utf8");
  const firstLine = (raw.match(/^criterion:[ \t]*(.*)$/m) || [])[1] || "";
  assert.ok(firstLine.length > 0, "fixture sanity: the criterion must have a first line");
  assert.ok(
    !firstLine.includes("folded-only-carrier.mjs"),
    `fixture sanity: the carrier must live ONLY on a continuation line, but line 1 is ${JSON.stringify(firstLine)}`,
  );

  const r = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
  assert.equal(r.code, 1, "a carrier named in the store value must be judged, not ignored");
  assert.match(r.stderr, /absent-carrier:AC-5001:experiments\/fix\/folded-only-carrier\.mjs/);

  // and once the carrier exists, the same record is live — so the arm is not stuck red
  writeCarrier(root, carrier);
  assert.equal(runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]).code, 0);
});

// ── arm 6: the NOT-EVALUATED states, each with its own code ───────────────────────────────────
test("arm 6a — a cwd outside any git checkout is NOT-EVALUATED (exit 3), never a pass", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gec-nogit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "goals"), { recursive: true });

  const r = runMeter(["--goal", "GOAL-FIX", "--json"], { cwd: dir });
  assert.equal(r.code, 3, `expected exit 3; got ${r.code}: ${r.stdout}`);
  assert.equal(r.json.code, "not-a-git-checkout");
  assert.equal(r.json.verdict, "not-evaluated");
});

test("arm 6b — a root with no goals/ is NOT-EVALUATED (no-store)", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gec-nostore-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = runMeter(["--goal", "GOAL-FIX", "--root", dir, "--json"]);
  assert.equal(r.code, 3);
  assert.equal(r.json.code, "no-store");
});

test("arm 6c — an unknown goal is NOT-EVALUATED (no-such-goal), distinct from zero ACs", (t) => {
  const root = tempStore(t);
  writeGoal(root, "GOAL-FIX");
  const missing = runMeter(["--goal", "GOAL-NOPE", "--root", root, "--json"]);
  assert.equal(missing.code, 3);
  assert.equal(missing.json.code, "no-such-goal");

  const empty = runMeter(["--goal", "GOAL-FIX", "--root", root, "--json"]);
  assert.equal(empty.code, 3, "a goal with zero ACs has no exit condition to read");
  assert.equal(empty.json.code, "no-ac-for-goal");
  assert.notEqual(empty.json.code, missing.json.code, "the two absences are different facts and must not share a code");
});

test("arm 6d — excluding every record, or excluding an id that does not exist, is NOT-EVALUATED", (t) => {
  const root = tempStore(t);
  writeGoal(root, "GOAL-FIX");
  const carrier = writeCarrier(root, "experiments/fix/check.mjs");
  writeRecord(root, { id: "AC-6001", goal: "GOAL-FIX", status: "active", criterion: `node ${carrier}` });

  const all = runMeter(["--goal", "GOAL-FIX", "--exclude", "AC-6001", "--root", root, "--json"]);
  assert.equal(all.code, 3, "nothing left to judge is not the same as 'judged and nothing is live'");
  assert.equal(all.json.code, "all-excluded");

  const typo = runMeter(["--goal", "GOAL-FIX", "--exclude", "AC-9999", "--root", root, "--json"]);
  assert.equal(typo.code, 3, "a typo in --exclude must not silently leave the real guard AC in the set");
  assert.equal(typo.json.code, "unknown-exclude");
});

test("arm 6e — the three states never share an exit code or a verdict word", () => {
  const codes = new Set();
  const roots = [];
  // live
  const t = { after: (fn) => roots.push(fn) };
  const liveRoot = tempStore(t);
  writeGoal(liveRoot, "GOAL-FIX");
  writeCarrier(liveRoot, "experiments/fix/check.mjs");
  writeRecord(liveRoot, { id: "AC-7001", goal: "GOAL-FIX", status: "active", criterion: "node experiments/fix/check.mjs" });
  const live = runMeter(["--goal", "GOAL-FIX", "--root", liveRoot, "--json"]);
  codes.add(live.code);
  assert.equal(live.json.verdict, "live");

  // unmet
  const deadRoot = tempStore(t);
  writeGoal(deadRoot, "GOAL-FIX");
  writeRecord(deadRoot, { id: "AC-7002", goal: "GOAL-FIX", status: "draft", criterion: "node experiments/fix/check.mjs" });
  const dead = runMeter(["--goal", "GOAL-FIX", "--root", deadRoot, "--json"]);
  codes.add(dead.code);
  assert.equal(dead.json.verdict, "unmet");

  // not-evaluated
  const ne = runMeter(["--goal", "GOAL-FIX", "--root", path.join(deadRoot, "nope"), "--json"]);
  codes.add(ne.code);
  assert.equal(ne.json.verdict, "not-evaluated");

  for (const fn of roots) fn();
  assert.deepEqual([...codes].sort(), [0, 1, 3], "three mutually exclusive states, three distinct exit codes");
});

// ── arm 7: the data root is GIT-DERIVED, not the shell's cwd ──────────────────────────────────
test("arm 7 — read from a SUBDIRECTORY of a temp git repo, the store is still found at the repo root", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "gec-repo-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, "goals"), { recursive: true });
  const git = (args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  assert.equal(git(["init"]).status, 0, "fixture needs a git repo");
  writeGoal(repo, "GOAL-FIX");
  writeCarrier(repo, "experiments/fix/check.mjs");
  writeRecord(repo, { id: "AC-8001", goal: "GOAL-FIX", status: "active", criterion: "node experiments/fix/check.mjs" });
  assert.equal(git(["-c", "user.email=t@example.com", "-c", "user.name=t", "add", "-A"]).status, 0);
  assert.equal(git(["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "fixture"]).status, 0);

  const sub = path.join(repo, "experiments");
  const r = runMeter(["--goal", "GOAL-FIX", "--json"], { cwd: sub });
  assert.equal(r.code, 0, `the store must be found from a subdirectory; got ${r.code}: ${r.stderr}`);
  assert.equal(fs.realpathSync(r.json.dataRoot), fs.realpathSync(repo), "the data root is the repo root, not the cwd");
  assert.deepEqual(r.json.judgeable, ["AC-8001"]);
});

// ── arm 8: READ-ONLY ─────────────────────────────────────────────────────────────────────────
test("arm 8 — two runs leave the store byte-identical (read-only, no status flip, no artifact)", (t) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "gec-ro-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repo, "goals"), { recursive: true });
  const git = (args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  assert.equal(git(["init"]).status, 0);
  writeGoal(repo, "GOAL-FIX");
  writeCarrier(repo, "experiments/fix/check.mjs");
  writeRecord(repo, { id: "AC-9001", goal: "GOAL-FIX", status: "active", criterion: "node experiments/fix/check.mjs" });
  writeRecord(repo, { id: "AC-9002", goal: "GOAL-FIX", status: "draft", criterion: "node experiments/fix/absent.mjs" });
  assert.equal(git(["-c", "user.email=t@example.com", "-c", "user.name=t", "add", "-A"]).status, 0);
  assert.equal(git(["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-m", "fixture"]).status, 0);

  const before = git(["status", "--porcelain"]).stdout;
  assert.equal(before, "", "fixture sanity: the tree starts clean");
  assert.equal(runMeter(["--goal", "GOAL-FIX"], { cwd: repo }).code, 0);
  assert.equal(runMeter(["--goal", "GOAL-FIX"], { cwd: repo }).code, 0);
  const after = git(["status", "--porcelain"]).stdout;
  assert.equal(after, before, `the meter must not write: status went from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
});

// ── arm 9: the parse IS the store value (⛔ not a first-line prefix) ──────────────────────────
test("arm 9 — the frontmatter parse reproduces the Provider's own criterion, including folded ones", () => {
  // This arm reads the REAL store through the module's OWN reader and compares each record's
  // `criterion` with what the Provider ABI returns for the same record. A first-line parser would
  // differ on every folded criterion (the majority), so the arm can take a false value.
  const store = meterModule.readGoalStore(REPO_ROOT);
  assert.equal(store.ok, true, `the repo store must be readable: ${store.detail ?? ""}`);
  const byId = new Map(store.records.map((r) => [r.fm.id, r.fm]));

  const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "packages", "quay", "bin", "quay.js"), "goal", "list", "--json"], {
    encoding: "utf8",
    cwd: REPO_ROOT,
    maxBuffer: 256 * 1024 * 1024,
  });
  assert.equal(r.status, 0, `quay goal list must succeed: ${r.stderr}`);
  const records = JSON.parse(r.stdout);
  assert.ok(records.length > 100, `expected a populated store, got ${records.length} records`);

  let folded = 0;
  let compared = 0;
  for (const rec of records) {
    const fm = byId.get(rec.id);
    if (!fm || typeof rec.criterion !== "string") continue;
    compared++;
    assert.equal(fm.criterion, rec.criterion, `${rec.id}: YAML frontmatter parse must equal the store value byte for byte`);
    // count the folded ones, so the arm reports HOW MUCH of this it is actually exercising
    const file = store.records.find((x) => x.fm.id === rec.id).file;
    const text = fs.readFileSync(path.join(REPO_ROOT, "goals", file), "utf8");
    const firstLine = (text.match(/^criterion:[ \t]*(.*)$/m) || [])[1] || "";
    if (firstLine.length > 0 && firstLine !== rec.criterion) folded++;
  }
  assert.ok(compared > 100, `expected to compare a populated store, compared ${compared}`);
  assert.ok(folded > 0, "fixture sanity: the store must contain folded criteria, otherwise this arm proves nothing");
});

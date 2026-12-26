// @test-group product
//
// goal-ac1044-canonical-store.test.mjs — the fixture for `goals/AC-1044-*.md`'s claim that an ACTIVE
// goal's enforceability is decided against the CANONICAL goal store AND against the AC ids the goal
// body's `## 退出条件` DECLARES
// (tasks/gap-ac1044-enforceability-criterion-discharged-by-meta-acs).
//
// THE DEFECT THIS FILE PINS. The shipped AC-1044 criterion counted EVERY AC whose `goal:` named the
// goal. GOAL-926 is carried by nine DECLARED exit-condition ACs (AC-1033..AC-1041, all draft) plus
// the three meta ACs that exist only to MEASURE this very rule (AC-1042 achieved, AC-1043 active,
// AC-1044 active) — so the criterion answered `pass`, exit 0, about a goal it exists to call
// has no enforceable exit condition at all. That is hard rule 4: a guard whose green is produced by
// the mechanism it measures.
// Second defect: the root resolution was uncaught, so a non-git cwd threw and exited 1 — the same
// code as "a goal really has no enforceable exit condition" (hard rule 3b).
//
// WHAT IS MEASURED (the shipped criterion text is read OUT OF THE RECORD and EXECUTED, never
// re-implemented here — a second implementation of the rule would be the drift this pins):
//   1. GOAL-926's own `## 退出条件` (`AC-1033..AC-1041`), copied verbatim into the fixture, expands
//      to 9 ids and reads `0 of 9`; an ACTIVE decoy AC naming the same goal is NOT folded in;
//   2. the negative range `AC-9001..AC-9002` expands to 2 (`0 of 2`) with NO silent fallback to
//      "any AC naming the goal" — the reason names the rule it used;
//   3. a goal's own meta AC cannot discharge it: declared `AC-9001..AC-9002` with only `AC-9003`
//      active exits 1 (red arm), and the same fixture with `AC-9001` active exits 0 (green arm);
//   4. a NON-GIT directory is not-evaluated (exit 3, `NOT-EVALUATED` on stderr, no Node stack) —
//      never exit 0 (a pass from a store that was never read) and never exit 1 (a false assertion
//      that the rule was violated).
//
// Run: node --test packages/quay/test/goal-ac1044-canonical-store.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { readGoalRecord } from "../src/goal-merge.ts";
import { parseFrontmatter } from "../src/core/frontmatter-store-base.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Repo root of THIS checkout (a task worktree during dispatch). */
const REPO_ROOT = path.resolve(HERE, "../../..");

const cleanups = [];
after(() => {
  for (const fn of cleanups.reverse()) {
    try {
      fn();
    } catch {
      /* best-effort cleanup only */
    }
  }
});

// ── the criterion UNDER TEST — read from the record, never re-typed ──────────────────────────────

function shippedAc1044Criterion() {
  const rec = readGoalRecord(REPO_ROOT, "AC-1044");
  assert.ok(rec, "the shipped AC-1044 record must exist in this checkout");
  const criterion = rec.criterion;
  assert.equal(typeof criterion, "string", "AC-1044 must carry a criterion string");
  assert.ok(criterion.trim().length > 0, "AC-1044's criterion must not be blank");
  return criterion;
}

/** GOAL-926's `## 退出条件` section, verbatim, from this checkout's record. */
function shippedGoal926ExitSection() {
  const dir = path.join(REPO_ROOT, "goals");
  const file = fs
    .readdirSync(dir)
    .find((n) => n.startsWith("GOAL-926-") && n.endsWith(".md"));
  assert.ok(file, "the shipped GOAL-926 record must exist in this checkout");
  const { body } = parseFrontmatter(fs.readFileSync(path.join(dir, file), "utf8"));
  const out = [];
  let on = false;
  for (const line of String(body).split("\n")) {
    const s = line.trim();
    if (s.startsWith("## ")) {
      if (on) break;
      if (s.slice(3).trim() === "退出条件") {
        on = true;
        out.push(line); // keep the heading: the criterion keys on it
        continue;
      }
    }
    if (on) out.push(line);
  }
  const text = out.join("\n").trim();
  assert.ok(text.length > 0, "GOAL-926 must carry a non-empty `## 退出条件` section");
  assert.match(text, /AC-1033\.\.AC-1041/, "the shipped exit conditions must declare the 1033..1041 range this arm pins");
  return text;
}

// ── fixtures — every one a process-private temp dir, cleaned up above ───────────────────────────

/**
 * A fixture store. `git: true` makes it a real repository (the criterion resolves its store through
 * `git rev-parse --path-format=absolute --git-common-dir`, so the common dir must sit AT the fixture
 * root for the fixture to be the store under audit). `goals: []` still creates a READABLE `goals/`,
 * so arm 4 tests "cannot resolve a store", not "the directory is missing".
 */
function mkStore({ git = true, goals = [], acs = [] } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "quay-ac1044-store-")));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (git) execFileSync("git", ["init", "-q", dir], { stdio: "ignore" });
  const gdir = path.join(dir, "goals");
  fs.mkdirSync(gdir);
  for (const g of goals) {
    const lines = ["---", `id: ${g.id}`, `status: ${g.status}`, "---", ""];
    if (g.body) lines.push(g.body.trim(), "");
    fs.writeFileSync(path.join(gdir, `${g.id}.md`), lines.join("\n"));
  }
  for (const a of acs) {
    fs.writeFileSync(
      path.join(gdir, `${a.id}.md`),
      ["---", `id: ${a.id}`, `status: ${a.status}`, `goal: ${a.goal ?? "GOAL-9000"}`, "---", ""].join("\n"),
    );
  }
  return dir;
}

/** Run the shipped criterion with `cwd = fixture`, exactly as the acceptance runner does. */
function runCriterion(criterion, cwd) {
  const r = spawnSync("/bin/sh", ["-c", criterion], {
    cwd,
    encoding: "utf8",
    timeout: 120000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { status: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
}

/** Nine DECLARED exit-condition records, all draft, keyed to a fixture goal. */
function declared1033To1041(status = "draft") {
  const out = [];
  for (let n = 1033; n <= 1041; n++) out.push({ id: `AC-${n}`, status });
  return out;
}

// ── 1. the DECLARED exit-condition ids are the enforcement set (range EXPANDED) ─────────────────

test("GOAL-926's `AC-1033..AC-1041` expands to 9 ids; an ACTIVE meta AC naming the same goal does not discharge them", () => {
  const exitSection = shippedGoal926ExitSection();
  const acs = declared1033To1041("draft");
  // The meta decoy is ACTIVE and names the same goal. Under the shipped-before rule it made this
  // fixture pass; it is NOT one of the DECLARED exit-condition ACs and must not be counted.
  acs.push({ id: "AC-1099", status: "active" });

  const dir = mkStore({ goals: [{ id: "GOAL-9000", status: "active", body: exitSection }], acs });
  const r = runCriterion(shippedAc1044Criterion(), dir);

  assert.equal(
    r.status,
    1,
    `an ACTIVE goal whose DECLARED exit-condition ACs are all draft must exit 1, got ${r.status} (stdout=${r.stdout.trim()}, stderr=${r.stderr.trim().slice(0, 400)})`,
  );
  assert.match(
    r.stderr,
    /GOAL-9000: 0 of 9 declared exit-condition AC\(s\)/,
    "the range must expand to exactly 9 ids, so the reading is `0 of 9`",
  );
  assert.ok(!/0 of 10/.test(r.stderr), "the ACTIVE meta decoy must not be folded into the declared set");
});

// ── 2. the negative arm: a different range expands to 2 and does not silently widen ─────────────

test("the negative range `AC-9001..AC-9002` expands to 2 ids (`0 of 2`) with no silent fallback", () => {
  const dir = mkStore({
    goals: [{ id: "GOAL-9000", status: "active", body: "## 退出条件\nAC-9001..AC-9002 全部 achieved\n" }],
    acs: [
      { id: "AC-9001", status: "draft" },
      { id: "AC-9002", status: "draft" },
      { id: "AC-9099", status: "active" }, // active, names the goal, NOT declared
    ],
  });
  const r = runCriterion(shippedAc1044Criterion(), dir);

  assert.equal(r.status, 1, `the declared ACs are draft, so the verdict must be red, got ${r.status}`);
  assert.match(r.stderr, /GOAL-9000: 0 of 2 declared exit-condition AC\(s\)/, "the range must expand to exactly 2 ids");
  assert.ok(
    !/any naming AC/.test(r.stderr),
    "a goal that DOES declare AC ids must never be judged by the fallback rule — that widening is the defect",
  );
});

// ── 3. a goal's own meta AC is not its enforcement: measured red AND green ──────────────────────

test("RED ARM: the goal's own meta AC (active) does not discharge its declared exit conditions", () => {
  const dir = mkStore({
    goals: [{ id: "GOAL-9000", status: "active", body: "## 退出条件\nAC-9001..AC-9002 全部 achieved\n" }],
    acs: [
      { id: "AC-9001", status: "draft" },
      { id: "AC-9002", status: "draft" },
      { id: "AC-9003", status: "active" }, // the goal's own meta AC — measures, does not enforce
    ],
  });
  const r = runCriterion(shippedAc1044Criterion(), dir);
  assert.equal(
    r.status,
    1,
    `a meta AC must not enforce the goal — this is the defect AC-1044 exists to remove; got exit ${r.status} (stdout=${r.stdout.trim()})`,
  );
  assert.match(r.stderr, /0 of 2 declared exit-condition AC\(s\)/, "the meta AC is outside the declared set and must not be counted");
});

test("GREEN ARM: the same fixture with a DECLARED AC active goes green (the criterion is not constant-red)", () => {
  const dir = mkStore({
    goals: [{ id: "GOAL-9000", status: "active", body: "## 退出条件\nAC-9001..AC-9002 全部 achieved\n" }],
    acs: [
      { id: "AC-9001", status: "active" },
      { id: "AC-9002", status: "draft" },
      { id: "AC-9003", status: "draft" },
    ],
  });
  const r = runCriterion(shippedAc1044Criterion(), dir);
  assert.equal(
    r.status,
    0,
    `one DECLARED AC at active must satisfy the rule, got exit ${r.status} (stderr=${r.stderr.trim().slice(0, 400)})`,
  );
  const reading = JSON.parse(r.stdout.trim());
  assert.equal(reading.activeGoals, 1, "exactly the fixture's one active goal must be judged");
  assert.deepEqual(reading.declared, ["GOAL-9000=2"], "the reading must name the declared set it used");
});

// ── 4. an unresolvable store is not-evaluated, not "no violation" and not "violated" ────────────

test("a NON-GIT directory answers exit 3 with NOT-EVALUATED (never 0, never 1, never a stack trace)", () => {
  const dir = mkStore({
    git: false,
    goals: [{ id: "GOAL-9000", status: "active", body: "## 退出条件\nAC-9001..AC-9002\n" }],
    acs: [{ id: "AC-9001", status: "draft" }],
  });
  // PRECONDITION: the fixture must really be outside any git work tree, or this arm measures nothing.
  const inside = spawnSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  assert.notEqual(
    inside.status,
    0,
    `the non-git fixture resolved to a git work tree (${String(inside.stdout ?? "").trim()}) — this arm cannot be established here`,
  );

  const r = runCriterion(shippedAc1044Criterion(), dir);
  assert.equal(
    r.status,
    3,
    `an unresolvable canonical store must answer exit 3, got ${r.status} (stdout=${r.stdout.trim()}, stderr=${r.stderr.trim().slice(0, 400)})`,
  );
  assert.match(r.stderr, /NOT-EVALUATED/, "the not-evaluated reading must name itself on stderr");
  assert.ok(!/\bat .*:\d+:\d+/.test(r.stderr), `an uncaught exception stack must not appear; stderr was:\n${r.stderr}`);
  assert.ok(!/Node\.js v/.test(r.stderr), "the process must exit through the guarded path, not by throwing");
});

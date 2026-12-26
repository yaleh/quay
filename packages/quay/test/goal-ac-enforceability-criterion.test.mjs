// @test-group product
//
// AC-1042's active-goal-enforceability criterion must be a READING of the AUTHORITATIVE goal
// store, and its enforcement set must be the AC ids the goal's own `## 退出条件` names.
//
// THE DEFECT THIS FILE PINS (tasks/gap-ac1042-enforceability-criterion-reads-wrong-store). The
// shipped criterion did `fs.readdirSync('goals')` — a path relative to process.cwd(). A branch-mode
// goal's criterion runs in its criterion worktree (`goal-<GOAL>`), whose `goals/` snapshot did not
// even contain GOAL-926, so the criterion exited 0 without ever evaluating its target. On the main
// checkout the same text read the authoritative store but counted EVERY AC naming the goal, so the
// two meta ACs that merely measure this rule (AC-1042 itself / AC-1043) made it exit 0 while all
// nine DECLARED exit-condition ACs were still draft. Both readings are hard rule 3b failures: "the
// target was never evaluated" and "the goal is measured" wore the same `pass` shape.
//
// WHAT IS MEASURED (the shipped criterion text is read from this checkout and EXECUTED, never
// re-implemented here — a second implementation of the rule would be the drift this pins):
//   1. a NON-GIT directory ⇒ exit 3 (not-evaluated), never 0 — a store that cannot be resolved is
//      not "no violation";
//   2. a real `git init`-ed store ⇒ the criterion reads THAT store, and keeps reading it from a
//      nested subdirectory that has no `goals/` of its own (the store comes from git, not cwd);
//   3. GOAL-926's own `## 退出条件` (`AC-1033..AC-1041`) expands to 9 ids: the fixture copies that
//      section verbatim and an ACTIVE decoy AC naming the same goal must NOT satisfy it
//      (`0 of 9`); the negative range `AC-9001..AC-9002` expands to 2 the same way;
//   4. a goal's own META AC cannot be its enforcement: declared `AC-9001..AC-9002` with only
//      `AC-9003` active exits 1, and the same fixture with `AC-9001` active exits 0.
//
// Run: node --test packages/quay/test/goal-ac-enforceability-criterion.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { readGoalRecord } from "../src/goal-merge.ts";
import { parseFrontmatter } from "../src/core/frontmatter-store-base.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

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

// ── the criterion UNDER TEST — read from the record, never re-typed ─────────────────────────────

function shippedAc1042Criterion() {
  const rec = readGoalRecord(REPO_ROOT, "AC-1042");
  assert.ok(rec, "the shipped AC-1042 record must exist in this checkout");
  const criterion = rec.criterion;
  assert.equal(typeof criterion, "string", "AC-1042 must carry a criterion string");
  assert.ok(criterion.trim().length > 0, "AC-1042's criterion must not be blank");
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
  return text;
}

// ── fixtures — every one a process-private temp dir, cleaned up above ───────────────────────────

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeGoal(dir, { id = "GOAL-900", status = "active", body = "" }) {
  const lines = ["---", `id: ${id}`, `status: ${status}`, "---", ""];
  fs.writeFileSync(path.join(dir, "goals", `${id}.md`), lines.join("\n") + body);
}

function writeAc(dir, { id, status, goal = "GOAL-900" }) {
  const lines = ["---", `id: ${id}`, `status: ${status}`, `goal: ${goal}`, "---", ""];
  fs.writeFileSync(path.join(dir, "goals", `${id}.md`), lines.join("\n"));
}

/**
 * A fixture store. `git: true` makes it a real repository (the criterion resolves its store through
 * `git worktree list --porcelain`); `cwd` is where the criterion is invoked — `nested` exercises a
 * directory that carries no `goals/` at all.
 */
function makeStore({ git = true, body = "", acs = [], nested = null } = {}) {
  const root = tempDir("quay-ac1042-store-");
  if (git) execFileSync("git", ["init", "-q", root], { stdio: "ignore" });
  fs.mkdirSync(path.join(root, "goals"));
  writeGoal(root, { body });
  for (const ac of acs) writeAc(root, ac);
  let cwd = root;
  if (nested) {
    cwd = path.join(root, nested);
    fs.mkdirSync(cwd, { recursive: true });
  }
  return { root: fs.realpathSync(root), cwd };
}

function runCriterion(criterion, cwd) {
  const r = spawnSync("/bin/sh", ["-c", criterion], {
    cwd,
    encoding: "utf8",
    timeout: 120000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    status: r.status,
    signal: r.signal,
    stdout: String(r.stdout ?? ""),
    stderr: String(r.stderr ?? ""),
    error: r.error,
  };
}

// ── 1. the non-git arm: unresolvable store ⇒ exit 3, never exit 0 ──────────────────────────────

test("a non-git directory is not-evaluated (exit 3), even when its goals/ would read clean", () => {
  const { root, cwd } = makeStore({
    git: false,
    acs: [
      { id: "AC-900", status: "draft" },
      { id: "AC-901", status: "active" },
    ],
  });
  // PRECONDITION: the fixture must really be outside any git work tree, or the arm measures
  // nothing (a cwd-relative reader and an enclosing-repo reader would both be possible).
  const inside = spawnSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  assert.notEqual(
    inside.status,
    0,
    `the non-git fixture resolved to a git work tree (${String(inside.stdout ?? "").trim()}) — this arm cannot be established here`,
  );

  const r = runCriterion(shippedAc1042Criterion(), cwd);
  assert.equal(r.status, 3, `an unresolvable authoritative store must be exit 3, got ${r.status} (stdout=${r.stdout.trim()}, stderr=${r.stderr.trim()})`);
  assert.match(r.stderr, /NOT-EVALUATED/, "the not-evaluated reading must name itself on stderr");
  assert.ok(!fs.existsSync(path.join(root, ".git")), "sanity: the fixture has no repository");
});

// ── 2. the resolution arm: the store comes from git, not from cwd ──────────────────────────────

test("a git store is read from the resolved worktree, not from the criterion's cwd", () => {
  const { root, cwd } = makeStore({
    body: "\n## 退出条件\nAC-9001..AC-9002 全部 achieved\n",
    acs: [
      { id: "AC-9001", status: "active" },
      { id: "AC-9002", status: "draft" },
    ],
    nested: path.join("nested", "deeper"),
  });

  const r = runCriterion(shippedAc1042Criterion(), cwd);
  assert.equal(r.status, 0, `the fixture store must satisfy the rule (exit 0), got ${r.status} (stderr=${r.stderr.trim()})`);
  const reading = JSON.parse(r.stdout.trim());
  assert.equal(reading.activeGoals, 1, "exactly the fixture's one active goal must be judged");
  assert.equal(reading.unenforceable, 0);
  assert.equal(reading.store, root, "the criterion must name the store it actually read — the git worktree root, not cwd");
  assert.notEqual(fs.realpathSync(cwd), root, "sanity: the criterion ran in a nested directory with no goals/ of its own");
});

// ── 3. the declared exit conditions are the enforcement set (ranges EXPANDED) ───────────────────

test("GOAL-926's `AC-1033..AC-1041` exit conditions expand to 9 ids; an active decoy AC cannot satisfy them", () => {
  const exitSection = shippedGoal926ExitSection();
  const acs = [];
  for (let n = 1033; n <= 1041; n++) acs.push({ id: `AC-${n}`, status: "draft" });
  // The decoy is ACTIVE and names the same goal — under the old any-naming-AC rule it made this
  // fixture pass. It must not: it is not one of the DECLARED exit-condition ACs.
  acs.push({ id: "AC-1099", status: "active" });

  const { cwd } = makeStore({ body: `\n${exitSection}\n`, acs });
  const r = runCriterion(shippedAc1042Criterion(), cwd);
  assert.equal(r.status, 1, `an active goal whose declared exit-condition ACs are all draft must exit 1, got ${r.status} (stdout=${r.stdout.trim()})`);  assert.match(r.stderr, /GOAL-900: 0 of 9 declared exit-condition AC\(s\)/, "the range must expand to exactly 9 ids, so the reading is `0 of 9`");
  assert.ok(!/0 of 10/.test(r.stderr), "the decoy AC must not be folded into the declared set");
});

test("the negative range `AC-9001..AC-9002` expands to 2 ids with no silent fallback", () => {
  const { cwd } = makeStore({
    body: "\n## 退出条件\nAC-9001..AC-9002 全部 achieved\n",
    acs: [
      { id: "AC-9001", status: "draft" },
      { id: "AC-9002", status: "draft" },
      { id: "AC-9099", status: "active" },
    ],
  });
  const r = runCriterion(shippedAc1042Criterion(), cwd);
  assert.equal(r.status, 1, `the declared ACs are draft, so the verdict must be red, got ${r.status}`);
  assert.match(r.stderr, /GOAL-900: 0 of 2 declared exit-condition AC\(s\)/, "the negative range must expand to 2 ids, never fall back to `any naming AC`");
});

// ── 4. a goal's own meta AC is not its enforcement ─────────────────────────────────────────────

test("an ACTIVE meta AC of the goal itself does not discharge declared exit conditions (red arm)", () => {
  const { cwd } = makeStore({
    body: "\n## 退出条件\nAC-9001..AC-9002 全部 achieved\n",
    acs: [
      { id: "AC-9001", status: "draft" },
      { id: "AC-9002", status: "draft" },
      { id: "AC-9003", status: "active" }, // the goal's own meta AC — measures, does not enforce
    ],
  });
  const r = runCriterion(shippedAc1042Criterion(), cwd);
  assert.equal(r.status, 1, `a meta AC must not enforce the goal, got exit ${r.status} (stdout=${r.stdout.trim()})`);
  assert.match(r.stderr, /0 of 2 declared exit-condition AC\(s\)/, "the meta AC is outside the declared set and must not be counted");
});

test("the same fixture with a DECLARED AC active goes green (green arm)", () => {
  const { cwd } = makeStore({
    body: "\n## 退出条件\nAC-9001..AC-9002 全部 achieved\n",
    acs: [
      { id: "AC-9001", status: "active" },
      { id: "AC-9002", status: "draft" },
      { id: "AC-9003", status: "draft" },
    ],
  });
  const r = runCriterion(shippedAc1042Criterion(), cwd);
  assert.equal(r.status, 0, `one declared AC at active must satisfy the rule, got exit ${r.status} (stderr=${r.stderr.trim()})`);
  const reading = JSON.parse(r.stdout.trim());
  assert.equal(reading.activeGoals, 1);
  assert.equal(reading.unenforceable, 0);
});

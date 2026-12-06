// @test-group product
// long-term-guarantee-goal-store-coverage-check — the three-state reading of AC-188's carrier scope
// (tasks/gap-ac188-criterion-exec-paths-dead-and-carriers-frozen, AC-188 / GOAL-007).
//
// WHY THIS TEST EXISTS: AC-188's own criterion only required `status ∈ {active, achieved}` and never
// required the carrier to be in the driver's REVERIFY scope. That is how AC-192/193/194 froze on
// 2026-10-21 (GOAL-007 achieved + no `long-term: true` ⇒ `inAchievedReverifyScope` false on both
// branches) while still reading `achieved`. A criterion that only ever runs against the PRODUCTION
// store cannot prove its own judgment can take the OTHER value (hard rule 4 推论三: a reading
// satisfiable only by the real store proves "reports", not "judges"). These controls inject fixture
// stores through the checker's `--goals-dir` seam — ⛔ the production criterion never passes it.
//
// THE THREE CONTROLS (AC-188 (b) — the readings must be DISTINCT, not three reds that look alike):
//   ① carrier DELETED (AC-193 removed)                         ⇒ exit 1, CAUSE=… names AC-193
//   ② carrier present but OUT OF SCOPE (AC-194's long-term
//      removed while its GOAL is `achieved`)                    ⇒ exit 1, CAUSE=… names AC-194
//   ③ goals dir UNREADABLE                                     ⇒ exit 3 (NOT-EVALUATED)
//
// Run (scoped): node --test plugin/test/long-term-guarantee-goal-store-coverage-check.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../..");
const CHECKER = path.join(REPO_ROOT, "plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts");
const PRODUCTION_GOALS = path.join(REPO_ROOT, "goals");

/** The fixture is the PRODUCTION records copied verbatim (ids, origins, `long-term` declarations) —
 *  ⛔ not a hand-written miniature: a control whose fixture diverges from the real carrier shape can
 *  pass while the production reading breaks. Only the injected mutation is synthetic. */
function makeFixtureGoals() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "long-term-coverage-"));
  const goals = path.join(root, "goals");
  fs.mkdirSync(goals);
  const wanted = ["GOAL-007-", "AC-192-", "AC-193-", "AC-194-"];
  const copied = [];
  for (const file of fs.readdirSync(PRODUCTION_GOALS)) {
    if (!wanted.some((p) => file.startsWith(p))) continue;
    fs.copyFileSync(path.join(PRODUCTION_GOALS, file), path.join(goals, file));
    copied.push(file);
  }
  return { root, goals, copied };
}

function runChecker(goalsDir, extraArgs = []) {
  return spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CHECKER, "--goals-dir", goalsDir, ...extraArgs],
    { encoding: "utf8", timeout: 180_000 },
  );
}

test("fixture copied verbatim from production reads covered: 3/3 (the green arm)", () => {
  const { root, goals, copied } = makeFixtureGoals();
  try {
    assert.deepEqual(
      copied.map((f) => f.split("-").slice(0, 2).join("-")).sort(),
      ["AC-192", "AC-193", "AC-194", "GOAL-007"],
      "the fixture must carry all three carriers plus their GOAL",
    );
    const r = runChecker(goals);
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    assert.equal(r.status, 0, `expected exit 0 on the unmutated fixture, output:\n${output}`);
    assert.match(output, /covered: 3\/3/);
    for (const id of ["AC-192", "AC-193", "AC-194"]) assert.match(output, new RegExp(id));
    // AC-188 (a): status / long-term / last-evidence must be PRINTED, not summarised away.
    assert.match(output, /AC-192 .*status=achieved .*long-term=true .*last-evidence=/);
    assert.match(output, /AC-194 .*status=achieved .*long-term=true .*in-reverify-scope=true/);
    const json = runChecker(goals, ["--json"]);
    assert.equal(json.status, 0, `--json arm must also be green:\n${json.stdout}${json.stderr}`);
    const doc = JSON.parse((json.stdout ?? "").trim().split("\n").filter(Boolean).pop());
    assert.equal(doc.status, "pass");
    assert.equal(doc.covered, 3);
    assert.equal(doc.total, 3);
    assert.deepEqual(doc.needs.map((n) => n.carrierId).sort(), ["AC-192", "AC-193", "AC-194"]);
    assert.ok(doc.needs.every((n) => n.inReverifyScope === true));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("negative control ①: a DELETED carrier reds and names it (AC-193)", () => {
  const { root, goals } = makeFixtureGoals();
  try {
    const victim = fs.readdirSync(goals).find((f) => f.startsWith("AC-193-"));
    fs.rmSync(path.join(goals, victim));
    const r = runChecker(goals);
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    assert.equal(r.status, 1, `a missing carrier must FAIL (exit 1), output:\n${output}`);
    assert.match(output, /CAUSE=/, "the failure must carry a stable CAUSE= attribution");
    assert.match(output, /AC-193/, "the failure must NAME the carrier that went missing");
    assert.match(output, /covered: 2\/3/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("negative control ②: a carrier OUT OF the reverify scope reds and names it (AC-194)", () => {
  const { root, goals } = makeFixtureGoals();
  try {
    // The carrier is PRESENT, has a non-empty criterion, names its origin — only the SCOPE half is
    // broken. This is the exact 2026-10-21 freeze: GOAL-007 is `achieved`, so `long-term: true` is
    // the branch that keeps it re-evaluated. Removing it must red (the judgment must not be décor).
    const file = fs.readdirSync(goals).find((f) => f.startsWith("AC-194-"));
    const p = path.join(goals, file);
    const raw = fs.readFileSync(p, "utf8");
    assert.match(raw, /^long-term: true$/m, "fixture precondition: AC-194 declares long-term");
    fs.writeFileSync(p, raw.replace(/^long-term: true\s*$/m, ""), "utf8");
    // The checker derives the GOAL's status from the store, so pin the out-of-scope PREMISE here:
    // the owning GOAL really is `achieved` (if it were `active`, removing long-term would still
    // keep the carrier in scope and this control would prove nothing).
    const goalFile = fs.readdirSync(goals).find((f) => f.startsWith("GOAL-007-"));
    const goalStatus = fs.readFileSync(path.join(goals, goalFile), "utf8").match(/^status: (\S+)$/m)?.[1];
    assert.equal(goalStatus, "achieved", "precondition: the owning GOAL is achieved (not active)");

    const r = runChecker(goals);
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    assert.equal(r.status, 1, `an out-of-scope carrier must FAIL (exit 1), output:\n${output}`);
    assert.match(output, /CAUSE=/);
    assert.match(output, /AC-194/);
    assert.match(output, /OUT of the achieved-reverify scope|out of .*scope/i, "the cause must name the SCOPE, not a generic miss");
    // The other two remain covered — the reading is per-carrier, not all-or-nothing.
    assert.match(output, /covered: 2\/3/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("negative control ③: an unreadable goals dir is NOT-EVALUATED (exit 3), not a red or a green", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "long-term-coverage-unreadable-"));
  const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
  const unusable = isRoot ? path.join(root, "not-a-directory") : path.join(root, "goals");
  if (isRoot) {
    fs.writeFileSync(unusable, ""); // ENOTDIR for every uid
  } else {
    fs.mkdirSync(unusable);
    fs.chmodSync(unusable, 0o000);
  }
  try {
    const r = runChecker(unusable);
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    assert.equal(r.status, 3, `an unreadable goals dir must be exit 3, output:\n${output}`);
    assert.match(output, /NOT-EVALUATED|not-evaluated/i, "the reading must say it could not judge");
    assert.doesNotMatch(output, /covered: 3\/3/, "NOT-EVALUATED must never be shaped like coverage");
  } finally {
    if (!isRoot) fs.chmodSync(unusable, 0o755);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

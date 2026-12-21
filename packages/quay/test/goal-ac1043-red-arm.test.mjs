// @test-group product
//
// goal-ac1043-red-arm.test.mjs — the fixture for `goals/AC-1043-*.md`'s claim that AC-1042's
// "an ACTIVE goal must carry an ENFORCEABLE AC" rule has a MEASURED red direction
// (gap-ac1043-red-arm-fixture-not-canonical-store).
//
// WHAT THIS FILE IS FOR. AC-1043's subject is AC-1042's RULE, not AC-1043's own text. The shipped
// AC-1042 criterion was until now only ever observed GREEN; a green whose red direction has never
// been exercised is an echo, not a measurement (hard rule 4 corollary 3). Worse, the fixture that
// WAS used to try to measure it could not survive the rule being re-anchored onto the canonical
// goal store: a plain `mkdtemp` directory has no git common dir, so a store-resolving criterion
// there answers NOT-EVALUATED (exit 3) and "the rule was violated" becomes indistinguishable from
// "the store could not be read" (hard rule 3b).
//
// THE FIXTURE IS THEREFORE A GIT REPOSITORY WHOSE COMMON DIR **IS** ITS ROOT (`git init` at the
// fixture root, `goals/` directly under it). Both the current cwd-relative criterion and a
// canonical-store-resolving criterion (`git rev-parse --path-format=absolute --git-common-dir`,
// `git worktree list --porcelain`) land on the SAME store, so this measurement does not depend on
// which of the two texts is installed.
//
// THE UNIT UNDER TEST IS THE SHIPPED TEXT, NOT A COPY OF IT (hard rule 4). `shippedCriterion()`
// reads AC-1042's criterion OUT OF THE RECORD through `createGoalStore(...).get(...)` — the same
// string `quay goal gate AC-1043` executes. A re-typed copy here would stay green while the record
// rotted. (The one test-authored text, C1, is deliberately a PROSPECTIVE variant and is labelled so.)
//
// ARMS. R1 red (ACTIVE goal, its only declared exit-condition AC is draft ⇒ exit 1); R2 green (the
// SAME AC at status active ⇒ exit 0); R3 anti-vacuous (a DRAFT goal carrying a draft AC does not
// turn the rule red ⇒ exit 0 — the rule constrains ACTIVE goals only, it is not a constant-red
// predicate); R4 unreadable is not a pass (a git fixture with an empty `goals/` ⇒ exit 3, ⛔ not
// 0). M1 is the mutation control (hard rule 4 corollary 3): the SAME harness fed a constant
// `exit 0` criterion must report redArm 0 and refuse it, proving the harness is not merely
// re-running the shipped text. C1 is the transition-compatibility arm: a git-common-dir-resolving
// equivalent text yields red 1 / green 0 on the same fixture, i.e. the fixture survives the store
// re-anchor before that re-anchor is required. ⛔ No arm asserts a TAP summary count (the
// `--test-name-pattern` summary is a constant); every arm asserts its own cause marker.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createGoalStore } from "../src/core/goal-store.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Repo root of THIS checkout (a task worktree during dispatch). */
const REPO = path.resolve(HERE, "..", "..", "..");

/**
 * The criterion EXACTLY AS STORED in `goals/AC-1042-*.md`, read through the goal store. This is the
 * text `quay goal gate AC-1043` runs; ⛔ never a re-typed copy (hard rule 4).
 */
function shippedCriterion() {
  const ac = createGoalStore(path.join(REPO, "goals")).get("AC-1042");
  assert.ok(ac, "AC-1042 is missing from the goal store — cannot measure a rule that is not there");
  assert.equal(typeof ac.criterion, "string", "AC-1042 stores no criterion string");
  assert.ok(ac.criterion.trim().length > 0, "AC-1042's criterion is empty");
  return ac.criterion;
}

/** `git init` a directory so its common dir (`.git`) sits AT that directory. */
function gitInit(dir) {
  execFileSync("git", ["init", "-q", dir], { stdio: "ignore" });
}

/**
 * A hermetic two-file-per-record goals/ fixture that IS a git repository rooted at the fixture dir.
 * `goals[].declares` writes a `## 退出条件` body naming the goal's exit-condition AC ids; `acs[]`
 * writes the AC records themselves. `goals: []` still creates `goals/` (an EMPTY but READABLE
 * store), which R4 distinguishes from a missing one.
 */
function mkFixture({ goals = [], acs = [] }) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ac1043-arm-")));
  gitInit(dir);
  const goalsDir = path.join(dir, "goals");
  fs.mkdirSync(goalsDir);
  for (const g of goals) {
    const lines = ["---", `id: ${g.id}`, `status: ${g.status}`, "---", ""];
    if (g.declares) lines.push("## 退出条件", ...g.declares, "");
    fs.writeFileSync(path.join(goalsDir, `${g.id}.md`), lines.join("\n"));
  }
  for (const a of acs) {
    fs.writeFileSync(
      path.join(goalsDir, `${a.id}.md`),
      ["---", `id: ${a.id}`, `status: ${a.status}`, `goal: ${a.goal ?? "GOAL-9000"}`, "---", ""].join("\n"),
    );
  }
  return dir;
}

function remove(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Run one criterion text with `cwd = fixture`, exactly as the acceptance runner does. */
function runCriterion(crit, cwd) {
  const r = spawnSync("bash", ["-c", crit], { cwd, encoding: "utf8", timeout: 120000 });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** The measured verdict pair: an ACTIVE goal with only the declared AC, at draft and at active. */
function judge(crit) {
  const red = mkFixture({
    goals: [{ id: "GOAL-9000", status: "active", declares: ["AC-9000"] }],
    acs: [{ id: "AC-9000", status: "draft" }],
  });
  const green = mkFixture({
    goals: [{ id: "GOAL-9000", status: "active", declares: ["AC-9000"] }],
    acs: [{ id: "AC-9000", status: "active" }],
  });
  try {
    const r = runCriterion(crit, red);
    const g = runCriterion(crit, green);
    return {
      redArm: r.code,
      greenArm: g.code,
      redStderr: r.stderr,
      greenStderr: g.stderr,
      ok: r.code === 1 && g.code === 0,
    };
  } finally {
    remove(red);
    remove(green);
  }
}

/** Memoise the shipped pair so R1/R2 assert two facts about ONE measurement. */
let shippedPair;
function shippedVerdict() {
  if (shippedPair === undefined) shippedPair = judge(shippedCriterion());
  return shippedPair;
}

// ── R1: the red direction exists ────────────────────────────────────────────────────────────────

test("R1: the shipped rule turns exit 1 when an ACTIVE goal's only declared AC is draft", () => {
  const j = shippedVerdict();
  assert.equal(
    j.redArm,
    1,
    `R1: an ACTIVE goal whose only declared exit-condition AC is draft must exit 1 (the rule cannot see the condition it forbids); got ${j.redArm} — stderr: ${j.redStderr.slice(0, 400)}`,
  );
});

// ── R2: the green direction is the SAME AC, activated ──────────────────────────────────────────

test("R2: the shipped rule turns exit 0 when that same AC is active", () => {
  const j = shippedVerdict();
  assert.equal(
    j.greenArm,
    0,
    `R2: the same declared AC at status active must exit 0; got ${j.greenArm} — stderr: ${j.greenStderr.slice(0, 400)}`,
  );
});

// ── R3: anti-vacuous — the rule constrains ACTIVE goals only ───────────────────────────────────

test("R3: a DRAFT goal carrying a draft AC does not turn the rule red (exit 0, not 1 or 3)", () => {
  const crit = shippedCriterion();
  const dir = mkFixture({
    goals: [
      { id: "GOAL-9001", status: "active", declares: ["AC-9001"] },
      { id: "GOAL-9000", status: "draft", declares: ["AC-9000"] },
    ],
    acs: [
      { id: "AC-9001", status: "active", goal: "GOAL-9001" },
      { id: "AC-9000", status: "draft", goal: "GOAL-9000" },
    ],
  });
  try {
    const r = runCriterion(crit, dir);
    assert.equal(
      r.code,
      0,
      `R3: the draft goal's draft AC must not make an ACTIVE-only rule red — a constant-red predicate would not be a measurement; got ${r.code} — stderr: ${r.stderr.slice(0, 400)}`,
    );
  } finally {
    remove(dir);
  }
});

// ── R4: unreadable ≠ pass ──────────────────────────────────────────────────────────────────────

test("R4: an unreadable store (git fixture, empty goals/) exits 3, not 0", () => {
  const dir = mkFixture({ goals: [], acs: [] });
  try {
    const r = runCriterion(shippedCriterion(), dir);
    assert.equal(
      r.code,
      3,
      `R4: a store that holds no records must answer NOT-EVALUATED (3); 0 would report "no violation" from an unreadable store; got ${r.code} — stderr: ${r.stderr.slice(0, 400)}`,
    );
  } finally {
    remove(dir);
  }
});

// ── M1: mutation control — the harness can see an echo ─────────────────────────────────────────

test("M1: the harness reports redArm 0 and refuses a constant `exit 0` criterion", () => {
  const j = judge("exit 0");
  assert.equal(j.redArm, 0, `M1: a constant exit-0 criterion must read redArm 0; got ${j.redArm}`);
  assert.equal(
    j.ok,
    false,
    "M1: the harness must judge a criterion whose red arm is 0 as a non-measurement (a true pair is 1/0)",
  );
});

// ── C1: transition compatibility — the canonical-store-resolving text ──────────────────────────

/**
 * PROSPECTIVE equivalent text (⛔ not the shipped text): the same enforceability rule with the store
 * resolved through `git rev-parse --path-format=absolute --git-common-dir` instead of cwd. On the
 * fixture (a git repo whose common dir IS its root) it must read the SAME pair, so AC-1043's
 * fixture does not depend on which resolution the sibling re-anchor installs.
 */
const CANONICAL_STORE_CRITERION = `node -e "const fs=require('fs'),path=require('path'),cp=require('child_process');const NL=String.fromCharCode(10);const root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8'}).trim());const dir=path.join(root,'goals');if(!fs.existsSync(dir)){console.error('NOT-EVALUATED: canonical goal store absent at '+dir);process.exit(3)}const f=(t,k)=>{for(const l of t.split(NL)){if(l.indexOf(k+': ')===0)return l.slice(k.length+2).trim()}return null};const list=d=>{const out=[];const op=fs.opendirSync(d);let e;while((e=op.readSync())!==null){out.push(e.name)}op.closeSync();return out};const files=list(dir).filter(n=>n.slice(-3)==='.md');const read=n=>fs.readFileSync(path.join(dir,n),'utf8');const activeGoals=files.filter(n=>n.indexOf('GOAL-')===0).map(read).filter(t=>f(t,'status')==='active').map(t=>f(t,'id')).filter(Boolean);if(activeGoals.length===0){console.error('NOT-EVALUATED: canonical goal store holds no active goal');process.exit(3)}const acs=files.filter(n=>n.indexOf('AC-')===0).map(read);const bad=[];for(const g of activeGoals){const mine=acs.filter(t=>f(t,'goal')===g);const enf=mine.filter(t=>{const s=f(t,'status');return s==='active'||s==='achieved'});if(mine.length===0)bad.push(g+': no AC record');else if(enf.length===0)bad.push(g+': 0 of '+mine.length+' AC(s) are active/achieved')}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({activeGoals:activeGoals.length,redArm:0}))"`;

test("C1: a git-common-dir-resolving equivalent text reads red 1 / green 0 on the same fixture", () => {
  const j = judge(CANONICAL_STORE_CRITERION);
  assert.equal(
    j.redArm,
    1,
    `C1: the canonical-store-resolving text must still see the draft-AC violation (exit 1); got ${j.redArm} — stderr: ${j.redStderr.slice(0, 400)}`,
  );
  assert.equal(
    j.greenArm,
    0,
    `C1: the canonical-store-resolving text must still pass on the activated AC (exit 0); got ${j.greenArm} — stderr: ${j.greenStderr.slice(0, 400)}`,
  );
});

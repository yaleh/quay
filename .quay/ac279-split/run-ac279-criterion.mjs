// AC-279 criterion, RUN VERBATIM (tasks/gap-suite-goal-driver-monolith-recreated AC1 + AC2).
//
// Reads the criterion text from the REAL goal store (the main checkout's goals/), prints its
// sha256 + byte count, then executes it — no re-written equivalent predicate. Three readings:
//   1. split-completed worktree            → expected exit 0
//   2. temp dir WITH one offender rebuilt  → expected exit 1 + CAUSE=offender-still-monolithic
//   3. same temp dir after removing it     → expected exit 0
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createGoalStore } from "../../packages/quay/src/core/goal-store.ts";
import { runAcceptanceCapture } from "../../packages/quay/src/core/acceptance-runner.ts";

const worktree = process.argv[2];
if (!worktree) throw new Error("usage: run-ac279-criterion.mjs <worktree>");
const mainCheckout = process.argv[3] ?? path.resolve(worktree, "..", "..");

const store = createGoalStore(path.join(mainCheckout, "goals"));
const ac = store.get("AC-279");
if (!ac) throw new Error(`AC-279 not found under ${mainCheckout}/goals`);
const criterion = ac.criterion;
console.log(`CRITERION_BYTES=${Buffer.byteLength(criterion, "utf8")}`);
console.log(`CRITERION_SHA256=${crypto.createHash("sha256").update(criterion, "utf8").digest("hex")}`);
console.log("--- CRITERION TEXT (verbatim) ---");
console.log(criterion);
console.log("--- END CRITERION TEXT ---");

function run(label, cwd) {
  const r = runAcceptanceCapture({ command: criterion, cwd });
  console.log(`\n=== ${label} (cwd=${cwd}) ===`);
  console.log(`EXIT_CODE=${r.code} TIMED_OUT=${r.timedOut} SIGNAL=${r.signal ?? "null"}`);
  console.log("--- OUTPUT ---");
  console.log(r.output);
  return r;
}

const r1 = run("READING 1: split-completed worktree", worktree);

// Negative control: a temp tree that carries ONE of the 15 offender paths (existence-only criterion).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ac279-negative-"));
const offender = path.join(tmp, "plugin", "test", "goal-driver.test.mjs");
fs.mkdirSync(path.dirname(offender), { recursive: true });
fs.writeFileSync(offender, "");
const r2 = run("READING 2: offender path re-created (negative control)", tmp);

fs.rmSync(offender);
const r3 = run("READING 3: offender removed (same criterion, same dir)", tmp);
fs.rmSync(tmp, { recursive: true, force: true });

const ok = r1.code === 0 && r2.code === 1 && /CAUSE=offender-still-monolithic/.test(r2.output) && r3.code === 0;
console.log(`\nAC1=${r1.code === 0 ? "PASS" : "FAIL"} AC2=${r2.code === 1 && r3.code === 0 ? "PASS" : "FAIL"} TWO_DIRECTION=${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);

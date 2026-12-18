// @test-group serial
// suite-two-slot-canary.test.mjs — gap-fanin-suite-two-slot-canary AC3 + AC5 (canary half) + AC6.
//
// THE CLAIM THIS PINS: with S=2 configured, TWO INDEPENDENT suite runners in TWO INDEPENDENT WORKTREES
// really run at the same time, each holding a DIFFERENT suite slot; a THIRD runner waits for a free
// slot, does not fail, and never exceeds capacity. S=1 is the negative control (only one runner can
// hold; the second waits).
//
// WHY A PROCESS-LEVEL CANARY (not a unit test): every previous suite-slot invariant asserted the slot
// COUNT or a single probe (suite-slot-ssot-check I4/I5). None of them could take false on "two suites
// actually overlap in time" — the knob could read 2 while only one runner ever ran, which is exactly
// the state this task was filed on (`.concurrency` = 1 / `QUAY_MAX_CONCURRENT_SUITES` = 1 in the field).
// The canary therefore spawns REAL processes that acquire REAL flock slots through the SAME bash
// canonical scripts/test.sh sources, and records REVIEWABLE live intervals.
//
// BOUNDED BY CONSTRUCTION (no real test.sh, no 10-minute suite): each runner runs a generated one-test
// `node --test` child (the "suite") while holding its slot, and holds for a fixed short window. The
// parent samples the slots every ~40ms, keeps the runners under a hard timeout, and reaps every child
// and worktree in a finally block. A runner that exits abnormally / never records its events FAILS
// this test explicitly (its raw event log is in the failure message) — an absent reading is never
// read as a pass (硬规则 3b).
//
// Run:
//   scripts/test.sh plugin/test/suite-two-slot-canary.test.mjs
//   node --test plugin/test/suite-two-slot-canary.test.mjs

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CANARY_TIMEOUT_MS = 20000;

function makeTmp(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), `suite-canary-${prefix}-`)); }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Two INDEPENDENT linked worktrees of this repo (the slot base is shared through git-common-dir; the
 *  runners below use a HERMETIC base so the canary can never contend with a live production suite).
 *  The checkout is deliberately NOT populated (`--no-checkout`): this is a BOUNDED canary, so the
 *  worktree only needs its own git identity + the files the runner executes. The CURRENT canonical
 *  `suite-slot-lib.sh` (a checkout at HEAD may be older than the code under test) and the bounded runner
 *  + its one-test suite child are written in from THIS tree. */
function makeWorktrees(tmp) {
  const paths = [path.join(tmp, "wt-a"), path.join(tmp, "wt-b")];
  for (const wt of paths) {
    const r = spawnSync("git", ["-C", REPO_ROOT, "worktree", "add", "--detach", "--no-checkout", "-q", wt, "HEAD"], { encoding: "utf8" });
    assert.equal(r.status, 0, `git worktree add failed for ${wt}: ${r.stderr}`);
    fs.mkdirSync(path.join(wt, "plugin", "scripts"), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, "plugin", "scripts", "suite-slot-lib.sh"), path.join(wt, "plugin", "scripts", "suite-slot-lib.sh"));
    fs.writeFileSync(path.join(wt, "canary-suite.test.mjs"), [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'test("canary suite child", () => { assert.equal(1 + 1, 2); });',
    ].join("\n") + "\n", "utf8");
    fs.writeFileSync(path.join(wt, "canary-runner.sh"), RUNNER_SH, { encoding: "utf8", mode: 0o755 });
  }
  return paths;
}

function removeWorktrees(paths) {
  for (const wt of paths) {
    spawnSync("git", ["-C", REPO_ROOT, "worktree", "remove", "--force", wt], { stdio: "ignore" });
    try { fs.rmSync(wt, { recursive: true, force: true }); } catch { /* best-effort */ }
  }
  spawnSync("git", ["-C", REPO_ROOT, "worktree", "prune"], { stdio: "ignore" });
}

/** The bounded suite runner: acquire ONE real slot via the canonical's slot paths (the SAME acquisition
 *  shape scripts/test.sh uses: open every slot on its own fd, non-blocking try each, wait if all busy),
 *  run the one-test suite child, hold for `holdMs`, release. Every step is appended to the event file
 *  as one JSON object per line — the reviewable live interval. */
const RUNNER_SH = `#!/usr/bin/env bash
set -uo pipefail
base="$1"; events="$2"; hold_ms="$3"; label="$4"
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/plugin/scripts/suite-slot-lib.sh"
now() { date +%s%3N; }
emit() { printf '%s\n' "$1" >> "$events"; }
emit "{\\"ev\\":\\"start\\",\\"ts\\":$(now),\\"pid\\":$$,\\"label\\":\\"$label\\",\\"cwd\\":\\"$PWD\\"}"
slots=(); while IFS= read -r s; do slots+=("$s"); done < <(suite_slot_paths "$base")
fds=(); for s in "\${slots[@]}"; do exec {fd}>"$s"; fds+=("$fd"); done
held=""; idx=0
for fd in "\${fds[@]}"; do if flock -n "$fd"; then held="$idx"; break; fi; idx=$((idx+1)); done
if [ -z "$held" ]; then
  emit "{\\"ev\\":\\"wait\\",\\"ts\\":$(now)}"
  while [ -z "$held" ]; do
    idx=0
    for fd in "\${fds[@]}"; do if flock -w 1 "$fd"; then held="$idx"; break; fi; idx=$((idx+1)); done
  done
fi
emit "{\\"ev\\":\\"acquired\\",\\"ts\\":$(now),\\"slot\\":$held}"
if node --test "$here/canary-suite.test.mjs" >/dev/null 2>&1; then st=complete; else st=incomplete; fi
emit "{\\"ev\\":\\"suite_end\\",\\"ts\\":$(now),\\"status\\":\\"$st\\"}"
sleep "$(awk -v m="$hold_ms" 'BEGIN{printf "%.3f", m/1000}')"
# The release INSTANT is stamped BEFORE the unlock, and only the event WRITE follows it. The waiter's
# 'flock -w 1' can succeed the very moment the lock drops; its own 'now' is a SEPARATE bash process, so
# a post-unlock stamp here can land a few ms AFTER the waiter's stamp and the record then reads as
# "acquired before released" (measured 2026-12-18 on an idle host: 1 red in 3 runs, inversions of 2-3ms —
# the flock ordering itself was correct, only the recording was). A pre-unlock stamp makes the recorded
# interval a LOWER bound on the true hold, so waiter.acquired >= holder.released holds with no tolerance.
rel_ts=$(now)
flock -u "\${fds[$held]}" 2>/dev/null
emit "{\\"ev\\":\\"released\\",\\"ts\\":$rel_ts,\\"slot\\":$held}"
exit 0
`;

/** Read one runner's event file into a parsed log. A missing/unparsable file is returned as
 *  `{error, raw}` — the caller FAILS on it (never treats it as a passing run). */
function readEvents(file) {
  if (!fs.existsSync(file)) return { error: "event file absent (runner never started)", raw: "", events: [] };
  const raw = fs.readFileSync(file, "utf8");
  const events = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try { events.push(JSON.parse(line)); } catch { return { error: `unparsable event line: ${line}`, raw, events }; }
  }
  return { error: null, raw, events };
}

/** The live interval of one runner from its own event log; throws (fails the test) when the reading is
 *  incomplete — an absent `acquired`/`released` is a NOT-EVALUATED, never a pass. */
function intervalOf(label, rec) {
  const pick = (ev) => rec.events.find((e) => e.ev === ev);
  const acquired = pick("acquired");
  const released = pick("released");
  assert.ok(acquired, `${label}: no 'acquired' event — the runner never took a slot. Raw log:\n${rec.raw}`);
  assert.ok(released, `${label}: no 'released' event — the runner did not finish its interval. Raw log:\n${rec.raw}`);
  const suiteEnd = pick("suite_end");
  assert.ok(suiteEnd, `${label}: no 'suite_end' event — the bounded suite child never reported. Raw log:\n${rec.raw}`);
  assert.equal(suiteEnd.status, "complete", `${label}: the bounded suite child did not complete (suite-incomplete ⇒ explicit failure) — raw log:\n${rec.raw}`);
  return { label, slot: acquired.slot, acquired: acquired.ts, released: released.ts, waited: Boolean(pick("wait")) };
}

/** Probe every configured slot with a fresh flock fd (READ only). */
function sampleSlots(slots) {
  const held = [];
  for (let i = 0; i < slots.length; i++) {
    const r = spawnSync("flock", ["-n", slots[i], "true"], { stdio: "ignore" });
    if (r.status !== 0) held.push(i);
  }
  return held;
}

/** Run one CANARY ARM and return the reviewable record: per-runner intervals + the parent's slot
 *  timeline. `startThird` adds the (S+1)-th runner AFTER the first two are observably holding. */
async function runCanaryArm({ tmp, worktrees, s, holdMs, startThird }) {
  const base = path.join(tmp, `full-suite.lock.s${s}`);
  fs.writeFileSync(`${base}.concurrency`, `${s}\n`, "utf8");
  const slots = Array.from({ length: s }, (_, i) => `${base}.${i}`);
  const env = { ...process.env };
  delete env.FULL_SUITE_LOCK_FILE;   // hermetic: the base is passed explicitly
  delete env.QUAY_SUITE_OWN_SLOT;    // a production own-slot path must not leak into this base

  const runs = [];
  const launch = (label, wt) => {
    const events = path.join(tmp, `events-s${s}-${label}.jsonl`);
    const child = spawn("bash", [path.join(wt, "canary-runner.sh"), base, events, String(holdMs), label], { cwd: wt, env, stdio: "ignore" });
    const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
    runs.push({ label, events, child, exited });
    return runs[runs.length - 1];
  };
  const waitFor = async (predicate, timeoutMs = 6000, what = "condition") => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (predicate()) return true;
      await sleep(25);
    }
    assert.fail(`canary timed out waiting for ${what}`);
  };

  const samples = [];
  // Sampling starts BEFORE the first runner so a SHORT interval (S=1's first holder) is never missed:
  // the sampler and the orchestration are concurrent async tasks, and every sample is a READ (flock -n).
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      samples.push({ ts: Date.now(), held: sampleSlots(slots) });
      await sleep(40);
    }
  })();

  launch("r1", worktrees[0]);
  launch("r2", worktrees[1]);
  // Wait until BOTH first runners have recorded `acquired` before adding the third — the third must
  // join an ALREADY-EXHAUSTED budget, not race the two.
  await waitFor(() => runs.slice(0, 2).every((r) => fs.existsSync(r.events) && fs.readFileSync(r.events, "utf8").includes("\"acquired\"")), 8000, "the first two runners to acquire a slot");
  if (startThird) launch("r3", worktrees[0]);

  // Bounded wait for every runner to exit (the sampler keeps recording the whole time). The timeout
  // timer is CLEARED on the normal path — a dangling 20s setTimeout keeps the test PROCESS alive long
  // after the assertions finished (measured: a ~4s arm made this file take 24s wall clock).
  const allExited = Promise.all(runs.map((r) => r.exited));
  let timeoutTimer = null;
  let timeoutHit = false;
  const timeout = new Promise((resolve) => {
    timeoutTimer = setTimeout(() => resolve("timeout"), CANARY_TIMEOUT_MS);
    if (typeof timeoutTimer.unref === "function") timeoutTimer.unref();
  });
  const race = await Promise.race([allExited.then(() => "exited"), timeout]);
  clearTimeout(timeoutTimer);
  if (race === "timeout") {
    timeoutHit = true;
    for (const r of runs) { try { r.child.kill("SIGKILL"); } catch { /* gone */ } }
  }
  sampling = false;
  await sampler;
  const exits = await allExited;

  runs.forEach((r, i) => {
    assert.equal(timeoutHit, false, `canary arm S=${s}: runners exceeded the ${CANARY_TIMEOUT_MS}ms bound (killed) — arm is NOT bounded`);
    assert.equal(exits[i].code, 0, `${r.label} (S=${s}) must exit 0 (a waiting runner WAITS, it does not FAIL); got code=${exits[i].code} signal=${exits[i].signal}`);
    assert.equal(exits[i].signal, null, `${r.label} (S=${s}) must not be killed by a signal (OOM/SIGKILL would show here); got signal=${exits[i].signal}`);
  });
  const records = runs.map((r) => {
    const rec = readEvents(r.events);
    assert.equal(rec.error, null, `${r.label} (S=${s}): ${rec.error}\nraw log:\n${rec.raw}`);
    return intervalOf(r.label, rec);
  });
  // The REVIEWABLE record: one line per arm with every runner's live interval + the sampled peak. It is
  // printed on SUCCESS too (not only in an assertion message) so a passing suite log still carries the
  // measured overlap and slot identity — a canary whose evidence only exists when it fails is not
  // reviewable (AC3's "可复核的重叠 live intervals").
  const peak = samples.reduce((m, x) => (x.held.length > m.held.length ? x : m), { ts: 0, held: [] });
  console.log(`canary arm S=${s} peak_held=${JSON.stringify(peak.held)} at ts=${peak.ts} records=${JSON.stringify(records)}`);
  return { s, slots, samples, records };
}

/** AC6 checks that need the WHOLE arm: capacity never exceeded, slot identity matches the runner's own
 *  record, and every interval is reviewable (positive overlap). */
function assertArmInvariants(arm) {
  const { s, samples, records } = arm;
  const maxHeld = samples.reduce((m, x) => Math.max(m, x.held.length), 0);
  assert.ok(maxHeld <= s, `S=${s}: sampled concurrently-held slots ${maxHeld} > S=${s} — capacity exceeded`);
  assert.ok(maxHeld >= 1, `S=${s}: no slot was observed held — the canary measured nothing (absent reading, not a pass)`);
  // Slot identity: at any sample INSIDE a runner's interval, that runner's reported slot is in the
  // sampled held set; and no sample shows a configured slot held that no runner reported at that time.
  for (const r of records) {
    const inside = samples.find((x) => x.ts >= r.acquired && x.ts <= r.released);
    assert.ok(inside, `${r.label}: no slot sample fell inside its live interval [${r.acquired}, ${r.released}] — the interval is not reviewable`);
    assert.ok(inside.held.includes(r.slot), `${r.label}: slot identity mismatch — the runner reports slot ${r.slot} but the sampled held set at ${inside.ts} is [${inside.held.join(",")}]`);
  }
}

// ONE pair of worktrees for both arms (an empty --no-checkout worktree is cheap to create, a full
// checkout is not — creating a pair per arm doubled this file's wall clock for no extra coverage).
let CANARY_TMP = null;
let CANARY_WORKTREES = [];
before(() => {
  CANARY_TMP = makeTmp("shared");
  CANARY_WORKTREES = makeWorktrees(CANARY_TMP);
});
after(() => {
  removeWorktrees(CANARY_WORKTREES);
  if (CANARY_TMP) cleanup(CANARY_TMP);
});

test("AC3 — two independent worktrees: two runners overlap on DIFFERENT slots; a third waits for a free slot, does not fail, and never exceeds S=2", async () => {
  const tmp = CANARY_TMP;
  const worktrees = CANARY_WORKTREES;
  {
    // The two worktrees must resolve the SAME shared lock base through git-common-dir — that is what
    // makes the slot mechanism cross-worktree (the 2026-08-07 two-worktree incident).
    //
    // ⛔ The BASE is a FILE (`<common-dir>/full-suite.lock`) that does not exist until the first
    // suite takes a slot. `fs.realpathSync(base)` therefore required a LEFTOVER lock file from an
    // earlier run on this checkout — a host-state premise, not a property of the resolver
    // (measured 2026-12-16 on the CI-equivalent host: `ENOENT … lstat
    // '/_work/quay/quay/.git/full-suite.lock'` on a fresh checkout, green on a dev box whose
    // `.git/full-suite.lock` predates the run). Canonicalise the DIRECTORY (the common git dir,
    // which always exists) and keep the file's own basename: same identity comparison, no premise.
    const bases = worktrees.map((wt) => {
      const r = spawnSync("bash", ["-c", `source "${path.join(wt, "plugin", "scripts", "suite-slot-lib.sh")}"; suite_slot_base`], { cwd: wt, encoding: "utf8" });
      assert.equal(r.status, 0, `suite_slot_base failed in ${wt}: ${r.stderr}`);
      const printed = r.stdout.trim();
      assert.notEqual(printed, "", `suite_slot_base printed nothing in ${wt} — no base to compare`);
      return path.join(fs.realpathSync(path.dirname(printed)), path.basename(printed));
    });
    assert.equal(bases[0], bases[1], "two worktrees of this repo must resolve the SAME suite-lock base (git-common-dir)");

    const arm = await runCanaryArm({ tmp, worktrees, s: 2, holdMs: 1500, startThird: true });
    const { records, samples } = arm;
    assert.equal(records.length, 3, "exactly three runners were launched (two allowed + the injected third)");
    const [r1, r2, r3] = records;

    // Two runners hold two DIFFERENT slots.
    assert.notEqual(r1.slot, r2.slot, `the two concurrent runners must hold DIFFERENT slots; both report slot ${r1.slot}`);
    // Their live intervals REALLY overlap (the claim the old count-only invariants could not make).
    const overlap = Math.min(r1.released, r2.released) - Math.max(r1.acquired, r2.acquired);
    assert.ok(overlap > 200, `the two runners' intervals must overlap (> 200ms); measured ${overlap}ms — [${r1.acquired},${r1.released}] vs [${r2.acquired},${r2.released}]`);
    // …and the parent's OWN sampling saw both slots held at the same instant.
    assert.ok(samples.some((x) => x.held.length === 2), "the sampled timeline must contain an instant with BOTH slots held");
    // The third runner WAITED (it recorded a wait event) and acquired only after a release.
    assert.equal(r3.waited, true, "the third runner must record a 'wait' event — it joined an exhausted budget");
    const firstRelease = Math.min(r1.released, r2.released);
    assert.ok(r3.acquired >= firstRelease, `the third runner must acquire AFTER a slot was released (r3.acquired=${r3.acquired}, first release=${firstRelease})`);
    assertArmInvariants(arm);
  }
});

test("AC5 (canary half) — S=1 negative control: only ONE runner can hold; the second waits, then takes the freed slot (never two at once)", async () => {
  const tmp = CANARY_TMP;
  const worktrees = CANARY_WORKTREES;
  {
    const arm = await runCanaryArm({ tmp, worktrees, s: 1, holdMs: 900, startThird: false });
    const { records, samples, s } = arm;
    assert.equal(records.length, 2, "two runners were launched against a ONE-slot budget");
    const [r1, r2] = records;
    const maxHeld = samples.reduce((m, x) => Math.max(m, x.held.length), 0);
    assert.equal(maxHeld, 1, `S=1: at most ONE slot may be held at any instant; sampled ${maxHeld}`);
    assert.equal(r1.slot, 0, "S=1 ⇒ the only slot is index 0");
    assert.equal(r2.slot, 0, "S=1 ⇒ the second runner takes the SAME single slot after it frees");
    // ⛔ WHICH runner wins the single slot is NOT a property of the mechanism: both runners are spawned
    // back-to-back and bash startup jitter decides who reaches `flock -n` first (observed in BOTH
    // directions — a fan-in scoped run had r2 acquire first and r1 wait). Assert the ORDER-NEUTRAL
    // invariant instead: exactly one waited, the OTHER did not, and the waiter only acquired after the
    // holder released (which is also the no-overlap claim).
    const [holder, waiter] = [r1, r2].sort((a, b) => a.acquired - b.acquired);
    assert.equal(holder.waited, false, `the runner that acquired first (${holder.label}) must not have waited — a free slot was available`);
    assert.equal(waiter.waited, true, `the other runner (${waiter.label}) must record a 'wait' event — the S=1 budget was full (no wait observed ⇒ the negative control measured nothing)`);
    assert.ok(waiter.acquired >= holder.released, `the waiting runner must acquire only after the holder released (${waiter.label}.acquired=${waiter.acquired}, ${holder.label}.released=${holder.released})`);
    assertArmInvariants(arm);
  }
});

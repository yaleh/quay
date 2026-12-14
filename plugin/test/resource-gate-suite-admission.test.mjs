// @test-group engine
// resource-gate-suite-admission.test.mjs — gap-fanin-suite-two-slot-canary AC1 (gate half) + AC4 + AC5
// (gate half). Pins the resource gate as the THIRD consumer of the suite-slot count:
//
//   AC1 — the gate's `suite_slots` reading carries the SAME S **and its SOURCE** as the bash canonical
//         (suite_slot_resolution) and the TS canonical (suiteLockSlotResolution) at the SAME lock base.
//   AC4 — with S=2 the gate ADMITS the two suites the configuration allows (0 held ⇒ GO, 1 held ⇒ GO)
//         and REFUSES an injected third when both slots are taken (2 held ⇒ WAIT + exit non-zero). The
//         assertions read the gate's ACTUAL verdict + JSON, not the config value and not a call count.
//   AC4b — the caller's OWN slot is excluded (a suite that already holds its slot is admitted by
//         definition — the queue-not-refuse path of gap-ac69-suite-slot-full-should-queue-not-wait is
//         preserved), proven with an INHERITED flock fd: the wrapper holds `.0` and an unrelated
//         process holds `.1` ⇒ own=1, held=1 ⇒ GO.
//   AC4c — the same exclusion holds when the fd does NOT reach the gate: the PRODUCTION suite chain is
//         slot-holder bash (flock, `exec`) → node full-suite-runner.ts → bash scripts/test.sh → this
//         gate, and node's spawn CLOSES every non-stdio fd for its children. At S=1 that state read
//         `held=1 own=0 free=0 WAIT` and the suite never started (2026-12-14 fan-in, twice); the own
//         reading must come from the whole ancestor chain, not just the direct parent.
//   AC5 — S=1 refuses a caller that holds nothing while one suite runs; zero / invalid `.concurrency`
//         values resolve to the S=1 default on the gate, the bash canonical AND the TS canonical
//         (three identical readings).
//
// The slots live at a HERMETIC temp base (`FULL_SUITE_LOCK_FILE`), so this file never contends with a
// real suite (the suite running these tests holds a slot at the production base — the gate's own-slot
// exclusion is what makes that invisible, and it needs a base where we CONTROL the holders).
// Admission is OPT-IN (`--suite-admission`): the default gate answer stays a host-capacity read, so two
// suites running concurrently — the normal 2-slot regime — cannot make an unrelated test's GO flake.
//
// Run:
//   scripts/test.sh plugin/test/resource-gate-suite-admission.test.mjs
//   node --test plugin/test/resource-gate-suite-admission.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

import { suiteLockSlotResolution } from "../scripts/suite-lock-slots.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const GATE = path.join(REPO_ROOT, "plugin", "scripts", "resource-gate.sh");
const SLOT_LIB = path.join(REPO_ROOT, "plugin", "scripts", "suite-slot-lib.sh");

function makeTmp(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), `rg-adm-${prefix}-`)); }
function cleanup(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* best-effort */ } }

/** Deterministic HOST-CAPACITY readings so the file's subject is the SLOT admission, never the host's
 *  momentary load: plenty of memory, no load-overload window, 16 cores, no throttle-able test procs,
 *  and no host-share declaration (a nonexistent seam path = the conservative branch, no ceiling). */
function gateEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ["QUAY_MAX_CONCURRENT_SUITES", "RESOURCE_GATE_CONCURRENT_SUITES", "QUAY_SUITE_OWN_SLOT", "QUAY_MAX_OVERSUBSCRIPTION", "QUAY_TEST_SUITE_DRIVER_HOLDS_SLOT", "FULL_SUITE_LOCK_FILE"]) delete env[k];
  return {
    ...env,
    RESOURCE_GATE_TEST_CPU_AVG10: "1",
    RESOURCE_GATE_TEST_MEM_AVAIL_MB: "99999",
    RESOURCE_GATE_TEST_LOAD_OVERRIDE: "0",
    RESOURCE_GATE_TEST_NPROC: "16",
    RESOURCE_GATE_TEST_NODE_PROCS: "0",
    QUAY_HOST_SHARE_FILE: path.join(os.tmpdir(), "rg-admission-no-host-share.yml"),
    ...extra,
  };
}

/** Run the REAL gate; parse its first stdout line as the JSON document. `json === null` means the gate
 *  did not emit a parseable document — a NOT-EVALUATED that must never be read as green. */
function runGate(args, extraEnv) {
  const r = spawnSync("bash", [GATE, ...args], { encoding: "utf8", timeout: 60000, env: gateEnv(extraEnv) });
  const stdout = String(r.stdout ?? "");
  let json = null;
  try { json = JSON.parse(stdout.trim().split("\n")[0]); } catch { json = null; }
  return { status: r.status, stdout, stderr: String(r.stderr ?? ""), json };
}

/** The bash canonical's reading, for the cross-consumer comparison. */
function bashResolution(base) {
  const r = spawnSync("bash", ["-c", `source "${SLOT_LIB}"; suite_slot_resolution "$1"`, "bash", base], {
    encoding: "utf8", env: gateEnv(),
  });
  assert.equal(r.status, 0, `suite_slot_resolution failed: ${r.stderr}`);
  const m = r.stdout.trim().match(/^S=(\d+) source=(\w+) base=(.*)$/);
  assert.ok(m, `unexpected suite_slot_resolution line: ${r.stdout}`);
  return { count: Number(m[1]), source: m[2], base: m[3] };
}

/** The TS canonical's reading with the AMBIENT knob/seam neutralized — the test process itself runs
 *  with the production `QUAY_MAX_CONCURRENT_SUITES` set (the suite's env), and an ambient knob would
 *  shadow the `.concurrency` file the assertions are about. */
function tsResolution(base) {
  const saved = new Map(["QUAY_MAX_CONCURRENT_SUITES", "RESOURCE_GATE_CONCURRENT_SUITES"].map((n) => [n, process.env[n]]));
  for (const n of saved.keys()) delete process.env[n];
  try { return suiteLockSlotResolution(base); } finally {
    for (const [n, v] of saved) { if (v === undefined) delete process.env[n]; else process.env[n] = v; }
  }
}

/** A hermetic lock base carrying `S` in its `.concurrency` file. */
function baseWithS(tmp, s) {
  const base = path.join(tmp, "full-suite.lock");
  if (s === null) fs.rmSync(`${base}.concurrency`, { force: true });
  else fs.writeFileSync(`${base}.concurrency`, `${s}\n`, "utf8");
  return base;
}

/** Spawn a REAL external slot holder (`flock <slot> -c sleep N`) — detached so cleanup reaps the group. */
function holdSlot(slotPath, seconds = 30) {
  const child = spawn("flock", [slotPath, "-c", `sleep ${seconds}`], { stdio: "ignore", detached: true });
  child.unref();
  return child;
}

function killHolder(child) {
  try { process.kill(-child.pid, "SIGKILL"); } catch { /* group already gone */ }
  try { child.kill("SIGKILL"); } catch { /* already gone */ }
}

/** Wait until the slot is observably HELD (probe with a fresh flock fd) — never a fixed sleep. */
async function waitHeld(slotPath, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const r = spawnSync("flock", ["-n", slotPath, "true"], { stdio: "ignore" });
    if (r.status !== 0) return true;
    await new Promise((res) => setTimeout(res, 25));
  }
  return false;
}

test("AC1 (gate half) — the gate's suite_slots reading carries the SAME S and SOURCE as bash + TS at the SAME base", () => {
  const tmp = makeTmp("reading");
  const base = baseWithS(tmp, 2);
  const env = { FULL_SUITE_LOCK_FILE: base, QUAY_MAX_CONCURRENT_SUITES: "1" }; // stale knob: the file wins
  const gate = runGate(["--json"], env);
  assert.equal(gate.status, 0, `report mode exits 0; got ${gate.status}: ${gate.stderr}`);
  assert.ok(gate.json, "the gate must emit one JSON document");
  assert.ok(gate.json.suite_slots, "the gate must carry the suite_slots reading");
  const bash = bashResolution(base);
  const ts = tsResolution(base);
  assert.deepEqual(
    { count: Number(gate.json.suite_slots.S), source: gate.json.suite_slots.source },
    { count: 2, source: "file" },
    `the gate reads S=2 FROM THE FILE (a stale knob=1 must not win); got ${JSON.stringify(gate.json.suite_slots)}`,
  );
  assert.deepEqual({ count: bash.count, source: bash.source }, { count: 2, source: "file" }, "the bash canonical agrees");
  assert.deepEqual({ count: ts.count, source: ts.source }, { count: 2, source: "file" }, "the TS canonical agrees");
  assert.equal(fs.realpathSync(path.dirname(gate.json.suite_slots.base)), fs.realpathSync(path.dirname(base)), "the gate reads the shared base");
  assert.equal(gate.json.suite_admission, 0, "the reading is present WITHOUT the admission flag");
  cleanup(tmp);
});

test("AC4 — with S=2 the gate ADMITS the two allowed suites and REFUSES an injected third (both slots taken)", async () => {
  const tmp = makeTmp("admit");
  const base = baseWithS(tmp, 2);
  const env = { FULL_SUITE_LOCK_FILE: base };
  const holders = [];
  try {
    // 0 held ⇒ GO (the first of the two allowed suites is admitted).
    let g = runGate(["--for", "full-suite", "--suite-admission", "--json"], env);
    assert.equal(g.status, 0, `0 held ⇒ GO (exit 0); got ${g.status}: ${g.stdout}`);
    assert.equal(g.json.verdict, "GO");
    assert.deepEqual([Number(g.json.suite_slots.S), g.json.suite_slots.held, g.json.suite_slots.free], [2, 0, 2]);

    // 1 held ⇒ GO (the second allowed suite is admitted).
    holders.push(holdSlot(`${base}.0`));
    assert.ok(await waitHeld(`${base}.0`), "the first holder's slot must be observably held");
    g = runGate(["--for", "full-suite", "--suite-admission", "--json"], env);
    assert.equal(g.status, 0, `1 held of S=2 ⇒ GO; got ${g.status}: ${g.stdout}`);
    assert.equal(g.json.verdict, "GO");
    assert.deepEqual([g.json.suite_slots.held, g.json.suite_slots.free], [1, 1]);

    // 2 held ⇒ WAIT (the injected (S+1)-th suite is over budget and must be REFUSED).
    holders.push(holdSlot(`${base}.1`));
    assert.ok(await waitHeld(`${base}.1`), "the second holder's slot must be observably held");
    g = runGate(["--for", "full-suite", "--suite-admission", "--json"], env);
    assert.notEqual(g.status, 0, `2 held of S=2 ⇒ WAIT (exit non-zero); got ${g.status}: ${g.stdout}`);
    assert.equal(g.json.verdict, "WAIT");
    assert.equal(g.json.classification, "suite-slots-exhausted", "the refusal names the slot budget, not a host-capacity reason");
    assert.deepEqual([g.json.suite_slots.held, g.json.suite_slots.free], [2, 0]);

    // The SAME state WITHOUT the flag stays a host-capacity read (the opt-in surface is honest: the
    // admission sentence did not leak into every caller).
    const noFlag = runGate(["--for", "full-suite", "--json"], env);
    assert.equal(noFlag.status, 0, `without --suite-admission the gate stays GO on an idle host; got ${noFlag.status}`);
    assert.equal(noFlag.json.suite_slots.verdict, "WAIT", "the READING still reports the exhausted budget");
  } finally {
    for (const h of holders) killHolder(h);
    cleanup(tmp);
  }
});

test("AC4b — the caller's OWN slot is EXCLUDED: own=1 + one other held of S=2 ⇒ GO (a suite never refuses itself)", async () => {
  const tmp = makeTmp("own");
  const base = baseWithS(tmp, 2);
  const other = holdSlot(`${base}.1`);
  try {
    assert.ok(await waitHeld(`${base}.1`), "the OTHER suite's slot must be observably held");
    // The wrapper acquires `.0` on an fd it does NOT close, then execs the gate — the gate inherits the
    // held fd and must count it as `own` (the same shape as scripts/test.sh's gate call after
    // full_suite_lock_acquire).
    const wrapper = path.join(tmp, "own-slot-wrapper.sh");
    fs.writeFileSync(wrapper, [
      "#!/usr/bin/env bash",
      'exec {fd}>"$SLOT"',
      'flock -n "$fd" || { echo "own slot unavailable" >&2; exit 9; }',
      'exec bash "$GATE" --for full-suite --suite-admission --json',
    ].join("\n") + "\n", "utf8");
    const r = spawnSync("bash", [wrapper], {
      encoding: "utf8", timeout: 60000,
      env: gateEnv({ FULL_SUITE_LOCK_FILE: base, SLOT: `${base}.0`, GATE }),
    });
    let json = null;
    try { json = JSON.parse(String(r.stdout ?? "").trim()); } catch { json = null; }
    assert.ok(json, `the wrapper must produce a JSON verdict; stderr: ${r.stderr}`);
    assert.equal(r.status, 0, `own slot + 1 other of S=2 ⇒ GO; got ${r.status}: ${r.stdout}`);
    assert.equal(json.verdict, "GO");
    assert.deepEqual([json.suite_slots.held, json.suite_slots.own], [1, 1], "the caller's inherited slot is counted as OWN, not as another suite");
  } finally {
    killHolder(other);
    cleanup(tmp);
  }
});

test("AC4c — an ANCESTOR-held slot is OWN even when the fd cannot reach the gate (production chain: holder bash → node → test.sh → gate)", async () => {
  const tmp = makeTmp("chain");
  const base = baseWithS(tmp, 1); // S=1: the caller's own slot IS the only slot ⇒ own vs held decides GO/WAIT
  // node in the middle: `exec`s the holder's fd, but its spawn CLOSES every non-stdio fd for the bash
  // it launches ⇒ the fd is present ONLY in the node ancestor, never in the gate or its direct parent.
  const mid = path.join(tmp, "mid.js");
  fs.writeFileSync(mid, [
    'const { spawnSync } = require("node:child_process");',
    'const r = spawnSync("bash", [process.env.DEEP_GATE], { encoding: "utf8" });',
    'process.stdout.write(r.stdout || "");',
    'process.stderr.write(r.stderr || "");',
    'process.exit(r.status === null ? 1 : r.status);',
  ].join("\n") + "\n", "utf8");
  // stand-in for scripts/test.sh: the gate is a CHILD (exec would collapse a level and hide the fault)
  const deepGate = path.join(tmp, "deep-gate.sh");
  fs.writeFileSync(deepGate, '#!/usr/bin/env bash\nset -uo pipefail\nbash "$GATE" --for full-suite --suite-admission --json\n', "utf8");
  // stand-in for suite-driver's slot holder: acquire `.0`, then `exec` node (fd survives the exec).
  // `set -u` makes a mis-wired BASE a LOUD failure (a `${BASE}.0` with BASE unset would otherwise open a
  // stray `.0` in the cwd and the arm would silently test nothing).
  const holder = path.join(tmp, "holder.sh");
  fs.writeFileSync(holder, [
    "#!/usr/bin/env bash",
    "set -uo pipefail",
    'source "$SLOT_LIB" || exit 8',
    'exec {fd}>"${BASE:?BASE must name the hermetic lock base}.0" || exit 8',
    'flock -n "$fd" || exit 9',
    'exec node "$MID"',
  ].join("\n") + "\n", "utf8");
  const chainEnv = () => gateEnv({ FULL_SUITE_LOCK_FILE: base, BASE: base, GATE, SLOT_LIB, MID: mid, DEEP_GATE: deepGate });
  const read = (r, label) => {
    let json = null;
    try { json = JSON.parse(String(r.stdout ?? "").trim().split("\n")[0]); } catch { json = null; }
    assert.ok(json, `${label}: the chain must produce a JSON verdict; stderr: ${r.stderr}`);
    return { status: r.status, json };
  };
  let foreign = null;
  try {
    // 1) THE 2026-12-14 FAN-IN STATE: the caller's chain holds the only slot of S=1.
    const ownRun = read(spawnSync("bash", [holder], { encoding: "utf8", timeout: 60000, env: chainEnv() }), "ancestor-held");
    assert.equal(ownRun.status, 0, `the caller's own slot ⇒ GO (exit 0); got ${ownRun.status}: ${JSON.stringify(ownRun.json)}`);
    assert.equal(ownRun.json.verdict, "GO", `an ancestor-held slot is the caller's OWN, not another suite: ${JSON.stringify(ownRun.json.suite_slots)}`);
    assert.deepEqual(
      [ownRun.json.suite_slots.held, ownRun.json.suite_slots.own, ownRun.json.suite_slots.free], [0, 1, 0],
      `S=1, own slot ⇒ held=0 own=1 free=0 (own=0 here is the defect that produced WAIT and 0/1160 files)`,
    );

    // 2) NEGATIVE CONTROL — the SAME chain depth, the SAME single slot, but held by an UNRELATED
    //    process: the ancestor walk must not launder somebody else's slot into `own`.
    foreign = holdSlot(`${base}.0`);
    assert.ok(await waitHeld(`${base}.0`), "the foreign holder's slot must be observably held");
    const foreignRun = read(spawnSync("node", [mid], { encoding: "utf8", timeout: 60000, env: chainEnv() }), "foreign-holder");
    assert.notEqual(foreignRun.status, 0, `a foreign holder of the only slot ⇒ WAIT (exit non-zero); got ${foreignRun.status}`);
    assert.equal(foreignRun.json.verdict, "WAIT");
    assert.deepEqual(
      [foreignRun.json.suite_slots.held, foreignRun.json.suite_slots.own, foreignRun.json.suite_slots.free], [1, 0, 0],
      "the unrelated holder is counted as HELD, never as own",
    );
    killHolder(foreign);
    foreign = null;

    // 3) An idle base: the same chain, no holder ⇒ free=1 ⇒ GO (the probe never fabricates a holder).
    const idleRun = read(spawnSync("node", [mid], { encoding: "utf8", timeout: 60000, env: chainEnv() }), "idle");
    assert.equal(idleRun.status, 0, `idle base ⇒ GO; got ${idleRun.status}`);
    assert.deepEqual([idleRun.json.suite_slots.held, idleRun.json.suite_slots.own, idleRun.json.suite_slots.free], [0, 0, 1]);
  } finally {
    if (foreign) killHolder(foreign);
    cleanup(tmp);
  }
});

test("AC5 (gate half) — S=1 refuses a caller holding no slot; zero / invalid config resolves to the S=1 default on gate + bash + TS", async () => {
  const tmp = makeTmp("s1");
  const base = baseWithS(tmp, 1);
  const holder = holdSlot(`${base}.0`);
  try {
    assert.ok(await waitHeld(`${base}.0`), "the S=1 suite's slot must be observably held");
    const g = runGate(["--for", "full-suite", "--suite-admission", "--json"], { FULL_SUITE_LOCK_FILE: base });
    assert.notEqual(g.status, 0, `S=1 with the single slot held ⇒ WAIT; got ${g.status}: ${g.stdout}`);
    assert.deepEqual([Number(g.json.suite_slots.S), Number(g.json.suite_slots.held), Number(g.json.suite_slots.free)], [1, 1, 0], "S=1 ⇒ one slot, zero free");
    assert.equal(g.json.verdict, "WAIT");
  } finally {
    killHolder(holder);
  }
  // Zero / invalid `.concurrency`: the gate, the bash canonical and the TS canonical all read the S=1
  // DEFAULT (three identical readings — the AC's negative control). Zero must not clamp in place.
  try {
    for (const bad of ["0", "abc"]) {
      baseWithS(tmp, bad);
      const g = runGate(["--json"], { FULL_SUITE_LOCK_FILE: base });
      assert.equal(g.status, 0, `report mode exits 0 for a ${bad} config; got ${g.status}: ${g.stderr}`);
      assert.deepEqual([Number(g.json.suite_slots.S), g.json.suite_slots.source], [1, "default"], `gate: file '${bad}' ⇒ the S=1 default (source=default)`);
      assert.deepEqual({ count: bashResolution(base).count, source: bashResolution(base).source }, { count: 1, source: "default" }, `bash: file '${bad}' ⇒ the S=1 default`);
      assert.deepEqual({ count: tsResolution(base).count, source: tsResolution(base).source }, { count: 1, source: "default" }, `TS: file '${bad}' ⇒ the S=1 default`);
    }
  } finally {
    cleanup(tmp);
  }
});

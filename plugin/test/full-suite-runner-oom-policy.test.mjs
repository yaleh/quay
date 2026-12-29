// @test-group lowconc
// @load-sensitive child-spawn
// @load-sensitive-entry 2026-10-10 child-spawn (spawns a real systemd-run scope + a real full-suite-runner.ts + a python memory hog; under suite load the scope/spawn is start-delayed ⇒ classify load-sensitive, isolate-rerun)
//
// full-suite-runner-oom-policy.test.mjs — gap-full-suite-scope-oom-policy-stops-whole-suite-unattributable.
//
// The defect: the suite cgroup scope passed only MemoryMax/CPUQuota/TasksMax — NO `OOMPolicy`. systemd's
// DEFAULT scope OOMPolicy is `stop`: ONE OOM-killed process TERMs the WHOLE scope, so test.sh's abort trap
// prints "terminated by an external signal" and every remaining test is cancelled with NO failing file
// (the 2026-10-10 claudecodeui phenomenon: 16 occurrences in 136 suite scopes, every one `Result=oom-kill`
// in journalctl). The fix (this task): `OOMPolicy=continue` on the suite scope + a per-run cgroup
// memory/OOM evidence file + worker-driver attribution.
//
// This file covers: AC1 (argv carries OOMPolicy; probe/real share the property source), AC3 (evidence
// content + per-run file), AC2 (REAL cgroup negative control through the runner), AC5 (the falsification
// controls: dropping OOMPolicy ⇒ the scope TERMs; single-slot evidence ⇒ overwrite).
import { test } from "node:test";
import { FIXTURE_SUITE_SILENCE_MS } from "./helpers/fixture-silence-budget.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

import { runRunner, waitExit, fakeSuite, readState, lastRoundRecord } from "./helpers/full-suite-runner-harness.mjs";

import {
  buildSystemdRunArgv,
  DEFAULT_SYSTEMD_RUN_LIMITS,
  systemdRunAvailable,
  parseSystemdBytesToBytes,
  readCgroupMemoryEvents,
  readCgroupMemoryPeak,
  startSuiteMemorySampler,
} from "../scripts/full-suite-runner.ts";
import { scopeProbeArgv, SCOPE_PROPERTY_ARGS } from "../../packages/quay/src/systemd-scope.ts";
import {
  createLinuxCgroupV2Adapter,
  ok,
  scopeHandleFromDir,
  unavailable,
  SUITE_SCOPE_UNIT_ENV,
} from "../scripts/host-resource-adapter.ts";

// ── deliberate-OOM fixtures: NAMED scopes + machine-readable markers (gap-oom-fixture-unit-naming-and-classifier)
// An OOM this suite CAUSES ON PURPOSE used to run in an auto-named `run-uXXXX.scope`, so `journalctl -k`
// showed it with exactly the shape of a real runaway (2026-12-11: ~2730 OOM kills in 7 days, one real).
// The kernel records the scope name in `oom_memcg=`; `plugin/scripts/oom-classify.ts` reads that field
// to split expected-control from incident. The marker is the second, INDEPENDENT carrier (the test's own
// stdout), so 「the fixture ran」 is not self-certified by the same artifact it is measured with.
import { NEGCTL_OOM_UNIT_PREFIX } from "../scripts/oom-classify.ts";

/** Deliberate OOMs this file performs: AC5(a) with + without OOMPolicy (two scopes), AC2's runner
 *  round. The closing test pins the marker count to this number. */
const EXPECTED_OOM_FIXTURE_MARKERS = 3;
const OOM_FIXTURE_MARKERS = [];

/** Print the marker and record what the fixture ACTUALLY passed down — `argv` for a direct spawn,
 *  `env` for the runner round (whose scope argv is built inside the child). */
function emitOomFixtureMarker(marker) {
  OOM_FIXTURE_MARKERS.push(marker);
  console.log(`[quay-oom-fixture] unit=${marker.unit} limit=${marker.limit} expect=oom_kill`);
}

/** Insert `--unit=<unit>` into an argv built by `buildSystemdRunArgv` WITHOUT re-spelling the builder:
 *  the insertion point is derived from the builder's own `--scope` token (position, ⛔ a magic index). */
function withUnit(argv, unit) {
  const i = argv.indexOf("--scope");
  if (i < 0) throw new Error(`not a systemd-run --scope argv: ${JSON.stringify(argv)}`);
  return [...argv.slice(0, i + 1), `--unit=${unit}`, ...argv.slice(i + 1)];
}


/** The sampler's LINEAR cgroup-dir scope provider (the pre-adapter test shape, now expressed through
 *  the adapter's contract): a directory IS a scope handle for the linux-cgroup-v2 adapter. */
const linuxDirScope = (dir) => () => ok(scopeHandleFromDir(dir));
const LINUX = createLinuxCgroupV2Adapter();

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────

/** The `-p <assign>` VALUES in an argv (the property assignments, ⛔ not the flags). */
function propertyPairs(argv) {
  const out = [];
  for (let i = 0; i < argv.length - 1; i++) if (argv[i] === "-p") out.push(argv[i + 1]);
  return out;
}

/** Drop a `-p <assign>` pair (by assignment value) from an argv — the mutation control's argv surgery. */
function withoutProperty(argv, value) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "-p" && argv[i + 1] === value) { i++; continue; }
    out.push(argv[i]);
  }
  return out;
}

/** Spawn an argv, collect stdout/stderr, resolve on exit (code + signal). */
function spawnCmd(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(args[0], args.slice(1), { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal, out, err }));
  });
}

/** A fake suite that spawns a memory hog + a surviving sibling. The hog over-allocates past the 300M
 *  scope cap and is OOM-killed; the sibling touches `siblingMarker` after 4s. `expectSurvive` chooses
 *  whether the suite blocks on the sibling (a live scope) or exits immediately after the hog dies. */
function oomSuiteScript(siblingMarker) {
  return [
    "set -u",
    `python3 -c "bufs=[]"$'\\n'"for i in range(2000): bufs.append(bytearray(1024*1024))" &`,
    "HOG=$!",
    `( sleep 4; touch ${JSON.stringify(siblingMarker)} ) &`,
    "SIB=$!",
    "wait $HOG",
    'echo "HOG_RC=$?"',
    "wait $SIB",
    "echo '# tests 1'",
    "echo '# pass 0'",
    "echo '# fail 1'",
    "echo '# cancelled 0'",
    "exit 1",
  ].join("\n");
}

// ── AC1: the suite scope argv carries OOMPolicy=continue; probe + real call share the property source ──

test("AC1 unit — buildSystemdRunArgv sets OOMPolicy=continue and the availability probe exercises the SAME property list", () => {
  const argv = buildSystemdRunArgv("bash scripts/test.sh", DEFAULT_SYSTEMD_RUN_LIMITS);
  assert.ok(
    argv.includes("OOMPolicy=continue"),
    "the suite scope MUST set OOMPolicy=continue — else systemd's default scope policy (stop) TERMs the whole suite when one process is OOM-killed",
  );
  // 硬规则 2: pair the membership reading with a KNOWN-POSITIVE of the SAME predicate on the shared list.
  assert.ok(SCOPE_PROPERTY_ARGS.includes("OOMPolicy=continue"), "the shared property list really does carry the property (the predicate is not vacuous)");

  // 同源 (AC1's second half): every property the PROBE exercises must also be carried by the REAL argv —
  // so 「probe green」 structurally implies the real `systemd-run` accepts them. Change the list in ONE
  // place and both move together.
  const probeProps = propertyPairs(scopeProbeArgv());
  const realProps = propertyPairs(buildSystemdRunArgv("true", { memoryMax: "", cpuQuota: "", tasksMax: "", memorySwapMax: "" }));
  assert.ok(probeProps.length > 0, "the probe carries at least one property");
  for (const p of probeProps) {
    assert.ok(
      realProps.includes(p),
      `the probe property ${JSON.stringify(p)} must also be on the real suite scope argv — else a green probe does not imply the real call succeeds`,
    );
  }
  // the availability probe is a REAL transient scope of the same shape (binary + --scope).
  assert.equal(scopeProbeArgv()[0], "systemd-run");
  assert.ok(scopeProbeArgv().includes("--scope"));
});

test("AC1 unit — MemorySwapMax flows through only when explicitly set (⛔ no new default property)", () => {
  assert.ok(!buildSystemdRunArgv("true", DEFAULT_SYSTEMD_RUN_LIMITS).includes("MemorySwapMax="), "the default argv adds NO MemorySwapMax");
  const swapless = buildSystemdRunArgv("true", { memoryMax: "300M", cpuQuota: "", tasksMax: "", memorySwapMax: "0" });
  assert.ok(swapless.includes("MemorySwapMax=0"), "an explicit MemorySwapMax is passed");
});

// ── AC3: the per-run evidence file's content + two runs never overwrite ───────────────────────────────

test("AC3 unit — the per-run evidence file carries peakBytes/memoryMaxBytes/oomKill/phase/runId, and two runs get two files", async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-ev-"));
  const cgroupDir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-cg-"));
  try {
    fs.writeFileSync(path.join(cgroupDir, "memory.peak"), `${321 * 1024 * 1024}\n`);
    fs.writeFileSync(path.join(cgroupDir, "memory.events"), "low 0\nhigh 4\nmax 0\noom 3\noom_kill 2\n");
    // The process-tree dimension of the adapter contract (read through the SAME adapter as the
    // counters, ⛔ not a second inline reader).
    fs.writeFileSync(path.join(cgroupDir, "cgroup.procs"), "4242\n4243\n");

    // (a) the parsers read the REAL cgroup v2 shapes.
    assert.equal(readCgroupMemoryPeak(cgroupDir), 321 * 1024 * 1024);
    assert.deepEqual(readCgroupMemoryEvents(cgroupDir), { oom: 3, oomKill: 2 });
    // 硬规则 6: a missing file is null (缺值), never a fabricated 0.
    assert.equal(readCgroupMemoryEvents(path.join(cgroupDir, "nope")), null);
    assert.equal(readCgroupMemoryPeak(path.join(cgroupDir, "nope")), null);
    assert.equal(parseSystemdBytesToBytes("300M"), 300 * 1024 * 1024);

    // (b) the sampler lands one file per runId, carrying the required keys. The OOM is introduced AFTER
    //     the sampler's first reading so `phase` is latched on the 0→>0 edge (the phase it happened in).
    let phaseNow = "static";
    let oomKillNow = 0;
    const writeEvents = () => fs.writeFileSync(path.join(cgroupDir, "memory.events"), `low 0\nhigh 0\nmax 0\noom ${oomKillNow > 0 ? 1 : 0}\noom_kill ${oomKillNow}\n`);
    writeEvents();
    const sampler = startSuiteMemorySampler({
      adapter: LINUX,
      scopeProvider: linuxDirScope(cgroupDir),
      stateDir,
      runId: "run-one",
      memoryMaxBytes: 314572800,
      phaseProvider: () => phaseNow,
      intervalMs: 20,
    });
    phaseNow = "main";
    oomKillNow = 2;
    writeEvents();
    await new Promise((r) => setTimeout(r, 80)); // let one interval sample observe the OOM
    const ev1 = sampler.stop();
    assert.equal(ev1.runId, "run-one");
    assert.equal(ev1.peakBytes, 321 * 1024 * 1024, "peakBytes is the memory.peak high-water mark");
    assert.equal(ev1.memoryMaxBytes, 314572800, "memoryMaxBytes is the scope limit in bytes");
    assert.equal(ev1.oomKill, 2, "oomKill is the memory.events oom_kill counter");
    assert.equal(ev1.phase, "main", "phase = the phase the OOM first became visible in (latched on the 0→>0 edge, not the start phase)");
    const f1 = path.join(stateDir, "suite-memory-evidence-run-one.json");
    assert.ok(fs.existsSync(f1), "the evidence lands at <stateDir>/suite-memory-evidence-<runId>.json");
    // Every key is either a required field, `telemetry`
    // (gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC9 — the
    // independent 「这一维评估过没有」 value; `ok` here because both memory.events and memory.peak read),
    // or one the adapter DID produce on this host (adapter / memory / processTreePids are present
    // because the readings were readable — a host where they are not would omit them, ⛔ never
    // zero-fill them).
    //
    // gap-suite-memory-telemetry-anon-file-shmem-swap-psi-concurrency-process-tree-unknown-not-zero
    // widened this closure by exactly two keys, and they are NOT optional-by-luck: `memoryTelemetry`
    // (the per-sample aggregates: stat max / at-peak / at-first-oom, swap, PSI, event deltas) and
    // `processTreeAccounting` (the scope's process count + RSS, split planned vs descendant) are
    // produced whenever a scope was readable — which is exactly this fixture. `concurrency` is absent
    // HERE and present on a real ROUND: it is computed from the round's own per-file intervals and
    // phase windows, neither of which exists at the sampler's stop() (see the runner's augment path).
    // gap-suite-oom-events-local-vs-hierarchical widened the closure by exactly four keys: the local
    // count (`localOomKill` — the verdict input, same value as `oomKill`), the descendant share
    // (`oomKillDescendants`, report-only) and the two 「where did the own-kill reading come from」
    // fields. This fixture has NO `memory.events.local` ⇒ the honest answer is the LABELLED
    // hierarchical fallback (⛔ never presented as this cgroup's own kills).
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(f1, "utf8"))).sort(), [
      "adapter", "capturedAt", "localEventsReason", "localEventsSource", "localOomKill", "memory",
      "memoryMaxBytes", "memoryTelemetry", "oom", "oomKill", "oomKillDescendants", "peakBytes", "phase",
      "processTreeAccounting", "processTreePids", "runId", "samples", "scopeUnit", "telemetry",
    ]);
    // The split is real and LABELLED (硬规则 3b): `oomKill`/`localOomKill` carry the hierarchical value
    // because `.local` is absent, and `oomKillDescendants` is UNKNOWN (⛔ not 0 — it would read as
    // 「measured: no descendant OOM happened」).
    const splitOnDisk = JSON.parse(fs.readFileSync(f1, "utf8"));
    assert.equal(splitOnDisk.localOomKill, 2, "the verdict-facing field carries the own-kill reading");
    assert.equal(splitOnDisk.oomKill, splitOnDisk.localOomKill, "the two names agree on the same reading");
    assert.equal(splitOnDisk.oomKillDescendants, "unknown", "no .local ⇒ the descendant share is UNKNOWN, ⛔ not 0");
    assert.equal(splitOnDisk.localEventsSource, "hierarchical-fallback", "the fallback is LABELLED, not silently presented as local");
    assert.match(splitOnDisk.localEventsReason ?? "", /local-events-unavailable:hierarchical/);
    // …and the two widened blocks keep the same three-valued contract as every other field: this
    // fixture's scope carries `memory.peak` / `memory.events` / `cgroup.procs` and NOTHING else, so
    // the stat/PSI/swap aggregates must be `null` + a NAMED reason (⛔ never 0), while the counters it
    // CAN read are filled. That is the property the closure above exists to protect.
    const ev1OnDisk = JSON.parse(fs.readFileSync(f1, "utf8"));
    assert.equal(ev1OnDisk.memoryTelemetry.statMax, null, "no memory.stat in this scope ⇒ null, ⛔ not a zeroed block");
    assert.match(ev1OnDisk.memoryTelemetry.unavailable["memory.stat"] ?? "", /memory\.stat is not readable/);
    assert.equal(ev1OnDisk.memoryTelemetry.psi, null, "no memory.pressure ⇒ null block");
    assert.match(ev1OnDisk.memoryTelemetry.unavailable["memory.pressure"] ?? "", /memory\.pressure is not readable/);
    assert.equal(ev1OnDisk.memoryTelemetry.swapPeakBytes, null, "no memory.swap.peak ⇒ null, ⛔ not 0");
    assert.equal(ev1OnDisk.memoryTelemetry.eventsDelta.oomKill, 2, "the one counter this scope DOES report is a real delta (0 → 2)");
    assert.equal(ev1OnDisk.memoryTelemetry.eventsDelta.high, 0, "memory.events carries `high 0` at first read and at last ⇒ a real 0 delta (⛔ distinct from `null`)");
    assert.equal(ev1OnDisk.processTreeAccounting.maxProcesses, 2, "cgroup.procs listed 4242 + 4243");
    // The two fixture pids are almost certainly not alive on this host, so /proc/<pid>/status was gone
    // for both ⇒ NO readable RSS ⇒ `null` + the count of unreadable ones named in the reason (⛔ the
    // summed RSS is never invented as 0). If a host DOES have a live pid there, the honest reading is a
    // positive number and no reason — asserted as the alternative rather than assumed away.
    if (ev1OnDisk.processTreeAccounting.maxRssBytes === null) {
      assert.match(ev1OnDisk.processTreeAccounting.unavailable ?? "", /had no readable \/proc\/<pid>\/status/);
    } else {
      assert.ok(ev1OnDisk.processTreeAccounting.maxRssBytes > 0, "a live pid ⇒ a real RSS, never 0");
    }

    // (c) a SECOND run with a different runId ⇒ a SECOND file; the first is untouched (⛔ not a single slot).
    startSuiteMemorySampler({
      adapter: LINUX,
      scopeProvider: linuxDirScope(cgroupDir),
      stateDir,
      runId: "run-two",
      memoryMaxBytes: null,
      phaseProvider: () => "serial",
      intervalMs: 20,
    }).stop();
    const files = fs.readdirSync(stateDir).filter((f) => f.startsWith("suite-memory-evidence-")).sort();
    assert.deepEqual(files, ["suite-memory-evidence-run-one.json", "suite-memory-evidence-run-two.json"], "two consecutive runs ⇒ two files, no overwrite");

    // (d) an unreadable scope ⇒ samples:0 and every counter is `"unknown"` (an INERT reading, ⛔ not a
    //     fabricated 0). 硬规则 3b/6 + AC2 of
    //     gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls: `0` is a
    //     MEASUREMENT (「no OOM occurred」) and a scope that was never read is not entitled to make it.
    const inert = startSuiteMemorySampler({
      adapter: LINUX,
      scopeProvider: () => unavailable("no scope: the transient unit was never resolved"),
      stateDir,
      runId: "run-inert",
      memoryMaxBytes: null,
      phaseProvider: () => "main",
      intervalMs: 20,
    }).stop();
    assert.equal(inert.samples, 0);
    // gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files AC9 — 「读不到」
    // 从 `null`/`0` 改成**具名的 `"unknown"`**：0 会被读成「读到且无 OOM」，null 会被读成「这个桶不重要」。
    // 两个都不是「本维度评估过没有」的答案（硬规则 3b）。
    assert.equal(inert.peakBytes, "unknown", "no cgroup ⇒ peakBytes is `unknown` (⛔ 不是 0，也不是 null)");
    assert.equal(inert.oomKill, "unknown", "no cgroup ⇒ oomKill is `unknown` (⛔ 不是 0)");
    assert.equal(inert.oom, "unknown", "no cgroup ⇒ oom is `unknown` (⛔ 不是 0)");
    assert.equal(inert.telemetry, "unknown", "…and the dimension itself is marked not-evaluated");
    // gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls AC2 — 「读不到」还必须是
    // **具名**的：同一个 `unknown` 有两个完全不同的成因（这台宿主没有资源面 vs. 有面但这次读不到资源），
    // 证据里没有 reason 就只能靠猜（硬规则 3b）。
    assert.match(inert.adapter.reason ?? "", /never resolved/, "the evidence names WHY the reading is unknown");
    assert.equal(inert.adapter.kind, "linux-cgroup-v2");
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(cgroupDir, { recursive: true, force: true });
  }
});

// ── AC5(a): the falsification control — dropping OOMPolicy makes ONE OOM TERM the whole scope ─────────

test(
  "AC5 negative control — WITHOUT OOMPolicy=continue the whole scope is TERM'd; WITH it the sibling survives (real cgroup)",
  // An independent NOT-EVALUATED value: a host where the probe cannot run reports a skip, never a silent pass.
  { skip: systemdRunAvailable() ? false : "not-evaluated: systemd-run --user --scope (+OOMPolicy) not usable on this host — the OOM reading was not taken" },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-neg-"));
    try {
      const withMark = path.join(dir, "sibling-with");
      const withoutMark = path.join(dir, "sibling-without");

      const withScript = path.join(dir, "suite-with.sh");
      fs.writeFileSync(withScript, "#!/usr/bin/env bash\n" + oomSuiteScript(withMark) + "\n", { mode: 0o755 });
      const withoutScript = path.join(dir, "suite-without.sh");
      fs.writeFileSync(withoutScript, "#!/usr/bin/env bash\n" + oomSuiteScript(withoutMark) + "\n", { mode: 0o755 });

      const base = buildSystemdRunArgv(`bash ${withScript}`, { memoryMax: "300M", cpuQuota: "", tasksMax: "", memorySwapMax: "0" });
      // gap-oom-fixture-unit-naming-and-classifier — BOTH deliberate OOM scopes are named (they kill
      // differently: one continues after the kill, one is TERM'd by the default OOMPolicy). Two
      // distinct names ⇒ two distinct kernel records the classifier can attribute to controls.
      const tag = `${Date.now()}-${process.pid}`;
      const withUnitName = `${NEGCTL_OOM_UNIT_PREFIX}policy-negctl-with-${tag}.scope`;
      const withoutUnitName = `${NEGCTL_OOM_UNIT_PREFIX}policy-negctl-without-${tag}.scope`;
      const withContinue = withUnit(base, withUnitName);
      const withoutContinue = withUnit(withoutProperty(base, "OOMPolicy=continue"), withoutUnitName);
      // the mutation is EXACTLY the property under test — nothing else moved.
      assert.equal(withContinue.includes("OOMPolicy=continue"), true);
      assert.equal(withoutContinue.includes("OOMPolicy=continue"), false, "the negative control's argv really dropped the property");
      assert.notEqual(withUnitName, withoutUnitName, "the two OOM controls cannot share a unit (systemd refuses a duplicate name)");

      emitOomFixtureMarker({ site: "AC5-with-OOMPolicy", unit: withUnitName, limit: "300M", argv: withContinue });
      const withRes = await spawnCmd(withContinue);
      // OOMPolicy=continue: the hog dies, the sibling survives, the scope exits with the script's own status (1).
      assert.ok(fs.existsSync(withMark), `with OOMPolicy=continue the sibling MUST survive (scope not TERM'd); stdout=${withRes.out} stderr=${withRes.err}`);
      assert.match(withRes.out, /HOG_RC=137/, "the hog was OOM-killed (137) and the suite continued to observe it");
      assert.equal(withRes.signal, null, "the scope was NOT signal-terminated (it exited on its own status)");
      assert.equal(withRes.code, 1, "the scope returned the suite's own non-zero exit, not a TERM");

      // DEFAULT OOMPolicy (stop): the SAME suite, minus `OOMPolicy=continue` ⇒ one OOM TERMs the whole scope.
      emitOomFixtureMarker({ site: "AC5-without-OOMPolicy", unit: withoutUnitName, limit: "300M", argv: withoutContinue });
      const withoutRes = await spawnCmd(withoutContinue);
      assert.ok(!fs.existsSync(withoutMark), `without OOMPolicy the whole scope is TERM'd ⇒ the sibling never survives; stdout=${withoutRes.out} stderr=${withoutRes.err}`);
      assert.ok(
        withoutRes.signal === "SIGTERM" || withoutRes.code === 143,
        `without OOMPolicy the scope is signal-terminated (got code=${withoutRes.code} signal=${withoutRes.signal}) — this is the defect's shape`,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);

// ── AC2: the RUNNER, under a real 300M scope, returns the suite's own exit + lands oom_kill>=1 ────────

test(
  "AC2 — a REAL 300M suite scope OOM-kills one process: the sibling survives, the runner reports a failed (not infra-error) red, and the evidence records oomKill>=1",
  { skip: systemdRunAvailable() ? false : "not-evaluated: systemd-run --user --scope (+OOMPolicy) not usable on this host — the runner OOM round was not run" },
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-run-"));
    const marker = path.join(root, "sibling-alive");
    const { f, dir } = fakeSuite(oomSuiteScript(marker));
    const runId = "oom-r1";
    // gap-oom-fixture-unit-naming-and-classifier — the runner's OWN suite scope must be named too: its
    // OOM is caused on purpose, and the kernel records the name in `oom_memcg=`. The name rides the
    // adapter's test seam (QUAY_TEST_SYSTEMD_RUN_UNIT), the same way the limits ride
    // QUAY_TEST_SYSTEMD_RUN_LIMITS — ⛔ no ad-hoc argv surgery inside the child.
    const suiteScopeUnit = `${NEGCTL_OOM_UNIT_PREFIX}policy-runner-${Date.now()}-${process.pid}.scope`;
    const runnerEnv = {
      QUAY_TEST_SYSTEMD_RUN_AVAILABLE: "1",
      QUAY_TEST_SKIP_SYSTEMD_RUN: "0",
      QUAY_TEST_SYSTEMD_RUN_LIMITS: "MemoryMax=300M MemorySwapMax=0",
      // the `--unit=quay-negctl-oom-…` the runner's scope is created with (env seam, read by the host
      // adapter's ONE argv builder). The unit test on that seam is below the OOM cases.
      [SUITE_SCOPE_UNIT_ENV]: suiteScopeUnit,
    };
    try {
      emitOomFixtureMarker({ site: "AC2-runner-300M", unit: suiteScopeUnit, limit: "300M", env: runnerEnv });
      const child = runRunner({
        root,
        command: `bash ${f}`,
        laneCount: 1,
        runId,
        // a REAL scope with a 300M cap and NO swap escape ⇒ the hog must be OOM-killed, deterministically.
        env: runnerEnv,
      });
      const { code } = await waitExit(child);
      assert.notEqual(code, 0, "the runner exits non-zero (the suite went red)");

      // (1) the sibling survived — OOMPolicy=continue kept the scope alive after the OOM.
      assert.ok(fs.existsSync(marker), "the sibling process survived the in-scope OOM (the whole scope was NOT TERM'd)");

      // (2) the red is the suite's OWN failure (reason=failed), NOT a signal-kill of the whole scope
      //     (reason=infra-error) — the pre-fix shape.
      const s = readState(root);
      assert.equal(s.state, "red");
      assert.equal(s.reason, "failed", `a non-zero suite exit is a real failure conclusion, got reason=${s.reason}`);

      // (3) the per-run evidence file records the OOM the kernel actually performed.
      const evPath = path.join(root, ".quay", `suite-memory-evidence-${runId}.json`);
      assert.ok(fs.existsSync(evPath), `the per-run evidence file was written (${evPath})`);
      const ev = JSON.parse(fs.readFileSync(evPath, "utf8"));
      assert.ok(ev.oomKill >= 1, `the evidence records the cgroup OOM kill (oomKill=${ev.oomKill})`);
      assert.equal(ev.runId, runId, "the evidence is keyed by THIS round's runId");
      assert.equal(ev.memoryMaxBytes, 300 * 1024 * 1024, "the evidence carries the scope's MemoryMax in bytes");
      assert.ok(typeof ev.peakBytes === "number" && ev.peakBytes > 0, `the evidence carries the observed peak (${ev.peakBytes})`);
      assert.ok(typeof ev.phase === "string" && ev.phase.length > 0, `the evidence names the phase (${ev.phase})`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-verdict-green-on-oom-killed-incomplete-run-lands-on-11-percent-of-files
//
// 病（轮 2660 实测）：全量套件被 OOM 杀掉主阶段的一大半——579 个计划文件里 514 个一行都没产出——而
// verdict 仍写 green（pass:466 fail:0），fan-in 照常 suite-end exit 0 → ac-gate → flip-done → ff。
// OOM 证据（oomKill=4）写在旁路文件里、**从未被 verdict 消费**。⇒「跑不成」与「跑过且全绿」同形。
//
// 这一节钉住修法的四半：
//   ① 计划集（执行前落盘）+ 终态集 ⇒ 缺任何一个计划文件 = `not-evaluated: incomplete`（列出缺的）；
//   ② OOM（`oom_kill` 上升）= 永不 green；
//   ③ fan-in 见到「没跑全 / 被 OOM 杀」的标记就**整条重跑链都不进**（隔离重跑移除了造成 OOM 的并发，
//      证明不了任何事），且 reason 用自己的成因 token；
//   ④ telemetry 读不到 = `unknown`，⛔ 不是 0。
//
// ⛔ 每条判据都配**取假控制**（pre-fix 负控制）：把「计划集」这一维关掉，同一份套件输出立刻回到
//    「green + 文件数少」——这正是本任务要消灭的形态。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

import { runMechanicalFanIn, makeMechRepo, mechOpts, rmSafe, spawnSuiteAndWait, SLOT_LIB } from "./helpers/worker-driver-fan-in-harness.mjs";

import {
  computePlannedCompleteness,
  terminalFileSet,
  relTestPath,
  formatSuiteIncompleteMarker,
  resolvePlannedFiles,
  readPlannedManifest,
} from "../scripts/full-suite-runner.ts";
import { extractSuiteIncompleteMarker, readStaticGateFailure } from "../scripts/worker-fan-in.ts";
import { readSuiteMemoryEvidence } from "../scripts/worker-driver.ts";

/** `__PERFILE__ <abs>` 行（measure-suite-reporter 的形状；runner 只缓冲这一形状的行）。 */
function perFileLine(root, rel, passed = "true") {
  return `echo "__PERFILE__ duration_ms=12 ${root}/${rel} passed=${passed}"`;
}
/** TAP 摘要行。 */
function tap(lines) {
  return lines.map((l) => `echo ${JSON.stringify(l)}`).join("\n");
}
/** 一个「跑了 rel 这些文件、其余计划文件一行没产出」的假套件。 */
function suiteBody(root, emitted, extra = [], exit = 0) {
  return [
    ...emitted.map((r) => perFileLine(root, r)),
    tap(["# tests 1", "# pass 1", "# fail 0", "# cancelled 0"]),
    ...extra,
    `exit ${exit}`,
  ].join("\n");
}

const PLAN_A = "plugin/test/aaa.test.mjs";
const PLAN_B = "plugin/test/bbb.test.mjs";
const PLAN_C = "plugin/test/ccc.test.mjs";

// ── 单元：计划清单三态 + 归一 + 标记编解码 ────────────────────────────────────────────────────────

test("unit — computePlannedCompleteness is THREE-VALUED: no plan ⇒ evaluated:false (⛔ not 'complete'); a plan ⇒ named missing files", () => {
  // ① 计划不可得 ⇒ **未评估**，⛔ 不得与「完整」同形（硬规则 3b）。
  const none = computePlannedCompleteness(null, ["a.mjs"]);
  assert.equal(none.evaluated, false, "no plan ⇒ evaluated:false");
  assert.equal(none.plannedCount, null, "no plan ⇒ plannedCount null (缺值 ≠ 0)");
  assert.deepEqual(none.missing, [], "no plan ⇒ 不伪造缺失清单");
  // ② 有计划、缺文件 ⇒ 具名列出。
  const partial = computePlannedCompleteness([PLAN_A, PLAN_B, PLAN_C], [PLAN_A]);
  assert.equal(partial.evaluated, true);
  assert.equal(partial.plannedCount, 3);
  assert.equal(partial.terminalCount, 1);
  assert.deepEqual(partial.missing, [PLAN_B, PLAN_C], "missing 具名（排序，便于比对与落盘）");
  // ③ 完整 ⇒ 无缺失，且 planned == terminal == N。
  const full = computePlannedCompleteness([PLAN_A, PLAN_B], [PLAN_A, PLAN_B]);
  assert.equal(full.evaluated, true);
  assert.deepEqual(full.missing, []);
  assert.equal(full.plannedCount, full.terminalCount, "complete fixture: planned == terminal");
  // ④ 计划之外的终态文件是**观测项**，⛔ 不算缺失（计划探针与执行口径有偏差时看得见）。
  const extra = computePlannedCompleteness([PLAN_A], [PLAN_A, PLAN_C]);
  assert.deepEqual(extra.missing, []);
  assert.deepEqual(extra.unexpected, [PLAN_C]);
});

test("unit — terminalFileSet reads the RAW __PERFILE__ path (⛔ not parsePerFileLines: a killed file has NO line at all)", () => {
  const root = "/w/quay-worktrees/task-x";
  const lines = [
    `__PERFILE__ duration_ms=12 ${root}/plugin/test/aaa.test.mjs passed=true`,
    "not a perfile line",
    `__PERFILE__ duration_ms=0 ${root}/plugin/test/zzz.test.mjs passed=false`,
  ];
  const set = terminalFileSet(lines, root);
  assert.ok(set.has("plugin/test/aaa.test.mjs"), "a normal terminal record is in the set");
  assert.ok(set.has("plugin/test/zzz.test.mjs"), "a duration_ms=0 terminal record is STILL a record (⛔ parsePerFileLines would drop it)");
  assert.equal(set.size, 2, "only __PERFILE__ lines contribute");
  // relTestPath 归一：命名空间剥离 / 受测根相对 / 已在计划侧为相对的原样。
  assert.equal(relTestPath(`${root}/plugin/test/a.test.mjs`, root), "plugin/test/a.test.mjs");
  assert.equal(relTestPath("/home/yale/work/quay-worktrees/change-stall-pct-6/plugin/test/a.test.mjs", root), "plugin/test/a.test.mjs");
  assert.equal(relTestPath("plugin/test/a.test.mjs", root), "plugin/test/a.test.mjs");
});

test("unit — resolvePlannedFiles is three-valued and explicit sources win; a bad --planned-files-file is an ERROR, not an empty plan", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-plan-resolve-"));
  try {
    // 没有 scripts/test.sh 的根 ⇒ 探针说不出话 ⇒ **计划不可得**（error 非 null），⛔ 不是空计划。
    const missing = resolvePlannedFiles({ argv: [], env: {}, root });
    assert.equal(missing.files, null, "no test.sh ⇒ files null (未评估)");
    assert.ok(missing.error !== null, "成因落 error（可区分）");
    // 显式来源优先，且读不懂的 --planned-files-file 落 error（⛔ 不伪装成空计划）。
    const envPlan = resolvePlannedFiles({ argv: [], env: { QUAY_TEST_PLANNED_FILES: "a.mjs,b.mjs" }, root });
    assert.deepEqual(envPlan.files, ["a.mjs", "b.mjs"]);
    assert.equal(envPlan.source, "explicit:env");
    const badFile = resolvePlannedFiles({ argv: ["--planned-files-file", path.join(root, "nope.json")], env: {}, root });
    assert.equal(badFile.files, null, "unreadable explicit file ⇒ null, ⛔ not []");
    assert.match(badFile.source, /explicit:file-unreadable/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("unit — the plan probe VALIDATES its own output: a `--list-files` that prints non-paths is an ERROR (plan unreadable), ⛔ never a garbage plan that fakes an incomplete round", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-plan-validate-"));
  try {
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    // 反例（本仓库实测形态）：一个把参数忽略掉的 test.sh —— `--list-files` 被当成普通运行，输出的是
    // `__BUCKETS__ …` / `# pass 4`。不校验就会把它们当「计划文件」⇒ 5 计划 / 0 终态 ⇒ **假 incomplete**。
    fs.writeFileSync(
      path.join(root, "scripts", "test.sh"),
      '#!/usr/bin/env bash\necho "__BUCKETS__ buckets=P files=2 full=0"\necho "# pass 4"\nexit 0\n',
      { mode: 0o755 },
    );
    const bogus = resolvePlannedFiles({ argv: [], env: {}, root });
    assert.equal(bogus.files, null, "non-path output ⇒ the plan is UNREADABLE, ⛔ not a garbage plan");
    assert.ok(bogus.error !== null, "the cause is named");
    assert.equal(bogus.source, "probe-failed");
    // 反例②：一份**像路径但盘上不存在**的清单 ⇒ 同样是「读不懂」，⛔ 不是「缺文件」。
    fs.writeFileSync(path.join(root, "scripts", "test.sh"), '#!/usr/bin/env bash\necho plugin/test/ghost.test.mjs\nexit 0\n', { mode: 0o755 });
    const ghost = resolvePlannedFiles({ argv: [], env: {}, root });
    assert.equal(ghost.files, null, "a planned path that does not exist on disk ⇒ unreadable (⛔ not a missing-file verdict)");
    // 正例（能取假）：真清单 ⇒ 计划可读（且与终态集同口径）。
    fs.mkdirSync(path.join(root, "plugin", "test"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "test", "real.test.mjs"), "// real\n", "utf8");
    fs.writeFileSync(path.join(root, "scripts", "test.sh"), `#!/usr/bin/env bash\necho ${root}/plugin/test/real.test.mjs\nexit 0\n`, { mode: 0o755 });
    const ok = resolvePlannedFiles({ argv: [], env: {}, root });
    assert.deepEqual(ok.files, ["plugin/test/real.test.mjs"], "a real file list is read and normalized to the tested-root-relative 口径");
    assert.equal(ok.error, null);
    // `--buckets`：选桶器经 `resolveKernelSibling` 解析（GOAL-012 A 域——⛔ 不用 naive
    // `path.join(root, "plugin", "scripts", …)`；runner 进程就是从受测检出加载的，所以 kernel 自己的
    // scripts 目录**就是**受测树的那个）。这里钉住的是**不变式**：无论走哪条分支，计划里的每一项都必须
    // 在受测根下**真实存在**（否则就是拿一份读不懂的清单去判完整性）。
    const b = resolvePlannedFiles({ argv: ["--buckets", "gap-x"], env: {}, root });
    if (b.files !== null) {
      assert.ok(b.files.length > 0, "a readable bucket plan is never the empty set");
      for (const f of b.files) {
        assert.ok(fs.existsSync(path.join(root, f)), `planned entry ${f} exists under the tested root`);
      }
    } else {
      assert.ok(b.error !== null, "an unreadable bucket plan names its cause (⛔ 缺值不得是静默 null)");
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("unit — the SUITE-INCOMPLETE marker round-trips (runner writes it, fan-in reads it); a missing marker is null", () => {
  const marker = formatSuiteIncompleteMarker({
    reason: "incomplete", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [PLAN_A, PLAN_B],
  });
  const parsed = extractSuiteIncompleteMarker(`some suite noise\n${marker}\nmore noise`);
  assert.ok(parsed, "the marker is found mid-log");
  assert.equal(parsed.reason, "incomplete");
  assert.equal(parsed.planned, 579);
  assert.equal(parsed.terminal, 65);
  assert.equal(parsed.missing, 514);
  assert.equal(parsed.oomKill, 4);
  assert.deepEqual(parsed.files, [PLAN_A, PLAN_B]);
  // 三态：没有标记 ⇒ null（调用方保持既有真失败摘要路径，⛔ 不伪造）。
  assert.equal(extractSuiteIncompleteMarker("suite red\nnot ok 1 - boom\n"), null);
  // oomKill 读不到 ⇒ "unknown"（⛔ 不是 0）。
  const unknown = extractSuiteIncompleteMarker(
    formatSuiteIncompleteMarker({ reason: "oom-killed", planned: null, terminal: 0, missing: 0, oomKill: "unknown", files: [] }),
  );
  assert.equal(unknown.oomKill, "unknown");
  assert.equal(unknown.planned, null, "planned 读不到 ⇒ null（缺值 ≠ 0）");
});

// ── AC1/AC7：计划清单完整性（runner 侧，含取假负控制）─────────────────────────────────────────────

test("AC1/AC7 — a round where scheduled files produced no terminal record is `not-evaluated: incomplete`; the SAME suite with the plan维度 turned off is green with fewer files (pre-fix negative control)", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-plan-ac1-"));
  const { f, dir } = fakeSuite(suiteBody(root, [PLAN_A])); // 计划 3 个文件，只有 1 个产出终态
  try {
    // ① 取假负控制（= 修法前的形态）：**没有计划集** ⇒ 判词只数 TAP ⇒ green，514/579 那种「少了一大半
    //    文件却全绿」的形态。
    const pre = runRunner({ root, command: `bash ${f}`, laneCount: 1, runId: "plan-pre" });
    await waitExit(pre, { timeoutMs: 180_000 });
    const preState = readState(root);
    assert.equal(preState.state, "green", "pre-fix shape: no plan ⇒ green (this is the defect — the negative control MUST reproduce it)");
    assert.equal(preState.notEvaluated, undefined, "pre-fix shape carries no not-evaluated token");
    const preRec = lastRoundRecord(root);
    assert.equal(preRec.completeness, "not-evaluated", "the ledger honestly records the dimension as NOT EVALUATED");
    assert.equal(preRec.plannedFiles, null, "plannedFiles explicit null (缺值 ≠ 0)");

    // ② 修法后：同一份套件输出 + 计划集 ⇒ red + 具名的 incomplete（绝不 green）。
    const post = runRunner({
      root, command: `bash ${f}`, laneCount: 1, runId: "plan-post",
      env: { QUAY_TEST_PLANNED_FILES: [PLAN_A, PLAN_B, PLAN_C].join(",") },
    });
    const { code } = await waitExit(post, { timeoutMs: 180_000 });
    assert.notEqual(code, 0, "an incomplete round exits non-zero (fan-in must treat it as red)");
    const s = readState(root);
    assert.equal(s.state, "red", "incomplete ⇒ red, ⛔ green");
    assert.equal(s.notEvaluated, "incomplete (2/3 missing)", "具名成因 token + 计数");
    assert.equal(s.reason, "aborted", "NO correctness conclusion (the missing files are UNKNOWN, not failures)");
    assert.deepEqual(s.missingFiles, [PLAN_B, PLAN_C], "缺失文件具名列出");
    assert.equal(s.plannedFiles, 3);
    assert.equal(s.terminalFiles, 1);
    assert.equal(s.completeness, undefined, "state carries no completeness key (absent-unless-applicable — green key set is pinned)");

    // ③ 计划集**执行前**已落盘（AC4 的「Before execution, the runner persists the scheduled set」）。
    const manifest = readPlannedManifest(path.join(root, ".quay"), "plan-post");
    assert.ok(manifest, "the planned manifest was persisted for THIS runId");
    assert.equal(manifest.count, 3);
    assert.deepEqual(manifest.files.map((x) => x.file), [PLAN_A, PLAN_B, PLAN_C]);
    assert.equal(manifest.source, "explicit:env");
    assert.equal(manifest.error, null);

    // ④ suite log 里的标记行（fan-in 就是读它——AC2）。
    const log = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
    const marker = extractSuiteIncompleteMarker(log);
    assert.ok(marker, "the SUITE-INCOMPLETE marker is in the suite log");
    assert.equal(marker.reason, "incomplete");
    assert.equal(marker.missing, 2);
    assert.deepEqual(marker.files, [PLAN_B, PLAN_C], "the marker names the missing files");
    assert.match(log, /SUITE-PLAN planned=3 terminal=1 missing=2/, "the always-on completeness reading is printed");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC7 — planned-manifest completeness: (a) never starts, (b) SIGKILLed mid-run, (c) cancelled; a COMPLETE fixture is green with planned == terminal == N", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-plan-ac7-"));
  try {
    // (a) 一个计划文件**从未开始**（一行都没有）。
    const a = fakeSuite(suiteBody(root, [PLAN_A]));
    const ra = runRunner({ root, command: `bash ${a.f}`, laneCount: 1, runId: "ac7-a", env: { QUAY_TEST_PLANNED_FILES: `${PLAN_A},${PLAN_B}` } });
    await waitExit(ra, { timeoutMs: 180_000 });
    assert.equal(readState(root).notEvaluated, "incomplete (1/2 missing)");
    assert.deepEqual(readState(root).missingFiles, [PLAN_B], "(a) a planned file that never started is named");

    // (b) 一个计划文件**跑到一半被 SIGKILL**（真的有进程被杀，且它没来得及产出终态行）。
    const b = fakeSuite([
      perFileLine(root, PLAN_A),
      "( sleep 30 ) & K=$!; kill -9 $K; wait $K 2>/dev/null",
      tap(["# tests 1", "# pass 1", "# fail 0", "# cancelled 0"]),
      "exit 0",
    ].join("\n"));
    const rb = runRunner({ root, command: `bash ${b.f}`, laneCount: 1, runId: "ac7-b", env: { QUAY_TEST_PLANNED_FILES: `${PLAN_A},${PLAN_B}` } });
    await waitExit(rb, { timeoutMs: 180_000 });
    assert.equal(readState(root).notEvaluated, "incomplete (1/2 missing)");
    assert.deepEqual(readState(root).missingFiles, [PLAN_B], "(b) a SIGKILLed planned file is named");

    // (c) 一个计划文件被 **cancelled**（TAP 记了 cancelled、但没有它的终态行）。
    const c = fakeSuite([
      perFileLine(root, PLAN_A),
      tap(["# tests 1", "# pass 1", "# fail 0", "# cancelled 1"]),
      "exit 0",
    ].join("\n"));
    const rc = runRunner({ root, command: `bash ${c.f}`, laneCount: 1, runId: "ac7-c", env: { QUAY_TEST_PLANNED_FILES: `${PLAN_A},${PLAN_B}` } });
    await waitExit(rc, { timeoutMs: 180_000 });
    const sc = readState(root);
    assert.equal(sc.notEvaluated, "incomplete (1/2 missing)", "(c) a cancelled planned file still counts as NO terminal record");
    assert.deepEqual(sc.missingFiles, [PLAN_B], "(c) the cancelled file is named");

    // (d) 完整夹具 ⇒ green，且 planned == terminal == N 被**印出来**（AC4/AC5 要的那个读数）。
    const d = fakeSuite(suiteBody(root, [PLAN_A, PLAN_B, PLAN_C]));
    const rd = runRunner({ root, command: `bash ${d.f}`, laneCount: 1, runId: "ac7-d", env: { QUAY_TEST_PLANNED_FILES: [PLAN_A, PLAN_B, PLAN_C].join(",") } });
    const { code } = await waitExit(rd, { timeoutMs: 180_000 });
    assert.equal(code, 0, "a complete suite is unaffected (AC4)");
    const sd = readState(root);
    assert.equal(sd.state, "green");
    assert.equal(sd.notEvaluated, undefined, "⛔ a complete round carries no not-evaluated token");
    assert.equal(sd.missingFiles, undefined);
    assert.deepEqual(Object.keys(sd).sort(), [
      "durationMs", "finishedAt", "laneCount", "notEvaluatedCheckers", "pid", "runId", "runner", "scope", "startedAt", "state",
    ], "a complete green round's key set is byte-identical to the pre-fix shape");
    const logD = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
    assert.match(logD, /SUITE-PLAN planned=3 terminal=3 missing=0 .*completeness=complete/, "planned == terminal == 3 printed");
    assert.equal(extractSuiteIncompleteMarker(logD), null, "⛔ a complete round writes NO incomplete marker");
    for (const x of [a, b, c, d]) fs.rmSync(x.dir, { recursive: true, force: true });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── AC8/AC9：OOM 与 telemetry（runner 侧）──────────────────────────────────────────────────────────

test(
  "AC8 — a round whose scope really OOM-killed processes is NEVER green, even though every planned file produced its terminal record",
  { skip: systemdRunAvailable() ? false : "not-evaluated: systemd-run --user --scope not usable on this host — the OOM round was not run" },
  async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-verdict-"));
    // 一个**完整**的套件（计划 3 / 终态 3），唯一的异常是 cgroup 的 oom_kill 上升 —— 这正是轮 2660 的
    // 反面对照：本任务要证明「OOM 本身（而不是文件数）就足以否掉 green」。
    const cg = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-cg-"));
    fs.writeFileSync(path.join(cg, "memory.events"), "low 0\nhigh 0\nmax 0\noom 5\noom_kill 4\n");
    fs.writeFileSync(path.join(cg, "memory.peak"), `${2 * 1024 * 1024 * 1024}\n`);
    const { f, dir } = fakeSuite(suiteBody(root, [PLAN_A, PLAN_B, PLAN_C]));
    const runId = "oom-verdict-1";
    try {
      const child = runRunner({
        root, command: `bash ${f}`, laneCount: 1, runId,
        env: {
          QUAY_TEST_PLANNED_FILES: [PLAN_A, PLAN_B, PLAN_C].join(","),
          QUAY_TEST_SYSTEMD_RUN_AVAILABLE: "1",
          QUAY_TEST_SKIP_SYSTEMD_RUN: "0",
          QUAY_TEST_SYSTEMD_RUN_LIMITS: "MemoryMax=16G",
          // 把 sampler 的 cgroup 读数重定向到夹具（scope 真的起，但读的是我们写的 memory.events）。
          QUAY_TEST_CGROUP_DIR: cg,
        },
      });
      // Under full-suite load a REAL `systemd-run --user --scope` + node + child spawn can exceed the
      // harness's 60s default (measured: this stub took 60.5s in a loaded full run ⇒ waitExit rejected
      // with a TIMEOUT, not an assertion failure — a load artifact, not a verdict defect). Same
      // load-sensitivity family as this file's pre-existing AC2/AC5 systemd tests (@load-sensitive
      // child-spawn header). Give the scope-spawning stubs headroom.
      const { code } = await waitExit(child, { timeoutMs: 240_000 });
      assert.notEqual(code, 0, "an OOM round exits non-zero");
      const s = readState(root);
      assert.equal(s.state, "red", "OOM ⇒ red, ⛔ green (this is the round-2660 shape)");
      assert.equal(s.notEvaluated, "oom-killed (4)", "its own 成因 token, ⛔ not 'suite red' / 'failed'");
      assert.equal(s.oomKill, 4, "the OOM count is surfaced on the verdict (it used to live only in a side file)");
      assert.equal(s.reason, "aborted", "no correctness conclusion");
      const log = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
      const marker = extractSuiteIncompleteMarker(log);
      assert.ok(marker, "the OOM round writes the marker fan-in reads");
      assert.equal(marker.reason, "oom-killed");
      assert.equal(marker.oomKill, 4);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(cg, { recursive: true, force: true });
    }
  },
);

// ── AC5/AC6：local vs hierarchical —— 判定只读 local，后代 OOM 只做报告 ────────────────────────────
// gap-suite-oom-events-local-vs-hierarchical. Two REAL runner rounds over the SAME complete fixture
// suite; the ONLY difference is the cgroup content the sampler reads (a real bounded scope is still
// created — the reading is redirected to its fixture files by the runner's documented seam):
//   arm A: hierarchical oom_kill=3, .local oom_kill=0  ⇒ the three kills are DESCENDANT kills. The
//          round must be GREEN with `localOomKill=0` / `oomKillDescendants=3` in separate fields, and
//          fan-in must see NO incomplete/OOM marker (⛔ descendants cannot block a landing).
//   arm B: local oom_kill=1 (negative control) ⇒ the round must be `not-evaluated: oom-killed (1)` and
//          the marker fan-in reads must say oomKilled=1. Both arms are assertions, not prose.
test(
  "AC5/AC6 — a round whose DESCENDANT cgroups OOM (local=0) stays green and fan-in-clear; injecting local=1 makes it `oom-killed`",
  { skip: systemdRunAvailable() ? false : "not-evaluated: systemd-run --user --scope not usable on this host — the two-arm round was not run" },
  async () => {
    const arm = async (tag, hierKill, localKill) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), `fsr-oom-split-${tag}-`));
      const cg = fs.mkdtempSync(path.join(os.tmpdir(), `fsr-oom-split-cg-${tag}-`));
      fs.writeFileSync(path.join(cg, "memory.events"), `low 0\nhigh 0\nmax 0\noom ${hierKill}\noom_kill ${hierKill}\n`);
      fs.writeFileSync(path.join(cg, "memory.events.local"), `low 0\nhigh 0\nmax 0\noom ${localKill}\noom_kill ${localKill}\n`);
      fs.writeFileSync(path.join(cg, "memory.peak"), `${512 * 1024 * 1024}\n`);
      const { f, dir } = fakeSuite(suiteBody(root, [PLAN_A]));
      const runId = `oom-split-${tag}`;
      try {
        const child = runRunner({
          root, command: `bash ${f}`, laneCount: 1, runId,
          env: {
            QUAY_TEST_PLANNED_FILES: PLAN_A,
            QUAY_TEST_SYSTEMD_RUN_AVAILABLE: "1",
            QUAY_TEST_SKIP_SYSTEMD_RUN: "0",
            QUAY_TEST_SYSTEMD_RUN_LIMITS: "MemoryMax=16G",
            QUAY_TEST_CGROUP_DIR: cg,
          },
        });
        const { code } = await waitExit(child, { timeoutMs: 240_000 });
        const state = readState(root);
        const log = fs.readFileSync(path.join(root, ".quay", "full-suite.log"), "utf8");
        const evidence = JSON.parse(
          fs.readFileSync(path.join(root, ".quay", `suite-memory-evidence-${runId}.json`), "utf8"),
        );
        return { code, state, log, evidence };
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(dir, { recursive: true, force: true });
        fs.rmSync(cg, { recursive: true, force: true });
      }
    };

    // ── arm A: descendants only ─────────────────────────────────────────────────────────────────
    const a = await arm("desc", 3, 0);
    assert.equal(a.code, 0, "a complete round whose only OOMs are DESCENDANT kills is not a failure");
    assert.equal(a.state.state, "green", "the descendant share must NOT red the round");
    assert.equal(a.state.notEvaluated, undefined, "⛔ no `oom-killed` token from a descendant kill");
    assert.equal(a.state.oomKill, undefined, "the state's absent-unless-applicable oomKill key stays ABSENT (local=0)");
    // The two readings are SEPARATE fields in the round's evidence — never one merged number.
    assert.equal(a.evidence.localOomKill, 0, "localOomKill = this cgroup's OWN kills (a real 0, ⛔ not unknown)");
    assert.equal(a.evidence.oomKillDescendants, 3, "the three kills are attributed to DESCENDANT cgroups");
    assert.equal(a.evidence.oomKill, 0, "the verdict-facing field follows the LOCAL reading");
    assert.equal(a.evidence.localEventsSource, "local", "the reading came from memory.events.local");
    // …and the fan-in-visible carriers say the same thing: no incomplete/OOM marker, and the plan line
    // prints both numbers separately.
    assert.equal(extractSuiteIncompleteMarker(a.log), null, "⛔ no SUITE-INCOMPLETE marker — descendant OOMs cannot block the landing");
    assert.match(a.log, /localOomKill=0/, "the plan line prints the local count");
    assert.match(a.log, /oomKillDescendants=3/, "…and the descendant share under its OWN key");

    // ── arm B: the negative control — ONE local kill ───────────────────────────────────────────
    const b = await arm("local", 1, 1);
    assert.notEqual(b.code, 0, "an own-scope OOM is never green");
    assert.equal(b.state.state, "red");
    assert.equal(b.state.notEvaluated, "oom-killed (1)", "the verdict fires on the LOCAL counter");
    assert.equal(b.state.oomKill, 1, "the own kill count is surfaced on the verdict");
    assert.equal(b.evidence.localOomKill, 1);
    assert.equal(b.evidence.oomKillDescendants, 0, "the descendant share is a real 0 here (no nested kill)");
    const marker = extractSuiteIncompleteMarker(b.log);
    assert.ok(marker, "the OOM round writes the marker fan-in reads");
    assert.equal(marker.reason, "oom-killed");
    assert.equal(marker.oomKill, 1, "fan-in reads the LOCAL count");
  },
);

test("AC6 unit — the fan-in reader consumes the LOCAL kill count: descendants>0 with local=0 is NOT a suite-oom trigger, and local=1 is", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-oom-reader-"));
  const write = (runId, body) => {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, ".quay", `suite-memory-evidence-${runId}.json`), JSON.stringify({ runId, ...body }));
  };
  try {
    // (a) the defect's exact shape: descendant kills only.
    write("r-descendants", { peakBytes: 1024, oom: 3, oomKill: 0, localOomKill: 0, oomKillDescendants: 3, localEventsSource: "local" });
    const desc = readSuiteMemoryEvidence(root, "r-descendants");
    assert.ok(desc, "the file IS read (a real 0 own-kill reading is a reading)");
    assert.equal(desc.oomKill, 0, "the classification trigger (`oomKill > 0`) is the LOCAL count ⇒ descendant kills cannot classify suite-oom");
    assert.equal(desc.localOomKill, 0);
    assert.equal(desc.oomKillDescendants, 3, "the descendant share is carried through as its own report-only field");
    // (b) the negative control: one LOCAL kill ⇒ the trigger fires.
    write("r-local", { peakBytes: 2048, oom: 1, oomKill: 1, localOomKill: 1, oomKillDescendants: 0, localEventsSource: "local" });
    const local = readSuiteMemoryEvidence(root, "r-local");
    assert.equal(local.oomKill, 1, "a local kill IS the suite-oom trigger");
    // (c) one-release compatible read: a file written BEFORE localOomKill existed still parses.
    write("r-legacy", { peakBytes: 4096, oom: 2, oomKill: 2 });
    const legacy = readSuiteMemoryEvidence(root, "r-legacy");
    assert.equal(legacy.oomKill, 2, "the legacy field is still honoured (⛔ not a null/missed attribution)");
    assert.equal(legacy.oomKillDescendants, null, "an absent descendant share is null (缺值 ≠ 0)");
    // (d) no own-kill reading at all ⇒ null (the caller keeps its pre-existing fall-through, ⛔ not 0).
    write("r-blind", { peakBytes: "unknown", oom: "unknown", oomKill: "unknown", localOomKill: "unknown" });
    assert.equal(readSuiteMemoryEvidence(root, "r-blind"), null, "unreadable own-kill telemetry is 「no reading」, ⛔ not 「no OOM」");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC9 — unreadable memory telemetry is recorded as `unknown`, ⛔ never 0 (a non-scope round omits the dimension entirely — 缺键 ≠ unknown)", async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-telemetry-"));
  try {
    // ① 采样器起了、但一次都没读到（scope 解析不出来）⇒ 两个计数 + 一个 telemetry 取值都是 "unknown"。
    //    gap-suite-resource-measurement-needs-a-host-adapter-not-inline-cgroup-calls — 「读不到」由
    //    ADAPTER 的 `{value:null, reason}` 表达（⛔ 不再靠 `cgroupDirProvider()` 返回 null）。
    const ev = startSuiteMemorySampler({
      adapter: LINUX,
      scopeProvider: () => unavailable("no scope: the cgroup dir was never resolved"),
      stateDir,
      runId: "tel-unknown",
      memoryMaxBytes: null,
      phaseProvider: () => "main",
      intervalMs: 20,
    }).stop();
    assert.equal(ev.oomKill, "unknown", "⛔ not 0 — 0 means 「read it: no OOM」 (硬规则 3b)");
    assert.equal(ev.oom, "unknown");
    assert.equal(ev.peakBytes, "unknown");
    assert.equal(ev.telemetry, "unknown", "「这一维评估过没有」的独立取值");
    const onDisk = JSON.parse(fs.readFileSync(path.join(stateDir, "suite-memory-evidence-tel-unknown.json"), "utf8"));
    assert.equal(onDisk.oomKill, "unknown", "the EVIDENCE FILE records unknown too (AC9 names both carriers)");
    assert.equal(onDisk.peakBytes, "unknown");
    assert.notEqual(onDisk.oomKill, 0, "an unreadable cgroup must never land as the integer that means 「no OOM」");

    // ② 读得到 ⇒ 正常整数 + telemetry:"ok"（负控制：⛔ 别把「读到了」也写成 unknown）。
    const cg = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-tel-cg-"));
    fs.writeFileSync(path.join(cg, "memory.events"), "low 0\nmax 0\noom 0\noom_kill 0\n");
    fs.writeFileSync(path.join(cg, "memory.peak"), "1024\n");
    const okEv = startSuiteMemorySampler({
      adapter: LINUX,
      scopeProvider: linuxDirScope(cg),
      stateDir,
      runId: "tel-ok",
      memoryMaxBytes: 4096,
      phaseProvider: () => "main",
      intervalMs: 20,
    }).stop();
    assert.equal(okEv.oomKill, 0, "a real oom_kill=0 stays 0 (negative control for ①)");
    assert.equal(okEv.peakBytes, 1024);
    assert.equal(okEv.telemetry, "ok");
    fs.rmSync(cg, { recursive: true, force: true });

    // ③ 非 systemd 轮（没有 scope ⇒ 没有 telemetry 这一维）⇒ **缺键**，⛔ 不是 "unknown"（两者不得压平）。
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-tel-run-"));
    const { f, dir } = fakeSuite(suiteBody(root, [PLAN_A]));
    try {
      const child = runRunner({ root, command: `bash ${f}`, laneCount: 1, runId: "tel-noscope", env: { QUAY_TEST_PLANNED_FILES: PLAN_A } });
      const { code } = await waitExit(child, { timeoutMs: 180_000 });
      assert.equal(code, 0, "the complete round is green");
      const s = readState(root);
      assert.equal(s.oomKill, undefined, "non-scope round: the dimension is ABSENT (缺键 ≠ unknown)");
      assert.equal(s.telemetry, undefined);
      const rec = lastRoundRecord(root);
      assert.equal(rec.oomKill, undefined, "and absent on the ledger row too");
      assert.equal(rec.plannedFiles, 1, "…while the completeness reading IS present (planned == terminal == 1)");
      assert.equal(rec.terminalFiles, 1);
      assert.equal(rec.completeness, "complete");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

// ── AC2/AC3/AC6/AC8：fan-in 侧（见到标记就不落地；重跑通道不得翻案）──────────────────────────────

function suiteMarkerCommand(marker, namedFile) {
  // 既有形态：日志点名了一个失败文件（⇒ 重跑通道本来会把它洗成 rerun-green），外加本任务的新标记。
  const lines = marker === null
    ? [`__PERFILE__ duration_ms=10 ${namedFile} passed=false end_ms=20`]
    : [marker, `__PERFILE__ duration_ms=10 ${namedFile} passed=false end_ms=20`];
  const args = lines.map((l) => `'${l.replace(/'/g, `'\\''`)}'`).join(" ");
  return ["bash", "-c", `printf '%s\\n' ${args}; exit 1`];
}

test("AC2/AC3 — fan-in does NOT land an incomplete round (reason names `incomplete suite (N/M files)` + oomKill), and rerun-green cannot certify it (negative control: without the marker the SAME log lands via rerun-green)", async (t) => {
  const named = "plugin/test/flaky-under-load.test.mjs";
  const marker = formatSuiteIncompleteMarker({
    reason: "incomplete", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [named],
  });

  // ① 取假负控制：**没有标记**的同一份红日志 + 一个必绿的重跑命令 ⇒ 落到绿块（rerun-green）。
  //    这一半证明重跑通道真的开着——否则「有标记时不重跑」什么都没证明（硬规则 4：零信息读数）。
  const mCtl = makeMechRepo("inc-ctl");
  t.after(() => rmSafe(mCtl.base));
  const rCtl = await runMechanicalFanIn(mechOpts(mCtl, "mfi-inc-ctl", {
    task: "gap-mfh", perSuiteRunId: "mfi-inc-ctl",
    suiteCommand: suiteMarkerCommand(null, named), rerunCommand: ["bash", "-c", "exit 0"],
  }));
  assert.equal(rCtl.outcome, "landed", `negative control: the rerun channel must be live (step=${rCtl.step} reason=${rCtl.reason})`);
  assert.equal(rCtl.rerun.state, "rerun-green", "…and it certifies via rerun-green");
  // AC6 — the **names** of the re-run files must land on a carrier that survives landing cleanup. The
  // landing path prunes `fan-in-suite-*.log` (so the count-only record in the pruned attempt log is
  // unrecoverable — the measured 2026-10-14 proposal); the shared `.quay/fan-in-step-trace.jsonl` is
  // NOT rotated, and the `suite-rerun-green` event now carries `files`.
  const ctlShared = fs.readFileSync(path.join(mCtl.repo, ".quay", "fan-in-step-trace.jsonl"), "utf8")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const rerunGreenEv = ctlShared.find((e) => e.step === "suite-rerun-green" && e.runId === "mfi-inc-ctl");
  assert.ok(rerunGreenEv, "the landing certification is traced durably");
  assert.deepEqual(rerunGreenEv.files, [named], "…including the NAMES of the re-run files, not just their count");

  // ② 修法后：同一份日志 + 标记 ⇒ 不落地，reason 具名。
  const m = makeMechRepo("inc");
  t.after(() => rmSafe(m.base));
  const r = await runMechanicalFanIn(mechOpts(m, "mfi-inc", {
    task: "gap-mfh", perSuiteRunId: "mfi-inc",
    suiteCommand: suiteMarkerCommand(marker, named), rerunCommand: ["bash", "-c", "exit 0"],
  }));
  assert.equal(r.outcome, "red", "an incomplete round must NOT land");
  assert.equal(r.step, "suite");
  assert.match(String(r.reason), /incomplete suite \(514\/579 files\)/, "the reason names incomplete suite (N/M files)");
  assert.match(String(r.reason), /oomKill=4/, "…and the oomKill count when present");
  assert.equal(r.rerun, null, "⛔ the in-round rerun channel was not even entered (isolation proves nothing — it removes the very concurrency that caused the kill)");
  const shared = fs.readFileSync(path.join(m.repo, ".quay", "fan-in-step-trace.jsonl"), "utf8")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(shared.filter((e) => e.step === "suite-rerun-green" && e.runId === "mfi-inc").length, 0, "⛔ no suite-rerun-green step for this run");
  const inc = shared.find((e) => e.step === "suite-incomplete" && e.runId === "mfi-inc");
  assert.ok(inc, "the decision is traced durably");
  assert.deepEqual(inc.files, [named], "…naming the missing files");
});

test("AC8 — an OOM-killed round whose named failures pass on in-round rerun is NOT landed; reason `oom-killed (n)`, no suite-rerun-green", async (t) => {
  const named = "plugin/test/flaky-under-load.test.mjs";
  const marker = formatSuiteIncompleteMarker({
    reason: "oom-killed", planned: 579, terminal: 579, missing: 0, oomKill: 3, files: [],
  });
  const m = makeMechRepo("oomverdict");
  t.after(() => rmSafe(m.base));
  const r = await runMechanicalFanIn(mechOpts(m, "mfi-oomverdict", {
    task: "gap-mfh", perSuiteRunId: "mfi-oomverdict",
    suiteCommand: suiteMarkerCommand(marker, named), rerunCommand: ["bash", "-c", "exit 0"],
  }));
  assert.equal(r.outcome, "red", "an OOM round is never green (re-running in isolation removes the concurrency that caused the kill)");
  assert.match(String(r.reason), /^oom-killed \(3\)/, "reason is the oom-killed token with its count");
  assert.equal(r.rerun, null, "⛔ no in-round rerun");
  const shared = fs.readFileSync(path.join(m.repo, ".quay", "fan-in-step-trace.jsonl"), "utf8")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(shared.filter((e) => e.step === "suite-rerun-green" && e.runId === "mfi-oomverdict").length, 0, "⛔ no suite-rerun-green step");
});

test("AC6 — a watchdog-killed suite followed by an in-round rerun of the named files does NOT land; the names of the re-run files survive landing cleanup", async (t) => {
  const named = "plugin/test/flaky-under-load.test.mjs";
  const m = makeMechRepo("wd-rerun");
  t.after(() => rmSafe(m.base));
  const ledger = path.join(m.repo, ".quay", "verification-round.jsonl");
  const r = await runMechanicalFanIn(mechOpts(m, "mfi-wd-rerun", {
    task: "gap-mfh", perSuiteRunId: "mfi-wd-rerun",
    // 静默看门狗 SIGKILL 整组：套件从未跑完（实测 2026-10-14 08:43 的形状）。
    suiteCommand: ["bash", "-c", "sleep 100"], silenceMs: 400,
    rerunCommand: ["bash", "-c", "exit 0"],
  }));
  assert.equal(r.outcome, "red", "a suite that never completed must not be certified by a 3-file rerun");
  assert.equal(r.step, "suite");
  assert.equal(r.rerun, null, "⛔ the rerun channel is not entered for a no-conclusion round");
  // 回归检查（gap-watchdog-killed-round-writes-no-verification-round-record）：台账仍出现 NOT-EVALUATED 行。
  assert.ok(fs.existsSync(ledger), "the watchdog-killed round STILL writes its ledger row (regression check)");
  const rec = JSON.parse(fs.readFileSync(ledger, "utf8").trim().split("\n").filter(Boolean)[0]);
  assert.equal(rec.evaluated, false);
  assert.equal(rec.reason, "watchdog-killed");
  assert.equal(rec.state, "red");
  // AC6 — 重跑点名的文件落进**落地清理后仍存活**的载体（.quay/fan-in-step-trace.jsonl 不在 pruneTaskSuiteLogs
  // 的轮转范围内：它只删 `fan-in-suite-*.log`）。本夹具里重跑没跑 ⇒ `files` 为空数组（⛔ 不是「没记」）。
  const shared = fs.readFileSync(path.join(m.repo, ".quay", "fan-in-step-trace.jsonl"), "utf8")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(shared.filter((e) => e.step === "suite-rerun-green").length, 0, "no rerun certification happened");
  assert.equal(shared.filter((e) => e.reason && String(e.reason).includes(named)).length, 0, "…and nothing claims those files were re-run");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// AC10-AC13：完整的、更低并发的【恢复重跑】——缺的不是检测，是**出口**（人 2026-10-14 裁定）。
//
// 缺陷：AC1-9 的 `incompleteMarker` 分支**无条件** return，绕过了既存 baseline A/B，也绕过了任何重试。
// 而实测生产轮次 2668/2669/2670（都真完整）分别 oomKill 2/1/2 —— 3/4 的真实轮次在 16 GiB 压力基线
// 下都会 oomKill>0 ⇒ 这个出口会让生产 fan-in **永远不落地**（"always red, nothing lands"）。
// 修法**不是**把它接到 A/B（一条被杀死/没跑过的文件根本没有失败签名可比；比对它 = 把 3b 违规上移一层），
// 而是：在**同一条 suite 命令**上、按一张**声明式降档梯**，完整重跑一遍更低并发的计划清单，并用**它自己
// 的**读数独立定论；边界耗尽 ⇒ 阻塞 + 具名下一步。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

import { SUITE_LOG_PLAN_PREFIX } from "../scripts/full-suite-runner.ts";
import {
  SUITE_RECOVERY_CONCURRENCY_LADDER,
  classifyRecoveryRound,
  recoveryConcurrencySteps,
  recoverySuiteCommand,
  suiteRecoveryFloor,
} from "../scripts/worker-fan-in.ts";
import { spliceConcurrency } from "../scripts/runner-concurrency.ts";

/** runner 恒写的完整性读数行（绿轮也印）。laneCount 是本轮的**并发档位**，降档梯的起点。 */
function planLine(o) {
  return (
    `${SUITE_LOG_PLAN_PREFIX} planned=${o.planned} terminal=${o.terminal} missing=${o.missing}` +
    ` source=${o.source ?? "probe:bucket(gap-mfh)"} plan_error=null completeness=${o.completeness ?? "complete"}` +
    ` oomKill=${o.oomKill ?? 0} telemetry=ok laneCount=${o.laneCount}`
  );
}

/**
 * 一个**行为取决于它收到了哪一档并发**的假 suite —— 于是夹具证明的是「真的把并发旗标送到了真的 suite
 * 入口」（AC10），⛔ 不是「反正又起了一个子进程」。收到的旗标 `$*` 落盘供断言。
 *
 * ⚠️ 脚本走**文件**而不是 `bash -c <多行脚本>`：slot-holder 用 `JSON.stringify` 拼 inner argv，多行
 * 脚本里的真换行会被转义成字面 `\n`（bash 双引号不解释它）⇒ inner bash 拿到一行被压扁的脚本、以
 * exit 2 静默死掉。写文件是夹具侧的事，⛔ 与被测代码无关。
 *
 * argv 末元素是 `full-suite-runner.ts`（让 fan-in 认出这是 runner 形态；它同时是 `$0`，⛔ 不进 `$*`）。
 * `--log-file <suiteLogFile>` 是**生产同形**的起点：`resolveMechanicalSuiteCommand` 产出的 argv 里就有它，
 * 且那份 suiteLogFile **就是** fan-in 读原轮标记的那一份。
 */
function concurrencyAwareSuite(m, { scriptFile, argvFile, firstLogFile, recoveryLogFile, recoveryExit }) {
  // fan-in 读原轮标记的那份日志。⛔ 恒等于 `mechOpts` 的缺省 `suiteLogFile`（`path.join(m.base,"suite.log")`），
  // 并被**同一个返回值**一起交给调用方 spread 进 opts ⇒ 夹具 argv 的 `--log-file` 与 fan-in 真正读的那份
  // **结构上不可能不一致**（不一致的夹具正是让本条缺陷隐身的原因）。
  const suiteLogFile = path.join(m.base, "suite.log");
  const script = [
    "set -u",
    // `bash <script> full-suite-runner.ts …flags` ⇒ `$0` = 脚本本身、`$1` = runner 名、`$*`(shift 后) = 旗标。
    "shift",
    `printf '%s\\n' "$*" >> ${JSON.stringify(argvFile)}`,
    // ⚠️ 真 runner **把自己那份结构化日志写进它自己 argv 里的 `--log-file`**（full-suite-runner.ts:2227
    //  `flagValue(argv,"--log-file")` → :4157 `fs.appendFileSync(logFile, SUITE-PLAN …)`），且**不写 stdout**
    //  （全文件零 `process.stdout.write`，fan-in 的注释也明说「runner 不写 stdout」）。本夹具**照抄这条契约**：
    //  落点由 argv 决定、stdout 静默 —— 这正是能暴露「argv 未重定向 ⇒ 字写到了别处」的那个自由度。
    //  (夹具改版前是 `cat <file>` 到 **stdout**，由 spawnSuiteAndWait 的 tee 落盘：那条路径**与 argv 无关**，
    //   于是「argv 指错文件」这个缺陷在夹具里结构上不可见 —— 夹具自己把待测自由度抹掉了。)
    'logfile=""; prev=""',
    'for a in "$@"; do',
    '  if [ "$prev" = "--log-file" ]; then logfile="$a"; fi',
    '  prev="$a"',
    "done",
    'if [ -z "$logfile" ]; then echo "fixture: no --log-file in argv" 1>&2; exit 3; fi',
    'case "$*" in',
    `  *--lane-count*) cat ${JSON.stringify(recoveryLogFile)} > "$logfile"; exit ${recoveryExit} ;;`,
    `  *) cat ${JSON.stringify(firstLogFile)} > "$logfile"; exit 1 ;;`,
    "esac",
  ].join("\n");
  fs.writeFileSync(scriptFile, `${script}\n`, "utf8");
  // base 带 `--log-file <suiteLogFile>`：与生产同形（`resolveMechanicalSuiteCommand` 的
  // `--log-file <suiteLogFile>`，且那份 suiteLogFile **就是** fan-in 自己读原轮标记的那一份）。
  // ⛔ 两个键一起返回：调用方 spread 进 `mechOpts` ⇒ 夹具的 argv 与 fan-in 的读取对象必然同源。
  return { suiteCommand: ["bash", scriptFile, "full-suite-runner.ts", "--log-file", suiteLogFile], suiteLogFile };
}

/**
 * 与 `concurrencyAwareSuite` **同一行为契约**，但 argv 是**出厂安装形态**：
 * `["node","--no-warnings","<dir>/dist/full-suite-runner.js","--log-file",<suiteLogFile>]`
 * ——即 `driver-runtime.ts::resolveKernelSibling` 在非源检出里产出、`defaultMechanicalSuiteCommand`
 * 交给恢复阶梯的那一条（gap-suite-recovery-lane-js-dist-detection 的生产输入）。
 *
 * ⚠️ `scriptFile` 的 basename **必须**是 `full-suite-runner.js`（谓词按 basename 锚定），且它住在
 * `<dir>/dist/` 下以保持与安装产物同形。临时目录没有 package.json ⇒ `.js` 按 CommonJS 求值（用 `require`）。
 */
function concurrencyAwareSuiteDist(m, { scriptFile, argvFile, firstLogFile, recoveryLogFile, recoveryExit }) {
  const suiteLogFile = path.join(m.base, "suite.log");
  const script = [
    'const fs = require("node:fs");',
    `const argvFile = ${JSON.stringify(argvFile)};`,
    `const firstLogFile = ${JSON.stringify(firstLogFile)};`,
    `const recoveryLogFile = ${JSON.stringify(recoveryLogFile)};`,
    `const recoveryExit = ${recoveryExit};`,
    "const argv = process.argv.slice(2);",
    'fs.appendFileSync(argvFile, `${argv.join(" ")}\\n`);',
    "let logFile = null;",
    'for (let i = 0; i < argv.length; i++) { if (argv[i] === "--log-file") logFile = argv[i + 1]; }',
    'if (!logFile) { process.stderr.write("fixture: no --log-file in argv\\n"); process.exit(3); }',
    'const isRecovery = argv.includes("--lane-count");',
    'fs.writeFileSync(logFile, fs.readFileSync(isRecovery ? recoveryLogFile : firstLogFile, "utf8"));',
    "process.exit(isRecovery ? recoveryExit : 1);",
  ].join("\n");
  fs.mkdirSync(path.dirname(scriptFile), { recursive: true });
  fs.writeFileSync(scriptFile, `${script}\n`, "utf8");
  return { suiteCommand: ["node", "--no-warnings", scriptFile, "--log-file", suiteLogFile], suiteLogFile };
}

/** **恢复轮**收到的旗标（每个恢复轮一行，由夹具的假 runner 落盘；文件不存在 ⇒ 空，⛔ 不是「读失败」）。
 *  谓词是 `--lane-count`：恢复轮的 argv 由 `recoverySuiteCommand` 构造 ⇒ **恒**带这一对（那正是「降了一档」
 *  的机械定义），而原轮的 argv 不带它 —— 夹具的 base 现在（生产同形地）带 `--log-file`，故不能再靠
 *  「非空行」来区分轮次。⚠️ 零读数时谓词必须对着**已知为真**的样本干跑一次（`AC13(a)` ② 里有这条对照）。 */
function recoveryRoundsSeen(argvFile) {
  if (!fs.existsSync(argvFile)) return [];
  return fs.readFileSync(argvFile, "utf8").trim().split("\n").filter((l) => l.includes("--lane-count"));
}

/** 若干轮 argv 里 `--lane-count` 的值。⛔ 不整行 deepEqual：argv 现在还带**本档自己的**
 *  `--log-file <本档路径>`（路径含随机 attempt 后缀）⇒ 整行比较会退化成「钉死一个随机串」。 */
function laneCountsOf(lines) {
  return lines.map((l) => /--lane-count (\d+)/.exec(l)?.[1] ?? null);
}

/** 某轮 argv 里 `--log-file` 的值 —— 即**该轮结构化日志的真正落点**（本档自己那份，⛔ 不是原轮那份）。 */
function logFileOf(line) {
  return /--log-file (\S+)/.exec(line)?.[1] ?? null;
}

/** 一次 suite 轮次收到的 argv（`$*` 按空格切开；夹具的路径里无空格）。 */
function argvTokensOf(line) {
  return line.split(/\s+/).filter(Boolean);
}

/** 某个 runId 的共享 step trace 事件。 */
function trackedSteps(repo, runId) {
  const p = path.join(repo, ".quay", "fan-in-step-trace.jsonl");
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.runId === runId);
}

test("unit — the recovery ladder is DECLARED and bounded; the step-down is computed from the ROUND'S OWN concurrency (⛔ not a guessed default), and an unreadable concurrency never flattens to an empty step list", () => {
  // 梯子降序、有界，地板是最后一项（AC13 的「floor concurrency N」）。
  assert.ok(SUITE_RECOVERY_CONCURRENCY_LADDER.length >= 2, "a step-down ladder needs ≥2 declared rungs");
  for (let i = 1; i < SUITE_RECOVERY_CONCURRENCY_LADDER.length; i++) {
    assert.ok(SUITE_RECOVERY_CONCURRENCY_LADDER[i] < SUITE_RECOVERY_CONCURRENCY_LADDER[i - 1], "the ladder is strictly descending");
  }
  assert.equal(suiteRecoveryFloor(), SUITE_RECOVERY_CONCURRENCY_LADDER[SUITE_RECOVERY_CONCURRENCY_LADDER.length - 1]);

  // 原轮并发 64 ⇒ 严格更低的档，降序（下一档 48 排最前）。原轮并发 16（= 地板）⇒ 空序列。
  assert.deepEqual(recoveryConcurrencySteps(64), [48, 32, 16]);
  assert.deepEqual(recoveryConcurrencySteps(48), [32, 16]);
  // gap-suite-oom-lane-scaled-ladder-floor-32-no-lower-rung 的正面判据：32 车道的原轮**必须**还有
  // 一个更低的档（旧梯子 [64,48,32] 在这里返回 []，恰好把「溢出点」伪装成「没有更低的档」）。
  assert.deepEqual(recoveryConcurrencySteps(32), [16], "a 32-lane round still has a declared rung BELOW the OOM point");
  assert.deepEqual(recoveryConcurrencySteps(16), [], "already at the floor ⇒ no lower declared rung exists");
  // 三态：**读不到原轮并发**（`unknown`）⇒ 整条梯子，⛔ 不是空序列 —— 空序列会被读成「无需恢复」。
  assert.deepEqual(recoveryConcurrencySteps(null), [...SUITE_RECOVERY_CONCURRENCY_LADDER]);

  // AC10 — 恢复 argv = 同一条 suite 命令 + runner 的既有并发旋钮（`--lane-count <n>`），runner 的
  // REPLACE splice 再把同一个值作为 `--test-concurrency=<n>` 交给真正的 suite 入口 `bash scripts/test.sh`。
  const runnerCmd = ["node", "--no-warnings", "/x/plugin/scripts/full-suite-runner.ts", "--buckets", "gap-mfh"];
  // base 未带 `--log-file` ⇒ 追加一份**本档自己的**（否则那档的结构化字会写进 runner 的缺省日志
  // `<state-dir>/full-suite.log`，而调用方读的是它自己那份 ⇒ 恒空）。
  assert.deepEqual(
    recoverySuiteCommand(runnerCmd, 48, "/tmp/rec-48.log"),
    [...runnerCmd, "--log-file", "/tmp/rec-48.log", "--lane-count", "48"],
  );
  // base 带了（生产路径恒带：resolveMechanicalSuiteCommand 的 `--log-file <suiteLogFile>`）⇒ **就地替换**。
  // ⛔ 不是追加：runner 用 `flagValue`（`argv.indexOf(name)`）读旗标 ⇒ **取第一份**，追加一份新的等于没换
  // （静默保留原轮路径 —— 正是本任务要修的那条缺陷）。
  const recArgv = recoverySuiteCommand(
    ["node", "--no-warnings", "/x/plugin/scripts/full-suite-runner.ts", "--buckets", "gap-mfh", "--log-file", "/tmp/original.log", "--run-id", "r1"],
    48, "/tmp/rec-48.log",
  );
  assert.deepEqual(recArgv, [
    "node", "--no-warnings", "/x/plugin/scripts/full-suite-runner.ts", "--buckets", "gap-mfh",
    "--log-file", "/tmp/rec-48.log", "--run-id", "r1", "--lane-count", "48",
  ]);
  assert.equal(recArgv.filter((a) => a === "--log-file").length, 1, "exactly ONE --log-file (flagValue takes the FIRST match)");
  assert.ok(!recArgv.includes("/tmp/original.log"), "the ORIGINAL round's log path is gone from the recovery argv");
  // 单 token 形态 `--log-file=<path>`：`flagValue` 按精确串相等查（`indexOf("--log-file")`）⇒ 它**认不出**
  // 这个形态。就地改写成 `--log-file=<logFile>` 等于让 runner 退回缺省路径、而调用方读本档那份 —— 同一条
  // 缺陷换个马甲。故整条丢掉、改以空格形态给一份（⛔ 不是就地改写）。
  const eqArgv = recoverySuiteCommand(
    ["node", "--no-warnings", "/x/plugin/scripts/full-suite-runner.ts", "--buckets", "gap-mfh", "--log-file=/tmp/original.log"],
    48, "/tmp/rec-48.log",
  );
  assert.deepEqual(eqArgv, [
    "node", "--no-warnings", "/x/plugin/scripts/full-suite-runner.ts", "--buckets", "gap-mfh",
    "--log-file", "/tmp/rec-48.log", "--lane-count", "48",
  ], "the `=` form is dropped and re-emitted in the space form flagValue actually parses");
  assert.ok(!eqArgv.some((a) => a.startsWith("--log-file=")), "⛔ never re-emit a form the runner cannot read");
  // 接线不变式：空路径会让本轮回到「runner 写一处、调用方读另一处」⇒ 抛出，⛔ 不静默产出一条指向错文件的 argv。
  assert.throws(() => recoverySuiteCommand(runnerCmd, 48, ""), /recLogFile is required/);
  assert.equal(
    spliceConcurrency("bash scripts/test.sh --buckets gap-mfh", 48),
    "bash scripts/test.sh --buckets gap-mfh --test-concurrency=48",
    "the SAME value really does reach the real suite entry as --test-concurrency=<n> (existing splice)",
  );
  // 非 runner 形态没有已知的并发旋钮 ⇒ null（调用方记独立 token，⛔ 不伪造「已降档」）。
  assert.equal(recoverySuiteCommand(["bash", "-c", "true"], 48), null);
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-recovery-lane-js-dist-detection — 出厂安装形态下恢复阶梯**结构性不可用**。
//
// 缺陷：谓词只认 `full-suite-runner\.ts$`，而出厂安装里 `resolveKernelSibling`（driver-runtime.ts）
// 把 runner 解析成 `scripts/dist/full-suite-runner.js` ⇒ `recoverySuiteCommand` 恒 null ⇒ 每个
// hang/incomplete/OOM 轮直接记 `suite-recovery-unsupported`、一次恢复轮也不跑（claudecodeui 实测 3 轮：
// 2026-10-29 / 2026-11-03 / 2026-12-11）。
// ⛔ 本簇**不放松**「非 runner ⇒ null」：那正是 `delegated` / `loop.test_command` 的可区分态（硬规则 3b）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════
test("AC1/AC2 unit — the runner predicate accepts BOTH delivery forms (source `.ts` / installed `dist/*.js`) on the BASENAME, and a non-runner command still yields null (a distinct, non-degradeable token)", () => {
  // AC1 — 安装形态 argv 逐字取自 driver-runtime.ts resolveKernelSibling 的产出形状：
  // `["node","--no-warnings","<plugin>/scripts/dist/full-suite-runner.js", …]`。
  const installedArgv = ["node", "--no-warnings", "/x/plugin/scripts/dist/full-suite-runner.js", "--buckets", "gap-x", "--log-file", "/tmp/orig.log"];
  const rec = recoverySuiteCommand(installedArgv, 48, "/tmp/rec-48.log");
  assert.ok(rec !== null, "⛔ pre-fix this was null ⇒ the installed form got zero recovery rounds");
  assert.deepEqual(
    rec,
    ["node", "--no-warnings", "/x/plugin/scripts/dist/full-suite-runner.js", "--buckets", "gap-x", "--log-file", "/tmp/rec-48.log", "--lane-count", "48"],
    "the dist argv is retargeted exactly like the source form: own --log-file, then --lane-count <n>",
  );
  assert.equal(rec[rec.indexOf("--lane-count") + 1], "48");
  assert.ok(!rec.includes("/tmp/orig.log"), "the original round's log path is gone");
  // Windows separator form stays basename-anchored (the `[\\/]` half of the predicate).
  const winArgv = ["node", "--no-warnings", "C:\\plug\\scripts\\dist\\full-suite-runner.js", "--log-file", "/tmp/orig.log"];
  assert.notEqual(recoverySuiteCommand(winArgv, 32, "/tmp/rec-32.log"), null, "a Windows-separated dist path is still runner form");
  // 源码形态（本仓库）照旧命中 —— 既有 `.ts` 用例已逐字钉死，这里补一条两种形态并存的对照。
  assert.notEqual(recoverySuiteCommand(["node", "--no-warnings", "/x/plugin/scripts/full-suite-runner.ts", "--log-file", "/tmp/orig.log"], 48, "/tmp/rec-48.log"), null);

  // AC2 — 非 runner 形态仍必须**可区分地**返回 null（⛔ 不是「任意 .js 都认」）。
  assert.equal(recoverySuiteCommand(["bash", "-c", "cd /w && npm test"], 48, "/tmp/rec-48.log"), null, "a delegated shell command has no known concurrency knob");
  assert.equal(recoverySuiteCommand(["node", "--no-warnings", "/x/plugin/scripts/some-other-runner.js"], 48, "/tmp/rec-48.log"), null, "a DIFFERENT .js is not the runner (the predicate is anchored, not `.js`-wide)");
  // basename 锚定的两半：前缀不同 / 后缀不同都不命中。
  assert.equal(recoverySuiteCommand(["node", "/x/scripts/xfull-suite-runner.js"], 48, "/tmp/rec-48.log"), null, "the anchor needs a path separator (or string start)");
  assert.equal(recoverySuiteCommand(["node", "/x/scripts/full-suite-runner.ts.bak"], 48, "/tmp/rec-48.log"), null, "…and the basename must END with the runner name");
});

test("AC12 unit — the recovery reading is a FOUR-WAY SHAPE: only `complete-red` carries a failure set, so an OOM/missing record is STRUCTURALLY unable to reach the signature comparator (a mixed log keeps only the real failure)", () => {
  const run = (exitCode) => ({ outcome: exitCode === 0 ? "done" : "red", exitCode, signalCode: null, hungByWatchdog: false, startedAt: "t", finishedAt: "t", durationMs: 0, error: null, pid: null });
  const real = "__PERFILE__ duration_ms=10 plugin/test/existing-red.test.mjs passed=false end_ms=20";
  const oomMarker = formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 579, missing: 0, oomKill: 3, files: [] });

  // 完整 + 退出 0 ⇒ certified，带**它自己的**完整性读数。
  const c = classifyRecoveryRound(run(0), planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 }), 48, null);
  assert.equal(c.kind, "certified");
  assert.equal(c.plan.laneCount, 48);

  // 完整 + 真红 ⇒ **唯一**带 failures 的形状。
  const r = classifyRecoveryRound(run(1), `${planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 })}\n${real}\n`, 48, null);
  assert.equal(r.kind, "complete-red");
  assert.ok("failures" in r, "only this variant carries a failure set (the comparator's input type)");

  // 同一条**真签名** + 一条 **OOM 标记** ⇒ 落进 `incomplete`：**没有** failures 字段。
  const mixed = classifyRecoveryRound(
    run(1),
    `${planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 3, laneCount: 48, completeness: "not-evaluated" })}\n${real}\n${oomMarker}\n`,
    48, null,
  );
  assert.equal(mixed.kind, "incomplete", "the marker wins: an OOM round is never a comparable red set");
  assert.ok(!("failures" in mixed), "⛔ the incomplete variant has NO failure field — the signature comparator is unreachable from here (by shape, ⛔ not by convention)");

  // 被看门狗杀 ⇒ no-conclusion（⛔ 与「跑了且红」不同形）。
  assert.equal(classifyRecoveryRound({ ...run(null), hungByWatchdog: true }, "x", 48, null).kind, "no-conclusion");
});

test("AC2/AC3/AC4 — a recovery rung reads the log ITS OWN argv names (⛔ not the original round's): the pre-fix argv reads `log-unreadable` off a rung that REALLY wrote a complete, zero-OOM verdict; the fixed argv reads that same verdict out; a rung that genuinely writes nothing still says `log-unreadable`", async (t) => {
  const m = makeMechRepo("rec-wiring");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-wiring-"));
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });

  // 原轮那份日志 = 恢复 argv 里 `--log-file` 的**初始值**（生产：`resolveMechanicalSuiteCommand` 的
  // `--log-file <suiteLogFile>`，而那份正是 fan-in 读原轮标记的那一份）。
  const originalLog = path.join(dir, "original.log");
  const verdictFile = path.join(dir, "verdict.txt");
  fs.writeFileSync(verdictFile, `${planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 })}\n`);

  /** 照抄**真 runner** 契约的假 runner：把自己那份结构化日志写进**它自己 argv 的 `--log-file`**，⛔ 不写
   *  stdout（真 runner：`full-suite-runner.ts:2227` 取 `flagValue(argv,"--log-file")` → `:4157`
   *  `fs.appendFileSync(logFile, SUITE-PLAN …)`；全文件零 `process.stdout.write`）。`writes:false` = 那一档
   *  真的什么都没写出来（AC4 的「真读不到」半边）。 */
  const mkRunner = (tag, { writes }) => {
    const scriptFile = path.join(dir, `runner-${tag}.sh`);
    fs.writeFileSync(scriptFile, [
      "set -u",
      "shift",
      'logfile=""; prev=""',
      'for a in "$@"; do',
      '  if [ "$prev" = "--log-file" ]; then logfile="$a"; fi',
      '  prev="$a"',
      "done",
      writes ? `if [ -n "$logfile" ]; then cat ${JSON.stringify(verdictFile)} > "$logfile"; fi` : ":",
      "exit 0",
    ].join("\n") + "\n", "utf8");
    return scriptFile;
  };

  const runRung = (argv, logFile) =>
    spawnSuiteAndWait({ slotBase: m.slotBase, slotLib: SLOT_LIB, suiteCommand: argv, logFile, silenceMs: FIXTURE_SUITE_SILENCE_MS });

  // ── ① 修复前（负控制）────────────────────────────────────────────────────────────────────────────
  // 逐字 = 本任务基线 c94783e0e 的 `recoverySuiteCommand`（`return [...base, "--lane-count", String(n)];`）：
  // argv 原样沿用 `--log-file <originalLog>`。⛔ 生产代码里没有这份拷贝（生产是带 recLogFile 的三参版本），
  // 它唯一的职责就是让「修复前」这个读数可以被**当场取出**，而不是靠一句「它以前是坏的」。
  const runnerFile = mkRunner("shared", { writes: true });
  const base = ["bash", runnerFile, "full-suite-runner.ts", "--log-file", originalLog];
  const preFixArgv = [...base, "--lane-count", "48"];
  const preLogFile = path.join(dir, "recovery-48-prefix.log");
  const preRun = await runRung(preFixArgv, preLogFile);
  const preReading = classifyRecoveryRound(preRun, fs.existsSync(preLogFile) ? fs.readFileSync(preLogFile, "utf8") : "", 48, null);
  assert.equal(preRun.exitCode, 0, "the rung itself RAN FINE (this is not a crash / spawn failure)");
  assert.equal(preReading.kind, "no-conclusion", "⛔ pre-fix: a complete, zero-OOM rung is reported as having NO conclusion");
  assert.equal(preReading.reason, "log-unreadable", "…the token was exactly `log-unreadable` (the production symptom)");
  // …而那一档**确实**写出了一份完整、零 OOM 的结论 —— 只是写在了 argv 指的那份（原轮那份）上。
  assert.match(
    fs.readFileSync(originalLog, "utf8"),
    /SUITE-PLAN .*planned=579 terminal=579 missing=0 .*oomKill=0/,
    "the rung's verdict EXISTS on disk (complete, oomKill=0) — the classifier was reading a DIFFERENT file, not a missing verdict",
  );

  // ── ② 修复后：同一条命令、同一个假 runner，只有 argv 由真函数给出 ──────────────────────────────────
  fs.rmSync(originalLog, { force: true });
  const fixedLogFile = path.join(dir, "recovery-48-fixed.log");
  const fixedArgv = recoverySuiteCommand(base, 48, fixedLogFile);
  assert.deepEqual(fixedArgv, ["bash", runnerFile, "full-suite-runner.ts", "--log-file", fixedLogFile, "--lane-count", "48"]);
  const fixedRun = await runRung(fixedArgv, fixedLogFile);
  const fixedReading = classifyRecoveryRound(fixedRun, fs.readFileSync(fixedLogFile, "utf8"), 48, null);
  assert.equal(fixedReading.kind, "certified", "the SAME rung, same fixture, is now read as a certified round");
  assert.deepEqual(
    { planned: fixedReading.plan.planned, terminal: fixedReading.plan.terminal, missing: fixedReading.plan.missing, oomKill: fixedReading.plan.oomKill },
    { planned: 579, terminal: 579, missing: 0, oomKill: 0 },
    "…on ITS OWN real counts (planned==terminal, oomKill==0) — AC3's post-fix reading",
  );
  assert.ok(!fs.existsSync(originalLog), "⛔ the fixed rung no longer writes into the original round's log at all");

  // ── ③ AC4（硬规则 3b 的另一个方向）：那一档**真的**什么都没写出 ⇒ 仍然 `log-unreadable` ──────────────
  const silentFile = mkRunner("silent", { writes: false });
  const silentLogFile = path.join(dir, "recovery-48-silent.log");
  const silentRun = await runRung(
    recoverySuiteCommand(["bash", silentFile, "full-suite-runner.ts", "--log-file", originalLog], 48, silentLogFile),
    silentLogFile,
  );
  const silentReading = classifyRecoveryRound(silentRun, fs.existsSync(silentLogFile) ? fs.readFileSync(silentLogFile, "utf8") : "", 48, null);
  assert.equal(silentRun.exitCode, 0, "the silent rung also ran fine");
  assert.equal(silentReading.kind, "no-conclusion", "a rung that really produced no verdict is NEVER read as one");
  assert.equal(silentReading.reason, "log-unreadable", "…and it keeps its own distinct token (⛔ not folded into 「certified」)");
});

test("AC10/AC11 — an incomplete round triggers EXACTLY ONE independent, full, lower-concurrency recovery re-run on the SAME tree; a clean recovery is certified on ITS OWN counts (negative control: a recovery that is itself incomplete is NOT landed)", async (t) => {
  const named = "plugin/test/flaky-under-load.test.mjs";
  const scenario = (tag, recoveryIncomplete) => {
    const m = makeMechRepo(tag);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rec-${tag}-`));
    const argvFile = path.join(dir, "argv.txt");
    const firstLogFile = path.join(dir, "first.log");
    const recoveryLogFile = path.join(dir, "recovery.log");
    // 原轮：579 计划 / 只有 65 个产出终态 / oomKill=4 —— 而**它自己的并发是 64**（降档的起点就是这一行）。
    fs.writeFileSync(firstLogFile, [
      planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 64, completeness: "not-evaluated" }),
      formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [named] }),
      "",
    ].join("\n"));
    // 恢复轮：**它自己的**读数。干净那半 = 无 incomplete 标记 + 独立退出 0；不干净那半 = 又是 incomplete。
    const recoveryLines = recoveryIncomplete
      ? [planLine({ planned: 579, terminal: 100, missing: 479, oomKill: 2, laneCount: 48, completeness: "not-evaluated" }),
         formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 100, missing: 479, oomKill: 2, files: [named] }),
         ""]
      : [planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 }), ""];
    fs.writeFileSync(recoveryLogFile, recoveryLines.join("\n"));
    return { m, dir, argvFile, ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: recoveryIncomplete ? 1 : 0 }) };
  };

  // ① 干净恢复 ⇒ 认证落地。
  const ok = scenario("rec-ok", false);
  t.after(() => { rmSafe(ok.m.base); fs.rmSync(ok.dir, { recursive: true, force: true }); });
  const r = await runMechanicalFanIn(mechOpts(ok.m, "mfi-rec-ok", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-ok", rerunCommand: ["bash", "-c", "exit 0"],
    suiteCommand: ok.suiteCommand, suiteLogFile: ok.suiteLogFile,
  }));
  assert.equal(r.outcome, "landed", `a clean recovery round at the lower concurrency certifies landing (step=${r.step} reason=${r.reason})`);

  // AC10 — **恰好一次**恢复，且发的是**下一档更低的值**（48），⛔ 不是原档、也不是随便一个数。
  const seen = recoveryRoundsSeen(ok.argvFile);
  assert.deepEqual(laneCountsOf(seen), ["48"], "exactly ONE recovery re-run (bounded, ⛔ not a loop) at the NEXT declared lower value");
  // AC2（本条缺陷的正面判据）——那一轮的 argv 里 `--log-file` 指的**不是**原轮那份，而是它**自己**那份
  // （`...<runId>~recovery-48-<attempt>.log`）：runner 的结构化字与 `classifyRecoveryRound` 的读取对象
  // 因此是同一个路径。⛔ 「同源」不是靠两份文件内容碰巧一致，而是靠 argv 这一行。
  assert.match(String(logFileOf(seen[0])), /recovery-48-/, "the rung's argv points the runner at THIS rung's own log");
  assert.notEqual(logFileOf(seen[0]), ok.suiteLogFile, "⛔ …and NOT at the original round's log (the defect was exactly this)");
  assert.ok(!argvTokensOf(seen[0]).includes(ok.suiteLogFile), "⛔ the original round's log path is absent from the rung's argv");
  // …而那个值真的到达了真正的 suite 入口（既存 splice；⛔ 不是「又起了一个子进程」）。
  assert.ok(spliceConcurrency("bash scripts/test.sh --buckets gap-mfh", 48).includes("--test-concurrency=48"), "the real entry receives --test-concurrency=48");

  // AC11 — 认证记的是**恢复轮自己的**读数（planned/terminal/missing/oomKill/laneCount），⛔ 不是原轮的。
  const steps = trackedSteps(ok.m.repo, "mfi-rec-ok");
  const certified = steps.find((e) => e.step === "suite-recovery-certified");
  assert.ok(certified, "the recovery's own verdict is traced durably");
  assert.deepEqual(
    { planned: certified.planned, terminal: certified.terminal, missing: certified.missing, oomKill: certified.oomKill, concurrency: certified.concurrency },
    { planned: 579, terminal: 579, missing: 0, oomKill: 0, concurrency: 48 },
  );
  const accepted = steps.find((e) => e.step === "suite-recovery-accepted");
  assert.ok(accepted, "the acceptance records the recovery round's OWN counts");
  assert.equal(accepted.terminal, 579, "…i.e. the RECOVERY's terminal count, not the original round's 65");
  assert.notEqual(accepted.missing, 514, "⛔ the original round's missing count is NOT what got recorded");
  // ⛔ 原轮的 incomplete 判定仍然留痕（原轮本身保持阻塞语义，⛔ 没有被「洗白」）。
  assert.ok(steps.some((e) => e.step === "suite-incomplete"), "the original round's incomplete reading is still recorded");

  // ② 取假负控制：恢复轮**自己又是 incomplete** ⇒ ⛔ 不落地（证明认证来自恢复轮**自己的**读数，
  //    ⛔ 不是「见到标记就放行」）。AC1 已钉死 pre-AC1-9 的旧行为（那份日志会被判 green）。
  const bad = scenario("rec-bad", true);
  t.after(() => { rmSafe(bad.m.base); fs.rmSync(bad.dir, { recursive: true, force: true }); });
  const r2 = await runMechanicalFanIn(mechOpts(bad.m, "mfi-rec-bad", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-bad", rerunCommand: ["bash", "-c", "exit 0"],
    suiteCommand: bad.suiteCommand, suiteLogFile: bad.suiteLogFile,
  }));
  assert.equal(r2.outcome, "red", "a recovery round that is itself incomplete is never certified");
  assert.ok(!laneCountsOf(recoveryRoundsSeen(bad.argvFile)).includes("64"), "⛔ the recovery never re-runs at the ORIGINAL concurrency");
});

test("AC4 — the INSTALLED-form suite argv (`node --no-warnings …/dist/full-suite-runner.js`) really SPAWNS the recovery rung; the same dist fixture under a non-runner basename spawns ZERO (the predicate's other half, not a vacuous reading)", async (t) => {
  const makeDistScenario = (tag) => {
    const m = makeMechRepo(tag);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rec-dist-${tag}-`));
    const argvFile = path.join(dir, "argv.txt");
    const firstLogFile = path.join(dir, "first.log");
    const recoveryLogFile = path.join(dir, "recovery.log");
    // 原轮：与 AC10/AC11 同形 —— 579 计划 / 65 终态 / oomKill=4，原轮并发 64（降档起点）。
    fs.writeFileSync(firstLogFile, [
      planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 64, completeness: "not-evaluated" }),
      formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [] }),
      "",
    ].join("\n"));
    // 恢复轮：完整、零 OOM ⇒ 应在**它自己的**读数上被认证。
    fs.writeFileSync(recoveryLogFile, [planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 }), ""].join("\n"));
    const distDir = path.join(dir, "dist");
    return {
      m, dir, argvFile,
      ...concurrencyAwareSuiteDist(m, {
        scriptFile: path.join(distDir, "full-suite-runner.js"),
        argvFile, firstLogFile, recoveryLogFile, recoveryExit: 0,
      }),
    };
  };

  // ① 安装形态 ⇒ 恢复轮真的被 spawn（修复前 `recoverySuiteCommand` 返回 null ⇒ 0 轮，见任务体的负控制）。
  const ok = makeDistScenario("ok");
  t.after(() => { rmSafe(ok.m.base); fs.rmSync(ok.dir, { recursive: true, force: true }); });
  const r = await runMechanicalFanIn(mechOpts(ok.m, "mfi-rec-dist", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-dist", rerunCommand: ["bash", "-c", "exit 0"],
    suiteCommand: ok.suiteCommand, suiteLogFile: ok.suiteLogFile,
  }));
  assert.equal(r.outcome, "landed", `the installed-form recovery round certifies landing (step=${r.step} reason=${r.reason})`);
  // 安装形态的固定语义穿过了整条链：fan-in 的 argv 是 `node … full-suite-runner.js`，恢复轮仍带 `--lane-count`。
  assert.equal(ok.suiteCommand[0], "node");
  assert.match(ok.suiteCommand[2], /(?:^|[\\/])full-suite-runner\.js$/);
  const seen = recoveryRoundsSeen(ok.argvFile);
  assert.ok(seen.length >= 1, `⛔ pre-fix this was 0 (suite-recovery-unsupported); post-fix the rung really ran: ${JSON.stringify(seen)}`);
  assert.deepEqual(laneCountsOf(seen), ["48"], "…exactly one rung, at the next declared lower value");
  const steps = trackedSteps(ok.m.repo, "mfi-rec-dist");
  assert.equal(steps.filter((e) => e.step === "suite-recovery-unsupported").length, 0, "the installed form never falls into the unsupported branch");
  assert.ok(steps.some((e) => e.step === "suite-recovery-certified"), "…it reaches the certification branch instead");

  // ② 取假对照（同一 dist 夹具、同一条 argv 形状，只有 basename 不同）⇒ 恢复轮 = 0 且记 unsupported。
  //    这条负控制让 ①「≥1」不可能是空转：谓词的另一半仍然对非 runner 可区分地返回 null。
  const notRunner = makeDistScenario("notrunner");
  t.after(() => { rmSafe(notRunner.m.base); fs.rmSync(notRunner.dir, { recursive: true, force: true }); });
  const otherRunner = ["node", "--no-warnings", path.join(notRunner.dir, "dist", "some-other-runner.js"), ...notRunner.suiteCommand.slice(3)];
  fs.copyFileSync(path.join(notRunner.dir, "dist", "full-suite-runner.js"), path.join(notRunner.dir, "dist", "some-other-runner.js"));
  const r2 = await runMechanicalFanIn(mechOpts(notRunner.m, "mfi-rec-dist-nr", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-dist-nr", rerunCommand: ["bash", "-c", "exit 0"],
    suiteCommand: otherRunner, suiteLogFile: notRunner.suiteLogFile,
  }));
  assert.equal(r2.outcome, "red", "a non-runner dist command cannot be retried at a lower concurrency");
  assert.match(String(r2.reason), /recovery unsupported for this suite entry/, "…it keeps its own distinct token");
  // ⚠️ 零读数的配套动作：谓词对**已知为真**的样本（① 的 argvFile）是命中的 —— 已在上面断言 ≥1。
  assert.equal(recoveryRoundsSeen(notRunner.argvFile).length, 0, "⛔ ZERO recovery attempts for a non-runner command");
});

test("AC13(a) — bounded retry: exhausting the declared ladder at its FLOOR blocks with a concrete next step naming that floor (⛔ never the same parameters again); a round already at/below the floor blocks with the distinct exhausted token", async (t) => {
  // ① 原轮并发 64 ⇒ 三档 (48, 32, 16) 都**仍然 incomplete** ⇒ 在地板处阻塞。
  const m = makeMechRepo("rec-floor");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-floor-"));
  const argvFile = path.join(dir, "argv.txt");
  const firstLogFile = path.join(dir, "first.log");
  const recoveryLogFile = path.join(dir, "recovery.log");
  fs.writeFileSync(firstLogFile, [planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 64, completeness: "not-evaluated" }), formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [] }), ""].join("\n"));
  fs.writeFileSync(recoveryLogFile, [planLine({ planned: 579, terminal: 200, missing: 379, oomKill: 3, laneCount: 48, completeness: "not-evaluated" }), formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 200, missing: 379, oomKill: 3, files: [] }), ""].join("\n"));
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });
  const r = await runMechanicalFanIn(mechOpts(m, "mfi-rec-floor", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-floor",
    ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
  }));
  assert.equal(r.outcome, "red", "still incomplete at every declared rung ⇒ stays blocked");
  assert.match(String(r.reason), /recovery exhausted at floor concurrency 16/, "the next step names the FLOOR");
  assert.match(String(r.reason), /needs a code\/config fix/, "…and says what kind of fix is needed (⛔ not 'retry')");
  const seenFloor = recoveryRoundsSeen(argvFile);
  assert.deepEqual(laneCountsOf(seenFloor), ["48", "32", "16"], "each declared rung is tried EXACTLY once, descending, and the sequence then STOPS (⛔ no identical-parameter loop)");
  // 每一档读的都是**它自己**那份日志（⛔ 不是各档共用原轮那份、互相覆写）。
  assert.deepEqual(seenFloor.map(logFileOf).map((f) => /recovery-(\d+)-/.exec(String(f))?.[1]), ["48", "32", "16"], "each rung's argv names ITS OWN log path (the rung number is in it)");
  assert.equal(new Set(seenFloor.map(logFileOf)).size, 3, "the three rungs do NOT share a log file");
  const steps = trackedSteps(m.repo, "mfi-rec-floor");
  assert.ok(steps.some((e) => e.step === "suite-recovery-blocked"), "the exhaustion is traced durably");

  // ② 原轮并发**已经 ≤ 地板** ⇒ 空序列 ⇒ 另一条 token（⛔ 不用同一组参数重试）。
  const m2 = makeMechRepo("rec-norung");
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "rec-norung-"));
  const f2 = path.join(dir2, "first.log");
  fs.writeFileSync(f2, [planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 16, completeness: "not-evaluated" }), formatSuiteIncompleteMarker({ reason: "incomplete", planned: 579, terminal: 65, missing: 514, oomKill: 0, files: [] }), ""].join("\n"));
  t.after(() => { rmSafe(m2.base); fs.rmSync(dir2, { recursive: true, force: true }); });
  const argv2 = path.join(dir2, "argv.txt");
  const r2 = await runMechanicalFanIn(mechOpts(m2, "mfi-rec-norung", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-norung",
    ...concurrencyAwareSuite(m2, { scriptFile: path.join(dir2, "suite.sh"), argvFile: argv2, firstLogFile: f2, recoveryLogFile: f2, recoveryExit: 0 }),
  }));
  assert.equal(r2.outcome, "red", "no lower declared rung ⇒ blocked");
  assert.match(String(r2.reason), /recovery exhausted at floor concurrency 16/, "…with the floor named");
  // ⚠️ 零读数的配套动作：同一条谓词先对着**已知为真**的样本干跑一次（上面 ① 那个 argvFile 里确实有 3 个
  //    恢复轮）——否则「0」与「谓词根本匹配不到任何东西」同形。
  assert.equal(recoveryRoundsSeen(argvFile).length, 3, "positive control: the SAME predicate DOES match real recovery rungs");
  assert.equal(recoveryRoundsSeen(argv2).length, 0, "⛔ ZERO recovery attempts were spawned (no identical-parameter retry)");
});

test("AC13(b) — a file that RAN AND PASSED at the original concurrency and fails at a lower one is a genuine NEW regression: block with its own token, naming the file (⛔ no further step-down, ⛔ no A/B)", async (t) => {
  const passedAt64 = "plugin/test/ran-at-64-and-passed.test.mjs";
  const m = makeMechRepo("rec-newreg");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-newreg-"));
  const argvFile = path.join(dir, "argv.txt");
  const firstLogFile = path.join(dir, "first.log");
  const recoveryLogFile = path.join(dir, "recovery.log");
  // 原轮：并发 64、被 OOM 杀到只剩部分终态；`passedAt64` 在这一轮**跑过且通过**（⇒ 它在分母里）。
  fs.writeFileSync(firstLogFile, [
    planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 64, completeness: "not-evaluated" }),
    formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [] }),
    `__PERFILE__ duration_ms=10 ${passedAt64} passed=true end_ms=20`,
    "",
  ].join("\n"));
  // 恢复轮：**完整**（无 incomplete 标记）但真红，而红点正是那个在 64 下通过的文件。
  fs.writeFileSync(recoveryLogFile, [
    planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 }),
    `__PERFILE__ duration_ms=10 ${passedAt64} passed=false end_ms=20`,
    "",
  ].join("\n"));
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });
  const r = await runMechanicalFanIn(mechOpts(m, "mfi-rec-newreg", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-newreg",
    ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
  }));
  assert.equal(r.outcome, "red", "a new regression at lower concurrency blocks the round");
  assert.match(String(r.reason), /new regression at lower concurrency: plugin\/test\/ran-at-64-and-passed\.test\.mjs/, "the token names the file (its own distinct next-step token)");
  assert.deepEqual(laneCountsOf(recoveryRoundsSeen(argvFile)), ["48"], "⛔ the step-down STOPS here — a new failure must not be hidden by changing parameters");
  const steps = trackedSteps(m.repo, "mfi-rec-newreg");
  assert.equal(steps.filter((e) => e.step === "baseline-red").length, 0, "⛔ the A/B never ran: a new regression is not a baseline-equivalence question");
});

test("AC12 — a COMPLETE-but-red recovery goes to the existing baseline-equivalence, and equivalence ALONE does not permit landing (the candidate's own Touches-relevant tests must also be clean); an OOM/missing record never reaches the signature comparator", async (t) => {
  const redFile = "plugin/test/existing-red.test.mjs";
  const sigLine = `__PERFILE__ duration_ms=10 ${redFile} passed=false end_ms=20`;
  const firstLog = [planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 64, completeness: "not-evaluated" }), formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [] }), ""].join("\n");
  const cleanRecoveryLog = [planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 }), sigLine, ""].join("\n");

  const mkScenario = (tag, { failScopedOnSecondRun }, recoveryLog) => {
    const m = makeMechRepo(tag);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rec12-${tag}-`));
    const argvFile = path.join(dir, "argv.txt");
    const firstLogFile = path.join(dir, "first.log");
    const recoveryLogFile = path.join(dir, "recovery.log");
    const baseRerunLog = path.join(dir, "baseline.log");
    fs.writeFileSync(firstLogFile, firstLog);
    fs.writeFileSync(recoveryLogFile, recoveryLog);
    // 基线重跑：跑出**逐字相同**的失败签名（既存红 ⇒ exempt）。
    fs.writeFileSync(baseRerunLog, `${sigLine}\n`);
    // scoped 门（step 6 必须先绿，否则本轮根本到不了 suite）——`failScopedOnSecondRun` 时**第二次**
    // 调用才红，用来单独验证 AC12 的「等价本身不足以上床」这半边。
    const gateMarker = path.join(dir, "gate-ran.once");
    const gateScript = path.join(dir, "scoped-gate.sh");
    fs.writeFileSync(gateScript, [
      "set -u",
      'if [ ! -f "$1" ]; then touch "$1"; exit 0; fi',
      failScopedOnSecondRun ? "exit 1" : "exit 0",
    ].join("\n") + "\n");
    return {
      m, dir,
      ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
      rerunCommand: ["bash", "-c", `cat ${JSON.stringify(baseRerunLog)}`],
      scopedGateCommand: ["bash", gateScript, gateMarker],
    };
  };

  // ① 与 develop 基线等价 **且** 候选自己的 Touches 相关测试干净（scoped 门绿）⇒ 允许落地。
  const ok = mkScenario("rec12-ok", { failScopedOnSecondRun: false }, cleanRecoveryLog);
  t.after(() => { rmSafe(ok.m.base); fs.rmSync(ok.dir, { recursive: true, force: true }); });
  const r = await runMechanicalFanIn(mechOpts(ok.m, "mfi-rec12-ok", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec12-ok",
    suiteCommand: ok.suiteCommand, suiteLogFile: ok.suiteLogFile,
    rerunCommand: ok.rerunCommand, scopedGateCommand: ok.scopedGateCommand,
    baselineProvisionCommand: null,
  }));
  assert.equal(r.outcome, "landed", `baseline-equivalent + Touches clean ⇒ lands (step=${r.step} reason=${r.reason})`);
  const okSteps = trackedSteps(ok.m.repo, "mfi-rec12-ok");
  const exempt = okSteps.find((e) => e.step === "suite-recovery-baseline-exempt");
  assert.ok(exempt, "the AC12 verdict is traced durably");
  assert.equal(exempt.ok, true);
  // AC12 — **两臂的真实计数**都落痕（⛔ 不是只在 prose 里断言）。
  assert.equal(exempt.taskFiles, 1, "the recovery arm's real count");
  assert.equal(exempt.baselineFiles, 1, "the baseline arm's real count");

  // ② 等价**本身**不足以上床：候选自己的 Touches 相关测试**不干净** ⇒ 阻塞（新的独立 token）。
  const bad = mkScenario("rec12-bad", { failScopedOnSecondRun: true }, cleanRecoveryLog);
  t.after(() => { rmSafe(bad.m.base); fs.rmSync(bad.dir, { recursive: true, force: true }); });
  const r2 = await runMechanicalFanIn(mechOpts(bad.m, "mfi-rec12-bad", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec12-bad",
    suiteCommand: bad.suiteCommand, suiteLogFile: bad.suiteLogFile,
    rerunCommand: bad.rerunCommand, scopedGateCommand: bad.scopedGateCommand,
    baselineProvisionCommand: null,
  }));
  assert.equal(r2.outcome, "red", "baseline-equivalent WITHOUT clean Touches-relevant tests must NOT land");
  assert.match(String(r2.reason), /Touches-relevant tests are not clean/, "…and the reason says exactly why (its own token)");

  // ③ **结构**闸：候选日志里同时有一条真签名与一条 OOM 标记 ⇒ 标记先短路（继续降档），⛔ 那条「OOM 点」
  //    永远进不了签名比较器 —— 证据 = 该 runId 下**一条 baseline-red 事件都没有**。
  const mixed = [planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 3, laneCount: 48, completeness: "not-evaluated" }), sigLine, formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 579, missing: 0, oomKill: 3, files: [] }), ""].join("\n");
  const mix = mkScenario("rec12-mixed", { failScopedOnSecondRun: false }, mixed);
  t.after(() => { rmSafe(mix.m.base); fs.rmSync(mix.dir, { recursive: true, force: true }); });
  const r3 = await runMechanicalFanIn(mechOpts(mix.m, "mfi-rec12-mixed", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec12-mixed",
    suiteCommand: mix.suiteCommand, suiteLogFile: mix.suiteLogFile,
    rerunCommand: mix.rerunCommand, scopedGateCommand: mix.scopedGateCommand,
    baselineProvisionCommand: null,
  }));
  assert.equal(r3.outcome, "red", "an OOM-marked recovery round is never certified (⛔ re-running in isolation proves nothing)");
  const mixSteps = trackedSteps(mix.m.repo, "mfi-rec12-mixed");
  assert.equal(mixSteps.filter((e) => e.step === "baseline-red").length, 0, "⛔ an OOM record NEVER reaches the signature comparator (structural: the marker path `continue`s before the A/B)");
  assert.ok(mixSteps.some((e) => e.step === "suite-recovery" && e.reason === "oom-killed"), "the OOM marker IS what short-circuited (positive control for the zero above)");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-meta-classifyrecoveryround — 恢复阶梯的第五种形态：**本轮没跑**（被 runner 拒绝）。
// 生产实测（2026-11-06T09:20:48Z，gap-goal-driver-filing-ledger 的 recovery-16）：333 字节的恢复轮日志
// 整份只有一行 `SUITE-NOT-RUN branch=resource-gate-wait`，进程 3.4 秒后以 1 退出。旧分类器（只看
// watchdog / spawnFailed / 空日志三态）把它判成 `complete-red` ⇒ 喂进 A/B ⇒
// `baseline-equivalence not evaluable — needs a code fix`：一次**过载拒绝**被指成受害任务自己的代码缺陷。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

test("gap-meta-classifyrecoveryround AC — a recovery log carrying ONLY SUITE-NOT-RUN is NEITHER complete-red NOR certified: it lands on a named `not-run` reading that carries the refusal branch (⛔ and the A/B comparator cannot reach it); the PRE-FIX classifier is re-run verbatim on the SAME log as the falsification arm", () => {
  // 生产原文（逐字，仅截短了过载数字后的长句）——⛔ 不改成英文模板：这条标记的 reason 里合法地含
  // 空格/破折号/中文标点，「(\\S+) 切」正是会让读数退化成第一个词的形态。
  const prodLog =
    '[full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait ts=2026-11-06T09:20:48.929Z ' +
    'reason="resource gate says WAIT — => WAIT: 过载窗口（load 396.68 >= nproc×2≈256）" — no test was executed by this round\n';
  const run = (exitCode) => ({ outcome: exitCode === 0 ? "done" : "red", exitCode, signalCode: null, hungByWatchdog: false, startedAt: "t", finishedAt: "t", durationMs: 3400, error: null, pid: 1 });

  // ── ① 判据本体 ────────────────────────────────────────────────────────────────────────────────────
  const r = classifyRecoveryRound(run(1), prodLog, 16, null);
  assert.equal(r.kind, "not-run", "被拒轮必须落在一个**具名的**「本轮未运行」取值上（⛔ complete-red）");
  assert.equal(r.refusal.branch, "resource-gate-wait", "…并**带出拒绝分支名**（判词据此指名被哪条闸拒的）");
  assert.match(String(r.refusal.reason), /过载窗口/, "reason 取到整段（JSON 字符串里的空格/破折号不被 (\\S+) 截断）");
  assert.ok(!("failures" in r), "⛔ `not-run` 变体没有签名字段 —— A/B 比较器**结构上**拿不到它（⛔ 不是靠约定）");
  // 更坏的那一半（AC 明写）：一个**没跑**的轮次绝不能被当成绿。拒绝分支今天恒 exit 1，但分类不看退出码。
  assert.equal(classifyRecoveryRound(run(0), prodLog, 16, null).kind, "not-run", "以 0 退出的拒绝轮也 ⛔ 不是 certified（没跑当绿）");

  // ── ② 取假（硬规则 4 的对照臂）——同一份日志、同一份 run，交给**修复前**的分类器 ──────────────────
  // 逐字 = 基线 098f2d178 的 `classifyRecoveryRound` 判定链（不含新加的 not-run 分支）。它的唯一职责是
  // 让「修复前是红的」这个读数**当场可取出**，⛔ 不是靠一句历史断言。
  const preFix = (rr, logText) => {
    if (rr.hungByWatchdog || rr.spawnFailed === true || String(logText ?? "") === "") return "no-conclusion";
    if (extractSuiteIncompleteMarker(logText) !== null) return "incomplete";
    if (rr.exitCode === 0) return "certified";
    return "complete-red";
  };
  assert.equal(preFix(run(1), prodLog), "complete-red", "修复前：一次**过载拒绝**被判成 complete-red（随后进 A/B ⇒ `not evaluable — needs a code fix`）");

  // ── ③ 负控制：真红 / 真绿 / 真读不懂 都**不被**新取值吞掉 ─────────────────────────────────────────
  const real = "__PERFILE__ duration_ms=10 plugin/test/existing-red.test.mjs passed=false end_ms=20";
  assert.equal(
    classifyRecoveryRound(run(1), `${planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 })}\n${real}\n`, 48, null).kind,
    "complete-red",
    "跑了且真红 ⇒ 仍是 complete-red（⛔ 不把真红读成「没跑」）",
  );
  assert.equal(
    classifyRecoveryRound(run(0), planLine({ planned: 579, terminal: 579, missing: 0, oomKill: 0, laneCount: 48 }), 48, null).kind,
    "certified",
    "跑了且全绿 ⇒ 仍是 certified",
  );
  // runner 连标记都没写出来（0 字节）⇒ 仍走既有的 `log-unreadable`：⛔ 「明知没跑」与「读不懂」不压平。
  const unreadable = classifyRecoveryRound(run(1), "", 16, null);
  assert.equal(unreadable.kind, "no-conclusion");
  assert.equal(unreadable.reason, "log-unreadable");
});

test("gap-meta-classifyrecoveryround — the CONSUMER half: every rung of the recovery ladder being REFUSED by the resource gate must end as a `NOT run (refused)` verdict naming the branch, ⛔ never `needs a code fix` (and the ladder stays bounded)", async (t) => {
  // 原轮：完整跑过但 OOM 掉 514/579 文件 ⇒ 进恢复阶梯（起点 = 它自己的 laneCount=64 ⇒ 档位 48/32/16）。
  const m = makeMechRepo("rec-refused");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rec-refused-"));
  const argvFile = path.join(dir, "argv.txt");
  const firstLogFile = path.join(dir, "first.log");
  const recoveryLogFile = path.join(dir, "recovery.log");
  fs.writeFileSync(firstLogFile, [
    planLine({ planned: 579, terminal: 65, missing: 514, oomKill: 4, laneCount: 64, completeness: "not-evaluated" }),
    formatSuiteIncompleteMarker({ reason: "oom-killed", planned: 579, terminal: 65, missing: 514, oomKill: 4, files: [] }),
    "",
  ].join("\n"));
  // **每一档**恢复轮都被资源闸拒绝：一行 SUITE-NOT-RUN，一个测试也没跑（退出码 1，与生产一致）。
  fs.writeFileSync(recoveryLogFile, [
    '[full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait ts=2026-11-06T09:20:48.929Z ' +
      'reason="resource gate says WAIT — => WAIT: 过载窗口（load 396.68 >= nproc×2≈256）" — no test was executed by this round',
    "",
  ].join("\n"));
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });

  const r = await runMechanicalFanIn(mechOpts(m, "mfi-rec-refused", {
    task: "gap-mfh", perSuiteRunId: "mfi-rec-refused",
    ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
  }));

  assert.equal(r.outcome, "red", "一个测试也没跑的恢复轮 ⛔ 不能落地（也没跑当绿）");
  // 判词：说「没跑（被拒）」+ 分支名。⛔ 不得说「needs a code fix」——那正是本任务要消灭的误指。
  assert.match(String(r.reason), /recovery round NOT run \(refused at concurrency \d+\)/, "the verdict says the rung did NOT run (its own token)");
  assert.match(String(r.reason), /branch=resource-gate-wait/, "…and names the refusing branch");
  assert.match(String(r.reason), /NOT evidence of a code defect/, "…and explicitly does not blame the task's code");
  assert.doesNotMatch(String(r.reason), /needs a code(\/config)? fix/, "⛔ 不再把一次过载拒绝说成需要改代码");
  // ⛔ 也不得与「跑了且红」同形（那会把 A/B 指向一个从没产生的失败签名）。
  assert.doesNotMatch(String(r.reason), /baseline-equivalence not evaluable/, "⛔ 不进 A/B 判词（没有任何失败签名可比）");

  // 梯子仍然有界：每一档恰好试一次、降序、然后停（⛔ 不用同一组参数无限重试）。
  const seen = recoveryRoundsSeen(argvFile);
  assert.deepEqual(laneCountsOf(seen), ["48", "32", "16"], "each declared rung is tried EXACTLY once, descending, then the sequence STOPS");

  // 留痕：每一档一条 `suite-recovery` refused 事件（带分支名 + 原始标记行），终局一条 refused 的 blocked 事件。
  const steps = trackedSteps(m.repo, "mfi-rec-refused");
  const refusedSteps = steps.filter((e) => e.step === "suite-recovery" && e.refused === true);
  assert.equal(refusedSteps.length, 3, "每一档的「没跑」都独立留痕（⛔ 只有终局一句总结）");
  assert.deepEqual(refusedSteps.map((e) => e.concurrency), [48, 32, 16], "…各自记自己的档位");
  for (const e of refusedSteps) {
    assert.equal(e.branch, "resource-gate-wait", "…与拒绝分支名");
    assert.match(String(e.refusal), /SUITE-NOT-RUN branch=resource-gate-wait/, "…与生产者写的原始标记行（证据面）");
  }
  const blocked = steps.find((e) => e.step === "suite-recovery-blocked");
  assert.ok(blocked, "终局阻塞留痕");
  assert.equal(blocked.refused, true, "…且标记为「被拒绝」而非「跑完没结论」");
  assert.match(String(blocked.refusal), /SUITE-NOT-RUN/, "…带上拒绝证据");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-incomplete-zero-terminal-not-recovery — `terminal === 0` 是**独立取值**。
//
// 病（生产读数，2026-12-06→13，`.quay/fan-in-step-trace.jsonl` 逐字）：
//   {"event":"step-end","step":"suite-incomplete","task":"gap-build-boundary-in-resident-docs",
//    "reason":"incomplete suite (1081/1081 files)","planned":1081,"terminal":0,"missing":1081,"oomKill":0}
// `1081/1081` = 一个文件都没产终态（suite **根本没跑起来**），与「跑了 90%、被 OOM 杀掉 10%」共用同一句
// `incomplete` ⇒ 被判进按并发猜测的恢复梯，白跑一档（≈2 分钟）后才由 `suite-recovery-blocked` 承认
// 「a deterministic static-check failure, so lowering the suite concurrency cannot change it」。
// 这正是硬规则 3b：两种成因共用一个输出词。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** classifyRecoveryRound 的进程级三态夹具（与既有用例同形）。 */
function classifyRun(exitCode) {
  return { outcome: exitCode === 0 ? "done" : "red", exitCode, signalCode: null, hungByWatchdog: false, startedAt: "t", finishedAt: "t", durationMs: 1000, error: null, pid: 1 };
}

/** 生产形状的「一个终态文件都没有」日志（逐字沿用立案读数里的计数）。 */
function zeroTerminalLog(planned = 1081) {
  return [
    planLine({ planned, terminal: 0, missing: planned, oomKill: 0, laneCount: 64, completeness: "not-evaluated" }),
    formatSuiteIncompleteMarker({ reason: "incomplete", planned, terminal: 0, missing: planned, oomKill: 0, files: [] }),
    "",
  ].join("\n");
}

test("gap-suite-incomplete-zero-terminal-not-recovery AC1 — a `terminal === 0` marker is its OWN reading (`never-started`) and the main path never enters the recovery ladder (⛔ zero `suite-recovery`, one `suite-never-started`; the PRE-FIX classifier is re-run on the SAME log as the falsification arm)", async (t) => {
  // ── ① 判据本体 ────────────────────────────────────────────────────────────────────────────────────
  const zeroLog = zeroTerminalLog();
  const reading = classifyRecoveryRound(classifyRun(1), zeroLog, 64, null);
  assert.equal(reading.kind, "never-started", "terminal=0 ⇒ 独立取值 `never-started`（⛔ 不压平成 incomplete）");
  assert.equal(reading.marker.terminal, 0, "读数原样带出 runner 写的 terminal（⛔ 不补写第二份）");
  assert.equal(reading.marker.planned, 1081);
  assert.equal(reading.marker.missing, 1081);
  assert.ok(!("failures" in reading), "⛔ `never-started` 没有签名字段 —— A/B 比较器结构上拿不到它（同 incomplete）");

  // ── ② 取假（硬规则 4 的对照臂）——同一份日志交给**修复前**的分类链 ────────────────────────────────
  // 逐字 = 修复前的判定链（只有 incomplete 一个取值）。它的唯一职责是让「修复前是错的」这个读数当场可取出。
  const preFix = (rr, logText) => {
    if (rr.hungByWatchdog || rr.spawnFailed === true || String(logText ?? "") === "") return "no-conclusion";
    if (extractSuiteIncompleteMarker(logText) !== null) return "incomplete";
    if (rr.exitCode === 0) return "certified";
    return "complete-red";
  };
  assert.equal(preFix(classifyRun(1), zeroLog), "incomplete", "修复前：terminal=0 与「跑了一部分」同形（⇒ 进恢复梯白跑）");

  // ── ③ 主路径：同一份日志 ⇒ 不进梯，改为 `suite-never-started` ────────────────────────────────────
  // ⚠️ 夹具**必须**用 concurrencyAwareSuite：一条不认 `--lane-count` 的 suite 命令本来就进不了梯
  //（`recoveryUnsupported`），于是「零个 suite-recovery」会是零信息读数。这里夹具的恢复轮日志**也是**
  // terminal=0 —— 修复前它会逐档落进 `incomplete` 分支并各留一条 `suite-recovery`，所以下面的零是可取假的。
  const m = makeMechRepo("zs-zero");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zs-zero-"));
  const argvFile = path.join(dir, "argv.txt");
  const firstLogFile = path.join(dir, "first.log");
  const recoveryLogFile = path.join(dir, "recovery.log");
  fs.writeFileSync(firstLogFile, zeroLog, "utf8");
  fs.writeFileSync(recoveryLogFile, zeroTerminalLog(1081), "utf8");
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });

  const r = await runMechanicalFanIn(mechOpts(m, "mfi-zs-zero", {
    task: "gap-mfh", perSuiteRunId: "mfi-zs-zero",
    ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
  }));

  assert.equal(r.outcome, "red", "一个文件都没跑起来的轮次 ⛔ 不能落地");
  assert.match(String(r.reason), /suite never started \(0\/1081 files\)/, "判词用**新** token（⛔ 不是 `incomplete suite`）");
  assert.doesNotMatch(String(r.reason), /floor concurrency/, "⛔ 不把确定性成因说成并发调参问题");

  const steps = trackedSteps(m.repo, "mfi-zs-zero");
  assert.equal(steps.filter((e) => e.step === "suite-recovery").length, 0, "⛔ 恢复梯一档都不进（suite-recovery 出现次数 = 0）");
  const never = steps.find((e) => e.step === "suite-never-started");
  assert.ok(never, "改为一条 `suite-never-started` 留痕");
  assert.equal(never.planned, 1081, "结构化字段 planned 原样带上");
  assert.equal(never.terminal, 0, "…terminal");
  assert.equal(never.missing, 1081, "…missing");
  // 直接量（硬规则 4b）：一档恢复轮都**没被 spawn**（argv 落盘文件里没有 `--lane-count` 行）。
  assert.deepEqual(recoveryRoundsSeen(argvFile), [], "⛔ 一个恢复轮子进程都没有起来（直接量，不是代理量）");
});

test("gap-suite-incomplete-zero-terminal-not-recovery AC2 — negative control: a PARTIAL run (terminal>0, missing>0) is STILL `incomplete` and STILL walks the recovery ladder (⛔ the new state must not swallow real recovery)", async (t) => {
  // ── ① 判据本体（unit 臂）：90/100 有终态 ⇒ 仍是 incomplete ──────────────────────────────────────
  const partialLog = [
    planLine({ planned: 100, terminal: 90, missing: 10, oomKill: 0, laneCount: 32, completeness: "not-evaluated" }),
    formatSuiteIncompleteMarker({ reason: "incomplete", planned: 100, terminal: 90, missing: 10, oomKill: 0, files: [] }),
    "",
  ].join("\n");
  const reading = classifyRecoveryRound(classifyRun(1), partialLog, 32, null);
  assert.equal(reading.kind, "incomplete", "跑了 90% ⇒ 仍走 `incomplete`（负控制：新态⛔ 不容掉真恢复）");
  assert.equal(reading.marker.terminal, 90);

  // ── ② 消费方（consumer 臂）：同一份日志进 fan-in ⇒ 至少跑一档恢复梯 ────────────────────────────
  const m = makeMechRepo("zs-partial");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zs-partial-"));
  const argvFile = path.join(dir, "argv.txt");
  const firstLogFile = path.join(dir, "first.log");
  const recoveryLogFile = path.join(dir, "recovery.log");
  fs.writeFileSync(firstLogFile, partialLog, "utf8");
  // 恢复轮仍不完整（只是又少跑了一些）⇒ 逐档继续；本用例只要求「梯子真的被走进去了」。
  fs.writeFileSync(recoveryLogFile, [
    planLine({ planned: 100, terminal: 80, missing: 20, oomKill: 0, laneCount: 16, completeness: "not-evaluated" }),
    formatSuiteIncompleteMarker({ reason: "incomplete", planned: 100, terminal: 80, missing: 20, oomKill: 0, files: [] }),
    "",
  ].join("\n"), "utf8");
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });

  const r = await runMechanicalFanIn(mechOpts(m, "mfi-zs-partial", {
    task: "gap-mfh", perSuiteRunId: "mfi-zs-partial",
    ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
  }));

  assert.equal(r.outcome, "red");
  const seen = recoveryRoundsSeen(argvFile);
  assert.ok(seen.length >= 1, `真恢复必须照常跑梯（至少一档），实际收到 ${JSON.stringify(seen)}`);
  assert.deepEqual(laneCountsOf(seen), ["16"], "原轮 laneCount=32 ⇒ 唯一的更低档是 16（声明式梯子不变）");
  const steps = trackedSteps(m.repo, "mfi-zs-partial");
  assert.ok(steps.filter((e) => e.step === "suite-recovery").length >= 1, "trace 里出现至少一档 `suite-recovery`");
  assert.equal(steps.filter((e) => e.step === "suite-never-started").length, 0, "⛔ 真恢复不得被误记成 never-started");
  // 判词仍是 incomplete 家族（⛔ 不是 never-started）。
  assert.match(String(r.reason), /incomplete/);
  assert.doesNotMatch(String(r.reason), /suite never started/);
});

test("gap-suite-incomplete-zero-terminal-not-recovery AC3 — a static-gate failure NEVER enters the ladder (even with terminal=0), and the verdict NAMES the failed checker (failedCheckers non-empty)", async (t) => {
  const staticLine = "STATIC_CHECK_FAILED: it0-split-or-commit-check exit=1";
  const staticLog = [
    staticLine,
    "# suite red static-check",
    planLine({ planned: 1128, terminal: 0, missing: 1128, oomKill: 0, laneCount: 64, completeness: "not-evaluated" }),
    formatSuiteIncompleteMarker({ reason: "incomplete", planned: 1128, terminal: 0, missing: 1128, oomKill: 0, files: [] }),
    "",
  ].join("\n");
  // unit 臂：静态门读数本身（判词的来源）。
  const gate = readStaticGateFailure(staticLog);
  assert.equal(gate.red, true);
  assert.deepEqual(gate.failedCheckers.map((c) => c.name), ["it0-split-or-commit-check"]);

  // consumer 臂：同一份日志 + concurrencyAwareSuite（零个 suite-recovery 才是可取的读数，同 AC1）。
  const m = makeMechRepo("zs-static");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zs-static-"));
  const argvFile = path.join(dir, "argv.txt");
  const firstLogFile = path.join(dir, "first.log");
  const recoveryLogFile = path.join(dir, "recovery.log");
  fs.writeFileSync(firstLogFile, staticLog, "utf8");
  fs.writeFileSync(recoveryLogFile, staticLog, "utf8");
  t.after(() => { rmSafe(m.base); fs.rmSync(dir, { recursive: true, force: true }); });

  const r = await runMechanicalFanIn(mechOpts(m, "mfi-zs-static", {
    task: "gap-mfh", perSuiteRunId: "mfi-zs-static",
    ...concurrencyAwareSuite(m, { scriptFile: path.join(dir, "suite.sh"), argvFile, firstLogFile, recoveryLogFile, recoveryExit: 1 }),
  }));

  assert.equal(r.outcome, "red");
  const steps = trackedSteps(m.repo, "mfi-zs-static");
  assert.equal(steps.filter((e) => e.step === "suite-recovery").length, 0, "静态门红 ⛔ 不进恢复梯（suite-recovery 出现次数 = 0）");
  assert.deepEqual(recoveryRoundsSeen(argvFile), [], "⛔ 一个恢复轮子进程都没有起来");
  const never = steps.find((e) => e.step === "suite-never-started");
  assert.ok(never, "确定性成因留痕");
  assert.equal(never.staticCheck, true, "…标记为静态门红（独立取值）");
  assert.ok(Array.isArray(never.failedCheckers) && never.failedCheckers.length > 0, "…且 failedCheckers 非空（名字 + 退出码）");
  assert.equal(never.failedCheckers[0].name, "it0-split-or-commit-check");
  assert.equal(never.failedCheckers[0].exitCode, 1);
  // 判词（人读面）也点名失败的 checker —— ⛔ 不得只说「never started」。
  assert.match(String(r.reason), /it0-split-or-commit-check/, "判词点名失败的 checker");
  assert.doesNotMatch(String(r.reason), /floor concurrency/, "⛔ 不把确定性静态失败引向并发调参");
  // durable 载体同样非空（needs-human / 续做 prompt 的读者据此不解析措辞）。
  assert.ok(Array.isArray(r.failedCheckers) && r.failedCheckers.length > 0, "mechanical_fan_in.failedCheckers 非空");
});

// ── the named-scope seam + the closing invariant over every deliberate OOM in this file ──────────────
// gap-oom-fixture-unit-naming-and-classifier.

test("unit — the scope-naming seam really reaches the built argv (unset ⇒ the pre-fix auto-named shape)", () => {
  const saved = process.env[SUITE_SCOPE_UNIT_ENV];
  try {
    delete process.env[SUITE_SCOPE_UNIT_ENV];
    const auto = buildSystemdRunArgv("true", DEFAULT_SYSTEMD_RUN_LIMITS);
    assert.equal(auto.some((t) => t === "--unit" || t.startsWith("--unit=")), false, "unset ⇒ systemd auto-names the scope (unchanged behaviour)");
    process.env[SUITE_SCOPE_UNIT_ENV] = `${NEGCTL_OOM_UNIT_PREFIX}seam-unit-test.scope`;
    const named = buildSystemdRunArgv("true", DEFAULT_SYSTEMD_RUN_LIMITS);
    assert.ok(named.includes(`--unit=${NEGCTL_OOM_UNIT_PREFIX}seam-unit-test.scope`), `the seam must land in the argv: ${JSON.stringify(named)}`);
    assert.ok(named.includes("--scope"), "still a plain transient scope (the naming seam changes nothing else)");
    assert.deepEqual(named.filter((t) => !t.startsWith("--unit")), auto, "the ONLY difference is the unit token");
  } finally {
    if (saved === undefined) delete process.env[SUITE_SCOPE_UNIT_ENV];
    else process.env[SUITE_SCOPE_UNIT_ENV] = saved;
  }
});

test(
  "OOM fixture markers — every deliberate OOM in this file named a `quay-negctl-oom-…` scope and printed its marker",
  { skip: systemdRunAvailable() ? false : "not-evaluated: systemd-run --user --scope not usable on this host — no OOM fixture ran, so there is nothing to count" },
  () => {
    assert.equal(
      OOM_FIXTURE_MARKERS.length,
      EXPECTED_OOM_FIXTURE_MARKERS,
      `this file performs ${EXPECTED_OOM_FIXTURE_MARKERS} deliberate OOM(s); got ${JSON.stringify(OOM_FIXTURE_MARKERS.map((m) => m.site))}`,
    );
    for (const m of OOM_FIXTURE_MARKERS) {
      assert.ok(m.unit.startsWith(NEGCTL_OOM_UNIT_PREFIX), `${m.site}: the unit name must carry the classifier's prefix, got ${m.unit}`);
      assert.ok(m.unit.endsWith(".scope"), `${m.site}: a transient scope unit name ends in .scope (got ${m.unit})`);
      if (m.argv) {
        assert.ok(m.argv.includes(`--unit=${m.unit}`), `${m.site}: the spawned argv really carries --unit=${m.unit}: ${JSON.stringify(m.argv)}`);
        assert.ok(m.argv.includes(`MemoryMax=${m.limit}`), `${m.site}: the marker's declared limit is the limit the argv applies (${m.limit})`);
        assert.ok(m.argv.includes("MemorySwapMax=0"), `${m.site}: the control must not escape into swap (else the limit is not what kills it)`);
      } else {
        assert.equal(m.env[SUITE_SCOPE_UNIT_ENV], m.unit, `${m.site}: the runner got the unit through the adapter seam`);
        assert.match(String(m.env.QUAY_TEST_SYSTEMD_RUN_LIMITS), new RegExp(`MemoryMax=${m.limit}`), `${m.site}: the marker's limit is the runner's applied limit`);
      }
    }
  },
);

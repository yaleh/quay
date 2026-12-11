// @test-group engine
// resource-gate.test.mjs — gap-no-resource-awareness-heavy-ops-run-blind. Pins the shared resource
// gate (plugin/scripts/resource-gate.sh) + the derived concurrency default (scripts/test.sh
// default_test_concurrency) as a MECHANICAL mechanism, not prose:
//
//   AC2 — the gate reads /proc/pressure/cpu `some avg10` (structural), never load average (proxy)
//   AC4 — it counts node procs via CMDLINE (host-independent — the `node-MainThread` comm literal
//         is host/Node-version-dependent, boheidc comm=`MainThread` ⇒ 恒 0), never `pgrep -f` /
//         `grep -x node`; the comm literal survives only as the dual-read self-check cross-count
//   AC3 — GO ↔ WAIT both directions, deterministically via the env test seams (no busy-loop flake)
//   AC6 — mem_avail < 2048MB → WAIT + prints RSS top-5
//   AC10 — orphaned node procs printed on their own line, excluded from the GO/WAIT verdict
//   AC7 — test.sh consults the gate on the full-suite default path; skips it for scoped runs
//   AC5 — default concurrency = max(1, floor(nproc × oversub / S)); explicit --test-concurrency=N wins
//         (gap-suite-budget-oversubscribe pure computation — nproc read-host, oversub 旋钮③, S 旋钮②)
//
// The gate's own AC3 (raise cpu pressure with real busy loops, watch WAIT, stop, watch GO) is a
// live-system control — recorded in the task body, not here (a unit test cannot hold /proc/pressure
// hostage). The env seams below pin the SAME verdict logic deterministically.
//
// Run:
//   scripts/test.sh plugin/test/resource-gate.test.mjs
//   node --test plugin/test/resource-gate.test.mjs

// SPLIT from resource-gate.test.mjs by gap-suite-split-15-over-30s-test-files — shard 2/8 (8 tests). Shared fixtures: ./helpers/resource-gate-harness.mjs (single source).

import { test } from "node:test";
import { GATE, REPO_ROOT, WAIT_THRESHOLD, assert, defaultCpuLimit, fs, ownCgroupFixture, runGate, spawn } from "./helpers/resource-gate-harness.mjs";
// The dispatch-cap observation is the OTHER consumer of the gate's report; it must expose the same
// own-cgroup reading beside the host reading (single source: it parses the gate's own output).
import { readGateReport } from "../scripts/cap-from-gate.ts";

test("AC4 negative control — a matching comm literal (comm>0) is NOT instrument failure", () => {
  const r = runGate({
    RESOURCE_GATE_TEST_CPU_AVG10: "10",
    RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000",
    RESOURCE_GATE_TEST_COMM_COUNT: "2",
    RESOURCE_GATE_TEST_CMDLINE_COUNT: "2",
  });
  assert.match(r.stdout, /node_comm_mainthread=2/, "the comm cross-count must be reported");
  assert.doesNotMatch(r.stdout, /INSTRUMENT-FAILURE/, "comm>0 is a normal reading");
});

// ── AC3: GO ↔ WAIT both directions via deterministic seams ─────────────────────────────────────────

test("AC3 — gate returns GO (exit 0) when cpu some avg10 < 60 and mem ok", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "10", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite"]);
  assert.equal(r.status, 0, `expected GO (exit 0), got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /=> GO/);
  assert.match(r.stdout, /cpu_stall\(some avg10\)=10\.00  \[limit 60\]   ok/);
  assert.match(r.stdout, /mem_avail=4000MB             \[limit 2048\] ok/);
});


test("AC3 — gate returns WAIT (exit 1) when cpu some avg10 >= 60 (busy-loop control is the live form)", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "84.77", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `expected WAIT (exit 1), got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /=> WAIT: CPU 饥饿/);
  assert.match(r.stdout, /cpu_stall\(some avg10\)=84\.77  \[limit 60\]   WAIT/);
});


test("AC3 — report mode always exits 0 even under a WAIT verdict (scoped operator can always read)", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "84.77" }, []);
  assert.equal(r.status, 0, `report mode must exit 0, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /=> WAIT: CPU 饥饿/);
});

// ── gap-resource-gate-two-thresholds-test-sh-vs-cap-from-gate: AC2/AC4 threshold alignment ─────────

test("AC2 — the full-suite gate's CPU_LIMIT default is UNIFIED with cap-from-gate's WAIT_THRESHOLD (drift invariant)", () => {
  // cap-from-gate.ts owns the mechanism constant (WAIT_THRESHOLD = 60, the GO/WAIT boundary).
  // resource-gate.sh's binary full-suite gate must refuse a suite EXACTLY when dispatch leaves the
  // GO band — a load in the old 40-60 dead-zone made the suite WAIT (limit 40) while dispatch kept
  // GO, the "suite refuses + dispatch continues" loop risk. This import-time invariant makes the two
  // thresholds unable to silently diverge again.
  assert.equal(defaultCpuLimit(), WAIT_THRESHOLD,
    `resource-gate CPU_LIMIT (${defaultCpuLimit()}) must equal cap-from-gate WAIT_THRESHOLD (${WAIT_THRESHOLD})`);
});


test("AC4 — the 40-60 problem region is aligned: avg10=49.56 ⇒ both gates GO; avg10=70 ⇒ both non-GO", () => {
  // The manager's observed dead-zone sample (avg10=49.56): test.sh's gate used to WAIT (limit 40)
  // while cap-from-gate stayed GO — the load-peak imbalance. After unification the full-suite gate
  // returns GO here (no suite-refusal while dispatch continues).
  const suite49 = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "49.56", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite"]);
  assert.equal(suite49.status, 0, `avg10=49.56 must be GO (exit 0), got ${suite49.status}\n${suite49.stdout}`);
  assert.match(suite49.stdout, /\[limit 60\]   ok/);
  // Above the unified threshold (avg10=70) the suite refuses — cap-from-gate is simultaneously
  // WAIT (computeDesiredBand(68..70) = WAIT), so neither layer keeps dispatching into the refused load.
  const suite70 = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "70", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite"]);
  assert.equal(suite70.status, 1, `avg10=70 must be WAIT (exit 1), got ${suite70.status}\n${suite70.stdout}`);
  assert.match(suite70.stdout, /\[limit 60\]   WAIT/);
});

// ── gap-resource-gate-two-thresholds-test-sh-vs-cap-from-gate: AC5 budget same-source ──────────────

test("AC5 — the gate's report reads total_budget/in_use/available from process-budget.sh (the shared cross-layer authority)", () => {
  // The ## Contract invoke's observable: the full-suite gate reports the SAME budget numbers
  // (process-budget.sh — total_budget = nproc) that test.sh's worker derivation and cap-from-gate's
  // slot cap consume, so under load the "total budget" cannot drift per-layer.
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "10", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000", RESOURCE_GATE_TEST_NODE_PROCS: "2", RESOURCE_GATE_TEST_NPROC: "4" });
  assert.match(r.stdout, /total_budget=4\s+budget_in_use=2\s+budget_available=2\s+\[cross-layer budget authority: process-budget\.sh\]/);
});

// ── fail-closed on an unmeasurable signal (no quiet lying) ────────────────────────────────────────

test("gate FAILS CLOSED when /proc/pressure/cpu is unreadable (kernel without PSI)", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "unmeasurable", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `unmeasurable CPU must be WAIT (fail-closed), got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /UNMEASURABLE/, "the output must say UNMEASURABLE, not a fake number");
  assert.match(r.stdout, /fail-closed/, "the verdict must explain the fail-closed decision");
});

// ══ gap-resource-gate-host-psi-starves-idle-workspace ══════════════════════════════════════════════
// The host `/proc/pressure/cpu` is an AGGREGATE over every cgroup on a machine. On 2026-12-11 a
// neighbouring tenant pinned it at 79-84 while THIS workspace's own cgroup read 0.00, runq 12-15 of
// 128, CPU 83-91% idle — and the gate refused every dispatch for >10 min. AC1/AC2 pin the DIRECT
// own-cgroup reading (硬规则 4b) and the shapes it must NOT be confused with (硬规则 3b).
// The controlled input: host some avg10 >= CPU_LIMIT (default 60) + own cpu.pressure = 0.00 +
// runq < nproc. `HOST_PSI_HIGH` is the shared fixture for every arm below.
const HOST_PSI_HIGH = {
  RESOURCE_GATE_TEST_CPU_AVG10: "80.00",
  RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000",
  RESOURCE_GATE_TEST_LOAD_OVERRIDE: "1",
  RESOURCE_GATE_TEST_NPROC: "128",
  RESOURCE_GATE_TEST_PROCS_RUNNING: "5",
  RESOURCE_GATE_TEST_PROCS_BLOCKED: "1",
};

test("AC1 (own-idle positive arm) — host PSI >= limit + own cgroup PSI 0.00 + runq < nproc ⇒ GO, BOTH readings printed, reason independent of 资源充足", () => {
  // Own fixture is injected through RESOURCE_GATE_TEST_CGROUP_DIR — the cgroup-path seam — and the
  // host reading through the existing RESOURCE_GATE_TEST_CPU_AVG10 seam, so no real host load is
  // needed to reproduce the 2026-12-11 14:15-14:26 reading.
  const dir = ownCgroupFixture({ psi: "0.00" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite"]);
  assert.equal(r.status, 0, `host PSI high + own cgroup idle must GO (exit 0), got ${r.status}\n${r.stdout}`);
  // Reading 1 (host): unchanged shape and still says WAIT — it IS above the limit.
  assert.match(r.stdout, /cpu_stall\(some avg10\)=80\.00  \[limit 60\]   WAIT/, "the host reading must be printed unchanged (and is above the limit)");
  // Reading 2 (own): the direct reading, printed beside it.
  assert.match(r.stdout, /own_cpu_psi\(some avg10\)=0\.00  \[own-idle band < 1\] own-idle/, "the own-cgroup PSI reading must be printed and marked own-idle");
  assert.match(r.stdout, /own_cgroup=.*own_throttled=not-limited/, "the own-cgroup path + throttle state must be printed");
  // Independent reason — NOT the same shape as "resources sufficient".
  assert.match(r.stdout, /=> GO: own-cgroup-idle/, "the verdict must carry its own reason name");
  assert.doesNotMatch(r.stdout, /=> GO: 资源充足/, "own-cgroup-idle must NOT be shaped like the resource-sufficient GO");
  assert.match(r.stdout, /宿主 some avg10=80.*本 cgroup cpu\.pressure some avg10=0\.00/, "the reason must name both readings");
  // JSON carries the same distinction structurally: cpu_wait keeps its HOST meaning, own_idle is
  // the independent judgement, verdict is GO.
  const jr = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
  const j = JSON.parse(jr.stdout.trim());
  assert.equal(j.verdict, "GO");
  assert.equal(j.cpu_wait, 1, "cpu_wait is the HOST band and stays 1");
  assert.equal(j.own_cpu_stall_avg10, 0, "own_cpu_stall_avg10 is the direct reading (0.00, not null)");
  assert.equal(j.own_idle, 1, "own_idle is the independent reason");
  assert.equal(j.own_throttled, "not-limited");
});

test("AC1 (structural + real carrier) — the own cgroup is derived from /proc/self/cgroup and read at <dir>/cpu.pressure, with no host literal", () => {
  const src = fs.readFileSync(GATE, "utf8");
  assert.match(src, /\/proc\/self\/cgroup/, "the cgroup path must be derived from /proc/self/cgroup");
  assert.match(src, /cpu\.pressure/, "the own reading must come from <own cgroup>/cpu.pressure");
  assert.match(src, /read_own_throttle|cpu\.stat/, "the throttle veto must be read from the own cgroup");
  // Real carrier: NO cgroup seam ⇒ the path comes from the live /proc/self/cgroup. Shape assertions
  // only (the host's own PSI may legitimately be 0.00 or higher); the point is that the derivation
  // runs on the real carrier and cannot invent a number when it cannot read.
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "10", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000", RESOURCE_GATE_TEST_CGROUP_DIR: null });
  assert.match(r.stdout, /own_cgroup=\/sys\/fs\/cgroup/, `the real derivation must point under /sys/fs/cgroup, got:\n${r.stdout}`);
  const m = r.stdout.match(/own_cpu_psi\(some avg10\)=([0-9.]+|unreadable)/);
  assert.ok(m, `the own reading must be printed as a number or unreadable, got:\n${r.stdout}`);
  assert.match(r.stdout, /own_idle_enabled=1/, "the mechanism must be on by default");
});

test("AC1 (observation record) — JSON binds timestamp, gate PID, direct cgroup path, quota, and throttle fields", () => {
  const dir = ownCgroupFixture({ psi: "0.00" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
  const j = JSON.parse(r.stdout.trim());
  assert.match(j.gate_timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Number.isInteger(j.gate_pid) && j.gate_pid > 0, "the gate PID must be a positive integer");
  assert.match(fs.readFileSync(GATE, "utf8"), /^GATE_PID=\$\$$/m, "the recorded PID must come from this gate process");
  assert.equal(j.own_cgroup, dir, "the direct cgroup path must be the same path used for its readings");
  assert.equal(j.own_cpu_max, "max 100000");
  assert.equal(j.own_throttled, "not-limited");
  assert.equal(j.own_nr_throttled_before, null);
  assert.equal(j.own_nr_throttled_after, null);
  assert.equal(j.own_nr_throttled_delta, null);
});

test("AC2 (observation negative) — missing cpu.max is explicit and cannot claim own-idle", () => {
  const dir = ownCgroupFixture({ psi: "0.00" });
  fs.rmSync(`${dir}/cpu.max`);
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.own_cpu_stall_avg10, 0);
  assert.equal(j.own_cpu_max, "unreadable");
  assert.equal(j.own_throttled, "unreadable");
  assert.equal(j.own_nr_throttled_before, null);
  assert.equal(j.own_nr_throttled_after, null);
  assert.equal(j.own_nr_throttled_delta, null);
  assert.equal(j.own_idle, 0);
  assert.equal(j.verdict, "WAIT");
});

test("AC2 (negative arm) — same host reading but the own cgroup IS stalled ⇒ WAIT (the own reading can take the false direction)", () => {
  const dir = ownCgroupFixture({ psi: "50.00" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `own cgroup PSI 50 must WAIT, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /own_cpu_psi\(some avg10\)=50\.00  \[own-idle band < 1\] not-idle/);
  assert.match(r.stdout, /=> WAIT: CPU 饥饿/, "the host CPU-starvation verdict must stand");
});

test("AC2 (negative arm) — same host reading but runq >= nproc ⇒ WAIT (the instantaneous queue vetoes own-idle)", () => {
  const dir = ownCgroupFixture({ psi: "0.00" });
  const r = runGate(
    { ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_PROCS_RUNNING: "128", RESOURCE_GATE_TEST_PROCS_BLOCKED: "0", RESOURCE_GATE_TEST_CGROUP_DIR: dir },
    ["--for", "full-suite"],
  );
  assert.equal(r.status, 1, `runq=128 >= nproc=128 must WAIT, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /own_cpu_psi\(some avg10\)=0\.00.*not-idle/, "an idle PSI alone is not enough — runq vetoes");
  assert.match(r.stdout, /=> WAIT: CPU 饥饿/);
});

test("AC2 (negative arm, REAL throttle read) — same host reading but the own cgroup is being throttled right now ⇒ WAIT", () => {
  // The throttle test is a REAL delta read: a background writer bumps nr_throttled every 20 ms for
  // ~3 s, so whichever two samples the gate's 100 ms window takes, b > a. (A cumulative
  // nr_throttled>0 would veto forever — see read_own_throttle's comment; this arm pins the delta.)
  const dir = ownCgroupFixture({ psi: "0.00", cpuMax: "50000 100000", cpuStat: "nr_periods 10\nnr_throttled 0\nthrottled_usec 0\n" });
  const writer = spawn("bash", [
    "-c",
    `for i in $(seq 1 60); do printf 'nr_periods 10\\nnr_throttled %s\\nthrottled_usec 0\\n' "$i" > '${dir}/cpu.stat'; sleep 0.02; done`,
  ]);
  try {
    const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
    assert.equal(r.status, 1, `a throttling own cgroup must WAIT, got ${r.status}\n${r.stdout}`);
    const j = JSON.parse(r.stdout.trim());
    assert.equal(j.verdict, "WAIT");
    assert.equal(j.own_cpu_max, "50000 100000");
    assert.equal(j.own_throttled, "throttling");
    assert.ok(Number.isInteger(j.own_nr_throttled_before));
    assert.ok(Number.isInteger(j.own_nr_throttled_after));
    assert.equal(j.own_nr_throttled_delta, j.own_nr_throttled_after - j.own_nr_throttled_before);
    assert.ok(j.own_nr_throttled_delta > 0, "the recorded throttle delta must be positive");
  } finally {
    writer.kill("SIGKILL");
  }
});

test("AC2 (mutation, direction 1) — the SAME AC1 input with the own-cgroup step switched off returns to WAIT", () => {
  // Turning the decision step off (RESOURCE_GATE_OWN_IDLE=0, the documented kill-switch) must return
  // EXACTLY the pre-fix verdict: host 80 >= 60 ⇒ WAIT. This is the proof the GO in AC1 is produced by
  // the own-cgroup judgement and not by some other relaxed band.
  const dir = ownCgroupFixture({ psi: "0.00" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir, RESOURCE_GATE_OWN_IDLE: "0" }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `own-idle disabled ⇒ WAIT, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /own_idle_enabled=0/, "the disabled mechanism must be printed (never silent)");
  assert.match(r.stdout, /=> WAIT: CPU 饥饿/);
});

test("AC2 (mutation, direction 2 / fail-closed) — the SAME AC1 input with an UNREADABLE own cgroup returns to WAIT", () => {
  // "Reading the own cgroup" can also fail (cgroup v1 host, missing cpu.pressure, a dir that
  // vanishes). 硬规则 3b: unreadable must NOT be able to claim idle. Direction 2 is the other half
  // of the mutation: the same host input, if the direct reading is unavailable, must WAIT.
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: "/nonexistent-rg-own-cgroup" }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `unreadable own cgroup ⇒ WAIT, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /own_cpu_psi\(some avg10\)=unreadable/, "unreadable must be printed as unreadable, not 0.00");
  assert.match(r.stdout, /=> WAIT: CPU 饥饿/);
});

test("AC4 (observation contract) — cap-from-gate's report carries the own-cgroup reading BESIDE the host reading, and the own-idle flag", () => {
  const idle = ownCgroupFixture({ psi: "0.00" });
  const env = { ...process.env, ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: idle };
  delete env.RESOURCE_GATE_CPU_LIMIT; // an ambient mitigation override must not leak into the fixture
  const rep = readGateReport(REPO_ROOT, env);
  assert.ok(rep, "readGateReport must parse the gate's report");
  assert.equal(rep.cpu_stall, 80, "the host reading keeps its meaning");
  assert.equal(rep.own_cpu_stall, 0, "the own-cgroup reading is parsed from its OWN line (0.00, not null)");
  assert.equal(rep.own_idle, true, "the own-idle flag travels with the report");
  // Negative: the same host reading with a BUSY own cgroup ⇒ own_idle false, host reading unchanged.
  const busy = ownCgroupFixture({ psi: "50.00" });
  const rep2 = readGateReport(REPO_ROOT, { ...env, RESOURCE_GATE_TEST_CGROUP_DIR: busy });
  assert.equal(rep2.own_idle, false);
  assert.equal(rep2.cpu_stall, 80);
});


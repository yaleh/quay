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
  assert.match(r.stdout, /cpu_stall\(some avg10\)=10\.00  \[observation band < 60\]   ok/);
  assert.match(r.stdout, /mem_avail=4000MB             \[limit 2048\] ok/);
});


test("AC3 — high cpu PSI is observable but does not block while capacity remains", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "84.77", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000", RESOURCE_GATE_TEST_LOAD_OVERRIDE: "1" }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 0, `high PSI with headroom must GO, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.cpu_wait, 1);
  assert.equal(j.verdict, "GO");
  assert.equal(j.classification, "host-psi-high-capacity-available");
});


test("AC3 — report mode prints high PSI as observational and never blocks on report mode", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "84.77" }, []);
  assert.equal(r.status, 0, `report mode must exit 0, got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /cpu_stall\(some avg10\)=84\.77  \[observation band < 60\]   OBSERVE/);
  assert.match(r.stdout, /=> GO: host PSI avg10=84\.77 >= 60 is observational/);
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


test("AC4 — CPU_LIMIT labels the PSI observation band but numeric high PSI alone does not veto capacity", () => {
  const suite49 = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "49.56", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite", "--json"]);
  assert.equal(suite49.status, 0, `avg10=49.56 with capacity must GO, got ${suite49.status}\n${suite49.stdout}`);
  const low = JSON.parse(suite49.stdout.trim());
  assert.equal(low.cpu_wait, 0);
  assert.equal(low.classification, "capacity-available");
  const suite70 = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "70", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite", "--json"]);
  assert.equal(suite70.status, 0, `avg10=70 with capacity must still GO, got ${suite70.status}\n${suite70.stdout}`);
  const high = JSON.parse(suite70.stdout.trim());
  assert.equal(high.cpu_limit, 60);
  assert.equal(high.cpu_wait, 1);
  assert.equal(high.classification, "host-psi-high-capacity-available");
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

test("AC1 (capacity admission) — high host PSI does not block when memory and load retain headroom", () => {
  const dir = ownCgroupFixture({ psi: "50.00", cpuMax: "50000 100000" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 0, `high PSI with headroom must GO, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.verdict, "GO");
  assert.equal(j.cpu_wait, 1, "host PSI remains visible above its observation band");
  assert.equal(j.load_wait, 0);
  assert.equal(j.mem_wait, 0);
  assert.equal(j.classification, "host-psi-high-capacity-available");
  assert.equal(j.own_cpu_stall_avg10, 50, "caller-cgroup PSI is recorded, not mistaken for the future suite scope");
  assert.equal(j.own_cpu_max, "50000 100000");
  assert.match(j.reason, /is observational/);
});

test("AC1 negative control — the same high PSI still WAITs when load reaches the overload threshold", () => {
  const r = runGate({
    ...HOST_PSI_HIGH,
    RESOURCE_GATE_TEST_LOAD_OVERRIDE: "300",
  }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 1, `overload window must WAIT despite sufficient memory, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.verdict, "WAIT");
  assert.equal(j.cpu_wait, 1);
  assert.equal(j.load_wait, 1);
  assert.equal(j.classification, "overload-window");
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
  assert.equal(j.cgroup_role, "gate-caller", "the caller cgroup must not be mislabeled as the future suite scope");
  assert.equal(j.own_cgroup, dir, "the direct cgroup path must be the same path used for its readings");
  assert.equal(j.own_cpu_max, "max 100000");
  assert.equal(j.own_throttled, "not-limited");
  assert.equal(j.own_nr_throttled_before, null);
  assert.equal(j.own_nr_throttled_after, null);
  assert.equal(j.own_nr_throttled_delta, null);
});

test("AC2 (observation) — caller cpu.max unreadable does not masquerade as future suite capacity", () => {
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
  assert.equal(j.verdict, "GO");
  assert.equal(j.classification, "host-psi-high-capacity-available");
});

test("AC2 (caller cgroup is not the future suite scope) — caller PSI high remains observational", () => {
  const dir = ownCgroupFixture({ psi: "50.00" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 0, `caller cgroup pressure must not veto a future suite scope, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.own_cpu_stall_avg10, 50);
  assert.equal(j.own_idle, 0);
  assert.equal(j.verdict, "GO");
  assert.equal(j.classification, "host-psi-high-capacity-available");
});

test("AC2 (runq is recorded, not an uncalibrated veto) — high PSI can GO below the load threshold", () => {
  const r = runGate(
    { ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_PROCS_RUNNING: "128", RESOURCE_GATE_TEST_PROCS_BLOCKED: "0" },
    ["--for", "full-suite", "--json"],
  );
  assert.equal(r.status, 0, `runq telemetry alone must not veto with load headroom, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.runq, 128);
  assert.equal(j.load_wait, 0);
  assert.equal(j.verdict, "GO");
});

test("AC2 (negative arm, REAL throttle read) — same host reading but the own cgroup is being throttled right now ⇒ WAIT", () => {
  // The throttle test is a REAL delta read: a background writer bumps nr_throttled every 20 ms for
  // ~8 s, so whichever two samples the gate's 100 ms window takes, b > a. (A cumulative
  // nr_throttled>0 would veto forever — see read_own_throttle's comment; this arm pins the delta.)
  // The window must outlast the gate's OWN pre-verdict work: process-budget.sh samples for ~1.6 s and
  // now runs BEFORE the verdict (it is the envelope arm's budget guard), so a 1.2 s writer could
  // finish before the throttle sample and read delta 0 — a false "not throttling".
  const dir = ownCgroupFixture({ psi: "0.00", cpuMax: "50000 100000", cpuStat: "nr_periods 10\nnr_throttled 0\nthrottled_usec 0\n" });
  const writer = spawn("bash", [
    "-c",
    `for i in $(seq 1 400); do printf 'nr_periods 10\\nnr_throttled %s\\nthrottled_usec 0\\n' "$i" > '${dir}/cpu.stat'; sleep 0.02; done`,
  ]);
  try {
    const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir }, ["--for", "full-suite", "--json"]);
    assert.equal(r.status, 0, `caller cgroup throttling must not veto a future suite scope, got ${r.status}\n${r.stdout}`);
    const j = JSON.parse(r.stdout.trim());
    assert.equal(j.verdict, "GO");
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

test("AC2 (negative control) — disabling caller-cgroup diagnostics does not change capacity admission", () => {
  const dir = ownCgroupFixture({ psi: "0.00" });
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: dir, RESOURCE_GATE_OWN_IDLE: "0" }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 0, `caller-cgroup diagnostic toggle must not change GO, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.own_idle_enabled, 0);
  assert.equal(j.verdict, "GO");
  assert.equal(j.classification, "host-psi-high-capacity-available");
});

test("AC2 (unreadable caller cgroup) — report unreadable without confusing it with suite capacity", () => {
  const r = runGate({ ...HOST_PSI_HIGH, RESOURCE_GATE_TEST_CGROUP_DIR: "/nonexistent-rg-own-cgroup" }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 0, `caller cgroup is not the future suite scope, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.own_cpu_stall_avg10, null);
  assert.equal(j.own_cpu_max, "unreadable");
  assert.equal(j.own_throttled, "not-evaluated");
  assert.equal(j.verdict, "GO");
  assert.equal(j.classification, "host-psi-high-capacity-available");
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


// ── AC4 (gap-ci-suite-host-parity-root-container): the SHARED host's loadavg must not veto a caller
//    that lives inside a narrower cgroup envelope (the CI runner: cpuset 0-31 vs a 128-core host).
//    Both arms are asserted, and a WAIT is never greened by the override's mere existence: the
//    envelope arm requires a POSITIVE own-budget reading and a not-throttling own cgroup.
test("AC4 — an envelope-isolated caller with its OWN budget free is not vetoed by the shared host loadavg (two arms)", () => {
  const common = {
    RESOURCE_GATE_TEST_CPU_AVG10: "10",
    RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000",
    RESOURCE_GATE_TEST_LOAD_OVERRIDE: "400",
    RESOURCE_GATE_TEST_BUDGET_AVAILABLE: "19",
  };
  // ARM B (control): no narrower envelope ⇒ the overload window still WAITs.
  const wide = runGate({ ...common, RESOURCE_GATE_TEST_ENVELOPE: "0" }, ["--for", "full-suite", "--json"]);
  assert.equal(wide.status, 1, `the wide-envelope arm must still WAIT, got ${wide.status}\n${wide.stdout}`);
  const wj = JSON.parse(wide.stdout.trim());
  assert.equal(wj.verdict, "WAIT");
  assert.equal(wj.classification, "overload-window");
  assert.equal(wj.load_wait, 1);
  assert.equal(wj.envelope_isolated, 0);

  // ARM A: same host load, same free budget, narrower affinity ⇒ the host queue is a proxy for OTHER
  // callers, not this caller's capacity.
  const narrow = runGate({ ...common, RESOURCE_GATE_TEST_ENVELOPE: "1" }, ["--for", "full-suite", "--json"]);
  assert.equal(narrow.status, 0, `the envelope arm must GO, got ${narrow.status}\n${narrow.stdout}`);
  const nj = JSON.parse(narrow.stdout.trim());
  assert.equal(nj.verdict, "GO");
  assert.equal(nj.classification, "envelope-isolated-own-budget-idle");
  assert.equal(nj.load_wait, 1, "the host reading is still RECORDED — it is the verdict that changes");

  // ARM A negative control: an exhausted own budget keeps WAIT (WAIT is not turned green by absence).
  const busy = runGate({ ...common, RESOURCE_GATE_TEST_ENVELOPE: "1", RESOURCE_GATE_TEST_BUDGET_AVAILABLE: "0" }, ["--for", "full-suite", "--json"]);
  assert.equal(busy.status, 1, `an exhausted own budget must keep WAIT, got ${busy.status}\n${busy.stdout}`);
  assert.equal(JSON.parse(busy.stdout.trim()).classification, "overload-window");
});

// ══ gap-resource-gate-swap-telemetry-not-veto — SWAP is TELEMETRY, never a GO/WAIT selector ═════════
// Host SWAP was once an OPERATIONAL precondition ("wait until swap drops below 8 GiB"). As an
// admission criterion that is wrong twice over: swap USAGE answers "how much is paged out", not "can
// this suite run" (measured 2026-12-18 on this host: swap 32767/32768 MB used — effectively full —
// while MemAvailable was 138 GB and the gate legitimately returned GO). So the reading is kept for
// recording / diagnosis / attribution, and the hard stops stay MemAvailable and the load overload
// window. The pair below holds every OTHER reading constant and changes ONLY the swap seam: if swap
// ever becomes a selector again, the two verdicts/classifications/exit codes split and this reds.
const SWAP_PAIR_BASE = {
  RESOURCE_GATE_TEST_CPU_AVG10: "10",
  RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000",
  RESOURCE_GATE_TEST_LOAD_OVERRIDE: "1",
  RESOURCE_GATE_TEST_NPROC: "8",
  RESOURCE_GATE_TEST_PROCS_RUNNING: "2",
  RESOURCE_GATE_TEST_PROCS_BLOCKED: "0",
  // Pinned in BOTH arms so the ONLY differing seam is RESOURCE_GATE_TEST_SWAP_KB (the AC's control),
  // and so no arm reads the live host's swap usage.
  RESOURCE_GATE_TEST_SWAP_USED_KB: "0",
};

test("swap is telemetry, not a veto — ONLY RESOURCE_GATE_TEST_SWAP_KB differs ⇒ identical verdict/classification/exit, telemetry field differs", () => {
  const none = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_SWAP_KB: "0" }, ["--for", "full-suite", "--json"]);
  const full = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_SWAP_KB: "33554432" }, ["--for", "full-suite", "--json"]);
  assert.equal(none.status, 0, `swap=0 with memory/load headroom must GO, got ${none.status}\n${none.stdout}`);
  assert.equal(full.status, 0, `swap=full with the SAME headroom must GO too, got ${full.status}\n${full.stdout}`);
  const a = JSON.parse(none.stdout.trim());
  const b = JSON.parse(full.stdout.trim());
  // The invariant: identical VERDICT + CLASSIFICATION (and identical wait flags — the decision inputs).
  assert.equal(a.verdict, "GO");
  assert.equal(b.verdict, a.verdict, "a 32 GiB swap reading must not change the verdict");
  assert.equal(a.classification, "capacity-available");
  assert.equal(b.classification, a.classification, "a 32 GiB swap reading must not change the classification");
  for (const key of ["cpu_wait", "mem_wait", "load_wait", "cpu_stall_avg10", "mem_avail_mb", "loadavg", "nproc"]) {
    assert.deepEqual(b[key], a[key], `${key} must be identical across the pair — only the swap seam differs`);
  }
  // The measurement: the telemetry field DOES differ (otherwise "no veto" could be satisfied by
  // dropping the reading — which the DoD forbids).
  assert.equal(a.swap_kb, 0, "swap=0 is recorded as 0");
  assert.equal(b.swap_kb, 33554432, "the 32 GiB reading reaches JSON telemetry");
  assert.equal(a.swap_used_kb, 0);
  assert.equal(b.swap_used_kb, 0, "usage is pinned in both arms: swap CAPACITY is the only differing reading");

  // Text mode: the swap reading stays VISIBLE (diagnosable) while the verdict line stays GO.
  const noneText = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_SWAP_KB: "0" }, ["--for", "full-suite"]);
  const fullText = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_SWAP_KB: "33554432" }, ["--for", "full-suite"]);
  assert.equal(noneText.status, 0);
  assert.equal(fullText.status, 0);
  assert.match(noneText.stdout, /swap=0\b/, "the no-swap host is printed as swap=0");
  assert.match(fullText.stdout, /swap=32768MB\(used=0MB\)/, "the swap reading is printed (total beside used)");
  assert.match(fullText.stdout, /=> GO:/, "the printed verdict is GO in the swap=full arm");
});

test("swap telemetry carries USAGE beside capacity — total and used are independent fields (a full swap area is visible)", () => {
  // The retired operational question was "how much swap is in use", which SwapTotal alone cannot
  // answer. Both readings must reach the telemetry, and neither may move the verdict.
  const r = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_SWAP_KB: "33554432", RESOURCE_GATE_TEST_SWAP_USED_KB: "33554384" }, ["--for", "full-suite", "--json"]);
  assert.equal(r.status, 0, `a full swap area with headroom must still GO, got ${r.status}\n${r.stdout}`);
  const j = JSON.parse(r.stdout.trim());
  assert.equal(j.swap_kb, 33554432, "capacity (SwapTotal) telemetry");
  assert.equal(j.swap_used_kb, 33554384, "usage (SwapTotal−SwapFree) telemetry — ⛔ not folded into swap_kb");
  assert.equal(j.verdict, "GO");
  assert.equal(j.classification, "capacity-available");
  const text = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_SWAP_KB: "33554432", RESOURCE_GATE_TEST_SWAP_USED_KB: "33554384" }, ["--for", "full-suite"]);
  assert.match(text.stdout, /swap=32768MB\(used=32767MB\)/, "the text line distinguishes a full swap area from no swap at all");
});

test("swap is not a veto — NEGATIVE CONTROL: with swap=0 the real memory stop, the load overload window and an exhausted own budget all still WAIT", () => {
  // The other half of "swap must not select": removing swap as a criterion must not turn the gate
  // into an unconditional GO. Each arm sets swap=0 and drives a REAL stop.
  const mem = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_MEM_AVAIL_MB: "1000", RESOURCE_GATE_TEST_SWAP_KB: "0" }, ["--for", "full-suite", "--json"]);
  assert.equal(mem.status, 1, `low MemAvailable must WAIT even with swap=0, got ${mem.status}\n${mem.stdout}`);
  const mj = JSON.parse(mem.stdout.trim());
  assert.equal(mj.verdict, "WAIT");
  assert.equal(mj.classification, "memory-pressure", "the memory stop keeps its own classification");
  assert.equal(mj.mem_wait, 1);

  const load = runGate({ ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_LOAD_OVERRIDE: "300", RESOURCE_GATE_TEST_SWAP_KB: "0" }, ["--for", "full-suite", "--json"]);
  assert.equal(load.status, 1, `the overload window must WAIT even with swap=0, got ${load.status}\n${load.stdout}`);
  const lj = JSON.parse(load.stdout.trim());
  assert.equal(lj.classification, "overload-window");
  assert.equal(lj.load_wait, 1);

  // Envelope-isolated caller (the negative control shape of the own-budget arm above): budget_available=0
  // is never turned green, and swap=0 must not act as the missing positive reading.
  const budget = runGate(
    { ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_LOAD_OVERRIDE: "400", RESOURCE_GATE_TEST_ENVELOPE: "1", RESOURCE_GATE_TEST_BUDGET_AVAILABLE: "0", RESOURCE_GATE_TEST_SWAP_KB: "0" },
    ["--for", "full-suite", "--json"],
  );
  assert.equal(budget.status, 1, `an exhausted own budget must still WAIT with swap=0, got ${budget.status}\n${budget.stdout}`);
  assert.equal(JSON.parse(budget.stdout.trim()).classification, "overload-window");
});

test("swap attribution — when memory IS short, swap=0 and swap=full WAIT with the SAME classification; swap only changes the diagnostic wording", () => {
  const short = { ...SWAP_PAIR_BASE, RESOURCE_GATE_TEST_MEM_AVAIL_MB: "1000" };
  const plain = runGate({ ...short, RESOURCE_GATE_TEST_SWAP_KB: "0" }, ["--for", "full-suite", "--json"]);
  const swapped = runGate({ ...short, RESOURCE_GATE_TEST_SWAP_KB: "33554432", RESOURCE_GATE_TEST_SWAP_USED_KB: "33554384" }, ["--for", "full-suite", "--json"]);
  assert.equal(plain.status, 1);
  assert.equal(swapped.status, 1);
  const a = JSON.parse(plain.stdout.trim());
  const b = JSON.parse(swapped.stdout.trim());
  assert.equal(a.verdict, "WAIT");
  assert.equal(b.verdict, a.verdict);
  assert.equal(a.classification, "memory-pressure");
  assert.equal(b.classification, a.classification, "the classification is decided by MemAvailable, not by swap");
  // The swap value IS used for attribution inside the reason — the two arms word the SAME WAIT differently.
  assert.match(a.reason, /swap=0/, "the reason names the no-swap-area case");
  assert.match(b.reason, /swap 有限 used=32767MB/, "the reason names the finite-swap case with its usage reading");
});

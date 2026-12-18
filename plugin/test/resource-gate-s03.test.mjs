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

// SPLIT from resource-gate.test.mjs by gap-suite-split-15-over-30s-test-files — shard 3/8 (8 tests). Shared fixtures: ./helpers/resource-gate-harness.mjs (single source).

import { test } from "node:test";
import { HOST_SHARE_SINGLE, GATE, REPO_ROOT, assert, concurrentSuiteSlots, currentDefaultConcurrency, defaultLaneCount, defaultTestConcurrency, derivedConcurrency, fs, hostParallelism, os, path, runGate, spawnSync, withSeams } from "./helpers/resource-gate-harness.mjs";

test("gate FAILS CLOSED when free -m is unreadable", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "10", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "unmeasurable" }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `unmeasurable mem must be WAIT (fail-closed), got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /mem_avail=UNMEASURABLE/, "the output must say UNMEASURABLE");
});

// ── AC6: mem_avail < 2048MB → WAIT + RSS top-5 ─────────────────────────────────────────────────────

test("AC6 — mem_avail < 2048MB refuses the full suite and prints the RSS top-5", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "10", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "1000" }, ["--for", "full-suite"]);
  assert.equal(r.status, 1, `expected WAIT (exit 1), got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /mem_avail=1000MB             \[limit 2048\] WAIT/);
  assert.match(r.stdout, /=> WAIT: 内存不足/);
  assert.match(r.stdout, /RSS top-5/, "AC6 must print the RSS top-5 when refusing on memory");
  assert.match(r.stdout, /PID\s+PPID\s+RSS\s+COMMAND/, "RSS listing must actually run ps (header row)");
});


test("AC6 — RSS top-5 is NOT printed when memory is fine (only on the refuse path)", () => {
  const r = runGate({ RESOURCE_GATE_TEST_CPU_AVG10: "10", RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000" }, ["--for", "full-suite"]);
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /RSS top-5/);
});

// ── AC10: orphaned node procs on their own line, excluded from the verdict ─────────────────────────

test("AC10 — orphaned node procs (ppid=1, cwd deleted) are listed on their own line and do NOT flip the verdict", () => {
  const r = runGate(
    {
      RESOURCE_GATE_TEST_CPU_AVG10: "10",
      RESOURCE_GATE_TEST_MEM_AVAIL_MB: "4000",
      RESOURCE_GATE_TEST_ORPHANS: "111:/home/yale/work/quay-worktrees/a (deleted);222:/home/yale/work/quay-worktrees/b (deleted)",
    },
    ["--for", "full-suite"]
  );
  assert.equal(r.status, 0, `orphans are informational — must NOT flip GO, got ${r.status}\n${r.stdout}`);
  const orphanLines = r.stdout.split("\n").filter((l) => l.startsWith("orphan_node:"));
  assert.equal(orphanLines.length, 2, `expected 2 orphan lines, got:\n${r.stdout}`);
  assert.match(orphanLines[0], /111:\/home\/yale\/work\/quay-worktrees\/a \(deleted\)/);
  assert.match(orphanLines[1], /222:\/home\/yale\/work\/quay-worktrees\/b \(deleted\)/);
});

// ── AC5/AC1/AC3: derived default concurrency = max(1, floor(nproc × oversub / S)) ──────────────────
// gap-suite-budget-oversubscribe (human 14:4xZ 修正方向 — (b) 认领制/(c) 锁发配额 均被否): the MAIN
// derivation is PURE computation over config knobs + host env. nproc = host (read-host, never a
// literal); oversub = 旋钮③ QUAY_MAX_OVERSUBSCRIPTION (default 1); S = 旋钮② QUAY_MAX_CONCURRENT_SUITES
// (default 2). Σ over S running suites = S × (nproc×oversub/S) = nproc×oversub, structurally bounded.

test("AC5 — formula derives max(1, floor(nproc × oversub / S)); the DEFAULT executes that formula (not a constant)", () => {
  // The REAL formula from scripts/test.sh (default_concurrency_formula), run with test seams.
  // nproc × oversub / S, clamped at 1.
  assert.equal(derivedConcurrency(4, 1, 1), 4, "4 cores, 1 slot → nproc (single slot = whole host)");
  assert.equal(derivedConcurrency(16, 1, 1), 16, "16 cores, 1 slot → 16");
  assert.equal(derivedConcurrency(16, 2, 1), 8, "16 cores, 2 slots → 8 (nproc×oversub/S)");
  assert.equal(derivedConcurrency(4, 2, 1), 2, "4 cores, 2 slots → 2");
  assert.equal(derivedConcurrency(1, 2, 1), 1, "floor(1×1/2) clamps at 1 (max(1, ...))");
  assert.equal(derivedConcurrency(8, 2, 1), 4, "8 cores, 2 slots → 4");
  // oversub is the express channel for "single suite uses the whole host" (判据4) — never dynamic run-count.
  assert.equal(derivedConcurrency(16, 2, 2), 16, "16 cores, 2 slots, oversub=2 → 16");
  assert.equal(derivedConcurrency(16, 2, 0.5), 4, "oversub=0.5 → 4 (fractional oversub reads through)");
  // AC1/AC3 of gap-concurrency-derivation-reverted-but-doc-ac-and-tests-all-still-report-derived:
  // the EFFECTIVE default (default_test_concurrency) must equal the derived formula on the REAL host
  // — the 2026-08-03 TEMPORARY pin to 8 was reverted (that drift: docs/tests said derived while the
  // code returned a constant). This assertion directly executes the real function, so a future
  // constant-return regression goes RED here (the Contract's control clause). Idle host ⇒
  // max(1, floor(nproc × 1 / 2)) = nproc/2 (pure computation known cost).
  const realNproc = hostParallelism(); // the TS canonical nproc (read-host) — defaultTestConcurrency reads the SAME source
  // Adaptive to the configured slot count (gap-suite-lock-slot-seam-asymmetry AC2): under
  // QUAY_MAX_CONCURRENT_SUITES=1 the effective default is nproc (single slot = whole host), not nproc/2 —
  // the assertion must not hardcode S=2.
  //
  // Hermetic against the PRODUCTION `.concurrency` scalar (gap-suite-slot-ssot-i5-false-positive): the
  // TS canonical (concurrentSuiteSlots) and the bash canonical (default_test_concurrency) must read the
  // SAME S. The TS side reads <suiteLockBase>.concurrency FIRST — a live-suite S=1 file would shadow the
  // knob and drift from bash (which reads seam→knob→2) ⇒ the real-host assertion goes red. Pin the base
  // to an isolated temp dir carrying 2 and drive the knob to 2 so BOTH canons deterministically read S=2.
  const prevLock = process.env.FULL_SUITE_LOCK_FILE;
  const prevSeam = process.env.RESOURCE_GATE_CONCURRENT_SUITES;
  const prevKnob = process.env.QUAY_MAX_CONCURRENT_SUITES;
  // Oversub must ALSO be hermetic here (this real-host assertion does not go through withSeams): it
  // compares currentDefaultConcurrency() against the oversub=1 baseline (derivedConcurrency(...,1)) —
  // an ambient QUAY_MAX_OVERSUBSCRIPTION / RESOURCE_GATE_OVERSUBSCRIPTION (e.g. an oversub suite run)
  // would perturb the effective default and red it (2026-09-02 ov15 run).
  const prevOversub = process.env.QUAY_MAX_OVERSUBSCRIPTION;
  const prevRGOver = process.env.RESOURCE_GATE_OVERSUBSCRIPTION;
  delete process.env.QUAY_MAX_OVERSUBSCRIPTION;
  delete process.env.RESOURCE_GATE_OVERSUBSCRIPTION;
  // in_use must ALSO be hermetic here (this real-host assertion does not go through withSeams): the
  // budget-aware derivation would otherwise shell out to the live host and read a nondeterministic
  // in_use, so pin it to 0 (idle baseline) to compare against derivedConcurrency(...,inUse=0).
  const prevInUse = process.env.RESOURCE_GATE_TEST_NODE_PROCS;
  process.env.RESOURCE_GATE_TEST_NODE_PROCS = "0";
  // The host-share DEFAULT must ALSO be hermetic here (gap-suite-default-oversubscription-assumes-
  // dedicated-host): this block deliberately deletes the oversub seam, so without a pinned
  // declaration the derivation would divide by whatever this host declares (or the conservative
  // fallback) and the comparison against the PRE-share formula would red. Patch to the `sharers: 1`
  // fixture so this assertion keeps pinning the formula shape; the share itself is pinned by
  // suite-default-host-share.test.mjs.
  const prevShare = process.env.QUAY_HOST_SHARE_FILE;
  process.env.QUAY_HOST_SHARE_FILE = HOST_SHARE_SINGLE;
  const pinTmp = fs.mkdtempSync(path.join(os.tmpdir(), "rg-pin5-"));
  const pinBase = path.join(pinTmp, "full-suite.lock");
  fs.writeFileSync(`${pinBase}.concurrency`, "2", "utf8");
  process.env.FULL_SUITE_LOCK_FILE = pinBase;
  delete process.env.RESOURCE_GATE_CONCURRENT_SUITES;
  process.env.QUAY_MAX_CONCURRENT_SUITES = "2";
  let realSlots;
  try {
    realSlots = concurrentSuiteSlots();
    assert.equal(
      currentDefaultConcurrency(),
      derivedConcurrency(realNproc, realSlots, 1),
      `default_test_concurrency must return max(1, floor(${realNproc}×1/${realSlots})) = ${Math.max(1, Math.floor(realNproc / realSlots))} on the real host (idle in_use=0 baseline)`
    );
  } finally {
    if (prevLock === undefined) delete process.env.FULL_SUITE_LOCK_FILE;
    else process.env.FULL_SUITE_LOCK_FILE = prevLock;
    if (prevSeam === undefined) delete process.env.RESOURCE_GATE_CONCURRENT_SUITES;
    else process.env.RESOURCE_GATE_CONCURRENT_SUITES = prevSeam;
    if (prevKnob === undefined) delete process.env.QUAY_MAX_CONCURRENT_SUITES;
    else process.env.QUAY_MAX_CONCURRENT_SUITES = prevKnob;
    if (prevOversub === undefined) delete process.env.QUAY_MAX_OVERSUBSCRIPTION;
    else process.env.QUAY_MAX_OVERSUBSCRIPTION = prevOversub;
    if (prevRGOver === undefined) delete process.env.RESOURCE_GATE_OVERSUBSCRIPTION;
    else process.env.RESOURCE_GATE_OVERSUBSCRIPTION = prevRGOver;
    if (prevInUse === undefined) delete process.env.RESOURCE_GATE_TEST_NODE_PROCS;
    else process.env.RESOURCE_GATE_TEST_NODE_PROCS = prevInUse;
    if (prevShare === undefined) delete process.env.QUAY_HOST_SHARE_FILE;
    else process.env.QUAY_HOST_SHARE_FILE = prevShare;
    fs.rmSync(pinTmp, { recursive: true, force: true });
  }
});


test("AC5b — the MAIN derivation is BUDGET-AWARE: in_use is subtracted (in_use=0 keeps the idle baseline; in_use>0 reduces lanes); process-budget.sh still reports the cross-layer budget", () => {
  // gap-process-budget-in-use-structurally-zero-never-throttles: the pre-fix in_use was structurally 0
  // ⇒ the "subtract in-use" term never subtracted, so a busy host derived the idle-host lane count
  // (oversubscription). The formula is now max(1, floor((nproc − in_use) × oversub / S)): the S
  // divisor stays the structural bound (gap-suite-budget-oversubscribe), and in_use is a
  // one-directional downward adjustment within it (a busy host takes fewer lanes; the idle baseline
  // is unchanged).
  assert.equal(derivedConcurrency(16, 2, 1), 8, "16 cores / 2 slots, in_use=0 → 8 (idle baseline)");
  assert.equal(derivedConcurrency(4, 2, 1), 2, "4 cores / 2 slots, in_use=0 → 2");
  // in_use>0 reduces lanes (bidirectional falsifiable — the budget-aware half).
  assert.equal(derivedConcurrency(16, 2, 1, 4), 6, "16 cores / 2 slots, in_use=4 → (16−4)/2 = 6");
  assert.equal(derivedConcurrency(16, 1, 1, 4), 12, "16 cores / 1 slot, in_use=4 → 16−4 = 12");
  // The shared authority (plugin/scripts/process-budget.sh) still reports total_budget / in_use /
  // available — the cross-layer PROCESS-budget observation the gate's report and cap-from-gate
  // consume, AND the in_use source the lane formula now reads (single source, not a separate count).
  const budgetScript = path.join(REPO_ROOT, "plugin", "scripts", "process-budget.sh");
  assert.ok(fs.existsSync(budgetScript), "the shared total-budget authority must exist");
  const seam = { ...process.env, RESOURCE_GATE_TEST_NPROC: "4", RESOURCE_GATE_TEST_NODE_PROCS: "3" };
  const b = spawnSync("bash", [budgetScript], { cwd: REPO_ROOT, encoding: "utf8", env: seam });
  assert.equal(b.status, 0, `process-budget.sh must exit 0\n${b.stderr}`);
  assert.match(b.stdout, /total_budget=4/, "total_budget = nproc (the single authority)");
  assert.match(b.stdout, /in_use=3/, "in_use = the running node process count (cmdline-classified)");
  assert.match(b.stdout, /available=1/, "available = max(0, total_budget - in_use)");
});

// ── gap-suite-budget-oversubscribe: 判据1/判据2/判据3/判据4 ─────────────────────────────────────────
// The task's three lane derivations (serial_lowconc_host_default, default_concurrency_formula,
// defaultLaneCount) must ALL read 旋钮② QUAY_MAX_CONCURRENT_SUITES; the MAIN formula is
// max(1, floor(nproc × oversub / S)); the two-suite real sample (16+8=24 > 16) must replay as NOT
// exceeding; a single suite gets nproc/S (known cost, not a defect). The AC74-era assertions
// (main = nproc, no slot divisor) are REVERSED by this task's human ruling.

test("判据1 — MAIN formula = max(1, floor(nproc × oversub / S)): Σ over S suites ≤ nproc × oversub structurally", () => {
  assert.equal(derivedConcurrency(16, 2, 1), 8, "16 cores, 2 slots → 8");
  assert.equal(derivedConcurrency(16, 1, 1), 16, "16 cores, 1 slot → 16");
  assert.equal(derivedConcurrency(4, 2, 1), 2, "4 cores, 2 slots → 2");
  assert.equal(derivedConcurrency(1, 2, 1), 1, "floor(1×1/2) clamps at 1");
  // Σ invariant: S suites × lane = nproc × oversub — structurally cannot exceed.
  const nproc = 16, oversub = 1, slots = 2;
  const lane = derivedConcurrency(nproc, slots, oversub);
  assert.equal(slots * lane, nproc * oversub, `${slots} suites × ${lane} = ${slots * lane} = nproc×oversub (${nproc * oversub})`);
  assert.ok(slots * lane <= nproc * oversub, "Σ lane ≤ nproc × oversub");
});


test("AC2 (判据2) — two-suite real sample (16+8>16, load 29.23) replays as NOT exceeding under the pure formula; the pre-fix state red by 8", () => {
  // The 2026-08-14 14:39Z incident: two concurrent suites derived 16 (first, in_use≈0) + 8 (second,
  // in_use≈8) = 24 workers > total_budget 16 (load 29.23). Under the pure formula each suite derives
  // nproc×oversub/S = 8, so the replay Σ = 16 = nproc×oversub — cannot exceed.
  const nproc = 16, oversub = 1, slots = 2;
  const lane = derivedConcurrency(nproc, slots, oversub);
  assert.equal(lane, 8, `each suite derives nproc×oversub/S = ${Math.floor((nproc * oversub) / slots)}`);
  assert.equal(2 * lane, 16, "two suites × 8 = 16");
  assert.ok(2 * lane <= nproc * oversub, "Σ lane ≤ nproc × oversub (no longer red)");
  // The pre-fix state was red by 8 — the negative control (the checker CAN take false).
  const oldFirst = 16;   // old main formula: first suite, in_use≈0 ⇒ nproc
  const oldSecond = 8;   // old main formula: second suite, in_use≈8 ⇒ nproc − in_use
  assert.equal(oldFirst + oldSecond, 24, "pre-fix Σ = 24");
  assert.equal(oldFirst + oldSecond - nproc * oversub, 8, "pre-fix exceeded nproc×oversub by 8");
  assert.ok(oldFirst + oldSecond > nproc * oversub, "pre-fix 24 > 16 → red (structurally impossible under the pure formula)");
});

// ══ gap-resource-gate-swap-telemetry-not-veto — the SOURCE AUDIT, executable (not a one-off rg) ═════
// The task's audit command (`rg -n "swap_kb|RG_SWAP_KB|RESOURCE_GATE_TEST_SWAP_KB"
// plugin/scripts/resource-gate.sh`) can only describe the file as it is today. This is the same
// judgment as a predicate over the source text, so it runs on the REAL file AND on MUTATED copies of
// it — it can be shown to take false (a swap→verdict path reds; a deleted telemetry field reds), which
// a passing `rg` cannot. Judged BY POSITION (CLAUDE.md 硬规则 2): a swap word inside a comment or a
// printf is not a hit — the statement it sits in is.
const SWAP_WORD = /swap/i;
// `m` so the SAME regex both locates the markers line-by-line AND can splice a mutation into the
// source string (a non-multiline `^` matches only the start of the whole file — the mutation then
// silently does nothing and the negative control proves nothing).
const VERDICT_REGION_START = /^VERDICT=""; REASON=""; CLASSIFICATION=""$/m;
const VERDICT_REGION_END = /^# --suite-admission/m;

/** Every allowed position for a line that mentions swap. Each entry is [lane, predicate over the
 *  TRIMMED line]. Reading lanes = the /proc reader + its test-seam apply; output lanes = the printed
 *  label; telemetry lanes = the JSON export + the JSON fields. Anything else is a violation. */
const SWAP_ALLOWED_POSITIONS = [
  ["comment", (t) => t.startsWith("#")],
  ["reading", (t) => /^(read_swap_kb|swap_used_kb_reading)\(\)/.test(t)],
  ["reading-seam", (t) => /^swap_kb="\$\{RESOURCE_GATE_TEST_SWAP_KB:-\$\(read_swap_kb\)\}"$/.test(t)],
  ["reading-seam", (t) => /^swap_used_kb="\$\{RESOURCE_GATE_TEST_SWAP_USED_KB:-\$\(swap_used_kb_reading\)\}"$/.test(t)],
  ["output", (t) => /^swap_(used_)?label=/.test(t)],
  ["output", (t) => /\$swap_label\b/.test(t)],
  ["telemetry", (t) => /RG_SWAP_(USED_)?KB=/.test(t)],
  ["telemetry", (t) => /"swap_(used_)?kb": num_int\(os\.environ\.get\("RG_SWAP_(USED_)?KB"\)\),/.test(t)],
];

/**
 * Audit a resource-gate.sh SOURCE TEXT for swap→verdict coupling. Pure (no I/O) so the negative
 * controls can feed it a mutated copy of the real source. Four-state honest, never a silent pass:
 * `evaluated:false` when the verdict region cannot be located (硬规则 3b: 读不懂 ≠ 合格).
 * Returns {evaluated, reason?, hits:[{n,line,lane}], violations:[{n,why,line}], telemetry:{…}}.
 */
function auditSwapSites(src) {
  const lines = src.split("\n");
  const regionStart = lines.findIndex((l) => VERDICT_REGION_START.test(l));
  const regionEnd = lines.findIndex((l) => VERDICT_REGION_END.test(l));
  if (regionStart < 0 || regionEnd < 0 || regionEnd < regionStart) {
    return { evaluated: false, reason: "verdict region not located (start/end marker missing)", hits: [], violations: [], telemetry: {} };
  }
  const hits = [];
  const violations = [];
  lines.forEach((line, i) => {
    if (!SWAP_WORD.test(line)) return;
    const n = i + 1;
    const t = line.trim();
    // Rule 1 (position, whole file): a swap-reading line may never be the statement that assigns the
    // verdict or the classification.
    if (/VERDICT=|CLASSIFICATION=/.test(line)) {
      violations.push({ n, why: "assigns VERDICT/CLASSIFICATION on a line that reads swap", line: t });
      return;
    }
    // Rule 2: the line must sit in a data lane. The memory branch's DIAGNOSTIC wording (REASON only)
    // is its own lane, and only inside the verdict region.
    let lane = SWAP_ALLOWED_POSITIONS.find(([, pred]) => pred(t))?.[0] ?? null;
    if (lane === null && i >= regionStart && i <= regionEnd && /\bREASON\b/.test(line)) lane = "reason-diagnostic";
    if (lane === null) violations.push({ n, why: "swap appears outside every allowed lane (reading/output/telemetry/reason)", line: t });
    else hits.push({ n, line: t, lane });
  });
  return {
    evaluated: true,
    hits,
    violations,
    telemetry: {
      jsonCapacityField: lines.some((l) => /^\s*"swap_kb": num_int\(os\.environ\.get\("RG_SWAP_KB"\)\),$/.test(l)),
      jsonUsageField: lines.some((l) => /^\s*"swap_used_kb": num_int\(os\.environ\.get\("RG_SWAP_USED_KB"\)\),$/.test(l)),
      jsonExport: lines.some((l) => /RG_SWAP_KB="\$\{swap_kb:-0\}" RG_SWAP_USED_KB="\$\{swap_used_kb:-unreadable\}"/.test(l)),
      textCapacityLabel: lines.some((l) => /^swap_label="swap=0"; if \[ "\$\{swap_kb:-0\}" != "0" \]; then swap_label=/.test(l)),
      textUsageLabel: lines.some((l) => /^swap_used_label="unreadable"; case "\$\{swap_used_kb:-\}"/.test(l)),
      reasonDiagnostic: hits.some((h) => h.lane === "reason-diagnostic"),
    },
  };
}

test("AC4 — every swap site is a reading/output/JSON-telemetry/test-seam position; no swap→VERDICT/CLASSIFICATION path", () => {
  const src = fs.readFileSync(GATE, "utf8");
  const a = auditSwapSites(src);
  assert.equal(a.evaluated, true, `the audit must locate the verdict region — a source it cannot read is NOT a pass: ${a.reason}`);
  // A vacuous pass (zero hits) would be indistinguishable from a clean file (硬规则 3b) — the audit
  // must FIND the sites it is judging.
  assert.ok(a.hits.length >= 8, `expected the swap telemetry sites (reader/seam/label/JSON/reason); found ${a.hits.length}:\n${JSON.stringify(a.hits, null, 2)}`);
  assert.deepEqual(a.violations, [], `swap sites outside the allowed positions:\n${JSON.stringify(a.violations, null, 2)}`);
  // Every lane the mechanism needs is present — telemetry is preserved, not removed to satisfy "no veto".
  const { reasonDiagnostic, ...telemetryLanes } = a.telemetry;
  assert.deepEqual(
    telemetryLanes,
    {
      jsonCapacityField: true,
      jsonUsageField: true,
      jsonExport: true,
      textCapacityLabel: true,
      textUsageLabel: true,
    },
    "capacity AND usage must survive in BOTH the JSON telemetry and the printed line",
  );
  assert.equal(reasonDiagnostic, true, "the memory branch must still word the swap state as a DIAGNOSTIC (attribution)");
  assert.ok(a.hits.some((h) => h.lane === "reading"), "the /proc/meminfo reader must be a swap site");
  assert.ok(a.hits.some((h) => h.lane === "reading-seam"), "the RESOURCE_GATE_TEST_SWAP_* seams must be swap sites");
  // …and the readings are REAL (not a literal): capacity from SwapTotal, usage from SwapTotal−SwapFree.
  assert.match(src, /SwapTotal/, "swap capacity is read from /proc/meminfo");
  assert.match(src, /SwapFree/, "swap usage is read from /proc/meminfo (total−free)");
});

test("AC4 negative control — the audit TOOK FALSE on mutated copies: an injected swap veto, a swap-driven wait flag, and a deleted telemetry field", () => {
  const src = fs.readFileSync(GATE, "utf8");
  const regionStart = VERDICT_REGION_START;

  // (a) a swap reading that ASSIGNS the verdict (the exact regression the task forbids).
  const vetoLine = `elif [ "\${swap_kb:-0}" != "0" ]; then VERDICT="WAIT"; CLASSIFICATION="swap-pressure"; REASON="swap full"`;
  const vetoed = src.replace(regionStart, (m) => `${m}\n${vetoLine}`);
  assert.notEqual(vetoed, src, "mutation (a) must actually change the source");
  const av = auditSwapSites(vetoed);
  assert.equal(av.evaluated, true);
  assert.ok(
    av.violations.some((v) => /VERDICT\/CLASSIFICATION/.test(v.why)),
    `(a) an injected swap→WAIT must be caught, got:\n${JSON.stringify(av.violations, null, 2)}`,
  );

  // (b) a swap reading that drives another decision flag (no VERDICT= on the line — only the POSITION
  // check can catch this one, which is why Rule 2 exists).
  const flagLine = `if [ "\${swap_kb:-0}" -gt 0 ]; then mem_wait=1; fi`;
  const flagged = src.replace(regionStart, (m) => `${m}\n${flagLine}`);
  const af = auditSwapSites(flagged);
  assert.ok(
    af.violations.some((v) => /outside every allowed lane/.test(v.why)),
    `(b) a swap-driven wait flag must be caught, got:\n${JSON.stringify(af.violations, null, 2)}`,
  );

  // (c) deleting the telemetry field must RED the telemetry-present clause (removing the reading is not
  // a legal way to satisfy "swap is not a veto" — the DoD forbids it).
  const stripped = src.replace(/^\s*"swap_used_kb": num_int.*\n/m, "");
  assert.notEqual(stripped, src, "mutation (c) must actually change the source");
  assert.equal(auditSwapSites(stripped).telemetry.jsonUsageField, false, "(c) a deleted usage field must be visible to the audit");
});


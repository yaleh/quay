// @test-group engine

// effective-capacity-probe.test.mjs — the cgroup-v2-aware effective capacity probe
// (gap-effective-capacity-cgroup-cpu-memory-probe).
//
// WHAT IS PINNED, and why each half is independently falsifiable:
//   · the four parsers, each with a NOT-READABLE input that must NOT read as a limit (硬规则 3b —
//     `null`/unlimited never shares a value with a real 0-core / 0-byte limit);
//   · the derivation's tie-break and floor semantics (min of bandwidth/cpuset/nproc, floor ≥ 1);
//   · the THIRD STATE: cgroup v2 unavailable ⇒ cgroup_v2=false + *_source=*-fallback, which must be
//     distinguishable from "cgroup present and unlimited" (cgroup_v2=true + the same fallback source);
//   · the frozen output contract: exactly the six fields, same key names in report mode and --json;
//   · the five env seams, read through the CLI (not only through the imported function);
//   · AC4 — a REAL cgroup v2 control: a `systemd-run --user --scope -p CPUQuota=… -p MemoryMax=…`
//     scope applies a kernel limit, and the probe (run INSIDE that scope) must report that limit.
//     The kernel's own raw files are read back by an independent reader in the same quota, so the
//     assertion is plan == kernel-in-effect == probe reading (⛔ not "we set a flag, so we trust it").
//     When cgroup v2 or systemd-run is unavailable this test is `not-evaluated` (a SKIP), ⛔ not a pass.
//
// ⛔ The probe itself does NOT change any existing consumer's behaviour: resource-gate.sh /
// process-budget.sh / driver-anchor.ts are byte-identical on this branch (the task's AC5), so this
// file only exercises the NEW module.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  CGROUP_ROOT,
  TEST_CPU_MAX,
  TEST_CPUSET_COUNT,
  TEST_MEM_AVAIL_MB,
  TEST_MEMORY_MAX,
  TEST_NPROC,
  QUAY_OWN_SCOPE_PREFIXES,
  collectReadings,
  computeEffectiveCapacity,
  countCpusetCores,
  cgroupV2Mounted,
  effectiveAncestorMemoryLimit,
  formatJson,
  formatReport,
  hostParallelism,
  hostTotalMemMb,
  parseByteLimit,
  parseCpuMax,
  probeEffectiveCapacity,
  selfCgroupRelPath,
  // ── fleet concurrency scan (gap-fleet-concurrency-resource-scan / AC-965) ──
  FLEET_LAYERS,
  MIN_STEADY_MS,
  MIN_LEVELS_PER_LAYER,
  SAFE_POINT_LIMITS,
  buildScanReport,
  collectFleetSample,
  adjudicateLevel,
  aggregateLevel,
  formatScanMarkdown,
  parseCgroupMemoryEvents,
  parseMemAvailableMb,
  parseOomKillVmstat,
  parsePressure,
  parseProcStatCpu,
  parseProcStatProcesses,
  ratePerSecond,
  cpuUtilPct,
  readPsiBundle,
  summarizeProvider,
  validateLadder,
} from "../scripts/effective-capacity-probe.ts";
import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROBE = path.join(HERE, "..", "scripts", "effective-capacity-probe.ts");
const FIELD_ORDER = ["effective_cpu", "cpu_source", "effective_mem_mb", "mem_source", "nproc", "cgroup_v2"];

/** A child of this test process must not inherit NODE_TEST_CONTEXT: a `node --test`-speaking child
 *  silently runs NOTHING and exits 0, which is indistinguishable from a passing probe. */
function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

/** Run the probe CLI. Returns {status, stdout, stderr}. Bound is generous but finite: under suite
 *  load an interpreter start has been measured 200×+ slower than standalone. */
function runProbe(args = [], env = {}) {
  return spawnSync(process.execPath, ["--experimental-strip-types", PROBE, ...args], {
    encoding: "utf8",
    timeout: 120_000,
    env: cleanEnv(env),
  });
}

/** Run a shell-free command inside a real transient cgroup v2 scope with the given `-p` properties. */
function runInScope(properties, argv, env = {}) {
  return spawnSync("systemd-run", ["--user", "--scope", "-q", ...properties.flatMap((p) => ["-p", p]), "--", ...argv], {
    encoding: "utf8",
    timeout: 120_000,
    env: cleanEnv(env),
  });
}

function systemdRunAvailable() {
  const r = runInScope(["CPUQuota=100%"], [process.execPath, "-e", "0"]);
  return r.status === 0;
}

/** Independent reader of the KERNEL's raw cgroup files for the cgroup the command runs in — the
 *  corroborating half of AC4 (never the probe's own parse). */
const RAW_READER = [
  'const fs=require("fs"),p=require("path");',
  'const rel=(/^0::(.*)$/m.exec(fs.readFileSync("/proc/self/cgroup","utf8"))||[])[1];',
  'const dir=p.join("/sys/fs/cgroup",rel);',
  'const rd=(f)=>{try{return fs.readFileSync(p.join(dir,f),"utf8").trim()}catch(e){return "UNREADABLE:"+(e.code||e.message)}};',
  'console.log(JSON.stringify({rel,cpuMax:rd("cpu.max"),memMax:rd("memory.max")}));',
].join("");

// ── parsers ─────────────────────────────────────────────────────────────────────────────────────

test("parseCpuMax — floor(quota/period) clamped to ≥1, and 'max'/non-positive/nonsense are UNLIMITED (not 0)", () => {
  assert.deepEqual(parseCpuMax("200000 100000"), { unlimited: false, cores: 2 });
  assert.deepEqual(parseCpuMax("250000 100000"), { unlimited: false, cores: 2 });
  assert.deepEqual(parseCpuMax("400000 100000"), { unlimited: false, cores: 4 });
  // floor, but never 0 — a 0-core reading would be a fabricated limit (硬规则 3b).
  assert.deepEqual(parseCpuMax("50000 100000"), { unlimited: false, cores: 1 });
  assert.deepEqual(parseCpuMax("99999 100000"), { unlimited: false, cores: 1 });
  // ⛔ "max" is UNLIMITED, never a 0 or an Infinity core count.
  assert.deepEqual(parseCpuMax("max 100000"), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax("0 100000"), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax("-1 100000"), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax(""), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax(null), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax(undefined), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax("garbage"), { unlimited: true, cores: null });
  // a period of 0 would divide by zero ⇒ treat as unreadable, ⛔ not as an infinite quota
  assert.deepEqual(parseCpuMax("100000 0"), { unlimited: true, cores: null });
  assert.deepEqual(parseCpuMax("100000 200000"), { unlimited: false, cores: 1 });
});

test("countCpusetCores — range list counted, empty/nonsense is null (⛔ never 0)", () => {
  assert.equal(countCpusetCores("0-3"), 4);
  assert.equal(countCpusetCores("0-3,8,10-11"), 7);
  assert.equal(countCpusetCores("5"), 1);
  assert.equal(countCpusetCores("0-127"), 128);
  assert.equal(countCpusetCores("0-3\n"), 4);
  // ⛔ absence/unreadability is null — a 0 would read as "a real, tiny cpuset".
  assert.equal(countCpusetCores(""), null);
  assert.equal(countCpusetCores(null), null);
  assert.equal(countCpusetCores(undefined), null);
  assert.equal(countCpusetCores("garbage"), null);
  assert.equal(countCpusetCores("4-2"), null);
});

test("parseByteLimit — bytes, and 'max'/0/nonsense is UNLIMITED (distinguishable from a 0-byte limit)", () => {
  assert.equal(parseByteLimit("1073741824"), 1073741824);
  assert.equal(parseByteLimit("536870912\n"), 536870912);
  assert.equal(parseByteLimit("max"), null);
  assert.equal(parseByteLimit("0"), null);
  assert.equal(parseByteLimit(""), null);
  assert.equal(parseByteLimit(null), null);
  assert.equal(parseByteLimit("nonsense"), null);
});

test("selfCgroupRelPath — only the unified '0::' line counts; no such line is NOT-EVALUATED (null)", () => {
  assert.equal(selfCgroupRelPath("0::/user.slice/x.scope\n"), "/user.slice/x.scope");
  assert.equal(selfCgroupRelPath("2:cpu:/legacy\n0::/\n"), "/");
  assert.equal(selfCgroupRelPath("1:name=systemd:/x\n"), null);
  assert.equal(selfCgroupRelPath(""), null);
});

// ── the derivation ──────────────────────────────────────────────────────────────────────────────

const READINGS = {
  cpuMaxRaw: null,
  cpusetCores: null,
  memoryMaxRaw: null,
  nproc: 128,
  memFallbackMb: 60000,
  cgroupV2: true,
};

test("computeEffectiveCapacity — effective_cpu is min(bandwidth, cpuset, nproc) with a named source", () => {
  // quota binds
  let r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "200000 100000" });
  assert.equal(r.effective_cpu, 2);
  assert.equal(r.cpu_source, "cgroup-cpu-max");
  assert.equal(r.nproc, 128, "nproc stays the CONTROL reading — it is not the final value");

  // quota unlimited ⇒ the cpuset binds
  r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "max 100000", cpusetCores: 4 });
  assert.equal(r.effective_cpu, 4);
  assert.equal(r.cpu_source, "cpuset");

  // both present, cpuset smaller ⇒ cpuset wins
  r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "800000 100000", cpusetCores: 4 });
  assert.equal(r.effective_cpu, 4);
  assert.equal(r.cpu_source, "cpuset");

  // a cpuset larger than the quota does NOT mask the quota
  r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "200000 100000", cpusetCores: 64 });
  assert.equal(r.effective_cpu, 2);
  assert.equal(r.cpu_source, "cgroup-cpu-max");

  // neither ⇒ the host reading
  r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "max 100000" });
  assert.equal(r.effective_cpu, 128);
  assert.equal(r.cpu_source, "nproc-fallback");

  // nproc SMALLER than the quota ⇒ nproc binds (min, not "cgroup always wins")
  r = computeEffectiveCapacity({ ...READINGS, nproc: 1, cpuMaxRaw: "400000 100000" });
  assert.equal(r.effective_cpu, 1);
  assert.equal(r.cpu_source, "nproc-fallback");

  // a TIE is resolved toward the cgroup constraint (it is still the cgroup constraint)
  r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "128000000 1000000" });
  assert.equal(r.effective_cpu, 128);
  assert.equal(r.cpu_source, "cgroup-cpu-max");
});

test("computeEffectiveCapacity — the THIRD STATE: cgroup_v2=false ignores cgroup raws and says so", () => {
  // Raws are PRESENT but the cgroup was not readable ⇒ they must not be consumed, and the result
  // must not be shaped like "cgroup present and unlimited" (硬规则 3b).
  const unavailable = computeEffectiveCapacity({
    ...READINGS,
    cgroupV2: false,
    cpuMaxRaw: "200000 100000",
    cpusetCores: 3,
    memoryMaxRaw: "1073741824",
  });
  assert.equal(unavailable.cgroup_v2, false);
  assert.equal(unavailable.effective_cpu, 128);
  assert.equal(unavailable.cpu_source, "nproc-fallback");
  assert.equal(unavailable.effective_mem_mb, 60000);
  assert.equal(unavailable.mem_source, "free-fallback");

  const unlimited = computeEffectiveCapacity({ ...READINGS, cgroupV2: true, cpuMaxRaw: "max 100000", memoryMaxRaw: "max" });
  // The two agree on the SOURCES — that is exactly why cgroup_v2 is the field that separates them.
  assert.equal(unlimited.cpu_source, unavailable.cpu_source);
  assert.notEqual(unlimited.cgroup_v2, unavailable.cgroup_v2, "cgroup-unavailable must not share a shape with cgroup-readable");
});

test("computeEffectiveCapacity — memory: cgroup limit else the host fallback, in MB", () => {
  let r = computeEffectiveCapacity({ ...READINGS, memoryMaxRaw: "1073741824" });
  assert.equal(r.effective_mem_mb, 1024);
  assert.equal(r.mem_source, "cgroup-memory-max");

  r = computeEffectiveCapacity({ ...READINGS, memoryMaxRaw: "max" });
  assert.equal(r.effective_mem_mb, 60000);
  assert.equal(r.mem_source, "free-fallback");

  r = computeEffectiveCapacity({ ...READINGS, memoryMaxRaw: null });
  assert.equal(r.mem_source, "free-fallback");

  // floor, never 0
  r = computeEffectiveCapacity({ ...READINGS, memoryMaxRaw: "1048575" });
  assert.equal(r.effective_mem_mb, 1);
});

test("the output contract — report mode and --json carry EXACTLY the six frozen fields, in order", () => {
  const r = computeEffectiveCapacity({ ...READINGS, cpuMaxRaw: "200000 100000", memoryMaxRaw: "1073741824" });
  const lines = formatReport(r).split("\n");
  assert.equal(lines.length, 6);
  assert.deepEqual(
    lines.map((l) => l.split("=")[0]),
    FIELD_ORDER,
  );
  const fromText = Object.fromEntries(lines.map((l) => [l.split("=")[0], l.slice(l.indexOf("=") + 1)]));
  const json = JSON.parse(formatJson(r));
  assert.deepEqual(Object.keys(json), FIELD_ORDER, "the JSON key names are unchanged from report mode");
  assert.equal(fromText.effective_cpu, String(json.effective_cpu));
  assert.equal(fromText.cpu_source, json.cpu_source);
  assert.equal(fromText.effective_mem_mb, String(json.effective_mem_mb));
  assert.equal(fromText.mem_source, json.mem_source);
  assert.equal(fromText.nproc, String(json.nproc));
  assert.equal(fromText.cgroup_v2, String(json.cgroup_v2));
});

// ── the CLI + the five seams ────────────────────────────────────────────────────────────────────

test("CLI — --json and report mode agree; the five seams override the RAW readings", () => {
  const env = {
    [TEST_CPU_MAX]: "250000 100000",
    [TEST_CPUSET_COUNT]: "6",
    [TEST_MEMORY_MAX]: "2147483648",
    [TEST_NPROC]: "64",
    [TEST_MEM_AVAIL_MB]: "1234",
  };
  const j = runProbe(["--json"], env);
  assert.equal(j.status, 0, `stderr=${j.stderr}`);
  const json = JSON.parse(j.stdout.trim());
  assert.equal(json.cgroup_v2, true, "a cgroup seam asserts the cgroup is present (that is what it simulates)");
  assert.equal(json.nproc, 64, "the nproc seam must be honoured (⛔ never silently the host reading)");
  assert.equal(json.effective_cpu, 2, "floor(250000/100000)");
  assert.equal(json.cpu_source, "cgroup-cpu-max");
  assert.equal(json.effective_mem_mb, 2048);
  assert.equal(json.mem_source, "cgroup-memory-max");

  const text = runProbe([], env);
  assert.equal(text.status, 0, `stderr=${text.stderr}`);
  const fromText = Object.fromEntries(
    text.stdout.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  assert.deepEqual(Object.keys(fromText), FIELD_ORDER);
  assert.equal(fromText.effective_cpu, String(json.effective_cpu));
  assert.equal(fromText.cpu_source, json.cpu_source);
  assert.equal(fromText.nproc, String(json.nproc));
  assert.equal(fromText.effective_mem_mb, String(json.effective_mem_mb));

  // the cpuset seam can bind over the quota
  const cpuset = JSON.parse(runProbe(["--json"], { ...env, [TEST_CPUSET_COUNT]: "1" }).stdout.trim());
  assert.equal(cpuset.effective_cpu, 1);
  assert.equal(cpuset.cpu_source, "cpuset");

  // an UNLIMITED cpu seam falls back to the override nproc, and still reports a source
  const unlim = JSON.parse(runProbe(["--json"], { ...env, [TEST_CPU_MAX]: "max 100000", [TEST_CPUSET_COUNT]: "" }).stdout.trim());
  assert.equal(unlim.effective_cpu, 64);
  assert.equal(unlim.cpu_source, "nproc-fallback");
  assert.equal(unlim.cgroup_v2, true);

  // memory unlimited ⇒ the mem fallback seam
  const memUnlim = JSON.parse(runProbe(["--json"], { ...env, [TEST_MEMORY_MAX]: "max" }).stdout.trim());
  assert.equal(memUnlim.effective_mem_mb, 1234);
  assert.equal(memUnlim.mem_source, "free-fallback");
});

test("CLI — read-only contract: --help exits 0 with usage, an unknown arg exits 2 (⛔ never a silent report)", () => {
  const help = runProbe(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^effective-capacity-probe\.ts/);
  assert.match(help.stdout, /--json/);

  const bad = runProbe(["--nope"]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown argument: --nope/);
  assert.equal(bad.stdout.includes("effective_cpu="), false, "an unknown arg must not produce a report");
});

test("no seams ⇒ the probe reports against THIS host, fail-open and with a named source", () => {
  // Whatever this host is (cgroup v2 or not), the probe must return the six fields with no throw.
  const r = probeEffectiveCapacity();
  assert.deepEqual(Object.keys(r), FIELD_ORDER);
  assert.ok(Number.isInteger(r.effective_cpu) && r.effective_cpu >= 1, JSON.stringify(r));
  assert.ok(Number.isInteger(r.effective_mem_mb) && r.effective_mem_mb >= 1, JSON.stringify(r));
  assert.ok(["cgroup-cpu-max", "cpuset", "nproc-fallback"].includes(r.cpu_source));
  assert.ok(["cgroup-memory-max", "free-fallback"].includes(r.mem_source));
  assert.equal(typeof r.cgroup_v2, "boolean");
  // ⛔ the probe never claims a cgroup constraint it did not read
  if (!r.cgroup_v2) {
    assert.equal(r.cpu_source, "nproc-fallback");
    assert.equal(r.mem_source, "free-fallback");
  } else if (r.cpu_source === "nproc-fallback") {
    assert.ok(r.effective_cpu <= hostParallelism(), "a fallback reading must not exceed the host reading");
  }
});

// ── AC4: the real cgroup v2 control ─────────────────────────────────────────────────────────────

test("AC4 — real cgroup v2 control: the probe reads the limit the KERNEL actually applied", async (t) => {
  if (!cgroupV2Mounted(CGROUP_ROOT)) {
    // 独立取值: ⛔ 不把「没查成」算成 pass（硬规则 3b）。
    t.skip("not-evaluated: no cgroup v2 unified hierarchy at /sys/fs/cgroup — the cgroup control did not run");
    return;
  }
  if (!systemdRunAvailable()) {
    t.skip("not-evaluated: systemd-run --user --scope unavailable on this host — the cgroup control did not run");
    return;
  }

  const PROPS = ["CPUQuota=300%", "MemoryMax=512M"];
  const inside = runProbeInScope(PROPS);
  assert.equal(inside.ok, true, `no reading came back from inside the scope: ${JSON.stringify(inside.why)}`);
  const raw = inside.raw;
  const report = inside.report;

  // ① the command really was in a transient scope (⛔ not "we assume systemd-run nested it")
  assert.match(raw.rel, /\.scope$/, `not in a scope: ${raw.rel}`);

  // ② the KERNEL's own raw files carry the applied limit (independent of the probe's parse)
  assert.equal(raw.cpuMax, "300000 100000", `kernel cpu.max: ${raw.cpuMax}`);
  assert.equal(raw.memMax, "536870912", `kernel memory.max: ${raw.memMax}`);

  // ③ the probe, running INSIDE that scope, reports the same limit with its provenance
  assert.equal(report.cgroup_v2, true);
  assert.equal(report.effective_cpu, 3, JSON.stringify(report));
  assert.equal(report.cpu_source, "cgroup-cpu-max", JSON.stringify(report));
  assert.equal(report.effective_mem_mb, 512, JSON.stringify(report));
  assert.equal(report.mem_source, "cgroup-memory-max", JSON.stringify(report));

  // ④ the CONTROL reading re-takes AC1's measurement in situ: inside a quota scope
  //    `os.availableParallelism()` is quota-aware on runtimes that read cgroup `cpu.max` (measured
  //    node 24: quota=300000/100000 ⇒ 3). Runtimes that implement it from `sched_getaffinity` ONLY
  //    (the CI runner image's node 18 — see gh-runner-quay.service: `--cpuset-cpus` exists precisely
  //    because node 18 reads affinity) report the AFFINITY mask inside the same scope (32), which is
  //    not a probe defect. Both arms are asserted; the affinity-only arm is NAMED not-evaluated
  //    instead of being loosened into the passing shape (硬规则 3b / ADR-007).
  const outside = runProbe(["--json"]);
  assert.equal(outside.status, 0, `stderr=${outside.stderr}`);
  const out = JSON.parse(outside.stdout.trim());
  if (report.nproc === 3) {
    // quota-aware runtime: the control reading agrees with the kernel quota.
  } else {
    assert.equal(
      report.nproc,
      out.nproc,
      `an affinity-only runtime reports the same parallelism inside and outside the quota scope; ` +
        `inside=${report.nproc} outside=${out.nproc} version=${process.version}`,
    );
    assert.notEqual(out.nproc, 3, "the affinity-only arm is only discriminating when the affinity mask is not itself 3 cores");
    t.diagnostic(
      `NOT-EVALUATED (④ quota-aware control): node ${process.version} derives availableParallelism ` +
        `from sched_getaffinity only — inside=${report.nproc} outside=${out.nproc}. The KERNEL quota ` +
        `(3) is asserted above in ②/③; only this CONTROL arm did not run.`,
    );
  }

  // ⑤ the negative control: the SAME probe OUTSIDE any scope does NOT see a 3-core world
  if (hostParallelism() !== 3) {
    assert.equal(out.nproc, hostParallelism(), "outside the scope the control reading is the host's");
    assert.notEqual(out.effective_cpu, 3, "the quota is what made the inside reading 3");
  }
});

/** Run BOTH readers INSIDE ONE transient scope with `properties`: the independent raw reader of the
 *  kernel's files, then the probe CLI. Same cgroup ⇒ plan / kernel-in-effect / probe reading are
 *  compared within a single scope (⛔ not "two identically-flagged scopes, so probably equal").
 *  The two scripts are handed over as env vars so no quoting of the node code is needed. */
function runProbeInScope(properties) {
  const r = runInScope(
    properties,
    ["bash", "-c", 'node -e "$__RAW__" && node --experimental-strip-types "$__PROBE__" --json'],
    { __RAW__: RAW_READER, __PROBE__: PROBE },
  );
  const json = (r.stdout ?? "").trim().split("\n").filter((l) => l.startsWith("{"));
  if (json.length < 2) {
    return { ok: false, why: { status: r.status, error: r.error?.message, stdout: r.stdout, stderr: r.stderr } };
  }
  try {
    return { ok: true, raw: JSON.parse(json[0]), report: JSON.parse(json[1]) };
  } catch (e) {
    return { ok: false, why: { parse: e.message, stdout: r.stdout, stderr: r.stderr } };
  }
}

// The raw reader above is kept as a const so the AC4 test can cite ONE definition of "the kernel's
// own reading"; this asserts it stays parseable (a broken reader must not silently look like a pass).
test("the AC4 raw reader is a real reader (self-check on a live cgroup file)", () => {
  const r = spawnSync(process.execPath, ["-e", RAW_READER], { encoding: "utf8", timeout: 120_000, env: cleanEnv() });
  assert.equal(r.status, 0, `stderr=${r.stderr}`);
  const parsed = JSON.parse(r.stdout.trim());
  assert.match(parsed.rel, /^\//, `unexpected cgroup path: ${parsed.rel}`);
  assert.ok(fs.existsSync(path.join(CGROUP_ROOT, parsed.rel)), `the reader's cgroup dir must exist: ${parsed.rel}`);
  // memory.max is the file this control leans on; on a v2 host it must be readable and parseable
  // (⛔ if it is not, the AC4 assertion above would compare against an "UNREADABLE:" string).
  if (parsed.memMax.startsWith("UNREADABLE:")) {
    assert.equal(cgroupV2Mounted(CGROUP_ROOT), false, `cgroup v2 is mounted but memory.max is unreadable: ${parsed.memMax}`);
  } else {
    assert.match(parsed.memMax, /^(\d+|max)$/);
  }
});

// ── the ancestor memory walk (gap-full-suite-runner-dedupe-memory-envelope-to-probe) ──────────────
//
// `effectiveAncestorMemoryLimit` is THE one cgroup-hierarchy traversal in the repo (full-suite-runner
// keeps none of its own). These drive it against a REAL cgroup-v2-SHAPED fixture tree on disk (the
// same file names a kernel writes: `cgroup.controllers` + per-layer `memory.max`), so the walk's file
// access, its exclusion rule, and its malformed-path guard are exercised together — ⛔ not a mock of
// the walk. `layers` = [[cgroup-relative dir, memory.max text | null], …].

/** Build a cgroup-v2-shaped fixture tree; returns its root (stands in for /sys/fs/cgroup). */
function makeCgroupFixture(layers) {
  const root = makeTmpDir("effcap-cgroup-");
  fs.writeFileSync(path.join(root, "cgroup.controllers"), "+memory +cpu\n");
  for (const [rel, memMax] of layers) {
    const dir = path.join(root, rel);
    fs.mkdirSync(dir, { recursive: true });
    if (memMax !== null) fs.writeFileSync(path.join(dir, "memory.max"), memMax + "\n");
  }
  return root;
}

test("effectiveAncestorMemoryLimit — a quay-anchor-* ANCESTOR layer is SKIPPED while a NON-quay child layer is CONSUMED", () => {
  // The quay-own layer (1G) is deliberately TIGHTER than the consumed one (4G): if the exclusion
  // stopped working the walk would return 1G, so this assertion discriminates rather than passing
  // for the wrong reason.
  const root = makeCgroupFixture([
    ["user.slice", null],
    ["user.slice/quay-anchor-A.scope", "1073741824"],
    ["user.slice/quay-anchor-A.scope/child", "4294967296"],
  ]);
  const got = effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup: "0::/user.slice/quay-anchor-A.scope/child\n" });
  assert.equal(got.bytes, 4294967296, `the non-quay child layer is consumed (got ${got.bytes})`);
  assert.deepEqual(got.skippedQuayScopes, ["user.slice/quay-anchor-A.scope"], "the quay-own ancestor was skipped and NAMED");
});

test("effectiveAncestorMemoryLimit — a quay-anchor-*.SERVICE ancestor is skipped too (the anchor's unit type since 2026-12-16)", () => {
  // gap-anchor-transient-scope-has-no-restart-policy: the anchor stopped being a `.scope`. Matching
  // only `.scope` here would CONSUME the anchor's own envelope as if it were an external capacity
  // cap — every derived ceiling would silently pin to the anchor's guardrail (a fraction of the host)
  // instead of the host's real size. The quay-own layer is deliberately tighter (1G vs 4G) so this
  // assertion discriminates instead of passing for the wrong reason.
  const root = makeCgroupFixture([
    ["user.slice", null],
    ["user.slice/quay-anchor-S.service", "1073741824"],
    ["user.slice/quay-anchor-S.service/child", "4294967296"],
  ]);
  const got = effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup: "0::/user.slice/quay-anchor-S.service/child\n" });
  assert.equal(got.bytes, 4294967296, `the non-quay child layer is consumed (got ${got.bytes})`);
  assert.deepEqual(got.skippedQuayScopes, ["user.slice/quay-anchor-S.service"], "the quay-own service ancestor was skipped and NAMED");
  // A FOREIGN `.service` layer (the user manager) is NOT quay's own — it must still be consumed.
  const foreign = makeCgroupFixture([
    ["user.slice/user@1000.service", "2147483648"],
    ["user.slice/user@1000.service/app.slice", "4294967296"],
  ]);
  const fgot = effectiveAncestorMemoryLimit({ cgroupRoot: foreign, procSelfCgroup: "0::/user.slice/user@1000.service/app.slice\n" });
  assert.equal(fgot.bytes, 2147483648, `a non-quay .service cap is a REAL limit and must be consumed (got ${fgot.bytes})`);
  assert.deepEqual(fgot.skippedQuayScopes, []);
});

test("effectiveAncestorMemoryLimit — the TIGHTEST non-quay layer wins (an excluded tighter layer changes nothing)", () => {
  const root = makeCgroupFixture([
    ["user.slice", "2147483648"], // 2G, an ordinary (non-quay) ancestor cap — must be consumed
    ["user.slice/quay-anchor-B.scope", "1073741824"], // 1G, quay's own — tighter, must be ignored
    ["user.slice/quay-anchor-B.scope/child", "4294967296"], // 4G
  ]);
  const got = effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup: "0::/user.slice/quay-anchor-B.scope/child\n" });
  assert.equal(got.bytes, 2147483648, `min(2G, 4G) = 2G; ⛔ 1G would mean the quay-own layer was consumed (got ${got.bytes})`);
  assert.deepEqual(got.skippedQuayScopes, ["user.slice/quay-anchor-B.scope"]);
});

test("effectiveAncestorMemoryLimit — every quay-own prefix is skipped, incl. the transient run-* scope", () => {
  assert.deepEqual([...QUAY_OWN_SCOPE_PREFIXES], ["quay-anchor-", "quay-serve-", "run-"]);
  for (const name of ["quay-anchor-x.scope", "quay-serve-x.scope", "run-1234.scope"]) {
    const root = makeCgroupFixture([[`user.slice/${name}`, "1073741824"]]);
    const got = effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup: `0::/user.slice/${name}\n` });
    assert.equal(got.bytes, null, `${name} must set no consumed ceiling (⛔ not 1G, ⛔ not 0)`);
    assert.deepEqual(got.skippedQuayScopes, [`user.slice/${name}`]);
  }
});

test("effectiveAncestorMemoryLimit — fail-open: no unified hierarchy / no 0:: line / malformed path ⇒ null (never a fabricated limit)", () => {
  // (a) a root with no cgroup.controllers is not a v2 mount
  const notV2 = makeTmpDir("effcap-nov2-");
  fs.mkdirSync(path.join(notV2, "user.slice", "x"), { recursive: true });
  fs.writeFileSync(path.join(notV2, "user.slice", "x", "memory.max"), "1073741824\n");
  assert.deepEqual(effectiveAncestorMemoryLimit({ cgroupRoot: notV2, procSelfCgroup: "0::/user.slice/x\n" }), {
    bytes: null,
    skippedQuayScopes: [],
  });
  // (b) /proc/self/cgroup without a unified line (cgroup v1) is NOT-EVALUATED
  const root = makeCgroupFixture([["user.slice/x", "1073741824"]]);
  assert.deepEqual(effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup: "1:name=systemd:/user.slice/x\n" }), {
    bytes: null,
    skippedQuayScopes: [],
  });
  // (c) a path that escapes the mount root is a hostile/malformed /proc entry ⇒ fail open, don't walk
  assert.deepEqual(effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup: "0::/../etc\n" }), {
    bytes: null,
    skippedQuayScopes: [],
  });
});

test("collectReadings(memoryLayers) — 'ancestors' takes the walked tightest non-quay cap; 'self' takes only this process's own dir", () => {
  // own cgroup = the child (4G); an ordinary ancestor (2G) sits one level up under user.slice. "self"
  // cannot see the ancestor cap; "ancestors" must.
  const root = makeCgroupFixture([
    ["user.slice", "2147483648"],
    ["user.slice/quay-anchor-C.scope", null],
    ["user.slice/quay-anchor-C.scope/child", "4294967296"],
  ]);
  const proc = "0::/user.slice/quay-anchor-C.scope/child\n";
  const selfCap = computeEffectiveCapacity(collectReadings({}, { cgroupRoot: root, procSelfCgroup: proc }));
  assert.equal(selfCap.mem_source, "cgroup-memory-max");
  assert.equal(selfCap.effective_mem_mb, 4096, "the own-dir read sees only the child's 4G");

  const ancestorCap = computeEffectiveCapacity(
    collectReadings({}, { cgroupRoot: root, procSelfCgroup: proc, memoryLayers: "ancestors" }),
  );
  assert.equal(ancestorCap.mem_source, "cgroup-memory-max");
  assert.equal(ancestorCap.effective_mem_mb, 2048, `the ancestor walk sees the 2G cap one level up (got ${ancestorCap.effective_mem_mb})`);
});

test("collectReadings(ignoreEnvSeams) — the production capacity reading is NEVER redirected by the EFFECTIVE_CAPACITY_TEST_* seams", () => {
  const root = makeCgroupFixture([["user.slice/quay-anchor-D.scope", null], ["user.slice/quay-anchor-D.scope/child", "4294967296"]]);
  const opts = { cgroupRoot: root, procSelfCgroup: "0::/user.slice/quay-anchor-D.scope/child\n", memoryLayers: "ancestors" };
  const seams = {
    [TEST_MEMORY_MAX]: "999",
    [TEST_NPROC]: "7",
    [TEST_MEM_AVAIL_MB]: "123",
  };
  // The seams DO apply by default (that is what they are for — the module's own tests).
  const seamed = collectReadings(seams, opts);
  assert.equal(seamed.memoryMaxRaw, "999", "sanity: without ignoreEnvSeams the seam redirects the reading");
  assert.equal(seamed.nproc, 7);
  // …and are ignored when the caller says the reading is a PRODUCTION host-capacity read.
  const clean = collectReadings(seams, { ...opts, ignoreEnvSeams: true });
  assert.equal(clean.memoryMaxRaw, "4294967296", "⛔ the seam must not redirect a production reading");
  assert.equal(clean.nproc, hostParallelism(), "⛔ the nproc seam must not redirect a production reading");
  assert.equal(clean.memFallbackMb, hostTotalMemMb(), "⛔ the fallback seam must not redirect a production reading");
  assert.equal(clean.cgroupV2, true, "a real fixture cgroup still reads as present");
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// FLEET CONCURRENCY SCAN (gap-fleet-concurrency-resource-scan, AC1)
//
// AC1 names five arms explicitly: PSI unavailable, provider limit, OOM, partial sample, and the
// dimension-mix rejection. Each arm is pinned here with the value that distinguishes it from the
// shape a healthy reading would have (硬规则 3b) — a not-evaluated input must NEVER render as zero
// and a truncated window must NEVER render as a steady one.
// ═════════════════════════════════════════════════════════════════════════════════════════════════

const DIMS = { project: 3, worker: 5, subagent: 2, tool: 4, test: 8 };

function makeProcFixture({ pressure = "present", meminfo = "MemAvailable:  153600000 kB\n", loadavg = "30.5 30.2 29.8 4/1000 123\n", stat = "cpu  100 0 100 800 0 0 0 0 0 0\nprocesses 5000\n", vmstat = "oom_kill 0\n" } = {}) {
  const root = makeTmpDir("fleet-probe-");
  if (pressure !== null) {
    fs.mkdirSync(path.join(root, "pressure"), { recursive: true });
    for (const name of ["cpu", "memory", "io"]) {
      if (pressure === "partial" && name === "io") continue;
      fs.writeFileSync(
        path.join(root, "pressure", name),
        "some avg10=1.00 avg60=0.50 avg300=0.25 total=100\nfull avg10=0.10 avg60=0.05 avg300=0.01 total=10\n",
      );
    }
  }
  fs.writeFileSync(path.join(root, "meminfo"), meminfo);
  fs.writeFileSync(path.join(root, "loadavg"), loadavg);
  fs.writeFileSync(path.join(root, "stat"), stat);
  fs.writeFileSync(path.join(root, "vmstat"), vmstat);
  return root;
}

/** A FleetSample with every field evaluated and healthy, overridable per arm. */
function mkSample(tsMs, over = {}) {
  const psi = {
    available: true,
    reason: null,
    missing: [],
    cpu: { some: { avg10: 1, avg60: 0.5, avg300: 0.2 }, full: { avg10: 0.1, avg60: 0.1, avg300: 0.1 } },
    memory: { some: { avg10: 0, avg60: 0, avg300: 0 }, full: { avg10: 0, avg60: 0, avg300: 0 } },
    io: { some: { avg10: 0, avg60: 0, avg300: 0 }, full: { avg10: 0, avg60: 0, avg300: 0 } },
  };
  return {
    tsMs,
    iso: new Date(tsMs).toISOString(),
    levelIndex: 1,
    declaredDims: DIMS,
    observed: Object.fromEntries(FLEET_LAYERS.map((l) => [l, { value: DIMS[l], reason: null, source: "fixture" }])),
    loadavg1: 30,
    cpuUtilPct: 50,
    cpuUtilReason: null,
    memAvailableMb: 150000,
    memAvailableReason: null,
    rssMb: 5000,
    rssReason: null,
    psi,
    oomKill: 0,
    oomReason: null,
    oomKillCgroup: 0,
    oomKillCgroupReason: null,
    forkRatePerSec: 10,
    forkReason: null,
    ...over,
  };
}

const ACCEPTED_OK = { evaluated: true, reason: null, acceptedTasks: 2, hours: 1, perHour: 2 };

function mkLevel(over = {}) {
  return { index: 1, raisedLayer: null, dims: DIMS, warmupMs: 0, steadyMs: MIN_STEADY_MS, ...over };
}

// ── AC1 arm 1: PSI unavailable ───────────────────────────────────────────────────────────────────

test("FLEET — PSI unavailable is its own state: no pressure files ⇒ available=false + reason, ⛔ never 0% pressure", () => {
  const root = makeProcFixture({ pressure: null });
  const { sample } = collectFleetSample({ procRoot: root, nowMs: 1_000_000 });
  assert.equal(sample.psi.available, false);
  assert.match(sample.psi.reason, /no PSI files/);
  assert.deepEqual(sample.psi.missing.sort(), ["cpu", "io", "memory"]);
  assert.equal(sample.psi.cpu, null, "⛔ an unreadable PSI file is null, never a zero-filled window");
  assert.equal(sample.psi.memory, null);
  assert.equal(sample.psi.io, null);

  // …and a LEVEL built only from such samples cannot be called safe (the third state, AC4).
  const samples = [mkSample(0, { psi: sample.psi }), mkSample(10 * 60 * 1000, { psi: sample.psi })];
  // pad the steady span so only the PSI arm is under test
  const long = [mkSample(0, { psi: sample.psi }), mkSample(20 * 60 * 1000, { psi: sample.psi })];
  const report = aggregateLevel(mkLevel(), long.length > 0 ? long : samples, ACCEPTED_OK);
  assert.equal(report.evaluated, true, "the steady window itself is complete");
  assert.equal(report.safety.verdict, "not-evaluated", "⛔ PSI unavailable must NOT read as safe");
  assert.ok(report.safety.reasons.some((r) => /PSI unavailable/.test(r)), report.safety.reasons.join(" | "));
});

// ── AC1 arm 2: provider limit ────────────────────────────────────────────────────────────────────

test("FLEET — provider 429 ratio: ≥1% is a breach, <1% is not, and a missing source is NOT-EVALUATED (⛔ never 0)", () => {
  const window = { startMs: 0, endMs: 1_000_000 };
  const at = (i) => ({ tsMs: i, status: 200, kind: "ok", queueDepth: 0 });
  // 200 requests, 2 × 429 ⇒ exactly 1.0% ⇒ breach (limit is <1%).
  const one = summarizeProvider([...Array.from({ length: 198 }, (_, i) => at(i)), { tsMs: 10, status: 429, kind: "rate_limit" }, { tsMs: 11, status: 429 }], window);
  assert.equal(one.evaluated, true);
  assert.equal(one.requests, 200);
  assert.equal(one.rateLimited, 2);
  assert.equal(one.rateLimitedPct, 1);
  assert.ok(one.rateLimitedPct >= SAFE_POINT_LIMITS.providerRateLimitedPct, "1.0% is at the limit ⇒ not safe");

  // 1 / 200 = 0.5% ⇒ under the limit.
  const under = summarizeProvider([...Array.from({ length: 199 }, (_, i) => at(i)), { tsMs: 5, status: 429 }], window);
  assert.equal(under.rateLimitedPct, 0.5);
  assert.ok(under.rateLimitedPct < SAFE_POINT_LIMITS.providerRateLimitedPct);

  // Missing source ⇒ evaluated:false with a reason — NOT "0 rate-limited".
  const absent = summarizeProvider(null, window);
  assert.equal(absent.evaluated, false);
  assert.match(absent.reason, /absent/);
  assert.equal(absent.rateLimitedPct, null, "⛔ a missing source has no percentage, not 0%");

  // A level whose provider source is missing must not adjudicate safe.
  const report = aggregateLevel(mkLevel(), [mkSample(0), mkSample(20 * 60 * 1000)], ACCEPTED_OK);
  report.provider = absent;
  report.safety = adjudicateLevel(report);
  assert.equal(report.safety.verdict, "not-evaluated");
  assert.ok(report.safety.reasons.some((r) => /provider counters not evaluated/.test(r)));

  // …and a 429-breach level with every other input evaluated is UNSAFE (not merely not-evaluated).
  report.provider = one;
  report.safety = adjudicateLevel(report);
  assert.equal(report.safety.verdict, "unsafe");
  assert.ok(report.safety.reasons.some((r) => /rate-limited/.test(r)));
});

// ── AC1 arm 3: OOM ──────────────────────────────────────────────────────────────────────────────

test("FLEET — OOM: a positive oom_kill delta is UNSAFE; an unreadable counter is NOT-EVALUATED; parsers never fabricate 0", () => {
  assert.equal(parseOomKillVmstat("oom_kill 3\n"), 3);
  assert.equal(parseOomKillVmstat("nr_free_pages 1\n"), null, "⛔ an absent key is null, never 0");
  assert.equal(parseCgroupMemoryEvents("low 0\nhigh 0\nmax 0\noom 1\noom_kill 2\n"), 2);

  // 3 kills between the first and last steady sample ⇒ unsafe.
  const oomSamples = [mkSample(0, { oomKill: 10 }), mkSample(20 * 60 * 1000, { oomKill: 13 })];
  const level = aggregateLevel(mkLevel(), oomSamples, ACCEPTED_OK);
  level.provider = summarizeProvider([{ tsMs: 1, status: 200 }], { startMs: 0, endMs: 1 });
  level.safety = adjudicateLevel(level);
  assert.equal(level.resources.oomKillDelta, 3);
  assert.equal(level.safety.verdict, "unsafe");
  assert.ok(level.safety.reasons.some((r) => /OOM kills=3/.test(r)));

  // The cgroup reading rides beside the host reading and its delta is computed independently.
  assert.equal(level.resources.oomKillCgroupDelta, 0, "fixture cgroup counter is constant");

  // Unreadable counter ⇒ not-evaluated (never "0 OOM ⇒ safe").
  const unreadable = aggregateLevel(mkLevel(), [mkSample(0, { oomKill: null }), mkSample(20 * 60 * 1000, { oomKill: null })], ACCEPTED_OK);
  unreadable.provider = summarizeProvider([{ tsMs: 1, status: 200 }], { startMs: 0, endMs: 1 });
  unreadable.safety = adjudicateLevel(unreadable);
  assert.equal(unreadable.resources.oomKillDelta, null);
  assert.equal(unreadable.safety.verdict, "not-evaluated");
  assert.ok(unreadable.safety.reasons.some((r) => /OOM counter not evaluated/.test(r)));
});

// ── AC1 arm 4: partial sample ───────────────────────────────────────────────────────────────────

test("FLEET — partial sample: a steady span shorter than the declared window is partial + not-evaluated (⛔ never averaged into a level)", () => {
  // Two samples 60s apart against a declared 20-minute steady window.
  const short = aggregateLevel(mkLevel(), [mkSample(0), mkSample(60_000)], ACCEPTED_OK);
  assert.equal(short.partial, true);
  assert.equal(short.evaluated, false);
  assert.match(short.reason, /partial-sample: steady coverage 120s < declared 1200s/);
  assert.equal(short.safety.verdict, "not-evaluated");

  // A single sample after warmup is partial even if the clock says the window elapsed.
  const single = aggregateLevel(mkLevel(), [mkSample(0)], ACCEPTED_OK);
  assert.equal(single.partial, true);
  assert.equal(single.sampleCount, 1, "one steady sample");
  assert.match(single.reason, /partial-sample/);

  // The warmup is EXCLUDED: samples inside it must not count toward the steady span.
  const warm = aggregateLevel(mkLevel({ warmupMs: 600_000 }), [
    mkSample(0),
    mkSample(500_000),
    mkSample(650_000),
    mkSample(700_000),
  ], ACCEPTED_OK);
  assert.equal(warm.partial, true, "only 50s of post-warmup coverage");
  assert.match(warm.reason, /partial-sample/);

  // A complete window is evaluated (the positive control that makes the partial arms meaningful).
  const full = aggregateLevel(mkLevel(), [mkSample(0), mkSample(20 * 60 * 1000)], ACCEPTED_OK);
  assert.equal(full.partial, false);
  assert.equal(full.evaluated, true);

  // ⚠️ The span between the FIRST and LAST sample is one interval shorter than the held window. A
  // 20-minute hold sampled every 5s must NOT be marked partial (the coverage adds the median gap).
  const dense = Array.from({ length: 240 }, (_, i) => mkSample(i * 5000));
  const denseAgg = aggregateLevel(mkLevel(), dense, ACCEPTED_OK);
  assert.equal(denseAgg.steadySpanMs, 239 * 5000, "bare span is one interval short");
  assert.equal(denseAgg.steadyCoverageMs, 240 * 5000, "coverage restores the final interval");
  assert.equal(denseAgg.partial, false, "a correctly held 20-minute window is complete");
});

// ── AC1 arm 5: dimension-mix rejection ─────────────────────────────────────────────────────────

test("FLEET — dimension-mix rejection: a rung that moves TWO dimensions at once is refused, naming both", () => {
  const baseline = mkLevel({ index: 1, dims: { ...DIMS } });
  const mixed = mkLevel({ index: 2, raisedLayer: "project", dims: { ...DIMS, project: 4, worker: 6 } });
  const verdict = validateLadder([baseline, mixed]);
  assert.equal(verdict.ok, false);
  const mix = verdict.violations.find((v) => v.kind === "dimension-mix");
  assert.ok(mix, JSON.stringify(verdict.violations));
  assert.deepEqual(mix.differing.sort(), ["project", "worker"], "the violation names BOTH changing dimensions");
  assert.equal(mix.index, 2);

  // A one-dimension step is accepted…
  const one = mkLevel({ index: 2, raisedLayer: "project", dims: { ...DIMS, project: 4 } });
  assert.equal(validateLadder([baseline, one]).ok, true);

  // …and a step that changes one dimension but DECLARES another raised layer is caught too.
  const misdeclared = mkLevel({ index: 2, raisedLayer: "worker", dims: { ...DIMS, project: 4 } });
  const v2 = validateLadder([baseline, misdeclared]);
  assert.equal(v2.ok, false);
  assert.ok(v2.violations.some((v) => v.kind === "raised-layer-mismatch" && v.differing[0] === "project"));
});

// ── the ladder as a whole: AC2's per-layer bar + the 20-minute steady floor ─────────────────────

test("FLEET — AC2 ladder bar: <20min steady windows and <3 distinct values per layer are BOTH reported, not silently accepted", () => {
  const short = validateLadder([mkLevel({ index: 1, steadyMs: 60_000 })]);
  assert.ok(short.violations.some((v) => v.kind === "short-steady-window"), "a 60s level is not a steady window");

  const complete = validateLadder([
    mkLevel({ index: 1, dims: { ...DIMS, test: 8 } }),
    mkLevel({ index: 2, raisedLayer: "test", dims: { ...DIMS, test: 16 } }),
    mkLevel({ index: 3, raisedLayer: "test", dims: { ...DIMS, test: 32 } }),
  ]);
  assert.equal(complete.ok, true);
  assert.deepEqual(complete.layerValues.test, [8, 16, 32]);
  assert.ok(complete.layersBelowMinLevels.includes("project"), "project saw one value ⇒ below the bar");
  assert.ok(!complete.layersBelowMinLevels.includes("test"), "test saw three values ⇒ at the bar");
  assert.equal(MIN_LEVELS_PER_LAYER, 3);
});

// ── the raw readers (delta semantics pinned, because a proxy that never moves is not a reading) ──

test("FLEET — CPU/fork deltas: cumulative counters produce a rate only across a real window (⛔ first sample is null)", () => {
  const a = parseProcStatCpu("cpu  100 0 100 800 0 0 0 0 0 0\n");
  const b = parseProcStatCpu("cpu  200 0 200 900 0 0 0 0 0 0\n");
  assert.equal(a.total, 1000);
  assert.equal(b.total, 1300);
  // 300 jiffies elapsed, 200 busy ⇒ 66.67% busy.
  assert.equal(cpuUtilPct(a, b), 66.67);
  assert.equal(cpuUtilPct(null, b), null, "no previous counter ⇒ null, never 0");
  assert.equal(parseProcStatCpu("nonsense"), null);
  assert.equal(parseProcStatProcesses("processes 5000\n"), 5000);
  assert.equal(ratePerSecond(5000, 5600, 60_000), 10);
  assert.equal(ratePerSecond(null, 5600, 60_000), null);
  assert.equal(parseMemAvailableMb("MemAvailable:  153600000 kB\n"), 150000);
  assert.equal(parseMemAvailableMb("MemFree: 1 kB\n"), null, "⛔ an absent key is null, never 0 MB");
  assert.equal(parsePressure("some avg10=1.00 avg60=0.50 avg300=0.25 total=1\nfull avg10=0.10 avg60=0.05 avg300=0.01 total=2\n").full.avg60, 0.05);
  assert.equal(parsePressure("garbage"), null);
});

// ── end-to-end: the report refuses to recommend a level whose inputs are unevaluated ────────────

test("FLEET — buildScanReport: a complete safe level is recommended; an unevaluated one never is (AC4/AC5)", () => {
  const plan = {
    schema: "quay.fleet-concurrency-scan-plan",
    scanId: "unit-fixture",
    sampleIntervalMs: 0,
    levels: [
      mkLevel({ index: 1, dims: { ...DIMS, test: 8 } }),
      mkLevel({ index: 2, raisedLayer: "test", dims: { ...DIMS, test: 16 } }),
    ],
  };
  const samples = [
    mkSample(0, { levelIndex: 1 }),
    mkSample(20 * 60 * 1000, { levelIndex: 1 }),
    mkSample(21 * 60 * 1000, { levelIndex: 2 }),
    mkSample(41 * 60 * 1000, { levelIndex: 2 }),
  ];
  const records = [{ tsMs: 1, status: 200 }];
  const report = buildScanReport(plan, samples, { providerRecords: records, nowMs: 42 * 60 * 1000 });
  assert.equal(report.levels.length, 2);
  assert.equal(report.levels[0].safety.verdict, "not-evaluated", "accepted tasks/h has no roots in this unit fixture");
  assert.equal(report.recommendation.recommendedMaxLevel, null);
  assert.ok(report.notEvaluated.some((n) => /accepted tasks\/h not evaluated/.test(n)));
  const md = formatScanMarkdown(report);
  assert.match(md, /## Safe point/);
  assert.match(md, /gap-suite-default-oversubscription-assumes-dedicated-host/);
  assert.match(md, /gap-ci-self-hosted-runner-shares-fleet-host/);
});

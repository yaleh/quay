// @test-group lowconc
// @load-sensitive child-spawn
// @load-sensitive-entry 2026-12-07 child-spawn (spawns real `systemd-run --user --scope` scopes; two of them allocate a touched-page 320 MB buffer, one deliberately OOM-killed at 64 MB). Under suite load a scope start can be delayed ⇒ classify load-sensitive, isolate-rerun.
//
// build-memory-scope-contract.test.mjs — gap-build-stage-memory-scope-contract.
//
// The defect: the build-stage memory boundary was `systemd-run --user --unit=… --wait --pipe`,
// which needs the user BUS. The self-hosted runner container runs a user manager without a
// `/run/user/0/bus` socket, so `--unit` dies with `Failed to connect to bus`; the inherited-cgroup
// fallback then refused because `memory.max=max`, and every build failed. The fix adopts the
// transient `--scope` path (it works without the bus) and records, for every build, WHICH boundary
// it ran under and what the cgroup actually measured.
//
// This file pins both halves:
//   • the DECISION (unit): scope argv shape, the OOMPolicy probe, the scope→inherited→refused
//     ladder, and the refusal's named reason — all with injected probes, so no systemd host is
//     needed for a green decision test;
//   • the MEASUREMENT (real): a 64 MB scope really kills a touched-page 320 MB allocation with
//     `memory.peak=67108864` and `oom_kill>=1`, and the same allocation really succeeds without a
//     limit (the no-limit control: without it "the scope killed something" proves nothing);
//   • the NEGATIVE control: with no scope and no inherited hard cgroup the build exits 2 with a
//     named `not-evaluated` reason and the build script is NEVER executed.
//
// Run: scripts/test.sh plugin/test/build-memory-scope-contract.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HELPER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../packages/quay/scripts/build-memory-scope.mjs");
const HELPER_URL = pathToFileURL(HELPER).href;
const REPO_ROOT = path.resolve(path.dirname(HELPER), "../../..");
const MOD = await import(HELPER_URL);

const RECORD_PREFIX = "[quay-build-memory] ";

/** Every `[quay-build-memory]` JSON record the run emitted, in order. */
function buildRecords(stderr) {
  return String(stderr ?? "")
    .split("\n")
    .filter((line) => line.startsWith(RECORD_PREFIX))
    .map((line) => {
      try {
        return JSON.parse(line.slice(RECORD_PREFIX.length));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function recordWith(stderr, predicate) {
  const found = buildRecords(stderr).filter(predicate);
  assert.equal(found.length >= 1, true, `no matching [quay-build-memory] record in:\n${stderr}`);
  return found[found.length - 1];
}

/**
 * Per-run-unique dir under the suite's writable tmp root. The shared helper registers the
 * file-level `after()` cleanup (tmp-leak-pairing-check: every mkdtemp must be paired).
 */
function makeTmp(prefix) {
  return makeTmpDir(`quay-${prefix}-`);
}

/**
 * Write a driver that calls runBoundedBuild() in a CHILD process — the production call shape
 * (`build-dist.mjs` as a script), with the boundary either resolved for real or injected.
 */
function writeDriver(tmp, { scriptPath, boundary, rootDir = REPO_ROOT }) {
  const driverPath = path.join(tmp, "drive.mjs");
  const boundaryArg = boundary === undefined ? "undefined" : JSON.stringify(boundary);
  fs.writeFileSync(driverPath, `
import { runBoundedBuild } from ${JSON.stringify(HELPER_URL)};
const code = runBoundedBuild({
  scriptPath: ${JSON.stringify(scriptPath)},
  args: [],
  rootDir: ${JSON.stringify(rootDir)},
  boundary: ${boundaryArg},
});
process.exit(code ?? 0);
`, "utf8");
  return driverPath;
}

// ── decision (unit, injected probes) ────────────────────────────────────────────────────────────

test("AC1/AC3: the scope argv is a transient --scope with MemoryMax and carries none of the bus-dependent service flags", () => {
  const argv = MOD.buildScopeArgv({ memoryMax: "4G", cwd: "/work/tree", oomPolicySupported: true, payload: ["node", "child.mjs"] });

  assert.ok(argv.includes("--scope"), "--scope is the whole point: it works without a user bus");
  assert.ok(argv.includes("--user"), "--user keeps the boundary in the caller's own user manager");
  // The retired service-shaped form. Its presence is the regression this task exists to prevent.
  for (const retired of ["--unit", "--wait", "--pipe", "--collect"]) {
    assert.equal(argv.includes(retired), false, `${retired} is the bus-dependent form and must not be emitted`);
  }
  assert.equal(argv.some((arg) => arg.startsWith("--setenv")), false, "a --scope inherits the caller env; --setenv is not needed");

  const separator = argv.indexOf("--");
  assert.ok(separator > 0, "the command must follow a `--` separator");
  const properties = argv.slice(0, separator);
  assert.ok(properties.includes("MemoryMax=4G"));
  assert.ok(properties.includes("MemorySwapMax=0"), "swap must not let the build exceed the ceiling");
  assert.ok(properties.includes("MemoryAccounting=yes"), "without accounting memory.peak/events are unreadable");
  assert.ok(properties.includes("--working-directory=/work/tree"));
  assert.ok(properties.includes("OOMPolicy=continue"));
  assert.deepEqual(argv.slice(separator + 1), [process.execPath, "node", "child.mjs"], "the command is `node <payload…>` after the separator");

  const withoutOomPolicy = MOD.buildScopeArgv({ memoryMax: "4G", cwd: "/work/tree", oomPolicySupported: false, payload: ["node"] });
  assert.equal(withoutOomPolicy.includes("OOMPolicy=continue"), false, "systemd 245 rejects this property on scopes ⇒ omit it");
  assert.ok(withoutOomPolicy.includes("MemoryMax=4G"), "the ceiling itself is never conditional");
});

test("AC1: OOMPolicy=continue is probed (accepted on systemd 255, omitted when the scope rejects it)", () => {
  MOD.resetProbeMemo();
  const rejecting = MOD.probeOomPolicySupport({
    runner: () => ({ status: 1, stdout: "", stderr: "Unknown assignment: OOMPolicy=continue" }),
  });
  assert.equal(rejecting.supported, false);
  assert.match(rejecting.reason, /OOMPolicy/);

  const accepting = MOD.probeOomPolicySupport({ runner: () => ({ status: 0, stdout: "", stderr: "" }) });
  assert.equal(accepting.supported, true);
  assert.equal(accepting.reason, null);

  MOD.resetProbeMemo();
});

test("AC1/AC4: the boundary ladder is scope → inherited → refused, and refusal names its reason", () => {
  const scopeOk = () => ({ supported: true, reason: null });
  const noScope = () => ({ supported: false, reason: "scope-probe-failed:exit=1:user-bus-unavailable" });
  const oomOk = () => ({ supported: true, reason: null });
  const hardCgroup = () => ({ evaluated: true, cgroup: "/ci/job", memoryMaxBytes: 34359738368, memoryPeakBytes: 4096, events: { oom: 0, oom_kill: 0 } });
  const openCgroup = () => ({ evaluated: true, cgroup: "/", memoryMaxBytes: null, memoryPeakBytes: 4096, events: { oom: 0, oom_kill: 0 } });
  const unreadableCgroup = () => ({ evaluated: false, reason: "unified-cgroup-path-unavailable" });
  const fixed = (value) => () => value;

  const scoped = MOD.resolveBuildBoundary({
    memoryMax: "4G", probeScope: scopeOk, probeOomPolicy: oomOk, readCgroup: openCgroup,
    concurrency: fixed(2), gomaxprocs: fixed(4),
  });
  assert.equal(scoped.scopeMode, "systemd-scope");
  assert.equal(scoped.requestedLimit, "4G");
  assert.equal(scoped.oomPolicySupported, true);

  const oomRejected = MOD.resolveBuildBoundary({
    memoryMax: "4G", probeScope: scopeOk, probeOomPolicy: () => ({ supported: false, reason: "unknown assignment" }),
    readCgroup: openCgroup, concurrency: fixed(2), gomaxprocs: fixed(4),
  });
  assert.equal(oomRejected.scopeMode, "systemd-scope", "a rejected property must not demote the scope boundary");
  assert.equal(oomRejected.oomPolicySupported, false);
  assert.equal(oomRejected.oomPolicyReason, "unknown assignment");

  const inherited = MOD.resolveBuildBoundary({
    memoryMax: "4G", probeScope: noScope, probeOomPolicy: oomOk, readCgroup: hardCgroup,
    concurrency: fixed(2), gomaxprocs: fixed(4),
  });
  assert.equal(inherited.scopeMode, "inherited");
  assert.equal(inherited.jobCeilingBytes, 34359738368, "the MEASURED job-level ceiling must be carried into the record");
  assert.equal(inherited.concurrency, 2);
  assert.equal(inherited.gomaxprocs, 4);
  assert.equal(inherited.reason, "scope-probe-failed:exit=1:user-bus-unavailable");

  const refused = MOD.resolveBuildBoundary({
    memoryMax: "4G", probeScope: noScope, probeOomPolicy: oomOk, readCgroup: openCgroup,
    concurrency: fixed(2), gomaxprocs: fixed(4),
  });
  assert.equal(refused.scopeMode, "refused");
  assert.match(refused.reason, /^no-systemd-scope-no-inherited-hard-cgroup:/);
  assert.match(refused.reason, /memory\.max=max/, "the reason must say WHAT was unbounded, not just that something was");

  const refusedUnreadable = MOD.resolveBuildBoundary({
    memoryMax: "4G", probeScope: noScope, probeOomPolicy: oomOk, readCgroup: unreadableCgroup,
    concurrency: fixed(2), gomaxprocs: fixed(4),
  });
  assert.equal(refusedUnreadable.scopeMode, "refused", "an unreadable cgroup is NOT a hard ceiling (硬规则 6: 缺值 = 未查)");
  assert.match(refusedUnreadable.reason, /unified-cgroup-path-unavailable/);
});

// ── refusal (negative control, real process) ────────────────────────────────────────────────────

test("AC4: with no scope and no hard cgroup the build exits 2 with a named reason and never runs the build", () => {
  const tmp = makeTmp("build-refusal");
  const marker = path.join(tmp, "build-ran");
  const scriptPath = path.join(tmp, "would-run.mjs");
  fs.writeFileSync(scriptPath, `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(marker)}, "ran");\n`, "utf8");

  const boundary = {
    scopeMode: "refused",
    requestedLimit: "4G",
    reason: "no-systemd-scope-no-inherited-hard-cgroup:scope-probe-failed:exit=1:user-bus-unavailable/memory.max=max",
  };
  const result = spawnSync(process.execPath, [writeDriver(tmp, { scriptPath, boundary })], { encoding: "utf8" });

  assert.equal(result.status, 2, `refusal must exit 2, got ${result.status}:\n${result.stderr}`);
  assert.equal(fs.existsSync(marker), false, "the whole point of the refusal is that the build did NOT run unbounded");

  const record = recordWith(result.stderr, (item) => item.state === "not-evaluated");
  assert.equal(record.scopeMode, "refused");
  assert.match(record.reason, /^no-systemd-scope-no-inherited-hard-cgroup:/);
  assert.equal(record.requestedLimit, "4G");
});

test("AC4: the same refusal is MEASURED end-to-end — an unbounded cgroup plus no user bus refuses and does not run the build", (t) => {
  const probe = MOD.probeScopeSupport();
  if (!probe.supported) {
    t.skip(`cannot build the unbounded control cgroup on this host: ${probe.reason}`);
    return;
  }

  const tmp = makeTmp("build-refusal-real");
  const nobus = makeTmpDir("quay-nobus-");
  const marker = path.join(tmp, "build-ran");
  const scriptPath = path.join(tmp, "would-run.mjs");
  fs.writeFileSync(scriptPath, `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(marker)}, "ran");\n`, "utf8");
  const driver = writeDriver(tmp, { scriptPath });

  // An inherited boundary only counts when it is HARD. Create a real cgroup whose memory.max is
  // "max" (a scope with no MemoryMax) and remove the user bus, so BOTH halves of the ladder are
  // genuinely unavailable — no injected decision anywhere in this arm.
  const result = spawnSync("systemd-run", [
    "--user", "--scope", "--quiet", `--working-directory=${REPO_ROOT}`,
    "--", "env", "-u", "DBUS_SESSION_BUS_ADDRESS", `XDG_RUNTIME_DIR=${nobus}`, process.execPath, driver,
  ], { encoding: "utf8" });

  assert.equal(result.status, 2, `refusal must exit 2, got ${result.status}:\n${result.stderr}`);
  assert.equal(fs.existsSync(marker), false, "the build must not run unbounded");
  const record = recordWith(result.stderr, (item) => item.state === "not-evaluated");
  assert.equal(record.scopeMode, "refused");
  assert.match(record.reason, /user-bus-unavailable/);
  assert.match(record.reason, /memory\.max=max/);
});

// ── readings (real) ─────────────────────────────────────────────────────────────────────────────

test("AC3: inherited mode records the measured job ceiling plus the software concurrency values", () => {
  const tmp = makeTmp("build-inherited");
  const marker = path.join(tmp, "build-ran");
  const scriptPath = path.join(tmp, "runs.mjs");
  fs.writeFileSync(scriptPath, `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(marker)}, "ran");\n`, "utf8");

  const boundary = {
    scopeMode: "inherited",
    requestedLimit: "4G",
    jobCeilingBytes: 34359738368,
    concurrency: 3,
    gomaxprocs: 2,
  };
  const result = spawnSync(process.execPath, [writeDriver(tmp, { scriptPath, boundary })], { encoding: "utf8" });

  assert.equal(result.status, 0, `inherited build must succeed:\n${result.stderr}`);
  assert.equal(fs.existsSync(marker), true, "the build must actually run under the inherited ceiling");

  const record = recordWith(result.stderr, (item) => item.scopeMode === "inherited");
  // The boundary VALUES are the caller's (injected) decision — they do not depend on the host.
  assert.equal(record.jobCeilingBytes, 34359738368);
  assert.equal(record.concurrency, 3);
  assert.equal(record.gomaxprocs, 2);
  assert.equal(record.requestedLimit, "4G");

  // The MEASURED half depends on ONE premise: does the caller's own cgroup carry a hard
  // `memory.max`? Both arms are real readings of this host's cgroup (read it just before the
  // record was written), and each asserts a DIFFERENT, falsifiable shape — 硬规则 3b:
  // "readable but unbounded" must not share the shape of "evaluated, ceiling = null".
  const cgroup = MOD.readCgroupMemory();
  if (cgroup.evaluated === true && typeof cgroup.memoryMaxBytes === "number") {
    // ARM A — premise present (a hard cgroup, e.g. a container with --memory, or a MemoryMax scope).
    assert.equal(record.readingsEvaluated, true, "the cgroup readings must be present, not inferred from the requested limit");
    assert.equal(typeof record.memoryMaxBytes, "number");
    assert.equal(record.memoryMaxBytes, cgroup.memoryMaxBytes, "the record must carry the ceiling that was just measured");
    assert.equal(Number.isInteger(record.oomKill), true);
  } else {
    // ARM B — premise absent (the cgroup is readable and says `max`: this repo's CI host, where the
    // suite runs in a `systemd-run --user --scope` with MemoryAccounting and no MemoryMax). The
    // record must say NOT-EVALUATED and NAME the reason — ⛔ never `readingsEvaluated:true` with a
    // null ceiling (that shape passed on the CI host while the ceiling it claimed did not exist).
    assert.equal(record.readingsEvaluated, false, "an unbounded cgroup is not an evaluated ceiling");
    assert.equal(record.memoryMaxBytes, null, "there is no measured ceiling to report");
    assert.match(String(record.readingsReason), /memory\.max=max/, "the reason must name the file's content, not a generic 'unreadable'");
  }
});

test("AC2/AC3: a 64 MB scope kills a touched-page 320 MB allocation (137, peak 64 MiB, oom_kill>=1) and the no-limit control succeeds", (t) => {
  const probe = MOD.probeScopeSupport();
  if (!probe.supported) {
    t.skip(`real scope probe unavailable on this host: ${probe.reason}`);
    return;
  }

  const tmp = makeTmp("build-oom-probe");
  // The instrument matters: a Buffer.alloc()-only probe allocates but never touches the pages, so
  // the kernel charges nothing (measured: peak 16 MiB, "allocated" printed) and the probe would
  // prove the OPPOSITE of what it claims. Touch every page.
  const allocPath = path.join(tmp, "alloc-touched.mjs");
  fs.writeFileSync(allocPath, `
const bytes = Buffer.alloc(320 * 1024 * 1024);
for (let offset = 0; offset < bytes.length; offset += 4096) bytes[offset] = 1;
console.log("allocated-ok", bytes.length);
`, "utf8");

  const limited = spawnSync(process.execPath, [writeDriver(tmp, { scriptPath: allocPath })], {
    encoding: "utf8",
    env: { ...process.env, QUAY_BUILD_MEMORY_MAX: "64M" },
  });

  assert.equal(limited.status, 137, `the 64 MB scope must OOM-kill the 320 MB allocation, got ${limited.status}:\n${limited.stderr}`);
  const record = recordWith(limited.stderr, (item) => item.scopeMode === "systemd-scope");
  assert.equal(record.requestedLimit, "64M");
  assert.equal(record.readingsEvaluated, true);
  assert.equal(record.memoryMaxBytes, 67108864, "the MEASURED ceiling, not the requested string");
  assert.equal(record.memoryPeakBytes, 67108864);
  assert.equal(record.oomKill >= 1, true, `expected oom_kill>=1, got ${record.oomKill}`);
  assert.equal(record.exitCode, 137);

  // The no-limit control: the SAME allocation succeeds when nothing bounds it. Without this arm a
  // crash (not an OOM kill) would satisfy the limited run and the probe would measure nothing.
  const control = spawnSync(process.execPath, [allocPath], { encoding: "utf8" });
  assert.equal(control.status, 0, `the no-limit control must succeed:\n${control.stderr}`);
  assert.match(control.stdout, /allocated-ok 335544320/);
});

// ── CI job scope (AC5) ──────────────────────────────────────────────────────────────────────────

test("AC5: --job-scope wraps a whole build step in one recorded ceiling and propagates the step's exit code", () => {
  // The helper's --job-scope path has TWO scope levels: `systemd-run --user --scope`, and — when the
  // user bus is absent (uid 0 in the CI runner container, or root without a user manager) — a
  // `systemd-run --scope` SYSTEM fallback (build-memory-scope.mjs:635). This test used to probe ONLY
  // the `--user` level, so a host where --user fails but the system level works (CI as uid 0) took
  // the "unavailable" branch while the helper ACTUALLY produced `scopeMode=systemd-scope` — the
  // assertion `["inherited","refused"].includes(record.scopeMode)` then went red for a host reason,
  // not a defect. Probe the SAME two levels the helper probes before deciding the arm (硬规则 4c:
  // the quantity must survive the layers between producer and reader).
  const probe = MOD.probeScopeSupport();
  const systemProbe = probe.supported ? null : MOD.probeScopeSupport({ user: false });
  if (!probe.supported && !systemProbe?.supported) {
    // The inherited path is still a real contract; assert it rather than skipping silently.
    const run = spawnSync(process.execPath, [HELPER, "--job-scope", "--", process.execPath, "-e", "process.exit(0)"], {
      encoding: "utf8",
      env: { ...process.env, QUAY_JOB_MEMORY_MAX: "512M" },
    });
    const record = recordWith(run.stderr, (item) => item.phase === "job-scope");
    assert.equal(["inherited", "refused"].includes(record.scopeMode), true);
    return;
  }

  const okRun = spawnSync(process.execPath, [HELPER, "--job-scope", "--", process.execPath, "-e", "process.exit(0)"], {
    encoding: "utf8",
    env: { ...process.env, QUAY_JOB_MEMORY_MAX: "512M" },
  });
  assert.equal(okRun.status, 0, `a successful step must exit 0:\n${okRun.stderr}`);
  const okRecord = recordWith(okRun.stderr, (item) => item.phase === "job-scope");
  assert.equal(okRecord.scopeMode, "systemd-scope");
  assert.equal(okRecord.requestedLimit, "512M");
  assert.equal(okRecord.readingsEvaluated, true);
  assert.equal(okRecord.memoryMaxBytes, 512 * 1024 * 1024);

  const failingRun = spawnSync(process.execPath, [HELPER, "--job-scope", "--", process.execPath, "-e", "process.exit(7)"], {
    encoding: "utf8",
    env: { ...process.env, QUAY_JOB_MEMORY_MAX: "512M" },
  });
  assert.equal(failingRun.status, 7, "the job scope must not swallow a real step failure");
  const failingRecord = recordWith(failingRun.stderr, (item) => item.phase === "job-scope");
  assert.equal(failingRecord.exitCode, 7);

  const usage = spawnSync(process.execPath, [HELPER, "--job-scope"], { encoding: "utf8" });
  assert.equal(usage.status, 2, "an empty --job-scope invocation is a usage error, never an unbounded run");
});

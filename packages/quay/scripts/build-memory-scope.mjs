// Hard cgroup boundary and host-wide serialization for esbuild builds.
// GOMEMLIMIT is only a soft Go GC target; it is deliberately not treated as a memory ceiling here.
//
// ── THE BUILD-STAGE MEMORY CONTRACT (gap-build-stage-memory-scope-contract) ──────────────────────
// Every build must run under a VERIFIABLE hard ceiling, or not run at all. Three modes, recorded as
// `scopeMode` on every build record:
//
//   systemd-scope  a transient `systemd-run --user --scope` with MemoryMax/MemorySwapMax.
//   inherited      the caller is already inside a cgroup whose memory.max is hard (CI job scope,
//                  container ceiling). The measured ceiling + software concurrency are recorded.
//   refused        neither exists ⇒ exit 2 with a named reason. A Linux host with `memory.max=max`
//                  MUST NOT silently run an unbounded esbuild (measured 2026-12-04: 29 GB RSS in
//                  24 s, OOM-killed).
//
// ── WHY `--scope`, NOT `--unit` (MEASURED 2026-12-06) ───────────────────────────────────────────
// The primary path used `systemd-run --user --unit=… --wait --pipe`, which needs the user BUS. The
// self-hosted CI runner container has a running user manager but no `/run/user/0/bus` socket; in
// that state `--unit` dies with `Failed to connect to bus` while `--scope` still works (the scope
// path reaches `$XDG_RUNTIME_DIR/systemd/private`). Reproduced on the dev host by pointing
// XDG_RUNTIME_DIR at a dir holding only a `systemd/private` symlink:
//   `--scope`  → exit 0, cgroup `…/run-<uuid>.scope`, `memory.max=67108864`
//   `--unit`   → `Failed to connect to bus: No such file or directory`
// A touched-page 320 MB allocation under `-p MemoryMax=64M` was killed (exit 137,
// `memory.peak=67108864`, `memory.events: oom_kill 1`); the same allocation without the limit
// succeeded. `OOMPolicy=continue` is accepted on scopes by systemd 255 but rejected by systemd 245,
// so it is PROBED once per process and omitted when rejected.
//
// A `--scope` inherits the caller's environment (a transient *service* does not), so QUAY_BUILD_* is
// passed through the spawn env instead of `--setenv=` flags.
//
// ── READINGS ─────────────────────────────────────────────────────────────────────────────────────
// Every build records `scopeMode`, the requested limit, and the MEASURED cgroup `memory.max`,
// `memory.peak` and `oom_kill`. The measurements are taken by `--run-supervised`, a tiny supervisor
// that runs INSIDE the boundary and spawns the real build as its child, so the readings still exist
// when the child was OOM-killed. It writes them to a per-run readings file which the parent reads
// back and re-emits as a single `[quay-build-memory]` JSON record; when the file cannot be read the
// record says `readingsEvaluated:false` with a reason (never a silently-missing field).

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HELPER_PATH = fileURLToPath(import.meta.url);
const WORKER_PATH = path.join(path.dirname(HELPER_PATH), "build-memory-worker.mjs");
const DEFAULT_MEMORY_MAX = "4G";
/** The accepted CI degradation contract: one job-level ceiling around the whole build step. */
const DEFAULT_JOB_MEMORY_MAX = "32G";
const LOCK_HELD = "QUAY_BUILD_LOCK_HELD";
const SCOPE_CHILD = "QUAY_BUILD_SCOPE_CHILD";
const SCOPE_MODE_ENV = "QUAY_BUILD_SCOPE_MODE";
const REQUESTED_LIMIT_ENV = "QUAY_BUILD_REQUESTED_LIMIT";
const READINGS_ENV = "QUAY_BUILD_READINGS_PATH";
const BUILD_TIMING = "QUAY_BUILD_TIMING";
const OOM_POLICY_PROPERTY = "OOMPolicy=continue";
const PROBE_TIMEOUT_MS = 30_000;

export const SCOPE_MODES = Object.freeze(["systemd-scope", "inherited", "refused"]);

function timing(event) {
  if (process.env[BUILD_TIMING] !== "1") return;
  console.error(`[quay-build-timing] ${JSON.stringify({ ts: Date.now(), ...event })}`);
}

function logBuildRecord(record) {
  console.error(`[quay-build-memory] ${JSON.stringify({ ts: Date.now(), ...record })}`);
}

function firstLine(text) {
  return String(text ?? "").split("\n").map((line) => line.trim()).find(Boolean) ?? "";
}

// ── boundary probing ─────────────────────────────────────────────────────────────────────────────

function defaultRunner(command, args, options = {}) {
  return spawnSync(command, args, { encoding: "utf8", timeout: PROBE_TIMEOUT_MS, ...options });
}

/**
 * Is a `systemd-run --user --scope` actually available to THIS process?
 *
 * The verdict is structural (`status === 0`), never a keyword test on the output: the error text is
 * only used to spell a human-readable reason. A probe (rather than "try the build and look at the
 * exit code") is what keeps a REAL build failure distinguishable from an unavailable boundary.
 */
export function probeScopeSupport({ runner = defaultRunner, user = true } = {}) {
  if (process.platform !== "linux") return { supported: false, reason: "non-linux-no-cgroups" };
  const command = ["systemd-run", ...(user ? ["--user"] : []), "--scope", "--quiet", "--", "/bin/true"];
  const result = runner(command[0], command.slice(1));
  if (result?.error?.code === "ENOENT") return { supported: false, reason: "systemd-run-not-installed" };
  if (result?.error) return { supported: false, reason: `scope-probe-spawn-failed:${result.error.code ?? result.error.message}` };
  if (result.status === 0) return { supported: true, reason: null };
  const text = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const reason = /Failed to connect to bus/i.test(text) ? "user-bus-unavailable" : (firstLine(text) || "no-detail");
  return { supported: false, reason: `scope-probe-failed:exit=${result.status}:${reason}` };
}

let oomPolicyProbeMemo = null;

/**
 * Probe `-p OOMPolicy=continue` ONCE per process: systemd 255 accepts it on scopes, systemd 245
 * rejects it ("Unknown assignment"), and a rejected property makes systemd-run fail outright — so
 * it must be omitted rather than assumed. `runner` is injectable so the decision is unit-testable
 * without a systemd host.
 */
export function probeOomPolicySupport({ runner } = {}) {
  const injected = typeof runner === "function";
  if (!injected && oomPolicyProbeMemo) return oomPolicyProbeMemo;
  const run = runner ?? defaultRunner;
  const result = run("systemd-run", ["--user", "--scope", "--quiet", "-p", OOM_POLICY_PROPERTY, "--", "/bin/true"]);
  let verdict;
  if (!result?.error && result?.status === 0) {
    verdict = { supported: true, reason: null };
  } else {
    const text = `${result?.stdout ?? ""}${result?.stderr ?? ""}`;
    verdict = {
      supported: false,
      reason: result?.error?.code === "ENOENT" ? "systemd-run-not-installed" : (firstLine(text) || `exit=${result?.status}`),
    };
  }
  if (!injected) oomPolicyProbeMemo = verdict;
  return verdict;
}

/** Test seam: forget the memoized OOMPolicy probe. */
export function resetProbeMemo() {
  oomPolicyProbeMemo = null;
}

function requestedLimit() {
  return process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX;
}

function summarizeCgroup(reading) {
  if (!reading?.evaluated) return { evaluated: false, reason: reading?.reason ?? "cgroup-unreadable" };
  return {
    evaluated: true,
    cgroup: reading.cgroup ?? null,
    memoryMaxBytes: reading.memoryMaxBytes,
    memoryPeakBytes: reading.memoryPeakBytes ?? null,
    oom: reading.events?.oom ?? null,
    oomKill: reading.events?.oom_kill ?? null,
  };
}

/**
 * Decide which boundary a build runs under. Pure over its injected probes, so the fallback ladder
 * and the refusal are unit-testable without a systemd host.
 */
export function resolveBuildBoundary({
  memoryMax = requestedLimit(),
  probeScope = probeScopeSupport,
  probeOomPolicy = probeOomPolicySupport,
  readCgroup = readCgroupMemory,
  concurrency = buildConcurrency,
  gomaxprocs = buildGomaxprocs,
} = {}) {
  const scope = probeScope();
  const inherited = readCgroup();
  const inheritedSummary = summarizeCgroup(inherited);
  const inheritedCeiling = inherited?.evaluated && inherited.memoryMaxBytes !== null ? inherited.memoryMaxBytes : null;

  if (scope.supported) {
    const oomPolicy = probeOomPolicy();
    return {
      scopeMode: "systemd-scope",
      requestedLimit: memoryMax,
      oomPolicySupported: oomPolicy?.supported === true,
      oomPolicyReason: oomPolicy?.reason ?? null,
      inherited: inheritedSummary,
      concurrency: safeCall(concurrency),
      gomaxprocs: safeCall(() => gomaxprocs(memoryMax)),
    };
  }

  if (inheritedCeiling !== null) {
    return {
      scopeMode: "inherited",
      requestedLimit: memoryMax,
      reason: scope.reason,
      inherited: inheritedSummary,
      jobCeilingBytes: inheritedCeiling,
      concurrency: safeCall(concurrency),
      gomaxprocs: safeCall(() => gomaxprocs(memoryMax)),
    };
  }

  return {
    scopeMode: "refused",
    requestedLimit: memoryMax,
    reason: `no-systemd-scope-no-inherited-hard-cgroup:${scope.reason}/${
      inherited?.evaluated ? "memory.max=max" : (inherited?.reason ?? "cgroup-unreadable")}`,
    inherited: inheritedSummary,
  };
}

function safeCall(fn) {
  try {
    return fn();
  } catch (error) {
    return `not-evaluated:${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * The argv for a transient user scope. Exported so the contract is pinned by a unit test: no
 * `--unit`/`--wait`/`--pipe`/`--collect`/`--setenv` (the old bus-dependent, service-shaped form),
 * and `OOMPolicy=continue` only when the probe accepted it.
 */
export function buildScopeArgv({
  memoryMax,
  cwd,
  execPath = process.execPath,
  oomPolicySupported = true,
  user = true,
  payload,
}) {
  return [
    ...(user ? ["--user"] : []),
    "--scope",
    "--quiet",
    `--working-directory=${cwd}`,
    "-p", `MemoryMax=${memoryMax}`,
    "-p", "MemorySwapMax=0",
    "-p", "MemoryAccounting=yes",
    ...(oomPolicySupported ? ["-p", OOM_POLICY_PROPERTY] : []),
    "--",
    execPath, ...payload,
  ];
}

// ── locking ─────────────────────────────────────────────────────────────────────────────────────

function runLocked(command, args, options = {}) {
  const requestedAt = Date.now();
  const runId = crypto.randomUUID();
  const lockMarker = `__QUAY_BUILD_LOCK_ACQUIRED__${runId}__`;
  const memoryMax = options.memoryMax ?? (process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX);
  const slots = buildScopeSlotCount({ memoryMax });
  while (true) {
    for (let slot = 0; slot < slots; slot++) {
      const request = Buffer.from(JSON.stringify({ command, args, options, requestedAt, runId, lockMarker })).toString("base64");
      const result = spawnSync("flock", [
        "-n", "-x", lockPath(options.rootDir ?? process.cwd(), slot),
        process.execPath, HELPER_PATH, "--run-locked-command", request,
      ], {
        cwd: options.cwd ?? process.cwd(),
        env: { ...process.env, [LOCK_HELD]: "1" },
        encoding: "utf8",
        maxBuffer: options.maxBuffer ?? 10 * 1024 * 1024,
      });
      const stdout = result.stdout ?? "";
      if (stdout.includes(lockMarker)) {
        process.stdout.write(stdout.replace(`${lockMarker}\n`, ""));
        if (result.stderr) process.stderr.write(result.stderr);
        return result;
      }
      if (result.error) return result;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
}

function canonicalNodeModules(rootDir) {
  const candidate = path.join(rootDir, "node_modules");
  try {
    return fs.realpathSync(candidate);
  } catch {
    return path.resolve(rootDir);
  }
}

function lockPath(rootDir, slot) {
  const key = `${process.getuid?.() ?? "user"}\0${canonicalNodeModules(rootDir)}`;
  const digest = crypto.createHash("sha256").update(key).digest("hex").slice(0, 20);
  const lockRoot = process.env.XDG_RUNTIME_DIR || os.tmpdir();
  return path.join(lockRoot, `quay-esbuild-${digest}.${slot}.lock`);
}

function parseMemoryBytes(value) {
  const match = /^(\d+(?:\.\d+)?)\s*([KMGTPE]?)(?:i?B)?$/i.exec(String(value).trim());
  if (!match) return null;
  const power = "KMGTPE".indexOf(match[2].toUpperCase()) + 1;
  return Number(match[1]) * (power > 0 ? 1024 ** power : 1);
}

function readMemAvailableBytes() {
  try {
    const text = fs.readFileSync("/proc/meminfo", "utf8");
    const match = /^MemAvailable:\s+(\d+)\s+kB/m.exec(text);
    return match ? Number(match[1]) * 1024 : null;
  } catch {
    return null;
  }
}

/** Concurrent hard-bounded build scopes fit within the caller cgroup and host envelope. */
export function buildScopeSlotCount({
  memoryMax = process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX,
  totalMemoryBytes = os.totalmem(),
  availableMemoryBytes = readMemAvailableBytes(),
  parentMemoryMaxBytes = readCgroupMemory().memoryMaxBytes,
} = {}) {
  const perBuild = parseMemoryBytes(memoryMax);
  if (perBuild === null || perBuild <= 0) throw new Error(`unparseable hard build memory limit: ${memoryMax}`);
  const hostBudget = Math.floor(totalMemoryBytes * 0.25); // same host envelope fraction as suite scopes
  const availableBudget = availableMemoryBytes === null ? hostBudget : Math.max(0, availableMemoryBytes - perBuild);
  const parentBudget = parentMemoryMaxBytes === null ? hostBudget : Math.max(0, parentMemoryMaxBytes - perBuild);
  const budget = Math.min(hostBudget, availableBudget, parentBudget);
  return Math.max(1, Math.min(os.availableParallelism(), Math.floor(budget / perBuild)));
}

function buildGomaxprocs(memoryMax) {
  const explicit = Number.parseInt(process.env.QUAY_BUILD_GOMAXPROCS ?? "", 10);
  if (Number.isInteger(explicit) && explicit > 0) return Math.min(explicit, os.availableParallelism());
  const bytes = parseMemoryBytes(memoryMax);
  if (bytes === null) throw new Error(`unparseable hard build memory limit: ${memoryMax}`);
  return Math.max(1, Math.min(os.availableParallelism(), Math.floor(bytes / (1024 ** 3))));
}

/** Number of simultaneous bundle() calls that fit in the hard memory envelope. */
export function buildConcurrency() {
  const explicit = Number.parseInt(process.env.QUAY_BUILD_CONCURRENCY ?? "", 10);
  if (Number.isInteger(explicit) && explicit > 0) return Math.min(explicit, os.availableParallelism());
  const memoryMax = process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX;
  const bytes = parseMemoryBytes(memoryMax);
  if (bytes === null) throw new Error(`unparseable hard build memory limit: ${memoryMax}`);
  return Math.max(1, Math.min(os.availableParallelism(), Math.floor(bytes / (2 * (1024 ** 3)))));
}

/**
 * The MEASURED ceiling of the caller's own cgroup, or an explicit not-evaluated reason.
 *
 * ⛔ `memory.max` == `"max"` is NOT a reading of a ceiling: the cgroup is READABLE but carries no
 * hard limit, so there is no ceiling to report. It used to come back as
 * `{ evaluated: true, memoryMaxBytes: null }` — i.e. "evaluated, and the ceiling is null" — which
 * is the "could not judge, dressed as judged" shape (硬规则 3b). It is the ordinary state of this
 * repo's CI host: the suite runs inside a `systemd-run --user --scope` with `MemoryAccounting=yes`
 * and NO `MemoryMax` (ci.yml `Run tests`), so every `[quay-build-memory]` record written there
 * claimed `readingsEvaluated: true` with a null ceiling while `build-memory-scope-contract` AC3
 * asserted the ceiling is a NUMBER (measured 2026-12-16, run 49812455801). The two states are now
 * separate values: an unbounded cgroup is `evaluated:false` with the literal file content named.
 */
export function readCgroupMemory() {
  try {
    const cgroup = fs.readFileSync("/proc/self/cgroup", "utf8")
      .split("\n")
      .find((line) => line.startsWith("0::"))
      ?.slice(3);
    if (!cgroup) return { evaluated: false, reason: "unified-cgroup-path-unavailable" };
    const dir = path.join("/sys/fs/cgroup", cgroup);
    const read = (name) => fs.readFileSync(path.join(dir, name), "utf8").trim();
    const maxText = read("memory.max");
    const swapText = read("memory.swap.max");
    const events = Object.fromEntries(read("memory.events").split("\n").map((line) => {
      const [key, value] = line.trim().split(/\s+/, 2);
      return [key, Number(value)];
    }));
    const base = {
      cgroup,
      memorySwapMaxBytes: swapText === "max" ? null : Number(swapText),
      memoryPeakBytes: Number(read("memory.peak")),
      events,
    };
    if (maxText === "max") {
      // Named, not null: the file was read and it says "no hard limit". The reason string is the
      // literal content so the refusal ladder below still composes `…/memory.max=max`.
      return { ...base, evaluated: false, reason: "memory.max=max", memoryMaxBytes: null };
    }
    const bytes = Number(maxText);
    if (!Number.isInteger(bytes)) {
      return { ...base, evaluated: false, reason: `memory.max-unparseable:${maxText.slice(0, 40)}`, memoryMaxBytes: null };
    }
    return { ...base, evaluated: true, reason: null, memoryMaxBytes: bytes };
  } catch (error) {
    return { evaluated: false, reason: `cgroup-read-failed:${error instanceof Error ? error.message : String(error)}` };
  }
}

// ── readings ────────────────────────────────────────────────────────────────────────────────────

function newReadingsPath() {
  return path.join(os.tmpdir(), `quay-build-readings-${process.pid}-${crypto.randomUUID()}.json`);
}

function writeReadings(readingsPath, record) {
  try {
    fs.writeFileSync(readingsPath, JSON.stringify(record), "utf8");
  } catch (error) {
    console.error(`[quay-build-memory] ${JSON.stringify({
      state: "readings-write-failed", readingsPath,
      reason: error instanceof Error ? error.message : String(error),
    })}`);
  }
}

function readReadings(readingsPath) {
  try {
    const record = JSON.parse(fs.readFileSync(readingsPath, "utf8"));
    // `captured` = the supervisor got far enough to write a record (i.e. the boundary STARTED);
    // `evaluated` = the cgroup itself was readable. Two different questions, two different fields.
    return { captured: true, ...record };
  } catch (error) {
    return { captured: false, reason: `readings-unreadable:${error instanceof Error ? error.code ?? error.message : String(error)}` };
  }
}

/** The single `[quay-build-memory]` record shape every mode emits (AC3). */
export function buildMemoryRecord({ scopeMode, requestedLimit, reported, exitCode, extra = {} }) {
  const base = { state: "hard-bound", scopeMode, requestedLimit, exitCode, ...extra };
  if (!reported?.captured) {
    // 硬规则 3b: "could not read" must NOT share a shape with "read and compliant".
    return { ...base, readingsEvaluated: false, readingsReason: reported?.reason ?? "readings-not-captured" };
  }
  const evaluated = reported.evaluated === true;
  return {
    ...base,
    readingsEvaluated: evaluated,
    ...(evaluated ? {} : { readingsReason: reported.reason ?? "cgroup-unreadable" }),
    memoryMaxBytes: reported.memoryMaxBytes ?? null,
    memoryPeakBytes: reported.memoryPeakBytes ?? null,
    oomKill: reported.oomKill ?? null,
    oom: reported.oom ?? null,
    cgroup: reported.cgroup ?? null,
    childExitCode: reported.exitCode ?? null,
  };
}

function supervisorEnv({ scopeMode, memoryMax, readingsPath, gomaxprocs }) {
  return {
    [SCOPE_CHILD]: "1",
    [SCOPE_MODE_ENV]: scopeMode,
    [REQUESTED_LIMIT_ENV]: memoryMax,
    [READINGS_ENV]: readingsPath,
    ...(gomaxprocs === undefined || gomaxprocs === null ? {} : { GOMAXPROCS: String(gomaxprocs) }),
  };
}

function supervisedPayload(readingsPath, payload) {
  return [HELPER_PATH, "--run-supervised", readingsPath, ...payload];
}

// ── build entry points ─────────────────────────────────────────────────────────────────────────

function runUnderInheritedBoundary({ payload, rootDir, memoryMax, decision }) {
  const readingsPath = newReadingsPath();
  const result = runLocked(process.execPath, supervisedPayload(readingsPath, payload), {
    cwd: process.cwd(),
    rootDir,
    memoryMax,
    env: supervisorEnv({ scopeMode: "inherited", memoryMax, readingsPath, gomaxprocs: decision.gomaxprocs }),
  });
  logBuildRecord(buildMemoryRecord({
    scopeMode: "inherited",
    requestedLimit: memoryMax,
    reported: readReadings(readingsPath),
    exitCode: result.status,
    extra: {
      jobCeilingBytes: decision.jobCeilingBytes ?? decision.inherited?.memoryMaxBytes ?? null,
      concurrency: decision.concurrency ?? null,
      gomaxprocs: decision.gomaxprocs ?? null,
      scopeReason: decision.reason ?? null,
    },
  }));
  return result.status ?? 1;
}

/**
 * Run under a transient systemd scope and return the exit code.
 * `READINGS-ABSENT` is the structural signal that the scope never started (the supervisor writes a
 * `started` record before spawning its child) — never a keyword test on systemd-run's stderr.
 */
function runUnderScope({ payload, rootDir, memoryMax, decision }) {
  const readingsPath = newReadingsPath();
  const argv = buildScopeArgv({
    memoryMax,
    cwd: process.cwd(),
    oomPolicySupported: decision.oomPolicySupported !== false,
    payload: supervisedPayload(readingsPath, payload),
  });
  const result = runLocked("systemd-run", argv, {
    cwd: process.cwd(),
    rootDir,
    memoryMax,
    env: supervisorEnv({ scopeMode: "systemd-scope", memoryMax, readingsPath, gomaxprocs: decision.gomaxprocs }),
  });
  const reported = readReadings(readingsPath);
  if (!reported.captured) {
    const inherited = readCgroupMemory();
    if (inherited.evaluated && inherited.memoryMaxBytes !== null) {
      logBuildRecord({
        state: "scope-unavailable-falling-back",
        scopeMode: "inherited",
        requestedLimit: memoryMax,
        reason: reported.reason,
        exitCode: result.status ?? null,
        jobCeilingBytes: inherited.memoryMaxBytes,
        concurrency: decision.concurrency ?? null,
        gomaxprocs: decision.gomaxprocs ?? null,
      });
      return runUnderInheritedBoundary({
        payload, rootDir, memoryMax,
        decision: { ...decision, scopeMode: "inherited", jobCeilingBytes: inherited.memoryMaxBytes },
      });
    }
    logBuildRecord({
      state: "not-evaluated",
      scopeMode: "refused",
      requestedLimit: memoryMax,
      reason: `no-systemd-scope-no-inherited-hard-cgroup:${reported.reason}/${inherited.evaluated ? "memory.max=max" : inherited.reason}`,
      exitCode: result.status ?? null,
    });
    return 2;
  }
  logBuildRecord(buildMemoryRecord({
    scopeMode: "systemd-scope",
    requestedLimit: memoryMax,
    reported,
    exitCode: result.status,
    extra: {
      oomPolicy: decision.oomPolicySupported ? "continue" : `omitted:${decision.oomPolicyReason ?? "rejected"}`,
      concurrency: decision.concurrency ?? null,
      gomaxprocs: decision.gomaxprocs ?? null,
    },
  }));
  return result.status ?? 1;
}

function dispatchBoundary({ payload, rootDir, memoryMax, decision }) {
  if (decision.scopeMode === "refused") {
    logBuildRecord({
      state: "not-evaluated",
      scopeMode: "refused",
      requestedLimit: memoryMax,
      reason: decision.reason,
      exitCode: 2,
    });
    return 2;
  }
  if (decision.scopeMode === "inherited") return runUnderInheritedBoundary({ payload, rootDir, memoryMax, decision });
  return runUnderScope({ payload, rootDir, memoryMax, decision });
}

/** Re-exec a direct build entrypoint inside a hard-bounded boundary. */
export function runBoundedOperation({ modulePath, exportName, args = [], rootDir = process.cwd(), boundary } = {}) {
  if (process.env[SCOPE_CHILD] === "1") return null;
  const memoryMax = requestedLimit();
  const decision = boundary ?? resolveBuildBoundary({ memoryMax });
  const resultPath = path.join(os.tmpdir(), `quay-esbuild-result-${process.pid}-${crypto.randomUUID()}.json`);
  const argsBase64 = Buffer.from(JSON.stringify(args)).toString("base64");
  const payload = [process.execPath, WORKER_PATH, path.resolve(modulePath), exportName, resultPath, argsBase64];

  const status = dispatchBoundary({ payload, rootDir, memoryMax, decision });
  if (status !== 0) {
    try { fs.rmSync(resultPath, { force: true }); } catch {}
    return { exitCode: status };
  }

  let payloadResult = null;
  try {
    if (fs.existsSync(resultPath)) payloadResult = JSON.parse(fs.readFileSync(resultPath, "utf8"));
  } catch (error) {
    try { fs.rmSync(resultPath, { force: true }); } catch {}
    throw new Error(`invalid build-scope result: ${error instanceof Error ? error.message : String(error)}`);
  }
  try { fs.rmSync(resultPath, { force: true }); } catch {}
  if (payloadResult && !payloadResult.ok) {
    const error = new Error(payloadResult.error?.message ?? String(payloadResult.error));
    error.name = payloadResult.error?.name ?? "BuildError";
    throw error;
  }
  if (!payloadResult) return { exitCode: 1, error: "build child exited without a result record" };
  return { exitCode: 0, result: payloadResult.result };
}

export function runBoundedBuild({ scriptPath, args = [], rootDir = process.cwd(), boundary } = {}) {
  if (process.env[SCOPE_CHILD] === "1") return null;
  const memoryMax = requestedLimit();
  const decision = boundary ?? resolveBuildBoundary({ memoryMax });
  return dispatchBoundary({ payload: [process.execPath, scriptPath, ...args], rootDir, memoryMax, decision });
}

// ── CLI modes ───────────────────────────────────────────────────────────────────────────────────

/**
 * A signal-killed child has `status === null`; the shell convention (and what the OOM contract's
 * "exit 137" means) is 128 + signal number. Without this an OOM kill would be recorded as a generic
 * failure and the AC2 reading would be unreadable.
 */
function exitCodeFromResult(result) {
  if (typeof result?.status === "number") return result.status;
  const signal = result?.signal ? (os.constants.signals[result.signal] ?? null) : null;
  if (signal !== null) return 128 + signal;
  return 1;
}

/** The supervisor that runs INSIDE the boundary and captures post-kill readings. */
function runSupervised(readingsPath, command, args) {
  const startedAt = Date.now();
  const start = readCgroupMemory();
  writeReadings(readingsPath, {
    phase: "started",
    pid: process.pid,
    startedAt,
    scopeMode: process.env[SCOPE_MODE_ENV] ?? null,
    requestedLimit: process.env[REQUESTED_LIMIT_ENV] ?? null,
    ...summarizeCgroup(start),
  });
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, [SCOPE_CHILD]: "1" },
    stdio: "inherit",
  });
  const after = readCgroupMemory();
  const summary = summarizeCgroup(after);
  const finishedAt = Date.now();
  const exitCode = exitCodeFromResult(result);
  writeReadings(readingsPath, {
    phase: "finished",
    pid: process.pid,
    startedAt,
    finishedAt,
    scopeMode: process.env[SCOPE_MODE_ENV] ?? null,
    requestedLimit: process.env[REQUESTED_LIMIT_ENV] ?? null,
    exitCode,
    signal: result.signal ?? null,
    spawnError: result.error ? (result.error.code ?? result.error.message) : null,
    ...summary,
  });
  timing({ phase: "build-supervised-end", startedAt, finishedAt, exitCode });
  if (result.error) {
    console.error(`[quay-build-memory] ${JSON.stringify({ state: "supervisor-spawn-failed", command, reason: result.error.message })}`);
    return 1;
  }
  return exitCode;
}

/**
 * `--job-scope -- <command…>`: wrap a WHOLE CI build step in one job-level ceiling.
 *
 * This is AC5's accepted degradation contract, not a second build boundary: when a user scope is
 * available the step runs in a 32 GiB job scope and every build inside it still creates its own
 * per-build scope; when only a system scope is available (CI runner as root without a user bus) the
 * job scope still establishes a measured ceiling, and each build records `scopeMode=inherited` with
 * that ceiling. When neither is available the step refuses to run unbounded.
 */
function runJobScope(command, args) {
  const memoryMax = process.env.QUAY_JOB_MEMORY_MAX?.trim() || DEFAULT_JOB_MEMORY_MAX;
  const scope = probeScopeSupport();
  const attempt = scope.supported
    ? { user: true, scopeMode: "job-scope-user" }
    : (() => {
        const system = probeScopeSupport({ user: false });
        return system.supported ? { user: false, scopeMode: "job-scope-system" } : null;
      })();

  if (attempt) {
    const oomPolicySupported = scope.supported && probeOomPolicySupport().supported;
    const readingsPath = newReadingsPath();
    const argv = buildScopeArgv({
      memoryMax,
      cwd: process.cwd(),
      user: attempt.user,
      oomPolicySupported,
      payload: supervisedPayload(readingsPath, [command, ...args]),
    });
    const result = spawnSync("systemd-run", argv, {
      cwd: process.cwd(),
      stdio: "inherit",
      env: {
        ...process.env,
        [SCOPE_MODE_ENV]: "systemd-scope",
        [REQUESTED_LIMIT_ENV]: memoryMax,
        [READINGS_ENV]: readingsPath,
      },
    });
    const reported = readReadings(readingsPath);
    logBuildRecord(buildMemoryRecord({
      scopeMode: reported.captured ? "systemd-scope" : "refused",
      requestedLimit: memoryMax,
      reported,
      exitCode: result.status,
      extra: { phase: "job-scope", scopeLevel: attempt.user ? "user" : "system", probeReason: scope.reason ?? null },
    }));
    if (!reported.captured && result.status !== 0) return 2;
    return result.status ?? 1;
  }

  const inherited = readCgroupMemory();
  if (inherited.evaluated && inherited.memoryMaxBytes !== null) {
    logBuildRecord({
      state: "hard-bound",
      phase: "job-scope",
      scopeMode: "inherited",
      requestedLimit: memoryMax,
      readingsEvaluated: true,
      jobCeilingBytes: inherited.memoryMaxBytes,
      concurrency: safeCall(buildConcurrency),
      gomaxprocs: safeCall(() => buildGomaxprocs(memoryMax)),
      scopeReason: scope.reason,
      exitCode: null,
    });
    const result = spawnSync(command, args, { cwd: process.cwd(), stdio: "inherit", env: { ...process.env } });
    if (result.error) {
      console.error(`[quay-build-memory] ${JSON.stringify({ state: "job-scope-spawn-failed", reason: result.error.message })}`);
      return 1;
    }
    return result.status ?? 1;
  }

  logBuildRecord({
    state: "not-evaluated",
    phase: "job-scope",
    scopeMode: "refused",
    requestedLimit: memoryMax,
    reason: `no-systemd-scope-no-inherited-hard-cgroup:${scope.reason}/${inherited.evaluated ? "memory.max=max" : inherited.reason}`,
    exitCode: 2,
  });
  return 2;
}

if (process.argv[2] === "--run-locked-command") {
  const request = JSON.parse(Buffer.from(process.argv[3] ?? "", "base64").toString("utf8"));
  const lockAcquiredAt = Date.now();
  process.stdout.write(`${request.lockMarker}\n`);
  timing({
    runId: request.runId,
    phase: "lock-acquired",
    requestedAt: request.requestedAt,
    lockAcquiredAt,
    waitMs: lockAcquiredAt - request.requestedAt,
  });
  const systemdRunStartedAt = Date.now();
  timing({ runId: request.runId, phase: "systemd-run-start", startedAt: systemdRunStartedAt, command: request.command });
  const result = spawnSync(request.command, request.args, {
    cwd: request.options.cwd,
    env: {
      ...process.env,
      ...request.options.env,
      QUAY_BUILD_RUN_ID: request.runId,
      [LOCK_HELD]: "1",
    },
    encoding: "utf8",
    maxBuffer: request.options.maxBuffer ?? 10 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  timing({
    runId: request.runId,
    phase: "systemd-run-end",
    startedAt: systemdRunStartedAt,
    finishedAt: Date.now(),
    exitCode: result.status,
    error: result.error?.code ?? null,
  });
  if (result.error) process.exitCode = 1;
  else process.exitCode = result.status ?? 1;
}

if (process.argv[2] === "--run-supervised") {
  const readingsPath = path.resolve(process.argv[3] ?? "");
  const command = process.argv[4];
  if (!command) {
    console.error(`[quay-build-memory] ${JSON.stringify({ state: "supervisor-usage", reason: "--run-supervised requires a command" })}`);
    process.exit(2);
  }
  process.exit(runSupervised(readingsPath, command, process.argv.slice(5)));
}

if (process.argv[2] === "--job-scope") {
  const separator = process.argv.indexOf("--");
  const command = separator >= 0 ? process.argv[separator + 1] : undefined;
  if (!command) {
    console.error(`[quay-build-memory] ${JSON.stringify({ state: "job-scope-usage", reason: "--job-scope requires `-- <command…>`" })}`);
    process.exit(2);
  }
  process.exit(runJobScope(command, process.argv.slice(separator + 2)));
}

// Hard cgroup boundary and host-wide serialization for esbuild builds.
// GOMEMLIMIT is only a soft Go GC target; it is deliberately not treated as a memory ceiling here.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HELPER_PATH = fileURLToPath(import.meta.url);
const DEFAULT_MEMORY_MAX = "4G";
const LOCK_HELD = "QUAY_BUILD_LOCK_HELD";
const SCOPE_CHILD = "QUAY_BUILD_SCOPE_CHILD";
const BUILD_TIMING = "QUAY_BUILD_TIMING";

function timing(event) {
  if (process.env[BUILD_TIMING] !== "1") return;
  console.error(`[quay-build-timing] ${JSON.stringify({ ts: Date.now(), ...event })}`);
}

function runLocked(command, args, options = {}) {
  const requestedAt = Date.now();
  const runId = crypto.randomUUID();
  const lockMarker = `__QUAY_BUILD_LOCK_ACQUIRED__${runId}__`;
  const commandArgs = [...args];
  const separator = commandArgs.indexOf("--");
  if (command === "systemd-run" && separator >= 0) {
    commandArgs.splice(separator, 0, `--setenv=QUAY_BUILD_RUN_ID=${runId}`);
    if (process.env[BUILD_TIMING] === "1") commandArgs.splice(separator, 0, "--setenv=QUAY_BUILD_TIMING=1");
  }
  const memoryMax = options.memoryMax ?? (process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX);
  const slots = buildScopeSlotCount({ memoryMax });
  while (true) {
    for (let slot = 0; slot < slots; slot++) {
      const request = Buffer.from(JSON.stringify({ command, args: commandArgs, options, requestedAt, runId, lockMarker })).toString("base64");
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
  const match = /^(\d+(?:\.\d+)?)\s*([KMGTPE]?)(?:i?B)?$/i.exec(value.trim());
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

function inheritedBuildEnvArgs(gomaxprocs) {
  const allow = new Set(["HOME", "PATH", "TMPDIR", "TMP", "TEMP", "XDG_RUNTIME_DIR", "NODE_OPTIONS", "GOMEMLIMIT"]);
  const inherited = Object.entries(process.env)
    .filter(([key, value]) => value !== undefined && (allow.has(key) || /^QUAY_(?:BUILD|NATIVE_BUILD)_/.test(key)))
    .map(([key, value]) => `--setenv=${key}=${value}`);
  inherited.push(`--setenv=GOMAXPROCS=${gomaxprocs}`);
  return inherited;
}

// Locking is held by `flock` around every `systemd-run` operation below.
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
    return {
      evaluated: true,
      cgroup,
      memoryMaxBytes: maxText === "max" ? null : Number(maxText),
      memorySwapMaxBytes: swapText === "max" ? null : Number(swapText),
      memoryPeakBytes: Number(read("memory.peak")),
      events,
    };
  } catch (error) {
    return { evaluated: false, reason: `cgroup-read-failed:${error instanceof Error ? error.message : String(error)}` };
  }
}

function boundedChild(scriptPath, args) {
  const startedAt = Date.now();
  timing({ phase: "build-child-start", runId: process.env.QUAY_BUILD_RUN_ID ?? null, scriptPath, startedAt });
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, [LOCK_HELD]: "1", [SCOPE_CHILD]: "1" },
    stdio: "inherit",
  });
  timing({ phase: "build-child-end", runId: process.env.QUAY_BUILD_RUN_ID ?? null, scriptPath, startedAt, finishedAt: Date.now(), exitCode: result.status });
  const reading = readCgroupMemory();
  console.error(`[quay-build-memory] ${JSON.stringify({ state: "hard-bound", ...reading, exitCode: result.status })}`);
  return result.status ?? 1;
}

function runInCurrentCgroup(scriptPath, args, rootDir) {
  const before = readCgroupMemory();
  if (!before.evaluated || before.memoryMaxBytes === null) {
    console.error(`[quay-build-memory] NOT-EVALUATED: no hard cgroup ceiling (${before.reason ?? "memory.max=max"})`);
    return 2;
  }
  console.error(`[quay-build-memory] inherited hard cgroup: ${JSON.stringify(before)}`);
  const result = runLocked(process.execPath, [HELPER_PATH, "--run-build-child", scriptPath, ...args], {
    cwd: process.cwd(), rootDir,
  });
  return result.status ?? 1;
}

/** Re-exec a direct build entrypoint in a hard-bounded transient systemd scope. */
export function runBoundedOperation({ modulePath, exportName, args = [], rootDir = process.cwd() }) {
  if (process.env[SCOPE_CHILD] === "1") return null;
  if (process.platform !== "linux") {
    console.error("[quay-build-memory] REFUSED: Linux cgroups are unavailable; refusing an unbounded build");
    return { exitCode: 2 };
  }
  const resultPath = path.join(os.tmpdir(), `quay-esbuild-result-${process.pid}-${crypto.randomUUID()}.json`);
  const memoryMax = process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX;
  const argsBase64 = Buffer.from(JSON.stringify(args)).toString("base64");
  const unit = `quay-build-${process.pid}-${crypto.randomUUID().slice(0, 8)}.service`;
  const command = [
    "systemd-run", "--user", `--unit=${unit}`, "--wait", "--pipe", "--collect", "--expand-environment=no",
    ...inheritedBuildEnvArgs(buildGomaxprocs(memoryMax)),
    `--working-directory=${process.cwd()}`,
    "-p", `MemoryMax=${memoryMax}`, "-p", "MemorySwapMax=0", "-p", "OOMPolicy=continue", "--",
    process.execPath, path.join(path.dirname(HELPER_PATH), "build-memory-worker.mjs"), path.resolve(modulePath), exportName, resultPath, argsBase64,
  ];
  let result = runLocked(command[0], command.slice(1), { cwd: process.cwd(), rootDir });
  if (result.error?.code === "ENOENT" || (result.status !== 0 && !/Running as unit:/.test(`${result.stdout ?? ""}${result.stderr ?? ""}`))) {
    const inherited = readCgroupMemory();
    if (!inherited.evaluated || inherited.memoryMaxBytes === null) {
      try { fs.rmSync(resultPath, { force: true }); } catch {}
      console.error(`[quay-build-memory] REFUSED: no systemd scope and no inherited hard memory bound (${inherited.reason ?? "memory.max=max"})`);
      return { exitCode: 2 };
    }
    console.error(`[quay-build-memory] using inherited hard cgroup: ${JSON.stringify(inherited)}`);
    result = runLocked(process.execPath, [
      path.join(path.dirname(HELPER_PATH), "build-memory-worker.mjs"),
      path.resolve(modulePath), exportName, resultPath, argsBase64,
    ], { cwd: process.cwd(), rootDir });
  }
  if (result.error) {
    try { fs.rmSync(resultPath, { force: true }); } catch {}
    return { exitCode: 1, error: result.error.message };
  }
  let payload = null;
  try {
    if (fs.existsSync(resultPath)) payload = JSON.parse(fs.readFileSync(resultPath, "utf8"));
  } catch (error) {
    try { fs.rmSync(resultPath, { force: true }); } catch {}
    throw new Error(`invalid build-scope result: ${error instanceof Error ? error.message : String(error)}`);
  }
  try { fs.rmSync(resultPath, { force: true }); } catch {}
  if (payload && !payload.ok) {
    const error = new Error(payload.error?.message ?? String(payload.error));
    error.name = payload.error?.name ?? "BuildError";
    throw error;
  }
  if (result.status !== 0) return { exitCode: result.status ?? 1 };
  if (!payload) return { exitCode: 1, error: "build child exited without a result record" };
  return { exitCode: 0, result: payload.result };
}

export function runBoundedBuild({ scriptPath, args = [], rootDir = process.cwd() }) {
  if (process.env[SCOPE_CHILD] === "1") return null;
  if (process.platform !== "linux") {
    console.error("[quay-build-memory] REFUSED: Linux cgroups are unavailable; refusing an unbounded build");
    return 2;
  }

  const memoryMax = process.env.QUAY_BUILD_MEMORY_MAX?.trim() || DEFAULT_MEMORY_MAX;
  const unit = `quay-build-${process.pid}-${crypto.randomUUID().slice(0, 8)}.service`;
  const command = [
    "systemd-run", "--user", `--unit=${unit}`, "--wait", "--pipe", "--collect", "--expand-environment=no",
    ...inheritedBuildEnvArgs(buildGomaxprocs(memoryMax)),
    `--working-directory=${process.cwd()}`,
    "-p", `MemoryMax=${memoryMax}`, "-p", "MemorySwapMax=0", "-p", "OOMPolicy=continue", "--",
    process.execPath, HELPER_PATH, "--run-build-child", scriptPath, ...args,
  ];
  const result = runLocked(command[0], command.slice(1), { cwd: process.cwd(), rootDir });

  if (result.error?.code === "ENOENT" || (result.status !== 0 && !/Running as unit:/.test(`${result.stdout ?? ""}${result.stderr ?? ""}`))) {
    // A caller may already be inside a suite's hard cgroup (e.g. CI without a user systemd bus).
    // Reuse that measured ceiling; do not silently run on a Linux host with memory.max=max.
    return runInCurrentCgroup(scriptPath, args, rootDir);
  }
  return result.status ?? 1;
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
      [SCOPE_CHILD]: "1",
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

if (process.argv[2] === "--run-build-child") {
  const scriptPath = path.resolve(process.argv[3] ?? "");
  process.exit(boundedChild(scriptPath, process.argv.slice(4)));
}


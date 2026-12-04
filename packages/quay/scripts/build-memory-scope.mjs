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

function canonicalNodeModules(rootDir) {
  const candidate = path.join(rootDir, "node_modules");
  try {
    return fs.realpathSync(candidate);
  } catch {
    return path.resolve(rootDir);
  }
}

function lockPath(rootDir) {
  const key = `${process.getuid?.() ?? "user"}\0${canonicalNodeModules(rootDir)}`;
  const digest = crypto.createHash("sha256").update(key).digest("hex").slice(0, 20);
  return path.join(os.tmpdir(), `quay-esbuild-${digest}.lock`);
}

function parseMemoryBytes(value) {
  const match = /^(\d+(?:\.\d+)?)\s*([KMGTPE]?)(?:i?B)?$/i.exec(value.trim());
  if (!match) return null;
  const power = "KMGTPE".indexOf(match[2].toUpperCase()) + 1;
  return Number(match[1]) * (power > 0 ? 1024 ** power : 1);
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
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, [LOCK_HELD]: "1", [SCOPE_CHILD]: "1" },
    stdio: "inherit",
  });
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
  const result = spawnSync("flock", ["-x", lockPath(rootDir), process.execPath, HELPER_PATH, "--run-build-child", scriptPath, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, [LOCK_HELD]: "1" },
    stdio: "inherit",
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
  const lock = lockPath(rootDir);
  let result = spawnSync("flock", ["-x", lock, ...command], {
    cwd: process.cwd(),
    env: { ...process.env, [LOCK_HELD]: "1", [SCOPE_CHILD]: "1" },
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error?.code === "ENOENT" || (result.status !== 0 && !/Running as unit:/.test(`${result.stdout ?? ""}${result.stderr ?? ""}`))) {
    const inherited = readCgroupMemory();
    if (!inherited.evaluated || inherited.memoryMaxBytes === null) {
      try { fs.rmSync(resultPath, { force: true }); } catch {}
      console.error(`[quay-build-memory] REFUSED: no systemd scope and no inherited hard memory bound (${inherited.reason ?? "memory.max=max"})`);
      return { exitCode: 2 };
    }
    console.error(`[quay-build-memory] using inherited hard cgroup: ${JSON.stringify(inherited)}`);
    result = spawnSync("flock", [
      "-x", lock, process.execPath, path.join(path.dirname(HELPER_PATH), "build-memory-worker.mjs"),
      path.resolve(modulePath), exportName, resultPath, argsBase64,
    ], {
      cwd: process.cwd(),
      env: { ...process.env, [LOCK_HELD]: "1", [SCOPE_CHILD]: "1" },
      stdio: "inherit",
    });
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
  const lock = lockPath(rootDir);
  const unit = `quay-build-${process.pid}-${crypto.randomUUID().slice(0, 8)}.service`;
  const command = [
    "systemd-run", "--user", `--unit=${unit}`, "--wait", "--pipe", "--collect", "--expand-environment=no",
    ...inheritedBuildEnvArgs(buildGomaxprocs(memoryMax)),
    `--working-directory=${process.cwd()}`,
    "-p", `MemoryMax=${memoryMax}`, "-p", "MemorySwapMax=0", "-p", "OOMPolicy=continue", "--",
    process.execPath, HELPER_PATH, "--run-build-child", scriptPath, ...args,
  ];
  const result = spawnSync("flock", ["-x", lock, ...command], {
    cwd: process.cwd(),
    env: { ...process.env, [LOCK_HELD]: "1" },
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  if (result.error?.code === "ENOENT" || (result.status !== 0 && !/Running as unit:/.test(`${result.stdout ?? ""}${result.stderr ?? ""}`))) {
    // A caller may already be inside a suite's hard cgroup (e.g. CI without a user systemd bus).
    // Reuse that measured ceiling; do not silently run on a Linux host with memory.max=max.
    return runInCurrentCgroup(scriptPath, args, rootDir);
  }
  return result.status ?? 1;
}

if (process.argv[2] === "--run-build-child") {
  const scriptPath = path.resolve(process.argv[3] ?? "");
  process.exit(boundedChild(scriptPath, process.argv.slice(4)));
}


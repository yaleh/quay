// Process-shared cache for the real Core CLI ESM bundle used by packaging smoke tests.
// The cached bytes are built by packages/quay/scripts/build-dist.mjs, then copied to each test's
// private output path so tests never race on packages/quay/dist/quay.js.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sharedBuildCacheRoot } from "../../../../plugin/test/helpers/real-install-shared-build.mjs";

const LOCK_TIMEOUT_SECONDS = 1_800;
const PRODUCER_ARG = "--produce-shared-dist-cache";

function git(cwd, args) {
  const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Build or reuse the actual build-dist.mjs output; failures stay explicit and never trigger a second build. */
export async function ensureSharedDistBundle({ repoRoot, outfile, ref = "HEAD" } = {}) {
  if (!repoRoot || !existsSync(repoRoot)) return { evaluated: false, reason: "repoRoot is absent" };
  if (!outfile) return { evaluated: false, reason: "outfile is required" };
  const tree = git(repoRoot, ["rev-parse", "--verify", `${ref}^{tree}`]);
  if (!tree) return { evaluated: false, reason: `ref ${ref} does not resolve to a tree` };
  const pkgRoot = path.join(repoRoot, "packages", "quay");
  let packageJson;
  let esbuildJson;
  try {
    packageJson = JSON.parse(readFileSync(path.join(pkgRoot, "package.json"), "utf8"));
    esbuildJson = JSON.parse(readFileSync(path.join(repoRoot, "node_modules", "esbuild", "package.json"), "utf8"));
  } catch (error) {
    return { evaluated: false, reason: `build input metadata unreadable: ${error instanceof Error ? error.message : String(error)}` };
  }
  const key = createHash("sha256").update(["core-dist-v1", tree, process.version, packageJson.version, esbuildJson.version].join("\n")).digest("hex").slice(0, 32);
  const root = sharedBuildCacheRoot();
  mkdirSync(root, { recursive: true });
  const entry = path.join(root, `core-dist-${key}`);
  const cached = path.join(entry, "quay.js");
  const provenance = path.join(entry, "provenance.json");
  const cacheValid = () => {
    try {
      const record = JSON.parse(readFileSync(provenance, "utf8"));
      return record.tree === tree && record.node === process.version && record.package === packageJson.version &&
        record.esbuild === esbuildJson.version && statSync(cached).size > 0;
    } catch { return false; }
  };
  const lock = `${entry}.flock`;
  const requestedAt = Date.now();
  let cacheHit = cacheValid();
  if (!cacheHit) {
    const payload = Buffer.from(JSON.stringify({ entry, pkgRoot, tree, node: process.version, package: packageJson.version, esbuild: esbuildJson.version })).toString("base64");
    const result = spawnSync("flock", [
      "-x", "-w", String(LOCK_TIMEOUT_SECONDS), lock,
      process.execPath, "--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), PRODUCER_ARG, payload,
    ], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (result.error) return { evaluated: false, reason: `flock cache producer could not start: ${result.error.message}` };
    if (result.status !== 0) {
      const reason = result.status === 1
        ? `timed out after ${LOCK_TIMEOUT_SECONDS}s waiting for cache lock ${lock}`
        : `shared Core dist producer exited ${result.status}: ${String(result.stderr || result.stdout).trim().slice(-1200)}`;
      return { evaluated: false, reason };
    }
    const marker = /__CORE_DIST_CACHE__(built|hit)/.exec(result.stdout ?? "");
    if (!marker) return { evaluated: false, reason: `Core dist producer omitted its result marker: ${String(result.stderr || result.stdout).trim().slice(-1200)}` };
    if (result.stderr) process.stderr.write(result.stderr);
    cacheHit = marker[1] === "hit";
    console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-cache-producer-complete", entry, cacheHit, waitMs: Date.now() - requestedAt })}`);
  }
  if (!cacheValid()) return { evaluated: false, reason: `cache entry failed provenance/content validation: ${entry}` };
  mkdirSync(path.dirname(outfile), { recursive: true });
  copyFileSync(cached, outfile);
  console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-cache-read", entry, cacheHit, outfile, waitMs: Date.now() - requestedAt })}`);
  return { evaluated: true, outfile, entry, tree, cacheHit };
}

async function produceDistCacheEntry({ entry, pkgRoot, tree, node, package: packageVersion, esbuild }) {
  const cached = path.join(entry, "quay.js");
  const provenance = path.join(entry, "provenance.json");
  try {
    const record = JSON.parse(readFileSync(provenance, "utf8"));
    if (record.tree === tree && record.node === node && record.package === packageVersion &&
        record.esbuild === esbuild && statSync(cached).size > 0) {
      process.stdout.write("__CORE_DIST_CACHE__hit\n");
      return 0;
    }
  } catch { /* rebuild a missing or invalid entry under flock */ }
  const temp = `${entry}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 9)}`;
  mkdirSync(temp, { recursive: true });
  try {
    const builder = await import(pathToFileURL(path.join(pkgRoot, "scripts", "build-dist.mjs")).href);
    const startedAt = Date.now();
    console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-build-start", entry, pid: process.pid })}`);
    await builder.buildDist({ outfile: path.join(temp, "quay.js"), logLevel: "silent" });
    writeFileSync(path.join(temp, "provenance.json"), `${JSON.stringify({ tree, node, package: packageVersion, esbuild, builtAt: new Date().toISOString() })}\n`);
    rmSync(entry, { recursive: true, force: true });
    renameSync(temp, entry);
    console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-build-end", entry, pid: process.pid, durationMs: Date.now() - startedAt, exitCode: 0 })}`);
    process.stdout.write("__CORE_DIST_CACHE__built\n");
    return 0;
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-build-end", entry, pid: process.pid, exitCode: 1, error: error instanceof Error ? error.message : String(error) })}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === PRODUCER_ARG) {
  try {
    process.exitCode = await produceDistCacheEntry(JSON.parse(Buffer.from(process.argv[3] ?? "", "base64").toString("utf8")));
  } catch (error) {
    console.error(`shared Core dist producer input invalid: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}

// Process-shared cache for the real Core CLI ESM bundle used by packaging smoke tests.
// The cached bytes are built by packages/quay/scripts/build-dist.mjs, then copied to each test's
// private output path so tests never race on packages/quay/dist/quay.js.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sharedBuildCacheRoot } from "../../../../plugin/test/helpers/real-install-shared-build.mjs";

const WAIT_MS = 1_800_000;
const POLL_MS = 250;

function startTicks(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    return close < 0 ? null : stat.slice(close + 1).trim().split(/\s+/)[19] ?? null;
  } catch { return null; }
}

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
  const lock = `${entry}.lock`;
  const requestedAt = Date.now();
  const deadline = requestedAt + WAIT_MS;
  let acquired = false;
  while (Date.now() < deadline) {
    if (cacheValid()) break;
    try {
      mkdirSync(lock);
      const ticks = startTicks(process.pid);
      if (ticks === null) throw new Error("cannot read cache-lock owner process start time");
      writeFileSync(path.join(lock, "owner.json"), `${JSON.stringify({ pid: process.pid, startTicks: ticks, acquiredAt: new Date().toISOString() })}\n`, { flag: "wx" });
      acquired = true;
      break;
    } catch (error) {
      if (error?.code !== "EEXIST") {
        rmSync(lock, { recursive: true, force: true });
        return { evaluated: false, reason: `cache lock acquisition failed: ${error instanceof Error ? error.message : String(error)}` };
      }
      if (cacheValid()) break;
      let owner = null;
      try { owner = JSON.parse(readFileSync(path.join(lock, "owner.json"), "utf8")); } catch { /* short owner-initialization window */ }
      let live = false;
      if (owner && Number.isInteger(owner.pid) && typeof owner.startTicks === "string") {
        try {
          const ticks = startTicks(owner.pid);
          process.kill(owner.pid, 0);
          live = ticks === null || ticks === owner.startTicks;
        } catch (error) {
          live = error?.code !== "ESRCH";
        }
      }
      let abandoned = false;
      if (owner && !live) abandoned = true;
      if (!owner) {
        try { abandoned = Date.now() - statSync(lock).mtimeMs > WAIT_MS; } catch { /* concurrent removal */ }
      }
      if (abandoned) {
        if (cacheValid()) break;
        rmSync(lock, { recursive: true, force: true });
        continue;
      }
      await sleep(POLL_MS);
    }
  }
  if (!cacheValid() && !acquired) return { evaluated: false, reason: `timed out waiting ${WAIT_MS}ms for live cache owner ${entry}` };
  let cacheHit = cacheValid();
  if (acquired) {
    try {
      if (!cacheHit) {
        const temp = `${entry}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 9)}`;
        mkdirSync(temp, { recursive: true });
        try {
          const builder = await import(pathToFileURL(path.join(pkgRoot, "scripts", "build-dist.mjs")).href);
          const startedAt = Date.now();
          console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-build-start", entry, pid: process.pid })}`);
          await builder.buildDist({ outfile: path.join(temp, "quay.js"), logLevel: "silent" });
          writeFileSync(path.join(temp, "provenance.json"), `${JSON.stringify({ tree, node: process.version, package: packageJson.version, esbuild: esbuildJson.version, builtAt: new Date().toISOString() })}\n`);
          rmSync(entry, { recursive: true, force: true });
          renameSync(temp, entry);
          console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-build-end", entry, pid: process.pid, durationMs: Date.now() - startedAt, exitCode: 0 })}`);
          cacheHit = false;
        } catch (error) {
          rmSync(temp, { recursive: true, force: true });
          console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-build-end", entry, pid: process.pid, exitCode: 1, error: error instanceof Error ? error.message : String(error) })}`);
          return { evaluated: false, reason: `real build-dist failed: ${error instanceof Error ? error.message : String(error)}` };
        }
      }
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  }
  if (!cacheValid()) return { evaluated: false, reason: `cache entry failed provenance/content validation: ${entry}` };
  mkdirSync(path.dirname(outfile), { recursive: true });
  copyFileSync(cached, outfile);
  console.error(`[suite-build-cache] ${JSON.stringify({ event: "core-dist-cache-read", entry, cacheHit, outfile, waitMs: Date.now() - requestedAt })}`);
  return { evaluated: true, outfile, entry, tree, cacheHit };
}

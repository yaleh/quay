#!/usr/bin/env node
// effective-capacity-probe.ts — cgroup-v2-aware "effective capacity" probe.
//
// WHY THIS EXISTS (gap-effective-capacity-cgroup-cpu-memory-probe, the first landing point of the
// human's 2026-10-09 architecture ruling DIR-132): the repo's existing capacity readings are
// HOST-WIDE and quota-blind. `nproc` / `nproc --all` (resource-gate.sh, process-budget.sh) report
// the host's online CPUs; `os.totalmem()` (driver-runtime.ts / driver-anchor.ts host-derived memory
// envelope) reports the host's /proc/meminfo total. Inside a cgroup that is capped to 2 CPUs or to
// 8 GiB, both readings over-report — a memory envelope derived from os.totalmem() inside an
// 8 GiB-capped container is far larger than what the container can actually hold, so the OOM
// protection that envelope exists to provide is weakened exactly where it is needed.
//
// WHAT IT ADDS — a read-only probe that reads the SAME files a cgroup v2 kernel writes for its own
// limits and reports the EFFECTIVE value with its PROVENANCE:
//   cpu bandwidth   /sys/fs/cgroup<cgroup-of-this-process>/cpu.max      ("<quota> <period>", "max")
//   cpu cpuset      /sys/fs/cgroup<cgroup-of-this-process>/cpuset.cpus.effective
//   memory          /sys/fs/cgroup<cgroup-of-this-process>/memory.max   (bytes, "max")
//
// ⛔ IT STILL CHANGES NO EXISTING CONSUMER. resource-gate.sh / process-budget.sh / driver-anchor.ts
// are byte-identical on the branch that introduced this file (AC5) — wiring this probe into the
// worker-shrink / memory-budget / backpressure consumers is a SEPARATE later task.
//
// FIRST REAL CONSUMER (gap-full-suite-runner-dedupe-memory-envelope-to-probe, 2026-10-09):
// full-suite-runner.ts's `readEffectiveTotalMemBytes()` now calls `computeEffectiveCapacity` on
// `collectReadings(process.env, { memoryLayers: "ancestors", ignoreEnvSeams: true })` instead of
// carrying its OWN copy of the cgroup-hierarchy traversal (the inline "临时内联实现" that task's
// comment had promised to replace). The ancestor walk it needs lives here as
// `effectiveAncestorMemoryLimit`; on the 128-core baseline the derived argv is byte-identical
// (`MemoryMax=16G`) because `QUAY_OWN_SCOPE_PREFIXES` skips the `quay-anchor-*` scope this process
// actually runs inside.
//
// ── Fail-open by contract (AC2/DoD) ──────────────────────────────────────────────────────────────
// cgroup v2 unavailable (no unified hierarchy, no /proc/self/cgroup "0::" line, cpu.max/memory.max
// absent or unparsable) ⇒ fall back to the existing readings (the repo's own host parallelism reading
// — `hostParallelism()`, re-exported from runner-concurrency.ts, which is `RESOURCE_GATE_NPROC` →
// os.availableParallelism() → os.cpus().length — and os.totalmem()) and REPORT that we fell back. It
// never refuses to run, and it never returns a number without saying where the number came from.
//
// ── The third state (AC3, hard rule 3b) ──────────────────────────────────────────────────────────
// "probe failed / cgroup unavailable" must not be shaped like "cgroup present and unlimited": a
// fallback value silently dressed as a normal reading is indistinguishable from a real one. The
// landing points for that third state are `cgroup_v2` (false = the cgroup was NOT readable) plus the
// two `*_source` fields. Reading the four combinations:
//   cgroup_v2=false                     → no cgroup was read at all; every value is a host fallback.
//   cgroup_v2=true + source=cgroup-*    → the cgroup file supplied this value.
//   cgroup_v2=true + source=*-fallback  → the cgroup WAS readable but imposed no limit of that kind
//                                          (cpu.max == "max" / memory.max == "max") — a different
//                                          fact from "cgroup unavailable", and distinguishable above.
//
// ── os.availableParallelism() IS quota-aware (AC1, MEASURED 2026-10-09 on this host, do not re-assume) ──
// runner-concurrency.ts derives concurrency from os.availableParallelism() and the repo had no
// measurement of whether that API sees an external cgroup CPU quota. Measured on Node v24.21.0,
// host nproc=128, inside real `systemd-run --user --scope` scopes:
//     CPUQuota=50%    cpu.max=50000 100000     nproc=128  availableParallelism=1
//     CPUQuota=150%   cpu.max=150000 100000    nproc=128  availableParallelism=1
//     CPUQuota=250%   cpu.max=250000 100000    nproc=128  availableParallelism=2
//     CPUQuota=400%   cpu.max=400000 100000    nproc=128  availableParallelism=4
//     CPUQuota=1000%  cpu.max=1000000 100000   nproc=128  availableParallelism=10
//     (no quota)      cpu.max=max 100000       nproc=128  availableParallelism=128
//     taskset -c 0-3  (affinity, no quota)     nproc=4    availableParallelism=4
// ⇒ it DOES reflect the cgroup v2 bandwidth quota (floor(quota/period), clamped to ≥1) and CPU
// affinity. `nproc` does NOT (it stayed 128 under every quota). This is why `nproc=` below is the
// availableParallelism reading (the quota-aware "existing reading" AC2 names) and `cpu_source`
// exists: the two agree under a quota, and it is the SOURCE field that says so.
//
// ── Output contract (AC3; field names frozen by the 2026-10-09 cross-project alignment) ─────────
// report mode: one `key=value` per line, in this order:
//   effective_cpu=<int>          min(bandwidth-quota cores, cpuset cores, nproc) — the final value
//   cpu_source=cgroup-cpu-max|cpuset|nproc-fallback
//   effective_mem_mb=<int>
//   mem_source=cgroup-memory-max|free-fallback
//   nproc=<int>                  the control reading (host/affinity/quota-aware parallelism), NOT the final value
//   cgroup_v2=true|false
// `--json` prints exactly the same six fields as one JSON object with unchanged key names.
//
// Tie-break when two candidates give the same minimum: cgroup-cpu-max > cpuset > nproc-fallback
// (a cgroup constraint that happens to equal the host reading is still the cgroup constraint).
//
// Test seams (AC3; same naming style as resource-gate.sh's RESOURCE_GATE_TEST_*). They override the
// RAW READINGS, they are not a second code path:
//   EFFECTIVE_CAPACITY_TEST_CPU_MAX        override the cpu.max raw text ("200000 100000" / "max 100000")
//   EFFECTIVE_CAPACITY_TEST_CPUSET_COUNT   override the cpuset core COUNT (integer)
//   EFFECTIVE_CAPACITY_TEST_MEMORY_MAX     override the memory.max raw text (bytes / "max")
//   EFFECTIVE_CAPACITY_TEST_NPROC          override the nproc reading (integer)
//   EFFECTIVE_CAPACITY_TEST_MEM_AVAIL_MB   override the memory FALLBACK reading (MB)
// Setting any of the three cgroup seams asserts a cgroup IS present (that is what the seam simulates),
// so cgroup_v2 reads true even on a host without a unified hierarchy.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/effective-capacity-probe.ts            # report
//   node --experimental-strip-types plugin/scripts/effective-capacity-probe.ts --json     # JSON
//   node --experimental-strip-types plugin/scripts/effective-capacity-probe.ts --help     # usage, exit 0
//
// Exit status: 0 = report emitted (report mode never fails — fail-open by contract);
//              2 = usage error (an unrecognized argument); --help exits 0 with no side effects.
//
// Tests: plugin/test/effective-capacity-probe.test.mjs (@test-group engine).

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { isDirectEntry, readFileOrNull } from "./gate-script-base.ts";
// ⛔ The host-parallelism reading has exactly ONE definition point (runner-concurrency.ts — the SSOT
// ratchet in plugin/test/pre-verified-round-record.test.mjs makes "exactly one" executable). This
// module must REACH that binding, never re-declare the expression: a local copy is a second home,
// free to drift on any seam change (it would silently miss RESOURCE_GATE_NPROC).
import { hostParallelism } from "./runner-concurrency.ts";
// The ONE done-flip SUBJECT definition (硬规则 5b): `tasks: 翻 <id> done（…）` lives as the exported
// `DONE_SUBJECT` in defect-latency-pair.ts, and `buildLandingIndex` indexes it in one `git log`.
// ⛔ This file must not re-derive "what counts as landed" — and it must NOT import
// execution-throughput-profile.ts: that module already reaches this one through full-suite-runner's
// `readEffectiveTotalMemBytes()` consumer edge, and a static value import closes a value SCC that
// import-graph-check refuses (measured on this branch: valueSccs 1 > baseline 0).
import { buildLandingIndex } from "./defect-latency-pair.ts";

export const CGROUP_ROOT = "/sys/fs/cgroup";
export const PROC_SELF_CGROUP = "/proc/self/cgroup";

/** The five test-seam env var names (AC3 — exactly these, no more). */
export const TEST_CPU_MAX = "EFFECTIVE_CAPACITY_TEST_CPU_MAX";
export const TEST_CPUSET_COUNT = "EFFECTIVE_CAPACITY_TEST_CPUSET_COUNT";
export const TEST_MEMORY_MAX = "EFFECTIVE_CAPACITY_TEST_MEMORY_MAX";
export const TEST_NPROC = "EFFECTIVE_CAPACITY_TEST_NPROC";
export const TEST_MEM_AVAIL_MB = "EFFECTIVE_CAPACITY_TEST_MEM_AVAIL_MB";

export const CPU_SOURCES = ["cgroup-cpu-max", "cpuset", "nproc-fallback"] as const;
export const MEM_SOURCES = ["cgroup-memory-max", "free-fallback"] as const;
export type CpuSource = (typeof CPU_SOURCES)[number];
export type MemSource = (typeof MEM_SOURCES)[number];

/** The probe's output view-model — ONE shape shared by report mode and --json (key names frozen). */
export interface EffectiveCapacity {
  effective_cpu: number;
  cpu_source: CpuSource;
  effective_mem_mb: number;
  mem_source: MemSource;
  nproc: number;
  cgroup_v2: boolean;
}

/** The RAW readings the derivation consumes. `null` = the source was absent/unreadable (NOT zero,
 *  NOT "unlimited" — AC 硬规则 3b: "could not read" never shares a value with "read a limit"). */
export interface CapacityReadings {
  cpuMaxRaw: string | null;
  /** The RESOLVED cpuset core count (countCpusetCores of the real file, or the seam's integer —
   *  that seam is named `…_CPUSET_COUNT` and supplies a COUNT, not a cpuset list). null = absent. */
  cpusetCores: number | null;
  memoryMaxRaw: string | null;
  nproc: number;
  memFallbackMb: number;
  cgroupV2: boolean;
}

const MB = 1024 * 1024;

// ── parsers (pure, exported so the unit test drives them directly) ───────────────────────────────

/** The cgroup-relative path of THIS process, from /proc/self/cgroup's unified line "0::<path>".
 *  Returns null when there is no unified-hierarchy line (cgroup v1 / unreadable). */
export function selfCgroupRelPath(procSelfCgroup: string): string | null {
  for (const line of String(procSelfCgroup).split("\n")) {
    if (!line.startsWith("0::")) continue;
    const rel = line.slice(3).trim();
    return rel === "" ? "/" : rel;
  }
  return null;
}

/** Parse a cgroup v2 `cpu.max` value ("<quota> <period>" or "max <period>").
 *  `unlimited` = quota is literally "max" OR a non-positive number (AC2: quota<=0 ⇒ fall back).
 *  `cores` = floor(quota/period) clamped to >=1 — null when unlimited or unparsable. */
export function parseCpuMax(raw: string | null | undefined): { unlimited: boolean; cores: number | null } {
  const text = String(raw ?? "").trim();
  if (text === "") return { unlimited: true, cores: null };
  const parts = text.split(/\s+/);
  const quotaTok = parts[0];
  const periodTok = parts.length > 1 ? parts[1] : "";
  if (quotaTok === "max") return { unlimited: true, cores: null };
  const quota = Number(quotaTok);
  const period = periodTok === "" ? 100000 : Number(periodTok);
  if (!Number.isFinite(quota) || !Number.isFinite(period) || period <= 0) return { unlimited: true, cores: null };
  if (quota <= 0) return { unlimited: true, cores: null };
  return { unlimited: false, cores: Math.max(1, Math.floor(quota / period)) };
}

/** Count the CPUs a cgroup v2 `cpuset.cpus.effective` string covers ("0-3,8,10-11" => 7).
 *  Returns null when the text is empty/unparsable — never 0 (0 would read as "a real, tiny limit"). */
export function countCpusetCores(raw: string | null | undefined): number | null {
  const text = String(raw ?? "").trim();
  if (text === "") return null;
  let total = 0;
  for (const part of text.split(",")) {
    const tok = part.trim();
    if (tok === "") continue;
    const m = /^(\d+)(?:-(\d+))?$/.exec(tok);
    if (!m) return null;
    const lo = Number(m[1]);
    const hi = m[2] === undefined ? lo : Number(m[2]);
    if (hi < lo) return null;
    total += hi - lo + 1;
  }
  return total > 0 ? total : null;
}

/** Byte-valued cgroup limit ("max" = unlimited). null when unlimited or unparsable. */
export function parseByteLimit(raw: string | null | undefined): number | null {
  const text = String(raw ?? "").trim();
  if (text === "" || text === "max") return null;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ── the derivation (pure) ───────────────────────────────────────────────────────────────────────

/** Derive the effective capacity view-model from RAW readings. Pure — no fs, no env, no globals.
 *  This is where the AC3 semantics live, and it is the function the unit test drives exhaustively. */
export function computeEffectiveCapacity(r: CapacityReadings): EffectiveCapacity {
  const nproc = Number.isFinite(r.nproc) && r.nproc > 0 ? Math.floor(r.nproc) : 1;

  // CPU — candidates in tie-break priority order (cgroup constraint first, host reading last).
  const cpuCandidates: Array<{ value: number; source: CpuSource }> = [];
  const bandwidth = r.cgroupV2 ? parseCpuMax(r.cpuMaxRaw) : { unlimited: true, cores: null };
  if (!bandwidth.unlimited && bandwidth.cores !== null) {
    cpuCandidates.push({ value: bandwidth.cores, source: "cgroup-cpu-max" });
  }
  const cpusetCores = r.cgroupV2 && Number.isFinite(r.cpusetCores) && r.cpusetCores > 0 ? Math.floor(r.cpusetCores) : null;
  if (cpusetCores !== null) cpuCandidates.push({ value: cpusetCores, source: "cpuset" });
  cpuCandidates.push({ value: nproc, source: "nproc-fallback" });
  // Strict `<` scan ⇒ the FIRST (highest-priority) candidate wins a tie.
  let cpuWinner = cpuCandidates[0];
  for (const c of cpuCandidates) if (c.value < cpuWinner.value) cpuWinner = c;

  // Memory — the cgroup limit, else the host fallback.
  const memLimit = r.cgroupV2 ? parseByteLimit(r.memoryMaxRaw) : null;
  const memFallbackMb = Number.isFinite(r.memFallbackMb) && r.memFallbackMb > 0 ? Math.floor(r.memFallbackMb) : 1;
  const effectiveMemMb = memLimit === null ? memFallbackMb : Math.max(1, Math.floor(memLimit / MB));

  return {
    effective_cpu: cpuWinner.value,
    cpu_source: cpuWinner.source,
    effective_mem_mb: effectiveMemMb,
    mem_source: memLimit === null ? "free-fallback" : "cgroup-memory-max",
    nproc,
    cgroup_v2: r.cgroupV2,
  };
}

// ── readings collection (the only impure part) ──────────────────────────────────────────────────

/** The repo's existing host parallelism reading (AC2's "os.availableParallelism()/nproc") —
 *  re-exported, ⛔ NOT re-declared: runner-concurrency.ts is its single definition point (see the
 *  import above). Same fix shape as pre-verified-round-record.ts's `export { hostParallelism }`. */
export { hostParallelism };

/** The repo's existing host memory reading (AC2's "os.totalmem()/free -m"), in MB. */
export function hostTotalMemMb(): number {
  return Math.max(1, Math.floor(os.totalmem() / MB));
}

/** True iff the unified (v2) hierarchy is mounted at `root` — judged by cgroup.controllers, the
 *  file that exists only on v2 (v1 roots carry no such file). */
export function cgroupV2Mounted(root: string = CGROUP_ROOT): boolean {
  try {
    return fs.statSync(path.join(root, "cgroup.controllers")).isFile();
  } catch {
    return false;
  }
}

// ── the ancestor memory walk (the capacity a CONSUMER wants) ─────────────────────────────────────

/** Scope-name prefixes quay itself creates for its own resource envelopes: the driver-anchor group,
 *  the serve host, and the transient `run-*` scopes systemd assigns to a `systemd-run --scope`
 *  without `--unit` (the suite's OWN scope is one). These are guardrails WE imposed, ⛔ not external
 *  capacity: feeding them into a capacity reading would compound the same host fraction
 *  (0.25 × 0.25) AND make the reading depend on the limit the process is already inside (a feedback
 *  loop — one nesting level per round). A genuine external limit (container / VM / slice) is set at
 *  the cgroup-namespace root or a `user.slice`, never under these prefixes — so excluding ours keeps
 *  the big-host behaviour while still seeing a real container cap.
 *
 *  ⚠️ On the 128-core baseline host a process launched by quay lives INSIDE a `quay-anchor-*.scope`
 *  (~0.25 × host total, measured 66 295 676 928 B of a 246.97 GiB host on 2026-10-09). Excluding it is
 *  what keeps the suite's derived ceiling from compounding that fraction once per nesting level — the
 *  reading feeds a NEW quay envelope. (This clause used to cite the suite's `MemoryMax=16G` literal as
 *  its visible consequence; that literal was retired by
 *  `gap-suite-memorymax-literal-16g-cap-pinned-every-round-while-lanes-scale-with-nproc`, so the
 *  consequence no longer exists — the exclusion that justified it does.) */
export const QUAY_OWN_SCOPE_PREFIXES = ["quay-anchor-", "quay-serve-", "run-"] as const;

/** The ancestor memory walk's result. `bytes: null` = NO non-quay-own ancestor layer set a
 *  `memory.max` — a distinguishable "no external limit", ⛔ never coerced to 0 or to "unlimited". */
export interface AncestorMemoryLimit {
  bytes: number | null;
  /** cgroup-relative dirs skipped because their transient-unit name (`.scope` OR `.service`) is
   *  quay's own. */
  skippedQuayScopes: string[];
}

export interface AncestorMemoryLimitOptions {
  cgroupRoot?: string;
  /** The `/proc/self/cgroup` TEXT. Omitted ⇒ read it; `null` ⇒ known-unreadable (fail open). */
  procSelfCgroup?: string | null;
  /** Scope-name prefixes treated as quay's own (default `QUAY_OWN_SCOPE_PREFIXES`). */
  excludeScopePrefixes?: readonly string[];
}

/** The TIGHTEST `memory.max` on the cgroup v2 chain from its mount root down to THIS process, among
 *  the layers that are NOT quay's own envelope scopes (`QUAY_OWN_SCOPE_PREFIXES`).
 *
 *  ⛔ This is an ANCESTOR walk, deliberately different from the own-dir read `collectReadings`
 *  ("self") does: an external container / VM / slice cap is imposed on one of the ANCESTOR layers,
 *  so a read of this process's own cgroup dir alone misses it (and, symmetrically, would CONSUME
 *  quay's own `quay-anchor-*` guardrail as if it were external capacity). This is the reading a
 *  capacity CONSUMER wants; "self" is the probe's own-limit reading.
 *
 *  Fail-open: no unified hierarchy / unreadable /proc line / malformed path ⇒ `{bytes: null, …}`
 *  (the caller falls back to the host total — ⛔ never refuses to run). A layer whose `memory.max`
 *  is `max` (or missing/unparsable) sets no ceiling and is skipped, never read as 0. */
export function effectiveAncestorMemoryLimit(opts: AncestorMemoryLimitOptions = {}): AncestorMemoryLimit {
  const root = opts.cgroupRoot ?? CGROUP_ROOT;
  const prefixes = opts.excludeScopePrefixes ?? QUAY_OWN_SCOPE_PREFIXES;
  const procSelfCgroup = opts.procSelfCgroup === undefined ? readFileOrNull(PROC_SELF_CGROUP) : opts.procSelfCgroup;
  const relPath = procSelfCgroup === null ? null : selfCgroupRelPath(procSelfCgroup);
  if (!cgroupV2Mounted(root) || relPath === null) return { bytes: null, skippedQuayScopes: [] };

  const skippedQuayScopes: string[] = [];
  let bytes: number | null = null;
  let dir = root;
  for (const seg of relPath.split("/").filter(Boolean)) {
    dir = path.join(dir, seg);
    const rel = path.relative(root, dir);
    if (rel.startsWith("..") || path.isAbsolute(rel)) return { bytes: null, skippedQuayScopes: [] }; // malformed /proc entry — fail open
    // ⚠️ BOTH transient unit types: since 2026-12-16 the anchor is a `quay-anchor-*.service`
    // (gap-anchor-transient-scope-has-no-restart-policy). Matching only `.scope` would make quay's
    // OWN envelope stop being excluded here ⇒ the envelope's `MemoryMax` would be consumed as if it
    // were an external capacity cap, silently capping every derived suite ceiling at the anchor's
    // guardrail (a fraction of the host) instead of the host's real size.
    if ((seg.endsWith(".scope") || seg.endsWith(".service")) && prefixes.some((p) => seg.startsWith(p))) {
      skippedQuayScopes.push(rel);
      continue;
    }
    const limit = parseByteLimit(readFileOrNull(path.join(dir, "memory.max")));
    if (limit !== null) bytes = bytes === null ? limit : Math.min(bytes, limit);
  }
  return { bytes, skippedQuayScopes };
}

export interface CollectReadingsOptions {
  cgroupRoot?: string;
  procSelfCgroup?: string;
  /**
   * Which cgroup layer supplies the MEMORY reading:
   *   "self" (default) — this process's OWN cgroup dir (the probe's documented own-limit read);
   *   "ancestors"      — `effectiveAncestorMemoryLimit` (the tightest non-quay-own `memory.max` on
   *                      the root→self chain). A consumer deriving a NEW envelope wants this one.
   */
  memoryLayers?: "self" | "ancestors";
  /**
   * Ignore the `EFFECTIVE_CAPACITY_TEST_*` seams. A PRODUCTION capacity reading must never be
   * redirected by a test seam — the same rule full-suite-runner.ts's host-capacity read states for
   * `QUAY_TEST_CGROUP_DIR`. (The seams exist for THIS module's own unit tests.)
   */
  ignoreEnvSeams?: boolean;
}

/** Collect the raw readings, applying the five env seams (unless `ignoreEnvSeams`). Never throws —
 *  every unreadable input becomes `null` (a distinguishable "not read"), never a fabricated 0. */
export function collectReadings(env: NodeJS.ProcessEnv = process.env, opts: CollectReadingsOptions = {}): CapacityReadings {
  const root = opts.cgroupRoot ?? CGROUP_ROOT;
  const procSelfCgroup = opts.procSelfCgroup ?? readFileOrNull(PROC_SELF_CGROUP);

  const mounted = cgroupV2Mounted(root);
  const relPath = procSelfCgroup === null ? null : selfCgroupRelPath(procSelfCgroup);
  const cgDir = mounted && relPath !== null ? path.join(root, relPath) : null;

  const fileCpuMax = cgDir === null ? null : readFileOrNull(path.join(cgDir, "cpu.max"));
  const fileCpuset = cgDir === null ? null : readFileOrNull(path.join(cgDir, "cpuset.cpus.effective"));
  const fileMemoryMax =
    opts.memoryLayers === "ancestors"
      ? (() => {
          const walk = effectiveAncestorMemoryLimit({ cgroupRoot: root, procSelfCgroup });
          return walk.bytes === null ? null : String(walk.bytes);
        })()
      : cgDir === null
        ? null
        : readFileOrNull(path.join(cgDir, "memory.max"));

  const useSeams = opts.ignoreEnvSeams !== true;
  const seamCpuMax = useSeams ? env[TEST_CPU_MAX] : undefined;
  const seamCpuset = useSeams ? env[TEST_CPUSET_COUNT] : undefined;
  const seamMemoryMax = useSeams ? env[TEST_MEMORY_MAX] : undefined;
  const seamNproc = useSeams ? env[TEST_NPROC] : undefined;
  const seamMemMb = useSeams ? env[TEST_MEM_AVAIL_MB] : undefined;

  // A cgroup seam asserts a cgroup IS present — that is what the seam simulates (see the header).
  const seamImpliesCgroup = seamCpuMax !== undefined || seamCpuset !== undefined || seamMemoryMax !== undefined;
  const cgroupV2 = (mounted && relPath !== null) || seamImpliesCgroup;

  const seamNprocNum = seamNproc === undefined ? NaN : Number(String(seamNproc).trim());
  const seamMemNum = seamMemMb === undefined ? NaN : Number(String(seamMemMb).trim());
  const seamCpusetNum = seamCpuset === undefined ? NaN : Number(String(seamCpuset).trim());
  // ⛔ The cpuset seam supplies a COUNT (its name says so); a value that is not a positive integer is
  // "no override", never a fabricated 0-core cpuset.
  const cpusetOverride = Number.isFinite(seamCpusetNum) && seamCpusetNum > 0 ? Math.floor(seamCpusetNum) : null;
  const parsedCpuset = cgroupV2 ? countCpusetCores(fileCpuset) : null;

  return {
    cpuMaxRaw: seamCpuMax !== undefined ? String(seamCpuMax) : fileCpuMax,
    // A SET cpuset seam is authoritative (an explicit empty value means "no cpuset"), so a seam can
    // never be silently overwritten by whatever the host's own cpuset happens to be.
    cpusetCores: seamCpuset !== undefined ? cpusetOverride : parsedCpuset,
    memoryMaxRaw: seamMemoryMax !== undefined ? String(seamMemoryMax) : fileMemoryMax,
    nproc: Number.isFinite(seamNprocNum) && seamNprocNum > 0 ? Math.floor(seamNprocNum) : hostParallelism(),
    memFallbackMb: Number.isFinite(seamMemNum) && seamMemNum > 0 ? Math.floor(seamMemNum) : hostTotalMemMb(),
    cgroupV2,
  };
}

/** The probe entry point: read + derive. Read-only; never throws. */
export function probeEffectiveCapacity(env: NodeJS.ProcessEnv = process.env, opts: { cgroupRoot?: string; procSelfCgroup?: string } = {}): EffectiveCapacity {
  return computeEffectiveCapacity(collectReadings(env, opts));
}

// ── rendering ───────────────────────────────────────────────────────────────────────────────────

/** The report-mode lines, in the frozen order (AC3). ONE renderer, so --json and report mode can
 *  never disagree about a field name or a value. */
export function formatReport(c: EffectiveCapacity): string {
  return [
    `effective_cpu=${c.effective_cpu}`,
    `cpu_source=${c.cpu_source}`,
    `effective_mem_mb=${c.effective_mem_mb}`,
    `mem_source=${c.mem_source}`,
    `nproc=${c.nproc}`,
    `cgroup_v2=${c.cgroup_v2}`,
  ].join("\n");
}

/** The --json document: the SAME six fields, key names unchanged (AC3). */
export function formatJson(c: EffectiveCapacity): string {
  return JSON.stringify(c);
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// FLEET CONCURRENCY SCAN (task gap-fleet-concurrency-resource-scan, AC-965 of GOAL-918)
// ═══════════════════════════════════════════════════════════════════════════════════════════════
//
// THE QUESTION this half answers: on ONE shared host, as each concurrency layer is raised
// (project → worker → subagent → tool → test), at which level do CPU / memory / IO pressure, OOM
// kills, fork rate or provider rate limits first saturate — and what is the safe operating point?
//
// ── TWO HALVES, ONE 口径 ────────────────────────────────────────────────────────────────────────
// The cgroup capacity reading above answers "how much does this process's cgroup allow". This half
// answers "what is the FLEET actually doing with it". They share ONE sampler (`FleetSample`) and ONE
// throughput definition (`readGitExtract` from execution-throughput-profile.ts — the accepted-landed
// tasks/h used by gap-exec-profile-72h-critical-path). ⛔ No second vocabulary: a "level" is a full
// five-dimension vector, and a ladder is only comparable when ONE dimension changes per step (AC2).
//
// ── ONE DIMENSION AT A TIME (AC2) ──────────────────────────────────────────────────────────────
// `validateLadder` REJECTS a plan whose consecutive levels differ in more than one dimension. The
// rejection is a first-class value (`kind: "dimension-mix"`) naming every differing dimension — a
// boolean "not comparable" would lose exactly the information needed to fix the plan.
//
// ── THE THIRD STATE (硬规则 3b) ────────────────────────────────────────────────────────────────
// PSI absent, OOM counter unreadable, and no provider records are ALL `{evaluated:false, reason}`
// — never a 0 that looks like "healthy". A level carrying any not-evaluated safety input is
// `not-evaluated` (not `safe`), because "we could not read the pressure" and "pressure was low" must
// never share a verdict shape.
//
// ── PARTIAL SAMPLES (AC1) ──────────────────────────────────────────────────────────────────────
// A level whose collected steady span is shorter than its declared `steadyMs` (or has fewer than
// two samples) is `partial: true` + `evaluated: false` + `reason` — a truncated window is not a
// steady-state measurement, and it must not be silently averaged into one.
//
// ── SCOPE (AC5) ────────────────────────────────────────────────────────────────────────────────
// This instrument only READS and REPORTS. It never writes a production default, never restarts a
// driver, and never edits `.quay/config.yml`. Its product is
// `docs/analysis/fleet-concurrency-scan.{json,md}` — a budget/recommendation artifact for a human
// (or a later task) to act on.

export const FLEET_LAYERS = ["project", "worker", "subagent", "tool", "test"] as const;
export type FleetLayer = (typeof FLEET_LAYERS)[number];

export const FLEET_SCAN_SCHEMA = "quay.fleet-concurrency-scan";
export const FLEET_SCAN_PLAN_SCHEMA = "quay.fleet-concurrency-scan-plan";
export const FLEET_SCAN_VERSION = 1;

/** AC2: each level's steady window must be ≥ 20 minutes, and each layer needs ≥ 3 levels. */
export const MIN_STEADY_MS = 20 * 60 * 1000;
export const MIN_LEVELS_PER_LAYER = 3;

/** AC4: the safe-point limits. A level is `safe` only when ALL evaluated inputs are under them. */
export const SAFE_POINT_LIMITS = {
  psiFullAvg60Pct: 2,
  oomKill: 0,
  providerRateLimitedPct: 1,
} as const;

/** A subagent transcript whose mtime is newer than this is counted as live. ⚠️ This is a FRESHNESS
 *  WINDOW, not a concurrency cap (the dimension it feeds is named `subagent`, but the number itself
 *  never limits how many run) — hence a name that says what it is, so the concurrency-literal
 *  checker's keyword scan is not misled by a SUBAGENT_* constant. */
export const TRANSCRIPT_FRESHNESS_MS = 120_000;

/** Test seams — they override RAW INPUT PATHS only (never the derivation). */
export const TEST_FLEET_PROC_ROOT = "FLEET_PROBE_PROC_ROOT";
export const TEST_FLEET_CGROUP_ROOT = "FLEET_PROBE_CGROUP_ROOT";
export const TEST_FLEET_PROVIDER_RECORDS = "FLEET_PROBE_PROVIDER_RECORDS";
export const TEST_FLEET_CLOCK_MS = "FLEET_PROBE_CLOCK_MS";
export const TEST_FLEET_SUBAGENT_ROOT = "FLEET_PROBE_SUBAGENT_ROOT";

export interface FleetDimensions {
  project: number;
  worker: number;
  subagent: number;
  tool: number;
  test: number;
}

/** One rung of the plan. `raisedLayer: null` is the baseline rung; every later rung names the ONE
 *  dimension it raises (AC2). `dims` is the FULL vector held during the steady window. */
export interface FleetLevelDecl {
  index: number;
  raisedLayer: FleetLayer | null;
  dims: FleetDimensions;
  /** Excluded from the steady window (the ladder's own ramp-up). */
  warmupMs: number;
  /** AC2: this must be ≥ `MIN_STEADY_MS` for the level to count. */
  steadyMs: number;
}

export interface FleetScanPlan {
  schema: string;
  scanId: string;
  sampleIntervalMs: number;
  /** Operator's method notes — rendered verbatim into the artifact (what was controlled, what was
   *  ambient, what the load generator was). Optional: a plan without notes is valid. */
  notes?: string[];
  levels: FleetLevelDecl[];
}

export interface LadderViolation {
  index: number;
  kind: "dimension-mix" | "raised-layer-mismatch" | "non-monotonic-index" | "baseline-not-first" | "short-steady-window";
  differing: FleetLayer[];
  detail: string;
}

export interface LadderVerdict {
  ok: boolean;
  violations: LadderViolation[];
  /** Per layer, the distinct declared values in plan order (the ladder it defines). */
  layerValues: Record<FleetLayer, number[]>;
  /** Layers with < MIN_LEVELS_PER_LAYER distinct values — AC2's per-layer bar. */
  layersBelowMinLevels: FleetLayer[];
}

/** Reject a plan whose steps are not one-dimension-at-a-time (AC2) and whose levels are too short
 *  to be steady windows. Pure — the unit test drives it directly. */
export function validateLadder(levels: FleetLevelDecl[]): LadderVerdict {
  const violations: LadderViolation[] = [];
  const sorted = [...levels].sort((a, b) => a.index - b.index);
  for (let i = 0; i < sorted.length; i++) {
    const lv = sorted[i];
    if (lv.index !== i + 1) {
      violations.push({ index: lv.index, kind: "non-monotonic-index", differing: [], detail: `expected index ${i + 1}, got ${lv.index}` });
    }
    if (i === 0 && lv.raisedLayer !== null) {
      violations.push({ index: lv.index, kind: "baseline-not-first", differing: [lv.raisedLayer], detail: `level ${lv.index} raises ${lv.raisedLayer}; the first rung must be the baseline` });
    }
    if (i > 0 && lv.raisedLayer === null) {
      violations.push({ index: lv.index, kind: "raised-layer-mismatch", differing: [], detail: `level ${lv.index} is a second baseline; only the first rung may be baseline` });
    }
    const steadyLimit = i === 0 ? MIN_STEADY_MS : MIN_STEADY_MS;
    if (!(lv.steadyMs >= steadyLimit)) {
      violations.push({ index: lv.index, kind: "short-steady-window", differing: [], detail: `steadyMs=${lv.steadyMs} < ${steadyLimit}` });
    }
    if (i === 0) continue;
    const prev = sorted[i - 1];
    const differing = FLEET_LAYERS.filter((k) => lv.dims[k] !== prev.dims[k]);
    if (differing.length !== 1) {
      violations.push({
        index: lv.index,
        kind: "dimension-mix",
        differing,
        detail: `level ${lv.index} differs from level ${prev.index} in ${differing.length} dimensions (${differing.join(", ") || "none"}); exactly one is required`,
      });
      continue;
    }
    if (lv.raisedLayer === null || differing[0] !== lv.raisedLayer) {
      violations.push({
        index: lv.index,
        kind: "raised-layer-mismatch",
        differing,
        detail: `level ${lv.index} declares raisedLayer=${String(lv.raisedLayer)} but the changing dimension is ${differing[0]}`,
      });
    }
  }
  const layerValues = Object.fromEntries(
    FLEET_LAYERS.map((layer) => {
      const vals: number[] = [];
      for (const lv of sorted) {
        const v = lv.dims[layer];
        if (!vals.includes(v)) vals.push(v);
      }
      return [layer, vals];
    }),
  ) as Record<FleetLayer, number[]>;
  const layersBelowMinLevels = FLEET_LAYERS.filter((l) => layerValues[l].length < MIN_LEVELS_PER_LAYER);
  return { ok: violations.length === 0, violations, layerValues, layersBelowMinLevels };
}

// ── PSI (all three resources, all three windows, some AND full) ──────────────────────────────────

export interface PsiWindows {
  avg10: number;
  avg60: number;
  avg300: number;
}

export interface PsiLine {
  some: PsiWindows | null;
  full: PsiWindows | null;
}

export interface PsiBundle {
  available: boolean;
  reason: string | null;
  missing: string[];
  cpu: PsiLine | null;
  memory: PsiLine | null;
  io: PsiLine | null;
}

/** Parse one /proc/pressure/<resource> file. `some`/`full` are SEPARATE lines and either may be
 *  absent; a malformed line yields null for that line (never a zero-filled window). Pure. */
export function parsePressure(text: string | null | undefined): PsiLine | null {
  const raw = String(text ?? "").trim();
  if (raw === "") return null;
  const out: PsiLine = { some: null, full: null };
  let parsedAny = false;
  for (const line of raw.split("\n")) {
    const m = /^(some|full)\s+(.*)$/.exec(line.trim());
    if (!m) continue;
    const fields: Record<string, number> = {};
    for (const tok of m[2].split(/\s+/)) {
      const kv = /^(avg10|avg60|avg300|total)=(.+)$/.exec(tok);
      if (kv) fields[kv[1]] = Number(kv[2]);
    }
    if (!(["avg10", "avg60", "avg300"] as const).every((k) => Number.isFinite(fields[k]))) continue;
    out[m[1] as "some" | "full"] = { avg10: fields.avg10, avg60: fields.avg60, avg300: fields.avg300 };
    parsedAny = true;
  }
  return parsedAny ? out : null;
}

/** Read the three PSI files. Absent files are `missing` + `available:false` + a reason; ⛔ a host
 *  without PSI must not report `0` pressure (AC1's "PSI unavailable" arm). */
export function readPsiBundle(procRoot: string = "/proc"): PsiBundle {
  const dir = path.join(procRoot, "pressure");
  const missing: string[] = [];
  const readOne = (name: "cpu" | "memory" | "io"): PsiLine | null => {
    const text = readFileOrNull(path.join(dir, name));
    if (text === null) {
      missing.push(name);
      return null;
    }
    const parsed = parsePressure(text);
    if (parsed === null) missing.push(`${name}(unparsable)`);
    return parsed;
  };
  const cpu = readOne("cpu");
  const memory = readOne("memory");
  const io = readOne("io");
  const available = cpu !== null || memory !== null || io !== null;
  return {
    available,
    missing,
    cpu,
    memory,
    io,
    reason: available ? (missing.length > 0 ? `partial PSI: missing ${missing.join(", ")}` : null) : `no PSI files under ${dir}`,
  };
}

// ── raw kernel counters ──────────────────────────────────────────────────────────────────────────

export interface CpuTotals {
  idle: number;
  total: number;
}

/** /proc/stat's aggregate `cpu` line → idle + total jiffies. null when unparsable. */
export function parseProcStatCpu(text: string | null | undefined): CpuTotals | null {
  const line = String(text ?? "").split("\n").find((l) => l.startsWith("cpu "));
  if (!line) return null;
  const nums = line.trim().split(/\s+/).slice(1).map(Number);
  if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null;
  const total = nums.reduce((a, b) => a + b, 0);
  const idle = nums[3] + (nums[4] ?? 0); // idle + iowait
  return total > 0 ? { idle, total } : null;
}

/** CPU utilisation over a window, from two cumulative readings. null when the window is degenerate. */
export function cpuUtilPct(prev: CpuTotals | null, next: CpuTotals | null): number | null {
  if (!prev || !next) return null;
  const dTotal = next.total - prev.total;
  const dIdle = next.idle - prev.idle;
  if (dTotal <= 0) return null;
  const pct = (1 - dIdle / dTotal) * 100;
  return Math.max(0, Math.min(100, Number(pct.toFixed(2))));
}

/** /proc/stat's `processes` counter (cumulative forks). null when unparsable. */
export function parseProcStatProcesses(text: string | null | undefined): number | null {
  const m = /^processes\s+(\d+)$/m.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}

/** A per-second rate from two cumulative counters. null when the window is degenerate. */
export function ratePerSecond(prev: number | null, next: number | null, dtMs: number): number | null {
  if (prev === null || next === null || !(dtMs > 0)) return null;
  const d = next - prev;
  if (d < 0) return null;
  return Number((d / (dtMs / 1000)).toFixed(3));
}

/** /proc/meminfo MemAvailable in MB. null when unparsable (never 0). */
export function parseMemAvailableMb(text: string | null | undefined): number | null {
  const m = /^MemAvailable:\s+(\d+)\s*kB$/m.exec(String(text ?? ""));
  return m ? Math.floor(Number(m[1]) / 1024) : null;
}

/** /proc/loadavg field 1. null when unparsable. */
export function parseLoadavg1(text: string | null | undefined): number | null {
  const v = Number(String(text ?? "").trim().split(/\s+/)[0]);
  return Number.isFinite(v) ? v : null;
}

/** `/proc/vmstat`'s cumulative `oom_kill`. null when unparsable. */
export function parseOomKillVmstat(text: string | null | undefined): number | null {
  const m = /^oom_kill\s+(\d+)$/m.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}

/** A cgroup v2 `memory.events` file's `oom_kill` count. null when unparsable. */
export function parseCgroupMemoryEvents(text: string | null | undefined): number | null {
  const m = /^oom_kill\s+(\d+)$/m.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}

/** The cgroup's `memory.current` in MB (the process tree's resident charge). null when unreadable. */
export function parseMemoryCurrentMb(text: string | null | undefined): number | null {
  const n = Number(String(text ?? "").trim());
  return Number.isFinite(n) && n > 0 ? Math.floor(n / MB) : null;
}

// ── provider rate-limit / queue records ─────────────────────────────────────────────────────────

export interface ProviderRecord {
  tsMs: number;
  status?: number | null;
  kind?: string | null;
  queueDepth?: number | null;
}

export interface ProviderSummary {
  evaluated: boolean;
  reason: string | null;
  requests: number;
  rateLimited: number;
  rateLimitedPct: number | null;
  queueDepthMax: number | null;
}

const RATE_LIMIT_RE = /(^|[^0-9])429([^0-9]|$)|rate[_-]?limit|too many requests/i;

/** Summarise provider counters inside a half-open window. A missing source is `evaluated:false`
 *  with a reason — ⛔ never `rateLimited: 0` (AC1's "provider limit" arm, 硬规则 3b). */
export function summarizeProvider(records: ProviderRecord[] | null, window: { startMs: number; endMs: number }): ProviderSummary {
  if (records === null) {
    return { evaluated: false, reason: "provider record source absent/unreadable", requests: 0, rateLimited: 0, rateLimitedPct: null, queueDepthMax: null };
  }
  const inWindow = records.filter((r) => Number.isFinite(r.tsMs) && r.tsMs >= window.startMs && r.tsMs < window.endMs);
  if (inWindow.length === 0) {
    return { evaluated: true, reason: "no provider records in window", requests: 0, rateLimited: 0, rateLimitedPct: null, queueDepthMax: null };
  }
  let rateLimited = 0;
  let queueDepthMax: number | null = null;
  for (const r of inWindow) {
    const byStatus = r.status === 429;
    const byKind = typeof r.kind === "string" && RATE_LIMIT_RE.test(r.kind);
    if (byStatus || byKind) rateLimited++;
    if (typeof r.queueDepth === "number" && Number.isFinite(r.queueDepth)) {
      queueDepthMax = queueDepthMax === null ? r.queueDepth : Math.max(queueDepthMax, r.queueDepth);
    }
  }
  return {
    evaluated: true,
    reason: null,
    requests: inWindow.length,
    rateLimited,
    rateLimitedPct: Number(((rateLimited / inWindow.length) * 100).toFixed(3)),
    queueDepthMax,
  };
}

/** Parse a JSONL provider-record file. A missing file is `{records:null}` (not-evaluated). */
export function readProviderRecords(file: string | null | undefined): ProviderRecord[] | null {
  if (!file) return null;
  const text = readFileOrNull(file);
  if (text === null) return null;
  const out: ProviderRecord[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t === "") continue;
    try {
      const d = JSON.parse(t) as Record<string, unknown>;
      const ts = typeof d.tsMs === "number" ? d.tsMs : typeof d.ts === "number" ? d.ts : Date.parse(String(d.ts ?? ""));
      if (!Number.isFinite(ts)) continue;
      out.push({
        tsMs: ts,
        status: typeof d.status === "number" ? d.status : null,
        kind: typeof d.kind === "string" ? d.kind : null,
        queueDepth: typeof d.queueDepth === "number" ? d.queueDepth : null,
      });
    } catch {
      /* a malformed line is skipped; the caller sees requests < lines only if it counts them */
    }
  }
  return out;
}

// ── observed dimensions (the fleet's REAL concurrency, best-effort with a reason) ────────────────

export interface ObservedDimension {
  value: number | null;
  reason: string | null;
  source: string;
}

export interface ObservedDimensions {
  dims: FleetDimensions;
  readings: Record<FleetLayer, ObservedDimension>;
}

export interface ObservedDimOptions {
  procRoot?: string;
  /** Project roots whose live workers are counted for the `project` dimension. */
  roots?: string[];
  /** Root of the Claude transcript tree used for the `subagent` dimension. */
  subagentRoot?: string;
  nowMs?: number;
}

function readCmdline(procRoot: string, pid: string): string | null {
  const raw = readFileOrNull(path.join(procRoot, pid, "cmdline"));
  if (raw === null) return null;
  return raw.split("\0").filter(Boolean).join(" ").trim();
}

/** Measure the fleet's current concurrency in all five dimensions. Every dimension that cannot be
 *  read is `{value:null, reason}` — a missing reading is never 0 (硬规则 3b). */
export function measureObservedDimensions(opts: ObservedDimOptions = {}): ObservedDimensions {
  const procRoot = opts.procRoot ?? "/proc";
  const nowMs = opts.nowMs ?? Date.now();
  const roots = opts.roots ?? [];
  let pids: string[] = [];
  try {
    pids = fs.readdirSync(procRoot).filter((n) => /^\d+$/.test(n));
  } catch (e) {
    pids = [];
  }
  const cmdlines = new Map<string, string>();
  for (const pid of pids) {
    const cl = readCmdline(procRoot, pid);
    if (cl !== null) cmdlines.set(pid, cl);
  }
  const workers = [...cmdlines.entries()].filter(([, cl]) => cl.includes("quay-task-worker"));
  // A test worker is recognised by the reporter/worker-file surface rather than by a bare `--test`
  // token: the suite passes `--test-concurrency=`, `--test-isolation=process` and a `.test.mjs` file.
  const testProcs = [...cmdlines.entries()].filter(
    ([, cl]) => /--test(-concurrency|-isolation)?[= ]/.test(cl) || /\.test\.mjs(\s|$)/.test(cl),
  );

  // project: distinct roots owning ≥1 live worker (cwd readlink), else fall back to root-prefix match.
  let projectValue: number | null = null;
  let projectReason: string | null = null;
  if (roots.length === 0) {
    projectReason = "no --root supplied; project dimension not measured";
  } else {
    const hit = new Set<string>();
    const owns = (root: string, p: string): boolean => {
      const r = root.endsWith("/") ? root.slice(0, -1) : root;
      // A worker may run in the main checkout OR in the project's sibling worktree root
      // (`<parent>/<basename>-worktrees/...`), which is the two-layer mode's normal location.
      const wt = path.join(path.dirname(r), `${path.basename(r)}-worktrees`);
      return p === r || p.startsWith(r + "/") || p === wt || p.startsWith(wt + "/");
    };
    for (const [pid, cl] of workers) {
      let cwd: string | null = null;
      try {
        cwd = fs.readlinkSync(path.join(procRoot, pid, "cwd"));
      } catch {
        cwd = null;
      }
      const promptRoot = /Repo root:\s*(\/\S+)/.exec(cl)?.[1] ?? null;
      for (const r of roots) {
        if ((cwd !== null && owns(r, cwd)) || (promptRoot !== null && (promptRoot === r || promptRoot.startsWith(r + "/")))) hit.add(r);
      }
    }
    projectValue = hit.size;
  }

  // subagent: transcripts under <root>/<project>/<session>/subagents/*.jsonl newer than TRANSCRIPT_FRESHNESS_MS.
  let subagentValue: number | null = null;
  let subagentReason: string | null = null;
  const subagentRoot = opts.subagentRoot;
  if (!subagentRoot) {
    subagentReason = "no subagent transcript root supplied; subagent dimension not measured";
  } else {
    let count = 0;
    try {
      for (const proj of fs.readdirSync(subagentRoot)) {
        const projDir = path.join(subagentRoot, proj);
        let sessions: string[] = [];
        try {
          sessions = fs.readdirSync(projDir);
        } catch {
          continue;
        }
        for (const s of sessions) {
          const dir = path.join(projDir, s, "subagents");
          let files: string[] = [];
          try {
            files = fs.readdirSync(dir);
          } catch {
            continue;
          }
          for (const f of files) {
            if (!f.endsWith(".jsonl")) continue;
            try {
              if (nowMs - fs.statSync(path.join(dir, f)).mtimeMs <= TRANSCRIPT_FRESHNESS_MS) count++;
            } catch {
              /* a file that vanished mid-scan contributes nothing */
            }
          }
        }
      }
      subagentValue = count;
    } catch (e) {
      subagentReason = `subagent transcript root unreadable: ${(e as Error).message}`;
    }
  }

  // tool: live SHELL processes descended from a `claude` process. A Claude "Bash" tool invocation IS
  // one shell process, so the shell set is the direct quantity; counting every descendant would
  // count MCP servers and test runners as "tools" (代理量 drift — 硬规则 4b). ⚠️ Approximate: a Read
  // tool call spawns no process and is invisible here; the reading is a lower bound on tool calls.
  const SHELL_COMMS = new Set(["bash", "sh", "dash", "zsh", "fish"]);
  let toolValue: number | null = null;
  const parents = new Map<string, string>();
  const comms = new Map<string, string>();
  for (const pid of pids) {
    const stat = readFileOrNull(path.join(procRoot, pid, "stat"));
    if (stat === null) continue;
    const close = stat.lastIndexOf(")");
    if (close < 0) continue;
    const comm = stat.slice(stat.indexOf("(") + 1, close);
    const rest = stat.slice(close + 2).split(/\s+/);
    if (rest.length >= 2) {
      parents.set(pid, rest[1]);
      comms.set(pid, comm);
    }
  }
  const claudePids = new Set(
    [...cmdlines.entries()].filter(([, cl]) => cl.startsWith("claude ") || /(^|\/)claude(\s|$)/.test(cl)).map(([pid]) => pid),
  );
  if (claudePids.size === 0) {
    toolValue = 0;
  } else {
    let n = 0;
    for (const pid of comms.keys()) {
      if (claudePids.has(pid) || !SHELL_COMMS.has(comms.get(pid) ?? "")) continue;
      let cur = parents.get(pid) ?? "";
      let depth = 0;
      while (cur && depth < 8) {
        if (claudePids.has(cur)) {
          n++;
          break;
        }
        cur = parents.get(cur) ?? "";
        depth++;
      }
    }
    toolValue = n;
  }

  const readings: Record<FleetLayer, ObservedDimension> = {
    project: { value: projectValue, reason: projectReason, source: "live quay-task-worker cwd distinct roots" },
    worker: { value: workers.length, reason: null, source: "live processes whose cmdline names quay-task-worker" },
    subagent: { value: subagentValue, reason: subagentReason, source: `subagents/*.jsonl mtime ≤ ${TRANSCRIPT_FRESHNESS_MS}ms` },
    tool: { value: toolValue, reason: null, source: "live non-test descendants of a claude process (approximate)" },
    test: { value: testProcs.length, reason: null, source: "live `node ... --test` processes" },
  };
  return {
    dims: Object.fromEntries(FLEET_LAYERS.map((l) => [l, readings[l].value ?? 0])) as unknown as FleetDimensions,
    readings,
  };
}

// ── one fleet sample ────────────────────────────────────────────────────────────────────────────

export interface FleetSample {
  tsMs: number;
  iso: string;
  levelIndex: number | null;
  declaredDims: FleetDimensions | null;
  observed: Record<FleetLayer, ObservedDimension>;
  loadavg1: number | null;
  cpuUtilPct: number | null;
  cpuUtilReason: string | null;
  memAvailableMb: number | null;
  memAvailableReason: string | null;
  rssMb: number | null;
  rssReason: string | null;
  psi: PsiBundle;
  /** HOST-wide cumulative `oom_kill` (/proc/vmstat) — the safe-point input on a shared host: a kill
   *  in ANY cgroup means the host reached its memory edge during this level. */
  oomKill: number | null;
  oomReason: string | null;
  /** THIS process's cgroup `memory.events` oom_kill (the fleet's own envelope), reported beside the
   *  host reading. `null` + reason when the cgroup dir is not readable — never 0. */
  oomKillCgroup: number | null;
  oomKillCgroupReason: string | null;
  forkRatePerSec: number | null;
  forkReason: string | null;
}

export interface FleetSampleOptions extends ObservedDimOptions {
  cgroupRoot?: string;
  cgroupRelPath?: string | null;
  /** The PREVIOUS sample's cumulative counters (for the delta readings). */
  prev?: { tsMs: number; cpu: CpuTotals | null; processes: number | null } | null;
  levelIndex?: number | null;
  declaredDims?: FleetDimensions | null;
  nowMs?: number;
}

export interface FleetSampleResult {
  sample: FleetSample;
  counters: { tsMs: number; cpu: CpuTotals | null; processes: number | null };
}

/** Collect ONE fleet sample. Never throws; every unreadable input becomes null + reason. */
export function collectFleetSample(opts: FleetSampleOptions = {}): FleetSampleResult {
  const procRoot = opts.procRoot ?? "/proc";
  const nowMs = opts.nowMs ?? Date.now();
  const statText = readFileOrNull(path.join(procRoot, "stat"));
  const cpu = parseProcStatCpu(statText);
  const processes = parseProcStatProcesses(statText);
  const prev = opts.prev ?? null;
  const dtMs = prev ? nowMs - prev.tsMs : 0;

  const cgroupRoot = opts.cgroupRoot ?? CGROUP_ROOT;
  const rel = opts.cgroupRelPath === undefined ? null : opts.cgroupRelPath;
  const cgDir = rel === null ? null : path.join(cgroupRoot, rel);
  const memEvents = cgDir === null ? null : readFileOrNull(path.join(cgDir, "memory.events"));
  const vmstat = readFileOrNull(path.join(procRoot, "vmstat"));
  const cgOom = parseCgroupMemoryEvents(memEvents);
  const vmOom = parseOomKillVmstat(vmstat);
  // The HOST reading is primary (a shared host is safe only when no cgroup anywhere is OOM-killed);
  // the cgroup reading rides beside it so "our envelope" and "the host" can differ visibly.
  const oomKill = vmOom;
  const oomReason = oomKill === null ? "/proc/vmstat oom_kill unreadable" : null;

  const memAvailable = parseMemAvailableMb(readFileOrNull(path.join(procRoot, "meminfo")));
  const rss = cgDir === null ? null : parseMemoryCurrentMb(readFileOrNull(path.join(cgDir, "memory.current")));
  const observed = measureObservedDimensions({ procRoot, roots: opts.roots, subagentRoot: opts.subagentRoot, nowMs });

  const sample: FleetSample = {
    tsMs: nowMs,
    iso: new Date(nowMs).toISOString(),
    levelIndex: opts.levelIndex ?? null,
    declaredDims: opts.declaredDims ?? null,
    observed: observed.readings,
    loadavg1: parseLoadavg1(readFileOrNull(path.join(procRoot, "loadavg"))),
    cpuUtilPct: prev ? cpuUtilPct(prev.cpu, cpu) : null,
    cpuUtilReason: prev ? (cpuUtilPct(prev.cpu, cpu) === null ? "degenerate CPU window (first sample or unreadable /proc/stat)" : null) : "first sample: no previous CPU counter",
    memAvailableMb: memAvailable,
    memAvailableReason: memAvailable === null ? "/proc/meminfo MemAvailable unreadable" : null,
    rssMb: rss,
    rssReason: rss === null ? `no readable memory.current under ${cgDir ?? "(no cgroup dir)"}` : null,
    psi: readPsiBundle(procRoot),
    oomKill,
    oomReason,
    oomKillCgroup: cgOom,
    oomKillCgroupReason: cgOom === null ? (cgDir === null ? "no cgroup dir resolved" : `no oom_kill in ${path.join(cgDir, "memory.events")}`) : null,
    forkRatePerSec: prev ? ratePerSecond(prev.processes, processes, dtMs) : null,
    forkReason: prev ? (ratePerSecond(prev.processes, processes, dtMs) === null ? "degenerate fork window (unreadable /proc/stat processes)" : null) : "first sample: no previous processes counter",
  };
  return { sample, counters: { tsMs: nowMs, cpu, processes } };
}

// ── level aggregation + safe-point adjudication ────────────────────────────────────────────────

export interface PsiStats {
  avg10: number | null;
  avg60: number | null;
  avg300: number | null;
}

export interface AcceptedRate {
  evaluated: boolean;
  reason: string | null;
  acceptedTasks: number;
  hours: number;
  perHour: number | null;
}

export interface LevelResources {
  cpuUtilPctMean: number | null;
  loadavg1Mean: number | null;
  memAvailableMbMin: number | null;
  rssMbMax: number | null;
  psi: { available: boolean; reason: string | null; cpu: PsiStats | null; memory: PsiStats | null; io: PsiStats | null };
  oomKillDelta: number | null;
  oomReason: string | null;
  oomKillCgroupDelta: number | null;
  oomKillCgroupReason: string | null;
  forkRatePerSecMean: number | null;
  forkReason: string | null;
}

export type SafetyVerdict = "safe" | "unsafe" | "not-evaluated";

export interface LevelReport {
  index: number;
  raisedLayer: FleetLayer | null;
  dims: FleetDimensions;
  warmupMs: number;
  steadyMs: number;
  sampleCount: number;
  spanMs: number;
  steadySpanMs: number;
  /** steadySpanMs + the median sampling gap (the window the samples actually cover). */
  steadyCoverageMs: number;
  evaluated: boolean;
  partial: boolean;
  reason: string | null;
  window: { startMs: number; endMs: number } | null;
  resources: LevelResources;
  provider: ProviderSummary;
  accepted: AcceptedRate;
  /** The fleet's OBSERVED min/max per dimension during this level. Ambient production load is not
   *  controlled by the plan; recording its range is what keeps "held constant" an auditable claim
   *  instead of an assumption (硬规则 4b — observe the direct quantity, not the declared one). */
  observedRange: Record<FleetLayer, { min: number | null; max: number | null; reason: string | null }>;
  safety: { verdict: SafetyVerdict; reasons: string[] };
}

function mean(xs: number[]): number | null {
  return xs.length === 0 ? null : Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(4));
}

/** Why a dimension has no observed value in this window — the FIRST sample's own reason, so the
 *  report repeats the instrument's stated cause instead of inventing one. */
function firstUnmeasuredReason(samples: FleetSample[], layer: FleetLayer): string | null {
  for (const s of samples) {
    const d = s.observed?.[layer];
    if (!d) return "observed dimension absent from sample";
    if (d.value !== null) return null;
    return d.reason ?? `${layer} dimension not measured`;
  }
  return "no steady samples";
}

function psiStats(samples: FleetSample[], resource: "cpu" | "memory" | "io", line: "some" | "full"): PsiStats | null {
  const rows = samples.map((s) => s.psi[resource]?.[line] ?? null).filter((w): w is PsiWindows => w !== null);
  if (rows.length === 0) return null;
  return {
    avg10: mean(rows.map((r) => r.avg10)),
    avg60: mean(rows.map((r) => r.avg60)),
    avg300: mean(rows.map((r) => r.avg300)),
  };
}

/** Aggregate ONE level's samples into its report row. `partial` covers BOTH truncation kinds AC1
 *  names: a steady span shorter than the declared window, and too few samples to mean anything. */
export function aggregateLevel(level: FleetLevelDecl, samples: FleetSample[], accepted: AcceptedRate): LevelReport {
  const sorted = [...samples].sort((a, b) => a.tsMs - b.tsMs);
  const startMs = sorted.length > 0 ? sorted[0].tsMs : 0;
  const endMs = sorted.length > 0 ? sorted[sorted.length - 1].tsMs : 0;
  const spanMs = sorted.length > 1 ? endMs - startMs : 0;
  // The steady window EXCLUDES the declared warmup: only samples after start+warmup count.
  const steadyFrom = startMs + level.warmupMs;
  const steady = sorted.filter((s) => s.tsMs >= steadyFrom);
  const steadySpanMs = steady.length > 1 ? steady[steady.length - 1].tsMs - steady[0].tsMs : 0;
  // ⚠️ The span between the FIRST and LAST sample is one sampling interval SHORTER than the window
  // the runner actually held (the last sample represents the interval after it). Judging the window
  // by the bare span would mark every correctly-held 20-minute level "partial" — a measurement
  // artifact, not a truncated run. The coverage adds the median inter-sample gap back.
  const gaps: number[] = [];
  for (let i = 1; i < steady.length; i++) gaps.push(steady[i].tsMs - steady[i - 1].tsMs);
  gaps.sort((a, b) => a - b);
  const medianGapMs = gaps.length === 0 ? 0 : gaps[Math.floor(gaps.length / 2)];
  const coverageMs = steadySpanMs + medianGapMs;
  const tooFew = steady.length < 2;
  // A window held to its declared length can read a few hundred ms short through timestamp
  // rounding alone; half a percent (6s on a 20-minute window) is the tolerance, NOT a free pass:
  // a truncated run misses by minutes, not by milliseconds.
  const toleranceMs = Math.max(1000, Math.round(level.steadyMs * 0.005));
  const shortSpan = coverageMs + toleranceMs < level.steadyMs;
  const partial = tooFew || shortSpan;
  const reason = tooFew
    ? `partial-sample: ${steady.length} steady sample(s) after warmup`
    : shortSpan
      ? `partial-sample: steady coverage ${Math.round(coverageMs / 1000)}s < declared ${Math.round(level.steadyMs / 1000)}s`
      : null;

  const psiAvailable = steady.some((s) => s.psi.available);
  const psiReason = psiAvailable ? null : (steady[0]?.psi.reason ?? "no steady samples");
  const oomValues = steady.map((s) => s.oomKill).filter((v): v is number => v !== null);
  const oomKillDelta = oomValues.length >= 2 ? oomValues[oomValues.length - 1] - oomValues[0] : null;
  const oomCgroupValues = steady.map((s) => s.oomKillCgroup).filter((v): v is number => v !== null);
  const oomKillCgroupDelta = oomCgroupValues.length >= 2 ? oomCgroupValues[oomCgroupValues.length - 1] - oomCgroupValues[0] : null;
  const forkValues = steady.map((s) => s.forkRatePerSec).filter((v): v is number => v !== null);

  const resources: LevelResources = {
    cpuUtilPctMean: mean(steady.map((s) => s.cpuUtilPct).filter((v): v is number => v !== null)),
    loadavg1Mean: mean(steady.map((s) => s.loadavg1).filter((v): v is number => v !== null)),
    memAvailableMbMin: (() => {
      const vals = steady.map((s) => s.memAvailableMb).filter((v): v is number => v !== null);
      return vals.length === 0 ? null : Math.min(...vals);
    })(),
    rssMbMax: (() => {
      const vals = steady.map((s) => s.rssMb).filter((v): v is number => v !== null);
      return vals.length === 0 ? null : Math.max(...vals);
    })(),
    psi: {
      available: psiAvailable,
      reason: psiReason,
      cpu: psiAvailable ? psiStats(steady, "cpu", "full") : null,
      memory: psiAvailable ? psiStats(steady, "memory", "full") : null,
      io: psiAvailable ? psiStats(steady, "io", "full") : null,
    },
    oomKillDelta,
    oomReason: oomKillDelta === null ? "fewer than 2 readable host oom_kill counters in the steady window" : null,
    oomKillCgroupDelta,
    oomKillCgroupReason: oomKillCgroupDelta === null ? "fewer than 2 readable cgroup oom_kill counters in the steady window" : null,
    forkRatePerSecMean: mean(forkValues),
    forkReason: forkValues.length === 0 ? "no readable fork-rate samples (first-sample delta only)" : null,
  };

  const report: LevelReport = {
    index: level.index,
    raisedLayer: level.raisedLayer,
    dims: level.dims,
    warmupMs: level.warmupMs,
    steadyMs: level.steadyMs,
    sampleCount: steady.length,
    spanMs,
    steadySpanMs,
    steadyCoverageMs: coverageMs,
    evaluated: !partial,
    partial,
    reason,
    window: sorted.length > 0 ? { startMs, endMs } : null,
    resources,
    provider: { evaluated: false, reason: "not attached", requests: 0, rateLimited: 0, rateLimitedPct: null, queueDepthMax: null },
    accepted,
    observedRange: Object.fromEntries(
      FLEET_LAYERS.map((layer) => {
        const vals = steady.map((s) => s.observed?.[layer]?.value).filter((v): v is number => typeof v === "number");
        const reason = firstUnmeasuredReason(steady, layer);
        return [layer, { min: vals.length === 0 ? null : Math.min(...vals), max: vals.length === 0 ? null : Math.max(...vals), reason }];
      }),
    ) as Record<FleetLayer, { min: number | null; max: number | null; reason: string | null }>,
    safety: { verdict: "not-evaluated", reasons: [] },
  };
  report.safety = adjudicateLevel(report);
  return report;
}

/** AC4: a level is `safe` only when every safety input is EVALUATED and inside its limit. Any
 *  not-evaluated input makes the verdict `not-evaluated` — never `safe` (硬规则 3b). */
export function adjudicateLevel(r: LevelReport): { verdict: SafetyVerdict; reasons: string[] } {
  const reasons: string[] = [];
  if (!r.evaluated) reasons.push(r.reason ?? "level not evaluated");
  const unavailable: string[] = [];
  if (!r.resources.psi.available) unavailable.push(`PSI unavailable (${r.resources.psi.reason ?? "unknown"})`);
  if (r.resources.oomKillDelta === null) unavailable.push("OOM counter not evaluated");
  if (!r.provider.evaluated) unavailable.push(`provider counters not evaluated (${r.provider.reason ?? "unknown"})`);
  if (r.accepted.perHour === null) unavailable.push("accepted tasks/h not evaluated (guardrail)");
  if (reasons.length > 0 || unavailable.length > 0) {
    return { verdict: "not-evaluated", reasons: [...reasons, ...unavailable] };
  }
  const breaches: string[] = [];
  for (const res of ["cpu", "memory", "io"] as const) {
    const avg60 = r.resources.psi[res]?.avg60 ?? null;
    if (avg60 === null) breaches.push(`PSI ${res} full avg60 unreadable`);
    else if (avg60 >= SAFE_POINT_LIMITS.psiFullAvg60Pct) breaches.push(`PSI ${res} full avg60=${avg60}% ≥ ${SAFE_POINT_LIMITS.psiFullAvg60Pct}%`);
  }
  if (r.resources.oomKillDelta !== null && r.resources.oomKillDelta > SAFE_POINT_LIMITS.oomKill) {
    breaches.push(`OOM kills=${r.resources.oomKillDelta} (limit ${SAFE_POINT_LIMITS.oomKill})`);
  }
  if (r.provider.rateLimitedPct !== null && r.provider.rateLimitedPct >= SAFE_POINT_LIMITS.providerRateLimitedPct) {
    breaches.push(`provider rate-limited=${r.provider.rateLimitedPct}% ≥ ${SAFE_POINT_LIMITS.providerRateLimitedPct}%`);
  }
  return breaches.length > 0 ? { verdict: "unsafe", reasons: breaches } : { verdict: "safe", reasons: [] };
}

/** The target ref of a project root: the branch the fleet lands on (develop, else master, else main). */
function resolveTargetRef(root: string): string | null {
  for (const b of ["develop", "master", "main"]) {
    try {
      execFileSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `${b}^{commit}`], { stdio: ["ignore", "ignore", "ignore"] });
      return b;
    } catch {
      /* try the next name */
    }
  }
  return null;
}

/** Compute accepted landed tasks/h for a level window from the project roots. The landed set is the
 *  canonical done-flip SUBJECT index (`buildLandingIndex`, defect-latency-pair.ts), windowed by the
 *  done commit's OWN committer time — never by a working-tree or carrier guess. */
export function acceptedRateForWindow(roots: string[], window: { startMs: number; endMs: number }): AcceptedRate {
  if (roots.length === 0) {
    return { evaluated: false, reason: "no --root supplied", acceptedTasks: 0, hours: 0, perHour: null };
  }
  const hours = (window.endMs - window.startMs) / 3_600_000;
  if (!(hours > 0)) return { evaluated: false, reason: "degenerate window", acceptedTasks: 0, hours: 0, perHour: null };
  const ids = new Set<string>();
  let anyEvaluated = false;
  for (const root of roots) {
    const ref = resolveTargetRef(root);
    if (ref === null) continue;
    try {
      const index = buildLandingIndex(root, ref);
      anyEvaluated = true;
      for (const [taskId, commits] of index.done) {
        for (const c of commits) {
          const ms = Date.parse(c.iso);
          if (Number.isFinite(ms) && ms >= window.startMs && ms < window.endMs) {
            ids.add(taskId);
            break;
          }
        }
      }
    } catch {
      /* an unreadable root contributes nothing; if NO root is evaluated the reading stays not-evaluated */
    }
  }
  if (!anyEvaluated) return { evaluated: false, reason: "no readable project root (landing index not evaluated)", acceptedTasks: 0, hours, perHour: null };
  return { evaluated: true, reason: null, acceptedTasks: ids.size, hours: Number(hours.toFixed(4)), perHour: Number((ids.size / hours).toFixed(4)) };
}

// ── the scan report (the artifact both AC3 and AC5 point at) ───────────────────────────────────

export interface LayerCoverage {
  values: number[];
  /** Level indices at which this value was measured with a complete steady window. */
  measuredLevels: number[];
  levelCount: number;
  complete: boolean;
  reason: string | null;
  /** The fleet's OBSERVED range for this dimension across the whole scan. On a shared host the
   *  ambient layer is not controlled by the plan; publishing the observed range is what keeps
   *  "held constant" an auditable claim (硬规则 4b) instead of an assumption. */
  observedMin: number | null;
  observedMax: number | null;
  observedReason: string | null;
}

export interface FleetScanReport {
  schema: string;
  version: number;
  generatedAt: string;
  scanId: string;
  host: { nproc: number; effective_cpu: number; effective_mem_mb: number; cgroup_v2: boolean };
  window: { startMs: number; endMs: number; startIso: string; endIso: string } | null;
  ladder: LadderVerdict;
  levels: LevelReport[];
  layers: Record<FleetLayer, LayerCoverage>;
  saturation: {
    firstSaturationIndex: number | null;
    firstSaturationLayer: FleetLayer | null;
    firstSaturationValue: number | null;
    reasons: string[];
  };
  recommendation: {
    action: "maintain" | "raise";
    recommendedMaxLevel: number | null;
    reasons: string[];
  };
  /** Inputs the instrument could not read — enumerated, never silently zeroed. */
  notEvaluated: string[];
  /** Free-form method notes supplied by the operator (workload mix, what was controlled vs ambient). */
  notes: string[];
}

export interface BuildScanReportOptions {
  roots?: string[];
  providerRecords?: ProviderRecord[] | null;
  nowMs?: number;
  /** Method notes rendered verbatim into the artifact (what was controlled, what was ambient). */
  notes?: string[];
}

/** Assemble the scan artifact from a plan + the samples the runner wrote. Every level is aggregated
 *  on its OWN steady window; provider counters and accepted tasks/h are window-scoped too. */
export function buildScanReport(plan: FleetScanPlan, samples: FleetSample[], opts: BuildScanReportOptions = {}): FleetScanReport {
  const roots = opts.roots ?? [];
  const byLevel = new Map<number | null, FleetSample[]>();
  for (const s of samples) {
    const key = s.levelIndex;
    const list = byLevel.get(key) ?? [];
    list.push(s);
    byLevel.set(key, list);
  }
  const levels: LevelReport[] = [];
  for (const decl of [...plan.levels].sort((a, b) => a.index - b.index)) {
    const levelSamples = byLevel.get(decl.index) ?? [];
    const sorted = [...levelSamples].sort((a, b) => a.tsMs - b.tsMs);
    const window = sorted.length > 0 ? { startMs: sorted[0].tsMs, endMs: sorted[sorted.length - 1].tsMs } : null;
    const accepted = window ? acceptedRateForWindow(roots, window) : { evaluated: false, reason: "no samples for this level", acceptedTasks: 0, hours: 0, perHour: null };
    const report = aggregateLevel(decl, levelSamples, accepted);
    report.provider = summarizeProvider(opts.providerRecords ?? null, window ?? { startMs: 0, endMs: 0 });
    report.safety = adjudicateLevel(report);
    levels.push(report);
  }

  // AC4's guardrail arm: a level whose throughput is BELOW the baseline's is not recommendable,
  // even when its resource readings are inside the limits. Compared only when BOTH are evaluated —
  // an unread throughput stays in notEvaluated instead of becoming an "unchanged" claim.
  const baseline = levels.find((lv) => lv.raisedLayer === null && lv.accepted.perHour !== null) ?? null;
  if (baseline && baseline.accepted.perHour !== null) {
    for (const lv of levels) {
      if (lv.index === baseline.index) continue;
      if (lv.accepted.perHour === null) continue;
      if (lv.accepted.perHour < baseline.accepted.perHour) {
        lv.safety = {
          verdict: "unsafe",
          reasons: [
            ...lv.safety.reasons,
            `guardrail worsened: accepted tasks/h ${lv.accepted.perHour} < baseline ${baseline.accepted.perHour}`,
          ],
        };
      }
    }
  }

  const ladder = validateLadder(plan.levels);
  const layers = Object.fromEntries(
    FLEET_LAYERS.map((layer) => {
      const values: number[] = [];
      const measuredLevels: number[] = [];
      for (const lv of levels) {
        const v = lv.dims[layer];
        if (!values.includes(v)) values.push(v);
        if (lv.evaluated && lv.raisedLayer === layer) measuredLevels.push(lv.index);
      }
      // A level counts for a layer when it is complete AND the layer appears in it; the per-layer
      // count is the number of DISTINCT values whose level had a complete steady window.
      const completeValues = new Set<number>();
      for (const lv of levels) if (lv.evaluated) completeValues.add(lv.dims[layer]);
      const levelCount = completeValues.size;
      const observedVals = samples.map((sm) => sm.observed?.[layer]?.value).filter((v): v is number => typeof v === "number");
      const observedReason = observedVals.length > 0
        ? null
        : (samples.find((sm) => sm.observed?.[layer])?.observed[layer].reason ?? "no observed samples");
      return [
        layer,
        {
          values,
          measuredLevels,
          levelCount,
          complete: levelCount >= MIN_LEVELS_PER_LAYER,
          reason: levelCount >= MIN_LEVELS_PER_LAYER ? null : `only ${levelCount} distinct evaluated value(s); AC2 requires ${MIN_LEVELS_PER_LAYER}`,
          observedMin: observedVals.length === 0 ? null : Math.min(...observedVals),
          observedMax: observedVals.length === 0 ? null : Math.max(...observedVals),
          observedReason,
        },
      ];
    }),
  ) as Record<FleetLayer, LayerCoverage>;

  // Saturation = the first level that BREACHES a limit. Levels that merely could not be evaluated
  // are not saturation (they are in notEvaluated) — "unreadable" is not "saturated" (硬规则 3b).
  const firstUnsafe = levels.find((l) => l.safety.verdict === "unsafe") ?? null;
  const safePrefix: LevelReport[] = [];
  for (const lv of levels) {
    if (lv.safety.verdict !== "safe") break;
    safePrefix.push(lv);
  }
  const recommended = safePrefix.length > 0 ? safePrefix[safePrefix.length - 1].index : null;
  const notEvaluated: string[] = [];
  for (const lv of levels) {
    if (lv.safety.verdict === "not-evaluated") for (const r of lv.safety.reasons) notEvaluated.push(`level ${lv.index}: ${r}`);
  }
  for (const layer of FLEET_LAYERS) if (layers[layer].reason) notEvaluated.push(`layer ${layer}: ${layers[layer].reason}`);

  const first = samples.length > 0 ? Math.min(...samples.map((s) => s.tsMs)) : 0;
  const last = samples.length > 0 ? Math.max(...samples.map((s) => s.tsMs)) : 0;
  const cap = probeEffectiveCapacity();

  return {
    schema: FLEET_SCAN_SCHEMA,
    version: FLEET_SCAN_VERSION,
    generatedAt: new Date(opts.nowMs ?? Date.now()).toISOString(),
    scanId: plan.scanId,
    host: { nproc: cap.nproc, effective_cpu: cap.effective_cpu, effective_mem_mb: cap.effective_mem_mb, cgroup_v2: cap.cgroup_v2 },
    window: samples.length > 0 ? { startMs: first, endMs: last, startIso: new Date(first).toISOString(), endIso: new Date(last).toISOString() } : null,
    ladder,
    levels,
    layers,
    saturation: {
      firstSaturationIndex: firstUnsafe ? firstUnsafe.index : null,
      firstSaturationLayer: firstUnsafe ? firstUnsafe.raisedLayer : null,
      firstSaturationValue: firstUnsafe && firstUnsafe.raisedLayer ? firstUnsafe.dims[firstUnsafe.raisedLayer] : null,
      reasons: firstUnsafe ? firstUnsafe.safety.reasons : [],
    },
    recommendation: {
      action: recommended !== null && recommended > 1 ? "raise" : "maintain",
      recommendedMaxLevel: recommended,
      reasons: recommended === null ? ["no level has a complete, safe steady window"] : [`levels 1..${recommended} are safe; every higher level is unsafe or not evaluated`],
    },
    notEvaluated,
    notes: opts.notes ?? plan.notes ?? [],
  };
}

function fmt(v: number | null, digits = 2): string {
  return v === null ? "—" : String(Number(v.toFixed(digits)));
}

function psiCell(p: PsiStats | null): string {
  return p === null ? "—" : `${fmt(p.avg10)}/${fmt(p.avg60)}/${fmt(p.avg300)}`;
}

/** The markdown artifact. It names every not-evaluated input explicitly so a reader cannot mistake
 *  an unread column for a healthy zero (硬规则 3b), and it links back to the two concurrency tasks
 *  the scan is evidence for (the task's "回链" requirement). */
export function formatScanMarkdown(r: FleetScanReport): string {
  const lines: string[] = [];
  lines.push(`# Fleet concurrency resource scan — ${r.scanId}`);
  lines.push("");
  lines.push(`Generated: ${r.generatedAt}`);
  if (r.window) lines.push(`Window (UTC): ${r.window.startIso} → ${r.window.endIso}`);
  lines.push(`Host: nproc=${r.host.nproc} effective_cpu=${r.host.effective_cpu} effective_mem_mb=${r.host.effective_mem_mb} cgroup_v2=${r.host.cgroup_v2}`);
  lines.push("");
  lines.push("## Ladder validity (one dimension per step — AC2)");
  lines.push("");
  lines.push(`valid=${r.ladder.ok} violations=${r.ladder.violations.length}`);
  for (const v of r.ladder.violations) lines.push(`- level ${v.index} ${v.kind}: ${v.detail}`);
  lines.push("");
  lines.push("## Per-layer coverage");
  lines.push("");
  lines.push("| layer | declared values | observed (min–max) | evaluated levels | complete (≥3) | note |");
  lines.push("|---|---|---|---|---|---|");
  for (const layer of FLEET_LAYERS) {
    const c = r.layers[layer];
    const observed = c.observedMin === null ? `— (${c.observedReason ?? "not measured"})` : `${c.observedMin}–${c.observedMax}`;
    lines.push(`| ${layer} | ${c.values.join(", ") || "—"} | ${observed} | ${c.measuredLevels.join(", ") || "—"} | ${c.complete} | ${c.reason ?? ""} |`);
  }
  lines.push("");
  lines.push("## Per-level readings");
  lines.push("");
  lines.push("PSI cells are full-line avg10/avg60/avg300 (%), one resource per column.");
  lines.push("");
  lines.push("| # | raised | dims p/w/s/t/c | steady | samples | CPU% | RSStotal MB | PSI cpu | PSI mem | PSI io | OOM kills host | OOM kills cgroup | fork/s | provider 429 | accepted tasks/h | verdict |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const lv of r.levels) {
    const d = lv.dims;
    lines.push(
      `| ${lv.index} | ${lv.raisedLayer ?? "baseline"} | ${d.project}/${d.worker}/${d.subagent}/${d.tool}/${d.test} | ${Math.round(lv.steadyCoverageMs / 1000)}s | ${lv.sampleCount} | ${fmt(lv.resources.cpuUtilPctMean)} | ${fmt(lv.resources.rssMbMax, 0)} | ${psiCell(lv.resources.psi.cpu)} | ${psiCell(lv.resources.psi.memory)} | ${psiCell(lv.resources.psi.io)} | ${lv.resources.oomKillDelta ?? "—"} | ${lv.resources.oomKillCgroupDelta ?? "—"} | ${fmt(lv.resources.forkRatePerSecMean, 2)} | ${lv.provider.rateLimitedPct === null ? "—" : fmt(lv.provider.rateLimitedPct, 3) + "%"} | ${fmt(lv.accepted.perHour, 3)} | ${lv.safety.verdict} |`,
    );
  }
  lines.push("");
  lines.push("## Safe point (AC4: PSI full avg60 < 2%, OOM = 0, provider 429 < 1%, guardrail not worsened)");
  lines.push("");
  lines.push(
    `First saturation: ${
      r.saturation.firstSaturationIndex === null
        ? "none reached"
        : r.saturation.firstSaturationLayer === null
          ? `level ${r.saturation.firstSaturationIndex} (baseline/ambient — no layer was raised yet)`
          : `level ${r.saturation.firstSaturationIndex} (${r.saturation.firstSaturationLayer}=${r.saturation.firstSaturationValue})`
    }`,
  );
  for (const reason of r.saturation.reasons) lines.push(`- ${reason}`);
  lines.push(`Recommendation: **${r.recommendation.action}** — recommended max level: ${r.recommendation.recommendedMaxLevel ?? "none"}`);
  for (const reason of r.recommendation.reasons) lines.push(`- ${reason}`);
  lines.push("");
  lines.push("## Not evaluated (never rendered as zero)");
  lines.push("");
  if (r.notEvaluated.length === 0) lines.push("- none");
  for (const n of r.notEvaluated) lines.push(`- ${n}`);
  lines.push("");
  if (r.notes.length > 0) {
    lines.push("## Method notes");
    lines.push("");
    for (const n of r.notes) lines.push(`- ${n}`);
    lines.push("");
  }
  lines.push("## Evidence links");
  lines.push("");
  lines.push("- `tasks/gap-suite-default-oversubscription-assumes-dedicated-host.md` — the default `max_oversubscription=1` shape this scan bounds.");
  lines.push("- `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md` — the fourth concurrency source (self-hosted CI runner) sharing this host.");
  lines.push("");
  return lines.join("\n");
}

// ── the scan runner (live sampling; the only long-running path in this file) ────────────────────

export interface RunScanOptions extends ObservedDimOptions {
  outFile: string;
  intervalMs?: number;
  cgroupRoot?: string;
  cgroupRelPath?: string | null;
  /** Progress sink (stderr by default; injected by tests). */
  log?: (line: string) => void;
  /** Injected clock/sleep for tests; production uses Date.now + setTimeout. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Hold each planned level for warmup+steady, sampling at `intervalMs`, and append one JSON line per
 *  sample to `outFile`. The runner ⛔ never derives anything — it records; `buildScanReport` judges.
 *  A level that overruns its window is still recorded under its own levelIndex (partial), so a
 *  truncated run is visible rather than silently merged. */
export async function runScanPlan(plan: FleetScanPlan, opts: RunScanOptions): Promise<{ samples: number }> {
  const now = opts.now ?? (() => Date.now());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const interval = Math.max(250, opts.intervalMs ?? plan.sampleIntervalMs ?? 5000);
  // Default the cgroup dir to THIS process's own cgroup: RSS and OOM then read the envelope the
  // fleet actually runs inside, instead of a null that renders as "no reading".
  let cgroupRelPath = opts.cgroupRelPath;
  if (cgroupRelPath === undefined) {
    const text = readFileOrNull(PROC_SELF_CGROUP);
    cgroupRelPath = text === null ? null : selfCgroupRelPath(text);
  }
  const log = opts.log ?? ((line: string) => process.stderr.write(line + "\n"));
  fs.mkdirSync(path.dirname(opts.outFile), { recursive: true });
  const out = fs.createWriteStream(opts.outFile, { flags: "a" });
  let prev: { tsMs: number; cpu: CpuTotals | null; processes: number | null } | null = null;
  let written = 0;
  try {
    for (const level of [...plan.levels].sort((a, b) => a.index - b.index)) {
      const holdMs = level.warmupMs + level.steadyMs;
      const startedAt = now();
      const endsAt = startedAt + holdMs;
      log(`level ${level.index} (${level.raisedLayer ?? "baseline"}) held for ${Math.round(holdMs / 1000)}s`);
      while (now() < endsAt) {
        const { sample, counters } = collectFleetSample({
          procRoot: opts.procRoot,
          cgroupRoot: opts.cgroupRoot,
          cgroupRelPath,
          roots: opts.roots,
          subagentRoot: opts.subagentRoot,
          prev,
          levelIndex: level.index,
          declaredDims: level.dims,
          nowMs: now(),
        });
        out.write(JSON.stringify(sample) + "\n");
        written++;
        prev = counters;
        const remaining = endsAt - now();
        await sleep(Math.max(0, Math.min(interval, remaining)));
      }
    }
  } finally {
    await new Promise<void>((resolve) => out.end(resolve));
  }
  return { samples: written };
}

const USAGE = [
  "effective-capacity-probe.ts — cgroup-v2-aware effective capacity probe (read-only)",
  "usage: node --experimental-strip-types plugin/scripts/effective-capacity-probe.ts [--json] [--help]",
  "  (no flag)  report mode: one key=value line per field (effective_cpu, cpu_source, effective_mem_mb,",
  "             mem_source, nproc, cgroup_v2)",
  "  --json     the same six fields as one JSON object",
  "  --help,-h  print this usage and exit 0",
  "",
  "fleet concurrency scan (task gap-fleet-concurrency-resource-scan):",
  "  --sample                       print ONE fleet sample as JSON (dims + resources)",
  "  --scan --plan <file> --out <jsonl> [--interval-ms N] [--root <path>]... [--subagent-root <path>]",
  "                                 hold each planned level for warmup+steady, sampling to <jsonl>",
  "  --analyze --in <jsonl> [--plan <file>] [--json|--md] [--out-json <file>] [--out-md <file>]",
  "                                 aggregate the samples into the scan artifact",
  "  --root <path>                  project root counted for the project dimension / accepted tasks/h",
  "  --provider-records <file>      JSONL provider counters ({ts|tsMs, status, kind, queueDepth})",
  "  --subagent-root <dir>          Claude transcript root (default: ~/.claude/projects)",
  "  --interval-ms N                sampling interval inside a level (default: plan.sampleIntervalMs)",
].join("\n");

/** Read the runner's JSONL samples. Malformed lines are dropped by position (a truncated final line
 *  is normal for a killed run; the reader is not a measuring instrument for its own input). */
export function readScanSamples(file: string): FleetSample[] {
  const text = readFileOrNull(file);
  if (text === null) return [];
  const out: FleetSample[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t === "") continue;
    try {
      const d = JSON.parse(t) as FleetSample;
      if (d && typeof d.tsMs === "number" && d.psi !== undefined && d.observed !== undefined) out.push(d);
    } catch {
      /* a truncated/malformed record contributes nothing */
    }
  }
  return out;
}

function flagValues(argv: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) if (argv[i] === name && i + 1 < argv.length) out.push(argv[i + 1]);
  return out;
}

function flagValueOne(argv: string[], name: string): string | null {
  const all = flagValues(argv, name);
  return all.length > 0 ? all[all.length - 1] : null;
}

/** Reconstruct a minimal plan from the samples themselves (each level's own declaredDims). The
 *  raisedLayer of each rung is recovered from the dimension that changed — the SAME rule
 *  `validateLadder` enforces, so a reconstructed ladder is validated exactly like a declared one. */
export function reconstructPlanFromSamples(samples: FleetSample[], scanId: string): FleetScanPlan {
  const seen = new Map<number, FleetDimensions>();
  for (const s of samples) {
    if (s.levelIndex !== null && s.declaredDims && !seen.has(s.levelIndex)) seen.set(s.levelIndex, s.declaredDims);
  }
  const ordered = [...seen.entries()].sort((a, b) => a[0] - b[0]);
  const levels: FleetLevelDecl[] = ordered.map(([index, dims], i) => {
    let raised: FleetLayer | null = null;
    if (i > 0) {
      const prev = ordered[i - 1][1];
      const diff = FLEET_LAYERS.filter((k) => dims[k] !== prev[k]);
      raised = diff.length === 1 ? diff[0] : null;
    }
    return { index, raisedLayer: raised, dims, warmupMs: 0, steadyMs: MIN_STEADY_MS };
  });
  return { schema: FLEET_SCAN_PLAN_SCHEMA, scanId, sampleIntervalMs: 0, levels };
}

// ── CLI entry ───────────────────────────────────────────────────────────────────────────────────

if (isDirectEntry(import.meta, process.argv[1], "effective-capacity-probe")) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(USAGE + "\n");
    process.exit(0);
  }

  const roots = flagValues(argv, "--root");
  const providerRecordsFile = flagValueOne(argv, "--provider-records");
  const subagentRoot = flagValueOne(argv, "--subagent-root") ?? path.join(os.homedir(), ".claude", "projects");

  if (argv.includes("--sample")) {
    const procSelfCgroupText = readFileOrNull(PROC_SELF_CGROUP);
    const { sample } = collectFleetSample({
      roots,
      subagentRoot,
      cgroupRelPath: procSelfCgroupText === null ? null : selfCgroupRelPath(procSelfCgroupText),
    });
    process.stdout.write(JSON.stringify(sample) + "\n");
    process.exit(0);
  }

  if (argv.includes("--scan")) {
    const planFile = flagValueOne(argv, "--plan");
    const outFile = flagValueOne(argv, "--out");
    if (!planFile || !outFile) {
      process.stderr.write(`effective-capacity-probe: --scan requires --plan <file> and --out <jsonl>\n${USAGE}\n`);
      process.exit(2);
    }
    const planText = readFileOrNull(planFile);
    if (planText === null) {
      process.stderr.write(`effective-capacity-probe: plan not readable: ${planFile}\n`);
      process.exit(2);
    }
    let plan: FleetScanPlan;
    try {
      plan = JSON.parse(planText) as FleetScanPlan;
    } catch (e) {
      process.stderr.write(`effective-capacity-probe: plan is not JSON: ${(e as Error).message}\n`);
      process.exit(2);
    }
    if (!Array.isArray(plan.levels) || plan.levels.length === 0) {
      process.stderr.write("effective-capacity-probe: plan has no levels\n");
      process.exit(2);
    }
    const verdict = validateLadder(plan.levels);
    if (!verdict.ok) {
      // A mixed ladder is REFUSED before sampling: its samples would be un-attributable by
      // construction, and running them would manufacture the appearance of a scan (AC2).
      process.stderr.write(`effective-capacity-probe: ladder rejected — ${verdict.violations.length} violation(s)\n`);
      for (const v of verdict.violations) process.stderr.write(`  level ${v.index} ${v.kind}: ${v.detail}\n`);
      process.exit(2);
    }
    const intervalRaw = flagValueOne(argv, "--interval-ms");
    const intervalMs = intervalRaw === null ? undefined : Number(intervalRaw);
    runScanPlan(plan, { outFile, roots, subagentRoot, intervalMs })
      .then(({ samples }) => {
        process.stdout.write(`fleet-scan: wrote ${samples} sample(s) to ${outFile}\n`);
        process.exit(0);
      })
      .catch((e: Error) => {
        process.stderr.write(`fleet-scan: ${e.message}\n`);
        process.exit(1);
      });
    // the promise keeps the event loop alive until the scan ends
  } else if (argv.includes("--analyze")) {
    const inFile = flagValueOne(argv, "--in");
    if (!inFile) {
      process.stderr.write(`effective-capacity-probe: --analyze requires --in <jsonl>\n${USAGE}\n`);
      process.exit(2);
    }
    const planFile = flagValueOne(argv, "--plan");
    const samples = readScanSamples(inFile);
    let plan: FleetScanPlan;
    if (planFile) {
      const text = readFileOrNull(planFile);
      if (text === null) {
        process.stderr.write(`effective-capacity-probe: plan not readable: ${planFile}\n`);
        process.exit(2);
      }
      plan = JSON.parse(text) as FleetScanPlan;
    } else {
      plan = reconstructPlanFromSamples(samples, path.basename(inFile, ".jsonl"));
    }
    const report = buildScanReport(plan, samples, { roots, providerRecords: readProviderRecords(providerRecordsFile) });
    const json = JSON.stringify(report, null, 2);
    const md = formatScanMarkdown(report);
    const outJson = flagValueOne(argv, "--out-json");
    const outMd = flagValueOne(argv, "--out-md");
    if (outJson) fs.writeFileSync(outJson, json + "\n");
    if (outMd) fs.writeFileSync(outMd, md + "\n");
    // ⛔ fs.writeSync(1, …) — a piped stdout is ASYNC, and process.exit() would truncate a multi-KB
    // report at the pipe buffer boundary (observed: 8192 bytes). The report must reach the consumer
    // whole, so write synchronously before exiting.
    if (argv.includes("--md")) fs.writeSync(1, md + "\n");
    else if (argv.includes("--json") || (!outJson && !outMd)) fs.writeSync(1, json + "\n");
    process.exit(0);
  } else {
    const unknown = argv.filter((a) => a !== "--json");
    if (unknown.length > 0) {
      process.stderr.write(`effective-capacity-probe: unknown argument: ${unknown[0]}\n${USAGE}\n`);
      process.exit(2);
    }
    const report = probeEffectiveCapacity();
    process.stdout.write((argv.includes("--json") ? formatJson(report) : formatReport(report)) + "\n");
    process.exit(0);
  }
}

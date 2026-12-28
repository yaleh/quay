#!/usr/bin/env node
// shell-exec-bench.ts — bash vs dash vs direct exec, MEASURED at the real high-frequency call
// sites, with a per-call-site decision and NO global replacement.
//
// ── The question it makes askable ─────────────────────────────────────────────────────────────────
// 「我们那些高频 shell 调用点，各自应该跑在 bash、dash 还是直接 exec 上 —— 证据是什么？」
// A GLOBAL answer ("switch everything to dash / drop the shell everywhere") is the failure mode this
// instrument exists to prevent: it is not measurable as one number, and a wrong global switch changes
// quoting/pipefail/signal semantics at dozens of call sites at once. So the unit of decision is ONE
// call site, and the artifact's schema makes a global recommendation UNREPRESENTABLE
// (`globalReplacementCount` must be 0; `validateArtifact` rejects any `scope: "global"`).
//
// ── Selection: from the EXEC-PROFILE, not hand-picked ────────────────────────────────────────────
// The Plan says "从 EXEC-PROFILE 选累计 shell wall time 前 10 个调用点". This script READS that
// profile (docs/analysis/execution-throughput-profile-72h.json: window + carrier paths) and ranks
// the per-invocation carrier records inside the SAME frozen 72h UTC window:
//   · fan-in-step-trace.jsonl — the profile's `shell` / `scoped-test` stages (subprocess steps)
//   · checker-cost.jsonl      — the profile's `tool` stage (gate/checker command invocations)
// In-process steps (delta-shadow, dark-axis, ff — they write a step-end record but spawn nothing)
// are excluded: a step name is not a shell call site. Sites whose real workload cannot be sampled
// ≥100× per form inside a bounded budget are recorded as `excluded` WITH a semantic probe rather
// than silently dropped (see `selectSites`).
//
// ── The three forms (exactly what is compared) ───────────────────────────────────────────────────
// For one frozen argv:
//   bash   : spawn("bash", ["-c", <argv quoted exactly>])
//   dash   : spawn("dash", ["-c", <argv quoted exactly>])
//   direct : spawn(argv[0], argv.slice(1))            — no shell layer at all
// `direct` is only defined when the argv carries no shell syntax; a site that needs a pipeline /
// redirect / glob says so in `directEligible: false` and that form is NOT-EVALUATED (⛔ never
// imputed from the other two).
//
// ── The workload-bounding caveat (read before reading a P95) ─────────────────────────────────────
// A call site's production child can take minutes (doc-check 26.9s mean, scoped-gate 33.8s), which
// makes 100 samples impossible. Those fixtures are bounded (`--help` / `--post` with no baseline /
// a tiny real fixture repo), and what they isolate is the SHELL LAYER — shell start + parse + fork +
// exec + quoting — which does NOT depend on how long the child then runs. That is the quantity the
// bash/dash/direct decision turns on. To stop a bounded fixture from manufacturing a candidate, the
// decision ALSO requires the measured delta to be ≥15% of the site's REAL production mean
// (`productionWeightedImprovement`, from the profile's own cumulativeMs/n); a 2ms shell saving on a
// 886ms command is 0.2% and is a maintain, however large it looks against a 31ms `--help` child.
//
// ── Semantics before speed ──────────────────────────────────────────────────────────────────────
// Every invocation's `{exit, signal, stdout, stderr}` is hashed. A form whose hash differs from the
// baseline's (or whose own output is unstable) is INELIGIBLE — e.g. `dash` refuses bashisms, and
// wrapping a command in a second shell turns a signal death (`SIGTERM`, exit=null) into exit 143.
// Speed never overrides a hash mismatch.
//
// ── Statistical rule (AC4) ──────────────────────────────────────────────────────────────────────
// candidate ⇔ P95 improvement ≥ 15% vs the CURRENT form ∧ paired bootstrap 95% CI lower bound > 0
// ∧ production-weighted improvement ≥ 15%. Otherwise the site is `maintain` — per site, never
// aggregated into a portfolio decision.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/shell-exec-bench.ts [--run] [--root <dir>]
//   node --experimental-strip-types plugin/scripts/shell-exec-bench.ts --select [--json]
//   node --experimental-strip-types plugin/scripts/shell-exec-bench.ts --check [--artifact <path>]
//   options: --warmup <n> (default 10) --measure <n> (default 100) --sites id,id --out <path>
//
// Exit codes: 0 = ran/selected/checked clean; 1 = --check found a defect in the artifact;
//             2 = usage error; 3 = the profile or its carriers are unreadable (NOT-EVALUATED — the
//             selection cannot be derived, and this script will not invent one).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { repoRoot } from "./repo-root.ts";
// 单一解析器（硬规则 5b）：⛔ 不在这里手写 token 循环 —— 家族级棘轮
// （plugin/test/gate-script-base-adoption.test.mjs）会红。
import { parseArgs as baseParseArgs, seededRng, isDirectEntry, readFileOrNull } from "./gate-script-base.ts";
import { quantile, percentileOrNull, NOT_EVALUATED, type MaybeNum } from "./dist-stats.ts";

export { NOT_EVALUATED, type MaybeNum };

export const SCHEMA = "quay.shell-exec-bench";
export const VERSION = 1;
export const FORMS = ["bash", "dash", "direct"] as const;
export type Form = (typeof FORMS)[number];
export const DEFAULT_WARMUP = 10;
export const DEFAULT_MEASURE = 100;
const RESOURCE_ITERS = 5;
const PROFILE_REL = path.posix.join("docs", "analysis", "execution-throughput-profile-72h.json");
const ARTIFACT_REL = path.posix.join("docs", "analysis", "shell-exec-bench.json");
const NODE = process.execPath;

/** Fan-in steps that write a step-end record but spawn NO subprocess — a step name is not a site. */
export const IN_PROCESS_STEPS = new Set(["delta-shadow", "dark-axis", "ff", "rerun", "baseline-red",
  "suite-start", "suite-end", "suite-skip", "suite-mirror", "suite-incomplete", "suite-rerun-green",
  "suite-recovery", "suite-recovery-blocked", "develop-red-set", "acquire-fan-in-lock",
  "verification-round-record", "slice-readings-post-fail-open"]);

// ── quoting ──────────────────────────────────────────────────────────────────────────────────────
/** POSIX single-quote escaping: the ONE quoting function used by every form. Exported so the
 *  quoting-correctness test asserts the same function the measurement uses (not a copy). */
export function shellQuote(s: string): string {
  if (s === "") return "''";
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

/** Quote an argv into ONE shell command string. */
export function buildShellCommand(argv: readonly string[]): string {
  if (argv.length === 0) throw new Error("buildShellCommand: empty argv");
  return argv.map(shellQuote).join(" ");
}

export interface Invocation {
  file: string;
  args: string[];
}

/** Resolve one form to the concrete spawn target. `direct` is argv[0] + argv[1..]. */
export function resolveInvocation(form: Form, argv: readonly string[]): Invocation {
  if (argv.length === 0) throw new Error("resolveInvocation: empty argv");
  if (form === "direct") return { file: argv[0], args: argv.slice(1) };
  if (form === "bash" || form === "dash") return { file: form, args: ["-c", buildShellCommand(argv)] };
  throw new Error(`resolveInvocation: unknown form ${String(form)}`);
}

// ── measurement ────────────────────────────────────────────────────────────────────────────────
export interface RunOpts {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  stdin?: string;
}

export interface Sample {
  ms: number;
  exit: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  error: string | null;
  timedOut: boolean;
}

/** One child invocation, wall-timed with a monotonic clock. */
export function runInvocation(inv: Invocation, opts: RunOpts): Sample {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(inv.file, inv.args, {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    encoding: "utf8",
    input: opts.stdin,
    timeout: opts.timeoutMs ?? 120_000,
    killSignal: "SIGKILL",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const err = r.error as NodeJS.ErrnoException | undefined;
  return {
    ms,
    exit: r.status,
    signal: r.signal ?? null,
    stdout: typeof r.stdout === "string" ? r.stdout : "",
    stderr: typeof r.stderr === "string" ? r.stderr : "",
    error: err ? (err.code ?? err.message) : null,
    timedOut: err?.code === "ETIMEDOUT" || (r.signal === "SIGKILL" && r.status === null),
  };
}

/** Run a RAW shell command string under bash or dash (no direct form: a command string IS shell
 *  syntax). Used by the pipefail-difference test; bench sites use `resolveInvocation`. */
export function runShellCommand(form: "bash" | "dash", command: string, opts: RunOpts): Sample {
  return runInvocation({ file: form, args: ["-c", command] }, opts);
}

// ── semantic key ───────────────────────────────────────────────────────────────────────────────
/** Scrubbing applied before hashing. ONLY a process identifier is removed: it necessarily differs
 *  between two runs of the SAME command and is not a semantic property (Node's
 *  `(node:<pid>) [MODULE_TYPELESS_PACKAGE_JSON]` warning tag is the one instance seen here).
 *  ⛔ Nothing else is normalized — timestamps, counts, words and paths stay byte-exact, because a
 *  hash that ignores real output differences would certify a form switch that changed behaviour. */
export function normalizeOutput(text: string): string {
  return text.replace(/\(node:\d+\)/g, "(node:PID)");
}

/** sha256 over exit, signal, stdout, stderr — the identity a form must preserve. */
export function semanticKey(s: Pick<Sample, "exit" | "signal" | "stdout" | "stderr">): string {
  const payload = JSON.stringify([s.exit, s.signal, normalizeOutput(s.stdout), normalizeOutput(s.stderr)]);
  return createHash("sha256").update(payload).digest("hex");
}

export interface FormSemantics {
  /** distinct semantic keys observed (in first-seen order) */
  hashes: string[];
  /** true when every invocation of this form produced the SAME hash */
  stable: boolean;
  /** the key when stable, else null (⛔ never pick one of several) */
  hash: string | null;
  exit: number | null;
  signal: string | null;
}

export function formSemantics(samples: readonly Sample[]): FormSemantics {
  const seen: string[] = [];
  for (const s of samples) {
    const k = semanticKey(s);
    if (!seen.includes(k)) seen.push(k);
  }
  const stable = seen.length === 1;
  const first = samples[0];
  return { hashes: seen, stable, hash: stable ? seen[0] : null, exit: first ? first.exit : null, signal: first ? first.signal : null };
}

// ── statistics (percentile = dist-stats.ts, the repo's single source) ───────────────────────────
export interface WallSummary {
  n: number;
  p50: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
  mean: number | null;
}

export function summarizeWall(samples: readonly number[]): WallSummary {
  if (samples.length === 0) return { n: 0, p50: null, p95: null, min: null, max: null, mean: null };
  const min = Math.min(...samples), max = Math.max(...samples);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return { n: samples.length, p50: quantile(samples, 0.5), p95: quantile(samples, 0.95), min, max, mean };
}

/** `mulberry32` — 本文件历史上的名字，指向**唯一实现**（gate-script-base.ts 的 `seededRng`）。
 *  This was the FOURTH byte-identical copy (increment literal included) of the canonical PRNG; the
 *  three-copy consolidation missed it because the copy sat right beside the `gate-script-base.ts`
 *  import it could have used. .quay/routine-findings.jsonl finding
 *  `dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded`, routine `architecture-analysis`.
 *  The name is KEPT (not renamed) so a seed recorded in an artifact keeps reproducing the same
 *  draws for every reader — the reproducibility primitive's whole point. The identity is asserted,
 *  not assumed: plugin/test/seeded-rng-single-source.test.mjs checks `mulberry32 === seededRng`. */
export { seededRng as mulberry32 };

export interface BootstrapResult {
  /** observed P95(baseline) − P95(candidate), in ms; > 0 means the candidate is faster */
  observedDiffMs: number;
  ciLowerMs: number;
  ciUpperMs: number;
  iterations: number;
  seed: number;
  confidence: number;
}

/** Paired bootstrap over P95 of the difference. Requires equal-length samples (interleaved run). */
export function pairedBootstrapP95Diff(
  baseline: readonly number[],
  candidate: readonly number[],
  opts: { iterations?: number; seed?: number; confidence?: number } = {},
): BootstrapResult | null {
  const iterations = opts.iterations ?? 2000;
  const seed = opts.seed ?? 20261211;
  const confidence = opts.confidence ?? 0.95;
  if (baseline.length === 0 || candidate.length === 0) return null;
  const n = Math.min(baseline.length, candidate.length);
  const b = baseline.slice(0, n), c = candidate.slice(0, n);
  const observedDiffMs = (quantile(b, 0.95) as number) - (quantile(c, 0.95) as number);
  const rnd = seededRng(seed);
  const diffs: number[] = [];
  const rb: number[] = new Array(n);
  const rc: number[] = new Array(n);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < n; i++) {
      const j = Math.floor(rnd() * n);
      rb[i] = b[j];
      rc[i] = c[j];
    }
    diffs.push((quantile(rb, 0.95) as number) - (quantile(rc, 0.95) as number));
  }
  const alpha = (1 - confidence) / 2;
  return {
    observedDiffMs,
    ciLowerMs: quantile(diffs, alpha) as number,
    ciUpperMs: quantile(diffs, 1 - alpha) as number,
    iterations, seed, confidence,
  };
}

// ── resources (CPU / max RSS) ───────────────────────────────────────────────────────────────────
export interface ResourceReading {
  userMs: MaybeNum;
  sysMs: MaybeNum;
  maxRssKb: MaybeNum;
  n: number;
  source: string;
  reason?: string;
}

function timeBinary(): { file: string; reason?: string } {
  for (const f of ["/usr/bin/time", "/bin/time"]) {
    try {
      if (fs.statSync(f).isFile()) return { file: f };
    } catch { /* try next */ }
  }
  return { file: "", reason: "no-gnu-time: neither /usr/bin/time nor /bin/time exists — CPU/RSS NOT-EVALUATED (⛔ not 0)" };
}

function medianOf(xs: readonly number[]): number | null {
  return xs.length ? (quantile(xs, 0.5) as number) : null;
}

/** CPU user/sys and peak RSS of the CHILD, via GNU time (a separate pass so the profiler never
 *  contaminates the wall-time samples). Absent GNU time ⇒ every field NOT-EVALUATED. */
export function measureResources(inv: Invocation, opts: RunOpts & { iterations?: number }): ResourceReading {
  const tb = timeBinary();
  const iters = opts.iterations ?? RESOURCE_ITERS;
  if (!tb.file) return { userMs: NOT_EVALUATED, sysMs: NOT_EVALUATED, maxRssKb: NOT_EVALUATED, n: 0, source: "gnu-time", reason: tb.reason };
  const users: number[] = [], sys: number[] = [], rss: number[] = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shell-bench-time-"));
  try {
    for (let i = 0; i < iters; i++) {
      const out = path.join(tmpDir, `r${i}.txt`);
      const r = spawnSync(tb.file, ["-f", "%U %S %M", "-o", out, inv.file, ...inv.args], {
        cwd: opts.cwd, env: opts.env ?? process.env, encoding: "utf8",
        timeout: opts.timeoutMs ?? 120_000, stdio: ["ignore", "ignore", "ignore"],
      });
      // GNU time exits with the CHILD's code and, for a non-zero child, prefixes a
      // "Command exited with non-zero status N" line — so the FORMAT line is the last one that
      // matches the numeric shape. Anything else is a non-reading (⛔ not a 0).
      let line = "";
      try { line = fs.readFileSync(out, "utf8"); } catch { /* no reading */ }
      const numeric = line.split("\n").map((l) => l.trim()).filter((l) => /^\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+$/.test(l));
      if (numeric.length === 0) continue;
      const parts = numeric[numeric.length - 1].split(/\s+/).map(Number);
      users.push(parts[0] * 1000);
      sys.push(parts[1] * 1000);
      rss.push(parts[2]);
      void r;
    }
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  if (users.length === 0) return { userMs: NOT_EVALUATED, sysMs: NOT_EVALUATED, maxRssKb: NOT_EVALUATED, n: 0, source: "gnu-time", reason: "gnu-time produced no parsable reading" };
  return {
    userMs: medianOf(users) as number, sysMs: medianOf(sys) as number, maxRssKb: medianOf(rss) as number,
    n: users.length, source: "gnu-time",
  };
}

// ── host readings ──────────────────────────────────────────────────────────────────────────────
// `readFileOrNull` is IMPORTED from gate-script-base, never re-implemented: this file carried a
// byte-identical private `readTextFile` (semantic-dedup-scan, finding
// `readtext-three-copies-of-readfileornull` — the same body as codebuddy-stage1-selfcheck /
// host-parity-check / host-doctor's `readText`, all four already importing gate-script-base).
function firstLine(s: string | null): string | null {
  if (s === null) return null;
  const l = s.split("\n")[0].trim();
  return l === "" ? null : l;
}

function psi(resource: string): string | null {
  const t = readFileOrNull(`/proc/pressure/${resource}`);
  if (t === null) return null;
  const m = t.match(/some\s+avg10=([0-9.]+)/);
  return m ? m[1] : null;
}

/** Host identity + the load/PSI readings AC2 requires. Missing ⇒ null (NOT-EVALUATED downstream). */
export function hostReadings(now = new Date()): Record<string, unknown> {
  const cpuinfo = readFileOrNull("/proc/cpuinfo");
  const model = cpuinfo ? (cpuinfo.match(/^model name\s*:\s*(.+)$/m)?.[1]?.trim() ?? null) : null;
  const governor = readFileOrNull("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor");
  const shLink = (() => { try { return fs.realpathSync("/bin/sh"); } catch { return null; } })();
  const memo = readFileOrNull("/proc/meminfo");
  const memKb = memo ? Number(memo.match(/^MemTotal:\s+(\d+)\s+kB$/m)?.[1] ?? NaN) : NaN;
  return {
    capturedAt: now.toISOString(),
    platform: process.platform,
    arch: process.arch,
    kernel: os.release(),
    nodeVersion: process.version,
    nodeExecPath: process.execPath,
    nproc: os.availableParallelism(),
    cpuModel: model,
    memTotalKb: Number.isFinite(memKb) ? memKb : null,
    cpuGovernor: firstLine(governor),
    cpuGovernorSource: "/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor",
    // An absent cpufreq file (VMs commonly have none) is NOT-EVALUATED, never "unknown governor":
    // the field stays null and this sentence says which reading was attempted.
    cpuGovernorNote: firstLine(governor) === null
      ? "NOT-EVALUATED: the scaling_governor file does not exist on this host (no cpufreq driver exposed); no governor reading was taken"
      : null,
    bashVersion: firstLine(spawnSync("bash", ["--version"], { encoding: "utf8" }).stdout),
    dashVersion: firstLine(spawnSync("dash", ["-c", "echo $0"], { encoding: "utf8" }).stdout)
      ?? firstLine(spawnSync("dpkg-query", ["-W", "-f=${Version}", "dash"], { encoding: "utf8" }).stdout),
    binSh: shLink,
    loadavg1: os.loadavg()[0],
    loadavg5: os.loadavg()[1],
    loadavg15: os.loadavg()[2],
    psi: { cpu10: psi("cpu"), io10: psi("io"), memory10: psi("memory") },
  };
}

// ── the call-site registry ─────────────────────────────────────────────────────────────────────
// Each entry names the REAL production spawn site (file:line) and freezes its argv. `currentForm`
// is what production does TODAY: "direct" for the fan-in `mechSh(argv)` steps, "dash" for anything
// that goes through `runAcceptance`/`spawnSync(shell:true)` — Node's `shell:true` is /bin/sh, which
// on this host is dash, NOT bash.
export interface SiteContext {
  root: string;
  repo: string;
  head: string;
  scriptsDir: string;
}

export interface SiteDef {
  /** matches the carrier's step / checker `name` — that is how ranking finds it */
  id: string;
  carrier: "fan-in-step-trace" | "checker-cost";
  stage: "shell" | "scoped-test" | "tool";
  currentForm: Form;
  productionSource: string;
  /** frozen argv; `directEligible:false` means it carries shell syntax */
  argv: (c: SiteContext) => string[];
  directEligible: boolean;
  workload: string;
  note: string;
}

export const SITES: readonly SiteDef[] = [
  {
    id: "ready-pool-check", carrier: "checker-cost", stage: "tool", currentForm: "dash",
    productionSource: "packages/quay/src/core/acceptance-runner.ts:294 (shell:true ⇒ /bin/sh = dash); argv produced by plugin/scripts/promotion-driver.ts:191",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "ready-pool-check.ts"), "--help"],
    directEligible: true,
    workload: "bounded:entry-only (--help)",
    note: "Module-load-bound child (~0.3s); the production invocation adds pool analysis (~886ms mean). Real argv shape --root/--json dropped so the sample is bounded — the shell-layer delta is independent of the child's own runtime.",
  },
  {
    id: "merge-develop", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-fan-in.ts:3848",
    argv: (c) => ["git", "-C", c.repo, "merge", "--no-edit", "develop"],
    directEligible: true,
    workload: "full (fixture repo: already-up-to-date after the first merge)",
    note: "Real git merge on a real fixture repository; after warmup the branch is already up to date, so the measured work is git's startup + ref walk.",
  },
  {
    id: "slice-readings-post", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-driver.ts:5512 (kernelSiblingArgv('slice-readings.ts', …)); post phase shares the argv",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "slice-readings.ts"), "--post", "--task-id", "bench-fixture", "--root", c.repo, "--head", c.head],
    directEligible: true,
    workload: "full on fixture repo (exits 3 = no recorded baseline, deterministic)",
    note: "No baseline file exists for the fixture task, so the tool takes its documented exit-3 path; output and exit code are deterministic.",
  },
  {
    id: "typecheck", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-fan-in.ts:3982",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "fan-in-ts-typecheck-gate.ts"), "--task", "bench-fixture", "--worktree", c.repo, "--merge-target", "develop"],
    directEligible: true,
    workload: "full on fixture repo (fails closed: task not found)",
    note: "Deterministic not-evaluable path; the fixture repo has no task by this id, so the gate names that and exits 2.",
  },
  {
    id: "ac-precheck", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-fan-in.ts:4130 (ac-gate argv + --task/--worktree/--json)",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "fan-in-ac-completion-gate.ts"), "--task", "bench-fixture", "--worktree", c.repo, "--json"],
    directEligible: true,
    workload: "full on fixture repo (fails closed: task not found)",
    note: "Pre-suite AC count with structured verdict; same script as ac-gate, JSON mode.",
  },
  {
    id: "ac-gate", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-fan-in.ts:4670",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "fan-in-ac-completion-gate.ts"), "--task", "bench-fixture", "--worktree", c.repo],
    directEligible: true,
    workload: "full on fixture repo (fails closed: task not found)",
    note: "Flip gate; same script/argv shape as ac-precheck without --json.",
  },
  {
    id: "anti-drift", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-fan-in.ts:3866",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "anti-drift-touches-check.ts"), "--task", "bench-fixture", "--worktree", c.repo, "--merge-target", "develop"],
    directEligible: true,
    workload: "full on fixture repo (fails closed: task not found)",
    note: "Pre-merge Touches check.",
  },
  {
    id: "anti-drift-land", carrier: "fan-in-step-trace", stage: "shell", currentForm: "direct",
    productionSource: "plugin/scripts/worker-fan-in.ts:4668",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "anti-drift-touches-check.ts"), "--task", "bench-fixture", "--worktree", c.repo, "--merge-target", "develop"],
    directEligible: true,
    workload: "full on fixture repo (fails closed: task not found)",
    note: "Post-merge re-run of the same gate (idempotent second pass).",
  },
  {
    id: "instrument-failure-check", carrier: "checker-cost", stage: "tool", currentForm: "dash",
    productionSource: "orchestration/manager-loop-tick.md:1075 (run through a gate command ⇒ shell:true ⇒ /bin/sh = dash)",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "instrument-failure-check.ts"), "--gate"],
    directEligible: true,
    workload: "full (read-only scan of the real tree)",
    note: "Manager-layer instrument; read-only, deterministic at a fixed tree.",
  },
  {
    id: "threshold-scope-check", carrier: "checker-cost", stage: "tool", currentForm: "dash",
    productionSource: "scripts/test.sh static-check family (run as a gate command ⇒ shell:true ⇒ /bin/sh = dash)",
    argv: (c) => [NODE, "--experimental-strip-types", path.join(c.scriptsDir, "threshold-scope-check.ts"), "--root", c.repo],
    directEligible: true,
    workload: "full on fixture repo (read-only scan)",
    note: "Documented invocation (`--root <dir>`); read-only and deterministic on a fixed tree.",
  },
];

/** Sites the ranking names but that cannot be sampled 100× per form: recorded, never dropped. */
export interface ExcludedSite {
  id: string;
  reason: string;
  semanticProbe: Record<string, unknown>;
}

// ── selection (derived from the EXEC-PROFILE carriers) ────────────────────────────────────────
export interface ProfileWindow { start: string; end: string; hours: number; timezone: string }
export interface RankedEntry {
  id: string;
  carrier: "fan-in-step-trace" | "checker-cost";
  stage: string;
  n: number;
  cumulativeMs: number;
  meanMs: number;
  inProcess: boolean;
  registry: boolean;
  timable: boolean;
  reason: string | null;
}

export interface Selection {
  window: ProfileWindow;
  profilePath: string;
  ranked: RankedEntry[];
  measured: string[];
  excluded: ExcludedSite[];
}

export interface ProfileRead {
  window: ProfileWindow;
  sources: Record<string, string>;
}

/** Read the frozen window + carrier paths from the EXEC-PROFILE artifact (project `quay`). */
export function readProfile(root: string): { ok: true; profile: ProfileRead } | { ok: false; reason: string } {
  const p = path.join(root, PROFILE_REL);
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e) {
    return { ok: false, reason: `profile unreadable: ${p} (${(e as Error).message})` };
  }
  const w = parsed?.window;
  if (!w || typeof w.start !== "string" || typeof w.end !== "string") {
    return { ok: false, reason: `profile has no window.start/end: ${p}` };
  }
  const quay = Array.isArray(parsed.projects) ? parsed.projects.find((x: any) => x?.id === "quay") : null;
  if (!quay || !Array.isArray(quay.sources)) {
    return { ok: false, reason: `profile has no projects[id=quay].sources: ${p}` };
  }
  const sources: Record<string, string> = {};
  for (const s of quay.sources) {
    if (s && typeof s.type === "string" && typeof s.path === "string") sources[s.type] = s.path;
  }
  return { ok: true, profile: { window: { start: w.start, end: w.end, hours: w.hours, timezone: w.timezone }, sources } };
}

function readJsonl(p: string): any[] | null {
  let text: string;
  try { text = fs.readFileSync(p, "utf8"); } catch { return null; }
  const out: any[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try { out.push(JSON.parse(line)); } catch { /* malformed line skipped; counted elsewhere */ }
  }
  return out;
}

/** Rank call sites by cumulative wall time inside the profile's frozen window. */
export function rankCallSites(profile: ProfileRead): { ok: true; ranked: RankedEntry[] } | { ok: false; reason: string } {
  const start = Date.parse(profile.window.start), end = Date.parse(profile.window.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { ok: false, reason: "profile window is not parseable" };
  const inWindow = (ts: unknown): boolean => {
    const t = Date.parse(String(ts ?? ""));
    return Number.isFinite(t) && t >= start && t <= end;
  };
  const byId = new Map<string, { carrier: "fan-in-step-trace" | "checker-cost"; stage: string; n: number; ms: number }>();
  const bump = (id: string, carrier: "fan-in-step-trace" | "checker-cost", stage: string, ms: number): void => {
    const cur = byId.get(id) ?? { carrier, stage, n: 0, ms: 0 };
    cur.n += 1;
    cur.ms += Number.isFinite(ms) ? ms : 0;
    byId.set(id, cur);
  };
  let traceRead = false, costRead = false;

  const tracePath = profile.sources["fan-in-step-trace"];
  if (tracePath) {
    const recs = readJsonl(tracePath);
    if (recs === null) return { ok: false, reason: `fan-in-step-trace carrier unreadable: ${tracePath}` };
    traceRead = true;
    for (const r of recs) {
      if (!r || r.event !== "step-end" || typeof r.step !== "string") continue;
      if (typeof r.durationMs !== "number" || !inWindow(r.ts)) continue;
      bump(r.step, "fan-in-step-trace", stageOfStep(r.step), r.durationMs);
    }
  }
  const costPath = profile.sources["checker-cost"];
  if (costPath) {
    const recs = readJsonl(costPath);
    if (recs === null) return { ok: false, reason: `checker-cost carrier unreadable: ${costPath}` };
    costRead = true;
    for (const r of recs) {
      if (!r || typeof r.name !== "string" || typeof r.ms !== "number" || !inWindow(r.at)) continue;
      bump(r.name, "checker-cost", "tool", r.ms);
    }
  }
  if (!traceRead && !costRead) return { ok: false, reason: "profile sources name no readable per-invocation carrier" };

  const registryIds = new Set(SITES.map((s) => s.id));
  // Only the profile's subprocess stages are call sites here: `shell`, `scoped-test` and `tool`.
  // The `suite` stage is a test run (its own stage in the profile) and `land` is in-process.
  const CALL_SITE_STAGES = new Set(["shell", "scoped-test", "tool"]);
  const ranked: RankedEntry[] = [...byId.entries()]
    .map(([id, v]) => {
      const inProcess = IN_PROCESS_STEPS.has(id);
      const unbounded = EXCLUDED_FOR_WORKLOAD.get(id);
      const registry = registryIds.has(id);
      const reason = inProcess ? "in-process: writes a step record but spawns no subprocess"
        : unbounded ?? (!registry ? "no registry entry (call site not frozen as a fixture)" : null);
      return {
        id, carrier: v.carrier, stage: v.stage, n: v.n, cumulativeMs: Math.round(v.ms),
        meanMs: v.n > 0 ? Number((v.ms / v.n).toFixed(3)) : 0,
        inProcess, registry, timable: !inProcess && registry && !unbounded, reason,
      };
    })
    .filter((e) => CALL_SITE_STAGES.has(e.stage))
    .filter((e) => !e.id.includes(":")) // gate:<family>:<id> pseudo-names are per-task commands, not call sites
    .sort((a, b) => b.cumulativeMs - a.cumulativeMs || a.id.localeCompare(b.id));
  return { ok: true, ranked };
}

function stageOfStep(step: string): string {
  if (step === "scoped-gate") return "scoped-test";
  if (step === "ff" || step === "land") return "land";
  // The rerun / baseline-red records are TEST-RUN steps (a suite run again for baseline or retry),
  // not the shell layer this bench measures — the profile parks them in separate stages too.
  if (step.startsWith("suite") || step.startsWith("baseline-red") || step === "rerun") return "suite";
  return "shell";
}

/** Sites the ranking puts in the top-N but whose 100× sampling is impossible — the exclusion is a
 *  READING (with its semantic probe), never a silent drop. */
const EXCLUDED_FOR_WORKLOAD = new Map<string, string>([
  ["scoped-gate", "unbounded-workload: the real argv is `bash <worktree>/scripts/test.sh --for-task <task> --allow-thin`; mean 33.8s ⇒ 3 forms × 110 invocations ≈ 3 hours"],
  ["doc-check", "unbounded-workload: `bash <worktree>/scripts/test.sh --static-checks-doc`; mean 26.9s ⇒ 3 forms × 110 invocations ≈ 2.5 hours"],
  // build-dist is not measurable as a shell-layer fixture at all: build-dist.mjs imports esbuild at
  // MODULE LOAD and serializes on the shared esbuild flock (/run/user/<uid>/quay-esbuild-*.lock),
  // so even `--help` waits for whatever suite/build currently holds the lock. Sampling it 110×
  // would measure lock contention under the concurrent-loop load, not the shell layer.
  ["build-dist", "unbounded-workload: build-dist.mjs imports esbuild at module load and serializes on the shared esbuild flock, so every invocation (even --help) waits on a concurrent build — 110× per form would measure lock contention, not the shell layer"],
]);

/** The semantic probe recorded for an excluded site: no timing, but the form question is still
 *  answered where the ANSWER IS SEMANTIC (`dash -n <script>` refuses bashisms), or where a probe
 *  explains why timing would measure something other than the shell layer. */
export function excludedSiteProbe(id: string, root: string): ExcludedSite {
  const reason = EXCLUDED_FOR_WORKLOAD.get(id) ?? "excluded";
  if (id === "scoped-gate" || id === "doc-check") {
    const script = path.join(root, "scripts", "test.sh");
    const d = runInvocation({ file: "dash", args: ["-n", script] }, { cwd: root });
    const b = runInvocation({ file: "bash", args: ["-n", script] }, { cwd: root });
    return {
      id,
      reason,
      semanticProbe: {
        script: "scripts/test.sh",
        dashParse: { exit: d.exit, signal: d.signal, stderrHead: d.stderr.split("\n").slice(0, 2).join("\n") },
        bashParse: { exit: b.exit, signal: b.signal },
        verdict: d.exit === 0 && b.exit === 0 ? "both-parse" : "dash-ineligible: the script is bash-specific, so the interpreter cannot change",
        note: "`-n` is the shell's own syntax check (no execution): it answers the interpreter question without running the 27-34s workload.",
      },
    };
  }
  if (id === "build-dist") {
    return {
      id,
      reason,
      semanticProbe: {
        method: "read the module's static imports, and watch one invocation's children",
        moduleLoad: "packages/quay/scripts/build-dist.mjs:27 `import * as esbuild from \"esbuild\"` — the dependency is resolved at MODULE LOAD, before argv is examined",
        observedChild: "a `flock -n -x /run/user/<uid>/quay-esbuild-<hash>.<n>.lock <node> …` child on every invocation, including `--help`",
        verdict: "not-timable: the wall time is dominated by the shared esbuild lock, not by the shell layer; a 110× sample would report the concurrent loop's build schedule",
      },
    };
  }
  return { id, reason, semanticProbe: {} };
}

/** Rank → measured (top `limit` timable registered sites) + excluded (top-ranked, with probes). */
export function selectSites(profile: ProfileRead, opts: { limit?: number; root: string }): Selection {
  const r = rankCallSites(profile);
  if (!r.ok) throw new Error(r.reason);
  const limit = opts.limit ?? 10;
  const measured = r.ranked.filter((e) => e.timable).slice(0, limit).map((e) => e.id);
  const excluded: ExcludedSite[] = [];
  for (const e of r.ranked) {
    if (e.timable) continue;
    if (e.reason === null) continue;
    if (!e.reason.startsWith("unbounded-workload")) continue;
    excluded.push(excludedSiteProbe(e.id, opts.root));
  }
  return { window: profile.window, profilePath: PROFILE_REL, ranked: r.ranked, measured, excluded };
}

// ── decision ───────────────────────────────────────────────────────────────────────────────────
export interface FormResult {
  form: Form;
  /** whether this form was actually run (direct is undefined for shell-syntax argv) */
  evaluated: boolean;
  notEvaluatedReason: string | null;
  wall: WallSummary;
  resources: ResourceReading;
  semantics: FormSemantics | null;
}

export interface AlternativeDecision {
  form: Form;
  eligible: boolean;
  ineligibleReason: string | null;
  improvementP95: number | null;
  bootstrap: BootstrapResult | null;
  productionWeightedImprovement: number | null;
}

export interface SiteDecision {
  state: "candidate" | "maintain" | "ineligible" | "not-evaluated";
  scope: "call-site";
  baselineForm: Form;
  bestForm: Form | null;
  alternatives: AlternativeDecision[];
  productionMeanMs: number | null;
  reason: string;
}

export const CANDIDATE_MIN_IMPROVEMENT = 0.15;

/** Apply the AC4 thresholds to a site's fully measured forms. A bounded fixture can only become a
 *  candidate if the same delta is also ≥15% of the site's REAL production mean (header caveat). */
export function finalizeDecision(args: {
  currentForm: Form;
  forms: Record<Form, FormResult>;
  samples: Record<Form, number[]>;
  productionMeanMs: number | null;
}): SiteDecision {
  const base = args.forms[args.currentForm];
  const alternatives: AlternativeDecision[] = [];
  if (!base || !base.evaluated) {
    return { state: "not-evaluated", scope: "call-site", baselineForm: args.currentForm, bestForm: null, alternatives, productionMeanMs: args.productionMeanMs, reason: base?.notEvaluatedReason ?? "baseline form not measured" };
  }
  if (!base.semantics || !base.semantics.stable) {
    return { state: "ineligible", scope: "call-site", baselineForm: args.currentForm, bestForm: null, alternatives, productionMeanMs: args.productionMeanMs, reason: "baseline form output is not deterministic — no identity to compare against" };
  }
  const baseP95 = base.wall.p95;
  if (baseP95 === null || baseP95 === 0) {
    return { state: "not-evaluated", scope: "call-site", baselineForm: args.currentForm, bestForm: null, alternatives, productionMeanMs: args.productionMeanMs, reason: "baseline P95 not computable or 0" };
  }
  for (const form of FORMS) {
    if (form === args.currentForm) continue;
    const f = args.forms[form];
    if (!f || !f.evaluated) {
      alternatives.push({ form, eligible: false, ineligibleReason: f?.notEvaluatedReason ?? "not measured", improvementP95: null, bootstrap: null, productionWeightedImprovement: null });
      continue;
    }
    if (!f.semantics || !f.semantics.stable || f.semantics.hash !== base.semantics.hash) {
      alternatives.push({
        form, eligible: false,
        ineligibleReason: !f.semantics || !f.semantics.stable
          ? "output is not deterministic"
          : "semantic mismatch: {exit,signal,stdout,stderr} hash differs from the baseline form",
        improvementP95: null, bootstrap: null, productionWeightedImprovement: null,
      });
      continue;
    }
    const candP95 = f.wall.p95;
    if (candP95 === null) {
      alternatives.push({ form, eligible: false, ineligibleReason: "P95 not computable", improvementP95: null, bootstrap: null, productionWeightedImprovement: null });
      continue;
    }
    const improvement = (baseP95 - candP95) / baseP95;
    const bootstrap = pairedBootstrapP95Diff(args.samples[args.currentForm] ?? [], args.samples[form] ?? []);
    const productionWeighted = args.productionMeanMs && args.productionMeanMs > 0
      ? (baseP95 - candP95) / args.productionMeanMs
      : null;
    alternatives.push({
      form, eligible: true, ineligibleReason: null,
      improvementP95: improvement, bootstrap, productionWeightedImprovement: productionWeighted,
    });
  }
  const eligible = alternatives.filter((a) => a.eligible);
  if (eligible.length === 0) {
    return { state: "maintain", scope: "call-site", baselineForm: args.currentForm, bestForm: null, alternatives, productionMeanMs: args.productionMeanMs, reason: "no semantically-equivalent alternative form was measurable — nothing to switch to" };
  }
  // Choose the candidate that clears ALL three gates; if several do, the fastest one.
  const passers = eligible.filter((a) =>
    (a.improvementP95 ?? 0) >= CANDIDATE_MIN_IMPROVEMENT
    && a.bootstrap !== null && a.bootstrap.ciLowerMs > 0
    && (a.productionWeightedImprovement ?? 0) >= CANDIDATE_MIN_IMPROVEMENT);
  if (passers.length > 0) {
    passers.sort((x, y) => (y.improvementP95 ?? 0) - (x.improvementP95 ?? 0));
    const best = passers[0];
    return { state: "candidate", scope: "call-site", baselineForm: args.currentForm, bestForm: best.form, alternatives, productionMeanMs: args.productionMeanMs, reason: `${best.form} improves P95 by ${(100 * (best.improvementP95 ?? 0)).toFixed(1)}% with bootstrap CI lower ${best.bootstrap?.ciLowerMs.toFixed(3)}ms > 0, and ≥15% of the production mean` };
  }
  const bestEligible = [...eligible].sort((x, y) => (y.improvementP95 ?? 0) - (x.improvementP95 ?? 0))[0];
  const why: string[] = [];
  if ((bestEligible.improvementP95 ?? 0) < CANDIDATE_MIN_IMPROVEMENT) why.push(`best P95 improvement ${(100 * (bestEligible.improvementP95 ?? 0)).toFixed(1)}% < 15%`);
  if (bestEligible.bootstrap === null || bestEligible.bootstrap.ciLowerMs <= 0) why.push(`bootstrap 95% CI lower ${bestEligible.bootstrap?.ciLowerMs.toFixed(3) ?? "NOT-EVALUATED"}ms ≤ 0`);
  if ((bestEligible.productionWeightedImprovement ?? 0) < CANDIDATE_MIN_IMPROVEMENT) why.push(`production-weighted improvement ${(100 * (bestEligible.productionWeightedImprovement ?? 0)).toFixed(2)}% < 15%`);
  return { state: "maintain", scope: "call-site", baselineForm: args.currentForm, bestForm: null, alternatives, productionMeanMs: args.productionMeanMs, reason: why.join("; ") };
}

// ── artifact validation (AC5: no global replacement, and AC1-AC4 shape) ────────────────────────
/** Deep-scan any object for a `scope: "global"` recommendation. Returns JSON paths found. */
export function findGlobalScope(node: unknown, at = "$"): string[] {
  const hits: string[] = [];
  if (Array.isArray(node)) {
    node.forEach((v, i) => hits.push(...findGlobalScope(v, `${at}[${i}]`)));
    return hits;
  }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === "scope" && v === "global") hits.push(`${at}.scope`);
      hits.push(...findGlobalScope(v, `${at}.${k}`));
    }
  }
  return hits;
}

export interface ArtifactCheck {
  ok: boolean;
  problems: string[];
}

/** Fail-closed shape check. A missing field is a PROBLEM, never a default. */
export function validateArtifact(a: any): ArtifactCheck {
  const problems: string[] = [];
  const need = (cond: boolean, msg: string): void => { if (!cond) problems.push(msg); };
  need(a && typeof a === "object", "artifact is not an object");
  if (!a || typeof a !== "object") return { ok: false, problems };
  need(a.schema === SCHEMA, `schema must be ${SCHEMA}`);
  need(a.version === VERSION, `version must be ${VERSION}`);
  need(a.globalReplacementCount === 0, `globalReplacementCount must be 0 (got ${JSON.stringify(a.globalReplacementCount)})`);
  need(a.implementedCallSiteChanges === 0, `implementedCallSiteChanges must be 0 — this instrument is measurement-only (schema v${VERSION}); a landed call-site change records its own guardrail evidence on its task, not here`);
  const gs = findGlobalScope(a);
  need(gs.length === 0, `global-scope recommendation present at: ${gs.join(", ")}`);
  need(Number.isFinite(a.method?.warmup) && a.method.warmup >= 10, "method.warmup must be ≥10");
  need(Number.isFinite(a.method?.measure) && a.method.measure >= 100, "method.measure must be ≥100");
  need(Array.isArray(a.sites) && a.sites.length >= 10, `sites must carry ≥10 measured call sites (got ${Array.isArray(a.sites) ? a.sites.length : "none"})`);
  need(Array.isArray(a.selection?.measured) && a.selection.measured.length >= 10, "selection.measured must name ≥10 sites");
  for (const s of Array.isArray(a.sites) ? a.sites : []) {
    const id = s?.id ?? "<unnamed>";
    need(typeof s?.fixture?.argv?.length === "number" && s.fixture.argv.length > 0, `${id}: fixture.argv missing`);
    need(typeof s?.production?.cumulativeMs === "number", `${id}: production.cumulativeMs missing`);
    const forms = s?.forms ?? {};
    need(FORMS.every((f) => forms[f] && typeof forms[f] === "object"), `${id}: one of the three forms is absent (a missing form is NOT a default)`);
    for (const f of FORMS) {
      const fr = forms[f];
      if (!fr) continue;
      if (fr.evaluated) {
        need(fr.samples?.n >= a.method.measure, `${id}/${f}: measured ${fr.samples?.n} samples < method.measure`);
        need(fr.semantics?.hash !== null && fr.semantics?.hash !== undefined, `${id}/${f}: semantic hash missing`);
      } else {
        need(typeof fr.notEvaluatedReason === "string" && fr.notEvaluatedReason.length > 0, `${id}/${f}: not evaluated without a reason`);
      }
    }
    const d = s?.decision;
    need(d && (d.scope === "call-site"), `${id}: decision.scope must be "call-site"`);
    if (d?.state === "candidate") {
      const best = (d.alternatives ?? []).find((x: any) => x.form === d.bestForm);
      need(!!best && (best.improvementP95 ?? 0) >= CANDIDATE_MIN_IMPROVEMENT, `${id}: candidate without a ≥15% P95 improvement`);
      need(!!best && best.bootstrap && best.bootstrap.ciLowerMs > 0, `${id}: candidate without a bootstrap CI lower > 0`);
      need(!!best && (best.productionWeightedImprovement ?? 0) >= CANDIDATE_MIN_IMPROVEMENT, `${id}: candidate without a ≥15% production-weighted improvement`);
    }
  }
  return { ok: problems.length === 0, problems };
}

// ── fixture ───────────────────────────────────────────────────────────────────────────────────
export interface Fixture {
  dir: string;
  repo: string;
  head: string;
  cleanup: () => void;
}

function sh(file: string, args: string[], cwd: string): void {
  const r = spawnSync(file, args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${file} ${args.join(" ")} failed in ${cwd}: ${r.stderr || r.stdout}`);
}

/** A REAL tiny git repository (develop + task/bench-fixture) the gate scripts can run against. */
export function makeFixture(): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shell-exec-bench-"));
  const repo = path.join(dir, "repo");
  fs.mkdirSync(path.join(repo, "tasks"), { recursive: true });
  sh("git", ["init", "-q", "-b", "develop"], repo);
  sh("git", ["config", "user.email", "bench@example.invalid"], repo);
  sh("git", ["config", "user.name", "shell-exec-bench"], repo);
  fs.writeFileSync(path.join(repo, "README.md"), "shell-exec-bench fixture\n", "utf8");
  fs.writeFileSync(
    path.join(repo, "tasks", "bench-fixture.md"),
    ["---", "id: bench-fixture", "title: bench fixture", "status: ready", "---", "",
      "## Proposal", "", "Fixture task for the shell-exec benchmark. It exists so the real gate",
      "scripts have a real task file to read; it is never landed.", "",
      "## Plan", "", "1. Be a task file.", "",
      "## Acceptance Criteria", "", "- [ ] x", "", "## Definition of Done", "", "- [x] y", ""].join("\n"),
    "utf8",
  );
  sh("git", ["add", "-A"], repo);
  sh("git", ["commit", "-q", "-m", "fixture: initial"], repo);
  sh("git", ["checkout", "-q", "-b", "task/bench-fixture"], repo);
  fs.writeFileSync(path.join(repo, "change.txt"), "one line\n", "utf8");
  sh("git", ["add", "-A"], repo);
  sh("git", ["commit", "-q", "-m", "fixture: task change"], repo);
  const head = spawnSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
  return { dir, repo, head, cleanup: () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } } };
}

// ── per-site measurement ──────────────────────────────────────────────────────────────────────
export interface SiteMeasureOpts {
  warmup: number;
  measure: number;
  resourceIters?: number;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface SiteResult {
  id: string;
  rank: number;
  carrier: string;
  stage: string;
  production: { source: string; currentForm: Form; argvShape: string[]; n: number; cumulativeMs: number; meanMs: number };
  fixture: { argv: string[]; cwd: string; workload: string; note: string; directEligible: boolean };
  forms: Record<Form, any>;
  samples: Record<Form, number[]>;
  decision: SiteDecision;
}

function formNotEvaluated(form: Form, reason: string, resource: ResourceReading): any {
  return {
    form, evaluated: false, notEvaluatedReason: reason,
    samples: { n: 0 },
    wall: { n: 0, p50: null, p95: null, min: null, max: null, mean: null },
    resources: resource, semantics: null,
  };
}

/** Measure ONE site: warmup ≥10, measure ≥100, interleaved round-robin, resources in a separate
 *  pass. Returns the raw per-form sample series too (the bootstrap is paired over them). */
export function measureSite(site: SiteDef, ctx: SiteContext, ranked: RankedEntry, opts: SiteMeasureOpts & { rank?: number }): SiteResult {
  const argv = site.argv(ctx);
  const env = opts.env ?? process.env;
  const cwd = ctx.repo;
  const forms: Record<Form, any> = {} as any;
  const samples: Record<Form, number[]> = { bash: [], dash: [], direct: [] };
  const timeoutMs = opts.timeoutMs ?? 120_000;

  const active: Form[] = FORMS.filter((f) => (f === "direct" ? site.directEligible : true));
  // warmup — round-robin, discarded
  for (let i = 0; i < opts.warmup; i++) {
    for (const f of active) runInvocation(resolveInvocation(f, argv), { cwd, env, timeoutMs });
  }
  // measure — interleaved; the form order rotates each cycle so drift hits no single form
  const observed: Record<Form, Sample[]> = { bash: [], dash: [], direct: [] };
  for (let i = 0; i < opts.measure; i++) {
    const order = active.length === 0 ? [] : [...active.slice(i % active.length), ...active.slice(0, i % active.length)];
    for (const f of order) {
      const s = runInvocation(resolveInvocation(f, argv), { cwd, env, timeoutMs });
      observed[f].push(s);
      samples[f].push(s.ms);
    }
  }
  for (const f of FORMS) {
    if (!active.includes(f)) {
      forms[f] = formNotEvaluated(f, f === "direct" ? "direct-exec-undefined: the argv carries shell syntax" : "not measured", { userMs: NOT_EVALUATED, sysMs: NOT_EVALUATED, maxRssKb: NOT_EVALUATED, n: 0, source: "n/a" });
      continue;
    }
    const series = observed[f];
    const wall = summarizeWall(series.map((s) => s.ms));
    const sem = formSemantics(series);
    const resources = measureResources(resolveInvocation(f, argv), { cwd, env, timeoutMs, iterations: opts.resourceIters ?? RESOURCE_ITERS });
    forms[f] = {
      form: f, evaluated: true, notEvaluatedReason: null,
      samples: { n: series.length },
      wall,
      resources, semantics: sem,
      observedExit: sem.exit, observedSignal: sem.signal,
      command: buildShellCommand(argv),
    };
  }
  const decision = finalizeDecision({ currentForm: site.currentForm, forms, samples, productionMeanMs: ranked.meanMs });
  return {
    id: site.id,
    rank: opts.rank ?? 0,
    carrier: site.carrier,
    stage: site.stage,
    production: {
      source: site.productionSource, currentForm: site.currentForm,
      argvShape: site.argv({ root: "<root>", repo: "<repo>", head: "<sha>", scriptsDir: "<scripts>" }),
      n: ranked.n, cumulativeMs: ranked.cumulativeMs, meanMs: ranked.meanMs,
    },
    fixture: { argv, cwd, workload: site.workload, note: site.note, directEligible: site.directEligible },
    forms,
    samples: { bash: samples.bash, dash: samples.dash, direct: samples.direct },
    decision,
  };
}

// ── run ──────────────────────────────────────────────────────────────────────────────────────
export interface BenchOpts {
  root: string;
  warmup: number;
  measure: number;
  limit?: number;
  siteIds?: string[];
  resourceIters?: number;
}

export interface BenchResult {
  ok: boolean;
  reason: string | null;
  artifact: any | null;
}

export function runBench(opts: BenchOpts): BenchResult {
  const profileRes = readProfile(opts.root);
  if (!profileRes.ok) return { ok: false, reason: profileRes.reason, artifact: null };
  const selection = selectSites(profileRes.profile, { limit: opts.limit ?? 10, root: opts.root });
  if (selection.measured.length < (opts.limit ?? 10)) {
    return { ok: false, reason: `only ${selection.measured.length} timable registered sites in the ranking (need ${opts.limit ?? 10})`, artifact: null };
  }
  const byId = new Map(selection.ranked.map((e) => [e.id, e]));
  // Load is sampled BEFORE and AFTER the measurement loop: a reading taken only at the end cannot
  // tell a quiet host from one whose load spiked mid-run, and the interleaved order only cancels
  // drift, not an absolute load level.
  const loadBefore = os.loadavg();
  const fixture = makeFixture();
  const ctx: SiteContext = { root: opts.root, repo: fixture.repo, head: fixture.head, scriptsDir: path.join(opts.root, "plugin", "scripts") };
  try {
    const sites: SiteResult[] = [];
    const ids = opts.siteIds && opts.siteIds.length ? opts.siteIds : selection.measured;
    for (const id of ids) {
      const def = SITES.find((s) => s.id === id);
      const ranked = byId.get(id);
      if (!def || !ranked) continue;
      const rank = selection.ranked.findIndex((e) => e.id === id) + 1;
      sites.push(measureSite(def, ctx, ranked, { warmup: opts.warmup, measure: opts.measure, resourceIters: opts.resourceIters, rank }));
    }
    const summary = {
      measured: sites.length,
      candidates: sites.filter((s) => s.decision.state === "candidate").length,
      maintain: sites.filter((s) => s.decision.state === "maintain").length,
      ineligible: sites.filter((s) => s.decision.state === "ineligible").length,
      notEvaluated: sites.filter((s) => s.decision.state === "not-evaluated").length,
      globalReplacementCount: 0,
    };
    const artifact = {
      schema: SCHEMA,
      version: VERSION,
      generatedAt: new Date().toISOString(),
      host: { ...hostReadings(), loadBefore: { load1: loadBefore[0], load5: loadBefore[1], load15: loadBefore[2] } },
      window: selection.window,
      method: {
        forms: { bash: "spawn(\"bash\", [\"-c\", quoted-argv])", dash: "spawn(\"dash\", [\"-c\", quoted-argv])", direct: "spawn(argv[0], argv[1..])" },
        warmup: opts.warmup,
        measure: opts.measure,
        order: "interleaved round-robin, order rotated each cycle",
        resourceMethod: `GNU time -f '%U %S %M', separate pass, ${opts.resourceIters ?? RESOURCE_ITERS} iterations, median`,
        semanticKey: "sha256(JSON[exit, signal, stdout, stderr])",
        decisionRule: `candidate ⇔ baseline P95 improvement ≥ ${CANDIDATE_MIN_IMPROVEMENT * 100}% ∧ paired bootstrap ${95}% CI lower > 0 (seed 20261211, 2000 resamples) ∧ production-weighted improvement ≥ ${CANDIDATE_MIN_IMPROVEMENT * 100}%`,
        workloadBounding: "Fixtures whose real child is unbounded are bounded (--help / deterministic exit path). A bounded fixture isolates the SHELL LAYER, whose cost does not depend on the child's runtime; the production-weighted gate above prevents a bounded fixture from manufacturing a candidate. Top-ranked sites whose 100× sampling is impossible are recorded under selection.excluded with a semantic probe.",
        selection: "ranked by cumulative wall time of the EXEC-PROFILE's per-invocation carrier records inside its frozen window (fan-in-step-trace step-end durationMs + checker-cost ms); in-process steps excluded",
        behaviorChange: "this instrument MEASURES and decides; it never edits a production call site. A `candidate` is a proposal, and adopting one requires the unified tasks/h + guardrail comparison stated in the task (same-complexity baseline +10% point estimate, bootstrap 95% CI lower > 0, first-landing rate −2pp max, worker rounds P50/P95 +5% max, regression/human-intervention +1pp max per landed task). `implementedCallSiteChanges` is therefore 0 unless a separate change lands and records its own guardrail evidence.",
      },
      selection: {
        profilePath: selection.profilePath,
        window: selection.window,
        ranked: selection.ranked,
        measured: ids,
        excluded: selection.excluded,
      },
      sites: sites.map(({ samples: _samples, ...rest }) => rest),
      globalReplacementCount: 0,
      implementedCallSiteChanges: 0,
      summary,
    };
    return { ok: true, reason: null, artifact };
  } finally {
    fixture.cleanup();
  }
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────
function parseArgs(argv: string[]): { mode: "run" | "select" | "check" | "help"; root?: string; warmup?: number; measure?: number; sites?: string[]; out?: string; json?: boolean } | { error: string } {
  const parsed = baseParseArgs(["node", "shell-exec-bench.ts", ...argv], {
    minArgs: 0,
    usage: "[--run|--select|--check] [--json] [--root <dir>] [--warmup <n>] [--measure <n>] [--sites id,id] [--out <path>]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      run: { type: "boolean" },
      select: { type: "boolean" },
      check: { type: "boolean" },
      json: { type: "boolean" },
      root: { type: "string" },
      warmup: { type: "string" },
      measure: { type: "string" },
      sites: { type: "string" },
      out: { type: "string" },
    },
  });
  if (parsed.help) return { mode: "help" };
  if (parsed.error) return { error: parsed.error };
  if (parsed.args.length > 0) return { error: `unexpected positional argument: ${parsed.args[0]}` };
  const modes = (["run", "select", "check"] as const).filter((m) => parsed.flags[m] === true);
  if (modes.length > 1) return { error: `only one of --run / --select / --check may be given (saw ${modes.map((m) => `--${m}`).join(", ")})` };
  const out: { mode: "run" | "select" | "check" | "help"; root?: string; warmup?: number; measure?: number; sites?: string[]; out?: string; json?: boolean } = { mode: modes[0] ?? "run" };
  if (parsed.flags.json === true) out.json = true;
  const str = (name: string): string | undefined => {
    const v = parsed.flags[name];
    return typeof v === "string" && v.length > 0 ? v : undefined;
  };
  out.root = str("root");
  out.out = str("out");
  for (const name of ["warmup", "measure"] as const) {
    const raw = parsed.flags[name];
    if (raw === undefined) continue;
    const v = typeof raw === "string" && raw.length > 0 ? Number(raw) : Number.NaN;
    if (!Number.isFinite(v)) return { error: `--${name} needs a number` };
    out[name] = v;
  }
  const sites = str("sites");
  if (sites !== undefined) {
    const list = sites.split(",").map((s) => s.trim()).filter(Boolean);
    if (list.length === 0) return { error: "--sites needs a comma-separated list" };
    out.sites = list;
  }
  // A value flag whose token was present but empty (`--root ""`) must not read as "not supplied"
  // (硬规则 3b): the user DID pass the flag, it just carried no usable value.
  for (const name of ["root", "out", "sites"]) {
    if (parsed.flags[name] !== undefined && str(name) === undefined) return { error: `--${name} needs a value` };
  }
  return out;
}

const USAGE = `shell-exec-bench.ts — bash/dash/direct-exec, measured per call site (no global switch)
usage: node --experimental-strip-types plugin/scripts/shell-exec-bench.ts [--run|--select|--check]
  --run                 select from EXEC-PROFILE, measure, write ${ARTIFACT_REL}
  --select [--json]     print the derived ranking / measured / excluded set; no measurement
  --check               validate an artifact (default ${ARTIFACT_REL}); exit 1 on any problem
  --root <dir>          workspace root (default: this repo)
  --warmup <n>          discarded warmup iterations per form (default ${DEFAULT_WARMUP})
  --measure <n>         measured iterations per form (default ${DEFAULT_MEASURE})
  --sites id,id         restrict --run to these registered call sites
  --out <path>          artifact path (default ${ARTIFACT_REL})`;

export function main(argv: string[]): number {
  const parsed = parseArgs(argv);
  if ("error" in parsed) { console.error(`shell-exec-bench: ${parsed.error}\n${USAGE}`); return 2; }
  if (parsed.mode === "help") { console.log(USAGE); return 0; }
  const root = path.resolve(parsed.root ?? repoRoot());

  if (parsed.mode === "select") {
    const p = readProfile(root);
    if (!p.ok) { console.error(`CAUSE=profile-unreadable — ${p.reason}`); return 3; }
    let sel: Selection;
    try { sel = selectSites(p.profile, { limit: 10, root }); } catch (e) { console.error(`CAUSE=selection-failed — ${(e as Error).message}`); return 3; }
    if (parsed.json) console.log(JSON.stringify(sel, null, 2));
    else {
      console.log(`window ${sel.window.start} → ${sel.window.end} (${sel.window.hours}h ${sel.window.timezone})`);
      for (const [i, e] of sel.ranked.entries()) {
        console.log(`${String(i + 1).padStart(2)} ${e.id.padEnd(28)} ${String(e.n).padStart(6)}× ${String(e.cumulativeMs).padStart(10)}ms  ${e.timable ? "MEASURED" : (e.reason ?? "")}`);
      }
      console.log(`\nmeasured (${sel.measured.length}): ${sel.measured.join(", ")}`);
      console.log(`excluded (${sel.excluded.length}): ${sel.excluded.map((e) => e.id).join(", ") || "—"}`);
    }
    return 0;
  }

  if (parsed.mode === "check") {
    const artifactPath = path.resolve(root, parsed.out ?? ARTIFACT_REL);
    let a: any;
    try { a = JSON.parse(fs.readFileSync(artifactPath, "utf8")); } catch (e) { console.error(`CAUSE=artifact-unreadable — ${artifactPath} (${(e as Error).message})`); return 1; }
    const r = validateArtifact(a);
    console.log(`shell-exec-bench --check: ${r.ok ? "PASS" : "FAIL"} — ${artifactPath}`);
    for (const p of r.problems) console.log(`  - ${p}`);
    return r.ok ? 0 : 1;
  }

  const res = runBench({ root, warmup: parsed.warmup ?? DEFAULT_WARMUP, measure: parsed.measure ?? DEFAULT_MEASURE, siteIds: parsed.sites });
  if (!res.ok || !res.artifact) { console.error(`CAUSE=bench-failed — ${res.reason}`); return 3; }
  const check = validateArtifact(res.artifact);
  const outPath = path.resolve(root, parsed.out ?? ARTIFACT_REL);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(res.artifact, null, 2) + "\n", "utf8");
  if (!check.ok) {
    console.error(`shell-exec-bench: artifact written to ${outPath} but SHAPE CHECK FAILED:`);
    for (const p of check.problems) console.error(`  - ${p}`);
    return 1;
  }
  console.log(`shell-exec-bench: ${res.artifact.summary.measured} sites measured, ${res.artifact.summary.candidates} candidate(s), ${res.artifact.summary.maintain} maintain, 0 global replacements → ${outPath}`);
  return 0;
}

if (isDirectEntry(import.meta, undefined, "shell-exec-bench")) {
  process.exit(main(process.argv.slice(2)));
}

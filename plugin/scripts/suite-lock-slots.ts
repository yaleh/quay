#!/usr/bin/env node
// suite-lock-slots.ts — TS 侧 suite 槽路径唯一实现 (单一定义点, gap-suite-concurrency-ff-gate-and-slot-ssot).
//
// THE DEFECT THIS CLOSES: 「能跑几个 suite」曾经有三个互不一致的定义点 + 一处范畴错误 —
//   lane 除数说 = S (读 QUAY_MAX_CONCURRENT_SUITES) / 槽数说 = 2 (写死 `.0`/`.1`) / ff 闸说 = 0
//   (任一槽被持即拒, 全局)。槽路径在源码里以「恰好两个变量 _0/_1」+「恰好两个 flock 分支」结构性编码,
//   从未以数字 2 出现 — concurrency-literal-check 的字面量扫描器按构造看不见 (硬规则⑤)。
//
// THIS FILE is the single definition point for "the suite lock slots":
//   suiteLockSlotCount()  — 槽数 S, clamped at >= 1 (invalid/zero fails open to the single-suite
//                          default, never 0 slots). S precedence (same on the bash canonical):
//                          RESOURCE_GATE_CONCURRENT_SUITES (test seam env) →
//                          `<suiteLockBase>.concurrency` (scalar file, fresh read every call —
//                          gap-suite-concurrency-env-to-file-fresh-read: env is forked once per
//                          process, a file is re-read by the next detached suite process without a
//                          restart) → QUAY_MAX_CONCURRENT_SUITES (env 旋钮②, transition period) → 1.
//   suiteLockSlotPaths()  — `${base}.0 .. ${base}.S-1` (S-generated, never a hardcoded .0/.1 literal).
//   suiteLockBase()       — the base path resolution (FULL_SUITE_LOCK_FILE env override →
//                          git-common-dir → <root>/.git), SHARED by every consumer so all worktrees
//                          contend on the SAME lock files. The `.concurrency` file lives NEXT TO this
//                          base (`${base}.concurrency`) so it uses the SAME path resolution.
//
// Every consumer reads THIS module (by import) instead of re-deriving the slots:
//   plugin/scripts/full-suite-runner.ts       (countHeldSuiteLocks / yieldedSuiteSlotCount)
//   plugin/scripts/pre-verified-round-record.ts (countHeldSuiteLocks)
//   plugin/scripts/worktree-process-reaper.ts (fullSuiteLockFiles)
// probeLockHeld / countHeldSuiteLocks live HERE too (gap-routine-semantic-dedup-scan-probe-lock-held):
// the probe is a property of the slot, so its single definition point is this module — both
// countHeldSuiteLocks consumers import it rather than each carrying a private copy.
// The bash side has its own canonical (plugin/scripts/suite-slot-lib.sh, sourced by scripts/test.sh);
// the behavioral invariant (plugin/scripts/suite-slot-ssot-check.ts + plugin/test) verifies the two
// agree (槽文件数 == concurrentSuiteSlots()) so they cannot silently drift.
//
// Exit: 0 always (this module is import-only; the CLI convenience prints the slots for a base).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
// flagVal (below) is now a one-line arity adapter over the shared `flagValue`; its algorithm was one
// of the ~73 hand-written copies of the indexOf+next-arg idiom in plugin/scripts
// (.quay/routine-findings.jsonl finding `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
import { isDirectEntry, flagValue } from "./gate-script-base.ts";

/** Read an env var the way bash's `${VAR:-…}` reads it: an EMPTY string is treated as UNSET and falls
 *  through to the next source. The bash canonical (suite-slot-lib.sh) uses `:-` on both seams, so the
 *  TS side must too — else `RESOURCE_GATE_CONCURRENT_SUITES=""` + knob=1 would read 2 here and 1 there
 *  (the seam asymmetry this task closes). */
function envValOrUndefined(name: string): string | undefined {
  const v = process.env[name];
  return v === undefined || v === "" ? undefined : v;
}

/** Match the bash canonical's value VALIDATION exactly: only a string of digits `[0-9]+` whose VALUE is
 *  >= 1 passes (suite-slot-lib.sh's `*[!0-9]*` case plus its `[ "$s" -ge 1 ]` guard), anything else
 *  (fractional "1.5", "1.0", whitespace, "-1", and ZERO) is rejected exactly the way bash rejects it —
 *  falling through to the NEXT source (not clamped to 1 here: a `0` means "this source did not answer",
 *  and bash keeps looking — with the seam `0` + a `.concurrency` file `2`, bash answers 2).
 *  A bare `Number()` + integer check would accept "1.0" as 1 where bash falls through. */
function slotVal(name: string): string | undefined {
  const v = envValOrUndefined(name);
  return v !== undefined && /^[0-9]+$/.test(v) && Number(v) >= 1 ? v : undefined;
}

/** Clamp a validated numeric string to >= 1 — an invalid/zero setting fails open to the single-suite
 *  default (the old 1-slot behavior), never to 0 slots. Callers pass only positive-digit validated
 *  values (from slotVal / fileSlotVal), so `Number()` never sees a fractional or NaN form; the clamp is
 *  kept as the last-line invariant of the type (S >= 1 always). */
function clampCount(v: string): number {
  const raw = Number(v);
  return raw >= 1 ? raw : 1;
}

/** Read the `.concurrency` scalar file NEXT TO the suite-lock base: `${base}.concurrency` (e.g. a
 *  `full-suite.lock.concurrency` next to `full-suite.lock.0/.1`). The file holds a PURE digit like
 *  `"1"` — read RAW (`fs.existsSync && fs.readFileSync(...).trim()`, NO YAML, NO parser), the same
 *  raw-read shape the bash canonical uses (`[ -f "$f" ] && cat "$f"`), so the I4 dual-implementation
 *  cross-check stays honest (故意双实现算同一个数 — 不引入 YAML 依赖, 不让 bash 转调 node).
 *  Returns undefined when the file is absent OR its content is not a pure digit >= 1 (falls through to
 *  the next source / the default — a malformed or zero file never fabricates a slot count). `base` is
 *  optional: when omitted it is resolved from `suiteLockBase(process.cwd())`, so a bare
 *  `suiteLockSlotCount()` (e.g. the I4 checker) and the bash `suite_slot_count` with no arg resolve the
 *  SAME file. */
function fileSlotVal(base?: string): string | undefined {
  const b = base ?? suiteLockBase(process.cwd());
  const file = `${b}.concurrency`;
  if (!fs.existsSync(file)) return undefined;
  const v = fs.readFileSync(file, "utf8").trim();
  return v !== "" && /^[0-9]+$/.test(v) && Number(v) >= 1 ? v : undefined;
}

/** Which source supplied the effective slot count. `default` is a DISTINCT reading from a source that
 *  literally said 1 — 硬规则 3b: "no source supplied a value" must not be indistinguishable from "a
 *  source said 1", or a reader cannot tell a fallback from a configuration. */
export type SuiteLockSlotSource = "seam" | "file" | "knob" | "default";

/** The effective slot count TOGETHER with the source that produced it (gap-fanin-suite-two-slot-canary
 *  AC1: "读数包含来源和最终解析值"). The bash canonical emits the same shape (`suite_slot_resolution`:
 *  `S=<n> source=<seam|file|knob|default> base=<path>`), because three consumers — the bash suite lock,
 *  the TS slot/lane readers and resource-gate.sh — must be comparable without any of them re-deriving
 *  the precedence. */
export interface SuiteLockSlotResolution {
  count: number;
  source: SuiteLockSlotSource;
  /** The lock base the `.concurrency` file was read from (suiteLockBase(base ?? cwd)). */
  base: string;
}

/** The slot count S with its source — the SINGLE implementation of the precedence chain; every other
 *  reader (`suiteLockSlotCount`, the bash canonical, resource-gate.sh's admission line) mirrors or
 *  delegates to it. Precedence (identical on suite-slot-lib.sh `suite_slot_resolution`):
 *    1. RESOURCE_GATE_CONCURRENT_SUITES — the deterministic test seam (`:`-style empty-as-unset).
 *    2. `<base>.concurrency` — the scalar file, fresh-read every call.
 *    3. QUAY_MAX_CONCURRENT_SUITES — env 旋钮②.
 *    4. Default 1 (`source:"default"`).
 *  Invalid / zero / non-numeric values fall THROUGH to the next source (never clamp-in-place: a `0` in
 *  the file is not "1 was configured", it is "the file did not answer").
 *  `base` is optional: when omitted it is resolved from process.cwd() like the bash no-arg call. */
export function suiteLockSlotResolution(base?: string): SuiteLockSlotResolution {
  const resolvedBase = base ?? suiteLockBase(process.cwd());
  const seam = slotVal("RESOURCE_GATE_CONCURRENT_SUITES");
  if (seam !== undefined) return { count: clampCount(seam), source: "seam", base: resolvedBase };
  const file = fileSlotVal(resolvedBase);
  if (file !== undefined) return { count: clampCount(file), source: "file", base: resolvedBase };
  const knob = slotVal("QUAY_MAX_CONCURRENT_SUITES");
  if (knob !== undefined) return { count: clampCount(knob), source: "knob", base: resolvedBase };
  return { count: 1, source: "default", base: resolvedBase };
}

/** The slot count S — the SINGLE definition point for "how many suites may run at once".
 *  Delegates to suiteLockSlotResolution so the value and its source can never disagree (a second copy
 *  of the precedence chain is exactly the divergence gap-suite-concurrency-S-two-source-divergence
 *  closed). Precedence documented on suiteLockSlotResolution. Clamped to >= 1 — an invalid/zero setting
 *  fails open to the single-suite default (the old 1-slot behavior), never to 0 slots. This is the SAME
 *  expression full-suite-runner.ts's concurrentSuiteSlots() delegates to. `base` is optional — pass it
 *  when the caller already resolved it (suiteLockSlotPaths), so the file is read from THAT base and
 *  never re-resolves git-common-dir (a cwd-resolution would be a different base than the slot paths'
 *  own base). */
export function suiteLockSlotCount(base?: string): number {
  return suiteLockSlotResolution(base).count;
}

/** The S slot paths for a base — `${base}.0 .. ${base}.S-1`. S-generated via a loop variable, so a
 *  `full-suite.lock.<digit>` literal never appears in code (the SSoT checker greps for that shape
 *  and must find ZERO hits outside the generation loop). The count is read AT `base` (not re-resolved
 *  from cwd), so the `.concurrency` file read and the slot paths always share the same base. */
export function suiteLockSlotPaths(base: string): string[] {
  const count = suiteLockSlotCount(base);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(`${base}.${i}`);
  return out;
}

/** The ADMISSION lock base — a SIBLING family of the suite slots (`${base}.admission`), derived from
 *  the SAME base so its slot COUNT is the SAME reading (`suiteLockSlotCount(base)`) and never a second
 *  concurrency constant (硬规则 4 推论二: a hardcoded count is a host-dependent literal).
 *
 *  WHY A SIBLING FAMILY INSTEAD OF THE SUITE SLOTS THEMSELVES (gap-fan-in-admission-bounded-by-suite-
 *  slots): the mechanical fan-in holds this permit ACROSS `spawnSuiteAndWait`, whose slot-holder
 *  flocks a SUITE slot from a CHILD process. flock is per open-file-description, so a child opening the
 *  same file contends with its own parent. If admission used the suite files, the fan-in's permit
 *  would be the very slot its suite is waiting for ⇒ at S=1 the suite never starts, the silence
 *  watchdog kills it, and the permit is released only by that failure. Two FAMILIES, ONE COUNT:
 *  admission bounds how many fan-ins are in the verification segment (candidate-base → suite → ff);
 *  the suite slots bound how many suites actually run. With admission = S, the suite always eventually
 *  gets a slot (the admitted set is never larger than the slot count). */
export function suiteAdmissionLockBase(base: string): string {
  return `${base}.admission`;
}

/** The S admission slot paths — `${base}.admission.0 .. ${base}.admission.S-1`, S-generated.
 *
 *  ⚠️ The count is read AT `base` (⛔ NOT at `suiteAdmissionLockBase(base)`): the `.concurrency` scalar
 *  file lives next to the SUITE lock base (`${base}.concurrency` — the file scripts/test.sh and
 *  full-suite-runner write), so reading `${base}.admission.concurrency` would silently fall through to
 *  the 1 default whenever an operator configured S=2+ ⇒ admission and suite slots would disagree. One
 *  base, one `.concurrency` file, one S — the paths differ only in the family prefix. */
export function suiteAdmissionSlotPaths(base: string): string[] {
  const count = suiteLockSlotCount(base);
  const admissionBase = suiteAdmissionLockBase(base);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(`${admissionBase}.${i}`);
  return out;
}

/** Resolve the suite-lock BASE the same way scripts/test.sh's full_suite_lock does:
 *  `${FULL_SUITE_LOCK_FILE}` env override → `git rev-parse --git-common-dir` (the SHARED lock dir ALL
 *  worktrees of this repo contend on — a per-checkout lock would NOT serialize across worktrees, the
 *  2026-08-07 two-worktree incident) → fall back to `<root>/.git`. `root` is the tested checkout the
 *  probe runs against (a relative git-common-dir is resolved against root, absolute paths pass through).
 *
 *  SCOPE — the slot is PER-REPO, not globally host-wide (gap-cross-project-resource-gate-no-declarative-
 *  quota-or-shared-slot; DIR-132). The base anchors at THIS repo's own `git-common-dir`, so two
 *  DIFFERENT repositories (e.g. this one + a second quay-driven project) resolve to two DIFFERENT
 *  bases and their single-flight slots never intersect: this repo's "at most S suites at once"
 *  (suiteLockSlotCount) does NOT extend to "this repo + project B at most S". There is no
 *  cross-repository shared slot/quota and none is added here — resource-gate.sh's GO is a one-shot
 *  host read (soft), not a reservation. Measured 2026-10-09: bases for two distinct repos are two
 *  distinct paths ⇒ no intersection; the cross-project lock remains a deferred OBSERVATION ITEM. */
export function suiteLockBase(root: string): string {
  const envOverride = process.env.FULL_SUITE_LOCK_FILE;
  if (envOverride) return envOverride;
  let commonDir: string | null = null;
  try {
    commonDir = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    commonDir = null;
  }
  if (!commonDir) commonDir = ".git";
  return path.join(path.resolve(root, commonDir), "full-suite.lock");
}

/** Non-blocking probe of ONE slot: false = FREE, true = HELD (another suite is mid-run). A missing
 *  parent dir (no suite has ever locked here — a non-git hermetic test root) reads as FREE: flock(1)
 *  cannot probe a nonexistent path (exits 66/ENOENT), and creating stray lock files must not fabricate
 *  a "held" slot. The probe holds the slot for the lifetime of `true` (µs) and releases — it is a
 *  READ, not an acquisition (the suite's own slot is acquired later, inside test.sh).
 *
 *  SINGLE definition point (gap-routine-semantic-dedup-scan-probe-lock-held, routine
 *  `semantic-dedup-scan` finding `probe-lock-held`, evidence byte-identical-body): this body lived
 *  twice — privately in full-suite-runner.ts and in pre-verified-round-record.ts, whose own comment
 *  named full-suite-runner as its source. Two homes for one fail-open probe are free to drift on any
 *  slot/seam change, so both consumers now import THIS one (the lightweight module — node builtins +
 *  gate-script-base only — every slot consumer already reaches; neither needs the heavy hub). */
export function probeLockHeld(lockFile: string): boolean {
  if (!fs.existsSync(path.dirname(lockFile))) return false;
  try {
    execFileSync("flock", ["-n", lockFile, "true"], { stdio: "ignore" });
    return false;
  } catch {
    return true;
  }
}

/** The number of single-flight lock slots CURRENTLY held by OTHER suites at probe time (0..S, S =
 *  suiteLockSlotCount()). Best-effort: any resolution / probe error degrades to 0 (fail-open —
 *  accounting never blocks or fails a run; a lone round records concurrentSuitesRunning=1 regardless).
 *  The probe is a READ (see probeLockHeld) — it never contends with the suite's own lock acquisition,
 *  which happens AFTER this probe in the spawned test.sh. `root` is the tested checkout the probe runs
 *  against (resolved through suiteLockBase, the SAME base the slot paths use, so the S probed and the
 *  paths probed can never disagree). SECOND definition point closed here
 *  (gap-routine-semantic-dedup-scan-probe-lock-held): pre-verified-round-record's copy still destructured
 *  exactly two slots, so an S>2 configuration's `.2` slot was invisible to the round record while
 *  full-suite-runner counted it — one expression, two answers. */
export function countHeldSuiteLocks(root: string): number {
  try {
    return suiteLockSlotPaths(suiteLockBase(root)).reduce((held, slot) => held + (probeLockHeld(slot) ? 1 : 0), 0);
  } catch {
    return 0;
  }
}

// ── CLI convenience (measure / debugging): print the S slot paths for a base or a root ──────────────
const usage = [
  "suite-lock-slots.ts — TS 侧 suite 槽路径唯一实现 (gap-suite-concurrency-ff-gate-and-slot-ssot)",
  "",
  "Usage:",
  "  node --experimental-strip-types suite-lock-slots.ts --base <lock-file-base>",
  "      print the S slot paths (`base.0`..`base.S-1`) one per line (S = seam → `<base>.concurrency` → knob → 1).",
  "  node --experimental-strip-types suite-lock-slots.ts --root <repo> [--count]",
  "      resolve the repo's suite-lock base and print its S slot paths; --count prints only S (the",
  "      `.concurrency` file next to the resolved base is honored — the AC3 negative-control surface).",
  "  node --experimental-strip-types suite-lock-slots.ts [--root <repo>|--base <lock-file-base>] --resolution",
  "      print the effective S WITH its source as JSON: {count, source: seam|file|knob|default, base}.",
  "      Same precedence as the bash canonical's `suite_slot_resolution` (AC1 cross-consumer reading).",
  "  node --experimental-strip-types suite-lock-slots.ts --help",
  "",
  "Exit codes: 0 always (import-only module; the CLI is a convenience).",
].join("\n");

function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage);
    return 0;
  }
  /** Arity-1 adapter over the shared `flagValue`: this closure captures the local `args` slice. */
  const flagVal = (name: string): string | undefined => flagValue(args, name);
  const baseArg = flagVal("--base");
  const rootArg = flagVal("--root");
  if (args.includes("--resolution")) {
    // The reading AC1 compares across consumers — value AND source, at the resolved base.
    const res = suiteLockSlotResolution(baseArg ?? (rootArg ? suiteLockBase(path.resolve(rootArg)) : undefined));
    console.log(JSON.stringify(res));
    return 0;
  }
  if (baseArg) {
    for (const p of suiteLockSlotPaths(baseArg)) console.log(p);
    return 0;
  }
  if (rootArg) {
    const base = suiteLockBase(path.resolve(rootArg));
    if (args.includes("--count")) {
      console.log(suiteLockSlotCount(base)); // read the `.concurrency` file at this base (AC3 negative control)
      return 0;
    }
    for (const p of suiteLockSlotPaths(base)) console.log(p);
    return 0;
  }
  // A tiny self-test: importing the module must not require a git repo; print the count only.
  if (args.includes("--count")) {
    console.log(suiteLockSlotCount());
    return 0;
  }
  console.error(usage);
  return 2;
}

if (isDirectEntry(import.meta, undefined, "suite-lock-slots")) {
  // `process.exitCode`, NOT `process.exit(...)`: this CLI now prints JSON on stdout (`--resolution`),
  // and a piped stdout is written asynchronously — `process.exit()` in the same tick truncates it
  // (measured elsewhere in this repo: 86,187 B → 8,192 B on a shell pipe). The exit code is identical
  // and the process still ends when the loop drains.
  process.exitCode = main(process.argv);
}

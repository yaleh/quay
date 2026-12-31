#!/usr/bin/env node
// suite-round-memory-projection-check.ts — is each round's `mem_peak_mb` the ONE cgroup measurement?
// (tasks/gap-suite-round-mem-peak-mb-projects-journal-not-cgroup, AC1–AC6 + DoD.)
//
// THE QUESTION (@instrument): 「verification-round.jsonl 的 mem_peak_mb 与同一 runId 的
// suite-memory-evidence-<runId>.json 的 peakBytes 是否同源、可对账？」
//
// WHY THIS EXISTS. The round record's memory dimension used to be projected from systemd's
// `Consumed … memory peak` journal line, while the SAME runner already sampled the suite scope
// cgroup's kernel `memory.peak` and landed it in the per-run evidence file. Two derivations of one
// quantity; the round carried the secondary one and it was 96–114× low on every round measured
// 2026-12-21 (`mem_peak_mb` 27–48 MB vs `peakBytes` ≈3.9 GB) — a plausible-looking wrong number, the
// exact shape 硬规则 3b/4 forbid. This checker is the falsifiable meter for the fix: it joins the two
// carriers by runId and compares `mem_peak_mb × 1 MiB` against `peakBytes`.
//
// DECLARED TOLERANCE = 1% (MEM_PEAK_TOLERANCE_PCT). Reason (⛔ not inflated to pass): the record
// stores MB at 1 decimal, i.e. a 0.05 MiB quantisation — at a 100 MiB peak that is ≤0.05%, so 1% is
// 20× headroom for a future rounding change (even integer-MB rounding at a 100 MiB peak is 0.5%).
// The defect this must catch is ~9600% (96×), so a 1% tolerance cannot mask it. The cgroup peak is
// an exact kernel counter and the projection is bytes ÷ 1 MiB, so on today's producer the deviation
// is ≤0.002%.
//
// PRE-FIX ROWS ARE A THIRD STATE, NOT A FAILURE (AC6, 硬规则 3b + 「不要用今天的判据重放旧行」):
// rows written before the projection landed carry `mem_peak_mb` but NO `mem_peak_source`; their value
// provably came from the journal line (full-suite-runner.ts's pre-fix projection). This checker
// reports them as `NOT-EVALUATED (pre-fix)` WITH the measured deviation — it must never call them
// qualified, and must not retro-fail history it cannot re-run. A row with a DECLARED source is
// judged: value+evidence inconsistent ⇒ FAIL.
//
// EXIT CODES (three-valued; "无法评估" never shares the pass shape — 硬规则 3b):
//   0 = every joined runId with a declared source is within tolerance (checked n ≥ 1)
//   1 = a definite FAIL: a declared-source row whose value is missing/null while evidence HAS a
//       value (缺值 ≠ 合格), or whose value deviates beyond tolerance, or whose value contradicts its
//       declared `unavailable` source
//   3 = NOT-EVALUATED: nothing evaluable in the window (all pre-fix rows, evidence missing/unreadable,
//       or no joined rows). The window's rows are still reported with their deviations.
//   2 = usage error (bad flag / non-numeric --window)
//
// ⛔ NOT wired into run_checker / the static-check registry (this task's Touches do not include those
// wiring files): it is an on-demand checker, invoked by the task's ACs and by future audits. Its
// capability-catalog declaration lives in capability-catalog-declarations.json (cadence 按需).
//
// Run:
//   node --experimental-strip-types plugin/scripts/suite-round-memory-projection-check.ts \
//       --root <workspace> [--check] [--window <n|all>] [--ledger <file>] [--evidence-dir <dir>] [--json]
//   --check         the documented check mode (accepted; the command is always read-only)
//   --window        how many of the ledger's LAST rows to judge (default: all)
//   --ledger        override the round ledger (fixture seam; default <root>/.quay/verification-round.jsonl)
//   --evidence-dir  override the evidence dir (fixture seam; default <root>/.quay)

import fs from "node:fs";
import path from "node:path";
import { isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";
import { QUAY_DIR, VERIFICATION_ROUND_REL } from "./quay-state-paths.ts";

/** Declared tolerance (percent) for `mem_peak_mb × 1 MiB` vs the cgroup `peakBytes`. See the header. */
export const MEM_PEAK_TOLERANCE_PCT = 1;

const MIB = 1024 * 1024;

/** Closed set of round-record provenance values (mirrors `RoundMemPeakSource` in suite-accounting.ts). */
export const MEM_PEAK_SOURCES = ["scope-peak", "journal-consumed", "unavailable"] as const;

export const EXIT_PASS = 0;
export const EXIT_FAIL = 1;
export const EXIT_USAGE = 2;
export const EXIT_NOT_EVALUATED = 3;

export type RowVerdict = "pass" | "fail" | "not-evaluated";

export type RowState =
  | "consistent"
  | "inconsistent"
  | "pre-fix"
  | "round-value-missing"
  | "round-key-missing"
  | "round-value-not-a-number"
  | "source-contradicts-value"
  | "unknown-source"
  | "evidence-unavailable"
  | "no-run-id";

/** The evidence file name for a runId (the runner's ONE per-run carrier). */
export function evidenceFileName(runId: string): string {
  return `suite-memory-evidence-${runId}.json`;
}

/** One ledger row, as much as this checker reads. */
export interface RoundLedgerRow {
  runId?: unknown;
  round?: unknown;
  mem_peak_mb?: unknown;
  mem_peak_source?: unknown;
  mem_peak_reason?: unknown;
}

/** The evidence side of the join: what the cgroup counter said (or why it is not readable). */
export interface EvidenceReading {
  state: "read" | "absent" | "unreadable" | "no-value";
  peakBytes: number | null;
  reason: string;
}

export interface RowCheck {
  runId: string | null;
  round: number | null;
  /** `true` when the ledger row carries the `mem_peak_mb` key at all (缺键 vs 值 null 是两件事). */
  hasRoundValueKey: boolean;
  mem_peak_mb: number | null;
  /** The row's declared provenance, or null when the key is ABSENT (a pre-fix row). */
  declaredSource: string | null;
  peakBytes: number | null;
  evidenceState: EvidenceReading["state"];
  deviationPct: number | null;
  state: RowState;
  verdict: RowVerdict;
  reason: string;
}

export interface CheckResult {
  ok: boolean;
  code: number;
  reason: string;
  ledger: string;
  window: number | "all";
  tolerancePct: number;
  /** Ledger rows read (after the window slice, before dedup). */
  rowsInWindow: number;
  /** Rows skipped because they carry no memory dimension at all (no key and no evidence file). */
  skipped: number;
  /** Duplicate runIds collapsed to their LAST occurrence. */
  duplicates: number;
  /** Rows judged (one per joined runId). */
  checks: RowCheck[];
  counts: { pass: number; fail: number; notEvaluated: number };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Read one evidence file and extract its `peakBytes`, with a NAMED reason for every non-value. */
export function readEvidence(evidenceDir: string, runId: string): EvidenceReading {
  const file = path.join(evidenceDir, evidenceFileName(runId));
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return {
      state: code === "ENOENT" ? "absent" : "unreadable",
      peakBytes: null,
      reason: code === "ENOENT" ? `evidence file absent: ${file}` : `evidence file unreadable: ${file} (${code ?? String(e)})`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", peakBytes: null, reason: `evidence file is not valid JSON: ${file} (${e instanceof Error ? e.message : String(e)})` };
  }
  const peak = (parsed as Record<string, unknown> | null)?.peakBytes;
  if (isFiniteNumber(peak)) {
    return { state: "read", peakBytes: peak, reason: `peakBytes=${peak}` };
  }
  return {
    state: "no-value",
    peakBytes: null,
    reason: `evidence file has no numeric peakBytes (got ${JSON.stringify(peak)}): ${file}`,
  };
}

/** Deviation of the round value (MB) from the cgroup peak (bytes), in percent. */
export function deviationPctOf(memPeakMb: number, peakBytes: number): number {
  const bytes = memPeakMb * MIB;
  if (peakBytes === 0) return bytes === 0 ? 0 : 100;
  return (Math.abs(bytes - peakBytes) / peakBytes) * 100;
}

/**
 * Judge ONE ledger row against its evidence reading. PURE (the caller does the IO) so the negative
 * controls can feed the exact shapes without a filesystem.
 */
export function evaluateRow(row: RoundLedgerRow, evidence: EvidenceReading): RowCheck {
  const runId = typeof row.runId === "string" && row.runId ? row.runId : null;
  const round = isFiniteNumber(row.round) ? row.round : null;
  const hasRoundValueKey = Object.prototype.hasOwnProperty.call(row, "mem_peak_mb");
  const hasSourceKey = Object.prototype.hasOwnProperty.call(row, "mem_peak_source");
  const declaredSource = typeof row.mem_peak_source === "string" ? row.mem_peak_source : null;
  const rawValue = row.mem_peak_mb;
  const memPeakMb = isFiniteNumber(rawValue) ? rawValue : null;
  const deviationPct =
    memPeakMb !== null && evidence.peakBytes !== null ? deviationPctOf(memPeakMb, evidence.peakBytes) : null;
  const base = {
    runId,
    round,
    hasRoundValueKey,
    mem_peak_mb: memPeakMb,
    declaredSource,
    peakBytes: evidence.peakBytes,
    evidenceState: evidence.state,
    deviationPct,
  };

  if (runId === null) {
    return {
      ...base,
      state: "no-run-id",
      verdict: "not-evaluated",
      reason: "round row has no runId — it cannot be joined to an evidence file",
    };
  }

  // A declared-but-unknown provenance is unreadable input: never pass, never manufacture a failure
  // for a value whose contract we do not know (硬规则 3b's independent third state).
  if (hasSourceKey && declaredSource !== null && !(MEM_PEAK_SOURCES as readonly string[]).includes(declaredSource)) {
    return {
      ...base,
      state: "unknown-source",
      verdict: "not-evaluated",
      reason: `mem_peak_source=${JSON.stringify(row.mem_peak_source)} is not one of ${MEM_PEAK_SOURCES.join("|")} — the provenance is unreadable`,
    };
  }

  // ── evidence HAS a value: the ruling is possible, so missing values and inconsistency are FAILs ──
  if (evidence.state === "read") {
    if (!hasRoundValueKey) {
      return {
        ...base,
        state: "round-key-missing",
        verdict: "fail",
        reason: `round record is MISSING the mem_peak_mb key while evidence has peakBytes=${evidence.peakBytes} (缺键 ≠ 合格)`,
      };
    }
    if (rawValue !== null && !isFiniteNumber(rawValue)) {
      return {
        ...base,
        state: "round-value-not-a-number",
        verdict: "fail",
        reason: `mem_peak_mb=${JSON.stringify(rawValue)} is not a number (a string null/absent must not masquerade as a reading)`,
      };
    }
    if (memPeakMb === null) {
      return {
        ...base,
        state: "round-value-missing",
        verdict: "fail",
        reason: `round mem_peak_mb is null while evidence has peakBytes=${evidence.peakBytes} (缺值 ≠ 合格)`,
      };
    }
    if (declaredSource === "unavailable") {
      return {
        ...base,
        state: "source-contradicts-value",
        verdict: "fail",
        reason: `mem_peak_source=unavailable contradicts a numeric mem_peak_mb=${memPeakMb}`,
      };
    }
    if (!hasSourceKey) {
      return {
        ...base,
        state: "pre-fix",
        verdict: "not-evaluated",
        reason:
          `pre-fix row (no mem_peak_source): mem_peak_mb=${memPeakMb} vs peakBytes=${evidence.peakBytes} ` +
          `deviation=${deviationPct?.toFixed(4)}% — NOT a pass (this row predates the cgroup projection; ` +
          `its value came from the systemd journal line)`,
      };
    }
    const dev = deviationPct ?? Number.POSITIVE_INFINITY;
    if (dev <= MEM_PEAK_TOLERANCE_PCT) {
      return {
        ...base,
        state: "consistent",
        verdict: "pass",
        reason: `mem_peak_mb=${memPeakMb} × 1 MiB vs peakBytes=${evidence.peakBytes}: deviation=${dev.toFixed(4)}% ≤ ${MEM_PEAK_TOLERANCE_PCT}%`,
      };
    }
    return {
      ...base,
      state: "inconsistent",
      verdict: "fail",
      reason: `mem_peak_mb=${memPeakMb} × 1 MiB vs peakBytes=${evidence.peakBytes}: deviation=${dev.toFixed(4)}% > ${MEM_PEAK_TOLERANCE_PCT}%`,
    };
  }

  // ── evidence has NO value: nothing to cross-check, so NOT-EVALUATED (never a pass) ──────────────
  if (!hasRoundValueKey) {
    return {
      ...base,
      state: "evidence-unavailable",
      verdict: "not-evaluated",
      reason: `no mem_peak_mb key and no cgroup peakBytes — ${evidence.reason}`,
    };
  }
  if (rawValue !== null && !isFiniteNumber(rawValue)) {
    return {
      ...base,
      state: "round-value-not-a-number",
      verdict: "not-evaluated",
      reason: `mem_peak_mb=${JSON.stringify(rawValue)} is not a number and there is no evidence to arbitrate — ${evidence.reason}`,
    };
  }
  if (memPeakMb === null) {
    const declared = hasSourceKey ? `mem_peak_source=${declaredSource ?? "(non-string)"}` : "no mem_peak_source (pre-fix row)";
    return {
      ...base,
      state: "evidence-unavailable",
      verdict: "not-evaluated",
      reason: `mem_peak_mb is null (${declared}) and ${evidence.reason} — cannot be evaluated, ⛔ not a pass`,
    };
  }
  return {
    ...base,
    state: "evidence-unavailable",
    verdict: "not-evaluated",
    reason:
      `mem_peak_mb=${memPeakMb} has no evidence to reconcile against (${evidence.reason})` +
      (hasSourceKey ? `; declared source=${declaredSource}` : "; no mem_peak_source (pre-fix row)"),
  };
}

/** Does this ledger row carry a memory dimension at all? Rows with neither are out of scope. */
export function isMemoryRow(row: RoundLedgerRow, evidenceDir: string | null): boolean {
  if (Object.prototype.hasOwnProperty.call(row, "mem_peak_mb")) return true;
  if (Object.prototype.hasOwnProperty.call(row, "mem_peak_source")) return true;
  if (typeof row.runId !== "string" || !row.runId) return false;
  if (evidenceDir === null) return false;
  return fs.existsSync(path.join(evidenceDir, evidenceFileName(row.runId)));
}

function parseLedger(ledgerPath: string): { rows: RoundLedgerRow[]; error: string | null } {
  let raw: string;
  try {
    raw = fs.readFileSync(ledgerPath, "utf8");
  } catch (e) {
    return { rows: [], error: `round ledger unreadable: ${ledgerPath} (${(e as NodeJS.ErrnoException).code ?? String(e)})` };
  }
  const rows: RoundLedgerRow[] = [];
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === "object") rows.push(parsed as RoundLedgerRow);
    } catch {
      // An unparseable ledger line is NOT silently skipped: it becomes a row that cannot be judged.
      rows.push({ runId: undefined, mem_peak_mb: undefined, round: i + 1 });
    }
  }
  return { rows, error: null };
}

/** Run the whole check. The ONE evaluation entry point (the CLI is a thin adapter over this). */
export function runCheck(opts: {
  root: string;
  window?: number | "all";
  ledgerPath?: string;
  evidenceDir?: string;
}): CheckResult {
  const root = path.resolve(opts.root);
  const window = opts.window ?? "all";
  const ledgerPath = opts.ledgerPath ?? path.join(root, VERIFICATION_ROUND_REL);
  const evidenceDir = opts.evidenceDir ?? path.join(root, QUAY_DIR);
  const base: CheckResult = {
    ok: false,
    code: EXIT_NOT_EVALUATED,
    reason: "",
    ledger: ledgerPath,
    window,
    tolerancePct: MEM_PEAK_TOLERANCE_PCT,
    rowsInWindow: 0,
    skipped: 0,
    duplicates: 0,
    checks: [],
    counts: { pass: 0, fail: 0, notEvaluated: 0 },
  };

  const ledger = parseLedger(ledgerPath);
  if (ledger.error !== null) {
    return { ...base, reason: ledger.error };
  }
  const sliced = window === "all" ? ledger.rows : ledger.rows.slice(Math.max(0, ledger.rows.length - window));

  // Dedup by runId keeping the LAST occurrence (the ledger is append-only; a re-run's row is newer).
  // A row without a runId is kept on its own (no join identity to dedup on).
  const byRunId = new Map<string, RoundLedgerRow>();
  const orphans: RoundLedgerRow[] = [];
  let skipped = 0;
  let duplicates = 0;
  for (const row of sliced) {
    if (!isMemoryRow(row, evidenceDir)) {
      skipped++;
      continue;
    }
    const rid = typeof row.runId === "string" && row.runId ? row.runId : null;
    if (rid === null) {
      orphans.push(row);
      continue;
    }
    if (byRunId.has(rid)) duplicates++;
    byRunId.set(rid, row);
  }
  const rowsToJudge: RoundLedgerRow[] = [...byRunId.values(), ...orphans];

  const checks: RowCheck[] = [];
  for (const row of rowsToJudge) {
    const runId = typeof row.runId === "string" && row.runId ? row.runId : null;
    const evidence: EvidenceReading =
      runId === null
        ? { state: "absent", peakBytes: null, reason: "no runId — no evidence file can be named" }
        : readEvidence(evidenceDir, runId);
    checks.push(evaluateRow(row, evidence));
  }

  const counts = { pass: 0, fail: 0, notEvaluated: 0 };
  for (const c of checks) {
    if (c.verdict === "pass") counts.pass++;
    else if (c.verdict === "fail") counts.fail++;
    else counts.notEvaluated++;
  }
  const result: CheckResult = { ...base, rowsInWindow: sliced.length, skipped, duplicates, checks, counts };

  if (counts.fail > 0) {
    return {
      ...result,
      ok: false,
      code: EXIT_FAIL,
      reason: `${counts.fail} row(s) definitively violate the projection contract (see the per-row lines)`,
    };
  }
  if (counts.pass > 0 && counts.notEvaluated === 0) {
    return {
      ...result,
      ok: true,
      code: EXIT_PASS,
      reason: `all ${counts.pass} joined row(s) project the cgroup peak within ${MEM_PEAK_TOLERANCE_PCT}%`,
    };
  }
  if (counts.pass > 0) {
    return {
      ...result,
      ok: false,
      code: EXIT_NOT_EVALUATED,
      reason: `${counts.pass} row(s) passed, but ${counts.notEvaluated} joined row(s) are NOT-EVALUATED (pre-fix / evidence unavailable) — a window that cannot be fully judged is not a pass`,
    };
  }
  if (counts.notEvaluated > 0) {
    return { ...result, ok: false, code: EXIT_NOT_EVALUATED, reason: `${counts.notEvaluated} joined row(s) are NOT-EVALUATED and none could be judged` };
  }
  return { ...result, ok: false, code: EXIT_NOT_EVALUATED, reason: "no joined row in the window carries a memory dimension — nothing was evaluated" };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────

function usage(): string {
  return (
    "suite-round-memory-projection-check: join each round's mem_peak_mb to its runId's " +
    "suite-memory-evidence peakBytes and judge the deviation\n" +
    "usage: node --experimental-strip-types plugin/scripts/suite-round-memory-projection-check.ts " +
    "--root <workspace> [--check] [--window <n|all>] [--ledger <file>] [--evidence-dir <dir>] [--json]\n" +
    `exit: 0 = every judged row within ${MEM_PEAK_TOLERANCE_PCT}% | 1 = a definite violation | ` +
    "3 = NOT-EVALUATED (nothing judgeable) | 2 = usage"
  );
}

interface CliOptions {
  root: string;
  window: number | "all";
  ledgerPath?: string;
  evidenceDir?: string;
  json: boolean;
}

// Finding `parsecli-nine-divergent` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`): the token loop is gone; the flag TABLE goes to the ONE shared
// parser (`gate-script-base.parseArgs`). The help arm is `"return"` on BOTH sides: the parser reports
// `help:true` instead of exiting, and this function serves the usage itself and returns `null` =
// "help was served" — ⛔ nothing here may terminate the process (this file writes its verdict to
// stdout, and a same-tick exit truncates pipe writes — gap-ac305-sh-census-json-pipe-exit-truncation).
// `errors` is `"return"` so a usage error is re-thrown here with this file's own wording, which
// `main` catches (exit 2); `unknown: "reject"` is declared explicitly (the inherited `"accept"`
// default stores a typo'd flag AND eats the next token as its value — 硬规则 3b).
function parseCli(argv: string[]): CliOptions | null {
  const parsed = baseParseArgs(["node", "suite-round-memory-projection-check", ...argv], {
    minArgs: 0,
    usage: "--root <workspace> [--check] [--window <n|all>] [--ledger <file>] [--evidence-dir <dir>] [--json]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      check: { type: "boolean" },
      root: { type: "string" },
      window: { type: "string" },
      ledger: { type: "string" },
      "evidence-dir": { type: "string" },
      json: { type: "boolean" },
    },
  });
  if (parsed.help) {
    process.stdout.write(usage() + "\n");
    return null;
  }
  if (parsed.error) throw new Error(parsed.error);
  if (parsed.args.length > 0) throw new Error(`unknown argument: ${parsed.args[0]}`);
  // `--check` is a documented no-op (the command is always read-only) and needs no branch.
  const str = (v: string | boolean | undefined): string => (typeof v === "string" ? v : "");
  let root = process.cwd();
  if (parsed.flags.root !== undefined) {
    const v = str(parsed.flags.root);
    if (v === "") throw new Error("--root requires a value");
    root = v;
  }
  let window: number | "all" = "all";
  if (parsed.flags.window !== undefined) {
    const v = str(parsed.flags.window);
    if (v === "") throw new Error("--window requires a value");
    if (v !== "all") {
      const n = Number(v);
      if (!Number.isInteger(n) || n <= 0) throw new Error(`--window must be a positive integer or "all", got ${JSON.stringify(v)}`);
      window = n;
    }
  }
  const ledgerPath = parsed.flags.ledger === undefined ? undefined : str(parsed.flags.ledger);
  if (ledgerPath === "") throw new Error("--ledger requires a value");
  const evidenceDir = parsed.flags["evidence-dir"] === undefined ? undefined : str(parsed.flags["evidence-dir"]);
  if (evidenceDir === "") throw new Error("--evidence-dir requires a value");
  return { root, window, ledgerPath, evidenceDir, json: parsed.flags.json === true };
}

function formatRow(c: RowCheck): string {
  const value = c.mem_peak_mb === null ? "null" : String(c.mem_peak_mb);
  const peak = c.peakBytes === null ? "null" : String(c.peakBytes);
  const dev = c.deviationPct === null ? "n/a" : `${c.deviationPct.toFixed(4)}%`;
  const source = c.declaredSource ?? "(none:pre-fix)";
  return `  runId=${c.runId ?? "null"} round=${c.round ?? "?"} verdict=${c.verdict} mem_peak_mb=${value} peakBytes=${peak} deviation=${dev} source=${source} state=${c.state}`;
}

export function main(argv: string[]): number {
  let opts: CliOptions | null = null;
  try {
    opts = parseCli(argv);
  } catch (e) {
    process.stderr.write(`suite-round-memory-projection-check: ${e instanceof Error ? e.message : String(e)}\n${usage()}\n`);
    return EXIT_USAGE;
  }
  if (opts === null) return EXIT_PASS; // --help: usage already written
  const result = runCheck({
    root: opts.root,
    window: opts.window,
    ledgerPath: opts.ledgerPath,
    evidenceDir: opts.evidenceDir,
  });
  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        ok: result.ok,
        code: result.code,
        reason: result.reason,
        ledger: result.ledger,
        window: result.window,
        tolerancePct: result.tolerancePct,
        rowsInWindow: result.rowsInWindow,
        skipped: result.skipped,
        duplicates: result.duplicates,
        counts: result.counts,
        checks: result.checks,
      }) + "\n",
    );
  } else {
    const tag = result.code === EXIT_PASS ? "PASS" : result.code === EXIT_FAIL ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(
      `suite-round-memory-projection-check: ${tag} — ${result.reason}\n` +
        `  ledger=${result.ledger}\n` +
        `  rows=${result.rowsInWindow} judged=${result.checks.length} (pass=${result.counts.pass} fail=${result.counts.fail} not-evaluated=${result.counts.notEvaluated}) skipped=${result.skipped} duplicates=${result.duplicates}\n` +
        `  window=${result.window} tolerance=${result.tolerancePct}% (mem_peak_mb × 1 MiB vs evidence peakBytes)\n`,
    );
    for (const c of result.checks) process.stdout.write(formatRow(c) + "\n");
  }
  return result.code;
}

if (isDirectEntry(import.meta, undefined, "suite-round-memory-projection-check")) {
  // A consumer that stops reading early (`… | head -4`) closes the pipe under our write; without this
  // handler that EPIPE surfaces as an unhandled 'error' and the process dies with status 1 — which is
  // this checker's DEFINITE-FAIL value, i.e. a crash spelled as a verdict. Same fix (and reason) as
  // gate-dispatch-coverage.ts's AC8 handler.
  process.stdout.on("error", () => {});
  // `process.exitCode` + natural exit (⛔ not an in-tick `process.exit`): the JSON verdict above goes
  // to stdout, which is a PIPE for real consumers — exiting in the same tick truncates it.
  process.exitCode = main(process.argv.slice(2));
}

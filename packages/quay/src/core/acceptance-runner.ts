// QENG-2 — pure acceptance-command runner (epicd ADR-019 "runnable meter",
// harness runShellCommands adapted to Node).
//
// WHY THIS FILE LIVES IN `core/` (tasks/gap-src-root-gate-cycle-break): it is the ONE acceptance
// runner for BOTH the gate (registry.ts / engine.ts / lifecycle.ts / factories/*) and the goal store
// (`core/goal-store.ts`) — and the goal store sits BELOW the gate, so the runner cannot stay in
// `gate/`. It was `gate/shared/acceptance-runner.ts` (tasks/gap-gate-directory-cycle-break-by-
// extracting-shared-leaves, which removed the `gate/factories ⇄ gate` parent↔child edge), but the
// goal store importing `gate/**` was still a `"" → gate` edge, and `gate/config/loader.ts` →
// `gate/factories` → this file closed the directory SCC. In `core/` every edge into it points DOWN,
// and `gate/shared/acceptance-runner.ts` stays as a forwarding re-export for external consumers.
// ⛔ This module imports nothing from `gate/` and nothing from the src root (see core/types.ts).
//
// A single synchronous function that runs a shell command in a pinned cwd under
// an enforced timeout and maps the REAL Node child-process outcome to a verdict.
// spawnSync (not async spawn) keeps this a trivially-testable pure function that
// still drives real process I/O, with built-in timeout/kill semantics.
//
// Verified Node timeout semantics (node v25.x): on timeout the result carries
// BOTH `status === null && signal === "SIGKILL"` AND `error.code === "ETIMEDOUT"`.
// The mapping therefore keys off ETIMEDOUT FIRST (unambiguous) before the generic
// spawn-error and the status-based pass/fail branches (proposal §5).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
// `DEFAULT_ACCEPTANCE_TIMEOUT_MS` is the ONE definition of the runner's default kill deadline
// (gap-goal-criterion-timeout-hardcoded-60s-ignores-acceptance-timeout). ⛔ The direction of this
// import matters: `domain/gate-run-options.ts` never imports back from here (it is a kernel leaf),
// so importing the constant into both `runAcceptance` and `runAcceptanceCapture` adds no cycle —
// the reverse (defining it here and importing it into the kernel) would create one, since the
// kernel module is upstream of this file.
import { shQuote, DEFAULT_ACCEPTANCE_TIMEOUT_MS } from "../domain/gate-run-options.ts";
// The `/proc/loadavg` field-0 reader — the ONE implementation shared with the mechanism layer
// (`plugin/scripts/full-suite-runner.ts` re-exports it as `readLoadAvg`) and with the sibling
// `gate/engine.ts` cost row. Same kernel-leaf direction as the import above (routine
// `semantic-dedup-scan` finding `loadavg-readers`).
import { readLoadAvg1 } from "../kernel/load-avg.ts";
import type { GateVerdictKind } from "./types.ts";

export interface AcceptanceResult {
  ok: boolean;
  reason: string;
  code: number | null;
  signal: string | null;
  timedOut: boolean;
  /**
   * Set by `runAcceptance` ⇔ the criterion was NEVER EXECUTED because the shell could not parse it
   * (`shellCannotParse` says so). ⛔ Not inferable from `code`: a parse failure and `exit 2` both
   * report status 2, so the field — not the number — carries the distinction.
   * `tasks/gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv`.
   */
  unparsable?: boolean;
}

export interface RunAcceptanceArgs {
  /** shell command to run (shell:true, so `&&`/pipes work) */
  command: string;
  /** working directory the command runs in */
  cwd: string;
  /** kill deadline in ms (SIGKILL on expiry) */
  timeoutMs?: number;
  /** DIR-046-C's knob DISCOVERABILITY, per caller path: the text appended to a timeout `reason`
   *  naming what to raise. ⛔ The default (gates.yml / `--timeout`) is the TASK-gate wording; a
   *  GOAL caller must pass its own, because the goal paths read neither of those — the
   *  2026-09-23 defect was exactly a reason telling a goal reader to raise a gates.yml key that
   *  path never consults (hard rule 5b: the advice, not just the mapping, is per-path). */
  timeoutKnob?: string;
  /** DIR-103-C: per-provider `acceptance_env` file path (resolved absolute).
   *  When set, the runner dot-sources this file before the acceptance command;
   *  missing file fails closed pre-execution. Undefined means no env file. */
  envFile?: string;
  /** Optional gate label for the cost ledger (`name`); default: the command's
   *  first script basename, else "acceptance" (see gateCostName). */
  name?: string;
}

// ── the SINGLE verdict mapping (gap-goal-gate-verdict-single-mapping-not-evaluated) ──────────────
//
// Every GateEvent verdict in packages/quay/src and packages/quay-native/src is produced by ONE of
// the two functions below — ⛔ no write point hand-rolls `ok ? "pass" : "fail"` any more. That is
// the mechanism, not a style preference: an inline binary ternary at a write site DROPS the
// not-evaluated signal wherever a caller has one, and it does so silently (the event looks exactly
// like a real "false"). The live evidence that this matters was 61 timeouts + ~370 exit-127 events
// recorded as `fail` on one workspace's ledger.

/** Why a criterion was NOT evaluated. Enumerated so a reader can act: `timeout` names a knob to
 *  turn, `not-runnable` a broken criterion, `spawn` a broken instrument. */
export type NotEvaluatedCause =
  /** the criterion itself exited 3 — this repo's "I cannot evaluate this HERE" convention */
  | "declared"
  /** killed at the deadline (raise the knob named in `reason`) */
  | "timeout"
  /** the runner could not spawn a shell at all */
  | "spawn"
  /** exit 126 / 127 — the criterion's own command could not be run (not found / not executable) */
  | "not-runnable"
  /**
   * the shell could not PARSE the criterion, so it never executed a single command — the criterion
   * is malformed text, not a violated requirement. Distinct from `not-runnable` (that one reached a
   * shell and could not start its command) and from `fail` (that one ran and said no).
   * `tasks/gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv`.
   */
  | "unparsable"
  /**
   * REFUSED BEFORE EXECUTION by the criterion capability gate: the criterion is an ACTION, not a
   * reading, so no verdict about it can be obtained by running it (and re-running it forever is not
   * free). ⛔ Distinct from `not-runnable` — that one means the command WAS reached and could not
   * start; this one means it was never spawned, on purpose, by a decision recorded in `reason`.
   * `tasks/gap-criterion-side-effect-unguarded-at-write-and-execution-surface`.
   */
  | "capability";

/** exit 126 (found, not executable) / 127 (not found): the criterion never got to state anything. */
const NOT_RUNNABLE_EXIT_CODES = new Set([126, 127]);

export interface AcceptanceVerdict {
  verdict: GateVerdictKind;
  /** the cause — non-null exactly when `verdict === "not-evaluated"` */
  cause: NotEvaluatedCause | null;
  /** The reason to RECORD. For a not-evaluated verdict it is PREFIXED with the cause token
   *  (`not-evaluated (timeout): …`) so the cause travels with the reason a reader greps for —
   *  ⛔ not only in a sibling field a `grep not-runnable .quay/gate-events.jsonl` would miss. */
  reason: string;
}

/**
 * Map a REAL child-process outcome to a 3-valued verdict. THE single mapping — the goal sweep,
 * `quay goal gate`, the MCP `goal_gate` tool and the task acceptance gate all call this (or
 * `verdictFromGateCheck`) rather than re-deriving a verdict from `ok`.
 *
 * ⛔ Order matters. `timedOut` is checked before `code === null`, because a timeout ALSO reports
 * `code === null` (SIGKILL) — reading it as a spawn failure would misname the knob to turn.
 * `unparsable` is checked first of all AND before the `code === null` branch: it too reports a
 * null code (the criterion has no exit code of its own), and reading it as `spawn` would blame the
 * instrument for text the criterion's own author wrote.
 */
export function verdictFromAcceptance(r: AcceptanceResult): AcceptanceVerdict {
  if (r.ok) return { verdict: "pass", cause: null, reason: r.reason };
  const cause: NotEvaluatedCause | null = r.unparsable
    ? "unparsable"
    : r.timedOut
      ? "timeout"
      : r.code === null
        ? "spawn"
        : NOT_RUNNABLE_EXIT_CODES.has(r.code)
          ? "not-runnable"
          : r.code === 3
            ? "declared"
            : null;
  if (cause === null) return { verdict: "fail", cause: null, reason: r.reason };
  return {
    verdict: "not-evaluated",
    cause,
    reason: `not-evaluated (${cause}): ${r.reason}`.slice(0, FAILURE_REASON_MAX_CHARS),
  };
}

/**
 * The mapping for a gate CHECK's result: either the check already resolved its 3-valued verdict
 * (`kind` — the acceptance gate does, via `verdictFromAcceptance`) or it is a boolean-only check
 * (`taskCheck`-shaped: "are all ACs ticked?" has no third answer to give, so `ok → pass/fail` is
 * the COMPLETE mapping for it, ⛔ not a conflation).
 */
export function verdictFromGateCheck(r: { ok: boolean; kind?: GateVerdictKind }): GateVerdictKind {
  if (r.kind !== undefined) return r.kind;
  return r.ok ? "pass" : "fail";
}

// ── the RECORD-aware deadline resolver family MOVED to the kernel leaf ─────────────────────────
// gap-ac353-goal-store-deadline-resolver-not-kernel: `ACCEPTANCE_TIMEOUT_ENV` / `AcceptanceTimeout` /
// `resolveAcceptanceTimeout` / `timeoutKnobHint` now live in `../domain/gate-run-options.ts`, beside
// `resolveAcceptanceTimeoutMs` — the single home of the whole "acceptance timeout resolution" family.
// ⛔ Deliberately NOT re-exported from here: a re-export at the old path would keep the very
// `gate/`-split this slice removes (方法论第 2 节反搬壳原则: `gate/config/utils.ts` was deleted, not
// shimmed). Import them from the kernel directly.

// ── gate cost ledger (gap-no-criterion-records-its-own-cost-checker-cost-jsonl AC1) ───────────────────
// The GATE execution path of the checker-cost mechanism. `runAcceptance` is the single choke point
// through which EVERY gate (built-in acceptance + the workspace `gates:` it0/fixed/red-green/
// test-pass/coverage-floor factories) executes its command. Recording here covers all 14 gates with
// one hook, exactly like plugin/scripts/checker-cost.sh covers the run_static_checks path.
//
// Env-guard QUAY_COST_LEDGER=1 (set by the outer loop / a production caller): the gate cost ledger is
// written to <cwd>/.quay/checker-cost.jsonl — a gitignored runtime file. Guarded so the existing
// hermetic gate tests (which call runAcceptance directly against temp/process.cwd() roots) never
// write shared state. Best-effort: a ledger write must never fail the gate.

/** First script basename in a command string (`./plugin/scripts/x.sh` → `x.sh`), or null. */
export function gateCostName(command: string, fallback = "acceptance"): string {
  const m = String(command).match(/[\w.-]+\.(?:sh|ts|mjs)\b/);
  return m ? m[0] : fallback;
}

// The `/proc/loadavg` 1min reader this file used to declare as `gateLoadAvg` now lives in
// `../kernel/load-avg.ts` — its body was BYTE-IDENTICAL to `plugin/scripts/full-suite-runner.ts`'s
// `readLoadAvg` (and the same reading again, modulo a redundant `String(…)`, as
// `packages/quay/src/gate/engine.ts`'s `load1`) — routine `semantic-dedup-scan` finding
// `loadavg-readers`, task gap-routine-semantic-dedup-scan-loadavg-readers. The local copy (and its
// now-stale "same reading as checker-cost.sh" comment) is DELETED rather than kept as a shim: it had
// no consumer outside this file, and a wrapper here would be a standing invitation to re-inline the
// body. 硬规则 5b — 转出/删除，不复制第二份.

/** Append one {name, ms, n, load, exit, ts} line to <cwd>/.quay/checker-cost.jsonl (QUAY_COST_LEDGER=1 only). */
export function recordGateCost(cwd: string, name: string, ms: number, exit: number | null): void {
  if (process.env.QUAY_COST_LEDGER !== "1") return;
  try {
    const ledger = path.join(cwd, ".quay", "checker-cost.jsonl");
    if (!fs.existsSync(path.dirname(ledger))) return; // not a workspace root — skip, never create
    const rec = {
      name,
      ms,
      n: 0,
      load: readLoadAvg1(),
      exit: exit ?? -1,
      ts: new Date().toISOString(),
    };
    fs.appendFileSync(ledger, JSON.stringify(rec) + "\n", "utf8");
  } catch {
    // best-effort — never let the ledger fail the gate
  }
}

// ── failure attribution (gap-acceptance-runner-failure-reason-drops-criterion-stderr) ────────────────
// A criterion that exits nonzero almost always writes its OWN cause to stderr — AC-214's distinguishes
// "no evidence yet: %s" from "stale evidence: %s", and BOTH exit 1. Reporting only
// `acceptance failed (exit 1)` collapses two distinct causes (refresh mechanism never ran vs. evidence
// needs a cross-machine re-run — opposite dispositions) into one value, so the goal-round ledger carried
// 720 consecutive rounds of a red that was structurally un-attributable (hard rule ③: enumerate, don't
// boolean — same family as "a diagnostic field must keep the dimension that distinguishes causes").
//
// Bounded on purpose: a failing criterion can print an entire suite log and `reason` is persisted every
// round (`.quay/goal-round.jsonl`). 500 is not an invented threshold — `goal-driver.ts` `gateCriterion`
// ALREADY slices the reason to 500 chars, so this cap makes the runner's own cut (which MARKS itself)
// the one that takes effect instead of a silent downstream truncation.

/** Upper bound, in characters, of a whole failure `reason` (prefix + the criterion's own output). */
export const FAILURE_REASON_MAX_CHARS = 500;

/** Collapse output to a single line — `reason` is a single-line summary field, and raw control
 *  characters from a child process must not be able to reshape a log entry. */
function flattenOutput(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Which end(s) of an over-budget excerpt survive.
 *
 * `"both"` (stderr): a criterion states its cause up front (`UNMET: …` on the first line) — but the
 * Node runtime writes its OWN warnings to stderr BEFORE the criterion's output, and one
 * `MODULE_TYPELESS_PACKAGE_JSON` warning is ~430 chars, so a head-only keep can spend the whole
 * budget on runtime noise and drop the criterion's cause entirely (gap-meta-boundedexcerpt: AC-1021
 * read `"... Warning: Module type of … [truncated …]"`, i.e. the warning survived and the UNMET
 * cause did not, making UNMET-vs-crash undecidable). Keeping BOTH ends does not assume where the
 * cause sits: on short output nothing is cut, and on long output the head still carries a cause
 * stated up front while the tail carries one pushed back by the runtime preamble.
 *
 * `"tail"` (stdout): a command summarises at the tail, so the tail is kept there — PLUS any
 * self-labelling failure line, wherever it sits (see `salientFailureLines`). A multi-arm criterion
 * prints one `PASS|FAIL <arm>` line per arm and its summary LAST; both ends of a tail-only keep are
 * arm detail, so the ONE line naming the failed arm is structurally absent from the excerpt
 * (gap-meta-boundedexcerpt-2 / AC-1101: the reason said "1 fail" for three rounds without ever
 * naming the arm).
 */
type ExcerptEnds = "both" | "tail";

/**
 * A line that names a failure BY ITSELF: a multi-arm criterion's per-arm verdict (`FAIL <arm> …`),
 * TAP (`not ok 1 …`), the ✖/✗/✘ reporters. Position matters (hard rule 2) — only a line STARTING
 * with the token counts; a "FAIL" mentioned inside a PASS line's detail does not.
 */
const FAILURE_LINE = /^\s*(?:FAIL(?:ED|URE)?\b|not\s+ok\b|✖|✗|✘)/i;

/** Caps for the failure lines lifted out of the head/tail split. */
const SALIENT_MAX_LINES = 4;
const SALIENT_MAX_LINE_CHARS = 200;
const EXCERPT_SEPARATOR = " … ";

/**
 * The failure lines of `raw`, flattened, capped, in output order.
 *
 * Kept out of the head/tail budget on purpose: "which arm failed" and "how bad was it" are two
 * different questions, and the tail summary only answers the second. Extracted from the RAW text,
 * before `flattenOutput` collapses every newline — line boundaries are the only thing that makes
 * "a line that names a failure" decidable.
 */
function salientFailureLines(raw: string): string[] {
  const kept: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!FAILURE_LINE.test(line)) continue;
    const flat = flattenOutput(line);
    if (flat) {
      kept.push(
        flat.length > SALIENT_MAX_LINE_CHARS
          ? `${flat.slice(0, SALIENT_MAX_LINE_CHARS - 1)}…`
          : flat,
      );
    }
    if (kept.length === SALIENT_MAX_LINES) break;
  }
  return kept;
}

/** Bound `text` to `budget` chars, MARKING the cut rather than hiding it. */
function boundedExcerpt(
  text: string,
  source: string,
  budget: number,
  ends: ExcerptEnds,
  salient: string[] = [],
): string {
  if (text.length <= budget) return text;
  const marker = `[truncated, ${text.length} chars of ${source} omitted]`;
  if (salient.length > 0) {
    // Arm names first, then the cut marker, then the tail summary. The names get at most half the
    // room so the summary cannot be evicted by them — and when the budget cannot hold both, this
    // branch declines and the plain end-keep below takes over (never an unmarked silent cut).
    const room = budget - marker.length - EXCERPT_SEPARATOR.length * 2;
    const namesCap = Math.floor(room / 2);
    if (namesCap > 0) {
      const names = salient.join(" | ");
      const keptNames =
        names.length > namesCap ? `${names.slice(0, namesCap - 1)}…` : names;
      const tailRoom = room - keptNames.length;
      return `${keptNames}${EXCERPT_SEPARATOR}${marker}${EXCERPT_SEPARATOR}${text.slice(text.length - tailRoom)}`;
    }
  }
  if (ends === "tail") {
    const keep = Math.max(0, budget - marker.length - 4); // "… " + marker + " "
    return `… ${marker} ${text.slice(text.length - keep)}`;
  }
  const separators = 6; // " … " on both sides of the marker
  const room = Math.max(0, budget - marker.length - separators);
  // A budget too small to hold the marker plus both ends: the marker alone still says what was cut
  // (hard rule 3b — never return an unmarked silent truncation, and never pretend a cause survived).
  if (room === 0) return marker.slice(0, budget);
  const tailKeep = Math.floor(room / 2);
  const headKeep = room - tailKeep;
  return `${text.slice(0, headKeep)} … ${marker} … ${text.slice(text.length - tailKeep)}`;
}

/**
 * Fold a FAILED criterion's own output into its `reason` so the failure is attributable.
 *
 * stderr is preferred (that is where a criterion that fails writes its cause); stdout is the fallback
 * for criteria that report there. A criterion that wrote nothing says so explicitly — it must never be
 * silently indistinguishable from a reason that was simply never populated (hard rule 3b).
 *
 * stderr keeps BOTH ends (see `boundedExcerpt`): the runtime's own pre-criterion warnings can fill a
 * head-only budget, and which one of the two is noise vs. cause is not a fact this function can read.
 *
 * stdout keeps its tail summary AND every self-labelling failure line (`salientFailureLines`): a
 * multi-arm criterion's failing arm is named in the MIDDLE of its output, which neither end reaches.
 *
 * The prefix is preserved verbatim: `driver-cli-ac2-regression.test.mjs:24` matches `/FAIL — acceptance failed/`.
 */
export function withFailureOutput(
  prefix: string,
  r: { stdout?: string | null; stderr?: string | null },
): string {
  const errText = flattenOutput(String(r.stderr ?? ""));
  const outRaw = String(r.stdout ?? "");
  const outText = flattenOutput(outRaw);
  const sep = " — ";
  const budget = FAILURE_REASON_MAX_CHARS - prefix.length - sep.length;
  if (budget <= 0) return prefix.slice(0, FAILURE_REASON_MAX_CHARS);
  const body = errText
    ? boundedExcerpt(errText, "stderr", budget, "both")
    : outText
      ? boundedExcerpt(outText, "stdout", budget, "tail", salientFailureLines(outRaw))
      : "criterion wrote no output to stderr/stdout";
  return prefix + sep + body;
}

// ── a criterion the shell cannot PARSE never ran ────────────────────────────────────────────────
// `tasks/gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv`. `spawnSync(shellCmd, {shell: true})`
// hands the criterion to /bin/sh, which PARSES the text before executing any of it. A criterion
// /bin/sh cannot parse (written in another language, a stray `(`, an unterminated quote) never
// reaches a program; the shell reports its own parse failure with status 2. `verdictFromAcceptance`
// then saw `code: 2` — an ordinary nonzero exit — and recorded `fail`: "this criterion is FALSE"
// about a criterion that was never evaluated at all (hard rule 3b). Live evidence: AC-1069's
// bare-JS criterion recorded `verdict:"fail"` 6/6 rounds with reason
// `/bin/sh: 1: Syntax error: '(' unexpected`.
//
// ⛔ NOT fixed by reading status 2 as not-evaluated: `exit 2` and a failing `grep` ALSO exit 2 —
// after really running. The exit code cannot tell those apart; `sh -n` can, because it PARSES
// WITHOUT EXECUTING. So a run that came back nonzero is asked one extra question — "was this text
// ever parseable?" — which keeps the passing path at one spawn (no added cost on a pass) and is
// deterministic: no locale-dependent matching against the shell's error MESSAGE.
//
// Returns the shell's own diagnostic (folded to one line) when the criterion cannot be parsed,
// else null. A check that cannot answer (no /bin/sh, its own spawn error/deadline) also returns
// null: "the check did not run" must never be reported as "the criterion is unparsable" — that is
// the mirror half of hard rule 3b, and it keeps today's mapping intact on such a host.
function shellCannotParse(command: string, cwd: string, timeoutMs: number): string | null {
  // cmd.exe has no parse-only mode ⇒ on win32 this check is NOT EVALUATED (null, i.e. the
  // pre-existing mapping stands). Named explicitly rather than left as a silent no-op.
  if (process.platform === "win32") return null;
  const r = spawnSync("/bin/sh", ["-n", "-c", command], {
    cwd,
    timeout: timeoutMs,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.error || r.status === 0) return null;
  return flattenOutput(String(r.stderr ?? "")) || `sh -n exited ${r.status}`;
}

/**
 * Run `command` in `cwd` under a `timeoutMs` deadline.
 *
 * DIR-103-C: when `envFile` is set, it is dot-sourced before the acceptance
 * command via `sh -c ". <quoted-file> && <command>"` — the clean-shell contract
 * means no `.bashrc`/`.profile` is sourced; only the configured env file's
 * exports are visible to the acceptance command, and the remaining environment
 * is inherited from the invoking process.
 */
export function runAcceptance({ command, cwd, timeoutMs = DEFAULT_ACCEPTANCE_TIMEOUT_MS, envFile, name, timeoutKnob }: RunAcceptanceArgs): AcceptanceResult {
  // DIR-103-C: fail-closed BEFORE execution when envFile is set but missing.
  if (envFile !== undefined && !fs.existsSync(envFile)) {
    return {
      ok: false,
      code: null,
      signal: null,
      timedOut: false,
      reason: `acceptance_env file not found: ${envFile}`,
    };
  }

  // DIR-103-C: dot-source the env file so its exports are visible to the
  // acceptance command. `sh -c` sources NO shell init files — the child's
  // remaining environment is inherited from the invoking process.
  const shellCmd = envFile
    ? `. ${shQuote(envFile)} && ${command}`
    : command;

  const costName = name ?? gateCostName(command);
  const startedMs = Date.now();
  const r = spawnSync(shellCmd, {
    cwd,
    shell: true,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Gate cost ledger (AC1 — the gate execution path): every gate command records
  // {name, ms, n, load, exit} on exit. Guarded by QUAY_COST_LEDGER=1 + a .quay cwd.
  recordGateCost(cwd, costName, Date.now() - startedMs, r.status);

  // ETIMEDOUT first — the hanging-command branch, unambiguous.
  if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
    return {
      ok: false,
      code: null,
      signal: "SIGKILL",
      timedOut: true,
      // DIR-046-C: name the actual knob to raise, not just the fact of the
      // timeout — this is the exact discoverability gap session 8b74052c hit
      // (the user spent ~15min grepping installed source for the env var).
      // ⛔ `timeoutKnob` is per-CALLER-PATH: the default wording is the task
      // gate's, and a goal caller passes its own (see the field's doc comment).
      reason: `acceptance timed out after ${timeoutMs}ms (killed) — ${timeoutKnob ?? "raise gates.yml timeoutMs / --timeout"}`,
    };
  }
  // Any other spawn error (e.g. bad cwd / unrunnable shell).
  if (r.error) {
    return {
      ok: false,
      code: null,
      signal: r.signal ?? null,
      timedOut: false,
      reason: `acceptance failed to spawn: ${r.error.message}`,
    };
  }
  // Normal exit: status 0 passes, anything else fails — UNLESS the shell never PARSED the
  // criterion, in which case no verdict about the criterion exists to report (`shellCannotParse`).
  const ok = r.status === 0;
  if (!ok) {
    const parseError = shellCannotParse(shellCmd, cwd, timeoutMs);
    if (parseError !== null) {
      return {
        ok: false,
        // ⛔ `null`, not the shell's 2: the CRITERION has no exit code — reporting the shell's
        // parse failure as the criterion's exit is what made this indistinguishable from `exit 2`.
        code: null,
        signal: null,
        timedOut: false,
        unparsable: true,
        reason: `criterion not parseable by the shell — it never ran (sh -n: ${parseError})`.slice(
          0,
          FAILURE_REASON_MAX_CHARS,
        ),
      };
    }
  }
  return {
    ok,
    code: r.status,
    signal: r.signal ?? null,
    timedOut: false,
    reason: ok
      ? "acceptance passed (exit 0)"
      : withFailureOutput(
          `acceptance failed (exit ${r.status}${r.signal ? `, signal ${r.signal}` : ""})`,
          r,
        ),
  };
}

// DIR-103-A (M223): dry-run capture sibling — mirrors coverage-floor.ts's
// spawnSyncCapture: runs the acceptance command and captures the FULL
// stdout/stderr text. `runAcceptance` keeps only a bounded excerpt of that
// output (and only on failure, folded into `reason`) — it still does not expose
// the text as a field. A tiny sibling rather than changing `runAcceptance`'s
// return shape (the codebase's explicit choice, per the DIR-103-A task
// Proposal).

export interface AcceptanceCaptureResult {
  /** combined stdout+stderr text (the whole point of a dry-run) */
  output: string;
  /** exit code, or null on timeout/spawn-error */
  code: number | null;
  /** signal name, or null */
  signal: string | null;
  /** true when the command was killed at the timeout deadline */
  timedOut: boolean;
  /** spawn-error message, or null */
  error: string | null;
  /**
   * true ⇔ the shell could not PARSE the command, so it never executed and `code` is `null`
   * (`shellCannotParse`). The same distinction `AcceptanceResult.unparsable` carries, on the
   * capture surface — a dry-run must not report "the criterion exited 2" about text that was
   * never run. `tasks/gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv`.
   */
  unparsable: boolean;
}

/**
 * Run `command` in `cwd` under a `timeoutMs` deadline, capturing stdout/stderr
 * text (unlike `runAcceptance`, which keeps only a bounded failure excerpt).
 * Mirrors coverage-floor.ts's `spawnSyncCapture` exactly.
 */
export function runAcceptanceCapture({ command, cwd, timeoutMs = DEFAULT_ACCEPTANCE_TIMEOUT_MS }: RunAcceptanceArgs): AcceptanceCaptureResult {
  const r = spawnSync(command, {
    cwd,
    shell: true,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  // ETIMEDOUT first — the hanging-command branch, unambiguous.
  if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
    return { output: "", code: null, signal: null, timedOut: true, error: null, unparsable: false };
  }
  // Any other spawn error (e.g. bad cwd / unrunnable shell).
  if (r.error) {
    return { output: "", code: null, signal: null, timedOut: false, error: r.error.message, unparsable: false };
  }
  // Normal exit: capture combined stdout+stderr. A nonzero status is the shell's own parse
  // failure, not the command's exit, when the text was never parseable (see `shellCannotParse`).
  const output = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  if (r.status !== 0 && shellCannotParse(command, cwd, timeoutMs) !== null) {
    return { output, code: null, signal: null, timedOut: false, error: null, unparsable: true };
  }
  return {
    output,
    code: r.status,
    signal: r.signal ?? null,
    timedOut: false,
    error: null,
    unparsable: false,
  };
}

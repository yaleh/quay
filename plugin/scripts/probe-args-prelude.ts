// probe-args-prelude.ts — the ONE help / usage-error / timeout prelude shared by the probe CLIs,
// layered on `gate-script-base.ts`'s `parseArgs` (task
// gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5; routine `semantic-dedup-scan`,
// concept `semantic-dedup-scan|probe-parseargs-prelude-x5`, runId `semantic-dedup-scan-1798025933549`).
//
// ── THE DUPLICATION THIS REPLACES ────────────────────────────────────────────────────────────────
// Five probes (codebuddy-{compat,mcp-path,skill-delivery}-probe.ts,
// agy-{compat,mcp-path}-probe.ts) already delegate the flag grammar to `baseParseArgs`, but each
// hand-copied the same three-step prelude AROUND it — and the copies had drifted:
//   • `--help`      : four `process.exit(0)`, one `throw new ParseExit(0)` (the skill-delivery probe
//                     needs the process alive because its report can be tens of KB on a PIPE);
//   • usage error   : four `process.exit(2)`, one `throw new ParseExit(2)`;
//   • timeout       : defaults 120 / 180 (the six-arm skill probe legitimately runs longer) and the
//                     two agy probes had NO positive-number guard at all (`--timeout 0` or `--timeout
//                     abc` flowed into `timeoutMs` as 0 / NaN).
// The prelude is one concept with caller-chosen PARAMETERS (default timeout, exit sink, usage text),
// not five implementations — so it lives here once and the probes keep only their own flag specs and
// argument mapping (硬规则 5b: fixing one copy leaves its siblings drifting).
//
// ⛔ THREE ARMS ARE ONE CONTRACT, not independent options: every probe gets the same `--help`
// (usage text to stdout, exit 0, no business side effect), the same usage-error report (stderr
// `<program>: <message>`, usage text to stdout, exit 2), and the same `--timeout` reading (absent ⇒
// the caller's default, present ⇒ a FINITE POSITIVE number of seconds, otherwise exit 2). A probe
// that needs a different exit MECHANISM passes an exit sink; it does not re-implement the policy.

import { parseArgs as baseParseArgs, stringFlag, type FlagSpec } from './gate-script-base.ts';

/** Leave the process with `code`. Defaults to `process.exit`; a probe whose stdout payload can be
 *  truncated by an early exit (async PIPE writes) passes a THROWING sink instead and unwraps it in
 *  `main()` (see `throwProbeParseExit`). */
export type ProbeExit = (code: number) => never;

/** The throwing exit sink's sentinel. `main()` catches it, returns `.code`, and lets the event loop
 *  drain — the same 0/2 exit codes, without the "write to stdout, then kill the process" class that
 *  `plugin/test/stdout-pipe-exit-guard.test.mjs` ratchets. */
export class ProbeParseExit extends Error {
  readonly code: number;
  constructor(code: number) {
    super(`probe-parse-exit ${code}`);
    this.name = 'ProbeParseExit';
    this.code = code;
  }
}

/** The shared throwing sink: `parseProbeArgs(argv, { exit: throwProbeParseExit, ... })`. */
export const throwProbeParseExit: ProbeExit = (code) => {
  throw new ProbeParseExit(code);
};

export interface ProbeArgsSpec {
  /** Program name — used as the synthetic argv[0] sentinel AND as the stderr message prefix. */
  program: string;
  /** The one-line flag spec handed to `baseParseArgs` (its own `usage` field). */
  usage: string;
  /** The full multi-line usage text printed on `--help` and on a usage error. */
  usageText: () => string;
  /** The probe's own flag table. */
  flags: Record<string, FlagSpec>;
  /** Default seconds for `--timeout` when the flag is absent (default: 120). */
  defaultTimeoutSec?: number;
  /** The timeout flag name (default: `timeout`). */
  timeoutFlag?: string;
  /** How to leave on `--help` / a usage error / a bad timeout (default: `process.exit`). */
  exit?: ProbeExit;
}

export interface ProbeArgs {
  /** Parsed flag values, keyed without the leading `--`. */
  flags: Record<string, string | boolean>;
  /** Positional args left after flag parsing (the probes reject any — `minArgs: 0` + none allowed). */
  args: string[];
  /** `--timeout` as a finite positive number of seconds (caller's default when absent). */
  timeoutSec: number;
}

/**
 * Run the shared prelude and return the parsed flags plus the validated timeout.
 *
 * Three-valued where it matters: the ABSENCE of `--timeout` yields the caller's default, while a
 * PRESENT but unusable value (`0`, a negative, `NaN`, `Infinity`) exits 2 with the flag named — a
 * probe must never silently run with a 0/NaN timeout ms (that reads as "measured" while it measured
 * nothing).
 */
export function parseProbeArgs(argv: readonly string[], spec: ProbeArgsSpec): ProbeArgs {
  const exit = spec.exit ?? ((code: number): never => process.exit(code));
  const parsed = baseParseArgs(['node', spec.program, ...argv], {
    minArgs: 0,
    usage: spec.usage,
    help: 'return',
    errors: 'return',
    unknown: 'reject',
    flags: spec.flags,
  });

  if (parsed.help) {
    process.stdout.write(spec.usageText());
    exit(0);
  }

  const usageError =
    parsed.error?.replace(/^unknown argument: /, 'unknown argument ') ??
    (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : undefined);
  if (usageError) {
    process.stderr.write(`${spec.program}: ${usageError}\n`);
    process.stdout.write(spec.usageText());
    exit(2);
  }

  const timeoutFlag = spec.timeoutFlag ?? 'timeout';
  const rawTimeout = stringFlag(parsed.flags, timeoutFlag);
  const timeoutSec = rawTimeout === undefined ? (spec.defaultTimeoutSec ?? 120) : Number(rawTimeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${spec.program}: --${timeoutFlag} must be a positive number of seconds\n`);
    exit(2);
  }

  return { flags: parsed.flags, args: parsed.args, timeoutSec };
}

// argv-record-lib.ts — the ONE loose `Record<string, string>` argv scanner for plugin/scripts.
//
// WHY THIS MODULE EXISTS: the semantic-dedup-scan routine kept re-finding ONE identical loose argv
// scanner in two plugin/scripts carriers —
//   plugin/scripts/rework-predictors.ts        (private `parseArgv`)
//   plugin/scripts/runtime-usage-inventory.ts  (private `parseArgv`)
// The same pair was filed across at least eight scan rounds under different findingIds
// (`parseargv-rework-runtimeusage` 2026-10-10, `parse-argv-two-identical-records` 2026-10-22,
// `cli-parseargv` 2026-10-24, `record-of-flags-parsers` 2026-11-07, `parseargv-diverged`
// 2026-12-05, and the filing this task answers, `parseargv-six-contracts`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1797167444623`, concept_key
// `semantic-dedup-scan|parseargv-six-contracts`) — while the carriers stayed untouched. The task's
// requested action is exact: "extract the one identical string-record loop and leave the four domain
// dispatchers alone."
//
// ⛔ WHAT THIS IS *NOT*: `parseArgs` under another name. The four other `parseArgv` sites the last
// finding grouped in are DOMAIN DISPATCHERS, deliberately left alone:
//   · plugin/scripts/codex-plugin-package.ts      — takes flagsWithValues + aliases ⇒ ArgMap
//   · plugin/scripts/cross-machine-verify.ts      — takes defaultRoot ⇒ typed Opts
//   · plugin/scripts/task-granularity-advice.ts   — collects MULTI-VALUES (Map<string, string[]>)
//   · packages/quay/src/fan-in/ff-merge.ts        — returns typed FfMergeArgs
// and `packages/quay/src/cli/flags.ts#parseFlags` / `plugin/scripts/gate-script-base.ts#parseArgs`
// are spec-driven parsers with DIFFERENT input languages (repeated flags accumulate into arrays;
// unknown flags are declared/rejected; `--help` exits). Folding these two loose scanners onto either
// would change what they accept — a behavior change, not an extraction. This module is only the
// loose scanner, with the semantics both carriers already had.
//
// CONTRACT (pinned by both carriers' call sites AND by `plugin/test/argv-record-lib.test.mjs`):
//   · a token not starting with `--` is IGNORED (positionals are not this scanner's business);
//   · `--key=value`      ⇒ out["key"] = "value"   (`=` is split at the FIRST occurrence);
//   · `--key value`      ⇒ out["key"] = "value"   (only when the next token does not start with `--`);
//   · `--key` (no value) ⇒ out["key"] = "true";
//   · a repeated key is LAST-WINS (a plain string record cannot carry two values);
//   · ⛔ an unknown `--flag` is ACCEPTED into the record — callers read only the keys they know, so
//     this is the loose contract, not the strict one. Do NOT "harden" it here: the two carriers'
//     documented `--help`-as-a-flag behavior depends on it.
//
// The standing guard: `plugin/test/argv-record-lib.test.mjs` scans the probe's OWN surfaces
// (`plugin/scripts/*.ts|mjs|js` + `packages/*/src`, comment-masked so a mention cannot satisfy it)
// for a function body carrying this scanner's fingerprint and asserts the carrier set is exactly
// this file. A private copy reappearing anywhere reds that test; the routine therefore cannot
// simply re-find the same pair on its next pass.

/**
 * Scan a loose `--key=value` / `--key value` / `--flag` argv into a flat string record.
 *
 * See the module header for the contract. Callers own their own `--help` handling (this scanner
 * merely records `help: "true"`) and their own defaults for absent keys.
 */
export function parseStringRecordArgv(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const eq = key.indexOf("=");
    if (eq !== -1) out[key.slice(0, eq)] = key.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out[key] = argv[++i];
    else out[key] = "true";
  }
  return out;
}

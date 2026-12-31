// gate-script-base.ts — shared framework primitives for TypeScript gate scripts.
// Import the functions/classes you need from this module.
//
// Usage:
//   import { parseArgs, flagValue, stringFlag, readFrontmatter, emitPass, emitFail, emitNotEvaluated, emitVerdict, requireArg, isDirectEntry, git, gitLastCommitForPath } from "./gate-script-base.ts";

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { git as runGit } from "./git-runner.ts";
// The ONE "plain record" narrowing (kernel leaf, finding `asrecord-pair`, routine `semantic-dedup-scan`).
// Reached through the plugin-side re-export, ⛔ not `../../packages/…` directly: this file is SHIPPED
// to a flat remote $HOME by develop-deliver-tgz.sh, where only `./plain-record.ts` (the shipped
// kernel leaf's basename) resolves. See plugin/scripts/plain-record.ts.
import { isPlainRecord } from "./plain-record.ts";

// ── Types ───────────────────────────────────────────────────────────────────────────────────────────

export interface FlagSpec {
  type: "string" | "boolean" | "string[]";
  description?: string;
  /**
   * `type: "string[]"` ONLY. GREEDY: one occurrence consumes EVERY consecutive following token that
   * is not itself a `--flag` (`--files a b c` ⇒ `["a","b","c"]`) — the "one flag, N values" shape.
   * Default (arity-1): one value per occurrence, so a REPEATED flag accumulates
   * (`--pat a --pat b` ⇒ `["a","b"]`). Ignored for the other types.
   *
   * ⛔ The two arms differ on ONE input, deliberately: greedy STOPS at a `--flag`, arity-1 takes the
   * next token unconditionally — exactly the rule a scalar `type: "string"` flag has always had here
   * (`--flag --other` ⇒ `flag = "--other"`). That is not tidiness; each arm has to reproduce the
   * input language of the callers it absorbed, or folding them would change what they accept.
   */
  greedy?: boolean;
}

export interface CliSpec {
  /** Minimum number of positional args required (default: 1). */
  minArgs?: number;
  /** Usage string for error messages, e.g. "<task-file> [<task-file> ...]". */
  usage: string;
  /** Named flags accepted by this command. */
  flags?: Record<string, FlagSpec>;
  /**
   * Reject an UNRECOGNIZED `--flag` (stderr `unknown argument: --<flag>`, exit 2) instead of
   * accepting it as an undeclared string flag. Default false, so no existing caller's input
   * language changes; see the parseArgs block below for why the default is not strict.
   *
   * Kept as the boolean spelling of `unknown: "reject"` (its pre-existing meaning); when both are
   * given, `unknown` wins (it is the finer-grained form and the only one that can say "skip").
   */
  strict?: boolean;
  /**
   * What to do with an UNRECOGNIZED `--flag`:
   *   · "accept" (default) — pre-existing behavior: keep it as an undeclared string flag.
   *   · "reject" — stderr `unknown argument: --<flag>`, exit 2 (≡ `strict: true`).
   *   · "skip"   — DROP the token and consume NOTHING after it. This is for the ARGV-SINK caller
   *                (a script that forwards its own argv to a subprocess — `test.sh` → this → `node
   *                --test`): an unknown flag's VALUE must not be eaten as though it were the
   *                unknown flag's own value, because the token after it belongs to the real
   *                consumer. `"accept"` cannot express this: measured, it reads
   *                `["--bogus","--json"]` as `{bogus: "--json"}` and silently LOSES `--json`.
   *
   * ⛔ IN-TREE SPECS MUST DECLARE THIS KEY (or `strict`) EXPLICITLY. Leaving it out is not a neutral
   * omission: it opts into `"accept"`, whose value-eating is indistinguishable from a correct run
   * (finding `parse-args-default-accept`, runId `semantic-dedup-scan-1796348300198`). The default is
   * kept only for out-of-tree callers; `plugin/test/gate-script-base-adoption.test.mjs` reds a spec
   * under plugin/scripts that omits it.
   */
  unknown?: "accept" | "skip" | "reject";
  /**
   * How a USAGE ERROR (unrecognized flag under `unknown:"reject"` / too few positional args) is
   * reported. "exit" (default) = the shared contract: message to stderr, exit 2. "return" = set
   * `ParsedArgs.error` and return WITHOUT exiting, so a caller that owns its own exit code (or must
   * not kill the process) can report it itself. Only the two usage-error paths consult this — a
   * `--help` arm is governed by `help` alone.
   */
  errors?: "exit" | "return";
  /**
   * How `--help` / `-h` is handled. "exit" (default) = the shared contract: print usage to stdout,
   * exit 0, no business side effect. "return" = set `ParsedArgs.help = true` and return WITHOUT
   * exiting, so a caller that owns a richer multi-line help text (or must not kill the process)
   * can print it and return on its own. See the parseArgs block for why this mode exists.
   */
  help?: "exit" | "return";
}

export interface ParsedArgs {
  /** Positional (non-flag) args. */
  args: string[];
  /** Flag values keyed by flag name (without leading --). */
  flags: Record<string, string | boolean>;
  /**
   * `type: "string[]"` flag values, keyed by flag name (without leading --). An ABSENT key means
   * "not supplied" and is distinct from a present-but-empty array (a greedy flag with no values) —
   * the same three-valued reading `flags` gives for strings (硬规则 3b).
   */
  lists?: Record<string, string[]>;
  /**
   * True iff `spec.help === "return"` and argv carried `--help`/`-h`. Absent on the exit path (which
   * never returns) and on every normal run — so a caller reads it as `help === true`, never as a
   * three-valued "did help happen / could I not tell".
   */
  help?: boolean;
  /**
   * Set IFF `spec.errors === "return"` and a usage error was found; absent on every successful parse
   * (so `error === undefined` is "parsed fine", never "could not tell"). The message is the same one
   * the exit path writes to stderr, WITHOUT the trailing newline.
   */
  error?: string;
}

// ── helpExit ────────────────────────────────────────────────────────────────────────────────────────
// Print a usage line to stdout and exit 0 — the single `--help` contract shared by every checker
// (gap-help-contract-incompatible-behaviors): usage FIRST, exit 0, NO business side effect. Call this
// BEFORE any argument parsing / repo-root resolution / file write; a checker that reaches its own
// full-check logic on `--help` violates the contract (it silently runs — or worse, appends to a
// history/ledger file, as measure-trend-check did to .quay/measure-history.jsonl).
export function helpExit(usage: string): never {
  process.stdout.write(usage.endsWith("\n") ? usage : usage + "\n");
  process.exit(0);
}

// ── parseArgs ──────────────────────────────────────────────────────────────────────────────────────
// Parse CLI arguments according to a spec. Flags are parsed as --name value or --name=value (string),
// or --name alone (boolean). Positional args are everything else.
//
// `--help` / `-h` anywhere in argv ⇒ print usage to stdout and exit 0 (the shared contract above),
// evaluated BEFORE the minArgs failure path so `--help` never reads as a missing-arg error.
// Otherwise exits with code 2 and a usage message if fewer than minArgs positional args are provided.
//
// `spec.help: "return"` REPLACES the `--help`/exit arm with a non-exiting one: `--help` sets
// `result.help = true` and returns immediately (still BEFORE minArgs, same rule), leaving the
// process alive for the caller to print its OWN usage and return. This exists because the exit-only
// `--help` was the single blocker named by a `semantic-dedup-scan` pass (.quay/routine-findings.jsonl
// finding `parse-args-handrolled-variants`, runId `semantic-dedup-scan-1791536153223`, suggestedAction
// "merge — give the shared parser a non-exiting help mode"): `plugin/scripts/perfile-failure-rate.ts` / `psi-window-join.ts` /
// `psi-failure-correlation-check.ts` each carry a private if/else flag loop that sets `help:true` and
// lets `main()` print a multi-line usage, and they COULD NOT adopt this parser while it killed the
// process on a flag they handle themselves. What the mode does NOT change: the exit path stays the
// default (so every caller that already relied on `--help` ⇒ exit 0 keeps that byte-for-byte), and
// `minArgs` is never enforced on the return path (help is not a missing-arg error in either mode).
//
// WHY `strict` EXISTS — a semantic-dedup-scan pass (.quay/routine-findings.jsonl, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1790503843524`, finding `parseargs-local-copies`,
// verdict `divergent-implementation`) counted 21 files under plugin/scripts declaring a private
// `parseArgs`, of which only 3 imported this one, and named the axes they diverge on as "argv
// slicing, unknown-arg handling and missing-value shape".
//
// MEASURED (not assumed) for the unknown-arg axis, with this spec `{minArgs:0, flags:{root,json}}`:
//     parseArgs(["node","s","--bogus"], spec)  ⇒  { args: [], flags: { bogus: "" } }   exit 0
// i.e. this function SILENTLY ACCEPTS a flag it was never told about, while every one of those 21
// private copies rejects it (throw / exit 2 / an `error` field). That asymmetry is why the copies
// could not converge here: adopting the base as-is would have DELETED their unknown-arg guard, and a
// typo'd `--rrot /tmp` would then fall through to the caller's `?? default` — the substitution of a
// value the user never supplied, which is exactly the failure mode 硬规则 3b forbids ("读不懂" must
// not come back shaped like "合格"). `strict` restores the guard as an OPT-IN, so the three existing
// call sites (enum-surface-parity-check / prepare-admission-check / proposal-convergence — none of
// which passes a `strict` key) keep their input language byte-for-byte.
//
// THE CAPABILITIES THAT BLOCKED THE RESIDUAL SET ARE NOW IN THE SPEC, as opt-in keys — the same
// shape `strict` took, so every existing caller's input language stays byte-for-byte:
//   • `type: "string[]"` (`greedy` or arity-1) — the GREEDY form is what checked-in-write-check.ts
//     needs (`--files a b c`); measured before this change, the parser read `files:"a"` and leaked
//     `b`,`c` into `args`, i.e. folding that caller would have silently dropped 2 of 3 input files
//     from the judgement. The arity-1 form is what a REPEATED flag needs (suite-scheduler's
//     `--test-name-pattern a --test-name-pattern b`), which the single-valued `flags` map cannot
//     express at all (last write wins).
//   • `errors: "return"` — `spec.help: "return"` covered ONLY the `--help` arm; the two usage-error
//     paths (unknown flag under `reject`, minArgs) still owned `process.exit(2)`, so a caller that
//     reports the error itself and returns its own exit code (start-drivers.ts) could not fold in.
//   • `unknown: "accept" | "skip" | "reject"` — `strict: boolean` could only say two of the three.
//     `"skip"` is the ARGV-SINK case (suite-scheduler.ts receives test.sh's pass-through argv), where
//     the tokens after an unknown flag belong to the real consumer.
// Filed as semantic-dedup-scan finding `parseargs-handrolled-residuals` (runId
// `semantic-dedup-scan-1791631645924`, verdict `divergent-implementation`, suggestedAction `unify`),
// which named exactly the four residual carriers those keys absorb.
//
// STATE OF THE FAMILY (measured 2026-10-23, finding `parseargs-seven-forked-loops`, runId
// `semantic-dedup-scan-1792752400273`): 22 module-level `parseArgs` declarations remain under
// plugin/scripts — this export, 21 thin adapters that CALL it, and ZERO hand-rolled token loops. The
// seven loops that finding still counted (ac69-slot-queue-gap-check / defect-latency-pair /
// loadbearing-test-gate / outer-anchor-check / peer-identity-probe / slice-readings / suite-lpt-order)
// needed no new spec key: the keys above were already sufficient, they simply had not migrated.
// `plugin/test/gate-script-base-adoption.test.mjs` holds the family-wide ratchet (a NEW bypassing
// parser reds it without anyone updating a list), so this comment's number is re-derivable, not
// asserted.
//
// THE `unknown` KEY IS NOW DECLARED BY EVERY IN-TREE SPEC (finding `parse-args-default-accept`, runId
// `semantic-dedup-scan-1796348300198`, verdict `divergent-implementation`). Six adapters omitted it
// (perfile-failure-rate / psi-window-join / self-report-vocab-check / psi-failure-correlation-check /
// workflow-invariant-ownership / workflow-metadata-conformance) and therefore inherited `"accept"`,
// the mode in which a typo'd `--flag VALUE` is stored as an undeclared flag AND VALUE is consumed as
// its value — the run then substituted a default the user never supplied (硬规则 3b). They now declare
// `unknown: "reject"`. Measured before/after on this tree: 29 `baseParseArgs(...)` call sites under
// plugin/scripts, 6 omitting the key before, 0 after (28 explicit `unknown:` + 1 `strict: true`).
// The `"accept"` DEFAULT is kept for backward compatibility (this parser is exported and out-of-tree
// callers exist), which is why the explicitness has to be pinned by a ratchet rather than by flipping
// the default: the same test file's family-wide scan reds a NEW spec that omits the key.
export function parseArgs(argv: string[], spec: CliSpec): ParsedArgs {
  const result: ParsedArgs = { args: [], flags: {} };
  const raw = argv.slice(2);
  const flagDefs = spec.flags || {};
  const unknownMode = spec.unknown ?? (spec.strict ? "reject" : "accept");

  const scriptName = path.basename(argv[1] || "script");
  if (raw.includes("--help") || raw.includes("-h")) {
    if (spec.help === "return") {
      // Non-exiting help mode: return BEFORE minArgs (a `--help` with no positionals is never a
      // missing-arg error — the same rule the exit path keeps by exiting first). Nothing is parsed
      // onto the result: the caller is expected to print its own usage and return on `help === true`.
      result.help = true;
      return result;
    }
    helpExit(`usage: ${scriptName} ${spec.usage}`);
  }

  /** The single usage-error door: `errors:"return"` hands the message back, the default exits 2. */
  const usageError = (message: string): ParsedArgs => {
    if (spec.errors === "return") {
      result.error = message;
      return result;
    }
    console.error(message);
    process.exit(2);
  };

  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    if (a.startsWith("--")) {
      const eqIdx = a.indexOf("=");
      const name = eqIdx >= 0 ? a.slice(2, eqIdx) : a.slice(2);
      const def = flagDefs[name];
      if (!def && unknownMode === "reject") return usageError(`unknown argument: --${name}`);
      // ARGV SINK: drop the token and consume NOTHING after it — the very next token belongs to
      // whatever consumes the pass-through argv (it is not this unknown flag's value).
      if (!def && unknownMode === "skip") continue;
      if (def?.type === "boolean") {
        result.flags[name] = true;
      } else if (def?.type === "string[]") {
        if (!result.lists) result.lists = {};
        const list = (result.lists[name] ??= []);
        // `--flag=v` names exactly one value even for a greedy flag (the `=` form is the explicit
        // single-value spelling); greediness is about the SPACE form's token run.
        if (eqIdx >= 0) list.push(a.slice(eqIdx + 1));
        else if (def.greedy) {
          while (i + 1 < raw.length && !raw[i + 1]!.startsWith("--")) list.push(raw[++i]!);
        } else if (i + 1 < raw.length) list.push(raw[++i]!);
      } else if (eqIdx >= 0) {
        result.flags[name] = a.slice(eqIdx + 1);
      } else if (i + 1 < raw.length) {
        result.flags[name] = raw[++i]!;
      } else {
        result.flags[name] = "";
      }
    } else {
      result.args.push(a);
    }
  }

  const minArgs = spec.minArgs ?? 1;
  if (result.args.length < minArgs) {
    return usageError(`Usage: ${scriptName} ${spec.usage}`);
  }

  return result;
}

// ── flagValue ───────────────────────────────────────────────────────────────────────────────────────
// Read ONE `--flag <value>` pair out of an already-sliced argv (callers pass `argv.slice(2)` — the
// positional args, NOT the whole `process.argv`). Returns the token following `name`, or `undefined`
// when `name` is absent, is the last token with no value after it (`prog --verbose`), or is followed
// by another FLAG rather than a value (`prog --root --json`).
//
// WHY THIS EXPORT EXISTS — it is an extraction, not a new idea. A `semantic-dedup-scan` pass
// (.quay/routine-findings.jsonl, routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1789723686226`,
// finding `arg-parsing-helper-family`, verdict `real-duplication`, suggestedAction `extract`) found
// ~60 private copies of this idiom across plugin/scripts under 9 spellings (getArgValue / argValue /
// getFlagValue / parseArg / flagVal / …) and noted that THIS file, imported by the whole checker
// surface, exported no arg helper for them to converge on. Every copy carried the SAME
// `indexOf(name)` + "next token" algorithm; they differed only in trivia (ternary vs early-return,
// typed vs untyped) EXCEPT at one input where the trivia is load-bearing — an EMPTY-STRING value
// (`prog --flag ""`):
//   • `""`          — the majority form: `idx === -1 ? undefined : args[idx + 1]`
//   • `undefined`   — the falsy form:  `idx !== -1 && argv[idx + 1] ? argv[idx + 1] : undefined`
// The falsy form is RETIRED here rather than preserved, because its only effect is that a value the
// user DID pass reads as absent, and the caller's `?? default` then silently substitutes the
// default for it (硬规则 3b: "读不懂" 不得伪装成 "没给"). A caller that wants that reading must say
// so at its own call site (`flagValue(args, "--x") || undefined`) instead of inheriting it from a
// private copy. See plugin/test/gate-script-base.test.mjs for the control that pins the two apart.
//
// SECOND ROUND (same routine, runId `semantic-dedup-scan-1798285183206`, finding `flagvalue-dup`,
// verdict `real-duplication`, suggestedAction `merge`): two copies of a STRICTER body survived after
// the extraction — `next === undefined || next.startsWith("--") ? undefined : next` in
// coldstart-warmup-carrier.ts and semantic-warmup-coordinator.ts. They differ from the first-round
// body at exactly ONE input: a flag-LOOKING token in value position (`prog --root --json`), where the
// copies said "no value" and the extracted body returned `"--json"` — which those two callers then
// handed to `path.resolve()` as if the user had named such a directory (硬规则 3b: 「读不懂」不得伪装成
// 「读到了一个值」). The copies' reading WINS and now lives HERE, so deleting them is semantics-neutral
// at those two sites and a strict tightening at the other 365 `flagValue(` call sites (378 across
// plugin/scripts + packages + scripts, minus the 13 the two carriers had). A value that genuinely
// starts with `--` must be spelled `--flag=value` through parseArgs(), never as the space form.
//
// ⛔ What this helper deliberately does NOT do:
//   • It does NOT accept the `--flag=value` spelling. No copy it replaces did either (`indexOf`
//     matches the exact token `--flag`), so gaining the `=` form here would change every caller's
//     input language at once. Use parseArgs()'s spec-driven path where `=` must be supported.
//   • It does NOT read a flag-LOOKING token (`--…`) as a value — the SECOND ROUND rule above. A value
//     that GENUINELY starts with `--` is not expressible in the space form at all; use parseArgs()'s
//     `--flag=value` spelling for it rather than having every caller re-roll a private exception.
//   • It does NOT treat a missing value as an error. Pair it with requireArg() when an absent value
//     must be a usage error (exit 2) rather than a silent fallback.
//   • It is NOT the arity-1 `argvFlag(name)` shape: the callers that read `process.argv` directly
//     now write `flagValue(process.argv, name)`, so the token source stays visible at the call site.
export function flagValue(argv: readonly string[], name: string): string | undefined {
  const idx = argv.indexOf(name);
  if (idx === -1) return undefined;
  const next = argv[idx + 1];
  return next === undefined || next.startsWith("--") ? undefined : next;
}

// ── stringFlag ──────────────────────────────────────────────────────────────────────────────────────
// Narrow ONE entry of an ALREADY-PARSED `ParsedArgs.flags` record to a string, or `undefined` when the
// flag was absent or was declared `type: "boolean"`. The companion to flagValue: flagValue reads a
// token out of RAW argv, stringFlag reads a value out of parseArgs()'s typed result — the two halves of
// the same "give me this flag's string, or nothing" question, at the two different stages a caller can
// be at.
//
// WHY THIS EXPORT EXISTS — it is an extraction, not a new idea. A `semantic-dedup-scan` pass
// (.quay/routine-findings.jsonl, routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1797055050918`,
// finding `string-flag-x4`, concept_key `semantic-dedup-scan|string-flag-x4`, verdict `real-duplication`)
// found this body byte-identical in FOUR probes — agy-compat-probe / agy-mcp-path-probe /
// codebuddy-compat-probe / codebuddy-mcp-path-probe — each declaring a private `const stringFlag =
// (name) => …` closure over its own `parsed.flags`. All four ALREADY imported this module, so the shared
// home existed and the copies were pure maintainability debt. The closure's arity-1 shape existed only
// to close over `parsed`; making `flags` the FIRST parameter keeps the token source visible at the call
// site (`stringFlag(parsed.flags, "timeout")`) — the same contract flagValue states for `process.argv`.
//
// ⛔ What this helper deliberately does NOT do:
//   • It does NOT coerce a boolean `true` to a string, and it does NOT fall back to `""`. `typeof value
//     === "string"` is the whole rule: an absent flag and a boolean flag BOTH read as `undefined`, and
//     it is the caller's job to say what that means (a `?? default`, a usage error, …). 硬规则 3b —
//     "读不懂" 不得伪装成 "没给", and nothing here may invent a value the user did not pass.
//   • It is NOT `packages/quay/src/cli/task-log.ts`'s `stringFlag(v: unknown): string | null`. That one
//     is arity-1, takes a VALUE rather than a flags record, and answers `null`; it also sits on the
//     product side of the package boundary, which must not import plugin/scripts.
//   • It is NOT `shell-exec-bench.ts`'s `str(name)` — the one other `parsed.flags[...]` narrower left
//     under plugin/scripts (硬规则 5b sweep below). That one reads
//     `typeof v === "string" && v.length > 0 ? v : undefined`, i.e. it treats a passed-but-EMPTY
//     `--root ""` as ABSENT so a later guard can turn it into a usage error. Folding it in here would
//     silently retarget that guard (`stringFlag` answers `""`, which is truthy enough to pass the
//     emptiness check) — a different contract, deliberately left alone.
//
// 硬规则 5b sweep — the same idiom grepped across `plugin/scripts/*.ts` (comment-blanked via
// `codeOnlyText`, 硬规则 2), after this extraction:
//   • `const value = <x>.flags[name]; return typeof value === 'string' ? value : undefined` ⇒ 1 hit,
//     this file. The four former carriers are gone.
//   • `parsed.flags[...]` (any narrower over the same parseArgs output) ⇒ 2 hits: this file and
//     `shell-exec-bench.ts:1129` (the `str` above — different contract, NOT folded).
//   • `typeof <x> === 'string' ? <x> : undefined` (the generic narrow, any source value) ⇒ 10 hits.
//     The other eight narrow a value that did not come from a flags record, so they are a different
//     concept; recorded, NOT folded.
// ⛔ If a later round rules any of those IS the same concept, this list is where that sweep starts.
export function stringFlag(
  flags: Readonly<Record<string, string | boolean | undefined>>,
  name: string,
): string | undefined {
  const value = flags[name];
  return typeof value === 'string' ? value : undefined;
}

// ── resolveRoot ─────────────────────────────────────────────────────────────────────────────────────
// Resolve a caller-supplied `--root <dir>` value to an absolute path, falling back to the current
// working directory when the flag is absent. The relative/absolute decision is `path.resolve`'s, so a
// RELATIVE `--root` resolves against cwd (the conventional CLI reading) rather than against this
// module's own directory — a checker invoked from anywhere lands on the directory the user named.
//
// WHY THIS EXPORT EXISTS — an extraction, not a new idea (semantic-dedup-scan routine, runId
// `semantic-dedup-scan-1790028867335`, findingId `resolveroot`, verdict `real-duplication`,
// suggestedAction `extract`): five checkers (concurrency-literal-check / instrument-failure-check /
// landing-target-check / suite-slot-ssot-check / task-file-bypass-check) carried this byte-identical
// body, and all five ALREADY imported this module — so the shared home existed and the copies were
// pure maintainability debt. Each call site now reads `resolveRoot(flagValue(args, "--root"))`, which
// keeps the token source visible per flagValue's own contract, and the arity-1 `flagVal` closure that
// existed only to feed the private copy is gone with it.
//
// ⛔ NOT the same function as `repoRoot()` (repo-root.ts): that one WALKS UPWARD from a start dir to
// discover the repo/workspace root; this one only converts a value the caller already named.
//
// THE `defaultRoot` PARAMETER — the second half of the same extraction (semantic-dedup-scan routine,
// runId `semantic-dedup-scan-1792847536579`, findingId `root-resolveroot`, verdict
// `divergent-implementation`, suggestedAction `extract`): two callers (fan-in-runid-check /
// inner-idle-log) had re-implemented the SAME "`--root` if given, else a default" rule with a
// DIFFERENT default (the repo root rather than cwd). The rule, not the default, is the shared concept,
// so the default became a parameter: `resolveRoot(flagValue(args, "--root"), repoRoot())` keeps each
// caller's own fallback visible at its call site while the resolution rule lives here once.
//
// ⛔ STILL DELIBERATELY OUT (they are NOT "the same function with another default"):
//   • crystallization-half-life.ts's `resolveRoot` returns a discriminated `{root}|{error,code}` with
//     a SEED walk — an evaluation result, not a path conversion.
//   • packages/quay/src/driver-control.ts's `resolveRoot` DISCOVERS a workspace root (`findConfig`
//     walk) and returns `null` when there is none — a different concept, and a different side of the
//     package boundary (product core must not import plugin/scripts).
//
// `""` — an explicitly-passed empty `--root ""` — resolves to cwd for EVERY caller: `??` falls back
// only on null/undefined, so `path.resolve("")` is the answer and the default is NOT substituted.
// That is flagValue's own contract (it retires the falsy form so a passed value never reads as
// absent); a caller that wants the old falsy reading must write `|| undefined` itself.
export function resolveRoot(rootArg: string | undefined, defaultRoot: string = process.cwd()): string {
  return path.resolve(rootArg ?? defaultRoot);
}

// ── pathFlag ────────────────────────────────────────────────────────────────────────────────────────
// Read an OPTIONAL path-valued flag out of RAW argv: `flagValue(argv, name)`, then `path.resolve`, and
// `undefined` when the flag was not given. It is the path-valued sibling of flagValue, and the division
// of labour with resolveRoot is the whole point:
//   • a flag with a MEANINGFUL DEFAULT keeps reading `resolveRoot(flagValue(argv, "--root"))` — the
//     default lives at the call site, visible in resolveRoot's own parameter;
//   • a flag whose ABSENCE IS ITSELF THE ANSWER (the module's own fallback chain decides, e.g.
//     `--pin-tmp`) reads `pathFlag(argv, "--pin-tmp")`, so "the caller named nothing" stays
//     representable instead of being collapsed into a path some default invented.
// ⛔ That is also why this is NOT "resolveRoot with a second parameter": folding the two would give
// every call site the return type `string`, including the ones where no root means no run — the 硬规则
// 3b shape, a forced value that reads exactly like a deliberate one.
//
// WHY THIS EXPORT EXISTS — an extraction, not a new idea. A `semantic-dedup-scan` pass
// (.quay/routine-findings.jsonl, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798544557602`, finding `root-pintmproot-argv-dup`, concept_key
// `semantic-dedup-scan|root-pintmproot-argv-dup`, verdict `real-duplication`, suggestedAction
// `extract`) found `discovery-method-routine.ts` and `open-semantic-discovery-routine.ts` carrying
// BYTE-IDENTICAL private argv IIFEs that matched `--root` and `--pin-tmp` BY INDEX. Both routines
// ALREADY imported this module, so the shared home existed and the copies were pure maintainability
// debt. The specific drift the finding names — one copy learns a new spelling and the other does not,
// because each owns its own token match — is now structurally impossible: token ownership of both
// flags is `flagValue`'s, once.
//
// RECORDED BEHAVIOUR DELTA (deliberate — it is the reading this module already retired): the old IIFEs
// read `--pin-tmp ""` as ABSENT (the falsy `argv[i + 1]` form); pathFlag reads it as cwd, because
// flagValue returns the passed `""` and `path.resolve("")` is cwd — exactly what resolveRoot documents
// for `--root ""`. A flag-LOOKING token is likewise no longer a value: `--pin-tmp --json` read
// `<cwd>/--json` before and reads `undefined` now. Both halves come from flagValue's documented
// contract, and they hold for EVERY flag routed through it, `--root` included.
//
// ⛔ What this helper deliberately does NOT do:
//   • It does NOT supply a default. Absence is `undefined`; a default belongs at the call site, and for
//     a flag whose default is "the cwd" that call site is resolveRoot.
//   • It does NOT accept the `--flag=value` spelling — same reason flagValue does not (the copies it
//     replaces matched the exact token too, so gaining `=` here would move every caller's input
//     language at once). Use parseArgs()'s spec-driven path where `=` must be supported.
//   • It does NOT `path.resolve` a value it did not get: an absent flag is `undefined`, never cwd.
//
// 硬规则 5b sweep — after this extraction, `plugin/scripts/*.ts` still read a path flag BY INDEX in 16
// files / 16 lines (comment-blanked via `codeOnlyText`, 硬规则 2). First three:
// adr016-screen-use-check.ts:404, commit-message-verified-check.ts:202,
// config-key-consumer-check.ts:370 (the two routines are no longer among them). RECORDED, NOT FOLDED:
// those 16 are a DIFFERENT contract in each case (three emit a usage FAIL on a malformed form,
// prod-data-audit answers `null`, repo-root-derivation-check keeps the caller's root when no value is
// given). Folding them into pathFlag would silently rewrite each one's absent/malformed semantics. The
// one genuinely foldable candidate — `quay-init-closure-assertion.ts:290`, whose
// `args.includes("--root") ? args[args.indexOf("--root") + 1] : repoRoot()` is the same rule as
// `resolveRoot(flagValue(...), repoRoot())` — is left for a later round, outside this task's Touches.
// ⛔ If a later round rules any of those IS the same concept, this list is where that sweep starts.
export function pathFlag(argv: readonly string[], name: string): string | undefined {
  const value = flagValue(argv, name);
  return value === undefined ? undefined : path.resolve(value);
}

// ── codedError ──────────────────────────────────────────────────────────────────────────────────────
// The ONE `new Error(message)` + structured `.code` constructor. run-identity.ts and stage-receipt.ts
// each carried a byte-identical private copy (`identityError` / `receiptError` — routine
// `semantic-dedup-scan`, finding `identityerror-receipterror`, runId
// `semantic-dedup-scan-1798285183206`, verdict `real-duplication`, suggestedAction `merge`). Both
// already imported this module, so the shared home existed and the two copies were pure maintainability
// debt — the same seam `parseJsonArg`'s `makeError` / `deriveBaseCommit`'s `BaseCommitErrorFactory`
// consume (this function IS the factory those call sites pass).
//
// The `.code`-carrying `Error` is the CLIs' contract: each module's catch block reads `e.code` and falls
// back to its own `<module>-error` code, so the constructor must stay fail-closed and typed.
export function codedError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

// ── parseJsonArg ────────────────────────────────────────────────────────────────────────────────────
// Parse a CLI `<json>` argument: strip ONE layer of matching single/double quotes (the shell keeps the
// quotes when a caller writes `--x '{...}'`) then `JSON.parse`. The quote-strip-then-parse body was
// carried byte-identically by five `plugin/scripts/*.ts` entry points; only the failure mode differed
// (semantic-dedup-scan routine, runId `semantic-dedup-scan-1791142275270`, findingId `near-25`,
// verdict `real-duplication`, suggestedAction `extract`). Three threw a typed structured error
// (`identityError` / `receiptError` — since folded into this module's `codedError` — / a plain
// `invalid-json:` Error) and two let JSON.parse's
// SyntaxError escape. All five ALREADY imported this module, so — as with flagValue / resolveRoot
// above — the shared home existed and the copies were pure maintainability debt.
//
// THE CALLER OWNS HOW A PARSE FAILURE SURFACES, via `makeError(code, message)`, so each CLI keeps its
// exact error contract without re-copying the logic. run-identity in particular must pass the
// `codedError` factory: plugin/test/run-identity.test.mjs pins `code: "invalid-json"` on malformed
// input, and the default (plain Error, no `.code`) would degrade it to `run-identity-error`.
//
// ⛔ Callers that pass NO factory get a plain `Error` with the `invalid JSON argument: <raw>` message.
// That is a DELIBERATE unification for the two former bare copies (execution-policy /
// finding-backpropagate), which previously let JSON.parse throw an unadorned SyntaxError: both read
// fail-closed either way (the process exits non-zero), so no caller's control flow changes — only the
// message gains the offending argument.
export type JsonArgErrorFactory = (code: string, message: string) => Error;

export function parseJsonArg(raw: string, makeError?: JsonArgErrorFactory): unknown {
  let s = raw;
  if (s.startsWith("'") && s.endsWith("'")) s = s.slice(1, -1);
  if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
  try {
    return JSON.parse(s);
  } catch {
    const message = `invalid JSON argument: ${raw}`;
    throw makeError ? makeError("invalid-json", message) : new Error(message);
  }
}

// ── readFrontmatter ─────────────────────────────────────────────────────────────────────────────────
// Read and parse YAML frontmatter from a markdown file.
// Returns a Record of key→value for simple scalar/list fields, or null if no frontmatter found.
export function readFrontmatter(filePath: string): Record<string, any> | null {
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (e: any) {
    // 文件在扫描期间被并发删除（测试 fixture 竞态 / 并发写 tasks/）⇒ 视为不存在（缺值=未查，
    // 硬规则 6——不因 ENOENT 崩溃整个检测器）。missing file has no frontmatter → null（与注释语义一致）。
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw e;
  }
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;

  const front: Record<string, any> = {};
  for (const line of m[1].split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx < 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    let value: any = trimmed.slice(colonIdx + 1).trim();
    if (value === "" || value === "[]" || value === "null") {
      value = value === "null" ? null : value === "[]" ? [] : "";
    } else if (value.startsWith("[") && value.endsWith("]")) {
      value = value.slice(1, -1).split(",").map((s: string) => s.trim().replace(/^['"]|['"]$/g, ""));
    }
    front[key] = value;
  }
  return front;
}

// ── readFileSafe ────────────────────────────────────────────────────────────────────────────────────
// Read a file as UTF-8, returning "" on any error (missing file, permission, etc.) instead of
// throwing — the single shared "read or empty" primitive (gap-b3-readfilesafe-normalizerel-unification:
// was 4 byte-identical per-checker copies). Callers that must distinguish "absent" from "unreadable"
// should read directly; this is the checker convention of "treat unreadable as empty".
export function readFileSafe(p: string): string {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
}

// ── readFileOrNull ──────────────────────────────────────────────────────────────────────────────────
// Read a file as UTF-8, returning `null` on any error — the NULL-contract twin of `readFileSafe`.
//
// WHY IT EXISTS: `semantic-dedup-scan` (runId `semantic-dedup-scan-1796348300198`, findingId
// `read-file-null-fallback-five`, kind `byte-identical-body`, verdict `real-duplication`) found this
// exact body FIVE times under four different names (`readText` ×2, `readProc`, `defaultReader`, and an
// inline `readFile` default). Four of the five carriers already import this module, so the copies were
// pure maintainability debt — the shared home simply had no `null` arm, and `readFileSafe`'s `""` is NOT
// a substitute for it: `""` and "absent" are the same value there, which is the conflation 硬规则 3b
// forbids. `send-to-session.ts`'s `readFile` seam, `procState`/`readProcCmdline` in the server verifier,
// and `parsePluginJsonVersion`'s callers all branch on `null` vs a string, so they must keep the null.
//
// The FIFTH carrier, `packages/quay/src/kernel/proc-identity.ts`'s `defaultReader`, is NOT routed here
// and is not debt: that file is a KERNEL leaf and the kernel boundary rule (`import-graph-check.ts`)
// allows no import outside `kernel/` but bare `node:*` specifiers. Its own header already records why
// the mechanism layer cannot be dragged down to satisfy it. One documented, structurally-forced copy
// remains by design; the other four now share this one.
export function readFileOrNull(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

// ── readRootRel ─────────────────────────────────────────────────────────────────────────────────────
// Read a repo-RELATIVE file under `root` as UTF-8, returning "" when it is absent or unreadable — the
// single shared ROOT-RELATIVE reader: `readFileSafe` (above) composed with `path.join`. That pair was
// carried privately, byte-identically, by two sibling checkers that both ALREADY imported this module:
//   const p = path.join(root, rel); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
// (semantic-dedup-scan, runId `semantic-dedup-scan-1792168649663`, findingId `read-file-join-root-pair`,
// dupKind `byte-identical-body`, verdict `real-duplication`, suggestedAction "extract — one shared
// root-relative reader"; files dual-source-check.ts:66 / retired-clause-check.ts:196.) As with
// readFileSafe / normalizeRel / parseJsonArg / seededRng above, the shared home already existed and the
// copies were pure maintainability debt — no call site needed a new dependency.
//
// SEMANTICS vs the retired copies: identical on every input they could be handed EXCEPT an
// existing-but-UNREADABLE path (EACCES, EISDIR), where the copies let `readFileSync` throw and this
// returns "". That is readFileSafe's documented checker convention ("treat unreadable as empty"), and it
// is deliberately NOT load-bearing for either former carrier — both consume "" as a FAILURE signal, not
// as a pass: dual-source-check pushes DUAL-SOURCE for an empty session doc, retired-clause-check pushes
// NOT-ARCHIVED when neither source nor archive yields the marker. Neither can turn a real problem into a
// green. A caller that must distinguish "absent" from "unreadable" still reads directly (硬规则 3b).
export function readRootRel(root: string, rel: string): string {
  return readFileSafe(path.join(root, rel));
}

// ── readJsonLines ───────────────────────────────────────────────────────────────────────────────────
// Read a JSONL ledger (`.quay/*.jsonl`, `.quay/per-task-suite-records.jsonl`, …) into
// `Record<string, unknown>[]`, tolerating the two things an append-only carrier genuinely produces:
// blank lines and a malformed/torn line at the tail.
//
// WHY THIS EXISTS: semantic-dedup-scan finding `readjsonlines-seven-defs-three-behaviors`
// (.quay/routine-findings.jsonl, runId `semantic-dedup-scan-1790118332027`, verdict
// `real-duplication`) found SEVEN private copies, none imported, in obligation-ledger.ts /
// obligation-ledger-check.ts / psi-failure-correlation-check.ts / psi-window-join.ts /
// freshness-producer-coverage-check.ts / ready-pool-check.ts / trend-check.ts — all seven declaring
// (or implying, in the two exported JS-mode ones) `Record<string, unknown>[]`.
//
// They collapsed to THREE runtime behaviors, differing on exactly TWO axes:
//   axis 1 — line splitting: `split("\n")` (5 copies) vs `split(/\r?\n/)` (2).
//   axis 2 — the non-object guard: none (4) | `v && typeof v === "object"` (2 — a TRUTHY check, and
//            `typeof [] === "object"`, so it admits ARRAYS) | `typeof r === "object" && r !== null &&
//            !Array.isArray(r)` (1).
// ⇒ a line whose top-level JSON value is not an object (`null`, `42`, `"x"`, `[1,2]`) became a ROW in
// 6 of the 7 copies and was dropped in the 7th: the same ledger yielded different row sets per caller.
// Both axes are settled here, once:
//   axis 1 → `split(/\r?\n/)`. Strictly WIDER than `split("\n")` (a lone `\r` still separates), so no
//            caller loses a row it used to get.
//   axis 2 → the strict non-array object guard. Every consumer indexes fields off the row
//            (`r.fullSuiteRan`, `obj.cpu_stall`, …), so a `null` row is a TypeError rather than a
//            datum — the 6 permissive copies were violating their own declared return type.
//            ⛔ This is not a silent narrowing of a load-bearing difference: every writer of every
//            ledger this reads serializes an OBJECT (checker-cost.ts / runner-state-write.ts /
//            suite-load-sampler.ts / obligation-ledger.ts `JSON.stringify(rec)` of an object,
//            per-task-suite-record.ts likewise), so the guard drops only corrupt input. The control
//            that pins the divergence — and that the retired copies agree on every other input — is
//            in plugin/test/gate-script-base.test.mjs.
//
// FAIL-OPEN by design: an absent or unreadable file yields `[]`, never a throw. The distinction a
// reader cannot make here is the CALLER's: a checker that must report NOT-EVALUATED for "the carrier
// is absent" (硬规则 3b) rather than PASS for "the carrier is empty" must stat the file itself —
// freshness-producer-coverage-check.ts does exactly that with `fs.existsSync` before calling, and
// reports the two states with different `reason` strings.
//
// RECORD-ADMISSION PREDICATE (`accept`, optional): a caller whose carrier has a STRICTER row shape
// passes the predicate HERE instead of carrying a private copy of this loop. That is the merge
// mandated by semantic-dedup-scan finding `jsonl-reader-predicate-trio`
// (.quay/routine-findings.jsonl, runId `semantic-dedup-scan-1797939510011`, verdict
// `real-duplication`), which found `readGateEvents` / `readPromotionOutcomes` /
// `readCheckerCost` to be byte-identical `existsSync`-else-empty + blank-line-skip + parse-catch-skip
// loops whose ONLY variable part is this predicate. The earlier `duplicate-readcheckercost` fix
// (runId `semantic-dedup-scan-1796952100026`) extracted one call site; this parameter is the base the
// other two route through, so the ledger's line-splitting and non-object guard exist in ONE place.
// ⛔ Do NOT add a per-carrier copy of the loop again: two copies drift on exactly those axes and the
// same carrier then yields different row sets per caller.
//
// The predicate runs AFTER the always-on non-array object guard (a caller can only NARROW the rows,
// never admit a non-object). `T` is the caller's row type — it is a pure typing convenience (the
// runtime returns whatever parsed objects the predicate admitted), so callers that declare no type
// argument keep the original `Record<string, unknown>[]` contract.
export function readJsonLines<T = Record<string, unknown>>(
  file: string,
  accept: (row: Record<string, unknown>) => boolean = () => true,
): T[] {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return []; // absent / unreadable carrier = no history (see the fail-open note above)
  }
  const rows: T[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line);
      if (typeof v === "object" && v !== null && !Array.isArray(v) && accept(v as Record<string, unknown>)) {
        rows.push(v as T);
      }
    } catch {
      // A malformed line is skipped rather than fatal — these carriers are append-only across many
      // writers, and one torn line must not blind the whole judgement.
    }
  }
  return rows;
}

// ── readJsonlLines ──────────────────────────────────────────────────────────────────────────────────
// The SENTINEL-PRESERVING sibling of `readJsonLines` above. Same job (a `.quay/*.jsonl` carrier →
// `Record<string, unknown>[]`), deliberately DIFFERENT contract on the two inputs a checker must be
// able to read separately. Extracted here — byte-identical from two private copies — by
// semantic-dedup-scan finding `byte-identical-body` (`.quay/routine-findings.jsonl`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1790592211995`, verdict `real-duplication`,
// requested action `extract the counting variant`), which named its two carriers:
//   direct-to-develop-bypass-check.ts:926 / fan-in-ff-protocol-check.ts:280.
//
// ⛔ DO NOT collapse this into `readJsonLines` above. The divergence is load-bearing on BOTH axes, and
// folding it in disarms two checkers (硬规则 3b — a judge that cannot read its input must not return a
// value shaped like "qualified"):
//   axis 1 — absent file ⇒ `null`, NOT `[]`. `readJsonLines`'s fail-open `[]` makes "the carrier was
//            never written" indistinguishable from "the carrier exists and is empty"; both callers
//            branch on the distinction (`no-lock-events-file` / `no-lock-events (vacuous…)`). A
//            caller that must report NOT-EVALUATED for an absent carrier can still stat the file
//            itself (freshness-producer-coverage-check.ts does), but these two do not — they need the
//            reader to say it.
//   axis 2 — a corrupt/torn line ⇒ a `{__unparseable: true}` PLACEHOLDER ROW, NOT a skip. The
//            placeholder keeps the row→line correspondence so a caller can report
//            `malformed-lock-events (NOT-EVALUATED)`. `readJsonLines` drops the line instead, which
//            would make `rows.some(r => r.__unparseable)` permanently FALSE ⇒ the malformed branch
//            goes dead and a NOT-EVALUATED state silently becomes a PASS. It is consumed at exactly
//            those call sites (`.some(e => e && e.__unparseable)` in both carriers).
// The prior disposition of the sibling finding `readjsonllines-load-bearing-unparseable-sentinel`
// (same runId) was "do not fold"; that stands — this extraction moves the code WITHOUT touching the
// agreed contract. The mechanical form of the boundary is in plugin/test/gate-script-base.test.mjs
// ("BOUNDARY: …") — folding the pair in goes RED there rather than quietly disarming two checkers.
//
// Behaviour beyond the two axes is `readJsonLines`-equivalent (blank lines skipped, non-object rows
// kept as-is — a check this file's sibling reader does not make, and the callers index only on
// `__unparseable`). A path that exists but cannot be READ (e.g. a directory: EISDIR) still THROWS —
// unchanged from both former copies, and deliberately not widened to `null` here: `null` means "no
// carrier", which these callers treat as a vacuous PASS.
export function readJsonlLines(file: string): Record<string, unknown>[] | null {
  if (!fs.existsSync(file)) return null;
  const out: Record<string, unknown>[] = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { out.push({ __unparseable: true }); }
  }
  return out;
}

// ── readJsonOrNull ──────────────────────────────────────────────────────────────────────────────────
// The whole-file JSON reader: parse `file`, or `null` when it is absent / unreadable / unparseable.
// Both consumers are state readers for which "no state on disk" and "unreadable state" are the SAME
// decision — overwrite with a fresh state, so a `null` is the right answer rather than a throw.
// Extracted here — byte-identical from both private copies — by semantic-dedup-scan finding
// `read-current-state-duplicate` (`.quay/routine-findings.jsonl`, routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1791536153223`, kind `byte-identical-body`, verdict `real-duplication`,
// requested action `merge into one shared readJsonOrNull`), which named its two carriers:
//   plugin/scripts/mirror-full-suite-state.ts:128 / plugin/scripts/red-window-triage.ts:159
// (the first was an exported entry point and keeps that name, feeding its mirror-write skip guard;
// the second was private to red-window-triage.ts).
//
// ⛔ Why this is NOT `readJsonLines` above: that reader is LINE-delimited (JSONL) and fail-open to
// `[]`; this one parses ONE JSON document and its `null` is load-bearing (the callers branch on
// "unreadable ⇒ refuse/write-fresh"). Two different carriers, two contracts — do not fold them.
export function readJsonOrNull<T = any>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

// ── appendJsonlLine ─────────────────────────────────────────────────────────────────────────────────
// The WRITE side of `readJsonLines`: one `JSON.stringify(entry) + "\n"` appended to a `.jsonl` carrier,
// creating the parent directory if it does not exist yet. Extracted here — byte-identical from two
// private copies under the same exported name, differing only in one word of a catch comment — by
// semantic-dedup-scan finding `append-evidence-pair` (`.quay/routine-findings.jsonl`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1792287725786`, kind `byte-identical-body`,
// verdict `real-duplication`, requested action `merge`), which named its two carriers:
//   plugin/scripts/channel-probe-server.ts:149 / plugin/scripts/peer-identity-probe.ts:305.
//
// BEST-EFFORT BY CONTRACT: a write failure is swallowed, and the function never throws. Both callers
// are long-running probes whose evidence file is diagnostic, not load-bearing — a probe that dies
// because its evidence directory is unwritable would also destroy the very fact ("the probe was
// running") the evidence exists to record. ⛔ Do not turn this into a throw-on-failure helper: that
// is a behavior change for both callers, not a merge. A caller that needs to KNOW the write failed
// must not use this one.
export function appendJsonlLine(file: string, entry: Record<string, unknown>): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(entry) + "\n");
  } catch {
    // best-effort: see the contract note above — evidence loss must not kill the writer.
  }
}

// ── appendJsonlLineStrict ───────────────────────────────────────────────────────────────────────────
// The FAIL-LOUD single-record sibling of `appendJsonlLine`: same carrier shape (create the parent
// directory, one `JSON.stringify(entry) + "\n"`, `utf8`), but a write failure PROPAGATES and the
// caller gets back the file it wrote to. Extracted — byte-identical from two private copies that
// differed only in their REL path constant — by semantic-dedup-scan finding
// `doc-develop-sync-vs-push-lag-event` (`.quay/routine-findings.jsonl`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1794036444725`, kind `byte-identical-body`,
// verdict `real-duplication`, requested action `extract`), which named its two carriers:
//   plugin/scripts/driver-filters.ts (`writeDocDevelopSyncEvent`)
//   plugin/scripts/fan-in-push-lag-check.ts (`appendPushLagEvent`)
//
// WHY IT MUST THROW (⛔ 不要给它加 catch): both carriers record SYNC FAILURES. A swallowed write
// error would make "the ledger says nothing went wrong" and "the ledger could not be written" the
// same bytes on disk — the 硬规则 3b shape this repo forbids. fan-in-push-lag-check's
// `escalateToSemanticSync` turns a throw from the writer into `{ ok:false, ledger:null }`; a
// swallowing catch here would silently report a successful escalation that left no trace.
//
// `ts` is stamped by the CALLERS (their records are timestamped event records), not here — this
// stays the plain "append exactly this object" primitive, symmetrical with `appendJsonlLine`.
export function appendJsonlLineStrict(file: string, entry: Record<string, unknown>): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(entry) + "\n", "utf8");
  return file;
}

// ── appendJsonlRecords ──────────────────────────────────────────────────────────────────────────────
// The BATCH sibling of `appendJsonlLine`: N records → ONE `appendFileSync`, parent dir auto-created,
// returning how many records were written. Extracted here — byte-identical apart from the parameter
// name in four copies plus one join-style variant that emits the same bytes — by semantic-dedup-scan
// finding `jsonl-batch-appenders` (`.quay/routine-findings.jsonl`, routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1792940684375`, kind `byte-identical-body`, verdict `real-duplication`,
// requested action `extract`), which named its five carriers:
//   plugin/scripts/arch-discovery-routine.ts:376 (appendCarrierRecords)
//   plugin/scripts/discovery-method-routine.ts:538 (appendCarrierRecords)
//   plugin/scripts/discovery-method-routine.ts:641 (appendLedgerRecords)
//   plugin/scripts/probe-routine.ts:758 (appendRoutineFindings)
//   plugin/scripts/resource-anomaly-detector.ts:463 (appendCarrierRecords)
//
// FAIL-LOUD BY CONTRACT — the opposite of the single-record helper above: a throw propagates, because
// every caller here treats "the carrier did not get these lines" as a real failure it must report.
// ⛔ Do not give it a swallowing catch; the two functions have deliberately different contracts.
//
// An EMPTY batch writes nothing, creates no directory, and returns 0 — the guards each copy carried.
export function appendJsonlRecords(file: string, records: readonly Record<string, unknown>[]): number {
  if (records.length === 0) return 0;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, records.map((r) => JSON.stringify(r) + "\n").join(""), "utf8");
  return records.length;
}

// ── norm (strip backticks + collapse whitespace + trim) ──────────────────────────────────────────────
// The ONE "normalize a prose/token line for positional matching" primitive: strip backticks, collapse
// every whitespace run to a single space, trim. Extracted — byte-identical from two private copies — by
// semantic-dedup-scan finding `norm` (`.quay/routine-findings.jsonl`, routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1793491958069`, findingId `B4`, kind `byte-identical-body`, verdict
// `real-duplication`, suggestedAction `extract`), which named its carriers:
//   plugin/scripts/ac61-staleness-disposition-check.ts:62 / plugin/scripts/dual-source-check.ts:58.
// Both carriers now import this one definition and re-export it under their historical path, so the
// checker tests that import `norm` from the carrier keep working unchanged.
//
// ⛔ NOT the same function as `retired-clause-check.ts`'s local `norm`: that one ALSO strips
// line-comment prefixes (`#` / `//`), which is load-bearing for matching fenced .sh/.ts archive
// bodies across line boundaries. The two are DIFFERENT concepts and are deliberately NOT folded
// together — folding would change the retired-clause checker's marker matching. The ac61 comment that
// used to claim "mirrors retired-clause-check.norm" was wrong on exactly this point and is fixed there.
export function norm(s: string): string {
  return s.replace(/`/g, "").replace(/\s+/g, " ").trim();
}

// ── normalizeRel ────────────────────────────────────────────────────────────────────────────────────
// Normalize a repo-relative path or glob to a canonical form: backslashes → forward slashes, drop
// empty (`//`) and `.` segments, resolve `..` (a leading `..` is dropped), strip a leading `./`,
// drop a trailing `/`. Wildcard segments are preserved untouched. This is the single normalization
// the touches/resolver scripts share so path-shape tricks (`./`, `//`, trailing `/`) cannot spoof
// identity (gap-b3: was 4 byte-identical per-file copies, two of whose comments each claimed to be
// the canonical version — the code was identical, so this is that shared code).
export function normalizeRel(p: string): string {
  const parts = String(p).replace(/\\/g, "/").split("/");
  const out: string[] = [];
  for (const seg of parts) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") { out.pop(); continue; }
    out.push(seg);
  }
  return out.join("/");
}

// ── compileGlobPattern (the ONE wildcard-glob compiler) ─────────────────────────────────────────────
// `.quay/routine-findings.jsonl` finding `glob-to-regexp-family` (routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1794222946369`, verdict `divergent-implementation`, suggestedAction
// `extract`) reported FOUR `globToRegExp` bodies under one symbol name. They are not four bugs —
// they are four DIALECTS, and each was doing its job correctly. The defect was that the dialect was
// implicit: nothing at a call site said which grammar it meant, so the four could drift apart (and
// two of them already had — see the `**` and `?` rows below) with no shared authority to notice.
//
// The four dialects, named so a caller DECLARES which grammar it means:
//
//                        `*` crosses `/`   `**` behaviour              `?`
//   path  (design-ev.)        no          `.*` (needs its trailing   one non-`/`
//                                          `/`, so NOT zero dirs)     char
//   branch (release-mo.)     YES          no globstar (two `*`      any char (may
//                                          ≡ one)                     be `/`)
//   rsync (shipped-set)       no          no globstar                one non-`/`
//                                          (rules say `**` unused)    char
//   touches (Touches)         no          `.*` + eats one following  LITERAL `?`
//                                          `/` ⇒ matches zero dirs
//
// ⛔ These differences are LOAD-BEARING, not sloppiness: a branch name's `/` is part of the name
// (`rel/*` must match `rel/1.0`), while a PATH's `/` is a separator `*` must not cross. Folding them
// into one grammar would silently break one side. That is why the fix is a parameterised builder,
// not one body with one grammar.
//
// ONE definition, drift is the defect (same disposition as `normalizeRel` / `reasonIsSubstantive`
// above): the four carriers already import this module, so the shared body belongs here rather than
// in a new file, and each carrier re-exports `globToRegExp(glob)` under its historical signature so
// its own callers/tests are unchanged.

/** How `?` compiles: one non-`/` char, ANY char (branch names may contain `/`), or a literal `?`. */
export type GlobQuestionMark = "non-slash" | "any" | "literal";

/** How `**` compiles: not at all (`none` — two `*` behave like one), as `.*` (`cross`), or as `.*`
 *  that also eats ONE following `/` (`cross-and-slash` ⇒ the globstar may match zero directories). */
export type GlobGlobstar = "none" | "cross" | "cross-and-slash";

export interface GlobDialect {
  /** `*` matches `/` too (branch/tag NAME patterns) instead of stopping at it (path patterns). */
  starCrossesSlash: boolean;
  globstar: GlobGlobstar;
  questionMark: GlobQuestionMark;
}

/** The four dialects this repo has actually used. Pick one; ⛔ do not invent a fifth silently. */
export const GLOB_DIALECTS = {
  /** Repo-relative PATH patterns with a real globstar (design-evolution module patterns). */
  path: { starCrossesSlash: false, globstar: "cross", questionMark: "non-slash" },
  /** Ref/branch NAMES: `*` and `?` may both cross `/`; no globstar distinction. */
  branch: { starCrossesSlash: true, globstar: "none", questionMark: "any" },
  /** rsync's own grammar (plugin/shipped-set-rules.txt): neither `*` nor `?` crosses `/`. */
  rsync: { starCrossesSlash: false, globstar: "none", questionMark: "non-slash" },
  /** Milestone `## Touches` globs: `**` crosses AND eats one following `/`; `?` is a LITERAL char. */
  touches: { starCrossesSlash: false, globstar: "cross-and-slash", questionMark: "literal" },
} as const satisfies Record<string, GlobDialect>;

/** Regex metacharacters the glob grammar treats as LITERALS (the wildcard chars are handled above;
 *  `-` and `/` need no escape outside a character class). */
const GLOB_LITERAL_METACHARS = "\\^$.|+()[]{}";

/** Compile ONE glob to an ANCHORED RegExp in the given dialect. Deliberately small and
 *  dependency-free — ⛔ not minimatch; the grammar is stated by the dialect, not inferred.
 *
 *  ⛔ The name is `compileGlobPattern`, NOT `globToRegExp`, deliberately: the four carriers keep
 *  their historical 1-arg `globToRegExp(glob)` export as a THIN DELEGATION to this function with
 *  their own dialect. A distinct name makes "who owns the body" mechanically greppable — the
 *  single-definition ratchet can assert `compileGlobPattern` appears exactly once, while a
 *  carrier's `globToRegExp` is required to be a one-line call. Sharing the name would make the
 *  five occurrences indistinguishable. */
export function compileGlobPattern(glob: string, dialect: GlobDialect): RegExp {
  const g = String(glob);
  let out = "^";
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === "*") {
      if (dialect.globstar !== "none" && g[i + 1] === "*") {
        i++;
        if (dialect.globstar === "cross-and-slash" && g[i + 1] === "/") i++;
        out += ".*";
      } else {
        out += dialect.starCrossesSlash ? ".*" : "[^/]*";
      }
    } else if (ch === "?") {
      out += dialect.questionMark === "any" ? "." : dialect.questionMark === "literal" ? "\\?" : "[^/]";
    } else if (GLOB_LITERAL_METACHARS.includes(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return new RegExp(`${out}$`);
}

// ── reasonIsSubstantive (the ONE dispatch-reason threshold) ──────────────────────────────────────────
// A dispatch reason is PRESENT only when it has ≥ MIN_REASON_CHARS non-whitespace chars. The
// empty-vs-absent conflation guard: without it a placeholder ("随便"/"无"/"x") slips through a
// fail-closed writer, and "reason recorded" becomes indistinguishable from "a reason exists".
//
// This was TWO byte-identical definitions — `reasonIsSubstantive` + `MIN_REASON_CHARS = 8` in
// dispatch-record.ts (A16b task dispatch) and semantic-face-dispatch-record.ts (AC145 semantic
// duty dispatch) — each re-declaring the constant locally, so the two thresholds could drift
// independently. .quay/routine-findings.jsonl finding
// `reason-is-substantive-byte-identical` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1792647604889`, verdict real-duplication, suggestedAction merge): the
// bodies were character-identical, so this is that shared body. Both callers already import this
// module (isDirectEntry), so the shared accessor belongs here rather than in a new file — same
// disposition as `printJson`/`printJsonCompact` above.
//
// ⛔ ONE definition, drift is the defect: two copies of the threshold are two independent
// authorities for the same judgment, and nothing consumes them together, so a change to either
// silently splits the fail-closed writers' behavior. The callers re-export these symbols under
// their historical import paths (checker + tests import them from the dispatch-record modules).
//
// SCOPE: phase-declare.ts:106 declares its own `MIN_REASON_CHARS = 8` for a DIFFERENT object —
// the `--reason` of a phase declaration, with no `reasonIsSubstantive` body — so it is left as a
// declared divergence rather than folded in here (see this task's evidence: grep count reported).
export const MIN_REASON_CHARS = 8;

export function reasonIsSubstantive(reason: unknown): boolean {
  return typeof reason === "string" && reason.replace(/\s+/g, "").length >= MIN_REASON_CHARS;
}

// ── seededRng (the ONE deterministic PRNG) ──────────────────────────────────────────────────────────
// mulberry32. ONE implementation for the whole plugin/scripts tree — it was three byte-identical copies
// under two names (`mulberry32` in defect-latency-pair.ts / rework-predictors.ts, `makeRng` in
// discovery-path-classify.ts); .quay/routine-findings.jsonl finding
// `seeded-prng-three-copies-two-names-reproducibility-primitive`, routine `semantic-dedup-scan`.
// Those three sites now re-export from here under their historical names (ADR-004 single source).
// A FOURTH copy (shell-exec-bench.ts, plus a private test-side one in
// plugin/test/capability-catalog.test.mjs) survived that consolidation and was found later
// (finding `dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded`, routine `architecture-analysis`);
// both now re-export/import this function and
// plugin/test/seeded-rng-single-source.test.mjs pins the CLASS — zero code-position increments
// outside this file, and every historical name `===` seededRng.
//
// WHY THIS MATTERS BEYOND TIDINESS: a seed is the reproducibility primitive cross-report seed
// comparability depends on — a seed recorded in a doc must reproduce the same draw for every reader,
// so the extraction MUST NOT move a single output value. The third copy carried the same algorithm in a
// different expression form (`a = (a + c) | 0` and `(t + …) ^ t` instead of `(a + c) >>> 0` and
// `t ^= …`). Measured 2026-09-26 over 10 seeds × 10000 draws: 0/100000 mismatches — and the same
// comparator reads 100000/100000 against a deliberately perturbed increment, so the zero is a
// measurement rather than a blind instrument (硬规则 2: a zero count needs the predicate dry-run against
// a known-true sample). The `>>> 0` form is kept as canonical.
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Verdict emission (the behavior contract) ─────────────────────────────────────────────────────────
// The three-state verdict output layer shared by checkers: PASS (exit 0) / FAIL (exit 1) /
// NOT-EVALUATED (exit 3 — the harness-canonical third state per gap-not-evaluated-harness-third-state;
// the mechanical-spine vocabulary {0,1,2,3} reserves 2 for usage/env error and 3 for NOT-EVALUATED).
// The three states converge on driver-result.ts's DriverResult<T> (verified↔pass, failed↔fail,
// not-evaluated↔not-evaluated) — this is the OUTPUT rendering of that same three-state, NOT a new
// competing vocabulary (SPEC-methodology-layer-architecture §2.3a: reuse, don't design a new contract).
//
// Each emit* accepts an optional structured `detail` (violations, counts, exemptions, …) that is
// merged into the `--json` output, so a checker expresses a violations list / structured verdict
// without hand-rolling JSON.stringify. `emitVerdict` (and each emit*) RETURNS the exit code — the
// base owns the verdict→exit-code mapping, not each checker (the behavior contract this module was
// missing: emitPass/emitFail used to print only and leave the exit code to the caller).

export type VerdictStatus = "pass" | "fail" | "not-evaluated";

export interface Verdict {
  status: VerdictStatus;
  message: string;
  /** Arbitrary structured payload (violations, counts, …) merged into the --json output. */
  detail?: unknown;
}

export interface EmitOptions {
  /** Emit a structured JSON verdict (single line) instead of a human "PASS: …" line. */
  json?: boolean;
  /** Which stream the verdict line goes to (default "stdout"). */
  stream?: "stdout" | "stderr";
}

/** Verdict status → exit code (pass→0, fail→1, not-evaluated→3). The single statement of the mapping. */
export const VERDICT_EXIT_CODE: Readonly<Record<VerdictStatus, number>> = {
  pass: 0,
  fail: 1,
  "not-evaluated": 3,
};

export function verdictExitCode(status: VerdictStatus): number {
  return VERDICT_EXIT_CODE[status];
}

/** Emit a three-state verdict and return its exit code. Human mode prints one
 *  `PASS:` / `FAIL:` / `NOT-EVALUATED:` line; --json mode prints
 *  `{ status, ok, message, ...detail }`. */
export function emitVerdict(verdict: Verdict, opts: EmitOptions = {}): number {
  const { json = false, stream = "stdout" } = opts;
  const out = stream === "stderr" ? process.stderr : process.stdout;
  if (json) {
    const detail = verdict.detail;
    const base: Record<string, unknown> =
      isPlainRecord(detail)
        ? { ...detail }
        : detail === undefined
          ? {}
          : { detail };
    base.status = verdict.status;
    base.ok = verdict.status === "pass";
    base.message = verdict.message;
    out.write(JSON.stringify(base) + "\n");
  } else {
    const prefix =
      verdict.status === "pass" ? "PASS" : verdict.status === "fail" ? "FAIL" : "NOT-EVALUATED";
    out.write(`${prefix}: ${verdict.message}\n`);
  }
  return verdictExitCode(verdict.status);
}

export function emitPass(message: string, detail?: unknown, opts?: EmitOptions): number {
  return emitVerdict({ status: "pass", message, detail }, opts);
}

export function emitFail(message: string, detail?: unknown, opts?: EmitOptions): number {
  return emitVerdict({ status: "fail", message, detail }, opts);
}

export function emitNotEvaluated(message: string, detail?: unknown, opts?: EmitOptions): number {
  return emitVerdict({ status: "not-evaluated", message, detail }, opts);
}

// ── createAssertionAccumulator (the NON-fail-fast `ok(cond, msg)` printer) ───────────────────────────
// The ONE implementation of the "assert on every line, tally the failures, report once at the end"
// printer that SHAPE/TALLY checkers need — as opposed to a gate, which stops at the first violation.
// Extracted — byte-identical apart from the two summary sentences — by semantic-dedup-scan finding
// `ok-assertion-accumulator` (`.quay/routine-findings.jsonl`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1794222946369`, kind `byte-identical-body`, verdict `real-duplication`,
// requested action `extract`), which named its two carriers:
//   plugin/scripts/codex-stage1-live-proof-audit.ts:39 (module-level `let failures` + `ok`)
//   plugin/scripts/codex-stage1-live-proof-check.ts:38 (the same body)
// The `ok()` at packages/quay/src/domain/control-plane-http.ts:84 is NOT a copy — it builds an MCP
// response object and prints nothing.
//
// ⛔ BUILT ON emitPass/emitFail, NOT REPLACED BY THEM. `emitFail` RETURNS exit code 1 per call, and a
// checker that must report ALL violations cannot use that to announce each one: the exit code belongs
// to the END of the run. So the per-assertion LINES go through the shared verdict emitter (the
// `PASS: `/`FAIL: ` spelling and the stdout/stderr split stay single-sourced) while the TALLY and the
// final exit code live here.
//
// ⛔ THREE-STATE (硬规则 3b): a NOT-EVALUATED reading must NOT be routed through `ok(false, …)` — that
// renders it identically to a PROVEN failure. A caller with a third state emits it via
// `emitNotEvaluated` (exit code 3 in `VERDICT_EXIT_CODE`) and does not put it through this accumulator.
//
// The caller keeps its own summary sentences (they are load-bearing: `AUDIT PASS:` / `SHAPE-ONLY
// PASS:` say different things), so `report` prints them verbatim and takes only the exit code from the
// shared mapping. Output is preserved EXACTLY, including the blank separator line on stdout.

export interface AssertionSummary {
  /** Printed on stdout when every assertion passed. */
  pass: string;
  /** Printed on stderr when at least one assertion failed. Receives the failure count, so the
   *  sentence and the tally can never disagree. */
  fail: (failures: number) => string;
}

export interface AssertionAccumulator {
  /** Assert one condition. `true` prints `PASS: <msg>` on stdout; `false` prints `FAIL: <msg>` on
   *  stderr and bumps the tally. Never exits and never throws. */
  ok(cond: boolean, msg: string): void;
  /** How many assertions have failed so far (final once every `ok()` call has run). */
  readonly failures: number;
  /** Print the blank separator line, then the pass/fail summary; return the exit code (0 | 1) from
   *  `VERDICT_EXIT_CODE`. Does NOT call `process.exit` — the caller owns that. */
  report(summary: AssertionSummary): number;
}

export function createAssertionAccumulator(): AssertionAccumulator {
  let failures = 0;
  const ok = (cond: boolean, msg: string): void => {
    if (cond) {
      emitPass(msg);
      return;
    }
    failures++;
    emitFail(msg, undefined, { stream: "stderr" });
  };
  const report = (summary: AssertionSummary): number => {
    console.log("");
    if (failures > 0) {
      console.error(summary.fail(failures));
      return VERDICT_EXIT_CODE.fail;
    }
    console.log(summary.pass);
    return VERDICT_EXIT_CODE.pass;
  };
  return {
    ok,
    get failures() { return failures; },
    report,
  };
}

// ── requireArg ──────────────────────────────────────────────────────────────────────────────────────
// Check that a value is present (not undefined, null, or empty string).
// Exits with code 2 if the value is missing.
export function requireArg(value: any, name: string): void {
  if (value === undefined || value === null || value === "") {
    console.error(`ERROR: ${name} is required`);
    process.exit(2);
  }
}

// ── makeCliFail ─────────────────────────────────────────────────────────────────────────────────────
// Build the per-script `fail` reporter shared by the CLI scripts. It is NOT `emitFail` — that is the
// verdict emitter (exit 1, `{status, ok, message}`); this is the usage/environment-error reporter:
//   · --json mode   prints `{ ok: false, error: msg }` to stdout;
//   · human mode    prints `<prefix>: <msg>` to stderr;
//   · returns `exitCode` (default 2) — the caller owns whether to exit, same as the pre-extraction
//     closures did; a script whose local `fail(): never` must keep narrowing writes
//     `process.exit(cliFail(msg))`.
// `prefix` and `exitCode` are the only per-script variation; `asJson` is captured once at call time.
//
// Callers, wave 1 (.quay/routine-findings.jsonl finding `fail-helper`): per-task-suite-record.ts and
// pre-verified-round-record.ts — they `return fail(...)` and never exit, so the default 2 is their
// return value.
// Callers, wave 2 (finding `fail-stderr-exit-x3`): archguard-runner.ts (`fail` fails closed with 1,
// `usage` reports with 2), obligation-ledger.ts (2), resolve-quay-cli.ts (per call: 64) — each used to
// carry its own `<prefix>: ${msg}` write + `process.exit(code)` closure.
// plugin/test/gate-script-base.test.mjs ratchets that shape to zero, so a NEW copy reds the suite
// instead of quietly re-growing the family.
export function makeCliFail(prefix: string, asJson: boolean, exitCode: number = 2): (msg: string) => number {
  return (msg: string) => {
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
    else console.error(`${prefix}: ${msg}`);
    return exitCode;
  };
}

// ── isDirectEntry ───────────────────────────────────────────────────────────────────────────────────
// Standard "is this file being run directly?" check for CLI scripts.
// Usage (expectedBase is REQUIRED — see below):
//   if (isDirectEntry(import.meta, undefined, "tool-name")) main(process.argv).then(code => process.exit(code));
//
// BUNDLER-FRIENDLY (gap-shipped-ts-files-are-not-bundled-80-raw-typescript-in-the-artifact): when a
// plugin .ts is bundled into a single ESM file, EVERY inlined module shares the bundle's
// `import.meta.url`, so the URL-equality check alone returns true for imported libraries too — the
// library's top-level CLI block would fire while another tool runs. Callers therefore pass their own
// canonical basename as `expectedBase`; the check requires the executed file's basename to match,
// which holds for the entry in both source and bundle forms and never for an inlined library (the
// bundle's basename is the entry's, not the library's).
//
// ⛔ The bare `isDirectEntry(import.meta)` form NO LONGER EXISTS, on purpose
// (gap-drivers-yml-interval-not-honored-for-routine-kinds). It compared `realpath(argv[1])` against
// `import.meta.url`, which is a FILE identity — correct in the source layout, but under bundling the
// whole inlined module set shares one file, so every inlined module's guard became true at once and
// the FIRST one in bundle order won. Measured 2026-09-13 on the shipped `plugin/scripts/dist/`
// bundles: `dist/{goal,quality-gate,meta}-driver.js` all executed `pool-quality-judge`'s main (the
// first inlined library carrying a bare guard) instead of their own — the routine drivers therefore
// printed the pool judge's JSON and exited 0 in <1s, and the supervisor respawned them every
// `--restart-delay` (5s). The declared `drivers.yml <kind>.interval_ms` never entered the cadence
// because the driver process never reached its resident loop. Making `expectedBase` REQUIRED is the
// mechanism, not a reminder: a bare guard is now a type error instead of a silent wrong-module run.
// `importMeta` is kept ONLY for call-site compatibility (100+ callers pass it positionally) and is
// deliberately not consulted — module identity cannot come from the URL under bundling.
export function isDirectEntry(importMeta: ImportMeta, argv1: string | undefined, expectedBase: string): boolean {
  void importMeta; // identity is name-based, never URL-based (see above)
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// ── isDirectEntrySafe ────────────────────────────────────────────────────────────────────────────────
// Fail-closed wrapper around isDirectEntry: returns false on ANY throw instead of letting it escape
// the top-level CLI guard. Extracted (routine `semantic-dedup-scan`, finding `invoked-directly-guard`,
// runId `semantic-dedup-scan-1793780123988`, verdict real-duplication, suggestedAction extract) from
// freshness-producer-coverage-check.ts / probe-fallback-path-check.ts / serve-binding-literal-check.ts /
// worktree-namespace-literal-check.ts / ls-mutation-reading.ts / registry-path-literal-check.ts, which
// each carried an identical try/catch-to-false IIFE differing only in the filename literal. Callers now
// write:
//   if (isDirectEntrySafe("tool-name")) process.exit(main(process.argv.slice(2)));
export function isDirectEntrySafe(expectedBase: string): boolean {
  try {
    // `importMeta` is deliberately not consulted by isDirectEntry (identity is name-based, never
    // URL-based — contract above), so the wrapper passes undefined rather than gate-script-base.ts's
    // own import.meta. That also keeps this pure library (no CLI block) from matching
    // symlink-mirror-invocation.test.mjs's GUARD_PATTERN (`/isDirectEntry\(import\.meta/`), which
    // discovers guarded CLIs by code position and would otherwise false-red gate-script-base.ts on
    // its silent no-args symlink invocation.
    return isDirectEntry(undefined as unknown as ImportMeta, undefined, expectedBase);
  } catch {
    return false;
  }
}

// ── git helpers ─────────────────────────────────────────────────────────────────────────────────────
// The ONE in-process `git <args...>` runner for gate scripts. Extracted (routine `semantic-dedup-scan`,
// finding `git-helper-collector-gate`, runId `semantic-dedup-scan-1790995446200`, verdict
// real-duplication, suggestedAction extract) from build-evidence-collector.ts / build-evidence-gate.ts,
// which each carried a byte-identical private copy of `GitResult` + `git()`.
//
// FAIL-CLOSED by contract: a git command failure is a DISTINGUISHABLE result (`ok:false` + `error`),
// never conflated with a legitimately empty diff (`ok:true` + empty stdout) — hard rule 3b. This module
// deliberately exports only the fail-closed form, so no caller can mistake "git could not run" for
// "git said nothing".

export interface GitResult {
  ok: boolean;
  stdout: string;
  error?: string;
}

/** Run `git <args...>` in `cwd`. Returns trimmed stdout on success; a failed invocation is a RESULT
 *  (`ok:false`, `error` = git's own stderr, or a note that the process never ran), not an exception.
 *
 *  The INVOCATION is git-runner.ts's (semantic-dedup-scan finding `git-wrapper-eight-contracts`,
 *  runId `semantic-dedup-scan-1796827307783`). This wrapper used to build a SHELL string
 *  (`git … ${args.join(" ")}`), so an argument containing a space was silently re-split; the shared
 *  runner passes argv verbatim.
 *
 *  ⚠️ `-c core.quotepath=false` (gap-c-quote-sibling-path-emitters-unswept, hard rule 5b): this is
 *  the shared git exit for every consumer of this module. git C-quotes non-ASCII pathnames by
 *  default, and its path-emitting callers (`diff --numstat` in build-evidence-collector /
 *  build-evidence-gate, `log --diff-filter=A --name-only`) classify or key on that path — a
 *  `"goals/\346..."` cell would be counted as a code file / never match its key. (The runner adds
 *  the flag for every call; the success/failure fold stays here.) */
export function git(args: string[], cwd: string): GitResult {
  const r = runGit(cwd ?? process.cwd(), args, { timeout: 10_000 });
  if (r.status !== 0) {
    return { ok: false, stdout: "", error: r.stderr.trim() || (r.status === -1 ? "git could not be invoked" : `git exited ${r.status}`) };
  }
  return { ok: true, stdout: r.stdout.trim() };
}

/** The last commit that touched `relPath` (repo-relative) in `cwd`, or "" when git cannot answer.
 *  Extracted (routine `semantic-dedup-scan`, finding `ident-fcdeccc5d81b054c`, runId
 *  `semantic-dedup-scan-1791142275270`, verdict real-duplication, suggestedAction extract) from
 *  run-identity.ts / stage-receipt.ts, which each carried a byte-identical `deriveWorkflowSourceCommit`
 *  wrapping the same `git log -1 --format=%H -- <path>` invocation. Both callers returned "" on a
 *  failed invocation, so a never-committed path and an un-runnable git stay one "" result — this
 *  helper preserves exactly that. */
export function gitLastCommitForPath(cwd: string, relPath: string): string {
  const result = git(["log", "-1", "--format=%H", "--", relPath], cwd);
  return result.ok ? result.stdout : "";
}

/** The factory shape every `deriveBaseCommit` caller supplies: `makeError(code, message)` returns a
 *  structured `.code`-carrying Error — `codedError` above, the shared constructor the former
 *  run-identity / stage-receipt private helpers (`identityError` / `receiptError`) folded into — so
 *  the extracted body can throw a typed error without knowing which module is calling. Same seam as
 *  `JsonArgErrorFactory` above. */
export type BaseCommitErrorFactory = (code: string, message: string) => Error;

/** Resolve `cwd`'s HEAD commit, FAIL-CLOSED: a git invocation that cannot run is never an empty
 *  string — it throws through the caller's factory with code `base-commit-unresolved` (hard rule 3b:
 *  "git could not answer" must stay distinguishable from a commit value).
 *
 *  Extracted (routine `semantic-dedup-scan`, finding `semantic-dedup-scan|derivebasecommit-pair`,
 *  runId `semantic-dedup-scan-1797167444623`, verdict real-duplication, suggestedAction extract) from
 *  run-identity.ts / stage-receipt.ts, which each carried a byte-identical eight-line private copy
 *  differing ONLY in the error constructor and the message noun. Both already imported this module, so
 *  the shared home existed and the copies were pure maintainability debt.
 *
 *  THE CALLER OWNS HOW THE FAILURE SURFACES (makeError), exactly as with `parseJsonArg`. The message
 *  noun was the ONLY other divergence ("an unbindable identity" vs "an unbindable receipt"), so it is
 *  unified here to the noun-neutral "an unbindable base commit" — the thing actually unbindable at
 *  this seam. No caller's `code` changes (`base-commit-unresolved` is preserved verbatim, and it is
 *  the field the CLIs branch on); no test pins the noun. */
export function deriveBaseCommit(cwd: string, makeError: BaseCommitErrorFactory): string {
  const result = git(["rev-parse", "HEAD"], cwd);
  if (!result.ok) {
    throw makeError(
      "base-commit-unresolved",
      `git rev-parse HEAD failed in ${cwd} — an unbindable base commit is a validation failure`,
    );
  }
  return result.stdout;
}

// ── Deterministic canonical JSON serialization ───────────────────────────────────────────────────────
// The ONE implementation of "single-line JSON whose key ORDER cannot leak into the bytes": top-level
// keys sorted, and each nested plain object's keys sorted too, so two structurally-equal values
// serialize byte-identically regardless of key insertion order. Never lossy — every field survives,
// including array elements and nulls, which are emitted as-is (arrays are NOT re-ordered: their order
// is data, not a set).
//
// WHY THIS EXPORT EXISTS — it is an extraction, not a new idea (same mandate as `flagValue` / `git` /
// `gitLastCommitForPath` above; ADR-004/DIR-091). A `semantic-dedup-scan` pass
// (.quay/routine-findings.jsonl, routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1791631645924`,
// finding `serializeidentity-serializereceipt`, verdict `real-duplication`, suggestedAction `extract`)
// found the body CHARACTER-IDENTICAL under two names — `serializeIdentity` (run-identity.ts) and
// `serializeReceipt` (stage-receipt.ts) — and the same principle-5b sweep of this carrier found a third
// copy inlined in `execution-policy.ts`'s `bindPolicyHash`. All three callers already import this
// module, so the shared accessor belongs here rather than in a new file.
//
// ⛔ ONE NESTING LEVEL, NOT RECURSIVE — deliberately, and this is load-bearing, not an oversight.
// `serializePolicy` (execution-policy.ts) sorts RECURSIVELY and is intentionally left alone; folding it
// onto this helper would change the bytes it hashes. Here, a value nested two levels deep keeps its own
// insertion order. That asymmetry is the pre-extraction behavior of all three call sites (measured, not
// assumed), and the serialized bytes of a stage receipt are HASH-BOUND (contentHash), so widening the
// sort would silently re-hash every existing receipt. Use a recursive serializer where depth is
// unbounded; use this one where the envelope is a flat record of scalars + one level of sub-records.
export function serializeSortedJson(value: unknown): string {
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    const v = source[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const nested: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).sort()) {
        nested[k] = (v as Record<string, unknown>)[k];
      }
      sorted[key] = nested;
    } else {
      sorted[key] = v;
    }
  }
  return JSON.stringify(sorted);
}

// ── JSON stdout emission ─────────────────────────────────────────────────────────────────────────────
// The ONE plugin-side implementation of "print a JSON payload to stdout", in the two shapes the
// plugin's CLI scripts actually use: pretty (2-space indent) and compact (one line). Extraction
// mandate identical to `serializeSortedJson` above; every plugin caller below already imports this
// module, so the shared accessor belongs here rather than in a new file.
//
// WHY (semantic-dedup-scan; .quay/routine-findings.jsonl, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1792033478766`, finding `print-json-three-behaviours`, verdict
// `divergent-implementation`, suggestedAction `extract`): ONE name `printJson` had grown THREE
// bodies — three byte-identical compact helpers (`console.log(JSON.stringify(obj))` in
// run-identity.ts, stage-receipt.ts, workflow-journal.ts), two pretty-printers that are one
// behaviour in two spellings (`console.log(JSON.stringify(x, null, 2))` in guard-lineage-check.ts
// vs ``process.stdout.write(`${JSON.stringify(x, null, 2)}\n`)`` in worktree-process-reaper.ts),
// and a third pretty variant in `packages/quay/src/cli/shared.ts`.
//
// ⛔ THIS IS NOT "the bytes happened to match" — the two shapes are the contract. Each caller keeps
// the shape it had (compact stays compact: its JSON is parsed by tests and other scripts) and only
// the implementation moves here. Both emitters write ONE string + "\n" through `process.stdout`,
// which is byte-for-byte what the `console.log(<string>)` form produced (Node's `format()` returns a
// lone string argument unchanged before appending the newline).
//
// ⛔ THE CORE COPY IS DELIBERATELY NOT FOLDED IN. `packages/quay` never imports plugin sources (the
// plugin consumes the published Core, never the reverse), so `packages/quay/src/cli/shared.ts`'s
// `printJson` is a STRUCTURAL, declared divergence — see the note at that definition. The scan's own
// rationale names this boundary as the thing extraction has to respect.

/** Pretty JSON (2-space indent) + one trailing newline to stdout — the CLI's `--json` shape. */
export function printJson(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}

/** Compact single-line JSON + one trailing newline to stdout — byte-identical to the
 *  `console.log(JSON.stringify(obj))` local helpers it replaces. */
export function printJsonCompact(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

// ── Selftest harness (ADR-018 selfcheck-fixture pattern) ─────────────────────────────────────────────
// The ONE implementation of the per-gate `--selftest` fixture harness. Every ADR-018 selfcheck needs the
// same four things — a `check(name, condition, detail)` assertion, a pass/fail tally, the verdict, and a
// one-line summary — and before this export the whole surface carried its own copy of that bookkeeping
// (semantic-dedup-scan routine, finding `check-harness-three-incompatible-shapes`, runId
// semantic-dedup-scan-1789723686226, verdict real-duplication, suggestedAction extract; ADR-018 itself
// names DIR-091 as the extraction mandate, which M152 executed for parseArgs / verdict emission /
// requireArg / isDirectEntry but NOT for this harness).
//
// ⚠️ `flavor` is NOT a gratuitous knob — it is the CENSUS of the summary spellings the copies had, and
// the copies' outputs are load-bearing (a gate's selftest line is read by humans and, in at least one
// case, asserted by a test: `plugin/test/external-dogfooding-check.test.mjs` matches
// /SELFTEST: all fixture cases PASS\./ — WITH the period). Extracting the harness must therefore NOT
// silently re-word any gate's output; each spelling is preserved verbatim and named here.
//   • "counters"      — per-failure `FAIL: <name>[ — <detail>]` on STDERR; summary
//                       `\n<label> --selftest: N passed, M failed` on STDOUT; verdict `fail === 0`.
//   • "cases"         — `SELFTEST PASS: <name> — <detail>` on STDOUT / `SELFTEST FAIL: …` on STDERR;
//                       summary `\nSELFTEST: all fixture cases PASS` | `SOME FIXTURES FAILED` on STDOUT.
//   • "cases-period"  — same per-case lines; summary `SELFTEST: all fixture cases PASS.` on STDOUT |
//                       `SELFTEST: one or more fixture cases FAILED.` on STDERR (no leading newline).
//
// `detail` is deliberately NOT defaulted: the copies disagreed here by omission, and `${detail}` renders
// an omitted detail as the literal `undefined` under "cases" (matching the copies) while the falsy test
// under "counters" renders it as no suffix at all (also matching). A `detail = ""` default would have
// changed the "cases" output of any call site that omitted it.
//
// `collectFailures` / `dumpFailuresJson` are the shape the five accumulator copies had (execution-policy /
// finding-backpropagate / run-identity / stage-receipt / workflow-journal): the same lines plus
// `JSON.stringify({ ok: false, failures })` on STDOUT when the verdict is fail.
export interface SelftestFailure {
  name: string;
  detail?: string;
}

export type SelftestFlavor = "counters" | "cases" | "cases-period";

export interface SelftestOptions {
  flavor: SelftestFlavor;
  /** "counters" only: the label in `<label> --<verb>: N passed, M failed` (the script's own name). */
  label?: string;
  /** "counters" only: the summary verb. The family has TWO observed spellings — `--selftest` (24 copies)
   *  and `--selfcheck` (pane-state-classify / transcript-delivery-check); the flag each script accepts is
   *  unchanged, only the published summary word is declared here. */
  verb?: "selftest" | "selfcheck";
  /** "cases"/"cases-period": keep every failure's {name, detail} in `failures`. */
  collectFailures?: boolean;
  /** "cases"/"cases-period": print `JSON.stringify({ ok: false, failures })` when the verdict is fail. */
  dumpFailuresJson?: boolean;
}

export interface Selftest {
  /** Assert one fixture case. `detail` is rendered verbatim (see the note above). */
  check(name: string, condition: boolean, detail?: string): void;
  readonly pass: number;
  readonly fail: number;
  readonly allPassed: boolean;
  readonly failures: ReadonlyArray<SelftestFailure>;
  /** Print the flavor's summary line(s) and return the verdict (true = every fixture case passed). */
  report(): boolean;
}

export function createSelftest(opts: SelftestOptions): Selftest {
  const { flavor, label, verb = "selftest", collectFailures = false, dumpFailuresJson = false } = opts;
  let pass = 0;
  let fail = 0;
  let allPassed = true;
  const failures: SelftestFailure[] = [];

  const check = (name: string, condition: boolean, detail?: string): void => {
    if (condition) {
      pass++;
      if (flavor !== "counters") console.log(`SELFTEST PASS: ${name} — ${detail}`);
      return;
    }
    fail++;
    allPassed = false;
    if (flavor === "counters") {
      console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
      return;
    }
    console.error(`SELFTEST FAIL: ${name} — ${detail}`);
    if (collectFailures) failures.push({ name, detail });
  };

  const report = (): boolean => {
    if (flavor === "counters") {
      console.log(`\n${label} --${verb}: ${pass} passed, ${fail} failed`);
      return fail === 0;
    }
    if (flavor === "cases-period") {
      if (allPassed) {
        console.log("SELFTEST: all fixture cases PASS.");
        return true;
      }
      console.error("SELFTEST: one or more fixture cases FAILED.");
      return false;
    }
    console.log(`\nSELFTEST: ${allPassed ? "all fixture cases PASS" : "SOME FIXTURES FAILED"}`);
    if (dumpFailuresJson && !allPassed) console.log(JSON.stringify({ ok: false, failures }));
    return allPassed;
  };

  return {
    check,
    get pass() { return pass; },
    get fail() { return fail; },
    get allPassed() { return allPassed; },
    get failures() { return failures; },
    report,
  };
}

// ── Verifier-script primitives (CLI invocation / carrier read / dual-mode emit) ───────────────────────
// Extraction (routine `semantic-dedup-scan`, finding `server-verifier-twin-scripts`, runId
// `semantic-dedup-scan-1792560001684`, verdict `real-duplication`, suggestedAction `extract`):
// plugin/scripts/server-partial-stop-verify.ts and plugin/scripts/server-restart-inflight-verify.ts
// carried byte-identical private copies of these helpers. Both are TypeScript verifier scripts and
// both already import this module, so the shared accessor belongs here rather than in a new file
// (same mandate as `printJson` / `git` / `serializeSortedJson` above).
//
// ⛔ BEHAVIOR IS PRESERVED, NOT "IMPROVED". The one place the copies disagreed was `runCli`'s spawn
// timeout (180 s in the partial-stop verifier, 300 s in the restart verifier — the latter waits through
// a real driver respawn). That difference is REAL, so the timeout is a PARAMETER; it is not silently
// unified into one value, and the default is the partial-stop copy's 180 s.
//
// ⛔ `out` KEEPS ITS NAME. It is the dual-mode emitter both verifiers call at every exit path (a JSON
// document under `--json`, `k=v` scalars + indented sub-objects otherwise); renaming it would touch
// ~30 call sites for no behavioral gain and would make this extraction's diff unreadable.

/** One completed CLI invocation, as the verifiers need it: the argv actually used (they record it as
 *  evidence) plus the three readings callers branch on. A spawn failure is `exit: -1`, never a throw. */
export interface CliRun {
  argv: string[];
  exit: number;
  stdout: string;
  stderr: string;
}

/** The argv `runCli` spawns, factored out so the `.ts`/`.js` branch is OBSERVABLE without executing
 *  (the CI Node floor cannot run a `.ts` fixture at all — hard rule 4 推论三: a contract readable
 *  only on the dev host is not measured). A `.ts` entry gets `--experimental-strip-types`; a built
 *  `.js` entry must NOT. `--no-warnings` is unconditional so Node's type-stripping notice never
 *  pollutes a captured stdout. */
export function cliArgv(cli: string, args: string[]): string[] {
  const stripTypes = cli.endsWith(".ts") ? ["--experimental-strip-types"] : [];
  return [process.execPath, "--no-warnings", ...stripTypes, cli, ...args];
}

/** Run the Core CLI entry `cli` with `args` in `cwd`. `timeoutMs` is a parameter because the two
 *  original copies genuinely disagreed (see the note above) — not a tunable offered for its own sake. */
export function runCli(cli: string, args: string[], cwd: string, timeoutMs = 180000): CliRun {
  const argv = cliArgv(cli, args);
  const r = spawnSync(argv[0], argv.slice(1), { cwd, encoding: "utf8", timeout: timeoutMs });
  return { argv, exit: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** Promise sleep, for the verifiers' polling windows. THE single definition for plugin/scripts:
 *  `driver-runtime.ts` re-exports it and every former private copy imports it (semantic-dedup-scan
 *  finding `sleep-duplicates-existing-export`, runId `semantic-dedup-scan-1794036444725`, 2026-11-07 —
 *  three carriers carried this byte-identical body while `driver-runtime.ts` exported a fourth copy). */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Does `v` look like an ISO-8601 instant that a criterion's
 *  `time.strptime(s[:19], "%Y-%m-%dT%H:%M:%S")` can parse? The AC-254/AC-256 criteria report exit 3
 *  for a non-ISO `at`, so the producers must not emit one. */
export function isIsoInstant(v: unknown): boolean {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v);
}

/** Normalize an ISO-8601 instant to EPOCH SECONDS (integer) — the unit the batch-merge freshness
 *  gate measures (`suite_freshness = int(time.time() - finishedAt)`). Single implementation for the
 *  two callers that used to carry byte-identical private copies (full-suite-runner.ts's suite-state
 *  write and mirror-full-suite-state.ts's fan-in mirror write; semantic-dedup-scan finding
 *  `to-epoch-seconds-copied`, 2026-10-28). Behavior is deliberately the pre-extraction one — an
 *  unparseable string yields NaN, exactly as both copies did. */
export function toEpochSeconds(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

/** Emit a verifier's result document: pretty JSON when `json`, else the `k=v` scalars of `doc` on one
 *  line followed by one indented `<k>: <json>` line per object-valued field. Byte-identical to the
 *  private copies it replaces (including the field ORDER: scalars first, then objects). */
export function out(json: boolean, doc: Record<string, unknown>): void {
  if (json) process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
  else {
    const parts = Object.entries(doc)
      .filter(([, v]) => typeof v !== "object")
      .map(([k, v]) => `${k}=${String(v)}`);
    process.stdout.write(parts.join(" ") + "\n");
    for (const [k, v] of Object.entries(doc)) {
      if (v && typeof v === "object") process.stdout.write(`  ${k}: ${JSON.stringify(v)}\n`);
    }
  }
}

/** Resolve the Core CLI entry: an explicit `--cli` when it exists, else this checkout's
 *  `packages/quay/bin/quay.ts` under `repoRootForDefault`. `null` is the caller's USAGE outcome.
 *
 *  The root is PASSED IN rather than resolved here so this module keeps no tie to the repo layout —
 *  a caller points it at the tree it means (`repoRoot()`), and a test can point it at a fixture. */
export function resolveCliPath(explicit: string | undefined, repoRootForDefault: string): string | null {
  if (explicit) return fs.existsSync(explicit) ? explicit : null;
  const devEntry = path.join(repoRootForDefault, "packages", "quay", "bin", "quay.ts");
  return fs.existsSync(devEntry) ? devEntry : null;
}

/** The unified server's state carrier (`.quay/server.json`), workspace-relative. It is the same
 *  literal Core's `server-state.ts` publishes; ⛔ it is not IMPORTED from there because this module is
 *  inlined into every shipped bundle entry that imports it, and pulling Core (and its write path) in
 *  would grow all of them for one string. */
export const SERVER_STATE_REL = ".quay/server.json";

/** The subset of the carrier the server verifiers read. ⛔ Deliberately LAX (`pid` + `services[]`
 *  only): this reader must still read a carrier the ACTUAL host wrote, and a stricter reader would
 *  turn a less-complete live carrier into "unreadable" (⇒ NOT-EVALUATED) — a behavior change, which a
 *  dedup extraction must not make. `up` is optional: only some call sites consult it. */
export interface ServerCarrier {
  pid: number;
  services: Array<{ name: string; host: string; port: number; up?: boolean }>;
}

/** Read the unified server carrier. Absent / unreadable / ill-shaped all yield `null` — exactly the
 *  contract of the private copies this replaces. Callers translate `null` into their own
 *  distinguishable NOT-EVALUATED verdict (硬规则 3b); none of them reads it as "not running". */
export function readServerCarrier(root: string): ServerCarrier | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, SERVER_STATE_REL), "utf8")) as ServerCarrier;
    if (!j || !Array.isArray(j.services) || !Number.isInteger(j.pid)) return null;
    return j;
  } catch {
    return null;
  }
}

// ── checker CLIs: the ONE main template ──────────────────────────────────────────────────────────────
// Extracted from the four literal/static checkers whose `main()` bodies were identical glue differing
// only in NAME, help text and the per-violation render, plus the third member of the report-shaped
// sibling they share it with (routine `semantic-dedup-scan`, finding `literal-checker-main-pairs`,
// runId `semantic-dedup-scan-1796485979137`, verdict `real-duplication`, suggestedAction `extract`):
//
//   runCheckerCli — kernel-sibling-resolution-check / target-identity-literal-check
//                   (`--root` / `--json` / `--no-block`; three-state verdict, exit 0/1/3)
//   runReportCli  — worktree-namespace-literal-check / serve-binding-literal-check /
//                   registry-path-literal-check (`--root` / `--json`; `{ok, reason}` report, exit 0/1)
//
// Each caller now supplies only what is genuinely ITS OWN: the checker name, its help text, the check
// function and — for the report family — how its advisory block renders. The flag spec, the root
// resolution, the `--json` arm, the verdict prefix, the stream choice and the exit-code mapping live
// ONCE here, so a sixth literal checker cannot re-grow a private copy of them without reddening
// `plugin/test/literal-checker-main-template.test.mjs`.
//
// ⛔ TWO templates, not one, on purpose: their output CONTRACTS differ (a three-state verdict with a
// distinct exit 3 and a REPORT-ONLY downgrade vs a two-state report). Folding them into one
// spec-blob would move each caller's real divergence into a config object and leave nothing shared to
// read; two named templates keep the shared part shared and the differing part visible.

export type CheckerCliStatus = "pass" | "fail" | "not-evaluated";

export interface CheckerCliVerdict {
  status: CheckerCliStatus;
  /** The non-JSON body, WITHOUT a trailing newline (`noBlock` is only meaningful for `fail`). */
  text: (ctx: { status: CheckerCliStatus; noBlock: boolean }) => string;
  /** The `--json` body. */
  json: unknown;
}

export interface CheckerCliSpec {
  /** Checker basename — the message prefix AND the program name `parseArgs` prints in a usage error. */
  name: string;
  /** Full `--help` text (a trailing newline is appended when absent). */
  helpText: string;
  /** Root used when `--root` is absent — each checker's OWN default (⛔ not always cwd). */
  defaultRoot: string;
  /** Accept `--no-block` and let it downgrade FAIL to a 0 exit (REPORT-ONLY)? */
  allowNoBlock?: boolean;
  /** Write a non-pass verdict to stderr (the default) or stdout. */
  failStream?: "stderr" | "stdout";
  run: (root: string) => CheckerCliVerdict;
}

export interface ReportCliSpec<R extends { ok: boolean; reason: string }> {
  /** Checker basename — the `PASS|FAIL` line prefix AND the program name in a usage error. */
  name: string;
  /** Root used when `--root` is absent (default: cwd — the report family's own convention). */
  defaultRoot?: string;
  check: (root: string) => R;
  /** Advisory/tail block printed after the first line; "" when there is none. Include its OWN
   *  trailing newline — the template appends none, so a checker that prints no tail adds none. */
  render?: (report: R) => string;
}

/** Exit code for one verdict. NOT-EVALUATED keeps its own code 3 and is NEVER downgraded by
 *  `--no-block` (an unreadable input is not a pass — hard rule 3b); `--no-block` turns FAIL into 0. */
export function checkerVerdictExitCode(status: CheckerCliStatus, noBlock: boolean): number {
  if (status === "not-evaluated") return 3;
  if (noBlock) return 0;
  return status === "pass" ? 0 : 1;
}

/** The shared `<--root>` / `<--json>` [`<--no-block>`] input language — declared ONCE. Passing the
 *  checker name as the program name keeps parseArgs' usage/`--help` line naming THIS checker rather
 *  than this module. `unknown: "skip"` is the retired private loops' behavior (drop the token, consume
 *  NOTHING after it) — see the `unknown` key's contract above. */
function parseRootJson(argv: string[], name: string, allowNoBlock: boolean): ParsedArgs {
  return parseArgs(["node", name, ...argv], {
    minArgs: 0,
    usage: allowNoBlock ? "[--root <dir>] [--json] [--no-block]" : "[--root <dir>] [--json]",
    unknown: "skip",
    flags: {
      root: { type: "string" },
      json: { type: "boolean" },
      ...(allowNoBlock ? { "no-block": { type: "boolean" } } : {}),
    },
  });
}

/** Run a three-state checker's CLI. `--help` is answered BEFORE parsing (usage first, exit 0, no
 *  business side effect — the shared help contract). Returns the process exit code. */
export function runCheckerCli(argv: string[], spec: CheckerCliSpec): number {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(spec.helpText.endsWith("\n") ? spec.helpText : `${spec.helpText}\n`);
    return 0;
  }
  const parsed = parseRootJson(argv, spec.name, spec.allowNoBlock === true);
  const root = path.resolve(typeof parsed.flags.root === "string" ? parsed.flags.root : spec.defaultRoot);
  const noBlock = spec.allowNoBlock === true && parsed.flags["no-block"] === true;
  const verdict = spec.run(root);
  if (parsed.flags.json === true) {
    process.stdout.write(`${JSON.stringify(verdict.json)}\n`);
  } else {
    // PASS (and a downgraded REPORT-ONLY) is an answer; RED and NOT-EVALUATED are not.
    const toStderr = verdict.status !== "pass" && (spec.failStream ?? "stderr") === "stderr";
    (toStderr ? process.stderr : process.stdout).write(`${verdict.text({ status: verdict.status, noBlock })}\n`);
  }
  return checkerVerdictExitCode(verdict.status, noBlock);
}

/** Run a report-shaped checker's CLI (`{ok, reason}` verdict). Returns the process exit code. */
export function runReportCli<R extends { ok: boolean; reason: string }>(argv: string[], spec: ReportCliSpec<R>): number {
  const parsed = parseRootJson(argv, spec.name, false);
  const root = typeof parsed.flags.root === "string" ? parsed.flags.root : spec.defaultRoot ?? process.cwd();
  const report = spec.check(root);
  if (parsed.flags.json === true) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      `${spec.name}: ${report.ok ? "PASS" : "FAIL"} — ${report.reason}\n${spec.render ? spec.render(report) : ""}`,
    );
  }
  return report.ok ? 0 : 1;
}

// ── the TEXT-FILE checker CLI face (finding `dispatch-check-cli-shell`) ─────────────────────────────
// The THIRD member of the checker-CLI family, and the only one that reads a FILE for its carrier.
// TWO carriers — plugin/scripts/dispatch-preference-check.ts and
// dispatch-record-fingerprint-reason-check.ts — each carried the whole shell: the `--root` / `--file` /
// `--json` / `--help` token loop, the two-level `plugin/scripts` repo-root default, the `readFileSync`
// + its absent branch, the `JSON.stringify(result, null, 2)` arm, the `PASS` / `RED` lines, the 0/1
// exit map and the `isDirectEntry` guard (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798198775097`, finding `dispatch-check-cli-shell`, kind
// `same-symbol-multi-file`, verdict `real-duplication`, requested action
// `extract runTextCheckerCli({resolvePath, check, render, onAbsent})`).
//
// ⛔ THE ABSENT-FILE POLICY IS THE ONE THING THAT IS NOT SHARED, and it is why this is a THIRD template
// rather than the two carriers being folded into `runReportCli`. The same `readFileSync` throw means
// two OPPOSITE things: for dispatch-preference-check a missing preference file is RED (the preference
// is load-bearing — no file, no tendency, no dispatch authority), for
// dispatch-record-fingerprint-reason-check a missing record file is PASS (no dispatch ⇒ nothing to
// verify). That is `onAbsent`, and a template that defaulted it to a boolean would make one carrier's
// PASS the other carrier's silence (硬规则 3b).
//
// The three faces, kept separate on purpose — each has a different OUTPUT CONTRACT:
//   · runCheckerCli     — `--root` / `--json` / `--no-block`; three-state verdict, exit 0/1/3
//   · runReportCli      — `--root` / `--json`; the carrier's `check(root)` owns its own I/O
//   · runTextCheckerCli — `--root` / `--file` / `--json`; THIS template reads the file, and the
//     carrier supplies only what a judged TEXT means (`check` / `render`) and what an ABSENT file
//     means (`onAbsent`).

export interface TextCheckerOutput {
  /** The exit code this answer maps to — 0/1 for the two-state family, any code a policy needs. */
  exitCode: number;
  /** Which stream the lines belong on: an answer goes to stdout, a RED does not. */
  stream: "stdout" | "stderr";
  /** Output lines, WITHOUT trailing newlines (one is appended per line). */
  lines: string[];
}

export interface TextCheckerCliSpec<R> {
  /** Checker basename — the prefix of the usage errors AND the program name parseArgs prints. */
  name: string;
  /** Full `--help` text (a trailing newline is appended when absent). */
  helpText: string;
  /**
   * Root used when `--root` is absent. DEFAULT: this module's own two-level parent — the
   * `plugin/scripts` carrier convention (`<repo>/plugin/scripts/../..`), i.e. exactly the value every
   * existing carrier computed privately. ⛔ A carrier that lives OUTSIDE `plugin/scripts` must pass its
   * own: the default is a coincidence of location, not a fact about the caller.
   */
  defaultRoot?: string;
  /** `--file` semantics: the target path, from the resolved root and the RAW `--file` value. */
  resolvePath: (root: string, fileOverride?: string) => string;
  /** Judge the file's text. Pure — the template owns the read. */
  check: (text: string, filePath: string) => R;
  /** Render a judged result. Supplies the exit code for the `--json` arm too, so ONE function owns
   *  "this judgment is a pass" instead of two that can drift. */
  render: (result: R, filePath: string) => TextCheckerOutput;
  /** What a missing/unreadable file MEANS for this checker. `json` is passed so the policy can keep
   *  its carrier's `--json` output shape (the machine-readable body is the carrier's result type). */
  onAbsent: (filePath: string, json: boolean) => TextCheckerOutput;
}

/** This module's two-level parent = `<repo>` for every `plugin/scripts` carrier. LAZY on purpose: it
 *  runs only when a carrier's own `main()` runs (i.e. never inside a bundle that inlined this module,
 *  where `import.meta.url` would name the bundle instead of plugin/scripts). */
function defaultScriptsRepoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function emitTextCheckerOutput(out: TextCheckerOutput): number {
  const sink = out.stream === "stderr" ? process.stderr : process.stdout;
  for (const line of out.lines) sink.write(`${line}\n`);
  return out.exitCode;
}

/** Run a text-file checker's CLI. Returns the process exit code. */
export function runTextCheckerCli<R>(argv: string[], spec: TextCheckerCliSpec<R>): number {
  const parsed = parseArgs(["node", spec.name, ...argv], {
    minArgs: 0,
    usage: "[--root <dir>] [--file <path>] [--json]",
    unknown: "reject",
    help: "return",
    errors: "return",
    flags: { root: { type: "string" }, file: { type: "string" }, json: { type: "boolean" } },
  });
  if (parsed.help === true) {
    process.stdout.write(spec.helpText.endsWith("\n") ? spec.helpText : `${spec.helpText}\n`);
    return 0;
  }
  // A usage error keeps the carriers' pre-extraction text: `<checker>: unknown argument: <token>`.
  if (parsed.error !== undefined) {
    process.stderr.write(`${spec.name}: ${parsed.error}\n`);
    return 2;
  }
  // parseArgs only rejects `--flag` spellings; a BARE stray token is what the retired private loops
  // rejected too, so it must not be dropped here (硬规则 3b — an unread argument is not "no arguments").
  if (parsed.args.length > 0) {
    process.stderr.write(`${spec.name}: unknown argument: ${parsed.args[0]}\n`);
    return 2;
  }

  const rootArg = typeof parsed.flags.root === "string" ? parsed.flags.root : undefined;
  const root = path.resolve(rootArg ?? spec.defaultRoot ?? defaultScriptsRepoRoot());
  const fileOverride = typeof parsed.flags.file === "string" ? parsed.flags.file : undefined;
  const json = parsed.flags.json === true;
  const filePath = spec.resolvePath(root, fileOverride);

  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch {
    // The absent-file policy: RED for the preference checker, PASS for the record checker.
    return emitTextCheckerOutput(spec.onAbsent(filePath, json));
  }

  const result = spec.check(text, filePath);
  if (json) {
    // The `--json` body is the carrier's judged result; the EXIT CODE still comes from `render`.
    const { exitCode } = spec.render(result, filePath);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return exitCode;
  }
  return emitTextCheckerOutput(spec.render(result, filePath));
}

// ── the ROUTINE-ROUND CLI face (finding `routine-cli-main-triplicate`) ─────────────────────────────
// `plugin/scripts/*-routine.ts` carriers (coldstart-carrier / ready-pool-apply-overhead-ab-refresh /
// report-refresh) each owned a byte-identical ~303-token `main()`: the `--root` / `--json` /
// `--no-run` spec, the cwd fallback, the assemble-then-section config fallback, the JSON-vs-line
// output, and the 0/1/3 exit map. Only five VALUES differed per carrier (usage text, default config,
// the two config readers, the no-run Fact, the round runner) — so the skeleton lives HERE once and
// each carrier supplies those five. A semantic-dedup-scan pass (routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1797766620698`, finding `routine-cli-main-triplicate`) measured the
// triplicate; ready-pool had already drifted by one extra config field and one extra Fact key, which
// is exactly the drift a copied skeleton produces.
//
// ⛔ THE EXIT MAP IS THREE-VALUED, NOT A BOOLEAN (硬规则 3b): 0 = the carrier is a verified
// measurement, 1 = the round RAN and failed (named reason), 3 = NOT-EVALUATED (disabled / halted /
// not due / stopped-mid-round). Folding 3 into 0 would make 「didn't run」 indistinguishable from
// 「ran and passed」; folding it into 1 would make a refusal look like a defect.

/** The `{present, config, error}` reading every routine's `loop.<section>:` reader returns. */
export interface RoutineRoundConfigRead<C> {
  present: boolean;
  config: C | null;
  error: string | null;
}

/** A round Fact's READ face, declared STRUCTURALLY on purpose: this base must not import
 *  `driver-runtime.ts` (which imports THIS module — a type-only import would still close an
 *  import-graph cycle). `driver-runtime.ts`'s `Fact` is assignable to this shape. */
export interface RoutineRoundFact {
  name: string;
  value: unknown;
  state: "verified" | "not-evaluated" | "failed" | "instrument-dark";
  reason: string | null;
}

/** Build a routine carrier's `fact(state, value, reason)` writer around its OWN routine name (the
 *  name is a `.quay/routine-last-run.json` key, so it must stay a per-carrier value). */
export function makeRoutineFact(name: string): (state: RoutineRoundFact["state"], value: unknown, reason: string) => RoutineRoundFact {
  return (state, value, reason) => ({ name, value, state, reason });
}

export interface RoutineRoundCliSpec<C, R extends RoutineRoundFact> {
  /** Full `--help` text (a trailing newline is appended when absent). */
  usage: string;
  /** The config an ASSEMBLED-but-undeclared routine runs at (no `loop.<section>:` declared, but a
   *  tracked demand assembled the routine). */
  defaultConfig: C;
  /** Read `loop.<section>:` — `{present, config, error}` (fail-closed and OBSERVABLE). */
  readConfig: (root: string) => RoutineRoundConfigRead<C>;
  /** Assemble the routine from the workspace: `routine` is non-null iff a declaration or a tracked
   *  demand exists. */
  assemble: (root: string) => { routine: unknown | null; error: string | null };
  /** The Fact recorded when `--no-run` suppressed the producer — the SAME shape a real round writes,
   *  carrying its own `action: "no-run"`, so 「asked not to run」 never shares a shape with 「ran」. */
  noRun: () => R;
  /** Run the round through the carrier's own producer. */
  run: (ctx: { root: string; read: RoutineRoundConfigRead<C> }) => R | Promise<R>;
}

/** Run a routine-round carrier's CLI. `--help` is answered BEFORE parsing (usage first, exit 0, no
 *  business side effect — the shared help contract). Returns the process exit code. */
export async function runRoutineRoundCli<C, R extends RoutineRoundFact>(
  argv: string[],
  spec: RoutineRoundCliSpec<C, R>,
): Promise<number> {
  const parsed = parseArgs(argv, {
    minArgs: 0,
    usage: "[--root <dir>] [--json] [--no-run]",
    flags: {
      root: { type: "string" },
      json: { type: "boolean" },
      "no-run": { type: "boolean" },
    },
    help: "return",
    errors: "return",
    unknown: "reject",
  });
  if (parsed.help) return helpExit(spec.usage);
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }
  const flags = parsed.flags;
  // An EMPTY `--root=` is the same "not supplied" as an absent flag: the cwd fallback is part of
  // the input language this template absorbed (⛔ a resolved "" would be the process cwd by luck).
  const root = path.resolve(typeof flags.root === "string" && flags.root !== "" ? flags.root : process.cwd());
  const assembled = spec.assemble(root);
  const section = spec.readConfig(root);
  // An explicit section wins. With no section: a tracked demand assembles the routine at the declared
  // default cadence; an UNREADABLE demand also assembles it (recording `failed`) so the outage is
  // visible (硬规则 3b/9). ⛔ `present:false` is a real third value — the routine is not assembled.
  const read: RoutineRoundConfigRead<C> = section.present
    ? section
    : assembled.routine
      ? { present: true, config: spec.defaultConfig, error: assembled.error }
      : { present: false, config: null, error: assembled.error };
  const round = flags["no-run"] === true ? spec.noRun() : await spec.run({ root, read });
  if (flags.json === true) process.stdout.write(`${JSON.stringify(round, null, 2)}\n`);
  else process.stdout.write(`${round.name}: ${round.state} — ${round.reason ?? ""}\n`);
  if (round.state === "verified") return 0;
  if (round.state === "failed") return 1;
  return 3;
}

// argv-flags.ts — the ONE argv bag parser (`parseFlags`) and its bag type, a kernel leaf.
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding `parsecli-nine-divergent`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1798717507069`, kind `divergent-implementation`):
// nine modules carried a private `parseCli` each. Eight live in `plugin/scripts` and now call that
// layer's spec-driven parser (`gate-script-base.ts parseArgs`); the ninth is Core's
// `semantic/graph/graph-projection.ts`, whose `parseCli` calls `parseFlags` — the bag parser every
// Core verb already shares.
//
// ⛔ WHY THE DEFINITION MOVED DOWN, not just the call site: `graph-projection.ts` first imported
// `parseFlags` from `cli/flags.ts`, which adds the directory edge `semantic/graph → cli`. That edge
// CLOSED a fourteen-directory SCC under `packages/quay/src` — measured, not argued:
// `packages/quay/test/directory-cycle.test.mjs` arm 1 reads `sccs` and reds on any SCC outside
// `KNOWN_DIRECTORY_SCCS`, whose shrink-only whitelist is PAID at `[]`. `kernel/` is the placement the
// repo already uses for exactly this shape (`kernel/plain-record.ts`, `kernel/finite-number.ts`, …): a
// ZERO-import leaf — import-graph-check.ts's FOURTH RULE forbids a kernel file from importing anything
// else in the repo — reachable from every layer in the legal direction and unable to participate in a
// cycle. Both `cli/flags.ts` (which re-exports it, so every existing `parseFlags`/`CliFlags` importer
// keeps working unchanged) and `semantic/graph/graph-projection.ts` reach it from there.
//
// No behavior change: the type, the boolean-flag set and the function moved VERBATIM out of
// `cli/flags.ts` (same golden-replay semantics; `packages/quay/test/flags.test.mjs` pins them).

// CliFlags — the dynamic flag bag produced by parseFlags/parseVerbless.
// Flag values are strings (--key value), booleans (a bare --key), or arrays of
// strings (repeated flags, e.g. --label A --label B). The object is keyed
// arbitrarily by whichever flags a command surface declares, so it is typed as
// a loose `any`-valued record — restoring the dynamic-shape behavior of the
// pre-migration bin/quay.ts dispatch (gap-cli-import-command-migration-into-src
// dropped the type; the handlers read verb-specific fields like gate/file/json/
// provider/root directly off it).
export type CliFlags = Record<string, any>;

// DIR-103-A (M223): known boolean flags — when a flag name is in this set,
// parseFlags sets flags[key]=true WITHOUT consuming the next token (it stays
// a positional / next flag). Name-scoped and safe: `--dry-run` is already a
// pure boolean on the `init` surface (:1077) and no command anywhere takes a
// value after it, so this changes no existing command's parse.
const BOOLEAN_FLAGS = new Set(["dry-run"]);

/**
 * gap-native-cli-task-edit-unknown-flag-silent-success: an opt-in, DATA-driven
 * allowlist for one verb's flag surface.
 *
 * Without it `parseFlags` accepts every `--whatever` (by design — it is a
 * generic bag parser). A caller that then reads only the flags it knows turns
 * a typo (`--statuz done`) into an empty patch that still reports success:
 * output identical in shape to a real write (hard rule 3b — "could not
 * understand the input" must not share an output with "valid"). Passing
 * `allowedFlags` makes that distinguishable: `unknownFlags` is non-empty and
 * the CALLER must treat it as a usage error (exit 1, zero writes).
 *
 * The set is a Set (data), not a chain of `if (key === ...)`: adding a flag is
 * a one-line data edit, and the guard is one membership test.
 */
export interface ParseFlagsOptions {
  /** Flag names WITHOUT the leading `--` that the calling verb declares. */
  allowedFlags?: ReadonlySet<string>;
}

export function parseFlags(
  argv: string[],
  opts: ParseFlagsOptions = {},
): { flags: CliFlags; positional: string[]; unknownFlags: string[] } {
  const flags = {};
  const positional = [];
  // First-seen order, deduped (`--statuz a --statuz b` names the flag once).
  const unknownFlags: string[] = [];
  const seenUnknown = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (opts.allowedFlags && !opts.allowedFlags.has(key) && !seenUnknown.has(key)) {
        seenUnknown.add(key);
        unknownFlags.push(key);
      }
      // DIR-103-A (M223): known boolean flags never consume the next token
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          // QX-016 (experiment 4, iteration 4): support repeated flags (e.g. --label A --label B).
          // If the key already has a value, convert to array or push to existing array.
          // This fixes CB-013 (CLI last-wins bug): previously `flags[key] = next` silently
          // overwrote any prior value, so --label A --label B silently used only B.
          if (flags[key] !== undefined && flags[key] !== true) {
            flags[key] = Array.isArray(flags[key]) ? [...flags[key], next] : [flags[key], next];
          } else {
            flags[key] = next;
          }
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(a);
    }
  }
  return { flags, positional, unknownFlags };
}

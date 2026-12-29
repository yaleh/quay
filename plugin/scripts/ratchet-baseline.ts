// ratchet-baseline.ts — the ONE reader/writer for this repo's shrink-only ratchet baseline files.
//
// Why this module exists (tasks/gap-routine-semantic-dedup-scan-baseline-reader-septuplication, the
// `semantic-dedup-scan` routine's `baseline-reader-septuplication` finding, kind
// `identity-replication`, verdict `real-duplication`): SEVEN readers of the identical 12-line body
// had accumulated under five names — readBaseline / readDodSuiteLineBaseline /
// readBareDirTouchesBaseline / readWiringClaimAcProbeBaseline / readOneEntryBaseline / readRatchet —
// each "read the ratchet file, parse `# baseline-count:`, build the set of non-comment lines", and
// THREE copies of the shrink-only writer diverged only in their header comment and their reason
// nouns. Identical bodies under different names are not three mechanisms; they are ONE mechanism
// that three future fixes would have had to find three times.
//
// WHAT IS SHARED is exactly the mechanism: the header token, the absent-file reading
// (`{ baseline: empty, baselineCount: null }` — 硬规则 3: an absent file is "nothing listed", which
// is the shrink-only floor, NOT an unevaluated state the way a missing *input* would be), the
// non-comment-line set, and the shrink-only guard (ceiling + "no NEW entries").
//
// WHAT IS NOT SHARED is everything each consumer genuinely owns: the file path, the header prose,
// the noun its entries are called, and what the author should do instead of adding an entry. Those
// stay at the call site, passed in — so a call site cannot silently inherit another's wording.
//
// ⛔ The two narrower ceiling-only parsers that used to live in test-framework-policy-check.ts and
// test-isolation-check.ts ARE now this module's `parseBaselineCount` below
// (tasks/gap-routine-semantic-dedup-scan-parse-baseline-count-divergent-anchor, the
// `semantic-dedup-scan` routine's `parse-baseline-count-divergent-anchor` finding, kind
// `same-symbol-multi-file`, verdict `divergent-implementation`). The two bodies were byte-identical
// to EACH OTHER and they read the token with an end-ANCHORED regex
// (`^#\s*baseline-count:\s*(\d+)\s*$`) while every entry-set reader here read it with
// `BASELINE_COUNT_RE` — same token, same files, TWO grammars. The anchored one was the WEAKER:
// `# baseline-count: 51 (frozen)` reads 51 for the entry-set consumers and null for the
// ceiling-only ones, and a null ceiling is "no ceiling enforced" (硬规则 3b) ⇒ a trailing annotation
// silently disabled the commit-surviving AC4 backstop the parser exists to supply. ONE token now has
// ONE grammar and ONE home; the anchored form is retired. Recorded, not silently dropped (硬规则 5b).

import fs from "node:fs";
import path from "node:path";

/** The ceiling token every baseline file carries in its header. Deliberately UNANCHORED at the end
 * (this is the regex the seven readers used) so the shared reader changes no existing behaviour.
 *
 * `[ \t]*` after the `#` is the ONE widening on top of the shipped `# ` form: a token separated by
 * zero or more spaces/tabs was read by NEITHER grammar before (the anchored copy allowed it, the
 * readers did not), so widening here can only turn "no ceiling" into "the ceiling that is written",
 * never the reverse. Everything after the token name is unchanged (`\s*(\d+)`, no end anchor) so the
 * change stays a strict superset of the grammar the seven readers shipped with. */
export const BASELINE_COUNT_RE = /^#[ \t]*baseline-count:\s*(\d+)/m;

export interface RatchetBaseline {
  /** The non-comment, non-blank lines, trimmed — one entry per line. */
  baseline: Set<string>;
  /** The `# baseline-count:` header value; `null` when the token is absent (no ceiling enforced). */
  baselineCount: number | null;
}

/** The CEILING-ONLY half of the token, read from a *string*: the consumers that never build the
 * entry set (test-framework-policy-check.ts, test-isolation-check.ts) call this directly, and
 * `parseRatchetBaselineText` below is built on it — so the two contracts share one grammar rather
 * than one grammar each. Returns `null` when the token is absent (no ceiling enforced) — NOT 0,
 * which would be a ceiling of zero (硬规则 3b). */
export function parseBaselineCount(text: string): number | null {
  const m = text.match(BASELINE_COUNT_RE);
  return m ? Number(m[1]) : null;
}

/** The entry-line grammar of a ratchet data file, as a LIST: one entry per non-blank, non-comment
 * (`#`-initial) line, trimmed, in the order authored (duplicates kept — the callers that want a
 * Set collapse them themselves).
 *
 * Why this is here rather than at each consumer (tasks/
 * gap-routine-semantic-dedup-scan-parse-line-list-identical, the `semantic-dedup-scan` routine's
 * `parse-line-list-identical` finding, kind `byte-identical-body`, verdict `real-duplication`):
 * `test-framework-policy-check.ts`'s `parseExemptionList` and `test-isolation-check.ts`'s
 * `parseViolationList` carried byte-identical split/trim/filter bodies under two names, in two
 * files that both already import this module — and `parseRatchetBaselineText` held a THIRD copy of
 * the same grammar inline. The non-comment-line set is named in this module's header as SHARED
 * mechanism; the entry NOUN ("exemptions" / "violations") is what each consumer owns, so their
 * exported wrappers stay and delegate here (硬规则 5b: fix the source, not one copy).
 *
 * `\r?\n` (not `\n`) is the grammar the three extracted bodies used — pinned, not incidental: a
 * CRLF-authored data file must not leave a trailing `\r` glued to every entry. */
export function parseRatchetEntryLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
}

/** Parse a baseline file's TEXT into `{ baseline, baselineCount }`. Pure — the unit-testable half. */
export function parseRatchetBaselineText(text: string): RatchetBaseline {
  return { baseline: new Set(parseRatchetEntryLines(text)), baselineCount: parseBaselineCount(text) };
}

/** The absolute path of a committed baseline file: `<root>` + the consumer's own
 * repo-root-relative constant, joined segment-by-segment so the constant's `/` separators never
 * survive into a platform path.
 *
 * Why this is here (tasks/gap-routine-semantic-dedup-scan-baseline-file-quad, the
 * `semantic-dedup-scan` routine's `baseline-file-quad` finding, kind `byte-identical-body`,
 * verdict `real-duplication`): FOUR ratchets (host-repo-surface-ratchet, import-graph-check,
 * quay-init-closure-ratchet, sh-census-check) each exported a `baselineFile(root)` whose body was
 * byte-identical — `path.join(root, ...BASELINE_FILE_REL.split("/"))` — differing only in which
 * module-local `BASELINE_FILE_REL` constant it closed over. The mechanism is the path derivation;
 * the constant is what each consumer genuinely OWNS, so it stays at the call site and is passed in
 * (硬规则 5b: the fix is the shared source, not a fifth correct-looking copy). */
export function baselinePath(root: string, rel: string): string {
  return path.join(root, ...rel.split("/"));
}

/** The shrink-only judgment for a baseline FILE ITSELF: no axis of the working-tree baseline may
 *  exceed the git-HEAD baseline. A `head` of `null` is the BOOTSTRAP state (HEAD carries no
 *  baseline file yet) — explicitly labelled, never read as "no constraint" (硬规则 3b).
 *
 *  Why this is here (tasks/gap-routine-semantic-dedup-scan-baseline-shrink-only-copy, the
 *  `semantic-dedup-scan` routine's `baseline-shrink-only-copy` finding, kind
 *  `same-symbol-multi-file`, verdict `real-duplication`): import-graph-check, sh-census-check and
 *  shipped-set-rules each exported a `checkBaselineShrinkOnly` with the SAME three-way body (head
 *  null ⇒ bootstrap, worktree null ⇒ no raise, otherwise compare every axis), diverging only in
 *  where the axis list came from (`Object.keys(worktree)` vs each module's `BASELINE_AXES`). The
 *  mechanism is the judgment; the AXIS LIST is what each ratchet genuinely owns, so it stays at
 *  the call site and is passed in. The follow-up finding
 *  (tasks/gap-routine-semantic-dedup-scan-check-baseline-shrink-only-2x, the `semantic-dedup-scan`
 *  routine's `check-baseline-shrink-only-2x` finding, kind `identity-replication`, verdict
 *  `real-duplication`) then flagged the REMAINING byte-identical two-line wrappers that the first
 *  pass left behind in import-graph-check and sh-census-check, and removed them too: those callers
 *  now call THIS function directly with their own `BASELINE_AXES` (硬规则 5b — the fix is the
 *  shared source, not a re-bind wrapper). */
export function checkBaselineShrinkOnly<A extends string>(
  worktree: Record<A, number> | null,
  head: Record<A, number> | null,
  axes: readonly A[],
): { raised: A[]; bootstrap: boolean } {
  if (head === null) return { raised: [], bootstrap: true };
  if (worktree === null) return { raised: [], bootstrap: false };
  return { raised: axes.filter((k) => worktree[k] > head[k]), bootstrap: false };
}

/** The verdict every ratchet reports: the per-axis OVER list, the per-axis baseline RAISE list, the
 *  git-HEAD baseline it compared against, and the explicitly-labelled BOOTSTRAP state. */
export interface RatchetJudgeVerdict<A extends string, B> {
  ok: boolean;
  over: A[];
  baselineRaised: A[];
  headBaseline: B | null;
  /** true = HEAD does not carry the baseline file yet (bootstrap) — labelled, never "no constraint". */
  bootstrap: boolean;
}

/** The OVER + shrink-only judgment as ONE body: `over` names the axes whose reading exceeds the
 *  baseline, `checkBaselineShrinkOnly` answers whether the working-tree baseline was raised past
 *  git HEAD, and `ok` is both being empty.
 *
 *  Why this is here (tasks/gap-routine-semantic-dedup-scan-ratchet-judge, the `semantic-dedup-scan`
 *  routine's `ratchet-judge` finding, kind `same-symbol-multi-file`, verdict `real-duplication`,
 *  runId `semantic-dedup-scan-1798112340226`): sh-census-check#judge and shipped-set-rules#judge
 *  were the SAME five-field body differing only in their Baseline type, and import-graph-check#judge
 *  was that core plus three extra blocked axes. The mechanism is the over+shrink verdict; what each
 *  ratchet genuinely OWNS stays at its call site — its `Baseline` interface, its `BASELINE_AXES`,
 *  and (import-graph only) the extra blocked axes it ANDs onto `ok`. A consumer composes:
 *  `{...core, ok: core.ok && !…}`.
 *
 *  ⛔ The two FACADES that survived that extraction are now GONE (the same routine's later
 *  `judge-facade-pair` finding, kind `byte-identical-body`, verdict `real-duplication`, runId
 *  `semantic-dedup-scan-1798544557602`): sh-census-check#judge and shipped-set-rules#judge were
 *  byte-identical one-line bodies — `judgeRatchet(measured, baseline, worktree, head,
 *  BASELINE_AXES)` — so a reader saw two entry points and one mechanism, and a future fix would
 *  have had to find both. Their two exported `RatchetVerdict` interfaces are likewise now type
 *  aliases of `RatchetJudgeVerdict` below rather than second declarations of the same five fields.
 *  Each consumer calls `judgeRatchet` with its own axes, which is what import-graph-check did all
 *  along. The per-consumer part was never the verdict; it is the axis list and the Baseline type.
 *
 *  `measured`/`baseline` are deliberately `Record<A, number>` rather than `B`: each consumer's
 *  baseline may carry extra non-axis fields (shipped-set's recorded `shipped` reading), and those
 *  are NOT something this judgment may silently start reading as an axis. Only `axes` decides what
 *  is measured, in the CALLER's order — so `over` stays a stable, caller-owned list. */
export function judgeRatchet<A extends string, B extends Record<A, number>>(
  measured: Record<A, number>,
  baseline: Record<A, number>,
  worktree: B | null,
  head: B | null,
  axes: readonly A[],
): RatchetJudgeVerdict<A, B> {
  const over = axes.filter((k) => measured[k] > baseline[k]);
  const shrink = checkBaselineShrinkOnly(worktree, head, axes);
  return {
    ok: over.length === 0 && shrink.raised.length === 0,
    over,
    baselineRaised: shrink.raised,
    headBaseline: head,
    bootstrap: shrink.bootstrap,
  };
}

/** Read `<root>/<baseline rel>`. Absent file ⇒ `{ baseline: empty, baselineCount: null }` — the
 * shrink-only floor, identical for every ratchet (a ratchet that was never created has nothing
 * listed). */
export function readRatchetBaseline(root: string, rel: string): RatchetBaseline {
  const p = baselinePath(root, rel);
  if (!fs.existsSync(p)) return { baseline: new Set(), baselineCount: null };
  return parseRatchetBaselineText(fs.readFileSync(p, "utf8"));
}

// ── The DELTA (new / resolved / growth), the write precondition, and the report rows ─────────────
//
// Why these live here too (tasks/gap-routine-semantic-dedup-scan-ratchet-runcli-dup, the
// `semantic-dedup-scan` routine's `ratchet-runcli-dup` finding, kind `divergent-implementation`,
// verdict `real-duplication`): `task-ac-carryover-check.ts` and `task-contract-check.ts` re-derived
// the SAME four pieces inside their `runCli` bodies — the growth predicate, the baseline/resolved
// formulas, the `--write-ratchet` precondition, and the JSON/text rows that report them — and
// `threshold-scope-check.ts` carried a THIRD copy that had already DRIFTED (it never saw a
// `subset`/`noBlock` axis, so its predicate was the same expression minus two conjuncts). Reading
// the mechanism off three call sites is how the drift went unnoticed; it is one mechanism.
//
// What stays at each call site is what each consumer genuinely OWNS: its own entry label, which of
// the four axes it even has flags for, and the extras it adds to the report row. The axes the two
// checkers suppress are OPTIONS with a falsy default, so the drifted third consumer gets its old
// behaviour back by passing nothing — the extraction cannot widen it.

/** The baseline-vs-current reading every ratchet reports. */
export interface RatchetDelta {
  /** true = the baseline carries no `# baseline-count:` token yet (bootstrap: there is nothing to
   *  grow against, so the first entries are RECORDED rather than reported as a breach). */
  firstBaseline: boolean;
  /** Current entries the baseline does not list, in the caller's own order. */
  newOnes: string[];
  /** Baseline entries no longer present, sorted — always empty when the comparison is suppressed. */
  resolved: string[];
  /** true = new entries appeared outside a bootstrap / suppressed / re-baselined run. */
  growth: boolean;
}

/** The axes that suppress the comparison. Each one is a REAL caller axis (each maps to a flag or a
 *  mode one consumer actually has), not a knob added for symmetry. */
export interface RatchetDeltaOptions {
  /** The current set is a SUBSET of the store (a per-file run): an entry absent from it is not
   *  "resolved" and a new one is not growth. */
  subset?: boolean;
  /** The consumer RECORDS new entries to a grow-only ledger instead of gating on them. */
  noBlock?: boolean;
  /** The consumer deliberately accepts new entries (`--allow-growth`). */
  allowGrowth?: boolean;
  /** The consumer deliberately re-anchors the baseline (`--reset-baseline`). */
  reset?: boolean;
}

/** Compute the delta. Pure — no disk read: the caller passes the `RatchetBaseline` it read. */
export function diffRatchetBaseline(
  current: readonly string[],
  { baseline, baselineCount }: RatchetBaseline,
  { subset = false, noBlock = false, allowGrowth = false, reset = false }: RatchetDeltaOptions = {},
): RatchetDelta {
  const firstBaseline = baselineCount === null;
  const newOnes = current.filter((e) => !baseline.has(e));
  const resolved = !subset && baseline.size > 0 ? [...baseline].filter((e) => !current.includes(e)).sort() : [];
  const growth = !noBlock && !subset && !firstBaseline && newOnes.length > 0 && !allowGrowth && !reset;
  return { firstBaseline, newOnes, resolved, growth };
}

/** The `--write-ratchet` PRECONDITION: the flag is set, the run is not a growth breach, the set is
 *  complete (not a subset scan), and the run is not `--no-block` (a non-blocking run never mutates
 *  the shrink-only baseline — the grow-only ledger is its accounting). A consumer with no
 *  subset/no-block mode passes neither, and the call reduces to `flag && !growth`. */
export function ratchetWriteRequested(
  writeRatchetFlag: boolean,
  delta: Pick<RatchetDelta, "growth">,
  { subset = false, noBlock = false }: { subset?: boolean; noBlock?: boolean } = {},
): boolean {
  return writeRatchetFlag && !delta.growth && !subset && !noBlock;
}

/** The `ratchet` row every consumer emits in its `--json` report: the same five keys in the same
 *  order. Extras (`ledger`, `writeOutcome`, ceiling-breach flags) stay at the call site. */
export interface RatchetReportRow {
  baselineCount: number | null;
  currentCount: number;
  newViolations: string[];
  resolved: string[];
  growth: boolean;
}

export function ratchetReportRow(
  baselineCount: number | null,
  currentCount: number,
  delta: Pick<RatchetDelta, "newOnes" | "resolved" | "growth">,
): RatchetReportRow {
  return {
    baselineCount,
    currentCount,
    newViolations: delta.newOnes,
    resolved: delta.resolved,
    growth: delta.growth,
  };
}

/** The label the new-entry term carries: `--no-block` RECORDS (`recorded (non-blocking)`) instead
 *  of gating. One spelling per arm, because each consumer's own test pins the bytes. */
export function ratchetNewEntriesLabel(noBlock: boolean): string {
  return noBlock ? "recorded (non-blocking)" : "new since baseline";
}

/** The resolved term's label. A caller that reworded it would silently change what its own test
 *  pins, so it is spelled once here. */
export const RATCHET_RESOLVED_LABEL = "resolved";

/** `label: N (a, b, …)` — the ONE rendering of a ratchet entry list (the count AND the entries, and
 *  no empty `()` when there are none). */
export function formatRatchetTerm(label: string, entries: readonly string[]): string {
  return `${label}: ${entries.length}${entries.length ? ` (${entries.join(", ")})` : ""}`;
}

export interface WriteRatchetOptions {
  /** The DELIBERATE one-shot re-baseline: bypasses the shrink-only guard ONCE and re-anchors the
   * ceiling to the current entry set. The caller must record the before/after run output. */
  reset?: boolean;
  /** The file's own header lines (each a complete `# …` line), written above the ceiling token.
   * Per-consumer prose — the reason this is a parameter and not a shared constant. */
  headerLines: string[];
  /** What this ratchet's entries are called in the over-ceiling refusal, e.g. "unowned ACs". */
  entriesLabel: string;
  /** What a single not-in-the-baseline entry is called in the new-entry refusal, e.g. "unowned AC(s)".
   * Separate from `entriesLabel` because the two sentences are not derivable from one another
   * (comparing "NEW unowned AC(s)" with "NEW violation(s)") and a fallback would silently reword a
   * refusal the consumer's own test pins. */
  newEntryLabel: string;
  /** The over-ceiling refusal's closing advice, e.g. "fix violations, do not add them". */
  overCeilingAdvice: string;
}

/** The shrink-only writer. Refuses (ok:false, no write) when the current entries exceed the ceiling
 * or introduce an entry the baseline does not already list — the list can only get SHORTER. */
export function writeRatchetBaseline(
  root: string,
  rel: string,
  currentEntries: string[],
  { reset = false, headerLines, entriesLabel, newEntryLabel, overCeilingAdvice }: WriteRatchetOptions,
): { ok: boolean; reason: string } {
  const p = baselinePath(root, rel);
  const { baseline, baselineCount } = readRatchetBaseline(root, rel);
  const ceiling = reset ? currentEntries.length : (baselineCount ?? currentEntries.length);
  if (!reset && currentEntries.length > ceiling) {
    return { ok: false, reason: `current ${entriesLabel} (${currentEntries.length}) exceed the ratchet ceiling (${ceiling}) — the list can only get SHORTER; ${overCeilingAdvice}` };
  }
  if (!reset && baseline.size > 0) {
    const newOnes = currentEntries.filter((e) => !baseline.has(e));
    if (newOnes.length > 0) {
      return { ok: false, reason: `refusing to write: ${newOnes.length} NEW ${newEntryLabel} not in the baseline — the list can only get SHORTER: ${newOnes.slice(0, 5).join(", ")}${newOnes.length > 5 ? "…" : ""}` };
    }
  }
  const lines = [
    ...headerLines,
    "# baseline-count: " + ceiling,
    "",
    ...currentEntries,
    "",
  ];
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, lines.join("\n"));
  return { ok: true, reason: reset
    ? `ratchet baseline RESET to ${currentEntries.length} entry/entries (ceiling re-anchored to ${ceiling})`
    : `ratchet list written (${currentEntries.length} entry/entries; ceiling ${ceiling})` };
}

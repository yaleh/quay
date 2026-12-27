// core/semantic-warmup-carriers.ts — the semantic-warmup CARRIER layer (disk shapes + readers +
// writers), extracted out of `cli/semantic-warmup.ts` so a NON-cli consumer can read the carriers
// without importing the CLI.
//
// ── WHY THIS FILE EXISTS (routine `architecture-analysis`, finding
//    `directory-cycle-src-root-report-cli-11-dirs`, runId `architecture-analysis-1797679467587`) ──
// `report/report-service.ts` needs to read what a warmup run froze (snapshot + journal) and what a
// coordinated projects run did. It used to import those readers from `cli/semantic-warmup.ts`,
// which closed an 11-directory module cycle (report → cli → "" (src root) → fan-in → … → report).
// The readers themselves never needed the CLI surface: they are fs/path over
// `.quay/semantic-cache/warmup*/<runId>/`. Moving them to this leaf (a layer BELOW both `cli/` and
// `report/`) lets each consumer import the single definition without pointing at the other
// (硬规则 5b: one definition, not a copy).
//
// ── WHAT LIVES HERE, AND WHAT DOES NOT ─────────────────────────────────────────────────────────
// HERE: the on-disk document shapes (run / snapshot / projects-run), the path helpers, and the
// read/write/fold functions over them. ⛔ No planning, no model calls, no CLI verbs, no config
// parsing — a caller of this module cannot trigger work, only read or persist state.
// NOT HERE: `cli/semantic-warmup.ts` keeps the planner, the drain loop, the lifecycle verbs and the
// manifest canonicalizer; it re-exports everything below so its existing import surface (tests,
// `plugin/scripts/*`) is unchanged.
//
// ── READERS ARE TRI-STATE, NEVER BOOLEAN (硬规则 3/3b) ─────────────────────────────────────────
// Every `read*` returns `{ <doc>: null, present, error }` so 「absent」, 「present but unreadable」
// and 「present and readable」 stay three distinct readings; a caller that treated a missing file as
// an empty document would silently report 「nothing was frozen」.

import fs from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import type { WarmupTarget } from "../semantic/task-semantic-service.ts";
import type { SemanticJobProvenance, SemanticTransport } from "./profile-roles.ts";

// ── names, carriers ───────────────────────────────────────────────────────────────────────────
export const SEMANTIC_WARMUP_RUN_SCHEMA = "quay-semantic-warmup-run/v1";
export const SEMANTIC_WARMUP_SNAPSHOT_SCHEMA = "quay-semantic-warmup-snapshot/v1";
export const SEMANTIC_WARMUP_DIR_REL = path.join(".quay", "semantic-cache", "warmup");

// ── types ─────────────────────────────────────────────────────────────────────────────────────
export interface WarmupContract {
  servedModel: string;
  extractionContract: string;
  promptSchema: string;
  canonicalizationVersion: string;
}

export interface WarmupSnapshotCounts {
  tasks: number;
  tasksWithoutShape: number;
  sections: number;
  eligible: number;
  hit: number;
  miss: number;
  dangling: number;
  deferred: number;
  tombstoned: number;
  /** Sections a PREVIOUS manifest already completed (the routine's second witness). */
  completedFromManifest: number;
}

export interface WarmupSnapshotDocument {
  schema: typeof SEMANTIC_WARMUP_SNAPSHOT_SCHEMA;
  runId: string;
  root: string;
  workspaceScope: string;
  frozenAt: string;
  contract: WarmupContract;
  /** The run's priority order: task `updatedAt` newest-first, then aging, then identity. */
  order: string[];
  targets: WarmupTarget[];
  counts: WarmupSnapshotCounts;
  snapshotSource: string;
}

export interface WarmupRunConfig {
  batchSize: number;
  maxConcurrency: number;
  callTimeoutMs: number;
  roundWallMs: number;
  maxAttempts: number;
}

/**
 * ONE carrier's EXACT token accounting (Anthropic's own `usage` object, field-for-field).
 *
 * ⛔ Every field is `null` ⇔ THAT reading was not reported — never `0`. 「The carrier said zero
 * input tokens」 and 「the carrier did not say」 are different facts, and a zero-filled field makes
 * them the same shape (硬规则 3b). Which carrier reported what is on the record itself: the direct
 * HTTP carrier reads its own response body, the Claude Code carrier reads its launcher's `result`
 * event, and each call's ledger line says which one it was (`transport`).
 */
export interface WarmupTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  /** Prompt tokens SERVED FROM the cache — billed differently from `inputTokens`, so they are
   *  recorded as their own reading rather than folded in. */
  cacheReadInputTokens: number | null;
  /** Prompt tokens WRITTEN TO the cache by this call. */
  cacheCreationInputTokens: number | null;
}

/** The four components, in the ONE order every reader/writer uses. */
export const WARMUP_TOKEN_FIELDS = ["inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"] as const;
export type WarmupTokenField = (typeof WARMUP_TOKEN_FIELDS)[number];

/**
 * WHERE a `costUsd` figure came from — the field that keeps a CLIENT-side fallback estimate from
 * being read as the provider's own price list.
 *
 *   · `claude-code-total-cost-usd` — the Claude Code launcher's OWN `total_cost_usd`. It is priced
 *     by the client against the model alias it was given; for an alias the client does not
 *     recognise (`v4.1flash-anthropic`) that is a fallback table, ⛔ NOT the served provider's
 *     price. It is recorded (it is the only money reading there is) and LABELLED as exactly that.
 *   · `unreported` — the carrier reported token counts but no money at all (the direct HTTP carrier
 *     reports usage, not price). ⛔ Not `0`: no figure exists.
 *   · `mixed` — a run whose calls reported different sources (e.g. resumed over another carrier).
 *     The per-call source is on every `batch` journal line, so the mix stays answerable.
 */
export type WarmupPriceSource = "claude-code-total-cost-usd" | "unreported" | "mixed";
/** The unit a `costUsd` figure is denominated in. `null` ⇔ there is no figure (⛔ never `""`). */
export type WarmupPriceUnit = "usd";

/** What a run-level token reading is: the sum of what was reported, plus the reason it may be a
 *  LOWER BOUND rather than a total. `tokens: null` ⇔ nothing was reported at all. */
export interface WarmupTokenReading {
  tokens: WarmupTokenUsage | null;
  /** Non-null ⇔ at least one of the four components is missing or was not reported by every call.
   *  ⛔ The reason travels WITH the reading: a partial sum presented bare reads as a total. */
  tokensReason: string | null;
}

export function emptyTokenUsage(): WarmupTokenUsage {
  return { inputTokens: null, outputTokens: null, cacheReadInputTokens: null, cacheCreationInputTokens: null };
}

/** Sum two readings component-wise: absent + absent = absent; absent + reported = reported (the
 *  caller's `tokensReason` says the total is then a lower bound). `undefined` is accepted as absent
 *  so a document written before the field existed cannot be summed into a fabricated 0. */
export function addTokenUsage(total: WarmupTokenUsage | null | undefined, add: WarmupTokenUsage | null | undefined): WarmupTokenUsage | null {
  const base = total ?? null;
  const next = add ?? null;
  if (next === null) return base;
  if (base === null) return { ...next };
  const sum = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  const out = emptyTokenUsage();
  for (const field of WARMUP_TOKEN_FIELDS) out[field] = sum(base[field], next[field]);
  return out;
}

/** Fold one call's price source into the run's: same ⇒ itself, absent ⇒ the new one, different ⇒
 *  `mixed` (⛔ never the last one seen — that would hide a carrier swap). */
export function mergePriceSource(current: WarmupPriceSource | null, next: WarmupPriceSource | null): WarmupPriceSource | null {
  if (next === null) return current;
  if (current === null) return next;
  return current === next ? current : "mixed";
}

/** The human/machine reason that goes WITH a price reading. */
export function priceReasonOf(source: WarmupPriceSource | null, declaredModel: string | null): string | null {
  if (source === null) return null;
  if (source === "claude-code-total-cost-usd") {
    const model = declaredModel === null ? "the requested model alias" : `the requested alias '${declaredModel}'`;
    return `costUsd is the launcher's own total_cost_usd for ${model} — a CLIENT-side fallback estimate, ⛔ not the served provider's price`;
  }
  if (source === "unreported") return "no carrier reported a money figure for these calls (the direct carrier reports token counts, not price)";
  return "this run's calls reported more than one price source — read each call's own `batch` journal line";
}

/**
 * Build the run-level token reading from the summed values plus the per-component REPORTING counts.
 *
 * ⛔ A component that only SOME calls reported sums to a lower bound, and the reason says so: a
 * drain that mixes a carrier reporting cache tokens with one that does not must not publish a
 * smaller number as if it were the whole spend.
 */
export function tokenReadingOf(
  tokens: WarmupTokenUsage | null,
  calls: number,
  reported: { inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number },
  units: { completed: number; failedUnreported: number } = { completed: 0, failedUnreported: 0 },
): WarmupTokenReading {
  if (tokens === null || calls === 0) {
    return { tokens: null, tokensReason: calls === 0 ? "no model call has completed yet, so there is no token reading" : "no call reported a token usage object" };
  }
  const gaps: string[] = [];
  for (const field of WARMUP_TOKEN_FIELDS) {
    if (tokens[field] === null) gaps.push(`${field}: no call reported it (⛔ null, not 0)`);
    else if (reported[field] < calls) gaps.push(`${field}: reported by ${reported[field]} of ${calls} call(s) — the sum is a LOWER BOUND`);
  }
  if (gaps.length === 0 && units.failedUnreported === 0) return { tokens, tokensReason: null };
  // A call that FAILED and reported no usage still spent tokens the reading cannot see. ⛔ Named,
  // never folded in as if it had been measured — and named even when all four components were
  // reported (a failed call that DID report its usage is already inside the sum, so it is not
  // counted here: the sentence must stay true of what it describes).
  const notes = [...gaps];
  if (units.failedUnreported > 0) notes.push(`${units.failedUnreported} failed call(s) reported no reading, so tokens spent on them are NOT counted`);
  return { tokens, tokensReason: notes.join("; ") };
}

/** The non-binding usage telemetry of a run (or of one round). ⛔ Every field is a READING: null
 *  ⇔ it was not reported, never 0. */
export interface WarmupUsage {
  turns: number | null;
  durationMs: number | null;
  /** The money figure a carrier reported — read it WITH `priceSource`: it is the launcher's own
   *  fallback estimate, ⛔ not the served provider's price. */
  costUsd: number | null;
  /** The four EXACT token/cache readings, summed over the calls that reported each one. `null` ⇔
   *  no completed call reported any reading (⛔ never a zero-filled object). */
  tokens: WarmupTokenUsage | null;
  /** WHERE `costUsd` came from. `null` ⇔ no call has recorded a carrier yet (⛔ not 「unreported」,
   *  which is the READING that a carrier reported tokens but no money). */
  priceSource: WarmupPriceSource | null;
  /** The unit `costUsd` is denominated in; `null` ⇔ there is no figure. */
  priceUnit: WarmupPriceUnit | null;
  notes: string[];
}

/** A run/round that has not spent a call yet: every reading ABSENT (⛔ not zero). ONE definition —
 *  the CLI's run head and every round summary open with exactly this shape. */
export function emptyWarmupUsage(): WarmupUsage {
  return { turns: null, durationMs: null, costUsd: null, tokens: null, priceSource: null, priceUnit: null, notes: [] };
}

export interface WarmupRoundSummary {
  index: number;
  startedAt: string;
  endedAt: string;
  wallMs: number;
  /** Batch calls + single-section retry calls this round. */
  calls: number;
  completed: number;
  /** Attempts that ended failed THIS round (retryable or permanent). */
  failed: number;
  /** Selected sections this round did not attempt (wall bound / lifecycle stop), each named. */
  deferred: number;
  singlyRetried: number;
  usage: WarmupUsage;
}

export interface WarmupRunnerRecord {
  pid: number | null;
  argv: string[] | null;
  startedAt: string | null;
  error: string | null;
}

export interface WarmupRunDocument {
  schema: typeof SEMANTIC_WARMUP_RUN_SCHEMA;
  runId: string;
  root: string;
  createdAt: string;
  updatedAt: string;
  /** running | paused | completed | failed | cancelled — five distinct readings. */
  state: "running" | "paused" | "completed" | "failed" | "cancelled";
  terminalReason: string | null;
  config: WarmupRunConfig;
  contract: WarmupContract;
  /**
   * WHICH JOB this drain is and WHICH role/model it spends its calls as (GOAL-923 S2).
   *
   * `null` ⇔ no drain has recorded it yet (a run created but never drained, or one written before
   * the field existed). ⛔ It is NOT 「the default role」: the value is written from the ARGV a call
   * really ran with, so a run that spent calls always carries it, and a run that could not resolve
   * its role records the named `LAUNCHER_UNRESOLVED` reason instead of a fabricated triple.
   */
  provenance: SemanticJobProvenance | null;
  /** The identity the last started batch stopped after (the frozen order's cursor). */
  cursor: string | null;
  rounds: WarmupRoundSummary[];
  totals: { calls: number; completed: number; failed: number; deferred: number };
  usage: WarmupUsage;
  runner: WarmupRunnerRecord;
  /** The journal's record count at the last round boundary; lets a reader see the ledger advancing
   *  without folding it. */
  journalRecords: number;
}

export interface WarmupRunRead {
  run: WarmupRunDocument | null;
  present: boolean;
  /** Non-null ⇔ the file exists but is not a readable run document (⛔ not 「absent」). */
  error: string | null;
}

// ── journal ───────────────────────────────────────────────────────────────────────────────────
export type WarmupJournalRecord =
  | { t: "attempt-start"; identity: string; kind: "batch" | "single"; callId: string; at: string }
  | { t: "attempt-end"; identity: string; callId: string; outcome: "completed" | "failed"; reason: string | null; objectId: string | null; at: string }
  | {
      t: "batch";
      callId: string;
      kind: "batch" | "single";
      items: string[];
      ok: boolean;
      reason: string | null;
      at: string;
      provenance: SemanticJobProvenance | null;
      /** WHICH carrier carried this call. Optional ⇔ a line written before the field existed (the
       *  fold then reports no transport rather than guessing the default — 硬规则 6). */
      transport?: SemanticTransport | null;
      /** This call's OWN exact token reading — the ledger line is where 「what did THIS call cost in
       *  tokens」 stays answerable after the run head has been rewritten many times over. */
      tokens?: WarmupTokenUsage | null;
      /** Where this call's `costUsd` came from, and its unit. Optional for the same reason. */
      priceSource?: WarmupPriceSource | null;
      priceUnit?: WarmupPriceUnit | null;
    }
  | { t: "deferred"; identities: string[]; reason: string; at: string }
  | { t: "lifecycle"; state: string; reason: string | null; at: string };

export interface WarmupJournalFold {
  records: number;
  attemptsByIdentity: Map<string, number>;
  completed: Set<string>;
  /** identities whose attempts are exhausted and that never completed. */
  failedFinal: Map<string, string>;
  /** Last attempt-end failure reason per identity (a retryable failure still carries it). */
  lastFailure: Map<string, string>;
  interrupted: string[];
  deferred: Map<string, string>;
  /** Every completed model call (batch + single-section retry) — one `batch` record each. */
  batches: number;
  batchCalls: number;
  singleCalls: number;
  callIds: string[];
  /** The provenance of the LAST `batch` record that carried one (`null` ⇔ no call recorded it —
   *  ⛔ not 「the default role」). Read off the ledger, so 「what job did this run spend calls as」
   *  is answerable from the journal alone, without trusting `run.json`. */
  provenance: SemanticJobProvenance | null;
  /** The four exact token readings summed over the calls that reported each one (`null` ⇔ none
   *  did). Read off the LEDGER, so a run head written before this field existed still reports what
   *  it spent, and a rewritten head cannot erase a call's own reading. */
  tokens: WarmupTokenUsage | null;
  /** Per-component count of calls that REPORTED the component, and how many calls have completed —
   *  together they turn 「the sum」 into 「the sum, and whether it is a total」 ({@link
   *  tokenReadingOf}). */
  tokensReported: { calls: number; inputTokens: number; outputTokens: number; cacheReadInputTokens: number; cacheCreationInputTokens: number };
  /** Every carrier this run's calls were carried over, sorted — a run that changed carriers is
   *  VISIBLE as two entries (⛔ never flattened to the last one seen). */
  transports: SemanticTransport[];
  /** Where the run's money figure came from (folded with {@link mergePriceSource}), and its unit. */
  priceSource: WarmupPriceSource | null;
  priceUnit: WarmupPriceUnit | null;
  /** Calls that ended `failed` AND reported no token usage: they spent tokens the sum cannot see,
   *  so the reading says so by name. A failed call that DID report its usage is already summed. */
  failedUnreportedCalls: number;
}

export function warmupRunDir(root: string, runId: string): string {
  return path.join(root, SEMANTIC_WARMUP_DIR_REL, runId);
}
export function warmupRunFile(root: string, runId: string): string {
  return path.join(warmupRunDir(root, runId), "run.json");
}
export function warmupSnapshotFile(root: string, runId: string): string {
  return path.join(warmupRunDir(root, runId), "snapshot.json");
}
export function warmupJournalFile(root: string, runId: string): string {
  return path.join(warmupRunDir(root, runId), "journal.jsonl");
}

/** Snapshot/run documents are rewritten at a phase boundary, so a torn file must never be
 *  observable — they go through the kernel's ONE atomic JSON write (hard rule 5b; finding
 *  `semantic-dedup-scan|packages-writejsonatomic-x3`). Re-exported, not re-implemented: this
 *  module's import surface (and `cli/semantic-warmup.ts`'s `export *`) stays unchanged, while the
 *  body — including the temp-file cleanup on failure — has exactly one home. */
export { writeJsonAtomic };

export function appendWarmupJournal(root: string, runId: string, record: WarmupJournalRecord): void {
  const file = warmupJournalFile(root, runId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
}

/** Fold the append-only journal into the resume witness. An unparseable line is COUNTED (it is a
 *  torn write, not 「no record」) and skipped; everything it may have carried is then honestly
 *  un-proven, and the caller re-attempts those identities (never skips them). */
export function foldWarmupJournal(root: string, runId: string): WarmupJournalFold {
  const fold: WarmupJournalFold = {
    records: 0,
    attemptsByIdentity: new Map(),
    completed: new Set(),
    failedFinal: new Map(),
    lastFailure: new Map(),
    interrupted: [],
    deferred: new Map(),
    batches: 0,
    batchCalls: 0,
    singleCalls: 0,
    callIds: [],
    provenance: null,
    tokens: null,
    tokensReported: { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
    transports: [],
    priceSource: null,
    priceUnit: null,
    failedUnreportedCalls: 0,
  };
  const file = warmupJournalFile(root, runId);
  let raw = "";
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return fold;
  }
  const open = new Map<string, number>();
  for (const line of raw.split("\n")) {
    const text = line.trim();
    if (text === "") continue;
    let rec: WarmupJournalRecord;
    try {
      rec = JSON.parse(text) as WarmupJournalRecord;
    } catch {
      fold.records += 1;
      continue;
    }
    fold.records += 1;
    if (rec.t === "attempt-start") {
      fold.attemptsByIdentity.set(rec.identity, (fold.attemptsByIdentity.get(rec.identity) ?? 0) + 1);
      open.set(rec.identity, (open.get(rec.identity) ?? 0) + 1);
    } else if (rec.t === "attempt-end") {
      open.set(rec.identity, Math.max(0, (open.get(rec.identity) ?? 0) - 1));
      if (rec.outcome === "completed") {
        fold.completed.add(rec.identity);
        fold.failedFinal.delete(rec.identity);
        fold.lastFailure.delete(rec.identity);
      } else {
        fold.lastFailure.set(rec.identity, rec.reason ?? "FAILED");
      }
    } else if (rec.t === "batch") {
      fold.batches += 1;
      if (rec.kind === "single") fold.singleCalls += 1;
      else fold.batchCalls += 1;
      fold.callIds.push(rec.callId);
      // A record written before this field existed carries `undefined` — keep the LAST recorded
      // triple rather than letting an older line erase a newer reading.
      if (rec.provenance) fold.provenance = rec.provenance;
      // ── the call's own transport / tokens / price provenance ────────────────────────────────
      // `undefined` (a pre-field line) and `null` (a carrier that reported nothing) both leave the
      // counters alone: ⛔ neither is 「zero tokens」. The reporting COUNTS are what let the reader
      // tell 「the sum is the total」 from 「the sum is a lower bound」.
      fold.tokensReported.calls += 1;
      if (rec.transport && !fold.transports.includes(rec.transport)) {
        fold.transports.push(rec.transport);
        fold.transports.sort();
      }
      const tokens = rec.tokens ?? null;
      if (tokens) {
        fold.tokens = addTokenUsage(fold.tokens, tokens);
        for (const field of WARMUP_TOKEN_FIELDS) if (tokens[field] !== null && tokens[field] !== undefined) fold.tokensReported[field] += 1;
      }
      // A FAILED call that reported nothing spent tokens this reading cannot see (a failed call that
      // DID report its usage is already in the sum, so it is not counted here).
      if (!rec.ok && tokens === null) fold.failedUnreportedCalls += 1;
      if (rec.priceSource !== undefined && rec.priceSource !== null) {
        fold.priceSource = mergePriceSource(fold.priceSource, rec.priceSource);
        fold.priceUnit = rec.priceUnit ?? fold.priceUnit;
      }
    } else if (rec.t === "deferred") {
      for (const id of rec.identities) fold.deferred.set(id, rec.reason);
    }
  }
  for (const [identity, count] of open) {
    // An open attempt on a section that was LATER cached is a historical crash record, not work
    // left in limbo: the section is settled, so it is not reported as interrupted. ⛔ Only a
    // section that is still owed work AND has an attempt that never ended is `interrupted`.
    if (count > 0 && !fold.completed.has(identity)) fold.interrupted.push(identity);
  }
  return fold;
}

// ── run / snapshot carriers ───────────────────────────────────────────────────────────────────
function isRunDocument(value: unknown): value is WarmupRunDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return rec.schema === SEMANTIC_WARMUP_RUN_SCHEMA && typeof rec.runId === "string" && typeof rec.state === "string";
}

export function readWarmupRun(root: string, runId: string): WarmupRunRead {
  const file = warmupRunFile(root, runId);
  if (!fs.existsSync(file)) return { run: null, present: false, error: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { run: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { run: null, present: true, error: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isRunDocument(parsed)) return { run: null, present: true, error: `not a ${SEMANTIC_WARMUP_RUN_SCHEMA} document` };
  return { run: parsed, present: true, error: null };
}

export function writeWarmupRun(root: string, run: WarmupRunDocument): void {
  writeJsonAtomic(warmupRunFile(root, run.runId), run);
}

/** Read-modify-write on the run head. Every caller re-reads first, so a lifecycle command from
 *  ANOTHER process (`pause` / `cancel`) is never overwritten by a stale in-memory copy. */
export function mutateWarmupRun(root: string, runId: string, fn: (run: WarmupRunDocument) => void, now: () => Date = () => new Date()): WarmupRunDocument | null {
  const read = readWarmupRun(root, runId);
  if (!read.run) return null;
  fn(read.run);
  read.run.updatedAt = now().toISOString();
  writeWarmupRun(root, read.run);
  return read.run;
}

export function readWarmupSnapshot(root: string, runId: string): { snapshot: WarmupSnapshotDocument | null; present: boolean; error: string | null } {
  const file = warmupSnapshotFile(root, runId);
  if (!fs.existsSync(file)) return { snapshot: null, present: false, error: null };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as WarmupSnapshotDocument;
    if (!parsed || parsed.schema !== SEMANTIC_WARMUP_SNAPSHOT_SCHEMA || !Array.isArray(parsed.targets) || !Array.isArray(parsed.order)) {
      return { snapshot: null, present: true, error: `not a ${SEMANTIC_WARMUP_SNAPSHOT_SCHEMA} document` };
    }
    return { snapshot: parsed, present: true, error: null };
  } catch (e) {
    return { snapshot: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
}

export function listWarmupRunIds(root: string): string[] {
  const dir = path.join(root, SEMANTIC_WARMUP_DIR_REL);
  try {
    return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, "run.json"))).sort();
  } catch {
    return [];
  }
}

// ── the host-level (multi-workspace) run carrier ─────────────────────────────────────────────
export const SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA = "quay-semantic-warmup-projects-run/v1";
export const SEMANTIC_WARMUP_PROJECTS_DIR_REL = path.join(".quay", "semantic-cache", "warmup-projects");

/** One coordinated-manifest row excluded during canonicalization (a workspace that cannot be run).
 *  Declared here because `ProjectsRunDocument` carries the canonical manifest's exclusions. */
export interface ProjectsManifestExclusion {
  index: number;
  name: string;
  rootGiven: string;
  reason: string;
}

export interface ProjectsNotEvaluatedRow {
  index: number;
  name: string;
  rootGiven: string;
  code: "unreadable-root" | "not-a-directory" | "no-workspace-config" | "unreadable-workspace-config" | "invalid-workspace-config" | "unreadable-task-store";
  reason: string;
}

export interface ProjectsRefusal {
  code: "duplicate-realpath" | "duplicate-name" | "unusable-manifest";
  reason: string;
  entries: number[];
  roots: string[];
}

export interface ProjectsRunWorkspace {
  index: number;
  name: string;
  rootGiven: string;
  root: string;
  realRoot: string;
  symlinked: boolean;
  servedModel: string;
  requestedConcurrency: number;
  effectiveConcurrency: number;
  ceiling: number;
  warmupRunId: string | null;
  state: "pending" | "running" | "completed" | "incomplete" | "failed" | "cancelled" | "not-evaluated" | "root-retargeted";
  reason: string | null;
  launcher: { role: string | null; model: string | null; launcher: string | null; error: string | null };
  snapshot: { tasks: number; sections: number; eligible: number; workspaceScope: string; frozenAt: string } | null;
  /** Post-run reading: how many frozen-eligible sections remain. null = NOT MEASURED (never 0). */
  remainingEligible: number | null;
  progress: { calls: number; completed: number; total: number; failed: number; deferred: number; coverageComplete: boolean } | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ProjectsRunReadings {
  peakGlobalInFlight: number;
  peakPerWorkspace: Record<string, number>;
  admissions: number;
  maxWaitAdmissions: number;
  globalMaxConcurrency: number;
  workspaceMaxConcurrency: number;
}

export interface ProjectsRunDocument {
  schema: typeof SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA;
  runId: string;
  hostRoot: string;
  manifestPath: string;
  createdAt: string;
  updatedAt: string;
  state: "running" | "paused" | "completed" | "failed" | "cancelled";
  terminalReason: string | null;
  config: {
    globalMaxConcurrency: number;
    workspaceMaxConcurrency: number;
    batchSize: number;
    maxRounds: number | null;
    callBudget: number | null;
  };
  workspaces: ProjectsRunWorkspace[];
  notEvaluated: ProjectsNotEvaluatedRow[];
  excluded: ProjectsManifestExclusion[];
  refusals: ProjectsRefusal[];
  readings: ProjectsRunReadings;
  verdict: { complete: string[]; incomplete: string[]; failed: string[]; notEvaluated: string[] } | null;
  summary: string | null;
  runner: WarmupRunnerRecord;
  journalRecords: number;
}

export type ProjectsJournalRecord =
  | { t: "workspace-start"; name: string; warmupRunId: string | null; at: string }
  | { t: "workspace-end"; name: string; state: string; calls: number; completed: number; at: string }
  | { t: "workspace-error"; name: string; reason: string; at: string }
  | { t: "lifecycle"; state: string; reason: string | null; at: string }
  | { t: "run-end"; state: string; terminalReason: string | null; at: string };

export function projectsRunDir(hostRoot: string, runId: string): string {
  return path.join(hostRoot, SEMANTIC_WARMUP_PROJECTS_DIR_REL, runId);
}
export function projectsRunFile(hostRoot: string, runId: string): string {
  return path.join(projectsRunDir(hostRoot, runId), "run.json");
}
export function projectsJournalFile(hostRoot: string, runId: string): string {
  return path.join(projectsRunDir(hostRoot, runId), "journal.jsonl");
}

export interface ProjectsRunRead {
  run: ProjectsRunDocument | null;
  present: boolean;
  error: string | null;
}

export function readProjectsRun(hostRoot: string, runId: string): ProjectsRunRead {
  const file = projectsRunFile(hostRoot, runId);
  if (!fs.existsSync(file)) return { run: null, present: false, error: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { run: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { run: null, present: true, error: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object" || rec["schema"] !== SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA || typeof rec["runId"] !== "string") {
    return { run: null, present: true, error: `not a ${SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA} document` };
  }
  return { run: parsed as ProjectsRunDocument, present: true, error: null };
}

export function writeProjectsRun(hostRoot: string, run: ProjectsRunDocument): void {
  writeJsonAtomic(projectsRunFile(hostRoot, run.runId), run);
}

export function appendProjectsJournal(hostRoot: string, runId: string, record: ProjectsJournalRecord): void {
  const file = projectsJournalFile(hostRoot, runId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
}

/** Read-modify-write on the host run head: every caller re-reads first, so a lifecycle command from
 *  ANOTHER process (`pause` / `cancel`) is never overwritten by a stale in-memory copy. */
export function mutateProjectsRun(
  hostRoot: string,
  runId: string,
  fn: (run: ProjectsRunDocument) => void,
  now: () => Date = () => new Date(),
): ProjectsRunDocument | null {
  const read = readProjectsRun(hostRoot, runId);
  if (!read.run) return null;
  fn(read.run);
  read.run.updatedAt = now().toISOString();
  writeProjectsRun(hostRoot, read.run);
  return read.run;
}

export function listProjectsRunIds(hostRoot: string): string[] {
  const dir = path.join(hostRoot, SEMANTIC_WARMUP_PROJECTS_DIR_REL);
  try {
    return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, "run.json"))).sort();
  } catch {
    return [];
  }
}

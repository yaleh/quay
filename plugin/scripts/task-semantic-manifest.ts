#!/usr/bin/env node
// task-semantic-manifest.ts — the round manifest: the ONE durable reading of 「what this round is
// doing, how far it got, and what happens if it stops here」 (task
// gap-quay-task-semantic-maintenance-routine, AC3).
//
// ── WHY A MANIFEST AND NOT 「just run it again」 ────────────────────────────────────────────────
// One round is a sequence of independent, PAID model calls. Whatever writes them must be able to
// answer, after a crash at the K-th section:
//   · which section was being attempted (`last`),
//   · how far the pass/shard counters got,
//   · how many sections are completed / deferred / failed,
//   · and on resume: which sections must NOT be called again.
// The content-addressed store answers the last question on its own when the crash landed after the
// object write — but not when it landed BETWEEN the write and the index rebuild, and not while the
// call was in flight. The manifest is the second witness, and it is the only place the ordering of
// the interruption is legible at all.
//
// ── THE ORDERING IS THE POINT (same discipline as the store) ────────────────────────────────────
// For each section, in this order:
//   ① `attempt-start` (manifest)      — the attempt exists before the call does;
//   ② the model call;
//   ③ the object (+ index rebuild)    — the FACT;
//   ④ `attempt-end` (manifest)        — completed/failed, with the objectId or the reason;
//   ⑤ `round-end` (manifest)          — counts + usage + wall.
// A crash anywhere loses AT MOST the in-flight section's record, and 「no record」 never reads as
// 「completed」: `beginAttempt` writes `pending` BEFORE the call, and resume treats `pending` as
// UNKNOWN (re-attempt, never skip).
//
// ── WRITES ARE ATOMIC REWRITES, NOT APPENDS ────────────────────────────────────────────────────
// The manifest is a single small JSON document rewritten through temp+rename. An append-only log
// would need a reader to fold it; the round's own reading (counts, last) is what an operator looks
// at, and a torn append in the middle of a crash is exactly the shape this must avoid.
// The temp+rename is the KERNEL's single implementation (`writeJsonAtomic`), not a private copy:
// this file was the second instance of the idiom filed by `.quay/routine-findings.jsonl` finding
// `semantic-dedup-scan|task-semantic-lock-private-writejsonatomic` (routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1798458080879`) — same `Math.random()` suffix, same body, and no
// cleanup of a failed write's temp file (the kernel unlinks it). Hard rule 5b: the finding named
// the lock's copy; this byte-identical sibling is why only fixing that one would have left the
// divergent-implementation verdict true.
//
// ── `pass` AND `shard` ARE RECORDED, NOT INTERPRETED ───────────────────────────────────────────
//   shard — index of the contiguous slice of the selected sections this round is working through
//           (the round is split into `maxConcurrency`-sized shards so the recorded position of an
//           interruption names WHICH slice it was in);
//   pass  — 1-based attempt sweep: 1 for the first run over the backlog, 2+ when the round resumes
//           a previous manifest. A resume therefore reads as 「pass 2」, never as a fresh first run.

import fs from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "../../packages/quay/src/kernel/write-json-atomic.ts";
import { servedModelReading, SERVED_MODEL_NOT_READ, SERVED_MODEL_NOT_REPORTED, type RoundManifestProvenance, type SemanticJobProvenance } from "../../packages/quay/src/core/profile-roles.ts";
// The token/price vocabulary lives in the carrier layer — the SAME definitions the warmup drain's
// run status publishes, so 「what did a call spend」 reads the same way on both planes (硬规则 5b).
import {
  addTokenUsage,
  mergePriceSource,
  type WarmupPriceSource,
  type WarmupPriceUnit,
  type WarmupTokenUsage,
} from "../../packages/quay/src/core/semantic-warmup-carriers.ts";

export const TASK_SEMANTIC_MANIFEST_REL = path.join(".quay", "semantic-cache", "routine", "manifest.json");
export const TASK_SEMANTIC_MANIFEST_SCHEMA = "quay-task-semantic-round-manifest/v1";

/** One item's durable state. `pending` is the in-flight marker written BEFORE a call: on resume it
 *  is UNKNOWN (the call may or may not have run), so it is attempted again — never skipped. */
export type ManifestItemState = "pending" | "completed" | "deferred" | "failed" | "single-flight";

export interface ManifestItem {
  identity: string;
  taskId: string;
  slot: string;
  occurrence: number;
  fingerprint: string;
  state: ManifestItemState;
  attempts: number;
  objectId: string | null;
  reason: string | null;
  updatedAt: string;
}

export interface ManifestLast {
  /** 0-based index of the attempt within this round. */
  attempt: number;
  pass: number;
  shard: number;
  at: string;
  phase: "round-start" | "attempt-start" | "attempt-end" | "round-end";
  taskId: string | null;
  slot: string | null;
  occurrence: number | null;
  sectionKey: string | null;
}

export interface ManifestCounts {
  candidates: number;
  completed: number;
  deferred: number;
  failed: number;
  singleFlight: number;
  pending: number;
}

export interface ManifestUsage {
  modelCalls: number;
  /** Sum of the launcher's own readings; `null` ⇔ the stream did not report it. ⛔ Never 0-as-unknown. */
  turns: number | null;
  durationMs: number | null;
  costUsd: number | null;
  /** The four EXACT token/cache readings, summed over the calls that reported each one (`null` ⇔
   *  none did). ⛔ Never a zero-filled object: 「0 tokens」 and 「no reading」 are different facts. */
  tokens: WarmupTokenUsage | null;
  /** WHERE `costUsd` came from — see {@link WarmupPriceSource}. This plane's only money reading is
   *  the launcher's `total_cost_usd`, i.e. the CLIENT's estimate for the alias it was given, ⛔ not
   *  the served provider's price. `null` ⇔ no call has recorded one yet. */
  priceSource: WarmupPriceSource | null;
  /** The unit `costUsd` is denominated in; `null` ⇔ there is no figure. */
  priceUnit: WarmupPriceUnit | null;
  notes: string[];
}

export interface RoundManifest {
  schema: typeof TASK_SEMANTIC_MANIFEST_SCHEMA;
  roundId: string;
  workspaceRoot: string;
  startedAt: string;
  updatedAt: string;
  state: "running" | "interrupted" | "completed" | "failed";
  /**
   * WHICH JOB this round is and WHICH role/model it is spending calls as (GOAL-923 S2).
   *
   * ⛔ `null` ⇔ the caller recorded nothing (a manifest written before this field existed). It does
   * NOT mean 「the default role」: a round that cannot resolve its role FAILS before this document is
   * opened, so 「provenance absent」 and 「provenance is byte-default」 never share a reading.
   *
   * The object ALWAYS carries a `servedModel` key (AC-1046): a round opened before its first call
   * records `null` + `servedModelReason:"…not been read yet"`, and every completed call folds its
   * stream reading in through {@link recordServedModel} — a single value, or the deduplicated SET
   * when calls disagreed (⛔ differences are never silently collapsed).
   */
  provenance: RoundManifestProvenance | null;
  /**
   * THE EXTRACTION NAMESPACE this round's objects are produced under (GOAL-923 S2 alignment,
   * task gap-semantic-report-namespace-alignment). It is the canonical four-field namespace — the
   * same shape a report run records — so an after-the-fact reader can compare the two carriers
   * field-by-field instead of inferring a namespace from whichever code path happens to run now.
   *
   * ⛔ Optional on READ: a manifest written before this field existed is still a valid manifest
   * (`isManifest` deliberately does not tighten). A round written by this version always carries it.
   */
  namespace?: {
    servedModel: string;
    promptSchema: string;
    extractionContract: string;
    canonicalizationVersion: string;
  };
  pass: number;
  shard: number;
  /** THE LAST ATTEMPT of this round (phase `attempt-start`/`attempt-end`). ⛔ The round's own end
   *  does NOT overwrite it: 「where was the interruption」 is the question a resumed or crashed round
   *  must answer, and a round-end record would erase exactly that. The end is carried by
   *  `endedAt`/`state`/`endReason` instead. */
  last: ManifestLast | null;
  counts: ManifestCounts;
  usage: ManifestUsage;
  wallMs: number | null;
  /** When the round closed (`null` ⇔ still running / crashed before closing). */
  endedAt: string | null;
  /** Why the round ended the way it did (`null` when completed cleanly). */
  endReason: string | null;
  /** Set when this round RESUMED a previous manifest: which round, and exactly which identities it
   *  did NOT call because that round had already completed them (same fingerprint). A count alone
   *  would leave 「0 calls for these」 unverifiable after the fact. */
  resumed: { roundId: string; completedSkipped: string[] } | null;
  items: ManifestItem[];
}

export interface ManifestRead {
  manifest: RoundManifest | null;
  present: boolean;
  error: string | null;
}

function isManifest(value: unknown): value is RoundManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (rec.schema !== TASK_SEMANTIC_MANIFEST_SCHEMA) return false;
  if (typeof rec.roundId !== "string" || typeof rec.startedAt !== "string") return false;
  if (!Array.isArray(rec.items)) return false;
  if (!rec.counts || typeof rec.counts !== "object") return false;
  return true;
}

/** Read the manifest. `present:true,error:null` = a real reading; `present:true,error!=null` = a
 *  file that exists but is not a manifest (⛔ NOT 「no previous round」). */
export function readManifest(root: string, file?: string): ManifestRead {
  const target = file ?? path.join(root, TASK_SEMANTIC_MANIFEST_REL);
  if (!fs.existsSync(target)) return { manifest: null, present: false, error: null };
  let raw: string;
  try {
    raw = fs.readFileSync(target, "utf8");
  } catch (e) {
    return { manifest: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { manifest: null, present: true, error: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isManifest(parsed)) return { manifest: null, present: true, error: `not a ${TASK_SEMANTIC_MANIFEST_SCHEMA} document` };
  return { manifest: parsed, present: true, error: null };
}

function writeManifest(root: string, manifest: RoundManifest, file?: string): { path: string } {
  const target = file ?? path.join(root, TASK_SEMANTIC_MANIFEST_REL);
  // Delegation, not a copy: the kernel creates the parent directory, picks the unique suffix, renames
  // atomically, and unlinks the temp file if the write or the rename throws (this function used to
  // leave that debris behind while the kernel's own header claimed 「the ONE atomic write」).
  writeJsonAtomic(target, manifest);
  return { path: target };
}

export function countItems(items: readonly ManifestItem[], candidates: number): ManifestCounts {
  const counts: ManifestCounts = { candidates, completed: 0, deferred: 0, failed: 0, singleFlight: 0, pending: 0 };
  for (const item of items) {
    if (item.state === "completed") counts.completed += 1;
    else if (item.state === "deferred") counts.deferred += 1;
    else if (item.state === "failed") counts.failed += 1;
    else if (item.state === "single-flight") counts.singleFlight += 1;
    else counts.pending += 1;
  }
  return counts;
}

/**
 * Normalise a pre-call provenance record to the reader-facing shape the manifest persists.
 *
 * ⛔ The served-model KEY must be present from the round's first write: 「the manifest has no such
 * field」 and 「the launcher reported no served model」 are different facts (硬规则 3b), and a
 * criterion cannot tell them apart if the writer omits the field until a call happens. A caller
 * that already read a stream (a resume seam) keeps its reading.
 */
export function roundManifestProvenance(provenance: SemanticJobProvenance): RoundManifestProvenance {
  if ("servedModel" in provenance) return provenance as RoundManifestProvenance;
  return { ...provenance, servedModel: null, servedModelReason: SERVED_MODEL_NOT_READ };
}

export interface OpenRoundOptions {
  root: string;
  roundId: string;
  now: () => Date;
  /** Which job/role/model this round spends its calls as. Recorded on the round head, so a round
   *  that is read back LATER (a resume, or an operator looking at an interrupted manifest) can say
   *  what it was, instead of the reader having to infer it from whichever code path is running now. */
  provenance: SemanticJobProvenance | null;
  /** The canonical extraction namespace this round writes its objects under. Recorded on the round
   *  head so 「which namespace produced these objects」 is a reading, not an inference. */
  namespace: {
    servedModel: string;
    promptSchema: string;
    extractionContract: string;
    canonicalizationVersion: string;
  };
  /** Candidate sections this round intends to attempt (identity + coordinates), in selection order. */
  candidates: ReadonlyArray<{ identity: string; taskId: string; slot: string; occurrence: number; fingerprint: string }>;
  /** A previous round to resume: its COMPLETED items keep their completed state (same fingerprint
   *  only), and `pass` advances. Anything else (pending/failed/deferred) is re-attemptable. */
  resumeFrom?: RoundManifest | null;
  /** Identities the previous manifest had completed that THIS round does not attempt at all (they
   *  were answered by the cache, or skipped by the manifest). Recorded so 「0 calls for these」 names
   *  its subjects instead of asserting a number. */
  resumeSkippedIdentities?: readonly string[];
  manifestFile?: string;
}

/**
 * Start (or resume) a round manifest and return the handles the round mutates.
 *
 * RESUME RULE — the one that makes AC3's 「已成功写入的 section calls 为 0」 true by construction:
 * an item is pre-marked `completed` iff (a) a previous manifest says completed, AND (b) the
 * fingerprint matches the candidate's fingerprint. A changed source is a DIFFERENT fingerprint and
 * is therefore re-attempted; an identical one is never called again.
 */
export function openRoundManifest(opts: OpenRoundOptions): {
  manifest: RoundManifest;
  save: () => { path: string };
  resumeSkipped: string[];
} {
  const nowIso = opts.now().toISOString();
  const previousByIdentity = new Map<string, ManifestItem>();
  for (const item of opts.resumeFrom?.items ?? []) previousByIdentity.set(item.identity, item);
  // ⛔ `resumeSkipped` accumulates from TWO sources: items that stayed in this round's candidate
  // list (they keep their completed state) and identities the caller already excluded before the
  // manifest existed. Both are 「carried over, not called again」.
  const resumeSkipped: string[] = [...(opts.resumeSkippedIdentities ?? [])];
  const items: ManifestItem[] = opts.candidates.map((c) => {
    const prev = previousByIdentity.get(c.identity);
    if (prev && prev.state === "completed" && prev.fingerprint === c.fingerprint) {
      resumeSkipped.push(c.identity);
      return { ...prev, updatedAt: prev.updatedAt };
    }
    return {
      identity: c.identity,
      taskId: c.taskId,
      slot: c.slot,
      occurrence: c.occurrence,
      fingerprint: c.fingerprint,
      state: "pending",
      attempts: prev?.attempts ?? 0,
      objectId: null,
      reason: prev?.reason ?? null,
      updatedAt: nowIso,
    };
  });
  const pass = opts.resumeFrom ? Math.max(1, opts.resumeFrom.pass) + 1 : 1;
  const manifest: RoundManifest = {
    schema: TASK_SEMANTIC_MANIFEST_SCHEMA,
    roundId: opts.roundId,
    workspaceRoot: opts.root,
    startedAt: nowIso,
    updatedAt: nowIso,
    state: "running",
    provenance: opts.provenance === null ? null : roundManifestProvenance(opts.provenance),
    namespace: opts.namespace,
    pass,
    shard: 0,
    last: { attempt: 0, pass, shard: 0, at: nowIso, phase: "round-start", taskId: null, slot: null, occurrence: null, sectionKey: null },
    counts: countItems(items, opts.candidates.length),
    usage: { modelCalls: 0, turns: null, durationMs: null, costUsd: null, tokens: null, priceSource: null, priceUnit: null, notes: [] },
    wallMs: null,
    endedAt: null,
    endReason: null,
    resumed: opts.resumeFrom ? { roundId: opts.resumeFrom.roundId, completedSkipped: [...resumeSkipped] } : null,
    items,
  };
  const save = (): { path: string } => {
    manifest.updatedAt = opts.now().toISOString();
    manifest.counts = countItems(manifest.items, opts.candidates.length);
    return writeManifest(opts.root, manifest, opts.manifestFile);
  };
  save();
  return { manifest, save, resumeSkipped };
}

/** The identities a resume must NOT call: completed in the manifest AND matching fingerprint. */
export function completedFingerprintMap(manifest: RoundManifest | null): Map<string, string> {
  const out = new Map<string, string>();
  for (const item of manifest?.items ?? []) {
    if (item.state === "completed") out.set(item.identity, item.fingerprint);
  }
  return out;
}

export interface AttemptHandle {
  item: ManifestItem;
  shard: number;
  attempt: number;
}

/** Mark one attempt as STARTED (before the call). Returns the handle `endAttempt` expects. */
export function beginAttempt(
  manifest: RoundManifest,
  save: () => { path: string },
  candidate: { identity: string; taskId: string; slot: string; occurrence: number },
  opts: { now: () => Date; shard: number },
): AttemptHandle {
  const item = manifest.items.find((i) => i.identity === candidate.identity);
  if (!item) throw new Error(`task-semantic-manifest: attempt for an identity that is not in this round: ${candidate.identity}`);
  item.state = "pending";
  item.attempts += 1;
  item.updatedAt = opts.now().toISOString();
  const attempt = manifest.items.reduce((sum, i) => sum + i.attempts, 0);
  manifest.shard = opts.shard;
  manifest.last = {
    attempt,
    pass: manifest.pass,
    shard: opts.shard,
    at: item.updatedAt,
    phase: "attempt-start",
    taskId: candidate.taskId,
    slot: candidate.slot,
    occurrence: candidate.occurrence,
    sectionKey: candidate.identity,
  };
  save();
  return { item, shard: opts.shard, attempt };
}

/** Mark one attempt as ENDED with its outcome. */
export function endAttempt(
  manifest: RoundManifest,
  save: () => { path: string },
  handle: AttemptHandle,
  outcome: { state: Exclude<ManifestItemState, "pending">; objectId?: string | null; reason?: string | null },
  opts: { now: () => Date },
): void {
  handle.item.state = outcome.state;
  handle.item.objectId = outcome.objectId ?? null;
  handle.item.reason = outcome.reason ?? null;
  handle.item.updatedAt = opts.now().toISOString();
  manifest.last = {
    attempt: handle.attempt,
    pass: manifest.pass,
    shard: handle.shard,
    at: handle.item.updatedAt,
    phase: "attempt-end",
    taskId: handle.item.taskId,
    slot: handle.item.slot,
    occurrence: handle.item.occurrence,
    sectionKey: handle.item.identity,
  };
  save();
}

/** Mark one item's outcome WITHOUT counting it as an extraction attempt. Used for the two ways a
 *  selected section is settled without a call: `single-flight` (a live owner holds it) and
 *  `deferred` (the round's wall clock ran out, or the driver stopped). ⛔ `attempts` is NOT bumped
 *  here: 「we did not call」 and 「we called and it failed」 must not share a counter. */
export function markItemState(
  manifest: RoundManifest,
  save: () => { path: string },
  identity: string,
  state: Exclude<ManifestItemState, "pending" | "completed">,
  reason: string,
  opts: { now: () => Date },
): ManifestItem {
  const item = manifest.items.find((i) => i.identity === identity);
  if (!item) throw new Error(`task-semantic-manifest: state for an identity that is not in this round: ${identity}`);
  item.state = state;
  item.reason = reason;
  item.updatedAt = opts.now().toISOString();
  save();
  return item;
}

/** Add one call's usage reading. `null` stays `null` (unreported ≠ zero). */
export function recordUsage(
  manifest: RoundManifest,
  reading: {
    turns: number | null;
    durationMs: number | null;
    costUsd: number | null;
    /** This call's exact token reading, when the launcher reported one (⛔ absent/null ≠ zeros). */
    tokens?: WarmupTokenUsage | null;
    note?: string;
  },
): void {
  manifest.usage.modelCalls += 1;
  const add = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  manifest.usage.turns = add(manifest.usage.turns, reading.turns);
  manifest.usage.durationMs = add(manifest.usage.durationMs, reading.durationMs);
  manifest.usage.costUsd = add(manifest.usage.costUsd, reading.costUsd);
  manifest.usage.tokens = addTokenUsage(manifest.usage.tokens, reading.tokens ?? null);
  // The ONLY money reading this plane has is the launcher's own `total_cost_usd`: label it as the
  // client-side estimate it is, so the round's carrier never reads as a provider price (AC-1085).
  manifest.usage.priceSource = mergePriceSource(manifest.usage.priceSource, reading.costUsd === null ? "unreported" : "claude-code-total-cost-usd");
  manifest.usage.priceUnit = manifest.usage.costUsd === null ? null : "usd";
  if (reading.note) manifest.usage.notes.push(reading.note);
}

/**
 * Fold ONE call's served-model reading into the round head's provenance (AC-1046).
 *
 * ⛔ `servedModel: null` is recorded too — but only when a stream was ACTUALLY READ (this function
 * is called from the parse site, never from "no call happened"). That is what lets the reason move
 * from {@link SERVED_MODEL_NOT_READ} to {@link SERVED_MODEL_NOT_REPORTED}: 「not read yet」 and
 * 「read, and the launcher stayed silent」 must not share a value.
 *
 * Several calls that report DIFFERENT names become the deduplicated set on the round head (⛔ no
 * silent selection of one); they are folded one call at a time as attempts finish. The caller owns
 * the save cadence (the round's attempt records already save before/after their own writes).
 */
export function recordServedModel(
  manifest: RoundManifest,
  servedModel: string | null,
  opts: { emptyReason?: string } = {},
): void {
  if (manifest.provenance === null) return;
  const current = manifest.provenance.servedModel;
  const readings: Array<string | null> = Array.isArray(current)
    ? [...current]
    : typeof current === "string"
      ? [current]
      : [];
  readings.push(servedModel);
  const reading = servedModelReading(readings, opts.emptyReason ?? SERVED_MODEL_NOT_REPORTED);
  const next: RoundManifestProvenance = { ...manifest.provenance, servedModel: reading.servedModel };
  // ⛔ The reason belongs to the null shape ONLY: keeping a stale 「not read」 next to a value
  // would make the carrier claim both a reading and the absence of one.
  delete next.servedModelReason;
  delete next.servedModelRule;
  if (reading.servedModelReason !== undefined) next.servedModelReason = reading.servedModelReason;
  manifest.provenance = next;
}

/** Close the round. `state`/`endReason` are the round's own verdict; `counts` are recomputed from
 *  the items (never passed in — a caller-supplied count is a claim, the items are the evidence). */
export function closeRoundManifest(
  manifest: RoundManifest,
  save: () => { path: string },
  opts: { now: () => Date; startedMs: number; state: "completed" | "interrupted" | "failed"; endReason: string | null },
): { path: string; counts: ManifestCounts } {
  const nowIso = opts.now().toISOString();
  manifest.state = opts.state;
  manifest.endReason = opts.endReason;
  manifest.wallMs = Math.max(0, opts.now().getTime() - opts.startedMs);
  manifest.updatedAt = nowIso;
  manifest.endedAt = nowIso;
  // ⛔ `last` is NOT rewritten here — it must keep naming the last ATTEMPT (see the field's doc).
  const path = save();
  return { path: path.path, counts: manifest.counts };
}

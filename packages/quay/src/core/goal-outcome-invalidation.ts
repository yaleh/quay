// quay Core: goal-outcome INVALIDATION MARKER — the write-path half of the carrier-staleness
// mechanism for `.quay/throughput-ab.json`'s `goalOutcome` block
// (tasks/gap-goal918-carrier-invalidation-on-ac-status-write).
//
// ── THE STRUCTURAL WINDOW THIS CLOSES ────────────────────────────────────────────────────────────
// `goalOutcome.notMet` is a READING derived at BUILD time (`buildGoalOutcome`), and the carrier's ONLY
// writer is a polling routine (`throughput-ab-refresh-routine.ts`). So the moment an AC's membership
// in the active set changes, the carrier is stale — and NOTHING rewrites it at that moment. AC-981's
// entire criterion IS that block, so it truthfully goes red for the whole window in which the
// derived list omits a now-active AC. Measured (`.quay/gate-events.jsonl`, item_id=AC-981): 26 of its
// 49 fail events are exactly this window, in five episodes keyed to five GOAL-918 AC activations
// (AC-982 67 min, AC-983 54 min, AC-984 13 min, AC-985 22 min, AC-987 <1 s).
//
// The ⑤d clock (`goalOutcomeAcSetForcesRemeasure`) made the staleness VISIBLE from the routine's
// side, but visibility is still bounded by when the routine happens to run. This module adds the one
// fact only the WRITE PATH has: "an AC's active-set membership changed at T, and here is the set as
// it stood". The routine then judges `marker newer than the carrier` — an observation that survives
// an `age`/`interval`/durable-attempt-window judgement that would otherwise say `current`.
//
// ⛔ WHAT THIS IS NOT. It is NOT a second writer of the carrier. The routine stays the sole writer
// (its header declares that invariant and this task does not touch it): this module only appends
// "the carrier is now stale" and, after a successful rebuild, "that staleness was consumed". It also
// never touches the AC record (it runs AFTER the record's own write, inside the same lock) and never
// writes `goalOutcome.notMet` (AC-981's judge is untouched — `notMet` must keep meaning "the ACs
// active NOW").
//
// ⛔ THREE-VALUED, never a boolean (hard rule 3b): a carrier that exists but cannot be parsed reads
// `unreadable` — an INSTRUMENT failure — and must never share the `none` shape ("nothing to
// consume" would be a fabricated verdict from an unread file).
//
// CARRIER SHAPE — append-only JSONL, TWO event kinds (events are never deleted or rewritten, the
// same 「事件不删只追加」 convention as `goal-staleness-signal.jsonl`):
//   {"ts":"<iso>","event":"invalidated","goalId","acId","from","to","activeAcs":[…],"signature"}
//   {"ts":"<iso>","event":"consumed","invalidatedTs":"<iso>","signature","carrierWindowEnd"}
// A marker's state = the TAIL of its own event stream: an `invalidated` with no later `consumed`
// ⇒ pending. Consumption is keyed on the marker's own `ts` (⛔ not a clock comparison), so a marker
// written after a rebuild is never mistaken for one the rebuild already folded in.

import fs from "node:fs";
import path from "node:path";

/** `<workspaceRoot>/.quay/goal-outcome-invalidation.jsonl` — derived from the workspace root the
 *  same way every other `.quay` carrier is (the goal store passes `dirname(goalDir)`). */
export const GOAL_OUTCOME_INVALIDATION_REL = ".quay/goal-outcome-invalidation.jsonl";

/** Normalize an AC-id list for SET comparison (order and duplicates are not content) — the SAME
 *  normalization the carrier's ⑤d gate applies to both sides of its comparison. */
export function normalizeAcIds(ids: readonly unknown[]): string[] {
  return [...new Set(ids.map((s) => String(s).trim()).filter((s) => s !== ""))].sort();
}

/** The ACTIVE-SET SIGNATURE at the moment of the write: `goals.active=[AC-981,AC-982]`.
 *  The `goals.active=` half is the one the ⑤d gate's own signature prints, so a human comparing the
 *  marker with a `not due`/`current` Fact reads the same vocabulary on both sides. */
export function goalOutcomeActiveSetSignature(activeAcs: readonly unknown[]): string {
  return `goals.active=[${normalizeAcIds(activeAcs).join(",")}]`;
}

/** One `invalidated` event. `from: null` ⇔ the AC did not exist before this write (a create), which
 *  is how "filed directly as active" — an activation with no status FLIP — stays distinguishable
 *  from a real flip. */
export interface GoalOutcomeInvalidationRecord {
  goalId: string;
  acId: string;
  from: string | null;
  to: string;
  /** The ids that were `status: active` under `goalId` AT THAT MOMENT (normalized). Recorded, never
   *  re-derived later: a set read at consume time would answer a different question (hard rule 4). */
  activeAcs: string[];
  signature: string;
  ts: string;
}

/** The folded state of the carrier. `last` is present for `pending` AND `consumed` (the newest
 *  `invalidated` event either way) and null for `none`/`unreadable` — ⛔ never a placeholder. */
export interface GoalOutcomeInvalidationReading {
  state: "none" | "pending" | "consumed" | "unreadable";
  last: GoalOutcomeInvalidationRecord | null;
  /** How many `invalidated` events the carrier carries in total (enumerated, hard rule 3). */
  invalidatedCount: number;
  /** `invalidatedCount` minus the events already consumed ⇒ 0 ⇔ nothing pending. */
  pendingCount: number;
  /** Present only for `unreadable`: why the carrier could not be folded. */
  detail: string | null;
}

function invalidationPath(root: string): string {
  return path.join(path.resolve(root), GOAL_OUTCOME_INVALIDATION_REL);
}

/**
 * Append ONE invalidation marker. Called by the goal store's `write()` BEFORE it returns, in the
 * same file lock as the record write, so "the carrier is stale" is on disk by the time the caller
 * that caused it gets control back.
 *
 * ⛔ Best-effort in the same sense as the goal-staleness signal: a failure to record visibility must
 * never abort a record write that already succeeded — but it IS reported on stderr, never swallowed
 * (hard rule 3b). Returns the carrier path so a caller/test can name where the evidence landed.
 */
export function appendGoalOutcomeInvalidation(root: string, rec: GoalOutcomeInvalidationRecord): string {
  const file = invalidationPath(root);
  const activeAcs = normalizeAcIds(rec.activeAcs);
  const line = JSON.stringify({
    ts: rec.ts,
    event: "invalidated",
    goalId: rec.goalId,
    acId: rec.acId,
    from: rec.from,
    to: rec.to,
    activeAcs,
    signature: rec.signature || goalOutcomeActiveSetSignature(activeAcs),
  });
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${line}\n`, "utf8");
  } catch (err) {
    console.error(
      `goal-store: could not append the goal-outcome invalidation marker for ${rec.goalId}/${rec.acId} — the record was written but the carrier's staleness is NOT on disk: ${(err as Error).message}`,
    );
  }
  return file;
}

/** Read one line as an `invalidated` record, or null when it is not one (a `consumed` line, a blank
 *  line, or a record whose discriminating fields are missing — ⛔ a half-parsed marker is never
 *  promoted into a real one). */
function asInvalidationRecord(value: unknown): GoalOutcomeInvalidationRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r.event !== "invalidated") return null;
  const goalId = typeof r.goalId === "string" ? r.goalId.trim() : "";
  const acId = typeof r.acId === "string" ? r.acId.trim() : "";
  const ts = typeof r.ts === "string" ? r.ts.trim() : "";
  if (goalId === "" || acId === "" || ts === "") return null;
  const activeAcs = Array.isArray(r.activeAcs) ? normalizeAcIds(r.activeAcs) : [];
  const signature =
    typeof r.signature === "string" && r.signature.trim() !== ""
      ? r.signature.trim()
      : goalOutcomeActiveSetSignature(activeAcs);
  return {
    goalId,
    acId,
    from: typeof r.from === "string" ? r.from : null,
    to: typeof r.to === "string" ? r.to : "",
    activeAcs,
    signature,
    ts,
  };
}

/** Fold the whole carrier ONCE. `unreadable` (a line that is not JSON, or an `invalidated`/`consumed`
 *  event whose discriminating fields are missing) is its OWN state — ⛔ never folded into `none`, and
 *  never into `consumed`: "I could not read the marker" is not "there is no marker" (hard rule 3b). */
export function readGoalOutcomeInvalidation(root: string): GoalOutcomeInvalidationReading {
  const file = invalidationPath(root);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return { state: "none", last: null, invalidatedCount: 0, pendingCount: 0, detail: null };
  }
  const lines = raw.split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0) {
    // A carrier that exists but carries zero events is an INSTRUMENT failure, not an empty stream:
    // every write appends a line, so a 0-line file can only be truncation/garbage.
    return { state: "unreadable", last: null, invalidatedCount: 0, pendingCount: 0, detail: `${GOAL_OUTCOME_INVALIDATION_REL} carries zero events` };
  }
  let last: GoalOutcomeInvalidationRecord | null = null;
  let invalidatedCount = 0;
  let pendingCount = 0;
  for (const [i, line] of lines.entries()) {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (err) {
      return {
        state: "unreadable",
        last: null,
        invalidatedCount,
        pendingCount,
        detail: `line ${i + 1} is not JSON (${(err as Error).message})`,
      };
    }
    const event = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).event : undefined;
    if (event === "invalidated") {
      const rec = asInvalidationRecord(value);
      if (rec === null) {
        return {
          state: "unreadable",
          last: null,
          invalidatedCount,
          pendingCount,
          detail: `line ${i + 1} is an \`invalidated\` event without goalId/acId/ts`,
        };
      }
      last = rec;
      invalidatedCount += 1;
      pendingCount += 1;
      continue;
    }
    if (event === "consumed") {
      const consumedTs = (value as Record<string, unknown>).invalidatedTs;
      if (typeof consumedTs !== "string" || consumedTs.trim() === "") {
        return {
          state: "unreadable",
          last: null,
          invalidatedCount,
          pendingCount,
          detail: `line ${i + 1} is a \`consumed\` event without invalidatedTs`,
        };
      }
      pendingCount = 0;
      continue;
    }
    return {
      state: "unreadable",
      last: null,
      invalidatedCount,
      pendingCount,
      detail: `line ${i + 1} carries an unknown event ${JSON.stringify(event ?? null)}`,
    };
  }
  return { state: pendingCount > 0 ? "pending" : "consumed", last, invalidatedCount, pendingCount, detail: null };
}

/**
 * Consume the marker the round just rebuilt the carrier FOR. Appended only after a PROMOTED,
 * read-back-validated carrier — a failed rebuild leaves the marker pending (the round's own attempt
 * stamp keeps that from becoming a duty cycle).
 *
 * `invalidatedTs` is the marker's own timestamp: consumption is keyed on the EVENT, not on a clock
 * comparison, so a newer marker (written while the rebuild was running) stays pending.
 * ⛔ Best-effort: a failure to consume is reported on stderr and returns false — it never turns a
 * successful rebuild into a failed round, and the next round's `marker newer than carrier` test
 * (`marker.ts > carrierWindowEnd`) makes the leaked marker inert once the carrier has moved.
 */
export function consumeGoalOutcomeInvalidation(
  root: string,
  opts: { invalidatedTs: string; signature: string; carrierWindowEnd: string | null; at: string },
): boolean {
  const file = invalidationPath(root);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(
      file,
      `${JSON.stringify({
        ts: opts.at,
        event: "consumed",
        invalidatedTs: opts.invalidatedTs,
        signature: opts.signature,
        carrierWindowEnd: opts.carrierWindowEnd,
      })}\n`,
      "utf8",
    );
    return true;
  } catch (err) {
    console.error(
      `throughput-ab-refresh: could not consume the goal-outcome invalidation marker (${opts.invalidatedTs}) — the carrier was rebuilt but the marker stays pending: ${(err as Error).message}`,
    );
    return false;
  }
}

/**
 * Does a PENDING marker force a re-measure even though `age`/`interval`/the durable attempt window
 * all say `current`? Yes iff the marker is NEWER than the carrier's own window end — i.e. the
 * carrier was built BEFORE the AC status write that the marker records, so its derived
 * `goalOutcome.notMet` cannot contain that change.
 *
 * ⛔ Only `pending` forces. `consumed` means this exact staleness was already folded in; `none`
 * means no write-path fact exists; `unreadable` means we could not judge, which must NEVER be
 * fabricated into a due-ness (mirrors `goalOutcomeAcSetForcesRemeasure`). An unparseable marker `ts`
 * is likewise "could not judge" ⇒ false.
 */
export function goalOutcomeInvalidationForcesRemeasure(
  reading: GoalOutcomeInvalidationReading,
  carrierWindowEndMs: number | null,
): boolean {
  if (reading.state !== "pending" || reading.last === null || carrierWindowEndMs === null) return false;
  const ts = Date.parse(reading.last.ts);
  if (!Number.isFinite(ts)) return false;
  return ts > carrierWindowEndMs;
}

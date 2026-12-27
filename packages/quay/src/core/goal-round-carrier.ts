// quay Core: goal-round-carrier — the ONE reader of the goal driver's append-only round log
// (`<root>/.quay/goal-round.jsonl`).
//
// WHY THIS MODULE EXISTS (gap-goal-next-unchanged-rounds-escalation). The round log is the only
// carrier that holds TIME: a single round record is a snapshot (one `goal-next` fact, one `goal-ring`
// verdict set), and every cross-round question — "how many rounds has this row looked the same?" —
// needs the previous rounds' records. The tail reader already existed but was PRIVATE to the Core CLI
// (`cli/goal.ts`); the goal-driver now needs the SAME read to feed the projection's `history` input.
// Two copies of a bounded tail reader is exactly the drift class this repo keeps removing (hard rule
// 5b: fixing the half-line handling in one and not the other would make two readers disagree about
// the same file), so it lives here and both consume it.
//
// ⛔ BOUNDED, ALWAYS. The production carrier measured 368MB on 2026-11-07: a full parse per round is
// not an option, and it grows without bound. Every entry point here reads a TAIL (`maxBytes`) and
// then stops as soon as it has what it was asked for (`maxRounds`).
//
// ⛔ THREE-VALUED (hard rule 3b). "The file does not exist / could not be read" is `null`, ⛔ NOT
// `[]`: an empty history means "read it, this is the first round" and a reader that confuses the two
// would report a 50-round wait as a brand-new one.

import fs from "node:fs";

import type { GoalNextHistoryRound } from "./goal-analysis.ts";
// The ONE "plain record, else null" narrowing (kernel leaf, finding `asrecord-pair`, routine
// `semantic-dedup-scan`).
import { recordOrNull } from "../kernel/plain-record.ts";

/** How much of the tail to read by default. One round record measured ~0.2MB ⇒ 8MiB is ~40 rounds of
 *  headroom, and the streak threshold is 8 — the cap is honest about being a window, and a fact not
 *  found inside it is reported as not-found (⛔ never as "there is nothing"). */
export const GOAL_ROUND_TAIL_BYTES = 8 * 1024 * 1024;

/** How many `goal-next`-carrying rounds to hand back by default (the newest N, oldest → newest). */
export const GOAL_NEXT_HISTORY_MAX_ROUNDS = 64;

/** Read the tail of the round log as complete lines.
 *
 *  The FIRST line is dropped when the window began mid-line: a half-parsed record must never be read
 *  as a record (it would silently contribute a truncated fact).
 *
 *  Throws on I/O failure (callers turn that into their own `null`/NOT-EVALUATED reading) — ⛔ it does
 *  not return an empty tail, because "unreadable" and "empty" are different worlds. */
export function readRoundLogTail(file: string, maxBytes: number): { lines: string[]; bytes: number } {
  const st = fs.statSync(file);
  const start = Math.max(0, st.size - maxBytes);
  const len = st.size - start;
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, buf, 0, len, start);
  } finally {
    fs.closeSync(fd);
  }
  const lines = buf.toString("utf8").split("\n");
  if (start > 0) lines.shift(); // partial first line
  return { lines, bytes: len };
}

/** A parsed round record line, split into the parts this module's readers need. `null` = the line is
 *  not a record at all (blank / unparseable / not an object) — ⛔ not "a record with no fact".
 *
 *  WHY ONE PARSER: two readers here ask questions about the SAME lines — `readGoalNextHistory`
 *  ("which rounds carry a projection?") and `goalNextNotEvaluatedProvenance` ("how many rounds in a
 *  row has it been missing?"). Parsing the line twice under two slightly different predicates is the
 *  drift class that would let them disagree about whether a given round counts (hard rule 5b). */
interface ParsedRoundRecord {
  rec: Record<string, unknown>;
  /** The `goal-next` fact, or `null` when this round carries none (e.g. truncated by a stop request). */
  fact: Record<string, unknown> | null;
  /** The fact's `value`, when the fact carries an object. */
  value: Record<string, unknown> | null;
}

function parseRoundRecordLine(line: string): ParsedRoundRecord | null {
  if (line.trim() === "") return null;
  let rec: unknown;
  try {
    rec = JSON.parse(line);
  } catch {
    return null; // an unparseable line is not a reading
  }
  if (rec === null || typeof rec !== "object" || Array.isArray(rec)) return null;
  const recObj = rec as Record<string, unknown>;
  const facts = Array.isArray(recObj.facts) ? (recObj.facts as unknown[]) : [];
  const fact = facts.find(
    (f): f is Record<string, unknown> => f !== null && typeof f === "object" && (f as Record<string, unknown>).name === "goal-next",
  ) ?? null;
  const rawValue: unknown = fact?.value;
  const value = recordOrNull(rawValue);
  return { rec: recObj, fact, value };
}

/** Is this `goal-next` fact a READABLE projection? ⛔ `evaluated:true` WITHOUT a rows array is not
 *  one — the projection surface treats that shape as NOT-EVALUATED too. */
function isReadableProjection(value: Record<string, unknown> | null): value is Record<string, unknown> & { rows: unknown[] } {
  return value !== null && value.evaluated === true && Array.isArray(value.rows);
}

/** The `goal-next` rows of the newest `maxRounds` rounds that carry a READABLE projection.
 *
 *  Returns oldest → newest (so `history[history.length - 1]` is the round before this one).
 *
 *  · file missing / unreadable ⇒ `null` (⛔ NOT `[]`).
 *  · a round with no `goal-next` fact, or one whose fact is `evaluated:false`, is FILTERED OUT — it
 *    says nothing about any row, so it neither counts nor breaks (a truncated round is the common
 *    case: a stop request legitimately leaves the fact absent).
 *  · ⛔ no row validation happens here. A row this reader cannot fully understand is still a
 *    reading of that round; the per-row "cannot anchor a streak" case is handled where the streak is
 *    counted (`streakKeyOf` ⇒ `null` ⇒ break), which is a decision about the ROW, not about the file. */
export function readGoalNextHistory(
  file: string,
  opts: { maxRounds?: number; maxBytes?: number } = {},
): GoalNextHistoryRound[] | null {
  const maxRounds = opts.maxRounds ?? GOAL_NEXT_HISTORY_MAX_ROUNDS;
  const maxBytes = opts.maxBytes ?? GOAL_ROUND_TAIL_BYTES;
  let tail: { lines: string[]; bytes: number };
  try {
    tail = readRoundLogTail(file, maxBytes);
  } catch {
    return null;
  }
  const out: GoalNextHistoryRound[] = [];
  for (let i = tail.lines.length - 1; i >= 0 && out.length < maxRounds; i--) {
    const parsed = parseRoundRecordLine(tail.lines[i]);
    if (parsed === null || parsed.fact === null || !isReadableProjection(parsed.value)) continue;
    out.push({ round: parsed.rec.round, rows: parsed.value.rows as Array<Record<string, unknown>> });
  }
  return out.reverse();
}

/** Provenance of a NOT-EVALUATED projection reading: WHICH round record answered the read, WHEN it
 *  was written, and for how many rounds in a row the projection has been missing.
 *
 *  WHY THIS IS A DEFECT AND NOT A MISSING FEATURE (hard rule 4c, task
 *  gap-goal-next-not-evaluated-self-describing): the age is already ON the record —
 *  `computeRoundRecord` writes `ts` on every round — and the caller holds the whole record when it
 *  decides "not evaluated". Dropping `ts` on the way to the read surface makes "it just went red"
 *  and "it has been frozen for half a day" print the SAME shape (hard rule 3b).
 *
 *  · `lines` / `servedIndex` are the SAME tail read the caller already performed (⛔ no second tail
 *    walker); `servedIndex` is the index of the record that served the reading.
 *  · `ageMs` is `now − Date.parse(rec.ts)`, clamped at 0. A record with NO parseable `ts` reports
 *    `ts: null` AND `ageMs: null` — ⛔ never `0`/`now`, which would forge "just happened" out of
 *    "not measured".
 *  · `consecutiveNotEvaluated` counts RECORDS backwards from (and including) the served one: a round
 *    that carries a `goal-next` fact which is not a readable projection counts; a round with NO
 *    `goal-next` fact (truncated / stopped) neither counts nor breaks (the SAME filter as
 *    `readGoalNextHistory`); the first readable projection stops the count. ⛔ Counted by RECORD, not
 *    by `round` number: round numbers restart when the driver restarts (the production carrier has
 *    `5, 4` followed by `30, 29`), so a numeric walk would read a fake break where the log is
 *    continuous. */
export interface GoalNextNotEvaluatedProvenance {
  servedFrom: { round: unknown; ts: string | null; ageMs: number | null };
  consecutiveNotEvaluated: number;
}

export function goalNextNotEvaluatedProvenance(
  lines: string[],
  servedIndex: number,
  now: number = Date.now(),
): GoalNextNotEvaluatedProvenance | null {
  if (!Number.isInteger(servedIndex) || servedIndex < 0 || servedIndex >= lines.length) return null;
  const served = parseRoundRecordLine(lines[servedIndex]);
  if (served === null || served.fact === null) return null;
  const rawTs = served.rec.ts;
  const ts = typeof rawTs === "string" && Number.isFinite(Date.parse(rawTs)) ? rawTs : null;
  let consecutiveNotEvaluated = 0;
  for (let i = servedIndex; i >= 0; i--) {
    const parsed = parseRoundRecordLine(lines[i]);
    if (parsed === null || parsed.fact === null) continue; // no goal-next fact ⇒ neither counts nor breaks
    if (isReadableProjection(parsed.value)) break; // the last round that DID produce the projection
    consecutiveNotEvaluated++;
  }
  return {
    servedFrom: {
      round: served.rec.round,
      ts,
      ageMs: ts === null ? null : Math.max(0, now - Date.parse(ts)),
    },
    consecutiveNotEvaluated,
  };
}

// report/run-store/run-repair-links.ts — THE FAILED-RUN REPAIR HANDOFF
// (task gap-report-failed-run-obligation-repair-handoff)
//
// ── WHY THIS MODULE EXISTS ──────────────────────────────────────────────────────────────────────
// A run that ends `phase: "failed"` is a TERMINAL fact about ONE evaluation. It is NOT a fact about
// the OBLIGATION that evaluation was serving. Before this module, the two were only tied together by
// whoever happened to still be reading the chat: `rep-20270101T135653Z-cab602` was refused with
// `answer-count-contradicts-frozen: counts[0]: the reply counts 4 task record(s), but the frozen
// material holds 10`; the reply was in fact RIGHT (a unit answer counts its own unit's 4 tasks); a
// repair was written (codec `compact/v5`, commit c23ca3a9d6) and a human replay showed `replayOk:
// true` — and yet NOTHING in the carrier chain said 「this obligation still owes a re-judgment, this
// repair owns it, and here is what these same bytes read as now」. The chain lived in a session.
//
// This module is that chain, as four independently readable SEGMENTS:
//
//   ① event      — which failed run/shard/attempt, and the hash of the bytes that were refused
//   ② obligation — which task + AC the evaluation was serving
//   ③ owner      — who owns the repair and at which revision
//   ④ rejudge    — what THOSE SAME BYTES read as under the repair's codec, at the unit's own scope
//
// ── IT IS A PROJECTION, NEVER A SECOND STATE ───────────────────────────────────────────────────
// ⛔ Nothing here is written back onto the run, the attempt, the task or `latest`. The failed run
// stays failed, the raw reply stays the raw reply, the pointer does not move, and the obligation
// task's body/AC/DoD/status are untouched. The DECLARATION (which run, which obligation, which
// owner) is the only authored input, and it lives in exactly one place: the obligation task's
// `extra.report_repair_links`. Everything else is re-derived from carriers on every read, so a
// link that stops being true reads as not-true instead of being remembered as true.
//
// ── IT IS PURE ─────────────────────────────────────────────────────────────────────────────────
// No `node:fs`, no codec, no git: the caller supplies every segment it read (see
// `ReportRepairEvaluationInputs`). Two reasons, both load-bearing:
//   · the LAYERING — `report/run-store/*` is a leaf of the directory graph; reaching up into
//     `report/` or `semantic/` would close an SCC (guarded by `packages/quay/test/directory-cycle.test.mjs`);
//   · the JUDGEABILITY — a pure state machine is exhaustively testable per state, which is what
//     lets 「owner unknown」 and 「repair not ready」 be proven different shapes rather than asserted
//     to be.
//
// ── THE STATE PRECEDENCE (one order, stated once) ─────────────────────────────────────────────
//   1 `link-missing`                 no declaration for this run at all
//   2 `link-invalid`                 a declaration that does not hold (a named field is wrong)
//   3 `source-carrier-missing`       the run.json or the attempt record is not there
//   4 `source-carrier-unreadable`    it IS there and cannot be read (corrupt / digest does not re-derive)
//   5 `awaiting-human`               a parking fact is bound to this obligation
//   6 `owner-unresolved`             nobody verifiably owns the repair
//   7 `repair-readiness-undecidable` the readiness axis could not be MEASURED (shipped codec unknown,
//                                    or the declared revision's ancestry unknown)
//   8 `repair-not-ready`             the repair is NOT in this tree, and this tree ships another codec
//   9 `repair-superseded`            the repair IS in this tree, and the codec moved on PAST it
//  10 `rejudge-refused`              judged under the repair's own codec and still refused
//  11 `rejudge-passed`               judged under the repair's own codec and accepted
//
// The order is not arbitrary: 1–4 are 「I could not obtain the material」, 5 is 「a human took it」,
// 6–9 are 「the mechanism is not in place (or I could not tell)」, 10–11 are 「it ran」. A later state
// is only reachable when every earlier one was positively cleared — which is why `rejudge-passed`
// cannot be produced by a tree that does not ship the repair.
//
// ⚠️ 7/8/9 are THREE states, not one (gap-meta-evaluatereportrepairlink). The readiness predicate is
// TWO measurements — 「does this tree ship the declared codec」 and 「is the declared revision already
// in this tree」 — and only the pair chooses the instruction. Reading the first alone collapsed
// 「the repair is absent, land it」 (action possible) together with 「the repair landed and a later
// codec superseded it」 (re-landing that revision can NEVER change what this tree ships), so the
// second case sat at `land-repair-revision` forever: the meta driver recommended it for 4 consecutive
// rounds with no possible effect. The codec equality itself is NOT relaxed — it is still the rule
// that makes a verdict attributable — and `repair-superseded` still refuses to attribute a judgment
// made by the shipped codec, because a verdict from a codec the repair does not name is not a
// verdict about the repair.

import {
  type AnalyzerAttemptRead,
  type AnalyzerAttemptRecord,
} from "./analyzer-attempts.ts";
// kernel leaf — the ONE plain-object narrowing (see the note above `nonEmpty`).
import { isPlainRecord } from "../../kernel/plain-record.ts";
import type { RunRead } from "./types.ts";
import {
  REPORT_REPAIR_LINK_SCHEMA,
  REPORT_REPAIR_OWNER_KINDS,
  type ReportRepairLink,
  type ReportRepairNextAction,
  type ReportRepairOwner,
  type ReportRepairOwnerKind,
  type ReportRepairOwnerResolution,
  type ReportRepairReading,
  type ReportRepairRejudgement,
  type ReportRepairState,
} from "./types.ts";

export const REPORT_REPAIR_READING_SCHEMA = "quay-report-repair-reading/v1" as const;

// ── THE DECLARATION: parse + validate (a CLAIM, checked against carriers later) ────────────────

export interface ReportRepairLinkParse {
  /** `missing` ⇔ nothing was declared (≠ `invalid`, which is a declaration that is wrong). */
  state: "ok" | "missing" | "invalid";
  link: ReportRepairLink | null;
  /** For `invalid`: WHICH field and why. ⛔ never a bare 「invalid」. */
  reason: string | null;
}

// The plain-object narrowing has exactly ONE home — the kernel leaf. ⛔ Not re-declared here: a private
// copy of this predicate is what `packages/quay/test/kernel-record-narrow.test.mjs` ①b exists to catch,
// and a copy would be able to drift from the leaf while every call site still read as correct.
// `isRecord` was the local reading label; the leaf's canonical name is used directly instead.

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Parse ONE declared link. `null`/`undefined` ⇒ `missing`; a wrong shape ⇒ `invalid` + the field. */
export function parseReportRepairLink(raw: unknown): ReportRepairLinkParse {
  if (raw === null || raw === undefined) {
    return { state: "missing", link: null, reason: "no report_repair_links entry was declared for this run" };
  }
  const invalid = (reason: string): ReportRepairLinkParse => ({ state: "invalid", link: null, reason });
  if (!isPlainRecord(raw)) return invalid(`a link must be an object (got ${Array.isArray(raw) ? "array" : typeof raw})`);
  if (raw.schema !== REPORT_REPAIR_LINK_SCHEMA) {
    return invalid(`schema is ${JSON.stringify(raw.schema)} — a link must declare ${JSON.stringify(REPORT_REPAIR_LINK_SCHEMA)}`);
  }
  const runId = nonEmpty(raw.runId);
  if (runId === null) return invalid("runId is absent or empty");
  const shardId = nonEmpty(raw.shardId);
  if (shardId === null) return invalid("shardId is absent or empty");
  const rawHash = nonEmpty(raw.rawHash);
  if (rawHash === null) return invalid("rawHash is absent or empty — a link that does not name the bytes it is about cannot be re-judged");

  const attempt = raw.attempt === null || raw.attempt === undefined ? null : raw.attempt;
  if (attempt !== null && (typeof attempt !== "number" || !Number.isInteger(attempt) || attempt < 1)) {
    return invalid(`attempt must be a positive integer or null (got ${JSON.stringify(raw.attempt)})`);
  }
  const execution = raw.execution === null || raw.execution === undefined ? null : raw.execution;
  if (execution !== null && (typeof execution !== "number" || !Number.isInteger(execution) || execution < 1)) {
    return invalid(`execution must be a positive integer or null (got ${JSON.stringify(raw.execution)})`);
  }

  if (!isPlainRecord(raw.obligation)) return invalid("obligation is absent — a failed run without the obligation it served is not a handoff");
  const obligationTaskId = nonEmpty(raw.obligation.taskId);
  const obligationAc = nonEmpty(raw.obligation.ac);
  if (obligationTaskId === null) return invalid("obligation.taskId is absent or empty");
  if (obligationAc === null) return invalid("obligation.ac is absent or empty");

  if (!isPlainRecord(raw.owner)) return invalid("owner is absent — ⛔ an unowned repair is `owner-unresolved`, not 「no owner field」");
  const ownerKind = nonEmpty(raw.owner.kind);
  if (ownerKind === null || !(REPORT_REPAIR_OWNER_KINDS as readonly string[]).includes(ownerKind)) {
    return invalid(`owner.kind is ${JSON.stringify(raw.owner.kind)} — it must be one of ${JSON.stringify(REPORT_REPAIR_OWNER_KINDS)}`);
  }
  const ownerId = nonEmpty(raw.owner.id);
  if (ownerId === null) return invalid("owner.id is absent or empty");
  const ownerRevision = nonEmpty(raw.owner.revision);
  if (ownerRevision === null) return invalid("owner.revision is absent or empty — a repair with no revision cannot be checked for readiness");

  if (!isPlainRecord(raw.repair)) return invalid("repair is absent — a link must say WHAT the repair promises");
  const repairCodec = nonEmpty(raw.repair.codecVersion);
  if (repairCodec === null) return invalid("repair.codecVersion is absent or empty");
  const repairRevision = nonEmpty(raw.repair.revision);
  if (repairRevision === null) return invalid("repair.revision is absent or empty");

  const owner: ReportRepairOwner = { kind: ownerKind as ReportRepairOwnerKind, id: ownerId, revision: ownerRevision };
  return {
    state: "ok",
    link: {
      schema: REPORT_REPAIR_LINK_SCHEMA,
      runId,
      shardId,
      attempt: attempt === null ? null : (attempt as number),
      execution: execution === null ? null : (execution as number),
      obligation: { taskId: obligationTaskId, ac: obligationAc },
      owner,
      repair: { codecVersion: repairCodec, revision: repairRevision },
      rawHash,
      note: nonEmpty(raw.note),
    },
    reason: null,
  };
}

/** Every link declared on a task's `extra.report_repair_links`. An ABSENT key ⇒ `[]` (the caller
 *  decides what that means for the run it is asking about); a key that is not an array ⇒ one
 *  `invalid` parse naming the container, ⛔ never folded into 「no links」. */
export function parseReportRepairLinks(extra: unknown): ReportRepairLinkParse[] {
  if (!isPlainRecord(extra)) return [];
  if (!("report_repair_links" in extra)) return [];
  const raw = extra.report_repair_links;
  if (raw === null || raw === undefined) return [];
  if (!Array.isArray(raw)) {
    return [{ state: "invalid", link: null, reason: `extra.report_repair_links must be an ARRAY of links (got ${typeof raw})` }];
  }
  return raw.map((entry) => parseReportRepairLink(entry));
}

// ── THE EVALUATION: every segment supplied by the caller, the state derived here ───────────────

export interface ReportRepairAttemptRef {
  attempt: number;
  execution: number;
}

/** WHAT the caller could read. Each field is a READING (`null` ⇔ could not be read), never a claim:
 *  the caller must not pre-judge — it hands over carriers and the state machine judges. */
export interface ReportRepairEvaluationInputs {
  /** The raw declaration (`undefined`/`null` ⇔ nothing was declared). */
  link: unknown;
  run: RunRead;
  /** The attempt record the link names (or the first recorded one when it names none). */
  attemptRead: AnalyzerAttemptRead | null;
  attemptRef: ReportRepairAttemptRef | null;
  /** What the OWNER check found. `null` ⇔ it was never run (an earlier segment already failed). */
  owner: ReportRepairOwnerResolution | null;
  /** The obligation task's status at read time (`null` ⇔ the task was not found). */
  obligationStatus: string | null;
  /** The codec version THIS tree ships (`null` ⇔ it could not be resolved). */
  shippedCodecVersion: string | null;
  /** Whether the DECLARED repair revision (`link.owner.revision` — the commit the repair was made
   *  at) is already an ancestor of this tree. `null` ⇔ the ancestry could not be decided, and ⛔ it
   *  must never be defaulted to `false`: 「the repair is absent」 and 「I could not look」 are different
   *  instructions (the first re-lands, the second must not act).
   *
   *  This is the SECOND half of the readiness predicate. Without it the reading cannot tell 「the
   *  repair has not landed here」 from 「the repair landed and this tree's codec moved on past it」,
   *  and the second case carries an instruction (`land-repair-revision`) that cannot change the
   *  reading — which is the state this field exists to make unreachable. */
  repairRevisionInTree: boolean | null;
  /** The zero-model re-judgment of the SAME bytes. `null` ⇔ it was not run (named by the state). */
  rejudge: ReportRepairRejudgement | null;
  /** A parking fact bound to this obligation (`null` ⇔ none). */
  parked: { reason: string } | null;
  implementationRevision: string | null;
  now: string;
}

/** THE NEXT ACTION for a state. Total over the closed state set — a state with no action would be
 *  a state the consumer cannot act on, which is the 「半登记」 defect this repo keeps paying for. */
export function reportRepairNextActionFor(
  state: ReportRepairState,
  detail: { runId: string | null; ownerId: string | null; revision: string | null; repairCodecVersion: string | null; shippedCodecVersion: string | null },
): { kind: ReportRepairNextAction; detail: string } {
  const run = detail.runId ?? "(unresolved run)";
  switch (state) {
    case "link-missing":
      return { kind: "declare-link", detail: `declare extra.report_repair_links on the obligation task naming run ${run}, its shard and attempt, its obligation, its owner and the repaired codec version` };
    case "link-invalid":
      return { kind: "repair-link", detail: `correct the named field of the declaration for run ${run} — ⛔ a malformed link is not 「no link」` };
    case "source-carrier-missing":
      return { kind: "read-source-carrier", detail: `the carrier for run ${run} (run.json or its analyzer-attempts record) is not on disk — restore/point the link at an existing carrier, ⛔ do not synthesise one` };
    case "source-carrier-unreadable":
      return { kind: "read-source-carrier", detail: `the carrier for run ${run} is present and cannot be read — an unreadable carrier is a fact to report, ⛔ never 「nothing to re-judge」` };
    case "awaiting-human":
      return { kind: "await-human", detail: `a human decision is parked on the obligation for run ${run}; ⛔ no automatic re-judgment, no un-parking, no new spend` };
    case "owner-unresolved":
      return { kind: "resolve-owner", detail: `owner ${detail.ownerId ?? "(unnamed)"} of the repair for run ${run} could not be verified — bind it to a real ABI task or to a commit that touches the codec, ⛔ do not invent one` };
    case "repair-readiness-undecidable":
      return { kind: "measure-repair-readiness", detail: `the readiness of the repair for run ${run} could not be MEASURED (this tree's shipped codec, or the ancestry of the declared revision ${detail.revision ?? "(unstated)"}) — measure it before acting; ⛔ 「I could not check」 is neither 「land the repair」 nor 「re-declare it」` };
    case "repair-not-ready":
      return { kind: "land-repair-revision", detail: `the repair for run ${run} declares codec ${detail.repairCodecVersion ?? "(unstated)"} at ${detail.revision ?? "(unstated)"} but this tree ships a different codec — check whether that revision is ALREADY an ancestor of HEAD before landing it again (if it is, the state is repair-superseded and landing it cannot help); otherwise land that revision, then re-judge the SAME bytes` };
    case "repair-superseded":
      return { kind: "redeclare-link", detail: `the repair for run ${run} is ALREADY in this tree (${detail.revision ?? "(unstated)"} is an ancestor of HEAD) but the codec it declares (${detail.repairCodecVersion ?? "(unstated)"}) is not what this tree ships (${detail.shippedCodecVersion ?? "(unstated)"}) — re-declare extra.report_repair_links against the codec this tree actually ships and re-judge the SAME bytes; ⛔ landing that revision again cannot change the shipped codec, so it is not the action` };
    case "rejudge-refused":
      return { kind: "rejudge-failed-reply", detail: `the repair's codec is in place and STILL refuses run ${run}'s bytes — read the named code; the obligation stays unpaid` };
    case "rejudge-passed":
      return { kind: "obligation-rejudged", detail: `run ${run}'s reply is ACCEPTED under the repair's codec at the unit's own scope — the re-judgment is done and the obligation's own AC decide what is next (⛔ re-judged ≠ the obligation is met)` };
  }
}

/** The refusal code's own name inside a run's terminal `error` string: the run writes
 *  `${code}: ${subject}: ${reason}`, so the code is the prefix before the first `: `. */
export function runErrorCode(error: string | null): string | null {
  if (typeof error !== "string") return null;
  const idx = error.indexOf(": ");
  const head = idx > 0 ? error.slice(0, idx) : error;
  return head.trim() === "" ? null : head.trim();
}

/**
 * DERIVE the reading. Pure: same inputs ⇒ same state, byte for byte.
 *
 * ⛔ The one rule a caller cannot bend: `rejudge-passed` requires `rejudge.attributable === true`,
 * which requires the judging codec to BE the repair's declared codec. A verdict produced by any
 * other codec is carried in the segments (it is a real reading of what this tree says) but it can
 * never promote the state past `repair-not-ready` — otherwise 「the repair landed」 would be
 * claimed by a tree that does not contain it.
 */
export function evaluateReportRepairLink(inputs: ReportRepairEvaluationInputs): ReportRepairReading {
  const parsed = parseReportRepairLink(inputs.link);
  const now = inputs.now;
  const base = {
    schema: REPORT_REPAIR_READING_SCHEMA,
    shippedCodecVersion: inputs.shippedCodecVersion,
    implementationRevision: inputs.implementationRevision,
    readingAt: now,
  } as const;
  const emptySegments = { event: null, obligation: null, owner: null, rejudge: null };

  if (parsed.state === "missing") {
    const state: ReportRepairState = "link-missing";
    return { ...base, state, reason: parsed.reason ?? "no link declared", nextAction: reportRepairNextActionFor(state, { runId: null, ownerId: null, revision: null, repairCodecVersion: null, shippedCodecVersion: null }), segments: emptySegments };
  }
  if (parsed.state === "invalid" || parsed.link === null) {
    const state: ReportRepairState = "link-invalid";
    return { ...base, state, reason: parsed.reason ?? "the declared link is malformed", nextAction: reportRepairNextActionFor(state, { runId: null, ownerId: null, revision: null, repairCodecVersion: null, shippedCodecVersion: null }), segments: emptySegments };
  }
  const link = parsed.link;
  const detail = {
    runId: link.runId,
    ownerId: link.owner.id,
    revision: link.owner.revision,
    repairCodecVersion: link.repair.codecVersion,
    shippedCodecVersion: inputs.shippedCodecVersion,
  };
  const fail = (state: ReportRepairState, reason: string, segments: ReportRepairReading["segments"]): ReportRepairReading => ({
    ...base, state, reason, nextAction: reportRepairNextActionFor(state, detail), segments,
  });

  // ── ③/4 the source carriers ────────────────────────────────────────────────────────────────
  if (inputs.run.state === "absent") return fail("source-carrier-missing", `run ${link.runId}: no run.json at the carrier path`, emptySegments);
  if (inputs.run.state === "unreadable") {
    return fail("source-carrier-unreadable", `run ${link.runId}: run.json is present and unreadable — ${inputs.run.reason ?? "no reason recorded"}`, emptySegments);
  }
  const run = inputs.run.run;
  if (run === null) return fail("source-carrier-unreadable", `run ${link.runId}: the carrier reported state "ok" with no manifest`, emptySegments);
  // ── THIS CHAIN OWNS `phase: "failed"` ONLY ────────────────────────────────────────────────
  // A run that is still `running` with a dead executor is an INTERRUPTION — `run-recovery.ts` owns
  // it (its own readers classify it, and a resume may legitimately continue it). A `queued` run has
  // not been evaluated; a `succeeded` one owes nothing. Folding any of those into this handoff would
  // put two mechanisms in charge of the same run and let a recovery be read as a repair.
  if (run.phase !== "failed") {
    return fail(
      "link-invalid",
      `run ${link.runId} is in phase ${JSON.stringify(run.phase)}, not "failed" — the repair handoff consumes TERMINAL FAILURES only (a running run with a dead executor is an interruption and belongs to run-recovery.ts; ⛔ this chain must not claim it)`,
      emptySegments,
    );
  }
  if (inputs.attemptRead === null || inputs.attemptRef === null) {
    return fail("source-carrier-missing", `run ${link.runId}: no attempt record for shard ${link.shardId}`, emptySegments);
  }
  if (inputs.attemptRead.state !== "ok" || inputs.attemptRead.record === null) {
    return fail(
      inputs.attemptRead.state === "absent" ? "source-carrier-missing" : "source-carrier-unreadable",
      `run ${link.runId} shard ${link.shardId}: the attempt record reads ${inputs.attemptRead.state} — ${inputs.attemptRead.reason ?? "no reason recorded"}`,
      emptySegments,
    );
  }
  const attempt = inputs.attemptRead.record;
  // The link must be about THESE bytes. A link whose `rawHash` is not the carrier's is pointing at
  // a different reply, and re-judging the carrier's bytes would answer a question nobody asked.
  if (attempt.rawHash === null || attempt.rawHash !== link.rawHash) {
    return fail(
      "link-invalid",
      `the link's rawHash ${JSON.stringify(link.rawHash)} is not the attempt record's ${JSON.stringify(attempt.rawHash)} — the link and the carrier are about different bytes`,
      emptySegments,
    );
  }
  if (attempt.runId !== link.runId) {
    return fail("link-invalid", `the attempt record belongs to run ${attempt.runId}, not ${link.runId}`, emptySegments);
  }

  const event = eventSegment(link, run, attempt, inputs.attemptRef);
  const obligation = { taskId: link.obligation.taskId, ac: link.obligation.ac, status: inputs.obligationStatus };
  const segments = { event, obligation, owner: inputs.owner, rejudge: inputs.rejudge };

  // ── 5 a human parked it ────────────────────────────────────────────────────────────────────
  if (inputs.parked !== null) {
    return fail("awaiting-human", `the obligation ${link.obligation.taskId} is parked: ${inputs.parked.reason}`, segments);
  }
  // ── 6 the owner ────────────────────────────────────────────────────────────────────────────
  if (inputs.owner === null) return fail("owner-unresolved", `the owner of the repair for run ${link.runId} was never resolved (the owner check did not run)`, segments);
  if (inputs.owner.state !== "ok") {
    return fail("owner-unresolved", inputs.owner.detail ?? `owner ${link.owner.id} could not be verified`, segments);
  }
  // The owner that RESOLVED must be the owner that was DECLARED — a resolver that quietly verified
  // somebody else would bind the obligation to the wrong executor.
  if (inputs.owner.id !== link.owner.id || inputs.owner.revision !== link.owner.revision) {
    return fail("link-invalid", `the resolved owner ${String(inputs.owner.id)}@${String(inputs.owner.revision)} is not the declared ${link.owner.id}@${link.owner.revision}`, segments);
  }
  // ── 7/8/9 the repair must be IN THIS TREE, and its codec must still be what this tree ships ──
  // TWO measurements, not one: (a) the shipped codec, (b) whether the declared revision is already
  // an ancestor of HEAD. Only the pair picks the instruction, and each of the three failures below
  // carries a DIFFERENT one — an unmeasurable axis (go measure), absent (land it), or present but
  // superseded (re-declare; re-landing can never change what this tree ships).
  if (inputs.shippedCodecVersion === null) {
    return fail("repair-readiness-undecidable", "this tree's codec version could not be resolved, so no verdict can be attributed to the repair — ⛔ an unmeasured axis is not 「the repair is absent」", segments);
  }
  if (inputs.shippedCodecVersion !== link.repair.codecVersion) {
    if (inputs.repairRevisionInTree === null) {
      return fail(
        "repair-readiness-undecidable",
        `this tree ships ${inputs.shippedCodecVersion}, not the declared ${link.repair.codecVersion}, and whether the declared revision ${link.owner.revision} is already an ancestor of this tree could not be decided — ⛔ 「the repair is absent」 and 「the repair landed and the codec moved on」 are different instructions, and this reading is in neither`,
        segments,
      );
    }
    if (inputs.repairRevisionInTree) {
      return fail(
        "repair-superseded",
        `the repair is ALREADY in this tree (${link.owner.revision} is an ancestor of HEAD) but this tree ships ${inputs.shippedCodecVersion}, not the declared ${link.repair.codecVersion} — the declared codec was superseded, so landing that revision again cannot change what this tree ships; the declaration is what is stale`,
        segments,
      );
    }
    return fail(
      "repair-not-ready",
      `the repair declares codec ${link.repair.codecVersion} at ${link.repair.revision} and this tree ships ${inputs.shippedCodecVersion}, and that revision is NOT in this tree — a verdict from any other codec is not a verdict about the repair`,
      segments,
    );
  }
  if (inputs.rejudge === null) {
    return fail("repair-not-ready", "the repair's codec is in place but the reply was never re-judged", segments);
  }
  // ⛔ `attributable` is RE-DERIVED here, not taken on the port's word: a port that reported
  // `attributable: true` while naming a DIFFERENT codec than the repair's would otherwise promote the
  // state to `rejudge-passed` and claim 「the repair landed」 about a tree that does not hold it. The
  // port's flag and the version it judged under must agree with the declaration BOTH ways.
  const versionAgrees = inputs.rejudge.codecVersion === link.repair.codecVersion;
  const attributable = inputs.rejudge.attributable === true && versionAgrees;
  const normalised: ReportRepairRejudgement = { ...inputs.rejudge, attributable };
  const withRejudge: ReportRepairReading["segments"] = { ...segments, rejudge: normalised };
  if (!attributable) {
    return fail(
      "repair-not-ready",
      inputs.rejudge.attributable === true && !versionAgrees
        ? `the re-judgment claims attribution but judged under ${String(inputs.rejudge.codecVersion)}, not the repair's ${link.repair.codecVersion}`
        : `the re-judgment is not attributable to the repair (judged under ${String(inputs.rejudge.codecVersion)}): ${String(inputs.rejudge.reason ?? "no reason recorded")}`,
      withRejudge,
    );
  }
  // ── 8/9 it ran ────────────────────────────────────────────────────────────────────────────
  if (normalised.outcome === "refused") {
    return fail("rejudge-refused", `the repair's own codec still refuses run ${link.runId}'s bytes: ${String(normalised.code)} — ${String(normalised.reason ?? "no reason recorded")}`, withRejudge);
  }
  if (normalised.outcome === "accepted") {
    return {
      ...base,
      state: "rejudge-passed",
      reason: `run ${link.runId}'s bytes are ACCEPTED under the repair's codec ${String(normalised.codecVersion)} at the unit's own scope (${String(normalised.unitTaskCount)} task(s) of the corpus's ${String(normalised.corpusTaskCount)}) — ⛔ re-judged is not 「the obligation is met」`,
      nextAction: reportRepairNextActionFor("rejudge-passed", detail),
      segments: withRejudge,
    };
  }
  return fail("repair-not-ready", `the re-judgment reported outcome ${JSON.stringify(normalised.outcome)}`, withRejudge);
}

function eventSegment(
  link: ReportRepairLink,
  run: RunRead["run"],
  attempt: AnalyzerAttemptRecord,
  ref: ReportRepairAttemptRef,
): NonNullable<ReportRepairReading["segments"]["event"]> {
  return {
    runId: link.runId,
    phase: String(run?.phase ?? "unknown"),
    errorCode: runErrorCode(run?.error ?? null),
    shardId: attempt.shardId,
    attempt: ref.attempt,
    execution: ref.execution,
    inputHash: attempt.inputHash ?? null,
    rawHash: link.rawHash,
    rawChars: attempt.rawChars ?? null,
  };
}

/** Pick the declared link for one (run, shard), or report that none declares it. The caller is
 *  responsible for passing every link it found across the store — this function never reads. */
export function findReportRepairLink(
  declarations: ReadonlyArray<{ taskId: string; parses: ReportRepairLinkParse[] }>,
  runId: string,
  shardId: string | null,
): { taskId: string; parse: ReportRepairLinkParse } | null {
  const matches: Array<{ taskId: string; parse: ReportRepairLinkParse }> = [];
  for (const declaration of declarations) {
    for (const parse of declaration.parses) {
      if (parse.link === null) continue;
      if (parse.link.runId !== runId) continue;
      if (shardId !== null && parse.link.shardId !== shardId) continue;
      matches.push({ taskId: declaration.taskId, parse });
    }
  }
  // TWO declarations of the same run are not a merge candidate — they are two different claims
  // about one obligation, and silently taking the first would hide the second.
  if (matches.length > 1) {
    return {
      taskId: matches[0].taskId,
      parse: {
        state: "invalid",
        link: null,
        reason: `run ${runId} is declared by ${matches.length} links (${matches.map((m) => `${m.taskId}:${m.parse.link?.shardId ?? "?"}`).join(", ")}) — the declaration is not unique`,
      },
    };
  }
  return matches[0] ?? null;
}

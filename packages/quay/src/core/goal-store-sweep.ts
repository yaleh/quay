// quay Core: the BOUNDED ROTATION step over the frozen population — `sweepFrozen`.
//
// Extracted verbatim from `createGoalStore`'s closure (tasks/gap-routine-architecture-analysis-
// god-function-creategoalstore). This is the INCIDENT's execution surface: it re-runs frozen
// criteria on a schedule with nobody watching, so it carries the capability gate with no bypass
// arm and records every verdict (including refusals) into the ledger the judgment reads.
//
// ⛔ Split from `./goal-store-rotation.ts` (the judgment) on purpose: judgment is pure-read, this
// is the only criterion-running half of the frozen-population mechanism.

import path from "node:path";
import { randomUUID } from "node:crypto";
// The monotonic sub-millisecond clock the per-AC cost readings use (`ran[].ms`, and the ledger
// event's `payload.durationMs`). ⛔ Named import, not the global: the reading is a measurement
// instrument, and its source should be legible at the top of the module.
import { performance } from "node:perf_hooks";
import {
  runAcceptance,
  verdictFromAcceptance,
  FAILURE_REASON_MAX_CHARS,
} from "./acceptance-runner.ts";
import { resolveAcceptanceTimeout, timeoutKnobHint } from "../domain/gate-run-options.ts";
import { capabilityRefusalAt, capabilityRefusalReason } from "./criterion-capability.ts";
import { resolveGitRoot } from "./store-commit.ts";
import {
  buildCriterionRoots,
  criterionCwdFor,
  evaluationContext,
} from "./goal-store-criterion-address.ts";
import { AMEND_ACTOR, SWEEP_ACTOR, gateTails } from "./goal-store-ledger.ts";
// The cost-calibration carrier is its OWN module (the goal-store shape ratchet holds every
// decomposed module under 400 lines) — the sweep is only its append-path caller.
import { openAcCostCalibration, recordAcCostEvent, recordAcCostProducerFailure } from "./goal-ac-cost-calibration.ts";
import { GOAL_ACCEPTANCE_ACTIVE_ENV } from "./goal-store-checks.ts";
import {
  criterionFingerprint,
  DEFAULT_SWEEP_BUDGET,
  DEFAULT_SWEEP_MIN_AGE_MS,
  DEFAULT_SWEEP_WALL_MS,
  DEFAULT_FAIL_RECHECK_DIVISOR,
} from "./goal-store-rotation.ts";
import type { GoalAcCostCalibration, GoalViewModel } from "./goal-store-types.ts";

export interface GoalSweepDeps {
  goalDir: string;
  list: () => GoalViewModel[];
  /** The frozen population (shared with the judgment — ⛔ never a second derivation). */
  frozenAchievedAcs: () => GoalViewModel[];
}

/** Compose the bounded rotation step. */
export function createGoalSweep(d: GoalSweepDeps) {
  const { goalDir, list, frozenAchievedAcs } = d;
  const workspaceRootForCapability = path.dirname(goalDir);
  const capabilityRefusal = (criterion: string, criterionCwd: string) =>
    capabilityRefusalAt(criterion, criterionCwd, workspaceRootForCapability);

  /**
   * One bounded ROTATION step: re-run the eligible frozen ACs' criteria and RECORD each verdict as
   * a `gate:"goal"` event with `actor: SWEEP_ACTOR` (`AMEND_ACTOR` when the pick was driven by a
   * criterion amendment rather than by age) — the same carrier the judgment reads, so the
   * frozen tail stops being frozen (⛔ no second state file, and therefore no cursor to drift: the
   * next invocation's eligibility is derived from these very events).
   *
   * Eligibility = "last ROTATION verdict older than `minAgeMs`", ordered oldest-first (never-touched
   * first) ⇒ least-recently-verified-first, self-resuming, and bounded: at most `budget` criteria and
   * at most `wallMs` of wall clock per invocation, with a hard per-criterion deadline from
   * `resolveAcceptanceTimeoutMs()` (env > gates `timeoutMs` > default — the SAME resolved value the
   * other three goal entry points use; see the header bound for what a raised value costs).
   * ⛔ The rotation NEVER flips a record's status — the same ruling as
   * I5 ("⛔ 不反向翻转 achieved→active，激活归人"): it records what it observed and nothing else.
   */
  async function sweepFrozen(
    o: { budget?: number; minAgeMs?: number; wallMs?: number; nowMs?: number } = {},
  ): Promise<{
    evaluated: boolean;
    refused: boolean;
    eligible: number;
    ran: Array<{ id: string; verdict: "pass" | "fail" | "not-evaluated"; reason: string; ms: number }>;
    /** WHICH of the round's picks were refused by the capability gate, with the stable code. They
     *  also appear in `ran` (as `not-evaluated` — the round did look at them and could not run
     *  them); this field names the MECHANISM, so a reader does not have to infer it from a reason
     *  string (hard rule 3: enumerate; ⛔ never parse the message to find the cause). */
    capabilityRefused: Array<{ id: string; code: string }>;
    stoppedBy: "exhausted" | "budget" | "wall";
  }> {
    const budget = o.budget ?? DEFAULT_SWEEP_BUDGET;
    const minAgeMs = o.minAgeMs ?? DEFAULT_SWEEP_MIN_AGE_MS;
    const wallMs = o.wallMs ?? DEFAULT_SWEEP_WALL_MS;
    const nowMs = o.nowMs ?? Date.now();
    // ── AC-1087 COST-CALIBRATION CARRIER — catch-up ONCE per rotation, BEFORE every early return ──
    // The carrier is a persisted, FULL-HISTORY derivation of `.quay/gate-events.jsonl` (see
    // goal-store-ledger.ts). This rotation is the append path that always runs, so it is where the
    // catch-up belongs: one incremental scan from the carrier's `ledgerBytesScanned` to EOF picks up
    // every row written by a NON-sweep writer (`goal gate`, the MCP `goal_gate` verb, the amendment
    // dry-run) — and the per-event `recordAcCostEvent` calls below then keep it current in O(1) for
    // the events this loop appends.
    // ⛔ ABOVE the re-entrancy guard AND above `picked.length === 0` ON PURPOSE. Folding the ledger
    // is a PURE READ: it runs no criterion, so the guard (which exists to stop recursive criterion
    // execution) has nothing to protect here. Placed below it, the carrier was refused wholesale
    // whenever the guard was set — measured 2026-12-28 on this repo: `check --stale-pass --sweep`
    // returned `refused:true` (the host environment carried `QUAY_GOAL_ACCEPTANCE_ACTIVE=1`) and
    // `.quay/goal-ac-cost-calibration.json` had never been written once, which is exactly the dark
    // carrier AC-1087's check was reading (gap-meta-readaccostcalibration). A quiet rotation with
    // nothing eligible must also fold what other writers appended.
    // ⛔ Best-effort: a carrier that cannot be opened must not fail the rotation (the ledger, not the
    // carrier, is the source of truth) — but the failure is RECORDED, never swallowed, so the
    // checker's `CAUSE=carrier-*` can be accompanied by the producer's own reason.
    //
    // ⛔ The declaration lookup reads ALL records (`list()`), ⛔ NOT `byId` — `byId` is the FROZEN
    // population, so a kill recorded for a non-frozen AC (deleted goal, active-goal AC, long-term
    // exception) would fold as `declaredTimeoutMsAtKill: null`, i.e. "it declared nothing" when it
    // may well have declared a deadline. That is the exact conflation硬规则 3b forbids, and it would
    // be invisible: the field would look present and meaningful.
    // ⛔ LAZY on purpose: `list()` pays the store's own read (its evidence projection scans the
    // ledger), and the lookup is only consulted while FOLDING a row. A steady-state rotation that
    // finds nothing new to fold therefore pays NOTHING extra — the cheap `stat` of the ledger decides
    // that. `allRecords()` is memoized, so the criterion-roots read below reuses the same single read
    // (⛔ never a second scan of the store).
    let allViewModels: GoalViewModel[] | null = null;
    const allRecords = (): GoalViewModel[] => (allViewModels ??= list());
    let declaredByRecord: Map<string, number | null> | null = null;
    const declaredTimeoutFor = (id: string): number | null => {
      if (declaredByRecord === null) {
        declaredByRecord = new Map<string, number | null>(
          allRecords().map((v) => {
            const t = (v as unknown as { timeoutMs?: unknown }).timeoutMs;
            return [String(v.id), typeof t === "number" && Number.isFinite(t) && t > 0 ? t : null] as [string, number | null];
          }),
        );
      }
      return declaredByRecord.get(id) ?? null;
    };
    let acCostCal: GoalAcCostCalibration | null = null;
    try {
      acCostCal = openAcCostCalibration(goalDir, { declaredTimeoutMsFor: declaredTimeoutFor });
    } catch (e) {
      acCostCal = null;
      recordAcCostProducerFailure(goalDir, { stage: "ledger-rebuild", error: e });
    }
    const frozen = frozenAchievedAcs();
    // Re-entrancy guard (same var as I5's): a criterion that itself calls back into a criterion
    // runner must not recurse. Refusing here is a REFUSAL, not an empty result (hard rule 3b).
    if (process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] === "1") {
      return { evaluated: false, refused: true, eligible: 0, ran: [], capabilityRefused: [], stoppedBy: "exhausted" };
    }
    const { lastSweep } = gateTails(goalDir);
    const ageOf = (id: string): number => {
      const sw = lastSweep.get(id);
      if (!sw) return Infinity;
      const t = Date.parse(sw.at);
      return Number.isFinite(t) ? nowMs - t : Infinity;
    };
    // AMENDMENT PRIORITY (gap-ac242-…-amendment-unguarded, defect ②): a rotation verdict that
    // POSITIVELY describes a different criterion text than the one on disk now (`criterionHash`
    // present AND different) has no usable verdict — the judgment puts it in `amendedUnverified` —
    // ⇒ it does not wait out `minAgeMs`. The age gate answers "how long before looking again is worth
    // the cost"; the question here is different — "the thing we looked at is not this thing" — so age
    // is not the right predicate at all. This is exactly the AC-203 shape: a criterion tightened at
    // 03:22Z and a `pass` recorded for the OLD text that kept counting as fresh.
    //
    // ⚠️ A LEGACY event carrying NO fingerprint is deliberately NOT prioritized, although the judgment
    // also reports it as `amendedUnverified` (see `checkStalePass`): it makes no claim at all about
    // which text it verified, so there is no evidence of an amendment — only an unrecorded provenance.
    // Prioritizing those would re-run the ENTIRE population (77 ACs here) on the round this code
    // lands — a one-shot spike far outside the bound the age rotation was sized for
    // (`DEFAULT_SWEEP_MIN_AGE_MS`'s cost comment). They converge with the normal age rotation, which
    // re-records each with a fingerprint. Two causes, one bucket, two different eligibilities —
    // and the distinction between them is exactly "is there a positive claim of a mismatch".
    // ⛔ Still inside the SAME bound: these are candidates in the one eligible list, and `budget`/
    // `wallMs` cap the invocation exactly as before (⛔ no second budget).
    const byId = new Map(frozen.map((ac) => [String(ac.id), ac]));
    const amendedIds = new Set(
      frozen
        .map((ac) => String(ac.id))
        .filter((id) => {
          const sw = lastSweep.get(id);
          if (!sw || sw.criterionHash === "") return false;
          return sw.criterionHash !== criterionFingerprint(byId.get(id)?.criterion);
        }),
    );
    // Eligibility threshold per AC: a recorded FAIL is re-checked sooner (see
    // DEFAULT_FAIL_RECHECK_DIVISOR) — ⛔ ordering only, the per-invocation bound is unchanged.
    const eligibleAt = (id: string): boolean => ageOf(id) > (lastSweep.get(id)?.verdict === "fail" ? minAgeMs / DEFAULT_FAIL_RECHECK_DIVISOR : minAgeMs);
    const eligible = frozen
      .map((ac) => String(ac.id))
      .filter((id) => amendedIds.has(id) || eligibleAt(id))
      .sort((a, b) => {
        // Amendments first (they are the ones with no usable verdict), then oldest-first.
        const aa = amendedIds.has(a);
        const ab = amendedIds.has(b);
        if (aa !== ab) return aa ? -1 : 1;
        const da = ageOf(a);
        const db = ageOf(b);
        if (da !== db) return db - da; // oldest (Infinity first) wins — least-recently-verified-first
        return a.localeCompare(b);
      });
    const picked = eligible.slice(0, budget);
    if (picked.length === 0) {
      return { evaluated: frozen.length > 0, refused: false, eligible: eligible.length, ran: [], capabilityRefused: [], stoppedBy: "exhausted" };
    }
    const { appendGateEvent } = await import("./gate-event-store.ts");
    const logPath = path.join(path.dirname(goalDir), ".quay", "gate-events.jsonl");
    const root = resolveGitRoot(goalDir) ?? path.dirname(goalDir);
    // §5 B1 — the rotation re-verifies a branch-mode goal's frozen AC on that goal's criterion
    // worktree, not on the main checkout (which does not carry the goal branch's code at all).
    // ⛔ Reuses the ONE `list()` read hoisted above (the carrier's declaration lookup) — a second
    // read would pay the store's full ledger scan twice for the same answer.
    const criterionRoots = buildCriterionRoots(root, allRecords() as unknown as Array<Record<string, unknown>>);
    const startedAt = Date.now();
    const ran: Array<{ id: string; verdict: "pass" | "fail" | "not-evaluated"; reason: string; ms: number }> = [];
    const capabilityRefused: Array<{ id: string; code: string }> = [];
    const prev = process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
    process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = "1";
    let stoppedBy: "exhausted" | "budget" | "wall" = picked.length < eligible.length ? "budget" : "exhausted";
    try {
      for (const id of picked) {
        if (Date.now() - startedAt > wallMs) {
          stoppedBy = "wall";
          break;
        }
        const criterion = String(byId.get(id)?.criterion ?? "");
        // MONOTONIC, sub-millisecond clock for the per-AC cost reading (`ran[].ms` / `payload.
        // durationMs`). ⛔ Not `Date.now()`: a refused attempt costs a few hundred µs, and a
        // millisecond-resolution clock would round that to 0 — making "this AC was looked at and
        // refused" indistinguishable from "this AC ran and cost nothing" in the ledger
        // (gap-meta-gate-event-payload; hard rule 3b).
        const t0 = performance.now();
        // A branch-mode goal's frozen AC is re-verified on ITS criterion worktree (§5 B1) — the same
        // per-AC cwd choice the gate and I5 entry points make. ⛔ Resolved per PICKED id (≤budget),
        // never per frozen record.
        const cwd = criterionCwdFor(root, criterionRoots, byId.get(id) ?? {});
        // ⛔ THE gate this whole task exists for. This loop is the INCIDENT's execution surface:
        // `check --stale-pass --sweep` re-runs the frozen population on a schedule, forever, with
        // nobody watching — including `achieved` ACs (measured: the incident AC was evaluated in 112
        // goal rounds). No spawn, no bypass arm: a bypass flag cannot be "someone present" on a path
        // no person invoked. The verdict is still RECORDED (below) so the refusal is a reading the
        // judgment can see, not a silent skip (hard rule 3b).
        const refusal = capabilityRefusal(criterion, cwd);
        if (refusal !== null) {
          // The SAME prefix every other not-evaluated verdict carries (`verdictFromAcceptance`'s
          // `not-evaluated (${cause}): …`), so a reader greps ONE token for "we could not measure
          // this" regardless of which mechanism produced it — ⛔ not a second vocabulary.
          const reason = `not-evaluated (capability): ${capabilityRefusalReason(refusal)}`.slice(0, FAILURE_REASON_MAX_CHARS);
          ran.push({ id, verdict: "not-evaluated", reason, ms: 0 });
          capabilityRefused.push({ id, code: refusal.code ?? "criterion-capability-unevaluable" });
          // ⛔ ONE clock for BOTH readings — the appended event's `payload.durationMs` and the
          // carrier's copy of that same row. Two reads of the monotonic clock would make the carrier
          // disagree with the ledger it is derived from, which is unfalsifiable drift by construction.
          // ⛔ Same for the WALL clock: `appendedAt` is read ONCE and stamped into both the event and
          // the carrier row, so the derived row is the ledger row (a second `new Date()` here would
          // make `lastKillAt` a slightly different value than the event it claims to copy).
          const refusalDurationMs = performance.now() - t0;
          const refusalAt = new Date().toISOString();
          appendGateEvent(logPath, {
            id: randomUUID(),
            item_id: id,
            pipeline_id: id,
            gate: "goal",
            // The rotation's own actor: this IS a rotation outcome (the round looked at this AC and
            // could not run it), so it must age like any other — otherwise the same AC would be
            // re-picked and re-refused every round, spending the budget the bound exists to protect.
            actor: amendedIds.has(id) ? AMEND_ACTOR : SWEEP_ACTOR,
            verdict: "not-evaluated",
            timestamp: refusalAt,
            payload: {
              reason,
              // The MECHANISM travels with the recorded reason: a reader of the ledger can tell a
              // capability refusal from a timeout / spawn failure / exit-126 — and can branch on the
              // code rather than parse the message.
              capabilityCode: refusal.code,
              capability: refusal.capability,
              refusalRules: refusal.reasons.map((r) => ({ rule: r.rule, detail: r.detail })),
              criterionHash: criterionFingerprint(criterion),
              // The MEASURED cost of producing this verdict — recorded on the refusal path too, as a
              // positive sub-millisecond reading. A goal AC's declared `timeoutMs` is calibrated
              // against `payload.durationMs` (AC-1050 reads `> 0`); an absent field here would let a
              // refusal masquerade as an unmeasured run, and a `0` would let it masquerade as a
              // zero-cost one (gap-meta-gate-event-payload; hard rule 3b).
              durationMs: refusalDurationMs,
              ...evaluationContext(cwd),
            },
          });
          // Fold the row we just appended into the AC-1087 cost carrier (O(1), derived state).
          if (acCostCal !== null) {
            recordAcCostEvent(goalDir, acCostCal, {
              id,
              timestamp: refusalAt,
              verdict: "not-evaluated",
              actor: amendedIds.has(id) ? AMEND_ACTOR : SWEEP_ACTOR,
              payload: { reason, durationMs: refusalDurationMs },
            }, declaredTimeoutFor(id));
          }
          continue;
        }
        // The DEADLINE is record-aware `resolveAcceptanceTimeout` — the RECORD's own `timeoutMs`
        // FIRST, then the shared config-surface chain, ⛔ not a private literal
        // (gap-goal-criterion-timeout-hardcoded-60s-ignores-acceptance-timeout). The hint names the
        // knob THIS path actually reads (⛔ not gates.yml, which the goal path never consults).
        const t = resolveAcceptanceTimeout((byId.get(id) as unknown as { timeoutMs?: unknown } | undefined)?.timeoutMs);
        const res = runAcceptance({ command: criterion, cwd, timeoutMs: t.timeoutMs, timeoutKnob: timeoutKnobHint(t) });
        // ⛔ Through the ONE mapping (gap-goal-gate-verdict-single-mapping-not-evaluated). Before it,
        // this site recognised only exit 3 and recorded a timeout / spawn failure / exit 126-127 as
        // `fail` — i.e. asserted "this criterion is FALSE" about a criterion that never got to say
        // anything (hard rule 3b, and the very conflation this task is about). `res.reason`'s own
        // exit-3 convention is unchanged; the additional causes now travel with it.
        const v = verdictFromAcceptance(res);
        // ONE clock for both readings: `ran[].ms` (the round's own summary) and the ledger event's
        // `payload.durationMs` (what a declared `timeoutMs` is calibrated against). ⛔ Never re-timed
        // after the append — the reading is the cost of the measurement, not of the bookkeeping.
        // ⛔ The WALL clock is read once too (`appendedAt`): the carrier's derived row must carry the
        // same `timestamp` as the ledger row it copies.
        const measuredMs = performance.now() - t0;
        const appendedAt = new Date().toISOString();
        ran.push({ id, verdict: v.verdict, reason: v.reason.slice(0, 500), ms: measuredMs });
        appendGateEvent(logPath, {
          id: randomUUID(),
          item_id: id,
          pipeline_id: id,
          gate: "goal",
          // ⛔ The actor is the DRY-RUN's cause, and the two causes are distinguishable
          // (AMEND_ACTOR vs SWEEP_ACTOR) — so a reader can tell "the age rotation reached it" from
          // "its criterion text changed, so this round ran it immediately". Both count as rotation
          // writes (see `gateTails`), because both are re-verifications.
          actor: amendedIds.has(id) ? AMEND_ACTOR : SWEEP_ACTOR,
          verdict: v.verdict,
          timestamp: appendedAt,
          // The fingerprint pins WHICH criterion text this verdict is about — the whole point of the
          // amendment gate. ⛔ Recorded, not inferred later from mtime/clock (hard rule 4 corollary
          // 2: a value that depends on the host is not a measurement).
          // `cause` is present only when there IS one (⛔ not `cause: null` on the pass/fail events):
          // the shape of the 8000+ existing goal events is a contract several readers parse.
          payload: {
            reason: v.reason,
            ...(v.cause ? { cause: v.cause } : {}),
            criterionHash: criterionFingerprint(criterion),
            // The measured duration of THIS criterion run — the cost its declared `timeoutMs` bounds
            // (gap-meta-gate-event-payload / AC-1050). ⛔ Absent would make "no reading" and "free"
            // the same shape to a calibration that only looks for the presence of the field.
            durationMs: measuredMs,
            // WHICH tree this rotation re-verified on (SPEC §7 辛) — `cwd` here is the criterion cwd
            // passed to `runAcceptance` above, so the two name the same tree by construction.
            ...evaluationContext(cwd),
          },
        });
        // Fold the row we just appended into the AC-1087 cost carrier (O(1), derived state). The
        // reading handed over is the SAME `measuredMs` the event carries — one clock, one reading.
        if (acCostCal !== null) {
          recordAcCostEvent(goalDir, acCostCal, {
            id,
            timestamp: appendedAt,
            verdict: v.verdict,
            actor: amendedIds.has(id) ? AMEND_ACTOR : SWEEP_ACTOR,
            payload: { reason: v.reason, ...(v.cause ? { cause: v.cause } : {}), durationMs: measuredMs },
          }, declaredTimeoutFor(id));
        }
      }
    } finally {
      if (prev === undefined) delete process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
      else process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = prev;
    }
    return { evaluated: frozen.length > 0, refused: false, eligible: eligible.length, ran, capabilityRefused, stoppedBy };
  }

  return { sweepFrozen };
}

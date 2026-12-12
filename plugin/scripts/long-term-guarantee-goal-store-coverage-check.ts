#!/usr/bin/env node
// long-term-guarantee-goal-store-coverage-check.ts — 位置判定：GOAL-007 三例长期保证的 goal 层
// 载体（AC-192 / AC-193 / AC-194）必须【在复验域】且各带非空 criterion。
// (tasks/gap-ac188-criterion-exec-paths-dead-and-carriers-frozen, AC-188, GOAL-007.)
//
// WHAT QUESTION IT MAKES ASKABLE (capability catalog): "Do the three standing guarantees GOAL-007
// moved up to the goal layer live on carriers that the goal driver will ACTUALLY re-evaluate every
// round — or are their ACs frozen outside the reverify scope while still reading `achieved`?"
//
// WHY THIS SCRIPT EXISTS (the 2026-12-04 measured defect):
//   AC-188's own criterion only required `status ∈ {active, achieved}` — it NEVER required the
//   carrier to be inside the driver's reverify scope. GOAL-007 is `achieved` and AC-192/193/194
//   carried no `long-term: true`, so `inAchievedReverifyScope(ac, activeGoalIds)` was false on both
//   of its branches: the three carriers left the every-round reading on 2026-10-21 and their
//   `evidence.at` froze there. The AC's title says 【在域】; its criterion never checked 在域.
//   Hard rule 4c (the quantity a criterion names must survive every intermediate layer) and
//   GOAL-013 (criterion fidelity) are the same shape.
//
// ── SINGLE SOURCE OF THE JUDGMENT (⛔ do not re-derive it here) ──────────────────────────────────
// The scope predicate is `inAchievedReverifyScope` from `packages/quay/src/core/goal-store-checks.ts`
// and the records are read through the store's own read API (`createGoalStore` →
// `listWithMalformed` / `activeGoals`). This checker derives NO second copy of "in scope": two
// copies of a load-bearing predicate drift, and the drift is invisible while both read `pass`.
//
// ── THREE STATES, ⛔ never a boolean (hard rule 3b) ──────────────────────────────────────────────
//   exit 0  PASS          — covered: 3/3, every carrier present AND in the reverify scope.
//   exit 1  FAIL          — a carrier is absent, empty, mis-shaped, or OUT OF the reverify scope.
//                           stderr carries `CAUSE=<code>` and names the carrier (AC-193, …).
//   exit 3  NOT-EVALUATED — the goals store could not be read / parsed at all. An unreadable store
//                           must NOT be shaped like "3/3 covered" (the very failure this script's
//                           predecessors had: a criterion whose instrument was dead read as false,
//                           but an instrument that cannot read its input can also read as clean).
//
// ── PRODUCTION CARRIER vs INJECTION SEAM ───────────────────────────────────────────────────────
// The positive judgment reads the PRODUCTION `goals/` directory of the workspace (`--root`, default:
// the repo root discovered by `repoRoot()`). `--goals-dir <dir>` exists ONLY as a negative-control
// injection seam: the tests point it at a fixture store to prove the check can go red (carrier
// deleted / `long-term` removed) and that an unreadable directory exits 3. ⛔ The production reading
// never passes `--goals-dir` (hard rule 4 推论三: a judgment satisfiable only by an injected fixture
// proves "can report", not "did report").
//
// ── SELF-SATISFACTION GUARD ────────────────────────────────────────────────────────────────────
// The carriers are named by ID, and GOAL-007 / AC-188..191 are excluded by construction: this AC's
// own prose cannot satisfy it (2026-09-06 incident: a criterion grepped a bare string its sibling
// implementation task was named after, and went green with zero implementation).
//
// Run:
//   node --no-warnings --experimental-strip-types plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts [--root <dir>] [--json]
//   node --no-warnings --experimental-strip-types plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts --goals-dir <fixture-goals-dir>

import fs from "node:fs";
import path from "node:path";
import { repoRoot } from "./repo-root.ts";
import {
  emitPass,
  emitFail,
  emitNotEvaluated,
  isDirectEntry,
  parseArgs,
  resolveRoot,
} from "./gate-script-base.ts";
import { createGoalStore } from "../../packages/quay/src/core/goal-store.ts";
import { inAchievedReverifyScope } from "../../packages/quay/src/core/goal-store-checks.ts";

// ── the declaration: WHICH three guarantees, and WHICH carrier ACs hold them ────────────────────
//
// The pair {taskId, carrierId} is the DECLARATION (what must be guaranteed long-term, and where it
// lives). Everything else — status, long-term, criterion size, origin, scope — is DERIVED from the
// store on every run. ⛔ This is not a census of carriers (a hand-maintained list is what AC-190's
// checker retired): it is the closed set of three guarantees named by AC-188's own origin, and a
// carrier that is deleted/renamed must turn RED here rather than silently shrink the set.
export const NEEDS: ReadonlyArray<{ taskId: string; carrierId: string }> = [
  { taskId: "gap-fan-in-ff-retry-counter-scope", carrierId: "AC-192" },
  { taskId: "gap-suite-load-sampler-orphan-process", carrierId: "AC-193" },
  { taskId: "gap-direct-to-develop-bypasses-fan-in-gates", carrierId: "AC-194" },
];

/** The self-satisfaction guard: ids whose own text may never be counted as a carrier. */
export const SELF_SATISFYING_IDS: ReadonlySet<string> = new Set([
  "GOAL-007",
  "AC-188",
  "AC-189",
  "AC-190",
  "AC-191",
]);

/** A criterion below this many non-whitespace characters is an empty shell, not a guarantee. */
export const MIN_CRITERION_CHARS = 20;

export interface CarrierRecord {
  id: string;
  kind: string;
  status: string;
  goal: string;
  longTerm: boolean;
  criterion: string;
  origin: string;
  lastEvidenceAt: string | null;
}

export interface NeedReading {
  taskId: string;
  carrierId: string;
  found: boolean;
  status: string | null;
  longTerm: boolean | null;
  lastEvidenceAt: string | null;
  inReverifyScope: boolean;
  ok: boolean;
  /** Stable attribution for the FAIL path (⛔ callers/tests branch on this, never on the message):
   *  `carrier-absent` / `carrier-out-of-reverify-scope` / `carrier-not-a-guarantee`. */
  cause: "carrier-absent" | "carrier-out-of-reverify-scope" | "carrier-not-a-guarantee" | null;
  problems: string[];
}

export interface CoverageReading {
  needs: NeedReading[];
  covered: number;
  total: number;
  failing: boolean;
}

/** Project a store row into the fields this judgment reads. `evidence.at` is the store's own
 *  ledger-derived "last time this record was read" (`toViewModel` annotates it from
 *  `.quay/gate-events.jsonl`); on a workspace with no ledger it is null, which is printed as
 *  `(none)` rather than omitted — "never read" and "read at …" must stay distinguishable. */
export function toCarrierRecord(row: Record<string, unknown>): CarrierRecord {
  const evidence = row.evidence;
  const at =
    evidence && typeof evidence === "object" && typeof (evidence as { at?: unknown }).at === "string"
      ? String((evidence as { at: string }).at)
      : null;
  return {
    id: String(row.id ?? ""),
    kind: String(row.kind ?? ""),
    status: String(row.status ?? ""),
    goal: String(row.goal ?? ""),
    longTerm: row.longTerm === true,
    criterion: typeof row.criterion === "string" ? row.criterion : "",
    origin: typeof row.origin === "string" ? row.origin : "",
    lastEvidenceAt: at,
  };
}

/** The PURE judgment — records + the active-GOAL set in, an enumerated reading out. Exported so the
 *  negative controls exercise THIS body (not a private code path). */
export function judgeCoverage(
  records: readonly CarrierRecord[],
  activeGoalIds: ReadonlySet<string>,
): CoverageReading {
  const byId = new Map(records.map((r) => [r.id, r]));
  const needs: NeedReading[] = NEEDS.map(({ taskId, carrierId }) => {
    const carrier = byId.get(carrierId) ?? null;
    const problems: string[] = [];
    if (!carrier) {
      problems.push(`${carrierId} is absent from the store (expected host of ${taskId})`);
      return {
        taskId,
        carrierId,
        found: false,
        status: null,
        longTerm: null,
        lastEvidenceAt: null,
        inReverifyScope: false,
        ok: false,
        cause: "carrier-absent",
        problems,
      };
    }
    if (SELF_SATISFYING_IDS.has(carrierId)) {
      problems.push(`${carrierId} is a self-satisfying id — its own text cannot count as the guarantee`);
    }
    if (carrier.kind !== "criterion") {
      problems.push(`${carrierId} kind=${JSON.stringify(carrier.kind)} ≠ "criterion"`);
    }
    if (!["active", "achieved"].includes(carrier.status)) {
      problems.push(`${carrierId} status=${JSON.stringify(carrier.status)} is neither active nor achieved`);
    }
    if (carrier.criterion.replace(/\s+/g, "").length < MIN_CRITERION_CHARS) {
      problems.push(
        `${carrierId} criterion is empty or under ${MIN_CRITERION_CHARS} non-whitespace chars — an empty shell is not a guarantee`,
      );
    }
    if (!carrier.origin.includes(taskId)) {
      problems.push(`${carrierId} origin does not name its source task ${taskId}`);
    }
    // ⛔ THE DEEP HALF (AC1s of this task): the carrier must be in the REVERIFY SCOPE. Its status
    // reading `achieved` is not enough — an achieved AC outside the scope is never re-evaluated.
    const inScope = inAchievedReverifyScope({ goal: carrier.goal, longTerm: carrier.longTerm }, activeGoalIds);
    if (!inScope) {
      problems.push(
        `${carrierId} is OUT of the achieved-reverify scope — goal=${carrier.goal || "(none)"} is ` +
          `${activeGoalIds.has(carrier.goal) ? "active" : "not active"} and long-term=${carrier.longTerm} ` +
          `(the driver will never re-evaluate it; declare long-term: true or keep its GOAL active)`,
      );
    }
    return {
      taskId,
      carrierId,
      found: true,
      status: carrier.status,
      longTerm: carrier.longTerm,
      lastEvidenceAt: carrier.lastEvidenceAt,
      inReverifyScope: inScope,
      ok: problems.length === 0,
      cause:
        problems.length === 0
          ? null
          : inScope
            ? "carrier-not-a-guarantee"
            : "carrier-out-of-reverify-scope",
      problems,
    };
  });
  const covered = needs.filter((n) => n.ok).length;
  return { needs, covered, total: needs.length, failing: covered !== needs.length };
}

function formatNeed(n: NeedReading): string {
  const lt = n.longTerm === null ? "unknown" : String(n.longTerm);
  return (
    `  ${n.carrierId}  task=${n.taskId}  status=${n.status ?? "(absent)"}  long-term=${lt}` +
    `  last-evidence=${n.lastEvidenceAt ?? "(none)"}  in-reverify-scope=${n.inReverifyScope}`
  );
}

function main(argv: string[]): number {
  const parsed = parseArgs(argv, {
    minArgs: 0,
    usage:
      "long-term-guarantee-goal-store-coverage-check.ts [--root <dir>] [--goals-dir <dir>] [--json]",
    flags: {
      root: { type: "string" },
      "goals-dir": { type: "string" },
      json: { type: "boolean" },
    },
  });
  const json = parsed.flags.json === true;
  if (typeof parsed.flags.root === "boolean" || typeof parsed.flags["goals-dir"] === "boolean") {
    console.error("long-term-guarantee-goal-store-coverage-check: --root / --goals-dir require a value");
    return 2;
  }
  const rootFlag = parsed.flags.root as string | undefined;
  const goalsDirFlag = parsed.flags["goals-dir"] as string | undefined;

  let root: string;
  try {
    root = resolveRoot(rootFlag, repoRoot());
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return emitNotEvaluated(`repo root unresolvable: ${msg}`, undefined, { json });
  }
  const goalsDir = goalsDirFlag
    ? path.resolve(goalsDirFlag)
    : path.join(root, "goals");

  // ── production-carrier read (or the injected negative-control fixture) ───────────────────────
  let records: CarrierRecord[];
  let activeGoalIds: Set<string>;
  let malformed: Array<{ file: string; error: string }>;
  try {
    const stat = fs.statSync(goalsDir);
    if (!stat.isDirectory()) throw new Error(`${goalsDir} is not a directory`);
    fs.readdirSync(goalsDir); // readability probe: EACCES/ENOTDIR must be NOT-EVALUATED, not "empty"
    const store = createGoalStore(goalsDir);
    // ⛔ EVALUATED (the default): the per-carrier "last evidence at" reading is ledger-derived, and
    // AC-188's own criterion long predates this checker's existence — printing a frozen 2026-10-21
    // timestamp is the whole reason the out-of-scope defect was invisible. The scan is cheap
    // (measured 117 ms over 326 records in this workspace).
    const read = store.listWithMalformed();
    malformed = read.malformed;
    records = read.items.map((r) => toCarrierRecord(r as unknown as Record<string, unknown>));
    activeGoalIds = new Set(store.activeGoals().map((g) => String(g.id)));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return emitNotEvaluated(
      `goals store at ${goalsDir} is unreadable — coverage cannot be established (⛔ not "clean"): ${msg}`,
      undefined,
      { json },
    );
  }
  if (malformed.length > 0) {
    // A record that could not be parsed might BE one of the carriers — "could not read" must not
    // come back shaped like "covered" (hard rule 3b).
    return emitNotEvaluated(
      `goals store at ${goalsDir} has ${malformed.length} unparseable record(s) — coverage cannot be established`,
      { malformed: malformed.slice(0, 10) },
      { json },
    );
  }

  const reading = judgeCoverage(records, activeGoalIds);
  const lines = reading.needs.map(formatNeed);
  if (!json) for (const line of lines) console.log(line);

  const detail = {
    covered: reading.covered,
    total: reading.total,
    needs: reading.needs.map((n) => ({
      taskId: n.taskId,
      carrierId: n.carrierId,
      found: n.found,
      status: n.status,
      longTerm: n.longTerm,
      lastEvidenceAt: n.lastEvidenceAt,
      inReverifyScope: n.inReverifyScope,
      ok: n.ok,
      cause: n.cause,
      problems: n.problems,
    })),
    goalsDir,
  };

  if (reading.failing) {
    const failing = reading.needs.filter((n) => !n.ok);
    const ids = failing.map((n) => n.carrierId);
    // ⛔ stderr carries the STABLE cause (⛔ never folded into the human message a caller would have
    // to parse): one line per failing carrier, each naming the carrier.
    for (const n of failing) {
      console.error(`CAUSE=${n.cause} — ${n.carrierId}: ${n.problems.join(" | ")}`);
    }
    return emitFail(
      `covered: ${reading.covered}/${reading.total} — long-term guarantee carrier(s) ${ids.join(", ")} do not satisfy the goal-store coverage judgment`,
      detail,
      { json },
    );
  }
  return emitPass(`covered: ${reading.covered}/${reading.total}`, detail, { json });
}

if (isDirectEntry(import.meta, undefined, "long-term-guarantee-goal-store-coverage-check")) {
  process.exit(main(process.argv));
}

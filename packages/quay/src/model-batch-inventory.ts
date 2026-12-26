// model-batch-inventory.ts — the READ-ONLY projection of the two model-batch planes of a workspace
// (task gap-model-batch-inventory, GOAL-923 S3).
//
// ── WHAT GAP THIS CLOSES (why the file exists) ───────────────────────────────────────────────
// `quay driver status --all` lists the six resident driver KINDS; `quay semantic warmup status` and
// the report run manifest are two OTHER control planes, so before this module the question
// 「which model batches is this workspace running right now?」 had no single place to answer it —
// an operator had to know that `.quay/semantic-cache/warmup/<runId>/run.json` and
// `.quay/reports/runs/<runId>/run.json` exist at all, and had to spell a runId for each.
//
// This module answers it as a PROJECTION, not as a new mechanism:
//   · ⛔ no new driver kind, ⛔ no supervisor, ⛔ no scheduling decision — it only READS;
//   · every number below comes from the OWNING module's reader (semantic-warmup-carriers.ts for the
//     warmup carriers, report-run-store.ts for the report carriers), ⛔ never a second `JSON.parse`
//     of the same file (硬规则 5b: a copy of the carrier's shape is how the two drift apart);
//   · it writes NOTHING — no `.quay/` byte changes, so `driver status --all` stays read-only.
//
// ── WHY IT LIVES AT `src/` ROOT AND NOT IN `core/` ───────────────────────────────────────────
// The task's Plan sketched `core/model-batch-inventory.ts`. A module that reads BOTH families cannot
// sit in `core/`: `report/` already imports `core/` (`report-service.ts` → semantic-warmup-carriers,
// profile-roles), so `core/ → report/` would close a directory cycle that the L_D instrument
// (archguard directoryCycleCount) exists to catch. At `src/` root it is an assembly layer ABOVE both
// families — the same altitude `observation.ts` occupies for the workspace's own observation
// sources — and it adds no edge back into either (nothing under `report/` imports `src/` root).
//
// ── THE FIVE STATES ARE A VERDICT, THE CARRIER'S WORD IS A READING (硬规则 3/3b) ──────────────
// `state` is the five-value verdict this task pins: `absent` | `not-evaluated` | `active` |
// `completed` | `failed`. `carrierState` is the owning carrier's OWN word, verbatim
// (semantic: running|paused|completed|failed|cancelled — report: queued|running|succeeded|failed|
// cancelled). ⛔ The two are never folded into one field: a verdict that silently replaced the
// carrier's word would make `paused`, `queued` and `cancelled` unreadable, and an unrecognised word
// would read as a healthy state instead of as 「could not judge」.
//
//   · `absent`        = the family's carrier does not exist at all (a READING: we looked, nothing is
//                       there). `evaluated` stays TRUE — absence is measured, not missing.
//   · `not-evaluated` = a carrier IS there but could not be interpreted (unreadable JSON, wrong
//                       schema, an unknown state word). `evaluated:false` + named `reasons`.
//   · `active`        = present and NOT terminal (running / paused / queued). ⛔ 「not terminal」 is
//                       not 「someone is working」: that is the independent `alive` field, so a
//                       crashed-but-still-`running` head reads `active` + `alive:false` + a reason,
//                       never as a healthy drain.
//   · `completed`     = the carrier's own terminal success word.
//   · `failed`        = terminal WITHOUT success (failed | cancelled); `carrierState` keeps which.
//                       `cancelled` maps here because the five-state vocabulary has no sixth value —
//                       the loss is named in `reasons`, never silent.
//
// ⛔ 空值不得与 idle 同形: a family with nothing running reports `state:"absent"`, never `{}`, never
// `null`, never `active`. And a field this module could not read is `null` WITH a reason — it is
// never back-filled with 0/false (that is the shape 「read and found zero」 has).

import path from "node:path";
import {
  SEMANTIC_WARMUP_DIR_REL,
  foldWarmupJournal,
  listWarmupRunIds,
  readWarmupRun,
  readWarmupSnapshot,
  warmupRunFile,
  type WarmupRunDocument,
} from "./core/semantic-warmup-carriers.ts";
import { executorAlive } from "./report/run-store/run-recovery.ts";
import { listRunIds, readRun } from "./report/run-store/run-manifest.ts";
import { readLatest } from "./report/run-store/latest-pointer.ts";
import { runFilePath } from "./report/run-store/layout.ts";
import { RUN_STEPS, type RunManifest } from "./report/run-store/types.ts";
// The report layout is declared ONCE (`report/run-store/layout.ts`, the layout's single writer) and
// re-exported by the snapshot module every reader already imports — ⛔ not re-typed as
// `.quay/reports/runs` here (硬规则 5b).
import { REPORT_LAYOUT } from "./report/report-snapshot.ts";
import { pidAlive } from "./kernel/pid-alive.ts";

export const MODEL_BATCH_INVENTORY_SCHEMA = "quay-model-batch-inventory/v1";

/** The five-state verdict (see the header for what each value means and what it is NOT). */
export type ModelBatchState = "absent" | "not-evaluated" | "active" | "completed" | "failed";

/** One family's reading (the newest run of that family). Both families share this shape so the CLI
 *  and any machine reader have ONE vocabulary for 「what is a model batch doing?」. */
export interface ModelBatchRow {
  /** Which control plane this row projects. */
  family: "semantic" | "report";
  /** The five-state verdict. */
  state: ModelBatchState;
  /** true ⇔ `state` is a reading of a carrier (absent INCLUDED). false ⇔ the carrier was present but
   *  could not be interpreted, so `state` is `not-evaluated` and `reasons` says why (硬规则 3b). */
  evaluated: boolean;
  /** The owning carrier's own state word, verbatim — ⛔ never rewritten into the verdict. */
  carrierState: string | null;
  /** The run this row describes = the newest run of the family (the same one the family's own
   *  `status` command reports when it is given no run id). */
  runId: string | null;
  /** The newest run of the family that reached TERMINAL SUCCESS — semantic: `state === "completed"`;
   *  report: the run `latest.json` names (that pointer only ever names a succeeded report). null ⇔
   *  none has succeeded yet; ⛔ not 「absent」, which is a different fact. */
  latestRunId: string | null;
  /** WHAT these calls are (`report-map-reduce` / the extraction job) — from the call ledger's own
   *  provenance record, else the run head's declaration. null ⇔ nothing recorded it (named in
   *  `reasons`, ⛔ never back-filled with a plausible default). */
  job: string | null;
  /** WHO the calls were launched as (the profile role in the argv that really ran). */
  role: string | null;
  /** The `--model` value those calls ran with; null ⇔ no flag was emitted. */
  model: string | null;
  /** Work done / work selected (semantic: completed targets / frozen targets; report: completed
   *  phases / RUN_STEPS). null ⇔ no coverage reading was obtainable (a reason says which half). */
  completed: number | null;
  total: number | null;
  /** The pid the carrier records as the run's executor (⛔ not re-derived from an mtime). */
  pid: number | null;
  /** Is that pid a live process? null ⇔ the carrier records no pid at all. */
  alive: boolean | null;
  /** The carrier file this row read (or, for `absent`, the file it looked for). */
  carrier: string;
  /** Every place the reading above is `null`/`not-evaluated` because something could not be
   *  measured — NAMED. An empty array ⇔ nothing was missing. */
  reasons: string[];
}

export interface ModelBatchInventory {
  schema: typeof MODEL_BATCH_INVENTORY_SCHEMA;
  root: string;
  semantic: ModelBatchRow;
  report: ModelBatchRow;
}

/** One shared constructor so every row carries every field (⛔ no per-call-site omission: an
 *  omitted key and a null reading would then be the same shape to a JSON reader). */
function row(family: ModelBatchRow["family"], input: Partial<Omit<ModelBatchRow, "family">> & { carrier: string }): ModelBatchRow {
  return {
    family,
    state: input.state ?? "not-evaluated",
    evaluated: input.evaluated ?? false,
    carrierState: input.carrierState ?? null,
    runId: input.runId ?? null,
    latestRunId: input.latestRunId ?? null,
    job: input.job ?? null,
    role: input.role ?? null,
    model: input.model ?? null,
    completed: input.completed ?? null,
    total: input.total ?? null,
    pid: input.pid ?? null,
    alive: input.alive ?? null,
    carrier: input.carrier,
    reasons: input.reasons ?? [],
  };
}

// ── the semantic warmup plane (`.quay/semantic-cache/warmup/<runId>/`) ───────────────────────
const SEMANTIC_STATE: Record<WarmupRunDocument["state"], ModelBatchState> = {
  running: "active",
  // `paused` is NOT 「working」, but it is also not terminal: the five-state verdict can only say
  // 「not terminal」, and the reason below names the pause so 「paused」 never reads as 「draining」.
  paused: "active",
  completed: "completed",
  failed: "failed",
  // Terminal without success — see the header for why this maps to `failed` and keeps the word.
  cancelled: "failed",
};

/** The newest warmup run by its head's `createdAt` (name order is only the tie-break: the ids are
 *  `wsw-<epochMs>-<rand>`, so name order is time order only while the epoch width is stable — a
 *  reading that depends on a string's LENGTH is not a reading of time). */
function newestWarmupRunId(root: string, ids: string[]): string {
  let best = ids[ids.length - 1];
  let bestAt: string | null = null;
  for (const id of ids) {
    const read = readWarmupRun(root, id);
    const at = read.run?.createdAt ?? null;
    if (at === null) continue;
    if (bestAt === null || at > bestAt) {
      best = id;
      bestAt = at;
    }
  }
  return best;
}

/** The newest run of the family that reached terminal success (scanned newest-first, stopping at the
 *  first hit). null ⇔ none did — a real reading, not 「not read」. */
function newestCompletedWarmupRunId(root: string, newestFirst: string[]): string | null {
  for (const id of newestFirst) {
    const read = readWarmupRun(root, id);
    if (read.run?.state === "completed") return id;
  }
  return null;
}

function readSemanticBatch(root: string): ModelBatchRow {
  const dir = path.join(root, SEMANTIC_WARMUP_DIR_REL);
  const ids = listWarmupRunIds(root);
  if (ids.length === 0) {
    return row("semantic", {
      state: "absent",
      evaluated: true,
      carrier: dir,
      reasons: [`no warmup run carrier under ${dir} — no semantic batch has been frozen in this workspace`],
    });
  }
  const runId = newestWarmupRunId(root, ids);
  const read = readWarmupRun(root, runId);
  const carrier = warmupRunFile(root, runId);
  if (!read.run) {
    return row("semantic", {
      state: "not-evaluated",
      runId,
      carrier,
      reasons: [`${carrier} is present but not a readable run document: ${read.error ?? "unknown error"}`],
    });
  }
  const run = read.run;
  const reasons: string[] = [];
  const verdict = SEMANTIC_STATE[run.state];
  if (verdict === undefined) {
    return row("semantic", {
      state: "not-evaluated",
      runId,
      carrier,
      carrierState: String(run.state),
      reasons: [`the run head declares state '${String(run.state)}', which this reader does not know`],
    });
  }
  if (run.state === "paused") reasons.push("the run is paused — no batch is draining until it is resumed");
  if (run.state === "cancelled") reasons.push("the run was cancelled (terminal without success — ⛔ not a failure of the work itself)");

  // The coverage pair comes from the SAME two readers `semantic warmup status` uses (the frozen
  // snapshot's order = the selected set, the journal fold = what completed) — ⛔ no re-derivation.
  const snapshot = readWarmupSnapshot(root, runId);
  const fold = foldWarmupJournal(root, runId);
  let completed: number | null = null;
  let total: number | null = null;
  if (snapshot.snapshot) {
    total = snapshot.snapshot.order.length;
    completed = fold.completed.size;
  } else {
    reasons.push(`the frozen snapshot is not readable at ${path.join(dir, runId, "snapshot.json")} (${snapshot.error ?? "absent"}) — coverage is NOT measured`);
  }

  // WHAT the calls ran as: the head's frozen declaration, else the ledger's last `batch` record —
  // the same fallback `semantic warmup status` reports, so the two surfaces cannot disagree.
  const provenance = run.provenance ?? fold.provenance;
  if (provenance === null) reasons.push("no call recorded its JOB/ROLE provenance (nothing has been called yet)");

  const pid = run.runner.pid;
  let alive: boolean | null = null;
  if (pid === null) {
    reasons.push("the run head records no runner pid");
  } else {
    alive = pidAlive(pid);
    if (verdict === "active" && !alive) {
      reasons.push(`the run is not terminal but its recorded runner pid ${pid} is not alive (interrupted drain)`);
    }
  }

  return row("semantic", {
    state: verdict,
    evaluated: true,
    carrierState: run.state,
    runId,
    latestRunId: newestCompletedWarmupRunId(root, [...ids].reverse()),
    job: provenance?.job ?? null,
    role: provenance?.role ?? null,
    model: provenance?.declaredModel ?? null,
    completed,
    total,
    pid,
    alive,
    carrier,
    reasons,
  });
}

// ── the report plane (`.quay/reports/runs/<runId>/`, published through `latest.json`) ────────
const REPORT_STATE: Record<RunManifest["phase"], ModelBatchState> = {
  // `queued` is present-and-not-terminal: the run head exists and will be executed. ⛔ not `absent`
  // (there IS a batch here) and ⛔ not `completed`.
  queued: "active",
  running: "active",
  succeeded: "completed",
  failed: "failed",
  cancelled: "failed",
};

function readReportBatch(root: string): ModelBatchRow {
  const runsDir = path.join(root, REPORT_LAYOUT.runsDir);
  const ids = listRunIds(root); // newest-first by the manifest's own createdAt (the reader's order)
  const latest = readLatest(root);
  if (ids.length === 0) {
    const reasons = [`no report run carrier under ${runsDir} — no report batch has been started in this workspace`];
    if (latest.state !== "ok") reasons.push(`the published-report pointer is ${latest.state}${latest.reason ? ` (${latest.reason})` : ""}`);
    return row("report", { state: "absent", evaluated: true, carrier: runsDir, reasons });
  }
  const runId = ids[0];
  const read = readRun(root, runId);
  const carrier = runFilePath(root, runId);
  if (!read.run) {
    return row("report", {
      state: "not-evaluated",
      runId,
      carrier,
      reasons: [`${carrier} is present but not a readable run manifest (${read.reason ?? "unknown error"})`],
    });
  }
  const run = read.run;
  const reasons: string[] = [];
  const verdict = REPORT_STATE[run.phase];
  if (verdict === undefined) {
    return row("report", {
      state: "not-evaluated",
      runId,
      carrier,
      carrierState: String(run.phase),
      reasons: [`the run manifest declares phase '${String(run.phase)}', which this reader does not know`],
    });
  }
  if (run.phase === "cancelled") reasons.push("the run was cancelled (terminal without success — ⛔ not a failure of the work itself)");

  // Completed / total = distinct completed phases of the report pipeline. The manifest's own ledger
  // decides which phases completed (a `started` record is PENDING, never counted) and RUN_STEPS is
  // the pipeline's one definition of the total.
  const completedNames = new Set(run.phases.filter((p) => p.status !== "started").map((p) => p.phase));
  const completed = RUN_STEPS.filter((step) => completedNames.has(step)).length;
  const total = RUN_STEPS.length;

  // JOB/ROLE/MODEL from the call ledger — the record written from the argv that REALLY ran (GOAL-923
  // S2), ⛔ not the plan's declaration: a plan may say `model` and execute zero calls.
  let last: RunManifest["modelCalls"][number] | null = null;
  for (const call of run.modelCalls) {
    if (typeof call.job === "string" || typeof call.role === "string" || typeof call.declaredModel === "string") last = call;
  }
  if (run.synthesis.source === "deterministic") {
    reasons.push("this run synthesises deterministically — it makes no model calls (job/role/model are not applicable)");
  } else if (last === null) {
    reasons.push("the manifest's call ledger carries no JOB/ROLE record yet (no attempt has completed)");
  }

  // Liveness through the report store's OWN probe: the executor pid must name THIS run in its
  // cmdline, so a recycled pid is not read as the executor (⛔ a second `kill -0` here).
  const liveness = executorAlive(run.executorPid, runId);
  const pid = run.executorPid;
  let alive: boolean | null = null;
  if (pid === null) {
    // A terminal run legitimately records no executor; on a NON-terminal one that is a reading.
    if (verdict === "active") reasons.push(`the run is not terminal but the manifest records no executor pid (${liveness.reason ?? "none"})`);
  } else {
    alive = liveness.alive;
    if (verdict === "active" && !liveness.alive) {
      reasons.push(`the run is not terminal but its recorded executor pid ${pid} is not executing it (${liveness.reason ?? "gone"})`);
    }
  }

  if (latest.state !== "ok") reasons.push(`the published-report pointer is ${latest.state}${latest.reason ? ` (${latest.reason})` : ""}`);

  return row("report", {
    state: verdict,
    evaluated: true,
    carrierState: run.phase,
    runId,
    latestRunId: latest.pointer?.runId ?? null,
    job: last?.job ?? null,
    role: last?.role ?? null,
    model: last?.declaredModel ?? null,
    completed,
    total,
    pid,
    alive,
    carrier,
    reasons,
  });
}

/** Read BOTH model-batch planes of `root`. Pure read: ⛔ writes nothing, ⛔ spawns nothing, and it
 *  never throws — a family that cannot be read reports `not-evaluated` with the thrown reason named,
 *  because an exception out of a status projection would make "the reader broke" and "the batch
 *  failed" the same shape to the caller. */
export function readModelBatchInventory(root: string): ModelBatchInventory {
  const guarded = (family: ModelBatchRow["family"], fn: () => ModelBatchRow, carrier: string): ModelBatchRow => {
    try {
      return fn();
    } catch (e) {
      return row(family, {
        state: "not-evaluated",
        carrier,
        reasons: [`the ${family} inventory reader threw: ${(e as Error)?.message ?? String(e)}`],
      });
    }
  };
  return {
    schema: MODEL_BATCH_INVENTORY_SCHEMA,
    root,
    semantic: guarded("semantic", () => readSemanticBatch(root), path.join(root, SEMANTIC_WARMUP_DIR_REL)),
    report: guarded("report", () => readReportBatch(root), path.join(root, REPORT_LAYOUT.runsDir)),
  };
}

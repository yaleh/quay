// coldstart-warmup-carrier.ts — the RE-RUNNABLE producer of the GOAL-920 cold-start carrier
// (`.quay/report-goal-920-coldstart.json`), the artifact AC-994 evaluates every round
// (task gap-meta-coldstart-warmup-carrier).
//
// ── THE GAP THIS CLOSES ────────────────────────────────────────────────────────────────────────
// AC-994 reads `.quay/report-goal-920-coldstart.json`. Before this file NOTHING in the repo wrote
// that path: grep found it only in the goal record and one task body, while every S5 mechanism it
// describes (multi-workspace semantic warmup, the host-level slot coordinator, resumable journals,
// the warmup-run report preview, the Claude map/reduce report) had already LANDED. The carrier was
// missing because nobody ran the landed mechanisms together and recorded what they read — not
// because a capability was missing. So this file is an ORCHESTRATOR + PROJECTION, not a second
// implementation: every reading below is produced by the production modules, and the carrier states
// where each one came from.
//
// ── THE PROTOCOL (one invocation, four arms) ───────────────────────────────────────────────────
//   SCALE arms        for each declared concurrency C ∈ [4, 8, 16]: a FRESH pair of fixture
//                     workspaces is drained by the REAL coordinator + REAL drain + REAL journal,
//                     with a batch size of 10 and the host-wide / per-workspace caps set to C.
//                     The call answers are supplied by a deterministic CONTROLLED drain
//                     (`controlledDrainCallFn`, zero model calls) — the quantity these arms measure
//                     is the SCHEDULER + drain (peak in-flight, admissions, per-workspace
//                     progress, journal coverage), none of which is a model property. Each arm
//                     records its own `callSource`; ⛔ the carrier never claims a launcher ran here.
//   PRODUCTION arm    ONE coordinated run with the REAL Claude extraction launcher (the same
//                     `makeWarmupDrainCallFn` the production coordinator uses) over a small pair of
//                     fixture workspaces. It is INTERRUPTED after a bounded call budget and then
//                     RESUMED from the journals, which is the restart evidence; while it is
//                     incomplete a provisional report preview is built (partial access), and after
//                     it completes a FORMAL report run executes the production Claude map/reduce and
//                     moves `latest`.
//                     ⚠ AC-1020: when the caller supplies REAL project roots (`--workspace`, or the
//                     routine's declared `loop.coldstart_carrier.workspaces:`), they REPLACE the
//                     fixture pair — but only after EACH root verifies (`verifyRealWorkspaceRoot`:
//                     own config / store inside the root / material present / not this carrier's
//                     scratch / really readable through the Provider ABI). One refusal refuses the
//                     whole set; the arm then falls back to fixtures and every refusal is NAMED in
//                     `warmup.reasons`. `kind` and the five-field `evidence` are read from that
//                     same verification, ⛔ never derived from the argument count.
//   PARTIAL-ACCESS    the preview built while the production run is incomplete must be readable,
//                     `complete:false`, and must NOT move the formal `latest` pointer.
//   REPORT            the formal run's `modelSynthesis.modelCalls > 0` is the discriminator between
//                     "the production host answered" and "a seam answered" (report-service only
//                     increments that counter from production host records), so
//                     `actualClaudeMapReduce` cannot be true on a replayed run.
//
// ── THE SCHEDULING PROJECTION (`scheduling`, AC-1005) ───────────────────────────────────────
// AC-1005 reads `scheduling.workspaces[]` and re-opens EACH workspace's OWN mechanism carriers
// (`.quay/semantic-cache/warmup/<warmupRunId>/{run.json,snapshot.json,journal.jsonl}`) to recompute
// three scheduler readings and compare them field by field:
//   drain           rounds / idleRounds / eligible / completed / state / terminalReason
//   recentFirst     orderLength / inversions (frozen order vs `taskUpdatedAt DESC, identity ASC`,
//                   compared POSITION BY POSITION, -1 when the lengths differ) / distinctUpdatedAt
//   antiStarvation  targets / attempted / unattempted / maxFirstAttemptRound (the round each
//                   identity was FIRST attempted in, from the journal's `attempt-start.at`) /
//                   lastOrderAttempted / deferredTotal
// ⛔ This is NOT a second drain and NOT a second implementation: every number is read back from the
// mechanism files the criterion itself opens, so 「declared」 and 「recomputed」 are the same reading
// taken twice. The projection is DERIVED (two different fixture sizes give two different
// `drain.rounds`), never a constant, and it is not a small sample of the run: `attempted` is counted
// per identity, not from a count field.
//
// WHICH coordination it projects: the LOWEST-concurrency scale arm, because AC-1005 requires every
// listed workspace to have `drain.rounds >= 2` and a higher-concurrency arm legitimately drains the
// same frozen set in ONE round (c=16 × batch 10 = the whole 160-section fixture). That is an
// explainable choice, ⛔ not a filter fitted after seeing a red: no arm that fails the property is
// padded into the list, and when the arm is absent (`--no-scale-runs`) or fewer than two of its
// workspaces can be projected, `scheduling.reasons` NAMES why and `evaluated` goes false — the
// criterion then reads NOT-EVALUATED (3), which is honest, ⛔ never a pass.
//
// ── THE ISOLATION + PREVIEW PROJECTIONS (`isolation` / `preview`, AC-1008) ───────────────────
// AC-1008 reads TWO more blocks, each projected from a carrier that already exists:
//
//   isolation  ONE HOST-LEVEL coordinator run (`<hostRoot>/.quay/semantic-cache/warmup-projects/
//              <runId>/run.json`) over three fixture workspaces, two of which drain normally and one
//              whose extraction launcher fails every call. The coordinator records the failure on
//              that workspace ONLY (`state` + a named `reason`) — the projection copies the row
//              verbatim and the criterion reconciles it field by field. ⛔ `broken` is DERIVED
//              (`state !== "completed"` AND a named reason); nothing here writes a failure into the
//              run. `leakedCarriers` is a SCAN over the carrier files that really exist (symlinks
//              followed), never a literal 0 — a value that cannot fail is not a measurement.
//              ⛔ The isolation arm gets its OWN runId: a failed row inside the scale/production run
//              would move AC-994's and AC-1005's readings, which are other criteria's business.
//
//   preview    A healthy workspace's own `quay-report-preview/v1` revision
//              (`<ws>/.quay/reports/previews/<revisionId>.json`), BUILT through the production path
//              (`buildReportPreview`, which by construction never touches `latest.json`) and read
//              back through `latestPreview`. ⛔ `partialAccess.preview` is not a substitute: it has
//              no `warmupSnapshotId`, no seven-key coverage partition and no `formalPublication`.
//              `workspaceScope` is REQUIRED (the criterion locates the owner root through it) and the
//              producer NAMES its absence rather than trusting the criterion's silent skip.
//
// ── THE FOUR-STATE DISCIPLINE (硬规则 3b) ─────────────────────────────────────────────────────
//   · `evaluated:true` + every reading true  → the criteria can pass.
//   · `evaluated:false` + `reason` naming each false reading → the carrier is WRITTEN (the reading
//     is real, it just does not hold) and the criteria exit 1. A false boolean is never silent.
//   · NOT-EVALUATED → the protocol could not run (a launcher/fixture/store failure). ⛔ The carrier
//     is NOT written: a broken run must never overwrite the last honest reading with a red one.
//   · `producerSha` — `git hash-object` of THIS file, recorded at write time. The criterion re-hashes
//     the file on disk, so a carrier produced by a different producer version reads as STALE
//     («re-test»), never as a pass.
//
// ── WHAT IT DOES NOT DO ───────────────────────────────────────────────────────────────────────
// ⛔ No task-store write, no status flip, no fan-in / gate involvement. The fixture workspaces live
// under `<workDir>/<arm>/ws-*` (default `<root>/.quay/coldstart/`). `--read` writes nothing at all.
// 🔴 BOTH written paths must be GITIGNORED runtime artifacts, or a real run dirties the checkout and
// fan-in's clean-tree `ff` refuses every task after it: the carrier (`.quay/report-goal-920-coldstart.json`)
// and the fixture tree (`.quay/coldstart/`, measured 1,344 files / 8.1 MB for one full protocol run,
// 2026-12-19). This repo has NO `.quay/` catch-all, so the two rules are declared per-carrier in the
// root `.gitignore` — that file is the ONE source of truth for them (⛔ not a list copied here);
// `plugin/test/coldstart-warmup-carrier.test.mjs` arm G pins the binding mechanically.
//
// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
//   node --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --run \
//        [--root <workspace>] [--out <path>] [--work-dir <dir>] \
//        [--workspace <root> ...]                      (production arm roots; default = fixtures)
//        [--batch-size 10] [--concurrency 4,8,16] \
//        [--scale-sections 160] [--production-sections 24] [--interval-minutes <N>] \
//        [--isolation-sections <N>] [--isolation-concurrency <N>] \
//        [--no-scale-runs] [--no-production-run] [--no-isolation-run] [--json]
//   node --experimental-strip-types plugin/scripts/coldstart-warmup-carrier.ts --read [--root <dir>] [--json]
//
// Exit: 0 = carrier written and every reading holds; 1 = carrier written with FALSE readings (each
// named); 2 = usage error; 3 = not evaluated (no carrier / no producer identity / protocol aborted
// before a complete reading — nothing written).

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

import {
  createProjectsRun,
  canonicalizeProjectsManifest,
  projectsRunFile,
  readProjectsManifest,
  readProjectsRun,
  readWarmupRun,
  readWarmupSnapshot,
  foldWarmupJournal,
  warmupJournalFile,
  warmupStatus,
  type WarmupCallFn,
} from "../../packages/quay/src/cli/semantic-warmup.ts";
import {
  buildReportPreview,
  prepareReportRun,
  executeReportRun,
  resolveExtractionNamespace,
} from "../../packages/quay/src/report/report-service.ts";
import { latestPreview, readLatest, readReport, type CarrierState } from "../../packages/quay/src/report/report-run-store.ts";
import { readFrozenSnapshot } from "../../packages/quay/src/report/report-snapshot.ts";
import { verifyClaims, type ModelCall } from "../../packages/quay/src/report/report-map-reduce.ts";
import { DEFAULT_MODEL_LIMITS, REPORT_MODEL_ROLE } from "../../packages/quay/src/report/report-model-call.ts";
import type { SynthesisPlan } from "../../packages/quay/src/report/report-run-store.ts";
import { EXTRACTION_PAYLOAD_VERSION } from "../../packages/quay/src/semantic/task-semantic-service.ts";
import type { TaskLike } from "../../packages/quay/src/semantic/semantic-fingerprint.ts";
import { runWarmupCoordinator } from "./semantic-warmup-coordinator.ts";
import { makeWarmupDrainCallFn } from "./task-semantic-routine.ts";
import { isDirectEntrySafe } from "./gate-script-base.ts";

// ── names, carriers, defaults ────────────────────────────────────────────────────────────────
export const COLDSTART_CARRIER_SCHEMA = "quay-report-goal-920-coldstart/v1";
export const COLDSTART_CARRIER_GOAL = "GOAL-920";
/** The carrier path AC-994 reads, relative to the workspace root. ONE definition. */
export const COLDSTART_CARRIER_FILE = path.join(".quay", "report-goal-920-coldstart.json");
/** The producer, repo-relative — the identity `producerBinding.producerSha` is the hash OF. */
export const COLDSTART_PRODUCER_REL = "plugin/scripts/coldstart-warmup-carrier.ts";
/** The producer's stable handle (the name a probe spec / routine declaration would name). */
export const COLDSTART_PRODUCER_NAME = "coldstart-warmup-carrier";
/** The benchmark's fixed batch size (AC-994's `benchmark.batchSize`). */
export const COLDSTART_BATCH_SIZE = 10;
/** The concurrency settings the carrier must record having tested. */
export const COLDSTART_CONCURRENCIES: readonly number[] = [4, 8, 16];
/** Minimum non-whitespace chars a fixture section carries (the extraction floor is 40). */
const FIXTURE_SECTION_CHARS = 80;
/** The roles a generated fixture carries — all four artifact slots of a `plan`-shape task. */
const FIXTURE_SECTIONS = [
  ["Proposal", "proposal"],
  ["Plan", "plan"],
  ["Acceptance Criteria", "ac"],
  ["Definition of Done", "dod"],
] as const;

// ── the producer's own identity ──────────────────────────────────────────────────────────────
/** `git hash-object` of THIS file. Returns `null` (with a named reason) when git cannot be run —
 *  a carrier whose producer identity cannot be read must be NOT-EVALUABLE downstream, never
 *  silently 「current」 (硬规则 6). */
export function readProducerSha(absFile: string = fileURLToPath(import.meta.url)): { sha: string | null; reason: string | null } {
  const res = spawnSync("git", ["hash-object", absFile], { encoding: "utf8" });
  if (res.error) return { sha: null, reason: `git hash-object could not run: ${res.error.message}` };
  if (res.status !== 0) return { sha: null, reason: `git hash-object exited ${String(res.status)}: ${(res.stderr ?? "").trim() || "no stderr"}` };
  const sha = (res.stdout ?? "").trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) return { sha: null, reason: `git hash-object printed ${JSON.stringify(sha)}, not a 40-hex blob id` };
  return { sha, reason: null };
}

// ── the carrier document (the shape AC-994 + this task's AC both read) ───────────────────────
export interface ColdstartRunWorkspace {
  name: string;
  root: string;
  warmupRunId: string | null;
  state: string;
  sections: number | null;
  eligible: number | null;
  covered: number | null;
  remainingEligible: number | null;
  calls: number;
  peakInFlight: number;
  coverageComplete: boolean;
}

export interface ColdstartRunReading {
  runId: string;
  arm: "scale" | "production";
  concurrency: number;
  batchSize: number;
  callSource: "controlled-drain" | "claude-launcher";
  completed: boolean;
  invocations: Array<{ maxRounds: number | null; state: string; terminalReason: string | null; workspacesStarted: number }>;
  workspaces: ColdstartRunWorkspace[];
  readings: { peakGlobalInFlight: number; perWorkspacePeak: Record<string, number>; admissions: number; maxWaitAdmissions: number };
  reasons: string[];
}

// ── the scheduling projection (AC-1005) — every field recomputed by the criterion ───────────
export interface ColdstartSchedulingDrain {
  rounds: number;
  idleRounds: number;
  eligible: number;
  completed: number;
  state: string;
  terminalReason: string;
}
export interface ColdstartSchedulingRecentFirst {
  orderLength: number;
  /** ≤0 = the frozen order agrees POSITION BY POSITION with `taskUpdatedAt DESC, identity ASC`;
   *  -1 also means the two lists had different lengths (an incomparable pair, never 「0」). */
  inversions: number;
  distinctUpdatedAt: number;
}
export interface ColdstartSchedulingAntiStarvation {
  targets: number;
  attempted: number;
  unattempted: number;
  /** The highest round index in which any identity was FIRST attempted; -1 ⇔ never attempted. */
  maxFirstAttemptRound: number;
  /** The tail of the frozen order was attempted at all (the anti-starvation witness). */
  lastOrderAttempted: boolean;
  deferredTotal: number;
}
export interface ColdstartSchedulingWorkspace {
  name: string;
  root: string;
  warmupRunId: string;
  drain: ColdstartSchedulingDrain;
  recentFirst: ColdstartSchedulingRecentFirst;
  antiStarvation: ColdstartSchedulingAntiStarvation;
}
export interface ColdstartScheduling {
  /** Which arm the projection came from. `null` ⇔ no scale arm ran, so nothing was projected. */
  arm: ColdstartRunReading["arm"] | null;
  concurrency: number | null;
  batchSize: number;
  runId: string | null;
  workspaces: ColdstartSchedulingWorkspace[];
  /** Non-empty ⇔ a listed workspace's carriers could NOT be read back (硬规则 3b: an unreadable
   *  mechanism carrier is named, never rendered as a zero reading that a criterion could pass). */
  reasons: string[];
}

// ── the ISOLATION projection (AC-1008, the task/cache/failure half) ─────────────────────────
// AC-1008 re-opens `isolation.runDoc` — the HOST-LEVEL coordinator run document — and reconciles
// every listed workspace's `state` / `reason` against it, then re-checks the isolation PROPERTIES:
// distinct scopes and roots, ≥1 workspace really recorded as broken, healthy rows complete, no
// carrier recorded under another workspace's root, and a leak count that is a SCANNED integer.
//
// ⛔ Every field below is read back out of the coordinator's own run document — the carrier does
// not invent a state, and it never re-spells a reason the coordinator wrote. A workspace whose
// reading is absent is `null`, never a placeholder: an absent `workspaceScope` makes the criterion
// exit 3 (NOT-EVALUATED), which is the honest state and ⛔ never a pass.
export interface ColdstartIsolationWorkspace {
  name: string;
  /** The coordinator's `realRoot` — symlink aliases already collapsed, so 「same root」 is decidable. */
  root: string;
  /** `row.snapshot.workspaceScope`; `null` ⇔ the coordinator froze no snapshot for this workspace. */
  workspaceScope: string | null;
  /** `row.state`, verbatim. */
  state: string;
  /** `row.reason`, verbatim (`null` for a healthy workspace). ⛔ never re-worded here. */
  reason: string | null;
  /** Derived: a non-completed state WITH a named reason — 「broken」 is not a field the coordinator has. */
  broken: boolean;
  /** `row.progress.coverageComplete === true`. */
  coverageComplete: boolean;
  /** Carrier files that REALLY exist under this workspace's own root (previews + this warmup run's
   *  run.json / snapshot.json / journal.jsonl). */
  carrierRoots: string[];
}

export interface ColdstartIsolation {
  /** Path of the coordinator run document, RELATIVE to the carrier root (the criterion reads it from
   *  its own cwd). `null` ⇔ the run document was never written — NOT-EVALUATED downstream. */
  runDoc: string | null;
  workspaces: ColdstartIsolationWorkspace[];
  /** How many of the carriers above RESOLVE (symlinks followed) under ANOTHER workspace's root.
   *  `null` ⇔ the scan could not be taken. ⛔ This is a scan result, never a written-down `0`:
   *  a value that cannot fail is not a measurement (硬规则 4). */
  leakedCarriers: number | null;
  reasons: string[];
}

// ── the PREVIEW projection (AC-1008, the warmup-preview binding half) ───────────────────────
// AC-1008 opens `<owner.root>/.quay/reports/previews/<revisionId>.json` and compares this block to
// it field by field. ⛔ `partialAccess.preview` is NOT a substitute: it carries no
// `warmupSnapshotId`, no seven-key coverage partition and no `formalPublication`.
export interface ColdstartPreviewCoverage {
  eligible: number;
  covered: number;
  pending: number;
  deferred: number;
  failed: number;
  tombstoned: number;
  dangling: number;
  ratio: number;
}

export interface ColdstartPreview {
  /** `prev:<64 hex>` — the revision's content address. */
  revisionId: string | null;
  /** `warmup-snap:<64 hex>` — the frozen snapshot the revision is bound to. */
  warmupSnapshotId: string | null;
  /** The workspace scope that LOCATES the owner root. The criterion silently skips the cross-file
   *  reconciliation when this is absent, so the producer names the absence instead of relying on it. */
  workspaceScope: string | null;
  provisional: boolean | null;
  /** Did building the preview move the FORMAL `latest` pointer? Derived from the pointer state
   *  before/after (see `previewMovedLatest`), ⛔ never a written-down `false`. */
  movedLatest: boolean | null;
  formalPublication: { requiredBeforeLatest: string[] } | null;
  coverage: ColdstartPreviewCoverage | null;
  reasons: string[];
}

export interface ColdstartCarrier {
  schema: typeof COLDSTART_CARRIER_SCHEMA;
  goal: typeof COLDSTART_CARRIER_GOAL;
  generatedAt: string;
  /** `script` is this file's repo path; `producerSha` its `git hash-object`. */
  producerBinding: {
    script: string;
    producerSha: string | null;
    shaReason: string | null;
    hashedAt: string;
    /** The producer's stable handle — the name a probe spec / a routine declaration would name. */
    producedBy: string;
    producedAt: string;
    /** The cadence a SCHEDULER declared for this carrier, in minutes. `null` ⇔ nothing external
     *  runs this producer: the carrier is a one-shot reading and ⛔ must not be read as current
     *  merely because it exists (a wiring task decides a cadence; this file never invents one). */
    intervalMinutes: number | null;
  };
  benchmark: {
    batchSize: number;
    concurrencyTested: number[];
    workspacesPerRun: number;
    scale: { callSource: "controlled-drain"; sectionsPerWorkspace: number | null };
    production: { callSource: "controlled-drain" | "claude-launcher"; concurrency: number; sectionsPerWorkspace: number | null } | null;
  };
  warmup: {
    allWorkspaces: boolean;
    complete: boolean;
    fairnessVerified: boolean;
    restartVerified: boolean;
    reasons: string[];
    workspaces: Array<{
      name: string;
      root: string;
      kind: "generated-fixture" | "operator-supplied";
      /** THE MEASUREMENT behind `kind` (AC-1020): five fields read from the root itself, so a third
       *  party can recompute them with `loadConfig` + a tasks-file count + a Provider read and get
       *  the same values. `null` ⇔ the row is a generated fixture (no root was supplied), which is
       *  itself the honest reading — ⛔ never a post-hoc label derived from an argument count. */
      evidence: RealWorkspaceEvidence | null;
      frozen: number | null;
      covered: number | null;
      remainingEligible: number | null;
      calls: number;
      coverageComplete: boolean;
    }>;
    fairness: { runId: string | null; globalCap: number; workspaceCap: number; peakGlobalInFlight: number; perWorkspacePeak: Record<string, number>; admissions: number; maxWaitAdmissions: number; reasons: string[] };
    restart: {
      runId: string | null;
      completedBeforeResume: number;
      attemptsBeforeResume: number;
      attemptsAfterResume: number;
      reattemptedAfterResume: number;
      callsBeforeResume: number;
      callsAfterResume: number;
      reasons: string[];
    };
  };
  partialAccess: {
    availableDuringWarmup: boolean;
    promotedToLatestOnlyWhenComplete: boolean;
    reasons: string[];
    preview: { warmupRunId: string; revisionId: string | null; state: string | null; complete: boolean | null; eligible: number | null; covered: number | null; omitted: number | null; movedLatest: boolean | null } | null;
    latest: { duringWarmup: string; afterFormalReport: string; reportId: string | null; runId: string | null };
  };
  report: {
    actualClaudeMapReduce: boolean;
    citationsValidated: boolean;
    reasons: string[];
    runId: string | null;
    reportId: string | null;
    snapshotId: string | null;
    source: string | null;
    modelCalls: number | null;
    servedModel: string | null;
    coverage: { sections: number | null; hit: number | null; miss: number | null; deferred: number | null } | null;
    citations: { checked: number; invalid: number; evaluated: boolean; reason: string | null } | null;
  };
  runs: ColdstartRunReading[];
  /** AC-1005's readings (drain / recent-first / anti-starvation), projected from the mechanism
   *  carriers of the LOWEST-concurrency scale arm's workspaces. Always present; `workspaces` is
   *  empty (with `reasons`) when nothing could be projected, so a consumer can tell
   *  「no reading」 from 「a reading that holds」. */
  scheduling: ColdstartScheduling;
  /** AC-1008's task/cache/FAILURE isolation reading, projected from ONE host-level coordinator run
   *  whose workspaces fail independently. Always present; `workspaces` is empty (with `reasons`)
   *  when nothing could be projected, so a consumer can tell 「no reading」 from 「a reading that
   *  holds」. */
  isolation: ColdstartIsolation;
  /** AC-1008's warmup-preview binding, projected from a healthy workspace's own
   *  `quay-report-preview/v1` revision file. `null` ⇔ no revision could be read, which the
   *  criterion reads as NOT-EVALUATED (3) — ⛔ never a half-filled block. */
  preview: ColdstartPreview | null;
  evaluated: boolean;
  reason: string | null;
}

export interface ColdstartResult {
  evaluated: boolean;
  written: boolean;
  path: string;
  carrier: ColdstartCarrier | null;
  error: string | null;
}

/** THE FIVE FIELDS a `kind:"operator-supplied"` row carries, each a DIRECT reading of the root (AC-1020).
 *  A third party re-runs `loadConfig`, counts `*.md` in the resolved tasks dir, and re-reads the store
 *  through the Provider ABI and must get these values back field by field (DoD1). ⛔ Nothing here is
 *  derived from how many `--workspace` arguments arrived (that was the defect: `options.workspaces.length
 *  >= 2 ? "operator-supplied" : …` labelled ANY directory). */
export interface RealWorkspaceEvidence {
  /** `<root>/.quay/config.yml` exists, is readable, and `loadConfig(root)` resolves THAT file. */
  configPresent: boolean;
  /** The enabled provider's `tasks_dir`, resolved against the workspace root (absolute). */
  providerTasksDir: string | null;
  /** That resolved dir is INSIDE `<root>` — a store pointing at another project is not this root's. */
  tasksDirInsideRoot: boolean;
  /** `*.md` files in the resolved tasks dir (the store's own material, ≥1 required). */
  taskCount: number | null;
  /** `fs.realpathSync(root)` — the resolved identity the scratch check and the comparison use. */
  realRoot: string | null;
}

/** The VERDICT of `verifyRealWorkspaceRoot`: `kind` is given ONLY by `ok`, never by an input shape. */
export interface RealWorkspaceVerification {
  ok: boolean;
  kind: "operator-supplied" | "generated-fixture";
  evidence: RealWorkspaceEvidence;
  /** The ONE failing clause, named (`null` ⇔ `ok:true`). A refused root is never silently dropped. */
  reason: string | null;
}

export interface ColdstartOptions {
  /** The workspace whose `.quay/` receives the carrier (default cwd). */
  root: string;
  outFile?: string;
  workDir?: string;
  /** Operator-supplied workspace roots for the PRODUCTION arm (default: generated fixtures).
   *  Each root is VERIFIED before it is used (`verifyRealWorkspaceRoot`); a root that does not
   *  verify refuses the whole declared set and the carrier says why (AC-1020). */
  workspaces?: string[];
  batchSize?: number;
  concurrencies?: number[];
  /** Sections per fixture workspace in each scale arm (default: batchSize × max(concurrencies)). */
  scaleSectionsPerWorkspace?: number;
  /** Sections per fixture workspace in the production arm (default 24 = one round's window + 4). */
  productionSectionsPerWorkspace?: number;
  /** The production arm's declared concurrency. Default 2: the drain's round window is
   *  `batchSize × ceiling`, so a fixture must exceed `10 × C` for a one-round interruption to leave
   *  work — 2 keeps the real-launcher arm cheap while still proving the resume. */
  productionConcurrency?: number;
  runScale?: boolean;
  runProduction?: boolean;
  /** Run the AC-1008 ISOLATION arm (a second, INDEPENDENT coordinated run over three workspaces
   *  where one really fails). Default true. */
  runIsolation?: boolean;
  /** Sections per fixture workspace in the isolation arm (default = `scaleSectionsPerWorkspace`, so
   *  the two readings move together and the projection is demonstrably derived from the fixture). */
  isolationSectionsPerWorkspace?: number;
  /** The isolation arm's declared concurrency (default 4: the drain's round window is
   *  `batchSize × C`, so the healthy workspaces still take several rounds). */
  isolationConcurrency?: number;
  /** THE PRODUCTION MODEL SEAM. Default = the real launcher (`makeWarmupDrainCallFn`). A test
   *  passes the controlled drain and the carrier then records `callSource` accordingly. */
  productionCallFn?: (ws: { name: string; realRoot: string }) => WarmupCallFn;
  /** Test seam for the formal report run (`executeReportRun({call})`). */
  reportCall?: ModelCall;
  /** Seam for the workspace task read (default = the workspace's own Provider ABI). */
  readWorkspaceTasks?: (root: string) => Promise<TaskLike[]>;
  /** The cadence a scheduler declares for this carrier, recorded verbatim (never invented here).
   *  `--interval-minutes N` is what a routine wiring would pass; omitted ⇒ null. */
  intervalMinutes?: number | null;
  now?: () => Date;
  log?: (line: string) => void;
}

// ── the controlled drain (the SCALE arms' call source) ───────────────────────────────────────
/** A deterministic extraction answer for one batch: ONE valid item per requested section id.
 *  ⛔ It answers the REAL production prompt (the ids are read out of it), so the drain's parsing,
 *  apply-to-store, journal and coverage paths are the production ones; only the model is replaced.
 *  The carrier says so (`callSource: "controlled-drain"`). */
export function controlledDrainCallFn(): WarmupCallFn {
  return async (prompt: string) => {
    const ids = [...prompt.matchAll(/^=== SECTION id=(s\d+) /gm)].map((m) => m[1]);
    const items = ids.map((id) => ({ id, summary: `controlled extraction for ${id}`, claims: [], entities: [], openQuestions: [], version: EXTRACTION_PAYLOAD_VERSION }));
    return { ok: true, body: JSON.stringify({ items }), reason: null, status: 0, usage: { turns: 1, durationMs: 0, costUsd: 0 }, argv: null, wallMs: 0 };
  };
}

// ── fixture workspaces (a real quay workspace, small and reproducible) ────────────────────────
function fixtureBody(taskId: string, index: number): string {
  const line = (slot: string) =>
    `${taskId} ${slot} #${index}: this section states a real commitment for the cold-start ` +
    `benchmark fixture and carries more than the extraction floor of non-whitespace characters.`;
  return FIXTURE_SECTIONS.map(([heading, slot]) => `## ${heading}\n${line(slot)}\n`).join("\n");
}

/** Write ONE fixture workspace: `.quay/config.yml` (a REAL providers map pointing at this repo's
 *  native provider), the source workspace's `.quay/profiles.yml` (so the coordinator resolves a
 *  launcher exactly as it would for a real project), and `tasks/*.md` with `sections` mapped
 *  sections in total (4 per task, plan-shape).
 *
 *  EXPORTED for the verification tests (AC-1020): the ONLY way to build a root that is genuinely a
 *  workspace (own config, own store, Provider-readable) without a second fixture writer drifting
 *  from this one. ⛔ Production never calls it with an operator path. */
export function writeFixtureWorkspace(opts: {
  root: string;
  sourceRoot: string;
  sections: number;
  label: string;
  maxConcurrency: number;
}): { tasks: number; sections: number } {
  const { root, sourceRoot } = opts;
  const tasks = Math.max(1, Math.round(opts.sections / FIXTURE_SECTIONS.length));
  // Every task file's mtime is stamped from here (see the loop below): DESCENDING by index, so task
  // 1 is the newest and the newest-first order is the fixture's own identity order — the same
  // ordering the un-stamped fixture already had (ties broken by identity), which keeps every
  // OTHER reading's input (report batching, extraction order) identical. ⛔ An order-flipping stamp
  // is not a local change: measured 2026-12-20, a stagger that reversed newest-first reordered the
  // report's reduce input and turned the production report arm into a deterministic
  // `CITATION_UNKNOWN` red (9/10 real runs), while the un-reordered fixture passed.
  const baseMtimeMs = Date.now() - (tasks + 1) * 1000;
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });

  // The providers map is COPIED from the source workspace and re-pointed at absolute paths: a
  // fixture lives outside the repo, so a relative provider path would resolve to nothing.
  const sourceConfig = path.join(sourceRoot, ".quay", "config.yml");
  const parsed = fs.existsSync(sourceConfig) ? (parseYaml(fs.readFileSync(sourceConfig, "utf8")) as Record<string, unknown>) : {};
  const nativeProviderDir = path.join(sourceRoot, "packages", "quay-native", "bin");
  const config: Record<string, unknown> = {
    ...parsed,
    providers: {
      native: {
        enabled: true,
        path: nativeProviderDir,
        tasks_dir: "./tasks",
        mcp_entry: ["node", path.join(nativeProviderDir, "quay-native.ts"), "mcp"],
        env: { QUAY_NATIVE_TASKS_DIR: "./tasks" },
      },
    },
    loop: {
      ...(typeof parsed.loop === "object" && parsed.loop !== null ? (parsed.loop as Record<string, unknown>) : {}),
      semantic_warmup: { max_concurrency: opts.maxConcurrency },
    },
  };
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), stringifyYaml(config), "utf8");

  // The launcher policy is the SOURCE workspace's own: a fixture that invented one would be
  // measuring a policy nobody runs.
  for (const rel of [path.join(".quay", "profiles.yml"), path.join(".claude", "launch.settings.json")]) {
    const from = path.join(sourceRoot, rel);
    const to = path.join(root, rel);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }

  for (let i = 0; i < tasks; i += 1) {
    const id = `cx-${opts.label}-${String(i + 1).padStart(3, "0")}`;
    const file = path.join(root, "tasks", `${id}.md`);
    fs.writeFileSync(
      file,
      [
        "---",
        `id: ${id}`,
        `title: "cold-start fixture task ${i + 1} (${opts.label})"`,
        "status: ready",
        "labels: [gap]",
        "---",
        "",
        fixtureBody(id, i),
      ].join("\n"),
      "utf8",
    );
    // THE MTIME IS DECLARED, not left to the clock. The native provider publishes a task's
    // `updatedAt` as its file mtime, and AC-1005's recent-first clause REQUIRES the spread:
    // `distinctUpdatedAt >= 2`, because an ordering assertion over ONE constant timestamp cannot
    // fail (it is unfalsifiable). The write loop above cannot promise any spread — every file lands
    // in the same millisecond unless the filesystem happens to be slow — so the fixture declares
    // it: task 1 is newest, each later task one second older, all in the past.
    // The DIRECTION is not arbitrary: it makes newest-first the fixture's own identity order, i.e.
    // the order an un-stamped fixture already had, so no other reading's input moves. ⛔ Do not
    // reverse it to 「make the check harder」: measured 2026-12-20, reversing it reordered the
    // report's reduce input and reddened the production report arm deterministically (9/10 runs).
    // Every section still gets a DISTINCT key, which is all the criterion asks; a deliberate swap
    // of two frozen positions is still a real inversion (the spread is what makes it visible).
    const stamp = new Date(baseMtimeMs + (tasks - 1 - i) * 1000);
    fs.utimesSync(file, stamp, stamp);
  }
  return { tasks, sections: tasks * FIXTURE_SECTIONS.length };
}

function writeManifest(file: string, opts: { workspaces: Array<{ name: string; root: string }>; concurrency: number; batchSize: number }): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        schema: "quay-semantic-warmup-projects-manifest/v1",
        global_max_concurrency: opts.concurrency,
        workspace_max_concurrency: opts.concurrency,
        batch_size: opts.batchSize,
        workspaces: opts.workspaces.map((ws) => ({ name: ws.name, root: ws.root, max_concurrency: opts.concurrency })),
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
}

// ── reading one coordinated run back from ITS OWN carriers ───────────────────────────────────
function readRunWorkspaces(hostRoot: string, runId: string): ColdstartRunWorkspace[] {
  const run = readProjectsRun(hostRoot, runId).run;
  if (!run) return [];
  return run.workspaces.map((ws) => {
    const status = ws.warmupRunId === null ? null : warmupStatus(ws.realRoot, ws.warmupRunId).document;
    return {
      name: ws.name,
      root: ws.realRoot,
      warmupRunId: ws.warmupRunId,
      state: status?.state ?? ws.state,
      sections: status?.snapshot.sections ?? ws.snapshot?.sections ?? null,
      eligible: status?.snapshot.eligible ?? ws.snapshot?.eligible ?? null,
      covered: status?.completed ?? ws.progress?.completed ?? null,
      remainingEligible: ws.remainingEligible,
      calls: status?.calls ?? ws.progress?.calls ?? 0,
      peakInFlight: run.readings.peakPerWorkspace[ws.name] ?? 0,
      coverageComplete: status?.coverage.complete === true && ws.remainingEligible === 0,
    };
  });
}

function runCompleted(run: ColdstartRunReading): boolean {
  return run.workspaces.length > 0 && run.workspaces.every((ws) => ws.coverageComplete && ws.remainingEligible === 0);
}

// ── the scheduling projection (AC-1005): re-read EACH workspace's own mechanism carriers ─────
// The three readers below are the mechanism's own (the same `readWarmupRun` / `readWarmupSnapshot`
// the drain writes with); ⛔ no count field is trusted where a set can be counted, and the journal
// is parsed for `attempt-start.at` because the round an identity was FIRST attempted in is exactly
// what `foldWarmupJournal` does not carry (it folds counts, not timestamps). Parsing the append-only
// ledger for its own timestamps is not a second drain.

interface AttemptStartRecord {
  identity: string;
  at: string;
}

/** Every `attempt-start` line's (identity, at). `null` ⇔ the ledger could not be read at all —
 *  a torn/unparseable line makes the whole ledger NOT-EVALUATED (the same reading AC-1005's
 *  criterion takes: it `JSON.parse`s every non-empty line and abandons the fold on the first
 *  failure), never 「no attempts」. */
function readAttemptStarts(root: string, runId: string): { records: AttemptStartRecord[] | null; reason: string | null } {
  let raw: string;
  try {
    raw = fs.readFileSync(warmupJournalFile(root, runId), "utf8");
  } catch (error) {
    return { records: null, reason: `journal.jsonl unreadable: ${(error as Error).message}` };
  }
  const records: AttemptStartRecord[] = [];
  for (const line of raw.split("\n")) {
    const text = line.trim();
    if (text === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return { records: null, reason: `journal.jsonl carries a line that is not JSON: ${(error as Error).message}` };
    }
    const rec = (parsed ?? {}) as Record<string, unknown>;
    if (rec.t === "attempt-start" && typeof rec.identity === "string" && typeof rec.at === "string") {
      records.push({ identity: rec.identity, at: rec.at });
    }
  }
  return { records, reason: null };
}

/** The criterion's recent-first recomputation, verbatim: sort the frozen targets by
 *  (`Number(taskUpdatedAt)` DESC, identity ASC) and compare POSITION BY POSITION with the frozen
 *  order. A length mismatch is -1 (incomparable), ⛔ not 0. */
function countOrderInversions(order: readonly string[], targets: ReadonlyArray<{ identity: string; taskUpdatedAt: number | null }>): number {
  const expected = [...targets]
    .sort((x, y) => (Number(y.taskUpdatedAt) - Number(x.taskUpdatedAt)) || (x.identity < y.identity ? -1 : x.identity > y.identity ? 1 : 0))
    .map((t) => t.identity);
  if (expected.length !== order.length) return -1;
  let inversions = 0;
  for (let i = 0; i < expected.length; i += 1) if (expected[i] !== order[i]) inversions += 1;
  return inversions;
}

/** ONE workspace's three scheduler readings, read from ITS OWN carriers. Exported because the
 *  falsification test re-projects a MUTATED mechanism carrier through this same reading (so an arm
 *  can prove the property check fires 「even when the carrier follows」). */
export function projectSchedulingWorkspace(input: { name: string; root: string; warmupRunId: string | null }): { reading: ColdstartSchedulingWorkspace | null; reasons: string[] } {
  const name = input.name;
  const root = input.root;
  const runId = input.warmupRunId;
  if (typeof runId !== "string" || runId === "") {
    return { reading: null, reasons: [`workspace ${name}: no warmupRunId — there is no mechanism carrier to reconcile against`] };
  }
  const runRead = readWarmupRun(root, runId);
  if (!runRead.run) return { reading: null, reasons: [`workspace ${name}: run.json ${runRead.present ? `unreadable (${runRead.error ?? "unknown reason"})` : "absent"} under ${path.join(root, ".quay", "semantic-cache", "warmup", runId)}`] };
  const snapRead = readWarmupSnapshot(root, runId);
  if (!snapRead.snapshot) return { reading: null, reasons: [`workspace ${name}: snapshot.json ${snapRead.present ? `unreadable (${snapRead.error ?? "unknown reason"})` : "absent"} under ${path.join(root, ".quay", "semantic-cache", "warmup", runId)}`] };
  const journal = readAttemptStarts(root, runId);
  if (journal.records === null) return { reading: null, reasons: [`workspace ${name}: ${journal.reason ?? "journal unreadable"}`] };

  const run = runRead.run;
  const snapshot = snapRead.snapshot;
  const rounds = Array.isArray(run.rounds) ? run.rounds : [];
  const totals = run.totals ?? ({ completed: 0, deferred: 0 } as { completed: number; deferred: number });
  const counts = snapshot.counts ?? ({} as Record<string, unknown>);
  const order = Array.isArray(snapshot.order) ? snapshot.order.map((id) => String(id)) : [];
  const targets = Array.isArray(snapshot.targets) ? snapshot.targets : [];

  // The round windows, in the run's own order. A boundary timestamp belongs to the EARLIER round
  // (`findIndex` + inclusive bounds), which is the criterion's own reading — ⛔ not 「last match」.
  const windows: Array<readonly [number, number]> = rounds.map((round) => [Date.parse(String(round.startedAt)), Date.parse(String(round.endedAt))] as const);
  const inOrder = new Set(order);
  const firstRoundByIdentity = new Map<string, number>();
  for (const record of journal.records) {
    if (!inOrder.has(record.identity)) continue;
    const at = Date.parse(record.at);
    const roundIndex = windows.findIndex(([from, to]) => at >= from && at <= to);
    if (roundIndex < 0) continue;
    const previous = firstRoundByIdentity.get(record.identity);
    if (previous === undefined || roundIndex < previous) firstRoundByIdentity.set(record.identity, roundIndex);
  }
  const attempted = firstRoundByIdentity.size;
  const values = [...firstRoundByIdentity.values()];

  const reading: ColdstartSchedulingWorkspace = {
    name,
    root,
    warmupRunId: runId,
    drain: {
      rounds: rounds.length,
      idleRounds: rounds.filter((round) => Number(round.completed) === 0).length,
      eligible: Number(counts.eligible),
      completed: Number(totals.completed) + Number((counts.completedFromManifest as number | undefined) || 0),
      state: String(run.state ?? ""),
      terminalReason: String(run.terminalReason || ""),
    },
    recentFirst: {
      orderLength: order.length,
      inversions: countOrderInversions(order, targets),
      distinctUpdatedAt: new Set(targets.map((target) => String(target.taskUpdatedAt))).size,
    },
    antiStarvation: {
      targets: targets.length,
      attempted,
      unattempted: targets.length - attempted,
      maxFirstAttemptRound: attempted > 0 ? Math.max(...values) : -1,
      lastOrderAttempted: order.length > 0 && firstRoundByIdentity.has(order[order.length - 1]),
      deferredTotal: Number(totals.deferred),
    },
  };
  return { reading, reasons: [] };
}

/** The scheduling projection of ONE coordinated arm. `arm === null` ⇔ no scale arm ran: the list is
 *  empty and the reason NAMES that, ⛔ it never falls back to an arm whose readings would not hold. */
export function projectScheduling(arm: ColdstartRunReading | null, batchSize: number): ColdstartScheduling {
  if (arm === null) {
    return {
      arm: null,
      concurrency: null,
      batchSize,
      runId: null,
      workspaces: [],
      reasons: ["no scale arm ran — the scheduling projection is read from the lowest-concurrency scale arm's own carriers"],
    };
  }
  const workspaces: ColdstartSchedulingWorkspace[] = [];
  const reasons: string[] = [];
  for (const workspace of arm.workspaces) {
    const projected = projectSchedulingWorkspace(workspace);
    if (projected.reading !== null) workspaces.push(projected.reading);
    reasons.push(...projected.reasons);
  }
  return { arm: arm.arm, concurrency: arm.concurrency, batchSize, runId: arm.runId, workspaces, reasons };
}

// ── the ISOLATION + PREVIEW projections (AC-1008) ───────────────────────────────────────────
/** The one fixture workspace in the isolation arm whose extraction launcher fails. Named once. */
export const ISOLATION_BROKEN_WORKSPACE = "iso-broken";

/** A launcher whose every call fails, with a NAMED reason. This is how a real project breaks — an
 *  unauthorised / crashed Claude profile: its own extraction never lands, while the other projects
 *  in the same coordinated run are untouched. ⛔ The carrier never writes `broken:true` itself; the
 *  coordinator records the state and the reason from its own drain, and the projection copies them. */
export function failingIsolationCallFn(reason: string): WarmupCallFn {
  return async () => ({
    ok: false,
    body: null,
    reason,
    status: null,
    usage: { turns: null, durationMs: null, costUsd: null },
    argv: null,
    wallMs: 0,
  });
}

/** Every carrier file that REALLY exists under one workspace's own root: its preview revisions plus
 *  the run.json / snapshot.json / journal.jsonl of the warmup run the coordinator recorded. */
function workspaceCarrierPaths(wsRoot: string, warmupRunId: string | null): string[] {
  const out: string[] = [];
  const previews = path.join(wsRoot, ".quay", "reports", "previews");
  try {
    for (const name of fs.readdirSync(previews).sort()) if (name.endsWith(".json")) out.push(path.join(previews, name));
  } catch {
    /* a workspace with no preview tree simply has no preview carriers */
  }
  if (typeof warmupRunId === "string" && warmupRunId.trim() !== "") {
    const dir = path.join(wsRoot, ".quay", "semantic-cache", "warmup", warmupRunId);
    for (const name of ["run.json", "snapshot.json", "journal.jsonl"]) {
      const file = path.join(dir, name);
      if (fs.existsSync(file)) out.push(file);
    }
  }
  return out;
}

/** Did building a preview move the FORMAL `latest` pointer? `PreviewLatestReading.movedByPreview` is
 *  a constant `false` (a value that cannot be true is not a measurement — 硬规则 4), so the reading
 *  is the pointer STATE taken before and after the build. ONE derivation, used by both the
 *  production arm's `partialAccess.preview` and AC-1008's `preview` block. */
export function previewMovedLatest(before: CarrierState, after: CarrierState): boolean {
  return before !== after;
}

/** Project ONE host-level coordinator run into AC-1008's `isolation` block. Every field is read back
 *  out of the run document the criterion itself re-opens; the leak count is a SCAN over the carrier
 *  files that really exist (symlinks followed), ⛔ never a written-down 0. */
export function projectIsolation(input: { carrierRoot: string; hostRoot: string; runId: string }): ColdstartIsolation {
  const reasons: string[] = [];
  const runDocAbs = projectsRunFile(input.hostRoot, input.runId);
  // RELATIVE to the carrier root, because the criterion opens it from its own cwd (the carrier's
  // root). An absolute path baked at produce time points into the wrong tree the moment the carrier
  // is read from a worktree / a copy.
  const runDoc = path.relative(input.carrierRoot, runDocAbs) || runDocAbs;
  const read = readProjectsRun(input.hostRoot, input.runId);
  const run = read.run;
  if (!run) {
    reasons.push(`the isolation coordinator run document is ${read.present ? `unreadable (${read.error ?? "unknown reason"})` : "absent"} at ${runDoc}`);
    return { runDoc: null, workspaces: [], leakedCarriers: null, reasons };
  }
  const rows = Array.isArray(run.workspaces) ? run.workspaces : [];
  if (rows.length < 2) reasons.push(`the isolation run carries ${rows.length} workspace row(s) — a multi-workspace isolation reading needs at least 2`);

  const workspaces: ColdstartIsolationWorkspace[] = rows.map((row) => {
    const scope = row.snapshot?.workspaceScope;
    const hasScope = typeof scope === "string" && scope.trim() !== "";
    if (!hasScope) {
      // ⛔ NOT-EVALUATED, never a placeholder: the criterion locates the owner root THROUGH this
      // value, so a made-up scope would make an unprojectable run read as a pass.
      reasons.push(`workspace ${String(row.name)}: the coordinator run froze no workspaceScope — the preview cannot be matched to an owner root (⛔ not filled with a placeholder)`);
    }
    const state = String(row.state ?? "");
    const reason = row.reason === undefined || row.reason === null ? null : String(row.reason);
    return {
      name: String(row.name),
      root: String(row.realRoot),
      workspaceScope: hasScope ? String(scope) : null,
      state,
      reason,
      broken: state !== "completed" && reason !== null && reason.trim() !== "",
      coverageComplete: row.progress?.coverageComplete === true,
      carrierRoots: workspaceCarrierPaths(String(row.realRoot), row.warmupRunId),
    };
  });

  // ── THE LEAK SCAN ──────────────────────────────────────────────────────────────────────────
  // Every carrier these workspaces really have on disk, RESOLVED (symlinks followed), must land
  // inside its OWN workspace root. A healthy run scans to 0; a workspace root symlinked into another
  // run's tree scans to a positive count. ⛔ `leakedCarriers: 0` is this scan's result, never a
  // literal — a constant 0 would satisfy the criterion without measuring anything (硬规则 4).
  let leakedCarriers = 0;
  let scanEvaluated = true;
  const roots = workspaces.map((ws) => path.resolve(ws.root));
  for (const [index, ws] of workspaces.entries()) {
    for (const carrier of ws.carrierRoots) {
      let resolved: string;
      try {
        resolved = fs.realpathSync(carrier);
      } catch (error) {
        scanEvaluated = false;
        reasons.push(`workspace ${ws.name}: carrier ${carrier} could not be resolved (${(error as Error).message})`);
        continue;
      }
      for (const [other, otherRoot] of roots.entries()) {
        if (other === index) continue;
        if (resolved === otherRoot || resolved.startsWith(otherRoot + path.sep)) leakedCarriers += 1;
      }
    }
  }

  return { runDoc, workspaces, leakedCarriers: scanEvaluated ? leakedCarriers : null, reasons };
}

/** Project ONE healthy workspace's preview revision into AC-1008's `preview` block. The revision is
 *  BUILT through the production path (`buildReportPreview`, which never touches `latest.json`) and
 *  then read back through `latestPreview`, so 「declared」 and 「stored」 are the same reading taken
 *  twice. ⛔ Nothing here is derived from `partialAccess.preview`, which carries neither the frozen
 *  snapshot id nor the seven-key coverage partition. */
export function projectPreview(input: { name: string; root: string; warmupRunId: string; log?: (line: string) => void }): { preview: ColdstartPreview | null; reasons: string[] } {
  const reasons: string[] = [];
  const latestBefore = readLatest(input.root).state;
  const built = buildReportPreview({ root: input.root, warmupRunId: input.warmupRunId, write: true });
  const latestAfter = readLatest(input.root).state;
  input.log?.(`[isolation] preview ${built.revisionId ?? "none"} state=${built.state} latest=${latestBefore}→${latestAfter}`);
  if (built.preview === null || built.revisionId === null) {
    reasons.push(`workspace ${input.name}: no provisional preview revision could be built from warmup run ${input.warmupRunId} (state=${built.state}${built.reason ? `: ${built.reason}` : ""})`);
    return { preview: null, reasons };
  }
  const readBack = latestPreview(input.root, { warmupRunId: input.warmupRunId });
  const rev = readBack.preview;
  if (rev === null) {
    reasons.push(`workspace ${input.name}: preview revision ${built.revisionId} is not readable back (${readBack.state}${readBack.reason ? `: ${readBack.reason}` : ""})`);
    return { preview: null, reasons };
  }

  // The criterion SILENTLY SKIPS the cross-file reconciliation when `workspaceScope` is absent, so
  // the producer must name the absence rather than let the judge's weakness read as a pass.
  const scope = typeof rev.workspaceScope === "string" && rev.workspaceScope.trim() !== "" ? rev.workspaceScope : null;
  if (scope === null) reasons.push(`workspace ${input.name}: the preview revision carries no workspaceScope — the owner root cannot be located (the criterion would silently skip the reconciliation)`);
  if (!/^warmup-snap:[0-9a-f]{64}$/.test(String(rev.warmupSnapshotId))) reasons.push(`workspace ${input.name}: the preview revision's warmupSnapshotId ${JSON.stringify(rev.warmupSnapshotId)} is not a frozen snapshot id`);

  const coverage: ColdstartPreviewCoverage = {
    eligible: rev.coverage.eligible,
    covered: rev.coverage.covered,
    pending: rev.coverage.pending,
    deferred: rev.coverage.deferred,
    failed: rev.coverage.failed,
    tombstoned: rev.coverage.tombstoned,
    dangling: rev.coverage.dangling,
    ratio: rev.coverage.ratio,
  };
  // The producer re-checks the partition it is about to publish: the criterion checks it too, but a
  // reading that only the JUDGE knows is broken must not be written as if it held.
  const sum = coverage.covered + coverage.pending + coverage.deferred + coverage.failed + coverage.tombstoned + coverage.dangling;
  if (sum !== coverage.eligible) reasons.push(`workspace ${input.name}: the preview coverage does not close — ${sum} != ${coverage.eligible}`);
  const ratio = coverage.eligible === 0 ? 1 : coverage.covered / coverage.eligible;
  if (Math.abs(coverage.ratio - ratio) > 1e-9) reasons.push(`workspace ${input.name}: the preview ratio ${coverage.ratio} disagrees with covered/eligible ${ratio}`);

  return {
    preview: {
      revisionId: rev.revisionId,
      warmupSnapshotId: rev.warmupSnapshotId,
      workspaceScope: scope,
      provisional: rev.provisional === true,
      // ⛔ `built.latest.movedByPreview` is a constant; the POINTER state is the measurement.
      movedLatest: previewMovedLatest(latestBefore, latestAfter),
      formalPublication: { requiredBeforeLatest: [...(rev.formalPublication?.requiredBeforeLatest ?? [])] },
      coverage,
      reasons,
    },
    reasons,
  };
}

/** Run AC-1008's isolation arm: ONE independent host-level coordinated run over three fixture
 *  workspaces, two of which drain normally and one whose extraction launcher fails every call. The
 *  coordinator records the failure on that workspace ONLY (its own `state` + named `reason`); the
 *  other two complete — which is the property being measured, not assumed.
 *
 *  ⛔ This is a SEPARATE runId from `warmup` / `scheduling`: a `failed` row inside the scale or
 *  production run would change AC-994's and AC-1005's readings, which are other criteria's
 *  business. The isolation arm only feeds `isolation` + `preview`. */
async function runIsolationArm(opts: {
  carrierRoot: string;
  armDir: string;
  sourceRoot: string;
  sections: number;
  concurrency: number;
  batchSize: number;
  runId: string;
  now: () => Date;
  log: (line: string) => void;
}): Promise<{ isolation: ColdstartIsolation; preview: ColdstartPreview | null; reasons: string[] }> {
  const reasons: string[] = [];
  const workspaces = [
    { name: "iso-a", root: path.join(opts.armDir, "ws-a") },
    { name: "iso-b", root: path.join(opts.armDir, "ws-b") },
    { name: ISOLATION_BROKEN_WORKSPACE, root: path.join(opts.armDir, "ws-broken") },
  ];
  for (const ws of workspaces) {
    writeFixtureWorkspace({ root: ws.root, sourceRoot: opts.sourceRoot, sections: opts.sections, label: ws.name.replace(/^iso-/, ""), maxConcurrency: opts.concurrency });
  }
  const hostRoot = path.join(opts.armDir, "host");
  const manifestPath = path.join(opts.armDir, "manifest.json");
  const empty = (why: string): { isolation: ColdstartIsolation; preview: ColdstartPreview | null; reasons: string[] } => {
    reasons.push(why);
    return { isolation: { runDoc: null, workspaces: [], leakedCarriers: null, reasons }, preview: null, reasons };
  };
  writeManifest(manifestPath, { workspaces, concurrency: opts.concurrency, batchSize: opts.batchSize });
  const manifestRead = await readProjectsManifest(manifestPath);
  if (!manifestRead.present || manifestRead.document === null) return empty(`the isolation manifest could not be read: ${manifestRead.error ?? "absent"}`);
  const canonical = await canonicalizeProjectsManifest(manifestRead.document, { manifestPath });
  if (!canonical.evaluated) return empty(`the isolation manifest is not usable: ${canonical.reason ?? "not evaluated"}`);

  const created = createProjectsRun({ hostRoot, manifest: canonical, manifestPath, runId: opts.runId, batchSize: opts.batchSize, now: opts.now });
  const outcome = await runWarmupCoordinator(hostRoot, created.runId, {
    makeCallFn: (ws: { name: string }) =>
      ws.name === ISOLATION_BROKEN_WORKSPACE
        ? failingIsolationCallFn(`the extraction launcher for workspace ${ws.name} failed (isolation arm)`)
        : controlledDrainCallFn(),
    now: opts.now,
  });
  opts.log(`[isolation] run ${created.runId} state=${outcome.state} workspaces=${outcome.workspaces.map((w) => `${w.name}:${w.state}`).join(",")}`);

  // The preview is bound to a workspace that COMPLETED — a broken workspace has no frozen set worth
  // previewing, and binding the preview to it would make the owner lookup vacuous.
  const run = readProjectsRun(hostRoot, created.runId).run;
  const healthy = run?.workspaces.find((w) => w.state === "completed" && typeof w.warmupRunId === "string" && w.warmupRunId !== "") ?? null;
  let preview: ColdstartPreview | null = null;
  if (healthy === null) {
    reasons.push(`the isolation run recorded no COMPLETED workspace with a warmup run — there is no owner to bind the preview to (states: ${(run?.workspaces ?? []).map((w) => `${w.name}:${w.state}`).join(", ") || "none"})`);
  } else {
    const projected = projectPreview({ name: healthy.name, root: healthy.realRoot, warmupRunId: String(healthy.warmupRunId), log: opts.log });
    preview = projected.preview;
    reasons.push(...projected.reasons);
  }

  // Projected AFTER the preview is written, so `carrierRoots` names the revision file that really
  // exists at write time (a scan over a tree that predates its own write is not a reading).
  const isolation = projectIsolation({ carrierRoot: opts.carrierRoot, hostRoot, runId: created.runId });
  reasons.push(...isolation.reasons);
  return { isolation, preview, reasons };
}

// ── the workspace task read (the production Provider ABI, as the coordinator reads it) ──────
async function readWorkspaceTasksThroughProvider(root: string): Promise<TaskLike[]> {
  const { loadConfig } = await import("../../packages/quay/src/config.ts");
  const { connectResolvedProvider } = await import("../../packages/quay/src/provider-connect.ts");
  const { readTaskSnapshot } = await import("../../packages/quay/src/semantic/report-plan.ts");
  const cfg = loadConfig(root);
  const conn = await connectResolvedProvider(cfg, undefined);
  try {
    const snapshot = await readTaskSnapshot(conn.client);
    return snapshot.tasks as TaskLike[];
  } finally {
    try { await conn.client.close(); } catch { /* already closed */ }
  }
}

// ── ONE supplied root: is it a REAL project root? (AC-1020's producer-side measurement) ──────
/** Decide whether `root` is a real project root — and say WHICH clause failed when it is not.
 *
 *  THE DEFECT THIS REPLACES: `kind` used to be `options.workspaces.length >= 2 ? "operator-supplied"
 *  : "generated-fixture"` — a label derived from the ARGUMENT COUNT. Any two directories, including
 *  ones with an empty `tasks/`, were then written as `operator-supplied`, so AC-1020's criterion could
 *  not tell a real workspace from a directory-shaped one (硬规则 4: a value derived from the input's
 *  shape is not a measurement; 硬规则 3b: 「could not read it」 must not wear the passing shape).
 *
 *  ALL FIVE must hold; the first failing clause is returned by name (⛔ no silent drop, ⛔ no mixed
 *  1-real-1-fake group — the caller refuses the WHOLE declared set on any failure):
 *    ① `<root>/.quay/config.yml` readable AND `loadConfig(root)` resolves exactly that file (a root
 *       without its own config is not a workspace — upward search must not borrow a parent's);
 *    ② the enabled provider's `tasks_dir` resolves INSIDE `<root>` (a store pointing at another
 *       project is not this root's material);
 *    ③ that dir exists and holds ≥1 task file (an empty store has nothing to warm);
 *    ④ `realpath(root)` is NOT inside the carrier's own `.quay/coldstart/` scratch (a fixture the
 *       carrier itself wrote must never be labelled as an operator's real project);
 *    ⑤ the Provider ABI really reads ≥1 task from it (the strongest clause: the store is not just
 *       shaped like one).
 *
 *  `readTasks` is the same seam the coordinator's read uses (default: the Provider ABI read), so a
 *  test that injects the producer's task read does not get a differently-judged verification. */
export async function verifyRealWorkspaceRoot(
  root: string,
  opts: { workDir?: string; readTasks?: (root: string) => Promise<TaskLike[]> } = {},
): Promise<RealWorkspaceVerification> {
  const requested = path.resolve(root);
  const refuse = (reason: string, evidence: Partial<RealWorkspaceEvidence> = {}): RealWorkspaceVerification => ({
    ok: false,
    kind: "generated-fixture",
    evidence: {
      configPresent: evidence.configPresent ?? false,
      providerTasksDir: evidence.providerTasksDir ?? null,
      tasksDirInsideRoot: evidence.tasksDirInsideRoot ?? false,
      taskCount: evidence.taskCount ?? null,
      realRoot: evidence.realRoot ?? null,
    },
    reason: `${requested}: ${reason}`,
  });

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(requested);
  } catch (e) {
    return refuse(`root cannot be resolved — ${(e as Error).message}`);
  }

  // ① the root carries ITS OWN workspace config (the upward search must not find a parent's).
  const configPath = path.join(requested, ".quay", "config.yml");
  if (!fs.existsSync(configPath)) return refuse("no <root>/.quay/config.yml — a bare directory is not a workspace", { realRoot });
  try { fs.readFileSync(configPath, "utf8"); } catch (e) {
    return refuse(`<root>/.quay/config.yml cannot be read — ${(e as Error).message}`, { realRoot });
  }
  let cfg: { config: Record<string, unknown>; configPath: string; workspaceRoot: string };
  let provider: { tasks_dir?: unknown };
  try {
    const { loadConfig, activeProvider } = await import("../../packages/quay/src/config.ts");
    cfg = loadConfig(requested) as typeof cfg;
    if (path.resolve(cfg.configPath) !== path.resolve(configPath)) {
      return refuse(`loadConfig resolved ${cfg.configPath} instead of this root's own .quay/config.yml`, { realRoot, configPresent: true });
    }
    provider = activeProvider(cfg, undefined) as { tasks_dir?: unknown };
  } catch (e) {
    return refuse(`the workspace config is not usable — ${(e as Error).message}`, { realRoot, configPresent: true });
  }

  // ② the enabled provider's store lives INSIDE this root (relative to the workspace root).
  const tasksDir = path.resolve(
    cfg.workspaceRoot,
    typeof provider.tasks_dir === "string" && provider.tasks_dir.trim() !== "" ? provider.tasks_dir : path.join("tasks"),
  );
  let tasksDirInsideRoot: boolean;
  try {
    const realTasks = fs.realpathSync(tasksDir);
    tasksDirInsideRoot = realTasks === realRoot || realTasks.startsWith(realRoot + path.sep);
  } catch {
    tasksDirInsideRoot = tasksDir.startsWith(path.resolve(cfg.workspaceRoot) + path.sep);
  }
  if (!tasksDirInsideRoot) {
    return refuse(`the enabled provider's tasks_dir resolves OUTSIDE the root (${tasksDir}) — not this project's store`, { realRoot, configPresent: true, providerTasksDir: tasksDir });
  }

  // ③ the store holds material (an empty `tasks/` proves nothing can be warmed).
  let taskCount: number;
  try {
    taskCount = fs.readdirSync(tasksDir).filter((name) => name.endsWith(".md")).length;
  } catch (e) {
    return refuse(`the resolved tasks dir cannot be read — ${(e as Error).message}`, { realRoot, configPresent: true, providerTasksDir: tasksDir, tasksDirInsideRoot: true });
  }
  if (taskCount < 1) {
    return refuse(`the resolved tasks dir holds no task files (${tasksDir}) — nothing to warm`, { realRoot, configPresent: true, providerTasksDir: tasksDir, tasksDirInsideRoot: true, taskCount });
  }

  // ④ a root inside the carrier's own scratch is a fixture the carrier wrote, never an operator's.
  //    The scratch is `<carrierWorkspaceRoot>/.quay/coldstart` (the caller may name another workDir).
  const carrierRoot = path.dirname(path.dirname(configPath));
  const scratch = path.resolve(opts.workDir ?? path.join(carrierRoot, ".quay", "coldstart"));
  if (realRoot === scratch || realRoot.startsWith(scratch + path.sep)) {
    return refuse(`the root is inside the carrier's own .quay/coldstart scratch (${scratch}) — a generated fixture cannot be labelled operator-supplied`, { realRoot, configPresent: true, providerTasksDir: tasksDir, tasksDirInsideRoot: true, taskCount });
  }

  // ⑤ the Provider ABI really reads tasks from it (the strongest clause; a seam is honoured).
  const readTasks = opts.readTasks ?? readWorkspaceTasksThroughProvider;
  try {
    const tasks = await readTasks(requested);
    if (!Array.isArray(tasks) || tasks.length < 1) {
      return refuse("the Provider ABI read returned no tasks — the store is only shaped like one", { realRoot, configPresent: true, providerTasksDir: tasksDir, tasksDirInsideRoot: true, taskCount });
    }
  } catch (e) {
    return refuse(`the Provider ABI read failed — ${(e as Error).message}`, { realRoot, configPresent: true, providerTasksDir: tasksDir, tasksDirInsideRoot: true, taskCount });
  }

  return {
    ok: true,
    kind: "operator-supplied",
    evidence: { configPresent: true, providerTasksDir: tasksDir, tasksDirInsideRoot: true, taskCount, realRoot },
    reason: null,
  };
}

/** One invocation of the coordinator over the SAME host-level run. The production arm's first
 *  invocation carries `maxRounds: 1`, which the drain honours as an INTERRUPTION (the run stays
 *  `running`), so the resume has real work left — a bounded ROUND, not a call budget: the budget
 *  mechanism refuses calls inside the drain and burns attempt counts, which would make the resume
 *  reading depend on retry arithmetic rather than on the journal. */
interface Invocation {
  maxRounds: number | null;
  outcome: Awaited<ReturnType<typeof runWarmupCoordinator>>;
}

async function runArm(opts: {
  arm: "scale" | "production";
  concurrency: number;
  batchSize: number;
  callSource: "controlled-drain" | "claude-launcher";
  hostRoot: string;
  manifestPath: string;
  workspaces: Array<{ name: string; root: string }>;
  callFn: (ws: { name: string; realRoot: string }) => WarmupCallFn;
  invocations: Array<{ maxRounds: number | null }>;
  runId: string;
  now: () => Date;
  log: (line: string) => void;
  onInterrupted?: (runId: string) => Promise<void>;
}): Promise<ColdstartRunReading> {
  writeManifest(opts.manifestPath, { workspaces: opts.workspaces, concurrency: opts.concurrency, batchSize: opts.batchSize });
  const manifestRead = await readProjectsManifest(opts.manifestPath);
  if (!manifestRead.present || manifestRead.document === null) {
    throw new Error(`the fixture manifest could not be read: ${manifestRead.error ?? "absent"}`);
  }
  const canonical = await canonicalizeProjectsManifest(manifestRead.document, { manifestPath: opts.manifestPath });
  if (!canonical.evaluated) throw new Error(`the fixture manifest is not usable: ${canonical.reason ?? "not evaluated"}`);
  const created = createProjectsRun({
    hostRoot: opts.hostRoot,
    manifest: canonical,
    manifestPath: opts.manifestPath,
    runId: opts.runId,
    batchSize: opts.batchSize,
    now: opts.now,
  });

  const invocations: Invocation[] = [];
  for (let i = 0; i < opts.invocations.length; i += 1) {
    const maxRounds = opts.invocations[i].maxRounds;
    opts.log(`[${opts.arm} c=${opts.concurrency}] invocation ${i + 1}/${opts.invocations.length}${maxRounds === null ? "" : ` maxRounds=${maxRounds}`}`);
    const outcome = await runWarmupCoordinator(opts.hostRoot, created.runId, {
      makeCallFn: (ws) => opts.callFn({ name: ws.name, realRoot: ws.realRoot }),
      ...(maxRounds === null ? {} : { maxRounds }),
      now: opts.now,
    });
    invocations.push({ maxRounds, outcome });
    opts.log(`[${opts.arm} c=${opts.concurrency}] invocation ${i + 1} → state=${outcome.state} terminal=${outcome.terminalReason ?? "null"} ${outcome.summary ?? ""}`);
    if (i === 0 && opts.onInterrupted && opts.invocations.length > 1) await opts.onInterrupted(created.runId);
  }

  const run = readProjectsRun(opts.hostRoot, created.runId).run;
  const workspaces = readRunWorkspaces(opts.hostRoot, created.runId);
  // ── the scheduler readings come from EVERY invocation's OWN scheduler ────────────────────────
  // The run carrier's `admissions` is the LAST invocation's value (the coordinator overwrites it,
  // it only merges peaks). A resumed invocation that has nothing left to drain legitimately reads
  // `admissions:0` — reading only the carrier would then claim 「no run was coordinated」. Summing
  // the per-invocation readings keeps the quantity DIRECT and keeps a resume from erasing it.
  const perWorkspacePeak: Record<string, number> = {};
  let peakGlobalInFlight = 0;
  let admissions = 0;
  let maxWaitAdmissions = 0;
  for (const inv of invocations) {
    peakGlobalInFlight = Math.max(peakGlobalInFlight, inv.outcome.readings.peakGlobalInFlight ?? 0);
    for (const [name, peak] of Object.entries(inv.outcome.readings.peakPerWorkspace ?? {})) perWorkspacePeak[name] = Math.max(perWorkspacePeak[name] ?? 0, peak);
    admissions += inv.outcome.readings.admissions ?? 0;
    maxWaitAdmissions = Math.max(maxWaitAdmissions, inv.outcome.readings.maxWaitAdmissions ?? 0);
  }
  const reading: ColdstartRunReading = {
    runId: created.runId,
    arm: opts.arm,
    concurrency: opts.concurrency,
    batchSize: opts.batchSize,
    callSource: opts.callSource,
    completed: false,
    invocations: invocations.map((inv) => ({ maxRounds: inv.maxRounds, state: inv.outcome.state, terminalReason: inv.outcome.terminalReason, workspacesStarted: inv.outcome.workspaces.length })),
    workspaces,
    readings: { peakGlobalInFlight, perWorkspacePeak, admissions, maxWaitAdmissions },
    reasons: [],
  };
  reading.completed = runCompleted(reading);
  if (!reading.completed) {
    for (const ws of workspaces) {
      if (!ws.coverageComplete) reading.reasons.push(`workspace ${ws.name}: state=${ws.state} remainingEligible=${ws.remainingEligible === null ? "null" : ws.remainingEligible} covered=${ws.covered === null ? "null" : ws.covered}/${ws.eligible === null ? "null" : ws.eligible}`);
    }
    if (workspaces.length === 0) reading.reasons.push("the coordinated run carries no workspace reading");
  }
  return reading;
}

// ── the protocol ─────────────────────────────────────────────────────────────────────────────
export async function runColdstartCarrier(options: ColdstartOptions): Promise<ColdstartResult> {
  const root = path.resolve(options.root);
  const now = options.now ?? (() => new Date());
  const log = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const batchSize = Math.max(1, Math.trunc(options.batchSize ?? COLDSTART_BATCH_SIZE));
  const concurrencies = (options.concurrencies ?? [...COLDSTART_CONCURRENCIES]).map((n) => Math.max(1, Math.trunc(n)));
  const workDir = path.resolve(options.workDir ?? path.join(root, ".quay", "coldstart"));
  const outFile = path.resolve(options.outFile ?? path.join(root, COLDSTART_CARRIER_FILE));
  const intervalMinutes = typeof options.intervalMinutes === "number" && Number.isFinite(options.intervalMinutes) && options.intervalMinutes > 0 ? Math.trunc(options.intervalMinutes) : null;
  const runScale = options.runScale !== false;
  const runProduction = options.runProduction !== false;
  const scaleSections = Math.max(FIXTURE_SECTIONS.length, Math.trunc(options.scaleSectionsPerWorkspace ?? batchSize * Math.max(...concurrencies)));
  // The production fixture is sized so ONE ROUND (batchSize × effective per-workspace concurrency)
  // cannot drain it: the interruption must leave real work, otherwise the resume proves nothing.
  const productionSections = Math.max(FIXTURE_SECTIONS.length * 2, Math.trunc(options.productionSectionsPerWorkspace ?? batchSize * 2 + FIXTURE_SECTIONS.length));
  // The isolation arm reuses the SCALE fixture size by default: AC-1008's projection must be a
  // DERIVED reading, so the two arms move together unless an operator sizes them apart.
  const isolationSections = Math.max(FIXTURE_SECTIONS.length, Math.trunc(options.isolationSectionsPerWorkspace ?? scaleSections));
  const isolationConcurrency = Math.max(1, Math.trunc(options.isolationConcurrency ?? 4));
  const runIsolation = options.runIsolation !== false;
  const readTasks = options.readWorkspaceTasks ?? readWorkspaceTasksThroughProvider;

  const reasons: string[] = [];
  const runs: ColdstartRunReading[] = [];
  const generatedAt = now().toISOString();
  const stamp = generatedAt.replace(/[^0-9]/g, "").slice(0, 14);

  try {
    // ── SCALE ARMS: one fresh coordinated run per declared concurrency ────────────────────────
    for (const concurrency of concurrencies) {
      if (!runScale) break;
      const armDir = path.join(workDir, `scale-c${concurrency}`);
      fs.rmSync(armDir, { recursive: true, force: true });
      const workspaces = ["a", "b"].map((suffix) => {
        const wsRoot = path.join(armDir, `ws-${suffix}`);
        writeFixtureWorkspace({ root: wsRoot, sourceRoot: root, sections: scaleSections, label: `c${concurrency}${suffix}`, maxConcurrency: concurrency });
        return { name: `c${concurrency}-${suffix}`, root: wsRoot };
      });
      runs.push(
        await runArm({
          arm: "scale",
          concurrency,
          batchSize,
          callSource: "controlled-drain",
          hostRoot: path.join(armDir, "host"),
          manifestPath: path.join(armDir, "manifest.json"),
          workspaces,
          callFn: () => controlledDrainCallFn(),
          invocations: [{ maxRounds: null }],
          runId: `coldstart-scale-c${concurrency}-${stamp}`,
          now,
          log,
        }),
      );
    }

    // ── PRODUCTION ARM: the real launcher, interrupted then resumed ───────────────────────────
    let productionRun: ColdstartRunReading | null = null;
    // The VERIFIED supplied roots' evidence, keyed by BOTH the resolved input path and the
    // `realpath` the run carrier names — the warmup rows read it back (empty ⇔ fixtures ran).
    const suppliedVerifications = new Map<string, RealWorkspaceVerification>();
    let preview: ColdstartCarrier["partialAccess"]["preview"] = null;
    let latestDuring = "not-measured";
    let latestAfter = "not-measured";
    let latestReportId: string | null = null;
    let latestRunId: string | null = null;
    let formal: ColdstartCarrier["report"] | null = null;
    let fairnessSource: ColdstartRunReading | null = null;
    let restart: ColdstartCarrier["warmup"]["restart"] = {
      runId: null,
      completedBeforeResume: 0,
      attemptsBeforeResume: 0,
      attemptsAfterResume: 0,
      reattemptedAfterResume: 0,
      callsBeforeResume: 0,
      callsAfterResume: 0,
      reasons: ["the production arm did not run"],
    };

    // The DECLARATION reading is a property of the INPUT, not of the arm that consumes it: record
    // it even when the production arm is switched off (`--no-production-run`), so 「fixtures only」
    // is never silent just because nothing would have used a real root.
    const suppliedRoots = (options.workspaces ?? []).map((wsRoot) => path.resolve(wsRoot));
    if (!runProduction && suppliedRoots.length < 2) {
      reasons.push(suppliedRoots.length === 1
        ? `supplied workspace roots: only 1 root was supplied (${suppliedRoots[0]}); a multi-workspace reading needs >= 2 real project roots — fixtures only`
        : "no real project roots declared (fixtures only)");
    }

    if (runProduction) {
      const armDir = path.join(workDir, "production");
      fs.rmSync(armDir, { recursive: true, force: true });
      const supplied = suppliedRoots;
      // ── P1: EVERY supplied root must VERIFY, or the WHOLE declared set is refused ──────────
      // `kind:"operator-supplied"` is a measurement of the root (config / store-inside-root /
      // material / not-our-scratch / Provider read), ⛔ never `supplied.length >= 2`. A refused root
      // refuses the group: ⛔ no silent drop, ⛔ no 1-real-1-fake mixed run — the arm falls back to
      // the fixture twins exactly as before, and every refusal is NAMED in `warmup.reasons`.
      const verdicts: RealWorkspaceVerification[] = [];
      if (supplied.length >= 2) {
        for (const wsRoot of supplied) verdicts.push(await verifyRealWorkspaceRoot(wsRoot, { workDir, readTasks }));
        const refused = verdicts.filter((v) => !v.ok);
        if (refused.length === 0) {
          for (const v of verdicts) {
            suppliedVerifications.set(path.resolve(String(v.evidence.realRoot)), v);
          }
          for (let i = 0; i < verdicts.length; i += 1) suppliedVerifications.set(supplied[i], verdicts[i]);
        } else {
          for (const v of refused) reasons.push(`supplied workspace root ${v.reason}`);
        }
      } else if (supplied.length === 1) {
        reasons.push(`supplied workspace roots: only 1 root was supplied (${supplied[0]}); a multi-workspace reading needs >= 2 real project roots — fixtures only`);
      } else {
        reasons.push("no real project roots declared (fixtures only)");
      }
      const useSupplied = supplied.length >= 2 && verdicts.every((v) => v.ok);
      const productionConcurrency = Math.max(1, Math.trunc(options.productionConcurrency ?? (useSupplied ? (concurrencies[0] ?? 4) : 2)));
      const workspaces = useSupplied
        ? supplied.map((wsRoot, i) => ({ name: `supplied-${i + 1}`, root: wsRoot }))
        : ["a", "b"].map((suffix) => {
          const wsRoot = path.join(armDir, `ws-${suffix}`);
          writeFixtureWorkspace({ root: wsRoot, sourceRoot: root, sections: productionSections, label: `ps${suffix}`, maxConcurrency: productionConcurrency });
          return { name: `prod-${suffix}`, root: wsRoot };
        });
      const hostRoot = path.join(armDir, "host");
      const runId = `coldstart-production-c${productionConcurrency}-${stamp}`;
      // The FIRST invocation is bounded to ONE ROUND and the fixture is sized so one round cannot
      // drain it: `productionSections` (default 24) exceeds the round window
      // `batchSize × min(ceiling, globalCap/workspaces)` (10 × 2 = 20 here), so the resume has real
      // work AND the sections completed before it are exactly known. ⛔ A call budget would instead
      // refuse calls inside the drain and burn attempt counts — the resume reading would then depend
      // on retry arithmetic rather than on the journal.
      const invocations: Array<{ maxRounds: number | null }> = [{ maxRounds: 1 }, { maxRounds: null }];
      const pendingRestart: { wsRoots: Array<{ name: string; root: string }>; before: Array<{ name: string; completed: number; total: number | null; attempts: number; calls: number; completedAttempts: Array<{ identity: string; attempts: number }> }> } = { wsRoots: workspaces, before: [] };

      productionRun = await runArm({
        arm: "production",
        concurrency: productionConcurrency,
        batchSize,
        callSource: options.productionCallFn ? "controlled-drain" : "claude-launcher",
        hostRoot,
        manifestPath: path.join(armDir, "manifest.json"),
        workspaces,
        callFn: options.productionCallFn ?? ((ws) => makeWarmupDrainCallFn(ws.realRoot)),
        invocations,
        runId,
        now,
        log,
        onInterrupted: async (interruptedRunId) => {
          // (a) the RESTART witness: fold every workspace's OWN journal before the resume.
          for (const ws of workspaces) {
            const record = readProjectsRun(hostRoot, interruptedRunId).run?.workspaces.find((w) => w.name === ws.name);
            if (!record?.warmupRunId) continue;
            const fold = foldWarmupJournal(ws.root, record.warmupRunId);
            let attempts = 0;
            for (const n of fold.attemptsByIdentity.values()) attempts += n;
            const status = warmupStatus(ws.root, record.warmupRunId).document;
            pendingRestart.before.push({
              name: ws.name,
              completed: fold.completed.size,
              total: status?.total ?? null,
              attempts,
              calls: status?.calls ?? 0,
              // The PER-IDENTITY attempts of what was already completed: the replay question is
              // 「did any of THESE get attempted again」, not 「did the attempt total grow」 — a resume
              // legitimately attempts the sections that were never started.
              completedAttempts: [...fold.completed].map((identity) => ({ identity, attempts: fold.attemptsByIdentity.get(identity) ?? 0 })),
            });
          }
          // (b) the PARTIAL-ACCESS witness: an INCOMPLETE run must still answer a preview, and that
          //     preview must not move the formal pointer.
          const first = workspaces[0];
          const record = readProjectsRun(hostRoot, interruptedRunId).run?.workspaces.find((w) => w.name === first.name);
          if (!record?.warmupRunId) return;
          const latestBefore = readLatest(first.root);
          const built = buildReportPreview({ root: first.root, warmupRunId: record.warmupRunId, write: true });
          const latestAfterPreview = readLatest(first.root);
          latestDuring = latestAfterPreview.state === "ok" ? `ok:${latestAfterPreview.pointer?.reportId ?? "unknown"}` : latestAfterPreview.state;
          preview = {
            warmupRunId: record.warmupRunId,
            revisionId: built.revisionId,
            state: built.preview?.state ?? null,
            complete: built.preview?.complete ?? null,
            eligible: built.preview?.coverage.eligible ?? null,
            covered: built.preview?.coverage.covered ?? null,
            omitted: built.preview?.omissions.length ?? null,
            movedLatest: previewMovedLatest(latestBefore.state, latestAfterPreview.state),
          };
          log(`[production] preview ${built.revisionId ?? "none"} state=${built.preview?.state ?? "none"} complete=${String(built.preview?.complete ?? null)} latest=${latestDuring}`);
        },
      });
      log(`[production] run ${productionRun.runId} completed=${productionRun.completed}`);

      // (c) the RESTART reading: no identity completed before the resume may be attempted again.
      const after = pendingRestart.before.map((before) => {
        const ws = workspaces.find((w) => w.name === before.name)!;
        const record = readProjectsRun(hostRoot, productionRun!.runId).run?.workspaces.find((w) => w.name === ws.name);
        const fold = record?.warmupRunId ? foldWarmupJournal(ws.root, record.warmupRunId) : null;
        let attempts = 0;
        if (fold) for (const n of fold.attemptsByIdentity.values()) attempts += n;
        // PER-IDENTITY: how many attempts did a section that was ALREADY completed pre-resume take
        // again after it? That is the replay reading; the attempt TOTAL also grows for sections the
        // resume attempted for the FIRST time, which is not a replay.
        const replayed = fold === null
          ? 0
          : before.completedAttempts.reduce((n, entry) => n + Math.max(0, (fold.attemptsByIdentity.get(entry.identity) ?? 0) - entry.attempts), 0);
        const status = record?.warmupRunId ? warmupStatus(ws.root, record.warmupRunId).document : null;
        return { before, attempts: fold ? attempts : null, calls: status?.calls ?? 0, completedAfter: fold?.completed.size ?? null, replayed };
      });
      // The restart reading holds when SOMETHING was completed before the interruption (an
      // interruption that finished everything proves nothing), every workspace's journal is
      // readable, nothing completed then was attempted again, and the resume did real work.
      const restarts = after.length > 0 && after.every((a) => a.attempts !== null);
      const reattempted = after.reduce((n, a) => n + a.replayed, 0);
      const completedBefore = after.reduce((n, a) => n + a.before.completed, 0);
      const attemptsBefore = after.reduce((n, a) => n + a.before.attempts, 0);
      const attemptsAfter = after.reduce((n, a) => n + (a.attempts ?? 0), 0);
      const callsBefore = after.reduce((n, a) => n + a.before.calls, 0);
      const callsAfter = after.reduce((n, a) => n + a.calls, 0);
      restart = {
        runId: productionRun.runId,
        completedBeforeResume: completedBefore,
        attemptsBeforeResume: attemptsBefore,
        attemptsAfterResume: attemptsAfter,
        reattemptedAfterResume: restarts ? reattempted : -1,
        callsBeforeResume: callsBefore,
        callsAfterResume: callsAfter,
        reasons: [],
      };
      const interruptedWithWork = pendingRestart.before.some((b) => b.total !== null && b.completed < b.total);
      if (!restarts) restart.reasons.push("a workspace journal could not be folded after the resume — nothing was proven about replay");
      if (restarts && !interruptedWithWork) restart.reasons.push("the first invocation drained every workspace — the interruption left no work, so nothing was proven about the resume");
      if (restarts && completedBefore < 1) restart.reasons.push("no section was completed before the resume (the interruption left nothing to prove the journal is the resume witness)");
      if (restarts && reattempted > 0) restart.reasons.push(`${reattempted} section attempt(s) were re-started after the resume — the journal did not prevent a replay`);
      if (restarts && callsAfter <= callsBefore) restart.reasons.push("the resumed invocation recorded no additional completed call (the resume proved nothing)");
      fairnessSource = productionRun;

      // (d) the FORMAL report: only after the workspace's frozen set is fully covered.
      const reportWs = workspaces[0];
      const tasks = await readTasks(reportWs.root);
      const namespace = resolveExtractionNamespace(reportWs.root);
      const synthesis: SynthesisPlan = { source: "model", role: REPORT_MODEL_ROLE, limits: DEFAULT_MODEL_LIMITS };
      const prepared = prepareReportRun({
        root: reportWs.root,
        tasks,
        provider: "native",
        namespace: namespace.namespace,
        synthesis,
        runId: `coldstart-report-${stamp}`,
        now,
      });
      const executed = await executeReportRun({
        root: reportWs.root,
        runId: prepared.runId,
        ...(options.reportCall ? { call: options.reportCall } : {}),
        now,
      });
      const report = executed.report;
      const saved = readReport(reportWs.root, prepared.runId);
      const frozen = report ? readFrozenSnapshot(reportWs.root, report.snapshotId) : null;
      const verification = report && frozen?.snapshot
        ? verifyClaims(report.items, {
          snapshot: frozen.snapshot,
          root: reportWs.root,
          servedModel: report.namespace.servedModel,
          promptSchema: report.namespace.promptSchema,
          extractionContract: report.namespace.extractionContract,
          canonicalizationVersion: report.namespace.canonicalizationVersion,
        })
        : null;
      const latestAfterFormal = readLatest(reportWs.root);
      latestAfter = latestAfterFormal.state === "ok" ? "ok" : latestAfterFormal.state;
      latestReportId = latestAfterFormal.pointer?.reportId ?? null;
      latestRunId = latestAfterFormal.pointer?.runId ?? null;
      formal = {
        actualClaudeMapReduce: false,
        citationsValidated: false,
        reasons: [],
        runId: prepared.runId,
        reportId: report?.reportId ?? saved.report?.reportId ?? null,
        snapshotId: report?.snapshotId ?? null,
        source: report?.modelSynthesis.source ?? null,
        modelCalls: report?.modelSynthesis.modelCalls ?? null,
        servedModel: report?.modelSynthesis.servedModel ?? null,
        coverage: report
          ? { sections: report.coverage.sections ?? null, hit: report.coverage.hit ?? null, miss: report.coverage.miss ?? null, deferred: report.coverage.deferred ?? null }
          : null,
        citations: verification
          ? { checked: verification.checked, invalid: verification.invalid.length, evaluated: verification.evaluated, reason: verification.reason }
          : null,
      };
      if (executed.run.phase !== "succeeded" || !report) {
        formal.reasons.push(`the formal report run did not succeed (phase=${executed.run.phase}${executed.error ? `: ${executed.error}` : ""})`);
      } else {
        // THE DISCRIMINATOR: only the production report host increments this counter — a replayed
        // seam leaves it at 0 (see report-service's onRecord block).
        formal.actualClaudeMapReduce = report.modelSynthesis.source === "model" && (report.modelSynthesis.modelCalls ?? 0) > 0;
        if (!formal.actualClaudeMapReduce) {
          formal.reasons.push(`actual Claude map/reduce not established: source=${String(report.modelSynthesis.source)} modelCalls=${String(report.modelSynthesis.modelCalls ?? null)} (a model-seam replay records 0)`);
        }
        const citations = formal.citations;
        formal.citationsValidated = citations !== null && citations.evaluated && citations.invalid === 0 && citations.checked === report.items.length && citations.checked > 0;
        if (!formal.citationsValidated) {
          formal.reasons.push(`citation validation not established: ${citations === null ? "no verification reading" : `evaluated=${String(citations.evaluated)} checked=${citations.checked}/${report.items.length} invalid=${citations.invalid}${citations.reason ? ` (${citations.reason})` : ""}`}`);
        }
        if ((report.coverage.miss ?? 0) > 0 || (report.coverage.deferred ?? 0) > 0) {
          formal.reasons.push(`the formal report was built over an INCOMPLETE frozen set: miss=${report.coverage.miss} deferred=${report.coverage.deferred}`);
        }
      }
      log(`[production] formal report ${formal.runId}: phase=${executed.run.phase} modelCalls=${String(formal.modelCalls)} citationsValidated=${formal.citationsValidated}`);
    }

    // ── ISOLATION ARM (AC-1008): one INDEPENDENT coordinated run, one workspace really failing ──
    // ⛔ Its own runId: adding a `failed` row to the scale or production run would move AC-994's
    // and AC-1005's readings, which are other criteria's business. This run feeds `isolation` +
    // `preview` only, and is NOT listed under `runs[]` (every entry there must be complete).
    let isolation: ColdstartIsolation = {
      runDoc: null,
      workspaces: [],
      leakedCarriers: null,
      reasons: runIsolation ? [] : ["the isolation arm was disabled (--no-isolation-run) — task/cache/failure isolation has no production reading"],
    };
    let previewBlock: ColdstartPreview | null = null;
    if (runIsolation) {
      const isolationArmDir = path.join(workDir, "isolation");
      fs.rmSync(isolationArmDir, { recursive: true, force: true });
      const projected = await runIsolationArm({
        carrierRoot: path.dirname(path.dirname(outFile)),
        armDir: isolationArmDir,
        sourceRoot: root,
        sections: isolationSections,
        concurrency: isolationConcurrency,
        batchSize,
        runId: `coldstart-isolation-c${isolationConcurrency}-${stamp}`,
        now,
        log,
      });
      isolation = projected.isolation;
      previewBlock = projected.preview;
      log(`[isolation] projection workspaces=${isolation.workspaces.length} broken=${isolation.workspaces.filter((w) => w.broken).map((w) => w.name).join(",") || "none"} leaked=${String(isolation.leakedCarriers)} preview=${previewBlock?.revisionId ?? "none"}`);
    }
    reasons.push(...isolation.reasons.map((r) => `isolation: ${r}`));
    if (previewBlock === null) reasons.push("isolation: no provisional preview revision could be read back — warmup preview binding has no production reading");
    else reasons.push(...previewBlock.reasons.map((r) => `isolation: ${r}`));

    // ── the carrier (every reading derived; false ones NAMED) ─────────────────────────────────
    const allRuns = [...runs, ...(productionRun ? [productionRun] : [])];
    const completedRuns = allRuns.filter((r) => r.completed);
    for (const r of allRuns) {
      if (!r.completed) reasons.push(`run ${r.runId} (c=${r.concurrency}, ${r.callSource}) did not complete: ${r.reasons.join("; ") || "unstated"}`);
    }

    // warmup.complete — every arm drained its frozen set AND the last production reading is complete.
    const coverageWorkspaces = (productionRun ?? completedRuns[completedRuns.length - 1])?.workspaces ?? [];
    const warmupComplete = allRuns.length > 0 && allRuns.every((r) => r.completed) && coverageWorkspaces.every((ws) => ws.coverageComplete && ws.remainingEligible === 0);
    if (!warmupComplete) reasons.push("not every coordinated run drained its frozen set (see runs[].reasons)");

    // warmup.allWorkspaces — the coordinated run really covered MORE THAN ONE workspace, each with
    // its own warmup run carrier (an isolated/not-evaluated workspace is not 「all」).
    const allWorkspaces = coverageWorkspaces.length >= 2 && coverageWorkspaces.every((ws) => ws.warmupRunId !== null && ws.covered !== null && ws.eligible !== null);
    if (!allWorkspaces) reasons.push(`all-workspace coverage not established: ${coverageWorkspaces.length} workspace reading(s), ${coverageWorkspaces.filter((w) => w.warmupRunId === null).length} without a warmup run`);

    // warmup.fairnessVerified — DIRECT readings from the slot scheduler: every workspace got at
    // least one admission, no workspace's peak exceeded its cap, the host peak stayed inside the
    // global cap, and every workspace reached its frozen set. (No invented threshold: each clause is
    // a declared ceiling or a completion, not a chosen number.)
    const fairnessRun = fairnessSource ?? runs[runs.length - 1] ?? null;
    const fairness: ColdstartCarrier["warmup"]["fairness"] = {
      runId: fairnessRun?.runId ?? null,
      globalCap: fairnessRun?.concurrency ?? 0,
      workspaceCap: fairnessRun?.concurrency ?? 0,
      peakGlobalInFlight: fairnessRun?.readings.peakGlobalInFlight ?? 0,
      perWorkspacePeak: fairnessRun?.readings.perWorkspacePeak ?? {},
      admissions: fairnessRun?.readings.admissions ?? 0,
      maxWaitAdmissions: fairnessRun?.readings.maxWaitAdmissions ?? 0,
      reasons: [],
    };
    if (fairnessRun === null) {
      fairness.reasons.push("no coordinated run reading exists for the fairness derivation");
    } else {
      if (fairnessRun.readings.peakGlobalInFlight > fairnessRun.concurrency) fairness.reasons.push(`host peak in-flight ${fairnessRun.readings.peakGlobalInFlight} exceeded the declared global cap ${fairnessRun.concurrency}`);
      for (const ws of fairnessRun.workspaces) {
        const peak = fairnessRun.readings.perWorkspacePeak[ws.name] ?? 0;
        if (peak < 1) fairness.reasons.push(`workspace ${ws.name} never had a call in flight (peak=0) — it was starved, not served`);
        if (peak > fairnessRun.concurrency) fairness.reasons.push(`workspace ${ws.name} peak ${peak} exceeded the declared per-workspace cap ${fairnessRun.concurrency}`);
        if (!ws.coverageComplete) fairness.reasons.push(`workspace ${ws.name} did not reach its frozen set (state=${ws.state}, remaining=${ws.remainingEligible === null ? "not-measured" : ws.remainingEligible})`);
      }
      if (fairnessRun.readings.admissions < 1) fairness.reasons.push("the slot scheduler recorded zero admissions — no run was actually coordinated");
    }
    const fairnessVerified = fairness.reasons.length === 0;
    if (!fairnessVerified) reasons.push(`fairness not established: ${fairness.reasons.join("; ")}`);

    // warmup.restartVerified — the resume re-attempted NOTHING it had completed, and it did work.
    const restartVerified = restart.reasons.length === 0 && restart.reattemptedAfterResume === 0 && restart.completedBeforeResume > 0 && restart.callsAfterResume > restart.callsBeforeResume;
    if (!restartVerified && restart.reasons.length === 0) restart.reasons.push(`restart reading not established (completedBeforeResume=${restart.completedBeforeResume}, reattempted=${restart.reattemptedAfterResume}, calls ${restart.callsBeforeResume}→${restart.callsAfterResume})`);
    if (!restartVerified) reasons.push(`restart not established: ${restart.reasons.join("; ")}`);

    // partialAccess.
    const partialReasons: string[] = [];
    const availableDuringWarmup = preview !== null && preview.complete === false && preview.covered !== null && preview.eligible !== null && preview.covered < preview.eligible && preview.revisionId !== null;
    if (!availableDuringWarmup) partialReasons.push(`no readable INCOMPLETE provisional preview was built during the warmup (${preview === null ? "no preview reading" : `complete=${String(preview.complete)} covered=${String(preview.covered)}/${String(preview.eligible)} revision=${String(preview.revisionId)}`})`);
    const latestDuringAbsent = latestDuring === "absent";
    const latestPointsAtReport = latestAfter === "ok" && latestReportId !== null && formal?.reportId !== null && latestReportId === formal?.reportId;
    const promotedToLatestOnlyWhenComplete = latestDuringAbsent && preview?.movedLatest === false && latestPointsAtReport && formal?.coverage?.miss === 0;
    if (!promotedToLatestOnlyWhenComplete) {
      partialReasons.push(
        `latest promotion not established: duringWarmup=${latestDuring} (must be absent), movedByPreview=${String(preview?.movedLatest ?? null)} (must be false), afterFormalReport=${latestAfter}${latestReportId ? `:${latestReportId}` : ""} (must be ok:<the formal reportId ${formal?.reportId ?? "null"}>)`,
      );
    }
    const partialAccess: ColdstartCarrier["partialAccess"] = {
      availableDuringWarmup,
      promotedToLatestOnlyWhenComplete,
      reasons: partialReasons,
      preview,
      latest: { duringWarmup: latestDuring, afterFormalReport: latestAfter, reportId: latestReportId, runId: latestRunId },
    };
    reasons.push(...partialReasons.map((r) => `partial access: ${r}`));

    const reportReading: ColdstartCarrier["report"] = formal ?? {
      actualClaudeMapReduce: false,
      citationsValidated: false,
      reasons: ["the production report arm did not run"],
      runId: null,
      reportId: null,
      snapshotId: null,
      source: null,
      modelCalls: null,
      servedModel: null,
      coverage: null,
      citations: null,
    };
    reasons.push(...reportReading.reasons.map((r) => `report: ${r}`));

    const producer = readProducerSha();
    if (producer.sha === null) reasons.push(`producer identity unreadable: ${producer.reason ?? "unknown"} — the carrier must read NOT-EVALUATED downstream`);

    // ── the SCHEDULING projection (AC-1005) ────────────────────────────────────────────────────
    // Read back from the LOWEST-concurrency scale arm's own workspaces: AC-1005 requires every
    // listed workspace to show `drain.rounds >= 2`, and a higher-concurrency arm legitimately
    // drains the same frozen set in one round. ⛔ The choice is made BEFORE any reading is judged —
    // it is the arm whose rounds are multi-round by construction, not a filter applied to a red.
    const scaleRuns = allRuns.filter((run) => run.arm === "scale");
    const schedulingArm = scaleRuns.length === 0 ? null : scaleRuns.reduce((lowest, run) => (run.concurrency < lowest.concurrency ? run : lowest));
    const scheduling = projectScheduling(schedulingArm, batchSize);
    if (scheduling.workspaces.length < 2 || scheduling.reasons.length > 0) {
      reasons.push(
        `scheduling projection not established: ${
          scheduling.reasons.join("; ")
          || `${scheduling.workspaces.length} workspace reading(s) were projected from ${scheduling.runId ?? "no run"} — a multi-workspace scheduling reading needs 2`
        }`,
      );
    }

    const carrier: ColdstartCarrier = {
      schema: COLDSTART_CARRIER_SCHEMA,
      goal: COLDSTART_CARRIER_GOAL,
      generatedAt,
      producerBinding: { script: COLDSTART_PRODUCER_REL, producerSha: producer.sha, shaReason: producer.reason, hashedAt: now().toISOString(), producedBy: COLDSTART_PRODUCER_NAME, producedAt: generatedAt, intervalMinutes },
      benchmark: {
        batchSize,
        // The DECLARED settings the SCALE arms actually ran at (each is that run's own cap, not a
        // label): the production arm's own concurrency is recorded on its run instead, because it is
        // chosen for the interruption window and is not one of the benchmark's settings.
        concurrencyTested: [...new Set((runScale ? runs : allRuns).map((r) => r.concurrency))],
        workspacesPerRun: coverageWorkspaces.length,
        scale: { callSource: "controlled-drain", sectionsPerWorkspace: runScale ? scaleSections : null },
        production: productionRun
          ? { callSource: productionRun.callSource, concurrency: productionRun.concurrency, sectionsPerWorkspace: suppliedVerifications.size > 0 ? null : productionSections }
          : null,
      },
      warmup: {
        allWorkspaces,
        complete: warmupComplete,
        fairnessVerified,
        restartVerified,
        reasons: [...new Set(reasons)],
        workspaces: coverageWorkspaces.map((ws) => {
          // `kind` + `evidence` come from the VERIFICATION of this very root (P1), ⛔ never from the
          // number of `--workspace` arguments. A row whose root was not verified is a fixture.
          const verdict = suppliedVerifications.get(path.resolve(ws.root)) ?? null;
          const verified = verdict !== null && verdict.ok === true;
          return {
            name: ws.name,
            root: ws.root,
            kind: verified ? ("operator-supplied" as const) : ("generated-fixture" as const),
            evidence: verified && verdict !== null ? verdict.evidence : null,
            frozen: ws.eligible,
            covered: ws.covered,
            remainingEligible: ws.remainingEligible,
            calls: ws.calls,
            coverageComplete: ws.coverageComplete,
          };
        }),
        fairness,
        restart,
      },
      partialAccess,
      report: reportReading,
      runs: allRuns,
      scheduling,
      isolation,
      preview: previewBlock,
      evaluated: false,
      reason: null,
    };
    carrier.evaluated =
      warmupComplete
      && allWorkspaces
      && fairnessVerified
      && restartVerified
      && availableDuringWarmup
      && promotedToLatestOnlyWhenComplete
      && reportReading.actualClaudeMapReduce
      && reportReading.citationsValidated
      && producer.sha !== null
      // An unprojected scheduling reading makes this carrier NOT a complete reading (AC-1005 would
      // read NOT-EVALUATED): `evaluated:true` must never travel without it.
      && scheduling.workspaces.length >= 2
      && scheduling.reasons.length === 0
      // Same discipline for AC-1008's two blocks: a projected workspace list of 2+ with no named
      // false reading, and a preview revision that was really read back.
      && isolation.workspaces.length >= 2
      && isolation.reasons.length === 0
      && isolation.leakedCarriers !== null
      && previewBlock !== null
      && previewBlock.reasons.length === 0;
    carrier.reason = carrier.evaluated ? null : [...new Set(reasons)].join(" | ");

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(carrier, null, 2) + "\n", "utf8");
    log(`coldstart carrier written: ${outFile} evaluated=${carrier.evaluated}${carrier.reason ? ` — ${carrier.reason}` : ""}`);
    return { evaluated: carrier.evaluated, written: true, path: outFile, carrier, error: null };
  } catch (error) {
    // A protocol failure is NOT a reading: nothing is written, so the last honest carrier survives.
    return { evaluated: false, written: false, path: outFile, carrier: null, error: (error as Error).message };
  }
}

// ── reading the carrier back (the shape a consumer / the CLI prints) ─────────────────────────
export interface ColdstartRead {
  state: "ok" | "absent" | "unreadable";
  carrier: ColdstartCarrier | null;
  reason: string | null;
}

export function readColdstartCarrier(root: string, file?: string): ColdstartRead {
  const target = path.resolve(file ?? path.join(root, COLDSTART_CARRIER_FILE));
  if (!fs.existsSync(target)) return { state: "absent", carrier: null, reason: `no cold-start carrier at ${target}` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(target, "utf8"));
  } catch (error) {
    return { state: "unreadable", carrier: null, reason: `not JSON: ${(error as Error).message}` };
  }
  const rec = parsed as Partial<ColdstartCarrier> | null;
  if (!rec || typeof rec !== "object" || rec.schema !== COLDSTART_CARRIER_SCHEMA || rec.goal !== COLDSTART_CARRIER_GOAL) {
    return { state: "unreadable", carrier: null, reason: `not a ${COLDSTART_CARRIER_SCHEMA} document for ${COLDSTART_CARRIER_GOAL}` };
  }
  return { state: "ok", carrier: rec as ColdstartCarrier, reason: null };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────
function usage(): void {
  process.stderr.write(
    "Usage: coldstart-warmup-carrier.ts --run [--root <workspace>] [--out <path>] [--work-dir <dir>]\n" +
      "         [--workspace <root> ...] [--batch-size 10] [--concurrency 4,8,16]\n" +
      "         [--scale-sections N] [--production-sections N] [--interval-minutes N] [--no-scale-runs] [--no-production-run] [--json]\n" +
      "         [--isolation-sections N] [--isolation-concurrency N] [--no-isolation-run]\n" +
      "       coldstart-warmup-carrier.ts --read [--root <dir>] [--out <path>] [--json]\n",
  );
}

function flagValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const next = args[i + 1];
  return next === undefined || next.startsWith("--") ? undefined : next;
}

export async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2);
  const json = args.includes("--json");
  const rootArg = flagValue(args, "--root");
  const root = path.resolve(rootArg ?? process.cwd());
  const outArg = flagValue(args, "--out");
  const outFile = outArg === undefined ? undefined : path.resolve(outArg);

  if (args.includes("--read")) {
    const read = readColdstartCarrier(root, outFile);
    const carrier = read.carrier;
    if (json) process.stdout.write(JSON.stringify({ command: "coldstart carrier read", evaluated: read.state === "ok" && carrier?.evaluated === true, state: read.state, path: path.resolve(outFile ?? path.join(root, COLDSTART_CARRIER_FILE)), carrier, reason: read.reason ?? carrier?.reason ?? null }, null, 2) + "\n");
    else process.stdout.write(`coldstart carrier: ${read.state}${carrier ? ` evaluated=${carrier.evaluated}` : ""}${read.reason ?? carrier?.reason ? ` — ${read.reason ?? carrier?.reason}` : ""}\n`);
    return read.state !== "ok" ? 3 : carrier?.evaluated === true ? 0 : 1;
  }

  if (!args.includes("--run")) { usage(); return 2; }
  const workspaces: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--workspace" && args[i + 1] !== undefined && !args[i + 1].startsWith("--")) workspaces.push(args[i + 1]);
  }
  const concurrenciesArg = flagValue(args, "--concurrency");
  const result = await runColdstartCarrier({
    root,
    ...(outFile === undefined ? {} : { outFile }),
    ...(flagValue(args, "--work-dir") === undefined ? {} : { workDir: path.resolve(flagValue(args, "--work-dir")!) }),
    ...(workspaces.length > 0 ? { workspaces } : {}),
    ...(flagValue(args, "--batch-size") === undefined ? {} : { batchSize: Number(flagValue(args, "--batch-size")) }),
    ...(concurrenciesArg === undefined ? {} : { concurrencies: concurrenciesArg.split(",").map((n) => Number(n)) }),
    ...(flagValue(args, "--scale-sections") === undefined ? {} : { scaleSectionsPerWorkspace: Number(flagValue(args, "--scale-sections")) }),
    ...(flagValue(args, "--production-sections") === undefined ? {} : { productionSectionsPerWorkspace: Number(flagValue(args, "--production-sections")) }),
    ...(flagValue(args, "--interval-minutes") === undefined ? {} : { intervalMinutes: Number(flagValue(args, "--interval-minutes")) }),
    ...(args.includes("--no-scale-runs") ? { runScale: false } : {}),
    ...(args.includes("--no-production-run") ? { runProduction: false } : {}),
    ...(args.includes("--no-isolation-run") ? { runIsolation: false } : {}),
    ...(flagValue(args, "--isolation-sections") === undefined ? {} : { isolationSectionsPerWorkspace: Number(flagValue(args, "--isolation-sections")) }),
    ...(flagValue(args, "--isolation-concurrency") === undefined ? {} : { isolationConcurrency: Number(flagValue(args, "--isolation-concurrency")) }),
  });
  if (json) {
    process.stdout.write(JSON.stringify({ command: "coldstart carrier run", evaluated: result.evaluated, written: result.written, path: result.path, error: result.error, carrier: result.carrier, reason: result.carrier?.reason ?? null }, null, 2) + "\n");
  } else if (result.error !== null) {
    process.stderr.write(`coldstart carrier NOT WRITTEN: ${result.error}\n`);
  } else {
    process.stdout.write(`coldstart carrier ${result.evaluated ? "evaluated" : "FALSE readings"}: ${result.path}${result.carrier?.reason ? `\n  ${result.carrier.reason}` : ""}\n`);
  }
  if (result.error !== null || !result.written) return 3;
  return result.evaluated ? 0 : 1;
}

if (isDirectEntrySafe("coldstart-warmup-carrier")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}
